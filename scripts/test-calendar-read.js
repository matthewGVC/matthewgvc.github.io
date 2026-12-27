/* ============================================================
   Tests for the calendar read (stage 10, Task 3): which calendars are read,
   paging, incremental reads, a 410, removed events, the 12-month window, the
   local queue, copies becoming one event, an event's market, and the dry read.
   A fake Google with made-up events only; nothing here talks to the real one.

     node scripts/test-calendar-read.js
   ============================================================ */
'use strict';

const fs = require('fs'), os = require('os'), path = require('path');
const { PEOPLE, SKIP, known, skipped, eventMarket } = require('../helper/calendar/calendars.js');
const { readChanges, saveRead, loadState, loadPending, savePending, saveState, orderPending, dropUnstarted } = require('../helper/calendar/read.js');
const { group, instanceKey, stripTitle, locationsFit, locTokens, cleanTitle, planTidy } = require('../helper/calendar/copies.js');
const dry = require('../helper/calendar/dry-read.js');
const { roster } = require('../helper/roster.js');

let pass = 0;
const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}

const NOW = Date.parse('2026-12-11T12:00:00Z');
const day = n => new Date(NOW + n * 86400000).toISOString();
const ev = (id, title, startDays, extra) => Object.assign({ id, summary: title, updated: '2026-12-01T00:00:00Z',
  start: { dateTime: day(startDays) }, end: { dateTime: day(startDays + 0.04) } }, extra || {});

/* a fake calendar client: lists, full reads (paged by 2), incremental reads, a gone token */
function fake(spec) {
  const log = [];
  return { log, calendars: async () => spec.list,
    events: async (id, o) => {
      log.push(Object.assign({ id }, o));
      const c = spec.cals[id];
      if (o.syncToken) {
        if (c.goneTokens && c.goneTokens.indexOf(o.syncToken) !== -1) return { items: [], nextPageToken: null, nextSyncToken: null, gone: true };
        return { items: c.changes || [], nextPageToken: null, nextSyncToken: c.nextToken || 'T-inc', gone: false };
      }
      const all = (!o.timeMin && c.noTokenWithTimeMin) || !c.noTokenWithTimeMin ? c.events : c.events;
      const start = o.pageToken ? Number(o.pageToken) : 0;
      const items = all.slice(start, start + 2), more = start + 2 < all.length;
      const lastToken = c.noTokenWithTimeMin && o.timeMin ? null : (c.fullToken || 'T-full');
      return { items, nextPageToken: more ? String(start + 2) : null, nextSyncToken: more ? null : lastToken, gone: false };
    } };
}
const entry = (id, name, extra) => Object.assign({ id, summary: name }, extra || {});

(async () => {
  /* ----- calendars.js ----- */
  const people = roster();
  Object.keys(PEOPLE).forEach(n => {
    const p = PEOPLE[n];
    if (p.rosterId) {
      const r = people.find(x => x.id === p.rosterId);
      check(n + ': a real roster id', !!r, true);
      check(n + ': market is the roster\'s (founders none)', p.market, r && r.market ? r.market : null);
    }
    check(n + ': only a market and a roster id', Object.keys(p).sort(), ['market', 'rosterId']);
  });
  check('founders have no market', [PEOPLE['GVC - John'].market, PEOPLE['DE - John'].market], [null, null]);
  check('NJ - James is James, NJ', PEOPLE['NJ - James'], { market: 'NJ', rosterId: 'james-huber' });
  check('market-only calendars', ['NYC - All', 'NJ - All', 'FL - All'].map(n => PEOPLE[n]), [{ market: 'NYC', rosterId: null }, { market: 'NJ', rosterId: null }, { market: 'FL', rosterId: null }]);
  check('GVC - Master names neither', PEOPLE['GVC - Master'], { market: null, rosterId: null });
  check('known()', [known('NYC - Katie'), known('Somebody - Else'), known('constructor')], [true, false, false]);
  check('CO - All is skipped', skipped(entry('c1', 'CO - All')), true);
  check('holiday and birthday calendars are skipped', [skipped(entry('en.usa#holiday@group.v.calendar.google.com', 'Holidays in United States')), skipped(entry('addressbook#contacts@group.v.calendar.google.com', 'Birthdays'))], [true, true]);
  check('a person\'s rename shows', skipped(entry('x', 'Whatever', { summaryOverride: 'CO - All' })), true);

  /* an event's market: its place, else a copy's calendar, else its agent, else none */
  check('market: place first', eventMarket({ placeMarket: 'FL', copyCalendars: ['NYC - Katie'], agentIds: ['james-huber'] }), 'FL');
  check('market: a copy\'s calendar next', eventMarket({ placeMarket: null, copyCalendars: ['GVC - Master', 'NYC - Katie'], agentIds: ['james-huber'] }), 'NYC');
  check('market: the agent next', eventMarket({ copyCalendars: ['GVC - Master', 'GVC - John'], agentIds: ['john-gasdaska', 'james-huber'] }), 'NJ');
  check('market: a founder alone has none', eventMarket({ copyCalendars: ['GVC - John', 'DE - John'], agentIds: ['john-gasdaska'] }), null);
  check('market: nothing says, none', eventMarket({}), null);
  check('market: an unknown calendar says nothing', eventMarket({ copyCalendars: ['Somebody - Else'] }), null);

  /* ----- read.js ----- */
  const spec = {
    list: [entry('id-nyc', 'NYC - All'), entry('id-co', 'CO - All'), entry('id-new', 'Pat - Personal'), entry('id-hol', 'Holidays', { id: 'en#holiday@group.v.calendar.google.com' }),
      entry('id-kat', 'NYC - Katie')],
    cals: {
      'id-nyc': { events: [ev('a', 'A', 1), ev('b', 'B', 2), ev('c', 'C', 3), ev('far', 'Booked far ahead', 400), ev('old', 'Too old', -400)] },
      'id-co': { events: [ev('z', 'Z', 1)] }, 'id-new': { events: [ev('p', 'Private', 1)] },
      'id-kat': { events: [ev('k', 'K', 1)] }
    }
  };
  const g = fake(spec);
  const r1 = await readChanges({ cal: g, state: null, now: NOW });
  check('full read: paged, all pages, window applied', r1.changed.map(c => c.calendar + '/' + c.event.id).sort(), ['NYC - All/a', 'NYC - All/b', 'NYC - All/c', 'NYC - All/far', 'NYC - Katie/k']);
  check('events older than 3 months are not kept', r1.changed.some(c => c.event.id === 'old'), false);
  check('events far ahead are kept', r1.changed.some(c => c.event.id === 'far'), true);
  check('a full read sends timeMin 3 months back and never timeMax', [g.log[0].timeMin, 'timeMax' in g.log[0]], [new Date(NOW - 92 * 86400000).toISOString(), false]);
  check('it paged', g.log.filter(l => l.id === 'id-nyc').map(l => l.pageToken || null), [null, '2', '4']);
  check('CO - All, holidays and the unknown calendar were never read', g.log.some(l => ['id-co', 'id-hol', 'id-new'].indexOf(l.id) !== -1), false);
  check('the unknown one is only named', r1.unknown, ['Pat - Personal']);
  check('sync tokens are kept per calendar name', r1.state.sync, { 'NYC - All': 'T-full', 'NYC - Katie': 'T-full' });
  check('the full read lists the ids it returned', r1.full['NYC - All'].sort(), ['a', 'b', 'c', 'far']);

  /* an unknown calendar once Matt says Read; Skip keeps it away for good */
  const r2 = await readChanges({ cal: fake(spec), state: { read: ['Pat - Personal'], skip: [], sync: {} }, now: NOW });
  check('on the read list: read', r2.changed.some(c => c.calendar === 'Pat - Personal'), true);
  const r3 = await readChanges({ cal: fake(spec), state: { read: [], skip: ['NYC - Katie', 'Pat - Personal'], sync: {} }, now: NOW });
  check('on the skip list: not read, not asked about again', [r3.changed.some(c => c.calendar === 'NYC - Katie'), r3.unknown], [false, []]);
  const r3b = await readChanges({ cal: fake(spec), state: { read: ['CO - All'], skip: [], sync: {} }, now: NOW });
  check('the skip names beat the read list', r3b.changed.some(c => c.calendar === 'CO - All'), false);
  check('SKIP names CO - All, and no calendar is both read and skipped', [SKIP.names.indexOf('CO - All') !== -1, SKIP.names.filter(n => known(n))], [true, []]);

  /* incremental: changed and removed */
  spec.cals['id-nyc'].changes = [ev('b', 'B moved', 2), { id: 'c', status: 'cancelled' }, ev('new', 'New one', 5), ev('ancient', 'Ancient edit', -500)];
  spec.cals['id-nyc'].nextToken = 'T-2';
  const g2 = fake(spec);
  const r4 = await readChanges({ cal: g2, state: r1.state, now: NOW });
  check('incremental reads from the token, with no timeMin', g2.log.filter(l => l.id === 'id-nyc').map(l => [l.syncToken, 'timeMin' in l]), [['T-full', false]]);
  check('incremental: changed', r4.changed.filter(c => c.calendar === 'NYC - All').map(c => c.event.id), ['b', 'new']);
  check('incremental: a cancelled item is a removal', r4.removed, [{ calendar: 'NYC - All', eventId: 'c' }]);
  check('incremental: the token moves on', r4.state.sync['NYC - All'], 'T-2');
  check('incremental is not a full read', Object.keys(r4.full), []);

  /* 410: drop the token, read in full again */
  spec.cals['id-nyc'].goneTokens = ['T-full'];
  const g3 = fake(spec);
  const r5 = await readChanges({ cal: g3, state: r1.state, now: NOW });
  check('410: the old token was tried, then a full read', g3.log.filter(l => l.id === 'id-nyc').slice(0, 2).map(l => l.syncToken || (l.timeMin ? 'full' : '?')), ['T-full', 'full']);
  check('410: that calendar is in full', Object.keys(r5.full), ['NYC - All']);
  check('410: other calendars stay incremental', r5.full['NYC - Katie'], undefined);
  check('410: a new token is stored', r5.state.sync['NYC - All'], 'T-full');
  spec.cals['id-nyc'].goneTokens = [];

  /* a full read whose last page has no token is read again without timeMin */
  const specNo = { list: [entry('id-nyc', 'NYC - All')], cals: { 'id-nyc': { noTokenWithTimeMin: true, fullToken: 'T-x', events: [ev('a', 'A', 1), ev('old', 'Old', -400), ev('f', 'F', 300)] } } };
  const gNo = fake(specNo);
  const r6 = await readChanges({ cal: gNo, state: null, now: NOW });
  check('no token with timeMin: read again without it', [gNo.log.some(l => l.timeMin), gNo.log.some(l => !l.timeMin), r6.state.sync['NYC - All']], [true, true, 'T-x']);
  check('and events older than 3 months are dropped by the code', r6.changed.map(c => c.event.id).sort(), ['a', 'f']);

  /* Google's status blocks are never queued: only default, fromGmail or no eventType are events */
  const types = ['workingLocation', 'outOfOffice', 'focusTime', 'birthday'];
  const specT = { list: [entry('id-nyc', 'NYC - All')], cals: { 'id-nyc': { events: [ev('t-none', 'No type', 1), ev('t-def', 'Default', 1, { eventType: 'default' }), ev('t-gm', 'Gmail', 1, { eventType: 'fromGmail' })]
    .concat(types.map((t, i) => ev('t-' + i, 'Block ' + i, 1, { eventType: t }))) } } };
  const rT = await readChanges({ cal: fake(specT), state: null, now: NOW });
  check('eventType: only default, fromGmail and untyped are queued', rT.changed.map(c => c.event.id).sort(), ['t-def', 't-gm', 't-none']);
  check('eventType: a full read does not list the status blocks', rT.full['NYC - All'].sort(), ['t-def', 't-gm', 't-none']);

  /* the local queue: references only, saved with the tokens */
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-calread-'));
  check('no files yet: empty state', [loadState(home), loadPending(home)], [{ sync: {}, read: [], skip: [] }, []]);
  const secret = ev('q1', 'Showing - Pat Example, 555-0100', 1, { location: '12 Test St', description: 'notes here', attendees: [{ email: 'x@example.com' }] });
  const rq = { changed: [{ calendar: 'NYC - All', event: secret }], removed: [{ calendar: 'NYC - All', eventId: 'gone1' }], state: { sync: { 'NYC - All': 'T9' }, read: [], skip: [] } };
  saveRead(home, rq);
  const pending = loadPending(home);
  check('queue holds references', pending, [{ calendar: 'NYC - All', eventId: 'q1', updated: '2026-12-01T00:00:00Z', start: '2026-12-12T12:00:00.000Z' }, { calendar: 'NYC - All', eventId: 'gone1', removed: true }]);
  const raw = fs.readFileSync(path.join(home, 'calendar-pending.json'), 'utf8');
  check('the queue file has no title, notes, location or guest', ['Showing', 'Pat', '555', 'Test St', 'notes', 'example.com'].filter(w => raw.indexOf(w) !== -1), []);
  check('the token is saved with it', loadState(home).sync, { 'NYC - All': 'T9' });
  saveRead(home, { changed: [{ calendar: 'NYC - All', event: Object.assign({}, secret, { updated: '2026-12-02T00:00:00Z' }) }], removed: [], state: { sync: { 'NYC - All': 'T10' }, read: [], skip: [] } });
  check('a later change to the same event replaces its entry', loadPending(home).filter(p => p.eventId === 'q1'), [{ calendar: 'NYC - All', eventId: 'q1', updated: '2026-12-02T00:00:00Z', start: '2026-12-12T12:00:00.000Z' }]);
  savePending(home, []); saveState(home, { sync: {}, read: ['X'], skip: [] });
  check('state round-trips', [loadPending(home), loadState(home).read], [[], ['X']]);
  saveState(home, { sync: {}, read: [], skip: [], tidied: 'v1' });
  check('the tidy marker survives a save, a load and a read of the calendars', [loadState(home).tidied, (await readChanges({ cal: fake(specNo), state: loadState(home), now: NOW })).state.tidied], ['v1', 'v1']);
  saveState(home, { sync: {}, read: ['X'], skip: [] });

  /* ----- start times, nearest-first order, old refs without a start ----- */
  {
    const h2 = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-calread2-'));
    saveRead(h2, { changed: [{ calendar: 'NYC - All', event: ev('s1', 'Timed', 3) }, { calendar: 'NYC - All', event: { id: 'd1', summary: 'All day', updated: 'u', start: { date: '2026-12-15' }, end: { date: '2026-12-16' } } }, { calendar: 'NYC - All', event: { id: 'n1', summary: 'No start' } }], removed: [], state: { sync: {}, read: [], skip: [] } });
    check('pending refs carry start (dateTime, the date for all-day, null when none)', loadPending(h2).map(p => p.start), [day(3), '2026-12-15', null]);
    const raw2 = fs.readFileSync(path.join(h2, 'calendar-pending.json'), 'utf8');
    check('start is the only new field: still no title', ['Timed', 'All day', 'No start'].filter(w => raw2.indexOf(w) !== -1), []);

    const R = (id, d, extra) => Object.assign({ calendar: 'NYC - All', eventId: id, start: day(d) }, extra || {});
    const ord = orderPending([R('past-old', -60), R('far', 55), R('rm', 0, { removed: true, start: undefined }), R('past-new', -5), R('soon', 1), R('mid', 10), R('edge-back', -1.9), R('edge-ahead', 20.9), R('just-past', -2.1), R('just-far', 21.1), R('now', 0)], NOW).map(r => r.eventId);
    check('order: removals first; 2 days ago..21 ahead earliest first; later future earliest first; past newest first', ord,
      ['rm', 'edge-back', 'now', 'soon', 'mid', 'edge-ahead', 'just-far', 'far', 'just-past', 'past-new', 'past-old']);
    const twins = orderPending([R('a2', 4, { calendar: 'NYC - Katie' }), R('b', 2), R('a1', 4), R('c', 6)], NOW).map(r => r.calendar + '/' + r.eventId);
    check('order: copies with one start sit together', twins, ['NYC - All/b', 'NYC - Katie/a2', 'NYC - All/a1', 'NYC - All/c']);
    check('order: ISO strings in other zones compare by the moment', orderPending([R('z2', 0, { start: '2026-12-20T15:00:00-05:00' }), R('z1', 0, { start: '2026-12-20T19:00:00Z' }), R('z0', 0, { start: '2026-12-20T20:30:00Z' })], NOW).map(r => r.eventId), ['z1', 'z2', 'z0']);
    check('order: does not change the list it is given', [R('x', 5), R('y', 1)].length, 2);

    /* old refs: dropped, tokens cleared (Read/Skip answers kept), removals kept */
    saveState(h2, { sync: { 'NYC - All': 'T7' }, read: ['Maybe'], skip: ['Other'] });
    savePending(h2, [{ calendar: 'NYC - All', eventId: 'old1', updated: 'u' }, { calendar: 'NYC - All', eventId: 'gone', removed: true }, { calendar: 'NYC - All', eventId: 'new1', updated: 'u', start: day(1) }, { calendar: 'NYC - All', eventId: 'nostart', updated: 'u', start: null }]);
    check('dropUnstarted: counts the old refs', dropUnstarted(h2), 1);
    check('dropUnstarted: removals and started refs stay (a null start is a start)', loadPending(h2).map(p => p.eventId), ['gone', 'new1', 'nostart']);
    check('dropUnstarted: tokens cleared, Read and Skip kept', loadState(h2), { sync: {}, read: ['Maybe'], skip: ['Other'] });
    saveState(h2, { sync: { 'NYC - All': 'T8' }, read: [], skip: [] });
    check('dropUnstarted: nothing old, nothing touched', [dropUnstarted(h2), loadState(h2).sync], [0, { 'NYC - All': 'T8' }]);
  }

  /* ----- copies.js ----- */
  const T = '2026-12-12T15:00:00-05:00', E = '2026-12-12T15:30:00-05:00';
  const mk = (id, title, extra) => Object.assign({ id, summary: title, start: { dateTime: T }, end: { dateTime: E }, iCalUID: 'uid-' + id + '@x' }, extra || {});
  check('strip: tags and leading initials', [stripTitle('[DE] KC - Showing - 12 Test St [DE - John]'), stripTitle('GK: Showing 12 Test St'), stripTitle('JG - Showing 12 Test St'), stripTitle('724 Bay Ave - Showing')],
    ['showing - 12 test st', 'showing 12 test st', 'showing 12 test st', '724 bay ave - showing']);
  check('instance key: uid and original start', instanceKey('X', { id: 'e', iCalUID: 'u@x', originalStartTime: { dateTime: T }, start: { dateTime: E } }), 'u@x#' + T);
  check('instance key: no uid, calendar and id', instanceKey('X', { id: 'e', start: { dateTime: T } }), 'X/e');

  /* grouping by instance key: same uid and same original start */
  const same1 = mk('1', 'Showing 12 Test St', { iCalUID: 'shared@x' }), same2 = mk('2', 'Different title', { iCalUID: 'shared@x' });
  let gs = group([{ calendar: 'NYC - All', event: same1 }, { calendar: 'GVC - Master', event: same2 }], {});
  check('same instance key: one group', gs.length, 1);
  check('group key is the first copy\'s instance key', gs[0].key, 'shared@x#' + T);
  /* a repeating event: same uid, different instance starts stay apart */
  const rep = (id, start) => ({ id, summary: 'Open house', iCalUID: 'rep@x', start: { dateTime: start }, end: { dateTime: start }, originalStartTime: { dateTime: start } });
  check('repeating instances stay separate', group([{ calendar: 'A', event: rep('i1', '2026-12-12T15:00:00Z') }, { calendar: 'A', event: rep('i2', '2026-12-19T15:00:00Z') }], {}).length, 2);

  /* grouping by stripped title, same start and end */
  gs = group([{ calendar: 'NYC - All', event: mk('3', 'Showing 12 Test St') }, { calendar: 'NYC - Katie', event: mk('4', 'KC - Showing 12 Test St [NYC - Katie]') }, { calendar: 'GVC - Master', event: mk('5', '[DE] Showing 12 Test St') }], {});
  check('stripped title, same start and end: one group', [gs.length, gs[0].copies.length], [1, 3]);
  check('the stored title is the plain copy\'s', gs[0].title, 'Showing 12 Test St');
  gs = group([{ calendar: 'A', event: mk('6', 'KC - Showing 12 Test St') }, { calendar: 'B', event: mk('7', '[DE] Showing 12 Test St') }], {});
  check('no plain copy: the first copy\'s title', gs[0].title, 'KC - Showing 12 Test St');
  /* one copy booked shorter than the other: still one meeting */
  gs = group([{ calendar: 'A', event: mk('20', 'Team Meeting') }, { calendar: 'B', event: mk('21', 'Team Meeting [tasks]', { end: { dateTime: '2026-12-31T23:00:00Z' } }) }], {});
  check('same start and title, different ends: one group', gs.length, 1);
  /* two different showings at the same time stay two */
  gs = group([{ calendar: 'A', event: mk('8', 'Showing 12 Test St', { location: '12 Test St' }) }, { calendar: 'B', event: mk('9', 'Showing 99 Other Ave', { location: '99 Other Ave' }) }], {});
  check('two showings at one time stay two', gs.length, 2);
  check('with places that differ they are not "same start"', gs.map(x => [x.sameStart, x.sameStartWith]), [[false, []], [false, []]]);
  gs = group([{ calendar: 'A', event: mk('10', 'Showing 12 Test St') }, { calendar: 'B', event: mk('11', 'Tour for the Smiths') }], {});
  check('same start, no location to tell them apart: asked about', [gs.length, gs[0].sameStart, gs[0].sameStartWith.length, gs[1].sameStart, gs[1].sameStartWith.length], [2, true, 1, true, 1]);
  const later = mk('12', 'Showing 12 Test St', { start: { dateTime: '2026-12-12T17:00:00-05:00' }, end: { dateTime: '2026-12-12T17:30:00-05:00' } });
  gs = group([{ calendar: 'A', event: mk('13', 'Showing 12 Test St') }, { calendar: 'A', event: later }], {});
  check('same title, different time: two', gs.length, 2);

  /* the title rule also looks at the place: different places stay apart, a blank place or the same one joins */
  gs = group([{ calendar: 'A', event: mk('l1', 'Showing', { location: '12 Test St, 4A' }) }, { calendar: 'B', event: mk('l2', 'KC - Showing', { location: '99 Other Ave' }) }], {});
  check('same stripped title and times, different places: two showings', gs.length, 2);
  gs = group([{ calendar: 'A', event: mk('l3', 'Showing', { location: '12 Test St, 4A' }) }, { calendar: 'B', event: mk('l4', '[DE] Showing', { location: '  12 TEST st, 4a ' }) }], {});
  check('same place once trimmed and lower-cased: one group', gs.length, 1);
  gs = group([{ calendar: 'A', event: mk('l5', 'Showing', { location: '12 Test St, 4A' }) }, { calendar: 'B', event: mk('l6', '[DE] Showing') }], {});
  check('one place blank: one group', gs.length, 1);
  gs = group([{ calendar: 'A', event: mk('e1', '[DE]') }, { calendar: 'B', event: mk('e2', 'KC - ') }, { calendar: 'C', event: mk('e3', '') }], {});
  check('titles that strip to nothing never group by title (three groups, each asked about)', [gs.length, gs.every(g => g.sameStart)], [3, true]);
  gs = group([{ calendar: 'A', event: mk('e4', '[DE]') }, { calendar: 'B', event: mk('e5', '[DE]', { iCalUID: 'uid-e4@x' }) }], {});
  check('an empty title still groups by the instance key', gs.length, 1);

  /* the real shapes of one meeting stored twice: the copies' location strings differ, the meeting does not */
  const MEET = 'https://meet.google.com/abc-defg-hij', MIME = 'https://url.us.m.mimecastprotect.com/s/Zx9Yw8Vv7U?domain=meet.google.com';
  gs = group([{ calendar: 'A', event: mk('j1', 'Walkthrough', { location: '575 Madison ' }) }, { calendar: 'B', event: mk('j2', '[DE] Walkthrough', { location: '575 Madison ; ' + MEET }) }], {});
  check('shape 1: a street, and the street plus a meeting link: one group', gs.length, 1);
  gs = group([{ calendar: 'A', event: mk('j3', 'Walkthrough', { location: '12 Test St, New York, NY 10022, USA' }) }, { calendar: 'B', event: mk('j4', 'Walkthrough [tasks]', { location: '12 Test St, New York, NY 10022, USA; ' + MIME }) }], {});
  check('shape 2: an address, and the same address plus a rewritten link: one group', gs.length, 1);
  gs = group([{ calendar: 'A', event: mk('j5', 'Check-in call', { location: MEET }) }, { calendar: 'B', event: mk('j6', 'Check-in call', { location: MIME }) }], {});
  check('shape 3: a meeting link and the mail filter\'s rewrite of it: one group', gs.length, 1);
  gs = group([{ calendar: 'A', event: mk('j7', 'Walkthrough', { location: '575 Madison Ave\nNew York, NY' }) }, { calendar: 'B', event: mk('j8', 'Walkthrough', { location: '575 madison' }) }], {});
  check('a street in two lines fits the short form of it', gs.length, 1);
  gs = group([{ calendar: 'A', event: mk('j9', 'Walkthrough', { location: '12 Test St, Apt 4A' }) }, { calendar: 'B', event: mk('j10', 'Walkthrough', { location: '12 Test St, Apt 5B; ' + MEET }) }], {});
  check('two units of one building stay apart', gs.length, 2);
  gs = group([{ calendar: 'A', event: mk('j11', 'Showing', { location: '12 Test St, New York, NY 10022, USA' }) }, { calendar: 'B', event: mk('j12', 'Showing', { location: '99 Other Ave, New York, NY 10022, USA; ' + MEET }) }], {});
  check('two different streets at one time stay apart', gs.length, 2);
  gs = group([{ calendar: 'A', event: mk('j13', 'Showing', { location: '12 Test St' }) }, { calendar: 'B', event: mk('j14', 'Showing', { location: '112 Test St' }) }], {});
  check('12 Test St is not inside 112 Test St (whole words only)', gs.length, 2);
  gs = group([{ calendar: 'A', event: mk('j15', 'Showing', { location: '12 Test St' }) }, { calendar: 'B', event: mk('j16', 'Showing', { location: MEET }) }, { calendar: 'C', event: mk('j17', 'Showing', { location: '99 Other Ave' }) }], {});
  check('an online copy cannot bridge two different streets', gs.map(g => g.copies.length).sort(), [1, 2]);
  check('locations: links, USA and case come off; street words stay', [locTokens('  575 MADISON ; ' + MEET), locTokens('1 A St, New York, NY, USA'), locTokens(MIME), locTokens('Zoom'), locTokens('')], [['575', 'madison'], ['1', 'a', 'st', 'new', 'york', 'ny'], [], [], []]);
  check('locationsFit: blank, online only, one inside the other', [locationsFit('', '12 Test St'), locationsFit(MEET, MIME), locationsFit(MEET, '12 Test St'), locationsFit('12 Test St', '12 Test St, Apt 4A, New York'), locationsFit('12 Test St, 4A', '12 Test St, 5B')], [true, true, true, true, false]);

  /* tags the calendar sync adds come off the stored title; the team's own words stay */
  const names = Object.keys(PEOPLE);
  check('cleanTitle: [DE], calendar names, [tasks], [EXTERNAL] come off', [
    cleanTitle('[DE] Walkthrough [' + names[0] + '] [' + names[1] + ']'), cleanTitle('Walkthrough [tasks]'), cleanTitle('Walkthrough [EXTERNAL]'), cleanTitle('[de] Walkthrough [DE - ' + names[10].split(' - ')[1] + ']')],
    ['Walkthrough', 'Walkthrough', 'Walkthrough', 'Walkthrough']);
  check('cleanTitle: the team\'s own brackets and Canceled stay; an untagged title is returned as it is', [
    cleanTitle('[Hold] Walkthrough [DE]'), cleanTitle('Canceled: Walkthrough [DE]'), cleanTitle('CANCELLED Walkthrough [tasks]'), cleanTitle('  Plain   title '), cleanTitle('[DE]')],
    ['[Hold] Walkthrough', 'Canceled: Walkthrough', 'CANCELLED Walkthrough', '  Plain   title ', '[DE]']);
  gs = group([{ calendar: 'A', event: mk('t1', '[DE] Walkthrough [' + names[0] + '] [' + names[1] + ']') }, { calendar: 'B', event: mk('t2', 'Walkthrough [tasks]') }, { calendar: 'C', event: mk('t3', '[DE] Walkthrough') }], {});
  check('the group title comes from the copy with the fewest tags, cleaned', [gs.length, gs[0].title], [1, 'Walkthrough']);

  /* the one-time tidy of stored rows (job.js tidyStored): what planTidy decides */
  const trow = (key, title, loc, copies, extra) => Object.assign({ event_key: key, copies, title, location: loc, starts_at: T, ends_at: E, all_day: false, kind: 'other_work', cancelled: false, market: 'NYC',
    agent_ids: [], notes_feedback: [], changed_at: '2026-12-01T00:00:00.000Z', place_id: null, property_id: null, match_source: null, matched_by: null }, extra || {});
  const cp = (...ids) => ids.map(i => ({ calendar: 'A', eventId: i }));
  let plan = planTidy([
    trow('k2', 'Walkthrough', '575 Madison ; ' + MEET, cp('b'), { agent_ids: ['a2'], place_id: 'pl1', property_id: 'pr1', match_source: 'claude', matched_by: 'claude', notes_feedback: [{ text: 'n1', at: 'x' }] }),
    trow('k1', '[DE] Walkthrough [' + names[0] + ']', '575 Madison ', cp('a'), { agent_ids: ['a1'] }),
    trow('k9', 'Walkthrough', '99 Other Ave', cp('z'))], new Set());
  check('tidy: two rows of one meeting become one: earliest key, copies and agents joined, link and title taken', plan.ops.map(o => [o.key, o.absorbed, o.patch.copies, o.patch.agent_ids, o.patch.place_id, o.patch.property_id, o.patch.match_source, o.patch.title, o.refs]),
    [['k1', ['k2'], [{ calendar: 'A', eventId: 'a' }, { calendar: 'A', eventId: 'b' }], ['a1', 'a2'], 'pl1', 'pr1', 'claude', 'Walkthrough', ['A/a', 'A/b']]]);
  check('tidy: the other street is left alone', plan.ops.some(o => o.key === 'k9' || o.absorbed.indexOf('k9') !== -1), false);
  plan = planTidy([trow('k1', 'Walkthrough', '575 Madison', cp('a')), trow('k2', 'Walkthrough', MEET, cp('b'))], new Set(['k2']));
  check('tidy: the row with feedback is the survivor, though its key is later', plan.ops.map(o => [o.key, o.absorbed]), [['k2', ['k1']]]);
  plan = planTidy([trow('k1', 'Walkthrough', '575 Madison', cp('a')), trow('k2', 'Walkthrough', MEET, cp('b'))], new Set(['k1', 'k2']));
  check('tidy: two rows with feedback are both left, and counted', [plan.ops.length, plan.conflicts], [0, 1]);
  plan = planTidy([trow('k1', 'Walkthrough [tasks]', '575 Madison', cp('a')), trow('k2', 'Other [EXTERNAL]', '', cp('b'))], new Set());
  check('tidy: rows that join nothing only get their titles cleaned', plan.ops.map(o => [o.key, o.absorbed, o.patch]), [['k1', [], { title: 'Walkthrough' }], ['k2', [], { title: 'Other' }]]);
  plan = planTidy([trow('k1', 'Walkthrough', '575 Madison', cp('a')), trow('k2', 'Walkthrough', '', cp('b'), { match_source: 'person', place_id: 'pl9' }), trow('k3', 'Walkthrough', '575 Madison', cp('c'), { place_id: 'pl1', match_source: 'claude' })], new Set());
  check('tidy: a person\'s link beats a claude one', [plan.ops[0].patch.place_id, plan.ops[0].patch.match_source], ['pl9', 'person']);
  plan = planTidy([trow('k1', 'Walkthrough', '575 Madison', cp('a')), trow('k2', 'Different', '575 Madison', cp('b')), trow('k3', 'Walkthrough', '575 Madison', cp('a'), { starts_at: '2026-12-13T15:00:00-05:00', ends_at: '2026-12-13T15:30:00-05:00' })], new Set());
  check('tidy: another title, or another day, never merges (a copy in two rows does)', plan.ops.map(o => [o.key, o.absorbed]), [['k1', ['k3']]]);
  check('tidy: nothing to do, nothing planned', planTidy([trow('k1', 'Walkthrough', '575 Madison', cp('a'))], new Set()), { ops: [], conflicts: 0 });

  /* known: a changed copy finds its unchanged siblings */
  const row = { event_key: 'old-key#1', copies: [{ calendar: 'NYC - All', eventId: 'r1' }, { calendar: 'GVC - Master', eventId: 'r2' }], title: 'Showing 12 Test St', starts_at: '2026-12-12T20:00:00Z', ends_at: '2026-12-12T20:30:00Z', all_day: false };
  gs = group([{ calendar: 'GVC - Master', event: mk('r2', '[DE] Showing 12 Test St (moved note)') }], { rows: [row] });
  check('a changed copy keeps the stored group\'s key; the unchanged one is its sibling', [gs[0].key, gs[0].known, gs[0].siblings], ['old-key#1', true, [{ calendar: 'NYC - All', eventId: 'r1' }]]);
  gs = group([{ calendar: 'Other', event: mk('r9', 'KC - Showing 12 Test St') }], { rows: [row] });
  check('a new copy of a stored showing joins it by title and time', [gs[0].key, gs[0].known], ['old-key#1', true]);
  check('the key stays when the supplying copy is gone (only the sibling changed)', group([{ calendar: 'GVC - Master', event: mk('r2', 'Showing 12 Test St') }], { rows: [Object.assign({}, row, { copies: [{ calendar: 'GVC - Master', eventId: 'r2' }] })] })[0].key, 'old-key#1');
  const idx = { 'NYC - All/p1': { key: 'personal#1', work: 'no' }, 'GVC - Master/p2': { key: 'personal#1', work: 'no' } };
  gs = group([{ calendar: 'GVC - Master', event: mk('p2', 'Dentist') }], { rows: [], index: idx });
  check('the seen index gives a changed copy its group key and verdict', [gs[0].key, gs[0].work, gs[0].siblings], ['personal#1', 'no', [{ calendar: 'NYC - All', eventId: 'p1' }]]);
  check('an unrelated copy is new, with no verdict', (g2 => [g2[0].known, g2[0].work])(group([{ calendar: 'A', event: mk('n1', 'Lunch') }], { rows: [row], index: idx })), [false, null]);

  /* ----- the dry read ----- */
  const outDir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-dry-')), 'exports');
  const dspec = {
    list: [entry('id-nyc', 'NYC - All'), entry('id-kat', 'NYC - Katie'), entry('id-co', 'CO - All'), entry('id-new', 'Pat - Personal')],
    cals: {
      'id-nyc': { events: [mk('d1', 'Showing 12 Test St', { location: '12 Test St' }), mk('d2', 'Showing 99 Other Ave - CANCELED', { location: '' }), mk('d3', 'Team lunch', { description: 'NOTES', attendees: [{ email: 'g@example.com' }] })] },
      'id-kat': { events: [mk('d4', 'KC - Showing 12 Test St', { location: '12 Test St' })] },
      'id-co': { events: [mk('d5', 'Showing in CO')] }, 'id-new': { events: [mk('d6', 'Dentist')] }
    }
  };
  const gd = fake(dspec);
  const out = await dry.run({ cal: gd, outDir, now: new Date(2026, 11, 11, 9, 5) });
  const md = fs.readFileSync(out.files[0], 'utf8'), jl = fs.readFileSync(out.files[1], 'utf8');
  check('dry read: dated names in exports', out.files.map(f => path.basename(f)), ['calendar-dry-read-2026-12-11-0905.md', 'calendar-sample-2026-12-11-0905.jsonl']);
  check('dry read: lists every calendar name', ['NYC - All', 'NYC - Katie', 'CO - All', 'Pat - Personal'].filter(n => md.indexOf(n) === -1), []);
  check('dry read: the unknown calendar is flagged', /Pat - Personal \| NO/.test(md), true);
  check('dry read: CO - All is not read', gd.log.some(l => l.id === 'id-co'), false);
  check('dry read: counts (copies, events, showings, blank, cancelled)', [out.summary.copies, out.summary.groups, out.summary.showingGroups, out.summary.blank, out.summary.cancelled], [5, 4, 2, 1, 1]);
  check('dry read: showings by market', out.summary.byMarket, { NYC: 2 });
  check('dry read: sample holds known calendars only, no notes or guests', [jl.split('\n').filter(Boolean).length, /NOTES|example\.com|Dentist|Showing in CO/.test(jl)], [4, false]);
  check('dry read: the sample keeps title, time, location, calendar', Object.keys(JSON.parse(jl.split('\n')[0])).sort(), ['calendar', 'end', 'location', 'start', 'title']);
  const out2 = await dry.run({ cal: fake(dspec), outDir, now: new Date(2026, 11, 11, 9, 5) });
  check('dry read: a second run in the same minute never overwrites', [out2.files.map(f => path.basename(f)), fs.readdirSync(outDir).length], [['calendar-dry-read-2026-12-11-0905-2.md', 'calendar-sample-2026-12-11-0905-2.jsonl'], 4]);

  check('places: one street however it is typed', [['225 E 79th', '225 E 79 - PHA'], ['347 W Broadway', '347 West Broadway, Unit 6, New York, NY 10013'], ['150 E 61 St - 10C', '150 E 61 - 10C']].map(p => locationsFit(p[0], p[1])), [true, true, true]);
  check('places: other homes stay apart', [['225 E 70 - PH', '225 E 79 - PH'], ['150 E 61 - 10C', '150 E 61 - 12E'], ['12 W 9', '12 E 9'], ['12 Ocean St', '12 Ocean Ave']].map(p => locationsFit(p[0], p[1])).concat(locationsFit('12 Ocean St', '12 Ocean Street, Brielle')), [false, false, false, false, true]);

  /* blocks that say nothing are not events (2026-12-27: "Elliman NJ (Office)" was 126 of the 338 stored rows) */
  {
    const { saysNothing } = require('../helper/calendar/read.js');
    const says = t => saysNothing({ summary: t });
    check('coaching: one person\'s own is not a team event, a team session is', ['[DE] A Person/B Person Coaching Call [DE - John]', 'A Person: Coaching Session', 'GVC Team Coaching Session', 'Coaching the new hire on showings'].map(says), [true, true, false, false]);
    check('says nothing: office markers, busy, home, placeholders, tests', ['Elliman NJ (Office)', '[DE] Elliman NYC (Office) [DE - Katie]', 'KC - Busy', 'GK: BUSY', 'Home', '[Placeholder Item]', 'TEST '].map(says), [true, true, true, true, true, true, true]);
    check('says something: anything with a subject', ['KC - Showing', 'Test the sound system', 'Office Internet Install', 'Elliman Town Hall', 'Busy week planning', ''].map(says), [false, false, false, false, false, false]);
  }

  /* the read and dry-read files never touch the database or Claude */
  ['read.js', 'dry-read.js', 'copies.js', 'calendars.js'].forEach(f => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'helper', 'calendar', f), 'utf8');
    check(f + ': no database, no Claude', /supabase|anthropic|api\.anthropic|\.from\(|\.rpc\(/i.test(src.replace(/\/\*[\s\S]*?\*\//g, '')), false);
  });

  if (failures.length) { console.log(failures.length + ' FAILED, ' + pass + ' passed\n  ' + failures.join('\n  ')); process.exit(1); }
  console.log('calendar read: all ' + pass + ' checks passed');
})();
