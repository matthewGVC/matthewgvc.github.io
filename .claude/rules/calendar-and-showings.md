---
paths:
  - "helper/calendar/**"
  - "workspace/calendar/**"
  - "assets/js/calendar-page.js"
  - "assets/js/showings*.js"
  - "assets/js/job-page/showings.js"
---

## The calendar (stage 10, read-only)
The helper reads the info@ Google calendars with `calendar.readonly` only (`helper/calendar/`; nothing is ever written to
Google, and `scripts/test-calendar-google.js` fails on any write). `job.js` runs inside the helper's tick once an hour, stops new work after
60 seconds, stores only events from 3 months back to 60 days ahead, and keeps its queue in the helper's home (`calendar-pending.json`); only work events reach `calendar_events`.
`node scripts/test-calendar-job.js` checks it.

**The pages show showings and open houses, nothing else** (Matt, 2027-01-02, 05:45 UTC: "We just want showings, nothing else, work v. personal is the wrong question here"). The kinds are `GVC_CAL.SHOWN`
(`calendar-page.js`), and the Calendar page and a listing's Showings card ask the database for those alone. Other work at one of our places (a closing, an inspection, a shoot) is stored as
`other_work` and drawn on neither: `shoots.js` reads it for a listing's shoot dates. Other work anywhere else isn't stored, and costs no second question (`neverSeen` in `job.js`); rows from before stay until they leave the window or change in Google. Nobody is ever asked whether an event is work or personal: one Claude isn't sure about is left out. The button above the list is only for a calendar
the desktop app doesn't know yet, which Matt reads or skips (`calendar-review.json`, `helper/calendar/review.js`, owner-only routes in `helper/routes.js`).

Two readings (2026-12-29): an event is stored only when Sonnet 5.5 and then Opus 5.6 both call it work (`readTwice` in `job.js`). The second reader is never shown the first's answer. If they differ, the event is left out, except that one whose title says showing (or open house, tour or the like, at one of our places) needs only the first reader's yes unless the second says no. That holds too when the second can't give a usable answer, or is slow three times: a real showing isn't dropped for it. If the second model is refused, only the second reading stops until the next day: its events wait, hidden, while everything else goes on, and moves and cancellations still show.
If the second is slow, down or out of the day's questions, the event stays off the page and only the second is asked again next run (three slow ones and it is left out, but for the title rule above). Both count in the calendar's one daily limit.

An event can be hidden without deleting it (`hidden_at`, migration 0071): only the desktop app reads a hidden row, and nothing the app does shows it again while its row is stored. None is hidden as of 2027-01-02.
Anything that reads `calendar_events` as the desktop app, or in a security definer function, leaves hidden rows out itself.

What the code settles, so Claude isn't asked or can't get it wrong (2026-12-27):
- Office markers ("Elliman NJ (Office)"), "Busy", "Home", "Hold", placeholders, "Test" and one person's own coaching call are not events (`saysNothing` in `read.js`).
- The kind follows the deal (`kindFor` in `classify.js`): a showing at a home we were listing that day is a listing showing (when our records don't say, it stays as sorted); a final walk-through, closing or inspection is never a showing.
- Addresses match however the team spells them: "BDWY", "929 Park-4C" (`even` in `match.js`), and with or without an apostrophe (the shared rule in `address-aliases.js`).
- One showing written under two titles, or a meeting invited twice, counts once, even when something else starts at the same time. The row a person linked or wrote feedback on is the one that stays (`decideCluster` in `job.js`).
- The whole title shows to the whole team, buyers' names and phone numbers included (Matt, 2026-11-05, decision 65). Only money and what an invitation email adds come off (`forTeam` in `store.js`), and an amount is told from a house number, a unit ("10K"), a year or a time.
- "DE" in a title reads Elliman on the pages (`GVC_WORDS.title`, 2027-01-01); the calendar and the stored title stay as typed, and so do feedback and locations.
- Everyone named at the front of a title ("JG/AG - ...") is on the event.
- The calendar asks at most 120 of the 300 questions a day (`CALENDAR_A_DAY` in `job.js`); the rest wait for the next day, while a stored event that is deleted, moved or called off in Google still shows so within the hour, without a question (a new time once every copy has it; only Claude takes "cancelled" off again). The count is one for the whole PC, `scripts/calendar-eval.js` included (`helper/usage.js`).
- Only the notes of a showing or an open house are asked about for feedback, and only what a visitor thought of the home is kept: family, school, a move and who they bring stay out (`PRIVATE` in `classify.js`).

## Showings and their feedback
A listing's page has a **Showings** card. A showing is a calendar event or one a person wrote down there (`typed_showings`, migration 0047:
the day and who showed it, never a buyer's name); `assets/js/showings.js` joins the two and holds the one rule for "needs feedback" (ours, not
cancelled, 1 to 14 days ago, nothing heard; `node scripts/test-showings.js`). The "3 showings need feedback" line in the Overview's Needs you card
(`assets/js/showings-line.js`) and the Sunday email's Showings section count by the same rule, except that the emails leave a building's units out. A development's unit takes showings and feedback like any listing. Whoever may add feedback on a listing (not on a unit, whose owner is the developer) also has **This week's update for the owner**: words for the listing's owner, which a person edits and sends from their own email. The workspace sends an owner nothing.

Which agents may add a showing or feedback on a listing is one rule in two places, `GVC_SEES.onListing` for the pages and `suggested_to_me` inside `add_showing` and `add_feedback` (`supabase/migrations/0093_showings_for_suggested.sql`): its confirmed agents, or, while nobody is confirmed, the agents its Asana task names An ops manager gets the boxes in their own markets only (`can('addFeedback', market)`; `guard_ops_market`, 0059), and an event taken off the calendar (`hidden_at`) takes no feedback from anyone.
(Point Person, else the assignee; anyone who can edit the task can set those). The database also asks that a suggested agent's listing is open, and in their own market or a development's. The Overview's "needs feedback" line and the Sunday email's count the same listings. They don't get the owner's update. It lets them read nothing new. When the suggestion goes, what they wrote stays and they can still take back their own. `node scripts/test-showings-db.js`.

A showing or an open house always reads on its home's own clock and says ET, whatever clock the device is on: `W.apptOf` in `assets/js/workspace-data.js` on the Overview, `when` in `calendar-page.js`
on the Calendar and a listing's page. An all-day one says its day and no time. `W.fmtWhen` (the reader's own clock) is only for when something synced or changed.

How a showing is written on the calendar is said once, in `assets/js/showing-name.js`: the last card of "How we name and file", and "How to write a showing" under the Calendar page's list, for agents, who don't have that page (Matt, 2026-12-11). The other how-tos (the open house playbook, the set-up folder for a new person, Asana's SOPs) are `HOWTOS` in `assets/js/guide.js`. That file is public, so a document anyone with its link can open is never linked there, only the private folder it sits in.
