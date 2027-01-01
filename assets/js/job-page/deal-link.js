/* ============================================================
   JOB PAGE: the "Deal sheet" lines (stage R5 second half). This listing's own sit at the foot of its Stages and dates
   card. Another deal at the same place (Matt, 2026-12-22: a 2009 closing read as the current sale's) never does: it goes
   inside the Deals card when the place has one, else in a small card of its own, "Past deals here".

     GVC_JP.dealSheet.html(ctx)        → the host's HTML ('' where there is no line to look for)
     GVC_JP.dealSheet.pastHtml(ctx)    → the other deals' host, empty until there is one
     GVC_JP.dealSheet.wire(ctx)        → reads once per listing, then draws both
     GVC_JP.dealSheet.other(rec, row)  → '' when the record is this listing's own deal, else 'before' (closed before the listing
                                         began, closed on the other side: we bought it, now we list it, or fell
                                         through on another listing of this home, 0065) or 'after' (dated
                                         more than 60 days after this listing closed)
       ctx = { kind, row, dev, me, W, esc }

   For a person who can readDeals (GVC_SEES: the owner, an admin, an ops manager) and nobody else, on a listing that
   has a place: one read of deal_records at that place (id, source, side, the two dates and the fell-through mark only; at most 10; an ops
   manager's read carries their own markets). Each record found is one quiet line, "Deal sheet \u00b7 closed Mar 14, 2024"
   (the whole line is the link), going to the deal sheet on screen (workspace/deals/). No names, no price. No rows, or a read that failed: nothing
   at all. The host is not drawn and the read is not made for anyone else; it asks ctx.me, so the owner's View as is
   honoured. Hidden in print (workspace/job/index.html). The words are assets/js/deal-sheet.js.
   ============================================================ */
(function (global) {
  'use strict';
  var JP = global.GVC_JP = global.GVC_JP || {};
  var COLS = 'id,source,side,closing_date,contract_date,fell_at,fell_from';
  var S = { id: null, rows: [], asked: false };

  function sees(ctx) { return global.GVC_SEES && ctx.me && !ctx.me.checkFailed && ctx.me.role ? global.GVC_SEES.of(ctx.me) : null; }
  function shown(ctx) {
    var who = sees(ctx);
    return ctx.kind === 'listing' && !ctx.dev && !!(ctx.row && ctx.row.place_id) && !!global.GVC_DEAL_SHEET && !!who && who.can('readDeals') && who.pageAllowed('deals');
  }

  function dayOf(m) { return String((m && typeof m === 'object' ? m.on : m) || '').slice(0, 10); }
  function closed(row) { return row.stage === 'Sold' || row.stage === 'Rented'; }
  /* the first day a closed record could be this listing's: the day it was listed or signed. With neither, one that is not
     in contract, sold or rented has closed nothing, so every closed record came before it; any other gets two years before it closed, or
     before its row here was made (a listing older than the workspace has a row younger than itself) */
  function began(row) {
    var ms = row.milestones || {}, day = [dayOf(ms.listedOn), dayOf(ms.exclusiveOn)].filter(Boolean).sort()[0];
    if (day) return day;
    if (!closed(row) && row.stage !== 'In contract') return '9999';
    var end = dayOf(ms.closedOn) || String(row.created_at || '').slice(0, 10);
    return /^\d{4}/.test(end) ? (+end.slice(0, 4) - 2) + end.slice(4) : '';
  }
  function other(rec, row) {
    if (rec.fell_at) return rec.fell_from === row.id ? '' : 'before';   // a deal that fell through belongs to the listing that lost it
    var ours = row.side === 'buy' ? 'buy' : 'list', on = dayOf(rec.closing_date || rec.contract_date), end = closed(row) ? dayOf((row.milestones || {}).closedOn) : '';
    if (on && end && Date.parse(on) - Date.parse(end) > 60 * 864e5) return 'after';
    if (rec.source !== 'nyc-closed') return '';
    if ((rec.side === 'buy' || rec.side === 'list') && rec.side !== ours) return 'before';
    if (!on) return closed(row) || row.stage === 'In contract' ? '' : 'before';   // closed, no day: this listing's only if it closed too, or is about to
    return on < began(row) ? 'before' : '';
  }

  function low1(s, yes) { return yes ? s.charAt(0).toLowerCase() + s.slice(1) : s; }
  function lines(ctx, past) {
    var DS = global.GVC_DEAL_SHEET, esc = ctx.esc, W = ctx.W, low = function (s) { return s ? ' \u00b7 ' + esc(s.charAt(0).toLowerCase() + s.slice(1)) : ''; };
    if (S.id !== ctx.row.id) return '';
    var mine = S.rows.filter(function (r) { return !!other(r, ctx.row) === !!past; }), open = mine.filter(function (r) { return r.source === 'nyc-progress' && !r.fell_at; }).length;
    // the workbook keeps a sheet "in progress" long after: this listing's own stage says what became of it
    var said = function (r) {
      if (past || r.source !== 'nyc-progress' || r.fell_at) return DS.dateWords(r, W.fmtDayYear);
      var st = DS.statusOf(Object.assign({}, r, { place_id: ctx.row.place_id }), { listings: [ctx.row], sheets: open });
      var w = st.is === 'unknown' ? '' : st.is === 'off' ? 'not in a deal now' : low1(DS.statusWords(st, W.fmtDayYear), open > 1);
      return [open > 1 ? 'One of ' + open : '', w].filter(Boolean).join(', ');
    };
    return mine.map(function (r) {
      return '<p class="dsl"><a href="../deals/?id=' + encodeURIComponent(r.id) + '">Deal sheet' + (past ? low(DS.sideWords(r.side)) : '') + low(said(r)) + '</a></p>';
    }).join('');
  }
  function pastInner(ctx) {
    var l = lines(ctx, true), own = !(ctx.deals && ctx.deals.length > 1), later = S.rows.some(function (r) { return other(r, ctx.row) === 'after'; });   // the Deals card is drawn from two deals up (deals.js)
    if (!l) return '';
    return own ? '<div class="card" id="pastDealsCard"><div class="card-h"><div><h2>' + (later ? 'Other deals here' : 'Past deals here') + '</h2></div></div>' + l + '</div>' : l;
  }

  function html(ctx) {
    if (!shown(ctx)) return '';
    return '<div id="dealSheetHost">' + lines(ctx) + '</div>';
  }
  function pastHtml(ctx) { return shown(ctx) ? '<div id="pastDealHost">' + pastInner(ctx) + '</div>' : ''; }

  function wire(ctx) {
    if (!shown(ctx)) return;
    var id = ctx.row.id;
    if (S.id !== id) S = { id: id, rows: [], asked: false };
    if (S.asked) return;   // read once per listing: a redraw paints what is already known (html above)
    var DS = global.GVC_DEAL_SHEET, who = sees(ctx), mp = DS.marketPart(who);
    S.asked = true;
    if (mp === null) return;
    global.GVC_PROPS.call('/rest/v1/deal_records?place_id=eq.' + encodeURIComponent(ctx.row.place_id) + '&or=(gone_at.is.null,fell_at.not.is.null)&select=' + COLS + '&order=fell_at.desc.nullsfirst&limit=10' + mp).then(function (rows) {
      if (S.id !== id) return;
      S.rows = (rows || []).filter(function (r) { return r && DS.isId(r.id); }).slice(0, 10)
        .sort(function (a, b) { return String(b.closing_date || b.contract_date || '').localeCompare(String(a.closing_date || a.contract_date || '')); });
      var now = global.document.getElementById('dealSheetHost'), old = global.document.getElementById('pastDealHost');
      if (now) now.innerHTML = lines(ctx);
      if (old) old.innerHTML = pastInner(ctx);
    }, function () { /* a failed read: no line */ });
  }

  JP.dealSheet = { html: html, pastHtml: pastHtml, wire: wire, other: other, COLS: COLS };
})(window);
