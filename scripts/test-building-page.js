/* ============================================================
   Browser test for the building page (workspace/building/, assets/js/building-page.js, assets/css/building.css), plan R2 section 2c.

   What it holds the page to: the building's facts with the unknown ones as one quiet line per section; "(from our listing 12E)" on flip tax and
   financing, both values when two apartments disagree; Our listings here now without Pitch or a buy-side deal; and THE CUT: an agent gets
   nothing from a closed listing (not the Before list, not a fact taken from one), the owner sees Before with a year; no seller,
   attorney, buyer, price or offer text anywhere in the page even though the made-up rows carry a price (and the seller table is
   never read); a building with no facts; a malformed id makes no request at all; an id that matches nothing; 390 px wide with no
   sideways scroll; and the "To change a fact, open a listing above and change it on that listing\'s page." line for owner, admin and ops only.
   Made-up buildings, listings, sellers and prices only; Supabase is mocked by request interception.

     BASE=http://localhost:8097 node scripts/test-building-page.js
     SHOTS=<dir>  also saves building-page-phone.png and building-page-desktop.png from the real page (made-up building)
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

const rec = (value, source) => ({ value, source: source || 'Matt', bySource: { [source || 'Matt']: value } });
const B1 = '0b1d0000-0000-4000-8000-000000000001', B2 = '0b1d0000-0000-4000-8000-000000000002', B3 = '0b1d0000-0000-4000-8000-000000000003', NOPE = '0b1d0000-0000-4000-8000-0000000000ff';
const BUILDINGS = [
  { id: B1, key: 'example-tower', label: '1 Example Tower', version: 3, facts: {
    petPolicy: rec('Cats and small dogs'), keys: rec('Keys with the doorman'), utilities: rec('Heat included'), bikes: rec('Bike room, six month waitlist'),
    managementContacts: rec('Pat Manager, 212-555-0101'), buildingUnits: rec(120), buildingNotes: rec('Roof deck closes at 10 pm'), totalShares: rec(45605), buildingTaxBase: rec(19170000) } },
  { id: B2, key: 'empty-hall', label: '8 Empty Hall', version: 1, facts: {} },
  { id: B3, key: 'long-hall', label: '9 Long Hall', version: 1, facts: { managementContacts: rec('Management' + 'x'.repeat(140)), petPolicy: rec('P' + 'y'.repeat(120)) } }
];
const PLACES = [
  { id: 'pl-12e', building_id: B1 }, { id: 'pl-4a', building_id: B1 }, { id: 'pl-5c', building_id: B1 }, { id: 'pl-6d', building_id: B1 }, { id: 'pl-7p', building_id: B1 }, { id: 'pl-3b', building_id: B1 },
  { id: 'pl-1a', building_id: B2 }, { id: 'pl-9l', building_id: B3 }, { id: 'pl-other', building_id: 'x-other' }
];
const PRICE_WORDS = ['1,234,567', '1234567', '987,000', '987000', '2,500,000', '2500000'];
const prop = (slug, label, place, stage, core, over) => Object.assign({ id: slug, slug, label, market: 'NYC', kind: 'sale', stage, side: 'list', place_id: place, milestones: {},
  core: Object.assign({ address: '1 Example Tower', unit: label.replace(/.*#/, ''), neighborhood: 'Testville', agentIds: ['elyse-gutman'] }, core) }, over || {});
const PROPS = [
  prop('ex-12e', '1 Example Tower #12E', 'pl-12e', 'Live', { propertyType: 'Co-op', flipTax: '2% of the price', maxFinancing: 75, yearBuilt: 1931, price: 1234567, beds: 3, maintenance: 1500 }),
  prop('ex-4a', '1 Example Tower #4A', 'pl-4a', 'In contract', { propertyType: 'Co-op', flipTax: '2% of the price', maxFinancing: 75, price: 987000 }),
  prop('ex-6d', '1 Example Tower #6D', 'pl-6d', 'Prep', { propertyType: 'Co-op', price: 2500000 }),
  prop('ex-7p', '1 Example Tower #7P', 'pl-7p', 'Pitch', { propertyType: 'Co-op', stories: 77 }),
  prop('ex-3b', '1 Example Tower #3B', 'pl-3b', 'Live', { propertyType: 'Co-op', stories: 66 }, { side: 'buy' }),
  prop('ex-5c', '1 Example Tower #5C', 'pl-5c', 'Sold', { propertyType: 'Co-op', flipTax: '9% of the price', maxFinancing: 90, stories: 99, parking: 'Valet 5C', price: 900000, closePrice: 888000 }, { milestones: { closedOn: { on: '2024-06-12' } } }),
  prop('hall-1a', '8 Empty Hall #1A', 'pl-1a', 'Live', { address: '8 Empty Hall' }),
  prop('long-9l', '9 Long Hall #9L', 'pl-9l', 'Live', { address: '9 Long Hall' }),
  prop('other-1', '5 Other Place #1', 'pl-other', 'Live', { address: '5 Other Place', stories: 55 })
];
const SELLERS = [{ property_id: 'ex-12e', sellers: 'Pat Seller\nSam Seller', attorney_name: 'Alex Attorney', attorney_firm: 'Seller & Sample LLP', attorney_phone: '212-555-0188', attorney_email: 'attorney@example.com' }];
const TEXT_SELLER = /Pat Seller|Sam Seller|Alex Attorney|Sample LLP|212-555-0188|attorney@example\.com|buyer|offer/i;

const WHO = {
  owner: [{ name: 'Matt Bloomfield', initials: 'MB', role: 'owner' }],
  admin: [{ name: 'Jonathan Conlon', initials: 'JC', role: 'admin', market: 'NYC' }],
  ops: [{ name: 'Ayuen Gai', initials: 'AG', role: 'ops', market: 'NYC' }],
  marketing: [{ name: 'Sydney Test', initials: 'ST', role: 'marketing' }],
  agent: [{ name: 'Katie Cook', initials: 'KC', role: 'team', market: 'NYC' }]
};

(async () => {
  const browser = await chromium.launch();
  const open = async (opts) => {
    opts = opts || {};
    const ctx = await browser.newContext({ viewport: opts.viewport || { width: 1280, height: 900 } });
    const page = await ctx.newPage();
    const errors = [], reads = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('request', r => { if (/\/rest\/v1\//.test(r.url())) reads.push(decodeURIComponent(r.url().split('/rest/v1/')[1])); });
    await page.addInitScript(() => localStorage.setItem('gvc.props.session', JSON.stringify({ access_token: 't', refresh_token: 'r', expires_at: Date.now() + 1e8 })));
    await page.addInitScript(() => { delete window.showDirectoryPicker; });
    const T = { buildings: BUILDINGS, places: PLACES, properties: opts.props || PROPS, deal_sellers: SELLERS };
    const json = b => ({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });
    await page.route('**/rest/v1/**', r => {
      const u = new URL(r.request().url()), table = u.pathname.split('/').pop().replace(/_seen$/, '');
      if (table === 'members') return r.fulfill(json(WHO[opts.who || 'owner']));
      if (r.request().method() !== 'GET') return r.fulfill(json([]));
      let rows = T[table] || [];
      for (const [k, v] of u.searchParams) {
        if (/^eq\./.test(v)) rows = rows.filter(x => String(x[k]) === v.slice(3));
        else if (/^in\.\(/.test(v)) { const set = v.slice(4, -1).split(','); rows = rows.filter(x => set.includes(String(x[k]))); }
      }
      r.fulfill(json(rows));
    });
    await page.route('**/auth/v1/user', r => r.fulfill(json({ id: 'u1', email: 'a@example.com' })));
    await page.route('http://localhost:47610/**', r => r.abort());
    await page.goto(BASE + '/workspace/building/' + (opts.query === undefined ? '?id=' + B1 : opts.query), { waitUntil: 'networkidle' });
    await page.waitForTimeout(250);
    return { ctx, page, errors, reads };
  };
  const bodyText = page => page.evaluate(() => document.body.innerText);
  const texts = (page, sel) => page.$$eval(sel, els => els.map(e => e.innerText.replace(/\s+/g, ' ').trim()));
  const rowOf = (page, name) => page.$eval('.bd-row[data-name="' + name + '"] dd', e => e.textContent).catch(() => null);
  const buildingReads = reads => reads.filter(x => /^(buildings|places|properties)\?/.test(x));

  /* ---------- the owner: facts, the quiet unknowns, from 12E, Here now, Before with a year ---------- */
  let t = await open();
  let p = t.page;
  check('the page: tab says GVC Workspace, the building\'s label is the one heading, the cut read nothing about sellers', [await p.title(), await texts(p, 'h1'), t.reads.some(x => /deal_sellers/.test(x))], ['GVC Workspace', ['1 Example Tower'], false]);
  check('the building\'s own facts are drawn with their words', [await rowOf(p, 'petPolicy'), await rowOf(p, 'keys'), await rowOf(p, 'utilities'), await rowOf(p, 'bikes'), await rowOf(p, 'buildingNotes')],
    ['Cats and small dogs', 'Keys with the doorman', 'Heat included', 'Bike room, six month waitlist', 'Roof deck closes at 10 pm']);
  check('the building\'s management contacts are shown, as the Cheat Sheet shows them', await rowOf(p, 'managementContacts'), 'Pat Manager, 212-555-0101');
  check('the costs lead: Building costs is the first section, then the rules, then About, then Keys', await p.$$eval('.bd-sec[data-sec]', s => s.map(x => x.dataset.sec)), ['Building costs', 'Board and building rules', 'About the building', 'Keys and management']);
  check('flip tax and financing say which apartment they came from', [await rowOf(p, 'flipTax'), await rowOf(p, 'maxFinancing')], ['2% of the price (from our listing 12E)', '75% (from our listing 12E)']);
  check('the other listing fields come from a live listing (year built), and a closed listing\'s stories and parking are not there', [await rowOf(p, 'yearBuilt'), await rowOf(p, 'stories'), await rowOf(p, 'parking')], ['1931', null, null]);
  check('the one muted line under the name, from what is known (type, year, units; stories only from a live listing)', [await texts(p, '#bdSub'), await p.$$eval('.bd-head h1 + #bdSub', e => e.length)], [['Co-op · 1931 · 120 units'], 1]);
  check('the headings read Our listings here now and Our past listings, and the link back reads Back to the Cheat Sheet where a building is missing', [await texts(p, '#bdHere h2'), await texts(p, '#bdBefore h2')], [['Our listings here now'], ['Our past listings']]);
  const col = await p.evaluate(() => { const rgb = s => s.match(/[\d.]+/g).slice(0, 3).map(Number), lin = c => { c /= 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }, L = a => 0.2126 * lin(a[0]) + 0.7152 * lin(a[1]) + 0.0722 * lin(a[2]);
    const fg = rgb(getComputedStyle(document.querySelector('.bd-unk')).color), bg = rgb(getComputedStyle(document.body).backgroundColor), x = L(fg), y = L(bg); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); });
  check('the "Not known yet" line has at least 4.5:1 contrast on the page ground', col >= 4.5, true);
  const unk = await texts(p, '.bd-unk');
  check('unknown facts are quiet: one muted "Not known yet:" line per section, never a row of their own', [unk.filter(x => /^Not known yet: /.test(x)).length >= 3, await p.$$eval('dd', d => d.filter(x => /Not known yet/.test(x.textContent)).length), await p.$$eval('.bd-row', r => r.filter(x => /Not known yet/.test(x.textContent)).length)], [true, 0, 0]);
  check('a long unknown list names every one, never "and 4 more"', [unk.some(x => (x.match(/,/g) || []).length > 4), unk.some(x => /and \d+ more/.test(x))], [true, false]);
  check('the unknown line names what a buyer asks first (subletting, bike storage is known here) first', unk.filter(x => /subletting/.test(x)).map(x => x.indexOf('subletting') < 30), [true]);
  check('that line is lower-cased and lists the section\'s unknown facts (pets are known, subletting is not)', [unk.some(x => /^Not known yet: .*subletting/.test(x)), unk.some(x => /pets/.test(x))], [true, false]);
  check('Here now: the live listings (Prep, Live, In contract), by apartment, with no Pitch and no buy-side deal, each with its job page and Cheat Sheet', [
    await texts(p, '#bdHere .bd-unit b'), await p.$$eval('#bdHere .bd-unit', a => a.map(x => x.getAttribute('href'))), await p.$$eval('#bdHere .bd-cs', a => a.map(x => x.getAttribute('href')))],
    [['4A', '6D', '12E'], ['../job/?listing=ex-4a', '../job/?listing=ex-6d', '../job/?listing=ex-12e'], ['../cheat-sheet/?listing=ex-4a', '../cheat-sheet/?listing=ex-6d', '../cheat-sheet/?listing=ex-12e']]);
  check('Here now says the stage in the workspace words (Live reads Active)', await texts(p, '#bdHere .bd-unit small'), ['In contract', 'Prep', 'Active']);
  check('Before (the owner): the closed apartment and the year of its closing', await texts(p, '#bdBefore li'), ['5C 2024']);
  check('the owner sees the one editing line, and the page has no input or button to edit with', [await texts(p, '#bdEdit'), await p.$$eval('.bd input,.bd textarea,.bd select,.bd button', e => e.length)], [['To change a fact, open a listing above and change it on that listing\'s page.'], 0]);
  const html = await p.content();
  check('no seller, attorney, buyer, offer or price anywhere in the page, though the rows hold a price', [TEXT_SELLER.test(await bodyText(p)), PRICE_WORDS.some(w => html.includes(w)), /Valet|99 |888,000|900,000/.test(await bodyText(p))], [false, false, false]);
  check('only buildings, places, properties and the member check were read: never the seller table, and the other building\'s listing is not asked for', [t.reads.some(x => /deal_sellers|deal_seller_changes/.test(x)), (await bodyText(p)).includes('Other Place')], [false, false]);
  check('no page errors (owner)', t.errors, []);
  await t.ctx.close();

  /* ---------- an agent: live listings only, nothing from a closed one, no editing line ---------- */
  t = await open({ who: 'agent' });
  p = t.page;
  const at = await bodyText(p);
  check('an agent: no Before, no word of the sold apartment, and a closed listing\'s facts (9% flip tax, 90% financing, 99 stories, parking) never reach the page',
    [await p.$('#bdBefore'), /5C|2024|9% of|90%|99|Valet|Sold/.test(at), await rowOf(p, 'stories'), await rowOf(p, 'parking')], [null, false, null, null]);
  check('an agent still has the building\'s facts and Here now, from the live listings only', [await rowOf(p, 'petPolicy'), await rowOf(p, 'flipTax'), await texts(p, '#bdHere .bd-unit b')], ['Cats and small dogs', '2% of the price (from our listing 12E)', ['4A', '6D', '12E']]);
  check('an agent sees not a word about editing', [await p.$('#bdEdit'), /change a fact|edit/i.test(at)], [null, false]);
  check('an agent: no seller, attorney or price text, and no page errors', [TEXT_SELLER.test(at), PRICE_WORDS.some(w => (/./.test(w) && at.includes(w))), t.errors], [false, false, []]);
  await t.ctx.close();

  /* ---------- an agent with no live listing in a building that has sold ones: the facts stay, nothing else ---------- */
  t = await open({ who: 'agent', props: PROPS.filter(x => x.id !== 'ex-12e' && x.id !== 'ex-4a' && x.id !== 'ex-6d') });
  p = t.page;
  check('a building with nothing live: an agent still reads its facts, Here now says so, and the sold apartment is not named', [await rowOf(p, 'petPolicy'), await texts(p, '#bdHere .bd-unk'), (await bodyText(p)).includes('5C'), await rowOf(p, 'flipTax')],
    ['Cats and small dogs', ['Nothing for sale here right now.'], false, null]);
  await t.ctx.close();

  /* ---------- the line under the name: stories and units, one of each ---------- */
  t = await open({ props: PROPS.map(x => x.id === 'ex-12e' ? Object.assign({}, x, { core: Object.assign({}, x.core, { stories: 14 }) }) : x) });
  check('the line under the name carries stories from a live listing', await texts(t.page, '#bdSub'), ['Co-op · 1931 · 14 stories · 120 units']);
  await t.ctx.close();
  t = await open({ props: PROPS.map(x => x.id === 'ex-12e' ? Object.assign({}, x, { core: Object.assign({}, x.core, { stories: 1, propertyType: undefined, yearBuilt: undefined }) }) : x) });
  check('a gap in the facts is left out, joined cleanly, and a singular reads singular', await texts(t.page, '#bdSub'), ['Co-op · 1 story · 120 units']);
  await t.ctx.close();
  t = await open({ query: '?id=' + B3 });
  check('a building with none of the four known has no line under the name', await t.page.$('#bdSub'), null);
  await t.ctx.close();

  /* ---------- two apartments that disagree ---------- */
  t = await open({ props: PROPS.map(x => x.id === 'ex-4a' ? Object.assign({}, x, { core: Object.assign({}, x.core, { flipTax: '3% of the price' }) }) : x) });
  p = t.page;
  check('two live apartments that disagree on flip tax: both are shown, each with its apartment', await rowOf(p, 'flipTax'), '2% of the price (from our listing 12E)\n3% of the price (from our listing 4A)');
  await t.ctx.close();

  /* ---------- who sees the editing line ---------- */
  for (const [who, line] of [['owner', true], ['admin', true], ['ops', true], ['marketing', false], ['agent', false]]) {
    t = await open({ who });
    check(who + ': the editing line is ' + (line ? 'there' : 'not there'), [await p_has(t.page, '#bdEdit'), /To change a fact/.test(await bodyText(t.page))], [line, line]);
    check(who + ': Before is ' + (who === 'agent' ? 'hidden' : 'there'), await p_has(t.page, '#bdBefore'), who !== 'agent');
    await t.ctx.close();
  }
  async function p_has(page, sel) { return (await page.$(sel)) !== null; }

  /* ---------- a building with no facts at all ---------- */
  t = await open({ query: '?id=' + B2 });
  p = t.page;
  check('a building with no facts says so in one line, and still lists Here now', [await texts(p, '#bdNoFacts'), await p.$$eval('.bd-sec[data-sec]', s => s.length), await texts(p, '#bdHere .bd-unit b')], [['Nothing on file yet. Open one of its listings and add what you learn: flip tax, financing, pets.'], 0, ['1A']]);
  check('with no facts, Our listings here now comes before the nothing-on-file line, and there is no edit line', [await p.$eval('#bdHere', e => !!(e.compareDocumentPosition(document.getElementById('bdNoFacts')) & Node.DOCUMENT_POSITION_FOLLOWING)), await p.$('#bdEdit')], [true, null]);
  await t.ctx.close();
  t = await open({ query: '?id=' + B2, who: 'agent' });
  check('with no facts, an agent (who may not edit) reads the plain line', await texts(t.page, '#bdNoFacts'), ['Nothing on file for this building yet. If you learn something, tell your ops manager.']);
  await t.ctx.close();
  t = await open({ query: '?id=' + B2 });
  p = t.page;
  check('that page is not a wall of blanks', (await bodyText(p)).split('Not known yet').length - 1, 0);
  await t.ctx.close();

  /* ---------- an id that is not an id, a missing id, and an id that matches nothing ---------- */
  for (const [name, query] of [['a malformed id', '?id=not-an-id'], ['a nearly-uuid id', '?id=0b1d0000-0000-4000-8000-00000000000z'], ['an injected id', '?id=' + encodeURIComponent(B1 + '&select=*')], ['no id', '']]) {
    t = await open({ query });
    check(name + ': the one line and a way back, with no building, place or listing request made', [await texts(t.page, '#bdNone b'), await t.page.$eval('#bdNone a', a => a.getAttribute('href')), buildingReads(t.reads)], [['We don\'t have this building yet.'], '../cheat-sheet/', []]);
    check(name + ': no page errors', t.errors, []);
    await t.ctx.close();
  }
  t = await open({ query: '?id=' + NOPE });
  check('an id that matches no building: the same line and link', [await texts(t.page, '#bdNone b'), await t.page.$eval('#bdNone a', a => a.getAttribute('href')), await p_has(t.page, '.bd')], [['We don\'t have this building yet.'], '../cheat-sheet/', false]);
  await t.ctx.close();

  /* ---------- a read that fails says so in plain words ---------- */
  {
    const ctx = await browser.newContext(), page = await ctx.newPage();
    await page.addInitScript(() => localStorage.setItem('gvc.props.session', JSON.stringify({ access_token: 't', refresh_token: 'r', expires_at: Date.now() + 1e8 })));
    await page.route('**/rest/v1/**', r => { const tb = new URL(r.request().url()).pathname.split('/').pop().replace(/_seen$/, ''); if (tb === 'members') return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(WHO.owner) }); r.abort(); });
    await page.route('**/auth/v1/user', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'u1', email: 'a@example.com' }) }));
    await page.route('http://localhost:47610/**', r => r.abort());
    await page.goto(BASE + '/workspace/building/?id=' + B1, { waitUntil: 'networkidle' });
    await page.waitForSelector('#couldntLoad', { timeout: 20000 }).catch(() => {});
    check('a failed read: the shell\'s plain line, never a code message or loading shapes left behind', [(await texts(page, '#couldntLoad b'))[0], await page.$$eval('.skel', e => e.length)], ['The building couldn\'t load', 0]);
    await ctx.close();
  }

  /* ---------- phone: 390 wide, nothing sideways, long unbroken words wrap; desktop: a centred column ---------- */
  t = await open({ viewport: { width: 390, height: 844 }, query: '?id=' + B3 });
  p = t.page;
  let m = await p.evaluate(() => ({ sideways: document.documentElement.scrollWidth > window.innerWidth, over: [...document.querySelectorAll('.bd *')].filter(e => e.getBoundingClientRect().right > window.innerWidth + 1).length, tap: [...document.querySelectorAll('.bd a')].filter(a => a.offsetWidth).map(a => Math.round(a.getBoundingClientRect().height)) }));
  check('phone (390): no sideways scroll and nothing past the right edge, even with long unbroken words', [m.sideways, m.over], [false, 0]);
  check('phone: every link in the page is at least 44 px tall', m.tap.filter(h => h < 44), []);
  await t.ctx.close();
  for (const [name, vp] of [['phone', { width: 390, height: 844 }], ['desktop', { width: 1280, height: 900 }]]) {
    t = await open({ viewport: vp });
    p = t.page;
    m = await p.evaluate(() => { const b = document.querySelector('.bd').getBoundingClientRect(), lefts = new Set([...document.querySelectorAll('.bd-sec')].map(e => Math.round(e.getBoundingClientRect().left))).size, back = document.querySelector('#bdBack').offsetWidth > 0, mn = document.querySelector('main').getBoundingClientRect(); return { lefts, back, sideways: document.documentElement.scrollWidth > window.innerWidth, col: Math.round(b.width), centred: Math.abs((b.left - mn.left) - (mn.right - b.right)) <= 2, h1: Math.round(parseFloat(getComputedStyle(document.querySelector('.bd h1')).fontSize)) }; });
    check('the real page at ' + name + ': no sideways scroll; one column on a phone, two and the way back to the Cheat Sheet on a computer', [m.sideways, m.lefts, m.back], name === 'phone' ? [false, 1, false] : [false, 2, true]);
    if (name === 'desktop') check('desktop: the column is centred in the page', m.centred, true);
    check('the real page at ' + name + ': no page errors', t.errors, []);
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + '/building-page-' + name + '.png', fullPage: true });
    await t.ctx.close();
  }

  await browser.close();
  if (failures.length) { console.log(failures.length + ' FAILED, ' + pass + ' passed\n\n' + failures.join('\n\n')); process.exit(1); }
  console.log(pass + ' passed');
})().catch(e => { console.error(e); process.exit(1); });
