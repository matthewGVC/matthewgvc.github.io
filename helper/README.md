# GVC helper

A small program that runs on Matt's desktop PC and does the jobs a browser can't
(`docs/workspace-plan.md` §4): it reads Douglas Elliman's team page for listing statuses,
it saves finished PDFs straight into Drive folders, it makes a job's pieces on request, and it
runs the daily jobs below. The workspace reaches it at `http://127.0.0.1:47610`. It answers only
the live workspace's address (and the local preview at `http://localhost:8080`), and only from a
browser that has been paired with it once (`GET /health` excepted). Its routes are listed at the
top of `helper/routes.js`.

## Daily jobs (`schedule.js`, `runner.js`)

DE sync 7:00, Drive folder scan 2:00 (listings, and each linked development's folder into
`dev_projects.scan`, 0023), Supabase backup 2:30 (all tables, to `exports/supabase-nightly-<date>/`,
newest 14 kept). With `asanaToken`: the Asana read every 30 minutes, a full read at 3:00, People at
3:15, the team's fact edits written to Asana each minute (below), and the one-minute sync (below). With the Google sign-in: the
development budgets every hour. With the Gmail sign-in: the Sunday email at 18:00. A slot missed while the PC was off runs when the helper starts. They and the piece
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
from the database: For Monday (an agenda by rules), the numbers, closing soon, new developments,
what changed this week, marketing. `--send` emails it now. The helper sends it itself on Sundays
at 18:00, from Matt's Google account (helper@ is only the helper's database login, not a mailbox;
`mailFrom` in the config names another account), once its Gmail sign-in is saved:
`node helper/mail/sign-in.js`, signed in as Matt, allowing "Send email" only (token in
`google-mail.json` in the helper's home). It goes to `weeklyTo` in the config, Matt alone by default.
Tests: `node scripts/test-weekly-report.js`.

## Pieces made from a job (migration 0017)

Make / Rebuild on a job page (from any device) adds a row to `piece_requests`. The helper
(`piece-build.js`) checks every 15 seconds, and at once when a paired browser here calls
`POST /pieces/run`: it claims the oldest waiting request, reads the job and the piece's record,
reads the job folder itself (only what the workspace may read: Floorplan, Photos, Marketing,
their older names and the details .docx, `READABLE` in `assets/js/drive-rules.js`; never paperwork), opens the
piece's own page in its hidden browser to lay it out (`pdf/lay.js`), draws it (`pdf/render.js`),
writes it into the folder (never overwriting; its own older file to `Archive\`) and records it
with `save_piece_build`. A request it can't make is marked failed with the reason, which the job
page shows. While the helper is off, requests wait. `POST /job-tree` and `POST /job-file` let a
piece page on this PC read its photos through the helper. Run migration 0017 before starting this
code (until then the helper waits quietly). Pages are loaded from `siteBase` (the live site), so
the matching site code must be on `main`.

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

- Settings (`config.json`: `asanaToken`, `helperEmail`, `helperPassword`, `anthropicKey`, `asanaNameFix`, `nameFixSkip`), pairing code, caches:
  `%USERPROFILE%\.gvc-helper\` (never in this repo). Not under
  AppData: Windows gives the Claude desktop app its own private copy of AppData.
- Log: `%USERPROFILE%\.gvc-helper\helper.log`.
- DE dry-run reports: `exports/de-dry-run-<date>.md` (gitignored).
- Asana writes (D77 lifted 11-03, migration 0021): a fact changed on a job page is queued in
  `asana_writes`; `asana-write.js` writes it to the listing's Asana field each minute, only the
  fields in its list, and marks it done or failed.
- The Asana name fix (stage 2, decision 12; `asana-name-fix.js`): **off** until the config says
  `"asanaNameFix": true`. When on, the same one-minute job renames up to 20 tasks a run to the
  naming rule, fills an empty `📍 City/Hood` (the name's town, else the job's hood or town) and an empty `📍 Zip`
  (from the job) as part of a rename only, never over a filled field, and adds one comment
  saying so; each rename is a `changes` row (source Helper). A name the rule isn't sure of is never
  touched (Errors M30); gids in `nameFixSkip` are ones Matt said no to. It stays off by default:
  Matt turns it on only after reading the dry run below. Read first:
  `node helper/asana-name-fix.js --dry-run [--out <dir>]` writes `exports/asana-name-fix-<date>.md`
  (renames, names left for Matt, what the workspace will show) and writes nothing else.
  Nothing else in the helper changes Asana (`scripts/test-asana-allow.js` and
  `scripts/test-asana-write.js` check it).
- Asana reads: `node helper/asana-sync.js --plan` writes the first link plan,
  `exports/asana-link-plan-<date>.md`, for Matt to tick; `--apply-plan <that file>` makes the jobs;
  `--write` is one sync after that. Needs `asanaToken` in the helper's config. Each sync puts every deal it
  makes on its place (`place-store.js`), and fills the place of a linked row that has none. Every
  List-Side Lead appears as a deal at the Pitch stage (a lost one, Graveyard, archives; back in Asana,
  it comes back); a Lead with no street number is listed as not linked on every run instead. A new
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
- Places (migration 0025): `place-store.js` finds the place a deal is on or makes it (the sync and the
  backfill share it). `node helper/places-backfill.js` writes the one-time plan,
  `exports/places-backfill-<date>.md` and `.json`, and changes nothing; `--apply <that .json>` applies it and
  skips what is already done. `--out <folder>` points the plan at the main checkout's `exports\`.
  `node scripts/test-places-backfill.js` checks both.
- Drive follows an Asana rename (`drive-follow.js`, off by default): with `driveFollowsNames: true` in the config, a `driveFollow` job each minute renames a deal's Drive folder in place when its task was renamed (a `changes` row `label` or `asana name` newer than the last run, kept in `%USERPROFILE%\.gvc-helper\drive-follow.json`; a first run starts from now). It only renames in place; a different building or town, a target that already exists, paperwork in the name, South Street Development Docs, a path off the deal's drive and a single-house build are left alone (the Errors page's Folder name line shows them). `drive_folder` (properties, pitches and development rows) and a `changes` row follow; if the database update fails the folder is put back, and the last run's left-alone and failed deals are kept in `drive-follow.json`. A no-unit place renames its building folder only while nothing else lives in it. If it cannot clean up after itself (a path that would not go back, a folder that would not be renamed back, or more than 1000 changes at once) it writes `stopped` into `drive-follow.json` and every run does nothing and says why on `/health` until you delete the `stopped` key by hand; run `node helper/backfill.js check` first and fix the rows it names. Turn it on only after the backfill is done. `node scripts/test-drive-follow.js` checks it.
- Development budgets (read-only, D113): the helper reads each linked pro-forma sheet every hour as
  Matt. Sign in once with `node helper/budget/sign-in.js <client.json>` (the "GVC Helper budget read"
  Desktop app client from Google Cloud); it saves `%USERPROFILE%\.gvc-helper\google-auth.json`. Restart
  the helper afterwards. If the sign-in expires, run the command again.
- Real DE recordings: `helper/fixtures/recorded/` (gitignored). The repo's tests use the
  made-up `helper/fixtures/synthetic/`.

## Stop or remove

Stop: end the `node.exe` running `helper\server.js` in Task Manager (it comes back at the
next log on). Remove: `powershell -ExecutionPolicy Bypass -File install-task.ps1 -Uninstall`.

## Tests

`node scripts/test-helper-server.js`, `node scripts/test-de-sync.js`, `node scripts/test-pdf-name.js`, `node scripts/test-de-apply.js`,
`node scripts/test-dev-units.js`,
`node scripts/test-asana-allow.js`, `node scripts/test-asana-sync.js`, `node scripts/test-asana-events.js`, `node scripts/test-budget.js`,
`node scripts/test-asana-map.js`, `node scripts/test-asana-posts.js`, `node scripts/test-helper-db.js`,
`node scripts/test-name-flow.js`, `node scripts/test-asana-name-fix.js`, `node scripts/test-asana-write.js`,
`node scripts/test-places-backfill.js`, `node scripts/test-pdf-render.js`, `node scripts/test-scan.js`, `node scripts/test-seed.js`,
`node scripts/test-piece-build.js` (with `BASE=http://localhost:8080` it also lays out and draws real pages).
