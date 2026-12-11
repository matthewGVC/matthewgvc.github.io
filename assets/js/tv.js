/* ============================================================
   THE OFFICE BOARD (stage 8, Task 9): /workspace/tv/?NYC, ?NJ or ?FL.

   One full-screen board per office. It signs in once with the office's TV login (the
   shared sign-in box; the session is kept like everywhere else), reads the one thing that
   login may read, tv_board(p_market), and draws:
     - the deals in columns by stage (Pitch, Prep, Live, Accepted offer, In contract), and
       each new development as one row;
     - the next 14 days: open houses (place and time) and the deals' contract signings,
       contract closings and closings (the deal's name and the day).
   It draws only name, lead agent, asking price, place and dates. Nothing else the board
   returns is read, so nothing else can reach the screen. Re-reads every 5 minutes, redraws
   only when something changed, and keeps the last board (with "Last updated") when the
   connection is lost. Nothing on it is clickable once it is running.
   ============================================================ */
(function () {
  'use strict';

  var P = window.GVC_PROPS, W = window.GVC_WS, M = window.GVC_MARKETS;
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };

  var REFRESH_MS = 5 * 60 * 1000;
  var HINT_KEY = 'gvc.tv.hint';
  var COLUMNS = [
    { stage: 'Pitch', cls: 's-pitch', none: 'No pitches' },
    { stage: 'Prep', cls: 's-prep', none: 'Nothing in prep' },
    { stage: 'Live', cls: 's-live', none: 'Nothing live' },
    { stage: 'Accepted offer', cls: 's-offer', none: 'No accepted offers' },
    { stage: 'In contract', cls: 's-contract', none: 'Nothing in contract' }
  ];
  var DATE_KEYS = { contractOn: 'Contract signing', ccOn: 'Contract closing', closedOn: 'Closing' };

  var market = null, tz = 'America/New_York';
  var board = null;           // the last tv_board answer
  var updatedAt = null;       // when it was read
  var offline = false;
  var lastSig = '';

  /* ---------------- the market, from the link ---------------- */

  function marketOf(search) {
    var m = String(search || '').match(/[A-Za-z]+/g) || [];
    for (var i = 0; i < m.length; i++) { var c = m[i].toUpperCase(); if (M.CODES.indexOf(c) !== -1) return c; }
    return null;
  }

  function say(text, button, onClick) {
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
  function addDays(key, n) { var d = new Date(key + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
  function clock(d) { return new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' }).format(d); }
  function longDay(d) { return new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'long', month: 'long', day: 'numeric' }).format(d); }
  function chipDay(key, today) {
    if (key === today) return 'Today';
    if (key === addDays(today, 1)) return 'Tomorrow';
    var d = new Date(key + 'T12:00:00Z');
    return new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'short' }).format(d) + ' ' + d.getUTCDate();
  }

  /* ---------------- reading the board ---------------- */

  function read() {
    return P.call('/rest/v1/rpc/tv_board', { method: 'POST', body: JSON.stringify({ p_market: market }) }).then(function (b) {
      if (!b || typeof b !== 'object') throw new Error('The board came back empty.');
      board = b; updatedAt = new Date(); offline = false;
    });
  }

  function load() {
    return read().catch(function (err) {
      // signed out (the refresh failed): ask once more; any other trouble keeps the board that is up
      if (!P.signedIn()) return P.askSignIn('Sign in with the office login to show the board.').then(function (ok) { if (ok) return read(); offline = true; });
      offline = true;
    }).catch(function () { offline = true; }).then(function () {
      if (!board) { say('Waiting for the connection'); setTimeout(load, 30000); return; }
      render();
    });
  }

  /* ---------------- drawing ---------------- */

  function leadOf(j) { return (j.agents && j.agents[0]) || ''; }

  function jobsOf(today) {
    var rows = { properties: board.properties || [], pitches: board.pitches || [], devProjects: board.devProjects || [] };
    return W.buildJobs(rows, today);
  }

  function columnsOf(jobs) {
    return COLUMNS.map(function (c) {
      var list = jobs.filter(function (j) {
        // a development's units and our own purchases never show as deals; developments are their own rows
        return j.stage === c.stage && j.type !== 'development' && !j.devProjectId && j.side !== 'buy' && !j.closed;
      }).sort(function (a, b) { return a.name.localeCompare(b.name); });
      return { def: c, jobs: list };
    });
  }

  function devsOf(jobs) {
    return jobs.filter(function (j) { return j.type === 'development' && !j.archived; }).sort(function (a, b) { return a.name.localeCompare(b.name); });
  }

  function cardHtml(j, dev) {
    var price = j.type === 'pitch' || dev ? '' : j.price;
    var who = dev ? (j.stage && j.stage !== 'No milestones yet' ? j.stage : '') : leadOf(j);
    return '<div class="card"><div class="cn">' + esc(j.name) + '</div>' +
      (who || price ? '<div class="cm"><span>' + esc(who) + '</span>' + (price ? '<b>' + esc(price) + '</b>' : '') + '</div>' : '') + '</div>';
  }

  function colHtml(cls, title, items, none, dev) {
    return '<section class="col ' + cls + '"><div class="ch"><h2>' + esc(title) + '</h2><b>' + items.length + '</b></div>' +
      '<div class="cards">' + (items.length ? items.map(function (j) { return cardHtml(j, dev); }).join('') : '<div class="none">' + esc(none) + '</div>') +
      '<div class="more" hidden></div></div></section>';
  }

  /* what is coming in the next 14 days: open houses (place and time only) and the deals' own dates */
  function datesOf(today) {
    var end = addDays(today, 13), out = [];
    (board.events || []).forEach(function (e) {
      if (!e || !e.starts_at) return;
      var d = new Date(e.starts_at); if (isNaN(d)) return;
      var key = dayKey(d); if (key < today || key > end) return;
      out.push({ key: key, at: e.all_day ? '' : d.toISOString(), what: String(e.place || 'Open house'), kind: 'Open house' + (e.all_day ? '' : ' · ' + clock(d)) });
    });
    (board.properties || []).forEach(function (p) {
      var ms = p.milestones || {}, name = null;
      Object.keys(DATE_KEYS).forEach(function (k) {
        var v = ms[k], on = typeof v === 'string' ? v : v && v.on;
        on = on ? String(on).slice(0, 10) : '';
        if (!on || on < today || on > end) return;
        if (name === null) { var j = jobsByRow()[p.id]; name = j ? j.name : (p.label || ''); }
        if (!name) return;
        out.push({ key: on, at: '', what: name, kind: DATE_KEYS[k] });
      });
    });
    return out.sort(function (a, b) { return a.key < b.key ? -1 : a.key > b.key ? 1 : a.at < b.at ? -1 : a.at > b.at ? 1 : a.what.localeCompare(b.what); });
  }
  var byRow = {};
  function jobsByRow() { return byRow; }

  function render() {
    if (!board) return;
    var now = new Date(), today = dayKey(now);
    var jobs = jobsOf(today);
    byRow = {}; jobs.forEach(function (j) { byRow[j.id] = j; });
    var cols = columnsOf(jobs), devs = devsOf(jobs), dates = datesOf(today);

    var html = cols.map(function (c) { return colHtml(c.def.cls, c.def.stage, c.jobs, c.def.none, false); }).join('');
    if (devs.length) html += colHtml('s-dev', 'Developments', devs, '', true);
    var strip = dates.length ? dates.map(function (e) {
      return '<div class="ev"><i>' + esc(chipDay(e.key, today)) + '</i><p>' + esc(e.what) + '<small>' + esc(e.kind) + '</small></p></div>';
    }).join('') : '<div class="none">Nothing booked in the next two weeks</div>';
    strip += '<div class="smore" hidden></div>';

    var n = cols.length + (devs.length ? 1 : 0);
    var sig = html + '|' + strip + '|' + n;
    var draw = sig !== lastSig;
    $('say').hidden = true; $('tv').hidden = false;
    if (draw) {
      lastSig = sig;
      $('board').style.gridTemplateColumns = 'repeat(' + n + ',minmax(0,1fr))';
      $('board').innerHTML = html;
      $('strip').innerHTML = strip;
    }
    paintClock(true);
    if (draw) fit();
  }

  /* ---------------- fitting any screen ---------------- */

  function fits(el) { return el.scrollHeight <= el.clientHeight + 1; }

  /* shrink the type (never below its clamp floor), then, if a column is still too long, show "and N more" */
  function fit() {
    var tv = $('tv'), cols = [].slice.call($('board').querySelectorAll('.cards'));
    cols.forEach(function (c) { [].forEach.call(c.querySelectorAll('.card'), function (k) { k.hidden = false; }); c.querySelector('.more').hidden = true; });
    var scales = [1, 0.92, 0.84, 0.76, 0.68, 0.6, 0.54], ok = false;
    for (var i = 0; i < scales.length && !ok; i++) {
      tv.style.setProperty('--s', scales[i]);
      ok = cols.every(fits);
    }
    if (!ok) cols.forEach(function (c) {
      var cards = [].slice.call(c.querySelectorAll('.card')), more = c.querySelector('.more'), hid = 0;
      while (!fits(c) && cards.length > 1) {
        cards.pop().hidden = true; hid++;
        more.textContent = 'and ' + hid + ' more'; more.hidden = false;
      }
    });
    // the dates strip: drop the last ones, then say how many
    var list = $('strip'), evs = [].slice.call(list.querySelectorAll('.ev')), sm = list.querySelector('.smore'), dropped = 0;
    evs.forEach(function (e) { e.hidden = false; }); sm.hidden = true;
    while (!fits(list) && evs.length > 1) {
      evs.pop().hidden = true; dropped++;
      sm.textContent = 'and ' + dropped + ' more'; sm.hidden = false;
    }
  }

  /* ---------------- the clock and the "Last updated" line ---------------- */

  var shownTime = '';
  function paintClock(force) {
    var now = new Date(), t = clock(now);
    if (t !== shownTime || force) {
      shownTime = t;
      $('time').textContent = t;
      $('day').textContent = longDay(now);
    }
    var stale = $('stale');
    if (offline && updatedAt) { stale.textContent = 'Last updated ' + clock(updatedAt); stale.hidden = false; }
    else stale.hidden = true;
  }

  function tick() {
    var before = shownTime;
    paintClock(false);
    // a new minute: the day may have turned over, so draw again from what is held (redraws only if it changed)
    if (shownTime !== before && board) render();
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
    setInterval(tick, 1000);
    var resizeT = null;
    window.addEventListener('resize', function () { clearTimeout(resizeT); resizeT = setTimeout(function () { if (!$('tv').hidden) fit(); }, 150); });
    var go = function () {
      P.askSignIn('Sign in with the office login to show the board.').then(function (ok) {
        if (!ok) { say('Sign in to show the board', 'Sign in', go); return; }
        load().then(function () { setInterval(load, REFRESH_MS); });
      });
    };
    go();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
