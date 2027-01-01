/* ============================================================
   Tests for assets/js/job-facts.js — which source's value a job's fact
   shows: DE > Matt > Asana > form > doc > legacy (D52, D79), with Matt's
   typed value holding, under a warning, until DE's own value changes (D78).

   Plain Node:  node scripts/test-job-facts.js
   ============================================================ */
'use strict';

const F = require('../assets/js/job-facts.js');

let pass = 0;
const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}

check('RANK', F.RANK, ['DE', 'Matt', 'Asana', 'form', 'doc', 'legacy']);

/* first value lands */
let r = F.applyFact({}, 'price', 'Asana', 2300000);
check('first value', r.facts.price, { value: 2300000, source: 'Asana', bySource: { Asana: 2300000 } });
check('first value changed', r.changed, true);
check('input not mutated', JSON.stringify(F.applyFact({}, 'price', 'Asana', 1).facts) !== '{}', true);

/* Matt's price over Asana's holds */
r = F.applyFact(r.facts, 'price', 'Matt', 2250000);
check('Matt over Asana', [r.facts.price.value, r.facts.price.source, r.changed], [2250000, 'Matt', true]);
check('Matt differs from Asana → warn', r.warn, { source: 'Asana', value: 2300000 });
r = F.applyFact(r.facts, 'price', 'Asana', 2300000);
check('Asana again: Matt holds', [r.facts.price.value, r.facts.price.source, r.changed], [2250000, 'Matt', false]);
check('Asana again: still warns', r.warn, { source: 'Asana', value: 2300000 });
r = F.applyFact(r.facts, 'price', 'Asana', 2250000);
check('Asana agrees with Matt: no warn', [r.facts.price.value, r.warn], [2250000, undefined]);

/* DE: Matt typed while DE said 2.4M; DE still says 2.4M → Matt holds with a warning */
let f = F.applyFact({}, 'price', 'DE', 2400000).facts;
f = F.applyFact(f, 'price', 'Matt', 2250000).facts;
check('Matt over DE when he types', [f.price.value, f.price.source], [2250000, 'Matt']);
r = F.applyFact(f, 'price', 'DE', 2400000);
check('DE unchanged since Matt typed → Matt holds', [r.facts.price.value, r.facts.price.source, r.changed], [2250000, 'Matt', false]);
check('DE unchanged → warn DE', r.warn, { source: 'DE', value: 2400000 });
/* DE's own value then changes → DE wins */
r = F.applyFact(r.facts, 'price', 'DE', 2200000);
check('DE changes → DE wins', [r.facts.price.value, r.facts.price.source, r.changed, r.warn], [2200000, 'DE', true, undefined]);
check('bySource keeps every source', r.facts.price.bySource, { DE: 2200000, Matt: 2250000 });

/* DE's first value ever (Matt typed before the listing reached DE) is a change → DE wins */
f = F.applyFact({}, 'price', 'Matt', 2250000).facts;
r = F.applyFact(f, 'price', 'DE', 2300000);
check('DE first value replaces Matt', [r.facts.price.value, r.facts.price.source], [2300000, 'DE']);

/* adoptEdit: a value changed outside the helper (a tool save) becomes Matt's (D78, D79) */
f = F.applyFact({}, 'price', 'Asana', 880000).facts;
r = F.adoptEdit(f, 'price', 875000);
check('edit over a read-only fact is a form entry; Asana\'s value still shows', [r.price.value, r.price.source, r.price.bySource], [880000, 'Asana', { Asana: 880000, form: 875000 }]);
check('then Asana\'s value still shows', [F.applyFact(r, 'price', 'Asana', 880000).facts.price.value, 'Matt' in F.applyFact(r, 'price', 'Asana', 880000).facts.price.bySource], [880000, false]);
const fy = F.applyFact({}, 'yearBuilt', 'Asana', 1990).facts;
check('edit over a record is Matt\'s (any fact outside the read-only seven)', [F.adoptEdit(fy, 'yearBuilt', 1991).yearBuilt.value, F.adoptEdit(fy, 'yearBuilt', 1991).yearBuilt.source, F.adoptEdit(fy, 'yearBuilt', 1991).yearBuilt.bySource], [1991, 'Matt', { Asana: 1990, Matt: 1991 }]);
check('no record: legacy by default', F.adoptEdit({}, 'sqft', 900).sqft, { value: 900, source: 'legacy', bySource: { legacy: 900 } });
check('no record: the given source', F.adoptEdit({}, 'sqft', 900, 'DE').sqft.source, 'DE');
check('same value: unchanged', F.adoptEdit(f, 'price', 880000), f);
check('empty value: unchanged', F.adoptEdit(f, 'price', null), f);
/* builders save numbers as text: the same figure typed as a string is no edit */
const fde = F.applyFact({}, 'price', 'DE', 2250000).facts;
check('numeric string equal to the number: unchanged', F.adoptEdit(fde, 'price', '2250000'), fde);
check('numeric string with commas: unchanged', F.adoptEdit(fde, 'price', '2,250,000'), fde);
check('a different figure as text is still an edit (a form entry for a read-only fact)', [F.adoptEdit(fde, 'price', '2200000').price.source, F.adoptEdit(fde, 'price', '2200000').price.bySource.form], ['DE', '2200000']);
check('text that is not a number still compares as text', F.adoptEdit(F.applyFact({}, 'zip', 'Asana', '07030').facts, 'zip', '7030').zip.source, 'Matt');

/* ranks below */
f = F.applyFact({}, 'beds', 'doc', 3).facts;
r = F.applyFact(f, 'beds', 'legacy', 4);
check('legacy never replaces doc', [r.facts.beds.value, r.facts.beds.source, r.changed], [3, 'doc', false]);
check('legacy is remembered', r.facts.beds.bySource.legacy, 4);
r = F.applyFact(r.facts, 'beds', 'form', 2);
check('form replaces doc', [r.facts.beds.value, r.facts.beds.source], [2, 'form']);
r = F.applyFact(r.facts, 'beds', 'Asana', 2);
check('same value from a higher source takes the source', [r.facts.beds.value, r.facts.beds.source], [2, 'Asana']);
r = F.applyFact(r.facts, 'beds', 'Asana', 5);
check('same source updates its value', [r.facts.beds.value, r.changed], [5, true]);
f = F.applyFact({}, 'sqft', 'legacy', 900).facts;
check('legacy fills a gap', f.sqft.value, 900);

/* empty values never clear a fact */
f = F.applyFact({}, 'zip', 'Asana', '10019').facts;
r = F.applyFact(f, 'zip', 'Asana', null);
check('empty value ignored', [r.facts.zip.value, r.changed], ['10019', false]);
check('unknown source throws', (() => { try { F.applyFact({}, 'zip', 'Zillow', '1'); return 'no'; } catch (e) { return 'threw'; } })(), 'threw');
check('arrays compare by value', F.applyFact(F.applyFact({}, 'propertyType', 'Asana', ['Condo']).facts, 'propertyType', 'Asana', ['Condo']).changed, false);

/* ---------- the page's field list, display, clear and value checks (Slice 3) ---------- */
const names = row => F.fieldsFor(row).map(x => x.name);
const coop = { market: 'NYC', kind: 'sale', core: { propertyType: 'Co-op' } };
check('NYC co-op: max financing and flip tax', ['maxFinancing', 'flipTax', 'maintenance', 'price'].every(n => names(coop).includes(n)), true);
check('NYC co-op: no common charges, no lot size', ['commonCharges', 'lotSize'].some(n => names(coop).includes(n)), false);
const njHouse = { market: 'NJ', kind: 'sale', core: { propertyType: 'Single family' } };
check('NJ house: no max financing or flip tax', ['maxFinancing', 'flipTax'].some(n => names(njHouse).includes(n)), false);
check('NJ house: lot size', names(njHouse).includes('lotSize'), true);
check('NJ house: common charges labelled HOA', F.fieldsFor(njHouse).find(x => x.name === 'commonCharges').label, 'HOA');
check('NYC condo: common charges label', F.fieldsFor({ market: 'NYC', kind: 'sale', core: { propertyType: 'Condo' } }).find(x => x.name === 'commonCharges').label, 'Common charges');
check('co-op: maintenance label', F.fieldsFor(coop).find(x => x.name === 'maintenance').label, 'Maintenance');
// Asana spells a condop "Cond-op" (2026-12-14): it must get the co-op fields, same as Matt's "Condop"
check('Asana Cond-op gets the co-op fields', F.fieldsFor({ market: 'NYC', kind: 'sale', core: { propertyType: 'Cond-op' } }).some(x => x.name === 'flipTax'), true);
const rental = { market: 'NYC', kind: 'rental', core: { propertyType: 'Condo' } };
check('rental shows rent, not price', [names(rental).includes('rent'), names(rental).includes('price'), names(rental).includes('originalPrice')], [true, false, false]);
check('sale shows price, not rent', [names(coop).includes('price'), names(coop).includes('rent')], [true, false]);
check('core list has original price and MLS board', ['originalPrice', 'mlsBoard'].every(n => F.FIELDS.find(x => x.name === n && x.tier === 'core')), true);
check('extras are tiered', F.FIELDS.filter(x => x.tier === 'extra').map(x => x.name).includes('ceilingHeight'), true);
check('baths is its own kind', F.FIELDS.find(x => x.name === 'baths').kind, 'baths');
check('BADGE', F.BADGE, { DE: 'DE', Matt: 'Team', Asana: 'Asana', form: 'Form', doc: 'Document', legacy: 'Earlier tool', Building: 'Building' });
check('no dashes in labels', F.FIELDS.some(x => /[–—]/.test(x.label)), false);

/* the one rule for monthly costs and taxes (Matt, 2026-12-21: "consistency is KEY"): market by kind, in print order */
const cost = (m, t, own) => F.costsFor(m, t, own).map(c => c.label + ' / ' + c.per).join(', ');
[['NYC', 'Co-op', 'Maintenance / mo'], ['NYC', 'Condop', 'Maintenance / mo'], ['NYC', 'Cond-op', 'Maintenance / mo'],
  ['NYC', 'Condo', 'Common charges / mo, Real estate taxes / mo'], ['NYC', 'Townhouse', 'Common charges / mo, Real estate taxes / mo'],
  ['NYC', '', 'Maintenance / mo, Common charges / mo, Real estate taxes / mo'],
  ['NJ', 'Condo', 'Property taxes / yr, Common charges / mo'], ['FL', 'Condo', 'Property taxes / yr, Common charges / mo'],
  ['NJ', 'Single Family Home', 'Property taxes / yr, HOA / mo'], ['FL', 'Townhouse', 'Property taxes / yr, HOA / mo'], ['NJ', null, 'Property taxes / yr, HOA / mo'],
  ['NJ', 'Co-op', 'Property taxes / yr, Maintenance / mo'], ['FL', 'Condop', 'Property taxes / yr, Maintenance / mo']
].forEach(x => check('costs: ' + x[0] + ' ' + (x[1] || 'no type'), cost(x[0], x[1]), x[2]));
check('costs: a sheet\'s own market key reads the same', cost('nj', 'Condo'), cost('NJ', 'Condo'));
check('costs: a sheet\'s own ownership wins over the type', [cost('nyc', 'Condo', 'co-op'), cost('nyc', 'Co-op', 'condo'), cost('nyc', '', 'none'), cost('nyc', 'Co-op', 'new-con'), cost('nj', 'Condo', 'house')],
  ['Maintenance / mo', 'Common charges / mo, Real estate taxes / mo', 'Common charges / mo, Real estate taxes / mo', 'Common charges / mo, Real estate taxes / mo', 'Property taxes / yr, HOA / mo']);
check('costs: a condo\'s sheet that is a Condop\'s keeps the Condop\'s maintenance', [cost('nyc', 'Condop', 'condo'), cost('fl', 'Co-op', 'condo')], ['Maintenance / mo', 'Property taxes / yr, Maintenance / mo']);
check('the job page\'s cost boxes are the rule\'s, in every market and type', ['NYC', 'NJ', 'FL'].every(m => ['Co-op', 'Condo', 'Condop', 'Single Family Home', 'Townhouse', ''].every(t =>
  JSON.stringify(names({ market: m, kind: 'sale', core: { propertyType: t } }).filter(n => ['maintenance', 'commonCharges', 'taxesMonthly'].includes(n)).sort()) === JSON.stringify(F.costsFor(m, t).map(c => c.name).sort()))), true);
/* a type as it arrives: Asana joins several values */
check('typeOf: joined values, lists and other spellings', ['Co-op, Residential, Resale', ['Condo', 'Residential'], 'Cond-op, Residential', 'Single Family Home', 'Condominium', 'Single Family Home, Residential, Resale'].map(F.typeOf),
  ['Co-op', 'Condo', 'Condop', 'Single family', 'Condo', 'Single family']);
check('typeOf: two different types, or none we know, is never guessed', ['Co-op, Condo', 'Residential, Resale', 'Land', '', null, undefined].map(F.typeOf), ['Co-op, Condo', 'Residential, Resale', 'Land', null, null, null]);
check('typeWord: what a piece prints keeps the words it was written in', ['Single Family Home', 'Single Family Home, Residential', 'Cond-op', 'Residential, Detached', ''].map(F.typeWord), ['Single Family Home', 'Single Family Home', 'Condop', 'Residential, Detached', '']);
check('a job reads the same as its type', [F.typeOf({ core: { propertyType: 'Cond-op' } }), F.typeOf({}), F.homeKind({ core: {} }, 'NJ'), F.homeKind({ core: {} }, 'NYC')], ['Condop', null, 'house', null]);

/* shown */
const get = (list, n) => list.find(x => x.name === n);
let sh = F.shown({ price: 2250000, beds: 2 }, njHouse);
check('legacy value: earlier tool badge', [get(sh, 'price').value, get(sh, 'price').source, get(sh, 'price').badge], [2250000, 'legacy', 'Earlier tool']);
check('empty field: no badge', [get(sh, 'zip').value, get(sh, 'zip').badge], [null, null]);
let fx = F.applyFact({}, 'price', 'Asana', 2300000).facts;
fx = F.applyFact(fx, 'price', 'Matt', 2250000).facts;
sh = F.shown({ price: 2250000, facts: fx }, njHouse);
check('shown: Matt badge', [get(sh, 'price').source, get(sh, 'price').badge], ['Matt', 'Team']);
check('shown: others lists Asana', get(sh, 'price').others, [{ source: 'Asana', badge: 'Asana', value: 2300000 }]);
check('shown: warn from warnOf', get(sh, 'price').warn, { source: 'Asana', value: 2300000 });
fx = F.applyFact(F.applyFact({}, 'price', 'DE', 2400000).facts, 'price', 'Matt', 2250000).facts;
check('shown: warn names DE', get(F.shown({ price: 2250000, facts: fx }, njHouse), 'price').warn, { source: 'DE', value: 2400000 });
fx = F.applyFact(F.applyFact({}, 'beds', 'DE', 2).facts, 'beds', 'Asana', 2).facts;
check('shown: agreeing source is not listed', get(F.shown({ beds: 2, facts: fx }, njHouse), 'beds').others, []);

/* clear */
fx = F.applyFact(F.applyFact({}, 'price', 'Asana', 2300000).facts, 'price', 'Matt', 2250000).facts;
check('clear: Asana shows again', F.clear(fx, 'price').price, { value: 2300000, source: 'Asana', bySource: { Asana: 2300000 } });
fx = F.applyFact({}, 'price', 'Matt', 2250000).facts;
check('clear: only Matt removes the fact', F.clear(fx, 'price'), {});
fx = F.applyFact(F.applyFact({}, 'price', 'DE', 2400000).facts, 'price', 'Matt', 2250000).facts;
check('clear: DE comes back over Matt', [F.clear(fx, 'price').price.value, F.clear(fx, 'price').price.source], [2400000, 'DE']);
check('clear: input untouched', fx.price.source, 'Matt');
fx = F.applyFact({}, 'price', 'DE', 2400000).facts;
check('clear: nothing of Matt\'s leaves it alone', F.clear(fx, 'price'), fx);
{ const z = { sqft: { value: 950, source: 'Matt', bySource: { Matt: 950, DE: 0, Asana: 900 } } };
  check('clear: Elliman\'s blank 0 sq ft is skipped, Asana shows', [F.clear(z, 'sqft').sqft.value, F.clear(z, 'sqft').sqft.source, F.clear(z, 'sqft').sqft.bySource], [900, 'Asana', { DE: 0, Asana: 900 }]);
  const y = { beds: { value: 1, source: 'Matt', bySource: { Matt: 1, DE: 0, Asana: 2 } } };
  check('clear: Elliman\'s 0 beds (a studio) still counts', F.clear(y, 'beds').beds.value, 0); }

/* DE's 0 sq ft and 0 baths mean "not known" (Match's M4 rule, shared); 0 beds is a studio (slice3 tune-up 2) */
check('deBlank: DE 0 sq ft and 0 baths, not beds', [F.deBlank('sqft', 0), F.deBlank('baths', 0), F.deBlank('sqft', '0'), F.deBlank('beds', 0),
  F.deBlank('sqft', 1200), F.deBlank('sqft', null), F.deBlank('halfBaths', 0)], [true, true, true, false, false, false, false]);
fx = F.applyFact({}, 'sqft', 'DE', 0).facts;
sh = F.shown({ sqft: 0, facts: fx }, njHouse);
check('shown: DE\'s 0 sq ft is Not set', [get(sh, 'sqft').value, get(sh, 'sqft').source, get(sh, 'sqft').badge], [null, null, null]);
fx = F.applyFact(F.applyFact({}, 'sqft', 'Asana', 1200).facts, 'sqft', 'DE', 0).facts;
sh = F.shown({ sqft: 0, facts: fx }, njHouse);
check('shown: DE\'s 0 sq ft gives way to Asana\'s figure', [get(sh, 'sqft').value, get(sh, 'sqft').source, get(sh, 'sqft').others], [1200, 'Asana', []]);
fx = F.applyFact({}, 'beds', 'DE', 0).facts;
check('shown: DE\'s 0 beds is a studio and shows', get(F.shown({ beds: 0, facts: fx }, njHouse), 'beds').value, 0);
fx = F.applyFact(F.applyFact({}, 'sqft', 'DE', 0).facts, 'sqft', 'Matt', 950).facts;
check('warn: DE\'s 0 sq ft never warns against Matt', [F.warnOf(fx.sqft, 'sqft'), get(F.shown({ sqft: 950, facts: fx }, njHouse), 'sqft').others], [undefined, []]);
check('forget: drop one source and show the next', F.forget(F.applyFact(F.applyFact({}, 'sqft', 'Asana', 1200).facts, 'sqft', 'DE', 0).facts, 'sqft', 'DE').sqft,
  { value: 1200, source: 'Asana', bySource: { Asana: 1200 } });
check('forget: the only source removes the fact', F.forget(F.applyFact({}, 'sqft', 'DE', 0).facts, 'sqft', 'DE'), {});

/* parse values */
const pv = (k, t) => F.parseValue(k, t);
check('parse $2.1M', pv('money', '$2.1M'), { ok: true, value: 2100000 });
check('parse 2,250,000', pv('money', '2,250,000'), { ok: true, value: 2250000 });
check('parse 850k', pv('money', '850k'), { ok: true, value: 850000 });
check('parse money empty', pv('money', ''), { ok: true, value: null });
check('parse money blank spaces', pv('money', '   '), { ok: true, value: null });
check('parse money abc', pv('money', 'abc'), { ok: false, error: 'Type a number, like 2250000 or $2.25M.' });
check('parse money never NaN', ['-5', '1e9', '$', '1.2.3'].map(t => pv('money', t).ok), [false, false, false, false]);
check('parse baths 3.5', pv('baths', '3.5'), { ok: true, value: 3, halfBaths: 1 });
check('parse baths 2', pv('baths', '2'), { ok: true, value: 2 });
check('parse baths 2.75 refused', pv('baths', '2.75').ok, false);
check('parse baths abc refused', pv('baths', 'abc').ok, false);
check('parse baths empty', pv('baths', ''), { ok: true, value: null });
check('parse number', pv('number', '1,200'), { ok: true, value: 1200 });
check('parse number abc', pv('number', 'abc').ok, false);
check('parse list', pv('list', 'Doorman\n  Gym \n\n'), { ok: true, value: ['Doorman', 'Gym'] });
check('parse list empty', pv('list', ' \n '), { ok: true, value: null });
check('parse text trims', pv('text', '  12L '), { ok: true, value: '12L' });
check('parse long keeps lines', pv('long', 'One.\nTwo.'), { ok: true, value: 'One.\nTwo.' });
check('parse error copy has no dashes', /[–—]/.test(pv('baths', 'x').error + pv('number', 'x').error), false);


/* ============ stage 5, task 3: the read-only list, the building, adoptEdit for the seven, homeOf, factSame ============ */
const BF34 = F.FIELDS.filter(x => x.group).map(x => x.name);
const PIED = ['totalShares', 'buildingTaxBase', 'taxYear'];   // stage 7 (decision 54): the pied-a-terre inputs a building holds
check('READONLY is exactly the seven', F.READONLY, ['price', 'originalPrice', 'beds', 'baths', 'halfBaths', 'sqft', 'description']);
check('rent is not read-only', F.READONLY.includes('rent'), false);
check('BUILDING_FACTS is the 34 grouped fields, in FIELDS order', [F.BUILDING_FACTS.length, F.BUILDING_FACTS], [34, BF34]);
check('the three pied-a-terre facts are building facts, unitShares is not', [PIED.every(n => F.BUILDING_FACTS.includes(n)), F.BUILDING_FACTS.includes('unitShares')], [true, false]);
check('the six per-deal money fields are not building facts', ['maintenance', 'commonCharges', 'taxesMonthly', 'maxFinancing', 'flipTax', 'assessments'].some(n => F.BUILDING_FACTS.includes(n)), false);
check('bikes and waitlists (R2) are text building facts in the rules group, after move-in fees, and Asana never holds them', [['bikes', 'waitlists'].map(n => { const x = F.FIELDS.find(y => y.name === n); return [x.label, x.kind, x.group, x.markets, x.types, x.rental]; }), F.BUILDING_FACTS.slice(F.BUILDING_FACTS.indexOf('moveFees'), F.BUILDING_FACTS.indexOf('moveFees') + 3)], [[['Bike storage', 'text', 'rules', undefined, undefined, undefined], ['Waitlists', 'text', 'rules', undefined, undefined, undefined]], ['moveFees', 'bikes', 'waitlists']]);
const NYC_RULES = ['piedATerre', 'piedATerreTax'];   // New York's own words (2026-12-27): not asked of a house in Wall or a unit in Boca Raton. A Florida association does interview and set its own money rules, so those stay
check('the two pied-a-terre rules are New York only', NYC_RULES.map(n => { const x = F.FIELDS.find(y => y.name === n); return [x.markets, x.types, x.rental]; }), NYC_RULES.map(() => [['NYC'], undefined, undefined]));
check('the other stage 5 building facts carry no markets, types or rental', F.FIELDS.filter(x => x.group && !PIED.includes(x.name) && !NYC_RULES.includes(x.name)).some(x => x.markets || x.types || x.rental !== undefined), false);
check('the three pied-a-terre facts carry exactly markets NYC and types Co-op, Condop', PIED.map(n => { const x = F.FIELDS.find(y => y.name === n); return [x.markets, x.types, x.rental, x.group, x.tier]; }),
  PIED.map(() => [['NYC'], ['Co-op', 'Condop'], undefined, 'money', 'extra']));
check('the pied-a-terre facts by name: kinds and labels', PIED.concat('unitShares').map(n => { const x = F.FIELDS.find(y => y.name === n); return [x.kind, x.label]; }),
  [['number', 'Total shares'], ['money', 'Assessed value (from the tax bill)'], ['number', 'Tax year'], ['number', 'Shares (this unit)']]);
{
  const u = F.FIELDS.find(x => x.name === 'unitShares');
  check('unitShares is a plain unit extra: no group, NYC co-op and condop only', [u.tier, u.group, u.markets, u.types], ['extra', undefined, ['NYC'], ['Co-op', 'Condop']]);
  const names = r => F.fieldsFor(r).map(x => x.name), FOUR = PIED.concat('unitShares');
  check('an NYC co-op and condop get all four', [names({ market: 'NYC', core: { propertyType: 'Co-op' } }), names({ market: 'NYC', core: { propertyType: 'Condop' } })].map(l => FOUR.every(n => l.includes(n))), [true, true]);
  check('an NYC condo, a rental condo, an NJ house and an FL condo get none of the four', [{ market: 'NYC', core: { propertyType: 'Condo' } }, { market: 'NJ', core: { propertyType: 'Single family' } }, { market: 'FL', core: { propertyType: 'Condo' } }, { market: 'NJ', core: { propertyType: 'Co-op' } }].map(r => FOUR.some(n => names(r).includes(n))), [false, false, false, false]);
  check('a job with no type yet, in NYC, shows all four; with no market shows all four', [FOUR.every(n => names({ market: 'NYC', core: {} }).includes(n)), FOUR.every(n => names({ core: {} }).includes(n))], [true, true]);
}
check('BADGE has Building', F.BADGE.Building, 'Building');

/* deBlank: the third argument (detected by arguments.length) */
check('deBlank: two arguments, half baths 0 is not blank', F.deBlank('halfBaths', 0), false);
check('deBlank: half baths 0 is blank when Elliman baths is blank, absent or 0',
  [F.deBlank('halfBaths', 0, 0), F.deBlank('halfBaths', 0, null), F.deBlank('halfBaths', 0, undefined), F.deBlank('halfBaths', 0, '0')], [true, true, true, true]);
check('deBlank: half baths 0 stays when Elliman baths is 2; 1 always stays',
  [F.deBlank('halfBaths', 0, 2), F.deBlank('halfBaths', 1, 0), F.deBlank('halfBaths', null, 0)], [false, false, false]);
check('deBlank: the third argument changes nothing for other fields', [F.deBlank('sqft', 0, 5), F.deBlank('baths', 0, null), F.deBlank('beds', 0, 0)], [true, true, false]);

/* shown: building facts */
const bRow = (facts) => ({ market: 'NYC', kind: 'sale', core: { propertyType: 'Co-op' }, building: { facts } });
const brec = (v) => ({ value: v, source: 'Matt', bySource: { Matt: v } });
let bs = F.shown({}, bRow({ petPolicy: brec('Cats only'), buildingUnits: brec(40) }));
check('building fact shows on a unit with none of its own', [get(bs, 'petPolicy').value, get(bs, 'petPolicy').source, get(bs, 'petPolicy').badge, get(bs, 'petPolicy').fromBuilding, get(bs, 'buildingUnits').value], ['Cats only', 'Building', 'Building', true, 40]);
bs = F.shown({ petPolicy: 'No pets', facts: { petPolicy: brec('No pets') } }, bRow({ petPolicy: brec('Cats only') }));
check('a unit\'s own value is the override and names the building\'s', [get(bs, 'petPolicy').value, get(bs, 'petPolicy').source, get(bs, 'petPolicy').override, get(bs, 'petPolicy').fromBuilding, get(bs, 'petPolicy').others],
  ['No pets', 'Matt', true, undefined, [{ source: 'Building', badge: 'Building', value: 'Cats only' }]]);
bs = F.shown({ petPolicy: 'No pets' }, bRow({ petPolicy: brec('Cats only') }));
check('a core value with no record also overrides', [get(bs, 'petPolicy').value, get(bs, 'petPolicy').override], ['No pets', true]);
bs = F.shown({}, bRow({ petPolicy: brec('Cats only') }));
check('a building fact is not the unit\'s Matt value (no warn)', get(bs, 'petPolicy').warn, undefined);
check('no row.building behaves as today', [get(F.shown({}, njHouse), 'petPolicy').value, get(F.shown({}, njHouse), 'petPolicy').fromBuilding, get(F.shown({}, njHouse), 'petPolicy').override], [null, undefined, undefined]);
check('an NJ row with no building shows none; a townhouse with one shows them',
  [get(F.shown({}, njHouse), 'petPolicy').value, get(F.shown({}, { market: 'NYC', kind: 'sale', core: { propertyType: 'Townhouse' }, building: { facts: { petPolicy: brec('Yes') } } }), 'petPolicy').value], [null, 'Yes']);
check('a building never feeds a non-building fact', get(F.shown({}, bRow({ price: brec(5) })), 'price').value, null);
check('an empty building value shows nothing', [get(F.shown({}, bRow({ petPolicy: brec('') })), 'petPolicy').value, get(F.shown({}, bRow({ petPolicy: null })), 'petPolicy').value], [null, null]);

/* shown: readonly / firstHand */
const ro = (core, row) => F.shown(core, row || coop);
const withRec = (name, ...pairs) => { let ff = {}; pairs.forEach(([s, v]) => { ff = F.applyFact(ff, name, s, v).facts; }); return ff; };
F.READONLY.forEach(n => {
  if (n === 'halfBaths') return;
  const lib = get(ro({ facts: withRec(n, ['form', 1]) }), n);
  check('library-only ' + n + ': editable, first hand', [lib.readonly, lib.firstHand], [false, true]);
  const noRec = get(ro({}), n);
  check('no record ' + n + ': editable', [noRec.readonly, noRec.firstHand], [false, true]);
  const viaAsana = get(ro({ facts: withRec(n, ['form', 1], ['Asana', 2]) }), n);
  check('an Asana value makes ' + n + ' read-only', [viaAsana.readonly, viaAsana.firstHand], [true, false]);
  const viaDE = get(ro({ facts: withRec(n, ['DE', 3]) }), n);
  check('an Elliman value makes ' + n + ' read-only', [viaDE.readonly, viaDE.firstHand], [true, false]);
});
check('non-listed fields carry no readonly flag', ['rent', 'zip', 'maintenance'].map(n => get(F.shown({}, { market: 'NYC', kind: 'rental', core: {} }), n) && get(F.shown({}, { market: 'NYC', kind: 'rental', core: {} }), n).readonly), [undefined, undefined, undefined]);
check('Elliman 0 sq ft and 0 baths do not make them read-only', [get(ro({ facts: withRec('sqft', ['DE', 0]) }), 'sqft').readonly, get(ro({ facts: withRec('baths', ['DE', 0]) }), 'baths').readonly], [false, false]);
check('Elliman 0 beds (a studio) does', get(ro({ facts: withRec('beds', ['DE', 0]) }), 'beds').readonly, true);
check('an empty Asana entry does not', get(ro({ facts: { price: { value: 1, source: 'form', bySource: { form: 1, Asana: '' } } } }), 'price').readonly, false);
const halfRow = (baths0, half0) => {
  let ff = {};
  if (baths0 !== undefined) ff = F.applyFact(ff, 'baths', 'DE', baths0).facts;
  if (half0 !== undefined) ff = F.applyFact(ff, 'halfBaths', 'DE', half0).facts;
  return get(ro({ facts: ff }), 'halfBaths');
};
check('half baths: Elliman baths 0 and half 0 is library-only', [halfRow(0, 0).readonly, halfRow(0, 0).firstHand], [false, true]);
check('half baths: Elliman baths 2 and half 0 is read-only', halfRow(2, 0).readonly, true);
check('half baths: Elliman baths 0 and half 1 is read-only', halfRow(0, 1).readonly, true);
check('half baths: follows an Asana baths value', get(ro({ facts: withRec('baths', ['Asana', 2]) }), 'halfBaths').readonly, true);
check('half baths: nothing at all is library-only', get(ro({}), 'halfBaths').readonly, false);
check('half baths: Elliman half 0 on baths 0 is never shown', halfRow(0, 0).value, null);

/* shownValue */
check('shownValue: a DE-0 sq ft record with a form entry gives the form value', F.shownValue({ facts: withRec('sqft', ['DE', 0], ['form', 1500]), sqft: 1500 }, coop, 'sqft'), 1500);
check('shownValue: an Elliman record', F.shownValue({ facts: withRec('price', ['DE', 2250000]) }, coop, 'price'), 2250000);
check('shownValue: nothing', F.shownValue({}, coop, 'price'), null);
check('shownValue: core value, no record (legacy)', F.shownValue({ price: 99 }, coop, 'price'), 99);
check('shownValue: a rental still answers for price from its record', F.shownValue({ facts: withRec('price', ['Asana', 5]) }, { market: 'NYC', kind: 'rental', core: {} }, 'price'), 5);
check('shownValue: DE 0 only gives null', F.shownValue({ facts: withRec('sqft', ['DE', 0]) }, coop, 'sqft'), null);

/* adoptEdit for the seven: form, never Matt */
f = F.applyFact({}, 'price', 'Asana', 880000).facts;
r = F.adoptEdit(f, 'price', 875000);
check('read-only: a tool edit is kept as form, Asana still shows', [r.price.value, r.price.source, r.price.bySource], [880000, 'Asana', { Asana: 880000, form: 875000 }]);
check('read-only: Asana\'s unchanged value still shows, no Matt entry', F.applyFact(r, 'price', 'Asana', 880000).facts.price, { value: 880000, source: 'Asana', bySource: { Asana: 880000, form: 875000 } });
check('read-only: the same edit again changes nothing', F.adoptEdit(r, 'price', 875000), r);
check('read-only: text over an Elliman record is a form entry', [F.adoptEdit(fde, 'price', '2200000').price.source, F.adoptEdit(fde, 'price', '2200000').price.bySource.form], ['DE', '2200000']);
check('read-only: no record keeps noRecordSource', [F.adoptEdit({}, 'sqft', 900, 'form').sqft.source, F.adoptEdit({}, 'sqft', 900).sqft.source], ['form', 'legacy']);
check('read-only: drifted half baths adopts as form, not Matt', (() => { const o = F.adoptEdit(withRec('halfBaths', ['DE', 0]), 'halfBaths', 1); return [o.halfBaths.bySource.Matt, o.halfBaths.bySource.form, o.halfBaths.source]; })(), [undefined, 1, 'DE']);
check('read-only: a form entry shows when nothing outranks it', (() => { const o = F.adoptEdit(withRec('sqft', ['legacy', 800]), 'sqft', 1500); return [o.sqft.value, o.sqft.source]; })(), [1500, 'form']);
check('read-only: against a DE-0 record a form edit shows', F.shownValue({ facts: F.adoptEdit(withRec('sqft', ['DE', 0]), 'sqft', 1500) }, coop, 'sqft'), 1500);
f = F.adoptEdit(withRec('sqft', ['doc', 900]), 'sqft', 1500);
f = F.applyFact(f, 'sqft', 'Asana', 1400).facts;
check('library-only then an Asana value: Asana shows, no Matt anywhere', [f.sqft.value, f.sqft.source, 'Matt' in f.sqft.bySource], [1400, 'Asana', false]);
check('other fields keep Matt: yearBuilt', F.adoptEdit(F.applyFact({}, 'yearBuilt', 'Asana', 1990).facts, 'yearBuilt', 1991).yearBuilt.source, 'Matt');
check('sameValue untouched: "" is still an edit over null (via adoptEdit on zip)', F.adoptEdit(F.applyFact({}, 'zip', 'Asana', '07030').facts, 'zip', '07031').zip.source, 'Matt');

/* homeOf */
const linked = { de_listing_id: '123' }, unlinked = { de_listing_id: null };
check('homeOf: description and original price are Asana, linked or not', ['description', 'originalPrice'].map(n => [F.homeOf(n, linked), F.homeOf(n, unlinked)]), [['Asana', 'Asana'], ['Asana', 'Asana']]);
check('homeOf: the Elliman five follow the link', ['price', 'beds', 'baths', 'halfBaths', 'sqft'].map(n => [F.homeOf(n, linked), F.homeOf(n, unlinked), F.homeOf(n, {}), F.homeOf(n)]),
  Array(5).fill(['Elliman', 'Asana', 'Asana', 'Asana']));

/* factSame: the shared table (SQL fact_same is tested on the same pairs) */
const SAME = [['', null], [undefined, null], ['  ', null], ['', '  '], [2, '2'], ['2', '2.0'], [2250000, '2,250,000'], ['2,250,000', '2250000'], ['', 0], [0, ''], ['  ', 0], [null, null], ['abc', 'abc'], [['a'], ['a']]];
const DIFF = [[null, 0], [undefined, 0], [2250000, '2,250,001'], ['', 5], ['abc', 5], ['abc', 'abd'], ['a', null], [['a'], ['b']]];
SAME.forEach(p => check('factSame same: ' + JSON.stringify(p), F.factSame(p[0], p[1]), true));
DIFF.forEach(p => check('factSame different: ' + JSON.stringify(p), F.factSame(p[0], p[1]), false));

/* differing: what Elliman or Asana has otherwise than the value shown */
{
  const d = (name, rec, row) => { const core = { [name]: rec.value, facts: { [name]: rec } }; const f = F.shownOne(core, Object.assign({ market: 'NYC', kind: 'sale', core }, row), name); return F.differing(f).map(o => o.source + ' ' + o.value); };
  check('differing: each other source\'s own value', d('price', { value: 5, source: 'DE', bySource: { DE: 5, Asana: 6 } }), ['Asana 6']);
  check('differing: a typed value against both', d('yearBuilt', { value: 1960, source: 'Matt', bySource: { Matt: 1960, DE: 1961, Asana: 1962 } }), ['DE 1961', 'Asana 1962']);
  check('differing: only Elliman and Asana are compared', d('zip', { value: '1', source: 'Matt', bySource: { Matt: '1', doc: '2', form: '3' } }), []);
  check('differing: the same number written another way is the same', d('price', { value: 2250000, source: 'DE', bySource: { DE: 2250000, Asana: '2,250,000' } }), []);
  const t = (v, a, s) => d('propertyType', { value: v, source: s || 'Matt', bySource: { [s || 'Matt']: v, Asana: a } });
  check('differing: a type with Asana\'s other words beside it is the same', t('Co-op', 'Co-op, Residential, Resale'), []);
  check('differing: a shown condop agrees with Asana\'s co-op, not the other way round', [t('Condop', 'Co-op'), t('Condop', 'Co-op, Residential'), t('Co-op', 'Condop').length, t('Condop', 'Condo').length], [[], [], 1, 1]);
  check('differing: Elliman\'s 0 sq ft is not a value', d('sqft', { value: 900, source: 'Asana', bySource: { Asana: 900, DE: 0 } }), []);
  const rent = (price, core) => { const c = Object.assign({ price: price.value, facts: { price } }, core); return F.differing(F.shownOne(c, { market: 'NYC', kind: 'rental', core: c }, 'rent')).map(o => o.source + ' ' + o.value); };
  const P = { value: 4000, source: 'DE', bySource: { DE: 4000, Asana: 4200 } };
  check('differing: a rent read from the price carries the price\'s differences; a typed rent doesn\'t', [rent(P), rent(P, { facts: { price: P, rent: { value: 3900, source: 'Matt', bySource: { Matt: 3900 } } } })], [['Asana 4200'], []]);
  check('differing: Asana\'s ticks with no type among them are not a type; a word we don\'t know still is', [t('Co-op', 'Residential, Resale'), t('Co-op', 'Residential, Loft').length], [[], 1]);
  check('differing: capitals and spaces are not a difference', d('city', { value: 'New York', source: 'Matt', bySource: { Matt: 'New York', Asana: 'NEW YORK ' } }), []);
  check('differing: nothing shown, nothing to compare', F.differing(null), []);
}

/* the same 40 pairs scripts/test-migrations.js runs through SQL fact_same */
const PAIRS = [
  [undefined, undefined, true], [null, undefined, true], ['', null, true], ['   ', undefined, true], ['', '  ', true], ['\t', null, true],
  [2250000, '2,250,000', true], [2250000, '$2,250,000', true], ['2', 2, true], ['2.0', 2, true], [' 2 ', 2, true], [2250000, 2250000, true],
  [2250000, 2250001, false], ['2,250,001', 2250000, false], ['abc', 2250000, false], ['', 2250000, false], [undefined, 2250000, false], [null, 2250000, false],
  ['', 0, true], ['   ', 0, true], [0, '', true], [undefined, 0, false], [null, 0, false], [0, 0, true], ['0', 0, true],
  ['abc', 'abc', true], ['abc', 'abd', false], ['', 'abc', false], [' Hello', 'Hello', false], [['a'], ['a'], true], [['a'], ['b'], false],
  [true, true, true], [true, false, false],
  ['', '0', true], ['', '0.0', true], ['0', '', true], [null, '0', false], ['0', '0.0', true], ['   ', '0', true], [undefined, '0', false]
];
PAIRS.forEach(p => check('factSame shared pair ' + JSON.stringify(p.slice(0, 2)), F.factSame(p[0], p[1]), p[2]));
check('shared table has 40 pairs', PAIRS.length, 40);

if (failures.length) {
  console.log(pass + ' passed, ' + failures.length + ' failed\n');
  failures.forEach(f => console.log('  FAIL ' + f));
  process.exit(1);
}
console.log(pass + ' passed');
