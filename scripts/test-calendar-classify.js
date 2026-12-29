/* ============================================================
   Tests for Claude's calendar verdict, the notes filter, the seen cache and place
   matching (stage 10, Task 4). Made-up events and a stub `ask` only: nothing here
   calls Anthropic or Google.

     node scripts/test-calendar-classify.js
   ============================================================ */
'use strict';

const fs = require('fs'), os = require('os'), path = require('path');
const C = require('../helper/calendar/classify.js');
const M = require('../helper/calendar/match.js');

let pass = 0;
const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}

/* a made-up event, with the private things planted in it */
function ev(id, over) {
  return Object.assign({
    id, summary: 'ZZ - Showing - 11 Test St', location: '11 Test St - 4B',
    start: { dateTime: '2026-12-01T15:00:00-05:00' }, end: { dateTime: '2026-12-01T15:30:00-05:00' },
    updated: '2026-11-20T10:00:00Z',
    description: 'NOTESECRET lobby code 0000',
    attendees: [{ email: 'guest-secret@example.com' }],
    organizer: { email: 'organiser-secret@example.com' }, creator: { email: 'creator-secret@example.com' },
    attachments: [{ title: 'ATTACHSECRET.pdf' }]
  }, over || {});
}
const copy = (calendar, event) => ({ calendar, event });
const grp = (key, copies, extra) => Object.assign({ key, copies }, extra || {});

(async () => {
  /* ---------- makeAsk ---------- */
  check('no key, no ask', C.makeAsk({}), null);
  check('default model', C.DEFAULT_MODEL, 'claude-sonnet-5-5');
  {
    let body = null, opts = null;
    const ask = C.makeAsk({ anthropicKey: 'sk-test' }, { create: async (b, o) => { body = b; opts = o; return { content: [{ type: 'text', text: '{"a":1}' }] }; } });
    check('ask returns the JSON', await ask('hi', { type: 'object' }), { a: 1 });
    check('default model is used', body.model, 'claude-sonnet-5-5');
    check('the SDK\'s own timeout is a second later than ours (8 s), so ours, "in time", is the one that fires', opts.timeout, 9000);
    const ask2 = C.makeAsk({ anthropicKey: 'sk-test' }, { model: 'claude-sonnet-5-5', create: async b => { body = b; return { content: [{ type: 'text', text: '{}' }] }; } });
    await ask2('hi', {});
    check('the model is an argument', body.model, 'claude-sonnet-5-5');
    const slow = C.makeAsk({ anthropicKey: 'sk-test' }, { timeoutMs: 40, create: (b, o) => new Promise(() => {}) });
    let err = '';
    try { await slow('hi', {}); } catch (e) { err = e.message; }
    check('a slow call times out in plain words', err, "Claude didn't answer in time");
    /* an answer that can't be used is marked, so the job files the event for Matt instead of asking for ever */
    const marked = async res => { try { await C.makeAsk({ anthropicKey: 'sk-test' }, { create: async () => res })('hi', {}); return 'no error'; } catch (e) { return e.unusable === true; } };
    check('an answer that did not fit the question is marked unusable', await marked({ stop_reason: 'schema_enforcement_failed', content: [{ type: 'text', text: '{}' }] }), true);
    check('declined, cut off or unreadable answers are marked unusable', [await marked({ stop_reason: 'refusal', content: [] }), await marked({ stop_reason: 'max_tokens', content: [{ type: 'text', text: '{"a":' }] }), await marked({ content: [{ type: 'text', text: 'not json' }] })], [true, true, true]);
    let plain = null;
    try { await C.makeAsk({ anthropicKey: 'sk-test' }, { create: async () => { throw new Error('529 overloaded'); } })('hi', {}); } catch (e) { plain = e.unusable === true; }
    check('a failed call (network, busy) is not marked: it is tried again', plain, false);
  }

  /* ---------- the prompt holds only title, times, location and places ---------- */
  {
    let prompt = '';
    const ask = async p => { prompt = p; return { work: 'yes', kind: 'listing_showing', cancelled: false, place: 0, agentInitials: 'zz' }; };
    const g = grp('k1', [copy('CAL-NAME-SECRET - Zed', ev('e1')), copy('GVC - Master', ev('e2', { summary: '[DE] ZZ - Showing - 11 Test St' }))]);
    const v = await C.verdict({ ask, group: g, candidates: [{ id: 'p1', label: 'Test Residence 4B', address: '11 Test St' }] });
    check('prompt holds the title', prompt.includes('ZZ - Showing - 11 Test St'), true);
    check('prompt holds start, end and location', prompt.includes('2026-12-01T15:00:00-05:00') && prompt.includes('2026-12-01T15:30:00-05:00') && prompt.includes('11 Test St - 4B'), true);
    check('prompt holds the candidate label and address', prompt.includes('Test Residence 4B') && prompt.includes('11 Test St'), true);
    ['NOTESECRET', 'guest-secret', 'organiser-secret', 'creator-secret', 'ATTACHSECRET', 'CAL-NAME-SECRET', 'lobby code'].forEach(s =>
      check('prompt never holds ' + s, prompt.includes(s), false));
    check('verdict is normalised', v, { work: 'yes', kind: 'listing_showing', cancelled: false, place: 0, sameEvent: true, agentInitials: 'ZZ' });

    const bad = await C.verdict({ ask: async () => ({ work: 'maybe', kind: 'party', place: 7, cancelled: false }), group: g, candidates: [{ label: 'a', address: 'b' }] });
    check('a made-up answer is unsure, other_work, no place', [bad.work, bad.kind, bad.place], ['unsure', 'other_work', -1]);

    const canc = await C.verdict({ ask: async () => ({ work: 'yes', kind: 'listing_showing', cancelled: false, place: -1 }),
      group: grp('k2', [copy('A', ev('e3', { summary: 'ZZ - Showing - CANCELLED' }))]), candidates: [] });
    check('a cancelled title is cancelled even if Claude missed it', canc.cancelled, true);
    const canc2 = await C.verdict({ ask: async () => ({ work: 'yes', kind: 'listing_showing', cancelled: false, place: -1 }),
      group: grp('k3', [copy('A', ev('e4', { summary: 'ZZ Canceled showing' }))]), candidates: [] });
    check('one L canceled too', canc2.cancelled, true);

    let schema = null;
    await C.verdict({ ask: async (p, s) => { schema = s; return { work: 'no' }; }, group: grp('k4', [copy('A', ev('e5'))], { sameStart: true }), candidates: [] });
    check('sameEvent asked only for a same-start group', schema.required.includes('sameEvent'), true);
    await C.verdict({ ask: async (p, s) => { schema = s; return { work: 'no' }; }, group: grp('k5', [copy('A', ev('e6'))]), candidates: [] });
    check('not asked otherwise', schema.required.includes('sameEvent'), false);
  }

  /* ---------- the notes filter ---------- */
  {
    const notes = [
      'Liked the light in the kitchen',
      'Buyer thinks the price is too high',
      'They want a $50 credit',
      'Said 1.2M would be fair',
      'Maybe 850k',
      'Will make an offer Friday',
      'Seller is asking more than comps',
      'Offer accepted at last',
      'Commission split is fine',
      'Wants a 3 mil budget',
      'Credits were mentioned',
      'Loved the closets and the quiet street',
      'x'.repeat(501),
      'Door code 4455'
    ];
    const g = grp('n1', [copy('A', ev('n1', { description: notes.join('\n') })), copy('B', ev('n2', { description: notes.join('\n') }))]);
    let asked = 0;
    const ask = async (p, s) => { asked++; return { lines: notes.concat(['A line Claude invented']) }; };
    const out = await C.notesFeedback({ ask, group: g, at: '2026-12-01T20:00:00Z' });
    check('only unbarred lines in the notes survive', out.map(x => x.text), ['Liked the light in the kitchen', 'Loved the closets and the quiet street']);
    check('feedback: what they thought of the home stays, who they are goes', (await C.notesFeedback({ ask: async () => ({ lines: ['Loved the light. Relocating to be near their children. Wants a bigger kitchen.', 'Her husband will come back', 'Liked the family room'] }), at: '2026-12-01T20:00:00Z',
      group: grp('n9', [copy('A', ev('n9', { description: 'Loved the light. Relocating to be near their children. Wants a bigger kitchen.\nHer husband will come back\nLiked the family room' }))]) })).map(x => x.text), ['Loved the light.', 'Wants a bigger kitchen.', 'Liked the family room']);
    check('copies read together, one call', asked, 1);
    check('lines carry a time', out[0].at, '2026-12-01T20:00:00Z');
    check('no notes, no call', await C.notesFeedback({ ask: async () => { throw new Error('should not ask'); }, group: grp('n2', [copy('A', ev('n3', { description: '' }))]) }), []);
    ['$', 'price', 'credit', 'credits', 'commission', 'offer', 'ask', 'accepted', '5k', '5K', '2m', '2M', '2 mil', 'Asking', 'priced', '1,250,000'].forEach(w =>
      check('barred: ' + w, C.barred('a line with ' + w + ' in it'), true));
    check('barred: a way in, however written', ['Lock-box by the door', 'Code: 4471', '4471 is the door code', 'Keypad 2580#', 'Combo 12345', 'PIN 9031', 'Door code 4-4-7-1', 'code is 44 71', 'gate code 12#'].map(C.barred), Array(9).fill(true));
    check('not barred: a building code, a colour combination', ['Not sure it is up to code', 'Loved the colour combination'].map(C.barred), [false, false]);
    check('plain feedback is not barred', C.barred('Great natural light, a bit small'), false);
  }

  /* ---------- the seen cache ---------- */
  {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-seen-'));
    let seen = C.createSeen({ home }, { now: () => '2026-12-01T00:00:00Z' });
    const g = grp('s1', [copy('A', ev('a1', { updated: '2026-11-20T10:00:00Z', summary: 'TITLESECRET showing' })), copy('B', ev('b1', { updated: '2026-11-20T09:00:00Z', summary: 'TITLESECRET showing' }))]);
    check('new group is not fresh', seen.fresh(g), false);
    seen.record(g, 'yes');
    seen.save();
    seen = C.createSeen({ home });   // reload from disk
    check('unchanged group is fresh (not asked again)', seen.fresh(g), true);
    const changed = grp('s1', [copy('A', ev('a1', { updated: '2026-11-21T10:00:00Z' })), g.copies[1]]);
    check('a changed copy makes it asked again', seen.fresh(changed), false);
    check('copy index finds the sibling', seen.copyIndex()['B/b1'], { key: 's1', work: 'yes' });
    const raw = fs.readFileSync(seen.file, 'utf8');
    check('the cache file holds no title', raw.includes('TITLESECRET') || raw.includes('showing'), false);
    check('the cache is named calendar-seen.json', path.basename(seen.file), 'calendar-seen.json');
    seen.record(grp('s2', [copy('A', ev('a2'))]), 'unsure');
    check('unsure stays unsure', seen.get('s2').work, 'unsure');
    seen.answer('s2', 'work');
    check("Matt's answer settles an unsure one", seen.get('s2').work, 'yes');
    seen.answer('s2', 'personal');
    check('and can be personal', seen.get('s2').work, 'no');
    /* a copy deleted in Google; siblings join the group's index; an answer written while a run held the object survives its save */
    check('dropCopy: the key, and the group stays while a copy is left', [seen.dropCopy('A', 'a1'), seen.get('s1') !== null, seen.copyIndex()['A/a1']], ['s1', true, undefined]);
    {
      /* prompt version: an unsure under an older prompt is not fresh; work and personal stay fresh */
      const hv = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-seenv-'));
      const sv = C.createSeen({ home: hv });
      const gu = grp('pv1', [copy('A', ev('pv1', { updated: '2026-11-20T10:00:00Z' }))]), gw = grp('pv2', [copy('A', ev('pv2', { updated: '2026-11-20T10:00:00Z' }))]);
      sv.record(gu, 'unsure'); sv.record(gw, 'yes'); sv.save();
      check('prompt version: a new unsure is fresh', C.createSeen({ home: hv }).fresh(gu), true);
      const d = JSON.parse(fs.readFileSync(path.join(hv, 'calendar-seen.json'), 'utf8'));
      delete d.groups.pv1.v; delete d.groups.pv2.v; fs.writeFileSync(path.join(hv, 'calendar-seen.json'), JSON.stringify(d));
      const s2 = C.createSeen({ home: hv });
      check('prompt version: an old unsure is asked again', s2.fresh(gu), false);
      check('prompt version: an old work answer stays cached', s2.fresh(gw), true);
      s2.answer('pv1', 'work');
      check("prompt version: an old unsure Matt answered stays cached", s2.fresh(gu), true);
    }
    seen.dropCopy('B', 'b1');
    check('dropCopy: the last copy takes the group with it', seen.get('s1'), null);
    seen.record(Object.assign(grp('s3', [copy('A', ev('a3'))]), { siblings: [{ calendar: 'B', eventId: 'b3' }] }), 'yes');
    check('record: unchanged siblings are indexed under the group too', seen.copyIndex()['B/b3'], { key: 's3', work: 'yes' });
    const other = C.createSeen({ home }); other.answer('s3', 'work'); other.save();
    seen.save();
    check('save keeps answers another writer put in the file', C.createSeen({ home }).get('s3').answered, 'work');
    fs.writeFileSync(seen.file, '{not json');
    check('a damaged file starts again', C.createSeen({ home }).copyIndex(), {});
    fs.rmSync(home, { recursive: true, force: true });
  }

  /* ---------- unsure and no never cause an insert ---------- */
  {
    /* the job's rule (Task 5) is: only work 'yes' is stored; this pins what verdict hands it */
    for (const w of ['no', 'unsure']) {
      const v = await C.verdict({ ask: async () => ({ work: w, kind: 'listing_showing', cancelled: false, place: 0 }), group: grp('u', [copy('A', ev('u1'))]), candidates: [{ label: 'x', address: 'y' }] });
      check(w + ' is never yes', v.work === 'yes', false);
    }
  }

  /* ---------- candidates ---------- */
  {
    const P = (id, address, unit, market, extra) => Object.assign({ id, address, town: '', label: address + (unit ? ' ' + unit : ''), market, key: market + '|' + address.toLowerCase() + '|' + String(unit || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase() }, extra || {});
    const places = [
      P('p89-1819E', '401 East 89th Street', '18/19E', 'NYC'),
      P('p89-4A', '401 East 89th Street', '4A', 'NYC'),
      P('p89-nj', '401 East 89th Street', '', 'NJ'),
      P('p404', '404 Park Avenue South', '', 'NYC'),
      P('p404-9C', '404 Park Avenue South', '9C', 'NYC'),
      P('pbay', '724 Bay Avenue', '', 'NJ'),
      P('pother', '12 Elm Street', '', 'NYC')
    ];
    const nyc = { calendarMarket: n => (n === 'NYC - Katie' ? 'NYC' : n === 'NJ - James' ? 'NJ' : null), agentMarket: () => '' };
    const ids = (loc, title, cal, ctx) => M.candidates(grp('c', [copy(cal || 'NYC - Katie', { summary: title || 'KC - Showing', location: loc })]), places, ctx || nyc).map(p => p.id);

    check('401 E 89 - 18/19E: the named unit first', ids('401 E 89 - 18/19E')[0], 'p89-1819E');
    check('401 E 89 - 18/19E: its building, in NYC only', ids('401 E 89 - 18/19E'), ['p89-1819E', 'p89-4A']);
    check('401 E 89 St', ids('401 E 89 St'), ['p89-1819E', 'p89-4A']);
    check('a hyphen inside a unit stays: PH-2 is not 2', M.candidates(grp('ph', [copy('NYC - Katie', { summary: 'KC - Showing', location: '401 E 89 PH-2' })]), [P('two', '401 East 89th Street', '2', 'NYC'), P('ph2', '401 East 89th Street', 'PH2', 'NYC')], nyc).map(p => p.id)[0], 'ph2');
    check('404 PAS: both its places, the house first', ids('404 PAS'), ['p404', 'p404-9C']);
    check('404 PAS 9C: unit first', ids('404 PAS - 9C')[0], 'p404-9C');
    check('blank location, address in the title', ids('', 'KC - Showing - 404 PAS Client: Pat')[0], 'p404');
    check('blank location, title only, street and unit', ids('', 'GK: Showing 401 E 89 4A')[0], 'p89-4A');
    check('a street we do not have', ids('999 Nowhere Rd'), []);
    check('no address at all', ids('', 'KC - Dentist'), []);
    check('NJ calendar narrows to NJ', ids('724 Bay Ave', '724 Bay Ave - Showing', 'NJ - James'), ['pbay']);
    check('NJ calendar never offers an NYC place', ids('404 PAS', 'Showing', 'NJ - James'), []);
    check('an unknown calendar and no agent: all markets', ids('401 E 89 St', 'Showing', 'GVC - Master'), ['p89-nj', 'p89-1819E', 'p89-4A']);
    check('no calendar market: the agent\'s roster market', ids('401 E 89 St', 'Showing', 'GVC - John', { calendarMarket: () => null, agentIds: ['x'], agentMarket: () => 'NJ' }), ['p89-nj']);
    check('markets fall back to all three', M.marketsFor(grp('m', [copy('GVC - Master', {})]), { calendarMarket: () => null, agentMarket: () => '', agentIds: ['founder'] }), ['NYC', 'NJ', 'FL']);
    check('markets from the calendar win over the agent', M.marketsFor(grp('m', [copy('NYC - Katie', {})]), { calendarMarket: () => 'NYC', agentMarket: () => 'NJ', agentIds: ['x'] }), ['NYC']);

    const many = [];
    for (let i = 1; i <= 14; i++) many.push(P('u' + i, '77 West 55th Street', i + 'A', 'NYC'));
    check('at most 10', M.candidates(grp('c', [copy('NYC - Katie', { summary: 'Showing', location: '77 W 55 - 12A' })]), many, nyc).length, 10);
    check('the named unit is among the 10', M.candidates(grp('c', [copy('NYC - Katie', { summary: 'Showing', location: '77 W 55 - 12A' })]), many, nyc)[0].id, 'u12');
  }

  /* ---------- dealOn ---------- */
  {
    const D = (id, stage, side, created, extra) => Object.assign({ id, place_id: 'pl', stage, side, created_at: created }, extra || {});
    const place = { id: 'pl' };
    const day = '2026-12-01';
    check('no deals', M.dealOn(place, [], day), null);
    check('the live listing deal', M.dealOn(place, [D('old', 'Sold', 'list', '2020-01-01', { milestones: { closedOn: '2021-02-01' } }), D('now', 'Live', 'list', '2026-10-01')], day).id, 'now');
    check('Prep to In contract all count as live', ['Prep', 'Live', 'Accepted offer', 'In contract'].map(s => M.dealOn(place, [D('a', 'Off market', 'list', '2024-01-01'), D('b', s, 'list', '2026-01-01')], day).id), ['b', 'b', 'b', 'b']);
    check('a closed deal before its close', M.dealOn(place, [D('c', 'Sold', 'list', '2026-01-01', { milestones: { closedOn: '2026-12-15' } }), D('d', 'Off market', 'list', '2026-06-01')], day).id, 'c');
    check('close date from core.closeDate', M.dealOn(place, [D('c', 'Rented', 'list', '2026-01-01', { core: { closeDate: '2026-12-02' } }), D('d', 'Off market', 'list', '2026-06-01')], day).id, 'c');
    check('on the close day counts', M.dealOn(place, [D('c', 'Sold', 'list', '2026-01-01', { milestones: { closedOn: { on: '2026-12-01' } } }), D('d', 'Off market', 'list', '2026-06-01')], day).id, 'c');
    check('after its close: the newest listing deal', M.dealOn(place, [D('c', 'Sold', 'list', '2020-01-01', { milestones: { closedOn: '2020-06-01' } }), D('d', 'Off market', 'list', '2024-06-01'), D('e', 'Archived', 'list', '2022-01-01')], day).id, 'd');
    check('never a buy-side deal while a listing deal exists', M.dealOn(place, [D('b', 'Live', 'buy', '2026-11-01'), D('l', 'Off market', 'list', '2019-01-01')], day).id, 'l');
    check('a live buy-side deal does not beat a listing deal', M.dealOn(place, [D('b', 'In contract', 'buy', '2026-11-01'), D('l', 'Live', 'list', '2026-01-01')], day).id, 'l');
    check('no listing deal: the newest deal', M.dealOn(place, [D('b1', 'Live', 'buy', '2025-01-01'), D('b2', 'Prep', 'buy', '2026-02-01')], day).id, 'b2');
    check('several live: the newest', M.dealOn(place, [D('a', 'Live', 'list', '2025-01-01'), D('b', 'In contract', 'list', '2026-05-01')], day).id, 'b');
    check('another place\'s deals are ignored', M.dealOn(place, [{ id: 'x', place_id: 'other', stage: 'Live', side: 'list', created_at: '2026-01-01' }], day), null);
  }

  /* the kind, settled by the deal and the title (2026-12-27: showings of our own listings were stored as buyer showings) */
  {
    const list = { side: 'list' }, buy = { side: 'buy' };
    check('kind: a showing at a home we list is ours', C.kindFor('buyer_showing', ['KC - Showing - An Agent'], list), 'listing_showing');
    check('kind: a cancelled showing is still a showing', C.kindFor('other_work', ['Canceled - KC - Showing - An Agent'], list), 'listing_showing');
    check('kind: a deal with no side is a listing', C.kindFor('buyer_showing', ['GK: Showing'], {}), 'listing_showing');
    check('kind: on a buyer\'s deal it stays a buyer showing', C.kindFor('buyer_showing', ['KC - Showing'], buy), 'buyer_showing');
    check('kind: with no deal it stays as sorted', C.kindFor('buyer_showing', ['KC - Showing'], null), 'buyer_showing');
    check('kind: a final walk-through is never a showing', ['JC - final walk through', 'AG - Final Walkthrough', 'FINALWALKTHROUGH'].map(t => C.kindFor('listing_showing', [t], list)), ['other_work', 'other_work', 'other_work']);
    check('kind: nor on a buyer\'s deal', C.kindFor('buyer_showing', ['JC - closing'], buy), 'other_work');
    check('kind: open houses, however written', ['GK: O/H', 'KC - OHBA', 'GK: Open House'].map(t => C.kindFor('listing_showing', [t], list)), ['open_house', 'open_house', 'open_house']);
    check('kind: a home we sold before that day isn\'t ours', C.kindFor('buyer_showing', ['KC - Showing'], list, false), 'buyer_showing');
    check('listed: live, sold after the day, sold before it', [{ stage: 'Live' }, { stage: 'Sold', milestones: { closedOn: '2026-12-20' } }, { stage: 'Sold', milestones: { closedOn: '2024-05-01' } }, { stage: 'Off market' }].map(d => M.listedOn(d, '2026-12-10')), [true, true, false, null]);
    check('kind: a home our records don\'t say we were listing: as sorted, but an open house is one', [C.kindFor('buyer_showing', ['KC - Showing'], list, null), C.kindFor('listing_showing', ['KC - Showing'], list, null), C.kindFor('listing_showing', ['GK: O/H'], list, null)], ['buyer_showing', 'listing_showing', 'open_house']);
    check('kind: nor when Claude calls it ours', C.kindFor('listing_showing', ['KC - Showing'], list, false), 'buyer_showing');
    check('kind: getting ready for an open house isn\'t one', ['Open house flyers - 12 Test', 'O/H signs pickup', 'Showing sheets to print'].map(t => C.kindFor('other_work', [t], list, true)), ['other_work', 'other_work', 'other_work']);
    check('kind: only what the event is, not what it mentions', ['Cleaner before showing', 'KC - Drop off open house signs', 'Private walk-through of the plans'].map(t => C.kindFor('other_work', [t], list)), ['other_work', 'other_work', 'other_work']);
    check('kind: an open house named after the home', C.kindFor('listing_showing', ['12 Test Open House'], list), 'open_house');
    check('kind: a meeting stays a meeting', C.kindFor('other_work', ['Meeting with the painter'], list), 'other_work');
  }

  /* the team's own spellings of an address */
  {
    const P = [{ id: 'cg', address: "19 Colt's Gait Lane" }, { id: 'wb', address: '347 West Broadway', unit: '6' }, { id: 'pk', address: '929 Park Avenue', unit: '4C' }, { id: 'sm', address: "80 St Mark's Place", unit: '4C' }];
    const ids = (title, loc) => M.candidates({ key: 'k', copies: [{ calendar: 'info@gvcrealestateteam.com', event: { summary: title, location: loc || '' } }] }, P, {}).map(p => p.id);
    check('match: no apostrophe in the title', ids('Landscaper - 19 Colts Gait'), ['cg']);
    check('match: a curly apostrophe', ids('Landscaper - 19 Colt\u2019s Gait'), ['cg']);
    check('match: BDWY is Broadway', ids('GK: Open House', '347 W BDWY'), ['wb']);
    check('match: a unit stuck to the street', ids('Remove paintings', '929 Park-4C'), ['pk']);
    check('match: a unit stuck to a street with an apostrophe', [ids("Showing - 80 St Mark's-4C"), ids('Showing - 80 St Mark\u2019s-4C'), ids('Showing - 80 St Marks-4C')], [['sm'], ['sm'], ['sm']]);
    check('match: another number is another home', ids('Landscaper - 21 Colts Gait'), []);
  }

  failures.forEach(f => console.log('FAIL ' + f));
  console.log(pass + ' passed, ' + failures.length + ' failed');
  process.exit(failures.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
