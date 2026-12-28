/* ============================================================
   Keeps the tests off everything live. scripts/run-tests.js loads this into every test (node --require), so a test
   reaches this PC's own test servers and the public script libraries, and nothing else: not the workspace's
   database, Google, Asana, nor the real desktop app on port 47610. A page's own stand-ins (page.route) answer first, as ever.
   A test that asks for a live address is told the name can't be found, and the run lists it under "Asked for something live",
   so the test can be given a stand-in.
   ============================================================ */
'use strict';
const fs = require('fs'), dns = require('dns'), Module = require('module');

const LOCAL = ['localhost', '127.0.0.1', '[::1]'];
const LIBRARIES = ['cdn.jsdelivr.net', 'fonts.googleapis.com', 'fonts.gstatic.com', 'api.mapbox.com'];   // public files the pages load; nothing of ours is there (Mapbox: Map Studio's map code; a search or a map needs a key, and the tests have none)
const HELPER = 47610;                                                                  // the desktop app the team's PC is really running
const MARK = '[asked for something live] ';

const allowed = h => { h = String(h || '').toLowerCase().replace(/^\[|\]$/g, ''); return !h || h === '::1' || h === '::' || /^127\./.test(h) || h === '0.0.0.0' || LOCAL.includes(h) || LIBRARIES.includes(h); };
const told = new Set();
function tell(where) { if (told.has(where)) return; told.add(where); try { fs.writeSync(2, '\n' + MARK + where + '\n'); } catch (e) { /* the test's own output is closed */ } }

/* ---------- the test's own code (fetch, https, the helper's modules) ---------- */
function refuse(host) { tell(host); return Object.assign(new Error('getaddrinfo ENOTFOUND ' + host + ' (tests stay off live addresses)'), { code: 'ENOTFOUND', errno: -3008, syscall: 'getaddrinfo', hostname: host }); }
const lookup = dns.lookup, lookupP = dns.promises.lookup;
dns.lookup = function (host, opts, cb) {
  if (allowed(host)) return lookup.apply(dns, arguments);
  const done = typeof opts === 'function' ? opts : cb, e = refuse(host);
  process.nextTick(() => done(e));
  return {};
};
dns.promises.lookup = function (host) { return allowed(host) ? lookupP.apply(dns.promises, arguments) : Promise.reject(refuse(host)); };

/* ---------- the test's browser ---------- */
// the first rule that fits wins, so the desktop app's port comes before the rest of this PC
const RULES = [].concat(['localhost', '127.0.0.1', '[::1]'].map(h => 'MAP ' + h + ':' + HELPER + ' ~NOTFOUND'),
  LOCAL.concat(LIBRARIES).map(h => 'MAP ' + h + ' ' + h), ['MAP * ~NOTFOUND']).join(', ');

/* What nearly every page asks for, answered as a made-up sign-in is answered: a sign-out is heard, Drive's pass is
   refused, and Drive's viewer is an empty page. Who is signed in can't be said just now: a refusal would set the page renewing. Set before any of the test's own stand-ins, so the test's always win. */
const no = { status: 403, contentType: 'application/json', body: '{"code":403,"error_code":"bad_jwt","msg":"a made-up sign-in"}' };
const STAND_INS = [['**/auth/v1/logout**', { status: 204 }], ['**/auth/v1/user', { status: 503, contentType: 'application/json', body: '{}' }], ['**/functions/v1/drive-token', no],
  ['https://drive.google.com/**', { status: 200, contentType: 'text/html', body: '<title>Drive</title>' }]];
async function standIn(ctx) { for (const [at, answer] of STAND_INS) await ctx.route(at, r => r.fulfill(answer)); return ctx; }

function watch(ctx) {
  ctx.on('requestfailed', r => {
    const f = r.failure();
    if (!f || !/ERR_NAME_NOT_RESOLVED/.test(f.errorText)) return;
    let u; try { u = new URL(r.url()); } catch (e) { return; }
    if (+u.port === HELPER) return;   // a PC with no desktop app is an ordinary one: refused, and nothing to list
    tell(r.method() + ' ' + u.host + (/supabase\.co$/.test(u.host) ? u.pathname : ''));   // the path only for our own database: no query, it can hold a token
  });
  return ctx;
}
function guard(pw) {
  const type = pw && pw.chromium;
  if (!type || type.staysOffLive) return pw;
  const launch = type.launch;
  type.staysOffLive = true;
  type.launch = async function (o) {
    const b = await launch.call(type, Object.assign({}, o, { args: ((o && o.args) || []).concat('--host-resolver-rules=' + RULES) }));
    const newContext = b.newContext, newPage = b.newPage;
    let within = false;   // newPage makes its own context, sometimes through newContext
    b.newContext = async function () { const c = await newContext.apply(b, arguments); return within ? c : standIn(watch(c)); };
    b.newPage = async function () { within = true; let p; try { p = await newPage.apply(b, arguments); } finally { within = false; } await standIn(watch(p.context())); return p; };
    return b;
  };
  return pw;
}
const load = Module._load;
Module._load = function (name) { const m = load.apply(this, arguments); return name === 'playwright' ? guard(m) : m; };

module.exports = { RULES, MARK, allowed, guard };
