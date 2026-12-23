/* ============================================================
   Tests for assets/js/sheet-job.js: a job's facts laid onto the Showsheet,
   the sheet's edits turned back into job changes, and what a build records.
   Made-up rows only.

     node scripts/test-sheet-job.js
   ============================================================ */
'use strict';

const S = require('../assets/js/sheet-job.js');

let pass = 0;
const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}

const rec = (value, source, by) => ({ value, source: source || 'DE', bySource: by || { [source || 'DE']: value } });
function job(over) {
  const core = Object.assign({ address: '100 Example St', unit: '4A' }, over.core || {});
  const facts = {};
  Object.keys(over.facts || {}).forEach(k => { facts[k] = rec(over.facts[k]); core[k] = over.facts[k]; });
  core.facts = Object.assign(facts, over.rawFacts || {});
  return Object.assign({ id: 'p1', slug: 'x', kind: 'sale', market: 'NYC', version: 3, core, de: over.de || {} }, over.row || {});
}
const blank = () => ({ ownership: 'co-op', market: 'nyc', kind: 'sale', address: '', unit: '', neighborhood: '', borough: 'Manhattan', positioning: '',
  listingUrl: '', price: '', beds: '', baths: '', maintenance: '', commonCharges: '', taxesMonthly: '', maxFinancing: '', assessments: '', flipTax: '',
  capitalContributions: '', taxDeductible: '', sqft: '', lotSize: '', parking: '', propertyType: '',
  building: { builtYear: '', architect: '', stories: '', residences: '', service: '', policy: '', amenities: [] },
  residence: { exposures: '', outdoor: '', ceiling: '', climate: '', features: [] }, agentIds: ['x'], paper: 'a5', bleed: false });

/* ---------- small pieces ---------- */
check('marketKey', ['NYC', 'NJ', 'FL', '', null].map(S.marketKey), ['nyc', 'nj', 'fl', 'nyc', 'nyc']);
check('ownershipOf', ['Co-op', 'Condo', 'Condop', 'Townhouse', 'Single family', 'Other'].map(t => S.ownershipOf(job({ core: { propertyType: t } }))),
  ['co-op', 'condo', 'condo', 'house', 'house', 'house']);
check('ownershipOf: none in NYC', S.ownershipOf(job({})), null);
check('ownershipOf: none in NJ is a house', S.ownershipOf(job({ row: { market: 'NJ' } })), 'house');
check('listingUrlOf: core first', S.listingUrlOf(job({ core: { listingUrl: 'https://www.elliman.com/a/1' }, de: { listingUrl: 'https://www.elliman.com/b/2' } })), 'https://www.elliman.com/a/1');
check('listingUrlOf: DE snapshot', S.listingUrlOf(job({ de: { listingUrl: 'https://www.elliman.com/b/2' } })), 'https://www.elliman.com/b/2');
check('listingUrlOf: not https', S.listingUrlOf(job({ core: { listingUrl: 'javascript:alert(1)' } })), null);
check('agentsOf confirmed', S.agentsOf(job({ core: { agentIds: ['a', 'b'], suggestedAgentIds: ['c'] } })), { ids: ['a', 'b'], confirmed: true });
check('agentsOf suggested', S.agentsOf(job({ core: { suggestedAgentIds: ['c'] } })), { ids: ['c'], confirmed: false });

/* ---------- FIELDS ---------- */
const coop = job({ core: { propertyType: 'Co-op' }, facts: { price: 2250000, beds: 3, baths: 2, maintenance: 4200, maxFinancing: 80, flipTax: '2%' } });
const fc = S.FIELDS(coop);
check('NYC co-op prints maintenance, financing, flip tax', ['maintenance', 'maxFinancing', 'flipTax'].every(n => fc.includes(n)), true);
check('NYC co-op: no taxes, no sq ft', ['taxesMonthly', 'sqft', 'lotSize', 'commonCharges'].filter(n => fc.includes(n)), []);
const njHouse = job({ row: { market: 'NJ' }, core: { propertyType: 'Single family', city: 'Testville', address: '12 Sample Lane', unit: '' },
  facts: { price: 1850000, beds: 4, baths: 3, halfBaths: 1, taxesMonthly: 1200, commonCharges: 150, lotSize: '0.5 acre', sqft: 2800, parking: '2-car garage' } });
const fn = S.FIELDS(njHouse);
check('NJ house prints sq ft, lot, taxes, HOA, parking, city', ['sqft', 'lotSize', 'taxesMonthly', 'commonCharges', 'parking', 'city'].every(n => fn.includes(n)), true);
check('NJ house: no co-op lines', ['maintenance', 'maxFinancing', 'flipTax'].filter(n => fn.includes(n)), []);
const rental = job({ row: { kind: 'rental' }, core: { propertyType: 'Condo' }, facts: { rent: 5000, beds: 1, baths: 1 } });
check('rental prints rent, no price, no carrying lines', [S.FIELDS(rental).includes('rent'), S.FIELDS(rental).includes('price'), S.FIELDS(rental).includes('commonCharges')], [true, false, false]);

/* ---------- fill ---------- */
const a = S.fill(blank(), coop, {}).state;
check('co-op fill', [a.market, a.ownership, a.address, a.unit, a.price, a.beds, a.baths, a.maintenance, a.maxFinancing, a.flipTax, a.taxesMonthly],
  ['nyc', 'co-op', '100 Example Street', '4A', '$2,250,000', '3', '2', '$4,200', '80%', '2%', '']);
check('a New York street is written out on the sheet, the unit as it is; New Jersey\'s stays', [S.fill(blank(), job({ core: { address: '999 E57', unit: '3H' } }), {}).state, S.fill(blank(), job({ core: { address: '9 Example Ave' }, row: { market: 'NJ' } }), {}).state].map(s => [s.address, s.unit]),
  [['999 East 57th Street', '3H'], ['9 Example Ave', '4A']]);
check('no agent on the job is none on the sheet, whatever a saved sheet held', S.fill(blank(), job({}), {}).state.agentIds, []);
const condo = job({ core: { propertyType: 'Condo', neighborhood: 'Testville' }, facts: { price: 3100000, commonCharges: 2100, taxesMonthly: 1900 } });
const b = S.fill(blank(), condo, {}).state;
check('NYC condo fill', [b.ownership, b.commonCharges, b.taxesMonthly, b.neighborhood], ['condo', '$2,100', '$1,900', 'Testville']);
/* a Condop keeps the condo's button, and prints its maintenance and max financing (Matt, 2026-12-21 and 22: 401 E89 - 18/19E) */
['Condop', 'Cond-op'].forEach(t => {
  const row = job({ core: { propertyType: t }, facts: { price: 1000000, maintenance: 3000, maxFinancing: 80 } }), s = S.fill(blank(), row, {}).state;
  check(t + ': maintenance and max financing are filled and are printed facts', [s.ownership, s.maintenance, S.FIELDS(row, 'condo').includes('maintenance'), s.maxFinancing, S.FIELDS(row, 'condo').includes('maxFinancing')], ['condo', '$3,000', true, '80%', true]);
});
check('a Cond-op typed beside other values is a Condop all the same', (s => [s.ownership, s.maintenance, s.maxFinancing])(S.fill(Object.assign(blank(), { ownership: 'co-op' }), job({ core: { propertyType: 'Cond-op, Residential, Resale' }, facts: { maintenance: 3000, maxFinancing: 80 } }), {}).state), ['condo', '$3,000', '80%']);
check('max financing: a condo has none on its sheet, nor a Florida Condop, nor a Condop set to New Construction', [[job({ core: { propertyType: 'Condo' }, facts: { maxFinancing: 80 } })], [job({ row: { market: 'FL' }, core: { propertyType: 'Condop' }, facts: { maxFinancing: 80 } })], [job({ core: { propertyType: 'Condop' }, facts: { maxFinancing: 80 } }), 'new-con']]
  .map(([x, own]) => [own ? '' : S.fill(blank(), x, {}).state.maxFinancing, S.FIELDS(x, own).includes('maxFinancing')]), [['', false], ['', false], ['', false]]);
check('Condop: read without listing.js, which the Overview does not load', (() => { const src = require('fs').readFileSync(require.resolve('../assets/js/sheet-job.js'), 'utf8'), w = { GVC_FACTS: require('../assets/js/job-facts.js'), GVC_MARKETS: require('../assets/js/markets.js'), GVC_DRIVE_RULES: require('../assets/js/drive-rules.js') };
  new Function('window', 'globalThis', 'module', src)(w, w, undefined); return w.GVC_SHEETJOB.FIELDS(job({ core: { propertyType: 'Cond-op' } })).includes('maintenance'); })(), true);
check('Condop: its taxes are inside the maintenance, as a co-op\'s are: neither they nor common charges print', (s => [s.maintenance, s.commonCharges, s.taxesMonthly])(S.fill(blank(), job({ core: { propertyType: 'Condop' }, facts: { maintenance: 3000, commonCharges: 100, taxesMonthly: 200 } }), {}).state), ['$3,000', '', '']);
check('a condo and a Condop rental: no maintenance; a Florida Condop: its own', [job({ core: { propertyType: 'Condo' }, facts: { maintenance: 3000 } }), job({ row: { market: 'FL' }, core: { propertyType: 'Condop' }, facts: { maintenance: 3000 } }), job({ row: { kind: 'rental' }, core: { propertyType: 'Condop' }, facts: { maintenance: 3000 } })]
  .map(x => [S.fill(blank(), x, {}).state.maintenance, S.FIELDS(x).includes('maintenance')]), [['', false], ['$3,000', true], ['', false]]);
const r = S.fill(blank(), rental, {}).state;
check('rental fill: rent in the price line', [r.kind, r.price, r.ownership], ['rental', '$5,000', 'condo']);
const n = S.fill(blank(), njHouse, {}).state;
check('NJ house fill', [n.market, n.ownership, n.propertyType, n.neighborhood, n.sqft, n.lotSize, n.parking, n.baths, n.taxesMonthly, n.commonCharges],
  ['nj', 'house', 'Single family', 'Testville', '2800', '0.5 acre', '2-car garage', '3.5', '$1,200', '$150']);
const njCondo = S.fill(blank(), job({ row: { market: 'NJ' }, core: { propertyType: 'Condo', city: 'Testville' }, facts: { commonCharges: 600 } }), {}).state;
check('NJ condo', [njCondo.market, njCondo.ownership, njCondo.commonCharges], ['nj', 'condo', '$600']);
const fl = S.fill(blank(), job({ row: { market: 'FL' }, core: { propertyType: 'Condo', city: 'Sampleton' }, facts: { price: 990000 } }), {}).state;
check('FL condo', [fl.market, fl.ownership, fl.neighborhood, fl.price], ['fl', 'condo', 'Sampleton', '$990,000']);
check('unknown type in NYC keeps the sheet\'s ownership', S.fill(Object.assign(blank(), { ownership: 'condo' }), job({}), {}).state.ownership, 'condo');
check('fill does not change its input', (() => { const s = blank(); S.fill(s, coop, {}); return s.price; })(), '');
const hd = S.fill(blank(), job({ facts: { headline: 'Light-filled corner classic' } }), {}).state;
check('headline is the lede', hd.positioning, 'Light-filled corner classic');
check('no headline keeps the sheet\'s lede', S.fill(Object.assign(blank(), { positioning: 'Mine' }), job({}), {}).state.positioning, 'Mine');
check('year built', S.fill(blank(), job({ facts: { yearBuilt: 1929 } }), {}).state.building.builtYear, '1929');
check('listing link and agents', (() => { const s = S.fill(blank(), job({ core: { agentIds: ['a'] }, de: { listingUrl: 'https://www.elliman.com/x/9' } }), {}).state; return [s.listingUrl, s.agentIds]; })(),
  ['https://www.elliman.com/x/9', ['a']]);

const lists = job({ facts: { buildingFeatures: ['Pre-war', 'Full-time doorman'], interiorFeatures: ['South exposure', 'Wood floors'] } });
const l1 = S.fill(blank(), lists, {});
check('lists go through the reader rules', [l1.state.building.service, l1.state.building.amenities, l1.state.residence.exposures, l1.state.residence.features],
  ['Full-time doorman', ['Pre-war'], 'South exposure', ['Wood floors']]);
check('lists redone when nothing was built', l1.redone, ['building', 'residence']);
const saved = Object.assign(blank(), { building: Object.assign(blank().building, { service: 'My words' }), residence: Object.assign(blank().residence, { features: ['Mine'] }) });
const l2 = S.fill(saved, lists, { previous: { facts: { buildingFeatures: ['Pre-war', 'Full-time doorman'], interiorFeatures: ['South exposure', 'Wood floors'] } } });
check('same lists as last build: wording kept', [l2.state.building.service, l2.state.residence.features, l2.redone], ['My words', ['Mine'], []]);
const l3 = S.fill(saved, lists, { previous: { facts: { buildingFeatures: ['Pre-war'], interiorFeatures: ['South exposure', 'Wood floors'] } } });
check('building list changed: wording typed by hand is kept, and said', [l3.state.building.service, l3.redone, l3.kept], ['My words', [], ['building']]);
{
const madeBy = Object.assign(blank(), { building: Object.assign(blank().building, { amenities: ['Pre-war'] }), residence: Object.assign(blank().residence, { features: ['Mine'] }) });
const l4 = S.fill(madeBy, lists, { previous: { facts: { buildingFeatures: ['Pre-war'], interiorFeatures: ['South exposure', 'Wood floors'] } } });
check('building list changed, section still as the old list made it: only that section redone', [l4.state.building.service, l4.state.residence.features, l4.redone, l4.kept], ['Full-time doorman', ['Mine'], ['building'], []]);
const l5 = S.fill(saved, lists, { previous: { facts: { buildingFeatures: null, interiorFeatures: null } } });
check('a details doc brings lists for the first time: the saved wording stays (120 E75 - 1C)', [l5.state.building.service, l5.state.residence.features, l5.redone], ['My words', ['Mine'], []]);
const first = S.fill(blank(), lists, { previous: { facts: { buildingFeatures: null, interiorFeatures: null } } });
check('lists for the first time on an empty sheet: filled', first.redone, ['building', 'residence']);

/* ---------- a figure left off the sheet ---------- */
const lo = S.fill(blank(), coop, {}).state;
check('nothing left off a sheet just filled', S.leftOut(lo, coop), []);
lo.maintenance = ''; lo.flipTax = '';
check('left off: only the figures the job holds and the sheet blanks', S.leftOut(lo, coop).sort(), ['flipTax', 'maintenance']);
const back = S.fill(lo, coop, { leftOut: ['maintenance'] }).state;
check('left off stays off when the sheet opens again; the rest comes back', [back.maintenance, !!back.flipTax], ['', true]);
const by = job({ facts: { buildingFeatures: ['Built 1929', 'Full-time doorman', '12 stories'] } });
check('an untouched sheet asks for no change, a year built in the list included', S.factEdits(S.fill(blank(), by, {}).state, by).edits, []);
check('left off is no change to the job', S.factEdits(back, coop).edits, []);
}
check('no list on the job: saved section stays', S.fill(saved, job({}), {}).state.building.service, 'My words');

/* ---------- photos and floorplan ---------- */
check('photosOf: hero and order', S.photosOf(job({ row: { photo_hero: 'Photos/Edited/03.jpg', photo_order: ['Photos/Edited/01.jpg', 'Photos/Edited/03.jpg', 'Photos/Edited/02.jpg'] } }), null),
  { front: 'Photos/Edited/03.jpg', back: 'Photos/Edited/01.jpg', tray: ['Photos/Edited/01.jpg', 'Photos/Edited/03.jpg', 'Photos/Edited/02.jpg'] });
check('photosOf: order only', S.photosOf(job({ row: { photo_order: ['P/2.jpg', 'P/1.jpg'] } }), null), { front: 'P/2.jpg', back: 'P/1.jpg', tray: ['P/2.jpg', 'P/1.jpg'] });
check('photosOf: nothing picked, the usable photos in the order given', S.photosOf(job({}), ['Photos/Edited/b.jpg', 'Photos/Edited/a.jpg']),
  { front: 'Photos/Edited/b.jpg', back: 'Photos/Edited/a.jpg', tray: ['Photos/Edited/b.jpg', 'Photos/Edited/a.jpg'] });
check('photosOf: at most 12', S.photosOf(job({}), Array.from({ length: 15 }, (x, i) => 'P/' + i + '.jpg')).tray.length, 12);
{
  const H = require('../assets/js/folder-health.js');
  const fl = n => ({ name: n, kind: 'file' }), dr = (n, c) => ({ name: n, kind: 'directory', children: c });
  const h = H.health(dr('x', [dr('Photos', [dr('6 Selects', [fl('s2.jpg'), fl('s1.jpg')]), dr('5 Finals', [fl('f1.jpg'), fl('f2.jpg'), fl('f3.jpg')]),
    dr('2 Edits', [1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => fl('e' + n + '.jpg')))])]), { market: 'NYC' });
  const h12 = H.health(dr('x', [dr('Photos', [dr('Edited', [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(n => fl('Photo-' + n + '.jpg')))])]), { market: 'NYC' });
  const t12 = S.photosOf(job({}), h12.pieces.photos.map(f => f.path));
  check('photosOf: -1 to -12, nothing picked: the order as before (front -1, back -10)', [t12.front, t12.back], ['Photos/Edited/Photo-1.jpg', 'Photos/Edited/Photo-10.jpg']);
  check('photosOf: Selects then Finals, no Edits', S.photosOf(job({}), h.pieces.photos.map(f => f.path)).tray,
    ['Photos/6 Selects/s1.jpg', 'Photos/6 Selects/s2.jpg', 'Photos/5 Finals/f1.jpg', 'Photos/5 Finals/f2.jpg', 'Photos/5 Finals/f3.jpg']);
}
check('photosOf: nothing picked, Drive unknown', S.photosOf(job({}), null), null);
check('photosOf: hero alone joins the tray', S.photosOf(job({ row: { photo_hero: 'P/9.jpg' } }), ['P/1.jpg']), { front: 'P/9.jpg', back: 'P/1.jpg', tray: ['P/9.jpg', 'P/1.jpg'] });
check('photosOf: one photo, no back', S.photosOf(job({}), ['P/1.jpg']), { front: 'P/1.jpg', back: null, tray: ['P/1.jpg'] });

const fp = [
  { path: 'Floorplan/v1/Unit 4A v1.jpg', name: 'Unit 4A v1.jpg', modified: '2026-09-01' },
  { path: 'Floorplan/v2/Unit 4A v2.jpg', name: 'Unit 4A v2.jpg', modified: '2026-10-01' },
  { path: 'Floorplan/v2/Unit 4A v2 unbranded.png', name: 'Unit 4A v2 unbranded.png', modified: '2026-10-02' },
  { path: 'Floorplan/v3/Unit 4A v3.pdf', name: 'Unit 4A v3.pdf', modified: '2026-10-05' },
  { path: 'Floorplan/v3/Unit 4A v3.ai', name: 'Unit 4A v3.ai', modified: '2026-10-05' },
  { path: 'Floorplan/v2/Unit 4A v2 alt.jpg', name: 'Unit 4A v2 alt.jpg', modified: '2026-10-09' },
  { path: 'Floorplan/source/trace.jpg', name: 'trace.jpg', modified: '2026-10-09' }
];
check('pickFloorplan: newest version with an image, branded first', S.pickFloorplan(fp), { version: 2, render: 'branded', path: 'Floorplan/v2/Unit 4A v2.jpg', modified: '2026-10-01' });
check('pickFloorplan: unbranded when no branded', S.pickFloorplan(fp.slice(2, 3)), { version: 2, render: 'unbranded', path: 'Floorplan/v2/Unit 4A v2 unbranded.png', modified: '2026-10-02' });
check('pickFloorplan: PDF only gives nothing', S.pickFloorplan(fp.slice(3, 5)), null);
check('pickFloorplan: nothing', S.pickFloorplan([]), null);
/* the standard Unbranded/ plan (floorplan process): it wins over any hand-made version */
const std = [
  { path: 'Floorplan/v4/x v4.jpg', name: 'x v4.jpg', modified: '2026-10-20' },
  { path: 'Floorplan/Unbranded/333 E43 417 v5.png', name: '333 E43 417 v5.png', modified: '2026-10-26' },
  { path: 'Floorplan/Unbranded/333 E43 417 v5.svg', name: '333 E43 417 v5.svg', modified: '2026-10-25' },
  { path: 'Floorplan/Branded/333 E43 417 v5.svg', name: '333 E43 417 v5.svg', modified: '2026-10-26' },
  { path: 'Floorplan/Design/333 E43 417 v9.png', name: '333 E43 417 v9.png', modified: '2026-10-26' }
];
const stdPick = S.pickFloorplan(std);
check('standard plan wins over a higher hand-made version', stdPick && [stdPick.path, stdPick.render, stdPick.version], ['Floorplan/Unbranded/333 E43 417 v5.svg', 'unbranded', 5]);
check('standard plan wins even when the hand-made one is newer', (S.pickFloorplan([{ path: 'Floorplan/v7/x v7.jpg', name: 'x v7.jpg' }].concat(std.slice(1, 3))) || {}).path, 'Floorplan/Unbranded/333 E43 417 v5.svg');
check('Design files are never picked', S.pickFloorplan([{ path: 'Floorplan/Design/cubicasa.png', name: 'cubicasa.png', modified: '2026-10-26' }]), null);
check('Design files never beat an old version', (S.pickFloorplan(fp.concat([{ path: 'Floorplan/Design/ref v9.jpg', name: 'ref v9.jpg' }])) || {}).path, 'Floorplan/v2/Unit 4A v2.jpg');
check('standard: the highest Unbranded version', (S.pickFloorplan([{ path: 'Floorplan/Unbranded/x v2.svg', name: 'x v2.svg' }, { path: 'Floorplan/Unbranded/x v3.png', name: 'x v3.png' }]) || {}).path, 'Floorplan/Unbranded/x v3.png');
check('an alternate joined by an underscore is never picked (225 E79 PHA)', (S.pickFloorplan([
  { path: 'Floorplans/225E79 PHA_FP v2.jpg', name: '225E79 PHA_FP v2.jpg', modified: '2026-11-02T10:14:00Z' },
  { path: 'Floorplans/225E79 PHA_Alternate v2.jpg', name: '225E79 PHA_Alternate v2.jpg', modified: '2026-11-02T10:15:00Z' }]) || {}).path, 'Floorplans/225E79 PHA_FP v2.jpg');
check('a word that only contains alt is still a plan', (S.pickFloorplan([{ path: 'Floorplan/Halton v2.jpg', name: 'Halton v2.jpg' }]) || {}).path, 'Floorplan/Halton v2.jpg');
check('svg is an image the picker takes', (S.pickFloorplan([{ path: 'Floorplan/v2/x v2.svg', name: 'x v2.svg' }]) || {}).path, 'Floorplan/v2/x v2.svg');
check('planPlace: the subfolder under the floorplan folder',
  ['Floorplan/Unbranded/x v5.svg', 'Floor plans/BRANDED/x.png', 'Floorplan/Design/plan.json', 'Floorplan/Design/archive/x v1.svg', 'Floorplan/v2/x.jpg', 'Floorplan/Unbranded', 'Floorplan/x Unbranded.jpg', '', null, 'Floorplan/v2/Unbranded/x.jpg'].map(p => S.planPlace && S.planPlace(p)),
  ['unbranded', 'branded', 'design', 'design', null, null, null, null, null, null]);
check('planPlace: a backslash path too', ['Floorplan\\Unbranded\\x v5.svg', 'Floor Plan\\Design\\plan.json'].map(S.planPlace), ['unbranded', 'design']);
check('a "Floor Plan" folder: its standard plan is picked', (S.pickFloorplan([{ path: 'Floor Plan/v2/x v2.jpg', name: 'x v2.jpg' }, { path: 'Floor Plan/Unbranded/x v1.svg', name: 'x v1.svg' }]) || {}).path, 'Floor Plan/Unbranded/x v1.svg');

/* ---------- edits back to the job ---------- */
const filled = S.fill(blank(), coop, {}).state;
check('no edits when untouched', S.factEdits(filled, coop), { edits: [], errors: [] });
/* decision 42: the job's Elliman and Asana facts are read-only on the sheet (every fact of `coop` is an Elliman record) */
const coopLinked = Object.assign({}, coop, { de_listing_id: 'L-1' });
const askElliman = n => n + ' comes from Elliman. Change it there first; the sheet shows the job\'s value.';
const askAsana = n => n + ' comes from Asana. Change it there first; the sheet shows the job\'s value.';
const e1 = S.factEdits(Object.assign({}, filled, { price: '$2.1M' }), coopLinked);
check('factEdits: price typed on an Elliman-linked job is the error, never an edit', e1, { edits: [], errors: [{ field: 'price', error: askElliman('Price') }] });
check('factEdits: price typed on a job with no Elliman link says Asana', S.factEdits(Object.assign({}, filled, { price: '$2.1M' }), coop).errors, [{ field: 'price', error: askAsana('Price') }]);
const e2 = S.factEdits(Object.assign({}, filled, { price: 'Call for price' }), coopLinked);
check('factEdits: a locked price typed as words says where to change it', [e2.edits, e2.errors.map(x => x.field)], [[], ['price']]);
const e3 = S.factEdits(Object.assign({}, filled, { baths: '3.5' }), coopLinked);
check('factEdits: baths 3.5 on a locked job is an error on baths', [e3.edits, e3.errors], [[], [{ field: 'baths', error: askElliman('Baths') }]]);
check('factEdits: beds and sq ft are locked too', [S.factEdits(Object.assign({}, filled, { beds: '4' }), coopLinked).errors.map(x => x.field), S.factEdits(Object.assign({}, S.fill(blank(), njHouse, {}).state, { sqft: '3000' }), njHouse).errors.map(x => x.field)], [['beds'], ['sqft']]);
check('lockOf: the seven only, by the job\'s facts', [S.lockOf(coop, 'price').home, S.lockOf(coopLinked, 'price').home, S.lockOf(coopLinked, 'description'), S.lockOf(coop, 'maintenance'), S.lockOf(coop, 'rent')], ['Asana', 'Elliman', null, null, null]);
/* a library-only job: the facts only the library holds (form entries) stay editable, the parse coverage lives here */
const libJob = job({ core: { propertyType: 'Co-op' }, facts: { price: 2250000, beds: 3, baths: 2, maintenance: 4200 } });
Object.keys(libJob.core.facts).forEach(k => { libJob.core.facts[k] = { value: libJob.core[k], source: 'form', bySource: { form: libJob.core[k] } }; });
const libFilled = S.fill(blank(), libJob, {}).state;
const lp1 = S.factEdits(Object.assign({}, libFilled, { price: '$2.1M' }), libJob);
check('library-only: factEdits parse: price', lp1, { edits: [{ field: 'price', from: 2250000, to: 2100000 }], errors: [] });
check('library-only: price in other forms', S.factEdits(Object.assign({}, libFilled, { price: '2,200,000' }), libJob).edits, [{ field: 'price', from: 2250000, to: 2200000 }]);
check('library-only: words refused with the parse error', S.factEdits(Object.assign({}, libFilled, { price: 'Call for price' }), libJob).errors.map(x => x.field), ['price']);
check('library-only: half bath', S.factEdits(Object.assign({}, libFilled, { baths: '3.5' }), libJob).edits, [{ field: 'baths', from: 2, to: 3 }, { field: 'halfBaths', from: null, to: 1 }]);
check('same value retyped is no edit', S.factEdits(Object.assign({}, filled, { price: '2250000', maintenance: '4,200' }), coop).edits, []);
check('address and unit never', S.factEdits(Object.assign({}, filled, { address: '1 Other St', unit: '9Z' }), coop).edits, []);
check('emptied field is no edit', S.factEdits(Object.assign({}, filled, { maintenance: '' }), coop).edits, []);
check('maintenance with /mo', S.factEdits(Object.assign({}, filled, { maintenance: '$4,400/mo' }), coop).edits, [{ field: 'maintenance', from: 4200, to: 4400 }]);
check('max financing with %', S.factEdits(Object.assign({}, filled, { maxFinancing: '75%' }), coop).edits, [{ field: 'maxFinancing', from: 80, to: 75 }]);
check('lede to headline', S.factEdits(Object.assign({}, filled, { positioning: 'New lede' }), coop).edits, [{ field: 'headline', from: null, to: 'New lede' }]);
check('built wording is not a year: no edit', S.factEdits(Object.assign({}, filled, { building: Object.assign({}, filled.building, { builtYear: '1929, renovated 2005' }) }), coop).edits, []);
const nf = S.fill(blank(), njHouse, {}).state;
check('NJ town shown from city is no neighbourhood edit', S.factEdits(nf, njHouse).edits, []);
check('rental edits rent', S.factEdits(Object.assign({}, S.fill(blank(), rental, {}).state, { price: '5,200' }), rental).edits, [{ field: 'rent', from: 5000, to: 5200 }]);

const priceEdit = [{ field: 'price', from: 2250000, to: 2100000 }];
const ap = S.applyEdits(coop, priceEdit, { noRebuild: {} });
check('applyEdits: a read-only fact\'s edit is a form entry; Elliman\'s value shows and core keeps it', [ap.set.core.price, ap.set.core.facts.price],
  [2250000, { value: 2250000, source: 'DE', bySource: { DE: 2250000, form: 2100000 } }]);
check('applyEdits: no Matt entry on a read-only fact', 'Matt' in ap.set.core.facts.price.bySource, false);
const lo = S.applyEdits(job({ core: { propertyType: 'Co-op' }, facts: { price: 2250000 } }), [{ field: 'sqft', from: null, to: 1500 }], {});
check('applyEdits: a library-only sqft edit is a form entry, core is the edit', [lo.set.core.sqft, lo.set.core.facts.sqft], [1500, { value: 1500, source: 'form', bySource: { form: 1500 } }]);
const dz = S.applyEdits(job({ facts: { sqft: 0 } }), [{ field: 'sqft', from: null, to: 1500 }], {});
check('applyEdits: a DE-0 sq ft record plus a form edit: core is 1500', [dz.set.core.sqft, 'Matt' in dz.set.core.facts.sqft.bySource], [1500, false]);
const yb = S.applyEdits(job({ facts: { yearBuilt: 1990 } }), [{ field: 'yearBuilt', from: 1990, to: 1950 }], {});
check('applyEdits: yearBuilt over a record is still Matt', [yb.set.core.yearBuilt, yb.set.core.facts.yearBuilt.source], [1950, 'Matt']);
const yl = S.applyEdits(job({ core: {} }), [{ field: 'yearBuilt', from: null, to: 1950 }], {});
check('applyEdits: yearBuilt with no record is legacy', [yl.set.core.yearBuilt, yl.set.core.facts.yearBuilt.source], [1950, 'legacy']);
check('applyEdits: change row', ap.changes, [{ field: 'price', old_value: 2250000, new_value: 2100000, note: 'on the Showsheet', no_rebuild: false }]);
check('applyEdits: typo tick', S.applyEdits(coop, priceEdit, { noRebuild: { price: true } }).changes[0].no_rebuild, true);
check('applyEdits leaves the row alone', coop.core.price, 2250000);

const hb = job({ facts: { baths: 2, halfBaths: 1 } });
hb.core.facts.halfBaths = { value: 1, source: 'Matt', bySource: { Matt: 1 } };
const hbLib = job({ facts: { baths: 2, halfBaths: 1 } });   // library-only: no Elliman or Asana entry
Object.keys(hbLib.core.facts).forEach(k => { hbLib.core.facts[k] = { value: hbLib.core[k], source: 'form', bySource: { form: hbLib.core[k] } }; });
hbLib.core.facts.halfBaths = { value: 1, source: 'Matt', bySource: { Matt: 1 } };
const hbEd = S.factEdits(Object.assign({}, S.fill(blank(), hbLib, {}).state, { baths: '3' }), hbLib);
check('removing a half bath is an edit to null', hbEd.edits, [{ field: 'baths', from: 2, to: 3 }, { field: 'halfBaths', from: 1, to: null }]);
check('…but on a locked job (Elliman baths) it is the error', S.factEdits(Object.assign({}, S.fill(blank(), hb, {}).state, { baths: '3' }), hb).errors.map(x => x.field), ['baths']);
const hbAp = S.applyEdits(hbLib, hbEd.edits, {});
check('…and it sticks', [hbAp.set.core.facts.halfBaths, hbAp.set.core.halfBaths], [undefined, null]);
check('decimal baths from DE are not doubled', S.fill(blank(), job({ facts: { baths: 2.5, halfBaths: 1 } }), {}).state.baths, '2.5');
check('https link on DE wins over a bad core link', S.listingUrlOf(job({ core: { listingUrl: 'http://x.example' }, de: { listingUrl: 'https://www.elliman.com/y/3' } })), 'https://www.elliman.com/y/3');
check('NYC with only a city: the chip and FIELDS agree', [S.fill(blank(), job({ core: { city: 'Brooklyn' } }), {}).state.neighborhood, S.FIELDS(job({ core: { city: 'Brooklyn' } })).includes('city')], ['Brooklyn', true]);
check('no row does not throw', [typeof S.fill(blank(), null, {}).state, typeof S.builtFrom(null, null, {}).facts, S.factEdits(null, null).edits], ['object', 'object', []]);

/* ---------- built_from ---------- */
const bf = S.builtFrom(filled, coop, { photos: { front: { path: 'P/1.jpg', modified: 'm1' }, back: null }, floorplan: { version: 2, render: 'branded', path: 'F/v2/a.jpg', modified: 'm2' }, via: 'helper' });
check('builtFrom shape', Object.keys(bf), ['v', 'market', 'kind', 'ownership', 'facts', 'agents', 'agentsConfirmed', 'listingUrl', 'photos', 'floorplan', 'print', 'via']);
check('builtFrom facts are job values', [bf.facts.price, bf.facts.maintenance, bf.facts.maxFinancing], [2250000, 4200, 80]);
check('builtFrom NYC has no sq ft', 'sqft' in bf.facts, false);
check('builtFrom NJ has sq ft', S.builtFrom(nf, njHouse, {}).facts.sqft, 2800);
check('builtFrom keeps an unset printed fact as null', bf.facts.assessments, null);
check("builtFrom agents are the job's", S.builtFrom(Object.assign({}, filled, { agentIds: ['z'] }), job({ core: { agentIds: ['a'] } }), {}).agents, ['a']);
check('builtFrom print and via', [bf.print, bf.via, bf.market], [{ paper: 'a5', bleed: false }, 'helper', 'NYC']);

console.log('\n  ' + pass + ' passed' + (failures.length ? ', ' + failures.length + ' failed' : ''));
if (failures.length) {
  console.log('\n  ' + failures.join('\n\n  ') + '\n');
  process.exit(1);
}
console.log();
