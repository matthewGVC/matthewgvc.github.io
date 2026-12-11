/* ============================================================
   Browser test for the Listing Cheat Sheet (tools/cheat-sheet/): a unit in a
   building shows the building's facts, the unit's own value overrides, a unit
   with no building shows only its own, and load() reads the building through
   the unit's place. Made-up jobs and buildings only; Supabase is mocked.

     BASE=http://127.0.0.1:8094 node scripts/test-cheat-sheet.js

   Needs the static server running from the repo root first:
     python -m http.server 8094
   ============================================================ */
'use strict';

const { chromium } = require('playwright');
const BASE = process.env.BASE || 'http://localhost:8080';

let pass = 0;
const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}

const rec = (value, source) => ({ value, source, bySource: { [source]: value } });
const building = { id: 'b-1', key: 'example-tower', label: '1 Example Tower', version: 2,
  facts: { petPolicy: { value: 'Cats and small dogs', source: 'Matt' }, keys: { value: 'Keys with the doorman', source: 'Matt' }, buildingUnits: { value: 120, source: 'Matt' }, utilities: { value: 'Heat included', source: 'Matt' } } };
const unit = over => Object.assign({ slug: '1-example-tower-4a', label: '1 Example Tower, Residence 4A', market: 'NYC', kind: 'sale', stage: 'Live',
  core: { address: '1 Example Tower', unit: '4A', price: 2250000, beds: 2, baths: 2, propertyType: 'Co-op', facts: { price: rec(2250000, 'DE'), beds: rec(2, 'DE'), baths: rec(2, 'DE') } } }, over || {});

const dl = async page => page.$$eval('.cs dt', dts => dts.map(dt => [dt.textContent, dt.nextElementSibling.textContent]));

(async () => {
  const browser = await chromium.launch();
  const open = async (init) => {
    const ctx = await browser.newContext({ viewport: { width: 1400, height: 1000 } });
    const page = await ctx.newPage();
    const errors = [], reqs = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('request', r => { if (/\/rest\/v1\//.test(r.url())) reqs.push(decodeURIComponent(r.url().split('/rest/v1/')[1])); });
    await page.addInitScript(() => localStorage.setItem('gvc.props.session', JSON.stringify({ access_token: 't', refresh_token: 'r', expires_at: Date.now() + 1e8 })));
    if (init) await init(page);
    return { ctx, page, errors, reqs };
  };

  /* ---------- __render: a ready job, no network ---------- */
  let t = await open(page => page.addInitScript(() => { window.__noNetwork = true; }));
  await t.page.goto(BASE + '/tools/cheat-sheet/', { waitUntil: 'networkidle' });
  await t.page.evaluate(job => window.__render(job), unit({ building }));
  await t.page.waitForTimeout(150);
  let rows = await dl(t.page);
  const val = n => (rows.find(r => r[0] === n) || [])[1];
  check('a unit in a building shows the building\'s facts', [val('Pets'), val('Keys'), val('Units in the building'), val('Utilities')], ['Cats and small dogs', 'Keys with the doorman', '120', 'Heat included']);
  check('the unit\'s own facts are still there', [val('Price'), val('Beds')], ['$2,250,000', '2']);
  check('render made no requests', t.reqs, []);

  const own = unit({ building });
  own.core.facts.petPolicy = rec('No pets in this unit', 'Matt');
  own.core.petPolicy = 'No pets in this unit';
  await t.page.evaluate(job => window.__render(job), own);
  await t.page.waitForTimeout(150);
  rows = await dl(t.page);
  check('a unit with its own value shows it, not the building\'s', [val('Pets'), val('Keys')], ['No pets in this unit', 'Keys with the doorman']);

  await t.page.evaluate(job => window.__render(job), unit());
  await t.page.waitForTimeout(150);
  rows = await dl(t.page);
  check('a unit with no building shows only its own facts', [val('Pets'), val('Keys'), val('Price')], [undefined, undefined, '$2,250,000']);

  await t.page.evaluate(job => window.__render(job), unit({ market: 'NJ', building: null }));
  await t.page.waitForTimeout(150);
  rows = await dl(t.page);
  check('a null building is none (NJ, FL)', [val('Pets'), val('Price')], [undefined, '$2,250,000']);
  check('no page errors', t.errors, []);
  await t.ctx.close();

  /* ---------- load(): the unit, then its place's building ---------- */
  const listing = unit({ place_id: 'pl-1' });
  const flows = [];
  t = await open(async page => {
    await page.route('**/auth/v1/user', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'u1', email: 'a@example.com' }) }));
    await page.route('**/rest/v1/**', r => {
      const u = new URL(r.request().url()), table = u.pathname.split('/').pop();
      const json = b => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });
      flows.push(table);
      if (table === 'properties' && u.searchParams.get('slug')) return json([listing]);
      if (table === 'properties') return json([]);
      if (table === 'places') return json(flows.__noBuilding ? [{ buildings: null }] : [{ buildings: building }]);
      return json([]);
    });
  });
  await t.page.goto(BASE + '/tools/cheat-sheet/?listing=' + listing.slug, { waitUntil: 'networkidle' });
  await t.page.waitForTimeout(500);
  rows = await dl(t.page);
  const q = t.reqs.find(r => /^properties\?slug=/.test(r)) || '';
  const pq = t.reqs.find(r => /^places\?/.test(r)) || '';
  check('load: asks for the unit\'s place id', /select=[^&]*place_id/.test(q), true);
  check('load: reads the place\'s building by id', [/^places\?id=eq\.pl-1&select=buildings\(id,key,label,facts,version\)$/.test(pq)], [true]);
  check('load: the sheet shows the building\'s facts', [val('Pets'), val('Keys')], ['Cats and small dogs', 'Keys with the doorman']);
  check('load: no page errors', t.errors, []);
  await t.ctx.close();

  // a unit with no place asks for no building; a failed building read leaves the unit's own facts
  const noPlace = unit();
  t = await open(async page => {
    await page.route('**/auth/v1/user', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'u1', email: 'a@example.com' }) }));
    await page.route('**/rest/v1/**', r => {
      const u = new URL(r.request().url()), table = u.pathname.split('/').pop();
      r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(table === 'properties' && u.searchParams.get('slug') ? [noPlace] : []) });
    });
  });
  await t.page.goto(BASE + '/tools/cheat-sheet/?listing=' + noPlace.slug, { waitUntil: 'networkidle' });
  await t.page.waitForTimeout(400);
  rows = await dl(t.page);
  check('load: a unit with no place reads no building', [t.reqs.some(r => /^places\?/.test(r)), val('Price'), val('Pets')], [false, '$2,250,000', undefined]);
  await t.ctx.close();

  const failing = unit({ place_id: 'pl-2' });
  t = await open(async page => {
    await page.route('**/auth/v1/user', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'u1', email: 'a@example.com' }) }));
    await page.route('**/rest/v1/**', r => {
      const u = new URL(r.request().url()), table = u.pathname.split('/').pop();
      if (table === 'places') return r.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ message: 'boom' }) });
      r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(table === 'properties' && u.searchParams.get('slug') ? [failing] : []) });
    });
  });
  await t.page.goto(BASE + '/tools/cheat-sheet/?listing=' + failing.slug, { waitUntil: 'networkidle' });
  await t.page.waitForTimeout(600);
  rows = await dl(t.page);
  check('load: a building that cannot be read leaves the unit\'s own facts', [val('Price'), val('Pets')], ['$2,250,000', undefined]);
  await t.ctx.close();


  /* ---------- stage 7: the shared renderer, the pied-a-terre line, no seller text, the picker, a non-NYC address ---------- */
  const SNAP = building2 => ({ market: 'NYC', kind: 'sale', stage: 'Live', slug: 'x', label: '1 Example Tower, Residence 4A', building: building2,
    core: { address: '1 Example Tower', unit: '4A', price: 2250000, beds: 2, baths: 2, halfBaths: 1, sqft: 1200, propertyType: 'Co-op', agentIds: ['elyse-gutman'],
      facts: { price: rec(2250000, 'DE'), beds: rec(2, 'DE'), baths: rec(2, 'DE'), halfBaths: rec(1, 'DE'), sqft: rec(1200, 'DE') } } });
  const secs = page => page.$$eval('.cs-sec', ss => ss.map(s => [s.querySelector('h3').textContent, [...s.querySelectorAll('dt')].map(d => [d.textContent, d.nextElementSibling.textContent])]));
  t = await open(page => page.addInitScript(() => { window.__noNetwork = true; }));
  await t.page.goto(BASE + '/tools/cheat-sheet/', { waitUntil: 'networkidle' });
  await t.page.evaluate(job => window.__render(job), SNAP(building));
  await t.page.waitForTimeout(150);
  // taken from the tool before its sections moved into GVC_CHEAT (the same job, the old inline code)
  check('the printed rows are what the tool drew before the move (snapshot)', await secs(t.page),
    [['The apartment', [['Price', '$2,250,000'], ['Beds', '2'], ['Baths', '2 + 1 half'], ['Sq ft', '1,200 sq ft']]], ['The money', [['Utilities', 'Heat included']]],
      ['Board and building rules', [['Pets', 'Cats and small dogs']]], ['The building', [['Property type', 'Co-op'], ['Units in the building', '120']]], ['Keys and management', [['Keys', 'Keys with the doorman']]]]);
  check('no pied-a-terre line when the numbers are not there', await t.page.$$eval('.cs-pied', e => e.length), 0);
  const withPied = SNAP(Object.assign({}, building, { facts: Object.assign({}, building.facts, { totalShares: rec(45605, 'Matt'), buildingTaxBase: rec(19170000, 'Matt'), taxYear: rec(2025, 'Matt') }) }));
  withPied.core.unitShares = 2350;
  await t.page.evaluate(job => window.__render(job), withPied);
  await t.page.waitForTimeout(150);
  check('"The money" carries the pied-a-terre line, and the rest of the sheet is unchanged', [await t.page.$$eval('.cs-sec', ss => ss.filter(s => s.querySelector('h3').textContent === 'The money').map(s => s.querySelector('.cs-pied').textContent)),
    (await secs(t.page)).map(x => x[0])], [['Unit\'s share of the assessed value: $987,819 (5.15% of the shares)'], ['The apartment', 'The money', 'Board and building rules', 'The building', 'Keys and management']]);
  const sheetText = await t.page.evaluate(() => document.body.innerText);
  check('the printed page shows no seller or attorney text', /seller|attorney/i.test(sheetText), false);
  check('the tool\'s own script never names the seller table', /deal_sellers|save_deal_sellers/.test(require('fs').readFileSync(require('path').join(__dirname, '..', 'tools', 'cheat-sheet', 'index.html'), 'utf8')), false);
  await t.ctx.close();

  // a deal_sellers row in the network stub: the tool never asks for it, and none of its text reaches the page
  const asked = [];
  t = await open(async page => {
    await page.route('**/auth/v1/user', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'u1', email: 'a@example.com' }) }));
    await page.route('**/rest/v1/**', r => {
      const u = new URL(r.request().url()), table = u.pathname.split('/').pop();
      asked.push(table);
      const json = b => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });
      if (table === 'deal_sellers') return json([{ property_id: 'p1', sellers: 'Pat Example', attorney_name: 'Alex Lawyer', attorney_phone: '212-555-0100', attorney_email: 'alex@example.com' }]);
      if (table === 'properties' && u.searchParams.get('slug')) return json([Object.assign({ id: 'p1' }, unit({ place_id: 'pl-1' }))]);
      if (table === 'properties') return json([{ slug: 'a-live', label: 'A Live Deal', market: 'NYC', stage: 'Live' }, { slug: 'b-prep', label: 'B Prep Deal', market: 'NYC', stage: 'Prep' }, { slug: 'c-sold', label: 'C Sold Deal', market: 'NYC', stage: 'Sold' },
        { slug: 'd-nj', label: 'D NJ Deal', market: 'NJ', stage: 'Live' }, { slug: 'e-pitch', label: 'E Pitch', market: 'NYC', stage: 'Pitch' }, { slug: 'f-arch', label: 'F Archived Deal', market: 'NYC', stage: 'Archived' }]);
      if (table === 'places') return json([{ buildings: building }]);
      return json([]);
    });
  });
  await t.page.goto(BASE + '/tools/cheat-sheet/?listing=' + listing.slug, { waitUntil: 'networkidle' });
  await t.page.waitForTimeout(500);
  const pickNames = () => t.page.$$eval('#pick option', os => os.map(o => o.textContent));
  check('print: the seller table is never asked for, and no seller text is on the sheet', [asked.includes('deal_sellers'), /Pat Example|Alex Lawyer|212-555-0100|alex@example\.com/.test(await t.page.evaluate(() => document.body.innerText))], [false, false]);
  check('the picker lists the NYC live deals by name, no NJ, pitch, sold or archived', await pickNames(), ['Pick a listing', 'A Live Deal', 'B Prep Deal']);
  await t.page.check('#closed');
  check('"Include sold and archived" adds them', await pickNames(), ['Pick a listing', 'A Live Deal', 'B Prep Deal', 'C Sold Deal', 'F Archived Deal']);
  check('the printed sheet makes no seller request (print)', asked.filter(x => /seller/.test(x)), []);
  await t.ctx.close();

  // a non-NYC address: a plain sentence in the empty box, never a blank page
  t = await open(async page => {
    await page.route('**/auth/v1/user', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'u1', email: 'a@example.com' }) }));
    await page.route('**/rest/v1/**', r => {
      const u = new URL(r.request().url()), table = u.pathname.split('/').pop();
      r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(table === 'properties' && u.searchParams.get('slug') ? [unit({ market: 'NJ', slug: 'nj-house', place_id: null })] : []) });
    });
  });
  await t.page.goto(BASE + '/tools/cheat-sheet/?listing=nj-house', { waitUntil: 'networkidle' });
  await t.page.waitForTimeout(400);
  check('a non-NYC address: "The Cheat Sheet is for New York listings."', [(await t.page.$eval('.cs-empty', e => e.textContent)).includes('The Cheat Sheet is for New York listings.'), await t.page.$$eval('.cs-sec', e => e.length)], [true, 0]);
  await t.ctx.close();

  await browser.close();
  console.log('\n  ' + pass + ' passed' + (failures.length ? ', ' + failures.length + ' failed' : ''));
  if (failures.length) { console.log('\n  ' + failures.join('\n\n  ') + '\n'); process.exit(1); }
  console.log();
})().catch(e => { console.error(e); process.exit(1); });
