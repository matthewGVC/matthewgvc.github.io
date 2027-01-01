/* node scripts/test-sign-in-renewal.js: what ends a sign-in when its pass is renewed, and what doesn't (assets/js/property-library.js).
   No browser and no network: the page around the file is stood in for. */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const SRC = fs.readFileSync(process.env.LIB || path.join(__dirname, '..', 'assets', 'js', 'property-library.js'), 'utf8');
let pass = 0, fail = 0;
const check = (name, got, want) => { if (JSON.stringify(got) === JSON.stringify(want)) pass++; else { fail++; console.log('FAIL ' + name + '\n      expected ' + JSON.stringify(want) + '\n      got      ' + JSON.stringify(got)); } };
const KEY = 'gvc.props.session';
const page = (answer, expires, session) => {
  const kept = new Map([[KEY, JSON.stringify({ access_token: 'old', refresh_token: 'r1', expires_at: expires })]]);
  const store = m => ({ getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) });
  const w = { location: { origin: 'https://x', pathname: '/workspace/', search: '', hash: '', assign() {}, reload() {} }, history: { replaceState() {} }, navigator: { onLine: true }, console,
    localStorage: store(kept), sessionStorage: store(new Map(session || [])), GVC_SEES: require('../assets/js/who-sees.js'), URLSearchParams, URL, setTimeout, clearTimeout, AbortController, TextEncoder, crypto: globalThis.crypto, addEventListener() {}, fetch: answer, GVC_SUPABASE: { url: 'https://db', publishableKey: 'k' } };
  w.window = w; vm.createContext(w); vm.runInContext(SRC, w);
  return { P: w.GVC_PROPS, token: () => { const s = JSON.parse(kept.get(KEY) || 'null'); return s && s.access_token; } };
};
const res = (status, text) => ({ ok: status < 400, status, text: async () => text, json: async () => JSON.parse(text), headers: { get: () => null } });
const tick = () => new Promise(r => setTimeout(r, 20)), NEW = '{"access_token":"new","refresh_token":"r2","expires_in":3600}';

(async () => {
  for (const [name, status, text, want] of [
    ['sign-in refuses the renewal: signed out', 400, '{"error_code":"refresh_token_not_found","msg":"no"}', null],
    ['an older wording of the same', 400, '{"error":"invalid_grant"}', null],
    ['a page put in between (403, not sign-in\'s words): still signed in', 403, '<html>Accept the hotel\'s terms</html>', 'old'],
    ['the same with an empty answer', 403, '', 'old'],
    ['sign-in is having trouble: still signed in', 503, '{"message":"down"}', 'old'],
    ['too many at once: still signed in', 429, '{"msg":"slow down"}', 'old']
  ]) {
    const p = page(async () => res(status, text), 0); await p.P.whoAmI().catch(() => {}); check(name, p.token(), want);
    const q = page(async () => res(status, text), Date.now() + 9e6); await q.P.whoAmI().catch(() => {}); check(name + ' (the pass looked good)', q.token(), want);
  }
  {
    let go; const p = page(u => (/refresh_token/.test(u) ? new Promise(r => { go = () => r(res(200, NEW)); }) : Promise.resolve(res(200, '{}'))), 0);
    p.P.whoAmI().catch(() => {}); await tick(); p.P.signOut(); go(); await tick(); check('signed out while a renewal was on its way: stays signed out', [p.token(), p.P.signedIn()], [null, false]);
  }
  {
    let go; const p = page(u => (/refresh_token/.test(u) ? new Promise(r => { go = () => r(res(200, NEW)); }) : Promise.resolve(res(200, '{"access_token":"other","refresh_token":"o1","expires_in":3600}'))), 0);
    p.P.whoAmI().catch(() => {}); await tick(); await p.P.signIn('a@b.c', 'x'); go(); await tick(); check('signed in as someone else meanwhile: theirs stands', p.token(), 'other');
  }
  { const p = page(async u => res(200, /token/.test(u) ? NEW : '{}'), 0); await p.P.whoAmI().catch(() => {}); check('an ordinary renewal', p.token(), 'new'); }
  /* View as: every question is still asked, and no save leaves the page */
  for (const [what, as, role, saves] of [['as an ops manager', 'ops-nyc', 'owner', false], ['as themself', null, 'owner', true], ['someone who isn\'t the owner, with a stray key', 'ops-nyc', 'ops', true]]) {
    const sent = [], row = { user_id: 'u', name: 'Sam Sample', role, active: true, market: 'NYC', markets: ['NYC'] };
    const p = page(async (u, o) => { sent.push((o && o.method || 'GET') + ' ' + String(u).replace('https://db', '')); return res(200, /auth\/v1\/user/.test(u) ? '{"id":"u","email":"s@example.com"}' : /member/.test(u) ? (/rpc\/my_member/.test(u) ? JSON.stringify(row) : JSON.stringify([row])) : '[]'); }, Date.now() + 9e6, as ? [['gvc.viewas', as]] : []);
    const who = await p.P.whoAmI(); sent.length = 0;
    const said = []; for (const [at, o] of [['/rest/v1/changes', { method: 'POST', body: '{}' }], ['/rest/v1/properties?id=eq.1', { method: 'PATCH', body: '{}' }], ['/rest/v1/streeteasy?id=eq.1', { method: 'DELETE' }], ['/rest/v1/rpc/ask_stage', { method: 'POST', body: '{}' }]]) said.push(await p.P.call(at, o).then(() => 'saved', e => e.message));
    const NO = 'You\'re viewing as someone else, so nothing was saved. Go back to your own view first.';
    check('View as, ' + what + ': saves', [!!who.preview, said, sent.length], [!saves, Array(4).fill(saves ? 'saved' : NO), saves ? 4 : 0]);
    sent.length = 0; await p.P.call('/rest/v1/properties?select=id'); await p.P.call('/rest/v1/rpc/my_roster_id', { method: 'POST', body: '{}' }); await p.P.call('/storage/v1/object/sign/photos', { method: 'POST', body: '{}' });
    check('View as, ' + what + ': what only reads is always asked', sent.length, 3);
  }
  console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
