---
paths:
  - "helper/**"
  - "assets/js/usage-note.js"
  - "supabase/migrations/0077_fifty_stop.sql"
---
# Never more than 50 emails or notices at once (Matt, 2026-12-31)

`helper/notices.js` counts; `take_notices` (0077) keeps the hour's count. Every write goes through `asanaCall` (`helper/asana-write.js`) or `send` (`helper/mail/gmail.js`), and each
refuses a write with no `tells`. So a new write to Asana, or a new email, has to say who is asking, or it never goes.

- **How many:** the followers of the task, the most it could tell (nobody has proved which changes make Asana tell a follower). A project's: its members. A date on a step, or its tick, adds the
  followers of the steps waiting on it (when those can't be read, a person's press still counts the step's own). A changed Listed date adds the Just Listed steps Asana may make: 1 in New York, 2 in New Jersey, 2 in Florida (not known there, so the most seen elsewhere), none for a New York new development (`listedSteps` in `assets/js/markets.js`, looked at 2027-01-01). A move into In Prep to List adds 38 for the checklist Asana's rules make
  (New York's: 20 steps, 5 more people on the photo step, 13 smaller steps under them; New Jersey's comes to 34), a new listing 45 (the same and the 7 people put on it), and any other move but the
  Graveyard's 20 (14 steps were the most seen). Read in Asana 2027-01-01: if a rule there changes, count it again (`STEPS`, `PREP`, `NEW`).
- **A person's press** (`press`) never waits for the hour. One that could tell more than 50 is refused, in words the page shows, before anything is sent.
- **The app's own work** (`app`): the name fix, the nightly scan's folders, the folder step's tick, the Sunday emails. Together they share 50 in any hour. Over that they all stop, and
  stay stopped until Matt presses **Start them again** on the Errors page. He is emailed once. What waits is kept, and nothing is marked failed or
  sent twice. The one thing that can be missed is a Sunday email: one still waiting when its time has passed (9 PM for the team's, a day for Matt's) isn't sent.
- **Scripts** (`chunk`, `fit`; the `*-prove.js` files use `proof`, with the most writes the file can make) share that hour. A part over 50 by itself is refused without stopping the app.
- **Which queued changes are the app's:** only a `step` row with nobody in `asked_by`. Every other row comes from a person's save, even one with no name on it.
- **The one exception** is starting a development, which copies a template whole (153 notices for a house and 147 for a building, counted 2027-01-01; no number stops it, so a longer template still goes through): `EXCEPT` in `notices.js`. Set it to `false` and that press is refused before
  anything is made. It also needs the person's yes: the page says first how many notices and to whom, and `refusedPress(what, agreed)` refuses unless the ask carries the mark of its second button (`start-a-development.md`).
- A refusal carries `notSent`. A `catch` around a write checks that first, so nobody is told "it may have been sent" when nothing was. `held` means it waits for Matt: put the work back.
- If the count can't be reached or the followers can't be read, the app's own work waits. A person's press goes on.
- Not covered: campaigns made in MailerLite, and what Claude does through its own Asana or Gmail connection.

Tests: `test-notices.js`, and a check beside each job in its own test.
