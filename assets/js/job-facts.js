/* ============================================================
   JOB FACTS — which source's value a job's fact shows.

   A job's facts (price, beds, sq ft, city…) can arrive from six places.
   Each fact keeps every source's own value, and shows the best-ranked one:

     DE > Matt > Asana > form > doc > legacy          (D43, D52, D79)

   "legacy" is a value typed into the tools before v2: it only fills gaps.

   The shape (one entry per fact name):

     facts.price = {
       value:    2250000,          what the job shows
       source:   'Matt',           whose value that is
       bySource: { DE: 2400000, Matt: 2250000, Asana: 2300000 }
     }                             every source's latest value, kept so a later
                                   run can tell whether a source's OWN value moved

     GVC_FACTS.applyFact(facts, field, source, value)
       → { facts, changed, warn? }
         facts    a new object (the input is never changed)
         changed  true when the shown value or its source changed
         warn     { source, value } while the shown value is Matt's and DE's
                  (else Asana's) current value differs from it (D78, M17)

     GVC_FACTS.adoptEdit(facts, field, shown, noRecordSource?)
       → facts (a new object; the same object when nothing changes)
         For a value changed outside the helper (a builder saving core):
         shown differs from the record → it becomes Matt's (a signed-in edit
         is Matt's, D78); no record yet → noRecordSource (default 'legacy',
         D79). Callers run it before applyFact so a source repeating its old
         value never overwrites the edit. A number and the same number
         written as text are the same value (the builders save numbers as
         strings, e.g. "2250000"), so a save that only re-types DE's figure
         is not an edit.
         Stage 5: for the seven READONLY facts (price, original price, beds, baths,
         half baths, sq ft, description) a drifted value is never Matt's: it is kept
         as a 'form' entry (Elliman's or Asana's value still shows; a library-only
         fact shows the form value). Every other fact is unchanged. D78 stays for
         those; for the seven, decision 42 replaces it.

     GVC_FACTS.READONLY, BUILDING_FACTS, homeOf(name, row), shownValue(core, row, name),
     factSame(a, b): the read-only list, the 32 building facts (the grouped extras),
     where a read-only fact's new value starts ('Elliman' or 'Asana'), the value
     shown() gives for one fact, and "same value" (null, '' and spaces are one empty;
     2250000 and "2,250,000" are one value; '' against 0 is the same, null against 0 is not).
     shown(core, row): row.building = { facts } (a unit's place's building) fills a
     building fact the unit holds no value for (source 'Building'); a value the unit
     holds is its override. A read-only fact also carries readonly / firstHand.

   The rules:
     - An empty value (null, undefined, '') is ignored: a source going quiet
       never clears a fact.
     - A source replaces the shown value when it ranks the same as or higher
       than the source shown now; a lower one is only remembered in bySource.
     - Matt's typed value always takes the fact, even over DE (D78), and then
       holds until DE's OWN value changes: DE sending the same value it had
       when Matt typed (compared against bySource.DE) leaves Matt's in place,
       with a warning. A DE value that differs from DE's previous one (or DE's
       first value ever) replaces Matt's, and the change is logged by the caller.

   DE sends 0 for a square footage or a bath count it doesn't know (most
   co-ops): deBlank(field, value) says so, and that DE value is never shown,
   never warns and is never stored by the DE sync (Match's M4 uses the same
   rule). DE's 0 beds is a studio and counts. forget(facts, field, source)
   drops one source's value and shows the best one left.

   For the job page (Slice 3), further down: FIELDS and fieldsFor(row) (what a job
   shows by market, type and sale or rental), shown(core, row) (value, badge, other
   sources, warning), clear(facts, field) (drop Matt's value) and parseValue(kind, text)
   (a typed value, or a plain sentence saying what is wrong).

   Loads in the browser (window.GVC_FACTS) and in Node (require).
   Tested by scripts/test-job-facts.js.
   ============================================================ */
(function (global, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else global.GVC_FACTS = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';
  var MK = typeof module === 'object' && module.exports && typeof require === 'function' ? require('./markets.js') : (typeof window !== 'undefined' ? window : globalThis).GVC_MARKETS;   // what differs by market (markets.js)

  var RANK = ['DE', 'Matt', 'Asana', 'form', 'doc', 'legacy'];

  function rankOf(source) { return RANK.indexOf(source); }
  function empty(v) { return v === null || v === undefined || v === ''; }
  function eq(a, b) { return a === b || JSON.stringify(a) === JSON.stringify(b); }
  /* a number and the same number as text ("2250000", " 2,250,000 ") are one value */
  function numOf(v) {
    if (typeof v === 'number') return isFinite(v) ? v : null;
    if (typeof v !== 'string') return null;
    var s = v.replace(/[\s,$]/g, '');
    return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : null;
  }
  function sameValue(a, b) {
    if (eq(a, b)) return true;
    if (typeof a !== 'number' && typeof b !== 'number') return false;
    var x = numOf(a), y = numOf(b);
    return x !== null && y !== null && x === y;
  }
  /* the rule of SQL fact_same: null, absent, '' and spaces are one "empty"; a number and its numeric
     text are one value; '' against a numeric 0 is the same (a studio), null against 0 is not */
  function blankish(v) { return v === null || v === undefined || (typeof v === 'string' && !v.trim()); }
  function factSame(a, b) {
    var ea = blankish(a), eb = blankish(b);
    if (ea && eb) return true;
    if (ea || eb) {
      var other = ea ? b : a, blank = ea ? a : b;
      return typeof blank === 'string' && numOf(other) === 0;
    }
    var x = numOf(a), y = numOf(b);
    if (x !== null && y !== null) return x === y;
    return eq(a, b);
  }

  /* DE's 0 sq ft / 0 baths means "not known" (co-ops); 0 beds is a studio (M4) */
  var DE_ZERO_BLANK = ['sqft', 'baths'];
  /* A third argument (the Elliman baths, null or undefined for none) also makes half baths 0 blank
     when Elliman's baths is blank or absent; a two-argument call is as before. */
  function deBlank(field, value) {
    if (arguments.length >= 3 && field === 'halfBaths') {
      if (empty(value) || Number(value) !== 0) return false;
      var b = arguments[2];
      return empty(b) || deBlank('baths', b);
    }
    return DE_ZERO_BLANK.indexOf(field) !== -1 && !empty(value) && Number(value) === 0;
  }

  /* a condop is a co-op with condo rules (Ayuen, 2026-12-14): Asana's Co-op or its Cond-op agrees with a shown Condop */
  function condopSame(field, shown, asana) { return field === 'propertyType' && /^cond-?op$/i.test(String(shown).trim()) && /^co(nd)?-?op$/i.test(String(asana).trim()); }

  /* the warning a shown fact carries, or undefined (field: so DE's blank 0 never warns) */
  function warnOf(fact, field) {
    if (!fact || fact.source !== 'Matt') return undefined;
    var by = fact.bySource || {};
    if (!empty(by.DE) && !deBlank(field, by.DE) && !eq(by.DE, fact.value)) return { source: 'DE', value: by.DE };
    if (!empty(by.Asana) && !condopSame(field, fact.value, by.Asana) && !eq(by.Asana, fact.value)) return { source: 'Asana', value: by.Asana };
    return undefined;
  }

  function applyFact(facts, field, source, value) {
    if (rankOf(source) === -1) throw new Error('Unknown fact source: ' + source);
    var out = Object.assign({}, facts || {});
    var cur = out[field];
    if (empty(value)) {
      var r0 = { facts: out, changed: false };
      var w0 = warnOf(cur, field);
      if (w0) r0.warn = w0;
      return r0;
    }
    var by = Object.assign({}, (cur && cur.bySource) || {});
    var before = by[source];
    by[source] = value;

    var take;
    if (!cur) take = true;
    else if (source === 'Matt') take = true;
    else if (cur.source === 'Matt' && source === 'DE') take = empty(before) || !eq(before, value);
    else take = rankOf(source) <= rankOf(cur.source);

    var next = take ? { value: value, source: source, bySource: by }
                    : { value: cur.value, source: cur.source, bySource: by };
    out[field] = next;
    var res = { facts: out, changed: !cur || !eq(cur.value, next.value) || cur.source !== next.source };
    var w = warnOf(next, field);
    if (w) res.warn = w;
    return res;
  }

  /* one source no longer has this fact: what it said goes. If that was the value shown, Elliman's or the team's own is, or
     nothing: what a document or an earlier tool once said is older still */
  function takeBack(facts, field, source) {
    var cur = facts && facts[field];
    if (!cur || !cur.bySource || !(source in cur.bySource)) return facts;
    var out = Object.assign({}, facts), by = Object.assign({}, cur.bySource);
    delete by[source];
    if (cur.source !== source) { out[field] = Object.assign({}, cur, { bySource: by }); return out; }
    var next = Object.keys(by).filter(function (s) { return ['DE', 'Matt', 'form'].indexOf(s) !== -1 && !empty(by[s]); }).sort(function (a, b) { return rankOf(a) - rankOf(b); })[0];
    if (next) out[field] = { value: by[next], source: next, bySource: by }; else delete out[field];
    return out;
  }

  function adoptEdit(facts, field, shown, noRecordSource) {
    if (empty(shown)) return facts;
    var cur = facts && facts[field];
    if (cur && READONLY.indexOf(field) !== -1) {
      // decision 42: the seven are never a Matt value; the edit is a form entry that a feed value outranks
      var seen = recShown(cur, field, facts);
      if (seen && !empty(seen.value) && sameValue(seen.value, shown)) return facts;
      if (cur.bySource && !empty(cur.bySource.form) && sameValue(cur.bySource.form, shown)) return facts;
      return applyFact(facts, field, 'form', shown).facts;
    }
    if (cur && sameValue(cur.value, shown)) return facts;
    var out = Object.assign({}, facts || {});
    if (!cur) {
      var src = noRecordSource || 'legacy', by = {};
      by[src] = shown;
      out[field] = { value: shown, source: src, bySource: by };
    } else {
      out[field] = { value: shown, source: 'Matt', bySource: Object.assign({}, cur.bySource || {}, { Matt: shown }) };
    }
    return out;
  }

  /* ---------- the fields the job page shows (facts dictionary §1-§5) ---------- */

  // 'Matt' is the team's own value, typed in the workspace by anyone since overhaul 4b; it shows as Team
  var BADGE = { DE: 'DE', Matt: 'Team', Asana: 'Asana', form: 'Form', doc: 'Document', legacy: 'Earlier tool', Building: 'Building' };   // Building is read in shown(), never ranked or applied

  var TYPES = ['Co-op', 'Condo', 'Condop', 'Townhouse', 'Single family', 'Other'];
  var HOUSES = ['Townhouse', 'Single family', 'Other'];

  /* cost: true = a monthly cost, there only when costsFor says this home has it.
     markets / types: only for those (no list = all). rental: true = rentals only,
     false = sales only, missing = both. */
  var FIELDS = [
    { name: 'address', label: 'Address', kind: 'text', tier: 'core' },
    { name: 'unit', label: 'Unit', kind: 'text', tier: 'core' },
    { name: 'city', label: 'City', kind: 'text', tier: 'core' },
    { name: 'state', label: 'State', kind: 'text', tier: 'core' },
    { name: 'zip', label: 'Zip', kind: 'text', tier: 'core' },
    { name: 'neighborhood', label: 'Neighborhood', kind: 'pick', tier: 'core' },
    { name: 'propertyType', label: 'Property type', kind: 'pick', tier: 'core', options: TYPES },
    { name: 'price', label: 'Price', kind: 'money', tier: 'core', rental: false },
    { name: 'rent', label: 'Rent per month', kind: 'money', tier: 'core', rental: true },
    { name: 'originalPrice', label: 'Original price', kind: 'money', tier: 'core', rental: false },
    { name: 'maintenance', label: 'Maintenance', kind: 'money', tier: 'core', cost: true },
    { name: 'commonCharges', label: 'Common charges', kind: 'money', tier: 'core', cost: true },
    { name: 'taxesMonthly', label: 'Taxes per month', kind: 'money', tier: 'core', cost: true },
    { name: 'maxFinancing', label: 'Max financing (%)', kind: 'number', tier: 'core', markets: ['NYC'], types: ['Co-op', 'Condop', 'Condo'], rental: false },   // condos too since the cheat sheet (11-04)
    { name: 'flipTax', label: 'Flip tax', kind: 'text', tier: 'core', markets: ['NYC'], types: ['Co-op', 'Condop'], rental: false },
    { name: 'assessments', label: 'Assessments', kind: 'text', tier: 'core' },
    { name: 'lotSize', label: 'Lot size', kind: 'text', tier: 'core', markets: ['NJ', 'FL'], types: HOUSES },
    { name: 'beds', label: 'Beds', kind: 'number', tier: 'core' },
    { name: 'baths', label: 'Baths', kind: 'baths', tier: 'core' },
    { name: 'halfBaths', label: 'Half baths', kind: 'number', tier: 'core' },
    { name: 'sqft', label: 'Sq ft', kind: 'number', tier: 'core' },
    { name: 'interiorFeatures', label: 'Interior features', kind: 'list', tier: 'core' },
    { name: 'buildingFeatures', label: 'Building features', kind: 'list', tier: 'core' },
    { name: 'description', label: 'Description', kind: 'long', tier: 'core' },
    { name: 'shortDescription', label: 'Short description', kind: 'long', tier: 'core' },
    { name: 'openHouses', label: 'Open houses', kind: 'list', tier: 'core' },
    { name: 'mlsBoard', label: 'MLS board', kind: 'text', tier: 'core' },
    /* extras */
    { name: 'borough', label: 'Borough', kind: 'text', tier: 'extra', markets: ['NYC'] },
    { name: 'rooms', label: 'Rooms', kind: 'number', tier: 'extra' },
    { name: 'layoutType', label: 'Layout', kind: 'pick', tier: 'extra' },
    { name: 'floor', label: 'Floor', kind: 'number', tier: 'extra' },
    { name: 'exposures', label: 'Exposures', kind: 'list', tier: 'extra' },
    { name: 'views', label: 'Views', kind: 'list', tier: 'extra' },
    { name: 'ceilingHeight', label: 'Ceiling height', kind: 'text', tier: 'extra' },
    { name: 'outdoorSpace', label: 'Outdoor space', kind: 'text', tier: 'extra' },
    { name: 'yearBuilt', label: 'Year built', kind: 'number', tier: 'extra' },
    { name: 'stories', label: 'Stories', kind: 'number', tier: 'extra' },
    { name: 'parking', label: 'Parking', kind: 'text', tier: 'extra' },
    { name: 'headline', label: 'Headline', kind: 'text', tier: 'extra' },
    // a new-development house's (D141): these come from the job
    { name: 'completion', label: 'Estimated completion', kind: 'text', tier: 'extra', rental: false },
    { name: 'basementSqft', label: 'Basement sq ft', kind: 'number', tier: 'extra', rental: false },
    { name: 'exteriorSqft', label: 'Outdoor sq ft', kind: 'number', tier: 'extra' },
    // a co-op's shares: the unit's own (the building's totals are the three money facts below). NYC co-ops and condops only.
    { name: 'unitShares', label: 'Shares (this unit)', kind: 'number', tier: 'extra', markets: ['NYC'], types: ['Co-op', 'Condop'] },
    /* the agents' cheat sheet (Ayuen's Notion "CheatSheets", 11-04): every field is here even when
       most jobs leave it empty. group = its own closed section on the job page (GROUPS below). */
    { name: 'petPolicy', label: 'Pets', kind: 'text', tier: 'extra', group: 'rules' },
    { name: 'subletPolicy', label: 'Subletting', kind: 'long', tier: 'extra', group: 'rules' },
    { name: 'piedATerre', label: 'Pied-à-terre', kind: 'text', tier: 'extra', group: 'rules', markets: MK.CODES.filter(MK.piedATerre) },
    { name: 'piedATerreTax', label: 'Pied-à-terre tax', kind: 'text', tier: 'extra', group: 'rules', markets: MK.CODES.filter(MK.piedATerre) },
    { name: 'llcPurchase', label: 'LLC purchases', kind: 'text', tier: 'extra', group: 'rules' },
    { name: 'trustPurchase', label: 'Trust purchases', kind: 'text', tier: 'extra', group: 'rules' },
    { name: 'guarantors', label: 'Guarantors', kind: 'text', tier: 'extra', group: 'rules' },
    { name: 'gifting', label: 'Gifting', kind: 'text', tier: 'extra', group: 'rules' },
    { name: 'coPurchasing', label: 'Co-purchasing', kind: 'text', tier: 'extra', group: 'rules' },
    { name: 'parentPurchase', label: 'Parents buying for a child', kind: 'text', tier: 'extra', group: 'rules' },
    { name: 'postClosingLiquidity', label: 'Post-closing liquidity', kind: 'text', tier: 'extra', group: 'rules' },
    { name: 'debtToIncome', label: 'Debt-to-income', kind: 'text', tier: 'extra', group: 'rules' },
    { name: 'boardInterview', label: 'Board interview', kind: 'text', tier: 'extra', group: 'rules' },
    { name: 'washerDryer', label: 'Washer/dryer', kind: 'text', tier: 'extra', group: 'rules' },
    { name: 'alterationRules', label: 'Renovations', kind: 'long', tier: 'extra', group: 'rules' },
    { name: 'moveFees', label: 'Move-in fees', kind: 'text', tier: 'extra', group: 'rules' },
    { name: 'bikes', label: 'Bike storage', kind: 'text', tier: 'extra', group: 'rules' },
    { name: 'waitlists', label: 'Waitlists', kind: 'text', tier: 'extra', group: 'rules' },   // for storage, bikes or parking
    { name: 'assessmentBreakdown', label: 'Assessment breakdown', kind: 'long', tier: 'extra', group: 'money' },
    { name: 'assessmentPurpose', label: 'Assessment for', kind: 'text', tier: 'extra', group: 'money' },
    { name: 'maintenanceSurcharge', label: 'Surcharge', kind: 'text', tier: 'extra', group: 'money' },
    { name: 'taxDeduction', label: 'Tax deductible', kind: 'text', tier: 'extra', group: 'money' },
    { name: 'amenityFee', label: 'Amenity fee', kind: 'text', tier: 'extra', group: 'money' },
    { name: 'utilities', label: 'Utilities', kind: 'text', tier: 'extra', group: 'money' },
    // the co-op pied-a-terre figure's building inputs (stage 7, decision 54): the unit's share of the building's
    // total shares times this figure. GVC_CHEAT.piedATerre works it out. NYC co-ops and condops only, like flipTax.
    { name: 'totalShares', label: 'Total shares', kind: 'number', tier: 'extra', group: 'money', markets: ['NYC'], types: ['Co-op', 'Condop'] },
    { name: 'buildingTaxBase', label: 'Assessed value (from the tax bill)', kind: 'money', tier: 'extra', group: 'money', markets: ['NYC'], types: ['Co-op', 'Condop'] },
    { name: 'taxYear', label: 'Tax year', kind: 'number', tier: 'extra', group: 'money', markets: ['NYC'], types: ['Co-op', 'Condop'] },
    { name: 'buildingUnits', label: 'Units in the building', kind: 'number', tier: 'extra', group: 'building' },
    { name: 'buildingStaff', label: 'Staff', kind: 'text', tier: 'extra', group: 'building' },
    { name: 'storage', label: 'Storage', kind: 'long', tier: 'extra', group: 'building' },
    { name: 'schoolDistrict', label: 'School district', kind: 'text', tier: 'extra', group: 'building' },
    { name: 'keys', label: 'Keys', kind: 'text', tier: 'extra', group: 'building' },
    { name: 'managementContacts', label: 'Management', kind: 'long', tier: 'extra', group: 'building' },
    { name: 'buildingNotes', label: 'Notes', kind: 'long', tier: 'extra', group: 'building' }
  ];

  /* the job page's closed sections for grouped extras, in order (an extra with no group is under Extras) */
  var GROUPS = [
    { key: 'rules', label: 'Board and building rules' },
    { key: 'money', label: 'More on the money' },
    { key: 'building', label: 'Building, keys and management' }
  ];

  /* The words a type arrives as: ours, Asana's (Cond-op, Single Family Home) and what people type (Condominium) */
  var TYPE_WORDS = [[/^co-?op(erative)?$/i, 'Co-op'], [/^condo(minium)?$/i, 'Condo'], [/^cond-?op$/i, 'Condop'],
    [/^town ?(house|home)$/i, 'Townhouse'], [/^single[ -]family( home| house)?$/i, 'Single family'], [/^other$/i, 'Other']];
  /* a stored type → { type, word }. Asana joins several ("Co-op, Residential, Resale"): the one real type counts, as it was
     written; with none, or two that differ, nothing is guessed and both are the stored words. null when empty */
  function readType(t) {
    var all = (Array.isArray(t) ? t.join(', ') : typeof t === 'string' ? t : '').trim(), hits = [];
    if (!all) return null;
    all.split(',').forEach(function (part) {
      var w = part.trim();
      TYPE_WORDS.forEach(function (x) { if (x[0].test(w) && !hits.some(function (h) { return h.type === x[1]; })) hits.push({ type: x[1], word: x[1] === 'Condop' ? 'Condop' : w }); });
    });
    return hits.length === 1 ? hits[0] : { type: all, word: all };
  }
  /* a job's property type (one of TYPES, else the stored words, else null). Also takes the stored value itself */
  function stored(x) { return x && typeof x === 'object' && !Array.isArray(x) ? (x.core || {}).propertyType : x; }
  function typeOf(x) { var t = readType(stored(x)); return t && t.type; }
  /* the same type as a piece prints it: "Single Family Home" stays as Asana wrote it */
  function typeWord(x) { var t = readType(stored(x)); return t ? t.word : ''; }
  /* 'co-op' | 'condop' | 'condo' | 'house' | null (not known; a New Jersey or Florida home with no known type is a house) */
  function homeKind(type, market) {
    var t = typeOf(type);
    if (t === 'Co-op' || t === 'Condop' || t === 'Condo') return t.toLowerCase();
    return HOUSES.indexOf(t) !== -1 || MK.houses(market) ? 'house' : null;
  }
  /* a Showsheet that is a Condop's: its ownership button is a condo's, its terms are a co-op's (Matt, 2026-12-22) */
  function condopSheet(type, ownership) { return ownership === 'condo' && typeOf(type) === 'Condop'; }
  /* The monthly costs and taxes a home has (GVC_MARKETS.monthlyCosts): the one answer the job page, the Cheat Sheet, the
     Showsheet and the Seller Package all draw from. market: 'NYC' or a sheet's 'nyc'. ownership: a Showsheet's own choice
     ('co-op', 'condo', 'new-con', 'none', 'house'), which wins over the type except that a condo's sheet may be a Condop's,
     or a co-op's where the sheet has no co-op of its own */
  function costsFor(market, type, ownership) {
    var code = MK.orDefault(String(market || '').toUpperCase()), kind = homeKind(type, code);
    if (ownership === 'house') kind = 'house';
    else if (ownership === 'co-op') kind = 'co-op';
    else if (ownership) kind = ownership === 'condo' && (kind === 'condop' || (kind === 'co-op' && !MK.coopMaintenance(code))) ? kind : 'condo';
    return MK.monthlyCosts(code, kind);
  }

  /* the fields that apply to this job: by market, property type and sale or rental.
     A job with no property type yet shows every type-specific field of its market. */
  function fieldsFor(row) { return fieldsIn(FIELDS, row); }
  function fieldsIn(list, row) {
    var market = row && row.market, rental = !!(row && row.kind === 'rental'), type = typeOf(row), costs = {};
    costsFor(market, type).forEach(function (c) { costs[c.name] = c; });
    return list.filter(function (f) {
      if (f.cost && !costs[f.name]) return false;
      if (f.markets && market && f.markets.indexOf(market) === -1) return false;
      if (f.types && type && f.types.indexOf(type) === -1) return false;
      if (f.rental === true && !rental) return false;
      if (f.rental === false && rental) return false;
      return true;
    }).map(function (f) {
      return Object.assign({}, f, f.name === 'commonCharges' ? { label: costs.commonCharges.label } : {});   // HOA for a New Jersey or Florida house
    });
  }

  /* the facts stage 5 makes read-only in the workspace (decision 42): Elliman and Asana own them.
     rent stays editable (nothing fills it). */
  var READONLY = ['price', 'originalPrice', 'beds', 'baths', 'halfBaths', 'sqft', 'description'];
  /* the facts a building holds for every unit in it: the grouped cheat-sheet extras, from FIELDS, in order */
  var BUILDING_FACTS = FIELDS.filter(function (f) { return !!f.group; }).map(function (f) { return f.name; });

  /* where a read-only fact's new value starts: Elliman for a linked job's listing facts, else Asana.
     Called only for a fact shown() marks readonly; null for any other name. */
  var ELLIMAN_FACTS = ['price', 'beds', 'baths', 'halfBaths', 'sqft'];
  function homeOf(name, row) {
    if (READONLY.indexOf(name) === -1) return null;
    return ELLIMAN_FACTS.indexOf(name) !== -1 && row && row.de_listing_id ? 'Elliman' : 'Asana';
  }

  function bathsDEOf(facts) { var b = facts && facts.baths; return b && b.bySource ? b.bySource.DE : undefined; }
  /* deBlank for a stored DE value of one fact (half baths also looks at the Elliman baths) */
  function blankDE(name, value, facts) {
    return name === 'halfBaths' ? deBlank(name, value, bathsDEOf(facts)) : deBlank(name, value);
  }
  /* a fact's record without an Elliman value that is only a blank 0; null when nothing is left */
  function recShown(rec, name, facts) {
    if (rec && rec.bySource && blankDE(name, rec.bySource.DE, facts)) return forgetIn(rec, 'DE');
    return rec || null;
  }
  /* does the record hold a non-empty Elliman (not a blank 0) or Asana value for this fact? */
  function feedHas(name, facts) {
    var rec = facts[name], by = rec && rec.bySource;
    if (!by) return false;
    return (!empty(by.DE) && !blankDE(name, by.DE, facts)) || !empty(by.Asana);
  }
  /* true = read-only, false = library-only (the listing's own first-hand value), null = not one of the seven.
     Half baths follows baths: it is library-only only when baths is and it has no feed value of its own. */
  function readonlyOf(name, facts) {
    if (READONLY.indexOf(name) === -1) return null;
    return feedHas(name, facts) || (name === 'halfBaths' && feedHas('baths', facts));
  }
  /* Asana and Elliman keep a rental's monthly rent in the one price they have. Only on a rental row, and only while it
     reads as a month's rent (the limit asana-map.js tells a rental by): a sale price never stands in for a rent. */
  var RENT_UNDER = 100000;
  function rentFrom(core, row) {
    if (!row || row.kind !== 'rental') return null;
    var p = entryOf({ name: 'price' }, core, row), n = Number(String(p.value == null ? '' : p.value).replace(/[$,\s]/g, ''));
    return n > 0 && n < RENT_UNDER ? p : null;
  }
  function hasVal(v) { return !empty(v) && !(Array.isArray(v) && !v.length); }

  /* one field with what it shows (the field's definition, the core, the row) */
  function entryOf(f, core, row) {
    var facts = core.facts || {};
    var rec = facts[f.name], legacyOk = true;
    if (rec && rec.bySource && blankDE(f.name, rec.bySource.DE, facts)) {   // an older DE run stored its 0: never shown
      rec = forgetIn(rec, 'DE');
      legacyOk = false;                                              // core still holds that 0
    }
    var out = { name: f.name, label: f.label, kind: f.kind, tier: f.tier, group: f.group || null, others: [] };
    if (rec && !empty(rec.value)) {
      out.value = rec.value; out.source = rec.source; out.badge = BADGE[rec.source] || rec.source;
      var by = rec.bySource || {};
      RANK.forEach(function (src) {
        if (src !== rec.source && !empty(by[src]) && !eq(by[src], rec.value)) {
          out.others.push({ source: src, badge: BADGE[src], value: by[src] });
        }
      });
      var w = warnOf(rec, f.name);
      if (w) out.warn = w;
    } else if (legacyOk && !empty(core[f.name])) {
      out.value = core[f.name]; out.source = 'legacy'; out.badge = BADGE.legacy;
    } else {
      out.value = null; out.source = null; out.badge = null;
    }
    // the building's value (row.building = { facts }, the unit's place's building): the unit's own value overrides it
    if (BUILDING_FACTS.indexOf(f.name) !== -1 && row && row.building && row.building.facts) {
      var br = row.building.facts[f.name];
      var bv = br && typeof br === 'object' && !Array.isArray(br) && 'value' in br ? br.value : br;
      if (hasVal(bv)) {
        if (out.value === null) { out.value = bv; out.source = 'Building'; out.badge = BADGE.Building; out.fromBuilding = true; }
        else {
          out.override = true;
          if (!eq(bv, out.value)) out.others.push({ source: 'Building', badge: BADGE.Building, value: bv });
        }
      }
    }
    var price = f.name === 'rent' && out.value === null ? rentFrom(core, row) : null;   // a rent typed here comes first
    if (price) {
      out.value = price.value; out.source = price.source; out.badge = price.badge;
      out.priceOthers = price.others;   // what the other sources have for the price this rent is read from
    }
    var ro = readonlyOf(f.name, facts);
    if (ro !== null) { out.readonly = ro; out.firstHand = !ro; }
    return out;
  }

  /* each field with what it shows: [{ name, label, kind, tier, value, source, badge, others, warn }].
     A value in core with no record is from before v2: source 'legacy', badge 'Earlier tool'.
     others = the other sources' different values, best-ranked first.
     A building fact the unit holds nothing for shows the building's (source 'Building', fromBuilding);
     one the unit holds has override: true and the building's value in others.
     The seven READONLY facts carry readonly (an Elliman or Asana value exists) and firstHand (the opposite). */
  function shown(core, row) {
    core = core || {};
    return fieldsFor(Object.assign({}, row, { core: core })).map(function (f) { return entryOf(f, core, row); });
  }

  /* shown()'s entry for one fact, or null when the job has no such fact: the same answer without working out the other forty */
  function shownOne(core, row, name) {
    core = core || {};
    var f = fieldsIn(FIELDS.filter(function (x) { return x.name === name; }), Object.assign({}, row, { core: core }))[0];
    return f ? entryOf(f, core, row) : null;
  }

  /* the value shown() gives for one fact (null when none), whatever the job's market, type or kind */
  function shownValue(core, row, name) {
    var f = FIELDS.filter(function (x) { return x.name === name; })[0];
    if (!f) return null;
    var v = entryOf(f, core || {}, row).value;
    return v === undefined ? null : v;
  }

  /* one fact record without a source's value: the best remaining source shows, or null */
  function forgetIn(rec, source) {
    var by = Object.assign({}, rec.bySource || {});
    delete by[source];
    var best = RANK.filter(function (s) { return !empty(by[s]); })[0];
    return best ? { value: by[best], source: best, bySource: by } : null;
  }

  /* drop one source's value; the best remaining source shows, or the fact goes.
     A fact without that source is returned as it is. */
  function forget(facts, field, source) {
    var cur = facts && facts[field];
    if (!cur || !cur.bySource || !(source in cur.bySource)) return facts;
    var out = Object.assign({}, facts), next = forgetIn(cur, source);
    // Elliman's blank 0 (sq ft, baths; half baths beside a blank baths) is not a value: the next source down shows
    if (next && next.source === 'DE' && blankDE(field, next.value, facts)) {
      var alt = forgetIn(next, 'DE');
      if (alt) next = { value: alt.value, source: alt.source, bySource: next.bySource };
    }
    if (!next) delete out[field]; else out[field] = next;
    return out;
  }

  /* Clear: drop Matt's value, show the best remaining source, or remove the fact.
     A fact Matt never typed is returned as it is. */
  function clear(facts, field) { return forget(facts, field, 'Matt'); }

  /* what a typed value means: { ok, value } or { ok: false, error } (never NaN).
     Empty text is { ok: true, value: null }, which the page treats as Clear. */
  function parseValue(kind, text) {
    var t = text === null || text === undefined ? '' : String(text);
    if (!t.trim()) return { ok: true, value: null };
    var s;
    if (kind === 'money') {
      s = t.replace(/[\s,$]/g, '');
      var m = /^(\d+(?:\.\d+)?)([kKmM])?$/.exec(s);
      if (!m) return { ok: false, error: 'Type a number, like 2250000 or $2.25M.' };
      var mult = m[2] ? (m[2].toLowerCase() === 'm' ? 1000000 : 1000) : 1;
      return { ok: true, value: Math.round(Number(m[1]) * mult) };
    }
    if (kind === 'number') {
      s = t.replace(/[\s,]/g, '');
      if (!/^\d+(\.\d+)?$/.test(s)) return { ok: false, error: 'Type a number, like 2 or 1200.' };
      return { ok: true, value: Number(s) };
    }
    if (kind === 'baths') {
      s = t.replace(/[\s,]/g, '');
      var b = /^(\d+)(?:\.(\d+))?$/.exec(s);
      if (!b || (b[2] !== undefined && !/^0*5?0*$/.test(b[2]))) {
        return { ok: false, error: 'Type whole baths, or end in .5 for a half bath, like 3 or 3.5.' };
      }
      var half = b[2] !== undefined && /5/.test(b[2]);
      return half ? { ok: true, value: Number(b[1]), halfBaths: 1 } : { ok: true, value: Number(b[1]) };
    }
    if (kind === 'list') {
      var items = t.split(/\r?\n/).map(function (x) { return x.trim(); }).filter(Boolean);
      return { ok: true, value: items.length ? items : null };
    }
    return { ok: true, value: t.trim() };
  }

  /* what Elliman or Asana has otherwise than the value shown() gives: [{ source, badge, value }], [] when they agree. The same value written
     another way ("2,250,000", "Co-op, Residential, Resale") is not a difference; a rent read from the price is compared as the price */
  function plainText(v) { return typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').toLowerCase() : v; }
  function noType(v) { return String(v).split(',').every(function (x) { return /^\s*(residential|resale)\s*$/i.test(x); }); }   // Asana's other ticks, with no type among them
  function differing(f) {
    if (!f || !hasVal(f.value)) return [];
    return (f.others || []).concat(f.priceOthers || []).filter(function (o) {
      if (o.source !== 'DE' && o.source !== 'Asana') return false;
      if (deBlank(f.name, o.value) && o.source === 'DE') return false;
      if (f.name === 'propertyType' && o.source === 'Asana' && noType(o.value)) return false;
      if (factSame(plainText(f.value), plainText(o.value)) || (o.source === 'Asana' && condopSame(f.name, f.value, o.value))) return false;
      var a = f.name === 'propertyType' && typeOf(f.value), b = a && typeOf(o.value);
      return !(a && a === b) && !(a && o.source === 'Asana' && condopSame(f.name, a, b));
    });
  }

  /* is this Elliman page address the one of listing `id`? (the address always holds the listing's own number) */
  function isListingUrl(url, id) { return !!id && new RegExp('(^|\\D)' + String(id).replace(/\W/g, '') + '(\\D|$)').test(String(url || '')); }

  return { condopSheet: condopSheet, RANK: RANK, isListingUrl: isListingUrl, rankOf: rankOf, applyFact: applyFact, takeBack: takeBack, warnOf: warnOf, adoptEdit: adoptEdit, deBlank: deBlank,
           READONLY: READONLY, BUILDING_FACTS: BUILDING_FACTS, homeOf: homeOf, shownOne: shownOne, shownValue: shownValue, differing: differing, factSame: factSame,
           BADGE: BADGE, FIELDS: FIELDS, GROUPS: GROUPS, typeOf: typeOf, typeWord: typeWord, homeKind: homeKind, costsFor: costsFor, fieldsFor: fieldsFor, shown: shown, clear: clear, forget: forget, parseValue: parseValue };
});
