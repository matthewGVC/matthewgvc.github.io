/* ============================================================
   PANEL KEEP — the side panel stays still from page to page (Matt, 2026-12-24).
   Every workspace page is a full page load, and the shell can only build its panel once its scripts have run and the
   database has said who is here. So the panel as it was left is kept, and drawn again before the new page's first paint.
   workspace-shell.js then takes that same panel over, and checks everything in it as it always has.

   Loaded in each workspace page's <head>, ahead of the styles, with one line first thing in the <body>:
     <script>window.GVC_PANEL && GVC_PANEL.draw()</script>
   A page without them works: its panel is drawn by the shell alone.

     GVC_PANEL.draw()                 puts the kept panel in, only when it is this person's (see keyNow)
     GVC_PANEL.back(top, root)        shows a phone's Back, or hides it on a page that is one of its tabs
     GVC_PANEL.take(tpl)              → the drawn panel, for the shell to take over; null when there is none, or when it was
                                      kept from another version of the shell's markup (tpl), which is removed
     GVC_PANEL.keep(top, root, tpl, key)   called as the page is left; key is who the panel was drawn for
                                      (keyOf; undefined: not known yet; null: nobody, so nothing is kept)

   Whose it is: the email inside the sign-in kept in this browser, and this tab's View as. If either differs from the
   panel's, or nobody is signed in, the panel is thrown away and nothing is drawn. It is kept for this tab only.
   It decides nothing: what a person may open is still the shell's gate and the database.
   ============================================================ */
(function (global) {
  'use strict';
  var KEY = 'gvc.ws.panel', SESSION = 'gvc.props.session', VIEW_AS = 'gvc.viewas';   // the last two are property-library.js's
  var drawn = null, drawnTpl = null;

  /* what the panel is drawn with, asked for ahead of the styles: its icons and its lettering. Otherwise the panel paints a
     moment before them, and its words change shape */
  var me = global.document.currentScript, at = me && me.src.replace(/js\/[^\/]*$/, '');
  if (at) ['vendor/phosphor/Phosphor.woff2', 'fonts/raleway-400-latin.woff2', 'fonts/raleway-500-latin.woff2', 'fonts/raleway-600-latin.woff2',
    'fonts/nunito-sans-600-latin.woff2', 'fonts/nunito-sans-700-latin.woff2', 'fonts/nunito-sans-800-latin.woff2'].forEach(function (f) {
    var l = global.document.createElement('link');
    l.rel = 'preload'; l.as = 'font'; l.type = 'font/woff2'; l.crossOrigin = 'anonymous'; l.href = at + f;
    global.document.head.appendChild(l);
  });

  function drop() { try { global.sessionStorage.removeItem(KEY); } catch (e) { /* no storage */ } }

  function keyOf(email, viewas) { return email ? String(email).toLowerCase() + '|' + (viewas || '') : null; }
  /* who is signed in here now, read without asking anyone; null when nobody is, or it can't be read */
  function keyNow() {
    try {
      var s = JSON.parse(global.localStorage.getItem(SESSION) || 'null');
      var b = s.access_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
      return keyOf(JSON.parse(decodeURIComponent(escape(global.atob(b)))).email, global.sessionStorage.getItem(VIEW_AS));
    } catch (e) { return null; }
  }

  function draw() {
    try {
      var raw = global.sessionStorage.getItem(KEY); if (!raw) return;
      var was = JSON.parse(raw), now = keyNow(), body = global.document.body, root = body.dataset.root || './';
      if (!now || was.key !== now) { drop(); return; }
      var top = global.document.createElement('header');
      top.className = 'top'; top.innerHTML = was.html;
      // the links were written from the page it was kept on
      top.querySelectorAll('a[href]').forEach(function (a) { a.setAttribute('href', root + a.getAttribute('href').slice(was.root.length)); });
      var here = top.querySelector('.nav a[data-nav="' + (body.dataset.nav || '-') + '"]');
      if (here) here.setAttribute('aria-current', 'page');
      if (top.querySelector('.nav a[data-nav="more"]')) body.classList.add('has-more');
      back(top, root);
      body.classList.add('ws'); if (was.site) body.classList.add('ws-site');
      body.insertBefore(top, body.firstChild);
      if (was.scroll) top.scrollTop = was.scroll;
      drawn = top; drawnTpl = was.tpl;
    } catch (e) { drop(); }
  }

  /* a phone's Back: on any page that isn't one of its tabs. It leads to More for a page kept there, else to the tab this page belongs to */
  function back(top, root) {
    var b = top.querySelector('#wsBack'), d = global.document.body.dataset, tab = function (k) { return k && top.querySelector('.nav a[data-nav="' + k + '"]'); };
    if (!b) return;
    var own = tab(d.page), home = tab(d.nav), under = home && home.classList.contains('ph-off');
    b.hidden = !d.page || !tab('more') || !!(own && !own.classList.contains('ph-off'));
    b.setAttribute('href', under || !d.nav ? root + 'more/' : home ? home.getAttribute('href') : root);   // a tab this person hasn't got (an agent's Resell): the Overview
  }

  function take(tpl) {
    var top = drawn; drawn = null;
    if (top && drawnTpl !== tpl) { top.remove(); global.document.body.classList.remove('ws-site'); top = null; }
    return top;
  }

  function keep(top, root, tpl, key) {
    if (key === undefined) return;   // left before the database answered: what was kept stands, and draw() checks whose it is
    try {
      if (!key || key !== keyNow()) { drop(); return; }   // signed out, someone else, or View as just changed
      var c = top.cloneNode(true);
      c.querySelectorAll('#wsMenu,#wsSearchPop,#wsTurn,#addTop,.sh-top,.sh-dim').forEach(function (el) { el.remove(); });
      c.querySelectorAll('[inert]').forEach(function (el) { el.removeAttribute('inert'); });
      c.querySelector('#wsTitle').textContent = '';
      c.querySelectorAll('[aria-expanded]').forEach(function (el) { el.setAttribute('aria-expanded', 'false'); });
      c.querySelectorAll('[aria-current]').forEach(function (el) { el.removeAttribute('aria-current'); });
      c.querySelector('#wsSyncBox').removeAttribute('style');
      global.sessionStorage.setItem(KEY, JSON.stringify({ key: key, root: root, tpl: tpl, html: c.innerHTML, scroll: top.scrollTop,
        site: global.document.body.classList.contains('ws-site') }));
    } catch (e) { drop(); }
  }

  global.GVC_PANEL = { draw: draw, take: take, keep: keep, keyOf: keyOf, back: back };
})(window);
