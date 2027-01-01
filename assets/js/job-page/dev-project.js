/* ============================================================
   JOB PAGE: "Make its Asana project" (R12, task 7b), in the Schedule card of a development with no project linked (build.js draws the
   empty host #devProjHost there). It asks for the day construction starts and nothing else, sends one ask (dev-ask.js), and then shows
   how it is going in the same place.

     GVC_JP.devProject.wire(host, ctx)   ctx: the development's own (row, me, see, W, esc)

   Every save, a late photo or Drive connecting draws the whole page again: the card then keeps the host it had, with its form as it stands,
   what is typed, an ask being sent, and how one is going.

   Offered on a live development in a market the person may start one in, while the switch names that market: at once on one started on
   Start a development, on the rest only when the switch says `existing`. The database holds an ask to the same rules (0054).
   ============================================================ */
(function (global) {
  'use strict';
  var JP = global.GVC_JP = global.GVC_JP || {};
  var run = 0;   // a page read again leaves the last one's looks behind
  var last = null;   // { id, host, keep(row), again() } the one on the page

  function wire(host, ctx) {
    var F = global.GVC_DEV_START, A = global.GVC_DEV_ASK, S = ctx.see, d = ctx.row, mine;
    if (!host || !F || !A || !S || !d || d.asana_project_gid || d.archived_at || (d.status || 'active') !== 'active') return;
    if (!S.pageAllowed('start-dev') || !S.can('startDev', d.market) || F.offered([d.market]).length === 0) return;
    if (last && last.id === d.id && last.keep(d)) { if (last.host !== host) host.replaceWith(last.host); return last.again(); }
    mine = ++run;
    var esc = ctx.esc, preview = !!(ctx.me && ctx.me.preview), sw = { markets: [] }, req = null, day = '', open = false, busy = false, err = '', year = {}, since = 0, swAt = 0, looking = false, warned = null;
    last = { id: d.id, host: host, keep: function (row) { return open || busy || !!req && (row === d ? req.status !== 'cleared' : A.open(req) || req.status === 'done'); }, again: function () { if (req) { ask(); if (!looking) follow(); } } };
    var gone = function () { return mine !== run || !host.isConnected; };
    var pre = preview ? '<span class="ds-pre">Preview only</span>' : '', $ = function (k) { return host.querySelector('#' + k); };
    function on() { return sw.markets.indexOf(d.market) !== -1; }
    function quiet() { return (sw.quiet || []).indexOf(d.market) !== -1; }   // switched on, and the desktop app has gone quiet: the button stays, shut, and says why

    // may the answer take the focus? Asked before it is drawn: not from someone who has gone on to another box
    function free() { var x = global.document.activeElement; return !x || x === global.document.body || host.contains(x); }
    function land(ok) { var t = ok && host.querySelector('.ds-title'); if (t) t.focus(); }
    function button() {
      host.removeAttribute('data-ask');
      host.innerHTML = !open ? '<div class="ds-acts"><button class="b primary" type="button" id="dpOpen"' + (quiet() ? ' disabled aria-describedby="dpAway"' : preview ? ' disabled' : '') + '>Make its Asana project</button>' + pre + '</div>' +
            (quiet() ? '<p class="ds-hint" id="dpAway">Matt\'s computer hasn\'t checked in, so its Asana project can\'t be made right now. Reload this page in a few minutes.</p>' : '')
        : '<div class="ds-form"><label class="ds-row ds-short"><span class="lbl">The day construction starts</span><input class="inp" type="date" id="dpDate" value="' + esc(day) + '"></label>' +
          '<div class="ds-end"><p id="dpNote">This makes its Asana project from the template. You’ll see how many Asana notices that could send before it starts.</p><div class="ds-acts"><button class="b primary" type="button" id="dpGo" aria-describedby="dpWhy dpNote">Make the project</button><button class="b" type="button" id="dpNo">Cancel</button></div><p class="ds-hint" id="dpWhy"></p><p class="ds-err" id="dpErr" role="alert"></p></div></div>';
      if (!open) { $('dpOpen').onclick = function () { open = true; button(); $('dpDate').focus(); }; return; }
      $('dpDate').oninput = function () { day = this.value; if (warned) { warned.close(); warned = null; } err = ''; year.key = null; fresh(); };
      $('dpNo').onclick = function () { open = false; err = ''; year.key = null; button(); $('dpOpen').focus(); };
      $('dpGo').onclick = go;
      fresh();
    }
    function fresh() {
      var why = day ? F.startProblem(day) : '';
      $('dpWhy').textContent = why || ''; $('dpGo').disabled = busy || !day || !!why; $('dpErr').textContent = err;
    }
    function go() {
      if (busy || preview || !day || F.startProblem(day)) return;
      err = F.yearFirst(year, 'devStart', [['Construction starts', day]], global.GVC_ASANA_FIX.nyDay(Date.now()), 'Make the project'); if (err) return fresh();
      err = ''; fresh();
      warned = A.warn({ after: $('dpGo').closest('.ds-end'), kind: kind(), go: 'Yes, make the project', yes: function () { warned = null; send(); }, no: function () { warned = null; $('dpGo').focus(); } });
    }
    // which template the desktop app will copy (dev-make.js kindOf); when its own facts don't say, the notices can't be counted
    function kind() {
      var k = (d.facts || {}).kind;
      return k === 'multi' ? 'building' : k === 'sfh' || ctx.W.homesOf(d) || d.house_listing_id ? 'house' : null;
    }
    function send() {
      if (busy || !day || F.startProblem(day)) return;
      busy = true; err = ''; fresh();
      A.sendProject(d, day, true).then(function (q) { busy = false; open = false; day = ''; since = Date.now(); req = q; if (gone()) return; var ok = free(); ask(); land(ok); follow(); }, function (e) { busy = false; err = e.message; if (!gone()) fresh(); });
    }
    function ask() {
      if (!host.hasAttribute('data-ask')) host.innerHTML = '';
      if (req.project_gid && host.previousElementSibling) host.previousElementSibling.hidden = true;   // "No Asana project is linked yet" is over
      A.card(host, req, { may: true, retry: on(), owner: S.view === 'owner', mine: !!(ctx.me && ctx.me.name && ctx.me.name === req.asked_name), away: sw.away, since: since, preview: preview, busy: busy, err: err });
      host.querySelectorAll('[data-press]').forEach(function (b) { b.onclick = function () {
        var what = b.getAttribute('data-press'); if (busy || preview) return;
        if (what !== 'retry' || !req.start_on) return press(what);
        A.warn({ after: b.closest('.ds-acts'), kind: kind(), go: 'Yes, try again', yes: function () { press('retry', true); }, no: function () { b.focus(); } });   // it copies the template again
      }; });
    }
    function press(what, agreed) {
      if (busy || preview) return;
      busy = true; err = ''; ask();
      A.press(what, req.id, agreed).then(function () { return A.get(req.id); }).then(function (q) { busy = false; since = Date.now(); if (q) req = q; }, function (e) { busy = false; err = e.message; })
        .then(function () { if (gone()) return; var ok = free(); ask(); land(ok); follow(); });
    }
    function follow() {
      looking = false;
      if (!A.open(req)) return;
      looking = true;
      var ms = global.__jobPollMs || (Date.now() - since < 180000 ? 3000 : 15000), id = req.id;
      setTimeout(function () {
        if (gone() || req.id !== id) { looking = false; return; }
        var look = Date.now() - swAt > (global.__jobPollMs || 3000) * 20;
        if (look) swAt = Date.now();
        Promise.all([A.get(id), look ? A.readSwitch() : sw]).then(function (r) { if (gone()) { looking = false; return; } if (r[0]) req = r[0]; sw = r[1]; ask(); follow(); }, function () { looking = false; if (!gone()) follow(); });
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
      if (on() && (maker || sw.existing) || quiet() && (maker || sw.quietExisting)) button();
    });
  }

  JP.devProject = { wire: wire };
})(window);
