/* ============================================================
   Tests for assets/js/piece-job.js: a job laid onto the Brochure, the
   Postcards, the Seller pitch and the pitch's map; their edits turned back
   into job changes; what a build records. Made-up rows only.

     node scripts/test-piece-job.js
   ============================================================ */
'use strict';

const J = require('../assets/js/piece-job.js');

let pass = 0;
const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}

const rec = (value, source) => ({ value, source: source || 'DE', bySource: { [source || 'DE']: value } });
function job(over) {
  over = over || {};
  const core = Object.assign({ address: '100 Example St', unit: '4A' }, over.core || {});
  const facts = {};
  Object.keys(over.facts || {}).forEach(k => { facts[k] = rec(over.facts[k]); core[k] = over.facts[k]; });
  core.facts = facts;
  return Object.assign({ id: 'p1', slug: 'x', kind: 'sale', market: 'NYC', version: 3, core, de: {} }, over.row || {});
}
/* a job whose facts only the library holds: form entries, no Elliman or Asana value (decision 42: editable) */
function libJob(over) {
  const j = job(over);
  Object.keys(j.core.facts).forEach(k => { j.core.facts[k] = { value: j.core[k], source: 'form', bySource: { form: j.core[k] } }; });
  return j;
}
const pitch = over => Object.assign({ id: 'q1', slug: '12-sample-ln', label: '12 Sample Ln', market: 'NJ', version: 2,
  core: Object.assign({ address: '12 Sample Ln', city: 'Testville', state: 'NJ', zip: '07000' }, (over || {}).core || {}) }, (over || {}).row || {});

/* ---------- small pieces ---------- */
check('tools (Slice 5)', J.TOOLS.slice(0, 5), ['brochure', 'postcard-listed', 'postcard-sold', 'seller', 'pitch-map']);
check('labels (Slice 5)', J.TOOLS.slice(0, 5).map(J.label), ['Brochure', 'Just Listed postcard', 'Just Sold postcard', 'Seller Package', 'Map']);
check('joinUnit', [J.joinUnit('100 Example St', '4A'), J.joinUnit('12 Sample Ln', ''), J.joinUnit('1 Main St', 'Penthouse North')],
  ['100 Example St, Residence 4A', '12 Sample Ln', '1 Main St, Penthouse North']);
check("the piece's address keeps unit E", [J.joinUnit('200 E Boca Raton Rd', 'E'), J.joinUnit('1050 Fifth Avenue, Apt. 2E', '2E')],
  ['200 E Boca Raton Rd, Residence E', '1050 Fifth Avenue, Apt. 2E']);
check('mapAddresses: subject then comps, blanks dropped', J.mapAddresses(pitch({ core: { comps: [{ address: '14 Sample Ln' }, { address: ' ' }, { price: '1' }, { address: '9 Other Rd' }] } })),
  ['12 Sample Ln', '14 Sample Ln', '9 Other Rd']);
check('mapAddresses: no comps', J.mapAddresses(job()), ['100 Example St, Residence 4A']);

/* ---------- FIELDS ---------- */
const nycCondo = job({ facts: { price: 2250000, beds: 2, baths: 2, sqft: 1100, city: 'New York', state: 'NY', zip: '10024', description: 'Sunny.', interiorFeatures: ['Washer/dryer'], buildingFeatures: ['Doorman'] },
  core: { propertyType: 'Condo', neighborhood: 'Upper West Side', listingUrl: 'https://www.elliman.com/x/1', agentIds: ['a', 'b', 'c'] } });
check('brochure FIELDS', J.FIELDS('brochure', nycCondo), ['price', 'beds', 'baths', 'halfBaths', 'sqft', 'parking', 'city', 'state', 'zip', 'description', 'interiorFeatures', 'buildingFeatures']);
check('brochure FIELDS: rental prints rent', J.FIELDS('brochure', job({ row: { kind: 'rental' } }))[0], 'rent');
check('brochure FIELDS: an older single list', J.FIELDS('brochure', job({ core: { features: ['Old list'] } })).slice(-1), ['features']);
check('postcard-listed FIELDS', J.FIELDS('postcard-listed', nycCondo), ['price', 'neighborhood']);
check('postcard-listed FIELDS: town when no neighbourhood', J.FIELDS('postcard-listed', job({ facts: { city: 'Rumson' } })), ['price', 'city']);
check('postcard-sold FIELDS: closing price when DE has one', J.FIELDS('postcard-sold', job({ core: { closePrice: 2100000, neighborhood: 'X' } })), ['closePrice', 'neighborhood']);
check('postcard-sold FIELDS: else the price', J.FIELDS('postcard-sold', nycCondo)[0], 'price');
check('seller FIELDS', J.FIELDS('seller', nycCondo), ['beds', 'baths', 'halfBaths', 'sqft', 'propertyType', 'yearBuilt', 'description', 'commonCharges', 'taxesMonthly',
  'interiorFeatures', 'city', 'state', 'zip', 'comps', 'priceLow', 'priceMid', 'priceHigh', 'recBand']);
{
  // the seller deck prints the costs the home has and no others (GVC_FACTS.costsFor), each box a figure per month
  const deck = (market, propertyType) => { const s = J.fill('seller', { maint: 'old', taxes: 'old', cc: 'old' }, job({ row: { market }, core: { propertyType }, facts: { maintenance: 3000, commonCharges: 900, taxesMonthly: 1200 } }), {}).state; return [s.maint, s.cc, s.taxes].map(x => String(x).replace(/\D/g, '')); };
  check('seller: a co-op\'s and a Condop\'s maintenance, nothing else', [deck('NYC', 'Co-op'), deck('NYC', 'Cond-op')], [['3000', '', ''], ['3000', '', '']]);
  check('seller: a condo\'s and a house\'s common charges and taxes', [deck('NYC', 'Condo'), deck('NJ', 'Single Family Home')], [['', '900', '1200'], ['', '900', '1200']]);
  const co = job({ core: { propertyType: 'Co-op' }, facts: { maintenance: 3000 } });
  check('seller: a maintenance typed on the deck goes to the job', J.factEdits('seller', Object.assign({}, J.fill('seller', {}, co, {}).state, { maint: '3,100' }), co).edits, [{ field: 'maintenance', from: 3000, to: 3100 }]);
  check('seller: a cost typed, then hidden by a change of type, is not saved', J.factEdits('seller', Object.assign({}, J.fill('seller', {}, co, {}).state, { maint: '3,100', cc: '900', taxes: '400' }), co).edits.map(e => e.field), ['maintenance']);
}
check('pitch-map FIELDS', J.FIELDS('pitch-map', pitch()), ['mapAddresses']);
check('value: pitch facts read from core', J.value('seller', pitch({ core: { priceMid: 1500000, comps: [] } }), 'priceMid'), 1500000);
check('value: empty comps are none', J.value('seller', pitch({ core: { comps: [] } }), 'comps'), null);

/* ---------- fill ---------- */
const bro = J.fill('brochure', { address: '', features: 'old', blurb: 'kept', agents: [], paper: 'half' }, nycCondo, {});
check('brochure fill: address line, facts as figures', [bro.state.address, bro.state.price, bro.state.beds, bro.state.baths, bro.state.sqft, bro.state.city, bro.state.state, bro.state.zip],
  ['100 Example St, Residence 4A', '2250000', '2', '2', '1100', 'New York', 'NY', '10024']);
check('brochure fill: description, link, two agents, paper kept', [bro.state.blurb, bro.state.listingUrl, bro.state.agents, bro.state.paper],
  ['Sunny.', 'https://www.elliman.com/x/1', ['a', 'b'], 'half']);
check('brochure fill: features from both lists, redone', [bro.state.features, bro.redone], ['Washer/dryer\nDoorman', ['features']]);
const bro2 = J.fill('brochure', { features: 'My own wording' }, nycCondo, { previous: { facts: { interiorFeatures: ['Washer/dryer'], buildingFeatures: ['Doorman'] } } });
check('brochure fill: same lists since the build keep the wording', [bro2.state.features, bro2.redone], ['My own wording', []]);
const bro3 = J.fill('brochure', { features: 'My own wording' }, nycCondo, { previous: { facts: { interiorFeatures: ['Washer/dryer'], buildingFeatures: [] } } });
check('brochure fill: a changed list redoes them', bro3.redone, ['features']);
for (const [tool, lists] of [['brochure', { interiorFeatures: ['Washer/dryer'], buildingFeatures: ['Doorman'] }], ['seller', { interiorFeatures: ['Washer/dryer'] }]]) {
  // the saved piece's own bullets (ctx.savedFeatures: does it hold them?), with the job's lists as they were
  const again = (features, savedFeatures, facts) => { const f = J.fill(tool, { features }, nycCondo, { previous: { facts: facts || lists }, savedFeatures }); return [f.state.features, f.redone]; };
  const all = Object.values(lists).map(l => l[0]).join('\n');
  check(tool + ': a piece saved before its bullets were kept gets the job\'s back', again('', false), [all, ['features']]);
  check(tool + ': saved bullets stay, reworded or as they were', [again('Mine', true), again(all, true)], [['Mine', []], [all, []]]);
  check(tool + ': bullets cleared by hand stay cleared, even when the job\'s list changes', [again('', true), again('', true, { interiorFeatures: ['Old line'], buildingFeatures: ['Doorman'] })], [['', []], ['', []]]);
  check(tool + ': saved with no list on the job, then the job gets one', again('', true, { interiorFeatures: null, buildingFeatures: null }), [all, ['features']]);
}
check('staged hint: only a reason to ask', ['Photos/4 Virtual Staged/living room.png', 'Photos/Virtual Staging - Edits/foyer.jpg', 'Photos/Edited/office-virtually-staged.jpg', 'Photos/Edited/bath-virtually-renovated.jpg',
  'Photos/Edited/unstaged-01.jpg', 'Photos/Edited/upstage.jpg', 'Photos/Edited/01.jpg', null].map(J.stagedHint), ['folder', 'folder', 'name', 'name', '', '', '', '']);
check('staged by name: "virtually staged" or "virtual staging" in full is the answer', ['Photos/Edited/Living Room 2-virtually-staged.jpg', 'Photos/Edited/01 Virtually Staged.jpg', 'den_virtual_staging_v2.png', 'VIRTUALLY STAGED den.jpg'].map(J.stagedByName), ['yes', 'yes', 'yes', 'yes']);
check('staged by name: the opposite, a vaguer name and a folder are not', ['den - not virtually staged.jpg', 'den before virtual staging.jpg', 'before and after virtual staging.jpg', 'den-un-virtually-staged.jpg', 'for virtual staging.jpg', 'to be virtually staged.jpg', 'isn\'t virtually staged.jpg', 'office-virtually-renovated.jpg', 'staged.jpg', 'virtual tour.jpg', 'virtual staging originals.jpg', 'prior to virtual staging.jpg', 'awaiting virtual staging.jpg', 'virtual staging removed.jpg', 'wasnt virtually staged.jpg', 'vacant - virtual staging.jpg',
  'Photos/Virtually Staged/foyer.jpg', '', null].map(J.stagedByName), Array(19).fill(''));
check('staged by name: a name that says the opposite still asks', J.stagedHint('Photos/Edited/den - not virtually staged.jpg'), 'name');
{
  const paths = { 1: { path: 'Photos/Edited/01.jpg' }, 2: { path: 'Photos/4 Virtual Staged/a.png' } };
  check('staged: asked until a person answers, either way', ['', 'yes', 'no'].map(staged => (J.unanswered([{ id: 1 }, { id: 2, staged }], paths) || {}).id || null), [2, null, null]);
}
check('brochure fill: half bath', J.fill('brochure', {}, job({ facts: { baths: 2, halfBaths: 1 } }), {}).state.baths, '2.5');
check('brochure fill: rental prints the rent', J.fill('brochure', {}, job({ row: { kind: 'rental' }, facts: { rent: 9500 } }), {}).state.price, '9500');

const pl = J.fill('postcard-listed', { headline: 'Mine', agents: [] }, nycCondo, {}).state;
check('postcard-listed fill', [pl.kind, pl.address, pl.unit, pl.town, pl.price, pl.headline, pl.agents], ['sale', '100 Example St', '4A', 'Upper West Side', '2250000', 'Mine', ['a', 'b']]);
const ps = J.fill('postcard-sold', {}, job({ facts: { price: 2250000, city: 'Rumson' }, core: { closePrice: 2100000 } }), {}).state;
check('postcard-sold fill: closing price, town', [ps.kind, ps.price, ps.town], ['sold', '2100000', 'Rumson']);

const njHouse = job({ row: { market: 'NJ' }, facts: { beds: 4, baths: 3, halfBaths: 1, sqft: 2800, propertyType: 'Single family', yearBuilt: 1998, taxesMonthly: 1200, city: 'Testville', state: 'NJ', zip: '07000', interiorFeatures: ['Fireplace'] },
  core: { comps: [{ address: '14 Sample Ln', price: '1,900,000', sqft: '', bb: '4/3', date: '' }], priceLow: 1800000, priceMid: 1900000, priceHigh: 2000000, recBand: 'mid', agentIds: ['m'] } });
const se = J.fill('seller', { client: 'Kept', market: 'nyc', comps: [] }, njHouse, {}).state;
check('seller fill: subject facts', [se.address, se.beds, se.baths, se.sqft, se.ptype, se.year, se.taxes, se.city, se.state, se.zip], ['100 Example St, Residence 4A', '4', '3.5', '2800', 'Single family', '1998', '1200', 'Testville', 'NJ', '07000']);
check('seller fill: comps, band, market, sheet-only kept', [se.comps.length, se.priceMid, se.recBand, se.market, se.client, se.features], [1, '1900000', 'mid', 'nj', 'Kept', 'Fireplace']);
check('seller fill: Florida is its own market', J.fill('seller', {}, job({ row: { market: 'FL' } }), {}).state.market, 'fl');
const sp = J.fill('seller', { comps: [{ address: 'stale' }] }, pitch(), {}).state;
check('seller fill on a pitch with no comps empties them', [sp.address, sp.comps, sp.city], ['12 Sample Ln', [], 'Testville']);

/* ---------- factEdits / applyEdits ---------- */
const filled = J.fill('brochure', {}, nycCondo, {}).state;
check('brochure: nothing changed, no edits', J.factEdits('brochure', filled, nycCondo), { edits: [], errors: [] });
const linked = Object.assign({}, nycCondo, { de_listing_id: 'L-1' });
const askElliman = n => n + ' comes from Elliman. Change it there first; the sheet shows the job\'s value.';
const askAsana = n => n + ' comes from Asana. Change it there first; the sheet shows the job\'s value.';
const typed = (tool, st, row, o) => J.factEdits(tool, Object.assign({}, st, o), row);
let r1 = typed('brochure', filled, linked, { price: '$2.1M' });
check('brochure: price typed on an Elliman-linked job is an error, never an edit', [r1.edits, r1.errors], [[], [{ field: 'price', error: askElliman('Price') }]]);
check('brochure: price typed on a job with no Elliman link says Asana', typed('brochure', filled, nycCondo, { price: '$2.1M' }).errors, [{ field: 'price', error: askAsana('Price') }]);
check('brochure: beds, sq ft typed (Elliman-linked)', [typed('brochure', filled, linked, { beds: '3' }).errors, typed('brochure', filled, linked, { sqft: '1,200' }).errors],
  [[{ field: 'beds', error: askElliman('Beds') }], [{ field: 'sqft', error: askElliman('Sq ft') }]]);
r1 = typed('brochure', filled, linked, { baths: '2.5' });
check('brochure: baths with a half on a locked job is an error on baths', [r1.edits, r1.errors], [[], [{ field: 'baths', error: askElliman('Baths') }]]);
check('brochure: a locked price typed as words says where to change it', typed('brochure', filled, linked, { price: 'Call for price' }).errors, [{ field: 'price', error: askElliman('Price') }]);
check('brochure: the same price retyped in other words is neither', typed('brochure', filled, linked, { price: '$2.25M' }), { edits: [], errors: [] });
check('brochure: description (blurb) is always Asana\'s, linked or not', [typed('brochure', filled, linked, { blurb: 'New words.' }).errors, typed('seller', J.fill('seller', {}, linked, {}).state, linked, { blurb: 'X' }).errors],
  [[{ field: 'description', error: askAsana('Description') }], [{ field: 'description', error: askAsana('Description') }]]);
const rentJob = job({ row: { kind: 'rental' }, facts: { rent: 9500, beds: 1, baths: 1 } });
const rentFilled = J.fill('brochure', {}, rentJob, {}).state;
check('brochure: a rental\'s price key is the job\'s rent, editable: an edit, no error', typed('brochure', rentFilled, rentJob, { price: '9,800' }), { edits: [{ field: 'rent', from: 9500, to: 9800 }], errors: [] });
check('brochure: the same key on a sale is the locked price', typed('brochure', filled, linked, { price: '2,100,000' }).edits, []);
// a library-only job (no Elliman or Asana value): the parse coverage stays here
const lib = libJob({ facts: { price: 2250000, beds: 2, baths: 2, sqft: 1100, description: 'Sunny.' } });
const libFilled = J.fill('brochure', {}, lib, {}).state;
check('library-only brochure: price typed ($2.1M)', typed('brochure', libFilled, lib, { price: '$2.1M' }), { edits: [{ field: 'price', from: 2250000, to: 2100000 }], errors: [] });
check('library-only brochure: price typed (2,200,000)', typed('brochure', libFilled, lib, { price: '2,200,000' }).edits, [{ field: 'price', from: 2250000, to: 2200000 }]);
check('library-only brochure: baths with a half', typed('brochure', libFilled, lib, { baths: '2.5' }).edits, [{ field: 'halfBaths', from: null, to: 1 }]);
check('library-only brochure: baths 3.5 splits', typed('brochure', libFilled, lib, { baths: '3.5' }).edits, [{ field: 'baths', from: 2, to: 3 }, { field: 'halfBaths', from: null, to: 1 }]);
const libHalf = libJob({ facts: { price: 1, baths: 2, halfBaths: 1 } });
check('library-only brochure: a half bath removed', typed('brochure', J.fill('brochure', {}, libHalf, {}).state, libHalf, { baths: '2' }).edits, [{ field: 'halfBaths', from: 1, to: null }]);
check('library-only brochure: description typed', typed('brochure', libFilled, lib, { blurb: 'New words.' }).edits, [{ field: 'description', from: 'Sunny.', to: 'New words.' }]);
check('library-only brochure: words are refused with the parse error', typed('brochure', libFilled, lib, { price: 'Call for price' }).errors.length, 1);
check('a fact with an Asana entry only is locked and says Asana', typed('brochure', J.fill('brochure', {}, (() => { const j = job({ facts: { price: 5 } }); j.core.facts.price = { value: 5, source: 'Asana', bySource: { Asana: 5 } }; return j; })(), {}).state,
  (() => { const j = job({ facts: { price: 5 } }); j.core.facts.price = { value: 5, source: 'Asana', bySource: { Asana: 5 } }; j.de_listing_id = 'L'; return j; })(), { price: '6' }).errors[0].error, askElliman('Price'));
check('the other printed facts still produce edits (parking, city, state, zip)', typed('brochure', filled, linked, { parking: 'Garage', city: 'Albany', state: 'NJ', zip: '07001' }).edits.map(e => e.field), ['parking', 'city', 'state', 'zip']);
check('brochure: a price that is words is refused', J.factEdits('brochure', Object.assign({}, filled, { price: 'Call for price' }), nycCondo).errors.length, 1);
check('brochure: features wording is the piece\'s own', J.factEdits('brochure', Object.assign({}, filled, { features: 'Other' }), nycCondo).edits, []);
check('brochure: empty field leaves the job', J.factEdits('brochure', Object.assign({}, filled, { sqft: '' }), nycCondo).edits, []);
const ap = J.applyEdits('brochure', nycCondo, [{ field: 'price', from: 2250000, to: 2100000 }], { noRebuild: { price: true } });
check('applyEdits: an edit to a read-only fact is a form entry; Elliman\'s value shows and core keeps it; logged on the Brochure', [ap.set.core.price, ap.set.core.facts.price, ap.changes],
  [2250000, { value: 2250000, source: 'DE', bySource: { DE: 2250000, form: 2100000 } }, [{ field: 'price', old_value: 2250000, new_value: 2100000, note: 'on the Brochure', no_rebuild: true }]]);
check('applyEdits: no Matt entry anywhere on a read-only fact', 'Matt' in ap.set.core.facts.price.bySource, false);
const libOnly = job({ facts: { price: 2250000 } });
const lo = J.applyEdits('brochure', libOnly, [{ field: 'sqft', from: null, to: 1500 }], {});
check('applyEdits: a library-only sqft edit is a form entry, core is the edit, no Matt or legacy', [lo.set.core.sqft, lo.set.core.facts.sqft], [1500, { value: 1500, source: 'form', bySource: { form: 1500 } }]);
const deZero = job({ facts: { price: 2250000, sqft: 0 } });
const dz = J.applyEdits('brochure', deZero, [{ field: 'sqft', from: null, to: 1500 }], {});
check('applyEdits: a DE-0 sq ft record plus a form edit: core is 1500', [dz.set.core.sqft, 'Matt' in dz.set.core.facts.sqft.bySource], [1500, false]);
const yb = J.applyEdits('seller', nycCondo, [{ field: 'yearBuilt', from: null, to: 1950 }], {});
check('applyEdits: yearBuilt is still a Matt-or-legacy entry with core the edit', [yb.set.core.yearBuilt, yb.set.core.facts.yearBuilt.source], [1950, 'legacy']);
const yb2 = J.applyEdits('seller', job({ facts: { yearBuilt: 1990 } }), [{ field: 'yearBuilt', from: 1990, to: 1950 }], {});
check('applyEdits: yearBuilt over a record is Matt', [yb2.set.core.yearBuilt, yb2.set.core.facts.yearBuilt.source], [1950, 'Matt']);

const pfill = J.fill('postcard-listed', {}, nycCondo, {}).state;
check('postcard-listed: price typed on a locked job is the error, not an edit', [J.factEdits('postcard-listed', Object.assign({}, pfill, { price: '2,200,000' }), linked).edits, J.factEdits('postcard-listed', Object.assign({}, pfill, { price: '2,200,000' }), linked).errors],
  [[], [{ field: 'price', error: askElliman('Price') }]]);
check('postcard-listed: price typed on a library-only job is an edit', J.factEdits('postcard-listed', Object.assign({}, J.fill('postcard-listed', {}, lib, {}).state, { price: '2,200,000' }), lib).edits, [{ field: 'price', from: 2250000, to: 2200000 }]);
check('postcard-listed: town is the card\'s own', J.factEdits('postcard-listed', Object.assign({}, pfill, { town: 'UWS' }), nycCondo).edits, []);
check('postcard-sold: nothing goes back to the job', J.factEdits('postcard-sold', Object.assign({}, pfill, { price: '1' }), nycCondo).edits, []);

const sfill = J.fill('seller', {}, njHouse, {}).state;
check('seller: nothing changed, no edits', J.factEdits('seller', sfill, njHouse), { edits: [], errors: [] });
const comps2 = sfill.comps.concat([{ address: '20 Sample Ln', price: '2,000,000', sqft: '', bb: '', date: '' }, { address: '', price: '', sqft: '', bb: '', date: '' }]);
const se2 = J.factEdits('seller', Object.assign({}, sfill, { comps: comps2, priceMid: '1,950,000', taxes: '1300' }), njHouse);
check('seller: comps, band and taxes typed', se2.edits.map(e => e.field), ['taxesMonthly', 'priceMid', 'comps']);
check('seller: blank comp rows dropped', se2.edits[2].to.length, 2);
check('seller: band as a number', se2.edits[1].to, 1950000);
check('seller: a band that is words is refused', J.factEdits('seller', Object.assign({}, sfill, { priceLow: 'about two' }), njHouse).errors.length, 1);
const sap = J.applyEdits('seller', njHouse, se2.edits, {});
check('seller applyEdits: band and comps plain on core, taxes as Matt\'s', [sap.set.core.priceMid, sap.set.core.comps.length, sap.set.core.facts.taxesMonthly.source, !!sap.set.core.facts.priceMid],
  [1950000, 2, 'Matt', false]);
check('seller applyEdits: note', sap.changes.map(c => c.note), ['on the Seller Package', 'on the Seller Package', 'on the Seller Package']);
const pfillP = J.fill('seller', {}, pitch(), {}).state;
const pe = J.factEdits('seller', Object.assign({}, pfillP, { beds: '3', comps: [{ address: '14 Sample Ln' }] }), pitch());
check('seller on a pitch: beds and comps', pe.edits.map(e => [e.field, e.to]), [['beds', 3], ['comps', [{ address: '14 Sample Ln' }]]]);   // the deck's rows as typed
const pap = J.applyEdits('seller', pitch(), pe.edits, {});
check('seller on a pitch: core gains a facts record only for the typed fact', [Object.keys(pap.set.core.facts), pap.set.core.beds], [['beds'], 3]);
check('a pitch with only band edits keeps no facts record', J.applyEdits('seller', pitch(), [{ field: 'priceMid', from: null, to: 1 }], {}).set.core.facts, undefined);

/* ---------- builtFrom ---------- */
const bf = J.builtFrom('brochure', { paper: 'half' }, nycCondo, { photos: [{ path: 'Photos/Edited/01.jpg', modified: 'x' }], plans: [{ path: 'Floorplan/v2/A.jpg', version: 2 }], via: 'helper' });
check('builtFrom shape', [bf.v, bf.tool, bf.market, bf.kind, bf.facts.price, bf.facts.parking, bf.agents, bf.agentsConfirmed, bf.listingUrl, bf.photos.length, bf.plans.length, bf.map, bf.print.paper, bf.via],
  [2, 'brochure', 'NYC', 'sale', 2250000, null, ['a', 'b'], true, 'https://www.elliman.com/x/1', 1, 1, null, 'half', 'helper']);
check('builtFrom: every printed fact, nulls kept', Object.keys(bf.facts), J.FIELDS('brochure', nycCondo));
const mb = J.builtFrom('pitch-map', {}, pitch({ core: { comps: [{ address: '14 Sample Ln' }] } }), {});
check('builtFrom: map keeps the addresses', [mb.facts.mapAddresses, mb.agents], [['12 Sample Ln', '14 Sample Ln'], []]);
check('builtFrom: postcard has no listing link', J.builtFrom('postcard-listed', {}, nycCondo, {}).listingUrl, null);

/* ---------- files ---------- */
check('photosFor: unknown', J.photosFor('brochure', job(), null), null);
const picked = job({ row: { photo_hero: 'Photos/Edited/03.jpg', photo_order: ['Photos/Edited/01.jpg', 'Photos/Edited/02.jpg', 'Photos/Edited/03.jpg'] } });
check('photosFor brochure: hero first, then picks', J.photosFor('brochure', picked, null), ['Photos/Edited/03.jpg', 'Photos/Edited/01.jpg', 'Photos/Edited/02.jpg']);
check('photosFor postcard: two', J.photosFor('postcard-listed', picked, null), ['Photos/Edited/03.jpg', 'Photos/Edited/01.jpg']);
check('photosFor: the usable photos in the order given when nothing picked', J.photosFor('brochure', job(), ['Photos/Edited/b.jpg', 'Photos/Edited/a.jpg']), ['Photos/Edited/b.jpg', 'Photos/Edited/a.jpg']);
const plans = [
  { path: 'Floorplan/v1/Unit v1.jpg', modified: '2026-01-01' },
  { path: 'Floorplan/v2/Level 1 v2.jpg', modified: '2026-02-01' },
  { path: 'Floorplan/v2/Level 1 v2 unbranded.jpg', modified: '2026-03-01' },
  { path: 'Floorplan/v2/Level 2 v2.png', modified: '2026-02-01' },
  { path: 'Floorplan/v2/Level 2 v2.pdf', modified: '2026-02-01' },
  { path: 'Floorplan/Source/raw v3.jpg', modified: '2026-04-01' },
  { path: 'Floorplan/v2/Level 1 alt v2.jpg', modified: '2026-04-01' }
];
check('pickFloorplans: newest version, one per level, branded first', J.pickFloorplans(plans).map(p => p.path), ['Floorplan/v2/Level 1 v2.jpg', 'Floorplan/v2/Level 2 v2.png']);
check('pickFloorplans: none', J.pickFloorplans([{ path: 'Floorplan/v1/x.pdf' }]), []);
const sets = J.planSets([
  { path: 'Floorplans/225E79 PHA_FP v2.jpg', name: '225E79 PHA_FP v2.jpg', modified: '2026-11-02' },
  { path: 'Floorplans/225E79 PHA_FP.jpg', name: '225E79 PHA_FP.jpg', modified: '2026-10-01' },
  { path: 'Floorplans/225E79 PHA_Alternate v2.jpg', name: '225E79 PHA_Alternate v2.jpg', modified: '2026-11-02' },
  { path: 'Floorplans/225E79 PHA_Alternate.jpg', name: '225E79 PHA_Alternate.jpg', modified: '2026-10-01' },
  { path: 'Floorplans/225E79 PHA.ai', name: '225E79 PHA.ai', modified: '2026-10-01' }]);
check('planSets: the current plan and each alternate layout, newest version of each', [sets.current.map(x => x.path), sets.alternates.map(x => x.path)],
  [['Floorplans/225E79 PHA_FP v2.jpg'], ['Floorplans/225E79 PHA_Alternate v2.jpg']]);
const std = J.planSets([
  { path: 'Floorplans/Unbranded/225E79 PHA v2.jpg', name: '225E79 PHA v2.jpg' },
  { path: 'Floorplans/Branded/225E79 PHA v2.jpg', name: '225E79 PHA v2.jpg' },
  { path: 'Floorplans/Unbranded/225E79 PHA Alternate v2.jpg', name: '225E79 PHA Alternate v2.jpg' },
  { path: 'Floorplans/Branded/225E79 PHA Alternate v2.jpg', name: '225E79 PHA Alternate v2.jpg' },
  { path: 'Floorplans/225E79 PHA_FP v2.jpg', name: '225E79 PHA_FP v2.jpg' }]);
check('planSets: the branded render of the current plan and of the alternate', [std.current.map(x => x.path), std.alternates.map(x => x.path)],
  [['Floorplans/Branded/225E79 PHA v2.jpg'], ['Floorplans/Branded/225E79 PHA Alternate v2.jpg']]);
check('the sheet still prints the unbranded plan', J.pickFloorplans(std.current.concat([{ path: 'Floorplans/Unbranded/225E79 PHA v2.jpg', name: '225E79 PHA v2.jpg' }])).map(x => x.path), ['Floorplans/Unbranded/225E79 PHA v2.jpg']);
const units = J.planSets([1, 2, 3, 4, 5, 6].map(n => ({ path: 'Floorplan/Unbranded/Tower - Unit ' + n + 'A v1.png', name: 'Tower - Unit ' + n + 'A v1.png' })));
check('planSets: every unit of a new development, not only four', [units.current.length, units.alternates.length], [6, 0]);
const stdLevels = [
  { path: 'Floorplan/v3/Level 1 v3.jpg', modified: '2026-10-01' },
  { path: 'Floorplan/Unbranded/12 Elm v2 - First Floor.png', modified: '2026-10-26' },
  { path: 'Floorplan/Unbranded/12 Elm v2 - First Floor.svg', modified: '2026-10-25' },
  { path: 'Floorplan/Unbranded/12 Elm v2 - Second Floor.svg', modified: '2026-10-25' },
  { path: 'Floorplan/Unbranded/12 Elm v2 - Second Floor.png', modified: '2026-10-26' },
  { path: 'Floorplan/Unbranded/12 Elm v1 - First Floor.svg', modified: '2026-10-20' },
  { path: 'Floorplan/Branded/12 Elm v2 - First Floor.svg', modified: '2026-10-26' },
  { path: 'Floorplan/Design/cubicasa v9.png', modified: '2026-10-26' }
];
check('standard levels, svg first', J.pickFloorplans(stdLevels).map(p => p.path), ['Floorplan/Unbranded/12 Elm v2 - First Floor.svg', 'Floorplan/Unbranded/12 Elm v2 - Second Floor.svg']);
check('standard levels: render and version', J.pickFloorplans(stdLevels).map(p => [p.render, p.version]), [['unbranded', 2], ['unbranded', 2]]);
check('pickFloorplans: Design files are never plans', J.pickFloorplans([{ path: 'Floorplan/Design/cubicasa.png' }]), []);
check('pitchPhotos', J.pitchPhotos([
  { path: 'img.jpg' }, { path: 'Photos/b.png' }, { path: 'gvc-3d-property-map.png' }, { path: 'Map - 12 Sample Ln - 2026-10-22.png' },
  { path: 'Assets/deep/x.jpg' }, { path: 'Photos/sub/y.jpg' }, { path: 'notes.pdf' }, { path: 'Archive/old.jpg' }
]), ['Photos/b.png']);   // Photos/ only: a folder's loose top-level files are never read (plan §9)

/* ---------- review fixes (Tasks 2-4) ---------- */
const untouched = J.fill('seller', { recBand: 'mid', comps: [] }, pitch(), {}).state;
check('seller: the tool\'s default band is no edit', J.factEdits('seller', untouched, pitch()), { edits: [], errors: [] });
check('seller: a band picked by hand is an edit', J.factEdits('seller', Object.assign({}, untouched, { recBand: 'high' }), pitch()).edits, [{ field: 'recBand', from: null, to: 'high' }]);
const banded = pitch({ core: { priceMid: 2100000 } });
check('seller: a price band retyped with commas is no edit', J.factEdits('seller', Object.assign({}, J.fill('seller', {}, banded, {}).state, { priceMid: '2,100,000' }), banded).edits, []);
const extra = pitch({ core: { comps: [{ address: '14 Sample Ln', price: '1', sqft: '', bb: '', date: '', url: 'https://example.com/x' }] } });
const ef = J.fill('seller', {}, extra, {}).state;
check('seller: comps with extra keys, untouched, no edit', J.factEdits('seller', ef, extra).edits, []);
const ef2 = Object.assign({}, ef, { comps: ef.comps.concat([{ address: '20 Sample Ln', price: '', sqft: '', bb: '', date: '' }]) });
check('seller: a comp added keeps the others\' extra keys', J.factEdits('seller', ef2, extra).edits[0].to[0].url, 'https://example.com/x');
/* ---------- Slice 6: the For Sale sign ---------- */
const OH = [{ type: 'Public', startTime: '2099-05-03T13:00:00', endTime: '2099-05-03T15:00:00' },
  { type: 'Broker', startTime: '2099-05-05T12:00:00', endTime: '2099-05-05T13:30:00' },
  { type: 'Public', startTime: '2001-01-01T13:00:00', endTime: '2001-01-01T15:00:00' }];
const ohRow = job({ facts: { price: 1850000, beds: 4, baths: 3, sqft: 2800, city: 'Testville', description: 'A made-up house with a long story.' },
  core: { openHouses: OH, shortDescription: 'Short and sweet.', agentIds: ['a', 'b', 'c'] }, row: { market: 'NJ', de: { listingUrl: 'https://www.elliman.com/x/2' } } });
check('tools include the sign, no open house flyer', [J.TOOLS.slice(-1), J.TOOLS.indexOf('open-house')], [['signage'], -1]);
check('labels', ['signage'].map(J.label), ['Signage']);
check('signage FIELDS: none (agents and link only)', J.FIELDS('signage', ohRow), []);
const sf = J.fill('signage', { kind: 'directional', agents: [] }, ohRow, {}).state;
check('signage fill: the For Sale sign, two agents, the listing QR, the market', [sf.kind, sf.agents, sf.qrUrl, sf.market], ['for-sale', ['a', 'b'], 'https://www.elliman.com/x/2', 'nj']);
check('signage: nothing goes back to the job', J.factEdits('signage', sf, ohRow), { edits: [], errors: [] });
const sbf = J.builtFrom('signage', {}, ohRow, {});
check('signage builtFrom: agents and link', [sbf.tool, sbf.facts, sbf.agents, sbf.listingUrl], ['signage', {}, ['a', 'b'], 'https://www.elliman.com/x/2']);
check('photosFor: the sign prints none', J.photosFor('signage', job({ row: { photo_order: ['1.jpg'] } }), null), []);
check('signage: the job with no listing link prints the team site (blank), never an old link', J.fill('signage', { qrUrl: 'https://old.example/x' }, job({}), {}).state.qrUrl, '');
check('a QR link only from Douglas Elliman: anything else is the team site', [J.linkOf(job({ core: { listingUrl: 'https://evil.example/x' } })), J.linkOf(job({ core: { listingUrl: 'https://www.elliman.com/a/1' } })),
  J.fill('signage', {}, job({ core: { listingUrl: 'https://elliman.com.evil.example/x' } }), {}).state.qrUrl], [null, 'https://www.elliman.com/a/1', '']);
check('builtFrom records the trusted link only', J.builtFrom('signage', {}, job({ core: { listingUrl: 'https://evil.example/x' } }), {}).listingUrl, null);

// re-review fixes (Slice 6)
check('DE links with a port, a query or a fragment are trusted', ['https://www.elliman.com:443/a', 'https://elliman.com?x=1', 'https://elliman.com#a'].map(u => J.linkOf(job({ core: { listingUrl: u } }))),
  ['https://www.elliman.com:443/a', 'https://elliman.com?x=1', 'https://elliman.com#a']);
check('the brochure drops an old outside link when the job has no DE link', J.fill('brochure', { listingUrl: 'https://evil.example/old' }, job({ core: { listingUrl: 'https://evil.example/x' } }), {}).state.listingUrl, '');

const CUT = { built_from: { cut: [{ what: 'A is cut off.', fix: 'Shorten A.' }, { what: 'B is long.', fix: '' }] } };
check('a PDF with text cut off: what, and how to put it right for whoever may', [J.cutWords(CUT, true), J.cutWords(CUT, false)],
  ['Check this PDF before you send it. A is cut off. B is long. Shorten A. Then make it again.', 'Check this PDF before you send it. A is cut off. B is long.']);
check('one that fits, or none: nothing', [J.cutWords({ built_from: { v: 2 } }, true), J.cutWords(null, true), J.cutWords({ built_from: { cut: [] } })], ['', '', '']);

if (failures.length) {
  console.log(pass + ' passed, ' + failures.length + ' failed\n');
  failures.forEach(f => console.log('  FAIL ' + f));
  process.exit(1);
}
console.log(pass + ' passed');
