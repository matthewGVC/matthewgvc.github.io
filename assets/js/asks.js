/* ============================================================
   ASKS: a piece, or a change to one, that somebody asked a person for (piece_asks, 0097). People read "request", never "ask" (Matt's team's word); the code says ask. The words the job's page and the
   Overview's card share, so an ask reads the same on both.

     GVC_ASKS.WHAT                [[key, label]] what can be asked for, as the form lists it
     GVC_ASKS.title(ask)          "Brochure, a change"
     GVC_ASKS.line(ask)           "Requested by X on Oct 12, needed Oct 15. Taken by Y."
     GVC_ASKS.ended(ask)          "Done by Y on Oct 14." and the answer, or ''
     GVC_ASKS.day(value)          a day ("2026-10-15") or a moment, as "Oct 15", with its year when that isn't this one
     GVC_ASKS.today(addYears)     New York's day, as the database reads it
     GVC_ASKS.going(ask) / late(ask)   open or taken; needed before today
     GVC_ASKS.order(asks)         late first, then by the day needed, then oldest
     GVC_ASKS.at(ask)             where it is: 'here' (only the workspace has it), 'waiting' (for the app to send it), 'between' (being made in Asana) or 'asana'
     GVC_ASKS.sending(ask)        a button's change is on its way to Asana
     GVC_ASKS.where(ask)          what is said about its task in Asana (0098), or ''
     GVC_ASKS.pressed(ask)        what is said about the latest button: on its way, or why it didn't go through in the last hour, or ''
     GVC_ASKS.unwanted(ask)       "No longer needed, says X on Oct 12." while it is going, or ''
     GVC_ASKS.said(error)         why the database said no, in plain words

   Nothing here reads, writes or draws. Tests: scripts/test-asks.js
   ============================================================ */
(function (global, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./words.js'));
  else global.GVC_ASKS = factory(global.GVC_WORDS);
})(typeof window !== 'undefined' ? window : globalThis, function (WORDS) {
  'use strict';
  var WHAT = [['showsheet', 'Showsheet'], ['brochure', 'Brochure'], ['postcard-listed', 'Just Listed postcard'], ['postcard-sold', 'Just Sold postcard'], ['seller', 'Seller package'], ['signage', 'Sign'],
    ['floorplan', 'Floorplan'], ['photos', 'Photos'], ['video', 'Video'], ['email', 'Email'], ['social', 'Social post'], ['other', 'Something else']];
  var SAID = { 'not allowed': 'You can\'t do that on this job.', 'bad value': 'Something in it can\'t be used. Look over the note and the day, then send it again.', 'off': 'Sending to Asana is off for now. Change it in Asana.', 'late': 'The office computer isn\'t answering, so nothing was sent. Try again later, or change it in Asana.', 'too many': 'That\'s 20 requests today, the most one person can send. Try again tomorrow.' };

  function label(key) { var w = WHAT.filter(function (x) { return x[0] === key; })[0]; return w ? w[1] : 'Something else'; }
  function title(a) { return label(a.what) + (a.change ? ', a change' : ''); }
  /* New York's year, month and day of a moment */
  function parts(d) {
    var o = {};
    new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: 'numeric', day: 'numeric' }).formatToParts(d).forEach(function (p) { o[p.type] = +p.value; });
    return [o.year, o.month, o.day];
  }
  function two(n) { return (n < 10 ? '0' : '') + n; }
  function today(addYears) { var p = parts(new Date()); return (p[0] + (addYears || 0)) + '-' + two(p[1]) + '-' + two(addYears && p[1] === 2 && p[2] === 29 ? 28 : p[2]); }
  function day(v) {
    var m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(String(v || '')), d = m ? null : new Date(v || NaN);
    if (!m && isNaN(d)) return '';
    var p = m ? [+m[1], +m[2], +m[3]] : parts(d);
    return WORDS.date(p[0] + '-' + two(p[1]) + '-' + two(p[2]), { year: p[0] !== parts(new Date())[0] });
  }
  function going(a) { return a.status === 'open' || a.status === 'taken'; }
  function late(a) { return going(a) && !!a.need_by && a.need_by < today(); }
  function line(a) {
    return 'Requested by ' + a.asked_name + ' on ' + day(a.asked_at) + (a.need_by ? ', ' + (late(a) ? 'was needed ' : 'needed ') + day(a.need_by) : '') + '.' + (a.status === 'taken' && a.taken_name ? ' Taken by ' + a.taken_name + '.' : '');
  }
  var TWIN = 'It was marked a duplicate in Asana.';   // copy_ask()'s own words
  function ended(a) {
    if (a.status === 'closed' && a.answer === TWIN) return 'Closed as a duplicate' + (a.ended_name ? ' by ' + a.ended_name : '') + (a.ended_at ? ' on ' + day(a.ended_at) : '') + '.';
    var word = { done: 'Done', closed: 'Can\'t be done', cancelled: 'Cancelled' }[a.status];
    return word ? word + (a.ended_name ? (a.status === 'closed' ? ', says ' : ' by ') + a.ended_name : '') + (a.ended_at ? ' on ' + day(a.ended_at) : '') + '.' + (a.answer ? ' ' + a.answer : '') : '';
  }
  function order(asks) {
    return asks.slice().sort(function (a, b) {
      var x = a.need_by || '9999', y = b.need_by || '9999';   // the days sort as text, and a late one is the earliest
      return x < y ? -1 : x > y ? 1 : a.asked_at < b.asked_at ? -1 : a.asked_at > b.asked_at ? 1 : 0;
    });
  }
  function at(a) { var s = a.task && a.task.state; return s === 'sent' ? 'asana' : s === 'sending' || s === 'unsure' ? 'between' : s === 'waiting' ? 'waiting' : 'here'; }
  function sending(a) { var p = a.task && a.task.press; return !!p && (p.state === 'waiting' || p.state === 'working'); }
  function clock(v) { return day(v) + ' at ' + new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' }).format(new Date(v)); }
  function where(a) {
    var t = a.task, w = at(a);
    if (!t) return '';
    return w === 'asana' ? 'In Asana' + (t.read_at ? ', last read ' + clock(t.read_at) : '') + '.' + (t.say ? ' ' + t.say : '') : w === 'between' ? 'Being added to Asana.' : w === 'waiting' ? 'Waiting to go to Asana.' : (t.say ? t.say + ' ' : '') + 'It\'s saved here.';
  }
  function pressed(a) {
    var p = a.task && a.task.press, did = p && { take: 'Take it', back: 'Give it back', done: 'Done', undo: 'Not done after all' }[p.action];
    return !p ? '' : sending(a) ? p.by + ' pressed ' + did + '. Sending it to Asana.' : p.state === 'failed' && p.say && Date.now() - Date.parse(p.at) < 36e5 ? p.say : '';
  }
  function unwanted(a) { return going(a) && a.unwanted_at ? 'No longer needed, says ' + a.unwanted_name + ' on ' + day(a.unwanted_at) + '.' : ''; }
  function said(e) { var m = (e && (e.hint === 'late' ? 'late' : e.message)) || ''; return SAID[m] || (e && (e.status === 401 || e.status === 403) ? SAID['not allowed'] : m || 'It didn\'t go through. Try again.'); }

  return { WHAT: WHAT, label: label, title: title, line: line, ended: ended, day: day, today: today, going: going, late: late, order: order, at: at, sending: sending, where: where, pressed: pressed, unwanted: unwanted, said: said };
});
