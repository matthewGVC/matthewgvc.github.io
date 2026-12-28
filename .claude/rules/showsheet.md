---
paths:
  - "tools/showsheet/**"
  - "assets/js/sheet-job.js"
---

## Redesigning the Showsheet — the most common request
- The sheet lives in **`tools/showsheet/`**: `index.html` is the markup, **`showsheet.css`** its
  type, colours and layout (the file to edit to restyle it), and **`sheet.js`** draws the two sides.
  The rest of its script is split by job: `state.js` (the sheet's fields), `fit.js` (type that
  scales to fit, the Text & floorplan size controls), `form.js`, `photos.js`, `panel.js`,
  `print.js` and `piece.js` (saving, job mode, `__render`). Beside them, `listing.js`
  reads the Word document and does the money math (tested by `node scripts/test-listing.js`);
  the editor panel's shared styles are `assets/css/builder.css`, and the logos are files in
  `assets/logos/sheet/`.
- It outputs a two-sided listing sheet and can print to **A5 or US Letter** (there's a paper-size
  toggle under the preview).
- The panel has a **Text & floorplan size** section: one control per section, 70–200%, where 100% is the
  automatic fit. A section only grows while it and its neighbours still fit, and the panel says
  "Largest that fits here" when it stops short. The same section has a **Floorplan** row
  (70–130%) that sizes the plan itself: it takes width from The Numbers and, when the plan needs
  height, shrinks the agent headshots. The floorplan can also be **cropped on the sheet
  itself** — hover the plan to zoom, then drag to move it.
  Both are saved with the sheet.
- Typical loop: edit `tools/showsheet/showsheet.css` (or `sheet.js`) → refresh `localhost:8080/tools/showsheet/`
  → drop the three sample files onto "Listing files" (`CLAUDE.md` §6) → check it → repeat. Then
  follow `CLAUDE.md` §5 to commit and send for review.
- The print layout is a fixed **11in-wide design canvas**; A5 prints it scaled down, Letter prints
  it at full size. If you change page geometry, test **both** paper sizes via the toggle, and use
  the browser's Print dialog → "Save as PDF" to confirm the printed result, not just the screen.
- A sheet opened from a job runs on `assets/js/piece-mode.js`. `tools/showsheet/job-mode.js` is only
  its adapter (its header says so).

---

- A figure blanked on a job's sheet is left off it for good (`leftOut` in the saved sheet; `assets/js/sheet-job.js`) until it is typed back in, and a section worded by
  hand is kept when the job's list changes. A figure Elliman or Asana keeps can't be left off.

A Listing URL typed on the sheet is kept over the listing's own link (`linkTyped`), and a virtually staged photo follows the rule in `job-page-and-pieces.md`.
