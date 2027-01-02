/* node scripts/test-track-record.js: the track record's sums and words (assets/js/track-record.js). Every home, person and price is made up. */
'use strict';
const T = require('../assets/js/track-record.js'), A = require('../assets/js/address-aliases.js');
let pass = 0, fail = 0;
const check = (name, got, want) => { if (JSON.stringify(got) === JSON.stringify(want)) pass++; else { fail++; console.log(name + '\n      expected ' + JSON.stringify(want) + '\n      got      ' + JSON.stringify(got)); } };
let n = 0;
const row = o => Object.assign({ id: String(++n), market: 'NYC', state: 'closed', kind: 'sale', side: 'list', address: '12 Example St', unit: '4A', town: 'New York', closed_on: '2020-05-01', price: 1000000, agents: [], building_id: null, deal_id: null }, o);
const all = { kind: 'sale', market: '', q: '' }, fmt = d => d;
const LABELS = { b1: 'Example House', b2: 'Sample Court' }, NAMES = { al: 'Al Agent', bo: 'Bo Agent' };

check('a total rounds down, never up', [999999, 1000000, 48299999, 1239999999, 2000000000, 0.5].map(T.big), ['$999,999', '$1 million', '$48.2 million', '$1.23 billion', '$2 billion', '$0']);
check('...and a round tenth stays itself', [1100000, 2300000, 4100000, 1150000000].map(T.big), ['$1.1 million', '$2.3 million', '$4.1 million', '$1.15 billion']);

const rows = [row({}), row({ closed_on: '2006-01-02', price: 2000000 }), row({ price: null }), row({ kind: 'rental', price: 5000 }), row({ state: 'contract', closed_on: null, price: null, side: 'buy' }), row({ market: 'NJ', town: 'Brielle', closed_on: null })];
let g = T.filter(rows, all, LABELS, A.normalize);
check('sales, rentals and deals under contract are kept apart', [g.closed.length, g.open.length, T.filter(rows, Object.assign({}, all, { kind: 'rental' }), {}, A.normalize).closed.length], [4, 1, 1]);
check('newest first, no date last', g.closed.map(r => r.closed_on), ['2020-05-01', '2020-05-01', '2006-01-02', null]);
check('the sentence counts sales and totals only the priced ones', [T.sentence(g.closed, 'sale'), T.missing(g.closed, 'sale')], ['4 sales since 2006, $4 million in all.', 'The total leaves out 1 with no price on record.']);
check('one year, one sale, no price, many', [T.sentence([row({})], 'sale'), T.sentence([row({ price: null, closed_on: null })], 'sale'), T.sentence([], 'sale'), T.missing([row({ price: null }), row({ price: 0 })], 'sale')], ['1 sale in 2020, $1 million.', '1 sale.', '', 'The total leaves out 2 with no price on record.']);
const rent = [row({ kind: 'rental', price: 5000, closed_on: '2024-01-01' }), row({ kind: 'rental', closed_on: '2025-01-01' })];
check('a rental never shows a dollar', [T.sentence(rent, 'rental'), T.missing(rent, 'rental'), T.groupLine(rent, 'rental'), T.sum(rent)], ['2 rentals since 2024.', '', '2 rentals', 0]);

check('search: address as spelled either way, building, town, never an agent', ['12 Example Street', 'example house', 'brielle', 'al agent', '  '].map(q => T.filter([row({ building_id: 'b1', agents: ['al'] }), row({ address: '40 Sample Rd', market: 'NJ', town: 'Brielle' })], Object.assign({}, all, { q }), LABELS, A.normalize).closed.length), [1, 1, 1, 0, 2]);
check('a town written as one word or two is one search', ['red bank', 'redbank'].map(q => T.filter([row({ market: 'NJ', town: 'Redbank' }), row({ market: 'NJ', town: 'Red Bank' })], Object.assign({}, all, { q }), {}, A.normalize).closed.length), [2, 2]);
{ const g = T.team([{ market: 'NYC', kind: 'sale', side: 'list', address: '1 Example St', unit: '4A', town: 'New York', building: 'Example House', year: 2024, agents: ['a'] }, { market: 'NYC', kind: 'sale', address: '2 Example St', building: null, year: null, agents: [] }]);
  check('the team\'s rows: a count and no dollar, by year and by building, the year alone on a row', [T.sentence(g.rows, 'sale'), T.sum(g.rows), T.groups(g.rows, 'year', g.labels, {}, A.normalize).map(x => [x.title, T.groupLine(x.rows, 'sale')]), T.filter(g.rows, { kind: 'sale', market: '', q: 'example house' }, g.labels, A.normalize).closed.length, g.rows.map(r => T.soft(r, () => 'A DAY'))],
    ['2 sales in 2024.', 0, [['2024', '1 sale'], ['No date', '1 sale']], 1, ['We listed it \u00b7 2024', 'No date']]);
  check('...and no row has a price to show', g.rows.some(r => 'price' in r), false); }
{ const S = require('../assets/js/street-name.js'), list = r => T.addresses(r.map(row), A, S.out);
  check('the addresses to paste: a New York street in full, each home once however it is typed, in the order given, no price', list([{ address: '999 E57', unit: '4A' }, { address: '999 East 57th Street', unit: '4A', side: 'buy' }, { address: '999 East 57th Street', unit: 'PHM' }, { address: '10 Example Place', unit: '' }]),
    ['999 East 57th Street, 4A', '999 East 57th Street, PHM', '10 Example Place']);
  check('...outside New York with its town and state; one street in two towns is two homes', list([{ market: 'NJ', address: '12 Elm St', unit: '3', town: 'Red Bank' }, { market: 'NJ', address: '12 Elm St', unit: '3', town: 'Brielle' }, { market: 'NJ', address: '12 Elm Street', unit: '3', town: 'Redbank' }, { market: 'FL', address: '9 Palm Way', unit: null, town: null }]),
    ['12 Elm St, 3, Red Bank, NJ', '12 Elm St, 3, Brielle, NJ', '9 Palm Way, FL']);
  check('...a town that carries its state says it once, and a unit with no town says it is one', list([{ market: 'NJ', address: '12 Elm St', unit: '3', town: 'Red Bank, NJ 07701' }, { market: 'FL', address: '9 Palm Way', unit: 'PH 21C', town: '' }]), ['12 Elm St, 3, Red Bank, NJ', '9 Palm Way, Unit PH 21C, FL']);
  check('...two spellings written out the same are one home', list([{ address: '999 Fifth', unit: '8R' }, { address: '999 Fifth Avenue', unit: '8R' }]), ['999 Fifth Avenue, 8R']);
  check('...and nothing for a row with no address', list([{ address: '' }, { address: null }]), []); }
check('market', T.filter(rows, Object.assign({}, all, { market: 'NJ' }), {}, A.normalize).closed.length, 1);

const view = (list, by) => T.groups(T.filter(list, all, LABELS, A.normalize).closed, by, LABELS, NAMES, A.normalize).map(x => [x.title, x.rows.length, x.own]);
check('by year: newest first, no date last', view(rows, 'year'), [['2020', 2, false], ['2006', 1, false], ['No date', 1, false]]);
const mixed = [row({ building_id: 'b1' }), row({ building_id: 'b1', address: '14 Example St' }), row({ address: '20 Other St' }), row({ address: '20 Other Street' }), row({ building_id: 'b2' }), row({ market: 'NJ', town: 'Redbank' }), row({ market: 'NJ', town: 'Red Bank' }), row({ market: 'NJ', town: 'Red Bank' }), row({ market: 'NJ', town: 'Wall Township' }), row({ market: 'NJ', town: 'Wall' }), row({ market: 'FL', town: null })];
check('by building: a building by its own record, else its address; single sales share one group; houses apart', view(mixed, 'building'), [['20 Other Street', 2, true], ['Example House', 2, true], ['Buildings with one sale', 1, false], ['New Jersey and Florida', 6, false]]);
check('by town: New York is one, two spellings of a town are one, none is last', view(mixed, 'town'), [['New York', 5, true], ['Red Bank', 3, true], ['Wall', 2, true], ['Town not recorded', 1, false]]);
['year', 'building', 'town'].forEach(by => check('by ' + by + ': the groups add up', view(mixed, by).reduce((s, x) => s + x[1], 0), mixed.length));
check('by agent: a shared deal under each, by name, a stranger to the roster is no agent', view([row({ agents: ['bo', 'al'] }), row({ agents: ['bo'] }), row({ agents: ['gone'] }), row({})], 'agent'), [['Al Agent', 1, true], ['Bo Agent', 2, true], ['No agent recorded', 2, false]]);
check('buildings are offered only where New York is in view', [['NYC', 'NJ'], ['NYC'], ['NJ'], ['NJ', 'FL']].map(m => T.bys(m).length), [4, 4, 3, 3]);

check('a row\'s second line', [T.soft(row({}), fmt), T.soft(row({ market: 'NJ', town: 'Brielle', side: 'buy' }), fmt), T.soft(row({ kind: 'rental', side: 'buy' }), fmt), T.soft(row({ side: null, closed_on: null }), fmt), T.soft(row({ state: 'contract', side: 'buy', closed_on: null }), fmt)],
  ['We listed it \u00b7 2020-05-01', 'Brielle \u00b7 We brought the buyer \u00b7 2020-05-01', 'We brought the tenant \u00b7 2020-05-01', 'No date', '']);
check('New Jersey and Florida say they are not checked, only when they are in view', [T.unchecked([row({})]), T.unchecked([row({ market: 'NJ' })]), T.unchecked([row({ market: 'FL' }), row({ market: 'NJ' })]), T.unchecked([row({ market: 'NJ', kind: 'rental' })])], ['', 'New Jersey sales are not checked with the agents yet.', 'New Jersey and Florida sales are not checked with the agents yet.', '']);
console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
