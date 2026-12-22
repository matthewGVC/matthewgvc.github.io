/* ============================================================
   What is coming to market nearby (assets/js/nearby.js): the towns' distances, which pipeline lines are offered,
   which place the words mean, and the words and order of the rows. Pure: no page, no network.

     node scripts/test-nearby.js
   ============================================================ */
'use strict';
const path = require('path');
const N = require('../assets/js/nearby.js'), PL = require('../assets/js/dev-pipeline.js');
global.window = {};
require(path.join(__dirname, '..', 'tools', 'nj-footprint', 'nj-towns.js'));
const OUT = global.window.NJ_TOWNS.towns;

let pass = 0;
const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}
const r1 = n => n === null ? null : Math.round(n * 10) / 10;

/* ---------- the table ---------- */
{
  // the coordinates printed on each town's Wikipedia page, read 2026-12-21
  const SAID = { 'brielle': [40.1055, -74.0637], 'sea bright': [40.3614, -73.9742], 'surf city': [39.6586, -74.1683], 'red bank': [40.3487, -74.0665], 'keansburg': [40.4519, -74.1556], 'beach haven': [39.576, -74.2518] };
  const off = Object.keys(SAID).filter(t => {
    N.TOWNS.NJ.zz = SAID[t]; const m = N.miles('NJ', t, 'zz'); delete N.TOWNS.NJ.zz; return !(m < 2);
  });
  check('six New Jersey towns sit within 2 miles of their published coordinates', off, []);
  // against the outline file itself: the distance between two towns is the distance between their label points (0.0686 miles a unit)
  const one = {}; OUT.forEach(t => { const k = t.name.toLowerCase(); one[k] = one[k] ? null : t; });
  const names = Object.keys(N.TOWNS.NJ).filter(k => one[k]);
  let worst = 0;
  names.forEach(a => { const p = one[a].c, q = one.brielle.c, units = Math.hypot(p[0] - q[0], p[1] - q[1]); if (units > 60) worst = Math.max(worst, Math.abs(N.miles('NJ', a, 'Brielle') / units - 0.0678) / 0.0678); });
  check('every New Jersey distance agrees with the outline file (one scale, within 3%)', [names.length > 90, worst < 0.03], [true, true]);
  check('the towns our own work is in are in the table', ['Brielle', 'Sea Bright', 'Belmar', 'Point Pleasant Beach', 'Surf City', 'Spring Lake', 'Long Branch', 'Rumson', 'Fair Haven', 'Red Bank', 'Asbury Park', 'Colts Neck', 'Wall', 'Manahawkin', 'Ortley Beach'].filter(t => N.miles('NJ', t, 'Howell') === null), []);
  check('and Florida\'s', ['Delray Beach', 'Boca Raton', 'Fort Lauderdale', 'West Palm Beach'].filter(t => N.miles('FL', t, 'Jupiter') === null), []);
  check('every alias leads to a town in the table', ['NJ', 'FL'].map(s => Object.keys(N.ALIASES[s]).filter(a => !N.TOWNS[s][N.ALIASES[s][a]])), [[], []]);
}
check('miles: the same town is 0, however it is written', [N.miles('NJ', 'Wall Township', 'wall'), N.miles('NJ', 'Brielle', 'BRIELLE')], [0, 0]);
check('miles: Marlboro keeps its boro', r1(N.miles('NJ', 'Marlboro', 'Morganville')), 0);
check('miles: a town not in the table is near only itself', [N.miles('NJ', 'Bayonne', 'Bayonne'), N.miles('NJ', 'Bayonne', 'Brielle'), N.miles('FL', 'Brielle', 'Delray Beach'), N.miles('NJ', '', '')], [0, null, null, null]);
check('miles: Delray to Boca is near, Delray to Fort Lauderdale is not', [N.miles('FL', 'Delray Beach', 'Boca Raton') < N.MILES, N.miles('FL', 'Delray Beach', 'Fort Lauderdale') < N.MILES], [true, false]);
check('Ocean Township is left out: two towns have the name', N.miles('NJ', 'Ocean Twp', 'Deal'), null);

/* ---------- which lines are offered ---------- */
const NOW = new Date('2026-12-21T17:00:00Z');
let gid = 0;
const L = (name, town, x) => Object.assign({ asana_gid: String(++gid), name, section: 'Imminent', town, state: 'NJ', units: null, window_start: '2027-01-15', window_end: '2027-02-15', est_listing: null, listing_date: null, touched_at: '2026-12-10T12:00:00Z', read_at: '2026-12-21T09:30:00Z', dev_project_id: null, gone_at: null }, x || {});
const DEVS = [{ id: 'd1', name: '12 Sample Ln', href: 'job/?dev=12-sample-ln', town: 'Brielle' }];
const E = (lines, states, devs) => N.entries(lines, devs || DEVS, { PL, states: states || ['NJ'], now: NOW });
check('kept: coming lines only (gone, paused, closed, the graveyard and Active are not)',
  E([L('A', 'Brielle'), L('B', 'Brielle', { gone_at: '2026-12-01' }), L('C', 'Brielle', { section: 'Pause' }), L('D', 'Brielle', { section: 'Closed' }), L('E', 'Brielle', { section: 'Graveyard' }), L('F', 'Brielle', { section: 'Active' }), L('G', 'Brielle', { section: 'DD/Approvals' })]).map(e => e.name), ['A', 'G']);
check('kept: only the person\'s states, and never a line with no state', [E([L('A', 'Delray Beach', { state: 'FL' }), L('B', 'x', { state: null }), L('C', 'x', { state: 'NYC' })]).length, E([L('A', 'Delray Beach', { state: 'FL' })], ['FL']).length], [0, 1]);
check('a linked line wears its development\'s name and page; one whose development this person was not offered is dropped', E([L('Their name', 'Brielle', { dev_project_id: 'd1' }), L('Hidden', 'Brielle', { dev_project_id: 'd9' })]).map(e => [e.name, e.href, e.dev]), [['12 Sample Ln', 'job/?dev=12-sample-ln', 'd1']]);
check('a loose line opens the New Dev board at itself', E([L('A', 'Brielle', { asana_gid: '77' })])[0].href, 'new-dev/#line-77');
{
  const two = (a, b) => E([L('Lot 1', '', Object.assign({ dev_project_id: 'd1' }, a)), L('Lot 2', 'Brielle', Object.assign({ dev_project_id: 'd1' }, b))]);
  check('two lots are one row: the sooner window, the first town given, how many homes', two({ window_start: '2027-05-15', window_end: '2027-06-15' }, {}).map(e => [e.town, e.units, e.when]), [['Brielle', 2, 'aiming Jan to Feb 2027']]);
  check('two lots: the units are summed when given', two({ units: 3 }, { units: 1 })[0].units, 4);
  check('two lots: not confirmed only when neither has been touched', [two({ touched_at: '2026-07-01T00:00:00Z' }, {})[0].confirmed, two({ touched_at: '2026-07-01T00:00:00Z' }, { touched_at: null })[0].confirmed], [true, false]);
}
check('a listing date that has gone by does not drop a line still marked as coming, and is never its target', E([L('Edge', 'Delray Beach', { listing_date: '2026-01-05', window_start: null, window_end: '2027-01-04' })]).map(e => e.when), ['aiming by Jan 2027']);
check('targets in the board\'s own words', [E([L('A', '', { window_start: '2026-10-15', window_end: '2026-12-15' })])[0].when, E([L('A', '', { window_start: null, window_end: null })])[0].when], ['Target passed', 'No target given']);

/* ---------- which place the words mean ---------- */
const P = (q, hits, states, list) => N.place(q, hits || [], list || [], states || ['NJ']).map(p => p.state + ' ' + p.town);
check('a whole town name', [P('Sea Bright'), P('brielle nj'), P('Brielle, New Jersey'), P('wall township')], [['NJ sea bright'], ['NJ brielle'], ['NJ brielle'], ['NJ wall']]);
check('a town at the end of an address', [P('ocean ave sea bright'), P('12 main st point pleasant beach')], [['NJ sea bright'], ['NJ point pleasant beach']]);
check('a street that shares a town\'s name is not the town', [P('monroe st'), P('jackson avenue')], [[], []]);
check('the longest name wins', P('west palm beach', [], ['FL']), ['FL west palm beach']);
check('an alias is a place', P('ortley beach'), ['NJ ortley beach']);
check('the start of a name, when it fits one or two towns', [P('briel'), P('bri'), P('sea'), P('br')], [['NJ brielle'], ['NJ brick', 'NJ brielle'], [], []]);
check('a town only a line has is a place too', P('bayonne', [], ['NJ'], [{ state: 'NJ', town: 'Bayonne' }]), ['NJ bayonne']);
const hit = (town, market) => ({ market: market || 'NJ', town });
check('else the towns of what was found, when they are one or two', [P('riverview', [hit('Brielle'), hit('Brielle')]), P('riverview', [hit('Brielle'), hit('Belmar'), hit('Rumson')]), P('riverview', [hit('Delray Beach', 'FL')]), P('riverview', [hit('')])], [['NJ brielle'], [], [], []]);

/* ---------- the rows ---------- */
const LIST = E([
  L('Far', 'Surf City'), L('Belmar one', 'Belmar', { units: 1 }), L('Brielle late', 'Brielle', { window_start: '2027-09-15', window_end: '2027-10-15', units: 8, touched_at: '2026-07-01T00:00:00Z' }),
  L('Brielle soon', 'Brielle'), L('No town', ''), L('Linked', 'Brielle', { dev_project_id: 'd1', window_start: '2028-01-15', window_end: '2028-02-15' })]);
const BEFORE = JSON.stringify(LIST);
const F = (q, hits, o) => N.find(q, LIST, hits || [], Object.assign({ states: ['NJ'] }, o || {}));
check('nearest first, then soonest; nothing past 10 miles; a line with no town only by its name', [F('brielle').title, F('brielle').rows.map(r => r.name)], ['Coming to market nearby', ['Brielle soon', 'Brielle late', '12 Sample Ln', 'Belmar one']]);
check('each row: town, how far, homes, target, not confirmed', F('brielle').rows.map(r => r.meta.join(' · ')), ['Brielle · aiming Jan to Feb 2027', 'Brielle · 8 homes · aiming Sep to Oct 2027 · Not confirmed', 'Brielle · aiming Jan to Feb 2028', 'Belmar, about 5 mi away · 1 home · aiming Jan to Feb 2027']);
check('a line\'s own name finds it, under the plain heading', [F('no town').title, F('no town').rows.map(r => [r.name, r.meta[0]])], ['Coming to market', [['No town', 'aiming Jan to Feb 2027']]]);
check('a row already on show is not repeated', F('brielle', [], { have: ['job/?dev=12-sample-ln'] }).rows.map(r => r.name), ['Brielle soon', 'Brielle late', 'Belmar one']);
check('never more than 4', N.find('brielle', E([1, 2, 3, 4, 5, 6].map(n => L('B' + n, 'Brielle'))), [], { states: ['NJ'] }).rows.length, 4);
check('nothing for two letters, for an unknown word, or when nothing is near', [F('br'), F('zzzz'), F('edison')], [null, null, null]);
check('nothing changes the list it was given', JSON.stringify(LIST) === BEFORE, true);

if (failures.length) { console.log(failures.length + ' failed:\n  - ' + failures.join('\n  - ')); process.exit(1); }
console.log('test-nearby: ' + pass + ' checks passed');
