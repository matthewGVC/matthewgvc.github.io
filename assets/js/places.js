/* ============================================================
   PLACES — which deals are one place, and what belongs to the place.

   A deal is a row in `properties` (a sale, a rental, a pitch). A place is the
   apartment or house itself, so a sale and a rental on the same unit, or a
   re-listing years later, are several deals on one place.

     GVC_PLACES.splitTrailing('1050 Fifth Ave, Apt. 2E') → { street: '1050 Fifth Ave', unit: '2E' }
     GVC_PLACES.cleanStreet(address)                → the street with a trailing unit or floor taken off
     GVC_PLACES.streetKey(address)                  → '401 east 89': the street part of a key
     GVC_PLACES.placeKey({ address, unit }, 'NYC')  → 'NYC|401 east 89|1819E' (a lot or house ends in '|')
     GVC_PLACES.buildingKey({ address }, 'NYC')     → 'NYC|401 east 89' (NYC only)
     GVC_PLACES.sameTown(a, b)                      → false only when both name a town and they differ
                                                      ("Wall" and "Wall Township" are one town)
     GVC_PLACES.samePlace(a, b)                     → confirms a key match
     GVC_PLACES.placeFacts()                        → the facts that belong to the place, not the deal
     GVC_PLACES.inherit(prevCore, newCore, opt)     → a new deal's core, place facts filled in (opt.building: skip the building's facts)
     GVC_PLACES.ellimanOnly(row)                    → a development's unit made from Elliman with no Asana task
                                                      (dev_project_id, no asana_gid: decision 72)
     GVC_PLACES.lostPitch(row)                      → archived, pitched and never listed: a pitch we didn't win
     GVC_PLACES.mistaken(row)                       → one of those that was added by mistake (asana.offWhy)
     GVC_PLACES.LIVE                                → the stages a deal is live at, Pitch to In contract
     GVC_PLACES.isFor(row, 'rental')                → this listing's Asana task is the one for a rental of the home (or a sale)
     GVC_PLACES.lead(deals)                         → the deal a place's row opens
     GVC_PLACES.group(jobs, allRows)                → one row per place for the Overview and Resell
     GVC_PLACES.shown(all, passing, allRows)        → the rows to draw: each place a passing deal is on, with all its deals
     GVC_PLACES.dealWord(job)                       → a row's chip for another deal on it: 'Rental · Live'

   The key finds candidates and samePlace confirms ("12 Elm St" and "12 Elm
   Ave" share a key, but are two places). The address and unit are passed
   already split (GVC_PROPS.unitOf); placeKey also lifts a trailing unit or
   floor out of the address ("Apt. 2E", "#204", "10th Floor") so a unit left
   in the address still lands on the right place.

   Uses GVC_ADDR (address-aliases.js) and, for placeFacts, GVC_FACTS
   (job-facts.js). Both are read only when a function needs them, so pages can
   load this file without them and still use group, shown, lead, LIVE, sameTown,
   ellimanOnly and lostPitch.

   Loads in the browser (window.GVC_PLACES) and in Node (require).
   ============================================================ */
(function (global, factory) {
  'use strict';
  var api = factory(global);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else global.GVC_PLACES = api;
})(typeof window !== 'undefined' ? window : globalThis, function (global) {
  'use strict';

  var inNode = typeof module === 'object' && module.exports && typeof require === 'function';
  function addr() { return inNode ? require('./address-aliases.js') : global.GVC_ADDR; }
  function facts() { return inNode ? require('./job-facts.js') : global.GVC_FACTS; }
  function mk() { return inNode ? require('./markets.js') : global.GVC_MARKETS; }   // what differs by market (markets.js)

  /* a street type left off one side must not make two places ("929 Park") */
  var TYPE_WORDS = /\s(?:avenue|ave|road|rd|lane|ln|place|pl|drive|dr|court|ct|boulevard|blvd|way|terrace|ter|circle|cir|parkway|pkwy|square|sq|plaza|highway|hwy)$/;

  /* the unit words property-library.js's splitUnit takes as the start of a unit */
  var UNIT_WORD = '(?:residence|apartment|apt\\.?|unit|suite|ste\\.?)';
  var WORD_TAIL = new RegExp(',\\s*' + UNIT_WORD + '\\s*([\\w-]+)\\s*$', 'i');
  var PH_TAIL = /,\s*((?:penthouse|ph)[\s-]*\w*)\s*$/i;   // the word is part of the unit: "PH B" is never B
  var BARE_TAIL = /,\s*([0-9]+[A-Za-z]?)\s*$/;
  var HASH_TAIL = /\s*#\s*([\w-]+)\s*$/;
  var FLOOR_TAIL = /[\s,]+(\d+)(?:st|nd|rd|th)\s+floor\s*$/i;

  /* '1050 Fifth Avenue, Apt. 2E' → { street: '1050 Fifth Avenue', unit: '2E' };
     '52 East 4th Street 10th Floor' → unit '10FL'; no unit → unit '' */
  function splitTrailing(address) {
    var s = String(address || '').trim(), m;
    if ((m = FLOOR_TAIL.exec(s))) return { street: s.slice(0, m.index).trim(), unit: m[1] + 'FL' };
    if ((m = HASH_TAIL.exec(s))) return { street: s.slice(0, m.index).trim(), unit: m[1] };
    if ((m = PH_TAIL.exec(s)) || (m = WORD_TAIL.exec(s)) || (m = BARE_TAIL.exec(s))) return { street: s.slice(0, m.index).trim(), unit: m[1] };
    return { street: s, unit: '' };
  }

  function cleanStreet(address) { return splitTrailing(address).street; }

  function streetKey(address) {
    var k = addr().normalize(cleanStreet(address));
    var bare = k.replace(TYPE_WORDS, '');
    return /\s/.test(bare) ? bare : k;   // "205 Parkway" keeps its type: only the number would be left
  }

  function placeKey(core, market) {
    core = core || {};
    var street = streetKey(core.address);
    if (!street) return '';
    var unit = String(core.unit || '').trim() ? core.unit : splitTrailing(core.address).unit;
    return market + '|' + street + '|' + addr().unitKey(unit);
  }

  /* a town may be missing on one side: false only when both name one and differ; the state and a
     trailing Township, Twp, Borough, Boro or Village are left off ("Wall" is "Wall Township") */
  function sameTown(a, b) {
    var x = addr().townKey(a), y = addr().townKey(b);   // however each is typed
    return !x || !y || x === y;
  }

  function samePlace(a, b) {
    return addr().sameStreet(cleanStreet(a.address), cleanStreet(b.address)) && sameTown(a.town, b.town);
  }

  /* NYC buildings hold facts for every unit; NJ and FL keep them on the place (markets.js buildings()) */
  function buildingKey(core, market) {
    var street = mk().buildings(market) ? streetKey((core || {}).address) : '';
    return street ? market + '|' + street : '';
  }

  /* ---------------- which facts belong to the place ---------------- */

  var PLACE_FACTS = ['beds', 'baths', 'halfBaths', 'sqft', 'exteriorSqft', 'propertyType', 'rooms', 'layoutType', 'floor',
    'exposures', 'views', 'ceilingHeight', 'outdoorSpace', 'yearBuilt', 'stories', 'parking'];

  /* the board rules and the building's facts too; price, copy, milestones and pieces stay on the deal */
  function placeFacts() {
    var out = PLACE_FACTS.slice();
    facts().FIELDS.forEach(function (f) {
      if ((f.group === 'rules' || f.group === 'building') && out.indexOf(f.name) === -1) out.push(f.name);
    });
    return out;
  }

  function blank(v) {
    return v == null || v === '' || (Array.isArray(v) && !v.length);
  }

  /* a new deal takes the place's facts from its newest earlier deal where it has none of its own,
     with each fact's record so it doesn't read as "earlier tool"; the earlier deal is left alone */
  function inherit(prevCore, newCore, opt) {
    var out = {}, k;
    for (k in newCore) out[k] = newCore[k];
    prevCore = prevCore || {};
    // a place in a building: the building's facts are read from the building, never copied onto a new unit
    var inBuilding = opt && opt.building ? facts().BUILDING_FACTS : [];
    placeFacts().forEach(function (name) {
      if (inBuilding.indexOf(name) !== -1) return;
      if (!blank(out[name]) || blank(prevCore[name])) return;
      out[name] = prevCore[name];
      var rec = prevCore.facts && prevCore.facts[name];
      if (!rec) return;
      var copy = {};
      for (k in out.facts) copy[k] = out.facts[k];
      copy[name] = rec;
      out.facts = copy;
    });
    return out;
  }

  /* ---------------- one row per place ---------------- */

  var LIVE = ['Pitch', 'Prep', 'Live', 'Accepted offer', 'In contract'];

  function isLive(stage) { return LIVE.indexOf(stage) !== -1; }

  /* is this listing's task the one for a home of this kind ('sale' or 'rental')? Asana keeps one task for a home that is both for sale and for rent, held here
     as a sale, so a listing counts as what we hold it as and as what its Asana task's Sale/Rent says. row: { kind, sale_rent } or with its `asana` */
  function isFor(row, kind) {
    var said = row.sale_rent !== undefined ? row.sale_rent : ((row.asana || {}).fields || {})['Sale/Rent'];
    return (row.kind || 'sale') === kind || (kind === 'rental' ? /rent/i : /sale/i).test(String(said || ''));
  }

  /* a development's unit made from Elliman with no Asana task (helper/dev-units.js): it has no folder
     of its own and nothing to check against Elliman (decisions 21 and 72) */
  function ellimanOnly(row) { return !!(row && row.dev_project_id) && !row.asana_gid; }

  /* archived and never listed, and a pitch: a pitch we didn't win ("Pitch lost"). It is one when it was pitched, or when Asana archived it
     (stage_source 'Asana'): only a pitch lost is ever archived that way, so one lost with no date, or before its day, counts too. A deal
     archived by hand with no dates stays a past deal. Milestones are { key: { on, planned } }; an older row may keep a bare date */
  function lostPitch(row) {
    function reached(m) { return typeof m === 'string' ? !!m : !!(m && m.on && !m.planned); }
    var ms = (row && row.milestones) || {};
    return !!row && row.stage === 'Archived' && (reached(ms.pitchedOn) || (row.stage_source || row.stageSource) === 'Asana') && !reached(ms.listedOn);
  }

  /* a pitch someone said was added by mistake (the desktop app keeps the word, asana.offWhy; a short read asks for it as off_why): archived like a lost one, never counted as one */
  function mistaken(row) { return lostPitch(row) && ((row.asana && row.asana.offWhy) || row.off_why) === 'mistake'; }

  /* a pitch whose Asana task was deleted or marked a duplicate (helper/asana/apply.js, markGone; a short read asks for it as gone): nobody said it was lost */
  function pitchRemoved(row) { return lostPitch(row) && !!((row.asana && row.asana.gone) || row.gone); }

  /* the deal a row opens: a live one, a sale before a rental, then the newest; with
     nothing live, the newest whatever its kind (Review Focus 5) */
  function lead(deals) {
    function rank(d) { return !isLive(d.stage) ? 4 : d.kind === 'sale' ? 0 : d.kind === 'rental' ? 1 : 2; }
    function made(d) { return String(d.createdAt || ''); }
    return deals.slice().sort(function (a, b) {
      return rank(a) - rank(b) || (made(a) < made(b) ? 1 : made(a) > made(b) ? -1 : 0);
    })[0];
  }

  /* jobs are Job objects (placeId); allRows are the database's rows (place_id), so a
     filter on the jobs can't turn a live sale into a "past deal". A purchase and a lost
     pitch are no past deal: neither was ever listed */
  function group(jobs, allRows) {
    var order = [], byPlace = {};
    jobs.forEach(function (j) {
      if (!j.placeId) { order.push([j]); return; }
      if (!byPlace[j.placeId]) { byPlace[j.placeId] = []; order.push(byPlace[j.placeId]); }
      byPlace[j.placeId].push(j);
    });
    return order.map(function (deals) {
      var head = lead(deals), placeId = head.placeId || null;
      return {
        placeId: placeId,
        lead: head,
        live: deals.filter(function (d) { return isLive(d.stage); }),
        history: !placeId ? 0 : (allRows || []).filter(function (r) {
          return r.place_id === placeId && !isLive(r.stage) && r.side !== 'buy' && !lostPitch(r) && r.id !== head.id;
        }).length
      };
    });
  }

  /* a place shows when any of its deals passes the page's filters, and its row has all its
     deals (all: the page's deals before the filters), so an agent on the rental still sees the place */
  function shown(all, passing, allRows) {
    var on = {};
    passing.forEach(function (j) { on[j.placeId || j.id] = true; });
    return group(all.filter(function (j) { return on[j.placeId || j.id]; }), allRows);
  }

  var DEAL_WORD = { listing: 'Sale', rental: 'Rental', purchase: 'Purchase' };
  function dealWord(d) { return DEAL_WORD[d.type] ? DEAL_WORD[d.type] + ' · ' + (d.phase || d.stage) : d.phase || d.stage; }

  return { splitTrailing: splitTrailing, cleanStreet: cleanStreet, streetKey: streetKey, placeKey: placeKey, samePlace: samePlace,
    buildingKey: buildingKey, sameTown: sameTown, placeFacts: placeFacts, inherit: inherit, ellimanOnly: ellimanOnly, lostPitch: lostPitch, mistaken: mistaken, pitchRemoved: pitchRemoved,
    LIVE: LIVE, isFor: isFor, lead: lead, group: group, shown: shown, dealWord: dealWord };
});
