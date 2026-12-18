/* ============================================================
   STAGE MOVES — the ways a New York listing leaves the market and comes back (R3, D158).

   One table, read by everything that needs it, so the page, the database and the desktop app cannot drift:
     - the job page's "Something changed" menu (assets/js/job-page/stage-ask.js) offers a listing only the moves
       allowed from its stored stage;
     - ask_stage() (migration 0043) holds an SQL copy of `from`; scripts/test-migrations.js holds that copy to this file;
     - the desktop app's writer turns a move into Asana's two writes (the Listing Status option, then the section)
       and checks Asana's own stage against `from` before it writes.

   Each move:
     status    the Listing Status option to set, as asana-map.js's norm() writes it (lower case, emoji dropped)
     section   the section to move the task to, written the same way
     from      the stored stages (properties.stage; Active is stored as 'Live') the move is allowed from
     to        the stored stage the move ends in, once the next read brings it back

   Asana has no "TOTM" or "Listing Removed" section (read 2026-12-18): those are Listing Status options only, so every
   way off the market goes to the Graveyard section and the status says which.

   DEAL_STAGES are the stages a move may leave only once the second proof has passed: the switch then says
   'on+deals' (see allowedFrom). Until then a listing in Accepted offer or In contract is offered nothing.

   Every status and section word must be a key of asana-map.js's stage table (STAGES); scripts/test-asana-map.js
   checks it. This file holds no copy of that table or of norm().

   Works in the browser (window.GVC_STAGE_MOVES) and in Node (require), like asana-map.js.
   ============================================================ */
(function (global, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else global.GVC_STAGE_MOVES = factory();
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  var DEAL_STAGES = ['Accepted offer', 'In contract'];
  var OFF_FROM = ['Prep', 'Live'].concat(DEAL_STAGES);

  /* the move words are what ask_stage() takes and what an asana_writes stage row carries as its value */
  var MOVES = {
    'lost':         { status: 'graveyard',       section: 'graveyard',       from: OFF_FROM.slice(),      to: 'Off market' },
    'withdrawn':    { status: 'listing removed', section: 'graveyard',       from: OFF_FROM.slice(),      to: 'Off market' },
    'paused':       { status: 'totm',            section: 'graveyard',       from: OFF_FROM.slice(),      to: 'Off market' },
    'back':         { status: 'in prep to list', section: 'in prep to list', from: ['Off market'],        to: 'Prep' },
    'fell-through': { status: 'active',          section: 'active',          from: DEAL_STAGES.slice(),   to: 'Live' }
  };
  /* the order the menu lists them in */
  var ORDER = ['fell-through', 'lost', 'withdrawn', 'paused', 'back'];

  function of(move) { return Object.prototype.hasOwnProperty.call(MOVES, move) ? MOVES[move] : null; }
  function needsDeals(stage) { return DEAL_STAGES.indexOf(stage) !== -1; }

  /* may this move be made from this stored stage? `deals` is true only when the switch says 'on+deals' */
  function allowedFrom(move, stage, deals) {
    var m = of(move);
    if (!m || m.from.indexOf(stage) === -1) return false;
    return !needsDeals(stage) || deals === true;
  }
  /* the moves a listing at this stored stage is offered, in menu order */
  function movesFrom(stage, deals) { return ORDER.filter(function (k) { return allowedFrom(k, stage, deals); }); }

  /* the switch's two "on" words (sync_state kind 'stage-write', column detail), and whether a word allows the deal stages */
  var ON = ['on', 'on+deals'];
  function isOn(detail) { return ON.indexOf(detail) !== -1; }
  function hasDeals(detail) { return detail === 'on+deals'; }

  return { MOVES: MOVES, ORDER: ORDER, DEAL_STAGES: DEAL_STAGES, ON: ON, of: of, needsDeals: needsDeals, allowedFrom: allowedFrom, movesFrom: movesFrom, isOn: isOn, hasDeals: hasDeals };
});
