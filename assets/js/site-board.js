/* ============================================================
   THE SITE SCREEN (workspace/site/, plan R1b section 2c): what a builder's site lead opens on his phone.
   Three answers per house and nothing else: what is late, what is due in the next two weeks, what was just ticked off.
   Read-only, one column, no search, no filters. The data is one call, site_board() (migration 0041): for each active
   development in the caller's states, { slug, label, market, town, tasks: [{ name, section, parent, startOn, dueOn,
   completed, completedAt, milestone }], gone } (gone: its Asana project was deleted, so nothing on it is late), plus read_at (when the schedule was last read).

     GVC_SITE.plan(devs, today)       the houses with a schedule, bucketed and in the order drawn, plus the ones with none
     GVC_SITE.sentence(plan, today)   the one sentence under the title
     GVC_SITE.title(states, markets)  "New Jersey builds" for one state, else "Builds"
     GVC_SITE.lateWords(due, today)   "due Dec 14, 3 days late"
     GVC_SITE.dayWord(day, today)     "today", "tomorrow" or "Tue, Dec 22"
     GVC_SITE.readWords(iso)          "Thu, Dec 17, 3:20 pm" in New York time
     GVC_SITE.nyDay(now)              the New York day of a moment, 'YYYY-MM-DD' (as GVC_PIPELINE.nyDay; this page carries its own lines)
     GVC_SITE.mount(host, { now })    draws the screen; resolves with what it drew

   The rules (the plan's numbers, kept here so the test can hold them): only a task with no subtasks of its own is listed;
   what is late and what is next is GVC_DEVBUILD.lateAndNext, the development page's own rule, so both say the same number.
   Each build is a card that folds: the first is open (one with something late whenever any has), the rest say what is late or next.
   Late = not ticked off and past its due day; the ones over 30 days late sit folded at the group's foot and are counted
   with the rest; Next two weeks =
   not ticked off, due today to 14 days out; Done lately = ticked off in the last 7 days, at most 3; an unticked task with
   no due date is only counted. Days are New York days. The page never says where the schedule is kept or who reads it.
   Needs (browser): dev-build.js, dev-milestones.js, markets.js, property-library.js, who-sees.js, skeleton.js.
   ============================================================ */
(function (global, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) module.exports = factory(global);
  else global.GVC_SITE = factory(global);
})(typeof window !== 'undefined' ? window : globalThis, function (global) {
  'use strict';

  var BUILD = typeof module === 'object' && module.exports ? require('./dev-build.js') : null;
  var rules = function () { return BUILD || global.GVC_DEVBUILD; };
  function MS() { return typeof module === 'object' && module.exports ? require('./dev-milestones.js') : global.GVC_DEVMS; }   // canBeLate
  var LATE_DAYS = 30, AHEAD_DAYS = 14, DONE_DAYS = 7, DONE_MAX = 3, STALE_HOURS = 24;
  function WD() { return typeof module === 'object' && module.exports && typeof require === 'function' ? require('./words.js') : window.GVC_WORDS; }   // writes every date
  var STATE_NAME = { NJ: 'New Jersey', NY: 'New York', NYC: 'New York', FL: 'Florida' };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };

  /* ---------- days ---------- */
  var NY = typeof Intl !== 'undefined' ? new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }) : null;
  function nyDay(now) {
    var d = new Date(now === undefined || now === null ? Date.now() : +now), p = {};
    if (isNaN(d.getTime())) return null;
    if (!NY) return d.toISOString().slice(0, 10);
    NY.formatToParts(d).forEach(function (x) { p[x.type] = x.value; });
    return p.year + '-' + p.month + '-' + p.day;
  }
  // a calendar day from 'YYYY-MM-DD' (anything after it ignored); a day that is not on the calendar is no day at all
  var dayOf = function (s) {
    var m = s ? /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s)) : null;
    if (!m) return null;
    var d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3] ? m[0] : null;
  };
  // the day a task was ticked off: a bare date is that calendar day, a moment is its New York day, anything else is no day
  var doneDay = function (s) {
    if (!s) return null;
    s = String(s).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return dayOf(s);
    var ms = Date.parse(s);
    return isNaN(ms) ? null : dayOf(nyDay(ms));
  };
  var utc = function (d) { return Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)); };
  var between = function (a, b) { return Math.round((utc(b) - utc(a)) / 864e5); };   // whole days from a to b
  // the year is said when it isn't today's (leave today out and it never is)
  var short = function (d, today) { return WD().date(d, { year: !!today && d.slice(0, 4) !== today.slice(0, 4) }); };
  var withDow = function (d, today) { return WD().date(d, { weekday: true, year: !!today && d.slice(0, 4) !== today.slice(0, 4) }); };
  var plural = function (n, one, many) { return n + ' ' + (n === 1 ? one : many); };

  /* "today", "tomorrow", else "Tue, Dec 22" */
  function dayWord(d, today) {
    var n = between(today, d);
    return n === 0 ? 'today' : n === 1 ? 'tomorrow' : withDow(d, today);
  }
  /* "due Dec 14, 3 days late"; from 14 days on, whole weeks rounded down: "due Dec 1, 2 weeks late" (the day is the task's own due day, never a weekday) */
  function lateWords(d, today) {
    var n = between(d, today);
    // half a year back, a day without its year reads as one still to come
    return 'due ' + (n > 182 ? WD().date(d, { year: true }) : short(d, today)) + ', ' + (n >= 14 ? Math.floor(n / 7) + ' weeks' : plural(n, 'day', 'days')) + ' late';
  }
  /* when the schedule was last read, in New York time: "Thu, Dec 17, 3:20 pm" ('' when there is no time) */
  function readWords(iso) {
    var t = Date.parse(iso);
    if (isNaN(t) || typeof Intl === 'undefined') return '';
    var p = {};
    new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: 'numeric', minute: '2-digit', hour12: true })
      .formatToParts(new Date(t)).forEach(function (x) { p[x.type] = x.value; });
    return withDow(p.year + '-' + p.month + '-' + p.day) + ', ' + p.hour + ':' + p.minute + ' ' + String(p.dayPeriod || '').toLowerCase();
  }

  /* ---------- the buckets ---------- */
  /* One house's tasks into what the screen draws. today is a New York day. */
  function house(dev, today) {
    var tasks = Array.isArray(dev && dev.tasks) ? dev.tasks : [];
    var h = { slug: dev.slug, label: dev.label || '', market: dev.market || '', town: dev.town || '', hasSchedule: tasks.length > 0,
      late: [], next: [], done: [], doneRest: [], doneMore: 0, older: [], undated: 0, upcoming: null };
    var open = [], doneAll = [];
    tasks.forEach(function (t) {
      if (!t || t.parent === true || !String(t.name == null ? '' : t.name).trim()) return;   // headings are not the work, and a row with no name says nothing
      var due = dayOf(t.dueOn), item = { name: String(t.name == null ? '' : t.name), section: t.section ? String(t.section) : '', milestone: t.milestone === true, due: due, dueOn: due };
      if (t.completed === true) {
        var c = doneDay(t.completedAt);
        if (c && between(c, today) >= 0 && between(c, today) <= DONE_DAYS) { item.doneOn = c; doneAll.push(item); }
        return;
      }
      if (!due) { h.undated++; return; }
      open.push(item);
    });
    var when = rules().lateAndNext(open, today);
    if (!MS().canBeLate(dev)) when = { late: [], ahead: when.ahead };   // its Asana project was deleted: the dates are old
    when.late.forEach(function (x) { x.daysLate = between(x.due, today); (x.daysLate > LATE_DAYS ? h.older : h.late).push(x); });
    var upcoming = when.ahead.slice();
    h.next = upcoming.filter(function (x) { return between(today, x.due) <= AHEAD_DAYS; });
    var byName = function (a, b) { return a.name < b.name ? -1 : a.name > b.name ? 1 : 0; };
    var newest = function (a, b) { return a.due < b.due ? 1 : a.due > b.due ? -1 : byName(a, b); };          // newest due day first: the least late on top
    h.late.sort(newest);
    h.older.sort(newest);
    h.lateCount = h.late.length + h.older.length;
    h.next.sort(function (a, b) { return a.due < b.due ? -1 : a.due > b.due ? 1 : byName(a, b); });
    upcoming.sort(function (a, b) { return a.due < b.due ? -1 : a.due > b.due ? 1 : byName(a, b); });
    doneAll.sort(function (a, b) { return a.doneOn < b.doneOn ? 1 : a.doneOn > b.doneOn ? -1 : byName(a, b); });   // newest first
    h.done = doneAll.slice(0, DONE_MAX);
    h.doneRest = doneAll.slice(DONE_MAX);
    h.doneMore = Math.max(0, doneAll.length - DONE_MAX);
    h.upcoming = upcoming[0] || null;                           // the next thing due, however far off
    return h;
  }

  /* the board's order: a house with something late first, then by the day of its next due thing (none last), then by name */
  function order(a, b) {
    var la = a.lateCount ? 0 : 1, lb = b.lateCount ? 0 : 1;
    if (la !== lb) return la - lb;
    var na = a.upcoming ? a.upcoming.due : '9999', nb = b.upcoming ? b.upcoming.due : '9999';
    if (na !== nb) return na < nb ? -1 : 1;
    return a.label < b.label ? -1 : a.label > b.label ? 1 : 0;
  }

  /* { houses: [with a schedule, in order], bare: [without one, by name], lateCount, lateHouses, next: { name, house, on } | null } */
  function plan(devs, today) {
    var all = (Array.isArray(devs) ? devs : []).filter(Boolean).map(function (d) { return house(d, today); });
    var houses = all.filter(function (h) { return h.hasSchedule; }).sort(order);
    var bare = all.filter(function (h) { return !h.hasSchedule; }).sort(function (a, b) { return a.label < b.label ? -1 : a.label > b.label ? 1 : 0; });
    var next = null;
    houses.forEach(function (h) { if (h.upcoming && (!next || h.upcoming.due < next.on)) next = { name: h.upcoming.name, house: h.label, on: h.upcoming.due }; });
    return {
      houses: houses, bare: bare, next: next,
      lateCount: houses.reduce(function (n, h) { return n + h.lateCount; }, 0),
      lateHouses: houses.filter(function (h) { return h.lateCount; })
    };
  }

  /* the one sentence under the title */
  function sentence(p, today) {
    if (!p.houses.length) return 'No schedule has been entered yet.';
    var s;
    if (!p.lateCount) s = 'Nothing is late.';
    else if (p.lateHouses.length === 1) s = plural(p.lateCount, 'thing is', 'things are') + ' late at ' + p.lateHouses[0].label + '.';
    else s = p.lateCount + ' things are late across ' + p.lateHouses.length + ' builds.';
    if (p.next) s += ' Next: ' + p.next.name + ' at ' + p.next.house + ', ' + dayWord(p.next.on, today) + '.';
    return s;
  }

  /* "New Jersey builds" for one state, else "Builds". states: the codes that have a development; markets: the viewer's own (null = every state) */
  function stateName(code) {
    var MK = global.GVC_MARKETS;
    return (MK && MK.name && MK.name(code)) || STATE_NAME[code] || code;
  }
  function title(states, markets) {
    var one = markets && markets.length === 1 ? markets[0] : states.length === 1 ? states[0] : null;
    return one ? stateName(one) + ' builds' : 'Builds';
  }

  /* ---------- drawing ---------- */
  function row(it, kind, today) {
    var when = kind === 'late' ? lateWords(it.due, today) : kind === 'done' ? (it.doneOn === today ? 'today' : withDow(it.doneOn, today)) : it.due ? dayWord(it.due, today).replace(/^./, function (c) { return c.toUpperCase(); }) : '';
    if (kind === 'done') return '<li class="st-row dn' + (it.milestone ? ' ms' : '') + '"><span class="st-name">' + (it.milestone ? '<i class="st-ms" aria-hidden="true"></i><span class="sr">Milestone: </span>' : '') + esc(it.name) + '</span><span class="st-when">' + esc(when) + '</span></li>';
    return '<li class="st-row' + (it.milestone ? ' ms' : '') + '"><span class="st-name">' + (it.milestone ? '<i class="st-ms" aria-hidden="true"></i><span class="sr">Milestone: </span>' : '') + esc(it.name) + '</span>' +
      '<span class="st-meta"><span class="st-when">' + esc(when) + '</span>' + (it.section ? '<span class="st-sec">' + esc(it.section) + '</span>' : '') + '</span></li>';
  }
  function group(cls, label, rows, extra) {
    return '<section class="st-grp ' + cls + '"><h4 class="st-gl">' + label + '</h4><ul class="st-list">' + rows + '</ul>' + (extra || '') + '</section>';
  }
  var CARET = '<i class="ph ph-caret-down" aria-hidden="true"></i>';
  /* the line a folded build shows: what is late, else what is next */
  function glance(h, today) {
    if (h.lateCount) return '<span class="st-g late">' + h.lateCount + ' late</span>';
    return '<span class="st-g">' + (h.upcoming ? 'Next: ' + esc(h.upcoming.name) + ', ' + dayWord(h.upcoming.due, today) : 'Nothing coming up') + '</span>';
  }
  /* one build, a card that folds: only the first is open, which is one with something late whenever any has */
  function houseHtml(h, today, lvl, open) {
    var out = '<details class="st-house card" data-slug="' + esc(h.slug) + '"' + (open ? ' open' : '') + '><summary class="st-hh"><h' + lvl + ' class="st-hname">' + esc(h.label) + '</h' + lvl + '>' + (h.town ? '<span class="st-town">' + esc(h.town) + '</span>' : '') + glance(h, today) + CARET + '</summary>';
    var lateRows = function (list) { return list.map(function (t) { return row(t, 'late', today); }).join(''); };
    if (h.lateCount) out += group('late', 'Late', lateRows(h.late),
      h.older.length ? '<details class="st-old"><summary>' + h.older.length + ' over 4 weeks late' + CARET + '</summary><ul class="st-list">' + lateRows(h.older) + '</ul></details>' : '');
    if (h.next.length) out += group('next', 'Next two weeks', h.next.map(function (t) { return row(t, 'next', today); }).join(''));
    if (h.done.length) out += group('done', 'Done lately', h.done.map(function (t) { return row(t, 'done', today); }).join(''),
      h.doneMore ? '<details class="st-old st-more"><summary>' + h.doneMore + ' more' + CARET + '</summary><ul class="st-list">' + h.doneRest.map(function (t) { return row(t, 'done', today); }).join('') + '</ul></details>' : '');
    if (!h.lateCount && !h.next.length && !h.done.length) out += '<p class="st-quiet">Nothing due in the next two weeks.</p>';
    if (h.undated) out += '<p class="st-foot">' + plural(h.undated, 'item has', 'items have') + ' no date.</p>';
    return out + '</details>';
  }

  /* the whole screen from the board's answer: { read_at, developments } */
  function render(board, o) {
    o = o || {};
    var today = o.today, markets = o.markets || null;
    var devs = ((board && board.developments) || []).filter(function (d) { return !markets || markets.indexOf(d.market) !== -1; });
    var order = (global.GVC_MARKETS && global.GVC_MARKETS.devOrder) ? global.GVC_MARKETS.devOrder() : ['NJ', 'FL', 'NYC'];
    var states = [];
    order.concat(devs.map(function (d) { return d.market; })).forEach(function (m) {
      if (states.indexOf(m) === -1 && devs.some(function (d) { return d.market === m; })) states.push(m);
    });
    var p = plan(devs, today);
    var several = states.length > 1, lvl = 3;   // h2 is the state (hidden when there is one: the brand sets h2's size, and a house's name is the big type), h3 the house
    var html = '<h1 class="st-title">' + esc(title(states, markets)) + '</h1><p class="st-lead" id="stLead">' + esc(sentence(p, today)) + '</p>';
    states.forEach(function (m) {
      var hs = p.houses.filter(function (h) { return h.market === m; }), bare = p.bare.filter(function (h) { return h.market === m; });
      var inner = hs.map(function (h) { return houseHtml(h, today, lvl, h === p.houses[0]); }).join('');
      if (bare.length) inner += '<p class="st-bare">No schedule yet: ' + bare.map(function (h) { return esc(h.label); }).join(', ') + '</p>';
      html += several ? '<section class="st-state" data-state="' + esc(m) + '"><h2 class="st-sh"><span>' + esc(stateName(m)) + '</span></h2>' + inner + '</section>' : '<section class="st-state" data-state="' + esc(m) + '"><h2 class="sr">' + esc(stateName(m)) + '</h2>' + inner + '</section>';
    });
    var read = board && board.read_at ? readWords(board.read_at) : '';
    var at = board && board.read_at ? Date.parse(board.read_at) : NaN, nowMs = o.now === undefined || o.now === null ? Date.now() : +o.now;
    var stale = !isNaN(at) && !isNaN(nowMs) && nowMs - at > STALE_HOURS * 36e5;
    html += '<footer class="st-end">' + (read ? '<p>Schedule updated ' + esc(read) + (stale ? '. <span class="st-stale">Out of date.</span>' : '') + '</p>' : !p.houses.length ? '' : '<p>The schedule isn\'t in yet</p>') + '<p>Kept by James. Something wrong? Tell him.</p></footer>';
    return { html: html, plan: p, states: states, today: today };
  }

  // a Google account nobody invited (his own Gmail, say): reloading would never help, another account might
  function notListed(host, P) {
    host.innerHTML = '<div class="card empty" id="notListed"><b>This Google account isn\'t on the list</b>Try your work account, or ask James.<div style="margin-top:14px"><button class="b primary" type="button" style="min-height:44px">Use another account</button></div></div>';
    host.querySelector('button').addEventListener('click', function () { this.disabled = true; this.textContent = 'Signing out…'; P.leave(); });
  }
  /* a printed page has every build in full: the folded ones open for it, then fold again */
  function printsOpen(host) {
    var shut = [];
    global.addEventListener('beforeprint', function () {
      shut = Array.prototype.filter.call(host.querySelectorAll('details.st-house'), function (d) { return !d.open; });
      shut.forEach(function (d) { d.open = true; });
    });
    global.addEventListener('afterprint', function () { shut.forEach(function (d) { d.open = false; }); shut = []; });
  }
  function mount(host, o) {
    o = o || {};
    var P = global.GVC_PROPS, SEES = global.GVC_SEES, SK = global.GVC_SKEL, SHELL = global.GVC_SHELL;
    host.classList.add('st');
    host.innerHTML = '<div class="st-wait" id="stWait"></div>';
    if (SK) SK.show(host.querySelector('#stWait'), 'row', 4);
    // one after the other: a first sign-in takes the person's place on the list inside whoAmI, and the builds are refused until it has
    return P.whoAmI().catch(function () { return null; }).then(function (w) {
      // a failed check of who is here is never drawn as "no schedule": the page says it couldn't load
      if (!w || w.checkFailed) throw new Error(SHELL && SHELL.CANT_CHECK || 'Couldn\'t check your account just now. Reload the page to try again.');
      if (!w.role) throw Object.assign(new Error('not listed'), { notListed: true });
      return P.call('/rest/v1/rpc/site_board', { method: 'POST', body: '{}' }).then(function (r) { return [w, r]; });
    }).then(function (r) {
      var w = r[0], S = SEES.of(w), today = nyDay(o.now);
      // the owner, an admin or ops see every state in the answer; View as (and a real site lead) narrows it to the viewer's own
      var out = render(r[1], { today: today, now: o.now, markets: S && S.markets ? S.markets : null });
      host.innerHTML = out.html;
      printsOpen(host);
      return { today: today, states: out.states, lateCount: out.plan.lateCount, houses: out.plan.houses.length, bare: out.plan.bare.length };
    }).catch(function (e) {
      if (e && e.notListed) notListed(host, P);
      else if (SHELL && SHELL.couldntLoad) SHELL.couldntLoad({ host: host, title: 'The builds couldn\'t load', e: e, needs: ['GVC_PROPS', 'GVC_SEES'] });
      throw e;
    });
  }

  return { LATE_DAYS: LATE_DAYS, AHEAD_DAYS: AHEAD_DAYS, DONE_DAYS: DONE_DAYS, DONE_MAX: DONE_MAX, STALE_HOURS: STALE_HOURS, nyDay: nyDay, dayWord: dayWord, lateWords: lateWords, readWords: readWords,
    house: house, plan: plan, sentence: sentence, title: title, render: render, mount: mount };
});
