# GVC helper

A small program that runs on Matt's desktop PC and does the jobs a browser can't
(`docs/workspace-plan.md` §4, on Matt's machine only; `docs/` is not in git): it reads Douglas Elliman's team page for listing statuses,
it saves finished PDFs straight into Drive folders, it makes a job's pieces on request, and it
runs the daily jobs below. The workspace reaches it at `http://127.0.0.1:47610`. It answers only
the live workspace's address (and the local preview at `http://localhost:8080`), and only from a
browser that has been paired with it once (`GET /health` excepted). The local preview is answered only with
`"allowLocalSite": true` in the helper's config, and 20 different wrong pairing codes in 15 minutes lock pairing for a while. Its routes are listed at the
top of `helper/routes.js`.

## Daily jobs (`schedule.js`, `runner.js`)

Every time here is the PC's own clock, not New York's: with the PC on Mountain time the 2:00 scan runs at 4:00 in New York. A job that runs once "a New York day"
counts its days in New York whatever the PC says, and after New York's midnight a restart runs the leads, pipeline and newsletter jobs at once. The track record never runs before 4:45 in New York.

DE sync 7:00, Drive folder scan 2:00 (listings, and each linked development's folder into
`dev_projects.scan`, 0023), Supabase backup 2:30 (every table the helper can read, to `exports/supabase-nightly-<date>/`,
the newest 14 kept, plus one a month for a year; photos are included, and `scripts/restore-backup.js` restores one; `invites`, `google_tokens` and `screen_logins` are left out because the helper's login can't read them), the facts backup 2:45 (below). With `asanaToken`: the Asana read every 30 minutes, a full read at 3:00, People at
3:15, the team's fact edits written to Asana each minute (below), and the one-minute sync (below). With the Google sign-in: the
development budgets every hour. Also daily: the ND Pipeline read at 4:30 and the track record at 4:45 (both with `asanaToken`),
the Follow Up Boss lead counts at 5:00 (with `fub.json`) and the newsletter sign-ups at 5:20 (with `fub.json` and
`mailerlite.json`); and each minute, only when switched on, Drive follows an Asana rename. With the calendar sign-in (`google-calendar.json`): the calendar read once an hour (below). With the Gmail sign-in: the Sunday email at 18:00. With the Gmail sign-in and `team-emails.json`: the team's weekly emails, Sundays at 18:00 New York time (off; below). A slot missed while the PC was off runs when the helper starts. They and the piece
requests run only once the helper account (`helperEmail`, `helperPassword`) is in the config;
until then the log says "No helper account yet".

## The Elliman read (`de-sync.js`, `de/`)

The 7:00 read, Sync now and `node helper/de-sync.js --write` all run `syncNow`: read Elliman, check
the totals, then `de/apply.js` writes prices and facts onto the jobs already linked or at the same
address. Two rules hold there: jobs are never made from Elliman (D54), and Elliman never moves a
job's stage (D50). After a good read (never an aborted one), `dev-units.js` makes the one exception
(decision 72): a development's units that Elliman lists at its street (Le Reve's B, C and E, Casa
Avenida's 2 and 8; `assets/js/dev-addresses.js`) and that have no Asana task become deals in that
development, and their stage follows Elliman (Sold and Rented archive them) until an Asana task
takes one over. A failure there is logged and never fails the read.

## The AI folder guess (D123, `folder-ai.js`)

Off unless the config holds `anthropicKey`. After the nightly scan's address matching, each job
with a stage (not Archived) that still has no folder and no candidate gets one question to Claude
Haiku: here are the folder NAMES of the job's market (its resale or Building Information folders and
its New Development, up to three levels down), which one is this job's, or none? Never file contents,
never paperwork folders, never South Street Development Docs, never a folder already linked to
another job. A pick shows on the Errors page as M18 "AI guess, not a match" with the model's reason,
and first in the job page's Link folder dialog; nothing is ever linked by it. A job is asked again a
week after a "none", and the next night after a failed call. Each ask is one line in the log (the
job and the path chosen, never the list). Folder names can hold client surnames, and they go to the
AI service: the key goes in only with Matt's OK.
`node helper/folder-ai-dry.js "1000 Nixon" …` shows what would be sent for some jobs, with a stub;
add `--ask` for a real answer. Neither writes anything.

## The Sunday email (overhaul step 3, `weekly-report.js`)

`node helper/weekly-report.js --preview [--market NJ]` writes `exports/weekly-report-<date>.html`
from the database: the numbers, For Monday (an agenda by rules), deal dates, showings, new developments, leads,
what changed this week, marketing. `--send` emails it now. The helper sends it itself on Sundays
at 18:00, from Matt's Google account (helper@ is only the helper's database login, not a mailbox;
`mailFrom` in the config names another account), once its Gmail sign-in is saved:
`node helper/mail/sign-in.js`, signed in as Matt, allowing "Send email" only (token in
`google-mail.json` in the helper's home). It goes to `weeklyTo` in the config, Matt alone by default.
Tests: `node scripts/test-weekly-report.js`.

## The team's weekly emails (stage 13, `weekly/`; off)

One email a person on Sundays at 18:00 New York time: an agent's own listings, an ops manager's states, marketing's To make next.
An admin gets the every-market email above. **Off until `team-emails.json` is in the helper's home**, made by hand on Matt's own word:
`{"on":true,"from":"2027-01-10","people":"all"}`, or `"people":["Name"]` to start with a few, and `"not":["Name"]` to leave someone out; restart the helper after.
`from` is the first Sunday one may go: without it the emails stay off, and before it nothing is read or sent.
Only people who have signed in at least once, on a team address, are emailed; never the owner, a site lead or someone with nothing to say.
Each name is written to `team-emails-sent.json` before their send, so nobody is emailed twice in a week and a failed send isn't tried again; 25 a run at most, none after 21:00 New York, and an admin already in `weeklyTo` isn't sent a second copy.
`node helper/weekly/preview.js [--from <backup folder>] [--at <time>] [--out <folder>]` writes a page for each person on its own list (`PEOPLE`; add a new teammate there), not an admin's, and can't send.
`weekly/person.js` decides what is said (the Overview's own rules; never a price, a client's name or a note; agents' first names only in an ops manager's Needs you), `weekly/changed.js` the words for the last 7 days, `weekly/layout.js` how every one looks (the every-market one too), `weekly/photos.js` the homes' photos, carried inside the email,
`weekly/team.js` who gets one. No Claude questions, no new tables. Tests: `node scripts/test-weekly-team.js`.

## Pieces made from a job (migration 0017)

Make / Update on a job page (from any device) adds a row to `piece_requests`. The helper
(`piece-build.js`) checks every 15 seconds, and at once when a paired browser here calls
`POST /pieces/run`: it claims the oldest waiting request, reads the job and the piece's record,
reads the job folder itself (only what the workspace may read: Floorplan, Photos, Marketing,
their older names and the details .docx, `READABLE` in `assets/js/drive-rules.js`; never paperwork), opens the
piece's own page in its hidden browser to lay it out (`pdf/lay.js`), draws it (`pdf/render.js`),
writes it into the folder (never overwriting; every older file there to `Archive\`) and records it
with `save_piece_build`. A request it can't make is marked failed with the reason, which the job
page shows. While the helper is off, requests wait. `POST /job-tree` and `POST /job-file` let a
piece page on this PC read its photos through the helper. Run migration 0017 before starting this
code (until then the helper waits quietly). Pages are loaded from `siteBase` (the live site), so
the matching site code must be on `main`.

## Property folders (stage 9, migration 0033: `folder-make.js`, `folder-where.js`)

A row in `folder_requests` (from the job page's Make its folder, the Add a property/building page, the Errors page's
Make it, or the nightly scan when the answer is certain) asks the helper to make a property's Drive folder. It checks
every 15 seconds (a request is picked up within 15 seconds); it works through the waiting rows oldest first, one at a time, and a
row left `working` by a helper that stopped goes back to waiting. Only the owner, admins, ops (in their own markets) and the helper may add a row (0055); two
open asks for one place are refused.

- **What it does:** works out the name and path by the rule, looks for a folder already there, makes the place folder (and
  a new NYC building folder) and the starter folders (`STARTER` in `assets/js/drive-rules.js`, through
  `scripts/job-folders.js`), waits up to 3 minutes for Drive's real link (a new folder's id arrives about a minute later),
  records the place and sets the deal's `drive_folder` link. It uses `mkdir` only: it never renames, moves, deletes or
  opens paperwork, and never makes a missing market root.
- **What it refuses** (the row is marked failed with a plain sentence): an address with a slash, colon or `..`; a
  development or one of its houses; a deal that already has a folder linked; a market whose rule isn't known; Drive not
  mounted or the market root missing; an NJ resale with no town, or in a town with no folder whose name isn't on the US Census list (a typing slip); otherwise the
  town's folder is made too, or the one under a longer name is used ("Wall Township" for Wall). Where two towns share a name
  (Chatham, Freehold: 30 such names), only a folder with that very name is used, and none is made; a folder on the
  way that is a link, not a real folder; an exact folder already there that holds anything but starter folders; a folder
  that looks like this one (apostrophes and a trailing town ignored), or several that do.
- **The quiet Asana step** is off until Matt turns it on, in its own small file
  `%USERPROFILE%\.gvc-helper\folder-asana.json` (never `config.json`):
  `{ "on": false, "only": [] }`. A missing or unreadable file means off. `on` allows every job; `only` lists
  the Asana task ids allowed while `on` is false. When allowed, the helper fills the task's "Google Drive Link" field
  if it is blank. It never comments, assigns or follows, so nothing notifies anyone. Code: `writeFolderStep` in `asana-write.js`.
- **The folder step** (migration 0070): once a listing's folder is made and linked here, its "Create New Folder in Teams Files" is looked for in Asana once a
  minute for half an hour (Asana may still be making the checklist) and ticked through the queue, while ticking is on for its market. Not in Florida, which has no
  such step. A restart forgets the wait and the step stays open. Code: `waitStep` and `lookSteps` in `folder-make.js`, `findFolderStep` in `asana-write.js`.
- **Decision 25 (the scan):** after its address matching the nightly scan runs `scan.wouldGo` for each unlinked deal in
  Prep, Live, Accepted offer or In contract that isn't on a development, and stores `{ path, why, certain, ... }` in the
  deal's `scan` (the Errors page's M35 reads it; the stored answer is removed when it stops holding). It is `certain` only
  when the parent folder is there under the exact rule name, nothing like it is on Drive, and the AI folder guess has looked
  within 7 days and found nothing; a certain one is queued as "Workspace". `node helper/scan.js --would-go` is the
  go-live check: read only, it lists the deals it would queue and how many Errors lines it would show, and stops if a
  market root lists no folders (Drive probably wasn't read).
- **The launch cleanup counter:** `node helper/launch-cleanup.js [--out <dir>] [--no-sheet]` (decision 61). It counts, for
  every live listing, which of its six made pieces were made before 2026 or have fallen behind. Read only: it reads the database and
  writes a CSV to `exports\` and a new Sheet in Matt's Drive; nothing goes to the database, the shared Drive or Asana.

Migration 0033 has run (2026-12-12). Tests: `node scripts/test-folder-make.js`, `test-scan.js`, `test-asana-write.js`,
`test-launch-cleanup.js`.

### Start a listing (R6; migration 0044, applied): on for New York since 2026-12-20, New Jersey and Florida since 2026-12-22

One form makes a new listing's folder and its Asana task, and the sync then makes the listing from that task as it does for every
listing. Asana stays the master of which listings exist: the form never writes a `properties` row.

- **Migration 0044** (`supabase/migrations/0044_start_listing.sql`, undo in `supabase/undo/0044_undo.sql`) gives `folder_requests` five
  columns: `start_listing`, `point_person` (a roster id), and three only this app may fill, `step`, `task_gid` and `listing_id`. It is applied.
- **New Jersey and Florida (R11; on since 2026-12-22):** each is on while `markets` names it (`"NJ"`, `"FL"`). What differs there, before anything is made (`otherTown` in `folder-make.js`):
  a request with no town is refused; a live house development's own street and number is refused whatever the unit says (`devAt` in `asana/homes.js`); another home at the
  address in another town is a stop where the two would share a folder (a New Jersey rental against a rental, Florida, a place with no listing to say its kind), and where Asana's City/Hood list lacks the new town. For a New Jersey sale the other town's
  folder is passed over only when a listing in that town is linked to it. A town Asana lacks leaves City/Hood blank and is kept in the request's result as `townLeftOut`, which the page says. The sync's
  match, the earlier-request test and the one-open-request index (0052) compare towns there too; a missing town still matches (the index alone keeps a blank as a place of its own), and New York is as it was.
  The sync's match and a relink's kept dates (`keptOf` in `asana/apply.js`) go by the town Asana itself gave each side (`asanaTown` in `asana/link.js`); a listing whose town came only from Elliman or a person
  is matched by its address, so a task made again never makes a second listing. When that stops a request ("That listing already exists. If it is a home in another town, ..."), City/Hood on the
  old listing's Asana task is the way out.
  A place is stricter (`placeOfTown` in `place-store.js`, used by the sync's new listings and by a started one): an earlier listing's place, and so its folder and facts, is taken only when the towns are both known and the
  same. A blank on either side makes a new place: a second place for one home is seen and put right, another home's folder is not. A development's houses and our own purchases go by address, as before.
  A folder already at the address with files in it, which no listing or pitch is linked to, stops the request when another town has a home there, unless the folder is filed under this town (a New Jersey sale).
  Their listings projects have no Point Person field (`pointPerson` in `assets/js/markets.js`; seen 2026-12-22), so the task is made without it and with no assignee (Asana's own rules and people do that),
  and the person chosen, who must still be on the roster, is saved as the new listing's agent (`core.agentIds`, `keepPerson` in `folder-make.js`) when it has no agents list yet. If that can't be saved the request still finishes, with a note on it.
- **The switch** is `%USERPROFILE%\.gvc-helper\start-listing.json`, `{ "on": true, "markets": ["NYC"] }`. `writeWaiting` reads it beside the
  stage switch and says it to the page (one `sync_state` row, kind `start-listing`, detail `on:NYC`, at most once a minute, nothing
  while off). It is the same commit that lets the app make the task, so the form never opens before the task can be made. With the
  file off, missing, or not naming the request's market, a `start_listing` request is a folder only, exactly as before (a market the
  file does not name ends "The listing was not started: starting listings is not on for this market."). No code makes the file.
- **Six steps** (`folder-make.js` `makeListing`, with `createListingTask`, `checkBefore` and `syncOneTask` in `asana-write.js`):
  1. before anything is made: the request's own task is read (gone in Asana = the request fails, never a second task); a request left
     at `sending` with no task id ends "The Asana task may have been made" whatever the switch says by then, and another one's in the last hour
     is a refusal ("look in Asana first"); the sync's own matching (`matchTask`) is
     run on the address's listings, so a taken address, a tie or an old record stops the request in the sync's words before any folder
     is made; after that, three FAILED requests for the address in an hour are refused ("This keeps failing"); a live task already in Asana (an earlier request's, or one the
     scan has cached for that address) is adopted.
  2. the folder, by the same rules (a home that already has a folder gets a year folder inside it, "A fresh folder" below; an earlier deal's
     folder must be on the drive or no task is made); its path and link are saved on the request (`result.partial`) with step `folder`.
  3. the task: two project reads, the day's count written to `start-listing-count.json` BEFORE the call (ten a day), step `sending`
     written before the one create call, then `task_gid` and step `task`. Only a plain refusal (400, 401, 403, 404, 409, 422, 429) puts the step back to `folder`;
     any other answer (408, 418, a 5xx) or none leaves it at `sending` and says the task may have been made, and the page draws no retry for it.
     A count file that is there but unreadable counts as the cap reached. The Drive Link goes in the create call while
     `folder-asana.json` is on.
  4. the sync of that one task (`runAsana('task', …)`, waits 60 s for the slot and 90 s for the run; a timeout is not a failure).
  5. the folder linked to the new listing's row when it has none, or only the earlier listing's that the sync copied (never over a folder a person linked), and the Drive Link filled when it was left out of the create call.
  6. done: `listing_id`, step `listing`.
  A task made but its listing not yet there stays `working` at step `task`; `finishTasks` (top of every pass, one read of the working
  rows and one of `properties` per row, only while a request waits, never a sync or an Asana read) finishes it when the listing
  appears, or fails it after 30 minutes ("The Asana task is made but the listing has not appeared. Ask Matt."). Such a row is never
  taken back to waiting by `recover` or `reclaim`.
- **Proof on a private project:** `node helper/start-prove.js <project gid> [NJ|FL]` (the gid on the command line only, never in the repo). With no market it makes a
  New York sale; NJ a sale and FL a rental of a made-up house with a town. Each market has its own count file, one task a day.
  It refuses any project that is not private with the token's own user as its only member, or whose gid is anywhere in `cfg.asana`,
  or whose fields differ from the real project's (one allowance: a text field that lives only in the real project, Point Person,
  may be missing from the private one; the task is then made without it, via `skipFields`, which can name only a text field);
  makes at most one task, reads it back three times and leaves it. For New Jersey and Florida, Point Person is not looked for at all, and one line says so;
  any other field missing from the real project refuses.
- **The money rule:** the creator is held to ten a day (`START_DAILY`) by a count file written before each call; the Claude and
  Asana-read caps elsewhere are untouched.

### A fresh folder (R7, D166; migration 0049)

A home that comes back gets a clean year folder inside its own folder: `5A/2026 listing` or `5A/2026 rental`, then `2026 listing 2` up to nine.
The old files are never moved, renamed or read as the new listing's.

- **Which folder is the home's** is `fresh-folder.js` (`homeOf`, `folderHome`, `sameHome`, `oneHome`, `yearFolder`) and `fits` in
  `assets/js/folder-request.js`, which the pages ask too. A folder another home's listing or pitch is linked in, a building of apartments with no unit
  given, or a folder that only looks like the home's is a stop in words, before anything is made.
- **Start a listing** makes it by itself (step 2 above) and keeps the older folder's path on the request (`olderFolder`) for the finished page.
- **A listing already here** (`makeFresh`): a request with `property_id` and `fresh_folder`, for a sell-side listing in Prep with no piece being made.
  One versioned write points the listing at the new folder, starts `scan` again with `fresh { since, earlierUrl, own }` and clears the photo picks; two
  lines go in the change log; then Asana's Drive Link is written if it is blank or still holds the old folder (`writeFolderStep`'s `replaces`), only
  while `folder-asana.json` is on. A stop partway is finished from the request's `result`: once the
  listing is on the new folder a failed last step leaves the request `working`, and it is tried again every ten minutes, three times in all. No Claude call; three Asana calls at most.
- **Make its folder** still stops at an old folder, and keeps its path as `result.existing` so the card can offer the fresh one inside it; a fresh request that fails for
  a listing with no link keeps it too.

Tests: `test-folder-make.js`, `test-asana-write.js`, `test-asana-events.js`, `test-start-prove.js`, `test-add-place.js`,
`test-migrations.js`.

## Start a development (R12, migration 0054: `dev-make.js`): on for New Jersey and Florida since 2026-12-22
`startDevMaker` is started by `server.js` once the app has its port, so a second copy never works an ask. It looks every 15 seconds while something is going and makes one small read a minute when nothing is. Each step is saved as it
happens and can be done again after a stop: the check (switch, address, folder, one level down too), the development's row (its id is the ask's own), its folder and starter folders,
its facts and pipeline lines, then the Asana project if a construction start was given.
- **The switch** is `%USERPROFILE%\.gvc-helper\start-dev.json`, read at each step up to the send. With no file, or a damaged one, it is off:
  `{ "on": true, "markets": ["NJ"], "existing": false, "privacy": "private_to_team", "templates": { "house": { "gid": "…", "name": "…" }, "building": { "gid": "…", "name": "…" } } }`.
  `privacy` is the value two real development projects have; without it, or without the template a development needs, no project is made. A template found under another name than the file's stops the ask. `existing` also
  offers Make its Asana project on developments that were here before. The `sync_state` row `start-dev` says it to the pages: once a minute while on, `off` once.
- **One send, ever.** The count (`start-dev-count.json`, three projects a day; a damaged file counts as the cap reached) and the step `sending` are saved before the request. Refused by Asana: the ask stops, the count is handed back, and Try again is offered.
  Any other end past the send is "may have been made": Check Asana again only reads (the job, then the team's projects by the exact name sent). The owner can clear one only when a finished check an hour or more
  after the send found none. With the switch off, one already sent is still followed and linked. A save that keeps failing is given up after 8 tries.
- **The folder** is the standard's, under the market's New Development folder. One already there is used only when it is empty or holds only starter folders; a TJ New Dev house's own folder under New Development is
  used as it stands; anything else stops with its path. Nothing is moved, renamed or deleted.
- **The proof**, on Matt's OK: Matt makes a private team with only the app's own account in it, saves a copy of both templates there and looks each over for assignees, followers, members and rules (Asana lets no program read them).
  Then `node helper/dev-prove.js <template number> <team number> house`, and once that is clean, `building`. Each sends one request for one private project, once a day at most, and says how long it took, its members, tasks, dates and privacy. Matt looks at both and deletes them.
- **To switch off**, set `"on": false` or take the file away; nothing made is undone. `supabase/undo/0054_undo.sql` takes the table away, and is for after the pages and the app are rolled back.
- `POST /asana/project` is the owner's link box on a development's page asking what a project is called: one read.
Tests: `test-dev-make.js`, `test-dev-start-up.js`, `test-dev-prove.js`, `test-dev-streets.js`, `test-dev-requests-db.js`, `test-start-development.js`, `test-dev-facts.js`.

## When Asana is tidied (D167: `asana/ask.js`, `asana/homes.js`, `asana/apply.js`)

- **Nothing is called gone until Asana is asked.** At the 3:00 full read, a listing whose task did not come back is asked about by
  itself (`GET /tasks/<gid>`, project ids only). It is marked gone only when the task is deleted (404), or is in no listing project (a 403
  counts: its own project was just read in full, so it has left it). Any other answer changes nothing. At most 60 questions a night, 40
  of them listings, and 40 for the pipeline read; three failures in a row end the asking. `asana-asked.json` in the
  helper's home keeps the day each was last asked; deleting it is harmless. `sync_runs.totals.asked` has the counts, and the log one line.
- **The cached line of a gone task is set aside:** `asana_tasks.ignored` true and section "Gone from Asana", so no picker, Errors list or
  Start a listing offers it. What it filled on its development (land closed, listed units) stays. If the task comes back, the read undoes it. A line a person ignored keeps its own section and stays ignored.
- **"[Duplicate]" in a task's name:** it makes no listing and is listed nowhere. A listing it holds stays as it is and is marked gone.
  Inside a development's own project it and its steps count for nothing, and in ND Pipeline its line is saved as gone.
- **A development project that answers with no tasks** changes nothing on that development. One task deleted there does leave its schedule.
- **Known homes** (an entry of `LINKS` in `assets/js/dev-pipeline.js` with a lot): such a task never makes a listing. Errors lists it as "same address".
- **A listing named "House N" or "N" on a two-home lot's street** joins that development (D169), new or already here, and so does its place when
  it had none; the change log says "Joined the development ...". The development's own house listing is never set from a task that has a unit.
  A street Asana spells another way goes in `ALSO_SPELLED` (`asana/link.js`; a task made again reads it too, so it finds its own row), never in `dev-addresses.js`.
- **A build step Asana still has open** (`overview.asanaOpen`, kept by each read) is never ticked by the date of a South Street file (`scan.js`);
  a tick the folder had given goes, with "Still open in Asana" in the log. What Matt ticked stays.
- **A listing relinked to another task of the same home** keeps its dates, suggested agents and checklist (`properties.asana.kept`)
  until the new task has its own: a date in its field, a Point Person, a ticked step.

Tests: `test-asana-ask.js`, `test-asana-cleanup.js`, `test-pipeline.js`.

## The pipeline read (stage R1, migration 0039: `pipeline.js`)

Once a day at 4:30, with the Asana token and the helper account, the helper reads Jonathan's Asana project ND Pipeline (read-only:
the sections, then the tasks, three pages of 100 at most, one run a New York day, kept in `pipeline-run.json` in the helper's home) and
upserts one `dev_pipeline` row per line: name, section, town, state (the workspace's market, NYC, NJ or FL, or null), homes, company,
target window, estimated and past listing dates, and when Asana last touched it. Only six custom fields are kept, picked by gid
(`asana.pipelineFields` in `config.js`); every other field, the notes and the comments never leave the keeper (`asana/allow.js`
`keepPipelineTask`). Deal Side is read only to leave a buyer's or a tenant's task out (unless `buy_side_answers` says it is ours); it is never stored, and the log says how many, never which. A line Asana stops returning is asked about, gets `gone_at` only when it is deleted or has left the project, and keeps its row;
an answer with no lines at all is a failed read. Which development a line belongs to comes from the
`LINKS` map in `assets/js/dev-pipeline.js`, by the task's gid, else from the listing under a development that has the same gid (a home's task moved here). A failed read writes one line to the log and stores nothing.
`node helper/pipeline.js now` reads once by hand (it ignores the run file, never the caps). Test: `node scripts/test-pipeline.js`.

## The deal records import (stage R5 first half, migration 0040: `deals/`)

Run by hand, never on a schedule: `node helper/deals/import.js` reads the two New York deal files (Google Sheets, one tab per deal, read-only
scope) and shows what it would write, as counts and positions only: never a name, an address, a price or a tab's title. It is a dry run
unless `--apply` is added. The two file ids live in `deals.json` in the helper's home (keys `nyc-progress` and `nyc-closed`), not in the repo.
`deals/guard.js` is the list of labels that are kept and the shapes and words that are refused (Social Security numbers, tax IDs and account
numbers are left out by design); `deals/parse.js` reads one tab; `deals/import.js` writes `deal_records` and `deal_parties`.
`--apply` needs the tables and a backup under an hour old that was taken after the migration, so that it lists both tables:
`node helper/backup.js --no-files --out exports\supabase-backup-<date>-<time>-before-deals`, then the import straight away, both from the
main checkout. A record the owner has corrected is never overwritten, a tab that has left its file is marked gone and kept, and nothing is
deleted. Caps in code: 1,500 requests to Google a run, 700 tabs a file, one request every 1.1 seconds, three tries a tab (a full run is about
520 requests and ten minutes; Google's Sheets reads are free). Each run saves its counts to `exports\deals-import-<date>-<time>.json`, and
ends with exit code 1 if anything was stopped, failed, unread or unparsed. It writes nothing to Asana, Drive or Google.
Tests: `node scripts/test-deals-parse.js`, `test-deals-import.js`, `test-deals-readers.js`.

## The track record (stage R5, migration 0048: `deals/closings.js`)

One row per closed deal, joined from the team's sold list, Asana's listing tasks and the deal sheets. It runs by itself at 4:45 with the
Asana token (one run a New York day, kept in `closings-run.json` in the helper's home), reads only the database, and replaces the whole
set in one go. It writes nothing, and says why in one log line, when the sold list is empty, when Asana was last read in full more than 3
days ago, when a read passes 3,000 rows, or when the new set is more than 20 rows shorter than the last.

A new sold list goes in by hand (`pip install openpyxl` once):

1. `node helper/deals/closings.js --list "<workbook>"`: a dry run. It reads the "All Sold" tab only and prints counts, sheet row numbers
   and Asana gids, never an address or a price.
2. `node helper/backup.js --out exports/supabase-backup-<date>-<time>`
3. The first command again with `--apply` (and `--force` only when the set really should be more than 20 rows shorter).

A held task is one it was not sure of: correct its name, closing date or Deal Side in Asana and the next morning's run takes it.
`node helper/deals/closings.js now` builds the set by hand and lists what is held. Test: `node scripts/test-closings.js`.
New Jersey sales by TJ, Marli and James since July 2024 that neither the sold list nor Asana has come from the MLS (`deals/mls-sales.js`, migration 0067): the day, price, town, agent and side
from the file behind the NJ Footprint, the address from Elliman's sold rows, and only when the two agree. The log line counts them. Test: `node scripts/test-mls-sales.js`.
A sale typed twice in the sold list (same home, day and price) is counted once, and the log line says so.

**The map's points** (migration 0056: `deals/points.js`). The same morning run looks up any address it has not asked about yet, 25 a day at most, and keeps the answer
in `deal_points`. `node helper/deals/points.js` does it by hand (700 at most); `--again` asks again about the ones that could not be placed. It asks New York City's
address service and the US Census, both free and without a key, and sends a number and street, town and zip only. Test: `node scripts/test-deal-points.js`.
An address neither can place is looked into once by a person and kept in `deal_address_fixes` (migration 0057, read by `deals/address-fixes.js`): how it is really spelled, its
zip and spot, and the two sources that say so. The rebuild spells it right before anything is matched and the map takes its spot from there, so a new sold list never undoes it. Add one
in Supabase, then run `node helper/deals/closings.js now`: `insert into deal_address_fixes (market, was, town, address, zip, lat, lng, found_in) values (...)`, with `was` and
`town` as the sold list has them (`town` is `''` in New York City), `address` only where the spelling differs, and `found_in` naming both sources with a `;` between. The addresses never go in the repo: it is public.

## Install (once per PC)

```bash
cd helper
npm install
node install-browser.js
node pair.js
powershell -ExecutionPolicy Bypass -File install-task.ps1
```

`pair.js` prints a six-digit code. On the workspace, click the sync button in the header (it says the
browser isn't paired) and type the code.
`install-task.ps1` adds the Task Scheduler task **GVC Helper**, which starts the helper
hidden at every log on (`start-hidden.vbs`, which starts it again a minute after a crash; a clean
exit ends it). Run it from the main repo folder.

## Where its files live

- Settings (`config.json`: `asanaToken`, `helperEmail`, `helperPassword`, `anthropicKey`, `asanaNameFix`, `asanaNameFixComment`, `nameFixSkip`, `driveFollowsNames`, `weeklyTo`, `mailFrom`, `googleAuthFile`, `googleMailFile`, `googleCalendarFile`, `calendarAccount`), pairing code, caches:
  `%USERPROFILE%\.gvc-helper\` (never in this repo). Not under
  AppData: Windows gives the Claude desktop app its own private copy of AppData.
- Log: `%USERPROFILE%\.gvc-helper\helper.log`.
- DE dry-run reports: `exports/de-dry-run-<date>.md` (gitignored).
- Asana writes (D77 lifted 11-03, migration 0021): a fact changed on a job page is queued in
  `asana_writes`; `asana-write.js` writes it to the listing's Asana field (the runner looks for a
  waiting one every 15 seconds, decision 39), only the fields in its list, and marks it done or failed.
  A job's agents go to the `🧑‍💼 Point Person` text field as initials (`asana-map.js`), in New York only: New Jersey's
  and Florida's projects have no such field, so a row for them is marked done without asking Asana, and the agents card and check M11 say nothing of it. Only an
  owner's, admin's or ops manager's edit is queued (0029; 0034 dropped the shared sign-in). It
  writes field values only: it never assigns, comments or completes, so it notifies no one.
- A listing's stage (R3, R3b and R3c, D158, D164 and D165; migrations 0045 and 0046): the link in the header of a listing's
  Stages and dates card (New York's; New Jersey's and Florida's are R11, below) asks the database (`ask_stage`) for one `asana_writes` row whose field is `stage` and whose value is a move
  word of `assets/js/stage-moves.js`. There are three moves and each is ONE move of the listing's task into one Asana section:
  the take-off (lost, withdrawn or paused: into the Graveyard, from a listing in Prep or Live), Bring it back (back-active or
  back-prep: into Active or In Prep to List, from an Off market listing whose task sits in the Graveyard section) and the deal or
  application that fell through (deal-fell-through: into Active, from Accepted offer or In contract). Asana's own rules do the rest.
  Bring it back and the deal that fell through are LOUD (Matt, 2026-12-20: one such move is fine): entering In Prep to List, Asana rebuilds the checklist
  and emails the team while the Exclusive Date is empty; entering Active adds nothing (its rules, read 2026-12-21). They need the switch's second word (below), and nothing leaves a deal stage or the Graveyard without it.
  Asana cannot hold the three take-off reasons (it has no Listing Removed status and no TOTM section, and its own rule, "Section/Status
  Sync", sets the Listing Status from the section a second or two after a move), so the take-off does two things, in this order:
  1. `keepWhy` stores the reason in the listing's own `properties.asana` (`offWhy`, one of the three words, `offWhyAt`, the time,
     and `offFrom`, the stage it left, Prep or Live), re-reading the row and updating by version, three tries on a conflict. If that
     cannot be saved the row fails ("the reason could not be saved. Try again") and **nothing is sent to Asana**. A loud move
     stores no reason first.
  2. `writeStage` moves the task: at most three calls (read the task, read the project's sections once per run, add the
     task to the section) and nothing else. **The Listing Status is never written**, and it never completes a task, adds a
     follower, comments or creates anything. A task already in the target section moves nothing (the reason is still stored).
     Otherwise the move's own start is tested: Asana's stage now for a take-off and the deal move (else "Asana already shows a
     different status", or for the deal move "it has already been moved in Asana"), and the section alone for a bring-back
     (`fromSection`: the task must still be in the Graveyard, else "it is not in Asana's Graveyard any more"; a status can lag a
     section move). A completed task, a task not in the listing's project, or a missing section fails before any write.
     A POST that may have landed (no answer, a server error of 5xx, or a body that would not parse; a 4xx is a plain refusal) fails
     the row as `awayMaybe` ("Asana did not answer. Check Asana"), never as a plain failure. After a bring-back's move landed, and only
     when the listing's own read held any, the writer then clears `offWhy`, `offWhyAt` and `offFrom` (`clearWhy`; it never throws).
  The row is then marked done and that is all; the task is then read again at once (`follow-write.js`), a few seconds after Asana's rule has set the status, and the page says until then "The stage here follows shortly." The sync
  (`snapshotOf` in `asana/apply.js`) carries `offWhy`, `offWhyAt` and `offFrom` forward while the task sits in the Graveyard (or its
  section is empty or absent), and for 10 minutes after they were written; on any other read it drops them. The sync's own
  save is version-checked, so a copy read before the word was written can never wipe it. A stage row older than 10 minutes is
  failed ("took too long") and never written, whatever the switch says; a stage row left working when the helper stops is
  failed at the next start, never run again. A failed row's reason is shown to the team after "Asana could not be updated: ",
  so it is one of `STAGE_SAY` in `asana-write.js` and nothing else: lower-case first (or "Asana"), no full stop at the end, no
  code. The fuller reason (which section was missing) goes to the log. The page reads four kinds for itself: the reason that
  could not be saved (Asana was never called, so the page says "The reason could not be saved, so Asana was not told. Try again."),
  `moved` ("It has already been moved in Asana. Nothing changed."), `notGrave` ("It is not in Asana's Graveyard any more. Nothing changed.
  Check where it is in Asana.") and `awayMaybe` ("Asana did not answer, so the move may or may not have happened. Check Asana before
  trying again."); any other ending "Check Asana" (nobody knows what was written) is shown without "Nothing changed.", and it adds
  "Nothing changed." after every other.
  - **The switch is `%USERPROFILE%\.gvc-helper\stage-write.json`; no code makes the file.** It is read
    at use (each run, each 15-second look, each row), never from `config.json`. On only when the file is an object whose
    `on` is exactly `true`; the one other key it reads is `back`, which counts only with `on` and only when exactly `true` (the loud
    moves; every other key is ignored). Since 2026-12-20 the file holds `{ "on": true, "back": true }`: the take-off and the loud moves are on (`{ "on": true }` alone leaves the loud moves off). A missing or unreadable file, or anything else, is off. While off,
    stage rows are left out of the writer's read and of the 15-second look, so they are never claimed. Each run of the
    writer says the switch's word in `sync_state` (kind `stage-write`, detail `off`, `on` or `on+back`) at most once a minute; the page
    and `ask_stage` need `on` or `on+back` within 15 minutes for a take-off and `on+back` for a loud move, so a stopped helper closes
    the door by itself. A loud row that reaches the writer while `back` is not set fails "that change is switched off right now" and is
    never left waiting. To switch the take-off on (only after the proof was quiet), the file holds `{ "on": true }`; to add the loud moves
    (only after `back-prove.js` below was clean and Matt said so), `{ "on": true, "back": true }`. To switch off, delete the file or write
    `{ "on": false }`. No restart is needed.
  - **In every market, a task that sits in another Asana project than its market's listings project is never moved** (a listing with no market counts as New York's; a setup that names no project for a market moves nothing there). It is refused before anything is saved or sent.
  - **New Jersey and Florida (R11, migration 0052; all three moves are on in both since 2026-12-22, and `"pipeline": true` is set).** The same file turns them on by market, New York's two keys unchanged:
    `{ "on": true, "back": true, "markets": { "NJ": { "on": true, "back": true }, "FL": { "on": true, "back": true } } }` (exact `true` only; `back` needs `on`; a market can be on while New York is off). Each market on has its own
    `sync_state` row, `stage-write-nj` or `stage-write-fl`; taken out of the file it says `off` once and its waiting moves fail on the next run. The writer also refuses, before
    the reason is saved: a buyer's deal (in every market); a house still being built (its task in TJ New Dev, tested again on the live task just before the move), except by its own two moves (`ready-to-list`, `still-building`); and a listing whose task is also in ND Pipeline, until
    `"pipeline": true` is in the file (its row is `stage-write-pipeline`). `node helper/stage-look.js <NJ|FL>` checks the project's sections, fields and choices by name (Point Person in New York only); `node helper/stage-look.js <task gid> watch` waits for a
    person's first real move and looks 5, 15 and 30 seconds and 5 minutes after. It can only read. Tests: `test-asana-write.js`, `test-stage-look.js`.
  - **Back to In Prep to be relisted (R11b, migration 0053; on for New York since 2026-12-22).** `"prep": ["NYC"]` in the same file lists the markets where an Active listing may go back to In Prep to List from its page (a list of markets only; anything else is none, and a market needs its own
    `on` too). Its `sync_state` row is `stage-write-prep`, `on:NYC`; with the key taken out it says `off` once, and with no key it is never written. The move keeps no reason. It is made only while the task, read just before, is in the Active section, at Active, and has its Exclusive Date
    filled (Florida, whose project has no checklist rule, asks for no date): `prepOptions` in `asana-write.js`, the same for the app and the proof. A blank date fails the row "its Exclusive Date is blank in Asana. Fill it in, then try again". The task is read and tested once more after `relistAt` is stored, and again before a move Asana was too busy for is sent anew. Before the move it stores `relistAt` on the listing
    (`properties.asana`), and takes it out again when the move was refused or never sent. The sync keeps it while the task is in In Prep to List, for 10 minutes in Active, and nowhere else. The Errors page's stage line reads it. To switch off, take `prep` out: new asks are refused within about a minute. If the code goes too: wait 15 minutes, stop the
    app, run `supabase/undo/0053_undo.sql` (before 0052's, if both go). 0053 and its undo check the `ask_stage` they would replace and stop over any other, so a later fix to 0052's is copied into 0053 and both md5 values are made again (`test-migrations.js` says when they differ).
  - **The proof, before the switch** (`stage-prove.js`; it works only on the test listing's task, 1221427282771698 in
    NYC Listings, checks the name starts with "1 Test St", takes nothing else from the command line, reads no database
    and writes only through `writeStage`). `node helper/stage-prove.js` makes the one move (the task into the Graveyard)
    and then reads the task three more times, 5, 15 and 30 seconds after it, comparing each look with the baseline for
    followers, subtasks, completion and the number of comments (system stories such as a section change do not count) and
    reporting the status Asana's rule set and the section. It does **not** put the task back (moving it back would fire the
    In Prep rules and make about twenty subtasks): the test listing stays in Graveyard, and the events read then stores it as Off
    market, so a later test that needs it live should use a new task. It refuses while the file says on, while the helper
    answers, and a test listing already in the Graveyard (put it back in Asana by hand first); `node helper/stage-prove.js
    again` does not refuse that, and moves nothing, only reporting the three looks. It proves leaving In Prep to List; leaving
    Active is an inference, not proven. If the move does fire a project rule, that rule's email or subtask has gone out before
    the script can stop.
    **Order of a run:** (1) backup, `node helper/backup.js`; (2) stop the helper: `Stop-ScheduledTask "GVC Helper"`,
    then end the process still on port 47610; (3) the proof, with a second Asana login watching its inbox; (4) look at
    the task in Asana; (5) `Start-ScheduledTask "GVC Helper"` and check the process's start time; (6) read
    `helper.log`. Only a quiet proof is followed by the switch file. Tests: `node scripts/test-asana-write.js`,
    `node scripts/test-stage-prove.js` (both use a made-up Asana; neither touches the network).
  - **The proof of back to In Prep** (`prep-prove.js`, R11b; the test listing's task only, about 14 minutes, at most three writes, nothing from the command line). It moves the task from In Prep to List into Active, tries the new move with the date blank (it must be refused, and no write is let through), fills
    today's date with the app's own writer, makes the new move and looks for five minutes. Asana may take back or rewrite the first move's own two stories (the section and the status), by the rule in `fix-prove.js`; nothing else may go. At the first difference it stops, and prints where the task is and what to do. **Never move the test task to In Prep to List while its Exclusive Date is blank**: that made the second checklist on 2026-12-20. It refuses while the app
    runs, while the file has `prep`, or while changing dates is on. **Order of a run:** Matt's OK (it has to cover putting the task back by hand); backup; stop the app (the task, then the process on port 47610); `node helper/prep-prove.js`; start the app; look at the inboxes by the times it printed. Only when no Asana email came
    does New York's `quietPrep` become `true`, in a commit of its own. It can't prove `relistAt` or show New Jersey or Florida. Test: `node scripts/test-prep-prove.js` (a made-up Asana; no network).
  - **The bring-back proof, the one noisy proof** (`back-prove.js`; like `stage-prove.js` it works only on the test listing's task,
    takes nothing from the command line, reads no database and writes only through `writeStage`). It moves the test listing out of the
    Graveyard into In Prep to List, which fires Asana's rules: about twenty subtasks (twenty when it was run on 2026-12-20) and the emails on them. It checks first, by a read,
    that the task's name starts with "1 Test St", that it is not complete and that it is in the Graveyard, then makes the one move, reads
    the task 5, 15, 30 and 60 seconds after it, and reports what Asana did (subtasks, who they went to, the status, followers). It passes
    when the only call that was not a read was that one section move; what Asana's rules did is reported, never a failure. It refuses
    while the desktop app answers and while the switch file has `back`; it does not mind `on` (the take-off is on in production).
    **Order of a run:** (1) tell Matt what will be moved and who is emailed; (2) backup, `node helper/backup.js`; (3) stop the
    desktop app (stop the task, then end the process still on port 47610); (4) `node helper/back-prove.js`; (5) start the desktop app
    again and check the process's start time; (6) read `helper.log`. **It never reruns itself:** a rerun needs the task put back in
    the Graveyard by hand and Matt told again. The test listing is then left in In Prep to List holding a second checklist; deleting
    the extra subtasks is Matt's call, by hand in Asana. Test: `node scripts/test-back-prove.js` (a made-up Asana; no network).
- **A listing's dates, zip and Elliman link** (R9, D171; migration 0051; on for New York since 2026-12-22, New Jersey and Florida since 2026-12-24, its proof passed that day). `ask_fix` adds one `asana_writes` row of field
  `fix` holding every change of one save, each with what the person saw (`from`) and wants (`to`). `writeFixRow` in `asana-write.js` makes at most three calls:
  it reads the task, writes all of them in **one** write of `custom_fields` and nothing else, and reads again only when the answer is unclear. It writes only when
  Asana holds `from`, what the person saw; anything else, their own newer save included, fails "Asana has something newer" and the row's `seen` says what. It
  refuses a task relinked, marked "[Duplicate]" or outside its market's listings project. A waiting row over 10 minutes old is failed, never sent, whatever the
  switch says; one left half-done is never written again: Asana is asked at most twice whether it landed. It also refuses a listing archived, or gone back under its development, since it was asked. The six older fields (zip, lot size, county, map link,
  Elliman link, agents) are compared too, through `seen` (what the workspace last read) or the same person's own save of the last hour, from Facts or the Errors page; one whose task sits only in another market's listings project is refused (a task in none is written as before), so is one whose listing was relinked since the edit (an archived listing's facts still go), and every failure stores one of `FIX_SAY`, never raw text.
  A key whose `from` and `to` are alike (Contract closing, while Closed is cleared) is a date that must still be there: checked, never written.
  **Nothing that failed is sent again by itself.** On a listing's page the line offers **Look again**, which opens the form with what Asana holds and what was asked for; on the Errors page the line's
  own **Fix it here** comes back under the reason. The person saves from there. A zip or link saved in Facts and not read back yet shows as "Saving to Asana" or "Asana has it" on the Errors line, whose button waits for it.
  - **The switch is `%USERPROFILE%\.gvc-helper\fix-write.json`**, `{ "on": true, "markets": ["NYC"] }`, read at use; no code makes it. The writer says its word in
    `sync_state` (kind `fix-write`) once a minute, and the pages and `ask_fix` need it within 15 minutes. To switch off, delete the file: the controls go within 15
    minutes. At most 60 writes a New York day, counted in `fix-write-count.json` before each write; a damaged count stops them.
  - **The proof, before the switch** (`fix-prove.js`; the test listing's task only, nothing from the command line, no database; about 18 minutes). It waits for
    **Matt's own OK, written in the handoff**. Nine steps, each filled, read at 5, 15, 30 and 60 seconds, put back and read again; the whole task is compared, and
    it stops at the first thing that differs besides the fields written, deleting nothing. A look that fails names the box just written among those to put back by hand. It refuses while the desktop app answers or the switch is on. It can't
    see an email, or a rule that acts only at another stage. **Order of a run:** as `stage-prove.js` above: backup, stop the app, the proof, look at the task and
    the two inboxes, start the app, read `helper.log`. A box it says it left filled is cleared by hand in Asana. Tests: `node scripts/test-asana-write.js`,
    `node scripts/test-asana-fix.js`, `node scripts/test-fix-prove.js` (a made-up Asana; no network).
  - **A blank Listing Status** (migration 0068): one more key, `listingStatus`, only from blank to TJ New Dev, only alone, only while the task sits in that section in its market's project when the app reads it.
    **Its proof** (`status-prove.js`; the test listing's task only, about 5 minutes, at most four writes): into the Graveyard, its status cleared, filled in again, and back to In Prep to List, with the whole task compared after each. It refuses while the desktop app
    answers, or while the test listing's Exclusive Date is blank. New York has no TJ New Dev, so the first real press is watched with `node helper/stage-look.js <task gid> watch`. Tests: `node scripts/test-status-prove.js`, `node scripts/test-blank-status-db.js`.
  - **A finished step ticked** (migration 0070; Matt, 2026-12-28): one step of a development or of a listing's own checklist (0099), or a listing's folder step, one at a time and never in bulk. Rows of field `step`;
    the app reads the step first and sends one change, its tick. It refuses an approval, a listing's step that is also in a project, a step with an open one under it (but for a listing's step a person asked for: the page says so first), one that moved, and an undo of a tick made by hand;
    200 a day (`step-write-count.json`), rows over 10 minutes old are never sent. **The switch:** `"steps": true` in `fix-write.json`, for the markets that file is on for; the
    `sync_state` row `step-write` says it to the page. The step's person and its followers may get a notice from Asana. **Its proof** (`step-prove.js`; one step of the test
    listing that is only Matt's, about 3 minutes, two writes) runs with the app stopped. It can't show a rule of a development's own project, so the first real tick there is
    watched. Tests: `node scripts/test-steps-db.js`, `test-asana-write.js`, `test-folder-make.js`, `test-step-ask.js`, `test-step-prove.js`.
- Facts backup (stage 5, decisions 40-41; `facts-backup.js`): every night at 2:45, one dated folder
  `exports\facts-backup\<YYYY-MM-DD>\` of CSV files per market (buildings, units or houses, and for NYC `sellers.csv`: the sellers and their
  attorneys from `deal_sellers`, stage 7; on this PC only), each
  ending `END,<rows>`. Never rewritten or deleted; cells can't start a formula. Restore by hand
  from Excel; the machine restore is the nightly database copy. Its header says the rest.
- Building facts home (stage 5, `facts-home.js`, run once 2026-12-11): moves a building's facts
  from its units onto the building. `node helper/facts-home.js` writes a dry-run plan;
  `--apply <plan .json>` (backed up, helper stopped) and `--undo <log .jsonl>`.
- **The zip fill** (R10; `zip-fill.js`): each listing's zip into its Asana task where the Zip is blank, once, run by hand after a backup; nothing in the app calls it. Every file it
  writes is in the main checkout's `exports\`. The zip is Elliman's or one a person typed, for this listing, another listing of the same home, or (New York) other units
  of the building; sources that disagree go on a list for a person, and so does a blank task that our own records show once held a zip (a person may have cleared it). No comment is ever sent, and a filled zip is never touched.
  Asana's Zip is a dropdown, so only a zip on its list can go in. `plan` names one that is not ("Asana's Zip list has no 07788. Add it there first"): a person adds it in Asana, and a new `plan` takes it in. Nothing here adds to that list.
  1. `node helper/zip-fill.js plan` reads only: `zip-fill-plan-<date>-<time>.md`, with the counts by market and group (open, closed, completed). A run wants a plan under a day old,
     and works it out again from a fresh read before it sends: a zip corrected or removed since the plan is not sent.
  2. `node helper/zip-fill.js prove`, the app stopped: the test listing's task only (10002, or 10003 when it holds that), about 2 to 4 minutes. Then look at Matt's inbox, reading only. Only the newest proof counts: one that fails cancels an earlier pass.
  3. `first <state> <group>` (five, each watched for a minute), then its result in the handoff, then `pass <state> <group>`, then `rest <state> <group>` (20 at a time). New York first; open,
     then closed, then completed. The first run ever, whichever group it is, wants `--inbox-answered` (`first NYC open --inbox-answered`): it refuses without that flag, which says Matt's answer about whose inbox to look at is in the handoff.
     A group with nothing to fill needs no step at all, and one of five or fewer is done after `first` and `pass`: `rest` has nothing left to send.
     A run stops once Asana has kept nothing on two tasks, and a group whose zips were sent with none landing is not finished: the later groups wait. The way on is `undo` of that
     group's `first` log: it clears nothing there and closes the trial. Then `plan` again, and the later groups can go on (one with more to fill still needs a new `first` and `pass`).
  - It stops at the first difference on a task besides the Zip. The next run goes on only when the task's own stories show a teammate made that edit, or the app did because
    the workspace asked for it (a finished row in `asana_writes`, with the value the task holds). Everything else goes to Matt first, a rule's change and one that left no story too;
    then `--matt-saw <task>` on `first`, `rest` or `undo` lets go whatever differs on that one task. The log keeps what it was, and nothing is ever sent to that task again, not even by the `undo` it is given to; `plan` names it from then on.
  - When one account changes a field twice soon, Asana takes its own earlier story away or rewrites it. `prove`, `undo` and `fix-prove.js` allow that for their own newest story of the field they write, by its number, and for nothing else; a fill allows none.
  - 100 writes a New York day (`zip-fill-count.json` in the app's home), the proof included. `zip-fill-written.json` is every task and zip ever sent: never sent again, and **never delete it**.
  - `undo <log>`, only on Matt's word and with the app stopped: clears the zips that log filled that are still ours, and takes Asana's value off the listing. One that never landed is left
    alone, and so is one whose stories show anybody but the app touched the zip since, or don't say: those are named for a person. The app writes under Matt's own Asana account, so if Matt types the same zip again by hand after the fill, `undo` can't tell it from ours and clears it. After an undo no group goes on, passed or not, before a
    new `plan`; then the undone group needs `first` and `pass` again, and the later groups wait for it, `rest` too. `--matt-saw <task>` as above. Tests: `node scripts/test-zip-fill.js`.
- **Fix the address** (`address-write.js`, field `name` of `asana_writes`, left by `ask_name`): one rename of one listing's task, once, after the new address was looked for here and in
  Asana. **The switch:** `"names": true` in `fix-write.json`, for the markets that file is on for; it is said as `name-write` in `sync_state`. 30 a New York day
  (`name-write-count.json`); rows over 10 minutes old are never sent, and a half-done one is looked up, never sent again. The name fix leaves the task alone meanwhile.
- The Asana name fix (stage 2, decision 12; `asana-name-fix.js`): **off** until the config says
  `"asanaNameFix": true`. When on, the same one-minute job renames up to 20 tasks a run to the
  naming rule, fills an empty `📍 City/Hood` (the name's town, else the job's hood or town; never a zip)
  as part of a rename only, never over a filled field, and adds one comment
  saying so only when the config also says `"asanaNameFixComment": true` (default off: a comment emails every follower); each rename is a `changes` row (source Helper). A name the rule isn't sure of is never
  touched (Errors M30); gids in `nameFixSkip` are ones Matt said no to. It stays off by default:
  Matt turns it on only after reading the dry run below. Read first:
  `node helper/asana-name-fix.js --dry-run [--out <dir>]` writes `exports/asana-name-fix-<date>.md`
  (renames, names left for Matt, what the workspace will show) and writes nothing else.
  Asana is changed only by three files: `asana-write.js` (the team's edits, and the folder step),
  `asana-name-fix.js` and `asana-backfill.js` (the backfill) (`scripts/test-asana-allow.js` and
  `scripts/test-asana-write.js` check it).
- Asana reads: `node helper/asana-sync.js --plan` writes the first link plan,
  `exports/asana-link-plan-<date>.md`, for Matt to tick; `--apply-plan <that file>` makes the jobs;
  `--write` is one sync after that. Needs `asanaToken` in the helper's config. Each sync puts every deal it
  makes on its place (`place-store.js`), and fills the place of a linked row that has none. Every
  List-Side Lead appears as a deal at the Pitch stage (a lost one, Graveyard, archives; back in Asana,
  it comes back); a Lead with no street number is neither made nor listed until it is a listing. A new
  listing at an address whose deals are all Sold, Rented or Off market is a new deal on the same place,
  with the newest earlier deal's blank place facts and the folder of the newest one that has a folder;
  a sale and a rental of one unit share one place. Our own purchases (Buy Side at a development's lot
  or house that we have not listed yet, or beside a TJ New Dev listing) are deals with `side 'buy'`;
  a client's buy side, of a development's unit or of our listed house, stays out. A Lead refused as
  "same address" stays listed as not linked on later runs that don't read it again.
- Asana's name is the workspace's name (`name-flow.js`, the rule in `assets/js/naming.js`): when a read sees
  a task's name changed, the deal's label, unit and place follow it, and a rename that only respells
  leaves the printed address alone.
- The one-minute sync (migration 0026, `asana-events.js`): once a minute (the runner ticks every 60 s; the job is due after 55 s) the helper asks Asana's events
  feed what changed in each listing project and re-reads just those tasks (a ticked subtask or a
  comment counts for its listing). A `sync_runs` row of kind `events` is written only when a linked deal's task changed (never for an aborted read). A renamed street, not only the unit, flows into the facts and place when it is a different street. It only updates deals the
  workspace already has: a task no deal holds, a first check (no token yet) or a token Asana says is
  too old (about a day) runs the ordinary read since the last good run instead. Tokens are kept in
  `%USERPROFILE%\.gvc-helper\asana-events.json`, saved only once the reads they led to worked. Every
  check writes `sync_state` ('asana-events': when, whether it worked, a plain line), which the header
  reads. After 3 failed checks in a row (the same task failing, or migration 0026 not applied) it checks at most once in 10 minutes until one succeeds; a skipped minute writes nothing new (the header's red or amber already says so). The 30-minute read and the 3:00 full read stay as they were.
- Places (migration 0025): `place-store.js` finds the place a deal is on or makes it, for the sync.
- The folder, name and path backfill (`node helper/backfill.js`, one time, stage 3): `plan` reads the drives, the database and Asana (reads only) and writes a review Sheet plus `backfill-plan-<date>-<time>.md`/`.json` and the drive snapshot it planned from (`drive-snapshot-<date>-<time>.json`); Matt ticks the rows he wants; `plan --sheet <id>` plans again into that same Sheet, keeping Matt's ticks and corrections; `run --sheet <id>` does only the ticked rows whose fresh plan still matches the Sheet (`run --sheet <id> --rows P:…,B:…` runs only those ticked rows) (a row that changed since is skipped as "Changed since the Sheet; run plan again"); `undo <log> --sheet <id>` reverses every `done` line of that run's log and unticks the rows; `check` reads the database only and lists every deal whose Asana name, folder or folder names still differ from the standard (0 after a full run). `run` and `undo` refuse unless the helper is stopped and `G:\Shared drives` is there. The one-time Google sign-in is `node helper/backfill/sign-in.js [client.json]`: it asks for the single `drive.file` permission (only Sheets this tool makes) and saves `%USERPROFILE%\.gvc-helper\google-backfill.json`. Every log, plan and "before" copy of the Sheet goes to the main checkout's `exports\` (`backfill-log-<date>-<time>.jsonl`), never a worktree's. It works only inside one shared drive: it renames and moves folders, and a merge moves each child of the source folder into the target, loose files included (never a junk file, deal paperwork, or a name the target already has), then removes the source folder if it is left empty. It never touches deal paperwork. Migration 0027 gives it its one way to rewrite a piece's stored paths. Back up first with `node helper/backup.js`. Tests: `scripts/test-backfill-*.js`.
- The past listings (`node helper/history-import.js`, one time, stage 4, decision 31): the past list-side Asana tasks that never became deals come in as archived deals (closing date, beds, baths, type, Elliman's close price only where Elliman has one; `core.history`, so Errors, flags and the Just Sold to-do line skip them). The default is a dry run: it reads the database, `G:\Shared drives` and, for an Off market task's created date only, Asana (read only), and writes `history-import-plan-<date>-<time>.md`/`.json` to the main checkout's `exports\` (Matt ticks the .md; question rows can't be ticked). `--apply <plan.md>` imports only the ticked lines and refuses with nothing ticked or while the helper runs: back up first (`node helper/backup.js`) and stop the helper; it writes `history-import-log-<date>-<time>.jsonl`. `--undo-sql <log>` writes `history-import-undo-<date>-<time>.sql` for the owner to run in the Supabase SQL editor (the helper's login can't delete a deal). It writes nothing to Asana or Drive. Tests: `scripts/test-history-import.js`.
- The new job-folder standard the backfill brings jobs to (`assets/js/drive-rules.js`): the pieces sit flat at the top of the job folder (`<job>\Showsheet\`, `Brochure`, `Open House`, `Postcard`, `Signage`, `Pitch`, `Video`, `Floorplan`, `Docs`), with no `Marketing` layer, and `Photos` holds the numbered stages `1 Raw`, `2 Edits`, `3 PS`, `4 Virtual Staged`, `5 Finals`, `6 Selects` (`Print` and `Web` stay). The usable photos are `5 Finals` when it has photos, else `2 Edits`, with `6 Selects` listed first.
- The feed is not trusted alone: each check also asks each listings project which tasks were modified since the last one it saw (one small GET a project), so an edit made in Asana
  shows within about a minute even when the feed says nothing. A change the feed hasn't named after 5 minutes means it has stopped (on 2026-12-31 the saved place answered "nothing", with no error, while a new one reported the change):
  it is started again (once an hour at most in a market), a plain read catches up, and the log, `sync_state`'s detail and the words behind the header's "Synced" say so for an hour. A place quiet for an hour is swapped for a fresh one; the old one is still read for ten minutes. A task Asana wouldn't give is asked for on five more checks. Once a day is over the log has one line of it: checks, restarts, catch-up reads, and what was found only by looking.
  A checklist tick or a comment made in Asana while the feed is stopped waits for the 3:00 full read (neither marks the listing modified).
- What the app itself changes on a listing in Asana it reads again at once (a development's own step waits for the half-hour read, as before) (`follow-write.js`, from the writer and the name fix): a stage move waits 5 seconds first, for Asana's own Section/Status Sync rule, and is read again
  on the next runs while the section and the status disagree, five times at most.
- Edits to a task already known with no deal are not read each minute: the events sync (`asana-events.js`) holds them and reads them together every 15 minutes (`PLAIN_EVERY`), and the sync's detail line shows "N waiting for the 15-minute read". A task with a deal is still read within the minute.
- Drive follows an Asana rename (`drive-follow.js`, off by default): with `driveFollowsNames: true` in the config, or `{ "on": true }` in its own small file `drive-follow-on.json` in the helper's home, a `driveFollow` job each minute renames a deal's Drive folder in place when its task was renamed (a `changes` row `label` or `asana name` newer than the last run, kept in `%USERPROFILE%\.gvc-helper\drive-follow.json`; a first run starts from now). It only renames in place; a different building or town, a target that already exists, paperwork in the name, South Street Development Docs, a path off the deal's drive and a single-house build are left alone (the Errors page's Folder name line shows them). `drive_folder` (properties, pitches and development rows) and a `changes` row follow; if the database update fails the folder is put back, and the last run's left-alone and failed deals are kept in `drive-follow.json`. A no-unit place renames its building folder only while nothing else lives in it. If it cannot clean up after itself (a path that would not go back, a folder that would not be renamed back, or more than 1000 changes at once) it writes a `stopped` marker into `drive-follow.json` and every run does nothing and says why on `/health` until you delete the `stopped` key by hand. A rename cut off half-way (the PC stopped between renaming the folder and writing its paths) is one too: just before each rename the job notes it as `pending` in `drive-follow.json`, and a run that finds that note stops ("A rename was cut off"). A database outage in the middle of a rename is one of these: the paths cannot be put back, so the folder is left under its new name and the job stops. That is cautious by design: the folder and the database disagree until the rows the marker names (`stale`) are fixed. Before clearing the marker by hand, run `node helper/backfill.js check` and fix the rows it names, so the job does not restart on top of a disagreement. Turn it on only after the backfill is done. `node scripts/test-drive-follow.js` checks it.
- Development budgets (read-only, D113): the helper reads each linked pro-forma sheet every hour as
  Matt. Sign in once with `node helper/budget/sign-in.js <client.json>` (the "GVC Helper budget read"
  Desktop app client from Google Cloud); it saves `%USERPROFILE%\.gvc-helper\google-auth.json`. Restart
  the helper afterwards. If the sign-in expires, run the command again.
- The calendar (stage 10, read-only, D143): the helper reads the info@ calendars with `calendar.readonly`, and
  Claude decides which events are work; only work events go to `calendar_events`. Sign in once with
  `node helper/calendar/sign-in.js <client.json>` (as info@); it saves `google-calendar.json`. The job
  (`helper/calendar/job.js`) runs inside the runner's tick **once an hour** and **stops starting new work after 60 seconds**; what is left waits in
  `calendar-pending.json` (references only) for the next run, so a first full read takes many runs. Without `anthropicKey` it aborts ("No Anthropic key in the helper config"; /health
  shows it). It logs counts only, never titles. Files in the helper's home: `calendar-sync.json` (sync tokens, and
  the read and skip lists), `calendar-pending.json` (the queue), `calendar-seen.json` (Claude's verdicts, no titles)
  and `calendar-review.json` (the events Claude wasn't sure about, with titles; Matt's PC only). Matt's review list is
  read through `POST /calendar/review` and answered through `POST /calendar/review/answer`; both need the page's
  Supabase token in the body and answer only the active owner (403 otherwise). **Only the window is worked or stored:
  3 months back to 60 days ahead** (Matt, 2026-12-14). Rows outside it are deleted when the helper starts and once a day.
  A repeating meeting comes from Google as one event per date for decades: later dates wait in the queue (the log says
  "held for later") until they are within 60 days, and Claude is asked about a repeating meeting once, not once per date.
  An answer Claude can't give (declined, cut off) files the event on Matt's review list instead of being asked again.
  Every question to Claude goes through the helper's guard (`helper/usage.js`, below).
  To keep database traffic down, the stored rows are read when the helper starts, once a day and after a failed run,
  not on every run, and the places at most once an hour; Google is asked only for what changed (sync tokens). `node scripts/test-calendar-job.js`
  (with `test-calendar-read.js`, `test-calendar-classify.js` and `test-calendar-google.js`) checks it.
- Real DE recordings: `helper/fixtures/recorded/` (gitignored). The repo's tests use the
  made-up `helper/fixtures/synthetic/`.

## Stop or remove

Stop: `Stop-ScheduledTask "GVC Helper"`, then end the `node.exe` still on port 47610 (stopping the task alone can leave it
running). A node that is only killed, while the task still runs, is started again after a minute (`start-hidden.vbs`).
Start again: `Start-ScheduledTask "GVC Helper"`. Remove: `powershell -ExecutionPolicy Bypass -File install-task.ps1 -Uninstall`.

## Tests

`node scripts/run-tests.js` runs the tests that cover what changed (`--all` for every one; `CLAUDE.md`, "Running the tests").
By hand, `test-piece-build.js` lays out and draws real pages only with `BASE=http://localhost:8080`.

## The team website's daily update (`site/job.js`)

Each day at 7:30 on the PC's clock, once `framer.json` (Matt's two keys) and `site-on.json` (`{ "on": true }`, made by hand) are in the helper's home. To rest it, take
`site-on.json` away and restart the helper. The rules are in `.claude/rules/team-website.md`. Everything by hand runs from the repo folder:

- `node helper/site/job.js look`: what it would change, what is waiting in Framer, and the code for that exact list. Writes nothing.
- `node helper/site/job.js now`: the whole run. `--ok remove=10` says yes to that number, `--waiting <code>` to that list, `--staged <id>` to that version on the test address.
- **After an email that it stopped:** run `look`. If everything it names is right to go live, run `now` with the code it gives; if it is someone's unfinished work, wait for them.
- **To go back to an older version:** put it on the domain in Framer. The job sees that and stops until a person says yes.
- `site-run.json` and `site-seen.json` in the helper's home are its memory; leave them alone. Each run that changes something keeps the homes as they were in `exports\team-site`.

Tests: `node scripts/test-site-job.js`, `node scripts/test-site-plan.js`.

## Never more than 50 told at once (`helper/notices.js`, migration 0077)

Every write to Asana and every email to anyone but Matt is counted before it is sent. What counts, who waits and how to start it again:
`.claude/rules/fifty-stop.md`. The log says `notices:` with the job and the number, never a name. Scripts share the hour's count with the app, and each
says in plain words when it stops short: run it again in an hour, or after Matt presses **Start them again** on the Errors page.

## What costs money: the guard (`helper/usage.js`)

On 2026-12-12 the calendar job asked Claude about 25,000 questions in a day and a half and read its whole table every minute. The
Claude account ran out of credit and the database went over its monthly traffic allowance. Matt (2026-12-14): "never again".

- **Every paid question to Claude, from any job, goes through `usage.guard(ask, job)`.** All jobs together stop at
  **300 questions a day** (`CLAUDE_A_DAY`); the rest wait for tomorrow.
- **A "no" from Claude's side (any 4xx: no credit, a bad key) stops every job's questions until the next day.** Nothing
  asks again in a loop. (408, 409 and 429 pass: they end that run's questions only.) To lift a stop sooner, after adding
  credit, delete `usage.json` in the helper's home and restart the helper. Anything else that fails (Claude down, the network) stops that run's questions only.
- **Once a day the log gets one line**: `usage on <day>: N questions to Claude of 300 allowed (calendar a, folders b),
  about M database rows read`. `/health` (paired) shows today's count under `usage`. The count is in
  `usage.json` in the helper's home (counts only).
- **The Delray newsletter sign-ups: `mailerlite/newsletter.js`**, each day at 5:20, once `newsletter-on.json` (`{ "on": true }`, made by hand)
  is in the helper's home beside `fub.json` and `mailerlite.json`. Whoever ticked the newsletter box on a Delray site's form is added to MailerLite's
  "Delray Drip Campaign" list. At most 21 requests to Follow Up Boss (2 on a normal day) and 50 to MailerLite a run, both free, nothing retried. By hand:
  `node helper/mailerlite/newsletter.js look` (what the next run would do, counts only, adds nobody); `add <n>` (after a person has looked at a day with
  more than 10, 30 at most; `n` must be the number `look` gives); `leave <n>` (a flood of fake forms: the `n` new ones are never added).
  An address MailerLite refuses is tried again for three days, then left.
  **Stuck** means MailerLite took someone and doesn't show them: look them up in MailerLite by hand; they are not sent again unless they tick again 30 days later. The count
  clears once MailerLite shows them within 30 days of the form, or after 60 days. **If `newsletter-ticks.json` is lost or damaged** nobody is added: first take `newsletter-on.json` away, move the damaged one aside, make a
  new one holding `{}`, run `look`, and if it would add anyone MailerLite once deleted, `leave` them; put the switch back last. Test: `node scripts/test-newsletter.js`.
- **Follow Up Boss is read-only (`fub/read.js`).** The fence and its caps: `.claude/rules/follow-up-boss-and-newsletter.md`.
  The day's count is `fub-usage.json` and the key `fub.json` (`{ apiKey, system, systemKey }`, made by Matt), both in the
  helper's home. `node helper/fub/read.js hello` says whose key it is; `node scripts/test-fub-read.js` checks the fence.
- **When the API credit is out: `claude-via.json`** (`helper/claude-via.js`). A file in the helper's home,
  `{ "via": "cli", "until": "2026-12-31", "claudeADay": 150 }`, sends the folder guesses through the Claude Code signed in
  on this PC (Matt's GVC subscription) instead of the API key, lowers the daily limit to `claudeADay`, and rests the
  calendar job. On the `until` day it all goes back by itself. Adding or removing the file needs no restart. A "no" from
  Claude Code (not signed in, or the subscription's own limit) stops the day's questions like any other. Claude Code must be signed in with its stored login on this PC (`claude auth status`).
- **The rule for new work:** a job that calls a paid service, or reads a table that can grow past a few thousand rows,
  needs a cap in code and a cost estimate in its plan (questions a day, rows read a day) before it is built. A job that
  runs each minute never reads a whole table: it asks for what changed, or rests when there is nothing to do.
- The whole running app shares one sign-in to the database, renewed once for every job, and each program ends its own as it closes
  (`supabase.js`, `sign-out.js`). Stopped by force it can't, so each restart of the app leaves one open.
- One question every 15 seconds says whether anything is waiting (`look.js`, `helper_look()`, 0064); a new worker adds itself there and has no
  timer of its own. A table read again and again is read with `{ keep: true }` (`supabase.js`): only rows that changed are sent. Never use it for a
  backup, and restart the app after a migration that adds a column.
