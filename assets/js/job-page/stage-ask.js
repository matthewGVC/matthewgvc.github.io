/* ============================================================
   JOB PAGE: "Something changed" (R3, D158), the control beside a New York listing's stage chip.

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
   Choosing a move asks once, saying what will happen, then calls ask_stage. Under the owner's View as the control is
   drawn disabled with "Preview only" and ask_stage is never called.

   Under the chip, one line from the listing's newest asana_writes row of field 'stage' (anyone who opens the page reads it):
     waiting or working, under 10 minutes old   "Marked lost by Ayuen at 3:40 pm. Asana is being updated."
     failed, under a day old                    "Asana could not be updated: <reason>. Nothing changed." and Try again,
                                                which asks for the same move again (a new row: the page cannot change one)
     done, until the stage has changed          "… Asana has been updated. This page catches up within a minute or two."
   While a line is waiting the page reads that one row again every few seconds (for 10 minutes at most) and reloads
   once the listing's stage has changed.
   ============================================================ */
(function (global) {
  'use strict';
  var JP = global.GVC_JP = global.GVC_JP || {};
  var FRESH_MS = 15 * 60 * 1000;      // the switch row must be this fresh (ask_stage's own rule)
  var WAIT_MS = 10 * 60 * 1000;       // a waiting or working row older than this is never written (the desktop app fails it)
  var DAY_MS = 24 * 60 * 60 * 1000;   // a failed row older than this is history: no line, and ask_stage's retry door is shut

  /* what each move is called on the menu, what the confirm sentence says, and the words of the line under the chip */
  var WORDS = {
    'lost':         { label: 'We lost it',               tells: function (n) { return n + ' was lost'; },                                   marked: 'Marked lost' },
    'withdrawn':    { label: 'The seller withdrew it',   tells: function (n) { return 'the seller withdrew ' + n; },                         marked: 'Marked withdrawn' },
    'paused':       { label: 'Pause it',                 tells: function (n) { return n + ' is paused, off the market for now'; },           marked: 'Marked paused' },
    'back':         { label: 'It\'s back',               tells: function (n) { return n + ' is back, in Prep until someone lists it'; },      marked: 'Marked back' },
    'fell-through': { label: 'The deal fell through',    tells: function (n) { return 'the deal on ' + n + ' fell through, and it is Active again'; }, marked: 'Marked fallen through' }
  };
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

  var st = { row: null, sw: null, write: null, read: false, asking: null, msg: '', busy: false, timer: null, since: 0 };

  function SM() { return global.GVC_STAGE_MOVES; }
  function call(path, init) { return global.GVC_PROPS.call(path, init); }
  function now() { return Date.now(); }
  function age(iso) { var t = Date.parse(iso); return isNaN(t) ? Infinity : now() - t; }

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

  function firstName(n) { return String(n || '').trim().split(/\s+/)[0] || 'someone'; }
  function clock(iso) {
    var d = new Date(iso), h = d.getHours(), m = d.getMinutes();
    return isNaN(d) ? '' : (h % 12 || 12) + ':' + (m < 10 ? '0' : '') + m + (h < 12 ? ' am' : ' pm');
  }
  function moveOf(w) { var v = w && w.value; return typeof v === 'string' && WORDS[v] ? v : null; }
  function reason(w) {
    var t = String((w && w.error) || '').trim().replace(/[.\s]+$/, '');
    if (global.GVC_WORDS) t = global.GVC_WORDS.plain(t);
    return t || 'no reason was given';
  }

  /* the line under the chip: { kind: 'waiting' | 'failed' | 'done', text, move } or null */
  function lineOf(ctx) {
    var w = st.write, move = moveOf(w);
    if (!w || !move || !ctx.row || w.property_id !== ctx.row.id) return null;
    var who = WORDS[move].marked + ' by ' + firstName(w.asked_by) + (clock(w.asked_at) ? ' at ' + clock(w.asked_at) : '') + '.';
    if (w.status === 'waiting' || w.status === 'working') return age(w.asked_at) < WAIT_MS ? { kind: 'waiting', move: move, text: who + ' Asana is being updated.' } : null;
    if (w.status === 'failed') return age(w.asked_at) < DAY_MS ? { kind: 'failed', move: move, text: 'Asana could not be updated: ' + reason(w) + '. Nothing changed.' } : null;
    if (w.status === 'done') {
      var to = SM() && SM().of(move) ? SM().of(move).to : null;
      if (ctx.row.stage === to || age(w.done_at || w.asked_at) >= WAIT_MS) return null;   // the stage has changed (or this is old news): nothing to say
      return { kind: 'done', move: move, text: who + ' Asana has been updated. This page catches up within a minute or two.' };
    }
    return null;
  }

  function controlHtml(ctx) {
    var esc = ctx.esc, moves = movesOf(ctx);
    if (!moves.length) return '';
    if (ctx.me && ctx.me.preview) {
      return '<button class="b sm" type="button" id="stageAskBtn" disabled>Something changed</button><span class="sa-pre" id="stageAskPreview">Preview only</span>';
    }
    return '<details class="more sa-menu" id="stageAsk"><summary class="b sm" id="stageAskBtn">Something changed</summary><div class="more-pop" id="stageAskMenu">' +
      moves.map(function (k) { return '<button class="b" type="button" data-stage-move="' + esc(k) + '">' + esc(WORDS[k].label) + '</button>'; }).join('') + '</div></details>';
  }
  function lineHtml(ctx) {
    var esc = ctx.esc, out = '';
    if (st.asking && WORDS[st.asking]) {
      out += '<div class="sa-ask" id="stageConfirm" role="group" aria-label="Confirm the change"><p id="stageConfirmText">' +
        esc('This tells Asana ' + WORDS[st.asking].tells(ctx.job.name) + '. Nobody is emailed. Elliman\'s site is not changed by this.') + '</p>' +
        '<div class="fbtn"><button class="b sm primary" type="button" id="stageYes"' + (st.busy ? ' disabled' : '') + '>Tell Asana</button>' +
        '<button class="b sm" type="button" id="stageNo"' + (st.busy ? ' disabled' : '') + '>Cancel</button></div></div>';
    } else {
      var l = lineOf(ctx);
      if (l) {
        var retry = '';
        if (l.kind === 'failed' && fits(ctx) && may(ctx) && switchOn(st.sw)) {
          retry = ctx.me && ctx.me.preview ? ' <button class="linkb" type="button" id="stageRetry" disabled>Try again</button> <span class="sa-pre">Preview only</span>'
            : ' <button class="linkb" type="button" id="stageRetry" data-stage-move="' + esc(l.move) + '"' + (st.busy ? ' disabled' : '') + '>Try again</button>';
        }
        out += '<p class="sa-line' + (l.kind === 'failed' ? ' bad' : '') + '" id="stageLine" data-state="' + l.kind + '" role="status">' + esc(l.text) + retry + '</p>';
      }
    }
    return out + '<p class="fmsg" id="stageMsg" role="alert">' + esc(st.msg) + '</p>';
  }

  function paint(ctx) {
    var a = document.getElementById('stageAskHost'), b = document.getElementById('stageLineHost');
    if (!a || !b) return;
    a.innerHTML = controlHtml(ctx);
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
    st.busy = true; st.msg = '';
    paint(ctx);
    call('/rest/v1/rpc/ask_stage', { method: 'POST', body: JSON.stringify({ p_id: ctx.row.id, p_move: move }) }).then(function (r) {
      var row = Array.isArray(r) ? r[0] : r;
      st.busy = false; st.asking = null;
      // the answer is the row that was added; if it didn't come back whole, read it
      if (row && row.property_id === ctx.row.id && row.status) { st.write = row; st.since = now(); paint(ctx); }
      else readWrite(ctx).then(function () { st.since = now(); paint(ctx); });
    }, function (e) {
      st.busy = false; st.asking = null; st.msg = said(e);
      paint(ctx);
      var btn = document.getElementById('stageAskBtn');
      if (btn) btn.focus();
    });
  }

  function bind(ctx) {
    var menu = document.getElementById('stageAsk');
    if (menu) {
      menu.addEventListener('click', function (e) {
        var b = e.target.closest && e.target.closest('button[data-stage-move]');
        if (!b) return;
        menu.open = false;
        st.asking = b.getAttribute('data-stage-move'); st.msg = '';
        paint(ctx);
        var yes = document.getElementById('stageYes');
        if (yes) yes.focus();
      });
      // Escape closes the menu and gives the focus back to its button
      menu.addEventListener('keydown', function (e) {
        if (e.key === 'Escape' && menu.open) { menu.open = false; var s = document.getElementById('stageAskBtn'); if (s) s.focus(); }
      });
    }
    var yes = document.getElementById('stageYes'), no = document.getElementById('stageNo'), retry = document.getElementById('stageRetry');
    if (yes) yes.addEventListener('click', function () { send(ctx, st.asking); });
    if (no) no.addEventListener('click', function () { st.asking = null; paint(ctx); var s = document.getElementById('stageAskBtn'); if (s) s.focus(); });
    if (retry && !retry.disabled) retry.addEventListener('click', function () { send(ctx, retry.getAttribute('data-stage-move')); });
  }
  // a click anywhere else closes the menu (set once; the page's own More menu does the same)
  document.addEventListener('click', function (e) {
    var m = document.getElementById('stageAsk');
    if (m && m.open && !m.contains(e.target)) m.open = false;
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
        if (!is || !was || is.kind !== was.kind) { if (!is || is.kind === 'failed') stop(); if (!st.asking) paint(ctx); }
      });
    }, global.__stagePollMs || 5000);   // (the page's tests set their own, faster, tick)
  }

  JP.stageAsk = {
    /* the hosts' contents from what is known now (nothing before the first read lands) */
    html: function (ctx) {
      if (!ctx.row || st.row !== ctx.row || !st.read) return { control: '', line: '' };
      return { control: controlHtml(ctx), line: lineHtml(ctx) };
    },
    /* after each draw: a new listing (or a reload) reads the switch and the newest ask once, then paints; a redraw of the same load only wires */
    wire: function (ctx) {
      if (!document.getElementById('stageAskHost')) return;
      if (ctx.row && st.row === ctx.row) { if (st.read) { bind(ctx); follow(ctx); } return; }
      stop();
      st = { row: ctx.row, sw: null, write: null, read: false, asking: null, msg: '', busy: false, timer: null, since: 0 };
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
