/* ============================================================
   PIECE JOB — a job laid onto the Brochure, the Postcards and the Seller
   pitch, and their edits laid back onto the job (workspace v2, Slice 5,
   spec §3). The Showsheet's own rules stay in sheet-job.js; this file reuses
   its helpers.

     GVC_PIECEJOB.TOOLS                       ['brochure', 'postcard-listed', 'postcard-sold', 'seller', 'pitch-map', 'signage']
     GVC_PIECEJOB.FIELDS(tool, row)           the job facts the piece prints (only these can make it stale)
     GVC_PIECEJOB.value(tool, row, name)      a fact as the piece reads it (pitch-map: mapAddresses)
     GVC_PIECEJOB.fill(tool, state, row, ctx) → { state, redone }
       A new tool state with the job laid on. The feature bullets are redone
       from the job's lists when nothing was built yet or the lists changed
       since ctx.previous (the last build's built_from, or the lists a draft
       was laid from); otherwise the piece's own wording stays. ctx.savedFeatures:
       does the saved piece hold its bullets? false (saved before they were kept) redoes
       them; true and blank is a list cleared by hand, which stays cleared.
     GVC_PIECEJOB.factEdits(tool, state, row) → { edits: [{ field, from, to }], errors }
       Price, original price, beds, baths, half baths, sq ft and the description come from Elliman and Asana
       (decision 42): while the job holds a value for one, typing a change gives an error that says where to
       change it (keyed on the job field), never an edit. A fact only the library holds stays editable.
     GVC_PIECEJOB.lockedKeys(tool, row) → [{ key, field, home, message }]  the piece's inputs to lock
     GVC_PIECEJOB.applyEdits(tool, row, edits, { noRebuild }) → { set: { core }, changes }
     GVC_PIECEJOB.builtFrom(tool, state, row, ctx) → the v2 snapshot (plan §10)
     GVC_PIECEJOB.cutWords(doc, canFix)  what the made PDF had no room for, in a sentence, or ''
     GVC_PIECEJOB.photosFor(tool, row, editedPaths) → [paths] | null (unknown)
     GVC_PIECEJOB.pickFloorplans(files)  every image of the newest version, one per level (the files
                                         GVC_SHEETJOB.planFiles keeps: never Design/, only Unbranded/
                                         when it has any; .svg before .png)
     GVC_PIECEJOB.planSets(files)        { current: every level or unit of the newest version,
                                           alternates: each alternate layout's newest file }
     GVC_PIECEJOB.pitchPhotos(files)     a pitch folder's photos (its Photos/ folder), maps left out
     GVC_PIECEJOB.stagedHint(path)       'name' | 'folder' | '': what suggests a photo is virtually staged. Only
                                         ever a reason to ask: the words print where a person said yes, or by the next one
     GVC_PIECEJOB.stagedByName(path)     'yes' where the file name says "virtually staged" in full, else ''
     GVC_PIECEJOB.askStaged(o)           the question beside each photo in the panel (the one thing here that
                                         touches the page)
     GVC_PIECEJOB.unanswered(photos, pathOf)  the first photo whose question nobody has answered, or null
     GVC_PIECEJOB.mapAddresses(row)      the subject, then each comp's address
     GVC_PIECEJOB.label(tool), note(tool), maxAgents(tool), joinUnit(a, u)

   A row is a listing (properties) or a pitch (pitches: plain core values,
   no core.facts record, until Matt types one). Pure: no DOM, no network.
   Loads in the browser (window.GVC_PIECEJOB, after job-facts.js and
   sheet-job.js) and in Node. Tested by scripts/test-piece-job.js.
   ============================================================ */
(function (global, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./job-facts.js'), require('./sheet-job.js'));
  else global.GVC_PIECEJOB = factory(global.GVC_FACTS, global.GVC_SHEETJOB);
})(typeof window !== 'undefined' ? window : globalThis, function (F, S) {
  'use strict';
  var MK = typeof module === 'object' && module.exports && typeof require === 'function' ? require('./markets.js') : (typeof window !== 'undefined' ? window : globalThis).GVC_MARKETS;   // what differs by market (markets.js)

  var TOOLS = ['brochure', 'postcard-listed', 'postcard-sold', 'seller', 'pitch-map', 'signage'];
  var LABEL = { brochure: 'Brochure', 'postcard-listed': 'Just Listed postcard', 'postcard-sold': 'Just Sold postcard', seller: 'Seller Package', 'pitch-map': 'Map',
    signage: 'Signage' };
  var NOTE = { brochure: 'on the Brochure', 'postcard-listed': 'on the Postcard', 'postcard-sold': 'on the Postcard', seller: 'on the Seller Package', 'pitch-map': 'on the Map',
    signage: 'on the Sign' };
  var MAX_AGENTS = { brochure: 2, 'postcard-listed': 2, 'postcard-sold': 2, seller: 2, 'pitch-map': 0, signage: 2 };
  var LINKED = ['brochure', 'signage'];   // pieces that print the listing link (a QR)
  var PITCH_FACTS = ['comps', 'priceLow', 'priceMid', 'priceHigh', 'recBand'];
  var IMG = /\.(jpe?g|png|webp)$/i;

  function empty(v) { return v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length); }
  function clone(x) { return x == null ? x : JSON.parse(JSON.stringify(x)); }
  function text(v) { return v === null || v === undefined ? '' : String(v); }
  function numOf(v) {
    if (typeof v === 'number') return isFinite(v) ? v : null;
    if (typeof v !== 'string') return null;
    var s = v.replace(/[\s,$%]/g, '');
    return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : null;
  }
  function figure(v) { return v === null ? '' : (numOf(v) !== null ? String(numOf(v)) : String(v)); }

  /* the same line GVC_PROPS.joinUnit prints (property-library.js) */
  function unitDisplay(u) { u = String(u || '').trim(); return !u ? '' : /^[\w-]{1,7}$/.test(u) ? 'Residence ' + u : u; }
  function joinUnit(a, u) {
    var addr = String(a || '').trim(), unit = String(u || '').trim();
    // the address may already end with the unit ("1050 Fifth Avenue, Apt. 2E"): don't add it twice.
    // Only at the end: the E in "200 E Boca Raton Rd" is not Le Reve's unit E
    if (unit && new RegExp('(^|[^A-Za-z0-9])' + unit.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$', 'i').test(addr)) return addr;
    return [addr, unitDisplay(u)].filter(Boolean).join(', ');
  }

  function core(row) { return (row && row.core) || {}; }
  /* the listing link a piece prints as a QR: the job's DE listing on elliman.com only. Any other
     address (typed into the job by anyone) prints the team's site instead, so a printed sign or
     flyer can never send buyers somewhere else. */
  var DE_HOST = /^https:\/\/([a-z0-9-]+\.)*elliman\.com(:443)?([\/?#]|$)/i;
  function linkOf(row) {
    var u = S.listingUrlOf(row);
    if (u && DE_HOST.test(u)) return u;
    var d = row && row.de && row.de.listingUrl;
    return typeof d === 'string' && DE_HOST.test(d) ? d : null;
  }
  function rental(row) { return !!(row && row.kind === 'rental'); }
  function v(row, name) { return S.valueOf(row, name); }
  function place(row) { return v(row, 'neighborhood') === null && v(row, 'city') !== null ? 'city' : 'neighborhood'; }
  /* the job's feature lists, interior first; an older record's single list when it has neither */
  function listFields(row) {
    var i = v(row, 'interiorFeatures'), b = v(row, 'buildingFeatures');
    return (Array.isArray(i) && i.length) || (Array.isArray(b) && b.length) ? ['interiorFeatures', 'buildingFeatures'] : ['features'];
  }
  function featureList(row, which) {
    var out = [];
    (which || listFields(row)).forEach(function (n) { var x = v(row, n); if (Array.isArray(x)) out = out.concat(x); });
    return out.map(function (s) { return String(s).trim(); }).filter(Boolean);
  }
  function soldPrice(row) { return v(row, 'closePrice') !== null ? 'closePrice' : 'price'; }

  function mapAddresses(row) {
    var c = core(row), out = [];
    var subject = joinUnit(c.address, c.unit);
    if (subject) out.push(subject);
    (Array.isArray(c.comps) ? c.comps : []).forEach(function (x) {
      var a = x && String(x.address || '').trim();
      if (a) out.push(a);
    });
    return out;
  }

  /* the Seller Package's boxes for the monthly costs, and the ones this home has (GVC_FACTS.costsFor, the one rule) */
  var COST_KEY = { maintenance: 'maint', commonCharges: 'cc', taxesMonthly: 'taxes' };
  function costs(row) { return F.costsFor(row && row.market, F.typeOf(row)); }

  function FIELDS(tool, row) {
    if (tool === 'brochure') {
      return [rental(row) ? 'rent' : 'price', 'beds', 'baths', 'halfBaths', 'sqft', 'parking', 'city', 'state', 'zip', 'description'].concat(listFields(row));
    }
    if (tool === 'postcard-listed') return ['price', place(row)];
    if (tool === 'postcard-sold') return [soldPrice(row), place(row)];
    if (tool === 'seller') {
      var l = listFields(row).indexOf('features') !== -1 ? ['features'] : ['interiorFeatures'];
      return ['beds', 'baths', 'halfBaths', 'sqft', 'propertyType', 'yearBuilt', 'description']
        .concat(costs(row).map(function (c) { return c.name; }), l, ['city', 'state', 'zip'], PITCH_FACTS);
    }
    if (tool === 'pitch-map') return ['mapAddresses'];
    return [];
  }
  function value(tool, row, name) {
    if (name === 'mapAddresses') return mapAddresses(row);
    if (PITCH_FACTS.indexOf(name) !== -1) { var x = core(row)[name]; return empty(x) ? null : x; }
    return v(row, name);
  }
  function agents(tool, row) {
    var a = S.agentsOf(row);
    return { ids: a.ids.slice(0, MAX_AGENTS[tool] || 0), confirmed: a.confirmed };
  }
  function bathsText(row) {
    var b = v(row, 'baths'), h = v(row, 'halfBaths');
    return b === null ? '' : String(b) + (numOf(h) > 0 && Number.isInteger(numOf(b)) ? '.5' : '');
  }

  /* ---------- job → piece ---------- */

  function listsChanged(row, ctx, which) {
    var pf = ctx && ctx.previous && ctx.previous.facts;
    if (!pf) return true;
    return which.some(function (n) { return JSON.stringify(pf[n] === undefined ? null : pf[n]) !== JSON.stringify(v(row, n)); });
  }

  /* the bullets are laid from the job's lists: never built, a list changed, or a piece saved without its bullets */
  function redoFeatures(s, row, ctx, which) {
    if (!featureList(row, which).length) return false;
    if (ctx && ctx.savedFeatures === false) return true;
    var pf = (ctx && ctx.previous && ctx.previous.facts) || {};
    if (ctx && ctx.savedFeatures && !text(s.features).trim() && which.some(function (n) { return !empty(pf[n]); })) return false;   // there was a list, and it was cleared by hand
    return listsChanged(row, ctx, which);
  }

  function fill(tool, state, row, ctx) {
    row = row || {};
    var s = clone(state) || {}, c = core(row), redone = [];
    var lists = listFields(row);
    var a = agents(tool, row);
    if (tool === 'brochure') {
      s.address = joinUnit(c.address, c.unit);
      s.city = text(v(row, 'city')); s.state = text(v(row, 'state')); s.zip = text(v(row, 'zip'));
      s.price = figure(v(row, rental(row) ? 'rent' : 'price'));
      s.beds = text(v(row, 'beds')); s.baths = bathsText(row);
      s.sqft = text(v(row, 'sqft')); s.parking = text(v(row, 'parking'));
      if (v(row, 'description') !== null) s.blurb = String(v(row, 'description'));
      s.listingUrl = linkOf(row) || '';   // the job's DE listing, else none (never an old outside link)
      if (a.ids.length) s.agents = a.ids;
      if (redoFeatures(s, row, ctx, lists)) { s.features = featureList(row, lists).join('\n'); redone.push('features'); }
    } else if (tool === 'postcard-listed' || tool === 'postcard-sold') {
      s.kind = tool === 'postcard-sold' ? 'sold' : 'sale';
      s.address = text(c.address); s.unit = text(c.unit);
      s.town = text(v(row, 'neighborhood') || v(row, 'city') || '');
      s.price = figure(v(row, tool === 'postcard-sold' ? soldPrice(row) : 'price'));
      if (a.ids.length) s.agents = a.ids;
    } else if (tool === 'seller') {
      s.address = joinUnit(c.address, c.unit);
      s.city = text(v(row, 'city')); s.state = text(v(row, 'state')); s.zip = text(v(row, 'zip'));
      s.beds = text(v(row, 'beds')); s.baths = bathsText(row); s.sqft = text(v(row, 'sqft'));
      s.ptype = F.typeWord(v(row, 'propertyType')); s.year = text(v(row, 'yearBuilt'));
      Object.keys(COST_KEY).forEach(function (n) { s[COST_KEY[n]] = ''; });
      costs(row).forEach(function (c) { s[COST_KEY[c.name]] = figure(v(row, c.name)); });   // per month, as the job holds them
      if (v(row, 'description') !== null) s.blurb = String(v(row, 'description'));
      var fl = lists.indexOf('features') !== -1 ? ['features'] : ['interiorFeatures'];
      if (redoFeatures(s, row, ctx, fl)) { s.features = featureList(row, fl).join('\n'); redone.push('features'); }
      s.comps = Array.isArray(c.comps) ? clone(c.comps) : [];
      ['priceLow', 'priceMid', 'priceHigh'].forEach(function (k) { s[k] = text(c[k]); });
      s.recBand = c.recBand ? String(c.recBand) : (s.recBand || 'mid');
      // Florida is its own market on the deck, printing New Jersey's wording (D100, GVC_MARKETS.deck)
      s.market = MK.get(row.market) ? MK.key(row.market) : s.market || MK.key(MK.DEFAULT);
      if (a.ids.length) s.agents = a.ids;
    } else if (tool === 'signage') {
      s.kind = 'for-sale';
      // the job's DE listing, else blank (the sign prints the team's site): never an old link
      s.qrUrl = linkOf(row) || '';
      s.market = S.marketKey(row.market);
      if (a.ids.length) s.agents = a.ids;
    }
    return { state: s, redone: redone };
  }

  /* ---------- piece → job ---------- */

  /* piece key, job field, parse kind ('soft' = wording when it doesn't parse: no edit, no error) */
  function EDITABLE(tool, row) {
    var r = rental(row);
    if (tool === 'brochure') {
      return [['price', r ? 'rent' : 'price', 'money'], ['beds', 'beds', 'number'], ['baths', 'baths', 'baths'],
        ['sqft', 'sqft', 'number'], ['parking', 'parking', 'text'], ['city', 'city', 'text'], ['state', 'state', 'text'],
        ['zip', 'zip', 'text'], ['blurb', 'description', 'text']];
    }
    if (tool === 'postcard-listed') return [['price', 'price', 'money']];
    if (tool === 'seller') {
      return [['beds', 'beds', 'number'], ['baths', 'baths', 'baths'], ['sqft', 'sqft', 'number'], ['ptype', 'propertyType', 'text'],
        ['year', 'yearBuilt', 'soft'], ['maint', 'maintenance', 'money'], ['taxes', 'taxesMonthly', 'money'], ['cc', 'commonCharges', 'money'], ['blurb', 'description', 'text'],
        ['city', 'city', 'text'], ['state', 'state', 'text'], ['zip', 'zip', 'text'],
        ['priceLow', 'priceLow', 'pitch'], ['priceMid', 'priceMid', 'pitch'], ['priceHigh', 'priceHigh', 'pitch'],
        ['recBand', 'recBand', 'pitch'], ['comps', 'comps', 'pitch']];
    }
    return [];
  }
  function parse(kind, t) {
    if (kind === 'money') return F.parseValue('money', t.replace(/\s*(\/\s*(mo|month)\.?|per\s+month|monthly|a\s+month)\s*$/i, ''));
    if (kind === 'soft') { var y = F.parseValue('number', t); return y.ok ? y : { ok: false, soft: true }; }
    return F.parseValue(kind, t);
  }
  function cleanComps(list) {
    return (Array.isArray(list) ? list : []).filter(function (x) { return x && typeof x === 'object'; })
      .map(function (x) { var o = {}; ['address', 'price', 'sqft', 'bb', 'date'].forEach(function (k) { o[k] = text(x[k]).trim(); }); return o; })
      .filter(function (x) { return x.address || x.price || x.sqft || x.bb || x.date; });
  }

  /* the deck's comp rows as saved: blank rows dropped, every other key kept */
  function keepComps(list) {
    return (Array.isArray(list) ? list : []).filter(function (x) { return x && typeof x === 'object' && cleanComps([x]).length; })
      .map(function (x) { return clone(x); });
  }

  function factEdits(tool, state, row) {
    state = state || {}; row = row || {};
    var base = clone(state);
    EDITABLE(tool, row).forEach(function (e) { base[e[0]] = e[2] === 'pitch' && e[0] === 'comps' ? [] : ''; });
    var shown = fill(tool, base, row, { previous: { facts: {} } }).state;
    var edits = [], errors = [];
    // a monthly cost the deck's type doesn't have is hidden on the deck, so what was typed there before is never saved
    var has = F.costsFor(row.market, state.ptype || F.typeOf(row)).map(function (c) { return c.name; });
    EDITABLE(tool, row).forEach(function (e) {
      var key = e[0], field = e[1], kind = e[2];
      if (COST_KEY[field] && has.indexOf(field) === -1) return;
      if (kind === 'pitch') {
        var from = core(row)[key] === undefined ? null : core(row)[key];
        if (key === 'comps') {
          // compared on what the deck prints; saved as the rows the deck holds (other keys kept)
          if (JSON.stringify(cleanComps(state.comps)) === JSON.stringify(cleanComps(core(row).comps))) return;
          edits.push({ field: field, from: from, to: keepComps(state.comps) });
          return;
        }
        if (key === 'recBand') {
          // 'mid' is the deck's own default: no band on the job and 'mid' on the deck is no change
          var nb = text(state.recBand).trim() || 'mid', ob = text(from).trim() || 'mid';
          if (nb !== ob) edits.push({ field: field, from: from, to: nb });
          return;
        }
        var nowT = text(state[key]).trim(), wasT = text(from).trim();
        if (nowT === wasT || (numOf(nowT) !== null && numOf(nowT) === numOf(wasT))) return;
        if (nowT && numOf(nowT) === null) { errors.push({ field: field, error: 'The price band needs figures, like 2,100,000.' }); return; }
        edits.push({ field: field, from: from, to: nowT === '' ? null : numOf(nowT) });
        return;
      }
      var t = text(state[key]).trim(), w = text(shown[key]).trim();
      if (!t || t === w) return;
      // the refusal is keyed on the job field (the brochure's price key is the job's rent on a rental)
      var p = parse(kind, t), lk = S.lockOf(row, field);
      if (!p.ok) { if (lk) errors.push({ field: field, error: lk.message }); else if (!p.soft) errors.push({ field: field, error: p.error }); return; }
      var cur = v(row, field);
      if (field === 'baths') {
        var be = [];
        if (!S.same(cur, p.value)) be.push({ field: 'baths', from: cur, to: p.value });
        var h = v(row, 'halfBaths'), hn = p.halfBaths || null;
        if (!S.same(h, hn) && !(h === null && hn === null) && !(numOf(h) === 0 && hn === null)) be.push({ field: 'halfBaths', from: h, to: hn });
        // baths and half baths come from Elliman and Asana (decision 42): the piece cannot change them
        var bl = be.length && (S.lockOf(row, 'baths') || S.lockOf(row, 'halfBaths'));
        if (bl) { errors.push({ field: 'baths', error: bl.message }); return; }
        be.forEach(function (x) { edits.push(x); });
        return;
      }
      if (S.same(cur, p.value)) return;
      if (lk) { errors.push({ field: field, error: lk.message }); return; }
      edits.push({ field: field, from: cur, to: p.value });
    });
    return { edits: edits, errors: errors };
  }

  /* the piece's inputs the job holds Elliman or Asana values for (decision 42): [{ key, field, home, message }],
     decided on the job field, so a rental brochure's price key (the job's rent) is never in it */
  function lockedKeys(tool, row) {
    var out = [];
    EDITABLE(tool, row).forEach(function (e) {
      if (e[2] === 'pitch') return;
      var lk = e[1] === 'baths' ? (S.lockOf(row, 'baths') || S.lockOf(row, 'halfBaths')) : S.lockOf(row, e[1]);
      if (lk) out.push({ key: e[0], field: e[1], home: lk.home, message: lk.message });
    });
    return out;
  }

  function applyEdits(tool, row, edits, opts) {
    var c = clone(core(row)), noRebuild = (opts && opts.noRebuild) || {}, changes = [];
    var facts = c.facts || {}, used = false;
    (edits || []).forEach(function (e) {
      if (PITCH_FACTS.indexOf(e.field) !== -1) {
        // the pitch's own work: Matt is its only source, no record of sources
        if (e.to === null) delete c[e.field]; else c[e.field] = e.to;
      } else {
        used = true;
        var ro = F.READONLY.indexOf(e.field) !== -1;
        // one of the seven read-only facts is a 'form' entry, never Matt or legacy (decision 42); core then
        // holds what the record shows (Elliman's or Asana's value over the form one), so it cannot drift
        facts = e.to === null ? F.clear(facts, e.field) : F.adoptEdit(facts, e.field, e.to, ro ? 'form' : undefined);
        if (ro && e.to !== null && facts[e.field]) {
          var sv = F.shownValue({ facts: facts }, row, e.field);
          c[e.field] = sv === null ? e.to : sv;
        } else c[e.field] = e.to === null && facts[e.field] ? facts[e.field].value : e.to;
      }
      changes.push({ field: e.field, old_value: e.from, new_value: e.to, note: NOTE[tool] || 'on the piece', no_rebuild: !!noRebuild[e.field] });
    });
    if (used || c.facts) c.facts = facts;
    return { set: { core: c }, changes: changes };
  }

  /* ---------- what a build printed ---------- */

  function builtFrom(tool, state, row, ctx) {
    ctx = ctx || {}; state = state || {}; row = row || {};
    var facts = {};
    FIELDS(tool, row).forEach(function (n) { facts[n] = value(tool, row, n); });
    var a = agents(tool, row);
    return Object.assign({
      v: 2, tool: tool, market: row.market || MK.DEFAULT, kind: rental(row) ? 'rental' : 'sale',
      facts: facts, agents: a.ids, agentsConfirmed: a.confirmed, listingUrl: LINKED.indexOf(tool) !== -1 ? linkOf(row) : null,
      photos: ctx.photos || [], plans: ctx.plans || [], map: ctx.map || null,
      print: { paper: state.paper || null, bleed: state.bleed || null }, via: ctx.via || 'helper'
    }, ctx.clock === 'google' ? { clock: 'google' } : {});   // its file dates are Google's, not G:'s
  }

  /* what a made PDF had no room for (built_from.cut, [{ what, fix }], as the piece's own page found it), in words. canFix: this
     person may make it again, so the way to put it right is said too; anyone else reads what is wrong with it. '' when it all fits */
  function cutWords(doc, canFix) {
    var cut = (((doc || {}).built_from || {}).cut || []).filter(function (c) { return c && c.what; });
    if (!cut.length) return '';
    var say = function (k) { return cut.map(function (c) { return c[k]; }).filter(Boolean).join(' '); };
    return 'Check this PDF before you send it. ' + say('what') + (canFix ? ' ' + (say('fix') ? say('fix') + ' ' : '') + 'Then make it again.' : '');
  }

  /* ---------- files ---------- */

  function byName(a, b) { a = a.split('/').pop().toLowerCase(); b = b.split('/').pop().toLowerCase(); return a < b ? -1 : a > b ? 1 : 0; }
  /* the photos a piece prints, in order; null when not known (no picks, Drive not read) */
  function photosFor(tool, row, editedPaths) {
    var ph = S.photosOf(row, editedPaths);
    if (!ph) return null;
    var list = ph.tray.slice();
    if (ph.front && list.indexOf(ph.front) !== 0) { list = list.filter(function (p) { return p !== ph.front; }); list.unshift(ph.front); }
    if (tool === 'postcard-listed' || tool === 'postcard-sold') return list.slice(0, 2);
    if (tool === 'brochure') return list.slice(0, 24);
    if (tool === 'seller') return list.slice(0, 12);
    return [];
  }

  var RANK = { branded: 0, unbranded: 1, blank: 2 };
  function svgFirst(path) { return /\.svg$/i.test(path || '') ? 0 : 1; }
  /* a level's name: the file name without the render, version and extension words */
  function levelOf(name) {
    return name.replace(/\.[a-z0-9]+$/i, '').replace(/\b(unbranded|branded|mls|blank|v\d+)\b/gi, ' ').replace(/[\s_-]+/g, ' ').trim().toLowerCase();
  }
  function ms(x) { var t = Date.parse(x); return isNaN(t) ? 0 : t; }
  /* the best file of each level (or unit, or alternate), at the newest version among them */
  function bestPerLevel(list) {
    var ok = list.map(function (f) {
      var name = f.name || String(f.path || '').split('/').pop();
      return { version: S.versionOf(f), render: S.renderOfFile(f), path: f.path, modified: f.modified || null, level: levelOf(name) };
    });
    if (!ok.length) return [];
    var top = Math.max.apply(null, ok.map(function (x) { return x.version; }));
    var best = {};
    ok.filter(function (x) { return x.version === top; }).forEach(function (x) {
      var b = best[x.level];
      if (!b || RANK[x.render] < RANK[b.render] || (x.render === b.render && (svgFirst(x.path) < svgFirst(b.path) ||
          (svgFirst(x.path) === svgFirst(b.path) && ms(x.modified) > ms(b.modified))))) best[x.level] = x;
    });
    return Object.keys(best).sort().map(function (k) { var x = best[k]; return { version: x.version, render: x.render, path: x.path, modified: x.modified }; });
  }
  function pickFloorplans(files) { return bestPerLevel(S.planFiles(files)).slice(0, 4); }
  /* every plan a person may want to open: the current layout's levels or units (no limit), then
     each alternate layout's newest file; the branded render of each where there is one */
  function planSets(files) {
    var alts = S.alternateFiles(files, { branded: true }), byLayout = {};
    alts.forEach(function (f) { var k = levelOf(f.name || String(f.path || '').split('/').pop()); (byLayout[k] = byLayout[k] || []).push(f); });
    return { current: bestPerLevel(S.planFiles(files, { branded: true })),
             alternates: Object.keys(byLayout).sort().map(function (k) { return bestPerLevel(byLayout[k])[0]; }) };
  }


  var MAP_FILE = /^(map\s+-\s+|gvc-3d-property-map)/i;
  function pitchPhotos(files) {
    return (files || []).filter(function (f) {
      var p = String(f.path || ''), segs = p.split('/'), name = segs[segs.length - 1];
      if (!IMG.test(name) || MAP_FILE.test(name)) return false;
      return segs.length === 2 && /^photos$/i.test(segs[0]);
    }).map(function (f) { return f.path; }).sort(byName).slice(0, 12);
  }

  /* ---------- virtually staged photos ----------
     A photo carries staged: 'yes' | 'no' | '' (not said). A folder can hold real photos beside staged ones and most names are
     vague ("staged", "virtually renovated"), so they only raise the question (stagedHint). A file name that says "virtually staged"
     or "virtual staging" in full is the answer (stagedByName; Matt, 2026-12-29, after a photo named that way stopped an update):
     a label too many is the safe mistake, and a saved No still wins. A name that says the opposite ("not", "before") asks. */
  function stagedByName(path) {
    var name = String(path || '').split('/').pop();
    if (!/(^|[^a-z])virtual(ly)?[\s_-]+stag(ed|ing)([^a-z]|$)/i.test(name)) return '';
    return /(^|[^a-z])(no|not|non|never|without|un|unstaged|pre|prior|before|originals?|orig|source|base|ref|reference|vacant|empty|awaiting|pending|removed|needs?|to be|for virtual)([^a-z]|$)|(is|was|are)nt([^a-z]|$)|n['\u2019]t([^a-z]|$)/i.test(name) ? '' : 'yes';
  }
  function stagedHint(path) {
    var segs = String(path || '').split('/'), name = segs.pop();
    if (/virtual(ly)?[\s_-]*(stag|renovat)|(^|[^a-z])staged([^a-z]|$)/i.test(name)) return 'name';
    return segs.some(function (s) { return /virtual|(^|[^a-z])stag(ed|ing)([^a-z]|$)/i.test(s); }) ? 'folder' : '';
  }
  function unanswered(photos, pathOf) {
    return (photos || []).filter(function (p) { return !p.staged && stagedHint((pathOf[p.id] || {}).path); })[0] || null;
  }
  var ASK_CSS = '.img-row{flex-wrap:wrap}.vs-ask{flex:1 0 100%;display:flex;flex-wrap:wrap;align-items:center;gap:6px;font:400 11.5px/1.45 var(--sans-body);color:var(--ink-soft)}' +
    '.vs-ask.open{color:var(--ink);background:var(--paper-2);border-left:3px solid var(--sky);padding:7px 9px}.vs-ask span{flex:1 1 150px}' +
    '.vs-ask button{font:inherit;color:var(--ink);background:#fff;border:1px solid var(--rule);border-radius:4px;padding:4px 9px;cursor:pointer}' +
    '.vs-ask button.quiet{border:0;background:none;padding:2px 0;color:var(--ink-soft);text-decoration:underline}.vs-ask button:hover{border-color:var(--sky)}';
  /* o: { list (the panel's photo list), photos() , pathOf() , canEdit(), changed(), idOf(p) where a photo has no id of its own, row where its line in the list isn't .img-row } — asked again each time the list is redrawn */
  function askStaged(o) {
    var doc = o.list.ownerDocument, ROW = o.row || '.img-row', idOf = o.idOf || function (p) { return p.id; };
    if (!doc.getElementById('vsAskCss')) { var st = doc.createElement('style'); st.id = 'vsAskCss'; st.textContent = ASK_CSS; doc.head.appendChild(st); }
    function draw() {
      var paths = o.pathOf();
      Array.prototype.forEach.call(o.list.querySelectorAll(ROW), function (row) {
        var p = o.photos().filter(function (x) { return String(idOf(x)) === row.dataset.id; })[0], had = row.querySelector('.vs-ask');
        if (had) had.remove();
        if (!p) return;
        var hint = stagedHint((paths[idOf(p)] || {}).path), can = o.canEdit(), box = doc.createElement('div'), words = '', answers = [];
        if (p.staged === 'yes') { words = 'Prints \u201cVirtually staged\u201d on this photo.'; answers = [['Change', '', 'quiet']]; }
        else if (p.staged === 'no') { words = 'Not virtually staged.'; answers = [['Change', '', 'quiet']]; }
        else if (hint) {
          words = (hint === 'name' ? 'This photo\u2019s name says it is virtually staged. Is it?' : 'This photo is in a folder of staged photos. Is it virtually staged?');
          answers = [['Yes, staged', 'yes'], ['No', 'no']];
          box.classList.add('open');
        } else answers = [['Mark as virtually staged', 'yes', 'quiet']];
        if (!can && !words) return;
        box.classList.add('vs-ask');
        if (words) { var s = doc.createElement('span'); s.textContent = words; box.appendChild(s); }
        if (can) answers.forEach(function (a) {
          var b = doc.createElement('button');
          b.type = 'button'; b.textContent = a[0]; b.className = a[2] || '';
          b.addEventListener('click', function () {
            p.staged = a[1]; o.changed(); draw();
            var next = o.list.querySelector(ROW + '[data-id="' + idOf(p) + '"] .vs-ask button');
            if (next) next.focus();
          });
          box.appendChild(b);
        });
        row.appendChild(box);
      });
    }
    new (doc.defaultView.MutationObserver)(draw).observe(o.list, { childList: true });
    draw();
  }

  return {
    stagedHint: stagedHint, stagedByName: stagedByName, askStaged: askStaged, unanswered: unanswered,
    TOOLS: TOOLS, FIELDS: FIELDS, value: value, fill: fill, factEdits: factEdits, lockedKeys: lockedKeys, applyEdits: applyEdits, builtFrom: builtFrom, cutWords: cutWords,
    photosFor: photosFor, pickFloorplans: pickFloorplans, planSets: planSets, pitchPhotos: pitchPhotos, mapAddresses: mapAddresses,
    label: function (t) { return LABEL[t] || t; }, note: function (t) { return NOTE[t]; }, maxAgents: function (t) { return MAX_AGENTS[t] || 0; },
    agents: agents, joinUnit: joinUnit, PITCH_FACTS: PITCH_FACTS, LINKED: LINKED, linkOf: linkOf
  };
});
