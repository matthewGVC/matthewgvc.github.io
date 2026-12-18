/* ============================================================
   JOB PAGE: "Something changed" (R3, D158), the quiet link in the header of a New York listing's Stages and dates card.

     GVC_JP.stageAsk.html(ctx)       → the two hosts' HTML: { control, line } (drawn from what has been read so far)
     GVC_JP.stageAsk.wire(ctx)       → reads the switch and the listing's newest ask (once per page load), draws, wires

   The person who learns a listing was lost says it here, once. The page then asks the database (ask_stage, migration
   0043), which adds one row for the desktop app; that app tells Asana (the Listing Status, then the section), and the
   normal read brings the new stage back, usually within a minute. Nothing here changes the listing's stage itself:
   Asana stays the master of stage.

   The control is drawn only when ALL hold:
     - the page is a listing (not a pitch, a development or a development's one house), in New York, not a buy side,
       with an Asana task that is still there;
     - the viewer may mark a stage (GVC_SEES 'markStage': owner, admin, ops) and, for an ops manager, the listing is in
       one of their markets;
     - the switch is on and fresh: the sync_state row of kind 'stage-write' is ok, says 'on' or 'on+deals', and was
       checked in the last 15 minutes (the desktop app writes it each minute, so a stopped app closes the door);
     - the move table (assets/js/stage-moves.js) offers at least one move from the listing's stored stage. A deal stage
       (Accepted offer, In contract) offers its moves only when the switch says 'on+deals'.

   How it is drawn (the styles are in workspace/job/index.html):
     - the trigger is a text link with a small chevron, right-aligned in the card's header: no fill, never a pill;
     - it opens one native <dialog>. On a phone (640px and under) that is a sheet from the bottom of the screen, opened
       as a modal: the focus stays inside it, Escape and a tap outside close it. On a wider screen it is a popover under
       the trigger, and the card grows for as long as it is open so that the popover covers nothing outside the card;
     - inside: "What changed on <listing>?", the moves as plain rows, Cancel last. The arrow keys move between rows.
       Choosing a row replaces the rows with the one confirm step (an alertdialog; the focus goes to its sentence, not
       to Yes): what happens, "Elliman's site is not changed by this.", then Yes and Cancel. Yes calls ask_stage, once;
     - closing it, however it closes, gives the focus back to the trigger.
   Under the owner's View as the trigger is drawn disabled with "Preview only" and ask_stage is never called.

   Under the listing's name, one line from its newest asana_writes row of field 'stage' (anyone who opens the page reads it):
     waiting or working, under 10 minutes old   "Avery marked it lost at 3:40 pm. Asana is updating."
     done, until the stage has changed          "Asana has been updated. The stage here follows in a minute."
     failed, under a day old                    "Asana could not be updated: <reason>." then "Nothing changed." only when
                                                nothing was written, and Try again, which asks for the same move again
                                                (a new row: the page cannot change one)
   The reason is the desktop app's own words (helper/asana-write.js, STAGE_SAY). Two of them the page reads for itself:
   exactly "partly updated" (the status was written, the section was not) is shown as "Asana was partly updated. Try
   again to finish."; and after a reason ending "Check Asana" (nobody knows what was written), or a failure with no
   reason at all, "Nothing changed." is left off.
   While a line is waiting the page reads that one row again every few seconds (for 10 minutes at most) and reloads
   once the listing's stage has changed.
   ============================================================ */
(function (global) {
  'use strict';
  var JP = global.GVC_JP = global.GVC_JP || {};
  var FRESH_MS = 15 * 60 * 1000;      // the switch row must be this fresh (ask_stage's own rule)
  var WAIT_MS = 10 * 60 * 1000;       // a waiting or working row older than this is never written (the desktop app fails it)
  var DAY_MS = 24 * 60 * 60 * 1000;   // a failed row older than this is history: no line, and ask_stage's retry door is shut
  var PHONE = '(max-width:640px)';    // the sheet from the bottom; wider, the popover under the trigger

  /* each move: its row in the list, the confirm sentence and its Yes, and what the waiting line says was done */
  var WORDS = {
    'lost':         { label: 'We lost it',             says: function (n) { return 'We lost ' + n + '.'; },                                        yes: 'Yes, we lost it',             did: 'marked it lost' },
    'withdrawn':    { label: 'The seller withdrew it', says: function (n) { return 'The seller withdrew ' + n + '.'; },                            yes: 'Yes, the seller withdrew it', did: 'marked it withdrawn' },
    'paused':       { label: 'Off the market for now', says: function (n) { return n + ' is off the market for now.'; },                           yes: 'Yes, off the market for now', did: 'took it off the market for now' },
    'fell-through': { label: 'The deal fell through',  says: function (n) { return 'The deal on ' + n + ' fell through. It goes back to Active.'; }, yes: 'Yes, the deal fell through',  did: 'marked the deal as fallen through' },
    'back':         { label: 'It\'s back',             says: function (n) { return n + ' is back. It goes to Prep.'; },                             yes: 'Yes, it\'s back',             did: 'marked it back on' }
  };
  var WILL = ' We\'ll update Asana. Nobody is emailed.';
  var NOTE = 'Elliman\'s site is not changed by this.';
  /* the two stored reasons the page reads for itself (helper/asana-write.js STAGE_SAY; scripts/test-asana-write.js holds both ends to them) */
  var PARTLY = 'partly updated';
  var UNSURE = / Check Asana$/;
  /* ask_stage's refusals, in plain words */
  var SAID = {
    'switched off': 'This is switched off right now. Change it in Asana instead.',
    'busy': 'Asana is being updated for this listing right now. Try again in a few minutes.',
    'too many': 'That is ten changes in an hour. Try again later, or change it in Asana.',
    'not from this stage': 'This listing has moved on since the page loaded. Reload the page.',
    'not this listing': 'This listing can\'t be changed here. Change it in Asana.',
    'bad move': 'This listing can\'t be changed here. Change it in Asana.'
  };
  var NOT_SENT = 'The change didn\'t go through. Nothing changed. Try again.';
  var CHEVRON = '<svg class="sa-chev" width="14" height="14" viewBox="0 0 12 12" aria-hidden="true" focusable="false"><path d="m 2.5 4.5 l 3.5 3.5 l 3.5 -3.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  var st = fresh(null);
  function fresh(row) { return { row: row, sw: null, write: null, read: false, open: false, asking: null, msg: '', busy: false, timer: null, since: 0, grew: null }; }

  function SM() { return global.GVC_STAGE_MOVES; }
  function call(path, init) { return global.GVC_PROPS.call(path, init); }
  function now() { return Date.now(); }
  function age(iso) { var t = Date.parse(iso); return isNaN(t) ? Infinity : now() - t; }
  function $(id) { return document.getElementById(id); }

  /* the listing this control is for at all (before the switch and the person are asked) */
  function fits(ctx) {
    var r = ctx.row;
    return !!(SM() && r && ctx.kind === 'listing' && !ctx.dev && r.market === 'NYC' && r.side !== 'buy' && r.asana_gid && !(r.asana && r.asana.gone));
  }
  function may(ctx) {
    var see = ctx.see, r = ctx.row;
    if (!see || !see.can('markStage')) return false;
    return !see.markets || see.markets.indexOf(r.market) !== -1;   // an ops manager: their own markets only (the database says the same)
  }
  function switchOn(sw) { return !!(sw && sw.ok === true && SM().isOn(sw.detail) && age(sw.checked_at) < FRESH_MS); }
  function movesOf(ctx) {
    if (!fits(ctx) || !may(ctx) || !switchOn(st.sw)) return [];
    return SM().movesFrom(ctx.row.stage, SM().hasDeals(st.sw.detail));
  }

  function firstName(n) { return String(n || '').trim().split(/\s+/)[0] || 'Someone'; }
  function clock(iso) {
    var d = new Date(iso), h = d.getHours(), m = d.getMinutes();
    return isNaN(d) ? '' : (h % 12 || 12) + ':' + (m < 10 ? '0' : '') + m + (h < 12 ? ' am' : ' pm');
  }
  function moveOf(w) { var v = w && w.value; return typeof v === 'string' && WORDS[v] ? v : null; }
  /* what a failed row says: the whole sentence for a half-done move, else the reason and whether nothing was written */
  function failed(w) {
    var raw = String((w && w.error) || '').trim().replace(/[.\s]+$/, '');
    if (raw === PARTLY) return 'Asana was partly updated. Try again to finish.';
    var t = global.GVC_WORDS ? global.GVC_WORDS.plain(raw) : raw;
    if (!t) return 'Asana could not be updated: no reason was given.';
    return 'Asana could not be updated: ' + t + '.' + (UNSURE.test(raw) ? '' : ' Nothing changed.');
  }

  /* the line under the name: { kind: 'waiting' | 'failed' | 'done', text, move } or null */
  function lineOf(ctx) {
    var w = st.write, move = moveOf(w);
    if (!w || !move || !ctx.row || w.property_id !== ctx.row.id) return null;
    if (w.status === 'waiting' || w.status === 'working') {
      if (age(w.asked_at) >= WAIT_MS) return null;
      return { kind: 'waiting', move: move, text: firstName(w.asked_by) + ' ' + WORDS[move].did + (clock(w.asked_at) ? ' at ' + clock(w.asked_at) : '') + '. Asana is updating.' };
    }
    if (w.status === 'failed') return age(w.asked_at) < DAY_MS ? { kind: 'failed', move: move, text: failed(w) } : null;
    if (w.status === 'done') {
      var to = SM() && SM().of(move) ? SM().of(move).to : null;
      if (ctx.row.stage === to || age(w.done_at || w.asked_at) >= WAIT_MS) return null;   // the stage has changed (or this is old news): nothing to say
      return { kind: 'done', move: move, text: 'Asana has been updated. The stage here follows in a minute.' };
    }
    return null;
  }

  /* the trigger and its (closed, empty) dialog; nothing at all when there is no move to offer */
  function controlHtml(ctx) {
    if (!movesOf(ctx).length) return '';
    if (ctx.me && ctx.me.preview) {
      return '<button class="sa-trig" type="button" id="stageAskBtn" disabled>Something changed</button><span class="sa-pre" id="stageAskPreview">Preview only</span>';
    }
    return '<button class="sa-trig" type="button" id="stageAskBtn" aria-haspopup="dialog" aria-expanded="false">Something changed' + CHEVRON + '</button>' +
      '<dialog class="sa-sheet" id="stageSheet"></dialog>';
  }
  /* what the open dialog holds: the rows, or (once a row is chosen) the one confirm step */
  function sheetHtml(ctx) {
    var esc = ctx.esc, name = ctx.job.name, off = st.busy ? ' disabled' : '';
    if (st.asking && WORDS[st.asking]) {
      return '<div id="stageConfirm"><p class="sa-say" id="stageConfirmText" tabindex="-1">' + esc(WORDS[st.asking].says(name) + WILL) + '</p>' +
        '<p class="sa-note" id="stageConfirmNote">' + esc(NOTE) + '</p>' +
        '<div class="sa-yn"><button class="b primary" type="button" id="stageYes"' + off + '>' + esc(WORDS[st.asking].yes) + '</button>' +
        '<button class="b ghost" type="button" id="stageNo"' + off + '>Cancel</button></div></div>';
    }
    return '<h3 class="sa-h" id="stageSheetH">' + esc('What changed on ' + name + '?') + '</h3><div class="sa-rows" id="stageAskMenu">' +
      movesOf(ctx).map(function (k) { return '<button class="sa-row" type="button" data-stage-move="' + esc(k) + '">' + esc(WORDS[k].label) + '</button>'; }).join('') +
      '<button class="sa-row sa-cancel" type="button" id="stageSheetCancel">Cancel</button></div>';
  }
  function lineHtml(ctx) {
    var esc = ctx.esc, out = '', l = lineOf(ctx);
    if (l) {
      var retry = '';
      if (l.kind === 'failed' && fits(ctx) && may(ctx) && switchOn(st.sw)) {
        retry = ctx.me && ctx.me.preview ? ' <button class="linkb" type="button" id="stageRetry" disabled>Try again</button> <span class="sa-pre">Preview only</span>'
          : ' <button class="linkb" type="button" id="stageRetry" data-stage-move="' + esc(l.move) + '"' + (st.busy ? ' disabled' : '') + '>Try again</button>';
      }
      out += '<p class="sa-line' + (l.kind === 'failed' ? ' bad' : '') + '" id="stageLine" data-state="' + l.kind + '" role="status">' + esc(l.text) + retry + '</p>';
    }
    return out + '<p class="fmsg" id="stageMsg" role="alert">' + esc(st.msg) + '</p>';
  }

  /* ---------- the sheet (a phone) or the popover (wider): one <dialog> ---------- */
  function sheet() { return $('stageSheet'); }
  function rows() { var d = sheet(); return d ? [].slice.call(d.querySelectorAll('button:not([disabled])')) : []; }
  /* fill the open dialog for the step it is on, and put the focus where that step wants it */
  function fill(ctx, focus) {
    var d = sheet();
    if (!d) return;
    d.innerHTML = sheetHtml(ctx);
    if (st.asking) { d.setAttribute('role', 'alertdialog'); d.setAttribute('aria-labelledby', 'stageConfirmText'); d.setAttribute('aria-describedby', 'stageConfirmNote'); }
    else { d.removeAttribute('role'); d.removeAttribute('aria-describedby'); d.setAttribute('aria-labelledby', 'stageSheetH'); }
    if (focus) { var to = st.asking ? $('stageConfirmText') : rows()[0]; if (to) to.focus(); }
    grow();
  }
  /* wider screens: the card grows while the popover is open, so the popover lies inside the card and covers no other control */
  function grow() {
    var d = sheet(), card = d && d.closest('.card');
    if (!card) return;
    if (st.grew !== null) { card.style.minHeight = st.grew; st.grew = null; }
    if (!d.open || global.matchMedia(PHONE).matches) return;
    var over = d.getBoundingClientRect().bottom + 12 - card.getBoundingClientRect().bottom;
    if (over > 0) { st.grew = card.style.minHeight || ''; card.style.minHeight = Math.ceil(card.getBoundingClientRect().height + over) + 'px'; }
  }
  function openSheet(ctx) {
    var d = sheet(), btn = $('stageAskBtn');
    if (!d || d.open || st.busy) return;
    st.open = true; st.asking = null; st.msg = '';
    var m = $('stageMsg'); if (m) m.textContent = '';
    if (global.matchMedia(PHONE).matches && d.showModal) d.showModal(); else d.show();
    if (btn) btn.setAttribute('aria-expanded', 'true');
    fill(ctx, true);
  }
  /* however it closes: shut, emptied, the card its own height again, and the focus back on the trigger */
  function closeSheet(focus) {
    var d = sheet(), btn = $('stageAskBtn');
    st.open = false; st.asking = null;
    if (d) { if (d.open) d.close(); grow(); d.innerHTML = ''; }
    if (btn) { btn.setAttribute('aria-expanded', 'false'); if (focus !== false) btn.focus(); }
  }

  function paint(ctx) {
    var a = $('stageAskHost'), b = $('stageLineHost');
    if (!a || !b) return;
    // an open sheet is never drawn over (a read landing behind it would close it under the person's finger)
    if (st.open && sheet() && sheet().open) fill(ctx, false);
    else {
      st.open = false; st.asking = null;
      // drawn again only when it would differ, so a read landing in the background never takes the focus off the trigger
      var h = controlHtml(ctx), was = $('stageAskBtn'), dis = !!(ctx.me && ctx.me.preview);
      if (!h || !was || was.disabled !== dis || !!sheet() === dis) { st.grew = null; a.innerHTML = h; }
    }
    b.innerHTML = lineHtml(ctx);
    bind(ctx);
    follow(ctx);
  }

  function said(e) {
    var m = String((e && e.message) || '');
    for (var k in SAID) if (Object.prototype.hasOwnProperty.call(SAID, k) && m.indexOf(k) !== -1) return SAID[k];
    if (global.GVC_WORDS && global.GVC_WORDS.refused(e)) return global.GVC_WORDS.REFUSED;
    return NOT_SENT;
  }

  /* the one call. Never under View as: the buttons that reach it are drawn disabled there, and this refuses as well. */
  function send(ctx, move) {
    if (st.busy || !WORDS[move] || (ctx.me && ctx.me.preview)) return;
    var inSheet = !!(sheet() && sheet().open);
    st.busy = true; st.msg = '';
    paint(ctx);
    var after = function () {
      st.busy = false;
      closeSheet(false);
      st.since = now();
      paint(ctx);
      var btn = $('stageAskBtn');
      if (inSheet && btn) btn.focus();   // the sheet is gone: the focus goes back to what opened it
    };
    call('/rest/v1/rpc/ask_stage', { method: 'POST', body: JSON.stringify({ p_id: ctx.row.id, p_move: move }) }).then(function (r) {
      var row = Array.isArray(r) ? r[0] : r;
      // the answer is the row that was added; if it didn't come back whole, read it
      if (row && row.property_id === ctx.row.id && row.status) { st.write = row; after(); }
      else readWrite(ctx).then(after);
    }, function (e) {
      st.msg = said(e);
      after();
    });
  }

  /* wired on each draw of the hosts; the dialog's own listeners are set once per dialog element */
  function bind(ctx) {
    var btn = $('stageAskBtn'), d = sheet(), retry = $('stageRetry');
    if (btn && !btn.disabled && !btn._sa) {
      btn._sa = true;
      btn.addEventListener('click', function () { if (sheet() && sheet().open) closeSheet(); else openSheet(ctx); });
    }
    if (d && !d._sa) {
      d._sa = true;
      d.addEventListener('click', function (e) {
        var t = e.target, b = t.closest && t.closest('button');
        if (t === d) {   // the dialog itself: on a phone that is the dimmed page behind the sheet (a tap outside)
          var r = d.getBoundingClientRect();
          if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) closeSheet();
          return;
        }
        if (!b || b.disabled) return;
        if (b.id === 'stageSheetCancel' || b.id === 'stageNo') closeSheet();
        else if (b.id === 'stageYes') send(ctx, st.asking);
        else if (b.hasAttribute('data-stage-move')) { st.asking = b.getAttribute('data-stage-move'); fill(ctx, true); }
      });
      // Escape closes it (a modal's own Escape arrives as `cancel`); the arrow keys move between rows; Tab stays inside
      d.addEventListener('cancel', function (e) { e.preventDefault(); if (!st.busy) closeSheet(); });
      d.addEventListener('keydown', function (e) {
        var list = rows(), at = list.indexOf(document.activeElement), to = null;
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (!st.busy) closeSheet(); return; }
        if (!list.length) return;
        if (e.key === 'ArrowDown' || e.key === 'ArrowRight') to = list[(at + 1) % list.length];
        else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') to = list[at <= 0 ? list.length - 1 : at - 1];
        else if (e.key === 'Home') to = list[0];
        else if (e.key === 'End') to = list[list.length - 1];
        else if (e.key === 'Tab') to = e.shiftKey ? (at <= 0 ? list[list.length - 1] : null) : (at === list.length - 1 ? list[0] : null);
        if (to) { e.preventDefault(); to.focus(); }
      });
    }
    if (retry && !retry.disabled) retry.addEventListener('click', function () { send(ctx, retry.getAttribute('data-stage-move')); });
  }
  // wider screens: a click anywhere outside the popover and its trigger closes it (set once; a phone's sheet is a modal)
  document.addEventListener('click', function (e) {
    var d = sheet(), host = $('stageAskHost');
    // (the click's own path, not contains(): a row that was just replaced by the confirm step is no longer in the page)
    var path = e.composedPath ? e.composedPath() : [];
    if (d && d.open && !st.busy && host && path.indexOf(host) === -1 && !host.contains(e.target)) closeSheet(false);
  });

  /* the two reads, each one row; `mine` is the load they belong to, so an answer that arrives after the page moved on is dropped */
  function readWrite(ctx) {
    var mine = st;
    return call('/rest/v1/asana_writes?property_id=eq.' + encodeURIComponent(ctx.row.id) + '&field=eq.stage&select=id,property_id,value,asked_by,status,error,asked_at,done_at&order=asked_at.desc&limit=1')
      .then(function (rows) { if (st === mine) st.write = (rows || [])[0] || null; }, function () { /* unreadable: the line stays as it was */ });
  }
  function readSwitch() {
    var mine = st;
    return call('/rest/v1/sync_state?kind=eq.stage-write&select=kind,checked_at,ok,detail')
      .then(function (rows) { if (st === mine) st.sw = (rows || [])[0] || null; }, function () { /* unreadable: no control */ });
  }

  /* while a line waits: the one row again every few seconds, 10 minutes at most; once Asana is written, the listing's
     stage (one column of one row) until it changes, then the page reloads with the new stage */
  function stop() { if (st.timer) { clearInterval(st.timer); st.timer = null; } }
  function follow(ctx) {
    var l = lineOf(ctx);
    if (!l || l.kind === 'failed') { stop(); return; }
    if (st.timer) return;
    if (!st.since) st.since = now();
    st.timer = setInterval(function () {
      var cur = ctx.currentRow && ctx.currentRow();
      if (!cur || cur !== st.row || now() - st.since > WAIT_MS) { stop(); return; }
      var was = lineOf(ctx);
      st.tick = (st.tick || 0) + 1;
      if (was && was.kind === 'done') {
        if (st.tick % 3) return;   // the stage comes back with the next read of Asana, about a minute: ask less often
        call('/rest/v1/properties?id=eq.' + encodeURIComponent(st.row.id) + '&select=stage').then(function (rows) {
          var s = rows && rows[0] && rows[0].stage;
          if (s && s !== st.row.stage) { stop(); if (JP.reload) JP.reload(); }
        }, function () { /* the next tick asks again */ });
        return;
      }
      readWrite(ctx).then(function () {
        var is = lineOf(ctx);
        if (!is || !was || is.kind !== was.kind) { if (!is || is.kind === 'failed') stop(); paint(ctx); }
      });
    }, global.__stagePollMs || 5000);   // (the page's tests set their own, faster, tick)
  }

  JP.stageAsk = {
    /* the hosts' contents from what is known now (nothing before the first read lands) */
    html: function (ctx) {
      if (!ctx.row || st.row !== ctx.row || !st.read) return { control: '', line: '' };
      return { control: controlHtml(ctx), line: lineHtml(ctx) };
    },
    /* after each draw: a new listing (or a reload) reads the switch and the newest ask once, then paints; a redraw of
       the same load only wires (the page drew the trigger closed, so anything that was open is gone) */
    wire: function (ctx) {
      if (!$('stageAskHost')) return;
      if (ctx.row && st.row === ctx.row) { if (st.read) { st.open = false; st.asking = null; st.grew = null; bind(ctx); follow(ctx); } return; }
      stop();
      st = fresh(ctx.row);
      // only a New York listing can have been asked about; the line is for everyone who opens it, and the switch is only
      // asked about where the control could be drawn
      if (!ctx.row || ctx.kind !== 'listing' || ctx.dev || ctx.row.market !== 'NYC') return;
      var mine = st;
      Promise.all([readWrite(ctx), fits(ctx) && may(ctx) ? readSwitch() : Promise.resolve()]).then(function () {
        if (st !== mine) return;   // the page moved on meanwhile
        st.read = true;
        paint(ctx);
      });
    },
    WORDS: WORDS
  };
})(window);
