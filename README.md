# matthewgvc.github.io

GVC Workspace — the GVC Team's (Douglas Elliman) production workspace: every listing and new
development with its facts, milestones and pieces, and the tools that make those pieces.

Static site, no build step. GSAP via CDN on the tool pages that animate.

## Local preview

    python -m http.server 8080
    # open http://localhost:8080 (it opens the workspace)

## Workspace

`/` forwards to `workspace/`. Its menu: **Overview** (every job's stage and milestones), **Resell**
(listings, rentals and pitches), **New Dev** (developments), **Calendar** (`workspace/calendar/`: showings,
open houses and other work dates, read from the team's Google calendars, read-only), **Cheat Sheet**
(`workspace/cheat-sheet/`, NYC only: the read-only screen version of the printed sheet),
**Errors** (where Drive, Asana and Elliman disagree, `workspace/match/`) and **Tools** (`workspace/tools/`,
the list of the tools below, all but Map Studio, which opens from a job). Two pages sit outside the menu:
the office TV board (`workspace/tv/`, below) and the Guide (`workspace/guide/`, "How we name and file",
linked from the footer). A job's own page is `workspace/job/?listing=` / `?pitch=` / `?dev=`.
Everyone signs in with Google on their GVC email (`invites`, migration 0020; roles owner, admin, marketing,
ops, team); the team's old shared password was switched off on 2026-12-14 (its read-only role remains, but no one can sign in with it). Who sees what is one file,
`assets/js/who-sees.js` (agents their own state's live deals, ops their state(s), every state's developments; Tools,
Make and the syncs Matt's alone; every tool opens only for Matt's sign-in, `assets/js/tool-gate.js`, except the printed
Cheat Sheet). Each office's TV opens `workspace/tv/?NYC` (or NJ, FL) on its own login, which reads only `tv_board`: a reel of full-screen
slides (the counts, each stage, its deals with their Elliman cover photo, developments, the next two weeks). `assets/js/tv-reel.js`
sets the order, `assets/js/tv.js` draws it; one read every 10 minutes, none while the tab is hidden.
The desktop helper in `helper/`
(see its README) syncs Elliman and Asana, writes the team's fact edits back to Asana, and writes PDFs into the
job's Drive folder.

**Pieces made from a job** (Showsheet, Brochure, Postcards, Seller Package, Signage): the helper makes
them. Make / Update on a job page's Marketing materials card (any device; the owner only, Matt 2026-12-11), the card's "Update n out-of-date pieces", or Make PDF on the piece's own page add a row to
`piece_requests` (migration 0017); the helper
reads the job folder itself, lays the piece out with the piece's own page (`assets/js/piece-mode.js`
plus each tool's `job-mode.js` adapter) and saves it into the folder. Requests wait while the helper is
off. Tests: `scripts/test-piece-build.js`, `test-piece-page.js`, `test-sheet-page.js`, `test-job-page.js`.

**The Marketing materials tiles (stage 9, decision 60):** the card is one small tile per piece, never more than four
across (`assets/js/job-page/kit.js`, styles in `workspace/job/index.html`). A tile's name opens its file; its other
buttons (Open, Copy Drive link, and for the owner Make / Update and Edit) sit behind the three-dots button, which is a
disclosure menu (Esc or a click outside closes it); at 600px and below the buttons are a row under the tile instead.
Everyone else sees the status, Open and Copy Drive link. Tests: `scripts/test-job-page.js`.

**Property folders (stage 9, migration 0033):** a property's Drive folder is made by the rule (`assets/js/naming.js`,
`place-folder.js`, `markets.js`), by the desktop helper, from a row in `folder_requests`. Only the owner, admins and ops (and the
helper itself) may ask (`assets/js/folder-request.js`); making pieces stays the owner's alone. Three ways in: **Make its
folder** on a job page with no folder, **Add a property/building** (`workspace/add-place/`: a building or property with
no deal yet; market, address, unit, town, Sale or Rental, with the path shown before Make it), and the Errors page's
**Folder would go here** line (M35, below). The helper only ever makes folders (never renames, moves or deletes) and says
why when it refuses. Its rules, switch and tests are in `helper/README.md`.

**Folder would go here (decision 25):** the nightly scan works out, for each deal in Prep to In contract with no folder
and none found, where the standard would put one (`scan.wouldGo`, `helper/folder-where.js`). Errors shows it as M35
(it takes M6's place for those deals) with a **Make it** button for the owner, admins and ops. When the answer is certain the
scan asks for the folder itself. `node helper/scan.js --would-go` lists what it would ask for today and changes nothing.

**The launch cleanup counter (decision 61):** `node helper/launch-cleanup.js [--out <dir>] [--no-sheet]` counts, for
every live listing, which of its six made pieces were made before 2026 or have fallen behind. Read only: a CSV in
`exports\` and a new Sheet in Matt's Drive; nothing goes to the database, the shared Drive or Asana. Test:
`scripts/test-launch-cleanup.js`.

**Archiving a job:** a listing's or development's page has Archive / Restore in its header (owner
only; the first click asks "Confirm archive?"). A listing archives by its stage; a development by
`dev_projects.archived_at` (migration 0018). Archived jobs leave the overview, the lists and the error
count until "Show archived" is ticked.

**One row per place:** the Overview and Resell show one row per place (`assets/js/places.js`
`group`), not per deal: a sale and a rental on one unit are one row with a chip for each, opening the
sale, and the meta line counts its past deals (a lost pitch, never listed, is none). A place shows when any of its deals passes the filters
(so "Only my jobs" keeps it for an agent on the rental); a place whose deals are all archived shows
only with "Show archived", on its newest deal. A Lead is a deal at stage Pitch and lists as a pitch.
Our own purchases (`properties.side` 'buy') stay off the lists and the weekly email, and raise no
Link folder, DE match or archive task (only Relink folder, when its folder link breaks). A row's error count adds up its live deals'.
The Overview is one line per place, grouped by stage (an agent's own deals first), each with its one next date (`GVC_WS.keyDate`), under a
Coming up card of late closings and the next two weeks (`GVC_WS.comingUp`). Tests: `scripts/test-workspace-data.js`, `test-workspace.js`.

**Deals card:** a job's page shows a Deals card under its facts when its place has more than one deal
(`assets/js/job-page/deals.js`): live deals as links (a sale's rental is one click away), past deals as
rows that open to year, type, sold price and dates (a lost pitch reads Pitch). A sold price is
Elliman's `core.closePrice`, never Asana's. Tests: `scripts/test-places.js`, `test-job-page.js`.

**Development addresses:** `assets/js/dev-addresses.js` lists the street each development's
units are listed at on DE, so the Errors page treats those DE listings as the development's units
(add a development there when its units go on DE). After each good DE read the helper makes each
such unit with no Asana task a deal in its development (`helper/dev-units.js`), and the
development's Units card opens it.

**The team roster:** Asana's 👋 People project is the master. `assets/js/roster.js` and
`assets/js/bios.js` follow it (the helper's `asana-sync.js --people` copies it into `asana_people`).

## Deploy

Push to `main`. GitHub Pages serves the repo root.

## Scripts

Python: `pip install -r scripts/requirements.txt` (the floorplan scripts in `scripts/floorplan/`, film grain, and PyMuPDF for `baseline.js`'s page pictures and the floorplan skill's PDF checks).
Node: plain `node`, except the scripts that open pages, which need Playwright (`cd scripts && npm install`
once) and the site served on :8080. Every check exits non-zero on a failure.

- `scripts/test-*.js` — one test per shared module or page (`test-job-facts.js`, `test-match-check.js`,
  `test-piece-build.js`, `test-listing.js`…); run the ones for what you changed
- `check-tools.js` — every tool against the house conventions (head, fonts, SRI, panel, labels, listed on
  the Tools page, test lists); `node scripts/check-tools.js <slug>` for one
- `make-faces.py` — the small headshots the screens show (`assets/agents/small/`), from the full ones; `test-faces.js` checks them
- `verify-local.js` — load every page on localhost:8080 and fail on console errors, uncaught errors, SRI
  blocks, missing files, missing chrome or sideways scroll; worth running before a publish
- `interact-local.js` — click through every editor control on every tool (sections, buttons, dropdowns,
  checkboxes, sliders, awkward text), print each to PDF, and fail on any error.
  `node scripts/interact-local.js brochure` runs one tool. A tool's own "text runs past the page"
  warning is listed, not failed
- `dnd-local.js` — drag photos around the brochure, Seller Package, NYC pitch, buyer package and showsheet with real
  mouse events, and fail if a photo ever shows in two places
- `baseline.js` — print the reference pages of showsheet, brochure, seller-package, buyer-package, postcard,
  agent-info, destination-guide and nj-footprint to `exports/baseline/<date>/`;
  `node scripts/baseline.js --compare <date>` fails if any of those moved (it does not cover signage,
  nyc-pitch or cheat-sheet)
- `make-floorplan.js` — draw a job's floorplan from its `Floorplan\Design\plan.json` (the
  `making-gvc-floorplans` skill)
- `helper/launch-cleanup.js` (the launch cleanup counter, above) and `helper/scan.js --would-go` (what decision 25 would ask for today)
- `job-folders.js` — check or build a job's Drive folder against the standard in `assets/js/drive-rules.js`: pieces flat at the job folder's top (`<job>\Showsheet\`, no `Marketing\` layer) and `Photos\1 Raw` to `6 Selects`
- `test-backfill-*.js`, `test-drive-follow.js` — the one-time folder, name and path backfill (`helper/backfill.js`: plan, run, undo, check) and Drive following an Asana rename (see `helper/README.md`)
- `make-png.js` — regenerate the monogram favicons
- `sync_todo.py` — the SQL that mirrors `docs/todo.md` onto the live To-do page
- `test-naming.js` — the naming rule (`assets/js/naming.js`) against a snapshot of the real Asana names; set
  `GVC_NAMES_DIR` to the folder holding the snapshot (the main checkout's `exports` folder), or it prints `skipped`
- `test-name-flow.js`, `test-asana-events.js`, `test-asana-name-fix.js` — Asana's name reaching the workspace,
  the one-minute events sync, and the name fix (see `helper/README.md`)

## Names and sync

A listing's name in Asana is its name here. `assets/js/naming.js` is the one naming rule (`200 E57 - 17A`);
a name it isn't sure of is never changed and shows on the Errors page as the check "Name rule" (M30).
The address and unit on a job's Facts card are read-only for a deal with an Asana task (they are changed in Asana); an Elliman-only unit or a library row still edits. The header says "Synced N min ago",
from the helper's one-minute check of Asana (migration 0026). `helper/asana-name-fix.js` can tidy names in
Asana itself; it is off until Matt turns it on (see `helper/README.md`).
Tests: `scripts/test-naming.js`, `test-name-flow.js`, `test-asana-events.js`, `test-asana-name-fix.js`, `test-job-page.js`.

## Showsheet tool

`tools/showsheet/` is a listing-showsheet generator (drop a `.docx`, photo, and
floorplan → print-ready A5 or US Letter). The page is `index.html` (markup) with
`showsheet.css` and eight scripts loaded in order: `state.js`, `sheet.js` (draws both sides),
`fit.js` (autofit and the size controls), `form.js`, `photos.js`, `panel.js`, `print.js` and
`piece.js` (library, job mode, `__render`, test hooks); what it reads
out of a listing — the Word document and the money fields — is `listing.js`, kept
apart so `scripts/test-listing.js` can run it without a browser. Its editor panel
uses the builders' shared `assets/css/builder.css`; photo and floorplan handling is
`assets/js/images.js`, shared with the Brochure; its logos are files in
`assets/logos/sheet/`, read once at startup and placed inline. Opened from a job
(`?listing=<slug>`) it runs on the shared piece mode; `job-mode.js` is only the sheet's adapter.

A sample listing lives in `tools/showsheet/sample/` (555 W59th PHC — `listing.docx`,
`hero.jpg`, `floorplan.jpg`); open "Listing files" and drop those three onto the tool
to see a fully populated sheet. There is no button that loads them for you (an older
one was retired). Needs the site served over http (fetch can't read `file://`
siblings).

## Destination Guide tool

`tools/destination-guide/` builds a sourced, print-ready US Letter regional
guide. Its first complete dataset is Monmouth County. Guide facts, POIs, map
coordinates, team picks, and source URLs live in `guide-data.js`; the page
renderer and editor are separate so research can be corrected without touching
the layouts. The preview supports live cover/welcome edits, session-only image
replacement, an optional Team Favorites page, JSON handoff, and Print / Save
PDF.

## NJ Footprint tool

`tools/nj-footprint/` is a two-page, print-ready US Letter sheet — where the team
sells in New Jersey, with counts and dollar volume. It has no editor panel: the
sheet draws itself from `transactions.js` (one row per sale), and `footprint.js`
does the arithmetic. The rows are the team's 106 closed NJ sales from the MLS (TJ, James
and Marli). The front page is NJ by county and the back is a Monmouth + Ocean
town-by-town map; `?view=towns` gives a no-figures version. After replacing rows, run
`node scripts/test-nj-footprint.js`.

## Signage tool

`tools/signage/` makes the team's For Sale sign (24 x 30 in: up to two agents and a QR, as the sign files
in GVC - Marketing > GVC - For Sale Sign) and the Open House arrow sign (24.4 x 18.4 in, left or right).
Standalone the choices are kept in `localStorage`; opened from a job it makes the For Sale sign with the
job's agents and listing QR and saves through the helper (Slice 6). Tests: `scripts/test-pdf-render.js`.

## Listing Cheat Sheet tool
`tools/cheat-sheet/?listing=<slug>`, opened from the screen Cheat Sheet (`workspace/cheat-sheet/`), which a New York listing's Cheat Sheet button opens: one Letter
page for the agents (team only) with the listing's money, board and building rules, building, keys and
management, drawn live from the job's facts (`assets/js/job-facts.js`, the `rules`, `money` and `building`
groups; first filled from Ayuen's Notion on 11-04). Nothing is saved. Checked by `verify-local.js` and `interact-local.js`.

## Postcards tool

`tools/postcard/` makes a two-sided 6 x 9 in Just Sold or For Sale postcard, at
Vistaprint's 9.21 x 6.21 in bleed size or at trim size. Everything is typed or dropped in
(photos are not saved; the words are, in `localStorage`); agents come from the roster.
The back keeps its lower right clear for the mail house. Tested by `node scripts/interact-local.js postcard`.

## Brochure tool

`tools/brochure/` builds a property brochure, printed at 8.5 x 11 or 5.5 x 8.5 in (toggle under the
preview). Photos are dragged onto the pages; the panel has the gallery layout and crops, the property
facts, floor plans (two per page) and up to two agents. The property bar at the top of the panel saves
the facts and the brochure, photos included, to the shared property library (signed in) and loads
them back. Opened from a job (`?listing=<slug>`), `job-mode.js` fills it from the job instead.
Print / Save PDF prints it.
The page is `index.html` (markup), `brochure.css`, and seven scripts loaded in order: `state.js`,
`gallery.js` (photo placement and gallery edits), `pages.js` (one renderer per page), `fit.js` (redraw
and overflow), `photos.js`, `panel.js` (panel wiring, paper size) and `piece.js` (library, job, `__render`).
`type-sample.html` is a type and colour specimen to design against, not linked from the site.

## Seller Package tool

`tools/seller-package/` builds an 8.5 x 11 listing presentation and CMA: a classic or guide page
design, a per-agent version, the property, the client and cover, comparable sales, the listing
strategy, professional videos, client testimonials and up to two agents. It saves and loads through the
same property bar as the Brochure. Opened from a job (`?listing=<slug>` or `?pitch=<slug>`),
`job-mode.js` takes the subject, comps, agents and photos from the job. The Market panel's New Jersey / New
York switch follows the property's State field and sets the market-specific Marketing Plan rows and
the Videos page prose; it is usually right untouched. Print / Save PDF prints it.
The page is `index.html` (markup), `seller-package.css`, and five scripts loaded in order:
`content.js` (state and fixed copy), `photos.js`, `pages.js` (one builder per page), `panel.js`
(drawing and the side panel) and `piece.js` (`window.__piece` and `__render`).
The team's fixed copy (plan rows, review library, social QR rows, films and their prose) lives in
`assets/js/seller-copy.js`, shared with the NYC Pitch.

## NYC Pitch tool

`tools/nyc-pitch/` builds the team's standard New York listing proposal, modelled on the
250 West 94th Street deck (Aug 2026): cover, About Our Team, About Marketing, Client Testimonials,
a Past Sales divider and the past-sales map, the Comparable Building Sales and Comparable Neighborhood
Sales dividers, Professional Videos, Marketing Plan, Our Digital Reach and the closing page, with a
blank monogram back behind every page so it prints two-sided. Drop the cover photo first; drop a
Map Studio export for the map; drag any photo onto a divider or the Digital Reach photo to replace
the team's own (`assets/img/nyc/`). It is standalone for now: no job or property-library wiring.
It reuses the Seller Package's structure and its fixed copy (`assets/js/seller-copy.js`); the
company, studio, plan and video pages are copied from the Seller Package, so change both.
Files: `index.html`, `nyc-pitch.css`, `content.js`, `photos.js`, `pages.js`, `panel.js`.

## Buyer Package tool

`tools/buyer-package/` builds the 8.5 x 11 buyer packet: the process, the costs and the questions to
ask, for New Jersey, New York City or Florida. The panel picks a per-agent version, the page design,
the cover market and title, photos, which pages show, the New Jersey offer and negotiation text and up
to two agents. Nothing is saved: the page asks before you leave with changes, and Print / Save PDF is
the output. The copy lives in `guide-data.js`.

## Agent Crib Sheets tool

`tools/agent-info/` prints the agent's own crib sheets: "Don't Forget to Ask", "FAQ's" and a draft
Buyer Cheat Sheet (marked Check, not for use until reviewed). Pick the market (NJ, NYC, FL) and the
pages; there is nothing to type and nothing is saved, but the page asks before you leave once a choice has changed. The copy comes from
`tools/buyer-package/guide-data.js` through `assets/js/agent-pages.js`.

## Retired pages

The Properties, CMA and New Development tools were removed on 2026-12-14. Properties is the workspace's Resell list (every
listing is a job now), the CMA is the Seller Package, and developments live on the workspace's New Dev page.

## Floorplan Converter tool

`tools/floorplan/` turns a CubiCasa floorplan SVG into a GVC-branded SVG: navy palette, Nunito Sans
labels, CubiCasa footers and dimension arrows removed, named layers, ready for Illustrator. Drop the
SVG, compare Converted and Original, then download `<name>_gvc.svg`. It runs in the browser
(`floorplan.js`); nothing is uploaded or saved.

## Watermark tool

`tools/watermark/` (also linked from a job's Photos card) adds a Virtually Staged or Virtually Renovated label to listing photos. Drop photos
or a folder, pick the label, the corner and the size (50 to 200%), then Download saves each photo as
`<name>-virtually-staged` (or `-virtually-renovated`), as JPG or PNG to match. It runs in the browser;
nothing is uploaded or saved, and the page asks before you leave with photos loaded.

## Map Studio tool

`tools/map-studio/` (opened from a job's Seller Package row; it has no place on the Tools page) places numbered pins for a list of addresses on a 3D Mapbox map, with a legend,
and exports a PNG (`gvc-3d-property-map.png`) at a chosen shape. It needs a Mapbox access token, typed
into the page. Opened from a job (`?pitch=<slug>` or `?listing=<slug>`), `job-mode.js` maps the job and
its comps, remembers the token on that computer, and the owner can save the map to the job through the
helper. The page asks before you leave with unexported changes.

## Feet & Inches Calculator tool

`tools/calculator/` adds or subtracts measurements in feet and inches and shows the total as feet and
inches, total inches and decimal feet. Nothing is saved.

## Office Screens tool

`tools/office-screens/` previews the looping motion pieces for the office TVs, each in landscape and
portrait, drawn live by `screens.js`. There is a Pause / Play button. The finished 4K videos are not on
the site.

## Docs

- Working docs live in `docs/`, local only (`docs/` is gitignored, so they do not ship with a clone):
  `status.md` (start here), `overhaul-plan.md` (the current work), `todo.md`, `workspace-plan.md` (how it
  works and the decisions register, D1–D141), `job-facts.md`, `folder-standard.md`, and `archive/` for
  superseded docs. The one exception is `docs/piece-helper-design.md`, which the code cites and git keeps.
- In git: this file, `CLAUDE.md`, `helper/README.md`, `supabase/README.md` and the skills in `.claude/skills/`.

## To-do tool

`tools/todo/` is Matt's to-do list (only Matt's sign-in reads or writes it, migration 0008; internal, not indexed). It mirrors `docs/todo.md` via `python scripts/sync_todo.py` (see the script). Rows live in the Supabase `todos` table (migration `0003_todos.sql`). Tested by `node scripts/interact-local.js todo`.
