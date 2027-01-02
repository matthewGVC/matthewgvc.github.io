/* ============================================================
   DEV PIPELINE — Jonathan's ND Pipeline lines, and where the New Dev board puts them (stage R1,
   docs/superpowers/plans/2026-12-18-0100-r1-one-pipeline.md, sections 2b and 2c).

   Pure (no page, no network): the browser takes it as a global, Node (the helper, the tests) requires it.
   The helper's daily read (helper/pipeline.js) stores one row per ND Pipeline task in dev_pipeline; this file says which
   development a line belongs to and how the board groups, words and ages the lines.

     GVC_PIPELINE.LINKS            the pipeline task's Asana gid → { slug, lot }: which development it belongs to
                                   (keyed by gid, because Jonathan spells and renames lines; a gid not here stays unlinked:
                                   no fuzzy matching, so a wrong link can never be made by the machine)
     GVC_PIPELINE.sectionKind(s)   'pipeline' | 'paused' | 'archived' for an unlinked line's ND Pipeline section
     GVC_PIPELINE.group(devs, lines, o)   the board's state groups (below)
     GVC_PIPELINE.nyDay(now)       the New York day of a moment, 'YYYY-MM-DD'
     GVC_PIPELINE.freshness(row, now)     { text, stale } "Updated Dec 2026" / "Not updated since Jul 2026"
     GVC_PIPELINE.confirmed(row, now)     false for a line nobody has touched in 60 days ("Not confirmed")
     GVC_PIPELINE.windowWords(row, today) "aiming Jan to Feb 2027", "Target passed", "Listed Oct 2026" or ''
     GVC_PIPELINE.stalled(lines, now)     { since: 'Dec 14' } when the newest read is over two days old, else null
     GVC_PIPELINE.homesWord(lines)        "House 1 · House 2" for the lots of one development's lines, else ''
     GVC_PIPELINE.stateCounts(g)          "n under way, n in the pipeline" for one state group

   group(devs, lines, o): devs are the board's development jobs ({ id, market, status: active | dormant | finished | archived }),
   lines the dev_pipeline rows, o = { order: ['NJ','FL','NYC'], first: ['FL'], sort: fn(a, b) over jobs }. Returns the states in
   order (a state with nothing is left out; "No state yet" is last, only when a line has none):
     { code, under: [{ job, lines }], pipeline: [line], paused: [{ job, lines } | { line }], finished: [...], archived: [...], listed: [job] }
   listed: o.listed as given, the developments whose every home is now a listing (D169): in no count, their lines not drawn.
   A line whose task is gone from Asana (gone_at) is never drawn. A linked line sits with its development, which sits where the
   workspace's own status puts it, whatever the line's section says. An unlinked line: Pause is paused, Closed and Graveyard are
   archived (the owner's toggle), anything else is "in the pipeline".
   ============================================================ */
(function (global, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else global.GVC_PIPELINE = factory();
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  var STALE_DAYS = 60;
  var STALL_DAYS = 2;
  function WD() { return typeof module === 'object' && module.exports && typeof require === 'function' ? require('./words.js') : window.GVC_WORDS; }   // writes every date

  /* the pipeline task's Asana gid → the development (dev_projects.slug) and the lot ('1', '2') it belongs to, from the source log's
     reconciliation. The slug comment says which line each is. Only developments the repo already names. */
  var LINKS = {
    '1212670906141693': { slug: '619-bradley' },                        // 619 Bradley
    '1209370730364550': { slug: 'casa-avenida' },                       // Casa Avenida
    '1209197618877822': { slug: 'le-reve' },                            // Le Reve
    '1211587977423407': { slug: 'peninsula-ave' },                      // Peninsula
    '1216719863305849': { slug: 'belmar' },                             // Belmar
    '1209370730364544': { slug: 'edge' },                               // The Edge
    '1216663619002323': { slug: '806-riverview-drive' },                // 806 Riverview
    '1216663619002339': { slug: '405-old-bridge-rd', lot: '1' },        // 405 Old Bridge - 1
    '1216663619002341': { slug: '405-old-bridge-rd', lot: '2' },        // 405 Old Bridge - 2
    '1216663619002346': { slug: '304-union-ln', lot: '1' },             // 304 Union - 1
    '1216663619002352': { slug: '304-union-ln', lot: '2' },             // 304 Union - 2
    '1216663619002356': { slug: '366-north-3rd-street' },               // 366 N 3rd
    '1216663619002358': { slug: '315-foreman-ave', lot: '1' },          // 315 Forman - 1 (the slug keeps the old spelling)
    '1216663619002360': { slug: '315-foreman-ave', lot: '2' },          // 315 Forman - 2
    '1213611712907112': { slug: 'amalfi' },                             // Amalfi
    '1209370730364548': { slug: 'the-lumen' },                          // Lumen
    '1209370730364542': { slug: 'westwood' }                            // Westwood
  };

  var ms = function (d) { return Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)); };
  var day = function (s) { return s && /^\d{4}-\d{2}-\d{2}/.test(String(s)) ? String(s).slice(0, 10) : null; };
  var nowMs = function (now) { return now === undefined || now === null ? Date.now() : +now; };
  var monYear = function (d) { return WD().MONTHS[+d.slice(5, 7) - 1] + ' ' + d.slice(0, 4); };
  /* the New York day of a moment (as leads.js's nyDay: the same Intl zone), so 11 pm in New York is that day, not the next UTC day */
  var NY = typeof Intl !== 'undefined' ? new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }) : null;
  var today = function (now) {
    var d = new Date(nowMs(now));
    if (!NY) return d.toISOString().slice(0, 10);
    var p = {};
    NY.formatToParts(d).forEach(function (x) { p[x.type] = x.value; });
    return p.year + '-' + p.month + '-' + p.day;
  };

  /* "Updated Dec 2026" when touched in the last 60 days, else "Not updated since Jul 2026" (stale: drawn muted) */
  function freshness(row, now) {
    var t = day(row && row.touched_at);
    if (!t) return { text: '', stale: false };
    var stale = (ms(today(now)) - ms(t)) / 864e5 > STALE_DAYS;
    return { text: (stale ? 'Not updated since ' : 'Updated ') + monYear(t), stale: stale };
  }
  function confirmed(row, now) { var t = day(row && row.touched_at); return !!t && !freshness(row, now).stale; }

  /* the line's target, in words. Past ones say so rather than show a date that has gone by */
  function windowWords(row, todayDay) {
    var l = day(row && row.listing_date);
    if (l) return 'Listed ' + monYear(l);
    var a = day(row && row.window_start), b = day(row && row.window_end);
    if (!a && !b) { a = b = day(row && row.est_listing); }
    if (!a && !b) return '';
    if ((b || a) < todayDay) return 'Target passed';
    if (a && !b) return 'aiming from ' + monYear(a);
    if (!a && b) return 'aiming by ' + monYear(b);
    if (a.slice(0, 7) === b.slice(0, 7)) return 'aiming ' + monYear(a);
    if (a.slice(0, 4) === b.slice(0, 4)) return 'aiming ' + WD().MONTHS[+a.slice(5, 7) - 1] + ' to ' + monYear(b);
    return 'aiming ' + monYear(a) + ' to ' + monYear(b);
  }

  /* the daily read has stopped: the newest read_at of the lines given (the board reads the live ones) is over two days old */
  function stalled(lines, now) {
    var newest = null;
    (lines || []).forEach(function (r) { var t = r && r.read_at ? Date.parse(r.read_at) : NaN; if (!isNaN(t) && (newest === null || t > newest)) newest = t; });
    if (newest === null || nowMs(now) - newest <= STALL_DAYS * 864e5) return null;
    var d = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(newest));
    return { since: WD().date(d) };
  }

  /* the lots a development's lines name, once each */
  function lotsOf(lines) {
    return (lines || []).map(function (r) { return r.lot; }).filter(Boolean).map(String).sort().filter(function (l, i, a) { return l !== a[i - 1]; });
  }
  /* two lines on one development: "House 1 · House 2" */
  function homesWord(lines) {
    if (!lines || lines.length < 2) return '';
    if (!lines.every(function (r) { return r.lot; })) return lines.length + ' homes';
    var lots = lotsOf(lines);   // a home may have two lines: name the homes
    return lots.length < 2 ? '' : lots.map(function (l) { return 'House ' + l; }).join(' · ');
  }

  function sectionKind(section) {
    var s = String(section || '').toLowerCase().replace(/[^a-z ]/g, ' ').trim();   // "✅ Closed", "Paused", "Closed 2027": a small rename in Asana is still the same section
    if (/^(?:on )?paused?\b/.test(s)) return 'paused';
    if (/^(?:closed|graveyard)\b/.test(s)) return 'archived';
    return 'pipeline';
  }

  var key = function (r) { return day(r.window_start) || day(r.window_end) || day(r.est_listing) || '9999'; };
  var byWindow = function (a, b) { var x = key(a), y = key(b); return x < y ? -1 : x > y ? 1 : String(a.name || '').localeCompare(String(b.name || '')); };

  function group(devs, lines, o) {
    o = o || {};
    var order = (o.order || []).slice();
    (o.first || []).slice().reverse().forEach(function (c) { var i = order.indexOf(c); if (i > 0) { order.splice(i, 1); order.unshift(c); } });
    var sort = o.sort || function () { return 0; };
    var linesOf = {}, loose = [];
    (lines || []).forEach(function (r) {
      if (!r || r.gone_at) return;
      if (r.dev_project_id) { (linesOf[r.dev_project_id] = linesOf[r.dev_project_id] || []).push(r); return; }
      loose.push(r);
    });
    var by = {};
    var at = function (code) {
      var k = code && order.indexOf(code) !== -1 ? code : '';
      return by[k] || (by[k] = { code: k || null, under: [], pipeline: [], paused: [], finished: [], archived: [], listed: [] });
    };
    (o.listed || []).forEach(function (j) { at(j.market).listed.push(j); });
    var shown = {};
    (devs || []).forEach(function (j) {
      shown[j.id] = true;
      var g = at(j.market), it = { job: j, lines: (linesOf[j.id] || []).slice().sort(function (a, b) { return String(a.lot || '').localeCompare(String(b.lot || '')); }) };
      var list = j.status === 'active' ? g.under : j.status === 'dormant' ? g.paused : j.status === 'finished' ? g.finished : g.archived;
      list.push(it);
    });
    loose.forEach(function (r) {
      var g = at(r.state), k = sectionKind(r.section);
      if (k === 'pipeline') g.pipeline.push(r); else g[k].push({ line: r });
    });
    var out = [];
    order.concat(['']).forEach(function (c) {
      var g = by[c];
      if (!g) return;
      g.under.sort(function (a, b) { return sort(a.job, b.job); });
      g.pipeline.sort(byWindow);
      var jobs = function (x) { return x.job ? 0 : 1; };
      [g.paused, g.finished, g.archived].forEach(function (l) {
        l.sort(function (a, b) { return jobs(a) - jobs(b) || (a.job && b.job ? sort(a.job, b.job) : byWindow(a.line || {}, b.line || {})); });
      });
      out.push(g);
    });
    return out;
  }

  /* "3 under way, 2 in the pipeline" (a part with nothing in it is left out) */
  function stateCounts(g) {
    var live = g.under.filter(function (it) { return !it.job.archived; }).length, p = g.pipeline.length, parts = [];
    if (live) parts.push(live + ' under way');
    if (p) parts.push(p + ' in the pipeline');
    return parts.join(', ');
  }

  return { nyDay: today, LINKS: LINKS, STALE_DAYS: STALE_DAYS, freshness: freshness, confirmed: confirmed, windowWords: windowWords, stalled: stalled,
    homesWord: homesWord, lotsOf: lotsOf, sectionKind: sectionKind, group: group, stateCounts: stateCounts };
});
