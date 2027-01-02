/* ============================================================
   MATCH CHECK — where Asana, DE, Drive and Matt's own values disagree
   (spec §5, plan §8b, D60, D63, D69, D71, D74, D76, D78).

   It only reports: nothing here changes a job.

     check(job, ctx) → [{ code, key, text, values, fixAt, who, since }]
       job   a properties row (stage, asana snapshot, milestones, de, de_stage,
             de_listing_id, core, drive_folder, folder_state, scan), or a
             dev_projects row (asana_project_gid, next_milestone.early)
       ctx   { asana, de, scan, drive, roster, initials, people, now, prev,
               deListings, library }
             asana    the Asana snapshot (default job.asana); for a development
                      { tasks: [allowlisted 🚧 tasks] } (M12, M13)
             de       DE's snapshot (default job.de)
             scan     the nightly folder scan (default job.scan)
             drive    live Drive, when the page has it: { folderId, folderUrl,
                      found, pieces } (M6's "points elsewhere", M7, M8)
             roster   GVC_ROSTER; initials GVC_ROSTER_INITIALS (browser default:
                      the window's); people asana_people rows, latest only; null: not known, so a line already stored for M16 stays
             now      Date or ISO (default: now); days are New York days
             prev     the stored match ({ list, dismissed, waiting }, default
                      job.match): where the day a mismatch was first found comes from
             deListings  de_listings rows (M19; the helper passes them, the page
                      doesn't, so the page never makes M19 itself)
             library  the workspace rows with no stage (M20; the helper's)
             devs     dev_projects rows (M29; the helper's). deListings and devs null: couldn't be read, so stored M19 and M29 lines stay
             unitSeen when Elliman last showed a building's unit, by any of its numbers (M44; helper/match-store.js); not given for every other job
             deSeen   Map of a de_listings id to its last_seen (M1 on a relisting, and M44; the helper's). null or not given: not known
             homes    the other listings of this home, by place (M43, M7:elliman-other; the helper's)
             sources  this listing's source_findings rows (M45; the helper's). null or not given: not known
       code    'M1' … 'M48'
       key     what a dismissal is stored under: the code, or code:part where
               one job can have several (M5:closedOn, M7:drive, M8:showsheet,
               M12:<task gid>, M13:<task gid>, M17:price, M19:<DE id>, M20:<row id>, M29:<dev id>, M30, M31:<task gid>, M32:<property id>, M45:<field>, M46:<section>)
       text    one plain sentence
       values  the sources' values: a dismissal holds while these stay the same
       fixAt   'Asana' | 'DE' | 'Drive' | 'Matt'
       who     names: the Point Person's agents, else the Asana assignee
       since   'YYYY-MM-DD' when known (M1's status change, M8's file), else null
               (merge() fills in the day it was first found)
     A listing's list also carries .waiting = { key: 'YYYY-MM-DD' }: the M1 /
     M23 mismatches still inside their grace that have no status
     date, by the day they were first found (tune-up B1); merge() stores it.

     checkDeListing(row) → M2 item | null    a de_listings row: GVC-listed on DE,
                                             no job (spec §4)
     statusSince(history, stage, saleRent?) → 'YYYY-MM-DD' | null
         the day Asana's stage last became `stage`, from the kept history (S8)
     sectionDisagrees(status, section, stageFromStatus, stageFromSection) → bool (M14)
     applyDismissed(list, dismissed) → list without the items dismissed at
         their current values (dismissed = { [key]: { values, reason, at } })
     merge(prevMatch, list, now) → { match: { list, dismissed, waiting? }, found, cleared, changed }
         the stored shape; since carried over; found / cleared keys for the log;
         waiting (list.waiting) kept only while there is some
     zip5(v), deZip(de)        a zip as five digits; Elliman's zip for a listing (its own, else its link's). Shared with
                               helper/asana-backfill.js and helper/zip-fill.js
     rosterDrift(roster, people, inactive) → [{ name, text }]   D71, not per job
         inactive: names the roster keeps off on purpose (GVC_ROSTER_INACTIVE), never
         "not on the roster"; a DE profile link is expected of agents only (Sales Agents,
         Partners, or a licensed title), not of staff such as Karen Conlon (Matt, 10-30)

   M3, M4 and M22 are the Elliman-against-Asana lines (decision 42): Elliman is the
   public record, so when they disagree Asana lags and gets the fix (fixAt 'Asana').
   Nothing is copied or written. M2 has two halves: "Asana task gone" and "On DE, not
   in Asana"; a Live deal that was never on Elliman raises nothing (2026-12-11), one that has gone from it is M44.
   M3 compares DE with Asana's Current Price only (never the Original Price
   fallback), and is skipped when the job's kind and Asana's Sale/Rent
   disagree (a linking problem, not a price one). A price changed from the listing's page is the
   other way round: Elliman is what to fix, and M22 says nothing while that line shows (2027-01-01). M11 fires only when Asana
   names an agent who is not among the confirmed ones (a subset is fine).

   No line where there is nothing left to do (2026-12-28): M1 once Elliman itself has stopped showing the listing; M2 for a home
   Elliman shows as sold, rented or closed; M8's "tick it off" half once there is a deal (Prep and Live only).

   Grace periods (globals): Asana ahead of DE 14 days (M1),
   milestone overdue 14 days (M12), file on Drive 7 days (M8), dates 3 days (M5).
   M1 counts its grace from Asana's status date; with none (the
   first runs after go-live), from the day the mismatch was first found.
   A listing the workspace itself sent from Active back to In Prep to List (asana.relistAt, R11b) while Elliman still shows it Active is
   the one case where Elliman is ahead and Elliman is what to fix: 14 days from the day of the move, nothing written while it waits, and
   then only while Elliman's row was seen in the last 7 days (its feeds drop a listing without a word, and de_stage is never cleared).
   With deSeen not known, a line already stored stays and none is made.
   M5 compares closing dates only: DE publishes no listing date (its feeds have
   closeDate and nothing else, checked 2026-10-21), so there is no listed half.
   M12 on a task ticked ahead of its date says so, rather than "open".
   M8 never checks "Send Just Listed Email" (D74).
   Off market (D88): prep often happens while a listing is off market, so the
   folder checks (M6, M18) and the kit check (M8) apply as from Prep; M13 (the
   task ticked while checklist steps are open) doesn't, since a listing taken
   off the market is often closed with its steps left open.
   M4 counts DE's 0 sq ft and 0 baths as blank (DE sends 0 for most co-ops);
   DE's 0 beds is a studio and is compared.

   Deeper checks (Matt, 2026-10-21; the discrepancy hunt of that day):
     M18  No folder is linked, but the nightly scan found one on Drive that looks
          like this job's (scan.candidate, helper/scan.js, the same matching as
          the Link folder suggestions). Takes M6's place; fix in the workspace.
          Never a development's own folder, for one of its houses (2026-12-28).
          A guess by the AI pass (scan.candidateBy 'ai', D123) says so, with the
          model's reason (candidateWhy): check it before linking.
     M19  Probably the same listing: a DE listing at the job's building with no
          job (GVC-listed on DE, or any one when the job has no unit), while the
          job isn't on DE; or, for a job on DE, the same unit as the other kind
          (sale vs rental). One line naming both. Key M19:<DE id>.
     M20  A workspace row with no stage and no Asana link (a starter or library
          row) at a job's address and unit (no unit on one side matches too).
          Key M20:<row id>.
     M21  Deal stuck: In contract with Asana's Closing Date (the day it closed)
          more than 7 days gone; or, with no Closing Date and no CC Date, In
          contract more than 120 days (from the CS Date, else the status date)
          or at Accepted offer more than 60. A rental ignores its CC Date.
     M22  Original price: DE's implied original (price / (1 + change % / 100))
          is more than 1% off Asana's Original Price; with Asana's Current Price
          blank and no change on DE, DE's price itself. Never for rentals, or
          with no change % on DE and a Current Price (NJ sends none).
     M23  No date for the stage: Accepted offer with no AO Date, In contract with
          no CS Date, after 7 days from the status change (else from the day
          first found).
     M24  An AO or CS Date dated before the day the listing went back to
          Live, 7 days on: the deal fell through and the date was left.
     M25  Retired 2026-12-11 (Matt's pick B): a deal kept off Elliman is often on
          purpose (waiting to list, pulled for timing, a private sale). Never reused.
     M26  Asana's Zip vs DE's (the DE snapshot's zip, else the one in DE's
          listing link).
     M27  Live and the exclusive ends within the next 14 days (M9 once passed).
     A finished deal (Sold, Rented, or Off market in Graveyard) gets only M1 and M28 (Matt, 2026-12-15).
     M28  Sold or Rented while Asana's listing task is still open (Matt, 2026-10-30:
          held until the team confirms each deal is finished, but listed meanwhile). Not once its
          Listing Status says Complete, ticked or not (Matt, 2026-12-28): Post-Closing keeps the line.
     M29  Listed twice (Matt, 11-03, D141): a listing with no unit at a development's
          street (its name, or GVC_DEV_ADDRESSES), unless the development is that one
          house (dev_projects.house_listing_id, 0024), or the job is another deal on that
          house's place (a repeat listing: d.house_place_id, filled by helper/match-store.js).
          A House 1 / House 2 listing is a unit, never a line; archived jobs and developments
          are left out. Also a house listed again after its development's own listing was lost,
          when the sync didn't move the link itself (d.house_asks, helper/asana/house-again.js):
          two could fit, or a person chose the link; or two listings of the house are open at once. Key M29:<dev id>.
     M30  A name the helper can't fix (stage 2, decision 38): Asana's task name, read by
          GVC_NAME.ruleName, isn't one the rule is sure of (the reason is in the line). Runs for
          our own purchase too; not for a Lead (Pitch: narrowed 2026-12-28), no stage, Archived, an imported past
          deal (core.history, stage 4: a finished record, no checks at all) or an Elliman-only
          unit. A name the rule can fix gives no line: the helper's name fix does that. fixAt Asana, goes to Matt.

     M31  Property Type (stage 3, decision 17): a deal with a stage and an Asana task whose
          ℹ️ Property Type holds none of the types (Co-op, Condo, Cond-op, Townhouse, Single Family Home, Land,
          Commercial, Industrial, Mixed Use) or more than one of them. Other values beside one (Residential)
          don't count. Values { have }. fixAt Asana, goes to Matt. Key M31:<task gid>.
     M32  Folder name (stage 3): a linked deal whose scan.folderRule.want (the folder the standard
          wants, stored by the nightly scan) isn't its drive_folder less a last year folder
          (GVC_DRIVE_RULES.freshBase, as helper/backfill/check.js compares), or whose folderRule.renames isn't
          empty. Never for a missing empty folder, a deal with no want (a development's unit) or no
          folder. fixAt Drive, goes to Matt. Key M32:<property id>.
     M33  Closing Date ahead (stage 6, decision 44): Asana's Closing Date is filled only on the
          day it closes, so one after today is a mistake (the expected day goes in CC Date). Any
          deal kind and stage checkListing reaches, Sold too. Read against today, never the
          stored planned flag. Key M33.
     M35  Folder would go here (stage 9, decision 25): a deal in Prep, Live, Accepted offer or In contract
          with no folder linked and no folder found, whose scan.wouldGo (helper/scan.js, from folder-where.js)
          says where the standard would put one. Takes M6's place. A deal on a development, a Pitch, and any deal
          past In contract never gets it (M6 stays). Its Make its folder queues a folder_requests row (owner, admins and ops).
          Values { path, type, address, unit, town, why, certain, stage }. fixAt Drive.
     M43  No zip code (R10): an open listing (Prep, Live, Accepted offer, In contract) whose Asana task has the Zip field, blank. Not a home still being built (its task in TJ New Dev).
          No line when the task has no such field. Values { de } (Elliman's zip, or null). fixAt Asana.
          When Elliman's, a typed one and those of the home's other listings (ctx.homes) aren't all one zip, the line says so and values.disagree lists them.
     M44  Gone from Elliman (2026-12-22): an open listing (Live, Accepted offer, In contract) whose own Elliman row (de_listing_id, so it was there
          once) was last seen more than 3 days ago, while the feed itself was read in the last 36 hours. A development's unit with no Asana task is
          checked too. Not in the 14 days after the workspace sent it back to Prep to relist (asana.relistAt). With deSeen not known, a line already
          stored stays and none is made. While it stands, M1 never says what Elliman "still" shows. When the
          exclusive has ended too, M9 says both and this line is left out. Values { lastSeen }. fixAt DE.
     M45  Doesn't match its source (2026-12-27): a check of the signed papers and the public record found Asana wrong or blank, and only a person can
          change it there. One row of source_findings (migration 0061) each: { field, asana_field, had, says, fix }. The line stands on an open listing while
          Asana still holds what it held then (had, null for blank), so it goes by itself at the sync after somebody changes it, to anything.
          With sources not known, a line already stored stays and none is made. Values { field, had }. fixAt Asana. Key M45:<field>.
     M48  A section of a listings project renamed (2027-01-01): the listing's Asana section isn't a name the workspace knows. "TJ New Dev" above all: a home
          being built would show as a listing of its own. Values { section }. (M47 is a linked Asana project that is gone.)
     M46  A section agents don't see (2027-01-01): a development's schedule has a section who-sees.js doesn't know (renamed, new, or none), so its steps are
          hidden from agents until it has one of the usual names. One line a section, never for Purchase / Acquisition. Values { section, steps }. Key M46:<section>.
     M47  Its Asana project can't be read (2027-01-01): Asana says a live development's linked project is deleted (404) or won't open it for us (403);
          ctx.lost { why: 'deleted' | 'shut', project, on (the day it was first lost, so an answer given to one loss doesn't hide the next) }, after two reads
          that say so (helper/asana/apply.js). Alone, with no M12 or M13 beside it. Values the same. fixAt Matt. Key M47.
     M34  Contract closing passed (stage 6, decision 45): a sale at Accepted offer or In
          contract whose CC Date is more than 3 days gone with no Closing Date. Not a rental. Key M34.

   Places and deals (0025): a deal at the Pitch stage (an Asana Lead), our own purchase
   (side 'buy') and a development's unit made from Elliman with no Asana task
   (GVC_PLACES.ellimanOnly: helper/dev-units.js, decision 72) get no lines from checkListing;
   developments are checked as before.

   Needs asana-map.js and job-facts.js (loaded first in the browser), and address-aliases.js,
   property-library.js, dev-addresses.js and places.js (read when a check runs).
   Loads in the browser (window.GVC_MATCH) and in Node (require).
   Tested by scripts/test-match-check.js.
   ============================================================ */
(function (global, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./asana-map.js'), require('./job-facts.js'), require('./kit-track.js'), global,
      function () { return { A: require('./address-aliases.js'), P: require('./property-library.js'), D: require('./dev-addresses.js'), G: require('./places.js'), N: require('./naming.js'), R: require('./drive-rules.js'), M: require('./markets.js'), S: require('./who-sees.js') }; });
  } else global.GVC_MATCH = factory(global.GVC_ASANA, global.GVC_FACTS, global.GVC_KIT, global, function () {
    return { A: global.GVC_ADDR, P: global.GVC_PROPS, D: global.GVC_DEV_ADDRESSES, G: global.GVC_PLACES, N: global.GVC_NAME, R: global.GVC_DRIVE_RULES, M: global.GVC_MARKETS, S: global.GVC_SEES };
  });
})(typeof window !== 'undefined' ? window : globalThis, function (MAP, F, KIT, global, libs) {
  'use strict';

  var DE_SEEN_DAYS = 7;   // as workspace-data.js alsoRent asks (RENT_SEEN_DAYS)
  var OFF_DAYS = 3, FEED_HOURS = 36;   // M44; 36 hours as workspace-data.js syncHealth
  var GRACE_AHEAD = 14, GRACE_OVERDUE = 14, GRACE_FILE = 7, DATE_SLACK = 3;
  var GRACE_CLOSING = 7, GRACE_CC = 3, STUCK = { 'In contract': 120, 'Accepted offer': 60 }, GRACE_STAGE_DATE = 7, GRACE_FELL_BACK = 7, EXCL_SOON = 14, PRICE_SLACK = 0.01;
  var PROPERTY_TYPES = ['Co-op', 'Condo', 'Cond-op', 'Townhouse', 'Single Family Home', 'Land', 'Commercial', 'Industrial', 'Mixed Use'];   // Asana's building types as its Property Type offers them (Matt, 2026-12-15: "match prop type rule"): Cond-op is a condop (a co-op with condo rules, Ayuen 2026-12-14); Multi-family isn't an Asana option; Residential, Resale and New Development are tags beside one
  /* Ayuen's Asana rules (meeting of 2026-12-14): a lost listing goes to Graveyard and needs nothing more done;
     a home offered for both sale and rent is one Asana task, a sale, until the owner settles on renting;
     Nicole Sobol's rentals are never put in Asana (only her sales are) */
  var NO_ASANA_RENTALS = ['nicole sobol'];
  function graveyard(a) { return !!a && /graveyard/i.test(String(a.status || '')); }
  var CLOSED = ['Sold', 'Rented', 'Off market', 'Archived'];
  var DEAL = ['Accepted offer', 'In contract'], OPEN = ['Prep', 'Live'].concat(DEAL);
  var STAGE_FIELD = { 'Accepted offer': ['🗓️ AO Date', 'AO Date'], 'In contract': ['🗓️ CS Date', 'CS Date'] };
  var DE_WORDS = { Active: 'Active', ActiveUnderContract: 'Contract signed', Pending: 'Pending' };
  function WS() { return typeof module === 'object' && module.exports && typeof require === 'function' ? require('./workspace-data.js') : window.GVC_WS; }   // which dates a lost deal left behind
  function WD() { return typeof module === 'object' && module.exports && typeof require === 'function' ? require('./words.js') : window.GVC_WORDS; }   // writes every date
  var RANK = { 'Prep': 0, 'Live': 1, 'Accepted offer': 2, 'In contract': 3, 'Sold': 4, 'Rented': 4, 'Off market': 5 };
  var PREP_ON = ['Prep', 'Live', 'Accepted offer', 'In contract', 'Sold', 'Rented', 'Off market'];   // M6 / M18 (D88)
  var ONCE_LIVE = ['Live', 'Accepted offer', 'In contract', 'Sold', 'Rented'];
  var STAGE_DATE = { 'Live': 'listedOn', 'Accepted offer': 'acceptedOfferOn', 'In contract': 'contractOn',
    'Sold': 'closedOn', 'Rented': 'closedOn', 'Off market': 'offMarketOn' };
  var PIECE_STEPS = KIT.STEPS.pieces;                    // step name patterns live in kit-track.js
  var NEVER_FILE = KIT.STEPS.neverFile;                 // built in DE StudioPro, no file (D74)
  /* M8 checks a piece only when it has its own Asana step (PIECE_STEPS). A scan that stores pieces
     keyed by piece (the nightly scan since Slice 3, or the page's live Drive read) covers every kit
     piece (KIT.KEYS); an older stored scan without them covered only these four. */
  var SCANNED = ['floorplan', 'showsheet', 'photos', 'brochure'];
  var FIX1 = 'Have it changed on DE, or correct the stage in Asana.';
  var PIECE_LABEL = { showsheet: 'show sheet', floorplan: 'floorplan', photos: 'edited photos', postcard: 'postcard', brochure: 'brochure' };   // M8's words for a piece
  var FACT_LABEL = { price: 'the price', originalPrice: 'the original price', beds: 'beds', baths: 'baths', halfBaths: 'half baths', sqft: 'sq ft' };

  /* ---------- small helpers ---------- */
  function firstSeen(list) {   // earliest modified date among a piece's current files, else null
    var out = null;
    (list || []).forEach(function (f) { var t = f && !f.archived && f.modified ? Date.parse(f.modified) : NaN; if (!isNaN(t) && (out === null || t < out)) out = t; });
    return out === null ? null : new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(out));   // New York's day
  }
  function empty(v) { return v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length); }
  /* a field of Asana's as one string to compare: a date as its day, a list in one order; null for blank (M45) */
  function asanaSays(v) {
    if (empty(v)) return null;
    if (Array.isArray(v)) return v.map(String).sort().join(', ');
    return /^\d{4}-\d{2}-\d{2}T/.test(String(v)) ? day(v) : String(v).trim();
  }
  /* equal whatever the keys' order (the database hands jsonb back in its own order; egress, 2026-12-14) */
  function sorted(x) {
    if (Array.isArray(x)) return x.map(sorted);
    if (x && typeof x.toJSON === 'function') return x.toJSON();
    if (!x || typeof x !== 'object') return x;
    return Object.keys(x).sort().reduce(function (o, k) { if (x[k] !== undefined) o[k] = sorted(x[k]); return o; }, {});
  }
  function eq(a, b) { return JSON.stringify(sorted(a === undefined ? null : a)) === JSON.stringify(sorted(b === undefined ? null : b)); }
  function day(v) { return v ? String(v).slice(0, 10) : null; }
  function today(now) { return MAP.localDay(now ? (typeof now === 'string' ? now : new Date(now).toISOString()) : new Date().toISOString()); }
  function days(a, b) {   // b − a in days
    var p = function (s) { var x = s.split('-'); return Date.UTC(+x[0], +x[1] - 1, +x[2]); };
    return Math.round((p(b) - p(a)) / 86400000);
  }
  function fmtDay(d, now) {
    return WD().date(d, { year: !!now && now.slice(0, 4) !== String(d).slice(0, 4) });
  }
  function trim(n, dp) { return String(+n.toFixed(dp)); }
  function money(v) {
    var n = Number(v);
    if (n >= 999950) return '$' + trim(n / 1e6, 3) + 'M';
    if (n >= 1e5) return '$' + trim(n / 1e3, 1) + 'K';
    return '$' + Math.round(n).toLocaleString('en-US');
  }
  function num(v) { return Number(v).toLocaleString('en-US'); }
  function fmtFact(field, v) {
    if (field === 'price' || field === 'originalPrice') return money(v);
    if (field === 'sqft') return num(v);
    return Array.isArray(v) ? v.join(', ') : String(v);
  }
  function stagePhrase(s) {
    return { 'Prep': 'in Prep', 'Accepted offer': 'at Accepted offer', 'In contract': 'in contract', 'Off market': 'off market' }[s] || s;
  }
  function personKey(name) {
    var w = String(name || '').toLowerCase().replace(/[^a-z\s'-]/g, ' ').split(/\s+/).filter(Boolean);
    return w.length ? w[0] + ' ' + w[w.length - 1] : '';
  }
  function plainName(s) { return String(s || '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().toLowerCase(); }
  /* "400 E 59TH ST" → "400 E 59th St" */
  function titleStreet(s) {
    return String(s || '').replace(/[,\s]+$/, '').trim().split(/\s+/).map(function (w) {
      if (/^\d+(ST|ND|RD|TH)$/i.test(w)) return w.toLowerCase();
      if (/^[NSEW]$/i.test(w) || /\d/.test(w)) return w.toUpperCase();
      return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
    }).join(' ');
  }
  /* a zip as five digits: five as they are, a ZIP+4's first five, or four that lost their zero ("7701" from a number field is "07701").
     Anything else, "100210" too, is no zip: never cut down to one */
  function zip5(v) {
    if (v === null || v === undefined || v === '') return null;
    var s = String(v).trim();
    if (/^\d{4}$/.test(s)) return '0' + s;
    var m = /^(\d{5})(-\d{4})?$/.exec(s);
    return m ? m[1] : null;
  }
  /* Elliman's own zip for a listing: the snapshot's, else the five digits that end its link; else null */
  function deZip(de) { return de ? zip5(de.zip) || zip5((/-(\d{5})\/[^\/]+\/?$/.exec(de.listingUrl || '') || [])[1]) : null; }
  function folderIdOf(url) {
    var m = /\/folders\/([\w-]+)/.exec(url || '') || /[?&]id=([\w-]+)/.exec(url || '');
    return m ? m[1] : null;
  }

  /* ---------- S8: the day Asana's stage became the current one ---------- */
  function statusSince(history, stage, saleRent) {
    var hist = (history || []).filter(function (h) { return h && h.at && (h.type === 'status' || h.type === 'section'); });
    var useStatus = hist.some(function (h) { return h.type === 'status'; });
    hist = hist.filter(function (h) { return h.type === (useStatus ? 'status' : 'section'); })
      .sort(function (a, b) { return a.at < b.at ? -1 : a.at > b.at ? 1 : 0; });
    var since = null, prev = null;
    hist.forEach(function (h) {
      var r = MAP.stageOf({ fields: { 'Listing Status': h.to, 'Sale/Rent': saleRent || null } });
      if (!r.stage) return;
      if (r.stage === stage && prev !== stage) since = MAP.localDay(h.at);
      prev = r.stage;
    });
    return prev === stage ? since : null;
  }

  /* ---------- M14 (D69, changed by D158): names can differ ("Lead" in "Leads"); stages can't. Within Off market the
     status says why the listing is off (TOTM, Listing Removed, Graveyard), and Asana has one section for all three,
     Graveyard (read 2026-12-18: there is no TOTM or Listing Removed section). So TOTM or Listing Removed in Graveyard is
     not a disagreement, there being no other section they could sit in; every other pair of different names is flagged.
     (R3b, D164: after a move made in the workspace, for a second or two the section is Graveyard while the status is still the old
     one, until Asana's own rule sets it: that one pass is flagged, and rightly, since it is the alarm if that rule ever stops working. R3c, D165:
     the same holds after a bring-back or a deal that fell through, when the section is Active or In Prep to List while the status still reads Graveyard
     or a deal stage.) ---------- */
  function sectionDisagrees(status, section, fromStatus, fromSection) {
    if (!status || !section || !fromStatus || !fromSection) return false;
    if (fromStatus !== fromSection) return true;
    if (fromStatus !== 'Off market' || plainName(status) === plainName(section)) return false;
    return !(plainName(section) === 'graveyard' && /^(totm|listing removed)$/.test(plainName(status)));
  }

  /* ---------- who is on the job ---------- */
  function peopleOf(a, ctx) {
    var roster = ctx.roster || [], initials = ctx.initials || (global && global.GVC_ROSTER_INITIALS) || {};
    var r = MAP.agentsOf({ fields: { '🧑‍💼 Point Person': a.pointPerson || (a.fields || {})['🧑‍💼 Point Person'] || null }, assignee: a.assignee }, initials, roster);
    var byId = {};
    roster.forEach(function (p) { byId[p.id] = p; });
    var names = r.ids.map(function (id) { return byId[id] ? byId[id].name : id; })
      .concat(r.others.map(function (o) { return o.name; }));
    if (!names.length && a.assignee) names = [a.assignee];
    return { agents: r, names: names, byId: byId };
  }

  /* a row's address and unit (property-library's unitOf, plus a unit written as "#204" at the end) */
  function addrOf(P, core) {
    var u = P.unitOf(core || {});
    var m = !u.unit && /^(.*\S)\s*#\s*([A-Za-z0-9-]+)$/.exec(u.address || '');
    return m ? { address: m[1], unit: m[2] } : u;
  }

  /* ---------- M19: a DE listing with no job at the job's building (probably the same listing) ---------- */
  function sameListing(job, rows, stage) {
    var L = libs ? libs() : {}, A = L.A, P = L.P;
    if (!Array.isArray(rows) || !rows.length || !A || !P || CLOSED.indexOf(stage) !== -1) return [];
    var u = addrOf(P, job.core);
    if (!u.address) return [];
    var onDe = !!(job.de_listing_id || job.de), mine = A.unitKey(u.unit), kind = job.kind || null;
    return rows.filter(function (r) {
      var raw = (r && r.raw) || {};
      if (!r || r.property_id || r.ignored || (r.feed && r.feed !== 'featured') || /^(Sold|Rented)$/.test(raw.status || '')) return false;
      if (r.de_listing_id === job.de_listing_id || !raw.street || !A.sameStreet(raw.street, u.address)) return false;
      if (mine && kind === 'sale' && r.kind === 'rental' && A.unitKey(raw.unit) === mine) return false;   // offered for sale and rent: one task, a sale (Ayuen, 2026-12-14)
      if (onDe) return !!r.gvc_listed && A.unitKey(raw.unit) === mine && !!r.kind && !!kind && r.kind !== kind;   // a rental job and Elliman's sale of the unit
      return !!r.gvc_listed || !mine;   // a job with no unit: the DE row at its address even when DE's page check missed it
    }).map(function (r) {
      var raw = r.raw || {}, other = !!(r.kind && kind && r.kind !== kind);
      var mineSays = u.unit ? 'is ' + u.unit + (other ? ', a ' + kind : '') : 'has no unit' + (other ? ' and is a ' + kind : '');
      return { key: 'M19:' + r.de_listing_id,
        text: 'DE has ' + titleStreet(raw.street) + (raw.unit ? ' ' + raw.unit : '') + ' (' + (r.kind || 'listing') + ', ' + (DE_WORDS[raw.status] || raw.status || 'on DE') + ') that isn\'t linked here; this one ' +
          mineSays + '. Probably the same listing: check the unit in Asana, or link the DE listing to this one.',
        values: { deListingId: r.de_listing_id, deUnit: raw.unit || null, deKind: r.kind || null, unit: u.unit || null, kind: kind } };
    });
  }

  function P0(r) { var L = libs ? libs() : {}; return L.P ? addrOf(L.P, r.core) : {}; }

  /* ---------- M20: a row with no stage at the job's address ---------- */
  function libraryTwins(job, rows) {
    var L = libs ? libs() : {}, A = L.A, P = L.P;
    if (!Array.isArray(rows) || !rows.length || !A || !P) return [];
    var mine = addrOf(P, job.core);
    if (!mine.address) return [];
    return rows.filter(function (r) {
      if (!r || r.id === job.id || r.stage || r.asana_gid) return false;
      var o = addrOf(P, r.core);
      if (!o.address || !A.sameStreet(o.address, mine.address)) return false;
      var ua = A.unitKey(mine.unit), ub = A.unitKey(o.unit);
      return !ua || !ub || ua === ub;
    });
  }

  /* ---------- M29: a development at the job's street (the same job twice) ---------- */
  function devTwins(job, devs) {
    var L = libs ? libs() : {}, A = L.A, P = L.P, D = L.D;
    if (!Array.isArray(devs) || !devs.length || !A || !P || job.stage === 'Archived') return [];
    var mine = addrOf(P, job.core);
    if (!mine.address || A.unitKey(mine.unit)) return [];
    return devs.filter(function (d) {
      // the house itself, or another deal on the house's place (a repeat listing), is the same job
      if (!d || d.archived_at || (d.status && d.status !== 'active') || d.house_listing_id === job.id || (d.house_place_id && d.house_place_id === job.place_id)) return false;
      if (job.stage === 'Off market' && job.dev_project_id === d.id && d.house_listing_id) return false;   // the house's earlier listing: the development has moved on to the next
      var f = d.facts || {}, only = D && D.townOf && D.townOf(d.slug);
      if (only && L.G && !L.G.sameTown(only, (job.core || {}).city)) return false;   // its street in the code's list is one other towns have too
      if (f.address && f.town && L.G && !L.G.sameTown(f.town, (job.core || {}).city)) return false;   // started from the form (R12): the same street in another town
      var streets = (D && D.ofDev ? D.ofDev(d) : []).concat(/^\d/.test(d.label || '') ? [d.label] : []);
      return streets.some(function (s) { return A.sameStreet(s, mine.address); });
    });
  }

  /* a short mark that changes when a name does and says nothing of it: a line answered for one name comes back for the next */
  function mark(s) { var n = 5381, t = String(s || ''); for (var i = 0; i < t.length; i++) n = (n * 33 + t.charCodeAt(i)) % 100003; return n; }

  /* the "How we name and file" card a job's naming, folder and Drive lines link to (stage 6, decision 37) */
  function cardOf(job, a) {
    var name = (a && a.name) || '', NM = libs().N, MK = libs().M;
    if (job.dev_project_id) {
      if (/\(House\s*[A-Z0-9]+\)/i.test(name)) return 'multi-build';
      var base = NM && NM.baseName ? NM.baseName(name) : name;
      return / - /.test(base) ? 'development' : 'single-build';
    }
    if (job.kind === 'rental') return 'rental';
    var m = MK && job.market && MK.get ? MK.get(job.market) : null;
    return (m && m.guideCard) || '';
  }

  /* M35: the scan's answer for a deal with no folder (scan.wouldGo), only while it is in one of the four live stages and not on a development */
  var M35_STAGES = ['Prep', 'Live', 'Accepted offer', 'In contract'];
  function wouldGoOf(job, scan, stage) {
    var w = scan && scan.wouldGo;
    if (!w || typeof w !== 'object' || typeof w.path !== 'string' || !w.path) return null;
    if (M35_STAGES.indexOf(stage) === -1 || job.dev_project_id || job.side === 'buy') return null;
    return w;
  }

  /* was Elliman's own row for this listing seen in the last 7 days; with that not known, what the stored check said stands */
  function stillAtElliman(job, ctx, prev) {
    if (!ctx.deSeen) return (prev.list || []).some(function (m) { return (m.key || m.code) === 'M1' && m.fixAt === 'DE'; });
    var seen = Date.parse(job.de_listing_id ? ctx.deSeen.get(job.de_listing_id) : '');
    return seen >= (ctx.now ? +new Date(ctx.now) : Date.now()) - DE_SEEN_DAYS * 864e5;
  }

  /* has Elliman stopped showing this listing: its row is older than 7 days in a feed that is itself being read. What it last said is then out of date,
     so nothing "still says" it (M1). With the read failed (deSeen null), gone unless the line is already stored: a failed read makes no new line */
  function goneFromElliman(job, ctx, prev) {
    if (ctx.deSeen === null) return !stillAtElliman(job, ctx, prev);
    var seen = ctx.deSeen && ctx.deSeen.get(job.de_listing_id), now = ctx.now ? +new Date(ctx.now) : Date.now();
    return !!seen && !isNaN(Date.parse(seen)) && now - feedReadAt(ctx.deSeen) <= FEED_HOURS * 36e5 && !stillAtElliman(job, ctx, prev);
  }

  function samePath(a, b) { var p = function (s) { return String(s || '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase(); }; return !!p(a) && p(a) === p(b); }

  /* M44: the day Elliman last showed an open listing that has since gone from its feed, else null */
  var newestOf = typeof WeakMap === 'function' ? new WeakMap() : null;
  function feedReadAt(seen) {   // when the feed itself was last read: its newest row (worked out once a run)
    var at = newestOf && newestOf.get(seen);
    if (at === undefined || at === null) {
      at = 0;
      seen.forEach(function (v) { var t = Date.parse(v); if (t > at) at = t; });
      if (newestOf) newestOf.set(seen, at);
    }
    return at;
  }
  function offElliman(job, a, ctx) {
    if (['Live', 'Accepted offer', 'In contract'].indexOf(job.stage) === -1 || job.side === 'buy' || !job.de_listing_id || (job.core || {}).history) return null;
    var now = ctx.now ? +new Date(ctx.now) : Date.now(), d = today(ctx.now);
    if (a && a.relistAt && !isNaN(Date.parse(a.relistAt)) && days(MAP.localDay(a.relistAt), d) <= GRACE_AHEAD) return null;
    var stale = ctx.deSeen && now - feedReadAt(ctx.deSeen) > FEED_HOURS * 36e5;
    // not known. A building's unit (unitSeen) keeps its line through a feed that has stopped being read too: nobody has shown it is back (the Overview would say Active)
    if (!ctx.deSeen || (stale && ctx.unitSeen !== undefined)) {
      var old = (((ctx.prev || job.match || {}).list) || []).filter(function (m) { return (m.code === 'M44' || m.code === 'M9') && m.values && m.values.lastSeen; })[0];   // M9 carries it when the exclusive ended too
      return (old && old.values && old.values.lastSeen) || null;
    }
    var seen = ctx.unitSeen || ctx.deSeen.get(job.de_listing_id);
    if (!seen || isNaN(Date.parse(seen)) || stale) return null;
    var last = MAP.localDay(new Date(seen).toISOString());
    return days(last, d) > OFF_DAYS ? last : null;
  }

  /* ---------- a listing ---------- */
  function checkListing(job, ctx) {
    var a = ctx.asana || job.asana || null;
    var de = ctx.de || job.de || null, scan = ctx.scan || job.scan || null, drive = ctx.drive || null;
    var core = job.core || {}, ms = job.milestones || {}, stage = job.stage;
    var now = today(ctx.now), out = [];
    out.waiting = {};
    // M30 first: a name the rule can't read is checked for every deal once it is past a Lead, purchases included, except an
    // Elliman-only unit (no Asana task, so no name). A Lead is often named for its owner until it is a listing (2026-12-28; it was checked too)
    var past = !!core.history;   // an imported past deal: a finished record, no Errors lines (stage 4, decision 31)
    if (stage && stage !== 'Archived' && stage !== 'Pitch' && !past && a && !graveyard(a) && !libs().G.ellimanOnly(job)) {
      var NM = libs().N;
      var rn = NM && NM.ruleName(a.name, { market: job.market, cityHood: (a.fields || {})['📍 City/Hood'], rental: job.kind === 'rental', devHouse: !!job.dev_project_id });
      // a buyer's or a tenant's task can carry a client's name: the line, which is logged too, says neither it nor what is read in it
      var theirs = !!a.fields && (!!a.wasTheirs || !MAP.isGvcListing({ fields: a.fields }));
      if (rn && !rn.sure) out.push({ code: 'M30', key: 'M30', values: theirs ? { h: mark(a.name) } : { name: a.name }, fixAt: 'Asana', since: null,
        who: ['Matt'], toMatt: true, help: cardOf(job, a),
        text: theirs ? "This listing's name in Asana doesn't follow the naming rule. Matt fixes it in Asana." : "Asana's name \"" + a.name + "\" doesn't follow the naming rule (" + rn.why + "). Matt fixes it in Asana." });
    }
    // M44 before the rest: a development's unit with no Asana task can go from Elliman too
    var off = offElliman(job, a, ctx);
    if (off) out.push({ code: 'M44', key: 'M44', text: 'Last seen on Elliman ' + fmtDay(off, now) + (a ? '. Put it back on Elliman, or change its stage in Asana.' : '. If it is still on the market, put it back on Elliman.'), values: { lastSeen: off }, fixAt: 'DE', who: a ? peopleOf(a, ctx).names.slice() : [], since: off });
    // a Pitch deal (a Lead) and our own purchase (side 'buy') are checked for nothing yet; nor is a
    // development's unit made from Elliman with no Asana task, past M44: there is nothing to compare Elliman with (decision 72)
    if (!stage || stage === 'Archived' || stage === 'Pitch' || job.side === 'buy' || past || libs().G.ellimanOnly(job)) return out;
    // the day a mismatch was first found: the stored waiting day, else the stored line's since, else today
    var prev = ctx.prev || job.match || {};
    var firstFound = function (key) {
      if (prev.waiting && prev.waiting[key]) return prev.waiting[key];
      var old = (prev.list || []).filter(function (m) { return (m.key || m.code) === key; })[0];
      return (old && old.since) || now;
    };
    var who = a ? peopleOf(a, ctx) : { names: [], agents: { ids: [], ask: [], others: [] }, byId: {} };
    var add = function (code, key, text, values, fixAt, since, extra) {
      var line = { code: code, key: key || code, text: text, values: values, fixAt: fixAt, who: who.names.slice(), since: since || null };
      if (extra) for (var k in extra) line[k] = extra[k];
      out.push(line);
    };
    var toMatt = function (card) { var e = { who: ['Matt'], toMatt: true }; if (card) e.help = cardOf(job, a); return e; };
    var f = (a && a.fields) || {};
    var aFacts = a ? MAP.factsOf({ fields: f }) : {};
    var msOn = function (k) { return ms[k] && !ms[k].planned ? ms[k].on : null; };
    var deStage = (job.de_listing_id && job.de_stage) || null;   // a stage left from a link since undone is nobody's word
    /* M19 is listed first */
    var same = sameListing(job, ctx.deListings, stage);
    same.forEach(function (m) { add('M19', m.key, m.text, m.values, 'Matt'); });
    /* a table that couldn't be read (null, never just not given) clears nothing: the lines already there stay */
    var keep = function (code) { (prev.list || []).forEach(function (m) { if (m.code === code) add(code, m.key, m.text, m.values, m.fixAt); }); };
    if (ctx.deListings === null && CLOSED.indexOf(stage) === -1) keep('M19');
    /* a grace from a date, else from the day first found (tune-up B1) */
    var graced = function (code, key, sinceDay, grace, textSince, textNoDate, values, fixAt) {
      if (sinceDay) { if (days(sinceDay, now) > grace) add(code, key, textSince, values, fixAt, sinceDay); return; }
      var ff = firstFound(key);
      if (days(ff, now) > grace) add(code, key, textNoDate, values, fixAt, ff);
      else out.waiting[key] = ff;
    };

    if (a) {
      /* M2: the task is gone from Asana (Task 4 sets asana.gone on a full read) */
      if (a.gone) add('M2', 'M2', (a.goneWhy === 'duplicate' ? 'Its Asana task is marked [Duplicate]. Link the one it is a copy of, or take the mark off its name in Asana' : 'Its Asana task is gone. Link the task that took its place, or if there is none, ask Matt to archive the listing') + '.', { asanaGid: a.gid || null }, 'Asana', MAP.localDay(a.gone));

      /* M1: stages disagree; Asana ahead gets 14 days from its status change */
      var since = a.statusSince || msOn(STAGE_DATE[stage]) || null;
      if (deStage && RANK[stage] !== undefined && RANK[deStage] !== undefined) {
        var ar = RANK[stage], dr = RANK[deStage];
        var deAhead = stage === 'Off market' ? (deStage === 'Sold' || deStage === 'Rented') : dr > ar;
        var asanaAhead = stage === 'Off market' ? !deAhead : ar > dr;
        // a home for sale and for rent at once: Asana's For Rent says the deal is the rental's, so the sale is rightly still Active at Elliman
        if (asanaAhead && job.kind === 'sale' && deStage === 'Live' && (stage === 'Accepted offer' || stage === 'In contract') && String(f['Sale/Rent'] || '').trim() === 'For Rent') asanaAhead = false;
        var vals = { asana: stage, de: deStage };
        var moved = stage === 'Prep' && deStage === 'Live' && typeof a.relistAt === 'string' && !isNaN(Date.parse(a.relistAt)) ? MAP.localDay(a.relistAt) : null;
        if (moved) {   // the workspace sent it back to Prep on purpose, so it is Elliman that lags
          if (days(moved, now) > GRACE_AHEAD && stillAtElliman(job, ctx, prev)) add('M1', 'M1', 'Asana says ' + stage + ' since ' + fmtDay(moved, now) + '; DE still says ' + deStage + '. ' + FIX1, vals, 'DE', moved);
        } else if (deAhead) add('M1', 'M1', 'DE says ' + deStage + '; Asana still says ' + stage + '. Change its Listing Status in Asana.', vals, 'Asana');
        else if (asanaAhead && (off || goneFromElliman(job, ctx, prev))) { /* Elliman shows nothing now, so it "still says" nothing: M44 is the line while the listing is open */ }
        else if (asanaAhead && since) {
          if (days(since, now) > GRACE_AHEAD) add('M1', 'M1', 'Asana says ' + stage + ' since ' + fmtDay(since, now) + '; DE still says ' + deStage + '. ' + FIX1, vals, 'DE', since);
        } else if (asanaAhead) {
          var f1 = firstFound('M1');
          if (days(f1, now) > GRACE_AHEAD) add('M1', 'M1', 'Asana says ' + stage + '; DE still says ' + deStage + '. ' + FIX1, vals, 'DE', f1);
          else out.waiting.M1 = f1;
        }
      }
      /* M23: no date for the stage the job is at, 7 days from the status change */
      // not where the state's Asana has no such field (New Jersey and Florida have no AO Date): nobody could fill it
      if (STAGE_FIELD[stage] && Object.prototype.hasOwnProperty.call(f, STAGE_FIELD[stage][0]) && empty(f[STAGE_FIELD[stage][0]])) {
        // a rental's deal dates sit in the same Asana fields; say what they mean for a lease (overhaul 1a)
        var t23 = job.kind === 'rental'
          ? 'Asana says ' + stage + ' but has no ' + (stage === 'In contract' ? 'lease signed' : 'application accepted') + ' date. Fill in ' + STAGE_FIELD[stage][1] + ' there.'
          : 'Asana says ' + stage + ' but has no ' + STAGE_FIELD[stage][1] + '. Fill it in there.';
        graced('M23', 'M23', a.statusSince || null, GRACE_STAGE_DATE, t23, t23, { stage: stage, missing: STAGE_FIELD[stage][1] }, 'Asana');
      }
      /* M21: the deal looks stuck: Closing Date (the day it closed) gone by with the status not moved, or a long time with no date at all.
         Dates are read against `now`, never by the stored planned flag (it goes stale between syncs). */
      var closeOn = ms.closedOn && ms.closedOn.on ? day(ms.closedOn.on) : null;
      var ccOn = ms.ccOn && ms.ccOn.on && WS().leftOver(stage, ms, a.statusSince).ccOn !== 1 ? day(ms.ccOn.on) : null;   // the last deal's closing isn't this one's
      if (DEAL.indexOf(stage) !== -1) {
        if (closeOn) {
          if (stage === 'In contract' && closeOn < now && days(closeOn, now) > GRACE_CLOSING) {
            add('M21', 'M21', 'Asana says it closed on ' + fmtDay(closeOn, now) + ', but its status is still In contract. Move the status in Asana.',
              { stage: stage, closedOn: closeOn, since: null }, 'Asana');
          }
        } else if (job.kind === 'rental' || !ccOn) {   // a CC Date ahead means not stuck; one behind is M34's (a rental's CC Date isn't a closing)
          var s21 = msOn(stage === 'In contract' ? 'contractOn' : 'acceptedOfferOn') || a.statusSince || null;
          if (s21 && days(s21, now) > STUCK[stage]) {
            add('M21', 'M21', (stage === 'In contract' ? 'In contract' : 'At Accepted offer') + ' since ' + fmtDay(s21, now) + ' with no ' + (job.kind === 'rental' ? 'closing date' : 'contract closing date (CC Date)') + ' in Asana, more than ' + STUCK[stage] + ' days. Check where the deal stands, then put its date or its new status in Asana.',
              { stage: stage, closedOn: null, since: s21 }, 'Asana');
          }
        }
        /* M34: a sale's contract closing date (CC Date) is more than 3 days gone and there's no Closing Date */
        if (job.kind !== 'rental' && ccOn && ccOn <= now && !closeOn && days(ccOn, now) > GRACE_CC) {
          add('M34', 'M34', 'The contract closing date in Asana (CC Date) was ' + fmtDay(ccOn, now) + ' and there\'s no Closing Date. If it closed, fill in Closing Date; if not, put the new date in CC Date.',
            { ccOn: ccOn }, 'Asana', ccOn);
        }
      }
      /* M33: Closing Date is filled on the day it closes, so one after today is a mistake (any deal, any stage reached here) */
      if (closeOn && closeOn > now) {
        add('M33', 'M33', 'Asana\'s Closing Date is ' + fmtDay(closeOn, now) + ', which hasn\'t come yet. Closing Date is filled on the day it closes; the expected day goes in CC Date.',
          { closedOn: closeOn }, 'Asana', firstFound('M33'));
      }
      /* M24: a deal's dates left behind after the listing went back to Live: AO and CS, and the closing and board days that came with them */
      if (stage === 'Live' && a.statusSince) {
        var ls = a.statusSince, aoD = day(f['🗓️ AO Date']), csD = day(f['🗓️ CS Date']);
        var leftAo = aoD && aoD < ls ? aoD : null, leftCs = csD && csD < ls ? csD : null;
        var left = WS().leftOver(stage, ms, ls), more = [['ccOn', 'a CC Date'], ['boardPackageOn', 'a BPS Date'], ['boardInterviewOn', 'a BI Date'], ['boardApprovedOn', 'a BA Date']].filter(function (k) { return left[k[0]]; });
        if ((leftAo || leftCs || more.length) && days(ls, now) > GRACE_FELL_BACK) {
          var kept = [], also = {};
          if (leftAo) kept.push('an AO Date of ' + fmtDay(leftAo, now));
          if (leftCs) kept.push('a CS Date of ' + fmtDay(leftCs, now));
          more.forEach(function (k) { also[k[0]] = day(ms[k[0]].on); kept.push(k[1] + ' of ' + fmtDay(also[k[0]], now)); });
          // Fix it here clears AO and CS only: the others are named as left to do in Asana. Comes out once asana-fix.js clears values.also too
          var and = function (l) { return l.length > 1 ? l.slice(0, -1).join(', ') + ' and ' + l[l.length - 1] : l[0]; }, its = more.map(function (k) { return k[1].slice(2, -5); });
          var rest = !more.length ? '' : (leftAo || leftCs ? ' Fix it here clears the ' + and([leftAo && 'AO', leftCs && 'CS'].filter(Boolean)) + ' Date' + (leftAo && leftCs ? 's' : '') + ' only. ' : ' ') + 'Clear the ' + and(its) + ' Date' + (its.length > 1 ? 's' : '') + ' in Asana.';
          add('M24', 'M24', 'Asana still has ' + (kept.length > 2 ? kept.slice(0, -1).join(', ') + ' and ' + kept[kept.length - 1] : kept.join(' and ')) + ', but the listing went back to Live on ' + fmtDay(ls, now) + '. Clear ' + (kept.length > 1 ? 'them' : 'it') + ' if the deal fell through.' + rest,
            Object.assign({ aoDate: leftAo, csDate: leftCs, liveSince: ls }, more.length ? { also: also } : {}), 'Asana', ls);
        }
      }
    }

    if (a && de) {
      /* M3: price, Asana's Current Price only (0 or blank = not filled in); not when sale vs rental disagree */
      var aCur = f['💵 Current Price'];
      if (Number(aCur) === 0) aCur = null;
      var srText = String(f['Sale/Rent'] || '').toLowerCase();
      var aKind = /sale/.test(srText) && !/rent/.test(srText) ? 'sale' : /rent/.test(srText) && !/sale/.test(srText) ? 'rental' : null;
      var kindClash = !!(aKind && job.kind && job.kind !== aKind);
      /* a price changed from a listing's page (asana.priceAsk, left by helper/price-write.js): while Asana holds it and Elliman still shows the
         price it had then, Elliman is the one behind. Where only the Original Price was changed, only while Current is blank */
      var pa = a.priceAsk, held = pa && Number(f[pa.field === 'original' ? '💵 Original Price' : '💵 Current Price']);
      var ours = !!pa && !kindClash && !empty(pa.elliman) && Number(pa.elliman) === Number(de.price) && Number(pa.to) !== Number(de.price) &&
        held === Number(pa.to) && (pa.field !== 'original' || empty(aCur));
      if (ours) {
        var exact = function (n) { return '$' + Number(n).toLocaleString('en-US') + (job.kind === 'rental' ? '/mo' : ''); }, on = today(pa.at);
        add('M3', 'M3', 'The price was changed here to ' + exact(pa.to) + ' on ' + fmtDay(on, now) + '. DE last showed ' + exact(de.price) + '. If the new price is right and it is listed there, change it there.',
          { asana: Number(pa.to), de: de.price, changedOn: on }, 'DE');
        ours = applyDismissed(out.slice(-1), prev.dismissed).length > 0;   // one a person has answered is not there to be seen, so M22 is not held back for it
      } else if (!kindClash && !empty(aCur) && !empty(de.price) && Number(aCur) !== Number(de.price)) {
        var mo = job.kind === 'rental' ? '/mo' : '';
        add('M3', 'M3', 'Asana says ' + money(aCur) + mo + '; DE says ' + money(de.price) + mo + '. Change the Current Price in Asana to match. If DE is the wrong one, change it there first.', { asana: aCur, de: de.price }, 'Asana');
      }
      /* M4: beds / baths / sq ft */
      var diff = {}, aw = [], dw = [];
      [['beds', 'bed', 'beds'], ['baths', 'bath', 'baths'], ['sqft', 'sq ft', 'sq ft']].forEach(function (k) {
        var x = aFacts[k[0]], y = de[k[0]];
        if (empty(x) || empty(y) || Number(x) === Number(y)) return;
        if (F.deBlank(k[0], y)) return;   // DE's 0 sq ft / 0 baths is blank (co-ops); 0 beds is a studio (job-facts.js, shared)
        diff[k[0]] = { asana: x, de: y };
        aw.push(num(x) + ' ' + (Number(x) === 1 ? k[1] : k[2]));
        dw.push(num(y) + ' ' + (Number(y) === 1 ? k[1] : k[2]));
      });
      if (aw.length) add('M4', 'M4', 'Asana says ' + aw.join(', ') + '; DE says ' + dw.join(', ') + '. Change Asana to match. If DE is the wrong one, change it there first.', diff, 'Asana');

      /* M22: Asana's Original Price vs DE's (the implied original, or DE's price while Current is blank) */
      var orig = Number(f['💵 Original Price']) || null, dp = Number(de.price) || null, pcp = de.priceChangePercent;
      if (orig && dp && !ours && !kindClash && job.kind !== 'rental' && aKind !== 'rental') {
        var hasPcp = typeof pcp === 'number' && isFinite(pcp);
        var implied = hasPcp ? dp / (1 + pcp / 100) : empty(aCur) ? dp : null;
        // a home taken off and relisted lower starts a new history on Elliman at the cut price; Asana keeping the first,
        // higher price as its Original while its Current Price matches Elliman is right (225 E79, 347 West Broadway, 2026-12-14)
        var relistedLower = !empty(aCur) && Number(aCur) === dp && implied < orig;
        if (implied && !relistedLower && Math.abs(implied - orig) / orig > PRICE_SLACK) {
          implied = Math.round(implied);
          add('M22', 'M22', empty(aCur) && !pcp ? 'Asana\'s Current Price is blank and its Original Price is ' + money(orig) + '; DE says ' + money(implied) + '. Fill in the Current Price in Asana, and check the Original Price.'
            : 'Asana\'s Original Price is ' + money(orig) + ', but DE\'s price history starts at ' + money(implied) + '. Change the Original Price in Asana to ' + money(implied) + '.', { asana: orig, de: implied }, 'Asana');
        }
      }

      /* M26: zip */
      var az = zip5(f['📍 Zip']) || String(f['📍 Zip'] == null ? '' : f['📍 Zip']).trim(), dz = deZip(de);   // one mistyped is shown as it is
      if (az && dz && az !== dz) add('M26', 'M26', 'Asana\'s Zip is ' + az + '; DE says ' + dz + '. Put the right one in Asana.', { asana: az, de: dz }, 'Asana');
    }

    /* M5: Asana's Closing vs DE's closeDate (the DE snapshot, else core's from a sold row), more
       than 3 days apart; planned dates skipped (S7). DE has no listing date, so nothing else */
    var cx = msOn('closedOn'), cy = day((de && de.closeDate) || core.closeDate);
    if (cx && cy && Math.abs(days(cx, cy)) > DATE_SLACK) {
      add('M5', 'M5:closedOn', 'Asana says closing on ' + fmtDay(cx, now) + '; DE says ' + fmtDay(cy, now) + '. Check which is right, and correct the Closing Date in Asana if it is wrong.', { date: 'closedOn', asana: cx, de: cy }, 'Asana');
    }

    /* M6: no folder while Prep or later; Asana's Drive Link points elsewhere */
    if (PREP_ON.indexOf(stage) !== -1) {
      var cand = scan && typeof scan.candidate === 'string' && scan.candidate ? scan.candidate : null;
      // House 1 / House 2 on a development: the development's own folder is not the house's, so it is never offered as it
      if (cand && job.dev_project_id && (ctx.devs || []).some(function (d) { return d && d.id === job.dev_project_id && d.house_listing_id !== job.id && samePath(d.drive_folder, cand); })) cand = null;
      if ((!job.drive_folder || job.folder_state === 'unlinked') && cand) {
        if (scan.candidateBy === 'ai') {
          var why = typeof scan.candidateWhy === 'string' ? scan.candidateWhy.replace(/\.\s*$/, '') : '';
          add('M18', 'M18', 'AI guess, not a match: this listing\'s folder may be ' + cand + (why ? ' (' + why + ')' : '') +
            '. Check it before you link it.', { candidate: cand, stage: stage, by: 'ai', why: why }, 'Matt', null, { help: cardOf(job, a) });
        } else add('M18', 'M18', 'A folder for this listing is on Drive at ' + cand + '. Matt links it on its page.', { candidate: cand, stage: stage }, 'Matt', null, { help: cardOf(job, a) });
      } else if ((!job.drive_folder || job.folder_state === 'unlinked') && wouldGoOf(job, scan, stage)) {
        var wg = wouldGoOf(job, scan, stage);
        add('M35', 'M35', 'No Drive folder is linked. One would go at ' + wg.path + '. ' + (wg.certain ? 'It is being made for you.' : (wg.why ? String(wg.why).replace(/\.?\s*$/, '.') + ' ' : '') + 'Check the place, then press Make its folder.'),
          { path: wg.path, type: wg.type || null, address: wg.address || null, unit: wg.unit || null, town: wg.town || null, why: wg.why || null, certain: !!wg.certain, stage: stage }, 'Drive', null, { help: cardOf(job, a) });
      } else if (!job.drive_folder || job.folder_state === 'unlinked') {
        add('M6', 'M6', 'No Drive folder is linked, and the listing is ' + stagePhrase(stage) + (job.dev_project_id ? '. Matt links its folder on its page.' : '. On its page, Matt can link its folder, or an ops manager can make one.'), { folder: null, stage: stage }, 'Drive', null, job.dev_project_id ? toMatt(true) : { help: cardOf(job, a) });
      } else if (job.folder_state === 'broken') {
        add('M6', 'M6', 'The linked Drive folder can\'t be found any more. Matt links it again on its page.', { folder: job.drive_folder, broken: true }, 'Drive', null, toMatt(true));
      }
    }
    var aDrive = f['🛜 Google Drive Link'] || null;
    if (a && aDrive && drive && drive.folderId && folderIdOf(aDrive) && folderIdOf(aDrive) !== drive.folderId) {
      add('M6', 'M6:link', 'Asana\'s Drive Link points to a different folder than the one linked here. If this folder is right, put its link in Asana; if the other is, Matt links it here.', { asana: folderIdOf(aDrive), linked: drive.folderId }, 'Asana');
    }

    /* M7: a link empty in Asana while the workspace knows it (the line carries the link) */
    if (a) {
      var driveFact = core.facts && core.facts.driveLink && core.facts.driveLink.source !== 'Asana' ? core.facts.driveLink.value : null;
      var knowDrive = (drive && drive.folderUrl) || driveFact || null;
      // core.listingUrl can be Asana's own copy (asana-map.js), so a link of another listing of this home's is never one to paste
      var linkNo = function (u) { return (/\/(\d+)\/?(?:[?#].*)?$/.exec(String(u || '').trim()) || [])[1] || null; };
      var ownerOf = function (u) { var n = linkNo(u); return n && n !== String(job.de_listing_id || '') ? (ctx.homes || []).filter(function (h) { return String(h.de_listing_id || '') === n; })[0] || null : null; };
      var knowDe = [de && de.listingUrl, core.listingUrl].filter(function (u) { return u && !ownerOf(u); })[0] || null;
      if (empty(aDrive) && knowDrive) add('M7', 'M7:drive', 'Asana\'s Drive Link is empty. Copy the folder\'s link into it.', { field: 'Drive Link', paste: knowDrive }, 'Asana');
      if (empty(f['🛜 Elliman Link']) && knowDe) add('M7', 'M7:elliman', 'Asana\'s Elliman Link is empty. Copy the listing\'s link into it.', { field: 'Elliman Link', paste: knowDe }, 'Asana');
      // the link is there but it is another listing of this home's: a new house still carrying the old house's (401 Brown St)
      var theirs = ownerOf(f['🛜 Elliman Link']);
      if (theirs) {
        var whose = theirs.stage === 'Sold' ? 'an earlier sale of this address' : theirs.stage === 'Rented' ? 'an earlier rental of this address' : 'another listing at this address';
        // dismissed before the line handed over a link: it keeps the values it was dismissed at, so it stays dismissed
        var gone = ((ctx.prev || job.match || {}).dismissed || {})['M7:elliman-other'], noPaste = !knowDe || !!(gone && gone.values && !('paste' in gone.values));
        add('M7', 'M7:elliman-other', 'Asana\'s Elliman Link opens ' + whose + '. ' + (knowDe ? 'Copy this listing\'s own link into it instead.' : 'Clear it until this one is on DE.'), Object.assign({ field: 'Elliman Link', link: linkNo(f['🛜 Elliman Link']), other: theirs.id }, noPaste ? {} : { paste: knowDe }), 'Asana');
      }
    }

    /* M8: a marketing step vs the file on Drive (D60); never the Just Listed email (D74) */
    var found = (drive && drive.found) || (scan && scan.found) || null;
    if (a && found) {
      var rawPieces = (drive && drive.pieces) || (scan && scan.pieces) || null;
      var byKey = rawPieces && !Array.isArray(rawPieces) && typeof rawPieces === 'object' ? rawPieces : null;   // the nightly scan lists only pieces with files
      var pieces = byKey ? KIT.KEYS : (rawPieces || SCANNED);
      var steps = [], fresh = libs().R ? libs().R.freshOf(job) : null;   // a listing moved onto a fresh folder: the steps ticked before it aren't missing files (D166)
      (a.checklist || []).forEach(function (b) { (b.steps || []).forEach(function (s) { steps.push(s); }); });
      PIECE_STEPS.forEach(function (ps) {
        if (pieces.indexOf(ps[0]) === -1) return;
        var mine = steps.filter(function (s) { var n = String(s.name || '').toLowerCase(); return !NEVER_FILE.test(n) && ps[1].test(n); });
        if (!mine.length) return;
        var ticked = mine.some(function (s) { return s.done; }), here = mine.some(function (s) { return s.done && !KIT.tickedBefore(s, fresh); }), file = found[ps[0]] || firstSeen(byKey && KIT.realFiles(byKey[ps[0]], ps[0])), label = PIECE_LABEL[ps[0]], many = /s$/.test(label);
        if (here && !file) {
          add('M8', 'M8:' + ps[0], '\'' + mine[0].name + '\' is ticked off in Asana, but there ' + (many ? 'are' : 'is') + ' no ' + label + ' in the folder. Add ' + (many ? 'them' : 'it') + ', or untick the step.', { piece: ps[0], step: mine[0].name, ticked: true, file: null }, 'Drive');
        } else if (!ticked && file && days(file, now) > GRACE_FILE && (stage === 'Prep' || stage === 'Live')) {   // once there is a deal, a step nobody ticked holds nothing up
          add('M8', 'M8:' + ps[0], 'The ' + label + (many ? ' have' : ' has') + ' been in the folder since ' + fmtDay(file, now) + '. Tick off \'' + mine[0].name + '\' in Asana.',
            { piece: ps[0], step: mine[0].name, ticked: false, file: file }, 'Asana', file);
        }
      });
    }

    /* M9: exclusive expired while Live */
    var exp = msOn('exclusiveExpiresOn');
    if (stage === 'Live' && exp && exp < now) {
      // gone from Elliman as well: one thing to settle, so one line, and M44 comes back by itself if the exclusive is extended and Elliman still doesn't show it
      if (off) for (var o9 = out.length - 1; o9 >= 0; o9--) if (out[o9].code === 'M44') out.splice(o9, 1);
      add('M9', 'M9', 'Asana\'s exclusive expired on ' + fmtDay(exp, now) + ' while the listing is Live' + (off ? ', and it was last seen on Elliman ' + fmtDay(off, now) : '') + '. Extend it in Asana or confirm it ended.',
        off ? { exclusiveExpiresOn: exp, lastSeen: off } : { exclusiveExpiresOn: exp }, 'Asana');
    }
    /* M27: the exclusive ends within 14 days while Live (a heads-up before M9) */
    var expOn = ms.exclusiveExpiresOn && ms.exclusiveExpiresOn.on ? day(ms.exclusiveExpiresOn.on) : null;
    if (stage === 'Live' && expOn && expOn >= now && days(now, expOn) <= EXCL_SOON) {
      add('M27', 'M27', 'Asana\'s exclusive ends on ' + fmtDay(expOn, now) + ' while the listing is Live. Extend it in Asana if the listing carries on.', { exclusiveExpiresOn: expOn }, 'Asana');
    }

    /* M20: a workspace row with no stage at this job's address */
    libraryTwins(job, ctx.library).forEach(function (r) {
      var label = r.label || [P0(r).address, P0(r).unit].filter(Boolean).join(', ');
      add('M20', 'M20:' + r.id, 'Another entry in the workspace, ' + label + ', is at this address with no stage and no Asana link. Archive it if it is the same home.', { other: r.id, label: label }, 'Matt');
    });

    /* M29: a development at this address: the same job shows twice */
    var again = stage === 'Archived' ? [] : (ctx.devs || []).filter(function (d) { return d && (d.house_asks || []).indexOf(job.id) !== -1; });
    again.forEach(function (d) {
      var n = d.house_asks.length, name = d.label || d.slug;
      add('M29', 'M29:' + d.id, d.house_why === 'both' ? 'This may be a second open listing of one house: the development ' + name + ' opens the other. Tell Matt which one it should open, and whether both are needed.'
        : 'The development ' + name + ' still opens this house\'s earlier listing, which is off the market, archived or gone from Asana. ' + (n > 1 ? n + ' newer listings could take its place. Tell Matt which one it should open.' : 'If this is the same house, ask Matt to have it open this one.'),
        { dev: d.id, label: d.label || null, again: d.house_listing_id, of: n, why: d.house_why || null }, 'Matt');
    });
    devTwins(job, ctx.devs).filter(function (d) { return again.indexOf(d) === -1; }).forEach(function (d) {
      add('M29', 'M29:' + d.id, 'The development ' + (d.label || d.slug) + ' is at this address too, so it shows twice. Ask Matt to make them one.',
        { dev: d.id, label: d.label || null }, 'Matt');
    });
    if (ctx.devs === null && stage !== 'Archived') keep('M29');

    if (a) {
      /* M10: no Listing Status, no address, no Listing Date once Live */
      var missing = [];
      if (empty(a.status) && empty(f['Listing Status'])) missing.push('Listing Status');
      if (!/\d/.test(a.name || '')) missing.push('address');
      if (ONCE_LIVE.indexOf(stage) !== -1 && empty(f['🗓️ Listing Date'])) missing.push('Listing Date');
      if (missing.length) {
        var words = missing.map(function (m) { return 'no ' + m; });
        var said = words.length > 1 ? words.slice(0, -1).join(', ') + ' and ' + words[words.length - 1] : words[0];
        // a home still being built has a status of its own; the section it already sits in says so
        var pick = missing[0] === 'Listing Status' && /TJ New Dev/i.test(String(a.section || '')) ? ' Its section is TJ New Dev, so pick TJ New Dev as the status.' : '';
        add('M10', 'M10', 'Its Asana task has ' + said + '.' + (pick || ' Fill ' + (missing.length > 1 ? 'them' : 'it') + ' in there.'), { missing: missing }, 'Asana');
      }

      /* M11: once Matt confirmed the agents, only a change in Asana's suggestion; before that, Point Person vs core.agentIds.
         Not where Asana has no Point Person field (New Jersey, Florida): the task's assignee there is not the listing's agent */
      var ag = who.agents, nm = function (id) { return who.byId[id] ? who.byId[id].name : id; };
      var cfm = core.agentsConfirmed && Array.isArray(core.agentsConfirmed.from) ? core.agentsConfirmed : null;
      var hasPoint = libs().M.pointPerson(job.market);
      if (hasPoint && cfm) {
        if (ag.ids.length && !ag.ask.length && !ag.others.length) {
          var from = cfm.from.slice().sort(), now1 = ag.ids.slice().sort();
          if (from.length !== now1.length || from.some(function (id, k) { return id !== now1[k]; })) {
            var said1 = (core.agentIds || cfm.from).map(nm).join(', ');
            add('M11', 'M11', "Asana's Point Person is now " + a.pointPerson + ' (' + ag.ids.map(nm).join(', ') + '); the confirmed agents are ' + said1 + ". Check the listing's agents.",
              { pointPerson: a.pointPerson, asana: now1, confirmedFrom: from }, 'Asana');
          }
        }
      } else if (hasPoint) {
        var conf = core.agentIds;
        if (Array.isArray(conf) && conf.length && ag.ids.length && !ag.ask.length && !ag.others.length) {
          var A1 = ag.ids.slice().sort(), B1 = conf.slice().sort();
          if (A1.some(function (id) { return B1.indexOf(id) === -1; })) {   // a subset of the confirmed agents is fine
            add('M11', 'M11', "Asana's Point Person is " + a.pointPerson + ' (' + ag.ids.map(nm).join(', ') + '); the confirmed agents are ' + conf.map(nm).join(', ') + '. Correct whichever is wrong: the Point Person in Asana, or the agents on its page.',
              { pointPerson: a.pointPerson, asana: A1, confirmed: B1 }, 'Matt');
          }
        }
      }

      /* M13: the listing task ticked while checklist steps are open */
      if (a.completed && stage !== 'Off market') {
        var open = 0;
        (a.checklist || []).forEach(function (b) { (b.steps || []).forEach(function (s) { if (!s.done) open++; }); });
        if (open) add('M13', 'M13', 'The Asana task is ticked done while ' + open + ' checklist step' + (open === 1 ? ' is' : 's are') + ' open. Tick off what is done, or reopen the task.', { open: open }, 'Asana');
      }

      /* M28: Sold or Rented while the listing task is still open */
      // not once its Listing Status is Complete: the deal is finished, and New Jersey rarely ticks the task (Matt, 2026-12-28; it replaces 2026-12-15)
      if ((stage === 'Sold' || stage === 'Rented') && !a.completed && !a.gone && !/^\W*complete\W*$/i.test(String(a.status || ''))) {
        var closed28 = msOn('closedOn');
        add('M28', 'M28', /post.?closing/i.test(String(a.status || ''))
          ? (closed28 ? 'Closed on ' + fmtDay(closed28, now) + ' and still Post-Closing in Asana. ' : 'Still Post-Closing in Asana. ')
            + 'Post-Closing is only for a deal waiting on its commission or a review; once that is in, mark it Complete.'
          : stage + ' in Asana, but the listing task is still open. Tick it done once the team confirms the deal is finished.',
          { stage: stage, completed: false }, 'Asana');
      }

      /* M31: Property Type is exactly one of the types (stage 3, decision 17; Condop added 2026-12-14) */
      var ptRaw = f['ℹ️ Property Type'];
      var ptHave = (Array.isArray(ptRaw) ? ptRaw : empty(ptRaw) ? [] : [ptRaw]).map(function (v) { var t = String(v).replace(/\s+/g, ' ').trim(); return /^cond-?op$/i.test(t) ? 'Cond-op' : t; }).filter(Boolean);
      var ptSeven = ptHave.filter(function (v) { return PROPERTY_TYPES.indexOf(v) !== -1; });
      if (a.gid && !a.gone && !graveyard(a) && ptSeven.length !== 1) {
        add('M31', 'M31:' + a.gid, ptSeven.length ? "Asana's Property Type has more than one of the types (" + ptSeven.join(', ') + '). Matt picks the one.'
          : "Asana's Property Type " + (ptHave.length ? 'is ' + ptHave.join(', ') : 'is empty') + ', not one of ' + PROPERTY_TYPES.join(', ') + '. Matt sets it.',
          { have: ptHave }, 'Asana', null, toMatt(true));
      }

      /* M43: a blank Zip on an open listing (R10) */
      if (PREP_ON.indexOf(stage) !== -1 && CLOSED.indexOf(stage) === -1 && !a.gone && !/TJ New Dev/i.test(String(a.section || '')) && Object.prototype.hasOwnProperty.call(f, '📍 Zip') && empty(f['📍 Zip'])) {
        // every zip on record for this home, less what is only shown: Elliman's and a person's, here and on its other listings
        var z43 = deZip(de), says43 = [], z43s = [];
        var see43 = function (z, words) { if (!z) return; if (z43s.indexOf(z) === -1) z43s.push(z); if (says43.indexOf(words) === -1) says43.push(words); };
        var typed43 = function (r) { return zip5((((((r.core || {}).facts || {}).zip || {}).bySource) || {}).Matt); };
        see43(z43, 'DE says ' + z43); see43(typed43(job), typed43(job) + ' was typed in the workspace');
        (ctx.homes || []).forEach(function (r) { [deZip(r.de), typed43(r)].forEach(function (z) { see43(z, 'another listing of this home says ' + z); }); });
        if (z43s.length > 1) add('M43', 'M43', 'Asana has no zip code for this listing, and our records disagree: ' + says43.slice(0, -1).join(', ') + ' and ' + says43[says43.length - 1] + '. Put the right one in Asana.', { de: z43, disagree: z43s.sort() }, 'Asana');
        else add('M43', 'M43', 'Asana has no zip code for this listing.' + (z43 ? ' DE says ' + z43 + '.' : '') + ' Fill it in there.', { de: z43 }, 'Asana');
      }

      /* M45: Asana doesn't match the listing's own papers or the public record (source_findings), while it still holds what it held when that was found */
      if (OPEN.indexOf(stage) !== -1 && !a.gone && !ctx.sources) {
        (prev.list || []).forEach(function (m) { if (m.code === 'M45') add('M45', m.key, m.text, m.values, 'Asana'); });
      } else if (OPEN.indexOf(stage) !== -1 && !a.gone) ctx.sources.forEach(function (s) {
        if (!Object.prototype.hasOwnProperty.call(f, s.asana_field)) return;
        var held = asanaSays(f[s.asana_field]), name = String(s.asana_field).replace(/^[^A-Za-z]+/, '');
        if (held !== (s.had || null)) return;
        // a price or a link Asana holds is never printed in the line
        var hide = held !== null && (/^\uD83D\uDCB5/.test(s.asana_field) || /^https?:/i.test(held)), end = function (t) { return String(t).replace(/\.\s*$/, '') + '.'; };
        add('M45', 'M45:' + s.field, 'Asana\'s ' + name + (hide ? ' is wrong: ' : ' is ' + (held === null ? 'blank' : /^\d{4}-\d{2}-\d{2}$/.test(held) ? fmtDay(held, now) : held) + ', but ') + end(s.says) + ' ' + end(s.fix), { field: s.field, had: held }, 'Asana');
      });

      /* M32: the folder isn't where or what the standard says (stage 3); a missing empty folder is never a line */
      var rule = scan && scan.folderRule;
      if (rule && job.drive_folder && job.folder_state !== 'unlinked' && !graveyard(a)) {
        var haveFolder = libs().R.freshBase(job.drive_folder), says = [];
        if (rule.want && String(rule.want).toLowerCase() !== haveFolder.toLowerCase()) says.push('The folder should be ' + rule.want);
        var rens = (rule.renames || []).filter(function (r) { return r && r.from && r.to; });
        if (rens.length) says.push('Rename ' + rens.map(function (r) { return r.from + ' to ' + r.to; }).join(', ') + ' inside the folder');
        if (says.length) add('M32', 'M32:' + job.id, says.join('. ') + '.',
          { want: rule.want || null, have: haveFolder, renames: rens }, 'Drive', null, toMatt(true));
      }

      /* M48: a section renamed in Asana: the workspace goes by the usual names */
      if (!a.gone && !empty(a.section) && (a.stageFromSection === null || /TJ\s+New\s+Dev/i.test(a.section) && !/TJ New Dev/i.test(a.section))) {
        add('M48', 'M48', 'Its Asana section, ' + a.section + ', isn\'t a name the workspace knows, so the listing may show in the wrong place. Give the section its usual name in Asana' + (job.market === 'NJ' && job.dev_project_id ? ' (TJ New Dev while the house is being built).' : '.'), { section: a.section }, 'Asana');
      }

      /* M14: section vs Listing Status (D69) */
      if (sectionDisagrees(a.status, a.section, a.stageFromStatus, a.stageFromSection)) {
        add('M14', 'M14', 'Asana\'s section is ' + a.section + ' but its Listing Status is ' + a.status + '. Correct whichever is wrong.', { section: a.section, status: a.status }, 'Asana');
      }

      /* M15: Est. Listing Date passed while Prep */
      var est = msOn('estListingOn');
      if (stage === 'Prep' && est && est < now) {
        add('M15', 'M15', 'Asana\'s Est. Listing Date was ' + fmtDay(est, now) + ', and the listing is still in Prep. Put the new date in Asana.', { estListingOn: est }, 'Asana');
      }

      /* M16: the Point Person has left the team (initials table, or People's Past Team Members), only while the deal
         is being worked: a closed or lost deal needs no one to hand it to (Ayuen, 2026-12-14) */
      var pastTeam = {}, worked = M35_STAGES.indexOf(stage) !== -1;
      (ctx.people || []).forEach(function (p) { if (p && p.past) pastTeam[personKey(p.name)] = true; });
      var pp = String(a.pointPerson || '').split(/[\/,&+\s]+/).filter(Boolean);
      if (worked) ag.others.filter(function (o) { return o.past; }).forEach(function (o) {
        add('M16', 'M16:' + String(o.initials).toUpperCase(), 'Asana\'s Point Person ' + o.initials + ' is ' + o.name + ', who has left the team. Pick someone else in Asana.', { initials: o.initials, name: o.name }, 'Asana');
      });
      var initials = ctx.initials || (global && global.GVC_ROSTER_INITIALS) || {};
      if (worked) pp.forEach(function (ini) {
        var id = initials[ini] !== undefined ? initials[ini] : initials[ini.toUpperCase()];
        var p = typeof id === 'string' && who.byId[id];
        if (p && pastTeam[personKey(p.name)]) {
          add('M16', 'M16:' + ini.toUpperCase(), 'Asana\'s Point Person ' + ini + ' is ' + p.name + ', who has left the team. Pick someone else in Asana.', { initials: ini, name: p.name }, 'Asana');
        }
      });
      // the People list couldn't be read: a line already there stays while the same person is on the task
      if (worked && ctx.people === null) (prev.list || []).forEach(function (m) {
        if (m.code === 'M16' && !out.some(function (x) { return x.key === m.key; }) && pp.some(function (i) { return 'M16:' + i.toUpperCase() === m.key; })) add('M16', m.key, m.text, m.values, 'Asana');
      });
    }

    /* M17: Matt's typed value differs from DE's or Asana's (D78), GVC_FACTS's own rule */
    var facts = core.facts || {};
    Object.keys(facts).forEach(function (k) {
      var w = F.warnOf(facts[k], k);
      if (!w) return;
      add('M17', 'M17:' + k, 'You typed ' + fmtFact(k, facts[k].value) + ' for ' + (FACT_LABEL[k] || k) + '; ' + w.source + ' says ' + fmtFact(k, w.value) + '. Correct whichever is wrong.',
        { field: k, matt: facts[k].value, source: w.source, value: w.value }, 'Matt');
    });
    // a finished deal (Sold, Rented, or a lost listing: Off market in Graveyard) is archived work and shows no Errors (Matt,
    // 2026-12-15: archived errors "should not" show), except the two that finish archiving it: Elliman still showing it (M1)
    // and Asana's task still open (M28). An Off market listing being readied to relist (TOTM) is live work and keeps every check (D88).
    if (stage === 'Sold' || stage === 'Rented' || (stage === 'Off market' && graveyard(a))) return keepClosed(out);
    return out;
  }
  var CLOSED_KEEPS = ['M1', 'M28'];
  function keepClosed(out) {
    var kept = out.filter(function (m) { return CLOSED_KEEPS.indexOf(m.code) !== -1; });
    kept.waiting = out.waiting;
    return kept;
  }

  /* ---------- a development (M12, M13, M46, M47) ---------- */
  function checkDev(dev, ctx) {
    if (ctx.lost) return [{ code: 'M47', key: 'M47', text: ctx.lost.why === 'deleted'
      ? 'The Asana project linked to this development has been deleted, so its steps here are from before that. Put the project back from Asana\'s trash, or link the development to the right one.'
      : 'The workspace can\'t open the Asana project linked to this development any more, so its steps here are old. Share the project with Matt again, or link the development to the right one.',
      values: { lost: ctx.lost.why, project: ctx.lost.project, on: ctx.lost.on }, fixAt: 'Matt', who: [], since: null }];   // said alone: nothing can be ticked off in a project nobody can open
    var tasks = (ctx.asana && ctx.asana.tasks) || [], now = today(ctx.now), out = [];
    var early = (ctx.asana && ctx.asana.early) || (dev.next_milestone && dev.next_milestone.early) || [];
    var earlyGid = {};
    early.forEach(function (e) { earlyGid[e.gid] = true; });
    var add = function (code, key, text, values, who, since) {
      out.push({ code: code, key: key, text: text, values: values, fixAt: 'Asana', who: who ? [who] : [], since: since || null });
    };
    tasks.forEach(function (t) {
      var due = day(t.dueOn);
      if (!t.completed && /\bif applicable\b/i.test(t.name || '')) return;   // a step that may not apply is never late (dev-build.js statusOf)
      if ((t.completed && !earlyGid[t.gid]) || !due || days(due, now) <= GRACE_OVERDUE) return;
      if (t.completed) {   // ticked ahead of its date (a batch day): not open, but worth a look
        add('M12', 'M12:' + t.gid, '\'' + t.name + '\' was marked done in Asana before it was due (' + fmtDay(due, now) + '). If it isn\'t done, untick it. If it is, there is nothing to do.', { task: t.name, dueOn: due, ticked: true }, t.assignee);
        return;
      }
      add('M12', 'M12:' + t.gid, '\'' + t.name + '\' was due ' + fmtDay(due, now) + ' and isn\'t ticked off. Mark it done in Asana, or give it a new date.', { task: t.name, dueOn: due }, t.assignee);
    });
    tasks.forEach(function (t) {
      if (!t.completed) return;
      var open = tasks.filter(function (s) { return s.parentGid === t.gid && !s.completed; }).length;
      if (open) add('M13', 'M13:' + t.gid, '\'' + t.name + '\' is marked done in Asana, but ' + open + ' of its subtasks ' + (open === 1 ? 'is' : 'are') + ' still open. Tick off what is done, or reopen it.', { task: t.name, open: open }, t.assignee);
    });
    early.forEach(function (e) {
      add('M13', 'M13:early:' + e.gid, '\'' + e.name + '\' was marked done on ' + fmtDay(e.tickedOn, now) + ', before it was due (' + fmtDay(e.dueOn, now) + '). If it isn\'t done, untick it in Asana. If it is, there is nothing to do.',
        { task: e.name, tickedOn: e.tickedOn, dueOn: e.dueOn }, null);
    });
    var S = libs().S;
    S.unplaced(tasks).forEach(function (u) {
      var n = u.steps === 1 ? '1 step' : u.steps + ' steps';
      add('M46', 'M46:' + u.section, (u.section ? 'The section \'' + u.section + '\' isn\'t one of a schedule\'s usual ones, so agents don\'t see its ' + n
        : n.charAt(0).toUpperCase() + n.slice(1) + (u.steps === 1 ? ' is' : ' are') + ' in no section, so agents don\'t see ' + (u.steps === 1 ? 'it' : 'them')) +
        '. If they should, ' + (u.section ? 'give it a usual name in Asana' : 'move ' + (u.steps === 1 ? 'it' : 'them') + ' to a usual one in Asana') + ' (' + S.USUAL.join(', ') + '). If it is about buying the land, call it Purchase / Acquisition.', { section: u.section || null, steps: u.steps }, null);
    });
    return out;
  }

  function check(job, ctx) {
    var c = ctx || {};
    if (!job) return [];
    if (job.asana_project_gid !== undefined || (c.asana && Array.isArray(c.asana.tasks))) return checkDev(job, c);
    return checkListing(job, c);
  }

  /* M2's other half: GVC-listed on DE, no job (D54; the courtesy line is the evidence) */
  function noAsanaRental(row) {
    if (!row || row.kind !== 'rental' || !row.courtesy) return false;
    var names = String(row.courtesy).replace(/^[^:]*:/, '').split(',').map(function (n) { return n.replace(/\s+/g, ' ').trim().toLowerCase(); }).filter(Boolean);
    return names.length > 0 && names.every(function (n) { return NO_ASANA_RENTALS.indexOf(n) !== -1; });
  }
  function checkDeListing(row) {
    if (!row || !row.gvc_listed || row.property_id || noAsanaRental(row)) return null;
    if (/^(sold|rented|closed)$/i.test(String((row.raw && row.raw.status) || '').trim())) return null;   // over and done before anyone linked it: nothing to make in Asana
    return { code: 'M2', key: 'M2:de:' + row.de_listing_id, text: 'On DE, not in Asana.',
      values: { deListingId: row.de_listing_id, listingUrl: (row.raw && row.raw.listingUrl) || null, courtesy: row.courtesy || null },
      fixAt: 'Asana', who: [], since: day(row.checked_at) || null };
  }

  /* ---------- dismiss (S10) ---------- */
  function applyDismissed(list, dismissed) {
    var d = dismissed || {};
    return (list || []).filter(function (m) { var x = d[m.key || m.code]; return !(x && (eq(x.values, m.values) || backOn(m, x.values))); });
  }
  /* an ended exclusive answered while the listing was off Elliman (M9 with lastSeen) stays answered once Elliman shows it again */
  function backOn(m, was) { var v = m.values; return m.code === 'M9' && !!v && !!was && !!was.lastSeen && !v.lastSeen && was.exclusiveExpiresOn === v.exclusiveExpiresOn; }

  /* ---------- the stored shape: { list, dismissed } ---------- */
  function merge(prev, list, now) {
    var p = prev || {}, before = {}, after = {};
    (p.list || []).forEach(function (m) { before[m.key || m.code] = m; });
    var d = today(now);
    var next = (list || []).map(function (m) {
      var k = m.key || m.code, old = before[k];
      after[k] = true;
      return Object.assign({}, m, { since: m.since || (old && old.since) || d });
    });
    var found = next.filter(function (m) { return !before[m.key]; }).map(function (m) { return m.key; });
    var cleared = Object.keys(before).filter(function (k) { return !after[k]; });
    var match = { list: next, dismissed: Object.assign({}, p.dismissed || {}) };
    var waiting = (list && list.waiting) || {};
    if (Object.keys(waiting).length) match.waiting = Object.assign({}, waiting);
    return { match: match, found: found, cleared: cleared,
      changed: !eq(match.list, p.list || []) || !eq(match.waiting || {}, p.waiting || {}) || !prev };
  }

  /* ---------- roster drift (D71) ---------- */
  function rosterDrift(roster, people, inactive) {
    var ppl = (people || []).filter(Boolean);
    if (!ppl.length) return [];
    var byKey = {}, inRoster = {};
    ppl.forEach(function (p) { byKey[personKey(p.name)] = p; });
    (roster || []).forEach(function (r) { inRoster[personKey(r.name)] = true; });
    (inactive || []).forEach(function (n) { inRoster[personKey(n)] = true; });
    var agentLike = function (p) {
      return ['Sales Agents', 'Partners'].indexOf(p.section) !== -1 || /licensed|salesperson|broker/i.test(p.title || '');
    };
    var out = [];
    ppl.forEach(function (p) {
      if (!p.past && agentLike(p) && !inRoster[personKey(p.name)]) out.push({ name: p.name, text: p.name + ' is in Asana\'s People but not on the roster. Ask Matt to add them.' });
    });
    (roster || []).forEach(function (r) {
      if (!byKey[personKey(r.name)]) out.push({ name: r.name, text: r.name + ' is on the roster but not in Asana\'s People. Add them there.' });
    });
    (roster || []).forEach(function (r) {
      var p = byKey[personKey(r.name)];
      if (p && p.past) out.push({ name: r.name, text: r.name + ' has left the team but is still on the roster. Ask Matt to take them off.' });
    });
    (roster || []).forEach(function (r) {
      var p = byKey[personKey(r.name)];
      if (p && !p.past && agentLike(p) && !(p.deBioUrl || p.deProfileUrl || p.de_bio_url || p.de_profile_url)) {
        out.push({ name: r.name, text: r.name + ' has no DE profile link in Asana\'s People. Add it there.' });
      }
    });
    return out;
  }

  /* ---------- the key: what each code means, in Matt's words (the Match page shows it) ---------- */
  var KEY = {
    M1: 'Asana and DE disagree on the stage. When Asana is ahead, it waits 14 days first.',
    M2: 'The listing is in one place but not the other: on Elliman but not in Asana, or the Asana task is gone.',
    M3: 'The price on DE differs from Asana\'s price.',
    M4: 'Beds, baths or square feet differ between DE and Asana.',
    M5: 'The closing date in Asana and on DE are more than 3 days apart.',
    M6: 'A Drive folder problem: none linked once the listing is in Prep or later (off market too), the linked folder is gone, or Asana\'s Drive Link points elsewhere.',
    M7: 'An Asana link is empty but the workspace knows it (Drive Link or Elliman Link), and the line has the link to paste. Or its Elliman Link opens another listing at the same address.',
    M8: 'A marketing step and Drive disagree: ticked in Asana with no file, or the file has been there a week and the step is still open.',
    M9: 'The exclusive has expired while the listing is still Live.',
    M10: 'Asana is missing basics once Live: Listing Status, address or Listing Date.',
    M11: 'Asana\'s Point Person doesn\'t match the agents confirmed for the listing.',
    M12: 'A development milestone is still open 14 days after its due date. Also flagged when it was ticked done before its due date, in case the tick came too early.',
    M13: 'The listing task is ticked done in Asana while checklist steps are still open. Also flagged when it was ticked before its due date.',
    M14: 'The Asana section the task sits in contradicts its Listing Status.',
    M15: 'The estimated listing date has passed while the listing is still in Prep.',
    M16: 'The Point Person has left the team, on a deal still being worked (from Prep to In contract).',
    M17: 'A value you typed differs from DE\'s or Asana\'s.',
    M18: 'A folder for this listing\'s address is already on Drive, or, marked AI guess, one the AI thinks is the listing\'s. Matt links it on its page; nothing on Drive moves.',
    M19: 'DE has a listing at this building that isn\'t linked here; it is probably this one under another unit, or a sale of a rental\'s unit. Fix the unit in Asana or link it. A home offered for both sale and rent is one task, a sale, so Elliman\'s rental of a sale\'s unit is never a line.',
    M20: 'An old starter or library row is the same home as this listing. Archive it.',
    M21: 'The deal has been in contract a long time with no contract closing date, or Asana says it closed but the status is still In contract. Check where it stands.',
    M22: 'Asana\'s original price doesn\'t match DE\'s price history. A home relisted lower starts a new history on DE, so that alone is never a line.',
    M23: 'The listing is at this stage but Asana has no date for it.',
    M24: 'The deal fell through but the accepted offer or contract date is still in Asana. Clear it.',
    M26: 'Asana\'s zip code disagrees with DE\'s.',
    M27: 'The exclusive ends within two weeks. Extend it in Asana if the listing carries on.',
    M28: 'The listing is Sold or Rented but its Asana task is still open. A closed deal is Complete; Post-Closing is only for one waiting on its commission or a review.',
    M43: 'The listing\'s Asana task has no zip code. Only for a listing that is still open.',
    M44: 'An open listing that was on Elliman has not been there for more than 3 days. Put it back on Elliman, or change its stage in Asana.',
    M45: 'Asana doesn\'t match the listing\'s own papers or the public record. The line says which, and what to put; it goes once Asana is changed.',
    M46: 'A development\'s schedule in Asana has a section with a name the workspace doesn\'t know. Its steps are hidden from agents, in case it is about buying the land, until it has one of the usual names.',
    M48: 'The Asana section a listing sits in has a name the workspace doesn\'t know, so the listing may show in the wrong place. Give the section its usual name.',
    M33: 'Asana\'s Closing Date is in the future. It is filled only on the day the deal closes.',
    M34: 'The contract closing date (CC Date) is more than 3 days gone and Asana has no Closing Date.',
    M35: 'No folder is linked and none is on Drive, so the folder the standard wants for this listing can be made. Where it would go is in the line; Make its folder asks Matt\'s desktop to make it (owner, admins and ops managers).',
    M30: "Asana's task name isn't one the naming rule is sure how to write. The reason is in the line; Matt fixes the name in Asana. A name the rule can fix is fixed for you.",
    M31: 'Asana\'s Property Type should be exactly one of Co-op, Condo, Cond-op, Townhouse, Single Family Home, Land, Commercial, Industrial or Mixed Use. Matt sets it; other values beside one of them (Residential) are fine. A lost listing (Graveyard) is never checked.',
    M32: 'The listing\'s Drive folder isn\'t named or placed the way the standard says, or a folder inside it still has an old name. Matt renames it.',
    M47: 'The Asana project linked to a development was deleted, or isn\'t shared with Matt any more. Put it back or share it again, or link the development to the right project.',
    M29: 'A listing and a development are at the same address, so one home shows twice. A single-family new development shows once: Matt makes them one (the development keeps the house). Only a development of several houses (House 1, House 2) has its houses as units. When a house is lost and listed again, its development moves to the new listing by itself; the line asks when more than one could be it, when a person had chosen the earlier one, or when two are open at once.'
  };

  return { check: check, cardOf: cardOf, checkDeListing: checkDeListing, statusSince: statusSince, sectionDisagrees: sectionDisagrees,
    applyDismissed: applyDismissed, merge: merge, rosterDrift: rosterDrift, zip5: zip5, deZip: deZip, KEY: KEY };
});
