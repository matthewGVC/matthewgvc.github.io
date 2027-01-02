---
paths:
  - "workspace/match/**"
  - "assets/js/match-*.js"
  - "assets/js/asana-fix.js"
  - "assets/js/errors-fix.js"
  - "helper/zip-fill.js"
  - "helper/asana/**"
  - "helper/asana-sync.js"
---

## Zips in Asana
One script fills a blank Zip in Asana, `helper/zip-fill.js`, run by hand and quietly (its header and `helper/README.md` have the steps; `node scripts/test-zip-fill.js`). The name fix and the
backfill's plan never fill one. `exports\zip-fill-written.json` lists every zip ever sent, so one a person clears stays cleared: never delete it.
An open listing whose Zip is still blank has the Errors line **No zip code** (M43), fixed there by the box in Fix it here or in Asana. The box starts with Elliman's zip, or
blank when Elliman, a zip typed here and the home's other listings don't all say the same: the line then says what each has.

## The Errors page
`workspace/match/index.html` is one list: each listing on the left, and beside it a short sentence for what is wrong with one button that fixes it. Everything else about a line (its full
sentence, who, since when, I'm on it, Dismiss, Ignore) is behind its More button, which slides up on a phone; from 721 to 1,100 pixels the address stands over its sentences instead of beside them. A link to paste is a **Copy link** button on the line. The short sentences are `brief` in `assets/js/asana-fix.js`; a line with none shows its own words. Developments, tasks no
listing is linked to and roster differences are cards of their own below. An open listing Elliman's site has stopped showing has the line **Gone from Elliman** (M44, `match-check.js`), and its own page and the lists say "Last seen on Elliman".

A home whose Asana task sits in TJ New Dev with no Listing Status (M10) has one button, **Set it to TJ New Dev** (`listingStatus` in `assets/js/asana-fix.js`; migration 0068). It is the only status the workspace writes on a task that is already there, only into a blank, only
alone, and only while the task is in that very section: Asana moves a task to the section its status names, and a section can bring a checklist and emails. `helper/status-prove.js` is the proof, on the test listing.

A dismissed line has a way back: **Undo** in the bar at the foot of the screen (it stays until the next thing is done, never on a timer), and the folded **Dismissed** card, which lists only the lines
that person could dismiss, drawn by the same rows and states as the list. Both read the row again, take that one key out of `match.dismissed` and save under the version check, so nobody's change is
overwritten; a line fixed since isn't put back, and it says so. A dismissal is found by its key, never by its words. An ops manager's covers other states' developments too, as their list does (Matt, 2026-12-14).

Every line's own words say what is wrong, what to do and where ("... Change the Original Price in Asana to ..."), say "listing" and never "job", and never print a link: the link to copy is
`values.paste`, for the field in `values.field`. Claims and dismissals go by a line's key and values, so changing its words is safe and changing its values brings a dismissed line back.

**Asana doesn't match its source** (M45) is for what a check against signed papers or the public record found wrong in Asana. Its rows are in `source_findings` (migration 0061), added by hand after such a
check, one for a listing's field: what Asana held then (`had`), what the paper says, what to put. The line shows only while Asana still holds `had`, so it goes by itself once Asana is changed, and it emails nobody.
Asana is never written. Wrong closing dates are kept off it.

**Sections renamed in Asana.** A development's schedule section with no usual name is hidden from agents and is one line, M46. A listing whose section the workspace doesn't know is M48; above all TJ New Dev, which is matched by those words (`/TJ New Dev/i`) in the pages, the desktop app and the database, so a house being built would otherwise show as a listing of its own. The fix for both is the usual name in Asana.

**Asana project gone** (M47) is for a live development whose linked Asana project was deleted (404) or isn't shared with Matt any more (403). Asana has to say so at two reads, 15 minutes apart or more (the first is kept in `overview.projectLost`). It is Matt's line, it stands alone (no late or open steps beside it), and a deleted
project's open steps stop counting as late on the board. It goes at the first read that opens the project again, or when another is linked or the development isn't a live one any more. Any other failure to read a project (Asana down) says nothing about it.

## What is not an error, and what the red number counts (2026-12-28)
The red number beside Errors, and the phone's "To fix in Errors", count only what that person can put right (`errorToFix` in `assets/js/who-sees.js`): a line that is Matt's own counts for Matt alone, and a
development's own line never counts for an ops manager. The owner's counts everything. The page still lists every line a person may see and says whose the rest are. Our test listing (1 Test St - 1A) counts for nobody and has a card of its own.

Left off on purpose, each with its reason in `match-check.js`: a Sold or Rented listing whose Listing Status is Complete, ticked or not (M28; Post-Closing keeps its line); a Lead's name (M30) and a Lead with no street number on the
unlinked list, until it is a listing; "tick it off" for a piece once there is a deal (M8); "still Live at Elliman" for one Elliman has stopped showing (M1); a home Elliman shows as Rented or Sold (M2).
An ended exclusive that has also left Elliman is one line, M9, which says both (`values.lastSeen`). A development's own folder is never offered as the folder of one of its houses (M18).

## When Asana is tidied
Deleting, merging or moving a task in Asana never loses or doubles a listing (D167). A task missing from the 03:00 read is asked about by itself
(`helper/asana/ask.js`, free, at most 60 questions a night and 40 for the pipeline), and its listing is marked gone only when Asana says it is deleted or out of
the listings; its cached line is then set aside (section "Gone from Asana"). A task with "[Duplicate]" in its name, or one for a home `LINKS` in
`assets/js/dev-pipeline.js` names with a lot, never makes a listing. The Errors line for a deleted task has **Link its new task**. A listing a person relinks to another task of the same home keeps its dates, agents
and checklist until the new task has its own. The app never moves a listing to another task by itself. `node scripts/test-asana-cleanup.js` checks it.

## Unlink from Elliman
A listing tied to the wrong Elliman listing has **Unlink from Elliman** in the Relink Elliman picker (`untie` in `assets/js/match-link.js`). It clears what came from that
listing and remembers the pair in `core.notDe`, so no sync ties the two again (`untied` in `helper/de/apply.js`, and `helper/dev-units.js`). A listing given another Asana task is read at the
next half-hourly sync (`relinked` in `helper/asana-sync.js`, 20 at most).

**A buyer's or a tenant's task is never a listing** (0091). Its name can carry a client's, and a listing is read by marketing and its market's agents. So:
- A street alone makes no listing of a Buy Side task. One at a development's lot or house we haven't listed, beside a task that is or was in TJ New Dev, or itself once there (`maybeOurs` in `asana-map.js`), is asked about on Errors, by our own street and never by the task's name, to the owner, admins and ops (their own markets) only: **It's ours** (pressed twice: it becomes a listing the whole team sees, named as in Asana) or **A client's**, with Undo until the next update. A finished purchase is asked about too, since the track record waits for the answer: one press says it's ours, and it never becomes a listing. It is a client's, and not asked about, when our own side of the deal is in Asana for the same home, house and apartment included (`boughtFromUs`): both open, or closing within 60 days of each other. When only buyers' tasks say the street, the line gives no address, says why it asks, and has the task's Asana link beside the answers. The answers are in `buy_side_answers`, written only through `answer_buy_side()`; the next half-hourly read takes a task answered ours (`relinked`). The track record follows the answer too (`helper/deals/closings.js`): it calls a purchase ours only when the workspace has it as ours or somebody said so, and otherwise doesn't join its task ("not said yet" in the log). What is on the sold list stays on the record either way.
- A listing or pitch held by one (linked by hand, or its Deal Side changed or emptied since) takes nothing from it (`theirTask` in `apply.js`): no name, stage, facts or snapshot. Errors says so, by the listing (not a sold, rented or archived one, and not for a pitch), until Deal Side is put right. Nothing is sent to that task from the listing either (`no_writes_to_buyers`): a move, date, price, comment or new person is refused, and a saved fact stays in the workspace. Our own purchase (`side: 'buy'`) goes on reading its own task: 401 Brown St.
- A read that comes back without the Deal Side field at all (renamed or removed in Asana) freezes nothing: the listing follows, and only a changed name waits.
- Link Asana offers only tasks on our side, and `guard_buyer_links()` refuses any other from every signed-in person, the owner too. The desktop app is let through: it has just read the task and has the rule above.
Checked by `test-buyer-tasks-db.js`, and sections of `test-asana-cleanup.js` and `test-workspace.js`.

**Client names and the sync's record**: marketing can read a run's record, and a buyer's or tenant's task can carry a client's name. The unlinked list and the two "development not sure" notes name only our own side's tasks. A buyer's or tenant's task of a home we know is said by our own home and the task's number; any other by its number, with no town read from its name. Such a task keeps its listing line, and its Deal Side, when it is also in a loose-task project or the Social Media one, and is never a development's loose task (`otherSide` in `apply.js`, `deals` in `posts.js`). In a development's own project it is none of its steps, nor is the work under it (`buyers`, `clients`): its stored line says only "Asana task" and its number. With no listing line, its own Deal Side keeps it from being a social post or a development's loose task too (`side` on what those reads keep). When our own purchase's task is renamed it is logged as a rename, without the old or the new name (nor the old one once a task's side is put right: `wasTheirs` on the snapshot), and the M30 line doesn't say the name. Our own purchase's task is a Buy Side one too, so it is no step either: its closing date is what fills "Land closed".

**Land closed from a Buy Side task** (`landOf` in `asana-map.js`): only a Buy Side task at the development's own address with no unit or house in its name (a lot is fine), closed before the building work began (Groundbreaking or the certificate of occupancy, a person's word before Asana's) and before a house we built there (it has been in TJ New Dev) was in contract; of several, the earliest. Anything else can be a client buying the finished home. Not caught: a buyer of a finished house with no start of work, no history in TJ New Dev and no earlier land task; correct "Land closed" on the development's page. The other way round, a house in contract before its land closed leaves the land out: set it by hand.
