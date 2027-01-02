/* ============================================================
   Browser test for the side panel that stays still from page to page (assets/js/panel-keep.js, taken over by
   workspace-shell.js). A fixture page with the real scripts; the database is answered by the test.

     - the next page has the whole panel (tabs, count, name, sync words, scroll) while the database is still being asked,
       with only the highlight moved and the links right from that page's own depth; nothing in it changes afterwards
     - it is only ever its own person's: signed out, someone else signed in, or View as changed → not drawn, and thrown away
     - a role that changed is put right once the database answers; markup from another version of the shell is not taken over
     - an open menu, search or sync box doesn't come along; a page left before the answer keeps what was there
     - TJ's page, the back button, a new tab, the phone, and a page without the script
     - every workspace page but the office TV loads it, and draws first thing in the body

     BASE=http://localhost:8091 node scripts/test-panel-keep.js
   ============================================================ */
'use strict';
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const BASE = process.env.BASE || 'http://localhost:8080';
let pass = 0; const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) pass++; else failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}

/* every page is wired (no browser) */
{
  const dir = path.join(__dirname, '../workspace'), pages = ['index.html'].concat(fs.readdirSync(dir).filter(d => fs.existsSync(path.join(dir, d, 'index.html'))).map(d => d + '/index.html'));
  pages.forEach(p => {
    const t = fs.readFileSync(path.join(dir, p), 'utf8'), tv = p === 'tv/index.html';
    const head = t.indexOf('assets/js/panel-keep.js"></script>'), css = t.indexOf('<link rel="stylesheet"'), body = t.search(/<body[^>]*>\s*<script>[^<]*GVC_PANEL\.draw\(\)<\/script>/);
    check(p + ': ' + (tv ? 'the office TV has no panel to keep' : 'loads panel-keep.js ahead of the styles and draws first thing in the body'), [head > 0, head > 0 && head < css, body > 0], tv ? [false, false, false] : [true, true, true]);
  });
}

const PEOPLE = {
  matt: { name: 'Matt Bloomfield', initials: 'MB', role: 'owner', market: null, markets: null },
  katie: { name: 'Katie Cook', initials: 'KC', role: 'team', market: 'NYC', markets: null },
  tj: { name: 'TJ Verdiglione', initials: 'TV', role: 'site', market: 'NJ', markets: ['NJ'] }
};
const FULL = ['overview', 'resell', 'newdev', 'calendar', 'cheat', 'match', 'tools'];
const session = who => JSON.stringify({ access_token: 'h.' + Buffer.from(JSON.stringify({ sub: who, email: who + '@example.com' })).toString('base64url') + '.s', refresh_token: 'r', expires_at: Date.now() + 3e6 });

function fixture(q, root) {
  const at = root + '../assets/', S = n => '<script src="' + at + 'js/' + n + '.js"></script>', keep = !q.has('nokeep');
  return '<!doctype html><html><head><meta charset="utf-8"><title>fixture</title>' + (keep ? S('panel-keep') : '') + '<link rel="stylesheet" href="' + at + 'css/workspace.css"></head>' +
    '<body data-nav="' + (q.get('nav') || '') + '" data-page="' + (q.get('page') || q.get('nav')) + '" data-root="' + root + '">' + (keep ? '<script>window.GVC_PANEL && GVC_PANEL.draw()</script>' : '') +
    '<main class="wrap"><p>Page</p></main>' + ['markets', 'words', 'supabase-config', 'property-library', 'roster', 'who-sees', 'drive-rules', 'drive-web', 'drive', 'workspace-data', 'workspace-shell'].map(S).join('') +
    '<script>window.shell = GVC_SHELL.mount({ noDrive: true });</script></body></html>';
}
/* st: { who, role?, hold? (the members read waits for it) } */
async function start(browser, st, viewport) {
  const ctx = await browser.newContext({ viewport: viewport || { width: 1400, height: 900 } });
  await ctx.route('**/workspace/_fx/**', r => r.fulfill({ contentType: 'text/html', body: fixture(new URL(r.request().url()).searchParams, '../') }));
  await ctx.route('**/workspace/_top.html*', r => r.fulfill({ contentType: 'text/html', body: fixture(new URL(r.request().url()).searchParams, './') }));
  await ctx.route('**/auth/v1/user', r => r.fulfill({ json: { id: 'u-' + st.who, email: st.who + '@example.com' } }));
  await ctx.route('**localhost:47610/**', r => r.abort());
  await ctx.route('**/rest/v1/**', async r => {
    const t = new URL(r.request().url()).pathname.split('/').pop().replace(/_seen$/, '');
    if (t === 'members' && st.hold) await st.hold;
    r.fulfill({ json: t === 'members' ? [Object.assign({}, PEOPLE[st.who], st.role ? { role: st.role } : {})] : t === 'sync_runs' ? [{ kind: 'de', started_at: new Date().toISOString(), ok: true, errors: null }] : [] }).catch(() => {});
  });
  const page = await ctx.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(BASE + '/workspace/_fx/?nav=none');   // somewhere to put the sign-in
  await page.evaluate(s => localStorage.setItem('gvc.props.session', s), session(st.who));
  return { ctx, page, st, errors };
}
const go = (page, nav, o) => page.goto(BASE + '/workspace/' + (o && o.top ? '_top.html' : '_fx/') + '?nav=' + nav + (o && o.q || ''), { waitUntil: o && o.held ? 'load' : 'networkidle' });
const panel = page => page.evaluate(() => {
  const t = document.querySelector('.top'), nav = [...document.querySelectorAll('.nav a:not(.ph-only)')], me = document.getElementById('wsMe');
  return { panels: document.querySelectorAll('.top').length, tabs: nav.map(a => a.dataset.nav), cur: nav.filter(a => a.hasAttribute('aria-current')).map(a => a.dataset.nav), name: me && me.getAttribute('data-name'),
    count: (nav.filter(a => a.dataset.nav === 'match')[0] || { dataset: {} }).dataset.count || null, sync: (document.getElementById('wsFootSync') || {}).textContent, foot: (f => f && getComputedStyle(f).visibility)(document.querySelector('.foot')), ready: document.body.classList.contains('who-ready'), pad: getComputedStyle(document.body).paddingLeft };
});
const kept = page => page.evaluate(() => sessionStorage.getItem('gvc.ws.panel') !== null);
const holder = () => { let free; const p = new Promise(r => { free = r; }); return [p, free]; };

(async () => {
  const browser = await chromium.launch();
  let t, p, free;

  /* ---------- the panel is there at once, whole, and nothing in it moves ---------- */
  t = await start(browser, { who: 'matt' }); p = t.page;
  await go(p, 'overview');
  await p.evaluate(() => { shell.setErrors(12); document.querySelector('.top').style.height = '300px'; document.querySelector('.top').style.bottom = 'auto'; document.querySelector('.top').scrollTop = 40; });
  const before = await panel(p);
  check('first page of a tab: drawn by the shell, as ever', [before.tabs, before.cur, before.name, before.count], [FULL, ['overview'], 'Matt Bloomfield', '12']);
  [t.st.hold, free] = holder();
  await p.addInitScript(() => {   // what the panel's own words and attributes do once the page is up
    window.__changes = [];
    document.addEventListener('DOMContentLoaded', () => { const top = document.querySelector('.top'); window.__top = top; window.__firstTab = document.querySelector('.nav a');
      window.__was = top && top.innerText + [...top.querySelectorAll('.nav a:not(.ph-only)')].map(a => a.outerHTML).join(); });
  });
  await go(p, 'calendar', { held: true });
  let now = await panel(p);
  check('next page, before the database answers: the whole panel, one of it, the highlight moved, the page still waiting, its footer not shown at the top',
    [now.panels, now.tabs, now.cur, now.name, now.count, now.sync, now.ready, now.pad, now.foot], [1, FULL, ['calendar'], 'Matt Bloomfield', '12', before.sync, false, before.pad, 'hidden']);
  free(); await p.waitForSelector('body.who-ready'); await p.waitForLoadState('networkidle');
  now = await p.evaluate(() => { const top = document.querySelector('.top'); return [top === window.__top, document.querySelector('.nav a') === window.__firstTab, top.innerText + [...top.querySelectorAll('.nav a:not(.ph-only)')].map(a => a.outerHTML).join() === window.__was, getComputedStyle(document.querySelector('main')).visibility]; });
  check('once it answers: the same panel, the same tabs, the same words, and the page shows', now, [true, true, true, 'visible']);
  check('the panel still works: its search opens', await p.click('#wsSearchBtn').then(() => p.$$eval('#wsSearchPop', e => e.length)), 1);

  /* links from another depth; an open search doesn't come along */
  t.st.hold = null;
  await go(p, 'overview', { top: true });
  const hrefs = () => p.$$eval('.brand,.nav a:not(.ph-only)', as => as.map(a => new URL(a.href).pathname));
  const WANT = ['/workspace/', '/workspace/', '/workspace/jobs/', '/workspace/new-dev/', '/workspace/calendar/', '/workspace/cheat-sheet/', '/workspace/match/', '/workspace/tools/'];
  check('from a page a level up: every link goes where it should, and the open search stayed behind', [await hrefs(), await p.$$eval('#wsSearchPop', e => e.length)], [WANT, 0]);
  await p.click('#wsMe'); await go(p, 'resell');
  check('and back down again; the open account menu stayed behind', [await hrefs(), await p.$$eval('#wsMenu', e => e.length), await p.getAttribute('#wsMe', 'aria-expanded')], [WANT, 0, 'false']);

  /* the panel's own scroll */
  await p.setViewportSize({ width: 1400, height: 360 }); await p.evaluate(() => { document.querySelector('.top').scrollTop = 60; });
  const sc = await p.evaluate(() => document.querySelector('.top').scrollTop);
  await go(p, 'newdev'); check('a scrolled panel stays where it was', [sc > 0, await p.evaluate(() => document.querySelector('.top').scrollTop)], [true, sc]);
  await p.setViewportSize({ width: 1400, height: 900 });

  /* left before the answer, then on again; the back button */
  [t.st.hold, free] = holder();
  await go(p, 'calendar', { held: true }); await go(p, 'cheat', { held: true });
  now = await panel(p); check('two quick clicks: the panel is still there', [now.tabs, now.cur], [FULL, ['cheat']]);
  free(); t.st.hold = null; await p.waitForSelector('body.who-ready');
  await p.goBack({ waitUntil: 'networkidle' }); await p.waitForSelector('body.who-ready'); now = await panel(p);
  check('the back button: one panel, that page\'s tab', [now.panels, now.cur], [1, ['calendar']]);

  /* a page that marks no tab, a page without the script, a new tab */
  await go(p, '', { q: '&page=guide' }); now = await panel(p); check('a page with no tab of its own: none is marked', [now.tabs, now.cur], [FULL, []]);
  await go(p, 'resell', { q: '&nokeep=1' }); now = await panel(p); check('a page where the script didn\'t arrive draws its panel itself', [now.panels, now.tabs, now.cur], [1, FULL, ['resell']]);
  const tab = await t.ctx.newPage(); await go(tab, 'calendar'); now = await panel(tab); check('a new tab draws its own', [now.panels, now.tabs, now.cur], [1, FULL, ['calendar']]);
  await tab.close();

  /* markup from an older version of the shell */
  await go(p, 'resell');
  await go(p, 'none', { held: true });
  await p.addInitScript(() => { const k = 'gvc.ws.panel', v = sessionStorage.getItem(k); if (v && window.name === 'old') { const o = JSON.parse(v); o.tpl = 'older'; o.html = o.html.replace('Search any address', 'Old words'); sessionStorage.setItem(k, JSON.stringify(o)); window.name = ''; } });
  await p.evaluate(() => { window.name = 'old'; }); await go(p, 'calendar'); now = await panel(p);
  check('a panel kept from another version of the shell is replaced', [now.panels, now.tabs, (await p.textContent('.search-l'))], [1, FULL, 'Search any address']);

  /* ---------- whose panel ---------- */
  // View as: the change itself, then page to page as that person, then back
  await p.evaluate(() => sessionStorage.setItem('gvc.viewas', GVC_SEES.PREVIEWS.filter(x => x.who.role === 'team' && x.who.market === 'NYC')[0].key));
  [t.st.hold, free] = holder();
  await go(p, 'overview', { held: true }); now = await panel(p);
  check('View as switched on: the owner\'s panel is not shown while we check', [now.tabs, now.name, await kept(p)], [[], null, false]);
  free(); t.st.hold = null; await p.waitForSelector('body.who-ready'); const seen = await panel(p);
  [t.st.hold, free] = holder(); await go(p, 'calendar', { held: true }); now = await panel(p);
  check('View as, page to page: still that person\'s panel, never the owner\'s tabs', [now.tabs, now.name === seen.name, now.tabs.includes('tools')], [seen.tabs, true, false]);
  await p.evaluate(() => sessionStorage.removeItem('gvc.viewas')); await go(p, 'overview', { held: true }); now = await panel(p);
  check('back to the owner\'s view: the previewed panel is not shown', [now.tabs, now.name], [[], null]);
  free(); t.st.hold = null; await p.waitForSelector('body.who-ready'); check('then the owner\'s own', (await panel(p)).tabs, FULL);

  // somebody else signs in (in this tab or another): nothing of the owner's shows, before or after
  await p.evaluate(s => localStorage.setItem('gvc.props.session', s), session('katie')); t.st.who = 'katie';
  [t.st.hold, free] = holder(); await go(p, 'overview', { held: true }); now = await panel(p);
  check('another person signed in: nothing of the last one\'s panel', [now.tabs, now.name, now.count, await kept(p)], [[], null, null, false]);
  free(); t.st.hold = null; await p.waitForSelector('body.who-ready'); now = await panel(p); check('then their own', [now.tabs, now.name], [['overview', 'calendar', 'cheat'], 'Katie Cook']);

  // her role changes while the panel is kept: right once the database answers
  await go(p, 'calendar'); t.st.role = 'admin'; await go(p, 'cheat'); now = await panel(p); check('a role that changed is put right by the database\'s answer', [now.tabs, now.cur], [FULL.slice(0, 6), ['cheat']]);
  t.st.role = null;

  // the check itself fails (offline, or a sign-in that ran out): no name or tabs left from the kept panel
  await t.ctx.route('**/auth/v1/user', r => r.abort()); await go(p, 'calendar'); now = await panel(p);
  check('the check fails: the kept name, role and tabs go', [now.tabs, now.name, await p.getAttribute('#wsMe', 'data-role'), await p.getAttribute('#wsMe', 'aria-label')], [[], 'Couldn\'t check', null, null]);
  await t.ctx.unroute('**/auth/v1/user'); await t.ctx.route('**/auth/v1/user', r => r.fulfill({ json: { id: 'u-' + t.st.who, email: t.st.who + '@example.com' } })); await go(p, 'calendar');

  // signed out through the menu
  p.on('dialog', d => d.accept()); await p.click('#wsMe'); await Promise.all([p.waitForNavigation(), p.click('#wsMenu button:last-child')]); await p.waitForLoadState('networkidle'); now = await panel(p);
  check('signed out: no tabs, no name, nothing kept', [now.tabs, now.name, await kept(p)], [[], 'Sign in', false]);
  await go(p, 'calendar'); check('and none on the next page', [(await panel(p)).tabs, await kept(p)], [[], false]);
  // signed out in another tab while this one sits open
  await p.evaluate(s => localStorage.setItem('gvc.props.session', s), session('katie')); await go(p, 'overview'); await p.evaluate(() => localStorage.removeItem('gvc.props.session')); await go(p, 'calendar'); now = await panel(p);
  check('signed out in another tab: nothing is drawn', [now.tabs, now.name, await kept(p)], [[], 'Sign in', false]);
  check('no errors on any page', t.errors, []); await t.ctx.close();

  /* ---------- the phone, and TJ's page ---------- */
  t = await start(browser, { who: 'matt' }, { width: 390, height: 844 }); p = t.page; await go(p, 'overview');
  const boxes = () => p.evaluate(() => ['.top', '.nav', '.me', '#wsSyncMini'].map(s => { const r = document.querySelector(s).getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(Math.round); }));
  const was = await boxes(); await p.click('#wsSyncMini'); [t.st.hold, free] = holder(); await go(p, 'calendar', { held: true });
  check('phone: the bars are in the same place before the answer, the sync box closed', [await boxes(), await p.$eval('.top', e => e.classList.contains('sync-open'))], [was, false]);
  free(); await t.ctx.close();

  t = await start(browser, { who: 'tj' }); p = t.page; await go(p, 'site'); const bar = await p.$eval('.top', e => e.getBoundingClientRect().height);
  [t.st.hold, free] = holder(); await go(p, 'site', { held: true });
  now = await p.evaluate(() => [document.body.classList.contains('ws-site'), document.querySelectorAll('.nav a:not(.ph-only)').length, document.querySelector('.top').getBoundingClientRect().height]);
  check('TJ\'s page opens with his own bar, no tabs', now, [true, 0, bar]); free(); await t.ctx.close();

  /* the real job page marks New Dev for a development and Resell for a listing before anything loads */
  t = await start(browser, { who: 'matt' }); p = t.page; await go(p, 'overview'); [t.st.hold, free] = holder();
  for (const [q, want] of [['?dev=x', 'newdev'], ['?listing=x', 'resell'], ['?pitch=x', 'resell']]) { await p.goto(BASE + '/workspace/job/' + q, { waitUntil: 'domcontentloaded' }); check('a job\'s page ' + q, (await panel(p)).cur, [want]); }
  free(); await t.ctx.close();

  await browser.close();
  if (failures.length) { console.log('FAILED ' + failures.length + ' (passed ' + pass + ')\n  - ' + failures.join('\n  - ')); process.exit(1); }
  console.log('All ' + pass + ' checks passed');
})().catch(e => { console.error(e); process.exit(1); });
