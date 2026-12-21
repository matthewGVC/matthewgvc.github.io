/* ============================================================
   NEARBY — what is coming to market near what someone searched for (the phone search, 2026-12-21).

   Pure (no page, no network): the browser takes it as a global, Node (the tests) requires it. The shell's search
   (workspace-shell.js) fetches this file and dev-pipeline.js the first time a person whose New Dev board has the lines searches.

     GVC_NEARBY.entries(lines, devs, o)   the dev_pipeline rows worth offering, one per development or loose line:
                                          { name, href, dev, state, town, units, when, confirmed, key }
                                          lines = dev_pipeline rows; devs = the active developments this person may see
                                          [{ id, name, href, town }]; o = { PL: GVC_PIPELINE, states: ['NJ'], now }
     GVC_NEARBY.find(q, entries, hits, o) { title, rows: [{ name, href, meta: [] }] } or null when there is nothing to offer
                                          hits = the listings and developments the search found [{ market, town }];
                                          o = { states: ['NJ'], have: the hrefs already on show (never repeated), max: 4 }
     GVC_NEARBY.place(q, hits, entries, states)   the towns the words mean: [{ state, town }], [] = no place
     GVC_NEARBY.miles(state, a, b)        straight-line miles between two towns' centres; 0 for the same town, null when either is unknown

   What is kept: a live line in one of the person's states that ND Pipeline has as coming (not Active, paused or closed). The section
   decides, not the line's listing date: ND Pipeline uses that column for hoped-for dates too, so a line still marked Imminent can carry
   one that has gone by (The Edge does), and its target is read from its window alone. A line linked to a development is kept only when that development is among devs, and wears its name and page; two lots
   are one row. A loose line has no page of its own, so it opens the New Dev board at its line (#line-<its id>).
   Near is NEAR_MILES in the same state. The words name a place when they end with a town's whole name ("ocean ave sea bright"), else
   when they are the start of one or two towns' names, else it is the towns of the listings found, when they are in one or two.

   TOWNS: Monmouth, Ocean and Middlesex counties' towns are the label points of the Census outlines in tools/nj-footprint/nj-towns.js
   turned into latitude and longitude (good to about a mile, so a row says "about"); a borough and a township of one name are one entry,
   the midpoint; Ocean Township is left out because two towns have the name. Florida's are the towns' published coordinates.
   A town not here is near only itself. scripts/test-nearby.js holds the table to the outlines and to published points.
   ============================================================ */
(function (global, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else global.GVC_NEARBY = factory();
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  var NEAR_MILES = 10, MAX = 4, MIN_LETTERS = 3;

  var TOWNS = {
    NJ: {
      'aberdeen': [40.435,-74.225], 'allenhurst': [40.235,-74.001], 'allentown': [40.175,-74.587], 'asbury park': [40.221,-74.007],
      'atlantic highlands': [40.409,-74.029], 'avon-by-the-sea': [40.19,-74.01], 'barnegat': [39.794,-74.359], 'barnegat light': [39.754,-74.104],
      'bay head': [40.072,-74.044], 'beach haven': [39.564,-74.242], 'beachwood': [39.923,-74.204], 'belmar': [40.178,-74.016],
      'berkeley': [39.941,-74.269], 'bradley beach': [40.2,-74.01], 'brick': [40.05,-74.117], 'brielle': [40.106,-74.058],
      'colts neck': [40.289,-74.162], 'cranbury': [40.312,-74.527], 'deal': [40.242,-73.995], 'eagleswood': [39.633,-74.277],
      'east brunswick': [40.422,-74.407], 'eatontown': [40.288,-74.055], 'edison': [40.504,-74.362], 'englishtown': [40.296,-74.358],
      'fair haven': [40.361,-74.034], 'farmingdale': [40.198,-74.168], 'freehold': [40.226,-74.29], 'harvey cedars': [39.694,-74.141],
      'hazlet': [40.426,-74.173], 'helmetta': [40.379,-74.421], 'highland park': [40.496,-74.424], 'highlands': [40.407,-73.991],
      'holmdel': [40.388,-74.172], 'howell': [40.154,-74.193], 'interlaken': [40.234,-74.016], 'island heights': [39.938,-74.138],
      'jackson': [40.096,-74.359], 'jamesburg': [40.348,-74.44], 'keansburg': [40.445,-74.127], 'keyport': [40.43,-74.2], 'lacey': [39.851,-74.258],
      'lake como': [40.169,-74.023], 'lakehurst': [40.011,-74.321], 'lakewood': [40.075,-74.199], 'lavallette': [39.963,-74.069],
      'little egg harbor': [39.543,-74.354], 'little silver': [40.337,-74.037], 'loch arbour': [40.231,-73.997], 'long beach': [39.613,-74.223],
      'long branch': [40.302,-73.989], 'manalapan': [40.258,-74.352], 'manasquan': [40.121,-74.048], 'manchester': [39.947,-74.408],
      'mantoloking': [40.038,-74.049], 'marlboro': [40.344,-74.263], 'matawan': [40.415,-74.234], 'metuchen': [40.541,-74.36],
      'middlesex': [40.573,-74.502], 'middletown': [40.392,-74.089], 'millstone': [40.214,-74.408], 'milltown': [40.451,-74.431],
      'monmouth beach': [40.335,-73.983], 'monroe': [40.304,-74.432], 'neptune': [40.215,-74.066], 'neptune city': [40.197,-74.024],
      'new brunswick': [40.486,-74.446], 'north brunswick': [40.447,-74.489], 'ocean gate': [39.925,-74.135], 'oceanport': [40.31,-74.023],
      'old bridge': [40.397,-74.317], 'perth amboy': [40.524,-74.268], 'pine beach': [39.934,-74.169], 'piscataway': [40.541,-74.463],
      'plainsboro': [40.336,-74.584], 'plumsted': [40.056,-74.49], 'point pleasant': [40.074,-74.07], 'point pleasant beach': [40.095,-74.042],
      'red bank': [40.346,-74.065], 'roosevelt': [40.217,-74.471], 'rumson': [40.365,-73.996], 'sayreville': [40.459,-74.335],
      'sea bright': [40.348,-73.976], 'sea girt': [40.132,-74.032], 'seaside heights': [39.94,-74.072], 'seaside park': [39.931,-74.074],
      'ship bottom': [39.646,-74.177], 'shrewsbury': [40.318,-74.062], 'south amboy': [40.483,-74.281], 'south brunswick': [40.376,-74.51],
      'south plainfield': [40.579,-74.412], 'south river': [40.441,-74.375], 'south toms river': [39.938,-74.203], 'spotswood': [40.396,-74.389],
      'spring lake': [40.159,-74.022], 'spring lake heights': [40.147,-74.041], 'stafford': [39.678,-74.224], 'surf city': [39.661,-74.169],
      'tinton falls': [40.237,-74.097], 'toms river': [39.984,-74.173], 'tuckerton': [39.596,-74.328], 'union beach': [40.444,-74.172],
      'upper freehold': [40.151,-74.521], 'wall': [40.169,-74.094], 'west long branch': [40.287,-74.014], 'woodbridge': [40.563,-74.292]
    },
    FL: {
      'boca raton': [26.3778, -80.1139], 'boynton beach': [26.51, -80.0867], 'deerfield beach': [26.3061, -80.1189], 'delray beach': [26.4444, -80.1097],
      'fort lauderdale': [26.1411, -80.1444], 'gulf stream': [26.495, -80.0558], 'highland beach': [26.4089, -80.0642], 'hollywood': [26.0303, -80.1564],
      'jupiter': [26.925, -80.1272], 'lake worth beach': [26.6267, -80.0589], 'lauderdale-by-the-sea': [26.1897, -80.1003], 'lighthouse point': [26.2786, -80.0892],
      'ocean ridge': [26.5281, -80.0475], 'palm beach': [26.7056, -80.0411], 'pompano beach': [26.2347, -80.1256], 'wellington': [26.6292, -80.2533],
      'west palm beach': [26.7469, -80.1311]
    }
  };
  /* names people use for a place that sits inside a town */
  var ALIASES = { NJ: { 'manahawkin': 'stafford', 'ortley beach': 'toms river', 'port monmouth': 'middletown', 'laurence harbor': 'old bridge', 'morganville': 'marlboro', 'avon': 'avon-by-the-sea', 'avon by the sea': 'avon-by-the-sea' }, FL: { 'lake worth': 'lake worth beach', 'ft lauderdale': 'fort lauderdale', 'ft. lauderdale': 'fort lauderdale' } };
  /* the state at the end of the words says nothing about the town */
  var STATE_TAIL = { NJ: / (nj|new jersey)$/, FL: / (fl|florida)$/ };

  function norm(t) { return String(t == null ? '' : t).toLowerCase().replace(/,/g, ' ').replace(/\b(township|twp|borough|boro)\b/g, ' ').replace(/\s+/g, ' ').trim(); }
  function centre(state, town) {
    var t = TOWNS[state] || {}, n = norm(town), a = (ALIASES[state] || {})[n] || n;
    return Object.prototype.hasOwnProperty.call(t, a) ? t[a] : null;
  }
  function miles(state, a, b) {
    if (!norm(a) || !norm(b)) return null;
    if (norm(a) === norm(b)) return 0;
    var p = centre(state, a), q = centre(state, b);
    if (!p || !q) return null;
    var r = Math.PI / 180, x = Math.sin((q[0] - p[0]) * r / 2), y = Math.sin((q[1] - p[1]) * r / 2);
    return 2 * 3958.8 * Math.asin(Math.sqrt(x * x + Math.cos(p[0] * r) * Math.cos(q[0] * r) * y * y));
  }

  var keyOf = function (r) { return String(r.window_start || r.window_end || r.est_listing || '9999').slice(0, 10); };

  function entries(lines, devs, o) {
    var PL = o.PL, now = o.now === undefined ? new Date() : o.now, today = PL.nyDay(now), byDev = {}, groups = [], known = {};
    (devs || []).forEach(function (d) { known[d.id] = d; });
    (lines || []).forEach(function (r) {
      if (!r || r.gone_at || o.states.indexOf(r.state) === -1 || PL.sectionKind(r.section) !== 'pipeline') return;
      if (norm(r.section) === 'active') return;   // already on the market
      if (!r.dev_project_id) { if (r.name) groups.push([r]); return; }
      if (!known[r.dev_project_id]) return;   // paused, finished, archived, or not this person's to see
      if (byDev[r.dev_project_id]) byDev[r.dev_project_id].push(r); else groups.push(byDev[r.dev_project_id] = [r]);
    });
    return groups.map(function (g) {
      g.sort(function (a, b) { return keyOf(a) < keyOf(b) ? -1 : keyOf(a) > keyOf(b) ? 1 : 0; });
      var d = g[0].dev_project_id ? known[g[0].dev_project_id] : null, homes = g.reduce(function (n, r) { return n + (+r.units > 0 ? +r.units : 0); }, 0);
      return {
        name: d ? d.name : g[0].name, href: d ? d.href : 'new-dev/#line-' + g[0].asana_gid, dev: d ? d.id : null, state: g[0].state,
        town: g.map(function (r) { return r.town; }).filter(Boolean)[0] || (d && d.town) || '',
        units: homes || (g.length > 1 ? g.length : 0), when: PL.windowWords(Object.assign({}, g[0], { listing_date: null }), today) || 'No target given',
        confirmed: g.some(function (r) { return PL.confirmed(r, now); }), key: keyOf(g[0])
      };
    });
  }

  function place(q, hits, list, states) {
    var words = norm(q), whole = null, start = [];
    if (words.length < MIN_LETTERS) return [];
    states.forEach(function (st) {
      var w = (' ' + words).replace(STATE_TAIL[st] || /$^/, '').trim(), names = {};
      Object.keys(TOWNS[st] || {}).concat(Object.keys(ALIASES[st] || {})).forEach(function (t) { names[t] = 1; });
      (list || []).forEach(function (e) { if (e.state === st && norm(e.town)) names[norm(e.town)] = 1; });
      Object.keys(names).forEach(function (t) {
        if (w === t || w.slice(-t.length - 1) === ' ' + t) { if (!whole || t.length > whole.town.length) whole = { state: st, town: t }; }
        else if (w.length >= MIN_LETTERS && t.indexOf(w) === 0) start.push({ state: st, town: t });
      });
    });
    if (whole) return [whole];
    if (start.length) return start.length <= 2 ? start : [];
    var seen = {}, at = [];
    (hits || []).forEach(function (h) {
      var k = h.market + '|' + norm(h.town);
      if (!norm(h.town) || states.indexOf(h.market) === -1 || seen[k]) return;
      seen[k] = 1; at.push({ state: h.market, town: norm(h.town) });
    });
    return at.length <= 2 ? at : [];
  }

  function find(q, list, hits, o) {
    var words = String(q || '').toLowerCase().split(/\s+/).filter(Boolean);
    if (words.join('').length < MIN_LETTERS) return null;
    var at = place(q, hits, list, o.states), have = {};
    (o.have || []).forEach(function (h) { have[h] = 1; });
    var rows = (list || []).map(function (e) {
      var hay = [e.name, e.town, e.state].join(' ').toLowerCase(), near = null;
      at.forEach(function (p) {
        var m = p.state === e.state ? miles(e.state, p.town, e.town) : null;
        if (m !== null && m <= NEAR_MILES && (near === null || m < near)) near = m;
      });
      return { e: e, said: words.every(function (w) { return hay.indexOf(w) !== -1; }), near: near };
    }).filter(function (x) { return (x.said || x.near !== null) && !(x.e.dev && have[x.e.href]); });
    if (!rows.length) return null;
    rows.sort(function (a, b) {
      var x = a.near === null ? 999 : a.near, y = b.near === null ? 999 : b.near;
      return (b.said - a.said) || (x - y) || (a.e.key < b.e.key ? -1 : a.e.key > b.e.key ? 1 : 0) || a.e.name.localeCompare(b.e.name);
    });
    return {
      title: at.length ? 'Coming to market nearby' : 'Coming to market',
      rows: rows.slice(0, o.max || MAX).map(function (x) {
        var e = x.e;
        return { name: e.name, href: e.href, meta: [
          e.town + (x.near ? (e.town ? ', ' : '') + 'about ' + Math.max(1, Math.round(x.near)) + ' mi away' : ''),
          e.units ? e.units + (e.units === 1 ? ' home' : ' homes') : '', e.when, e.confirmed ? '' : 'Not confirmed'].filter(Boolean) };
      })
    };
  }

  return { TOWNS: TOWNS, ALIASES: ALIASES, MILES: NEAR_MILES, miles: miles, entries: entries, place: place, find: find };
});
