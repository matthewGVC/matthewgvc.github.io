/* ============================================================
   Tests for assets/js/cheat-sheet.js (GVC_CHEAT, stage 7 Task 2): the sections both cheat sheet
   pages draw, the pied-a-terre figure, the picker's list, and the market switch. Made-up jobs only.

   The sections snapshot below was taken from tools/cheat-sheet/index.html as it was BEFORE the
   move into GVC_CHEAT (rendered through its window.__render, rows read from the page), so
   sections() is held to what the printed sheet drew then.

   Plain Node:  node scripts/test-cheat-model.js
   ============================================================ */
'use strict';

const C = require('../assets/js/cheat-sheet.js');
const F = require('../assets/js/job-facts.js');
const MK = require('../assets/js/markets.js');
const W = require('../assets/js/workspace-data.js');

let pass = 0;
const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}

/* ---------- made-up jobs ---------- */
const rec = (value, source) => ({ value, source: source || 'Matt', bySource: { [source || 'Matt']: value } });
const building = { id: 'b-1', key: 'example-tower', label: '1 Example Tower', version: 2, facts: {
  petPolicy: rec('Cats and small dogs'), keys: rec('Keys with the doorman'), buildingUnits: rec(120), utilities: rec('Heat included'),
  assessmentBreakdown: rec('Roof, $200 a month\nFacade, $150 a month'), managementContacts: rec('Pat Manager, 212-555-0101'), buildingNotes: rec('Roof deck closes at 10 pm'),
  totalShares: rec(45605), buildingTaxBase: rec(19170000), taxYear: rec(2025) } };
const coop = {
  slug: '1-example-tower-4a', label: '1 Example Tower, Residence 4A', market: 'NYC', kind: 'sale', stage: 'Live', building,
  core: { address: '1 Example Tower', unit: '4A', neighborhood: 'Example Heights', city: 'New York', propertyType: 'Co-op', agentIds: ['elyse-gutman'],
    price: 2250000, beds: 2, baths: 2, halfBaths: 1, sqft: 0, exteriorSqft: 120, floor: 4, rooms: 5, views: ['Park', 'River'], exposures: ['North', 'East'],
    maintenance: 2100.5, taxesMonthly: 0, maxFinancing: 75, flipTax: '2% of the price', buildingFeatures: ['Doorman', 'Gym'], openHouses: ['Sun 1-3 pm'], yearBuilt: 1931, stories: 14,
    unitShares: 2350, facts: { price: rec(2250000, 'DE'), beds: rec(2, 'DE'), flipTax: rec('2% of the price') } } };
const rental = {
  slug: '2-sample-court-2b', label: '2 Sample Court, 2B', market: 'NYC', kind: 'rental', stage: 'Prep', building: null,
  core: { address: '2 Sample Court', unit: '2B', propertyType: 'Condo', rent: 5400, beds: 1, baths: 1.5, sqft: 850, commonCharges: 900, ceilingHeight: '10 ft', outdoorSpace: 'Terrace', parking: 'Garage, extra', keys: 'Lockbox' } };
const bare = { slug: '3-nothing-st', label: '3 Nothing St', market: 'NYC', kind: 'sale', stage: 'Live', core: {} };
const JOBS = { coop, rental, bare };

/* ---------- the printed sheet's rows before the move: [label, text, blank] ---------- */
const SNAP = {
  'coop': [
    { title: "Details", rows: [
      ["Price","$2,250,000",false],
      ["Beds","2",false],
      ["Baths","2 + 1 half",false],
      ["Outdoor sq ft","120 sq ft",false],
      ["Rooms","5",false],
      ["Floor","4",false],
      ["Exposures","North, East",false],
      ["Views","Park, River",false],
      ["Open houses","Sun 1-3 pm",false]
    ] },
    { title: "The money", rows: [
      ["Maintenance","$2,100.5",false]
    ] },
    { title: "Building costs", rows: [
      ["Flip tax","2% of the price",false],
      ["Max financing","75%",false],
      ["Assessment breakdown","Roof, $200 a month\nFacade, $150 a month",false],
      ["Utilities","Heat included",false]
    ] },
    { title: "Board and building rules", rows: [
      ["Pets","Cats and small dogs",false]
    ] },
    { title: "About the building", rows: [
      ["Property type","Co-op",false],
      ["Year built","1931",false],
      ["Stories","14",false],
      ["Units in the building","120",false],
      ["Building features","Doorman\nGym",false]
    ] },
    { title: "Keys and management", rows: [
      ["Keys","Keys with the doorman",false],
      ["Management","Pat Manager, 212-555-0101",false],
      ["Notes","Roof deck closes at 10 pm",false]
    ] }
  ],
  'coop+blanks': [
    { title: "Details", rows: [
      ["Price","$2,250,000",false],
      ["Beds","2",false],
      ["Baths","2 + 1 half",false],
      ["Sq ft","",true],
      ["Outdoor sq ft","120 sq ft",false],
      ["Outdoor space","",true],
      ["Rooms","5",false],
      ["Layout","",true],
      ["Floor","4",false],
      ["Exposures","North, East",false],
      ["Views","Park, River",false],
      ["Ceiling height","",true],
      ["Open houses","Sun 1-3 pm",false]
    ] },
    { title: "The money", rows: [
      ["Maintenance","$2,100.5",false],
      ["Assessments","",true]
    ] },
    { title: "Building costs", rows: [
      ["Flip tax","2% of the price",false],
      ["Max financing","75%",false],
      ["Assessment for","",true],
      ["Assessment breakdown","Roof, $200 a month\nFacade, $150 a month",false],
      ["Surcharge","",true],
      ["Tax deductible","",true],
      ["Amenity fee","",true],
      ["Utilities","Heat included",false]
    ] },
    { title: "Board and building rules", rows: [
      ["Pets","Cats and small dogs",false],
      ["Subletting","",true],
      ["Pied-à-terre","",true],
      ["Pied-à-terre tax","",true],
      ["LLC purchases","",true],
      ["Trust purchases","",true],
      ["Guarantors","",true],
      ["Gifting","",true],
      ["Co-purchasing","",true],
      ["Parents buying for a child","",true],
      ["Post-closing liquidity","",true],
      ["Debt-to-income","",true],
      ["Board interview","",true],
      ["Washer/dryer","",true],
      ["Renovations","",true],
      ["Move-in fees","",true],
      ["Bike storage","",true],
      ["Waitlists","",true]
    ] },
    { title: "About the building", rows: [
      ["Property type","Co-op",false],
      ["Year built","1931",false],
      ["Stories","14",false],
      ["Units in the building","120",false],
      ["Staff","",true],
      ["Storage","",true],
      ["Parking","",true],
      ["School district","",true],
      ["Building features","Doorman\nGym",false]
    ] },
    { title: "Keys and management", rows: [
      ["Keys","Keys with the doorman",false],
      ["Management","Pat Manager, 212-555-0101",false],
      ["Notes","Roof deck closes at 10 pm",false]
    ] }
  ],
  'rental': [
    { title: "Details", rows: [
      ["Rent per month","$5,400",false],
      ["Beds","1",false],
      ["Baths","1.5",false],
      ["Sq ft","850 sq ft",false],
      ["Outdoor space","Terrace",false],
      ["Ceiling height","10 ft",false]
    ] },
    { title: "The money", rows: [
      ["Common charges","$900",false]
    ] },
    { title: "About the building", rows: [
      ["Property type","Condo",false],
      ["Parking","Garage, extra",false]
    ] },
    { title: "Keys and management", rows: [
      ["Keys","Lockbox",false]
    ] }
  ],
  'rental+blanks': [
    { title: "Details", rows: [
      ["Rent per month","$5,400",false],
      ["Beds","1",false],
      ["Baths","1.5",false],
      ["Sq ft","850 sq ft",false],
      ["Outdoor sq ft","",true],
      ["Outdoor space","Terrace",false],
      ["Rooms","",true],
      ["Layout","",true],
      ["Floor","",true],
      ["Exposures","",true],
      ["Views","",true],
      ["Ceiling height","10 ft",false],
      ["Open houses","",true]
    ] },
    { title: "The money", rows: [
      ["Common charges","$900",false],
      ["Taxes per month","",true],
      ["Assessments","",true]
    ] },
    { title: "Building costs", rows: [
      ["Assessment for","",true],
      ["Assessment breakdown","",true],
      ["Surcharge","",true],
      ["Tax deductible","",true],
      ["Amenity fee","",true],
      ["Utilities","",true]
    ] },
    { title: "Board and building rules", rows: [
      ["Pets","",true],
      ["Subletting","",true],
      ["Pied-à-terre","",true],
      ["Pied-à-terre tax","",true],
      ["LLC purchases","",true],
      ["Trust purchases","",true],
      ["Guarantors","",true],
      ["Gifting","",true],
      ["Co-purchasing","",true],
      ["Parents buying for a child","",true],
      ["Post-closing liquidity","",true],
      ["Debt-to-income","",true],
      ["Board interview","",true],
      ["Washer/dryer","",true],
      ["Renovations","",true],
      ["Move-in fees","",true],
      ["Bike storage","",true],
      ["Waitlists","",true]
    ] },
    { title: "About the building", rows: [
      ["Property type","Condo",false],
      ["Year built","",true],
      ["Stories","",true],
      ["Units in the building","",true],
      ["Staff","",true],
      ["Storage","",true],
      ["Parking","Garage, extra",false],
      ["School district","",true],
      ["Building features","",true]
    ] },
    { title: "Keys and management", rows: [
      ["Keys","Lockbox",false],
      ["Management","",true],
      ["Notes","",true]
    ] }
  ],
  'bare': [

  ],
  'bare+blanks': [
    { title: "Details", rows: [
      ["Price","",true],
      ["Beds","",true],
      ["Baths","",true],
      ["Sq ft","",true],
      ["Outdoor sq ft","",true],
      ["Outdoor space","",true],
      ["Rooms","",true],
      ["Layout","",true],
      ["Floor","",true],
      ["Exposures","",true],
      ["Views","",true],
      ["Ceiling height","",true],
      ["Open houses","",true]
    ] },
    { title: "The money", rows: [
      ["Maintenance","",true],
      ["Common charges","",true],
      ["Taxes per month","",true],
      ["Assessments","",true]
    ] },
    { title: "Building costs", rows: [
      ["Flip tax","",true],
      ["Max financing","",true],
      ["Assessment for","",true],
      ["Assessment breakdown","",true],
      ["Surcharge","",true],
      ["Tax deductible","",true],
      ["Amenity fee","",true],
      ["Utilities","",true]
    ] },
    { title: "Board and building rules", rows: [
      ["Pets","",true],
      ["Subletting","",true],
      ["Pied-à-terre","",true],
      ["Pied-à-terre tax","",true],
      ["LLC purchases","",true],
      ["Trust purchases","",true],
      ["Guarantors","",true],
      ["Gifting","",true],
      ["Co-purchasing","",true],
      ["Parents buying for a child","",true],
      ["Post-closing liquidity","",true],
      ["Debt-to-income","",true],
      ["Board interview","",true],
      ["Washer/dryer","",true],
      ["Renovations","",true],
      ["Move-in fees","",true],
      ["Bike storage","",true],
      ["Waitlists","",true]
    ] },
    { title: "About the building", rows: [
      ["Property type","",true],
      ["Year built","",true],
      ["Stories","",true],
      ["Units in the building","",true],
      ["Staff","",true],
      ["Storage","",true],
      ["Parking","",true],
      ["School district","",true],
      ["Building features","",true]
    ] },
    { title: "Keys and management", rows: [
      ["Keys","",true],
      ["Management","",true],
      ["Notes","",true]
    ] }
  ]
};

const asRows = secs => secs.map(s => ({ title: s.title, rows: s.rows.map(r => [r.label, r.text, r.blank]) }));
for (const k of Object.keys(JOBS)) {
  check('sections(' + k + ') is what the printed sheet drew before', asRows(C.sections(JOBS[k])), SNAP[k] || []);
  check('sections(' + k + ', blanks) is what it drew with the empty lines', asRows(C.sections(JOBS[k], { blanks: true })), SNAP[k + '+blanks']);
}
check('a row carries its fact name', C.sections(JOBS.coop)[0].rows.map(r => r.name).slice(0, 3), ['price', 'beds', 'baths']);
check('a bare job has no sections; with blanks every section is empty lines', [C.sections(JOBS.bare).length, C.sections(JOBS.bare, { blanks: true }).every(s => s.rows.every(r => r.blank && r.text === ''))], [0, true]);
check('sections never holds half baths, and the new facts are not rows (the pied-a-terre line carries them)',
  C.sections(JOBS.coop, { blanks: true }).some(s => s.rows.some(r => ['halfBaths', 'unitShares', 'totalShares', 'buildingTaxBase', 'taxYear'].includes(r.name))), false);
check('the section list is the six, in the order both pages draw them (R2), each in its half', C.SECTIONS.map(s => [s.title, s.half]),
  [['Details', 'apartment'], ['The money', 'apartment'], ['Building costs', 'building'], ['Board and building rules', 'building'], ['About the building', 'building'], ['Keys and management', 'building']]);
check('the halves are The apartment and The building, and sections() carries each section\'s half in the model\'s order', [C.HALVES.map(h => [h.key, h.title]), C.sections(JOBS.coop).map(s => s.half)],
  [[['apartment', 'The apartment'], ['building', 'The building']], ['apartment', 'apartment', 'building', 'building', 'building', 'building']]);
check('no section is titled as a half (no heading over its own name)', C.SECTIONS.some(s => C.HALVES.some(h => h.title === s.title)), false);

/* the rule itself, by row (R2 2a): a row is the building's when its field is a building fact or one of the seven named listing fields; every other row is the apartment's */
const SEVEN = ['flipTax', 'maxFinancing', 'propertyType', 'yearBuilt', 'stories', 'parking', 'buildingFeatures'];
const halfOf = {};
C.sections(JOBS.coop, { blanks: true }).concat(C.sections(JOBS.rental, { blanks: true })).forEach(s => s.rows.forEach(r => { halfOf[r.name] = s.half; }));
check('the seven named listing fields are the model\'s own list', C.SEVEN_LISTING_FIELDS, SEVEN);
check('every building fact that is a row is in a building-half section', F.BUILDING_FACTS.filter(n => halfOf[n] && halfOf[n] !== 'building'), []);
check('every row in a building-half section is a building fact or one of the seven', Object.keys(halfOf).filter(n => halfOf[n] === 'building' && !F.BUILDING_FACTS.includes(n) && !SEVEN.includes(n)), []);
check('every other row (not a building fact, not one of the seven) is in an apartment-half section', Object.keys(halfOf).filter(n => halfOf[n] !== 'building' && (F.BUILDING_FACTS.includes(n) || SEVEN.includes(n))), []);
check('the seven are all rows, all in the building half; flip tax and max financing are Building costs', [SEVEN.map(n => halfOf[n]).every(h => h === 'building'), halfOf.flipTax, halfOf.maxFinancing],
  [true, 'building', 'building']);
check('maintenance, taxes, assessments, open houses and the unit figures are the apartment\'s', ['maintenance', 'commonCharges', 'taxesMonthly', 'assessments', 'openHouses', 'price', 'floor'].map(n => halfOf[n]), Array(7).fill('apartment'));
check('bikes and waitlists are Board and building rules rows (building facts, rules group)', C.sections(JOBS.coop, { blanks: true }).filter(s => s.title === 'Board and building rules')[0].rows.map(r => r.name).slice(-3), ['moveFees', 'bikes', 'waitlists']);
check('a building\'s bikes and waitlists show on a unit that holds none, and the unit\'s own value overrides', (() => {
  const b = Object.assign({}, building, { facts: Object.assign({}, building.facts, { bikes: rec('Roof rack, $50 a year'), waitlists: rec('Storage: two years') }) });
  const own = (j, n) => (C.sections(j).filter(s => s.title === 'Board and building rules')[0].rows.filter(r => r.name === n)[0] || {}).text;
  const unitOwn = Object.assign({}, coop, { building: b, core: Object.assign({}, coop.core, { bikes: 'Basement, free' }) });
  return [own(Object.assign({}, coop, { building: b }), 'bikes'), own(Object.assign({}, coop, { building: b }), 'waitlists'), own(unitOwn, 'bikes')];
})(), ['Roof rack, $50 a year', 'Storage: two years', 'Basement, free']);

/* ---------- buildingRows: the building's half with no apartment behind it (R2 2c) ---------- */
const list = (title, secs) => (secs.filter(s => s.title === title)[0] || { rows: [] }).rows;
const unitOf = (unit, stage, core) => ({ slug: 'u-' + unit, label: '1 Example Tower #' + unit, market: 'NYC', kind: 'sale', stage, core: Object.assign({ unit, propertyType: 'Co-op' }, core) });
const BR = C.buildingRows(building, [unitOf('12E', 'Live', { flipTax: '2% of the price', maxFinancing: 75, yearBuilt: 1931, stories: 14, price: 1000000, beds: 3, openHouses: ['Sun 1-3 pm'], maintenance: 1500 })]);
check('buildingRows: the building half of the model, in its order, every section a building-half one', BR.map(s => [s.title, s.half]),
  [['Building costs', 'building'], ['Board and building rules', 'building'], ['About the building', 'building'], ['Keys and management', 'building']]);
check('buildingRows: a building fact shows the building\'s own value, or "Not known yet" marked blank', [list('Board and building rules', BR)[0], list('Board and building rules', BR)[1]],
  [{ name: 'petPolicy', label: 'Pets', text: 'Cats and small dogs', blank: false, from: null, values: [] }, { name: 'subletPolicy', label: 'Subletting', text: 'Not known yet', blank: true, from: null, values: [] }]);
const BUILDING_ORDER = C.SECTIONS.filter(s => s.half === 'building').reduce((a, s) => a.concat(s.group ? F.FIELDS.filter(f => f.group === s.group).map(f => f.name) : s.names), []);
check('buildingRows: every building fact that is a building-half row is there, empty or not, in the model\'s order', BR.reduce((a, s) => a.concat(s.rows.map(r => r.name)), []).filter(n => F.BUILDING_FACTS.includes(n)),
  BUILDING_ORDER.filter(n => F.BUILDING_FACTS.includes(n)));
check('buildingRows: flip tax and financing say where they came from', [list('Building costs', BR).filter(r => ['flipTax', 'maxFinancing'].includes(r.name)).map(r => [r.text, r.from])], [[['2% of the price (from our listing 12E)', '12E'], ['75% (from our listing 12E)', '12E']]]);
check('buildingRows: the other listing fields come from the listing, with no "from"', [list('About the building', BR).filter(r => ['propertyType', 'yearBuilt', 'stories'].includes(r.name)).map(r => [r.text, r.from])], [[['Co-op', null], ['1931', null], ['14', null]]]);
check('buildingRows: nothing else is taken from a listing (no price, beds, maintenance, open houses, unit shares)', BR.reduce((a, s) => a.concat(s.rows.map(r => r.name)), []).filter(n => ['price', 'rent', 'beds', 'maintenance', 'openHouses', 'unitShares', 'floor'].includes(n)), []);
check('buildingRows: a listing field no live listing has is left out (parking, features), a building fact never is', [list('About the building', BR).map(r => r.name).includes('parking'), list('About the building', BR).map(r => r.name).includes('buildingFeatures'), list('About the building', BR).map(r => r.name).includes('storage')], [false, false, true]);
const two = C.buildingRows(building, [unitOf('12E', 'Live', { flipTax: '2% of the price' }), unitOf('4A', 'In contract', { flipTax: '3% of the price' }), unitOf('9C', 'Live', { flipTax: '2% of the price' })]);
check('buildingRows: two apartments that disagree show both values, each with its apartment', [list('Building costs', two).filter(r => r.name === 'flipTax').map(r => [r.text, r.from, r.values])], [[['2% of the price (from our listing 12E)\n3% of the price (from our listing 4A)\n2% of the price (from our listing 9C)', null, [{ text: '2% of the price', from: '12E' }, { text: '3% of the price', from: '4A' }, { text: '2% of the price', from: '9C' }]]]]);
const agree = C.buildingRows(building, [unitOf('12E', 'Live', { flipTax: '2% of the price' }), unitOf('9C', 'Live', { flipTax: '2% of the price' })]);
check('buildingRows: two that agree show it once, from the first', list('Building costs', agree).filter(r => r.name === 'flipTax').map(r => [r.text, r.from]), [['2% of the price (from our listing 12E)', '12E']]);
const closed = C.buildingRows(building, [unitOf('1A', 'Sold', { flipTax: '9% of the price', yearBuilt: 1900 }), unitOf('2A', 'Pitch', { flipTax: '8%' }), unitOf('3A', 'Archived', { stories: 3 })]);
check('buildingRows: a sold, archived or pitch listing is never read (only the Cheat Sheet\'s LIVE stages)', closed.reduce((a, s) => a.concat(s.rows.map(r => r.name)), []).filter(n => ['flipTax', 'yearBuilt', 'stories'].includes(n)), []);
const rent = C.buildingRows(building, [Object.assign(unitOf('5R', 'Live', { flipTax: '2%', maxFinancing: 80 }), { kind: 'rental', core: { unit: '5R', propertyType: 'Condo', flipTax: '2%', maxFinancing: 80, parking: 'Garage' } })]);
check('buildingRows: a rental has no flip tax or financing (the listing\'s own rules hold), its other building fields show', [list('Building costs', rent).filter(r => ['flipTax', 'maxFinancing'].includes(r.name)).length, list('About the building', rent).filter(r => ['propertyType', 'parking'].includes(r.name)).map(r => r.text)], [0, ['Condo', 'Garage']]);
check('buildingRows: a unit with no unit number is named by its label, then its slug', C.buildingRows(null, [{ slug: 's-1', label: 'Penthouse', stage: 'Live', core: { flipTax: '1%' } }, { slug: 's-2', stage: 'Live', core: { flipTax: '1%', unit: '' } }])[0].rows.filter(r => r.name === 'flipTax').map(r => r.text), ['1% (from our listing Penthouse)']);
check('buildingRows: no building, no listings: every building fact is "Not known yet"; a building with plain (unwrapped) values reads them too', [C.buildingRows(null, null).every(s => s.rows.every(r => r.blank)), list('Board and building rules', C.buildingRows({ facts: { petPolicy: 'Cats' } }, [])).filter(r => r.name === 'petPolicy').map(r => r.text)], [true, ['Cats']]);
check('buildingRows: the three pied-a-terre inputs are not rows here either', C.buildingRows(building, []).some(s => s.rows.some(r => ['totalShares', 'buildingTaxBase', 'taxYear'].includes(r.name))), false);

/* ---------- withPied: the pied-a-terre line has a place in Board and building rules ---------- */
const WP = C.withPied(C.sections(JOBS.coop), 'LINE');
check('withPied sets the line on Board and building rules, nothing else changes, the input is not touched', [WP.map(s => [s.title, s.pied || null]), C.sections(JOBS.coop).some(s => s.pied)], [[['Details', null], ['The money', null], ['Building costs', null], ['Board and building rules', 'LINE'], ['About the building', null], ['Keys and management', null]], false]);
check('withPied makes the section when the building has no rule rows, in its place in the order, half building, no rows', C.withPied(C.sections(JOBS.rental), 'LINE').map(s => [s.title, s.half, s.pied || null, s.rows.length > 0]),
  [['Details', 'apartment', null, true], ['The money', 'apartment', null, true], ['Board and building rules', 'building', 'LINE', false], ['About the building', 'building', null, true], ['Keys and management', 'building', null, true]]);
check('withPied with no line changes nothing; with no sections it makes the one section', [C.withPied(C.sections(JOBS.coop), '').length, C.withPied(C.sections(JOBS.coop), null).some(s => s.pied), C.withPied([], 'LINE').map(s => s.title)], [6, false, ['Board and building rules']]);

/* ---------- words ---------- */
const w = (name, value, core) => C.words(Object.assign({ name, kind: (F.FIELDS.find(f => f.name === name) || {}).kind }, { value }), core || {});
check('words: money, percent, baths with halves, sq ft, a 0 sq ft, lists, text', [w('price', 2250000), w('maxFinancing', 75), w('baths', 2, { halfBaths: 1 }), w('sqft', 1200), w('sqft', 0), w('views', ['Park', 'River']), w('buildingFeatures', ['Doorman', 'Gym']), w('keys', 'Doorman')],
  ['$2,250,000', '75%', '2 + 1 half', '1,200 sq ft', '', 'Park, River', 'Doorman\nGym', 'Doorman']);
check('words: the new facts read like their kinds (shares with commas, money with a dollar sign, a year as typed)', [w('totalShares', 45605), w('unitShares', 2350), w('buildingTaxBase', 19170000), w('taxYear', 2025)], ['45,605', '2,350', '$19,170,000', '2025']);
check('words: other numbers are unchanged (a year built has no comma)', [w('yearBuilt', 1931), w('floor', 4)], ['1931', '4']);
check('words: empty is nothing', [w('price', null), w('petPolicy', ''), w('views', [])], ['', '', '']);

/* ---------- the pied-a-terre figure: 225 E79's numbers, a made-up building ---------- */
const jobWith = (core, building) => ({ market: 'NYC', core: Object.assign({ propertyType: 'Co-op' }, core), building: building || null });
const P = (core, b) => { const j = jobWith(core, b); return C.piedATerre(j.core, j); };
const own = { unitShares: 2350, totalShares: 45605, buildingTaxBase: 19170000, taxYear: 2025 };
check('2,350 of 45,605 shares of $19,170,000 is $987,819, 5.15% of the building, for 2025', (p => [p.share, p.pctText, p.year, Math.round(p.pct * 10000) / 10000])(P(own)), [987819, '5.15%', '2025', 0.0515]);
check('the line reads Unit\'s share of the assessed value: $987,819 (5.15% of the shares), no year, no verdict', C.piedText(P(own)), 'Unit\'s share of the assessed value: $987,819 (5.15% of the shares)');
check('a missing year still gives the figure, with no year in the words', [P({ unitShares: 2350, totalShares: 45605, buildingTaxBase: 19170000 }).share, C.piedText(P({ unitShares: 2350, totalShares: 45605, buildingTaxBase: 19170000 }))], [987819, 'Unit\'s share of the assessed value: $987,819 (5.15% of the shares)']);
const bFacts = { facts: { totalShares: rec(45605), buildingTaxBase: rec(19170000), taxYear: rec(2025) } };
check('the building holds the three numbers, the unit its shares', (p => [p.share, p.year])(P({ unitShares: 2350 }, bFacts)), [987819, '2025']);
check('a building with shares and a unit without is null', P({}, bFacts), null);
check('the unit with shares and a building without is null', P({ unitShares: 2350 }, { facts: {} }), null);
check('any input missing, zero, negative or not a number is null', [P({ totalShares: 45605, buildingTaxBase: 1 }), P({ unitShares: 2350, buildingTaxBase: 1 }), P({ unitShares: 2350, totalShares: 45605 }),
  P(Object.assign({}, own, { totalShares: 0 })), P(Object.assign({}, own, { unitShares: 0 })), P(Object.assign({}, own, { buildingTaxBase: 0 })), P(Object.assign({}, own, { unitShares: -5 })), P(Object.assign({}, own, { unitShares: 'lots' }))], [null, null, null, null, null, null, null, null]);
check('numbers typed as text work too ("2,350", "$19,170,000")', P({ unitShares: '2,350', totalShares: '45,605', buildingTaxBase: '$19,170,000' }).share, 987819);
check('the unit\'s own total overrides the building\'s', P({ unitShares: 100, totalShares: 1000, buildingTaxBase: 1000000 }, bFacts).share, 100000);
check('an NJ house has none of it', C.piedATerre({ propertyType: 'Single family' }, { market: 'NJ', core: { propertyType: 'Single family' } }), null);

/* ---------- which jobs hold the four facts ---------- */
const FOUR = ['totalShares', 'buildingTaxBase', 'taxYear', 'unitShares'];
const has = r => F.fieldsFor(r).map(f => f.name).filter(n => FOUR.includes(n)).length;
check('an NYC co-op and condop get all four; an NJ house, an FL condo and an NYC condo get none', [has(jobWith({})), has(jobWith({ propertyType: 'Condop' })), has({ market: 'NJ', core: { propertyType: 'Single family' } }), has({ market: 'FL', core: { propertyType: 'Condo' } }), has({ market: 'NYC', core: { propertyType: 'Condo' } })], [4, 4, 0, 0, 0]);

/* ---------- the market switch ---------- */
check('GVC_MARKETS.cheatSheet is true for NYC only', [MK.cheatSheet('NYC'), MK.cheatSheet('NJ'), MK.cheatSheet('FL'), MK.cheatSheet('TX'), MK.cheatSheet(null), MK.cheatSheet(undefined)], [true, false, false, false, false, false]);

/* ---------- the picker ---------- */
const deal = (label, stage, market, extra) => Object.assign({ slug: label.toLowerCase().replace(/\W+/g, '-'), label, stage, market: market === undefined ? 'NYC' : market }, extra || {});
const ROWS = [deal('9 Zed Plaza 2A', 'Live'), deal('100 Alpha Court 4B', 'In contract'), deal('20 Alpha Court 1A', 'Prep'), deal('5 Mid St 3C', 'Accepted offer'),
  deal('1 Sold Row 1', 'Sold'), deal('2 Rented Row 2', 'Rented'), deal('3 Off Row 3', 'Off market'), deal('4 Archive Row 4', 'Archived'),
  deal('6 Pitch Pl', 'Pitch'), deal('7 Jersey Ave', 'Live', 'NJ'), deal('8 Palm Ln', 'Live', 'FL'), deal('10 Nowhere Rd', 'Live', null), deal('11 No Stage', null)];
check('pick: NYC deals Prep through In contract, by name (numbers in order), no pitches, NJ or FL', C.pick(ROWS).map(r => r.label), ['5 Mid St 3C', '9 Zed Plaza 2A', '20 Alpha Court 1A', '100 Alpha Court 4B']);
check('pick with the switch: the closed ones too, still NYC only, still no pitches', C.pick(ROWS, { closed: true }).map(r => r.label),
  ['1 Sold Row 1', '2 Rented Row 2', '3 Off Row 3', '4 Archive Row 4', '5 Mid St 3C', '9 Zed Plaza 2A', '20 Alpha Court 1A', '100 Alpha Court 4B']);
check('pick with the switch: a pitch we didn\'t win was never a listing', C.pick([{ slug: 'lost', stage: 'Archived', stage_source: 'Asana', market: 'NYC', milestones: {} }, { slug: 'kept', stage: 'Archived', stage_source: 'Matt', market: 'NYC', milestones: {} }], { closed: true }).map(r => r.slug), ['kept']);
check('pick keeps the rows themselves and does not reorder the input', [C.pick(ROWS)[0] === ROWS[3], ROWS[0].label], [true, '9 Zed Plaza 2A']);
check('pick of nothing is nothing', [C.pick(null), C.pick([]), C.pick([null])], [[], [], []]);
check('pick falls back to the slug when a deal has no label', C.pick([{ slug: 'b-slug', stage: 'Live', market: 'NYC' }, { slug: 'a-slug', stage: 'Live', market: 'NYC' }]).map(r => r.slug), ['a-slug', 'b-slug']);

/* the picker's two stage lists are a copy of workspace-data.js's: Pitch aside, every stage is in exactly one */
const ORDERED = ['Prep', 'Live', 'Accepted offer', 'In contract', 'Sold', 'Rented', 'Off market', 'Archived'];
const archivedByWS = ORDERED.filter(s => W.isArchived({ stage: s }));
check('GVC_WS calls Sold, Rented, Off market and Archived archived; Pitch is not one', [archivedByWS, W.isArchived({ stage: 'Pitch' })], [['Sold', 'Rented', 'Off market', 'Archived'], false]);
check('CLOSED is exactly the stages isArchived calls true', C.CLOSED.slice().sort(), archivedByWS.slice().sort());
check('LIVE is every other non-Pitch stage, in GVC_WS order', C.LIVE, ORDERED.filter(s => !W.isArchived({ stage: s })));
check('every GVC_WS stage but Pitch is in one list, none in both', [ORDERED.every(s => C.LIVE.includes(s) !== C.CLOSED.includes(s)), C.LIVE.includes('Pitch') || C.CLOSED.includes('Pitch')], [true, false]);
check('GVC_WS.STAGES is the eight stages in this order (so a new stage fails here)', W.STAGES, ORDERED);

/* the audit's fixes of 2026-12-22: "Not known yet" once, and the rent of a home for sale and for rent at once */
{
  const J = { id: 'x', kind: 'sale', stage: 'Live', market: 'NYC', label: '1 Example Pl 2B', core: { address: '1 Example Pl', unit: '2B', price: 900000 } };
  const secs = job => C.withRules(C.sections(job, {}), job), rules = s => s.filter(x => /rules/i.test(x.title || x.name || x.h || ''));
  check('no board or building rules known: the section says so once', rules(secs(J)).map(s => [s.none, (s.rows || []).length]), [['Not known yet', 0]]);
  check('one rule known: no such words', rules(secs(Object.assign({}, J, { core: Object.assign({ petPolicy: 'Cats only' }, J.core) }))).map(s => !!s.none), [false]);
  const all = job => JSON.stringify(C.sections(job, {}));
  check('for sale and for rent at once: the rent is a row', [all(Object.assign({}, J, { alsoRent: { rent: 4000, active: true } })).includes('$4,000 a month'), all(J).includes('a month')], [true, false]);
}

/* the monthly costs of 2026-12-27: what each kind of home prints, and never "$NaN" or "$0" */
{
  const job = (market, type, more, kind) => ({ id: 'x', kind: kind || 'sale', stage: 'Live', market, label: '1 Example Pl 2B', core: Object.assign({ address: '1 Example Pl', unit: '2B', propertyType: type, price: 900000 }, more) });
  const money = s => ((s.find(x => x.title === 'The money') || {}).rows || []).map(r => [r.label, r.text]);
  const print = j => money(C.sections(j, {})), screen = j => money(C.withRules(C.sections(j, {}), j));
  const ALL = { maintenance: 2100, commonCharges: '$1,250/mo', taxesMonthly: '980 a month' };
  check('costs: a co-op and a Condop pay maintenance alone (the taxes are inside it)', ['Co-op', 'Condop'].map(t => print(job('NYC', t, ALL))), [[['Maintenance', '$2,100']], [['Maintenance', '$2,100']]]);
  check('costs: a condo pays common charges and taxes, read from text too', print(job('NYC', 'Condo', ALL)), [['Common charges', '$1,250'], ['Taxes per month', '$980']]);
  check('costs: a New Jersey house has its taxes and an HOA, never maintenance', print(job('NJ', 'House', ALL)), [['HOA', '$1,250'], ['Taxes per month', '$980']]);
  check('costs: nobody filled them in: print leaves them off, the screen says so, only for the costs that home has', ['Co-op', 'Condop', 'Condo'].map(t => [print(job('NYC', t)), screen(job('NYC', t))]),
    [[[], [['Maintenance', 'Not known yet']]], [[], [['Maintenance', 'Not known yet']]], [[], [['Common charges', 'Not known yet'], ['Taxes per month', 'Not known yet']]]]);
  check('costs: one of a condo\'s two known: each in its place', screen(job('NYC', 'Condo', { taxesMonthly: 980 })), [['Common charges', 'Not known yet'], ['Taxes per month', '$980']]);
  check('costs: The money stays right after Details', C.withRules(C.sections(job('NYC', 'Condo'), {}), job('NYC', 'Condo')).map(s => s.title), ['Details', 'The money', 'Board and building rules', 'About the building']);
  check('costs: a type we don\'t know asks for none; a townhouse asks for its taxes, never common charges', ['Residential', 'Co-op, Condo', 'Townhouse'].map(t => screen(job('NYC', t))), [[], [], [['Taxes per month', 'Not known yet']]]);
  check('costs: a rental, and a home with no type yet, are not told off for them', [screen(job('NYC', 'Condo', {}, 'rental')), screen(job('NYC', null))], [[], []]);
  const w = v => C.words({ name: 'commonCharges', kind: 'money', value: v }, {});
  check('an amount: nothing, $0 and TBD are not known; other words stay as written', [0, '0', '$0', '', null, 'TBD', 'n/a', '-', NaN, -5, '$28,000/yr', 'Included', 'None', '1,250.5', '$1,250 per month'].map(w), ['', '', '', '', '', '', '', '', '', '', '$28,000/yr', 'Included', 'None', '$1,250.5', '$1,250']);
  check('beds: none is a studio, blank is blank', [0, '0', 1, null].map(v => C.words({ name: 'beds', kind: 'number', value: v }, {})), ['Studio', 'Studio', '1', '']);
}

if (failures.length) {
  console.log(pass + ' passed, ' + failures.length + ' failed\n');
  failures.forEach(f => console.log('  FAIL ' + f));
  process.exit(1);
}
console.log(pass + ' passed');
