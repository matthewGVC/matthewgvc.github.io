/* ============================================================
   CALENDAR PAGE — our showings, open houses and other work dates (stage 10, Task 7).

   Two halves in one file:

     GVC_CAL                   the parts the Calendar page and a listing's Showings card share
       GVC_CAL.when(ev)        → "2:30 PM ET" (or "All day"), in the event's own market's time zone
       GVC_CAL.dayKey(ev)      → "2026-12-11", the event's day in that zone
       GVC_CAL.identity()      → Promise<{ me, rosterId, uid }>: who is signed in, their roster id, their user id
       GVC_CAL.loadFeedback(q) → the showing_feedback rows for a query ('' = all, newest last; at most the newest 2000)
       GVC_CAL.canAdd(who, ev, deal) / canRemove(who, fb)
       GVC_CAL.detailHtml(who, ev, lines, deal)   → an event's feedback and its add box
       GVC_CAL.wire(host, done)             → the add and remove buttons inside host; done() redraws after a change
       GVC_CAL.removedHtml(rows)            → the feedback of events no longer on the calendar

     the page itself            runs only where #calBoard exists (workspace/calendar/)

   Nothing here writes to Google: the browser reads calendar_events and showing_feedback, adds feedback
   through add_feedback(), removes its own, and nothing else (D143).

   What the team typed (a title, a location, a feedback line) is drawn inside data-words="raw", so
   words.js never rewrites it ("[DE - John]" stays as written). The page's own words go through words.js.
   Who sees what (stage 8): the page builds the jobs (GVC_WS.buildJobs) and asks GVC_SEES.eventInScope for each event with its deal's job;
   an event tied to a deal that isn't found is hidden. Feedback follows the events that show, and "Removed from the calendar" is for
   every-state views only.
   Needs: markets.js, words.js, supabase-config.js, property-library.js, roster.js, who-sees.js, places.js, workspace-data.js, workspace-shell.js.
   ============================================================ */
(function (global) {
  'use strict';
  var P = global.GVC_PROPS, MK = global.GVC_MARKETS, esc = global.GVC_ESC;
  var doc = global.document;

  /* ---------- time, in the event's own market's zone ---------- */
  function zoneOf(ev) { return MK ? MK.timeZone(ev && ev.market) : 'America/New_York'; }
  function zoneWord(ev) { return MK ? MK.zoneLabel(ev && ev.market) : 'ET'; }
  function dayKeyAt(ms, zone) { return new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms)); }
  function dayKey(ev) { return dayKeyAt(Date.parse(ev.starts_at), zoneOf(ev)); }
  function timeOf(iso, zone) { return new Intl.DateTimeFormat('en-US', { timeZone: zone, hour: 'numeric', minute: '2-digit' }).format(new Date(iso)); }
  function when(ev) {
    if (ev.all_day) return 'All day';
    return timeOf(ev.starts_at, zoneOf(ev)) + ' ' + zoneWord(ev);
  }
  function dayWords(key) {   // "2026-12-11" → "Friday, December 11"
    var p = key.split('-');
    return new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric' }).format(Date.UTC(+p[0], +p[1] - 1, +p[2]));
  }
  function shortDay(iso) { return new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric' }).format(new Date(iso)); }

  /* ---------- who is signed in ---------- */
  var ident = null;
  function userId() {
    var cfg = global.GVC_SUPABASE;
    return P.accessToken().then(function (t) {
      return fetch(cfg.url + '/auth/v1/user', { headers: { apikey: cfg.publishableKey, authorization: 'Bearer ' + t } });
    }).then(function (r) { return r.ok ? r.json() : {}; }).then(function (u) { return u && u.id || null; }, function () { return null; });
  }
  function identity() {
    if (ident) return ident;
    ident = P.whoAmI().catch(function () { return {}; }).then(function (me) {
      me = me || {};
      // invites is the owner's to read, so the database answers for the member (my_roster_id, migration 0032);
      // the roles that may always add feedback need no roster id
      var roster = ADDERS.indexOf(me.role) !== -1 ? Promise.resolve(null)
        : P.call('/rest/v1/rpc/my_roster_id', { method: 'POST', body: '{}' }).then(function (r) { return typeof r === 'string' ? r : null; }, function () { return null; });
      return Promise.all([roster, userId()]).then(function (r) { return { me: me, rosterId: r[0], uid: r[1] }; });
    });
    return ident;
  }

  /* ---------- reads ---------- */
  var FB_COLS = 'id,event_key,property_id,text,by_initials,by_user,created_at';
  function loadFeedback(query) {
    return P.call('/rest/v1/showing_feedback?select=' + FB_COLS + (query ? '&' + query : '') + '&order=created_at.desc&limit=2000')
      // newest first from the database, so a long history drops its oldest rows, never its newest; the page wants oldest first
      .then(function (r) { return (r || []).slice().reverse(); }, function () { return []; });
  }

  /* ---------- who may add or remove ---------- */
  var ADDERS = ['owner', 'admin', 'ops'];   // add_feedback(): these, and the showing's own agents
  function canAdd(who, ev, deal) {
    if (!who || !who.me || !who.me.role) return false;
    if (who.me.role === 'shared') return false;   // read-only (Q17)
    if (ADDERS.indexOf(who.me.role) !== -1) return true;
    var id = who.rosterId;
    return !!id && ((ev.agent_ids || []).indexOf(id) !== -1 || !!(deal && (deal.agentIds || []).indexOf(id) !== -1));
  }
  function canRemove(who, fb) { return !!who && !!who.me && (who.me.role === 'owner' || (!!who.uid && fb.by_user === who.uid)); }

  /* ---------- an event's feedback and its add box ---------- */
  function lineHtml(who, fb) {
    var rm = canRemove(who, fb) ? ' <button class="cal-rm" type="button" data-rm="' + esc(fb.id) + '" aria-label="Remove your feedback line">Remove</button>' : '';
    return '<li><span class="cal-fbt" data-words="raw">' + esc(fb.text) + '</span><small>' + esc(fb.by_initials) + ' · ' + esc(shortDay(fb.created_at)) + rm + '</small></li>';
  }
  function detailHtml(who, ev, lines, deal) {
    var notes = (ev.notes_feedback || []).map(function (n) {
      return '<li><span class="cal-fbt" data-words="raw">' + esc(n.text) + '</span><small>From the calendar' + (n.at ? ' · ' + esc(shortDay(n.at)) : '') + '</small></li>';
    }).join('');
    var mine = (lines || []).map(function (fb) { return lineHtml(who, fb); }).join('');
    // a cancelled date takes no new feedback; the prompt names what happened
    var ask = { listing_showing: 'How did the showing go?', buyer_showing: 'How did the showing go?', open_house: 'How did the open house go?' }[ev.kind] || 'How did it go?';
    var box = canAdd(who, ev, deal) && !ev.cancelled
      ? '<div class="cal-add"><input class="inp" type="text" maxlength="2000" data-fbtext placeholder="' + ask + '" aria-label="Add feedback">' +
        '<button class="b sm primary" type="button" data-fbadd="' + esc(ev.event_key) + '">Add feedback</button></div><p class="cal-msg" role="alert"></p>' : '';
    return '<div class="cal-detail" data-ev="' + esc(ev.event_key) + '">' +
      (notes || mine ? '<ul class="cal-fl">' + notes + mine + '</ul>' : '<p class="soft cal-none">No feedback yet.</p>') + box + '</div>';
  }
  function wire(host, done) {
    host.addEventListener('click', function (e) {
      var rm = e.target.closest('[data-rm]'), add = e.target.closest('[data-fbadd]');
      if (rm) {
        rm.disabled = true;
        P.call('/rest/v1/showing_feedback?id=eq.' + encodeURIComponent(rm.getAttribute('data-rm')), { method: 'DELETE' })
          .then(function () { return done(); }, function (err) { rm.disabled = false; say(rm, err); });
      } else if (add) {
        var box = add.closest('.cal-add'), input = box.querySelector('[data-fbtext]'), text = input.value.trim();
        if (!text) { say(add, { message: 'Write the feedback first.' }); return; }
        add.disabled = true;
        P.call('/rest/v1/rpc/add_feedback', { method: 'POST', body: JSON.stringify({ p_event_key: add.getAttribute('data-fbadd'), p_text: text }) })
          .then(function () { return done(add.getAttribute('data-fbadd')); }, function (err) { add.disabled = false; say(add, err); });
      }
    });
    host.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && e.target.matches && e.target.matches('[data-fbtext]')) {
        e.preventDefault();
        var b = e.target.closest('.cal-add').querySelector('[data-fbadd]'); if (b) b.click();
      }
    });
  }
  function say(el, err) {
    var w = el.closest('.cal-detail'), m = w && w.querySelector('.cal-msg');
    var words = global.GVC_WORDS && GVC_WORDS.refused(err) ? 'Only the owner, admins, ops managers and the showing\'s agents can add feedback.' : (err && err.message) || 'That didn\'t save.';
    if (m) m.textContent = words;
  }

  /* feedback of events that are no longer on the calendar and never had a deal */
  function removedHtml(rows) {
    return rows.map(function (fb) { return '<li><span class="cal-fbt" data-words="raw">' + esc(fb.text) + '</span><small>' + esc(fb.by_initials) + ' · ' + esc(shortDay(fb.created_at)) + '</small></li>'; }).join('');
  }

  global.GVC_CAL = { when: when, dayKey: dayKey, dayKeyAt: dayKeyAt, dayWords: dayWords, zoneOf: zoneOf, identity: identity, loadFeedback: loadFeedback,
    canAdd: canAdd, canRemove: canRemove, detailHtml: detailHtml, wire: wire, removedHtml: removedHtml, shortDay: shortDay };

  /* ============================================================
     the page
     ============================================================ */
  if (!doc || !doc.getElementById('calBoard')) return;

  var $ = function (id) { return doc.getElementById(id); };
  var EV_COLS = 'id,event_key,title,location,starts_at,ends_at,all_day,kind,cancelled,market,agent_ids,place_id,property_id,notes_feedback';
  var KIND_GROUP = { listing_showing: 'showing', buyer_showing: 'showing', open_house: 'open', other_work: 'other' };
  var EV_PAGE = 1000;
  var f = { market: '', agent: '', kind: '' };
  var earlierDays = 0, events = [], deals = {}, fbs = [], removed = [], who = null, open = {}, started = false;
  var S = null, jobsById = {}, unbuilt = {};

  var shell = global.GVC_SHELL.mount({ noDrive: true });

  // signed out, not on the team or not loading: one card in place of the board, and a lead that doesn't say "Loading"
  function gate(title, text, button) {
    $('board').hidden = true; $('gate').hidden = false;
    $('lead').textContent = 'Showings, open houses and team dates from the team\'s calendars.';
    $('gate').innerHTML = '<div class="card empty"><b>' + esc(title) + '</b>' + esc(text) +
      (button ? '<div style="margin-top:14px"><button class="b primary" type="button" id="gateBtn">' + esc(button) + '</button></div>' : '') + '</div>';
    if ($('gateBtn')) $('gateBtn').addEventListener('click', function () { P.askSignIn('Sign in to open the workspace.').then(function (ok) { if (ok) location.reload(); }); });
  }

  /* market buttons (My call 2): every-state views "All · NYC · NJ · FL"; James "Both · NJ · FL"; one state, none, and the shared sign-in none */
  function marketCodes() {
    if (!S || S.view === 'shared') return null;
    if (S.markets === null) return { codes: [''].concat(MK.CODES), all: 'All' };
    if (S.markets.length > 1) return { codes: [''].concat(S.markets), all: 'Both' };
    return null;
  }
  function marketTabs() {
    var t = marketCodes();
    $('mkt').hidden = !t;
    $('mkt').innerHTML = !t ? '' : t.codes.map(function (c) {
      return '<button type="button" aria-pressed="' + (c === f.market) + '" data-v="' + c + '">' + (c || t.all) + '</button>';
    }).join('');
  }
  function kindTabs() {
    var list = [['', 'All types'], ['showing', 'Showings'], ['open', 'Open houses'], ['other', 'Other']];
    $('kind').innerHTML = list.map(function (k) { return '<button type="button" aria-pressed="' + (k[0] === f.kind) + '" data-v="' + k[0] + '">' + k[1] + '</button>'; }).join('');
  }

  function readEvents() {
    var since = new Date(Date.now() - 36 * 3600e3 - earlierDays * 864e5).toISOString();
    /* never past 12 months ahead: the desktop helper stores nothing later (helper/calendar/read.js AHEAD), and an
       open end once made this page read thousands of rows of repeating meetings dated years away */
    var until = new Date(Date.now() + 366 * 864e5).toISOString();
    var base = '/rest/v1/calendar_events?select=' + EV_COLS + '&starts_at=gte.' + encodeURIComponent(since) + '&starts_at=lte.' + encodeURIComponent(until) + '&order=starts_at.asc,id.asc&limit=' + EV_PAGE;
    // one request returns at most EV_PAGE rows: keep asking, the next page each time, until a short page comes back (as helper/supabase.js does)
    var rows = [];
    function next(offset) {
      return P.call(base + '&offset=' + offset).then(function (r) {
        r = r || [];
        rows = rows.concat(r);
        return r.length < EV_PAGE ? rows : next(offset + EV_PAGE);
      });
    }
    return next(0);
  }
  // feedback of the last 90 days on an event that has no deal and no row any more: ask which of those keys still have a row
  function readRemoved(all) {
    var cut = Date.now() - 90 * 864e5;
    var cand = all.filter(function (x) { return !x.property_id && Date.parse(x.created_at) >= cut; });
    var keys = cand.map(function (x) { return x.event_key; }).filter(function (k, i, a) { return a.indexOf(k) === i; });
    if (!keys.length) return Promise.resolve([]);
    var jobs = [], here = {};
    for (var i = 0; i < keys.length; i += 20) {
      var q = keys.slice(i, i + 20).map(function (k) { return '"' + k.replace(/"/g, '\\"') + '"'; }).join(',');
      jobs.push(P.call('/rest/v1/calendar_events?select=event_key&event_key=in.(' + encodeURIComponent(q) + ')').then(function (rows) { (rows || []).forEach(function (r) { here[r.event_key] = 1; }); }));
    }
    return Promise.all(jobs).then(function () { return cand.filter(function (x) { return !here[x.event_key]; }); });
  }

  /* the jobs, built as the Overview builds them, so every deal an event can be tied to has its market, stage and development (archived ones too:
     an event on a closed deal is hidden for an agent by inList, and stays for people who see archived work) */
  var PROP_COLS = 'id,slug,label,core,kind,market,stage,stage_source,de,de_status,de_stage,de_listing_id,dev_project_id,drive_folder,folder_state,scan,asana_gid,asana,milestones,match,version,place_id,side,created_at';
  function readJobs() {
    return Promise.all([
      P.call('/rest/v1/properties?select=' + PROP_COLS + '&stage=not.is.null'),
      P.call('/rest/v1/pitches?select=*'),
      P.call('/rest/v1/dev_projects?select=*'),
      // properties with no stage aren't built into jobs (they aren't on the Overview): read apart, so an event tied to one isn't lost
      P.call('/rest/v1/properties?select=id,slug,label,core&stage=is.null').catch(function () { return []; })
    ]).then(function (r) {
      var props = r[0] || [], today = global.GVC_WS.today(new Date());
      jobsById = {}; deals = {}; unbuilt = {};
      global.GVC_WS.buildJobs({ properties: props, pitches: r[1] || [], devProjects: r[2] || [] }, today, { archived: true }).forEach(function (j) {
        jobsById[j.id] = j;
        // a one-house development folds its house listing into the development's job: the house's own id finds that job too
        // (the house is the development's unit: found as a unit, so it is listed only in the house's own state, Q1/Q4 + Q34)
        if (j.house && j.house.id) {
          var hp = props.filter(function (p) { return p.id === j.house.id; })[0];
          jobsById[j.house.id] = Object.assign({}, j, { devProjectId: j.devProjectId || j.id, market: (hp && hp.market) || j.market });
        }
      });
      props.concat(r[3] || []).forEach(function (p) { deals[p.id] = { id: p.id, slug: p.slug, label: p.label, agentIds: (p.core && p.core.agentIds) || [] }; });
      (r[3] || []).forEach(function (p) { if (!jobsById[p.id]) unbuilt[p.id] = true; });
    });
  }
  /* an event shows when GVC_SEES says so: tied to a deal, that deal's job must pass inList; a tied event whose job isn't found is hidden,
     except one tied to a property with no stage (never built into a job): the every-state views (owner, admin, marketing) keep those, narrow views don't */
  function scoped(rows) {
    return rows.filter(function (e) {
      var job = e.property_id ? jobsById[e.property_id] : null;
      if (e.property_id && !job && unbuilt[e.property_id] && (S.view === 'owner' || S.view === 'full')) return true;
      return S.eventInScope(e, job);
    });
  }
  /* feedback follows the events that show (never one on a hidden event); the removed-date section only in every-state views */
  function shape(allFbs, shown) {
    var keys = {};
    shown.forEach(function (e) { keys[e.event_key] = 1; });
    fbs = allFbs.filter(function (x) { return keys[x.event_key]; });
    return S.markets === null ? readRemoved(allFbs).catch(function () { return []; }) : Promise.resolve([]);
  }

  function read() {
    return Promise.all([readEvents(), GVC_CAL.loadFeedback(''), GVC_CAL.identity()]).then(function (r) {
      who = r[2];
      S = global.GVC_SEES.of(who.me);
      return readJobs().then(function () {
        events = scoped(r[0]);
        return shape(r[1], events);
      });
    }).then(function (rem) {
      removed = rem;
      if (!started) {
        started = true;
        var t = marketCodes(), m = who.me && who.me.market;
        // the owner opens on their own market, as the Overview does; admin and marketing open on All, James (two states) on "Both",
        // and a one-state ops manager has no tabs
        if (t && S.view === 'owner' && m && MK.CODES.indexOf(m) !== -1) f.market = m;
      }
      $('gate').hidden = true; $('board').hidden = false;
      paint();
      reviewLink();
    });
  }
  function reload() {
    return readEvents().then(function (e) { events = scoped(e); return GVC_CAL.loadFeedback(''); }).then(function (x) { return shape(x, events); }).then(function (r) { removed = r; paint(); });
  }

  function peopleOptions() {
    var seen = {};
    events.forEach(function (e) { (e.agent_ids || []).forEach(function (a) { seen[a] = 1; }); });
    var list = Object.keys(seen).map(function (id) { var a = global.GVC_AGENT && GVC_AGENT(id); return a ? { id: id, name: a.name } : null; }).filter(Boolean)
      .sort(function (a, b) { return a.name < b.name ? -1 : 1; });
    var sel = $('agent');
    sel.innerHTML = '<option value="">All agents</option>' + list.map(function (a) { return '<option value="' + esc(a.id) + '">' + esc(a.name) + '</option>'; }).join('');
    if (!seen[f.agent]) f.agent = '';
    sel.value = f.agent;
  }

  function visible() {
    return events.filter(function (e) {
      return (!f.market || e.market === f.market) && (!f.agent || (e.agent_ids || []).indexOf(f.agent) !== -1) && (!f.kind || KIND_GROUP[e.kind] === f.kind);
    });
  }

  function rowHtml(e) {
    var d = e.property_id && deals[e.property_id], mine = fbs.filter(function (x) { return x.event_key === e.event_key; });
    var count = mine.length + (e.notes_feedback || []).length;
    var where = d ? '<a class="cal-place" href="../job/?listing=' + encodeURIComponent(d.slug) + '">' + esc(d.label) + '</a>'
      : e.kind === 'buyer_showing' ? '<span class="cal-place">Buyer-side</span>' : '';
    var agents = (e.agent_ids || []).length ? GVC_FACES(e.agent_ids) : '';
    var on = !!open[e.event_key];
    return '<li class="cal-row' + (e.cancelled ? ' cancelled' : '') + '" data-key="' + esc(e.event_key) + '">' +
      '<div class="cal-main"><div class="cal-time">' + esc(when(e)) + '</div>' +
      '<div class="cal-what"><button class="cal-t" type="button" data-tog aria-expanded="' + on + '"><span class="cal-ttl" data-words="raw">' + esc(e.title) + '</span></button>' +
      '<div class="cal-meta">' + (e.cancelled ? '<span class="chip stale">Cancelled</span>' : '') + '<span class="chip made">' + esc(GVC_WORDS.kind(e.kind)) + '</span>' + where +
      (e.location ? '<span class="cal-loc" data-words="raw">' + esc(e.location) + '</span>' : '') + '</div></div>' +
      '<div class="cal-side">' + agents + '<button class="cal-n' + (count ? '' : ' zero') + '" type="button" data-tog aria-expanded="' + on + '" aria-label="Feedback: ' + count + '"><i class="ph ph-chat-text" aria-hidden="true"></i>' + (count || '') + '</button></div></div>' +
      '<div class="cal-more"' + (on ? '' : ' hidden') + '>' + (on ? GVC_CAL.detailHtml(who, e, mine, d) : '') + '</div></li>';
  }
  // a day's head: Today and Tomorrow are named, the rest by weekday; the date is the big figure
  function dayHead(k, zone) {
    var p = k.split('-'), at = Date.UTC(+p[0], +p[1] - 1, +p[2]);
    var fmt = function (o) { return new Intl.DateTimeFormat('en-US', Object.assign({ timeZone: 'UTC' }, o)).format(at); };
    var now = Date.now(), name = k === dayKeyAt(now, zone) ? 'Today' : k === dayKeyAt(now + 864e5, zone) ? 'Tomorrow' : '';
    return '<h3 class="cal-dh' + (name === 'Today' ? ' today' : '') + '"><span class="cal-dow">' + esc(name || fmt({ weekday: 'long' })) + '</span> <span class="cal-dom">' + esc(fmt({ day: 'numeric' })) +
      '</span> <span class="cal-mon">' + esc((name ? fmt({ weekday: 'long' }) + ', ' : '') + fmt({ month: 'long' })) + '</span></h3>';
  }
  function dayBlocks(list, desc) {
    var days = [], by = {};
    list.forEach(function (e) { var k = dayKey(e); if (!by[k]) { by[k] = []; days.push(k); } by[k].push(e); });
    days.sort(); if (desc) days.reverse();
    return days.map(function (k) {
      var rows = by[k].slice().sort(function (a, b) { return desc ? (a.starts_at < b.starts_at ? 1 : -1) : (a.starts_at < b.starts_at ? -1 : 1); });
      return '<section class="cal-day">' + dayHead(k, zoneOf(rows[0])) + '<ul class="cal-list">' + rows.map(rowHtml).join('') + '</ul></section>';
    }).join('');
  }

  function paint() {
    peopleOptions(); marketTabs(); kindTabs();
    var list = visible(), today = {};
    var isUp = function (e) { var z = zoneOf(e); today[z] = today[z] || dayKeyAt(Date.now(), z); return dayKey(e) >= today[z]; };
    var up = list.filter(isUp), past = list.filter(function (e) { return !isUp(e); });
    var html = up.length ? dayBlocks(up, false) : '<div class="empty cal-empty"><b>No dates in this view.</b></div>';
    $('days').innerHTML = html;
    var more = $('earlier');
    $('earlierBox').hidden = false;
    more.textContent = earlierDays ? 'Show 30 more days' : 'Show the last 30 days';
    $('pastDays').innerHTML = earlierDays ? (past.length ? '<h2 class="cal-eh">Earlier</h2>' + dayBlocks(past, true) : '<p class="soft cal-none">Nothing earlier in these ' + earlierDays + ' days.</p>') : '';
    $('removedCard').hidden = !removed.length;
    $('removedList').innerHTML = GVC_CAL.removedHtml(removed);
    // what an agent wants first: how much is on today, and how much more this week
    var todayN = 0, weekN = 0;
    up.forEach(function (e) {
      if (e.cancelled) return;
      var z = zoneOf(e), a = Date.parse(dayKey(e)), b = Date.parse(today[z]), d = Math.round((a - b) / 864e5);
      if (d === 0) todayN++; else if (d > 0 && d < 7) weekN++;
    });
    $('lead').textContent = (todayN ? todayN + (todayN === 1 ? ' date' : ' dates') + ' today' : 'Nothing on today') + (weekN ? ', and ' + weekN + ' more this week.' : '.');
  }

  /* ---------- clicks ---------- */
  $('mkt').addEventListener('click', function (e) { var b = e.target.closest('button'); if (b) { f.market = b.dataset.v; paint(); } });
  $('kind').addEventListener('click', function (e) { var b = e.target.closest('button'); if (b) { f.kind = b.dataset.v; paint(); } });
  $('agent').addEventListener('change', function () { f.agent = this.value; paint(); });
  $('earlier').addEventListener('click', function () { earlierDays += 30; this.disabled = true; reload().then(function () { $('earlier').disabled = false; }, function () { $('earlier').disabled = false; }); });
  $('board').addEventListener('click', function (e) {
    var t = e.target.closest('[data-tog]');
    if (!t) return;
    var li = t.closest('.cal-row'), key = li.getAttribute('data-key');
    if (open[key]) delete open[key]; else open[key] = 1;
    var ev = events.filter(function (x) { return x.event_key === key; })[0];
    var d = ev && ev.property_id && deals[ev.property_id], on = !!open[key], box = li.querySelector('.cal-more');
    li.querySelectorAll('[data-tog]').forEach(function (b) { b.setAttribute('aria-expanded', on); });
    box.hidden = !on;
    box.innerHTML = on && ev ? GVC_CAL.detailHtml(who, ev, fbs.filter(function (x) { return x.event_key === key; }), d) : '';
  });
  // the add and remove buttons live inside the rows, which are redrawn after each change
  function again() { return GVC_CAL.loadFeedback('').then(function (x) { return shape(x, events); }).then(function (r) { removed = r; paint(); }); }
  GVC_CAL.wire($('board'), again);

  /* ---------- Matt's list of events to check (owner only, through his computer) ---------- */
  var review = { items: [], cals: [] };
  function itemList(r) {
    // the one shape helper/calendar/review.js list() sends: { ok, items: [{ key, title, start, location, ... }], calendars: [name, ...] }
    review.items = (r && r.items) || [];
    review.cals = ((r && r.calendars) || []).filter(Boolean);
  }
  function reviewCount() { return review.items.length + review.cals.length; }
  function askReview(path, body) {
    return GVC_PROPS.accessToken().then(function (token) { return GVC_SHELL.helper('POST', path, Object.assign({ token: token }, body)); });
  }
  function reviewLink() {
    var btn = $('reviewBtn');
    btn.hidden = true;
    // pairing alone isn't enough: only the owner's sign-in gets the list, and the helper checks that again itself
    if (!who || !who.me || who.me.role !== 'owner') return;
    // the helper runs on a desktop computer only: a phone or Safari doesn't even ask (as the shell's Sync button does)
    if (typeof global.showDirectoryPicker !== 'function') return;
    GVC_SHELL.helper('GET', '/health').then(function (h) {
      if (!h || !h.paired) return;
      return askReview('/calendar/review', {}).then(function (r) {
        if (!r || r.ok !== true) return;
        itemList(r); paintReview();
      });
    }).catch(function () { /* not on Matt's computer: no link */ });
  }
  function paintReview() {
    var n = reviewCount(), btn = $('reviewBtn');
    btn.hidden = !n && $('reviewCard').hidden;
    btn.textContent = n + ' calendar event' + (n === 1 ? '' : 's') + ' to check';
    var cards = review.items.map(function (it, i) {
      var start = it.start || '';
      return '<li><div class="cal-rv"><span class="cal-ttl" data-words="raw">' + esc(it.title) + '</span>' +
        '<small data-words="raw">' + esc([start ? new Date(start).toLocaleString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '', it.location].filter(Boolean).join(' · ')) + '</small></div>' +
        '<div class="cal-rvb"><button class="b sm primary" type="button" data-rv="work" data-i="' + i + '">Work</button><button class="b sm" type="button" data-rv="personal" data-i="' + i + '">Personal</button></div></li>';
    }).join('');
    var cals = review.cals.map(function (c, i) {
      return '<li><div class="cal-rv"><span>New calendar: read it or skip it?</span><small data-words="raw">' + esc(c) + '</small></div>' +
        '<div class="cal-rvb"><button class="b sm primary" type="button" data-rv="read" data-i="' + i + '">Read</button><button class="b sm" type="button" data-rv="skip" data-i="' + i + '">Skip</button></div></li>';
    }).join('');
    $('reviewList').innerHTML = (cards + cals) || '<li class="soft">Nothing left to check.</li>';
  }
  $('reviewBtn').addEventListener('click', function () { var c = $('reviewCard'); c.hidden = !c.hidden; this.setAttribute('aria-expanded', String(!c.hidden)); });
  $('reviewList').addEventListener('click', function (e) {
    var b = e.target.closest('[data-rv]'); if (!b) return;
    var a = b.getAttribute('data-rv'), i = +b.getAttribute('data-i'), it = a === 'work' || a === 'personal' ? review.items[i] : null, cal = it ? null : review.cals[i];
    var body = it ? { key: it.key, work: a === 'work' } : { calendar: cal, read: a === 'read' };
    b.disabled = true; $('reviewMsg').textContent = '';
    askReview('/calendar/review/answer', body).then(function (r) {
      if (!r || r.ok !== true) throw new Error((r && r.error) || 'That answer wasn\'t saved.');
      if (it) review.items.splice(i, 1); else review.cals.splice(i, 1);
      paintReview();
    }).catch(function (err) { b.disabled = false; $('reviewMsg').textContent = err.message || 'That answer wasn\'t saved.'; });
  });

  /* ---------- go ---------- */
  if (!P.signedIn()) { gate('Sign in to open the Calendar', 'Use your team account.', 'Sign in'); return; }
  GVC_SHELL.onTeam().then(function (ok) {
    if (ok === null) return gate('Couldn\'t check your account', GVC_SHELL.CANT_CHECK);
    if (!ok) return gate('Not on the team list', GVC_SHELL.NOT_ON_TEAM);
    return read();
  }).catch(function (e) {
    if (e && (e.status === 404 || e.status === 400 || /does not exist|schema cache/i.test(e.message || ''))) gate('The calendar isn\'t set up yet', 'The calendar tables haven\'t been added to the database yet. Nothing is lost; the page fills in once they are.');
    else gate('The calendar couldn\'t load', (e && e.message) || 'Try again in a moment.');
  });
})(window);
