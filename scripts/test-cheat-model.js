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
    { title: "The apartment", rows: [
      ["Price","$2,250,000",false],
      ["Beds","2",false],
      ["Baths","2 + 1 half",false],
      ["Outdoor sq ft","120 sq ft",false],
      ["Rooms","5",false],
      ["Floor","4",false],
      ["Exposures","North, East",false],
      ["Views","Park, River",false]
    ] },
    { title: "The money", rows: [
      ["Maintenance","$2,100.5",false],
      ["Taxes per month","$0",false],
      ["Max financing","75%",false],
      ["Flip tax","2% of the price",false],
      ["Assessment breakdown","Roof, $200 a month\nFacade, $150 a month",false],
      ["Utilities","Heat included",false]
    ] },
    { title: "Board and building rules", rows: [
      ["Pets","Cats and small dogs",false]
    ] },
    { title: "The building", rows: [
      ["Property type","Co-op",false],
      ["Year built","1931",false],
      ["Stories","14",false],
      ["Units in the building","120",false],
      ["Building features","Doorman\nGym",false]
    ] },
    { title: "Keys and management", rows: [
      ["Keys","Keys with the doorman",false],
      ["Management","Pat Manager, 212-555-0101",false],
      ["Notes","Roof deck closes at 10 pm",false],
      ["Open houses","Sun 1-3 pm",false]
    ] }
  ],
  'rental': [
    { title: "The apartment", rows: [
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
    { title: "The building", rows: [
      ["Property type","Condo",false],
      ["Parking","Garage, extra",false]
    ] },
    { title: "Keys and management", rows: [
      ["Keys","Lockbox",false]
    ] }
  ],
  'bare': [

  ],
  'coop+blanks': [
    { title: "The apartment", rows: [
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
      ["Ceiling height","",true]
    ] },
    { title: "The money", rows: [
      ["Maintenance","$2,100.5",false],
      ["Taxes per month","$0",false],
      ["Max financing","75%",false],
      ["Flip tax","2% of the price",false],
      ["Assessments","",true],
      ["Assessment breakdown","Roof, $200 a month\nFacade, $150 a month",false],
      ["Assessment for","",true],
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
      ["Move-in fees","",true]
    ] },
    { title: "The building", rows: [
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
      ["Notes","Roof deck closes at 10 pm",false],
      ["Open houses","Sun 1-3 pm",false]
    ] }
  ],
  'rental+blanks': [
    { title: "The apartment", rows: [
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
      ["Ceiling height","10 ft",false]
    ] },
    { title: "The money", rows: [
      ["Common charges","$900",false],
      ["Taxes per month","",true],
      ["Assessments","",true],
      ["Assessment breakdown","",true],
      ["Assessment for","",true],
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
      ["Move-in fees","",true]
    ] },
    { title: "The building", rows: [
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
      ["Notes","",true],
      ["Open houses","",true]
    ] }
  ],
  'bare+blanks': [
    { title: "The apartment", rows: [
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
      ["Ceiling height","",true]
    ] },
    { title: "The money", rows: [
      ["Maintenance","",true],
      ["Common charges","",true],
      ["Taxes per month","",true],
      ["Max financing","",true],
      ["Flip tax","",true],
      ["Assessments","",true],
      ["Assessment breakdown","",true],
      ["Assessment for","",true],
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
      ["Move-in fees","",true]
    ] },
    { title: "The building", rows: [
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
      ["Notes","",true],
      ["Open houses","",true]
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
check('the section list is the five the tool had', C.SECTIONS.map(s => s.title), ['The apartment', 'The money', 'Board and building rules', 'The building', 'Keys and management']);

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

if (failures.length) {
  console.log(pass + ' passed, ' + failures.length + ' failed\n');
  failures.forEach(f => console.log('  FAIL ' + f));
  process.exit(1);
}
console.log(pass + ' passed');
