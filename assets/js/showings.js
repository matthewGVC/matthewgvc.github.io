/* ============================================================
   SHOWINGS: the rules (stage 11d, part 2). Pure: no page, no network, no clock.

   A showing comes from the calendar (calendar_events) or is written down on the listing's page (typed_showings).
   This file joins the two and decides everything the listing's card, the Overview and the Sunday email say.

     GVC_SHOWINGS.join(events, typed)          → one list, newest first. A written showing and a calendar one that pair
                                                 are one entry: the calendar's, with the other in `written`
     GVC_SHOWINGS.waiting(list, fbs, today)    → the showings that need feedback: ours, not cancelled, 1 to 14 days ago,
                                                 nothing heard on either half
     GVC_SHOWINGS.week(list, now)              → our showings of the seven days ending on the day of `now`, over by then
     GVC_SHOWINGS.waitingLine(n)               → '' | '1 showing needs feedback' | '3 showings need feedback'
     GVC_SHOWINGS.heard(entry, fbs)            → what was heard on an entry, oldest first: [{ text, at }]
     GVC_SHOWINGS.ownerUpdate({ address, list, feedback, now }) → { text, note }
     GVC_SHOWINGS.dayOf(instant, market)       → 'YYYY-MM-DD' in that market's own time zone
     GVC_SHOWINGS.UPDATE_ON                    false until Matt says the team may send an owner this feedback

   Pairing, for one listing and day: calendar showings in time order; written ones with the plain ones first, then as
   they were written. The first plain one takes the first calendar showing; each later one takes the next free one. One
   marked "a different showing" never takes the first. One left over stays its own entry.
   Needs markets.js (GVC_MARKETS). scripts/test-showings.js holds it to this.
   ============================================================ */
(function (root) {
  'use strict';
  var MARKETS = root.GVC_MARKETS || (typeof require === 'function' ? require('./markets.js') : null);
  var OURS = 'listing_showing', LAST_DAYS = 14;

  function dayOf(at, market) {
    var p = {};
    new Intl.DateTimeFormat('en-US', { timeZone: MARKETS.timeZone(market), year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(at)).forEach(function (x) { p[x.type] = x.value; });
    return p.year + '-' + p.month + '-' + p.day;
  }
  function addDays(day, n) { var d = new Date(day + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
  function copy(o, more) { var out = {}; [o, more || {}].forEach(function (s) { Object.keys(s).forEach(function (k) { out[k] = s[k]; }); }); return out; }

  function join(events, typed) {
    var cal = (events || []).map(function (e) { return copy(e, { day: dayOf(e.starts_at, e.market) }); });
    var own = (typed || []).map(function (t) {
      return { event_key: t.event_key, kind: OURS, day: t.shown_on, typed: true, id: t.id, shown_by: t.shown_by || '', by_user: t.by_user, separate: !!t.separate,
        created_at: t.created_at, cancelled: false, property_id: t.property_id };
    });
    var left = [], groups = {};
    own.forEach(function (t) { var k = t.property_id + '|' + t.day; (groups[k] = groups[k] || []).push(t); });
    Object.keys(groups).forEach(function (k) {
      var free = cal.filter(function (e) { return e.kind === OURS && !e.cancelled && e.property_id + '|' + e.day === k; })
        .sort(function (a, b) { return Date.parse(a.starts_at) - Date.parse(b.starts_at); });
      var first = free[0];
      groups[k].sort(function (a, b) { return (a.separate - b.separate) || (Date.parse(a.created_at) - Date.parse(b.created_at)); }).forEach(function (t) {
        var i = t.separate && free[0] === first ? 1 : 0;
        if (free[i]) free.splice(i, 1)[0].written = t; else left.push(t);
      });
    });
    var at = function (e) { return e.typed ? Date.parse(e.created_at) || 0 : Date.parse(e.starts_at); };
    return cal.concat(left).sort(function (a, b) { return a.day === b.day ? at(b) - at(a) : a.day < b.day ? 1 : -1; });
  }

  function heard(entry, fbs) {
    var keys = [entry.event_key].concat(entry.written ? [entry.written.event_key] : []);
    var said = (fbs || []).filter(function (f) { return keys.indexOf(f.event_key) >= 0; }).map(function (f) { return { text: f.text, at: f.created_at }; });
    return said.concat((entry.notes_feedback || []).map(function (n) { return { text: n.text, at: n.at || entry.starts_at }; }))
      .filter(function (x) { return String(x.text || '').trim(); })
      .sort(function (a, b) { return (Date.parse(a.at) || 0) - (Date.parse(b.at) || 0); });
  }

  function waiting(list, fbs, today) {
    var from = addDays(today, -LAST_DAYS), to = addDays(today, -1);
    return (list || []).filter(function (e) { return e.kind === OURS && !e.cancelled && e.day >= from && e.day <= to && !heard(e, fbs).length; });
  }

  function week(list, now) {
    var t = new Date(now).getTime();
    return (list || []).filter(function (e) {
      if (e.kind !== OURS || e.cancelled) return false;
      var last = dayOf(t, e.market);
      return e.day <= last && e.day >= addDays(last, -6) && (e.typed || Date.parse(e.ends_at || e.starts_at) <= t);
    });
  }

  function waitingLine(n) { return !n ? '' : n === 1 ? '1 showing needs feedback' : n + ' showings need feedback'; }

  /* the text a person copies, edits and sends from their own email: no initials, no agents, no who-showed-it */
  function ownerUpdate(o) {
    var mine = week(o.list, o.now);
    if (!mine.length) return { text: '', note: 'No showings are recorded for this week, so there is nothing to copy.' };
    var said = [].concat.apply([], mine.map(function (e) { return heard(e, o.feedback); }))
      .sort(function (a, b) { return (Date.parse(a.at) || 0) - (Date.parse(b.at) || 0); })
      .map(function (x) { return '- ' + String(x.text).replace(/\s+/g, ' ').trim(); });
    return { text: "Here is this week's update on " + o.address + '.\n\nShowings: ' + mine.length + (said.length ? '\n\nWhat we heard:\n' + said.join('\n') : ''), note: '' };
  }

  root.GVC_SHOWINGS = { join: join, waiting: waiting, week: week, waitingLine: waitingLine, heard: heard, ownerUpdate: ownerUpdate, dayOf: dayOf, addDays: addDays, UPDATE_ON: false };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.GVC_SHOWINGS;
})(typeof window !== 'undefined' ? window : globalThis);
