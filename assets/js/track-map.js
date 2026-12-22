/* ============================================================
   THE TRACK RECORD'S MAP (workspace/deals/, 2026-12-22): where the deals are, drawn by us from public outlines
   (assets/js/deal-map-data.js), with no map service, no key and nothing sent anywhere.

   Pure (scripts/test-track-map.js):
     GVC_TRACK_MAP.keyOf(row)          the name an address's stored point is found by: market, street, town; never a unit.
                                       helper/deals/points.js writes by the same key
     index(data, points)               { spots: { key: { key, m, x, y, area } }, names: { m: [...] } }: each stored point and the area it is in
     placeOf(index, row)               a deal's spot, or null when its address could not be placed
     keeps(index, pick, row)           is this deal inside what was chosen on the map. pick = { area } | { spot } | { off: true } | null
     tally(index, rows, market)        { spots: [{ key, address, x, y, area, n }], areas: { name: n }, off: n }, most deals first
     tint(n, most)                     the area's shade, 0 (none) to 4

   On the page:
     mount(host, o)                    o = { data, index, market, rows, many(n), chosen, choose(pick) } → { draw(o), destroy() }
     plate(o)                          a small still map of one market, as a string: the way in when every market is shown

   NOTHING HERE KNOWS A PRICE. It counts deals and names addresses; that is the same for everyone who may open the page.
   Keyboard: the map is one stop. The arrow keys move between its places, most deals first, Enter chooses, Escape goes back; the
   "Place" list beside it does the same without the map.
   ============================================================ */
(function (global, make) {
  if (typeof module === 'object' && module.exports) module.exports = make(global, require('./address-aliases.js'), require('./places.js'));
  else global.GVC_TRACK_MAP = make(global, global.GVC_ADDR, global.GVC_PLACES);
})(typeof window !== 'undefined' ? window : globalThis, function (global, A, GP) {
  'use strict';

  var K = 1e4, MAXZOOM = 14;
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };

  /* ---------- pure ---------- */
  function townKey(t) { return String(t || '').toLowerCase().replace(/[.,]/g, ' ').replace(/\b(nj|ny|fl|township|twp|borough|boro|village)\b/g, ' ').replace(/[^a-z]/g, ''); }
  function isNewYork(t) { return /^(|newyork|newyorkcity|nyc|manhattan)$/.test(townKey(t)); }
  function keyOf(r) {
    var street = A.normalize(GP.cleanStreet(r.address));
    return street ? r.market + '|' + street + '|' + (r.market === 'NYC' && isNewYork(r.town) ? '' : townKey(r.town)) : '';
  }
  function unpack(d) { var out = [], x = 0, y = 0; for (var i = 0; i < d.length; i += 2) { x += d[i]; y += d[i + 1]; out.push([x / K, y / K]); } return out; }
  function lines(it) { return it.pts || (it.pts = it.d.map(unpack)); }
  function inside(it, x, y) {
    var on = false;
    lines(it).forEach(function (ring) { for (var i = 0, j = ring.length - 1; i < ring.length; j = i++) { var a = ring[i], b = ring[j]; if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) on = !on; } });
    return on;
  }
  function box(it) {
    if (it.box) return it.box;
    var b = [Infinity, Infinity, -Infinity, -Infinity];
    lines(it).forEach(function (r) { r.forEach(function (p) { b[0] = Math.min(b[0], p[0]); b[1] = Math.min(b[1], p[1]); b[2] = Math.max(b[2], p[0]); b[3] = Math.max(b[3], p[1]); }); });
    return (it.box = b);
  }
  function areaAt(data, m, x, y) {
    var L = data[m] ? data[m].areas : [], hit = null, near = null, best = .004;   // on a pier or a simplified edge: the nearest outline within about 400 metres
    L.forEach(function (it) {
      var b = box(it);
      if (hit || x < b[0] - best || x > b[2] + best || y < b[1] - best || y > b[3] + best) return;
      if (inside(it, x, y)) { hit = it; return; }
      lines(it).forEach(function (r) { r.forEach(function (p) { var d = Math.hypot((p[0] - x) * .76, p[1] - y); if (d < best) { best = d; near = it; } }); });
    });
    return hit || near;
  }
  function index(data, points) {
    var spots = {};
    (points || []).forEach(function (p) {
      var m = String(p.key || '').split('|')[0], x = Number(p.lng), y = Number(p.lat);
      if (!data[m] || !isFinite(x) || !isFinite(y) || p.lng === null || p.lat === null) return;
      var a = areaAt(data, m, x, y);
      spots[p.key] = { key: p.key, m: m, x: x, y: y, area: a ? a.n + (a.b ? ', ' + a.b : '') : '' };
    });
    return { spots: spots };
  }
  function placeOf(ix, r) { return (ix && ix.spots[keyOf(r)]) || null; }
  function keeps(ix, pick, r) {
    if (!pick) return true;
    var s = placeOf(ix, r);
    return pick.off ? !s : !s ? false : pick.spot ? s.key === pick.spot : s.area === pick.area;
  }
  function tally(ix, rows, market) {
    var by = {}, areas = {}, off = 0;
    (rows || []).forEach(function (r) {
      if (market && r.market !== market) return;
      var s = placeOf(ix, r);
      if (!s) { off++; return; }
      var t = by[s.key] || (by[s.key] = { key: s.key, x: s.x, y: s.y, area: s.area, address: '', n: 0 }), a = GP.cleanStreet(r.address);
      t.n++; if (a.length > t.address.length) t.address = a;   // spelled two ways: the fuller one
      if (s.area) areas[s.area] = (areas[s.area] || 0) + 1;
    });
    var list = Object.keys(by).map(function (k) { return by[k]; }).sort(function (a, b) { return b.n - a.n || a.address.localeCompare(b.address, 'en', { numeric: true }); });
    return { spots: list, areas: areas, off: off };
  }
  function ranked(areas) { return Object.keys(areas).sort(function (a, b) { return areas[b] - areas[a] || a.localeCompare(b); }); }
  function tint(n, most) { return !n ? 0 : n >= most * .6 && n > 3 ? 4 : n >= most * .3 && n > 2 ? 3 : n >= most * .1 && n > 1 ? 2 : 1; }

  /* ---------- drawing ---------- */
  /* lng, lat → the page: straight, true to shape at that latitude, and turned (New York's avenues run across a wide page, up a phone) */
  function projector(D, turn) {
    var h = D.home, cx = (h[0] + h[2]) / 2, cy = (h[1] + h[3]) / 2, k = Math.cos(cy * Math.PI / 180), t = turn * Math.PI / 180, c = Math.cos(t), s = Math.sin(t);
    return function (x, y) { var a = (x - cx) * k * 1000, b = -(y - cy) * 1000; return [a * c - b * s, a * s + b * c]; };
  }
  function path(P, it, close) { return lines(it).map(function (r) { return 'M' + r.map(function (p) { var q = P(p[0], p[1]); return q[0].toFixed(2) + ' ' + q[1].toFixed(2); }).join('L') + (close ? 'Z' : ''); }).join(''); }
  function bounds(P, pts) {
    var b = [Infinity, Infinity, -Infinity, -Infinity];
    pts.forEach(function (p) { var q = P(p[0], p[1]); b[0] = Math.min(b[0], q[0]); b[1] = Math.min(b[1], q[1]); b[2] = Math.max(b[2], q[0]); b[3] = Math.max(b[3], q[1]); });
    return b;
  }
  function fit(b, w, h, pad) {   // a box → { k, x, y }: page = point * k + x, y
    var k = Math.min((w - 2 * pad) / Math.max(b[2] - b[0], .4), (h - 2 * pad) / Math.max(b[3] - b[1], .4));
    return { k: k, x: w / 2 - k * (b[0] + b[2]) / 2, y: h / 2 - k * (b[1] + b[3]) / 2 };
  }
  function shapes(D, P, T, most, pick) {
    return D.back.map(function (it) { return '<path class="tm-back" d="' + path(P, it, true) + '"/>'; }).join('') +
      D.areas.map(function (it, i) { var n = it.n + (it.b ? ', ' + it.b : ''), c = T.areas[n] || 0; return '<path class="tm-area tm-t' + tint(c, most) + '"' + (c ? ' data-a="' + i + '"' : '') + ' d="' + path(P, it, true) + '"/>'; }).join('') +
      D.parks.map(function (it) { return '<path class="tm-park" d="' + path(P, it, true) + '"/>'; }).join('') +
      D.streets.map(function (it) { return '<path class="tm-street" d="' + path(P, it, false) + '"/>'; }).join('') +
      D.areas.filter(function (it) { return pick && pick.area === it.n + (it.b ? ', ' + it.b : ''); }).map(function (it) { return '<path class="tm-ring" d="' + path(P, it, true) + '"/>'; }).join('');   // last, so no neighbour covers its edge
  }
  function most(T) { return ranked(T.areas).reduce(function (m, a) { return Math.max(m, T.areas[a]); }, 0); }
  function turnFor(D, w) { return !D.turn ? 0 : w >= 640 ? D.turn : D.turn - 90; }
  /* what the whole map shows: New York its own frame; elsewhere where nine in ten of the sales are (the corners button shows the rest), never closer than about five miles */
  function frame(P, D, T) {
    var H = D.home; if (D.turn) return homeBox(P);
    var b = T.spots.length ? middling(T.spots.map(function (s) { return P(s.x, s.y); })) : bounds(P, [[H[0], H[1]], [H[2], H[3]]]), add = function (i) { var short = 80 - (b[i + 2] - b[i]); if (short > 0) { b[i] -= short / 2; b[i + 2] += short / 2; } };
    add(0); add(1); return b;
  }
  function middling(q) {
    var cut = q.length < 10 ? 0 : Math.floor(q.length * .05), one = function (i) { var l = q.map(function (p) { return p[i]; }).sort(function (a, b) { return a - b; }); return [l[cut], l[l.length - 1 - cut]]; }, x = one(0), y = one(1);
    return [x[0], y[0], x[1], y[1]];
  }
  /* the water and the park, so the map reads the right way round at a glance */
  var MARKS = { NYC: [['Central Park', -73.9656, 40.7826], ['Hudson River', -74.0135, 40.7475], ['East River', -73.9695, 40.7365]] };
  function marks(m, at, room) {
    return (MARKS[m] || []).map(function (k) { var q = at(k[1], k[2]); return room(q[0], q[1], k[0].length * 6.6 + 8, 16) ? '<text class="tm-mark" x="' + q[0].toFixed(1) + '" y="' + (q[1] + 4).toFixed(1) + '">' + k[0] + '</text>' : ''; }).join('');
  }

  /* one market, small and still; its dots are every placed address */
  function plate(o) {
    var D = o.data[o.market], w = o.w, h = o.h, T = tally(o.index, o.rows, o.market), P = projector(D, turnFor(D, w > h * 1.5 ? 640 : 0));
    var v = fit(frame(P, D, T), w, h, D.turn ? 4 : 18);
    return '<svg class="tm-svg" viewBox="0 0 ' + w + ' ' + h + '" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false"><g transform="translate(' + v.x.toFixed(2) + ' ' + v.y.toFixed(2) + ') scale(' + v.k.toFixed(4) + ')">' + shapes(D, P, T, most(T)) + '</g>' +
      T.spots.map(function (s) { var q = P(s.x, s.y); return '<circle class="tm-dot" cx="' + (q[0] * v.k + v.x).toFixed(1) + '" cy="' + (q[1] * v.k + v.y).toFixed(1) + '" r="' + (1.6 + Math.sqrt(s.n) * .7).toFixed(1) + '"/>'; }).join('') +
      marks(o.market, function (x, y) { var q = P(x, y); return [q[0] * v.k + v.x, q[1] * v.k + v.y]; }, function (x, y, tw) { return x - tw / 2 > 2 && x + tw / 2 < w - 2 && y > 10 && y < h - 6; }) + '</svg>';
  }
  /* New York is framed by Manhattan up to 125th Street, which a turned box cannot say */
  function homeBox(P) { return bounds(P, [[-74.017, 40.703], [-73.971, 40.71], [-74.009, 40.752], [-73.936, 40.776], [-73.96, 40.818], [-73.929, 40.803]]); }

  function mount(host, first) {
    var o = first, svg, layer, over, note, w = 0, h = 0, P, D, T, view, full, home, items = [], cur = -1, timer = 0, down = {}, moved = false, dead = false;
    var still = global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var ns = 'http://www.w3.org/2000/svg';
    host.innerHTML = '<div class="tm-frame"><svg class="tm-svg tm-live" tabindex="0" role="application" aria-roledescription="map"><g class="tm-land"></g><g class="tm-over"></g></svg>' +
      '<div class="tm-zoom"><button type="button" data-z="in" aria-label="Zoom in"><i class="ph ph-plus" aria-hidden="true"></i></button><button type="button" data-z="out" aria-label="Zoom out"><i class="ph ph-minus" aria-hidden="true"></i></button><button type="button" data-z="home" aria-label="Show the whole map"><i class="ph ph-corners-out" aria-hidden="true"></i></button></div>' +
      '<p class="tm-north" aria-hidden="true"></p></div><p class="sr" role="status"></p>';
    svg = host.querySelector('svg'); layer = svg.querySelector('.tm-land'); over = svg.querySelector('.tm-over'); note = host.querySelector('[role="status"]');

    function size() { if (w && !host.clientWidth) return; w = Math.max(280, Math.round(host.clientWidth)); h = w >= 700 ? Math.round(Math.min(440, Math.max(340, w * .42))) : w >= 480 ? 440 : Math.round(Math.min(460, w * 1.2)); }
    function build() {
      D = o.data[o.market]; T = tally(o.index, o.rows, o.market); P = projector(D, turnFor(D, w));
      svg.setAttribute('viewBox', '0 0 ' + w + ' ' + h); svg.style.height = h + 'px';
      layer.innerHTML = shapes(D, P, T, most(T), o.chosen);
      var H = D.home; home = fit(frame(P, D, T), w, h, D.turn ? 14 : 40);
      full = T.spots.length ? fit(bounds(P, T.spots.map(function (s) { return [s.x, s.y]; }).concat([[H[0], H[1]], [H[2], H[3]]])), w, h, 24) : home;
      host.querySelector('.tm-north').innerHTML = '<span data-raw style="transform:rotate(' + turnFor(D, w) + 'deg)">\u2191</span> North';
      svg.setAttribute('aria-label', 'Map of ' + o.name + '. ' + ranked(T.areas).slice(0, 3).map(function (a) { return a + ', ' + o.many(T.areas[a]); }).join('; ') + '. Use the arrow keys to move between places and Enter to choose one.');
    }
    function target() {
      var c = o.chosen, it, s;
      if (c && c.spot && (s = T.spots.filter(function (x) { return x.key === c.spot; })[0])) { var q = P(s.x, s.y), k = Math.max(view ? view.k : 0, home.k * 5); return { k: k, x: w / 2 - q[0] * k, y: h / 2 - q[1] * k }; }
      if (c && c.area && (it = areaNamed(c.area))) return fit(bounds(P, [].concat.apply([], lines(it))), w, h, 28);
      return home;
    }
    function areaNamed(n) { return D.areas.filter(function (it) { return it.n + (it.b ? ', ' + it.b : '') === n; })[0]; }
    function go(to) {
      global.cancelAnimationFrame(timer);
      if (still || !view) { view = to; paint(); return; }
      var a = view, t0 = null;
      timer = global.requestAnimationFrame(function step(t) {
        if (dead) return;
        if (t0 === null) t0 = t;
        var p = Math.min(1, (t - t0) / 420), e = 1 - Math.pow(1 - p, 3), k = a.k * Math.pow(to.k / a.k, e), f = to.k === a.k ? e : (k - a.k) / (to.k - a.k);
        view = { k: k, x: a.x + (to.x - a.x) * f, y: a.y + (to.y - a.y) * f };
        paint(p < 1);
        if (p < 1) timer = global.requestAnimationFrame(step);
      });
    }
    /* the outlines only move; names and dots are set again at their own size, so they never grow or blur */
    function paint(moving) {
      layer.setAttribute('transform', 'translate(' + view.x.toFixed(2) + ' ' + view.y.toFixed(2) + ') scale(' + view.k.toFixed(4) + ')');
      svg.classList.toggle('tm-near', view.k > home.k * 2.2);
      var near = view.k > home.k * 2.2, taken = [[w - 68, h - 156, w, h], [0, h - 34, 84, h]], html = '', c = o.chosen, at = function (x, y) { var q = P(x, y); return [q[0] * view.k + view.x, q[1] * view.k + view.y]; };
      var room = function (x, y, tw, th) { var b = [x - tw / 2, y - th / 2, x + tw / 2, y + th / 2]; if (b[0] < 2 || b[2] > w - 2 || b[1] < 2 || b[3] > h - 2 || taken.some(function (t) { return b[0] < t[2] && b[2] > t[0] && b[1] < t[3] && b[3] > t[1]; })) return false; taken.push(b); return true; };
      items = [];
      var grow = near ? 3.4 : 1.1, dots = '', names = '';
      if (!moving) names += marks(o.market, at, room);
      var seen = T.spots.map(function (s) { var q = at(s.x, s.y); return { s: s, q: q, r: grow + Math.sqrt(s.n) * (near ? 2 : .8) }; });
      if (near && !moving) seen.forEach(function (d) { taken.push([d.q[0] - d.r, d.q[1] - d.r, d.q[0] + d.r, d.q[1] + d.r]); });   // no name is printed over a dot
      var label = function (d, y, on) { names += '<text class="tm-addr' + (on ? ' on' : '') + '" data-raw x="' + d.q[0].toFixed(1) + '" y="' + y.toFixed(1) + '">' + esc(d.s.address) + '</text>'; };
      seen.sort(function (a, b) { return !c || !c.spot ? 0 : (a.s.key === c.spot ? 1 : 0) - (b.s.key === c.spot ? 1 : 0); });   // the chosen one is drawn last, on top
      if (near && !moving && c && c.spot) { var mine = seen[seen.length - 1]; if (mine && mine.s.key === c.spot) { var half = mine.s.address.length * 3.4 + 6; taken.push([mine.q[0] - half, mine.q[1] - mine.r - 18, mine.q[0] + half, mine.q[1] - mine.r - 2]); label(mine, mine.q[1] - mine.r - 5, true); } }
      seen.forEach(function (d) {
        var s = d.s, r = d.r;
        var q = d.q, out = q[0] < -20 || q[1] < -20 || q[0] > w + 20 || q[1] > h + 20, on = c && c.spot === s.key;
        if (out) return;
        dots += (near ? '<circle class="tm-hit" data-s="' + esc(s.key) + '" cx="' + q[0].toFixed(1) + '" cy="' + q[1].toFixed(1) + '" r="20"/>' : '') + '<circle class="tm-dot' + (on ? ' on' : '') + (c && c.area && s.area !== c.area ? ' dim' : '') + '" cx="' + q[0].toFixed(1) + '" cy="' + q[1].toFixed(1) + '" r="' + r.toFixed(1) + '"/>';
        if (near) items.push({ spot: s.key, name: s.address, x: q[0], y: q[1], r: Math.max(r + 5, 9), say: s.address + ', ' + o.many(s.n) });
        if (near && !moving && !on && (!c || !c.area || s.area === c.area)) { var tw = s.address.length * 6.4 + 10; if (room(q[0], q[1] - r - 9, tw, 14)) label(d, q[1] - r - 5); else if (room(q[0], q[1] + r + 9, tw, 14)) label(d, q[1] + r + 13); }
      });
      if (!near) ranked(T.areas).forEach(function (n) {
        var it = areaNamed(n); if (!it) return;
        var m = middle(it), q = at(m[0], m[1]); if (q[0] < 0 || q[1] < 0 || q[0] > w || q[1] > h) return;
        items.push({ area: n, x: q[0], y: q[1], r: 16, say: n + ', ' + o.many(T.areas[n]) });
        var word = it.n;
        if (!moving && room(q[0], q[1], Math.max(word.length * 6.7, 20) + 6, 30)) names += '<g class="tm-name" data-raw><text x="' + q[0].toFixed(1) + '" y="' + (q[1] - 2).toFixed(1) + '">' + esc(word) + '</text><text class="n" x="' + q[0].toFixed(1) + '" y="' + (q[1] + 12).toFixed(1) + '">' + T.areas[n] + '</text></g>';
      });
      var f = cur >= 0 && items[cur];
      over.innerHTML = dots + names + (f && global.document.activeElement === svg ? '<circle class="tm-focus" cx="' + f.x.toFixed(1) + '" cy="' + f.y.toFixed(1) + '" r="' + f.r + '"/>' + (f.name ? '<text class="tm-addr on" data-raw x="' + f.x.toFixed(1) + '" y="' + (f.y - f.r - 5).toFixed(1) + '">' + esc(f.name) + '</text>' : '') : '');
    }
    function middle(it) {   // the middle of its largest outline, by area
      if (it.mid) return it.mid;
      var best = 0;
      lines(it).forEach(function (r) { var a = 0, x = 0, y = 0; for (var i = 0, j = r.length - 1; i < r.length; j = i++) { var c = r[j][0] * r[i][1] - r[i][0] * r[j][1]; a += c; x += (r[j][0] + r[i][0]) * c; y += (r[j][1] + r[i][1]) * c; } if (Math.abs(a) > best) { best = Math.abs(a); it.mid = [x / (3 * a), y / (3 * a)]; } });
      return it.mid;
    }
    function zoom(f, x, y) { var k = Math.max(Math.min(full.k, home.k) * .9, Math.min(home.k * MAXZOOM, view.k * f)), g = k / view.k; x = x === undefined ? w / 2 : x; y = y === undefined ? h / 2 : y; return { k: k, x: x - (x - view.x) * g, y: y - (y - view.y) * g }; }
    function same(a, b) { return !!a && !!b && a.area === b.area && a.spot === b.spot; }
    function choose(p) { o.choose(same(p, o.chosen) ? null : p); }
    function point(e) { var b = svg.getBoundingClientRect(); return [(e.clientX - b.left) * w / b.width, (e.clientY - b.top) * h / b.height]; }

    svg.addEventListener('click', function (e) {
      if (moved) { moved = false; return; }
      var t = e.target, s = t.getAttribute('data-s'), a = t.getAttribute('data-a');
      if (s) {   // the areas to press overlap where dots are close: the nearest dot is the one meant
        var p = point(e), best = Infinity;
        svg.querySelectorAll('.tm-hit').forEach(function (x) { var d = Math.pow(x.getAttribute('cx') - p[0], 2) + Math.pow(x.getAttribute('cy') - p[1], 2); if (d < best) { best = d; s = x.getAttribute('data-s'); } });
        choose({ spot: s });
      } else if (a !== null) { var it = D.areas[Number(a)]; choose({ area: it.n + (it.b ? ', ' + it.b : '') }); }
    });
    svg.addEventListener('pointerdown', function (e) { down[e.pointerId] = point(e); moved = false; });
    svg.addEventListener('pointermove', function (e) {
      var was = down[e.pointerId]; if (!was) return;
      var p = point(e), ids = Object.keys(down);
      if (ids.length === 2) {
        var q = down[ids[0] === String(e.pointerId) ? ids[1] : ids[0]], f = Math.hypot(p[0] - q[0], p[1] - q[1]) / Math.max(1, Math.hypot(was[0] - q[0], was[1] - q[1]));
        view = zoom(f, (p[0] + q[0]) / 2, (p[1] + q[1]) / 2);
      } else if (moved || Math.hypot(p[0] - was[0], p[1] - was[1]) > 5) { global.cancelAnimationFrame(timer); view = { k: view.k, x: view.x + p[0] - was[0], y: view.y + p[1] - was[1] }; } else return;
      if (!moved) { try { svg.setPointerCapture(e.pointerId); } catch (x) { /* it ended */ } }
      moved = true; down[e.pointerId] = p; paint(true);
    });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(function (n) { svg.addEventListener(n, function (e) { if (!down[e.pointerId]) return; delete down[e.pointerId]; if (moved) paint(); }); });
    svg.addEventListener('wheel', function (e) { if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); var p = point(e); view = zoom(Math.exp(-e.deltaY * .004), p[0], p[1]); paint(); }, { passive: false });
    svg.addEventListener('keydown', function (e) {
      if (e.ctrlKey || e.metaKey || e.altKey) return;   // the browser's own: Back, zoom the page
      var k = e.key, step = k === 'ArrowRight' || k === 'ArrowDown' ? 1 : k === 'ArrowLeft' || k === 'ArrowUp' ? -1 : 0;
      if (step && items.length) { cur = (cur + step + items.length) % items.length; note.textContent = items[cur].say; paint(); }
      else if ((k === 'Enter' || k === ' ') && cur >= 0 && items[cur]) { var it = items[cur]; cur = -1; choose(it.spot ? { spot: it.spot } : { area: it.area }); }
      else if (k === 'Escape' && o.chosen) o.choose(null);
      else if (k === '+' || k === '=') go(zoom(1.7)); else if (k === '-') go(zoom(1 / 1.7)); else return;
      e.preventDefault();
    });
    svg.addEventListener('focus', function () { if (cur >= 0) paint(); });   // a press focuses the map first: drawing it again there would lose the click
    svg.addEventListener('blur', function () { cur = -1; paint(); });
    host.querySelector('.tm-zoom').addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b) return;
      var z = b.getAttribute('data-z');
      if (z === 'home') { if (o.chosen) o.choose(null); else go(Math.abs(view.k - home.k) < .001 && full.k < home.k ? full : home); } else go(zoom(z === 'in' ? 1.8 : 1 / 1.8));
    });
    var seen = global.ResizeObserver ? new global.ResizeObserver(function () { var had = w; size(); if (!dead && w !== had) { build(); view = null; go(target()); } }) : null;
    size(); build(); view = home; if (o.chosen) { view = null; view = target(); } paint();
    if (seen) seen.observe(host);
    return {
      draw: function (next) { var was = o, rest = !o.chosen && Math.abs(view.k - home.k) + Math.abs(view.x - home.x) + Math.abs(view.y - home.y) < .01;   // rest: standing at the whole map, so it goes on doing so when what is shown changes its frame
        o = Object.assign({}, o, next); if (o.market !== was.market) { cur = -1; build(); view = null; } else build(); if (rest || o.market !== was.market || !(same(o.chosen, was.chosen) || (!o.chosen && !was.chosen))) go(target()); else paint(); },
      destroy: function () { dead = true; global.cancelAnimationFrame(timer); if (seen) seen.disconnect(); }
    };
  }

  return { keyOf: keyOf, townKey: townKey, isNewYork: isNewYork, index: index, placeOf: placeOf, keeps: keeps, tally: tally, ranked: ranked, tint: tint, plate: plate, mount: mount };
});
