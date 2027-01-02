/* ============================================================
   SHOOTS: which calendar events are a listing's photo or video shoot, and the one line said about them. Pure, no page.

     GVC_SHOOTS.kindOf(title)             → 'photo', 'video', 'both', 'plain' (a shoot, and the title doesn't say of what), or null: not a shoot
     GVC_SHOOTS.lines(events, market, now) → { photos, video }: each a line or ''
       events: calendar_events of this listing, kind other_work: { title, starts_at, ends_at, all_day, cancelled }

   Only the day and the kind of shoot are ever said: no time, title, place or people. The calendar can't prove a shoot took place, so a past one
   "was on the calendar". When in doubt it isn't a shoot: a missing line is better than a made-up one. Needs workspace-data.js (apptOf, fmtDay).
   ============================================================ */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./workspace-data.js'));
  else root.GVC_SHOOTS = factory(root.GVC_WS);
})(typeof self !== 'undefined' ? self : this, function (W) {
  'use strict';
  var VIDEO = /\b(videos?|video ?shoots?|videograph\w*|filming)\b/i, PHOTO = /\b(photos?|photograph\w*|pics?|photo ?shoots?)\b/i, PLAIN = /\b((re-? ?)?shoots?|shooting|drone|matterport|floor ?plans?)\b/i;
  // work about the pictures, not the taking of them
  var NOT = /\b(discuss\w*|review\w*|edit|edits|edited|editing|approv\w*|send|sending|sent|deliver\w*|due|drop\w*[ -]?off|pick\w*[ -]?up(?! (the )?keys?\b)|choos\w*|chose|select\w*|calls?(?! ?box)|calling|chat|zoom|postpon\w*|reschedul\w*|cancel\w*|cxl'?d?|called off|mov(e|ed|ing)|push(ed|ing)?|tbd|tbc|(?:shoot|shooting|photographer) declined|^declined|tentative|schedule|scheduling|book|booking|confirm|confirming|prep\w*|request\w*|revis\w*|remind\w*|follow[ -]?up|notice|upload\w*|order\w*|post|posts|posted|posting|publish\w*|invoice\w*|pay\w*|print\w*|watch\w*|ok|okay|sign(ed|ing)?[ -]?off|hold|off|drafts?|cuts?|possibl[ey]|poss|maybe|no(?! ?\.)|needs?|needed|get|getting|updat\w*|apprais\w*|inspect\w*|showings?|tours?|walk-?throughs?|buyers?|tenants?|team|headshots?|open house|(photos?|videos?|pics) (are )?ready)\b/i;
  // pictures that are back from the photographer; any other "back" is a place ("12 Back Bay Rd", "the back gate")
  var BACK = /\b(photos?|videos?|pics?|pictures?|images?|footage|floor ?plans?)( (are|is|all|now|came|come|coming|got))*[\s:,\u2013-]*\bback\b|\bback\W*$|\bback (from|today|tomorrow|tonight|now|on|by|in|to|with|for|this|next|already|yet|mon|tues?|wed|thurs?|fri|sat|sun)/i;
  var MEET = /\bmeet(ing|s)?\b/i, MEET_OK = /\bmeet(ing|s)?(( with)?( (?!about\b|re\b|on\b)[\w.']+){0,3} (photo|video)graphers?\b| (at|in|by) )/i;

  function kindOf(title) {
    var t = String(title || '').replace(/_/g, ' ');
    if (NOT.test(t) || BACK.test(t) || (MEET.test(t) && !MEET_OK.test(t))) return null;
    var v = VIDEO.test(t), p = PHOTO.test(t);
    return v && p ? 'both' : v ? 'video' : p ? 'photo' : PLAIN.test(t) ? 'plain' : null;
  }
  var WORD = { photo: 'Photo shoot', video: 'Video shoot', both: 'Photo and video shoot', plain: 'Shoot' };

  function lines(events, market, now) {
    now = now === undefined ? Date.now() : +new Date(now);
    var dayAt = function (iso) { return W.apptOf({ starts_at: iso, market: market, all_day: true }).day; };
    var all = (events || []).map(function (e) {
      var k = e && !e.cancelled && e.starts_at && kindOf(e.title);
      return k && { kind: k, at: Date.parse(e.starts_at), day: dayAt(e.starts_at), ahead: Date.parse(e.ends_at || e.starts_at) > now };   // an all-day one ends at midnight, so it is ahead all that day
    }).filter(Boolean).sort(function (a, b) { return a.at - b.at; });
    var say = function (kinds) {
      var mine = all.filter(function (e) { return kinds.indexOf(e.kind) !== -1; }), next = mine.filter(function (e) { return e.ahead; })[0], x = next || mine[mine.length - 1];
      return !x ? '' : next ? WORD[x.kind] + ' on the calendar: ' + W.fmtDay(x.day) : 'A ' + WORD[x.kind].toLowerCase() + ' was on the calendar for ' + W.fmtDay(x.day);
    };
    return { photos: say(['photo', 'both', 'plain']), video: say(['video', 'both']) };
  }
  return { kindOf: kindOf, lines: lines };
});
