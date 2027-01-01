/* ============================================================
   THE OFFICE BOARD: /workspace/tv/?NYC, ?NJ or ?FL.

   One full-screen board per office, made to be left on a TV. It signs in once with the office's TV login (the
   shared sign-in box; the session is kept like everywhere else) and reads the one thing that login may read,
   tv_board(p_market). What it shows is a reel: full-screen scenes, one after another, over a footer that stays.
     - the overview (five counts), then for each stage that has deals: its chapter, its page of cards, and a few
       deals one at a time (a deal with a photo beside its photo, the others as a poster in type);
     - the developments and their phase; the next 14 days (open houses, contract signings, contract closings, closings).
   assets/js/tv-reel.js decides the order (and is tested in Node); this file reads, draws and keeps time.

   It draws only a deal's name, unit, neighborhood or town, beds and baths, lead agent, asking price, cover photo,
   stage and dates. Nothing else the board returns is read, so nothing else can reach the screen.

   Cost: one read every 10 minutes per screen, one at a time, none while the tab is hidden. Photos come
   from Elliman's servers, once each. It keeps the last board (the clock becomes "Last updated ...") when the
   connection is lost. Nothing on it is clickable once it is running (a login that cannot show the board gets one
   Sign in button, and only then).
   ============================================================ */
(function () {
  'use strict';

  var P = window.GVC_PROPS, W = window.GVC_WS, M = window.GVC_MARKETS, REEL = window.GVC_TV_REEL;
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };

  var REFRESH_MS = 10 * 60 * 1000;   // the regular re-read
  var WAIT_MS = 30 * 1000;           // the retry while there is no board to show yet
  var RETRY_MS = 60 * 1000;          // the retry while the connection is down and the last board is kept up
  var HINT_KEY = 'gvc.tv.hint';
  var PHOTOS_MAX = 24, PHOTOS_AT_ONCE = 3, PHOTO_WAIT_MS = 20000, PHOTO_RETRY_MS = 60 * 60 * 1000;
  var WIDE = 1200, CARD = 480;       // the narrowest photo a spotlight and a card will take
  var FLOOR = 1.5;                   // the smallest type on the board, in u

  var market = null, tz = 'America/New_York';
  var board = null;           // the last tv_board answer
  var updatedAt = null;       // when it was read
  var offline = false;
  var denied = false;         // signed in, but not as a TV login: the board refuses it
  var timer = null;           // the one pending re-read; there is never more than one
  var busy = false;           // a read is on its way
  var held = false;           // a read came due while the tab was hidden

  /* ---------------- the market, from the link ---------------- */

  function marketOf(search) {
    var m = String(search || '').match(/[A-Za-z]+/g) || [];
    for (var i = 0; i < m.length; i++) { var c = m[i].toUpperCase(); if (M.CODES.indexOf(c) !== -1) return c; }
    return null;
  }

  function say(text, button, onClick) {
    stop();
    $('tv').hidden = true;
    $('sayText').textContent = text;
    var old = $('say').querySelector('button'); if (old) old.remove();
    if (button) {
      var b = document.createElement('button'); b.type = 'button'; b.className = 'btn'; b.textContent = button;
      b.addEventListener('click', onClick); $('sayText').parentNode.appendChild(b);
    }
    $('say').hidden = false;
  }

  /* ---------------- times, in the office's own time zone ---------------- */

  function dayKey(d) { return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d); }
  function clock(d) { return new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' }).format(d); }
  function longDay(d) { return new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'long', month: 'long', day: 'numeric' }).format(d); }

  /* ---------------- reading the board ---------------- */

  function read() {
    return P.call('/rest/v1/rpc/tv_board', { method: 'POST', body: JSON.stringify({ p_market: market }) }).then(function (b) {
      if (!b || typeof b !== 'object') throw new Error('The board came back empty.');
      board = b; updatedAt = new Date(); offline = false; denied = false;
    });
  }

  /* the database says this account may not read the board (a 403, Postgres 42501) */
  function refused(err) { return !!err && (err.status === 403 || /not allowed|permission denied|42501/i.test(String(err.message || ''))); }

  function again(ms) { clearTimeout(timer); timer = setTimeout(load, ms); }

  /* the one way a read starts: never while one is on its way, never while the tab is hidden (it is picked up when the tab is shown) */
  function load() {
    clearTimeout(timer); timer = null;
    if (busy) return;
    if (document.hidden) { held = true; return; }
    held = false; busy = true;
    return read().catch(function (err) {
      if (refused(err)) { denied = true; return; }
      // signed out (the refresh failed): ask once more; any other trouble keeps the board that is up
      if (!P.signedIn()) return P.askSignIn('Sign in with the office login to show the board.', { password: true }).then(function (ok) { if (ok) return read(); offline = true; });
      offline = true;
    }).catch(function (err) { if (refused(err)) denied = true; else offline = true; }).then(function () {
      busy = false;
      if (denied) {
        // no retry: it would be refused again. The one button signs out and asks for the office login.
        board = null;
        say("This sign-in can't show the board.", 'Sign in', function () {
          say('Signing out');
          P.signOut().then(function (heard) {
            if (heard) return go();
            say(P.UNHEARD + ' Sign in tries once more.', 'Sign in', function () { say('Signing out'); P.endRest().then(go, go); });
          });
        });
        return;
      }
      if (!board) { say('Waiting for the connection'); again(WAIT_MS); return; }
      // whatever a strange board does to the drawing, the next read is always booked
      try { onBoard(); } catch (e) { console.error(e); }
      again(offline ? RETRY_MS : REFRESH_MS);
    });
  }

  /* ---------------- the model: what the reel is made from ---------------- */

  var mdl = null;

  function remodel() {
    var now = new Date(), today = dayKey(now);
    var jobs = W.buildJobs({ properties: board.properties || [], pitches: board.pitches || [], devProjects: board.devProjects || [] }, today);
    mdl = REEL.model(board, jobs, today, { clock: clock, dayKey: dayKey });
  }

  /* ---------------- photos: fetched once each, in the background; nothing ever waits for one ---------------- */

  var photos = {};   // address -> { st: 'load' | 'ok' | 'bad', w: its width, at: when it settled, im: the decoded picture }

  var lining = [], fetching = 0;   // photos waiting their turn; how many are on their way (PHOTOS_AT_ONCE at most)

  function fetchPhoto(u) {
    lining.push(photos[u] = { u: u, st: 'load', w: 0, at: Date.now(), im: null });
    pump();
  }
  function pump() {
    while (fetching < PHOTOS_AT_ONCE && lining.length) {
      var ph = lining.shift();
      if (photos[ph.u] === ph) fetchNow(ph);   // not dropped from the board while it waited
    }
  }
  function fetchNow(ph) {
    var im = ph.im = new Image(), over = false;
    var t = setTimeout(function () { settle(false); }, PHOTO_WAIT_MS);
    function settle(ok) {
      if (over) return;
      over = true; clearTimeout(t); fetching--;
      ph.st = ok && im.naturalWidth ? 'ok' : 'bad'; ph.w = ph.st === 'ok' ? im.naturalWidth : 0; ph.at = Date.now();
      if (ph.st === 'bad') { ph.im = null; im.onload = im.onerror = null; im.removeAttribute('src'); }
      pump();
    }
    fetching++;
    im.referrerPolicy = 'no-referrer'; im.decoding = 'async'; im.alt = '';
    im.onload = function () { (im.decode ? im.decode() : Promise.resolve()).then(function () { settle(true); }, function () { settle(true); }); };
    im.onerror = function () { settle(false); };
    im.src = ph.u;
  }

  /* keep the photos of the deals on the board (at most PHOTOS_MAX), drop the rest, try a failed one again after an hour */
  function syncPhotos() {
    var want = {}, n = 0;
    // Live first, then In contract and back: the stages that have photos are served before the limit is reached
    mdl.stages.slice().reverse().sort(function (a, b) { return (b.key === 'live') - (a.key === 'live'); }).forEach(function (s) { s.deals.forEach(function (d) { if (d.img && !want[d.img] && n < PHOTOS_MAX) { want[d.img] = true; n++; } }); });
    Object.keys(photos).forEach(function (u) { if (!want[u]) delete photos[u]; });
    Object.keys(want).forEach(function (u) {
      var ph = photos[u];
      if (!ph || (ph.st === 'bad' && Date.now() - ph.at > PHOTO_RETRY_MS)) fetchPhoto(u);
    });
  }

  function photoOf(d, min) { var ph = d.img && photos[d.img]; return ph && ph.st === 'ok' && ph.w >= min ? ph : null; }

  /* ---------------- type, fitted to the frame ---------------- */

  var U = function (n) { return 'calc(var(--u)*' + (Math.round(n * 100) / 100) + ')'; };
  var seenN = 0;   // how many widths are kept: the list starts over past 3,000, so days of new names cannot pile up
  var seen = {};   // the width of a string in a class, in em; emptied when the web fonts arrive

  function ratio(text, cls) {
    var k = cls + '|' + text;
    if (!(k in seen)) { if (++seenN > 3000) { seen = {}; seenN = 1; } var p = $('probe'); p.className = 'probe ' + cls; p.textContent = text; seen[k] = Math.max(.01, p.getBoundingClientRect().width / 100); }
    return seen[k];
  }
  function fit(text, cls, w, max) { return Math.max(FLOOR, Math.min(max, w / ratio(text, cls))); }

  /* break into up to three lines, whichever way sets the type largest inside w by h */
  function fitLines(text, cls, w, h, max, lh, minLen) {
    var words = String(text).split(' ').filter(Boolean), best = null;
    if (words.length > 8) words = words.slice(0, 7).concat(words.slice(7).join(' '));   // a very long name keeps every word: the tail stays together
    var n = words.length;
    if (!n) return { lines: [''], size: FLOOR };
    for (var m = 0; m < (1 << (n - 1)); m++) {
      var lines = [], cur = words[0];
      for (var i = 1; i < n; i++) { if (m & (1 << (i - 1))) { lines.push(cur); cur = words[i]; } else cur += ' ' + words[i]; }
      lines.push(cur);
      if (lines.length > 3 || (lines.length > 1 && lines.some(function (l) { return l.length < (minLen || 3); }))) continue;
      var widest = Math.max.apply(null, lines.map(function (l) { return ratio(l, cls); }));
      var size = Math.min(max, w / widest, h / ((lines.length - 1) * lh + .72));
      if (!best || size > best.size + .01 || (Math.abs(size - best.size) <= .01 && lines.length < best.lines.length)) best = { lines: lines, size: size };
    }
    if (!best) best = { lines: [words.join(' ')], size: Math.min(max, w / ratio(words.join(' '), cls)) };
    best.size = Math.max(FLOOR, best.size);
    return best;
  }
  /* leading for stacked display lines: outlined type needs more air, or its strokes cross */
  function lhOf(serif) { return / out/.test(serif) ? 1 : .92; }
  function lines(f, d0, step) {
    return f.lines.map(function (l, i) { return '<span class="ln r" style="--d:' + (d0 + i * step).toFixed(2) + 's">' + esc(l) + '</span>'; }).join('');
  }

  /* one-line names inside a scene ([data-fit]): each group shrinks together until its longest fits, never below 60% of
     its size or the board's floor; past that the name ends in an ellipsis (the CSS). The size is kept in u, so it holds on a resize. */
  function fitNames(el) {
    var u = $('tv').getBoundingClientRect().width / 100;
    if (!u) return;
    var groups = {};
    [].forEach.call(el.querySelectorAll('[data-fit]'), function (e) { (groups[e.getAttribute('data-fit')] = groups[e.getAttribute('data-fit')] || []).push(e); });
    Object.keys(groups).forEach(function (g) {
      var els = groups[g], worst = 1, base = parseFloat(getComputedStyle(els[0]).fontSize);
      els.forEach(function (e) { if (e.clientWidth) worst = Math.max(worst, e.scrollWidth / e.clientWidth); });
      if (worst <= 1) return;
      var px = Math.max(base / worst * .985, base * .6, FLOOR * u);
      els.forEach(function (e) { e.style.fontSize = U(px / u); });
    });
  }

  /* ---------------- the scenes ---------------- */

  function tag(d, size) { return d.unit ? '<span class="tag"' + (size ? ' style="font-size:' + U(size) + '"' : '') + '>' + esc(d.unit) + '</span>' : ''; }

  /* the header every scene shares: a rule, what this is, where we are in it */
  function head(label, pos, cls, style) {
    return '<div class="hd ' + (cls || '') + '"' + (style ? ' style="' + style + '"' : '') + '><div class="rule"></div><div class="row cap r" style="--d:.05s"><b>' + esc(label) + '</b>' +
      (pos ? '<span>' + esc(pos) + '</span>' : '') + '</div></div>';
  }
  function posOf(sc) { return (sc.i + 1) + ' / ' + sc.n; }
  function rangeOf(sc, shown) { return shown < sc.total ? sc.from + ' to ' + sc.to + ' of ' + sc.total : String(sc.total); }

  function facts(d, withUnit, withPrice) {
    var rows = [];
    if (withUnit && d.unit) rows.push(['Unit', d.unit]);
    if (d.who) rows.push(['Agent', d.who]);
    if (withPrice && d.price) rows.push([d.rental ? 'Rent' : 'Asking', d.price]);
    if (d.place) rows.push([d.placeKind, d.place]);
    return rows;
  }
  function table(rows, style, d0, w) {
    /* one value size for the whole table: the largest that lets its longest row fit */
    var vs = 2;
    rows.forEach(function (r) { vs = Math.min(vs, (w - 2.2 - ratio(r[0], 'cap') * 1.5) / ratio(r[1], 'cap')); });
    // a value that would have to go under 1.7u to sit beside its label goes under the label instead, at the size that fits the width
    var stack = vs < 1.7;
    if (stack) { vs = 2; rows.forEach(function (r) { vs = Math.min(vs, (w - .2) / ratio(r[1], 'cap')); }); }
    vs = Math.max(FLOOR, vs);
    return '<div class="tb' + (stack ? ' stack' : '') + '" style="' + style + ';width:' + U(w) + '">' + rows.map(function (r, i) {
      return '<div class="tr r" style="--d:' + (d0 + i * .07).toFixed(2) + 's"><span class="cap k">' + esc(r[0]) + '</span><span class="cap v" style="font-size:' + U(vs) + '">' + esc(r[1]) + '</span></div>';
    }).join('') + '</div>';
  }
  var ROW = 3.7;
  /* big serif type sits on the same line as the bottom of the tables */
  function base(size, text) { var lift = /[gjpqy]/.test(text || '') ? Math.max(0, .25 * size - 2.4) : 0; return U(3.4 - .075 * size + lift); }
  function askWord(d) { return d.rental ? 'Rent' : 'Asking'; }

  function still() { return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); }
  function odo(n) {
    if (still() || n > 60) return '<span>' + n + '</span>';
    var s = ''; for (var i = 0; i <= n; i++) s += '<span>' + i + '</span>';
    return '<span class="odo"><span class="strip" style="--n:' + n + '">' + s + '</span></span>';
  }

  function overview() {
    var most = Math.max.apply(null, mdl.stages.map(function (s) { return s.deals.length; }));
    return head(M.name(market), longDay(new Date()), 'ends') + '<div class="cols' + (most >= 100 ? ' three' : most >= 10 ? ' wide' : '') + '">' + mdl.stages.map(function (s, i) {
      return '<div class="col in' + (s.deals.length ? '' : ' zero') + '" style="--i:' + i + '"><span class="ser num">' + s.deals.length + '</span><span class="cap">' + esc(s.label || s.name) + '</span></div>';
    }).join('') + '</div>';
  }
  function skeleton() {
    return '<div class="cols">' + REEL.STAGES.map(function (s, i) {
      return '<div class="col" style="--i:' + i + '"><span class="bar"></span><span class="bar s"></span></div>';
    }).join('') + '</div>';
  }

  function chapter(sc, serif) {
    var f = fitLines(sc.label, serif, 58, 30, 21, lhOf(serif));
    return head(M.name(market), sc.count === 1 ? 'Deal' : 'Deals', 'ends') +
      '<div class="abs ' + serif + '" style="line-height:' + lhOf(serif) + ';left:' + U(4) + ';bottom:' + base(f.size, f.lines[f.lines.length - 1]) + ';font-size:' + U(f.size) + ';margin-left:-.03em">' + lines(f, .12, .09) + '</div>' +
      '<div class="abs ser" style="right:' + U(4) + ';bottom:' + U(.8) + ';font-size:' + U(36) + ';line-height:1;color:var(--fg2)">' + odo(sc.count) + '</div>';
  }

  function page(sc) {
    var n = sc.deals.length, rows = n <= 3 ? 1 : n <= 6 ? 2 : 3, cols = rows === 1 ? n : n === 4 ? 2 : 3;
    var plain = !sc.deals.some(function (d) { return photoOf(d, CARD); });
    return head(sc.label, rangeOf(sc, n)) + '<div class="grid rows' + rows + (plain ? ' plain' : '') + '" style="--cols:' + cols + ';--rows:' + rows + '">' + sc.deals.map(function (d, i) {
      var ph = photoOf(d, CARD);
      return '<div class="pc in' + (ph ? '' : ' bare') + '" style="--i:' + Math.min(i, 11) + '">' +
        (ph ? '<div class="ph" data-ph="' + esc(d.img) + '"></div>' : '') +
        '<div class="tx"><div class="l1"><span class="ser nm" data-fit="page">' + esc(d.name) + '</span>' + tag(d) + '</div>' +
        '<div>' + (d.who ? '<div class="who">' + esc(d.who) + '</div>' : '') + (d.price ? '<div class="pr">' + esc(d.price) + '</div>' : '') + '</div></div></div>';
    }).join('') + '</div>';
  }

  function spotlight(sc) {
    var d = sc.deal, rows = facts(d, false, false);
    return '<div class="panel">' + head(sc.label, posOf(sc)) + '<div class="body">' +
      '<span class="ser nm" data-fit="spot">' + esc(d.name) + '</span>' +
      (d.unit || d.rooms.length ? '<div class="l2 r" style="--d:.2s">' + tag(d) + (d.rooms.length ? '<span class="where">' + esc(d.rooms.join(', ')) + '</span>' : '') + '</div>' : '') +
      (rows.length ? '<div class="facts">' + table(rows, '', .28, 32) + '</div>' : '') +
      (d.price ? '<div class="ask"><div class="cap r" style="--d:.4s">' + askWord(d) + '</div><span class="ser r" style="--d:.46s">' + esc(d.price) + '</span></div>' : '') +
      '</div></div><div class="photo" style="--push:' + (sc.ms + 2000) + 'ms"></div>';
  }

  /* the five posters: one deal, in type. tv-reel.js picks the layout a deal can carry (layoutsFor). */
  var POSTERS = {
    /* the name huge along the bottom; the price (or the unit) huge top right */
    base: function (sc, d, serif) {
      var f = fitLines(d.name, serif, 92, 21.5, 30, lhOf(serif)), h = head(sc.label, posOf(sc)), rows = facts(d, false, false), top = 8.6;
      if (d.price) {
        var ps = fit(d.price, 'ser', 47, 11.5);
        h += '<div class="abs" style="right:' + U(4) + ';top:' + U(8.6) + ';text-align:right"><div class="cap r" style="color:var(--lab);--d:.12s">' + askWord(d) + '</div>' +
             '<div class="ser r" style="font-size:' + U(ps) + ';color:var(--fg2);margin-top:' + U(1) + ';--d:.18s">' + esc(d.price) + '</div></div>';
        if (d.unit) {
          var room = f.lines.length === 1 ? 92 - ratio(f.lines[0], serif) * f.size - 3 : 0, ts = Math.min(8, room / (ratio(d.unit, 'tag') + .85));   // .85em: the tag's own padding and border
          if (ts >= 4) h += '<div class="abs r" style="right:' + U(4) + ';bottom:' + U(3.4) + ';--d:.34s"><span class="tag" style="display:block;font-size:' + U(ts) + '">' + esc(d.unit) + '</span></div>';
          else { h += '<div class="abs r" style="left:' + U(4) + ';top:' + U(8.6) + ';--d:.1s">' + tag(d, 4.6) + '</div>'; top = 17.2; }
        }
      } else if (d.unit) {
        h += '<div class="abs r" style="right:' + U(4) + ';top:' + U(8.6) + ';--d:.12s">' + tag(d, fit(d.unit, 'cap', 30, 9.5)) + '</div>';
      }
      if (rows.length) h += table(rows, 'left:' + U(4) + ';top:' + U(top), .16, 40);
      return h + '<div class="abs ' + serif + '" style="line-height:' + lhOf(serif) + ';left:' + U(4) + ';bottom:' + base(f.size, f.lines[f.lines.length - 1]) + ';font-size:' + U(f.size) + ';margin-left:-.03em">' + lines(f, .2, .09) + '</div>';
    },
    /* the unit as a giant glyph cropped by the frame, the name stacked on the left */
    glyph: function (sc, d, serif) {
      var rows = facts(d, true, true), th = rows.length * ROW;
      var f = fitLines(d.name, serif, 42, 50.75 - 9.5 - th - 3.5 - 4.5, 17, lhOf(serif));
      var g = Math.min(62, 56 / ratio(d.unit, 'glyph'));
      // "crop" only marks it: the scene's own edge does the cropping, and the tests leave this one glyph out of their checks
      return '<div class="abs crop" style="right:' + U(-8) + ';top:50%;transform:translateY(-52%)"><div class="glyph rg" style="font-size:' + U(g) + '">' + esc(d.unit) + '</div></div>' +
        head(sc.label, posOf(sc), '', 'right:' + U(52)) +
        '<div class="abs ' + serif + '" style="line-height:' + lhOf(serif) + ';left:' + U(4) + ';top:' + U(9.6) + ';font-size:' + U(f.size) + ';margin-left:-.03em">' + lines(f, .15, .09) + '</div>' +
        (rows.length ? table(rows, 'left:' + U(4) + ';bottom:' + U(3.4), .3, 42) : '');
    },
    /* a full-height colour split: the name on one half, the unit (or the price) and the facts on the other */
    split: function (sc, d, serif) {
      var big = d.unit || d.price, rows = facts(d, false, !!d.unit), f = fitLines(d.name, serif, 42, 34, 19, lhOf(serif));
      var bs = fit(big, 'ser', 42, rows.length ? (50.75 - 9 - rows.length * ROW - 3.4 - 5 > 22 ? 22 : 17) : 30);
      var inner = '<div class="hd"><div class="rule"></div><div class="row cap r" style="--d:.3s"><b style="color:var(--lab)">' + (d.unit ? 'Unit' : askWord(d)) + '</b></div></div>' +
        (rows.length
          ? '<div class="abs ser r" style="left:' + U(4) + ';top:' + U(8.4) + ';font-size:' + U(bs) + ';margin-left:-.03em;--d:.34s">' + esc(big) + '</div>' + table(rows, 'left:' + U(4) + ';bottom:' + U(3.4), .42, 42)
          : '<div class="abs ser r" style="left:' + U(4) + ';bottom:' + base(bs, big) + ';font-size:' + U(bs) + ';margin-left:-.03em;--d:.34s">' + esc(big) + '</div>');
      return head(sc.label, posOf(sc), '', 'right:' + U(54)) +
        '<div class="abs ' + serif + '" style="line-height:' + lhOf(serif) + ';left:' + U(4) + ';bottom:' + base(f.size, f.lines[f.lines.length - 1]) + ';font-size:' + U(f.size) + ';margin-left:-.03em">' + lines(f, .15, .09) + '</div>' +
        '<div class="half">' + inner + '</div>';
    },
    /* centred: the name over one big circle */
    circle: function (sc, d, serif) {
      var f = fitLines(d.name, serif, 86, 24, 21, lhOf(serif)), R = 35, bits = [];
      if (d.unit) bits.push(tag(d, 2.5));
      facts(d, false, true).forEach(function (r) { bits.push('<span class="cap">' + esc(/^(Asking|Rent)$/.test(r[0]) ? r[0] + ' ' + r[1] : r[1]) + '</span>'); });   // a price always says what it is
      return '<div class="circ" style="left:' + U(50 - R / 2) + ';top:' + U(26 - R / 2) + ';width:' + U(R) + ';height:' + U(R) + '"></div>' + head(sc.label, posOf(sc), 'mid') +
        '<div class="abs ' + serif + '" style="line-height:' + lhOf(serif) + ';left:0;right:0;top:' + U(8.5) + ';height:' + U(R) + ';display:flex;flex-direction:column;justify-content:center;align-items:center;font-size:' + U(f.size) + '">' + lines(f, .2, .09) + '</div>' +
        (bits.length ? '<div class="abs row-facts r" style="left:' + U(4) + ';right:' + U(4) + ';bottom:' + U(2.9) + ';--d:.4s">' + bits.join('<i></i>') + '</div>' : '');
    },
    /* the name set vertically up the left edge; the price (or the unit) large beside it */
    vertical: function (sc, d, serif) {
      var v = Math.max(FLOOR, Math.min(14.5, 43 / ratio(d.name, serif))), rx = 4 + v * .88 + 3.4;
      var big = d.price || d.unit, bs = fit(big, 'ser', 96 - rx, d.price ? 17 : 24), rows = facts(d, false, false);
      var h = '<div class="abs rx" style="left:' + U(3.4) + ';bottom:' + U(3.6) + ';--d:.1s"><div class="vert ' + serif + '" style="font-size:' + U(v) + ';line-height:.88">' + esc(d.name) + '</div></div>' +
        '<div class="vrule" style="left:' + U(rx - 1.9) + ';top:' + U(3) + ';bottom:' + U(3.6) + '"></div>' + head(sc.label, posOf(sc), '', 'left:' + U(rx));
      if (d.price && d.unit) h += '<div class="abs r" style="left:' + U(rx) + ';top:' + U(8.6) + ';--d:.14s">' + tag(d, 5.4) + '</div>';
      if (rows.length) h += table(rows, 'right:' + U(4) + ';top:' + U(8.6), .2, 40);
      return h + '<div class="abs" style="left:' + U(rx) + ';bottom:' + U(2.6) + '"><div class="cap r" style="color:var(--lab);--d:.26s">' + (d.price ? askWord(d) : 'Unit') + '</div>' +
        '<div class="ser r" style="font-size:' + U(bs) + ';color:var(--fg2);margin:' + U(1) + ' 0 0 -.03em;--d:.32s">' + esc(big) + '</div></div>';
    }
  };

  function devs(sc) {
    return head(sc.label, rangeOf(sc, sc.items.length)) + '<div class="rows n' + sc.items.length + '">' + sc.items.map(function (x, i) {
      return '<div class="drow in" style="--i:' + i + '"><span class="ser nm" data-fit="dev' + i + '">' + esc(x.name) + '</span>' + (x.phase ? '<span class="cap phase">' + esc(x.phase) + '</span>' : '') + '</div>';
    }).join('') + '</div>';
  }

  function dates(sc) {
    return head(sc.label, rangeOf(sc, sc.items.length)) + '<div class="rows n' + sc.items.length + '">' + sc.items.map(function (x, i) {
      return '<div class="drow in" style="--i:' + i + '"><div class="day"><span class="cap">' + esc(x.dow) + '</span><span class="ser">' + esc(x.dnum) + '</span></div>' +
        '<div class="main"><div class="l1"><span class="ser nm" data-fit="date' + i + '">' + esc(x.name) + '</span>' + (x.unit ? '<span class="tag">' + esc(x.unit) + '</span>' : '') + '</div>' +
        '<div class="what">' + esc(x.what) + '</div></div></div>';
    }).join('') + '</div>';
  }

  /* a stage's page and its photo slides sit on a quiet ground, whatever the stage's poster colour */
  function ground(sc) { return sc.kind === 'spotlight' || (sc.kind === 'page' && /^(pitch|prep|live)$/.test(sc.pal)) ? ' g-navy' : sc.kind === 'page' ? ' g-paper' : ''; }

  function htmlOf(sc) {
    var serif = sc.pal === 'pitch' ? 'ser out' : 'ser';
    switch (sc.kind) {
      case 'overview': return overview();
      case 'chapter': return chapter(sc, serif);
      case 'page': return page(sc);
      case 'spotlight': return spotlight(sc);
      case 'poster': return (POSTERS[sc.lay] || POSTERS.base)(sc, sc.deal, serif);
      case 'devs': return devs(sc);
      case 'dates': return dates(sc);
    }
    return '';
  }

  /* ---------------- the footer ---------------- */

  function paintPipe(sc) {
    var pipe = $('pipe');
    if (!pipe.children.length) {
      pipe.innerHTML = REEL.STAGES.map(function (s) { return '<div class="seg cap">' + esc(s.label || s.name) + '<em>0</em><span class="bar"><b></b></span></div>'; }).join('');
    }
    [].forEach.call(pipe.children, function (seg, i) {
      var n = mdl ? mdl.stages[i].deals.length : 0, em = seg.querySelector('em');
      if (em.textContent !== String(n)) em.textContent = n;
      if (!sc) return;
      var on = i === sc.si, deal = sc.kind === 'spotlight' || sc.kind === 'poster';
      seg.classList.toggle('on', on);
      seg.querySelector('.bar b').style.width = on && deal ? ((sc.i + 1) / sc.n * 100) + '%' : '0';
    });
  }

  var shownTime = '';
  function paintClock() {
    var t = clock(new Date());
    if (t !== shownTime) { shownTime = t; $('time').textContent = t; }
    var stale = $('stale'), on = offline && !!updatedAt;
    if (on) stale.textContent = 'Last updated ' + clock(updatedAt);
    // the line takes the clock's place while the connection is down (tv.css sets it on its own line, under the state's name)
    if (stale.hidden === on) { stale.hidden = !on; $('time').hidden = on; }
  }

  /* ---------------- the reel ---------------- */

  var cur = REEL.newCursors(), queue = [], live = null, liveSig = '', sceneTimer = null, running = false, count = 0, fontsReady = false;

  function showScene(sc, html) {
    var wall = $('wall'), el = document.createElement('div'), old = live;
    el.className = 'scene k-' + sc.kind + ' p-' + sc.pal + ground(sc) + ' t-' + sc.move;
    el.innerHTML = html;
    if (sc.kind === 'spotlight') { var ph = photoOf(sc.deal, WIDE); if (ph) el.querySelector('.photo').appendChild(ph.im); }
    // a card's photo is a small copy drawn from the one already in memory, so no photo is ever fetched twice
    [].forEach.call(el.querySelectorAll('[data-ph]'), function (box) {
      var p = photos[box.getAttribute('data-ph')]; if (!p || !p.im) return;
      var c = document.createElement('canvas'); c.width = 640; c.height = Math.max(1, Math.round(640 * p.im.naturalHeight / p.im.naturalWidth));
      try { c.getContext('2d').drawImage(p.im, 0, 0, c.width, c.height); box.appendChild(c); } catch (e) { /* the card keeps its plain block */ }
    });
    // whatever was under the last scene goes now, so the wall never holds more than the scene leaving and the one arriving
    [].forEach.call(wall.children, function (c) { if (c !== old) c.remove(); });
    wall.appendChild(el);
    fitNames(el);
    live = el;
    if (old) { if (still()) old.remove(); else setTimeout(function () { old.remove(); }, 1300); }
    var tv = $('tv'); tv.setAttribute('data-scene', sc.kind); tv.setAttribute('data-at', String(++count));
  }

  /* the reel never stops on an error: a scene that cannot be drawn is skipped, and the pass starts over from the board */
  function next() {
    clearTimeout(sceneTimer);
    if (!running || !mdl) return;
    try { step(); } catch (e) { console.error(e); queue = []; sceneTimer = setTimeout(next, REEL.TIMES.chapter); }
  }

  function step() {
    if (!queue.length) {
      remodel();   // a new pass starts from the board as it stands now, on today's date
      queue = REEL.loop(mdl, cur, function (d) { return !!photoOf(d, WIDE); });
    }
    var sc = queue.shift();
    // a photo that arrived after this pass was laid out: the deal gets its photo slide now, not a pass later
    if (sc.kind === 'poster' && photoOf(sc.deal, WIDE)) { sc.kind = 'spotlight'; sc.ms = REEL.TIMES.spotlight; sc.move = 'fade'; }
    // and one whose photo has gone since (a new board dropped it) is a poster again, never an empty photo slide
    else if (sc.kind === 'spotlight' && !photoOf(sc.deal, WIDE)) { sc.kind = 'poster'; sc.lay = 'base'; sc.ms = REEL.TIMES.poster; sc.move = 'up'; }
    var html = htmlOf(sc), sig = sc.kind + '|' + sc.pal + '|' + html;
    // a board that is the overview alone holds it: the same scene is never wiped in again
    if (sig !== liveSig) { liveSig = sig; showScene(sc, html); }
    paintPipe(sc);
    sceneTimer = setTimeout(next, sc.ms);
  }

  function stop() {
    running = false; clearTimeout(sceneTimer); queue = []; live = null; liveSig = '';
    var wall = $('wall'); if (wall) wall.innerHTML = '';
  }

  /* a board has been read (or the last one is kept): bring the footer up to date, fetch the photos, start the reel once */
  function onBoard() {
    remodel(); syncPhotos();
    $('say').hidden = true; $('tv').hidden = false;
    paintPipe(null); paintClock();
    if (!running && fontsReady) { running = true; $('wall').innerHTML = ''; live = null; liveSig = ''; next(); }
  }

  /* before the first board: the state, the clock and five soft bars, not a blank screen */
  function quiet() {
    $('wall').innerHTML = '<div class="scene k-overview p-overview skel t-none">' + skeleton() + '</div>';
    $('tv').setAttribute('data-scene', 'loading');
    $('tv').hidden = false; paintPipe(null); paintClock();
  }

  /* ---------------- start ---------------- */

  function hint() {
    try { if (localStorage.getItem(HINT_KEY)) return; localStorage.setItem(HINT_KEY, '1'); } catch (e) { /* no storage: shown each time */ }
    var h = $('hint'); h.hidden = false;
    setTimeout(function () { h.classList.add('off'); setTimeout(function () { h.hidden = true; }, 700); }, 12000);
  }

  function start() {
    market = marketOf(location.search);
    if (!market) { say('Add ?NYC, ?NJ or ?FL to the link'); return; }
    tz = M.timeZone(market);
    $('state').textContent = M.name(market);
    document.title = M.name(market) + ' · GVC office board';
    hint();
    quiet();
    setInterval(paintClock, 1000);
    // the type is measured in the board's own fonts: the reel waits for them (three seconds at most)
    var fontsUp = function () { if (fontsReady) return; fontsReady = true; seen = {}; if (board && !denied && !$('tv').hidden) { try { onBoard(); } catch (e) { console.error(e); } } };
    if (document.fonts && document.fonts.load) {
      Promise.all(['300 20px Fraunces', '400 20px Fraunces', '800 20px "Nunito Sans"', '500 20px Raleway', '700 20px Raleway'].map(function (f) { return document.fonts.load(f, '0123456789 Abc $'); })).then(fontsUp, fontsUp);
      setTimeout(fontsUp, 3000);
      if (document.fonts.addEventListener) document.fonts.addEventListener('loadingdone', function () { seen = {}; });
    } else fontsUp();
    document.addEventListener('visibilitychange', function () { if (!document.hidden && held) load(); });
    go();
  }

  function go() {
    P.askSignIn('Sign in with the office login to show the board.', { password: true }).then(function (ok) {
      if (!ok) { say('Sign in to show the board', 'Sign in', go); return; }
      $('say').hidden = true; if (!board) quiet();
      load();
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
