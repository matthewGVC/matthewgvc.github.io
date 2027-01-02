---
paths:
  - "helper/pipeline.js"
  - "helper/dev-*.js"
  - "helper/de/**"
  - "workspace/new-dev/**"
  - "assets/js/dev-*.js"
  - "assets/js/pipeline-edit.js"
  - "assets/js/workspace-data.js"
---

## The pipeline
`helper/pipeline.js` reads Jonathan's Asana project, ND Pipeline, once a day at 04:30 (Asana's API is free; about 3 requests a day, and
`maxPages: 3` in code stops a read past 300 tasks; one run a New York day, kept in `pipeline-run.json`; `node helper/pipeline.js now`
runs one by hand) and stores one row per line in `dev_pipeline` (migration 0039): name, section, town, State, number of homes, company,
the target window and listing dates, and when Asana last touched it. Money fields, people's names, phone numbers, addresses and the free-text
notes are never kept: `helper/asana/allow.js` keeps six fields by their Asana gid and drops every other. Which development a line belongs to
is `LINKS` in `assets/js/dev-pipeline.js`, keyed by the task's gid (not its name), or, for a home whose own Asana task moved there, that listing's development, by the same gid; any other gid stays
unlinked, never matched by guess. A buyer's or a tenant's task (Deal Side) is never kept, unless Errors was told it is ours; a line that becomes one later loses its words here and is marked gone, and no change is sent to it. If the answers on Errors can't be read, the day's read stops rather than empty a line that is ours.
A day that has gone is late, never "next": on a paused, finished or archived development it is neither, and there only a step still ahead is next (`devJob` in `assets/js/workspace-data.js`, `ahead` in `assets/js/job-page/build.js`).
Nor is a step late once its Asana project was deleted (check M47): its dates are old, and the page says so. `GVC_DEVMS.canBeLate` (`assets/js/dev-milestones.js`) is the one answer; every screen and email asks it before it calls a step late. TJ's page is told by `site_board()` (`gone`, 0102).
A building with no number of units typed says how many are for sale, never of how many (`unitsNow` in the same file).
A building whose every listing here is a rental says "49 homes, 2 for rent" (`rentWord` there; `rental` in `helper/dev-overview.js` `unitsOf`), never how many are left: the homes with no listing may be rented, and we don't know.

Le Rêve keeps its accent wherever a person reads it. Its record, its Asana project and its folder say "Le Reve", and everything is matched by that, so the record isn't changed: `GVC_WORDS.named` (`assets/js/words.js`, `NAMES`)
spells it, `spelled` in `assets/js/property-library.js` runs it over the names a page reads, and `devJob` and `esc` in `helper/weekly/layout.js` do for the emails. A folder's path keeps its own spelling.
A form that saves a name it read asks for it as it is stored (`{ asStored: true }`), or the accent would go into the record. Another such name goes in `NAMES`, nowhere else.
A late step doesn't hide the one due in the next two weeks (`upcoming`, used by `comingUp`); marketing's Sunday email leaves that one out until Matt says what they hear.
A development with steps is never said to have none ("No phase set yet" is true either way): with no phase started, or every one reached done, its next or late step is drawn on its own (`lifeline` in `assets/js/new-dev-board.js`), and a phone says "overdue since" in words. An agent's row leaves out a step under a hidden company step too (`land` in `helper/dev-overview.js`, `devRows` in `who-sees.js`).
The New Dev board (a phone has its own list: `phone-and-photos.md`) groups by state and draws the lines in life order, with the pipeline's section word, and says when a line has gone stale
(`assets/js/dev-pipeline.js`; `node scripts/test-dev-pipeline.js`). An NJ or FL agent sees their own state's lines (`devStates` in
`assets/js/who-sees.js`). That read only reads. What a person changes from the board goes through `dev_asks` (below, and `roles-and-asana-moves.md`).
**Edit and Add to the pipeline** (`assets/js/pipeline-edit.js`, migration 0073): whoever may start a development there changes a line's section, est. listing date and number of homes, and adds a line, from New Dev. Only what was changed is sent, with what
the page had seen; a row changes only once Asana has it. Closed and Graveyard ask first. A line with no State has no Edit, and a name that is on the board already points to its line. So does one that nearly is (`near` in `assets/js/dev-asks.js`: Ave and Avenue, Le Rêve and Le Reve, one in Graveyard, a title that holds the other's words, such as the town with no comma). Neither does when both towns are known and differ: the same street in two towns is two places; the desktop app checks the same against Asana. A save the app was slow to make is followed for a day, so what became of it is always said. One that failed while the page was shut is said at the top when its line isn't in sight (a phone's other tab, a shut group, Closed or Graveyard). A development here with no line of its own can't be added as a line. A new house Elliman doesn't show counts as for sale, in contract or sold by its own stage (`own` in `helper/dev-overview.js`, added by `GVC_DEVMS.unitsNow`), each morning; a building's units stay Elliman's. The 4:30 read leaves a line changed from New Dev since it began. A line that is a listing's own task says its listing changes too. `node scripts/test-dev-edit.js`.

## A new development home shows once
One rule in `assets/js/workspace-data.js` decides where a home shows (D169). How many homes a house development has is its own `facts.homes`, written when it is started from the form (R12),
or for the older ones its line in `HOMES` (one with neither, like Casa Avenida, is untouched). A home folds into its development while its
listing is at Prep and its Asana task sits in TJ New Dev; from then on it is a listing (`ownListing`). Once every home is a listing the
development is `homesListed`: `onceEach` takes it off the Overview and the New Dev rows, and the board names it right after its state's rows
("Now a listing: ..."). An agent may not list a sold home, so a lot with one sold and one for sale stays a development for them until every home is sold or rented (`homesOver`), or it is set to
Finished. Another state's listed home shows to an ops manager on the Overview only: ask `S.inState(job)` for "my state's listings". The Sunday email's building-work line is
the one place a listed home's development still shows. On a two-home lot the pages link to each other (`lotHomes`). The completion date is the workspace's
own, else the certificate of occupancy Asana has open, marked "From Asana". `node scripts/run-tests.js test-homes-once.js` walks one made-up book as each person.
The office screens draw the same line (0080): `tv_board` sends a house development's homes (one still being built, or sold, by its name only), `assets/js/tv-reel.js` puts each that is a listing of its own in its stage, and the development leaves the screens' list while every one of its homes is a listing and one of them shows. A building's units are never on the screens. A new line in `HOMES` goes in `tv_board` too (a test compares them).

**A house lost and listed again** (`helper/asana/house-again.js`, run at each Asana read): a development opens the listing in `house_listing_id`. When that one is off the market, archived or gone from Asana, and one open listing of ours is the same
house (street, house number, sale or rental, town; a pitch isn't a listing yet) and already the development's, the development moves to it and the log says so. It never moves a link a person chose, or one whose maker isn't in the change log, and never picks between two: the new
listing's page and Errors ask instead (M29, "Is it the same home?"), and so they do when two listings of the house are open at once. A sold or rented house keeps its listing. `node scripts/run-tests.js test-house-again.js` checks it.

## A building's units on the Overview
A unit of a building (Casa Avenida, Le Rêve, Opus; never a house development's home) is a row of its own in the Overview's list, with the building's name on it. `buildJobs` marks it `unitOf` and, from the recorded last-seen day
on M44 (or M9, when the exclusive has ended too), `goneSince`: a unit Elliman has stopped showing sits under "Not on Elliman" and says since when, never under Active. Its own page and its development's units say the same (`droppedOn` and `stageShown` in `assets/js/workspace-data.js`), always from that recorded day. Next two weeks names the unit a showing is at. Its stage follows Elliman (`helper/dev-units.js`); it has no Asana task, so nothing here
moves it. The Overview's cards and counts, Resell, the TV and the Sunday emails leave units out; the Overview's line of showings that need feedback counts them. A unit relisted under a new Elliman number is seen by its newest one of the same kind, sale or rental (`unitSeenOf` in `helper/match-store.js`), and its line stays while Elliman can't be read. `node scripts/run-tests.js test-homes-once.js`.

## A home for sale and for rent at once
Asana keeps one task for it, a sale. When Elliman also lists it as a rental, the listing's page, the Overview, Resell and the search say "Also for rent" (D173). `alsoRent` in
`assets/js/workspace-data.js` is the one rule: our own open sale, and Elliman's rental tied to it, seen in the last 7 days and not marked "Not ours". In a deal, when Asana has
the home as For Rent, they say "The offer is on the rental" (or the contract), and Errors stops comparing the stage with Elliman's sale (D174, Matt 2026-12-22). The Elliman sync ties the rental to the sale (`helper/de/apply.js`); a link made by hand always stays.

## What a development's steps and units may say
A folder in South Street's drive proves a step happened, never when: a file's day is the day it was saved, so `helper/dev-ssdg.js` gives a done step no date, and a drawing, application or photo folder only "in progress",
with its newest file's day. The date comes from Asana, or by hand from the signed settlement statement (source `Settlement statement`, or `Signed contract`, no `auto`, so no pass changes it). A preliminary statement proves nothing.
The Units card says For rent, with /mo, for a rental. Elliman gives some leases as a total: `helper/de/normalize.js` keeps the monthly rent only (`node scripts/test-de-apply.js`).
The day we first read a listing or a unit is never the day anything happened to it: only a move from one stage to another dates a stage (`buildJobs` in `assets/js/workspace-data.js`, `unitsOf` in `helper/dev-overview.js`),
so a step Elliman only shows as done says done, with no day.
