/* ============================================================
   JOB PAGE: "Change the price", the quiet link by the large price at the top of a listing's page, and the "Contract price" line at the
   foot of its stages card.

     GVC_JP.priceAsk.price(ctx, shown)     → the figure the large price shows: a change on its way or not read back, where the price is Asana's, else null
     GVC_JP.priceAsk.html(ctx, figures)    → the price and size, with the link's place and the lines' under them (figures as it is for anyone else)
     GVC_JP.priceAsk.contractHtml(ctx)     → the contract price's place, or '' for anyone who may not see it
     GVC_JP.priceAsk.wire(ctx)             → reads the last price changes, the switch and the contract price (once per page load), draws, wires
       ctx.priceShown() = { value, source } the large price and whose it is; ctx.figures() = its HTML, drawn again when a change is made or lands

   Asana stays the master. Each form asks the database (ask_price), the desktop app writes one number once, and the normal
   read brings an asking price back. Who, which field, what may be typed and every sentence are assets/js/price-fix.js.

   Both are for the owner, admins and that market's ops (GVC_SEES 'fixInAsana' and mayEdit). THE CONTRACT PRICE is never asked for or drawn
   for anybody else, a person previewed in View as included. It is read only through contract_price(), and is kept in this page's memory alone:
   never in the console, in storage, in an address or in the page's title.

   The switch is the sync_state row of kind 'price-write', as it stood when the page read it. Off: no links. The desktop app gone quiet: the price's
   link is drawn disabled and a line says why. What is saved, and the line about another source's price, stay either way. Under View as the
   buttons are drawn disabled, "Preview only", and nothing is ever sent.

   Each form is the address form's <dialog> (address-ask.js) with the dates form's one question in it (dates-ask.js). Only one is open at a time: opening
   the other puts the first away with what was typed in it. A redraw, or the page reading the listing again, keeps an open form and its typing.
   While a change is on its way the page asks every 5 seconds for 2 minutes, then every 30, and stops at 10 minutes.
   ============================================================ */
(function (global) {
  'use strict';
  var JP = global.GVC_JP = global.GVC_JP || {};
  var PHONE = '(max-width:640px)', FAST_MS = 2 * 60000, IDLE_MS = 900, SLOW_MS = 3000, KINDS = ['price', 'contract'];
  var P = function () { return global.GVC_PRICE_FIX; };
  var out = null;   // a change on its way, across the page's own reload: { id, k, form, why }; why: it was refused, and nothing says so yet
  var st = fresh(null);
  /* form: the open one { k, text, start, from, what, box, by }; parked: one put away for the other, by kind; answer: what contract_price() said;
     saved: a contract price sent from this page has landed; fixed: how many saves have been answered here, so a read that began before one never undoes it */
  function fresh(row) { return { row: row, ctx: null, sw: null, at: 0, rows: [], readAt: 0, answer: null, answerAt: 0, read: false, form: null, parked: {}, why: {}, busy: false, sure: false, saved: false, askedAt: 0, fixed: 0, top: '', timer: null, idle: null, since: 0 }; }

  function $(id) { return document.getElementById(id); }
  function call(path, init) { return global.GVC_PROPS.call(path, init); }
  function preview(ctx) { return !!(ctx.me && ctx.me.preview); }
  function rental(ctx) { return ctx.row.kind === 'rental'; }

  /* ---------- who, and what holds now ---------- */
  function person(ctx) { return ctx.kind === 'listing' && !!P() && !!ctx.see && ctx.see.can('fixInAsana') && ctx.see.mayEdit(ctx.row); }
  function mayPrice(ctx) {
    if (!person(ctx) || ctx.row.stage === 'Sold' || ctx.row.stage === 'Rented') return false;
    var f = P().fits(ctx.row);
    return f.ok || !!f.no;
  }
  function mayContract(ctx) { return person(ctx) && P().fitsContract(ctx.row); }
  function may(ctx, k) { return k === 'price' ? mayPrice(ctx) : mayContract(ctx); }
  /* never said to be late before it has been read again (asana-fix.js asOf) */
  function asOf() { return global.GVC_ASANA_FIX.asOf(st.rows, st.readAt, Date.now()); }
  function contract() { return P().contractLine(st.answer, global.GVC_ASANA_FIX.asOf([st.answer && st.answer.tried], st.answerAt, Date.now())); }
  function line(ctx, k) { return !may(ctx, k) ? null : k === 'price' ? P().lineOf(st.rows, ctx.row, asOf()) : st.answer && contract().line; }
  function isOn(ctx) { return P().isOn(st.sw, ctx.row.market, st.at); }
  function isAway(ctx) { return P().isAway(st.sw, ctx.row.market, st.at); }
  function going(ctx, k) { var l = line(ctx, k); return !!l && l.kind === 'waiting'; }
  function canAsk(ctx, k) { return isOn(ctx) && !going(ctx, k) && (k === 'price' ? mayPrice(ctx) && P().fits(ctx.row).ok : mayContract(ctx) && !!st.answer); }
  function what(ctx, k) { return k === 'price' ? P().fieldFor(ctx.row) : 'contract'; }
  /* what the change starts from: the newest save of this field that isn't read back yet, else our copy of Asana's */
  function fromOf(ctx, k) {
    if (k === 'contract') return contract().from;
    var f = what(ctx, k), done = P().asks(st.rows).filter(function (w) { return w.status === 'done'; });
    return done.length && done[0].value.field === f && P().overlay(done, ctx.row, Date.now()) !== null ? done[0].value.to : P().held(ctx.row, f);
  }
  /* what the price was for the person: that, or the Original Price while Current is blank */
  function wasOf(ctx, k, from) { return from === null && k === 'price' && what(ctx, k) === 'current' ? P().held(ctx.row, 'original') : from; }
  function textOf(n) { return n === null ? '' : P().money(n); }
  function asking(ctx) { var s = ctx.priceShown(), n = P().num(priceOf(ctx, s)); return n !== null ? n : P().num(s.value); }
  function priceOf(ctx, shown) {
    var theirs = shown.value !== null && shown.source !== 'Asana';
    return st.row === ctx.row && st.read && !theirs && mayPrice(ctx) ? P().overlay(st.rows, ctx.row, asOf()) : null;
  }

  /* ---------- the lines and the links ---------- */
  function off(ctx) { return preview(ctx) ? ' disabled' : ' aria-haspopup="dialog" aria-expanded="false"'; }
  function pre(ctx) { return preview(ctx) ? ' <span class="sa-pre">Preview only</span>' : ''; }
  function sheetHtml(k) { return '<dialog class="sa-sheet da-sheet ad-sheet" id="' + k + 'Sheet" aria-labelledby="' + k + 'H"></dialog>'; }
  function lineHtml(ctx, k) {
    var l = line(ctx, k), esc = ctx.esc, aside = k === 'price' ? P().aside(ctx.row, ctx.priceShown(), st.rows, Date.now()) : '', html = '';
    if (aside) html += '<p class="sa-line" id="priceAside" tabindex="-1">' + esc(aside) + '</p>';
    if (l && l.kind === 'done' && aside) l = null;   // the line above says what Asana has, and the price over it is another's: it won't catch up
    if (!l && k === 'contract' && st.saved && st.answer) html += '<p class="sa-line" id="contractLine" data-state="saved" tabindex="-1">' + esc(P().SAVED) + '</p>';
    if (l) html += '<p class="sa-line' + (/^(newer|failed|old|unsure)$/.test(l.kind) ? ' bad' : '') + '" id="' + k + 'Line" data-state="' + l.kind + '" tabindex="-1">' + esc(l.text) +
      (l.act && canAsk(ctx, k) ? ' <button class="linkb" type="button" id="' + k + 'Act"' + off(ctx) + '>' + esc(l.act.label) + '</button>' + pre(ctx) : '') + '</p>';
    return html + (st.why[k] ? '<p class="sa-line bad" id="' + k + 'Why" tabindex="-1">' + esc(st.why[k]) + '</p>' : '');
  }
  function priceControl(ctx) {
    var fit = P().fits(ctx.row), esc = ctx.esc, none, word;
    if (!isOn(ctx) && !isAway(ctx)) return '';
    if (!fit.ok) return '<p class="sa-line sa-quiet" id="priceNo">' + esc(fit.no) + '</p>';
    if (going(ctx, 'price')) return '';
    none = ctx.priceShown().value === null && priceOf(ctx, ctx.priceShown()) === null && wasOf(ctx, 'price', fromOf(ctx, 'price')) === null;
    word = none ? 'Set the price' : 'Change the price';
    return (none ? '<p class="pa-none" id="priceNone">Asking price: not set</p>' : '') +
      (isAway(ctx) ? '<button class="sa-trig" type="button" id="priceBtn" disabled aria-describedby="priceAway">' + word + '</button><p class="sa-line sa-quiet" id="priceAway">' + esc(global.GVC_ASANA_FIX.awaySays('the price')) + '</p>'
        : '<button class="sa-trig" type="button" id="priceBtn"' + off(ctx) + '>' + word + '</button>' + pre(ctx) + (preview(ctx) ? '' : sheetHtml('price')));
  }
  /* a saved price, or a try, is said whatever the switch says, and with the switch off nothing saved is nothing to say; only the button goes with it, and a desktop app gone quiet says why, as the price's does */
  function contractControl(ctx) {
    if (!st.answer || (!st.answer.last && !st.answer.tried && !isOn(ctx) && !isAway(ctx))) return '';
    var c = contract(), can = canAsk(ctx, 'contract'), away = isAway(ctx) && !going(ctx, 'contract');
    return '<p class="sa-line" id="contractMain" tabindex="-1"><b>Contract price:</b> ' + ctx.esc(c.main) +
      (can ? ' <button class="linkb" type="button" id="contractBtn" aria-describedby="contractMain"' + off(ctx) + '>' + ctx.esc(c.button) + '</button>' + pre(ctx) : away ? ' <button class="linkb" type="button" id="contractBtn" disabled aria-describedby="contractAway">' + ctx.esc(c.button) + '</button>' : '') + '</p>' +
      (away ? '<p class="sa-line sa-quiet" id="contractAway">' + ctx.esc(global.GVC_ASANA_FIX.awaySays('the contract price')) + '</p>' : '') + (can && !preview(ctx) ? sheetHtml('contract') : '');
  }

  /* ---------- the form ---------- */
  function sheet(k) { return $(k + 'Sheet'); }
  function isOpen(k) { return !!(sheet(k) && sheet(k).open); }
  function box() { return $(st.form.k + '-box'); }
  function typed(ctx) { return P().refuse(st.form.from, box().value, st.form.k === 'price' && rental(ctx)); }
  function err(text) { var e = st.form && $(st.form.k + 'Err'); if (e && e.textContent !== text) e.textContent = text; }
  function says(ctx) {
    var f = st.form, t = typed(ctx), to = t.no ? null : t.n;
    var list = f.k === 'contract' ? P().contractSays({ from: f.from, to: to, older: !!(st.answer && st.answer.older) })
      : P().says({ row: ctx.row, from: f.from, to: to, typedRent: ctx.priceShown().source === 'typed', contract: !!$('contractMain'), rows: st.rows, now: Date.now() });
    $(f.k + 'Say').innerHTML = list.map(function (s) { return '<p data-say="' + s.id + '">' + ctx.esc(s.text) + '</p>'; }).join('');
  }
  function formHtml(ctx, k) {
    var esc = ctx.esc, head = k === 'price' ? $('priceBtn').textContent : st.answer.last ? 'Change the contract price' : 'Save the contract price';
    return '<form id="' + k + 'Form" novalidate><h3 class="sa-h" id="' + k + 'H" tabindex="-1">' + esc(head) + '</h3>' +
      '<div class="da-f pa-f"><label for="' + k + '-box">' + (k === 'contract' ? 'Contract price' : rental(ctx) ? 'Asking rent a month' : 'Asking price') + '</label><input class="inp" type="text" inputmode="decimal" id="' + k + '-box" autocomplete="off" value="' + esc(st.form.text) + '"></div>' +
      '<div class="ad-say" id="' + k + 'Say"></div><div class="da-foot"><p class="fmsg" id="' + k + 'Err" role="alert"></p><div class="sa-yn"><button class="b primary" type="submit" id="' + k + 'Save" aria-describedby="' + k + 'Say">Save to Asana</button>' +
      '<button class="b ghost" type="button" id="' + k + 'Cancel">Cancel</button></div></div></form>' +
      '<div id="' + k + 'Sure" hidden><p class="sa-say" id="' + k + 'SureText" tabindex="-1"></p><div class="sa-yn"><button class="b primary" type="button" id="' + k + 'Yes">Yes, save it</button><button class="b ghost" type="button" id="' + k + 'Back">Back</button></div></div>';
  }
  /* the question, or with none the form again, where nothing has been answered yet */
  function step(q, focus) {
    var k = st.form.k, d = sheet(k), to = $(k + (q ? 'SureText' : 'H'));
    st.sure = !!q;
    $(k + 'Form').hidden = !!q; $(k + 'Sure').hidden = !q;
    if (q) { to.textContent = q; st.askedAt = Date.now(); d.setAttribute('role', 'alertdialog'); } else d.removeAttribute('role');
    d.setAttribute('aria-labelledby', to.id);
    if (focus !== false) to.focus();
  }
  /* o.draft: a form as it was before the page drew itself again, or was put away. When what Asana has is another by now, an untouched box takes the
     new price, and one typed in says so. o.text: a price to start with (the line's own button). o.by: the button that opened it */
  function openForm(ctx, k, o) {
    var d = sheet(k), at = document.activeElement, other = k === 'price' ? 'contract' : 'price', draft = o.draft, from, start, touched, note = '';
    if (!d || d.open || st.busy) return;
    if (isOpen(other)) { st.parked[other] = st.form; closeForm(false); }
    if (!draft && !o.text && st.parked[k]) { draft = Object.assign({}, st.parked[k], { box: false }); }
    delete st.parked[k];
    if (st.why[k]) { st.why[k] = ''; if ($(k + 'Why')) $(k + 'Why').remove(); }
    if (k === 'contract') st.saved = false;
    from = fromOf(ctx, k); start = textOf(wasOf(ctx, k, from));
    touched = !!draft && draft.text !== draft.start;
    if (touched && draft.what !== what(ctx, k)) note = P().SINCE.moved; else if (touched && draft.from !== from) note = P().SINCE.changed;
    st.form = { k: k, text: touched ? draft.text : o.text || start, start: start, from: from, what: what(ctx, k), box: !!draft && draft.box, by: (draft && draft.by) || o.by || k + 'Btn' };
    d.innerHTML = formHtml(ctx, k);
    if (global.matchMedia(PHONE).matches && d.showModal) d.showModal(); else d.show();
    expanded(k, true);
    step('', !o.draft);
    // opened again by itself: the person may be typing somewhere else, and show() takes the cursor to the form
    if (o.draft && at && at !== document.body && at.isConnected && !d.contains(at)) at.focus({ preventScroll: true });
    // the box they were typing in went with the old page
    else if (o.draft && st.form.box) { box().focus(); box().setSelectionRange(1e4, 1e4); }
    says(ctx);
    if (note) err(note);
  }
  function expanded(k, on) { var b = $(st.form.by) || $(k + 'Btn'); if (b) b.setAttribute('aria-expanded', on ? 'true' : 'false'); return b; }
  function closeForm(focus) {
    clearTimeout(st.idle);
    if (!st.form) return;
    var k = st.form.k, d = sheet(k), b = expanded(k, false);
    st.form = null; st.sure = false;
    if (d) { if (d.open) d.close(); d.innerHTML = ''; }
    if (b && focus !== false) b.focus();
  }

  /* never under View as: the buttons that open a form are disabled there, and this refuses as well */
  function save(ctx) {
    if (st.busy || preview(ctx) || !st.form || !isOpen(st.form.k)) return;
    var f = st.form, t = typed(ctx), rent = f.k === 'price' && rental(ctx), q;
    clearTimeout(st.idle);
    if (t.no) { if (st.sure) step('', false); err(t.no); return; }
    err('');
    q = P().question({ to: t.n, was: wasOf(ctx, f.k, f.from), rental: rent, contract: f.k === 'contract', asking: f.k === 'contract' ? asking(ctx) : null });
    if (q && !st.sure) return step(q);
    send(ctx, f, t.n);
  }
  function send(ctx, f, to) {
    var o = out = { id: ctx.row.id, k: f.k, form: f, why: '' }, gone = function () { return !st.row || st.row.id !== o.id; };
    st.busy = true;
    shut(true);
    call('/rest/v1/rpc/ask_price', { method: 'POST', body: JSON.stringify({ p_property: ctx.row.id, p_what: f.what, p_from: f.from, p_to: to }) }).then(function (r) {
      out = null;
      if (gone()) return;
      var w = Array.isArray(r) ? r[0] : r, v = (w && w.value) || {};
      st.busy = false; st.since = st[f.k === 'price' ? 'readAt' : 'answerAt'] = Date.now(); st.fixed++;
      closeForm(false);
      if (w && w.id && f.k === 'price') st.rows = [w].concat(st.rows.filter(function (x) { return x.id !== w.id; }));
      if (w && w.id && f.k === 'contract') st.answer = Object.assign({ last: null, older: false }, st.answer, { tried: { to: v.to, from: v.from, status: w.status, error: w.error, seen: w.seen, asked_at: w.asked_at, done_at: w.done_at } });
      shut(false);
      if (!st.read) { st.reread = true; return; }   // the page is reading the listing again, and may have begun before this was saved: it reads once more
      paint(st.ctx);
      if ($(f.k + 'Line')) $(f.k + 'Line').focus();
    }, function (e) {
      if (gone()) { out = null; return; }
      o.why = P().said(e);
      st.busy = false; shut(false);
      refused(st.ctx);
    });
  }
  function shut(on) { [].slice.call(document.querySelectorAll('#priceHost button, #contractHost button')).forEach(function (b) { if (!/Away$/.test(b.getAttribute('aria-describedby') || '')) b.disabled = on; }); }
  /* refused: said in the form, which keeps what was typed (opened again when the page has drawn itself since); under the line when there is no form to open */
  function refused(ctx) {
    var o = out;
    if (!o || !o.why || !st.read) return;
    out = null;
    if (!isOpen(o.k)) openForm(ctx, o.k, { draft: o.form });
    if (isOpen(o.k)) { step(''); err(o.why); return; }
    st.why[o.k] = o.why; st.parked[o.k] = o.form;
    if ($(o.k + 'Host')) { paint(ctx); if ($(o.k + 'Why')) $(o.k + 'Why').focus(); } else if ($('actMsg')) $('actMsg').textContent = o.why;
  }

  /* ---------- drawing ---------- */
  function paint(ctx) {
    var at = document.activeElement && document.activeElement.id, top;
    if ($('priceHost')) {
      top = ctx.figures();
      if (top !== st.top) { $('priceTop').innerHTML = top; st.top = top; }
    }
    KINDS.forEach(function (k) {
      if (!$(k + 'Host') || isOpen(k)) return;   // an open form is never drawn over
      put($(k + 'LineHost'), lineHtml(ctx, k));
      put($(k + 'Control'), k === 'price' ? priceControl(ctx) : contractControl(ctx));
      // the line the person was on is gone, or is another: the keyboard stays where it was
      if (at && at.indexOf(k) === 0 && !(document.activeElement && document.activeElement.id)) { var to = $(at) || $(k + 'Aside') || $(k + 'Main') || $(k + 'Btn'); if (to && !to.disabled) to.focus({ preventScroll: true }); }
      bind(k);
    });
    follow();
  }
  // drawn again only when it would differ, so a read landing in the background never takes the focus off a link
  function put(el, html) { if (el._was !== html) { el.innerHTML = html; el._was = html; } }
  function bind(k) {
    var d = sheet(k);
    [k + 'Btn', k + 'Act'].forEach(function (id) {
      var b = $(id);
      if (!b || b.disabled || b._pa) return;
      b._pa = true;
      b.addEventListener('click', function () {
        if (st.busy) return;
        if (isOpen(k)) return closeForm();
        var l = line(st.ctx, k);
        openForm(st.ctx, k, { by: id, text: id === k + 'Act' && l && l.act ? textOf(l.act.to) : '' });
      });
    });
    if (!d || d._pa) return;
    d._pa = true;
    d.addEventListener('submit', function (e) { e.preventDefault(); if (!st.sure) save(st.ctx); });
    d.addEventListener('input', function () {
      st.form.text = box().value; st.form.box = document.activeElement === box();
      clearTimeout(st.idle);
      err('');
      says(st.ctx);
      // why it would be refused, once the person has stopped: never at the first key
      st.idle = setTimeout(function () { if (st.form && isOpen(k) && !st.busy && st.form.text.trim() && st.form.text !== st.form.start) err(typed(st.ctx).no || ''); }, IDLE_MS);
    });
    // gone on to something else on the page: a redraw never brings the cursor back here
    d.addEventListener('focusout', function (e) { if (st.form && e.relatedTarget && !d.contains(e.relatedTarget)) st.form.box = false; });
    d.addEventListener('click', function (e) {
      if (e.target === d) {   // the dimmed page behind a phone's sheet: it closes only when nothing would be lost
        if (d.matches(':modal') && e.clientY < d.getBoundingClientRect().top && !st.busy && st.form.text === st.form.start) closeForm();
        return;
      }
      var b = e.target.closest && e.target.closest('button');
      if (!b || b.disabled) return;
      if (b.id === k + 'Cancel') closeForm();
      else if (b.id === k + 'Back') step('');
      else if (b.id === k + 'Yes' && Date.now() - st.askedAt >= 600) save(st.ctx);   // sooner is the second half of a double press on the button that stood here before: never a yes
    });
    // Escape: from the question back to the form; from the form, shut. One press can come as both events
    var last = 0, esc = function (e) {
      e.preventDefault(); e.stopPropagation();
      if (st.busy || !isOpen(k) || Date.now() - last < 50) return;
      last = Date.now();
      if (st.sure) step(''); else closeForm();
    };
    d.addEventListener('cancel', esc);
    d.addEventListener('keydown', function (e) { if (e.key === 'Escape') esc(e); });
  }

  /* ---------- while it is on its way ---------- */
  function stop() { if (st.timer) { clearTimeout(st.timer); st.timer = null; } }
  function state(k) { var l = line(st.ctx, k); return l ? l.kind : ''; }
  function follow() {
    stop();
    if (!/^(waiting|done)$/.test(state('price')) && state('contract') !== 'waiting') { st.since = 0; return; }
    if (!st.since) st.since = Date.now();
    var gone = Date.now() - st.since, mine = st;
    if (gone > P().WAIT_MS && !KINDS.some(function (k) { return state(k) === 'waiting'; })) return;
    st.timer = setTimeout(function () { tick(mine); }, global.__pricePollMs || (gone < FAST_MS ? 5000 : 30000));
  }
  function tick(mine) {
    if (st !== mine || (st.ctx.currentRow && st.ctx.currentRow() !== st.row)) return;
    var was = KINDS.map(state), sent = was[1] === 'waiting' ? st.answer.tried.to : null, jobs = [], next = function () { if (st === mine) follow(); };
    if (Date.now() - st.since > P().WAIT_MS && was.indexOf('waiting') === -1) return paint(st.ctx);
    if (was[0] === 'waiting') jobs.push(readRows());
    if (was[1] === 'waiting') jobs.push(readContract());
    if (jobs.length) { Promise.all(jobs).then(function () { if (st !== mine) return; if (sent !== null && !state('contract') && st.answer && st.answer.last && st.answer.last.to === sent) st.saved = true; if (KINDS.map(state).join() !== was.join()) paint(st.ctx); else next(); }); return; }
    if (was[0] !== 'done') return paint(st.ctx);
    // Asana has it: has the workspace read it back? Never while a form is open: the page would be drawn again under it
    call('/rest/v1/properties?id=eq.' + encodeURIComponent(st.row.id) + '&select=asana').then(function (rows) {
      if (st !== mine || st.form || st.busy) return next();
      if (!rows || !rows[0] || P().lineOf(st.rows, Object.assign({}, st.row, { asana: rows[0].asana }), Date.now())) return next();
      stop();
      if (JP.reload) JP.reload();
    }, next);
  }
  // select=*, never the newest column by name: a read must not fail while the database is a step behind
  function readRows() {
    var mine = st, n = st.fixed;
    if (!mayPrice(st.ctx)) return Promise.resolve();
    return call('/rest/v1/asana_writes?property_id=eq.' + encodeURIComponent(st.row.id) + '&field=eq.' + P().ASKING + '&select=*&order=asked_at.desc&limit=10')
      // never one for a task this listing had before
      .then(function (rows) { if (st === mine && n === st.fixed) { st.rows = (rows || []).filter(function (w) { return !w.task_gid || String(w.task_gid) === String(st.row.asana_gid); }); st.readAt = Date.now(); } }, function () { /* unreadable: the line stays as it was */ });
  }
  /* asked as a POST, so no copy of the answer is kept by the browser */
  function readContract() {
    var mine = st, n = st.fixed;
    if (!mayContract(st.ctx) || !$('contractHost')) return Promise.resolve();
    var ask = function () { return call('/rest/v1/rpc/contract_price', { method: 'POST', body: JSON.stringify({ p_property: mine.row.id }) }); };
    // a question, so it is safe to ask once more, as every other read does
    return ask().catch(function (e) { if (e && e.status && e.status < 500 || e && e.signIn) throw e; return new Promise(function (r) { setTimeout(r, 1500); }).then(ask); })
      .then(function (a) { if (st === mine && n === st.fixed) { st.answer = a || null; st.answerAt = Date.now(); } }, function () { /* unreadable: nothing is said of it */ });
  }
  function readSwitch() {
    var mine = st;
    return call('/rest/v1/sync_state?kind=eq.' + P().KIND + '&select=kind,checked_at,ok,detail')
      .then(function (rows) { if (st === mine) { st.sw = (rows || [])[0] || null; st.at = Date.now(); } }, function () { /* unreadable: no link */ });
  }
  function readAll() {
    var mine = st;
    // a slow answer about the contract price never holds up the asking price: it is drawn when it comes
    var theirs = readContract(), late = false, soon = new Promise(function (r) { setTimeout(function () { late = true; r(); }, SLOW_MS); });
    theirs.then(function () { if (late && st === mine && st.read) paint(st.ctx); });
    return Promise.all([readRows(), readSwitch(), Promise.race([theirs, soon])]).then(function () {
      if (st !== mine || !st.reread) return;
      st.reread = false;   // a save was answered while these were being read
      return Promise.all([readRows(), readContract()]);
    });
  }

  JP.priceAsk = {
    price: priceOf,
    html: function (ctx, figures) {
      if (!mayPrice(ctx)) return figures;
      st.top = figures;
      return '<div class="da pa" id="priceHost"><div class="pa-top"><div id="priceTop">' + figures + '</div><div id="priceControl"></div></div><div id="priceLineHost" role="status">' + (st.row === ctx.row && st.read ? lineHtml(ctx, 'price') : '') + '</div></div>';
    },
    contractHtml: function (ctx) { return mayContract(ctx) ? '<div class="da ct" id="contractHost"><div id="contractControl"></div><div id="contractLineHost" role="status">' + (st.row === ctx.row && st.read ? lineHtml(ctx, 'contract') : '') + '</div></div>' : ''; },
    wire: function (ctx) {
      if (!$('priceHost') && !$('contractHost')) { stop(); st = fresh(null); return; }   // drawn only for who may: nothing is read for anyone else
      var draft = st.busy ? null : st.form, old = st, same = !!st.row && st.row.id === ctx.row.id;
      if (st.row === ctx.row) {
        st.ctx = ctx;
        if (!st.read) return;
        st.form = null;
        paint(ctx);
        if (draft) openForm(ctx, draft.k, { draft: draft });
        if (st.busy) shut(true);
        return;
      }
      stop();
      clearTimeout(st.idle);
      // the page read this listing again (something else on it was saved): a form half filled in opens as it was
      st = fresh(ctx.row); st.ctx = ctx;
      // what was known stays until the new answers are in, or can't be had
      if (same) { st.rows = old.rows; st.readAt = old.readAt; st.answer = old.answer; st.answerAt = old.answerAt; st.sw = old.sw; st.at = old.at; st.since = old.since; st.kept = draft || old.kept || null; st.parked = old.parked; }   // kept: in case it is read again before this reading is back
      st.busy = !!out && out.id === ctx.row.id && !out.why;   // one sent before the page read the listing again is still on its way
      var mine = st, draw = function () {
        if (st !== mine) return;
        var kept = st.kept;
        st.read = true; st.kept = null;
        paint(st.ctx);
        if (kept && sheet(kept.k)) openForm(st.ctx, kept.k, { draft: kept }); else if (kept) st.parked[kept.k] = kept;   // no form to open just now: the typing waits for the next one
        refused(st.ctx);
        if (st.busy) shut(true);
      };
      if (same && old.read) draw();   // from what was known, at once: nobody waits for the reads with half a price typed
      readAll().then(draw);
    }
  };
})(window);
