/* node scripts/test-kept-lists.js: the big lists a tab keeps (kept in assets/js/property-library.js): always the list as it
   is now, one person's never shown to another, gone at sign-out. No browser and no network: the page around the file is stood in for. */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const SRC = fs.readFileSync(path.join(__dirname, '..', 'assets', 'js', 'property-library.js'), 'utf8');
let pass = 0, fail = 0;
const check = (name, got, want) => { if (JSON.stringify(got) === JSON.stringify(want)) pass++; else { fail++; console.log('FAIL ' + name + '\n      expected ' + JSON.stringify(want) + '\n      got      ' + JSON.stringify(got)); } };
const jwt = sub => 'h.' + Buffer.from(JSON.stringify({ sub })).toString('base64url') + '.s';
const res = (status, body) => ({ ok: status < 400, status, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)), json: async () => body, headers: { get: () => null } });

/* one tab; its storage outlives a page, as a real tab's does */
function tab(rows, x) {
  x = Object.assign({ log: [], who: 'u1', sees: () => true, full: false }, x || {});
  const local = new Map(), tabStore = new Map(), KEY = 'gvc.props.session';
  const store = (m, cap) => new Proxy({ getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { if (cap && x.full) throw new Error('full'); m.set(k, String(v)); }, removeItem: k => m.delete(k) }, { ownKeys: () => [...m.keys()], getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }) });
  const fetch = async (url, o) => {
    const u = new URL(url); if (x.refused && /token/.test(u.pathname)) return res(400, { error_code: 'refresh_token_not_found', msg: 'no' });
    if (!/\/rest\/v1\/(properties|changes)$/.test(u.pathname)) return res(200, '{}');
    const q = u.searchParams, cols = q.get('select').split(',');
    if (x.down) { x.log.push(['down', 0]); return res(503, { message: 'down' }); }
    if (x.noVersions && cols.includes('xmin')) return res(400, { message: 'column xmin does not exist' });
    let out = rows.filter(r => x.sees(x.who, r));
    if (q.get('id')) { const ids = q.get('id').slice(4, -1).split(','); out = out.filter(r => ids.includes(r.id)); }
    if (/^\/rest\/v1\/changes/.test(u.pathname)) out = out.slice().sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).slice(0, 1000);
    out = out.map(r => Object.fromEntries(cols.map(c => [c, r[c]])));
    x.log.push([q.get('select'), out.length]);
    if (x.during) { const f = x.during; x.during = null; f(); }
    return res(200, JSON.parse(JSON.stringify(out)));
  };
  x.page = () => {
    if (x.gone) local.delete(KEY); else local.set(KEY, JSON.stringify({ access_token: jwt(x.who), refresh_token: 'r', expires_at: x.old ? 0 : Date.now() + 9e8 })); x.log.length = 0;
    const w = { location: { origin: 'https://x', pathname: '/workspace/', search: '', hash: '', assign() {}, reload() {} }, history: { replaceState() {} }, navigator: { onLine: true }, console, atob, Date: x.Date || Date,
      localStorage: store(local), sessionStorage: store(tabStore, true), URLSearchParams, URL, setTimeout: (f, ms) => setTimeout(f, x.quick ? 1 : ms), clearTimeout, AbortController, TextEncoder, crypto: globalThis.crypto, addEventListener() {}, fetch };
    w.GVC_SUPABASE = { url: 'https://db', publishableKey: 'k' }; w.window = w; vm.createContext(w); vm.runInContext(SRC, w); return w.GVC_PROPS;
  };
  x.keys = () => [...tabStore.keys()].filter(k => /^gvc\.kept\./.test(k)).length;
  return x;
}
let v = 0; const row = (id, n) => ({ id, n, xmin: String(++v) }), Q = '/properties?select=id,n&stage=not.is.null';
const make = n => Array.from({ length: n }, (_, i) => row('p' + i, i)), plain = rs => rs.map(r => ({ id: r.id, n: r.n }));

(async () => {
  {
    const rows = make(160), t = tab(rows), read = async () => JSON.stringify(await t.page().kept(Q)) === JSON.stringify(plain(rows));
    check('the first page: the whole list, no version shown', [await read(), t.log], [true, [['id,n,xmin', 160]]]);
    check('the next page: versions only', [await read(), t.log], [true, [['id,xmin', 160]]]);
    Object.assign(rows[3], row('p3', 'new')); rows.push(row('p900', 1)); check('one changed, one new: those two', [await read(), t.log[1]], [true, ['id,n,xmin', 2]]);
    rows.splice(5, 1); check('one deleted, or no longer theirs to see: gone', [await read(), t.log.length], [true, 1]);
    Object.assign(rows[8], row(rows[8].id, 'a')); t.during = () => Object.assign(rows[8], row(rows[8].id, 'b')); check('a save between the two reads is shown, and the next page agrees', [await read(), await read()], [true, true]);
    Object.assign(rows[9], row(rows[9].id, 'a')); t.during = () => rows.splice(9, 1); check('deleted between them: left out', await read(), true);
    for (let i = 20; i < 90; i++) Object.assign(rows[i], row(rows[i].id, 'z')); check('many changed: the whole list', [await read(), t.log[1][1]], [true, rows.length]);
    const P = t.page(), a = await P.kept(Q); a[0].n = 'mine'; check('a page changing its rows never changes the kept ones', (await P.kept(Q))[0].n, rows[0].n);
    t.Date = class extends Date { static now() { return Date.now() + 13 * 3600000; } }; check('half a day later: the whole list', [await t.page().kept(Q).then(r => r.length), t.log[0][0]], [rows.length, 'id,n,xmin']);
  }
  {
    const rows = make(10), t = tab(rows, { sees: (who, r) => who === 'u1' || r.n < 4 }); await t.page().kept(Q);
    t.who = 'u2'; check('someone else in the same tab: their own list, read afresh', [(await t.page().kept(Q)).length, t.log[0][0]], [4, 'id,n,xmin']);
    t.who = 'u1'; check('and the first person back again: all of theirs', (await t.page().kept(Q)).length, 10);
    t.sees = (who, r) => r.n !== 6 && r.n !== 7; check('two listings hidden from them, not a row changed: gone at the next page', [(await t.page().kept(Q)).map(r => r.n), t.log.length], [[0, 1, 2, 3, 4, 5, 8, 9], 1]);
    t.sees = () => false; check('their access taken away altogether: nothing', await t.page().kept(Q), []);
    t.sees = () => true; await t.page().kept(Q); const mine = t.page(); await mine.kept(Q); Object.assign(rows[2], row(rows[2].id, 'saved'));
    check('their own save shows at the next read, on the same page or another', [(await mine.kept(Q))[2].n, (await t.page().kept(Q))[2].n], ['saved', 'saved']);
    const P = t.page(); P.signOut(); check('signing out takes every kept list with it', t.keys(), 0);
    await t.page().kept(Q); t.gone = true; t.page(); check('signed out elsewhere: the next page here clears them', t.keys(), 0); t.gone = false;
    await t.page().kept(Q); t.old = t.refused = true; await t.page().kept(Q).catch(() => {}); check('the server ends the sign-in: they go too', t.keys(), 0); t.old = t.refused = false;
    t.page(); t.during = null; const P2 = t.page(), late = P2.kept(Q); t.during = () => P2.signOut(); await late; check('signed out while a list was on its way: it isn\'t kept', t.keys(), 0);
  }
  {
    const rows = make(10), f = tab(rows, { full: true }); await f.page().kept(Q); check('the tab\'s storage is full: read whole each time', [(await f.page().kept(Q)).length, f.log[0][0], f.keys()], [10, 'id,n,xmin', 0]);
    const w = tab(rows), wp = w.page(); await wp.kept('/properties?select=*'); await wp.kept('/properties?select=id,documents(tool)'); check('every column, or another table\'s rows inside: never kept', [w.keys(), w.log.map(l => l[0])], [0, ['*', 'id,documents(tool)']]);
    const d = tab(rows); await d.page().kept(Q); d.quick = d.down = true; const said = await d.page().kept(Q).then(() => 'rows', e => e.status || 'reach'); check('the database is down: said once its tries are done, not all of them twice', [said !== 'rows', d.log.length], [true, 3]);
    const n = tab(rows, { noVersions: true }); check('no versions to be had: the plain read', [(await n.page().kept(Q)).length, n.log], [10, [['id,n', 10]]]);
  }
  {
    const T0 = Date.parse('2027-01-05T12:00:00Z'), C = '/changes?select=id,at,n&order=at.desc&limit=2000', ch = (id, m) => Object.assign(row(id, m), { at: new Date(T0 + m * 60000).toISOString(), of: 'p' + (Math.abs(m) % 7) });
    const rows = Array.from({ length: 1500 }, (_, i) => ch('c' + i, -i)), t = tab(rows), now = () => rows.filter(r => t.sees(t.who, r)).sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).slice(0, 1000).map(r => ({ id: r.id, at: r.at, n: r.n }));
    const read = async () => JSON.stringify(await t.page().kept(C)) === JSON.stringify(now());
    check('changes, newest first, the server\'s 1,000: read once, then versions only', [await read(), await read(), t.log], [true, true, [['id,xmin', 1000]]]);
    rows.push(ch('n1', 3), ch('n2', -31.5)); rows.splice(9, 1); check('a new one, one saved late with an earlier time, one taken back: in their places', [await read(), t.log[1][1]], [true, 2]);
    t.sees = (who, r) => r.of !== 'p3'; check('a listing hidden from them: its history goes too', [await read(), (await t.page().kept(C)).some(r => Math.abs(r.n) % 7 === 3)], [true, false]);
  }
  console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
