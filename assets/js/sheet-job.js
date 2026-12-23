/* ============================================================
   SHEET JOB — a job laid onto the Showsheet, and the sheet's edits laid
   back onto the job (workspace v2, Slice 4, spec §2 and §4).

     GVC_SHEETJOB.fill(state, row, { previous, leftOut })  → { state, redone, kept }
     GVC_SHEETJOB.leftOut(state, row)  → the fields left blank on the sheet while the job holds a figure (saved with the sheet)
       A new sheet state with the job's facts, agents, listing link and
       market on it. The building and residence sections are redone from
       the job's feature lists through the Showsheet's own reader rules
       (listing.js) when nothing was built yet or the list changed since
       `previous` (the last build's built_from); otherwise the sheet's own
       wording stays. redone names the sections redone.
     GVC_SHEETJOB.factEdits(state, row) → { edits: [{ field, from, to }], errors: [{ field, error }] }
       What the sheet now says differently from the job, in job values
       (money as numbers, baths whole + halfBaths). Address and unit never.
       The job's Elliman and Asana facts (price, beds, baths, sq ft) are never edited from the sheet: a change
       gives an error naming where to change it (lockOf / lockedKeys); a fact only the library holds stays editable.
     GVC_SHEETJOB.applyEdits(row, edits, { noRebuild }) → { set: { core }, changes }
       The save_job arguments for those edits (Matt's values, logged
       "on the Showsheet", ticked "Only a typo" where asked).
     GVC_SHEETJOB.builtFrom(state, row, { photos, floorplan, via }) → snapshot
       What a build printed from the job (plan §10): every printed fact as
       the job held it, agents, listing link, market, photos and floorplan.
     GVC_SHEETJOB.FIELDS(row, ownership?) → the job facts the sheet prints.
     Also: marketKey, ownershipOf, valueOf, listingUrlOf, agentsOf,
     photosOf(row, editedPaths), pickFloorplan(files), planFiles(files),
     planPlace(path) (GVC_DRIVE_RULES.planPlace: 'design' | 'unbranded' | 'branded' | null).

   Floorplans (the floorplan process): a file in Floorplan/Design/ is never a plan; when any
   image sits in Floorplan/Unbranded/ (the standard plan, "<label> v<N>.svg" + ".png") only
   those count, highest version, .svg before .png. Otherwise as before: v1\ v2\ folders or
   "v2" in the name, branded first.

   Pure: no DOM, no network. Loads in the browser (window.GVC_SHEETJOB,
   after drive-rules.js, job-facts.js and listing.js) and in Node (require).
   Tested by scripts/test-sheet-job.js.
   ============================================================ */
(function (global, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./job-facts.js'), require('../../tools/showsheet/listing.js'), require('./drive-rules.js'));
  } else global.GVC_SHEETJOB = factory(global.GVC_FACTS, global.GVC_LISTING, global.GVC_DRIVE_RULES);
})(typeof window !== 'undefined' ? window : globalThis, function (F, L, R) {
  'use strict';
  var MK = typeof module === 'object' && module.exports && typeof require === 'function' ? require('./markets.js') : (typeof window !== 'undefined' ? window : globalThis).GVC_MARKETS;   // what differs by market (markets.js)

  var IMG = /\.(jpe?g|png|webp|svg)$/i;
  var planPlace = R.planPlace;

  function empty(v) { return v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length); }
  function clone(x) { return x == null ? x : JSON.parse(JSON.stringify(x)); }
  function same(a, b) {
    if (JSON.stringify(a) === JSON.stringify(b)) return true;
    var x = numOf(a), y = numOf(b);
    return x !== null && y !== null && x === y;
  }
  function numOf(v) {
    if (typeof v === 'number') return isFinite(v) ? v : null;
    if (typeof v !== 'string') return null;
    var s = v.replace(/[\s,$%]/g, '');
    return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : null;
  }
  function money(n) { return '$' + Math.round(n).toLocaleString('en-US'); }

  function marketKey(m) { return MK.key(m); }   // 'nyc' | 'nj' | 'fl'; a row with no market is MK.DEFAULT's
  function ownershipOf(row) {
    var k = F.homeKind(row, row && row.market);
    return k === 'condop' ? 'condo' : k;   // a Condop's sheet is a condo's, with its own label, terms and monthly costs (F.condopSheet, F.costsFor)
  }

  /* the shown value of a job fact (DE > Matt > Asana > …), else what core holds */
  function valueOf(row, name) {
    var core = (row && row.core) || {};
    var hit = F.shown(core, Object.assign({}, row, { core: core })).filter(function (x) { return x.name === name; })[0];
    var v = hit ? hit.value : core[name];
    return empty(v) ? null : v;
  }
  function listingUrlOf(row) {
    var ok = function (u) { return typeof u === 'string' && /^https:\/\//.test(u) ? u : null; };
    return ok(((row && row.core) || {}).listingUrl) || ok(((row && row.de) || {}).listingUrl);
  }
  function agentsOf(row) {
    var core = (row && row.core) || {};
    if (core.agentIds && core.agentIds.length) return { ids: core.agentIds.slice(), confirmed: true };
    return { ids: (core.suggestedAgentIds || []).slice(), confirmed: false };
  }
  /* the place on the chip: the neighbourhood, else the town */
  function placeField(row) {
    return valueOf(row, 'neighborhood') === null && valueOf(row, 'city') !== null ? 'city' : 'neighborhood';
  }

  /* the job facts this sheet prints (S15: only these can make it stale) */
  function FIELDS(row, ownership) {
    var own = ownership || ownershipOf(row) || 'co-op', mkt = MK.orDefault(row && row.market), coop = MK.coopMaintenance(mkt), house = !!row && MK.houses(row.market);
    var rental = !!(row && row.kind === 'rental');
    var out = [rental ? 'rent' : 'price', 'beds', 'baths', 'halfBaths', placeField(row), 'yearBuilt', 'headline', 'interiorFeatures', 'buildingFeatures'];
    if (!rental) {
      out.push('assessments');
      F.costsFor(mkt, F.typeOf(row), own).forEach(function (c) { out.push(c.name); });
      if (coop && (own === 'co-op' || F.condopSheet(row, own))) out.push('maxFinancing', 'flipTax');
    }
    if (house) out.push('sqft', 'lotSize', 'parking');
    return out;
  }

  /* ---------- job → sheet ---------- */

  var MONEY = ['maintenance', 'commonCharges', 'taxesMonthly'];
  function text(v) { return v === null || v === undefined ? '' : String(v); }
  /* New York's street written out on the sheet (street-name.js); looked up when used, as the workspace pages don't load it */
  function streetOut(address, market) {
    var G = typeof module === 'object' && module.exports && typeof require === 'function' ? require('./street-name.js') : (typeof window !== 'undefined' ? window : globalThis).GVC_STREET;
    return G ? G.out(address, MK.orDefault(market)) : address;
  }

  function fill(state, row, ctx) {
    row = row || {};
    var s = clone(state) || {}, core = row.core || {}, prev = (ctx && ctx.previous) || null, redone = [], kept = [];
    var v = function (n) { return valueOf(row, n); };
    s.market = marketKey(row.market);
    s.kind = row.kind === 'rental' ? 'rental' : 'sale';
    var own = ownershipOf(row);
    if (own) s.ownership = own;
    s.propertyType = F.typeWord(row);
    s.address = streetOut(text(core.address), row.market);
    s.unit = text(core.unit);
    s.neighborhood = text(v('neighborhood') || v('city') || '');
    var price = v(s.kind === 'rental' ? 'rent' : 'price');
    s.price = price === null ? '' : (numOf(price) !== null ? money(numOf(price)) : String(price));
    s.beds = text(v('beds'));
    var baths = v('baths'), half = v('halfBaths');
    s.baths = baths === null ? '' : String(baths) + (numOf(half) > 0 && Number.isInteger(numOf(baths)) ? '.5' : '');
    MONEY.forEach(function (n) { s[n] = ''; });
    if (s.kind !== 'rental') F.costsFor(s.market, s.propertyType, s.ownership).forEach(function (c) { var x = v(c.name); s[c.name] = x === null ? '' : (numOf(x) !== null ? money(numOf(x)) : String(x)); });
    var mf = v('maxFinancing');
    // an NYC co-op's or Condop's line only, as FIELDS says: a condo's max financing (since the cheat sheet, 11-04) stays off the sheet
    if (!((s.ownership === 'co-op' || F.condopSheet(row, s.ownership)) && MK.coopMaintenance(MK.orDefault(row.market)))) mf = null;
    s.maxFinancing = mf === null ? '' : (numOf(mf) !== null ? numOf(mf) + '%' : String(mf));
    s.flipTax = text(v('flipTax'));
    s.assessments = text(v('assessments'));
    s.sqft = text(v('sqft'));
    s.lotSize = text(v('lotSize'));
    s.parking = text(v('parking'));
    s.building = Object.assign({}, s.building || {});
    s.residence = Object.assign({}, s.residence || {});
    if (v('yearBuilt') !== null) s.building.builtYear = String(v('yearBuilt'));
    if (v('headline') !== null) s.positioning = String(v('headline'));
    var url = listingUrlOf(row);
    if (url) s.listingUrl = url;
    var ag = agentsOf(row);
    s.agentIds = ag.ids;   // none on the job is none on the sheet, whatever an older saved sheet held

    // lists: through the reader rules, when new or changed since the last build
    var pf = (prev && prev.facts) || null;
    var bl = v('buildingFeatures'), il = v('interiorFeatures');
    // a section worded by hand since then is kept (kept: said in the banner); one that still says what the old list made is redone
    var alone = !!(ctx && ctx.alone);   // what the job alone would print: every section from its list
    var L0 = function (x) { return Array.isArray(x) ? x : []; };
    var bWas = pf ? L.buildingFrom(L0(pf.buildingFeatures)).building : null, rWas = pf ? L.residenceFrom(L0(pf.interiorFeatures)).residence : null;
    if (Array.isArray(bl) && bl.length && (!pf || JSON.stringify(pf.buildingFeatures || null) !== JSON.stringify(bl))) {
      if (pf && !alone && byHand(s.building, bWas, ['stories', 'residences', 'service', 'policy', 'amenities'])) kept.push('building'); else {
      var b = L.buildingFrom(bl).building;
      ['builtYear', 'stories', 'residences', 'service', 'policy'].forEach(function (k) { if (k !== 'builtYear' || v('yearBuilt') === null) s.building[k] = b[k] || (k === 'builtYear' ? s.building[k] || '' : ''); });
      s.building.amenities = b.amenities || [];
      redone.push('building');
      }
    }
    if (Array.isArray(il) && il.length && (!pf || JSON.stringify(pf.interiorFeatures || null) !== JSON.stringify(il))) {
      if (pf && !alone && byHand(s.residence, rWas, ['exposures', 'outdoor', 'ceiling', 'climate', 'features'])) kept.push('residence'); else {
      var r = L.residenceFrom(il).residence;
      ['exposures', 'outdoor', 'ceiling', 'climate'].forEach(function (k) { s.residence[k] = r[k] || ''; });
      s.residence.features = r.features || [];
      redone.push('residence');
      }
    }
    // figures left off this sheet by hand: the job still holds them
    // (never one Elliman or Asana has taken over since: its box is shut, so it couldn't be typed back in)
    var shut = ctx && ctx.leftOut && ctx.leftOut.length ? lockedKeys(row).map(function (l) { return l.key; }) : [];
    ((ctx && ctx.leftOut) || []).forEach(function (k) { if (shut.indexOf(k) === -1 && EDITABLE(row).some(function (e) { return e[0] === k; })) setAt(s, k, ''); });
    return { state: s, redone: redone, kept: kept };
  }
  /* does a section say something other than what the list before it made? An empty section is nobody's wording */
  function byHand(now, was, keys) {
    now = now || {}; was = was || {};
    var t = function (v) { return Array.isArray(v) ? v.map(text).filter(Boolean).join('\n') : text(v).trim(); };
    return keys.some(function (k) { return t(now[k]); }) && keys.some(function (k) { return t(now[k]) !== t(was[k]); });
  }

  function fieldOf(key, row) { return EDITABLE(row).filter(function (e) { return e[0] === key; }).map(function (e) { return e[1] || placeField(row); })[0] || null; }
  /* the sheet's fields that are blank while the job holds a figure this sheet prints: left off by hand. row is the job as it was
     laid on the sheet: a figure the job gained since was never on it to be left off */
  function leftOut(state, row) {
    var shown = fill(clone(state || {}), row || {}, { alone: true, previous: { facts: { buildingFeatures: null, interiorFeatures: null } } }).state;
    var printed = FIELDS(row || {}, (state || {}).ownership), shut = lockedKeys(row || {}).map(function (l) { return l.key; });
    return EDITABLE(row).filter(function (e) {
      return shut.indexOf(e[0]) === -1 && printed.indexOf(e[1] || placeField(row)) !== -1 && !text(at(state || {}, e[0])).trim() && !!text(at(shown, e[0])).trim();
    }).map(function (e) { return e[0]; });
  }

  /* ---------- sheet → job ---------- */

  /* sheet key, job field, parse kind; 'soft' = sheet wording when it doesn't parse (no edit, no error) */
  function EDITABLE(row) {
    var rental = row && row.kind === 'rental';
    return [
      ['price', rental ? 'rent' : 'price', 'money'], ['beds', 'beds', 'number'], ['baths', 'baths', 'baths'],
      ['maintenance', 'maintenance', 'money'], ['commonCharges', 'commonCharges', 'money'], ['taxesMonthly', 'taxesMonthly', 'money'],
      ['assessments', 'assessments', 'text'], ['maxFinancing', 'maxFinancing', 'number'], ['flipTax', 'flipTax', 'text'],
      ['sqft', 'sqft', 'number'], ['lotSize', 'lotSize', 'text'], ['parking', 'parking', 'text'],
      ['building.builtYear', 'yearBuilt', 'soft'], ['neighborhood', null, 'text'], ['positioning', 'headline', 'text']
    ];
  }
  function setAt(o, path, v) {
    var ks = path.split('.'), last = ks.pop(), t = ks.reduce(function (x, k) { return x[k] = x[k] || {}; }, o);
    t[last] = v;
  }
  function at(o, path) { return path.split('.').reduce(function (x, k) { return x == null ? x : x[k]; }, o); }
  function parse(kind, t) {
    if (kind === 'money') return F.parseValue('money', t.replace(/\s*(\/\s*(mo|month)\.?|per\s+month|monthly|a\s+month)\s*$/i, ''));
    if (kind === 'number') return F.parseValue('number', t.replace(/%\s*$/, ''));
    if (kind === 'soft') { var y = F.parseValue('number', t); return y.ok ? y : { ok: false, soft: true }; }
    return F.parseValue(kind, t);
  }

  function factEdits(state, row) {
    state = state || {}; row = row || {};
    // what the job alone would put in each field: the editable fields cleared, then the job laid on
    var base = clone(state);
    EDITABLE(row).forEach(function (e) { setAt(base, e[0], ''); });
    var shown = fill(base, row, { alone: true, previous: { facts: { buildingFeatures: null, interiorFeatures: null } } }).state;
    var printed = FIELDS(row, state.ownership), edits = [], errors = [];
    EDITABLE(row).forEach(function (e) {
      var key = e[0], field = e[1] || placeField(row), kind = e[2];
      if (printed.indexOf(field) === -1 && field !== 'neighborhood' && field !== 'city') return;
      var now = text(at(state, key)).trim(), was = text(at(shown, key)).trim();
      if (!now || now === was) return;
      var p = parse(kind, now), lk = lockOf(row, field);
      if (!p.ok) { if (lk) errors.push({ field: field, error: lk.message }); else if (!p.soft) errors.push({ field: field, error: p.error }); return; }
      var cur = valueOf(row, field);
      if (field === 'baths') {
        var be = [];
        if (!same(cur, p.value)) be.push({ field: 'baths', from: cur, to: p.value });
        var h = valueOf(row, 'halfBaths'), hn = p.halfBaths || null;
        if (!same(h, hn) && !(h === null && hn === null) && !(numOf(h) === 0 && hn === null)) be.push({ field: 'halfBaths', from: h, to: hn });
        // a locked baths or half baths: the sheet cannot change it (decision 42)
        var bl = be.length && (lockOf(row, 'baths') || lockOf(row, 'halfBaths'));
        if (bl) { errors.push({ field: 'baths', error: bl.message }); return; }
        be.forEach(function (x) { edits.push(x); });
        return;
      }
      if (same(cur, p.value)) return;
      if (lk) { errors.push({ field: field, error: lk.message }); return; }
      edits.push({ field: field, from: cur, to: p.value });
    });
    return { edits: edits, errors: errors };
  }

  function applyEdits(row, edits, opts) {
    var core = clone((row && row.core) || {}), noRebuild = (opts && opts.noRebuild) || {}, changes = [];
    var facts = core.facts || {};
    (edits || []).forEach(function (e) {
      // a value taken away (a half bath removed) drops Matt's value; adoptEdit ignores an empty one
      // one of the seven read-only facts is a 'form' entry, never Matt or legacy (decision 42); core then holds
      // what the record shows (Elliman's or Asana's value over the form one), so it cannot drift
      var ro = F.READONLY.indexOf(e.field) !== -1;
      facts = e.to === null ? F.clear(facts, e.field) : F.adoptEdit(facts, e.field, e.to, ro ? 'form' : undefined);
      if (ro && e.to !== null && facts[e.field]) {
        var sv = F.shownValue({ facts: facts }, row, e.field);
        core[e.field] = sv === null ? e.to : sv;
      } else core[e.field] = e.to === null && facts[e.field] ? facts[e.field].value : e.to;
      changes.push({ field: e.field, old_value: e.from, new_value: e.to, note: 'on the Showsheet', no_rebuild: !!noRebuild[e.field] });
    });
    core.facts = facts;
    return { set: { core: core }, changes: changes };
  }

  /* ---------- what a build printed ---------- */

  function builtFrom(state, row, ctx) {
    ctx = ctx || {}; state = state || {}; row = row || {};
    var facts = {};
    FIELDS(row, state.ownership).forEach(function (n) { facts[n] = valueOf(row, n); });
    var ag = agentsOf(row);
    return Object.assign({
      v: 1, market: row.market || MK.DEFAULT, kind: row.kind === 'rental' ? 'rental' : 'sale', ownership: state.ownership || null,
      facts: facts, agents: ag.ids, agentsConfirmed: ag.confirmed, listingUrl: listingUrlOf(row),
      photos: ctx.photos || { front: null, back: null }, floorplan: ctx.floorplan || null,
      print: { paper: state.paper || 'a5', bleed: !!state.bleed }, via: ctx.via || 'helper'
    }, ctx.clock === 'google' ? { clock: 'google' } : {});
  }

  /* ---------- photos and floorplan (S7) ---------- */

  /* editedPaths: the usable photos in the order GVC_HEALTH gives them (Selects, then Finals or Edits,
     each in name order), kept as given */
  function photosOf(row, editedPaths) {
    var hero = (row && row.photo_hero) || null, order = ((row && row.photo_order) || []).slice();
    var tray = order.length ? order : (editedPaths ? editedPaths.slice(0, 12) : null);
    if (!tray) { if (!hero) return null; tray = []; }
    if (hero && tray.indexOf(hero) === -1) tray.unshift(hero);
    var front = hero || tray[0] || null;
    var back = tray.filter(function (p) { return p !== front; })[0] || null;
    return { front: front, back: back, tray: tray };
  }

  function nameOf(f) { return f.name || String(f.path || '').split('/').pop(); }
  function versionOf(f) {
    var segs = String(f.path || f.name).split('/');
    for (var i = segs.length - 2; i >= 0; i--) { var m = /^v(\d+)$/i.exec(segs[i]); if (m) return +m[1]; }
    var n = /\bv(\d+)\b/i.exec(nameOf(f));
    return n ? +n[1] : 0;
  }
  function renderOf(name) {
    if (/unbranded|\bmls\b/i.test(name)) return 'unbranded';
    if (/blank/i.test(name)) return 'blank';
    return 'branded';
  }
  /* the render a plan file is: its Unbranded/ or Branded/ folder, else its name */
  function renderOfFile(f) {
    var place = planPlace(f.path);
    return place === 'unbranded' || place === 'branded' ? place : renderOf(nameOf(f));
  }
  var RENDER_RANK = { branded: 0, unbranded: 1, blank: 2 };
  function svgFirst(name) { return /\.svg$/i.test(name) ? 0 : 1; }
  function ms(v) { var t = Date.parse(v); return isNaN(t) ? 0 : t; }
  /* the files a picker chooses among: images, not Source/, never Design/, alternates or not;
     only the standard folder's ones when there are any (the standard plan wins over hand-made
     versions): Unbranded/ for a piece that prints the plan, Unbranded/ and Branded/ with
     { branded: true } for a link to the branded plan */
  function candidates(files, alternates, opts) {
    var ok = (files || []).filter(function (f) {
      var name = nameOf(f);
      return IMG.test(name) && !/(^|\/)source\//i.test(f.path || '') && R.isAlternate(name) === alternates && planPlace(f.path) !== 'design';
    });
    var std = ok.filter(function (f) { var p = planPlace(f.path); return p === 'unbranded' || (opts && opts.branded && p === 'branded'); });
    return std.length ? std : ok;
  }
  function planFiles(files, opts) { return candidates(files, false, opts); }
  /* the same files, for the alternate layouts only */
  function alternateFiles(files, opts) { return candidates(files, true, opts); }
  function pickFloorplan(files) {
    var best = null;
    planFiles(files).forEach(function (f) {
      var x = { version: versionOf(f), render: renderOfFile(f), path: f.path, modified: f.modified || null };
      var ext = svgFirst(nameOf(f)), bext = best && svgFirst(String(best.path || ''));
      if (!best || x.version > best.version ||
          (x.version === best.version && (RENDER_RANK[x.render] < RENDER_RANK[best.render] ||
            (x.render === best.render && (ext < bext || (ext === bext && ms(x.modified) > ms(best.modified))))))) best = x;
    });
    return best;
  }

  /* decision 42: price, original price, beds, baths, half baths, sq ft and the description come from
     Elliman and Asana. lockOf(row, field) → { field, home, label, message } while the job holds an Elliman
     or Asana value for the fact (home: 'Elliman' or 'Asana', GVC_FACTS.homeOf), else null: a fact only the
     library holds stays the listing's own. A sheet shows the job's value and never edits it. */
  function lockOf(row, field) {
    if (F.READONLY.indexOf(field) === -1) return null;
    var core = (row && row.core) || {};
    // kind 'sale' so price and original price are looked at on a rental too (a card can print a rental's price)
    var hit = F.shown(core, Object.assign({}, row, { core: core, kind: 'sale' })).filter(function (x) { return x.name === field; })[0];
    if (!hit || !hit.readonly) return null;
    var home = F.homeOf(field, row);
    return { field: field, home: home, label: hit.label,
      message: hit.label + ' comes from ' + home + '. Change it there first; the sheet shows the job\'s value.' };
  }

  /* the sheet's inputs a job holds Elliman or Asana values for: [{ key, field, home, message }] (the key is the
     sheet's own: the input to disable, the line to show beside it) */
  function lockedKeys(row) {
    var out = [];
    EDITABLE(row).forEach(function (e) {
      var f = e[1] || placeField(row);
      var lk = f === 'baths' ? (lockOf(row, 'baths') || lockOf(row, 'halfBaths')) : lockOf(row, f);
      if (lk) out.push({ key: e[0], field: f, home: lk.home, message: lk.message });
    });
    return out;
  }

  return { marketKey: marketKey, ownershipOf: ownershipOf, valueOf: valueOf, lockOf: lockOf, lockedKeys: lockedKeys, listingUrlOf: listingUrlOf, agentsOf: agentsOf,
           FIELDS: FIELDS, fill: fill, leftOut: leftOut, fieldOf: fieldOf, factEdits: factEdits, applyEdits: applyEdits, builtFrom: builtFrom,
           photosOf: photosOf, pickFloorplan: pickFloorplan, planFiles: planFiles, alternateFiles: alternateFiles, planPlace: planPlace, versionOf: versionOf,
           renderOfFile: renderOfFile, same: same };
});
