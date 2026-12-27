/* ============================================================
   SOUTH STREET FOLDER NAMES → what they tell us about a house (new developments, 2026-12).

   South Street Development Docs is read-only, and its files are deal paperwork. The helper
   (helper/dev-ssdg.js) only lists the top-level folder names of a project and the modified
   times of their files; this file says what each folder name means:

     GVC_SSDG_MAP.read('Purchase HUD')   → { key: 'landClosed' }                    (done: it is signed at the closing)
     GVC_SSDG_MAP.read('Architecturals') → { key: 'architecturals', inProgress: true }
     GVC_SSDG_MAP.read('Survey Topo')    → { diligence: 'Survey' }
     GVC_SSDG_MAP.read('Variance Plan')  → { key: 'permits', inProgress: true }   (applied, not granted)
     GVC_SSDG_MAP.read('Receipts')       → null                                     (ignored)

   Only a purchase settlement statement proves a step is done. Drawings in a folder say the work has begun, never
   that it is finished (806 Riverview's held schematic plans, 2026-12-27). A finish schedule and a "Sale HUD" say
   nothing: one was a blank template, the other a loan's settlement.

   Names are compared without case, and a trailing date ("Architectural Plans 7 6 26",
   "Floor Plans 3 12 26") is ignored. Loads in the browser (window.GVC_SSDG_MAP) and in Node.
   ============================================================ */
(function (global, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else global.GVC_SSDG_MAP = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  // [pattern, result]; the first match wins. Patterns run on the cleaned name.
  var RULES = [
    [/^(purchase )?hud$/, { key: 'landClosed' }],
    [/^sale hud$/, { nothing: true }],          // known names that prove no step, so the log doesn't ask about them each night
    [/^finish schedule$/, { nothing: true }],
    [/^architecturals?$/, { key: 'architecturals', inProgress: true }],
    [/^architectural plans\b/, { key: 'architecturals', inProgress: true }],
    [/^floor plans\b/, { key: 'architecturals', inProgress: true }],
    [/^site plan$/, { key: 'architecturals', inProgress: true }],
    [/^plot +grading plan$/, { key: 'architecturals', inProgress: true }],
    [/^progress photos$/, { key: 'construction', inProgress: true }],
    [/^subdivision application$/, { key: 'permits', inProgress: true }],
    [/^variance plan$/, { key: 'permits', inProgress: true }],
    [/^resolution compliance\b/, { key: 'permits', inProgress: true }],
    [/^survey\b/, { diligence: 'Survey' }],
    [/^geo ?tech$/, { diligence: 'Geotech' }],
    [/^env(i|io)ro?nmental$/, { diligence: 'Environmental' }],
    [/^enviornmental$/, { diligence: 'Environmental' }],
    [/\benvironmental\b/, { diligence: 'Environmental' }],
    [/^tank sweep\b/, { diligence: 'Tank sweep' }],
    [/^flood elevation$/, { diligence: 'Flood elevation' }],
    [/^elevation certificate$/, { diligence: 'Elevation certificate' }]
  ];

  // lower case, single spaces, a trailing date (7 6 26, 3.12.26, 092926) taken off
  function clean(name) {
    return String(name == null ? '' : name).toLowerCase().replace(/\s+/g, ' ').trim()
      .replace(/(\s+[\d.\-\/]+)+$/, '').trim();
  }

  function read(name) {
    var c = clean(name);
    for (var i = 0; i < RULES.length; i++) {
      if (RULES[i][0].test(c)) return Object.assign({}, RULES[i][1]);
    }
    return null;
  }

  return { read: read, clean: clean };
});
