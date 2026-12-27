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
  var TYPES = { street: 1, avenue: 1, boulevard: 1, drive: 1, lane: 1, road: 1, place: 1, court: 1, terrace: 1, parkway: 1, square: 1, circle: 1, trail: 1 };
  function plain(s) { return String(s || '').toLowerCase().replace(/['\u2019]/g, ''); }
  function words(s) { return plain(s).split(/\s+/).filter(Boolean); }
  function streets(s) {
    var t = plain(s).replace(/[-,.#()\u00b7]+/g, ' ');
    return (global.GVC_ADDR ? global.GVC_ADDR.full(t) : t).split(/\s+/).filter(Boolean);
  }
  function match(typed, text) {
    var hay = plain(text), ws = words(typed);
    if (ws.every(function (w) { return hay.indexOf(w) !== -1; })) return true;
    var have = streets(text), want = streets(typed), named = want.filter(function (w) { return !TYPES[w]; });
    if (!want.length) return true;
    if (named.length) want = named;   // "St" and "Ave" are often left off a name here
    // a house or street number is that number, never the start of a longer one, except while it is still being typed
    if (want.every(function (w, i) { return have.some(function (h) { return h === w || ((i === want.length - 1 || !/^\d/.test(w)) && h.indexOf(w) === 0); }); })) return true;
    var run = want.join(''), rest = have.filter(function (h) { return !TYPES[h]; });
    return run.length >= 5 && rest.some(function (h, i) { return rest.slice(i).join('').indexOf(run) === 0; });   // "ph c" for PHC
  }
  function keep(f) { try { global.history.replaceState(Object.assign({}, global.history.state, { gvcFilters: f }), ''); } catch (e) { /* the list still works */ } }
  function kept() { try { return (global.history.state && global.history.state.gvcFilters) || null; } catch (e) { return null; } }
  var api = { match: match, keep: keep, kept: kept };
  if (typeof module === 'object' && module.exports) module.exports = api;
  global.GVC_SEEK = api;
})(typeof window !== 'undefined' ? window : globalThis);
