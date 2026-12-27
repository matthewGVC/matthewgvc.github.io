---
name: operating-the-showsheet-generator
description: Use when asked to make, remake or rebuild a job's showsheet in the GVC Workspace repo (matthewgvc.github.io) by operating the Showsheet Generator from the job - filling its wording and facts, picking photos, asking the helper for the PDF, fixing the Drive link and, on Matt's OK, ticking "Create Show Sheet" in Asana. Also for the Errors page's M8 showsheet lines and any showsheet made before 2026, which Matt treats as out of date.
---

# Operating the Showsheet Generator

## Overview

You operate the generator the way Matt would: in the built-in browser, signed in as Matt, from the
job (`/tools/showsheet/?listing=<slug>`). You do not edit the tool's code, and you never make the
PDF yourself: **Make PDF** queues a `piece_requests` row and the desktop helper lays the sheet out,
draws it and saves it into the job's `Showsheet\` folder at the job folder's top (every older file at that folder's top,
its own or hand-made, goes to `Archive\` there). Matt reviews every sheet before Asana is touched.

Matt's rule (10-30): **any showsheet from before 2026 is out of date and is remade with the
generator.** The old file stays where it is.

Files beside this one:
- `lessons.md`: what earlier runs learned. Read it first; add to it after every job.

## Hard rules

- **Never type a password.** If the page shows a Sign in box, ask Matt to sign in on the browser pane.
- **Drive:** never delete or rename anything. The helper writes the sheet; you mostly read
  (`G:\Shared drives\...`).
- **Only the current version at a folder's top** (Matt 11-02). Whenever a job's piece folder
  (Floorplan, Show Sheet, Video, Brochure…) holds an older variant beside the current one (an older
  plan, last year's sheet, its Illustrator file, a draft video), move it into that folder's own
  `Archive\` (or `archive\`, whichever is there; make `Archive\` if none). Never delete, never
  overwrite: when a name is taken in the archive, add the file's date to the name. Name every move
  to Matt. The workspace treats any folder named archive as archived. Deal paperwork (listing agreements, deal sheets, tax bills, anything
  `assets/js/drive-rules.js` calls paperwork) may be read, e.g. for a price or charges (Matt 10-30),
  but is never written, moved or changed.
- **Claude writes to Asana by hand only on Matt's OK for that job** (the workspace's own edits go
  through the helper since D77 was lifted, 11-03; a Claude session still asks first): tick that job's "Create Show Sheet"
  subtask and nothing else, then log it in `docs/status.md` (on Matt's machine only; `docs/` is not in git) under "One-off Asana
  writes" straight away (account swaps lose chat).
- **Never invent a number.** A price, charge, tax or assessment you can't confirm is left as found
  and named to Matt as unconfirmed. Wording may be rewritten; facts may not be guessed.
- **Change job facts through the workspace**, as Matt would: the job page's Facts and Agents cards,
  photo picks through `GVC_JP.save`, sheet fields in the generator. Raw SQL is only for reading, and
  for the one known link fix in step 7.

## The process

1. **Read `lessons.md`.** Find the job: Supabase `hoszxrrlfhzbbrzenqvp`, table `properties`
   (`slug`, `label`, `drive_folder`, `core`, `photo_hero`, `photo_order`, `scan->'pieces'`).
   The folder on disk is `G:\Shared drives\<drive_folder>`.
2. **Gather.** List the folder (names only). Read the old showsheet's wording (for a .docx:
   `word/document.xml`, tags stripped). Note the current price from the job, not the old sheet.
   Look at `Floorplan\` (an `Unbranded\` plan wins over a branded one; see lessons) and `Photos\`.
   **The sheet's plan is the plan only** (Matt 11-02): the drawing, its room labels, the level
   names and the compass. No header band or title, no "artist rendering" line, no CURRENT /
   ALTERNATE tag, no logo. If the job has no such plan in `Floorplan\Unbranded\`, make one before
   the sheet: for a `plan.json` job, run the making-gvc-floorplans maker; from an old Illustrator
   export, copy it with the band, the note and the tag painted white and the margins cropped, and
   save it as `Floorplan\Unbranded\<label> v<N>.jpg` (`<label> Alternate v<N>.jpg` for an
   alternate). The picker takes an `Unbranded\` plan over every other.
3. **Fix the job's facts on the job page** (`/workspace/job/?listing=<slug>`), Facts card:
   - Address: the full street ("15 East 69th Street"), as other jobs store it. The sheet prints the
     job's address; typing it on the sheet doesn't stick.
   - Neighborhood (prints on the back's tag), and anything else the old sheet proves.
   Agents card: the agents Matt wants on the sheet, in print order. **John Gasdaska goes before
   Katie Cook, always** (Matt 10-30): the sheet does that by itself (`printOrder` in `sheet.js`), so never
   reorder them on the card for it; the first agent there is the listing's lead, in Asana too.
4. **Photos.** The generator fills photos by itself only from an edited-photo folder
   (`Photos\5 Finals`, else `Photos\2 Edits`, with `Photos\6 Selects` first). Otherwise pick them: make a contact sheet of the best
   set (PIL, in the scratchpad), choose a strong wide living-room or hero shot first, then up to 11
   more, and save `photo_hero` + `photo_order` (paths inside the job folder, `/` separators) with
   `GVC_JP.save('properties', {id, version}, {photo_hero, photo_order}, [{field:'photo_order', old_value, new_value}])`
   from the job page. That is the same save the page's photo picker makes.
5. **Fill the generator** (`/tools/showsheet/?listing=<slug>`). Open every section. Set each field's
   value and fire `input` and `change` on it (`[data-field="..."]`):
   - `positioning`: one sentence, your own words, from the old description.
   - Numbers: `commonCharges` / `taxesMonthly` (condo) or `maintenance` (co-op), `maxFinancing`,
     `flipTax`, `assessments`; `baths` as "3.5" for 3 full + 1 half.
   - Building: `building.builtYear`, `stories`, `residences`, `service`, `policy`, `amenities` (one per line).
   - Residence: `residence.exposures`, `ceiling`, `climate`, `outdoor`, `features` (one per line, about 10, short).
   - Check Ownership (Co-op / Condo) and Market are right.
   Widen the pane to 1400 px (`resize_window`) to see the preview; put it back to desktop when done.
   The preview shows no photos or plan when Drive isn't connected in the pane. That is fine: the
   helper reads them. **Save sheet**, and wait for "Saved."
6. **Make PDF.** Wait for the bar to say "Made: the PDF is in the job's folder." If it sits on
   "Waiting for Matt's computer" for more than a minute, see lessons (restart the helper). "Matt's computer
   is making it now" may last a minute or two: it waits for the new file's real Drive link.
7. **Check the PDF and its link.** Render both pages (PyMuPDF, 110 dpi, scratchpad) and look at
   them: header, price, beds/baths, photo, plan (the current layout, plan only: no band, title
   or tag), numbers, agents, no overflow. The helper waits (up
   to 3 minutes) for Drive's real id before it records the piece, so `documents.output.url` should
   already be a real `drive.google.com/file/d/<id>/view` link. Check it: if it is empty (an upload slower
   than that; a `local-…` id is no longer recorded), read the real id from the file's `:user.drive.id`
   stream (PowerShell `Get-Content -LiteralPath <file> -Stream user.drive.id`) and set it (update
   only that row's `output.url`, and only where it is empty or still holds an old `local-` id).
8. **Show Matt** the link and two pictures' worth of description, what you changed on the job, and
   every number you could not confirm. Wait for his verdict. Adjust and **Make PDF** again if he
   asks (the helper archives the older one). On "good to go", tick "Create Show Sheet" (a subtask
   of the job's Asana task, `properties.asana_gid`) and log it.
9. **Add to `lessons.md`** whatever this job taught.
