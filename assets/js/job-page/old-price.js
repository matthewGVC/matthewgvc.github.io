/* ============================================================
   JOB PAGE: the line at the top of Marketing after a price change, and the pieces it is about (assets/js/old-price.js decides which).

     GVC_JP.oldPrice.html(ctx, x)     the line, or '' ; x: what kit.js knows of the pieces it is drawing { pieces, live, lost, withDev, judge, docOf };
                                     lost: the linked folder can't be found in Drive
     GVC_JP.oldPrice.wire(body, ctx)  its buttons (after each paint of the rows)
     GVC_JP.oldPrice.failed(body, ctx)  Drive couldn't be read: the line says so

   For whoever can put it right: the owner, admin, ops and marketing. An agent's page has no line. Nothing is written: a button goes to the
   piece's own row, where Update is, or opens Ask for a piece with the words filled in where the page has it; with neither, the line says to ask Matt.
   ============================================================ */
(function (global) {
  'use strict';
  var JP = global.GVC_JP = global.GVC_JP || {}, last = null, FOLD = 'kit-oldprice';
  var ROW = { 'postcard-listed': 'postcard' };

  function day(ctx, v) { return ctx.W.fmtDay(new Date(v).toISOString()); }   // New York's day, as the history's
  function makes(ctx, tool) { return ctx.mayMake ? ctx.mayMake(tool) : ctx.canAsk; }
  function asks(ctx) { return !!(JP.asks && JP.asks.may(ctx)); }   // Ask for a piece, where the page has it
  /* check: made by hand, so its row has no Update. Whoever makes the pieces is taken there to look; the others ask */
  function go(ctx, p, check) {
    if (check && ctx.canAsk) return '<button class="b sm ghost" type="button" data-oldprice-row="' + ctx.esc(p.tool) + '" aria-label="Look at the ' + ctx.esc(p.label) + '">Look at it</button>';
    if (!check && makes(ctx, p.tool)) return '<button class="b sm ghost" type="button" data-oldprice-row="' + ctx.esc(p.tool) + '" aria-label="Update the ' + ctx.esc(p.label) + '">Update</button>';
    return asks(ctx) ? '<button class="b sm ghost" type="button" data-oldprice-ask="' + ctx.esc(p.tool) + '" aria-label="Request a new ' + ctx.esc(p.label) + '">Request a new one</button>' : '';
  }
  /* the home's other listing, open and with the same folder: a sale's rental, or the other way round */
  function shares(ctx) {
    var at = function (r) { return String(r.drive_folder || '').replace(/\\/g, '/').replace(/^[\s/]+|[\s/]+$/g, '').toLowerCase(); }, mine = at(ctx.row);
    return !!mine && (ctx.deals || []).some(function (d) { return d.id !== ctx.row.id && d.side !== 'buy' && (d.kind === 'rental') !== (ctx.row.kind === 'rental') && at(d) === mine && ['Sold', 'Rented', 'Archived'].indexOf(d.stage) === -1; });
  }
  function html(ctx, x, failed) {
    last = null;
    if (!global.GVC_OLD_PRICE || ctx.kind !== 'listing' || ctx.slim || ctx.shared) return '';
    var m = JP.drive.mode(ctx), r = null;
    try {
      r = global.GVC_OLD_PRICE.list(Object.assign({ row: ctx.row, changes: ctx.changes, posts: ctx.posts, shares: shares(ctx), docsUnread: ctx.docsUnread,
        failed: !!failed, noFolder: m === 'none' || !!x.lost, pending: !x.live && !x.lost && !failed && (m === 'checking' || m === 'live') }, x));
    } catch (e) { return ''; }   // a record it can't read never takes the card down
    last = x;
    if (!r) return '<div id="oldPrice" hidden></div>';
    var esc = ctx.esc, n = r.old.length + r.check.length, when = r.at ? day(ctx, r.at) : '';
    var head = when && n ? ['Price changed ' + when, n + ' to check'] : when && r.unread ? ['Price changed ' + when, 'We couldn\'t check the ' + (ctx.docsUnread ? 'pieces' : 'folder')]
      : n ? [n === 1 ? '1 piece has another price' : n + ' pieces have another price', ''] : ['Elliman and Asana have different prices', ''];
    var item = function (words, act) { return '<li><span>' + esc(words) + '</span>' + (act || '') + '</li>'; };
    var group = function (title, items) { return items.length ? '<h3>' + title + '</h3><ul>' + items.join('') + '</ul>' : ''; };
    var said = [];
    if (r.unread && n) said.push('We couldn\'t check the ' + (ctx.docsUnread ? 'pieces\' records' : 'folder') + ', so there may be more.');
    if (r.lastNight && !r.unread) { var read = Date.parse((ctx.row.scan || {}).scannedAt); said.push(read && Date.now() - read > 36 * 3600 * 1000 ? 'As of ' + day(ctx, new Date(read).toISOString()) + ', when the folder was last read.' : 'As of last night.'); }
    if (r.posts) said.push((r.posts === 1 ? '1 social post' : r.posts + ' social posts') + ' went out before ' + when + '.');
    if (r.differ) said.push('Elliman and Asana have different prices.' + (r.website ? ' The team\'s website uses Elliman\'s price, read each morning.' : ''));
    if (!asks(ctx) && !ctx.canAsk && n) said.push('If one is old, ask Matt for a new one.');   // who can put it right, for somebody with no button
    said.push('Emails, prints, open house flyers, StreetEasy and other sites aren\'t checked here.');
    var facts = r.differ && ctx.canFacts ? '<button class="b sm ghost" type="button" data-oldprice-facts>See the facts</button>' : '';
    return '<div id="oldPrice" class="op"><button class="op-h" type="button"' + JP.fold.attrs(FOLD) + '><i class="ph ph-tag" aria-hidden="true"></i><b>' + esc(head[0]) + '</b>' + (head[1] ? '<span class="op-n">' + esc(head[1]) + '</span>' : '') +
      '<i class="ph ph-caret-right ln-go" aria-hidden="true"></i></button>' + JP.fold.panel(FOLD,
      group('Still the old price', r.old.map(function (p) { return item(p.label + (p.at ? ', made ' + day(ctx, p.at) : ''), go(ctx, p)); })) +
      group('Check these', r.check.map(function (p) { return item(p.at ? p.label + ', saved ' + day(ctx, p.at) + '. We can\'t read its price.' : p.label + '. We can\'t tell if it has the new price.', go(ctx, p, true)); })) +
      '<p class="soft">' + said.map(esc).join(' ') + '</p>' + facts, false, ' class="op-in"') + '</div>';
  }
  function wire(body, ctx) {
    var box = body && body.querySelector('#oldPrice');
    if (!box) return;
    box.querySelectorAll('[data-oldprice-ask]').forEach(function (b) { b.addEventListener('click', function () { JP.asks.open(ctx, b.dataset.oldpriceAsk, 'New price.'); }); });
    var still = global.matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth', facts = box.querySelector('[data-oldprice-facts]');
    if (facts) facts.addEventListener('click', function () {
      var h = global.document.querySelector('#factsCard h2'); if (!h) return;
      h.scrollIntoView({ block: 'start', behavior: still }); h.focus({ preventScroll: true });
    });
    box.querySelectorAll('[data-oldprice-row]').forEach(function (b) {
      b.addEventListener('click', function () {
        var key = ROW[b.dataset.oldpriceRow] || b.dataset.oldpriceRow, row = body.querySelector('[data-kit="' + key + '"]'), to = row && row.querySelector('[data-fold]');
        if (!to) return;
        JP.fold.set(to.dataset.fold, true);
        row.scrollIntoView({ block: 'center', behavior: still });
        (row.querySelector('[data-build="' + b.dataset.oldpriceRow + '"]') || to).focus({ preventScroll: true });
      });
    });
  }
  function failed(body, ctx) {
    var box = body.querySelector('#oldPrice');
    if (!box || !last) return;
    var note = JP.held.of(global.document.activeElement);
    box.outerHTML = html(ctx, last, true);
    wire(body, ctx);
    JP.held.back(note);
  }
  JP.oldPrice = { html: html, wire: wire, failed: failed };
})(window);
