/* ============================================================
   JOB PAGE: asking a person for a piece, or a change to one (piece_asks, 0097). Drawn straight after Marketing.

     GVC_JP.asks.html(ctx)           the card, or '' for somebody who can't ask on this job (GVC_SEES mayAsk, the database's own rule)
     GVC_JP.asks.wire(host, ctx)     reads the job's asks and draws them
     GVC_JP.asks.open(ctx, what)     opens the form on one piece, as a change (a showsheet's "Ask for a change")

   Writes go through ask_piece() and work_piece_ask() alone; nothing is emailed and nothing goes to Asana. What is half typed is
   kept here, outside what is drawn. The words are assets/js/asks.js. An ask never closes by itself: a new file made here after
   it is only said beside it.
   ============================================================ */
(function (global) {
  'use strict';
  var JP = global.GVC_JP = global.GVC_JP || {}, A = global.GVC_ASKS, SHOW = 14 * 24 * 3600 * 1000, kept = {}, now = null;

  function st(ctx) { var k = ctx.kind + ctx.row.id; return kept[k] || (kept[k] = { rows: null, bad: '', open: false, what: '', change: false, note: '', need: '', id: null, busy: false, msg: '', already: null, end: null, older: false, wrote: 0 }); }
  function may(ctx) { return !!(A && ctx.see && ctx.see.mayAsk(ctx.kind, ctx.row, !!ctx.dev)); }
  function preview(ctx) { return !!(ctx.me && ctx.me.preview); }
  function owner(ctx) { var r = ctx.row.id; return { p_property: ctx.kind === 'listing' ? r : null, p_pitch: ctx.kind === 'pitch' ? r : null, p_development: ctx.kind === 'dev' ? r : null }; }
  function rpc(name, body) { return global.GVC_PROPS.call('/rest/v1/rpc/' + name, { method: 'POST', body: JSON.stringify(body) }); }
  function newId() {
    if (global.crypto.randomUUID) return global.crypto.randomUUID();
    var b = global.crypto.getRandomValues(new Uint8Array(16)); b[6] = b[6] & 15 | 64; b[8] = b[8] & 63 | 128;
    return [].map.call(b, function (x, i) { return (i === 4 || i === 6 || i === 8 || i === 10 ? '-' : '') + (x < 16 ? '0' : '') + x.toString(16); }).join('');
  }

  /* ---------- drawing ---------- */
  function btn(ctx, a, act, words, cls) { return '<button class="b sm' + (cls || '') + '" type="button" data-ask-do="' + act + '" data-ask="' + ctx.esc(a.id) + '"' + (st(ctx).busy || preview(ctx) ? ' disabled' : '') + '>' + words + '</button>'; }
  function newer(ctx, a) {
    var d = (ctx.docs || []).filter(function (x) { return x && x.tool === a.what; })[0], o = d && d.output;
    return d && o && o.via !== 'added' && Date.parse(d.built_at) > Date.parse(a.asked_at) ? 'A new one was made on ' + A.day(d.built_at) + '.' : '';
  }
  function askHtml(ctx, S, a) {
    var esc = ctx.esc, on = A.going(a), works = ctx.see.can('workAsks'), mine = !!ctx.me && ctx.me.name === a.asked_name, acts = '', e = S.end && S.end.id === a.id ? S.end : null;
    if (on && works) acts = (a.status === 'open' ? btn(ctx, a, 'take', 'Take it', ' primary') : '') + btn(ctx, a, 'done', 'Done', a.status === 'taken' ? ' primary' : '') + (a.status === 'taken' ? btn(ctx, a, 'back', 'Give it back') : '') + btn(ctx, a, 'close', 'Can\'t do it');
    if (on && mine) acts += btn(ctx, a, 'cancel', 'Cancel the ask');
    return '<li class="ask' + (on ? '' : ' over') + '" data-ask-row="' + esc(a.id) + '" tabindex="-1"><p class="ask-t"><b>' + esc(A.title(a)) + '</b>' + (A.late(a) ? ' <span class="soon">Late</span>' : '') + '</p><p class="ask-n">' + esc(a.note) + '</p>' +
      '<p class="ask-w">' + esc(A.line(a)) + (on ? (newer(ctx, a) ? ' ' + esc(newer(ctx, a)) : '') : ' ' + esc(A.ended(a))) + '</p>' +
      (e ? '<div class="ask-f"><label><span class="lbl">' + (e.act === 'close' ? 'Why not?' : 'Anything to tell them? You can leave this empty.') + '</span><input class="inp" id="askAnswer" maxlength="300" value="' + esc(e.text) + '"></label><div class="fbtn">' +
        '<button class="b primary" type="button" data-ask-end' + (S.busy ? ' disabled' : '') + '>' + (e.act === 'close' ? 'Say it can\'t be done' : 'Mark it done') + '</button><button class="b" type="button" data-ask-keep>Not yet</button></div></div>'
        : acts ? '<div class="fbtn">' + acts + (preview(ctx) ? ' <span class="sa-pre">Preview only</span>' : '') + '</div>' : '') +
      (S.at === a.id && S.msg ? '<p class="fmsg" role="alert">' + esc(S.msg) + '</p>' : '') + '</li>';
  }
  function formHtml(ctx, S) {
    var esc = ctx.esc, MK = global.GVC_MARKETS, can = S.what && S.note.trim() && !S.busy && !preview(ctx);
    return '<div class="ask-f" id="askForm"><label><span class="lbl">What do you need?</span><select class="inp" id="askWhat"><option value="">Choose</option>' +
      A.WHAT.filter(function (w) { return w[0] !== 'signage' || MK.signage(ctx.row.market); }).map(function (w) { return '<option value="' + w[0] + '"' + (S.what === w[0] ? ' selected' : '') + '>' + esc(w[1]) + '</option>'; }).join('') + '</select></label>' +
      '<div><span class="lbl" id="askKind">Is it new?</span><div class="seg" role="group" aria-labelledby="askKind"><button type="button" data-ask-new="0" aria-pressed="' + !S.change + '">A new one</button><button type="button" data-ask-new="1" aria-pressed="' + S.change + '">A change</button></div></div>' +
      '<label class="ask-wide"><span class="lbl">' + (S.change ? 'What should change?' : 'What should it say or show?') + '</span><textarea class="inp" id="askNote" maxlength="500" rows="3" aria-describedby="askOpen">' + esc(S.note) + '</textarea></label><p class="fmk-note ask-wide" id="askOpen">People who can open this page can read it: no client names or prices.</p>' +
      '<label><span class="lbl">Needed by, if there\'s a day</span><input class="inp" id="askNeed" type="date" min="' + A.today() + '" max="' + A.today(1) + '" value="' + esc(S.need) + '"></label>' +
      (S.already ? '<p class="fmk-state ask-wide" role="alert">You already asked for this on ' + esc(A.day(S.already.asked_at)) + '. ' + btn(ctx, S.already, 'cancel', 'Cancel that one') + '</p>' : '') +
      (S.msg && !S.at ? '<p class="fmsg ask-wide" role="alert">' + esc(S.msg) + '</p>' : '') +
      '<div class="fbtn ask-wide"><button class="b primary" type="button" id="askSend"' + (can ? '' : ' disabled') + '>Send the ask</button><button class="b" type="button" id="askShut">Cancel</button>' + (preview(ctx) ? ' <span class="sa-pre">Preview only</span>' : '') + '</div></div>';
  }
  function inner(ctx) {
    var S = st(ctx), rows = S.rows || [], on = A.order(rows.filter(A.going)), over = rows.filter(function (a) { return !A.going(a); });
    var fresh = over.filter(function (a) { return a.status !== 'cancelled' && Date.now() - Date.parse(a.ended_at) < SHOW; }), old = over.filter(function (a) { return fresh.indexOf(a) === -1; });
    var ul = function (xs) { return xs.length ? '<ul class="asks">' + xs.map(function (a) { return askHtml(ctx, S, a); }).join('') + '</ul>' : ''; };
    return '<div class="card-h"><div><h2 tabindex="-1">Asks</h2></div>' + (S.open ? '' : '<button class="b" type="button" id="askOpenForm">' + ctx.I('plus') + 'Ask for something</button>') + '</div>' +
      (S.bad ? '<p class="fmsg" role="alert">' + ctx.esc(S.bad) + '</p>' : '') + (S.open ? formHtml(ctx, S) : '') + ul(on) + ul(fresh) +
      (old.length ? '<button class="linkb ask-old" type="button" id="askOld" aria-expanded="' + S.older + '">' + (S.older ? 'Hide earlier asks' : 'Earlier asks (' + old.length + ')') + '</button>' + (S.older ? ul(old) : '') : '');
  }
  function html(ctx) { return may(ctx) ? '<div class="card asks-c" id="asksCard" data-collapse="off">' + inner(ctx) + '</div>' : ''; }
  function paint(to) {
    var card = document.getElementById('asksCard');
    if (!card || !now) return;
    var note = JP.held && JP.held.of(card.contains(document.activeElement) ? document.activeElement : null), at = document.activeElement, caret = note && at.selectionStart != null ? [at.selectionStart, at.selectionEnd] : null;
    card.innerHTML = inner(now);
    var el = to && card.querySelector(to);
    if (el) { el.focus({ preventScroll: true }); return; }
    if (note) { JP.held.back(note); var b = document.activeElement; if (caret && b && b.setSelectionRange && b.type !== 'date') try { b.setSelectionRange(caret[0], caret[1]); } catch (e) { /* a box that has no caret */ } }
  }

  /* ---------- reading and sending ---------- */
  function read(ctx) {
    var S = st(ctx), n = S.wrote;   // what was read before a press is older than the press's own answer
    return rpc('asks_of', { p_property: owner(ctx).p_property, p_pitch: owner(ctx).p_pitch, p_development: owner(ctx).p_development }).then(function (rows) { if (S.busy) { S.missed = true; return; } if (S.wrote !== n) return read(ctx); S.rows = Array.isArray(rows) ? rows : []; S.bad = ''; paint(); },
      function () { S.bad = 'What\'s been asked for couldn\'t be read. Open the page again to try once more.'; paint(); });
  }
  function done(ctx, S) { S.busy = false; if (S.missed) { S.missed = false; read(ctx); } }   // what was read meanwhile is read again
  function put(S, a) { S.wrote++; var i = (S.rows || []).map(function (x) { return x.id; }).indexOf(a.id); if (i === -1) (S.rows = S.rows || []).unshift(a); else S.rows[i] = a; }
  function send(ctx) {
    var S = st(ctx);
    if (S.busy || preview(ctx) || !S.what || !S.note.trim()) return;
    S.id = S.id || newId();   // kept until it is in, so pressing again after a dropped line is the same ask
    S.busy = true; S.msg = ''; S.at = null; S.already = null; paint();
    rpc('ask_piece', Object.assign({ p_id: S.id, p_what: S.what, p_change: S.change, p_note: S.note.trim(), p_need_by: S.need || null }, owner(ctx))).then(function (x) {
      done(ctx, S);
      if (x.already) { S.already = x.ask; put(S, x.ask); paint('[data-ask-do="cancel"]'); return; }
      put(S, x.ask); S.open = false; S.what = S.note = S.need = ''; S.change = false; S.id = null;
      paint('[data-ask-row="' + x.ask.id + '"]');
    }, function (e) { done(ctx, S); S.msg = A.said(e); paint('#askSend'); });
  }
  function work(ctx, id, act, answer) {
    var S = st(ctx);
    if (S.busy || preview(ctx)) return;
    S.busy = true; S.msg = ''; S.at = id; paint();
    rpc('work_piece_ask', { p_id: id, p_action: act, p_answer: answer || null }).then(function (x) {
      done(ctx, S); S.end = null; put(S, x.ask);
      if (S.already && S.already.id === id) S.already = null;
      if (!x.ok) S.msg = A.going(x.ask) ? 'Somebody got there first. This is how it stands now.' : 'It had already ended.';
      paint('[data-ask-row="' + id + '"]');
    }, function (e) { done(ctx, S); S.msg = A.said(e); paint(); });
  }
  function open(ctx, what) {
    if (!may(ctx)) return;
    var S = st(ctx); now = ctx;
    S.open = true; S.msg = ''; if (what) { S.what = what; S.change = true; S.id = null; }
    paint(what ? '#askNote' : '#askWhat');
    var f = document.getElementById('askForm'); if (f && what) f.scrollIntoView({ block: 'center', behavior: global.matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' });
  }
  function wire(host, ctx) {
    var card = host && host.querySelector('#asksCard');
    if (!card) return;
    now = ctx;
    var S = st(ctx), ready = function () { var b = document.getElementById('askSend'); if (b) b.disabled = !(S.what && S.note.trim()) || S.busy || preview(ctx); };
    card.addEventListener('input', function (e) {
      var v = e.target.value;
      if (e.target.id === 'askNote') S.note = v; else if (e.target.id === 'askNeed') S.need = v; else if (e.target.id === 'askWhat') S.what = v; else if (e.target.id === 'askAnswer') { S.end.text = v; return; } else return;
      S.id = null;   // another ask from here on
      ready();
    });
    card.addEventListener('click', function (e) {
      var b = e.target.closest('button'), act = b && b.getAttribute('data-ask-do'), id = b && b.getAttribute('data-ask');
      if (!b || b.disabled) return;
      if (b.id === 'askOpenForm') open(ctx);
      else if (b.id === 'askShut') { S.open = false; S.msg = ''; S.already = null; paint('#askOpenForm'); }
      else if (b.id === 'askSend') send(ctx);
      else if (b.id === 'askOld') { S.older = !S.older; paint(); }
      else if (b.hasAttribute('data-ask-new')) { S.change = b.getAttribute('data-ask-new') === '1'; S.id = null; paint(); }
      else if (b.hasAttribute('data-ask-keep')) { id = S.end.id; S.end = null; S.msg = ''; paint('[data-ask-row="' + id + '"] button'); }
      else if (b.hasAttribute('data-ask-end')) { if (S.end.act === 'close' && !S.end.text.trim()) { S.at = S.end.id; S.msg = 'Say why, so the person who asked knows.'; paint('#askAnswer'); } else work(ctx, S.end.id, S.end.act, S.end.text.trim()); }
      else if (act === 'done' || act === 'close') { S.end = { id: id, act: act, text: '' }; S.msg = ''; paint('#askAnswer'); }
      else if (act) work(ctx, id, act);
    });
    read(ctx);
  }
  document.addEventListener('click', function (e) { var b = e.target.closest && e.target.closest('[data-ask-for]'); if (b && now) open(now, b.getAttribute('data-ask-for')); });

  JP.asks = { html: html, wire: wire, open: open, may: may };
})(window);
