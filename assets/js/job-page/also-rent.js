/* ============================================================
   JOB PAGE: the "Also for rent" line under a listing's name, for a home that is for sale and for rent at the same time.

     GVC_JP.alsoRent.html(ctx)        → the host's HTML ('' where the listing could not be one)
     GVC_JP.alsoRent.wire(host, ctx)  → reads once each time the listing is loaded, then draws the line
       ctx = { row, W, esc }

   One small read, Elliman's rental tied to this listing, and only on a sale of ours that is still open. GVC_WS.alsoRent holds the rule.
   Nothing found: nothing at all. A read that failed keeps what was there. It draws one line, no button, and writes nothing. It says only what
   Elliman says of the rental, and what Asana says of the home.
   ============================================================ */
(function (global) {
  'use strict';
  var JP = global.GVC_JP = global.GVC_JP || {};
  var S = { id: null, row: null, rows: null };

  function line(ctx) {
    var a = S.id === ctx.row.id ? ctx.W.alsoRent(ctx.row, S.rows) : null, esc = ctx.esc;
    if (!a) return '';
    var says = [a.rent ? ctx.W.money(a.rent) + ' a month' : '', a.status + ' on Elliman'].filter(Boolean).join(', ');
    return '<div class="sa-line sa-quiet" id="alsoRent">' + (a.active ? 'Also for rent: ' : 'Also listed as a rental: ') +
      (a.href ? '<a href="' + esc(a.href) + '" target="_blank" rel="noopener">' + esc(says) + '</a>' : esc(says)) +
      (a.onRental ? '. The ' + (a.onRental === 'offer' ? 'accepted offer' : 'contract') + ' is on the rental: Asana has this home as For Rent.' : '') + '</div>';
  }

  function html(ctx) { return ctx.W.mayAlsoRent(ctx.row) ? '<div id="alsoRentHost">' + line(ctx) + '</div>' : ''; }

  function wire(host, ctx) {
    var row = ctx.row;
    if (S.row === row) return;   // a redraw paints what is already known (html above); a reload brings a new row, and asks again
    S = { id: row.id, row: row, rows: S.id === row.id ? S.rows : null };
    global.GVC_PROPS.call(ctx.W.alsoRentPath(row.id)).then(function (rows) {
      if (S.row !== row) return;
      S.rows = rows || [];
      var now = global.document.getElementById('alsoRentHost');
      if (now) now.innerHTML = line(ctx);
    }, function () { /* a failed read: what was there stays */ });
  }

  JP.alsoRent = { html: html, wire: wire };
})(window);
