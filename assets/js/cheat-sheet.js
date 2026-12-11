/* ============================================================
   CHEAT SHEET MODEL — what a listing's cheat sheet says, for the printed sheet and the screen page
   (stage 7, decisions 48-54).

   One list of sections and one way to turn a fact into words, so the two pages can never
   disagree. The printed layout and its fit-to-page code stay in tools/cheat-sheet/; the screen
   page is workspace/cheat-sheet/. Nothing here reads the seller table: seller lines are screen
   only and never printed (decision 53).

     GVC_CHEAT.SECTIONS                the sections and which facts each holds
     GVC_CHEAT.words(f, core)          one shown fact as text ('' when it has nothing to say)
     GVC_CHEAT.sections(job, { blanks })
                                       [{ title, rows: [{ name, label, text, blank }] }] from
                                       GVC_FACTS.shown(core, job); a row with no words is left off
                                       unless blanks is true (then blank: true); a section with no
                                       rows is left off
     GVC_CHEAT.piedATerre(core, job)   { pct, pctText, share, year } or null. pct is the unit's
                                       shares over the building's total shares (a fraction);
                                       share is pct times the building's tax figure, rounded to
                                       whole dollars. Null when any of the three numbers is
                                       missing, zero or not a number; the year is optional
                                       (null when it is not there).
     GVC_CHEAT.piedText(p)             the printed and on-screen line for piedATerre's answer
     GVC_CHEAT.pick(rows, { closed })  the picker's list: NYC deals Prep through In contract, by
                                       place name; closed: true adds Sold, Rented, Off market and
                                       Archived. A pitch is not a deal and is left out.
     GVC_CHEAT.LIVE, GVC_CHEAT.CLOSED  the two stage lists. The tool needs no workspace-data.js, so
                                       these are its own copy of GVC_WS's STAGES and isArchived; a
                                       test (scripts/test-cheat-model.js) keeps them the same.

   job = a properties row { slug, label, market, kind, stage, core, building } as the pages read it
   (building = { facts }, the unit's place's building).

   Loads in the browser (window.GVC_CHEAT) and in Node (require). Tested by scripts/test-cheat-model.js.
   ============================================================ */
(function (global, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else global.GVC_CHEAT = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';
  var isNode = typeof module === 'object' && module.exports && typeof require === 'function';
  var browser = typeof window !== 'undefined' ? window : globalThis;
  var F = isNode ? require('./job-facts.js') : browser.GVC_FACTS;
  var MK = isNode ? require('./markets.js') : browser.GVC_MARKETS;

  var SECTIONS = [
    { title: 'The apartment', names: ['price', 'rent', 'beds', 'baths', 'sqft', 'exteriorSqft', 'outdoorSpace', 'rooms', 'layoutType', 'floor', 'exposures', 'views', 'ceilingHeight'] },
    { title: 'The money', names: ['maintenance', 'commonCharges', 'taxesMonthly', 'maxFinancing', 'flipTax', 'assessments', 'assessmentBreakdown', 'assessmentPurpose', 'maintenanceSurcharge', 'taxDeduction', 'amenityFee', 'utilities'] },
    { title: 'Board and building rules', group: 'rules' },
    { title: 'The building', names: ['propertyType', 'yearBuilt', 'stories', 'buildingUnits', 'buildingStaff', 'storage', 'parking', 'schoolDistrict', 'buildingFeatures'] },
    { title: 'Keys and management', names: ['keys', 'managementContacts', 'buildingNotes', 'openHouses'] }
  ];

  /* the picker's stages: GVC_WS's STAGES order (Prep, Live, Accepted offer, In contract), then what its
     isArchived calls archived (Sold, Rented, Off market, Archived). Pitch is neither: it is not a deal. */
  var LIVE = ['Prep', 'Live', 'Accepted offer', 'In contract'];
  var CLOSED = ['Sold', 'Rented', 'Off market', 'Archived'];

  var empty = function (v) { return v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length); };
  var commas = function (v) { return Number(v).toLocaleString('en-US'); };

  function words(f, core) {
    var v = f.value;
    if (empty(v)) return '';
    if (f.kind === 'money') return '$' + Number(v).toLocaleString('en-US', { maximumFractionDigits: 2 });
    if (f.name === 'maxFinancing') return v + '%';
    if (f.name === 'baths') return String(v) + (core.halfBaths ? ' + ' + core.halfBaths + ' half' : '');
    if ((f.name === 'sqft' || f.name === 'exteriorSqft') && !Number(v)) return '';   // a 0 sq ft is "not known" (co-ops)
    if (f.name === 'sqft' || f.name === 'exteriorSqft') return Number(v).toLocaleString('en-US') + ' sq ft';
    // a count of shares reads with commas; a year (taxYear) and the other numbers stay as typed
    if ((f.name === 'totalShares' || f.name === 'unitShares') && isFinite(Number(v))) return commas(v);
    if (Array.isArray(v)) return f.kind === 'list' && f.name !== 'buildingFeatures' && f.name !== 'openHouses' ? v.join(', ') : v.join('\n');
    return String(v);
  }

  function sections(job, opts) {
    var blanks = !!(opts && opts.blanks);
    var core = (job && job.core) || {};
    var list = F.shown(core, job || {}).filter(function (f) { return f.name !== 'halfBaths'; });
    var byName = {};
    list.forEach(function (f) { byName[f.name] = f; });
    var out = [];
    SECTIONS.forEach(function (s) {
      var fields = s.group ? list.filter(function (f) { return f.group === s.group; })
        : s.names.map(function (n) { return byName[n]; }).filter(Boolean);
      var rows = [];
      fields.forEach(function (f) {
        var w = words(f, core);
        if (!w && !blanks) return;
        rows.push({ name: f.name, label: f.label.replace(' (%)', ''), text: w, blank: !w });
      });
      if (rows.length) out.push({ title: s.title, rows: rows });
    });
    return out;
  }

  /* a number typed as a number or as text ("2,350", "$19,170,000"); null for anything else, zero or less */
  function num(v) {
    if (typeof v === 'string') v = v.replace(/[\s,$]/g, '');
    if (v === null || v === undefined || v === '') return null;
    var n = Number(v);
    return isFinite(n) && n > 0 ? n : null;
  }

  function piedATerre(core, job) {
    var row = Object.assign({}, job, { core: core || (job && job.core) || {} });
    var c = row.core;
    var units = num(F.shownValue(c, row, 'unitShares')), total = num(F.shownValue(c, row, 'totalShares')), base = num(F.shownValue(c, row, 'buildingTaxBase'));
    if (!units || !total || !base) return null;
    var pct = units / total;
    var year = F.shownValue(c, row, 'taxYear');
    year = num(year) ? String(Math.round(num(year))) : null;
    return { pct: pct, pctText: Number((pct * 100).toFixed(2)) + '%', share: Math.round(pct * base), year: year };
  }

  /* the one place the words for this figure live (Matt may change them: question 1 in the stage 7 plan) */
  function piedText(p) {
    if (!p) return '';
    return 'Pied-à-terre: ' + p.pctText + ' of the building · $' + commas(p.share) + (p.year ? ' (' + p.year + ')' : '');
  }

  function pick(rows, opts) {
    var stages = opts && opts.closed ? LIVE.concat(CLOSED) : LIVE;
    var nm = function (r) { return String((r && (r.label || r.slug)) || ''); };
    return (rows || []).filter(function (r) { return r && MK.cheatSheet(r.market) && stages.indexOf(r.stage) !== -1; })
      .sort(function (a, b) { return nm(a).localeCompare(nm(b), 'en', { numeric: true, sensitivity: 'base' }); });
  }

  return { SECTIONS: SECTIONS, LIVE: LIVE, CLOSED: CLOSED, words: words, sections: sections, piedATerre: piedATerre, piedText: piedText, pick: pick };
});
