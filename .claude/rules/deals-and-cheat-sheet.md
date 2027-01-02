---
paths:
  - "workspace/deals/**"
  - "workspace/cheat-sheet/**"
  - "workspace/building/**"
  - "tools/cheat-sheet/**"
  - "helper/deals/**"
  - "assets/js/deal-*.js"
  - "assets/js/deals-page.js"
  - "assets/js/track-*.js"
  - "assets/js/cheat-sheet.js"
  - "assets/js/building-page.js"
  - "assets/js/job-page/deal-link.js"
---

## The NYC Cheat Sheet and seller lines
`workspace/cheat-sheet/` is the read-only screen Cheat Sheet (John opens on it); `tools/cheat-sheet/` prints it.
Both draw from `assets/js/cheat-sheet.js`. An NYC deal's seller and seller's attorney live in their own table,
`deal_sellers` (migration 0031): personal sign-ins see them on screen, the shared sign-in never does, and they
are **never printed** or used anywhere else. `scripts/test-seller-readers.js` lists the only files allowed to read
them; don't add one without a reason.
The sheet is two halves, **The apartment** and **The building** (Building costs, Board and building rules, About the
building, Keys and management); a row is the building's when its field is a building fact (`GVC_FACTS.BUILDING_FACTS`,
which now includes bikes and waitlists) or one of the seven listing fields that describe the building. A building has a page
of its own, `workspace/building/?id=<building id>` (`assets/js/building-page.js`): read-only, one search away (Ctrl K and the
Cheat Sheet's own search find it; Ctrl K puts a building first only when the words are its own address), and never sellers, attorneys, buyers, prices or offers. It works only from the
listings `GVC_SEES.inList` leaves for that person, so an agent sees nothing from a closed listing, neither the Before list nor
a fact taken from one; `GVC_CHEAT.buildingRows` builds its facts.

A monthly cost the home should have (`GVC_FACTS.costsFor`: a co-op's or Condop's maintenance, a condo's common charges and taxes) that nobody has filled in reads
"Not known yet" on screen and is left off the print. An amount brought in as text ("$1,250/mo") is read as a number; $0 and "TBD" are not known; other words stay as written.

## Deal records
The team's private deal records (D153) live in two tables, `deal_records` and `deal_parties` (migration 0040): one row per deal
sheet, with its terms, price and dates, and the buyers, sellers, attorneys and agents on it. Only the owner, admins, ops and the
helper's account read them, and names never go in a list, a search or an export. Names print in one place only: the
transaction sheet a person prints from a deal's page (below).
**A deal that falls through** (migration 0065, Matt, 2026-12-28): when a listing of ours goes from Accepted offer or In contract back to Active, wherever the stage
was changed, the database marks its in-progress deal sheet (`fell_at`, and `fell_from`, the listing); the record is kept for good, in a last group **Fell through**, and is never matched to a later sale.
Back in a deal within 2 hours clears the mark; so does the one quiet button on the deal's page (`deal_back`), there while its tab still holds it. The import (run by hand) never changes a marked record and never takes the mark off: when its tab names buyers written any differently, or it has a contract signed after that day, it sets the record aside whole, still marked, and starts a new one; anything else is left alone. A mark taken off again is remembered (`fell_before`, 0069): if the tab then names buyers written any differently, that record is marked again and set aside too. It never guesses whether two names are one person (`newDeal` in `helper/deals/import.js`). A record, its people and its hash are one write (`save_deal_record`, 0066), refused whole for a marked or corrected record. Not marked: a rental, a purchase, a deal that ends
because the listing comes off the market, or any while another listing at that place is in a deal. `node scripts/test-fell-through-db.js` checks it.
One page shows them, read-only but for that button: `workspace/deals/` (footer link **Track record**; the deal sheets for `GVC_SEES` `readDeals`: the owner, admins and ops
managers; an ops manager reads their own markets only, on the page and in the database). It opens on the track record (next section);
`workspace/deals/?view=sheets` finds a deal sheet by address and holds no name or price;
the workbook keeps a sheet under "in progress" long after its deal closed or ended, so that page sorts those sheets (`statusOf` in
`assets/js/deal-sheet.js`; Matt, 2026-12-29) by a closing in the track record that names the sheet, else by what the home's own sale listing says now (never a pitch or a rental): **In progress** (offer accepted or in contract), **Not in a deal now**, **No listing matches**
(never a guess: no listing at its place, or two that disagree), and a closed home under the year it closed. A home's sheets that say the same thing share one row with a link to each, told
apart by the number at the end of its tab's name; the rest of a tab's name is a client's and is never drawn. When a listing or match can't be read, the sheets are under one
heading that claims nothing, and a date is worded as the sheet's own. Nothing is written: the workbook, its sheets and the records stay as they are. The blank form's tab (TEMPLATE) is not a deal and is left out;
`workspace/deals/?id=<record id>` is one deal laid out as the paper sheet (`assets/js/deals-page.js`; the labels and words are
`assets/js/deal-sheet.js`, held to the kept list by `node scripts/test-deal-sheet.js`). A listing's page has a quiet **Deal sheet** line at
the foot of **All dates** for the same people (`assets/js/job-page/deal-link.js`); another deal at the same place (`other` there: the other side, closed before the listing began, or dated 60 days after it closed) never sits there, only in the Deals card or in a small card, **Past deals here**. The gate comes before every read, nothing from the
tables goes into storage or the Ctrl K search, and nothing is exported. A deal's page has **Print the transaction sheet** for the same
people: one US Letter page for the deal's attorneys, printed through the browser (`sheetForPrint` in `assets/js/deal-sheet.js` decides every
line; the print styles are in `assets/css/deals.css`). An iPhone or iPad keeps its own page margins, so both this sheet and the printed Cheat Sheet have a smaller
size only their browsers use (`@supports (-webkit-touch-callout:none)`; measured from a real print preview, 2026-12-29); change the page's size and the tests' iPhone page must still be one page. The workspace keeps no copy and no log of a print. Because the page is sent outside
the team, a seller or purchaser prints by name only, nobody's cell or home number prints, and commission, referral, the asking price, the
listing's number and date and the team's progress dates never print: each term's `sent` flag in `TERMS` says so, and a new term needs one.
`scripts/test-deals-readers.js` lists the only files allowed to name the tables (the page and the listing line are the only two readers); don't add one without a reason. A person's Social
Security number, tax ID and account numbers are left out by design (Matt, 2026-12-18): their lines are not on the kept list
(`helper/deals/guard.js`), and the importer and the tables refuse their usual shapes. The import is run by hand,
`node helper/deals/import.js` (a dry run that shows counts only; `--apply` writes, after a fresh backup); `helper/README.md` has the steps.
Client names and prices stay in the database: none in the repo, a test, a commit message, a log or a doc.

## A buyer's or tenant's deal under way
The track record's "Our buyers' deals" and "Our tenants' deals" (not "under contract": one may be an accepted offer), and an agent's Overview ("Your buyers and tenants"), show each one's stage, days and
Asana task (`0083_client_deals.sql`, `assets/js/client-deals.js`, `client-deals-card.js`). **No client's name, price or note is in the rows, the answer or the page**, and the person who gets a row is
only ever the owner, an admin, ops in that market, or the deal's own agent: `client_deals()` decides, and nothing else reads them for an agent. The morning job writes the rows from Asana's own tasks
(never the listing's agents; two tasks are one deal only when they name the same people), so a change in Asana shows the next morning. Where Asana names nobody, the owner, admins and ops
**choose the agent** there: kept in `client_deal_agents`, laid over the row when it is read, shown with who chose and when. Asana wins once it names somebody, and a choice stops counting when the home
changes or another task joins. New Jersey's Asana project has no Point Person, so James chooses there. A save says what its page showed (`p_seen`, `*_chosen_agent_clash.sql`): when somebody else has changed it since, nothing is written, the page shows theirs and keeps what was picked, and a second Save uses it. Nothing goes to Asana and nobody is told. `node scripts/test-client-deals-db.js`,
`test-client-deals.js`, `test-closings.js`.

## The track record
`workspace/deals/` opens on every closed deal: a count and a total, by year, building, town or agent, for the same people as the deal
records (`readDeals`). Agents and marketing (`readTrack`) see it without prices: their page reads one database function, `team_track_record()`
(migration 0050), which has no price, day, deal under contract or deal sheet in its columns, so nothing is hidden by the page alone; never add one
of those to it. The rows are `deal_closings` (migration 0048), one per closed deal and per buyer's deal under contract, built whole by
`helper/deals/closings.js` from the team's sold list ("All Sold", imported by hand into `deal_sold_list`), Asana's listing tasks and the
deal sheets, and the New Jersey sales by TJ, Marli and James since July 2024 that only the MLS has (`helper/deals/mls-sales.js`, Matt, 2026-12-28; an agent's name
taken from there is marked `agents_from` 'mls', migration 0067), and rebuilt each morning at 4:45 (one run a New York day; it reads the database only, so it costs nothing, and stops past
3,000 rows). When it is unsure it holds a task and names its gid instead of counting a deal twice (also when the sold list has the home at the address or unit it had here before somebody put that right); the fix is made in Asana or in the sold
list, never in the table. A home sold and put back on the market on its old task keeps its old sale (`soldBefore` in `assets/js/asana-map.js`; two weeks tells a sale from a slip). Asana's own price is never used, and no price shows for a rental. The sums and words are
`assets/js/track-record.js`, where `UNCHECKED` holds the markets whose list nobody has confirmed. A new sold list:
`node helper/deals/closings.js --list "<workbook>"` is a dry run, `--apply` writes after a fresh backup. Tests: `node scripts/test-closings.js`, `node scripts/test-mls-sales.js`,
`node scripts/test-track-record.js`, `node scripts/test-deals-page.js`.
The page opens with every year folded (**Expand all** / **Collapse all**) and a map above the list; a place chosen on the map narrows the list, and a search clears it.
**Copy the addresses** copies the homes in view for a pitch, one a line, each once, with no price, date, agent or client (`addresses` in `track-record.js`; Ayuen listed about forty by hand for one, 2026-12-09); Map Studio reads that list as it is, and still reads the older four-line way (`oneLine` in `tools/map-studio/index.html`).
The map is our own drawing (`assets/js/track-map.js`, outlines in `assets/js/deal-map-data.js`, made by `scripts/destination-map/mkdealmap.py`): no map service is called.
Each address's point is looked up once by `helper/deals/points.js` (free: New York City's address service and the US Census; 700 a hand run, 25 a morning) and kept in
`deal_points` (migration 0056). Only a plain number and street, with its town and zip, is ever sent out, never a unit, a name or a price, and an address it can't be sure of is left
off the map and counted on the page, never guessed; one a person has since found in two sources is a row in `deal_address_fixes` (migration 0057, helper only; never in the repo). Pages read the points through `team_deal_points()` only. `node scripts/test-deal-points.js`.

**Our own purchases on it:** a sale on the record that is our own purchase of a property (the workspace says so, or ops or an admin answered "It's ours" on Errors) stays there and is counted, marked `our_purchase` by the morning's rebuild. A client's sale must never be marked, so only one that can be told is: it is the one sale within 14 days of the day the purchase was finished, at the address and town its task has now, and no task of ours is on it. That day is the task's Closing Date, else the day Asana's history says it moved to Complete; a purchase still under way, off the market, with no town, with a closing date long after it was finished, or moved to Complete at two different times has none. A sale on or after the day a seller's task of ours there first went under contract (or to Complete), or as near to that sale's own days, is the house, sold on; with no such day in Asana's history nothing there is marked. Two tasks for one purchase mark one row. Where a sale stands at that address and it can't be told, or the task's name can't be read, nothing is marked and the morning's log line counts it: put the name, closing date, town or unit right in Asana. `team_track_record()` doesn't give a marked row to an agent; everybody else has it. An answer shows there after the next 4:45 AM rebuild (the PC's time). Matt's View as an agent still shows the row, because the database answers him as the owner.
