---
paths:
  - "assets/js/asks*.js"
  - "assets/css/asks.css"
  - "assets/js/job-page/asks.js"
  - "assets/js/job-page/make-sheet.js"
  - "helper/piece-build.js"
  - "helper/pdf/archive.js"
  - "supabase/migrations/*_ask_for_a_piece.sql"
  - "supabase/migrations/*_asks_in_asana.sql"
  - "helper/ask-tasks.js"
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
- A folder two jobs share (a home's sale and its rental, an open pitch): `folder_also_of()` in the database, which refuses Add files and an ops make, and `sharedFolder` in
  `helper/piece.js`, which keeps a make off the other job's files, are one rule in two places. `scripts/test-file-marks-db.js` asks both. Change one, change the other.
- What a person typed (a note, an answer, a file's name) is drawn with `data-raw`, so the page never changes their words.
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
Anyone who can open a job can ask for a piece or a change on it (`ask_piece`, `mayAsk`). Matt, admins and marketing take them, finish them or say why not (`work_piece_ask`); whoever asked can cancel.

- Written through those two functions, `press_ask` and `want_ask` alone. Nothing is emailed.
- Twenty a day each. The same piece asked for twice while the first is open is told so. Pressing Send again after a dropped line is the same ask, by its id.
- A pitch and the listing it became, or a house and its development, are one job for "already requested" (0100). The rental of a home that is for sale too is named "…, rental", on the cards and in Asana.
- **Nothing is done over what the page hasn't shown**: every button sends how the request read there (`p_status`, `p_taken`), and one that has changed since is refused and drawn as it stands.
- On a slow line the form says Sending, then that the line is slow, and nothing in it can be changed meanwhile. No answer in 20 seconds (`times` in `job-page/asks.js`) is said as just that; Send again is the same request, and one changed after no answer first looks whether the earlier one arrived.
- An ask never closes by itself. A newer file made by the workspace is only said beside it.
- The form says that people who can open the page can read the note: no client names or prices.
- People read "request" everywhere (the cards, the log, the task in Asana); "ask" is only the code's word. `test-asks.js` checks.
- The words and the day's format are in `assets/js/asks.js`, for the job's page and the Overview's card (`asks-card.js`) both. New York's day, as the database has it.
- A sign is offered only where `GVC_MARKETS.signage` says the market has them.

## An ask is also a task in Asana (0098; Matt, 2026-12-31: "entirely end to end in the workspace, ... as a shell to asana")
**Asana holds where an ask stands.** The app makes one task for it in Creative Requests; from then on the workspace shows what it last read there, and a button sends one change to
Asana (`press_ask`, then `helper/ask-tasks.js`). A button never changes the ask itself: only what Asana says back does (`copy_ask`). So there are never two records to keep equal.

- A task marked [Duplicate] in Asana closes its request as a duplicate: it never reads Done. One moved out of Creative Requests is said, and still followed.
- The two counts kept on the PC (`ask-tasks-made.json`, `ask-tasks-presses.json`) are taken from the database when they can't be read, so the limits hold and nothing waits for somebody to mend a file.
- **Never twice.** An ask is claimed in the database before its one POST. No answer: the app looks for the ask's number in the project's tasks, for a day, and never sends it again. Then it is `lost`, and goes on here alone.
- **No answer** to a request on a bad line: its id is kept (`S.maybe` in `job-page/asks.js`) and looked for before anything else is sent, until it's known to be in or not. So no request is ever made twice.
- **Taken, finished or cancelled before it was sent:** it stays here and is never sent (`none`). While it is being made, no button works it.
- **A press** is sent only if Asana still stands as the page showed it; otherwise it is refused and the newer state shown. One over ten minutes old is never sent. One left part way is settled by reading.
- The app signs in to Asana as Matt, so a tick by that account shows the name of whoever pressed Done here. Take gives the task to the presser's own Asana account, found by their team email.
- **No longer needed** is the asker's mark, kept here alone: marketing sees it and presses Done.
- Limits, in code: 10 new tasks an hour and 30 a day, 60 presses a day. It never comments or follows, sets only the two sorting fields where a choice plainly says the same (`SORT`), and never touches a task it didn't make.
- Off at once: a file called `ask-tasks-off.json` in the app's folder. The app says on or off in `sync_state` (`ask-tasks`).
- The Asana sync leaves these tasks out of a development's hints (`known`).

Tests: `test-asks-asana-db.js` (the database and the app together, against a stand-in Asana), `test-asks.js`, `test-asks-db.js`, section "asks" of `test-job-page.js`, `test-piece-build.js`.
