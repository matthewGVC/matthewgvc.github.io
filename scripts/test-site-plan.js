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
    openHouses: [], priceChangePercent: null, listingUrl: 'https://www.elliman.com/listing/x/' + id }, raw) }, o);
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
check('each home left out says why', plan.left.map(l => l.why), ['sold in the workspace', 'another brokerage\'s listing (the team has the buyer)',
  'a second copy on Elliman, set aside in the workspace', 'its exclusive ended 2026-01-03, and Elliman has dropped it',
  'an older Elliman copy of a listing already shown', 'sold in the workspace']);
check('an accepted offer is not given away', [plan.homes[0].badge, /accepted/i.test(JSON.stringify(plan.homes))], ['', false]);
check('no client or note leaves', /Nobody Real|private note/.test(JSON.stringify(plan)), false);
check('in contract beats an open house; a cut price shows', [plan.homes[2].badge, plan.homes[3].badge], ['Contract Signed', 'Price Reduced']);
check('a studio, a half bath, a size', [plan.homes[2].bedrooms, plan.homes[2].bedBand, plan.homes[2].bathrooms, plan.homes[2].squareFeet, plan.homes[0].squareFeet], ['Studio', 'Studio', '1 + 1 Half', '525', '']);
check('new or resale, and unknown stays unsaid', plan.homes.map(h => h.category), ['Resale', '', '', 'New Development']);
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
rows[0].raw.cover = 'https://example.com/a.jpg';
check('a home with no photo gets one, and one with a photo keeps it', [true, false].map(noPhoto => 'cover' in P.compare([Object.assign({}, site[0], { noPhoto })], P.wanted(rows, jobs)).update[0].set), [true, false]);
const at = new Date('2026-01-05T20:00:00Z'), held = (p, s, x) => P.hold(s || site, Object.assign({}, d, x), p, at);
check('a good run is not held', held(plan), '');
check('an empty Elliman read is held', /came back empty/.test(held(P.wanted([], jobs, at))), true);
check('an empty or short workspace read is held', [/without 5 of/.test(held(P.wanted(rows, [], at))), /without 1 of/.test(held(P.wanted(rows, jobs.filter(j => j.id !== 'c'), at)))], [true, true]);
check('an old read is held', /last read on/.test(P.hold(site, d, plan, new Date('2026-01-20T20:00:00Z'))), true);
check('an empty read of the site is held', /own list came back empty/.test(held(plan, [])), true);
check('more than three off at once is held, three are not', [/4 homes would come off/.test(held(plan, null, { remove: [1, 2, 3, 4] })), held(plan, null, { remove: [1, 2, 3] })], [true, '']);
check('a home we know nothing about is kept, not removed', ((x) => [x.remove.length, x.kept])(P.compare([{ id: 'z', slug: 'z', title: 'Unknown', link: '' }], plan)), [0, ['Unknown']]);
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
const refused = p => p.then(() => 'written', e => e.message);

(async () => {
  const f = fakeSite('Test copy'), ok = { now: at }, diff = P.compare(await S.read(f), plan);
  check('the site is read into the plan\'s shape', [diff.add.length, diff.update.length, diff.remove.length, diff.update[0].set.listed.to], [2, 2, 1, '']);
  const real = fakeSite('Test copy'), odd = fakeSite('GVC site');
  check('the real site is refused', [await refused(S.write(real, S.LIVE, plan, ok)), real.log.length], ['That is the real team website. Nothing was written.', 0]);
  check('a project not named a test copy is refused', [/isn't named/.test(await refused(S.write(odd, 'x', plan, ok))), odd.log.length], [true, 0]);
  check('a test copy is written', await S.write(f, 'x', plan, ok), { added: 2, removed: 1, updated: 2 });
  const add = f.log.find(l => l[0] === 'add')[1][1].fieldData;
  check('a new home claims no garage, garden or security, and no listed day', [S.FEATURES.map(n => add['f:' + n].value), add['f:Date'].value], [[true, false, false, false, false], null]);
  check('filters and lists get the site\'s own ids', [add['f:Bedroom Count'].value, add['f:Price Point'].value, add['f:Neighborhood'].value], ['case:Studio', 'case:Up to $1M', 'id:New York City']);
  check('the page address of a kept home is never written', f.log.filter(l => l[0] === 'set').some(l => 'slug' in l[2]), false);
  const broken = fakeSite('Test copy'), many = fakeSite('Test copy'), four = Object.assign({}, plan, { homes: plan.homes.filter(h => h.listing !== '1000001' && h.listing !== '1000007'),
    left: plan.left.concat(['1000001', '1000007'].map(listing => ({ listing, why: 'x' }))) });
  check('the write itself refuses a bad read', [/^Held/.test(await refused(S.write(broken, 'x', P.wanted(rows, [], at), ok))), broken.log.length], [true, 0]);
  check('a yes to a number of removals never waves a bad read through', /^Held/.test(await refused(S.write(broken, 'x', P.wanted([], jobs, at), { now: at, removals: 1 }))), true);
  check('three removals go through', (await S.write(many, 'x', four, ok)).removed, 3);
  const bad = fakeSite('Test copy'); plan.homes[1].bedBand = '3';
  check('a missing filter option stops the run before any write', [/has no "3"/.test(await refused(S.write(bad, 'x', plan, ok))), bad.log.length], [true, 0]);

  if (failures.length) { console.log(pass + ' passed, ' + failures.length + ' failed\n  ✗ ' + failures.join('\n  ✗ ')); process.exit(1); }
  console.log(pass + ' passed');
})().catch(e => { console.error(e); process.exit(1); });
