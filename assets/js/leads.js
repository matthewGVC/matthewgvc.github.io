/* ============================================================
   LEADS — what the workspace says about where leads come from (stage 11d, part 1).

   The desktop app reads Follow Up Boss once a day and stores counts only (lead_days, lead_doors, lead_state). This file
   turns those rows into the team's words: the one warning on the Overview, the Errors lines, the card on a development,
   the Sunday email's lines. Pure (no page, no network of its own), so a page, the New Dev board and the email's Node
   code load the same file: `node scripts/test-leads.js` checks it. Every sentence that reaches a screen is written here, once.

   Exported names (GVC_LEADS in a page, require('.../leads.js') in Node):
     Days (all of them New York days, 'YYYY-MM-DD', never the PC's or the browser's clock)
       nyDay(date|ms|iso)            the New York day of a moment
       addDays(day, n), daysBetween(a, b)
       WINDOW_DAYS (30), windowOf(readDay) -> { from, to }   the read day and the 29 before it
       inWindow(day, readDay), sumWindow(rows, readDay)      rows = lead_days rows { day, n } (door_id kept out of the sum's way)
       fmtDay(day, year)             '14 Dec'; the year only when it isn't `year` (default: this New York year)
     Reading what the database returned (a failed read is null, and a surface draws nothing for null)
       stateOf(rows)                 lead_state rows -> { status, listVersion, everOn, readAt, readDay, error } | null
       placesOf(rows)                lead_door_names() rows -> [{ id, label, market, devId, listUrl, paused, unnamed, lastDay, daysEver, usualGap }] | null
       doorRowsOf(rows)              the owner's lead_doors rows, as placesOf plus sources, tags and sort | null
       readState(call), readPlaces(call), readDoors(call), readUnnamedDays(call, place, readDay)
                                     call(path, init) is the page's P.call (or a stub); each resolves to what the matching *Of gives, or null on any failure
     What may be shown
       mode(state, today)            'off' (nothing, not even a sentence) | 'down' (counts were on, aren't available) | 'stale' (on, but the last
                                     good read is more than a day old: no warning, dated figures) | 'ok'
       isStale(state, today)         the last good read's New York day is before yesterday's (today = the New York day passed in)
       showsUnavailable(mode)        true for 'down' and 'stale'
     The quiet rule
       usualGap(days)                the middle value of the gaps between a place's last ten days with a lead; null under two days
       isQuiet(place, readDay), quietPlaces(places, readDay)
       usuallySentence(gap), quietSentence(place, { usually, year })
       warning(state, places, today) -> { kind: 'none' | 'unavailable' | 'quiet', text, headline, names, places }   the Overview's warning
       ownerNotes(state, today)      the owner's extra sentences under the not-available sentence (list changed, saved, last updated, last try)
       quietLines(state, places, today) -> [sentence]     the Errors page's M41 (one per quiet place), or the not-available line in its place
       unnamedSentence(n)            M42 and Matt's table: how many came in from somewhere not named yet
     Matt's table
       tableNote(state), lastLeadText(place), tableHead(state, today), pauseWord
     A development's card (Task 5) and the Sunday email (Task 6)
       people(n)                     '1 person' / '12 people'
       mostFrom(byDoor, placeCount)  'most from X' | 'all from X' | ''
       cardText(o)                   o = { mode, readDay, total, byDoor, placeCount, lastDay, year } -> the card's one paragraph
       emailRange(from, to, year), emailLine(o), EMAIL_HEAD, EMAIL_NOTE, emailUpdated(readDay)
     Fixed sentences: UNAVAILABLE, OWNER_ONLY, CLOSING, NOT_COUNTED, CANT_LOAD, LIST_CHANGED, CATCH_UP_SAVED, EDIT_BUTTON

   The words on screen never say "door" or "source" (that is the database's name for a place); a place is named by the label
   Matt gave it, which is written so that "from ___" reads right.
   ============================================================ */
(function (global, factory) {
  'use strict';
  var api = factory(global);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else global.GVC_LEADS = api;
})(typeof window !== 'undefined' ? window : globalThis, function (global) {
  'use strict';

  var ZONE = 'America/New_York';
  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var WINDOW_DAYS = 30;
  var STATUSES = ['new', 'saved', 'changed', 'on'];

  /* ---------- days ---------- */
  var fmt = typeof Intl !== 'undefined' ? new Intl.DateTimeFormat('en-US', { timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }) : null;
  function nyDay(d) {
    var date = d instanceof Date ? d : new Date(d);
    if (isNaN(date.getTime())) return null;
    var p = {};
    fmt.formatToParts(date).forEach(function (x) { p[x.type] = x.value; });
    return p.year + '-' + p.month + '-' + p.day;
  }
  function parts(day) { var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(day || '')); return m ? [+m[1], +m[2], +m[3]] : null; }
  function utc(day) { var p = parts(day); return p ? Date.UTC(p[0], p[1] - 1, p[2]) : NaN; }
  function addDays(day, n) { return new Date(utc(day) + n * 864e5).toISOString().slice(0, 10); }
  function daysBetween(a, b) { return Math.round((utc(b) - utc(a)) / 864e5); }
  function windowOf(readDay) { return { from: addDays(readDay, -(WINDOW_DAYS - 1)), to: readDay }; }
  function inWindow(day, readDay) { var d = String(day || '').slice(0, 10), w = windowOf(readDay); return d >= w.from && d <= w.to; }
  function sumWindow(rows, readDay) {
    return (rows || []).reduce(function (t, r) { return inWindow(r.day, readDay) ? t + (+r.n || 0) : t; }, 0);
  }
  function fmtDay(day, year) {
    var p = parts(day);
    if (!p) return '';
    var y = year || +nyDay(new Date()).slice(0, 4);
    return p[2] + ' ' + MON[p[1] - 1] + (p[0] !== y ? ' ' + p[0] : '');
  }

  /* ---------- reading what the database returned ---------- */
  function stateOf(rows) {
    var r = Array.isArray(rows) ? rows[0] : rows;
    if (!r || typeof r !== 'object' || STATUSES.indexOf(r.status) === -1) return null;
    var at = r.read_at ? nyDay(r.read_at) : null;
    return { status: r.status, listVersion: r.list_version, everOn: !!r.ever_on, readAt: r.read_at || null, readDay: at, error: r.error || null };
  }
  function placeOf(r) {
    var gap = r.usual_gap_days == null ? null : Number(r.usual_gap_days);
    return { id: r.id, label: String(r.label == null ? '' : r.label), market: r.market || '', devId: r.dev_project_id || null, listUrl: r.fub_list_url || '',
      paused: !!r.paused, unnamed: !!r.unnamed, lastDay: r.last_lead_day ? String(r.last_lead_day).slice(0, 10) : null,
      daysEver: +r.lead_days_ever || 0, usualGap: gap != null && isFinite(gap) ? gap : null };
  }
  function placesOf(rows) { return Array.isArray(rows) && rows.length ? rows.map(placeOf) : null; }
  function doorRowsOf(rows) {
    if (!Array.isArray(rows) || !rows.length) return null;
    return rows.map(function (r) {
      var p = placeOf(r);
      p.sources = Array.isArray(r.fub_sources) ? r.fub_sources.slice() : [];
      p.tags = Array.isArray(r.fub_tags) ? r.fub_tags.slice() : [];
      p.sort = r.sort == null ? 0 : +r.sort;
      return p;
    });
  }
  function readState(call) {
    return Promise.resolve().then(function () { return call('/rest/v1/lead_state?select=status,list_version,ever_on,read_at,error&limit=1'); }).then(stateOf, function () { return null; });
  }
  function readPlaces(call) {
    return Promise.resolve().then(function () { return call('/rest/v1/rpc/lead_door_names', { method: 'POST', body: '{}' }); }).then(placesOf, function () { return null; });
  }
  function readDoors(call) {
    return Promise.resolve().then(function () {
      return call('/rest/v1/lead_doors?select=id,label,market,dev_project_id,fub_sources,fub_tags,fub_list_url,paused,unnamed,sort,last_lead_day,lead_days_ever,usual_gap_days&order=sort.asc,id.asc');
    }).then(doorRowsOf, function () { return null; });
  }
  /* one place's days inside the 30-day window (at most 30 rows); [] is a real answer, null is a failed read */
  function readUnnamedDays(call, place, readDay) {
    var w = windowOf(readDay);
    return Promise.resolve().then(function () {
      return call('/rest/v1/lead_days?select=day,n&door_id=eq.' + encodeURIComponent(place.id) + '&day=gte.' + w.from + '&day=lte.' + w.to + '&limit=1000');
    }).then(function (rows) { return Array.isArray(rows) ? rows.filter(function (r) { return inWindow(r.day, readDay); }) : null; }, function () { return null; });
  }

  /* ---------- what may be shown ---------- */
  function isStale(state, today) { return !!(state && state.readDay && state.readDay < addDays(today, -1)); }
  function mode(state, today) {
    if (!state) return 'off';
    if (state.status !== 'on') return state.everOn ? 'down' : 'off';
    if (!state.readDay) return 'down';
    return isStale(state, today) ? 'stale' : 'ok';
  }
  function showsUnavailable(m) { return m === 'down' || m === 'stale'; }

  /* ---------- the words ---------- */
  var UNAVAILABLE = 'Lead counts aren\'t available right now.';
  var OWNER_ONLY = 'Only Matt can change where leads come from.';
  var EDIT_BUTTON = 'Edit where leads come from';
  var CLOSING = 'Counts only the places we track, and not people added by hand or imported.';
  var NOT_COUNTED = 'Leads aren\'t counted for this development yet.';
  var CANT_LOAD = 'Couldn\'t load the list right now. Reload the page.';
  var LIST_CHANGED = 'The list changed. Ask Claude to run the catch-up.';
  var CATCH_UP_SAVED = 'The catch-up is saved and waiting for its checks.';
  var EMAIL_HEAD = 'Leads';
  var EMAIL_NOTE = 'Counts only the places we track.';
  var pauseWord = 'Paused';

  function words() { return global.GVC_WORDS || (typeof require === 'function' ? require('./words.js') : null); }
  function people(n) { return n + (n === 1 ? ' person' : ' people'); }
  function lastUpdated(readDay, year) { return 'Lead counts were last updated ' + fmtDay(readDay, year) + '.'; }
  function emailUpdated(readDay, year) { return lastUpdated(readDay, year); }

  /* ---------- the quiet rule ---------- */
  /* the middle value of the gaps between the last ten days that had a lead: fifty sign-ins at one event are one day, and one long
     outage does not stretch it; an even number of gaps takes the average of the two middle ones */
  function usualGap(days) {
    var d = (days || []).map(function (x) { return String(x).slice(0, 10); }).filter(function (x, i, a) { return a.indexOf(x) === i; }).sort().slice(-10);
    if (d.length < 2) return null;
    var gaps = [], i;
    for (i = 1; i < d.length; i++) gaps.push(daysBetween(d[i - 1], d[i]));
    gaps.sort(function (a, b) { return a - b; });
    var mid = gaps.length >> 1;
    return gaps.length % 2 ? gaps[mid] : (gaps[mid - 1] + gaps[mid]) / 2;
  }
  /* not paused, leads on at least 3 different days, and, counting to the day of the last good read, none for longer than three
     times the usual gap (the unrounded figure) and at least 7 days. No lead ever and "Not named yet" never warn. */
  function isQuiet(place, readDay) {
    if (!place || place.unnamed || place.paused || !place.lastDay || !readDay || !(place.daysEver >= 3) || !(place.usualGap > 0)) return false;
    var gap = daysBetween(place.lastDay, readDay);
    return gap >= 7 && gap > 3 * place.usualGap;
  }
  function quietPlaces(places, readDay) { return (places || []).filter(function (p) { return isQuiet(p, readDay); }); }
  function usuallySentence(gap) { return gap <= 1 ? 'Someone usually comes in most days.' : 'Someone usually comes in about every ' + Math.ceil(gap) + ' days.'; }
  function quietSentence(place, o) {
    o = o || {};
    return 'No one has come in on their own from ' + place.label + ' since ' + fmtDay(place.lastDay, o.year) + '.' + (o.usually === false ? '' : ' ' + usuallySentence(place.usualGap));
  }

  function warning(state, places, today, o) {
    var m = mode(state, today);
    if (m === 'off') return { kind: 'none', mode: m };
    if (showsUnavailable(m)) return { kind: 'unavailable', mode: m, text: UNAVAILABLE };
    var q = quietPlaces(places, state.readDay);
    if (!q.length) return { kind: 'none', mode: m };
    if (q.length === 1) return { kind: 'quiet', mode: m, text: quietSentence(q[0], o), places: q, names: [q[0].label] };
    return { kind: 'quiet', mode: m, headline: q.length + ' places where leads come from have gone quiet', places: q, names: q.map(function (p) { return p.label; }) };
  }
  /* the owner's extra sentences under the not-available sentence, in the order they are shown */
  function ownerNotes(state, today, o) {
    var out = [], W = words();
    if (!state) return out;
    if (state.status === 'changed') out.push(LIST_CHANGED);
    else if (state.status === 'saved') out.push(CATCH_UP_SAVED);
    else if (state.status === 'on' && isStale(state, today)) {
      out.push(lastUpdated(state.readDay, o && o.year));
      var why = state.error && W ? W.leadReason(state.error) : '';
      if (why) out.push('At the last try: ' + why);
    }
    return out;
  }
  /* the Errors page's M41: one line per quiet place, or the not-available sentence in their place */
  function quietLines(state, places, today, o) {
    var w = warning(state, places, today, o);
    if (w.kind === 'unavailable') return [UNAVAILABLE];
    if (w.kind !== 'quiet') return [];
    return w.places.map(function (p) { return quietSentence(p, o); });
  }
  function unnamedSentence(n) { return people(n) + ' came in on their own in the last 30 days from somewhere we haven\'t named yet.'; }

  /* ---------- Matt's table ---------- */
  function tableNote(state) {
    if (!state) return '';
    if (state.status === 'new') return 'Counts haven\'t started. Add where leads come from, then ask Claude to run the catch-up.';
    if (state.status === 'saved') return 'Counts are saved but not switched on yet.';
    if (state.status === 'changed') return state.everOn ? 'Counts are off since the list changed. Ask Claude to run the catch-up.' : 'The list changed after the catch-up was saved. Ask Claude to run the catch-up again.';
    return '';
  }
  function lastLeadText(place, o) { return place.lastDay ? 'Last lead ' + fmtDay(place.lastDay, o && o.year) : 'No leads yet'; }
  function tableHead(state, today, o) { return state && state.status === 'on' && isStale(state, today) ? 'As of ' + fmtDay(state.readDay, o && o.year) : 'Last lead'; }

  /* ---------- a development's card, and the Sunday email ---------- */
  /* byDoor = [{ label, n }] for the development's places; placeCount = how many places it has (two or more, or no clause) */
  function mostFrom(byDoor, placeCount) {
    var total = 0, top = null;
    (byDoor || []).forEach(function (d) { total += d.n; if (!top || d.n > top.n) top = d; });
    if (!top || total <= 0 || !(placeCount >= 2)) return '';
    if (top.n === total) return 'all from ' + top.label;
    return top.n * 2 > total ? 'most from ' + top.label : '';
  }
  function cardText(o) {
    var stale = o.mode === 'stale', most = mostFrom(o.byDoor, o.placeCount), core;
    var lead = stale ? 'As of ' + fmtDay(o.readDay, o.year) + ': ' : '';
    if (!o.lastDay) core = stale ? 'no one had come in on their own yet.' : 'No one has come in on their own yet.';
    else if (o.total > 0) core = people(o.total) + ' came in on their own in the ' + (stale ? '30 days before' : 'last 30 days') + (most ? ', ' + most : '') + '. Last one on ' + fmtDay(o.lastDay, o.year) + '.';
    else core = (stale ? 'no one had come in on their own in the 30 days before' : 'No one has come in on their own in the last 30 days') + '. The last one was on ' + fmtDay(o.lastDay, o.year) + '.';
    return lead + core + ' ' + CLOSING;
  }
  /* "from 6 to 12 Dec"; across a month "from 29 Nov to 5 Dec" */
  function emailRange(from, to, year) {
    var a = parts(from), b = parts(to);
    if (a && b && a[0] === b[0] && a[1] === b[1]) return 'from ' + a[2] + ' to ' + fmtDay(to, year);
    return 'from ' + fmtDay(from, year) + ' to ' + fmtDay(to, year);
  }
  /* o = { name, total, from, to, byDoor, placeCount, quiet: [place], year }; '' when there is nothing to say */
  function emailLine(o) {
    var out = [], most = mostFrom(o.byDoor, o.placeCount);
    if (o.total > 0) out.push(people(o.total) + ' came in on their own ' + emailRange(o.from, o.to, o.year) + (most ? ', ' + most : '') + '.');
    (o.quiet || []).forEach(function (p) { out.push(quietSentence(p, { usually: false, year: o.year })); });
    return out.length ? o.name + ': ' + out.join(' ') : '';
  }

  return {
    nyDay: nyDay, addDays: addDays, daysBetween: daysBetween, WINDOW_DAYS: WINDOW_DAYS, windowOf: windowOf, inWindow: inWindow, sumWindow: sumWindow, fmtDay: fmtDay,
    stateOf: stateOf, placesOf: placesOf, doorRowsOf: doorRowsOf, readState: readState, readPlaces: readPlaces, readDoors: readDoors, readUnnamedDays: readUnnamedDays,
    mode: mode, isStale: isStale, showsUnavailable: showsUnavailable,
    usualGap: usualGap, isQuiet: isQuiet, quietPlaces: quietPlaces, usuallySentence: usuallySentence, quietSentence: quietSentence,
    warning: warning, ownerNotes: ownerNotes, quietLines: quietLines, unnamedSentence: unnamedSentence,
    tableNote: tableNote, lastLeadText: lastLeadText, tableHead: tableHead, pauseWord: pauseWord,
    people: people, mostFrom: mostFrom, cardText: cardText, emailRange: emailRange, emailLine: emailLine, EMAIL_HEAD: EMAIL_HEAD, EMAIL_NOTE: EMAIL_NOTE, emailUpdated: emailUpdated,
    UNAVAILABLE: UNAVAILABLE, OWNER_ONLY: OWNER_ONLY, CLOSING: CLOSING, NOT_COUNTED: NOT_COUNTED, CANT_LOAD: CANT_LOAD, LIST_CHANGED: LIST_CHANGED, CATCH_UP_SAVED: CATCH_UP_SAVED, EDIT_BUTTON: EDIT_BUTTON
  };
});
