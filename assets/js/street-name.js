/* ============================================================
   STREET NAME: a New York street written out for a printed piece, and
   a street found however it is typed.

     GVC_STREET.out('999 E57', 'NYC')            → '999 East 57th Street'
     GVC_STREET.out('909 Park Ave S', 'NYC')     → '909 Park Avenue South'
     GVC_STREET.isNY(core)                       → the property's own state (or borough) says New York
     GVC_STREET.finds('999 E57, 4A', 'East 57')  → true

   The spellings are address-aliases.js's (GVC_ADDR); this file holds no list of its own, only how the
   words are written: capitals, "57th", and the "Street" or "Avenue" the short form leaves off. What comes
   after the first comma, the unit, and a word already written out stay as they are. Another market's
   address is never changed.

   Loads in the browser (window.GVC_STREET, after or before address-aliases.js) and in Node (require).
   Tested by scripts/test-street-name.js.
   ============================================================ */
(function (global, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) module.exports = factory(function () { return require('./address-aliases.js'); });
  else global.GVC_STREET = factory(function () { return global.GVC_ADDR; });
})(typeof window !== 'undefined' ? window : globalThis, function (addr) {
  'use strict';

  var DIR = /^(north|south|east|west)$/i;

  function ordinal(n) {
    var t = n % 100, u = n % 10;
    return n + (t > 10 && t < 14 ? 'th' : u === 1 ? 'st' : u === 2 ? 'nd' : u === 3 ? 'rd' : 'th');
  }
  function title(s) { return s.replace(/\b[a-z]/g, function (c) { return c.toUpperCase(); }); }

  /* the street part, word by word */
  function expand(street) {
    var A = addr(), words = street.trim().split(/\s+/), out = [], house = /^\d/.test(words[0]);
    words.forEach(function (w, i) {
      if (i === 0 && house) { out.push(w); return; }
      var prev = out[out.length - 1] || '', bare = w.replace(/\.$/, ''), n = /^(\d+)(st|nd|rd|th)?$/i.exec(bare);
      if (n) { out.push(DIR.test(prev) || n[2] ? ordinal(+n[1]) : w); return; }
      var glued = /^([nsew])(\d+)(st|nd|rd|th)?$/i.exec(bare);
      if (glued) { out.push(title(A.full(glued[1])), ordinal(+glued[2])); return; }
      // "Mark's", "N.Y.": the list reads the letter after the mark as a direction, so a word with a mark in it stays as typed
      if (!/^[a-z]+$/i.test(bare)) { out.push(w); return; }
      // "Dr" before a name is Doctor
      if (/^dr$/i.test(bare) && i < words.length - 1 && (i === 0 || (house && i === 1))) { out.push(w); return; }
      // "St" in front of a name is Saint: it is the street only at the end, after a number, or before "South"
      if (/^st$/i.test(bare) && i < words.length - 1 && !(i > 1 && /^\d/.test(prev)) && !DIR.test(A.full(words[i + 1]))) { out.push(w); return; }
      // "Avenue S" is a name of its own
      if (/^[nsew]$/i.test(bare) && /^avenue$/i.test(prev) && out.length === (house ? 2 : 1)) { out.push(w); return; }
      var full = A.full(bare).replace('central park avenue south', 'central park south');   // the list's "Park S" rule reaches CPS too
      // a word the list turns into a number ("Fifth") or doesn't know stays as typed
      out.push(/^[a-z ]+$/.test(full) && full !== bare.toLowerCase() ? title(full) : w);
    });
    var last = out[out.length - 1], before = out[out.length - 2] || '';
    if (DIR.test(before) && /^\d+(st|nd|rd|th)$/.test(last)) out.push('Street');
    // "9999 Fifth": a numbered street with no East or West is an avenue
    else if (house && out.length === 2 && /^(\d+(st|nd|rd|th)|[a-z]+)$/i.test(last) && /^\d+$/.test(A.full(last))) out.push('Avenue');
    return out.join(' ');
  }

  function out(address, market) {
    var s = String(address == null ? '' : address);
    if (!s.trim() || !addr() || !/^nyc$/i.test(market || 'NYC')) return s;
    var at = s.search(/,|\s+-\s+/), head = at === -1 ? s : s.slice(0, at);
    return head.trim() ? expand(head) + (at === -1 ? '' : s.slice(at)) : s;
  }

  function isNY(core) {
    core = core || {};
    var st = String(core.state || '').trim();
    return st ? /^(ny|new york)$/i.test(st) : !core.zip && !!core.borough;
  }

  /* does what was typed find this listing? As typed, written out, or in the list's own short form */
  function finds(label, typed) {
    var l = String(label || '').toLowerCase(), q = String(typed || '').trim().toLowerCase().replace(/\s+/g, ' ');
    if (!q || l.indexOf(q) !== -1) return true;
    var A = addr();
    if (!A) return false;
    var starts = function (hay, needle) { return !!needle && (' ' + hay).indexOf(' ' + needle) !== -1; };
    var long = function (s) { return expand(s).toLowerCase(); };
    var at = l.indexOf(','), head = at === -1 ? l : l.slice(0, at);
    if (starts(long(head), q) || starts(long(head), long(q))) return true;
    var short = A.full(q);
    // "Fifth" is 5 in the list: a lone number would find every 5, so it needs the rest of the street
    return !(/^\d+$/.test(short) && !/^\d/.test(q)) && starts(A.full(head), short);
  }

  return { out: out, isNY: isNY, finds: finds };
});
