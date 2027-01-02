/* ============================================================
   JOB PAGE: "Change the dates" (R9, D171), the quiet link under a listing's dates in its Stages and dates card.

     GVC_JP.datesAsk.html(ctx)  → the date list, then (on a listing) the link: what "All dates" opens
     GVC_JP.datesAsk.line(ctx)  → the status line's place, above that and always in sight (waiting, failed, newer in Asana...)
     GVC_JP.datesAsk.can(ctx), open(ctx, key) → may the form open now with an Exclusive starts box; open it with the focus on that box
     GVC_JP.datesAsk.saved(ctx) → { key: day } the dates a change of ours put in Asana that this page's copy doesn't hold yet (stage-ask.js); never one still on its way
     GVC_JP.datesAsk.wire(ctx)  → reads the listing's last five changes and, for a person who may change them, the switch (once per
                                  page load), draws, wires

   Asana stays the master of these dates. The form asks the database (ask_fix, migrations 0051 and 0085) for any number of them at once;
   the desktop app compares Asana with what the person saw, writes once and marks the row; the normal read brings the date back. What each
   date may be and every sentence are assets/js/asana-fix.js.

   The link is drawn only when the listing fits (GVC_ASANA_FIX.fits), the person may change it (GVC_SEES 'fixInAsana' and mayEdit) and the
   switch row (sync_state, kind 'fix-write') says this market is on, as it stood when the page read it. While the desktop app has gone quiet it is
   drawn disabled, and a line says why. Under View as it is drawn disabled, "Preview only", and
   nothing is ever sent. Everyone who can open the page sees the new date itself; nobody else gets the link or the status line.

   The form is one <dialog>: on a phone (640px and under) a sheet from the bottom, opened as a modal; wider, a panel under the link that
   the card grows around, so it covers nothing. A redraw of the page keeps an open form and what was typed. Its dates are Asana's own, never `milestones` (a milestone can be one kept from
   an earlier task: that shows as a hint with Use it, never for the pitch, est. listing or board dates).
   Which boxes show is GVC_ASANA_FIX.formParts: the stage's own and any date Asana holds, the rest behind "More dates", which opens by itself
   for a date inside it that was asked for, typed, just cleared or focused from elsewhere, and stays open over a redraw. Clearing a date asks once, and so does a date whose year may be a slip (GVC_ASANA_FIX.yearOdd), and so does a Listed
   date (0086): Asana may add Just Listed steps and tell people (GVC_ASANA_FIX.listedAsk). A refusal is said in the form, which keeps what was typed.

   While a change is on its way the page asks every 5 seconds for 2 minutes, then every 30, and stops at 10 minutes. "Look again" waits
   the same way until the workspace holds the newer date Asana gave, then opens the form with Asana's date and the person's own beside it.
   ============================================================ */
(function (global) {
  'use strict';
  var JP = global.GVC_JP = global.GVC_JP || {};
  var PHONE = '(max-width:640px)', FAST_MS = 2 * 60000;
  var FX = function () { return global.GVC_ASANA_FIX; };
  var again = null;   // "Look again" across the page's own reload: { id, row, since, late, ready }
  var out = null;     // a change on its way, across the page's own reload: { id, set, seen, mine, why }; why: it was refused, and the form that says so isn't open yet
  var st = fresh(null);
  function fresh(row) { return { row: row, ctx: null, added: null, sw: null, at: 0, rows: [], readAt: 0, read: false, seen: {}, mine: {}, draft: null, more: false, sure: {}, asking: '', askedAt: 0, busy: false, timer: null, since: 0 }; }

  function $(id) { return document.getElementById(id); }
  function call(path, init) { return global.GVC_PROPS.call(path, init); }
  function preview(ctx) { return !!(ctx.me && ctx.me.preview); }
  function kind(ctx) { return ctx.row && ctx.row.kind; }

  function fits(ctx) { return ctx.kind === 'listing' && !ctx.dev && !!FX() && FX().fits(ctx.row); }
  /* a person who may change this listing's dates, whatever the switch says */
  function may(ctx) { return fits(ctx) && !!ctx.see && ctx.see.can('fixInAsana') && ctx.see.mayEdit(ctx.row); }
  function held(ctx) { return FX().stored(ctx.row); }
  function asOf() { return FX().asOf(st.rows, st.readAt, Date.now()); }   // never said to be late before it has been read again
  function line(ctx) { return FX().lineOf(st.rows, held(ctx), kind(ctx), asOf()); }
  function laid(ctx) { return fits(ctx) && st.row === ctx.row ? FX().overlay(st.rows, held(ctx), asOf()) : {}; }
  /* the dates as the person sees them now: Asana's, with their own change laid over it until it is read back */
  function seenNow(ctx) { return Object.assign(held(ctx), laid(ctx)); }
  /* the form's dates: the ones this stage and this kind of deal have and this task has a field for (asana-fix.js: formParts) */
  function parts(ctx, h) { return FX().formParts(ctx.row.stage, kind(ctx), h); }
  function keys(ctx) { var p = parts(ctx, held(ctx)); return p.main.concat(p.more); }
  function canAsk(ctx) { return free(ctx) && FX().isOn(st.sw, ctx.row.market, st.at); }
  function away(ctx) { return free(ctx) && FX().isAway(st.sw, ctx.row.market, st.at); }
  function free(ctx) { var l = line(ctx); return may(ctx) && keys(ctx).length > 0 && !(l && l.kind === 'waiting'); }

  /* ---------- the list ---------- */
  function own(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function datesOf(ctx) {
    var W = ctx.W, over = laid(ctx), today = W.today(new Date());
    var list = (ctx.job.dates || []).filter(function (d) { return !(d.key in over); });
    Object.keys(over).forEach(function (k) {
      if (over[k] && W.DATE_LABEL[k]) list.push({ key: k, label: W.dateLabel(k, over[k] > today, kind(ctx)), on: over[k] });
    });
    // the exclusive's two dates go by the form's words here, done or ahead: one name each on this card (the rest of the site keeps DATE_LABEL)
    if (FX()) list = list.map(function (d) { return /^exclusive(On|ExpiresOn)$/.test(d.key) ? Object.assign({}, d, { label: FX().label(d.key, kind(ctx)) }) : d; });
    return list.sort(function (a, b) { return a.on < b.on ? -1 : a.on > b.on ? 1 : 0; });
  }
  function listHtml(ctx) {
    var today = ctx.W.today(new Date()), list = datesOf(ctx);
    return list.length ? '<ul class="sd" id="dealDates">' + list.map(function (d) {
      var ahead = d.on > today && !d.old;   // today's date has happened: the same line datesOf (workspace-data.js) draws for "planned"
      return '<li' + (ahead ? ' class="ahead"' : '') + '><span class="k">' + ctx.esc(d.label) + '</span><span class="v">' + ctx.esc(ctx.W.fmtDayYear(d.on)) + '</span></li>';
    }).join('') + '</ul>' : '';
  }

  /* ---------- the status line and the link ---------- */
  function asanaLink(ctx, words) {
    var url = String((ctx.row.asana && ctx.row.asana.permalink) || '');
    return /^https:\/\/app\.asana\.com\//.test(url) ? '<a href="' + ctx.esc(url) + '" target="_blank" rel="noopener">' + ctx.esc(words) + '</a>' : ctx.esc(words);
  }
  function looking(ctx) { return again && again.id === ctx.row.id ? again : null; }
  function lineHtml(ctx) {
    var l = line(ctx), a = looking(ctx), esc = ctx.esc;
    if (a && !a.ready) {
      return a.late ? '<p class="sa-line" id="datesLine" data-state="late" tabindex="-1">' + esc(FX().CLOSED_WORDS.waited).replace('Look at it in Asana', asanaLink(ctx, 'Look at it in Asana')) + '</p>'
        : '<p class="sa-line" id="datesLine" data-state="reading" tabindex="-1">' + esc(FX().CLOSED_WORDS.reading) + '</p>';
    }
    if (!l) return '';
    var off = preview(ctx) || st.busy ? ' disabled' : '', on = FX().isOn(st.sw, ctx.row.market, st.at);
    // only where the form has a box for it: a zip or an Elliman link is put right on its Errors line, not here
    var c = FX().changes(l.row.value), here = keys(ctx).some(function (k) { return k in c; });
    var act = l.act && on && here ? ' <button class="linkb" type="button" id="datesAct"' + off + '>Look again</button>' +
      (preview(ctx) ? ' <span class="sa-pre">Preview only</span>' : '') : '';
    return '<p class="sa-line' + (/^(newer|failed|old|unsure)$/.test(l.kind) ? ' bad' : '') + '" id="datesLine" data-state="' + l.kind + '" tabindex="-1">' +
      esc(l.text).replace('Check Asana', asanaLink(ctx, 'Check Asana')) + act + '</p>';
  }
  function controlHtml(ctx) {
    var gone = away(ctx);
    if (!gone && !canAsk(ctx)) return '';
    var word = datesOf(ctx).length ? 'Change the dates' : 'Add the dates';
    if (gone) return '<button class="sa-trig" type="button" id="datesBtn" disabled aria-describedby="datesAway">' + word + '</button><p class="sa-line sa-quiet" id="datesAway">' + ctx.esc(FX().awaySays('the dates')) + '</p>';
    return preview(ctx) ? '<button class="sa-trig" type="button" id="datesBtn" disabled>' + word + '</button> <span class="sa-pre">Preview only</span>'
      : '<button class="sa-trig" type="button" id="datesBtn" aria-haspopup="dialog" aria-expanded="false">' + word + '</button><dialog class="sa-sheet da-sheet" id="datesSheet"></dialog>';
  }

  /* ---------- the form ---------- */
  function sheet() { return $('datesSheet'); }
  function hint(ctx, k) {
    var F = FX(), esc = ctx.esc, out = '', v = st.seen[k], kept = ((((ctx.row.asana || {}).kept) || {}).dates || {})[k];
    if (F.HINTS[k]) out += '<small id="dah-' + k + '">' + esc(k === 'closedOn' && kind(ctx) === 'rental' ? 'Only once the lease has started.' : F.HINTS[k]) + '</small>';
    var other = k in st.mine && !F.same(st.mine[k], v) ? { on: st.mine[k], says: st.mine[k] ? 'You asked for ' + F.words(st.mine[k]) + '.' : 'You asked to clear it.' }
      : !v && kept && !F.TABLE[k].quiet ? { on: String(kept).slice(0, 10), says: 'An earlier task had ' + F.words(kept) + '.' } : null;
    if (other) out += '<small>' + esc(other.says) + ' <button class="linkb" type="button" data-use-date="' + esc(other.on || '') + '" data-for="' + k + '" aria-label="Use it for ' + esc(F.label(k, kind(ctx))) + '">Use it</button></small>';
    return out;
  }
  /* did a change of ours, on its way or landed in the last ten minutes, clear this date? */
  function cleared(k) {
    return st.rows.some(function (w) {
      var p = w.field === 'fix' && w.status !== 'failed' && w.value && w.value[k];
      return !!p && p.to === null && p.from !== null && Date.now() - Date.parse(w.asked_at) < FX().WAIT_MS;
    });
  }
  function field(ctx, k) {
    var F = FX(), esc = ctx.esc;
    return '<div class="da-f"><label for="da-' + k + '">' + esc(F.label(k, kind(ctx))) + '</label><input class="inp" type="date" id="da-' + k + '" data-key="' + k + '" value="' + esc(st.seen[k] || '') + '"' +
      (F.HINTS[k] ? ' aria-describedby="dah-' + k + '"' : '') + '>' + hint(ctx, k) + '</div>';
  }
  function boxesHtml(ctx) {
    var p = parts(ctx, st.seen), grid = function (list) { return '<div class="da-grid">' + list.map(function (k) { return field(ctx, k); }).join('') + '</div>'; };
    // asked for, typed or just cleared: never out of sight. Once open it stays so over a redraw (st.more)
    if (p.more.some(function (k) { return k in st.mine || (k in st.draft && !FX().same(st.draft[k], st.seen[k])) || cleared(k); })) st.more = true;
    return grid(p.main) + (p.more.length ? '<details class="da-more" id="datesMore"' + (st.more ? ' open' : '') + '><summary>More dates</summary>' + grid(p.more) + '</details>' : '');
  }
  function formHtml(ctx) {
    var F = FX(), esc = ctx.esc;
    return '<form id="datesForm" novalidate><h3 class="sa-h" id="datesH" tabindex="-1">' + esc($('datesBtn').textContent) + '</h3><p class="sa-note">' + esc(F.WHERE) + '</p>' +
      boxesHtml(ctx) + '<div class="da-foot"><p class="fmsg" id="datesErr" role="alert"></p><div class="sa-yn"><button class="b primary" type="submit" id="datesSave" disabled>Save to Asana</button>' +
      '<button class="b ghost" type="button" id="datesCancel">Cancel</button></div></div></form>' +
      '<div id="datesSure" hidden><p class="sa-say" id="datesSureText" tabindex="-1"></p><div class="sa-yn"><button class="b primary" type="button" id="datesYes"></button><button class="b ghost" type="button" id="datesBack">Back</button></div></div>';
  }
  /* { set } what differs from what the person saw, or { bad } a sentence about a half-typed date */
  function typed(ctx) {
    var set = {}, bad = '';
    [].slice.call(sheet().querySelectorAll('input[data-key]')).forEach(function (i) {
      var k = i.getAttribute('data-key'), v = i.value || null;
      if (i.validity && i.validity.badInput) bad = bad || 'Pick a day for ' + FX().label(k, kind(ctx)) + '.';   // half typed: never read as cleared
      else if (!FX().same(v, st.seen[k])) set[k] = v;
    });
    return { set: set, bad: bad };
  }
  function changed(ctx) { var t = typed(ctx); return !!t.bad || Object.keys(t.set).length > 0; }
  function err(text) { var e = $('datesErr'); if (e) e.textContent = text; }
  /* `sure`: a question, `yes`: its button's words. None: back to the form, where nothing has been answered yet */
  function step(sure, yes, focus) {
    var d = sheet();
    if (!sure) st.sure = {}; else $('datesYes').textContent = yes;
    $('datesForm').hidden = !!sure; $('datesSure').hidden = !sure;
    if (sure) { d.setAttribute('role', 'alertdialog'); d.setAttribute('aria-labelledby', 'datesSureText'); $('datesSureText').textContent = sure; if (focus !== false) $('datesSureText').focus(); }
    else { d.removeAttribute('role'); d.setAttribute('aria-labelledby', 'datesH'); if (focus !== false) $('datesH').focus(); }
  }
  /* `draft`: what was typed before the page drew itself again ({ key: value }); the form then opens as it was */
  function openForm(ctx, mine, draft) {
    var d = sheet(), btn = $('datesBtn'), at = document.activeElement;
    if (!d || d.open || st.busy) return;
    JP.fold.set('dates', true);   // it opens under the dates, also from "Look again"
    if (!draft) { st.seen = seenNow(ctx); st.mine = mine || {}; }
    st.draft = draft || {};
    d.innerHTML = formHtml(ctx);
    Object.keys(st.draft).forEach(function (k) { if ($('da-' + k)) $('da-' + k).value = st.draft[k]; });
    $('datesSave').disabled = !changed(ctx);
    if (global.matchMedia(PHONE).matches && d.showModal) d.showModal(); else d.show();
    btn.setAttribute('aria-expanded', 'true');
    step(null, null, draft ? false : undefined);
    // opened again by itself: the person may be typing somewhere else, and show() takes the cursor to the form
    if (draft && at && at !== document.body && at.isConnected && !d.contains(at)) at.focus({ preventScroll: true });
  }
  function closeForm(focus) {
    var d = sheet(), btn = $('datesBtn');
    st.draft = null; st.more = false;
    if (d) { if (d.open) d.close(); d.innerHTML = ''; }
    if (btn) { btn.setAttribute('aria-expanded', 'false'); if (focus !== false) btn.focus(); }
  }
  function isOpen() { return !!(sheet() && sheet().open); }

  function save(ctx) {
    var today = FX().nyDay(Date.now()), t = typed(ctx), no = t.bad || FX().refuse(t.set, ctx.row, today, st.seen);
    if (no) {
      // it may be about a date behind a shut "More dates"
      var m = $('datesMore'), ins = m && !m.open ? [].slice.call(m.querySelectorAll('input')) : [];
      if (ins.some(function (i) { return i.validity.badInput || i.value !== String(st.seen[i.dataset.key] || ''); })) { m.open = true; st.more = true; }
      step(null, null, false); err(no); return;
    }
    err('');
    var gone = Object.keys(t.set).filter(function (k) { return t.set[k] === null; });
    if (gone.length && !st.sure.clear) { st.asking = 'clear'; step(FX().clearAsk(gone, kind(ctx)), 'Yes, clear it'); return; }
    var odd = Object.keys(t.set).filter(function (k) { return t.set[k] !== null && FX().yearOdd(k, t.set[k], today); });
    if (odd.length && !st.sure.year) { st.asking = 'year'; st.askedAt = Date.now(); step(FX().yearAsk(odd.map(function (k) { return [FX().label(k, kind(ctx)), t.set[k]]; })), 'Yes, save it'); return; }
    if (own(t.set, 'listedOn') && !st.sure.listed) {
      st.asking = 'listed'; st.askedAt = Date.now(); step(FX().listedAsk(global.GVC_MARKETS.listedWords(ctx.row)), 'Yes, save it'); return;
    }
    send(ctx, FX().ask(t.set, st.seen));
  }
  /* the one call. Never under View as: the buttons that reach it are disabled there, and this refuses as well. */
  function send(ctx, set) {
    if (st.busy || preview(ctx)) return;
    st.busy = true;
    var o = out = { id: ctx.row.id, set: set, seen: st.seen, mine: st.mine, why: '' }, gone = function () { return !st.row || st.row.id !== o.id; };
    off(true);
    call('/rest/v1/rpc/ask_fix', { method: 'POST', body: JSON.stringify({ p_id: ctx.row.id, p_set: set }) }).then(function (r) {
      out = null;
      if (gone()) return;
      var row = Array.isArray(r) ? r[0] : r;
      st.busy = false; st.since = Date.now(); again = null;
      closeForm(false);
      if (row && row.id) { st.added = row; st.rows = withAdded(st.rows); st.readAt = Date.now(); }
      if (!st.read) return;   // the page is reading the listing again: it draws the line when it has
      off(false);
      paint(st.ctx);
      if ($('datesLine')) $('datesLine').focus();
    }, function (e) {
      if (gone()) { out = null; return; }
      o.why = FX().said(e);
      st.busy = false; off(false);
      refused(st.ctx);
    });
  }
  function off(on) { [].slice.call(document.querySelectorAll('#datesAskHost button, #datesLineHost button')).forEach(function (b) { b.disabled = on; }); }
  /* the change just made is in the list even when the read that filled it began before the save ended */
  function withAdded(rows) { return st.added && !rows.some(function (x) { return x.id === st.added.id; }) ? [st.added].concat(rows) : rows; }
  /* the page drew itself again, read the listing again, or the form was closed, while the change was on its way: it comes back as it was typed, with the reason */
  function refused(ctx) {
    var o = out;
    if (!o || !o.why || !st.read) return;
    out = null;
    if (!sheet()) {   // the link is gone, or shut: the listing's dates can't be changed any more (another change is on its way, say): the reason goes under the page's buttons
      if ($('actMsg')) $('actMsg').textContent = (o.why === FX().LOST ? '' : 'The dates weren\'t changed. ') + o.why;
      return;
    }
    if (!isOpen()) {
      var typedIn = {}; Object.keys(o.set).forEach(function (k) { typedIn[k] = o.set[k].to || ''; });
      st.seen = o.seen; st.mine = o.mine;
      openForm(ctx, null, typedIn);
    }
    if (isOpen()) { step(null); err(o.why); }
  }
  function look(ctx, w) {
    var a = again = { id: ctx.row.id, row: w, since: Date.now(), late: false, ready: false };
    if (FX().caughtUp(w, held(ctx))) { a.ready = true; paint(ctx); return; }
    st.since = Date.now();
    paint(ctx);
    if ($('datesLine')) $('datesLine').focus();
  }

  function paint(ctx) {
    if (isOpen()) return;   // an open form is never drawn over
    if ($('dealDatesHost')) $('dealDatesHost').innerHTML = listHtml(ctx);
    if (!$('datesAskHost')) return;
    $('datesLineHost').innerHTML = lineHtml(ctx);
    // drawn again only when it would differ, so a read landing in the background never takes the focus off the link
    var h = controlHtml(ctx), c = $('datesControl');
    if (c._was !== h) { c.innerHTML = h; c._was = h; }
    bind(ctx);
    var a = looking(ctx);
    if (a && a.ready && $('datesBtn')) {
      again = null;
      var mine = FX().changes(a.row.value);
      $('datesLineHost').innerHTML = lineHtml(ctx); bind(ctx);
      if (!preview(ctx)) openForm(ctx, mine);
    }
    follow(ctx);
  }
  function bind(ctx) {
    var btn = $('datesBtn'), d = sheet(), act = $('datesAct');
    if (btn && !btn.disabled && !btn._da) { btn._da = true; btn.addEventListener('click', function () { if (isOpen()) closeForm(); else openForm(ctx); }); }
    if (act && !act.disabled && !act._da) {
      act._da = true;
      act.addEventListener('click', function () { var l = line(ctx); if (!l || preview(ctx) || st.busy || isOpen()) return; look(ctx, l.row); });
    }
    if (!d || d._da) return;
    d._da = true;
    d.addEventListener('submit', function (e) { e.preventDefault(); if (!st.busy) save(ctx); });
    var touched = function () { err(''); $('datesSave').disabled = !changed(ctx); [].slice.call(d.querySelectorAll('input[data-key]')).forEach(function (i) { st.draft[i.getAttribute('data-key')] = i.value; }); };
    d.addEventListener('input', touched);
    d.addEventListener('click', function (e) {
      if (e.target === d) {   // the dimmed page behind a phone's sheet: it closes only when nothing would be lost
        var r = d.getBoundingClientRect();
        if (d.matches(':modal') && e.clientY < r.top && !st.busy && !changed(ctx)) closeForm();
        return;
      }
      var sum = e.target.closest && e.target.closest('summary');   // "More dates" opened or shut by hand: kept over a redraw
      if (sum) { st.more = !sum.parentNode.open; return; }
      var b = e.target.closest && e.target.closest('button');
      if (!b || b.disabled) return;
      if (b.id === 'datesCancel') closeForm();
      else if (b.id === 'datesBack') step(null);
      else if (b.id === 'datesYes') {
        if (st.asking !== 'clear' && Date.now() - st.askedAt < 600) return;   // the second half of a double press on the button that stood here before: never a yes
        st.sure[st.asking] = true; save(ctx);
      }
      else if (b.hasAttribute('data-use-date')) { var i = $('da-' + b.getAttribute('data-for')); i.value = b.getAttribute('data-use-date'); i.focus(); touched(); }
    });
    // Escape: from the question back to the form, which keeps what was typed; from the form, shut. One press can come as both events
    var last = 0, esc = function (e) {
      e.preventDefault(); e.stopPropagation();
      if (st.busy || Date.now() - last < 50) return;
      last = Date.now();
      if (!$('datesSure').hidden) step(null); else closeForm();
    };
    d.addEventListener('cancel', esc);
    d.addEventListener('keydown', function (e) { if (e.key === 'Escape') esc(e); });
  }

  /* ---------- while it is on its way ---------- */
  function stop() { if (st.timer) { clearTimeout(st.timer); st.timer = null; } }
  function follow(ctx) {
    stop();
    var l = line(ctx), a = looking(ctx), wants = (l && (l.kind === 'waiting' || l.kind === 'done')) || (a && !a.ready && !a.late);
    if (!wants) return;
    if (!st.since) st.since = Date.now();
    var gone = Date.now() - st.since;
    st.timer = setTimeout(function () { tick(ctx, st); }, global.__datesPollMs || (gone < FAST_MS ? 5000 : 30000));
  }
  function tick(ctx, mine) {
    if (st !== mine || (ctx.currentRow && ctx.currentRow() !== st.row)) return;
    var was = line(ctx), a = looking(ctx);
    if (Date.now() - st.since > FX().WAIT_MS && !(was && was.kind === 'waiting')) { if (a) a.late = true; else { paint(ctx); stop(); return; } paint(ctx); return; }
    var next = function () { if (st === mine) follow(ctx); };
    if (was && was.kind === 'waiting') {
      readRows(ctx).then(function () { if (st !== mine) return; var is = line(ctx); if (!is || is.kind !== was.kind) paint(ctx); else follow(ctx); });
      return;
    }
    // Asana has it (or has something newer): has the workspace read it back?
    call('/rest/v1/properties?id=eq.' + encodeURIComponent(st.row.id) + '&select=asana').then(function (rows) {
      if (st !== mine || isOpen()) return next();
      var now = FX().stored({ asana: rows && rows[0] && rows[0].asana });
      if (a ? !FX().caughtUp(a.row, now) : FX().lineOf(st.rows, now, kind(ctx), Date.now())) return next();
      if (a) a.ready = true;
      stop();
      if (JP.reload) JP.reload();
    }, next);
  }
  // select=*, never the newest column by name: a read must not fail while the database is a step behind
  function readRows(ctx) {
    var mine = st;
    return call('/rest/v1/asana_writes?property_id=eq.' + encodeURIComponent(ctx.row.id) + '&field=eq.fix&select=*&order=asked_at.desc&limit=5')
      .then(function (rows) { if (st === mine) { st.rows = withAdded(rows || []); st.readAt = Date.now(); } }, function () { /* unreadable: the line stays as it was */ });
  }
  function readSwitch() {
    var mine = st;
    return call('/rest/v1/sync_state?kind=eq.fix-write&select=kind,checked_at,ok,detail')
      .then(function (rows) { if (st === mine) { st.sw = (rows || [])[0] || null; st.at = Date.now(); } }, function () { /* unreadable: no link */ });
  }

  JP.datesAsk = {
    saved: function (ctx) { return fits(ctx) && st.row === ctx.row ? FX().overlay((st.rows || []).filter(function (w) { return w.status === 'done'; }), held(ctx), Date.now()) : {}; },
    /* for the stage sheet (R11b): would this person's form open now, with a box for the day the exclusive started; and open it on one box */
    can: function (ctx) { return st.row === ctx.row && st.read && canAsk(ctx) && !preview(ctx) && keys(ctx).indexOf('exclusiveOn') !== -1 && !!$('datesBtn'); },
    open: function (ctx, key) {
      openForm(ctx);
      var i = isOpen() && $('da-' + key), m = i && i.closest('details');
      if (m) { m.open = true; st.more = true; }
      if (i) i.focus();
    },
    html: function (ctx) {
      return '<div id="dealDatesHost">' + listHtml(ctx) + '</div>' + (may(ctx) ? '<div class="da" id="datesAskHost"><div id="datesControl"></div></div>' : '');
    },
    line: function (ctx) { return may(ctx) ? '<div class="da" id="datesLineHost" role="status">' + (st.row === ctx.row && st.read ? lineHtml(ctx) : '') + '</div>' : ''; },
    wire: function (ctx) {
      if (!fits(ctx)) return;
      if (st.row === ctx.row) {
        var draft = st.draft;
        st.ctx = ctx;
        if (st.read) paint(ctx);
        if (draft && $('datesBtn')) openForm(ctx, null, draft);
        if (st.busy) off(true);
        return;
      }
      stop();
      // the page read this listing again (something else on it was saved): a form half filled in opens as it was
      var was = st.since, kept = st.row && st.row.id === ctx.row.id && st.draft && !st.busy ? { draft: st.draft, seen: st.seen, mine: st.mine, more: st.more } : null;
      st = fresh(ctx.row); st.ctx = ctx;
      st.busy = !!out && out.id === ctx.row.id && !out.why;   // one sent before the page read the listing again is still on its way
      if (looking(ctx)) st.since = was; else again = null;
      var mine = st;
      Promise.all([readRows(ctx), may(ctx) ? readSwitch() : null]).then(function () { if (st === mine) { st.read = true; paint(ctx); if (kept && $('datesBtn')) { st.seen = kept.seen; st.mine = kept.mine; st.more = kept.more; openForm(ctx, null, kept.draft); } refused(ctx); if (st.busy) off(true); } });
    }
  };
})(window);
