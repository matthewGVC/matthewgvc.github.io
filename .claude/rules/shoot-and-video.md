---
paths:
  - "assets/js/shoots.js"
  - "assets/js/job-page/video-line.js"
  - "assets/css/video-line.css"
  - "supabase/migrations/*_job_video.sql"
---
# The shoot, the footage and the video's OK (a listing's page)

At the foot of Marketing's Photos and Video rows. Nobody types a shoot's day and nothing waits on any of it.

- **The day comes from the team calendar, read only** (`assets/js/shoots.js`): events already matched to that listing, kind `other_work`, whose title
  says it is a shoot. Asana isn't used: its shoot date was filled in on 4 of 160 New York tasks, and the checklist's due dates are the day the
  checklist was made. Only the day and the kind are ever shown: no time, title, place or person, and never an event with no listing, so a
  personal event can't get through. A past one "was on the calendar": the calendar can't prove it took place. When a title is in doubt it
  isn't a shoot; change the word lists there, with a line in `scripts/test-shoots.js`.
- **Footage, a note, and who OK'd the video on which day** are `job_video` (0087), one row a listing, written only through `set_job_video()`.
  What it said before each change is kept in `job_video_changes`, which the owner and the desktop app read. Nothing goes to Asana and nobody is told.
- **Who writes:** the owner, admins, marketing, ops in their own markets, and the listing's own agents. `may_note_video()` and `mayNoteVideo()` in
  `who-sees.js` are one rule: change both. Everyone who can open the listing reads it, so the form says no door codes or client names.
- **An OK goes out of date two ways:** the video's file is newer than the OK's day (Google's own date moves when a file is only renamed, so last night's scan has to agree; every video there is looked at, not only the newest, and one the scan never saw counts by the day it came to Drive; a picture in Video is no video), or the home came back on the market since (`freshOf`).
- A read that failed says it couldn't be read, never "No OK noted". Somebody else's change in the meantime fills the boxes you had not touched, so a second Save takes nothing away unseen. What is half typed stays through a redraw, a reload and Drive arriving.

Tests: `test-shoots.js`, `test-video-db.js`, `test-who-sees.js`, and part 40 of `test-job-page.js`.
