/* ============================================================
   Tests for helper/dev-overview.js — a development's units on Elliman and its open work.
   Fixtures only; reads nothing.

   Plain Node:  node scripts/test-dev-overview.js
   ============================================================ */
'use strict';

const O = require('../helper/dev-overview.js');

let pass = 0;
const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}

const NOW = '2026-12-14T05:00:00Z';
const recent = '2026-12-13T05:00:00Z', old = '2026-11-10T05:00:00Z';   // old = 34 days unseen
const row = (id, pid, unit, status, extra) => Object.assign({ de_listing_id: id, kind: 'sale', property_id: pid, first_seen: '2026-10-20T00:00:00Z',
  last_seen: recent, gvc_listed: true, ignored: false, status, unit, street: '9 Test Way' }, extra || {});

/* ---------- Le Reve-like: 5 townhomes, 2 for sale, 1 in contract, 2 not on Elliman ---------- */
const lrHouses = [{ id: 'p1', side: 'list', stage: 'Live' }, { id: 'p2', side: 'list', stage: 'Live' }, { id: 'p3', side: 'list', stage: 'In contract' },
  { id: 'pb', side: 'buy', stage: 'Archived' }];
const lrRows = [row(1, 'p1', 'B', 'Active'), row(11, 'p1', 'Unit B', 'Active'), row(2, 'p2', 'C', 'Active'), row(3, 'p3', 'E', 'Pending'),
  row(9, 'pb', 'A', 'Sold'),                                                       // buy side: never counts
  row(8, 'p2', 'F', 'Active', { gvc_listed: false }),                              // another broker's: never counts
  row(7, 'p2', 'G', 'Active', { ignored: true })];
const lrChanges = [{ property_id: 'p1', old_value: '"Prep"', new_value: '"Live"', source: 'Asana', at: '2026-10-25T10:00:00Z' },
  { property_id: 'p3', old_value: 'Live', new_value: 'In contract', source: 'DE', at: '2026-11-30T10:00:00Z' },
  { property_id: 'pb', new_value: 'Archived', source: 'DE', at: '2026-10-01T10:00:00Z' }];
const lr = O.unitsOf({ facts: { units: 5 } }, { deRows: lrRows, houses: lrHouses, changes: lrChanges, now: NOW });
check('Le Reve: counts', [lr.total, lr.seen, lr.listed, lr.contract, lr.sold, lr.offElliman, lr.left], [5, 3, 2, 1, 0, 2, 4]);
check('Le Reve: listed on = the earliest move to Live', lr.listedOn, '2026-10-25');
check('Le Reve: contract on = the Elliman change, not the buy-side one', lr.contractOn, '2026-11-30');
check('Le Reve: approx', lr.approx, true);

/* move to Live beats first_seen when it is earlier */
const early = O.unitsOf({ facts: { units: 1 } }, { deRows: [row(1, 'p1', 'B', 'Active')], houses: lrHouses,
  changes: [{ property_id: 'p1', old_value: 'Prep', new_value: 'Live', source: 'Asana', at: '2026-09-02T10:00:00Z' }], now: NOW });
check('listed on: the move to Live', early.listedOn, '2026-09-02');

/* ---------- a unit unseen 31+ days is gone; a sold one never is ---------- */
const gone = O.unitsOf({ facts: { units: 3 } }, { deRows: [row(1, 'p1', 'B', 'Active', { last_seen: old }),
  row(2, 'p2', 'C', 'Sold', { last_seen: old }), row(3, 'p3', 'D', 'Active')], houses: lrHouses, changes: [], now: NOW });
check('gone: unseen unit drops out, sold stays', [gone.seen, gone.listed, gone.sold, gone.offElliman, gone.left], [2, 1, 1, 1, 2]);
check('gone: no contract change, no contract day', gone.contractOn, null);

/* a Sold row speaks for the unit over a fresher Active one */
const both = O.unitsOf({ facts: { units: 1 } }, { deRows: [row(1, 'p1', 'B', 'Active'), row(2, 'p1', 'B', 'Sold', { last_seen: old })],
  houses: lrHouses, changes: [], now: NOW });
check('a sold row wins the unit', [both.seen, both.listed, both.sold, both.left], [1, 0, 1, 0]);

/* an unknown status is skipped, not thrown */
const odd = O.unitsOf({ facts: { units: 2 } }, { deRows: [row(1, 'p1', 'B', 'ComingSoon'), row(2, 'p2', 'C', 'Active')], houses: lrHouses, changes: [], now: NOW });
check('unknown status left alone', [odd.seen, odd.listed], [1, 1]);

/* rental rows never count */
const rent = O.unitsOf({ facts: { units: 2 } }, { deRows: [row(1, 'p1', 'B', 'Rented', { kind: 'rental' })], houses: lrHouses, changes: [], now: NOW });
check('rental rows never count', rent.seen, 0);

/* ---------- two houses on one lot, neither listed: the lot's own number of homes (R12: from its facts, or the list in code) ---------- */
check('a typed total says so, a counted one doesn\'t', [lr.typed, O.unitsOf({ facts: {} }, { deRows: [], houses: [], changes: [], now: NOW }).typed === undefined], [true, true]);
check('two homes in the facts count as two', O.unitsOf({ slug: '12-sample-ln', facts: { homes: 2 } }, { deRows: [], houses: [], changes: [], now: NOW }).total, 2);
check('a lot in the list still counts as two', O.unitsOf({ slug: '304-union-ln', facts: {} }, { deRows: [], houses: [], changes: [], now: NOW }).total, 2);

/* ---------- one-house NJ: no facts.units, total from the house listing ---------- */
const njHouses = [{ id: 'h1', side: 'list', stage: 'Sold' }, { id: 'h0', side: 'list', stage: 'Archived' }];
const nj = O.unitsOf({ facts: { kind: 'sfh' } }, { deRows: [row(5, 'h1', null, 'Sold')], houses: njHouses,
  changes: [{ property_id: 'h1', old_value: 'Live', new_value: 'Archived', source: 'DE', at: '2026-11-02T00:00:00Z' }], now: NOW });
check('one house: total 1 from the house listing (sold counts, archived not)', [nj.total, nj.sold, nj.left], [1, 1, 0]);
check('one house: Archived change by Elliman is the contract day', nj.contractOn, '2026-11-02');
const njNull = s => { const u = O.unitsOf({ facts: { kind: 'sfh' } }, { deRows: [row(5, 'h1', null, s, { gvc_listed: null })], houses: [{ id: 'h1', side: 'list', stage: 'Sold' }], changes: [], now: NOW }); return [u.seen, u.listed, u.sold, u.left]; };
check('one house linked by hand, its page never checked: sold is sold, for sale is for sale', [njNull('Sold'), njNull('Active')], [[1, 0, 1, 0], [1, 1, 0, 1]]);
const njNone = O.unitsOf({}, { deRows: [], houses: [{ id: 'h2', side: 'list', stage: 'Off market' }], changes: [], now: NOW });
check('nothing listed: total 0, left 0, no days', [njNone.total, njNone.left, njNone.listedOn], [0, 0, null]);

/* ---------- Casa-like: 8 townhomes, 4 on Elliman ---------- */
const casaHouses = [{ id: 'c1', side: 'list', stage: 'Live' }];
const casaRows = ['1', '2', '3', '4'].map((u, i) => row(20 + i, 'c1', u, 'Active', { first_seen: '2026-10-1' + i + 'T00:00:00Z' }));
const casa = O.unitsOf({ facts: { units: 8 } }, { deRows: casaRows, houses: casaHouses, changes: [], now: NOW });
check('Casa: 8 total, 4 seen, 4 off Elliman, 8 left', [casa.total, casa.seen, casa.listed, casa.offElliman, casa.left], [8, 4, 4, 4, 8]);
check('Casa: the day we first read a unit is never the day it was listed', casa.listedOn, null);
/* a unit first read already in contract: it counts, with no day (27 Dec: Casa Avenida said its contracts began the day we first looked) */
const firstRead = O.unitsOf({ facts: { units: 2 } }, { deRows: [row(1, 'p1', 'A', 'Pending')], houses: lrHouses, now: NOW,
  changes: [{ property_id: 'p1', old_value: null, new_value: 'In contract', source: 'DE', at: '2026-11-06T10:00:00Z' }] });
check('first read in contract: one contract, no day for it or its listing', [firstRead.contract, firstRead.contractOn, firstRead.listedOn], [1, null, null]);

/* a bad facts.units falls back to the house count */
check('facts.units not a whole number: a house development counts its houses, a building says it isn\'t known', [O.unitsOf({ facts: { kind: 'sfh', units: 'eight' } }, { houses: casaHouses, now: NOW }).total, O.unitsOf({ facts: { kind: 'multi', units: 'eight' } }, { houses: casaHouses, now: NOW }).total], [1, 0]);

/* ---------- a building whose number of units nobody has typed: what is for sale, never "of" a figure ---------- */
const B2 = (houses, deRows) => { const u = O.unitsOf({ facts: { kind: 'multi' } }, { houses, deRows: deRows || [], now: NOW }); return [u.total, u.left, u.offElliman, u.open, u.contract, u.sold]; };
const hs = (id, unit, stage, kind) => ({ id, unit, stage, side: 'list', kind: kind || 'sale' });
check('2 sold (their listings archived) and 2 for sale', B2([hs('a', 'A', 'Archived'), hs('b', 'B', 'Sold'), hs('c', 'C', 'Live'), hs('d', 'D', 'Live')],
  [row(1, 'a', 'A', 'Sold'), row(2, 'b', 'B', 'Sold'), row(3, 'c', 'C', 'Active'), row(4, 'd', 'D', 'Active')]), [0, 0, 0, { sale: 2, rent: 0 }, 0, 2]);
check('one home for sale and for rent, and another rented', B2([hs('a', 'A', 'Live'), hs('a2', 'A', 'Live', 'rental'), hs('b', 'B', 'Rented', 'rental')], [row(1, 'a', 'A', 'Active')]), [0, 0, 0, { sale: 1, rent: 1 }, 0, 0]);
check('for sale here and not on Elliman: for sale; in contract on Elliman, still Active here: not for sale', [B2([hs('a', 'A', 'Live')])[3], B2([hs('a', 'A', 'Live')], [row(1, 'a', 'A', 'ActiveUnderContract')]).slice(3)], [{ sale: 1, rent: 0 }, [{ sale: 0, rent: 0 }, 1, 0]]);
check('a typed number keeps its "of"', O.unitsOf({ facts: { kind: 'multi', units: 9 } }, { houses: [hs('a', 'A', 'Live')], now: NOW }).open, undefined);
check('a house for sale and for rent is one home; one sold and one for sale are two', [O.unitsOf({ facts: { kind: 'sfh' } }, { houses: [hs('a', '', 'Live'), hs('b', '', 'Live', 'rental')], now: NOW }).total,
  O.unitsOf({ facts: { kind: 'sfh' } }, { houses: [hs('a', 'House 1', 'Archived'), hs('b', '2', 'Live')], deRows: [row(1, 'a', '1', 'Sold')], now: NOW }).total], [1, 2]);
check('a house just started, nothing listed: one home', O.unitsOf({ facts: { kind: 'sfh', homes: 1 } }, { houses: [], now: NOW }).total, 1);

/* ---------- a rental building: how many homes, how many for rent, and never how many are left ---------- */
const RW = require('../assets/js/dev-milestones.js'), BOARD_U = (facts, houses, deRows) => { const u = O.unitsOf({ facts }, { houses, deRows: deRows || [], now: NOW }); return [u.rental || null, RW.rentWord(RW.unitsNow({ facts, overview: { units: u } }))]; };
const two = [hs('a', '204', 'Live', 'rental'), hs('b', '301', 'Live', 'rental')];
check('49 homes, two for rent', BOARD_U({ kind: 'multi', units: 49 }, two), [{ rent: 2 }, '49 homes, 2 for rent']);
check('both rented: the homes alone', BOARD_U({ kind: 'multi', units: 49 }, [hs('a', '204', 'Rented', 'rental'), hs('b', '301', 'Archived', 'rental')]), [{ rent: 0 }, '49 homes']);
check('no number of homes known: no total', BOARD_U({ kind: 'multi' }, two), [{ rent: 2 }, '']);
check('the number typed since the morning\'s count is used at once', RW.rentWord(RW.unitsNow({ facts: { kind: 'multi', units: 49 }, overview: { units: O.unitsOf({ facts: { kind: 'multi' } }, { houses: two, deRows: [], now: NOW }) } })), '49 homes, 2 for rent');
check('a home for sale, one with no listing, and a house are not rental buildings', [BOARD_U({ kind: 'multi', units: 9 }, two.concat(hs('c', 'C', 'Live'))), BOARD_U({ kind: 'multi', units: 9 }, []), BOARD_U({ kind: 'sfh' }, two)], [[null, ''], [null, ''], [null, '']]);

/* ---------- open work ---------- */
const schedule = { tasks: [
  { gid: 'a', name: 'Framing', section: 'Construction' },
  { gid: 'a1', parentGid: 'a', name: 'Frame walls', dueOn: '2026-12-20', completed: false },
  { gid: 'a2', parentGid: 'a', name: 'Frame roof', dueOn: '2026-12-01', completed: false },
  { gid: 'b', name: 'Permit', dueOn: '2026-11-01', completed: true },
  { gid: 'c', name: 'Pick tile', completed: false }] };
check('open: open dated leaves, earliest first', O.openOf(schedule, NOW), [{ label: 'Frame roof', on: '2026-12-01', section: 'Construction' }, { label: 'Frame walls', on: '2026-12-20', section: 'Construction' }]);
check('open: a step under one an agent isn\'t shown is marked, however deep', O.openOf({ tasks: [{ gid: '1', name: 'Set up LLC for property', section: '1. Start', parentGid: null }, { gid: '2', name: 'File the paperwork', parentGid: '1', dueOn: '2026-12-01' }, { gid: '3', name: 'Framing', section: 'Construction', parentGid: null, dueOn: '2026-12-02' }] }).map(x => [x.label, x.land || false]), [['File the paperwork', true], ['Framing', false]]);
check('open: no schedule, none', O.openOf(null, NOW), []);
check('steps: every work item, a group row never counted; none with no schedule', [O.stepsOf({ tasks: [{ gid: 'a', name: 'Build', section: 'Construction' }, { gid: 'b', name: 'Slab', parentGid: 'a', completed: true }, { gid: 'c', name: 'Walls', parentGid: 'a' }] }), O.stepsOf(null)], [{ done: 1, total: 2 }, null]);
check('last done: the newest finished step, by day; none finished or no schedule, none', [{ tasks: [{ completed: true, completedAt: '2026-04-13T15:00:00Z' }, { completed: true, completedAt: '2026-09-24T15:00:00Z' }, { completed: false, completedAt: '2026-10-01T15:00:00Z' }] }, { tasks: [] }, null].map(O.lastDoneOf), ['2026-09-24', null, null]);
const many = { tasks: Array.from({ length: 310 }, (_, i) => ({ gid: 'g' + i, name: 'T' + i, dueOn: '2027-01-' + String(1 + (i % 28)).padStart(2, '0') })) };
check('open: at most 300, so every late one is counted', O.openOf(many, NOW).length, 300);

/* ---------- a new house Elliman doesn't show speaks by its own stage ---------- */
const DM = require('../assets/js/dev-milestones.js'), sfh = (houses, deRows, f) => { const u = O.unitsOf({ facts: Object.assign({ kind: 'sfh' }, f) }, { houses, deRows: deRows || [], now: NOW }), n = DM.unitsNow({ facts: Object.assign({ kind: 'sfh' }, f), overview: { units: u } }); return [n.listed, n.contract, n.sold, n.left, u.seen, Object.keys(DM.fromElliman(u))]; };
const H = (id, stage, x) => Object.assign({ id, side: 'list', kind: 'sale', stage, unit: '' }, x);
check('a sold house Elliman never had: sold, none left, and nothing is called Elliman\'s', sfh([H('h', 'Sold')]), [0, 0, 1, 0, 0, []]);
check('in contract, and for sale', [sfh([H('h', 'In contract')]), sfh([H('h', 'Live')])], [[0, 1, 0, 0, 0, []], [1, 0, 0, 1, 0, []]]);
check('still being built, and our own purchase of the lot sold', sfh([H('h', 'Prep'), H('b', 'Sold', { side: 'buy' })]), [0, 0, 0, 1, 0, []]);
check('sold once and being got ready again: not called sold', sfh([H('h', 'Sold'), H('h2', 'Prep')]).slice(0, 3), [0, 0, 0]);
check('two houses on a lot, one sold', sfh([H('h1', 'Sold', { unit: 'House 1' }), H('h2', 'Prep', { unit: 'House 2' })]), [0, 0, 1, 1, 0, []]);
check('"House 1", "#1" and "1" are one house; House 2 and Lot 12 are others', [sfh([H('h1', 'Sold', { unit: 'House 1' }), H('h2', 'Live', { unit: '1' }), H('h3', 'Live', { unit: '#1' })]).slice(0, 3), sfh([H('h1', 'Sold', { unit: 'House 1' }), H('h2', 'Sold', { unit: 'House 2' }), H('h3', 'Sold', { unit: 'Lot 12' })]).slice(0, 3)], [[1, 0, 0], [0, 0, 3]]);
check('on Elliman: Elliman\'s word, counted once', sfh([H('h', 'Sold')], [row(1, 'h', '', 'Sold')]), [0, 0, 1, 0, 1, ['listedUnits', 'contractsSales']]);
check('Elliman dropped it: never for sale', sfh([H('h', 'Live')], [row(1, 'h', '', 'Active', { last_seen: old })]), [0, 0, 0, 1, 0, []]);
check('a rental is no sale', sfh([H('h', 'Live', { kind: 'rental' })]), [0, 0, 0, 1, 0, []]);
check('a building\'s units stay Elliman\'s', O.unitsOf({ facts: { kind: 'multi', units: 4 } }, { houses: [H('h', 'Sold', { unit: 'A' })], deRows: [], now: NOW }).own, undefined);

check('a house started since the morning\'s count has its homes already; a building has none to say', [DM.unitsNow({ facts: { kind: 'sfh', homes: 2 } }).left, DM.unitsNow({ facts: { kind: 'multi', units: 8 } })], [2, null]);
globalThis.GVC_JP = {}; globalThis.GVC_ADDR = require('../assets/js/address-aliases.js'); globalThis.GVC_DEV_ADDRESSES = { unitsAt: () => [{ street: '9 Sample Blvd' }] }; require('../assets/js/job-page/units.js');
const WORDS = Object.keys(require('../helper/de/status.js').MAP), said = WORDS.map((s, i) => globalThis.GVC_JP.units.of([{ de_listing_id: i, kind: s === 'Rented' ? 'rental' : 'sale', raw: { street: '9 Sample Blvd', unit: 'A', status: s } }], 'x')[0].word);
check('the Units card has a plain word for every status Elliman uses', WORDS.map((s, i) => s + ': ' + said[i]), ['Active: For sale', 'ActiveUnderContract: In contract', 'Pending: In contract', 'Sold: Sold', 'Rented: Rented']);
const selling = (ms, units) => DM.phases({ facts: { kind: 'multi' }, milestones: ms, overview: { units } }).find(p => p.key === 'selling').state, one = { total: 0, left: 0, contract: 1, sold: 0, open: { sale: 3, rent: 0 } };
check('one contract in a building of unknown size: selling, not sold out; done by hand is done', [selling({ contractsSales: { done: true, source: 'Elliman' } }, one), selling({ contractsSales: { done: true, source: 'By hand' } }, one)], ['progress', 'done']);

if (failures.length) { console.error('FAIL ' + failures.length + '\n  ' + failures.join('\n  ')); process.exit(1); }
console.log('ok ' + pass + ' checks');
