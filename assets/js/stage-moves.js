/* ============================================================
   STAGE MOVES — the moves a New York listing makes from the workspace: off the market, back, and a deal that falls through (R3, R3b and R3c, D158, D164 and D165).

   One table, read by everything that needs it, so the page, the database and the desktop app cannot drift:
     - the job page's "Take it off the market" menu (assets/js/job-page/stage-ask.js) offers a listing only the moves
       allowed from its stored stage;
     - ask_stage() (migration 0046) holds an SQL copy of `from` and of which moves are `loud`; scripts/test-migrations.js holds
       that copy to this file;
     - the desktop app's writer turns a move into ONE write to Asana, a move of the task into one section, and checks
       Asana's own stage (or, for a bring-back, its section) before it writes. It never writes the Listing Status: Asana's own rule
       ("Section/Status Sync") sets it from the section a second or two later.

   Each move:
     section   the section to move the task to, written as asana-map.js's norm() writes it (lower case, emoji dropped)
     from      the stored stages (properties.stage; Active is stored as 'Live') the move is allowed from
     to        the stored stage the move ends in, once the next read brings it back
     group     'off' (the three reasons), 'back' (the two ways back) or 'fell' (a deal that fell through)
     loud      true when Asana will email people (it rebuilds a checklist): the switch word 'on+back' is needed, and one
               loud move at a time per listing
     fromSection  (a bring-back only) the task must be in this section in Asana too; a status can lag a section move

   Three moves are REASONS, not Asana states: Asana cannot hold "lost" versus "withdrawn" versus "paused"
   (it has no Listing Removed status and no TOTM section), so the desktop app keeps the reason itself, in the listing's
   properties.asana.offWhy, and every one goes to the Graveyard section. The other three go to a section Asana's own rules react to:
   it rebuilds the checklist and emails the team, which is why they are `loud` (R3c: Matt, 2026-12-20, single moves that notify are fine).
   ASANA_ONLY are the stages where the control may not be drawn (the switch is not on+back, the task is complete, or a bring-back is
   not offered), so the job page may show a quiet line saying to do it in Asana.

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
    'lost':      { section: 'graveyard', from: ['Prep', 'Live'], to: 'Off market', group: 'off', loud: false },
    'withdrawn': { section: 'graveyard', from: ['Prep', 'Live'], to: 'Off market', group: 'off', loud: false },
    'paused':    { section: 'graveyard', from: ['Prep', 'Live'], to: 'Off market', group: 'off', loud: false },
    'back-active':       { section: 'active', from: ['Off market'], fromSection: ['graveyard'], to: 'Live', group: 'back', loud: true },
    'back-prep':         { section: 'in prep to list', from: ['Off market'], fromSection: ['graveyard'], to: 'Prep', group: 'back', loud: true },
    'deal-fell-through': { section: 'active', from: ['Accepted offer', 'In contract'], to: 'Live', group: 'fell', loud: true }
  };
  /* the order the menu lists them in */
  var ORDER = ['lost', 'withdrawn', 'paused', 'back-active', 'back-prep', 'deal-fell-through'];
  /* the stages where the control may not be there, so the quiet line may show (the job page) */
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
  var ON = ['on', 'on+back'];     // the quiet take-off family
  var ON_LOUD = ['on+back'];      // the words a loud move needs
  /* with no move: the quiet take-off family; with a loud move: on+back only; with a reason: either word */
  function isOn(detail, move) {
    var m = move === undefined ? null : of(move);
    if (move !== undefined && !m) return false;
    return (m && m.loud ? ON_LOUD : ON).indexOf(detail) !== -1;
  }

  return { MOVES: MOVES, ORDER: ORDER, ASANA_ONLY: ASANA_ONLY, ON: ON, ON_LOUD: ON_LOUD, of: of, allowedFrom: allowedFrom, movesFrom: movesFrom, isOn: isOn };
});
