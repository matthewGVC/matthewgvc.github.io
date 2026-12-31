/* ============================================================
   CHEAT SHEET MODEL — what a listing's cheat sheet says, for the printed sheet and the screen page
   (stage 7, decisions 48-54).

   One list of sections and one way to turn a fact into words, so the two pages can never
   disagree. The printed layout and its fit-to-page code stay in tools/cheat-sheet/; the screen
   page is workspace/cheat-sheet/. Nothing here reads the seller table: seller lines are screen
   only and never printed (decision 53).

     GVC_CHEAT.HALVES, GVC_CHEAT.SECTIONS
                                       the two halves (The apartment, The building) and the sections, in the order both
                                       pages draw them, each with its half: Details, The money | Building costs, Board and
                                       building rules, About the building, Keys and management (R2)
     GVC_CHEAT.buildingRows(building, listings)
                                       the building half with no apartment behind it, for the building page (see its comment)
     GVC_CHEAT.words(f, core)          one shown fact as text ('' when it has nothing to say)
     GVC_CHEAT.sections(job, { blanks })
                                       [{ title, half, rows: [{ name, label, text, blank }] }] from
                                       GVC_FACTS.shown(core, job); a row with no words is left off
                                       unless blanks is true (then blank: true); a section with no
                                       rows is left off. job.alsoRent (GVC_WS.alsoRent's answer) adds
                                       its rent under the price
     GVC_CHEAT.piedATerre(core, job)   { pct, pctText, share, year } or null. pct is the unit's
                                       shares over the building's total shares (a fraction);
                                       share is pct times the building's tax figure, rounded to
                                       whole dollars. Null when any of the three numbers is
                                       missing, zero or not a number; the year is optional
                                       (null when it is not there).
     GVC_CHEAT.piedText(p)             the printed and on-screen line for piedATerre's answer
     GVC_CHEAT.withPied(secs, line)    sections() with the line set as .pied on Board and building rules, the section created
                                       (rows: []) in its place when the building has no rule rows; no line, no change
     GVC_CHEAT.withRules(secs, job)    sections() with Board and building rules always there for a home in a building: with
                                       no rule known the section is one line, .none 'Not known yet', and a monthly cost its kind of home has
                                       but nobody filled in says the same (both the screen's; print leaves them off)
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
  function places() { return isNode ? require('./places.js') : browser.GVC_PLACES; }

  /* The two halves, then the sections in the order both pages draw them. A row is the building's when its field is a
     building fact (it has a group in job-facts.js) or is one of SEVEN_LISTING_FIELDS, the listing fields that describe the
     building; every other row is the apartment's (R2, 2a). buildingRows reads this same constant. */
  var HALVES = [{ key: 'apartment', title: 'The apartment' }, { key: 'building', title: 'The building' }];
  var SECTIONS = [
    { title: 'Details', half: 'apartment', names: ['price', 'rent', 'beds', 'baths', 'sqft', 'exteriorSqft', 'outdoorSpace', 'rooms', 'layoutType', 'floor', 'exposures', 'views', 'ceilingHeight', 'openHouses'] },
    { title: 'The money', half: 'apartment', names: ['maintenance', 'commonCharges', 'taxesMonthly', 'assessments'] },
    { title: 'Building costs', half: 'building', names: ['flipTax', 'maxFinancing', 'assessmentPurpose', 'assessmentBreakdown', 'maintenanceSurcharge', 'taxDeduction', 'amenityFee', 'utilities'] },
    { title: 'Board and building rules', half: 'building', group: 'rules' },
    { title: 'About the building', half: 'building', names: ['propertyType', 'yearBuilt', 'stories', 'buildingUnits', 'buildingStaff', 'storage', 'parking', 'schoolDistrict', 'buildingFeatures'] },
    { title: 'Keys and management', half: 'building', names: ['keys', 'managementContacts', 'buildingNotes'] }
  ];
  /* the listing fields (stored per listing, not building facts) that describe the building: flip tax, financing allowed, property type, year built, stories, parking, building features */
  var SEVEN_LISTING_FIELDS = ['flipTax', 'maxFinancing', 'propertyType', 'yearBuilt', 'stories', 'parking', 'buildingFeatures'];

  /* the picker's stages: GVC_WS's STAGES order (Prep, Live, Accepted offer, In contract), then what its
     isArchived calls archived (Sold, Rented, Off market, Archived). Pitch is neither: it is not a deal. */
  var LIVE = ['Prep', 'Live', 'Accepted offer', 'In contract'];
  var CLOSED = ['Sold', 'Rented', 'Off market', 'Archived'];

  var empty = function (v) { return v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length); };
  var commas = function (v) { return Number(v).toLocaleString('en-US'); };

  /* an amount as typed or brought in ("2350", "$2,350/mo", "2,350 a month"); one with other words in it ("$28,000/yr", "Included") is
     shown as written, never worked out. Nothing, a word for not knowing and a $0 are "not known": '' */
  function money(v) {
    if (typeof v === 'string') {
      var t = v.trim();
      if (/^(?:n\/?a|tbd|tba|unknown|not known|[-\u2013\u2014?.$]*)$/i.test(t)) return '';
      var m = /^\$?\s*(\d[\d,]*(?:\.\d+)?|\.\d+)\s*(?:\/\s*mo(?:nth)?\.?|(?:a|per)\s+month|monthly)?$/i.exec(t);
      if (!m) return t;
      v = m[1].replace(/,/g, '');
    }
    var n = Number(v);
    return isFinite(n) && n > 0 ? '$' + n.toLocaleString('en-US', { maximumFractionDigits: 2 }) : '';
  }

  function words(f, core) {
    var v = f.value;
    if (empty(v)) return '';
    if (f.kind === 'money') return money(v);
    if (f.name === 'beds' && Number(v) === 0) return 'Studio';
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
        var also = f.name === 'price' && job && job.alsoRent;
        if (also && also.rent) rows.push({ name: 'alsoRent', label: also.active ? 'Also for rent' : 'Also a rental', text: '$' + commas(also.rent) + ' a month', blank: false });
      });
      if (rows.length) out.push({ title: s.title, half: s.half, rows: rows });
    });
    return out;
  }

  /* The building's own sections, with no apartment behind them (the building page, R2 2c). building = { facts } or null;
     listings = the listings the viewer may see in that building (jobs shaped like sections()'s: { slug, label, market, kind, stage, core }),
     already cut by who-sees: only the ones whose stage is in LIVE are read. Returns the building half of SECTIONS, same order:
       [{ title, half: 'building', rows: [{ name, label, text, blank, from, values }] }]
     A building fact always has a row: its value, or text 'Not known yet' with blank true (an empty line is a prompt to ask).
     One of the seven listing fields has a row only when a live listing has a value; text is the value read as the Cheat Sheet
     reads it. Flip tax and financing allowed say where they came from (text '2% of the price (from our listing 12E)', from '12E') and,
     when two live apartments disagree, list both (text 'v1 (from our listing 12E)' / 'v2 (from our listing 4A)' on separate lines, from null); values is
     [{ text, from }] for every apartment that has one. The other five take the first live listing's value (from null, values []).
     Nothing else is taken from a listing. */
  function buildingRows(building, listings) {
    var bf = (building && building.facts) || {};
    var live = (listings || []).filter(function (l) { return l && LIVE.indexOf(l.stage) !== -1; });
    var fromFor = function (l) { var c = l.core || {}; return String(c.unit || l.label || l.slug || '').trim(); };
    var perListing = live.map(function (l) {
      var core = l.core || {}, byName = {};
      F.shown(core, l).forEach(function (f) { byName[f.name] = f; });
      return { from: fromFor(l), core: core, byName: byName };
    });
    var out = [];
    SECTIONS.forEach(function (s) {
      if (s.half !== 'building') return;
      var names = s.group ? F.FIELDS.filter(function (f) { return f.group === s.group; }).map(function (f) { return f.name; }) : s.names;
      var rows = [];
      names.forEach(function (n) {
        var def = F.FIELDS.filter(function (f) { return f.name === n; })[0];
        if (!def) return;
        var label = def.label.replace(' (%)', '');
        if (F.BUILDING_FACTS.indexOf(n) !== -1) {
          var rec = bf[n], v = rec && typeof rec === 'object' && !Array.isArray(rec) && 'value' in rec ? rec.value : rec;
          var w = words({ name: n, kind: def.kind, value: v }, {});
          rows.push({ name: n, label: label, text: w || 'Not known yet', blank: !w, from: null, values: [] });
          return;
        }
        var vals = [];
        perListing.forEach(function (p) {
          var f = p.byName[n], t = f ? words(f, p.core) : '';
          if (t) vals.push({ text: t, from: p.from });
        });
        if (!vals.length) return;
        var named = n === 'flipTax' || n === 'maxFinancing', text, from = null;
        if (!named) text = vals[0].text;
        else if (vals.every(function (x) { return x.text === vals[0].text; })) { from = vals[0].from; text = vals[0].text + (from ? ' (from our listing ' + from + ')' : ''); }
        else text = vals.map(function (x) { return x.text + (x.from ? ' (from our listing ' + x.from + ')' : ''); }).join('\n');
        rows.push({ name: n, label: label, text: text, blank: false, from: from, values: named ? vals : [] });
      });
      if (rows.length) out.push({ title: s.title, half: s.half, rows: rows });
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

  /* The pied-a-terre line belongs to Board and building rules (the building half). Give sections() back with that section
     carrying the line as .pied; when the building has no rule rows the section is created (rows: []) at its place in the
     model's order, so the line always has a home, on screen and in print. No line: the sections as they were. */
  var RULES_TITLE = 'Board and building rules';
  function rulesAt(out) {   // where that section is in `out`, made there when it is missing
    var rank = function (t) { for (var i = 0; i < SECTIONS.length; i++) if (SECTIONS[i].title === t) return i; return SECTIONS.length; };
    var at = -1, i;
    for (i = 0; i < out.length; i++) if (out[i].title === RULES_TITLE) at = i;
    if (at === -1) {
      at = out.length;
      for (i = 0; i < out.length; i++) if (rank(out[i].title) > rank(RULES_TITLE)) { at = i; break; }
      out.splice(at, 0, { title: RULES_TITLE, half: 'building', rows: [] });
    }
    return at;
  }
  function withPied(secs, line) {
    var out = (secs || []).slice();
    if (!line) return out;
    var at = rulesAt(out);
    out[at] = Object.assign({}, out[at], { pied: line });
    return out;
  }
  /* a monthly cost this kind of home has (GVC_FACTS.costsFor: a co-op's or Condop's maintenance, a condo's common charges and taxes)
     that nobody has filled in says so, in its own place; not for a rental, nor while the type isn't known, and a
     house may have no common charges or HOA at all */
  function costsMissing(out, job) {
    var core = job.core || {}, kind = F.homeKind(F.shownValue(core, job, 'propertyType'), job.market);
    if (!kind || job.kind === 'rental') return;
    var MONEY = SECTIONS[1], at = -1, have = {};
    out.forEach(function (s, i) { if (s.title === MONEY.title) at = i; });
    (at === -1 ? [] : out[at].rows).forEach(function (r) { have[r.name] = r; });
    F.fieldsFor(job).forEach(function (f) { if (f.cost && !have[f.name] && !(kind === 'house' && f.name === 'commonCharges')) have[f.name] = { name: f.name, label: f.label, text: 'Not known yet', blank: false }; });
    var rows = MONEY.names.map(function (n) { return have[n]; }).filter(Boolean);
    if (!rows.length) return;
    var sec = { title: MONEY.title, half: MONEY.half, rows: rows };
    if (at === -1) out.splice(out.length && out[0].title === SECTIONS[0].title ? 1 : 0, 0, sec); else out[at] = Object.assign({}, out[at], sec);
  }
  function withRules(secs, job) {
    var out = (secs || []).slice(), core = (job && job.core) || {};
    if (!out.length || !(core.unit || (job && job.building))) return out;   // nothing known at all, or a house with no building over it
    costsMissing(out, job);
    var at = rulesAt(out);
    if (!out[at].rows.length) out[at] = Object.assign({}, out[at], { none: 'Not known yet' });
    return out;
  }

  /* the one place the words for this figure live (Matt, question 1: no year, no applies-or-not verdict) */
  function piedText(p) {
    if (!p) return '';
    return 'Unit\'s share of the assessed value: $' + commas(p.share) + ' (' + p.pctText + ' of the shares)';
  }

  function pick(rows, opts) {
    var stages = opts && opts.closed ? LIVE.concat(CLOSED) : LIVE;
    var nm = function (r) { return String((r && (r.label || r.slug)) || ''); };
    return (rows || []).filter(function (r) { return r && MK.cheatSheet(r.market) && stages.indexOf(r.stage) !== -1 && !places().lostPitch(r); })   // a pitch we didn't win was never a listing
      .sort(function (a, b) { return nm(a).localeCompare(nm(b), 'en', { numeric: true, sensitivity: 'base' }); });
  }

  return { HALVES: HALVES, SECTIONS: SECTIONS, SEVEN_LISTING_FIELDS: SEVEN_LISTING_FIELDS, buildingRows: buildingRows, LIVE: LIVE, CLOSED: CLOSED, words: words, sections: sections, piedATerre: piedATerre, piedText: piedText, withPied: withPied, withRules: withRules, pick: pick };
});
