/* ============================================================
   Browser tests for assets/js/tool-gate.js: every tool is Matt's alone.
   A minimal fixture page (served by request interception; every tool page now
   carries the gate, except the printed Cheat Sheet) loads supabase-config.js then tool-gate.js
   from the site; Supabase is stubbed with made-up users.

     BASE=http://localhost:8091 node scripts/test-tool-gate.js
   ============================================================ */
'use strict';

const { chromium } = require('playwright');
const BASE = process.env.BASE || 'http://localhost:8080';
const SB = 'hoszxrrlfhzbbrzenqvp.supabase.co';
const FIXTURE = BASE + '/tools/__gate-fixture/';

let pass = 0;
const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}

const PAGE = '<!DOCTYPE html><html><head><meta charset="utf-8"><title>t</title>' +
  '<script src="../../assets/js/supabase-config.js"></script>' +
  '<script src="../../assets/js/tool-gate.js"></script></head>' +
  '<body><h1 id="tool">The tool</h1></body></html>';
/* the same page, plus a script that keeps running after the gate decides
   (chrome.js's mast, dialogs and toasts do this) */
const LATE_PAGE = PAGE.replace('</body>', '<script>setTimeout(function () {' +
  'var m = document.createElement("div"); m.id = "late"; m.textContent = "LATE MAST";' +
  'document.body.prepend(m); var t = document.createElement("div"); t.id = "late2"; t.textContent = "LATE TOAST";' +
  'document.body.appendChild(t); }, 700);</script></body>');

/* opts: session (object|null), webdriver (bool: leave it true), helperBuild,
   members (rows by uid), refresh ('ok'|'fail'), page (html), url, hold (Promise: the
   members request waits for it), members5xx, offline (members request fails), hang (members
   request never answers), slowRefresh (ms), onPage(page, calls) (runs once the page is open),
   keepOpen (return the live page instead of closing) */
async function run(browser, opts) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  const calls = [];
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.route(FIXTURE, r => r.fulfill({ status: 200, contentType: 'text/html', body: opts.page || PAGE }));
  await page.route('**/' + SB + '/**', async r => {
    const req = r.request(), url = req.url();
    calls.push(url);
    const json = (status, body) => r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (url.includes('/auth/v1/token')) {
      if (opts.slowRefresh) await new Promise(res => setTimeout(res, opts.slowRefresh).unref());   // unref: an answer nobody waits for never holds the test open
      if (opts.refresh === 'fail') return json(400, { error: 'invalid_grant' });
      if (opts.refresh === '5xx') return json(503, { error: 'down' });
      return json(200, { access_token: 'NEW-AT', refresh_token: 'NEW-RT', expires_in: 3600 });
    }
    if (url.includes('/auth/v1/user')) {
      const at = (req.headers().authorization || '').replace('Bearer ', '');
      return json(200, { id: at === 'NEW-AT' ? 'u-matt' : (opts.uid || 'u-matt') });
    }
    if (url.includes('/rest/v1/members')) {
      if (opts.hold) await opts.hold;
      if (opts.hang) return;
      if (opts.offline) return r.abort('internetdisconnected');
      if (opts.members5xx) return json(503, { message: 'down' });
      if (opts.membersStatus) return json(opts.membersStatus, { message: 'x' });
      /* the database's read policy answers every member with every row; the
         gate must filter by its own uid, so this stub honours the filter
         only if it is there, and otherwise leaks Matt's owner row */
      const all = opts.members || [];
      const m = /user_id=eq\.([^&]+)/.exec(url);
      // a row marked hidden is one the database does not show the caller (a site lead's own row, 0041: is_member() is false for him)
      const rows = (m ? all.filter(x => x.user_id === decodeURIComponent(m[1]) && (url.includes('active=eq.true') ? x.active : true)) : all).filter(x => !x.hidden);
      return json(200, rows.map(x => ({ role: x.role })));
    }
    return json(404, {});
  });
  if (!opts.webdriver) await page.addInitScript(() => Object.defineProperty(navigator, 'webdriver', { get: () => false }));
  if (opts.init) await page.addInitScript(opts.init);
  if (opts.helperBuild) await page.addInitScript(() => { window.__helperBuild = true; });
  if (opts.session) await page.addInitScript(s => { if (!localStorage.getItem('gvc.props.session')) localStorage.setItem('gvc.props.session', JSON.stringify(s)); }, opts.session);
  await page.goto(opts.url || FIXTURE, { waitUntil: 'commit' });
  if (opts.onPage) await opts.onPage(page, calls);
  // the page is read only once its <body> exists: goto returns at 'commit', and before the gate's script has run
  // "no gate yet" looked the same as "gate decided" (document.body was still null on a busy machine)
  await page.waitForFunction(() => document.body && (!window.GVC_TOOL_GATE || window.GVC_TOOL_GATE.state() !== 'checking'), null, { timeout: opts.waitMs || 5000 }).catch(() => {});
  await page.waitForTimeout(opts.settleMs || 100);
  const out = await page.evaluate(() => ({
    state: window.GVC_TOOL_GATE ? window.GVC_TOOL_GATE.state() : null,
    visibility: getComputedStyle(document.documentElement).visibility,
    text: document.body.innerText.trim(),
    tool: !!(document.getElementById('tool') && document.getElementById('tool').checkVisibility()),
    href: (document.querySelector('#gvc-gate a') || {}).href || null,
    reload: !!document.querySelector('#gvc-gate button'),
    late: ['late', 'late2'].map(id => { const e = document.getElementById(id); return e ? getComputedStyle(e).display : 'none'; }),
    stored: JSON.parse(localStorage.getItem('gvc.props.session') || 'null')
  }));
  await ctx.close();
  return Object.assign(out, { calls, errors });
}

const FRESH = { access_token: 'AT', refresh_token: 'RT', expires_at: Date.now() + 3600 * 1000 };
const STALE = { access_token: 'OLD-AT', refresh_token: 'OLD-RT', expires_at: Date.now() - 1000 };
const MEMBERS = [
  { user_id: 'u-matt', role: 'owner', active: true },
  { user_id: 'u-admin', role: 'admin', active: true },
  { user_id: 'u-old', role: 'owner', active: false },
  { user_id: 'u-site', role: 'site', active: true, hidden: true },
  { user_id: 'u-site2', role: 'site', active: true }
];
const REFUSAL = "This tool is Matt's.\n\nGo to the workspace";
/* a network problem is not "not Matt": trouble reads as "couldn't check", with Reload */
const TROUBLE = "Couldn't check your sign-in.\n\nReload";

/* Parts: scripts/run-tests.js runs this file as SHARDS copies at once (SHARD=1/4 ... 4/4), each running the sections
   PART_OF gives it; with no SHARD every section runs, in order. A new section takes the next number and a shard.
   Three sections wait out a real time limit (8 s, 15 s, 8 s), so each has a shard to itself. PART_TIMES=1 prints seconds. */
const SHARDS = 4;
/* who is let in, troubles, no answer, the lock held, library refresh, 5xx and late scripts, the races, the real page */
const PART_OF = [4, 4, 1, 2, 3, 4, 1, 3];
const SHARD = /^(\d+)\/(\d+)$/.exec(process.env.SHARD || '');
let partAt = 0, partNow = -1;
function part(n) {
  if (process.env.PART_TIMES && partNow >= 0) console.log('  part ' + partNow + ': ' + ((Date.now() - partAt) / 1000).toFixed(1) + 's');
  partAt = Date.now(); partNow = n;
  if (PART_OF[n] === undefined) throw new Error('section ' + n + ' has no shard in PART_OF');
  return !SHARD || PART_OF[n] === +SHARD[1];
}

(async () => {
  const browser = await chromium.launch();
  try {
    let r;
    if (part(0)) {
    r = await run(browser, {});
    check('nobody signed in: refusal', [r.visibility, r.text, r.tool], ['visible', REFUSAL, false]);
    check('nobody signed in: no network', r.calls.length, 0);
    check('refusal link goes to the workspace', r.href, BASE + '/workspace/');

    r = await run(browser, { session: FRESH, members: MEMBERS, uid: 'u-matt' });
    check('owner: page shown', [r.visibility, r.tool, r.text], ['visible', true, 'The tool']);
    check('owner: no console errors', r.errors, []);
    const mem = r.calls.find(u => u.includes('/rest/v1/members')) || '';
    check('members query filters by the caller uid', /user_id=eq\.u-matt/.test(mem) && /active=eq\.true/.test(mem), true);
    check('owner: no refresh when the token is fresh', r.calls.some(u => u.includes('/auth/v1/token')), false);

    r = await run(browser, { session: FRESH, members: MEMBERS, uid: 'u-admin' });
    check('active admin: refusal', [r.visibility, r.text, r.tool], ['visible', REFUSAL, false]);

    // a site lead (0041): his own row is not readable, so the read is empty and the gate refuses; and if his row were read, role site is still not the owner
    for (const u of ['u-site', 'u-site2']) {
      r = await run(browser, { session: FRESH, members: MEMBERS, uid: u });
      check('site lead ' + u + ': every tool is refused', [r.state, r.visibility, r.text, r.tool], ['refused', 'visible', REFUSAL, false]);
    }

    r = await run(browser, { session: FRESH, members: MEMBERS, uid: 'u-tv' });
    check('non-member (TV login): refusal', [r.text, r.tool], [REFUSAL, false]);
    /* a non-owner is never let in by the owner row of someone else */
    const q = r.calls.find(u => u.includes('/rest/v1/members')) || '';
    check('different user\'s owner row not trusted (query names u-tv)', /user_id=eq\.u-tv/.test(q), true);

    r = await run(browser, { session: FRESH, members: MEMBERS, uid: 'u-old' });
    check('inactive owner row: refusal', [r.text, r.tool], [REFUSAL, false]);

    r = await run(browser, { session: STALE, members: MEMBERS, refresh: 'ok' });
    check('expired: exactly one refresh call', r.calls.filter(u => u.includes('/auth/v1/token')).length, 1);
    check('expired: owner shown after refresh', [r.visibility, r.tool], ['visible', true]);
    check('expired: new session shape', r.stored && Object.keys(r.stored).sort(), ['access_token', 'expires_at', 'refresh_token']);
    check('expired: new tokens written back', r.stored && [r.stored.access_token, r.stored.refresh_token], ['NEW-AT', 'NEW-RT']);
    const left = r.stored ? r.stored.expires_at - Date.now() : 0;
    check('expired: expires_at is (3600-60)s ahead', left > 3530 * 1000 && left <= 3540 * 1000, true);

    r = await run(browser, { session: STALE, members: MEMBERS, refresh: 'fail' });
    check('refresh fails: refusal', [r.text, r.tool], [REFUSAL, false]);
    check('refresh fails: stored session unchanged', r.stored, STALE);
    check('refresh fails: nothing else asked', r.calls.length, 1);

    }
    if (part(1)) {
    r = await run(browser, { session: FRESH, members: MEMBERS, uid: 'u-matt', members5xx: true });
    check('5xx: could not check, Reload button', [r.state, r.text, r.reload, r.tool, r.visibility], ['error', TROUBLE, true, false, 'visible']);
    r = await run(browser, { session: FRESH, members: MEMBERS, uid: 'u-matt', offline: true });
    check('offline: could not check, Reload button', [r.state, r.text, r.reload, r.visibility], ['error', TROUBLE, true, 'visible']);
    for (const code of [408, 425, 429]) {
      r = await run(browser, { session: FRESH, members: MEMBERS, uid: 'u-matt', membersStatus: code });
      check(code + ': trouble ("could not check"), not a refusal', [r.state, r.text], ['error', TROUBLE]);
    }
    r = await run(browser, { session: FRESH, members: MEMBERS, uid: 'u-matt', membersStatus: 403 });
    check('403 stays a refusal', r.state, 'refused');
    }
    if (part(2)) {
    r = await run(browser, { session: FRESH, members: MEMBERS, uid: 'u-matt', hang: true, waitMs: 12000 });
    check('no answer for 8 s: could not check, page not hidden forever', [r.state, r.text, r.reload, r.visibility], ['error', TROUBLE, true, 'visible']);
    }
    if (part(3)) {
    /* another tab holds the refresh lock for ever: the whole check gives up after ~15 s */
    r = await run(browser, { session: STALE, members: MEMBERS, waitMs: 20000,
      init: () => { navigator.locks.request('gvc-session-refresh', () => new Promise(() => {})); } });
    check('lock held for ever: could not check, page not hidden', [r.state, r.text, r.visibility], ['error', TROUBLE, 'visible']);
    /* no Web Locks: a synchronous throw (no refresh token) is "nobody signed in", a refusal, not "couldn't check" */
    r = await run(browser, { session: { access_token: 'OLD-AT', expires_at: Date.now() - 1000 }, members: MEMBERS,
      init: () => { Object.defineProperty(navigator, 'locks', { value: undefined }); } });
    check('no navigator.locks, nothing to refresh with: refusal', [r.state, r.text], ['refused', REFUSAL]);
    }
    if (part(4)) {
    /* the property library's own refresh gives up after ~8 s rather than holding the lock for ever */
    r = await run(browser, { webdriver: true, session: STALE, slowRefresh: 60000, page: PAGE.replace('<script src="../../assets/js/tool-gate.js">', '<script src="../../assets/js/property-library.js"></script><script src="../../assets/js/tool-gate.js">'),
      waitMs: 500,
      onPage: async (page, calls) => {
        await page.waitForFunction(() => window.GVC_PROPS, null, { timeout: 5000 });
        const t0 = Date.now();
        const res = await page.evaluate(() => window.GVC_PROPS.accessToken().then(() => 'ok', e => 'ERR'));
        check('library refresh that never answers is cut off at ~8 s', [res, Date.now() - t0 < 12000, Date.now() - t0 >= 7000], ['ERR', true, true]);
      } });
    }
    if (part(5)) {
    r = await run(browser, { session: STALE, members: MEMBERS, refresh: '5xx' });
    check('refresh hits a 5xx: could not check', [r.state, r.text], ['error', TROUBLE]);
    check('refresh 4xx stays a real refusal', (await run(browser, { session: STALE, members: MEMBERS, refresh: 'fail' })).state, 'refused');
    check('admin stays a real refusal', (await run(browser, { session: FRESH, members: MEMBERS, uid: 'u-admin' })).state, 'refused');

    /* the refusal stays clean while the tool's own scripts keep appending to <body> */
    r = await run(browser, { session: FRESH, members: MEMBERS, uid: 'u-admin', page: LATE_PAGE, settleMs: 1200 });
    check('late appends after a refusal stay hidden', [r.text, r.late], [REFUSAL, ['none', 'none']]);
    r = await run(browser, { session: FRESH, members: MEMBERS, uid: 'u-matt', page: LATE_PAGE, settleMs: 1200 });
    check('late appends are fine for the owner', r.late, ['block', 'block']);

    }
    if (part(6)) {
    /* the gate and property-library.js refreshing at the same moment: one request, one session */
    const RACE_PAGE = PAGE.replace('<script src="../../assets/js/tool-gate.js">', '<script src="../../assets/js/property-library.js"></script><script src="../../assets/js/tool-gate.js">');
    let propTok = null;
    r = await run(browser, {
      session: STALE, members: MEMBERS, page: RACE_PAGE, slowRefresh: 600,
      onPage: async page => {
        await page.waitForFunction(() => window.GVC_PROPS, null, { timeout: 5000 });
        propTok = await page.evaluate(() => window.GVC_PROPS.accessToken().then(t => t, e => 'ERR ' + e.message));
      }
    });
    check('race: ONE refresh request', r.calls.filter(u => u.includes('/auth/v1/token')).length, 1);
    check('race: property library ends on the same new session', [propTok, r.stored && r.stored.access_token, r.stored && r.stored.refresh_token], ['NEW-AT', 'NEW-AT', 'NEW-RT']);
    check('race: gate opened for the owner', r.state, 'open');
    /* another tab holds the lock and stores a newer session meanwhile: used as is, no refresh at all */
    r = await run(browser, {
      session: STALE, members: MEMBERS, page: RACE_PAGE,
      init: () => {
        navigator.locks.request('gvc-session-refresh', () => new Promise(res => setTimeout(() => {
          localStorage.setItem('gvc.props.session', JSON.stringify({ access_token: 'NEW-AT', refresh_token: 'NEW-RT', expires_at: Date.now() + 3e6 }));
          res();
        }, 500)));
      }
    });
    check('newer session from another tab: used, zero refresh requests', [r.state, r.calls.filter(u => u.includes('/auth/v1/token')).length], ['open', 0]);

    }
    if (part(7)) {
    /* the real page: nothing of the tool shows before the gate decides */
    for (const who of ['u-admin', 'u-matt']) {
      let release; const hold = new Promise(res => { release = res; });
      let early = null;
      r = await run(browser, {
        session: FRESH, members: MEMBERS, uid: who, hold, url: BASE + '/tools/showsheet/',
        onPage: async page => {
          await page.waitForLoadState('domcontentloaded');
          await page.waitForTimeout(300);
          early = await page.evaluate(() => ({
            html: getComputedStyle(document.documentElement).visibility,
            state: window.GVC_TOOL_GATE.state()
          }));
          release();
        },
        waitMs: 8000, settleMs: 500
      });
      check('real showsheet (' + who + '): hidden while the gate is asking', early, { html: 'hidden', state: 'checking' });
      if (who === 'u-admin') check('real showsheet: admin gets the refusal', [r.state, r.text], ['refused', REFUSAL]);
      else check('real showsheet: owner gets the tool', [r.state, r.visibility, /Showsheet/i.test(r.text) || r.text.length > 50], ['open', 'visible', true]);
    }

    /* the way back at the top and the foot (chrome.js): All tools for the one person who can open it, the workspace for everyone else */
    const wayBack = async (url, uid, session) => {
      let got = null;
      await run(browser, { session, members: MEMBERS, uid, url: BASE + url, onPage: async page => {
        await page.waitForFunction(() => document.querySelector('.site-foot') && (!window.GVC_TOOL_GATE || GVC_TOOL_GATE.state() !== 'checking'), null, { timeout: 8000 });
        await page.waitForTimeout(900);
        got = await page.$$eval('.mast-lockup, .site-foot .right a', e => e.map(a => [a.textContent.trim(), new URL(a.href).pathname]));
      } });
      return got;
    };
    const HOME = ['Workspace', '/workspace/'], TOOLS = ['All tools', '/workspace/tools/'];
    check('way back, a tool, the owner', await wayBack('/tools/calculator/', 'u-matt', FRESH), [TOOLS, TOOLS]);
    for (const url of ['/listing-rules/', '/404.html']) {
      check('way back, ' + url + ', the owner', await wayBack(url, 'u-matt', FRESH), [TOOLS, TOOLS]);
      check('way back, ' + url + ', an admin', await wayBack(url, 'u-admin', FRESH), [HOME, HOME]);
      check('way back, ' + url + ', nobody signed in', await wayBack(url, 'u-matt', null), [HOME, HOME]);
    }

    r = await run(browser, { webdriver: true, session: FRESH, members: MEMBERS, uid: 'u-admin' });
    check('webdriver: page shown', [r.visibility, r.tool], ['visible', true]);
    check('webdriver: zero Supabase calls', r.calls.length, 0);

    r = await run(browser, { helperBuild: true, session: null });
    check('__helperBuild: page shown', [r.visibility, r.tool], ['visible', true]);
    check('__helperBuild: zero Supabase calls', r.calls.length, 0);
    }
    if (process.env.PART_TIMES) part(0);   // prints the last one
  } finally { await browser.close(); }

  if (failures.length) { console.log(failures.join('\n')); console.log(`\n${pass} passed, ${failures.length} FAILED`); process.exit(1); }
  console.log(`${pass} passed`);
})().catch(e => { console.error(e); process.exit(1); });
