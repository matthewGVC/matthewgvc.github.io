/* ============================================================
   Browser test for the shell's "who sees what" (stage 8, Task 3): assets/js/workspace-shell.js with
   assets/js/who-sees.js, on a fixture page served by the test (page.route) that loads the real scripts
   in the real order. Supabase is stubbed, so no live database is touched.

     - the nav: drawn empty until whoAmI resolves, then each view's own tabs (owner with Tools; admin and
       marketing without; Ayuen NYC with Cheat Sheet; Karl FL, James NJ+FL, an FL agent without; an NYC
       agent: Overview, Calendar, Cheat Sheet (no Errors); shared: Overview, Calendar); the phone bar lays out
       its n tabs side by side, each at least 44px wide (the CSS does it; no inline grid)
     - the footer: How we name and file only where the Guide is allowed, Tasks only where the Overview draws them
     - nothing flashes before whoAmI resolves: main is invisible until body.who-ready, which every path sets
     - the page gate: a page not allowed shows the one line and main stays hidden with its contents intact;
       no role, a failed check or nobody signed in shows main
     - the sync rows, Sync now and the sync button: in the page, hidden, for everyone but the owner;
       the Drive connect is in the account menu for everyone else
     - the Errors count is kept per signed-in user and never throws when Errors isn't in the nav
     - Ctrl K: an agent never gets a sold unit or another state's listing, but does get an FL development
     - the phone's search: an agent's Overview opens on it, and NJ and FL searches end with what is coming to market nearby

     BASE=http://localhost:8091 node scripts/test-shell-sees.js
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

const WHO = {
  matt: { name: 'Matt Bloomfield', initials: 'MB', role: 'owner', market: null, markets: null },
  jonathan: { name: 'Jonathan Conlon', initials: 'JC', role: 'admin', market: 'NYC', markets: null },
  sydney: { name: 'Sydney Test', initials: 'ST', role: 'marketing', market: null, markets: null },
  ayuen: { name: 'Ayuen Gai', initials: 'AG', role: 'ops', market: 'NYC', markets: null },
  karl: { name: 'Karl Brisard', initials: 'KB', role: 'ops', market: 'FL', markets: null },
  james: { name: 'James Huber', initials: 'JH', role: 'ops', market: 'NJ', markets: ['NJ', 'FL'] },
  katie: { name: 'Katie Cook', initials: 'KC', role: 'team', market: 'NYC', markets: null },
  nicole: { name: 'Nicole Melveney', initials: 'NM', role: 'team', market: 'FL', markets: null },
  shared: { name: 'GVC Team', initials: 'GT', role: 'shared', market: null, markets: null }
};
/* a site lead (0041): the database gives him no members row to read, so the mock answers an empty members read, claim_member says site,
   and my_member hands over his row. Kept out of WHO so the loops over every view (nav, footer, sync) are the old views only. */
const EXTRA = { tj: { name: 'TJ Verdiglione', initials: 'TV', role: 'site', market: 'NJ', markets: ['NJ'], site: true },
  nina: { name: 'Nina Jersey', initials: 'NJ', role: 'team', market: 'NJ', markets: null } };   // an NJ agent, for the phone's search
const whoOf = k => WHO[k] || EXTRA[k] || null;
const FULL = ['overview', 'resell', 'newdev', 'calendar', 'cheat', 'match', 'tools'];
const NAVS = {
  matt: FULL, jonathan: FULL.slice(0, 6), sydney: FULL.slice(0, 6), ayuen: FULL.slice(0, 6),
  karl: ['overview', 'resell', 'newdev', 'calendar', 'match'], james: ['overview', 'resell', 'newdev', 'calendar', 'match'],
  katie: ['overview', 'calendar', 'cheat'], nicole: ['overview', 'newdev', 'calendar'], shared: ['overview', 'calendar']
};

const prop = (id, slug, label, market, stage, extra) => Object.assign({ id, slug, label, kind: 'sale', market, stage, side: 'list', core: { address: label, agentIds: [] }, milestones: {}, dev_project_id: null }, extra || {});
const DATA = {
  properties: [
    prop('p1', 'maple', '10 Maple Ave', 'NYC', 'Live'),
    prop('p2', 'sold-ave', '20 Soldave Street', 'NYC', 'Sold'),
    prop('p3', 'jersey', '30 Jersey Road', 'NJ', 'Live'),
    prop('p4', 'palm-unit', '40 Palmunit Drive', 'FL', 'Live', { dev_project_id: 'd1' })
  ],
  pitches: [{ id: 'q1', slug: 'elm-pitch', label: '55 Elm Street', market: 'NYC', outcome: 'open', pitched_on: '2026-12-01', core: {}, won_property_id: null }],
  dev_projects: [{ id: 'd1', slug: 'palm-tower', label: 'Palm Tower', market: 'FL', archived_at: null, house_listing_id: null, milestones: {}, size_band: null }]
};

/* the fixture page: the real scripts in the real order, <main> with contents the gate must never touch */
function fixture(pageKey) {
  const S = n => '<script src="../../assets/js/' + n + '.js"></script>';
  return '<!doctype html><html><head><meta charset="utf-8"><title>fixture</title><link rel="stylesheet" href="../../assets/css/workspace.css"><link rel="stylesheet" href="../../assets/css/workspace-phone.css" media="screen and (max-width:720px)"></head>' +
    '<body data-nav="overview"' + (pageKey ? ' data-page="' + pageKey + '"' : '') + ' data-root="../"><main class="wrap"><div id="content">Page contents</div></main>' +
    ['markets', 'words', 'supabase-config', 'property-library', 'roster', 'who-sees', 'drive-rules', 'drive-web', 'drive', 'workspace-data', 'places', 'address-aliases', 'workspace-shell', 'walkthrough', 'calendar-page'].map(S).join('') +
    '<script>window.shell = GVC_SHELL.mount({ noDrive: true });</script></body></html>';
}

/* o: who (key into WHO, or null: no role), membersFail, noSession, hold (a promise the members read waits for), viewport,
   viewas (a View-as key put in this tab's session before the page loads), realTour (the test browser says it is not automated, so the tour may be offered),
   tables (table -> rows, for a real page that reads them; a PATCH answers with them and is recorded in log.writes) */
async function open(browser, o) {
  const ctx = o.ctx || await browser.newContext({ viewport: o.viewport || { width: 1400, height: 900 } });
  const page = await ctx.newPage();
  const log = { errors: [], reads: [], writes: [], urls: [] };
  page.on('request', r => { if (/\/rest\/v1\//.test(r.url())) { const u = new URL(r.url()); if (r.method() === 'GET') log.urls.push(decodeURIComponent(u.pathname.split('/').pop().replace(/_seen$/, '') + u.search)); (r.method() === 'GET' ? log.reads : log.writes).push(r.method() + ' ' + u.pathname.split('/').pop().replace(/_seen$/, '') + (r.method() === 'GET' ? '' : ' ' + (r.postData() || ''))); } });
  if (o.viewas) await page.addInitScript(k => sessionStorage.setItem('gvc.viewas', k), o.viewas);
  if (o.realTour) await page.addInitScript(() => Object.defineProperty(navigator, 'webdriver', { get: () => false }));
  page.on('pageerror', e => log.errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|ERR_CONNECTION|47610|net::/.test(m.text())) log.errors.push(m.text()); });
  if (o.whoThrows) await page.addInitScript(() => {
    Object.defineProperty(window, 'GVC_SEES', { configurable: true, get() { return undefined; },
      set(v) { v.of = function () { throw new Error('boom'); }; Object.defineProperty(window, 'GVC_SEES', { value: v, writable: true, configurable: true }); } });
  });
  if (!o.noSession) await page.addInitScript(() => { if (!localStorage.getItem('gvc.props.session')) localStorage.setItem('gvc.props.session', JSON.stringify({ access_token: 't', refresh_token: 'r', expires_at: Date.now() + 1e8 })); });
  await page.route('**/workspace/_fixture/**', r => r.fulfill({ status: 200, contentType: 'text/html', body: fixture(new URL(r.request().url()).searchParams.get('page')) }));
  await page.route('**/auth/v1/user', r => {
    if (o.authFail) return r.abort();
    const w = o.state ? whoOf(o.state.who) : whoOf(o.who);
    r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'u-' + ((w && w.name) || 'none'), email: (((w && w.name) || 'nobody').split(' ')[0].toLowerCase()) + '@example.com' }) });
  });
  await page.route('**/rest/v1/**', async r => {
    const u = new URL(r.request().url()), table = u.pathname.split('/').pop().replace(/_seen$/, '');
    const json = (status, body) => r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (table === 'members') {
      if (o.hold) await o.hold;
      if (o.membersFail) return json(400, { message: 'members unavailable' });
      const key = o.state ? o.state.who : o.who, w = key ? whoOf(key) : null;
      if (w && w.site) return json(200, []);
      return json(200, w ? [{ name: w.name, initials: w.initials, role: w.role, market: w.market, markets: w.markets }] : []);
    }
    if (table === 'claim_member') { const k = o.state ? o.state.who : o.who, w = k ? whoOf(k) : null; return json(200, w && w.site ? { role: 'site' } : null); }
    if (table === 'my_member') { const k = o.state ? o.state.who : o.who, w = k ? whoOf(k) : null; return json(200, w && w.site ? [{ name: w.name, initials: w.initials, role: w.role, market: w.market, markets: w.markets }] : []); }
    if (o.failTable === table) return json(400, { message: 'unavailable' });
    if (o.slowTable === table) await new Promise(res => setTimeout(res, 3600));   // a read that lands after the search has given up on it (3 s)
    if (o.tables && o.tables[table]) return json(200, o.tables[table]);
    if (DATA[table]) return json(200, DATA[table]);
    return json(200, []);
  });
  return { page, ctx, log };
}
const go = (t, pageKey) => t.page.goto(BASE + '/workspace/_fixture/index.html' + (pageKey ? '?page=' + pageKey : ''), { waitUntil: 'networkidle' });
const navIds = page => page.$$eval('.nav a:not(.ph-only)', as => as.map(a => a.dataset.nav));
const mainState = page => page.evaluate(() => { const m = document.querySelector('main'); return { hidden: m.hidden, shown: getComputedStyle(m).display !== 'none', content: document.getElementById('content').textContent }; });
const refusal = page => page.$eval('.ws-refuse', e => e.innerText.replace(/\s+/g, ' ').trim()).catch(() => null);
const REFUSAL = 'This page isn\'t part of your workspace. If you need it, ask Matt. Go to the Overview';
async function search(t, q) {
  await t.page.keyboard.press('Control+k');
  await t.page.fill('#wsSearchGlobal', q);
  await t.page.waitForTimeout(600);
  return t.page.$$eval('#wsSearchRes a', as => as.map(a => a.getAttribute('href')));
}

/* buildJobs exposes who a deal is on (additive fields): listings and pitches, agentIds and suggestedAgentIds */
{
  const W = require('../assets/js/workspace-data.js');
  const js = W.buildJobs({
    properties: [prop('p9', 'x', '1 X St', 'NYC', 'Live', { core: { address: '1 X St', agentIds: ['katie-cook'], suggestedAgentIds: ['john-gasdaska'] } })],
    pitches: [{ id: 'q9', slug: 'y', label: '2 Y St', market: 'NYC', outcome: 'open', pitched_on: '2026-12-01', core: { agentIds: ['katie-cook'], suggestedAgentIds: ['marli-silver'] } }],
    devProjects: []
  }, '2026-12-11');
  const by = id => js.filter(j => j.id === id)[0];
  check('buildJobs: a listing carries agentIds and suggestedAgentIds', [by('p9').agentIds, by('p9').suggestedAgentIds], [['katie-cook'], ['john-gasdaska']]);
  check('buildJobs: a pitch carries both from its core', [by('q9').agentIds, by('q9').suggestedAgentIds], [['katie-cook'], ['marli-silver']]);
}

/* Parts: scripts/run-tests.js runs this file as SHARDS copies at once (SHARD=1/n ... n/n), each running the
   sections PART_OF gives it; with no SHARD every section runs, in order. A new section takes the next
   number and a shard in PART_OF. PART_TIMES=1 prints each section's seconds, to rebalance the shards. */
const SHARDS = 3;
const PART_OF = [3, 3, 1, 1, 3, 2, 2, 3];
const SHARD = /^(\d+)\/(\d+)$/.exec(process.env.SHARD || '');
let partAt = 0, partNow = -1;
function part(n) {
  if (process.env.PART_TIMES && partNow >= 0) console.log('  part ' + partNow + ': ' + ((Date.now() - partAt) / 1000).toFixed(1) + 's');
  partAt = Date.now(); partNow = n;
  if (PART_OF[n] === undefined) throw new Error('section ' + n + ' has no shard in PART_OF');
  return !SHARD || PART_OF[n] === +SHARD[1];
}

// a line's further actions sit behind its three dots (the Errors page): open them, then press
const tapMenu = (page, sel) => page.$eval(sel, b => { const d = b.closest('details'); if (d) d.open = true; }).then(() => page.click(sel));
(async () => {
  const browser = await chromium.launch();
  let t;

  const syncState = page => page.evaluate(() => {
    const els = ['wsSyncMini', 'wsSyncBox', 'wsSync'].map(id => document.getElementById(id)).concat([].slice.call(document.querySelectorAll('.sync-row')));
    return { n: els.length, allHidden: els.every(e => e && e.hidden && getComputedStyle(e).display === 'none'), noneHidden: els.every(e => e && !e.hidden), present: !!document.getElementById('wsFootSync') && !!document.getElementById('wsFootAsana') && !!document.getElementById('wsDrive') };
  });
  /* ---------- each view's nav, footer, sync rows and account menu (one load of the Overview), and the phone bar's grid ---------- */
  if (part(0)) {
  const FOOT = { matt: 1, jonathan: 1, sydney: 1, ayuen: 1, karl: 1, james: 1, katie: 0, nicole: 0, shared: 0 };
  const PLAT = { matt: 1, jonathan: 1, sydney: 1, ayuen: 1, karl: 1, james: 1, katie: 1, nicole: 1, shared: 0 };   // Platforms we use: every person, not the shared sign-in
  const DEALS = { matt: 1, jonathan: 1, sydney: 1, ayuen: 1, karl: 1, james: 1, katie: 1, nicole: 1, shared: 0 };   // Track record (R5): every person, not the shared sign-in
  for (const who of Object.keys(WHO)) {
    t = await open(browser, { who });
    await go(t, 'overview');
    check(who + ': nav', await navIds(t.page), NAVS[who]);
    check(who + ': the page shows', (await mainState(t.page)).shown, true);
    // the footer: Guide and Tasks only where they lead somewhere
    const f = await t.page.$$eval('.foot-links a[data-foot]', as => as.map(a => [a.dataset.foot, a.hidden, getComputedStyle(a).display === 'none']));
    check(who + ': footer ' + (FOOT[who] ? 'has' : 'has no') + ' Guide and Tasks links, ' + (PLAT[who] ? 'and' : 'nor') + ' Platforms, ' + (DEALS[who] ? 'and' : 'and no') + ' Deal records', f, [['guide', !FOOT[who], !FOOT[who]], ['platforms', !PLAT[who], !PLAT[who]], ['deals', !DEALS[who], !DEALS[who]], ['tasks', !FOOT[who], !FOOT[who]]]);
    // the sync rows, Sync now, the sync button; Drive in the account menu (the menu is opened last)
    const s = await syncState(t.page);
    check(who + ': sync elements ' + (who === 'matt' ? 'shown' : 'hidden, kept in the page'), [s.n, who === 'matt' ? s.noneHidden : s.allHidden, s.present], [6, true, true]);
    await t.page.click('#wsMe');
    const drive = await t.page.$eval('#wsMenuDrive', e => e.textContent).catch(() => null);
    check(who + ': Drive in the account menu ' + (who === 'matt' ? 'not' : ''), who === 'matt' ? drive : /Drive/.test(drive || ''), who === 'matt' ? null : true);
    check(who + ': no page errors', t.log.errors, []);
    await t.ctx.close();
    t = await open(browser, { who, viewport: { width: 390, height: 800 } });
    await go(t, 'overview');
    const bar = await t.page.$eval('.nav', n => ({ inline: n.style.gridTemplateColumns, cols: [].map.call(n.querySelectorAll('a'), a => { const r = a.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width)]; }).filter(c => c[2]) }));
    const BAR = NAVS[who].filter(k => k !== 'match' && k !== 'tools').slice(0, 4).length + 1;   // four at most, and More
    check(who + ': phone bar: no inline grid, ' + BAR + ' tabs in one row, each >= 44px', [bar.inline, bar.cols.length, new Set(bar.cols.map(c => c[1])).size, bar.cols.every(c => c[2] >= 44)], ['', BAR, 1, true]);
    const labels = await t.page.$$eval('.nav a', as => as.filter(a => a.getClientRects().length).map(a => { const sp = a.querySelector(':scope > span'), r = a.getBoundingClientRect(); return { title: a.title, shown: sp.innerText.replace(/\s+/g, ' ').trim(), fits: sp.scrollWidth <= sp.clientWidth && a.scrollWidth <= a.clientWidth, h: Math.round(r.height) }; }));
    check(who + ': phone bar: no tab label is cut off (the whole name shows, scrollWidth <= clientWidth), each tab >= 44px tall', labels.filter(l => l.shown !== l.title || !l.fits || l.h < 44), []);
    await t.ctx.close();
  }
  t = await open(browser, { who: null });
  await go(t, 'overview');
  check('no role: footer has no Guide, Platforms, Deal records or Tasks link', await t.page.$$eval('.foot-links a[data-foot]', as => as.map(a => a.hidden)), [true, true, true, true]);
  await t.ctx.close();
  }

  /* ---------- nothing drawn before whoAmI resolves ---------- */
  if (part(1)) {
  let release; const hold = new Promise(r => { release = r; });
  t = await open(browser, { who: 'matt', hold });
  await t.page.goto(BASE + '/workspace/_fixture/index.html?page=tools', { waitUntil: 'domcontentloaded' });
  await t.page.waitForTimeout(500);
  check('before whoAmI: no tabs, main hidden, sync hidden', [(await navIds(t.page)).length, (await mainState(t.page)).shown, await t.page.$eval('#wsSyncBox', e => e.hidden)], [0, false, true]);
  check('before whoAmI: main is invisible (no flash), body not who-ready', [await t.page.$eval('main', m => getComputedStyle(m).visibility), await t.page.evaluate(() => document.body.classList.contains('who-ready'))], ['hidden', false]);
  // the CSS rule alone (the script's own hidden attribute taken away) still keeps it invisible
  check('before whoAmI: the CSS keeps main invisible without the hidden attribute', await t.page.evaluate(() => { const m = document.querySelector('main'); m.hidden = false; const v = getComputedStyle(m).visibility; m.hidden = true; return v; }), 'hidden');
  release();
  await t.page.waitForFunction(() => document.querySelectorAll('.nav a:not(.ph-only)').length > 0);
  check('after whoAmI: the owner\'s tabs, main shown, sync shown', [(await navIds(t.page)).length, (await mainState(t.page)).shown, await t.page.$eval('#wsSyncBox', e => e.hidden)], [7, true, false]);
  check('after whoAmI: main visible, body who-ready', [await t.page.$eval('main', m => getComputedStyle(m).visibility), await t.page.evaluate(() => document.body.classList.contains('who-ready'))], ['visible', true]);
  await t.ctx.close();
  }

  /* ---------- the page gate ---------- */
  if (part(2)) {
  const GATE = [
    ['jonathan', 'tools', false], ['sydney', 'tools', false], ['ayuen', 'tools', false], ['katie', 'tools', false],
    ['katie', 'resell', false], ['katie', 'newdev', false], ['katie', 'match', false], ['nicole', 'match', false], ['katie', 'guide', false], ['shared', 'guide', false], ['shared', 'match', false], ['shared', 'cheat', false],
    ['nicole', 'cheat', false], ['nicole', 'tools', false], ['nicole', 'resell', false], ['karl', 'cheat', false], ['james', 'cheat', false],
    ['matt', 'tools', true], ['nicole', 'newdev', true], ['ayuen', 'cheat', true], ['ayuen', 'guide', true], ['katie', 'cheat', true], ['katie', 'building', true], ['ayuen', 'building', true], ['jonathan', 'building', true], ['shared', 'building', false], ['nicole', 'building', false], ['james', 'building', false], ['katie', 'job', true], ['shared', 'job', true],
    ['shared', 'overview', true], ['shared', 'calendar', true], ['ayuen', 'match', true], ['jonathan', 'match', true], ['jonathan', 'guide', true],
    // the track record (R5): everyone on the team; what an agent and marketing are given there is test-deals-page.js's
    ['matt', 'deals', true], ['jonathan', 'deals', true], ['ayuen', 'deals', true], ['james', 'deals', true], ['sydney', 'deals', true], ['katie', 'deals', true], ['nicole', 'deals', true], ['shared', 'deals', false]
  ];
  for (const [who, page, ok] of GATE) {
    t = await open(browser, { who });
    await go(t, page);
    const m = await mainState(t.page);
    check(who + ' on ' + page + ': ' + (ok ? 'allowed' : 'refused, main hidden, contents intact'), [m.shown, m.hidden, m.content, await refusal(t.page)], ok ? [true, false, 'Page contents', null] : [false, true, 'Page contents', REFUSAL]);
    check(who + ' on ' + page + ': no page errors', t.log.errors, []);
    check(who + ' on ' + page + ': who-ready either way', await t.page.evaluate(() => document.body.classList.contains('who-ready')), true);
    await t.ctx.close();
  }
  // whoAmI itself rejected (the sign-in check errors out): the page must not stay blank
  t = await open(browser, { who: 'katie', authFail: true });
  await go(t, 'tools');
  check('whoAmI rejected: who-ready, main visible, no refusal', [await t.page.evaluate(() => document.body.classList.contains('who-ready')), await t.page.$eval('main', m => getComputedStyle(m).visibility), await refusal(t.page)], [true, 'visible', null]);
  await t.ctx.close();
  // a whoAmI answer that makes the success handler throw (GVC_SEES.of throws): the page still shows
  t = await open(browser, { who: 'katie', whoThrows: true });
  await go(t, 'tools');
  check('whoAmI success handler throws: who-ready, main visible', [await t.page.evaluate(() => document.body.classList.contains('who-ready')), await t.page.$eval('main', m => getComputedStyle(m).visibility)], [true, 'visible']);
  await t.ctx.close();
  // a page that never decides (members read never answers): main stays hidden while whoAmI may still answer, then shows after the ~20 s safety timeout
  t = await open(browser, { who: 'katie', hold: new Promise(() => {}) });
  await t.page.goto(BASE + '/workspace/_fixture/index.html?page=overview', { waitUntil: 'domcontentloaded' });   // not networkidle: the held read never settles, and the clock matters here
  await t.page.waitForTimeout(8000);
  check('still deciding at 8 s: main not shown yet (no flash on a slow line)', await t.page.$eval('main', m => getComputedStyle(m).visibility), 'hidden');
  await t.page.waitForTimeout(13000);
  check('nothing decided within 20 s: who-ready, main visible', [await t.page.evaluate(() => document.body.classList.contains('who-ready')), await t.page.$eval('main', m => getComputedStyle(m).visibility)], [true, 'visible']);
  await t.ctx.close();
  // a page with no data-page is never gated
  t = await open(browser, { who: 'katie' });
  await go(t, '');
  check('no data-page: main shown, no refusal', [(await mainState(t.page)).shown, await refusal(t.page)], [true, null]);
  await t.ctx.close();
  // no role, a failed check, nobody signed in: the page's own card must be able to show
  t = await open(browser, { who: null });
  await go(t, 'tools');
  check('no role: main shown, no refusal, no tabs', [(await mainState(t.page)).shown, await refusal(t.page), await navIds(t.page)], [true, null, []]);
  check('no role: no page errors', t.log.errors, []);
  check('no role: who-ready, main visible', [await t.page.evaluate(() => document.body.classList.contains('who-ready')), await t.page.$eval('main', m => getComputedStyle(m).visibility)], [true, 'visible']);
  await t.ctx.close();
  t = await open(browser, { who: 'katie', membersFail: true });
  await go(t, 'tools');
  check('checkFailed: main shown, no refusal', [(await mainState(t.page)).shown, await refusal(t.page)], [true, null]);
  check('checkFailed: no page errors', t.log.errors, []);
  check('checkFailed: who-ready, main visible', [await t.page.evaluate(() => document.body.classList.contains('who-ready')), await t.page.$eval('main', m => getComputedStyle(m).visibility)], [true, 'visible']);
  await t.ctx.close();
  t = await open(browser, { who: 'katie', noSession: true });
  await go(t, 'tools');
  check('signed out: main shown, no refusal', [(await mainState(t.page)).shown, await refusal(t.page)], [true, null]);
  check('signed out: no page errors', t.log.errors, []);
  check('signed out: who-ready, main visible', [await t.page.evaluate(() => document.body.classList.contains('who-ready')), await t.page.$eval('main', m => getComputedStyle(m).visibility)], [true, 'visible']);
  await t.ctx.close();
  // paintMe (a page's own Sign in succeeded, no reload) draws the nav and re-runs the gate
  const state = { who: 'katie' };
  t = await open(browser, { state, noSession: true });
  await go(t, 'tools');
  check('paintMe: signed out first, main shown, no tabs', [(await mainState(t.page)).shown, await navIds(t.page)], [true, []]);
  await t.page.evaluate(() => { localStorage.setItem('gvc.props.session', JSON.stringify({ access_token: 't', refresh_token: 'r', expires_at: Date.now() + 1e8 })); window.shell.paintMe(); });
  await t.page.waitForFunction(() => !!document.querySelector('.ws-refuse'));
  check('paintMe after sign-in: the gate refuses Tools for an agent and the nav is hers', [(await mainState(t.page)).shown, await refusal(t.page), await navIds(t.page)], [false, REFUSAL, NAVS.katie]);
  await t.ctx.close();
  }

  /* ---------- the Errors count, kept per signed-in user ---------- */
  if (part(3)) {
  const st = { who: 'ayuen' };
  t = await open(browser, { state: st });
  await go(t, 'overview');
  await t.page.evaluate(() => window.shell.setErrors(5));
  check('Errors count: Ayuen sees 5', await t.page.$eval('.nav a[data-nav="match"]', a => a.getAttribute('data-count')), '5');
  st.who = 'jonathan'; await t.page.reload({ waitUntil: 'networkidle' });
  check('Errors count: Jonathan does not see Ayuen\'s', await t.page.$eval('.nav a[data-nav="match"]', a => a.getAttribute('data-count')), null);
  st.who = 'ayuen'; await t.page.reload({ waitUntil: 'networkidle' });
  check('Errors count: Ayuen sees his again', await t.page.$eval('.nav a[data-nav="match"]', a => a.getAttribute('data-count')), '5');
  st.who = 'katie'; await t.page.reload({ waitUntil: 'networkidle' });
  await t.page.evaluate(() => window.shell.setErrors(4));
  check('Errors count: an agent has no Errors tab and nothing throws', [await navIds(t.page), t.log.errors], [['overview', 'calendar', 'cheat'], []]);
  st.who = 'shared'; await t.page.reload({ waitUntil: 'networkidle' });
  await t.page.evaluate(() => window.shell.setErrors(3));
  check('Errors count: shared has no Errors tab and nothing throws', [await navIds(t.page), t.log.errors], [['overview', 'calendar'], []]);
  await t.ctx.close();
  }

  /* ---------- Ctrl K ---------- */
  if (part(4)) {
  t = await open(browser, { who: 'katie' });
  await go(t, 'overview');
  let hrefs = await search(t, 'soldave');
  check('agent: a sold unit/listing is never found', hrefs, []);
  hrefs = await search(t, 'jersey');
  check('agent: another state\'s listing is never found', hrefs, []);
  hrefs = await search(t, 'palmunit');
  check('agent: another state\'s development unit is not offered', hrefs, []);
  hrefs = await search(t, 'palm');
  check('agent (NYC): another state\'s development is not offered (D155)', hrefs, []);
  hrefs = await search(t, 'maple');
  check('agent: her own state\'s live listing is offered', hrefs.length, 1);
  hrefs = await search(t, 'elm');
  check('agent: a live pitch is offered', hrefs.length, 1);
  check('agent: no page errors', t.log.errors, []);
  await t.ctx.close();

  /* buildings in the search (R2, 2d): only for the views that have the building page, up to 3 of the 8 results, first, under "Buildings";
     the buildings read is its own (a failure leaves the job search working), made once per page load, capped at 500 */
  const BLD = n => ({ id: '0b1d0000-0000-4000-8000-00000000000' + n, key: 'example-' + n, label: 'Example Tower ' + n });
  const MANY = { buildings: [1, 2, 3, 4, 5].map(BLD), properties: [1, 2, 3, 4, 5, 6, 7].map(n => prop('e' + n, 'example-' + n, n + ' Example Court', 'NYC', 'Live')) };
  const grouped = page => page.$$eval('#wsSearchRes > *', es => es.map(e => e.tagName === 'A' ? 'a:' + e.querySelector('b').textContent : e.textContent));
  const holder = page => page.$eval('#wsSearchGlobal', i => [i.placeholder, i.getAttribute('aria-label')]);
  t = await open(browser, { who: 'katie', tables: MANY });
  await go(t, 'overview');
  hrefs = await search(t, 'example');
  check('Ctrl K, an NYC agent: three buildings first under a small "Buildings" label, then the jobs, 8 results in all', [hrefs.length, hrefs.slice(0, 3).map(h => /building\/\?id=0b1d0000/.test(h)), hrefs.slice(3).filter(h => /job\/\?listing=/.test(h)).length, (await grouped(t.page))[0]], [8, [true, true, true], 5, 'Buildings']);
  check('Ctrl K: the building rows say Building, and the label is drawn once, above the first', [await t.page.$$eval('#wsSearchRes a small', s => s.slice(0, 3).map(x => x.textContent)), (await grouped(t.page)).filter(x => x === 'Buildings').length], [['Building', 'Building', 'Building'], 1]);
  check('Ctrl K: the placeholder, the label and the empty line cover buildings for this view', [await holder(t.page), (await search(t, 'zzzz'), await t.page.$eval('#wsSearchRes', e => e.textContent))], [['Search an address, building or town', 'Search an address, building or town'], 'Nothing matches that. Try just the street or the town.']);
  check('Ctrl K: words that only sit inside a building\'s name: the listing first, the building after it, under its label', [(await search(t, '1')).map(h => /building\//.test(h)), await grouped(t.page)], [[false, true], ['a:1 Example Court', 'Buildings', 'a:Example Tower 1']]);
  await search(t, 'example');
  check('Ctrl K: the buildings were read once for the page, capped at 500, and not again for the next search', [t.log.urls.filter(u => /^buildings/.test(u)).length, /limit=500/.test(t.log.urls.filter(u => /^buildings/.test(u))[0] || '')], [1, true]);
  check('Ctrl K: no page errors', t.log.errors, []);
  await t.ctx.close();
  t = await open(browser, { who: 'katie', tables: MANY, failTable: 'buildings' });
  await go(t, 'overview');
  hrefs = await search(t, 'example');
  check('Ctrl K: a failed buildings read leaves the job search working (no building, no "couldn\'t load")', [hrefs.length, hrefs.filter(h => /building\//.test(h)).length, (await t.page.$eval('#wsSearchRes', e => e.textContent)).includes('couldn\'t load')], [7, 0, false]);
  await t.ctx.close();
  t = await open(browser, { who: 'katie', tables: MANY, slowTable: 'buildings' });
  await go(t, 'overview');
  await search(t, 'example');
  await t.page.waitForTimeout(3000);   // the search waits up to 3 s for the buildings, then goes on without them
  hrefs = await t.page.$$eval('#wsSearchRes a', as => as.map(a => a.getAttribute('href')));
  check('Ctrl K: a buildings read that takes longer than 3 s is given up on for that search (jobs only, no error)', [hrefs.length, hrefs.filter(h => /building\//.test(h)).length, t.log.errors], [7, 0, []]);
  await t.page.waitForTimeout(1800);
  hrefs = await search(t, 'example');
  check('Ctrl K: ...but the late answer fills the cache, so the next search finds buildings (not cached as empty for the page)', [hrefs.length, hrefs.slice(0, 3).filter(h => /building\/\?id=0b1d0000/.test(h)).length, t.log.urls.filter(u => /^buildings/.test(u)).length], [8, 3, 1]);
  await t.ctx.close();
  for (const who of ['nicole', 'shared']) {
    t = await open(browser, { who, tables: { buildings: [1, 2].map(BLD), properties: [prop('f1', 'example-f', '1 Example Beach', who === 'nicole' ? 'FL' : 'NYC', 'Live')] } });
    await go(t, 'overview');
    hrefs = await search(t, 'example');
    check('Ctrl K, ' + who + ' (a view with no building page): no building offered, the old words, and no buildings read', [hrefs.filter(h => /building\//.test(h)).length, await holder(t.page), t.log.urls.filter(u => /^buildings/.test(u)).length], [0, ['Search an address or town', 'Search an address or town'], 0]);
    check('Ctrl K, ' + who + ': the empty line says what to try', (await search(t, 'zzzz'), await t.page.$eval('#wsSearchRes', e => e.textContent)), 'Nothing matches that. Try just the street or the town.');
    await t.ctx.close();
  }
  t = await open(browser, { who: 'matt', tables: MANY });
  await go(t, 'overview');
  {
    const o = await open(browser, { who: 'matt', tables: { properties: [prop('s1', 'row-sold', '9 Sample Row', 'NYC', 'Sold'), prop('s2', 'row-archived', '9 Sample Row', 'NYC', 'Archived'), prop('s3', 'row-live', '9 Sample Row', 'NYC', 'Live')] } });
    await go(o, 'overview');
    check('Ctrl K: an open listing comes before a sold or archived one with the same words', (await search(o, 'sample row')).map(h => h.split('listing=')[1]), ['row-live', 'row-sold', 'row-archived']);
    await o.ctx.close();
  }
  check('Ctrl K, the owner: buildings first too, and a building by its label', [(await search(t, 'example')).slice(0, 3).every(h => /building\//.test(h)), (await search(t, 'example tower 4')).filter(h => /building\//.test(h)).length], [true, 1]);
  await t.ctx.close();
  t = await open(browser, { who: 'matt' });
  await go(t, 'overview');
  check('owner: a sold listing and an NJ listing are found', [(await search(t, 'soldave')).length, (await search(t, 'jersey')).length, (await search(t, 'palmunit')).length], [1, 1, 1]);
  await t.ctx.close();
  t = await open(browser, { who: 'ayuen' });
  await go(t, 'overview');
  check('ops NYC: own state, sold included; no NJ', [(await search(t, 'soldave')).length, (await search(t, 'jersey')).length], [1, 0]);
  await t.ctx.close();
  }

  /* ---------- "View as": the owner looks at the workspace as a teammate would see it (who-sees.js PREVIEWS) ---------- */
  if (part(5)) {
  const KEY = 'gvc.viewas';
  const SIX = ['admin', 'ops-nyc', 'ops-nj-fl', 'marketing', 'agent-nyc', 'agent-nj', 'agent-fl', 'site'];
  const BAR_KATIE = 'Viewing as Katie Cook (agent, NYC). Anything you save is still saved as you.';
  const setKey = async (tt, key) => { await tt.page.evaluate(([k, v]) => sessionStorage.setItem(k, v), [KEY, key]); await tt.page.reload({ waitUntil: 'networkidle' }); };
  const keyNow = page => page.evaluate(k => sessionStorage.getItem(k), KEY);
  const whoNow = page => page.evaluate(() => GVC_PROPS.whoAmI().then(w => JSON.parse(JSON.stringify(w))));
  const barOf = page => page.evaluate(() => { const b = document.getElementById('viewAsBar'); return b ? { text: b.querySelector('span').textContent, role: b.getAttribute('role'), cls: b.className, first: document.querySelector('main').firstElementChild === b, back: !!document.getElementById('viewAsBack') } : null; });
  const menuOf = async page => {
    if (!(await page.$('#wsMenu'))) await page.click('#wsMe');
    await page.waitForSelector('#wsMenu');
    return page.evaluate(() => {
      const m = document.getElementById('wsMenu');
      return { first: m.querySelector('p:not(.menu-h)').textContent, heads: [...m.querySelectorAll('p.menu-h')].map(p => p.textContent),
        views: [...m.querySelectorAll('button[data-viewas]')].map(b => ({ key: b.getAttribute('data-viewas'), label: b.firstChild.textContent, current: b.getAttribute('aria-current') })) };
    });
  };
  const closeMenuNow = page => page.evaluate(() => { const m = document.getElementById('wsMenu'); if (m) document.getElementById('wsMe').click(); });
  const reloaded = (tt, click) => Promise.all([tt.page.waitForNavigation({ waitUntil: 'networkidle' }), click()]);
  const previews = page => page.evaluate(() => GVC_SEES.PREVIEWS.map(p => ({ key: p.key, label: p.label, note: p.note, nav: GVC_SEES.of(p.who).nav })));
  const readsOf = log => [...new Set(log.reads.map(r => r.replace(/^GET /, '')))].sort();

  // b. the owner, no key: the real owner, no bar, six people in the menu and no way "back"
  t = await open(browser, { who: 'matt' });
  await go(t, 'overview');
  let w = await whoNow(t.page);
  check('view as, owner with no key: whoAmI is the real owner, not a preview', [w.name, w.role, w.email, !!w.preview, w.real], ['Matt Bloomfield', 'owner', 'matt@example.com', false, undefined]);
  check('view as, owner with no key: no bar, and the key is not set', [await barOf(t.page), await keyNow(t.page)], [null, null]);
  let mn = await menuOf(t.page);
  check('view as, owner with no key: the menu says "Signed in as" the owner, then a "View as" heading', [mn.first, mn.heads], ['Signed in as Matt Bloomfield', ['View as']]);
  check('view as, owner with no key: the menu lists the six people, none marked as current, and no "Back to my view"', [mn.views.map(v => v.key), mn.views.map(v => v.label), mn.views.some(v => v.current)],
    [SIX, ['Jonathan Conlon', 'Ayuen Gai', 'James Huber', 'Sydney Manno', 'Katie Cook', 'Marli Silver', 'Nicole Melveney', 'TJ Verdiglione'], false]);
  check('view as, owner with no key: no page errors', t.log.errors, []);
  await t.ctx.close();

  // c. the owner picks Katie Cook from the menu
  t = await open(browser, { who: 'matt' });
  await go(t, 'overview');
  await t.page.click('#wsMe');
  await reloaded(t, () => t.page.click('#wsMenu [data-viewas="agent-nyc"]'));
  check('view as, picking Katie: the page reloaded with the key in this tab\'s session', await keyNow(t.page), 'agent-nyc');
  w = await whoNow(t.page);
  check('view as, picking Katie: whoAmI is Katie Cook, a team member in NYC, marked as a preview', [w.name, w.initials, w.role, w.market, w.markets, w.preview, w.previewKey, w.previewNote], ['Katie Cook', 'KC', 'team', 'NYC', ['NYC'], true, 'agent-nyc', 'agent, NYC']);
  check('view as, picking Katie: the owner\'s own email stays, and real says who is truly signed in', [w.email, w.real], ['matt@example.com', { name: 'Matt Bloomfield', initials: 'MB', role: 'owner' }]);
  check('view as, picking Katie: the answer has exactly these fields', Object.keys(w).sort(), ['email', 'initials', 'market', 'markets', 'name', 'preview', 'previewKey', 'previewNote', 'real', 'role']);
  check('view as, picking Katie: the bar says who, that it is an agent in NYC, and that saving is still as you; it is a status, the first thing in main, with a way back',
    await barOf(t.page), { text: BAR_KATIE, role: 'status', cls: 'viewas', first: true, back: true });
  check('view as, picking Katie: the side panel is an agent\'s (Overview, Calendar, Cheat Sheet: no Errors, Resell, New Dev or Tools)', await navIds(t.page), NAVS.katie);
  const sy = await syncState(t.page);
  check('view as, picking Katie: the sync rows are hidden (kept in the page)', [sy.n, sy.allHidden, sy.present], [6, true, true]);
  mn = await menuOf(t.page);
  check('view as, picking Katie: the menu still says "Signed in as" the owner, not Katie', mn.first, 'Signed in as Matt Bloomfield');
  check('view as, picking Katie: the menu marks only her as current, and offers "Back to my view" first', [mn.views.filter(v => v.current === 'true').map(v => v.key), mn.views[0]], [['agent-nyc'], { key: '', label: 'Back to my view', current: null }]);
  await closeMenuNow(t.page);
  check('view as, picking Katie: the footer is an agent\'s (Platforms and Track record, no Guide or Tasks link)', await t.page.$$eval('.foot-links a[data-foot]', as => as.map(a => a.hidden)), [true, false, false, true]);
  await go(t, 'job');
  check('view as: the key survives a move to another workspace page in the same tab (bar and name still Katie)', [(await barOf(t.page) || {}).text, (await whoNow(t.page)).name, await keyNow(t.page)], [BAR_KATIE, 'Katie Cook', 'agent-nyc']);
  // the real answer underneath is never changed: take the key away in the page and ask again
  await t.page.evaluate(k => sessionStorage.removeItem(k), KEY);
  w = await whoNow(t.page);
  check('view as: the previewed answer was a new object; the owner\'s own answer is untouched underneath', [w.name, w.role, !!w.preview], ['Matt Bloomfield', 'owner', false]);
  check('view as, picking Katie: no page errors', t.log.errors, []);
  await t.ctx.close();

  // d. back to my view: the bar's button, then the menu's
  t = await open(browser, { who: 'matt' });
  await go(t, 'overview');
  await setKey(t, 'agent-nyc');
  check('view as, before going back: Katie\'s side panel and the bar', [await navIds(t.page), !!(await barOf(t.page))], [NAVS.katie, true]);
  await reloaded(t, () => t.page.click('#viewAsBack'));
  check('view as, the bar\'s "Back to my view": the owner\'s full side panel, no bar, no key', [await navIds(t.page), await barOf(t.page), await keyNow(t.page)], [FULL, null, null]);
  check('view as, the bar\'s "Back to my view": whoAmI is the owner again, and the sync rows are back', [(await whoNow(t.page)).role, (await syncState(t.page)).noneHidden], ['owner', true]);
  await t.ctx.close();
  t = await open(browser, { who: 'matt' });
  await go(t, 'overview');
  await setKey(t, 'agent-fl');
  check('view as, the menu\'s "Back to my view": it is the first of the View as buttons', (await menuOf(t.page)).views.map(v => v.key + '|' + v.label).slice(0, 2), ['|Back to my view', 'admin|Jonathan Conlon']);
  await reloaded(t, () => t.page.click('#wsMenu [data-viewas=""]'));
  check('view as, the menu\'s "Back to my view": the owner\'s full side panel, no bar, no key', [await navIds(t.page), await barOf(t.page), await keyNow(t.page)], [FULL, null, null]);
  check('view as, after going back the menu has no "Back to my view" again', (await menuOf(t.page)).views.map(v => v.key), SIX);
  await t.ctx.close();

  // e. each of the six: the side panel is the one GVC_SEES.of(that person) draws
  t = await open(browser, { who: 'matt' });
  await go(t, 'overview');
  const PV = await previews(t.page);
  check('view as: the list in the page is the eight, in order', PV.map(p => p.key), SIX);
  for (const p of PV) {
    if (p.key === 'site') continue;
    await setKey(t, p.key);
    check('view as ' + p.key + ': the side panel is what GVC_SEES.of(' + p.label + ').nav gives', await navIds(t.page), p.nav);
    check('view as ' + p.key + ': the bar names ' + p.label + ' and the role', (await barOf(t.page) || {}).text, 'Viewing as ' + p.label + ' (' + p.note + '). Anything you save is still saved as you.');
    const wp = await whoNow(t.page);
    check('view as ' + p.key + ': whoAmI is ' + p.label + ', a preview, signed in as the owner', [wp.name, !!wp.preview, wp.email, wp.real.name], [p.label, true, 'matt@example.com', 'Matt Bloomfield']);
    check('view as ' + p.key + ': the page shows (the owner\'s own page is never blank)', (await mainState(t.page)).shown, true);
  }
  check('view as: an ops manager is not offered Tools, a New York agent not Resell or New Dev, an NJ or FL agent New Dev but not Resell (the lists differ, so the key really changes the nav)', [...new Set(PV.map(p => p.nav.join()))].length >= 3, true);
  check('view as, the six: no page errors', t.log.errors, []);

  // f. a key that is not one of the six, an empty one, a tool page, the office TV page: nothing changes
  for (const bad of ['nope', '', 'AGENT-NYC', 'owner', 'agent-nyc ']) {
    await setKey(t, bad);
    w = await whoNow(t.page);
    check('view as, a key of "' + bad + '": whoAmI is the owner, no bar, the full side panel', [w.name, w.role, !!w.preview, await barOf(t.page), await navIds(t.page)], ['Matt Bloomfield', 'owner', false, null, FULL]);
  }
  await t.page.route('**/tools/_fixture/**', r => r.fulfill({ status: 200, contentType: 'text/html', body: fixture('') }));
  await t.page.goto(BASE + '/tools/_fixture/index.html', { waitUntil: 'networkidle' });
  await setKey(t, 'agent-nyc');
  w = await whoNow(t.page);
  check('view as, a tool page (/tools/…) with a key set: whoAmI is the owner and there is no bar', [new URL(t.page.url()).pathname.indexOf('/tools/'), w.name, !!w.preview, await barOf(t.page)], [0, 'Matt Bloomfield', false, null]);
  await go(t, 'overview');
  check('view as, back on a workspace page the same key works (so the tool-page answer was the path rule)', (await whoNow(t.page)).name, 'Katie Cook');
  const atPath = (pth) => t.page.evaluate(q => { history.pushState({}, '', q); return GVC_PROPS.whoAmI().then(x => [x.name, !!x.preview]); }, pth);
  check('view as, the office TV page (/workspace/tv/…): the owner, never a preview', await atPath('/workspace/tv/index.html'), ['Matt Bloomfield', false]);
  check('view as, a path that only looks like it (/workspacex/, /tools/workspace-notes): no preview', [await atPath('/workspacex/page.html'), await atPath('/tools/showsheet/')], [['Matt Bloomfield', false], ['Matt Bloomfield', false]]);
  check('view as, any /workspace/ page: a preview', await atPath('/workspace/jobs/'), ['Katie Cook', true]);
  await t.ctx.close();

  // g. nobody but the owner gets any of it
  for (const [who, key] of [['jonathan', 'admin'], ['jonathan', 'agent-nyc'], ['ayuen', 'admin'], ['ayuen', 'agent-nyc'], ['katie', 'admin'], ['katie', 'agent-nyc'], ['nicole', 'agent-nyc'], ['sydney', 'admin'], ['karl', 'agent-nyc'], ['james', 'admin'], ['shared', 'admin'], ['shared', 'agent-nyc']]) {
    t = await open(browser, { who, viewas: key });
    await go(t, 'overview');
    w = await whoNow(t.page);
    mn = await menuOf(t.page);
    check(who + ' with the key "' + key + '" set: still themselves, no preview', [w.name, w.role, !!w.preview, w.real], [WHO[who].name, WHO[who].role, false, undefined]);
    check(who + ' with the key "' + key + '" set: their own side panel, no bar', [await navIds(t.page), await barOf(t.page)], [NAVS[who], null]);
    check(who + ' with the key "' + key + '" set: the menu has no "View as" heading, no person buttons, no "Back to my view"', [mn.heads, mn.views, mn.first], [[], [], 'Signed in as ' + WHO[who].name]);
    check(who + ' with the key "' + key + '" set: no page errors', t.log.errors, []);
    await t.ctx.close();
  }
  // nobody signed in, or no role: no menu entries either
  t = await open(browser, { who: null, viewas: 'agent-nyc' });
  await go(t, 'overview');
  check('no role with a key set: no bar, no "View as" in the menu', [await barOf(t.page), (await menuOf(t.page)).views], [null, []]);
  await t.ctx.close();

  // h. previewing as an agent: a gated page shows the shell's own card, and reads no more than a real agent's page does
  const gateReads = {};
  for (const [label, o] of [['previewing as Katie', { who: 'matt', viewas: 'agent-nyc' }], ['Katie herself', { who: 'katie' }]]) {
    t = await open(browser, o);
    await go(t, 'resell');
    const m = await mainState(t.page);
    check(label + ' on a page her side panel lacks (the fixture\'s Resell): the shell\'s "not your page" card, main hidden, contents intact', [m.shown, m.hidden, m.content, await refusal(t.page)], [false, true, 'Page contents', REFUSAL]);
    gateReads[label] = readsOf(t.log);
    await t.ctx.close();
    t = await open(browser, o);
    await t.page.goto(BASE + '/workspace/jobs/', { waitUntil: 'networkidle' });
    await t.page.waitForTimeout(400);
    check(label + ' opening the real /workspace/jobs/: the shell\'s card says it is not hers, and the jobs list is not drawn', [((await refusal(t.page)) || '').startsWith('This page isn\'t part of your workspace.'), await t.page.$eval('main', e => e.hidden)], [true, true]);
    gateReads[label + ' jobs'] = readsOf(t.log);
    check(label + ' opening the real /workspace/jobs/: no page errors', t.log.errors, []);
    await t.ctx.close();
  }
  check('previewing as Katie on a gated fixture page reads the same tables as Katie herself would (nothing the owner alone may read)', gateReads['previewing as Katie'], gateReads['Katie herself']);
  check('previewing as Katie on the real /workspace/jobs/ reads the same tables as Katie herself would', gateReads['previewing as Katie jobs'], gateReads['Katie herself jobs']);

  // i. the tour is never offered, and the Errors count is never kept as the owner's
  t = await open(browser, { who: 'matt', viewas: 'agent-nyc', realTour: true });
  await go(t, 'overview');
  const pw = await whoNow(t.page);
  check('view as, the tour: GVC_WALK.offer is false for a previewed person, and no tour is on the page', [await t.page.evaluate(w0 => GVC_WALK.offer('overview', w0), pw), await t.page.$('.walk')], [false, null]);
  check('view as, the tour: nothing was marked as seen either', await t.page.evaluate(() => Object.keys(localStorage).filter(k => /walk/i.test(k))), []);
  check('view as, the tour (control): the same person without the preview mark is offered it, and it shows', await t.page.evaluate(w0 => { const x = Object.assign({}, w0); delete x.preview; return GVC_WALK.offer('overview', x); }, pw), true);
  check('view as, the tour (control): the tour is drawn', (await t.page.$('.walk')) !== null, true);
  await t.ctx.close();
  t = await open(browser, { who: 'matt' });
  await go(t, 'overview');
  const EK = 'gvc.ws.errors.matt@example.com';
  await t.page.evaluate(k => localStorage.setItem(k, '7'), EK);
  await setKey(t, 'admin');
  check('view as, the Errors count: the owner\'s kept 7 is not shown to the person being viewed', await t.page.$eval('.nav a[data-nav="match"]', a => a.getAttribute('data-count')), null);
  await t.page.evaluate(() => window.shell.setErrors(5));
  check('view as, the Errors count: the page shows what it is told (5), but the owner\'s kept 7 is not changed and nothing else is written',
    [await t.page.$eval('.nav a[data-nav="match"]', a => a.getAttribute('data-count')), await t.page.evaluate(() => Object.fromEntries(Object.keys(localStorage).filter(k => /^gvc\.ws\.errors/.test(k)).map(k => [k, localStorage.getItem(k)])))], ['5', { [EK]: '7' }]);
  await t.page.evaluate(k => sessionStorage.removeItem(k), KEY);
  await t.page.reload({ waitUntil: 'networkidle' });
  check('view as, the Errors count (control): back as the owner the kept 7 shows, and the count is written again', [await t.page.$eval('.nav a[data-nav="match"]', a => a.getAttribute('data-count')), await t.page.evaluate(() => { window.shell.setErrors(4); return localStorage.getItem('gvc.ws.errors.matt@example.com'); })], ['7', '4']);
  await t.ctx.close();

  // the Calendar's identity: a previewed person's roster id, by name, without asking the database
  const CALF = { who: 'matt' };
  for (const [key, want] of [['agent-nyc', 'katie-cook'], ['agent-nj', 'marli-silver'], ['agent-fl', 'nicole-melveney'], ['admin', null], ['ops-nyc', null]]) {
    t = await open(browser, Object.assign({ viewas: key }, CALF));
    await go(t, 'overview');
    const idn = await t.page.evaluate(() => GVC_CAL.identity().then(i => ({ name: i.me.name, rosterId: i.rosterId })));
    check('view as ' + key + ': the Calendar\'s roster id is ' + want + ', read from the roster by name, with no my_roster_id question', [idn.rosterId, t.log.writes.some(x => /my_roster_id/.test(x))], [want, false]);
    await t.ctx.close();
  }

  // j. GVC_PROPS.realName: the person truly signed in, whether or not someone is being viewed
  t = await open(browser, { who: 'matt' });
  await go(t, 'overview');
  check('realName: a real person gives their own name', await t.page.evaluate(() => GVC_PROPS.realName({ name: 'Pat Real', role: 'team' })), 'Pat Real');
  check('realName: a previewed person gives the owner\'s name, not the one being viewed', await t.page.evaluate(() => GVC_PROPS.realName({ name: 'Katie Cook', preview: true, real: { name: 'Matt Bloomfield' } })), 'Matt Bloomfield');
  check('realName: nobody (null, undefined, no name) gives null', await t.page.evaluate(() => [GVC_PROPS.realName(null), GVC_PROPS.realName(undefined), GVC_PROPS.realName({}), GVC_PROPS.realName({ real: {} })]), [null, null, null, null]);
  await setKey(t, 'agent-nyc');
  check('realName: on the page\'s own whoAmI while viewing as Katie, it is the owner', await t.page.evaluate(() => GVC_PROPS.whoAmI().then(x => [x.name, GVC_PROPS.realName(x)])), ['Katie Cook', 'Matt Bloomfield']);
  await t.ctx.close();

  // k. a save while previewing carries the owner's name: the Errors page, a dismissed line, as the previewed admin
  const ROW = { id: 'p1', slug: '100-example-st-4a', label: 'x', kind: 'sale', market: 'NYC', stage: 'Live', stage_source: 'DE', version: 3, side: 'list',
    core: { address: '100 EXAMPLE ST', unit: '4A', neighborhood: 'Testville' }, de: { status: 'Active', price: 4500000 }, de_listing_id: '9001', folder_state: 'linked', drive_folder: 'GVC - New York/Building Information/100 Example St/4A',
    match: { list: [{ code: 'M3', key: 'M3', text: 'Asana says $4,750,000; DE says $4,500,000.', values: { asana: 4750000, de: 4500000 }, fixAt: 'Asana', who: ['Elyse Gutman'], since: '2026-10-13' }], dismissed: {} } };
  t = await open(browser, { who: 'matt', viewas: 'admin', tables: { properties: [ROW] } });
  await t.page.goto(BASE + '/workspace/match/', { waitUntil: 'networkidle' });
  await t.page.waitForSelector('.mline[data-key="M3"] .ovf > summary');
  check('view as, the Errors page as the previewed admin: the bar is there and the page is an admin\'s', [((await barOf(t.page)) || {}).text, await t.page.$eval('main', e => e.hidden)], ['Viewing as Jonathan Conlon (admin). Anything you save is still saved as you.', false]);
  await tapMenu(t.page, '.mline[data-key="M3"] [data-dismiss]');
  await t.page.fill('.mline[data-key="M3"] input.reason', 'Agent says Asana is right');
  await t.page.click('.mline[data-key="M3"] [data-confirm]');
  await t.page.waitForTimeout(600);
  const patch = t.log.writes.filter(x => /^PATCH properties/.test(x))[0] || '';
  const pbody = patch ? JSON.parse(patch.slice(patch.indexOf('{'))) : {};
  const dis = ((pbody.match || {}).dismissed || {}).M3 || {};
  check('view as, a dismissed Errors line saved while viewing as Jonathan: "by" is the owner\'s real name, never Jonathan\'s', [dis.by, dis.reason, !!dis.at], ['Matt Bloomfield', 'Agent says Asana is right', true]);
  check('view as, a dismissed Errors line: no Jonathan Conlon anywhere in what was saved', t.log.writes.filter(x => /Jonathan/.test(x)), []);
  check('view as, the Errors page: no page errors', t.log.errors, []);
  await t.ctx.close();

  // l. a phone: the bar wraps, nothing scrolls sideways, the button is a real tap target
  // the fixture page is wider than a phone with or without the bar (its <main> has no page CSS), so this is the real Errors page
  t = await open(browser, { who: 'matt', tables: { properties: [ROW] }, viewport: { width: 375, height: 800 } });
  await t.page.goto(BASE + '/workspace/match/', { waitUntil: 'networkidle' });
  const plainW = await t.page.evaluate(() => document.documentElement.scrollWidth);
  await t.ctx.close();
  t = await open(browser, { who: 'matt', viewas: 'ops-nj-fl', tables: { properties: [ROW] }, viewport: { width: 375, height: 800 } });
  await t.page.goto(BASE + '/workspace/match/', { waitUntil: 'networkidle' });
  const ph = await t.page.evaluate(W0 => {
    const b = document.getElementById('viewAsBar'), r = b.getBoundingClientRect(), bk = document.getElementById('viewAsBack').getBoundingClientRect(), sp = b.querySelector('span').getBoundingClientRect();
    return { text: b.querySelector('span').textContent, inside: r.left >= 0 && r.right <= 376, backInside: bk.left >= r.left - 1 && bk.right <= r.right + 1, wraps: bk.top >= sp.bottom - 1 || sp.height > 22, back: Math.round(bk.height), noSide: document.documentElement.scrollWidth <= Math.max(376, W0), barNoSide: b.scrollWidth <= b.clientWidth + 1 };
  }, plainW);
  check('view as, phone 375px: the long bar text wraps inside the bar, the bar and the button stay on screen, no sideways scroll (and the page is no wider than it is without the bar)', [ph.inside, ph.backInside, ph.wraps, ph.noSide, ph.barNoSide], [true, true, true, true, true]);
  check('view as, phone 375px: "Back to my view" is at least 34px tall', ph.back >= 34, true);
  check('view as, phone 375px: the bar still says who (ops manager, NJ and FL)', ph.text, 'Viewing as James Huber (ops manager, NJ and FL). Anything you save is still saved as you.');
  mn = await menuOf(t.page);
  check('view as, phone 375px: the menu opens with the eight people and fits the screen (or scrolls inside itself)', [mn.views.length, await t.page.evaluate(() => { const m = document.getElementById('wsMenu'), r = m.getBoundingClientRect(); return r.left >= 0 && r.right <= 376 && r.top >= 0 && (r.bottom <= innerHeight + 1 || getComputedStyle(m).overflowY === 'auto'); })], [9, true]);
  await t.ctx.close();

  // m. keyboard: Tab reaches every View as button, Escape closes the menu and gives focus back
  t = await open(browser, { who: 'matt' });
  await go(t, 'overview');
  await t.page.focus('#wsMe');
  await t.page.keyboard.press('Enter');
  await t.page.waitForSelector('#wsMenu');
  const seenKeys = [];
  for (let i = 0; i < 14; i++) { await t.page.keyboard.press('Tab'); const k = await t.page.evaluate(() => document.activeElement && document.activeElement.getAttribute('data-viewas')); if (k !== null && seenKeys.indexOf(k) === -1) seenKeys.push(k); }
  check('view as, keyboard: Tab from the account button reaches all seven View as buttons, in order', seenKeys, SIX);
  await t.page.keyboard.press('Escape');
  check('view as, keyboard: Escape closes the menu and gives focus back to the account button', [await t.page.$('#wsMenu'), await t.page.evaluate(() => document.activeElement && document.activeElement.id)], [null, 'wsMe']);
  await t.page.focus('#wsMe'); await t.page.keyboard.press('Enter');
  await t.page.focus('#wsMenu [data-viewas="ops-nyc"]');
  await reloaded(t, () => t.page.keyboard.press('Enter'));
  check('view as, keyboard: Enter on a View as button picks that person', [await keyNow(t.page), (await barOf(t.page) || {}).text], ['ops-nyc', 'Viewing as Ayuen Gai (ops manager, NYC). Anything you save is still saved as you.']);
  // signing out clears the key
  await t.page.click('#wsMe');
  t.page.on('dialog', d => d.accept());
  await Promise.all([t.page.waitForNavigation({ waitUntil: 'load' }).catch(() => {}), t.page.click('#wsMenu > button:last-child')]);
  await t.page.waitForTimeout(300);
  check('view as: signing out clears the key', await keyNow(t.page), null);
  await t.ctx.close();
  }

  /* ---------- a site lead (0041): one page, no search, no Drive; the owner can preview him ---------- */
  if (part(6)) {
  const SITE_URL = /\/workspace\/site\/$/;
  const landed = async (t, pageKey) => {
    await t.ctx.route('**/workspace/site/', r => r.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>site</title><p>site page</p>' }));
    await go(t, pageKey);
    await t.page.waitForTimeout(300);
    return t.page.url();
  };
  for (const pg of ['overview', 'job', 'guide', 'platforms', 'tools', 'match', 'newdev', 'calendar', 'resell', 'cheat', 'building', 'add-place', 'deals']) {
    t = await open(browser, { who: 'tj' });
    check('a site lead on ' + pg + ' is sent to the site page, not shown a refusal', SITE_URL.test(await landed(t, pg)), true);
    await t.ctx.close();
  }
  t = await open(browser, { who: 'tj' });
  await go(t, 'site');
  const mm = await mainState(t.page);
  check('a site lead on the site page: shown, no refusal, no redirect, no page errors', [mm.shown, await refusal(t.page), /page=site$/.test(t.page.url()), t.log.errors], [true, null, true, []]);
  // no nav at all: no links, and nothing drawn (no rail on a desktop, no tab bar on a phone), no Beta pill, no footer links; the team line stays
  const closed = page => page.evaluate(() => {
    const vis = e => !!e && getComputedStyle(e).display !== 'none' && !e.hidden && e.getBoundingClientRect().width > 0;
    const m = document.querySelector('main'), b = getComputedStyle(document.body), top = document.querySelector('.top');
    return { navLinks: document.querySelectorAll('.nav a:not(.ph-only)').length, nav: vis(document.querySelector('.nav')), beta: vis(document.querySelector('.beta')), footLinks: vis(document.querySelector('.foot-links')),
      footText: document.querySelector('.foot').innerText.trim(), padLeft: b.paddingLeft, padBottom: b.paddingBottom, mainLeft: Math.round(m.getBoundingClientRect().left), topFixed: getComputedStyle(top).position === 'fixed',
      me: vis(document.getElementById('wsMe')), sideways: document.documentElement.scrollWidth > window.innerWidth };
  });
  const CLOSED = { navLinks: 0, nav: false, beta: false, footLinks: false, footText: 'The GVC Team \u00b7 Douglas Elliman', padLeft: '0px', padBottom: '0px', mainLeft: 0, topFixed: false, me: true, sideways: false };
  const cd = await closed(t.page);
  check('a site lead on a desktop: no nav, no Beta, no footer links but the team line, no sidebar gutter, no bottom padding, the account button there', [cd.navLinks, cd.nav, cd.beta, cd.footLinks, cd.footText, cd.padLeft, cd.padBottom, cd.topFixed, cd.me, cd.sideways], [0, false, false, false, CLOSED.footText, '0px', '0px', false, true, false]);
  check('a site lead on a desktop: the page\'s column starts at the left edge of the window (no empty sidebar gutter)', cd.mainLeft < 40, true);
  check('a site lead: the members read came back empty and my_member told who he is (the name is on the account button)', [t.log.writes.some(w => /my_member/.test(w)), t.log.writes.some(w => /claim_member/.test(w)), await t.page.$eval('#wsMeAv', e => e.textContent)], [true, true, 'TV']);
  check('a site lead: no search button, Ctrl K opens nothing', [await t.page.$eval('#wsSearchBtn', b => b.hidden && getComputedStyle(b).display === 'none'), await (async () => { await t.page.keyboard.press('Control+k'); await t.page.waitForTimeout(300); return !!(await t.page.$('#wsSearchPop')); })()], [true, false]);
  check('a site lead: no sync rows, and the footer has no Guide, Platforms, Deal records or Tasks link', [(await syncState(t.page)).allHidden, await t.page.$$eval('.foot-links a[data-foot]', as => as.map(a => a.hidden))], [true, [true, true, true, true]]);
  await t.page.click('#wsMe');
  check('a site lead: the account menu is his name and Sign out (no Connect Drive, no View as, no tour)', await t.page.$$eval('#wsMenu > *', es => es.map(e => (e.tagName + ':' + e.textContent.trim()).replace(/\s+/g, ' '))), ['P:Signed in as TJ Verdiglione', 'BUTTON:Sign out']);
  check('a site lead: no read of any job table from the shell', t.log.reads.filter(r => /properties|pitches|dev_projects|members/.test(r.replace(/^GET /, ''))).filter(r => !/members/.test(r)), []);
  await t.ctx.close();

  t = await open(browser, { who: 'tj', viewport: { width: 390, height: 800 } });
  await go(t, 'site');
  const cp = await closed(t.page);
  check('a site lead on a phone: no tab bar, no Beta, no footer links but the team line, no bottom padding left for a bar, the account button there', [cp.navLinks, cp.nav, cp.beta, cp.footLinks, cp.footText, cp.padLeft, cp.padBottom, cp.topFixed, cp.me], [0, false, false, false, CLOSED.footText, '0px', '0px', false, true]);
  await t.ctx.close();
  t = await open(browser, { who: 'matt', viewas: 'site', viewport: { width: 390, height: 800 } });
  await go(t, 'site');
  check('the owner viewing as TJ on a phone: no tab bar, no bottom padding, and his bar and way back stay', [await closed(t.page).then(c => [c.nav, c.padBottom]), !!(await t.page.$('#viewAsBar')), !!(await t.page.$('#viewAsBack'))], [[false, '0px'], true, true]);
  await t.ctx.close();

  // who may open the site page: by role
  for (const [who, ok] of [['matt', true], ['jonathan', true], ['ayuen', true], ['karl', true], ['james', true], ['sydney', false], ['katie', false], ['nicole', false], ['shared', false]]) {
    t = await open(browser, { who });
    await go(t, 'site');
    const m = await mainState(t.page);
    check(who + ' on site: ' + (ok ? 'allowed (in pages, not in the nav)' : 'refused'), [m.shown, await refusal(t.page), (await navIds(t.page)).indexOf('site')], ok ? [true, null, -1] : [false, REFUSAL, -1]);
    await t.ctx.close();
  }

  // the owner previewing him: the same redirect and the same closed shell, but the owner's own View as menu and bar stay
  t = await open(browser, { who: 'matt', viewas: 'site' });
  check('the owner viewing as TJ is sent from the Overview to the site page', SITE_URL.test(await landed(t, 'overview')), true);
  await t.ctx.close();
  t = await open(browser, { who: 'matt', viewas: 'site' });
  await go(t, 'site');
  check('the owner viewing as TJ: main shown, no nav, no search button, no Beta, no footer links', [(await mainState(t.page)).shown, await navIds(t.page), await t.page.$eval('#wsSearchBtn', b => b.hidden), await closed(t.page).then(c => [c.nav, c.beta, c.footLinks, c.padLeft, c.padBottom])], [true, [], true, [false, false, false, '0px', '0px']]);
  const bar = await t.page.$eval('#viewAsBar', e => e.innerText.replace(/\s+/g, ' ').trim()).catch(() => null);
  check('the owner viewing as TJ: the bar says so and keeps its way back', [bar, !!(await t.page.$('#viewAsBack'))], ['Viewing as TJ Verdiglione (site lead). Anything you save is still saved as you. Back to my view', true]);
  await t.page.click('#wsMe');
  check('the owner viewing as TJ: the menu has View as with TJ marked, Back to my view, no Connect Drive', [await t.page.$eval('#wsMenu [data-viewas="site"]', b => [b.textContent, b.getAttribute('aria-current')]), !!(await t.page.$('#wsMenu [data-viewas=""]')), await t.page.$('#wsMenuDrive')], [['TJ Verdiglionesite lead', 'true'], true, null]);
  await t.ctx.close();
  t = await open(browser, { who: 'matt' });
  await go(t, 'overview');
  await t.page.click('#wsMe');
  check('the owner\'s own menu lists TJ among the people to view as', await t.page.$$eval('#wsMenu [data-viewas]', bs => bs.map(b => b.getAttribute('data-viewas'))), ['admin', 'ops-nyc', 'ops-nj-fl', 'marketing', 'agent-nyc', 'agent-nj', 'agent-fl', 'site']);
  await t.ctx.close();
  }

  /* ---------- the phone's search: an agent's Overview opens on it, and NJ and FL searches end with what is coming to market nearby ---------- */
  if (part(7)) {
  const PHONE = { width: 390, height: 844 }, day = n => new Date(Date.now() + n * 864e5).toISOString();
  const line = (gid, name, town, state, x) => Object.assign({ asana_gid: gid, name, section: 'Imminent', town, state, units: null, window_start: day(200).slice(0, 10), window_end: day(230).slice(0, 10), est_listing: null, listing_date: null, touched_at: day(-10), read_at: day(0), dev_project_id: null, gone_at: null }, x || {});
  const LINES = [line('1', 'Loose Brielle House', 'Brielle', 'NJ', { units: 4 }), line('2', 'Belmar Corner', 'Belmar', 'NJ'), line('3', 'Far Surf House', 'Surf City', 'NJ'), line('4', 'Paused Brielle', 'Brielle', 'NJ', { section: 'Pause' }), line('5', 'Delray House', 'Delray Beach', 'FL')];
  const tables = { dev_pipeline: LINES };
  const asked = t => t.log.reads.filter(r => /dev_pipeline/.test(r)).length;
  const find = async (t, q) => { await t.page.fill('#wsFindQ', q); await t.page.waitForSelector('#wsFindRes:not([aria-busy])', { state: 'attached' }); return t.page.evaluate(() => ({
    heads: [...document.querySelectorAll('#wsFindRes .sgroup')].map(e => e.textContent), rows: [...document.querySelectorAll('#wsFindRes a')].map(a => a.querySelector('b').textContent),
    note: [...document.querySelectorAll('#wsFindRes p')].map(p => p.textContent) })); };
  const boxOf = page => page.evaluate(() => { const b = document.getElementById('wsFind'); return b ? { shown: getComputedStyle(b).display !== 'none', first: document.querySelector('main').firstElementChild === b, focused: b.contains(document.activeElement) } : null; });

  t = await open(browser, { who: 'nina', tables, viewport: PHONE });
  await go(t, 'overview');
  check('phone: an NJ agent\'s Overview opens on the search, the first thing in the page, without taking the focus', await boxOf(t.page), { shown: true, first: true, focused: false });
  check('phone: nothing is drawn under it, and the pipeline is not read, until someone types', [await t.page.$eval('#wsFindRes', e => e.innerHTML), asked(t)], ['', 0]);
  let f = await find(t, 'jersey');
  check('phone: an NJ agent finds a listing', f.rows, ['30 Jersey Road']);
  f = await find(t, 'brielle');
  check('phone: a town shows what is coming to market nearby, nearest first; not the far one, the paused one or Florida\'s', f, { heads: ['Coming to market nearby'], rows: ['Loose Brielle House', 'Belmar Corner'], note: [] });
  check('phone: a loose line opens the New Dev board at itself', await t.page.$$eval('#wsFindRes a', as => as.map(a => a.getAttribute('href'))), ['../new-dev/#line-1', '../new-dev/#line-2']);
  await find(t, 'belmar');
  check('phone: the pipeline is read once however many searches', asked(t), 1);
  check('phone: every row and the box are big enough to tap, and a tap does not zoom an iPhone', await t.page.evaluate(() => [[...document.querySelectorAll('#wsFindRes a')].every(a => a.getBoundingClientRect().height >= 44), document.querySelector('.find-l').getBoundingClientRect().height >= 44, parseFloat(getComputedStyle(document.getElementById('wsFindQ')).fontSize) >= 16]), [true, true, true]);
  check('phone: no row is marked until an arrow key', await t.page.$('#wsFindRes [aria-selected]'), null);
  await t.page.focus('#wsFindQ'); await t.page.keyboard.press('Enter');
  check('phone: Enter puts the keyboard away and stays on the page', [await t.page.evaluate(() => document.activeElement.id), /page=overview/.test(t.page.url())], ['', true]);
  await t.page.focus('#wsFindQ'); await t.page.keyboard.press('ArrowDown');
  check('phone: an arrow marks the first row', await t.page.$eval('#wsFindRes [aria-selected] b', e => e.textContent), 'Belmar Corner');
  await t.page.keyboard.press('Escape');
  check('phone: Escape empties it', [await t.page.inputValue('#wsFindQ'), await t.page.$eval('#wsFindRes', e => e.innerHTML)], ['', '']);
  await t.page.evaluate(() => document.activeElement.blur());
  await t.page.click('#wsSearchBtn');
  check('phone: the header\'s search button goes to that box, never a second one', [await t.page.$('#wsSearchPop'), await t.page.evaluate(() => document.activeElement.id)], [null, 'wsFindQ']);
  f = await find(t, 'zzzz');
  check('phone: nothing found says so', f, { heads: [], rows: [], note: ['Nothing matches that. Try just the street or the town.'] });
  check('phone: no page errors', t.log.errors, []);
  await t.ctx.close();

  t = await open(browser, { who: 'nicole', tables, viewport: PHONE });
  await go(t, 'overview');
  f = await find(t, 'delray beach');
  check('phone: a Florida agent gets Florida\'s lines', [f.heads, f.rows], [['Coming to market nearby'], ['Delray House']]);
  f = await find(t, 'brielle');
  check('phone: and never New Jersey\'s', f.rows, []);
  await t.ctx.close();

  t = await open(browser, { who: 'katie', tables, viewport: PHONE });
  await go(t, 'overview');
  check('phone: a New York agent opens on the search too', (await boxOf(t.page)).shown, true);
  f = await find(t, 'brielle');
  check('phone: but has no pipeline lines, and the pipeline is never read', [f.rows, asked(t)], [[], 0]);
  f = await find(t, 'palm');
  check('phone: and finds no development, in any state (D155)', f, { heads: [], rows: [], note: ['Nothing matches that. Try just the street or the town.'] });
  await t.ctx.close();

  t = await open(browser, { who: 'nina', tables });
  await go(t, 'overview');
  check('a computer: the box is not shown', (await boxOf(t.page)).shown, false);
  await search(t, 'brielle'); await t.page.waitForSelector('#wsSearchRes:not([aria-busy])');
  check('a computer: the header\'s search has the same nearby lines, the first one marked', [await t.page.$$eval('#wsSearchRes a b', bs => bs.map(b => b.textContent)), await t.page.$eval('#wsSearchRes [aria-selected] b', b => b.textContent)], [['Loose Brielle House', 'Belmar Corner'], 'Loose Brielle House']);
  await t.page.keyboard.press('Enter');
  await t.page.waitForURL(/\/workspace\/new-dev\//);
  check('a computer: Enter opens the marked line', /\/workspace\/new-dev\//.test(t.page.url()), true);
  await t.ctx.close();

  t = await open(browser, { who: 'matt', tables });
  await go(t, 'overview');
  await search(t, 'delray'); await t.page.waitForSelector('#wsSearchRes:not([aria-busy])');
  check('a computer: the owner\'s header search has them too', await t.page.$$eval('#wsSearchRes a b', bs => bs.map(b => b.textContent)), ['Delray House']);
  await t.ctx.close();

  t = await open(browser, { who: 'nina', tables, slowTable: 'dev_pipeline', viewport: PHONE });
  await go(t, 'overview');
  await t.page.fill('#wsFindQ', 'belmar'); await t.page.waitForTimeout(300);
  f = await find(t, 'surf city');
  check('phone: an answer to the older words never lands over the newer ones', f.rows, ['Far Surf House']);
  await t.ctx.close();

  t = await open(browser, { who: 'tj', tables, viewport: PHONE });
  await go(t, 'site');
  check('phone: a site lead has no search box, and the pipeline is never read', [await boxOf(t.page), asked(t)], [null, 0]);
  await t.ctx.close();

  for (const who of ['matt', 'jonathan', 'ayuen', 'shared']) {
    t = await open(browser, { who, tables, viewport: PHONE });
    await go(t, 'overview');
    check('phone: ' + who + '\'s Overview has no such box', [await boxOf(t.page), await t.page.evaluate(() => document.body.classList.contains('ws-find'))], [null, false]);
    await t.ctx.close();
  }
  t = await open(browser, { who: 'nina', tables, viewport: PHONE });
  await go(t, 'calendar');
  check('phone: only the Overview has it', await boxOf(t.page), null);
  await t.ctx.close();

  t = await open(browser, { who: 'nina', failTable: 'dev_pipeline', viewport: PHONE });
  await go(t, 'overview');
  f = await find(t, 'jersey');
  check('phone: when the pipeline can\'t be read the listings still show, and it says so', f, { heads: [], rows: ['30 Jersey Road'], note: ['Couldn\'t check what\'s coming to market.'] });
  await find(t, 'jersey road');
  check('phone: and the next search asks again', asked(t) >= 2, true);
  await t.ctx.close();

  t = await open(browser, { who: 'nina', tables: { dev_pipeline: LINES.map(l => Object.assign({}, l, { read_at: day(-9) })) }, viewport: PHONE });
  await go(t, 'overview');
  f = await find(t, 'brielle');
  check('phone: a list that stopped being read says since when', [f.rows.length, f.note.length, /^The pipeline list hasn't been read since .+\.$/.test(f.note[0] || '')], [2, 1, true]);
  await t.ctx.close();

  t = await open(browser, { who: 'matt', viewas: 'agent-nj', tables, viewport: PHONE });
  await go(t, 'overview');
  const vb = await t.page.evaluate(() => { const b = document.getElementById('wsFind'), v = document.getElementById('viewAsBar'); return { bar: !!v, box: !!b, after: !!(b && v && (v.compareDocumentPosition(b) & 4)) }; });
  check('phone: the owner viewing as an agent sees the box, under the View as bar', vb, { bar: true, box: true, after: true });
  await t.ctx.close();
  }

  if (process.env.PART_TIMES) console.log('  part ' + partNow + ': ' + ((Date.now() - partAt) / 1000).toFixed(1) + 's');
  await browser.close();
  if (failures.length) { console.log(failures.length + ' FAILED, ' + pass + ' passed\n\n' + failures.join('\n\n')); process.exit(1); }
  console.log(pass + ' passed');
})().catch(e => { console.error(e); process.exit(1); });
