/* ============================================================
   ERRORS PAGE: "Fix it here" (R9, D171). A line whose answer is one of a listing's dates, its zip or its Elliman link gets a small form
   of its own, beside "Fix in Asana". What each line offers and every sentence are assets/js/asana-fix.js; the change is one ask_fix call (0051),
   sent on by the desktop app, and the read that brings the date back judges the line again, so nobody presses Mark fixed.

     GVC_ERRORS_FIX.set(ctx)       on each load of the page: ctx = { rows, sw, me, sees, rowOf(id), esc, redraw(it), reload(), today }
                                   rows: the last day's asana_writes of field 'fix', 'zip' and 'listingUrl', newest first; sw: the sync_state row 'fix-write'
     GVC_ERRORS_FIX.parts(it)      → { btn, form, status } the line's pieces of HTML ('' where there is nothing to draw)
     GVC_ERRORS_FIX.brief(it)      → the line in few words where its button is drawn, else null
     GVC_ERRORS_FIX.click(b, li, it)   → true when the click was one of its own
     GVC_ERRORS_FIX.after()        after the lines are drawn: watches what is on its way, and opens a form "Look again" waited for

   Drawn only for a person who may change that listing (GVC_SEES 'fixInAsana' and mayEdit), on a listing that fits, while the switch says its
   market is on; the status line stays for them when it is off. While the desktop app has gone quiet the line has
   Fix in Asana instead, as it does with the switch off, and the page says why once, at the top (awayNote, #awayNote). Under View as the button is disabled, "Preview only", and a forced click sends nothing.
   ============================================================ */
(function (global) {
  'use strict';
  var C = null, busy = false, timer = null, since = 0, kinds = {}, again = null;   // again: the line "Look again" was pressed on { line, id, row, ready, late }
  var FAST_MS = 2 * 60000;
  var FX = function () { return global.GVC_ASANA_FIX; };
  function keyOf(it) { return it.id + '|' + it.key; }

  /* the listing, what this line offers and the newest changes to the dates it is about; null when this person can't use it here */
  function about(it) {
    if (!C || !FX() || !it || !it.id || (it.table || 'properties') !== 'properties' || !C.sees.can('fixInAsana')) return null;
    var row = C.rowOf(it.id);
    if (!row || !C.sees.mayEdit(row)) return null;
    var stored = ((row.match || {}).list || []).filter(function (m) { return (m.key || m.code) === it.key; })[0];
    var offer = stored && FX().offerOf(stored, row, C.today);
    if (!offer) return null;
    var keys = {};
    offer.options.forEach(function (o) { if (o.input) keys[o.input] = 1; Object.keys(o.set || {}).forEach(function (k) { keys[k] = 1; }); });
    var at = Date.now(), all = (C.rows || []).filter(function (w) { return w.property_id === row.id; }).map(function (w) { return FX().asFix(w, at); }).filter(Boolean);
    var mine = all.filter(function (w) { return Object.keys(FX().changes(w.value)).some(function (k) { return keys[k]; }); });   // the line's own; `all` are the listing's
    var held = FX().stored(row);
    return { row: row, offer: offer, rows: mine, all: all, held: held, on: FX().isOn(C.sw, row.market, C.at), away: FX().isAway(C.sw, row.market, C.at), line: FX().lineOf(mine, held, row.kind, Date.now()) };
  }
  function looking(it) { return again && again.line === keyOf(it) ? again : null; }

  function link(row, words) {
    var url = String((row.asana && row.asana.permalink) || '');
    return /^https:\/\/app\.asana\.com\//.test(url) ? '<a class="link" href="' + C.esc(url) + '" target="_blank" rel="noopener">' + C.esc(words) + '</a>' : C.esc(words);
  }
  function statusHtml(it, a) {
    var l = a.line, g = looking(it), W = FX().CLOSED_WORDS;
    if (g && !g.ready) return '<span class="fxs" tabindex="-1">' + (g.late ? C.esc(W.waited).replace('Look at it in Asana', link(a.row, 'Look at it in Asana')) : C.esc(W.reading)) + '</span>';
    if (!l) return '';
    var pre = C.me && C.me.preview;
    return '<span class="fxs' + (/^(newer|failed|old|unsure)$/.test(l.kind) ? ' bad' : '') + '" tabindex="-1" data-state="' + l.kind + '">' + C.esc(l.text).replace('Check Asana', link(a.row, 'Check Asana')) + '</span>' +
      (l.kind === 'newer' && a.on ? ' <button class="lnk do" type="button" data-heredo' + (pre ? ' disabled' : '') + '>Look again</button>' + (pre ? ' <span class="pre">Preview only</span>' : '') : '');
  }
  function parts(it) {
    var a = about(it), none = { btn: '', form: '', status: '', away: false };
    if (!a) return none;
    kinds[keyOf(it)] = { it: it, kind: a.line && a.line.kind };
    var open = !(a.line && (a.line.kind === 'waiting' || a.line.kind === 'done')), free = a.on && open, pre = C.me && C.me.preview;
    if (a.away && open) C.gone = true;
    return { status: statusHtml(it, a), away: !!a.away && open,
      btn: !free ? '' : pre ? '<button class="b sm" type="button" data-here disabled>Fix it here</button><span class="pre">Preview only</span>' : '<button class="b sm" type="button" data-here aria-expanded="false">Fix it here</button>',
      form: free && !pre ? '<div class="fxf" hidden></div>' : '' };
  }

  /* ---------- the form ---------- */
  function formHtml(it, a) {
    var o = a.offer, esc = C.esc, id = 'fx-' + it.id + '-' + it.key.replace(/\W/g, ''), g = looking(it), pick = o.pick, l = a.line;
    var asked = FX().changes(g ? g.row.value : l && (l.kind === 'failed' || l.kind === 'old') ? l.row.value : {}), seen = now(a);   // what a failed save asked for
    var opts = o.options.map(function (x, i) {
      var iid = id + '-' + i, own = x.input && asked[x.input];
      var use = own ? { label: 'Use it', value: own, say: (seen[x.input] ? 'Asana has ' + FX().show(x.input, seen[x.input]) + '. ' : '') + 'You asked for ' + FX().show(x.input, own) + '. ' } : x.use;
      var box = x.input ? '<input class="inp"' + (x.input === 'zip' ? ' type="text" inputmode="numeric" maxlength="5" autocomplete="off" value="' + esc(own ? '' : x.value || '') + '"' : ' type="date"') + ' id="' + iid + '" data-herein="' + i + '"' + (pick ? ' aria-label="' + esc(x.label) + '"' : '') + '>' +
        (use ? '<span class="fxu">' + esc(use.say || '') + '<button class="lnk" type="button" data-hereuse="' + esc(use.value) + '" data-for="' + iid + '">' + esc(use.label) + '</button></span>' : '') : '';
      if (pick) return '<div class="fxo"><label class="fxr"><input type="radio" name="' + id + '" value="' + i + '"> <span>' + esc(x.label) + '</span></label>' + box + '</div>';
      return x.input ? '<div class="fxo"><label for="' + iid + '">' + esc(x.label) + '</label>' + box + '</div>' : '';
    }).join('');
    var one = !pick && o.options[0].set, full = one || (!pick && o.options[0].value && !asked[o.options[0].input]);   // something to save as it opens
    return (o.ask ? '<p class="fxq" id="' + id + '-q">' + esc(o.ask) + '</p>' : '') + '<div class="fxg"' + (pick ? ' role="radiogroup" aria-label="' + esc(o.ask || 'Which is it?') + '"' : '') + '>' + opts + '</div>' +
      '<p class="fxn">' + esc((o.note ? o.note + ' ' : '') + FX().WHERE) + '</p>' +
      '<div class="fxb"><button class="b sm primary" type="button" data-heresave' + (full ? '' : ' disabled') + '>' + esc(one ? o.options[0].label : 'Save to Asana') + '</button><button class="b sm" type="button" data-hereoff>Cancel</button></div>' +
      (o.off && it.href ? '<p class="fxn">If it ended, <a class="link" href="../' + esc(it.href) + '">take it off the market on its page</a>.</p>' : '');
  }
  function openForm(li, it, a) {
    var f = li.querySelector('.fxf'), b = li.querySelector('[data-here]');
    if (!f || !b || b.disabled) return;
    f.innerHTML = formHtml(it, a); f._year = null;
    f.hidden = false; b.setAttribute('aria-expanded', 'true');
    li.querySelector('.msg').textContent = '';
    if (!f._fx) { f._fx = true; f.addEventListener('input', function (e) { chose(f, e.target); }); f.addEventListener('keydown', function (e) { 
      if (e.key === 'Escape' && !busy) { e.stopPropagation(); shut(f.closest('.mline')); }   // the form can be on a line drawn since
      var go = f.querySelector('[data-heresave]');
      if (e.key === 'Enter' && e.target.hasAttribute('data-herein')) { e.preventDefault(); if (go && !go.disabled) go.click(); } }); }
    (f.querySelector('input') || f.querySelector('button')).focus();
  }
  function shut(li) {
    var f = li.querySelector('.fxf'), b = li.querySelector('[data-here]');
    again = null;
    f.hidden = true; f.innerHTML = ''; li.querySelector('.msg').textContent = '';
    b.setAttribute('aria-expanded', 'false'); b.focus();
  }
  /* typing a date (or a zip) picks its choice; Save comes on once there is something to save */
  function chose(f, el) {
    var i = el && el.getAttribute('data-herein'), r = i !== null && f.querySelector('input[type="radio"][value="' + i + '"]');
    if (r && el.value) r.checked = true;
    var o = f.querySelector('input[type="radio"]') ? f.querySelector('input[type="radio"]:checked') : { value: '0' };
    var box = o && f.querySelector('[data-herein="' + o.value + '"]');
    var go = f.querySelector('[data-heresave]');
    go.disabled = !o || !!(box && !box.value);
    if (f._year) { f._year = null; go.textContent = 'Save to Asana'; }
    f.closest('.mline').querySelector('.msg').textContent = '';
  }
  function setOf(f, a) {
    var r = f.querySelector('input[type="radio"]'), o = a.offer.options[r ? +f.querySelector('input[type="radio"]:checked').value : 0], set = {};
    if (!o.set) set[o.input] = f.querySelector('[data-herein="' + a.offer.options.indexOf(o) + '"]').value || null;
    return FX().ask(o.set || set, now(a), o.hold);
  }
  /* what the person sees now: Asana's dates as last read, with a change of ours laid over them until it is read back */
  function now(a) { return Object.assign({}, a.held, FX().overlay(a.all, a.held, Date.now())); }

  /* `p`: ask_fix's p_set. `b`: the button that was pressed: a refusal puts the focus back on it */
  function send(li, it, a, p, b) {
    var msg = li.querySelector('.msg');
    if (busy || (C.me && C.me.preview)) return;
    var no = Object.keys(p).length ? FX().refuse(FX().changes(p), a.row, C.today, now(a)) : 'That is what Asana already says.';
    if (!no && p.estListingOn && p.estListingOn.to && p.estListingOn.to < C.today) no = 'That day has already passed. Pick the day you expect to list.';   // it would only bring this line back
    if (no) { msg.textContent = no; b.focus(); return; }
    // a year that may be a slip is asked about once: the same button then says yes. A double press is one press
    var set = FX().changes(p), odd = Object.keys(set).filter(function (k) { return set[k] !== null && FX().yearOdd(k, set[k], C.today); }), f = li.querySelector('.fxf');
    if (odd.length && f && (!f._year || Date.now() - f._year < 600)) {
      f._year = f._year || Date.now(); msg.textContent = FX().yearAsk(odd.map(function (k) { return [FX().label(k, a.row.kind), set[k]]; })); b.textContent = 'Yes, save it'; b.focus(); return;
    }
    var off = function (on) { [].slice.call(li.querySelectorAll('button')).forEach(function (b) { b.disabled = on; }); };
    busy = true; msg.textContent = ''; off(true);
    global.GVC_PROPS.call('/rest/v1/rpc/ask_fix', { method: 'POST', body: JSON.stringify({ p_id: a.row.id, p_set: p }) }).then(function (r) {
      var w = Array.isArray(r) ? r[0] : r;
      busy = false; again = null; since = Date.now();
      if (w && w.id) (C.rows = C.rows || []).unshift(w);   // the page's own list: it hands the same one back when it draws again
      draw(it, true);
      watch();
    }, function (e) { busy = false; off(false); msg.textContent = FX().said(e); if (f && f._year) { f._year = null; b.textContent = 'Save to Asana'; } if (b.isConnected) b.focus(); });
  }
  function draw(it, focus) {
    var li = C.redraw(it), s = li && focus && li.querySelector('.fxs');
    if (s) s.focus();
    return li;
  }

  function click(b, li, it) {
    var a = null;
    if (!['data-here', 'data-hereoff', 'data-hereuse', 'data-heresave', 'data-heredo'].some(function (n) { return b.hasAttribute(n); })) return false;
    if (busy || (C.me && C.me.preview) || !(a = about(it))) return true;
    if (b.hasAttribute('data-here')) { if (li.querySelector('.fxf').hidden) openForm(li, it, a); else shut(li); }
    else if (b.hasAttribute('data-hereoff')) shut(li);
    else if (b.hasAttribute('data-hereuse')) { var i = global.document.getElementById(b.getAttribute('data-for')); i.value = b.getAttribute('data-hereuse'); i.focus(); chose(li.querySelector('.fxf'), i); }
    else if (b.hasAttribute('data-heresave')) send(li, it, a, setOf(li.querySelector('.fxf'), a), b);
    else if (a.line && a.line.kind === 'newer') {
      again = { line: keyOf(it), id: it.id, row: a.line.row, ready: FX().caughtUp(a.line.row, a.held), late: false };
      since = Date.now();
      li = draw(it, true);
      if (again.ready) openForm(li, it, about(it)); else watch();
    }
    return true;
  }

  /* ---------- while something is on its way: every 5 seconds for 2 minutes, then every 30, 10 minutes at most ---------- */
  function openForms() { return !!global.document.querySelector('.mline .fxf:not([hidden]), #groups .dz:not([hidden])'); }
  function pending() { return Object.keys(kinds).filter(function (k) { return kinds[k].kind === 'waiting' || kinds[k].kind === 'done'; }); }
  function watch() {
    clearTimeout(timer); timer = null;
    if (!pending().length && !(again && !again.ready && !again.late)) return;
    if (!since) since = Date.now();
    timer = setTimeout(tick, global.__datesPollMs || (Date.now() - since < FAST_MS ? 5000 : 30000));
  }
  function tick() {
    var was = C;
    if (Date.now() - since > FX().WAIT_MS) {
      if (again) { again.late = true; var x = kinds[again.line]; if (x) draw(x.it); }
      pending().forEach(function (k) { draw(kinds[k].it); });
      return;
    }
    read().then(function (rows) {
      if (C !== was || busy) return watch();
      if (rows) { C.rows = C.rows || []; C.rows.splice.apply(C.rows, [0, C.rows.length].concat(rows)); }
      var ids = {};
      pending().forEach(function (k) {
        var p = kinds[k], a = about(p.it), is = a && a.line && a.line.kind;
        if (is !== p.kind) draw(p.it);
        if (is === 'done') ids[p.it.id] = 1;
      });
      if (again && !again.ready) ids[again.id] = 1;
      ids = Object.keys(ids);
      if (!ids.length || openForms()) return watch();
      // Asana has it (or has something newer): has the workspace read it back? Then the page loads again and the line is judged afresh
      return global.GVC_PROPS.call('/rest/v1/properties?id=in.(' + ids.map(encodeURIComponent).join(',') + ')&select=id,asana').then(function (list) {
        if (C !== was || openForms()) return watch();
        var back = (list || []).some(function (r) {
          var now = FX().stored(r);
          if (again && again.id === r.id && !again.ready && FX().caughtUp(again.row, now)) return (again.ready = true);
          return pending().some(function (k) { var p = kinds[k]; return p.it.id === r.id && p.kind === 'done' && !FX().lineOf(about(p.it).rows, now, null, Date.now()); });
        });
        if (back) return C.reload();
        watch();
      });
    }).catch(watch);
  }
  // select=*, never the newest column by name: a read must not fail while the database is a step behind
  function read() {
    return global.GVC_PROPS.call('/rest/v1/asana_writes?field=in.(fix,zip,listingUrl)&select=*&asked_at=gte.' + encodeURIComponent(new Date(Date.now() - 864e5).toISOString()) + '&order=asked_at.desc&limit=200')
      .catch(function () { return null; });
  }

  global.GVC_ERRORS_FIX = {
    read: read,
    readSwitch: function () { return global.GVC_PROPS.call('/rest/v1/sync_state?kind=eq.fix-write&select=kind,checked_at,ok,detail').then(function (r) { return (r || [])[0] || null; }, function () { return null; }); },
    set: function (ctx) { C = ctx; C.at = ctx.at || Date.now(); kinds = {}; },   // the switch is judged as it stood when the page read it: `at`, for a page that sets this again on each draw
    /* why no line has Fix it here, when it is only that the desktop app has gone quiet; '' otherwise */
    awayNote: function () { return C && C.gone ? 'Matt\'s computer hasn\'t checked in, so dates, zips and Elliman links can\'t be fixed from here right now. Reload this page in a few minutes, or use Fix in Asana.' : ''; },
    parts: parts, click: click, busy: function () { return busy; },
    brief: function (it) {
      var row = it.id && C && C.rowOf(it.id), m = row && ((row.match || {}).list || []).filter(function (x) { return (x.key || x.code) === it.key; })[0];
      var few = m ? FX().brief(m, C.today) : null, house = /^House \d+: /.exec(it.text || '');   // two homes on one development: the line keeps which one it is
      return few && house ? house[0] + few : few;
    },
    after: function () {
      var g = again, p = g && g.ready && kinds[g.line];
      if (g && g.ready && !p) again = null;   // Asana's own newer date settled it: the line is gone
      if (p) { var li = C.redraw(p.it), a = about(p.it); if (li && a && a.on) openForm(li, p.it, a); }
      watch();
    }
  };
})(window);
