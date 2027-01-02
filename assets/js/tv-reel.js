/* ============================================================
   THE OFFICE BOARD'S RUNNING ORDER (workspace/tv/). No page, no network: the rules only, so Node can test them
   (scripts/test-tv-reel.js). assets/js/tv.js draws what this hands back.

     model(board, jobs, today)   what tv_board returned + the jobs buildJobs made of it  ->  { stages, devs, dates }
     loop(model, cur, hasPhoto)  one pass of the reel as a list of scenes; cur (the cursors) is moved on, so the
                                 next pass features the next deals and the next pages

   A deal carries only what the board may show: name, unit, place, rooms, lead agent, asking price (never at Pitch),
   its cover photo's address and its stage.
   ============================================================ */
(function (root) {
  'use strict';

  var STAGES = [
    { key: 'pitch', name: 'Pitch' },
    { key: 'prep', name: 'Prep' },
    { key: 'live', name: 'Live', label: 'Active' },   // name is the stored stage it matches; label is the word the board draws
    { key: 'offer', name: 'Accepted offer' },
    { key: 'contract', name: 'In contract' }
  ];
  // the board only lists dates still ahead (today to 13 days on), so these are the upcoming-tense words on purpose; the job pages'
  // workspace-data.js DATE_LABEL says 'Contract signed' / 'Closed' for a date that has passed, and its planned words are different again
  // As the Overview's Coming up list has it (workspace-data.js): a Closing Date ahead of today is a data error, never a plan,
  // so it is not a date to show. That also keeps "Contract closing" from sitting beside a second "Closing".
  function WS() { return typeof module === 'object' && module.exports && typeof require === 'function' ? require('./workspace-data.js') : window.GVC_WS; }
  var DATE_KEYS = { contractOn: 'Contract signing', ccOn: 'Contract closing' };

  /* how long each scene holds, in milliseconds */
  // Matt, 2026-12-14 15:18 UTC: "let each slide hold for a lot longer (like a minute each)". A stage's title slide is the turn
  // of a page, so it holds a short while; everything there is to read holds a minute.
  var TIMES = { overview: 60000, chapter: 8000, page: 60000, spotlight: 60000, poster: 60000, devs: 60000, dates: 60000 };
  var PER = { page: 9, devs: 6, dates: 4 };   // the most one page of each list holds
  var PAGES_A_LOOP = 2;                       // a stage shows at most this many pages each pass
  var MOVES = ['wipe', 'up', 'wipeR', 'up'];  // how a poster or a page arrives, in turn

  function addDays(key, n) { var d = new Date(key + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }

  /* "347 West Broadway - 6" is the building and its unit; a name with no " - " has no unit (a house) */
  /* what follows the dash is an apartment only when it reads as one: the unit we hold, a number with a letter or two, one letter, PH or TH and
     the like. A pitch is sometimes named for its owner ("18 Clay Ct - Smith"), and a person's name never goes on the office screen. */
  var UNIT = /^(\d{1,5}([\/-]\d{1,5})?[a-z]{0,2}|[a-z]\d{1,5}|[a-z]|(ph|th)([ -]?(\d{1,3}[a-z]?|[a-z]\d{1,3})|[ -][a-z])?|ph[^aeiou\W\d_]|ph[ae]|th[^aeiou\W\d_]|tha|\d{1,3}(st|nd|rd|th)? ?(fl|floor)|penthouse|townhouse|duplex|triplex|maisonette)$/i;
  function split(name, unit) {
    var s = String(name == null ? '' : name).trim(), i = s.indexOf(' - ');
    if (i === -1) return { name: s, unit: '' };
    // only the first piece: "4A - Lawson" is 4A
    var u = s.slice(i + 3).split(' - ')[0].trim(), own = String(unit == null ? '' : unit).trim();
    return { name: s.slice(0, i).trim(), unit: UNIT.test(u) || (own && own.toLowerCase() === u.toLowerCase()) ? u : '' };
  }

  function num(v) { var n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN; return isFinite(n) ? n : null; }
  function count(n, word) { return n + ' ' + word + (n === 1 ? '' : 's'); }

  /* beds and baths as the board says them: Elliman's when it has them, else ours */
  function roomsOf(p) {
    var de = p.de || {}, core = p.core || {};
    var beds = num(de.beds != null ? de.beds : core.beds), baths = num(de.baths != null ? de.baths : core.baths), out = [];
    if (beds != null) out.push(beds === 0 ? 'Studio' : count(beds, 'bed'));
    if (baths != null && baths > 0) out.push(count(baths, 'bath'));
    return out;
  }

  /* a listing's public cover photo: an https address or nothing */
  function coverOf(p) {
    var c = (p.de || {}).cover;
    return typeof c === 'string' && /^https:\/\/[^\s"'<>]+$/.test(c) ? c : '';
  }

  function dealOf(j, p, stage) {
    var core = (p && p.core) || {}, nu = split(j.name, core.unit);
    return {
      id: j.id, name: nu.name, unit: nu.unit,
      who: (j.agents && j.agents[0]) || '',
      price: stage.key === 'pitch' ? '' : (j.price || ''), rental: j.kind === 'rental' || j.type === 'rental',
      place: String(core.neighborhood || core.town || ''), placeKind: core.neighborhood ? 'Neighborhood' : core.town ? 'Town' : '',
      rooms: p ? roomsOf(p) : [],
      img: p ? coverOf(p) : ''
    };
  }

  /* what is coming in the next 14 days: open houses (the deal and the time only) and the deals' own dates */
  function datesOf(board, byId, today, clock, dayKey) {
    var end = addDays(today, 13), out = [];
    (board.events || []).forEach(function (e) {
      if (!e || !e.starts_at) return;
      var d = new Date(e.starts_at); if (isNaN(d)) return;
      var key = dayKey(d); if (key < today || key > end) return;
      out.push({ key: key, at: e.all_day ? '' : d.toISOString(), full: String(e.place || 'Open house'), what: 'Open house' + (e.all_day ? '' : ' · ' + clock(d)) });
    });
    (board.properties || []).forEach(function (p) {
      var ms = p.milestones || {}, name = null, old = WS().leftOver(p.stage, ms);   // a deal that fell through leaves its dates behind
      Object.keys(DATE_KEYS).forEach(function (k) {
        var v = ms[k], on = typeof v === 'string' ? v : v && v.on;
        on = on ? String(on).slice(0, 10) : '';
        if (!on || old[k] || on < today || on > end) return;
        if (name === null) { var j = byId[p.id]; name = j ? j.name : (p.label || ''); }
        if (!name) return;
        out.push({ key: on, at: '', full: name, what: k === 'contractOn' && p.kind === 'rental' ? 'Lease signing' : DATE_KEYS[k] });
      });
    });
    out.sort(function (a, b) { return a.key < b.key ? -1 : a.key > b.key ? 1 : a.at < b.at ? -1 : a.at > b.at ? 1 : a.full.localeCompare(b.full); });
    return out.map(function (x) {
      var d = new Date(x.key + 'T12:00:00Z'), nu = split(x.full);
      // the day block is narrow: Today, else the weekday (no Tomorrow, it would not fit)
      var dow = x.key === today ? 'Today' : new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'short' }).format(d);
      return { key: x.key, dow: dow, dnum: String(d.getUTCDate()), name: nu.name, unit: nu.unit, what: x.what };
    });
  }

  /* opts: { clock(date) -> '2:00 PM', dayKey(date) -> '2026-12-14' } in the office's time zone */
  function model(board, jobs, today, opts) {
    board = board || {}; jobs = jobs || []; opts = opts || {};
    var raw = {}; (board.properties || []).forEach(function (p) { raw[p.id] = p; });
    var byId = {}; jobs.forEach(function (j) { byId[j.id] = j; });
    var stages = STAGES.map(function (s) {
      var deals = jobs.filter(function (j) {
        // a building's units and our own purchases never show as deals; developments are their own scene. A house development's home does, once it is
        // a listing of its own (ownListing); so does one whose development isn't on the board (finished, or a possible return)
        return j.stage === s.name && j.type !== 'development' && (!j.devProjectId || j.ownListing || !byId[j.devProjectId]) && j.side !== 'buy' && !j.closed;
      }).sort(function (a, b) { return a.name.localeCompare(b.name); }).map(function (j) { return dealOf(j, raw[j.id], s); });
      return { key: s.key, name: s.name, label: s.label, deals: deals };
    });
    // each home once: a development whose every home is a listing leaves the list once each of them shows in a stage or is sold
    var shown = {}; stages.forEach(function (s) { s.deals.forEach(function (d) { shown[d.id] = true; }); });
    var over = function (id) { return !!raw[id] && (raw[id].stage === 'Sold' || raw[id].stage === 'Rented'); };
    var asHomes = function (j) { return !!j.homesListed && !!(j.homeRows || []).length && j.homeRows.every(function (ids) { return ids.some(function (id) { return shown[id] || over(id); }); }); };
    var devs = jobs.filter(function (j) { return j.type === 'development' && !j.archived && (!j.status || j.status === 'active') && !asHomes(j); })
      .sort(function (a, b) { return a.name.localeCompare(b.name); })
      .map(function (j) { return { id: j.id, name: j.name, phase: j.stage && j.stage !== 'Not tracked yet' ? j.stage : '' }; });
    var clock = opts.clock || function (d) { return new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' }).format(d); };
    var dayKey = opts.dayKey || function (d) { return d.toISOString().slice(0, 10); };
    return { stages: stages, devs: devs, dates: datesOf(board, byId, today, clock, dayKey) };
  }

  /* n things, at most `per` a page, in pages as even as they can be: 11 by 9 is 6 and 5, not 9 and 2 */
  function pages(n, per) {
    if (n <= 0) return [];
    var k = Math.ceil(n / per), size = Math.ceil(n / k), out = [];
    for (var i = 0; i < n; i += size) out.push([i, Math.min(n, i + size)]);
    return out;
  }

  /* which poster layouts a deal can carry: two of them are built on the unit, one needs a unit or a price to set large */
  function layoutsFor(d) {
    var out = ['base'];
    if (d.unit) out.push('glyph');
    if (d.unit || d.price) out.push('split');
    out.push('circle');
    // set up the edge, a long name would be the smallest thing on the slide
    if ((d.unit || d.price) && String(d.name).length <= 16) out.push('vertical');
    return out;
  }

  function newCursors() { return { feat: {}, page: {}, devs: 0, dates: 0, g: 0, p: 0 }; }

  /* one page of a list this pass, moving its cursor on */
  function onePage(list, per, at) {
    var pg = pages(list.length, per), i = pg.length ? at % pg.length : 0, r = pg[i] || [0, 0];
    return { items: list.slice(r[0], r[1]), from: r[0] + 1, to: r[1], total: list.length, next: pg.length ? (i + 1) % pg.length : 0 };
  }

  /* hasPhoto(deal): true when the deal's photo is loaded and ready to draw (tv.js knows; a test passes its own) */
  function loop(m, cur, hasPhoto) {
    hasPhoto = hasPhoto || function () { return false; };
    var out = [{ kind: 'overview', pal: 'overview', si: -1, ms: TIMES.overview, move: 'fade' }];
    m.stages.forEach(function (s, si) {
      var n = s.deals.length;
      if (!n) return;
      out.push({ kind: 'chapter', pal: s.key, si: si, label: s.label || s.name, count: n, ms: TIMES.chapter, move: 'split' });

      if (n >= 3) {
        var pg = pages(n, PER.page), at = (cur.page[s.key] || 0) % pg.length, show = Math.min(pg.length, PAGES_A_LOOP);
        for (var k = 0; k < show; k++) {
          var r = pg[(at + k) % pg.length];
          out.push({ kind: 'page', pal: s.key, si: si, label: s.label || s.name, deals: s.deals.slice(r[0], r[1]), from: r[0] + 1, to: r[1], total: n,
            ms: TIMES.page, move: MOVES[cur.g++ % MOVES.length] });
        }
        cur.page[s.key] = pg.length > PAGES_A_LOOP ? (at + show) % pg.length : 0;
      }

      var want = n <= 2 ? n : Math.min(n, s.key === 'live' ? 3 : 2), from = (cur.feat[s.key] || 0) % n;
      for (var f = 0; f < want; f++) {
        var i = (from + f) % n, d = s.deals[i], photo = !!(d.img && hasPhoto(d));
        if (photo) out.push({ kind: 'spotlight', pal: s.key, si: si, label: s.label || s.name, deal: d, i: i, n: n, ms: TIMES.spotlight, move: 'fade' });
        else {
          var lays = layoutsFor(d);
          out.push({ kind: 'poster', pal: s.key, si: si, label: s.label || s.name, deal: d, i: i, n: n, lay: lays[cur.p++ % lays.length], ms: TIMES.poster, move: MOVES[cur.g++ % MOVES.length] });
        }
      }
      cur.feat[s.key] = (from + want) % n;
    });
    if (m.devs.length) {
      var dv = onePage(m.devs, PER.devs, cur.devs); cur.devs = dv.next;
      out.push({ kind: 'devs', pal: 'devs', si: -1, label: 'Developments', items: dv.items, from: dv.from, to: dv.to, total: dv.total, ms: TIMES.devs, move: 'up' });
    }
    if (m.dates.length) {
      var dt = onePage(m.dates, PER.dates, cur.dates); cur.dates = dt.next;
      out.push({ kind: 'dates', pal: 'dates', si: -1, label: 'Next two weeks', items: dt.items, from: dt.from, to: dt.to, total: dt.total, ms: TIMES.dates, move: 'wipe' });
    }
    out.forEach(function (sc, k) { sc.at = k; });
    return out;
  }

  var api = { STAGES: STAGES, TIMES: TIMES, PER: PER, model: model, loop: loop, pages: pages, split: split, layoutsFor: layoutsFor, newCursors: newCursors };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.GVC_TV_REEL = api;
})(typeof window !== 'undefined' ? window : globalThis);
