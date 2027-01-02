/* ============================================================
   JOB PAGE: "Fix the address", the quiet link under the name at the top of a listing's page (a pitch that is a listing too).

     GVC_JP.addressAsk.html(ctx)  → the link's place and the status line's, for the page's head
     GVC_JP.addressAsk.wire(ctx)  → reads the listing's last five name changes and the switch (once per page load), draws, wires

   Asana stays the master. The form asks the database (ask_name, migration 0084), the desktop app renames the task once, and the normal
   read brings the new name back. What a name may be and what every refusal and status says are assets/js/address-fix.js.

   The link is drawn only when the listing fits (GVC_ADDRESS_FIX.fits), the person may change it (GVC_SEES 'fixInAsana' and mayEdit) and the
   switch row (sync_state, kind 'name-write') says this market is on, as it stood when the page read it. While the desktop app has gone quiet
   it is drawn disabled, and a line says why. Under View as it is drawn disabled, "Preview only", and nothing is ever sent. It is not drawn
   while a change is on its way or not read back yet.

   The form is the dates form's <dialog> (dates-ask.js): a sheet from the bottom on a phone, a panel under the link wider. A redraw of the
   page keeps an open form and what was typed. The other deals on the same home are read when it opens, and Save stays shut until they are.
   While a change is on its way the page asks every 5 seconds for 2 minutes, then every 30, and stops at 10 minutes.
   ============================================================ */
(function (global) {
  'use strict';
  var JP = global.GVC_JP = global.GVC_JP || {};
  var PHONE = '(max-width:640px)', FAST_MS = 2 * 60000, IDLE_MS = 900;
  var F = function () { return global.GVC_ADDRESS_FIX; };
  var TELL = 'Asana may tell the people who follow this task. If we already have a home at that address, nothing is changed and this page says so.';
  var PIECES = 'Its pieces keep the old address until they are made again.';
  var ELLIMAN = 'Elliman\'s page and our website keep the address Elliman has. If that is wrong too, change it on Elliman.';
  var UNREAD = 'We couldn\'t check for another deal on this home, so this can\'t be saved. Close this and try again.';
  var MADE = ['showsheet', 'brochure', 'postcard', 'signage', 'openhouse'];   // the folder's pieces that print the address
  var out = null;   // a change on its way, across the page's own reload: { id, typed, why }; why: it was refused, and the form that says so isn't open yet
  var st = fresh(null);
  function fresh(row) { return { row: row, ctx: null, added: null, sw: null, at: 0, rows: [], readAt: 0, read: false, others: undefined, draft: null, busy: false, timer: null, idle: null, since: 0 }; }

  function $(id) { return document.getElementById(id); }
  function call(path, init) { return global.GVC_PROPS.call(path, init); }
  function preview(ctx) { return !!(ctx.me && ctx.me.preview); }

  function may(ctx) { return ctx.kind === 'listing' && !!F() && F().fits(ctx.row) === '' && !!ctx.see && ctx.see.can('fixInAsana') && ctx.see.mayEdit(ctx.row); }
  function asOf() { return global.GVC_ASANA_FIX.asOf(st.rows, st.readAt, Date.now()); }   // never said to be late before it has been read again
  function line(ctx) { return F().lineOf(st.rows, ctx.row, asOf()); }
  function free(ctx) { var l = line(ctx); return may(ctx) && !(l && l.kind === 'waiting') && !F().unread(st.rows, ctx.row, Date.now()); }
  function canAsk(ctx) { return free(ctx) && F().isOn(st.sw, ctx.row.market, st.at); }
  function away(ctx) { return free(ctx) && F().isAway(st.sw, ctx.row.market, st.at); }
  /* was anything made for this listing (a file in Links or Design is what a piece was made with, never one)? With `before`: is a piece the workspace made still the one from before then? */
  function pieces(ctx, before) {
    var t = before ? Date.parse(before) : Infinity, scan = (ctx.row.scan && ctx.row.scan.pieces) || {};
    return (ctx.docs || []).some(function (d) { return d && d.built_at && !(Date.parse(d.built_at) >= t); }) ||
      MADE.some(function (k) { return global.GVC_KIT.realFiles(scan[k], k).some(function (f) { return !f.archived && !f.design && (!before || Date.parse(f.modified) < t); }); });
  }

  /* ---------- the link and the status line ---------- */
  function lineHtml(ctx) {
    var l = line(ctx), esc = ctx.esc, w, url;
    if (!l) {   // read back: what was made before it still says the old one, until it is made again
      w = F().newest(st.rows);
      return w && w.status === 'done' && String((ctx.row.asana || {}).nameAsk || '') === String(w.id) && pieces(ctx, w.done_at || w.asked_at)
        ? '<p class="sa-line" id="addrLine" data-state="pieces" tabindex="-1">' + esc(PIECES) + '</p>' : '';
    }
    url = String((ctx.row.asana && ctx.row.asana.permalink) || '');
    return '<p class="sa-line' + (/^(failed|old|unsure)$/.test(l.kind) ? ' bad' : '') + '" id="addrLine" data-state="' + l.kind + '" tabindex="-1">' +
      esc(l.text).replace('Check Asana', /^https:\/\/app\.asana\.com\//.test(url) ? '<a href="' + esc(url) + '" target="_blank" rel="noopener">Check Asana</a>' : 'Check Asana') + '</p>';
  }
  function controlHtml(ctx) {
    var gone = away(ctx);
    if (!gone && !canAsk(ctx)) return '';
    if (gone) return '<button class="sa-trig" type="button" id="addrBtn" disabled aria-describedby="addrAway">Fix the address</button><p class="sa-line sa-quiet" id="addrAway">' + ctx.esc(global.GVC_ASANA_FIX.awaySays('the address')) + '</p>';
    return preview(ctx) ? '<button class="sa-trig" type="button" id="addrBtn" disabled>Fix the address</button> <span class="sa-pre">Preview only</span>'
      : '<button class="sa-trig" type="button" id="addrBtn" aria-haspopup="dialog" aria-expanded="false">Fix the address</button><dialog class="sa-sheet da-sheet ad-sheet" id="addrSheet" aria-labelledby="addrH"></dialog>';
  }

  /* ---------- the form ---------- */
  function sheet() { return $('addrSheet'); }
  function typed() { return { street: $('ad-street').value, unit: $('ad-unit').value }; }
  function refusal(ctx) { var t = typed(); return F().refuse(ctx.row, t.street, t.unit, st.others || []); }
  function changed(ctx) { var t = typed(), now = F().partsOf(ctx.row.asana.name); return F().tidy(t.street) !== now.street || F().tidy(t.unit) !== now.unit; }
  function err(text) { var e = $('addrErr'); if (e && e.textContent !== text) e.textContent = text; }
  /* what the press would do: nothing is promised for a name that would be refused */
  function says(ctx) {
    var no = refusal(ctx), esc = ctx.esc, row = ctx.row, t, v, r, folder, p = function (h, id) { return '<p id="' + id + '">' + h + '</p>'; };
    if (no) return '';
    t = typed(); v = F().valueOf(row, t.street, t.unit);
    r = global.GVC_NAME && global.GVC_NAME.ruleName(v.to, { market: row.market, cityHood: (row.asana.fields || {})['📍 City/Hood'], rental: row.kind === 'rental' });
    folder = F().folderLine(row, v.to);
    return p('Asana\'s name changes from <b>' + esc(v.from) + '</b> to <b>' + esc(v.to) + '</b>.', 'addrChange') +
      (r && r.sure && r.name.length < v.to.length ? p('Asana\'s name will then be shortened to <b>' + esc(r.name) + '</b>, and so will the name on this page.', 'addrTidy') : '') +
      (folder ? p(esc(folder), 'addrFolder') : '') + p(esc(TELL), 'addrTell') + (pieces(ctx) ? p(esc(PIECES), 'addrPieces') : '') + (row.de_listing_id ? p(esc(ELLIMAN), 'addrElliman') : '');
  }
  /* Save is shut until the other deals are read, and while one is on this home */
  function state(ctx) {
    var shared = !!st.others && st.others.some(function (o) { return o && o.id !== ctx.row.id; });
    $('addrSave').disabled = st.busy || !st.others || shared;
    $('addrSay').innerHTML = st.others ? says(ctx) : '';
    if (shared) err(F().NO.shared); else if (st.others === null) err(UNREAD);
  }
  function readOthers(ctx) {
    var mine = st, place = ctx.row.place_id, done = function (v) { if (st !== mine) return; st.others = v; if (isOpen()) state(st.ctx); };
    if (!place) return done([]);
    call('/rest/v1/properties?place_id=eq.' + encodeURIComponent(place) + '&select=id').then(function (rows) { done(rows || []); }, function () { done(null); });
  }
  /* `draft`: what was typed before the page drew itself again ({ street, unit, name, box }); the form then opens as it was. `name` is Asana's
     name then: when it has changed since, a box nobody touched takes the new one, so an old street is never sent back over someone's fix */
  function openForm(ctx, draft) {
    var d = sheet(), btn = $('addrBtn'), at = document.activeElement, esc = ctx.esc, now;
    if (!d || d.open || st.busy) return;
    now = F().partsOf(ctx.row.asana.name);
    var name = ctx.row.asana.name, newer = !!draft && !!draft.name && draft.name !== name, was = newer ? F().partsOf(draft.name) : null;
    var box = function (k) { return newer && F().tidy(draft[k]) === was[k] ? now[k] : draft[k]; };
    st.draft = draft ? { street: box('street'), unit: box('unit'), name: name, box: draft.box } : { street: now.street, unit: now.unit, name: name };
    d.innerHTML = '<form id="addrForm" novalidate><h3 class="sa-h" id="addrH" tabindex="-1">Fix the address</h3><div class="da-grid">' +
      '<div class="da-f"><label for="ad-street">Street</label><input class="inp" type="text" id="ad-street" autocomplete="off" value="' + esc(st.draft.street) + '"></div>' +
      '<div class="da-f"><label for="ad-unit">Unit</label><input class="inp" type="text" id="ad-unit" autocomplete="off" aria-describedby="ad-unit-hint" value="' + esc(st.draft.unit) + '"><small id="ad-unit-hint">Leave it blank if there is none.</small></div></div>' +
      '<div class="ad-say" id="addrSay"></div><div class="da-foot"><p class="fmsg" id="addrErr" role="alert"></p><div class="sa-yn"><button class="b primary" type="submit" id="addrSave" aria-describedby="addrSay" disabled>Save to Asana</button>' +
      '<button class="b ghost" type="button" id="addrCancel">Cancel</button></div></div></form>';
    if (global.matchMedia(PHONE).matches && d.showModal) d.showModal(); else d.show();
    btn.setAttribute('aria-expanded', 'true');
    if (!draft) { st.others = undefined; $('addrH').focus(); }
    // opened again by itself: the person may be typing somewhere else, and show() takes the cursor to the form
    else if (at && at !== document.body && at.isConnected && !d.contains(at)) at.focus({ preventScroll: true });
    // the box they were typing in went with the old page
    else if (draft.box && $(draft.box)) { $(draft.box).focus(); $(draft.box).setSelectionRange(1e4, 1e4); }
    state(ctx);
    if (newer) err('Asana\'s name changed to ' + name + ' while this was open. Check both boxes before you save.');
    if (!st.others) readOthers(ctx);
  }
  function closeForm(focus) {
    var d = sheet(), btn = $('addrBtn');
    clearTimeout(st.idle);
    st.draft = null;
    if (d) { if (d.open) d.close(); d.innerHTML = ''; }
    if (btn) { btn.setAttribute('aria-expanded', 'false'); if (focus !== false) btn.focus(); }
  }
  function isOpen() { return !!(sheet() && sheet().open); }

  /* the one call. Never under View as: the link that opens the form is disabled there, and this refuses as well. */
  function save(ctx) {
    if (st.busy || preview(ctx) || !st.others) return;
    var t = typed(), no = refusal(ctx);
    clearTimeout(st.idle);
    err(no);
    if (no) return;
    t.name = ctx.row.asana.name;
    var v = F().valueOf(ctx.row, t.street, t.unit), o = out = { id: ctx.row.id, typed: t, why: '' }, gone = function () { return !st.row || st.row.id !== o.id; };
    st.busy = true;
    off(true);
    call('/rest/v1/rpc/ask_name', { method: 'POST', body: JSON.stringify({ p_id: ctx.row.id, p_from: v.from, p_address: v.address, p_unit: v.unit, p_to: v.to }) }).then(function (r) {
      out = null;
      if (gone()) return;
      var row = Array.isArray(r) ? r[0] : r;
      st.busy = false; st.since = Date.now();
      closeForm(false);
      if (row && row.id) { st.added = row; st.rows = withAdded(st.rows); st.readAt = Date.now(); }
      if (!st.read) return;   // the page is reading the listing again: it draws the line when it has
      off(false);
      paint(st.ctx);
      if ($('addrLine')) $('addrLine').focus();
    }, function (e) {
      if (gone()) { out = null; return; }
      o.why = F().said(e);
      st.busy = false; off(false);
      refused(st.ctx);
    });
  }
  function off(on) { [].slice.call(document.querySelectorAll('#addrHost button')).forEach(function (b) { b.disabled = on; }); }
  /* the change just made is in the list even when the read that filled it began before the save ended */
  function withAdded(rows) { return st.added && !rows.some(function (x) { return x.id === st.added.id; }) ? [st.added].concat(rows) : rows; }
  /* refused: said in the form, which keeps what was typed (opened again when the page has drawn itself since) */
  function refused(ctx) {
    var o = out;
    if (!o || !o.why || !st.read) return;
    out = null;
    if (!sheet()) {   // the link is gone: the reason goes under the page's buttons
      if ($('actMsg')) $('actMsg').textContent = (o.why === global.GVC_ASANA_FIX.LOST ? '' : 'The address wasn\'t changed. ') + o.why;
      return;
    }
    if (!isOpen()) openForm(ctx, o.typed);
    if (isOpen()) { err(o.why); $('addrH').focus(); }
  }

  function paint(ctx) {
    if (isOpen() || !$('addrHost')) return;   // an open form is never drawn over
    var held = document.activeElement && document.activeElement.id === 'addrLine';
    $('addrLineHost').innerHTML = lineHtml(ctx);
    if (held && $('addrLine')) $('addrLine').focus({ preventScroll: true });
    // drawn again only when it would differ, so a read landing in the background never takes the focus off the link
    var h = controlHtml(ctx), c = $('addrControl');
    if (c._was !== h) { c.innerHTML = h; c._was = h; }
    bind(ctx);
    follow(ctx);
  }
  function bind(ctx) {
    var btn = $('addrBtn'), d = sheet();
    if (btn && !btn.disabled && !btn._ad) { btn._ad = true; btn.addEventListener('click', function () { if (isOpen()) closeForm(); else openForm(st.ctx); }); }
    if (!d || d._ad) return;
    d._ad = true;
    d.addEventListener('submit', function (e) { e.preventDefault(); save(st.ctx); });
    d.addEventListener('input', function () {
      st.draft = Object.assign(typed(), { name: st.ctx.row.asana.name, box: document.activeElement && document.activeElement.id });
      clearTimeout(st.idle);
      err('');
      state(st.ctx);
      // why it would be refused, once the person has stopped: never at the first letter
      st.idle = setTimeout(function () { if (isOpen() && !st.busy && st.others && changed(st.ctx)) err(refusal(st.ctx)); }, IDLE_MS);
    });
    d.addEventListener('click', function (e) {
      if (e.target === d) {   // the dimmed page behind a phone's sheet: it closes only when nothing would be lost
        var r = d.getBoundingClientRect();
        if (d.matches(':modal') && e.clientY < r.top && !st.busy && !changed(st.ctx)) closeForm();
        return;
      }
      var b = e.target.closest && e.target.closest('button');
      if (b && !b.disabled && b.id === 'addrCancel') closeForm();
    });
    // one Escape press can come as both events
    var esc = function (e) { e.preventDefault(); e.stopPropagation(); if (!st.busy && isOpen()) closeForm(); };
    d.addEventListener('cancel', esc);
    d.addEventListener('keydown', function (e) { if (e.key === 'Escape') esc(e); });
  }

  /* ---------- while it is on its way ---------- */
  function stop() { if (st.timer) { clearTimeout(st.timer); st.timer = null; } }
  function follow(ctx) {
    stop();
    var l = line(ctx);
    if (!l || (l.kind !== 'waiting' && l.kind !== 'done')) return;
    if (!st.since) st.since = Date.now();
    var gone = Date.now() - st.since;
    if (gone > F().WAIT_MS && l.kind !== 'waiting') return;
    st.timer = setTimeout(function () { tick(ctx, st); }, global.__addressPollMs || (gone < FAST_MS ? 5000 : 30000));
  }
  function tick(ctx, mine) {
    if (st !== mine || (ctx.currentRow && ctx.currentRow() !== st.row)) return;
    var was = line(ctx), next = function () { if (st === mine) follow(ctx); };
    if (!was || was.kind !== 'waiting' && Date.now() - st.since > F().WAIT_MS) return paint(ctx);
    if (was.kind === 'waiting') {
      readRows(ctx).then(function () { if (st !== mine) return; var is = line(ctx); if (!is || is.kind !== was.kind) paint(ctx); else follow(ctx); });
      return;
    }
    // Asana has it: has the workspace read it back?
    call('/rest/v1/properties?id=eq.' + encodeURIComponent(st.row.id) + '&select=asana').then(function (rows) {
      if (st !== mine) return;
      if (!rows || !rows[0] || F().unread(st.rows, { asana: rows[0].asana }, Date.now())) return next();
      stop();
      if (JP.reload) JP.reload();
    }, next);
  }
  // select=*, never the newest column by name: a read must not fail while the database is a step behind
  function readRows(ctx) {
    var mine = st;
    return call('/rest/v1/asana_writes?property_id=eq.' + encodeURIComponent(ctx.row.id) + '&field=eq.' + F().FIELD + '&select=*&order=asked_at.desc&limit=5')
      .then(function (rows) { if (st === mine) { st.rows = withAdded(rows || []); st.readAt = Date.now(); } }, function () { /* unreadable: the line stays as it was */ });
  }
  function readSwitch() {
    var mine = st;
    return call('/rest/v1/sync_state?kind=eq.' + F().KIND + '&select=kind,checked_at,ok,detail')
      .then(function (rows) { if (st === mine) { st.sw = (rows || [])[0] || null; st.at = Date.now(); } }, function () { /* unreadable: no link */ });
  }

  JP.addressAsk = {
    html: function (ctx) {
      if (!may(ctx)) return '';
      return '<div class="da ad" id="addrHost"><div id="addrControl"></div><div id="addrLineHost" role="status">' + (st.row === ctx.row && st.read ? lineHtml(ctx) : '') + '</div></div>';
    },
    wire: function (ctx) {
      if (!may(ctx)) return;
      if (st.row === ctx.row) {
        var draft = st.draft;
        st.ctx = ctx;
        if (st.read) paint(ctx);
        if (draft && $('addrBtn')) openForm(ctx, draft);
        if (st.busy) off(true);
        return;
      }
      stop();
      clearTimeout(st.idle);
      // the page read this listing again (something else on it was saved): a form half filled in opens as it was
      var same = !!st.row && st.row.id === ctx.row.id, kept = same && !st.busy ? st.draft || st.kept : null, since = same ? st.since : 0;
      st = fresh(ctx.row); st.ctx = ctx; st.since = since; st.kept = kept;   // kept: in case it is read again before this reading is back
      st.busy = !!out && out.id === ctx.row.id && !out.why;   // one sent before the page read the listing again is still on its way
      var mine = st;
      Promise.all([readRows(ctx), readSwitch()]).then(function () {
        if (st !== mine) return;
        st.read = true; st.kept = null;
        paint(st.ctx);
        if (kept && $('addrBtn')) openForm(st.ctx, kept);
        refused(st.ctx);
        if (st.busy) off(true);
      });
    }
  };
})(window);
