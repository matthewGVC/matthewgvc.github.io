---
paths:
  - "helper/weekly/**"
  - "helper/weekly-report.js"
  - "scripts/test-weekly-team.js"
---

## The team's weekly emails (off)
`helper/weekly/` builds one Sunday email a person from the Overview's own rules: agents, ops managers and marketing (an admin gets the same every-market one as Matt,
`helper/weekly-report.js`). **Needs you** is grouped by the thing to do: the question, how to settle it, the homes. A change says which date or which piece, or isn't
said; a listing is named again only when there is something new to say; the subject names the two things that matter most.
**The subject and the inbox line are sentences, and all of them are in `helper/weekly/subject.js`**: "The price for 5 Wren St changed", "2 homes are ready to make". It turns the words of `since.js` and `changed.js` into sentences, so a new form
of words there needs its sentence here (`test-weekly-team.js` makes every line the two can write and fails on one that isn't a sentence). The subject takes a home's first piece of news; the inbox line says the rest.
**Matt's email says what Elliman shows** wherever the Errors page has a line for it (`elliman` in `helper/weekly/changed.js`): on the home's own row, or under "Different on Elliman" for one that is only in a count. It reads the same
stored lines as that page, a dismissed one says nothing, and each home says it once. "Last seen on Elliman" is the last whole read that showed it (a read that fails writes nothing); the first-seen day is the day that stage was read from Elliman, never the line's own day, which can be older.
**Nothing sends until Matt says so** and `team-emails.json` is made by hand in the helper's home (`helper/README.md` has its shape; its `from` is the first Sunday one may go). An email gets forwarded, so a person's
own never holds a price, a client's name, a note or a deal record; a pitch name Errors flags for the name rule is cut to its address. An ops manager's Needs you gives the agents' first names (whom to ask) and a building step's title as Asana has it; nobody else's has either. `node helper/weekly/preview.js` draws them as pages and can't send (add a new teammate to its list); `node scripts/test-weekly-team.js` checks it.

**The look is one file, `helper/weekly/layout.js`, for every version, Matt's too.** White is for what needs somebody, paper for what is only worth knowing. One large line says the week; the first home that needs somebody leads
with its photo; a date within the week is a cyan block; each group ends in one button that names its step, or has a line under each home when there are several places to go. An agent's button starts a note to their ops manager
(only one who has signed in: the address comes from `members`; until then the words say "your ops manager"). Links go to the workspace, to Asana or to that note, nowhere else.
**Photos** (`helper/weekly/photos.js`) are fetched just before the send, cut small and carried inside the email: Elliman's, or the one our team picked in Drive when Elliman's no longer opens, read only. One that won't open is left
out, and the email must read well with none. Only email-safe HTML: tables, inline styles, Georgia and Helvetica, no web font, no `url()` background, under 100 KB a page (Gmail cuts at 102). Look at a change in a real Gmail, at phone width too.

- **A read that fails** is never a zero (`helper/weekly/wait.js`). It is tried again every ten minutes. Matt's goes on the sixth try with the missing part named, and fails on the eighteenth when the listings themselves can't be read; either comes sooner when its day is about to end. The team's are tried until 8:45 PM in New York, and none goes with a part missing. One still waiting when its time ran out is a failure, so the app emails Matt about it. The wait is kept in the app's home (`weekly-wait.json`, `team-emails-wait.json`), so a restart or a computer asleep for days still tells it. Nothing is counted or sent before the reads work. Matt's is written down before it goes, and taken off again only when Gmail certainly refused it, so it never goes twice; sent by hand while the app waits, the app doesn't send it again.
- **Ready to make** never holds a home Elliman's latest read didn't show: it waits, with the day it was last there in the Overview's own words (`gone` in `to-make.js`). That is sooner than Errors' M44, which gives it three days.
