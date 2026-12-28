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
  row('1000005', '5 Test St', { last_seen: '2026-01-02T14:00:00Z' }),
  row('1000006', '6 Test St', { gvc_listed: true }, { status: 'Pending', openHouses: [{}], beds: '0', halfBaths: '1', sqft: '525' }),
  row('1000007', '7 Test St', { property_id: 'c' }, { priceChangePercent: -3 }),
  row('1000008', '8 Test St', { kind: 'rental' })
];
const jobs = [{ id: 'a', stage: 'Accepted offer', core: { propertyType: 'Co-op', yearBuilt: 1930, description: 'A made-up home.', clientNames: 'Nobody Real', notes: 'private note' } },
  { id: 'b', stage: 'Sold', core: {} }, { id: 'c', stage: 'Live', core: { yearBuilt: 2026 } }];
const plan = P.wanted(rows, jobs, new Date('2026-01-05T12:00:00Z'));

check('only ours, on Elliman now, and not closed', plan.homes.map(h => h.title), ['1 Test St 1A', '6 Test St', '7 Test St']);
check('each home left out says why', plan.left.map(l => l.why), ['closed, off market or archived in the workspace', 'another brokerage\'s listing (the team has the buyer)',
  'a second copy on Elliman, set aside in the workspace', 'not on Elliman since 2026-01-02']);
check('an accepted offer is not given away', [plan.homes[0].badge, /accepted/i.test(JSON.stringify(plan.homes))], ['', false]);
check('no client or note leaves', /Nobody Real|private note/.test(JSON.stringify(plan)), false);
check('in contract beats an open house; a cut price shows', [plan.homes[1].badge, plan.homes[2].badge], ['Contract Signed', 'Price Reduced']);
check('a studio, a half bath, a size', [plan.homes[1].bedrooms, plan.homes[1].bedBand, plan.homes[1].bathrooms, plan.homes[1].squareFeet, plan.homes[0].squareFeet], ['Studio', 'Studio', '1 + 1 Half', '525', '']);
check('new or resale, and unknown stays unsaid', plan.homes.map(h => h.category), ['Resale', '', 'New Development']);
check('price bands include their top edge', [0, 1e6, 1000001, 3e6, 5e6, 5000001].map(P.priceBand), ['Not specified', 'Up to $1M', '$1M – $3M', '$1M – $3M', '$3M – $5M', '$5M+']);

const site = [
  { id: 'i1', slug: '1-test-st-9z-new-york', title: '1 Test St 9Z', badge: '', location: 'New York, NY', link: 'https://www.elliman.com/listing/old/1000001', price: '$1,000,000', description: 'Old words.' },
  { id: 'i2', slug: '2-test-st-new-york', title: '2 Test St', link: 'https://www.elliman.com/listing/x/1000002', price: '$1,000,000' },
  { id: 'i7', slug: '7-test-st-new-york', title: '7 Test St', badge: '', location: 'New York, NY', link: 'https://www.elliman.com/listing/x/1000007', price: '$1,100,000', description: 'Stays.' },
  { id: 'i9', slug: '', title: '' }
];
const d = P.compare(site, plan);
check('added and removed', [d.add.map(h => h.title), d.remove.map(r => r.title)], [['6 Test St'], ['2 Test St']]);
check('a new home always lands on one of the two lists', d.add[0].category, 'Resale');
check('a renamed unit keeps its page address', [d.update[0].id, d.update[0].slug, d.update[0].set.title.to], ['i1', '1-test-st-9z-new-york', '1 Test St 1A']);
check('only the changed price is listed', d.prices, ['7 Test St']);
check('text we don\'t have is never blanked', 'description' in d.update[1].set, false);
check('the report prints no price', /\$\d|1,000,000|1,100,000/.test(P.report(d, plan)), false);
check('a fingerprint compares like the price', P.compare([{ id: 'i7', slug: '7-test-st-new-york', priceMark: P.mark('$1,000,000') }], plan).prices, []);
rows[0].raw.cover = 'https://example.com/a.jpg';
check('a home with no photo gets one, and one with a photo keeps it', [true, false].map(noPhoto => 'cover' in P.compare([Object.assign({}, site[0], { noPhoto })], P.wanted(rows, jobs)).update[0].set), [true, false]);
check('an empty read is held', !!P.safe(site, d, { homes: [] }), true);
check('losing most of the site is held', [!!P.safe(site, { remove: [1, 2] }, plan), P.safe(site, d, plan)], [true, '']);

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
  const f = fakeSite('Test copy'), diff = P.compare(await S.read(f), plan);
  check('the site is read into the plan\'s shape', [diff.add.length, diff.update.length, diff.remove.length, diff.update[0].set.listed.to], [1, 2, 1, '']);
  const real = fakeSite('Test copy'), odd = fakeSite('GVC site');
  check('the real site is refused', [await refused(S.write(real, S.LIVE, diff)), real.log.length], ['That is the real team website. Nothing was written.', 0]);
  check('a project not named a test copy is refused', [/isn't named/.test(await refused(S.write(odd, 'x', diff))), odd.log.length], [true, 0]);
  check('a test copy is written', await S.write(f, 'x', diff), { added: 1, removed: 1, updated: 2 });
  const add = f.log.find(l => l[0] === 'add')[1][0].fieldData;
  check('a new home claims no garage, garden or security, and no listed day', [S.FEATURES.map(n => add['f:' + n].value), add['f:Date'].value], [[true, false, false, false, false], null]);
  check('filters and lists get the site\'s own ids', [add['f:Bedroom Count'].value, add['f:Price Point'].value, add['f:Neighborhood'].value], ['case:Studio', 'case:Up to $1M', 'id:New York City']);
  check('the page address of a kept home is never written', f.log.filter(l => l[0] === 'set').some(l => 'slug' in l[2]), false);
  const bad = fakeSite('Test copy'); diff.add[0].bedBand = '3';
  check('a missing filter option stops the run before any write', [/has no "3"/.test(await refused(S.write(bad, 'x', diff))), bad.log.length], [true, 0]);

  if (failures.length) { console.log(pass + ' passed, ' + failures.length + ' failed\n  ✗ ' + failures.join('\n  ✗ ')); process.exit(1); }
  console.log(pass + ' passed');
})().catch(e => { console.error(e); process.exit(1); });
