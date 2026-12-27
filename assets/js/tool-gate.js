/* ============================================================
   TOOL GATE — every tool under tools/ is Matt's alone (the printed Cheat
   Sheet excepted). Load this in the head, directly after supabase-config.js:

     <script src="../../assets/js/supabase-config.js"></script>
     <script src="../../assets/js/tool-gate.js"></script>

   It hides the page, asks who is signed in (the workspace session in
   localStorage, same origin) and shows the page only for an active owner.
   Anyone else, or nobody, gets "This tool is Matt's."; a network problem, a
   timeout or a server error gets "Couldn't check your sign-in." and a Reload button

   This is a light gate, not a security boundary: the files stay public on
   GitHub Pages and the data stays behind row level security. Automated
   browsers (navigator.webdriver, which every Playwright run sets, the
   desktop helper's included) and the helper's own build (window.__helperBuild)
   are let through untouched, before anything is hidden or fetched.
   ============================================================ */
(function (global) {
  'use strict';

  if (global.navigator && global.navigator.webdriver === true) return;
  if (global.__helperBuild) return;

  var CFG = global.GVC_SUPABASE;
  var SESSION_KEY = 'gvc.props.session';
  var doc = global.document;
  var state = 'checking';
  global.GVC_TOOL_GATE = { state: function () { return state; } };

  /* where the workspace is, from this script's own address, so the link works
     from tools/<slug>/ and tools/ alike */
  var home = '/workspace/';
  try {
    var src = doc.currentScript && doc.currentScript.src;
    if (src) home = src.replace(/assets\/js\/tool-gate\.js.*$/, 'workspace/');
  } catch (e) { /* keep the default */ }

  var hider = doc.createElement('style');
  hider.textContent = 'html{visibility:hidden}';
  (doc.head || doc.documentElement).appendChild(hider);

  var FETCH_MS = 8000;
  var GATE_MS = 15000;

  function show() {
    state = 'open';
    if (hider.parentNode) hider.parentNode.removeChild(hider);
  }

  /* The refusal and the "couldn't check" line are one full-screen layer,
     #gvc-gate. A permanent rule hides everything else in <body>, so a tool
     script that keeps running (chrome.js prepending its masthead, a dialog,
     a toast) can't show anything behind or beside it. */
  function cover(newState, message, button, why) {
    state = newState;
    if (why) { try { console.warn('tool gate: ' + why); } catch (e) { /* none */ } }
    var rule = doc.createElement('style');
    rule.id = 'gvc-gate-rule';
    rule.textContent = 'body>*:not(#gvc-gate){display:none!important}';
    (doc.head || doc.documentElement).appendChild(rule);
    function draw() {
      var old = doc.getElementById('gvc-gate');
      if (old && old.parentNode) old.parentNode.removeChild(old);
      var g = doc.createElement('div');
      g.id = 'gvc-gate';
      g.setAttribute('style', 'position:fixed;top:0;left:0;right:0;bottom:0;z-index:2147483647;' +
        'display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;' +
        'background:#fff;color:#0e1b2c;font:16px/1.4 system-ui,-apple-system,"Segoe UI",sans-serif;text-align:center');
      var p = doc.createElement('p');
      p.style.margin = '0';
      p.textContent = message;
      g.appendChild(p);
      if (button) {
        var btn = doc.createElement('button');
        btn.type = 'button';
        btn.textContent = 'Reload';
        btn.setAttribute('style', 'font:inherit;padding:8px 18px;border:1px solid #0e1b2c;background:#fff;color:#0e1b2c;cursor:pointer');
        btn.addEventListener('click', function () { global.location.reload(); });
        g.appendChild(btn);
      } else {
        var a = doc.createElement('a');
        a.href = home;
        a.textContent = 'Go to the workspace';
        a.style.color = '#0e1b2c';
        g.appendChild(a);
      }
      doc.body.appendChild(g);
      if (hider.parentNode) hider.parentNode.removeChild(hider);
    }
    if (doc.body) draw();
    else doc.addEventListener('DOMContentLoaded', draw);
  }

  function refuse(why) { cover('refused', "This tool is Matt's.", false, why); }
  function unsure(why) { cover('error', "Couldn't check your sign-in.", true, why); }

  function keepSession(s) {
    var kept = {
      access_token: s.access_token,
      refresh_token: s.refresh_token,
      expires_at: Date.now() + Math.max(0, (s.expires_in || 3600) - 60) * 1000
    };
    try { global.localStorage.setItem(SESSION_KEY, JSON.stringify(kept)); } catch (e) { /* private window */ }
    return kept;
  }

  function stored() {
    var s = null;
    try { s = JSON.parse(global.localStorage.getItem(SESSION_KEY) || 'null'); } catch (e) { s = null; }
    return s;
  }

  /* A fetch that gives up after FETCH_MS. A network error, a timeout and a
     5xx are "trouble" (err.trouble), not an answer; a 4xx is an answer. */
  function ask(url, opts) {
    var ctl = typeof global.AbortController === 'function' ? new global.AbortController() : null;
    var timer = null;
    opts = opts || {};
    if (ctl) { opts.signal = ctl.signal; timer = setTimeout(function () { ctl.abort(); }, FETCH_MS); }
    return fetch(url, opts).then(function (r) {
      if (timer) clearTimeout(timer);
      if (!r.ok) {
        var e = new Error('HTTP ' + r.status);
        e.trouble = r.status >= 500 || r.status === 408 || r.status === 425 || r.status === 429;
        throw e;
      }
      return r.json();
    }, function (err) {
      if (timer) clearTimeout(timer);
      var e = new Error(err && err.name === 'AbortError' ? 'timed out' : ((err && err.message) || 'network error'));
      e.trouble = true;
      throw e;
    });
  }

  /* one refresh at a time across tabs and scripts (property-library.js asks
     for the same lock): the refresh token rotates, so two spends of it would
     sign the person out */
  function locked(fn) {
    var L = global.navigator && global.navigator.locks;
    if (L && typeof L.request === 'function') return L.request('gvc-session-refresh', fn);
    try { return Promise.resolve(fn()); } catch (e) { return Promise.reject(e); }
  }

  function sessionNow() {
    var s = stored();
    if (!s || !s.access_token) return Promise.reject(new Error('nobody signed in'));
    if (Date.now() < s.expires_at) return Promise.resolve(s);
    return locked(function () {
      var n = stored();
      if (!n || !n.access_token) throw new Error('nobody signed in');
      if (Date.now() < n.expires_at) return n;
      if (!n.refresh_token) throw new Error('no refresh token');
      return ask(CFG.url + '/auth/v1/token?grant_type=refresh_token', {
        method: 'POST',
        headers: { apikey: CFG.publishableKey, 'content-type': 'application/json' },
        body: JSON.stringify({ refresh_token: n.refresh_token })
      }).then(function (j) {
        if (!j || !j.access_token) throw new Error('refresh gave no session');
        var now = stored();   // signed out, or in as someone else, while this was on its way: that stands
        if (!now || now.refresh_token !== n.refresh_token) { if (now) return now; throw new Error('nobody signed in'); }
        return keepSession(j);
      });
    });
  }

  function headers(s) {
    return { apikey: CFG.publishableKey, Authorization: 'Bearer ' + s.access_token };
  }

  try {
    if (!CFG || !CFG.url) { refuse('no supabase config'); return; }
    /* the whole check gives up after GATE_MS (a refresh holding the lock, a hung answer): "couldn't check", never a page hidden for ever */
    var decided = false;
    var overall = setTimeout(function () { if (!decided && state === 'checking') { decided = true; unsure('the check took too long'); } }, GATE_MS);
    sessionNow().then(function (s) {
      return ask(CFG.url + '/auth/v1/user', { headers: headers(s) }).then(function (u) {
        if (!u || !u.id) throw new Error('no user');
        return ask(CFG.url + '/rest/v1/members?select=role&user_id=eq.' + encodeURIComponent(u.id) +
          '&active=eq.true', { headers: headers(s) });
      });
    }).then(function (rows) {
      if (decided) return;
      decided = true; clearTimeout(overall);
      var owner = Array.isArray(rows) && rows.some(function (r) { return r && r.role === 'owner'; });
      if (owner) show(); else refuse('');
    }).then(null, function (err) {
      if (decided) return;
      decided = true; clearTimeout(overall);
      if (err && err.trouble) unsure(err.message); else refuse(err && err.message);
    });
  } catch (e) { unsure(e && e.message); }
})(window);
