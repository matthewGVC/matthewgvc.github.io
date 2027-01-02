/* ============================================================
   JOB PAGE: asking a person for a piece, or a change to one (piece_asks, 0097). Drawn straight after Marketing.

     GVC_JP.asks.html(ctx)           the card, or '' for somebody who can't ask on this job (GVC_SEES mayAsk, the database's own rule)
     GVC_JP.asks.wire(host, ctx)     reads the job's asks and draws them
     GVC_JP.asks.open(ctx, what, note)  opens the form on one piece, as a change (a showsheet's "Request a change"); note: words to start from, never over what is typed

   Writes go through ask_piece(), work_piece_ask(), press_ask() and want_ask() alone; nothing is emailed. Once an ask is a task in Asana (0098) its
   buttons are press_ask(): the desktop app sends the change, the card says "Sending it to Asana" and reads again every 5 seconds until Asana has answered;
   nothing here ever shows a change Asana hasn't confirmed. What is half typed is
   kept here, outside what is drawn. The words are assets/js/asks.js. An ask never closes by itself: a new file made here after
   it is only said beside it.
   ============================================================ */
(function (global) {
  'use strict';
  var JP = global.GVC_JP = global.GVC_JP || {}, A = global.GVC_ASKS, SHOW = 14 * 24 * 3600 * 1000, AGAIN = 5000, TIMES = { slow: 5000, wait: 20000 }, kept = {}, now = null, timer = null;

  function st(ctx) { var k = ctx.kind + ctx.row.id; return kept[k] || (kept[k] = { rows: null, bad: '', open: false, what: '', change: false, note: '', need: '', id: null, busy: false, sending: false, slow: false, doing: '', maybe: [], msg: '', already: null, end: null, older: false, wrote: 0, word: '', alone: null }); }
  function may(ctx) { return !!(A && ctx.see && ctx.see.mayAsk(ctx.kind, ctx.row, !!ctx.dev)); }
  function preview(ctx) { return !!(ctx.me && ctx.me.preview); }
  function owner(ctx) { var r = ctx.row.id; return { p_property: ctx.kind === 'listing' ? r : null, p_pitch: ctx.kind === 'pitch' ? r : null, p_development: ctx.kind === 'dev' ? r : null }; }
  function rpc(name, body) { return global.GVC_PROPS.call('/rest/v1/rpc/' + name, { method: 'POST', body: JSON.stringify(body) }); }
  /* f's answer, or none in TIMES.wait: then end(null, error) at once with error.late, and after(answer) if it comes all the same. slow() is called once on the way */
  function within(f, end, slow, after) {
    var over = false, t1 = setTimeout(slow, TIMES.slow), t2 = setTimeout(function () { stop(); end(null, { late: true }); }, TIMES.wait);
    function stop() { over = true; clearTimeout(t1); clearTimeout(t2); }
    f.then(function (x) { if (over) after(x); else { stop(); end(x); } }, function (e) { if (!over) { stop(); end(null, e); } });
  }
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
    var at = A.at(a), held = A.sending(a), t = a.task || {}, P = function (act, words, cls) { return btn(ctx, a, 'press-' + act, words, cls); };
    if (at === 'asana') {
      if (works && !held) acts = on ? (a.status === 'open' ? P('take', 'Take it', ' primary') : '') + P('done', 'Done', a.status === 'taken' ? ' primary' : '') + (t.mine ? P('back', 'Give it back') : '') : a.status === 'done' && Date.now() - Date.parse(a.ended_at) < SHOW ? P('undo', 'Not done after all') : '';
    } else if (on && works && at !== 'between') acts = (a.status === 'open' ? btn(ctx, a, 'take', 'Take it', ' primary') : '') + btn(ctx, a, 'done', 'Done', a.status === 'taken' ? ' primary' : '') + (a.status === 'taken' ? btn(ctx, a, 'back', 'Give it back') : '') + btn(ctx, a, 'close', 'Can\'t do it');
    if (on && mine) acts += at === 'asana' || at === 'between' ? btn(ctx, a, a.unwanted_at ? 'want' : 'unwant', a.unwanted_at ? 'It\'s needed after all' : 'No longer needed') : btn(ctx, a, 'cancel', 'Cancel the request');
    return '<li class="ask' + (on ? '' : ' over') + '" data-ask-row="' + esc(a.id) + '" tabindex="-1"><p class="ask-t"><b>' + esc(A.title(a)) + '</b>' + (A.late(a) ? ' <span class="soon">Late</span>' : '') + '</p><p class="ask-n" data-raw>' + esc(a.note) + '</p>' +
      '<p class="ask-w">' + esc(A.line(a)) + (on ? (newer(ctx, a) ? ' ' + esc(newer(ctx, a)) : '') : ' <span data-raw>' + esc(A.ended(a)) + '</span>') + '</p>' + (A.unwanted(a) ? '<p class="ask-w"><b>' + esc(A.unwanted(a)) + '</b></p>' : '') +
      (A.where(a) && (on || at === 'asana') ? '<p class="ask-w">' + esc(A.where(a)) + (t.gid ? ' <a href="https://app.asana.com/0/0/' + esc(t.gid) + '" target="_blank" rel="noopener">Open in Asana</a>' : at === 'asana' ? ' Ask Matt or Sydney if you need to know more.' : '') + '</p>' : '') +
      (S.alone === a.id ? '<p class="ask-w" role="status">This one didn\'t go to Asana. It\'s saved here.</p>' : '') +
      (A.pressed(a) ? '<p class="' + (held ? 'ask-w' : 'fmsg') + '" role="status">' + esc(A.pressed(a)) + '</p>' : '') +
      (e ? '<div class="ask-f"><label><span class="lbl">' + (e.act === 'close' ? 'Why not?' : 'Anything to tell them? You can leave this empty.') + '</span><input class="inp" id="askAnswer" maxlength="300" value="' + esc(e.text) + '"></label><div class="fbtn">' +
        '<button class="b primary" type="button" data-ask-end' + (S.busy ? ' disabled' : '') + '>' + (e.act === 'close' ? 'Say it can\'t be done' : 'Mark it done') + '</button><button class="b" type="button" data-ask-keep>Not yet</button></div></div>'
        : acts ? '<div class="fbtn">' + acts + (preview(ctx) ? ' <span class="sa-pre">Preview only</span>' : '') + '</div>' : '') +
      (S.doing === a.id ? '<p class="ask-w" role="status">' + (S.slow ? 'Still saving. The connection is slow.' : 'Saving.') + '</p>' : '') +
      (S.at === a.id && S.msg ? '<p class="fmsg" role="alert">' + esc(S.msg) + '</p>' : '') + '</li>';
  }
  function formHtml(ctx, S) {
    var esc = ctx.esc, MK = global.GVC_MARKETS, can = S.what && S.note.trim() && !S.busy && !preview(ctx), shut = S.sending ? ' disabled' : '';   // what is being sent can't be changed under it
    return '<div class="ask-f" id="askForm"><label><span class="lbl">What do you need?</span><select class="inp" id="askWhat"' + shut + '><option value="">Choose</option>' +
      A.WHAT.filter(function (w) { return w[0] !== 'signage' || MK.signage(ctx.row.market); }).map(function (w) { return '<option value="' + w[0] + '"' + (S.what === w[0] ? ' selected' : '') + '>' + esc(w[1]) + '</option>'; }).join('') + '</select></label>' +
      '<div><span class="lbl" id="askKind">Is it new?</span><div class="seg" role="group" aria-labelledby="askKind"><button type="button" data-ask-new="0" aria-pressed="' + !S.change + '"' + shut + '>A new one</button><button type="button" data-ask-new="1" aria-pressed="' + S.change + '"' + shut + '>A change</button></div></div>' +
      '<label class="ask-wide"><span class="lbl">' + (S.change ? 'What should change?' : 'What should it say or show?') + '</span><textarea class="inp" id="askNote" maxlength="500" rows="3" aria-describedby="askOpen"' + shut + '>' + esc(S.note) + '</textarea></label><p class="fmk-note ask-wide" id="askOpen">People who can open this page can read it: no client names or prices.</p>' +
      '<label><span class="lbl">Needed by, if there\'s a day</span><input class="inp" id="askNeed" type="date" min="' + A.today() + '" max="' + A.today(1) + '" value="' + esc(S.need) + '"' + shut + '></label>' +
      (S.already ? '<p class="fmk-state ask-wide" role="alert" data-ask-already>You already requested this on ' + esc(A.day(S.already.asked_at)) + '. ' + (/^(asana|between)$/.test(A.at(S.already)) ? btn(ctx, S.already, 'unwant', 'That one is no longer needed') : btn(ctx, S.already, 'cancel', 'Cancel that one')) + '</p>' : '') +
      (S.msg && !S.at ? '<p class="fmsg ask-wide" role="alert">' + esc(S.msg) + '</p>' : '') +
      (S.sending ? '<p class="fmk-note ask-wide" role="status" data-ask-sending>' + (S.slow ? 'Still sending. The connection is slow, so keep this page open.' : 'Sending.') + '</p>' : '') +
      (S.word === 'on' || S.word === 'late' ? '<p class="fmk-note ask-wide">' + (S.word === 'on' ? 'This also goes to Asana.' : 'This goes to Asana when the office computer is back.') + '</p>' : '') +
      '<div class="fbtn ask-wide"><button class="b primary" type="button" id="askSend"' + (can ? '' : ' disabled') + '>Send the request</button><button class="b" type="button" id="askShut"' + shut + '>Cancel</button>' + (preview(ctx) ? ' <span class="sa-pre">Preview only</span>' : '') + '</div></div>';
  }
  function inner(ctx) {
    var S = st(ctx), rows = S.rows || [], on = A.order(rows.filter(A.going)), over = rows.filter(function (a) { return !A.going(a); });
    var fresh = over.filter(function (a) { return a.status !== 'cancelled' && Date.now() - Date.parse(a.ended_at) < SHOW; }), old = over.filter(function (a) { return fresh.indexOf(a) === -1; });
    var ul = function (xs) { return xs.length ? '<ul class="asks">' + xs.map(function (a) { return askHtml(ctx, S, a); }).join('') + '</ul>' : ''; };
    return '<div class="card-h"><div><h2 tabindex="-1">Requests</h2></div>' + (S.open ? '' : '<button class="b" type="button" id="askOpenForm">' + ctx.I('plus') + 'Request something</button>') + '</div>' +
      (S.bad ? '<p class="fmsg" role="alert">' + ctx.esc(S.bad) + '</p>' : '') + (S.open ? formHtml(ctx, S) : '') + (!S.rows && !S.bad ? '<div data-ask-wait></div>' : '') + ul(on) + ul(fresh) +
      (old.length ? '<button class="linkb ask-old" type="button" id="askOld" aria-expanded="' + S.older + '">' + (S.older ? 'Hide earlier requests' : 'Earlier requests (' + old.length + ')') + '</button>' + (S.older ? ul(old) : '') : '');
  }
  function html(ctx) { return may(ctx) ? '<div class="card asks-c" id="asksCard" data-collapse="off">' + inner(ctx) + '</div>' : ''; }
  function waits(card) { var w = card && card.querySelector('[data-ask-wait]'); if (w && global.GVC_SKEL) global.GVC_SKEL.show(w, 'line', 2); }
  function paint(to) {
    var card = document.getElementById('asksCard');
    if (!card || !now) return;
    var note = JP.held && JP.held.of(card.contains(document.activeElement) ? document.activeElement : null), at = document.activeElement, caret = note && at.selectionStart != null ? [at.selectionStart, at.selectionEnd] : null;
    var day = card.querySelector('#askNeed'); if (!(day && day.validity && day.validity.badInput)) day = null;   // a day typed half way is in the box alone
    card.innerHTML = inner(now); waits(card);
    if (day && card.querySelector('#askNeed')) { day.disabled = st(now).sending; card.querySelector('#askNeed').replaceWith(day); }
    var el = to && card.querySelector(to);
    if (el) { el.focus({ preventScroll: true }); return; }
    if (note) { JP.held.back(note); var b = document.activeElement; if (caret && b && b.setSelectionRange && b.type !== 'date') try { b.setSelectionRange(caret[0], caret[1]); } catch (e) { /* a box that has no caret */ } }
  }

  /* ---------- reading and sending ---------- */
  function cur(ctx) { return now && now.kind === ctx.kind && now.row.id === ctx.row.id ? now : ctx; }   // the page may have been drawn again since a press
  function read(ctx) {
    var S = st(ctx), n = S.wrote;   // what was read before a press is older than the press's own answer
    return rpc('asks_of', { p_property: owner(ctx).p_property, p_pitch: owner(ctx).p_pitch, p_development: owner(ctx).p_development }).then(function (rows) { if (S.busy) { S.missed = true; return; } if (S.wrote !== n) return read(ctx); S.rows = Array.isArray(rows) ? rows : []; S.bad = ''; paint(); follow(ctx); },
      function () { S.bad = 'The requests couldn\'t be read. Open the page again to try once more.'; paint(); follow(ctx); });
  }
  /* while a press is on its way: read again, until it has ended or is ten minutes old (the database says so itself). One timer, and none once the card is gone */
  function follow(ctx) {
    clearTimeout(timer); timer = null; ctx = cur(ctx);
    if (now !== ctx || !(st(ctx).rows || []).some(A.sending)) return;
    timer = setTimeout(function () { if (document.getElementById('asksCard') && now) { ctx = cur(ctx); if (document.hidden) follow(ctx); else read(ctx); } }, AGAIN);
  }
  function done(ctx, S) { S.busy = false; if (S.missed) { S.missed = false; read(cur(ctx)); } }   // what was read meanwhile is read again
  function put(S, a) { S.wrote++; var i = (S.rows || []).map(function (x) { return x.id; }).indexOf(a.id); if (i === -1) (S.rows = S.rows || []).unshift(a); else S.rows[i] = a; }
  function send(ctx) {
    var S = st(ctx), box = document.getElementById('askNeed');
    if (S.busy || preview(ctx) || !S.what || !S.note.trim()) return;
    S.at = null;
    if (box && box.validity && !box.validity.valid) { S.msg = box.validity.badInput ? 'The day isn\'t finished. Finish it, or clear it.' : 'Pick a day from today to a year from today, or clear it.'; paint('#askNeed'); return; }
    S.id = S.id || newId();   // kept until it is in, so pressing again after a dropped line is the same ask
    S.busy = S.sending = true; S.slow = false; S.msg = ''; S.already = null; paint();
    // S.maybe: the requests that were sent and never answered. One leaves it only when it's known to be in, or not
    var id = S.id, others = S.maybe.filter(function (x) { return x !== id; }), before = S.maybe.indexOf(id) !== -1, gaveUp = false, slow = function () { S.slow = true; paint(); }, stop = function () { S.sending = S.slow = false; done(ctx, S); };
    var known = function (ids) { S.maybe = S.maybe.filter(function (x) { return ids.indexOf(x) === -1; }); }, come = function (x) { known([id]); put(S, x.ask); };
    // one sent before had no answer and was then changed: if it is there after all, the person hears so before a second one goes
    var first = others.length ? rpc('asks_of', owner(ctx)).then(function (rows) {
      if (gaveUp) return { before: null };   // they were told it wasn't sent: nothing goes behind their back
      var got = (rows || []).filter(function (a) { return others.indexOf(a.id) !== -1; }); known(others); if (got.length) return { before: got };
    }) : Promise.resolve();
    within(first.then(function (b) { if (b) return b; if (!before) S.maybe.push(id); return rpc('ask_piece', Object.assign({ p_id: id, p_what: S.what, p_change: S.change, p_note: S.note.trim(), p_need_by: S.need || null }, owner(ctx))); }), function (x, e) {
      gaveUp = !!(e && e.late); stop();
      if (e) {
        if (e.unsent ? !before : e.status < 500) known([id]);   // otherwise it may have been saved all the same
        S.msg = e.late ? 'No answer yet, so it may not have been sent. Press Send again. It won\'t be sent twice.' : A.said(e); paint('#askSend'); return;
      }
      if (x.before) { x.before.forEach(function (a) { put(S, a); }); S.msg = 'The request you sent before this one did arrive. It\'s in the list below. To send this one too, press Send again.'; paint('#askSend'); return; }
      come(x);
      if (x.already) { S.already = x.ask; paint('#askForm [data-ask-do]'); return; }
      S.alone = S.word && S.word !== 'off' && !x.ask.task ? x.ask.id : null;
      clear(S); paint('[data-ask-row="' + x.ask.id + '"]'); follow(ctx);
    }, slow, function (x) { if ('before' in x) return; come(x); if (S.id === id && !S.sending) { if (x.already) S.already = x.ask; else clear(S); } paint(); follow(ctx); });
  }
  function clear(S) { S.open = false; S.what = S.note = S.need = S.msg = ''; S.change = false; S.id = null; }
  /* act: work_piece_ask's own, 'press-' and press_ask's, or 'want' / 'unwant' */
  function work(ctx, id, act, answer) {
    var S = st(ctx);
    if (S.busy || preview(ctx)) return;
    S.busy = true; S.slow = false; S.msg = ''; S.at = S.doing = id; paint();
    var press = /^press-(.*)$/.exec(act), row = (S.rows || []).filter(function (x) { return x.id === id; })[0] || {}, seen = { p_status: row.status, p_taken: row.taken_name || null };   // how this page shows it: nothing is done over what it hasn't shown
    within(press ? rpc('press_ask', Object.assign({ p_id: id, p_action: press[1] }, seen)) : act === 'want' || act === 'unwant' ? rpc('want_ask', { p_id: id, p_wanted: act === 'want' }) : rpc('work_piece_ask', Object.assign({ p_id: id, p_action: act, p_answer: answer || null }, seen)), function (x, e) {
      S.doing = ''; S.slow = false; done(ctx, S);
      if (e) { S.msg = e.late ? 'No answer yet, so this may not have been saved. This is read again now.' : A.said(e); paint(); read(ctx); return; }
      S.end = null; put(S, x.ask);
      if (S.already && S.already.id === id) S.already = null;
      if (!x.ok) S.msg = !press && act !== 'want' && act !== 'unwant' && /^(asana|between)$/.test(A.at(x.ask)) ? 'It has gone to Asana since. This is how it stands now.' : A.going(x.ask) ? 'Somebody got there first. This is how it stands now.' : 'It had already ended.';
      paint('[data-ask-row="' + id + '"]'); follow(ctx);
    }, function () { S.slow = true; paint(); }, function (x) { if (S.end && S.end.id === id && x.ok) S.end = null; if (S.at === id) S.msg = ''; put(S, x.ask); paint(); follow(ctx); });
  }
  /* "You already requested this" is about one piece, new or changed: said of no other */
  function other(S, card) { S.already = null; var p = card && card.querySelector('[data-ask-already]'); if (p) p.remove(); }
  function open(ctx, what, note) {
    if (!may(ctx)) return;
    var S = st(ctx); now = ctx;
    if (S.sending) { var f0 = document.getElementById('askForm'); if (f0) f0.scrollIntoView({ block: 'center' }); return; }   // what is on its way isn't changed under it
    S.open = true; S.msg = ''; S.alone = S.already = null;
    rpc('asks_word', {}).then(function (w) { if (w !== S.word) { S.word = w; if (S.open) paint(); } }, function () { /* the line is left out */ }); if (what) { S.what = what; S.change = true; S.id = null; if (note && !S.note.trim()) S.note = note; }
    paint(what ? '#askNote' : '#askWhat');
    var f = document.getElementById('askForm'); if (f && what) f.scrollIntoView({ block: 'center', behavior: global.matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' });
  }
  function wire(host, ctx) {
    var card = host && host.querySelector('#asksCard');
    if (!card) return;
    now = ctx; waits(card);
    var S = st(ctx), ready = function () { var b = document.getElementById('askSend'); if (b) b.disabled = !(S.what && S.note.trim()) || S.busy || preview(ctx); };
    card.addEventListener('input', function (e) {
      var v = e.target.value;
      if (e.target.id === 'askNote') S.note = v; else if (e.target.id === 'askNeed') S.need = v; else if (e.target.id === 'askWhat') S.what = v; else if (e.target.id === 'askAnswer') { S.end.text = v; return; } else return;
      S.id = null;   // another ask from here on
      if (e.target.id === 'askWhat') other(S, card);
      ready();
    });
    card.addEventListener('click', function (e) {
      var b = e.target.closest('button'), act = b && b.getAttribute('data-ask-do'), id = b && b.getAttribute('data-ask');
      if (!b || b.disabled) return;
      if (b.id === 'askOpenForm') open(ctx);
      else if (b.id === 'askShut') { S.open = false; S.msg = ''; S.already = null; paint('#askOpenForm'); if (S.maybe.length) read(ctx); }
      else if (b.id === 'askSend') send(ctx);
      else if (b.id === 'askOld') { S.older = !S.older; paint(); }
      else if (b.hasAttribute('data-ask-new')) { if (S.change !== (b.getAttribute('data-ask-new') === '1')) { S.change = !S.change; S.id = null; other(S); } paint(); }
      else if (b.hasAttribute('data-ask-keep')) { id = S.end.id; S.end = null; S.msg = ''; paint('[data-ask-row="' + id + '"] button'); }
      else if (b.hasAttribute('data-ask-end')) { if (S.end.act === 'close' && !S.end.text.trim()) { S.at = S.end.id; S.msg = 'Say why, so the person who requested it knows.'; paint('#askAnswer'); } else work(ctx, S.end.id, S.end.act, S.end.text.trim()); }
      else if (act === 'done' || act === 'close') { S.end = { id: id, act: act, text: '' }; S.msg = ''; paint('#askAnswer'); }
      else if (act) work(ctx, id, act);
    });
    read(ctx);
  }
  document.addEventListener('click', function (e) { var b = e.target.closest && e.target.closest('[data-ask-for]'); if (b && now) open(now, b.getAttribute('data-ask-for')); });

  JP.asks = { html: html, wire: wire, open: open, may: may, times: TIMES };
})(window);
