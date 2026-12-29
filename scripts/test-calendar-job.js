/* ============================================================
   Tests for the calendar job and Matt's review list (stage 10, Tasks 5 and 6):
   read → group → verdict (cached) → store, with a fake Google, a stub Claude and a stub
   database; the schedule and the runner's wiring; the owner-only review routes.
   Made-up events only; nothing here talks to Google, Anthropic or Supabase.

     node scripts/test-calendar-job.js
   ============================================================ */
'use strict';

const fs = require('fs'), os = require('os'), path = require('path'), http = require('http');

const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-cal-job-'));
process.env.GVC_HELPER_HOME = HOME;

const { runCalendar } = require('../helper/calendar/job.js');
const { loadPending, loadState } = require('../helper/calendar/read.js');
const Store = require('../helper/calendar/store.js');
const Review = require('../helper/calendar/review.js');
const { createSeen } = require('../helper/calendar/classify.js');
const { due, CALENDAR_EVERY_MS } = require('../helper/schedule.js');
const { createRunner } = require('../helper/runner.js');

let pass = 0;
const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}

const NOW = Date.now();
const iso = min => new Date(NOW + min * 60000).toISOString();
const mk = (id, title, min, extra) => Object.assign({ id, summary: title, updated: '2026-12-01T00:00:00.000Z', start: { dateTime: iso(min) }, end: { dateTime: iso(min + 30) } }, extra || {});

function freshHome(name) {
  const h = path.join(HOME, name);
  fs.mkdirSync(h, { recursive: true });
  return h;
}

/* ---------- a fake Google: calendars, full and incremental reads, single events ---------- */
function fakeGoogle(list) {
  const held = {};         // calendar id → { event id → event }
  const queue = {};        // calendar id → events to hand out on the next incremental read
  const gone = {};
  const log = { events: 0, one: 0 };
  list.forEach(c => { held[c.id] = {}; queue[c.id] = []; });
  let n = 0;
  return {
    held, queue, gone, log,
    put(id, e) { held[id][e.id] = e; queue[id].push(e); },
    del(id, eid) { const e = held[id][eid]; delete held[id][eid]; queue[id].push({ id: eid, status: 'cancelled' }); return e; },
    calendars: async () => list,
    events: async (id, o) => {
      log.events++;
      if (o.syncToken) {
        if (gone[id]) { gone[id] = false; return { items: [], nextPageToken: null, nextSyncToken: null, gone: true }; }
        const items = queue[id].splice(0);
        return { items, nextPageToken: null, nextSyncToken: 'T' + (++n), gone: false };
      }
      queue[id].length = 0;
      return { items: Object.keys(held[id]).map(k => held[id][k]), nextPageToken: null, nextSyncToken: 'T' + (++n), gone: false };
    },
    event: async (id, eid) => { log.one++; return held[id][eid] || null; }
  };
}

/* ---------- a stub database ---------- */
function stubDb(seed) {
  const T = Object.assign({ calendar_events: [], places: [], properties: [], members: [], showing_feedback: [] }, seed || {});
  const sent = [];   // everything the job sent, as text
  const wheres = [];   // each select's extra filters (null when it had none)
  let id = 0;
  /* the one extra filter the job uses: '<column>=gt.<ISO time>' (supabase.js opts.where) */
  const fits = (r, o) => ((o && o.where) || []).every(w => { const m = /^(\w+)=(gt|lt)\.(.+)$/.exec(w); if (!m) throw new Error('unknown filter ' + w); return m[2] === 'gt' ? Date.parse(r[m[1]]) > Date.parse(m[3]) : Date.parse(r[m[1]]) < Date.parse(m[3]); });
  return {
    T, sent, rpcs: [], wheres,
    ready: () => true,
    select: async (t, match, cols, o) => { wheres.push((o && o.where) || null); return T[t].filter(r => Object.keys(match || {}).every(k => String(r[k]) === String(match[k])) && fits(r, o)).map(r => Object.assign({}, r)); },
    upsert: async (t, row, on) => {
      sent.push(JSON.stringify(row));
      const old = T[t].find(r => r[on] === row[on]);
      if (old) { Object.assign(old, row); return [Object.assign({}, old)]; }
      const made = Object.assign({ id: 'ev' + (++id), match_source: null, property_id: null, place_id: null }, row);
      T[t].push(made); return [Object.assign({}, made)];
    },
    update: async (t, match, patch) => {
      sent.push(JSON.stringify(patch));
      const rows = T[t].filter(r => Object.keys(match).every(k => r[k] === match[k]));
      rows.forEach(r => Object.assign(r, patch)); return rows.map(r => Object.assign({}, r));
    },
    remove: async (t, match, o) => {
      sent.push(JSON.stringify(match));
      if (!Object.keys(match || {}).length && !(o && o.where && o.where.length)) throw new Error('The helper never deletes a whole table.');
      const gone = T[t].filter(r => Object.keys(match).every(k => r[k] === match[k]) && fits(r, o));
      T[t] = T[t].filter(r => gone.indexOf(r) === -1); return gone;
    },
    rpc: async function (name, args) { sent.push(JSON.stringify(args)); this.rpcs.push({ name, args }); return null; }
  };
}

const PLACE = { id: 'pl1', address: '12 Test St', town: '', label: '12 Test St', market: 'NYC', key: 'NYC|12 test st|' };
const DEAL = { id: 'pr1', place_id: 'pl1', side: 'list', stage: 'Live', milestones: {}, core: {}, created_at: '2026-10-01T00:00:00Z' };

/* the stub Claude: reads only what the prompt holds */
function stubAsk(log, opts) {
  opts = opts || {};
  return async (prompt, schema) => {
    log.push(prompt);
    if (opts.tick) opts.tick();
    if (opts.fail && log.length === opts.fail) throw new Error('boom');
    if (schema.properties.lines) return { lines: [] };
    const personal = /Dentist|Birthday|Pickup/.test(prompt), unsure = /Maybe/.test(prompt);
    const a = { work: personal ? 'no' : unsure ? 'unsure' : 'yes', kind: 'listing_showing', cancelled: false, place: /12 Test St/.test(prompt) ? 0 : -1, agentInitials: 'KC' };
    if (schema.properties.sameEvent) a.sameEvent = opts.sameEvent !== false;
    return a;
  };
}

const NYC_LIST = [{ id: 'c-all', summary: 'NYC - All' }, { id: 'c-master', summary: 'GVC - Master' }];
const cfgFor = home => ({ home, anthropicKey: 'sk-test' });

(async () => {
  /* ----- what the team reads: everyone named, the state's market, no money (2026-12-27) ----- */
  {
    const { forTeam } = require('../helper/calendar/store.js'), { eventMarket } = require('../helper/calendar/calendars.js');
    { const whole = ['KC - Showing - A Person (Compass - 646-555-0101)', 'KC Showing - A Person (Direct Buyer)', 'JG - Meet A Broker (Firm) 97-555-0101 Client: B Person', '2121-2131 Discussion']; check('title: names and phone numbers stay (decision 65)', whole.map(forTeam), whole); }
    check('title: amounts come off', ['A Photographer: HDR & Aerials $210 (A Person)', 'Pitch at 1,250,000', 'Budget 2 million', 'Offer 1.2M', 'Offer 950 k', 'Price 1250000', 'Ask 4500/mo'].map(forTeam), ['A Photographer: HDR & Aerials (A Person)', 'Pitch at', 'Budget', 'Offer', 'Offer', 'Price', 'Ask']);
    check('title: amounts come off, written short', ['Closing - 850k', 'Offer review 2M', 'Offer on 12 Test St at 900k', 'Bid for 12 Test St at 2M', 'Sold for 1250000', 'Asking 850,000', 'Offer 2MM', '2MM offer', 'Rent 4500 per month', 'Rent: 4500 - showing', 'Offer 8500 - call', 'Asking 4500.', 'Budget 800-900k', 'Offer accepted - 2M', 'Counter at 2M', 'Price reduced to 1250000'].map(forTeam), ['Closing', 'Offer review', 'Offer on 12 Test St at', 'Bid for 12 Test St at', 'Sold for', 'Asking', 'Offer', 'offer', 'Rent', 'Rent: - showing', 'Offer - call', 'Asking .', 'Budget', 'Offer accepted', 'Counter at', 'Price reduced to']);
    check('title: the unit before an amount stays', ['Closing 45 Test St #502 - 850k', 'Showing 250 E 116 - 850k'].map(forTeam), ['Closing 45 Test St #502', 'Showing 250 E 116']);
    { const keep = ['1050 5th - 3E', '12 Thousand Oaks', 'Showing 30 mil road', '1,200 sq ft walkthrough', '401k review', 'Block 101 Lot 1,002', 'Offer review 555 W 59', 'For rent: 125 Test St showing', 'Showing rent 45 W 10th', 'Offer 929 Test Ave - sign', 'Budget 2027 planning', 'Rent 5-7pm', 'Lens 35 mm shoot', '400 E 59 - 10K', 'Showing at 12 Test St - 2M', 'Price opinion for 10K', 'Showing for rent: walkthrough of 3K', 'Rent - showing at 10K', 'Listed: photos of 2M', 'For rent 125 - 4B', 'Sold 455 - 12', 'For rent 455 / 2A', 'Rent - 200, Apt 4B', 'Listed 340/4B', 'Offer 929 - Park Ave', 'Offer - 1050 - Apt 3E']; check('title: other numbers stay', keep.map(forTeam), keep); }
    const rowAt = location => require('../helper/calendar/store.js').buildRow({ group: { key: 'k', copies: [{ calendar: 'c', event: mk('l', 'Training', 60, { location }) }] }, verdict: { kind: 'other_work' } }).location;
    check('place: a meeting link stays, one person\'s pass comes off', [rowAt('https://x.zoom.us/w/91234567890?tk=abc.DEF'), rowAt('https://x.zoom.us/j/91234567890?pwd=q1&jst=2')], ['https://x.zoom.us/w/91234567890', 'https://x.zoom.us/j/91234567890?pwd=q1&jst=2']);
    check('title: what an invitation email adds comes off', ['Canceled event: Weekly Sync @ Mon Dec 7, 2026 11am - 11:30am (EST) (a.person@example.com)', 'Synced invitation: Weekly Sync @ Mon Dec 7, 2026 1pm (EST) (a@example.com)', 'Canceled - KC - Showing', 'Meet at the house @1PM - For the event'].map(forTeam),
      ['Weekly Sync', 'Weekly Sync', 'Canceled - KC - Showing', 'Meet at the house @1PM - For the event']);
    check('market: the state in the address, when nothing else says', [eventMarket({ locations: ['712 Test Dr, Brielle, NJ 08730, USA'] }), eventMarket({ locations: ['Zoom'] })], ['NJ', null]);
    const gg = fakeGoogle(NYC_LIST), d = stubDb({ places: [PLACE], properties: [DEAL] });
    gg.put('c-all', mk('two', 'JG/AG -Meet the painter', 60, { location: '12 Test St' }));
    await runCalendar({ cfg: cfgFor(freshHome('named')), client: d, cal: gg, ask: async () => ({ work: 'yes', kind: 'other_work', cancelled: false, place: 0, agentInitials: 'JG' }), log: () => {} });
    check('agents: both people named in the title', d.T.calendar_events[0].agent_ids.slice().sort(), ['ayuen-gai', 'john-gasdaska']);
  }

  /* ----- "GK: Showing" with no place on it, beside a meeting and the showing it belongs to; a busy block already queued ----- */
  {
    const gg = fakeGoogle(NYC_LIST), h = freshHome('noplace'), d = stubDb({ places: [PLACE], properties: [DEAL] });
    gg.put('c-all', mk('a', 'GK: Showing', 60)); gg.put('c-all', mk('b', 'Showing at 12 Test St', 60)); gg.put('c-master', mk('c', 'Marketing meeting', 60));
    gg.put('c-all', mk('z', 'KC - Something', 300));
    const asked = [], ask = async (prompt, schema) => {
      asked.push(prompt);
      if (schema.properties.lines) return { lines: [] };
      const v = { work: 'yes', kind: 'listing_showing', cancelled: false, place: /12 Test St/.test(prompt) ? 0 : -1, agentInitials: '' };
      if (schema.properties.sameEvent) v.sameEvent = !/Marketing/.test(prompt);
      return v;
    };
    gg.held['c-all'].z.summary = 'KC - Busy';
    await runCalendar({ cfg: cfgFor(h), client: d, cal: gg, ask, log: () => {} });
    check('no place: the two copies are one showing, the meeting its own', d.T.calendar_events.map(r => r.copies.length).sort(), [1, 2]);
    /* the same meeting invited twice, beside another */
    const g2 = fakeGoogle(NYC_LIST), d2 = stubDb({ places: [PLACE], properties: [DEAL] });
    g2.put('c-all', mk('m1', 'Synced invitation: Weekly Sync @ Mon Dec 7, 2026 1pm (EST) (a@example.com)', 60)); g2.put('c-master', mk('m2', 'Weekly Sync', 60)); g2.put('c-all', mk('m3', 'Coffee with the painter', 60, { location: '(305) 555-0101' }));
    await runCalendar({ cfg: cfgFor(freshHome('twice')), client: d2, cal: g2, ask: async (p, s) => { const v = { work: 'yes', kind: 'other_work', cancelled: false, place: -1, agentInitials: '' }; if (s.properties.sameEvent) v.sameEvent = !/painter/.test(p); return v; }, log: () => {} });
    check('meeting invited twice: one row; the place is as typed', d2.T.calendar_events.map(r => [r.title, r.copies.length, r.location]).sort(), [['Coffee with the painter', 1, '(305) 555-0101'], ['Weekly Sync', 2, null]]);
    check('busy: never asked about', asked.some(p => /KC - (?:Busy|Something)/.test(p)), false);
  }

  /* ----- a showing written twice beside a meeting is one showing, and a meeting's notes cost no question (2026-12-27) ----- */
  {
    const gg = fakeGoogle(NYC_LIST), asked = [];
    gg.put('c-all', mk('a', 'GK: Showing', 60, { location: '12 Test St', description: 'They liked the light.' }));
    gg.put('c-all', mk('b', 'Showing at 12 Test St', 60, { description: 'They liked the light.' }));
    gg.put('c-master', mk('c', 'Marketing meeting', 60, { description: 'Bring the plan.' }));
    const d = stubDb({ places: [PLACE], properties: [DEAL] });
    const ask = async (prompt, schema) => {
      asked.push(prompt);
      if (schema.properties.lines) return { lines: [] };
      const meeting = /Marketing meeting/.test(prompt), both = /GK: Showing/.test(prompt) && /Showing at/.test(prompt);
      const v = { work: 'yes', kind: meeting ? 'other_work' : 'buyer_showing', cancelled: false, place: meeting ? -1 : 0, agentInitials: '' };
      if (schema.properties.sameEvent) v.sameEvent = both && !meeting;
      return v;
    };
    await runCalendar({ cfg: cfgFor(freshHome('twice')), client: d, cal: gg, ask, log: () => {} });
    check('twice: one showing and one meeting stored', d.T.calendar_events.map(r => r.kind + ' ' + r.copies.length).sort(), ['listing_showing 2', 'other_work 1']);
    check('twice: only the showing\'s notes are asked about', asked.filter(p => /^These are the notes/.test(p)).map(p => /Bring the plan/.test(p)), [false]);
  }

  /* ----- without the key the job aborts, visibly ----- */
  {
    const home = freshHome('nokey');
    const r = await runCalendar({ cfg: { home }, client: stubDb(), cal: fakeGoogle(NYC_LIST), ask: null, log: () => {} });
    check('no Anthropic key: aborted with a plain sentence', r, { aborted: 'No Anthropic key in the helper config' });
    const runner = createRunner({ jobs: { calendar: async () => r }, last: {} });
    await runner.tick(new Date());
    check('the runner records it as a failed run (so /health shows it)', runner.lastRuns().calendar.ok, false);
  }

  /* ----- the runner passes the leads job to the schedule: it runs at 05:00 and is not due without a leads job ----- */
  {
    const ran = []; const quiet = {};
    ['de', 'scan', 'backup', 'factsBackup'].forEach(k => { quiet[k] = new Date('2026-10-20T08:00:00'); });
    const withJob = createRunner({ jobs: { leads: async () => { ran.push('leads'); return { ok: true }; } }, last: quiet });
    await withJob.tick(new Date('2026-10-20T08:00:00'));
    const without = createRunner({ jobs: {}, last: quiet });
    await without.tick(new Date('2026-10-20T08:00:00'));
    check('a leads job is run by the runner once its 05:00 slot has passed, and a runner with no leads job never lists it', [ran, Object.keys(without.lastRuns())], [['leads'], []]);
  }

  /* ----- the one-time tidy of rows already stored (duplicates, tagged titles) ----- */
  {
    const { PEOPLE } = require('../helper/calendar/calendars.js');
    const tag = Object.keys(PEOPLE)[0];
    const MEET = 'https://meet.google.com/abc-defg-hij';
    const h = freshHome('tidy'), c = cfgFor(h);
    const R = (key, title, loc, ids, extra) => Object.assign({ event_key: key, copies: ids.map(i => ({ calendar: 'NYC - All', eventId: i })), title, location: loc, starts_at: iso(60), ends_at: iso(90), all_day: false,
      kind: 'other_work', cancelled: false, market: 'NYC', agent_ids: [], notes_feedback: [], changed_at: '2026-12-01T00:00:00.000Z', place_id: null, property_id: null, match_source: null, matched_by: null }, extra || {});
    const at = (min, extra) => Object.assign({ starts_at: iso(min), ends_at: iso(min + 30) }, extra || {});
    const d = stubDb({
      places: [PLACE], properties: [DEAL],
      calendar_events: [
        /* A: one meeting twice; the later row has the link and an agent */
        R('a-2', 'Walkthrough', '575 Madison ; ' + MEET, ['a2'], at(100, { agent_ids: ['r1'], place_id: 'pl1', property_id: 'pr1', match_source: 'claude', matched_by: 'claude' })),
        R('a-1', '[DE] Walkthrough [' + tag + ']', '575 Madison ', ['a1'], at(100)),
        /* B: a duplicate pair where the later key has feedback: it survives */
        R('b-1', 'Review call', 'https://url.us.m.mimecastprotect.com/s/Zx9?domain=meet.google.com', ['b1'], at(200)),
        R('b-2', 'Review call [tasks]', MEET, ['b2'], at(200)),
        /* C: two rows with feedback: both stay */
        R('c-1', 'Signing', '12 Test St', ['c1'], at(300)),
        R('c-2', 'Signing', '12 Test St ; ' + MEET, ['c2'], at(300)),
        /* D: only a tag; E, F: same time and title, two different streets; G: tags the team typed */
        R('d-1', 'Open house [EXTERNAL]', '', ['d1'], at(400)),
        R('e-1', 'Showing', '12 Test St, 4A', ['e1'], at(500)),
        R('e-2', 'Showing', '99 Other Ave', ['e2'], at(500)),
        R('g-1', '[Hold] Canceled: Walkthrough [DE]', '', ['g1'], at(600))
      ],
      showing_feedback: [{ event_key: 'b-2' }, { event_key: 'c-1' }, { event_key: 'c-2' }]
    });
    /* the seen cache already knows the rows' copies, by their old keys */
    fs.writeFileSync(path.join(h, 'calendar-seen.json'), JSON.stringify({ groups: { 'a-1': { changedAt: '', work: 'yes', at: 'x', v: 2 }, 'a-2': { changedAt: '', work: 'yes', at: 'x', v: 2 }, 'b-1': { changedAt: '', work: 'yes', at: 'x', v: 2 } },
      copies: { 'NYC - All/a1': { key: 'a-1', work: 'yes' }, 'NYC - All/a2': { key: 'a-2', work: 'yes' }, 'NYC - All/b1': { key: 'b-1', work: 'yes' } }, answers: {} }));
    const lines = [], gg = fakeGoogle(NYC_LIST);
    /* a waiting removal keeps the job from reading Google (an empty read would count every stored copy as deleted) */
    const hold = () => fs.writeFileSync(path.join(h, 'calendar-pending.json'), JSON.stringify([{ calendar: 'NYC - All', eventId: 'nope', removed: true }]));
    const go = () => { hold(); return runCalendar({ cfg: c, client: d, cal: gg, ask: stubAsk([]), log: m => lines.push(m) }); };
    await go();
    const T = () => d.T.calendar_events, by = k => T().find(r => r.event_key === k);
    check('tidy: duplicates merged, the row with feedback kept, two with feedback left, different streets apart', T().map(r => r.event_key).sort(), ['a-1', 'b-2', 'c-1', 'c-2', 'd-1', 'e-1', 'e-2', 'g-1']);
    check('tidy: the earliest key kept, copies and agents joined, link taken from the row that had it', [by('a-1').copies.map(x => x.eventId), by('a-1').agent_ids, by('a-1').place_id, by('a-1').property_id, by('a-1').match_source], [['a1', 'a2'], ['r1'], 'pl1', 'pr1', 'claude']);
    check('tidy: the feedback row keeps its key and takes the copies', [by('b-2').copies.map(x => x.eventId), by('b-2').title], [['b2', 'b1'], 'Review call']);
    check('tidy: titles lose the sync tags, keep what the team typed and Canceled', [by('a-1').title, by('d-1').title, by('g-1').title], ['Walkthrough', 'Open house', '[Hold] Canceled: Walkthrough']);
    check('tidy: a moved deal moves the survivor\'s feedback with it only when the survivor has some', d.rpcs.map(x => x.args.p_event_key), ['a-1']);
    const seenNow = JSON.parse(fs.readFileSync(path.join(h, 'calendar-seen.json'), 'utf8'));
    check('tidy: the seen cache points every merged copy at the survivor, so none returns as a new row', [seenNow.copies['NYC - All/a1'].key, seenNow.copies['NYC - All/a2'].key, seenNow.copies['NYC - All/b1'].key, seenNow.groups['a-2'], seenNow.groups['b-1']], ['a-1', 'a-1', 'b-2', undefined, undefined]);
    check('tidy: one plain line with the counts, no titles', lines.filter(l => /tidied/.test(l)), ['calendar: tidied stored events: 2 duplicate rows merged into others, 4 titles cleaned, 1 sets left apart because two had notes, 8 rows now']);
    check('tidy: the marker is saved in the calendar state', loadState(h).tidied, 'join-copies-2');
    /* once: a new duplicate stored later is not touched by a later run */
    d.T.calendar_events.push(R('h-1', 'Late call', '', ['h1'], at(700)), R('h-2', 'Late call [tasks]', MEET, ['h2'], at(700)));
    lines.length = 0;
    await go();
    check('tidy: it runs once (a later run leaves new rows and says nothing about it)', [T().length, by('h-2').title, lines.filter(l => /tidied/.test(l)).length], [10, 'Late call [tasks]', 0]);
    check('tidy: the marker stays', loadState(h).tidied, 'join-copies-2');
  }

  /* a tidy that cannot read the notes does nothing and tries again */
  {
    const h = freshHome('tidy-nofb'), c = cfgFor(h);
    const d = stubDb({ calendar_events: [{ event_key: 'x-1', copies: [{ calendar: 'NYC - All', eventId: 'x1' }], title: 'Walkthrough [tasks]', location: '', starts_at: iso(60), ends_at: iso(90), all_day: false, agent_ids: [], notes_feedback: [] }] });
    delete d.T.showing_feedback;
    const lines = [];
    fs.writeFileSync(path.join(h, 'calendar-pending.json'), JSON.stringify([{ calendar: 'NYC - All', eventId: 'nope', removed: true }]));
    await runCalendar({ cfg: c, client: d, cal: fakeGoogle(NYC_LIST), ask: stubAsk([]), log: m => lines.push(m) });
    check('tidy: notes unreadable: no row touched, no marker, a plain line', [d.T.calendar_events[0].title, loadState(h).tidied || null, lines.some(l => /one-time tidy.*waits/.test(l))], ['Walkthrough [tasks]', null, true]);
  }

  /* ----- end to end: two copies of one showing, one personal event ----- */
  const home = freshHome('main');
  const cfg = cfgFor(home);
  const g = fakeGoogle(NYC_LIST);
  const db = stubDb({ places: [PLACE], properties: [DEAL] });
  g.put('c-all', mk('a1', 'KC - Showing 12 Test St', 60, { location: '12 Test St', description: 'Buyers loved the light; no price talk', attendees: [{ email: 'guest@example.com' }] }));
  g.put('c-master', mk('m1', '[DE] Showing 12 Test St', 60, { location: '12 Test St' }));
  g.put('c-all', mk('a2', 'Dentist - Dr Smithson', 120));
  const asked = [];
  const lines = [];
  const run = (o) => runCalendar(Object.assign({ cfg, client: db, cal: g, ask: stubAsk(asked), log: m => lines.push(m) }, o || {}));
  let r = await run();
  check('first run: read, judged and stored', [r.read, r.asked, r.work, r.personal, r.unsure, r.removed, r.waiting], [3, 2, 1, 1, 0, 0, 0]);
  check('one row, both copies, the copy without [tags] gives the title', db.T.calendar_events.map(e => [e.title, e.copies.length]), [['KC - Showing 12 Test St', 2]]);
  const row = db.T.calendar_events[0];
  check('matched to its place and listing deal, by Claude', [row.place_id, row.property_id, row.match_source, row.market, row.kind], ['pl1', 'pr1', 'claude', 'NYC', 'listing_showing']);
  check('the agent is the calendar person or initials that are roster ids', row.agent_ids.every(a => /^[a-z-]+$/.test(a)), true);
  check('the feedback follows the deal (move_feedback called once)', db.rpcs.map(x => [x.name, x.args.p_property]), [['move_feedback', 'pr1']]);
  check('the personal title was never sent to the database', db.sent.join('\n').indexOf('Dentist'), -1);
  check('no guest address or notes in anything stored', db.sent.join('\n').indexOf('guest@example.com') === -1 && db.sent.join('\n').indexOf('Buyers loved') === -1, true);
  check('the personal title is in no helper file either', ['calendar-seen.json', 'calendar-pending.json', 'calendar-sync.json'].every(f => !fs.existsSync(path.join(home, f)) || fs.readFileSync(path.join(home, f), 'utf8').indexOf('Dentist') === -1), true);
  check('the log line holds counts only', lines.length === 1 && /^calendar: read 3, asked 2, work 1, personal 1, unsure 0, removed 0, waiting 0$/.test(lines[0]), true);
  check('the verdict prompts hold no notes or guests (only the notes call, for a work event, sees notes)', asked.filter(p => /Title:/.test(p)).every(p => p.indexOf('guest@example.com') === -1 && p.indexOf('no price talk') === -1), true);

  /* ----- nothing changed: nothing asked ----- */
  asked.length = 0;
  r = await run();
  check('second run: nothing changed, nothing asked', [r.read, r.asked, r.waiting, asked.length], [0, 0, 0, 0]);

  /* ----- a changed event is asked again; the deal is the same so feedback isn't moved again ----- */
  g.put('c-all', mk('a1', 'KC - Showing 12 Test St (bring keys)', 60, { location: '12 Test St', updated: '2026-12-05T00:00:00.000Z' }));
  r = await run();
  check('a changed copy is asked again, once', [r.read, r.asked, r.work], [1, 1, 1]);
  check('the stored title follows', db.T.calendar_events[0].title, 'KC - Showing 12 Test St (bring keys)');
  check('same deal: move_feedback not called again', db.rpcs.length, 1);

  /* ----- a person's link is never overridden ----- */
  db.T.calendar_events[0].match_source = 'person'; db.T.calendar_events[0].property_id = 'prX'; db.T.calendar_events[0].place_id = 'plX'; db.T.calendar_events[0].matched_by = 'KC';
  const before = db.sent.length;
  g.put('c-all', mk('a1', 'KC - Showing 12 Test St (moved note)', 60, { location: '12 Test St', updated: '2026-12-06T00:00:00.000Z' }));
  r = await run();
  const w = JSON.parse(db.sent[before]);
  check('a person-linked row: the write leaves place, deal, source, who and market out', ['place_id', 'property_id', 'match_source', 'matched_by', 'market'].some(k => k in w), false);
  check('... and the row keeps the person\'s deal', [db.T.calendar_events[0].property_id, db.T.calendar_events[0].match_source], ['prX', 'person']);
  check('... and move_feedback is not called for it', db.rpcs.length, 1);

  /* ----- retitled personal: the row leaves the page ----- */
  g.put('c-all', mk('a1', 'Birthday dinner', 60, { updated: '2026-12-07T00:00:00.000Z' }));
  g.put('c-master', mk('m1', 'Birthday dinner', 60, { updated: '2026-12-07T00:00:00.000Z' }));
  r = await run();
  check('a work event retitled personal: its row is removed, not written', [db.T.calendar_events.length, r.personal, r.removed], [0, 1, 1]);
  check('the new personal title never reached the database', db.sent.join('\n').indexOf('Birthday'), -1);

  /* ----- deleted in Google: one copy, then every copy ----- */
  g.put('c-all', mk('a3', 'KC - Showing 12 Test St', 300, { location: '12 Test St' }));
  g.put('c-master', mk('m3', '[DE] Showing 12 Test St', 300, { location: '12 Test St' }));
  await run();
  check('a showing with two copies stored', db.T.calendar_events.map(e => e.copies.length), [2]);
  g.del('c-master', 'm3');
  r = await run();
  check('one copy deleted: the row stays with the other', db.T.calendar_events.map(e => e.copies.map(c => c.eventId)), [['a3']]);
  g.del('c-all', 'a3');
  r = await run();
  check('every copy deleted: the row goes', [db.T.calendar_events.length, r.removed], [0, 1]);

  /* ----- a 410: a full read; a stored copy it doesn't return is treated as deleted ----- */
  g.put('c-all', mk('b1', 'KC - Showing 12 Test St', 500, { location: '12 Test St' }));
  g.put('c-all', mk('b2', 'GK: Showing 12 Test St', 700, { location: '12 Test St' }));
  await run();
  check('two showings stored', db.T.calendar_events.length, 2);
  delete g.held['c-all'].b2;   // gone from Google without a cancelled item (a full read lists no removals)
  g.gone['c-all'] = true;
  r = await run();
  check('after a 410 and a full read the copy it didn\'t return is removed', [db.T.calendar_events.map(e => e.copies[0].eventId), r.removed], [['b1'], 1]);

  /* ----- unsure: not stored, on Matt's list; his answer ----- */
  g.put('c-all', mk('u1', 'Maybe the Jones thing', 900));
  r = await run();
  check('unsure: nothing inserted', [r.unsure, db.T.calendar_events.length, db.sent.join('\n').indexOf('Jones')], [1, 1, -1]);
  const rev = Review.load(home); 
  check('the review file holds its title, time, location and copy reference only', [rev.items.length, rev.items[0].title, rev.items[0].copies, Object.keys(rev.items[0]).sort()], [1, 'Maybe the Jones thing', [{ calendar: 'NYC - All', eventId: 'u1' }], ['copies', 'end', 'key', 'location', 'start', 'title']]);
  check('calendar-seen.json holds no title', fs.readFileSync(path.join(home, 'calendar-seen.json'), 'utf8').indexOf('Jones'), -1);
  asked.length = 0;
  r = await run();
  check('an unsure group is not asked again', [r.asked, asked.length], [0, 0]);

  /* ----- an unsure answer from an older prompt is asked again; work and personal answers stay cached ----- */
  {
    const h2 = freshHome('promptv'), cfg2 = cfgFor(h2);
    const g2 = fakeGoogle(NYC_LIST), db2 = stubDb({ places: [PLACE], properties: [DEAL] });
    g2.put('c-all', mk('v1', 'Maybe the Jones thing', 900));
    g2.put('c-all', mk('v2', 'Dentist - Dr Smithson', 120));
    const log2 = [];
    const surely = async (p, s) => stubAsk(log2)(p.replace('Maybe', 'Surely'), s);
    const go = ask => runCalendar({ cfg: cfg2, client: db2, cal: g2, ask: ask || stubAsk(log2), log: () => {} });
    const seenFile = path.join(h2, 'calendar-seen.json');
    const old = () => { const d = JSON.parse(fs.readFileSync(seenFile, 'utf8')); Object.keys(d.groups).forEach(k => { delete d.groups[k].v; }); fs.writeFileSync(seenFile, JSON.stringify(d)); };
    let r2 = await go();
    check('prompt version: first run, one unsure and one personal', [r2.asked, r2.unsure, r2.personal, Review.load(h2).items.length], [2, 1, 1, 1]);
    check('prompt version: the cache records the version', Object.keys(JSON.parse(fs.readFileSync(seenFile, 'utf8')).groups).every(k => JSON.parse(fs.readFileSync(seenFile, 'utf8')).groups[k].v === require("../helper/calendar/classify.js").PROMPT_VERSION), true);
    r2 = await go();
    check('prompt version: same version, nothing asked again', r2.asked, 0);
    old();
    r2 = await go();
    check('prompt version: an unsure from an older prompt is asked again, the personal one is not', [r2.asked, r2.unsure], [1, 1]);
    check('prompt version: still unsure stays on the list once', Review.load(h2).items.length, 1);
    r2 = await go();
    check('prompt version: the new answer carries the new version, so it is not asked again', r2.asked, 0);
    old();
    r2 = await go(surely);
    check('prompt version: re-asked and now work: stored, and gone from the review list', [r2.asked, r2.work, db2.T.calendar_events.length, Review.load(h2).items.length], [1, 1, 1, 0]);
    /* Matt's own answer on an old unsure is not re-asked */
    g2.put('c-all', mk('v3', 'Maybe the Smith thing', 950));
    await go();
    const k = Review.load(h2).items[0].key;
    const d = JSON.parse(fs.readFileSync(seenFile, 'utf8')); d.answers[k] = 'personal'; fs.writeFileSync(seenFile, JSON.stringify(d));
    old();
    r2 = await go();
    check('prompt version: an old unsure Matt already answered is not re-asked', r2.asked, 0);
  }

  /* ---------- nearest-first, start times, more done in the same budget ---------- */
  {
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    /* a fake Google whose single-event fetch takes a moment, counts how many run at once and notes the order */
    const slowGoogle = (list, ms) => {
      const gg = fakeGoogle(list), one = gg.event;
      gg.live = 0; gg.maxLive = 0; gg.order = [];
      gg.event = async (id, eid) => { gg.order.push(eid); gg.live++; gg.maxLive = Math.max(gg.maxLive, gg.live); await sleep(ms); try { return await one(id, eid); } finally { gg.live--; } };
      return gg;
    };
    /* a stub Claude that takes a moment and counts how many run at once */
    const slowAsk = (ms, opts) => {
      const base = stubAsk([], opts), a = async (p, s) => { a.live++; a.maxLive = Math.max(a.maxLive, a.live); a.prompts.push(p); if (opts && opts.tick) opts.tick(); await sleep(ms); try { return await base(p, s); } finally { a.live--; } };
      a.live = 0; a.maxLive = 0; a.prompts = []; return a;
    };

    /* ----- concurrency never passes 6 fetches or 4 asks, and does reach them ----- */
    {
      const h = freshHome('conc'), c = cfgFor(h);
      const gg = slowGoogle(NYC_LIST, 15), d = stubDb({ places: [PLACE], properties: [DEAL] }), a = slowAsk(15);
      for (let i = 0; i < 40; i++) gg.put(i % 2 ? 'c-all' : 'c-master', mk('p' + i, 'Pickup ' + i, 10 + i * 7));
      const r = await runCalendar({ cfg: c, client: d, cal: gg, ask: a, log: () => {} });
      check('concurrency: 40 groups all judged in one run', [r.read, r.personal, r.waiting], [40, 40, 0]);
      check('concurrency: never more than 6 fetches at once, and 6 were used', [gg.maxLive <= 6, gg.maxLive], [true, 6]);
      check('concurrency: never more than 4 Claude calls at once, and 4 were used', [a.maxLive <= 4, a.maxLive], [true, 4]);
    }
    /* work events ask twice (verdict and notes): the 4 still holds across both */
    {
      const h = freshHome('conc2'), c = cfgFor(h);
      const gg = slowGoogle(NYC_LIST, 5), d = stubDb({ places: [PLACE], properties: [DEAL] }), a = slowAsk(15);
      for (let i = 0; i < 24; i++) gg.put('c-all', mk('w' + i, 'Showing ' + i + ' 12 Test St', 10 + i * 60, { location: '12 Test St', description: 'Notes ' + i }));
      const r = await runCalendar({ cfg: c, client: d, cal: gg, ask: a, log: () => {} });
      check('concurrency: work events (verdict + notes asks) stay at 4 at once', [r.work, a.maxLive <= 4, a.maxLive], [24, true, 4]);
      check('concurrency: the rows are all written, once each', [d.T.calendar_events.length, new Set(d.T.calendar_events.map(e => e.event_key)).size], [24, 24]);
    }

    /* ----- the budget still stops new work ----- */
    {
      const h = freshHome('budget'), c = cfgFor(h);
      const gg = slowGoogle(NYC_LIST, 1), d = stubDb({ places: [PLACE], properties: [DEAL] });
      let t = 0;
      const a = slowAsk(5, { tick: () => { t += 1000; } });
      for (let i = 0; i < 40; i++) gg.put('c-all', mk('q' + i, 'Pickup ' + i, 10 + i * 7));
      const r = await runCalendar({ cfg: c, client: d, cal: gg, ask: a, clock: () => t, budgetMs: 3000, log: () => {} });
      check('budget: stopped starting new work (a few groups, not 40)', [a.prompts.length >= 3, a.prompts.length <= 8, r.waiting > 0], [true, true, true]);
      check('budget: what was judged left the queue, the rest waits', [r.personal + r.waiting], [40]);
      const later = await runCalendar({ cfg: c, client: d, cal: gg, ask: a, clock: (() => { let u = 0; return () => u; })(), budgetMs: 10000, log: () => {} });
      check('budget: the next run finishes the rest and asks nothing twice', [later.waiting, a.prompts.length], [0, 40]);
    }

    /* ----- nearest-first through the job: near work before the old past ----- */
    {
      const h = freshHome('order'), c = cfgFor(h);
      const gg = slowGoogle(NYC_LIST, 1), d = stubDb({ places: [PLACE], properties: [DEAL] });
      let t = 0;
      const a = slowAsk(2, { tick: () => { t += 1000; } });
      for (let i = 0; i < 40; i++) gg.put('c-all', mk('old' + i, 'Pickup Old ' + i, -(60 * 24 * (10 + i))));
      for (let i = 0; i < 30; i++) gg.put('c-master', mk('near' + i, 'Pickup Near ' + i, 60 * (i + 1)));
      await runCalendar({ cfg: c, client: d, cal: gg, ask: a, clock: () => t, budgetMs: 4000, log: () => {} });
      check('order: with little time, only near events were asked', a.prompts.length > 0 && a.prompts.every(p => /Pickup Near/.test(p)), true);
      const waiting = loadPending(h);
      check('order: the waiting list is saved with starts, nearest first', [waiting.every(w => 'start' in w), waiting.some(w => /^near/.test(w.eventId))], [true, true]);
    }

    /* ----- two copies, one start, two calendars: next to each other, one group, one ask ----- */
    {
      const h = freshHome('twins'), c = cfgFor(h);
      const gg = slowGoogle(NYC_LIST, 1), d = stubDb({ places: [PLACE], properties: [DEAL] }), a = slowAsk(1);
      for (let i = 0; i < 60; i++) gg.put('c-all', mk('f' + i, 'Pickup ' + i, 10 + i * 5));
      gg.put('c-all', mk('twinA', 'KC - Showing 12 Test St', 127, { location: '12 Test St' }));
      for (let i = 0; i < 60; i++) gg.put('c-master', mk('g' + i, 'Pickup G' + i, 13 + i * 5));
      gg.put('c-master', mk('twinB', '[DE] Showing 12 Test St', 127, { location: '12 Test St' }));
      const r = await runCalendar({ cfg: c, client: d, cal: gg, ask: a, asksADay: 300, log: () => {} });
      const ia = gg.order.indexOf('twinA'), ib = gg.order.indexOf('twinB');
      check('twins: fetched next to each other (one chunk) although read 60 apart', [ia >= 0, Math.abs(ia - ib)], [true, 1]);
      check('twins: one group, one row with both copies, one verdict ask', [d.T.calendar_events.length, d.T.calendar_events[0].copies.length, a.prompts.filter(p => /Title:/.test(p) && /Showing 12 Test St/.test(p)).length], [1, 2, 1]);
      check('twins: and nothing is left', r.waiting, 0);
    }

    /* ----- old refs: dropped, one full read, nothing already judged is asked again, removals kept ----- */
    {
      const h = freshHome('migrate'), c = cfgFor(h);
      const gg = fakeGoogle(NYC_LIST), d = stubDb({ places: [PLACE], properties: [DEAL] }), asked2 = [];
      gg.put('c-all', mk('k1', 'KC - Showing 12 Test St', 60, { location: '12 Test St' }));
      gg.put('c-all', mk('k2', 'Pickup kids', 90));
      const lines2 = [];
      const go = () => runCalendar({ cfg: c, client: d, cal: gg, ask: stubAsk(asked2), log: m => lines2.push(m) });
      await go();
      check('migrate: set-up run judged both', [asked2.filter(p => /Title:/.test(p)).length, d.T.calendar_events.length], [2, 1]);
      /* the queue as the old code left it: refs without start, and a removal */
      fs.writeFileSync(path.join(h, 'calendar-pending.json'), JSON.stringify([{ calendar: 'NYC - All', eventId: 'k1', updated: 'x' }, { calendar: 'NYC - All', eventId: 'k2', updated: 'x' }, { calendar: 'NYC - All', eventId: 'nope', removed: true }]));
      const tokens = JSON.stringify(loadState(h).sync);
      asked2.length = 0; lines2.length = 0; gg.log.events = 0;
      const r = await go();
      check('migrate: one plain line says so, then the usual count line', [lines2.length, /start times/.test(lines2[0]), /^calendar: read /.test(lines2[1])], [2, true, true]);
      check('migrate: the old refs are gone and a full read re-queued the year (events were read)', [gg.log.events > 0, r.read], [true, 2]);
      check('migrate: the sync tokens were replaced by the full read', JSON.stringify(loadState(h).sync) !== tokens || gg.log.events > 0, true);
      check('migrate: already-judged groups are not asked again (seen cache)', [r.asked, asked2.filter(p => /Title:/.test(p)).length, r.waiting], [0, 0, 0]);
      check('migrate: the removal was kept and handled, not lost', loadPending(h).some(p => p.eventId === 'nope'), false);
      lines2.length = 0;
      await go();
      check('migrate: it happens once; the next run is quiet', lines2.length, 1);
    }
    /* a removal is not dropped even while old refs are */
    {
      const h = freshHome('migrate2'), c = cfgFor(h);
      fs.writeFileSync(path.join(h, 'calendar-pending.json'), JSON.stringify([{ calendar: 'NYC - All', eventId: 'a' }, { calendar: 'NYC - All', eventId: 'gone', removed: true }]));
      const { dropUnstarted } = require('../helper/calendar/read.js');
      dropUnstarted(h);
      check('migrate: dropUnstarted keeps a removal', loadPending(h), [{ calendar: 'NYC - All', eventId: 'gone', removed: true }]);
    }
  }

  /* ---------- Task 6: the review routes, owner only ---------- */
  const { createApi } = require('../helper/calendar/review.js');
  const members = [{ user_id: 'u-owner', role: 'owner', active: true }, { user_id: 'u-team', role: 'team', active: true }, { user_id: 'u-old', role: 'owner', active: false }];
  const rdb = { select: async (t, m) => members.filter(x => x.user_id === m.user_id) };
  const tokens = { 'tok-owner': 'u-owner', 'tok-team': 'u-team', 'tok-old': 'u-old', 'tok-stranger': 'u-nobody' };
  const urls = [];
  const rfetch = async (url, init) => {
    urls.push(url);
    const t = String(init.headers.authorization || '').replace('Bearer ', '');
    return tokens[t] ? { ok: true, json: async () => ({ id: tokens[t] }) } : { ok: false, status: 401, json: async () => ({}) };
  };
  const api = createApi({ cfg: Object.assign({ supabaseUrl: 'https://x.supabase.test', publishableKey: 'pk' }, cfg), db: rdb, fetch: rfetch });
  const denied = fn => fn().then(() => 'allowed', e => e.status);
  check('a paired call with no token: 403', [await denied(() => api.list({})), await denied(() => api.answer({ key: 'x', work: true }))], [403, 403]);
  check('a team member\'s token: 403, no list', await denied(() => api.list({ token: 'tok-team' })), 403);
  check('an inactive owner, a stranger and a bad token: 403', [await denied(() => api.list({ token: 'tok-old' })), await denied(() => api.list({ token: 'tok-stranger' })), await denied(() => api.list({ token: 'nope' }))], [403, 403, 403]);
  check('a team member can\'t answer either', await denied(() => api.answer({ token: 'tok-team', key: rev.items[0].key, work: true })), 403);
  check('the token is checked with GET /auth/v1/user', urls.every(u => u === 'https://x.supabase.test/auth/v1/user'), true);
  const listed = await api.list({ token: 'tok-owner' });
  check('the owner gets the list', [listed.ok, listed.items.map(i => i.title)], [true, ['Maybe the Jones thing']]);

  /* Work: re-queued with the verdict fixed as work; the next run stores it */
  const key = listed.items[0].key;
  await api.answer({ token: 'tok-owner', key, work: true });
  check('Work: the item leaves the review file', Review.load(home).items.length, 0);
  check('Work: its copies are back in the queue (references only)', loadPending(home), [{ calendar: 'NYC - All', eventId: 'u1', updated: null, start: rev.items[0].start }]);
  r = await run();
  check('Work: stored on the next run (Claude still picks the kind), though it was "unsure" before', [r.work, db.T.calendar_events.some(e => e.title === 'Maybe the Jones thing')], [1, true]);
  asked.length = 0;
  r = await run();
  check('Work: and then it is cached', r.asked, 0);

  /* Personal: the title leaves the file; only the verdict stays */
  g.put('c-all', mk('u2', 'Maybe a school thing', 1000));
  await run();
  const k2 = Review.load(home).items[0].key;
  await api.answer({ token: 'tok-owner', key: k2, work: false });
  check('Personal: the title is gone from the review file', [Review.load(home).items.length, fs.readFileSync(path.join(home, 'calendar-review.json'), 'utf8').indexOf('school')], [0, -1]);
  check('Personal: the verdict is kept, title-free', [createSeen(cfg).get(k2).work, fs.readFileSync(path.join(home, 'calendar-seen.json'), 'utf8').indexOf('school')], ['no', -1]);
  const stored = db.T.calendar_events.length;
  g.put('c-all', mk('u2', 'Maybe a school thing', 1000, { updated: '2026-12-09T00:00:00.000Z' }));
  r = await run();
  check('Personal: a later change to that event is still personal (never stored)', [r.work, db.T.calendar_events.length], [0, stored]);

  /* a new calendar: Read / Skip */
  const g2 = fakeGoogle(NYC_LIST.concat([{ id: 'c-new', summary: 'Pat - Personal' }, { id: 'c-new2', summary: 'Lee - Other' }]));
  g2.put('c-all', mk('z1', 'Showing 12 Test St', 50, { location: '12 Test St' }));
  g2.put('c-new', mk('n1', 'Showing 12 Test St', 80, { location: '12 Test St' }));
  const home2 = freshHome('calendars');
  const cfg2 = cfgFor(home2);
  const db2 = stubDb({ places: [PLACE], properties: [DEAL] });
  const api2 = createApi({ cfg: Object.assign({ supabaseUrl: 'https://x.supabase.test', publishableKey: 'pk' }, cfg2), db: rdb, fetch: rfetch });
  await runCalendar({ cfg: cfg2, client: db2, cal: g2, ask: stubAsk([]), log: () => {} });
  check('an unknown calendar is not read; its name waits on the review list', [db2.T.calendar_events.length, Review.load(home2).calendars], [1, ['Pat - Personal', 'Lee - Other']]);
  await api2.answer({ token: 'tok-owner', calendar: 'Pat - Personal', read: true });
  await api2.answer({ token: 'tok-owner', calendar: 'Lee - Other', read: false });
  const st = loadState(home2);
  check('Read goes on the read list, Skip on the skip list; the review list is empty', [st.read, st.skip, Review.load(home2).calendars], [['Pat - Personal'], ['Lee - Other'], []]);
  check('a calendar not waiting is a 404', await denied(() => api2.answer({ token: 'tok-owner', calendar: 'Nobody', read: true })), 404);
  await runCalendar({ cfg: cfg2, client: db2, cal: g2, ask: stubAsk([]), log: () => {} });
  check('the next run reads the new calendar in full', db2.T.calendar_events.length, 2);

  /* ---------- copies at one start that might be one event ---------- */
  {
    const h = freshHome('cluster'), c = cfgFor(h);
    const gg = fakeGoogle(NYC_LIST);
    gg.put('c-all', mk('s1', 'Showing 12 Test St', 40));
    gg.put('c-master', mk('s2', 'Tour for the Smiths', 40));
    const d = stubDb({ places: [PLACE], properties: [DEAL] });
    const q = [];
    const rr = await runCalendar({ cfg: c, client: d, cal: gg, ask: stubAsk(q, { sameEvent: true }), log: () => {} });
    check('same start, no location, Claude says one event: one row, asked once', [d.T.calendar_events.length, d.T.calendar_events[0].copies.length, rr.asked], [1, 2, 1]);
    const h2 = freshHome('cluster2'), c2 = cfgFor(h2), gg2 = fakeGoogle(NYC_LIST), d2 = stubDb({ places: [PLACE], properties: [DEAL] });
    gg2.put('c-all', mk('s1', 'Showing 12 Test St', 40)); gg2.put('c-master', mk('s2', 'Tour for the Smiths', 40));
    const q2 = [];
    const r2 = await runCalendar({ cfg: c2, client: d2, cal: gg2, ask: stubAsk(q2, { sameEvent: false }), log: () => {} });
    check('Claude says two events: two rows (the pair question, then each)', [d2.T.calendar_events.length, r2.asked], [2, 3]);
  }

  /* ---------- time zones: an all-day event is local midnight in its market's zone ---------- */
  check('winter midnight in New York is 05:00Z', Store.zonedMidnight('2026-12-12', 'America/New_York'), '2026-12-12T05:00:00.000Z');
  check('summer midnight in New York is 04:00Z', Store.zonedMidnight('2026-07-04', 'America/New_York'), '2026-07-04T04:00:00.000Z');
  {
    const h = freshHome('allday'), c = cfgFor(h), gg = fakeGoogle(NYC_LIST), d = stubDb({ places: [PLACE], properties: [DEAL] });
    gg.put('c-all', { id: 'd1', summary: 'Open house 12 Test St', location: '12 Test St', updated: '2026-12-01T00:00:00.000Z', start: { date: new Date(NOW + 86400000 * 3).toISOString().slice(0, 10) }, end: { date: new Date(NOW + 86400000 * 4).toISOString().slice(0, 10) } });
    await runCalendar({ cfg: c, client: d, cal: gg, ask: stubAsk([]), log: () => {} });
    const e = d.T.calendar_events[0];
    check('an all-day event is stored all_day, at a local midnight', [e.all_day, /T0[45]:00:00\.000Z$/.test(e.starts_at)], [true, true]);
  }

  /* ---------- 1,000 changes across runs: every one judged, none lost, none asked twice ---------- */
  {
    const h = freshHome('thousand'), c = cfgFor(h), gg = fakeGoogle(NYC_LIST), d = stubDb({ places: [PLACE], properties: [DEAL] });
    for (let i = 0; i < 1000; i++) gg.put(i % 2 ? 'c-all' : 'c-master', mk('e' + i, (i % 3 === 0 ? 'Dentist ' : 'Showing 12 Test St #') + i, 10 + i * 7, i % 3 === 0 ? {} : { location: '12 Test St' }));
    let t = 0;
    const q = [];
    const ask = stubAsk(q, { tick: () => { t += 150; } });
    let runs = 0, tail = null;
    for (; runs < 100; runs++) {
      tail = await runCalendar({ cfg: c, client: d, cal: gg, ask, asksADay: 1e6, clock: () => t, log: () => {} });
      t += 60000;
      if (!tail.waiting && !loadPending(h).length && runs > 0) break;
    }
    const verdicts = q.filter(p => /Title:/.test(p));
    const titles = verdicts.map(p => /Title: (.*)/.exec(p)[1]);
    check('1,000 changes took more than one run (a 10-second budget)', runs > 1, true);
    check('every event was asked about exactly once', [titles.length, new Set(titles).size], [1000, 1000]);
    check('every work event stored, no personal one', [d.T.calendar_events.length, d.sent.join('\n').indexOf('Dentist')], [666, -1]);
    check('the queue is empty at the end', loadPending(h).length, 0);
    check('Google\'s full list was read once', gg.log.events, 2);

    /* a helper restart mid-queue loses nothing: a brand-new run object, the same files */
    const h2 = freshHome('restart'), c2 = cfgFor(h2), gg2 = fakeGoogle(NYC_LIST), d2 = stubDb({ places: [PLACE], properties: [DEAL] });
    for (let i = 0; i < 60; i++) gg2.put('c-all', mk('r' + i, 'Showing 12 Test St #' + i, 10 + i * 7, { location: '12 Test St' }));
    const q2 = [];
    let t2 = 0;
    const crash = await runCalendar({ cfg: c2, client: d2, cal: gg2, ask: stubAsk(q2, { tick: () => { t2 += 100; }, fail: 21 }), clock: () => t2, log: () => {} }).then(() => null, e => e.message);
    check('a Claude failure mid-queue ends the run quietly (the log says why; the events wait)', crash, null);
    const left = loadPending(h2).length;
    check('what was done left the queue; the rest waits', left > 0 && left < 60, true);
    let more = 0;
    while (loadPending(h2).length && more++ < 20) await runCalendar({ cfg: c2, client: d2, cal: gg2, ask: stubAsk(q2, { tick: () => { t2 += 100; } }), clock: () => t2, log: () => {} });
    const t3 = q2.filter(p => /Title:/.test(p)).map(p => /Title: (.*)/.exec(p)[1]);
    check('after the restart every event is stored; only the one that failed was asked twice', [d2.T.calendar_events.length, t3.length - new Set(t3).size], [60, 1]);

    /* Claude too slow: the group stays queued, the run ends softly */
    const h3 = freshHome('slow'), c3 = cfgFor(h3), gg3 = fakeGoogle(NYC_LIST), d3 = stubDb({ places: [PLACE], properties: [DEAL] });
    gg3.put('c-all', mk('w1', 'Showing 12 Test St', 10, { location: '12 Test St' }));
    const slow = async () => { throw new Error("Claude didn't answer in time"); };
    const rs = await runCalendar({ cfg: c3, client: d3, cal: gg3, ask: slow, log: () => {} });
    check('a slow Claude: nothing stored, the event stays queued, the run is not an error', [d3.T.calendar_events.length, loadPending(h3).length, rs.waiting], [0, 1, 1]);
  }

  /* ----- two readings (2026-12-29): only what both call work is stored ----- */
  {
    const DAY = 1440, big = { budgetMs: 1e9 };
    const setup = (name, evs) => { const h = freshHome(name), g = fakeGoogle(NYC_LIST), d = stubDb({ places: [PLACE], properties: [DEAL] }); evs.forEach(e => g.put('c-all', e)); return { h, g, d, a: [], b: [], lines: [] }; };
    const says = (log, work) => async (p, s) => { log.push(p); const w = typeof work === 'function' ? work(p) : work; if (w instanceof Error) throw w; const v = { work: w, kind: 'other_work', cancelled: false, place: -1, agentInitials: '' }; if (s.properties.sameEvent) v.sameEvent = true; return v; };
    const go = (x, second, o) => runCalendar(Object.assign({ cfg: cfgFor(x.h), client: x.d, cal: x.g, ask: stubAsk(x.a), second, log: m => x.lines.push(m) }, big, o || {}));
    const titles = x => x.d.T.calendar_events.map(r => r.title).sort();
    const listed = x => Review.load(x.h).items.length;

    let x = setup('two-differ', [mk('a', 'Budget review', 60), mk('b', 'Spring party', 120), mk('c', 'Dentist', 180)]);
    let r = await go(x, says(x.b, p => (/party/.test(p) ? 'no' : 'yes')));
    check('two readings: what both call work is stored, what they differ on goes to the list, and a personal one is not read again', [titles(x), listed(x), r.work, r.unsure, r.personal, x.b.length], [['Budget review'], 1, 1, 1, 1, 2]);
    check('two readings: the second is asked the very same question, with nothing of the first answer', x.b.every(p => x.a.indexOf(p) !== -1), true);
    check('two readings: both count as asked', r.asked, 5);
    check('two readings: the kept answers hold no title', /Budget|party|Dentist/.test(fs.readFileSync(path.join(x.h, 'calendar-seen.json'), 'utf8')), false);

    x = setup('two-unsure', [mk('a', 'Budget review', 60)]);
    await go(x, says(x.b, 'unsure'));
    check('two readings: an unsure second reading keeps it off the page', [titles(x), listed(x)], [[], 1]);

    /* slow: hidden, still queued, only the second asked again, and it ends after three */
    x = setup('two-slow', [mk('a', 'Budget review', 60)]);
    const slow = new Error("Claude didn't answer in time");
    await go(x, says(x.b, slow));
    check('two readings: a slow second reading stores nothing and leaves the event queued', [titles(x), listed(x), loadPending(x.h).length], [[], 0, 1]);
    await go(x, says(x.b, slow));
    check('two readings: the next run asks only the second again', [x.a.length, x.b.length, titles(x)], [1, 2, []]);
    await go(x, says(x.b, slow));
    check('two readings: after three slow ones it goes to the list and is not asked again', [titles(x), listed(x), loadPending(x.h).length, x.b.length], [[], 1, 0, 3]);
    await go(x, says(x.b, 'yes'));
    check('two readings: and stays there', [titles(x), x.b.length], [[], 3]);

    x = setup('two-late', [mk('a', 'Budget review', 60)]);
    await go(x, says(x.b, slow)); await go(x, says(x.b, 'yes'));
    check('two readings: a second reading that comes a run later stores it, on one first reading', [titles(x), x.a.length, x.b.length], [['Budget review'], 1, 2]);

    x = setup('two-down', [mk('a', 'Budget review', 60)]);
    await go(x, says(x.b, new Error('529 overloaded')));
    check('two readings: with the second down nothing is stored', [titles(x), loadPending(x.h).length], [[], 1]);

    x = setup('two-unusable', [mk('a', 'Budget review', 60)]);
    await go(x, says(x.b, Object.assign(new Error('the model declined'), { unusable: true })));
    check('two readings: a second answer that can\'t be used is the list', [titles(x), listed(x), loadPending(x.h).length], [[], 1, 0]);

    /* the day's limit runs out between the two readings */
    x = setup('two-cap', [mk('a', 'Budget review', 60)]);
    const U = require('../helper/usage.js').createUsage(x.h);
    for (let i = 0; i < 119; i++) U.count('calendar');
    await go(x, says(x.b, 'yes'), { usage: U });
    check('two readings: one limit for the two: with one question left the second is not asked and nothing shows', [U.status().jobs.calendar, x.a.length, x.b.length, titles(x), loadPending(x.h).length], [120, 1, 0, [], 1]);

    /* a repeating meeting: two questions for all its dates, whichever way it goes */
    const weekly = (id, t) => [0, 1, 2, 3].map(i => mk(id + '_' + i, t, 60 + i * 7 * DAY, { recurringEventId: 'S-' + id }));
    x = setup('two-series', weekly('w', 'Budget review').concat(weekly('p', 'Spring party').map(e => Object.assign(e, { start: { dateTime: iso(500 + 7 * DAY * Number(e.id.slice(-1))) }, end: { dateTime: iso(530 + 7 * DAY * Number(e.id.slice(-1))) } }))));
    r = await go(x, says(x.b, p => (/party/.test(p) ? 'no' : 'yes')));
    check('two readings: every date of a repeating meeting takes the pair\'s answer', [x.a.length, x.b.length, x.d.T.calendar_events.length, r.unsure], [2, 2, 4, 4]);
    /* one kept from before, on a single reading, is not passed on */
    const f = path.join(x.h, 'calendar-seen.json'), kept = JSON.parse(fs.readFileSync(f, 'utf8'));
    Object.keys(kept.series).forEach(k => { delete kept.series[k].twice; kept.series[k].work = 'yes'; });
    fs.writeFileSync(f, JSON.stringify(kept));
    x.g.put('c-all', mk('p_9', 'Spring party', 500 + 35 * DAY, { recurringEventId: 'S-p' }));
    await go(x, says(x.b, 'no'));
    check('two readings: a single reading kept from before 2026-12-29 is not enough for a new date', [x.d.T.calendar_events.length, x.b.length], [4, 3]);

    /* two groups that start together and are one event */
    x = setup('two-merged', [mk('a', 'GK: Showing', 60), mk('b', 'Showing 12 Test St', 60)]);
    await go(x, says(x.b, 'no'));
    check('two readings: copies judged together are read twice too', titles(x), []);

    /* a row on the page retitled to something the second reader won't call work leaves it */
    x = setup('two-retitled', [mk('a', 'Budget review', 60)]);
    await go(x, says(x.b, 'yes'));
    x.g.put('c-all', mk('a', 'Spring party', 60, { updated: new Date(NOW + 60000).toISOString() }));
    await go(x, says(x.b, 'no'));
    check('two readings: a stored event retitled goes when they differ', [titles(x), listed(x)], [[], 1]);

    /* hidden by the second look (0071): only Matt's "work" shows it again. The page's title is tidied, so not Google's word for word */
    { const Look = require('./calendar-second-look.js'), Rv = require('../helper/calendar/review.js'), Rd = require('../helper/calendar/read.js'), upd = n => new Date(NOW + n * 60000).toISOString();
      const hideIt = async x => { const T = x.d.T.calendar_events; await Look.hide({ rows: T, said: { [Look.idOf(T[0])]: { work: 'no' } }, feedback: new Set(), his: {}, home: x.h, now: NOW, client: { update: async (t, m, p) => { Object.assign(T.find(r => r.event_key === m.event_key), p); } } }); };
      const sayWork = async x => { const it = Rv.load(x.h).items[0], api = Rv.createApi({ cfg: cfgFor(x.h), db: { select: async () => [{ user_id: 'u', role: 'owner', active: true }] }, fetch: async () => ({ ok: true, json: async () => ({ id: 'u' }) }) }); await api.answer({ token: 't', key: it.key, work: true }); };
      const hid = x => x.d.T.calendar_events.map(r => !!r.hidden_at);
      for (const [name, title, extra] of [['plain', 'Budget review', {}], ['money', 'Offer review 2M', {}], ['invite', 'Synced invitation: Weekly Sync @ Mon Dec 14, 2026 (a@example.com)', {}], ['space', 'Team call', { location: 'Main office ' }]]) {
        x = setup('two-hidden-' + name, [mk('a', title, 60, extra)]); const memo = {};
        await go(x, says(x.b, 'yes'), { memo }); await hideIt(x); await go(x, says(x.b, 'yes'), { memo });
        check('hidden: an ordinary run leaves it hidden, on his list (' + name + ')', [hid(x), listed(x)], [[true], 1]);
        await sayWork(x); await go(x, says(x.b, 'no'), { memo });
        check('hidden: Matt\'s "work" shows it again, and it leaves his list (' + name + ')', [hid(x), listed(x)], [[false], 0]);
        x.g.put('c-all', mk('a', title, 90, Object.assign({ updated: upd(1) }, extra))); await go(x, says(x.b, 'no'), { memo });
        check('hidden: moved after that, his answer still holds (' + name + ')', [hid(x), listed(x)], [[false], 0]);
      }
      x = setup('two-hidden-moved', [mk('a', 'Budget review', 60)]); const memo = {};
      await go(x, says(x.b, 'yes'), { memo }); await hideIt(x);
      x.g.put('c-all', mk('a', 'Budget review', 90, { updated: upd(1) })); await go(x, says(x.b, 'yes'), { memo });
      check('hidden: moved in Google, both readers say work: still hidden, still on his list', [hid(x), listed(x)], [[true], 1]);
      x.g.put('c-all', mk('a', 'Budget review', 90, { updated: upd(2) })); x.g.put('c-master', mk('b', 'Budget review with Sam', 90)); await go(x, says(x.b, 'yes'), { memo });
      check('hidden: it never comes back inside another at the same time', x.d.T.calendar_events.filter(r => !r.hidden_at).map(r => r.copies.map(c => c.eventId)), [['b']]);
    }

    /* the second model turned down: the first goes on, what it calls work waits, and nothing else stops for the day */
    x = setup('two-refused', [mk('a', 'Budget review', 60), mk('b', 'Dentist', 5 * DAY), mk('c', 'Planning call', 6 * DAY), mk('d', 'Maybe the Smith thing', 7 * DAY)]);
    const U2 = require('../helper/usage.js').createUsage(x.h), no = Object.assign(new Error('404 model not found'), { status: 404 });
    r = await go(x, says(x.b, no), { usage: U2 });
    check('refused: personal and unsure ones are still judged, the work ones wait, hidden', [r.personal, r.unsure, titles(x), loadPending(x.h).length, U2.status().blocked], [1, 1, [], 2, null]);
    check('refused: the folder guesses still get answers', await U2.guard(async () => 'ok', 'folders')(), 'ok');
    { const a0 = x.a.length, b0 = x.b.length; x.g.put('c-all', mk('n', 'Pickup', 8 * DAY)); r = await go(x, says(x.b, no), { usage: U2 });
      check('refused: the next hour nothing waiting is asked again, and what is new in Google is still read', [x.a.length - a0, x.b.length - b0, r.personal, x.lines.some(l => /turned the second reading of calendar events down/.test(l))], [1, 0, 1, true]); }
    /* the paid credit is out: both readers go on through the backup, the same day */
    x = setup('two-low', [mk('a', 'Budget review', 60), mk('b', 'Zed lunch', 5 * DAY)]);
    { const low = async () => { throw Object.assign(new Error('Your credit balance is too low to access the Anthropic API.'), { status: 400 }); }, yes = v => async p => ({ work: v(p), kind: 'other_work', cancelled: false, place: -1, agentInitials: '' });
      const U3 = require('../helper/usage.js').createUsage(x.h);
      await go(x, Object.assign((...a) => low(...a), { backup: yes(p => (/Zed/.test(p) ? 'no' : 'yes')) }), { usage: U3, ask: Object.assign((...a) => low(...a), { backup: yes(() => 'yes') }) });
      check('low credit: still two readings, through the backup', [titles(x), listed(x), loadPending(x.h).length, U3.status().blocked, U3.status().limit], [['Budget review'], 1, 0, null, 150]); }
    /* while the second waits, what is on the page still follows Google's plain facts */
    x = setup('two-refused-moved', [mk('a', 'Budget review', 60)]);
    await go(x, says(x.b, 'yes'));
    x.g.put('c-all', mk('a', 'Cancelled - Budget review', 180, { updated: new Date(NOW + 60000).toISOString() }));
    await go(x, says(x.b, no));
    check('refused: a stored event moved and called off shows so, and still waits for its question', [x.d.T.calendar_events.map(r => [r.starts_at === new Date(iso(180)).toISOString(), !!r.cancelled]), loadPending(x.h).length], [[[true, true]], 1]);
    x = setup('two-refused-set', [mk('a', 'Budget review', 60)]);
    await go(x, says(x.b, 'yes'));
    x.g.put('c-all', mk('a', 'Dentist', 60, { updated: new Date(NOW + 60000).toISOString() })); x.g.put('c-all', mk('b', 'Smith walkthrough', 60));
    const apart = async (p, s) => { x.a.push(p); const v = { work: s.properties.sameEvent || /Smith/.test(p) ? 'yes' : 'no', kind: 'other_work', cancelled: false, place: -1, agentInitials: '' }; if (s.properties.sameEvent) v.sameEvent = false; return v; };
    await go(x, says(x.b, no), { ask: apart });
    { const n = x.a.length; await go(x, says(x.b, no), { ask: apart });
      check('refused: one of two at the same time waits, the other is settled, and nothing is asked twice', [titles(x), loadPending(x.h).map(p => p.eventId), x.a.length - n], [[], ['b'], 0]); }
    x = setup('two-low-full', Array.from({ length: 8 }, (_, i) => mk('f' + i, 'Budget review ' + 'abcdefgh'[i], (i + 1) * DAY)));
    { const low = async () => { throw Object.assign(new Error('Your credit balance is too low to access the Anthropic API.'), { status: 400 }); }, y = async () => ({ work: 'yes', kind: 'other_work', cancelled: false, place: -1, agentInitials: '' }), both = () => Object.assign((...a) => low(...a), { backup: y });
      const U4 = require('../helper/usage.js').createUsage(x.h); for (let i = 0; i < 116; i++) U4.count('calendar');
      await go(x, both(), { usage: U4, ask: both() });
      check('low credit: the calendar still stops at its own 120', U4.status().jobs.calendar, 120); }
    x = setup('two-refused-series', weekly('w', 'Budget review'));
    await go(x, says(x.b, no));
    check('refused: a repeating meeting costs one question, not one a date', [x.a.length, x.b.length, loadPending(x.h).length], [1, 1, 4]);

    /* a set of copies is one event only when both readers say so */
    x = setup('two-not-one', [mk('a', 'Zed lunch', 60), mk('b', 'Budget review', 60)]);
    await go(x, async (p, s) => { x.b.push(p); const v = { work: s.properties.sameEvent || /Budget/.test(p) ? 'yes' : 'no', kind: 'other_work', cancelled: false, place: -1, agentInitials: '' }; if (s.properties.sameEvent) v.sameEvent = false; return v; });
    check('two readings: when the second says they are two events, each is read on its own', [titles(x), listed(x)], [['Budget review'], 1]);

    /* Matt's "work" is about the title he saw */
    const API = require('../helper/calendar/review.js'), answerWork = async (x, title) => {
      const it = API.load(x.h).items.find(i => i.title === title), s = createSeen(cfgFor(x.h)); s.answer(it.key, 'work', it); s.save(); API.drop(x.h, it.key);
      const R = require('../helper/calendar/read.js'); R.savePending(x.h, R.loadPending(x.h).concat(it.copies.map(c => ({ calendar: c.calendar, eventId: c.eventId, updated: null, start: iso(60) })))); };
    x = setup('said-retitled', [mk('a', 'Maybe the Smith thing', 60)]);
    await go(x, says(x.b, 'no')); await answerWork(x, 'Maybe the Smith thing'); await go(x, says(x.b, 'no'));
    check('Matt said work: it is stored on his word', titles(x), ['Maybe the Smith thing']);
    x.g.put('c-all', mk('a', 'Maybe the Smith thing', 90, { updated: new Date(NOW + 60000).toISOString() }));
    await go(x, says(x.b, 'no'));
    check('Matt said work: a new time keeps his answer', titles(x), ['Maybe the Smith thing']);
    x.g.put('c-all', mk('a', 'Dentist', 90, { updated: new Date(NOW + 120000).toISOString() }));
    await go(x, says(x.b, 'no'));
    check('Matt said work: retitled to something personal, it leaves the page', titles(x), []);

    /* another event at the same time, whichever reader is the one that doesn't call it work */
    for (const [name, other, second] of [['said-other-1', 'Dentist', 'yes'], ['said-other-2', 'Zed lunch', 'no']]) {
      x = setup(name, [mk('a', 'Maybe the Smith thing', 60)]);
      await go(x, says(x.b, 'no')); await answerWork(x, 'Maybe the Smith thing');
      /* both come from Google in one read, so they are looked at together */
      require('../helper/calendar/read.js').savePending(x.h, []);
      x.g.put('c-all', mk('a', 'Maybe the Smith thing', 60, { updated: new Date(NOW + 60000).toISOString() })); x.g.put('c-all', mk('b', other, 60));
      /* the first reader calls the pair one event; it calls the pair work only in the second case */
      const first = async (p, s) => { x.a.push(p); const pairAsked = !!s.properties.sameEvent, v = { work: /Dentist/.test(p) ? 'no' : /Zed/.test(p) ? 'yes' : 'unsure', kind: 'other_work', cancelled: false, place: -1, agentInitials: '' }; if (pairAsked) v.sameEvent = true; return v; };
      await go(x, says(x.b, second), { ask: first });
      check('Matt said work: another event at the same time is not published on it (' + other + ')', [titles(x), x.d.T.calendar_events.map(r => r.copies.map(c => c.eventId))], [['Maybe the Smith thing'], [['a']]]);
    }

    x = setup('two-none', [mk('a', 'Budget review', 60)]);
    check('two readings: no second reader to be had stops the run', [!!(await go(x, null)).aborted, titles(x)], [true, []]);
    const src2 = fs.readFileSync(path.join(__dirname, '..', 'helper', 'runner.js'), 'utf8');
    check('two readings: the desktop app always hands the job a second reader, a different model', [/second = withBackup\(makeAsk\(cfg, \{ model: SECOND_MODEL.*\{ model: SECOND_MODEL \}\)/.test(src2) && /ask: first, second,/.test(src2), require('../helper/calendar/classify.js').SECOND_MODEL !== require('../helper/calendar/classify.js').DEFAULT_MODEL], [true, true]);
  }

  /* ---------- the schedule and the runner's wiring ---------- */
  const t0 = new Date('2026-12-11T12:00:00');
  const min = n => new Date(t0.getTime() - n * 60000);
  check('due: no calendar option, never due', due(t0, {}, {}).indexOf('calendar'), -1);
  check('due: with it, due when it has never run', due(t0, {}, { calendar: true }).indexOf('calendar') !== -1, true);
  check('due: not yet (59 minutes ago)', due(t0, { calendar: min(59) }, { calendar: true }).indexOf('calendar'), -1);
  check('due: after an hour', due(t0, { calendar: min(60) }, { calendar: true }).indexOf('calendar') !== -1, true);
  check('the calendar runs once an hour (Matt, 2026-12-14), whatever waits in its queue', [CALENDAR_EVERY_MS, due(t0, { calendar: min(2) }, { calendar: true, calendarQueued: true }).indexOf('calendar')], [3600000, -1]);
  {
    let ran = 0;
    const mkRunner = last => createRunner({ jobs: { calendar: async () => { ran++; return { read: 0 }; } }, last: { calendar: last } });
    await mkRunner(min(2)).tick(t0);
    check('runner tick: 2 minutes after the last run: not run', ran, 0);
    await mkRunner(min(61)).tick(t0);
    check('runner tick: an hour after the last run: run', ran, 1);
    const noJob = createRunner({ jobs: {}, last: {} });
    await noJob.tick(t0);
    check('runner tick: no calendar job, never run', noJob.lastRuns().calendar, undefined);
    const src = fs.readFileSync(path.join(__dirname, '..', 'helper', 'runner.js'), 'utf8');
    check('startRunner wires the job to google-calendar.json', /calendar: !!o\.jobs\.calendar/.test(src) && /\.\.\.calendarJobs\(cfg, client, usage\)/.test(src), true);
    const R = require('../helper/runner.js');
    check('the job exists only once google-calendar.json does', [Object.keys(R.calendarJobs({ home: freshHome('nofile') }, {})), Object.keys((() => { const hh = freshHome('hasfile'); fs.writeFileSync(path.join(hh, 'google-calendar.json'), '{}'); return R.calendarJobs({ home: hh }, {}); })())], [[], ['calendar']]);
  }

  /* ---------- the routes are on the real server, behind pairing and the owner's token ---------- */
  {
    const { loadConfig } = require('../helper/config.js');
    const { startServer } = require('../helper/server.js');
    require('../helper/routes.js');
    const scfg = Object.assign(loadConfig(), { port: 0 });   // 0: a free port, so two test runs at once never clash
    const srv = await startServer(scfg), PORT = srv.address().port;
    const post = (p, headers, body) => new Promise((resolve, reject) => {
      const data = JSON.stringify(body || {});
      const rq = http.request({ host: '127.0.0.1', port: PORT, method: 'POST', path: p, headers: Object.assign({ 'content-type': 'application/json', origin: 'https://matthewgvc.github.io' }, headers) }, res => {
        let text = ''; res.on('data', x => { text += x; }); res.on('end', () => { let j = null; try { j = JSON.parse(text); } catch (e) { /* none */ } resolve({ status: res.statusCode, json: j }); });
      });
      rq.on('error', reject); rq.write(data); rq.end();
    });
    const paired = { 'x-gvc-pair': scfg.pairCode };
    check('unpaired: 403', (await post('/calendar/review', {}, {})).status, 403);
    const nt = await post('/calendar/review', paired, {});
    check('paired, no token: 403 and no list', [nt.status, nt.json && 'items' in nt.json], [403, false]);
    const nt2 = await post('/calendar/review/answer', paired, { key: 'x', work: true });
    check('answer: paired, no token: 403', nt2.status, 403);
    srv.close();
  }

  /* ----- nothing more than 60 days ahead is worked or stored (the 2026-12-12 stall) ----- */
  {
    const DAY = 1440, FAR = 500 * DAY, NEAR = 60;
    const h = freshHome('horizon'), c = cfgFor(h);
    const g = fakeGoogle(NYC_LIST);
    g.put('c-all', mk('near', 'Showing 12 Test St', NEAR));
    g.put('c-all', mk('far1', 'Team meeting', FAR));
    g.put('c-all', mk('far2', 'Team meeting', FAR + 7 * DAY));
    const d = stubDb({ places: [PLACE], properties: [DEAL] });
    const asked = [], lines = [];
    let r = await runCalendar({ cfg: c, client: d, cal: g, ask: stubAsk(asked), log: m => lines.push(m) });
    check('far ahead: only the near event is asked about and stored', [r.asked, r.work, d.T.calendar_events.length], [1, 1, 1]);
    check('far ahead: the two far ones stay in the queue, held, and are not counted as waiting', [r.waiting, loadPending(h).length], [0, 2]);
    check('far ahead: the log says how many are held', /waiting 0, held for later \(more than 60 days ahead\) 2$/.test(lines[lines.length - 1]), true);
    const { workable, heldBack, orderPending } = require('../helper/calendar/read.js');
    check('far ahead: workable() and orderPending() leave them out', [workable(loadPending(h), NOW).length, orderPending(loadPending(h), NOW).length], [0, 0]);
    check('far ahead: a removal is never held back', heldBack({ calendar: 'x', eventId: 'y', removed: true, start: iso(FAR) }, NOW), false);
    /* with only held refs left, Google is still read (a change must not wait behind them) */
    g.put('c-all', mk('near2', 'Showing 12 Test St again', NEAR + 60));
    asked.length = 0;
    r = await runCalendar({ cfg: c, client: d, cal: g, ask: stubAsk(asked), log: () => {} });
    check('far ahead: Google is read again although held refs remain', [r.read, r.asked, d.T.calendar_events.length], [1, 1, 2]);
    /* time passes: the first far one comes inside 60 days and is worked then */
    asked.length = 0;
    r = await runCalendar({ cfg: c, client: d, cal: g, ask: stubAsk(asked), now: NOW + 445 * DAY * 60000, log: () => {} });
    check('far ahead: once inside 60 days it is asked about and stored', [r.asked, d.T.calendar_events.some(x => (x.copies || []).some(k => k.eventId === 'far1')), loadPending(h).length], [1, true, 1]);
  }

  /* ----- the one-time clear-out of rows already stored more than 60 days ahead ----- */
  {
    const DAY = 1440;
    const h = freshHome('clearout'), c = cfgFor(h);
    const row = (key, min, ids) => ({ event_key: key, copies: ids.map(i => ({ calendar: 'NYC - All', eventId: i })), title: 'Team meeting', location: '', starts_at: iso(min), ends_at: iso(min + 30), all_day: false,
      kind: 'other_work', cancelled: false, market: 'NYC', agent_ids: [], notes_feedback: [], changed_at: '2026-12-01T00:00:00.000Z', place_id: null, property_id: null, match_source: null, matched_by: null });
    const d = stubDb({ calendar_events: [row('kNear', 600, ['n1']), row('kFar1', 500 * DAY, ['f1', 'f1b']), row('kFar2', 3000 * DAY, ['f2']), row('kOld', -100 * DAY, ['o1'])] });
    const seen = createSeen(c);
    ['kNear', 'kFar1', 'kFar2', 'kOld'].forEach(k => seen.record({ key: k, copies: [] }, 'yes'));
    seen.save();
    fs.writeFileSync(path.join(h, 'calendar-sync.json'), JSON.stringify({ sync: { 'NYC - All': 'T0', 'GVC - Master': 'T0' }, read: [], skip: [], tidied: 'join-copies-2' }));
    const lines = [];
    let r = await runCalendar({ cfg: c, client: d, cal: fakeGoogle(NYC_LIST), ask: stubAsk([]), log: m => lines.push(m) });
    check('clear-out: the far rows are deleted, the near one stays', d.T.calendar_events.map(x => x.event_key), ['kNear']);
    check('clear-out: their copies are back in the queue, held, with the row\'s start', loadPending(h).map(p => [p.eventId, p.start === iso(p.eventId === 'f2' ? 3000 * DAY : 500 * DAY)]), [['f1', true], ['f1b', true], ['f2', true]]);
    const after = createSeen(c);
    check('clear-out: their cached answers are forgotten (so they are asked again in their time), the near one\'s is kept', [!!after.get('kFar1'), !!after.get('kFar2'), !!after.get('kOld'), !!after.get('kNear')], [false, false, false, true]);
    check('clear-out: the log says it once', lines.filter(l => /taken out: 2 more than 60 days ahead .*, 1 that started more than 3 months ago/.test(l)).length, 1);
    check('clear-out: the rows were asked for with a filter, never the whole table first', JSON.stringify(d.wheres[0]).indexOf('starts_at=gt.') !== -1, true);
    const before = d.wheres.length;
    r = await runCalendar({ cfg: c, client: d, cal: fakeGoogle(NYC_LIST), ask: stubAsk([]), log: m => lines.push(m) });
    check('clear-out: the next look finds nothing to take out and says nothing', [d.T.calendar_events.map(x => x.event_key), lines.filter(l => /taken out/.test(l)).length, before > 0], [['kNear'], 1, true]);
  }

  /* ----- only the last 3 months are judged (Matt, 2026-12-14): older waiting events leave the list unjudged ----- */
  {
    const DAY = 1440;
    const h = freshHome('threemonths'), c = cfgFor(h);
    const g = fakeGoogle(NYC_LIST);
    g.put('c-all', mk('recent', 'Showing 12 Test St', -30 * DAY));
    const d = stubDb({ places: [PLACE], properties: [DEAL] });
    fs.writeFileSync(path.join(h, 'calendar-sync.json'), JSON.stringify({ sync: { 'NYC - All': 'T0', 'GVC - Master': 'T0' }, read: [], skip: [], tidied: 'join-copies-2', horizon: 'none' }));
    fs.writeFileSync(path.join(h, 'calendar-pending.json'), JSON.stringify([
      { calendar: 'NYC - All', eventId: 'recent', updated: null, start: iso(-30 * DAY) },
      { calendar: 'NYC - All', eventId: 'old1', updated: null, start: iso(-120 * DAY) },
      { calendar: 'NYC - All', eventId: 'old2', updated: null, start: iso(-300 * DAY) },
      { calendar: 'NYC - All', eventId: 'gone', removed: true }]));
    const asked = [], lines = [];
    const r = await runCalendar({ cfg: c, client: d, cal: g, ask: stubAsk(asked), log: m => lines.push(m) });
    check('3 months: the two older ones leave the list unjudged, the recent one is judged, the removal is kept and worked', [r.asked, r.waiting, lines.some(l => /2 waiting events started more than 3 months ago/.test(l))], [1, 0, true]);
    check('3 months: BACK is 92 days', require('../helper/calendar/read.js').BACK, 92 * 86400000);
  }

  /* ----- one helper process reads the stored rows and the places once, not every minute (database traffic, 2026-12-14) ----- */
  {
    const h = freshHome('memo'), c = cfgFor(h);
    const g = fakeGoogle(NYC_LIST);
    g.put('c-all', mk('m1', 'Showing 12 Test St', 60));
    const d = stubDb({ places: [PLACE], properties: [DEAL] });
    const reads = {};
    const counted = Object.assign({}, d, { select: function (t, m, cols, o) { if (!(o && o.where)) reads[t] = (reads[t] || 0) + 1; return d.select.apply(d, arguments); } });   // whole-table reads only: the window tidy's small filtered looks are not counted
    const memo = {};
    let t = 1000;
    const run = (extra) => runCalendar(Object.assign({ cfg: c, client: counted, cal: g, ask: stubAsk([]), memo, clock: () => t, budgetMs: 1e9, log: () => {} }, extra || {}));
    await run();
    g.put('c-all', mk('m2', 'Showing 12 Test St again', 120));
    t += 60000; const r2 = await run();
    g.put('c-all', mk('m3', 'A third showing 12 Test St', 180));
    t += 60000; const r3 = await run();
    check('memo: three runs, the stored rows read once and the places once, and every event still stored', [reads.calendar_events, reads.places, r2.work + r3.work, d.T.calendar_events.length], [1, 1, 2, 3]);
    t += 61 * 60000; g.put('c-all', mk('m4', 'Fourth showing 12 Test St', 240)); await run();
    check('memo: the places are read again after an hour, the stored rows not yet', [reads.calendar_events, reads.places], [1, 2]);
    t += 24 * 3600000; await run();
    check('memo: the stored rows are read again after a day', reads.calendar_events, 2);
    /* a failed run: the rows are read again next time */
    const broken = Object.assign({}, counted, { upsert: async () => { throw new Error('down'); }, insert: async () => { throw new Error('down'); } });
    g.put('c-all', mk('m5', 'Fifth showing 12 Test St', 300));
    t += 60000; await runCalendar({ cfg: c, client: counted, cal: { calendars: async () => { throw new Error('Google is down'); }, ready: () => true }, ask: stubAsk([]), memo, clock: () => t, budgetMs: 1e9, log: () => {} }).catch(() => {});
    t += 60000; await run();
    check('memo: after a run that failed, the stored rows are read again', reads.calendar_events, 3);
    /* without a memo (tests, one-off runs) every run reads, as before */
    const before = reads.calendar_events;
    await runCalendar({ cfg: c, client: counted, cal: g, ask: stubAsk([]), log: () => {} });
    check('memo: a run given none reads the stored rows itself', reads.calendar_events, before + 1);
  }

  /* ----- a repeating meeting is asked about once, not once per date (Matt, 2026-12-14) ----- */
  {
    const DAY = 1440;
    const h = freshHome('series'), c = cfgFor(h);
    const g = fakeGoogle(NYC_LIST);
    for (let i = 0; i < 5; i++) g.put('c-all', mk('team_' + i, 'Team meeting', 60 + i * 7 * DAY, { recurringEventId: 'S-team' }));
    for (let i = 0; i < 4; i++) g.put('c-all', mk('gym_' + i, 'Dentist', 120 + i * 7 * DAY, { recurringEventId: 'S-gym' }));
    for (let i = 0; i < 3; i++) g.put('c-all', mk('show_' + i, 'Showing 12 Test St', 200 + i * 7 * DAY, { recurringEventId: 'S-show' }));
    g.put('c-all', mk('team_x', 'Team meeting moved to the office', 60 + 35 * DAY, { recurringEventId: 'S-team' }));
    const d = stubDb({ places: [PLACE], properties: [DEAL] });
    const asked = [], lines = [];
    let r = await runCalendar({ cfg: c, client: d, cal: g, ask: stubAsk(asked), budgetMs: 1e9, log: m => lines.push(m) });
    const verdicts = asked.filter(p => /Title:/.test(p)).length;
    check('series: 13 dates of 3 repeating meetings and one retitled date: four paid questions, nine answered from the series', [verdicts, r.asked, r.series, r.work + r.personal, r.waiting], [4, 4, 9, 13, 0]);
    check('series: every date of the work ones is stored (with its place), none of the personal one', [d.T.calendar_events.length, d.T.calendar_events.filter(x => x.place_id === PLACE.id).length], [9, 3]);
    check('series: the log says how many', /answered from a repeating meeting 9/.test(lines[lines.length - 1]), true);
    check('series: the cache holds no title', /Team meeting|Dentist|Test St/.test(fs.readFileSync(path.join(h, 'calendar-seen.json'), 'utf8')), false);
    /* a later run: a new date of a known series costs nothing */
    g.put('c-all', mk('team_9', 'Team meeting', 60 + 42 * DAY, { recurringEventId: 'S-team' }));
    asked.length = 0;
    r = await runCalendar({ cfg: c, client: d, cal: g, ask: stubAsk(asked), budgetMs: 1e9, log: () => {} });
    check('series: a new date of a known repeating meeting is not asked about', [r.asked, r.series, r.work], [0, 1, 1]);
  }

  /* ----- review round (2026-12-14): a person's link survives, a moved-out event's old row goes, notes once per series ----- */
  {
    const DAY = 1440;
    const h = freshHome('review'), c = cfgFor(h), memo = {};
    const g = fakeGoogle(NYC_LIST), d = stubDb({ places: [PLACE], properties: [DEAL] });
    g.put('c-all', mk('lk', 'Showing somewhere', 3 * DAY));
    g.put('c-all', mk('mv', 'Showing 12 Test St', 4 * DAY, { location: '12 Test St' }));
    const asked = [];
    const go = o => runCalendar(Object.assign({ cfg: c, client: d, cal: g, ask: stubAsk(asked), memo, budgetMs: 1e9, log: () => {} }, o || {}));
    await go();
    const rowOf = id => d.T.calendar_events.find(x => (x.copies || []).some(k => k.eventId === id));
    check('review: both stored', [!!rowOf('lk'), !!rowOf('mv')], [true, true]);
    /* a person links the first one in the workspace (link_showing writes the row directly; the helper's memory doesn't see it) */
    Object.assign(rowOf('lk'), { match_source: 'person', property_id: DEAL.id, place_id: PLACE.id });
    g.put('c-all', mk('lk', 'Showing somewhere', 3 * DAY, { updated: new Date(NOW + 60000).toISOString(), description: 'bring keys' }));
    /* and the second is moved in Google to 70 days ahead */
    g.put('c-all', mk('mv', 'Showing 12 Test St', 70 * DAY, { location: '12 Test St', updated: new Date(NOW + 60000).toISOString() }));
    await go(); await go();
    check('review: the person\'s link is kept when the event is judged again from memory', [rowOf('lk').match_source, rowOf('lk').property_id], ['person', DEAL.id]);
    check('review: the row under the moved event\'s old date is gone, and its reference waits, held', [!!rowOf('mv'), loadPending(h).some(p => p.eventId === 'mv')], [false, true]);
    /* notes of a repeating meeting: asked about once */
    const h2 = freshHome('notes'), g2 = fakeGoogle(NYC_LIST), d2 = stubDb({ places: [PLACE], properties: [DEAL] }), asked2 = [];
    for (let i = 0; i < 4; i++) g2.put('c-all', mk('n' + i, 'Showing 12 Test St', 60 + i * 7 * DAY, { recurringEventId: 'S-n', location: '12 Test St', description: 'Loved the light.' }));
    g2.put('c-all', mk('n9', 'Showing 12 Test St', 60 + 28 * DAY, { recurringEventId: 'S-n', location: '12 Test St', description: 'Too small for them.' }));
    await runCalendar({ cfg: cfgFor(h2), client: d2, cal: g2, ask: stubAsk(asked2), budgetMs: 1e9, log: () => {} });
    check('review: five dates of one repeating showing: one verdict, and the notes asked about once per different text', [asked2.filter(p => /Title:/.test(p)).length, asked2.filter(p => /^These are the notes/.test(p)).length, d2.T.calendar_events.length], [1, 2, 5]);
  }

  /* ----- paid questions: a daily limit, and no hammering when Claude can't be asked (out of credit, 2026-12-12) ----- */
  {
    const h = freshHome('credit'), c = cfgFor(h);
    const g = fakeGoogle(NYC_LIST);
    for (let i = 0; i < 12; i++) g.put('c-all', mk('c' + i, 'Showing ' + i + ' at 12 Test St', 60 + i * 30));
    const d = stubDb({ places: [PLACE], properties: [DEAL] });
    let calls = 0; const lines = [];
    const broke = async () => { calls++; throw Object.assign(new Error('Your credit balance is too low to access the Anthropic API'), { status: 400 }); };
    let r = await runCalendar({ cfg: c, client: d, cal: g, ask: broke, budgetMs: 1e9, log: m => lines.push(m) });
    check('no credit: the run ends as a normal run, at most 4 questions went out (one round), every event still waits', [calls <= 4 && calls >= 1, r.work, r.waiting], [true, 0, 12]);
    check('no credit: the log says why, in one line, before the counts', lines.filter(l => /Claude turned the question down \(400: Your credit balance.*nothing asks again until tomorrow/.test(l)).length, 1);
    calls = 0;
    r = await runCalendar({ cfg: c, client: d, cal: g, ask: broke, budgetMs: 1e9, log: () => {} });
    check('no credit: later runs that day ask nothing at all', [calls, r.waiting], [0, 12]);
    /* credit is back: the same events are judged */
    const asked = [];
    r = await runCalendar({ cfg: c, client: d, cal: g, ask: stubAsk(asked), budgetMs: 1e9, now: NOW + 86400000, log: () => {} });
    check('no credit: the next day, with Claude answering again, the waiting events are judged', [r.work, r.waiting], [12, 0]);
    /* the daily limit */
    const h2 = freshHome('cap'), g2 = fakeGoogle(NYC_LIST), d2 = stubDb({ places: [PLACE], properties: [DEAL] }), lines2 = [];
    for (let i = 0; i < 12; i++) g2.put('c-all', mk('k' + i, 'Showing ' + i + ' at 12 Test St', 60 + i * 30));
    const asked2 = [];
    let r2 = await runCalendar({ cfg: cfgFor(h2), client: d2, cal: g2, ask: stubAsk(asked2), asksADay: 5, budgetMs: 1e9, log: m => lines2.push(m) });
    check('limit: 5 questions a day, the rest wait, and the log says so', [asked2.length, r2.work, r2.waiting, lines2.some(l => /today's limit of 5 questions to Claude is used/.test(l))], [5, 5, 7, true]);
    r2 = await runCalendar({ cfg: cfgFor(h2), client: d2, cal: g2, ask: stubAsk(asked2), asksADay: 5, budgetMs: 1e9, log: () => {} });
    check('limit: a later run the same day asks nothing more', [asked2.length, r2.waiting], [5, 7]);
    r2 = await runCalendar({ cfg: cfgFor(h2), client: d2, cal: g2, ask: stubAsk(asked2), asksADay: 5, budgetMs: 1e9, now: NOW + 86400000, log: () => {} });
    check('limit: the next day it carries on', [asked2.length, r2.waiting], [10, 2]);
    /* the calendar's own share */
    const h3 = freshHome('share'), g3 = fakeGoogle(NYC_LIST), asked3 = [], lines3 = [];
    for (let i = 0; i < 130; i++) g3.put('c-all', mk('s' + i, 'Showing ' + i + ' at 12 Test St', 60 + i * 30));
    const r3 = await runCalendar({ cfg: cfgFor(h3), client: stubDb({ places: [PLACE], properties: [DEAL] }), cal: g3, ask: stubAsk(asked3), budgetMs: 1e9, log: m => lines3.push(m) });
    check('limit: the calendar never takes more than 120 of the day\'s questions, and says so', [asked3.length, r3.waiting, lines3.some(l => /the calendar's 120 questions for today are used/.test(l))], [120, 10, true]);
    /* used up for the day: a cancelled showing still comes off */
    {
      const h4 = freshHome('spent'), g4 = fakeGoogle(NYC_LIST), d4 = stubDb({ places: [PLACE], properties: [DEAL] }), a4 = [];
      for (let i = 0; i < 5; i++) g4.put('c-all', mk('sp' + i, 'Showing ' + i + ' at 12 Test St', 60 + i * 30));
      const go = () => runCalendar({ cfg: cfgFor(h4), client: d4, cal: g4, ask: stubAsk(a4), usage: { guard: f => f, status: () => ({ jobs: { calendar: used } }) }, budgetMs: 1e9, log: () => {} });
      let used = 0; await go(); const before = d4.T.calendar_events.length;
      used = 120; g4.put('c-all', mk('new1', 'Showing 9 at 12 Test St', 900)); await go();
      g4.del('c-all', 'sp0'); const n = a4.length; await go();
      check('limit: used up, a cancelled showing still comes off within the hour and nothing is asked', [before, d4.T.calendar_events.length, a4.length - n], [5, 4, 0]);
    }
    /* used up for the day: a moved showing shows its new time and a called-off one says so, without a question */
    {
      const h = freshHome('spent-moved'), g = fakeGoogle(NYC_LIST), d = stubDb({ places: [PLACE], properties: [DEAL] }), a = [];
      let used = 0;
      const go = () => runCalendar({ cfg: cfgFor(h), client: d, cal: g, ask: stubAsk(a), usage: { guard: f => f, status: () => ({ jobs: { calendar: used } }) }, budgetMs: 1e9, log: () => {} });
      ['mv', 'off', 'same'].forEach((id, i) => g.put('c-all', mk(id, 'Showing ' + id + ' at 12 Test St', 60 + i * 60)));
      await go(); used = 120;
      g.put('c-all', mk('mv', 'Showing mv at 12 Test St', 6000, { updated: '2026-12-02T00:00:00.000Z' }));
      g.put('c-all', mk('off', 'CANCELLED - Showing off at 12 Test St', 120, { updated: '2026-12-02T00:00:00.000Z' }));
      const n = a.length; await go();
      const row = id => d.T.calendar_events.find(r => r.copies.some(c => c.eventId === id));
      check('limit: used up, a moved showing has its new time, a called-off one says so, nothing is asked', [row('mv').starts_at, row('mv').cancelled, row('off').cancelled, row('same').cancelled, a.length - n], [iso(6000), false, true, false, 0]);
      const one = g.log.one; await go();
      check('limit: ... and the next hour doesn\'t work them again', [g.log.one - one <= 2, a.length - n], [true, 0]);
      used = 0; await go();
      check('limit: ... and they are judged once there are questions again', [a.length - n > 0, loadPending(h).length], [true, 0]);
    }
    /* the same, when the copies don't agree, one says cancelled, or Google fails on one event */
    {
      const h = freshHome('spent-copies'), g = fakeGoogle(NYC_LIST), d = stubDb({ places: [PLACE], properties: [DEAL] });
      let used = 0, bad = null;
      const real = g.event; g.event = async (c, id) => { if (id === bad) throw new Error('Google answered 500'); return real(c, id); };
      const go = () => runCalendar({ cfg: cfgFor(h), client: d, cal: g, ask: stubAsk([]), usage: { guard: f => f, status: () => ({ jobs: { calendar: used } }) }, budgetMs: 1e9, log: () => {} });
      const at = (cal, id, min, day, title) => g.put(cal, mk(id, title || 'Showing at 12 Test St', min, { iCalUID: 'one', updated: '2026-12-' + day + 'T00:00:00.000Z' }));
      const row = () => d.T.calendar_events.find(r => r.copies.some(c => c.eventId === 'a1')) || {};
      at('c-all', 'a1', 60, '01'); at('c-master', 'a2', 60, '01'); g.put('c-all', mk('z', 'Showing z at 12 Test St', 400)); await go();
      check('copies: the two are one row', row().copies.length, 2);
      used = 120;
      at('c-all', 'a1', 6000, '02'); await go();
      check('copies: one moved, the other not yet: the old time stays', row().starts_at, iso(60));
      at('c-master', 'a2', 6000, '03'); await go();
      check('copies: both moved: the new time', row().starts_at, iso(6000));
      at('c-all', 'a1', 6000, '04', 'CANCELLED - Showing at 12 Test St'); await go();
      check('copies: one says cancelled: so does the row', row().cancelled, true);
      at('c-all', 'a1', 6000, '05'); at('c-master', 'a2', 6000, '05'); await go();
      check('copies: nothing takes cancelled off without Claude', row().cancelled, true);
      g.put('c-all', mk('new', 'Showing new at 12 Test St', 90)); at('c-master', 'a2', 7000, '06'); await go();
      bad = 'a2'; g.del('c-all', 'z'); await go().catch(() => {});
      at('c-all', 'a1', 9000, '08'); g.put('c-all', mk('other', 'Showing other at 12 Test St', 600)); bad = 'other';
      at('c-master', 'a2', 9000, '08'); await go().catch(() => {});
      check('copies: nor another at its old time', row().starts_at, iso(9000));
      check('copies: Google failing on one event doesn\'t keep a deleted one on the page', d.T.calendar_events.some(r => r.copies.some(c => c.eventId === 'z')), false);
    }
    /* a repeating showing judged again keeps the feedback it has */
    {
      const h = freshHome('notes-kept'), g = fakeGoogle(NYC_LIST), d = stubDb({ places: [PLACE], properties: [DEAL] });
      const ask = async (p, s) => s.properties.lines ? { lines: ['They liked the light.'] } : stubAsk([])(p, s);
      const go = () => runCalendar({ cfg: cfgFor(h), client: d, cal: g, ask, budgetMs: 1e9, log: () => {} });
      const put = (min, day) => g.put('c-all', mk('rep', 'AB: Open house 12 Test St', min, { recurringEventId: 'R1', description: 'They liked the light.', updated: '2026-12-' + day + 'T00:00:00.000Z' }));
      put(60, '01'); await go(); d.T.calendar_events[0].notes_feedback.push({ text: 'Lockbox 4471', at: '2026-12-01' }); put(500, '02'); await go();
      check('repeating: moved and judged again, its feedback stays', [d.T.calendar_events.length, d.T.calendar_events[0].starts_at, d.T.calendar_events[0].notes_feedback.length], [1, iso(500), 1]);
    }
    /* questions run out between a repeating showing's notes and its row: the notes are asked about again the next day */
    {
      const h = freshHome('notes-lost'), g = fakeGoogle(NYC_LIST), d = stubDb({ places: [PLACE], properties: [DEAL] });
      const asker = async (prompt, schema) => schema.properties.lines ? { lines: ['They liked the light.'] } : stubAsk([], { sameEvent: false })(prompt, schema);
      g.put('c-all', mk('rep', 'AB: Open house 12 Test St', 60, { recurringEventId: 'R1', description: 'They liked the light.' }));
      g.put('c-all', mk('mtg', 'Marketing meeting', 60));
      let left = 3; const capped = async (p, s) => { if (left-- <= 0) throw Object.assign(new Error('used'), { stopAsking: true }); return asker(p, s); };
      const go = ask => runCalendar({ cfg: cfgFor(h), client: d, cal: g, ask, budgetMs: 1e9, log: () => {} });
      await go(capped); const first = d.T.calendar_events.length; await go(asker);
      const row = d.T.calendar_events.find(r => r.copies.some(c => c.eventId === 'rep')) || {};
      check('limit: a repeating showing\'s feedback isn\'t lost when the questions run out before it is stored', [first, (row.notes_feedback || []).length], [0, 1]);
    }
    check('limit: 300 a day across every job unless told otherwise', require('../helper/usage.js').CLAUDE_A_DAY, 300);
  }

  /* ----- two stored rows that turn out to be one event: a person's work and Matt's answer win ----- */
  {
    let pairSaid = null;
    const pair = async (name, seed) => {
      const h = freshHome(name), g = fakeGoogle(NYC_LIST), d = stubDb({ places: [PLACE], properties: [DEAL] });
      const go = same => runCalendar({ cfg: cfgFor(h), client: d, cal: g, ask: stubAsk([], { sameEvent: same }), budgetMs: 1e9, log: () => {} });
      const put = up => { g.put('c-all', mk('p1', 'Showing 12 Test St', 60, { updated: up })); g.put('c-master', mk('p2', 'Visit at 12 Test St', 60, { updated: up })); };
      put('2026-12-01T00:00:00.000Z'); await go(false);
      const keys = d.T.calendar_events.map(r => r.event_key).sort();
      seed({ d, keys, h }); put('2026-12-02T00:00:00.000Z'); await go(true);
      return { keys, left: d.T.calendar_events.map(r => r.event_key).sort() };
    };
    let r = await pair('pair-plain', () => {});
    check('pair: with nobody\'s work on them, two rows become one, the first key', [r.keys.length, r.left], [2, [r.keys[0]]]);
    r = await pair('pair-fb', x => x.d.T.showing_feedback.push({ event_key: x.keys[1] }));
    check('pair: the row with feedback is the one that stays', r.left, [r.keys[1]]);
    r = await pair('pair-person', x => { x.d.T.calendar_events.find(e => e.event_key === x.keys[1]).match_source = 'person'; x.d.T.showing_feedback.push({ event_key: x.keys[0] }); });
    check('pair: people worked on both, so both stay', r.left, r.keys);
    r = await pair('pair-said', x => { const s = createSeen(cfgFor(x.h)); s.answer(x.keys[1], 'personal'); s.save(); });
    check('pair: Matt said one of them is personal, so the event goes', r.left, []);
    r = await pair('pair-said-fb', x => { x.d.T.showing_feedback.push({ event_key: x.keys[0] }); const s = createSeen(cfgFor(x.h)); s.answer(x.keys[1], 'personal'); s.save(); x.said = () => createSeen(cfgFor(x.h)).get(x.keys[0]).answered || null; pairSaid = x.said; });
    check('pair: one has feedback, Matt said the other is personal: the feedback stays, and his answer isn\'t put on it', [r.left, pairSaid()], [[r.keys[0]], null]);
    r = await pair('pair-said2', x => { const s = createSeen(cfgFor(x.h)); s.answer(x.keys[0], 'work', { title: 'Visit at 12 Test St', location: '' }); s.answer(x.keys[1], 'personal'); s.save(); });
    check('pair: two different answers from Matt: they stay apart, each as he said', r.left, [r.keys[0]]);
    r = await pair('pair-old-answer', x => { const s = createSeen(cfgFor(x.h)); s.answer(x.keys[0], 'work'); s.save(); });
    check('pair: a "work" from before titles were kept with it, on a copy changed since, settles nothing by itself', r.left, [r.keys[0]]);
  }

  /* ----- an answer Claude can't give doesn't stop the queue ----- */
  {
    const h = freshHome('unusable'), c = cfgFor(h);
    const g = fakeGoogle(NYC_LIST);
    g.put('c-all', mk('u1', 'Showing 12 Test St', 60));
    g.put('c-all', mk('u2', 'Dentist', 200));
    const d = stubDb({ places: [PLACE], properties: [DEAL] });
    const bad = async (prompt, schema) => { if (/12 Test St/.test(prompt)) throw Object.assign(new Error('the model declined'), { unusable: true }); return stubAsk([])(prompt, schema); };
    const r = await runCalendar({ cfg: c, client: d, cal: g, ask: bad, log: () => {} });
    check('unusable answer: that event goes to Matt\'s list as unsure, the other is judged, nothing waits', [r.unsure, r.personal, r.waiting, Review.load(h).items.length], [1, 1, 0, 1]);
    /* unusable notes: the event is still stored, without feedback lines */
    const h2 = freshHome('unusable-notes'), g2 = fakeGoogle(NYC_LIST);
    g2.put('c-all', mk('u3', 'Showing 12 Test St', 60, { description: 'They loved the light.' }));
    const d2 = stubDb({ places: [PLACE], properties: [DEAL] });
    const badNotes = async (prompt, schema) => { if (schema.properties.lines) throw Object.assign(new Error('cut off'), { unusable: true }); return stubAsk([])(prompt, schema); };
    const r2 = await runCalendar({ cfg: cfgFor(h2), client: d2, cal: g2, ask: badNotes, log: () => {} });
    check('unusable notes: stored as work with no feedback lines', [r2.work, r2.waiting, (d2.T.calendar_events[0] || {}).notes_feedback], [1, 0, []]);
  }

  /* ----- getting ready slower than the budget is said, not silent ----- */
  {
    const h = freshHome('slowstart'), c = cfgFor(h);
    const g = fakeGoogle(NYC_LIST);
    g.put('c-all', mk('s1', 'Showing 12 Test St', 60));
    const d = stubDb({ places: [PLACE], properties: [DEAL] });
    await runCalendar({ cfg: c, client: d, cal: g, ask: stubAsk([]), budgetMs: 1000000, log: () => {} });   // fills the store
    g.put('c-all', mk('s2', 'Showing 12 Test St later', 120));
    await runCalendar({ cfg: c, client: d, cal: g, ask: stubAsk([]), budgetMs: 1000000, log: () => {} });
    g.put('c-all', mk('s3', 'Another showing 12 Test St', 180));
    let t = 0; const slow = Object.assign({}, d, { select: async function () { t += 20000; return d.select.apply(d, arguments); } });
    const lines = [];
    const r = await runCalendar({ cfg: c, client: slow, cal: g, ask: stubAsk([]), clock: () => t, log: m => lines.push(m) });
    check('slow start: the log says how long reading the stored events took', lines.some(l => /reading the stored events took \d+ seconds/.test(l)), true);
    check('slow start: the run still works (2026-12-12: it never did, and said nothing)', [r.read, r.asked], [1, 1]);
  }

  if (failures.length) { console.log(failures.join('\n') + '\n'); console.log('calendar job: ' + failures.length + ' FAILED, ' + pass + ' passed'); process.exit(1); }
  console.log('calendar job: all ' + pass + ' checks passed');
})().catch(e => { console.error(e); process.exit(1); });
