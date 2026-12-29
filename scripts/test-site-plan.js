/* The team website's plan (helper/site/plan.js): which homes show, and what would change. Made-up homes only.
     node scripts/test-site-plan.js */
'use strict';

const P = require('../helper/site/plan.js');
let pass = 0; const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) pass++; else failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}
const DAY = '2026-01-05T14:00:00Z';
const row = (id, street, o, raw) => Object.assign({ de_listing_id: id, kind: 'sale', feed: 'featured', last_seen: DAY, gvc_listed: null, ignored: false, property_id: null,
  raw: Object.assign({ street, unit: '', city: 'New York', state: 'NY', status: 'Active', price: 1000000, beds: '2', baths: '1', halfBaths: null, sqft: '0',
    openHouses: [], priceChangePercent: null, listingUrl: 'https://www.elliman.com/listing/x/' + id, cover: 'https://example.com/a.jpg' }, raw) }, o);
const rows = [
  row('1000001', '1 TEST ST', { property_id: 'a' }, { unit: '1A' }),
  row('1000002', '2 Test St', { property_id: 'b' }),
  row('1000003', '3 Test St', { gvc_listed: false }),
  row('1000004', '4 Test St', { ignored: true }),
  row('1000005', '5 Test St', { last_seen: '2026-01-02T14:00:00Z', property_id: 'e' }),
  row('1000009', '9 Test St', { last_seen: '2026-01-02T14:00:00Z', property_id: 'f' }),
  row('1000011', '7 Test St', { last_seen: '2026-01-01T14:00:00Z', property_id: 'c' }, { unit: 'Old' }),
  row('1000006', '6 Test St', { gvc_listed: true }, { status: 'Pending', openHouses: [{}], beds: '0', halfBaths: '1', sqft: '525' }),
  row('1000007', '7 Test St', { property_id: 'c' }, { priceChangePercent: -3 }),
  row('1000008', '8 Test St', { kind: 'rental' })
];
const jobs = [{ id: 'a', stage: 'Accepted offer', core: { propertyType: 'Co-op', yearBuilt: 1930, description: 'A made-up home.', clientNames: 'Nobody Real', notes: 'private note' } },
  { id: 'b', stage: 'Sold', core: {} }, { id: 'c', stage: 'Live', core: { yearBuilt: 2026 } }, { id: 'e', stage: 'Live', core: {} },
  { id: 'f', stage: 'Live', core: {}, milestones: { exclusiveExpiresOn: { on: '2026-01-03' } } }, { id: 'g', label: '10 Test St', stage: 'Sold', core: {}, de_listing_id: '1000010' }];
const plan = P.wanted(rows, jobs, new Date('2026-01-05T12:00:00Z'));

check('only ours, and not over in our own records', plan.homes.map(h => h.title), ['1 Test St 1A', '5 Test St', '6 Test St', '7 Test St']);
check('each home left out says why', plan.left.map(l => l.why), ['a second copy on Elliman, set aside in the workspace', 'another brokerage\'s listing (the team has the buyer)',
  'sold in the workspace', 'its exclusive ended 2026-01-03, and Elliman has dropped it',
  'an older Elliman copy of a listing already shown', 'sold in the workspace']);
check('an accepted offer is not given away', [plan.homes[0].badge, /accepted/i.test(JSON.stringify(plan.homes))], ['', false]);
check('no client or note leaves', /Nobody Real|private note/.test(JSON.stringify(plan)), false);
check('in contract beats an open house; a cut price shows', [plan.homes[2].badge, plan.homes[3].badge], ['Contract Signed', 'Price Reduced']);
check('a studio, a half bath, a size', [plan.homes[2].bedrooms, plan.homes[2].bedBand, plan.homes[2].bathrooms, plan.homes[2].squareFeet, plan.homes[0].squareFeet], ['Studio', 'Studio', '1 + 1 Half', '525', '']);
check('new or resale, and unknown stays unsaid', plan.homes.map(h => h.category), ['Resale', '', '', 'New Development']);
const typeFor = (core, de) => P.wanted([row('1000060', '60 Test St', { property_id: 't' })], [{ id: 't', stage: 'Live', core: { propertyType: core }, de }], new Date(DAY)).homes[0].type;
check('every way Asana writes a type gets the site\'s own name', ['Single Family Home', 'Single Family Home, Residential, Resale', 'Co-op, Residential', 'Condop', 'Cond-op', 'Condo', 'Townhouse', 'Single family', 'House', 'Commercial, Resale', 'Residential, Commercial'].map(t => typeFor(t)),
  ['Single-Family Home', 'Single-Family Home', 'Co-op', 'Co-op', 'Co-op', 'Condo', 'Townhouse', 'Single-Family Home', 'Single-Family Home', 'Commercial', 'Commercial']);
check('no type of ours: Elliman\'s page says; ours wins; neither is never a guess', [typeFor('', { homeType: 'Townhouse' }), typeFor(undefined, { homeType: 'Single family' }), typeFor('Condop', { homeType: 'Condo' }), typeFor('Residential, Detached', null), typeFor('', { homeType: null })],
  ['Townhouse', 'Single-Family Home', 'Co-op', '', '']);
check('a type of ours the site has no name for, or two that differ, is never replaced by Elliman\'s', ['Land', 'Mixed Use', 'Multi-family', 'Condo, Commercial', 'Commercial, Condo', 'Co-op, Condo'].map(t => typeFor(t, { homeType: 'Townhouse' })), ['', '', '', '', '', '']);
check('words that name no type leave it to Elliman\'s page', typeFor('Residential, Resale', { homeType: 'Townhouse' }), 'Townhouse');
{
  const rowsT = [row('1000061', '61 Test St', { gvc_listed: true }), row('1000062', '62 Test St', { gvc_listed: true })], p = P.wanted(rowsT, [], new Date(DAY));
  const at = (id, slug, type) => ({ id, slug, title: slug, link: 'https://www.elliman.com/listing/x/' + id, type }), d = P.compare([at('1000061', 'a', ''), at('1000062', 'b', 'Condo')], p);
  check('a home with no type anywhere is named in the report; one the site has a type for isn\'t', [d.noType, /Without a property type[^\n]*\(1\)\n- 61 Test St/.test(P.report(d, p))], [['61 Test St'], true]);
}
check('price bands include their top edge', [0, 1e6, 1000001, 3e6, 5e6, 5000001].map(P.priceBand), ['Not specified', 'Up to $1M', '$1M – $3M', '$1M – $3M', '$3M – $5M', '$5M+']);

const site = [
  { id: 'i1', slug: '1-test-st-9z-new-york', title: '1 Test St 9Z', badge: '', location: 'New York, NY', link: 'https://www.elliman.com/listing/old/1000001', price: '$1,000,000', description: 'Old words.' },
  { id: 'i2', slug: '2-test-st-new-york', title: '2 Test St', link: 'https://www.elliman.com/listing/x/1000002', price: '$1,000,000' },
  { id: 'i7', slug: '7-test-st-new-york', title: '7 Test St', badge: '', location: 'New York, NY', link: 'https://www.elliman.com/listing/x/1000007', price: '$1,100,000', description: 'Stays.' },
  { id: 'i9', slug: '', title: '' }
];
const d = P.compare(site, plan);
check('added and removed', [d.add.map(h => h.title), d.remove.map(r => r.title)], [['5 Test St', '6 Test St'], ['2 Test St']]);
check('a new home always lands on one of the two lists', d.add[0].category, 'Resale');
check('a renamed unit keeps its page address', [d.update[0].id, d.update[0].slug, d.update[0].set.title.to], ['i1', '1-test-st-9z-new-york', '1 Test St 1A']);
check('only the changed price is listed', d.prices, ['7 Test St']);
check('text we don\'t have is never blanked', 'description' in d.update[1].set, false);
check('the report prints no price', /\$\d|1,000,000|1,100,000/.test(P.report(d, plan)), false);
check('a fingerprint compares like the price', P.compare([{ id: 'i7', slug: '7-test-st-new-york', priceMark: P.mark('$1,000,000') }], plan).prices, []);
check('a home with no photo gets one, and one with a photo keeps it', [true, false].map(noPhoto => 'cover' in P.compare([Object.assign({}, site[0], { noPhoto })], P.wanted(rows, jobs)).update[0].set), [true, false]);
const at = new Date('2026-01-05T20:00:00Z'), held = (p, s, x, ok) => P.hold(s || site, Object.assign({}, d, x), p, ok, at);
check('a good run is not held', held(plan), '');
check('an empty Elliman read is held', /came back empty/.test(held(P.wanted([], jobs, at))), true);
check('an empty or short workspace read is held', [/without 5 of/.test(held(P.wanted(rows, [], at))), /without 1 of/.test(held(P.wanted(rows, jobs.filter(j => j.id !== 'c'), at)))], [true, true]);
check('an old read is held', /last read on/.test(P.hold(site, d, plan, null, new Date('2026-01-20T20:00:00Z'))), true);
check('a clock behind the read is held', /last read on/.test(P.hold(site, d, plan, null, new Date('2025-12-05T20:00:00Z'))), true);
check('an empty read of the site is held', /own list came back empty/.test(held(plan, [])), true);
check('more than three off at once is held, three are not', [/4 homes would come off/.test(held(plan, null, { remove: [1, 2, 3, 4] })), held(plan, null, { remove: [1, 2, 3] })], [true, '']);
check('a home we know nothing about is kept, not removed', ((x) => [x.remove.length, x.kept])(P.compare([{ id: 'z', slug: 'z', title: 'Unknown', link: '' }], plan)), [0, ['Unknown: we have no record of it']]);
const six = [1, 2, 3, 4, 5, 6];
check('many adds, price changes or rewrites at once are held, and any big price move', [{ add: six }, { prices: six }, { rewrites: six }, { badges: six }, { swings: [1] }].map(x => /needs a person/.test(held(plan, null, x))), [true, true, true, true, true]);
check('a yes counts only for its own kind and its exact number', [held(plan, null, { remove: six }, { remove: 6 }), /6 homes would come off/.test(held(plan, null, { remove: six }, { remove: 5 })),
  /6 homes would come off/.test(held(plan, null, { remove: six }, { add: 6 })), /would be added/.test(held(plan, null, { remove: six, add: six }, { remove: 6 }))], ['', true, true, true]);
check('a price that jumps is a swing, a small cut is not', [d.swings, P.compare([Object.assign({}, site[2], { price: '$10,000,000' })], plan).swings], [[], ['7 Test St']]);

/* one listing, seen on the latest read or not, against a site that has its page or doesn't */
function one(o, raw, job, page) {
  const p = P.wanted([row('1000050', '50 Test St', Object.assign({ property_id: job ? 'z' : null }, o), raw), row('1000099', '99 Test St', { gvc_listed: true })], job ? [Object.assign({ id: 'z', core: {} }, job)] : [], at);
  const c = P.compare(page ? [Object.assign({ id: 'p', slug: '50-test-st-new-york', title: '50 Test St', location: 'New York, NY', badge: 'Open House', price: '$900,000', link: 'https://www.elliman.com/listing/x/1000050' }, page)] : [], p);
  return { add: c.add.some(h => h.listing === '1000050'), off: c.remove.length, kept: c.kept.length, set: c.update[0] ? Object.keys(c.update[0].set) : [], price: c.prices.length };
}
const GONE = { last_seen: '2026-01-03T14:00:00Z' }, LONG = { last_seen: '2025-12-01T14:00:00Z' }, live = { stage: 'Live' };
check('gone from Elliman and not linked: the page stays, untouched', one(GONE, {}, null, {}), { add: false, off: 0, kept: 1, set: [], price: 0 });
check('a status we don\'t know: the page stays', ['', 'Expired'].map(status => one({}, { status }, live, {}).kept), [1, 1]);
check('gone but live with us: price and status are left alone, blanks are filled', one(GONE, {}, live, {}), { add: false, off: 0, kept: 0, set: ['bedrooms', 'bathrooms'], price: 0 });
check('gone but live with us gets a page; back in Prep, or long gone, does not', [one(GONE, {}, live).add, one(GONE, {}, { stage: 'Prep' }).add, one(LONG, {}, live).add], [true, false, false]);
check('a home not known to be ours, or with no price or photo, gets no page', [one({}, {}, null).add, one({ gvc_listed: true }, {}, null).add, one({}, { price: null }, live).add, one({}, { cover: '' }, live).add], [false, true, false, false]);
check('a read with no town, or no details at all, changes nothing', [one({}, { city: '' }, live, {}), one({ raw: null }, {}, live, {})].map(x => [x.off, x.kept, x.set.length]), [[0, 1, 0], [0, 1, 0]]);
const ends = on => ({ stage: 'Live', milestones: { exclusiveExpiresOn: { on } } });
check('an ended exclusive still on Elliman stays; its last day in New York still counts', [one({}, {}, ends('2026-01-01'), {}).off, one(GONE, {}, ends('2026-01-01'), {}).off, one(GONE, {}, ends('2026-01-05'), {}).off], [0, 1, 0]);
const buyer = P.wanted([row('1000070', '70 Test St', { property_id: 'q' })], [{ id: 'q', side: 'buy', stage: 'Live', core: {} }], at);
check('a listing tied to our buyer\'s deal neither stops the run nor gets a page', [buyer.missing.length, buyer.homes[0].mayAdd], [0, false]);
const on = (id, slug, title) => ({ id: slug, slug, title, link: 'https://www.elliman.com/listing/x/' + id });
const swap = P.compare([on('1000081', '8-test-st-8-new-york', '8 Test St 8')], P.wanted([row('1000080', '8 Test St', { gvc_listed: true }, { unit: '8' }), row('1000081', '8 Test St', { gvc_listed: true }, { unit: 'A' })], [], at));
check('a renamed unit keeps its page, and the next home with its old name gets an address of its own', [swap.update[0].home.listing, swap.add.map(h => h.slug)], ['1000081', ['8-test-st-8-new-york-1000080']]);
const relist = P.wanted([row('1000090', '9 Test St', Object.assign({ property_id: 'z' }, GONE), { unit: 'PH' }), row('1000091', '9 Test St', { gvc_listed: true }, { unit: 'PHA' })], [{ id: 'z', stage: 'Live', core: {} }], at);
check('a relisted home with its unit spelled another way gets no second page', relist.homes.map(h => h.mayAdd), [true, false]);
check('a missing price never blanks one', one({}, { price: null }, live, {}).price, 0);
check('the same address twice: the newer listing shows, and neither page comes off', ((p) => [p.homes.map(h => h.listing), p.left.length, p.unsure.length])(P.wanted([row('1000060', '6 Test St'), row('1000061', '6 Test St')], [], at)), [['1000061'], 0, 1]);
/* Elliman's page losing every home but one takes nothing down */
const short = P.wanted(rows.map(r => ['1000006', '1000011'].includes(r.de_listing_id) ? r : Object.assign({}, r, { last_seen: '2026-01-04T14:00:00Z' })), jobs, at);
check('a short Elliman page takes no live listing down', short.homes.map(h => h.title), plan.homes.map(h => h.title));

/* the Framer side, against a made-up site held in memory */
const S = require('../helper/site/framer.js');
function fakeSite(name) {
  const kind = { 'Property Category': 'collectionReference', 'Property Type': 'collectionReference', 'Neighborhood': 'collectionReference', 'Price Point': 'enum',
    'Bedroom Count': 'enum', 'Thumbnail Image': 'image', 'Large Thumbnail Image': 'image', 'Douglas Elliman Listing': 'link', 'Date': 'date' };
  const cases = { 'Price Point': ['Not specified', 'Up to $1M', '$1M – $3M'], 'Bedroom Count': ['Studio', '2'] };
  const fields = Object.values(S.F).concat(S.FEATURES).map(n => ({ id: 'f:' + n, name: n, type: kind[n] || (S.FEATURES.includes(n) ? 'boolean' : 'string'),
    collectionId: 'c:' + n, cases: (cases[n] || []).map(c => ({ id: 'case:' + c, name: c })) }));
  const list = (n, names) => ({ id: 'c:' + n, name: n, getFields: async () => [{ id: 't', type: 'string' }], getItems: async () => names.map(x => ({ id: 'id:' + x, fieldData: { t: { value: x } } })) });
  const log = [], items = site.map(s => ({ id: s.id, slug: s.slug, fieldData: Object.fromEntries([['Title', s.title], ['Price', s.price], ['Douglas Elliman Listing', s.link], ['Date', s.id === 'i9' ? '' : '2026-01-01T00:00:00Z']]
    .map(([n, value]) => ['f:' + n, { value }])), setAttributes: async a => log.push(['set', s.id, a.fieldData]) }));
  const homes = { id: 'p', name: 'Property', getFields: async () => fields, getItems: async () => items, addItems: async a => log.push(['add', a]), removeItems: async a => log.push(['remove', a]) };
  return { log, getProjectInfo: async () => ({ name }), getCollections: async () => [homes, list('Property Category', ['Resale', 'New Development']), list('Property Type', ['Co-op']), list('Neighborhood', ['New York City', 'New Jersey', 'Florida'])] };
}
const copy = async name => S.open(S.COPY, 'k', async () => fakeSite(name || 'Test copy'));
const refused = p => p.then(() => 'written', e => e.message);

(async () => {
  const f = await copy(), diff = P.compare(await S.read(f), plan);
  check('the site is read into the plan\'s shape', [diff.add.length, diff.update.length, diff.remove.length, diff.update[0].set.listed.to], [2, 2, 1, '']);
  const other = await S.open('abcdefghij0123456789', 'k', async () => fakeSite('Test copy')), odd = await copy('GVC site'), loose = fakeSite('Test copy');
  check('any project but the site and its test copy is refused, whatever its name', [await refused(S.write(other, plan, null, at)), await refused(S.write(loose, plan, null, at)), other.log.length + loose.log.length],
    ['That is neither the team website nor its test copy. Nothing was written.', 'That is neither the team website nor its test copy. Nothing was written.', 0]);
  const real = await S.open(S.SITE, 'k', async () => fakeSite('GVC')), mixed = await S.open(S.SITE, 'k', async () => fakeSite('GVC - Test copy'));
  check('the real site is written, and not while its name says test copy', [(await S.write(real, plan, null, at)).added, /name doesn't match/.test(await refused(S.write(mixed, plan, null, at))), mixed.log.length], [2, true, 0]);
  check('an address or a disguised id doesn\'t open', [await refused(S.open('abcdefghij01234567%38', 'k', async () => loose)), await refused(S.open('https://framer.com/projects/abcdefghij0123456789', 'k', async () => loose))].map(x => /isn't a Framer/.test(x)), [true, true]);
  check('a project not named a test copy is refused', [/name doesn't match/.test(await refused(S.write(odd, plan, null, at))), odd.log.length], [true, 0]);
  check('a test copy is written', await S.write(f, plan, null, at), { added: 2, removed: 1, updated: 2 });
  const add = f.log.find(l => l[0] === 'add')[1][1].fieldData;
  check('a new home claims no garage, garden or security, and no listed day', [S.FEATURES.map(n => add['f:' + n].value), add['f:Date'].value], [[true, false, false, false, false], null]);
  check('filters and lists get the site\'s own ids', [add['f:Bedroom Count'].value, add['f:Price Point'].value, add['f:Neighborhood'].value], ['case:Studio', 'case:Up to $1M', 'id:New York City']);
  check('the page address of a kept home is never written', f.log.filter(l => l[0] === 'set').some(l => 'slug' in l[2]), false);
  const broken = await copy(), many = await copy();
  const four = Object.assign({}, plan, { homes: plan.homes.filter(h => h.listing !== '1000001' && h.listing !== '1000007'), left: plan.left.concat(['1000001', '1000007', '1000077'].map(listing => ({ listing, why: 'x' }))) });
  site.push({ id: 'i77', slug: 'x', title: '77 Test St', price: '', link: 'https://www.elliman.com/listing/x/1000077' });
  const lots = await copy();
  check('the write itself refuses a bad read', [/^Held/.test(await refused(S.write(broken, P.wanted(rows, [], at), null, at))), broken.log.length], [true, 0]);
  check('a yes to a number of removals never waves a bad read through', /^Held/.test(await refused(S.write(broken, P.wanted([], jobs, at), { remove: 1 }, at))), true);
  check('three removals go through', (await S.write(many, four, null, at)).removed, 3);
  check('four removals are held until a person says yes to four', [/4 homes would come off/.test(await refused(S.write(lots, four, { remove: 3 }, at))), lots.log.length, (await S.write(lots, four, { remove: 4 }, at)).removed], [true, 0, 4]);
  const bad = await copy(); plan.homes[1].bedBand = '3';
  const short1 = await copy(), short2 = await copy(), was = short1.getCollections;
  short1.getCollections = async () => (await was()).map(c => c.name === 'Property' ? Object.assign({}, c, { getFields: async () => (await c.getFields()).filter(x => x.name !== 'Badge') }) : c);
  short2.getCollections = async () => (await was()).map(c => c.name === 'Neighborhood' ? Object.assign({}, c, { getItems: async () => [] }) : c);
  check('a site that lost a field, or an entry in a list, is not written', [await refused(S.write(short1, plan, null, at)), await refused(S.write(short2, plan, null, at)), short1.log.length + short2.log.length],
    ['The site no longer has these fields: Badge.', 'The site has no "nyc" under Neighborhood.', 0]);
  check('a missing filter option stops the run before any write', [/has no "3"/.test(await refused(S.write(bad, plan, null, at))), bad.log.length], [true, 0]);

  if (failures.length) { console.log(pass + ' passed, ' + failures.length + ' failed\n  ✗ ' + failures.join('\n  ✗ ')); process.exit(1); }
  console.log(pass + ' passed');
})().catch(e => { console.error(e); process.exit(1); });
