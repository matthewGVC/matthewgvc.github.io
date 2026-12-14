# The helper makes pieces from a job (design note, 2026-10-29; checked against the code 2026-12-13; folders updated 2026-11-19)

Overturns D89 (the open sheet is filled in the browser and one press there saves it) and D91 (the
helper writes the showsheet PDF into the linked folder; without the helper the print dialog still marks it made).

## What the helper does
- Works through a queue of piece requests (table `piece_requests`, migration 0017), oldest first:
  every 15 seconds, and at once when the workspace on the same desktop pokes it.
- For each request it reads the job, the piece's saved wording, crops and layout, and the job folder
  on G:\ itself (Photos, Floorplan and the piece folders; paperwork is never opened).
- It opens the piece's own page in its hidden browser, which lays the piece exactly as it does when
  opened from the job, then prints it with the existing drawing code, so the PDF is unchanged.
- It saves the PDF into the job folder under the existing rules: the piece's own folder at the job's top
  (`Showsheet\`, made when first needed), or `Marketing\<piece>\` where only that old folder exists
  (flat standard, 11-16, `docs/folder-standard.md`); never overwriting; its own older
  file and every other older file at that folder's top to `Archive\` (D124), except a file of the other
  piece that shares the folder (the Just Listed and Just Sold postcards share `Postcard\`; the seller
  package and the map share `Pitch\`: each keeps its own current file); records the piece as made, logs "<piece> made · Helper, asked by <name>", and
  marks the request done, or failed with a plain reason.
- It refuses a job whose folder path holds a paperwork folder (Offers, Contracts...), but a town or street
  named Deal is a place, as in the Drive scan (`backfill/snapshot.js`), and the file name keeps the full address.
- Pieces: Showsheet, Brochure, both Postcards, Seller Package, Signage. The map stays in Map Studio.

## What the workspace does
- Job page, Marketing materials card (`assets/js/job-page/kit.js`): one click per piece. Not made shows
  **Make**, out of date shows **Update**; the header's "Update n out-of-date pieces" (or "Update showsheet")
  queues them all. The button only shows when the job has a Drive folder linked; the remaining editor link
  is for the map only (Map Studio). The row then says waiting, making, made, or why it couldn't. Only the owner
  may ask (0019 let owner, admin and marketing; 0034 narrowed it to the owner), from any device.
  **Edit** opens the piece itself.
- Piece page: Save sheet as before. **Make PDF** saves, then asks the helper; it is greyed out with
  the reason when the helper would certainly refuse (no Drive folder linked). On Matt's desktop the
  page reads photos through the browser's Drive when it is connected, otherwise through the helper. Print is a plain
  print and never marks a piece made.
- A job change the piece doesn't print no longer blocks saving.

## When the helper is offline
Requests wait ("Waiting for the helper on Matt's desktop, asked 3:12 pm"). When it starts, the
helper works through them, each from the job as it is then. Asking again joins the waiting request.

## How a rebuild is triggered
Only by a person: Make, Update, the header's Update button, or Make PDF. A changed fact makes a piece
out of date; it never rebuilds by itself.
