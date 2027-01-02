/* ============================================================
   ASANA MAP — Asana's words turned into the workspace's.

   Takes tasks in the shape helper/asana/allow.js keeps them:
     { gid, name, completed, completedAt, dueOn, assignee, section, projectGid,
       parentGid, fields: { '<exact field name, emoji included>': value },
       history?: [{ type: 'status'|'section'|'due'|'complete'|'incomplete', at, from, to }] }
   (enums as names, multi-enums as arrays, numbers as numbers, dates 'YYYY-MM-DD').

     stageOf(task)          → { stage } | { unknown }      plan §6.1, D69
         Listing Status wins over the section; with no status the section
         name is read the same way. Leads / Pitches → 'Pitch' (the caller
         keeps those in pitches, and only with a 🗓️ Pitch date, D54). A sold
         status on a rental → 'Rented'. Anything not in the table → { unknown }.
     isGvcListing(task)     → bool   Deal Side is List Side, List (Direct), Direct, Both Sides or Landlord (D51; Both Sides, decision 46)
     isClientSide(task)     → bool   Deal Side is filled in and is none of those: a buyer's or a tenant's task, whose name can be a client's
     isBuySide(task)        → bool   Deal Side is Buy Side
     boughtFromUs(task, tasks) → bool   a buyer of a home of ours: our side of the deal is in `tasks` for the same home, both open
         (ours not in TJ New Dev), or closing within 60 days of each other
     maybeOurs(task, { places, tasks, deals, done, sellers }) → { at: our own street there, or null } | null   could be our own purchase, so ops or an admin is asked (decision 5):
         Deal Side is Buy Side, it isn't boughtFromUs (asked of `sellers` when given, else of `tasks`), the stage is Prep to In contract (with `done`, Sold too), and the street (and town, when
         both name one: GVC_PLACES.sameTown) is that of
           - a place with a dev_project_id that is a lot or house (no unit: its key ends in '|' or
             '|HOUSE2'), for an open one with no list-side deal in `deals` at Prep to In contract, or
           - a task in `tasks` that is or was in the TJ New Dev section ("401 Brown st, Brielle"
             beside "401 Brown St, Brielle"), or the task itself was. `at` is null when only buyers'
             tasks say the street (`beside`: it was another buyer's that was in TJ New Dev).
         A client's buy side (of a development's unit, or of our listed house) is null. Uses GVC_ADDR (address-aliases.js) and GVC_PLACES (places.js),
         read only when called.
     factsOf(task, opts?)   → D52's facts, absent keys left out. opts.areas: the
         names that count as NYC neighbourhoods for City/Hood (default: the list
         below plus window.GVC_NYC_AREAS when the page loaded nyc-areas.js;
         nyc-areas.js is browser-only, so Node callers pass a list if they need more).
         📍 State ("New Jersey", "New York", "Florida") is the State fact as its
         two-letter code (NJ / NY / FL); a two-letter value passes through, any
         other name is left out rather than guessed.
         "For Sale or Rent" counts as a sale. A 0 price, original price, sq ft
         or lot size counts as not filled in (beds 0 is a studio and stays).
     datesOf(task, history, today, opts?) → { listedOn: { on, planned }, … } (§6.2, S7)
         planned = the date is after today. listedOn falls back to the first
         move to Active in the history; offMarketOn is offMarketMove's day.
         opts.tz (default America/New_York) decides which day a history
         timestamp falls on.
         A deal's own date (DEAL_KEYS) also has `old` once a deal on this task has ended and Asana's history has the day it was typed: true when
         that was before the last deal ended, false when it was after, so it is the deal on now, even on the same day as before. Left out when no
         deal has ended, or the history has no line for that date (one set as the task was made): nothing is guessed. opts.said:
         { key: { on, at } }, a date given with a stage move made here: Asana has no line when it held that day already.
     dealEnded(history) → the moment the last deal (or sale) on the task was over and the home was not sold: back to an earlier stage, or off the market;
         null when none was. Back in a deal within two hours was a wrong move put right (as in 0065).
     soldBefore(history, tz?) → [{ from, marked, to, slip }]: sold, then back on the market, on one task (the track record)
     offMarketMove(history, tz?) → { on: 'YYYY-MM-DD', before: stage | null } | null
         the start of the task's latest off-market stretch (TOTM, Listing
         Removed or Graveyard; a later move between them, like a bulk move from
         TOTM to Graveyard, keeps the first day) and the stage it left (from
         the history; null when the task began off market). Status moves are
         read when there are any, else section moves. null: never off market.
     agentsOf(task, initials, roster) → { ids, ask, others }        D53, D71
         Point Person initials (split on / , & + and spaces) through the
         initials table (roster.js GVC_ROSTER_INITIALS). null or a missing entry
         → ask; 'past:Name' / 'other:Name' → others [{ initials, name, past }].
         The assignee's name is used only when there are no initials (NYC tasks
         are mostly assigned to the operations manager, not the agent).
     pointPersonOf(ids, initials, roster, currentText?) → 'JG/KC' | { error }   stage 5: what the workspace writes to
         the Point Person (lead first; unmappable initials Asana holds are kept, past: ones dropped)
     samePointPerson(currentText, ids, initials, roster) → bool   the text already says these ids: same set, same lead
     checklistOf(subtasks)  → [{ block, steps: [{ name, done, doneOn, who, whoGid?, gid, under?, fixed? }] }]
         blocks 'prep' | 'price change' | 'contract' | 'post-closing', by the
         rule-added subtask names (listings survey §3), in subtask order; a step
         that belongs to more than one block ("Update ReSource & SE") joins the
         block before it, unless that block already has it: then it opens the
         block named by the next step that says which.
     devHints(project, tasks, extras, today) → development hints (D64–D67):
         { family, hints: [{ key, date, approx, rule, source, asanaGid }],
           early: [{ gid, key, name, dueOn, tickedOn }],
           next: { key, name, dueOn } | null,
           slips: { [gid]: { count, days } },
           mapped: { [gid]: key } }   (each task's milestone; GVC_DEVMS.nextOf reads it)
         extras: { tz, houses: [task+history], lands: [task], loose: [looseTask],
                   history: { [gid]: [...] } }  (all optional)
         rules: 'batch' ticked on a batch day after its due date → the due date
                'tick'  a live tick → its day
                'late'  a live tick over 45 days after its due date → the due date, approx
                'loose' a ticked loose task (Creative Requests etc.) → its tick day
                'house' the NJ Listings house row (Exclusive Date, → Active, CS date)
                'land'  the Buy-Side land row's Closing date → Land closed (never a client's purchase there: landOf)
         A tick on a batch day BEFORE its due date is no hint; it goes in early (M13)
         and still counts as open when picking next (it hasn't happened yet, D64).
         A batch day = 10 or more ticks on one local day in that project.
         Only past dates are hints. Construction counts live ticks only (D66),
         over the tasks in a section named "…Construction…", leaving out tasks
         that map to another milestone and the "Video (if applicable)" twins.
     batchDays(tasks, tz)   → ['YYYY-MM-DD', …]
     milestoneOf(name, family) → a MILESTONES key or null
     familyOf(project, tasks)  → 'FL' | 'NJ' | 'MKT'  (project.family wins)
     MILESTONES             D66's 18 keys, in order

   Loads in the browser (window.GVC_ASANA) and in Node (require).
   Tested by scripts/test-asana-map.js.
   ============================================================ */
(function (global, factory) {
  'use strict';
  var api = factory(global);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else global.GVC_ASANA = api;
})(typeof window !== 'undefined' ? window : globalThis, function (global) {
  'use strict';

  var TZ = 'America/New_York';
  var BATCH_TICKS = 10, LATE_DAYS = 45;

  /* ---------- small helpers ---------- */
  function norm(s) {
    return String(s || '').replace(/[^\p{L}\p{N}\s\/&\-]/gu, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
  }
  function empty(v) { return v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length); }
  function field(t, name) { var f = (t && t.fields) || {}; return empty(f[name]) ? null : f[name]; }

  var fmts = {};
  function localDay(iso, tz) {
    if (!iso) return null;
    if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
    var d = iso instanceof Date ? iso : new Date(iso);
    if (isNaN(d)) return null;
    var z = tz || TZ;
    if (!fmts[z]) fmts[z] = new Intl.DateTimeFormat('en-CA', { timeZone: z, year: 'numeric', month: '2-digit', day: '2-digit' });
    return fmts[z].format(d);
  }
  /* a date field: 'YYYY-MM-DD' or a midnight-UTC ISO string → 'YYYY-MM-DD' */
  function dayOf(v) { return v ? String(v).slice(0, 10) : null; }
  function days(a, b) {   // b − a in days
    var p = function (s) { var x = s.split('-'); return Date.UTC(+x[0], +x[1] - 1, +x[2]); };
    return Math.round((p(b) - p(a)) / 86400000);
  }
  function todayOf(today, tz) { return today ? localDay(today, tz) : localDay(new Date(), tz); }

  /* ---------- stage (plan §6.1) ---------- */
  var STAGES = {
    'lead': 'Pitch', 'leads': 'Pitch', 'pitch': 'Pitch', 'pitches': 'Pitch',
    'in prep to list': 'Prep', 'coming soon': 'Prep', 'tj new dev': 'Prep',
    'active': 'Live',
    'accepted offer/attorney review': 'Accepted offer', 'accepted offer': 'Accepted offer',
    'fully executed/board package': 'In contract', 'in contract': 'In contract', 'financing & package': 'In contract',
    'pending': 'In contract', 'board interview': 'In contract', 'board approved': 'In contract',
    'waiting to close/board approved': 'In contract',
    'post-closing': 'Sold', 'complete': 'Sold', 'n/a - sold': 'Sold',
    'listing removed': 'Off market', 'totm': 'Off market', 'graveyard': 'Off market'
  };

  /* a name ending "(Rental)" is a rental, whatever Sale/Rent says (decision 12: the name gives the
     deal type). "For Sale or Rent" is a rental when its price is a monthly rent: no sale is under
     $100,000 (52 E4 10FL, $17,000, read as a sale; overhaul 1f) */
  var RENT_UNDER = 100000;
  function naming() {
    return typeof module === 'object' && module.exports && typeof require === 'function' ? require('./naming.js') : global.GVC_NAME;
  }
  function namedRental(t) { var N = naming(); return !!(N && t && N.isRental(t.name)); }
  function isRental(t) {
    if (namedRental(t)) return true;
    var k = norm(field(t, 'Sale/Rent'));
    if (!/rent/.test(k)) return false;
    if (!/sale/.test(k)) return true;
    var p = Number(field(t, '💵 Current Price')) || Number(field(t, '💵 Original Price')) || 0;
    return p > 0 && p < RENT_UNDER;
  }

  function stageOf(t) {
    var raw = field(t, 'Listing Status') || (t && t.section) || null;
    if (!raw) return { unknown: '(no status or section)' };
    var stage = STAGES[norm(raw)];
    if (!stage) return { unknown: raw };
    if (stage === 'Sold' && isRental(t)) stage = 'Rented';
    return { stage: stage };
  }

  /* ---------- GVC-listed (D51) ---------- */
  var LIST_SIDES = ['list side', 'list (direct)', 'direct', 'both sides', 'landlord'];
  function isGvcListing(t) {
    var v = field(t, 'Deal Side');
    return !!v && LIST_SIDES.indexOf(String(v).trim().toLowerCase()) !== -1;
  }

  // a buyer's or a tenant's task: its Deal Side is filled in and is not one of ours. A blank one says nothing either way
  function isClientSide(t) { return !!String(field(t, 'Deal Side') || '').trim() && !isGvcListing(t); }

  /* ---------- what could be our own purchase (decision 5): a street alone never says so, a person does (buy_side_answers, 0091) ---------- */
  var inNode = typeof module === 'object' && module.exports && typeof require === 'function';
  function addr() { return inNode ? require('./address-aliases.js') : global.GVC_ADDR; }
  function places() { return inNode ? require('./places.js') : global.GVC_PLACES; }
  var OWN_STAGES = ['Prep', 'Live', 'Accepted offer', 'In contract'];
  function isBuySide(t) { return String(field(t, 'Deal Side') || '').trim().toLowerCase() === 'buy side'; }
  var inTj = function (o) { return norm(o.section) === 'tj new dev'; };
  var onceTj = function (o) { return inTj(o) || (o.history || []).some(function (h) { return norm(h.from) === 'tj new dev' || norm(h.to) === 'tj new dev'; }); };
  function nameOf(o) { return addr().splitName(o.name); }
  function isAt(t, street, town) { return !!street && addr().sameStreet(nameOf(t).street, nameOf({ name: street }).street) && places().sameTown(nameOf(t).town, town); }
  function atHome(t, o) { return isAt(t, o.name, nameOf(o).town); }
  function closesOn(t) { return String(field(t, '🗓️ Closing Date') || '').slice(0, 10); }

  /* a buyer of a home of ours: our side of the deal is in Asana for the same home (street, town, house and apartment; one that names fewer of them proves
     nothing). Either both are open (a house still in TJ New Dev isn't for sale yet), or their closing dates are within 60 days of each other, whichever
     of the two is marked closed first. Without that a finished one is asked about: land is often bought long before the house on it is listed */
  function sameHome(a, b) {
    var x = homeIn(a), y = homeIn(b);
    if (!x.house !== !y.house) { x = homeIn(a, !!y.house); y = homeIn(b, !!x.house); }   // "- 2" is house 2 beside a name that says which house
    return atHome(a, b) && x.house === y.house && x.unit === y.unit;
  }
  /* which house and apartment a name says: "(House 2)" and "- House 2" are one house, and an apartment may stand in brackets (a year, a day or a name there is none) */
  function homeIn(t, houses) {
    var n = nameOf(t), house = n.house || '', unit = n.unit || '', m;
    if (!house && !unit && (m = /\(\s*((?:unit|apt\.?|ph|#)?\s*#?(?!(?:19|20)\d\d\s*\))\d{1,4}\s?-?[a-z]?|(?:ph|penthouse)\s?-?[a-z]?)\s*\)\s*(?:,|$)/i.exec(t.name || ''))) unit = m[1];
    if (!house && (m = (houses ? /^(?:house\s*)?#?\s*(\d+)$/i : /^house\s*#?\s*(\d+)$/i).exec(unit.trim()))) { house = m[1]; unit = ''; }
    return { house: house, unit: addr().unitKey(unit) || '' };
  }
  function projectOf(t) { return String(t.projectGid || t.project_gid || ''); }
  function boughtFromUs(t, tasks) {
    var done = stageOf(t).stage === 'Sold', on = Date.parse(closesOn(t));
    return (tasks || []).some(function (o) {
      if (!o || o.gid === t.gid || !isGvcListing(o) || (projectOf(o) && projectOf(t) && projectOf(o) !== projectOf(t)) || !sameHome(t, o)) return false;   // another state's street of the same name is another home
      var s = stageOf(o).stage;
      if (!done && !inTj(o) && OWN_STAGES.indexOf(s) !== -1) return true;
      return ['Accepted offer', 'In contract', 'Sold'].indexOf(s) !== -1 && Math.abs(on - Date.parse(closesOn(o))) <= 60 * 864e5;   // a missing date is never within it
    });
  }
  function maybeOurs(t, ctx) {
    var c = ctx || {}, s = stageOf(t).stage;
    if (!isBuySide(t) || (OWN_STAGES.indexOf(s) === -1 && !(c.done && s === 'Sold')) || boughtFromUs(t, c.sellers || c.tasks)) return null;
    var listed = function (p) {
      return s !== 'Sold' && (c.deals || []).some(function (d) { return d && d.place_id === p.id && d.side !== 'buy' && OWN_STAGES.indexOf(d.stage) !== -1; });
    };
    var place = (c.places || []).filter(function (p) {
      return p && p.dev_project_id && /\|(HOUSE\d+)?$/.test(p.key || '') && !listed(p) && isAt(t, p.address, p.town);
    })[0];
    if (place) return { at: place.address };
    var near = (c.tasks || []).filter(function (o) { return o && o.gid !== t.gid && onceTj(o) && atHome(t, o); });
    var task = near.filter(isGvcListing)[0];
    if (task) return { at: nameOf(task).street };
    return onceTj(t) ? { at: null } : near.length ? { at: null, beside: true } : null;   // only a buyer's task says the street, and its name can hold a client's
  }

  /* ---------- facts (D52) ---------- */
  var NYC_HOODS = ['Manhattan', 'Brooklyn', 'Queens', 'The Bronx', 'Bronx', 'Staten Island',
    'Upper East Side', 'Upper West Side', 'Lincoln Square', 'Lenox Hill', 'Carnegie Hill', 'Yorkville', 'Sutton Place',
    'Beekman', 'Turtle Bay', 'Murray Hill', 'Kips Bay', 'Gramercy', 'Gramercy Park', 'Flatiron', 'NoMad', 'Midtown',
    'Midtown East', 'Midtown West', 'Midtown South', 'Hudson Yards', "Hell's Kitchen", 'Clinton', 'Chelsea',
    'West Chelsea', 'Greenwich Village', 'West Village', 'East Village', 'SoHo', 'NoHo', 'Nolita', 'Little Italy',
    'Chinatown', 'Tribeca', 'Financial District', 'Battery Park City', 'Lower East Side', 'Two Bridges',
    'Central Park South', 'Roosevelt Island', 'Harlem', 'Central Harlem', 'East Harlem', 'Morningside Heights',
    'Hamilton Heights', 'Washington Heights', 'Inwood', 'Manhattan Valley', 'Stuyvesant Town',
    'DUMBO', 'Brooklyn Heights', 'Cobble Hill', 'Carroll Gardens', 'Boerum Hill', 'Park Slope', 'Prospect Heights',
    'Fort Greene', 'Clinton Hill', 'Williamsburg', 'Greenpoint', 'Bushwick', 'Long Island City', 'Astoria'];

  function areaSet(opts) {
    var list = (opts && opts.areas) || NYC_HOODS.concat(
      (global && global.GVC_NYC_AREAS && global.GVC_NYC_AREAS.list || []).map(function (a) { return a.name || a[0]; }));
    var set = {};
    list.forEach(function (n) { if (n) set[norm(n)] = true; });
    return set;
  }

  function parseStats(v) {
    var items = Array.isArray(v) ? v : String(v || '').split(',');
    var out = {};
    items.forEach(function (raw) {
      var s = norm(raw), m;
      if (/\bstudio\b/.test(s)) out.beds = 0;
      if ((m = /(\d+(?:\.\d+)?)\s*bed/.exec(s))) out.beds = +m[1];
      if ((m = /(\d+)\s*half bath/.exec(s))) out.halfBaths = +m[1];
      else if ((m = /(\d+(?:\.\d+)?)\s*(?:full )?baths?\b/.exec(s))) out.baths = +m[1];
      if ((m = /(\d+)\s*rooms?\b/.exec(s))) out.rooms = +m[1];
      if ((m = /(\d+)\s*levels?\b/.exec(s))) out.levels = +m[1];
    });
    return out;
  }

  /* 📍 State in Asana is the state's name; the job's State fact is its code */
  var STATE_CODE = { 'new jersey': 'NJ', 'new york': 'NY', 'florida': 'FL' };
  function stateCode(v) {
    var s = String(v == null ? '' : v).trim();
    if (/^[a-z]{2}$/i.test(s)) return s.toUpperCase();
    return STATE_CODE[s.toLowerCase().replace(/\s+/g, ' ')] || null;
  }

  function factsOf(t, opts) {
    var out = {};
    var put = function (k, v) { if (!empty(v)) out[k] = v; };
    var amount = function (v) { return empty(v) || Number(v) === 0 ? null : v; };   // 0 = not filled in
    var cur = amount(field(t, '💵 Current Price')), orig = amount(field(t, '💵 Original Price'));
    put('price', cur !== null ? cur : orig);
    put('originalPrice', orig);
    var sr = field(t, 'Sale/Rent');
    if (sr || namedRental(t)) put('kind', isRental(t) ? 'rental' : 'sale');
    var st = field(t, 'ℹ️ Property Stats');
    if (st) {
      var p = parseStats(st);
      ['beds', 'baths', 'halfBaths', 'rooms', 'levels'].forEach(function (k) { if (k in p) out[k] = p[k]; });
    }
    put('sqft', amount(field(t, 'ℹ️ INT SF')));
    put('lotSize', amount(field(t, 'ℹ️ Acreage')));
    var pt = field(t, 'ℹ️ Property Type');
    put('propertyType', Array.isArray(pt) ? pt.join(', ') : pt);
    var ch = field(t, '📍 City/Hood');
    if (ch) {
      var name = String(ch).trim();
      if (areaSet(opts)[norm(name)]) out.neighborhood = name; else out.city = name;
    }
    put('state', stateCode(field(t, '📍 State')));
    put('zip', field(t, '📍 Zip'));
    put('county', field(t, '📍 County'));
    put('mlsBoard', field(t, '📍 MLS'));
    put('description', field(t, 'Listing Copy'));
    put('mapsUrl', field(t, 'Google Maps Link'));
    put('listingUrl', field(t, '🛜 Elliman Link'));
    put('driveLink', field(t, '🛜 Google Drive Link'));
    return out;
  }

  /* ---------- deal dates (§6.2) ---------- */
  var DATE_FIELDS = [
    ['pitchedOn', '🗓️ Pitch'], ['exclusiveOn', '🗓️ Exclusive Date'], ['estListingOn', '🗓️ Est. Listing Date'],
    ['listedOn', '🗓️ Listing Date'], ['acceptedOfferOn', '🗓️ AO Date'], ['contractOn', '🗓️ CS Date'],
    ['boardPackageOn', '🗓️ BPS Date'], ['boardInterviewOn', '🗓️ BI Date'], ['boardApprovedOn', '🗓️ BA Date'],
    ['ccOn', '🗓️ CC Date'], ['closedOn', '🗓️ Closing Date'], ['exclusiveExpiresOn', '🗓️ Exclusive Expires'],
    ['offMarketOn', null]
  ];

  var DEAL_KEYS = ['acceptedOfferOn', 'contractOn', 'boardPackageOn', 'boardInterviewOn', 'boardApprovedOn', 'ccOn', 'closedOn'], PUT_RIGHT = 2 * 3600000;

  function dealEnded(history) {
    var all = (history || []).filter(function (h) { return (h.type === 'status' || h.type === 'section') && h.at; }), kind = all.some(function (h) { return h.type === 'status'; }) ? 'status' : 'section';
    var inDeal = false, entered = null, before = null, ended = null, isDeal = function (s) { return s === 'Accepted offer' || s === 'In contract' || s === 'Sold'; };
    all.filter(function (h) { return h.type === kind; }).sort(function (a, b) { return Date.parse(a.at) - Date.parse(b.at); }).forEach(function (h) {
      var to = STAGES[norm(h.to)], was = STAGES[norm(h.from)];
      if (!to) return;
      if (isDeal(to)) {
        if (!inDeal && ended && Date.parse(h.at) - Date.parse(ended) <= PUT_RIGHT) ended = before;
        else if (!inDeal && !isDeal(was)) entered = h.at;
        inDeal = true;
      } else {
        // in and straight out again was a wrong move put right as well: no deal was there to end
        if ((inDeal || isDeal(was)) && !(inDeal && entered && Date.parse(h.at) - Date.parse(entered) <= PUT_RIGHT)) { before = ended; ended = h.at; }
        inDeal = false; entered = null;
      }
    });
    return ended;
  }

  /* which of a task's deal dates are the last deal's, by when each was typed (see datesOf above) */
  function markOld(out, hist, said) {
    var ended = dealEnded(hist);
    if (!ended) return;
    DEAL_KEYS.forEach(function (k) {
      if (!out[k]) return;
      var line = hist.filter(function (h) { return h.type === 'date' && h.key === k && h.at; }).sort(function (a, b) { return Date.parse(a.at) - Date.parse(b.at); }).pop();
      var typed = line && dayOf(line.to) === out[k].on ? line.at : null, s = said && said[k];
      if (s && s.on === out[k].on && (!typed || Date.parse(s.at) > Date.parse(typed))) typed = s.at;
      if (typed) out[k].old = Date.parse(typed) < Date.parse(ended);
    });
  }

  function moves(history, test) {
    return (history || []).filter(function (h) {
      return (h.type === 'status' || h.type === 'section') && h.at && test(norm(h.to));
    }).sort(function (a, b) { return a.at < b.at ? -1 : a.at > b.at ? 1 : 0; });
  }

  function datesOf(t, history, today, opts) {
    var tz = (opts && opts.tz) || TZ, now = todayOf(today, tz);
    var hist = history || (t && t.history) || [];
    var found = {};
    DATE_FIELDS.forEach(function (d) { if (d[1]) { var v = dayOf(field(t, d[1])); if (v) found[d[0]] = v; } });
    if (!found.listedOn) {
      var act = moves(hist, function (s) { return s === 'active'; });
      if (act.length) found.listedOn = localDay(act[0].at, tz);
    }
    var off = offMarketMove(hist, tz);
    if (off) found.offMarketOn = off.on;
    var out = {};
    DATE_FIELDS.forEach(function (d) { if (found[d[0]]) out[d[0]] = { on: found[d[0]], planned: found[d[0]] > now }; });
    markOld(out, hist, opts && opts.said);
    return out;
  }

  /* the latest off-market stretch: its first day and the stage before it */
  function offMarketMove(history, tz) {
    var all = (history || []).filter(function (h) { return (h.type === 'status' || h.type === 'section') && h.at; });
    var useStatus = all.some(function (h) { return h.type === 'status'; });
    var list = all.filter(function (h) { return h.type === (useStatus ? 'status' : 'section'); })
      .sort(function (a, b) { return a.at < b.at ? -1 : a.at > b.at ? 1 : 0; });
    var cur = null, start = null, before = null;
    list.forEach(function (h) {
      var to = STAGES[norm(h.to)];
      if (!to) return;
      if (to === 'Off market') {
        if (cur !== 'Off market') { start = h; before = cur || STAGES[norm(h.from)] || null; }
      } else start = null;
      cur = to;
    });
    if (before === 'Off market') before = null;
    return start ? { on: localDay(start.at, tz || TZ), before: before } : null;
  }

  /* each time the home was sold (or rented) on this task and then put back on the market on the same task → [{ from, marked, to, slip }]: the day it closed by
     its status (null when that move isn't in the history), the day it was last marked sold (later than from after a slip) and the day it came back. Back within SLIP days of being marked sold is no sale. Marked
     sold again within SLIP days of coming back is `slip`: one sale, unless a later closing date says it was let or sold again that fast. Straight from Sold to an offer or a contract is a correction too */
  var SLIP = 14;
  function soldBefore(history, tz) {
    var all = (history || []).filter(function (h) { return (h.type === 'status' || h.type === 'section') && h.at; }), kind = all.some(function (h) { return h.type === 'status'; }) ? 'status' : 'section';
    var out = [], from, marked, closed = false, on = function (h) { return localDay(h.at, tz || TZ); };
    all.filter(function (h) { return h.type === kind; }).sort(function (a, b) { return a.at < b.at ? -1 : a.at > b.at ? 1 : 0; }).forEach(function (h) {
      var to = STAGES[norm(h.to)], was = STAGES[norm(h.from)], last = out[out.length - 1];
      if (!to) return;
      if (to === 'Sold') {
        if (closed) return;
        closed = true; from = marked = on(h);
        if (last && days(last.to, from) < SLIP) { from = last.from; last.slip = true; }
      } else if ((closed || was === 'Sold') && to !== 'Off market') {
        if (!closed) from = marked = null;
        closed = false;
        if ((to === 'Pitch' || to === 'Prep' || to === 'Live') && (from === null || days(from, on(h)) >= SLIP)) out.push({ from: from, marked: marked, to: on(h), slip: false });
      }
    });
    return out;
  }

  /* ---------- agents (D53, D71) ---------- */
  function agentsOf(t, initials, roster) {
    var table = initials || {}, people = roster || [];
    var ids = [], ask = [], others = [];
    var known = {};
    people.forEach(function (p) { known[p.id] = p; });
    var add = function (id) { if (ids.indexOf(id) === -1) ids.push(id); };
    var pp = field(t, '🧑‍💼 Point Person');
    var parts = String(pp || '').split(/[\/,&+\s]+/).filter(Boolean);
    parts.forEach(function (ini) {
      var key = ini in table ? ini : (ini.toUpperCase() in table ? ini.toUpperCase() : null);
      var v = key === null ? undefined : table[key];
      if (typeof v === 'string' && /^(past|other):/.test(v)) {
        others.push({ initials: ini, name: v.replace(/^(past|other):/, ''), past: /^past:/.test(v) });
      } else if (typeof v === 'string' && (!people.length || known[v])) add(v);
      else if (ask.indexOf(ini) === -1) ask.push(ini);
    });
    if (!parts.length && t && t.assignee) {
      var who = String(t.assignee).trim().toLowerCase();
      people.forEach(function (p) { if (String(p.name).toLowerCase() === who) add(p.id); });
    }
    return { ids: ids, ask: ask, others: others };
  }

  /* ---------- the Point Person the workspace writes (stage 5, decision 39) ---------- */
  var PP_FIELD = '🧑‍💼 Point Person';
  function ppParts(text) { return String(text == null ? '' : text).split(/[\/,&+\s]+/).filter(Boolean); }
  function ppKey(table, ini) { return ini in table ? ini : (ini.toUpperCase() in table ? ini.toUpperCase() : null); }

  /* roster ids → "JG/KC": the lead first, the order kept, each person's first initials in the table.
     currentText (what Asana holds now) keeps the initials the roster cannot place (other:, ambiguous,
     unknown), after the written people in the order Asana had them; a past: person is dropped.
     → the string, or { error } (a plain sentence naming the person). */
  function pointPersonOf(ids, initials, roster, currentText) {
    var table = initials || {}, people = roster || [], out = [], kept = [];
    var list = Array.isArray(ids) ? ids : [];
    for (var i = 0; i < list.length; i++) {
      var id = list[i], person = null;
      people.forEach(function (p) { if (p.id === id) person = p; });
      var ini = null;
      Object.keys(table).forEach(function (k) { if (ini === null && table[k] === id) ini = k; });
      if (ini === null || (people.length && !person)) {
        return { error: (person ? person.name : id) + ' has no Asana initials yet. Ask Matt to add them.' };
      }
      if (out.indexOf(ini) === -1) out.push(ini);
    }
    ppParts(currentText).forEach(function (ini) {
      var key = ppKey(table, ini), v = key === null ? undefined : table[key];
      if (typeof v === 'string' && /^past:/.test(v)) return;
      if (typeof v === 'string' && !/^other:/.test(v)) return;   // a roster person: the written list replaces them
      if (kept.indexOf(ini) === -1) kept.push(ini);
    });
    var all = out.concat(kept.filter(function (k) { return out.indexOf(k) === -1; }));
    if (!all.length) return { error: 'There are no agents to send.' };
    return all.join('/');
  }

  /* does Asana's Point Person text already say these ids: the same people AND the same lead, with no
     initials the roster cannot place or that left (past:)? An empty text is never a match, and the
     task's assignee never stands in (so agentsOf's fallback is not used). */
  function samePointPerson(currentText, ids, initials, roster) {
    if (!ppParts(currentText).length || !Array.isArray(ids) || !ids.length) return false;
    var a = agentsOf({ fields: { '🧑‍💼 Point Person': currentText } }, initials, roster);
    if (a.ask.length || a.others.length || a.ids.length !== ids.length) return false;
    if (a.ids[0] !== ids[0]) return false;
    var x = a.ids.slice().sort(), y = ids.slice().sort();
    return JSON.stringify(x) === JSON.stringify(y);
  }

  /* ---------- checklist (listings survey §3) ---------- */
  var BLOCK_RULES = [
    ['price change', /price change email|^change in results/],
    ['post-closing', /confirm all deal info|holiday book|closing gift|cutting board|solicit testimonial|claim buyer deal|sldc|discuss closing post/],
    ['contract', /deal sheet|due diligence|contract signed|save fek|edeals|appraisal|loan commitment|recognition agreement|board package|board interview|board approval|commi?ss?ion bill|final walkthrough|closing date confirmed|complete bp/]
  ];
  var SHARED = /update resource|update results|add to results/;   // in more than one block

  function checklistOf(subtasks, opts) {
    var tz = (opts && opts.tz) || TZ;
    var out = [], cur = null, subs = subtasks || [];
    var ruleOf = function (n) {
      for (var i = 0; i < BLOCK_RULES.length; i++) if (BLOCK_RULES[i][1].test(n)) return BLOCK_RULES[i][0];
      return null;
    };
    subs.forEach(function (s, idx) {
      var n = norm(s.name), block = ruleOf(n);
      if (!block && cur && SHARED.test(n)) {
        // already in this block: it opens the next one, named by the next step that says which
        var seen = cur.steps.some(function (x) { return norm(x.name) === n; });
        block = cur.block;
        if (seen) {
          for (var j = idx + 1; j < subs.length; j++) {
            var nj = norm(subs[j].name), b = ruleOf(nj);
            if (b) { block = b; break; }
            if (!SHARED.test(nj)) { block = 'prep'; break; }
          }
        }
      }
      if (!block) block = 'prep';
      if (!cur || cur.block !== block) { cur = { block: block, steps: [] }; out.push(cur); }
      var step = { name: s.name, done: !!s.completed, doneOn: s.completed ? localDay(s.completedAt, tz) : null, who: s.assignee || null };
      if ('assigneeGid' in s) step.whoGid = s.assigneeGid;   // whose, by account; left out when the read didn't say
      if (s.gid) step.gid = String(s.gid);   // what a tick and giving it to somebody go by on the listing's page (0099, 0089): a name can be there twice
      if (s.under) step.under = s.under;
      if (s.fixed) step.fixed = s.fixed;
      cur.steps.push(step);
    });
    return out;
  }

  /* ---------- development milestones (D66) ---------- */
  var MILESTONES = ['agreement', 'landClosed', 'architecturals', 'permits', 'renders', 'finishes', 'floorplans',
    'branding', 'listingAgreement', 'websiteLive', 'groundbreaking', 'launchEvent', 'showingAssets', 'listedUnits',
    'construction', 'tco', 'contractsSales', 'closedOut'];

  /* Task-name rules per template family (asana-devs-deep.md §5). For each
     milestone the patterns are in priority order: the first is the milestone
     task itself, the rest stand in when it's missing. Names are matched after
     norm() (lower case, emoji dropped), so "(M)" / "(A)" suffixes don't matter. */
  // the step itself ("Groundbreaking (Construction Phase Begins)"), never what is bought or printed for the day ("Order hard hats for Groundbreaking", "Groundbreaking sign")
  var GROUND = /^groundbreaking( [am]| complete| construction phase.*)?$/;
  var FAMILY_RULES = {
    FL: [
      ['agreement', [/receive completed advisory agreement/]],
      ['architecturals', [/request architectural plans/]],
      ['renders', [/receive final renderings/, /website rendering selection/]],
      ['floorplans', [/approve floorplans/, /design floorplans/]],
      ['branding', [/branding guidelines approved/]],
      ['listingAgreement', [/listing agreement (finalized|signed)/]],
      ['websiteLive', [/^deploy website/, /^deploy landing page/]],
      ['groundbreaking', [GROUND]],
      ['launchEvent', [/^demo\s*\/?\s*launch event\b/, /^host launch event/]],
      ['showingAssets', [/print materials arrive/]],
      ['listedUnits', [/^list the units/]],
      ['tco', [/\btco\b/, /substantial completion/]],
      ['closedOut', [/^(host )?success event/, /full retrospective/]]
    ],
    NJ: [
      ['landClosed', [/close on property/, /conclude attorney review/]],
      ['architecturals', [/architectural plans (& design )?complete/, /initial architectural plans/]],
      ['permits', [/construction permit received/, /zoning approval/, /demo permit/]],
      ['renders', [/complete 3d renderings/]],
      ['finishes', [/loop in interior designer/]],
      ['groundbreaking', [GROUND]],
      ['tco', [/certificate of occupancy/, /^co\b/]],
      ['closedOut', [/final steps to close/]]
    ],
    MKT: [
      ['architecturals', [/review architectural plans/]],
      ['renders', [/renderings?\b/]],
      ['finishes', [/per-unit finish package/, /finish tearsheet/, /finish readiness check/]],
      ['floorplans', [/floorplan approved/, /design floorplans/]],
      ['branding', [/branding approved/]],
      ['listingAgreement', [/listing agreements signed/]],
      ['websiteLive', [/deploy full website/, /deploy landing page/]],
      ['showingAssets', [/sales presentation approved/, /press tearsheet/, /fence wrap/]]
    ]
  };

  /* loose tasks (D65) name what they are about */
  var LOOSE_RULES = [
    ['renders', /render/], ['floorplans', /floor ?plan/], ['finishes', /finish/], ['branding', /branding/],
    ['websiteLive', /website/], ['groundbreaking', /groundbreaking/]
  ];

  /* → { key, rank } or null */
  function matchRule(name, family) {
    var n = norm(name), rules = FAMILY_RULES[family] || [];
    for (var i = 0; i < rules.length; i++) {
      for (var j = 0; j < rules[i][1].length; j++) if (rules[i][1][j].test(n)) return { key: rules[i][0], rank: j };
    }
    return null;
  }
  function milestoneOf(name, family) { var m = matchRule(name, family); return m ? m.key : null; }

  function familyOf(project, tasks) {
    if (project && FAMILY_RULES[project.family]) return project.family;
    var best = 'MKT', score = 0;
    ['FL', 'NJ', 'MKT'].forEach(function (f) {
      var keys = {};
      (tasks || []).forEach(function (t) { var m = matchRule(t.name, f); if (m && m.key !== 'groundbreaking') keys[m.key] = 1; });
      var n = Object.keys(keys).length;
      if (n > score) { score = n; best = f; }
    });
    return best;
  }

  function batchDays(tasks, tz) {
    var count = {};
    (tasks || []).forEach(function (t) {
      if (!t.completedAt) return;
      var d = localDay(t.completedAt, tz);
      count[d] = (count[d] || 0) + 1;
    });
    return Object.keys(count).filter(function (d) { return count[d] >= BATCH_TICKS; }).sort();
  }

  /* D64: the suggested "happened" date of one ticked task */
  function tickDate(t, batch, tz) {
    var ticked = localDay(t.completedAt, tz), due = dayOf(t.dueOn);
    if (batch.indexOf(ticked) !== -1) {
      if (!due) return { date: null, approx: true, rule: 'batch' };
      if (ticked < due) return { early: true, ticked: ticked };
      return { date: due, approx: false, rule: 'batch' };
    }
    if (due && days(due, ticked) > LATE_DAYS) return { date: due, approx: true, rule: 'late' };
    return { date: ticked, approx: false, rule: 'tick' };
  }

  function slipsOf(tasks, extraHistory) {
    var out = {};
    tasks.forEach(function (t) {
      var hist = (t.history || []).concat((extraHistory && extraHistory[t.gid]) || []);
      var mv = hist.filter(function (h) { return h.type === 'due' && h.from && h.to && h.from !== h.to; })
        .sort(function (a, b) { return a.at < b.at ? -1 : a.at > b.at ? 1 : 0; });
      if (mv.length) out[t.gid] = { count: mv.length, days: days(dayOf(mv[0].from), dayOf(mv[mv.length - 1].to)) };
    });
    return out;
  }

  /* the one Buy Side task that is the land's purchase, never a client buying a home there: no unit or house in its name, closed
     before the building work began, and before a house we built there (it has been in TJ New Dev) was in contract. Of several, the earliest */
  function landOf(lands, houses, began, now, tz) {
    var signed = (houses || []).filter(function (h) {
      return (h.history || []).some(function (e) { return e && (norm(e.from) === 'tj new dev' || norm(e.to) === 'tj new dev'); });
    }).map(function (h) { var d = datesOf(h, h.history || [], now, { tz: tz }), c = d.contractOn || d.closedOn; return c && c.on; });
    var before = signed.concat(began || []).filter(Boolean).sort()[0];
    return (lands || []).map(function (l) { return { gid: l.gid, name: l.name, side: field(l, 'Deal Side'), on: dayOf(field(l, '🗓️ Closing Date')) }; }).filter(function (l) {
      var a = addr().splitName(l.name);
      return l.on && String(l.side || '').trim().toLowerCase() === 'buy side' && (!a.unit || /^lot\b/i.test(a.unit)) && !a.house && !(before && l.on >= before);
    }).sort(function (x, y) { return x.on < y.on ? -1 : x.on > y.on ? 1 : 0; })[0] || null;
  }

  function devHints(project, tasks, extras, today) {
    var ex = extras || {}, tz = ex.tz || TZ, now = todayOf(today, tz);
    var list = tasks || [], pname = (project && project.name) || 'project';
    var family = familyOf(project, list);
    var batch = batchDays(list, tz);
    var hints = [], early = [];
    var hint = function (key, date, approx, rule, source, gid) {
      if (date && date > now) return;
      hints.push({ key: key, date: date, approx: approx, rule: rule, source: source, asanaGid: gid || null });
    };

    // the 🚧 project's own tasks: one task per milestone, the best-ranked name
    var rep = {}, mapped = {};
    list.forEach(function (t) {
      var m = matchRule(t.name, family);
      if (!m) return;
      mapped[t.gid] = m.key;
      if (!rep[m.key] || m.rank < rep[m.key].rank) rep[m.key] = { rank: m.rank, task: t };
    });
    list.forEach(function (t) {
      if (!t.completed || !t.completedAt) return;
      var d = tickDate(t, batch, tz);
      if (d.early) early.push({ gid: t.gid, key: mapped[t.gid] || null, name: t.name, dueOn: dayOf(t.dueOn), tickedOn: d.ticked });
    });
    // the ground was broken: its own step was ticked ahead of its day in a batch, that day has gone by, and the tick still stands. The schedule says done,
    // so the milestone does too, on the day it was due (about: nobody wrote the real one down)
    var g = rep.groundbreaking && rep.groundbreaking.task, gEarly = g && early.filter(function (e) { return e.gid === g.gid && e.dueOn < now; })[0];
    if (gEarly) {
      early.splice(early.indexOf(gEarly), 1);
      hint('groundbreaking', gEarly.dueOn, true, 'passed', 'Asana: ' + pname + ', ' + g.name, g.gid);
    }
    Object.keys(rep).forEach(function (key) {
      var t = rep[key].task;
      if (!t.completed || !t.completedAt) return;
      var d = tickDate(t, batch, tz);
      if (!d.early) hint(key, d.date, d.approx, d.rule, 'Asana: ' + pname + ', ' + t.name, t.gid);
    });

    // the NJ Listings house row and the land row (D65)
    (ex.houses || []).forEach(function (h) {
      var dd = datesOf(h, h.history || [], now, { tz: tz }), src = 'Asana: house row ' + h.name;
      if (dd.exclusiveOn) hint('listingAgreement', dd.exclusiveOn.on, false, 'house', src, h.gid);
      if (dd.listedOn) hint('listedUnits', dd.listedOn.on, false, 'house', src, h.gid);
      var cs = dd.contractOn || dd.closedOn;
      if (cs) hint('contractsSales', cs.on, false, 'house', src, h.gid);
    });
    // the day work began or ended: what a person or Elliman says (ex.began: null for one turned down) comes before Asana's own step
    var said = ex.began || {}, began = ['groundbreaking', 'tco'].map(function (k) {
      if (Object.prototype.hasOwnProperty.call(said, k)) return said[k];
      var h = hints.filter(function (x) { return x.key === k && ((ex.dismissed || {})[k] || []).indexOf(x.asanaGid) === -1; })[0];
      return h && h.date;
    });
    var bought = landOf(ex.lands, ex.houses, began, now, tz);
    if (bought) hint('landClosed', bought.on, false, 'land', 'Asana: the land purchase\'s closing date', bought.gid);
    // loose tasks the caller already matched to this development
    (ex.loose || []).forEach(function (l) {
      if (!l.completedAt) return;
      var n = norm(l.name);
      for (var i = 0; i < LOOSE_RULES.length; i++) {
        if (LOOSE_RULES[i][1].test(n)) { hint(LOOSE_RULES[i][0], localDay(l.completedAt, tz), false, 'loose', 'Asana: ' + l.name, l.gid); break; }
      }
    });
    hints.sort(function (a, b) { return MILESTONES.indexOf(a.key) - MILESTONES.indexOf(b.key); });

    // the build-phase tasks with no milestone of their own are the construction
    list.filter(function (t) {
      return /construction/i.test(t.section || '') && !mapped[t.gid] && !/video/i.test(t.name);
    }).forEach(function (t) { mapped[t.gid] = mapped[t.gid] || 'construction'; });

    // next: the earliest open milestone task by due date; a task ticked ahead
    // of its date on a batch day hasn't happened yet (D64), so it counts as open
    var next = null, earlyGid = {};
    early.forEach(function (e) { earlyGid[e.gid] = true; });
    list.forEach(function (t) {
      if ((t.completed && !earlyGid[t.gid]) || !mapped[t.gid] || !t.dueOn) return;
      var due = dayOf(t.dueOn);
      if (!next || due < next.dueOn) next = { key: mapped[t.gid], name: t.name, dueOn: due };
    });

    return { family: family, hints: hints, early: early, next: next, slips: slipsOf(list, ex.history), mapped: mapped };
  }

  return { stageOf: stageOf, isGvcListing: isGvcListing, isClientSide: isClientSide, isBuySide: isBuySide, boughtFromUs: boughtFromUs, maybeOurs: maybeOurs, factsOf: factsOf, datesOf: datesOf, dealEnded: dealEnded, DEAL_KEYS: DEAL_KEYS, soldBefore: soldBefore, DATE_FIELDS: DATE_FIELDS, agentsOf: agentsOf, pointPersonOf: pointPersonOf, samePointPerson: samePointPerson,
    checklistOf: checklistOf, devHints: devHints, batchDays: batchDays, milestoneOf: milestoneOf, familyOf: familyOf,
    localDay: localDay, offMarketMove: offMarketMove, MILESTONES: MILESTONES, FAMILY_RULES: FAMILY_RULES,
    // R3: the stage table and its key maker, for stage-moves.js's readers (the move table holds no copy of either)
    norm: norm, STAGES: STAGES };
});
