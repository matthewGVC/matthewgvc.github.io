/* ============================================================
   The Sunday email's builder (helper/weekly-report.js, overhaul step 3).
     node scripts/test-weekly-report.js
   ============================================================ */
const R = require('../helper/weekly-report.js');
let pass = 0, fail = 0;
function check(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  ok ? pass++ : fail++;
  if (!ok) console.log('  FAIL ' + name + '\n      expected ' + JSON.stringify(want) + '\n      got      ' + JSON.stringify(got));
}
const prop = (o) => Object.assign({ id: 'p1', slug: '1-test-st', label: '1 Test St', kind: 'sale', market: 'NJ', stage: 'In contract', core: { address: '1 Test St' },
  milestones: { contractOn: { on: '2026-10-01' }, closedOn: { on: '2026-11-04' } }, match: { list: [] }, version: 1 }, o);
const empty = R.build({}, { today: '2026-11-08' });
check('empty: a subject and zero counts', [empty.subject, empty.counts], ['GVC week to 8 Nov', { live: 0, contract: 0, closed: 0, upcoming: 0, agenda: 0, errors: 0 }]);
const one = R.build({ properties: [prop()] }, { today: '2026-11-02' });
check('a closing this week is under Deal dates, once, not on the agenda', [one.counts.contract, one.counts.upcoming, /Deal dates[\s\S]*4 Nov[\s\S]*1 Test St[\s\S]*Closed \(date ahead\)/.test(one.html), one.html.split('>1 Test St<').length - 1], [1, 1, true, 1]);
check('the head figure for the listings on the market reads Active, never Live', [/>Active</.test(one.html), />Live</.test(one.html)], [true, false]);
const ccWeek = R.build({ properties: [prop({ id: 'p9', slug: '2-test-st', label: '2 Test St', core: { address: '2 Test St' }, milestones: { ccOn: { on: '2026-11-05' } } })] }, { today: '2026-11-02' });
check('a planned CC Date this week is listed under Deal dates as Contract closing', /Deal dates[\s\S]*5 Nov[\s\S]*2 Test St[\s\S]*Contract closing/.test(ccWeek.html), true);
/* stage 4: a deal that moved to Sold this week is in the closings and the change lines, not in the live sections */
const sold = R.build({ properties: [prop({ stage: 'Sold', milestones: { closedOn: { on: '2026-11-05' } } })],
  changes: [{ property_id: 'p1', field: 'stage', new_value: 'Sold', at: '2026-11-05T15:00:00Z', source: 'Asana' }] }, { today: '2026-11-08' });
check('a deal moved to Sold this week: closed counted, not live, not in contract, not in the deal dates', [sold.counts.closed, sold.counts.live, sold.counts.contract, sold.counts.upcoming], [1, 0, 0, 0]);
check('a deal moved to Sold this week: its change line is in What changed', /What changed this week[\s\S]*1 Test St[\s\S]*Sold/.test(sold.html), true);
/* stage 4: an imported past deal is in no section: its `history` change row (the import) and the first sync and Elliman read after it leave no line */
const past = prop({ id: 'h1', slug: '9-old-st', label: '9 Old St', stage: 'Sold', core: { address: '9 Old St', history: true }, milestones: { closedOn: { on: '2023-04-01' } }, created_at: '2023-04-01T12:00:00Z' });
const pastRows = { properties: [past], changes: [
  { property_id: 'h1', field: 'history', new_value: true, note: 'From Asana\'s past listings', source: 'Helper', at: '2026-11-05T15:00:00Z' },
  { property_id: 'h1', field: 'label', old_value: null, new_value: '9 Old St', source: 'Asana', at: '2026-11-06T15:00:00Z' },
  { property_id: 'h1', field: 'closePrice', old_value: null, new_value: 1500000, source: 'DE', at: '2026-11-06T16:00:00Z' }] };
const pastReport = R.build(pastRows, { today: '2026-11-08' });
check('a past deal imported this week: not in the counts, the closings or What changed', [pastReport.counts.closed, pastReport.counts.live, /9 Old St/.test(pastReport.html), /past listings/.test(pastReport.html)], [0, 0, false, false]);
const errs = R.build({ properties: [prop({ match: { list: [{ code: 'M3', key: 'M3', text: 'x', since: '2026-10-01' }, { code: 'M4', key: 'M4', text: 'y' }] } })] }, { today: '2026-11-02' });
check('one error count: the head figure and the agenda line agree', [errs.counts.errors, /1 of the 2 on the Errors page/.test(errs.html)], [2, true]);
const m34 = R.build({ properties: [prop({ match: { list: [{ code: 'M34', key: 'M34', text: 'x', since: '2026-10-30' }] } })] }, { today: '2026-11-02' });
check('an M34 line is on the agenda, by its short name', [m34.counts.agenda, /Contract closing passed/.test(m34.html)], [1, true]);
check('another market\'s edition leaves it out', R.build({ properties: [prop()] }, { today: '2026-11-02', market: 'NYC' }).counts.contract, 0);
check('no banned words', /\bDE\b|helper/.test(R.build({ properties: [prop({ match: { list: [{ code: 'M3', key: 'M3', text: 'Asana says $1; DE says $2.' }] } })] }, { today: '2026-11-02' }).html), false);
const n = R.build({ properties: [prop()], changes: [{ property_id: 'p1', at: '2026-11-01T10:00:00Z', field: null, note: 'Buyer\'s lender asked for the appraisal' },
  { property_id: 'p1', at: '2026-11-01T11:00:00Z', field: 'piece:showsheet', new_value: 'x.pdf', note: 'Showsheet made' }] }, { today: '2026-11-02' });
check('notes under What changed; pieces made under Marketing', [/What changed this week[\s\S]*appraisal/.test(n.html), /Made this week[\s\S]*1 Test St/.test(n.html), /x\.pdf/.test(n.html)], [true, true, false]);

/* stage 11d: lead lines. The read day is 2026-12-13, so the week is 6 to 12 Dec; a read day is only part-read and stays out */
const L = require('../assets/js/leads.js');
const dev = { id: 'd1', slug: 'casa-avenida', label: 'Casa Avenida', market: 'FL', status: 'active' };
const door = (o) => Object.assign({ id: 'w', label: 'Casa Avenida\'s website', dev_project_id: 'd1', paused: false, unnamed: false, last_lead_day: '2026-12-12', lead_days_ever: 20, usual_gap_days: 2 }, o);
const DOORS = [door({ id: 'w' }), door({ id: 'f', label: 'Casa Avenida\'s Facebook form', last_lead_day: '2026-12-02' }), door({ id: 'u', label: 'Not named yet', dev_project_id: null, unnamed: true, last_lead_day: null, lead_days_ever: 0, usual_gap_days: null })];
const DAYS = [{ door_id: 'w', day: '2026-12-06', n: 2 }, { door_id: 'w', day: '2026-12-12', n: 2 }, { door_id: 'w', day: '2026-12-13', n: 9 }, { door_id: 'f', day: '2026-12-05', n: 7 }];
const lead = (o) => { const state = L.stateOf([Object.assign({ status: 'on', list_version: 1, ever_on: true, read_at: '2026-12-13T10:00:00Z', error: null }, o)]); return { state, places: L.placesOf(DOORS), days: DAYS }; };
const withLeads = (leads, o, extra) => R.build(Object.assign({ devProjects: [dev], leads }, extra || {}), Object.assign({ today: '2026-12-13', nyToday: '2026-12-13' }, o));
const QUIET = 'A quiet week: nothing to report.', HEAD = />Leads<\/td>/;
const fresh = withLeads(lead());
check('on and fresh: the heading, the note, and the line with its dates, all-from and the quiet door', [HEAD.test(fresh.html), /Counts only the places we track\./.test(fresh.html),
  /Casa Avenida: 4 people came in on their own from 6 to 12 Dec, all from Casa Avenida&#39;s website\. No one has come in on their own from Casa Avenida&#39;s Facebook form since 2 Dec\./.test(fresh.html),
  /usually/.test(fresh.html.split('>Leads<')[1]), fresh.html.indexOf('>New developments<') < fresh.html.indexOf('>Leads<')], [true, true, true, false, true]);
check('the read day\'s partial count and the day before the week stay out; no quiet-week line beside the block', [/13 people|\b9 people|13 Dec/.test(fresh.html.split('>Leads<')[1].split('Open the workspace')[0]), fresh.html.includes(QUIET)], [false, false]);
check('a development with no schedule still shows the block, and the New developments section is drawn too', [/No schedule linked yet/.test(fresh.html), /1 in work/.test(fresh.html)], [true, true]);
const noDev = withLeads(lead(), {}, { devProjects: [] });
check('no live development: the block has nothing to say, and the quiet-week line stays', [HEAD.test(noDev.html), noDev.html.includes(QUIET)], [false, true]);
const dormant = withLeads(lead(), {}, { devProjects: [Object.assign({}, dev, { status: 'dormant' })] });
check('a place tied to a dormant development gets no line', [/Casa Avenida:/.test(dormant.html), HEAD.test(dormant.html), dormant.html.includes(QUIET)], [false, false, true]);
const days1 = (d) => Object.assign(lead(), { days: d });
const one1 = withLeads(days1([{ door_id: 'w', day: '2026-12-08', n: 1 }]));
check('one person is "1 person", and "all from" the one place', /1 person came in on their own from 6 to 12 Dec, all from/.test(one1.html), true);
const onlyQuiet = withLeads(Object.assign(lead(), { days: [] }));
check('nobody that week: the quiet sentence alone, no "0 people", no "usually"', [/Casa Avenida: No one has come in on their own from Casa Avenida&#39;s Facebook form since 2 Dec\./.test(onlyQuiet.html), /0 people/.test(onlyQuiet.html)], [true, false]);
const allWell = withLeads(Object.assign(lead(), { days: [] }), {}, { devProjects: [dev] });
const calm = Object.assign(lead(), { places: L.placesOf([door({ id: 'w', last_lead_day: '2026-12-12' })]), days: [] });
check('on, fresh, nothing to say: no heading, no line, the quiet-week line returns', [HEAD.test(withLeads(calm).html), withLeads(calm, {}, { devProjects: [] }).html.includes(QUIET)], [false, true]);
const across = withLeads(lead(), { today: '2026-12-06', nyToday: '2026-12-06' }, { leads: Object.assign(lead({ read_at: '2026-12-06T10:00:00Z' }), { days: [{ door_id: 'w', day: '2026-11-29', n: 1 }, { door_id: 'w', day: '2026-12-05', n: 1 }] }) });
check('a week across a month names both months', /2 people came in on their own from 29 Nov to 5 Dec/.test(across.html), true);
const stale = withLeads(lead({ read_at: '2026-12-10T10:00:00Z' }), { nyToday: '2026-12-13' }, { leads: Object.assign(lead({ read_at: '2026-12-10T10:00:00Z' }), { days: [{ door_id: 'w', day: '2026-12-08', n: 3 }, { door_id: 'f', day: '2026-12-04', n: 1 }] }) });
const staleBlock = stale.html.split('>Leads<')[1].split('Open the workspace')[0];
check('on but the read is over a day old: last updated, dated lines kept (week ends the day before the read), no door called quiet', [HEAD.test(stale.html), /Lead counts were last updated 10 Dec\./.test(staleBlock),
  /4 people came in on their own from 3 to 9 Dec/.test(staleBlock), /No one has come in/.test(staleBlock), stale.html.includes(QUIET)], [true, true, true, false, false]);
const staleNothing = withLeads(Object.assign(lead({ read_at: '2026-12-10T10:00:00Z' }), { days: [] }), { nyToday: '2026-12-13' });
check('on, over a day old, nothing to say: the heading and the updated line, nothing else', [HEAD.test(staleNothing.html), /last updated 10 Dec/.test(staleNothing.html), /came in/.test(staleNothing.html)], [true, true, false]);
const edge = withLeads(lead({ read_at: '2026-12-12T10:00:00Z' }), { nyToday: '2026-12-13' });
check('read yesterday (New York) is still fresh', /last updated/.test(edge.html), false);
const down = withLeads(lead({ status: 'changed', read_at: '2026-12-10T10:00:00Z' }), { nyToday: '2026-12-13' });
const downBlock = down.html.split('>Leads<')[1].split('Open the workspace')[0];
check('changed with a read three days old: the heading, the not-available sentence, no lines, no "last updated"', [HEAD.test(down.html), /Lead counts aren&#39;t available right now\./.test(downBlock), /came in|since|last updated/.test(downBlock), down.html.includes(QUIET)], [true, true, false, false]);
check('counts that were on and aren\'t now take precedence however fresh the read', /aren&#39;t available/.test(withLeads(lead({ status: 'saved', read_at: '2026-12-13T09:00:00Z' })).html), true);
check('never on: nothing at all', [HEAD.test(withLeads(lead({ status: 'saved', ever_on: false })).html), withLeads(lead({ status: 'new', ever_on: false, read_at: null }), {}, { devProjects: [] }).html.includes(QUIET)], [false, true]);
check('a failed read (null) draws nothing and the email is still built', [HEAD.test(withLeads(null).html), /Open the workspace/.test(withLeads(null).html)], [false, true]);
check('a market edition has no lead block', [HEAD.test(withLeads(lead(), { market: 'FL' }).html), /Leads<\/td>|Lead counts/.test(withLeads(calm, { market: 'FL' }).html)], [false, false]);
check('no banned words in the block', /\bdoor\b|\bsource\b|helper/i.test(fresh.html.split('>Leads<')[1].split('Open the workspace')[0]), false);

/* sending: the raw message, the Sunday slot, and one send to Matt */
const G = require('../helper/mail/gmail.js');
const raw = G.mime({ to: ['matthew@gvcrealestateteam.com'], subject: 'GVC week to 8 Nov · New Jersey', html: '<p>Hi</p>' });
check('the message: from GVC Workspace at Matt address, replies to Matt, the subject encoded', [/^From: GVC Workspace <matthew@gvcrealestateteam.com>/.test(raw), /Reply-To: matthew@gvcrealestateteam.com/.test(raw),
  /Subject: =\?UTF-8\?B\?/.test(raw), Buffer.from(raw.split('\r\n\r\n')[1], 'base64').toString()], [true, true, true, '<p>Hi</p>']);
const { due } = require('../helper/schedule.js');
const at = s => new Date(s), ran = { de: at('2026-11-08T07:00:00'), scan: at('2026-11-08T02:00:00'), backup: at('2026-11-08T02:30:00') };
check('Sunday 18:00: the email is due once, and not before, nor on Monday', [
  due(at('2026-11-08T17:59:00'), ran, { weekly: true }), due(at('2026-11-08T18:01:00'), ran, { weekly: true }),
  due(at('2026-11-08T18:30:00'), Object.assign({ weekly: at('2026-11-08T18:01:00') }, ran), { weekly: true }),
  due(at('2026-11-09T19:00:00'), Object.assign({}, ran, { de: at('2026-11-09T07:00:00'), scan: at('2026-11-09T02:00:00'), backup: at('2026-11-09T02:30:00') }), { weekly: true }),
  due(at('2026-11-08T18:01:00'), ran, {})], [[], ['weekly'], [], [], []]);
(async () => {
  const fs = require('fs'), os = require('os'), path = require('path');
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'weekly-')), sent = [];
  const db = { select: async t => t === 'properties' ? [prop()] : [] };
  const r = await R.sendWeekly({ cfg: { home }, client: db, mail: { send: async m => { sent.push(m); return 'id1'; } }, today: '2026-11-02' });
  check('sendWeekly: one email, to Matt alone, and the time kept', [sent.length, sent[0].to, /1 Test St/.test(sent[0].html), r.id, !!R.lastSent({ home })], [1, ['matthew@gvcrealestateteam.com'], true, 'id1', true]);
  await R.sendWeekly({ cfg: { home, weeklyTo: ['a@x.com', 'b@x.com'] }, client: db, mail: { send: async m => { sent.push(m); return 'id2'; } }, today: '2026-11-02' });
  check('weeklyTo in the config adds people', sent[1].to, ['a@x.com', 'b@x.com']);
  /* the lead tables as the helper reads them: counts only, the week's days only, and a table that can't be read means no lines */
  const asked = [];
  const fakeLeads = (o) => ({ select: async (t, match, cols, opts) => {
    asked.push({ t, cols, opts });
    if (o.fail === t) throw new Error('relation "' + t + '" does not exist');
    return t === 'properties' ? [prop()] : t === 'dev_projects' ? [dev] : t === 'lead_state' ? (o.state || [{ status: 'on', list_version: 1, ever_on: true, read_at: '2026-12-13T10:00:00Z', error: null }])
      : t === 'lead_doors' ? DOORS : t === 'lead_days' ? DAYS : []; } });
  const sendLeads = async o => { const m = []; await R.sendWeekly({ cfg: { home }, client: fakeLeads(o), mail: { send: async x => { m.push(x); return 'i'; } }, today: '2026-12-13', nyToday: '2026-12-13' }); return m[0]; };
  const good = await sendLeads({});
  check('sendWeekly with the lead tables: the lines are in, to Matt alone, and the doors read only its listed columns', [/4 people came in on their own from 6 to 12 Dec/.test(good.html), good.to,
    asked.filter(a => a.t === 'lead_doors')[0].cols, asked.filter(a => a.t === 'lead_days')[0].opts.where], [true, ['matthew@gvcrealestateteam.com'],
    'id,label,dev_project_id,paused,unnamed,last_lead_day,lead_days_ever,usual_gap_days', ['day=gte.2026-12-06', 'day=lte.2026-12-12']]);
  for (const t of ['lead_state', 'lead_doors', 'lead_days']) {
    const mail = await sendLeads({ fail: t });
    check('a failed read of ' + t + ': the email still sends, with nothing about leads', [!!mail, />Leads<\/td>|Lead counts|came in on their own/.test(mail.html)], [true, false]);
  }
  asked.length = 0;
  const never = await sendLeads({ state: [{ status: 'new', list_version: 1, ever_on: false, read_at: null, error: null }] });
  check('never on: nothing else is read and nothing is drawn', [asked.filter(a => /^lead_(doors|days)$/.test(a.t)).length, />Leads<\/td>/.test(never.html)], [0, false]);
  const noRow = await sendLeads({ state: [] });
  check('no state row: nothing drawn', />Leads<\/td>/.test(noRow.html), false);
  console.log('\n' + pass + ' passed' + (fail ? ', ' + fail + ' failed' : ''));
  process.exit(fail ? 1 : 0);
})();
