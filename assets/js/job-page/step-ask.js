/* ============================================================
   JOB PAGE: a finished step, ticked in Asana (migration 0070; Matt, 2026-12-28: "Yes workspace may tick items that are complete").

     GVC_JP.stepAsk.mark(ctx, t)      → a development's open step: the small circle that asks, or ''
     GVC_JP.stepAsk.under(ctx, t)     → the line under a step: the question, where it stands, why it failed, or a finished one's Undo
     GVC_JP.stepAsk.said(ctx)         → the line at the top of the Schedule card once a step is done, with its Undo
     GVC_JP.stepAsk.headNote(ctx)     → 'A change to check. ' for the card's heading while a step drawn there has a failure under it, or ''
     GVC_JP.stepAsk.wire(host, ctx, redraw)  → their controls, and the first read; redraw draws the card again
     GVC_JP.stepAsk.folder(ctx)       → a listing's Folder card: "Ticked in Asana: Create New Folder in Teams Files", with Undo ('' while there is none)
     GVC_JP.stepAsk.wireFolder(host, ctx)
     GVC_JP.stepAsk.list(ctx)         → a listing's whole checklist, for its Asana card (#stepsHost), with the same circles, question and Undo (0099)
     GVC_JP.stepAsk.wireList(ctx)

   One step at a time, by the owner, admins and an ops manager in their own markets (GVC_SEES 'tickSteps'), while the desktop app's switch
   (sync_state 'step-write') names the market. On a development, while the desktop app has gone quiet, the circles and Undo stay, shut: dev-edit.js says why (quiet(ctx)). The page asks the database (ask_step, undo_step), the desktop app writes to Asana, and
   the page asks every few seconds how it went, and once a minute after ten minutes, for a day. A development's schedule is read back about every half hour, so a
   step done here is laid over it until Asana has been read since. A listing's checklist is read again seconds after each tick, so it is believed as it
   loads, and only a step that finishes while the page is open is laid over it. A listing's two cards share one state and are drawn again together.
   Under View as nothing is sent. The words of a failure are GVC_ASANA_FIX.STEP's.
   ============================================================ */
(function (global) {
  'use strict';
  var JP = global.GVC_JP = global.GVC_JP || {};
  var MIN = 60000, DAY = 864e5, SHOW_FAIL = DAY;

  function STEP() { return global.GVC_ASANA_FIX.STEP; }
  function call(p, init) { return global.GVC_PROPS.call(p, init); }
  function preview(ctx) { return !!(ctx.me && ctx.me.preview); }
  function isDev(ctx) { return ctx.table === 'dev_projects'; }
  var BLOCK = { prep: 'Prep', 'price change': 'Price change', contract: 'Contract', 'post-closing': 'Post-closing' };
  function may(ctx) { return !!ctx.see && ctx.see.can('tickSteps', ctx.row.market || null) && !(ctx.row.archived_at); }
  /* a listing whose steps can't be ticked from here: the same five the database refuses (ask_listing_step) */
  function shut(r) {
    var a = r.asana || {};
    return !r.stage || r.stage === 'Archived' || !r.asana_gid || String(a.gid || '') !== String(r.asana_gid) || !!a.gone || /\[\s*duplicate\s*\]/i.test(a.name || '');
  }
  function can(ctx) { return may(ctx) && (isDev(ctx) || !shut(ctx.row)); }
  function steps(ctx) { return (((ctx.row.asana || {}).checklist) || []).reduce(function (all, b) { return all.concat(b.steps || []); }, []); }
  function nyDay(iso) { var t = Date.parse(iso); return isNaN(t) ? null : new Date(t).toLocaleDateString('en-CA', { timeZone: 'America/New_York' }); }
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

  function off(ctx) { return ' disabled aria-describedby="' + (isDev(ctx) ? 'dvAway' : 'stepAway') + '"'; }
  function undoBtn(ctx, w, which) {
    return '<button class="linkq" type="button" data-step-undo="' + ctx.esc(w.id) + '"' + (st.away ? off(ctx) : st.busy || preview(ctx) ? ' disabled' : '') + '>Undo<span class="sr">: ' + ctx.esc(w.asana_field + (which || '')) + '</span></button>';
  }
  function line(text, more, role) { return '<div class="st-line"' + (role ? ' role="' + role + '" tabindex="-1"' : '') + '>' + text + (more || '') + '</div>'; }
  /* a failed ask whose step is as it asked by now (a lost answer that landed, or done in Asana since): nothing is left to check. Not while something else
     done to it from here in the last ten minutes may not be on our copy yet */
  function isSo(ctx, w) {
    var want = !!(w.value && w.value.done), had = lastDone(w.task_gid), t = (isDev(ctx) ? (ctx.row.schedule || {}).tasks || [] : steps(ctx)).filter(function (s) { return s.gid && String(s.gid) === String(w.task_gid); })[0];
    return !!t && !!(isDev(ctx) ? t.completed : t.done) === want && !(had && had.value && had.value.done !== want && age(had.done_at) < 10 * MIN);
  }
  /* where the newest ask stands, in words, or '' */
  function standing(ctx, gid) {
    var w = newest(gid), esc = ctx.esc, m = st.msg[gid];
    if (m) return line('<span class="st-bad">' + esc(m) + '</span>', '', 'alert');
    if (going(w)) return line(age(w.asked_at) > 10 * MIN ? 'This is taking longer than it should. Check Asana.' : w.value.done ? 'Going to Asana' : 'Taking the tick off in Asana', '', 'status');
    if (w && w.status === 'failed' && age(w.done_at || w.asked_at) < SHOW_FAIL && !isSo(ctx, w)) return line('<span class="st-bad">' + (w.error === STEP().SAY.maybe ? 'Asana did not answer, so it may have been changed. Check Asana before you try again.' : 'Asana could not be updated: ' + esc(w.error || STEP().SAY.away) + '.') + '</span>');
    return '';
  }

  function mark(ctx, t) {
    if (!ready(ctx) || !can(ctx) || !st.on && !st.away || t.completed) return '';
    var w = newest(t.gid);
    return '<button class="st-tick" type="button" data-step="' + ctx.esc(t.gid) + '" aria-expanded="' + (st.open === t.gid) + '"' + (st.away ? off(ctx) : st.busy || going(w) ? ' disabled' : '') + '><span class="sr">Mark done: ' + ctx.esc(t.name + (t.which || '')) + '</span></button>';
  }
  function under(ctx, t) {
    if (!ready(ctx) || !can(ctx)) return '';
    if (t.completed) { if (isDev(ctx) && st.undoing === t.gid && standing(ctx, t.gid)) return ''; var u = undoable(t.gid);
      if (u && !isDev(ctx) && t.doneOn && nyDay(u.seen.completedAt) !== t.doneOn) u = null;   // opened in Asana since and ticked there on another day: that one isn't ours
      return u ? line('Marked done here' + (u.asked_by ? ' by ' + ctx.esc(u.asked_by) : ''), undoBtn(ctx, u, t.which)) + standing(ctx, t.gid) : standing(ctx, t.gid); }
    if (st.open !== t.gid) return standing(ctx, t.gid);
    return '<div class="st-line" role="group" tabindex="-1" data-step-q="' + ctx.esc(t.gid) + '" aria-label="Mark this done"><span>Mark this done in Asana? ' + (t.under ? 'Any smaller step under it that isn\'t done stays open. ' : '') + 'Its person, anyone following it and anyone waiting on it may get a notice.</span>' +
      '<button class="b sm primary" type="button" data-step-yes="' + ctx.esc(t.gid) + '"' + (st.away ? off(ctx) : st.busy || preview(ctx) ? ' disabled' : '') + '>Mark it done</button><button class="b sm" type="button" data-step-no>Cancel</button>' +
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
    var done = w.value.done === true;
    if (!isDev(ctx)) return steps(ctx).forEach(function (s) { if (s.gid && String(s.gid) === String(w.task_gid)) { s.done = done; s.doneOn = done && w.seen ? nyDay(w.seen.completedAt) : null; } });
    ((ctx.row.schedule || {}).tasks || []).forEach(function (t) { if (String(t.gid) === String(w.task_gid)) t.completed = w.value.done === true; });
  }

  /* the Marketing checklist counts some of the same steps */
  function recount(ctx) { if (!isDev(ctx) && st.last && JP.kit && JP.kit.recount) JP.kit.recount(ctx); }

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
      mine.away = (!isDev(ctx) || !!JP.devEdit && !!global.GVC_DEV_EDIT) && global.GVC_ASANA_FIX.isAway(sw, ctx.row.market, Date.now());   // dev-edit.js draws a development's reason: without it, as before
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
        done.filter(function (w) { return w.status === 'done'; }).forEach(function (w) { mine.last = w; lay(ctx, w); });
        recount(ctx);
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
  function found(ctx, gid, redraw, done, began, was, at, tries) {
    var mine = st;
    if (!mine.read) return (tries || 0) > 20 ? undefined : new Promise(function (go) { setTimeout(go, global.__stepPollMs || 1000); }).then(function () { return st === mine ? found(ctx, gid, redraw, done, began, was, at, (tries || 0) + 1) : undefined; });   // the page's own first read is still out: after it
    return reads(ctx).then(function (rows) {
      if (st !== mine || st.busy) return;
      var w = (rows || []).filter(function (x) { return String(x.task_gid) === String(gid); })[0];
      if (!w || (was && w.id === was.id) || began && (!w.value || w.value.done !== done || !(Date.parse(w.asked_at) > began - 5 * MIN))) return;
      var ok = still();
      mine.rows = rows; delete mine.msg[gid]; if (mine.open === gid) mine.open = null;
      if (w.status === 'done') { mine.last = w; lay(ctx, w); recount(ctx); }
      if (isDev(ctx) && JP.redraw) JP.redraw(); else redraw();
      follow(ctx, redraw); if (ok) land(ctx, at);
    }, function () { /* still no answer: what was said stays */ });
  }

  function send(ctx, gid, fn, args, redraw, at) {
    if (st.busy || preview(ctx)) return Promise.resolve();
    var mine = st, began = Date.now(), had = newest(gid);
    st.busy = gid; delete st.msg[gid]; st.last = null; st.undoing = fn === 'undo_step' ? gid : null; redraw();
    return call('/rest/v1/rpc/' + fn, { method: 'POST', body: JSON.stringify(args) }).then(function (w) {
      w = Array.isArray(w) ? w[0] : w;
      if (st !== mine) { st.busy = null; st.row = null; if (JP.redraw) JP.redraw(); return; }   // the page was read again meanwhile, perhaps before this ask: read it once more
      var ok = still(); mine.busy = null; if (mine.open === gid) mine.open = null;   // another step's question opened meanwhile stays
      if (w) mine.rows.unshift(w);
      redraw(); follow(ctx, redraw); if (ok) land(ctx, at);
    }, function (e) {
      var ok = still(); st.busy = null;
      if (st !== mine) {   // the page was read again meanwhile: what was pressed on is the old copy, so it goes on from the new one
        if (!st.row || st.row.id !== ctx.row.id) return;
        var now = ctx = Object.assign({}, ctx, { row: st.row });
        redraw = isDev(ctx) ? function () { if (JP.redraw) JP.redraw(); } : function () { paint(now); };
      }
      st.msg[gid] = why(e); redraw(); if (ok) land(ctx, at);
      if (lost(e)) return found(ctx, gid, redraw, fn !== 'undo_step', began, had, at);
      if (e.message === 'busy') return found(ctx, gid, redraw, null, 0, had, at);   // someone else's is on its way: that one is shown and followed
    });
  }
  /* a slow reply takes the focus only from nowhere: the page, a card's own button (where it went as the pressed one was drawn again), or a line like its own */
  function still() { var on = global.document.activeElement; return !on || on === global.document.body || on.matches('h2,.cz-btn,.st-line[role="status"],.st-line[role="alert"],.st-said,[data-step-yes],[data-step-undo],[data-li]'); }
  /* the button that was pressed is gone: a keyboard or a screen reader goes on from what was said */
  function land(ctx, at) { at = at || '#schedCard'; var x = global.document.querySelector(at + ' .st-line[role="status"], ' + at + ' .st-line[role="alert"]'); if (x) x.focus({ preventScroll: true }); }
  function wireUndo(host, ctx, redraw, at) {
    host.querySelectorAll('[data-step-undo]').forEach(function (b) {
      b.addEventListener('click', function () {
        var w = st.rows.filter(function (x) { return x.id === b.dataset.stepUndo; })[0];
        if (w) send(ctx, w.task_gid, 'undo_step', { p_write: w.id }, redraw, at || (isDev(ctx) ? null : li(w.task_gid)));
      });
    });
  }

  function li(gid) { return '#stepsHost [data-li="' + gid + '"]'; }
  function wire(host, ctx, redraw) {
    if (!can(ctx)) return;
    if (st.row !== ctx.row) return begin(ctx, redraw);
    var to = function (sel) { var x = global.document.querySelector((isDev(ctx) ? '#schedCard ' : '#stepsHost ') + sel); if (x) x.focus(); };
    host.querySelectorAll('[data-step]').forEach(function (b) {
      b.addEventListener('click', function () {
        var gid = b.dataset.step, shut = st.open === gid;
        st.open = shut ? null : gid; delete st.msg[gid]; redraw();
        to(shut || preview(ctx) ? '[data-step="' + gid + '"]' : '.st-line[role="group"]');   // the question, not its button: a held Enter answers nothing
      });
    });
    host.querySelectorAll('[data-step-no]').forEach(function (b) { b.addEventListener('click', function () { var gid = st.open; st.open = null; redraw(); to('[data-step="' + gid + '"]'); }); });
    host.querySelectorAll('[data-step-yes]').forEach(function (b) { b.addEventListener('click', function () { var gid = b.dataset.stepYes;
      if (isDev(ctx)) send(ctx, gid, 'ask_step', { p_dev: ctx.row.id, p_gid: gid }, redraw); else send(ctx, gid, 'ask_listing_step', { p_listing: ctx.row.id, p_gid: gid }, redraw, li(gid)); }); });
    wireUndo(host, ctx, redraw);
  }

  function folder(ctx) {
    if (isDev(ctx) || !ready(ctx)) return '';
    var its = function (x) { return STEP().FOLDER.test(String(x.asana_field || '')); };   // the listing's other steps are on its checklist
    var w = st.rows.filter(its)[0], gid = w && w.task_gid;
    if (!w) return '';
    var u = st.away && !/id="stepAway"/.test(list(ctx)) ? null : undoable(gid);   // shut, and no line on the checklist to say why: left off
    return (st.last && its(st.last) && st.last.value.done === false ? line('Open again in Asana: ' + ctx.esc(st.last.asana_field), '', 'status') : '') + (u ? line('Ticked in Asana: ' + ctx.esc(u.asana_field), undoBtn(ctx, u)) : '') + (going(w) || st.msg[gid] || (w.status === 'failed' && !w.value.done) ? standing(ctx, gid) : '');
  }
  function wireFolder(host, ctx) {
    if (isDev(ctx) || ctx.kind !== 'listing' || !may(ctx)) return;
    if (st.row !== ctx.row) return begin(ctx, function () { paint(ctx); });
    wireUndo(host, ctx, function () { paint(ctx); }, '#folderStep');
  }

  /* ---------- a listing's whole checklist ---------- */
  function list(ctx) {
    var a = ctx.row.asana || {}, esc = ctx.esc, all = steps(ctx), ok = can(ctx), twice = {}, asana = (ctx.job || {}).asanaUrl, any = false;
    if (!all.length) return '';
    all.forEach(function (s) { twice[s.name] = (twice[s.name] || 0) + 1; });
    var body = (a.checklist || []).map(function (b) {
      var part = BLOCK[b.block] || b.block;
      return '<div class="ck-block"><h3>' + esc(part) + '</h3><ul>' + (b.steps || []).map(function (s) {
        var day = s.doneOn ? ctx.W.fmtDay(s.doneOn) : '';
        var t = { gid: String(s.gid || ''), name: s.name, completed: !!s.done, doneOn: s.doneOn, under: s.under, which: twice[s.name] > 1 ? ', ' + part + (day ? ', ' + day : '') : '' };   // the same name twice: which one
        var open = ok && s.gid && !s.fixed ? mark(ctx, t) : '', more = ok && s.gid && !s.fixed ? under(ctx, t) : '';
        if (ok && s.gid && s.fixed && !s.done && asana) more = line('<a class="link" href="' + esc(asana) + '" target="_blank" rel="noopener">Tick this one in Asana<span class="sr">: ' + esc(t.name + t.which) + '</span></a>');
        if (open || /data-step-undo/.test(more)) any = true;
        return '<li class="' + (s.done ? 'done' : '') + '"' + (ok && s.gid ? ' data-li="' + esc(t.gid) + '" tabindex="-1"' : '') + '>' + (open || '<span class="bx">' + (s.done ? ctx.I('check') : '') + '</span>') +
          '<span class="ck-t">' + esc(s.name) + '</span>' + (day ? '<span class="w">' + esc(day) + '</span>' : '') + more + '</li>';
      }).join('') + '</ul></div>';
    }).join('');
    return (ok && st.away && any ? '<div class="st-line" id="stepAway" tabindex="-1">' + esc(global.GVC_ASANA_FIX.awaySays('which steps are done')) + '</div>' : '') +
      (ok && a.kept && (a.kept.checklist || []).length ? '<p class="st-line">These steps are from the earlier Asana task. Tick the new ones in Asana.</p>' : '') +
      '<div class="' + (any ? 'ck-can' : '') + '">' + body + '</div>';
  }
  function wireList(ctx) { var box = global.document.getElementById('stepsHost'); if (box && !isDev(ctx)) wire(box, ctx, function () { paint(ctx); }); }
  /* both of a listing's cards, from the one state; the focus stays where it was, or on the step it was on */
  function paint(ctx) {
    var D = global.document, box = D.getElementById('folderStep'), host = D.getElementById('stepsHost'), on = D.activeElement, at = on && on.closest && on.closest('#stepsHost [data-li]'), held = JP.held && JP.held.of(on);
    if (box) { box.innerHTML = folder(ctx); wireFolder(box, ctx); }
    if (host) {
      host.innerHTML = list(ctx); wireList(ctx);
      var n = D.getElementById('stepsCount'), all = steps(ctx);
      if (n && all.length) n.textContent = all.filter(function (s) { return s.done; }).length + ' of ' + all.length + ' done';
    }
    var row = at && D.querySelector(li(at.dataset.li)), x = row && (on === at ? row : held && held.sel && row.querySelector(held.sel + ':not([disabled])') || row);
    if (x) x.focus({ preventScroll: true }); else if (held) JP.held.back(held);
  }
  /* drawn shut because the desktop app is quiet: the card says why, once */
  function quiet(ctx) { return isDev(ctx) && ready(ctx) && st.away && ((ctx.row.schedule || {}).tasks || []).some(function (t) { return !t.completed || undoable(t.gid); }); }
  function live(ctx) { return isDev(ctx) && ready(ctx) && st.on; }
  return { mark: mark, under: under, news: news, headNote: headNote, said: said, quiet: quiet, live: live, wire: wire, folder: folder, wireFolder: wireFolder, list: list, wireList: wireList };
  }

  var dev = unit(), home = unit();
  JP.stepAsk = { mark: dev.mark, under: dev.under, news: dev.news, headNote: dev.headNote, said: dev.said, quiet: dev.quiet, live: dev.live, wire: dev.wire, folder: home.folder, wireFolder: home.wireFolder, list: home.list, wireList: home.wireList };
})(window);
