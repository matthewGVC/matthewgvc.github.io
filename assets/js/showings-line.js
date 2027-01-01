/* ============================================================
   OVERVIEW: "3 showings need feedback" (stage 11d, part 2).

     GVC_SHOWINGS_LINE.load(ctx) → Promise<[{ job, id, n }] or null>: the listings with showings that wait for feedback, and how many each
       ctx.call      GVC_PROPS.call
       ctx.S         GVC_SEES.of(who)
       ctx.rosterId  the signed-in person's roster id, or null
       ctx.jobs      the jobs this person's lists hold (built and scoped)
       ctx.houses    the house listings that are their development (dev_projects.house_listing_id)
     GVC_SHOWINGS_LINE.html(items, esc) → '' for none; a row that opens the listing for one; a row that opens the addresses for more

   For the people who can answer: whoever may add feedback to any showing, on the listings in their own states, and an agent on
   the listings they may add to (GVC_SEES.onListing: the confirmed agents, or the one Asana suggests while nobody is). Nobody
   else's Overview asks anything.
   A building's unit counts like any listing (GVC_WS.buildJobs marks it unitOf); a one-house development is found through its house.
   What waits is assets/js/showings.js's rule. A read that fails gives null, never "none" (html draws nothing for it). No feedback text is read.
   Needs: showings.js, who-sees.js.
   ============================================================ */
(function (global) {
  'use strict';
  var DAYS = 15, KEYS = 20, SHOWN = 5;   // 20 keys a request, as the Calendar page

  function listings(ctx) {
    var S = ctx.S, all = S.can('addFeedback'), out = {};
    if (!all && !(S.view === 'agent' && ctx.rosterId)) return null;
    var mineAt = function (x) { return all || global.GVC_SEES.onListing(x, ctx.rosterId); };
    var own = {}; ctx.jobs.forEach(function (j) { if (j.type !== 'development') own[j.id] = true; });
    ctx.jobs.forEach(function (j) {
      if (j.side === 'buy') return;   // our own purchases are on none of the Overview's lists
      var id = j.type === 'development' ? j.house && j.house.id : j.devProjectId && !j.ownListing && !j.unitOf && ctx.houses.indexOf(j.id) === -1 ? null : j.id;
      if (S.markets && S.markets.indexOf(j.market) === -1) return;
      if (j.type !== 'development') { if (id && mineAt(j)) out[id] = j; return; }
      // a lot's houses that aren't listings yet, each by its own agents (the development's are everyone's on it), the other house by its own name and page
      var homes = j.homes || [];
      homes.forEach(function (h) { if (mineAt(h)) out[h.id] = h.id === id ? j : h; });
      if (id && !own[id] && !homes.some(function (h) { return h.id === id; }) && mineAt(j.house.agentIds ? j.house : j)) out[id] = j;
    });
    return Object.keys(out).length ? out : null;
  }

  function load(ctx) {
    var R = global.GVC_SHOWINGS, mine = listings(ctx), now = Date.now();
    if (!mine) return Promise.resolve([]);
    var today = R.dayOf(now), from = R.addDays(today, -DAYS);
    return Promise.all([
      ctx.call('/rest/v1/calendar_events?select=event_key,kind,starts_at,ends_at,cancelled,market,property_id,notes_feedback&kind=eq.listing_showing&starts_at=gte.' + from +
        '&starts_at=lte.' + encodeURIComponent(new Date(now).toISOString()) + '&order=starts_at.desc&limit=500'),
      ctx.call('/rest/v1/typed_showings?select=id,event_key,property_id,shown_on,separate,created_at&shown_on=gte.' + from + '&order=shown_on.desc&limit=500')
    ]).then(function (r) {
      var ours = function (e) { return !!mine[e.property_id]; };
      var list = R.join((r[0] || []).filter(ours), (r[1] || []).filter(ours)), maybe = R.waiting(list, [], today), keys = [], asks = [];
      maybe.forEach(function (e) { keys.push(e.event_key); if (e.written) keys.push(e.written.event_key); });
      for (var i = 0; i < keys.length; i += KEYS) {
        asks.push(ctx.call('/rest/v1/showing_feedback?select=event_key,created_at&event_key=in.(' +
          encodeURIComponent(keys.slice(i, i + KEYS).map(function (k) { return '"' + k.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"'; }).join(',')) + ')'));
      }
      return Promise.all(asks).then(function (parts) {
        var said = [].concat.apply([], parts).map(function (f) { return { event_key: f.event_key, created_at: f.created_at, text: 'said' }; });   // a line is never blank (0032)
        var by = {};
        R.waiting(maybe, said, today).forEach(function (e) { by[e.property_id] = (by[e.property_id] || 0) + 1; });
        return Object.keys(by).map(function (id) { return { job: mine[id], id: id, n: by[id] }; }).sort(function (a, b) { return a.job.name < b.job.name ? -1 : 1; });
      });
    }).catch(function () { return null; });
  }

  function html(items, esc) {
    var n = (items || []).reduce(function (t, x) { return t + x.n; }, 0);
    if (!n) return '';
    var to = function (x) { return esc(x.job.href) + '#showingsCard'; }, icon = '<i class="ph ph-chat-circle-text" aria-hidden="true"></i>';
    var words = function (name, raw, says) { return '<span><b' + (raw ? ' data-raw' : '') + '>' + name + '</b> <span class="ln-b soon">' + says + '</span></span>'; };
    if (items.length === 1) return '<a class="ln" id="fbWait" href="' + to(items[0]) + '">' + icon + words(esc(items[0].job.name), true, esc(global.GVC_SHOWINGS.waitingLine(n))) + '</a>';
    return '<details id="fbWait"><summary class="ln">' + icon + words(n + ' showings', false, 'Need feedback') + '<i class="ph ph-caret-right ln-go" aria-hidden="true"></i></summary><ul>' +
      items.slice(0, SHOWN).map(function (x) { return '<li><a class="link" href="' + to(x) + '" data-raw>' + esc(x.job.name) + '</a></li>'; }).join('') +
      (items.length > SHOWN ? '<li>and more</li>' : '') + '</ul></details>';
  }

  global.GVC_SHOWINGS_LINE = { load: load, html: html };
})(window);
