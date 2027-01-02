/* The New Jersey sales the team's list leaves out (helper/deals/mls-sales.js), with made-up homes.  node scripts/test-mls-sales.js */
'use strict';
const M = require('../helper/deals/mls-sales.js');
let pass = 0, fail = 0;
const check = (name, got, want) => { if (JSON.stringify(got) === JSON.stringify(want)) pass++; else { fail++; console.log(name + '\n      expected ' + JSON.stringify(want) + '\n      got      ' + JSON.stringify(got)); } };

const key = r => (r.address + '|' + (r.unit || '') + '|' + r.town).toLowerCase();
const sale = (date, town, price, more) => Object.assign({ date, town, county: 'Monmouth', price, agent: 'Jamie Lister', side: 'Seller' }, more);
const home = (street, city, closePrice, more) => Object.assign({ property_id: null, ignored: false, street, unit: null, city, zip: '08000', closePrice }, more);
const deal = (address, town, price, closed_on, more) => Object.assign({ market: 'NJ', state: 'closed', kind: 'sale', address, unit: null, town, price, closed_on, side: null, agents: [] }, more);
const run = (rows, history, elliman) => { const b = M.add({ rows, history, elliman, same: (a, x) => key(a) === key(x), alike: (a, x) => key(a) !== key(x) && !(a.unit && x.unit && a.unit !== x.unit) && a.address.split(' ')[0] === x.address.split(' ')[0] && a.address[3] === x.address[3], idsOf: n => n.map(s => s.toLowerCase().replace(' ', '-')), placeOf: () => 'place-1', ours: r => (/^7 Lot/.test(r.address) ? 'our own purchase' : '') }); return b; };
const brief = b => [b.rows.map(r => r.address), b.matched, b.left.map(l => l.why)];

let b = run([], [sale('2025-03-01', 'Neptune Twp', 500000)], [home('10 Example Rd', 'Neptune Township', 500000)]);
check('a sale both sources agree on is added', brief(b), [['10 Example Rd'], 0, []]);
check('with its day, price, side and agent', [b.rows[0].closed_on, b.rows[0].price, b.rows[0].price_from, b.rows[0].side, b.rows[0].agents, b.rows[0].place_id, b.rows[0].from_list, b.rows[0].asana_gids, b.rows[0].agents_from], ['2025-03-01', 500000, 'elliman', 'list', ['jamie-lister'], 'place-1', false, [], 'mls']);
check('nothing before July 2024', brief(run([], [sale('2024-06-30', 'Wall', 500000)], [home('10 Example Rd', 'Wall', 500000)])), [[], 0, []]);
check('1 July 2024 counts', brief(run([], [sale('2024-07-01', 'Wall', 500000)], [home('10 Example Rd', 'Wall Township', 500000)])), [['10 Example Rd'], 0, []]);
check('a post office counts as its town', brief(run([], [sale('2025-03-01', 'Lacey', 1), sale('2025-03-02', 'Manchester', 2)], [home('10 Example Rd', 'Lanoka Harbor', 1), home('22 Sample Ln', 'Whiting', 2)])), [['10 Example Rd', '22 Sample Ln'], 0, []]);
check('the same price in another town is not it', brief(run([], [sale('2025-03-01', 'Lacey', 500000)], [home('10 Example Rd', 'Keyport', 500000)])), [[], 0, ['no address']]);
check('a row with no street gives no address', brief(run([], [sale('2025-03-01', 'Wall', 500000)], [home(null, 'Wall', 500000)])), [[], 0, ['no address']]);
check('a copy set aside in the workspace is not used', brief(run([], [sale('2025-03-01', 'Wall', 500000)], [home('10 Example Rd', 'Wall', 500000, { ignored: true })])), [[], 0, ['no address']]);
check('two addresses that fit are never guessed between', brief(run([], [sale('2025-03-01', 'Wall', 500000)], [home('10 Example Rd', 'Wall', 500000), home('22 Sample Ln', 'Wall', 500000)])), [[], 0, ['more than one address fits']]);

check('the same home at a slightly different price is not added again', brief(run([deal('10 Example Rd', 'Wall', 510000, '2025-03-01')], [sale('2025-03-01', 'Wall', 500000)], [home('10 Example Rd', 'Wall', 500000)])), [[], 1, []]);
check('nor on a day a few weeks off', brief(run([deal('10 Example Rd', 'Wall', 500000, '2025-04-10')], [sale('2025-03-01', 'Wall', 500000)], [home('10 Example Rd', 'Wall', 500000)])), [[], 1, []]);
check('nor when the record has no day for it', brief(run([deal('10 Example Rd', 'Wall', null, null)], [sale('2025-03-01', 'Wall', 500000)], [home('10 Example Rd', 'Wall', 500000)])), [[], 1, []]);
check('nor with its number typed wrong, when price, town and day agree', brief(run([deal('2302 Example Rd', 'Wall', 500000, '2025-03-01')], [sale('2025-03-01', 'Wall', 500000)], [home('2502 Example Rd', 'Wall', 500000)])), [[], 1, []]);
check('the same home four months off is left out, and said', brief(run([deal('10 Example Rd', 'Wall', 500000, '2025-07-01')], [sale('2025-03-01', 'Wall', 500000)], [home('10 Example Rd', 'Wall', 500000)])), [[], 0, ['the record has this home']]);
check('nor at the same price with the year typed wrong; at another price that far apart it is a second sale', [brief(run([deal('10 Example Rd', 'Wall', 500000, '2026-03-01')], [sale('2025-03-01', 'Wall', 500000)], [home('10 Example Rd', 'Wall', 500000)])), brief(run([deal('10 Example Rd', 'Wall', 400000, '2026-03-01')], [sale('2025-03-01', 'Wall', 500000)], [home('10 Example Rd', 'Wall', 500000)]))], [[[], 0, ['the record has this home']], [['10 Example Rd'], 0, []]]);
check('nor one still under contract on the record', brief(run([deal('10 Example Rd', 'Wall', null, null, { state: 'contract' })], [sale('2025-03-01', 'Wall', 500000)], [home('10 Example Rd', 'Wall', 500000)])), [[], 0, ['the record has this home']]);
check('nor one with no address, when the record has a sale in that town that day with no price or another one', brief(run([deal('10 Example Rd', 'Forked River', 500, '2025-03-01')], [sale('2025-03-01', 'Lacey', 500000)], [])), [[], 0, ['the record has a sale in that town that day']]);
check('a home bought for our own development is left out, and one sold from it is not', brief(run([], [sale('2025-03-01', 'Wall', 1, { side: 'Buyer' }), sale('2026-03-01', 'Wall', 2)], [home('7 Lot Ave', 'Wall', 1), home('7 Lot Ave', 'Wall', 2)])), [['7 Lot Ave'], 0, ['our own purchase']]);
check('one much like it that month is the same sale', brief(run([deal('10 Exampel Rd', 'Wall', 1, '2025-03-01')], [sale('2025-03-01', 'Wall', 500000)], [home('10 Example Rd', 'Wall', 500000)])), [[], 1, []]);
check('...and four months off it is left out', brief(run([deal('10 Exampel Rd', 'Wall', 1, '2025-07-01')], [sale('2025-03-01', 'Wall', 500000)], [home('10 Example Rd', 'Wall', 500000)])), [[], 0, ['the record has one much like it']]);
check('the same home under its post office and its town is one home', [[1, '2025-03-01'], [500000, '2025-06-01']].map(([price, on]) => brief(run([deal('10 Example Rd', 'Lacey', price, on)], [sale('2025-03-01', 'Lacey', 500000)], [home('10 Example Rd', 'Lanoka Harbor', 500000)]))), [[[], 1, []], [[], 0, ['the record has this home']]]);
check('a home with its unit left off on one side is not added again', ['2025-03-01', '2025-07-01'].map(on => run([deal('10 Example Rd', 'Wall', 1, on)], [sale('2025-03-01', 'Wall', 500000)], [home('10 Example Rd', 'Wall', 500000, { unit: '2' })]).rows.length), [0, 0]);
check('two units of one building are two sales', run([deal('10 Example Rd', 'Wall', 1, '2025-03-01', { unit: '1' })], [sale('2025-03-01', 'Wall', 500000)], [home('10 Example Rd', 'Wall', 500000, { unit: '2' })]).rows.length, 1);
check('Neptune City is not Neptune Township', brief(run([], [sale('2025-03-01', 'Neptune Twp', 500000)], [home('10 Example Rd', 'Neptune City', 500000)])), [[], 0, ['no address']]);
check('two sales one address could be: neither gets it', brief(run([], [sale('2025-03-01', 'Wall', 500000), sale('2026-03-01', 'Wall', 500000)], [home('10 Example Rd', 'Wall', 500000)])), [[], 0, ['its address fits another sale too', 'its address fits another sale too']]);
check('a purchase for our own development with no side given stays out', brief(run([], [sale('2025-03-01', 'Wall', 1, { side: undefined })], [home('7 Lot Ave', 'Wall', 1)])), [[], 0, ['our own purchase']]);
check('an address the database would refuse is left out, so it never stops the rest', brief(run([], [sale('2025-03-01', 'Wall', 1)], [home('123-45-6789 Example Rd', 'Wall', 1)])), [[], 0, ['its address holds a number that may be private']]);
{ const d = [deal('10 Example Rd', 'Wall', 600000, '2025-04-10')]; const x = run(d, [sale('2025-03-01', 'Wall', 500000, { side: 'Buyer', agent: 'Robin Buyer' }), sale('2025-04-10', 'Wall', 600000)], [home('10 Example Rd', 'Wall', 500000), home('10 Example Rd', 'Wall', 600000)]);
  check('bought and sold again within weeks: the deal goes to the sale it is, and the other is said', [d[0].agents, d[0].side, x.rows.length, x.left.map(l => l.why)], [['jamie-lister'], 'list', 0, ['the record has this home']]); }
{ const go = flip => { const d = [deal('10 Example Rd', 'Wall', 500000, '2025-03-20'), deal('22 Sample Ln', 'Wall', 500000, '2025-03-04')]; run(flip ? d.slice().reverse() : d, [sale('2025-03-01', 'Wall', 500000)], []); return d.map(x => x.agents.length); };
  check('the closest deal is taken, whatever order the rows come in', [go(false), go(true)], [[0, 1], [0, 1]]); }
check('bought, then sold a year and a half later: two sales', brief(run([], [sale('2025-01-10', 'Wall', 500000, { side: 'Buyer' }), sale('2026-07-16', 'Wall', 600000)], [home('10 Example Rd', 'Wall', 500000), home('10 Example Rd', 'Wall', 600000)])), [['10 Example Rd', '10 Example Rd'], 0, []]);
check('one deal on the record answers for one sale only', brief(run([deal('10 Example Rd', 'Wall', 500000, '2025-03-01')], [sale('2025-03-01', 'Wall', 500000), sale('2025-03-05', 'Wall', 500000, { agent: 'Robin Seller' })], [])), [[], 1, ['no address']]);
check('a sale\'s own home is matched before another\'s price', brief(run([deal('10 Example Rd', 'Wall', 510000, '2025-03-05'), deal('22 Sample Ln', 'Wall', 500000, '2025-03-05')], [sale('2025-03-01', 'Wall', 500000), sale('2025-03-02', 'Wall', 510000)], [home('22 Sample Ln', 'Wall', 500000), home('10 Example Rd', 'Wall', 510000)])), [[], 2, []]);
check('a rental or a New York deal never stands in for it', brief(run([deal('10 Example Rd', 'Wall', 500000, '2025-03-01', { kind: 'rental' }), deal('10 Example Rd', 'Wall', 500000, '2025-03-01', { market: 'NYC' })], [sale('2025-03-01', 'Wall', 500000)], [home('10 Example Rd', 'Wall', 500000)])), [['10 Example Rd'], 0, []]);

let r = deal('10 Example Rd', 'Wall', 500000, '2025-03-01'); run([r], [sale('2025-03-01', 'Wall', 500000, { side: 'Both' })], []);
check('a blank agent and side are filled in, and the agent marked as the MLS\'s', [r.agents, r.side, r.agents_from], [['jamie-lister'], 'both', 'mls']);
r = deal('10 Example Rd', 'Wall', 500000, '2025-03-01', { agents: ['robin-seller'], side: 'buy' }); run([r], [sale('2025-03-01', 'Wall', 500000)], []);
check('recorded ones are left alone and unmarked', [r.agents, r.side, r.agents_from], [['robin-seller'], 'buy', undefined]);

const H = M.history();
check('the real history reads, with no street in it', [H.length > 100, H.every(h => /^\d{4}-\d\d-\d\d$/.test(h.date) && h.price > 0 && h.town && h.agent && !('address' in h) && !('street' in h))], [true, true]);
console.log('mls sales: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
