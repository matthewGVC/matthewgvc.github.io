/* ============================================================
   JOB PAGE: the Showings card (stage 10, Task 8).

     GVC_JP.showings.html(ctx)       → '' (the card draws itself, after it has read the calendar)
     GVC_JP.showings.wire(host, ctx) → reads this deal's calendar events and its showing feedback,
                                       then draws the card into host (or leaves host empty)
       ctx.row   the deal (properties row)
       ctx.kind  'listing': only a listing has showings

   The card shows when the deal has any calendar event or any showing feedback. The coming showings come
   first, then the past ones, each with its time, title, agents, feedback and the same add box as the
   Calendar page. Feedback on an event that has left the calendar sits under "Removed from the calendar".
   Titles, locations and feedback are the team's own words and are drawn inside data-words="raw".
   Nothing here writes to Google; feedback goes through add_feedback() and is removed one line at a time.
   Needs: calendar-page.js (GVC_CAL, the parts the Calendar page shares).
   ============================================================ */
(function (global) {
  'use strict';
  var JP = global.GVC_JP = global.GVC_JP || {};
  var COLS = 'id,event_key,title,location,starts_at,ends_at,all_day,kind,cancelled,market,agent_ids,property_id,notes_feedback';

  function dateWords(ev) {
    return new Intl.DateTimeFormat('en-US', { timeZone: global.GVC_CAL.zoneOf(ev), weekday: 'short', month: 'short', day: 'numeric' }).format(new Date(ev.starts_at));
  }

  function rowHtml(ev, who, fbs, deal, esc) {
    var mine = fbs.filter(function (x) { return x.event_key === ev.event_key; });
    return '<li class="cal-row' + (ev.cancelled ? ' cancelled' : '') + '"><div class="cal-main">' +
      '<div class="cal-time">' + esc(dateWords(ev)) + '<br><span class="soft">' + esc(global.GVC_CAL.when(ev)) + '</span></div>' +
      '<div class="cal-what"><span class="cal-t"><span class="cal-ttl" data-words="raw">' + esc(ev.title) + '</span></span>' +
      '<div class="cal-meta">' + (ev.cancelled ? '<span class="chip stale">Cancelled</span>' : '') + '<span class="chip made">' + esc(global.GVC_WORDS.kind(ev.kind)) + '</span>' +
      (ev.location ? '<span class="cal-loc" data-words="raw">' + esc(ev.location) + '</span>' : '') + '</div></div>' +
      '<div class="cal-side">' + ((ev.agent_ids || []).length ? global.GVC_FACES(ev.agent_ids) : '') + '</div></div>' +
      '<div class="cal-more">' + global.GVC_CAL.detailHtml(who, ev, mine, deal) + '</div></li>';
  }

  function draw(host, ctx, events, fbs, who) {
    var esc = ctx.esc, deal = { agentIds: (ctx.row.core && ctx.row.core.agentIds) || [] };
    var keys = {}; events.forEach(function (e) { keys[e.event_key] = 1; });
    var gone = fbs.filter(function (x) { return !keys[x.event_key]; });
    if (!events.length && !gone.length) { host.innerHTML = ''; return; }
    var now = Date.now();
    var next = events.filter(function (e) { return Date.parse(e.ends_at || e.starts_at) >= now; });
    var past = events.filter(function (e) { return Date.parse(e.ends_at || e.starts_at) < now; }).reverse();
    var list = function (rows) { return '<ul class="cal-list">' + rows.map(function (e) { return rowHtml(e, who, fbs, deal, esc); }).join('') + '</ul>'; };
    host.innerHTML = '<div class="card" id="showingsCard"><div class="card-h"><div><h2>Showings</h2></div><span class="chip made" id="showingsN">' + events.length + '</span></div>' +
      (next.length ? '<h3 class="cal-sub">Coming up</h3>' + list(next) : '') +
      (past.length ? '<h3 class="cal-sub">Past</h3>' + list(past) : '') +
      (gone.length ? '<h3 class="cal-sub">Removed from the calendar</h3><ul class="cal-fl" id="showingsGone">' + global.GVC_CAL.removedHtml(gone) + '</ul>' : '') + '</div>';
  }

  function wire(host, ctx) {
    if (!host || !ctx || ctx.kind !== 'listing' || !ctx.row || !global.GVC_CAL) return;
    var id = encodeURIComponent(ctx.row.id), P = global.GVC_PROPS, who = null, events = [], fbs = [];
    function read() {
      return Promise.all([
        P.call('/rest/v1/calendar_events?select=' + COLS + '&property_id=eq.' + id + '&order=starts_at.asc&limit=500'),
        global.GVC_CAL.loadFeedback('property_id=eq.' + id)
      ]).then(function (r) {
        events = r[0] || []; fbs = r[1] || [];
        // nothing to show: no card, and nobody is asked who is signed in
        if (!events.length && !fbs.length) { host.innerHTML = ''; return; }
        return global.GVC_CAL.identity().then(function (w) { who = w; draw(host, ctx, events, fbs, who); });
      });
    }
    // a deal without the calendar tables (migration 0030 not run) or without a reading role simply has no card
    read().catch(function () { host.innerHTML = ''; });
    global.GVC_CAL.wire(host, function () { return read().catch(function () { /* the old card stays */ }); });
  }

  JP.showings = { html: function () { return ''; }, wire: wire };
})(window);
