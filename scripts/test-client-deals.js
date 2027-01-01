/* The words of a buyer's or tenant's deal under way (assets/js/client-deals.js). Plain Node, made-up deals only:  node scripts/test-client-deals.js */
'use strict';
const C = require('../assets/js/client-deals.js');
let pass = 0, fail = 0;
const check = (name, got, want) => { if (JSON.stringify(got) === JSON.stringify(want)) pass++; else { fail++; console.log('FAIL ' + name + '\n      expected ' + JSON.stringify(want) + '\n      got      ' + JSON.stringify(got)); } };
const o = { today: '2027-01-02', names: { 'jo-sample': 'Jo Sample', 'al-other': 'Al Other' } };
const d = x => Object.assign({ market: 'NJ', kind: 'sale', address: '12 Example St', unit: '4A', town: 'Sampleton', stage: 'In contract', offer_on: null, signed_on: null, closing_on: null, agents: [], chosen_by: null, chosen_at: null, asana_gid: '123', built_at: '2027-01-02T09:45:00Z' }, x);

check('a name, with and without a unit', [C.title(d()), C.title(d({ unit: null }))], ['12 Example St, 4A', '12 Example St']);
check('a sale in contract, signed last year, closing this one', C.line(d({ offer_on: '2026-11-01', signed_on: '2026-12-01', closing_on: '2027-01-15' }), o), 'Sampleton · In contract, signed Dec 1, 2026 · Closing Jan 15');
check('no day, no word about one', [C.line(d(), o), C.line(d({ market: 'NYC', town: null, stage: 'Accepted offer' }), o)], ['Sampleton · In contract', 'Accepted offer']);
check('the day is its own stage\'s: an offer\'s day is never given as the signing', C.line(d({ offer_on: '2027-01-01' }), o), 'Sampleton · In contract');
check('an accepted offer with its day', C.line(d({ stage: 'Accepted offer', offer_on: '2027-01-01', signed_on: '2027-01-08' }), o), 'Sampleton · Accepted offer Jan 1');
check('a tenant\'s, in a rental\'s words', [C.line(d({ kind: 'rental', stage: 'Accepted offer', offer_on: '2027-01-01' }), o), C.line(d({ kind: 'rental', signed_on: '2027-01-02' }), o)], ['Sampleton · Application accepted Jan 1', 'Sampleton · Lease signed Jan 2']);
check('a day still to come is not one that happened', C.line(d({ signed_on: '2027-01-03' }), o), 'Sampleton · In contract');
check('closing today, and a day gone by', [C.line(d({ closing_on: '2027-01-02' }), o), C.line(d({ closing_on: '2026-12-30' }), o)], ['Sampleton · In contract · Closing Jan 2', 'Sampleton · In contract · Closing was due Dec 30, 2026']);
check('New York never repeats its town', C.line(d({ market: 'NYC', town: 'New York' }), o), 'In contract');
check('whose: nobody, somebody, two, and an id nobody has', [C.whose(d(), o), C.whose(d({ agents: ['jo-sample'] }), o), C.whose(d({ agents: ['jo-sample', 'al-other'] }), o), C.whose(d({ agents: ['who-knows'] }), o)], ['No agent we can match', 'Jo Sample', 'Jo Sample and Al Other', 'No agent we can match']);
check('chosen here: by whom, and the day it was in New York', C.whose(d({ agents: ['jo-sample'], chosen_by: 'James', chosen_at: '2027-01-01T03:00:00Z' }), o), 'Jo Sample, chosen here by James on Dec 31, 2026');
check('how old it is: today\'s, an older one, none', [C.from([d()], o), C.from([d(), d({ built_at: '2027-01-01T09:45:00Z' })], o), C.from([d({ built_at: '2026-12-31T09:45:00Z' })], o), C.from([], o)], ['From Asana today', 'From Asana on Jan 1', 'From Asana on Dec 31, 2026', '']);
check('the task\'s address, for a number only', [C.asana(d()), C.asana(d({ asana_gid: null })), C.asana(d({ asana_gid: '1"><b>' }))], ['https://app.asana.com/0/0/123', null, null]);
console.log(pass + ' passed' + (fail ? ', ' + fail + ' failed' : '')); process.exit(fail ? 1 : 0);
