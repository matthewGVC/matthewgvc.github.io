/* ============================================================
   JOB PAGE: "Change the stage", "Take it off the market", "Bring it back" and "The deal fell through" (0075, R3, R3b and R3c, D158, D164 and D165), the quiet link in the
   header of a listing's Stages and dates card. One trigger, whose words follow the stage. Every market since R11, each on its own switch.

     GVC_JP.stageAsk.html(ctx)       → the two hosts' HTML: { control, line } (drawn from what has been read so far)
     GVC_JP.stageAsk.wire(ctx)       → reads the switch and the listing's newest ask (once per page load), draws, wires

   The person who learns a listing is off the market says why here, once: we lost it, the seller withdrew it, or it is off
   the market for now. Later they can bring it back (to Active or to In Prep to List) or say the deal fell through (it goes back to
   Active). The page asks the database (ask_stage, migration 0046), which adds one row for the desktop app; the app keeps the reason
   on the listing (a take-off), then tells Asana (it moves the task into one section; Asana's own rule sets the status), and the normal
   read brings the new stage back, usually within a minute. Nothing here changes the listing's stage itself: Asana stays the master of
   stage. A bring-back and a deal that fell through are LOUD: they need the switch's second word, on+back, and each confirm sentence says what
   Asana then does, by that market's own rules (GVC_MARKETS.asanaAdds): a checklist comes only on the way into In Prep to List, in New York and
   New Jersey, while the Exclusive Date is empty. When that date was not read, New York keeps its old sentence and New Jersey says what may happen.

   Moving it forward (0075): on the market, offer accepted, signed, closed and "everything is done" come first in the same sheet, which then reads
   "Change the stage". Each asks for the day it happened (today filled in; the date Asana has beside it, or filled in for a closing whose contract date
   is known) and goes through ask_forward with the date the person saw, so a newer one in Asana is never written over. They are offered while the
   market's switch is on+back and the 'stage-forward' row names it, and while one is on its way nothing else is. The card's own link to Asana
   (#moveOn) is hidden while one is offered or on its way. What Asana adds is said before the press (GVC_MARKETS.moveWords).

   The control is drawn only when ALL hold:
     - the page is a listing (not a pitch or a development; a development's one house counts outside New York), not a buy side,
       with an Asana task that is still there;
     - outside New York, the house is not still being built (GVC_STAGE_MOVES.beingBuilt: its one move then is "Is it ready to list?", below, and where that can't be asked one quiet line says how), and its task is not on the
       new development pipeline too (onPipeline), unless the sync_state row 'stage-write-pipeline' is fresh and says on;
     - the viewer may mark a stage (GVC_SEES 'markStage': owner, admin, ops) and, for an ops manager, the listing is in
       one of their markets;
     - the switch is fresh and allows the move: the market's own sync_state row (GVC_STAGE_MOVES.switchKind; New York's is 'stage-write') is ok, was checked in the 15 minutes before the page read it (the
       desktop app writes it each minute, so a stopped app closes the door: the control is then drawn disabled, and #stageAway says why), and says 'on' or 'on+back' for a take-off, 'on+back' only
       for a loud move;
       Back to In Prep to relist also needs its own row, 'stage-write-prep', as fresh and naming the market ('on:NYC');
     - the move table (assets/js/stage-moves.js) offers at least one move from the listing's stored stage; a bring-back also needs the
       stored section to be the Graveyard; the Asana task is not complete; and for a loud move the newest stage row is not waiting,
       working or done for the same move under 10 minutes ago.

   We're getting it ready to relist (R11b, migration 0053): a fourth row on an Active listing, where its switch names the market; the four then carry
   a small line each. It moves the task to In Prep to List and keeps no reason. Asana adds a second checklist when the Exclusive Date is blank, so
   (GVC_MARKETS.relistReady on the stored fields) a blank one gets a step of its own instead of the confirm step: Change the dates (dates-ask.js) or a
   link to the task, then "It's filled in, go ahead". The desktop app reads the task itself and is the one that decides. "Nobody is emailed" is said
   of it only where the market's quietPrep is true. A line names Start a fresh folder when the Folder card will offer it (folder.js freshNext).

   How did the pitch go? (0072): on a pitch the same link asks that, with "We won it" (to In Prep to List, loud: on+back) and "We didn't get it" (to the
   Graveyard; the read then archives it as Pitch lost), and "It was added by mistake" (the same move, archived as Added by mistake; its folder is left
   alone). An archived pitch then offers "Bring the pitch back" (to Leads, loud), unless Matt archived it or its home is live again. With only the second offered the sheet still opens on its row, never straight on the
   confirm step, and the card's own "Moved on? Change the stage in Asana" stays; it is hidden only while "We won it" is offered here.

   Is it ready to list? (0079, ask_house): a new house in New Jersey has one Asana task, in TJ New Dev until it is finished. This moves that task to In Prep to
   List; no second one is made. It is the only move a house being built has, so the sheet opens on its confirm step. A house of a two-house lot has it in its
   Stages and dates card; a development that is one house has no such card yet, so its page draws a small box by the schedule (houseBox) with the same hosts.
   Afterwards the other moves come, with "It's still being built" last: the way back to TJ New Dev. Its stage is In Prep before and after, so the
   task's section says when it has landed (houseMoveOf). A blank section offers nothing.

   How it is drawn (the styles are in workspace/job/index.html):
     - the trigger is a text link with a small chevron, right-aligned in the card's header: no fill, never a pill;
     - it opens one native <dialog>. On a phone (640px and under) that is a sheet from the bottom of the screen, opened
       as a modal: the focus stays inside it, Escape and a tap outside close it. On a wider screen it is a popover under
       the trigger, and the card grows for as long as it is open so that the popover covers nothing outside the card;
     - inside: "Why is <listing> coming off the market?" (In Prep: "Why are we stopping <listing>?") with the three reasons, or "Where does <listing> go back to?" with the two
       targets (the one it left first, marked "(where it was)", when that is known), as plain rows, Cancel last. The arrow keys move
       between rows. Choosing a row replaces the rows with the one confirm step (an alertdialog; the focus goes to its
       sentence, not to Yes): what happens, "Elliman's site is not changed by this.", then Yes and Cancel. Yes calls
       ask_stage, once. When only one move is offered (the deal that fell through, or a bring-back with one target) the sheet opens
       straight on its confirm step and Cancel closes it;
     - closing it, however it closes, gives the focus back to the trigger.
   Under the owner's View as the same rules run with the real switch, stage, section and completed state (only the previewed person differs, and
   the in-flight rule is ignored): whatever the real viewer would see is drawn, the control disabled with "Preview only", and ask_stage is never called.

   Under the listing's name, one line from its newest asana_writes row of field 'stage' (anyone who opens the page reads it):
     waiting or working, under 10 minutes old   "Avery marked it lost at 3:40 pm. Asana is updating." ("brought it back to Active",
                                                "marked the deal as fallen through"; for a rental, "the application")
     waiting or working, 10 minutes to a day    "Avery marked it lost at 3:40 pm, but Matt's computer has not sent it to Asana. Nothing has changed. …"
     done, until the stage has changed          take-off: "Asana has been updated. The stage here follows shortly."
                                                bring-back or fell through: "Moved in Asana at <time>. This page catches up in a few minutes."
                                                (done_at, else asked_at; no claim about the present)
     failed, under a day old                    "Asana could not be updated: <reason>." then "Nothing changed." only when
                                                nothing was written, and Try again, which asks for the same move again
                                                (a new row: the page cannot change one). Try again for a take-off: while the stage is Prep,
                                                Live or Off market; for a loud move: only while that same move is offered right now.
   The reason is the desktop app's own words (helper/asana-write.js, STAGE_SAY). Two kinds the page reads for itself:
   exactly "the reason could not be saved. Try again" (Asana was never called) is shown as "The reason could not be saved, so Asana was not told.
   Try again."; and after a reason ending "Check Asana" (nobody knows what was written), or a failure with no reason at all,
   "Nothing changed." is left off. Three more it reads for itself, as whole sentences: a deal move whose stage has changed ("It has
   already been moved in Asana. Nothing changed."), a bring-back whose task has left the Graveyard ("It is not in Asana's Graveyard
   any more. Nothing changed. Check where it is in Asana.") and a move that may have landed ("Asana did not answer, so the move may or
   may not have happened. Check Asana before trying again."). A row whose value is not a known move draws nothing.
   While a line is waiting the page reads that one row again every few seconds (for 10 minutes at most) and reloads
   once the listing's stage has changed.

   The quiet line (for the people who may see the control, when no control is drawn and no line sits under the name: the switch is not on+back
   or is stale, the task is complete, or a bring-back is not offered): a listing that is off the market
   says "To bring it back, move it in Asana." and then, only when one may come, what In Prep to List brings; one in Accepted offer or In contract says
   "If the deal falls through, move it back to Active in Asana." "move it in
   Asana" / "move it back to Active in Asana" is a link to the task when the listing holds an https://app.asana.com/
   permalink, plain words otherwise. No button.
   ============================================================ */
(function (global) {
  'use strict';
  var JP = global.GVC_JP = global.GVC_JP || {};
  var FRESH_MS = 15 * 60 * 1000;      // the switch row must be this fresh (ask_stage's own rule)
  var WAIT_MS = 10 * 60 * 1000;       // a waiting or working row older than this is never written (the desktop app fails it)
  var DAY_MS = 24 * 60 * 60 * 1000;   // a failed row older than this is history: no line, and ask_stage's retry door is shut
  var PHONE = '(max-width:640px)';    // the sheet from the bottom; wider, the popover under the trigger

  /* each move: its row in the list, the confirm sentence and its Yes, and what the waiting line says was done */
  var WORDS = {
    'go-active': { label: 'It\'s on the market', small: 'It goes to Active.', says: function (n) { return n + ' is on the market. It goes to Active.'; }, day: 'The day it was listed', yes: 'Yes, it\'s on the market', did: 'moved it to Active' },
    'offer-in':  { label: 'We accepted an offer', small: 'It goes to Accepted offer.', says: function (n) { return 'We accepted an offer on ' + n + '. It goes to Accepted offer.'; }, day: 'The day it was accepted', yes: 'Yes, we accepted an offer', did: 'said an offer was accepted',
      rental: { label: 'Application accepted', small: 'It goes to Application accepted.', says: function (n) { return 'An application was accepted for ' + n + '.'; }, day: 'The day it was accepted', yes: 'Yes, it was accepted', did: 'said an application was accepted' } },
    'signed':    { label: 'The contract is signed', small: 'It goes to In contract.', says: function (n) { return 'The contract on ' + n + ' is signed. It goes to In contract.'; }, day: 'The day it was signed', yes: 'Yes, it\'s signed', did: 'said the contract is signed',
      rental: { label: 'The lease is signed', small: 'It goes to Lease signed.', says: function (n) { return 'The lease on ' + n + ' is signed.'; }, day: 'The day it was signed', yes: 'Yes, it\'s signed', did: 'said the lease is signed' } },
    'closed-done': { label: 'It closed, all done', small: 'It goes to Complete in Asana.', says: function (n) { return n + ' closed, and nothing is left to do. It goes to Complete in Asana.'; }, day: 'The day it closed', yes: 'Yes, it closed', did: 'said it closed',
      rental: { label: 'It\'s rented, all done', small: 'It goes to Complete in Asana.', says: function (n) { return n + ' is rented, and nothing is left to do. It goes to Complete in Asana.'; }, day: 'The day it was rented', yes: 'Yes, it\'s rented', did: 'said it\'s rented' } },
    'closed-open': { label: 'It closed, not all done', small: 'We\'re still waiting on commission or a review. It goes to Post-Closing in Asana.', says: function (n) { return n + ' closed, and we\'re still waiting on commission or a review. It goes to Post-Closing in Asana.'; }, day: 'The day it closed', yes: 'Yes, it closed', did: 'said it closed',
      rental: { label: 'It\'s rented, not all done', small: 'We\'re still waiting on commission or a review. It goes to Post-Closing in Asana.', says: function (n) { return n + ' is rented, and we\'re still waiting on commission or a review. It goes to Post-Closing in Asana.'; }, day: 'The day it was rented', yes: 'Yes, it\'s rented', did: 'said it\'s rented' } },
    'finished':  { label: 'Everything is done', trigger: 'Is everything done?', says: function (n) { return 'Everything is done for ' + n + '. It goes to Complete in Asana.'; }, yes: 'Yes, everything is done', did: 'said everything is done' },
    'lost':      { label: 'We lost it',             small: 'It\'s no longer ours.', says: function (n) { return 'We lost ' + n + '.'; },             yes: 'Yes, we lost it',             did: 'marked it lost' },
    'withdrawn': { label: 'The seller withdrew it', small: 'They don\'t want it listed, and there\'s no plan to relist it.', says: function (n) { return 'The seller withdrew ' + n + '.'; }, yes: 'Yes, the seller withdrew it', did: 'marked it withdrawn',
      rental: { label: 'The landlord withdrew it', small: 'They don\'t want it listed, and there\'s no plan to relist it.', says: function (n) { return 'The landlord withdrew ' + n + '.'; }, yes: 'Yes, the landlord withdrew it', did: 'marked it withdrawn' } },
    'paused':    { label: 'Off the market for now', small: 'It should come back later. We aren\'t preparing it yet.', says: function (n) { return n + ' is off the market for now.'; }, yes: 'Yes, off the market for now', did: 'took it off the market for now',
      // an In Prep listing was never on the market: the words only, the move and what is saved are the same
      prep: { label: 'On hold for now', small: 'It should come back later. We aren\'t preparing it yet.', says: function (n) { return n + ' is on hold for now.'; }, yes: 'Yes, on hold for now', did: 'put it on hold for now' } },
    /* R11b: an Active listing taken off to be relisted. What Asana does is sayOf's own branch */
    'to-prep':   { label: 'We\'re getting it ready to relist', small: 'Work on the new listing is starting now.', says: function (n) { return n + ' goes back to In Prep to List.'; }, yes: 'Yes, back to In Prep', did: 'sent it back to In Prep to relist' },
    /* the loud moves (R3c, D165): none takes WILL. `rental` gives the word
       for a rental (the sheet shows an Accepted offer as "Application accepted"); `trigger` is the header link's words. What Asana then does
       follows the sentence (after(), below). */
    'back-active': { label: 'Back to Active', says: function (n) { return n + ' goes back to Active.'; }, yes: 'Yes, bring it back', did: 'brought it back to Active', trigger: 'Bring it back' },
    'back-prep':   { label: 'Back to In Prep to List', says: function (n) { return n + ' goes back to In Prep to List.'; }, yes: 'Yes, bring it back', did: 'brought it back to In Prep to List', trigger: 'Bring it back' },
    'won':        { label: 'We won it', says: function (n) { return 'We won ' + n + '. It goes to In Prep to List.'; }, yes: 'Yes, we won it', did: 'said we won it', trigger: 'How did the pitch go?' },
    'pitch-lost': { label: 'We didn\'t get it', says: function (n) { return 'We didn\'t get ' + n + '. It is archived here.'; }, yes: 'Yes, we didn\'t get it', did: 'said we didn\'t get it', trigger: 'How did the pitch go?' },
    'pitch-mistake': { label: 'It was added by mistake', says: function (n) { return n + ' was added by mistake. It is archived here and nothing is deleted. In a few minutes the same home can be added again.'; }, yes: 'Yes, it was a mistake', did: 'said it was added by mistake', trigger: 'How did the pitch go?' },
    'pitch-back': { label: 'Bring the pitch back', says: function (n) { return n + ' is a pitch again. Its task goes back to Leads in Asana, and Asana may add teammates to it and email them.'; }, yes: 'Yes, bring it back', did: 'brought the pitch back', trigger: 'Bring the pitch back' },
    /* a new house (0079): out of TJ New Dev once it is ready, and back there when that was too soon */
    'ready-to-list':  { label: 'It\'s ready to list', small: 'It goes to In Prep to List.', says: function (n) { return n + ' is ready to list. Its task in Asana goes from TJ New Dev to In Prep to List.'; }, yes: 'Yes, it\'s ready', did: 'said it\'s ready to list', trigger: 'Is it ready to list?' },
    'still-building': { label: 'It\'s still being built', small: 'It goes back to TJ New Dev.', says: function (n) { return n + ' is still being built. Its task goes back to TJ New Dev in Asana. We don\'t know yet whether Asana emails anyone or changes its checklist when that happens.'; }, yes: 'Yes, put it back', did: 'put it back with the houses being built' },
    'deal-fell-through': { label: 'The deal fell through', small: 'It goes back to Active.', trigger: 'Did the deal fall through?', yes: 'Yes, the deal fell through', did: 'marked the deal as fallen through',
      says: function (n) { return 'The deal on ' + n + ' fell through. It goes back to Active.'; },
      rental: { label: 'Application fell through', small: 'It goes back to Active.', trigger: 'Did the application fall through?', yes: 'Yes, it fell through', did: 'marked the application as fallen through',
        says: function (n) { return 'The application on ' + n + ' fell through. It goes back to Active.'; } } }
  };
  var CLOSES = ['closed-done', 'closed-open', 'finished'], OVER = ' It can\'t be undone from here, only in Asana.';   // a deal that is over has no move back (stage-moves.js)
  var TWO_SETS = ' It still has open steps from the old checklist, so there will be two checklists. Nothing here removes the old one.';
  var WILL = ' The workspace moves the task in Asana.', QUIET = ' Nobody is emailed.';
  var NOTE = 'Elliman\'s site is not changed by this.';
  /* R11b: when the Exclusive Date is blank in the workspace's copy; and the line that names the next step when the Folder card will offer it */
  function blankSays(n, form) {   // form: the button opens Change the dates, so its boxes' names (asana-fix.js); else the names Asana shows
    return 'Before ' + n + ' can go back to In Prep to List, fill in the day this exclusive started. ' + (form ? 'Exclusive starts' : 'Its Exclusive Date in Asana') + ' is blank, so Asana would add a new checklist. If a new exclusive has been signed, change ' +
      (form ? 'Exclusive ends' : 'Exclusive Expires') + ' too.';
  }
  var FRESH_NEXT = 'If it will have new pieces, use Start a fresh folder on its Folder card once it is back in In Prep.';
  /* the stored reasons the page reads for itself (helper/asana-write.js STAGE_SAY; scripts/test-asana-write.js holds both ends to them) */
  var KEEP = 'the reason could not be saved. Try again';
  var MOVED = 'it has already been moved in Asana';             // a deal move whose stage has changed (STAGE_SAY.moved)
  var NOTGRAVE = 'it is not in Asana\'s Graveyard any more';     // a bring-back whose task has left the Graveyard (STAGE_SAY.notGrave)
  var MAYBE = 'Asana did not answer. Check Asana';              // a move that may have landed (STAGE_SAY.awayMaybe)
  var ONLYDATE = 'the date was saved, but the listing was not moved';   // a forward move's date landed and its move did not (STAGE_SAY.dateOnly)
  var DATEMAYBE = 'the date was saved, then Asana did not answer. Check Asana';   // the same, and its move may have landed (STAGE_SAY.dateAway)
  var DATELOST = 'Asana did not answer when the date was sent. Check Asana';   // the date may have landed, and the move was never sent (STAGE_SAY.dateMaybe)
  var NEWER = 'Asana has a different date for this now';                 // (STAGE_SAY.dateNewer; the row's `seen` says which)
  var BOTH = 'It\'s for sale and for rent. If this is the rental, ';   // then the link: Asana keeps one task for both, as a sale
  var UNSURE = / Check Asana$/;
  /* ask_stage's refusals, in plain words */
  var SAID = {
    'switched off': 'This can\'t be changed from here right now. Change it in Asana, or reload the page and try again in a few minutes.',
    'busy': 'Asana is being updated for this listing right now. Try again in a few minutes.',
    'too many': 'That is ten changes in an hour. Try again later, or change it in Asana.',
    'not from this stage': 'This listing has moved on since the page loaded. Reload the page.',
    'not this listing': 'This listing cannot be changed here. Change it in Asana.',
    'bad move': 'This listing cannot be changed here. Change it in Asana.',
    'marked duplicate': 'This listing\'s Asana task is marked as a duplicate, so its stage can\'t be changed from here. Tell Matt.',
    'changed': 'Asana has changed since this page loaded. Reload the page and look again.',
    'bad date': 'Pick a day that has already happened.',
    'no field': 'Asana has no place for that date on this listing. Change it in Asana.',
    'still being built': 'This house is still being built. Reload the page, and say it\'s ready to list first.',
    'there already': 'This home is already a pitch or a listing again. Reload the page.',
    'on the pipeline': 'This listing is on the new development pipeline too. Move it in Asana.'
  };
  var JUST_DONE = 'This listing was just moved. Check Asana, and try again in ten minutes if it still looks wrong.';   // ask_stage's busy for a loud move the page did not know about
  var TRY_STAGES = ['Prep', 'Live', 'Off market'];   // the stages Try again is drawn for after a failed take-off (ask_stage's retry door)
  var CHEVRON = '<svg class="sa-chev" width="14" height="14" viewBox="0 0 12 12" aria-hidden="true" focusable="false"><path d="m 2.5 4.5 l 3.5 3.5 l 3.5 -3.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  var st = fresh(null);
  function fresh(row) { return { row: row, at: 0, sw: null, prep: null, released: null, write: null, read: false, open: false, asking: null, off: false, day: null, dayMsg: '', dayYear: 0, forward: null, msg: '', busy: false, timer: null, since: 0, grew: null }; }

  function SM() { return global.GVC_STAGE_MOVES; }
  function call(path, init) { return global.GVC_PROPS.call(path, init); }
  function now() { return Date.now(); }
  function age(iso) { var t = Date.parse(iso); return isNaN(t) ? Infinity : now() - t; }
  function $(id) { return document.getElementById(id); }

  function MK() { return global.GVC_MARKETS; }
  /* the listing this control is for at all (before the switch and the person are asked) */
  function fits(ctx) { return ours(ctx) && hasTask(ctx.row); }
  function ours(ctx) { var r = ctx.row; return !!(SM() && r && ctx.kind === 'listing' && SM().switchKind(r.market) && (houseCard(ctx) || houseBox(ctx)) && r.side !== 'buy'); }
  function hasTask(r) { return !!r.asana_gid && !(r.asana && r.asana.gone) && !marked(r); }
  /* its task is marked [Duplicate] in Asana, as last read (0094 and the desktop app refuse the same) */
  function marked(r) { var a = r.asana; return !!(a && r.asana_gid && (!a.gid || String(a.gid) === String(r.asana_gid)) && (a.goneWhy === 'duplicate' || /\[\s*duplicate\s*\]/i.test(String(a.name || '')))); }
  /* a development's one house: its row may leave the development unsaid */
  function built(ctx) { return !!SM() && SM().beingBuilt(ctx.dev && !ctx.row.dev_project_id ? Object.assign({}, ctx.row, { dev_project_id: ctx.dev.id }) : ctx.row); }
  /* does this listing's page have the Stages and dates card: always, but on the page of a development that is one house only where its market has one
     (GVC_MARKETS.oneHouseStages) and once the house is no longer being built */
  function houseCard(ctx) { return !ctx.dev || (!!MK() && MK().oneHouseStages(ctx.row.market) && !built(ctx)); }
  /* the page of a development that is one house, still being built: no such card, but a box of its own where its one move can be asked for */
  function houseBox(ctx) { return !!SM() && !!ctx.dev && !houseCard(ctx) && houseMoveOf(ctx) === 'ready-to-list' && hasTask(ctx.row) && may(ctx); }
  /* a new house's own move from where its task is now, or null (stage-moves.js) */
  function houseMoveOf(ctx) { return SM() && SM().houseMove ? SM().houseMove(ctx.row, !!ctx.dev) : null; }
  function isHouse(move) { return !!(SM() && SM().of(move) && SM().of(move).group === 'house'); }
  /* on the new development pipeline too, and not released: never moved from here */
  function held(ctx, any) { return (SM().onPipeline(ctx.row) && !(st.released && st.released.ok === true && st.released.detail === 'on' && fine(st.released, any))); }
  function may(ctx) {
    var see = ctx.see, r = ctx.row;
    if (!see || !see.can('markStage')) return false;
    return !see.markets || see.markets.indexOf(r.market) !== -1;   // an ops manager: their own markets only (the database says the same)
  }
  /* a move's words, with the rental ones for a rental listing */
  function wordOf(move, ctx) { var w = own(WORDS, move) ? WORDS[move] : null; var r = ctx && ctx.row; return !w || !r ? w : w.prep && r.stage === 'Prep' ? w.prep : w.rental && (r.kind === 'rental' || saleRent(r) === 'For Rent') ? w.rental : w; }
  function saleRent(r) { return String(((r.asana && r.asana.fields) || {})['Sale/Rent'] || '').trim(); }
  function own(o, k) { return typeof k === 'string' && Object.prototype.hasOwnProperty.call(o, k); }
  function loud(move) { return !!(SM() && SM().of(move) && SM().of(move).loud); }
  function isForward(move) { return !!(SM() && SM().of(move) && SM().of(move).group === 'forward'); }
  function section(ctx) { return String((ctx.row.asana && ctx.row.asana.section) || ''); }
  /* the moves this listing's stage has at all; "everything is done" only while it is in Post-Closing */
  function moves(ctx) { return SM().movesFrom(ctx.row.stage, section(ctx)); }
  function ofPitch(move) { return !!(SM() && SM().of(move) && SM().of(move).group === 'pitch'); }
  /* made one at a time, and not again for ten minutes: a loud move, or one back to In Prep to relist (ask_stage says the same) */
  function single(move) { return move === 'to-prep' || loud(move); }
  /* the workspace's copy of the Asana task is complete: nothing can be done from here (the writer refuses a completed task as well) */
  function completed(ctx) { return !!(ctx.row && ctx.row.asana && ctx.row.asana.completed === true); }
  /* the newest row the page has stops a loud move being offered again: it is waiting or working under 10 minutes, or done for the same move
     under 10 minutes ago (the row's done_at, else asked_at: ask_stage's own clock). A failed row never does. */
  function inFlight(ctx, move) {
    var w = st.write;
    if (!w || !ctx.row || w.property_id !== ctx.row.id) return false;
    if (w.status === 'waiting' || w.status === 'working') return age(w.asked_at) < WAIT_MS;
    return w.status === 'done' && w.value === move && age(w.done_at || w.asked_at) < WAIT_MS;
  }
  /* "How did the pitch go?" has been answered and Asana or this page is still catching up: neither answer is offered, nor the link to Asana */
  function answered(ctx) { return ctx.row.stage === 'Pitch' && !!st.write && ofPitch(st.write.value) && inFlight(ctx, st.write.value); }
  /* a forward move, or a new house's own, is on its way, or has just landed and this page is still catching up */
  function goingOn(ctx) { var w = st.write; return !!w && (isHouse(w.value) ? houseMoveOf(ctx) === w.value : isForward(w.value) && moves(ctx).indexOf(w.value) !== -1) && inFlight(ctx, w.value); }
  /* the switch is fresh and says a word this move may use: a loud move needs on+back, a reason either word, no move the quiet family;
     back to In Prep to relist needs the market's word (either one) and its own row naming the market */
  /* a switch row is judged at the moment the page read it: a page left open keeps its choices, and the database refuses an ask once the switch is
     off. `any`: however old the row is, to tell a desktop app that has gone quiet from a move that is not offered at all */
  function fine(row, any) { return !!any || st.at - Date.parse(row.checked_at) < FRESH_MS; }
  function asOf(row, any) { return any && row ? row.checked_at : st.at; }
  function switchOn(ctx, move, any) {
    var sw = st.sw, prep = move === 'to-prep';
    return !!(sw && sw.ok === true && SM().isOn(sw.detail, prep ? undefined : move) && fine(sw, any)) && (!prep || SM().prepOn(st.prep, ctx.row.market, asOf(st.prep, any))) && (!isForward(move) || SM().forwardOn(st.forward, ctx.row.market, asOf(st.forward, any)));
  }
  /* the moves offered now, in menu order. `preview` (the owner's View as) runs the same rules and ignores only the in-flight rule: nothing can
     be asked from there, so a waiting row does not hide the control. */
  function movesOf(ctx, preview, any) {
    if (!fits(ctx) || !may(ctx) || completed(ctx) || held(ctx, any)) return [];
    var sec = section(ctx).toLowerCase();
    if (!preview && goingOn(ctx)) return [];   // one is on its way: nothing else until it lands
    var mine = houseMoveOf(ctx);   // a house being built has this one alone
    return (built(ctx) ? [] : moves(ctx)).concat(mine || []).filter(function (k) {
      if (!switchOn(ctx, k, any) || SM().dateOf(k, ctx.row) === false) return false;
      var m = SM().of(k);
      if (m.group === 'back' && sec.indexOf('graveyard') === -1) return false;   // a bring-back needs the stored section to be the Graveyard
      if (k === 'pitch-back' && !backPitch(ctx)) return false;
      if (m.group === 'pitch' && !preview && answered(ctx)) return false;   // one answer to the question, whichever it was
      return !(single(k) && !preview && inFlight(ctx, k));
    });
  }

  /* what would be offered if the desktop app had not gone quiet; [] while it is there */
  function awayMoves(ctx) { return st.sw && st.at - Date.parse(st.sw.checked_at) >= FRESH_MS ? movesOf(ctx, !!(ctx.me && ctx.me.preview), true) : []; }

  /* an archived pitch that may come back: Asana archived it (never one Matt did by hand), it was never listed, and its home isn't live again */
  function backPitch(ctx) {
    var r = ctx.row, GP = global.GVC_PLACES;
    return !!GP && r.stage_source === 'Asana' && GP.lostPitch(r) && !(ctx.deals || []).some(function (d) {
      return d.id !== r.id && d.side !== 'buy' && (d.kind || 'sale') === (r.kind || 'sale') && GP.LIVE.indexOf(d.stage) !== -1; });
  }

  function firstName(n) { return String(n || '').trim().split(/\s+/)[0] || 'Someone'; }
  function clock(iso) {
    var d = new Date(iso), h = d.getHours(), m = d.getMinutes();
    return isNaN(d) ? '' : (h % 12 || 12) + ':' + (m < 10 ? '0' : '') + m + (h < 12 ? ' am' : ' pm');
  }
  function newer(w) { return !!w && w.status === 'failed' && String(w.error || '').indexOf(NEWER) === 0; }
  function dayOf(iso) { return global.GVC_ASANA_FIX.words(iso); }
  function moveOf(w) { var v = w && w.value; return own(WORDS, v) ? v : null; }
  /* what a failed row says: a whole sentence for the three reasons the page reads for itself, else the reason and whether nothing was written */
  function failed(w) {
    var raw = String((w && w.error) || '').trim().replace(/[.\s]+$/, '');
    if (raw === KEEP) return 'The reason could not be saved, so Asana was not told. Try again.';
    if (raw === MOVED) return 'It has already been moved in Asana. Nothing changed.';
    if (raw === NOTGRAVE) return 'It is not in Asana\'s Graveyard any more. Nothing changed. Check where it is in Asana.';
    if (raw === ONLYDATE) return 'The date was saved in Asana, but the listing was not moved.';
    if (raw === DATEMAYBE) return 'The date was saved in Asana, but the move may or may not have happened. Check Asana before trying again.';
    if (raw === DATELOST) return 'Asana did not answer, so it may or may not have the date. The listing was not moved from here. Check Asana before trying again.';
    if (newer(w)) { var s = w.seen || {}, k = Object.keys(s)[0], d = k && global.GVC_ASANA_FIX.label(k, st.row && st.row.kind); return 'Asana\'s ' + (d ? d.toLowerCase() + ' date' : 'date') + (k && s[k] ? ' is ' + dayOf(s[k]) : ' is blank') + ', not what the page showed. Nothing changed.'; }
    if (raw === MAYBE) return 'Asana did not answer, so the move may or may not have happened. Check Asana before trying again.';
    var t = global.GVC_WORDS ? global.GVC_WORDS.plain(raw) : raw;
    if (!t) return 'Asana could not be updated: no reason was given.';
    return 'Asana could not be updated: ' + t + '.' + (UNSURE.test(raw) ? '' : ' Nothing changed.');
  }

  /* the line under the name: { kind: 'waiting' | 'failed' | 'done', text, move } or null */
  function lineOf(ctx) {
    var w = st.write, move = moveOf(w);
    if (!w || !move || !ctx.row || w.property_id !== ctx.row.id) return null;
    if (w.status === 'waiting' || w.status === 'working') {
      // over 10 minutes: the desktop app will not send it any more (it fails it when it is back), so the page says it did not go, for a day
      if (age(w.asked_at) >= WAIT_MS) return age(w.asked_at) >= DAY_MS ? null : { kind: 'late', move: move, text: firstName(w.asked_by) + ' ' + wordOf(move, ctx).did + (clock(w.asked_at) ? ' at ' + clock(w.asked_at) : '') +
        (w.status === 'working' ? ', but Asana has not answered. Check it in Asana before asking again.' : ', but Matt\'s computer has not sent it to Asana. Nothing has changed. Ask again later, or change it in Asana.') };
      return { kind: 'waiting', move: move, text: firstName(w.asked_by) + ' ' + wordOf(move, ctx).did + (clock(w.asked_at) ? ' at ' + clock(w.asked_at) : '') + '. Asana is updating.' };
    }
    if (w.status === 'failed') return age(w.asked_at) < DAY_MS ? { kind: 'failed', move: move, text: failed(w) } : null;
    if (w.status === 'done') {
      if ((isHouse(move) ? houseMoveOf(ctx) !== move : move === 'finished' ? !SM().of(move).needs.test(section(ctx)) : SM() && SM().endsIn(move).indexOf(ctx.row.stage) !== -1) || (ofPitch(move) && ctx.row.stage !== 'Pitch') || age(w.done_at || w.asked_at) >= WAIT_MS) return null;   // the stage has changed (or this is old news): nothing to say
      // a loud move says only what was done and when, with no claim about the present
      if (loud(move)) { var when = clock(w.done_at || w.asked_at); return { kind: 'done', move: move, text: 'Moved in Asana' + (when ? ' at ' + when : '') + '. This page catches up in a few minutes.' }; }
      return { kind: 'done', move: move, text: 'Asana has been updated. The stage here follows shortly.' };
    }
    return null;
  }

  /* the trigger's words follow the moves offered: a take-off, a bring-back, or the deal that fell through (the first move's own) */
  function triggerWord(ctx, list) { var w = wordOf(list[0], ctx); return (w && w.trigger) || (isForward(list[0]) || list.some(isHouse) ? 'Change the stage' : '') || (ctx.row.stage === 'Prep' ? 'Stop this listing' : 'Take it off the market'); }
  /* the moves in the order the sheet lists them: a bring-back's remembered target first (and marked), else Active then In Prep to List */
  function sheetOrder(ctx, list) {
    var back = list.filter(function (k) { return SM().of(k).group === 'back'; });
    if (back.length < 2) return list;
    var from = global.GVC_WS && global.GVC_WS.offFrom ? global.GVC_WS.offFrom(ctx.row.asana) : null;
    var first = from === 'Prep' ? 'back-prep' : from === 'Live' ? 'back-active' : null;
    return first ? [first].concat(back.filter(function (k) { return k !== first; })) : back;
  }
  function rowLabel(ctx, k) {
    var from = global.GVC_WS && global.GVC_WS.offFrom ? global.GVC_WS.offFrom(ctx.row.asana) : null;
    var where = SM().of(k).group === 'back' && ((from === 'Prep' && k === 'back-prep') || (from === 'Live' && k === 'back-active'));
    return wordOf(k, ctx).label + (where ? ' (where it was)' : '');
  }
  /* an ask the quiet app never sent says so itself, so that line is the reason and no second one is drawn */
  function isLate(ctx) { return (lineOf(ctx) || {}).kind === 'late'; }
  /* the trigger and its (closed, empty) dialog; nothing at all when there is no move to offer */
  function controlHtml(ctx) {
    var list = movesOf(ctx, !!(ctx.me && ctx.me.preview));
    if (!list.length) {
      var gone = awayMoves(ctx);
      return gone.length ? '<button class="sa-trig" type="button" id="stageAskBtn" disabled aria-describedby="' + (isLate(ctx) ? 'stageLine' : 'stageAway') + '">' + ctx.esc(triggerWord(ctx, gone)) + '</button>' : '';
    }
    var word = ctx.esc(triggerWord(ctx, list));
    if (ctx.me && ctx.me.preview) {
      return '<button class="sa-trig" type="button" id="stageAskBtn" disabled>' + word + '</button><span class="sa-pre" id="stageAskPreview">Preview only</span>';
    }
    return '<button class="sa-trig" type="button" id="stageAskBtn" aria-haspopup="dialog" aria-expanded="false">' + word + CHEVRON + '</button>' +
      '<dialog class="sa-sheet" id="stageSheet"></dialog>';
  }
  /* what Asana does by its own rules once a loud move lands, for this listing in this market; `quiet` words it for the quiet line */
  function after(ctx, stage, quiet) {
    var adds = MK().asanaAdds(ctx.row, stage), emails = MK().asanaRule(ctx.row.market, 'prepEmails') === true;
    if (adds === false) return quiet ? '' : ' Asana adds no new checklist.';
    if (quiet) return emails && adds === null ? ' Asana then rebuilds its checklist and tells the team.' :
      ' Moved to In Prep to List, it ' + (adds ? 'gets' : 'may get') + ' a new checklist and ' + (emails ? 'the team is emailed.' : 'people may be emailed.');
    if (emails) return ' Asana ' + (ctx.row.stage === 'Pitch' ? 'adds' : 'rebuilds') + ' its checklist and emails the team.';
    return ' Asana ' + (adds ? 'adds its checklist and may email ' + MK().prepWho(ctx.row.market) + '.' : 'may add its checklist and email people.');
  }
  /* the confirm step's sentence: the move's own, plus (for the three reasons) what the workspace does, or (for a loud move) what Asana does, with a
     warning when a checklist would come on top of one the listing holds (New York: only while that one has open steps) */
  function sayOf(ctx, move) {
    var w = wordOf(move, ctx), text = w.says(ctx.job.name);
    if (isForward(move)) {
      var add = MK().moveWords(ctx.row, move, dayChanges(ctx, move));
      return text + (add ? ' ' + add : '') + (CLOSES.indexOf(move) !== -1 ? OVER : '');
    }
    // back to In Prep to relist: never quietOff's words, which are about the Graveyard
    if (move === 'to-prep') return text + (MK().relistReady(ctx.row) !== 'ok' ? WILL + ' If its Exclusive Date is blank there, nothing is moved and this page says so.' :
      ' The workspace moves the task in Asana, and Asana adds no new checklist.' + (MK().asanaRule(ctx.row.market, 'quietPrep') === true ? QUIET : ''));
    if (move === 'pitch-back') return text;
    if (move === 'still-building') return text + (((ctx.row.asana && ctx.row.asana.checklist) || []).some(function (b) { return (b && b.steps || []).length; }) ? ' The workspace leaves the checklist as it is, and Asana may add a second one the next time it is ready to list.' : '');
    if (move === 'pitch-mistake' && ctx.row.drive_folder) text += ' Its folder and files stay where they are.';
    if (!loud(move)) return text + WILL + (MK().asanaRule(ctx.row.market, 'quietOff') === true ? QUIET : '');
    // a lead's own picture step (New Jersey adds one) is not a checklist
    var pic = function (x) { return move === 'won' && /^attach image/i.test(String((x && x.name) || '')); };
    var steps = ((ctx.row.asana && ctx.row.asana.checklist) || []).map(function (b) { return { steps: (b && b.steps || []).filter(function (x) { return !pic(x); }) }; }), stage = SM().of(move).to, adds = MK().asanaAdds(ctx.row, stage);
    text += after(ctx, stage);
    if (adds === false) return text;
    if (MK().asanaRule(ctx.row.market, 'openStepsOnly') !== true) return text + (steps.some(function (b) { return (b && b.steps || []).length; }) ? ' It already has a checklist, so there ' + (adds ? 'will' : 'may') + ' be two. Nothing here removes the old one.' : '');
    var open = steps.some(function (b) { return (b && b.steps || []).some(function (x) { return x && x.done === false; }); });
    return text + (open ? TWO_SETS : '');
  }
  /* ---------- the day a forward move happened ---------- */
  function today() { return global.GVC_ASANA_FIX.nyDay(now()); }
  /* Asana's day in that field, as the person sees it: our own save of it first, while the page's copy is older (ask_forward and the desktop app compare with this) */
  function heldDay(ctx, name) {
    var all = SM().MOVE_DATES, k = Object.keys(all).filter(function (x) { return all[x] === name; })[0], ours = k && JP.datesAsk ? JP.datesAsk.saved(ctx) : {};
    var v = k && own(ours, k) ? ours[k] : ((ctx.row.asana && ctx.row.asana.fields) || {})[name];
    return v ? String(v).slice(0, 10) : null;
  }
  /* what the box starts with: today. A closing starts with Asana's own date when that is past and not before the contract's: "Did it close?" may just
     have been answered. Any other date there may be an old deal's, so it is shown beside the box and never filled in */
  function firstDay(ctx, move) {
    var has = heldDay(ctx, SM().dateOf(move, ctx.row)), signed = heldDay(ctx, SM().MOVE_DATES.contractOn);
    return SM().of(move).date === 'closedOn' && has && signed && has >= signed && has <= today() ? has : today();
  }
  /* a deal on a home that is for sale and for rent at once (Asana says both, or Elliman has its rental open): which of the two is it */
  function bothHtml(ctx, move) {
    var says = saleRent(ctx.row), both = ctx.row.kind !== 'rental' && /sale/i.test(says) && /rent/i.test(says);
    return ['go-active', 'finished'].indexOf(move) !== -1 || says === 'For Rent' || !(both || (JP.alsoRent && JP.alsoRent.open(ctx))) ? '' :
      '<p class="sa-note" id="stageBoth">' + ctx.esc(BOTH) + asanaLink(ctx, 'set Sale/Rent to For Rent in Asana') + ' first.</p>';
  }
  function dayChanges(ctx, move) { var name = SM().dateOf(move, ctx.row); return !!name && st.day !== heldDay(ctx, name); }
  /* the small line under the day: what Asana has, when that is another day */
  function hintHtml(ctx, move) {
    var name = SM().dateOf(move, ctx.row), has = name && heldDay(ctx, name);
    if (!has || has === st.day) return '';
    return ctx.esc('Asana has ' + dayOf(has) + '.') + (has > today() ? ' It will be changed to the day you pick.' : ' <button class="linkb" type="button" id="stageDayUse"' + (st.busy ? ' disabled' : '') + '>Use it</button>');
  }
  function dayHtml(ctx, move) {
    var name = SM().dateOf(move, ctx.row), esc = ctx.esc, off = st.busy ? ' disabled' : '';
    if (!name) return '';
    return '<div class="da-f sa-day"><label for="stageDay">' + esc(wordOf(move, ctx).day) + '</label><input class="inp" type="date" id="stageDay" value="' + esc(st.day || '') + '" min="2010-01-01" max="' + today() + '" aria-describedby="stageDayHint stageDayMsg"' + off + '>' +
      '<small id="stageDayHint">' + hintHtml(ctx, move) + '</small><p class="fmsg" id="stageDayMsg" role="alert">' + esc(st.dayMsg) + '</p></div>';
  }
  /* why the day in the box can't be sent, or '' */
  function dayWrong(ctx, move) {
    if (!SM().dateOf(move, ctx.row)) return '';
    if (!global.GVC_ASANA_FIX.realDay(st.day) || st.day < '2010-01-01') return 'Pick the day it happened.';
    if (st.day > today()) return 'That day hasn\'t come yet. Change the stage once it has happened.';
    var signed = SM().of(move).date === 'closedOn' && heldDay(ctx, SM().MOVE_DATES.contractOn);
    return signed && st.day < signed ? 'Asana has the ' + (ctx.row.kind === 'rental' || saleRent(ctx.row) === 'For Rent' ? 'lease' : 'contract') + ' signed on ' + dayOf(signed) + ', after that day. Check both dates.' : '';
  }

  /* R11b, the Exclusive Date blank: what to do about it first, then the way on (the desktop app reads the task itself, so the date may just have been filled in) */
  function blankHtml(ctx) {
    var esc = ctx.esc, off = st.busy ? ' disabled' : '', link = String((ctx.row.asana && ctx.row.asana.permalink) || '');
    var form = !!(JP.datesAsk && JP.datesAsk.can(ctx));
    var fix = form ? '<button class="b primary" type="button" id="stageDates"' + off + '>Change the dates</button>'
      : /^https:\/\/app\.asana\.com\//.test(link) ? '<a class="b primary" id="stageAsana" href="' + esc(link) + '" target="_blank" rel="noopener">Open it in Asana</a>' : '';
    return '<div id="stageConfirm" data-step="blank"><p class="sa-say" id="stageConfirmText" tabindex="-1">' + esc(blankSays(ctx.job.name, form)) + '</p><p class="sa-note" id="stageConfirmNote">' + esc(NOTE) + '</p><div class="sa-yn sa-stack">' + fix +
      '<button class="b" type="button" id="stageYes"' + off + '>It\'s filled in, go ahead</button><button class="b ghost" type="button" id="stageNo"' + off + '>Cancel</button></div></div>';
  }
  /* what the open dialog holds: the rows, or (once a row is chosen) the one confirm step */
  function sheetHtml(ctx) {
    var esc = ctx.esc, name = ctx.job.name, off = st.busy ? ' disabled' : '';
    if (st.asking === 'to-prep' && MK().relistReady(ctx.row) === 'blank') return blankHtml(ctx);
    if (own(WORDS, st.asking)) {
      var next = st.asking === 'to-prep' && JP.folder && JP.folder.freshNext && JP.folder.freshNext(ctx);
      return '<div id="stageConfirm"><p class="sa-say" id="stageConfirmText" tabindex="-1">' + esc(sayOf(ctx, st.asking)) + '</p>' + (isForward(st.asking) ? bothHtml(ctx, st.asking) + dayHtml(ctx, st.asking) : '') +
        (ofPitch(st.asking) ? '' : '<p class="sa-note" id="stageConfirmNote">' + esc(NOTE) + '</p>') + (next ? '<p class="sa-note" id="stageConfirmNext">' + esc(FRESH_NEXT) + '</p>' : '') +
        '<div class="sa-yn"><button class="b primary" type="button" id="stageYes"' + off + '>' + esc(st.dayYear ? 'Yes, that\'s the day' : wordOf(st.asking, ctx).yes) + '</button>' +
        '<button class="b ghost" type="button" id="stageNo"' + off + '>Cancel</button></div></div>';
    }
    var list = listed(ctx), fwd = list.some(isForward), back = list.length && SM().of(list[0]).group === 'back';
    var four = fwd || list.indexOf('to-prep') !== -1 || list.some(isHouse);   // the small lines tell the four apart; without the fourth the three stand as they always did
    return '<h3 class="sa-h" id="stageSheetH">' + esc(fwd || list.some(isHouse) ? 'What happened with ' + name + '?' : list.length && ofPitch(list[0]) ? 'How did the pitch for ' + name + ' go?' : back ? 'Where does ' + name + ' go back to?' : ctx.row.stage === 'Prep' ? 'Why are we stopping ' + name + '?' : 'Why is ' + name + ' coming off the market?') + '</h3><div class="sa-rows" id="stageAskMenu">' +
      list.map(function (k) { return '<button class="sa-row" type="button" data-stage-move="' + esc(k) + '">' + (four ? '<span>' + esc(rowLabel(ctx, k)) + '<small>' + esc(wordOf(k, ctx).small) + '</small></span>' : esc(rowLabel(ctx, k))) + '</button>'; }).join('') +
      '<button class="sa-row sa-cancel" type="button" id="stageSheetCancel">Cancel</button></div>';
  }
  /* the rows of the sheet: every move offered, or (from "No, it ended") only the ways off the market */
  function listed(ctx) { return sheetOrder(ctx, movesOf(ctx).filter(function (k) { return !st.off || ['off', 'prep'].indexOf(SM().of(k).group) !== -1; })); }
  function asanaLink(ctx, t) {
    var esc = ctx.esc, link = String((ctx.row.asana && ctx.row.asana.permalink) || '');
    return /^https:\/\/app\.asana\.com\//.test(link) ? '<a href="' + esc(link) + '" target="_blank" rel="noopener">' + esc(t) + '</a>' : esc(t);
  }
  /* the quiet line: how a listing comes back, or a deal that falls through, is done in Asana. For the people who may see the control; no button.
     Drawn by lineHtml only when no control is drawn and no line sits under the name. */
  function bringBackHtml(ctx) {
    var r = ctx.row, stage = r && r.stage, esc = ctx.esc;
    if (!SM() || SM().ASANA_ONLY.indexOf(stage) === -1 || !fits(ctx) || !may(ctx)) return '';
    var a = function (t) { return asanaLink(ctx, t); };
    var html = stage === 'Off market'
      ? 'To bring it back, ' + a('move it in Asana') + '.' + esc(after(ctx, 'Prep', true))
      : 'If the deal falls through, ' + a('move it back to Active in Asana') + '.';
    return '<p class="sa-line sa-quiet" id="stageBringBack">' + html + '</p>';
  }
  /* a house still being built, for the people who would have the control: why there is none, and what to do when it is ready */
  function buildingHtml(ctx) {
    var s = ctx.row && ctx.row.stage;
    if (!SM() || !fits(ctx) || !may(ctx) || !built(ctx) || s === 'Archived' || !(moves(ctx).length || SM().ASANA_ONLY.indexOf(s) !== -1)) return '';
    return '<p class="sa-line sa-quiet" id="stageBuilding">This house is still being built. When it\'s ready to list, move it to In Prep to List in Asana.</p>';
  }
  /* a listing on the new development pipeline too, not released: why there is no control. Off the market and in a deal the quiet line above says how */
  function pipelineHtml(ctx) {
    var s = ctx.row && ctx.row.stage;
    if (!SM() || !fits(ctx) || !may(ctx) || completed(ctx) || built(ctx) || !held(ctx) || s === 'Archived' || !moves(ctx).length || SM().ASANA_ONLY.indexOf(s) !== -1) return '';
    return '<p class="sa-line sa-quiet" id="stagePipeline">This listing is on the new development pipeline too, so it can\'t be moved from here. ' + (s === 'Pitch' ? 'When it\'s won or lost, ' : s === 'Sold' || s === 'Rented' ? 'When everything is done, ' : 'To change its stage, ') + asanaLink(ctx, s === 'Sold' || s === 'Rented' ? 'move it to Complete in Asana' : 'move it in Asana') + '.</p>';
  }
  /* a listing whose stage could be changed here but for its Asana task: none linked, or the one it had is gone or marked as a duplicate. Why there is no control, and who puts it right */
  /* a building's unit never has one: its stage comes from Elliman at every sync (helper/dev-units.js), until a task or a person takes it over */
  function byElliman(r) { return !r.asana_gid && !!r.dev_project_id && !!r.de_listing_id && r.stage_source === 'DE'; }
  function noTaskHtml(ctx) {
    var s = ctx.row && ctx.row.stage;
    if (!ours(ctx) || hasTask(ctx.row) || !may(ctx) || built(ctx) || s === 'Archived' || !(moves(ctx).length || SM().ASANA_ONLY.indexOf(s) !== -1)) return '';
    if (byElliman(ctx.row)) return '<p class="sa-line sa-quiet" id="stageNoTask">This unit\'s stage follows Elliman. Change it there, and it shows here after the next Elliman sync.</p>';
    return '<p class="sa-line sa-quiet" id="stageNoTask">' + (ctx.row.asana_gid ? 'This ' + (s === 'Pitch' ? 'pitch' : 'listing') + '\'s Asana task is ' + (marked(ctx.row) ? 'marked as a duplicate' : 'gone') : 'This ' + (s === 'Pitch' ? 'pitch' : 'listing') + ' has no Asana task') + ', so its stage can\'t be changed from here. ' +
      (ctx.see.can('editJob') ? 'Press Link Asana at the top of the page. It may be under More.' : 'Ask Matt to link its task.') + '</p>';
  }
  /* Try again, one rule set (R3c): a failed take-off, while the stage is Prep, Live or Off market (ask_stage's retry door) and the switch allows it; a
     failed loud move, or one back to In Prep to relist, only while that same move is offered right now (movesOf: stage, Graveyard section, completed task, switch word, in-flight rule) */
  function retryOk(ctx, l, preview) {
    if (!fits(ctx) || !may(ctx) || completed(ctx) || held(ctx) || (built(ctx) && !isHouse(l.move))) return false;
    if (newer(st.write) || moreSince(ctx, l.move)) return false;   // what the person saw has changed: they look again and choose
    if (single(l.move) || ofPitch(l.move)) return movesOf(ctx, preview).indexOf(l.move) !== -1;
    return switchOn(ctx, l.move) && TRY_STAGES.indexOf(ctx.row.stage) !== -1;
  }
  /* a forward move's date in Asana is neither the day it sent nor the one it was sent over: Try again would be refused each time */
  function moreSince(ctx, move) {
    var name = isForward(move) && SM().dateOf(move, ctx.row), w = st.write || {}, has = name ? heldDay(ctx, name) : null;
    return !!name && has !== (w.stage_on || null) && has !== (w.stage_from || null);
  }
  function lineHtml(ctx) {
    var esc = ctx.esc, out = '', l = lineOf(ctx), preview = !!(ctx.me && ctx.me.preview);
    if (l) {
      var retry = '';
      if (l.kind === 'failed' && retryOk(ctx, l, preview)) {
        retry = preview ? ' <button class="linkb" type="button" id="stageRetry" disabled>Try again</button> <span class="sa-pre">Preview only</span>'
          : ' <button class="linkb" type="button" id="stageRetry" data-stage-move="' + esc(l.move) + '"' + (st.busy ? ' disabled' : '') + '>Try again</button>';
      }
      out += '<p class="sa-line' + (l.kind === 'failed' || l.kind === 'late' ? ' bad' : '') + '" id="stageLine" tabindex="-1" data-state="' + l.kind + '">' + esc(l.text) + retry + '</p>';
    }
    // the app gone quiet: the shut control's reason, with the way to Asana where the card has no link of its own. It takes the quiet lines' place: one reason, never two
    var gone = awayMoves(ctx).length > 0;
    if (gone && !isLate(ctx)) out += '<p class="sa-line sa-quiet" id="stageAway">' + (SM().ASANA_ONLY.indexOf(ctx.row.stage) !== -1 ? esc(global.GVC_ASANA_FIX.awaySays('the stage')).replace('change it in Asana', asanaLink(ctx, 'change it in Asana')) : esc(global.GVC_ASANA_FIX.awaySays('the stage'))) + '</p>';
    // the quiet line only when no control is drawn and no line is drawn under the name
    return l || gone || movesOf(ctx, preview).length ? out : out + (buildingHtml(ctx) || pipelineHtml(ctx) || bringBackHtml(ctx) || noTaskHtml(ctx));
  }

  /* ---------- the sheet (a phone) or the popover (wider): one <dialog> ---------- */
  function sheet() { return $('stageSheet'); }
  function rows() { var d = sheet(); return d ? [].slice.call(d.querySelectorAll('button:not([disabled]), a[href], input:not([disabled])')) : []; }
  /* fill the open dialog for the step it is on, and put the focus where that step wants it */
  function fill(ctx, focus) {
    var d = sheet();
    if (!d) return;
    d.innerHTML = sheetHtml(ctx);
    if (st.asking) { d.setAttribute('role', 'alertdialog'); d.setAttribute('aria-labelledby', 'stageConfirmText'); 
      var by = ['stageBoth', 'stageConfirmNote', 'stageConfirmNext'].filter($).join(' ');
      if (by) d.setAttribute('aria-describedby', by); else d.removeAttribute('aria-describedby'); }
    else { d.removeAttribute('role'); d.removeAttribute('aria-describedby'); d.setAttribute('aria-labelledby', 'stageSheetH'); }
    if (focus) { var to = st.asking ? $('stageConfirmText') : rows()[0]; if (to) to.focus(); }
    grow();
  }
  /* wider screens: the card grows while the popover is open, so the popover lies inside the card and covers no other control */
  function grow() {
    var d = sheet(), card = d && d.closest('.card');
    if (!card) return;
    if (st.grew !== null) { card.style.minHeight = st.grew; st.grew = null; }
    if (!d.open || global.matchMedia(PHONE).matches) return;
    var over = d.getBoundingClientRect().bottom + 12 - card.getBoundingClientRect().bottom;
    if (over > 0) { st.grew = card.style.minHeight || ''; card.style.minHeight = Math.ceil(card.getBoundingClientRect().height + over) + 'px'; }
  }
  function choose(ctx, move) { st.asking = move; st.dayMsg = ''; st.dayYear = 0; st.day = move && isForward(move) && SM().dateOf(move, ctx.row) ? firstDay(ctx, move) : null; }
  function openSheet(ctx, off) {
    var d = sheet(), btn = $('stageAskBtn');
    if (!d || d.open || st.busy) return;
    // one move offered (the deal that fell through, or a bring-back with one target): no list to pick from, straight to the confirm step
    st.off = !!off;
    var one = listed(ctx);
    st.open = true; choose(ctx, one.length === 1 && !ofPitch(one[0]) ? one[0] : null); st.msg = '';
    var m = $('stageMsg'); if (m) m.textContent = '';
    if (global.matchMedia(PHONE).matches && d.showModal) d.showModal(); else d.show();
    if (btn) btn.setAttribute('aria-expanded', 'true');
    fill(ctx, true);
  }
  /* however it closes: shut, emptied, the card its own height again, and the focus back on the trigger */
  function closeSheet(focus) {
    var d = sheet(), btn = $('stageAskBtn');
    st.open = false; st.asking = null; st.off = false;
    if (d) { if (d.open) d.close(); grow(); d.innerHTML = ''; }
    if (btn) { btn.setAttribute('aria-expanded', 'false'); if (focus !== false) btn.focus(); }
  }

  /* the card's own link to Asana goes while this page can move the listing on itself, or is doing it */
  function moveLink(ctx) { var m = $('moveOn'); if (m) m.hidden = answered(ctx) || (fits(ctx) && goingOn(ctx)) || movesOf(ctx, !!(ctx.me && ctx.me.preview)).some(function (k) { return k === 'won' || k === 'ready-to-list' || isForward(k); }); }
  function paint(ctx) {
    var a = $('stageAskHost'), b = $('stageLineHost');
    if (!a || !b) return;
    // an open sheet is never drawn over (a read landing behind it would close it under the person's finger)
    if (st.open && sheet() && sheet().open) fill(ctx, false);
    else {
      st.open = false; st.asking = null;
      // drawn again only when it would differ, so a read landing in the background never takes the focus off the trigger
      var h = controlHtml(ctx), was = $('stageAskBtn'), dis = !!(ctx.me && ctx.me.preview) || awayMoves(ctx).length > 0;
      if (!h || !was || was.disabled !== dis || !!sheet() === dis) { st.grew = null; a.innerHTML = h; }
    }
    b.innerHTML = lineHtml(ctx);
    moveLink(ctx);
    var mm = $('stageMsg'); if (mm) mm.textContent = st.msg;   // the one alert node is never recreated: only its text changes
    bind(ctx);
    follow(ctx);
  }

  /* ask_stage's refusal in plain words. A busy for a loud move (or one back to In Prep to relist) says "That was just done" unless the newest row the page has is still waiting or working. */
  function said(e, move, ctx) { var t = saidOf(e, move); return ctx.row.stage === 'Pitch' || move === 'pitch-back' ? t.replace(/([Tt])his listing/g, '$1his pitch') : t; }
  function saidOf(e, move) {
    var m = String((e && e.message) || '');
    var other = global.GVC_ASANA_FIX.onItsWay(e); if (other) return other;
    if (m.indexOf('busy') !== -1 && single(move)) { var w = st.write; return w && (w.status === 'waiting' || w.status === 'working') ? SAID.busy : JUST_DONE; }
    for (var k in SAID) if (Object.prototype.hasOwnProperty.call(SAID, k) && m.indexOf(k) !== -1) return SAID[k];
    if (global.GVC_WORDS && global.GVC_WORDS.refused(e)) return global.GVC_WORDS.REFUSED;
    return global.GVC_ASANA_FIX.unsaid(e);
  }

  /* the one call. Never under View as: the buttons that reach it are drawn disabled there, and this refuses as well. */
  function send(ctx, move, again) {
    if (st.busy || !own(WORDS, move) || (ctx.me && ctx.me.preview)) return;
    var fwd = isForward(move), body = { p_id: ctx.row.id, p_move: move };
    if (fwd) {
      // Try again sends the same day and the same day seen: the date may be in Asana already, and is then left alone
      var name = SM().dateOf(move, ctx.row), old = again ? st.write || {} : null;
      if (!again && (st.dayMsg = dayWrong(ctx, move))) { fill(ctx, false); $('stageDay').focus(); return; }
      // a year that may be a slip is asked about once: the same button then says yes. A double press is one press
      if (!again && name && global.GVC_ASANA_FIX.yearOdd(SM().of(move).date, st.day, today()) && (!st.dayYear || Date.now() - st.dayYear < 600)) {
        st.dayYear = st.dayYear || Date.now(); st.dayMsg = global.GVC_ASANA_FIX.yearAsk([[wordOf(move, ctx).day, st.day]]); fill(ctx, false); $('stageYes').focus(); return;
      }
      body.p_on = !name ? null : again ? old.stage_on || null : st.day;
      body.p_from = !name ? null : again ? old.stage_from || null : heldDay(ctx, name);
    }
    var inSheet = !!(sheet() && sheet().open);
    st.busy = true; st.msg = '';
    paint(ctx);
    var after = function () {
      st.busy = false;
      closeSheet(false);
      st.since = now();
      paint(ctx);
      var to = $('stageAskBtn') || $('stageLine');
      if (inSheet && to) to.focus();   // the sheet is gone: the focus goes back to what opened it, or to the line that took its place
    };
    call('/rest/v1/rpc/' + (fwd ? 'ask_forward' : isHouse(move) ? 'ask_house' : 'ask_stage'), { method: 'POST', body: JSON.stringify(body) }).then(function (r) {
      var row = Array.isArray(r) ? r[0] : r;
      // the answer is the row that was added; if it did not come back whole, read it
      if (row && row.property_id === ctx.row.id && row.status) { st.write = row; after(); }
      else readWrite(ctx).then(after);
    }, function (e) {
      st.msg = said(e, move, ctx);
      after();
    });
  }

  /* wired on each draw of the hosts; the dialog's own listeners are set once per dialog element */
  function bind(ctx) {
    var btn = $('stageAskBtn'), d = sheet(), retry = $('stageRetry');
    if (btn && !btn.disabled && !btn._sa) {
      btn._sa = true;
      btn.addEventListener('click', function () { if (sheet() && sheet().open) closeSheet(); else openSheet(ctx, st.off); });
    }
    if (d && !d._sa) {
      d._sa = true;
      d.addEventListener('click', function (e) {
        var t = e.target, b = t.closest && t.closest('button');
        if (t === d) {   // the dialog itself: on a phone that is the dimmed page behind the sheet (a tap outside)
          var r = d.getBoundingClientRect();
          if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) closeSheet();
          return;
        }
        if (!b || b.disabled) return;
        if (b.id === 'stageSheetCancel' || b.id === 'stageNo') closeSheet();
        else if (b.id === 'stageYes') send(ctx, st.asking);
        else if (b.id === 'stageDates') { closeSheet(); JP.datesAsk.open(ctx, 'exclusiveOn'); }
        else if (b.id === 'stageDayUse') { st.day = heldDay(ctx, SM().dateOf(st.asking, ctx.row)); st.dayMsg = ''; st.dayYear = 0; fill(ctx, false); $('stageDay').focus(); }
        else if (b.hasAttribute('data-stage-move')) { choose(ctx, b.getAttribute('data-stage-move')); fill(ctx, true); }
      });
      // the day, as it is typed: only the words that depend on it are written again, never the box
      d.addEventListener('input', function (e) {
        if (e.target.id !== 'stageDay') return;
        st.day = e.target.value; st.dayMsg = ''; if (st.dayYear) { st.dayYear = 0; $('stageYes').textContent = wordOf(st.asking, ctx).yes; }
        $('stageDayMsg').textContent = ''; $('stageDayHint').innerHTML = hintHtml(ctx, st.asking); $('stageConfirmText').textContent = sayOf(ctx, st.asking); grow();
      });
      // Escape closes it (a modal's own Escape arrives as `cancel`); the arrow keys move between rows; Tab stays inside
      d.addEventListener('cancel', function (e) { e.preventDefault(); if (!st.busy) closeSheet(); });
      d.addEventListener('keydown', function (e) {
        var list = rows(), at = list.indexOf(document.activeElement), to = null, box = e.target.id === 'stageDay';   // (the arrows, Home and End are the box's own)
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (!st.busy) closeSheet(); return; }
        if (!list.length) return;
        if (box && e.key !== 'Tab') return;
        if (e.key === 'ArrowDown' || e.key === 'ArrowRight') to = list[(at + 1) % list.length];
        else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') to = list[at <= 0 ? list.length - 1 : at - 1];
        else if (e.key === 'Home') to = list[0];
        else if (e.key === 'End') to = list[list.length - 1];
        else if (e.key === 'Tab') to = e.shiftKey ? (at <= 0 ? list[list.length - 1] : null) : (at === list.length - 1 ? list[0] : null);
        if (to) { e.preventDefault(); to.focus(); }
      });
    }
    if (retry && !retry.disabled) retry.addEventListener('click', function () { send(ctx, retry.getAttribute('data-stage-move'), true); });
  }
  // wider screens: a click anywhere outside the popover and its trigger closes it (set once; a phone's sheet is a modal)
  document.addEventListener('click', function (e) {
    var d = sheet(), host = $('stageAskHost');
    // (the click's own path, not contains(): a row that was just replaced by the confirm step is no longer in the page)
    var path = e.composedPath ? e.composedPath() : [];
    if (d && d.open && !st.busy && host && path.indexOf(host) === -1 && !host.contains(e.target)) closeSheet(false);
  });

  /* the two reads, each one row; `mine` is the load they belong to, so an answer that arrives after the page moved on is dropped */
  // select=*, never the newest column by name: a read must not fail while the database is a step behind
  function readWrite(ctx) {
    var mine = st;
    return call('/rest/v1/asana_writes?property_id=eq.' + encodeURIComponent(ctx.row.id) + '&field=eq.stage&select=*&order=asked_at.desc&limit=1')
      .then(function (rows) { if (st === mine) st.write = (rows || [])[0] || null; }, function () { /* unreadable: the line stays as it was */ });
  }
  /* the market's own switch row, the one for back to In Prep to relist, and (outside New York) the pipeline's release, all in one read */
  function readSwitch(ctx) {
    var mine = st, kind = SM().switchKind(ctx.row.market), rel = SM().PIPELINE_KIND, prep = SM().PREP_KIND, both = kind !== 'stage-write';
    return call('/rest/v1/sync_state?kind=' + 'in.(' + [kind].concat(both ? [rel] : [], [prep, SM().FORWARD_KIND]).join(',') + ')' + '&select=kind,checked_at,ok,detail').then(function (rows) {
      if (st !== mine) return;
      var of = function (k) { return (rows || []).filter(function (r) { return r && r.kind === k; })[0] || null; };
      st.at = now(); st.sw = of(kind); st.prep = of(prep); st.forward = of(SM().FORWARD_KIND); st.released = both ? of(rel) : null;
    }, function () { /* unreadable: no control */ });
  }

  /* while a line waits: the one row again every few seconds, 10 minutes at most; once Asana is written, the listing's
     stage (one column of one row) until it changes, then the page reloads with the new stage */
  /* the newest row was refused over a date this copy of the listing does not hold yet */
  function behind(ctx) {
    var w = st.write, s = newer(w) && w.seen, k = s && Object.keys(s)[0];
    return !!k && own(SM().MOVE_DATES, k) && heldDay(ctx, SM().MOVE_DATES[k]) !== (s[k] || null);
  }
  function stop() { if (st.timer) { clearInterval(st.timer); st.timer = null; } }
  function follow(ctx) {
    var l = lineOf(ctx);
    if (!l || (l.kind === 'failed' && !behind(ctx)) || l.kind === 'late') { stop(); return; }
    if (st.timer) return;
    if (!st.since) st.since = now();
    st.timer = setInterval(function () {
      var cur = ctx.currentRow && ctx.currentRow();
      if (!cur || cur !== st.row) { stop(); return; }
      if (now() - st.since > WAIT_MS) { stop(); if ((lineOf(ctx) || {}).kind === 'late') paint(ctx); return; }   // it waited 10 minutes in front of the person: say so
      var was = lineOf(ctx);
      st.tick = (st.tick || 0) + 1;
      if (was && was.kind === 'failed') {   // Asana's newer date: the page loads again once the workspace holds it, so the next look shows it
        if (st.tick % 3 || st.busy || (sheet() && sheet().open)) return;
        call('/rest/v1/properties?id=eq.' + encodeURIComponent(st.row.id) + '&select=asana').then(function (rows) {
          var a = rows && rows[0] && rows[0].asana;
          if (a && !behind({ row: { asana: a } }) && !(sheet() && sheet().open)) { stop(); if (JP.reload) JP.reload(); }
        }, function () { /* the next tick asks again */ });
        return;
      }
      if (was && was.kind === 'done') {
        if (st.tick % 3) return;   // the stage comes back with the next read of Asana, about a minute: ask less often
        call('/rest/v1/properties?id=eq.' + encodeURIComponent(st.row.id) + '&select=stage' + (was.move === 'finished' || isHouse(was.move) ? ',section:asana->>section' : '')).then(function (rows) {
          var s = rows && rows[0] && rows[0].stage;
          if (s && (s !== st.row.stage || (isHouse(was.move) && rows[0].section && !SM().of(was.move).fromSection.some(function (x) { return rows[0].section.toLowerCase().indexOf(x) !== -1; })) || (was.move === 'finished' && rows[0].section && !SM().of('finished').needs.test(rows[0].section)))) { stop(); if (JP.reload) JP.reload(); }
        }, function () { /* the next tick asks again */ });
        return;
      }
      readWrite(ctx).then(function () {
        var is = lineOf(ctx);
        if (!is || !was || is.kind !== was.kind) { if (!is || (is.kind === 'failed' && !behind(ctx)) || is.kind === 'late') stop(); paint(ctx); }
      });
    }, global.__stagePollMs || 5000);   // (the page's tests set their own, faster, tick)
  }

  JP.stageAsk = {
    /* the hosts' contents from what is known now (nothing before the first read lands) */
    html: function (ctx) {
      if (!ctx.row || st.row !== ctx.row || !st.read) return { control: '', line: '' };
      return { control: controlHtml(ctx), line: lineHtml(ctx), msg: st.msg };
    },
    /* after each draw: a new listing (or a reload) reads the switch and the newest ask once, then paints; a redraw of
       the same load only wires (the page drew the trigger closed, so anything that was open is gone) */
    wire: function (ctx) {
      if (!$('stageAskHost')) return;
      if (ctx.row && st.row === ctx.row) { if (st.read) { st.open = false; st.asking = null; st.off = false; st.grew = null; moveLink(ctx); bind(ctx); follow(ctx); } return; }
      stop();
      st = fresh(ctx.row);
      // the line is for everyone who opens the listing, and the switch is only asked about where the control could be drawn
      if (!ctx.row || ctx.kind !== 'listing' || !SM() || !SM().switchKind(ctx.row.market) || !(houseCard(ctx) || houseBox(ctx))) return;
      var mine = st;
      Promise.all([readWrite(ctx), fits(ctx) && may(ctx) ? readSwitch(ctx) : Promise.resolve()]).then(function () {
        if (st !== mine) return;   // the page moved on meanwhile
        st.read = true;
        paint(ctx);
      });
    },
    /* "No, it ended" on the phone's question card: the same sheet, with only the ways off the market */
    ended: function () { var b = $('stageAskBtn'); if (b && !b.disabled) { st.off = true; b.click(); } },
    houseBox: houseBox,     // does a development that is one house, still being built, get the box that asks if it is ready to list
    houseCard: houseCard,   // may this page have the Stages and dates card (steps() in workspace/job/index.html)
    WORDS: WORDS
  };
})(window);
