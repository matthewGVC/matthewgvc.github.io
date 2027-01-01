/* ============================================================
   JOB PAGE: a showsheet made by an ops manager (0081; Matt, 2026-12-31). The owner's Make asks at once; anyone else first sees
   what the press will move, in the showsheet's own row.

     GVC_JP.makeSheet.html(ctx)            the confirm, inside the showsheet's row (kit.js buildBits); '' while it is shut
     GVC_JP.makeSheet.toggle(ctx, go)      opens or shuts it; go: open it and bring it into view (the header's button)
     GVC_JP.makeSheet.isOpen(ctx)
     GVC_JP.makeSheet.never(ctx)           why this listing can't have one made at all, or ''
     GVC_JP.makeSheet.sort(files, outputs, home)  → { moves: [file], maybe: [file], stays: n }   the app's own rule (helper/pdf/archive.js plan)

   The folder is read when it opens, never from what the page read before. The files it says will move go with the ask
   (piece_requests.seen), and the desktop app moves no other. A private or paperwork name is only ever counted.
   Nothing here asks the app on this computer. What is open is kept outside what is drawn, so a redraw loses none of it.
   ============================================================ */
(function (global) {
  'use strict';
  var JP = global.GVC_JP = global.GVC_JP || {}, MOST = 200, kept = {}, now = null;
  var SAY = { 'too many': 'That\'s 30 today, the most one person can make. Try again tomorrow.', 'files being filed': 'Files are being sorted into this listing\'s folder. Try again when that\'s done.', 'bad value': 'The list of files couldn\'t be used. Look again, then press Make it.' };

  function st(ctx) { var k = ctx.row.id; return kept[k] || (kept[k] = { open: false, n: 0, reading: false, seen: null, doc: null, shared: '', front: true, bad: '', busy: false, msg: '' }); }
  function isOpen(ctx) { return st(ctx).open; }
  function never(ctx) { return /^South Street/i.test(ctx.row.drive_folder || '') ? 'Its folder is in South Street Development Docs, which the workspace never changes, so it can\'t be made from here.' : ''; }

  function last(p) { return String(p || '').split(/[\\/]+/).filter(Boolean).pop() || ''; }
  function sort(files, outputs, home) {
    var M = global.GVC_FILE_MARKS, R = global.GVC_DRIVE_RULES, added = {}, own = {}, out = { moves: [], maybe: [], stays: 0 };
    (outputs || []).forEach(function (o) {
      if (o && o.via === 'added') (o.files || []).forEach(function (f) { if (f && f.id) added[f.id] = true; });
      if (o && o.via === 'helper' && o.path) own[last(o.path).toLowerCase()] = true;
    });
    (files || []).forEach(function (f) {
      var hidden = M.held(f.name, home, 'showsheet') === 'private';
      if (added[f.id]) { if (hidden) out.stays++; else out.moves.push(f); return; }
      if (!hidden && !R.hasPaperworkWord(f.name)) out.moves.push(f);
      else if (own[f.name.toLowerCase()] && /^showsheet - .*\.pdf$/i.test(f.name)) out.maybe.push(f);   // the app knows it by its size and date, which Google's aren't the same as
      else out.stays++;
    });
    return out;
  }
  function sorted(ctx) {
    var c = ctx.row.core || {}, S = st(ctx), d = S.doc || {};
    return sort((S.seen && S.seen.files) || [], [d.output].concat(d.outputs || []), { address: c.address, unit: c.unit, label: [c.address, c.unit].filter(Boolean).join(' ') || ctx.row.label || '' });
  }

  /* ---------- what it says ---------- */
  function link(ctx, url) { var P = global.GVC_PROPS; return url ? '<a class="b" href="' + ctx.esc(P && P.asMe ? P.asMe(url) : url) + '" target="_blank" rel="noopener">' + ctx.I('arrow') + 'Open the folder in Drive</a>' : ''; }
  function names(ctx, xs) { return '<ul class="af-names" data-raw>' + xs.map(function (f) { return '<li>' + ctx.esc(f.name) + '</li>'; }).join('') + '</ul>'; }
  function inner(ctx) {
    var S = st(ctx), esc = ctx.esc, mode = JP.drive.mode(ctx), f = S.seen;
    var p = function (t, bad) { return '<p class="fmk-state' + (bad ? ' bad" role="alert' : '') + '">' + esc(t) + '</p>'; };
    var cancel = '<button class="b" type="button" data-ms="shut"' + (S.busy ? ' disabled' : '') + '>Cancel</button>', again = '<button class="b" type="button" data-ms="look">Look again</button>';
    var stop = function (html, btns) { return html + '<div class="fbtn">' + (btns || '') + cancel + '</div>'; };
    if (mode === 'checking') return stop('<p class="soft">Checking Drive…</p>');
    if (mode === 'none') return stop(p('The link to this listing\'s Drive folder is broken, so it can\'t be made until that\'s put right.', true));
    if (mode !== 'live' || /needs one click/.test(S.bad)) return stop(p('Connect Drive first, to see which files would move.'), '<button class="b primary" type="button" data-connect-drive>Connect Drive</button>');
    if (S.bad) return stop(p(S.bad, true), again);
    if (!f) return stop('<p class="soft">Reading the folder…</p>');
    if (S.shared) return stop(p(S.shared + ' uses this same folder, so the showsheet can\'t be made from here.', true));
    if (!S.front) return stop(p('It needs a photo first.'), '<button class="b" type="button" data-ms="photos">See the photos</button>' + again);
    if (f.state === 'several') return stop(p(f.names.length > 1 ? 'There are ' + f.names.length + ' showsheet folders: ' + f.names.join('; ') + '. Keep one and give the other a different name, then look again.' : 'There are two folders here with almost the same name: ' + f.names[0] + '. Give one a different name, then look again.', true), link(ctx, f.jobUrl) + again);
    var x = sorted(ctx), n = x.moves.length + x.maybe.length;
    if (n > MOST) return stop(p('There are too many older files here to move at once. Move some to Archive in Drive first.', true), link(ctx, f.url) + again);
    return (x.moves.length ? '<div class="fmk-state"><b>' + (x.moves.length === 1 ? 'This moves' : 'These ' + x.moves.length + ' move') + ' to Archive</b>' + names(ctx, x.moves) + '</div>' : '') +
      (x.maybe.length ? '<div class="fmk-state"><b>' + (x.moves.length ? 'This moves too' : 'This moves to Archive') + ', unless it was changed by hand since it was made</b>' + names(ctx, x.maybe) + '</div>' : '') +
      (n ? '' : p('Nothing moves.')) +
      (x.stays ? '<p class="fmk-note">' + x.stays + (x.stays === 1 ? ' file stays' : ' files stay') + ' where ' + (x.stays === 1 ? 'it is' : 'they are') + ', as a word in the name reads as private or paperwork.</p>' : '') +
      (S.msg ? '<p class="fmsg" role="alert">' + esc(S.msg) + '</p>' : '') +
      '<div class="fbtn"><button class="b primary" type="button" data-ms="make"' + (S.busy || S.reading || preview(ctx) ? ' disabled' : '') + '>Make it</button>' + cancel + (preview(ctx) ? ' <span class="sa-pre">Preview only</span>' : '') + '</div>';
  }
  function preview(ctx) { return !!(ctx.me && ctx.me.preview); }
  function html(ctx) {
    if (!isOpen(ctx)) return '';
    now = ctx;
    return '<div class="fmk fmk-form" id="makeSheet">' + inner(ctx) + '</div>';
  }
  function paint(focus) {
    var box = document.getElementById('makeSheet');
    if (!box || !now) return;
    var a = document.activeElement, was = a && box.contains(a) ? a.getAttribute('data-ms') : null, held = a && box.contains(a);
    box.innerHTML = inner(now);
    if (!held && !focus) return;
    var to = (was && box.querySelector('[data-ms="' + was + '"]:not(:disabled)')) || box.querySelector('button:not(:disabled), a');
    if (to) to.focus({ preventScroll: true });
  }

  /* ---------- reading the folder ---------- */
  function look(ctx) {
    var S = st(ctx), n = ++S.n, r = ctx.row, ours = function () { return S.n === n; };
    if (JP.drive.mode(ctx) !== 'live') { paint(); return; }
    S.reading = true; S.seen = null; S.bad = ''; S.msg = ''; paint();
    if (global.GVC_DRIVE_WEB && global.GVC_DRIVE_WEB.fresh) global.GVC_DRIVE_WEB.fresh();   // what this page read before is not what is there now
    var junk = function (name) { return global.GVC_DRIVE_RULES.isJunk(name) ? 'junk' : null; };   // every other name comes back, to be sorted by its Drive id as well
    Promise.all([
      JP.drive.timed(global.GVC_DRIVE.pieceFolder(r.drive_folder, { folder: global.GVC_FILE_MARKS.PIECES.showsheet.folder, held: junk }, { timeoutMs: JP.drive.ms() })),
      JP.addFiles.sharedWith(ctx), JP.drive.again(ctx),
      global.GVC_PROPS.call('/rest/v1/documents?property_id=eq.' + encodeURIComponent(r.id) + '&tool=eq.showsheet&select=output,outputs')   // the page's own copy has the newest file alone
    ]).then(function (x) {
      if (!ours()) return;
      S.reading = false; S.seen = x[0]; S.shared = x[1]; S.doc = (x[3] || [])[0] || null; S.front = JP.kit.hasFront(ctx, x[2].health.pieces); paint();
    }, function (e) { if (!ours()) return; S.reading = false; S.bad = e.timeout ? JP.drive.FAIL : (e.message || 'Couldn\'t read the folder.'); paint(); });
  }

  function toggle(ctx, go) {
    var S = st(ctx);
    if (S.busy) return;   // on its way: what comes back is said here
    if (S.open && !go) return shut(ctx);
    S.open = true; now = ctx; JP.fold.set('kit-showsheet', true); JP.redraw();
    if (!S.reading && !S.seen) look(now);   // the redraw may have begun it (wire)
    paint(true); show(go);
  }
  /* the card unfolded, the confirm on the screen and the keyboard in it. After the page has drawn: a card is folded, and the kit drawn again, a moment later */
  function show(go) {
    setTimeout(function () {
      var card = document.getElementById('kitCard'), fold = card && card.classList.contains('cz-shut') && card.querySelector(':scope > .cz-head .cz-btn');
      if (fold) fold.click();
      var box = document.getElementById('makeSheet'), a = document.activeElement;
      if (!box) return;
      if (go) box.scrollIntoView({ block: 'center', behavior: global.matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' });
      if (!a || a === document.body) paint(true);
    }, 0);
  }
  function shut(ctx) {
    var S = st(ctx); S.open = false; S.n++; S.seen = null; S.bad = ''; S.msg = ''; S.reading = false;
    JP.redraw();
    var b = document.querySelector('[data-build="showsheet"]'); if (b) b.focus({ preventScroll: true });
  }

  function make(ctx) {
    var S = st(ctx), x = sorted(ctx), bare = function (f) { return { id: f.id, name: f.name }; };
    if (S.busy || S.reading || !S.seen || preview(ctx)) return;
    S.busy = true; S.msg = ''; paint();
    global.GVC_PROPS.call('/rest/v1/piece_requests', { method: 'POST', body: JSON.stringify({ tool: 'showsheet', property_id: ctx.row.id, seen: x.moves.concat(x.maybe).map(bare) }), prefer: 'return=minimal' }).then(null, function (e) {
      if (e && e.status === 409) return;   // already waiting: that one is followed
      throw e;
    }).then(function () { S.busy = false; S.open = false; S.seen = null; return JP.madeAsk(); }, function (e) {
      S.busy = false; S.msg = SAY[e && e.message] || (e && (e.status === 401 || e.status === 403) ? 'The showsheet can\'t be made from here. Another listing may use this same folder, or this one has just changed. Open the page again to see.' : (e && e.message) || 'It didn\'t go through. Try again.'); paint();
    });
  }

  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-ms]');
    if (!b || b.disabled || !now) return;
    var act = b.getAttribute('data-ms');
    if (act === 'look') look(now);
    else if (act === 'shut') shut(now);
    else if (act === 'make') make(now);
    else if (act === 'photos') { JP.fold.set('kit-photos', true); var row = document.querySelector('[data-kit="photos"] button'); if (row) { row.scrollIntoView({ block: 'center' }); row.focus({ preventScroll: true }); } }
  });
  /* Drive has just been connected, or answered: read what couldn't be read before */
  function wire(ctx) { var S = st(ctx); if (S.open) { now = ctx; if (!S.seen && !S.reading && !S.busy && (!S.bad || /needs one click/.test(S.bad)) && JP.drive.mode(ctx) === 'live') look(ctx); } }

  JP.makeSheet = { html: html, toggle: toggle, isOpen: isOpen, never: never, sort: sort, wire: wire };
})(window);
