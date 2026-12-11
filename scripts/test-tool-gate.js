/* ============================================================
   Browser tests for assets/js/tool-gate.js: every tool is Matt's alone.
   A minimal fixture page (served by request interception, so no tool page
   has to carry the gate yet) loads supabase-config.js then tool-gate.js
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

/* opts: session (object|null), webdriver (bool: leave it true), helperBuild,
   members (rows by uid), refresh ('ok'|'fail') */
async function run(browser, opts) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  const calls = [];
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.route(FIXTURE, r => r.fulfill({ status: 200, contentType: 'text/html', body: PAGE }));
  await page.route('**/' + SB + '/**', async r => {
    const req = r.request(), url = req.url();
    calls.push(url);
    const json = (status, body) => r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (url.includes('/auth/v1/token')) {
      if (opts.refresh === 'fail') return json(400, { error: 'invalid_grant' });
      return json(200, { access_token: 'NEW-AT', refresh_token: 'NEW-RT', expires_in: 3600 });
    }
    if (url.includes('/auth/v1/user')) {
      const at = (req.headers().authorization || '').replace('Bearer ', '');
      return json(200, { id: at === 'NEW-AT' ? 'u-matt' : (opts.uid || 'u-matt') });
    }
    if (url.includes('/rest/v1/members')) {
      /* the database's read policy answers every member with every row; the
         gate must filter by its own uid, so this stub honours the filter
         only if it is there, and otherwise leaks Matt's owner row */
      const all = opts.members || [];
      const m = /user_id=eq\.([^&]+)/.exec(url);
      const rows = m ? all.filter(x => x.user_id === decodeURIComponent(m[1]) && (url.includes('active=eq.true') ? x.active : true)) : all;
      return json(200, rows.map(x => ({ role: x.role })));
    }
    return json(404, {});
  });
  if (!opts.webdriver) await page.addInitScript(() => Object.defineProperty(navigator, 'webdriver', { get: () => false }));
  if (opts.helperBuild) await page.addInitScript(() => { window.__helperBuild = true; });
  if (opts.session) await page.addInitScript(s => { if (!localStorage.getItem('gvc.props.session')) localStorage.setItem('gvc.props.session', JSON.stringify(s)); }, opts.session);
  await page.goto(FIXTURE);
  await page.waitForFunction(() => !window.GVC_TOOL_GATE || window.GVC_TOOL_GATE.state() !== 'checking', null, { timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(100);
  const out = await page.evaluate(() => ({
    visibility: getComputedStyle(document.documentElement).visibility,
    text: document.body.innerText.trim(),
    tool: !!document.getElementById('tool'),
    href: (document.querySelector('body a') || {}).href || null,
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
  { user_id: 'u-old', role: 'owner', active: false }
];
const REFUSAL = "This tool is Matt's.\n\nGo to the workspace";

(async () => {
  const browser = await chromium.launch();
  try {
    let r = await run(browser, {});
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

    r = await run(browser, { session: FRESH, members: MEMBERS, uid: 'u-tv' });
    check('non-member (TV login): refusal', [r.text, r.tool], [REFUSAL, false]);

    r = await run(browser, { session: FRESH, members: MEMBERS, uid: 'u-old' });
    check('inactive owner row: refusal', [r.text, r.tool], [REFUSAL, false]);

    /* a non-owner is never let in by the owner row of someone else */
    r = await run(browser, { session: FRESH, members: MEMBERS, uid: 'u-tv' });
    const q = r.calls.find(u => u.includes('/rest/v1/members')) || '';
    check('different user\'s owner row not trusted (query names u-tv)', /user_id=eq\.u-tv/.test(q), true);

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

    r = await run(browser, { webdriver: true, session: FRESH, members: MEMBERS, uid: 'u-admin' });
    check('webdriver: page shown', [r.visibility, r.tool], ['visible', true]);
    check('webdriver: zero Supabase calls', r.calls.length, 0);

    r = await run(browser, { helperBuild: true, session: null });
    check('__helperBuild: page shown', [r.visibility, r.tool], ['visible', true]);
    check('__helperBuild: zero Supabase calls', r.calls.length, 0);
  } finally { await browser.close(); }

  if (failures.length) { console.log(failures.join('\n')); console.log(`\n${pass} passed, ${failures.length} FAILED`); process.exit(1); }
  console.log(`${pass} passed`);
})().catch(e => { console.error(e); process.exit(1); });
