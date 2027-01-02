/* ============================================================
   THE TRACK RECORD'S WORDS AND SUMS (workspace/deals/, stage R5): every closed deal, counted and totalled.
   Pure (no page, no network, no database name): `node scripts/test-track-record.js` holds it to this list.

     GVC_TRACK.filter(rows, f, labels, normalize)   f = { kind: 'sale' | 'rental', market: '' | 'NYC' | 'NJ' | 'FL', q }
                                         → { closed: [...newest first], open: [...] }: the closed rows, and the ones under contract
     sentence(closed, kind)   "612 sales since 2006, $1.24 billion in all." | "21 rentals since 2024." | '' for none
     missing(closed, kind)    "The total leaves out 18 with no price on record." | ''
     sum(rows)                the dollars of closed sales; a rental or a deal under contract never counts
     big(n)                   "$1.24 billion", "$48.2 million", "$985,000": rounded down, so a total never claims more than it is
     groups(closed, by, labels, names, normalize)   by = 'year' | 'building' | 'town' | 'agent' → [{ key, title, rows, own }]
                              own: the title is data (a building, a town, a person), so the word swaps leave it alone.
                              Every row is in one group, so the groups add up to the sentence; by agent, a shared deal is
                              under each of its agents
     groupLine(rows, kind)    "14 sales, $48.2 million"
     bys(markets)             the ways to group that make sense for the markets in view (a building only with New York)
     soft(row, fmt)           a row's second line: town · side · closing date (the year alone where that is all the reader is given)
     addresses(rows, A, out)   the homes as a list to paste into an email or Map Studio, one a line, each once, in the order given:
                              "10 Mitchell Place, 13A"; outside New York with its town and state, "12 Elm Street, 3, Red Bank, NJ".
                              No price, date, agent or client. A = GVC_ADDR, out = GVC_STREET.out (a New York street written in full)
     team(rows)               what an agent or marketing is given, as rows the rest of this file takes: { rows, labels }. They hold no price,
                              so nothing here can total one
     unchecked(closed)        the line New Jersey and Florida sales carry until James and Karl have confirmed their lists

   What Elliman calls a rental's price may be a month's rent, so no dollar is ever shown for a rental.
   ============================================================ */
(function (global, make) {
  if (typeof module === 'object' && module.exports) module.exports = make(require('./deal-sheet.js'));
  else global.GVC_TRACK = make(global.GVC_DEAL_SHEET);
})(typeof window !== 'undefined' ? window : globalThis, function (DS) {
  'use strict';

  var UNCHECKED = ['NJ', 'FL'];   // empty this once James and Karl have confirmed their lists
  var MARKETS = { NYC: 'New York', NJ: 'New Jersey', FL: 'Florida' };
  var BY = [['year', 'Year'], ['building', 'Building'], ['town', 'Town'], ['agent', 'Agent']];

  function txt(v) { return v === null || v === undefined ? '' : String(v).replace(/\s+/g, ' ').trim(); }
  function year(r) { return /^\d{4}-/.test(r.closed_on || '') ? r.closed_on.slice(0, 4) : ''; }
  function priced(r) { return r.kind === 'sale' && r.state === 'closed' && Number(r.price) > 0; }
  function sum(rows) { return rows.reduce(function (s, r) { return priced(r) ? s + Number(r.price) : s; }, 0); }
  function many(n, kind) { return n.toLocaleString('en-US') + ' ' + (kind === 'rental' ? 'rental' : 'sale') + (n === 1 ? '' : 's'); }
  function byTitle(a, b) { return a.localeCompare(b, 'en', { numeric: true, sensitivity: 'base' }); }
  function newest(a, b) { return String(b.closed_on || '').localeCompare(String(a.closed_on || '')) || byTitle(DS.title(a), DS.title(b)); }

  function big(n) {
    var cut = function (unit, places) { var p = Math.pow(10, places); return String(Math.floor(n / (unit / p)) / p); };
    if (n >= 1e9) return '$' + cut(1e9, 2) + ' billion';
    if (n >= 1e6) return '$' + cut(1e6, 1) + ' million';
    return '$' + Math.floor(n).toLocaleString('en-US');
  }

  function addresses(rows, A, out) {
    var seen = {}, list = [];
    (rows || []).forEach(function (r) {
      var street = txt(r.address), unit = txt(r.unit), place = r.market === 'NYC' ? '' : town(r).replace(/[\s,]+(NJ|FL)\b.*$/i, '');
      if (!street) return;
      var key = A.normalize(street) + '|' + A.unitKey(unit) + '|' + townKey(place);
      if (seen[key]) return;
      seen[key] = true;
      var line = [out(street, r.market), unit && r.market !== 'NYC' && !place ? 'Unit ' + unit : unit, place,   // with no town, "9 Palm Way, 3, FL" would read as the town of 3
        r.market === 'NYC' ? '' : r.market].filter(Boolean).join(', ');
      if (seen['= ' + line.toLowerCase()]) return;   // two spellings that are written out the same
      seen['= ' + line.toLowerCase()] = true;
      list.push(line);
    });
    return list;
  }

  function filter(rows, f, labels, normalize) {
    var out = { closed: [], open: [] };
    (rows || []).forEach(function (r) {
      if (r.kind !== f.kind || (f.market && r.market !== f.market)) return;
      if (!DS.matches({ address: r.address, unit: r.unit, property_name: txt((labels || {})[r.building_id]) + ' ' + town(r) + ' ' + townKey(town(r)) }, f.q, normalize)) return;
      if (r.state === 'closed') out.closed.push(r); else if (r.state === 'contract') out.open.push(r);
    });
    out.closed.sort(newest);
    out.open.sort(newest);
    return out;
  }

  function sentence(closed, kind, where) {   // where: ' in Brick', ' at 12 Example Street', once a place is chosen on the map
    if (!closed.length) return '';
    var years = closed.map(year).filter(Boolean).sort(), total = kind === 'sale' ? sum(closed) : 0;
    var when = !years.length ? '' : years[0] === years[years.length - 1] ? ' in ' + years[0] : ' since ' + years[0];
    return many(closed.length, kind) + (where || '') + when + (total ? ', ' + big(total) + (closed.length > 1 ? ' in all.' : '.') : '.');
  }
  function missing(closed, kind) {
    if (kind !== 'sale') return '';
    var n = closed.filter(function (r) { return !priced(r); }).length;
    return n ? 'The total leaves out ' + n + ' with no price on record.' : '';
  }
  function groupLine(rows, kind) { var t = kind === 'sale' ? sum(rows) : 0; return many(rows.length, kind) + (t ? ', ' + big(t) : ''); }

  function town(r) { return r.market === 'NYC' ? 'New York' : txt(r.town); }
  function townKey(t) { return t.toLowerCase().replace(/\b(township|twp)\b/g, '').replace(/[^a-z]/g, ''); }   // "Redbank" and "Red Bank", "Wall" and "Wall Township"

  function bys(markets) { return BY.filter(function (b) { return b[0] !== 'building' || markets.indexOf('NYC') !== -1; }); }

  function groups(closed, by, labels, names, normalize) {
    var map = {}, order = [], last = [];
    var put = function (key, title, r) { if (!map[key]) { map[key] = { key: key, title: title, rows: [], own: by !== 'year', spelled: {} }; order.push(map[key]); } map[key].rows.push(r); map[key].spelled[title] = (map[key].spelled[title] || 0) + 1; };
    var end = function (key, title, rows) { if (rows.length) last.push({ key: key, title: title, rows: rows, own: false }); };
    var none = [];
    if (by === 'agent') {
      closed.forEach(function (r) {
        var ids = (r.agents || []).filter(function (id) { return (names || {})[id]; });
        ids.forEach(function (id) { put(id, names[id], r); });
        if (!ids.length) none.push(r);
      });
      order.sort(function (a, b) { return byTitle(a.title, b.title); });   // by name: the page does not rank people
      end('none', 'No agent recorded', none);
    } else if (by === 'building') {
      var houses = [], n = typeof normalize === 'function' ? normalize : function (s) { return s.toLowerCase(); };
      closed.forEach(function (r) {
        if (r.market !== 'NYC') return void houses.push(r);
        var label = txt((labels || {})[r.building_id]);
        put(label ? 'b' + r.building_id : 'a' + n(txt(r.address)), label || txt(r.address), r);
      });
      var once = order.filter(function (g) { return g.rows.length === 1; }).map(function (g) { return g.rows[0]; });
      order = order.filter(function (g) { return g.rows.length > 1; });   // a fold for a single sale says nothing: those share one
      sizes(order);
      end('once', 'Buildings with one ' + (closed.length && closed[0].kind === 'rental' ? 'rental' : 'sale'), once);
      end('houses', 'New Jersey and Florida', houses);
    } else if (by === 'town') {
      closed.forEach(function (r) { var t = town(r); if (townKey(t)) put(townKey(t), t, r); else none.push(r); });
      sizes(order);
      end('none', 'Town not recorded', none);
    } else {
      closed.forEach(function (r) { if (year(r)) put(year(r), year(r), r); else none.push(r); });
      order.sort(function (a, b) { return b.key.localeCompare(a.key); });
      end('none', 'No date', none);
    }
    return order.map(function (g) {   // a town spelled two ways takes the spelling most of its rows use; an address, its fullest one
      var best = Object.keys(g.spelled).sort(function (a, b) { return (by === 'building' ? b.length - a.length : g.spelled[b] - g.spelled[a]) || byTitle(a, b); })[0];
      return { key: g.key, title: best, rows: g.rows, own: g.own };
    }).concat(last);
  }
  function sizes(list) { list.sort(function (a, b) { return b.rows.length - a.rows.length || byTitle(a.title, b.title); }); }

  function side(r) { return r.kind === 'rental' && r.side === 'buy' ? 'We brought the tenant' : DS.sideWords(r.side); }
  function soft(r, fmt) {
    if (r.state !== 'closed') return r.market === 'NYC' ? '' : txt(r.town);
    return [r.market === 'NYC' ? '' : txt(r.town), side(r), r.year ? String(r.year) : r.closed_on ? fmt(r.closed_on) : 'No date'].filter(Boolean).join(' \u00b7 ');
  }
  function team(rows) {
    var labels = {};
    return { labels: labels, rows: (rows || []).map(function (r) {
      var b = txt(r.building);
      if (b) labels[b] = b;
      return { market: r.market, state: 'closed', kind: r.kind, side: r.side, address: r.address, unit: r.unit, town: r.town, year: r.year || null,
        closed_on: r.year ? r.year + '-' : null, agents: r.agents, building_id: b || null };
    }) };
  }
  function unchecked(closed) {
    var m = UNCHECKED.filter(function (k) { return closed.some(function (r) { return r.market === k && r.kind === 'sale'; }); });
    return m.length ? m.map(function (k) { return MARKETS[k]; }).join(' and ') + ' sales are not checked with the agents yet.' : '';
  }

  return { MARKETS: MARKETS, addresses: addresses, filter: filter, sentence: sentence, missing: missing, sum: sum, big: big, groups: groups, groupLine: groupLine, bys: bys, soft: soft, team: team, unchecked: unchecked };
});
