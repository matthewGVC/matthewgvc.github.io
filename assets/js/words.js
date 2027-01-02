/* ============================================================
   WORDS — the team's plain words (overhaul step 2).

   The team aren't developers: what the workspace shows them says "Elliman",
   not "DE", and names a check ("Price") rather than its code ("M3"). Most of
   the shown text is written in plain words where it is made; this file
   covers what isn't: the Errors lines the helper stores, labels that come
   from the data, and anything older. A new term goes in SWAPS once, here.

     GVC_WORDS.plain(text)    → the text in the team's words
     GVC_WORDS.check(code)    → a check's short name: 'M3' → 'Price'
     GVC_WORDS.tidy(root)     → rewrite the shown text and hover titles under
                                root, and keep doing it as the page redraws; anything inside an element
                                with data-raw is left as typed (names, firms and facts the team entered)
     GVC_WORDS.date(d, o)     → the day as the team writes it, month first: 'Dec 12'. d: '2026-12-12' (a day, used as it stands) or a Date (its day on the
                                reader's clock). o.year: 'Dec 12, 2026'; o.weekday: 'Thu, Dec 12', or 'long' for 'Thursday, Dec 12'; o.long: 'December 12'. '' for no day.
                                Every date a person reads is written here (scripts/test-date-words.js); whether the year is needed is the caller's to say
     GVC_WORDS.MONTHS         → 'Jan' to 'Dec', for a month said on its own
     GVC_WORDS.kind(k)        → a calendar event's kind in words: 'listing_showing' → 'Showing' (stage 10)
     GVC_WORDS.KINDS          → those words by kind
     data-raw                 an element with this attribute, and everything inside it, is never rewritten:
                                what the team typed (a seller, a firm, a fact's value, a calendar event's location,
                                showing feedback) shows exactly as written, "[DE - John]" and all. An event's title goes
                                through GVC_WORDS.title(t) first: as typed, but for DE, which reads Elliman.
                                data-words="raw" (stage 10's first spelling) means the same and is still honoured
     GVC_WORDS.named(text)    → a name as the team spells it, where our records, Asana and Drive have it plain: 'Le Reve' → 'Le Rêve'. For what is read
                                only: a folder's path ("3 - Le Reve", or beside a slash) keeps its own spelling, and nothing is matched or saved by it.
                                property-library.js runs a development's name through it as the rows arrive, so data-raw names have it too
     GVC_WORDS.BANNED         → what must never show (scripts/test-workspace.js)
     GVC_WORDS.ranOut('Not saved') → "Not saved: your sign-in had run out…", for an answer of 401, never "JWT expired"
     GVC_WORDS.REFUSED        → the one plain sentence for a change the database refused for the person's
                                role (stage 5, decision 43): "Only the owner, admins and ops managers can change this."
     GVC_WORDS.leadReason(code) → why the last read of the lead counts failed, in words: 'busy' → 'Follow Up Boss was too busy.'
                                (stage 11d; the codes are the daily read's own short list, never the service's text); '' for an unknown code
     GVC_WORDS.LEAD_REASONS   → those words by code
     GVC_WORDS.refused(msg)   → true when a database message is such a refusal ('not allowed', the guard's
                                "Only the owner, admins and ops managers…", a 42501 or an RLS refusal)
   ============================================================ */
(function (global, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else global.GVC_WORDS = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  var DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  function date(d, o) {
    o = o || {};
    var x = d instanceof Date ? [d.getFullYear(), d.getMonth() + 1, d.getDate()] : (/^(\d{4})-(\d\d)-(\d\d)/.exec(String(d == null ? '' : d)) || []).slice(1).map(Number);
    if (!x.length || !(x[1] >= 1 && x[1] <= 12) || !x[2]) return '';
    var wd = o.weekday ? DAYS[new Date(Date.UTC(x[0], x[1] - 1, x[2])).getUTCDay()] : '';
    return (wd ? (o.weekday === 'long' ? wd : wd.slice(0, 3)) + ', ' : '') + (o.long ? MONTHS_LONG : MONTHS)[x[1] - 1] + ' ' + x[2] + (o.year ? ', ' + ('000' + x[0]).slice(-4) : '');
  }

  // names whose record keeps a plainer spelling, because Asana, Drive and Elliman are matched by it
  var NAMES = [[/(\/|\d - )?\bLe Reve\b(\/)?/g, 'Le Rêve']];
  function named(text) {
    var s = String(text == null ? '' : text);
    NAMES.forEach(function (n) { s = s.replace(n[0], function (all, before, after) { return before || after ? all : n[1]; }); });
    return s;
  }

  // the order matters: the longer phrases first
  var SWAPS = [
    [/\ba DE\b/g, 'an Elliman'], [/\bA DE\b/g, 'An Elliman'],
    [/\bDE id\b/g, 'Elliman listing ID'],
    [/\bDE STATUS\b/g, 'ELLIMAN STATUS'],
    [/\bDE\b/g, 'Elliman'],
    [/the PC that runs the helper/g, 'Matt\'s computer'],
    [/\bthe helper\b/g, 'Matt\'s computer'],
    [/\bThe helper\b/g, 'Matt\'s computer'],
    [/🚧 ?/g, ''],
    [/\bNot tracked yet\b/g, 'No phase set yet'],   // a development's stage while no phase has begun: it may well have steps
    // an Asana field's short name: what it means first, then the name to look for there
    [/\bhas no AO Date\./g, 'has no accepted offer date (AO Date in Asana).'], [/\bhas no CS Date\./g, 'has no contract signed date (CS Date in Asana).'],
    [/\ban AO Date of\b/g, 'an accepted offer date (AO Date) of'], [/\ba CS Date of\b/g, 'a contract signed date (CS Date) of'],
    // the stored stage Live reads Active (the word Asana and Elliman use), but only where it stands as the stage:
    // alone, around a middle dot, or after the lead-ins our own sentences use; "Go-Live", "Live-in super" and
    // "Live Oak" (a capital after it) stay as written
    [/^(\s*)Live(\s*)$/, '$1Active$2'],
    [/(·\s*)Live(?![-\w]|\s+[A-Z])/g, '$1Active'],
    [/^(\s*)Live(\s*·)/, '$1Active$2'],
    [/\b(is|still|to|once|says|it|Prep,) Live(?![-\w]|\s+[A-Z])/g, '$1 Active'],
    // the daily cap's stop line, without the service's own error text
    [/Claude turned the question down \(\d+: [^)]*credit[^)]*\); nothing asks again until tomorrow/g, 'Claude\'s credit has run out, so its checks are paused until tomorrow'],
    // the Claude Code on the PC is signed out, and only a person can put that right (a bad key is a 401 too, but says nothing of a sign-in)
    [/Claude turned the question down \(401: [^)]*(?:log ?in|signed in)[^)]*\); nothing asks again until tomorrow/g, 'Claude is signed out on Matt\'s PC. To sign it in, open PowerShell there and run claude auth login; the checks start again that night'],
    [/Claude turned the question down \([^)]*\); nothing asks again until tomorrow/g, 'Claude could not answer, so its checks are paused until tomorrow']
  ];
  // the Live entries mirror the swaps above without the g flag, so tidy acts on a text that holds one
  var LIVE_BANNED = [/^(\s*)Live(\s*)$/, /(·\s*)Live(?![-\w]|\s+[A-Z])/, /^(\s*)Live(\s*·)/, /\b(is|still|to|once|says|it|Prep,) Live(?![-\w]|\s+[A-Z])/];
  var BANNED = [/\bDE\b/, /\bhelper\b/i, /🚧/, /\bhas no (AO|CS) Date\./, /\ban AO Date of\b/, /\ba CS Date of\b/,
    /\bNot tracked yet\b/, /Claude turned the question down \(/, { test: function (t) { return named(t) !== String(t == null ? '' : t); }, toString: function () { return 'a name without its accent'; } }].concat(LIVE_BANNED);

  // each Errors check by a short name; the code stays in the hover for Matt
  var CHECK = {
    M1: 'Stage', M2: 'Not in both', M3: 'Price', M4: 'Beds, baths, size', M5: 'Closing date', M6: 'Folder',
    M7: 'Asana link', M8: 'Marketing step', M9: 'Exclusive expired', M10: 'Missing basics', M11: 'Agents',
    M12: 'Late work', M13: 'Steps still open', M14: 'Asana section', M15: 'Listing date passed', M16: 'Point Person',
    M17: 'Your value', M18: 'Folder found', M19: 'Maybe the same listing', M20: 'Old record', M21: 'Deal stuck',
    M22: 'Original price', M23: 'Missing date', M24: 'Old deal date', M25: 'Not on Elliman',
    /* M25 is retired (2026-12-11, Matt's pick B): kept so a stored old line still has its name; the code is never reused */
    M26: 'Zip code',
    M27: 'Exclusive ending', M28: 'Closed, task open', M29: 'Listed twice', M30: 'Name rule',
    M31: 'Property Type', M32: 'Folder name', M33: 'Closing date ahead', M34: 'Contract closing passed', M35: 'New folder',
    /* M40 (stage 10): a calendar showing no listing is tied to; it belongs to no job, so match-check.js never writes it */
    M40: 'Unlinked showing',
    /* M41 and M42 (stage 11d): leads gone quiet, and leads from a place nobody has named; drawn by the Errors page itself, as M40 is */
    M41: 'Leads gone quiet', M42: 'Leads from somewhere new',
    M43: 'No zip code', M44: 'Gone from Elliman', M45: 'Doesn\'t match its source', M46: 'Section agents don\'t see', M47: 'Asana project gone', M48: 'Asana section renamed'
  };

  // why the daily read of the lead counts failed (stage 11d); the codes are fixed, never the service's own text
  var LEAD_REASONS = {
    signin: 'Follow Up Boss refused the sign-in.',
    busy: 'Follow Up Boss was too busy.',
    down: 'Follow Up Boss had a problem on its side.',
    network: 'Follow Up Boss couldn\'t be reached.',
    toomany: 'There was too much to read in one day.',
    file: 'The count file on Matt\'s computer was damaged.',
    gap: 'It has been too long since the last count. Ask Claude to run the catch-up.',
    other: 'Something else went wrong; the log on Matt\'s computer has it.'
  };
  function leadReason(code) { return Object.prototype.hasOwnProperty.call(LEAD_REASONS, code) ? LEAD_REASONS[code] : ''; }

  // a calendar event's kind in the team's words (stage 10); the filter on the Calendar page names them in the plural
  var KINDS = { listing_showing: 'Showing', buyer_showing: 'Buyer-side showing', open_house: 'Open house', other_work: 'Other work' };
  function kind(k) { return KINDS[k] || 'Other work'; }

  function plain(text) {
    var s = String(text == null ? '' : text);
    SWAPS.forEach(function (w) { s = s.replace(w[0], w[1]); });
    return named(s);
  }
  /* a calendar event's title as a page shows it: as typed, but for DE, which reads Elliman (the calendar itself is never changed) */
  function title(t) { return String(t == null ? '' : t).replace(/\bDE\b/g, 'Elliman'); }
  function check(code) { return CHECK[code] || code; }
  /* the same checks as the question each one asks, in the order a phone's Errors page goes through them */
  var ASK = {
    M9: 'Was the exclusive renewed?', M27: 'Is the exclusive being renewed?', M34: 'Did it close?', M33: 'When do you expect to close?', M43: 'What is the zip code?', M26: 'Which zip code is right?',
    M23: 'When did it happen?', M5: 'Which closing date is right?', M24: 'Did the deal fall through?', M7: 'Is this the right link?', M35: 'Should it have a folder?',
    M1: 'Which stage is right?', M3: 'Which price is right?', M22: 'Which first price is right?', M28: 'Is the deal finished?', M21: 'Where does the deal stand?', M44: 'Should it be back on Elliman?',
    M2: 'Where did it go?', M10: 'What is missing in Asana?', M8: 'Is the piece done?', M15: 'When will it be listed?', M16: 'Who is the new Point Person?', M11: 'Who are the agents?',
    M4: 'Which size is right?', M17: 'Which value is right?', M45: 'Is Asana right?', M46: 'May agents see these steps?', M48: 'What is the section called?', M31: 'What type of property is it?', M14: 'Which Asana section is right?', M13: 'Are the steps done?', M12: 'Is this step done?', M47: 'Where is its Asana project?',
    M6: 'Where is its folder?', M18: 'Is this the right folder?', M32: 'Is the folder name right?', M30: 'Is the name right?', M19: 'Is it the same listing?', M29: 'Is it one home or two?', M20: 'Is this an old record?'
  };
  function ask(code) { return ASK[code] || check(code); }

  var REFUSED = 'Only the owner, admins and ops managers can change this.';
  /* the sign-in ran out and the server turned the change down: what didn't happen, then the way on. One sentence for every save and ask */
  function ranOut(what) { return what + ': your sign-in had run out. Sign out, sign in again, then try once more.'; }
  function refused(msg) {
    if (msg && typeof msg === 'object' && (msg.status === 403 || msg.code === '42501')) return true;
    var m = msg && msg.message !== undefined ? String(msg.message) : String(msg == null ? '' : msg);
    return /not allowed|Only the owner, admins and ops managers|row-level security|42501|permission denied/i.test(m);
  }

  var SKIP = { SCRIPT: 1, STYLE: 1, TEXTAREA: 1, INPUT: 1, CODE: 1 };
  // text the team typed (a seller, a firm, a fact's value, a calendar event's title after title()) is marked data-raw (or data-words="raw")
  // and left exactly as written: the element and all it holds, whether tidyNode starts at the page or the observer hands it a node inside one
  function inRaw(node) {
    var el = node && node.nodeType === 1 ? node : node && node.parentNode;
    return !!(el && el.closest && el.closest('[data-raw],[data-words="raw"]'));
  }
  function tidyNode(root) {
    if (!root || !root.ownerDocument && root.nodeType !== 9) return;
    if (inRaw(root)) return;
    var doc = root.ownerDocument || root, walk = doc.createTreeWalker(root, 4 /* text */, null), n, todo = [];
    while ((n = walk.nextNode())) {
      if (n.parentNode && SKIP[n.parentNode.nodeName]) continue;
      if (inRaw(n)) continue;
      if (BANNED.some(function (b) { return b.test(n.nodeValue); })) todo.push(n);
    }
    // only a real change is written: writing the same text back would wake the observer again
    todo.forEach(function (t) { var v = plain(t.nodeValue); if (v !== t.nodeValue) t.nodeValue = v; });
    var el = root.nodeType === 1 ? root : doc.body;
    if (!el) return;
    [el].concat(Array.prototype.slice.call(el.querySelectorAll('[title],[placeholder],[aria-label]'))).filter(function (e) { return !inRaw(e); }).forEach(function (e) {
      ['title', 'placeholder', 'aria-label'].forEach(function (a) {
        var v = e.getAttribute && e.getAttribute(a);
        if (v && BANNED.some(function (b) { return b.test(v); }) && plain(v) !== v) e.setAttribute(a, plain(v));
      });
    });
  }
  // the pages redraw often; a rewrite is only made where a banned word shows, so it settles at once
  function tidy(root) {
    // the page tests read the text as the code writes it; scripts/test-words.js and one page check cover this
    try { if (root.ownerDocument.defaultView.localStorage.getItem('gvc.words.raw')) return; } catch (e) { /* no storage: tidy */ }
    tidyNode(root);
    var MO = typeof MutationObserver === 'function' ? MutationObserver : null;
    if (!MO || root.__gvcWords) return;
    root.__gvcWords = true;
    new MO(function (list) {
      list.forEach(function (m) {
        if (m.type === 'characterData') tidyNode(m.target.parentNode);
        else if (m.type === 'attributes') tidyNode(m.target);
        else m.addedNodes.forEach(function (a) { if (a.nodeType === 3) tidyNode(a.parentNode); else if (a.nodeType === 1) tidyNode(a); });
      });
    }).observe(root, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['title', 'placeholder', 'aria-label'] });
  }

  return { date: date, MONTHS: MONTHS, named: named, plain: plain, title: title, check: check, ask: ask, ASK: ASK, kind: kind, KINDS: KINDS, leadReason: leadReason, LEAD_REASONS: LEAD_REASONS, tidy: tidy, BANNED: BANNED, CHECK: CHECK, REFUSED: REFUSED, refused: refused, ranOut: ranOut };
});
