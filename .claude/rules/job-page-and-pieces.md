---
paths:
  - "workspace/job/**"
  - "assets/js/job-page/**"
  - "assets/js/ws-collapse.js"
  - "assets/js/piece-*.js"
  - "helper/pieces.js"
  - "helper/piece-*.js"
  - "helper/pdf/**"
---

## A job's page: the short version first
`workspace/job/` says each thing once: a header (photo, price, size, who, and in one line what needs attention now), then cards. What a card leaves out is one click
away in the same place (`JP.fold` in `assets/js/job-page/fold.js` remembers what is open while the page is; `ws-collapse.js` folds whole cards). A listing opens on its stages,
Marketing and Facts; a development on its steps (late and next, `assets/js/job-page/build.js`), Units, Schedule by phase and Budget. An agent sees a development's set facts and its approved pieces, read-only. Everything else is a shut card whose header says its one figure.

## Making a job's pieces through the desktop helper
Make or Update on a job page's Marketing card (one row a piece, with when it was made; a click opens the row in place, with its Open, Copy link and the rest; the owner alone sees Make) queues a row in `piece_requests` (migration 0017). Matt's desktop
helper claims it, lays the piece out and saves the PDF into the job's Drive folder. The list of
pieces it can make is `helper/pieces.js`; the layout is `helper/piece-build.js` and `helper/pdf/lay.js`.
Nothing is rebuilt by itself.
