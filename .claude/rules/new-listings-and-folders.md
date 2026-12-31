---
paths:
  - "workspace/add-place/**"
  - "helper/folder-make.js"
  - "helper/fresh-folder.js"
  - "helper/place-store.js"
  - "helper/start-*.js"
  - "helper/asana-write.js"
  - "helper/scan.js"
  - "helper/asana/link.js"
  - "helper/asana/homes.js"
  - "assets/js/folder-request.js"
  - "assets/js/drive-rules.js"
---

## Adding a property or building
A job with no folder gets **Make its folder** on its page; a building or property with no deal yet goes through
**Add a property/building** (`workspace/add-place/`, linked from Resell). Both, and the Errors page's **Folder would go
here** line (M35, from the nightly scan's decision-25 pass), add a `folder_requests` row (migration 0033). Only Matt, admins and
ops may ask (admins since migration 0055); Matt's desktop helper (`helper/folder-make.js`) makes the folder and its starter folders by the rule and
only ever makes folders, and its quiet Asana step is switched by `%USERPROFILE%\.gvc-helper\folder-asana.json` (the Drive Link fill is on). The listing's "Create New Folder in Teams Files" is ticked once its folder is made here, while ticking is on (`roles-and-asana-moves.md`).
**Start a listing** (R6) is built into the same page and on for New York since 2026-12-20, New Jersey and Florida since 2026-12-22: when the `sync_state` row `start-listing` is fresh and names a
market, `workspace/add-place/` becomes one form for a new listing there (address with the buildings or houses the workspace knows, unit, sale or
rental, point person), stops at a listing that already exists, and follows three lines (folder, Asana task, listing). The desktop app writes that
row from `%USERPROFILE%\.gvc-helper\start-listing.json` (`{"on":true,"markets":["NYC"]}`, made by hand; with no file it is off) and, only while the file is on for the
request's market, makes the folder, then one Asana task (`createListingTask` in `helper/asana-write.js`, ten a day, a count written before each call),
then asks the sync for that one task and links the folder to the listing it makes (`makeListing` and `finishTasks` in `helper/folder-make.js`; migration 0044,
applied). Asana stays the master of which listings exist: the page never writes a listing, and one request never makes two tasks. A stop after the create call
that cannot be told from a made task ("sending") is never asked again and the page draws no retry for it; a damaged daily-count file counts as the cap reached.
**Add a pitch** (migration 0072): **A pitch** is the third choice under What to add, wherever new listings start. It is the same `folder_requests` row with `pitch` true and, when known, `pitch_on`. The desktop app makes one task in Leads with the status Lead and the Pitch date (`buildCreate`), and the sync makes its page; two steps are shown, not three. No folder is made by it: the pitch's own page makes one, and where the home had a listing before, the sync links that listing's folder as it does for any lead. It counts in the same ten a day.
The choice is offered only while the row `start-pitch` in `sync_state` is fresh, which only an app that can make one writes; `"pitch": false` in `start-listing.json` holds it back. The words that differ by state are `pitchWords` in `markets.js`.
Just before any post, for a pitch or a listing, `openHere` reads Leads and In Prep to List live: a sure match of the same sort is taken instead of making a second, and one of the other sort, an unclear one, or a section of 100 open tasks or more stops it. That is also how a second try after no answer from Asana finds the first task. Nothing says a pitch was added until its task is confirmed and its page is there.
If Asana refuses the task over New York's Point Person (a 400 or 403, or the field is gone or no longer text), it is asked for once more without that field: the pitch or listing is still made once, the form names who was left out (`pointLeftOut`), and they are added on its page's Agents card, which sends them to Asana.
What was asked for in the last two days and isn't there yet (waiting, being made, or failed with nothing asked for that home since) is named at the top of the form, and opens to where it stands (`unfinished` in `folder-ask.js`). When the switch can't be read, the form says so instead of leaving the choice out.
**What people type** (`homeTyped` in `folder-request.js`): a pasted city, state and zip come off the address, and a unit may be a word (PH A, Townhouse, Ground Floor: `unitWord` in `address-aliases.js`, which the task's name is read by too). A unit the task's name would not give back (`readsBack`) is said before the press. Two different towns, one in the address and one in the Town box, are asked about on the page and refused by the desktop app (`townClash`). A town moves to the Town box only with its state or city after it, or right after a unit; anything else after the street (a neighborhood, a tower, a building's name) is named (`extra`) and asked about before a listing, a pitch, or a folder with a unit (`mixed`), never guessed to be a town. While it is there nothing is moved: no word typed is dropped without a word about it (`test-home-typed.js` holds that). The desktop app checks that the task's name reads back as the address (`nameReads`) before it makes a folder. In New York a borough other than Manhattan stays as the town; the Town box shows only then (`came` in the form), a town typed for another market is not used there, and the match for an earlier home there ignores it.
**A pitch that comes back**: a lost pitch whose task goes back to Leads in Asana, by hand or by Bring the pitch back on its page, is an open pitch again, and one won by mistake (still In Prep) goes back to a pitch the same way. One Matt archived stays archived, and adding it again says so. A row Asana archived is always a pitch that was lost or added by mistake (`lostPitch` in `places.js`), with or without a pitch date, and is never listed among past listings.
**One building, one folder.** In New York the unit goes in the building's own folder however the address is typed ("565 West End Avenue" goes in `565 WEA`): `sameBuilding` in `assets/js/place-folder.js`, asked by the desktop app (`planPlace` in `helper/folder-where.js`) and by the form's path. Two folders for one building, or one that may be another building, stop and ask; the night's scan never makes one there by itself; a building with no folder gets one under the name typed. A new street shorthand is one row in `SHORT` in `assets/js/address-aliases.js`.

**One home, however it is typed.** A unit typed in the address (`1 Test St #4A`, `Apt 4A`, `- 4A`) is read as the unit and moves to the Unit box; a last word that only may be one (`12B`) is asked about, and nothing starts until it is answered; two joined homes (`18/19E`) are kept as `18-19E`. The page and the desktop app read it by one rule (`readings` in `assets/js/folder-request.js`; `sameHome` in `helper/fresh-folder.js`), and a refusal names the listing already here and links to it. Still let through: a home sold or taken off before, a sale and a rental at once, House 1 and House 2, the same address in another town.

The page is always called "Add a property/building". With the file off it asks for a folder only; with it on for the market, the page is the new form and the steps above run, and **What to add** there still offers **Just a folder** (a building, or a home with no listing yet). A row gone quiet for 15 minutes closes the new form and the page says new listings are paused. A property that already has a listing gets a calm answer, "This property already exists", with **Open** and, where it may, **Start a fresh folder**; under View as nothing is sent. In **New Jersey and Florida** (R11)
a new listing always says its town (`townMatters` in `markets.js`): it goes to Asana's City/Hood (the page says so when Asana's list lacks it), changes the folder only for a New Jersey sale, and
keeps one street and number in two towns apart. Their Asana projects have no Point Person field (`pointPerson` in `markets.js`), so the form offers everyone on the roster there and the person chosen is saved as the new listing's agent instead, and agents changed there later stay in the workspace. The two towns are kept apart in the form, the desktop app and the sync's own match (`townsAgree` in `helper/asana/link.js`: two homes only when Asana named both towns, `asanaTown`, never a town Elliman or a person gave). A new listing takes an old one's place, and with it the folder, only when both have a town and it is the same one; with a blank on either side it gets a place of its own (`placeOfTown` in `helper/place-store.js`). Two homes that would share a folder, a folder with files that no listing is linked to while another town has a home at the address, and a development's own house (`devAt` in `helper/asana/homes.js`), are stops in words. An ops
manager may ask only in their own markets (`GVC_SEES.can(who, 'folders', market)`; `may_ask_folder_for`, migrations 0052 and 0055); the owner and admins in every market. `node helper/start-prove.js <project gid> [NJ|FL]` proves the creator on a private
Asana project of Matt's (the gid on the command line only, never in the repo). The words and rules both ends share are in `assets/js/folder-request.js`.
**A fresh folder for a home that comes back** (R7, D166): the new listing gets a clean year folder inside the home's own one, `5A/2026 listing` or
`5A/2026 rental` (then `2026 listing 2`), and the old files stay where they are. Start a listing does it whenever the home already has a folder; a listing already
here and in Prep gets it from **Start a fresh folder** (its Folder card, or under the form's stop; the owner, admins and ops), a `folder_requests` row with `fresh_folder`
(migration 0049). The names are `LISTING_FOLDER` in `assets/js/drive-rules.js`, exact case (a hand-made "2026 Sale" is something else), and an old listing
never reads a newer one's year folder. `scan.fresh` on the listing remembers when it began and the link to the folder before it: a step ticked or a piece made
before then does not count ("Not in this folder yet", "Not made yet"), and the page links **Earlier files**. Which folder is a home's is decided once, in `helper/fresh-folder.js`; a doubtful one is a
stop in words. A closed listing's facts are never copied onto a new one: the Facts card lists them, each with **Use it**.
`node helper/scan.js --would-go` shows what the scan would ask for and changes nothing. Details: `helper/README.md`.
