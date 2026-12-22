/* ============================================================
   JOB PAGE: the "Also for rent" line under a listing's name, for a home that is for sale and for rent at the same time.

     GVC_JP.alsoRent.html(ctx)        → the host's HTML ('' where the listing could not be one)
     GVC_JP.alsoRent.wire(host, ctx)  → reads once per listing, then draws the line
       ctx = { row, W, esc }

   One small read, Elliman's rental tied to this listing, and only on a sale of ours that is still open. GVC_WS.alsoRent holds the rule.
   Nothing found, or a read that failed: nothing at all. It draws one line, no button, and writes nothing.
   ============================================================ */
(function (global) {
  'use strict';
  var JP = global.GVC_JP = global.GVC_JP || {};
  var S = { id: null, rows: null, asked: false };

  function line(ctx) {
    var a = S.id === ctx.row.id ? ctx.W.alsoRent(ctx.row, S.rows) : null, esc = ctx.esc;
    if (!a) return '';
    var says = [a.rent ? ctx.W.money(a.rent) + ' a month' : '', a.status ? a.status + ' on Elliman' : 'on Elliman'].filter(Boolean).join(', ');
    return '<div class="sa-line sa-quiet" id="alsoRent">Also for rent: ' + (a.href ? '<a href="' + esc(a.href) + '" target="_blank" rel="noopener">' + esc(says) + '</a>' : esc(says)) +
      (a.offerOnRental ? '. ' + (ctx.row.stage === 'In contract' ? 'The deal is on the rental, by Asana.' : 'The accepted offer is on the rental, by Asana.') : '') + '</div>';
  }

  function html(ctx) { return ctx.W.mayAlsoRent(ctx.row) ? '<div id="alsoRentHost">' + line(ctx) + '</div>' : ''; }

  function wire(host, ctx) {
    var id = ctx.row.id;
    if (S.id !== id) S = { id: id, rows: null, asked: false };
    if (S.asked) return;   // read once per listing: a redraw paints what is already known (html above)
    S.asked = true;
    global.GVC_PROPS.call(ctx.W.alsoRentPath(id)).then(function (rows) {
      if (S.id !== id) return;
      S.rows = rows || [];
      var now = global.document.getElementById('alsoRentHost');
      if (now) now.innerHTML = line(ctx);
    }, function () { /* a failed read: no line */ });
  }

  JP.alsoRent = { html: html, wire: wire };
})(window);
