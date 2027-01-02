/* ============================================================
   JOB PAGE: who has the listing's Asana task, and a comment on it, on the Asana tasks card.

     GVC_JP.talkAsk.html(ctx)  → their place on the card, or '' for anyone who may not
     GVC_JP.talkAsk.wire(ctx)  → reads the accounts, the switches and the last asks (once per page load), draws, wires

   "James Huber has this in Asana. Change" opens a form with two lists: what (this listing, or one of its open steps, each with who has it) and who
   (the team's Asana accounts, or nobody). "Comment in Asana" opens a box. A person presses each time; nothing here is ever sent by itself.
   The form asks the database (ask_assign, ask_comment), the desktop app sends it once. Every rule and sentence is assets/js/talk-fix.js.

   For the owner, admins and that market's ops (GVC_SEES 'fixInAsana' and mayEdit). Two switches, the sync_state rows 'assign-write' and
   'comment-write': while one is off its button isn't there; while the desktop app is quiet it is drawn shut and says why. Under View as both are shut,
   "Preview only". A comment's text stays in this page's memory until it has landed, so one that was refused can be sent again: never in storage,
   the console or an address. The page reads only the asks of comments this person made.
   ============================================================ */
(function (global) {
  'use strict';
  var JP = global.GVC_JP = global.GVC_JP || {};
  var PHONE = '(max-width:640px)', FAST_MS = 60000, KINDS = ['assign', 'comment'], BAD = /^(failed|old|unsure)$/;
  var T = function () { return global.GVC_TALK_FIX; };
  var out = null;   // one on its way, across the page's own reload: { id, k, form, why }
  var st = fresh(null);
  /* form: the open one. assign: { k, at: a step's id or '' for the listing, to: an account, '0' for nobody or '', from, touched }; comment: { k, text }.
     parked: one put away, by kind; sent: the words of each comment sent from here, by its row, until it lands; fixed: saves answered here, so a read begun before one never undoes it */
  function fresh(row) { return { row: row, ctx: null, sw: {}, at: 0, rows: [], readAt: 0, users: [], read: false, form: null, parked: {}, why: {}, busy: false, sent: {}, fixed: 0, timer: null, since: 0 }; }

  function $(id) { return document.getElementById(id); }
  function call(path, init) { return global.GVC_PROPS.call(path, init); }
  function preview(ctx) { return !!(ctx.me && ctx.me.preview); }
  function owner(ctx) { return !!ctx.me && ctx.me.role === 'owner'; }
  function may(ctx) { return ctx.kind === 'listing' && !!T() && !!ctx.see && ctx.see.can('fixInAsana') && ctx.see.mayEdit(ctx.row) && T().fits(ctx.row); }
  function isOn(k) { return T().isOn(st.sw[k], st.row.market, st.at); }
  function isAway(k) { return T().isAway(st.sw[k], st.row.market, st.at); }
  function list() { return T().people(st.users); }
  function stepOf(gid) { return T().steps(st.row).filter(function (s) { return gid && String(s.gid) === String(gid); })[0] || null; }
  function who(step) { return T().whoHas(st.row, step, st.rows, Date.now(), list()); }
  /* never said to be late before it has been read again (asana-fix.js asOf): a computer that slept would offer to send a comment twice */
  function linesOf(k) { var now = global.GVC_ASANA_FIX.asOf(st.rows, st.readAt, Date.now()); return k === 'assign' ? T().assignLines(st.rows, st.row, list(), now) : T().commentLines(st.rows, now); }
  function any(k, kind) { return linesOf(k).some(function (l) { return l.kind === kind; }); }
  function state() { return KINDS.map(function (k) { return linesOf(k).map(function (l) { return l.row.id + l.kind; }).join(); }).join('|'); }

  /* ---------- the card ---------- */
  function sheetHtml(k) { return '<dialog class="sa-sheet da-sheet ad-sheet" id="' + k + 'Sheet" aria-labelledby="' + k + 'H"></dialog>'; }
  function btn(ctx, k, word) {
    var shut = isAway(k) ? ' disabled aria-describedby="talkAway"' : preview(ctx) ? ' disabled' : ' aria-haspopup="dialog" aria-expanded="false"';
    return '<button class="sa-trig" type="button" id="' + k + 'Btn"' + shut + '>' + word + '</button>' + (preview(ctx) && !isAway(k) ? ' <span class="sa-pre">Preview only</span>' : '');
  }
  function control(ctx) {
    var has = who(null), on = { assign: (isOn('assign') || isAway('assign')) && has.known && !!list().length, comment: isOn('comment') || isAway('comment') }, quiet = KINDS.some(function (k) { return on[k] && isAway(k); }), esc = ctx.esc;
    if (!on.assign && !on.comment) return '';
    return (on.assign ? '<p class="tk-who" id="whoMain" tabindex="-1">' + esc(T().hasIt(has)) + '</p>' : '') +
      '<div class="tk-row">' + (on.assign ? btn(ctx, 'assign', has.gid === null ? 'Give it to somebody' : 'Change who has it') : '') + (on.comment ? btn(ctx, 'comment', 'Comment in Asana') : '') + '</div>' +
      (quiet ? '<p class="sa-line sa-quiet" id="talkAway">' + esc(T().AWAY) + '</p>' : '') +
      (preview(ctx) ? '' : KINDS.filter(function (k) { return on[k] && isOn(k); }).map(sheetHtml).join(''));
  }
  function lines(ctx) {
    var url = ctx.job && ctx.job.asanaUrl;
    return KINDS.map(function (k) {
      return linesOf(k).map(function (l, i) {
        return '<p class="sa-line' + (BAD.test(l.kind) ? ' bad' : '') + '" id="' + k + 'Line' + (i || '') + '" data-state="' + l.kind + '" tabindex="-1">' + ctx.esc(l.text) +
        (url && (l.kind === 'unsure' || k === 'comment' && l.kind === 'done') ? ' <a href="' + ctx.esc(url) + '" target="_blank" rel="noopener">Open in Asana</a>' : '') + '</p>';
      }).join('') +
        (st.why[k] ? '<p class="sa-line bad" id="' + k + 'Why" tabindex="-1">' + ctx.esc(st.why[k]) + '</p>' : '');
    }).join('');
  }

  /* ---------- the forms ---------- */
  function sheet(k) { return $(k + 'Sheet'); }
  function isOpen(k) { return !!(sheet(k) && sheet(k).open); }
  function err(text) { var e = st.form && $(st.form.k + 'Err'); if (e && e.textContent !== text) e.textContent = text; }
  function opt(v, text, on, shut) { return '<option value="' + st.ctx.esc(v) + '"' + (on ? ' selected' : '') + (shut ? ' disabled' : '') + '>' + st.ctx.esc(text) + '</option>'; }
  function whoOptions(f) {
    var has = who(stepOf(f.at)), all = list(), cur = has.gid === null ? '0' : has.gid, strange = cur !== '0' && !T().pick(all, cur);
    return (strange ? opt(cur, (has.name || 'Somebody') + ' (has it now)', f.to === cur, true) : '') +
      all.map(function (p) { return opt(p.gid, p.label + (p.gid === cur ? ' (has it now)' : ''), f.to === p.gid); }).join('') + opt('0', 'Nobody' + (cur === '0' ? ' (now)' : ''), f.to === '0');
  }
  function stepOptions(f) {
    var open = T().steps(st.row).filter(function (s) { return T().stepFits(st.row, s); });
    if (!open.length) return '';
    return '<div class="da-f"><label for="assign-at">What</label><select class="inp" id="assign-at">' + opt('', 'This listing', !f.at) +
      '<optgroup label="A step that isn\'t done">' + open.map(function (s) { var h = who(s); return opt(s.gid, s.name + ' (' + (h.gid === null ? 'nobody' : h.name || 'somebody') + ')', f.at === String(s.gid)); }).join('') + '</optgroup></select></div>';
  }
  function formHtml(k, f) {
    var head = k === 'assign' ? 'Who has it in Asana' : 'Comment in Asana';
    return '<form id="' + k + 'Form" novalidate><h3 class="sa-h" id="' + k + 'H" tabindex="-1">' + head + '</h3>' +
      (k === 'assign' ? '<div class="tk-two">' + stepOptions(f) + '<div class="da-f"><label for="assign-to">Who</label><select class="inp" id="assign-to">' + whoOptions(f) + '</select></div></div>'
        : '<div class="da-f"><label for="comment-box">Your comment</label><textarea class="inp" id="comment-box" rows="4">' + st.ctx.esc(f.text) + '</textarea></div>') +
      '<div class="ad-say" id="' + k + 'Say"></div><div class="da-foot"><p class="fmsg" id="' + k + 'Err" role="alert"></p><div class="sa-yn"><button class="b primary" type="submit" id="' + k + 'Save" aria-describedby="' + k + 'Say">' + (k === 'assign' ? 'Save to Asana' : 'Send to Asana') + '</button>' +
      '<button class="b ghost" type="button" id="' + k + 'Cancel">Cancel</button></div></div></form>';
  }
  function says() {
    var f = st.form, has = f.k === 'assign' ? who(stepOf(f.at)) : null;
    var all = f.k === 'comment' ? T().commentSays({ owner: owner(st.ctx), text: f.text })
      : T().assignSays({ row: st.row, step: stepOf(f.at), who: has, to: f.to === '0' ? null : T().pick(list(), f.to) || undefined, owner: owner(st.ctx), initials: global.GVC_ROSTER_INITIALS, roster: global.GVC_ROSTER });
    $(f.k + 'Say').innerHTML = all.map(function (s) { return '<p data-say="' + s.id + '">' + st.ctx.esc(s.text) + '</p>'; }).join('');
  }
  /* the newest comment that didn't land, when it was sent from this page: its row, whose words st.sent keeps */
  function lost() { return linesOf('comment').filter(function (l) { return BAD.test(l.kind) && st.sent[l.row.id]; }).map(function (l) { return l.row.id; })[0] || ''; }
  function nowOf(at) { var h = who(stepOf(at)); return h.gid === null ? '0' : h.gid; }
  /* o.draft: a form as it was before the page drew itself again, or was put away; o.keep: it opens by itself, so the focus stays with the person */
  function openForm(k, o) {
    var d = sheet(k), other = k === 'assign' ? 'comment' : 'assign', at = document.activeElement, f = (o && o.draft) || st.parked[k], note = '', was = o && o.keep && f ? f.box : '', inside;   // was: read before opening, which puts the cursor on the heading and clears it
    if (!d || d.open || st.busy) return;
    if (isOpen(other)) { st.parked[other] = st.form; closeForm(false); }
    delete st.parked[k];
    if (st.why[k]) { st.why[k] = ''; if ($(k + 'Why')) $(k + 'Why').remove(); }
    if (k === 'comment') f = { k: k, text: f ? f.text : st.sent[lost()] || '', again: f ? f.again : lost(), box: f && f.box };   // again: the one these words are for, so they are not offered once more after it is sent
    else {
      if (f && f.at && !T().stepFits(st.row, stepOf(f.at))) { f = null; note = T().SAID['not this step']; }   // done or gone meanwhile
      if (f && f.touched && f.from !== nowOf(f.at)) note = T().SINCE;
      f = { k: k, at: f ? f.at : '', to: f && f.touched ? f.to : nowOf(f ? f.at : ''), touched: !!f && f.touched, from: nowOf(f ? f.at : ''), box: f && f.box };
    }
    if (k === 'comment' && f.text && f.again && f.text === st.sent[f.again] && linesOf(k).some(function (l) { return l.row.id === f.again && l.kind === 'unsure'; })) note = T().TWICE;
    st.form = f;
    d.innerHTML = formHtml(k, f);
    if (global.matchMedia(PHONE).matches && d.showModal) d.showModal(); else d.show();
    $(k + 'Btn').setAttribute('aria-expanded', 'true');
    inside = was && $(was);
    if (inside) { inside.focus(); if (inside.setSelectionRange) inside.setSelectionRange(1e4, 1e4); }
    else if (o && o.keep && at && at !== document.body && at.isConnected && !d.contains(at)) at.focus({ preventScroll: true });
    else $(k + 'H').focus();
    says();
    if (note) err(note);
  }
  function closeForm(focus) {
    if (!st.form) return;
    var k = st.form.k, d = sheet(k), b = $(k + 'Btn');
    st.form = null;
    if (d) { if (d.open) d.close(); d.innerHTML = ''; }
    if (b) b.setAttribute('aria-expanded', 'false');
    if (focus === false) return;
    paint(st.ctx);   // what landed while the form was open
    b = $(k + 'Btn') || $('whoMain');
    if (b) b.focus();
  }

  /* never under View as: the buttons are shut there, and this refuses as well */
  function save(ctx) {
    var f = st.form, r, fn, args;
    if (st.busy || preview(ctx) || !f || !isOpen(f.k)) return;
    if (f.k === 'comment') {
      r = T().read(f.text);
      if (r.no) return err(r.no);
      fn = 'ask_comment'; args = { p_property: ctx.row.id, p_text: r.text };
    } else {
      if (f.from !== nowOf(f.at)) {   // a change landed while the form was open: the person looks again first
        f.from = nowOf(f.at); f.touched = f.to !== f.from;
        $('assign-to').innerHTML = whoOptions(f);
        says();
        return err(T().SINCE);
      }
      if (f.to === f.from) return err('Nothing has changed.');
      fn = 'ask_assign'; args = { p_property: ctx.row.id, p_step: f.at || null, p_from: f.from === '0' ? null : f.from, p_to: f.to === '0' ? null : f.to };
    }
    err('');
    var o = out = { id: ctx.row.id, k: f.k, form: f, why: '' }, gone = function () { return !st.row || st.row.id !== o.id; };
    st.busy = true; shut(true);
    call('/rest/v1/rpc/' + fn, { method: 'POST', body: JSON.stringify(args) }).then(function (w) {
      out = null;
      if (gone()) return;
      w = Array.isArray(w) ? w[0] : w;
      st.busy = false; st.fixed++; st.since = st.readAt = Date.now();
      if (f.k === 'comment' && f.again) delete st.sent[f.again];
      if (f.k === 'comment' && w && w.id) st.sent[w.id] = f.text;
      closeForm(false); delete st.parked[f.k];
      if (w && w.id) st.rows = [w].concat(st.rows.filter(function (x) { return x.id !== w.id; }));
      shut(false);
      if (!st.read) { st.reread = true; return; }   // the page is reading the listing again, and may have begun before this was saved: it reads once more
      paint(st.ctx);
      if ($(f.k + 'Line')) $(f.k + 'Line').focus();
    }, function (e) {
      if (gone()) { out = null; return; }
      o.why = T().said(e);
      st.busy = false; shut(false);
      refused();
    });
  }
  function shut(on) { [].slice.call(document.querySelectorAll('#talkHost :is(button,select,textarea)')).forEach(function (b) { if (!b.hasAttribute('aria-describedby') || /Say$/.test(b.getAttribute('aria-describedby'))) b.disabled = on; }); }
  /* refused: said in the form, which keeps what was typed; under the buttons when there is no form to open */
  function refused() {
    var o = out;
    if (!o || !o.why || !st.read) return;
    out = null;
    if (!isOpen(o.k)) openForm(o.k, { draft: o.form });
    if (isOpen(o.k)) return err(o.why);
    st.why[o.k] = o.why; st.parked[o.k] = o.form;
    paint(st.ctx);
    if ($(o.k + 'Why')) $(o.k + 'Why').focus();
  }

  /* ---------- drawing ---------- */
  function put(el, html) { if (el && el._was !== html) { el.innerHTML = html; el._was = html; return true; } return false; }
  function paint(ctx) {
    var at = document.activeElement && document.activeElement.id, to;
    if (!$('talkHost')) return;
    put($('talkLineHost'), lines(ctx));
    if (!st.form) put($('talkControl'), control(ctx));   // an open form is never drawn over
    if (at && !$(at) || at && document.activeElement === document.body) { to = /^(assign|comment|who|talk)/.test(at) && ($(at) || $('whoMain') || $('commentBtn')); if (to && !to.disabled) to.focus({ preventScroll: true }); }
    KINDS.forEach(bind);
    follow();
  }
  /* shut without Cancel (its own button again, or Escape by mistake): nothing typed is lost, and it opens again as it was. Cancel starts over */
  function away(k) { if (st.form.touched || st.form.text) st.parked[k] = st.form; closeForm(); }
  function bind(k) {
    var b = $(k + 'Btn'), d = sheet(k);
    if (b && !b.disabled && !b._tk) { b._tk = true; b.addEventListener('click', function () { if (!st.busy) { if (isOpen(k)) away(k); else openForm(k); } }); }
    if (!d || d._tk) return;
    d._tk = true;
    d.addEventListener('submit', function (e) { e.preventDefault(); save(st.ctx); });
    d.addEventListener('focusin', function (e) { if (st.form) st.form.box = /^(assign-|comment-)/.test(e.target.id) ? e.target.id : ''; });
    // gone on to something else on the page: a redraw never brings the cursor back here
    d.addEventListener('focusout', function (e) { if (st.form && e.relatedTarget && !d.contains(e.relatedTarget)) st.form.box = ''; });
    d.addEventListener('input', function (e) {
      var f = st.form;
      if (!f) return;
      err('');
      if (e.target.id === 'comment-box') f.text = e.target.value;
      if (e.target.id === 'assign-to') { f.to = e.target.value; f.touched = f.to !== f.from; }
      if (e.target.id === 'assign-at') { f.at = e.target.value; f.from = f.to = nowOf(f.at); f.touched = false; $('assign-to').innerHTML = whoOptions(f); }
      says();
    });
    d.addEventListener('click', function (e) {
      if (e.target === d) {   // the dimmed page behind a phone's sheet: it closes only when nothing would be lost
        if (d.matches(':modal') && e.clientY < d.getBoundingClientRect().top && !st.busy && !(st.form.touched || st.form.text)) closeForm();
        return;
      }
      if (e.target.id === k + 'Cancel' && !e.target.disabled) closeForm();
    });
    var last = 0, esc = function (e) {   // one press can come as both events
      e.preventDefault(); e.stopPropagation();
      if (st.busy || !isOpen(k) || Date.now() - last < 50) return;
      last = Date.now();
      away(k);
    };
    d.addEventListener('cancel', esc);
    d.addEventListener('keydown', function (e) { if (e.key === 'Escape') esc(e); });
  }

  /* ---------- while it is on its way ---------- */
  function stop() { if (st.timer) { clearTimeout(st.timer); st.timer = null; } }
  /* somebody else had it: our own copy is read again in a moment, and the page waits for that as it does for a change that landed */
  function behind(a) {
    return st.rows.some(function (w) {
      if (w.field !== 'assign' || w.status !== 'failed' || !w.seen || !('v' in w.seen) || !(Date.now() - Date.parse(w.done_at) < T().WAIT_MS)) return false;
      var at = String(w.task_gid) === String(st.row.asana_gid) ? a.assigneeGid : ((a.checklist || []).reduce(function (l, b) { return l.concat(b.steps || []); }, []).filter(function (s) { return String(s.gid) === String(w.task_gid); })[0] || {}).whoGid;
      return at !== undefined && String(at || '') === String(w.value.from || '');
    });
  }
  function follow() {
    stop();
    if (!any('assign', 'waiting') && !any('assign', 'done') && !any('comment', 'waiting') && !behind(st.row.asana || {})) { st.since = 0; return; }
    if (!st.since) st.since = Date.now();
    var gone = Date.now() - st.since, mine = st;
    if (gone > T().WAIT_MS && !any('assign', 'waiting') && !any('comment', 'waiting')) return;
    st.timer = setTimeout(function () { tick(mine); }, global.__talkPollMs || (gone < FAST_MS ? 5000 : 30000));
  }
  function tick(mine) {
    if (st !== mine || (st.ctx.currentRow && st.ctx.currentRow() !== st.row)) return;
    var was = state(), next = function () { if (st === mine) follow(); };
    if (KINDS.some(function (k) { return any(k, 'waiting'); })) return readRows().then(function () {
      if (st !== mine) return;
      st.rows.forEach(function (w) { if (w.status === 'done') delete st.sent[w.id]; });
      if (state() !== was) paint(st.ctx); else next();
    });
    if (!any('assign', 'done') && !behind(st.row.asana || {})) return paint(st.ctx);
    // Asana has it: has the workspace read it back? Never while a form is open: the page would be drawn again under it
    call('/rest/v1/properties?id=eq.' + encodeURIComponent(st.row.id) + '&select=asana').then(function (rows) {
      if (st !== mine || st.form || st.busy) return next();
      if (!rows || !rows[0] || behind(rows[0].asana || {}) || T().assignLines(st.rows, Object.assign({}, st.row, { asana: rows[0].asana || {} }), list(), Date.now()).some(function (l) { return l.kind === 'done'; })) return next();
      stop();
      if (JP.reload) JP.reload();
    }, next);
  }
  /* the listing's own changes of who has it, and the comments this person sent: an unreadable answer leaves what was there */
  function readRows() {
    var mine = st, n = st.fixed, at = '/rest/v1/asana_writes?property_id=eq.' + encodeURIComponent(st.row.id) + '&select=*&order=asked_at.desc&limit=10&field=eq.';
    return Promise.all([call(at + 'assign'), global.GVC_PROPS.uid().then(function (u) { return u ? call(at + 'comment&asked_uid=eq.' + encodeURIComponent(u)) : []; })]).then(function (r) {
      if (st !== mine || n !== st.fixed) return;
      st.rows = (r[0] || []).concat((r[1] || []).filter(function (w) { return !w.task_gid || String(w.task_gid) === String(st.row.asana_gid); }));
      st.readAt = Date.now();
    }, function () {});
  }
  function readAll() {
    var mine = st;
    return Promise.all([readRows(),
      call('/rest/v1/asana_users?select=gid,name,short,seen_at&limit=200').then(function (r) { if (st === mine) st.users = r || []; }, function () {}),
      call('/rest/v1/sync_state?kind=in.(assign-write,comment-write)&select=kind,checked_at,ok,detail').then(function (r) {
        if (st !== mine) return;
        KINDS.forEach(function (k) { st.sw[k] = (r || []).filter(function (x) { return x.kind === T().KIND[k]; })[0] || null; }); st.at = Date.now();
      }, function () {})
    ]).then(function () { if (st === mine && st.reread) { st.reread = false; return readRows(); } });
  }

  JP.talkAsk = {
    html: function (ctx) { return may(ctx) ? '<div class="da tk" id="talkHost"><div id="talkControl"></div><div id="talkLineHost" role="status"></div></div>' : ''; },
    wire: function (ctx) {
      if (!$('talkHost')) { stop(); st = fresh(null); return; }   // drawn only for who may: nothing is read for anyone else
      var draft = st.busy ? null : st.form, old = st, same = !!st.row && st.row.id === ctx.row.id;
      if (st.row === ctx.row) {
        st.ctx = ctx;
        if (!st.read) return;
        st.form = null;
        paint(ctx);
        if (draft) openForm(draft.k, { draft: draft, keep: true });
        if (st.busy) shut(true);
        return;
      }
      stop();
      st = fresh(ctx.row); st.ctx = ctx;
      // the page read this listing again: a form half filled in opens as it was, and what was known stays until the new answers are in
      if (same) { st.rows = old.rows; st.readAt = old.readAt; st.users = old.users; st.sw = old.sw; st.at = old.at; st.since = old.since; st.sent = old.sent; st.parked = old.parked; st.kept = draft || old.kept || null; }
      st.busy = !!out && out.id === ctx.row.id && !out.why;   // one sent before the page read the listing again is still on its way
      var mine = st, draw = function () {
        if (st !== mine) return;
        var kept = st.kept;
        st.read = true; st.kept = null;
        paint(st.ctx);
        if (kept && sheet(kept.k)) openForm(kept.k, { draft: kept, keep: true }); else if (kept) st.parked[kept.k] = kept;
        refused();
        if (st.busy) shut(true);
      };
      if (same && old.read) draw();   // from what was known, at once: nobody waits for the reads in the middle of a sentence
      readAll().then(draw);
    }
  };
})(window);
