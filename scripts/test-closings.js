/* node scripts/test-closings.js: the track record (helper/deals/closings.js, sold-list.py; stage R5, second half).
   No request leaves this test: the database is a fake held in memory. Every address, name and price is made up.
   Each story runs again with its inputs shuffled and must give the same rows. */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), { spawnSync } = require('child_process');
const X = require('../helper/deals/closings.js');
const { DEFAULTS } = require('../helper/config.js');

let pass = 0, fail = 0;
const check = (name, got, want) => { if (JSON.stringify(got) === JSON.stringify(want)) pass++; else { fail++; console.log(name + '\n      expected ' + JSON.stringify(want) + '\n      got      ' + JSON.stringify(got)); } };
const L = DEFAULTS.asana.listings, FULL = '2026-12-20T08:00:00.000Z', TODAY = '2026-12-21';
const ROSTER = [{ id: 'jamie-lister', name: 'Jamie Q. Lister' }, { id: 'robin-seller', name: 'Robin Seller' }, { id: 'lee-agent', name: 'Lee Agent' }], INITIALS = { JL: 'jamie-lister', RS: 'robin-seller' };

/* ---- makers ---- */
let gid = 100;
const line = (address, unit, closed_on, more) => Object.assign({ market: 'NYC', address, unit, town: 'New York', zip: '10001', price: 1000000, closed_on }, more);
const nj = (address, unit, closed_on, town, more) => line(address, unit, closed_on, Object.assign({ market: 'NJ', town, zip: '08000' }, more));
function task(name, on, side, more) {
  const e = Object.assign({ m: 'NYC', status: 'Post-Closing', fields: {} }, more), f = Object.assign({ 'Deal Side': side || 'List Side', 'Listing Status': e.status }, on ? { '🗓️ Closing Date': on } : {}, e.fields);
  delete f.undefined;
  return Object.assign({ gid: String(e.gid || ++gid), kind: 'listing', name, section: e.section || 'Post-Closing', project_gid: L[e.m], property_id: e.property || null, fields: f, history: e.history || [], last_seen: e.seen || FULL, completed_at: e.done || null });
}
const njt = (name, on, side, more) => task(name, on, side, Object.assign({ m: 'NJ' }, more));
const sheet = (id, address, unit, price, on, more) => Object.assign({ id, source: 'nyc-closed', address, unit, side: 'list', sale_price: price, closing_date: on, gone_at: null }, more);
const TOWNS = [nj('900 Filler Rd', null, '2015-01-01', 'Brielle'), nj('901 Filler Rd', null, '2015-06-01', 'Wall Township'), nj('902 Filler Rd', null, '2016-01-01', 'Red Bank')];   // so the towns are known

const inputs = o => Object.assign({ list: [], tasks: [], properties: [], places: [], buildings: [], records: [], people: [], lastFull: FULL, today: TODAY, listings: L, roster: ROSTER, initials: INITIALS }, o);
function shuffled(list, seed) { const a = list.slice(); let s = seed; for (let i = a.length - 1; i > 0; i--) { s = (s * 1103515245 + 12345) % 2147483648; const j = s % (i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; }
const LISTS = ['list', 'tasks', 'properties', 'places', 'buildings', 'records', 'people'];
/* the story's rows (fillers left out), after proving the order of the inputs does not matter */
function story(name, o) {
  const inp = inputs(o), b = X.build(inp);
  const same = [1, 2, 3, 4, 5, 6, 7, 8].every(seed => { const i2 = Object.assign({}, inp); LISTS.forEach((k, n) => { i2[k] = shuffled(inp[k], seed * 31 + n); }); const c = X.build(i2); return JSON.stringify([c.rows, c.held, c.groups, c.gaps]) === JSON.stringify([b.rows, b.held, b.groups, b.gaps]); });
  check(name + ': the same rows whatever the order', same, true);
  const counted = b.rows.reduce((n, r) => n + r.asana_gids.length, 0) + b.held.length + b.counts.notSeen + b.counts.duplicates;
  if (!o.skipCount) check(name + ': every task is in a row, held or counted, once', counted, inp.tasks.length);
  const bad = b.rows.filter(r => !(['NYC', 'NJ', 'FL'].includes(r.market) && ['closed', 'contract'].includes(r.state) && ['sale', 'rental'].includes(r.kind) && [null, 'list', 'buy', 'both'].includes(r.side) && r.address && (r.price === null) === (r.price_from === null) && [null, 'list', 'sheet', 'elliman'].includes(r.price_from) && (r.state === 'closed' || (r.closed_on === null && r.price === null))));
  check(name + ': every row is one the table takes', bad, []);
  b.own = b.rows.filter(r => !/Filler/.test(r.address));
  return b;
}
const brief = b => b.own.map(r => [r.address + (r.unit ? ' #' + r.unit : ''), r.closed_on, r.asana_gids.length]);
const why = b => b.held.map(h => h.why);

/* ---- reading a name ---- */
{
  const ny = { market: 'NYC', streets: new Set(['7 odd one two']), towns: [] }, j = { market: 'NJ', streets: new Set(), towns: ['Brielle', 'Wall Township', 'Red Bank'], cityHood: '' }, f = Object.assign({}, j, { market: 'FL', towns: ['Delray Beach'] });
  const r = (n, c) => { const a = X.readName(n, c); return a.why ? 'held' : [a.street, a.unit, a.town, a.zip].map(v => v || '').join('|'); };
  const good = [['555 W59 - PHC', ny, '555 W59|PHC||'], ['401 E 89 - 12C', ny, '401 E 89|12C||'], ['250 East 99th Street, Apt. 504', ny, '250 East 99th Street|504||'], ['200 Central Park West - 4A', ny, '200 Central Park West|4A||'], ['120 Avenue A - 3', ny, '120 Avenue A|3||'],
    ['12 St Marks Place - 2', ny, '12 St Marks Place|2||'], ['12 Example Street, Penthouse, New York, NY 10001', ny, '12 Example Street|Penthouse||10001'], ['7 Odd One Two - 4A', ny, '7 Odd One Two|4A||'], ['12 Example St - 4A & 4B', ny, '12 Example St|4A & 4B||'], ['12 Example St - 6B/SR14', ny, '12 Example St|6B/SR14||'],
    ['12 Example St - 3rd Floor', ny, '12 Example St|3rd Floor||'], ['12 Example St - TH', ny, '12 Example St|TH||'], ['12 Example St - Garden', ny, '12 Example St|Garden||'], ['12 Example St - 4A (Rental)', ny, '12 Example St|4A||'], ['12 Example St - 4A Rental', ny, '12 Example St|4A||'], ['12 Example St - 1st', ny, '12 Example St|1st||'],
    ['12 Example St, Brielle', j, '12 Example St||Brielle|'], ['12 Example St, Wall', j, '12 Example St||Wall|'], ['12 Example St, Brielle NJ 08730', j, '12 Example St||Brielle|08730'], ['12 Example St, Brielle 08730', j, '12 Example St||Brielle|08730'], ['12 Example St (House 1)', j, '12 Example St|House 1||'], ['1800 Route 35, Wall', j, '1800 Route 35||Wall|'],
    ['2100 Highway 35 - Red Bank', j, '2100 Highway 35||Red Bank|'], ['12 Example Way - 4A', j, '12 Example Way|4A||'], ['12 Example Ave, Delray Beach, FL 33483', f, '12 Example Ave||Delray Beach|33483'], ['4800 South Example Boulevard Unit 1106', f, '4800 South Example Boulevard|1106||'], ['47 Southeast 5th Avenue, Suite 4', f, '47 Southeast 5th Avenue|4||'], ['12 Example St - PH A', j, '12 Example St|PH A||']];
  good.forEach(g => check('name kept: ' + g[0], r(g[0], g[1]), g[2]));
  const bad = [['12 Example St - Sample', j], ['12 Example St, Sample', j], ['12 Example St Sample', ny], ['12 Example St - 4A Sample', ny], ['12 Example St, Unit 4A Duplex', ny], ['12 Example St - 4A - Sample', ny], ['12 Example St – Sample', j], ['12 Example St / Sample', j], ['12 Example St Buyer Sample', j], ['12 Example St - Sample', ny],
    ['12 Example St - Rear', j], ['12 Example St - Front Unit', ny], ['12 Example St - Front Unit', j], ['12 Example St (Upper)', j], ['12 Example St, Brielle - 1st', j], ['12 Example St, Brielle - Rear', j], ['12 Example St, Brielle (Unit 2)', j], ['12 Example Way 4A', ny], ['250 East 99th Street 4A', ny], ['Sample House', j], ['', j],
    ['12 Example St, NJ - Sample', j], ['12 Example St - Unit Sample', ny], ['12 Example St - Unit Sample', j], ['12 Example St - 123-45-6789', ny]];
  bad.forEach(g => check('name held: ' + g[0] + ' (' + g[1].market + ')', r(g[0], g[1]), 'held'));
  check('a town the list lacks is kept when the task\'s own City/Hood says it', r('12 Example St, Sampleton', Object.assign({}, j, { cityHood: 'Sampleton' })), '12 Example St||Sampleton|');
  check('a blank City/Hood never vouches for a word', r('12 Example St, Sample', Object.assign({}, j, { cityHood: null })), 'held');
}

/* ---- the list's own lines ---- */
{
  const raw = (more) => Object.assign({ row: 5, no: '12', street: 'Example Street', unit: '4A', city: 'New York', state: 'NY', zip: '10001', price: 1000000, closed: '2020-01-02' }, more);
  check('a line becomes a market, an address and a price', X.linesOf([raw()]).lines, [{ market: 'NYC', address: '12 Example Street', unit: '4A', town: 'New York', zip: '10001', price: 1000000, closed_on: '2020-01-02', row: 5 }]);
  check('a line is dropped, with its reason and row, for another State, no number, no street, no price, no date or a private number',
    X.linesOf([raw({ state: 'CO', row: 1 }), raw({ no: null, row: 2 }), raw({ street: null, row: 3 }), raw({ price: null, row: 4 }), raw({ closed: null, row: 5 }), raw({ unit: '123-45-6789', row: 6 })]).dropped.map(d => [d.row, d.why]),
    [[1, 'a State other than NY, NJ or FL'], [2, 'no house number'], [3, 'no street'], [4, 'no price'], [5, 'no date'], [6, 'a number shaped like a private one']]);
  check('a line with no unit, town or zip is kept', X.linesOf([raw({ unit: null, city: null, zip: 'abc' })]).lines[0].zip, null);
}

/* ---- sold, then back on the market on the same task (the listings audit, L10) ---- */
{
  const mv = (at, from, to) => ({ type: 'status', at: at + 'T15:00:00Z', from, to }), SOLD = mv('2025-06-10', 'Pending', 'Complete'), BACK = mv('2026-10-01', 'Complete', 'Active'), NAME = '12 Example St - 4A';
  const was = (v, n, at) => ({ property_id: 'p1', field: 'closedOn', old_value: v, new_value: n || null, at: (at || '2026-10-01') + 'T15:00:00Z' });
  const open = (on, more) => task(NAME, on, 'List Side', Object.assign({ status: 'Active', property: 'p1', fields: { '🧑‍💼 Point Person': 'RS' } }, more)), rows = b => b.own.map(r => [r.state, r.closed_on, r.agents.join()]);
  let b = story('relisted, its date still on the task', { tasks: [open('2025-06-09', { history: [SOLD, BACK] })], properties: [{ id: 'p1' }] });
  check('relisted: the old sale stays', rows(b), [['closed', '2025-06-09', 'robin-seller']]);
  b = story('relisted, its date cleared', { tasks: [open(null, { history: [SOLD, BACK] })], properties: [{ id: 'p1' }], changes: [was('2025-06-09'), { property_id: 'p1', field: 'agentIds', old_value: ['jamie-lister'], new_value: ['robin-seller'], at: '2026-10-02T15:00:00Z' }, { property_id: 'p2', field: 'closedOn', old_value: '2026-01-01', new_value: null, at: '2026-02-01T15:00:00Z' }] });
  check('relisted: the logged date, and the agents of that day', rows(b), [['closed', '2025-06-09', 'jamie-lister']]);
  b = story('relisted, no date known', { tasks: [open(null, { history: [SOLD, BACK] })], properties: [{ id: 'p1' }] });
  check('relisted: with no date it is held, never guessed', [rows(b), why(b)], [[], ['sold before on the same task, and no closing date is known']]);
  b = story('relisted and the list has it', { list: [line('12 Example Street', '4A', '2025-06-09')], tasks: [open(null, { history: [SOLD, BACK] })], properties: [{ id: 'p1' }], changes: [was('2025-06-09')] });
  check('relisted: in the sold list already, it counts once', rows(b).map(r => r.slice(0, 2)), [['closed', '2025-06-09']]);
  const back = (changes, more) => { const x = story('relisted: ' + JSON.stringify(changes.map(c => c.field)) + (more && more.name || ''), { tasks: [Object.assign(open(null, { history: [SOLD, BACK] }), more)], properties: [{ id: 'p1', kind: 'sale' }], changes }); return x.own.map(r => [r.kind, r.closed_on, r.agents.join()]); };
  const ch = (field, old_value, new_value, at) => ({ property_id: 'p1', field, old_value, new_value, at: at + 'T15:00:00Z' });
  check('relisted: the agent Asana named then, not the new one', back([was('2025-06-09'), ch('suggestedAgentIds', ['jamie-lister'], ['robin-seller'], '2026-10-03')]), [['sale', '2025-06-09', 'jamie-lister']]);
  check('relisted: a corrected closing date, never the slip', back([was('2026-06-09', '2025-06-09', '2026-06-20'), was('2025-06-09')]), [['sale', '2025-06-09', 'robin-seller']]);
  check('relisted: cleared a few days before it came back', back([was('2025-06-09', null, '2026-09-25')]), [['sale', '2025-06-09', 'robin-seller']]);
  check('relisted as a rental: the sale stays a sale', back([was('2025-06-09')], { name: NAME + ' (Rental)' }), [['sale', '2025-06-09', 'robin-seller']]);
  check('relisted: a day planned for the next deal is never the old sale\'s', back([was('2025-06-09', '2026-09-15', '2026-08-01'), was('2026-09-15')]), [['sale', '2025-06-09', 'robin-seller']]);
  check('relisted: a Point Person changed a month before it came back', back([was('2025-06-09'), ch('suggestedAgentIds', ['jamie-lister'], ['robin-seller'], '2026-09-01')]), [['sale', '2025-06-09', 'jamie-lister']]);
  check('relisted: a Point Person put right the week after the sale is the sale\'s', back([was('2025-06-09'), ch('suggestedAgentIds', ['jamie-lister'], ['robin-seller'], '2025-06-15')]), [['sale', '2025-06-09', 'robin-seller']]);
  b = story('sold, then let within days of coming back', { skipCount: true, tasks: [open('2026-10-08', { status: 'Complete', history: [SOLD, BACK, mv('2026-10-09', 'Pending', 'Complete')] })], properties: [{ id: 'p1' }], changes: [was('2025-06-09', '2026-10-08', '2026-10-09')] });
  check('let or sold again within two weeks: both stay', rows(b).map(r => r[1]).sort(), ['2025-06-09', '2026-10-08']);
  b = story('sold, let within days of coming back, then back again', { skipCount: true, tasks: [open(null, { history: [SOLD, BACK, mv('2026-10-09', 'Pending', 'Complete'), mv('2027-03-01', 'Complete', 'Active')] })], properties: [{ id: 'p1', kind: 'sale' }], changes: [was('2025-06-09', '2026-10-08', '2026-10-09'), was('2026-10-08', null, '2027-03-01'), ch('suggestedAgentIds', ['jamie-lister'], ['robin-seller'], '2026-10-01')] });
  check('each of the two deals stays, with the agent it had', b.own.map(r => [r.closed_on, r.agents.join()]).sort(), [['2025-06-09', 'jamie-lister'], ['2026-10-08', 'robin-seller']]);
  const TWICE = [SOLD, BACK, mv('2026-12-10', 'Pending', 'Complete')];
  b = story('sold twice on one task', { skipCount: true, tasks: [open('2026-12-09', { status: 'Complete', history: TWICE })], properties: [{ id: 'p1' }], changes: [was('2025-06-09', '2026-12-09', '2026-12-10')] });
  check('sold twice: both sales', rows(b).map(r => r[1]).sort(), ['2025-06-09', '2026-12-09']);
  b = story('sold twice, the second with the old date on it', { skipCount: true, tasks: [open('2025-06-09', { status: 'Complete', history: TWICE })], properties: [{ id: 'p1' }] });
  check('sold twice: the old date is never the new sale\'s', [rows(b).map(r => r[1]), why(b)], [['2025-06-09'], ['no closing date, and the home has another deal']]);
  for (const [what, history] of [['marked sold by mistake for a day', [mv('2026-10-01', 'Active', 'Complete'), mv('2026-10-02', 'Complete', 'Active')]], ['sold, then back to In contract', [SOLD, mv('2026-10-01', 'Complete', 'Pending'), mv('2026-10-20', 'Pending', 'Active')]]])
    check(what + ': no sale', rows(story(what, { skipCount: true, tasks: [open('2026-09-30', { history })], properties: [{ id: 'p1' }] })), []);
  b = story('back to Active for a day, then sold again', { tasks: [open('2025-06-09', { status: 'Complete', history: [SOLD, mv('2026-10-01', 'Complete', 'Active'), mv('2026-10-02', 'Active', 'Complete')] })], properties: [{ id: 'p1' }] });
  check('a day back at Active is a slip: one sale', rows(b).map(r => r[1]), ['2025-06-09']);
}

/* ---- the stories ---- */
{
  let b = story('a task joins its line', { list: [line('12 Example Street', '4A', '2025-03-01', { price: 2000000 })], tasks: [task('12 Example St - 4A', '2025-03-10', 'List Side', { fields: { '🧑‍💼 Point Person': 'JL/RS', '💵 Current Price': 9999999 } })] });
  check('...one row: the line\'s date and price, the task\'s side and agents, and Asana\'s price nowhere', b.own.map(r => [r.closed_on, r.price, r.price_from, r.side, r.agents, r.from_list, JSON.stringify(r).includes('9999999')]), [['2025-03-01', 2000000, 'list', 'list', ['jamie-lister', 'robin-seller'], true, false]]);

  b = story('a resale years later', { list: [line('12 Example Street', '4A', '2015-03-01')], tasks: [task('12 Example St - 4A', '2026-10-10', 'Buy Side')] });
  check('...two rows', brief(b), [['12 Example Street #4A', '2015-03-01', 0], ['12 Example St #4A', '2026-10-10', 1]]);

  b = story('before the list ends, on another date', { list: [line('12 Example Street', '4A', '2015-03-01'), line('80 Other Street', '1', '2026-08-28')], tasks: [task('12 Example St - 4A', '2025-10-10')] });
  check('...held: the list has the home', [b.own.length, why(b)], [2, ['the sold list has this home on another date']]);

  b = story('a sale the list should have', { list: [line('80 Other Street', '1', '2026-08-28')], tasks: [task('12 Example St - 4A', '2025-10-10', 'List Side', { gid: 71 })] });
  check('...a row, named as a gap', [b.own.length, b.gaps], [2, ['71']]);

  b = story('two lines within 60 days', { list: [line('12 Example Street', '4A', '2025-03-01', { row: 8 }), line('12 Example Street', '4A', '2025-03-20', { row: 9 })], tasks: [task('12 Example St - 4A', '2025-03-10')] });
  check('...both lines stand, the task is held, and the pair is named by its rows', [b.own.length, why(b), b.closePairs], [2, ['two lines of the sold list fit it'], [[8, 9]]]);

  b = story('our own land purchase, open and closed, beside a TJ New Dev house', { list: TOWNS, tasks: [njt('12 Example St, Brielle', '2026-10-01', 'Buy Side'), njt('12 Example St, Brielle', null, 'Buy Side', { status: 'In contract' }), njt('12 Example St, Brielle (House 1)', null, null, { status: 'Active', section: 'TJ New Dev', fields: { 'Deal Side': 'List Side' } }), njt('40 Sample Rd, Brielle', '2026-10-01', 'Buy Side', { property: 'p1' }), njt('50 Sample Rd', '2026-10-01', 'Buy Side')],
    properties: [{ id: 'p1', side: 'buy' }], places: [{ id: 'pl', key: 'NJ|50 sample|HOUSE2', address: '50 Sample Rd', town: 'Brielle', market: 'NJ', dev_project_id: 'd1' }], skipCount: true });
  const ASKED = 'our own purchase or a client\'s, not said yet';
  check('...all four are held: ours where the workspace has it as ours, and not said yet for the rest', [b.own.length, why(b)], [0, [ASKED, ASKED, 'our own purchase', ASKED]]);
  { const two = ans => story('a Buy Side task beside a TJ New Dev house, ' + (ans.length ? 'answered' : 'not answered'), { list: TOWNS, tasks: [njt('12 Example St, Brielle', '2026-10-01', 'Buy Side', { gid: 81 }), njt('50 Sample Rd, Brielle', '2026-10-02', 'Buy Side', { gid: 82 }), njt('12 Example St, Brielle (House 1)', null, null, { status: 'Active', section: 'TJ New Dev', fields: { 'Deal Side': 'List Side' } })], answers: ans, skipCount: true });
    const a = two([]), c = two([{ task_gid: '81', ours: false }, { task_gid: '82', ours: true }]);
    check('...unanswered, an address of ours holds it; answered (0091), a client\'s is their deal and ours is held', [brief(a), why(a), brief(c), why(c)], [[['50 Sample Rd', '2026-10-02', 1]], [ASKED], [['12 Example St', '2026-10-01', 1]], ['our own purchase']]); }
  { const mark = (what, o) => story('our own purchase on the list, ' + what, Object.assign({ skipCount: true, properties: [] }, o)).own.map(r => [r.address, r.closed_on, r.our_purchase === true]);
    const LOT = [{ id: 'pl', key: 'NJ|50 sample|', address: '50 Sample Rd', town: 'Brielle', market: 'NJ', dev_project_id: 'd1' }], at = '50 Sample Road', yes = [{ task_gid: '82', ours: true }];
    const buy = (on, more) => [njt((more || {}).name || '50 Sample Rd, Brielle', on, 'Buy Side', Object.assign({ gid: 82, done: '2025-06-01T12:00:00Z' }, more))], other = nj('9 Other Road', null, '2025-03-02', 'Brielle');
    check('our own purchase: nobody has answered, nothing is marked', mark('not answered', { places: LOT, list: [nj(at, null, '2025-03-01', 'Brielle'), other], tasks: buy('2025-03-05') }), [[at, '2025-03-01', false], ['9 Other Road', '2025-03-02', false]]);
    check('...a client\'s: nothing is marked', mark('a client\'s', { places: LOT, list: [nj(at, null, '2025-03-01', 'Brielle')], tasks: buy('2025-03-05'), answers: [{ task_gid: '82', ours: false }] }).map(r => r[2]), [false]);
    check('...ours: its row stays and is marked, and no other is', mark('ours', { places: LOT, list: [nj(at, null, '2025-03-01', 'Brielle'), other], tasks: buy('2025-03-05'), answers: yes }), [[at, '2025-03-01', true], ['9 Other Road', '2025-03-02', false]]);
    const moved = (on, more) => Object.assign({ done: null, history: [{ at: on + 'T15:00:00Z', type: 'status', from: 'Fully Executed/Board Package', to: 'Complete' }] }, more);
    check('...with no closing date on the task: the sale beside the day Asana says it moved to Complete, never a later one', mark('no date', { places: LOT, list: [nj(at, null, '2025-03-01', 'Brielle'), nj(at, null, '2026-08-01', 'Brielle')], tasks: buy(null, moved('2025-03-05')), answers: yes }), [[at, '2025-03-01', true], [at, '2026-08-01', false]]);
    check('...with no date and only a sale long after the task was finished: not it', mark('only a later sale', { places: LOT, list: [nj(at, null, '2026-08-01', 'Brielle')], tasks: buy(null), answers: yes }), [[at, '2026-08-01', false]]);
    const went = (on, to) => ({ at: on + 'T15:00:00Z', type: 'status', from: 'Active', to: to || 'Complete' }), sell = (on, more) => njt('50 Sample Rd, Brielle', on, 'List Side', Object.assign({ gid: 90, history: on ? [went(on)] : [] }, more)), two = [nj(at, null, '2025-03-01', 'Brielle'), nj(at, null, '2025-04-15', 'Brielle')], marks = (what, o) => mark(what, Object.assign({ places: LOT, answers: yes }, o)).map(r => r[2]);
    check('...bought and sold on within 60 days: the purchase alone', [marks('sold on soon', { list: two, tasks: buy('2025-03-05') }), marks('sold on soon, with its task', { list: two, tasks: buy('2025-03-05').concat(sell('2025-04-15')) })], [[true, false], [true, false]]);
    check('...two that fit as well as each other: neither', marks('two alike', { list: two, tasks: buy('2025-03-24') }), [false, false]);
    check('...only the house\'s own sale is on the list: not it, with a date or without', [marks('the house alone', { list: two.slice(1), tasks: buy('2025-03-05').concat(sell('2025-04-15')) }), marks('the house alone, no date', { list: two.slice(1), tasks: buy(null).concat(sell('2025-04-15')) })].map(x => x.some(Boolean)), [false, false]);
    check('...with no date and only a sale long before: not it', marks('a client years before', { list: [nj(at, null, '2016-01-01', 'Brielle')], tasks: buy(null) }), [false]);
    check('...when its task is in TJ New Dev, gone or marked [Duplicate]', [{ status: 'TJ New Dev', section: 'TJ New Dev' }, { seen: '2026-01-01T00:00:00Z' }, { name: '50 Sample Rd, Brielle [Duplicate]' }, { name: '[Duplicate] 50 Sample Rd, Brielle' }].map(x => marks('stage ' + JSON.stringify(x), { list: two.slice(0, 1), tasks: buy('2025-03-05', x) })[0]), [true, true, true, true]);
    check('...a seller\'s task named for House 1 is still the house sold on; one that closed the same day leaves it untold', [marks('sold as House 1', { list: two.slice(1), tasks: buy(null).concat(njt('50 Sample Rd, Brielle (House 1)', '2025-04-15', 'List Side', { gid: 90 })) }), marks('both the same day', { list: [nj(at, '1', '2025-03-01', 'Brielle')], tasks: buy('2025-03-01', { name: '50 Sample Rd, Brielle (House 1)' }).concat(njt('50 Sample Rd, Brielle', '2025-03-01', 'List Side', { gid: 90 })) })].map(x => x.some(Boolean)), [false, false]);
    /* a client's sale is never marked: what two fresh readers found */
    { const one = [nj(at, null, '2025-03-01', 'Brielle')], resale = two.slice(1), none = (what, list, tasks, o) => check('...not marked, ' + what, marks(what, Object.assign({ list, tasks }, o)).some(Boolean), false);
      for (const st of [['In contract', 'In contract'], ['Off Market', 'Graveyard'], ['Active', 'Active']]) none('the purchase is at ' + st[0], one, buy('2025-03-05', { status: st[0], section: st[1], done: null }));
      none('its closing day hasn\'t come', one, buy('2027-06-01', { done: null })); none('no day it was finished, only the day it was last changed', one, buy(null, { done: null }));
      none('the purchase has no town', [nj(at, null, '2025-03-01', 'Red Bank')], buy('2025-03-05', { name: '50 Sample Rd' }));
      none('its year was typed wrong', [nj(at, null, '2026-03-05', 'Brielle')], buy('2026-03-05', moved('2025-03-06')));
      none('our sale\'s task has a name that can\'t be read', resale, buy('2025-03-05').concat(njt('50 Sample Rd, Brielle - Example', '2025-04-15', 'List Side', { gid: 90 })));
      none('our sale\'s task has no closing date', resale, buy('2025-03-05').concat(sell(null, { status: 'Complete' })));
      none('our sale\'s task has no side', resale, buy('2025-03-05').concat(njt('50 Sample Rd, Brielle', '2025-04-15', null, { gid: 90 })));
      none('our sale\'s date was typed a year off', resale, buy('2025-03-05').concat(sell('2026-04-15', { history: [went('2025-03-20', 'Accepted Offer/Attorney Review')] })));
      none('the house was sold twice on one task', resale, buy('2025-03-05').concat(sell('2026-10-01', { history: [went('2025-04-16'), went('2026-10-02')] })));
      none('a client\'s task is on the row', one, buy('2025-03-05').concat(njt('50 Sample Rd, Brielle', '2025-03-01', 'Buy Side', { gid: 83 })), { answers: [{ task_gid: '82', ours: true }, { task_gid: '83', ours: false }] });
      none('the purchase is on two tasks that fit two sales', [nj(at, null, '2025-03-01', 'Brielle'), nj(at, null, '2025-07-01', 'Brielle')], buy('2025-03-01').concat(njt('50 Sample Rd, Brielle [Duplicate]', '2025-06-25', 'Buy Side', { gid: 84 })), { answers: [{ task_gid: '82', ours: true }, { task_gid: '84', ours: true }] });
      none('the sale is more than 14 days away', one, buy('2025-03-16')); check('...14 days away is', marks('14 days', { list: one, tasks: buy('2025-03-15') }), [true]);
      none('only the day it was ticked', one, buy(null, { done: '2025-03-02T12:00:00Z' }));
      none('the list gives the sale no town', [nj(at, null, '2025-03-01', '')], buy('2025-03-05'));
      none('it moved to Complete at two different times', [nj(at, null, '2024-06-03', 'Brielle')].concat(one), buy(null, { done: null, history: [went('2024-06-01'), went('2025-03-05')] }));
      none('a neighbour the task was first typed as', [nj('52 Sample Road', null, '2025-03-01', 'Brielle')], buy('2025-03-05', { property: 'p9' }), { changes: [{ property_id: 'p9', field: 'address', old_value: '52 Sample Rd', new_value: '50 Sample Rd', at: FULL }] });
      for (const st of ['Graveyard', 'In contract', 'Accepted offer']) none('it is in TJ New Dev but its status says ' + st, one, buy('2025-03-05', { status: st, section: 'TJ New Dev' }));
      for (const nm of ['50 Sample Rd Brielle', 'SOLD - 50 Sample Rd', '\u{1F3E1} 50 Sample Rd']) none('our sale\'s task is named "' + nm + '"', resale, buy('2025-03-05').concat(njt(nm, '2025-04-15', 'List Side', { gid: 90 })));
      none('our sale\'s task now says For Rent', resale, buy('2025-03-05').concat(sell('2025-04-15', { fields: { 'Deal Side': 'List Side', 'Sale/Rent': 'For Rent' } })));
      none('our sale was moved to Complete late', [nj(at, null, '2025-04-01', 'Brielle')], buy('2025-03-05').concat(sell(null, { status: 'Complete', history: [went('2025-07-01')] })));
      check('...the same purchase on two tasks with one sale: marked once; and the house under contract later changes nothing', [marks('two tasks', { list: one, tasks: buy('2025-03-05').concat(njt('50 Sample Rd, Brielle [Duplicate]', null, 'Buy Side', { gid: 84 })), answers: [{ task_gid: '82', ours: true }, { task_gid: '84', ours: true }] }),
        marks('later under contract', { list: one, tasks: buy('2025-03-05').concat(sell(null, { status: 'In contract', section: 'In Contract', history: [went('2026-05-01', 'Fully Executed/Board Package')] })) })], [[true], [true]]); }
    check('...with no date, two sales before the task was finished: neither', marks('an older sale too', { list: [nj(at, null, '2018-01-01', 'Brielle')].concat(two.slice(0, 1)), tasks: buy(null) }), [false, false]);
    { const c = (on, unit, more, also) => X.build(inputs({ places: LOT, answers: yes, list: TOWNS.concat([nj(at, unit || null, '2025-03-01', 'Brielle')]), tasks: buy(on, more).concat(also || []) })).counts.oursUnsure;
      check('...one that can\'t be told is counted for the log, a marked one isn\'t', [c('2025-03-05'), c('2026-03-05'), c('2025-03-05', '2'), c('2025-03-05', null, { name: '50 Sample Rd, Brielle - Example' }), c('2025-03-05', null, {}, sell('2025-03-01'))], [0, 1, 1, 1, 1]); }
    check('...a sale with our seller\'s task is the house sold on', mark('sold on', { places: LOT, list: [nj(at, null, '2025-03-01', 'Brielle')], tasks: buy('2025-03-05').concat(njt('50 Sample Rd, Brielle', '2025-03-01', 'List Side')), answers: yes }).map(r => r[2]), [false]); }

  b = story('a TJ New Dev house that moved on, and a tenant beside it', { list: TOWNS, tasks: [njt('12 Example St, Brielle', '2026-10-01', 'Buy Side'), njt('12 Example St, Brielle', '2026-11-20', 'Tenant'), njt('12 Example St, Brielle (House 2)', null, 'List Side', { status: 'Active', history: [{ at: FULL, type: 'section', from: 'TJ New Dev', to: 'Active' }] })], skipCount: true });
  check('...the purchase is held, the lease is a deal', [brief(b), why(b)], [[['12 Example St', '2026-11-20', 1]], [ASKED]]);
  const SOLD = (on, more) => njt('12 Example St, Brielle', on, 'List Side', Object.assign({ status: 'Complete', history: [{ at: FULL, type: 'section', from: 'TJ New Dev', to: 'Active' }] }, more));
  b = story('a buyer of the finished house we sold', { list: TOWNS, tasks: [njt('12 Example St, Brielle', '2026-10-01', 'Buy Side'), SOLD('2026-10-03')], skipCount: true });
  check('...a client\'s: nothing is held', why(b), []);
  b = story('the land, bought a year before we sold the house on it', { list: TOWNS, tasks: [njt('12 Example St, Brielle', '2025-10-01', 'Buy Side'), SOLD('2026-10-03')], skipCount: true });
  check('...not said yet', why(b), [ASKED]);
  b = story('our sale there is a task deleted in Asana', { list: TOWNS, tasks: [njt('12 Example St, Brielle', '2026-10-01', 'Buy Side'), SOLD('2026-10-03', { seen: '2020-01-01T00:00:00Z' })], skipCount: true });
  check('...it vouches for nothing', why(b), [ASKED]);
  b = story('the same street, another number', { list: TOWNS, tasks: [njt('14 Example St, Brielle', '2026-10-01', 'Buy Side'), njt('12 Example St, Brielle', null, 'List Side', { status: 'Active', section: 'TJ New Dev' })], skipCount: true });
  check('...is nobody\'s land: a client\'s deal', [brief(b), why(b)], [[['14 Example St', '2026-10-01', 1]], []]);
  b = story('a finished purchase whose own task was once in TJ New Dev', { list: TOWNS, tasks: [njt('12 Example St, Brielle', '2026-10-01', 'Buy Side', { gid: 91, history: [{ at: FULL, type: 'section', from: 'TJ New Dev', to: 'In Contract' }] })], skipCount: true });
  check('...is not called ours', why(b), [ASKED]);

  b = story('Elm Street and Elm Avenue in two towns, years apart', { list: TOWNS, tasks: [njt('12 Elm St, Brielle', '2024-10-01', 'Buy Side'), njt('12 Elm Ave, Red Bank', '2026-10-01', 'Buy Side')] });
  check('...two deals', b.own.length, 2);

  b = story('House 1 and House 2', { list: TOWNS, tasks: [njt('12 Example St, Brielle (House 1)', '2026-10-01'), njt('12 Example St, Brielle (House 2)', '2026-10-05')] });
  check('...two deals', brief(b), [['12 Example St #House 1', '2026-10-01', 1], ['12 Example St #House 2', '2026-10-05', 1]]);

  b = story('a direct deal\'s two tasks', { list: TOWNS, tasks: [njt('12 Example St, Brielle', '2026-10-05', 'List Side', { gid: 501, fields: { '🧑‍💼 Point Person': 'JL' } }), njt('12 Example St, Brielle', '2026-10-01', 'Buy Side', { gid: 502, fields: { '🧑‍💼 Point Person': 'RS' } })] });
  check('...one row: both sides, both agents, the earliest date', [b.own.map(r => [r.closed_on, r.side, r.agents, r.asana_gids]), b.groups], [[['2026-10-01', 'both', ['jamie-lister', 'robin-seller'], ['501', '502']]], [['501', '502']]]);

  const past = { list: TOWNS, tasks: [njt('12 Example St, Brielle', '2026-10-01', 'Buy Side')] };
  check('a renamed task: the next run is simply right', [brief(story('before', past)), brief(story('after', { list: TOWNS, tasks: [njt('14 Example St, Brielle', '2026-10-01', 'Buy Side')] }))], [[['12 Example St', '2026-10-01', 1]], [['14 Example St', '2026-10-01', 1]]]);
  check('a corrected date too', brief(story('corrected', { list: TOWNS, tasks: [njt('12 Example St, Brielle', '2026-10-12', 'Buy Side')] })), [['12 Example St', '2026-10-12', 1]]);

  b = story('under contract for a buyer at a home the team once sold', { list: [line('12 Example Street', '4A', '2015-03-01')], tasks: [task('12 Example St - 4A', null, 'Buy Side', { status: 'In contract', fields: { '🗓️ Closing Date': '2027-01-10' } })] });
  check('...a closed row and a contract row, with no date and no price on the second', b.own.map(r => [r.state, r.closed_on, r.price, r.price_from]), [['closed', '2015-03-01', 1000000, 'list'], ['contract', null, null, null]]);
  check('a contract that falls through leaves; a seller\'s contract never shows', story('fell through', { tasks: [task('12 Example St - 4A', null, 'Buy Side', { status: 'Graveyard' }), task('14 Example St - 4A', null, 'List Side', { status: 'In contract' })], skipCount: true }).own.length, 0);
  b = story('a contract ticked complete, and two tasks for one home', { tasks: [task('12 Example St - 4A', null, 'Buy Side', { status: 'In contract', done: FULL }), task('14 Example St - 4A', null, 'Buy Side', { status: 'In contract' }), task('14 E Example St - 4A', null, 'Buy Side', { status: 'Accepted offer' }), task('14 Example Street, Apt. 4A', null, 'Tenant', { status: 'Accepted offer' })] });
  check('...the first is held, and a buyer\'s and a tenant\'s at one home are two deals', [b.own.map(r => [r.address, r.kind, r.asana_gids.length]), why(b)], [[['14 E Example St', 'sale', 1], ['14 Example Street', 'rental', 1], ['14 Example St', 'sale', 1]], ['under contract but ticked complete']]);

  /* ---- a buyer's or a tenant's deal under way: its stage, its days and whose it is (0083) ---- */
  const PP = '🧑‍💼 Point Person', AO = '🗓️ AO Date', CS = '🗓️ CS Date', CL = '🗓️ Closing Date', HOOD = '📍 City/Hood';
  const way = (name, more, fields) => Object.assign(task(name, null, (more && more.side) || 'Buy Side', Object.assign({ status: 'In contract' }, more, { fields })), { modified_at: (more && more.at) || '2026-12-01T00:00:00Z' });
  const ours = x => x.own.map(r => [r.address, r.kind, r.stage, r.offer_on, r.signed_on, r.closing_on, r.agents]);
  b = story('under way', { tasks: [way('12 Example St - 4A', {}, { [AO]: '2026-11-01', [CS]: '2026-12-02', [CL]: '2027-01-15', [PP]: 'JL/RS' }), way('14 Example St - 4A', { side: 'Tenant', status: 'Accepted offer' }, { [CS]: '2027-02-30', [CL]: 'soon' })] });
  check('...stage, days and agents are its own, and a day the calendar lacks is none', ours(b), [['12 Example St', 'sale', 'In contract', '2026-11-01', '2026-12-02', '2027-01-15', ['jamie-lister', 'robin-seller']], ['14 Example St', 'rental', 'Accepted offer', null, null, null, []]]);
  check('...and a closed row has none of it', story('closed', { tasks: [task('12 Example St - 4A', '2026-10-01', 'Buy Side')] }).own.map(r => ['stage', 'offer_on', 'signed_on', 'closing_on'].some(k => k in r)), [false]);
  check('the listing\'s agents are never lent to a buyer\'s deal; a closed one still takes them', story('lent', { properties: [{ id: 'p1', side: 'list', agentIds: ['lee-agent'] }], tasks: [way('12 Example St - 4A', { property: 'p1' }), task('14 Example St - 4A', '2026-10-01', 'Buy Side', { property: 'p1' })] }).own.map(r => [r.state, r.agents]), [['closed', ['lee-agent']], ['contract', []]]);
  const trio = ['JL', 'RS', null], at3 = ['2026-12-01T00:00:00Z', '2026-12-02T00:00:00Z', '2026-12-03T00:00:00Z'];
  for (const [i, j, k] of [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]]) {
    const on = [null, '2027-01-05', '2027-01-09'];
    b = story('three tasks at one home, ' + [i, j, k], { tasks: trio.map((who, n) => way('12 Example St - 4A', { at: at3[[i, j, k][n]] }, Object.assign({ [PP]: who || undefined }, on[[j, k, i][n]] && { [CL]: on[[j, k, i][n]] }))) });
    check('...one agent\'s, another\'s and nobody\'s stay three', [b.own.map(r => r.agents.join()).sort(), b.held.length], [['', 'jamie-lister', 'robin-seller'], 0]);
  }
  b = story('two tasks for one deal', { tasks: [way('12 Example St - 4A', { gid: 7001, at: at3[2] }, { [PP]: 'JL', [CL]: '2027-01-20' }), way('12 Example Street, Apt 4A', { gid: 7002, status: 'Accepted offer', at: at3[0] }, { [PP]: 'JL', [CL]: '2027-01-10' })] });
  check('...are one, and the one changed last speaks', b.own.map(r => [r.stage, r.closing_on, r.asana_gids]), [['In contract', '2027-01-20', ['7001', '7002']]]);
  const flip = (a, c) => story('flip', { tasks: [way('12 Example Street - 4A', { gid: 7003, at: a }), way('12 Example St, Apt 4a', { gid: 7004, status: 'Accepted offer', at: c })] }).own.map(r => [r.address, r.unit, r.stage, r.asana_gids[0]]);
  check('the other task changed last: its stage, and the same address and unit, which a choice is held to', [flip(at3[2], at3[0]), flip(at3[0], at3[2])], [[['12 Example Street', '4A', 'In contract', '7003']], [['12 Example Street', '4A', 'Accepted offer', '7004']]]);
  check('nobody joins nobody; initials we don\'t know join neither', story('unknown', { tasks: [way('12 Example St - 4A'), way('12 Example St - 4A'), way('12 Example St - 4A', {}, { [PP]: 'ZZ' }), way('12 Example St - 4A', {}, { [PP]: 'zz' }), way('12 Example St - 4A', {}, { [PP]: 'QQ' })] }).own.map(r => r.asana_gids.length).sort(), [1, 2, 2]);
  b = story('a name where it should not be', { list: TOWNS, tasks: [way('12 Example St, Brielle', { m: 'NJ' }, { [HOOD]: 'Brielle' }), way('14 Example St', { m: 'NJ' }, { [HOOD]: 'Pat Planted' }), way('16 Example St, Planted', { m: 'NJ' }, { [HOOD]: 'Planted' }), way('18 Example St - Pat Planted', { m: 'NJ' }), way('20 Example St (Planted)', { m: 'NJ' }), way('22 Example St, Brielle', { m: 'NJ' }, { Notes: 'Pat Planted', Buyer: 'Pat Planted' })] });
  check('...a town only when the sold list has it, and the name is in no row', [b.own.map(r => [r.address, r.town]), /planted/i.test(JSON.stringify(b.rows))], [[['12 Example St', 'Brielle'], ['14 Example St', null], ['16 Example St', null], ['22 Example St', 'Brielle']], false]);

  check('a task deleted in Asana is counted, not shown', (x => [x.own.length, x.counts.notSeen])(story('deleted', { tasks: [task('12 Example St - 4A', '2026-10-01', 'Buy Side', { seen: '2026-12-10T08:00:00.000Z' })] })), [0, 1]);
  check('a task seen by the last full read at another time zone\'s spelling of the same moment counts', story('seen', { tasks: [task('12 Example St - 4A', '2026-10-01', 'Buy Side', { seen: '2026-12-20T08:00:00+00:00' })] }).own.length, 1);
  b = story('a town the sold list has never had', { list: TOWNS, tasks: [njt('12 Example St', '2026-10-01', 'List Side', { fields: { '📍 City/Hood': 'Sampleton' } }), njt('14 Example St', '2026-10-01', 'List Side', { fields: { '📍 City/Hood': '12 / 4' } })] });
  check('Asana\'s City/Hood is shown as the town when nothing else names one, and only when it is a name', b.own.map(r => r.town), ['Sampleton', null]);
  b = story('an address put right by hand', { fixes: require('../helper/deals/address-fixes.js').make([{ market: 'NYC', was: '12 Exampel Avenue', town: '', address: '12 Example Avenue' }]), list: [line('12 Exampel Avenue', '1A', '2019-01-10')], records: [sheet('d1', '12 Example Avenue', '1A', 1000000, '2019-01-10')], places: [{ id: 'p1', key: require('../assets/js/places.js').placeKey({ address: '12 Exampel Avenue', unit: '1A' }, 'NYC'), address: '12 Exampel Avenue', town: null, market: 'NYC', building_id: 'b1' }] });
  check('...is spelled right, finds its deal sheet, and keeps the place saved under the old spelling', b.own.map(r => [r.address, r.deal_id, r.place_id]), [['12 Example Avenue', 'd1', 'p1']]);
  const fixed = require('../helper/deals/address-fixes.js').make([{ market: 'NJ', was: '12 Exampel St', town: 'Red Bank', address: '12 Example Avenue' }]);
  b = story('a task with no town, beside a line that was put right', { fixes: fixed, list: TOWNS.concat(nj('12 Exampel St', null, '2015-01-10', 'Red Bank')), tasks: [njt('12 Exampel St', '2015-06-20')] });
  check('...is spelled right with it, so it is held and not counted twice', [b.own.map(r => r.address), why(b).length], [['12 Example Avenue'], 1]);
  b = story('a City/Hood that is not the place\'s town', { list: TOWNS, tasks: [njt('12 Example St', '2026-10-01', 'List Side', { fields: { '📍 City/Hood': 'Sampleton' } })], places: [{ id: 'p2', key: require('../assets/js/places.js').placeKey({ address: '12 Example St', unit: '' }, 'NJ'), address: '12 Example St', town: 'Brielle', market: 'NJ', building_id: null }] });
  check('...is shown, and the place is still found', b.own.map(r => [r.town, r.place_id]), [['Sampleton', 'p2']]);
  b = story('a surname after a dash, with no City/Hood', { list: TOWNS, tasks: [njt('12 Example St - Sample', '2026-10-01', 'Buy Side'), njt('12 Example St - 4A Sample', '2026-10-01', 'Buy Side')] });
  check('...both held, the word nowhere', [b.own.length, JSON.stringify([b.rows, b.held]).includes('Sample')], [0, false]);

  b = story('one task with no town, dated first, beside two that have one', { list: TOWNS, tasks: [njt('12 Example St', '2026-10-01', 'Buy Side'), njt('12 Example St, Brielle', '2026-10-05', 'Buy Side'), njt('12 Example St, Red Bank', '2027-01-05', 'Buy Side')], today: '2027-02-01' });
  check('...it joins the only one it fits', b.own.map(r => [r.town, r.asana_gids.length]), [['Brielle', 2], ['Red Bank', 1]]);
  b = story('the same, when it fits both', { list: TOWNS, tasks: [njt('12 Example St', '2026-10-01', 'Buy Side'), njt('12 Example St, Brielle', '2026-10-05', 'Buy Side'), njt('12 Example St, Red Bank', '2026-10-06', 'Buy Side')] });
  check('...it is held, and of the two in one month one waits for a look', [b.own.length, why(b).sort()], [1, ['could be more than one deal', 'much like another deal']]);
  b = story('a no-town task that would stretch a deal past 60 days', { list: TOWNS, tasks: [njt('12 Example St', '2026-08-20', 'Buy Side'), njt('12 Example St, Brielle', '2026-09-20', 'Buy Side'), njt('12 Example St, Brielle', '2026-11-01', 'Buy Side')] });
  check('...does not join it', b.own.filter(r => r.asana_gids.length === 3).length, 0);

  b = story('front and rear, PH A and PH B, 1st and 2nd after a town', { list: TOWNS, tasks: ['12 Example St - Front', '12 Example St - Rear', '14 Example St, Brielle - 1st', '14 Example St, Brielle - 2nd'].map(n => njt(n, '2026-10-01', 'Tenant')).concat(['16 Example St - PH A', '16 Example St - PH B'].map(n => task(n, '2026-10-01', 'Tenant'))) });
  check('...never merged: PH A and PH B are two homes, the others are held', [b.own.length, b.held.length], [2, 4]);
  check('1st and 2nd with no town are two homes', story('floors', { list: TOWNS, tasks: [njt('14 Example St - 1st', '2026-10-01', 'Tenant'), njt('14 Example St - 2nd', '2026-10-01', 'Tenant')] }).own.length, 2);

  b = story('PH against Penthouse, House 1 against 1, 1st against 1', { list: [line('12 Example Street', 'PH', '2025-03-01'), nj('14 Example St', '1', '2025-03-01', 'Brielle'), nj('16 Example St', '1', '2025-03-01', 'Brielle')], tasks: [task('12 Example St, Penthouse', '2025-03-05'), njt('14 Example St, Brielle (House 1)', '2025-03-05'), njt('16 Example St - 1st', '2025-03-05')] });
  check('...each is one home', brief(b).map(r => r[2]), [1, 1, 1]);
  b = story('a home and its storage room', { list: [line('12 Example Street', '6B', '2025-03-01'), line('12 Example Street', '6A', '2025-03-03')], tasks: [task('12 Example St - 6B/SR14', '2025-03-01')] });
  check('...is not counted twice', [b.own.length, why(b)], [2, ['the sold list has one much like it']]);

  const ch = (f, o, n, at) => ({ property_id: 'p1', field: f, old_value: o, new_value: n, at: (at || '2026-12-01') + 'T15:00:00Z' }), P1 = { property: 'p1' };
  const putRight = (name, list, changes, on) => { const x = story(name, { list, tasks: [task(name, on === undefined ? '2025-03-05' : on, 'List Side', P1)], properties: [{ id: 'p1' }], changes, skipCount: on === null }); return [x.own.length, why(x)]; }, WAS = ['the sold list has it at the address it had before'];
  check('a unit put right here, and the sold list has the old one: one sale, held for a look', putRight('12 Example St - 4B', [line('12 Example Street', '4A', '2025-03-01')], [ch('unit', '4A', '4B')]), [1, WAS]);
  check('...a house number the same', putRight('14 Example St - 4A', [line('12 Example Street', '4A', '2025-03-01')], [ch('address', '12 Example St', '14 Example St')]), [1, WAS]);
  check('...put right twice, and the number and the unit together', putRight('14 Example St - 4C', [line('12 Example Street', '4A', '2025-03-01')], [ch('unit', '4A', '4B', '2026-11-01'), ch('address', '12 Example St', '14 Example St', '2026-11-02'), ch('unit', '4B', '4C', '2026-11-03')]), [1, WAS]);
  check('...when the sold list has the right one it joins it', putRight('12 Example St - 4B', [line('12 Example Street', '4B', '2025-03-01')], [ch('unit', '4A', '4B')]), [1, []]);
  check('...a sale there years before is another sale', putRight('12 Example St - 4B', [line('12 Example Street', '4A', '2019-03-01')], [ch('unit', '4A', '4B')]), [2, []]);
  check('...and a home never put right is two homes, as before', putRight('12 Example St - 4B', [line('12 Example Street', '4A', '2025-03-01')], [ch('price', 1, 2)]), [2, []]);

  for (const flip of [false, true]) { const two = [task('12 Example St - 4A', flip ? '2025-03-12' : '2025-03-01'), task('12 Example St - 4B', flip ? '2025-03-01' : '2025-03-10', 'List Side', P1)];
    const x = story('two homes, one typed as the other first, ' + flip, { list: [line('12 Example Street', '4A', flip ? '2025-03-12' : '2025-03-01')], tasks: flip ? two.reverse() : two, properties: [{ id: 'p1' }], changes: [ch('unit', '4A', '4B')] });
    check('...the line is the other home\'s own sale: both are counted, whichever closed first', [x.own.length, why(x)], [2, []]); }

  { const x = story('the other home with no closing date', { skipCount: true, list: [line('12 Example Street', '4A', '2025-03-01')], tasks: [task('12 Example St - 4A', null), task('12 Example St - 4B', '2025-03-10', 'List Side', P1)], properties: [{ id: 'p1' }], changes: [ch('unit', '4A', '4B')] });
    check('...the corrected one is still counted', [x.own.some(r => r.unit === '4B'), why(x).indexOf(WAS[0])], [true, -1]); }

  check('...a corrected one the list has on another date is held like any other', (() => { const x = story('another date', { list: [line('12 Example Street', '4B', '2025-03-01'), line('99 Example Street', '1', '2025-12-01')], tasks: [task('12 Example St - 4B', '2025-09-01', 'List Side', P1)], properties: [{ id: 'p1' }], changes: [ch('unit', '4A', '4B')] }); return why(x); })(), ['the sold list has this home on another date']);
  check('...one sale with two tasks, only one of them put right: one sale, the other held', (() => { const x = story('both sides', { list: [line('12 Example Street', '4A', '2025-03-01')], tasks: [task('12 Example St - 4B', '2025-03-01', 'List Side', P1), task('12 Example St - 4A', '2025-03-01', 'Buy Side')], properties: [{ id: 'p1' }], changes: [ch('unit', '4A', '4B')] }); return [x.own.length, why(x)]; })(), [1, WAS]);

  b = story('one deal spelled two ways after the list ends', { list: TOWNS, tasks: [task('12 Exampel St - 4A', '2026-11-01', 'List Side', { gid: 900 }), task('12 Example St - 4A', '2026-11-03', 'Buy Side', { gid: 901 })] });
  check('...one row, the other held and pointed at it', [b.own.length, b.held], [1, [{ gid: '901', why: 'much like another deal', with: ['900'] }]]);
  b = story('a misspelled street, dated and undated', { list: [line('12 Example Street', '4A', '2025-03-01')], tasks: [task('12 Exmple St - 4A', '2025-03-01'), task('12 Exampl St - 4A', null)] });
  check('...both held', [b.own.length, b.held.length], [1, 2]);
  check('two units of one building in one month are two deals', story('two units', { tasks: [task('12 Example St - 4A', '2026-11-01'), task('12 Example St - 4B', '2026-11-03')] }).own.length, 2);
  check('East 72nd and East 73rd are not alike', story('numbered', { tasks: [task('200 E72 - 4A', '2026-11-01'), task('200 E73', '2026-11-03')] }).own.length, 2);

  /* no closing date */
  b = story('no closing date, a contract date and one row after it', { list: [line('12 Example Street', '4A', '2025-06-01'), line('12 Example Street', '4A', '2010-06-01')], tasks: [task('12 Example St - 4A', null, 'List Side', { fields: { '🗓️ CS Date': '2025-02-01' } })] });
  check('...joins that row', brief(b), [['12 Example Street #4A', '2010-06-01', 0], ['12 Example Street #4A', '2025-06-01', 1]]);
  b = story('no date at all', { list: [line('12 Example Street', '4A', '2025-06-01')], tasks: [task('12 Example St - 4A', null), task('14 Sample St - 4A', null), task('16 Sample St - 4A', null), task('16 Sample St - 4A', null)] });
  check('...held where the home has a deal or a twin, else a row with no date', [b.own.filter(r => !r.closed_on).map(r => r.address), b.held.length], [['14 Sample St'], 3]);
  check('a task marked [Duplicate] is counted, never held or shown', (x => [x.own.length, x.held.length, x.counts.duplicates])(story('duplicate', { tasks: [task('[Duplicate] 12 Example St - 4A', '2026-11-01'), task('12 Example St - 4A', '2026-11-01')] })), [1, 0, 1]);
  check('a closing date still to come is held', why(story('future', { tasks: [task('12 Example St - 4A', '2027-03-01')] })), ['a closing date still to come']);
  check('no Deal Side, or one nobody listed, is held', why(story('sides', { tasks: [task('12 Example St - 4A', '2026-11-01', null, { fields: { 'Deal Side': '' } }), task('14 Example St - 4A', '2026-11-01', 'Referral')] })), Array(2).fill('no Deal Side the record knows'));
  b = story('sales and rentals', { list: [line('12 Example Street', '4A', '2025-06-01')], tasks: [task('12 Example St - 4A', '2025-06-10', 'Tenant'), task('14 Example St - 4A (Rental)', '2026-10-10', 'List Side'), task('16 Example St - 4A', '2026-10-10', 'Landlord')] });
  check('...a lease never joins a sale, and has no price', b.own.map(r => [r.kind, r.side, r.price]), [['sale', null, 1000000], ['rental', 'buy', null], ['rental', 'list', null], ['rental', 'list', null]]);

  /* deal sheets */
  b = story('two sales at one home at one price, with an undated sheet', { list: [line('12 Example Street', '4A', '2010-01-01'), line('12 Example Street', '4A', '2020-01-01')], records: [sheet('s1', '12 Example Street', '4A', 1000000, null)] });
  check('...it attaches to neither', b.own.map(r => r.deal_id), [null, null]);
  b = story('two sales and two sheets', { list: [line('12 Example Street', '4A', '2010-01-01'), line('12 Example Street', '4A', '2020-01-01')], records: [sheet('s1', '12 Example Street', '4A', 1000000, null), sheet('s2', '12 Example St', '4A', 1000000, '2020-01-15', { side: 'buy' })], people: [{ deal_id: 's2', name: 'Jamie Lister & Robin Seller', ours: true }, { deal_id: 's2', name: 'Somebody Gone', ours: true }] });
  check('...the dated one takes its sale, then the other falls to the one left', b.own.map(r => [r.deal_id, r.side, r.agents]), [['s1', 'list', []], ['s2', 'buy', ['jamie-lister', 'robin-seller']]]);
  b = story('a sheet that disagrees, one years off, one gone, one for a contract', { list: [line('12 Example Street', '4A', '2010-01-01'), line('14 Example Street', '4A', '2010-01-01'), line('16 Example Street', '4A', '2010-01-01')], tasks: [task('18 Example St - 4A', null, 'Buy Side', { status: 'In contract' })],
    records: [sheet('s1', '12 Example Street', '4A', 900000, '2010-01-01'), sheet('s2', '14 Example Street', '4A', 1000000, '2014-01-01'), sheet('s3', '16 Example Street', '4A', 1000000, '2010-01-01', { gone_at: FULL }), sheet('s4', '18 Example Street', '4A', 1000000, null)] });
  check('...none attaches', b.own.map(r => r.deal_id), [null, null, null, null]);
  b = story('a sale after a deal that fell through there', { list: [line('12 Example Street', '4A', '2026-10-01')], records: [sheet('s1', '12 Example Street', '4A', 1000000, '2026-10-01', { source: 'nyc-progress', fell_at: FULL })] });
  check('...never takes the dead deal\'s sheet', b.own.map(r => r.deal_id), [null]);
  b = story('a sheet fills what is missing', { tasks: [task('12 Example St - 4A', null, 'Buy Side'), task('14 Example St - 4A', '2026-10-01', 'Buy Side')], records: [sheet('s1', '12 Example Street', '4A', 1500000, '2024-05-01', { contract_date: '2024-01-01' }), sheet('s2', '14 Example Street', '4A', 1600000, '2026-10-20'), sheet('s3', '99 Never Street', '1', 1, '2020-01-01')] });
  check('...a date and a price; a sheet alone makes no row', b.own.map(r => [r.address, r.closed_on, r.price, r.price_from]), [['12 Example St', '2024-05-01', 1500000, 'sheet'], ['14 Example St', '2026-10-01', 1600000, 'sheet']]);
  b = story('a sheet with a closing still to come', { tasks: [task('12 Example St - 4A', null, 'Buy Side')], records: [sheet('s1', '12 Example Street', '4A', 1500000, '2027-03-01', { source: 'nyc-progress' })] });
  check('...lends no date to a closed deal', b.own.map(r => [r.closed_on, r.deal_id]), [[null, 's1']]);
  b = story('a closed file\'s sheet over one in progress', { list: [line('12 Example Street', '4A', '2010-01-01')], records: [sheet('s1', '12 Example Street', '4A', 1000000, '2010-01-01', { source: 'nyc-progress' }), sheet('s2', '12 Example Street', '4A', 1000000, '2010-01-01')] });
  check('...the closed one', b.own[0].deal_id, 's2');

  /* links, Elliman's price, agents */
  const prop = { id: 'p9', side: 'list', closePrice: 1700000, closeDate: '2026-10-10', agentIds: ['lee-agent', 'left-us'] };
  b = story('the listing\'s close price and agents', { tasks: [task('12 Example St - 4A', '2026-10-01', 'List Side', { property: 'p9' }), task('14 Example St - 4A', '2024-10-01', 'List Side', { property: 'p9' }), task('16 Example St - 4A', '2026-10-01', 'Landlord', { property: 'p9' })], properties: [prop],
    places: [{ id: 'pl1', key: 'NYC|12 example|4A', address: '12 Example St', town: null, market: 'NYC', building_id: 'b1', dev_project_id: null }], buildings: [{ id: 'b1', key: 'NYC|12 example', market: 'NYC' }, { id: 'b2', key: 'NYC|14 example', market: 'NYC' }] });
  check('...within 60 days, for a sale only; the place and building found; a person off the roster left out', b.own.map(r => [r.address, r.price, r.price_from, r.agents, r.place_id, r.building_id, r.property_id]).sort(),
    [['12 Example St', 1700000, 'elliman', ['lee-agent'], 'pl1', 'b1', 'p9'], ['14 Example St', null, null, ['lee-agent'], null, 'b2', 'p9'], ['16 Example St', null, null, ['lee-agent'], null, null, 'p9']]);
  b = story('a House place', { list: TOWNS, tasks: [njt('12 Example St, Brielle (House 1)', '2026-10-01', 'List Side')], places: [{ id: 'h1', key: 'NJ|12 example|HOUSE1', address: '12 Example St', town: 'Brielle', market: 'NJ', building_id: null, dev_project_id: 'd' }] });
  check('...is found by its own key', b.own[0].place_id, 'h1');
  check('a row\'s keys are the columns the database takes', Object.keys(b.own[0]).sort(), ['address', 'agents', 'agents_from', 'asana_gids', 'building_id', 'closed_on', 'deal_id', 'from_list', 'kind', 'market', 'place_id', 'price', 'price_from', 'property_id', 'side', 'state', 'town', 'unit', 'zip']);
  check('an empty set builds to nothing', X.build(inputs({})).rows, []);
}

/* ---- the workbook, the import and the daily job ---- */
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-closings-')), py = process.env.PYTHON || 'python', book = path.join(dir, 'made-up.xlsx');
  const make = (tab, heads) => spawnSync(py, ['-c', 'import openpyxl,datetime,sys\nw=openpyxl.Workbook();w.active.title="Not This One";w.active.append(["#","Street","SECRETNOTE"]);s=w.create_sheet(sys.argv[2])\ns.append(["Made up"]);s.append(sys.argv[3].split("|"))\n' +
    's.append([12.0,"Example  Street","4A","New York","NY",10001,1000000,datetime.datetime(2020,1,2)])\ns.append([None]*8)\ns.append(["14A","Sample Rd",3.0,"Brielle","NJ",8730.0,2000000.5,datetime.date(2021,1,2)])\ns.append([16,"Sample Rd",None,"Brielle","CO","08730-1234","TBD","soon"])\nw.save(sys.argv[1])', book, tab, heads], { encoding: 'utf8' });
  const HEADS = '#|Street|Unit|City|State|Zip|Contract Price|Closing Date', made = make('All Sold', HEADS);
  check('openpyxl is here (pip install -r scripts/requirements.txt)', made.status, 0);
  const raw = X.readWorkbook(book, py);
  check('sold-list.py: numbers lose their .0, a zip gets its zero back, an empty row is passed over, a date that is no date is left out', raw, [
    { row: 3, no: '12', street: 'Example Street', unit: '4A', city: 'New York', state: 'NY', zip: '10001', price: 1000000, closed: '2020-01-02' },
    { row: 5, no: '14A', street: 'Sample Rd', unit: '3', city: 'Brielle', state: 'NJ', zip: '08730', price: 2000000.5, closed: '2021-01-02' },
    { row: 6, no: '16', street: 'Sample Rd', unit: null, city: 'Brielle', state: 'CO', zip: '08730-1234', price: null, closed: null }]);
  const refusal = f => { try { X.readWorkbook(f, py); return null; } catch (e) { return [e.plain, e.message]; } };
  make('Sold All', HEADS); check('...another tab is refused', refusal(book), [true, 'the workbook could not be read: its "All Sold" tab or its headings are not the ones expected']);
  make('All Sold', HEADS.replace('Zip', 'Post Code')); check('...so is a changed heading', (refusal(book) || [])[0], true);
  check('...and a file that is not there, in plain words', refusal(path.join(dir, 'none.xlsx')), [true, 'the workbook could not be read']);

  /* one sale typed twice, and zips */
  { const L2 = (row, more) => nj('7 Sample Way', null, '2025-05-01', 'Red Bank', Object.assign({ row }, more));
    let b2 = story('typed twice', { list: TOWNS.concat([L2(527), L2(528), L2(567, { closed_on: '2025-12-19' })]) });
    check('the same sale typed twice counts once, the later sale of the home on its own, and the report names the rows', [b2.own.map(r => r.closed_on), b2.twice, b2.counts.twice, b2.closePairs], [['2025-05-01', '2025-12-19'], [[527, 528]], 1, []]);
    check('...in the hand run, by row number only', X.report(Object.assign(b2, { dropped: [] })).filter(l => /typed twice in the list/.test(l)), ['the same sale typed twice in the list (counted once): rows 527 and 528']);
    b2 = story('one column apart', { list: TOWNS.concat([L2(1), L2(2, { price: 1000001 }), L2(3, { closed_on: '2025-05-02' })]) });
    check('a price or a day apart: both count', [b2.own.length, b2.twice], [3, []]);
    b2 = story('New York, no unit', { list: [line('12 Example Street', null, '2025-05-01', { row: 1 }), line('12 Example Street', null, '2025-05-01', { row: 2 }), line('14 Example Street', '2A', '2025-05-01', { row: 3 }), line('14 Example Street', '2A', '2025-05-01', { row: 4 })] });
    check('in New York two lines with no unit could be two apartments, so both count; with the unit they are one', [b2.own.length, b2.twice], [3, [[3, 4]]]);
    const MAP2 = require('../assets/js/track-map.js'), key = a => MAP2.keyOf(a);
    b2 = story('zips', { list: TOWNS.concat([L2(1)]), points: [{ key: key({ market: 'NJ', address: '7 Sample Way', town: 'Red Bank' }), zip: '08111' }, { key: key({ market: 'NJ', address: '900 Filler Rd', town: 'Brielle' }), zip: null }] });
    check('a placed address has the address service\'s zip; one that was not placed keeps the list\'s', [b2.own[0].zip, b2.rows.find(r => r.address === '900 Filler Rd').zip], ['08111', '08000']); }

  /* New Jersey sales only the MLS has (mls-sales.js), through the whole build */
  { const sold = (street, unit, closePrice) => ({ property_id: null, ignored: false, street, unit, city: 'Brielle', zip: '08730', closePrice });
    const x = X.build(inputs({ list: TOWNS.concat([nj('7 Sample Way', null, '2025-05-01', 'Brielle', { price: 1110000 })]), history: [{ date: '2025-05-02', town: 'Brielle', price: 1110000, agent: 'Robin Seller', side: 'Buyer' }, { date: '2025-09-01', town: 'Brielle', price: 2220000, agent: 'Lee Agent', side: 'Seller' }],
      elliman: [sold('7 Sample Way', null, 1110000), sold('8 Sample Way', null, 2220000)] })), of = a => x.rows.filter(r => r.address === a).map(r => [r.closed_on, r.price_from, r.side, r.agents, r.agents_from, r.from_list]);
    check('a sale only the MLS has is added once and marked; one already there only gains its agent, marked too', [of('8 Sample Way'), of('7 Sample Way'), x.counts.mls, x.counts.sales], [[['2025-09-01', 'elliman', 'list', ['lee-agent'], 'mls', false]], [['2025-05-01', 'list', 'buy', ['robin-seller'], 'mls', true]], 1, 5]);
    check('...and the log line says how many', X.report(Object.assign(x, { dropped: [] })).some(l => /; 1 from the MLS/.test(l)), true); }

  const NOW = Date.parse('2026-12-21T09:46:00Z');   // 04:46 in New York
  const db = over => { const t = Object.assign({ sync_runs: [{ started_at: FULL }], deal_sold_list: [line('12 Example Street', '4A', '2025-03-01')], asana_tasks: [task('12 Example St - 4A', '2025-03-10'), task('77 Private Ln - Sample', '2025-03-10')], properties: [], places: [], buildings: [], deal_records: [], deal_parties: [], changes: [], buy_side_answers: [], de_listings: [{ street: '1 Nowhere Rd', city: 'Nowhere', closePrice: 1 }] }, over), calls = [];
    return { calls, asked: [], select: async function (n, m, c, o) { this.asked.push([n, m, c, o]); if (t[n] instanceof Error) throw t[n]; return t[n]; }, rpc: async (n, a) => { calls.push([n, a]); if (t.refuse) throw Object.assign(new Error('address 12 Example Street is bad'), { status: 400 }); if (t.short) throw Object.assign(new Error('Supabase 400: the set is shorter by more than 20 rows (700 now, 1 given)'), { status: 400 }); return a.rows.length; }, count: async n => (t.had || {})[n] || 0 }; };
  const cfg = { asana: { listings: L } }, home = () => fs.mkdtempSync(path.join(dir, 'h'));
  const go = async (c, more) => { const log = [], h = home(), o = Object.assign({ client: c, cfg, home: h, now: NOW, log: m => log.push(m), roster: ROSTER, initials: INITIALS, lookUp: async () => ({ asked: 0, placed: 1, off: 0, left: 0, failed: null }) }, more); const r = await X.run(o); return { r, log, h: o.home }; };

  let c = db(), a = await go(c);
  check('the daily job replaces the set once, without force', [a.r.ok, a.r.saved, c.calls.length, c.calls[0][0], c.calls[0][1].force, c.calls[0][1].rows.length], [true, 1, 1, 'replace_deal_closings', false, 1]);
  check('its log line is counts', a.log, ['track record 2026-12-21: 1 deals (1 sales, 0 rentals, 0 under contract), 1 held: 1 words left over in the name'.replace('1 words left over in the name', '1 a town that is not known') + '; 0 from the MLS', 'track record map: 0 addresses looked up; 1 on the map, 0 could not be placed']);
  check('...and once a day', [(await go(c, { home: a.h })).r.skipped, c.calls.length], ['Already built today.', 1]);
  check('it asks for the light columns and our own people only', [c.asked.find(x => x[0] === 'deal_parties')[1], /terms|\*/.test(c.asked.map(x => x[2]).join()), c.asked.find(x => x[0] === 'sync_runs')[1]], [{ ours: true }, false, { kind: 'asana', ok: true, 'totals->>full': 'true' }]);
  check('with no home back on its old task and none sold here the change log isn\'t read', c.asked.some(x => x[0] === 'changes'), false);
  { const mv = (at, from, to) => ({ type: 'status', at: at + 'T15:00:00Z', from, to });
    c = db({ asana_tasks: [task('12 Example St - 4A', null, 'List Side', { status: 'Active', property: 'p1', history: [mv('2025-06-10', 'Pending', 'Complete'), mv('2026-10-01', 'Complete', 'Active')] }), task('14 Example St - 1', '2025-03-10', 'List Side', { property: 'p2' })], changes: [{ property_id: 'p1', field: 'closedOn', old_value: '2025-06-09', new_value: null, at: '2026-10-01T15:00:00Z' }] }); a = await go(c);
    check('...and with one, only that home\'s lines are, and an address put right on a sold one', [a.r.ok, c.asked.filter(x => x[0] === 'changes').map(x => x[3].where)], [true, [['property_id=in.(p1)'], ['property_id=in.(p2)', 'field=in.(address,unit)']]]); }
  c = db({ buy_side_answers: new Error('column buy_side_answers.id does not exist') }); a = await go(c);
  check('when the answers about Buy Side tasks can\'t be read nothing is replaced, and the log says why in our words', [a.r.ok, c.calls.length, /what was answered about Buy Side tasks could not be read/.test(a.log[0]), /column/.test(a.log.join())], [false, 0, true, false]);
  c = db({ de_listings: [] }); a = await go(c); check('with no sold New Jersey rows from Elliman nothing is replaced, and the log says why', [a.r.ok, c.calls.length, /New Jersey sales from the MLS could not be read/.test(a.log[0])], [false, 0, true]);
  c = db(); a = await go(c, { now: NOW - 2 * 60000 });
  check('before 4:45 in New York it does nothing, and the day is not used up', [a.r.skipped, c.asked.length, fs.existsSync(path.join(a.h, X.RUN_FILE))], ['Not before 4:45.', 0, false]);
  { const c3 = db(), said3 = []; const x = await go(c3, { lookUp: async o => { said3.push(o.max, o.rows.length, c3.calls.length); throw new Error('12 Example Street'); } });
    check('the map is looked up after the set is saved, 25 at most, and its failure costs only the map and quotes nothing', [said3, x.r.ok, x.r.saved, /Example/.test(x.log.join())], [[25, 1, 1], true, 1, false]); }
  const h = home(); fs.writeFileSync(path.join(h, X.RUN_FILE), '{oops'); c = db(); a = await go(c, { home: h });
  check('a damaged run file counts as built today, and is written afresh', [a.r.ok, c.asked.length, JSON.parse(fs.readFileSync(path.join(h, X.RUN_FILE), 'utf8'))], [false, 0, { day: '2026-12-21' }]);
  check('by hand it runs at any hour, on any day', (await go(db(), { home: h, now: NOW - 3 * 3600000, force: true })).r.ok, true);
  const refused = async over => { const d = db(over), x = await go(d); return [x.r.ok, d.calls.length, x.log[0].replace(/^.*\(/, '(')]; };
  check('it writes nothing with no sold list, no full read, an old full read, or a read past 3,000 rows', [await refused({ deal_sold_list: [] }), await refused({ sync_runs: [] }), await refused({ sync_runs: [{ started_at: '2026-12-17T08:00:00Z' }] }), await refused({ asana_tasks: Array(3001).fill({}) })],
    [[false, 0, '(the sold list has not been imported yet)'], [false, 0, '(Asana has not been read in full yet)'], [false, 0, '(Asana was last read in full more than 3 days ago)'], [false, 0, '(asana_tasks has more than 3000 rows)']]);
  check('a refusal from the database is logged by its number, never its words', [await refused({ refuse: true }), await refused({ places: Object.assign(new Error('12 Example Street'), { status: 500 }) })], [[false, 1, '(the database refused it, HTTP 400)'], [false, 0, '(the database refused it, HTTP 500)']]);

  check('a much shorter set is refused with its two counts', await refused({ short: true }), [false, 1, '(the new set is more than 20 rows shorter: 700 now, 1 given; --force lets it through)']);
  check('a fault in the build is not blamed on the database', await refused({ asana_tasks: [null] }), [false, 0, '(the database could not be reached, or something failed before it was asked)']);
  { const c2 = db(), early = await go(c2, { now: NOW - 3 * 3600000, force: true }); check('a hand run in the small hours leaves the morning run its turn', [early.r.ok, (await go(c2, { home: early.h })).r.saved], [true, 1]); }
  const raws = raw.slice(0, 2), exportsDir = path.join(dir, 'exports'); fs.mkdirSync(exportsDir);
  const imp = (d, more) => X.importList(Object.assign({ client: d, cfg, raw, at: NOW, roster: ROSTER, initials: INITIALS, exportsDir }, more));
  c = db(); let b = await imp(c); const said = X.report(b).join('\n');
  check('the import is a dry run unless told: nothing is written, the stored list is not read', [c.calls.length, c.asked.some(x => x[0] === 'deal_sold_list'), b.applied, b.dropped.length], [0, false, false, 1]);
  check('what it prints holds a row number and a gid, and no address, name or price', [/row 6: a State other than/.test(said), /held/.test(said), /Example|Sample|Private|1000000|2000000/.test(said)], [true, true, false]);
  const err = async p => { try { await p; return null; } catch (e) { return [!!e.plain, /backup/.test(e.message)]; } };
  check('--apply needs a backup from the last hour that holds both new tables', [await err(imp(db(), { apply: true })), await (async () => { const d = path.join(exportsDir, 'supabase-backup-a'); fs.mkdirSync(d); fs.writeFileSync(path.join(d, 'manifest.json'), JSON.stringify({ takenAt: new Date(NOW - 60000).toISOString(), tables: { deal_sold_list: 0, deal_closings: 'not created yet' } })); return err(imp(db(), { apply: true })); })()], [[true, true], [true, true]]);
  fs.writeFileSync(path.join(exportsDir, 'supabase-backup-a', 'manifest.json'), JSON.stringify({ takenAt: new Date(NOW - 60000).toISOString(), tables: { deal_sold_list: 0, deal_closings: 0 } }));
  c = db(); await imp(c, { apply: true });
  check('...then the list goes in first, without its sheet rows, and the set after it', [c.calls.map(x => [x[0], x[1].rows.length, x[1].force]), Object.keys(c.calls[0][1].rows[0])], [[['replace_deal_sold_list', raws.length, false], ['replace_deal_closings', 3, false]], ['market', 'address', 'unit', 'town', 'zip', 'price', 'closed_on']]);
  c = db({ had: { deal_closings: 700 } });
  const short = await imp(c, { apply: true }).then(() => null, e => [!!e.plain, /700 now, 3 given/.test(e.message)]);
  check('...and when either set would be much shorter, neither is written, unless forced', [short, c.calls.length, (await imp(c, { apply: true, shorter: true })).applied, c.calls.length], [[true, true], 0, true, 2]);
  check('an old backup does not do', X.freshBackup(exportsDir, NOW + 2 * 3600000), false);

  fs.rmSync(dir, { recursive: true, force: true });
  console.log(pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('FAIL ' + (e.stack || e)); process.exit(1); });
