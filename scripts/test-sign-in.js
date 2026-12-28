/* ============================================================
   Tests for per-person sign-in (workspace v2 D3) in
   assets/js/property-library.js:

     signIn(email, password)   a person's own account
     signIn('', password)      refused: the shared team password was switched off (2026-12-14)
     whoAmI()                  name + initials from the members table
     askSignIn(reason)         the shared dialog every tool uses

   Part 1 runs in plain Node with Supabase mocked. Part 2 opens the To-do
   tool in Chromium (Supabase mocked by request interception) and uses the
   dialog the way a person would. Needs a static server for part 2:
     BASE=http://localhost:8080 node scripts/test-sign-in.js
   ============================================================ */
'use strict';

let pass = 0;
const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}

const URL_ = 'https://example.supabase.co';
const calls = [];
let membersReply = [{ name: 'Matt Bloomfield', initials: 'MB', role: 'owner' }];
function reply(status, body) {
  return Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body), text: () => Promise.resolve(JSON.stringify(body)) });
}
global.GVC_SUPABASE = { url: URL_, publishableKey: 'pk' };
const store = {};
global.localStorage = { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } };
global.fetch = (url, opts) => {
  const body = opts && opts.body ? JSON.parse(opts.body) : null;
  calls.push({ url, method: (opts && opts.method) || 'GET', body });
  if (/\/auth\/v1\/token/.test(url)) {
    if (body.password !== 'right') return reply(400, { error_description: 'Invalid login credentials' });
    return reply(200, { access_token: 'tok-' + body.email, refresh_token: 'r', expires_in: 3600 });
  }
  if (/\/auth\/v1\/user/.test(url)) return reply(200, { id: 'u-1', email: 'matt@example.com' });
  if (/\/rest\/v1\/rpc\/claim_member/.test(url)) { const c = claimReply; if (c && c.after) membersReply = c.after; return reply(200, c ? c.r : null); }
  if (/\/rest\/v1\/members/.test(url) && membersReply === 'fail') return reply(400, { message: 'could not read' });
  if (/\/rest\/v1\/members/.test(url)) return membersReply === 404 ? reply(404, { message: 'relation "members" does not exist' }) : reply(200, membersReply);
  return reply(404, {});
};

let claimReply = null;   // what claim_member answers (0020); .after: the members read once claimed
const P = require('../assets/js/property-library.js');

(async () => {
  /* ---------- part 1: the library ---------- */
  /* the shared team password is off: no email means no sign-in, a plain sentence, and no request sent */
  let before = calls.length, refused = null;
  try { await P.signIn('right'); } catch (e) { refused = e.message; }
  check('one argument (the old team password) is refused in plain words', refused, 'Enter your email and password.');
  check('...and no request was sent', calls.length, before);
  await P.signIn('matt@example.com', 'right');
  check('two arguments = that person', calls.pop().body.email, 'matt@example.com');
  for (const blank of ['', '   ', null, undefined]) {
    refused = null; before = calls.length;
    try { await P.signIn(blank, 'right'); } catch (e) { refused = e.message; }
    check('empty email ' + JSON.stringify(blank) + ' is refused in plain words', refused, 'Enter your email.');
    check('...and no request was sent', calls.length, before);
  }
  let err = null;
  try { await P.signIn('matt@example.com', 'wrong'); } catch (e) { err = e.message; }
  check('wrong password says why', err, 'Invalid login credentials');

  await P.signIn('matt@example.com', 'right');
  check('who am I', await P.whoAmI(), { email: 'matt@example.com', name: 'Matt Bloomfield', initials: 'MB', role: 'owner', market: null, markets: null });
  membersReply = [];
  P.signOut(); await P.signIn('matt@example.com', 'right');
  check('not a member yet', await P.whoAmI(), { email: 'matt@example.com', name: 'matt@example.com', initials: 'MA', role: null });
  // B5-fix: a members read that fails is not "not a member": it says it couldn't check, and isn't kept
  membersReply = 'fail';
  P.signOut(); await P.signIn('matt@example.com', 'right');
  check('members read failed: initials still work, role unknown, flagged', await P.whoAmI(),
    { email: 'matt@example.com', name: 'matt@example.com', initials: 'MA', role: null, checkFailed: true });
  membersReply = [{ name: 'Matt Bloomfield', initials: 'MB', role: 'owner' }];
  check('a failed check is not kept: the next ask reads again', (await P.whoAmI()).role, 'owner');
  membersReply = [];
  P.signOut(); await P.signIn('matt@example.com', 'right');
  check('a true empty answer is not flagged', 'checkFailed' in (await P.whoAmI()), false);
  membersReply = 404;
  P.signOut(); await P.signIn('matt@example.com', 'right');
  check('before the migration', (await P.whoAmI()).initials, 'MA');
  P.signOut(); global.fetch = ((orig) => (url, o) => /auth\/v1\/user/.test(url) ? reply(200, { id: 'u-2', email: 'm.1@example.com' }) : orig(url, o))(global.fetch);
  await P.signIn('m.1@example.com', 'right');
  check('initials are letters only', (await P.whoAmI()).initials, 'M');
  check('askSignIn exists', typeof P.askSignIn, 'function');

  /* 0020: a first Google sign-in claims the person's place on the team, then reads it */
  global.fetch = ((orig) => (url, o) => /auth\/v1\/user/.test(url) ? reply(200, { id: 'u-3', email: 'karl@gvcrealestateteam.com' }) : orig(url, o))(global.fetch);
  membersReply = []; claimReply = { r: { role: 'ops' }, after: [{ name: 'Karl Brisard', initials: 'KB', role: 'ops', market: 'FL' }] };
  P.signOut(); await P.signIn('karl@gvcrealestateteam.com', 'right');
  check('first sign-in: claimed, then the member is read', await P.whoAmI(), { email: 'karl@gvcrealestateteam.com', name: 'Karl Brisard', initials: 'KB', role: 'ops', market: 'FL', markets: null });
  /* a page opened from a link, as someone's very first sign-in: everything it reads waits for their place on the team, which is asked for once */
  membersReply = []; claimReply = { r: { role: 'ops' }, after: [{ name: 'Karl Brisard', initials: 'KB', role: 'ops', market: 'FL' }] };
  P.signOut(); await P.signIn('karl@gvcrealestateteam.com', 'right');
  let from = calls.length;
  await Promise.all([P.call('/rest/v1/properties?slug=eq.x').catch(() => {}), P.whoAmI(), P.whoAmI(), P.call('/rest/v1/rpc/ask_fix', { method: 'POST', body: '{}' }).catch(() => {})]);
  const order = calls.slice(from).map(c => (/rest\/v1\/(?:rpc\/)?(\w+)/.exec(c.url) || [])[1]).filter(Boolean);
  check('a first sign-in: the page\'s own reads come after the place is taken, once', order, ['members', 'claim_member', 'members', 'properties', 'ask_fix']);
  from = calls.length; await P.call('/rest/v1/properties?slug=eq.x').catch(() => {});
  check('...and after that nothing waits', [calls.length - from, JSON.parse(store['gvc.props.session']).unplaced], [1, undefined]);
  membersReply = []; claimReply = { r: { role: 'ops' }, after: [{ name: 'Karl Brisard', initials: 'KB', role: 'ops', market: 'FL' }] };
  P.signOut(); await P.signIn('karl@gvcrealestateteam.com', 'right');
  const looking = P.whoAmI(); delete store['gvc.props.session']; await looking;
  check('signed out in another tab while the place was being taken: stays signed out', store['gvc.props.session'], undefined);
  membersReply = []; claimReply = { r: null };
  P.signOut(); await P.signIn('karl@gvcrealestateteam.com', 'right');
  check('not on the invite list: not a member', (await P.whoAmI()).role, null);
  claimReply = null;

  /* ---------- an outage is not a sign-out (2026-12-27: one 503 at renewal signed people out, and left the office TV on its sign-in box) ---------- */
  const usual = global.fetch, KEY = 'gvc.props.session';
  const raw = (status, text) => Promise.resolve({ ok: status < 400, status, json: () => { try { return Promise.resolve(JSON.parse(text)); } catch (e) { return Promise.reject(e); } }, text: () => Promise.resolve(text) });
  const signedInAs = async () => { global.fetch = usual; membersReply = [{ name: 'Karl Brisard', initials: 'KB', role: 'ops', market: 'FL' }]; P.signOut(); await P.signIn('karl@gvcrealestateteam.com', 'right'); await P.whoAmI(); };
  const runOut = () => { P.signedIn(); const k = JSON.parse(store[KEY]); k.expires_at = 0; store[KEY] = JSON.stringify(k); };
  const reload = () => { delete require.cache[require.resolve('../assets/js/property-library.js')]; return require('../assets/js/property-library.js'); };   // a page opened afresh, from what the browser kept
  const said = p => p.then(() => null, e => [e.message, !!e.reach, !!e.signIn]);
  const NO_SIGN_IN = ['Couldn\'t reach sign-in. Try again.', true, false], GONE = ['You were signed out. Sign in again.', false, true];
  let renewals = 0;
  const renewWith = answer => { renewals = 0; global.fetch = (u, o) => { if (!/grant_type=refresh_token/.test(u)) return usual(u, o); renewals++; return answer(o); }; };
  const save = p => p.call('/rest/v1/notes', { method: 'POST', body: '{}' });   // a save never tries twice, so one answer each
  for (const [name, answer] of [['503', () => reply(503, { msg: 'unavailable' })], ['500 with a web page for an answer', () => raw(502, '<html>Bad gateway</html>')], ['429', () => reply(429, { msg: 'slow down' })],
    ['a hotel\'s sign-in page for an answer', () => raw(200, '<html>Welcome</html>')]]) {
    await signedInAs(); runOut(); renewWith(answer);
    const Q = reload();
    check('renewal answered ' + name + ': says so, still signed in', [await said(save(Q)), renewals, !!store[KEY], Q.signedIn()], [NO_SIGN_IN, 1, true, true]);
    global.fetch = (u, o) => /grant_type=refresh_token/.test(u) ? reply(200, { access_token: 'tok-new', refresh_token: 'r2', expires_in: 3600 }) : usual(u, o);
    check('...and the next ask carries on once sign-in is back', [(await Q.whoAmI()).name, JSON.parse(store[KEY]).access_token], ['Karl Brisard', 'tok-new']);
  }
  for (const status of [400, 401, 403]) {
    await signedInAs(); runOut(); renewWith(() => reply(status, { msg: 'Invalid Refresh Token' }));
    const Q = reload();
    check('renewal refused (' + status + '): signed out, plainly', [await said(save(Q)), !!store[KEY], Q.signedIn()], [GONE, false, false]);
    check('...and after that it asks to sign in', await said(save(Q)), ['Sign in to open the workspace.', false, true]);
  }
  await signedInAs(); runOut(); renewWith(() => Promise.reject(new TypeError('Failed to fetch')));
  let Q = reload();
  check('renewal with no connection: plain words, still signed in', [await said(save(Q)), !!store[KEY]], [['We couldn\'t reach the workspace. Check your connection, then try again.', true, false], true]);

  await signedInAs(); runOut(); renewWith(() => reply(503, {})); Q = reload();
  check('ten questions at once in an outage: one renewal between them', [(await Promise.all(Array.from({ length: 10 }, () => said(save(Q))))).every(x => x && x[1]), renewals], [true, 1]);

  /* who is this? an outage is never "not on the team list", and a refusal is asked again with a renewed pass */
  const userSays = answer => { global.fetch = (u, o) => /auth\/v1\/user/.test(u) ? answer(o) : usual(u, o); };
  await signedInAs(); userSays(() => reply(503, { msg: 'x' })); Q = reload();
  check('the account check down: it fails, it does not say nobody', await said(Q.whoAmI()), ['Couldn\'t check your account just now. Try again.', true, false]);
  await signedInAs(); Q = reload();
  global.fetch = (u, o) => /grant_type=refresh_token/.test(u) ? reply(200, { access_token: 'tok-new', refresh_token: 'r2', expires_in: 3600 })
    : /auth\/v1\/user/.test(u) && o.headers.authorization !== 'Bearer tok-new' ? reply(403, { msg: 'token is expired' }) : usual(u, o);
  check('a pass refused though its time isn\'t up: renewed, and carries on', [(await Q.whoAmI()).name, JSON.parse(store[KEY]).access_token], ['Karl Brisard', 'tok-new']);
  await signedInAs(); Q = reload(); Q.signedIn();
  store[KEY] = JSON.stringify({ access_token: 'tok-new', refresh_token: 'r2', expires_at: Date.now() + 3e6 });
  renewals = 0; global.fetch = (u, o) => { if (/grant_type=refresh_token/.test(u)) renewals++; return /auth\/v1\/user/.test(u) && o.headers.authorization !== 'Bearer tok-new' ? reply(403, { msg: 'token is expired' }) : usual(u, o); };
  check('a pass refused while another tab holds a newer one: takes that, spends nothing', [(await Q.whoAmI()).name, renewals], ['Karl Brisard', 0]);
  await signedInAs(); Q = reload();
  global.fetch = (u, o) => /auth\/v1\/user/.test(u) ? reply(403, { msg: 'session not found' }) : /grant_type=refresh_token/.test(u) ? reply(400, { msg: 'gone' }) : usual(u, o);
  check('an account that was switched off: signed out', [await said(Q.whoAmI()), !!store[KEY]], [GONE, false]);
  await signedInAs(); membersReply = []; Q = reload();
  global.fetch = (u, o) => /claim_member/.test(u) ? reply(503, { message: 'x' }) : usual(u, o);
  check('taking a place on the team failed: couldn\'t check, never "not on the list"', (await Q.whoAmI()).checkFailed, true);

  /* a read that never answers gives up; a save is never cut off or sent twice */
  const realTimeout = global.setTimeout; let waited = [];
  const hang = o => new Promise((_, no) => { if (o.signal) o.signal.addEventListener('abort', () => no(Object.assign(new Error('aborted'), { name: 'AbortError' }))); });
  const quick = async fn => { waited = []; global.setTimeout = (f, ms) => { if (ms >= 1000) waited.push(ms); return realTimeout(f, ms >= 1000 ? 5 : ms); }; try { return await fn(); } finally { global.setTimeout = realTimeout; } };
  await signedInAs(); let asks = 0; global.fetch = (u, o) => { asks++; return hang(o || {}); };
  check('a read nobody answers: given up after 15 seconds, once, in plain words', [await quick(() => said(P.call('/rest/v1/properties?select=id'))), waited, asks], [['We couldn\'t reach the workspace. Check your connection, then try again.', true, false], [15000], 1]);
  const o2 = []; global.fetch = (u, o) => { o2.push(!!o.signal); return reply(200, []); };
  await P.call('/rest/v1/notes', { method: 'POST', body: '{}' }); await P.call('/rest/v1/rpc/tv_board', { method: 'POST', body: '{}' });
  check('a save has no time limit; the TV\'s board, which only reads, has one', o2, [false, true]);
  asks = 0; global.fetch = () => { asks++; return Promise.reject(new TypeError('Failed to fetch')); };
  check('a save with the connection down: sent once, and never the browser\'s own words', [await said(save(P)), asks], [['We couldn\'t reach the workspace. Check your connection, then try again.', true, false], 1]);
  asks = 0; check('a read with the connection down tries three times', [(await quick(() => said(P.call('/rest/v1/properties'))))[1], asks], [true, 3]);
  global.fetch = () => reply(500, {});
  check('the database in trouble: the workspace, not "the library"', (await said(save(P)))[0], 'The workspace isn\'t answering right now. It\'s usually back within a minute, so try again shortly.');
  global.fetch = usual; P.signOut(); membersReply = [];
  global.fetch = (u, o) => /grant_type=password/.test(u) ? reply(503, {}) : usual(u, o);
  check('signing in while sign-in is down: not "that password was not accepted"', await said(P.signIn('karl@gvcrealestateteam.com', 'right')), NO_SIGN_IN);
  global.fetch = usual;

  /* ---------- part 2: the dialog, in a real tool ---------- */
  const BASE = process.env.BASE;
  if (BASE) {
    const { chromium } = require('playwright');
    const browser = await chromium.launch();
    const page = await browser.newPage();
    const seen = [];
    await page.route('**/auth/v1/token**', async r => {
      const b = JSON.parse(r.request().postData()); seen.push(b.email);
      if (b.password !== 'right') return r.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error_description: 'Invalid login credentials' }) });
      r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ access_token: 't', refresh_token: 'r', expires_in: 3600 }) });
    });
    await page.route('**/rest/v1/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
    await page.goto(BASE + '/tools/todo/', { waitUntil: 'networkidle' });
    await page.click('#btnSignIn');
    const dlg = page.locator('dialog.gvc-signin');
    await dlg.waitFor({ state: 'visible', timeout: 5000 }).catch(() => {});
    check('dialog opens instead of a prompt', await dlg.isVisible(), true);
    /* the box no longer offers the team password, and an empty email is refused on screen with no request; Cancel closes it and the page stays usable */
    check('the box says what it opens, and which account', await page.evaluate(() => { const d = document.querySelector('dialog.gvc-signin'); return [d.querySelector('h2').textContent, / Use your @gvcrealestateteam\.com account, not your Elliman email\.$/.test(d.querySelector('.gvc-signin-why').textContent)]; }), ['Sign in to GVC Workspace', true]);
    check('the box does not mention the team password', /team password/i.test(await dlg.innerText()), false);
    check('Google is the one button, focused; the password form waits behind the link', await page.evaluate(() => { const d = document.querySelector('dialog.gvc-signin'), g = d.querySelector('.gvc-signin-google');
      return [document.activeElement === g, g.getBoundingClientRect().height >= 44, d.querySelector('form').getClientRects().length]; }), [true, true, 0]);
    await page.click('dialog.gvc-signin .gvc-signin-usepw');
    const before2 = seen.length;
    await page.fill('dialog.gvc-signin input[type=email]', '');
    await page.fill('dialog.gvc-signin input[type=password]', 'anything');
    await page.click('dialog.gvc-signin button[type=submit]');
    await page.waitForFunction(() => /Enter your email/.test(document.querySelector('dialog.gvc-signin .gvc-signin-msg').textContent));
    check('an empty email: the dialog stays open with a plain sentence', [await dlg.isVisible(), await page.locator('dialog.gvc-signin .gvc-signin-msg').innerText()], [true, 'Enter your email.']);
    check('an empty email: no sign-in request was sent', seen.length - before2, 0);
    await page.click('dialog.gvc-signin button[value=cancel]');
    check('cancel closes', await dlg.isVisible(), false);
    await page.click('#btnSignIn');
    await dlg.waitFor({ state: 'visible', timeout: 5000 }).catch(() => {});
    if (await dlg.isVisible()) {
      await page.click('dialog.gvc-signin .gvc-signin-usepw');
      await page.fill('dialog.gvc-signin input[type=email]', 'matt@example.com');
      await page.fill('dialog.gvc-signin input[type=password]', 'wrong');
      await page.click('dialog.gvc-signin button[type=submit]');
      await page.waitForFunction(() => /didn't work/.test(document.querySelector('dialog.gvc-signin .gvc-signin-msg').textContent));
      check('wrong password: plain words, and the way in for the team', [await dlg.isVisible(), await page.locator('dialog.gvc-signin .gvc-signin-msg').innerText()], [true, 'That email and password didn\'t work. On the GVC team? Use Sign in with Google.']);
      await page.fill('dialog.gvc-signin input[type=password]', 'right');
      await page.click('dialog.gvc-signin button[type=submit]');
      await dlg.waitFor({ state: 'hidden', timeout: 5000 }).catch(() => {});
      check('signed in and closed', await dlg.isVisible(), false);
      check('person sign-in sent', seen.slice(-1)[0], 'matt@example.com');
      check('email remembered', await page.evaluate(() => localStorage.getItem('gvc.signin.email')), 'matt@example.com');
    }
    /* 0020: Sign in with Google goes to Supabase's Google door, and back here keeps the session */
    /* the office TV's box has its own login: no word about a GVC account. Two tabs: signing out in one signs out the other */
    const two = await browser.newContext(), a = await two.newPage(), b = await two.newPage();
    for (const t of [a, b]) { await t.route('**/rest/v1/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: '[]' })); await t.route('**/auth/v1/user', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"id":"u","email":"karl@gvcrealestateteam.com"}' })); }
    await a.goto(BASE + '/tools/todo/', { waitUntil: 'networkidle' });
    await a.evaluate(() => { GVC_PROPS.askSignIn('Sign in with the office login to show the board.', { password: true }); });
    check('the TV\'s box: its own line, nothing about a GVC account', await a.textContent('dialog.gvc-signin .gvc-signin-why'), 'Sign in with the office login to show the board.');
    await a.evaluate(() => localStorage.setItem('gvc.props.session', JSON.stringify({ access_token: 't', refresh_token: 'r', expires_at: Date.now() + 3e6 })));
    await a.reload({ waitUntil: 'networkidle' }); await b.goto(BASE + '/tools/todo/', { waitUntil: 'networkidle' });
    const were = await b.evaluate(() => GVC_PROPS.signedIn());
    await Promise.all([b.waitForEvent('load', { timeout: 5000 }).catch(() => {}), a.evaluate(() => GVC_PROPS.signOut())]);
    check('signed out in one tab: the other goes too', [were, await b.evaluate(() => GVC_PROPS.signedIn())], [true, false]);
    // again, with the first sign-out's mark still there (a password sign-in leaves it)
    await a.evaluate(() => localStorage.setItem('gvc.props.session', JSON.stringify({ access_token: 't2', refresh_token: 'r', expires_at: Date.now() + 3e6 })));
    await a.reload({ waitUntil: 'networkidle' }); await b.reload({ waitUntil: 'networkidle' });
    const again = await b.evaluate(() => GVC_PROPS.signedIn());
    await Promise.all([b.waitForEvent('load', { timeout: 5000 }).catch(() => {}), a.evaluate(() => GVC_PROPS.signOut())]);
    check('...and so does a second sign-out', [again, await b.evaluate(() => GVC_PROPS.signedIn())], [true, false]);
    await two.close();
    const p3 = await browser.newPage();
    await p3.route('**/rest/v1/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
    await p3.route('**/auth/v1/user', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"id":"u","email":"karl@gvcrealestateteam.com"}' }));
    await p3.route('**/auth/v1/authorize**', r => r.fulfill({ status: 200, contentType: 'text/html', body: 'google' }));
    await p3.goto(BASE + '/tools/todo/', { waitUntil: 'networkidle' });
    await p3.click('#btnSignIn');
    await p3.locator('dialog.gvc-signin').waitFor({ state: 'visible', timeout: 5000 }).catch(() => {});
    await Promise.all([p3.waitForURL('**/auth/v1/authorize**', { timeout: 5000 }).catch(() => {}), p3.click('dialog.gvc-signin .gvc-signin-google').catch(() => {})]);
    const go = new URL(p3.url());
    check('Google: to Supabase\'s Google door, coming back to the same page', [go.pathname, go.searchParams.get('provider'), new URL(go.searchParams.get('redirect_to') || 'x:').pathname], ['/auth/v1/authorize', 'google', '/tools/todo/']);
    check('9b: the sign-in asks for read-only Drive, lasting, without forcing Google\'s page', [go.searchParams.get('scopes'), go.searchParams.get('access_type'), go.searchParams.get('prompt'), go.searchParams.get('hd')],
      ['https://www.googleapis.com/auth/drive.readonly', 'offline', null, 'gvcrealestateteam.com']);
    /* Google closed or refused: back on the same page, its own address kept, and told once */
    const said3 = async path => { await p3.goto(BASE + path, { waitUntil: 'networkidle' }); await p3.locator('dialog.gvc-signin').waitFor({ state: 'visible', timeout: 5000 }).catch(() => {});
      return [new URL(p3.url()).search + new URL(p3.url()).hash, await p3.locator('dialog.gvc-signin .gvc-signin-msg').innerText().catch(() => null)]; };
    check('Google closed: the workspace opens the box again and says so, on the page they were opening',
      await said3('/workspace/job/?listing=1-example-st&error=access_denied&error_description=x#error=access_denied&error_description=x&sb='), ['?listing=1-example-st', 'Google didn\'t finish signing you in. Try again.']);
    await p3.click('dialog.gvc-signin button[value=cancel]');
    check('...and says it once', await p3.evaluate(() => { GVC_PROPS.askSignIn('x'); return new Promise(r => setTimeout(() => r(document.querySelector('dialog.gvc-signin .gvc-signin-msg').textContent), 50)); }), '');
    /* after a sign-out Google shows its list of accounts */
    await p3.evaluate(() => GVC_PROPS.signOut());
    const asked2 = async fn => { await Promise.all([p3.waitForURL('**/auth/v1/authorize**', { timeout: 5000 }), p3.evaluate(fn)]); const q = new URL(p3.url()).searchParams; return [q.get('prompt'), q.get('login_hint')]; };
    check('after a sign-out: Google asks which account', await asked2(() => { GVC_PROPS.googleSignIn(); }), ['select_account', null]);
    const kept = [], asked3 = [];
    p3.on('request', r => { const m = /claim_member|drive-token/.exec(r.url()); if (m && r.method() === 'POST') asked3.push(m[0]); });
    await p3.route('**/functions/v1/drive-token', r => { kept.push({ auth: r.request().headers().authorization, body: JSON.parse(r.request().postData()) }); r.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' }); });
    const backTo = new URL(p3.url()).searchParams.get('redirect_to');   // where this browser's own trip comes back to, with its one-time mark
    await p3.goto(backTo + '#access_token=ga&refresh_token=gr&expires_in=3600&token_type=bearer&provider_token=pt&provider_refresh_token=prt', { waitUntil: 'networkidle' });
    check('9b: Google\'s lasting permission goes to the server, this hour\'s pass stays in the tab', [kept, JSON.parse(await p3.evaluate(() => sessionStorage.getItem('gvc.drive.web.token')) || '{}').value],
      [[{ auth: 'Bearer ga', body: { action: 'store', refresh_token: 'prt' } }], 'pt']);
    check('9b: ...only after the person has their place on the team', asked3, ['claim_member', 'drive-token']);
    check('Google return: the session kept, the tokens gone from the address', [JSON.parse(await p3.evaluate(() => localStorage.getItem('gvc.props.session')) || '{}').access_token,
      new URL(p3.url()).hash], ['ga', '']);
    check('...and its mark with them', await p3.evaluate(m => [/signin=/.test(location.href), localStorage.getItem('gvc.signin.ask.' + m)], new URL(backTo).searchParams.get('signin')), [false, null]);
    await p3.goto(BASE + '/tools/todo/?signin=0#access_token=other&refresh_token=other&expires_in=3600&provider_token=other', { waitUntil: 'networkidle' });
    check('a sign-in this browser never asked for changes nothing', await p3.evaluate(() => [JSON.parse(localStorage.getItem('gvc.props.session')).access_token, /other/.test(JSON.stringify(sessionStorage) + location.href)]), ['ga', false]);
    check('signed in again: the next sign-in goes straight through', await p3.evaluate(() => localStorage.getItem('gvc.signin.choose')), null);
    check('9b: nothing of Google\'s left in the address or local storage', await p3.evaluate(() => JSON.stringify(localStorage).includes('prt') || location.href.includes('prt')), false);
    await p3.route('**/auth/v1/user', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"id":"u","email":"karl@gvcrealestateteam.com"}' }));
    await p3.goto(BASE + '/tools/todo/?error=access_denied&error_description=x#error=access_denied&error_description=x', { waitUntil: 'networkidle' });
    check('Connect Drive closed while signed in: still signed in, nothing said, a clean address', await p3.evaluate(() => [GVC_PROPS.signedIn(), GVC_PROPS.googleFailed(), location.search + location.hash, !!document.querySelector('dialog.gvc-signin')]), [true, false, '', false]);
    check('Connect Drive: Google\'s permission page, for the account already signed in', await asked2(() => { GVC_PROPS.whoAmI().then(() => GVC_PROPS.googleSignIn({ consent: true })); }), ['consent', 'karl@gvcrealestateteam.com']);
    await p3.close();
    /* the site lead's page: an outside person is asked only who they are, and nothing of Google's is kept */
    const p4 = await browser.newPage(), kept4 = [];
    await p4.route('**/rest/v1/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
    await p4.route('**/auth/v1/user', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"id":"u","email":"builder@example.com"}' }));
    await p4.route('https://accounts.google.com/**', r => r.fulfill({ status: 200, contentType: 'text/html', body: 'google' }));
    const spent = []; let idReply = { status: 200, body: '{"access_token":"ga","refresh_token":"gr","expires_in":3600}' };
    await p4.route('**/auth/v1/token**', r => { spent.push({ url: r.request().url(), body: JSON.parse(r.request().postData()) }); r.fulfill({ status: idReply.status, contentType: 'application/json', body: idReply.body }); });
    await p4.route('**/functions/v1/drive-token', r => { kept4.push(r.request().postData()); r.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' }); });
    await p4.goto(BASE + '/workspace/site/', { waitUntil: 'networkidle' });
    const sess4 = () => p4.evaluate(() => (JSON.parse(localStorage.getItem('gvc.props.session')) || {}).access_token || null);
    const toGoogle = async () => { await Promise.all([p4.waitForURL('https://accounts.google.com/**', { timeout: 5000 }), p4.click('#gateBtn')]); return new URL(p4.url()).searchParams; };
    const back4 = async hash => { await p4.goto(BASE + '/workspace/site/#' + hash, { waitUntil: 'networkidle' }); };
    let ask4 = await toGoogle();
    check('site page: its own Google sign-in, asking only for a name and email', [ask4.get('client_id').split('-')[0], ask4.get('scope'), ask4.get('response_type'), ask4.get('access_type'), new URL(ask4.get('redirect_uri')).pathname],
      ['753996441136', 'openid email profile', 'id_token', null, '/workspace/site/']);
    await p4.goto(BASE + '/workspace/site/#id_token=note&state=someone-elses').catch(() => { /* it goes on to Google as it opens */ });
    await p4.waitForURL('https://accounts.google.com/**', { timeout: 5000 });
    check('site page: an answer this tab never asked for is dropped, and Google asked once more', [spent.length, /^[0-9a-f]{48}-again$/.test(new URL(p4.url()).searchParams.get('state'))], [0, true]);
    await back4('id_token=note&state=someone-elses-again');
    check('site page: a second one is refused, in plain words, and never sent on', [await sess4(), spent.length, await p4.textContent('#gateMsg')], [null, 0, 'Google didn\'t finish signing you in. Try again.']);
    ask4 = await toGoogle();
    await back4('error=access_denied&state=' + ask4.get('state'));
    check('site page: closing Google\'s page comes back to the button', [await sess4(), await p4.textContent('#gateMsg')], [null, 'Google didn\'t finish signing you in. Try again.']);
    ask4 = await toGoogle(); idReply = { status: 400, body: '{"msg":"Unacceptable audience in id_token"}' };
    await back4('id_token=note&state=' + ask4.get('state'));
    check('site page: a refusal from the database says so without its own words', [await sess4(), await p4.textContent('#gateMsg')], [null, 'We couldn\'t sign you in just now. Try again, or ask James.']);
    await back4('access_token=ga&refresh_token=gr&expires_in=3600&provider_token=pt&provider_refresh_token=prt');
    check('site page: a session handed over in the address is not taken', await sess4(), null);
    ask4 = await toGoogle(); idReply = { status: 200, body: '{"access_token":"ga","refresh_token":"gr","expires_in":3600}' };
    await back4('id_token=note&state=' + ask4.get('state'));
    const sent4 = spent[spent.length - 1];
    check('site page: signed in through Supabase with the one-time number, which Google only saw hashed', [await sess4(), new URL(sent4.url).searchParams.get('grant_type'), sent4.body.provider, sent4.body.id_token,
      require('crypto').createHash('sha256').update(sent4.body.nonce).digest('hex') === ask4.get('nonce')], ['ga', 'id_token', 'google', 'note', true]);
    check('site page: nothing of Google\'s kept, and the address is clean', [await p4.evaluate(() => sessionStorage.getItem('gvc.drive.web.token')), kept4, new URL(p4.url()).hash, await p4.evaluate(() => sessionStorage.getItem('gvc.site.ask'))], [null, [], '', null]);
    await p4.close();
    await browser.close();
  } else {
    console.log('  (part 2 skipped: set BASE to a running static server)');
  }

  if (failures.length) {
    console.log(pass + ' passed, ' + failures.length + ' failed\n');
    failures.forEach(f => console.log('  FAIL ' + f));
    process.exit(1);
  }
  console.log(pass + ' passed');
})().catch(e => { console.log('  FAIL ' + (e.stack || e)); process.exit(1); });
