/* ============================================================
   SEEK: one way to match what someone types, however they write an address, and the filters kept for Back.

     GVC_SEEK.match(typed, text)  → true when every word typed is in the text, or the two are the same words once street
                                    names are written one way: "555 West 59th St" finds "555 W59 - PHC", "obrien" finds "O'Brien"
     GVC_SEEK.keep(f)             → remembers a list's filters with this page in the browser's history, so Back brings them back
     GVC_SEEK.kept()              → the filters this page was left with, or null

   Needs address-aliases.js (GVC_ADDR.full) for the street names; without it, only the words as typed are matched.
   Test: node scripts/test-seek.js
   ============================================================ */
(function (global) {
  'use strict';
  var TYPES = { street: 1, avenue: 1, boulevard: 1, drive: 1, lane: 1, road: 1, place: 1, court: 1, terrace: 1, parkway: 1, square: 1, circle: 1, trail: 1 }, UNIT = { apt: 1, apartment: 1, unit: 1, residence: 1 };
  function plain(s) { return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/['\u2019]/g, ''); }
  function words(s) { return plain(s).split(/\s+/).filter(Boolean); }
  function streets(s) {
    var t = plain(s).replace(/[-,.#()\u00b7]+/g, ' ');
    return (global.GVC_ADDR ? global.GVC_ADDR.full(t) : t).split(/\s+/).filter(Boolean);
  }
  /* a word is in the text; a number is never part of a longer one ("55" is not in "555"), except the last word, still being typed;
     a short word starts a word ("st" is not in "1st" or "West") */
  function has(hay, w, last) {
    for (var i = hay.indexOf(w); i !== -1; i = hay.indexOf(w, i + 1)) {
      if (!(/^[a-z]/.test(w) && w.length < 4 && /[a-z0-9]/.test(hay.charAt(i - 1))) && !(/^\d/.test(w) && /\d/.test(hay.charAt(i - 1))) && (last || !(/\d$/.test(w) && /\d/.test(hay.charAt(i + w.length))))) return true;
    }
    return false;
  }
  /* the last word is the start of "street", "apt" or "south", not there yet: the list doesn't empty while it is typed */
  var STARTS = Object.keys(TYPES).concat(Object.keys(UNIT));
  function match(typed, text) {
    if (matches(typed, text)) return true;
    var all = words(typed), w = all.pop() || '', before = all.join(' ');
    if (!/\d/.test(before) || TYPES[streets(w)[0]] || UNIT[w]) return false;
    return (/^[nsew]$/.test(w) || (w.length > 1 && STARTS.some(function (t) { return t.indexOf(w) === 0; }))) && matches(before, text);
  }
  function matches(typed, text) {
    var hay = plain(text);
    if (words(typed).every(function (w, i, ws) { return has(hay, w, i === ws.length - 1); })) return true;
    var have = streets(text), all = streets(typed), want = all.filter(function (w) { return !TYPES[w] && !UNIT[w]; });
    if (!want.length) return false;
    // "St" and "Ave" are often left off a name here, so a typed one is only held against a name that says another one: "Park Place" isn't Park Avenue
    var other = all.some(function (w, i) {
      if (!TYPES[w] || !i) return false;
      var next = have.map(function (h, k) { return h === all[i - 1] ? have[k + 1] || '' : null; }).filter(function (n) { return n !== null; });
      return next.length > 0 && next.every(function (n) { return TYPES[n] && n !== w; });
    });
    if (other) return false;
    // a house or street number is that number, never the start of a longer one, except while it is still being typed ("59t" on the way to "59th")
    if (want.every(function (w, i) {
      var last = i === want.length - 1, half = last && (/^(\d+)(s|t|n|r)$/.exec(w) || [])[1];
      return have.some(function (h) { return h === w || h === half || ((last || !/^\d/.test(w)) && h.indexOf(w) === 0); });
    })) return true;
    var run = want.join(''), rest = have.filter(function (h) { return !TYPES[h]; });
    return run.length >= 5 && rest.some(function (h, i) { return rest.slice(i).join('').indexOf(run) === 0; });   // "ph c" for PHC
  }
  function keep(f) { try { global.history.replaceState(Object.assign({}, global.history.state, { gvcFilters: f }), ''); } catch (e) { /* the list still works */ } }
  function kept() { try { return (global.history.state && global.history.state.gvcFilters) || null; } catch (e) { return null; } }
  var api = { match: match, keep: keep, kept: kept };
  if (typeof module === 'object' && module.exports) module.exports = api;
  global.GVC_SEEK = api;
})(typeof window !== 'undefined' ? window : globalThis);
