/* ============================================================
   TOOL GATE — every tool under tools/ is Matt's alone (the printed Cheat
   Sheet excepted). Load this in the head, directly after supabase-config.js:

     <script src="../../assets/js/supabase-config.js"></script>
     <script src="../../assets/js/tool-gate.js"></script>

   It hides the page, asks who is signed in (the workspace session in
   localStorage, same origin) and shows the page only for an active owner.
   Anyone else, nobody, or any network trouble gets "This tool is Matt's."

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

  function show() {
    state = 'open';
    if (hider.parentNode) hider.parentNode.removeChild(hider);
  }

  function refuse(why) {
    state = 'refused';
    if (why) { try { console.warn('tool gate: ' + why); } catch (e) { /* none */ } }
    function draw() {
      var b = doc.body;
      b.textContent = '';
      b.setAttribute('style', 'margin:0;min-height:100vh;display:flex;flex-direction:column;' +
        'align-items:center;justify-content:center;gap:14px;background:#fff;color:#0e1b2c;' +
        'font:16px/1.4 system-ui,-apple-system,"Segoe UI",sans-serif;text-align:center');
      var p = doc.createElement('p');
      p.style.margin = '0';
      p.textContent = "This tool is Matt's.";
      var a = doc.createElement('a');
      a.href = home;
      a.textContent = 'Go to the workspace';
      a.style.color = '#0e1b2c';
      b.appendChild(p);
      b.appendChild(a);
      if (hider.parentNode) hider.parentNode.removeChild(hider);
    }
    if (doc.body) draw();
    else doc.addEventListener('DOMContentLoaded', draw);
  }

  function keepSession(s) {
    var kept = {
      access_token: s.access_token,
      refresh_token: s.refresh_token,
      expires_at: Date.now() + Math.max(0, (s.expires_in || 3600) - 60) * 1000
    };
    try { global.localStorage.setItem(SESSION_KEY, JSON.stringify(kept)); } catch (e) { /* private window */ }
    return kept;
  }

  function json(r) {
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.json();
  }

  function sessionNow() {
    var s = null;
    try { s = JSON.parse(global.localStorage.getItem(SESSION_KEY) || 'null'); } catch (e) { s = null; }
    if (!s || !s.access_token) return Promise.reject(new Error('nobody signed in'));
    if (Date.now() < s.expires_at) return Promise.resolve(s);
    if (!s.refresh_token) return Promise.reject(new Error('no refresh token'));
    return fetch(CFG.url + '/auth/v1/token?grant_type=refresh_token', {
      method: 'POST',
      headers: { apikey: CFG.publishableKey, 'content-type': 'application/json' },
      body: JSON.stringify({ refresh_token: s.refresh_token })
    }).then(json).then(function (j) {
      if (!j || !j.access_token) throw new Error('refresh gave no session');
      return keepSession(j);
    });
  }

  function headers(s) {
    return { apikey: CFG.publishableKey, Authorization: 'Bearer ' + s.access_token };
  }

  try {
    if (!CFG || !CFG.url) { refuse('no supabase config'); return; }
    sessionNow().then(function (s) {
      return fetch(CFG.url + '/auth/v1/user', { headers: headers(s) }).then(json).then(function (u) {
        if (!u || !u.id) throw new Error('no user');
        return fetch(CFG.url + '/rest/v1/members?select=role&user_id=eq.' + encodeURIComponent(u.id) +
          '&active=eq.true', { headers: headers(s) }).then(json);
      });
    }).then(function (rows) {
      var owner = Array.isArray(rows) && rows.some(function (r) { return r && r.role === 'owner'; });
      if (owner) show(); else refuse('');
    }).then(null, function (err) { refuse(err && err.message); });
  } catch (e) { refuse(e && e.message); }
})(window);
