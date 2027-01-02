/* ============================================================
   Every way into the workspace, in a real browser, with Google and the database stood in for: the workspace, a link
   to one listing, an invited person's first time, two tabs at once, an answer that opens in another tab, a tool, the password box,
   the office TV, the site page, a phone that forgets while at Google, and out again. A person who belongs must never be left at a closed door.

   Signing out is heard by a real server of the test's own, so a page that closes at once is a real one closing.

   BASE=http://localhost:8080 node scripts/test-sign-in-ways.js
   (the rules one by one, with no browser: test-sign-in-return.js)
   ============================================================ */
'use strict';
const { chromium, webkit, devices } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path');
const BASE = process.env.BASE || 'http://localhost:8080';
let pass = 0; const failures = [];
const check = (name, got, want) => { const g = JSON.stringify(got), w = JSON.stringify(want); if (g === w) pass++; else failures.push(name + '\n      expected ' + w + '\n      got      ' + g); };

const KARL = ['/auth/v1/logout?scope=local', 'karl@gvcrealestateteam.com'];
const PEOPLE = {
  'karl@gvcrealestateteam.com': { name: 'Karl Brisard', initials: 'KB', role: 'ops', market: 'FL' },
  'katie@gvcrealestateteam.com': { name: 'Katie Cook', initials: 'KC', role: 'team', market: 'NYC' },
  'tv@example.com': { name: 'Office TV', initials: 'TV', role: 'tv' },
  'builder@example.com': { name: 'TJ Verdiglione', initials: 'TV', role: 'site', market: 'NJ', markets: ['NJ'] }
};

/* one person's browser: its tabs share what a browser shares. google: who Google says they are; invited: no place on the team until claimed */
async function person(browser, o) {
  const s = Object.assign({ google: 'karl@gvcrealestateteam.com', invited: false, hold: false }, o), ctx = await browser.newContext(s.device), out = [], stored = [];
  const json = (r, body, status) => r.fulfill({ status: status || 200, contentType: 'application/json', body: JSON.stringify(body) });
  const who = r => decodeURIComponent(((r.request().headers().authorization || '').split('pass-')[1] || '').split('|')[0]);
  const session = email => ({ access_token: 'h.' + Buffer.from(JSON.stringify({ sub: 'u-' + email.split('@')[0], session_id: '00000000-aaaa-4bbb-8ccc-' + String(s.n + 1).padStart(12, '0') })).toString('base64url') + '.pass-' + encodeURIComponent(email) + '|' + (++s.n), refresh_token: 'r' + s.n, expires_in: 3600 });
  s.n = 0;
  await ctx.route('http://localhost:47610/**', r => r.abort());
  await ctx.route('**/rest/v1/**', r => {
    const t = new URL(r.request().url()).pathname.split('/').pop().replace(/_seen$/, ''), m = PEOPLE[who(r)];
    if (t === 'claim_member') { s.invited = false; return json(r, m ? { role: m.role } : null); }
    if (t === 'members') return json(r, m && !s.invited && m.role !== 'site' ? [m] : []);
    if (t === 'my_member') return json(r, m && !s.invited ? [m] : []);
    return json(r, []);
  });
  await ctx.route('**/auth/v1/user', r => who(r) ? json(r, { id: 'u', email: who(r) }) : json(r, { msg: 'no' }, 401));
  await ctx.route('**/auth/v1/logout**', r => { out.push([new URL(r.request().url()).search, who(r)]); return r.fulfill({ status: 204 }); });
  await ctx.route('**/auth/v1/token**', r => {
    const b = JSON.parse(r.request().postData());
    if (b.id_token) return json(r, session(s.google));
    return b.password === 'right' ? json(r, session(b.email)) : json(r, { msg: 'Invalid login credentials' }, 400);
  });
  await ctx.route('**/functions/v1/drive-token', r => { stored.push(JSON.parse(r.request().postData()).action); return json(r, { access_token: 'd', expires_in: 3600 }); });
  await ctx.route('https://www.googleapis.com/**', r => json(r, { files: [], drives: [] }));
  await ctx.route('https://accounts.google.com/**', r => { const q = new URL(r.request().url()).searchParams;
    return r.fulfill({ contentType: 'text/html', body: '<script>location.replace(' + JSON.stringify(q.get('redirect_uri') + '#id_token=note&state=' + q.get('state')) + ')</script>' }); });
  // Supabase sends the person back to the address the page gave, whole, with the session behind the #
  await ctx.route('**/auth/v1/authorize**', r => { const to = new URL(r.request().url()).searchParams.get('redirect_to'), k = session(s.google);
    const back = to + '#access_token=' + encodeURIComponent(k.access_token) + '&refresh_token=' + k.refresh_token + '&expires_in=3600&provider_token=pt&provider_refresh_token=prt';
    s.back = back; s.trips = (s.trips || 0) + 1;
    // the browser comes back with nothing it kept: this page, on our own address, stands for the change
    if (s.trips <= (s.forget || 0)) return r.fulfill({ contentType: 'text/html', body: '<script>location.replace(' + JSON.stringify(BASE + '/forget?to=' + encodeURIComponent(back)) + ')</script>' });
    return r.fulfill({ contentType: 'text/html', body: s.hold ? 'Google' : '<script>location.replace(' + JSON.stringify(back) + ')</script>' }); });
  await ctx.route('**/forget?to=*', r => r.fulfill({ contentType: 'text/html', body: '<script>localStorage.clear(); sessionStorage.clear(); location.replace(' + JSON.stringify(new URL(r.request().url()).searchParams.get('to')) + ')</script>' }));
  const tab = async path => { const p = await ctx.newPage(); await p.goto(BASE + path, { waitUntil: 'load' }); return p; };
  return { ctx, s, out, stored, tab };
}
/* which sign-in a pass is for: the session_id inside it */
const idIn = pass => { try { return JSON.parse(Buffer.from(String(pass).split('.')[1], 'base64url').toString()).session_id || null; } catch (e) { return null; } };
const idOn = async p => idIn(await p.evaluate(() => { for (const k of Object.keys(localStorage)) { try { const t = JSON.parse(localStorage.getItem(k)).access_token; if (t) return t; } catch (e) { /* not it */ } } return ''; }));
/* the browser can lose the sign-out of a page that closes at that instant; the next page then ends it by its id. Each run says which it was, and keeps it, so that the lost ones can be counted */
const ROUTES = path.join(__dirname, '..', 'exports', 'test-runs', 'sign-out-routes.log');
const tellRoute = route => { console.log('the sign-out was ended by: ' + route);
  try { fs.mkdirSync(path.dirname(ROUTES), { recursive: true }); fs.appendFileSync(ROUTES, new Date().toISOString() + '  ' + route + '\n'); } catch (e) { console.log('(not written to ' + ROUTES + ': ' + e.message + ')'); } };
/* the database's own sign-out address, as a server on this PC (every address of the database comes here; only a sign-out is counted): the browser asks leave first (OPTIONS), each answer takes `wait`, and `heard` is what arrived */
async function outServer() {
  const o = { heard: [], ids: [], wait: 200, status: 204 };
  const srv = http.createServer((q, r) => setTimeout(() => {
    if (q.method === 'POST' && q.url.indexOf('/auth/v1/logout') === 0) o.ids.push(idIn((q.headers.authorization || '').replace(/^Bearer /, ''))), o.heard.push([q.url, decodeURIComponent((q.headers.authorization || '').split('pass-')[1] || '').split('|')[0]]);
    r.writeHead(q.method === 'OPTIONS' ? 200 : o.status, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey', 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Max-Age': '0' }); r.end();
  }, o.wait));
  await new Promise(r => srv.listen(0, 'localhost', r));
  const CFG = fs.readFileSync(path.join(__dirname, '..', 'assets', 'js', 'supabase-config.js'), 'utf8').replace(/url: '[^']+'/, "url: 'http://localhost:" + srv.address().port + "'");
  o.take = async ctx => { await ctx.unroute('**/auth/v1/logout**'); await ctx.route('**/supabase-config.js*', r => r.fulfill({ contentType: 'text/javascript', body: CFG })); };
  o.hears = async n => { for (let i = 0; i < 100 && o.heard.length < n; i++) await new Promise(r => setTimeout(r, 50)); await new Promise(r => setTimeout(r, 300)); return o.heard.splice(0); };
  o.close = () => srv.close();
  return o;
}
const box = p => p.locator('dialog.gvc-signin').waitFor({ state: 'visible', timeout: 8000 });
const type = async (pg, mail) => { if (await pg.locator('dialog.gvc-signin .gvc-signin-usepw').isVisible()) await pg.click('dialog.gvc-signin .gvc-signin-usepw');
  await pg.fill('dialog.gvc-signin input[type=email]', mail); await pg.fill('dialog.gvc-signin input[type=password]', 'right'); await pg.click('dialog.gvc-signin button[type=submit]'); };
const google = async p => { await p.locator('#gateBtn:visible, dialog.gvc-signin[open]').first().waitFor({ timeout: 8000 });
  if (!await p.locator('dialog.gvc-signin[open]').count()) await p.click('#gateBtn');
  await box(p); await p.click('dialog.gvc-signin .gvc-signin-google'); };
const isIn = p => p.waitForFunction(() => window.GVC_PROPS && GVC_PROPS.signedIn() && !document.querySelector('dialog.gvc-signin[open]'), null, { timeout: 8000 }).then(() => true, () => false);
const as = p => p.evaluate(() => GVC_PROPS.whoAmI().then(w => [w.name, w.role], e => [e.message]));
const addr = p => p.evaluate(() => location.pathname + location.search + location.hash);
const marks = p => p.evaluate(() => Object.keys(localStorage).filter(k => /signin\.ask/.test(k)).length);

(async () => {
  const browser = await chromium.launch();
  const ways = {
    async 'the workspace, a link to a listing, and a tool'() {
      for (const path of ['/workspace/', '/workspace/job/?listing=1-example-st', '/workspace/calendar/']) {
        const me = await person(browser), p = await me.tab(path);
        await google(p);
        check(path + ': in, as themself, at the address they opened', [await isIn(p), await as(p), await addr(p), await marks(p)], [true, ['Karl Brisard', 'ops'], path, 0]);
        await p.reload({ waitUntil: 'load' }); check(path + ': and still in after a reload', await isIn(p), true);
        await me.ctx.close();
      }
      const me = await person(browser), p = await me.tab('/tools/todo/');
      await p.click('#btnSignIn'); await google(p);
      check('a tool: in', [await isIn(p), await addr(p)], [true, '/tools/todo/']);
      await me.ctx.close();
    },
    async 'an invited person\'s first time'() {
      const me = await person(browser, { google: 'katie@gvcrealestateteam.com', invited: true }), p = await me.tab('/workspace/');
      await google(p);
      check('invited: in, with their place taken', [await isIn(p), await as(p)], [true, ['Katie Cook', 'team']]);
      await p.waitForTimeout(300); check('invited: Drive is kept for next time', me.stored.includes('store'), true);
      await me.ctx.close();
    },
    async 'two tabs at once, and an answer in another tab'() {
      const me = await person(browser, { hold: true }), a = await me.tab('/workspace/'), b = await me.tab('/workspace/calendar/');
      await google(a); await a.waitForURL('**/authorize**'); const backA = me.s.back;
      await google(b); await b.waitForURL('**/authorize**'); const backB = me.s.back;
      await b.goto(backB); await a.goto(backA);
      check('two tabs, each back from Google: both in', [await isIn(a), await isIn(b), await as(a), await marks(a)], [true, true, ['Karl Brisard', 'ops'], 0]);
      await me.ctx.close();
      const two = await person(browser, { hold: true }), first = await two.tab('/workspace/');
      await google(first); await first.waitForURL('**/authorize**');
      const other = await two.ctx.newPage(); await other.goto(two.s.back);
      check('finished in a different tab: in', [await isIn(other), await addr(other)], [true, '/workspace/']);
      await first.goto(BASE + '/workspace/'); check('...and the first tab is too', await isIn(first), true);
      await two.ctx.close();
    },
    async 'someone else\'s answer, then their own'() {
      const them = await person(browser, { hold: true, google: 'katie@gvcrealestateteam.com' }), t = await them.tab('/workspace/');
      await google(t); await t.waitForURL('**/authorize**'); const link = them.s.back; await them.ctx.close();
      const me = await person(browser), p = await me.tab('/workspace/'); await p.close();
      const q = await me.ctx.newPage(); await q.goto(link).catch(() => { /* it goes on to Google as it opens */ });
      check('someone else\'s link: never in as them, only as whoever Google says is here', [await isIn(q), await as(q), await addr(q), me.s.trips], [true, ['Karl Brisard', 'ops'], '/workspace/', 1]);
      await me.ctx.close();
    },
    async 'a phone that forgets while at Google'() {
      const phones = [[webkit, 'iPhone 13'], [chromium, 'Pixel 5']];
      for (const [engine, name] of phones) {
        const b = await engine.launch(), it = devices[name];
        const me = await person(b, { device: it, forget: 1 }), p = await me.tab('/workspace/job/?listing=1-example-st'); await google(p);
        check(name + ' forgets once: in, on one press, at the address they opened', [await isIn(p), await as(p), await addr(p), me.s.trips], [true, ['Karl Brisard', 'ops'], '/workspace/job/?listing=1-example-st', 2]);
        const you = await person(b, { device: it, forget: 9 }), q = await you.tab('/workspace/'); await google(q);
        await q.waitForFunction(() => /couldn.t finish/.test((document.querySelector('dialog.gvc-signin[open] .gvc-signin-msg') || {}).textContent), null, { timeout: 8000 });
        await q.waitForTimeout(500); check(name + ' forgets every time: two trips, then it says so and stops', [you.s.trips, await q.evaluate(() => GVC_PROPS.signedIn()), await addr(q)], [2, false, '/workspace/']);
        await b.close();
      }
    },
    async 'the password box and the office TV'() {
      const me = await person(browser), p = await me.tab('/tools/todo/');
      await p.click('#btnSignIn'); await box(p); await type(p, 'karl@gvcrealestateteam.com');
      check('the password box: in', [await isIn(p), await as(p)], [true, ['Karl Brisard', 'ops']]);
      await me.ctx.close();
      const tv = await person(browser), s = await tv.tab('/workspace/tv/?NYC');
      await box(s); await type(s, 'tv@example.com');
      check('the office TV: in', await isIn(s), true);
      await s.reload({ waitUntil: 'load' }); await s.waitForTimeout(800); check('...and still in after a restart', await isIn(s), true);
      await tv.ctx.close();
    },
    async 'the site page'() {
      const me = await person(browser, { google: 'builder@example.com' }), p = await me.tab('/workspace/site/');
      await p.click('#gateBtn');
      check('the site page: in, and nothing of Drive', [await isIn(p), (await as(p))[1], me.stored, await addr(p)], [true, 'site', [], '/workspace/site/']);
      await me.ctx.close();
    },
    async 'out, and in again'() {
      const me = await person(browser), srv = await outServer(), byId = []; await srv.take(me.ctx);
      await me.ctx.route('**/rest/v1/rpc/end_sign_in', r => { byId.push(JSON.parse(r.request().postData()).p_session); return r.fulfill({ status: 204, body: '' }); });
      const a = await me.tab('/workspace/'); await google(a); await isIn(a);
      const mine = await idOn(a);
      const b = await me.tab('/workspace/calendar/'); check('a second tab: already in', await isIn(b), true);
      await Promise.all([b.waitForEvent('load', { timeout: 8000 }).catch(() => {}), a.evaluate(() => { GVC_PROPS.signOut(); location.reload(); })]);
      await b.locator('#gateBtn').waitFor({ state: 'visible', timeout: 8000 }); await a.locator('#gateBtn').waitFor({ state: 'visible', timeout: 8000 });
      for (let i = 0; i < 100 && !srv.ids.length; i++) await a.waitForTimeout(50);   // the sign-out itself has its 5 seconds even when the next page was first: a slow one isn't a lost one
      const heard = await srv.hears(0), first = srv.ids.splice(0), next = byId.splice(0);
      tellRoute(first.length && next.length ? 'the sign-out itself, and the next page too' : first.length ? 'the sign-out itself' : next.length ? 'the next page, by its id (the sign-out itself was never heard)' : 'NOTHING: it was never ended');
      check('out in one tab: out in both', [await a.evaluate(() => GVC_PROPS.signedIn()), await b.evaluate(() => GVC_PROPS.signedIn())], [false, false]);
      check('...and that very sign-in ended on the server, by the sign-out or by the next page, and no other', [/^[0-9a-f-]{36}$/.test(mine), first.length + next.length > 0, first.concat(next).filter(x => x !== mine), first.length <= 1, heard], [true, true, [], true, first.length ? [KARL] : []]);
      check('nothing of Google\'s left in either', [await a.evaluate(() => sessionStorage.getItem('gvc.drive.web.token')), await b.evaluate(() => sessionStorage.getItem('gvc.drive.web.token'))], [null, null]);
      await google(b); check('in again', [await isIn(b), await as(b)], [true, ['Karl Brisard', 'ops']]);
      const then = await idOn(b); await b.evaluate(() => { GVC_PROPS.signOut(); }); await b.close(); check('the page closed straight after signing out: still ended on the server, and it is that one', [await srv.hears(1), srv.ids.splice(0), then !== mine], [[KARL], [then], true]);
      srv.close(); await me.ctx.close();
    },
    async 'out with no connection, and the next page finishes it'() {
      const me = await person(browser), srv = await outServer(), ended = []; let up = false; await srv.take(me.ctx);
      await me.ctx.route('**/rest/v1/rpc/end_sign_in', r => { ended.push([up, JSON.parse(r.request().postData()).p_session, !!r.request().headers().authorization]); return up ? r.fulfill({ status: 204, body: '' }) : r.abort(); });
      const a = await me.tab('/workspace/'); await google(a); await isIn(a); srv.close();
      const id = await a.evaluate(() => { for (const k of Object.keys(localStorage)) { try { return JSON.parse(atob(JSON.parse(localStorage.getItem(k)).access_token.split('.')[1])).session_id; } catch (e) { /* not it */ } } return null; });
      const gone = async f => { await Promise.all([a.waitForEvent('load', { timeout: 9000 }), f()]); await a.locator('#gateBtn').waitFor({ state: 'visible', timeout: 8000 }); await a.waitForTimeout(300); return [await a.evaluate(() => GVC_PROPS.signedIn()), ended.splice(0), await a.evaluate(() => localStorage.getItem('gvc.signin.left'))]; };
      check('no connection at all: out here, and only the id is kept', await gone(() => a.evaluate(() => { GVC_PROPS.signOut(); location.reload(); })), [false, [[false, id, false]], JSON.stringify([id])]);
      up = true; check('the next page ends it, and keeps nothing', await gone(() => a.reload()), [false, [[true, id, false]], null]);
      check('...once', await gone(() => a.reload()), [false, [], null]); await me.ctx.close();
    },
    async 'the Sign out button'() {
      const me = await person(browser), srv = await outServer(); await srv.take(me.ctx); srv.wait = 800;   // slow, so a button that didn't wait is back long before it is heard
      const a = await me.tab('/workspace/'), said = []; let then = d => d.dismiss();
      a.on('dialog', d => { const ours = /^You're signed out/.test(d.message()); said.push(ours ? d.message() : '?'); return ours ? then(d) : d.accept(); });
      const out = async () => { await google(a); await isIn(a); said.length = 0; await a.click('#wsMe'); await Promise.all([a.waitForEvent('load', { timeout: 9000 }), a.locator('#wsMenu button', { hasText: 'Sign out' }).click()]);
        await a.locator('#gateBtn').waitFor({ state: 'visible', timeout: 8000 }); return [said.slice(), await a.evaluate(() => GVC_PROPS.signedIn()), srv.heard.splice(0)]; };   // what was heard by the time the page is back, so a button that didn't wait is caught
      check('the Sign out button: asked once, out, the server told, and nothing more said', await out(), [['?'], false, [KARL]]);
      const TRY = "You're signed out on this device, but we couldn't confirm it with the sign-in service. Check the internet connection, then press OK to try again.\n\nCancel leaves it for the next time the workspace is opened here. If this device isn't yours, tell Matt.";
      srv.status = 500; check('the server in trouble: out here, it says so, and Cancel leaves it', await out(), [['?', TRY], false, [KARL]]);
      then = d => { srv.status = 204; return d.accept(); }; check('OK tries again, and the server hears it', await out(), [['?', TRY], false, [KARL, KARL]]);
      srv.close(); await me.ctx.close();
    },
    async 'the office screen, signed in as someone it refuses'() {
      for (const status of [204, 500]) {
        const me = await person(browser), srv = await outServer(); await srv.take(me.ctx); srv.status = status;
        await me.ctx.route('**/rest/v1/rpc/**', r => r.fulfill({ status: 403, contentType: 'application/json', body: '{"code":"42501","message":"permission denied"}' }));
        const s = await me.tab('/workspace/tv/?NYC'); await box(s); await type(s, 'karl@gvcrealestateteam.com');
        const b = s.locator('#say:not([hidden]) button'); await b.waitFor({ timeout: 8000 }); await b.click();
        if (status === 500) { await s.waitForFunction(() => document.getElementById('sayText').textContent === GVC_PROPS.UNHEARD + ' Sign in tries once more.', null, { timeout: 8000 }); await b.click(); }
        await box(s); const by = srv.heard.splice(0); check('the office screen\'s Sign in, server answering ' + status + ': that sign-in ended first, or it says it wasn\'t', [by, await s.evaluate(() => GVC_PROPS.signedIn())], [status === 500 ? [KARL, KARL] : [KARL], false]);
        srv.close(); await me.ctx.close();
      }
    }
  };
  await Promise.all(Object.keys(ways).map(k => ways[k]().catch(e => failures.push(k + ': ' + String(e.message).split('\n')[0]))));
  await browser.close();
  console.log(pass + ' passed, ' + failures.length + ' failed');
  failures.forEach(f => console.log('  FAIL ' + f));
  process.exit(failures.length ? 1 : 0);
})();
