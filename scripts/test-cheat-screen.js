/* ============================================================
   Browser test for the screen Cheat Sheet (workspace/cheat-sheet/, stage 7, decisions 48-54):
   the picker, the switch, search and Enter, a building's facts on a unit, the pied-a-terre line,
   the seller and attorney block (every personal sign-in; never the shared one, never fetched for it,
   never printed), the job-page and Print links, a non-NYC listing, the phone layout and the tour.
   Made-up listings, sellers and attorneys only; Supabase is mocked by request interception.

     BASE=http://localhost:8097 node scripts/test-cheat-screen.js
     SHOTS=<dir>  also saves cheat-two-halves-phone.png and cheat-two-halves-desktop.png from the real page (made-up listing)

   R2: the sheet is two halves (The apartment, The building), the quick tiles are gone, a bar jumps between the halves,
   the seller block is the last thing in the apartment half, and the pied-a-terre line heads Board and building rules.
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
const building = { id: 'b-1', key: 'example-tower', label: '1 Example Tower', version: 2, facts: {
  petPolicy: rec('Cats and small dogs'), keys: rec('Keys with the doorman'), totalShares: rec(45605), buildingTaxBase: rec(19170000), taxYear: rec(2025) } };
const deal = (id, label, over) => Object.assign({ id, slug: id, label, market: 'NYC', kind: 'sale', stage: 'Live', place_id: null,
  core: { address: label.replace(/ #.*/, ''), unit: (label.match(/#(\w+)/) || [])[1] || '', neighborhood: 'Testville', propertyType: 'Co-op', price: 2250000, beds: 2,
    agentIds: ['elyse-gutman'], unitShares: 2350, facts: { price: rec(2250000, 'DE'), beds: rec(2, 'DE') } } }, over || {});
const PROPS = [
  deal('1-example-tower-4a', '1 Example Tower #4A', { place_id: 'pl-1' }),
  deal('2-sample-court-2b', '2 Sample Court #2B', { stage: 'Prep' }),
  deal('9-test-row-1', '9 Test Row #1', { stage: 'In contract' }),
  deal('3-closed-plaza-5', '3 Closed Plaza #5', { stage: 'Sold' }),
  deal('4-archived-lane-1', '4 Archived Lane #1', { stage: 'Archived' }),
  deal('5-pitch-st-1', '5 Pitch St #1', { stage: 'Pitch' }),
  deal('12-sample-lane', '12 Sample Lane', { market: 'NJ', core: { address: '12 Sample Lane', price: 900000 } }),
  deal('7-beach-rd', '7 Beach Rd', { market: 'FL', core: { address: '7 Beach Rd', price: 700000 } })
];
const SELLER = { sellers: 'Pat Example\nSam Example', attorney_name: 'Alex Lawyer', attorney_firm: 'Example & Sample LLP', attorney_phone: '212-555-0100', attorney_email: 'alex@example.com', version: 1, updated_at: '2026-12-10T15:00:00Z' };
const TEXT_SELLER = /Pat Example|Sam Example|Alex Lawyer|Sample LLP|212-555-0100|alex@example\.com/;

(async () => {
  const browser = await chromium.launch();
  const open = async (opts) => {
    opts = opts || {};
    const ctx = await browser.newContext({ viewport: opts.viewport || { width: 1400, height: 1000 } });
    for (const name of opts.block || []) await ctx.route('**/assets/js/' + name, r => r.abort());   // a script that didn't arrive
    const page = await ctx.newPage();
    const errors = [], reads = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('request', r => { if (/\/rest\/v1\//.test(r.url())) reads.push(r.method() + ' ' + decodeURIComponent(r.url().split('/rest/v1/')[1])); });
    await page.addInitScript(() => localStorage.setItem('gvc.props.session', JSON.stringify({ access_token: 't', refresh_token: 'r', expires_at: Date.now() + 1e8 })));
    await page.addInitScript(() => { delete window.showDirectoryPicker; });
    // count the tour offers (the test browser never shows one: walkthrough.js skips a webdriver)
    await page.addInitScript(() => { window.__offers = []; let w; Object.defineProperty(window, 'GVC_WALK', { configurable: true, get() { return w; }, set(v) { if (v && v.offer) { const o = v.offer; v.offer = function (pg) { window.__offers.push(pg); return o.apply(this, arguments); }; } w = v; } }); });
    const bFacts = Object.assign({}, building.facts, opts.factText ? { petPolicy: rec(opts.factText) } : {}, opts.buildingFacts || {});
    if (opts.noRules) delete bFacts.petPolicy;
    const T = { properties: opts.props || PROPS, places: [{ id: 'pl-1', buildings: Object.assign({}, building, { facts: bFacts }) }], deal_sellers: opts.noSeller ? [] : [Object.assign({ property_id: '1-example-tower-4a' }, opts.seller || SELLER)], buildings: opts.buildings || [] };
    const json = b => ({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });
    await page.route('**/rest/v1/**', r => {
      const u = new URL(r.request().url()), table = u.pathname.split('/').pop().replace(/_seen$/, '');
      if (table === 'members') return r.fulfill(json(opts.members || [{ name: 'Matt Bloomfield', initials: 'MB', role: 'owner' }]));
      if (r.request().method() !== 'GET') return r.fulfill(json([]));
      if (table === 'places' && opts.failPlaces) return r.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ message: 'unavailable' }) });
      if (table === 'buildings' && opts.failBuildings) return r.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ message: 'unavailable' }) });
      const eqs = [...u.searchParams].filter(([, v]) => /^eq\./.test(v)).map(([k, v]) => [k, v.slice(3)]);
      // the seller table is read by property id: the mock keys the made-up row by the deal's slug, which is its id here
      const rows = (T[table] || []).filter(row => eqs.every(([k, v]) => String(row[k]) === v));
      r.fulfill(json(eqs.length ? rows : (T[table] || [])));
    });
    await page.route('**/auth/v1/user', r => r.fulfill(json({ id: 'u1', email: 'a@example.com' })));
    await page.route('http://localhost:47610/**', r => r.abort());
    await page.goto(BASE + (opts.path || '/workspace/cheat-sheet/'), { waitUntil: 'networkidle' });
    await page.waitForTimeout(250);
    return { ctx, page, errors, reads };
  };
  const names = page => page.$$eval('#csList button span', els => els.map(e => e.textContent));
  const text = (page, sel) => page.$eval(sel, e => e.textContent.replace(/\s+/g, ' ').trim()).catch(() => null);
  const bodyText = page => page.evaluate(() => document.body.innerText);

  /* a script that didn't arrive: plain words and a reload link, never a code message or the loading shapes for good (Jonathan, 2026-12-17) */
  let t = await open({ block: ['cheat-sheet.js'] });
  check('a missing script: the Cheat Sheet says so in plain words with a reload link, no code message, no loading shapes left',
    [await text(t.page, '#couldntLoad'), await t.page.$eval('#reloadBtn', a => a.getAttribute('href')).catch(() => null) !== null, await t.page.$$eval('.skel', e => e.length)],
    ['The Cheat Sheet couldn\'t loadPart of the page didn\'t arrive. Reload the page', true, 0]);
  await t.ctx.close();

  /* ---------- the picker, the switch, search and Enter ---------- */
  t = await open();
  let p = t.page;
  check('the page is called Cheat Sheet', [await text(p, 'h1'), await p.title()], ['Cheat Sheet', 'GVC Workspace']);
  check('the picker lists only the NYC live deals, by name (no NJ, no FL, no pitch, none sold or archived)', await names(p), ['1 Example Tower #4A', '2 Sample Court #2B', '9 Test Row #1']);
  await p.check('#csClosed');
  check('the switch adds the sold and archived ones', await names(p), ['1 Example Tower #4A', '2 Sample Court #2B', '3 Closed Plaza #5', '4 Archived Lane #1', '9 Test Row #1']);
  await p.uncheck('#csClosed');
  await p.fill('#csSearch', 'sample court');
  check('search narrows the list as you type', await names(p), ['2 Sample Court #2B']);
  await p.fill('#csSearch', '2 sample ct apt 2b');
  check('search finds it however the address is written', await names(p), ['2 Sample Court #2B']);
  await p.fill('#csSearch', '4a');
  check('search finds a unit', await names(p), ['1 Example Tower #4A']);
  await p.press('#csSearch', 'Enter');
  await p.waitForSelector('#csSecs');
  check('Enter opens the one match, and the address holds it', [await text(p, '.cs-head h2'), new URL(p.url()).searchParams.get('listing')], ['1 Example Tower #4A', '1-example-tower-4a']);
  await p.fill('#csSearch', 'x');
  await p.press('#csSearch', 'Escape');
  check('Escape clears the search', [await p.$eval('#csSearch', e => e.value), (await names(p)).length], ['', 3]);
  await p.fill('#csSearch', '');
  await p.press('#csSearch', 'ArrowDown');
  await p.press('#csSearch', 'Enter');
  await p.waitForFunction(() => document.querySelector('.cs-head h2') && document.querySelector('.cs-head h2').textContent === '2 Sample Court #2B');
  check('the arrow keys move down the list and Enter opens it', await text(p, '.cs-head h2'), '2 Sample Court #2B');
  check('no page errors (picker)', t.errors, []);
  await t.ctx.close();

  /* ---------- buildings in the search (R2, 2d): up to 3, first, once something is typed; the arrow keys and Enter walk them; they open the building page ---------- */
  const BLD = n => ({ id: '0b1d0000-0000-4000-8000-00000000000' + n, key: 'ex-' + n, label: n + ' Sample Tower' });
  const BLDS = [1, 2, 3, 4, 5].map(BLD);
  const listAll = page => page.$$eval('#csList > li', lis => lis.map(li => li.classList.contains('cs-gh') ? 'head:' + li.textContent : (li.querySelector('button[data-building]') ? 'building:' : 'listing:') + li.querySelector('button span').textContent));
  t = await open({ buildings: BLDS });
  p = t.page;
  check('buildings: with nothing typed the list is the listings alone (no building, no heading)', (await listAll(p)).filter(x => /^building:|^head:Buildings/.test(x)), []);
  await p.fill('#csSearch', 'sample');
  check('buildings: typing lists up to three of them first, under a "Buildings" heading, then the matching listings', await listAll(p), ['head:Buildings', 'building:1 Sample Tower', 'building:2 Sample Tower', 'building:3 Sample Tower', 'head:Listings', 'listing:2 Sample Court #2B']);
  check('buildings: the count still counts listings only', await text(p, '#csCount'), '1 listing, live now');
  await p.press('#csSearch', 'ArrowDown');
  await p.press('#csSearch', 'ArrowDown');
  check('buildings: the arrow keys walk the buildings like any entry', await p.$eval('#csList button[data-active]', b => b.textContent), '3 Sample Tower' + 'Building');
  await p.press('#csSearch', 'ArrowDown');
  check('buildings: and on into the listings', await p.$eval('#csList button[data-active]', b => b.getAttribute('data-slug')), '2-sample-court-2b');
  const bReads = t.reads.filter(x => /^GET buildings\?/.test(x));
  await p.press('#csSearch', 'ArrowUp');
  await p.press('#csSearch', 'Enter');
  await p.waitForURL(/\/workspace\/building\//);
  check('buildings: Enter on a building opens its page', new URL(p.url()).pathname + new URL(p.url()).search, '/workspace/building/?id=0b1d0000-0000-4000-8000-000000000003');
  check('buildings: read once for the page, capped at 500', [bReads.length, /limit=500/.test(bReads[0] || '')], [1, true]);
  await t.ctx.close();
  t = await open({ buildings: BLDS });
  p = t.page;
  await p.fill('#csSearch', '4 sample tower');
  await p.click('#csList button[data-building]');
  await p.waitForURL(/\/workspace\/building\//);
  check('buildings: a click on one opens its page too', new URL(p.url()).searchParams.get('id'), '0b1d0000-0000-4000-8000-000000000004');
  await t.ctx.close();
  t = await open({ buildings: BLDS, members: [{ name: 'Katie Cook', initials: 'KC', role: 'team', market: 'NYC' }] });
  p = t.page;
  await p.fill('#csSearch', 'sample tower');
  check('buildings: a New York agent has them too', (await listAll(p)).filter(x => /^building:/.test(x)).length, 3);
  await t.ctx.close();
  t = await open({ buildings: BLDS, failBuildings: true });
  p = t.page;
  await p.fill('#csSearch', 'sample');
  check('buildings: a failed buildings read leaves the listing search working', [await listAll(p), t.errors], [['listing:2 Sample Court #2B'], []]);
  await t.ctx.close();

  /* ---------- the list is the page: all of it, the person's own listings first, no filler card ---------- */
  const mine = ids => PROPS.map(d => ids.indexOf(d.id) === -1 ? d : Object.assign({}, d, { core: Object.assign({}, d.core, { agentIds: ['katie-cook'] }) }));
  const KATIE = [{ name: 'Katie Cook', initials: 'KC', role: 'team', market: 'NYC' }];
  /* what #csList draws, in order: [heading text] for a heading, the listing's name for a row; and the slugs of the buttons in that order */
  const drawn = page => page.$$eval('#csList > li', lis => lis.map(li => li.classList.contains('cs-gh') ? { head: li.textContent, role: li.getAttribute('role') } : { row: li.querySelector('button span').textContent, slug: li.querySelector('button').getAttribute('data-slug') }));
  const flat = d => d.map(x => x.head || x.row);
  const opened = page => new URL(page.url()).searchParams.get('listing');

  // an agent who is on some of the listings: her own first under "Your listings", the rest under "All listings", nobody twice
  t = await open({ members: KATIE, props: mine(['2-sample-court-2b', '9-test-row-1']) });
  p = t.page;
  let dr = await drawn(p);
  check('an agent with listings of her own: "Your listings", hers (in the list\'s own order), "All listings", the rest', flat(dr), ['Your listings', '2 Sample Court #2B', '9 Test Row #1', 'All listings', '1 Example Tower #4A']);
  check('no line under a group\'s last row: both of hers side by side, and the one of the rest', await p.$$eval('#csList > li:not(.cs-gh)', l => l.map(e => getComputedStyle(e).boxShadow === 'none')), [true, true, true]);
  check('the headings are list items with no role of their own, so the options are still the only things read as listings', dr.filter(x => x.head).map(x => x.role), ['presentation', 'presentation']);
  check('no listing appears twice, and every live NYC listing is there', [new Set(dr.filter(x => x.row).map(x => x.slug)).size, dr.filter(x => x.row).length, await p.$$eval('#csList button', b => b.length)], [3, 3, 3]);
  check('the first thing in the list is a heading, and the buttons are still the options in order drawn', [await p.$eval('#csList', l => l.firstElementChild.className), await names(p)], ['cs-gh', ['2 Sample Court #2B', '9 Test Row #1', '1 Example Tower #4A']]);
  check('the count says 3 listings, live now', await text(p, '#csCount'), '3 listings, live now');
  check('with no listing open #csMain is empty and the old "Pick a listing" card is gone', [(await p.$eval('#csMain', e => e.innerHTML)).trim(), await p.$('.cs-hello'), (await bodyText(p)).includes('Pick a listing')], ['', null, false]);
  check('the list is open (not folded) with no listing chosen', [await p.$eval('#csFind', e => e.classList.contains('is-open')), await p.isVisible('#csList')], [false, true]);
  await p.evaluate(() => { document.querySelector('#csSearch').value = ''; });
  // the arrow keys and Enter walk the buttons in the order drawn
  await p.focus('#csSearch');
  await p.press('#csSearch', 'Enter');
  await p.waitForSelector('#csSecs');
  check('Enter with nothing moved opens the first listing drawn (hers, not the first of the whole list)', opened(p), '2-sample-court-2b');
  await t.ctx.close();
  for (const [downs, want, label] of [[1, '9-test-row-1', 'ArrowDown once then Enter opens the second listing drawn (her second)'], [2, '1-example-tower-4a', 'ArrowDown twice then Enter steps over the "All listings" heading to the first of the rest'], [3, '2-sample-court-2b', 'ArrowDown past the last listing wraps to the first drawn']]) {
    t = await open({ members: KATIE, props: mine(['2-sample-court-2b', '9-test-row-1']) });
    p = t.page;
    await p.focus('#csSearch');
    for (let i = 0; i < downs; i++) await p.press('#csSearch', 'ArrowDown');
    check(label + ' (the button marked active is that one)', await p.$eval('#csList [data-active]', b => b.getAttribute('data-slug')), want);
    await p.press('#csSearch', 'Enter');
    await p.waitForSelector('#csSecs');
    check(label, opened(p), want);
    check(label + ': and the old card never shows', [await p.$('.cs-hello'), (await p.$$eval('#csSecs h2', e => e.length)) > 0], [null, true]);
    await t.ctx.close();
  }
  t = await open({ members: KATIE, props: mine(['2-sample-court-2b', '9-test-row-1']) });
  p = t.page;
  await p.focus('#csSearch');
  await p.press('#csSearch', 'ArrowUp');
  await p.press('#csSearch', 'Enter');
  await p.waitForSelector('#csSecs');
  check('ArrowUp from the top goes to the last listing drawn (the one under "All listings")', opened(p), '1-example-tower-4a');
  await t.ctx.close();

  // a search keeps the same grouping among its matches: one of hers and one that is not
  t = await open({ members: KATIE, props: mine(['2-sample-court-2b', '9-test-row-1']) });
  p = t.page;
  await p.fill('#csSearch', 'mple');
  dr = await drawn(p);
  check('a search matching one of hers and one other keeps the grouping: "Your listings", hers, "All listings", the other', flat(dr), ['Your listings', '2 Sample Court #2B', 'All listings', '1 Example Tower #4A']);
  check('...and the count says 2 listings', await text(p, '#csCount'), '2 listings, live now');
  await p.press('#csSearch', 'ArrowDown');
  await p.press('#csSearch', 'Enter');
  await p.waitForSelector('#csSecs');
  check('...and ArrowDown, Enter in that search opens the second match drawn (the other one)', opened(p), '1-example-tower-4a');
  await t.ctx.close();
  t = await open({ members: KATIE, props: mine(['2-sample-court-2b', '9-test-row-1']) });
  p = t.page;
  await p.fill('#csSearch', 'sample');
  check('a search whose matches are all hers has no headings', flat(await drawn(p)), ['2 Sample Court #2B']);
  await p.fill('#csSearch', 'example tower');
  check('a search whose matches are none of hers has no headings', flat(await drawn(p)), ['1 Example Tower #4A']);
  await p.fill('#csSearch', 'zzzz');
  check('a search with no match says so, with no heading and no filler card', [await p.$$eval('#csList .cs-gh', e => e.length), await text(p, '#csList'), await p.$('.cs-hello'), (await p.$eval('#csMain', e => e.innerHTML)).trim()], [0, 'No New York listing matches that.', null, '']);
  await p.fill('#csSearch', 'mple');
  await p.press('#csSearch', 'Escape');
  check('Escape clears the search and the grouping comes back whole', flat(await drawn(p)), ['Your listings', '2 Sample Court #2B', '9 Test Row #1', 'All listings', '1 Example Tower #4A']);
  check('no page errors (grouped list)', t.errors, []);
  await t.ctx.close();

  // no headings when the person has none of their own, or all of them are theirs
  for (const [label, o, want] of [
    ['the owner (on no listing)', {}, ['1 Example Tower #4A', '2 Sample Court #2B', '9 Test Row #1']],
    ['an admin (on no listing)', { members: [{ name: 'Jonathan Conlon', initials: 'JC', role: 'admin' }] }, ['1 Example Tower #4A', '2 Sample Court #2B', '9 Test Row #1']],
    ['an agent with none of her own', { members: KATIE }, ['1 Example Tower #4A', '2 Sample Court #2B', '9 Test Row #1']],
    ['an agent who is on all of them', { members: KATIE, props: mine(PROPS.map(d => d.id)) }, ['1 Example Tower #4A', '2 Sample Court #2B', '9 Test Row #1']],
    ['an ops manager (on no listing)', { members: [{ name: 'Ayuen Gai', initials: 'AG', role: 'ops', market: 'NYC' }] }, ['1 Example Tower #4A', '2 Sample Court #2B', '9 Test Row #1']]]) {
    t = await open(o);
    p = t.page;
    check(label + ': no headings at all, just the listings in the list\'s own order', [flat(await drawn(p)), await p.$$eval('.cs-gh', e => e.length)], [want, 0]);
    check(label + ': #csMain is empty and no filler card', [(await p.$eval('#csMain', e => e.innerHTML)).trim(), await p.$('.cs-hello')], ['', null]);
    await t.ctx.close();
  }
  // an owner who is also on a listing (suggested agents count too) gets the headings
  t = await open({ props: PROPS.map(d => d.id === '9-test-row-1' ? Object.assign({}, d, { core: Object.assign({}, d.core, { agentIds: [], suggestedAgentIds: ['katie-cook'] }) }) : d), members: KATIE });
  check('an agent whose name is only suggested on a listing: it counts as hers (isMine), so it comes first', flat(await drawn(t.page)), ['Your listings', '9 Test Row #1', 'All listings', '1 Example Tower #4A', '2 Sample Court #2B']);
  await t.ctx.close();

  // no height limit: every listing is drawn and the list is as tall as its contents (the page scrolls, the list does not)
  const MANY = PROPS.concat(Array.from({ length: 40 }, (_, i) => deal('many-' + String(i).padStart(2, '0') + '-fill-st', (100 + i) + ' Filler Street #' + (i + 1))));
  t = await open({ props: MANY });
  p = t.page;
  const tall = await p.evaluate(() => { const l = document.getElementById('csList'), cs = getComputedStyle(l); return { buttons: l.querySelectorAll('button').length, maxH: cs.maxHeight, overflowY: cs.overflowY, clipped: l.scrollHeight > l.clientHeight + 1 }; });
  check('the list has no height limit: all 43 listings are drawn, max-height none, overflow visible, nothing hidden inside a scroll box', [tall.buttons, tall.maxH, tall.overflowY, tall.clipped], [43, 'none', 'visible', false]);
  check('with the list that long the count says 43 listings', await text(p, '#csCount'), '43 listings, live now');
  await p.fill('#csSearch', 'mple');
  await p.press('#csSearch', 'Escape');
  check('and still no height limit once a search was used and cleared', await p.$eval('#csList', l => getComputedStyle(l).maxHeight), 'none');
  await t.ctx.close();

  // a listing open: the old card never shows, and the list steps aside as before
  t = await open({ members: KATIE, props: mine(['2-sample-court-2b']), path: '/workspace/cheat-sheet/?listing=2-sample-court-2b' });
  p = t.page;
  check('a listing open: the sheet shows, no filler card, and the list steps aside', [await text(p, '.cs-head h2'), await p.$('.cs-hello'), await p.isHidden('#csList')], ['2 Sample Court #2B', null, true]);
  await p.click('#csSearch');
  await p.fill('#csSearch', '');
  check('...with the sheet open, using the search brings the grouped list back', [await p.isVisible('#csList'), (await drawn(p)).filter(x => x.head).map(x => x.head)], [true, ['Your listings', 'All listings']]);
  await t.ctx.close();
  t = await open({ path: '/workspace/cheat-sheet/?listing=nothing-here' });
  check('a listing that is not there: its own sentence, no filler card', [(await text(t.page, '#csMain')).startsWith('That listing isn\'t in the workspace'), await t.page.$('.cs-hello')], [true, null]);
  await t.ctx.close();

  // a phone: the grouped list and the headings never scroll the page sideways
  t = await open({ viewport: { width: 375, height: 800 }, members: KATIE, props: mine(['2-sample-court-2b', '9-test-row-1']) });
  p = t.page;
  check('phone 375px, grouped list, no listing open: no sideways scroll', [await p.evaluate(() => document.documentElement.scrollWidth <= 376), flat(await drawn(p)).length], [true, 5]);
  check('phone 375px: the headings are as wide as the list (one column) and the rows are 44px or more', await p.evaluate(() => {
    const l = document.getElementById('csList').getBoundingClientRect();
    return [[...document.querySelectorAll('#csList .cs-gh')].every(h => Math.abs(h.getBoundingClientRect().width - l.width) < 2), [...document.querySelectorAll('#csList button')].every(b => b.getBoundingClientRect().height >= 44)];
  }), [true, true]);
  await p.fill('#csSearch', 'mple');
  check('phone 375px: a search keeps the grouping and there is still no sideways scroll', [await p.evaluate(() => document.documentElement.scrollWidth <= 376), (await drawn(p)).filter(x => x.head).length], [true, 2]);
  check('phone 375px: no page errors', t.errors, []);
  await t.ctx.close();
  t = await open({ viewport: { width: 375, height: 800 }, props: MANY });
  check('phone 375px, 43 listings: no sideways scroll', await t.page.evaluate(() => document.documentElement.scrollWidth <= 376), true);
  await t.ctx.close();

  /* ---------- the sheet for one listing: facts, the building's facts, the pied-a-terre line, the links ---------- */
  t = await open({ path: '/workspace/cheat-sheet/?listing=1-example-tower-4a' });
  p = t.page;
  check('the listing in the address opens on load', await text(p, '.cs-head h2'), '1 Example Tower #4A');
  const dl = await p.$$eval('#csSecs dt', dts => dts.map(dt => [dt.textContent, dt.nextElementSibling.textContent]));
  const val = n => (dl.find(r => r[0] === n) || [])[1];
  check('a unit with no value of its own shows its building\'s facts', [val('Pets'), val('Keys')], ['Cats and small dogs', 'Keys with the doorman']);
  check('the unit\'s own facts are there too, no blank lines on screen', [val('Price'), val('Beds'), dl.every(r => r[1] !== '')], ['$2,250,000', '2', true]);
  check('the pied-a-terre line: $987,819, 5.15% of the shares, no year, no verdict', await text(p, '#csPied'), 'Unit\'s share of the assessed value: $987,819 (5.15% of the shares)');
  check('the place, stage and agent show', [(await text(p, '.cs-sub')).includes('Testville'), (await text(p, '.cs-sub')).includes('Active'), (await text(p, '#csTeam')).includes('Elyse B. Gutman')], [true, true, true]);
  check('two halves, apartment first: The apartment, then The building (h2), the seller block last in the apartment half', [await p.$$eval('#csSecs h2', els => els.map(e => e.textContent)), await p.$$eval('#csApartment > section > h3, #csApartment > section summary', els => els.map(e => e.textContent))],
    [['The apartment', 'The building'], ['Details', 'The money', 'Seller and attorney']]);
  check('a co-op\'s maintenance nobody filled in says so', val('Maintenance'), 'Not known yet');
  check('the building half in the model\'s order, no money here (this made-up unit has none)', await p.$$eval('#csBuilding > section > h3', els => els.map(e => e.textContent)), ['Board and building rules', 'About the building', 'Keys and management']);
  check('the first facts on screen are the apartment\'s own: Details opens the page, Price first, before any building row', await p.evaluate(() => {
    const first = document.querySelector('#csSecs .cs-row'), b = document.getElementById('csBuilding');
    return [first.querySelector('dt').textContent, document.getElementById('csApartment').contains(first), !!(first.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)]; }), ['Price', true, true]);
  check('the pied-a-terre line heads Board and building rules (first thing in it), and it is no longer above the filter', await p.evaluate(() => {
    const el = document.getElementById('csPied'), sec = el.parentElement;
    return [sec.querySelector('h3').textContent, sec.children[1] === el, document.getElementById('csBuilding').contains(el), !!(document.getElementById('csFact').compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING)]; }), ['Board and building rules', true, true, true]);
  check('no quick tiles, no jump buttons and no row ids left behind', await p.evaluate(() => [!!document.getElementById('csQuick'), document.querySelectorAll('.cs-qa, [data-jump], [id^="csf-"]').length]), [false, 0]);
  check('the bar under the address has Apartment and Building, in a nav, after the head and before the filter', await p.evaluate(() => {
    const bar = document.getElementById('csBar'), head = document.querySelector('.cs-head'), ff = document.querySelector('.cs-ff');
    return [[...bar.querySelectorAll('a')].map(a => [a.textContent, a.getAttribute('href')]), !!(head.compareDocumentPosition(bar) & Node.DOCUMENT_POSITION_FOLLOWING), !!(bar.compareDocumentPosition(ff) & Node.DOCUMENT_POSITION_FOLLOWING), bar.querySelector('nav').getAttribute('aria-label')]; }),
    [[['Apartment', '#csApartment'], ['Building', '#csBuilding']], true, true, 'Apartment and building']);
  check('the Building heading opens the building page by its id (the page itself comes next)', [await p.$eval('#csBuildingLink', a => a.getAttribute('href')), await text(p, '#csBuildingLink')], ['../building/?id=b-1', 'Open the building\'s page']);
  const cur = () => p.$$eval('#csBar a', as => as.filter(a => a.getAttribute('aria-current') === 'true').map(a => a.textContent));
  check('the bar shows the half you are in: Apartment at the top of the page, marked with aria-current and a navy underline', [await cur(), await p.$eval('#csBar a[data-half="apartment"]', a => { const c = getComputedStyle(a); return [c.borderBottomWidth, c.borderBottomColor]; })], [['Apartment'], ['3px', 'rgb(0, 39, 58)']]);
  check('the bar: both tabs are at least 48px tall, and on a wide screen it is at most 320px wide', await p.evaluate(() => [[...document.querySelectorAll('#csBar a')].map(a => Math.round(a.getBoundingClientRect().height) >= 48), document.getElementById('csBar').getBoundingClientRect().width <= 320]), [[true, true], true]);
  await p.setViewportSize({ width: 1400, height: 420 });   // short enough that the page has somewhere to scroll
  await p.click('#csBar a[data-half="building"]');
  await p.waitForTimeout(500);
  check('a tap on Building brings that half to the top of the screen, and the address gains no hash', [await p.evaluate(() => Math.round(document.getElementById('csBuilding').getBoundingClientRect().top) < 200), new URL(p.url()).hash], [true, '']);
  check('the bar follows the scroll: Building is the one marked once its half is up the screen', await cur(), ['Building']);
  await p.evaluate(() => window.scrollTo(0, 0)); await p.waitForTimeout(300);
  check('...and scrolling back to the top marks Apartment again (from the scroll position, no tap)', await cur(), ['Apartment']);
  await p.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight)); await p.waitForTimeout(300);
  check('...and scrolling to the foot marks Building', await cur(), ['Building']);
  await p.click('#csBar a[data-half="apartment"]');
  await p.waitForTimeout(500);
  check('...and a tap on Apartment brings the apartment back', await p.evaluate(() => Math.round(document.getElementById('csApartment').getBoundingClientRect().top) < 200), true);
  check('Print opens the printed sheet for this listing, in a new tab', [await p.$eval('#csPrint', a => a.getAttribute('href')), await p.$eval('#csPrint', a => a.target)], ['../../tools/cheat-sheet/?listing=1-example-tower-4a', '_blank']);
  check('the fact filter says what it finds in few words, and the whole placeholder fits at 375px', await (async () => { await p.setViewportSize({ width: 375, height: 800 }); const r = await p.$eval('#csFact', i => { const c = getComputedStyle(i), cv = document.createElement('canvas').getContext('2d'); cv.font = c.fontWeight + ' ' + c.fontSize + ' ' + c.fontFamily; return [i.placeholder, cv.measureText(i.placeholder).width <= i.clientWidth - parseFloat(c.paddingLeft) - parseFloat(c.paddingRight)]; }); await p.setViewportSize({ width: 1400, height: 900 }); return r; })(), ['Find a fact: pets, flip tax', true]);
  check('the job-page link goes to its Facts card', await p.$eval('#csJobLink', a => a.getAttribute('href')), '../job/?listing=1-example-tower-4a#factsHost');
  check('read-only: no inputs but the two searches and the switch', await p.$$eval('main input, main textarea, main select', els => els.map(e => e.id).sort()), ['csClosed', 'csFact', 'csSearch']);
  check('the menu is there, with Cheat Sheet marked', [await p.$$eval('.nav a:not(.ph-only)', as => as.map(a => a.textContent.trim())), await p.$eval('.nav a[aria-current="page"]', a => a.textContent.trim())],
    [['Overview', 'Resell', 'New Dev', 'Calendar', 'Cheat Sheet', 'Errors', 'Tools'], 'Cheat Sheet']);

  /* find-a-fact, the list steps aside, the empty page */
  const rowsAll = await p.$$eval('#csSecs .cs-row', r => r.length);
  await p.fill('#csFact', 'keys');
  check('find a fact: only the matching line and its section stay, and a half with nothing left loses its heading', [await p.$$eval('#csSecs .cs-row:not([hidden])', r => r.map(x => x.querySelector('dt').textContent)), await p.$$eval('#csSecs section:not(.cs-sellers):not([hidden]) > h3', h => h.map(x => x.textContent)), await text(p, '#csFactN'),
    await p.$$eval('#csSecs .cs-hh', h => h.map(x => x.hidden))], [['Keys'], ['Keys and management'], '1 of ' + (rowsAll + 1) + ' facts', [true, false]]);   // the pied-a-terre line counts as a fact
  check('find a fact: the seller block stays while filtering (it is no fact section)', [await p.isVisible('#csSellers'), await p.isVisible('#csApartment')], [true, true]);
  await p.fill('#csFact', 'zzzz');
  check('find a fact: nothing matches, it says so, both headings go, the seller block stays', [await p.$$eval('#csSecs section:not(.cs-sellers):not([hidden])', s => s.length), await text(p, '#csFactN'), await p.$$eval('#csSecs .cs-hh', h => h.map(x => x.hidden)), await p.isVisible('#csBuilding'), await p.isVisible('#csSellers')],
    [0, 'No fact on this sheet matches that.', [true, true], false, true]);
  await p.fill('#csFact', 'flip tax');
  check('find a fact: one nobody has filled in says it is not known yet', await text(p, '#csFactN'), 'Flip tax: not known yet.');
  await p.press('#csFact', 'Escape');
  check('find a fact: Escape brings every line, both headings and the pied-a-terre section back', [await p.$$eval('#csSecs .cs-row:not([hidden])', r => r.length), await p.$eval('#csFact', e => e.value), await p.$$eval('#csSecs .cs-hh', h => h.map(x => x.hidden)), await p.isVisible('#csPied')], [rowsAll, '', [false, false], true]);
  await p.fill('#csFact', 'assessed value');
  check('find a fact: the pied-a-terre line is found like a fact, and its half heading shows', [await p.isVisible('#csPied'), await p.$$eval('#csSecs .cs-row:not([hidden])', r => r.length), await p.$$eval('#csSecs .cs-hh', h => h.map(x => x.hidden)), await text(p, '#csFactN')], [true, 0, [true, false], '1 of ' + (rowsAll + 1) + ' facts']);
  await p.press('#csFact', 'Escape');
  await p.fill('#csFact', 'keys');
  await p.click('#csBar a[data-half="apartment"]');
  check('a tap on the bar clears the find box first so the half is there to show', [await p.$eval('#csFact', e => e.value), await p.isVisible('#csApartment')], ['', true]);
  check('with a listing open the list steps aside, and comes back when the search is used', await (async () => {
    const hidden = await p.isHidden('#csList');
    await p.focus('#csSearch');
    return [hidden, await p.isVisible('#csList')];
  })(), [true, true]);
  const all = await bodyText(p);
  check('no "DE" and no "helper" on the page', [/\bDE\b/.test(all), /helper/i.test(all)], [false, false]);
  check('no page errors (sheet)', t.errors, []);

  /* ---------- the seller and attorney block ---------- */
  check('the seller and attorney block is closed on load (a buyer may be looking at the screen): one line, "Seller and attorney", its lines out of sight', [await p.$eval('#csSellersD', d => d.open), await p.isVisible('#csSellers summary'), await text(p, '#csSellers summary'), await p.isVisible('#csSellers p'), await p.isVisible('#csSellers')], [false, true, 'Seller and attorney', false, true]);
  await p.click('#csSellers summary');
  check('a tap on it opens the lines (and the summary has the 48px target)', [await p.$eval('#csSellersD', d => d.open), await p.isVisible('#csSellers p'), await p.$eval('#csSellers summary', e => Math.round(e.getBoundingClientRect().height))], [true, true, 48]);
  check('owner: the seller and the attorney show, phone and email as links', [(await text(p, '#csSellers')).includes('Pat Example'), (await text(p, '#csSellers')).includes('Alex Lawyer'),
    await p.$eval('#csSellers a[href^="tel:"]', a => a.getAttribute('href')), await p.$eval('#csSellers a[href^="mailto:"]', a => a.getAttribute('href')), (await text(p, '#csSellers')).includes('On screen only. Never printed.')],
    [true, true, 'tel:2125550100', 'mailto:alex@example.com', true]);
  check('the seller lines are on one line each (names keep their line break)', await p.$eval('#csSellers p', e => e.textContent), 'Pat Example\nSam Example');
  check('the seller table was asked for by the deal\'s id', t.reads.filter(r => /deal_sellers/.test(r)), ['GET deal_sellers?property_id=eq.1-example-tower-4a&select=sellers,attorney_name,attorney_firm,attorney_phone,attorney_email,version,updated_at']);
  await p.emulateMedia({ media: 'print' });
  const printed = await bodyText(p);
  check('Ctrl+P prints no seller or attorney text, and the block is not shown (even opened)', [TEXT_SELLER.test(printed), await p.isVisible('#csSellers'), await p.$eval('#csSellers', e => getComputedStyle(e).display)], [false, false, 'none']);
  check('...and the facts still print', printed.includes('Cats and small dogs'), true);
  await p.emulateMedia({ media: 'screen' });
  await t.ctx.close();

  for (const [label, member] of [['marketing', { name: 'Mark Keting', initials: 'MK', role: 'marketing', market: 'NYC' }],
    ['a NYC team member', { name: 'Nina York', initials: 'NY', role: 'team', market: 'NYC' }],
    ['admin', { name: 'Ada Min', initials: 'AM', role: 'admin' }]]) {
    t = await open({ path: '/workspace/cheat-sheet/?listing=1-example-tower-4a', members: [member] });
    check(label + ': sees the seller lines', [(await text(t.page, '#csSellers') || '').includes('Pat Example'), (await text(t.page, '#csSellers') || '').includes('Alex Lawyer')], [true, true]);
    await t.ctx.close();
  }

  /* stage 8: the Cheat Sheet is in the side panel of the owner, admin, marketing, NYC ops and NYC agents only (Q29, Q8). Anyone else who opens it by link
     (an NJ or FL agent or ops manager, James, the shared sign-in) gets the shell's refusal; nothing is read and no sheet or seller line is drawn. */
  const REFUSAL = 'This page isn\'t part of your workspace.';
  for (const [label, member] of [['an NJ-market team member', { name: 'Nina Jersey', initials: 'NJ', role: 'team', market: 'NJ' }], ['an FL ops manager', { name: 'Fran Florida', initials: 'FF', role: 'ops', market: 'FL' }],
    ['James (NJ and FL)', { name: 'James Huber', initials: 'JH', role: 'ops', market: 'NJ', markets: ['NJ', 'FL'] }]]) {
    t = await open({ path: '/workspace/cheat-sheet/?listing=1-example-tower-4a', members: [member] });
    check(label + ': opening a NYC listing by link is refused; no sheet, no seller lines, no seller request',
      [await t.page.$eval('main', e => e.hidden), ((await text(t.page, '.ws-refuse')) || '').startsWith(REFUSAL), await t.page.isVisible('#csSellers'), t.reads.some(r => /deal_sellers|properties/.test(r)), TEXT_SELLER.test(await bodyText(t.page))], [true, true, false, false, false]);
    check(label + ': no Cheat Sheet in the menu', await t.page.$$eval('.nav a:not(.ph-only)', as => as.some(a => a.textContent.trim() === 'Cheat Sheet')), false);
    await t.ctx.close();
  }

  /* an agent: live deals in their own state only, no sold-and-archived switch, a closed or other-state listing by link gets the one line */
  const AGENT = [{ name: 'Nina York', initials: 'NY', role: 'team', market: 'NYC' }];
  t = await open({ members: AGENT });
  check('a NYC agent: the list is the live NYC deals, and the "Include sold and archived" switch is not drawn', [await names(t.page), await t.page.$eval('#csClosedL', e => e.hidden + ':' + getComputedStyle(e).display)], [['1 Example Tower #4A', '2 Sample Court #2B', '9 Test Row #1'], 'true:none']);   // the computed display too: .cs-sw sets display
  check('a NYC agent: the list says "live now"', await text(t.page, '#csCount'), '3 listings, live now');
  await t.ctx.close();
  const NOT_LIVE = 'This listing isn\'t activeAsk Matt or an ops manager if you need something from it.';
  for (const [label, slug, why] of [['a sold NYC listing', '3-closed-plaza-5', NOT_LIVE], ['an archived NYC listing', '4-archived-lane-1', NOT_LIVE], ['a New Jersey listing', '12-sample-lane', 'This listing isn\'t in your stateAsk Matt or an ops manager if you need something from it.']]) {
    t = await open({ path: '/workspace/cheat-sheet/?listing=' + slug, members: AGENT });
    check('a NYC agent opening ' + label + ' by link: the one line, no sheet, no seller request, the switch never turned on',
      [await text(t.page, '#csMain'), await t.page.$('#csSecs'), t.reads.some(r => /deal_sellers/.test(r)), await t.page.isChecked('#csClosed')], [why, null, false, false]);
    await t.ctx.close();
  }
  t = await open({ path: '/workspace/cheat-sheet/?listing=2-sample-court-2b', members: AGENT });
  check('a NYC agent opens a live NYC listing by link', await text(t.page, '.cs-head h2'), '2 Sample Court #2B');
  await t.ctx.close();
  // ops (NYC) see their whole state, sold and archived too, and a sold listing by link opens
  t = await open({ path: '/workspace/cheat-sheet/?listing=3-closed-plaza-5', members: [{ name: 'Olly Ops', initials: 'OO', role: 'ops', market: 'NYC' }] });
  check('NYC ops: the switch is drawn, and a sold listing opens from a link with the switch turned on', [await t.page.$eval('#csClosedL', e => e.hidden + ':' + getComputedStyle(e).display), await text(t.page, '.cs-head h2'), await t.page.isChecked('#csClosed')], ['false:flex', '3 Closed Plaza #5', true]);
  await t.ctx.close();
  t = await open({ path: '/workspace/cheat-sheet/?listing=3-closed-plaza-5', members: [{ name: 'Olly Ops', initials: 'OO', role: 'ops', market: 'NJ' }] });
  check('NJ ops: refused too (no NYC, no Cheat Sheet)', ((await text(t.page, '.ws-refuse')) || '').startsWith(REFUSAL), true);
  await t.ctx.close();

  // no seller on file: ops is offered the job page's seller card, marketing is not
  t = await open({ path: '/workspace/cheat-sheet/?listing=1-example-tower-4a', noSeller: true, members: [{ name: 'Olly Ops', initials: 'OO', role: 'ops', market: 'NYC' }] });
  check('no seller on file: it says so, and ops gets the link to the job page\'s seller card', [(await text(t.page, '#csSellers')).includes('No seller or attorney on file'),
    await t.page.$eval('#csSellerAdd', a => a.getAttribute('href'))], [true, '../job/?listing=1-example-tower-4a#sellersHost']);
  await t.ctx.close();
  t = await open({ path: '/workspace/cheat-sheet/?listing=1-example-tower-4a', noSeller: true, members: [{ name: 'Mark Keting', initials: 'MK', role: 'marketing', market: 'NYC' }] });
  check('no seller on file, marketing: the note, no link', [(await text(t.page, '#csSellers')).includes('No seller or attorney on file'), await t.page.$('#csSellerAdd')], [true, null]);
  await t.ctx.close();

  // the shared password: no block, and not one request for the seller table
  t = await open({ path: '/workspace/cheat-sheet/?listing=1-example-tower-4a', members: [{ name: 'Team (shared)', initials: 'GVC', role: 'shared' }] });
  check('shared: the Cheat Sheet is not part of its workspace (refused); no sheet, no seller block, and no request names the seller table',
    [((await text(t.page, '.ws-refuse')) || '').startsWith('This page isn\'t part of your workspace.'), await t.page.$('#csSellers'), t.reads.some(r => /deal_sellers/.test(r)), TEXT_SELLER.test(await bodyText(t.page))], [true, null, false, false]);
  await t.ctx.close();

  /* ---------- a listing that is not in New York, and one that is not there ---------- */
  t = await open({ path: '/workspace/cheat-sheet/?listing=12-sample-lane' });
  check('an NJ listing in the address: a plain sentence, no sheet, no seller request', [await text(t.page, '#csMain'), t.reads.some(r => /deal_sellers/.test(r))].map(x => typeof x === 'string' ? x.startsWith('The Cheat Sheet is for New York listings.') : x), [true, false]);
  await t.ctx.close();
  t = await open({ path: '/workspace/cheat-sheet/?listing=nothing-here' });
  check('a listing that is not there says so', (await text(t.page, '#csMain')).startsWith('That listing isn\'t in the workspace'), true);
  await t.ctx.close();
  t = await open({ path: '/workspace/cheat-sheet/?listing=3-closed-plaza-5' });
  check('a sold listing opened from a link opens, with the switch turned on to show it', [await text(t.page, '.cs-head h2'), await t.page.isChecked('#csClosed')], ['3 Closed Plaza #5', true]);
  await t.ctx.close();

  /* ---------- the tour ---------- */
  t = await open({ path: '/workspace/cheat-sheet/?listing=1-example-tower-4a' });
  check('owner: every step of the Cheat Sheet tour has its target', await t.page.evaluate(() => GVC_WALK.missing('cheat', { role: 'owner' })), []);
  await t.ctx.close();
  t = await open({ path: '/workspace/cheat-sheet/?listing=1-example-tower-4a', members: [{ name: 'Team (shared)', initials: 'GVC', role: 'shared' }] });
  check('shared: refused, so no tour is offered', await t.page.evaluate(() => window.__offers), []);
  await t.ctx.close();

  /* review fix: the tour is offered once with no listing open (John lands here with none), and once with one */
  t = await open({ members: [{ name: 'John Gasdaska', initials: 'JG', role: 'team', market: 'NYC' }] });
  await t.page.waitForTimeout(700);
  check('no listing: the Cheat Sheet tour is offered, once', await t.page.evaluate(() => window.__offers), ['cheat']);
  check('no listing, an agent: the only step drawn is the search (the sold switch is not drawn for an agent)', await t.page.evaluate(() => GVC_WALK.steps('cheat', { role: 'team' }).map(s => s.id).filter(id => GVC_WALK.missing('cheat', { role: 'team' }).indexOf(id) === -1)), ['search']);
  await t.page.fill('#csSearch', '4a');
  await t.page.press('#csSearch', 'Enter');
  await t.page.waitForSelector('#csSecs');
  await t.page.waitForTimeout(700);
  check('opening a listing afterwards does not offer it again', await t.page.evaluate(() => window.__offers), ['cheat']);
  await t.ctx.close();
  t = await open({ path: '/workspace/cheat-sheet/?listing=1-example-tower-4a' });
  await t.page.waitForTimeout(700);
  check('a listing in the address: offered once, after the sheet is drawn', [await t.page.evaluate(() => window.__offers), await t.page.$('#csSellers') !== null], [['cheat'], true]);
  await t.ctx.close();

  /* review fix: words typed by the team show as typed; the page's own words still get the swaps */
  t = await open({ path: '/workspace/cheat-sheet/?listing=1-example-tower-4a', seller: { sellers: 'DE Pat Example', attorney_name: 'Alex Lawyer', attorney_firm: 'DE Smith LLP', attorney_phone: '', attorney_email: '', version: 1, updated_at: '2026-12-10T15:00:00Z' }, factText: 'DE board approval' });
  p = t.page;
  check('a firm, a seller and a fact value typed with "DE" show as typed', await p.evaluate(() => [document.querySelector('.cs-sellers').textContent.includes('DE Smith LLP'), document.querySelector('.cs-sellers').textContent.includes('DE Pat Example'), [...document.querySelectorAll('#csSecs dd')].some(d => d.textContent === 'DE board approval')]), [true, true, true]);
  check('page chrome still gets the swaps', await p.evaluate(() => { const e = document.createElement('p'); e.id = 'swapProbe'; e.textContent = 'DE says'; const m = document.createElement('p'); m.id = 'rawProbe'; m.setAttribute('data-raw', ''); m.textContent = 'DE says'; document.getElementById('csMain').append(e, m); return new Promise(r => setTimeout(() => r([e.textContent, m.textContent]), 200)); }), ['Elliman says', 'DE says']);
  check('no page errors (raw words)', t.errors, []);
  await t.ctx.close();

  /* the pied-a-terre line always has a place: Board and building rules is drawn for it even when the building has no rule rows */
  t = await open({ path: '/workspace/cheat-sheet/?listing=1-example-tower-4a', noRules: true });
  p = t.page;
  check('no rule rows but a pied-a-terre line: Board and building rules is drawn with the line only, in the building half, before About the building',
    [await p.$$eval('#csBuilding > section > h3', els => els.map(e => e.textContent)), await p.$$eval('#csBuilding > section:first-of-type dl', d => d.length), await text(p, '#csPied')], [['Board and building rules', 'About the building', 'Keys and management'], 0, 'Unit\'s share of the assessed value: $987,819 (5.15% of the shares)']);
  await t.ctx.close();
  // a listing in no building: no building link, no pied-a-terre line, and with only its own facts the bar still has both halves if it has both
  t = await open({ path: '/workspace/cheat-sheet/?listing=2-sample-court-2b' });
  p = t.page;
  check('a listing with no place: no "Building page" link, no pied-a-terre line', [await p.$('#csBuildingLink'), await p.$('#csPied')], [null, null]);
  check('...its own facts still fall in the right half: price and beds in The apartment, property type in The building', await p.evaluate(() => [[...document.querySelectorAll('#csApartment dt')].map(d => d.textContent), [...document.querySelectorAll('#csBuilding dt')].map(d => d.textContent)]), [['Price', 'Beds', 'Maintenance'], ['Property type']]);
  await t.ctx.close();
  // no listing open: no bar (as no seller block)
  t = await open({});
  check('no listing open: no bar, no halves', [await t.page.$('#csBar'), await t.page.$('.cs-half')], [null, null]);
  await t.ctx.close();
  // an agent reads the seller lines too: the block ends the apartment half
  t = await open({ path: '/workspace/cheat-sheet/?listing=2-sample-court-2b', members: [{ name: 'Nina York', initials: 'NY', role: 'team', market: 'NYC' }] });
  check('a NYC agent: the two halves and the bar are drawn, and the seller block is the last thing in the apartment half', [await t.page.$$eval('.cs-half', h => h.map(x => x.dataset.half)), await t.page.$('#csBar') !== null, await t.page.$eval('#csApartment', e => e.lastElementChild.id)], [['apartment', 'building'], true, 'csSellers']);
  await t.ctx.close();

  /* ---------- a phone ---------- */
  t = await open({ failPlaces: true, path: '/workspace/cheat-sheet/?listing=1-example-tower-4a' });
  await t.page.fill('#csFact', 'flip tax');
  check('find a fact: when the building did not load, it says that and never "not known yet"', await text(t.page, '#csFactN'), 'The building\'s facts didn\'t load. Refresh the page to try again.');
  await t.ctx.close();
  t = await open({ viewport: { width: 375, height: 800 }, path: '/workspace/cheat-sheet/?listing=1-example-tower-4a' });
  p = t.page;
  check('phone: no sideways scroll', await p.evaluate(() => document.documentElement.scrollWidth <= 376), true);
  check('phone: the tabs are one row, More last with Cheat Sheet under it, no name cut off', await p.$$eval('.nav a', as => { const on = as.filter(a => a.getClientRects().length); return [new Set(on.map(a => Math.round(a.getBoundingClientRect().top))).size, on.length, on[on.length - 1].title, on.every(a => a.scrollWidth <= a.clientWidth + 1)]; }), [1, 5, 'More', true]);
  check('phone: the search is at the top, one column, tap targets 44px', await p.evaluate(() => {
    const s = document.getElementById('csSearch').getBoundingClientRect(), main = document.getElementById('csMain').getBoundingClientRect(), b = document.querySelector('#csPrint').getBoundingClientRect();
    return [s.top < main.top, Math.round(main.left) === Math.round(document.getElementById('csFind').getBoundingClientRect().left), b.height >= 44];
  }), [true, true, true]);
  await p.click('#csSellers summary');   // closed on load: open it so its links have a height to measure
  check('phone: every tap target on the sheet is 44px or more (the bar, both searches, the switch, the building link, the agent and seller phone links)', await p.evaluate(() =>
    [...document.querySelectorAll('#csBar a, #csSearch, #csFact, #csClosedL, #csBuildingLink, #csTeam a, #csSellers summary, #csSellers a, #csPrint, #csJobLink')].filter(e => Math.round(e.getBoundingClientRect().height) < 44 && !(e.id === 'csBuildingLink' && e.getBoundingClientRect().height + 24 >= 44)).map(e => e.id || e.className)), []);
  check('phone: the apartment\'s own numbers are on the first screen, under the bar, and the bar is the one thing that sticks (under the top bar)', await p.evaluate(() => {
    const row = document.querySelector('#csApartment .cs-row').getBoundingClientRect(), bar = document.getElementById('csBar'), cs = getComputedStyle(bar);
    return [row.top < 700, cs.position, cs.top, bar.getBoundingClientRect().top < row.top]; }), [true, 'sticky', '52px', true]);
  check('phone: each half opens on its own subject, a gap between them and no dark band (Matt, 2026-12-28); its name is there for a screen reader', await p.evaluate(() => {
    const a = document.getElementById('csApartment'), b = document.getElementById('csBuilding'), hs = [a, b].map(x => x.querySelector('.cs-hh')), clear = e => getComputedStyle(e).backgroundColor === 'rgba(0, 0, 0, 0)';
    return [hs.every(clear), [a, b].map(x => { const h = [...x.querySelectorAll('section h3')].find(y => y.getClientRects().length); return h ? h.textContent.trim() : ''; }).every((s, k, l) => s && s !== l[1 - k]) && hs.every(h => h.querySelector('h2').getClientRects().length > 0), b.getBoundingClientRect().top - a.getBoundingClientRect().bottom >= 24, [...b.querySelectorAll('dl')].every(d => !clear(d))]; }), [true, true, true, true]);
  await p.setViewportSize({ width: 375, height: 420 });
  await p.click('#csBar a[data-half="building"]');
  await p.waitForTimeout(1500);
  check('phone: a tap on Building puts that half under the sticky bar, not behind it', await p.evaluate(() => { const top = document.getElementById('csBuilding').getBoundingClientRect().top, bar = document.getElementById('csBar').getBoundingClientRect(); return top >= bar.bottom - 1 && top < bar.bottom + 40; }), true);
  check('phone: no page errors', t.errors, []);
  await t.ctx.close();

  /* the two pictures of the new page, from the real page with a made-up listing that has more to show (SHOTS=<dir>) */
  if (process.env.SHOTS) {
    const rich = PROPS.map(d => d.id !== '1-example-tower-4a' ? d : Object.assign({}, d, { core: Object.assign({}, d.core, { baths: 2, sqft: 1480, floor: 4, exposures: ['North', 'East'], views: ['Park'], maintenance: 2100, taxesMonthly: 1325, maxFinancing: 75, flipTax: '2% of the price', yearBuilt: 1931, stories: 14, buildingFeatures: ['Doorman', 'Gym'] }) }));
    const extra = { bikes: rec('Roof rack, 20 spaces'), waitlists: rec('Storage: about two years'), utilities: rec('Heat included'), assessmentPurpose: rec('Roof and facade'), managementContacts: rec('Pat Manager, 212-555-0101'), buildingUnits: rec(120), storage: rec('Basement cage, $40 a month'), subletPolicy: rec('After two years, board approval'), washerDryer: rec('Not allowed') };
    for (const [name, viewport] of [['phone', { width: 375, height: 812 }], ['desktop', { width: 1280, height: 900 }]]) {
      t = await open({ path: '/workspace/cheat-sheet/?listing=1-example-tower-4a', props: rich, buildingFacts: extra, viewport });
      await t.page.screenshot({ path: process.env.SHOTS + '/cheat-two-halves-' + name + '.png', fullPage: true });
      await t.ctx.close();
    }
  }

  await browser.close();
  console.log('\n  ' + pass + ' passed' + (failures.length ? ', ' + failures.length + ' failed' : ''));
  if (failures.length) { console.log('\n  ' + failures.join('\n\n  ') + '\n'); process.exit(1); }
  console.log();
})().catch(e => { console.error(e); process.exit(1); });
