/* ============================================================
   JOB PAGE: "Make its Asana project" (R12, task 7b), in the Schedule card of a development with no project linked (build.js draws the
   empty host #devProjHost there). It asks for the day construction starts and nothing else, sends one ask (dev-ask.js), and then shows
   how it is going in the same place.

     GVC_JP.devProject.wire(host, ctx)   ctx: the development's own (row, me, see, W, esc)

   Offered on a live development in a market the person may start one in, while the switch names that market: at once on one started on
   Start a development, on the rest only when the switch says `existing`. The database holds an ask to the same rules (0054).
   ============================================================ */
(function (global) {
  'use strict';
  var JP = global.GVC_JP = global.GVC_JP || {};
  var run = 0;   // a page drawn again leaves the last one's looks behind

  function wire(host, ctx) {
    var F = global.GVC_DEV_START, A = global.GVC_DEV_ASK, S = ctx.see, d = ctx.row, mine = ++run;
    if (!host || !F || !A || !S || !d || d.asana_project_gid || d.archived_at || (d.status || 'active') !== 'active') return;
    if (!S.pageAllowed('start-dev') || !S.can('startDev', d.market) || F.offered([d.market]).length === 0) return;
    var esc = ctx.esc, preview = !!(ctx.me && ctx.me.preview), sw = { markets: [] }, req = null, day = '', open = false, busy = false, err = '', since = 0, swAt = 0;
    var gone = function () { return mine !== run || !host.isConnected; };
    var pre = preview ? '<span class="ds-pre">Preview only</span>' : '', $ = function (k) { return host.querySelector('#' + k); };
    function on() { return sw.markets.indexOf(d.market) !== -1; }

    function button() {
      host.removeAttribute('data-ask');
      host.innerHTML = !open ? '<div class="ds-acts"><button class="b primary" type="button" id="dpOpen"' + (preview ? ' disabled' : '') + '>Make its Asana project</button>' + pre + '</div>'
        : '<div class="ds-form"><label class="ds-row ds-short"><span class="lbl">The day construction starts</span><input class="inp" type="date" id="dpDate" value="' + esc(day) + '"></label>' +
          '<div class="ds-end"><p id="dpNote">This makes its Asana project from the template. Asana may email people.</p><div class="ds-acts"><button class="b primary" type="button" id="dpGo" aria-describedby="dpWhy dpNote">Make the project</button><button class="b" type="button" id="dpNo">Cancel</button></div><p class="ds-hint" id="dpWhy"></p><p class="ds-err" id="dpErr" role="alert"></p></div></div>';
      if (!open) { $('dpOpen').onclick = function () { open = true; button(); $('dpDate').focus(); }; return; }
      $('dpDate').oninput = function () { day = this.value; err = ''; fresh(); };
      $('dpNo').onclick = function () { open = false; err = ''; button(); $('dpOpen').focus(); };
      $('dpGo').onclick = go;
      fresh();
    }
    function fresh() {
      var why = day ? F.startProblem(day) : '';
      $('dpWhy').textContent = why || ''; $('dpGo').disabled = busy || !day || !!why; $('dpErr').textContent = err;
    }
    function go() {
      if (busy || preview || !day || F.startProblem(day)) return;
      busy = true; err = ''; fresh();
      A.sendProject(d, day).then(function (q) { busy = false; since = Date.now(); req = q; ask(); host.querySelector('.ds-title').focus(); follow(); }, function (e) { busy = false; err = e.message; if (!gone()) fresh(); });
    }
    function ask() {
      if (!host.hasAttribute('data-ask')) host.innerHTML = '';
      if (req.project_gid && host.previousElementSibling) host.previousElementSibling.hidden = true;   // "No Asana project is linked yet" is over
      A.card(host, req, { may: true, retry: on(), owner: S.view === 'owner', mine: !!(ctx.me && ctx.me.name && ctx.me.name === req.asked_name), away: sw.away, since: since, preview: preview, busy: busy, err: err });
      host.querySelectorAll('[data-press]').forEach(function (b) { b.onclick = function () { press(b.getAttribute('data-press')); }; });
    }
    function press(what) {
      if (busy || preview) return;
      busy = true; err = ''; ask();
      A.press(what, req.id).then(function () { return A.get(req.id); }).then(function (q) { busy = false; since = Date.now(); if (q) req = q; }, function (e) { busy = false; err = e.message; })
        .then(function () { if (gone()) return; ask(); host.querySelector('.ds-title').focus(); follow(); });
    }
    function follow() {
      if (!A.open(req)) return;
      var ms = global.__jobPollMs || (Date.now() - since < 180000 ? 3000 : 15000), id = req.id;
      setTimeout(function () {
        if (gone() || req.id !== id) return;
        var look = Date.now() - swAt > (global.__jobPollMs || 3000) * 20;
        if (look) swAt = Date.now();
        Promise.all([A.get(id), look ? A.readSwitch() : sw]).then(function (r) { if (gone()) return; if (r[0]) req = r[0]; sw = r[1]; ask(); follow(); });
      }, ms);
    }

    swAt = Date.now();
    Promise.all([A.readSwitch(), A.forDev(d.id)]).then(function (r) {
      if (gone() || !r[1]) return;
      sw = r[0];
      var maker = r[1].filter(function (a) { return a.ask === 'new'; })[0], going = r[1].filter(function (a) { return a.ask === 'project' && a.status !== 'done' && a.status !== 'cleared'; })[0];
      if (maker && maker.status !== 'done' && maker.status !== 'cleared') {
        host.innerHTML = '<p class="ds-lead">This development isn’t finished being started. <a class="link" href="../start-development/?ask=' + esc(encodeURIComponent(maker.id)) + '">See how it is going</a></p>';
        return;
      }
      if (going) { req = going; ask(); follow(); return; }
      if (on() && (maker || sw.existing)) button();
    });
  }

  JP.devProject = { wire: wire };
})(window);
