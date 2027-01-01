---
paths:
  - "assets/js/asks*.js"
  - "assets/css/asks.css"
  - "assets/js/job-page/asks.js"
  - "assets/js/job-page/make-sheet.js"
  - "helper/piece-build.js"
  - "helper/pdf/archive.js"
  - "supabase/migrations/*_ask_for_a_piece.sql"
---
# Asking for a piece, and a showsheet made by an ops manager (Matt, 2026-12-31)

## Who makes what
Matt makes any piece. An ops manager makes and updates the **showsheet** alone, on a live listing in their own markets with a Drive folder no other live listing shares
(`may_make_piece`, and `mayMakeSheet` in `who-sees.js`; the two are compared in `test-asks-db.js`). Nobody else makes one. Thirty a day each.

- **They see what moves first.** Make opens `job-page/make-sheet.js` in the showsheet's row: every older file that will go to Archive, by name. The folder is read when it opens, never from what
  the page read before. Their Drive ids are kept with the request (`piece_requests.seen`; never their names, as everyone can read a request), and the app moves no other, whatever its name: a file added since stays (one with the same name too: only the Drive id counts), and if it was there before the sheet was
  laid out the request fails with "Look again". The list is wiped when the request ends.
- **A private or paperwork name is never shown, sent or moved**, only counted. A showsheet the app made itself, at an address with a word like "Deal" in it, is the one exception, and is said apart.
- `GVC_JP.makeSheet.sort` must agree with `plan` in `helper/pdf/archive.js`: `scripts/test-asks.js` runs both on the same folders. Change one, change the other.
- The app asks again who asked (`may_make_piece_for`) before it makes anything: somebody may have left, or the listing sold.
- Their page never asks the app on the PC they are using, and has no link into a tool. It follows its request for ten minutes, then says it is still waiting.

## What was saved after the press stays (every piece, whoever makes it; 2027-01-01)
Everything in the folder when Make or Update was pressed goes to Archive, as Matt wants (2026-12-31). A file saved after the press isn't an older version: it stays, its row says so, and it goes
at the next make.

- The press is the database's own time. The app asks how long ago that was (`piece_request_age`) and counts back on the PC's clock, so the two clocks never have to agree.
- The workspace's own PDF, by its name ("Showsheet - ... - 2026-10-29.pdf"), goes whenever it was made when Matt presses: a second press, or a try after a failure or a restart, leaves no earlier one behind. For ops it must have been shown, like any other, so a try the PC restarted in asks them to look again.
- The limit: an old file copied in after the press keeps its old date, so it goes to Archive with the rest. A file's date is its own computer's, so one saved by a
  computer whose clock runs fast, just before the press, may stay until the next make.

## Asks
Anyone who can open a job can ask for a piece or a change on it (`ask_piece`, `mayAsk`). Matt and marketing take them, finish them or say why not (`work_piece_ask`); whoever asked can cancel.

- Written through those two functions alone. Nothing is emailed, and nothing goes to Asana.
- Twenty a day each. The same piece asked for twice while the first is open is told so. Pressing Send again after a dropped line is the same ask, by its id.
- An ask never closes by itself. A newer file made by the workspace is only said beside it.
- The form says that people who can open the page can read the note: no client names or prices.
- The words and the day's format are in `assets/js/asks.js`, for the job's page and the Overview's card (`asks-card.js`) both. New York's day, as the database has it.
- A sign is offered only where `GVC_MARKETS.signage` says the market has them.

Tests: `test-asks.js`, `test-asks-db.js`, section "asks" of `test-job-page.js`, `test-piece-build.js`.
