/* ============================================================
   STAGE MOVES — the moves a listing makes from the workspace: off the market, back, and a deal that falls through (R3, R3b and R3c, D158, D164 and D165;
   every market since R11, each with its own switch).

   One table, read by everything that needs it, so the page, the database and the desktop app cannot drift:
     - the job page's "Take it off the market" menu (assets/js/job-page/stage-ask.js) offers a listing only the moves
       allowed from its stored stage;
     - ask_stage() (migration 0046, 0052 for New Jersey and Florida, 0053 for 'to-prep', 0072 for the pitch's two) holds an SQL copy of `from` and of which moves are `loud`; scripts/test-migrations.js holds
       that copy to this file;
     - the desktop app's writer turns a move into ONE write to Asana, a move of the task into one section, and checks
       Asana's own stage (or, for a bring-back, its section) before it writes. It never writes the Listing Status: Asana's own rule
       ("Section/Status Sync") sets it from the section a second or two later.

   Each move:
     section   the section to move the task to, written as asana-map.js's norm() writes it (lower case, emoji dropped)
     from      the stored stages (properties.stage; Active is stored as 'Live') the move is allowed from
     to        the stored stage the move ends in, once the next read brings it back
     group     'house' (a new house that is ready to list, and its way back), 'forward' (on the market, offer accepted, signed, closed, all done), 'off' (the three reasons), 'prep' (Active back to In Prep to be relisted), 'back' (the two ways back), 'fell' (a deal that fell through) or 'pitch' (how a pitch ended)
     loud      true when Asana will email people (it rebuilds a checklist): the switch word 'on+back' is needed, and one
               loud move at a time per listing
     fromSection  (a bring-back, 'to-prep' and the pitch's two) the task must be in this section in Asana too; a status can lag a section move

   Three moves are REASONS, not Asana states: Asana cannot hold "lost" versus "withdrawn" versus "paused"
   (it has no Listing Removed status and no TOTM section), so the desktop app keeps the reason itself, in the listing's
   properties.asana.offWhy, and every one goes to the Graveyard section. The other three go to a section Asana's own rules react to:
   it rebuilds the checklist and emails the team, which is why they are `loud` (R3c: Matt, 2026-12-20, single moves that notify are fine).
   'to-prep' (R11b) is an Active listing taken off to be relisted: it goes to In Prep to List, no reason is kept, and the desktop app moves it only
   when Asana adds no second checklist (GVC_MARKETS.relistReady, asked of the task as it is). It has a switch row of its own beside the
   market's, PREP_KIND, whose word names its markets ('on:NYC'): isOn never says yes to it, ask isOn(detail) and prepOn(row, market, now) both.
   A pitch (0072) ends one of two ways: 'won' moves the same task on to In Prep to List, loud as any move there; 'pitch-lost' goes to the Graveyard,
   where the sync keeps the listing as Archived, "Pitch lost". Neither keeps a reason word. One added by mistake makes the same move as a lost one
   ('pitch-mistake'), and the desktop app keeps the word 'mistake' in asana.offWhy, so it never reads as a pitch we lost. 'pitch-back' undoes either:
   back to Leads, loud (Asana may tell people about a new lead), and only for a row Asana archived that was never listed.
   A forward move takes the listing on to its next stage with the day it happened. `date` names the Asana date written with it (MOVE_DATES), in the
   same row (0075: stage_on, and stage_from, the date the person saw); `ifField` says a market whose tasks have no such field (AO Date outside New York)
   writes none. They go through ask_forward(), not ask_stage(), and need a switch row of their own beside the market's, FORWARD_KIND, which only an app
   that can make them writes: ask isOn(detail, move) and forwardOn(row, market, now) both. `needs` is the section the stored listing must be in for
   'finished' to be offered at all (a sale or a rental long closed has nothing to finish): pass the section to movesFrom.
   A new house (group 'house'): 'ready-to-list' takes its one task out of TJ New Dev, 'still-building' puts it back. New Jersey only, and only a house that
   belongs to a development. Both start and end at In Prep, so a page reads the SECTION to know that one has landed, and movesFrom never names them: ask
   houseMove(row, isHouse), isHouse meaning a development names this listing as its house (its row may not say so itself). They go through ask_house() (0079).
   ASANA_ONLY are the stages where the control may not be drawn (the switch is not on+back, the task is complete, or a bring-back is
   not offered), so the job page may show a quiet line saying to do it in Asana.

   Not every home is moved from here (New Jersey and Florida; ask_stage() and the desktop app hold the same two tests):
     beingBuilt(row)   a development's house that isn't ready to list: its task is in Asana's TJ New Dev section, or it is at In Prep in a
                       New Jersey development with no section stored. Its one move is 'ready-to-list'.
     onPipeline(row)   its one task is on Jonathan's ND Pipeline too, where another rule could react. PIPELINE_HELD names those tasks for the
                       page (the database and the desktop app read dev_pipeline itself), until the switch row PIPELINE_KIND is on.
   switchKind(market) names a market's own switch row in sync_state; a market with none is never on.

   Every section word must be a key of asana-map.js's stage table (STAGES); scripts/test-asana-map.js checks it. This
   file holds no copy of that table or of norm().

   Works in the browser (window.GVC_STAGE_MOVES) and in Node (require), like asana-map.js.
   ============================================================ */
(function (global, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else global.GVC_STAGE_MOVES = factory();
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  var IN_CONTRACT = ['in contract', 'fully executed/board package', 'financing & package'];   // asana-map.js's words for the stage
  /* the Asana date each forward move writes, by its workspace name */
  var MOVE_DATES = { listedOn: '🗓️ Listing Date', acceptedOfferOn: '🗓️ AO Date', contractOn: '🗓️ CS Date', closedOn: '🗓️ Closing Date' };

  /* the move words are what ask_stage() takes and what an asana_writes stage row carries as its value; they are also
     the reason words the desktop app stores (properties.asana.offWhy) */
  var MOVES = {
    'go-active':   { section: 'active', from: ['Prep'], fromSection: ['in prep to list'], to: 'Live', group: 'forward', loud: true, date: 'listedOn' },
    'offer-in':    { section: 'accepted offer/attorney review', from: ['Live'], fromSection: ['active'], to: 'Accepted offer', group: 'forward', loud: true, date: 'acceptedOfferOn', ifField: true },
    'signed':      { section: 'in contract', from: ['Accepted offer'], fromSection: ['accepted offer/attorney review', 'accepted offer'], to: 'In contract', group: 'forward', loud: true, date: 'contractOn' },
    'closed-open': { section: 'post-closing', from: ['In contract'], fromSection: IN_CONTRACT, to: 'Sold', group: 'forward', loud: true, date: 'closedOn' },   // (a rental ends as Rented: endsIn)
    'closed-done': { section: 'complete', from: ['In contract'], fromSection: IN_CONTRACT, to: 'Sold', group: 'forward', loud: true, date: 'closedOn' },
    'finished':    { section: 'complete', from: ['Sold', 'Rented'], fromSection: ['post-closing'], to: 'Sold', group: 'forward', loud: true, needs: /post-?closing/i },
    'lost':      { section: 'graveyard', from: ['Prep', 'Live'], to: 'Off market', group: 'off', loud: false },
    'withdrawn': { section: 'graveyard', from: ['Prep', 'Live'], to: 'Off market', group: 'off', loud: false },
    'paused':    { section: 'graveyard', from: ['Prep', 'Live'], to: 'Off market', group: 'off', loud: false },
    'to-prep':   { section: 'in prep to list', from: ['Live'], fromSection: ['active'], to: 'Prep', group: 'prep', loud: false },
    'back-active':       { section: 'active', from: ['Off market'], fromSection: ['graveyard'], to: 'Live', group: 'back', loud: true },
    'back-prep':         { section: 'in prep to list', from: ['Off market'], fromSection: ['graveyard'], to: 'Prep', group: 'back', loud: true },
    'deal-fell-through': { section: 'active', from: ['Accepted offer', 'In contract'], to: 'Live', group: 'fell', loud: true },
    'won':        { section: 'in prep to list', from: ['Pitch'], fromSection: ['leads'], to: 'Prep', group: 'pitch', loud: true },
    'pitch-lost': { section: 'graveyard', from: ['Pitch'], fromSection: ['leads'], to: 'Off market', group: 'pitch', loud: false },   // the sync then keeps it as Archived, "Pitch lost"
    'pitch-mistake': { section: 'graveyard', from: ['Pitch'], fromSection: ['leads'], to: 'Off market', group: 'pitch', loud: false },   // the same move; Archived, "Added by mistake"
    'ready-to-list':  { section: 'in prep to list', from: ['Prep'], fromSection: ['tj new dev'], to: 'Prep', group: 'house', loud: true },
    'still-building': { section: 'tj new dev', from: ['Prep'], fromSection: ['in prep to list'], to: 'Prep', group: 'house', loud: true },   // the way back: the steps Asana added stay
    'pitch-back': { section: 'leads', from: ['Archived'], fromSection: ['graveyard'], to: 'Pitch', group: 'back', loud: true }   // only one Asana archived (backPitch, below)
  };
  /* the order the menu lists them in */
  var ORDER = ['go-active', 'offer-in', 'signed', 'closed-done', 'closed-open', 'finished', 'lost', 'withdrawn', 'paused', 'to-prep', 'back-active', 'back-prep', 'deal-fell-through', 'won', 'pitch-lost', 'pitch-mistake', 'pitch-back', 'ready-to-list', 'still-building'];
  /* the stages where the control may not be there, so the quiet line may show (the job page) */
  var ASANA_ONLY = ['Off market', 'Accepted offer', 'In contract'];

  function of(move) { return Object.prototype.hasOwnProperty.call(MOVES, move) ? MOVES[move] : null; }

  /* may this move be made from this stored stage? */
  function allowedFrom(move, stage) {
    var m = of(move);
    return !!m && m.from.indexOf(stage) !== -1;
  }
  /* the moves a listing at this stored stage (and, for 'finished', in this stored section) is offered, in menu order */
  function movesFrom(stage, section) {
    return ORDER.filter(function (k) { return MOVES[k].group !== 'house' && allowedFrom(k, stage) && (!MOVES[k].needs || MOVES[k].needs.test(String(section || ''))); });
  }
  /* the stored stages a move may end in: a closed rental is Rented, a closed sale Sold */
  function endsIn(move) { var m = of(move); return !m ? [] : m.to === 'Sold' ? ['Sold', 'Rented'] : [m.to]; }
  /* the Asana date this listing's move asks for: its field's name; null when it asks for none; false when it needs one the stored task doesn't have */
  function dateOf(move, row) {
    var name = dateField(move), f = (row && row.asana && row.asana.fields) || {};
    return !name || own(f, name) ? name : MOVES[move].ifField && elsewhere(row) ? null : false;
  }
  /* the Asana date a move writes, or null */
  function dateField(move) { var m = of(move); return m && m.date ? MOVE_DATES[m.date] : null; }

  /* the switch row each market reads (sync_state.kind); New York keeps the one it had */
  var KIND = { NYC: 'stage-write', NJ: 'stage-write-nj', FL: 'stage-write-fl' }, PIPELINE_KIND = 'stage-write-pipeline';
  function own(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function switchKind(market) { return own(KIND, market) ? KIND[market] : null; }

  function elsewhere(row) { return !!row && !!switchKind(row.market) && row.market !== 'NYC'; }
  /* Asana's own section names start with an emoji ("🏗️TJ New Dev"), so the words are looked for, never the whole name */
  function beingBuilt(row) {
    if (!elsewhere(row)) return false;
    var s = (row.asana && row.asana.section) || '';
    return /TJ New Dev/i.test(s) || (!s && row.market === 'NJ' && row.stage === 'Prep' && !!row.dev_project_id);
  }
  /* a house in a New Jersey development, ours to sell and still at In Prep: may it make a house's move at all? */
  function houseOk(row, isHouse) { return !!row && row.market === 'NJ' && row.side !== 'buy' && row.stage === 'Prep' && !!(row.dev_project_id || isHouse); }
  /* the one it may make from the section stored now, or null. A blank section is never guessed at. The way back is only for one that came from TJ New Dev and
     hasn't left In Prep since (leftNewDevAt, helper/asana/apply.js): a home that was for sale and is being relisted is no house being built */
  function houseMove(row, isHouse) {
    var s = String((row && row.asana && row.asana.section) || '');
    return !houseOk(row, isHouse) ? null : /TJ New Dev/i.test(s) ? 'ready-to-list' : /In Prep to List/i.test(s) && row.asana.leftNewDevAt ? 'still-building' : null;
  }
  /* listings whose task is also a line of the new development pipeline, by the task's number */
  var PIPELINE_HELD = { '1212670906141693': '619-bradley' };
  function onPipeline(row) { return elsewhere(row) && own(PIPELINE_HELD, String(row.asana_gid || '')); }

  /* the switch's "on" word (sync_state, column detail) */
  var ON = ['on', 'on+back'];     // the quiet take-off family
  var ON_LOUD = ['on+back'];      // the words a loud move needs
  /* with no move: the quiet take-off family; with a loud move: on+back only; with a reason: either word */
  function isOn(detail, move) {
    var m = move === undefined ? null : of(move);
    if (move !== undefined && !m || m && m.group === 'prep') return false;   // 'to-prep' needs prepOn as well
    return (m && m.loud ? ON_LOUD : ON).indexOf(detail) !== -1;
  }

  /* is 'to-prep' on in this market: its own row, fresh, names it. The market's own row must say on too (isOn(detail)) */
  var PREP_KIND = 'stage-write-prep', PREP_FRESH_MS = 15 * 60000;
  function prepOn(row, market, now) { return names(row, market, now); }
  /* the same for the forward moves, in their own row */
  var FORWARD_KIND = 'stage-forward';
  function forwardOn(row, market, now) { return names(row, market, now); }
  function names(row, market, now) {
    var d = row && row.ok === true ? String(row.detail || '') : '';
    return d.slice(0, 3) === 'on:' && !!switchKind(market) && d.slice(3).split(',').indexOf(market) !== -1 &&
      (now === undefined ? Date.now() : +new Date(now)) - Date.parse(row.checked_at) < PREP_FRESH_MS;
  }

  return { MOVES: MOVES, ORDER: ORDER, ASANA_ONLY: ASANA_ONLY, ON: ON, ON_LOUD: ON_LOUD, of: of, allowedFrom: allowedFrom, movesFrom: movesFrom, endsIn: endsIn, MOVE_DATES: MOVE_DATES, dateField: dateField, dateOf: dateOf, isOn: isOn,
    FORWARD_KIND: FORWARD_KIND, forwardOn: forwardOn,
    switchKind: switchKind, PIPELINE_KIND: PIPELINE_KIND, PREP_KIND: PREP_KIND, prepOn: prepOn, beingBuilt: beingBuilt, houseOk: houseOk, houseMove: houseMove, PIPELINE_HELD: PIPELINE_HELD, onPipeline: onPipeline };
});
