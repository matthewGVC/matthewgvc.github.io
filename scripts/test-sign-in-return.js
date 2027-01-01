/* node scripts/test-sign-in-return.js: a sign-in counts only when this browser asked for it, and signing out ends it everywhere in the
   browser and on the server (assets/js/property-library.js). No browser and no network: the page around the file is stood in for. */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const SRC = fs.readFileSync(process.env.LIB || path.join(__dirname, '..', 'assets', 'js', 'property-library.js'), 'utf8');
let pass = 0, fail = 0;
const check = (name, got, want) => { if (JSON.stringify(got) === JSON.stringify(want)) pass++; else { fail++; console.log('FAIL ' + name + '\n      expected ' + JSON.stringify(want) + '\n      got      ' + JSON.stringify(got)); } };

/* one browser: a localStorage its tabs share, telling the other tabs what changed */
const browser = o => {
  const all = new Map(), tabs = [];
  const store = (map, by) => new Proxy({}, {
    get: (t, k) => k === 'getItem' ? n => { if (o && o.blocked) throw new Error('blocked'); return map.has(n) ? map.get(n) : null; }
      : k === 'setItem' ? (n, v) => { if (o && (o.blocked || o.full)) throw new Error('blocked'); const was = map.get(n); map.set(n, String(v)); if (by && was !== String(v)) tabs.filter(x => x !== by).forEach(x => x.hear({ key: n, newValue: String(v) })); }
      : k === 'removeItem' ? n => { if (o && o.blocked) throw new Error('blocked'); if (map.delete(n) && by) tabs.filter(x => x !== by).forEach(x => x.hear({ key: n, newValue: null })); } : undefined,
    ownKeys: () => { if (o && o.blocked) throw new Error('blocked'); return [...map.keys()]; }, getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true })
  });
  const tab = (url, tabStore) => {
    const u = new URL(url), t = { calls: [], went: null, addr: null, session: tabStore || new Map(), ears: [] };
    t.hear = e => t.ears.forEach(f => f(e)); tabs.push(t);
    const loc = { origin: u.origin, host: u.host, hostname: u.hostname, protocol: u.protocol, pathname: u.pathname, search: u.search, hash: u.hash, href: url, assign: x => { t.went = String(x); }, reload: () => {} };
    const w = { location: loc, history: { replaceState: (a, b, x) => { const n = new URL(x, u.origin); loc.pathname = n.pathname; loc.search = n.search; loc.hash = n.hash; t.addr = x; } }, navigator: {}, console,
      localStorage: store(all, t), sessionStorage: store(t.session), URL, URLSearchParams, setTimeout, clearTimeout, AbortController, TextEncoder, crypto: globalThis.crypto, atob: globalThis.atob, Promise, Date, JSON,
      addEventListener: (k, f) => { if (k === 'storage') t.ears.push(f); },
      fetch: async (x, i) => { t.calls.push([String(x), i || {}]); const say = t.answer || (o && o.answer), j = (say ? await say(String(x), i) : {}), st = j && j.http || 200; return { ok: st < 400, status: st, json: async () => j, text: async () => JSON.stringify(j), headers: { get: () => null } }; },
      GVC_SUPABASE: { url: 'https://db.example', publishableKey: 'k', siteGoogleClient: 'c' } };
    if (o && o.none) { delete w.localStorage; Object.defineProperty(w, 'localStorage', { get() { throw new Error('SecurityError'); } }); }
    w.window = w; w.self = w; w.globalThis = w; vm.createContext(w); vm.runInContext(SRC, w);
    t.P = w.GVC_PROPS; t.loc = loc; t.w = w; w.document = w.document || { documentElement: { style: {} } }; return t;
  };
  o = o || {};
  return { tab, all, set answer(f) { o.answer = f; }, kept: () => { const s = [...all.entries()].map(([k, v]) => { try { return JSON.parse(v).access_token; } catch (e) { return null; } }).filter(Boolean); return s[0] || null; } };
};
const HOME = 'https://matthewgvc.github.io', TOK = a => '#access_token=' + a + '&refresh_token=r' + a + '&expires_in=3600&provider_token=drive-' + a + '&provider_refresh_token=pr-' + a;
const back = t => new URL(t.went).searchParams.get('redirect_to');
const tick = () => new Promise(r => setTimeout(r, 20));

(async () => {
  for (const at of ['/', '/workspace/', '/workspace/job/?p=12-main&x=1', '/tools/showsheet/']) {
    const b = browser(), t = b.tab(HOME + at); t.P.googleSignIn();
    const r = b.tab(back(t) + TOK('me'), t.session); await tick();
    check('Google and back, ' + at + ': signed in, the address as it was, Drive\'s pass kept', [r.P.signedIn(), b.kept(), r.loc.pathname + r.loc.search + r.loc.hash, /drive-me/.test(r.session.get('gvc.drive.web.token')), [...b.all.keys()].some(k => /ask/.test(k))], [true, 'me', at, true, false]);
  }
  {
    const b = browser(), one = b.tab(HOME + '/workspace/'), two = b.tab(HOME + '/workspace/match/'); one.P.googleSignIn(); two.P.googleSignIn();
    const r1 = b.tab(back(one) + TOK('a')), r2 = b.tab(back(two) + TOK('b'));
    check('two tabs asking at once, each finished in a fresh tab', [r1.P.signedIn(), r2.P.signedIn(), b.kept()], [true, true, 'b']);
    const again = b.tab(back(one) + TOK('thief')); check('a mark works once', [b.kept(), again.addr], ['b', '/workspace/']);
  }
  for (const [name, url, end] of [['no mark', '/workspace/' + TOK('thief'), true], ['a made-up mark', '/workspace/?signin=abc' + TOK('thief')], ['an odd mark', '/workspace/?signin=try&p=1' + TOK('thief')]]) {
    const b = browser(), t = b.tab(HOME + '/workspace/'); t.P.googleSignIn(); b.tab(back(t) + TOK('me'), t.session);
    const x = b.tab(HOME + url); await tick();
    check('someone else\'s link, ' + name + ': whoever is signed in stays, nothing is sent or kept, the address is cleaned',
      [b.kept(), x.session.size, x.calls.length, /thief|signin/.test(x.loc.search + x.loc.hash), x.P.googleFailed && x.P.googleFailed()], ['me', 0, 0, false, false]);
    const b2 = browser(), y = b2.tab(HOME + url);
    await tick();
    if (end) check('and signed out: not in, told so, and sent nowhere, or it might never end', [y.went, y.P.signedIn(), b2.kept(), y.session.size, y.calls.length, y.P.googleFailed(), y.loc.hash], [null, false, null, 0, 0, true, '']);
    else check('and signed out: nothing of theirs is kept or sent, and Google is asked who this is', [y.P.signedIn(), b2.kept(), y.session.size, y.calls.length, y.P.googleFailed(), /thief/.test(y.loc.search + y.loc.hash + y.went), /-again$/.test(back(y))], [false, null, 0, 0, false, false, true]);
  }
  {
    // the browser loses all it kept while the person is at Google: Chrome on an iPhone, 2026-12-28
    const b = browser(), t = b.tab(HOME + '/workspace/job/?p=12-main'); t.P.googleSignIn(); b.all.clear();
    const r = b.tab(back(t) + TOK('me')), once = back(r); await tick();
    check('forgotten at Google: that answer is dropped, and Google asked once more for the same page', [r.P.signedIn(), b.kept(), r.calls.length, /^https:\/\/matthewgvc\.github\.io\/workspace\/job\/\?p=12-main&signin=[0-9a-f]{48}-again$/.test(once)], [false, null, 0, true]);
    const ok = b.tab(once + TOK('me')); check('the second answer signs them in, at the address they opened', [ok.P.signedIn(), b.kept(), ok.loc.search, [...b.all.keys()].some(k => /ask/.test(k))], [true, 'me', '?p=12-main', false]);
  }
  {
    const b = browser(), t = b.tab(HOME + '/workspace/'); t.P.googleSignIn(); b.all.clear();
    const r = b.tab(back(t) + TOK('me')); b.all.clear(); const end = b.tab(back(r) + TOK('me')); await tick();
    check('forgotten every time: it stops at the second and says so', [end.went, end.P.signedIn(), b.kept(), end.P.googleFailed(), end.loc.search], [null, false, null, true, '']);
    const thief = b.tab(HOME + '/workspace/?signin=' + '0'.repeat(48) + '-again' + TOK('thief')); await tick();
    check('a stranger\'s link that says it is the second try is no way in', [thief.went, thief.P.signedIn(), b.kept(), thief.calls.length], [null, false, null, 0]);
    end.P.googleSignIn(); check('a press after that starts afresh', [/-again/.test(back(end)), b.tab(back(end) + TOK('me')).P.signedIn()], [false, true]);
    const v = b.tab(HOME + '/workspace/?signin=x' + TOK('thief')); await tick(); check('signed in already: a stranger\'s link sends nobody anywhere', [v.went, b.kept()], [null, 'me']);
  }
  {
    // the site page's own trip keeps its note in the tab
    const at = HOME + '/workspace/site/', state = t => new URL(t.went).searchParams.get('state'), note = s => '#id_token=note&state=' + s;
    const b = browser(), t = b.tab(at); await t.P.googleSignIn(); const lost = b.tab(at + note(state(t))); await tick();
    check('the site page, forgotten at Google: asked once more, nothing sent', [/^[0-9a-f]{48}-again$/.test(state(lost)), lost.calls.length, lost.P.signedIn()], [true, 0, false]);
    const twice = b.tab(at + note(state(lost))); const said = await twice.P.siteReturned().then(() => '', e => e.message); await tick();
    const mine = browser(), m = mine.tab(at); await m.P.googleSignIn(); m.answer = () => ({ access_token: 'me', refresh_token: 'r', expires_in: 3600 }); const inn = mine.tab(at + note(state(m)), m.session); inn.answer = m.answer; await tick(); mine.all.set('gvc.props.session', JSON.stringify({ access_token: 'me', refresh_token: 'r', expires_at: Date.now() + 3e6 }));
    const odd = mine.tab(at + note('strange')); await tick(); check('...and somebody signed in is sent nowhere', [odd.went, mine.kept()], [null, 'me']);
    check('...and only once', [twice.went, said, twice.calls.length], [null, 'Google didn\'t finish signing you in. Try again.', 0]);
  }
  {
    const b = browser(), t = b.tab(HOME + '/workspace/'); t.P.googleSignIn(); const k = [...b.all.keys()].find(x => /ask/.test(x));
    b.all.set(k, String(Date.now() - 50 * 60000)); check('fifty minutes at Google is fine', b.tab(back(t) + TOK('me')).P.signedIn(), true);
    const u = b.tab(HOME + '/workspace/'); b.all.clear(); const v = browser(), w = v.tab(HOME + '/workspace/'); w.P.googleSignIn(); const k2 = [...v.all.keys()].find(x => /ask/.test(x));
    v.all.set(k2, String(Date.now() - 61 * 60000)); check('over an hour isn\'t', v.tab(back(w) + TOK('me')).P.signedIn(), false);
    v.all.set('gvc.signin.ask.old', String(Date.now() - 9e6)); w.P.googleSignIn(); check('old marks are cleared at the next ask', v.all.has('gvc.signin.ask.old'), false); void u;
  }
  {
    const b = browser(), t = b.tab(HOME + '/workspace/?p=1'); t.P.googleSignIn();
    const r = b.tab(back(t).replace('?', '?error=access_denied&error_description=x&') + '#error=access_denied');
    check('Google closed: said once, and the address is the page\'s own', [r.P.signedIn(), r.P.googleFailed(), r.loc.search], [false, true, '?p=1']);
    r.P.googleSignIn(); check('and the next try works', b.tab(back(r) + TOK('me')).P.signedIn(), true);
  }
  {
    const b = browser({ blocked: true }), t = b.tab(HOME + '/workspace/'); t.P.googleSignIn();
    check('a browser that blocks storage still signs in for the page', b.tab(back(t) + TOK('me')).P.signedIn(), true);
  }
  {
    const b = browser(), t = b.tab(HOME + '/workspace/'); t.P.googleSignIn(); const one = b.tab(back(t) + TOK('me'), t.session), two = b.tab(HOME + '/workspace/match/'); await tick();
    two.session.set('gvc.drive.web.token', 'x'); one.session.set('gvc.ws.panel', 'x'); one.calls.length = 0;
    check('a second tab is signed in too', two.P.signedIn(), true);
    one.P.signOut(); await tick();
    const out = one.calls.filter(c => /logout/.test(c[0]));
    check('signing out: this sign-in ended on the server, and nobody else\'s', out.map(c => [c[0], c[1].method, c[1].keepalive, c[1].headers.authorization]), [['https://db.example/auth/v1/logout?scope=local', 'POST', true, 'Bearer me']]);
    check('nothing left in either tab', [one.P.signedIn(), two.P.signedIn(), b.kept(), one.session.size, two.session.size], [false, false, null, 0, 0]);
    one.calls.length = 0; one.P.signOut(); await tick(); check('signed out already: nothing to send', one.calls.length, 0);
    two.P.googleSignIn(); check('the next one is asked which account', new URL(two.went).searchParams.get('prompt'), 'select_account');
    check('and gets in', b.tab(back(two) + TOK('next')).P.signedIn(), true);
  }
  {
    // a tab left open past its hour, then signed out: the server is told with a renewed pass, which is never kept
    const b = browser(), t = b.tab(HOME + '/workspace/'); t.P.googleSignIn(); const p = b.tab(back(t) + TOK('me')); await tick();
    const KEY = [...b.all.keys()].find(k => /props\.session/.test(k)), late = f => { const s = JSON.parse(b.all.get(KEY)); f(s); b.all.set(KEY, JSON.stringify(s)); };
    const old = b.tab(HOME + '/workspace/'); late(s => { s.expires_at = 0; }); old.P.signedIn(); old.answer = x => /grant_type=refresh/.test(x) ? { access_token: 'renewed', refresh_token: 'r3', expires_in: 3600 } : {};
    old.calls.length = 0; await old.P.signOut();
    check('signed out after the pass ran out: renewed, ended on the server, kept nowhere', [old.calls.map(c => [c[0].split('/v1/')[1], (c[1].headers.authorization || '')]), b.kept(), p.P.signedIn()], [[['token?grant_type=refresh_token', ''], ['logout?scope=local', 'Bearer renewed']], null, false]);
  }
  {
    // whether the server heard: said by what it answers, and never by guessing
    const out = async answer => { const b = browser(), t = b.tab(HOME + '/workspace/'); t.P.googleSignIn(); const p = b.tab(back(t) + TOK('me')); await tick(); p.calls.length = 0; p.answer = answer;
      const heard = await p.P.signOut(); return [heard, p.calls.filter(c => /logout/.test(c[0])).map(c => c[1].headers.authorization), p.P.signedIn(), b.kept()]; };
    check('the server heard', await out(() => ({})), [true, ['Bearer me'], false, null]);
    check('the server is in trouble: not heard, and out here all the same', await out(() => ({ http: 500 })), [false, ['Bearer me'], false, null]);
    check('no connection: the same', await out(() => { throw new TypeError('Failed to fetch'); }), [false, ['Bearer me'], false, null]);
    const NO = { http: 403, code: 403, error_code: 'bad_jwt', msg: 'no' }, NEW = { access_token: 'renewed', refresh_token: 'r3', expires_in: 3600 };
    check('the server says it is gone: it was over already', await out(() => ({ http: 403, code: 403, error_code: 'session_not_found', msg: 'no' })), [true, ['Bearer me'], false, null]);
    check('renewed, so it was alive, and refused again: never called ended', await out(x => /logout/.test(x) ? NO : NEW), [false, ['Bearer me', 'Bearer renewed'], false, null]);
    check('a refusal that isn\'t about the sign-in: never called ended', await out(x => /logout/.test(x) ? NO : { http: 401, message: 'Invalid API key' }), [false, ['Bearer me'], false, null]);
    check('refused, and so is a renewal: it was over already', await out(x => /logout/.test(x) ? NO : { http: 400, error_code: 'refresh_token_not_found', msg: 'no' }), [true, ['Bearer me'], false, null]);
    check('refused because this device\'s clock is behind: renewed, and ended', await out((x, i) => !/logout/.test(x) ? { access_token: 'renewed', refresh_token: 'r3', expires_in: 3600 } : i.headers.authorization === 'Bearer me' ? NO : {}), [true, ['Bearer me', 'Bearer renewed'], false, null]);
    check('refused, and the renewal can\'t be reached: not heard', await out(x => /logout/.test(x) ? NO : { http: 503 }), [false, ['Bearer me'], false, null]);
    {
      const b = browser(), t = b.tab(HOME + '/workspace/'); t.P.googleSignIn(); const p = b.tab(back(t) + TOK('me')); await tick(); p.calls.length = 0; p.answer = () => ({ http: 500 });
      const both = [p.P.signOut(), p.P.signOut()]; check('pressed twice: one request, and both are told', [await Promise.all(both), p.calls.length], [[false, false], 1]);
      p.answer = () => ({}); const other = b.tab(HOME + '/workspace/'); other.P.googleSignIn(); b.tab(back(other) + TOK('new')); await tick();
      check('trying again really does, then nothing is left, and whoever signed in since stays in', [await p.P.endRest(), p.calls.map(c => c[1].headers.authorization), await p.P.endRest(), p.calls.length, b.kept()], [true, ['Bearer me', 'Bearer me'], true, 2, 'new']);
    }
    {
      // the pass had run out, its renewal worked and the logout didn't: the next try uses the new pass
      const b = browser(), t = b.tab(HOME + '/workspace/'); t.P.googleSignIn(); b.tab(back(t) + TOK('me')); await tick();
      const KEY = [...b.all.keys()].find(k => /props\.session/.test(k)), s = JSON.parse(b.all.get(KEY)); s.expires_at = 0; b.all.set(KEY, JSON.stringify(s));
      const p = b.tab(HOME + '/workspace/'); p.P.signedIn(); p.calls.length = 0; p.answer = x => /logout/.test(x) ? { http: 500 } : NEW; const first = await p.P.signOut(); p.answer = () => ({});
      check('a renewed pass is used for the next try, and kept nowhere', [first, await p.P.endRest(), p.calls.map(c => c[0].split('/v1/')[1].split('?')[0] + ' ' + (c[1].headers.authorization || '')), b.kept()], [false, true, ['token ', 'logout Bearer renewed', 'logout Bearer renewed'], null]);
    }
    { const b = browser(), t = b.tab(HOME + '/workspace/'); check('nobody signed in: nothing to tell', [await t.P.signOut(), t.calls.length], [true, 0]); }
  }
  {
    // the request never got out, whatever the reason: the next page on this device ends it, by an id that signs nobody in
    const ID = n => '0000000' + n + '-aaaa-4bbb-8ccc-dddddddddddd', JWT = n => 'h.' + Buffer.from(JSON.stringify({ sub: 'me', session_id: ID(n) })).toString('base64url') + '.s', L = 'gvc.signin.left';
    const inAs = async (b, n) => { const t = b.tab(HOME + '/workspace/'); t.P.googleSignIn(); const p = b.tab(back(t) + TOK(JWT(n))); await tick(); p.calls.length = 0; return p; };
    const asked = t => t.calls.filter(c => /end_sign_in/.test(c[0])).map(c => [JSON.parse(c[1].body).p_session, 'authorization' in c[1].headers]);
    const b = browser(), p = await inAs(b, 1); p.answer = () => new Promise(() => {}); p.P.signOut();
    check('out, and nothing answers: the device keeps the id and nothing that signs in', [b.all.get(L), [...b.all.values()].some(v => /h\.|rh\./.test(v))], [JSON.stringify([ID(1)]), false]);
    const next = b.tab(HOME + '/workspace/'); await tick(); check('the next page ends that one, as nobody, and forgets it', [asked(next), b.all.has(L), next.P.signedIn()], [[[ID(1), false]], false, false]);
    check('the id goes nowhere but in the body of that one request: in no address, no header, no title', [...p.calls, ...next.calls].filter(c => (c[0] + JSON.stringify(c[1].headers || {})).indexOf(ID(1)) !== -1 || String(c[1].body || '').indexOf(ID(1)) !== -1 && !/\/rpc\/end_sign_in$/.test(c[0])).map(c => c[0]).concat([p, next].filter(t => (String(t.addr || '') + t.loc.href).indexOf(ID(1)) !== -1)), []);
    const then = b.tab(HOME + '/workspace/'); await tick(); check('...once', asked(then), []);
    const c = browser(), q = await inAs(c, 2); q.answer = () => ({}); await q.P.signOut(); check('heard the first time: nothing is kept', c.all.has(L), false);
    const d = browser(), r = await inAs(d, 3); r.answer = () => ({ http: 500 }); await r.P.signOut(); d.answer = () => ({ http: 503 });
    const sick = d.tab(HOME + '/workspace/'); await tick(); check('the next page isn\'t answered either: kept for the one after', [asked(sick).length, d.all.get(L)], [1, JSON.stringify([ID(3)])]);
    d.answer = null; const other = await inAs(d, 4); check('somebody else signs in here: only the one left behind is ended, and they stay in', [d.all.has(L), other.P.signedIn(), d.kept() === JWT(4)], [false, true, true]);
    const e = browser(); e.all.set(L, JSON.stringify(['x', 7, '', null, '-'.repeat(36), ID(5) + '0', ID(5)])); const odd = e.tab(HOME + '/workspace/'); await tick(); check('what isn\'t an id is never sent', asked(odd), [[ID(5), false]]);
    const g = browser({ answer: x => /end_sign_in/.test(x) ? { http: 404, code: 'PGRST202' } : {} }); g.all.set(L, JSON.stringify([ID(6)])); g.tab(HOME + '/workspace/'); await tick(); check('the database has no such function yet: kept', g.all.get(L), JSON.stringify([ID(6)]));
    // what the Sign out button says when the server couldn't be told: the next time is promised only when the id is really kept
    const says = async (o, token, at) => { const x = browser(o), t = x.tab(HOME + '/workspace/'); t.P.googleSignIn(); let p = x.tab(back(t) + TOK(token)); await tick(); if (at) { p = x.tab(HOME + at); p.P.signedIn(); } p.answer = () => ({ http: 500 }); const said = []; p.w.confirm = m => { said.push(m.split('\n\n')[1]); return false; }; if (o) o.full = true; await p.P.leave(); return said; };
    check('Cancel: what it says is what happens', [await says(null, JWT(7)), await says({}, JWT(8)), await says(null, 'plain', '/workspace/site/')], [['Cancel leaves it for the next time the workspace is opened here. If this device isn\'t yours, tell Matt.'], ['Cancel leaves it there. If this device isn\'t yours, tell Matt.'], ['Cancel leaves it there. If this device isn\'t yours, tell James.']]);
    { // a store with no room until the sign-in itself is off the device: the id still gets in
      const o = {}, x = browser(o), p = await inAs(x, 9); p.answer = () => ({ http: 500 }); const KEY = [...x.all.keys()].find(k => /props\.session/.test(k)); Object.defineProperty(o, 'full', { get: () => x.all.has(KEY) });
      await p.P.signOut(); check('a full store: the sign-in goes first, so its id fits', x.all.get(L), JSON.stringify([ID(9)])); }
    const f = browser(); f.all.set(L, '{'); check('a broken list: the page opens all the same', f.tab(HOME + '/workspace/').P.signedIn(), false);
  }
  {
    // another tab has renewed since, or signed in afresh: what the browser keeps is what is ended
    const b = browser(), t = b.tab(HOME + '/workspace/'); t.P.googleSignIn(); const one = b.tab(back(t) + TOK('a')); await tick();
    const two = b.tab(HOME + '/workspace/'); two.P.googleSignIn(); b.tab(back(two) + TOK('b')); await tick(); one.calls.length = 0; await one.P.signOut();
    check('an older tab signs out: the newer sign-in ends too', one.calls.filter(c => /logout/.test(c[0])).map(c => c[1].headers.authorization).sort(), ['Bearer a', 'Bearer b']);
  }
  {
    const t = browser({ none: true }).tab(HOME + '/workspace/'); try { t.P.googleSignIn(); } catch (e) { /* told below */ }
    check('site data blocked altogether: still goes to Google', /authorize/.test(t.went || ''), true);
  }
  {
    const b = browser(), kept = new Map([['gvc.drive.web.token', 'late']]); b.tab(HOME + '/workspace/', kept);
    check('a Drive pass that landed during a sign-out is dropped when the page opens again', kept.size, 0);
  }
  {
    const b = browser({ full: true }), p = b.tab(HOME + '/workspace/?signin=x' + TOK('thief')); check('a full browser is no way in for a stranger\'s link', p.P.signedIn(), false);
  }
  console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
