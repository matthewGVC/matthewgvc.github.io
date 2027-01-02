/* ============================================================
   WORKSPACE DATA — database rows → what the /workspace/ pages draw.

     buildJobs({ properties, pitches, devProjects, changes, documents }, today, { archived, agentName })
       → Job[]: one per listing (with a stage), open pitch and development.
         A won pitch folds into its listing (its date shows as pitchedOn).
         Library rows without a stage (old tool saves) stay off; Archived
         jobs only when asked. agentName(id) → name (default: roster.js's
         GVC_AGENT when the page loaded it). A development that is one house
         (dev_projects.house_listing_id, D141) is one job: its house listing
         folds into it, bringing its errors (each still the listing's own,
         owner { id, table }), agents and price.
         A development whose number of homes is known (homesOf, D169) keeps each home once: a home at Prep in TJ New Dev folds into it
         (job.homes [{ id, n, name, href, asanaUrl, market, stage, agentIds, suggestedAgentIds }], one for each), any other is a listing with ownListing true,
         and homesListed says every home is a listing. onceEach(all, list) then leaves that development out of a list.
         A listing Job has closed (stage Sold, Rented or Off market: the stage itself stays
         Asana's, so a closed deal comes back when Asana moves the task back; not the name
         `archived`, which a development Job already uses), archivedWhy (closed or Archived:
         "Sold 2025", "Rented 2024", "Off market", "Pitch lost", "Archived by hand", "Sold on
         Elliman", "Archived"; a development archived by hand too), closePrice, closeDate,
         propertyType and closedOn (the Closing milestone, else closeDate). rows.stageMoves
         [{ property_id, new_value, at }] is the stage moves the Overview reads beyond its
         change window: only the year of "Sold 2025" and movedOn use it.
         opts.requests [{ property_id, tool, status }] (piece_requests the helper hasn't finished) gives
         each listing Job requests (its waiting or working ones), soldCard (a postcard-sold record
         exists) and history (core.history: an imported past deal, which gets no Drive or Elliman
         flag and whose price is Elliman's close price or nothing, never Asana's). archivedWork(jobs, today) is the
         to-do lines an archived deal still earns (decision 28).
         isArchived(row) is true for stage Archived, Sold, Rented or Off market: what "Show
         archived" lists. buildJobs' own default leaves out only stage Archived, so the Errors
         page and the weekly report still see closed deals.
         A listing row also has placeId, side ('list', or 'buy' for our own
         purchase) and createdAt. A Lead is a listing row at stage Pitch: it is
         type 'pitch' with fromDeal true, opens by ?listing=, and its pitchedOn
         is milestones.pitchedOn. A purchase gets no flags, no archive task and
         no DE badge; the lists leave it out.
         Every job also has:
           dates      [{ key, label, on, planned }]  deal dates from
                      properties.milestones, date order; planned = after today (S7)
           done       { stage: day } the stage track's dates: Asana's deal date for
                      the stage (listedOn, contractOn, closedOn, offMarketOn...) when
                      done, else the day the change log first moved it there; the
                      timeline bars start on the same days
           match      the stored Match result minus what was dismissed at
                      its current values; mismatches = its length
           asanaUrl   the task's Asana link (https only) or null
           agents     confirmed agent names, else the ones Asana suggests
           stale      what the job's pieces have fallen behind on, lower case ['price',
                      'agents'], each word once, from documents (GVC_STALE; no Drive
                      here, so photo dates aren't judged); [] when all are fresh or none made
           stalePieces  [{ tool, label, words }] each stale piece (Slice 5: brochure,
                      postcards, seller package, the pitch's map, as well as the showsheet)
         and a development: next { key, label, on, overdue } | null,
         slips (times a milestone was re-dated, D67), progress { done, total }
         (confirmed milestones of D66's 18), work { done, total } | null (every step of its Asana schedule, as its own page counts them),
         hints (Asana suggestions waiting for Matt, S13).
     overviewStats(jobs)             → { live, contract, toLink, total, mismatches }
     taskFlags(jobs)                 → [{ job, href, text, market }]  (no "won or lost?", D32)
     recentChanges(changes, jobs, n) → [{ job, href, title, when, kind }]
     changeTitle(change, nameOf?) → the change in words (stage, price, agents, photo picks,
                           facts by label, milestones, floorplan versions, notes), always
                           with the value: "MLS number set to 123456", "Exclusive date set
                           to May 27", "DE stage moved to In contract". DE's 0 sq ft or
                           0 baths reads as blank (GVC_FACTS.deBlank, Match's M4 rule).
     alsoRent(row, rentals, now?) → { rent, status, href, active, onRental } | null: a home for sale that Elliman lists as a rental too.
                           `row` is a listing row or its Job; `rentals` the de_listings rows read with alsoRentPath(propertyId?). Null unless
                           the row mayAlsoRent (our own sale, still open) and Elliman's rental of it, not marked "Not ours", was seen in the
                           last 7 days and is Active, under contract or Pending. status is Elliman's word; active: it is still for rent;
                           onRental: in a deal, and Asana's Sale/Rent is For Rent, so the offer or contract is the rental's and the
                           sale is still open: 'offer' | 'contract' | null (Matt, 2026-12-22; a row's `asana`, a Job's `saleRent`)
     alsoRentWord(row, rentals) → 'The offer is on the rental' or 'The contract is on the rental', else 'Also for rent' while that rental is
                           active, else '' (the lists and the search)
     postsOf(rows)        → { posted, coming } a job's social posts (asana_tasks kind 'post'),
                           newest first; "Did Not Post" left out
     fieldLabel(field)    → a field's name in words, from one map: the facts list's labels
                           (job-facts.js FIELDS), the deal dates (DATE_LABEL, asana-map.js
                           datesOf's keys), a few sync fields, else the name humanised
                           ("someNewField" → "Some new field"); never the raw name
     syncHealth(lastDeRun, now)      → { state: 'ok'|'amber'|'red'|'never', text, why }   36 h
     runReason(errors)               → why a failed run failed: the real failure among everything the run stored, never an ordinary note stored
                                       before it; null when nothing was stored. The desktop app asks it too
     asanaHealth(lastAsanaRun, now)  → the same for Asana, amber after 6 h
     matchByJob(jobs, drift, loose?) → [{ kind: 'job', job, href, id, table, who, items }, …,
                           { kind: 'loose', items }, { kind: 'roster', items }]   the Errors
                           page (Matt, 10-29): one group per job, the jobs with the most errors
                           first; each item { job, href, id, table, code, key, text, since,
                           asanaUrl, paste, deUrl, fixAt, who } says where to fix it (Asana, DE,
                           Drive, Matt) and who Asana names. loose = looseMatch(...) lines, which
                           belong to no job; roster = drift.
     looseMatch({ deListings, asanaRun, ignoredGids, linkedGids, linkedDeIds, claims, devStreets, sameStreet, sameTown, listings, nameOf, canAsk, answers }, GVC_MATCH) → [{ fixAt, who, item }]
                          devStreets [{ street, slug, town? }] (GVC_DEV_ADDRESSES.streets(devs); a town is compared by sameTown, GVC_PLACES.sameTown): a DE listing at a
                          development's street is its unit, never a line; sameStreet (GVC_ADDR.sameStreet)
                          compares, else the streets must match apart from case, dots and spacing
                          claims { DE id: job name }: a DE line a job's M19 ("probably the same
                          listing") names says which job, and keeps its Link / Not ours
                           de_listings rows GVC-listed on DE with no job (M2 "On DE, not
                           in Asana", through GVC_MATCH.checkDeListing; ignored rows and
                           the DE ids a job already holds, linkedDeIds, left out) and the tasks the last Asana sync couldn't link
                           (asanaRun.totals.unlinked, minus ignoredGids and the gids a
                           job has been linked to by hand since, linkedGids). A Buy Side task
                           that could be our own purchase is asked about only with canAsk (item.own;
                           answers: { gid: ours } already given), and a listing held by a buyer's or
                           a tenant's task is named by our listing (listings, nameOf).
                           Each item has link, what "Link to a job" works on (tune-up A):
                             { type: 'de', id, kind, market, street, unit }   street, unit
                               and market (from DE's state) once the DE sync keeps the
                               address, else null
                             { type: 'asana', gid, name, market }
     chipOf(stage)        → the chip class for a stage ('live', 'contract', 'sold', 'off', else 'pre')
     offReason(asana)     → why a listing is off the market: the reason the workspace stored (asana.offWhy) while the section is the
                            Graveyard, else Asana's status: 'lost' | 'withdrawn' | 'paused' | null (R3, R3b)
     offFrom(asana)       → the stage a listing was taken off the market from, 'Prep' or 'Live', kept beside the reason (asana.offFrom) and
                            read only while the section is the Graveyard; else null (R3c)
     stageWord(stage, kind, asana?) → the stage as shown (a rental's lease words); with `asana`, Off market says why
     isBuilding(dev)      → a development of units, not houses
     droppedOn(row, dev)  → the day Elliman was last seen showing a building's unit it has dropped, else null (`dev`: its development's row)
     stageShown(job, asana?) → stageWord for a job's own page: a Live unit Elliman has dropped (job.goneSince) is 'Not on Elliman', never Active
     Off market (D88): a listing taken off the market is a job like any other;
     its steps are the stages it reached (from its deal dates and stage moves)
     then Off market, its chip and timeline bar are 'off', it is neither live nor
     in contract on the overview, and it is never asked to match DE.
     fmtDay('2026-10-12') → 'Oct 12'; money(4500000) → '$4,500,000'

   Pure: no fetch, no DOM. Loads in the browser (window.GVC_WS) and in Node.
   buildJobs needs places.js (GVC_PLACES.ellimanOnly): loaded by the page, required in Node.
   ============================================================ */
(function (global, factory) {
  'use strict';
  var api = factory(global);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else global.GVC_WS = api;
})(typeof window !== 'undefined' ? window : globalThis, function (global) {
  'use strict';

  /* listing rows (S6); a pitch is its own row type, shown first on a listing's steps */
  // the stored stage is Live (Asana's Active); words.js shows it as Active, and keyDate says Active since at source
  var STAGES = ['Prep', 'Live', 'Accepted offer', 'In contract', 'Sold', 'Rented', 'Off market', 'Archived'];
  /* closed: the deal ended in Asana or on Elliman. A view, not a stage move: the stage stays as Asana has it */
  var CLOSED = ['Sold', 'Rented', 'Off market'];   // units.js asks isArchived for a house's closed test; its own words and order for Elliman unit statuses stay there on purpose
  /* the stages where the listing is on Elliman, so it should be matched to its Elliman listing (an accepted offer is still a live
     listing): the sync badge goes red and the "Match DE" task is raised for the same stages, from this one list */
  var DE_EXPECTED = ['Live', 'Accepted offer', 'In contract', 'Sold', 'Rented'];
  /* archived: listed only under "Show archived". The stage Archived (Matt's hand archive, a lost pitch, an
     Elliman-only unit sold on Elliman) or a closed deal */
  function isArchived(row) { var s = row && row.stage; return s === 'Archived' || CLOSED.indexOf(s) !== -1; }
  /* D66's 18 development milestones (asana-map.js MILESTONES), with their names */
  var DEV_MS = [['agreement', 'Agreement'], ['landClosed', 'Land closed'], ['architecturals', 'Architecturals'], ['permits', 'Permits / zoning'],
    ['renders', 'Renders'], ['finishes', 'Finishes'], ['floorplans', 'Floorplans'], ['branding', 'Branding'], ['listingAgreement', 'Listing agreement'],
    ['websiteLive', 'Website live'], ['groundbreaking', 'Groundbreaking'], ['launchEvent', 'Launch event'], ['showingAssets', 'Showing assets ready'],
    ['listedUnits', 'Listed units'], ['construction', 'Construction'], ['tco', 'TCO / CO'], ['contractsSales', 'Contracts & sales'], ['closedOut', 'Closed out']];
  var DEV_KEYS = DEV_MS.map(function (m) { return m[0]; });
  var DEV_LABEL = {}; DEV_MS.forEach(function (m) { DEV_LABEL[m[0]] = m[1]; });
  /* deal dates (asana-map.js datesOf): [done label, planned label] */
  var DATE_LABEL = {
    pitchedOn: ['Pitched', 'Pitch'], exclusiveOn: ['Exclusive', 'Exclusive'], estListingOn: ['Est. listing', 'Est. listing'],
    listedOn: ['Listed', 'Listing'], acceptedOfferOn: ['Accepted offer', 'Accepted offer'], contractOn: ['Contract signed', 'Contract'],
    boardPackageOn: ['Board package', 'Board package'], boardInterviewOn: ['Board interview', 'Board interview'], boardApprovedOn: ['Board approved', 'Board approval'],
    ccOn: ['Contract closing', 'Contract closing'], closedOn: ['Closed', 'Closed (date ahead)'], exclusiveExpiresOn: ['Exclusive expired', 'Exclusive expires'], offMarketOn: ['Off market', 'Off market']
  };
  // a rental's own words for three of them, as its stages say (RENT_WORD)
  var RENT_DATE = { acceptedOfferOn: ['Application accepted', 'Application accepted'], contractOn: ['Lease signed', 'Lease signing'], closedOn: ['Rented', 'Rented (date ahead)'] };
  function dateLabel(k, ahead, kind) { return ((kind === 'rental' && RENT_DATE[k]) || DATE_LABEL[k])[ahead ? 1 : 0]; }
  var PIECE_LABEL = { floorplan: 'Floorplan', showsheet: 'Showsheet', photos: 'Photos', brochure: 'Brochure' };
  var FIX = ['Asana', 'DE', 'Drive', 'Matt'];
  var MK = typeof module === 'object' && module.exports && typeof require === 'function' ? require('./markets.js') : (typeof window !== 'undefined' ? window : globalThis).GVC_MARKETS;   // what differs by market (markets.js)
  function WD() { return typeof module === 'object' && module.exports && typeof require === 'function' ? require('./words.js') : window.GVC_WORDS; }   // the one writer of dates

  function ymd(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  /* a timestamp's day in New York, the team's day on every device (a 9:30 pm change there
     is that day, not the next UTC day); a plain date is left as it is */
  function day(s) {
    if (!s) return null;
    s = String(s);
    return s.indexOf('T') === -1 ? s.slice(0, 10) : MK.nyDay(s);
  }
  function today(now) { return MK.nyDay(now); }   // New York's too: "late" and "today" are the same for everyone
  function mondayOf(s) { var d = new Date(day(s) + 'T12:00:00'); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return ymd(d); }
  // a date outside this year says its year, so last December never reads as coming up (overhaul 1b)
  function fmtDay(s) {
    if (!s) return '';
    var d = new Date(day(s) + 'T12:00:00');
    return WD().date(d, { year: String(d.getFullYear()) !== today().slice(0, 4) });
  }
  function fmtDayYear(s) { if (!s) return ''; var d = new Date(day(s) + 'T12:00:00'); return WD().date(d, { year: true }); }
  // on the reader's own clock: for when something synced or changed, never for an appointment (apptOf)
  function fmtWhen(iso) {
    var d = new Date(iso), h = d.getHours(), m = d.getMinutes();
    return WD().date(d, { weekday: true }) + ', ' + (h % 12 || 12) + ':' + (m < 10 ? '0' : '') + m + (h < 12 ? ' AM' : ' PM');   // 12-hour, AM / PM
  }
  /* a showing or an open house: its day and time where the home is, whatever clock the reader's device is on, said as the Calendar says it
     (calendar-page.js when): { day: '2026-12-29', at: '5:30 PM ET' }, at '' for an all-day one */
  var APPT = {};   // one formatter a zone: making one costs far more than using it
  function apptOf(e) {
    var zone = MK.timeZone(e.market), f = APPT[zone] || (APPT[zone] = [new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }),
      new Intl.DateTimeFormat('en-US', { timeZone: zone, hour: 'numeric', minute: '2-digit' })]), d = new Date(e.starts_at);
    return { day: f[0].format(d), at: e.all_day ? '' : f[1].format(d).replace(/\u202f/g, ' ') + ' ' + MK.zoneLabel(e.market) };
  }
  var DOLLARS = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });   // made once: toLocaleString makes one each call, and the Overview calls it thousands of times
  function money(n) { return n == null || n === '' || isNaN(n) ? '' : '$' + DOLLARS.format(Number(n)); }
  function same(a, b) { return JSON.stringify(a === undefined ? null : a) === JSON.stringify(b === undefined ? null : b); }
  function web(u) { return typeof u === 'string' && /^https:\/\//.test(u) ? u : null; }

  /* DE writes addresses in capitals ("555 W 59TH ST"); make them readable,
     leave anything already mixed-case as typed */
  function readable(s) {
    s = String(s || '').trim();
    if (/[a-z]/.test(s)) return s;
    return s.split(/\s+/).map(function (w) {
      if (/^\d/.test(w)) return w.toLowerCase();
      if (w.length === 1) return w;
      return w.charAt(0) + w.slice(1).toLowerCase();
    }).join(' ');
  }

  /* a job's name: its Asana task's name (the label the sync keeps, decision 12) when it has a task,
     an Elliman-only unit's rule name; else the address as it reads */
  function nameOf(p, au) {
    if (p.label && (p.asana_gid || placesApi().ellimanOnly(p))) return p.label;
    return au.address ? readable(au.address) + (au.unit ? ' ' + au.unit : '') : (p.label || 'Untitled listing');
  }

  /* the unit, also when an old library row keeps it inside the address line */
  function addrUnit(core) {
    core = core || {};
    var a = String(core.address || '').trim(), u = String(core.unit || '').trim();
    if (!u) { var c = a.lastIndexOf(','); if (c !== -1) { u = a.slice(c + 1).trim().replace(/^residence\s+/i, ''); a = a.slice(0, c).trim(); } }
    // the address may name the unit too ("1050 Fifth Avenue, Apt. 2E" with unit 2E): drop it there, so it shows once
    else {
      var esc = u.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      a = a.replace(new RegExp('[,\\s]+(?:(?:apt|apartment|unit|residence|ph)\\.?\\s*)?#?\\s*' + esc + '$', 'i'), '').trim();
    }
    return { address: a, unit: u };
  }

  var BAR = { Pitch: 'pitch', Prep: 'won', Live: 'live', 'Accepted offer': 'contract', 'In contract': 'contract', Sold: 'sold', Rented: 'sold', 'Off market': 'off' };
  var CHIP = { Live: 'live', 'Accepted offer': 'contract', 'In contract': 'contract', Sold: 'sold', Rented: 'sold', 'Off market': 'off' };
  function chipOf(stage) { return CHIP[stage] || 'pre'; }

  /* a listing's steps: the pitch, Prep → In contract, then Sold or Rented;
     Archived only when the job is there, after the stages it is known to have reached
     and no other: one archived from Prep never reads as sold. Off market: the pitch, Prep, the
     stages it reached (a done deal date or a stage move says so), then Off
     market, so a listing taken off in Prep never reads as sold (D88). */
  var REACHED = [['Live', 'listedOn'], ['Accepted offer', 'acceptedOfferOn'], ['In contract', 'contractOn']];
  /* a rental's stages in lease words, for showing only: the stage itself stays Asana's (overhaul 6, D132) */
  var RENT_WORD = { 'Accepted offer': 'Application accepted', 'In contract': 'Lease signed' };
  /* why a listing is off the market (R3 and R3b, D158 and D164). Asana's statuses Graveyard, Listing Removed and TOTM all become
     the one stage Off market (asana-map.js), and Asana cannot hold the reason, so when someone says it here the desktop app keeps
     the word on the listing (asana.offWhy: lost, withdrawn or paused, written before the task is moved into the Graveyard).
     THE WORKSPACE'S STORED WORD WINS while it exists (and the section is the Graveyard, and it is one of the three words); Asana's
     status word is used only when there is none, which is a listing someone moved in Asana by hand:
     'lost' (Graveyard), 'withdrawn' (Listing Removed), 'paused' (TOTM); with no status, a Graveyard section is 'lost'; else null.
     (After a move made here Asana's status reads Graveyard for all three reasons, so without the stored word each would read lost.) */
  var OFF_WHY = ['lost', 'withdrawn', 'paused'];
  var WHY_SAY = { paused: 'for now' };   // how a reason reads after "Off market · " (lost and withdrawn read as they are stored)
  function offReason(asana) {
    var sec = String((asana && asana.section) || '').toLowerCase();
    var kept = asana && asana.offWhy;
    var st = String((asana && asana.status) || '').toLowerCase();
    // Asana's own TOTM beats a stored word: a move made here always leaves the status reading Graveyard, so TOTM on a Graveyard
    // task means a person set it by hand in Asana after the move, and that is newer than the word stored here
    if (typeof kept === 'string' && OFF_WHY.indexOf(kept) !== -1 && sec.indexOf('graveyard') !== -1) return st.indexOf('totm') !== -1 ? 'paused' : kept;
    if (st.indexOf('graveyard') !== -1) return 'lost';
    if (st.indexOf('listing removed') !== -1) return 'withdrawn';
    if (st.indexOf('totm') !== -1) return 'paused';
    if (!st.trim() && sec.indexOf('graveyard') !== -1) return 'lost';
    return null;
  }
  /* the stage a listing was taken off the market from (R3c, D165), for Bring it back's "(where it was)": the desktop app stores it beside the
     reason (asana.offFrom, Prep or Live). Read under the same guard as the reason: only while the section is the Graveyard. A listing taken off
     before R3c, or by hand in Asana, has none: null, and the person chooses. */
  function offFrom(asana) {
    var sec = String((asana && asana.section) || '').toLowerCase(), from = asana && asana.offFrom;
    return (from === 'Prep' || from === 'Live') && sec.indexOf('graveyard') !== -1 ? from : null;
  }
  /* the third argument is optional, the listing's `asana` object: with it an Off market stage says why ("Off market · lost").
     Only the job page passes it; every other caller gets the plain word, as before. */
  function stageWord(stage, kind, asana) {
    if (kind === 'rental' && RENT_WORD[stage]) return RENT_WORD[stage];
    var why = stage === 'Off market' && asana ? offReason(asana) : null;
    return why ? stage + ' · ' + (WHY_SAY[why] || why) : stage;
  }

  function stepsOf(kind, stage, ms, done) {
    if (stage === 'Off market') {
      var last = -1;
      REACHED.forEach(function (r, i) { if ((done && done[r[0]]) || (ms && ms[r[1]] && ms[r[1]].on && !ms[r[1]].planned)) last = i; });
      return ['Pitch', 'Prep'].concat(REACHED.slice(0, last + 1).map(function (r) { return r[0]; }), ['Off market']);
    }
    var s = ['Pitch', 'Prep', 'Live', 'Accepted offer', 'In contract', kind === 'rental' || stage === 'Rented' ? 'Rented' : 'Sold'];
    if (stage === 'Archived') {
      var far = 0, been = function (k) { var r = REACHED.filter(function (x) { return x[0] === k; })[0], m = r ? (ms || {})[r[1]] : k === s[5] ? (ms || {}).closedOn : null; return !!((done && done[k]) || (m && m.on && !m.planned)); };
      s.forEach(function (k, i) { if (been(k)) far = i; });
      return s.slice(0, far + 1).concat(stage);
    }
    return s;
  }

  /* the stage track's dates: Asana's deal date for a stage (Listed, Contract signed,
     Off market...) wins over the day the workspace first logged the move, which is
     often just the day the job arrived. Only done dates (not planned, not after
     today), and only for the job's stage and the stages before it. */
  var STAGE_DATE = { Live: 'listedOn', 'Accepted offer': 'acceptedOfferOn', 'In contract': 'contractOn', Sold: 'closedOn', Rented: 'closedOn', 'Off market': 'offMarketOn' };
  function stageDates(stage, ms, today, done) {
    ms = ms || {};
    var at = STAGES.indexOf(stage);
    Object.keys(STAGE_DATE).forEach(function (s) {
      var m = ms[STAGE_DATE[s]], on = m && m.on ? day(m.on) : null;
      if (!on || m.planned || on > today || STAGES.indexOf(s) > at) return;
      if (s === 'Rented' && stage !== 'Rented') return;
      if (s === 'Sold' && stage === 'Rented') return;
      done[s] = on;
    });
    return done;
  }

  /* as match-check.js backOn: an ended exclusive answered while off Elliman stays answered once Elliman shows it again */
  function backOn(m, was) { var v = m.values; return m.code === 'M9' && !!v && !!was && !!was.lastSeen && !v.lastSeen && was.exclusiveExpiresOn === v.exclusiveExpiresOn; }
  /* the stored Match result minus what was dismissed at its current values */
  function activeMatch(m) {
    m = m || {};
    var d = m.dismissed || {};
    return (m.list || []).filter(function (x) { var k = d[x.key || x.code]; return !(k && (same(k.values, x.values) || backOn(x, k.values))); });
  }

  /* the day a development's unit left Elliman (the recorded last-seen day on M44, or on M9 when its exclusive has ended too; match-check.js writes them only from a fresh read), dismissed or not, else null */
  function goneSinceOf(m) { var x = ((m || {}).list || []).filter(function (l) { return (l.code === 'M44' || l.code === 'M9') && l.values && l.values.lastSeen; })[0]; return x ? day(x.values.lastSeen) : null; }
  /* a building's unit only: a house development's homes are listings of their own, whose stage is Asana's */
  function isBuilding(d) { return !!d && !homesOf(d) && !d.house_listing_id; }
  function droppedOn(p, d) { return p && p.side !== 'buy' && isBuilding(d) ? goneSinceOf(p.match) : null; }
  function goneNow(j) { return !!(j && j.goneSince && j.stage === 'Live'); }
  function stageShown(j, asana) { return goneNow(j) ? 'Not on Elliman' : stageWord(j.stage, j.kind, asana); }
  /* the day a listing whose exclusive has ended left Elliman (M9's lastSeen), dismissed or not, else null */
  function offSinceOf(m) { var x = ((m || {}).list || []).filter(function (l) { return l.code === 'M9' && l.values && l.values.lastSeen; })[0]; return x ? day(x.values.lastSeen) : null; }

  /* the deal dates left over from a deal that is no longer on, as { key: 1 }, or 2 where nothing says which deal it is. Asana keeps them when a deal falls through, so an active listing
     would read "Contract closing Dec 15". With no deal on, every one is left over, unless an offer or a contract is dated after the day the listing
     came back (since, asana.statusSince): then a new deal is being put in and its stage is a step behind. At Accepted offer, a contract signed
     before this offer was the last deal's, and so are the closing and board days up to this offer. A later one may be either's (2): it is listed as one to check, never as a plan. A
     closing day from before the listing came back (since) is the earlier sale's. One closed keeps them all.
     Where Asana's history has when a date was typed (`old` on it, asana-map.js datesOf), that decides, in every market: true is the last deal's, false is this one's,
     even on the same day. While this deal's own first date (the offer's, or the contract's once signed) is an old one too, either the same deal is back or nobody
     has changed it yet, so each old one is 2. */
  var DEAL_DATES = ['acceptedOfferOn', 'contractOn', 'boardPackageOn', 'boardInterviewOn', 'boardApprovedOn', 'ccOn'];
  function leftOver(stage, ms, since) {
    var out = {}, at = function (k) { var m = (ms || {})[k]; return day(typeof m === 'string' ? m : m && m.on) || ''; };
    var ao = at('acceptedOfferOn'), cs = at('contractOn'), from = day(since) || '', gone = [];
    if (stage === 'Accepted offer') { if (ao && cs && cs < ao) gone = DEAL_DATES.slice(1); }
    else if (['Prep', 'Live', 'Off market'].indexOf(stage) !== -1 && !(from && stage !== 'Off market' && (ao >= from || cs >= from))) gone = DEAL_DATES;
    if (from && at('closedOn') && at('closedOn') <= from && ['Prep', 'Live', 'Accepted offer', 'In contract', 'Off market'].indexOf(stage) !== -1) gone = gone.concat('closedOn');
    gone.forEach(function (k) { if (at(k)) out[k] = stage === 'Accepted offer' && k !== 'closedOn' && at(k) > ao ? 2 : 1; });
    if (['Prep', 'Live', 'Off market', 'Accepted offer', 'In contract'].indexOf(stage) !== -1) {
      var mark = function (k) { var m = (ms || {})[k]; return m && typeof m === 'object' && at(k) ? m.old : undefined; }, own = mark(stage === 'Accepted offer' ? 'acceptedOfferOn' : stage === 'In contract' ? 'contractOn' : '');
      DEAL_DATES.concat('closedOn').forEach(function (k) {
        if (mark(k) === true) out[k] = own === true && k !== 'closedOn' ? 2 : 1;
        else if (mark(k) === false && stage !== 'Off market' && !(k === 'closedOn' && from && at(k) < from)) delete out[k];   // a closing before it came back is the earlier sale's, whenever it was typed
      });
    }
    return out;
  }
  function oldWord(n) { return n === 2 ? ' (maybe the earlier deal\'s, check Asana)' : n ? ' (earlier deal)' : ''; }
  function datesOf(ms, today, stage, since, kind) {
    ms = ms || {};
    var old = leftOver(stage, ms, since);
    return Object.keys(DATE_LABEL).filter(function (k) { return ms[k] && ms[k].on; }).map(function (k) {
      var on = day(ms[k].on), planned = on > today;
      // a left-over one is still listed, and said to be, but it is never a plan
      return old[k] ? { key: k, label: dateLabel(k, false, kind) + oldWord(old[k]), on: on, planned: false, old: true } : { key: k, label: dateLabel(k, planned, kind), on: on, planned: planned };
    }).sort(function (a, b) { return a.on < b.on ? -1 : a.on > b.on ? 1 : 0; });
  }

  function asanaUrlOf(row) {
    var a = row.asana || {}, gid = row.asana_gid || a.gid;
    return web(a.permalink) || web(a.asanaUrl) || (gid && /^\d+$/.test(String(gid)) ? 'https://app.asana.com/0/' + (/^\d+$/.test(String(a.projectGid || '')) ? a.projectGid : '0') + '/' + gid : null);
  }

  /* S21: the stale check (piece-stale.js: loaded by the page, required in Node) */
  function staleApi() {
    if (global && global.GVC_STALE) return global.GVC_STALE;
    if (typeof module === 'object' && module.exports && typeof require === 'function') return require('./piece-stale.js');
    return null;
  }
  /* which deals are one place (places.js: loaded by the page, required in Node) */
  function placesApi() {
    if (global && global.GVC_PLACES) return global.GVC_PLACES;
    return require('./places.js');
  }
  /* a development's build (dev-build.js: loaded by the page, required in Node) */
  function buildApi() {
    if (global && global.GVC_DEVBUILD) return global.GVC_DEVBUILD;
    if (typeof module === 'object' && module.exports && typeof require === 'function') return require('./dev-build.js');
    return null;
  }
  function msApi() {
    if (global && global.GVC_DEVMS) return global.GVC_DEVMS;
    if (typeof module === 'object' && module.exports && typeof require === 'function') return require('./dev-milestones.js');
    return null;
  }
  /* a live development: not archived, status active (0036; a row read before 0036 has no status and counts as active) */
  function isLiveDev(d) { return !!d && !(d.archived_at || d.archived) && (d.status || 'active') === 'active'; }

  /* ---------- a new development's homes (D169) ----------
     A home shows once: under its development while it is at Prep in Asana's TJ New Dev (or the page read no section), and as a listing of
     its own from In Prep to List on. How many homes a house development is: its own facts say (facts.homes, 1 or 2, written when it is
     started from the form, R12; a small read may name the column `homes`), else HOMES, the ones from before the form. One with neither
     folds only its house_listing_id row, as before. */
  var HOMES = { '304-union-ln': 2, '405-old-bridge-rd': 2, '315-foreman-ave': 2,
    '308-south-st': 1, '366-north-3rd-street': 1, '401-brown-st': 1, '610-agnes': 1, '619-bradley': 1, '806-riverview-drive': 1 };
  function homesOf(d) {
    var n = d && (d.facts && d.facts.homes !== undefined ? d.facts.homes : d.homes);
    return n === 1 || n === 2 ? n : d && Object.prototype.hasOwnProperty.call(HOMES, d.slug) ? HOMES[d.slug] : 0;
  }
  /* which home a row is: 1 when there is one; on a two-home lot the house listing is 1 whatever its unit, "House 2" or "2" is 2, else null */
  function homeNo(d, p) {
    if (homesOf(d) === 1 || p.id === d.house_listing_id) return 1;
    var m = /^(?:house\s+)?(\d+)$/i.exec(addrUnit(p.core).unit || String(p.unit || '').trim());
    return m ? +m[1] : null;
  }
  /* a development's own row; its house listing counts even when that row doesn't name the development */
  function belongs(d, p) { return p.dev_project_id === d.id || (p.id === d.house_listing_id && !p.dev_project_id); }
  /* its Asana task was deleted, merged away or marked a duplicate: from the row, or the column a small read asks for */
  function goneOf(p) { return !!((p.asana && p.asana.gone) || p.gone); }
  function inTjList(p) { var s = (p.asana && p.asana.section) || p.asana_section; return !s || /TJ New Dev/i.test(s); }   // Asana's own name for it starts with an emoji
  var ON_SALE = ['Live', 'Accepted offer', 'In contract'], LISTED = ['Prep', 'Sold', 'Rented'];   // not Off market: that house is still being built
  /* one development homesOf knows: marks its listings' jobs, takes the folded ones out of `jobs` and onto its own */
  function foldHomes(d, props, jobs) {
    var live = isLiveDev(d), total = homesOf(d), rowsOf = {}, folded = [], own = [];
    var dj = jobs.filter(function (j) { return j.type === 'development' && j.id === d.id; })[0];
    props.filter(function (p) { return belongs(d, p) && p.side !== 'buy' && p.stage && p.stage !== 'Archived'; }).forEach(function (p) {
      var i = jobs.map(function (j) { return j.id; }).indexOf(p.id), n = homeNo(d, p), fold = !!dj && live && p.stage === 'Prep' && inTjList(p);
      if (n) (rowsOf[n] = rowsOf[n] || []).push({ id: p.id, stage: p.stage, fold: fold, gone: goneOf(p) });
      if (i === -1) return;
      if (fold) folded.push({ n: n, job: jobs.splice(i, 1)[0] }); else { jobs[i].ownListing = true; own.push(jobs[i]); }
    });
    if (!dj) return;
    // a row whose task is gone says nothing about its house while the house has another row; its own entry in `homes` is marked
    var past = {};
    Object.keys(rowsOf).forEach(function (n) {
      var here = rowsOf[n].filter(function (r) { return !r.gone; });
      if (here.length && here.length < rowsOf[n].length) { rowsOf[n].forEach(function (r) { if (r.gone) past[r.id] = true; }); rowsOf[n] = here; }
    });
    folded.sort(function (a, b) { return (a.n || 99) - (b.n || 99); });
    dj.homes = folded.map(function (f) {
      var h = { id: f.job.id, n: f.n, name: f.job.name, href: f.job.href, asanaUrl: f.job.asanaUrl, market: f.job.market, stage: f.job.stage, agentIds: f.job.agentIds || [], suggestedAgentIds: f.job.suggestedAgentIds || [] };
      if (past[h.id]) h.gone = true;
      return h;
    });
    var has = function (rows, stages) { return rows.some(function (r) { return !r.fold && stages.indexOf(r.stage) !== -1; }); };
    dj.homeRows = []; dj.homesListed = live; var over = live && total > 0;
    for (var k = 1; k <= total; k++) {
      var rows = rowsOf[k] || [];
      dj.homeRows.push(rows.map(function (r) { return r.id; }));
      if (!has(rows, ON_SALE) && (rows.some(function (r) { return r.fold; }) || !has(rows, LISTED))) dj.homesListed = false;
      if (has(rows, ON_SALE.concat('Prep')) || !has(rows, ['Sold', 'Rented'])) over = false;
    }
    dj.homesOver = over && dj.homesListed;   // sold or rented, all of them: nothing is being built, whoever looks
    var takeAgents = function (h) {
      h.agents.forEach(function (a) { if (dj.agents.indexOf(a) === -1) dj.agents.push(a); });
      dj.agentIds = (dj.agentIds || []).concat(h.agentIds.filter(function (a) { return (dj.agentIds || []).indexOf(a) === -1; }));
    };
    folded.forEach(function (f) {
      var h = f.job, first = total > 1 && f.n ? 'House ' + f.n + ': ' : '';
      dj.match = dj.match.concat(h.match.map(function (m) { return Object.assign({}, m, { text: first + m.text, owner: { id: h.id, table: 'properties', name: h.name, asanaUrl: h.asanaUrl } }); }));
      takeAgents(h);
      dj.place = dj.place || h.place; dj.asanaUrl = dj.asanaUrl || h.asanaUrl;
      if (h.id === d.house_listing_id) dj.house = { id: h.id, slug: h.slug, href: h.href };
    });
    own.forEach(takeAgents);   // a home that is a listing now is still on this lot, and so are its agents
    dj.mismatches = dj.match.length;
    if (folded.length === 1) dj.price = dj.price || folded[0].job.price;
  }
  /* a two-home lot's houses, in order: [{ n, id, href }], href the page of each house's listing (the house listing's is the lot's own page).
     One row a house: one whose task isn't gone first, then one still for sale or in prep, then the last one. { open: true } leaves closed
     houses out (an agent may not list them). [] for any other development. What the pages of a lot, and its row on the board, link to */
  function lotHomes(d, props, o) {
    var of = {}, rank = function (p) { return (goneOf(p) ? 0 : 2) + (CLOSED.indexOf(p.stage) === -1 ? 1 : 0); };
    if (homesOf(d) < 2) return [];
    (props || []).forEach(function (p) {
      var n = belongs(d, p) && p.side !== 'buy' && p.stage && p.stage !== 'Archived' && homeNo(d, p);
      if (n && (!of[n] || rank(p) > rank(of[n]) || (rank(p) === rank(of[n]) && CLOSED.indexOf(p.stage) !== -1))) of[n] = p;
    });
    return Object.keys(of).sort().filter(function (n) { return !(o && o.open && CLOSED.indexOf(of[n].stage) !== -1); }).map(function (n) {
      return { n: +n, id: of[n].id, href: of[n].id === d.house_listing_id ? '?dev=' + encodeURIComponent(d.slug) : '?listing=' + encodeURIComponent(of[n].slug) };
    });
  }
  /* `list` without the developments whose every home is a listing among `all`, the jobs this person may see (a person who may not list
     one of them keeps the development, until every home is sold or rented: then there is nothing being built to show) */
  function onceEach(all, list) {
    var seen = {}; (all || []).forEach(function (j) { seen[j.id] = true; });
    return (list || []).filter(function (j) {
      return !(j.type === 'development' && j.homesListed && (j.homesOver || j.homeRows.every(function (ids) { return ids.some(function (id) { return seen[id]; }); })));
    });
  }

  /* one development row → its Job (new developments, 2026-12): the stage is its phase (GVC_DEVMS.stageWord), the
     steps the six phases; next = the earliest open work item (overview.open), else Asana's next milestone, else the
     first open milestone with a date; units from overview.units. Only an active development asks to be linked. */
  /* the photos of a development's open homes, one for sale first: only an open home's has a small copy (helper/de/cover-copies.js). homes = [{ stage, de: { cover } } or { stage, cover }] */
  function coversOf(homes) {
    var n = function (p) { return p.stage === 'Live' ? 0 : 1; };
    return (homes || []).filter(function (p) { return ['Prep', 'Live', 'Accepted offer', 'In contract'].indexOf(p.stage) !== -1 && (p.cover || (p.de && p.de.cover)); })
      .sort(function (a, b) { return n(a) - n(b); }).map(function (p) { return p.cover || p.de.cover; }).filter(function (c, i, all) { return all.indexOf(c) === i; });
  }
  function devJob(d, today) {
    var M = msApi(), ms = d.milestones || {}, flags = [], nm = d.next_milestone || null, ov = d.overview || {}, facts = d.facts || {};
    var status = d.status || 'active';
    var cur = M ? M.currentPhase(d) : -1;
    if (status === 'active' && !d.archived_at) {
      if (d.folder_state === 'unlinked') flags.push({ t: 'Link folder', k: 'link' });
      if (d.folder_state === 'broken') flags.push({ t: 'Relink folder', k: 'relink' });
    }
    var done = function (k) { return !!(ms[k] && ms[k].done && !ms[k].off); };
    var dated = DEV_KEYS.filter(function (k) { return done(k) && ms[k].on; }).map(function (k) { return { d: day(ms[k].on), label: DEV_LABEL[k] }; });
    // an optional step ("Demo/Launch Video (if applicable)") is never what's next
    var open = (ov.open || []).filter(function (x) { return x && x.on && x.label && !/\bif applicable\b/i.test(x.label); });
    var next = null, still = !!d.archived_at || status !== 'active', ahead = open.filter(function (x) { return day(x.on) >= today; })[0];
    // paused, finished or archived: nothing is late there, and a day that has gone isn't what's next
    if (still && open.length) next = ahead ? { key: null, label: String(ahead.label).trim(), on: day(ahead.on) } : null;
    else if (open.length) next = { key: null, label: String(open[0].label).trim(), on: day(open[0].on) };
    else if (nm && nm.key && DEV_LABEL[nm.key] && !done(nm.key)) next = { key: nm.key, label: DEV_LABEL[nm.key], on: nm.dueOn ? day(nm.dueOn) : null };
    else {
      // an entry in progress (no `on`) or turned down is no planned date
      var first = DEV_KEYS.filter(function (k) { return ms[k] && ms[k].on && !ms[k].done && !ms[k].off; })
        .sort(function (a, b) { return ms[a].on < ms[b].on ? -1 : ms[a].on > ms[b].on ? 1 : 0; })[0];
      if (first) next = { key: first, label: DEV_LABEL[first], on: day(ms[first].on) };
    }
    if (M && !M.canBeLate(d) && next && next.on && next.on < today) next = null;
    if (next) next.overdue = !!(next.on && next.on < today);
    var slips = 0;
    Object.keys((nm && nm.slips) || {}).forEach(function (g) { slips += +(nm.slips[g] && nm.slips[g].count) || 0; });
    // stored JSON may hold the counts as text: numbers before anything is drawn or divided
    var wTotal = ov.steps ? Number(ov.steps.total) : 0;
    var work = wTotal > 0 ? { done: Number(ov.steps.done) || 0, total: wTotal } : null;
    var match = activeMatch(d.match);
    // the build phase Asana's schedule is in goes in the hover (the job page reads schedule; the lists leave it out)
    var B = buildApi(), ph = B && d.schedule ? B.currentPhase(d.schedule) : null;
    var phaseNow = ph ? (ph.section ? B.sectionLabel(ph.section) + ': ' + ph.name : ph.name) : null;
    // the completion: what the workspace holds; with none, the certificate of occupancy date Asana has open (D169)
    var tco = !facts.completion && !done('tco') ? day((ov.asanaOpen || {}).tco) : null;
    var phases = M ? M.PHASES.map(function (p) { return p.name; }) : [];
    return {
      id: d.id, slug: d.slug, type: 'development', market: d.market || '', name: d.label && WD() && WD().named ? WD().named(d.label) : d.label, status: status,
      stage: d.archived_at ? 'Archived' : M ? M.stageWord(d) : 'Not tracked yet', phase: null, phaseNow: phaseNow,
      archived: !!d.archived_at, archivedWhy: d.archived_at ? 'Archived by hand' : null, chip: 'pre', price: '', rooms: '', place: facts.town || d.size_band || '',
      folder: d.drive_folder || null, folderState: d.folder_state,
      steps: phases, stageIdx: cur, done: {}, milestones: ms, bars: [], ticks: dated, activity: {}, flags: flags,
      dates: [], match: match, mismatches: match.length, stale: [], stalePieces: [],
      asanaUrl: d.asana_project_gid && /^\d+$/.test(String(d.asana_project_gid)) ? 'https://app.asana.com/0/' + d.asana_project_gid : null, agents: [],
      next: next, upcoming: ahead ? { label: String(ahead.label).trim(), on: day(ahead.on) } : null, slips: slips, progress: { done: cur + 1, total: phases.length || 6 },
      work: work, hints: (d.milestone_hints || []).length, units: M && M.unitsNow ? M.unitsNow(d) : ov.units || null, facts: facts, completion: facts.completion || fmtDayYear(tco), completionOn: facts.completion || tco || null, completionFrom: tco ? 'Asana' : null,
      last: dated.length ? dated.map(function (x) { return x.d; }).sort().pop() : null, href: 'job/?dev=' + encodeURIComponent(d.slug), version: d.version
    };
  }

  var STALE_LABEL = { showsheet: 'Showsheet', brochure: 'Brochure', 'postcard-listed': 'Just Listed postcard', 'postcard-sold': 'Just Sold postcard',
    seller: 'Seller Package', 'pitch-map': 'Map', signage: 'Signage' };
  /* { stale: words, stalePieces } for one job from its pieces' records. The Showsheet's
     record is the Slice 4 kind; any other piece is judged only from a Slice 5 record (v 2) */
  function staleOf(p, docs) {
    var out = { stale: [], stalePieces: [] };
    (docs[p.id] || []).forEach(function (doc) {
      if (doc.tool !== 'showsheet' && !(doc.built_from && doc.built_from.v === 2)) return;
      // only the pieces the job page offers: no sign in New York or for a rental, no postcard for a rental
      if (doc.tool === 'signage' && (!MK.signage(p.market) || p.kind === 'rental')) return;
      if ((/^postcard-/.test(doc.tool) || doc.tool === 'seller') && p.kind === 'rental') return;
      try {
        var pieces = (p.scan && p.scan.pieces) || {};
        var s = staleApi().stale(doc, p, { fileFound: (pieces[doc.tool] || []).length > 0 });
        if (s.state !== 'stale') return;
        var words = s.changes.map(function (c) { return String(c.label || c.field).toLowerCase(); });
        out.stalePieces.push({ tool: doc.tool, label: STALE_LABEL[doc.tool] || doc.tool, words: words });
        words.forEach(function (w) { if (out.stale.indexOf(w) === -1) out.stale.push(w); });
      } catch (e) { /* a record the check can't read never stops the overview */ }
    });
    return out;
  }

  /* why a deal is archived, in words. closedOn / moved are days ('2025-03-04'): the year of a sale or rental */
  function archivedWhy(p, closedOn, moved) {
    if (p.stage === 'Archived') {
      if (placesApi().lostPitch(p)) return placesApi().mistaken(p) ? 'Added by mistake' : placesApi().pitchRemoved(p) ? 'Pitch removed in Asana' : 'Pitch lost';
      return p.stage_source === 'Matt' ? 'Archived by hand' : p.stage_source === 'DE' ? 'Sold on Elliman' : 'Archived';
    }
    if (p.stage === 'Off market') return 'Off market';
    var on = closedOn || moved;
    return p.stage + (on ? ' ' + String(on).slice(0, 4) : '');
  }

  function buildJobs(rows, today, opts) {
    opts = opts || {};
    var archived = !!opts.archived;
    var reqOf = {};
    (opts.requests || []).forEach(function (q) { if (q && q.property_id && (q.status === 'waiting' || q.status === 'working')) (reqOf[q.property_id] = reqOf[q.property_id] || []).push({ tool: q.tool, status: q.status }); });
    var agentName = opts.agentName || function (id) { var a = global && global.GVC_AGENT && global.GVC_AGENT(id); return a ? a.name : null; };
    var namesOf = function (core) {
      var ids = (core.agentIds && core.agentIds.length ? core.agentIds : core.suggestedAgentIds) || [];
      return ids.map(agentName).filter(Boolean);
    };
    var changes = (rows.changes || []).slice().sort(function (a, b) { return a.at < b.at ? -1 : 1; });
    var byProp = {}, byPitch = {}, byDev = {};
    changes.forEach(function (c) {
      var m = c.property_id ? byProp : c.pitch_id ? byPitch : byDev, k = c.property_id || c.pitch_id || c.dev_project_id;
      (m[k] = m[k] || []).push(c);
    });
    // the latest day each deal moved to each stage, from the change window and the older stage moves the page also reads
    // (a first stage with nothing before it is the day the workspace first saw the deal, never the day it got there)
    var movedTo = {};
    changes.concat(rows.stageMoves || []).forEach(function (c) {
      if (!c.property_id || (c.field && c.field !== 'stage') || !c.new_value || !c.old_value) return;
      var m = movedTo[c.property_id] = movedTo[c.property_id] || {}, d = day(c.at);
      if (d && (!m[c.new_value] || d > m[c.new_value])) m[c.new_value] = d;
    });
    var wonPitch = {};
    // a won pitch folds into its listing only when that listing is on the overview (it has a stage)
    var staged = {}; (rows.properties || []).forEach(function (p) { if (p.stage) staged[p.id] = true; });
    (rows.pitches || []).forEach(function (p) { if (p.outcome === 'won' && staged[p.won_property_id]) wonPitch[p.won_property_id] = p; });
    var jobs = [];
    var sheets = {};   // property or pitch id → its pieces' records
    (rows.documents || []).forEach(function (d) {
      var k = d && (d.property_id || d.pitch_id);
      if (k && d.tool) (sheets[k] = sheets[k] || []).push(d);
    });

    (rows.properties || []).forEach(function (p) {
      if (!p.stage || (p.stage === 'Archived' && !archived)) return;
      var core = p.core || {}, de = p.de || {}, au = addrUnit(core), ch = byProp[p.id] || [];
      var pitch = wonPitch[p.id];
      var done = {};
      ch.forEach(function (c) { if (c.field === 'stage' && c.new_value && c.old_value && !done[c.new_value] && STAGES.indexOf(c.new_value) !== -1) done[c.new_value] = day(c.at); });
      // the bars still start their first stage on the day it was first seen, when Asana has no day for it
      var logged = {}; Object.keys(done).forEach(function (k) { logged[k] = done[k]; });
      stageDates(p.stage, p.milestones, today, done);
      // every stage it is known to have been at, dated or not: an off-market deal's steps
      var been = Object.assign({}, done); ch.forEach(function (c) { if (c.field === 'stage' && c.new_value) been[c.new_value] = been[c.new_value] || true; });
      var found = (p.scan && p.scan.found) || {};

      // timeline bars from the stage moves in the change log
      var moves = ch.filter(function (c) { return c.field === 'stage' && c.new_value; });
      // a Lead's pitch date: { on } from the Asana sync, a bare date from the one-time backfill. The old pitches row's own day counts only where
      // the listing's task has no Pitch field at all: a field left empty means there is no pitch day
      var pm = (p.milestones || {}).pitchedOn, pmOn = typeof pm === 'string' ? pm : pm && pm.on;
      var oldDay = pitch && !Object.prototype.hasOwnProperty.call((p.asana && p.asana.fields) || {}, '🗓️ Pitch') ? pitch.pitched_on : null;
      var pitchedOn = oldDay || (pmOn ? day(pmOn) : null);
      var bars = [];
      if (pitch && pitchedOn) bars.push({ s: 'pitch', from: pitchedOn, to: moves.length ? day(moves[0].at) : null });
      // a stage's first move starts on its Asana date when there is one, never before the move ahead of it
      var starts = [];
      moves.forEach(function (c, i) {
        var d = day(c.at);
        if (done[c.new_value] && (!c.old_value || logged[c.new_value] === d) && !moves.slice(0, i).some(function (m) { return m.new_value === c.new_value; })) d = done[c.new_value];
        starts.push(i && d < starts[i - 1] ? starts[i - 1] : d);
      });
      if (pitch && pitchedOn && starts.length) bars[0].to = starts[0];
      moves.forEach(function (c, i) {
        bars.push({ s: BAR[c.new_value] || 'won', from: starts[i], to: i + 1 < starts.length ? starts[i + 1] : null });
      });
      var ticks = Object.keys(found).map(function (k) { return { d: found[k], label: PIECE_LABEL[k] || k }; })
        .sort(function (a, b) { return a.d < b.d ? -1 : a.d > b.d ? 1 : 0; });

      var dates = ch.map(function (c) { return day(c.at); }).concat(ticks.map(function (t) { return t.d; }))
        .filter(function (d) { return d && d <= today; }).sort();
      var flags = [], atPitch = p.stage === 'Pitch', buy = p.side === 'buy', past = !!core.history;
      // a development's unit from Elliman with no Asana task has no folder of its own (decision 21);
      // nor does a Lead yet, and our own purchase is never one to link or match
      // an imported past deal is a finished record (stage 4, decision 31): no Drive or Elliman flag
      if (p.folder_state === 'unlinked' && !placesApi().ellimanOnly(p) && !atPitch && !buy && !past) flags.push({ t: 'Link folder', k: 'link' });
      if (p.folder_state === 'broken' && !past) flags.push({ t: 'Relink folder', k: 'relink' });
      if (!p.de_listing_id && !buy && !past && DE_EXPECTED.indexOf(p.stage) !== -1) flags.push({ t: 'Match DE', k: 'de' });
      if (atPitch && pitchedOn) done.Pitch = pitchedOn;
      // a deal that is over (Sold, Rented, Off market) or an imported past deal shows Elliman's close price or nothing: core.price holds Asana's asking price (decisions 31, 47)
      var price = past || CLOSED.indexOf(p.stage) !== -1 ? (core.closePrice != null ? core.closePrice : null) : de.price != null ? de.price : core.price, beds = de.beds != null ? de.beds : core.beds, baths = de.baths != null ? de.baths : core.baths;
      var steps = stepsOf(p.kind, p.stage, p.milestones, been), match = activeMatch(p.match);
      var cm = (p.milestones || {}).closedOn, closedOn = day(typeof cm === 'string' ? cm : cm && cm.on) || day(core.closeDate) || null;
      var movedOn = (movedTo[p.id] || {})[p.stage] || null;

      jobs.push({
        id: p.id, slug: p.slug, type: atPitch ? 'pitch' : p.kind === 'rental' ? 'rental' : 'listing', fromDeal: atPitch, kind: p.kind, market: p.market || '', devProjectId: p.dev_project_id || null,
        placeId: p.place_id || null, side: p.side || 'list', createdAt: p.created_at || null,
        phase: p.kind === 'rental' && RENT_WORD[p.stage] ? RENT_WORD[p.stage] : null,
        name: nameOf(p, au), stage: p.stage, stageSource: p.stage_source || null,
        chip: CHIP[p.stage] || 'pre', price: price != null ? money(price) + (p.kind === 'rental' ? '/mo' : '') : '',
        rooms: [beds != null ? beds + ' bd' : '', baths != null ? baths + ' ba' : ''].filter(Boolean).join(' · '),   // whatever is known
        place: core.neighborhood || core.city || '',
        cover: de.cover || null,   // Elliman's photo; photo.js draws its small copy
        deStatus: p.de_status || de.status || null, deId: p.de_listing_id || null, listingUrl: core.listingUrl || de.listingUrl || null,
        folder: p.drive_folder || null, folderState: p.folder_state, pitchedOn: pitchedOn,
        steps: steps, stageIdx: steps.indexOf(p.stage === 'Rented' && steps.indexOf('Rented') === -1 ? 'Sold' : p.stage), done: done, bars: bars, ticks: ticks,
        dates: datesOf(p.milestones, today, p.stage, (p.asana || {}).statusSince || p.status_since, p.kind), match: match, offSince: offSinceOf(p.match), mismatches: match.length, asanaUrl: asanaUrlOf(p), asanaGone: !!(p.asana && p.asana.gone), saleRent: saleRentOf(p), agents: namesOf(core), agentIds: (core.agentIds || []).slice(), suggestedAgentIds: (core.suggestedAgentIds || []).slice(), stale: staleOf(p, sheets).stale, stalePieces: staleOf(p, sheets).stalePieces,
        activity: (p.scan && p.scan.weeks) || {}, flags: flags, last: dates.length ? dates[dates.length - 1] : null,
        href: 'job/?listing=' + encodeURIComponent(p.slug), version: p.version,
        closed: CLOSED.indexOf(p.stage) !== -1, archivedWhy: isArchived(p) ? archivedWhy(p, closedOn, movedOn) : null,
        closePrice: core.closePrice != null ? core.closePrice : null, closeDate: core.closeDate || null, propertyType: core.propertyType || '', closedOn: closedOn, movedOn: movedOn,
        requests: reqOf[p.id] || [], soldCard: (sheets[p.id] || []).some(function (d) { return d.tool === 'postcard-sold'; }), history: !!core.history
      });
    });

    (rows.pitches || []).forEach(function (q) {
      if (q.outcome === 'won' && staged[q.won_property_id]) return;
      var ch = byPitch[q.id] || [], flags = [];
      if (q.folder_state === 'unlinked') flags.push({ t: 'Link folder', k: 'link' });
      if (q.folder_state === 'broken') flags.push({ t: 'Relink folder', k: 'relink' });
      var dates = [q.pitched_on].concat(ch.map(function (c) { return day(c.at); })).filter(Boolean).sort();
      jobs.push({
        id: q.id, slug: q.slug, type: 'pitch', market: q.market || '', name: q.label, stage: q.outcome === 'not won' ? 'Not won' : 'Pitch',
        chip: 'pre', price: '', rooms: '', place: '', folder: q.drive_folder || null, folderState: q.folder_state,
        pitchedOn: q.pitched_on, steps: stepsOf('sale', 'Pitch'), stageIdx: 0, done: { Pitch: q.pitched_on }, outcome: q.outcome,
        dates: q.pitched_on ? [{ key: 'pitchedOn', label: q.pitched_on > today ? 'Pitch' : 'Pitched', on: q.pitched_on, planned: q.pitched_on > today }] : [],
        match: [], mismatches: 0, asanaUrl: asanaUrlOf({ asana_gid: q.asana_gid }), agents: [], agentIds: ((q.core || {}).agentIds || []).slice(), suggestedAgentIds: ((q.core || {}).suggestedAgentIds || []).slice(), stale: staleOf(q, sheets).stale, stalePieces: staleOf(q, sheets).stalePieces,
        bars: q.pitched_on ? [{ s: 'pitch', from: q.pitched_on, to: null }] : [], ticks: [], activity: (q.scan && q.scan.weeks) || {},
        flags: flags, last: dates.length ? dates[dates.length - 1] : null, href: 'job/?pitch=' + encodeURIComponent(q.slug), version: q.version
      });
    });

    (rows.devProjects || []).forEach(function (d) {
      // an archived development (0018) only when asked, like an Archived listing
      if (d.archived_at && !archived) return;
      jobs.push(devJob(d, today));
    });
    // a development that is one house (D141), or a lot of two: its homes fold into it, so each shows once (D169)
    (rows.devProjects || []).forEach(function (d) {
      if (homesOf(d)) { foldHomes(d, rows.properties || [], jobs); return; }
      if (!d.house_listing_id || !isLiveDev(d)) return;   // a possible return or a finished one: its house listing stays its own job, so the lists that leave the development out still show the house
      var dj = jobs.filter(function (j) { return j.type === 'development' && j.id === d.id; })[0];
      var hi = -1; jobs.forEach(function (j, i) { if (j.id === d.house_listing_id && j.type !== 'development') hi = i; });
      if (!dj || hi === -1) return;
      var h = jobs.splice(hi, 1)[0];
      dj.match = dj.match.concat(h.match.map(function (m) { return Object.assign({}, m, { owner: { id: h.id, table: 'properties' } }); }));
      dj.mismatches = dj.match.length; dj.offSince = h.offSince;
      dj.agents = h.agents; dj.agentIds = h.agentIds; dj.price = dj.price || h.price; dj.place = dj.place || h.place;
      dj.asanaUrl = dj.asanaUrl || h.asanaUrl; dj.house = { id: h.id, slug: h.slug, href: h.href, stage: h.stage, agentIds: h.agentIds, suggestedAgentIds: h.suggestedAgentIds };   // the house's own agents: a suggested one isn't the development's
    });
    // a building's units (Casa Avenida, Le Rêve): each job says whose it is, and since when Elliman hasn't shown it. A house development's homes are listings of their own, or fold (above)
    (rows.devProjects || []).forEach(function (d) {
      if (!isBuilding(d)) return;
      var of = {}; (rows.properties || []).forEach(function (p) { if (p.dev_project_id === d.id) of[p.id] = p; });
      jobs.forEach(function (j) { if (j.type !== 'development' && j.side !== 'buy' && of[j.id]) { j.unitOf = d.label; j.goneSince = droppedOn(of[j.id], d); } });
    });
    // a development shows one of its homes' photos
    jobs.forEach(function (j) {
      if (j.type !== 'development' || j.cover) return;
      var all = coversOf((rows.properties || []).filter(function (p) { return p.dev_project_id === j.id || (j.house && p.id === j.house.id); }));
      j.cover = all[0] || null; j.covers = all.slice(1);
    });
    jobs.forEach(function (j) { j.sync = syncOf(j); });
    return jobs;
  }

  /* Each job's three sources (Matt, 10-23): true = linked, false = should be and isn't,
     null = not expected yet (DE before a listing goes live; DE for pitches and developments). */
  function syncOf(j) {
    var listing = j.type === 'listing' || j.type === 'rental';
    return [
      { src: 'Asana', ok: !!j.asanaUrl && !j.asanaGone, why: !j.asanaUrl ? 'No Asana task linked' : j.asanaGone ? 'The Asana task is gone' : 'Linked to its Asana task' },
      { src: 'Drive', ok: j.folderState === 'linked', why: j.folderState === 'linked' ? 'Folder linked' : j.folderState === 'broken' ? 'The folder moved or was renamed' : 'No folder linked' },
      { src: 'DE', ok: !listing || j.side === 'buy' ? null : j.deId ? true : DE_EXPECTED.indexOf(j.stage) === -1 ? null : false,
        why: !listing || j.side === 'buy' ? 'Not on DE' : j.deId ? 'Matched to its DE listing' : DE_EXPECTED.indexOf(j.stage) === -1 ? 'Not on DE yet' : 'Not matched to a DE listing' }
    ];
  }

  function overviewStats(jobs) {
    return {
      live: jobs.filter(function (j) { return j.stage === 'Live'; }).length,
      contract: jobs.filter(function (j) { return j.stage === 'In contract'; }).length,
      toLink: jobs.filter(function (j) { return j.flags.length > 0; }).length,
      total: jobs.length,
      mismatches: jobs.reduce(function (n, j) { return n + (j.mismatches || 0); }, 0)
    };
  }

  /* decision 28: what an archived deal still owes, as to-do lines. Only for the archived view (closed, or
     stage Archived) of a listing or rental: a piece out of date, a piece still being made, and a Just Sold
     postcard not made. The postcard line is for a sale counted sold as kit.js counts it (stage Sold or Rented,
     or a close price), closed within 90 days (the Closing milestone, else the close date, else for an Elliman-only
     unit the day it moved to Archived), never an imported past deal. The 90 days is only this line's. */
  var SOLD_WINDOW_DAYS = 90;
  function archivedWork(jobs, today) {
    var out = [], from = (function () { var d = new Date(day(today) + 'T12:00:00'); d.setDate(d.getDate() - SOLD_WINDOW_DAYS); return ymd(d); })();
    jobs.forEach(function (j) {
      if ((j.type !== 'listing' && j.type !== 'rental') || j.side === 'buy' || !(j.closed || j.stage === 'Archived')) return;
      var add = function (text) { out.push({ job: j.name, href: j.href, text: text, market: j.market, kind: 'marketing' }); };
      (j.requests || []).forEach(function (q) { add((STALE_LABEL[q.tool] || q.tool) + ' being made'); });
      (j.stalePieces || []).forEach(function (s) { add(s.label + ' out of date'); });
      var sold = j.stage === 'Sold' || j.stage === 'Rented' || j.closePrice != null;
      var on = j.closedOn || (j.stageSource === 'DE' && j.stage === 'Archived' ? j.movedOn : null);
      if (j.kind !== 'rental' && !j.history && sold && !j.soldCard && on && on >= from && on <= day(today)) add('Just Sold postcard not made');
    });
    return out;
  }

  var TASK = { link: 'Link the Drive folder', relink: 'Relink the folder (moved or renamed)', de: 'Match to a DE listing' };
  function taskFlags(jobs) {
    var out = [];
    jobs.forEach(function (j) {
      j.flags.forEach(function (f) { out.push({ job: j.name, href: j.href, text: TASK[f.k], market: j.market, kind: f.k }); });
    });
    return out;
  }

  /* one change-log line in words, for the overview and the job page (S19).
     nameOf(id) → an agent's name (default: roster.js's GVC_AGENT when loaded);
     fact fields are named by their label in job-facts.js (GVC_FACTS.FIELDS). */
  function factsApi() {
    if (global && global.GVC_FACTS) return global.GVC_FACTS;
    try { return typeof require === 'function' ? require('./job-facts.js') : null; } catch (e) { return null; }
  }
  function factWords(kind, v) {
    if (v === null || v === undefined || v === '') return '';
    if (kind === 'money') return money(v);
    if (Array.isArray(v)) return v.join(', ');
    return String(v);
  }
  /* field names the facts list doesn't carry: sync and page fields, in words */
  var MORE_LABEL = { mlsId: 'MLS number', county: 'County', levels: 'Levels', market: 'Market', kind: 'Sale or rental',
    de_stage: 'DE stage', closePrice: 'Closing price', closeDate: 'DE closing date', pitched_on: 'Pitch date', outcome: 'Outcome',
    listingUrl: 'Listing link', mapsUrl: 'Google Maps link', driveLink: 'Drive link' };
  var LINKS = ['listingUrl', 'mapsUrl', 'driveLink'];
  var DATES = ['closeDate', 'pitched_on'];
  function humanise(name) {
    var s = String(name).replace(/_/g, ' ').replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/\s+/g, ' ').trim().toLowerCase();
    return s.charAt(0).toUpperCase() + s.slice(1);
  }
  function factField(name) {
    var F = name && factsApi();
    return F ? F.FIELDS.filter(function (x) { return x.name === name; })[0] || null : null;
  }
  function fieldLabel(name) {
    if (!name) return '';
    var f = factField(name);
    if (f) return f.label;
    if (MORE_LABEL[name]) return MORE_LABEL[name];
    if (name === 'exclusiveExpiresOn') return 'Exclusive expiry date';
    if (DATE_LABEL[name]) return DATE_LABEL[name][name === 'closedOn' ? 0 : 1] + ' date';   // closedOn's [1] is a status ("date ahead"), not a name for the field
    return humanise(name);
  }
  function cap(v) { var s = String(v); return s.charAt(0).toUpperCase() + s.slice(1); }

  function changeTitle(c, nameOf) {
    nameOf = nameOf || function (id) { var a = global && global.GVC_AGENT && global.GVC_AGENT(id); return a ? a.name : null; };
    var names = function (ids) { return (Array.isArray(ids) ? ids : []).map(function (id) { return nameOf(id) || 'Unknown agent (' + id + ')'; }).join(', '); };
    if (c.field === 'stage') return c.new_value ? 'Stage moved to ' + c.new_value : 'Stage cleared';
    if (c.field === 'price' && c.old_value != null && c.new_value != null) return 'Price ' + money(c.old_value) + ' → ' + money(c.new_value);
    if (c.field === 'closePrice') return 'Closed at ' + money(c.new_value);
    if (c.field === 'history') return c.note || 'From past listings';
    // stage 5: the facts moved up to a building, and hand values cleared from read-only facts (helper/facts-home.js): the note says it
    if (c.field === 'buildingFacts' || c.field === 'readonly-clear') return c.note || (c.field === 'buildingFacts' ? 'Facts now held by the building' : 'Hand-typed values cleared');
    // a building's own log line (building_changes, 0028): "Building: Pets set to No"
    if (c.building_id) return 'Building: ' + changeTitle(Object.assign({}, c, { building_id: null, source: 'Matt' }), nameOf);
    if (c.field === 'asana name') return c.new_value ? 'Renamed in Asana: ' + (c.old_value ? c.old_value + ' → ' : '') + c.new_value : 'A rename in Asana didn\'t go through';   // asana-name-fix.js; the note says why
    if (c.field === 'folder_state' && c.new_value === 'broken') return 'Folder moved or renamed';
    if (c.field === 'drive_folder') return 'Folder linked';
    if (c.field === 'budget_sheet') return c.new_value ? 'Budget sheet linked' : 'Budget sheet link removed';   // its value is only the sheet's id
    if (c.field === 'match' || c.field === 'milestones' || c.field === 'milestone_hints') return c.note || 'Changed';
    if (c.field === 'agentIds') return (c.new_value && c.new_value.length) ? 'Agents: ' + names(c.new_value) : 'Agents cleared';
    if (c.field === 'suggestedAgentIds') return (c.new_value && c.new_value.length) ? 'Asana suggests ' + names(c.new_value) : 'Asana suggests no agents';
    if (c.field === 'photo_hero' || c.field === 'photo_order' || c.field === 'photos') return 'Photo picks saved';
    if (c.field === 'floorplan') return 'Floorplan ' + (c.new_value && c.new_value.version ? 'v' + c.new_value.version + ' ' : 'version ') + 'recorded';
    if (c.field === 'de_stage') return c.new_value ? 'DE stage moved to ' + c.new_value : 'DE stage cleared';
    if (c.field === 'asana_gid' || c.field === 'asana_project_gid') return c.new_value ? 'Linked to Asana' : 'Asana link removed';
    if (c.field === 'dev_project_id') return c.new_value ? 'Joined a development' : 'Left its development';
    if (c.field === 'house_listing_id') return c.new_value ? 'Joined with its house\'s listing' : 'Its house is a listing of its own again';
    if (c.field === 'from_pitch_id') return 'Made from a won pitch';
    if (!c.field) return c.note || 'Changed';
    // a development's own fact (save_dev_fact): which one, and what it was
    var df = c.field === 'facts' && /^(.+) (?:set by hand|cleared)\.$/.exec(c.note || '');
    if (df) {
      var fv = function (v) { return v === null || v === undefined || typeof v === 'object' ? '' : /^\d{4}-\d\d-\d\d$/.test(String(v)) ? fmtDayYear(v) : String(v); }, was = fv(c.old_value), is = fv(c.new_value);
      return df[1] + (!is ? ' cleared' + (was ? ', it was ' + was : '') : was && was !== is ? ' ' + was + ' → ' + is : ' set to ' + is);
    }
    if (/^piece:/.test(c.field)) return c.note || 'A piece was made';   // "Showsheet made"; its value is the file's name
    var F = factsApi(), f = factField(c.field), label = c.field === 'kind' && /^(sfh|multi)$/.test(c.new_value || c.old_value) ? 'What it is' : fieldLabel(c.field);   // a development's kind is a house or a building
    var kind = f ? f.kind : DATE_LABEL[c.field] || DATES.indexOf(c.field) !== -1 ? 'date' : LINKS.indexOf(c.field) !== -1 ? 'link' : 'text';
    var deBlank = function (v) { return c.source === 'DE' && F && F.deBlank && F.deBlank(c.field, v); };
    if (deBlank(c.new_value)) return label + ' is blank on DE';
    var words = function (v) {
      if (deBlank(v) || v === null || v === undefined || v === '') return '';
      if (kind === 'date') return fmtDay(v);
      if (typeof v === 'object' && !Array.isArray(v)) return '';
      if (c.field === 'kind' && /^(sfh|multi)$/.test(v)) return v === 'sfh' ? 'House' : 'Building';
      if (c.field === 'kind' || c.field === 'outcome') return cap(v);
      return factWords(kind, v);
    };
    var a = words(c.old_value), b = words(c.new_value), none = function (v) { return v === null || v === undefined; };
    if (none(c.old_value) && none(c.new_value) && c.note === 'Renamed in Asana') return label + ' changed';   // a client's task: the log keeps neither name (apply.js)
    if (kind === 'long' || kind === 'list') return b ? label + ' changed' : label + ' cleared';
    if (kind === 'link') return b ? label + (a ? ' changed' : ' set') : label + ' cleared';
    if (!b) return c.new_value !== null && c.new_value !== undefined && c.new_value !== '' ? label + ' changed' : label + ' cleared';
    if (!a || a === b) return label + ' set to ' + b;   // saved again as it was: "1963 → 1963" says nothing
    return label + ' ' + a + ' → ' + b;
  }

  function recentChanges(changes, jobs, n) {
    var owner = {};
    jobs.forEach(function (j) { owner[j.id] = j; });
    jobs.forEach(function (j) { (j.homes || []).forEach(function (h) { owner[h.id] = owner[h.id] || j; }); });   // a folded home's changes are its development's
    return (changes || []).slice().sort(function (a, b) { return a.at > b.at ? -1 : 1; })
      .filter(function (c) { return c.field !== 'milestone_hints' && owner[c.property_id || c.pitch_id || c.dev_project_id]; })
      .slice(0, n).map(function (c) {
        var j = owner[c.property_id || c.pitch_id || c.dev_project_id];
        var noteToo = c.field && ['price', 'match', 'milestones', 'milestone_hints'].indexOf(c.field) === -1;
        return { job: j.name, href: j.href, market: j.market, stage: j.stage, title: changeTitle(c), note: noteToo ? c.note : null,
          when: day(c.at), kind: c.field === 'stage' ? (CHIP[c.new_value] || 'pre') : 'pre' };
      });
  }

  /* what a failed run stores beside its notes, the surest first. A new way for a run to fail is a new word here */
  var RUN_FAILED = ['aborted', 'failed', 'run', 'no plan', 'partial', 'sheet', 'warning'];
  function runReason(errors) {
    var list = (errors || []).filter(Boolean), e = null;
    RUN_FAILED.some(function (what) { e = list.filter(function (x) { return x.what === what; })[0]; return !!e; });
    e = e || list[0] || {};
    return e.detail || e.what || null;
  }

  function health(name, run, now, lateMs, lateWords) {
    now = now || new Date();
    if (!run) return { state: 'never', text: name + ' hasn\'t synced yet', why: null };
    var at = new Date(run.started_at);
    if (run.ok === false) {
      return { state: 'red', text: name + ' sync failed ' + fmtWhen(run.started_at), why: runReason(run.errors) || 'No reason was recorded.' };
    }
    if (now - at > lateMs) return { state: 'amber', text: lateWords(fmtWhen(run.started_at)), why: null };
    return { state: 'ok', text: name === 'DE' ? 'DE synced ' + fmtWhen(run.started_at) : name + ' last synced ' + fmtWhen(run.started_at), why: null };
  }
  function syncHealth(run, now) {
    return health('DE', run, now, 36 * 3600e3, function (w) { return 'DE hasn\'t synced since ' + w + '. Is the PC on?'; });
  }
  function asanaHealth(run, now) {
    return health('Asana', run, now, 6 * 3600e3, function (w) { return 'Asana last synced ' + w + ', over 6 hours ago. Is the PC on?'; });
  }

  /* "Synced N min ago" in every page header. state: the sync_state row 'asana-events' (the one-minute check) or null;
     run: the newest 'asana' sync_runs row (the full read) or null. Green while a good check is recent, red when the
     newest attempt failed, amber only after 10 minutes with no good check (the PC is probably off). */
  function syncedAgo(state, run, now) {
    now = now || new Date();
    var stAt = state && state.checked_at ? new Date(state.checked_at) : null, runAt = run && run.started_at ? new Date(run.started_at) : null;
    var good = null;
    if (stAt && state.ok) good = stAt;
    if (runAt && run.ok && (!good || runAt > good)) good = runAt;
    var words = 'Not synced yet';
    if (good) {
      var min = Math.floor((now - good) / 60e3), h = Math.floor(min / 60);
      words = min < 1 ? 'Synced just now' : min < 60 ? 'Synced ' + min + ' min ago' : h < 24 ? 'Synced ' + h + ' h ago'
        : 'Synced on ' + WD().date(good, { weekday: true });
    }
    var failed = null;   // the newest failed attempt that came after the last good one
    if (stAt && state.ok === false && (!good || stAt > good)) failed = { at: stAt, why: state.detail };
    if (runAt && run.ok === false && (!good || runAt > good) && (!failed || runAt > failed.at)) {
      failed = { at: runAt, why: runReason(run.errors) || 'No reason was recorded.' };
    }
    if (failed) return { state: 'red', text: good ? words : 'Sync failed', why: failed.why || 'No reason was recorded.' };
    if (!good) return { state: 'never', text: words, why: null };
    if (now - good > 10 * 60e3) return { state: 'amber', text: words, why: 'Nothing has checked Asana for over 10 minutes. Is the PC on?' };
    // the one-minute check restarted Asana's change feed in the last hour (helper/asana-events.js): said behind the green words
    var said = /; (Asana's change feed had stopped .*)$/.exec((state && state.ok && state.detail) || '');
    return { state: 'ok', text: words, why: said ? said[1] + '.' : null };
  }
  /* the pill and the Overview's card: the new words once sync_state can be read, today's until then (before 0026) */
  function asanaStatus(state, run, now) {
    if (!state) return asanaHealth(run, now);
    var h = syncedAgo(state, run, now);
    h.synced = true;
    return h;
  }

  /* ---------- the Match page (S10) ---------- */
  var UNLINKED_WHY = {
    'same address': 'another task is linked to the listing at this address',
    'more than one job at this address': 'more than one listing is at this address',
    'more than one pitch at this address': 'more than one pitch is at this address',
    'no street number': 'its name has no street number, so it is never guessed',
    'no job yet': 'no listing is linked to it yet, so check whether it should be one'
  };
  // who a listing's page names: our own firm goes without saying, its agent doesn't
  function courtesyLine(c) {
    var t = String(c || '').trim(), own = /^douglas elliman\b/i.test(t), who = own ? t.replace(/^douglas elliman[^:]*:?\s*/i, '') : t;
    return !who ? '' : own ? ' Its agent on DE: ' + who + '.' : ' DE shows: ' + who + '.';
  }
  function looseMatch(o, M) {
    var out = [], ign = {}, held = {}, claims = o.claims || {};   // claims: { DE id: job name } from the jobs' M19 lines
    (o.ignoredGids || []).concat(o.linkedGids || []).forEach(function (g) { ign[g] = true; });
    var listings = {}; (o.listings || []).forEach(function (p) { listings[p.id] = p; });
    (o.linkedDeIds || []).forEach(function (id) { held[id] = true; });
    var plain = function (s) { return String(s || '').toLowerCase().replace(/[.,]/g, '').replace(/\s+/g, ' ').trim(); };
    var same = o.sameStreet || function (a, b) { return plain(a) === plain(b); };
    var devUnit = function (raw) { return !!raw.street && (o.devStreets || []).some(function (d) { return d && d.street && same(raw.street, d.street) && (!d.town || !o.sameTown || o.sameTown(d.town, raw.city)); }); };
    (o.deListings || []).forEach(function (r) {
      var m = r && !r.ignored && !held[r.de_listing_id] && !devUnit(r.raw || {}) && M && M.checkDeListing ? M.checkDeListing(r) : null;
      if (!m) return;
      var raw = r.raw || {}, street = raw.street ? String(raw.street).trim() : null, unit = street && raw.unit ? String(raw.unit).trim() : null;
      out.push({ fixAt: m.fixAt, who: m.who || [], item: { job: (street ? readable(street) + (unit ? ' ' + unit : '') + ' · ' : '') + 'DE listing ' + r.de_listing_id, href: null, id: null, table: null, code: m.code, key: m.key,
        text: m.text + (claims[r.de_listing_id] ? ' Probably the same listing as ' + claims[r.de_listing_id] + ': see that listing\'s line.' : '') +
          courtesyLine(r.courtesy), since: m.since || null, asanaUrl: null, paste: null,
        deUrl: web(m.values && m.values.listingUrl),
        link: { type: 'de', id: r.de_listing_id, kind: r.kind || null, market: (MK.byState(raw.state) || {}).code || null, street: street, unit: unit } } });
    });
    var run = o.asanaRun, list = run && run.totals && Array.isArray(run.totals.unlinked) ? run.totals.unlinked : [];
    list.forEach(function (u) {
      if (!u || !u.gid) return;
      var url = /^\d+$/.test(String(u.gid)) ? 'https://app.asana.com/0/0/' + u.gid : null, since = run.started_at ? day(run.started_at) : null;
      // a listing whose task is a buyer's or a tenant's: nothing is read from it, and the line says our listing, never the task
      if (u.why === 'not our side') {
        var p = listings[u.propertyId];
        if (p && String(p.asana_gid) === String(u.gid)) out.push({ fixAt: 'Asana', who: [], item: { job: (o.nameOf || function (r) { return r.label; })(p), href: 'job/?listing=' + encodeURIComponent(p.slug), id: null, table: null, code: 'Link', key: 'side:' + u.gid,
          text: 'In Asana, Deal Side is blank or says its task isn\'t ours, so this listing has stopped updating. Put Deal Side right in Asana. If it is somebody else\'s deal, tell Matt, who links the listing to its own task.', since: since, asanaUrl: url, paste: null, market: p.market || null } });
        return;
      }
      if (ign[u.gid]) return;
      // could be our own purchase: only somebody who may say so is asked (answer_buy_side, 0091)
      if (u.why === 'ours or a client') {
        if (o.canAsk) out.push({ fixAt: 'Asana', who: [], item: { job: u.at || (u.done ? 'A finished purchase' : 'A purchase'), href: null, id: null, table: null, code: 'Link', key: 'own:' + u.gid,
          text: (u.at ? 'Asana has a ' + (u.done ? 'finished ' : '') + 'Buy Side task at this address. Is it' : 'A ' + (u.done ? 'finished ' : '') + 'Buy Side task in Asana, asked about because ' + (u.beside ? 'another task at its address' : 'it') +
            ' was once in TJ New Dev. Its name can hold a client\'s, so it isn\'t shown here: open it in Asana, then say. Is it') + ' our own purchase, or a client\'s?', since: since, asanaUrl: url, paste: null, market: u.market || null, own: { gid: String(u.gid), done: !!u.done, look: !u.at, said: o.answers && u.gid in o.answers ? o.answers[u.gid] : null } } });
        return;
      }
      out.push({ fixAt: 'Asana', who: [], item: { job: u.name || 'Asana task ' + u.gid, href: null, id: null, table: null, code: 'Link', key: 'link:' + u.gid,
        text: 'Asana task not linked: ' + (UNLINKED_WHY[u.why] || u.why || 'no reason recorded') + '.', since: since,
        asanaUrl: url, paste: null,
        link: Object.assign({ type: 'asana', gid: u.gid, name: u.name || null, market: u.market || null }, u.theirs ? { theirs: true } : {}) } });
    });
    return out;
  }

  function matchByJob(jobs, drift, loose) {
    var out = [];
    jobs.forEach(function (j) {
      var items = (j.match || []).map(function (m) {
        // a folded house's line stays the house listing's own (D141): it is dismissed there
        return { job: j.name, href: j.href, id: m.owner ? m.owner.id : j.id, table: m.owner ? m.owner.table : j.type === 'development' ? 'dev_projects' : j.type === 'pitch' && !j.fromDeal ? 'pitches' : 'properties',
          code: m.code, key: m.key || m.code, text: m.text, since: m.since || null, asanaUrl: (m.owner && m.owner.asanaUrl) || j.asanaUrl || null,
          paste: m.values && typeof m.values.paste === 'string' ? m.values.paste : null,
          fixAt: FIX.indexOf(m.fixAt) === -1 ? 'Matt' : m.fixAt, who: (m.who || []).slice(), help: m.help, toMatt: !!m.toMatt,
          offSince: (m.code === 'M9' && m.values && day(m.values.lastSeen)) || undefined };   // an ended exclusive that has left Elliman too
      });
      if (!items.length) return;
      // the header's "Asana names ..." never lists Matt for a line that goes to him (stage 6, decision 38)
      var who = [];
      items.filter(function (it) { return !it.toMatt; }).forEach(function (it) { it.who.forEach(function (w) { if (who.indexOf(w) === -1) who.push(w); }); });
      out.push({ kind: 'job', job: j.name, href: j.href, id: j.id, table: items[0].table, who: who, items: items });
    });
    out.sort(function (a, b) { return b.items.length - a.items.length || (a.job.toLowerCase() < b.job.toLowerCase() ? -1 : 1); });
    if (loose && loose.length) {
      out.push({ kind: 'loose', items: loose.map(function (l) {
        return Object.assign({}, l.item, { fixAt: FIX.indexOf(l.fixAt) === -1 ? 'Matt' : l.fixAt, who: (l.who || []).slice() });
      }) });
    }
    if (drift && drift.length) {
      out.push({ kind: 'roster', items: drift.map(function (d) {
        return { job: d.name, href: null, id: null, table: null, code: 'roster', key: 'roster:' + d.name, text: d.text, since: null, asanaUrl: null, paste: null, fixAt: 'Roster', who: [] };
      }) });
    }
    return out;
  }

  /* a job's social posts (asana_tasks kind 'post', 💬 Social Media): posted = ticked done in
     Asana, coming = still open; "Did Not Post" counts as neither. Newest first. */
  function postsOf(rows) {
    var on = function (r) { return day(r.completed_at) || r.due_on || ''; };
    var list = (rows || []).filter(function (r) { return r && ((r.fields || {}).stage || '') !== 'Did Not Post'; })
      .slice().sort(function (a, b) { return on(a) > on(b) ? -1 : on(a) < on(b) ? 1 : 0; });
    return { posted: list.filter(function (r) { return !!r.completed_at; }), coming: list.filter(function (r) { return !r.completed_at; }) };
  }

  /* DE's status codes in the words DE's own site uses */
  var DE_WORDS = { Active: 'Active', ActiveUnderContract: 'Contract signed', Pending: 'Pending', Sold: 'Sold', Rented: 'Rented' };
  function deLabel(s) { return s ? DE_WORDS[s] || s : ''; }

  /* ---------- a home for sale and for rent at once ----------
     It is one Asana task and one listing, the sale (Ayuen, 2026-12-14); the Elliman sync ties Elliman's rental of the unit to that sale
     (helper/de/apply.js, the twin rule, whose open stages these are). Every page asks alsoRent(); none reads the rental row itself. */
  var RENT_OPEN = ['Prep', 'Live', 'Accepted offer', 'In contract'], RENT_SEEN_DAYS = 7;
  function mayAlsoRent(row) { return !!row && row.kind === 'sale' && row.side !== 'buy' && RENT_OPEN.indexOf(row.stage) !== -1; }
  function alsoRentPath(id) {
    return '/rest/v1/de_listings?kind=eq.rental&feed=eq.featured&ignored=is.false&property_id=' + (id ? 'eq.' + encodeURIComponent(id) : 'not.is.null') +
      '&select=property_id,kind,feed,ignored,last_seen,raw&order=last_seen.desc&limit=200';
  }
  /* Asana's Sale/Rent, from a listing's row (whole, or the search's one column of it) or its Job */
  function saleRentOf(r) { return r.saleRent !== undefined ? r.saleRent : String((((r.asana || {}).fields) || {})['Sale/Rent'] || r.sale_rent || '').trim(); }
  var RENT_STATUS = ['Active', 'ActiveUnderContract', 'Pending'];   // any other: the rental is over, or not one we can put in words
  function alsoRent(row, rentals, now) {
    if (!mayAlsoRent(row)) return null;
    var since = (now === undefined ? Date.now() : +new Date(now)) - RENT_SEEN_DAYS * 864e5;
    var statusAt = function (x) { return RENT_STATUS.indexOf((x.raw || {}).status); };
    // the one seen last speaks; of two in the same read, the active one
    var r = (rentals || []).filter(function (x) {
      return x && x.kind === 'rental' && x.feed === 'featured' && !x.ignored && x.property_id === row.id && Date.parse(x.last_seen) >= since;
    }).sort(function (a, b) { return Date.parse(b.last_seen) - Date.parse(a.last_seen) || (statusAt(a) === 0 ? 0 : 1) - (statusAt(b) === 0 ? 0 : 1); })[0];
    if (!r || statusAt(r) === -1) return null;
    var raw = r.raw || {}, url = String(raw.listingUrl || '');
    return { rent: Number(raw.price) > 0 ? Number(raw.price) : null, status: deLabel(raw.status), href: url.indexOf('https://www.elliman.com/') === 0 ? url : null,
      active: raw.status === 'Active',
      onRental: saleRentOf(row) !== 'For Rent' ? null : row.stage === 'Accepted offer' ? 'offer' : row.stage === 'In contract' ? 'contract' : null };
  }
  function alsoRentWord(row, rentals) {
    var a = alsoRent(row, rentals);
    return !a ? '' : a.onRental ? 'The ' + a.onRental + ' is on the rental' : a.active ? 'Also for rent' : '';
  }

  /* ---------- the one date a row shows, and what is coming up (stage 11b) ----------
     keyDate(job, today) → null, or { kind, label, on, text }:
       'late'  a sale whose contract closing has passed or an Active listing whose exclusive has ended (the job carries
               the Errors line M34 or M9, so this row and the Errors page never disagree), or a development's overdue next step
       'soon'  the nearest deal date from today on, in its planned wording (today counts as ahead)
       'next'  a development's next step (on may be null: a step with no date yet)
       'soft'  nothing to act on: "Pitched Aug 4", "Lead", "Active since May 8", "No closing date"
     A listing date means nothing once a home is in a deal, so it is never one of these there.
     closingDate(job, today) → the same shape for a sale in a deal: its contract closing, due or was due, else "No closing date".
     An exclusive's end ahead only counts inside 60 days. A Closing Date
     ahead of today is a data error (M33), never a plan. */
  // a pitch's own date counts while it is an open pitch: a date still to come is a meeting to get ready for
  var KEY_SKIP = { pitchedOn: 1, closedOn: 1 }, EXCL_DAYS = 60;
  function addDays(s, n) { var d = new Date(day(s) + 'T12:00:00'); d.setDate(d.getDate() + n); return ymd(d); }
  function inDeal(j) { return j.stage === 'Accepted offer' || j.stage === 'In contract'; }
  function aheadDates(j, today) {
    return (j.dates || []).filter(function (d) {
      return !d.old && d.on >= today && !(inDeal(j) && (d.key === 'listedOn' || d.key === 'estListingOn')) && (!KEY_SKIP[d.key] || (d.key === 'pitchedOn' && j.type === 'pitch' && j.stage === 'Pitch')) && DATE_LABEL[d.key] && !(d.key === 'exclusiveExpiresOn' && d.on > addDays(today, EXCL_DAYS));
    }).map(function (d) { return { key: d.key, label: dateLabel(d.key, true, j.kind), on: d.on }; }).sort(function (a, b) { return a.on < b.on ? -1 : a.on > b.on ? 1 : 0; });
  }
  function lineOf(j, code) { return ((j && j.match) || []).filter(function (m) { return m.code === code; })[0] || null; }
  /* "Last seen on Elliman Dec 20" for an open listing Elliman stopped showing, else '': the Errors line M44 (match-check.js), or M9 which takes it in
     when the exclusive has ended too (offSince, kept when that line is dismissed: it was the exclusive that was answered), in the same words, for its page */
  function offElliman(j) {
    var on = (j && j.offSince) || [lineOf(j, 'M44'), lineOf(j, 'M9')].map(function (m) { return m && m.values && day(m.values.lastSeen); }).filter(Boolean)[0];
    return on ? 'Last seen on Elliman ' + fmtDay(on) : '';
  }
  /* the listing's page on elliman.com, or null where it only opens "Page not found": an address in its old form, or a listing its site has stopped
     showing (M44, which clears by itself). That page shows the listing; nobody changes it there */
  function ellimanPage(j) {
    var u = String((j && j.listingUrl) || '');
    return /^https:\/\/www\.elliman\.com\//.test(u) && !/\/sales\/detail\//.test(u) && !offElliman(j) && !(j.stage === 'Prep' && !j.deId) ? u : null;   // in prep and not on Elliman yet: a link typed here is an earlier sale's
  }
  /* where Elliman has it, in a phone's few words, { text, soon }: "Elliman: active", "Elliman: last seen Dec 20", "Elliman: not linked" (soon: one that needs a look) */
  function ellimanWord(j) {
    var off = offElliman(j), w = deLabel(j.deStatus), due = DE_EXPECTED.indexOf(j.stage) !== -1;
    if (off) return { text: off.replace(/^Last seen on Elliman/, 'Elliman: last seen'), soon: true };
    if (w) return { text: 'Elliman: ' + w.charAt(0).toLowerCase() + w.slice(1), soon: false };
    return { text: 'Elliman: ' + (j.deId ? 'no status' : due ? 'not linked' : 'not on it yet'), soon: due };
  }
  function keyDate(j, today) {
    if (!j) return null;
    var m34 = lineOf(j, 'M34');
    if (m34 && m34.values && m34.values.ccOn) { var cc = day(m34.values.ccOn); return { kind: 'late', label: 'Contract closing', on: cc, text: 'Contract closing ' + fmtDay(cc) + ', late' }; }
    var m9 = j.type !== 'development' && lineOf(j, 'M9'), ex = m9 && m9.values && day(m9.values.exclusiveExpiresOn);
    if (ex) return { kind: 'late', label: 'Exclusive ended', on: ex, text: 'Exclusive ended ' + fmtDay(ex), ended: true };
    if (j.type === 'development') {
      var n = j.next; if (!n) return null;
      return { kind: n.overdue ? 'late' : 'next', label: n.label, on: n.on || null, text: 'Next: ' + n.label + (n.on ? ', ' + fmtDay(n.on) : '') + (n.overdue ? ', overdue' : '') };
    }
    var a = aheadDates(j, today)[0];
    if (a) return { kind: 'soon', label: a.label, on: a.on, text: a.label + ' ' + (a.on === today ? 'today' : fmtDay(a.on)) };
    if (j.type === 'pitch') return { kind: 'soft', label: 'Pitched', on: j.pitchedOn || null, text: j.stage === 'Not won' ? 'Not won' : j.pitchedOn ? (j.pitchedOn > today ? 'Pitch ' : 'Pitched ') + fmtDay(j.pitchedOn) : 'Lead' };
    if (inDeal(j)) return { kind: 'soft', label: '', on: null, text: 'No closing date' };
    if (j.stage === 'Live' && !j.goneSince) {   // a unit Elliman has stopped showing is never said to be active
      var l = (j.dates || []).filter(function (d) { return d.key === 'listedOn' && d.on <= today; })[0];
      if (l) return { kind: 'soft', label: 'Active since', on: l.on, text: 'Active since ' + fmtDay(l.on) };
    }
    return null;
  }
  function closingDate(j, today) {
    var k = keyDate(j, today);
    if (!j || !inDeal(j) || j.type === 'rental' || k.kind === 'late') return k;   // a rental's CC Date isn't a closing (M34)
    var cc = (j.dates || []).filter(function (d) { return d.key === 'ccOn' && d.on && !d.old; })[0];
    if (!cc) return { kind: 'soft', label: '', on: null, text: 'No closing date' };
    return cc.on < today ? { kind: 'soft', label: 'Contract closing', on: cc.on, text: 'Closing was due ' + fmtDay(cc.on) }
      : { kind: 'soon', label: 'Contract closing', on: cc.on, text: 'Contract closing ' + (cc.on === today ? 'today' : fmtDay(cc.on)) };
  }
  /* the developments with a step past its date: the one count of them, for the Overview and New Dev (each gives the developments it lists) */
  function lateDevs(jobs) { return (jobs || []).filter(function (j) { return j.type === 'development' && !!j.next && !!j.next.overdue; }); }
  /* comingUp(jobs, today, days) → { late: [line], devLate: [job], soon: [line] }, a line = { job, label, on } (ended: true for an exclusive).
     late: sales past their contract closing and exclusives that ended, oldest first. devLate: lateDevs (the
     page says them as one line, so months-old steps aren't a standing red list). soon: every deal date and
     development step from today through today + days, soonest first. */
  function comingUp(jobs, today, days) {
    var end = addDays(today, days == null ? 14 : days), out = { late: [], devLate: lateDevs(jobs), soon: [] };
    var byOn = function (a, b) { return a.on < b.on ? -1 : a.on > b.on ? 1 : String(a.job.name).localeCompare(String(b.job.name)); };
    (jobs || []).forEach(function (j) {
      var k = keyDate(j, today);
      if (k && k.kind === 'late') { if (j.type !== 'development') out.late.push(Object.assign({ job: j, label: k.label, on: k.on }, k.ended ? { ended: true } : {})); }
      // a step left unticked months ago doesn't hide the one that is due next
      if (j.type === 'development') { var s = k && k.kind === 'next' ? k : k && j.upcoming; if (s && s.on && s.on >= today && s.on <= end) out.soon.push({ job: j, label: s.label, on: s.on }); return; }
      aheadDates(j, today).forEach(function (d) { if (d.on <= end) out.soon.push({ job: j, label: d.label, on: d.on }); });
    });
    out.late.sort(byOn); out.soon.sort(byOn);
    return out;
  }
  /* a date in words, the same on the Overview's cards (with its weekday), on a listing's row and on Resell */
  var DATE_KEY = {}; Object.keys(DATE_LABEL).forEach(function (k) { DATE_KEY[DATE_LABEL[k][1]] = k; if (RENT_DATE[k]) DATE_KEY[RENT_DATE[k][1]] = k; });
  function dayWord(on, today, weekday) { return on === today ? 'today' : weekday ? WD().date(on, { weekday: true, year: on.slice(0, 4) !== today.slice(0, 4) }) : fmtDay(on); }
  function aheadWords(label, on, today, weekday) {
    var k = DATE_KEY[label];
    return (k === 'ccOn' ? 'Closes' : k === 'exclusiveExpiresOn' ? 'Exclusive ends' : label + (k ? '' : ',')) + ' ' + dayWord(on, today, weekday);   // a development's step is a name, so a comma after it
  }
  function lateWords(k, step) { return step ? k.label + (k.on ? ' was due ' + fmtDay(k.on) : ' is late') : k.ended ? 'Exclusive ended ' + fmtDay(k.on) : 'Closing was due ' + fmtDay(k.on); }
  /* a row's one date, { text, tone }: 'late', 'soon' (inside `days`), else '' */
  function dateLine(j, today, days) {
    var k = closingDate(j, today); if (!k) return { text: '', tone: '' };
    var near = (k.kind === 'soon' || k.kind === 'next') && !!k.on && comingUp([j], today, days).soon.some(function (x) { return x.on === k.on; });
    return { text: k.kind === 'late' ? lateWords(k, j.type === 'development') : k.kind === 'soon' ? aheadWords(k.label, k.on, today) : k.text || '', tone: k.kind === 'late' ? 'late' : near ? 'soon' : '' };
  }
  function roomsOf(j) { return String(j.rooms || '').replace(/^0 bd/, 'studio').replace(' bd', ' bed').replace(' ba', ' bath').replace(' · ', ', '); }
  /* "Thu, Dec 17": a date with its weekday, for the Coming up list */
  function fmtWeekday(s) { if (!s) return ''; var d = new Date(day(s) + 'T12:00:00'); return WD().date(d, { weekday: true }); }

  /* the agents on a development: those on any of its listings (each carries its development's id), and its own when it is one house
     (its job takes its house's). Suggested agents don't count. `jobs` = anything with { devProjectId, agentIds } or a development job. */
  function devAgentIds(devId, jobs) {
    var out = [];
    (jobs || []).forEach(function (j) {
      if (!j || !(j.devProjectId === devId || (j.type === 'development' && j.id === devId))) return;
      (j.agentIds || []).forEach(function (a) { if (out.indexOf(a) === -1) out.push(a); });
    });
    return out;
  }

  return { DATE_KEY: DATE_KEY, leftOver: leftOver, oldWord: oldWord, dayWord: dayWord, aheadWords: aheadWords, lateWords: lateWords, dateLine: dateLine, roomsOf: roomsOf, ellimanWord: ellimanWord, ellimanPage: ellimanPage, devAgentIds: devAgentIds, keyDate: keyDate, closingDate: closingDate, offElliman: offElliman, lateDevs: lateDevs, comingUp: comingUp, fmtWeekday: fmtWeekday, STAGES: STAGES, DEV_KEYS: DEV_KEYS, DEV_LABEL: DEV_LABEL, deLabel: deLabel, day: day, today: today, mondayOf: mondayOf,
    HOMES: HOMES, onceEach: onceEach, lotHomes: lotHomes, homesOf: homesOf, homeNo: homeNo, buildJobs: buildJobs, devJob: devJob, coversOf: coversOf, isLiveDev: isLiveDev, activeMatch: activeMatch, isArchived: isArchived, archivedWork: archivedWork, STALE_LABEL: STALE_LABEL, syncOf: syncOf, overviewStats: overviewStats, taskFlags: taskFlags,
    recentChanges: recentChanges, runReason: runReason, syncHealth: syncHealth, asanaHealth: asanaHealth, syncedAgo: syncedAgo, asanaStatus: asanaStatus, matchByJob: matchByJob, looseMatch: looseMatch,
    chipOf: chipOf, fmtDay: fmtDay, fmtDayYear: fmtDayYear, stageWord: stageWord, isBuilding: isBuilding, droppedOn: droppedOn, goneNow: goneNow, stageShown: stageShown, offReason: offReason, offFrom: offFrom, fmtWhen: fmtWhen, apptOf: apptOf, money: money,
    dateLabel: dateLabel, changeTitle: changeTitle, fieldLabel: fieldLabel, postsOf: postsOf, mayAlsoRent: mayAlsoRent, alsoRentPath: alsoRentPath, alsoRent: alsoRent, alsoRentWord: alsoRentWord, DATE_LABEL: DATE_LABEL };
});
