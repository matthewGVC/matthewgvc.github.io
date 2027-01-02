/* ============================================================
   OLD PRICE — after a price change, which pieces still show the old one (or may)

     GVC_OLD_PRICE.change(changes, row) → { at } the day the listing came to today's price, or null when nothing proves one
         changes  the listing's `changes` rows, any order (other owners' and other fields' are skipped)
     GVC_OLD_PRICE.list(input) → null (nothing to say), or { at, old, check, unread, lastNight, posts, differ, website }
         input  { row, changes, now, pieces, live, pending, noFolder, withDev, shares, docsUnread, posts, judge(tool), docOf(tool) }
                pieces: kit key → files, as the Marketing card has them; live: read from Drive just now, else last night's scan;
                pending: that read hasn't landed; noFolder: no folder is linked now, whatever the scan still holds; withDev: its pieces sit with its development;
                shares: the home is for sale and for rent at once and both listings keep their pieces in this one folder
         at        the change's date, or null (none proved, or more than 90 days ago)
         old       [{ tool, label, at }]   the workspace made it, and its record holds another price
         check     [{ tool, label, at }]   made by hand and saved on or before that day; at null: its date can't be trusted
         unread    the folder or the records couldn't be read
         differ    Elliman and Asana hold different prices (the stored line M3); website: so the team's website takes Elliman's

   No price and no file name ever leaves here. It says a piece may be old; it changes nothing.
   Runs in the browser and in Node. Tested by scripts/test-old-price.js.
   ============================================================ */
(function (global, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./piece-job.js'), require('./sheet-job.js'), require('./piece-stale.js'), require('./workspace-data.js'), function () { return require('./drive-rules.js'); });
  else global.GVC_OLD_PRICE = factory(global.GVC_PIECEJOB, global.GVC_SHEETJOB, global.GVC_STALE, global.GVC_WS, function () { return global.GVC_DRIVE_RULES; });
})(typeof window !== 'undefined' ? window : globalThis, function (PJ, SJ, ST, W, rules) {
  'use strict';
  var DAYS = 90, DAY = 24 * 3600 * 1000, FILE = /\.(pdf|jpe?g|png|webp)$/i;   // a design or working file never stands for the piece
  var PIECES = [['showsheet', 'showsheet', 'Showsheet'], ['brochure', 'brochure', 'Brochure'], ['postcard', 'postcard-listed', 'Just Listed postcard']];

  function ms(v) { var t = typeof v === 'number' ? v : Date.parse(v); return isNaN(t) ? 0 : t; }
  function num(v) { var n = v === null || v === undefined || v === '' ? 0 : Number(String(v).replace(/[$,\s]/g, '')); return n > 0 ? n : null; }
  function rental(row) { return row.kind === 'rental'; }
  function today(row) { return num(PJ.value('brochure', row, rental(row) ? 'rent' : 'price')); }
  function prints(tool, row) { return (tool === 'showsheet' ? SJ.FIELDS(row) : PJ.FIELDS(tool, row)).some(function (f) { return f === 'price' || f === 'rent'; }); }
  /* a finished piece: a PDF, or a picture in the piece's own folder. Nothing in Links, Design or an old folder is one: that is what the piece was made with.
     The nightly scan keeps no path, so it marks them (work, under) */
  function isPiece(f, key) {
    return candidate(f) && (/\.pdf$/i.test(f.name) || !below(f, key));
  }
  /* the Postcard folder holds other cards too: a Just Sold, Coming Soon or open house card never stands for the Just Listed one, whoever made it */
  var OTHER_CARD = /\b(just )?(sold|leased|rented)\b|\bcoming ?soon\b|\bopen ?house\b|\b(in|under) ?contract\b/i, THIS_CARD = /\b(just ?)?(listed|reduced)\b|\bnew ?price\b/i;
  function cardName(f) { return String(f.name || '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[-_.\s]+/g, ' '); }
  function otherCard(f) { var n = cardName(f); return OTHER_CARD.test(n) && !THIS_CARD.test(n); }
  /* in a folder a sale and a rental share, the deal a file says it is for: the workspace puts "rental" in a rental's (helper/piece.js). null: it doesn't say */
  function dealOf(f) { var n = cardName(f); return /\brental\b|\bfor (rent|lease)\b/i.test(n) ? 'rental' : /\bfor sale\b/i.test(n) ? 'sale' : null; }
  function candidate(f) { var R = rules(); return FILE.test(f.name || '') && !f.work && !(R && R.inWorkFolder && R.inWorkFolder(f.path)); }
  function below(f, key) {
    var up = String(f.path || '').split('/').slice(-2, -1)[0];
    return !!f.under || (!!up && up.toLowerCase().replace(/[^a-z]/g, '').indexOf(key) === -1);
  }
  /* the last moment of that day in New York: 04:59:59.999 UTC the next morning in winter, an hour earlier in summer */
  function dayEnd(t) {
    var M = typeof module === 'object' && module.exports ? require('./markets.js') : globalThis.GVC_MARKETS, d = M.nyDay(t), end = Date.parse(d + 'T00:00:00Z') + 29 * 3600 * 1000 - 1;
    return M.nyDay(end) === d ? end : end - 3600 * 1000;
  }

  function change(changes, row) {
    var now = today(row), all = (changes || []).filter(function (c) { return c && c.property_id === row.id && (c.field === 'price' || c.field === 'rent'); })
      .sort(function (a, b) { return ms(a.at) - ms(b.at); });
    var of = function (f) { return all.filter(function (c) { return c.field === f; }); }, prices = of('price'), rows = prices, first = null;
    if (rental(row) && of('rent').length) {
      rows = of('rent');
      // typed here for the first time: until then the rent was read from the price
      var before = prices.filter(function (c) { return ms(c.at) <= ms(rows[0].at); }).pop();
      first = before ? num(before.new_value) : null;
    }
    var run = [];
    rows.forEach(function (c, i) {
      var was = num(c.old_value), to = num(c.new_value), last = run[run.length - 1];
      if (c.no_rebuild) { if (last) last.to = to; return; }   // "Only a typo" puts the row before it right, and is no change of its own
      run.push({ at: c.at, was: was === null && i === 0 ? first : was, to: to });
    });
    // emptied and typed again is one change, from the price before it was emptied
    run = run.reduce(function (out, c) {
      var last = out[out.length - 1];
      if (last && last.to === null && c.was === null) { out.pop(); c = { at: c.at, was: last.was, to: c.to }; }
      out.push(c); return out;
    }, []);
    run = run.filter(function (c) { return c.was !== c.to; });
    var i = run.length - 1;
    if (now === null || i < 0 || run[i].to !== now || run[i].was === null) return null;
    while (i > 0 && run[i - 1].to === now && run[i - 1].was === run[i].was) i--;   // both sources wrote the same change
    return { at: run[i].at };
  }

  /* a piece made by hand: undefined when it is newer than the change, else its date (null: Google's date can't be trusted here) */
  function handDate(f, end, scanned) {
    var at = ms(f.modified);
    if (!at) return null;
    if (at <= end) return at;
    if (f.clock !== 'google') return undefined;
    var same = (scanned || []).filter(function (s) { return s && s.name === f.name; });
    return same.length === 1 && ms(same[0].modified) > end ? undefined : null;
  }

  function list(o) {
    var row = o.row || {}, now = o.now || Date.now();
    if (row.stage !== 'Prep' && row.stage !== 'Live') return null;
    var c = change(o.changes, row), at = c && now - ms(c.at) <= DAYS * DAY ? c.at : null, end = at ? dayEnd(at) : 0, old = [], check = [];
    var scan = (row.scan && row.scan.pieces) || null, seen = !o.noFolder && (!!o.live || !!scan);
    var blind = !o.live && !o.pending && !!scan && row.scan.marks !== 1;   // a scan from before the marks: it can't tell a piece from what it was made with
    if (!o.withDev) PIECES.forEach(function (p) {
      var key = p[0], tool = p[1];
      if (!prints(tool, row) || (key === 'postcard' && rental(row))) return;
      var s = o.judge(tool), doc = o.docOf(tool), out = (doc && doc.output) || {}, rec = !!s && (s.state === 'fresh' || s.state === 'stale'), made = rec ? ms(out.madeAt || doc.built_at) : 0;
      var sold = key === 'postcard' ? ((o.docOf('postcard-sold') || {}).output || {}).name : null;
      var there = ((o.pieces || {})[key] || []).filter(function (f) { return f && !f.archived && candidate(f) && f.name !== sold && !(key === 'postcard' && otherCard(f)) && !(o.shares && f.name !== out.name && dealOf(f) && dealOf(f) !== (rental(row) ? 'rental' : 'sale')); }).sort(function (a, b) { return ms(b.modified) - ms(a.modified); });
      var files = there.filter(function (f) { return isPiece(f, key); });
      var f = files[0], other = !!s && (s.changes || []).some(function (x) { return (x.field === 'price' || x.field === 'rent') && num(x.was) !== null; });
      if (s && s.state === 'added') f = files.filter(function (x) { return x.name === out.name; })[0] || f;   // a file somebody added and marked current (0096) is the current one, whatever lies beside it
      var gone = !!o.live && !!out.name && !files.some(function (x) { return x.name === out.name; });   // read from Drive just now, and it isn't there: archived or deleted
      if (rec && !gone && !(f && f.name !== out.name && ms(f.modified) > made)) {   // the one the workspace made is the current one
        if (other) old.push({ tool: tool, label: p[2], at: made || null });
        return;
      }
      if (!at) return;
      // five files at most are kept: when none of them is a piece, there may be one behind them
      // or only pictures a folder down ("Brochure/Final/front.jpg"): one may be the piece, so an old one is said, and a newer one proves nothing
      if (!f && there.length) f = there[0];
      if (!f) { if (blind && ((o.pieces || {})[key] || []).filter(function (x) { return x && !x.archived; }).length >= 5) check.push({ tool: tool, label: p[2], at: null }); return; }
      var d = handDate(f, end, ((scan && scan[key]) || []).filter(function (x) { return x && isPiece(x, key); }));
      if (d === undefined && blind && !f.top && !(rec && !other)) d = null;   // newer than the change, but it may only be a part of the old one
      // a newer card whose name doesn't say which it is, beside our own card with the old price: ours may still be the one in use
      if (d === undefined && key === 'postcard' && rec && !gone && other && !THIS_CARD.test(cardName(f))) d = null;
      // a newer one that doesn't say whether it is the sale's or the rental's, in a folder both use: an old one beside it may still be this listing's
      if (d === undefined && o.shares && !dealOf(f) && (rec && !gone ? other : files.some(function (x) { return x !== f && ms(x.modified) && ms(x.modified) <= end; }))) d = null;
      if (d !== undefined) check.push({ tool: tool, label: p[2], at: d });
    });
    var differ = W.activeMatch(row.match).some(function (x) { return x.code === 'M3'; });
    var unread = !!at && !o.withDev && (!!o.docsUnread || !!o.failed || (!seen && !o.pending));
    if (!old.length && !check.length && !unread && !differ) return null;
    var from = (row.milestones || {}).listedOn;
    return { at: at, old: old, check: check, unread: unread, lastNight: !!at && !o.withDev && !o.live && !o.pending && seen, differ: differ,
      website: differ && !rental(row) && row.stage === 'Live' && !!row.de_listing_id && !((row.match || {}).list || []).some(function (l) { return l.values && l.values.lastSeen; }),   // one Elliman has dropped keeps the site's old price
      posts: at && from ? (o.posts || []).filter(function (x) { var t = ms(x.completed_at); return t && x.property_id === row.id && (x.fields || {}).stage !== 'Did Not Post' && t >= ms(from) && t < ms(at); }).length : 0 };
  }

  return { change: change, list: list, dayEnd: dayEnd };
});
