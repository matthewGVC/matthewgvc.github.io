/* ============================================================
   JOB PAGE, a phone: the listing's one open question, first under the squares ("Is the exclusive being renewed?", "Did it close?").

   It is the Errors page's own line (M34, M9 or M27) with its own form and its own way to Asana (errors-fix.js, asana-fix.js, ask_fix), so it is
   drawn only for a person who can answer that line there, while the market's switch is on. With the desktop app gone quiet it stays, its button shut and the reason above it. "No, it ended" opens "Take it off the market" in the
   stages card (stage-ask.js), where that is offered; it sends nothing itself. Anyone else keeps the sentence under the name.

     GVC_JP.askCard.draw(ctx, { sees, reload, painted })   into #askHost, once per draw of the page; painted() after each change of it. What the database says is read once per listing.
     GVC_JP.askCard.take() / .put(node)           an answer half given is carried over a redraw of the page
   ============================================================ */
(function (global) {
  'use strict';
  var JP = global.GVC_JP = global.GVC_JP || {}, $ = function (id) { return global.document.getElementById(id); };
  var CODES = ['M34', 'M9', 'M27'], got = null, seen = null;   // got: { id, rows, sw, at } once read; seen: watches for the stage control, which is drawn when its own switch has been read
  var DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  function long(on, today) {
    var d = new Date(String(on).slice(0, 10) + 'T12:00:00'), days = Math.round((d - new Date(today + 'T12:00:00')) / 864e5);
    return (days >= 0 && days < 14 ? DAYS[d.getDay()] + ' ' : '') + d.getDate() + ' ' + MONTHS[d.getMonth()] + (on.slice(0, 4) === today.slice(0, 4) || (days >= 0 && days < 14) ? '' : ' ' + d.getFullYear());
  }
  function words(m, today) {
    var v = m.values || {}, on = m.code === 'M34' ? v.ccOn : v.exclusiveExpiresOn;
    if (!/^\d{4}-\d{2}-\d{2}/.test(String(on || ''))) return null;
    return m.code === 'M34' ? { q: 'Did it close?', say: 'The closing was due ' + long(on, today) + '.', yes: 'Answer' }
      : m.code === 'M9' ? { q: 'Has the exclusive been renewed?', say: 'It ended on ' + long(on, today) + '.', yes: 'Yes, renewed', no: true }
      : { q: 'Is the exclusive being renewed?', say: 'It ends on ' + long(on, today) + '.', yes: 'Yes, renewed', no: true };
  }
  function draw(ctx, o) {
    var EF = global.GVC_ERRORS_FIX, host = $('askHost'), row = ctx.row, today = global.GVC_WS.today();
    if (!host || !EF) return;
    var m = CODES.map(function (c) { return (ctx.job.match || []).filter(function (x) { return x.code === c; })[0]; }).filter(Boolean)[0], w = m && words(m, today);
    if (!w || !o.sees.can('fixInAsana') || !o.sees.mayEdit(row)) { host.innerHTML = ''; return; }
    if (!got || got.id !== row.id) {
      Promise.all([EF.read(), EF.readSwitch()]).then(function (r) { got = { id: row.id, rows: r[0] || [], sw: r[1], at: Date.now() }; if ($('askHost')) draw(ctx, o); });
      return;
    }
    var it = { id: row.id, key: m.key || m.code, table: 'properties' };
    function paint() { var el = card(); if (o.painted) o.painted(); return el; }
    function card() {
      var p = EF.parts(it), off = $('stageAskBtn'), no = w.no && row.stage === 'Live' && off && !off.disabled;
      if (!p.btn && !p.status && !p.away) { host.innerHTML = ''; return null; }
      host.innerHTML = '<div class="card mline" id="askCard" data-collapse="off"><h2>' + ctx.esc(w.q) + '</h2><p class="ask-s">' + ctx.esc(w.say) + '</p>' + (p.status ? '<p class="ask-l">' + p.status + '</p>' : '') + (p.away ? '<p class="ask-l" id="askAway">' + ctx.esc(global.GVC_ASANA_FIX.awaySays('the dates')) + '</p><div class="ask-b"><button class="b sm" type="button" disabled aria-describedby="askAway">' + w.yes + '</button></div>' : '') +
        (p.btn ? '<div class="ask-b">' + p.btn.replace('Fix it here', w.yes) + (no ? '<button class="b sm" type="button" id="askNo">No, it ended</button>' : '') + '</div>' : '') + p.form + '<span class="msg" role="alert"></span></div>';
      return $('askCard');
    }
    EF.set({ rows: got.rows, sw: got.sw, at: got.at, me: ctx.me, sees: o.sees, esc: ctx.esc, today: today, reload: function () { got = null; o.reload(); }, redraw: paint, rowOf: function (id) { return id === row.id ? row : null; } });
    host.onclick = function (e) {
      var b = e.target.closest('button'), li = $('askCard'); if (!b || !li) return;
      if (b.id === 'askNo') { e.stopPropagation(); if (JP.stageAsk) JP.stageAsk.ended(); return; }   // (stopped here: the page's own click closes a sheet pressed outside of)
      EF.click(b, li, it);
    };
    paint(); EF.after();
    if (seen) seen.disconnect();
    if (w.no && $('stageAskHost')) { seen = new MutationObserver(function () { if (!!$('askNo') !== !!$('stageAskBtn') && !JP.askCard.take() && !host.contains(global.document.activeElement)) paint(); }); seen.observe($('stageAskHost'), { childList: true, subtree: true }); }
  }
  JP.askCard = { draw: draw,
    take: function () { var c = $('askCard'); return c && c.querySelector('.fxf:not([hidden])') ? c : null; },
    put: function (c) { var h = $('askHost'); if (c && h && $('askCard')) h.replaceChildren(c); } };
})(window);
