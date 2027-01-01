/* ============================================================
   JOB PAGE: a home that is for sale and for rent at the same time: its rent beside the price, and what is on the rental.

     GVC_JP.alsoRent.html(ctx)        → the words after the price, "or $4,500 a month", in their host ('' where the listing could not be one)
     GVC_JP.alsoRent.warn(ctx)        → "The offer is on the rental" (or the contract), for the page's line of what matters now; '' when neither is
     GVC_JP.alsoRent.open(ctx)        → is this sale for rent as well just now (stage-ask.js asks before a deal is moved on)
     GVC_JP.alsoRent.wire(host, ctx)  → reads once each time the listing is loaded, then draws the words and asks the page to draw its line again (ctx.paintNow)
       ctx = { row, W, esc, paintNow }

   One small read, Elliman's rental tied to this listing, and only on a sale of ours that is still open. GVC_WS.alsoRent holds the rule.
   Nothing found: nothing at all. A read that failed keeps what was there. No button, and it writes nothing. It says only what
   Elliman says of the rental, and what Asana says of the home. The words link to the rental on Elliman's site.
   ============================================================ */
(function (global) {
  'use strict';
  var JP = global.GVC_JP = global.GVC_JP || {};
  var S = { id: null, row: null, rows: null };

  function found(ctx) { return S.id === ctx.row.id ? ctx.W.alsoRent(ctx.row, S.rows) : null; }
  function words(ctx) {
    var a = found(ctx), esc = ctx.esc;
    if (!a) return '';
    var rent = (a.rent ? ctx.W.money(a.rent) + ' a month' : 'for rent') + (a.active ? '' : ', ' + a.status.charAt(0).toLowerCase() + a.status.slice(1));
    return 'or ' + (a.href ? '<a href="' + esc(a.href) + '" target="_blank" rel="noopener" title="The rental on Elliman">' + esc(rent) + '</a>' : esc(rent));
  }
  function html(ctx) { return ctx.W.mayAlsoRent(ctx.row) ? '<span id="alsoRentHost">' + words(ctx) + '</span>' : ''; }
  function warn(ctx) { var a = found(ctx); return a && a.onRental ? 'The ' + a.onRental + ' is on the rental' : ''; }

  function wire(host, ctx) {
    var row = ctx.row;
    if (S.row === row) return;   // a redraw paints what is already known (html above); a reload brings a new row, and asks again
    S = { id: row.id, row: row, rows: S.id === row.id ? S.rows : null };
    global.GVC_PROPS.call(ctx.W.alsoRentPath(row.id)).then(function (rows) {
      if (S.row !== row) return;
      S.rows = rows || [];
      var now = global.document.getElementById('alsoRentHost');
      if (now) now.innerHTML = words(ctx);
      if (ctx.paintNow) ctx.paintNow();
    }, function () { /* a failed read: what was there stays */ });
  }

  JP.alsoRent = { open: function (ctx) { return !!ctx.W && !!found(ctx); }, html: html, warn: warn, wire: wire };
})(window);
