/* ============================================================
   JOB PAGE: the "Deal sheet" line (stage R5 second half), at the foot of a listing's Stages and dates card.

     GVC_JP.dealSheet.html(ctx)        → the host's HTML ('' where there is no line to look for)
     GVC_JP.dealSheet.wire(host, ctx)  → reads once per listing, then draws the line or lines
       ctx = { kind, row, dev, me, W, esc }

   For a person who can readDeals (GVC_SEES: the owner, an admin, an ops manager) and nobody else, on a listing that
   has a place: one read of deal_records at that place (id, source and the two dates only; at most 10; an ops
   manager's read carries their own markets). Each record found is one quiet line, "Deal sheet: closed 14 Mar 2024",
   linking to the deal sheet on screen (workspace/deals/). No names, no price. No rows, or a read that failed: nothing
   at all. The host is not drawn and the read is not made for anyone else; it asks ctx.me, so the owner's View as is
   honoured. Hidden in print (workspace/job/index.html). The words are assets/js/deal-sheet.js.
   ============================================================ */
(function (global) {
  'use strict';
  var JP = global.GVC_JP = global.GVC_JP || {};
  var COLS = 'id,source,closing_date,contract_date';
  var MARKET = /^[A-Z]{2,4}$/;
  var S = { id: null, rows: [], asked: false };

  function sees(ctx) { return global.GVC_SEES && ctx.me && !ctx.me.checkFailed && ctx.me.role ? global.GVC_SEES.of(ctx.me) : null; }
  function shown(ctx) {
    var who = sees(ctx);
    return ctx.kind === 'listing' && !ctx.dev && !!(ctx.row && ctx.row.place_id) && !!global.GVC_DEAL_SHEET && !!who && who.can('readDeals') && who.pageAllowed('deals');
  }
  /* '' for a person who sees every state, null for one who sees none (no read at all) */
  function marketPart(who) {
    if (who.markets === null) return '';
    var list = (who.markets || []).filter(function (m) { return MARKET.test(m); });
    return list.length ? '&market=in.(' + list.join(',') + ')' : null;
  }

  function lines(ctx) {
    var DS = global.GVC_DEAL_SHEET, esc = ctx.esc, W = ctx.W;
    if (S.id !== ctx.row.id || !S.rows.length) return '';
    return S.rows.map(function (r) {
      var words = DS.dateWords(r, W.fmtDayYear);
      return '<p class="dsl"><a href="../deals/?id=' + encodeURIComponent(r.id) + '">Deal sheet: ' + esc(words.charAt(0).toLowerCase() + words.slice(1)) + '</a></p>';
    }).join('');
  }

  function html(ctx) {
    if (!shown(ctx)) return '';
    return '<div id="dealSheetHost">' + lines(ctx) + '</div>';
  }

  function wire(host, ctx) {
    if (!host || !shown(ctx)) return;
    var id = ctx.row.id;
    if (S.id !== id) S = { id: id, rows: [], asked: false };
    if (S.asked) return;   // read once per listing: a redraw paints what is already known (html above)
    var who = sees(ctx), mp = marketPart(who), DS = global.GVC_DEAL_SHEET;
    S.asked = true;
    if (mp === null) return;
    global.GVC_PROPS.call('/rest/v1/deal_records?place_id=eq.' + encodeURIComponent(ctx.row.place_id) + '&gone_at=is.null&select=' + COLS + '&limit=10' + mp).then(function (rows) {
      if (S.id !== id) return;
      S.rows = (rows || []).filter(function (r) { return r && DS.isId(r.id); }).slice(0, 10)
        .sort(function (a, b) { return String(b.closing_date || b.contract_date || '').localeCompare(String(a.closing_date || a.contract_date || '')); });
      var now = global.document.getElementById('dealSheetHost');
      if (now) now.innerHTML = lines(ctx);
    }, function () { /* a failed read: no line */ });
  }

  JP.dealSheet = { html: html, wire: wire, COLS: COLS };
})(window);
