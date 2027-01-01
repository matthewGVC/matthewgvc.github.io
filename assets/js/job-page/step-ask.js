/* ============================================================
   JOB PAGE: a finished step, ticked in Asana (migration 0070; Matt, 2026-12-28: "Yes workspace may tick items that are complete").

     GVC_JP.stepAsk.mark(ctx, t)      → a development's open step: the small circle that asks, or ''
     GVC_JP.stepAsk.under(ctx, t)     → the line under a step: the question, where it stands, why it failed, or a finished one's Undo
     GVC_JP.stepAsk.said(ctx)         → the line at the top of the Schedule card once a step is done, with its Undo
     GVC_JP.stepAsk.headNote(ctx)     → 'A change to check. ' for the card's heading while a step drawn there has a failure under it, or ''
     GVC_JP.stepAsk.wire(host, ctx, redraw)  → their controls, and the first read; redraw draws the card again
     GVC_JP.stepAsk.folder(ctx)       → a listing's Folder card: "Ticked in Asana: Create New Folder in Teams Files", with Undo ('' while there is none)
     GVC_JP.stepAsk.wireFolder(host, ctx)

   One step at a time, by the owner, admins and an ops manager in their own markets (GVC_SEES 'tickSteps'), while the desktop app's switch
   (sync_state 'step-write') names the market. On a development, while the desktop app has gone quiet, the circles and Undo stay, shut: dev-edit.js says why (quiet(ctx)). The page asks the database (ask_step, undo_step), the desktop app writes to Asana, and
   the page asks every few seconds how it went, and once a minute after ten minutes, for a day. A development's schedule is read back about every half hour, so a
   step done here is laid over it until Asana has been read since. Under View as nothing is sent. The words of a failure are GVC_ASANA_FIX.STEP's.
   ============================================================ */
(function (global) {
  'use strict';
  var JP = global.GVC_JP = global.GVC_JP || {};
  var MIN = 60000, DAY = 864e5, SHOW_FAIL = DAY;

  function STEP() { return global.GVC_ASANA_FIX.STEP; }
  function call(p, init) { return global.GVC_PROPS.call(p, init); }
  function preview(ctx) { return !!(ctx.me && ctx.me.preview); }
  function isDev(ctx) { return ctx.table === 'dev_projects'; }
  function may(ctx) { return !!ctx.see && ctx.see.can('tickSteps', ctx.row.market || null) && !(ctx.row.archived_at); }
  function age(iso) { var t = Date.parse(iso); return isNaN(t) ? Infinity : Date.now() - t; }
  function going(w) { return !!w && (w.status === 'waiting' || w.status === 'working'); }
  /* a page can hold both, a house and its development: each keeps its own state */
  function unit() {
  var st = { row: null, rows: [], on: false, away: false, read: false, open: null, busy: null, msg: {}, last: null, undoing: null, timer: null };
  function ready(ctx) { return st.row === ctx.row && st.read && may(ctx); }
  function newest(gid) { return st.rows.filter(function (w) { return String(w.task_gid) === String(gid); })[0] || null; }
  function lastDone(gid) {
    return st.rows.filter(function (w) { return String(w.task_gid) === String(gid) && w.status === 'done'; })
      .sort(function (a, b) { return Date.parse(b.done_at) - Date.parse(a.done_at); })[0] || null;
  }
  /* the tick that may be taken back: the last thing done to the step from here, really sent, within 30 days */
  function undoable(gid) {
    var w = lastDone(gid);
    return (st.on || st.away) && w && w.value && w.value.done === true && w.seen && w.seen.completedAt && age(w.done_at) < STEP().UNDO_DAYS * DAY && !going(newest(gid)) ? w : null;
  }

  function undoBtn(ctx, w) {
    return '<button class="linkq" type="button" data-step-undo="' + ctx.esc(w.id) + '"' + (st.away ? ' disabled aria-describedby="dvAway"' : st.busy || preview(ctx) ? ' disabled' : '') + '>Undo<span class="sr">: ' + ctx.esc(w.asana_field) + '</span></button>';
  }
  function line(text, more, role) { return '<div class="st-line"' + (role ? ' role="' + role + '" tabindex="-1"' : '') + '>' + text + (more || '') + '</div>'; }
  /* where the newest ask stands, in words, or '' */
  function standing(ctx, gid) {
    var w = newest(gid), esc = ctx.esc, m = st.msg[gid];
    if (m) return line('<span class="st-bad">' + esc(m) + '</span>', '', 'alert');
    if (going(w)) return line(age(w.asked_at) > 10 * MIN ? 'This is taking longer than it should. Check Asana.' : w.value.done ? 'Going to Asana' : 'Taking the tick off in Asana', '', 'status');
    if (w && w.status === 'failed' && age(w.done_at || w.asked_at) < SHOW_FAIL) return line('<span class="st-bad">' + (w.error === STEP().SAY.maybe ? 'Asana did not answer, so it may have been changed. Check Asana before you try again.' : 'Asana could not be updated: ' + esc(w.error || STEP().SAY.away) + '.') + '</span>');
    return '';
  }

  function mark(ctx, t) {
    if (!isDev(ctx) || !ready(ctx) || !st.on && !st.away || t.completed) return '';
    var w = newest(t.gid);
    return '<button class="st-tick" type="button" data-step="' + ctx.esc(t.gid) + '" aria-expanded="' + (st.open === t.gid) + '"' + (st.away ? ' disabled aria-describedby="dvAway"' : st.busy || going(w) ? ' disabled' : '') + '><span class="sr">Mark done: ' + ctx.esc(t.name) + '</span></button>';
  }
  function under(ctx, t) {
    if (!isDev(ctx) || !ready(ctx)) return '';
    if (t.completed) { if (st.undoing === t.gid && standing(ctx, t.gid)) return ''; var u = undoable(t.gid); return u ? line('Marked done here' + (u.asked_by ? ' by ' + ctx.esc(u.asked_by) : ''), undoBtn(ctx, u)) + standing(ctx, t.gid) : standing(ctx, t.gid); }
    if (st.open !== t.gid) return standing(ctx, t.gid);
    return '<div class="st-line" role="group" tabindex="-1" data-step-q="' + ctx.esc(t.gid) + '" aria-label="Mark this done"><span>Mark this done in Asana? Its person and anyone following it may get a notice.</span>' +
      '<button class="b sm primary" type="button" data-step-yes="' + ctx.esc(t.gid) + '"' + (st.away ? ' disabled aria-describedby="dvAway"' : st.busy || preview(ctx) ? ' disabled' : '') + '>Mark it done</button><button class="b sm" type="button" data-step-no>Cancel</button>' +
      (preview(ctx) ? ' <span class="sa-pre">Preview only</span>' : '') + '</div>' + (st.msg[t.gid] ? standing(ctx, t.gid) : '');
  }
  /* something to say under this step that a shut phase would hide */
  function news(ctx, t) { return isDev(ctx) && ready(ctx) && !(t.completed && st.undoing === t.gid) ? standing(ctx, t.gid) : ''; }
  /* the card may be folded, so its heading says there is a failure to read under a step */
  function headNote(ctx) { return isDev(ctx) && ready(ctx) && global.GVC_DEVBUILD.workItems(ctx.row.schedule).some(function (t) { return /class="st-bad"/.test(news(ctx, t)); }) ? 'A change to check. ' : ''; }
  function said(ctx) {
    if (!isDev(ctx) || !ready(ctx)) return '';
    if (st.undoing) {   // the step is among the finished ones, in a shut band: how its Undo goes is said up here
      var how = standing(ctx, st.undoing), of = lastDone(st.undoing);
      if (how) return '<div class="st-said">' + (of ? '<span>' + ctx.esc(of.asana_field) + '</span>' : '') + how + '</div>';
    }
    if (!st.last) return '';
    var w = st.last, u = w.value.done ? undoable(w.task_gid) : null;
    return '<div class="st-said" role="status" tabindex="-1">' + ctx.esc((w.value.done ? 'Done in Asana: ' : 'Open again in Asana: ') + w.asana_field) + (u ? ' ' + undoBtn(ctx, u) : '') + '</div>';
  }

  /* what was done here since Asana was last read, laid over the schedule: once for each row, so every count follows from it */
  function lay(ctx, w) {
    ((ctx.row.schedule || {}).tasks || []).forEach(function (t) { if (String(t.gid) === String(w.task_gid)) t.completed = w.value.done === true; });
  }

  function reads(ctx) {
    var own = isDev(ctx) ? 'dev_project_id' : 'property_id';
    return call('/rest/v1/asana_writes?' + own + '=eq.' + encodeURIComponent(ctx.row.id) + '&field=eq.step&select=*&asked_at=gte.' + encodeURIComponent(new Date(Date.now() - 31 * DAY).toISOString()) + '&order=asked_at.desc&limit=200');
  }
  function begin(ctx, redraw, tries) {
    if (st.timer) clearTimeout(st.timer);
    var kept = st.row && st.row.id === ctx.row.id ? st : {};
    st = { row: ctx.row, rows: [], on: false, away: false, read: false, open: kept.open || null, busy: kept.busy || null, msg: kept.msg || {}, last: kept.last || null, undoing: kept.undoing || null, timer: null };
    var mine = st;
    Promise.all([reads(ctx), call('/rest/v1/sync_state?kind=eq.' + STEP().KIND + '&select=kind,checked_at,ok,detail'),
      isDev(ctx) ? call('/rest/v1/sync_runs?kind=eq.asana&ok=is.true&select=started_at&order=started_at.desc&limit=1') : []]).then(function (r) {
      if (st !== mine) return;
      var sw = (r[1] || [])[0], from = ((r[2] || [])[0] || {}).started_at;
      mine.rows = r[0] || []; mine.read = true;
      mine.on = !!sw && sw.ok === true && /^on:/.test(sw.detail || '') && age(sw.checked_at) < 15 * MIN && sw.detail.slice(3).split(',').indexOf(ctx.row.market) !== -1;
      mine.away = isDev(ctx) && !!JP.devEdit && !!global.GVC_DEV_EDIT && global.GVC_ASANA_FIX.isAway(sw, ctx.row.market, Date.now());   // dev-edit.js draws the reason: without it, as before
      var seen = {}, laid = false;
      if (isDev(ctx)) mine.rows.forEach(function (w) {
        if (seen[w.task_gid]) return;
        seen[w.task_gid] = true;
        var d = lastDone(w.task_gid);
        if (d && !(Date.parse(from) > Date.parse(d.done_at))) { lay(ctx, d); laid = true; }
      });
      if (laid && JP.redraw) JP.redraw(); else redraw();
      follow(ctx, redraw);
    }, function () { if (tries !== 20) mine.timer = setTimeout(function () { if (st === mine) begin(ctx, redraw, (tries || 0) + 1); }, global.__stepPollMs || 15000); });   // unreadable: no circle, and the schedule reads as Asana was last read; tried again for five minutes
  }
  /* while one is on its way: every few seconds for ten minutes, then once a minute for a day (the PC may be off) */
  function follow(ctx, redraw) {
    if (st.timer) { clearTimeout(st.timer); st.timer = null; }
    var on = st.rows.filter(function (w) { return going(w) && age(w.asked_at) < DAY; });
    if (!on.length) return;
    var mine = st, had, young = function () { return on.filter(function (w) { return age(w.asked_at) < 10 * MIN; }).length; }, was = young();
    st.timer = setTimeout(function () {
      if (st !== mine) return;
      had = mine.rows.slice();
      reads(ctx).then(function (rows) {
        if (st !== mine) return;
        rows = rows || [];
        mine.rows = mine.rows.filter(function (w) { return had.indexOf(w) === -1 && !rows.some(function (x) { return x.id === w.id; }); }).concat(rows);   // asked while this read was out: kept
        var done = on.map(function (w) { return mine.rows.filter(function (x) { return x.id === w.id; })[0]; }).filter(function (w) { return w && !going(w); });
        done.filter(function (w) { return w.status === 'done'; }).forEach(function (w) { mine.last = w; if (isDev(ctx)) lay(ctx, w); });
        if (done.length || young() !== was) { if (isDev(ctx) && JP.redraw) JP.redraw(); else redraw(); }
        follow(ctx, redraw);
      }, function () { if (st === mine) follow(ctx, redraw); });
    }, was ? global.__stepPollMs || 5000 : global.__stepSlowMs || MIN);
  }

  /* no answer heard, or the server in trouble: the ask may be saved, and the desktop app works it. Stopped before it was sent: the reason */
  function lost(e) { return !(e && (e.signIn || e.unsent)) && !/^Couldn't reach sign-in/.test((e && e.message) || '') && !(e && e.status && e.status < 500); }
  function why(e) { return lost(e) ? 'No answer came back, so it may have been sent. Load the page again to see.' : e.status || e.unsent ? global.GVC_ASANA_FIX.stepSaid(e) : e.message; }
  /* after a lost answer the asks are read once more: one that did arrive is followed like any other. Someone else's older one isn't this
     one: it has to ask for the same thing, no earlier than the press (five minutes for a clock that is off) */
  function found(ctx, gid, redraw, done, at, was) {
    var mine = st;
    return reads(ctx).then(function (rows) {
      if (st !== mine || st.busy) return;
      var w = (rows || []).filter(function (x) { return String(x.task_gid) === String(gid); })[0];
      if (!w || (was && w.id === was.id) || at && (!w.value || w.value.done !== done || !(Date.parse(w.asked_at) > at - 5 * MIN))) return;
      var ok = still();
      mine.rows = rows; delete mine.msg[gid]; if (mine.open === gid) mine.open = null;
      if (w.status === 'done') { mine.last = w; if (isDev(ctx)) lay(ctx, w); }
      if (isDev(ctx) && JP.redraw) JP.redraw(); else redraw();
      follow(ctx, redraw); if (ok) land(ctx);
    }, function () { /* still no answer: what was said stays */ });
  }

  function send(ctx, gid, fn, args, redraw) {
    if (st.busy || preview(ctx)) return Promise.resolve();
    var mine = st, at = Date.now(), had = newest(gid);
    st.busy = gid; delete st.msg[gid]; st.last = null; st.undoing = fn === 'undo_step' ? gid : null; redraw();
    return call('/rest/v1/rpc/' + fn, { method: 'POST', body: JSON.stringify(args) }).then(function (w) {
      w = Array.isArray(w) ? w[0] : w;
      if (st !== mine) { st.busy = null; st.row = null; if (JP.redraw) JP.redraw(); return; }   // the page was read again meanwhile, perhaps before this ask: read it once more
      var ok = still(); mine.busy = null; if (mine.open === gid) mine.open = null;   // another step's question opened meanwhile stays
      if (w) mine.rows.unshift(w);
      redraw(); follow(ctx, redraw); if (ok) land(ctx);
    }, function (e) {
      var ok = still(); st.busy = null; st.msg[gid] = why(e); redraw(); if (ok) land(ctx);
      if (lost(e)) return found(ctx, gid, redraw, fn !== 'undo_step', at, had);
      if (e.message === 'busy') return found(ctx, gid, redraw, null, 0, had);   // someone else's is on its way: that one is shown and followed
    });
  }
  /* a slow reply takes the focus only from nowhere: the page, a card's own button (where it went as the pressed one was drawn again), or a line like its own */
  function still() { var on = global.document.activeElement; return !on || on === global.document.body || on.matches('h2,.cz-btn,.st-line[role="status"],.st-line[role="alert"],.st-said,[data-step-yes],[data-step-undo]'); }
  /* the button that was pressed is gone: a keyboard or a screen reader goes on from what was said */
  function land(ctx) { var x = global.document.querySelector((isDev(ctx) ? '#schedCard' : '#folderStep') + ' .st-line[role="status"], ' + (isDev(ctx) ? '#schedCard' : '#folderStep') + ' .st-line[role="alert"]'); if (x) x.focus({ preventScroll: true }); }
  function wireUndo(host, ctx, redraw) {
    host.querySelectorAll('[data-step-undo]').forEach(function (b) {
      b.addEventListener('click', function () {
        var w = st.rows.filter(function (x) { return x.id === b.dataset.stepUndo; })[0];
        if (w) send(ctx, w.task_gid, 'undo_step', { p_write: w.id }, redraw);
      });
    });
  }

  function wire(host, ctx, redraw) {
    if (!isDev(ctx) || !may(ctx)) return;
    if (st.row !== ctx.row) return begin(ctx, redraw);
    var to = function (sel) { var x = global.document.querySelector('#schedCard ' + sel); if (x) x.focus(); };
    host.querySelectorAll('[data-step]').forEach(function (b) {
      b.addEventListener('click', function () {
        var gid = b.dataset.step, shut = st.open === gid;
        st.open = shut ? null : gid; delete st.msg[gid]; redraw();
        to(shut || preview(ctx) ? '[data-step="' + gid + '"]' : '.st-line[role="group"]');   // the question, not its button: a held Enter answers nothing
      });
    });
    host.querySelectorAll('[data-step-no]').forEach(function (b) { b.addEventListener('click', function () { var gid = st.open; st.open = null; redraw(); to('[data-step="' + gid + '"]'); }); });
    host.querySelectorAll('[data-step-yes]').forEach(function (b) { b.addEventListener('click', function () { send(ctx, b.dataset.stepYes, 'ask_step', { p_dev: ctx.row.id, p_gid: b.dataset.stepYes }, redraw); }); });
    wireUndo(host, ctx, redraw);
  }

  function folder(ctx) {
    if (isDev(ctx) || !ready(ctx)) return '';
    var w = st.rows[0], gid = w && w.task_gid;
    if (!w) return '';
    var u = undoable(gid);
    return (st.last && st.last.value.done === false ? line('Open again in Asana: ' + ctx.esc(st.last.asana_field), '', 'status') : '') + (u ? line('Ticked in Asana: ' + ctx.esc(u.asana_field), undoBtn(ctx, u)) : '') + (going(w) || st.msg[gid] || (w.status === 'failed' && !w.value.done) ? standing(ctx, gid) : '');
  }
  function wireFolder(host, ctx) {
    if (isDev(ctx) || ctx.kind !== 'listing' || !may(ctx)) return;
    var paint = function () { var box = global.document.getElementById('folderStep'); if (box) { box.innerHTML = folder(ctx); wireUndo(box, ctx, paint); } };
    if (st.row !== ctx.row) return begin(ctx, paint);
    wireUndo(host, ctx, paint);
  }
  /* drawn shut because the desktop app is quiet: the card says why, once */
  function quiet(ctx) { return isDev(ctx) && ready(ctx) && st.away && ((ctx.row.schedule || {}).tasks || []).some(function (t) { return !t.completed || undoable(t.gid); }); }
  function live(ctx) { return isDev(ctx) && ready(ctx) && st.on; }
  return { mark: mark, under: under, news: news, headNote: headNote, said: said, quiet: quiet, live: live, wire: wire, folder: folder, wireFolder: wireFolder };
  }

  var dev = unit(), home = unit();
  JP.stepAsk = { mark: dev.mark, under: dev.under, news: dev.news, headNote: dev.headNote, said: dev.said, quiet: dev.quiet, live: dev.live, wire: dev.wire, folder: home.folder, wireFolder: home.wireFolder };
})(window);
