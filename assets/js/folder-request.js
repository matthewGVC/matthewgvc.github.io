/* ============================================================
   FOLDER REQUEST — what the job page, the Add a property page and the Errors page
   share when they ask the desktop helper to make a property's Drive folder
   (stage 9, migration 0033 folder_requests).

     Who may ask is GVC_SEES.can(who, 'folders') (who-sees.js: owner, admins and ops, an ops manager in their own markets; never
     an agent or marketing; the database's may_ask_folder_for() says the same). Nothing here tests a role.
     GVC_FOLDER_REQUEST.tidy(s)            → the text trimmed, runs of spaces made one
     GVC_FOLDER_REQUEST.rowOf({ market, type, address, unit, town, propertyId, startListing, pointPerson, fresh })
                                           → the folder_requests row to insert, every text tidied the same way
                                             everywhere (the database's one-open-ask-per-place index compares the
                                             strings, so the scan, the Errors line and the page must agree).
                                             start_listing and point_person (migration 0044) are on the row only
                                             for startListing with a point person and no propertyId; every other
                                             row is the one it always was. fresh_folder (0049) is on it only for `fresh`
                                             with a propertyId: a clean year folder for a listing already here
     GVC_FOLDER_REQUEST.fits({ market, type, unit, town }, folder) → where a home's folder sits (its last year folder
                                             aside): 'ok' under this market's folder for the type, exactly as deep as one
                                             home's and, given a town, not under another town's; 'other' under New Jersey's folder for the other type; else 'no'.
                                             The page and the desktop app both ask it before a fresh folder (D166)
     GVC_FOLDER_REQUEST.onThisYears(row, year) → is the listing already on a year folder of its own kind and that year
     GVC_FOLDER_REQUEST.nyYear(when)       → the New York year of an instant (now with none)
     GVC_FOLDER_REQUEST.STATES             → the request's states in plain words

   Start a listing (R6, part 1). The page's switch is one sync_state row, kind START_KIND, whose detail names the
   markets it is on for: "on:NYC" or "on:NYC,NJ" (sync_state has no other place for them). Both ends use these:
     GVC_FOLDER_REQUEST.startWord(markets)       → that detail, known markets only in markets.js order, or null for none
     GVC_FOLDER_REQUEST.startMarkets(row, now)   → the markets a sync_state row is on for: [] unless it is ok, says
                                                   on and was checked within START_FRESH_MS (15 minutes), so a
                                                   stopped desktop app closes the form by itself
     GVC_FOLDER_REQUEST.STEPS                    → the three lines a listing ask moves through, in order
     GVC_FOLDER_REQUEST.stepStates(req)          → each line's state for a request: done, doing, wait or failed
     GVC_FOLDER_REQUEST.LIVE_STAGES / CLOSED_STAGES → the stages a deal is open in, and the ones it is over in
                                                   (the stage check of migration 0025; a test holds them to it)
   The desktop app writes that sync_state row (asana-write.js, from start-listing.json; off with no file) beside the code that makes the task.

   No Drive, no network, no document. Loads in the browser and in Node (markets.js beside it).
   ============================================================ */
(function (global, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else global.GVC_FOLDER_REQUEST = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';
  var inNode = typeof module === 'object' && module.exports && typeof require === 'function';
  function mk() { return inNode ? require('./markets.js') : (typeof window !== 'undefined' ? window : globalThis).GVC_MARKETS; }

  function tidy(s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); }

  function rowOf(o) {
    o = o || {};
    var row = { market: o.market, type: o.type === 'rental' ? 'rental' : 'resale', address: tidy(o.address), unit: tidy(o.unit) || null, town: tidy(o.town) || null };
    if (o.propertyId) { row.property_id = o.propertyId; if (o.fresh === true) row.fresh_folder = true; }
    else if (o.startListing === true && tidy(o.pointPerson)) { row.start_listing = true; row.point_person = tidy(o.pointPerson); }
    return row;
  }

  function rules() { return inNode ? require('./drive-rules.js') : (typeof window !== 'undefined' ? window : globalThis).GVC_DRIVE_RULES; }
  function places() { return inNode ? require('./places.js') : (typeof window !== 'undefined' ? window : globalThis).GVC_PLACES; }
  function fits(o, folder) {
    var m = mk().get(o.market), R = rules(), p = R.freshBase(String(folder || '').replace(/[\\/]+/g, '/').replace(/^\/|\/$/g, ''));
    if (!m) return 'no';
    var below = function (root) { return root && p.toLowerCase().indexOf(root.toLowerCase() + '/') === 0 ? p.slice(root.length + 1).split('/') : null; };
    var rental = o.type === 'rental', mine = below(rental ? m.folders.rental : m.folders.resale);
    if (!mine) return m.folders.rental !== m.folders.resale && below(rental ? m.folders.resale : m.folders.rental) ? 'other' : 'no';
    if (mine.some(R.isPaperwork)) return 'no';
    // exactly as deep as the home's own folder: a building's or a town's is not the home's, nor is one inside it (…/12 Elm St/Photos)
    var byTown = m.needsTownFolder && !rental;
    if (mine.length !== (byTown || (m.buildingFolders && tidy(o.unit)) ? 2 : 1)) return 'no';
    return byTown && o.town && !places().sameTown(mine[0], o.town) ? 'no' : 'ok';
  }
  function nyYear(when) {
    var t = when == null ? new Date() : new Date(when);
    return Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric' }).format(isNaN(t) ? new Date() : t));
  }
  function onThisYears(row, year) {
    var R = rules(), last = String((row && row.drive_folder) || '').split(/[\\/]/).pop();
    return R.LISTING_FOLDER.test(last) && last.indexOf(R.freshName(row.kind, year)) === 0;
  }

  var START_KIND = 'start-listing', START_FRESH_MS = 15 * 60 * 1000;
  function known(list) {
    var codes = mk().CODES, want = (Array.isArray(list) ? list : []).map(String);
    return codes.filter(function (c) { return want.indexOf(c) !== -1; });
  }
  function startWord(markets) { var m = known(markets); return m.length ? 'on:' + m.join(',') : null; }
  function startMarkets(row, now) {
    if (!row || row.ok !== true || typeof row.detail !== 'string') return [];
    var m = /^on:([A-Z]+(?:,[A-Z]+)*)$/.exec(row.detail), at = Date.parse(row.checked_at);
    var t = now == null ? Date.now() : +new Date(now);
    if (!m || !isFinite(at) || Math.abs(t - at) >= START_FRESH_MS) return [];
    return known(m[1].split(','));
  }

  /* a listing ask's three lines. `step` is the desktop app's own word for how far it has got (0044): none yet,
     folder, sending (the Asana task is being asked for), task, listing */
  var STEPS = [
    { key: 'folder', name: 'Make the folder', done: 'Folder made', doing: 'Making the folder', failed: 'The folder was not made' },
    { key: 'task', name: 'Make the Asana task', done: 'Asana task made', doing: 'Making the Asana task', failed: 'The Asana task was not made' },
    { key: 'listing', name: 'Make the listing', done: 'Listing made', doing: 'Making the listing', failed: 'The listing is not ready' }
  ];
  var REACHED = { folder: 1, sending: 1, task: 2, listing: 3 };
  function stepStates(req) {
    var n = (req && REACHED[req.step]) || 0, failed = !!req && req.status === 'failed', over = !!req && req.status === 'done';
    if (over && !n) n = 1;   // done with no step: the folder was made and the listing was never started
    return STEPS.map(function (s, i) {
      if (i < n) return 'done';
      if (i > n) return 'wait';
      return failed ? 'failed' : over ? 'wait' : 'doing';
    });
  }

  var LIVE_STAGES = ['Pitch', 'Prep', 'Live', 'Accepted offer', 'In contract'], CLOSED_STAGES = ['Sold', 'Rented', 'Off market', 'Archived'];

  var STATES = { waiting: 'Waiting to be made', working: 'Making the folder', done: 'Made', failed: 'Not made' };

  return { tidy: tidy, rowOf: rowOf, STATES: STATES, START_KIND: START_KIND, START_FRESH_MS: START_FRESH_MS, startWord: startWord, startMarkets: startMarkets,
    fits: fits, nyYear: nyYear, onThisYears: onThisYears, STEPS: STEPS, stepStates: stepStates, LIVE_STAGES: LIVE_STAGES, CLOSED_STAGES: CLOSED_STAGES };
});
