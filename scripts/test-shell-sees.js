/* ============================================================
   Browser test for the shell's "who sees what" (stage 8, Task 3): assets/js/workspace-shell.js with
   assets/js/who-sees.js, on a fixture page served by the test (page.route) that loads the real scripts
   in the real order. Supabase is stubbed, so no live database is touched.

     - the nav: drawn empty until whoAmI resolves, then each view's own tabs (owner with Tools; admin and
       marketing without; Ayuen NYC with Cheat Sheet; Karl FL, James NJ+FL, an FL agent without; an NYC
       agent: Overview, Calendar, Errors, Cheat Sheet; shared: Overview, Calendar); the phone bar lays out
       its n tabs side by side, each at least 44px wide (the CSS does it; no inline grid)
     - the footer: How we name and file only where the Guide is allowed, Tasks only where the Overview draws them
     - nothing flashes before whoAmI resolves: main is invisible until body.who-ready, which every path sets
     - the page gate: a page not allowed shows the one line and main stays hidden with its contents intact;
       no role, a failed check or nobody signed in shows main
     - the sync rows, Sync now and the sync button: in the page, hidden, for everyone but the owner;
       the Drive connect is in the account menu for everyone else
     - the Errors count is kept per signed-in user and never throws when Errors isn't in the nav
     - Ctrl K: an agent never gets a sold unit or another state's listing, but does get an FL development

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
const FULL = ['overview', 'resell', 'newdev', 'calendar', 'cheat', 'match', 'tools'];
const NAVS = {
  matt: FULL, jonathan: FULL.slice(0, 6), sydney: FULL.slice(0, 6), ayuen: FULL.slice(0, 6),
  karl: ['overview', 'resell', 'newdev', 'calendar', 'match'], james: ['overview', 'resell', 'newdev', 'calendar', 'match'],
  katie: ['overview', 'calendar', 'cheat', 'match'], nicole: ['overview', 'calendar', 'match'], shared: ['overview', 'calendar']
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
  return '<!doctype html><html><head><meta charset="utf-8"><title>fixture</title><link rel="stylesheet" href="../../assets/css/workspace.css"></head>' +
    '<body data-nav="overview"' + (pageKey ? ' data-page="' + pageKey + '"' : '') + ' data-root="../"><main class="wrap"><div id="content">Page contents</div></main>' +
    ['markets', 'words', 'supabase-config', 'property-library', 'roster', 'who-sees', 'drive-rules', 'drive-web', 'drive', 'workspace-data', 'places', 'address-aliases', 'workspace-shell'].map(S).join('') +
    '<script>window.shell = GVC_SHELL.mount({ noDrive: true });</script></body></html>';
}

/* o: who (key into WHO, or null: no role), membersFail, noSession, hold (a promise the members read waits for), viewport */
async function open(browser, o) {
  const ctx = o.ctx || await browser.newContext({ viewport: o.viewport || { width: 1400, height: 900 } });
  const page = await ctx.newPage();
  const log = { errors: [] };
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
    const w = o.state ? WHO[o.state.who] : WHO[o.who];
    r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'u-' + ((w && w.name) || 'none'), email: (((w && w.name) || 'nobody').split(' ')[0].toLowerCase()) + '@example.com' }) });
  });
  await page.route('**/rest/v1/**', async r => {
    const u = new URL(r.request().url()), table = u.pathname.split('/').pop();
    const json = (status, body) => r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (table === 'members') {
      if (o.hold) await o.hold;
      if (o.membersFail) return json(400, { message: 'members unavailable' });
      const key = o.state ? o.state.who : o.who, w = key ? WHO[key] : null;
      return json(200, w ? [{ name: w.name, initials: w.initials, role: w.role, market: w.market, markets: w.markets }] : []);
    }
    if (table === 'claim_member') return json(200, null);
    if (DATA[table]) return json(200, DATA[table]);
    return json(200, []);
  });
  return { page, ctx, log };
}
const go = (t, pageKey) => t.page.goto(BASE + '/workspace/_fixture/index.html' + (pageKey ? '?page=' + pageKey : ''), { waitUntil: 'networkidle' });
const navIds = page => page.$$eval('.nav a', as => as.map(a => a.dataset.nav));
const mainState = page => page.evaluate(() => { const m = document.querySelector('main'); return { hidden: m.hidden, shown: getComputedStyle(m).display !== 'none', content: document.getElementById('content').textContent }; });
const refusal = page => page.$eval('.ws-refuse', e => e.innerText.replace(/\s+/g, ' ').trim()).catch(() => null);
const REFUSAL = 'This page isn\'t part of your workspace. Go to the Overview';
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

(async () => {
  const browser = await chromium.launch();
  let t;

  /* ---------- each view's nav, and the phone bar's grid ---------- */
  for (const who of Object.keys(WHO)) {
    t = await open(browser, { who });
    await go(t, 'overview');
    check(who + ': nav', await navIds(t.page), NAVS[who]);
    check(who + ': the page shows', (await mainState(t.page)).shown, true);
    check(who + ': no page errors', t.log.errors, []);
    await t.ctx.close();
    t = await open(browser, { who, viewport: { width: 390, height: 800 } });
    await go(t, 'overview');
    const bar = await t.page.$eval('.nav', n => ({ inline: n.style.gridTemplateColumns, cols: [].map.call(n.querySelectorAll('a'), a => { const r = a.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width)]; }) }));
    check(who + ': phone bar: no inline grid, ' + NAVS[who].length + ' tabs in one row, each >= 44px', [bar.inline, bar.cols.length, new Set(bar.cols.map(c => c[1])).size, bar.cols.every(c => c[2] >= 44)], ['', NAVS[who].length, 1, true]);
    const labels = await t.page.$$eval('.nav a', as => as.map(a => { const sp = a.querySelector(':scope > span'), r = a.getBoundingClientRect(); return { title: a.title, shown: sp.innerText.replace(/\s+/g, ' ').trim(), fits: sp.scrollWidth <= sp.clientWidth && a.scrollWidth <= a.clientWidth, h: Math.round(r.height) }; }));
    check(who + ': phone bar: no tab label is cut off (the whole name shows, scrollWidth <= clientWidth), each tab >= 44px tall', labels.filter(l => l.shown !== l.title || !l.fits || l.h < 44), []);
    await t.ctx.close();
  }

  /* ---------- nothing drawn before whoAmI resolves ---------- */
  let release; const hold = new Promise(r => { release = r; });
  t = await open(browser, { who: 'matt', hold });
  await t.page.goto(BASE + '/workspace/_fixture/index.html?page=tools', { waitUntil: 'domcontentloaded' });
  await t.page.waitForTimeout(500);
  check('before whoAmI: no tabs, main hidden, sync hidden', [(await navIds(t.page)).length, (await mainState(t.page)).shown, await t.page.$eval('#wsSyncBox', e => e.hidden)], [0, false, true]);
  check('before whoAmI: main is invisible (no flash), body not who-ready', [await t.page.$eval('main', m => getComputedStyle(m).visibility), await t.page.evaluate(() => document.body.classList.contains('who-ready'))], ['hidden', false]);
  // the CSS rule alone (the script's own hidden attribute taken away) still keeps it invisible
  check('before whoAmI: the CSS keeps main invisible without the hidden attribute', await t.page.evaluate(() => { const m = document.querySelector('main'); m.hidden = false; const v = getComputedStyle(m).visibility; m.hidden = true; return v; }), 'hidden');
  release();
  await t.page.waitForFunction(() => document.querySelectorAll('.nav a').length > 0);
  check('after whoAmI: the owner\'s tabs, main shown, sync shown', [(await navIds(t.page)).length, (await mainState(t.page)).shown, await t.page.$eval('#wsSyncBox', e => e.hidden)], [7, true, false]);
  check('after whoAmI: main visible, body who-ready', [await t.page.$eval('main', m => getComputedStyle(m).visibility), await t.page.evaluate(() => document.body.classList.contains('who-ready'))], ['visible', true]);
  await t.ctx.close();

  /* ---------- the page gate ---------- */
  const GATE = [
    ['jonathan', 'tools', false], ['sydney', 'tools', false], ['ayuen', 'tools', false], ['katie', 'tools', false],
    ['katie', 'resell', false], ['katie', 'newdev', false], ['katie', 'guide', false], ['shared', 'guide', false], ['shared', 'match', false], ['shared', 'cheat', false],
    ['nicole', 'cheat', false], ['karl', 'cheat', false], ['james', 'cheat', false],
    ['matt', 'tools', true], ['ayuen', 'cheat', true], ['ayuen', 'guide', true], ['katie', 'cheat', true], ['katie', 'job', true], ['shared', 'job', true],
    ['shared', 'overview', true], ['shared', 'calendar', true], ['nicole', 'match', true], ['jonathan', 'guide', true]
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

  /* ---------- the footer: Guide and Tasks only where they lead somewhere ---------- */
  const FOOT = { matt: 1, jonathan: 1, sydney: 1, ayuen: 1, karl: 1, james: 1, katie: 0, nicole: 0, shared: 0 };
  for (const who of Object.keys(WHO)) {
    t = await open(browser, { who });
    await go(t, 'overview');
    const f = await t.page.$$eval('.foot-links a[data-foot]', as => as.map(a => [a.dataset.foot, a.hidden, getComputedStyle(a).display === 'none']));
    check(who + ': footer ' + (FOOT[who] ? 'has' : 'has no') + ' Guide and Tasks links', f, [['guide', !FOOT[who], !FOOT[who]], ['tasks', !FOOT[who], !FOOT[who]]]);
    await t.ctx.close();
  }
  t = await open(browser, { who: null });
  await go(t, 'overview');
  check('no role: footer has no Guide or Tasks link', await t.page.$$eval('.foot-links a[data-foot]', as => as.map(a => a.hidden)), [true, true]);
  await t.ctx.close();

  /* ---------- the sync rows, Sync now, the sync button; Drive in the account menu ---------- */
  const syncState = page => page.evaluate(() => {
    const els = ['wsSyncMini', 'wsSyncBox', 'wsSync'].map(id => document.getElementById(id)).concat([].slice.call(document.querySelectorAll('.sync-row')));
    return { n: els.length, allHidden: els.every(e => e && e.hidden && getComputedStyle(e).display === 'none'), noneHidden: els.every(e => e && !e.hidden), present: !!document.getElementById('wsFootSync') && !!document.getElementById('wsFootAsana') && !!document.getElementById('wsDrive') };
  });
  for (const who of Object.keys(WHO)) {
    t = await open(browser, { who });
    await go(t, 'overview');
    const s = await syncState(t.page);
    check(who + ': sync elements ' + (who === 'matt' ? 'shown' : 'hidden, kept in the page'), [s.n, who === 'matt' ? s.noneHidden : s.allHidden, s.present], [6, true, true]);
    await t.page.click('#wsMe');
    const drive = await t.page.$eval('#wsMenuDrive', e => e.textContent).catch(() => null);
    check(who + ': Drive in the account menu ' + (who === 'matt' ? 'not' : ''), who === 'matt' ? drive : /Drive/.test(drive || ''), who === 'matt' ? null : true);
    await t.ctx.close();
  }

  /* ---------- the Errors count, kept per signed-in user ---------- */
  const st = { who: 'katie' };
  t = await open(browser, { state: st });
  await go(t, 'overview');
  await t.page.evaluate(() => window.shell.setErrors(5));
  check('Errors count: Katie sees 5', await t.page.$eval('.nav a[data-nav="match"]', a => a.getAttribute('data-count')), '5');
  st.who = 'ayuen'; await t.page.reload({ waitUntil: 'networkidle' });
  check('Errors count: Ayuen does not see Katie\'s', await t.page.$eval('.nav a[data-nav="match"]', a => a.getAttribute('data-count')), null);
  st.who = 'katie'; await t.page.reload({ waitUntil: 'networkidle' });
  check('Errors count: Katie sees hers again', await t.page.$eval('.nav a[data-nav="match"]', a => a.getAttribute('data-count')), '5');
  st.who = 'shared'; await t.page.reload({ waitUntil: 'networkidle' });
  await t.page.evaluate(() => window.shell.setErrors(3));
  check('Errors count: shared has no Errors tab and nothing throws', [await navIds(t.page), t.log.errors], [['overview', 'calendar'], []]);
  await t.ctx.close();

  /* ---------- Ctrl K ---------- */
  t = await open(browser, { who: 'katie' });
  await go(t, 'overview');
  let hrefs = await search(t, 'soldave');
  check('agent: a sold unit/listing is never found', hrefs, []);
  hrefs = await search(t, 'jersey');
  check('agent: another state\'s listing is never found', hrefs, []);
  hrefs = await search(t, 'palmunit');
  check('agent: another state\'s development unit is not offered', hrefs, []);
  hrefs = await search(t, 'palm');
  check('agent: an FL development is offered (its row, not its units)', hrefs.map(h => /dev=palm-tower/.test(h)), [true]);
  hrefs = await search(t, 'maple');
  check('agent: her own state\'s live listing is offered', hrefs.length, 1);
  hrefs = await search(t, 'elm');
  check('agent: a live pitch is offered', hrefs.length, 1);
  check('agent: no page errors', t.log.errors, []);
  await t.ctx.close();
  t = await open(browser, { who: 'matt' });
  await go(t, 'overview');
  check('owner: a sold listing and an NJ listing are found', [(await search(t, 'soldave')).length, (await search(t, 'jersey')).length, (await search(t, 'palmunit')).length], [1, 1, 1]);
  await t.ctx.close();
  t = await open(browser, { who: 'ayuen' });
  await go(t, 'overview');
  check('ops NYC: own state, sold included; no NJ', [(await search(t, 'soldave')).length, (await search(t, 'jersey')).length], [1, 0]);
  await t.ctx.close();

  await browser.close();
  if (failures.length) { console.log(failures.length + ' FAILED, ' + pass + ' passed\n\n' + failures.join('\n\n')); process.exit(1); }
  console.log(pass + ' passed');
})().catch(e => { console.error(e); process.exit(1); });
