---
paths:
  - "assets/js/who-sees.js"
  - "assets/js/stage-moves.js"
  - "assets/js/markets.js"
  - "assets/js/asana-fix.js"
  - "assets/js/errors-fix.js"
  - "assets/js/tool-gate.js"
  - "assets/js/job-page/stage-ask.js"
  - "assets/js/job-page/dates-ask.js"
  - "helper/asana-write.js"
  - "helper/*-prove.js"
  - "helper/stage-look.js"
  - "supabase/**"
  - "workspace/site/**"
---

## Sign-in, roles and Asana
**The sign-in box** (`askSignIn` in `assets/js/property-library.js`) has one button, Sign in with Google; the team has no passwords, so the password form waits behind a quiet link. The office TV passes `{ password: true }` and gets only the form.
Google is told to offer GVC accounts (`hd`), and shows its list of accounts after a sign-out. When Google is closed or refuses, the page keeps its own address and the box opens again, saying so once.
The test listing (1 Test St - 1A) is in no list, count or search but the owner's (`inList` in `assets/js/who-sees.js`); its own link still opens.

Everyone signs in with Google on their GVC email (`invites`, migration 0020; roles owner, admin,
marketing, ops, team). A fact changed on a job page also goes to that listing's Asana task through
the desktop helper (`helper/asana-write.js`, migration 0021); the agents only in New York. Making pieces is the owner's alone; folders are the owner's, admins' and ops'.
Errors lines are claimed and fixed by the owner, admins and marketing; an ops manager does the same on listings in their own markets, never a
development's own line (`can_fix_error(owner_table, owner_id)`, migration 0043). A listing's page has a quiet link in the header of its stages card (headed by the stage it is in; **All dates** opens the dates), for the owner, admins and that market's ops manager, wherever its market is switched on (`assets/js/job-page/stage-ask.js`, moves in `assets/js/stage-moves.js`). Its words follow the stage and it makes three moves: **Take it off the market** (a listing in Prep or Active; it asks why once: we lost it, the seller withdrew it, off the market for now), **Bring it back** (an Off market listing back to In Prep to List or Active) and **The deal fell through** (**Application fell through** for a rental; a listing in Accepted offer or In contract goes back to Active). Each asks the database (`ask_stage`) to have Asana told, and each is one move of the task into one Asana section; Asana's own rules do the rest (the Listing Status, and a checklist with its emails when a listing enters In Prep to List). What they do in each market is `asana` in `assets/js/markets.js` (`asanaAdds`, `startWords`): a move to Active or the Graveyard adds nothing anywhere; In Prep to List adds a checklist in New York and New Jersey only, and only while the Exclusive Date is empty and it isn't a New Development. Every sentence about a checklist or an email asks there. The desktop app never writes the Listing Status, and keeps the reason itself in `properties.asana` (`offWhy`, `offWhyAt`, and `offFrom`, the stage it left), written before the move; `GVC_WS.offReason` reads the stored word first.
A move asked for more than 10 minutes ago and not sent says so on the page, for a day. A listing with no Asana task has no control and one line saying who links it. From In Prep the words are about stopping or putting on hold, never the market it was not on (`prep` in `stage-ask.js`'s `WORDS`).
The two loud moves, Bring it back and the deal or application that fell through, put a listing back in front of the team, so they are drawn only while the market's own row in `sync_state` (`stage-write` for New York, `stage-write-nj`, `stage-write-fl`) says `on+back` (the take-off needs `on` or `on+back`), only for an Off market listing whose task sits in Asana's Graveyard or a listing in a deal stage, never for a completed task, and not again while the same move is waiting or was done in the last ten minutes. Where a person may use the control but it is not drawn, a quiet line says to move it in Asana. The reasons a failed change shows are `STAGE_SAY` in `helper/asana-write.js`. Asana stays the master of stage. All three are on for New York since 2026-12-20 (the word is `on+back`); `helper/back-prove.js` was the one proof run before `on+back` was set (`helper/README.md`), and it showed Asana building about twenty subtasks for a listing entering In Prep to List.
**New Jersey and Florida** (R11, migration 0052) have the same three moves, turned on by market in `stage-write.json`, `{"on":true,"back":true,"markets":{"NJ":{"on":true,"back":true},"FL":{"on":true,"back":true}}}`: all three are on in both since 2026-12-22. There, a house still being built (its task in TJ New Dev, or in no section yet)
gets no control, and one line says to move it to In Prep to List in Asana when it's ready; a listing whose task is also in ND Pipeline (`PIPELINE_HELD` in `stage-moves.js`, and `dev_pipeline` in the database) is held unless `"pipeline":true` is in the file (it is, since 2026-12-22), and its page then says so in one line. A development drawn as one house has the stages card, with its house's
stages and dates, once the house is no longer being built (`oneHouseStages` in `markets.js`; not in New York); its header then says the house's stage first and "Development:" before the development's own. `node helper/stage-look.js <NJ|FL>` or `<task gid> [watch]` looks at Asana and can only read.
**We're getting it ready to relist** (R11b, migration 0053; on for New York since 2026-12-22): a fourth reason on an Active listing's sheet, where `"prep":["NYC"]` in `stage-write.json` names the market (row `stage-write-prep`, `on:NYC`, beside the market's own); the four then carry a small line each.
It moves the task back to In Prep to List (`to-prep` in `stage-moves.js`, from Active only) and keeps no reason. Asana adds a second checklist when the Exclusive Date is blank, so a blank one stops it: the page says to fill it in first (`GVC_MARKETS.relistReady`), and the desktop app reads the task
itself just before the move. "Nobody is emailed" is said of it only in a market whose `quietPrep` (`assets/js/markets.js`) is true: none until a move there was watched, inboxes too. `relistAt` in `properties.asana` marks a listing the workspace sent back, so the Errors stage line waits 14 days and then asks for Elliman to be changed (`match-check.js` M1). `helper/prep-prove.js` is the proof; it passed on 2026-12-22.
In every market a stage move is refused when the task isn't in that market's own listings project.
**Change the dates** (R9, D171; on for New York since 2026-12-22, New Jersey and Florida since 2026-12-24): under **All dates** on a listing's page (`assets/js/job-page/dates-ask.js`) and as **Fix it here** on the Errors lines about a date, the zip or the Elliman link (`assets/js/errors-fix.js`), the owner, admins and an ops manager in their own markets put a listing's six dates right without opening Asana. Each asks the database (`ask_fix`, migration 0051); the desktop app (`writeFixRow` in `helper/asana-write.js`) reads the task, writes once only if Asana still holds what the person saw, and never overwrites something newer: the page then says what Asana has. What each field may be, what each line offers and every sentence are `assets/js/asana-fix.js`; add or change one there. Asana stays the master of the dates. Drawn only while the `sync_state` row `fix-write` names the listing's market, which the app writes from `%USERPROFILE%\.gvc-helper\fix-write.json` (made by hand; all three markets, and New Jersey's and Florida's Asana have no AO Date, so nothing there asks for one); 60 a day. `helper/fix-prove.js` is the proof on the test listing; it passed on 2026-12-22. The zip, lot size and agents are compared the same way, and a send that failed says so in one plain sentence.
An ops manager edits facts and agents only on listings in their own markets (`GVC_SEES` `mayEdit(job)`; `save_job` says the same).
Who sees what is `assets/js/who-sees.js` (`GVC_SEES`): every page asks it, never a role test of its own; each workspace page
has a `data-page` key the shell gates on. Every tool loads `supabase-config.js` then `tool-gate.js` first in its head
(`check-tools.js` checks it). The shared password was switched off on 2026-12-14 (the read-only `shared` role remains, no one can sign in with it), and the office TV login reads only `tv_board`.
A builder's site lead (role `site`, migration 0041, TJ for the New Jersey builds) is a stranger to every table in the database (`is_member()` is false for him) and reads only `site_board()`, a New Jersey development's schedule tasks with money-worded ones left out, and his own row through `my_member()`; his one page is `workspace/site/`, and only an outside address may be invited with that role.

## The database keeps the same rules (migration 0058, live 2026-12-23)
What a page hides or refuses, the database refuses too. **When a page starts changing a new column** on `properties`, `dev_projects`, `asana_tasks` or `de_listings`,
add it to that role's list in `guard_member_writes()` in a new migration, or the save is refused for everyone but the owner ("You can't change this from here.").
**A new table that hangs from a listing** needs the "agents read their own" rule. An agent reads only live listings in their own markets, open pitches and developments, and what
hangs from those. Photo files are written by the owner and the desktop app only. `node scripts/test-locks-db.js` checks it; the way back is `supabase/undo/0058_undo.sql`.
