---
paths:
  - "workspace/job/**"
  - "assets/js/job-page/**"
  - "assets/js/ws-collapse.js"
  - "assets/js/errors-fix.js"
  - "assets/css/errors-fix.css"
  - "assets/js/piece-*.js"
  - "assets/js/old-price.js"
  - "assets/css/old-price.css"
  - "helper/pieces.js"
  - "helper/piece-*.js"
  - "helper/pdf/**"
---

## A job's page: the short version first
`workspace/job/` says each thing once: a header (photo, price, size, who, and in one line what needs attention now), then cards. What a card leaves out is one click
away in the same place (`JP.fold` in `assets/js/job-page/fold.js` remembers what is open while the page is; `ws-collapse.js` folds whole cards). A listing opens on its stages,
Marketing and Facts; a development on its steps (late and next, `assets/js/job-page/build.js`), Units, Schedule by phase and Budget. An agent sees a development's set facts and its approved pieces, read-only. Everything else is a shut card whose header says its one figure.

**Photos across the top** of a computer's page: five, only where Drive is connected and last night's scan counted that many finished ones; anyone else sees one photo beside the name, as before. A piece that is
made shows as a picture in Marketing (a showsheet's own first page, drawn by `assets/vendor/pdfjs`, loaded only then); one not made yet is a plain row. A phone doesn't read Drive, so there it is an icon.
**The question card** (`ask-card.js`, a phone only) is the Errors page's own line for an exclusive ending or a closing past its day, with its own form and its own way to Asana (`errors-fix.js`). Only a person who can
answer it on the Errors page sees it, and "No, it ended" only opens the ways off the market, never a move forward. It writes nothing itself.

**Add a note** in the header opens the "Notes and changes" card at its box. A Copy link button copies inside the tap (an iPhone refuses a copy that starts after a wait) and itself reads Copied (`JP.drive.copy`, `folder.js`).
The Elliman button is hidden where it would only open "Page not found": the listing has the Errors line M44, or its address is in Elliman's old form (`/sales/detail/`). A development's home kept with its development is never asked for a Drive folder of its own.
The control in the stages card reads "Change the stage" from In Prep to List to In contract, and "Is everything done?" in Post-Closing. While moving forward is switched off it reads "Stop this listing" from In Prep to List and "Take it off the market" from Active (`stage-ask.js`).

## Making a job's pieces through the desktop helper
Make or Update on a job page's Marketing card (one row a piece, with when it was made; a click opens the row in place, with its Open, Copy link and the rest; the owner alone sees Make) queues a row in `piece_requests` (migration 0017). Matt's desktop
helper claims it, lays the piece out and saves the PDF into the job's Drive folder. The list of
pieces it can make is `helper/pieces.js`; the layout is `helper/piece-build.js` and `helper/pdf/lay.js`.
Nothing is rebuilt by itself.

**What a remake sends to Archive** (D124; Matt, 2026-12-31: "Keep it."): every older file at the top of that piece's folder, Illustrator files and pieces made by hand included, so only the current version stays.
The other piece sharing the folder (Just Listed / Just Sold, seller package / map) stays, and so does anything named like paperwork. One that couldn't be moved (open on a computer) shows on the piece's closed row
as "Old one not archived", with its name inside, and goes the next time. An agent isn't told. `helper/pdf/archive.js`; `node scripts/archive-check.js` lists what would move on the real folders and moves nothing.
**One folder for a sale and a rental**: a home with two open listings has one job folder. Then only the listing's own earlier pieces go to Archive, never the other's or a file nobody can place, and a rental's
new file says "rental" in its name (`sharedFolder` in `helper/piece.js`, asked each time; unreadable counts as shared). `scripts/test-piece-paths.js` tries every piece.

## What is half typed stays
Every save on a listing's page draws the page again, so a box that is open keeps its text in its own file, outside what is drawn (sellers, showings and their feedback, dates, the StreetEasy link, notes); only Save and Cancel let it go. A new box on this page does the same. If someone else changed the same box meanwhile, the page says what it says now and the person presses Save again to use theirs. One fact is edited at a time: a second one pressed keeps the first open. `scripts/test-job-page.js`, part 34.

### Update and Make say what happened where they were pressed (2026-12-29)
Under the page's own buttons (`#actMsg`, `askedHtml` in `kit.js`), for whoever may make pieces, on a phone too: being made, done, or "The showsheet wasn't updated", why,
and a link to the piece when the answer is given there. It stays until the piece is made. `scripts/test-job-page.js`, "phone: ...".

### Virtually staged photos (2026-12-27)
A photo prints "Virtually staged" where a person said so beside it in the piece's Photos (Brochure, Seller Package, Showsheet, both postcards), or where its file
name says "virtually staged" or "virtual staging" in full (`stagedByName`, 2026-12-29: a photo named that way had stopped an update; a saved No still wins, and a
name that says "not" or "before" asks). A folder name, or a vaguer file name, only raises the question (`stagedHint`), never the answer; while a photo that will
print is unanswered, the desktop app stops and says which one (`notReady`). The answer is kept with the piece, by the photo's path, so a new piece with photos needs the same: `GVC_PIECEJOB.askStaged`, `staged` in what it
stores and prints, and `.vs-img` / `.vs-cap`. The picture loses its bottom 12%, where a staging company's own label sits.

### The agents card, and the rent (2026-12-27)
The first agent is the point person sent to Asana. If someone else saves the agents meanwhile, `merged` (`assets/js/job-page/agents.js`) keeps both people's
changes and asks for a second look before saving. A rental with no rent of its own reads its price as the rent, only when it is small enough to be a month's
(`rentFrom`, `assets/js/job-facts.js`); a sale price never prints as a rent, nor a rent as a sale price (`node scripts/test-rent.js`).

A folder whose name in Drive ends in a space or a full stop ("Photos ", "1006 Pheasant Ln.") is read as "Photos" by the pages (`folderOf` in `assets/js/drive-web.js`), as Drive on a PC already does; two that differ only by that ending are read as one, with the files of both. Nothing in Drive is renamed (`node scripts/test-drive-web.js`). A JPEG, PNG or PDF saved in Google Drive with no ending is read with the one it should have (`ended`, the same file), unless a file beside it already has that name.

### Text that doesn't fit (2026-12-28)
A piece whose text runs out of room is still made, and says so where Make was pressed: the tool's bar, the listing page's message, and the piece's row ("Doesn't all fit"),
until it is made again. Each tool's own on-page warnings decide it (`cut` in its `job-mode.js`: Brochure, both postcards, Seller Package, Showsheet's features); `buildPayload` keeps the
answer with the PDF as `built_from.cut`, and `GVC_PIECEJOB.cutWords` is the wording. Someone who can't make pieces reads what is wrong, not how to fix it. The sign has no such warning.
The desktop app only passes it on, so a change here needs no restart.

## The files in the Folder card
`assets/js/job-page/files.js` lists the job's folder on its page: every folder starts shut, a folder opened shows its files newest first, 12 at a time, each with Open and Copy link, and a find box when there are more than 12. **What may be named is one rule, `showable` in `assets/js/drive-rules.js`, the same for every role**: pictures, films, PDFs and design files inside Photos, Floorplan, Showsheet, Brochure, Postcard, Signage or Video, never in an archive, old or raw folder, and never with a private word in the name (offer, invoice, CMA and so on). A PDF, which is what paperwork comes as, must also say in its name that it is a piece ("Floorplan v2") or give an address ("77W55 4C"); "Jane Doe.pdf" is only counted. Everything else is a count with "Open in Drive"; what a person can open there is Drive's own say. A name the rule misses is fixed there, with its case in `scripts/test-files-rule.js`. File names are never on a button (Matt, 2026-11-03): a screen reader hears them. The small pictures are Google's own copies, taken only from its picture host. Nothing here writes to Drive. `scripts/test-job-page.js`, part 36.

**Private is decided on the whole path, with the home's own address left out first.** Every reader of a listing's files asks `GVC_DRIVE_RULES.of(row)`, never the bare rules: the page (`files.js`, `folder.js`, `kit.js`, `photos.js`, `drive.js`), a tool opened from a job (`piece-mode.js`), Add files, and the desktop app (`helper/scan.js`, `piece.js`, `file-marks-run.js`, `pdf/lay.js`, `pdf/archive.js`). So "510 Deal Lake Dr floorplan.pdf" is a floorplan and "510 Deal Lake Dr deal sheet.pdf" is paperwork; a street of one listed word is left out only with its type ("12 Lease St", never "12 Lease"). A PDF whose name is an address and something else ("12 Elm St Bank Info.pdf") is only counted. A private file is never the newest piece (`folder-health.js`), a folder with a private word is counted and not named (`folderShown`), and what is refused below the top is counted on its folder (`held`, `heldDirs`). Stage words ("Under Contract", "For Lease Sign") are no paper only beside a closed list of words (`withoutStage`): one word that isn't on it, and the name is a paper's. In doubt, a name stays hidden. `node scripts/test-own-address.js`
Google lists only the shared drives a person is on. A job in one they aren't on says so, in every card that reads the folder, with who can add them (`driveAccess` in `assets/js/markets.js`, raised in `drive-web.js`); only a folder missing from a drive they can see is called moved or renamed.

**An agent has no Folder card and sees finished photos only** (`finished` in `photos.js`): Selects and Finals, or Edits when there are no Finals, never Raw, PS or Staged, and "Open folder" goes to that finished set (`photosDir` in `kit.js`), not to all of Photos. A photo whose name looks private (`privateName`) is not drawn anywhere on the page, for anyone. The counts beside a folder are of the files it lists; the words never say "read", and never show a backslash.

## Add files (2026-12-31)
**Add files** on the Folder card (`assets/js/job-page/add-files.js`; the owner, admins, marketing, and ops in their own markets: `markFiles` in `assets/js/who-sees.js`, `may_mark_files()` in the database) opens the right folder in Drive; the person puts the file there. Photos, plans and films need nothing more. For a showsheet, brochure, postcard or sign the page lists that one folder, newest arrival first (the day it came to Drive, not the day it was saved), and they tick the current version: nothing is ticked for them. **The page says every new name and every file that will move before Make current can be pressed.** That adds one `file_marks` row; the desktop app (`helper/file-marks-run.js`, `helper/file-marks.js`) gives those files the standard name and moves the rest to that folder's Archive. Files are told apart by their Drive id, never by name.
**What may be listed** is one rule, `held` in `assets/js/file-marks.js`, used by the page and the app: a name with a private word (deal, offer, contract, invoice) is only counted, never named, never moved; on a postcard, the other card's files stay where they are. The folder's names there must match `helper/pieces.js` (`node scripts/test-file-marks.js` holds them together).
An ask lasts an hour: after that the page says the office computer was off and the button works again (`told` in `add-files.js`, the same times as `file_marks_tidy`). One that fails opens the panel again on the same piece with its ticks. Names carry New York's day at the press (`asked_at`), so the page and the app always agree. The page sends the listing's name it showed (`file_marks.label`, 0104): corrected before anything moved, the ask is refused; part way, it's finished with the names it began with. Quiet for five minutes while working, the page says the office computer stopped partway and whoever asked can cancel; the app looks before each file, so it stops too. When a piece has a folder at the top and one in the old Marketing folder, the top one is used and the other is only mentioned.
The record it leaves has `output.via: 'added'` and no `built_from`, so its state is `added` (`GVC_STALE.added`): never "not made", never "out of date", and "Added 31 Dec by ..." on its row. Making a piece over it is allowed, and the row names the files that will move. While files are being sorted no piece and no fresh folder can be made for that listing, and the reverse. Tests: `test-file-marks*.js`, `test-file-filing.js`, `test-job-page.js` part 37, `test-drive-web.js`.

### What disagrees about a listing
"N facts disagree" on the Facts card counts every fact where Elliman or Asana has another value than the one shown (`GVC_FACTS.differing`, read through
`disagree` in `assets/js/job-page/facts.js`), and opens exactly those rows; the same value written another way is not a difference, and on a listing that is
over Asana's isn't counted. Only the people who may edit the facts see it. The Errors page's own lines stay under "To fix" in the Asana card, each with a link to
where it is put right, and are never repeated in the Facts card. `GVC_WS.ellimanPage(job)` is the one answer for a listing's page on Elliman (none once it is
gone from there); that page only shows the listing, so its link says "See it on Elliman", never "change it". Nothing is written to Elliman.
On a listing linked to Elliman its price, beds, baths and size follow Elliman (`GVC_FACTS.homeOf`), so the row and the Errors line (M3, M4) give the same instruction: change Asana to match,
and if Elliman is the wrong one, change it there first. Those two lines carry both links.

A home for sale and for rent at once has one task in Asana: when its Sale/Rent is the other deal, its Current Price is said as that deal's ("Asana has the rent, $29,995 a month") and is never counted or offered to be changed (`otherDeal`, as the Errors page's price line has it).

### Opening deal paperwork (Matt, 2026-12-31)
The folder card links to the paperwork folders at the top of the job's folder, and straight inside a deal's year folder ("2026 Sale"), on Google Drive for Matt and the ops manager of the listing's market (`mayOpenPaperwork`); everybody else keeps the grey line. The link is labelled by kind
(`GVC_DRIVE_RULES.paperKind`), never by the folder's name, which can hold a client's. The folder is not opened or listed by the page. Google Drive's own sharing is what lets anybody in. Loose paperwork files stay a count, and a paperwork folder inside Marketing or Photos gets no link.

## After a price change
At the top of a listing's Marketing card, one line says which pieces still show the old price or may (`old-price.js`, drawn by `job-page/old-price.js`). The owner, admin, ops and marketing see it; an agent doesn't. In Prep or Active only. Where the home's sale and rental share the folder (`shares`), a file that says it is the other deal's is left out, and a newer one that doesn't say whose it is never hides an old one.

- "Still the old price": the workspace made it, and its record holds another price. "Check these": made by hand and saved on or before the day of the change, or Google's date can't be trusted (it moves when anything about a file is touched, so last night's scan has to agree before a file is cleared).
- The day comes from the listing's own `changes` rows, for 90 days. With no row that ends at today's price, no day is claimed.
- A cut made in Asana on a listing linked to Elliman writes no row until Elliman has it. Until then the line only says the two have different prices (the stored line M3), never which one is behind.
- It makes and sends nothing. The owner's button goes to the piece's own row, where Update is; everyone else is told to ask Matt. No price and no file name is on it.

Only a finished piece counts as the newer one: nothing in the piece folder's Links, Design, Source, Photos or Old folder (only when the folder's whole name says so: "New Design" may hold the finished one; `inWorkFolder` in `drive-rules.js`, one rule for the Marketing rows, the Errors check, To make next and this line) and no picture further down. The nightly scan keeps no path, so it marks those (`work`, `under`) and says it does (`marks: 1`); from a scan without the marks the line says it can't tell.
- The Postcard folder holds other cards too: a Just Sold, Coming Soon, open house or In Contract card never stands for the Just Listed one. A newer card whose name doesn't say which it is leaves ours to be checked.

Tests: `test-old-price.js` and part 41 of `test-job-page.js`.
