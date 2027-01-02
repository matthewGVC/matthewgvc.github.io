/* ============================================================
   Tests for assets/js/asana-map.js — turning an Asana task (as
   helper/asana/allow.js keeps it) into the workspace's words: stage,
   facts, deal dates, agents, checklist blocks and development hints.
   Made-up data only (helper/fixtures/synthetic/asana/ plus tasks built here).

   Plain Node:  node scripts/test-asana-map.js
   ============================================================ */
'use strict';

const fs = require('fs'), path = require('path');
const M = require('../assets/js/asana-map.js');
const allow = require('../helper/asana/allow.js');
const { roster, rosterInitials } = require('../helper/roster.js');

let pass = 0;
const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}

const FIX = path.join(__dirname, '..', 'helper', 'fixtures', 'synthetic', 'asana');
const fx = f => JSON.parse(fs.readFileSync(path.join(FIX, f), 'utf8'));

/* a kept task with just what a test needs */
let gidSeq = 7000;
function task(o) {
  return Object.assign({ gid: String(++gidSeq), name: 'T', completed: false, completedAt: null, dueOn: null,
    assignee: null, section: null, projectGid: 'p1', parentGid: null, fields: {} }, o);
}
const st = (status, section, extra) => task({ section: section || null, fields: Object.assign({ 'Listing Status': status }, extra || {}) });

/* ---------- stageOf: every row of plan §6.1 ---------- */
const ROWS = [
  ['Lead', 'Pitch'], ['Leads', 'Pitch'], ['Pitches', 'Pitch'],
  ['In Prep to List', 'Prep'], ['🌴🌳 Coming Soon', 'Prep'], ['TJ New Dev', 'Prep'],
  ['Active', 'Live'],
  ['Accepted Offer/Attorney Review', 'Accepted offer'], ['Accepted Offer', 'Accepted offer'],
  ['Fully Executed/Board Package', 'In contract'], ['In Contract', 'In contract'], ['Financing & Package', 'In contract'],
  ['Pending', 'In contract'], ['🗽 Board Interview', 'In contract'], ['🗽 Board Approved', 'In contract'],
  ['Waiting to Close/Board Approved', 'In contract'],
  ['Post-Closing', 'Sold'], ['Complete', 'Sold'], ['N/A - Sold', 'Sold'],
  ['Listing Removed', 'Off market'], ['TOTM', 'Off market'], ['Graveyard', 'Off market']
];
ROWS.forEach(r => check('stage ' + r[0], M.stageOf(st(r[0])), { stage: r[1] }));
check('rental Complete → Rented', M.stageOf(st('Complete', null, { 'Sale/Rent': 'For Rent' })), { stage: 'Rented' });
check('rental Post-Closing → Rented (fixture spelling)', M.stageOf(st('Post-Closing', null, { 'Sale/Rent': 'Rent' })), { stage: 'Rented' });
check('For Sale or Rent Complete → Sold', M.stageOf(st('Complete', null, { 'Sale/Rent': 'For Sale or Rent' })), { stage: 'Sold' });
check('unknown status', M.stageOf(st('Foo')), { unknown: 'Foo' });
check('D69: TOTM in 🪦 Graveyard', M.stageOf(st('TOTM', '🪦 Graveyard')), { stage: 'Off market' });
check('D69: status wins over section', M.stageOf(st('Active', 'Leads')), { stage: 'Live' });
check('no status, section Active', M.stageOf(st(null, 'Active')), { stage: 'Live' });
check('no status, section In Contract', M.stageOf(st(null, 'In Contract')), { stage: 'In contract' });
check('no status field at all, section 🪦 Graveyard', M.stageOf(task({ section: '🪦 Graveyard' })), { stage: 'Off market' });
check('no status, unknown section', M.stageOf(st(null, 'Odd Section')), { unknown: 'Odd Section' });

/* the NYC fixture: every task maps to a known stage */
const nyc = fx('tasks-1209188026968555.json').data.map(r => allow.keepTask(r, '1209188026968555'));
check('fixture: no unknown stages', nyc.filter(t => M.stageOf(t).unknown).map(t => t.name), []);

/* ---------- isGvcListing (D51) ---------- */
['List Side', 'List (Direct)', 'Direct', 'Both Sides', 'both sides ', 'Landlord'].forEach(v =>
  check('gvc ' + v, M.isGvcListing(task({ fields: { 'Deal Side': v } })), true));
['Buy Side', 'Buy (Direct)', 'Tenant', '', null].forEach(v =>
  check('not gvc ' + v, M.isGvcListing(task({ fields: { 'Deal Side': v } })), false));
check('not gvc: no field', M.isGvcListing(task({})), false);

/* ---------- maybeOurs (decision 5): a Buy Side task to ask about, our own purchase of a lot or house or a client's; never an answer by itself (0091) ---------- */
const buyTask = (name, status) => task({ name, fields: { 'Deal Side': 'Buy Side', 'Listing Status': status } });
const LOT = { id: 'pl-lot', address: '30 Lot Rd', town: 'Rumson', key: 'NJ|30 lot|', dev_project_id: 'd-lot' };
check('maybeOurs: a lot at a development', M.maybeOurs(buyTask('30 Lot Rd, Rumson', 'Active'), { places: [LOT] }), { at: '30 Lot Rd' });
check('maybeOurs: a client\'s buy side of a development\'s unit', M.maybeOurs(buyTask('200 E Boca Raton Rd - D', 'In Contract'),
  { places: [{ id: 'pl-d', address: '200 E Boca Raton Rd', key: 'FL|200 e boca raton|D', dev_project_id: 'd-lr' }] }), null);
check('maybeOurs: a buyer of our listed house', M.maybeOurs(buyTask('30 Lot Rd, Rumson', 'Active'),
  { places: [LOT], deals: [{ place_id: 'pl-lot', side: 'list', stage: 'Live' }] }), null);
check('maybeOurs: a Lead on the lot is no listing yet', M.maybeOurs(buyTask('30 Lot Rd, Rumson', 'Active'),
  { places: [LOT], deals: [{ place_id: 'pl-lot', side: 'list', stage: 'Pitch' }, { place_id: 'pl-lot', side: 'list', stage: 'Sold' }] }), { at: '30 Lot Rd' });
check('maybeOurs: a borough spelling is the same town', M.maybeOurs(buyTask('30 Lot Rd, Rumson Borough', 'Active'), { places: [LOT] }), { at: '30 Lot Rd' });

check('maybeOurs: said by our own street, never by what else is in the task\'s name', M.maybeOurs(buyTask('30 Lot Rd, Rumson (Sample Client)', 'Active'), { places: [LOT] }), { at: '30 Lot Rd' });
check('maybeOurs: beside a TJ New Dev listing, by that listing\'s street', M.maybeOurs(buyTask('30 Lot rd, Rumson', 'Active'), { tasks: [task({ gid: 'tj', name: '30 Lot Rd, Rumson', section: 'TJ New Dev', fields: { 'Deal Side': 'List Side' } })] }), { at: '30 Lot Rd' });
{
  const buy = (status, on, more) => task(Object.assign({ gid: 'b', name: '30 Lot Rd, Rumson (Sample Client)', fields: { 'Deal Side': 'Buy Side', 'Listing Status': status, '🗓️ Closing Date': on || null } }, more));
  const sell = (status, on, more) => task(Object.assign({ gid: 's', name: '30 Lot Rd, Rumson', fields: { 'Deal Side': 'List Side', 'Listing Status': status, '🗓️ Closing Date': on || null } }, more));
  const TJ = { history: [{ type: 'section', from: 'TJ New Dev', to: 'In Contract' }] }, L1 = { at: '30 Lot Rd' }, ask = (t, c) => M.maybeOurs(t, Object.assign({ done: true }, c));
  check('a finished purchase on our lot: asked only when finished ones are', [ask(buy('Complete', '2026-02-02'), { places: [LOT] }), M.maybeOurs(buy('Complete', '2026-02-02'), { places: [LOT] })], [L1, null]);
  check('...our house there is for sale since, so it stays a question', ask(buy('Complete', '2026-02-02'), { places: [LOT], tasks: [sell('Active')], deals: [{ place_id: 'pl-lot', side: 'list', stage: 'Live' }] }), L1);
  check('...we sold it within 60 days: a client\'s. Longer apart, or with a date missing: a question', ['2026-03-30', '2026-04-20', null].map(d => ask(buy('Complete', '2026-02-02'), { places: [LOT], tasks: [sell('Complete', d)] })), [null, L1, L1]);
  check('an open purchase beside our open listing: a client\'s, also once it has left TJ New Dev', [ask(buy('In Contract'), { places: [LOT], tasks: [sell('In Contract')] }), ask(buy('In Contract'), { tasks: [sell('Active', null, TJ)] })], [null, null]);
  check('...beside one that is another house on the lot, another apartment, or doesn\'t say which: a question', [['30 Lot Rd, Rumson (House 2)', '30 Lot Rd, Rumson (House 1)'], ['30 Lot Rd - 2B, Rumson', '30 Lot Rd - 5A, Rumson'], ['30 Lot Rd, Rumson', '30 Lot Rd, Rumson (House 1)']]
    .map(([b, s]) => ask(buy('In Contract', null, { name: b }), { places: [LOT], tasks: [sell('Active', null, { name: s })] })), [L1, L1, L1]);
  check('...one house or apartment written two ways is one home', [['(House 2)', '- House 2'], ['(House 2)', '- 2'], ['- 2', '(House 2)'], ['- House 2', '- 2'], ['(4A)', '- 4A'], ['- #4A', '- Apt 4A'], ['(closing 1/5)', ''], ['(2026)', ''], ['(Sample, 2 of 2)', '']]
    .map(([b, s]) => ask(buy('In Contract', null, { name: '30 Lot Rd ' + b }), { places: [LOT], tasks: [sell('Active', null, { name: '30 Lot Rd ' + s })] })), Array(9).fill(null));
  check('...and two are two', [['(4A)', '(5A)'], ['(PH A)', '(PH B)'], ['(4A), Rumson', '(5A), Rumson'], ['(House 2)', '- House 1'], ['(House 2)', '- 1'], ['- House 2', '- 2B']]
    .map(([b, s]) => ask(buy('In Contract', null, { name: '30 Lot Rd ' + b }), { places: [LOT], tasks: [sell('Active', null, { name: '30 Lot Rd ' + s })] })), Array(6).fill(L1));
  check('...one in another state\'s list is another home', [['1', '2'], ['1', '1']].map(([b, s]) => ask(buy('In Contract', null, { projectGid: b }), { places: [LOT], tasks: [sell('Active', null, { projectGid: s })] })), [L1, null]);
  check('one of the two is marked closed first: still a client\'s while the two days are near each other', [ask(buy('Complete', '2026-02-02'), { places: [LOT], tasks: [sell('In Contract', '2026-02-02')] }), ask(buy('In Contract', '2026-02-02'), { places: [LOT], tasks: [sell('Complete', '2026-02-03')] }),
    ask(buy('Complete', '2025-02-02'), { places: [LOT], tasks: [sell('In Contract', '2026-02-02')] })], [null, null, L1]);
  check('...beside one that is another house number, or another town: a question', [sell('Active', null, { name: '32 Lot Rd, Rumson' }), sell('Active', null, { name: '30 Lot Rd, Brielle' })].map(s => ask(buy('In Contract'), { places: [LOT], tasks: [s] })), [L1, L1]);
  check('a task that was itself in TJ New Dev: a question that never says its street', [ask(buy('Complete', '2026-02-02', TJ), {}), M.maybeOurs(buy('In Contract', null, TJ), {})], [{ at: null }, { at: null }]);
  check('...so is one beside another buyer\'s task that was', ask(buy('Complete', '2026-02-02'), { tasks: [buy('Complete', '2025-01-01', Object.assign({ gid: 'b2' }, TJ))] }), { at: null, beside: true });
  check('a lot of two houses', ask(buy('In Contract'), { places: [Object.assign({}, LOT, { key: 'NJ|30 lot|HOUSE2' })] }), L1);
  check('a finished lease, or any other side, is never asked about', [ask(buy('Rented'), { places: [LOT] }), ask(sell('Complete', '2026-02-02', TJ), { places: [LOT] })], [null, null]);
}
['Tenant', 'Buy (Direct)', 'List Side', null].forEach(v => check('maybeOurs: never ' + v, M.maybeOurs(task({ name: '30 Lot Rd, Rumson', fields: { 'Deal Side': v, 'Listing Status': 'Active' } }), { places: [LOT] }), null));
check('isClientSide: a buyer\'s and a tenant\'s, and not one of ours or one with nothing in it', ['Buy Side', 'Buy (Direct)', 'Tenant', 'List Side', 'Direct', 'Landlord', '', ' ', null].map(v => M.isClientSide(task({ fields: { 'Deal Side': v } }))), [true, true, true, false, false, false, false, false, false]);

/* ---------- factsOf ---------- */
const stats = M.factsOf(task({ fields: { 'ℹ️ Property Stats': ['🛏️ 3 Bedrooms', '🚿 2 Full Baths', '🧼 1 Half Bath'] } }));
check('stats beds', stats.beds, 3);
check('stats baths', stats.baths, 2);
check('stats halfBaths', stats.halfBaths, 1);
check('Studio → beds 0', M.factsOf(task({ fields: { 'ℹ️ Property Stats': ['Studio'] } })).beds, 0);
check('rooms and levels', (f => [f.rooms, f.levels])(M.factsOf(task({ fields: { 'ℹ️ Property Stats': ['6 Rooms', '↕️ 2 Levels'] } }))), [6, 2]);
check('stats as one string', (f => [f.beds, f.baths])(M.factsOf(task({ fields: { 'ℹ️ Property Stats': '🛏️ 4 Bedrooms, 🚿 3 Full Baths' } }))), [4, 3]);
check('City/Hood Upper East Side → neighborhood',
  M.factsOf(task({ fields: { '📍 City/Hood': 'Upper East Side' } })), { neighborhood: 'Upper East Side' });
check('City/Hood Lincoln Square → neighborhood',
  M.factsOf(task({ fields: { '📍 City/Hood': 'Lincoln Square' } })).neighborhood, 'Lincoln Square');
check('City/Hood Wall → city', M.factsOf(task({ fields: { '📍 City/Hood': 'Wall' } })), { city: 'Wall' });
/* 📍 State → the two-letter State fact (slice3 tune-up 4: 315 Foreman showed State Not set) */
check('State: names become the two-letter code', ['New Jersey', 'New York', 'Florida', 'new jersey ', 'NJ', 'ny', 'Fl'].map(v => M.factsOf(task({ fields: { '📍 State': v } })).state),
  ['NJ', 'NY', 'FL', 'NJ', 'NJ', 'NY', 'FL']);
check('State: an unknown name is left out, not guessed', [M.factsOf(task({ fields: { '📍 State': 'Narnia' } })).state, M.factsOf(task({ fields: { '📍 State': '' } })).state], [undefined, undefined]);
check('City/Hood with a caller list', M.factsOf(task({ fields: { '📍 City/Hood': 'Testville' } }), { areas: ['Testville'] }), { neighborhood: 'Testville' });
const full = M.factsOf(nyc.find(t => t.gid === '9000000000041'));
check('full facts (absent keys omitted)', full, {
  price: 2250000, originalPrice: 2300000, kind: 'sale', beds: 2, baths: 2, sqft: 1200, propertyType: 'Condo', state: 'NY',
  listingUrl: 'https://example.com/l/3-sample'
});
check('price falls back to Original', M.factsOf(task({ fields: { '💵 Original Price': 900000, '💵 Current Price': null } })), { price: 900000, originalPrice: 900000 });
check('0 sq ft, price and lot size count as not filled in (150 E61, 200 E57)',
  M.factsOf(task({ fields: { 'ℹ️ INT SF': 0, '💵 Current Price': 0, '💵 Original Price': 0, 'ℹ️ Acreage': 0 } })), {});
check('0 Current Price falls back to Original', M.factsOf(task({ fields: { '💵 Current Price': 0, '💵 Original Price': 750000 } })), { price: 750000, originalPrice: 750000 });
check('Studio (beds 0) stays', M.factsOf(task({ fields: { 'ℹ️ Property Stats': ['Studio', '1 Bath'] } })).beds, 0);
check('kind rental', M.factsOf(task({ fields: { 'Sale/Rent': 'For Rent' } })).kind, 'rental');
check('kind For Sale or Rent → sale', M.factsOf(task({ fields: { 'Sale/Rent': 'For Sale or Rent' } })).kind, 'sale');
check('kind For Sale or Rent at a monthly rent → rental', M.factsOf(task({ fields: { 'Sale/Rent': 'For Sale or Rent', '💵 Current Price': 17000 } })).kind, 'rental');
check('a name ending (Rental) is a rental', [M.stageOf(st('Complete', null, { 'Sale/Rent': 'For Sale' })).stage, M.stageOf(Object.assign(st('Complete', null, { 'Sale/Rent': 'For Sale' }), { name: '404 PAS - 6A (Rental)' })).stage,
  M.factsOf(task({ name: '404 PAS - 6A (Rental)', fields: { 'Sale/Rent': 'For Sale' } })).kind,
  require('../helper/asana/link.js').saleRentOf(task({ name: '404 PAS - 6A (Rental)', fields: { 'Sale/Rent': 'For Sale' } }))], ['Sold', 'Rented', 'rental', 'rental']);
check('a name ending (Rental) is a rental: a blank Sale/Rent too', [M.factsOf(task({ name: '404 PAS - 6A (Rental)' })).kind,
  require('../helper/asana/link.js').saleRentOf(task({ name: '404 PAS - 6A (Rental)' }))], ['rental', 'rental']);
check('kind For Sale or Rent at a sale price → sale', M.factsOf(task({ fields: { 'Sale/Rent': 'For Sale or Rent', '💵 Current Price': 1750000 } })).kind, 'sale');
check('NJ facts', M.factsOf(task({ fields: { '📍 County': 'Monmouth', '📍 Zip': '07700', '📍 MLS': 'MoreMLS', 'ℹ️ Acreage': 0.5,
  'Listing Copy': 'Light and bright.', 'Google Maps Link': 'https://maps.example/1', '🛜 Google Drive Link': 'https://drive.example/f/1' } })),
  { lotSize: 0.5, zip: '07700', county: 'Monmouth', mlsBoard: 'MoreMLS', description: 'Light and bright.',
    mapsUrl: 'https://maps.example/1', driveLink: 'https://drive.example/f/1' });

/* ---------- datesOf ---------- */
const TODAY = '2026-10-20';
check('planned Listing Date', M.datesOf(task({ fields: { '🗓️ Listing Date': '2027-01-15' } }), [], TODAY).listedOn, { on: '2027-01-15', planned: true });
check('past Listing Date', M.datesOf(task({ fields: { '🗓️ Listing Date': '2026-09-01T00:00:00.000Z' } }), [], TODAY).listedOn, { on: '2026-09-01', planned: false });
const tjHist = [{ type: 'status', at: '2026-06-04T15:00:00.000Z', from: 'TJ New Dev', to: 'Active' },
  { type: 'status', at: '2026-10-12T15:00:00.000Z', from: 'Active', to: 'TOTM' }];
const tjDates = M.datesOf(task({ fields: { '🗓️ Listing Date': null } }), tjHist, TODAY);
check('listedOn from history', tjDates.listedOn.on, '2026-06-04');
check('offMarketOn from history', tjDates.offMarketOn, { on: '2026-10-12', planned: false });
/* offMarketMove (off-market rule, 2026-10-22): the start of the task's latest off-market stretch, Graveyard
   included, and the stage it left; status moves win over section moves */
const hist = (...m) => m.map(x => ({ type: x[0] || 'status', at: x[1], from: x[2], to: x[3] }));
check('offMarketMove: Active, TOTM, then Graveyard the same day: the TOTM move, from Live',
  M.offMarketMove(hist(['status', '2026-06-04T15:00:00.000Z', 'TJ New Dev', 'Active'], ['status', '2026-10-12T15:00:00.000Z', 'Active', 'TOTM'],
    ['section', '2026-10-12T15:00:01.000Z', '🟢  Active', '🪦 Graveyard'], ['status', '2026-10-12T15:00:02.000Z', 'TOTM', 'Graveyard'])), { on: '2026-10-12', before: 'Live' });
check('offMarketMove: straight to Graveyard counts',
  M.offMarketMove(hist(['status', '2026-07-15T15:00:00.000Z', null, 'Active'], ['status', '2026-09-22T15:00:00.000Z', 'Active', 'Graveyard'])), { on: '2026-09-22', before: 'Live' });
check('offMarketMove: a lost Lead says it left Pitch',
  M.offMarketMove(hist(['status', '2026-01-07T15:00:00.000Z', null, 'Lead'], ['status', '2026-08-10T15:00:00.000Z', 'Lead', 'Graveyard'])), { on: '2026-08-10', before: 'Pitch' });
check('offMarketMove: a bulk move from TOTM to Graveyard keeps the TOTM day',
  M.offMarketMove(hist(['status', '2025-02-12T15:00:00.000Z', null, 'Active'], ['status', '2025-05-20T15:00:00.000Z', 'Active', 'TOTM'],
    ['status', '2026-05-25T15:00:00.000Z', 'TOTM', 'Graveyard'])), { on: '2025-05-20', before: 'Live' });
check('offMarketMove: back on the market ends the stretch; the next one counts',
  M.offMarketMove(hist(['status', '2026-01-01T15:00:00.000Z', null, 'Active'], ['status', '2026-02-01T15:00:00.000Z', 'Active', 'TOTM'],
    ['status', '2026-03-01T15:00:00.000Z', 'TOTM', 'In Prep to List'], ['status', '2026-09-01T15:00:00.000Z', 'In Prep to List', 'Listing Removed'])), { on: '2026-09-01', before: 'Prep' });
check('offMarketMove: section moves only when there is no status history',
  M.offMarketMove(hist(['section', '2026-04-01T15:00:00.000Z', '🟡  In Prep to List', '🪦 Graveyard'])), { on: '2026-04-01', before: 'Prep' });
check('offMarketMove: created off market, nothing before it', M.offMarketMove(hist(['status', '2025-02-11T15:00:00.000Z', null, 'Listing Removed'])), { on: '2025-02-11', before: null });
check('offMarketMove: no off-market move', M.offMarketMove(hist(['status', '2026-02-01T15:00:00.000Z', null, 'Active'])), null);
check('offMarketMove: no history', M.offMarketMove([]), null);
check('offMarketOn: a move straight to Graveyard is the off-market date',
  M.datesOf(task({}), hist(['status', '2026-07-15T15:00:00.000Z', null, 'Active'], ['status', '2026-09-22T15:00:00.000Z', 'Active', 'Graveyard']), TODAY).offMarketOn, { on: '2026-09-22', planned: false });
check('history local day (late UTC evening is still the NY day)',
  M.datesOf(task({}), [{ type: 'status', at: '2026-06-05T02:30:00.000Z', from: 'TJ New Dev', to: 'Active' }], TODAY).listedOn.on, '2026-06-04');
/* whose deal a date is, by the day it was typed (datesOf's `old`) */
{
  const S = (at, from, to) => ({ type: 'status', at, from, to }), D = (at, key, to, from) => ({ type: 'date', at, key, from: from || null, to });
  const FELL = [S('2026-07-01T15:00:00.000Z', 'Active', 'Accepted Offer'), D('2026-07-01T15:05:00.000Z', 'acceptedOfferOn', '2026-07-01'), D('2026-07-01T15:06:00.000Z', 'ccOn', '2026-12-15'), S('2026-08-10T15:00:00.000Z', 'Accepted Offer', 'Active')];
  const F = { '🗓️ AO Date': '2026-07-01', '🗓️ CC Date': '2026-12-15' };
  const old = (h, f) => { const d = M.datesOf(task({ fields: f || F }), h, TODAY); return [(d.acceptedOfferOn || {}).old, (d.ccOn || {}).old]; };
  check('a deal that ended: its dates were typed before', old(FELL), [true, true]);
  check('no deal has ended: no mark', old(FELL.slice(0, 3)), [undefined, undefined]);
  check('no line for the date, or the history holds another day: nothing is guessed', [old(FELL.filter(h => h.type !== 'date')), old(FELL, { '🗓️ AO Date': '2026-07-02', '🗓️ CC Date': '2026-12-15' })], [[undefined, undefined], [undefined, true]]);
  check('typed for the new deal', old(FELL.concat(S('2026-10-01T15:00:00.000Z', 'Active', 'Accepted Offer'), D('2026-10-01T15:01:00.000Z', 'acceptedOfferOn', '2026-10-01', '2026-07-01')), { '🗓️ AO Date': '2026-10-01', '🗓️ CC Date': '2026-12-15' }), [false, true]);
  check('cleared, then typed again with the same day: the new deal\'s', old(FELL.concat(D('2026-10-01T15:00:00.000Z', 'ccOn', null, '2026-12-15'), D('2026-10-01T15:01:00.000Z', 'ccOn', '2026-12-15'))), [true, false]);
  check('a day given here with a stage move, the one Asana held already', (d => [d.acceptedOfferOn.old, d.ccOn.old])(M.datesOf(task({ fields: F }), FELL, TODAY, { said: { acceptedOfferOn: { on: '2026-07-01', at: '2026-10-01T15:00:00Z' }, ccOn: { on: '2026-01-01', at: '2026-10-01T15:00:00Z' } } })), [false, true]);
  check('back in the deal within two hours was a wrong move put right; three hours later is a new deal', [M.dealEnded(FELL.concat(S('2026-08-10T16:30:00.000Z', 'Active', 'Accepted Offer'))), M.dealEnded(FELL.concat(S('2026-08-10T18:30:00.000Z', 'Active', 'Accepted Offer')))], [null, '2026-08-10T15:00:00.000Z']);
  { const s = (d, h, a, b) => S('2026-08-' + d + 'T' + h + ':00.000Z', a, b), A = 'Active', O = 'Accepted Offer', C = 'Post-Closing';
    check('into a deal and straight back out was a wrong move: nothing ended, and an earlier end stands', [M.dealEnded([s('10', '15:01', A, O), s('10', '15:03', O, A)]), M.dealEnded([s('10', '15:01', A, C), s('10', '15:03', C, A)]), M.dealEnded([s('01', '15:00', A, O), s('05', '15:00', O, A), s('10', '15:01', A, O), s('10', '15:03', O, A)])], [null, null, '2026-08-05T15:00:00.000Z']);
    check('a real deal, left by mistake and put back, then ended within two hours of that: it has ended', M.dealEnded([s('01', '15:00', A, O), s('05', '15:00', O, A), s('05', '15:30', A, O), s('05', '16:00', O, A)]), '2026-08-05T16:00:00.000Z');
    check('a deal of three hours is a deal', M.dealEnded([s('10', '15:00', A, O), s('10', '18:01', O, A)]), '2026-08-10T18:01:00.000Z'); }
  check('from deal to deal, and sold, nothing has ended; off the market or back to a lead, it has', [['Accepted Offer', 'Fully Executed/Board Package'], ['Fully Executed/Board Package', 'Post-Closing'], ['Fully Executed/Board Package', 'TOTM'], ['Accepted Offer', 'Lead'], ['Post-Closing', 'Active']].map(m => !!M.dealEnded([S('2026-08-10T15:00:00.000Z', m[0], m[1])])), [false, false, true, true, true]);
  check('sections are read only where no status was kept', [M.dealEnded([{ type: 'section', at: '2026-08-10T15:00:00.000Z', from: 'Accepted Offer', to: 'Active' }]), M.dealEnded(FELL.slice(0, 1).concat({ type: 'section', at: '2026-08-10T15:00:00.000Z', from: 'Accepted Offer', to: 'Active' })), M.dealEnded([]), M.dealEnded(null)], ['2026-08-10T15:00:00.000Z', null, null, null]);
}
check('every date key', Object.keys(M.datesOf(nyc.find(t => t.gid === '9000000000068'), [], TODAY)),
  ['acceptedOfferOn', 'contractOn', 'boardPackageOn', 'closedOn']);
check('all keys map', Object.keys(M.datesOf(task({ fields: {
  '🗓️ Pitch': '2026-01-01', '🗓️ Exclusive Date': '2026-01-02', '🗓️ Est. Listing Date': '2026-01-03', '🗓️ Listing Date': '2026-01-04',
  '🗓️ AO Date': '2026-01-05', '🗓️ CS Date': '2026-01-06', '🗓️ BPS Date': '2026-01-07', '🗓️ BI Date': '2026-01-08',
  '🗓️ BA Date': '2026-01-09', '🗓️ CC Date': '2026-01-10', '🗓️ Closing Date': '2026-01-11', '🗓️ Exclusive Expires': '2027-01-12' } }), [], TODAY)),
  ['pitchedOn', 'exclusiveOn', 'estListingOn', 'listedOn', 'acceptedOfferOn', 'contractOn', 'boardPackageOn',
    'boardInterviewOn', 'boardApprovedOn', 'ccOn', 'closedOn', 'exclusiveExpiresOn']);

/* ---------- agentsOf (D53, D71) ---------- */
const INIT = rosterInitials(), ROSTER = roster();
check('initials table loads', INIT.KC, 'katie-cook');
check('JG/KC', M.agentsOf(task({ fields: { '🧑‍💼 Point Person': 'JG/KC' } }), INIT, ROSTER), { ids: ['john-gasdaska', 'katie-cook'], ask: [], others: [] });
check('CB asks', M.agentsOf(task({ fields: { '🧑‍💼 Point Person': 'CB' } }), INIT, ROSTER), { ids: [], ask: ['CB'], others: [] });
check('KC/JG, comma and space', M.agentsOf(task({ fields: { '🧑‍💼 Point Person': 'KC, JG' } }), INIT, ROSTER).ids, ['katie-cook', 'john-gasdaska']);
check('unknown initials ask', M.agentsOf(task({ fields: { '🧑‍💼 Point Person': 'LP' } }), INIT, ROSTER).ask, ['LP']);
check('past member', M.agentsOf(task({ fields: { '🧑‍💼 Point Person': 'JW' } }), INIT, ROSTER).others, [{ initials: 'JW', name: 'Jessica Wolf', past: true }]);
check('assignee when no Point Person', M.agentsOf(task({ assignee: 'James Huber', fields: {} }), INIT, ROSTER).ids, ['james-huber']);
check('assignee not on roster → nothing', M.agentsOf(task({ assignee: 'GVC', fields: {} }), INIT, ROSTER), { ids: [], ask: [], others: [] });
check('duplicates dropped', M.agentsOf(task({ fields: { '🧑‍💼 Point Person': 'TJ/TV' } }), INIT, ROSTER).ids, ['tj-verdiglione']);

/* ---------- pointPersonOf / samePointPerson (stage 5, decision 39) ---------- */
const PP = '🧑‍💼 Point Person';
const ppTask = text => ({ fields: { [PP]: text } });
check('PP: lead first, order kept', M.pointPersonOf(['john-gasdaska', 'katie-cook'], INIT, ROSTER), 'JG/KC');
check('PP: reversed lead', M.pointPersonOf(['katie-cook', 'john-gasdaska'], INIT, ROSTER), 'KC/JG');
check('PP: first key of the table wins (TJ, not TV)', M.pointPersonOf(['tj-verdiglione'], INIT, ROSTER), 'TJ');
check('PP: no initials names the person', M.pointPersonOf(['karen-conlon'], INIT, ROSTER), { error: 'Karen Conlon has no Asana initials yet. Ask Matt to add them.' });
check('PP: unknown id is an error naming it', (r => typeof r.error)(M.pointPersonOf(['nobody-here'], INIT, ROSTER)), 'string');
check('PP: nothing to write is an error', typeof M.pointPersonOf([], INIT, ROSTER).error, 'string');
check('PP: round trip', M.agentsOf(ppTask(M.pointPersonOf(['katie-cook', 'tj-verdiglione', 'john-gasdaska'], INIT, ROSTER)), INIT, ROSTER).ids, ['katie-cook', 'tj-verdiglione', 'john-gasdaska']);
check('PP: a past person is dropped, an ambiguous one kept', M.pointPersonOf(['katie-cook'], INIT, ROSTER, 'JG/JW/CB'), 'KC/CB');
check('PP: an other person is kept', M.pointPersonOf(['katie-cook'], INIT, ROSTER, 'KC/AL'), 'KC/AL');
check('PP: unknown initials are kept', M.pointPersonOf(['john-gasdaska'], INIT, ROSTER, 'JG/XX'), 'JG/XX');
check('PP: only a past person is dropped', M.pointPersonOf(['john-gasdaska'], INIT, ROSTER, 'JG/JW'), 'JG');
check('PP: a made-up table', M.pointPersonOf(['a', 'b'], { AA: 'a', BB: 'b', B2: 'b' }, [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }]), 'AA/BB');
check('PP: every roster person with initials round-trips', ROSTER.filter(p => Object.keys(INIT).some(k => INIT[k] === p.id))
  .every(p => M.agentsOf(ppTask(M.pointPersonOf([p.id], INIT, ROSTER)), INIT, ROSTER).ids[0] === p.id), true);
const same = (t, ids) => M.samePointPerson(t, ids, INIT, ROSTER);
check('same: JG/KC', same('JG/KC', ['john-gasdaska', 'katie-cook']), true);
check('same: tail in another order', same('JG/TJ/KC', ['john-gasdaska', 'tj-verdiglione', 'katie-cook']), true);
check('same: a different lead is not', same('KC/JG', ['john-gasdaska', 'katie-cook']), false);
check('same: a different set is not', same('JG/KC', ['john-gasdaska']), false);
check('same: JW, CB, AL or unknown initials are not', ['JG/JW', 'JG/CB', 'JG/AL', 'JG/XX'].map(t => same(t, ['john-gasdaska'])), [false, false, false, false]);
check('same: empty or missing text is never a match', [same('', ['john-gasdaska']), same(null, ['john-gasdaska']), same(undefined, ['john-gasdaska'])], [false, false, false]);
check('same: an assignee does not stand in for the Point Person', M.samePointPerson(null, ['james-huber'], INIT, ROSTER), false);

/* ---------- "not editable in Asana" (decision 40): none of the 34 building facts moves to or from Asana ---------- */
{
  const JF = require('../assets/js/job-facts.js');
  const BF = JF.BUILDING_FACTS;
  check('the 34 building facts are known, the three pied-a-terre ones by name', [BF.length, ['totalShares', 'buildingTaxBase', 'taxYear'].every(n => BF.indexOf(n) !== -1)], [34, true]);
  // every Asana field name factsOf reads, made into a task so we see which keys come out
  const all = {};
  ['💵 Current Price', '💵 Original Price', 'ℹ️ INT SF', 'ℹ️ Acreage', 'ℹ️ Property Type', '📍 City/Hood', '📍 State', '📍 Zip', '📍 County', '📍 MLS',
    'Listing Copy', 'Google Maps Link', '🛜 Elliman Link', '🛜 Google Drive Link', 'Sale/Rent'].forEach(k => { all[k] = '5'; });
  all['ℹ️ Property Stats'] = ['🛏️ 3 Bedrooms', '🚿 2 Full Baths', '🧼 1 Half Bath', '6 Rooms', '↕️ 2 Levels'];
  const read = Object.keys(M.factsOf(task({ fields: all })));
  check('factsOf reads none of the 34', read.filter(k => BF.indexOf(k) !== -1), []);
  const mig = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'migrations', '0028_sync_source_of_truth.sql'), 'utf8');
  const fn = mig.slice(mig.indexOf('function public.asana_field_of'));
  const body = fn.slice(0, fn.indexOf('$$;', fn.indexOf('$$ ') + 3) + 3);
  const written = [...body.matchAll(/when '([A-Za-z]+)'/g)].map(m => m[1]);
  check('asana_field_of writes some fields', written.length > 0, true);
  check('asana_field_of writes none of the 34', written.filter(k => BF.indexOf(k) !== -1), []);
  check('the 34 hold none of the seven read-only facts', BF.filter(k => JF.READONLY.indexOf(k) !== -1), []);
}

/* ---------- checklistOf ---------- */
const sub = (name, done, extra) => Object.assign({ gid: String(++gidSeq), name, completed: !!done,
  completedAt: done ? done : null, assignee: 'Agent A' }, extra || {});
const blocks = M.checklistOf([
  sub('Create New Folder in Teams Files', '2026-05-01T14:00:00.000Z'),
  sub('Fully Execute & Circulate Listing Agreement'),
  sub('Activate Listing'),
  sub('Add to Results'),
  sub('Send Price Change Email'), sub('Change in Results'),
  sub('Create Deal Sheet'), sub('Update ReSource & SE'), sub('Board Package Submission'),
  sub('Update ReSource & SE'), sub('Send clients Closing Gift/Cutting Board')
]);
check('checklist blocks', blocks.map(b => b.block + ':' + b.steps.length), ['prep:4', 'price change:2', 'contract:3', 'post-closing:2']);
check('checklist step shape', blocks[0].steps.map(s => [s.name, s.done, s.doneOn, s.who, /^\d+$/.test(s.gid)])[0], ['Create New Folder in Teams Files', true, '2026-05-01', 'Agent A', true]);
check('the same name twice stays two steps, each with its own id', [...new Set([blocks[2].steps[1].gid, blocks[3].steps[0].gid])].length, 2);
check('a step that is ticked in Asana only says why, and how many are under it', M.checklistOf([sub('Pics/Video/FP', false, { fixed: 'elsewhere' }), sub('Activate Listing', false, { under: 4, fixed: null })])[0].steps.map(s => [s.fixed, s.under]), [['elsewhere', undefined], [undefined, 4]]);
check('a step with no id has none', 'gid' in M.checklistOf([sub('Order Photos', false, { gid: undefined })])[0].steps[0], false);
check('ambiguous step joins the block before it', blocks[2].steps[1].name, 'Update ReSource & SE');
check('a shared step seen again starts the next block', blocks[3].steps[0].name, 'Update ReSource & SE');
check('empty checklist', M.checklistOf([]), []);
check('a step says whose it is by account: an id, null for nobody, and no key when the read did not say', M.checklistOf([sub('A', false, { assigneeGid: '7' }), sub('B', false, { assigneeGid: null }), sub('C')])[0].steps.map(s => ['whoGid' in s, s.whoGid]), [[true, '7'], [true, null], [false, undefined]]);

/* ---------- devHints (D64, D66, D67) on the synthetic 🚧 project ---------- */
const DEV = '1210736852899934';
const devTasks = fx('tasks-' + DEV + '.json').data.map(r => allow.keepTask(r, DEV));
const BATCH = '2026-05-27T17:00:00.000Z';   // the fixture's batch day (12 ticks + 1 early)
const dt = (name, section, dueOn, completedAt, extra) => task(Object.assign({ name, section, dueOn, projectGid: DEV,
  completed: !!completedAt, completedAt: completedAt || null }, extra || {}));
const agreement = dt('Receive Completed Advisory Agreement (M)', '1 Advisory', '2026-03-13', BATCH);
const ground = dt('Groundbreaking (Construction Phase Begins)', '3 Construction', '2026-06-14', BATCH);
const brand = dt('Branding Guidelines Approved', '2 Asset Gen', '2026-08-01', '2026-08-11T18:00:00.000Z');
const renders = dt('Receive Final Renderings', '2 Asset Gen', '2026-06-01', '2026-08-06T16:00:00.000Z');
const tco = dt('TCO/Substantial Completion', '3 Construction', '2027-05-01', null, { history: [
  { type: 'due', at: '2026-05-27T17:00:00.000Z', from: null, to: '2026-12-25' },
  { type: 'due', at: '2026-07-01T17:00:00.000Z', from: '2026-12-25', to: '2027-01-31' },
  { type: 'due', at: '2026-08-01T17:00:00.000Z', from: '2027-01-31', to: '2027-03-15' },
  { type: 'due', at: '2026-09-01T17:00:00.000Z', from: '2027-03-15', to: '2027-05-01' }
] });
const build = [
  dt('Excavation Complete', '3. Construction', '2026-06-20', '2026-06-25T15:00:00.000Z'),
  dt('Foundation Poured', '3. Construction', '2026-07-10', '2026-07-12T15:00:00.000Z'),
  dt('Interior Framing Complete', '3. Construction', '2026-08-01', '2026-08-03T15:00:00.000Z'),
  dt('Rough-In Complete', '3. Construction', '2026-09-01', '2026-09-20T15:00:00.000Z'),
  dt('Fence Installed', '3. Construction', '2026-03-13', BATCH),          // batch tick: counts in total, not done
  dt('Foundation Complete', '3. Construction', '2026-11-04', null),
  dt('Drywall Complete', '3. Construction', '2026-12-01', null),
  dt('Flooring Complete', '3. Construction', '2027-01-15', null),
  dt('Final Paint Complete', '3. Construction', '2027-02-20', null),
  dt('Framing Video (if applicable)', '3. Construction', '2026-08-01', null)   // video twin: not a build step
];
const project = { gid: DEV, name: '🚧 Example Tower' };
const all = devTasks.concat([agreement, ground, brand, renders, tco]).concat(build);
const H = M.devHints(project, all, { tz: 'America/New_York' }, TODAY);
const hint = key => H.hints.filter(h => h.key === key);
check('batch days found', M.batchDays(all, 'America/New_York'), ['2026-05-27']);
check('family FL', H.family, 'FL');
check('batch tick after due → due date', hint('agreement'), [{ key: 'agreement', date: '2026-03-13', approx: false, rule: 'batch',
  source: 'Asana: 🚧 Example Tower, Receive Completed Advisory Agreement (M)', asanaGid: agreement.gid }]);
// the ground: ticked in a batch before its day, and that day has gone by with the tick still standing: done, about that day (the schedule already says so)
check('groundbreaking ticked early, its day gone by → done, about that day', hint('groundbreaking'), [{ key: 'groundbreaking', date: '2026-06-14', approx: true, rule: 'passed',
  source: 'Asana: 🚧 Example Tower, Groundbreaking (Construction Phase Begins)', asanaGid: ground.gid }]);
check('batch tick before due → flagged early', H.early.map(e => e.gid), ['9000000000348']);
const H0 = M.devHints(project, all, { tz: 'America/New_York' }, '2026-06-10');   // before its day: still to come
check('groundbreaking ticked early, its day still ahead → no hint', H0.hints.filter(h => h.key === 'groundbreaking'), []);
check('the groundbreaking step by its own name, never what is bought for the day', ['Groundbreaking (Construction Phase Begins)', 'Groundbreaking (Construction Phase)', 'Groundbreaking', 'Order Hard Hats/Shovels for Groundbreaking', 'Groundbreaking sign 96x12', 'Invite for the Groundbreaking Event']
  .map(n => [M.milestoneOf(n, 'FL'), M.milestoneOf(n, 'NJ')].join()), ['groundbreaking,groundbreaking', 'groundbreaking,groundbreaking', 'groundbreaking,groundbreaking', ',', ',', ',']);
const hats = dt('Order Hard Hats for Groundbreaking', '2 Asset Gen', '2026-04-28', '2026-03-25T18:00:00.000Z');
check('a thing ordered for the day never stands for the step', M.devHints(project, [hats].concat(all), { tz: 'America/New_York' }, TODAY).hints.filter(h => h.key === 'groundbreaking').map(h => h.asanaGid), [ground.gid]);
check('early flag shape', H0.early.find(e => e.gid === ground.gid), { gid: ground.gid, key: 'groundbreaking', name: ground.name, dueOn: '2026-06-14', tickedOn: '2026-05-27' });
check('live tick 10 days late → tick date', hint('branding').map(h => [h.date, h.approx, h.rule]), [['2026-08-11', false, 'tick']]);
check('live tick 66 days late → due date, approx', hint('renders').map(h => [h.date, h.approx, h.rule]), [['2026-06-01', true, 'late']]);
check('slips', H.slips[tco.gid], { count: 3, days: 127 });
check('no slips for unmoved tasks', H.slips[brand.gid], undefined);
check('next: a task ticked ahead of its date is still open (D64)', H0.next, { key: 'groundbreaking', name: ground.name, dueOn: '2026-06-14' });
check('next without the early tick', M.devHints(project, all.filter(t => t !== ground), { tz: 'America/New_York' }, TODAY).next, { key: 'construction', name: 'Foundation Complete', dueOn: '2026-11-04' });
check('hints in MILESTONES order', H.hints.map(h => h.key), ['agreement', 'renders', 'branding', 'groundbreaking']);
check('MILESTONES', M.MILESTONES, ['agreement', 'landClosed', 'architecturals', 'permits', 'renders', 'finishes', 'floorplans',
  'branding', 'listingAgreement', 'websiteLive', 'groundbreaking', 'launchEvent', 'showingAssets', 'listedUnits',
  'construction', 'tco', 'contractsSales', 'closedOut']);
check('milestone names: launch event, not its planning task',
  [M.milestoneOf('Demo/Launch Event', 'FL'), M.milestoneOf('Plan Demo Launch Event', 'FL'), M.milestoneOf('Demo/Launch Video', 'FL')],
  ['launchEvent', null, null]);
check('milestone names: success event, not its planning task',
  [M.milestoneOf('Host Success Event', 'FL'), M.milestoneOf('Plan Success Event', 'FL')], ['closedOut', null]);

/* NJ build: the house row, the land row and loose tasks (D65) */
const nj = [
  dt('Conclude Attorney Review', '1 Acquisition', '2025-11-04', '2026-05-27T15:00:00.000Z'),
  dt('Close on Property', '1 Acquisition', '2025-12-16', null),
  dt('Construction Permit Received', '2 Planning', '2026-03-30', '2026-04-02T15:00:00.000Z'),
  dt('Certificate of Occupancy', '3 Construction', '2027-01-11', null)
];
const house = task({ name: '30 Lot Rd, Exampleton', fields: { 'Listing Status': 'Active', '🗓️ Exclusive Date': '2026-06-01', '🗓️ CS Date': '2027-01-01' },
  history: [{ type: 'status', at: '2026-06-04T15:00:00.000Z', from: 'TJ New Dev', to: 'Active' }] });
const land = task({ name: '30 Lot Rd, Exampleton', fields: { 'Deal Side': 'Buy Side', '🗓️ CS Date': '2025-11-01', '🗓️ Closing Date': '2025-12-16' } });
const loose = [{ gid: '6001', name: 'New Renderings for 30 Lot Rd', projectGid: 'L1', dueOn: '2026-02-18', completedAt: '2026-03-19T18:00:00.000Z', assignee: 'Agent B' },
  { gid: '6002', name: 'Redo Floorplan 30 Lot Rd', projectGid: 'L1', dueOn: '2026-06-10', completedAt: null, assignee: 'Agent B' }];
const HN = M.devHints({ gid: 'p2', name: '🚧 30 Lot Rd' }, nj, { houses: [house], lands: [land], loose, tz: 'America/New_York' }, TODAY);
check('family NJ', HN.family, 'NJ');
check('NJ hints', HN.hints.map(h => [h.key, h.date, h.rule]), [
  ['landClosed', '2025-12-16', 'land'],
  ['permits', '2026-04-02', 'tick'],
  ['renders', '2026-03-19', 'loose'],
  ['listingAgreement', '2026-06-01', 'house'],
  ['listedUnits', '2026-06-04', 'house']
]);
check('planned house CS date is no hint', HN.hints.some(h => h.key === 'contractsSales'), false);
check('NJ: not a batch day (one tick)', M.batchDays(nj, 'America/New_York'), []);
check('NJ next', HN.next, { key: 'landClosed', name: 'Close on Property', dueOn: '2025-12-16' });

/* ---------- R3: the move table (stage-moves.js) speaks the stage table's own words ---------- */
{
  const SM = require('../assets/js/stage-moves.js');
  check('exports: norm and the stage table (the move table holds no copy of either)', [typeof M.norm, typeof M.STAGES, M.STAGES['graveyard'], M.norm('🪦 Graveyard'), M.norm('In Prep to List'), M.norm('Accepted Offer/Attorney Review')],
    ['function', 'object', 'Off market', 'graveyard', 'in prep to list', 'accepted offer/attorney review']);
  check('stage moves: the nineteen moves: six forward, the three reasons into the Graveyard, one back to In Prep to relist, two ways back, one for a deal that fell through, three for how a pitch ended, one that brings it back, and a new house\'s two', Object.keys(SM.MOVES).sort().map(k => [k, SM.MOVES[k].section]),
    [['back-active', 'active'], ['back-prep', 'in prep to list'], ['closed-done', 'complete'], ['closed-open', 'post-closing'], ['deal-fell-through', 'active'], ['finished', 'complete'], ['go-active', 'active'], ['lost', 'graveyard'], ['offer-in', 'accepted offer/attorney review'], ['paused', 'graveyard'], ['pitch-back', 'leads'], ['pitch-lost', 'graveyard'], ['pitch-mistake', 'graveyard'], ['ready-to-list', 'in prep to list'], ['signed', 'in contract'], ['still-building', 'tj new dev'], ['to-prep', 'in prep to list'], ['withdrawn', 'graveyard'], ['won', 'in prep to list']]);
  check('stage moves: the menu order names every move once', SM.ORDER.slice().sort(), Object.keys(SM.MOVES).sort());
  const FWD = { 'go-active': ['in prep to list'], 'offer-in': ['active'], signed: ['accepted offer/attorney review', 'accepted offer'], 'closed-open': ['in contract', 'fully executed/board package', 'financing & package'], 'closed-done': ['in contract', 'fully executed/board package', 'financing & package'], finished: ['post-closing'] };
  const HOUSE = { 'ready-to-list': ['tj new dev'], 'still-building': ['in prep to list'] };
  for (const [k, m] of Object.entries(SM.MOVES)) {
    check('stage move ' + k + ': no status is written, and the section word is a key of the stage table, written as norm() writes it',
      [Object.prototype.hasOwnProperty.call(m, 'status'), Object.prototype.hasOwnProperty.call(M.STAGES, m.section), M.norm(m.section) === m.section], [false, true, true]);
    check('stage move ' + k + ': the section reads back as the stage it ends in (' + m.to + ')', [M.STAGES[m.section], M.stageOf(st(m.section, m.section)).stage], [m.to, m.to]);
    check('stage move ' + k + ': its group, whether it is loud (Asana emails people) and the section a bring-back must start from',
      [m.group, m.loud, m.fromSection], [{ lost: 'off', withdrawn: 'off', paused: 'off', 'to-prep': 'prep', 'back-active': 'back', 'back-prep': 'back', 'deal-fell-through': 'fell', won: 'pitch', 'pitch-lost': 'pitch', 'pitch-mistake': 'pitch', 'pitch-back': 'back' }[k] || (HOUSE[k] ? 'house' : 'forward'), !!FWD[k] || !!HOUSE[k] || ['back-active', 'back-prep', 'deal-fell-through', 'won', 'pitch-back'].indexOf(k) !== -1, FWD[k] || HOUSE[k] ? FWD[k] || HOUSE[k] : k.indexOf('back-') === 0 || k === 'pitch-back' ? ['graveyard'] : k === 'to-prep' ? ['active'] : m.from[0] === 'Pitch' ? ['leads'] : undefined]);
    check('stage move ' + k + ': every stage it is allowed from is a stored stage the table can produce, and never the one it ends in',
      m.from.filter(s => Object.values(M.STAGES).concat('Rented', k === 'pitch-back' ? 'Archived' : []).indexOf(s) === -1 || (s === m.to && k !== 'finished' && !HOUSE[k])), []);   // (it goes from one Sold section to another)
  }
  {
    const TJ = '\u{1F3D7}\uFE0FTJ New Dev', P = '\u{1F6E0}\uFE0F In Prep to List', h = o => SM.houseMove(Object.assign({ market: 'NJ', side: 'list', stage: 'Prep', dev_project_id: 'd' }, o, { asana: { section: o && 'section' in o ? o.section : TJ, leftNewDevAt: o && o.left } }), o && o.named);
    check('a new house: ready from TJ New Dev, back from In Prep to List; nothing from a blank section, another state, a buyer\'s deal, another stage, a listing of no development (one its development names counts), or a home at In Prep that never came from TJ New Dev',
      [h(), h({ section: P, left: '2027-01-01T05:00:00Z' }), h({ section: '' }), h({ section: null }), h({ market: 'NYC' }), h({ market: 'FL' }), h({ side: 'buy' }), h({ stage: 'Live', section: 'Active' }), h({ dev_project_id: null }), h({ dev_project_id: null, named: true }), h({ section: P })],
      ['ready-to-list', 'still-building', null, null, null, null, null, null, null, 'ready-to-list', null]);
    check('and no listing is offered the two with its other moves', ['Pitch', 'Prep', 'Live', 'Off market', 'Archived'].filter(s => SM.movesFrom(s, TJ).concat(SM.movesFrom(s, P)).some(k => HOUSE[k])), []);
  }
  check('stage moves: a name with an emoji in front matches once normed (made-up emoji but for the Graveyard one)',
    ['🪦 Graveyard', '✅ Active', 'TOTM', 'Listing Removed', '📝 In Prep to List'].map(M.norm), ['graveyard', 'active', 'totm', 'listing removed', 'in prep to list']);
  check('stage moves: from each stage the way forward first, then the ways off; from Off market the two ways back; from a deal stage falling through; from Pitch the three ways it ends; from Archived a pitch\'s way back; nothing elsewhere',
    [SM.movesFrom('Prep'), SM.movesFrom('Live'), SM.movesFrom('Off market'), SM.movesFrom('Accepted offer'), SM.movesFrom('In contract'), SM.movesFrom('Pitch'), SM.movesFrom('Sold'), SM.movesFrom('Rented'), SM.movesFrom('Archived'), SM.movesFrom(null)],
    [['go-active', 'lost', 'withdrawn', 'paused'], ['offer-in', 'lost', 'withdrawn', 'paused', 'to-prep'], ['back-active', 'back-prep'], ['signed', 'deal-fell-through'], ['closed-done', 'closed-open', 'deal-fell-through'], ['won', 'pitch-lost', 'pitch-mistake'], [], [], ['pitch-back'], []]);
  check('stage moves: R3\'s back and fell-through are gone, and a second argument opens nothing', [SM.of('back'), SM.of('fell-through'), SM.allowedFrom('back', 'Off market'), SM.allowedFrom('fell-through', 'In contract', true), SM.allowedFrom('lost', 'In contract', true), SM.movesFrom('In contract', true)],
    [null, null, false, false, false, ['closed-done', 'closed-open', 'deal-fell-through']]);
  check('forward: "everything is done" only while the stored section is Post-Closing, for a sale and a rental', [['Sold', '💰 Post-Closing'], ['Rented', 'Post-Closing'], ['Sold', '✅ Complete'], ['Rented', null], ['In contract', 'Post-Closing']].map(x => SM.movesFrom(x[0], x[1]).indexOf('finished') !== -1), [true, true, false, false, false]);
  check('forward: every section a move starts from is a word for that stage', Object.keys(FWD).map(k => FWD[k].filter(s => SM.of(k).from.indexOf(M.STAGES[s]) === -1)), Object.keys(FWD).map(() => []));
  { const FX = require('../assets/js/asana-fix.js'), D = SM.MOVE_DATES;
    check('forward: the dates are the dates form\'s own fields, and Listing Date', [Object.keys(D).filter(k => k !== 'listedOn' && FX.asanaField(k) !== D[k]), D.listedOn, SM.dateField('signed'), SM.dateField('finished'), SM.dateField('lost'), SM.dateField('nope')], [[], '🗓️ Listing Date', '🗓️ CS Date', null, null, null]); }
  check('forward: a closing ends as Sold or Rented', [SM.endsIn('closed-done'), SM.endsIn('signed'), SM.endsIn('nope')], [['Sold', 'Rented'], ['In contract'], []]);
  { const N = Date.parse('2026-12-31T15:00:00Z'), r = (d, m) => ({ ok: true, detail: d, checked_at: new Date(N - m * 60000).toISOString() });
    check('forward: its own row, fresh, naming the market, and the market\'s own word on+back', [SM.FORWARD_KIND, SM.forwardOn(r('on:NYC,NJ', 1), 'NJ', N), SM.forwardOn(r('on:NYC', 1), 'NJ', N), SM.forwardOn(r('on:NYC', 15), 'NYC', N), SM.forwardOn(r('off', 1), 'NYC', N), SM.forwardOn(null, 'NYC', N), SM.isOn('on', 'signed'), SM.isOn('on+back', 'signed')], ['stage-forward', true, false, false, false, false, false, true]); }
  check('stage moves: the stages where the control may not be drawn, so the quiet line may show', [SM.ASANA_ONLY, SM.ASANA_ONLY.map(s => SM.movesFrom(s).length)], [['Off market', 'Accepted offer', 'In contract'], [2, 2, 3]]);
  check('stage moves: the switch word: no move is the quiet take-off family (on, on+back); a reason takes either; a loud move needs on+back; nothing else opens anything',
    [SM.isOn('on'), SM.isOn('on+back'), SM.isOn('on', 'lost'), SM.isOn('on+back', 'lost'), SM.isOn('on+back', 'back-active'), SM.isOn('on', 'back-active'), SM.isOn('on', 'deal-fell-through'), SM.isOn('on+back', 'deal-fell-through'), SM.isOn('on', 'nonesuch')]
      .concat(['off', 'ON', null, 'on+deals'].map(w => [SM.isOn(w), SM.isOn(w, 'lost'), SM.isOn(w, 'back-prep')]).flat(), [SM.hasDeals, SM.needsDeals, SM.DEAL_STAGES, SM.of('lost') === SM.MOVES.lost, SM.of('toString'), SM.allowedFrom('toString', 'Live')]),
    [true, true, true, true, true, false, false, true, false].concat(Array(12).fill(false), [undefined, undefined, undefined, true, null, false]));

  /* R11b: back to In Prep to relist */
  check('to-prep: from Active only, no word of the market\'s switch opens it by itself, and it is not loud', [SM.of('to-prep').from, SM.of('to-prep').loud, SM.isOn('on', 'to-prep'), SM.isOn('on+back', 'to-prep'), SM.isOn('on:NYC', 'to-prep')], [['Live'], false, false, false, false]);
  { const N = Date.parse('2026-12-22T15:00:00Z'), r = (detail, mins, o) => Object.assign({ kind: SM.PREP_KIND, ok: true, detail, checked_at: new Date(N - (mins || 0) * 60000).toISOString() }, o || {});
    check('to-prep: its own row, fresh, naming the market', [SM.PREP_KIND, SM.prepOn(r('on:NYC'), 'NYC', N), SM.prepOn(r('on:NYC,FL', 14), 'FL', N), SM.prepOn(r('on:NYC'), 'NJ', N), SM.prepOn(r('on:NYC'), null, N)], ['stage-write-prep', true, true, false, false]);
    check('to-prep: stale, off, not ok, damaged, missing or a market nobody knows: not on', [SM.prepOn(r('on:NYC', 15), 'NYC', N), SM.prepOn(r('off'), 'NYC', N), SM.prepOn(r('on'), 'NYC', N), SM.prepOn(r('on+back'), 'NYC', N), SM.prepOn(r('NYC'), 'NYC', N), SM.prepOn(r('on:NYCX'), 'NYC', N),
      SM.prepOn(r('on:NYC', 0, { ok: false }), 'NYC', N), SM.prepOn(r('on:NYC', 0, { checked_at: null }), 'NYC', N), SM.prepOn(r(null), 'NYC', N), SM.prepOn(null, 'NYC', N), SM.prepOn(r('on:CT'), 'CT', N)], Array(11).fill(false)); }

  /* R11: each market has its own switch, and some homes are never moved from here */
  check('switch rows: New York keeps the one it has; New Jersey and Florida have their own; nothing else has one',
    ['NYC', 'NJ', 'FL', 'nyc', '', null, undefined, 'CT', 'toString'].map(SM.switchKind), ['stage-write', 'stage-write-nj', 'stage-write-fl', null, null, null, null, null, null]);
  check('the pipeline\'s release has a row of its own', SM.PIPELINE_KIND, 'stage-write-pipeline');
  const row = o => Object.assign({ market: 'NJ', stage: 'Prep', dev_project_id: null, asana: { section: '🟢  Active' } }, o);
  check('still being built: Asana\'s TJ New Dev section, emoji and all, whichever development or stage it is stored at',
    [row({ asana: { section: '🏗️TJ New Dev' } }), row({ asana: { section: '🏗️TJ New Dev' }, dev_project_id: 'd1' }), row({ asana: { section: 'TJ New Dev' }, stage: 'Live' })].map(SM.beingBuilt), [true, true, true]);
  check('still being built: no stored section, at In Prep, in a development; never outside one, nor at another stage, nor with another section',
    [row({ asana: {}, dev_project_id: 'd1' }), row({ asana: null, dev_project_id: 'd1' }), row({ asana: {} }), row({ asana: {}, dev_project_id: 'd1', stage: 'Live' }), row({ asana: { section: '📝 In Prep to List' }, dev_project_id: 'd1' }), row({ dev_project_id: 'd1' })].map(SM.beingBuilt),
    [true, true, false, false, false, false]);
  check('still being built: never in New York, and nothing with no listing', [row({ market: 'NYC', asana: { section: '🏗️TJ New Dev' } }), row({ market: 'NYC', asana: {}, dev_project_id: 'd1' }), null, undefined].map(SM.beingBuilt), [false, false, false, false]);
  const HELD = Object.keys(SM.PIPELINE_HELD)[0];
  check('held: a listing whose task is on the new development pipeline too, by its number, outside New York only',
    [!!HELD, SM.onPipeline(row({ asana_gid: HELD })), SM.onPipeline(row({ asana_gid: HELD, market: 'NYC' })), SM.onPipeline(row({ asana_gid: 'another' })), SM.onPipeline(row({ asana_gid: 'toString' })), SM.onPipeline(row({})), SM.onPipeline(null)], [true, true, false, false, false, false, false]);
}
/* R11: what Asana's own rules do in each market, read 2026-12-21 */
{
  const MK = require('../assets/js/markets.js');
  {   // a page that asks markets.js for something it doesn't hand out stops there, with nothing said
    const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.name === 'node_modules' ? [] : e.isDirectory() ? walk(path.join(d, e.name)) : /\.(js|html)$/.test(e.name) ? [path.join(d, e.name)] : []);
    const asked = ['assets', 'workspace', 'tools', 'helper'].flatMap(d => walk(path.join(__dirname, '..', d))).flatMap(x => [...fs.readFileSync(x, 'utf8').matchAll(/\b(?:MK\(\)|GVC_MARKETS)\.(\w+)/g)].map(m => m[1]));
    check('every name the pages ask markets.js for is one it has', [asked.length > 50, [...new Set(asked)].filter(k => !(k in MK))], [true, []]);
    check('who a move to In Prep may email: named in New Jersey, with the task\'s followers; nobody is named where it isn\'t known', ['NJ', 'FL', 'x'].map(MK.prepWho), ['James, Ayuen, Sydney, Eric, Jonathan, Ilin, Matt and anyone following the task', 'people', 'people']);
  }
  check('markets: In Prep to List brings a checklist in New York and New Jersey and not in Florida, the Graveyard emails nobody, and the team is known to be emailed in New York only',
    ['NYC', 'NJ', 'FL', 'CT', null].map(m => ['prepSteps', 'prepEmails', 'quietOff'].map(k => MK.asanaRule(m, k))), [[true, true, true], [true, null, true], [false, false, true], [null, null, null], [null, null, null]]);
  const T = (market, fields, over) => Object.assign({ market, asana: { fields } }, over || {}), X = '🗓️ Exclusive Date', PT = 'ℹ️ Property Type';
  const adds = (r, to) => MK.asanaAdds(r, to || 'Prep');
  check('checklist: into In Prep to List, only while the exclusive date is empty; not told when the field was not read', ['NYC', 'NJ', 'FL', 'CT'].map(m => [adds(T(m, { [X]: null })), adds(T(m, { [X]: '' })), adds(T(m, { [X]: '2026-11-02' })), adds(T(m, {})), adds({ market: m })]),
    [[true, true, false, null, null], [true, true, false, null, null], [false, false, false, false, false], [null, null, null, null, null]]);
  check('checklist: a New Development gets none, whatever the date', ['NYC', 'NJ', 'FL'].map(m => adds(T(m, { [X]: null, [PT]: '🏗️ New Development' }))), [false, false, false]);
  check('checklist: New Jersey\'s is for the list side; New York\'s rule asks no side', [adds(T('NJ', { [X]: null }, { side: 'buy' })), adds(T('NYC', { [X]: null }, { side: 'buy' }))], [false, true]);
  check('checklist: a New Jersey rental (Landlord, not List Side) can\'t be told while the date is empty', [adds(T('NJ', { [X]: null }, { kind: 'rental' })), adds(T('NJ', { [X]: '2026-11-02' }, { kind: 'rental' })), adds(T('NYC', { [X]: null }, { kind: 'rental' }))], [null, false, true]);
  check('checklist: into Active or the Graveyard, none in any market, whatever is known', ['NYC', 'NJ', 'FL'].map(m => [adds(T(m, { [X]: null }), 'Live'), adds(T(m, {}), 'Off market')]), Array(3).fill([false, false]));
  check('markets: the Stages and dates card on a one-house development, and a second checklist said only over open steps', ['NYC', 'NJ', 'FL', null].map(m => [MK.oneHouseStages(m), MK.asanaRule(m, 'openStepsOnly')]), [[false, true], [true, null], [true, null], [false, null]]);
  check('markets: the pages\' stage control asks markets.js, and tests no market by name', /'(NYC|NJ|FL)'/.test(require('fs').readFileSync(require('path').join(__dirname, '../assets/js/job-page/stage-ask.js'), 'utf8')), false);
  check('markets: nobody has watched a move from Active back to In Prep to List, so no market says it is quiet', ['NYC', 'NJ', 'FL', 'CT'].map(m => [(MK.get(m) || { asana: {} }).asana.quietPrep, MK.asanaRule(m, 'quietPrep')]),
    [[null, null], [null, null], [null, null], [undefined, null]]);
  check('markets: only New York\'s listings project has a Point Person field; a job with no known market counts as New York\'s',
    ['NYC', 'NJ', 'FL', 'CT', null].map(m => MK.pointPerson(m)), [true, false, false, true, true]);
  /* R11b: may an Active listing go back to In Prep to List without a new checklist */
  const ready = (market, fields, over) => MK.relistReady(T(market, fields, over));
  check('relisting: date filled, blank (null or empty), not there at all, by market', ['NYC', 'NJ', 'FL', 'CT', null].map(m => [ready(m, { [X]: '2026-11-02' }), ready(m, { [X]: null }), ready(m, { [X]: '' }), ready(m, {})]),
    [['ok', 'blank', 'blank', 'unread'], ['ok', 'blank', 'blank', 'unread'], ['ok', 'ok', 'ok', 'ok'], ['unread', 'unread', 'unread', 'unread'], ['unread', 'unread', 'unread', 'unread']]);
  check('relisting: a New Development with a blank date is blank like any other listing (asanaAdds says it gets no checklist, which nobody has watched)',
    ['NYC', 'NJ', 'FL'].map(m => ready(m, { [X]: null, [PT]: '🏗️ New Development' })), ['blank', 'blank', 'ok']);
  check('relisting: so is a New Jersey rental, and a listing with nothing read from Asana can\'t be told', [ready('NJ', { [X]: null }, { kind: 'rental' }), ready('NJ', { [X]: '2026-11-02' }, { kind: 'rental' }), MK.relistReady({ market: 'NYC' }), MK.relistReady({ market: 'NYC', asana: null }), MK.relistReady(null)],
    ['blank', 'ok', 'unread', 'unread', 'unread']);
  check('markets: a rule nobody named is not known', [MK.asanaRule('NYC', 'nope'), MK.asanaRule('NYC', 'toString')], [null, null]);
}

if (failures.length) {
  console.log(pass + ' passed, ' + failures.length + ' failed\n');
  failures.forEach(f => console.log('  FAIL ' + f));
  process.exit(1);
}
console.log(pass + ' passed');
