/* ============================================================
   assets/js/dev-pipeline.js (stage R1): the map from a pipeline task to its development, the board's state groups,
   the freshness and window words, the stalled-read line and the counts. Pure: node scripts/test-dev-pipeline.js
   Names here are made up; the real pipeline lines live in the database only.
   ============================================================ */
'use strict';

const D = require('../assets/js/dev-pipeline.js');
const MK = require('../assets/js/markets.js');

let pass = 0, fail = 0;
const check = (name, got, want) => { if (JSON.stringify(got) === JSON.stringify(want)) pass++; else { fail++; console.log(name + '\n      expected ' + JSON.stringify(want) + '\n      got      ' + JSON.stringify(got)); } };

/* the map: pinned entry by entry, keyed by the pipeline task's Asana gid */
check('LINKS: pinned', D.LINKS, {
  '1212670906141693': { slug: '619-bradley' }, '1209370730364550': { slug: 'casa-avenida' }, '1209197618877822': { slug: 'le-reve' },
  '1211587977423407': { slug: 'peninsula-ave' }, '1216719863305849': { slug: 'belmar' }, '1209370730364544': { slug: 'edge' },
  '1216663619002323': { slug: '806-riverview-drive' },
  '1216663619002339': { slug: '405-old-bridge-rd', lot: '1' }, '1216663619002341': { slug: '405-old-bridge-rd', lot: '2' },
  '1216663619002346': { slug: '304-union-ln', lot: '1' }, '1216663619002352': { slug: '304-union-ln', lot: '2' },
  '1216663619002356': { slug: '366-north-3rd-street' },
  '1216663619002358': { slug: '315-foreman-ave', lot: '1' }, '1216663619002360': { slug: '315-foreman-ave', lot: '2' },
  '1213611712907112': { slug: 'amalfi' }, '1209370730364548': { slug: 'the-lumen' }, '1209370730364542': { slug: 'westwood' }
});
check('LINKS: every key is a gid (digits only), seventeen lines on fourteen developments', [Object.keys(D.LINKS).every(k => /^\d{10,}$/.test(k)), Object.keys(D.LINKS).length, new Set(Object.values(D.LINKS).map(l => l.slug)).size], [true, 17, 14]);
check('LINKS: a lot only where two lines share a development', (() => { const n = {}; Object.values(D.LINKS).forEach(l => { n[l.slug] = (n[l.slug] || 0) + 1; }); return Object.values(D.LINKS).every(l => (n[l.slug] > 1) === (l.lot !== undefined)); })(), true);

/* freshness: 60 days */
const NOW = Date.parse('2026-12-18T12:00:00Z');
const at = d => d + 'T10:00:00Z';
check('freshness: touched this month', D.freshness({ touched_at: at('2026-12-10') }, NOW), { text: 'Updated Dec 2026', stale: false });
check('freshness: exactly 60 days is still fresh', D.freshness({ touched_at: at('2026-10-19') }, NOW), { text: 'Updated Oct 2026', stale: false });
check('freshness: 61 days is stale', D.freshness({ touched_at: at('2026-10-18') }, NOW), { text: 'Not updated since Oct 2026', stale: true });
check('freshness: July', D.freshness({ touched_at: at('2026-07-09') }, NOW), { text: 'Not updated since Jul 2026', stale: true });
check('freshness: never touched says nothing', D.freshness({ touched_at: null }, NOW), { text: '', stale: false });
check('confirmed: fresh yes, stale no, unknown no', [D.confirmed({ touched_at: at('2026-12-01') }, NOW), D.confirmed({ touched_at: at('2026-07-01') }, NOW), D.confirmed({}, NOW)], [true, false, false]);

/* the day is the New York day: 22:00 on the 17th in New York is already the 18th in UTC */
const LATE = Date.parse('2026-12-18T03:00:00Z');
check('nyDay: 03:00 UTC on the 18th is the 17th in New York; midday UTC is the same day', [D.nyDay(LATE), D.nyDay(NOW), D.nyDay(Date.parse('2026-07-01T03:30:00Z'))], ['2026-12-17', '2026-12-18', '2026-06-30']);
check('freshness: counted from the New York day (61 UTC days is 60 New York days late at night, still fresh)', D.freshness({ touched_at: at('2026-10-18') }, LATE), { text: 'Updated Oct 2026', stale: false });

/* window words */
const T = '2026-12-18';
const w = r => D.windowWords(r, T);
check('window: two months, one year', w({ window_start: '2027-01-04', window_end: '2027-02-15' }), 'aiming Jan to Feb 2027');
check('window: one month', w({ window_start: '2027-01-04', window_end: '2027-01-30' }), 'aiming Jan 2027');
check('window: across a year', w({ window_start: '2026-12-20', window_end: '2027-02-15' }), 'aiming Dec 2026 to Feb 2027');
check('window: a start alone, an end alone', [w({ window_start: '2027-03-01' }), w({ window_end: '2027-03-01' })], ['aiming from Mar 2027', 'aiming by Mar 2027']);
check('window: the Est. Listing Date stands in when there is no window', w({ est_listing: '2027-05-10' }), 'aiming May 2027');
check('window: a passed window with no listing date', [w({ window_start: '2026-10-01', window_end: '2026-11-30' }), w({ est_listing: '2026-09-01' })], ['Target passed', 'Target passed']);
check('window: a window ending today has not passed', w({ window_start: '2026-12-01', window_end: '2026-12-18' }), 'aiming Dec 2026');
check('window: a listing date (always a past one) says Listed', w({ listing_date: '2026-10-05', window_end: '2026-09-01' }), 'Listed Oct 2026');
check('window: nothing known, nothing said', w({}), '');

/* the stalled read: newest read_at over two days old */
const ago = h => new Date(NOW - h * 36e5).toISOString();
check('stalled: read this morning', D.stalled([{ read_at: ago(8) }, { read_at: ago(500) }], NOW), null);
check('stalled: exactly two days is not yet stalled', D.stalled([{ read_at: ago(48) }], NOW), null);
check('stalled: over two days says since when (the newest read), by New York\'s day', D.stalled([{ read_at: '2026-12-14T04:30:00Z' }, { read_at: '2026-12-10T04:30:00Z' }], NOW), { since: 'Dec 13' });
check('stalled: no lines, no rows with a read: nothing to say', [D.stalled([], NOW), D.stalled([{ read_at: null }], NOW)], [null, null]);

/* two homes */
check('homes: two lines, two lots', D.homesWord([{ lot: '2' }, { lot: '1' }]), 'House 1 · House 2');
check('homes: two lines on one lot are one home', [D.homesWord([{ lot: '1' }, { lot: '2' }, { lot: '2' }]), D.homesWord([{ lot: '2' }, { lot: '2' }])], ['House 1 · House 2', '']);
check('homes: two lines with no lots', D.homesWord([{}, {}]), '2 homes');
check('homes: one line or none says nothing', [D.homesWord([{ lot: '1' }]), D.homesWord([])], ['', '']);

/* sections */
check('sectionKind', ['Imminent', 'DD/Approvals', 'Active', 'Pause', 'pause ', 'Closed', 'Graveyard', 'Something new', null].map(D.sectionKind),
  ['pipeline', 'pipeline', 'pipeline', 'paused', 'paused', 'archived', 'archived', 'pipeline', 'pipeline']);
check('sectionKind: a section given a small rename in Asana is still that section; a word inside another isn\'t (s13)', ['✅ Closed', 'Closed 2027', 'Closed / Done', 'GRAVEYARD', 'Paused', 'On Pause', 'Active', 'Not closed yet', 'Enclosed'].map(D.sectionKind),
  ['archived', 'archived', 'archived', 'archived', 'paused', 'paused', 'pipeline', 'pipeline', 'pipeline']);

/* grouping */
const dev = (id, market, status, extra) => Object.assign({ id, market, status, name: id }, extra || {});
const line = (gid, state, section, extra) => Object.assign({ asana_gid: gid, name: gid, state, section, dev_project_id: null, lot: null, gone_at: null, window_start: null, window_end: null, est_listing: null }, extra || {});
const ORDER = MK.devOrder();
check('markets: development order is New Jersey, Florida, New York', ORDER, ['NJ', 'FL', 'NYC']);

const devs = [dev('a', 'NJ', 'active', { n: 2 }), dev('b', 'NJ', 'active', { n: 1 }), dev('c', 'NJ', 'dormant'), dev('d', 'NJ', 'finished'), dev('e', 'NJ', 'archived'),
  dev('f', 'FL', 'active'), dev('g', 'NYC', 'dormant'), dev('h', '', 'active')];
const lines = [
  line('l1', 'NJ', 'Imminent', { dev_project_id: 'a', lot: '1' }), line('l2', 'NJ', 'Imminent', { dev_project_id: 'a', lot: '2' }),
  line('l3', 'NJ', 'Imminent', { dev_project_id: 'c' }),                              // linked to a paused development: stays under Paused
  line('l4', 'NJ', 'DD/Approvals', { window_start: '2027-03-01' }), line('l5', 'NJ', 'Imminent', { window_start: '2027-01-04' }),
  line('l6', 'NJ', 'Pause'), line('l7', 'NJ', 'Closed'), line('l8', 'NJ', 'Graveyard'),
  line('l9', 'NJ', 'Imminent', { gone_at: '2026-12-01T00:00:00Z' }),                  // gone: never drawn
  line('l10', 'FL', 'Active'), line('l11', null, 'Imminent'), line('l12', 'NJ', 'Imminent', { dev_project_id: 'gone-dev' })
];
const G = D.group(devs, lines, { order: ORDER, sort: (x, y) => x.n - y.n || 0 });
const names = (g, k) => g[k].map(it => it.job ? it.job.id : it.line ? it.line.asana_gid : it.asana_gid);
check('group: states in order, No state yet last', G.map(g => g.code), ['NJ', 'FL', 'NYC', null]);
const NJ = G[0];
check('group: New Jersey under way is sorted by the board\'s own sort', names(NJ, 'under'), ['b', 'a']);
check('group: two lines on one development gather under it, by lot', NJ.under.find(it => it.job.id === 'a').lines.map(r => r.lot), ['1', '2']);
check('group: pipeline-only lines by target window, the one with none last', names(NJ, 'pipeline'), ['l5', 'l4']);
check('group: a linked line sits where its development sits (Paused), never under In the pipeline', [names(NJ, 'paused'), NJ.paused.find(it => it.job && it.job.id === 'c').lines.map(r => r.asana_gid)], [['c', 'l6'], ['l3']]);
check('group: Finished holds the finished developments', names(NJ, 'finished'), ['d']);
check('group: archived holds the archived development, then Closed and Graveyard lines', names(NJ, 'archived'), ['e', 'l7', 'l8']);
check('group: a gone line is never drawn, anywhere', JSON.stringify(G).indexOf('l9'), -1);
check('group: a line linked to a development not on the board is never drawn', JSON.stringify(G).indexOf('l12'), -1);
check('group: Florida: its development and its Active line', [names(G[1], 'under'), names(G[1], 'pipeline')], [['f'], ['l10']]);
check('group: New York shows only because it has something (a paused development)', [names(G[2], 'paused'), G[2].under.length], [['g'], 0]);
check('group: a development with no market and a line with no state fall under No state yet', [names(G[3], 'under'), names(G[3], 'pipeline')], [['h'], ['l11']]);
check('group: New York is left out when it has nothing; No state yet too', D.group([dev('a', 'NJ', 'active')], [], { order: ORDER }).map(g => g.code), ['NJ']);
check('group: a development whose homes are listings is a bucket of its own: counted nowhere, its pipeline lines not drawn, its state still there', (() => {
  const g = D.group([], [line('l1', 'NJ', 'Imminent', { dev_project_id: 'z' })], { order: ORDER, listed: [dev('z', 'NJ', 'active')] });
  return [g.map(x => [x.code, x.listed.map(j => j.id), x.under.length, x.pipeline.length]), D.stateCounts(g[0])];
})(), [[['NJ', ['z'], 0, 0]], '']);
check('group: no lines at all (before the first read) draws the developments only', D.group([dev('a', 'FL', 'active')], [], { order: ORDER }).map(g => [g.code, g.under.length, g.pipeline.length]), [['FL', 1, 0]]);
check('group: their own state first', D.group([dev('a', 'NJ', 'active'), dev('b', 'NYC', 'active'), dev('c', 'FL', 'active')], [], { order: ORDER, first: ['NYC'] }).map(g => g.code), ['NYC', 'NJ', 'FL']);
check('group: two own states keep the list order between them', D.group([dev('a', 'NJ', 'active'), dev('b', 'NYC', 'active'), dev('c', 'FL', 'active')], [], { order: ORDER, first: ['NJ', 'FL'] }).map(g => g.code), ['NJ', 'FL', 'NYC']);
check('group: an unknown market code falls under No state yet', D.group([dev('a', 'XX', 'active')], [], { order: ORDER }).map(g => g.code), [null]);

/* counts: "n under way, n in the pipeline", only what is drawn under the heading */
check('counts: New Jersey', D.stateCounts(NJ), '2 under way, 2 in the pipeline');
check('counts: nothing under way leaves that part out', D.stateCounts(G[2]), '');
check('counts: an archived development is not under way', D.stateCounts({ under: [{ job: { archived: true } }, { job: {} }], pipeline: [] }), '1 under way');
check('counts: only a pipeline line', D.stateCounts({ under: [], pipeline: [{}] }), '1 in the pipeline');

console.log(fail ? fail + ' failed, ' + pass + ' passed' : pass + ' passed, 0 failed');
process.exit(fail ? 1 : 0);
