/* ============================================================
   JOB PAGE: a development's units, as Elliman lists them (overhaul 7b).

     GVC_JP.units.of(deRows, dev)   → the development's units: Elliman listings at its street (GVC_DEV_ADDRESSES.unitsAt; `dev` its
                                      row, or a slug), in its town where that is given, for sale first, then by unit
     GVC_JP.units.houses(rows)      → (7b-2) the development's own house listings as units: the
                                      properties with its dev_project_id, archived ones and our own
                                      purchase of the land (side 'buy') left out
     GVC_JP.units.withOff(units, rows, dev) → a unit whose listing here is Off market says so, whatever Elliman said last; Elliman's units with the development's own homes that aren't among them added (all of them when Elliman
                                      has none). Each home that isn't on Elliman, while others are, says so in `off`: "Not on Elliman", or since when
                                      for one last seen there more than GONE_DAYS ago (the Errors check "Gone from Elliman" waits the same)
                                      With the development's row (`dev`), one Elliman dropped (GVC_WS.droppedOn) is never for sale: "Not on Elliman", "Last seen Dec 4"
     GVC_JP.units.html(ctx)         → the Units card ('' when there are none); ctx.unitsFrom says
                                      where they came from ('elliman' or 'workspace'). Its count line is
                                      the helper's nightly overview.units when there is one (N of TOTAL
                                      sold, in contract and left, and how many aren't on Elliman), else
                                      the rows' own count
     GVC_JP.units.line(ov)          → that count line from overview.units, '' without a total

   Elliman's site is the source (Matt, 11-03): Casa Avenida and Le Reve list
   their units there one by one. The page reads them from de_listings, which
   the helper's daily Elliman read keeps; nothing here is typed by hand. A
   development with no street on Elliman (619 Bradley, 315 Forman, 405 Old
   Bridge, the NJ houses) shows its own house listings instead, each opening
   its job page; their facts are the ones kept on that page.
   ============================================================ */
(function (global) {
  'use strict';
  var JP = global.GVC_JP = global.GVC_JP || {};
  var RENT = { 'For sale': 'For rent', Sold: 'Rented' };
  var WORD = { Active: 'For sale', Pending: 'In contract', ActiveUnderContract: 'In contract', 'Under Contract': 'In contract', Sold: 'Sold', Closed: 'Sold' };
  var ORDER = { 'For sale': 0, 'For rent': 0, 'Accepted offer': 1, 'In contract': 1, Sold: 2, Rented: 2 };
  // whether a house listing is over is workspace-data.js's own closed test (GVC_WS.isArchived: Sold, Rented, Off market); these two lists are only the
  // Units card's words and order for Elliman's unit statuses and a house's stage, so they stay here (a unit is not a deal stage)
  // a house listing's stage, in the Units card's words
  var STAGE = { Pitch: 'Not listed yet', Prep: 'Not listed yet', Live: 'For sale', 'Accepted offer': 'Accepted offer', 'In contract': 'In contract',
    Sold: 'Sold', Rented: 'Rented', 'Off market': 'Off market' };
  function sortUnits(a, b) {
    var o = (ORDER[a.word] == null ? 3 : ORDER[a.word]) - (ORDER[b.word] == null ? 3 : ORDER[b.word]);
    return o || String(a.unit || '').localeCompare(String(b.unit || ''), undefined, { numeric: true });
  }

  function of(rows, dev) {
    var D = global.GVC_DEV_ADDRESSES, A = global.GVC_ADDR, G = global.GVC_PLACES, streets = D && D.unitsAt ? D.unitsAt(typeof dev === 'string' ? { slug: dev } : dev) : [];
    if (!streets.length || !A) return [];
    return (rows || []).map(function (r) { return Object.assign({ id: r.de_listing_id, prop: r.property_id || null, lastSeen: r.last_seen || null, rent: (r.kind || (r.raw || {}).kind) === 'rental' }, r.raw || {}); })
      .filter(function (u) { return u.street && streets.some(function (s) { return A.sameStreet(u.street, s.street) && (!s.town || !G || G.sameTown(s.town, u.city)); }); })
      .map(function (u) { u.word = WORD[u.status] || u.status || ''; if (u.rent) u.word = RENT[u.word] || u.word; return u; })
      .sort(sortUnits);
  }
  function houses(rows) {
    return (rows || []).filter(function (r) { return r && r.slug && r.stage !== 'Archived' && r.side !== 'buy'; }).map(function (r) {
      var c = r.core || {};
      return { pid: r.id || null, deId: r.de_listing_id || null, cover: r.cover || (r.de || {}).cover || null, unit: c.unit || c.address || r.label, beds: c.beds, baths: c.baths, halfBaths: c.halfBaths, sqft: c.sqft,
        price: c.price, closePrice: c.closePrice, rent: r.kind === 'rental', fromAsana: true, over: !!(global.GVC_WS && global.GVC_WS.isArchived(r)),
        word: r.kind === 'rental' && r.stage === 'Live' ? 'For rent' : STAGE[r.stage] || r.stage || '', jobUrl: '../job/?listing=' + encodeURIComponent(r.slug) };
    }).sort(sortUnits);
  }

  function key(u) { var A = global.GVC_ADDR; return A && A.unitKey ? A.unitKey(u) : String(u || '').toUpperCase(); }
  var GONE_DAYS = 3, COUNT_DAYS = 30;   // the nightly count (helper/dev-overview.js) still counts a home for 30 days after it was last seen
  function withOff(units, rows, dev) {
    var A = global.GVC_ADDR;
    units = units || [];
    var own = houses(rows), W = global.GVC_WS, building = W && W.isBuilding(dev);
    var over = function (u) { return u.word === 'Sold' || u.word === 'Rented'; };   // a finished deal's line stays what it was
    // put back on under a new Elliman number, one unit has two lines there: only the one seen last is the unit
    if (building) units = units.filter(function (u) { return over(u) || !u.prop || !units.some(function (x) { return x !== u && !over(x) && x.prop === u.prop && x.rent === u.rent && Date.parse(x.lastSeen) > Date.parse(u.lastSeen); }); });
    var ourRow = function (test) { return building ? (rows || []).filter(function (r) { return r && r.match !== undefined && r.de_listing_id && !W.isArchived(r) && test(r); })[0] : null; };
    // one of our own, dropped: the recorded day, never one worked out from a read that may have failed
    var mark = function (u, row) {
      if (over(u) || ['Live', 'Accepted offer', 'In contract'].indexOf(row.stage) === -1) return;   // only these get the recorded day (match-check.js): the rest keep the line's own
      var on = W.droppedOn(row, dev), open = row.stage === 'Live';   // whatever Elliman last said of it, as its own page says
      u.off = on ? (open ? 'Last seen ' : 'Last seen on Elliman ') + W.fmtDay(on) : '';
      if (on && open) u.word = 'Not on Elliman';
      else if (on) u.word = STAGE[row.stage];   // in a deal here keeps that word, whatever Elliman last said
    };
    units.forEach(function (u) {
      // Elliman's last word on a home that has left it: once its listing here is off the market, so is the line
      if (own.some(function (h) { return (h.deId && h.deId === u.id || building && !over(u) && !!u.prop && h.pid === u.prop && h.rent === !!u.rent) && h.word === 'Off market'; })) u.word = 'Off market';
      var ago = u.word !== 'Sold' && u.word !== 'Rented' && u.lastSeen ? (Date.now() - Date.parse(u.lastSeen)) / 864e5 : 0;
      u.off = ago > GONE_DAYS ? 'Last seen on Elliman ' + global.GVC_WS.fmtDay(u.lastSeen) : '';
      // the count is of homes for sale: one that left Elliman, or that is only for rent there, isn't in it, but it has its line here
      u.inCount = ago > COUNT_DAYS || !!u.rent && !units.some(function (x) { return !x.rent && key(x.unit) === key(u.unit); });
      var mine = ourRow(function (r) { return r.de_listing_id === u.id || !!u.prop && r.id === u.prop && (r.kind === 'rental') === !!u.rent; });   // a rental there can hang on the sale's listing: the sale's day isn't its own
      if (mine) mark(u, mine);
    });
    var ours = own.filter(function (h) { return !units.some(function (u) { return (h.deId && h.deId === u.id) || key(h.unit) === key(u.unit) && h.rent === !!u.rent; }); });   // a unit for sale and for rent is two lines
    ours.forEach(function (h) { h.off = units.length && !h.over ? 'Not on Elliman' : ''; h.inCount = !units.some(function (u) { return key(h.unit) === key(u.unit) && (!u.rent || h.rent); }); var mine = h.over ? null : ourRow(function (r) { return r.id === h.pid; }); if (mine && W.droppedOn(mine, dev)) mark(h, mine); });
    return units.concat(ours).sort(sortUnits);
  }

  /* the nightly count (helper/dev-overview.js unitsOf): "8 units: 2 sold, 1 in contract, 5 left. 1 has no listing yet, so it isn't shown." The homes that aren't are named
     in the list below, so only those with no line there are counted here ("2 have no listing yet, so they aren't shown."). */
  function now(ctx) { return global.GVC_DEVMS.unitsNow(ctx.row); }   // the morning's count, by the number of units its facts say now
  function line(u, rows, unread) {
    if (!u || !(u.total > 0)) return '';
    var rents = global.GVC_DEVMS.rentWord(u); if (rents) return rents + '.';   // the homes with no listing may be rented: nothing is said of them
    var parts = [];
    if (u.sold) parts.push(u.sold + ' sold');
    if (u.contract) parts.push(u.contract + ' in contract');
    parts.push((u.left != null ? u.left : Math.max(0, u.total - (u.sold || 0) - (u.contract || 0))) + ' left');
    var once = {}; (rows || []).forEach(function (r, i) { if (r.inCount) once[key(r.unit) || '#' + i] = true; });   // a unit for sale and for rent is one unit
    var named = Object.keys(once).length, rest = Math.max(0, (u.offElliman || 0) - named);
    return u.total + ' unit' + (u.total === 1 ? '' : 's') + ': ' + parts.join(', ') + '.' + (rest && !unread ? ' ' + rest + (rest === 1 ? ' has no listing yet, so it isn\'t shown.' : ' have no listing yet, so they aren\'t shown.') : '');
  }

  function money(n) { return n ? '$' + Number(n).toLocaleString('en-US') : ''; }

  function priced(u) {
    var m = money(u.fromAsana && u.over ? u.closePrice : u.word === 'Sold' && u.closePrice ? u.closePrice : u.price);
    return m && u.rent ? m + '/mo' : m;
  }

  function short(s, n) { return s.replace(new RegExp('^' + n + ' units?: '), '').replace(/\.$/, ''); }   // the rows below, when all are there, are the count
  function html(ctx) {
    var esc = ctx.esc, I = ctx.I, units = ctx.units || [], unread = !!ctx.unitsUnread, counted = line(now(ctx), units, unread);
    // a read that failed is said, and never taken for "none listed"
    var miss = unread ? '<p class="soft" data-unread>' + (units.length ? 'Some listings couldn\'t be read, so units may be missing here. ' : 'The listings couldn\'t be read. ') + 'Reload the page to try again.</p>' : '';
    if (!units.length && unread && (counted || global.GVC_DEVMS.kindOf(ctx.row) !== 'sfh')) return '<div class="card" id="unitsCard"><div class="card-h"><div><h2>Units</h2></div><span class="card-n">' + esc(short(counted, 0)) + '</span></div>' + miss + '</div>';
    if (!units.length && !counted) return '';
    if (!units.length) return '<div class="card" id="unitsCard"><div class="card-h"><div><h2>Units</h2></div><span class="card-n">' + esc(short(counted, 0)) + '</span></div><p class="soft">None listed on Elliman yet.</p></div>';
    var count = {}; units.forEach(function (u) { count[u.word] = (count[u.word] || 0) + 1; });
    var rowLine = Object.keys(count).sort(function (a, b) { return (ORDER[a] == null ? 3 : ORDER[a]) - (ORDER[b] == null ? 3 : ORDER[b]); })
      .map(function (w) { return count[w] + ' ' + w.toLowerCase().replace('elliman', 'Elliman'); }).join(', ');
    if (global.matchMedia && global.matchMedia('(max-width:720px)').matches) return phoneHtml(ctx, units, counted, rowLine, miss);
    return '<div class="card" id="unitsCard" data-open><div class="card-h"><div><h2>Units</h2></div><span class="card-n">' + esc(counted ? short(counted, units.length) : rowLine) + '</span></div>' +
      '<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Unit</th><th class="u-wide">Beds / baths</th><th class="r u-wide">Size</th><th class="r">Price</th><th>Status</th><th></th></tr></thead><tbody>' +
      units.map(function (u) {
        var baths = (u.baths || 0) + (u.halfBaths > 1 ? ' + ' + u.halfBaths + ' half' : u.halfBaths ? '.5' : '');   // 4.5, as the phone says it
        var rooms = (u.beds != null ? u.beds + ' bd' : '') + (u.baths != null ? ' / ' + baths + ' ba' : ''), size = u.sqft ? Number(u.sqft).toLocaleString('en-US') + ' sq ft' : '';
        // on a phone the rooms and size sit under the unit, so price, status and Open always fit
        return '<tr><td data-sub="' + esc([rooms, size].filter(Boolean).join(' · ')) + '"><b>' + esc(u.unit || '—') + '</b></td><td class="u-wide">' + esc(rooms) + '</td>' +
          '<td class="r u-wide">' + esc(size) + '</td>' +
          '<td class="r">' + esc(priced(u)) + '</td><td>' + esc(u.word) + (u.off ? '<small>' + esc(u.off) + '</small>' : '') + '</td>' +
          '<td>' + (u.jobUrl ? '<a href="' + esc(u.jobUrl) + '">' + I('arrow') + ' Open</a>'
            : u.listingUrl && /^https:\/\//.test(u.listingUrl) ? '<a href="' + esc(u.listingUrl) + '" target="_blank" rel="noopener">' + I('arrow') + 'Elliman</a>' : '') + '</td></tr>';
      }).join('') + '</tbody></table></div>' + miss + '</div>';
  }

  /* a phone's: a row each with its photo, all of it one tap; the same words as the table */
  function phoneHtml(ctx, units, counted, rowLine, miss) {
    var esc = ctx.esc, ov = now(ctx) || {}, rents = global.GVC_DEVMS.rentWord(ov), note = rents || ov.total === units.length && counted.indexOf('. ') === -1 ? '' : counted;   // with every home a row, the rows are the count
    return '<div class="card" id="unitsCard" data-open><div class="card-h"><div><h2>Units</h2></div><span class="card-n">' + esc(rents ? rents : ov.total > 0 && ov.left != null ? ov.left + ' of ' + ov.total + ' left' : rowLine) + '</span></div><div class="u-rows">' +
      units.map(function (u) {
        var n = String(u.unit || ''), home = /^[a-z0-9-]{1,4}$/i.test(n) ? 'Residence ' + n : n || 'Residence', web = !u.jobUrl && /^https:\/\//.test(u.listingUrl || ''), href = u.jobUrl || (web ? u.listingUrl : '');
        var rooms = [u.beds != null ? u.beds + ' bed' : '', u.baths != null ? u.baths + (u.halfBaths > 1 ? ' + ' + u.halfBaths + ' half' : u.halfBaths ? '.5' : '') + ' bath' : '', u.sqft ? Number(u.sqft).toLocaleString('en-US') + ' sq ft' : ''].filter(Boolean).join(', ');
        return '<' + (href ? 'a href="' + esc(href) + '"' + (web ? ' target="_blank" rel="noopener"' : '') : 'div') + ' class="rs">' + global.GVC_PHOTO.html({ name: /^Residence \S/.test(home) ? n : home, cover: u.cover }, { w: 240 }) +
          '<span class="rs-b"><span class="rs-n"><b data-raw>' + esc(home) + '</b><span>' + esc(priced(u)) + '</span></span><small>' + esc([u.word, u.off].filter(Boolean).join('. ')) + '</small>' + (rooms ? '<small>' + esc(rooms) + '</small>' : '') +
          (web ? '<small class="u-go">Opens Elliman</small>' : '') + '</span></' + (href ? 'a' : 'div') + '>';
      }).join('') + '</div>' + (note ? '<p class="soft u-note">' + esc(note) + '</p>' : '') + miss + '</div>';
  }

  JP.units = { of: of, houses: houses, withOff: withOff, html: html, line: line };
})(typeof window !== 'undefined' ? window : globalThis);
