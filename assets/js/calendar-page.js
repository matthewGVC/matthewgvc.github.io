/* ============================================================
   CALENDAR PAGE — our showings, open houses and other work dates (stage 10, Task 7).

   Two halves in one file:

     GVC_CAL                   the parts the Calendar page and a listing's Showings card share
       GVC_CAL.when(ev)        → "2:30 PM ET" (or "All day"), in the event's own market's time zone
       GVC_CAL.dayKey(ev)      → "2026-12-11", the event's day in that zone
       GVC_CAL.identity()      → Promise<{ me, rosterId, uid }>: who is signed in, their roster id, their user id
       GVC_CAL.loadFeedback(q) → the showing_feedback rows for a query ('' = all, newest last; at most the newest 2000)
       GVC_CAL.canAdd(who, ev, deal) / canRemove(who, fb)
       GVC_CAL.detailHtml(who, ev, lines, deal)   → an event's feedback and its add box (lines null: the feedback couldn't be read, so it
                                              never says there is none)
       GVC_CAL.wire(host, done)             → the add and remove buttons inside host; done() redraws after a change
       GVC_CAL.removedHtml(rows)            → the feedback of events no longer on the calendar

     the page itself            runs only where #calBoard exists (workspace/calendar/)

   Nothing here writes to Google: the browser reads calendar_events and showing_feedback, adds feedback
   through add_feedback(), removes its own, and nothing else (D143).

   What the team typed (a title, a location, a feedback line) is drawn inside data-words="raw", so
   words.js never rewrites it ("[DE - John]" stays as written). The page's own words go through words.js.
   Reads (what the page shows, nothing more): events from 36 hours ago to AHEAD_DAYS ahead in one request (the desktop helper stores
   nothing later), the earlier 30 days only when asked (up to 3 months), feedback only for the events that show, and the jobs as
   a short list of columns, all started together.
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
  // one formatter per zone: building an Intl.DateTimeFormat costs far more than using one, and a page draws thousands of times
  var dayFmt = {}, timeFmt = {};
  function dayKeyAt(ms, zone) {
    var f = dayFmt[zone] || (dayFmt[zone] = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }));
    return f.format(ms);
  }
  function dayKey(ev) { return dayKeyAt(Date.parse(ev.starts_at), zoneOf(ev)); }
  function timeOf(iso, zone) {
    var f = timeFmt[zone] || (timeFmt[zone] = new Intl.DateTimeFormat('en-US', { timeZone: zone, hour: 'numeric', minute: '2-digit' }));
    return f.format(new Date(iso));
  }
  function when(ev) {
    if (ev.all_day) return 'All day';
    return timeOf(ev.starts_at, zoneOf(ev)) + ' ' + zoneWord(ev);
  }
  function dayWords(key) {   // "2026-12-11" → "Friday, December 11"
    var p = key.split('-');
    return new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric' }).format(Date.UTC(+p[0], +p[1] - 1, +p[2]));
  }
  /* the year only when it isn't this one */
  function shortDay(iso) {
    var d = new Date(iso), part = function (x, o) { return new Intl.DateTimeFormat('en-US', Object.assign({ timeZone: 'America/New_York' }, o)).format(x); };
    return part(d, part(d, { year: 'numeric' }) === part(new Date(), { year: 'numeric' }) ? { month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric', year: 'numeric' });
  }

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
      // viewing as someone (who-sees.js PREVIEWS): their roster id, by their name, so "your showings" are theirs
      var seen = me.preview ? ((global.GVC_ROSTER || []).filter(function (p) { return p.name === me.name; })[0] || {}).id || null : undefined;
      var roster = seen !== undefined ? Promise.resolve(can(me, 'addFeedback') ? null : seen) : can(me, 'addFeedback') ? Promise.resolve(null)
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
  /* who-sees.js holds the roles (addFeedback, removeFeedback, calendarReview); a showing's own agents add to theirs, and the listing's (GVC_SEES.onListing) */
  function can(me, cap, market) { return !!(global.GVC_SEES && me && global.GVC_SEES.can(me, cap, market)); }
  function canAdd(who, ev, deal) {
    if (!who || !who.me || !who.me.role) return false;
    if (who.me.role === 'shared') return false;   // read-only (Q17)
    if (can(who.me, 'addFeedback')) return can(who.me, 'addFeedback', (deal && deal.market) || ev.market || undefined);   // an ops manager in their own markets, as in the database
    var id = who.rosterId;
    if (deal && who.me.role !== 'team') deal = { agentIds: deal.agentIds };   // a name Asana only suggests counts for an agent alone, as in the database (0093)
    return !!id && ((ev.agent_ids || []).indexOf(id) !== -1 || !!(global.GVC_SEES && global.GVC_SEES.onListing && global.GVC_SEES.onListing(deal, id)));
  }
  function canRemove(who, fb) { return !!who && !!who.me && (can(who.me, 'removeFeedback') || (!!who.uid && fb.by_user === who.uid)); }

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
        '<button class="b sm primary" type="button" data-fbadd="' + esc(ev.event_key) + '">Add feedback</button></div><p class="cal-msg" role="alert">' + esc(refused[ev.event_key] || '') + '</p>' : '';
    return '<div class="cal-detail" data-ev="' + esc(ev.event_key) + '">' +
      (notes || mine ? '<ul class="cal-fl">' + notes + mine + '</ul>' : lines === null ? '' : '<p class="soft cal-none">No feedback yet.</p>') + box + '</div>';
  }
  // feedback on its way, by its event, until the card has been read again: a card drawn again meanwhile has a new button, and a press on it must not send the words twice.
  // refused: why the last try was turned down, for a card that is drawn after the answer came
  var adding = {}, refused = {};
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
        var key = add.getAttribute('data-fbadd');
        if (adding[key]) return;
        adding[key] = true; delete refused[key]; add.disabled = true;
        var free = function () { delete adding[key]; }, there = function () { return document.querySelector('[data-fbadd="' + CSS.escape(key) + '"]') || add; };
        P.call('/rest/v1/rpc/add_feedback', { method: 'POST', body: JSON.stringify({ p_event_key: key, p_text: text }) })
          .then(function () {
            var i = there().closest('.cal-add').querySelector('[data-fbtext]');
            if (i.value.trim() === text) i.value = '';   // saved: what is typed after it stays
            Promise.resolve(done(key)).then(free, free);
          }, function (err) { free(); add.disabled = false; refused[key] = wordsOf(err); say(there(), err); });
      }
    });
    host.addEventListener('input', function (e) { if (e.target.matches && e.target.matches('[data-fbtext]')) forget(e.target.closest('.cal-detail').getAttribute('data-ev')); });
    host.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && e.target.matches && e.target.matches('[data-fbtext]')) {
        e.preventDefault();
        var b = e.target.closest('.cal-add').querySelector('[data-fbadd]'); if (b) b.click();
      }
    });
  }
  function forget(key) {   // the words are being written again, or went another way: why they were turned down no longer holds
    if (!refused[key]) return;
    delete refused[key];
    document.querySelectorAll('.cal-detail').forEach(function (d) { if (d.getAttribute('data-ev') === key) { var m = d.querySelector('.cal-msg'); if (m) m.textContent = ''; } });
  }
  function wordsOf(err) {
    return global.GVC_WORDS && GVC_WORDS.refused(err) ? 'Only the owner, admins, ops managers and the showing\'s agents can add feedback.' : (err && err.message) || 'That didn\'t save.';
  }
  function say(el, err) {
    var w = el.closest('.cal-detail'), m = w && w.querySelector('.cal-msg');
    if (m) m.textContent = wordsOf(err);
  }

  /* feedback of events that are no longer on the calendar and never had a deal */
  function removedHtml(rows) {
    return rows.map(function (fb) { return '<li><span class="cal-fbt" data-words="raw">' + esc(fb.text) + '</span><small>' + esc(fb.by_initials) + ' · ' + esc(shortDay(fb.created_at)) + '</small></li>'; }).join('');
  }

  /* a location that is nothing but a meeting link reads as what it does, not as a long address: { href, label } or null.
     Only a well-formed https: address counts; a link wrapped by the mail filter is named by the site inside it. */
  function joinLabel(s) {
    var u; s = String(s == null ? '' : s).trim();
    if (!s || /\s/.test(s)) return null;
    try { u = new URL(s); } catch (e) { return null; }
    if (u.protocol !== 'https:') return null;
    var host = u.hostname.toLowerCase(), inner = u.searchParams.get('domain');
    if (/(^|\.)mimecast(protect)?\.com$/.test(host) && inner) host = String(inner).toLowerCase();
    var label = /(^|\.)meet\.google\.com$/.test(host) ? 'Join on Google Meet' : /(^|\.)zoom\.us$/.test(host) ? 'Join on Zoom'
      : /(^|\.)teams\.(microsoft|live)\.com$/.test(host) ? 'Join on Teams' : 'Open link';
    return { href: u.href, label: label };
  }

  global.GVC_CAL = { joinLabel: joinLabel, when: when, dayKey: dayKey, dayKeyAt: dayKeyAt, dayWords: dayWords, zoneOf: zoneOf, identity: identity, loadFeedback: loadFeedback,
    canAdd: canAdd, canRemove: canRemove, detailHtml: detailHtml, wire: wire, forget: forget, removedHtml: removedHtml, shortDay: shortDay };

  /* ============================================================
     the page
     ============================================================ */
  if (!doc || !doc.getElementById('calBoard')) return;
  // a script that didn't arrive says so in plain words before anything runs (the shell's shared line; if the shell itself is the one missing, this inline one)
  var NEEDS = ['GVC_PROPS', 'GVC_WS', 'GVC_SEES', 'GVC_PLACES', 'GVC_SKEL', 'GVC_PHOTO'];
  var GATE = doc.getElementById('gate'), BOARD = doc.getElementById('board');
  if (!global.GVC_SHELL) { BOARD.hidden = true; GATE.hidden = false; GATE.innerHTML = '<div class="card empty" id="couldntLoad"><b>The calendar couldn\'t load</b>Part of the page didn\'t arrive. <a class="link" id="reloadBtn" href="">Reload the page</a></div>'; doc.body.classList.add('who-ready'); return; }
  if (global.GVC_SHELL.missing(NEEDS).length) { global.GVC_SHELL.couldntLoad({ host: GATE, hide: BOARD, title: 'The calendar couldn\'t load', needs: NEEDS }); return; }

  var $ = function (id) { return doc.getElementById(id); };
  var EV_COLS = 'id,event_key,title,location,starts_at,ends_at,all_day,kind,cancelled,market,agent_ids,place_id,property_id,notes_feedback';
  var KIND_GROUP = { listing_showing: 'showing', buyer_showing: 'showing', open_house: 'open', other_work: 'other' };
  var EV_PAGE = 1000, KEY_CHUNK = 20;   // 20 keys a request: a key can run past 100 characters, and a request line has a limit
  var AHEAD_DAYS = 61;                         // how far ahead the first read goes; the calendar stores 60 days, so nothing later exists
  var MORE_DAYS = 14;                          // the page opens on today to the end of next week; "Show two more weeks" adds from the rows already read
  var EARLIER_STEP = 30, EARLIER_MAX = 90;     // the earlier control: 30 days a press, 3 presses; the calendar keeps about 3 months
  var f = { market: '', agent: '', more: 0, from: '' };   // from: the day tapped on a phone's two weeks ('' = today)
  var PHONE = global.matchMedia('screen and (max-width:720px)'), wide = !PHONE.matches, jobList = [];   // a phone draws the days as a grid and each row with its home's photo
  var anchor = Date.now();                     // every window is measured from the moment the page opened, so the slices join exactly
  var earlierDays = 0, raw = [], events = [], deals = {}, fbs = [], fbBy = {}, removed = [], who = null, open = {}, started = false;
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
    $('mktPickL').hidden = !t;   // the same choice on a phone, as its own list
    $('mktPick').innerHTML = !t ? '' : t.codes.map(function (c) { return '<option value="' + c + '"' + (c === f.market ? ' selected' : '') + '>' + (c ? esc(MK.name(c)) : t.all + ' markets') + '</option>'; }).join('');
    $('mktNow').textContent = t ? $('mktPick').selectedOptions[0].textContent : '';
  }

  /* the events starting in [from, to), soonest first (starts_at, id keeps the order stable between pages). A window holds a few
     hundred rows, so one request answers; a full page means ask for the next, as helper/supabase.js does. */
  function startOf(days) { return new Date(anchor - 36 * 3600e3 - days * 864e5).toISOString(); }
  function readEvents(from, to) {
    var base = '/rest/v1/calendar_events?select=' + EV_COLS + '&starts_at=gte.' + encodeURIComponent(from) + '&starts_at=lt.' + encodeURIComponent(to) +
      '&order=starts_at.asc,id.asc&limit=' + EV_PAGE;
    var rows = [];
    function next(offset) {
      return P.call(base + '&offset=' + offset).then(function (r) {
        r = r || [];
        rows = rows.concat(r);
        return r.length < EV_PAGE ? rows : next(offset + EV_PAGE);
      });
    }
    return next(0).then(function (all) {
      all.forEach(function (e) { e._day = dayKey(e); });   // the event's day, once: drawing and grouping read it again and again
      return all;
    });
  }

  /* feedback comes by event key, in chunks asked together: only the events that show are asked about */
  function inKeys(keys) {
    return 'event_key=in.(' + encodeURIComponent(keys.map(function (k) { return '"' + k.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"'; }).join(',')) + ')';
  }
  function chunks(list) {
    var out = [];
    for (var i = 0; i < list.length; i += KEY_CHUNK) out.push(list.slice(i, i + KEY_CHUNK));
    return out;
  }
  function readFeedbackFor(shown) {
    var seen = {}, keys = [];
    shown.forEach(function (e) { if (!seen[e.event_key]) { seen[e.event_key] = 1; keys.push(e.event_key); } });
    return Promise.all(chunks(keys).map(function (c) { return GVC_CAL.loadFeedback(inKeys(c)); })).then(function (parts) {
      return [].concat.apply([], parts);
    });
  }
  function setFeedback(rows) {
    fbs = rows; fbBy = {};
    rows.forEach(function (x) { (fbBy[x.event_key] = fbBy[x.event_key] || []).push(x); });
  }
  // feedback of the last 90 days on an event that has no deal and no row any more: the lines with no deal, then which of their keys still have a row
  function readRemoved() {
    var cut = new Date(Date.now() - 90 * 864e5).toISOString();
    return GVC_CAL.loadFeedback('property_id=is.null&created_at=gte.' + encodeURIComponent(cut)).then(function (cand) {
      var here = {}, seen = {}, keys = [];
      cand.forEach(function (x) { if (!seen[x.event_key]) { seen[x.event_key] = 1; keys.push(x.event_key); } });
      if (!keys.length) return [];
      return Promise.all(chunks(keys).map(function (c) {
        return P.call('/rest/v1/calendar_events?select=event_key&' + inKeys(c)).then(function (rows) { (rows || []).forEach(function (r) { here[r.event_key] = 1; }); });
      })).then(function () { return cand.filter(function (x) { return !here[x.event_key]; }); });
    });
  }
  // the removed-date section is for every-state views only
  function removedNow() { return S.markets === null ? readRemoved().catch(function () { return []; }) : Promise.resolve([]); }

  /* the jobs, built as the Overview builds them, so every deal an event can be tied to has its market, stage and development (archived ones too:
     an event on a closed deal is hidden for an agent by inList, and stays for people who see archived work).
     Only the columns scope and the deal link need: no pitches (an event is tied to a property, never to a pitch), no milestones, scan or Drive state,
     and from the deal's core only the agents' ids. One read of every property, split here into those with a stage and those without. */
  var PROP_COLS = 'id,slug,label,kind,market,stage,side,dev_project_id,asana_gid,unit:core->>unit,agent_ids:core->agentIds,suggested:core->suggestedAgentIds,asana_section:asana->>section,gone:asana->>gone';
  var PHONE_COLS = ',milestones,status_since:asana->>statusSince,cover:de->>cover';   // read on a phone only: a closing or an exclusive's end on its day, whether the date is the deal before's, and the photo
  var DEV_COLS = 'id,slug,label,market,status,archived_at,house_listing_id,homes:facts->homes';   // status: a possible return or finished development isn't live work (who-sees isLive)
  function readJobs() {
    return Promise.all([
      P.call('/rest/v1/properties?select=' + PROP_COLS + (wide ? '' : PHONE_COLS)),
      P.call('/rest/v1/dev_projects?select=' + DEV_COLS)
    ]).then(function (r) {
      var all = r[0] || [], props = all.filter(function (p) { return p.stage; }), byId = {}, today = global.GVC_WS.today(new Date());
      jobsById = {}; deals = {}; unbuilt = {}; jobList = [];
      all.forEach(function (p) {
        byId[p.id] = p;
        deals[p.id] = { id: p.id, slug: p.slug, label: p.label, market: p.market, agentIds: p.agent_ids || [], suggestedAgentIds: p.suggested || [], stage: p.stage || null, cover: p.cover };
      });
      global.GVC_WS.buildJobs({ properties: props, pitches: [], devProjects: r[1] || [] }, today, { archived: true }).forEach(function (j) {
        jobsById[j.id] = j; jobList.push(j);
        // a development folds the homes that aren't listings yet into its own job (D169): each home's id finds that job too
        // (a home is the development's unit: found as a unit, so it is listed only in its own state, Q1/Q4 + Q34)
        (j.homes || (j.house ? [j.house] : [])).forEach(function (h) {
          var hp = byId[h.id];
          jobsById[h.id] = Object.assign({}, j, { devProjectId: j.devProjectId || j.id, market: (hp && hp.market) || j.market });
        });
      });
      // properties with no stage aren't built into jobs (they aren't on the Overview): an event tied to one isn't lost
      all.forEach(function (p) { if (!p.stage && !jobsById[p.id]) unbuilt[p.id] = true; });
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

  /* everything starts at once: the events (they need nobody's scope), who is signed in, and, as soon as that is known, the jobs and the
     removed-date lines. Only the feedback waits, for it asks about the events that show. */
  function read() {
    var evP = readEvents(startOf(0), new Date(anchor + AHEAD_DAYS * 864e5).toISOString());
    var idP = GVC_CAL.identity().then(function (w) { who = w; S = global.GVC_SEES.of(w.me); });
    var jobsP = idP.then(readJobs), remP = idP.then(removedNow);
    return Promise.all([evP, jobsP, remP]).then(function (r) {
      raw = r[0]; removed = r[2];
      events = scoped(raw);
      return readFeedbackFor(events);
    }).then(function (x) {
      setFeedback(x);
      if (!started) {
        started = true;
        var t = marketCodes(), m = who.me && who.me.market;
        // the owner opens on their own market, as the Overview does; admin and marketing open on All, James (two states) on "Both",
        // and a one-state ops manager has no tabs
        if (t && S.view === 'owner' && m && MK.CODES.indexOf(m) !== -1) f.market = m;
      }
      $('gate').hidden = true; $('board').hidden = false;
      paint(); if (wide && PHONE.matches) turned();   // it went narrow while it was reading
      reviewLink();
    });
  }
  // the next slice back, only that slice and its feedback
  function readEarlier(days) {
    return readEvents(startOf(days), startOf(days - EARLIER_STEP)).then(function (rows) {
      var fresh = scoped(rows);
      return readFeedbackFor(fresh).then(function (x) {
        raw = raw.concat(rows); events = events.concat(fresh); earlierDays = days;
        setFeedback(fbs.concat(x));
        paint();
      });
    });
  }

  var ownFirst = false;
  function peopleOptions() {
    var seen = {};
    events.forEach(function (e) { if (!e.cancelled) (e.agent_ids || []).forEach(function (a) { seen[a] = 1; }); });
    // a phone's days hold closings and exclusives too, so whoever has one can be picked
    if (PHONE.matches && S) listingDates(nyToday(), dayAt(nyToday(), AHEAD_DAYS), true).forEach(function (x) { deals[x.job.id].agentIds.concat(deals[x.job.id].suggestedAgentIds).forEach(function (a) { seen[a] = 1; }); });
    var list = Object.keys(seen).map(function (id) { var a = global.GVC_AGENT && GVC_AGENT(id); return a ? { id: id, name: a.name } : null; }).filter(Boolean)
      .sort(function (a, b) { return a.name < b.name ? -1 : 1; });
    var sel = $('agent');
    sel.innerHTML = '<option value="">All agents</option>' + list.map(function (a) { return '<option value="' + esc(a.id) + '">' + esc(a.name) + '</option>'; }).join('');
    // an agent with showings of their own opens on them; "All agents" is one pick away
    if (!ownFirst && who && S && S.view === 'agent') {
      ownFirst = true;
      var id = who.rosterId;
      if (id && events.some(function (e) { return !e.cancelled && !isMeeting(e) && (e.agent_ids || []).indexOf(id) !== -1; })) f.agent = id;
    }
    if (!seen[f.agent]) f.agent = '';
    sel.value = f.agent;
    $('agentNow').textContent = f.agent ? sel.selectedOptions[0].textContent : 'Everyone';
  }

  /* a cancelled date is not drawn here (a cancelled showing keeps its chip and its feedback on its job's page) */
  function visible() {
    return events.filter(function (e) {
      return !e.cancelled && (!f.market || e.market === f.market) && (!f.agent || (e.agent_ids || []).indexOf(f.agent) !== -1);
    });
  }
  function isMeeting(e) { return KIND_GROUP[e.kind] === 'other'; }

  function locHtml(e) {
    if (!e.location) return '';
    var j = joinLabel(e.location);
    return j ? '<a class="cal-loc cal-join" href="' + esc(j.href) + '" target="_blank" rel="noopener" title="' + esc(e.location) + '">' + esc(j.label) + '</a>'
      : '<span class="cal-loc" data-words="raw">' + esc(e.location) + '</span>';
  }
  /* ---------- a phone ---------- */
  function phoneRow(e) {
    var d = e.property_id && deals[e.property_id], mine = fbBy[e.event_key] || [], n = mine.length + (e.notes_feedback || []).length, on = !!open[e.event_key], meet = isMeeting(e);
    var kind = meet ? '' : GVC_WORDS.kind(e.kind), at = when(e);
    return '<li class="cal-row' + (meet ? ' mt' : '') + '" data-key="' + esc(e.event_key) + '"><button class="cp" type="button" data-tog aria-expanded="' + on + '">' +
      (d ? global.GVC_PHOTO.html({ name: d.label, cover: d.cover }, { w: 240 }) : '<span class="cp-i"><i class="ph ph-' + (meet ? 'users-three' : 'eye') + '" aria-hidden="true"></i></span>') +
      '<span><b data-words="raw">' + esc(d ? d.label : GVC_WORDS.title(e.title)) + '</b><small>' + esc([kind, kind ? at.replace('All day', 'all day') : at].filter(Boolean).join(', ')) + (n ? ', ' + n + ' feedback' : '') + '</small></span>' +
      ((e.agent_ids || []).length ? GVC_FACES(e.agent_ids) : '') + '</button><div class="cal-more"' + (on ? '' : ' hidden') + '>' + (on ? phoneMore(e, mine, d) : '') + '</div></li>';
  }
  // under a row: what the calendar calls it, the ways out, then its feedback
  function phoneMore(e, mine, d) {
    return (d ? '<p data-words="raw">' + esc(GVC_WORDS.title(e.title)) + '</p>' : e.kind === 'buyer_showing' ? '<p class="soft">Buyer-side</p>' : '') + (d && !joinLabel(e.location) ? '' : locHtml(e)) +
      (d ? '<a class="cal-place" href="../job/?listing=' + encodeURIComponent(d.slug) + '">Open the listing</a>' : '') + GVC_CAL.detailHtml(who, e, mine, d);
  }
  function detailOf(e, mine, d) { return PHONE.matches ? phoneMore(e, mine, d) : GVC_CAL.detailHtml(who, e, mine, d); }
  // a closing or an exclusive's end, on its day: the Overview's Coming up line for the same listing
  function dateRow(x) {
    var d = deals[x.job.id] || {};
    return '<li class="cal-row end"><a class="cp" href="../job/?listing=' + encodeURIComponent(d.slug || '') + '">' + global.GVC_PHOTO.html({ name: x.job.name, cover: d.cover }, { w: 240 }) +
      '<span><b data-raw>' + esc(x.job.name) + '</b><small>' + (x.label === 'Contract closing' ? 'Closes' : 'Exclusive ends') + '</small></span>' + (d.agentIds.length || d.suggestedAgentIds.length ? GVC_FACES(d.agentIds.length ? d.agentIds : d.suggestedAgentIds) : '') + '</a></li>';
  }
  function dayAt(k, n) { return new Date(Date.parse(k + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10); }
  function dayName(k, o) { return GVC_WORDS.date(k, Object.assign({ long: true }, o)); }
  function nyToday() { return dayKeyAt(Date.now(), 'America/New_York'); }
  // the grid's first day: this week's Sunday
  function gridStart() { var t = nyToday(); return dayAt(t, -new Date(t + 'T00:00:00Z').getUTCDay()); }
  /* the listings whose dates go on the days: the ones the Overview lists (never finished, archived or a purchase; a development's home only with
     an exclusive of its own). Their agents come from `deals`: this page reads the agents' ids, not the whole core a job takes them from */
  function listingDates(today, last, anyone) {
    var jobs = jobList.filter(function (j) { return j.type !== 'development' && !j.closed && j.stage !== 'Archived' && j.side !== 'buy' && (!j.devProjectId || j.ownListing) && S.inList(j) && (!f.market || j.market === f.market) && (anyone || !f.agent || deals[j.id].agentIds.concat(deals[j.id].suggestedAgentIds).indexOf(f.agent) !== -1); });   // an agent Asana only suggests counts, as on the Overview (who-sees.js, isMine)
    return global.GVC_WS.comingUp(jobs, today, Math.round((Date.parse(last) - Date.parse(today)) / 864e5)).soon.filter(function (x) { return x.label === 'Contract closing' || global.GVC_WS.DATE_KEY[x.label] === 'exclusiveExpiresOn'; });
  }
  /* the two weeks, then the days from the one tapped: shows and dates on each */
  function phoneDays(shows, dates) {
    var today = nyToday(), start = gridStart(), n = 14 + f.more, on = {}, out = '';
    shows.forEach(function (e) { on[e._day] = (on[e._day] || 0) + 1; }); dates.forEach(function (x) { on[x.on] = (on[x.on] || 0) + 1; });
    if (f.from && f.from < today) f.from = '';
    $('cwRange').textContent = dayName(start) + ' to ' + dayName(dayAt(start, n - 1));
    $('cwToday').hidden = !f.from;
    for (var i = 0; i < n; i++) {
      var k = dayAt(start, i);
      out += '<button type="button" data-day="' + k + '" class="' + (k === today ? 'now' : '') + (on[k] ? ' has' : '') + '" aria-pressed="' + (k === (f.from || today)) + '"' + (k < today ? ' disabled' : '') +
        ' aria-label="' + esc(dayName(k, { weekday: 'long' }) + (on[k] ? ', ' + on[k] + ' on' : '')) + '"><b>' + (+k.slice(8)) + '</b></button>';
    }
    $('cw').innerHTML = ['S', 'M', 'T', 'W', 'T', 'F', 'S'].map(function (d) { return '<span aria-hidden="true">' + d + '</span>'; }).join('') + out;
    var from = f.from || today, keys = Object.keys(on).filter(function (k) { return k >= from; }).sort();
    return keys.map(function (k) {
      return '<section class="cal-day"><h2>' + esc(phoneDay(k, today)) + '</h2><ul class="cal-list">' +
        shows.filter(function (e) { return e._day === k; }).map(phoneRow).join('') + dates.filter(function (x) { return x.on === k; }).map(dateRow).join('') + '</ul></section>';
    }).join('') || '<div class="empty cal-empty"><b>No showings, open houses or listing dates ' + (f.from ? 'from ' + esc(dayName(f.from, { weekday: 'long' })) + ' on' : 'in the next ' + (f.more ? 'few' : 'two') + ' weeks') + '.</b></div>';
  }
  function phoneDay(k, today) { return k === today ? 'Today' : k === dayAt(today, 1) ? 'Tomorrow' : dayName(k, { weekday: 'long' }); }

  function rowHtml(e) {
    if (PHONE.matches) return phoneRow(e);
    var d = e.property_id && deals[e.property_id], mine = fbBy[e.event_key] || [];
    var count = mine.length + (e.notes_feedback || []).length;
    var where = d ? '<a class="cal-place" href="../job/?listing=' + encodeURIComponent(d.slug) + '">' + esc(d.label) + '</a>'
      : e.kind === 'buyer_showing' ? '<span class="cal-place">Buyer-side</span>' : '';
    var agents = (e.agent_ids || []).length ? GVC_FACES(e.agent_ids) : '';
    var on = !!open[e.event_key];
    return '<li class="cal-row' + (e.cancelled ? ' cancelled' : '') + '" data-key="' + esc(e.event_key) + '">' +
      '<div class="cal-main"><div class="cal-time">' + esc(when(e)) + '</div>' +
      '<div class="cal-what"><button class="cal-t" type="button" data-tog aria-expanded="' + on + '"><span class="cal-ttl" data-words="raw">' + esc(GVC_WORDS.title(e.title)) + '</span></button>' +
      '<div class="cal-meta">' + (e.cancelled ? '<span class="chip stale">Canceled</span>' : '') + (isMeeting(e) ? '' : '<span class="chip made">' + esc(GVC_WORDS.kind(e.kind)) + '</span>') + where +
      (d && !GVC_CAL.joinLabel(e.location) ? '' : locHtml(e)) + '</div></div>' +   // a linked listing already says where; only a meeting link adds to it
      '<div class="cal-side">' + agents + '<button class="cal-n' + (count ? '' : ' zero') + '" type="button" data-tog aria-expanded="' + on + '" aria-label="Feedback: ' + count + '"><i class="ph ph-chat-text" aria-hidden="true"></i>' + (count || '') + '</button></div></div>' +
      '<div class="cal-more"' + (on ? '' : ' hidden') + '>' + (on ? GVC_CAL.detailHtml(who, e, mine, d) : '') + '</div></li>';
  }
  // a day's head: Today and Tomorrow are named, the rest by weekday; the date is the big figure
  function dayHead(k, zone) {
    var p = k.split('-'), at = Date.UTC(+p[0], +p[1] - 1, +p[2]);
    var fmt = function (o) { return new Intl.DateTimeFormat('en-US', Object.assign({ timeZone: 'UTC' }, o)).format(at); };
    var now = Date.now(), name = k === dayKeyAt(now, zone) ? 'Today' : k === dayKeyAt(now + 864e5, zone) ? 'Tomorrow' : '';
    return '<h3 class="cal-dh' + (name === 'Today' ? ' today' : '') + '"><span class="cal-dow">' + esc(name || fmt({ weekday: 'long' })) + '</span> <span class="cal-dom">' + esc(fmt({ day: 'numeric' })) +
      '</span> <span class="cal-mon">' + esc((name ? fmt({ weekday: 'long' }) + ', ' : '') + fmt({ month: 'long' }) + (k.slice(0, 4) === dayKeyAt(now, zone).slice(0, 4) ? '' : ' ' + k.slice(0, 4))) + '</span></h3>';
  }
  function dayBlocks(list, desc) {
    var days = [], by = {};
    list.forEach(function (e) { var k = e._day; if (!by[k]) { by[k] = []; days.push(k); } by[k].push(e); });
    days.sort(); if (desc) days.reverse();
    return days.map(function (k) {
      var rows = by[k].slice().sort(function (a, b) { return desc ? (a.starts_at < b.starts_at ? 1 : -1) : (a.starts_at < b.starts_at ? -1 : 1); });
      return '<section class="cal-day">' + (PHONE.matches ? '<h2>' + esc(phoneDay(k, nyToday())) + '</h2>' : dayHead(k, zoneOf(rows[0]))) + '<ul class="cal-list">' + rows.map(rowHtml).join('') + '</ul></section>';
    }).join('');
  }

  /* the last day the page draws: the Sunday that ends next week, in the event's own zone, plus what "Show two more weeks" has added */
  function horizon(zone) {
    if (PHONE.matches) return dayAt(gridStart(), 13 + f.more);   // the Saturday that ends its grid
    var k = dayKeyAt(Date.now(), zone).split('-'), at = Date.UTC(+k[0], +k[1] - 1, +k[2]), dow = new Date(at).getUTCDay();
    var end = at + ((7 - dow) % 7 + 7 + f.more) * 864e5;
    return new Date(end).toISOString().slice(0, 10);
  }
  function paint() {
    peopleOptions(); marketTabs();
    if (global.GVC_SKEL) global.GVC_SKEL.done($('days'));
    var list = visible(), today = {}, last = {};
    var isUp = function (e) { var z = zoneOf(e); today[z] = today[z] || dayKeyAt(Date.now(), z); return e._day >= today[z]; };
    var inWindow = function (e) { var z = zoneOf(e); last[z] = last[z] || horizon(z); return e._day <= last[z]; };
    var ahead = list.filter(isUp), past = list.filter(function (e) { return !isUp(e); });
    var up = ahead.filter(inWindow), later = ahead.length - up.length;
    // two parts: who is showing what comes first; meetings and other dates are one tap below
    var shows = up.filter(function (e) { return !isMeeting(e); }), meets = up.filter(isMeeting);
    var through = f.more ? 'in the next ' + Math.round((14 + f.more) / 7) + ' weeks' : 'through next week';
    if (PHONE.matches) $('days').innerHTML = phoneDays(shows, listingDates(nyToday(), horizon()));
    else $('days').innerHTML = shows.length ? dayBlocks(shows, false) : '<div class="empty cal-empty"><b>No showings or open houses ' + through + '.</b></div>';
    $('meetBox').hidden = !meets.length;
    $('meetN').textContent = meets.length ? '(' + meets.length + ')' : '';
    $('meetDays').innerHTML = meets.length ? dayBlocks(meets, false) : '';
    $('later').hidden = !later && !(PHONE.matches && listingDates(nyToday(), dayAt(nyToday(), AHEAD_DAYS)).some(function (x) { return x.on > horizon(); }));
    var more = $('earlier'), atEnd = earlierDays >= EARLIER_MAX;
    $('earlierBox').hidden = false;
    more.hidden = atEnd;
    more.textContent = earlierDays ? 'Show ' + EARLIER_STEP + ' more days' : 'Show the last ' + EARLIER_STEP + ' days';
    $('pastDays').innerHTML = earlierDays ? (past.length ? '<h2 class="cal-eh">Earlier</h2>' + dayBlocks(past, true) : '<p class="soft cal-none">Nothing earlier in these ' + earlierDays + ' days.</p>') +
      (atEnd ? '<p class="soft cal-none">That\'s as far back as the calendar goes (' + Math.round(EARLIER_MAX / 30) + ' months).</p>' : '') : '';
    $('removedCard').hidden = !removed.length;
    $('removedList').innerHTML = GVC_CAL.removedHtml(removed);
    // what an agent wants first: the showings and open houses on today, and how many more this week (the lead counts what is drawn first)
    var todayN = 0, weekN = 0;
    shows.forEach(function (e) {
      var z = zoneOf(e), a = Date.parse(e._day), b = Date.parse(today[z]), d = Math.round((a - b) / 864e5);
      if (d === 0) todayN++; else if (d > 0 && d < 7) weekN++;
    });
    var n = function (k) { return k + (k === 1 ? ' showing or open house' : ' showings and open houses'); };
    $('lead').textContent = todayN ? n(todayN) + ' today' + (weekN ? ', and ' + weekN + ' more this week.' : '.') : weekN ? 'None today, ' + n(weekN) + ' this week.' : shows.length ? 'No showings or open houses this week.' : '';   // an empty list says it once, below
  }

  /* ---------- clicks ---------- */
  $('mkt').addEventListener('click', function (e) { var b = e.target.closest('button'); if (b) { f.market = b.dataset.v; paint(); } });
  $('mktPick').addEventListener('change', function () { f.market = this.value; paint(); });
  $('cw').addEventListener('click', function (e) { var b = e.target.closest('[data-day]'); if (b) toDay(b.dataset.day === nyToday() ? '' : b.dataset.day); });
  $('cwToday').addEventListener('click', function () { toDay(''); });
  function toDay(k) { f.from = k; paint(); $('cw').querySelector('[aria-pressed="true"]').focus({ preventScroll: true }); }
  PHONE.addEventListener('change', function () { if (started) turned(); });
  /* the page crossed a phone's width (a phone turned sideways, a window made narrow): the rows are drawn again round the feedback being typed,
     and a page that opened wide reads the photos and listing dates it left out */
  function turned() {
    repaint();
    if (!wide || !PHONE.matches) return;
    wide = false;
    readJobs().then(repaint, function () { wide = true; });
  }
  function repaint() {
    var words = {}, at = doc.activeElement, on = at && at.matches && at.matches('[data-fbtext]') ? at.closest('.cal-detail').dataset.ev : null;
    $('board').querySelectorAll('[data-fbtext]').forEach(function (i) { if (i.value) words[i.closest('.cal-detail').dataset.ev] = i.value; });
    paint();
    $('board').querySelectorAll('[data-fbtext]').forEach(function (i) {
      var k = i.closest('.cal-detail').dataset.ev; if (k in words) i.value = words[k];
      if (k === on) i.focus({ preventScroll: true });
    });
  }
  $('later').addEventListener('click', function () { f.more += MORE_DAYS; paint(); });
  $('agent').addEventListener('change', function () { f.agent = this.value; paint(); });
  $('earlier').addEventListener('click', function () {
    var btn = this, on = function () { btn.disabled = false; };
    btn.disabled = true;
    readEarlier(earlierDays + EARLIER_STEP).then(on, function () {
      on();
      var p = document.createElement('p'); p.className = 'soft cal-none'; p.id = 'earlierFail'; p.textContent = 'We couldn\'t load those days. Try again.';
      var old = $('earlierFail'); if (old) old.remove();
      $('pastDays').appendChild(p);
    });
  });
  $('board').addEventListener('click', function (e) {
    var t = e.target.closest('[data-tog]');
    if (!t) return;
    var li = t.closest('.cal-row'), key = li.getAttribute('data-key');
    if (open[key]) delete open[key]; else open[key] = 1;
    var ev = events.filter(function (x) { return x.event_key === key; })[0];
    var d = ev && ev.property_id && deals[ev.property_id], on = !!open[key], box = li.querySelector('.cal-more');
    li.querySelectorAll('[data-tog]').forEach(function (b) { b.setAttribute('aria-expanded', on); });
    box.hidden = !on;
    box.innerHTML = on && ev ? detailOf(ev, fbBy[key] || [], d) : '';
  });
  // the add and remove buttons live inside the rows, which are redrawn after each change
  function again() {
    return Promise.all([readFeedbackFor(events), removedNow()]).then(function (r) { setFeedback(r[0]); removed = r[1]; paint(); });
  }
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
    if (!who || !who.me || !can(who.me, 'calendarReview')) return;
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
      return '<li><div class="cal-rv"><span class="cal-ttl" data-words="raw">' + esc(GVC_WORDS.title(it.title)) + '</span>' +
        '<small data-words="raw">' + esc([start ? new Date(start).toLocaleString('en-US', Object.assign({ timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }, dayKeyAt(Date.parse(start), 'America/New_York').slice(0, 4) === dayKeyAt(Date.now(), 'America/New_York').slice(0, 4) ? {} : { year: 'numeric' })) : '', it.location].filter(Boolean).join(' · ')) + '</small></div>' +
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
    // the board in its place, rows still to come
    $('gate').hidden = true; $('board').hidden = false;
    if (global.GVC_SKEL) global.GVC_SKEL.show($('days'), 'event', 5);
    return read();
  }).catch(function (e) {
    // the database turned the question down: plain words, its own to the console
    if (e && (e.status === 404 || e.status === 400 || e.status >= 500 || /does not exist|schema cache/i.test(e.message || ''))) {
      if (global.console) global.console.error('The calendar couldn\'t load', e);
      gate('The calendar couldn\'t load', 'Nothing is lost. If it keeps happening, tell Matt.');
      $('gate').firstChild.insertAdjacentHTML('beforeend', ' <a class="link" id="reloadBtn" href="' + esc(global.location.pathname + global.location.search) + '">Reload the page</a>');
    }
    else { global.GVC_SHELL.couldntLoad({ host: GATE, hide: BOARD, title: 'The calendar couldn\'t load', e: e, needs: NEEDS }); $('lead').textContent = 'Showings, open houses and team dates from the team\'s calendars.'; }
  });
})(window);
