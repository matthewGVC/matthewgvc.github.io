/* ============================================================
   PROPERTY LIBRARY — one saved property, shared by the listing builders.

   A property is three things:
     core       the facts every builder wants — address, price, beds, baths…
     documents  one saved document per tool, stored verbatim and handed back
                untouched. A property may have none.
     photos     the shelf: files in a private bucket, deduped by content hash
                and downscaled on the way in.

   Whichever tool an agent opens first creates the property. Nothing here
   knows what a showsheet is — each tool maps its own fields with a small
   adapter (fromCore / toCore) and hands the rest over as an opaque blob.

   Talks to Supabase over plain fetch: eight endpoints do not need an SDK.
   Everything needs the team session, and there is exactly one place that
   attaches it — call().
   ============================================================ */
(function (global) {
  'use strict';

  var CFG = global.GVC_SUPABASE;
  var SESSION_KEY = 'gvc.props.session';
  /* The tools that bind a document to a property. The Buyer Package is
     not one of them: it is a packet handed to any buyer, with no address,
     no price and no comps in it, so it has nothing to save against a
     listing. Any buyer document already in the table is simply left
     alone — put 'buyer' back here and it reappears. */
  var TOOLS = ['showsheet', 'brochure', 'seller'];
  var STATUSES = ['active', 'coming-soon', 'sold', 'archived'];

  var session = null;      // { access_token, refresh_token, expires_at }

  /* ---------------- session ---------------- */

  function loadSession() {
    try {
      var raw = localStorage.getItem(SESSION_KEY);
      session = raw ? JSON.parse(raw) : null;
    } catch (e) { session = null; }
    return session;
  }

  /* isNew: a sign-in that just happened, not a renewed pass. Until the person's place on the team is known (whoReally), every
     other read waits for it (call): on a first sign-in that place is only taken then, and until it is the database shows
     them nothing, so a page opened from a colleague's link said "No job called ..." */
  function keepSession(s, isNew) {
    var unplaced = !!(s && (isNew || (session && session.unplaced)));
    session = s && s.access_token ? {
      access_token: s.access_token,
      refresh_token: s.refresh_token,
      // a minute of slack, so a token never expires mid-request
      expires_at: Date.now() + Math.max(0, (s.expires_in || 3600) - 60) * 1000
    } : null;
    if (unplaced && session) session.unplaced = true;
    return store();
  }

  function store() {
    try {
      if (session) localStorage.setItem(SESSION_KEY, JSON.stringify(session));
      else localStorage.removeItem(SESSION_KEY);
    } catch (e) { /* private window — the session just won't outlive the tab */ }
    return session;
  }

  /* Two kinds of failure a page treats differently (couldntLoad in workspace-shell.js): reach is "nothing answered, or it is
     having trouble", so trying again is the way out; signIn is "there is no session", so signing in is. Only a real refusal
     ends a session: an outage never does, or a minute's trouble would sign out the whole team and leave the office TV on its
     sign-in box until somebody came to type. */
  var CANT_REACH = 'We couldn\'t reach the workspace. Check your connection, then try again.';
  var CANT_SIGN_IN = 'Couldn\'t reach sign-in. Try again.';
  function reachError(msg, slow) { var e = new Error(msg); e.reach = true; if (slow) e.slow = true; return e; }
  function signInError(msg) { var e = new Error(msg); e.signIn = true; return e; }
  /* sign-in's own refusal is an object that says why; a page put in between (a hotel's or an office's network) answers 403 too, and is not one */
  function refusedSession(status, body) { return (status === 400 || status === 401 || status === 403) && !!body && typeof body === 'object' && !!(body.error || body.error_code || body.code || body.msg || body.message); }

  /* one request, its answer read as text: { ok, status, text }. ms: how long it may take to start answering (twice that for
     the rest of a long answer); past it the request is dropped and the error is a slow reachError. */
  function ask(path, opts, ms) {
    var ctl = ms && typeof global.AbortController === 'function' ? new global.AbortController() : null, timer = null;
    var within = function (t) { clearTimeout(timer); if (ctl) timer = setTimeout(function () { ctl.abort(); }, t); };
    var o = Object.assign({}, opts); if (ctl) o.signal = ctl.signal;
    within(ms);
    return fetch(CFG.url + path, o).then(function (r) {
      within(ms * 2);
      return r.status === 204 ? { ok: true, status: 204, text: '' } : r.text().then(function (t) { return { ok: r.ok, status: r.status, text: t }; });
    }).then(function (a) { clearTimeout(timer); return a; }, function (e) {
      clearTimeout(timer);
      throw e && e.name === 'AbortError' ? reachError(CANT_REACH, true) : e;
    });
  }
  function parsed(text) { try { return text ? JSON.parse(text) : null; } catch (e) { return text; } }

  function auth(path, body, timeoutMs) {
    // a refresh that never answers must not hold the session lock forever; an outage may answer with a page, not JSON
    return ask('/auth/v1/' + path, {
      method: 'POST',
      headers: { apikey: CFG.publishableKey, 'content-type': 'application/json' },
      body: JSON.stringify(body)
    }, timeoutMs).then(function (r) {
      var j = parsed(r.text);
      return { ok: r.ok, status: r.status, body: j && typeof j === 'object' ? j : {} };
    }, function (e) { throw e && e.reach ? reachError(CANT_SIGN_IN, true) : e; });
  }

  /* signIn(email, password): a person's own account (workspace v2, D3), or the office TV's own login.
     The email is required: the old shared team password was switched off on 2026-12-14, so an empty
     email is refused in plain words and no request is sent. */
  function signIn(email, password) {
    email = String(email || '').trim();
    if (!email) return Promise.reject(new Error('Enter your email.'));
    if (!password) return Promise.reject(new Error(password === undefined ? 'Enter your email and password.' : 'Enter your password.'));
    me = null; asking = null;
    return auth('token?grant_type=password', { email: email, password: password }, 15000)
      .then(function (r) {
        if (!r.ok || !r.body.access_token) {
          if (r.ok || r.status >= 500) throw reachError(CANT_SIGN_IN);
          throw new Error(r.body.error_description || r.body.msg || 'That password was not accepted.');
        }
        keepSession(r.body, true);
        return true;
      });
  }

  /* CHOOSE holds when it was: another tab hears of a sign-out only when the value changes. After a sign-out Google is asked to show its list of accounts, or it would hand the same one straight back */
  var CHOOSE = 'gvc.signin.choose';
  /* signing out ends it for the whole browser: this sign-in on the server too (nobody else's, and not this person's on another
     device), Google's pass for Drive, and what this tab kept of the page */
  function forgetTab() {
    session = null; me = null; asking = null; forgetKept();
    ['gvc.drive.web.token', 'gvc.ws.panel'].forEach(function (k) { try { global.sessionStorage.removeItem(k); } catch (e) { /* no storage */ } });
  }
  /* Signed out here at once, whatever the server says. Resolves true once the server has ended that sign-in, or false when it couldn't be confirmed in a few
     seconds. What it couldn't end stays in this page's memory alone, and endRest() tries that again, touching nothing else: someone may have signed in since.
     The sign-in's id, which signs nobody in, is kept on the device until then, so a page that never got its request out is finished by the next one (endLeft).
     The request outlives the page (keepalive); only a sign-in whose hour has run out, by the server's clock, needs the page to stay, as it is renewed first */
  var unended = [], LEFT = 'gvc.signin.left', LEFT_MAX = 10;
  function idOf(s) { return String(claims(s).session_id || ''); }
  function left() { try { var l = JSON.parse(global.localStorage.getItem(LEFT) || '[]'); return Array.isArray(l) ? l.filter(function (x) { return /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(x); }) : []; } catch (e) { return []; } }
  function keepLeft(id, on) {
    if (!id) return;
    var l = left().filter(function (x) { return x !== id; }); if (on) l.push(id);
    try { if (l.length) global.localStorage.setItem(LEFT, JSON.stringify(l.slice(-LEFT_MAX))); else global.localStorage.removeItem(LEFT); } catch (e) { /* no storage: this page's own tries are all there is */ }
  }
  /* what an earlier page couldn't end, asked for by id (end_sign_in, migration 0081); only an answer takes it off the list */
  function endLeft() {
    return Promise.all(left().map(function (id) {
      return ask('/rest/v1/rpc/end_sign_in', { method: 'POST', headers: { apikey: CFG.publishableKey, 'content-type': 'application/json' }, body: JSON.stringify({ p_session: id }) }, 8000)
        .then(function (r) { if (r.ok) keepLeft(id, false); }, function () { /* offline: the next page */ });
    }));
  }
  function signOut() {
    var mine = session, kept = loadSession(), ends = [kept || mine];
    if (mine && kept && mine.access_token !== kept.access_token && Date.now() < mine.expires_at) ends.push(mine);   // another tab signed in afresh since
    ends.forEach(function (s) { if (s && s.access_token) { unended.push({ at: s.access_token, rt: s.refresh_token, until: s.expires_at, id: idOf(s) }); } });
    forgetTab(); keepSession(null); unended.forEach(function (s) { keepLeft(s.id, true); });   // after the sign-in is off the device: a full store has room again
    try { global.localStorage.setItem(CHOOSE, String(Date.now())); } catch (e) { /* no storage: Google decides */ }
    return endRest();
  }
  function endRest() {
    return Promise.race([Promise.all(unended.map(function (s) {
      return s.going = s.going || endOnServer(s).then(function (ok) { s.going = null; if (ok) { unended = unended.filter(function (x) { return x !== s; }); keepLeft(s.id, false); } return ok; });   // one that is on its way is waited for, never sent twice
    })), wait(4000)]).then(function (all) { return Array.isArray(all) && all.every(Boolean); });
  }
  var UNHEARD = 'You\'re signed out on this device, but we couldn\'t confirm it with the sign-in service.';
  /* a Sign out button: out, a way to try again if the server couldn't be told, then the page again */
  function leave(again) {
    var back = function () { global.location.reload(); };
    return (again === true ? endRest() : signOut()).catch(function () { return false; }).then(function (heard) {
      if (heard) return back();
      global.document.documentElement.style.visibility = 'hidden';   // what was on the page isn't left showing behind the question
      return wait(60).then(function () { return global.confirm(UNHEARD + ' Check the internet connection, then press OK to try again.\n\nCancel leaves it' + (unended.length && unended.every(function (s) { return s.id && left().indexOf(s.id) !== -1; }) ? ' for the next time the workspace is opened here' : ' there') + '. If this device isn\'t yours, tell ' + (outsiderPage() ? 'James' : 'Matt') + '.') ? leave(true) : back(); });
    });
  }
  function endOnServer(s) {
    var over = function (j) { return /^(session_not_found|session_expired|user_not_found|refresh_token_not_found|refresh_token_already_used)$/.test(String((j && (j.error_code || j.code)) || '')); };   // that sign-in is gone already (Supabase's auth error codes)
    // the server takes this only with a pass that hasn't run out, so one that has is renewed first, and never kept past this page
    var renew = function () {
      return auth('token?grant_type=refresh_token', { refresh_token: s.rt }, 3000).then(function (r) {
        if (r.ok && r.body.access_token) { s.at = r.body.access_token; s.rt = r.body.refresh_token || s.rt; s.until = Date.now() + (+r.body.expires_in || 3600) * 1000; return tell(true); }
        return over(r.body);
      });
    };
    var tell = function (renewed) {
      return ask('/auth/v1/logout?scope=local', { method: 'POST', keepalive: true, headers: { apikey: CFG.publishableKey, authorization: 'Bearer ' + s.at } }, 3000).then(function (r) {
        var j = parsed(r.text);
        if (r.ok || over(j)) return true;
        return !renewed && refusedSession(r.status, j) ? renew() : false;   // refused: this device's clock may be behind, and the pass had run out
      });
    };
    return (Date.now() < s.until ? tell() : renew()).catch(function () { return false; /* offline: signed out here all the same */ });
  }

  /* signed out in another tab of this browser: this one goes too, or it would go on showing and saving until its pass ran out */
  if (typeof global.addEventListener === 'function') global.addEventListener('storage', function (e) {
    if (e.key === CHOOSE && e.newValue) { forgetTab(); global.location.reload(); }
  });

  /* Sign in with Google (overhaul 4b, migration 0020): Supabase sends the person to
     Google and back to this page with the session in the address's #fragment.
     takeGoogleReturn() keeps it and clears the address; whoAmI() then claims the
     person's place on the team (claim_member) the first time. */
  /* Drive comes with it (overhaul 9b, Matt 11-03): read-only Drive is asked for at sign-in, and
     Google's long-lasting permission is kept by the drive-token server function (0022), which
     hands drive-web.js a fresh pass each hour. { consent: true } asks Google to show its page
     again, for when that permission is missing, for the account already signed in. hd keeps Google's list to GVC
     accounts: with only a personal one in the browser it asks for the GVC one, where it used to end on Google's own refusal.
     The site lead's page (workspace/site/, 0041) is for a builder's own person, from outside the team, whom the team's
     Google sign-in turns away. It has one of its own (siteGoogleClient in supabase-config.js), which asks only who they
     are: Google hands the page a signed note of the name and email (an ID token), Supabase checks it and answers with a
     session. Never their Drive, and nothing of Google's is kept. */
  var DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.readonly', GVC_DOMAIN = 'gvcrealestateteam.com';
  function outsiderPage() { return String((global.location && global.location.pathname) || '').indexOf('/workspace/site/') !== -1; }
  /* A sign-in counts only when this browser asked for it. Each trip to Google carries a one-time mark in the address it comes back
     to, remembered here for an hour, one key a trip, so two tabs or an answer opened in another tab are fine. Without storage there
     is nothing to compare, and that sign-in lasts only as long as the page.
     A browser can lose what it kept while the person is at Google (Chrome on an iPhone did, 2026-12-28), so an answer that can't
     be matched is thrown away and the page asks Google once more by itself. AGAIN, in that trip's address and nowhere else, makes
     it the last: it can only stop another try, never let an answer in. An answer with no mark at all is never tried again:
     if addresses came back without theirs, nothing would end it. */
  var ASK = 'gvc.signin.ask.', MARK = 'signin', ASK_MS = 60 * 60 * 1000, AGAIN = '-again';
  function lastTry(s) { return !s || s.slice(-AGAIN.length) === AGAIN; }
  function markTrip() {
    var mark = randomHex(), L;
    try {
      L = global.localStorage;   // blocked, even naming it throws
      Object.keys(L).forEach(function (k) { if (k.indexOf(ASK) === 0 && !(Date.now() - L.getItem(k) < ASK_MS)) L.removeItem(k); });
      L.setItem(ASK + mark, String(Date.now()));
    } catch (e) { /* no storage */ }
    return mark;
  }
  function ourTrip() {
    var mark = new URLSearchParams(global.location.search).get(MARK), L, at;
    try { L = global.localStorage; L.getItem(ASK); } catch (e) { return true; }
    if (!mark) return false;
    if (lastTry(mark)) mark = mark.slice(0, -AGAIN.length);
    at = L.getItem(ASK + mark); L.removeItem(ASK + mark);
    return !!at && Date.now() - at < ASK_MS;
  }
  /* the page's own address: without what Google and Supabase added */
  function plainSearch() {
    var q = new URLSearchParams(global.location.search), n = 0;
    [MARK, 'error', 'error_code', 'error_description'].forEach(function (k) { if (q.has(k)) { q.delete(k); n++; } });
    return n ? (q.toString() ? '?' + q : '') : global.location.search;
  }
  function plainAddress() { try { global.history.replaceState(null, '', global.location.pathname + plainSearch()); } catch (e) { /* the address keeps it */ } }
  function googleSignIn(opts) {
    if (outsiderPage()) return siteSignIn(opts && opts.again);
    var search = plainSearch(), here = global.location.origin + global.location.pathname + (search ? search + '&' : '?') + MARK + '=' + markTrip() + (opts && opts.again ? AGAIN : '');
    var consent = !!(opts && opts.consent), choose = false;
    try { choose = !signedIn() && !!global.localStorage.getItem(CHOOSE); } catch (e) { /* no storage */ }
    global.location.assign(CFG.url + '/auth/v1/authorize?provider=google&scopes=' + encodeURIComponent(DRIVE_SCOPE) +
      '&access_type=offline&hd=' + GVC_DOMAIN + (consent ? '&prompt=consent' : choose ? '&prompt=select_account' : '') +
      (consent && me && me.email ? '&login_hint=' + encodeURIComponent(me.email) : '') + '&redirect_to=' + encodeURIComponent(here));
  }
  /* The site page's trip to Google. The one-time number (nonce) goes to Google hashed and to Supabase as it is, so a note
     made for another visit is refused; the state proves the answer belongs to this tab's own ask. */
  var SITE_ASK = 'gvc.site.ask';
  function randomHex() { return Array.prototype.map.call(global.crypto.getRandomValues(new Uint8Array(24)), function (b) { return ('0' + b.toString(16)).slice(-2); }).join(''); }
  function siteSignIn(again) {
    var ask = { nonce: randomHex(), state: randomHex() + (again === true ? AGAIN : '') };
    return global.crypto.subtle.digest('SHA-256', new TextEncoder().encode(ask.nonce)).then(function (buf) {
      var hashed = Array.prototype.map.call(new Uint8Array(buf), function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
      try { global.sessionStorage.setItem(SITE_ASK, JSON.stringify(ask)); } catch (e) { throw new Error('This browser is blocking what signing in needs. Try another browser.'); }
      global.location.assign('https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({
        client_id: CFG.siteGoogleClient, redirect_uri: global.location.origin + '/workspace/site/', response_type: 'id_token',
        scope: 'openid email profile', nonce: hashed, state: ask.state, prompt: 'select_account' }));
    });
  }
  /* Back from it: resolves null when this isn't a return, true when signed in, and rejects with plain words when it failed */
  function takeSiteReturn(h) {
    var q = new URLSearchParams(h.slice(1)), ask = null;
    if (!q.get('id_token') && !q.get('error')) return Promise.resolve(null);
    try { global.history.replaceState(null, '', global.location.pathname + global.location.search); } catch (e) { /* the address keeps the fragment */ }
    try { ask = JSON.parse(global.sessionStorage.getItem(SITE_ASK) || 'null'); global.sessionStorage.removeItem(SITE_ASK); } catch (e) { /* no storage: refused below */ }
    // forgotten while at Google: asked once more, as googleSignIn's return is
    if (q.get('id_token') && !(ask && q.get('state') === ask.state) && !lastTry(q.get('state')) && !signedIn()) return siteSignIn(true).then(function () { return new Promise(function () { /* leaving for Google */ }); });
    if (!ask || !q.get('id_token') || q.get('state') !== ask.state) return Promise.reject(new Error('Google didn\'t finish signing you in. Try again.'));
    return auth('token?grant_type=id_token', { provider: 'google', id_token: q.get('id_token'), nonce: ask.nonce }, 15000).catch(function () { return { ok: false }; }).then(function (r) {
      if (!r.ok || !r.body.access_token) throw new Error('We couldn\'t sign you in just now. Try again, or ask James.');
      me = null; asking = null; keepSession(r.body, true); return true;
    });
  }
  /* is this tab's session the one the browser keeps? another tab may have signed out, or in as someone else, since */
  function stillKept() {
    try { return (JSON.parse(localStorage.getItem(SESSION_KEY)) || {}).access_token === session.access_token; } catch (e) { return false; }
  }
  function driveToken(body, access) {
    return fetch(CFG.url + '/functions/v1/drive-token', { method: 'POST',
      headers: { apikey: CFG.publishableKey, authorization: 'Bearer ' + access, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  }
  /* Google closed or refused: Supabase comes back to the page with error=... in both the search and the fragment. The page's
     own address is put back, and the sign-in box says so once (the shell opens it) to someone who isn't signed in. */
  var googleSaid = '';
  function takeGoogleError(h) {
    if (!/[#&]error=/.test(h)) return;
    plainAddress();
    if (!signedIn()) googleSaid = 'Google didn\'t finish signing you in. Try again.';
  }
  function googleFailed() { return !!googleSaid; }
  var siteReturn = Promise.resolve(null);
  function siteReturned() { return siteReturn; }
  function takeGoogleReturn() {
    var h = String((global.location && global.location.hash) || '');
    if (outsiderPage()) { siteReturn = takeSiteReturn(h); siteReturn.catch(function () { /* the page says it (siteReturned) */ }); return false; }
    if (h.indexOf('access_token=') === -1) { takeGoogleError(h); return false; }
    var q = new URLSearchParams(h.slice(1));
    if (!q.get('access_token') || !q.get('refresh_token')) return false;
    if (!ourTrip()) {   // whoever is signed in stays signed in; anyone else goes to Google once more, then is asked to
      var last = lastTry(new URLSearchParams(global.location.search).get(MARK));
      plainAddress();
      if (signedIn()) return false;
      if (last) googleSaid = 'We couldn\'t finish signing you in. Sign in again, and ask Matt if it keeps happening.';
      else googleSignIn({ again: true });
      return false;
    }
    keepSession({ access_token: q.get('access_token'), refresh_token: q.get('refresh_token'), expires_in: +q.get('expires_in') || 3600 }, true);
    try { global.localStorage.removeItem(CHOOSE); } catch (e) { /* no storage */ }
    // Drive's pass for this hour, and the long-lasting permission for the server to keep
    if (q.get('provider_token')) {
      try { global.sessionStorage.setItem('gvc.drive.web.token', JSON.stringify({ value: q.get('provider_token'), until: Date.now() + 3500 * 1000 })); } catch (e) { /* this tab only */ }
    }
    // the server keeps it only for someone on the team, so a first sign-in's waits until their place is made
    if (q.get('provider_refresh_token')) Promise.resolve().then(whoReally).catch(function () { /* the server decides */ })
      .then(function () { return driveToken({ action: 'store', refresh_token: q.get('provider_refresh_token') }, q.get('access_token')); })
      .catch(function () { /* asked again next time */ });
    plainAddress();
    return true;
  }
  // a Drive pass that landed while its person was signing out is nobody's now
  try { if (!signedIn()) global.sessionStorage.removeItem('gvc.drive.web.token'); } catch (e) { /* no storage */ }
  try { takeGoogleReturn(); } catch (e) { /* not a page */ }
  endLeft();

  /* Who is signed in: { email, name, initials, role } from the members table
     (migration 0004). For an account that isn't a member yet, the email
     stands in for the name and role is null. When the members table can't be
     read (a network blip, or before that table exists) the same stand-in comes
     back with checkFailed: true, so a page can tell "not on the team list"
     from "couldn't check"; that answer isn't kept, the next ask reads again. */
  var me = null, asking = null;   // asking: one question at a time, however many parts of the page want to know
  /* "View as" (who-sees.js PREVIEWS): only for the owner, only on a workspace page (never the office TV or a tool), and only
     while this tab's session says so. The answer is a NEW object with the previewed person's name, role and markets; the
     owner's own email stays (Drive links open as them), preview: true marks it, and real holds who is truly signed in. */
  var VIEW_AS = 'gvc.viewas';
  function viewAs(who) {
    try {
      if (!who || who.checkFailed || who.role !== 'owner') return who;
      var path = String((global.location && global.location.pathname) || '');
      if (path.indexOf('/workspace/') === -1 || path.indexOf('/workspace/tv/') !== -1) return who;
      var key = global.sessionStorage.getItem(VIEW_AS);
      var p = key && ((global.GVC_SEES && global.GVC_SEES.PREVIEWS) || []).filter(function (x) { return x.key === key; })[0];
      if (!p) return who;
      return Object.assign({}, p.who, { email: who.email, preview: true, previewKey: p.key, previewNote: p.note, real: { name: who.name, initials: who.initials, role: who.role } });
    } catch (e) { return who; }
  }
  /* the name to stamp on anything saved: the person truly signed in, never the one being viewed as */
  function realName(w) { return w ? (w.real ? w.real.name : w.name) || null : null; }
  function whoAmI() { return whoReally().then(viewAs); }
  function whoReally() {
    if (me) return Promise.resolve(me);
    if (asking) return asking;
    var mine = asking = askWho().then(function (who) {
      if (asking === mine) {
        asking = null;
        if (!who.checkFailed) me = who;
        if (who.role && session && session.unplaced) { delete session.unplaced; if (stillKept()) store(); }
      }
      return who;
    }, function (e) { if (asking === mine) asking = null; throw e; });
    return mine;
  }
  function askWho() {
    return fresh().then(askUser).then(function (u) {
      var fallback = { email: u.email, name: u.email, initials: (String(u.email || '').split('@')[0].replace(/[^a-z]/gi, '').slice(0, 2) || '?').toUpperCase(), role: null };
      // the claim refused is an answer (not on the list); the claim not answered isn't
      var unplaced = function (e) { return e && e.status && e.status < 500 ? fallback : Object.assign({}, fallback, { checkFailed: true }); };
      var read = function () { return rest('/members?user_id=eq.' + encodeURIComponent(u.id) + '&select=name,initials,role,market,markets'); };
      var asWho = function (m) { return { email: u.email, name: m.name, initials: m.initials, role: m.role, market: m.market || null, markets: m.markets && m.markets.length ? m.markets : null }; };
      return read()
        .then(function (rows) {
          if (rows && rows[0]) return asWho(rows[0]);
          // a first Google sign-in: take the person's place on the team (0020), then read again
          return call('/rest/v1/rpc/claim_member', { method: 'POST', body: '{}' }).then(function (r) {
            if (!r) return fallback;
            // a site lead (0041) cannot read the members table: the database hands them their own row through my_member()
            return read().then(function (again) {
              if (again && again[0]) return asWho(again[0]);
              return call('/rest/v1/rpc/my_member', { method: 'POST', body: '{}' }).then(function (mine) { return mine && mine[0] ? asWho(mine[0]) : fallback; }, unplaced);
            });
          }, unplaced);
        }, function () { return Object.assign({}, fallback, { checkFailed: true }); });
    });
  }
  /* whose session is this? An outage is never "nobody": it fails, so no page says "not on the team list". A refusal is asked
     once more with a renewed pass (a computer whose clock is out holds one that ran out unnoticed); fresh() ends the session
     if the renewal is refused too. */
  function askUser(s, again) {
    return ask('/auth/v1/user', { headers: { apikey: CFG.publishableKey, authorization: 'Bearer ' + s.access_token } }, 8000).then(function (r) {
      var u = parsed(r.text);
      if (r.ok && u && u.id) return u;
      if (again !== true && refusedSession(r.status, u)) return renew(s).then(function (n) { return askUser(n, true); });
      throw reachError('Couldn\'t check your account just now. Try again.');
    });
  }

  /* The one sign-in box every page uses. The team signs in with Google and has no passwords, so Google is the one button; the
     password form waits behind a quiet link. { password: true } is the office TV's: its own login, the form straight away, no Google.
     Resolves true when signed in, false when cancelled. The email is remembered on this device. */
  var EMAIL_KEY = 'gvc.signin.email';
  function askSignIn(reason, opts) {
    if (signedIn()) return Promise.resolve(true);
    if (outsiderPage()) return siteSignIn().then(function () { return false; }, function () { return false; });   // no team email box here: straight to Google
    var doc = global.document, office = !!(opts && opts.password);
    var FIELD = 'font:inherit;font-size:16px;min-height:44px;box-sizing:border-box;padding:9px 10px;border:1px solid var(--rule,#c9c4b8);border-radius:6px;background:#fff;color:inherit';   // 16px: an iPhone zooms into anything smaller
    var BTN = 'font:700 15px/1.2 var(--sans,system-ui,sans-serif);min-height:44px;padding:0 18px;border-radius:999px;cursor:pointer;';
    var MAIN = BTN + 'border:1px solid var(--ink,#00273a);background:var(--ink,#00273a);color:var(--paper,#f4f1ea)';
    var QUIET = BTN + 'border:0;background:none;color:var(--ink-soft,#4a5a63);font-weight:400;font-size:13.5px';
    return new Promise(function (resolve) {
      var d = doc.createElement('dialog');
      d.className = 'gvc-signin';
      d.setAttribute('aria-labelledby', 'gvcSigninH');
      d.style.cssText = 'margin:auto;border:1px solid var(--rule,#c9c4b8);border-radius:10px;padding:22px 24px;max-width:360px;width:calc(100% - 32px);' +
        'background:var(--paper,#f4f1ea);color:var(--ink,#00273a);font:15px/1.45 var(--sans,system-ui,sans-serif)';
      d.innerHTML =
        '<div style="display:grid;gap:12px">' +
          '<h2 id="gvcSigninH" style="margin:0;font:400 22px/1.2 var(--serif,Georgia,serif)">Sign in to GVC Workspace</h2>' +
          '<p class="gvc-signin-why" style="margin:0;color:var(--ink-soft,#4a5a63);font-size:13.5px"></p>' +
          (office ? '' : '<button type="button" class="gvc-signin-google" style="' + MAIN + '">Sign in with Google</button>') +
          '<form method="dialog" class="gvc-signin-pw" style="display:grid;gap:12px"' + (office ? '' : ' hidden') + '>' +
            '<label style="display:grid;gap:4px;font-size:13px">Email<input type="email" name="email" autocomplete="username" style="' + FIELD + '"></label>' +
            '<label style="display:grid;gap:4px;font-size:13px">Password<input type="password" name="password" autocomplete="current-password" required style="' + FIELD + '"></label>' +
            '<button type="submit" style="' + MAIN + '">Sign in</button>' +
          '</form>' +
          '<p class="gvc-signin-msg" role="alert" style="margin:0;color:var(--danger,#9b2c2c);font-size:13.5px"></p>' +
          '<div style="display:flex;gap:10px;justify-content:space-between;margin:0 -18px -10px">' +
            (office ? '<span></span>' : '<button type="button" class="gvc-signin-usepw" style="' + QUIET + '">Use a password instead</button>') +
            '<button type="button" value="cancel" style="' + QUIET + '">Cancel</button>' +
          '</div>' +
        '</div>';
      d.querySelector('.gvc-signin-why').textContent = (reason || 'Sign in to open the workspace.') + (office ? '' : ' Use your @' + GVC_DOMAIN + ' account, not your Elliman email.');   // most of the team also has an Elliman email
      var form = d.querySelector('form'), email = d.querySelector('input[name=email]'), pw = d.querySelector('input[name=password]');
      var google = d.querySelector('.gvc-signin-google'), usePw = d.querySelector('.gvc-signin-usepw');
      var msg = d.querySelector('.gvc-signin-msg');
      try { email.value = global.localStorage.getItem(EMAIL_KEY) || ''; } catch (e) { /* no storage */ }
      if (!office && googleSaid) { var said = googleSaid; googleSaid = ''; setTimeout(function () { msg.textContent = said; }, 0); }   // after the box is open, so a screen reader says it
      if (form.hidden) form.style.display = 'none';
      var toForm = function () { (email.value ? pw : email).focus(); };
      var done = function (ok) { d.close(); d.remove(); resolve(ok); };
      d.querySelector('button[value=cancel]').addEventListener('click', function () { done(false); });
      if (google) google.addEventListener('click', function () { msg.textContent = 'Opening Google…'; googleSignIn(); });
      if (usePw) usePw.addEventListener('click', function () { form.hidden = false; form.style.display = 'grid'; usePw.style.visibility = 'hidden'; msg.textContent = ''; toForm(); });
      d.addEventListener('cancel', function (e) { e.preventDefault(); done(false); });
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        msg.textContent = 'Signing in…';
        signIn(email.value, pw.value).then(function () {
          try { if (email.value.trim()) global.localStorage.setItem(EMAIL_KEY, email.value.trim()); } catch (x) { /* no storage */ }
          done(true);
        }, function (err) {
          msg.textContent = /invalid login/i.test(err.message) ? 'That email and password didn\'t work.' + (office ? '' : ' On the GVC team? Use Sign in with Google.') : err.message;
          pw.select();
        });
      });
      doc.body.appendChild(d);
      d.showModal();
      if (google) google.focus(); else toForm();
    });
  }

  function signedIn() { return !!(session || loadSession()); }

  /* Refresh rather than ask for the password again. Only a refusal means the session is genuinely gone; an outage, a busy
     answer or a page that isn't sign-in's at all keeps it, and the next ask tries again. */
  var renewing = null;
  function fresh() {
    if (!session) loadSession();
    if (!session) return Promise.reject(signInError('Sign in to open the workspace.'));
    if (Date.now() < session.expires_at) return Promise.resolve(session);
    /* The refresh token rotates, so two spends of it (another tab, or
       tool-gate.js) would sign the person out. One Web Lock covers every
       refresh; inside it, a session another tab already renewed is used as is. */
    if (renewing) return renewing;   // one renewal for everything this page is asking, or in an outage each would wait its own turn
    var done = function () { renewing = null; };
    renewing = locked(function () {
      loadSession();
      if (!session) throw signInError('You were signed out. Sign in again.');
      if (Date.now() < session.expires_at) return session;
      var spent = session.refresh_token;
      return auth('token?grant_type=refresh_token', { refresh_token: spent }, 8000)
        .then(function (r) {
          // signed out, or in as someone else, while this was on its way: that stands (read again: another tab's word may not be here yet)
          loadSession();
          if (!session || session.refresh_token !== spent) { if (session) return session; throw signInError('You were signed out. Sign in again.'); }
          if (r.ok && r.body.access_token) return keepSession(r.body);
          if (!refusedSession(r.status, r.body)) throw reachError(CANT_SIGN_IN);
          keepSession(null); forgetKept();
          throw signInError('You were signed out. Sign in again.');
        });
    });
    renewing.then(done, done);
    return renewing;
  }
  /* a pass the server refused: renew it now, or take the newer one another tab already has */
  function renew(s) {
    if (session && session.access_token === s.access_token) {
      if (stillKept()) { session.expires_at = 0; store(); } else session = null;   // fresh() reads what is kept
    }
    return fresh();
  }

  function locked(fn) {
    var L = global.navigator && global.navigator.locks;
    if (L && typeof L.request === 'function') return L.request('gvc-session-refresh', fn);
    return new Promise(function (res) { res(fn()); });
  }

  /* ---------------- one place that talks to the API ---------------- */

  /* Supabase restarts the database now and then, and a request that lands in
     the gap comes back as a 5xx ("The connection to the database timed
     out"). Reads are safe to repeat, so they wait and try again before
     giving up; writes are not, so they fail at once and the agent decides. */
  var RETRY_WAITS = [1500, 4000];
  var PLACING = /^\/rest\/v1\/(members\?|rpc\/(claim_member|my_member)$)/;   // what finding someone's place asks: these never wait for it

  var READ_MS = 15000;   // a read that hasn't started to answer by then won't: say so, never loading shapes for ever
  var READS_BY_POST = /^\/rest\/v1\/rpc\/(tv_board|site_board|my_roster_id|lead_door_names|contract_price|asks_of|asks_word|asks_tasks)$/;   // questions asked as a POST: they change nothing

  /* a development read by an agent or the shared sign-in comes from dev_projects_seen (0101): the same row without the steps for buying the land and
     setting up the company, which the table itself doesn't give them. Everyone else reads the table. Somebody whose place on the team can't be read just
     now gets the cleaned copy too: it is the whole row for the people who may see it. A save always goes to the table. */
  var DEVS = /^\/rest\/v1\/dev_projects(?=\?)/;
  function devsFor(path) {
    var clean = path.replace(DEVS, '/rest/v1/dev_projects_seen');
    return whoReally().then(function (w) { return w.role && !w.checkFailed && w.role !== 'team' && w.role !== 'shared' ? path : clean; }, function () { return clean; });
  }

  /* what a page reads of a development's name is spelled as the team spells it (GVC_WORDS.named: "Le Rêve"). The records keep the plain spelling, which Asana,
     Drive and Elliman are matched by, so this is the one place a page's rows are given the other. A form that
     saves a name it read asks for it `asStored` */
  var NAMED = /^\/rest\/v1\/(dev_projects(_seen)?|dev_pipeline|dev_asks|dev_requests|piece_asks|rpc\/(tv_board|site_board|lead_door_names|ask_dev|ask_piece))(?=[?]|$)/;
  function spelled(path, data, opts) {
    var W = global.GVC_WORDS, m = NAMED.exec(path);
    if (!m || (opts && opts.asStored) || !W || !W.named || !data || typeof data !== 'object') return data;
    var keys = m[1] === 'dev_pipeline' ? ['label', 'name'] : ['label', 'job_name'];
    var row = function (r) { if (r && typeof r === 'object') keys.forEach(function (k) { if (typeof r[k] === 'string') r[k] = W.named(r[k]); }); };
    if (Array.isArray(data)) data.forEach(row);
    else { row(data); Object.keys(data).forEach(function (k) { if (Array.isArray(data[k])) data[k].forEach(row); }); }   // an office screen's and TJ's page's lists
    return data;
  }

  function wait(ms) { return new Promise(function (res) { setTimeout(res, ms); }); }

  function call(path, opts, attempt) {
    opts = opts || {};
    attempt = attempt || 0;
    var reading = !opts.method || opts.method === 'GET';
    var canRetry = function () { return reading && attempt < RETRY_WAITS.length; };
    var retry = function () {
      return wait(RETRY_WAITS[attempt]).then(function () { return call(path, opts, attempt + 1); });
    };

    return fresh().then(function (s) {
      if (!s.unplaced || PLACING.test(path)) return s;
      return whoReally().then(function () { return s; }, function () { return s; });
    }).then(function (s) {
      return reading && DEVS.test(path) ? devsFor(path).then(function (p) { return [s, p]; }) : [s, path];
    }).then(function (sp) {
      var s = sp[0], at = sp[1], headers = {
        apikey: CFG.publishableKey,
        authorization: 'Bearer ' + s.access_token
      };
      if (opts.json !== false) headers['content-type'] = 'application/json';
      if (opts.prefer) headers.prefer = opts.prefer;
      if (opts.contentType) headers['content-type'] = opts.contentType;
      opts.sent = navigator.onLine !== false;   // from here a lost answer may still have been saved; before it, or offline, nothing has gone out

      return ask(at, {
        method: opts.method || 'GET',
        headers: headers,
        body: opts.body
      }, reading || PLACING.test(path) || READS_BY_POST.test(path) ? READ_MS : 0);
    }).then(function (r) {
      if (r.status === 204) return null;
      if (r.status >= 500 && canRetry()) return retry();
      var data = parsed(r.text);
      if (!r.ok) throw apiError(r.status, data);
      return spelled(path, data, opts);
    }, function (e) {
      var unsent = function (x) { if (!opts.sent) x.unsent = true; return x; };   // a form then says it wasn't sent, never that it may have been
      if (e && e.signIn) throw unsent(e);
      if (navigator.onLine === false) throw unsent(reachError('You\'re offline. Connect to the internet, then try again.'));
      var dropped = e instanceof TypeError;   // the browser's own "Failed to fetch", never shown
      if ((dropped || (e && e.reach && !e.slow)) && canRetry()) return retry();
      throw unsent(dropped ? reachError(CANT_REACH) : e);
    });
  }

  /* Postgres speaks in constraint names; agents should not have to. */
  function apiError(status, data) {
    var msg = (data && (data.message || data.msg || data.error)) || ('Request failed (' + status + ')');
    if (status === 409) msg = 'A property already exists at that address.';
    if (/violates check constraint/.test(msg)) msg = 'That value is not one the workspace accepts.';
    if (status >= 500) msg = 'The workspace isn\'t answering right now. It\'s usually back within a minute, so try again shortly.';
    var e = new Error(msg);
    e.status = status;
    if (data && data.hint) e.hint = data.hint;
    return e;
  }

  var rest = function (path, opts) { return call('/rest/v1' + path, opts); };

  /* ---------------- the big lists, kept in this tab ---------------- */

  /* A page opened again asks for what changed, not for every listing again (the database's monthly traffic, 2026-12-28).
     kept('/properties?select=…')  each row's id and version (xmin: new at every write, whoever makes it), then the rows whose version is
                                   new. The answer is the list as it is now, only what this person may see, in the order asked for.
     The rows sit in this tab's own storage under the person's id and go with it, at sign-out too. Whatever goes wrong, the plain
     read is made instead. The path names its columns and has no offset. */
  var KEPT = 'gvc.kept.', KEPT_FOR = 12 * 3600 * 1000;
  function claims(s) { try { return JSON.parse(global.atob(s.access_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))) || {}; } catch (e) { return {}; } }   // what a sign-in's pass says of itself
  function whoIs(s) { return claims(s).sub || ''; }
  function keptAt(path) { return fresh().then(function (s) { var id = whoIs(s); return id ? KEPT + id + '.' + path : ''; }); }
  function readKept(k) {
    try { var x = JSON.parse(global.sessionStorage.getItem(k)); return x && Array.isArray(x.rows) && Math.abs(Date.now() - x.at) < KEPT_FOR ? x : null; } catch (e) { return null; }
  }
  function writeKept(k, x) {
    if (!session) return;   // signed out while it was read
    try { global.sessionStorage.setItem(k, JSON.stringify(x)); } catch (e) { try { global.sessionStorage.removeItem(k); } catch (e2) { /* no storage */ } }
  }
  function forgetKept() {
    try { Object.keys(global.sessionStorage).filter(function (k) { return k.indexOf(KEPT) === 0; }).forEach(function (k) { global.sessionStorage.removeItem(k); }); } catch (e) { /* no storage */ }
  }
  var bare = function (r) { var c = Object.assign({}, r); delete c.xmin; return c; };
  var picks = function (path, cols) { return path.replace(/([?&]select=)([^&]*)/, function (m, a, b) { return a + (cols || b) + ',xmin'; }); };
  if (!signedIn()) forgetKept();   // signed out since, from another tab or on the server
  function kept(path) {
    if (/[?&]select=([^&]*(\(|%28)|\*)/i.test(path)) return rest(path);   // another table's rows inside, or every column: a row's version doesn't speak for those
    return keptAt(path).then(function (k) {
      if (!k) return rest(path);   // nobody's name on the pass: nothing is kept
      var had = readKept(k);
      var whole = function () {
        return rest(picks(path)).then(function (rows) {
          rows = rows || [];
          if (rows.every(function (r) { return r.id && r.xmin; })) writeKept(k, { at: Date.now(), rows: rows });
          return rows.map(bare);
        });
      };
      if (!had) return whole();
      return rest(picks(path, 'id')).then(function (now) {
        var old = {}, by = {};
        had.rows.forEach(function (r) { old[r.id] = r; });
        var news = now.filter(function (r) { return !old[r.id] || old[r.id].xmin !== r.xmin; }).map(function (r) { return r.id; });
        if (news.length > 60 || news.length * 2 > now.length + 1) return whole();
        return (news.length ? rest(picks(path) + '&id=in.(' + news.map(encodeURIComponent).join(',') + ')') : Promise.resolve([])).then(function (got) {
          got.forEach(function (r) { by[r.id] = r; });
          var isNew = {}; news.forEach(function (id) { isNew[id] = true; });
          var rows = now.map(function (r) { return isNew[r.id] ? by[r.id] : old[r.id]; }).filter(Boolean);   // gone between the two reads: left out
          writeKept(k, { at: had.at, rows: rows });
          return rows.map(bare);
        });
      });
    }).catch(function (e) { if (e && (e.signIn || e.reach || e.status >= 500)) throw e; return rest(path); });   // the database is in trouble: call() has tried again already
  }

  /* what the Overview, Listings and Errors draw: one wording, so the three share one kept copy. The server gives 1,000 changes at most */
  function allListings() { return kept('/properties?select=id,slug,label,core,kind,market,stage,stage_source,de,de_status,de_stage,de_listing_id,dev_project_id,drive_folder,folder_state,scan,photo_order,asana_gid,asana,milestones,match,version,place_id,side,created_at&stage=not.is.null'); }
  function latestChanges() { return kept('/changes?select=id,property_id,pitch_id,dev_project_id,at,field,old_value,new_value,note,source&order=at.desc&limit=2000'); }

  /* ---------------- properties ---------------- */

  /* ---------------- address and unit ---------------- */

  /* A unit is part of the address in the library — one address is one property
     — but every builder keeps it in its own field, so it is joined on the way
     out and split on the way back.

     unitDisplay() and splitUnit() are inverses. They have to be: whatever one
     writes, the other must be able to read, or a unit disappears off the sheet
     on the next load. That pairing was broken for years — unitDisplay() wrote
     "Residence 4B" and splitUnit() could not parse it — so the two are defined
     together here and tested against each other. */

  function unitDisplay(unit) {
    var u = String(unit || '').trim();
    if (!u) return '';
    return /^[\w-]{1,7}$/.test(u) ? 'Residence ' + u : u;
  }

  /* Words that make the tail of an address line a unit rather than a town.
     "residence" leads the list because unitDisplay() puts it there. The list
     is deliberately closed: "Sea Bright, NJ" is a town, not apartment NJ. */
  var UNIT_WORD = /^(?:residence|apartment|apt\.?|unit|suite|ste\.?|penthouse|ph)$/i;

  function looksLikeUnit(tail) {
    if (/^#\s*[\w-]+$/.test(tail)) return true;        // #7
    if (/^[0-9]+[A-Za-z]?$/.test(tail)) return true;   // 12, 4B
    var m = tail.match(/^([A-Za-z.]+)\s*([\w-]*)$/);   // Residence 4B, Apt. 3, PH C
    return !!(m && UNIT_WORD.test(m[1]));
  }

  /* "Residence 4B" was written by unitDisplay(); hand back the "4B" it started
     as, so a round trip does not accumulate the word. Every other spelling is
     what the agent typed and is returned untouched. */
  function stripUnitWord(tail) {
    var m = tail.match(/^residence\s+(.+)$/i);
    return m ? m[1].trim() : tail;
  }

  function splitUnit(full) {
    var s = String(full || '').trim();
    var at = s.lastIndexOf(',');
    if (at === -1) return { address: s, unit: '' };
    var head = s.slice(0, at).trim();
    var tail = s.slice(at + 1).trim();
    if (!head || !tail || !looksLikeUnit(tail)) return { address: s, unit: '' };
    return { address: head, unit: stripUnitWord(tail) };
  }

  function joinUnit(address, unit) {
    var a = String(address || '').trim();
    var u = String(unit || '').trim();
    // the address may already end with the unit ("1050 Fifth Avenue, Apt. 2E"): don't add it twice.
    // Only at the end: the E in "200 E Boca Raton Rd" is not Le Reve's unit E
    if (u && new RegExp('(^|[^A-Za-z0-9])' + u.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$', 'i').test(a)) return a;
    return [a, u && unitDisplay(u)].filter(Boolean).join(', ');
  }

  /* One place decides what a record means, so three builders cannot disagree:
     trust core.unit when it is there, otherwise read the joined line an older
     record still carries. */
  function unitOf(core) {
    core = core || {};
    var u = String(core.unit || '').trim();
    if (u) return { address: String(core.address || '').trim(), unit: u };
    return splitUnit(core.address);
  }

  /* ---------------- identity ---------------- */

  function slugOf(address) {
    return String(address || '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 120) || 'untitled';
  }

  /* Identity is the address and the unit together, so two apartments in one
     building are two properties. Known limit: city and state are not in it, so
     the same street address in two towns collides. Changing that now cannot
     fix a single existing row — a slug is stamped once by create() and never
     rewritten — so it would only mean old and new records are identified two
     different ways. Left alone deliberately. */
  function slugOfCore(core) {
    core = core || {};
    return slugOf(joinUnit(core.address, core.unit));
  }

  function labelOf(core) {
    core = core || {};
    var where = [core.city, core.state].filter(Boolean).join(', ');
    return [joinUnit(core.address, core.unit), where].filter(Boolean).join(', ') ||
           'Untitled property';
  }

  /* The dropdown: A to Z by address, archived left out unless asked for.

     withPhotos adds each property's photo sizes, which only the Properties
     page wants — asking for them here by default would pull every photo row
     in the library on every builder load. */
  function list(opts) {
    opts = opts || {};
    var q = '/properties?select=id,slug,label,status,stage,updated_at,documents(tool)' +
            (opts.withPhotos ? ',photos(bytes)' : '') +
            '&order=updated_at.desc';
    if (!opts.includeArchived) q += '&status=neq.archived';
    return rest(q).then(function (rows) {
      return (rows || []).map(function (r) {
        var has = {};
        (r.documents || []).forEach(function (d) { has[d.tool] = true; });
        var row = { id: r.id, slug: r.slug, label: r.label, status: r.status, stage: r.stage || null,
                    updated: r.updated_at, has: has };
        if (opts.withPhotos) {
          var ph = r.photos || [];
          row.photoCount = ph.length;
          row.photoBytes = ph.reduce(function (n, x) { return n + (x.bytes || 0); }, 0);
        }
        return row;
      }).sort(function (a, b) {
        // A to Z: people look for an address, not for the last one saved (overhaul 1d)
        return String(a.label).localeCompare(String(b.label), 'en', { numeric: true, sensitivity: 'base' });
      });
    });
  }

  /* Everything a tool needs to open a property: the shared facts, its own
     saved document (or null, which is normal), and the photo shelf. */
  function load(id, tool) {
    return rest('/properties?id=eq.' + id +
                '&select=id,slug,label,status,core,updated_at,documents(tool,state,saved_at),' +
                'photos(id,hash,name,path,width,height)')
      .then(function (rows) {
        var r = rows && rows[0];
        if (!r) throw new Error('That property is no longer in the library.');
        var mine = (r.documents || []).filter(function (d) { return d.tool === tool; })[0];
        return {
          id: r.id, slug: r.slug, label: r.label, status: r.status,
          core: r.core || {}, updated: r.updated_at,
          doc: mine ? mine.state : null,
          docSavedAt: mine ? mine.saved_at : null,
          has: (r.documents || []).reduce(function (m, d) { m[d.tool] = true; return m; }, {}),
          photos: r.photos || []
        };
      });
  }

  /* The address and unit together are the identity, so this is how a tool asks
     "is this listing already in the library?". Takes the joined line — callers
     hand it joinUnit(address, unit). */
  function findByAddress(address) {
    return rest('/properties?slug=eq.' + encodeURIComponent(slugOf(address)) +
                '&select=id,label,status,core')
      .then(function (rows) { return (rows && rows[0]) || null; });
  }

  function create(core) {
    core = core || {};
    if (!String(core.address || '').trim()) {
      return Promise.reject(new Error('A property needs an address before it can be saved.'));
    }
    return rest('/properties', {
      method: 'POST',
      prefer: 'return=representation',
      body: JSON.stringify({ slug: slugOfCore(core), label: labelOf(core), core: core })
    }).then(function (rows) { return rows[0]; });
  }

  /* Facts only. The keys a tool sends are the facts it is responsible for, and
     it sends them whether or not they are filled in — so an empty value here
     means the agent cleared the box, not that the tool has nothing to say, and
     it is written. A key the tool does not send is left alone, so saving a
     Showsheet cannot blank the sqft only the Seller Package collects.

     What protects a colleague's typing is confirmChanges() in property-bar,
     which now runs before this and shows a clear as "was → (empty)". Skipping
     empties here instead — which is what this did — meant a wrong price could
     not be removed at all, and the dialog never mentioned it. */
  /* The merge itself, kept separate so it can be tested without a network:
     the keys the tool owns replace, everything else is left standing. */
  /* The facts module (job-facts.js), read when a core is merged or saved, never at load: five pages load this
     file without it and never save a core (tools/todo, workspace/jobs, workspace/new-dev,
     workspace/tools). Node takes it by require, a page from window.GVC_FACTS (loaded before this file on the
     brochure, the seller package and the showsheet). */
  function factsModule() {
    if (typeof module === 'object' && module.exports && typeof require === 'function') {
      try { return require('./job-facts.js'); } catch (e) { return null; }
    }
    return global.GVC_FACTS || null;
  }
  var NO_FACTS = 'This page is missing part of the property library, so nothing was saved. Reload the page and try again.';

  /* Decision 43: a tool never writes the agents of a listing that already exists; the job page's Agents card
     is the one place (it queues the change to Asana). A tool still reads and prints them. */
  var NOT_FROM_TOOLS = ['agentIds', 'agentsConfirmed'];

  /* Decision 42: price, original price, beds, baths, half baths, sq ft and the description come from Elliman
     and Asana. A value the tool sends that is the same value (GVC_FACTS.factSame: '' for null, '2' for 2,
     '2,250,000' for 2250000) leaves the stored one standing. A different one is sent as it is: the database
     refuses it with a plain sentence while an Elliman or Asana value exists, and takes it while none does
     (a library-only fact), where it is kept as a form-ranked entry beside core.<fact>, never a Matt entry, so
     the helper's next sync finds no drift and a feed value that arrives outranks it. */
  function mergeCore(current, incoming) {
    var F = factsModule();
    var merged = Object.assign({}, current || {}), facts = null;
    Object.keys(incoming || {}).forEach(function (k) {
      if (NOT_FROM_TOOLS.indexOf(k) !== -1) return;
      var v = incoming[k];
      if (F && F.READONLY.indexOf(k) !== -1) {
        if (F.factSame(merged[k], v)) return;
        var seen = F.shown(merged, {}).filter(function (x) { return x.name === k; })[0];
        if (!(seen && seen.readonly)) {
          facts = facts || Object.assign({}, merged.facts || {});
          if (F.factSame(v, null)) delete facts[k]; else facts = F.applyFact(facts, k, 'form', v).facts;
        }
      }
      merged[k] = v;
    });
    if (facts) merged.facts = facts;
    return merged;
  }

  /* The label a builder's save writes, or undefined when the row's name is owned elsewhere: an
     Asana task's (asana_gid: the sync writes its name) or a development's Elliman unit
     (dev_project_id: the naming rule's). Without this a builder's property bar would flip a
     deal's name back to the long address until its task is next read. */
  function saveLabel(row, merged) {
    row = row || {};
    if (row.asana_gid || row.dev_project_id) return undefined;
    merged = merged || {};
    return merged.displayLabel || labelOf(merged);
  }

  function saveCore(id, core) {
    core = core || {};
    // the read-only facts need the facts module; without it nothing is sent, never the check skipped
    if (!factsModule()) return Promise.reject(new Error(NO_FACTS));
    return rest('/properties?id=eq.' + id + '&select=core,asana_gid,dev_project_id').then(function (rows) {
      var row = rows[0] || {};
      var merged = mergeCore(row.core || {}, core);
      var body = { core: merged }, label = saveLabel(row, merged);
      if (label !== undefined) body.label = label;
      return rest('/properties?id=eq.' + id, {
        method: 'PATCH',
        prefer: 'return=representation',
        body: JSON.stringify(body)
      }).then(function (out) { return out[0]; });
    });
  }

  /* Postgres stores jsonb with its own key order, so a comps array that
     made the round trip is not character-for-character what went in. Sort
     the keys before comparing, or every save claims the comps changed. */
  function canonical(v) {
    if (Array.isArray(v)) return v.map(canonical);
    if (v && typeof v === 'object') {
      return Object.keys(v).sort().reduce(function (o, k) { o[k] = canonical(v[k]); return o; }, {});
    }
    return v;
  }

  function same(a, b) { return JSON.stringify(canonical(a)) === JSON.stringify(canonical(b)); }

  /* What saving would change about the shared facts. The tool shows this
     before it writes, so a price never quietly changes in three other
     documents. */
  /* What the agent is asked about before a save overwrites shared facts. An
     empty incoming value is reported like any other: clearing a price is a
     change, and used to be the one change this stayed silent about. */
  function changesAgainst(core, incoming) {
    var out = [];
    Object.keys(incoming || {}).forEach(function (k) {
      var was = core ? core[k] : undefined;
      if (isEmpty(was)) return;                       // filling a gap is not a change
      if (same(was, incoming[k])) return;
      out.push({ field: k, was: was, now: incoming[k] });
    });
    return out;
  }

  function isEmpty(v) {
    if (v == null || v === '') return true;
    if (Array.isArray(v)) return v.length === 0;
    if (typeof v === 'object') return Object.keys(v).length === 0;
    return false;
  }

  /* ---------------- documents ---------------- */

  function saveDoc(id, tool, state) {
    if (TOOLS.indexOf(tool) === -1) return Promise.reject(new Error('Unknown tool: ' + tool));
    return rest('/documents?on_conflict=property_id,tool', {
      method: 'POST',
      prefer: 'resolution=merge-duplicates,return=representation',
      body: JSON.stringify({ property_id: id, tool: tool, state: state, saved_at: new Date().toISOString() })
    }).then(function (rows) { return rows[0]; });
  }

  /* Who saved this document last, and when — so a second agent is warned
     before overwriting an afternoon of someone else's work. */
  function docSavedAt(id, tool) {
    return rest('/documents?property_id=eq.' + id + '&tool=eq.' + tool + '&select=saved_at')
      .then(function (rows) { return rows[0] ? rows[0].saved_at : null; });
  }

  /* ---------------- photos ---------------- */

  /* Downscaled before it ever leaves the browser: the long edge is capped at
     2000px, which keeps a property near 7 MB rather than 120.

     What that buys, stated honestly, because the note here used to claim it
     was "past what a Letter page prints at 300dpi" and it is not — a full
     Letter page at 300dpi is 2550 x 3300. Across the full 8.5in width 2000px
     is about 235dpi. It is comfortably past 300dpi for the boxes these sheets
     actually put a photo in: the Showsheet's hero runs about 5in, which is
     400dpi. A full-bleed Letter cover is the case that falls short, so a
     photo meant to fill a page edge to edge wants a higher cap than this —
     CFG.photoMaxEdge is there to raise. */
  function shrink(file) {
    return createImageBitmap(file).then(function (bmp) {
      var max = CFG.photoMaxEdge || 2000;
      var scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
      var w = Math.round(bmp.width * scale), h = Math.round(bmp.height * scale);
      var canvas = document.createElement('canvas');
      canvas.width = w; canvas.height = h;
      canvas.getContext('2d').drawImage(bmp, 0, 0, w, h);
      bmp.close && bmp.close();
      return new Promise(function (res) {
        canvas.toBlob(function (blob) { res({ blob: blob, width: w, height: h }); }, 'image/jpeg', 0.86);
      });
    });
  }

  function hashOf(blob) {
    return blob.arrayBuffer()
      .then(function (buf) { return crypto.subtle.digest('SHA-256', buf); })
      .then(function (digest) {
        return Array.from(new Uint8Array(digest))
          .map(function (b) { return b.toString(16).padStart(2, '0'); }).join('').slice(0, 40);
      });
  }

  /* The same shot dropped into three tools is one file: the hash is the
     identity, so a re-drop returns the photo already on the shelf. */
  function putPhoto(id, file) {
    var shrunk;
    return shrink(file)
      .then(function (s) { shrunk = s; return hashOf(s.blob); })
      .then(function (hash) {
        return rest('/photos?property_id=eq.' + id + '&hash=eq.' + hash +
                    '&select=id,hash,name,path,width,height')
          .then(function (rows) {
            if (rows && rows[0]) return rows[0];           // already shelved
            var path = id + '/' + hash + '.jpg';
            return call('/storage/v1/object/' + CFG.photoBucket + '/' + path, {
              method: 'POST', contentType: 'image/jpeg', body: shrunk.blob
            }).then(function () {
              return rest('/photos', {
                method: 'POST', prefer: 'return=representation',
                body: JSON.stringify({
                  property_id: id, hash: hash, name: file.name || '', path: path,
                  width: shrunk.width, height: shrunk.height, bytes: shrunk.blob.size
                })
              }).then(function (rows2) { return rows2[0]; });
            });
          });
      });
  }

  /* The bucket is private, so a page renders photos through short-lived
     signed URLs rather than public links. One round trip for the lot. */
  function photoUrls(photos) {
    var paths = (photos || []).map(function (p) { return p.path; });
    if (!paths.length) return Promise.resolve({});
    return call('/storage/v1/object/sign/' + CFG.photoBucket, {
      method: 'POST',
      body: JSON.stringify({ paths: paths, expiresIn: 60 * 60 * 8 })
    }).then(function (rows) {
      var byPath = {};
      (rows || []).forEach(function (r) {
        // the API returns the path it signed plus a root-relative URL
        if (r.signedURL) byPath[r.path] = CFG.url + '/storage/v1' + r.signedURL;
      });
      var byId = {};
      (photos || []).forEach(function (p) { if (byPath[p.path]) byId[p.id] = byPath[p.path]; });
      return byId;
    });
  }

  /* ---------------- photos inside a saved document ----------------

     Every tool keeps its photos as base64 data URLs somewhere inside its
     own state — images[].url in the Brochure, photos[].src in the
     Showsheet, a bare string for a floor plan. Saving that verbatim would
     push megabytes of base64 into Postgres.

     So the document is walked on the way out: every data URL is shelved as
     a real file and replaced with a token, and on the way back in the token
     becomes a signed URL. Neither function knows anything about a
     particular tool's shape, which is why this works for every tool. */

  var TOKEN = 'gvc:photo:';

  /* A photo reaches a tool either as a data URL (dropped by the agent) or
     as a path on this site (the sample listings, a floor plan shipped with
     the repo). Both have to be shelved: a path that works in one tool is a
     broken image in another, and neither is in the library until it is a
     file of its own. Anything already shelved is left alone. */
  function isShelvable(v) {
    if (typeof v !== 'string') return false;
    if (v.indexOf(TOKEN) === 0) return false;
    if (v.indexOf('data:image/') === 0) return true;
    if (/^(https?:)?\/\//i.test(v)) return false;            // somebody else's server
    // a path, not a bare file name: every tool also stores photo names, and
    // "front.jpg" is a label, not something to go and fetch
    if (v.indexOf('/') === -1) return false;
    return /\.(jpe?g|png|webp|gif|avif)(\?.*)?$/i.test(v);
  }

  function walk(value, swap) {
    if (Array.isArray(value)) return value.map(function (v) { return walk(v, swap); });
    if (value && typeof value === 'object') {
      var out = {};
      Object.keys(value).forEach(function (k) { out[k] = walk(value[k], swap); });
      return out;
    }
    return swap(value);
  }

  function toFile(url, name) {
    return fetch(url).then(function (r) {
      if (!r.ok) throw new Error('Could not read a photo the document points at.');
      return r.blob();
    }).then(function (b) { return new File([b], name || 'photo.jpg', { type: b.type }); });
  }

  /* The other half of hydrate: a signed URL back to the token it came from.

     hydrate hands the tool a real URL, so by the time the agent saves, the
     document holds signed URLs, not tokens — and a signed URL is somebody
     else's server as far as isShelvable is concerned, so it used to be
     written to the document verbatim. It expires in eight hours, and the
     property came back with dead images.

     The path inside the URL is the shelf's own key, so the token is
     recoverable from the URL alone. That also repairs a document saved
     before this existed: its URLs are expired, but they still name the
     photos, which are all still on the shelf. */
  function signedPrefix() {
    return CFG.url + '/storage/v1/object/sign/' + CFG.photoBucket + '/';
  }

  function retokenize(state, photos) {
    var byPath = {};
    (photos || []).forEach(function (p) { byPath[p.path] = p.id; });
    var pre = signedPrefix();
    return walk(state, function (v) {
      if (typeof v !== 'string' || v.indexOf(pre) !== 0) return v;
      var path = v.slice(pre.length).split('?')[0];
      return byPath[path] ? TOKEN + byPath[path] : v;
    });
  }

  /* Save a tool's document, shelving its photos on the way. The tool's own
     state is never touched — the walk builds a copy. */
  function saveDocument(id, tool, state, onProgress) {
    return rest('/photos?property_id=eq.' + id + '&select=id,path')
      .then(function (photos) { return shelveAndSave(id, tool, retokenize(state, photos), onProgress); });
  }

  function shelveAndSave(id, tool, state, onProgress) {
    var urls = [];
    walk(state, function (v) { if (isShelvable(v) && urls.indexOf(v) === -1) urls.push(v); return v; });

    // one at a time: a listing is a handful of photos, and a queue of
    // parallel uploads on a listing-day connection helps nobody
    var byUrl = {}, skipped = [];
    var chain = urls.reduce(function (p, url, i) {
      return p.then(function () {
        // uploading a listing's photos takes real seconds — say where it is
        if (onProgress) onProgress(i + 1, urls.length);
        return toFile(url, 'photo-' + (i + 1) + '.jpg')
          .then(function (f) { return putPhoto(id, f); })
          .then(function (photo) { byUrl[url] = TOKEN + photo.id; })
          // a photo that cannot be read keeps its old value and the save
          // carries on: losing the whole document over one image is worse
          .catch(function () { skipped.push(url); });
      });
    }, Promise.resolve());

    return chain.then(function () {
      var shelved = walk(state, function (v) { return byUrl[v] || v; });
      return saveDoc(id, tool, shelved).then(function (row) {
        row.skipped = skipped;
        return row;
      });
    });
  }

  /* Put the signed URLs back, so the tool sees a document shaped exactly
     the way it saved one. A photo that has since been deleted resolves to
     an empty string rather than a broken token. */
  function hydrate(state, urlsById) {
    return walk(state, function (v) {
      if (typeof v !== 'string' || v.indexOf(TOKEN) !== 0) return v;
      return urlsById[v.slice(TOKEN.length)] || '';
    });
  }

  /* Drive and Docs links open in the signed-in person's own Google account (Matt, 11-04: they opened as
     info@, the browser's first Google account, which is where Google sends a plain link). Google reads
     ?authuser=<email>. asMe(url) adds it for a teammate signed in on their GVC email (not the shared
     account); a link that is copied or stored stays plain, so it works for whoever it is sent to. Every
     <a> to drive.google.com or docs.google.com on a page gets it at the click; code that opens a tab
     itself calls GVC_PROPS.asMe. Uses the answer whoAmI() already keeps; before that, the link is left. */
  var GOOGLE_FILE = /^https:\/\/(drive|docs)\.google\.com\//i;
  function asMe(url) {
    var who = me;
    if (!url || !GOOGLE_FILE.test(url) || !who || who.role === 'shared' || !/@gvcrealestateteam\.com$/i.test(who.email || '')) return url;
    try { var u = new URL(url); u.searchParams.set('authuser', who.email); return u.toString(); } catch (e) { return url; }
  }
  if (global.document) {
    var asMeOnClick = function (e) {
      var a = e.target && e.target.closest && e.target.closest('a[href]');
      if (a && GOOGLE_FILE.test(a.href)) { var to = asMe(a.href); if (to !== a.href) a.href = to; }
    };
    global.document.addEventListener('click', asMeOnClick, true);
    global.document.addEventListener('auxclick', asMeOnClick, true);   // a middle click opens a tab too
  }

  global.GVC_PROPS = {
    asMe: asMe,
    TOOLS: TOOLS, STATUSES: STATUSES,
    signIn: signIn, signOut: signOut, endRest: endRest, leave: leave, UNHEARD: UNHEARD, signedIn: signedIn, whoAmI: whoAmI, realName: realName, VIEW_AS: VIEW_AS, askSignIn: askSignIn, googleSignIn: googleSignIn, googleFailed: googleFailed, takeGoogleReturn: takeGoogleReturn, siteReturned: siteReturned,
    drivePass: function () { return fresh().then(function (s) { return driveToken({ action: 'mint' }, s.access_token); }); },
    list: list, load: load, create: create, findByAddress: findByAddress,
    saveCore: saveCore, saveLabel: saveLabel, mergeCore: mergeCore, saveDoc: saveDoc, saveDocument: saveDocument,
    hydrate: hydrate, retokenize: retokenize, docSavedAt: docSavedAt,
    changesAgainst: changesAgainst,
    putPhoto: putPhoto, photoUrls: photoUrls,
    slugOf: slugOf, slugOfCore: slugOfCore, labelOf: labelOf,
    joinUnit: joinUnit, splitUnit: splitUnit,
    unitDisplay: unitDisplay, unitOf: unitOf,
    /* for tools with a table of their own (New Development): the one
       authenticated request path, and the photo shrink + content hash */
    call: call, kept: kept, allListings: allListings, latestChanges: latestChanges, shrink: shrink, hashOf: hashOf,
    /* the signed-in session's access token, refreshed when it has run out: the Calendar page hands it to
       the helper so the helper can ask Supabase who is asking (the owner's review list, stage 10) */
    accessToken: function () { return fresh().then(function (s) { return s.access_token; }); },
    uid: function () { return fresh().then(whoIs); }   // whose own asks to read (talk-ask.js); '' when the sign-in doesn't say
  };

  /* Node can require this file to test the pure helpers — the address and unit
     pairing especially, which is where the round trip used to break. Nothing
     else in here runs outside a browser. */
  if (typeof module === 'object' && module.exports) module.exports = global.GVC_PROPS;
})(typeof window !== 'undefined' ? window : globalThis);
