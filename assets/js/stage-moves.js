/* ============================================================
   STAGE MOVES — the one way a New York listing leaves the market from the workspace (R3 and R3b, D158 and D164).

   One table, read by everything that needs it, so the page, the database and the desktop app cannot drift:
     - the job page's "Take it off the market" menu (assets/js/job-page/stage-ask.js) offers a listing only the moves
       allowed from its stored stage;
     - ask_stage() (migration 0045) holds an SQL copy of `from`; scripts/test-migrations.js holds that copy to this file;
     - the desktop app's writer turns a move into ONE write to Asana, the move into the Graveyard section, and checks
       Asana's own stage against `from` before it writes. It never writes the Listing Status: Asana's own rule
       ("Section/Status Sync") sets it from the section a second or two later.

   Each move:
     section   the section to move the task to, written as asana-map.js's norm() writes it (lower case, emoji dropped)
     from      the stored stages (properties.stage; Active is stored as 'Live') the move is allowed from
     to        the stored stage the move ends in, once the next read brings it back

   The three moves are three REASONS, not three Asana states: Asana cannot hold "lost" versus "withdrawn" versus "paused"
   (it has no Listing Removed status and no TOTM section), so the desktop app keeps the reason itself, in the listing's
   properties.asana.offWhy, and every move goes to the Graveyard section.

   Nothing here brings a listing back: that is done in Asana, which then rebuilds its checklist and tells the team. ASANA_ONLY are the
   stages that get a quiet line saying so (the job page): a listing off the market, and one in a deal stage, whose way
   out is Asana's too.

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

  /* the move words are what ask_stage() takes and what an asana_writes stage row carries as its value; they are also
     the reason words the desktop app stores (properties.asana.offWhy) */
  var MOVES = {
    'lost':      { section: 'graveyard', from: ['Prep', 'Live'], to: 'Off market' },
    'withdrawn': { section: 'graveyard', from: ['Prep', 'Live'], to: 'Off market' },
    'paused':    { section: 'graveyard', from: ['Prep', 'Live'], to: 'Off market' }
  };
  /* the order the menu lists them in */
  var ORDER = ['lost', 'withdrawn', 'paused'];
  /* the stages whose way back or way out is Asana's, not the workspace's: they get the quiet line, no control */
  var ASANA_ONLY = ['Off market', 'Accepted offer', 'In contract'];

  function of(move) { return Object.prototype.hasOwnProperty.call(MOVES, move) ? MOVES[move] : null; }

  /* may this move be made from this stored stage? */
  function allowedFrom(move, stage) {
    var m = of(move);
    return !!m && m.from.indexOf(stage) !== -1;
  }
  /* the moves a listing at this stored stage is offered, in menu order */
  function movesFrom(stage) { return ORDER.filter(function (k) { return allowedFrom(k, stage); }); }

  /* the switch's "on" word (sync_state kind 'stage-write', column detail) */
  var ON = ['on'];
  function isOn(detail) { return ON.indexOf(detail) !== -1; }

  return { MOVES: MOVES, ORDER: ORDER, ASANA_ONLY: ASANA_ONLY, ON: ON, of: of, allowedFrom: allowedFrom, movesFrom: movesFrom, isOn: isOn };
});
