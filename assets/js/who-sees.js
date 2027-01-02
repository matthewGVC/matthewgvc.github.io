/* ============================================================
   WHO SEES WHAT (stage 8) — the one place that says what each person sees.

   Every page asks this file; no page tests a role for these rules itself.
   Pure (no page, no network), so `node scripts/test-who-sees.js` checks it.

     GVC_SEES.of(who, opts)   who = whoAmI()'s answer { name, role, market, markets }.
                              opts.roster stands in for GVC_ROSTER (tests).
   returns
     view      'owner' | 'full' (admin, marketing) | 'ops' | 'agent' (team) | 'shared' | 'site' | 'none'
     markets   null = every state (owner, admin, marketing, shared only); [] = none
     nav       side-panel tab ids: overview resell newdev calendar cheat match tools, and site (a site lead's only tab, 0041)
     under     the tabs a phone keeps under its More tab, always some of nav: Errors, Tools, and what is past the first four; null = no More tab
               (a site lead, nobody). More itself is a page (`more`), never in nav
     pages     page keys the person may open: nav ids plus job, guide, platforms (every person) and add-place (owner, admin, ops)
               and building (R2: a New York building's page, for exactly the views that have cheat; never a tab of its own)
               and start-dev (R12: Start a development, for who can('startDev') in New Jersey or Florida; reached from New Dev, never a tab)
               and deals (R5: the track record, for exactly the people who can readTrack; the deal sheets on it ask readDeals; never a tab)
     A site lead (role site, 0041: a builder's own person) sees one page, `site`, and nothing else: no job, guide or platforms page, no
     developments (devStates []), and every other field at its most closed value. The owner, admin and ops open the `site` page too
     (by role, not by view: marketing shares the admin's view but not this page); it is not in their nav.
     pageAllowed(key), syncs, tools, make, archived, budgets,
     errors    'all' | 'markets' | 'none' (an agent has no Errors page, Jonathan 2026-12-17)
     devStates which states' developments and pipeline lines the New Dev board draws, and an agent's lists hold (inList): null = every state (everyone but an agent); an
               agent's is their own markets that are NJ or FL ([] = none: a New York agent has no New Dev). An agent with one gets
               `newdev` in nav and pages (stage R1, Jonathan 2026-12-17); no archived toggle, lead sentence, Errors or owner controls
     leads     which developments' lead counts a person's cards may show (stage 11d): 'all' (owner, admin, marketing), 'open' (ops: the
               developments they can already open), 'mine' (an agent: a development with a listing of theirs), 'none' (shared, no role)
     inState(job) in one of the person's own states (narrower than inList, which keeps an ops manager another state's listed development home, D169),
     isMine(job), inScope(job) (page access), inList(job) (every list, count, search; an agent lists only their devStates' developments, D155),
     eventInScope(ev, job), errorInScope(line, job)
     errorToFix(line, job) an Errors line this person sees AND can put right: what the red count beside Errors counts (2026-12-28). The owner: every line but the test listing's.
               Anyone else: never one that is Matt's own (toMatt, or fixed at 'Matt'); an ops manager: a listing's line in their own markets, never a development's own
     steps(tasks) a development's schedule as this person may see it: an agent (and the shared view) gets it without the steps about buying the land and
               setting up the company (Matt, 2026-12-22: "Not for agents"): the Purchase / Acquisition section, and in any other section a step
               naming an LLC, a bank account, checks or a HUD, each with the steps under it. A section this file doesn't know (renamed, new, or none) is
               left out too, until it has one of the usual names (2027-01-01); Errors says so (M46). Everyone else gets the list as it is.
     devRows(rows) the developments' rows for a list (Overview, New Dev, Resell): the steps this person doesn't see left out of overview.open, and no count of them (overview.steps)
     seesMilestone(key)      false for the land purchase, for the same people
     seesDeal(row)           false for our own purchase (side 'buy'), for the same people: no page, list or search has it (the database refuses it too, 0100)
     seesStep(name, section) the same rule for one step, by its name and its section when known
     mayEdit(job) the edit buttons of a listing's own facts: editFacts, and for an ops manager a listing in their own markets (save_job, 0051)
     can(cap)  what the person may DO, from their role (see CAPS below). Also GVC_SEES.can(who, cap).
               can('folders', market), can('startDev', market), can('tickSteps', market), can('editDevFacts', market): in that market; with no market, in any.

   Capabilities. Every page and script that needs to know whether a person may act asks can(); none keeps a role
   list of its own. Each row is the database's own rule (the migration that enforces it is named), so the button is
   shown to exactly the people the database will let through. 'helper' is the desktop helper, never a person on a
   page, so it is in none of these lists (the database lets it in where it must).
     editFacts    owner, admin, ops              a job's facts: may_edit_facts() (0034), save_job (0028)
     editAgents   owner, admin, ops              the agents on a job: the same rule, they go on to Asana's Point Person
     editSellers  owner, admin, ops              an NYC deal's seller and attorney lines: the seller-lines save function (0031)
     readSellers  owner, admin, marketing, ops, team   see those lines on screen: the seller-lines read policy (0031); never the shared sign-in
     editJob      owner                          stage, photos, a sheet's saved wording: save_job's owner-only branch (0028). The job page also keeps its
                                                 Drive folder link to the owner (the database's own rule, may_link_folder in 0013, is wider: the Errors page uses fixErrors)
     makePieces   owner                          ask the helper to make any piece: may_make_piece() (0097)
     makeShowsheet ops                           the same for a showsheet alone, on a live listing in their own markets with a Drive folder (Matt, 2026-12-31): the
                                                 page asks mayMakeSheet(row); they see what moves to Archive first (job-page/make-sheet.js)
     openPaperwork owner, ops                    a link to a listing's paperwork folders on Google Drive (Matt, 2026-12-31), an ops manager in their own markets:
                                                 mayOpenPaperwork(row). A link and no more: Drive's own sharing is what lets anybody in
     askPiece     owner, admin, marketing, ops, team   ask a person for a piece or a change: ask_piece() (0097). The page asks mayAsk(kind, row), the same rule
     workAsks     owner, admin, marketing        take an ask, give it back, say it's done or can't be: work_piece_ask() and press_ask() (0098); whoever asked cancels their own
     noteVideo    owner, admin, marketing, ops, team   where a listing's footage is and who OK'd its video: set_job_video() (0087), an ops manager in their own markets
                                                 and an agent on their own listings. The page asks mayNoteVideo(row), the same rule
     folders      owner, admin, ops              ask the helper for a Drive folder or a new listing, an ops manager in their own markets only: may_ask_folder_for()
                                                 (0055; it also lets the helper in)
     markFiles    owner, admin, marketing, ops   say which files in a piece's folder are current (Add files on a listing's page), an ops manager in their own
                                                 markets only: may_mark_files() (0096)
     fixErrors    owner, admin, marketing        claim and fix ANY Errors line: can_fix_errors() (0011). Dismiss is not this: whoever sees a line may dismiss it
     linkErrors   owner, admin, ops              link an Errors line to a job by hand: writes a job's links, so editFacts' rule (0028)
     addNote      owner, admin, marketing, ops, team   add a note to a job's log: "members add changes" policy (0034, not the shared sign-in)
     addFeedback  owner, admin, ops              add feedback to any showing: add_feedback() (0032); a showing's own agents add to theirs (calendar-page.js)
     removeFeedback  owner                       remove anyone's feedback line (0032); everyone removes their own
     calendarReview  owner                       the list of events Claude wasn't sure about (the desktop app checks the owner again)
     seeUsage     owner                          the Errors page's line when questions to Claude were stopped for the day (sync_runs is the owner's to read)
     leadWarnings owner, admin, marketing        the Overview's and the Errors page's warning when a place leads come from goes quiet (stage 11d; the
                                                 lead tables let every team role but shared read the counts, the pages narrow it)
     editLeads    owner                          the list of where leads come from (lead_doors, owner-only), its table on the Errors page and the button to it
     openLeads    owner, admin, ops              the links from a development's Leads card into Follow Up Boss, an ops manager's in their own markets only:
                                                 lead_door_names() (0065) gives nobody else the address
     markStage    owner, admin, ops              say on a New York listing's page that it left the market or came back: ask_stage() (0043), which also holds
                                                 an ops manager to a listing in their own markets; Asana is then written by the desktop app, behind a switch
     fixOwnErrors ops                            claim and fix an Errors line on a listing in their own markets: can_fix_error() (0043). The Errors page
                                                 checks the line's market; a development's own lines stay with fixErrors
     marketingHome  marketing                    the Overview opens on "To make next" (assets/js/to-make.js): what to make, and whether the facts can be used. A page
                                                 rule only: it shows nothing the Overview hadn't already read
     fixInAsana   owner, admin, ops              change a listing's dates in Asana, or put an Errors line right from the line: ask_fix() (0051), which also holds an
                                                 ops manager to their own markets (the page asks mayEdit(job) too); behind a switch
     startDev     owner, admin, ops              start a development, or have its Asana project made, an ops manager in their own markets only: may_start_dev()
                                                 (0054); behind a switch, and only where markets.js names a usual kind (usualDev)
     editDevFacts owner, admin, ops              change one of a development's nine facts, an ops manager in their own markets only: save_dev_fact() (0076). What it
                                                 is, its status and its Asana project stay editJob's
     readDeals    owner, admin, ops              read a past deal's sheet on screen (workspace/deals/, and its line on a listing's page): the private
                                                 deal tables (0040). An ops manager's reads are narrowed to their own markets by the page
     readClientDeals  team                       the Overview's card of an agent's own buyers' and tenants' deals under way (0083): the database gives them only
                                                 theirs. The owner, admins and ops have them on the track record instead
     readTrack    owner, admin, marketing, ops, team   read the track record of closed deals (same page). Without readDeals it comes from a database
                                                 function that has no price, day, deal under contract or deal sheet to give

   Every rule is the owner's own answer (docs/superpowers/plans/2026-12-11-stage-8-who-sees-what.md).
   An unknown or missing role sees nothing (view 'none'), never everything.
   ============================================================ */
(function (global, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else global.GVC_SEES = factory();
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  var VIEW = { owner: 'owner', admin: 'full', marketing: 'full', ops: 'ops', team: 'agent', shared: 'shared', site: 'site' };
  var NOT_LIVE = ['Archived', 'Off market', 'Not won', 'Sold', 'Rented'];

  /* what each role may do (see the header); a role that is not a person's (helper, an unknown one) may do nothing */
  var EDITORS = ['owner', 'admin', 'ops'];
  var CAPS = {
    editFacts: EDITORS, editAgents: EDITORS, editSellers: EDITORS,
    readSellers: ['owner', 'admin', 'marketing', 'ops', 'team'],
    editJob: ['owner'], makePieces: ['owner'],
    folders: EDITORS,
    openPaperwork: ['owner', 'ops'], makeShowsheet: ['ops'], askPiece: ['owner', 'admin', 'marketing', 'ops', 'team'], workAsks: ['owner', 'admin', 'marketing'],
    markFiles: ['owner', 'admin', 'marketing', 'ops'],
    noteVideo: ['owner', 'admin', 'marketing', 'ops', 'team'],
    fixErrors: ['owner', 'admin', 'marketing'], linkErrors: EDITORS,
    addNote: ['owner', 'admin', 'marketing', 'ops', 'team'],
    /* the calendar (0032): add_feedback() lets these add to any showing (a showing's own agents add to theirs: calendar-page.js);
       the owner removes anyone's line, and the list of events Claude wasn't sure about is the owner's alone */
    addFeedback: EDITORS, removeFeedback: ['owner'], calendarReview: ['owner'],
    /* the Errors page's line when the desktop app's questions to Claude were stopped for the day (helper/usage.js) */
    seeUsage: ['owner'],
    /* stage 11d: the lead warning is for the people who can act on it; the list of places is the owner's alone */
    leadWarnings: ['owner', 'admin', 'marketing'], editLeads: ['owner'], openLeads: EDITORS,
    /* R3 (0043): a listing's leaving the market or coming back is asked for by the people who edit it; an ops manager also
       claims and fixes the Errors lines of listings in their own markets (the page checks the market, as the database does) */
    markStage: EDITORS, fixOwnErrors: ['ops'],
    /* R9 (0051): a listing's dates, zip and Elliman link, put right in Asana */
    fixInAsana: EDITORS,
    /* R12 (0054): a new development, and its Asana project */
    startDev: EDITORS,
    /* 0070: a finished step ticked in Asana (and a tick taken back), an ops manager in their own markets */
    tickSteps: EDITORS,
    /* 0076: a development's own facts, an ops manager in their own markets */
    editDevFacts: EDITORS,
    /* R5: the private deal tables (0040) */
    readClientDeals: ['team'],   // client deals: an agent's own buyers' and tenants', on their Overview
    readDeals: EDITORS, readTrack: ['owner', 'admin', 'marketing', 'ops', 'team'],
    /* the Overview's "To make next" card */
    marketingHome: ['marketing']
  };

  /* our test listing (one real Asana task, for sync tests): in no list, count or search but the owner's. Its own link still opens */
  var TEST_LISTING = /^1 Test St\b/i;

  function isTest(job) { return !!job && TEST_LISTING.test(job.name || ''); }

  function has(list, x) { return !!list && list.indexOf(x) !== -1; }

  /* a development's own job is live unless archived or not active (a possible return or finished, 0036); a listing or pitch
     unless closed, Archived, Off market or Not won.
     A pitch that was won has become its listing (buildJobs gives it outcome 'won'): opened by link it is not live work,
     whatever its listing's stage, so an agent's or the shared view never reaches it that way. */
  function isLive(job) {
    if (!job) return false;
    if (job.outcome === 'won' || job.wonPropertyId || job.won_property_id) return false;
    if (job.type === 'development' && job.status && job.status !== 'active') return false;
    return !job.closed && !job.archived && !has(NOT_LIVE, job.stage);
  }

  /* `market` is for folders (R11), startDev (R12), the steps, markFiles, makeShowsheet, openPaperwork, a development's facts and feedback (guard_ops_market, 0059) alone: the owner and an admin in every market, an ops manager in their own; with none given it means "in any market" */
  function can(who, cap, market) {
    if (!who || !Object.prototype.hasOwnProperty.call(CAPS, cap) || !has(CAPS[cap], who.role)) return false;
    if ((cap !== 'folders' && cap !== 'startDev' && cap !== 'tickSteps' && cap !== 'markFiles' && cap !== 'editDevFacts' && cap !== 'addFeedback' && cap !== 'makeShowsheet' && cap !== 'openPaperwork') || who.role !== 'ops') return true;
    var own = marketsOf(who, 'ops');
    return market === undefined ? !!own.length : has(own, market);
  }

  function marketsOf(who, view) {
    if (view === 'owner' || view === 'full' || view === 'shared') return null;
    if (view === 'none') return [];
    if (who.markets && who.markets.length) return who.markets.slice();
    return who.market ? [who.market] : [];
  }

  /* buying the land and setting up the company. Which sections are not that is a list, never a guess: a section renamed in Asana stays hidden from agents
     until it has one of these names. Every word of it must be one of them, so "Construction loan" is not a building section */
  var LAND_SECTION = /\b(purchase|acquisition)\b/i, LAND_NAME = /\b(LLC|HUD|bank accounts?|checks)\b/i;
  var USUAL = ['Planning / Zoning / Design', 'Construction', 'Post-Construction', 'Advisory', 'Asset Generation', 'Ongoing'];   // as the five schedules had them on 2027-01-01
  var USUAL_WORDS = ['planning', 'zoning', 'design', 'construction', 'post', 'advisory', 'asset', 'generation', 'ongoing', 'and'];
  function sectionWords(s) { return String(s || '').replace(/^\s*\d+\s*[.):-]?\s*/, '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean); }
  function usual(section) { var w = sectionWords(section); return !!w.length && w.every(function (x) { return has(USUAL_WORDS, x); }) && w.join('') !== 'and'; }
  /* the sections of a schedule nobody has placed yet: [{ section, steps }], in order; section '' for top steps in none. For Errors (M46) */
  function unplaced(tasks) {
    var out = [], at = {};
    (tasks || []).forEach(function (t) {
      var s = String((t && t.section) || '').trim(), k = sectionWords(s).join(' ') || s;
      if (!t || t.parentGid || usual(s) || LAND_SECTION.test(s)) return;
      if (!Object.prototype.hasOwnProperty.call(at, k)) { at[k] = { section: s, steps: 0 }; out.push(at[k]); }
      at[k].steps++;
    });
    return out;
  }
  /* the database keeps the same rule, for an agent reading it directly: land_steps() (0101). Change both together (scripts/test-dev-seen-db.js) */
  function withoutLand(tasks) {
    var by = {}, kids = {}, gone = {};
    (tasks || []).forEach(function (t) { by[t.gid] = t; if (t.parentGid) (kids[t.parentGid] = kids[t.parentGid] || []).push(t); });
    var land = function (t) {
      for (var n = 0; t && n < 9; n++, t = by[t.parentGid]) {
        if (LAND_NAME.test(t.name || '') || t.section && !usual(t.section)) return true;
        if (!t.parentGid) return !usual(t.section);
      }
      return true;   // what it sits under isn't in the schedule, so nothing says where it belongs
    };
    (tasks || []).forEach(function (t) { if (land(t)) gone[t.gid] = true; });
    // a step whose every part is hidden goes with them: with none left it would read as work of its own
    for (var more = true; more;) {   // again while one goes: the step above it may have nothing left either
      more = false;
      (tasks || []).forEach(function (t) { if (!gone[t.gid] && kids[t.gid] && kids[t.gid].every(function (k) { return gone[k.gid]; })) more = gone[t.gid] = true; });
    }
    return (tasks || []).filter(function (t) { return !gone[t.gid]; });
  }

  function of(who, opts) {
    who = who || {};
    var view = VIEW[who.role] || 'none';
    var none = view === 'none';
    var site = view === 'site';
    var closed = none || site;   // sees no job, listing or event
    var markets = marketsOf(who, view);
    var everyState = markets === null;
    var roster = (opts && opts.roster) || (typeof GVC_ROSTER !== 'undefined' ? GVC_ROSTER : []) || [];
    var narrow = view === 'agent' || view === 'shared';   // live deals only

    function marketOk(m) { return everyState || (!!m && has(markets, m)); }
    var nyc = everyState || has(markets, 'NYC');
    var devStates = view === 'agent' ? markets.filter(function (m) { return m === 'NJ' || m === 'FL'; }) : site ? [] : null;

    var nav = [];
    if (view === 'owner' || view === 'full' || view === 'ops') {
      nav = ['overview', 'resell', 'newdev', 'calendar'];
      if (nyc) nav.push('cheat');
      nav.push('match');
      if (view === 'owner') nav.push('tools');
    } else if (view === 'agent') {
      nav = ['overview'];
      if (devStates && devStates.length) nav.push('newdev');   // New Dev for an NJ or FL agent: their own state's lines (stage R1)
      nav.push('calendar');
      if (nyc) nav.push('cheat');
    } else if (view === 'shared') {
      nav = ['overview', 'calendar'];
    } else if (site) {
      nav = ['site'];
    }

    // a phone's tab bar holds four of these and More (Matt, 2026-12-28)
    var rest = nav.filter(function (k) { return k !== 'match' && k !== 'tools'; });
    var under = closed ? null : nav.filter(function (k) { return rest.indexOf(k) === -1 || rest.indexOf(k) > 3; });

    var pages = nav.slice();
    if (!closed) pages.push('more');
    if (has(nav, 'cheat')) pages.push('building');   // a building's page (R2): for exactly the views that have the Cheat Sheet (NYC); not in the nav
    if (!closed) pages.push('job');
    if (view === 'owner' || view === 'full' || view === 'ops') pages.push('guide');
    if (view === 'owner' || view === 'full' || view === 'ops' || view === 'agent') pages.push('platforms');   // Platforms we use: every person on the team (no prices or logins on it)
    if (can(who, 'folders')) pages.push('add-place');   // Add a property/building: the people who may ask for a folder
    if (can(who, 'startDev', 'NJ') || can(who, 'startDev', 'FL')) pages.push('start-dev');   // Start a development: none in New York
    if (who.role === 'owner' || who.role === 'admin' || who.role === 'ops') pages.push('site');   // TJ's screen (0041): by role, so marketing (view full) has no page for it
    if (can(who, 'readTrack')) pages.push('deals');   // the track record (R5); the deal sheets on the same page ask readDeals; never a tab

    var myId = null;
    if (view === 'agent' || view === 'ops' || view === 'owner' || view === 'full') {
      var me = roster.filter(function (p) { return p.name === who.name; })[0];
      myId = me ? me.id : null;
    }

    function isMine(job) {
      if (!myId || !job) return false;
      return has(job.agentIds, myId) || has(job.suggestedAgentIds, myId);
    }

    /* the Q1/Q4 exception: developments, and the units that belong to one, are reachable from every state (an agent's lists are
       narrower since D155: inList below) */
    function exception(job) { return job.type === 'development' || !!job.devProjectId; }

    function steps(tasks) { return narrow ? withoutLand(tasks) : tasks; }
    function seesStep(name, section) { return !narrow || !(LAND_NAME.test(name || '') || section && !usual(section)); }

    /* our own purchase of a development's land is not for agents either (0100): a listing row, or a job made from one */
    function seesDeal(row) { return !narrow || !row || row.side !== 'buy'; }

    /* a milestone by its key: a done land purchase stays on the row for its phase, but it is never named to them */
    function seesMilestone(key) { return !narrow || key !== 'landClosed'; }

    /* the developments as this person's lists read them: a step they don't see is never named as what's next */
    function devRows(rows) {
      return !narrow ? rows || [] : (rows || []).map(function (d) {
        var o = d && d.overview, ms = d && d.milestones, nm = d && d.next_milestone, out = {};
        if (o) { out.overview = Object.assign({}, o); delete out.overview.steps; if (o.open) out.overview.open = o.open.filter(function (x) { return x && !x.land && seesStep(x.label, x.section); }); }   // the count has the land steps in it
        // the land purchase is a milestone too: while it is open it is never what's next either
        if (nm && nm.key === 'landClosed') out.next_milestone = null;
        if (ms && ms.landClosed && !ms.landClosed.done) { out.milestones = Object.assign({}, ms); delete out.milestones.landClosed; }
        return Object.keys(out).length ? Object.assign({}, d, out) : d;
      });
    }

    function mayEdit(job) { return can(who, 'editFacts') && !!job && marketOk(job.market); }

    /* a showsheet made by someone other than the owner: may_make_piece() (0097). A folder another listing shares is found when it is read */
    function mayMakeSheet(row) {
      return !!row && can(who, 'makeShowsheet', row.market || null) && row.side !== 'buy' && !has(['Archived', 'Sold', 'Rented', 'Off market'], row.stage || 'Archived') && !!String(row.drive_folder || '').trim();
    }
    function mayOpenPaperwork(row) { return !!row && !!row.market && can(who, 'openPaperwork', row.market); }

    /* may this person ask for a piece here, and so read the job's asks: may_ask_on() (0097), on the page's own row. kind: listing, pitch or dev;
       house: the listing is the home of a one-house development */
    function mayAsk(kind, row, house) {
      if (!row || !can(who, 'askPiece') || !seesDeal(row)) return false;
      if (everyState) return true;
      if (kind === 'dev') return view === 'ops' ? marketOk(row.market) : row.status === 'active' && !row.archived_at;
      if (view === 'ops') return marketOk(row.market);
      if (kind === 'pitch') return marketOk(row.market) && row.outcome === 'open';
      return !!row.dev_project_id || !!house || (marketOk(row.market) && !has(NOT_LIVE, row.stage || 'Archived'));
    }
    /* may this person write a listing's footage and OK: may_note_video() (0087). A suggested agent isn't on the listing yet.
       house: the listing is the home of a one-house development */
    function mayNoteVideo(row, house) {
      if (!row || !can(who, 'noteVideo') || !seesDeal(row)) return false;
      if (everyState) return true;
      if (view === 'ops') return marketOk(row.market);
      return !!myId && has((row.core || {}).agentIds, myId) && (!!row.dev_project_id || !!house || (marketOk(row.market) && !has(NOT_LIVE, row.stage || 'Archived')));
    }

    function inScope(job) {
      if (closed || !job || !seesDeal(job)) return false;
      if (!marketOk(job.market) && !exception(job)) return false;
      if (narrow && !isLive(job) && !job.devProjectId) return false;
      return true;
    }

    /* in one of the person's own states: what "my state's listings" means on Resell and in "N listings need you" (inList is wider) */
    function inState(job) { return !closed && !!job && marketOk(job.market); }

    function inList(job) {
      if (closed || !job || !seesDeal(job)) return false;
      if (view !== 'owner' && isTest(job)) return false;
      // another state's unit shows on its development's own page; a home that is a listing of its own (D169) stays with an ops manager, who listed it as a development
      if (job.devProjectId && !marketOk(job.market) && !(view === 'ops' && job.ownListing)) return false;
      if (!marketOk(job.market) && !exception(job)) return false;
      if (view === 'agent' && job.type === 'development' && !job.devProjectId && !has(devStates, job.market)) return false;   // D155: an agent lists only their own state's developments; a New York agent, none (a one-house development's house is its unit, above)
      if (narrow && !isLive(job)) return false;
      return true;
    }

    function eventInScope(ev, job) {
      if (closed || !ev) return false;
      if (job) return inList(job) && (!job.ownListing || inState(job));   // a showing at another state's home is that state's
      if (ev.property_id || ev.propertyId) return false;   // tied to a deal that isn't there
      return everyState || marketOk(ev.market);
    }

    var leads = view === 'owner' || view === 'full' ? 'all' : view === 'ops' ? 'open' : view === 'agent' ? 'mine' : 'none';
    var errors = view === 'owner' || view === 'full' ? 'all' : view === 'ops' ? 'markets' : 'none';

    /* An ops manager sees Errors lines on every state's developments, as they list them (Matt, 2026-12-14: "yes ops
       should see errors for other states devs"). A unit's lines follow the unit: only in its own state, like the list. */

    function errorInScope(line, job) {
      if (errors === 'none' || !line) return false;
      if (job) return inList(job);
      if (errors === 'all') return true;
      if (line.drift || line.kind === 'drift') return false;   // roster drift: every-state views only
      return marketOk(line.market);
    }

    function errorToFix(line, job) {
      if (!job || isTest(job) || !errorInScope(line, job)) return false;
      if (view === 'owner') return true;
      if (line.toMatt || line.fixAt === 'Matt') return false;
      if (can(who, 'fixErrors')) return true;
      var table = line.owner ? line.owner.table : job.type === 'development' ? 'dev_projects' : 'properties';
      return can(who, 'fixOwnErrors') && table === 'properties' && marketOk(job.market);
    }

    return {
      view: view, markets: markets, nav: nav, under: under, pages: pages,
      pageAllowed: function (key) { return has(pages, key); },
      syncs: view === 'owner', tools: view === 'owner', make: view === 'owner',
      archived: view === 'owner' || view === 'full' || view === 'ops',
      errors: errors, leads: leads, devStates: devStates,
      budgets: view === 'owner' || who.role === 'admin' || view === 'ops',
      can: function (cap, market) { return can(who, cap, market); },
      isMine: isMine, seesDeal: seesDeal, inScope: inScope, inList: inList, inState: inState, eventInScope: eventInScope, errorInScope: errorInScope, errorToFix: errorToFix, mayEdit: mayEdit, mayNoteVideo: mayNoteVideo, mayMakeSheet: mayMakeSheet, mayOpenPaperwork: mayOpenPaperwork, mayAsk: mayAsk,
      steps: steps, seesStep: seesStep, seesMilestone: seesMilestone, devRows: devRows
    };
  }

  /* "View as" (stage 11b; Matt, 2026-12-14: "give me a toggle ... to turn off my special view perms so I can see what
     Jonathan or ops managers would see"). The owner alone may look at the workspace pages as one of these people: the
     names are the roster's own, so "your deals" are that person's (Sydney is marketing, not an agent, with no roster row). It changes only what the pages draw. The database
     still knows the owner, so nothing is read or hidden by it that the owner couldn't see, and anything saved is saved
     as the owner (GVC_PROPS.realName). GVC_PROPS.whoAmI applies it; the shell's account menu sets it. */
  var PREVIEWS = [
    { key: 'admin', label: 'Jonathan Conlon', note: 'admin', who: { name: 'Jonathan Conlon', initials: 'JC', role: 'admin', market: null, markets: null } },
    { key: 'ops-nyc', label: 'Ayuen Gai', note: 'ops manager, NYC', who: { name: 'Ayuen Gai', initials: 'AG', role: 'ops', market: 'NYC', markets: ['NYC'] } },
    { key: 'ops-nj-fl', label: 'James Huber', note: 'ops manager, NJ and FL', who: { name: 'James Huber', initials: 'JH', role: 'ops', market: 'NJ', markets: ['NJ', 'FL'] } },
    { key: 'marketing', label: 'Sydney Manno', note: 'marketing', who: { name: 'Sydney Manno', initials: 'SM', role: 'marketing', market: null, markets: null } },
    { key: 'agent-nyc', label: 'Katie Cook', note: 'agent, NYC', who: { name: 'Katie Cook', initials: 'KC', role: 'team', market: 'NYC', markets: ['NYC'] } },
    { key: 'agent-nj', label: 'Marli Silver', note: 'agent, NJ', who: { name: 'Marli Silver', initials: 'MS', role: 'team', market: 'NJ', markets: ['NJ'] } },
    { key: 'agent-fl', label: 'Nicole Melveney', note: 'agent, FL', who: { name: 'Nicole Melveney', initials: 'NM', role: 'team', market: 'FL', markets: ['FL'] } },
    { key: 'site', label: 'TJ Verdiglione', note: 'site lead', who: { name: 'TJ Verdiglione', initials: 'TV', role: 'site', market: 'NJ', markets: ['NJ'] } }
  ];

  /* whose showings and feedback an agent may add to (0093 asks the same in the database): the listing's confirmed agents, or, while
     nobody is confirmed, the ones its Asana task names while it is open. deal: { agentIds, suggestedAgentIds, stage }; a stage that isn't
     given isn't judged, and the database still does */
  var SHUT = ['Archived', 'Off market', 'Not won', 'Sold', 'Rented'];
  function onListing(deal, id) {
    if (!deal || !id) return false;
    var on = deal.agentIds == null ? [] : deal.agentIds;
    if (!Array.isArray(on)) return false;
    if (on.length) return has(on, id);
    return Array.isArray(deal.suggestedAgentIds) && has(deal.suggestedAgentIds, id) && (deal.stage === undefined || (!!deal.stage && !has(SHUT, deal.stage)));
  }

  return { onListing: onListing, of: of, withoutLand: withoutLand, unplaced: unplaced, USUAL: USUAL, isLive: isLive, can: can, isTest: isTest, CAPS: CAPS, PREVIEWS: PREVIEWS };
});
