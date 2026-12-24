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
    const p3 = await browser.newPage();
    await p3.route('**/rest/v1/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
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
    await p3.goto(BASE + '/tools/todo/#access_token=ga&refresh_token=gr&expires_in=3600&token_type=bearer&provider_token=pt&provider_refresh_token=prt', { waitUntil: 'networkidle' });
    check('9b: Google\'s lasting permission goes to the server, this hour\'s pass stays in the tab', [kept, JSON.parse(await p3.evaluate(() => sessionStorage.getItem('gvc.drive.web.token')) || '{}').value],
      [[{ auth: 'Bearer ga', body: { action: 'store', refresh_token: 'prt' } }], 'pt']);
    check('9b: ...only after the person has their place on the team', asked3, ['claim_member', 'drive-token']);
    check('Google return: the session kept, the tokens gone from the address', [JSON.parse(await p3.evaluate(() => localStorage.getItem('gvc.props.session')) || '{}').access_token,
      new URL(p3.url()).hash], ['ga', '']);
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
    await back4('id_token=note&state=someone-elses');
    check('site page: an answer this tab never asked for is refused, in plain words, and never sent on', [await sess4(), spent.length, await p4.textContent('#gateMsg')], [null, 0, 'Google didn\'t finish signing you in. Try again.']);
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
