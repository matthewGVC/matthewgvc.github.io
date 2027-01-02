/* ============================================================
   Browser test for the Listing Cheat Sheet (tools/cheat-sheet/): a unit in a
   building shows the building's facts, the unit's own value overrides, a unit
   with no building shows only its own, and load() reads the building through
   the unit's place. Made-up jobs and buildings only; Supabase is mocked.

     BASE=http://127.0.0.1:8094 node scripts/test-cheat-sheet.js

   Needs the static server running from the repo root first:
     python -m http.server 8094 --bind localhost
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
const unit = over => Object.assign({ id: 'p-unit', slug: '1-example-tower-4a', label: '1 Example Tower, Residence 4A', market: 'NYC', kind: 'sale', stage: 'Live',
  core: { address: '1 Example Tower', unit: '4A', price: 2250000, beds: 2, baths: 2, propertyType: 'Co-op', facts: { price: rec(2250000, 'DE'), beds: rec(2, 'DE'), baths: rec(2, 'DE') } } }, over || {});

const dl = async page => page.$$eval('.cs dt', dts => dts.map(dt => [dt.textContent, dt.nextElementSibling.textContent]));

(async () => {
  const browser = await chromium.launch();
  const OWNER = [{ name: 'Matt Bloomfield', initials: 'MB', role: 'owner', market: 'NYC' }];
  const open = async (init, members) => {
    const ctx = await browser.newContext({ viewport: { width: 1400, height: 1000 } });
    const page = await ctx.newPage();
    const errors = [], reqs = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('request', r => { if (/\/rest\/v1\//.test(r.url())) reqs.push(decodeURIComponent(r.url().split('/rest/v1/')[1])); });
    await page.addInitScript(() => localStorage.setItem('gvc.props.session', JSON.stringify({ access_token: 't', refresh_token: 'r', expires_at: Date.now() + 1e8 })));
    if (init) await init(page);
    // stage 8: the printed sheet asks who is signed in (GVC_SEES), so every stub answers for the members table (registered last, so it wins)
    await page.route('**/rest/v1/members*', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(members || OWNER) }));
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

  /* an iPhone keeps its own margins and lays the page out 7.5in by about 9.25in (measured from a print preview, 2026-12-29): the paper here is that
     size, and the iPhone's own rules are switched on by hand, as this browser doesn't know -webkit-touch-callout */
  const pagesOf = async () => { const s = (await t.page.pdf({ preferCSSPageSize: true, printBackground: true })).toString('latin1'); return (s.match(/\/Type\s*\/Page[^s]/g) || []).length; };
  const letter = await pagesOf();
  await t.page.addStyleTag({ content: '@page{size:7.5in 9.25in;margin:0}' });
  const spill = await pagesOf();
  const found = await t.page.evaluate(() => { const st = [...document.querySelectorAll('style')].find(s => s.textContent.includes('@supports (-webkit-touch-callout:none)'));
    if (st) st.textContent = st.textContent.replace('@supports (-webkit-touch-callout:none)', '@supports (display:block)'); return !!st; });
  check('printed: one Letter page; on an iPhone\'s page the full size would run on to a second, its own size keeps it on one', [letter, spill, found, await pagesOf()], [1, 2, true, 1]);
  if (process.env.SHOTS) require('fs').writeFileSync(process.env.SHOTS + '/cheat-iphone.pdf', await t.page.pdf({ preferCSSPageSize: true, printBackground: true }));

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
  /* a full sheet with the empty lines on: everything stays on the page (min-height:0 on .cs-body lets fit() see it), and more than a page can hold says so */
  const fitOf = (job, words) => t.page.evaluate(([j, w]) => {
    Object.keys(j.building.facts).forEach(k => { const f = j.building.facts[k]; if (w && f && typeof f === 'object' && typeof f.value === 'string') f.value = w; });
    const b = document.getElementById('blanks'); if (!b.checked) b.click(); window.__render(j);
    return new Promise(ok => setTimeout(() => {
      const page = document.querySelector('.cs').getBoundingClientRect(), foot = document.querySelector('.cs-foot').getBoundingClientRect(), warn = document.getElementById('warnGeneral');
      const out = [...document.querySelectorAll('.cs-sec dd')].filter(d => { const r = d.getBoundingClientRect(); return r.bottom > foot.top + 1 || r.right > page.right + 1; }).length;
      ok({ foot: foot.bottom <= page.bottom + 1, out: out, warned: !warn.hidden, shown: warn.closest('details').open });
    }, 300));
  }, [job, words]);
  const line = 'Made-up words for a long fact, ';
  check('the empty lines, a short sheet: all on the page, no warning', await fitOf(unit({ building }), ''), { foot: true, out: 0, warned: false, shown: false });
  const long = [2, 4, 6, 8, 10].map(k => line.repeat(k)), seen = [];
  for (const w of long) seen.push(await fitOf(unit({ building }), w));
  check('the empty lines, longer and longer facts: the foot is always on the page, and a line past it always warns', seen.map(s => s.foot && (s.out === 0 || (s.warned && s.shown))), long.map(() => true));
  const huge = await fitOf(unit({ building }), line.repeat(60));
  check('far too much for one page: the warning shows, opened', [huge.warned, huge.shown], [true, true]);
  await t.page.evaluate(() => document.getElementById('blanks').click());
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
      const u = new URL(r.request().url()), table = u.pathname.split('/').pop().replace(/_seen$/, '');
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
      const u = new URL(r.request().url()), table = u.pathname.split('/').pop().replace(/_seen$/, '');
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
      const u = new URL(r.request().url()), table = u.pathname.split('/').pop().replace(/_seen$/, '');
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
    [['Details', [['Price', '$2,250,000'], ['Beds', '2'], ['Baths', '2 + 1 half'], ['Sq ft', '1,200 sq ft']]], ['Building costs', [['Utilities', 'Heat included']]],
      ['Board and building rules', [['Pets', 'Cats and small dogs']]], ['About the building', [['Property type', 'Co-op'], ['Units in the building', '120']]], ['Keys and management', [['Keys', 'Keys with the doorman']]]]);
  check('the printed sheet has a heading per half: The apartment before Details, The building before Building costs, nothing else', await t.page.$$eval('.cs-body .cs-half, .cs-body .cs-sec', els => els.map(e => e.classList.contains('cs-half') ? 'half:' + e.textContent : e.querySelector('h3').textContent)),
    ['half:The apartment', 'Details', 'half:The building', 'Building costs', 'Board and building rules', 'About the building', 'Keys and management']);
  check('print: each half heading is wrapped with its first section in one block that does not break (so it never sits alone at a column foot), and later sections are not', await t.page.$$eval('.cs-body > *', els => els.map(e => [e.className, e.className === 'cs-first' ? [e.children[0].className, e.children[1].className, getComputedStyle(e).breakInside] : null])),
    [['cs-first', ['cs-half', 'cs-sec', 'avoid']], ['cs-first', ['cs-half', 'cs-sec', 'avoid']], ['cs-sec', null], ['cs-sec', null], ['cs-sec', null]]);
  check('print: a half heading is visibly larger than a section heading (at least twice the size)', await t.page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('.cs-half')).fontSize) >= 2 * parseFloat(getComputedStyle(document.querySelector('.cs-sec h3')).fontSize)), true);
  check('no pied-a-terre line when the numbers are not there', await t.page.$$eval('.cs-pied', e => e.length), 0);
  const withPied = SNAP(Object.assign({}, building, { facts: Object.assign({}, building.facts, { totalShares: rec(45605, 'Matt'), buildingTaxBase: rec(19170000, 'Matt'), taxYear: rec(2025, 'Matt') }) }));
  withPied.core.unitShares = 2350;
  await t.page.evaluate(job => window.__render(job), withPied);
  await t.page.waitForTimeout(150);
  check('"Board and building rules" carries the pied-a-terre line first, with the rules, and the rest of the sheet is unchanged', [await t.page.$$eval('.cs-sec', ss => ss.filter(s => s.querySelector('h3').textContent === 'Board and building rules').map(s => [s.querySelector('.cs-pied').textContent, s.children[1].className, s.querySelectorAll('dt').length])),
    (await secs(t.page)).map(x => x[0])], [[['Unit\'s share of the assessed value: $987,819 (5.15% of the shares)', 'cs-pied', 1]], ['Details', 'Building costs', 'Board and building rules', 'About the building', 'Keys and management']]);
  const noRules = SNAP(Object.assign({}, building, { facts: Object.assign({}, building.facts, { petPolicy: undefined, totalShares: rec(45605, 'Matt'), buildingTaxBase: rec(19170000, 'Matt'), taxYear: rec(2025, 'Matt') }) }));
  noRules.core.unitShares = 2350;
  await t.page.evaluate(job => window.__render(job), noRules);
  await t.page.waitForTimeout(150);
  check('a building with no rule rows still gets Board and building rules for the pied-a-terre line, between Building costs and About the building, no rows', [(await secs(t.page)).map(x => x[0]), await t.page.$$eval('.cs-sec', ss => ss.filter(s => s.querySelector('h3').textContent === 'Board and building rules').map(s => [s.querySelector('.cs-pied').textContent.slice(0, 20), s.querySelectorAll('dt').length]))],
    [['Details', 'Building costs', 'Board and building rules', 'About the building', 'Keys and management'], [['Unit\'s share of the ', 0]]]);
  check('the printed sheet\'s sub line says Active where the stored stage is Live, as the screen does', (await t.page.$eval('.cs-sub', e => e.textContent)).split(' · ').slice(-1), ['Active']);
  const sheetText = await t.page.evaluate(() => document.body.innerText);
  check('the printed page shows no seller or attorney text', /seller|attorney/i.test(sheetText), false);
  await t.ctx.close();

  // a deal_sellers row in the network stub: the tool never asks for it, and none of its text reaches the page
  const asked = [];
  const row = (id, label, market, stage) => ({ id, slug: id, label, kind: 'sale', market, stage, core: {} });
  const PICK_ROWS = [row('a-live', 'A Live Deal', 'NYC', 'Live'), row('b-prep', 'B Prep Deal', 'NYC', 'Prep'), row('c-sold', 'C Sold Deal', 'NYC', 'Sold'),
    row('d-nj', 'D NJ Deal', 'NJ', 'Live'), row('e-pitch', 'E Pitch', 'NYC', 'Pitch'), row('f-arch', 'F Archived Deal', 'NYC', 'Archived')];
  t = await open(async page => {
    await page.route('**/auth/v1/user', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'u1', email: 'a@example.com' }) }));
    await page.route('**/rest/v1/**', r => {
      const u = new URL(r.request().url()), table = u.pathname.split('/').pop().replace(/_seen$/, '');
      asked.push(table);
      const json = b => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });
      if (table === 'deal_sellers') return json([{ property_id: 'p1', sellers: 'Pat Example', attorney_name: 'Alex Lawyer', attorney_phone: '212-555-0100', attorney_email: 'alex@example.com' }]);
      if (table === 'properties' && u.searchParams.get('slug')) return json([Object.assign({ id: 'p1' }, unit({ place_id: 'pl-1' }))]);
      if (table === 'properties') return json(PICK_ROWS);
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
      const u = new URL(r.request().url()), table = u.pathname.split('/').pop().replace(/_seen$/, '');
      r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(table === 'properties' && u.searchParams.get('slug') ? [unit({ market: 'NJ', slug: 'nj-house', place_id: null })] : []) });
    });
  });
  await t.page.goto(BASE + '/tools/cheat-sheet/?listing=nj-house', { waitUntil: 'networkidle' });
  await t.page.waitForTimeout(400);
  check('a non-NYC address: "The Cheat Sheet is for New York listings."', [(await t.page.$eval('.cs-empty', e => e.textContent)).includes('The Cheat Sheet is for New York listings.'), await t.page.$$eval('.cs-sec', e => e.length)], [true, 0]);
  await t.ctx.close();

  /* ---------- stage 8: who may open the printed sheet (not behind the tool gate, but behind the rules) ---------- */
  const scopedOpen = async (members, slug, listingRow) => {
    const seen = [];
    const x = await open(async page => {
      await page.route('**/auth/v1/user', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'u1', email: 'a@example.com' }) }));
      await page.route('**/rest/v1/**', r => {
        const u = new URL(r.request().url()), table = u.pathname.split('/').pop().replace(/_seen$/, '');
        seen.push(table);
        const json = b => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });
        if (table === 'properties' && u.searchParams.get('slug')) { const hit = PICK_ROWS.concat([listingRow]).filter(Boolean).filter(r2 => 'eq.' + r2.slug === u.searchParams.get('slug')); return json(hit); }
        if (table === 'properties') return json(PICK_ROWS);
        return json([]);
      });
    }, members);
    await x.page.goto(BASE + '/tools/cheat-sheet/' + (slug ? '?listing=' + slug : ''), { waitUntil: 'networkidle' });
    await x.page.waitForTimeout(500);
    x.seen = seen;
    x.pickNames = () => x.page.$$eval('#pick option', os => os.map(o => o.textContent));
    x.cs = () => x.page.$eval('.cs-empty', e => e.textContent).catch(() => null);
    return x;
  };
  const AGENT = [{ name: 'Nina York', initials: 'NY', role: 'team', market: 'NYC' }];
  const NYC_SOLD = row('c-sold', 'C Sold Deal', 'NYC', 'Sold');
  t = await scopedOpen(AGENT, '');
  check('a NYC agent: the picker is the live NYC deals, and "Include sold and archived" is not drawn', [await t.pickNames(), await t.page.$eval('#closed', e => e.closest('label').hidden + ':' + getComputedStyle(e.closest('label')).display)], [['Pick a listing', 'A Live Deal', 'B Prep Deal'], 'true:none']);   // the computed display too: .cs-check sets display:flex
  await t.ctx.close();
  t = await scopedOpen(AGENT, 'c-sold');
  check('a NYC agent opening a sold listing by link: the one line, and the switch stays off', [(await t.cs()).includes('This listing isn\'t live.'), await t.page.$$eval('.cs-sec', e => e.length), await t.page.isChecked('#closed')], [true, 0, false]);
  await t.ctx.close();
  t = await scopedOpen(AGENT, 'a-live');
  const back = () => t.page.$eval('.mast-lockup', a => [a.querySelector('.mast-label').textContent, a.getAttribute('href')]);
  check('a person who isn\'t the owner goes back to the Cheat Sheet, at this listing', await back(), ['Cheat Sheet', '../../workspace/cheat-sheet/?listing=a-live']);
  await t.ctx.close();
  t = await scopedOpen([{ name: 'Matt Bloomfield', initials: 'MB', role: 'owner' }], 'a-live');
  check('the owner still goes back to All tools', await back(), ['All tools', '../../workspace/tools/']);
  await t.ctx.close();
  t = await scopedOpen(AGENT, 'd-nj');
  check('a NYC agent opening a New Jersey listing by link: the one line', [(await t.cs()).includes('This listing isn\'t in your state.'), await t.page.$$eval('.cs-sec', e => e.length)], [true, 0]);
  await t.ctx.close();
  t = await scopedOpen([{ name: 'Olly Ops', initials: 'OO', role: 'ops', market: 'NYC' }], 'c-sold');
  check('NYC ops: the switch is drawn, a sold listing opens by link and turns it on', [await t.page.$eval('#closed', e => e.closest('label').hidden + ':' + getComputedStyle(e.closest('label')).display), (await t.page.$eval('.cs h2', e => e.textContent)), await t.page.isChecked('#closed')], ['false:flex', 'C Sold Deal', true]);
  await t.ctx.close();
  for (const [label, members] of [['an NJ agent', [{ name: 'Nina Jersey', initials: 'NJ', role: 'team', market: 'NJ' }]], ['James (NJ and FL)', [{ name: 'James Huber', initials: 'JH', role: 'ops', market: 'NJ', markets: ['NJ', 'FL'] }]],
    ['the shared sign-in', [{ name: 'Team (shared)', initials: 'GVC', role: 'shared' }]]]) {
    t = await scopedOpen(members, 'a-live');
    check(label + ': the printed Cheat Sheet is not part of their workspace; nothing is listed or read', [(await t.cs()).includes('This page isn\'t part of your workspace.'), t.seen.filter(x => x === 'properties' || x === 'places'), await t.page.$eval('#pick', e => e.disabled)], [true, [], true]);
    await t.ctx.close();
  }

  await browser.close();
  console.log('\n  ' + pass + ' passed' + (failures.length ? ', ' + failures.length + ' failed' : ''));
  if (failures.length) { console.log('\n  ' + failures.join('\n\n  ') + '\n'); process.exit(1); }
  console.log();
})().catch(e => { console.error(e); process.exit(1); });
