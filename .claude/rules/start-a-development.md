---
paths:
  - "workspace/start-development/**"
  - "helper/dev-make.js"
  - "helper/dev-prove.js"
  - "assets/js/dev-start.js"
  - "assets/js/near-home.js"
  - "assets/js/near-ask.js"
  - "assets/js/dev-addresses.js"
  - "assets/js/dev-pipeline.js"
  - "assets/js/job-page/dev-edit.js"
---

## Starting a development
**May it be here already?** (0108.) A listing, a development, a pitch or an Asana task near the address ("12 Sample St Red Bank", "... NJ", "... Lot 2", "... House 2") is asked about on the form, and nothing starts until the person says it is a different one; the
pipeline lines near it join the form's own question about the pipeline. `dev-make.js` asks again before it makes anything (`nearHere`), and of the folders and the Asana projects only it can see: what it stopped at is in `near_found`, drawn on the card, and "It's a different
one: try again" sends the answers with `retry_dev_request(p_id, p_notices_ok, p_different)`. The rule itself: new-listings-and-folders.md.

**Start a development** (R12, migration 0054; on for New Jersey and Florida since 2026-12-22) is `workspace/start-development/`, reached from New Dev and from a pipeline line there. For one house, two houses on one
lot or a building in New Jersey or Florida it makes the development's page and Drive folder, and, once a construction start is given, its Asana project from the
template; without a date the project waits, and **Make its Asana project** in the page's Schedule card asks for the day later.
**The warning first** (Matt, 2027-01-01: "yes, but with a clear warning secondary button"). Copying the template can send more than 50 Asana notices, so the first press of Start, Make the project, or Try again on an ask with a day sends nothing: `GVC_DEV_ASK.warn` takes the button's place and says about how many, and to whom. The database turns down a start with a day, or Try again on one, that lacks the mark (`dev_requests_warned`), so no old page or app can make one. Only its second button writes `notices_ok` on the ask (migration `*_start_warning.sql`); the desktop app makes nothing at all for an ask with a day and no such mark. Changing anything, Go back, Escape or a reload drops the warning. Asana doesn't let a program read a template's tasks, so `helper/dev-notices.js` counts the newest development made from the same template, once a day, into the `sync_state` row `start-dev-notices`; with no count less than a week old, the warning says it couldn't be counted and shows no number. An ask with no day copies nothing and gets no warning. Each person's own count is shown as it is; only the total is rounded, up to the next ten.
**A place that may be here already**: the form finds a listing or development with the number anywhere in its address or name (`GVC_DEV_START.patterns`), not only at the start, and the desktop app looks the same way again. One that only may be it stops the start and says which.
Who may ask is `GVC_SEES.can(who, 'startDev', market)`: the
owner, admins, and an ops manager in their own markets; never marketing or an agent. A market is offered only when `usualDev` in `markets.js` names what is usually built there.
An ask is a row in `dev_requests`; the desktop app (`helper/dev-make.js`) works them one at a time, and the rules and every sentence both ends share are `assets/js/dev-start.js`.
**One ask never makes two projects**: the request to Asana goes once (`projectMaker` in `helper/asana-write.js`), and an answer that can't be told from a made project is "may have been made", with only Check Asana
again, never a retry. A stopped ask can be put away by the person who asked or the owner, only when nothing reached Asana or Asana refused. Three projects a day (`start-dev-count.json`). Nothing in Drive is moved, renamed or deleted; the South Street folders are never written; the project's portfolio stays a person's to do. The home's task in TJ New Dev is made from its page (below).
The switch is `%USERPROFILE%\.gvc-helper\start-dev.json`, made by hand; the templates' numbers and the projects' privacy live only there, never in the repo (`helper/README.md` has its shape). The app says it in the `sync_state` row
`start-dev`; `+existing` there means Make its Asana project is also offered on developments that were here before. `helper/dev-prove.js` is the proof, run by a person on Matt's own OK before the file is made.
**Who asked, again.** A start may wait while Matt's computer is off, so the desktop app asks whether its person may still start one in that market (`stillMay`, `asker` in `helper/dev-make.js`), when it has checked the names and again right before Asana. If not, or if the team can't be read, nothing is made and the page says why. Try again is the ask of whoever presses it (0082).

**A development's nine facts** (town, units, completion, developer, architect, builder, interiors, size, website) are changed on its page by the owner, admins and an ops manager in their own markets (`can('editDevFacts')`), one at a time through `save_dev_fact` (0076): it is refused if the fact changed since they opened it, and the history and the fact's own line say who set it. No other fact goes that way; its status stays the owner's. The number of units is counted each morning into `overview.units`; every page reads it through `GVC_DEVMS.unitsNow(row)`, never `overview.units` itself, so a number typed since counts at once and a cleared one leaves no count until the next morning.

**On a development's page** the owner alone has two more rows under Facts, **All facts and milestones**: What it is (House or Building, `facts.kind`) and Asana project, a box for its link (`link_dev_project`; it is checked in Asana first, so only on Matt's own computer).
A development's own street and town are `facts.address` and `facts.town`, its number of homes `facts.homes`, and its pipeline lines `facts.pipeline`; `assets/js/dev-addresses.js` and `LINKS` hold only those from before the form. The same street in two towns is two places.

**A house's own task** (migration 0073): a New Jersey house with no listing here says so in its Schedule card, with **Make its Asana task**, one for each home on a two-home lot. The desktop app looks first: the house's own pipeline
line is used, so there is one task (a title that reads as the address stays; any other becomes the address, and the question says so; a line in Closed or Graveyard is refused); a task at that address in New Jersey's list or the pipeline stops it, and so does the same number and name with another ending (304 Union is Ave in Asana and Ln here). The page then names what it found and links to
its page here, its line on New Dev, or Asana when it has neither. Words after the street ("12 Oak St - The Cottage") are never taken for another town: only the town field says that. A title that only holds the address (an emoji, a name before it, the town after it with no comma: `GVC_ADDR.names`) stops it and is shown, never decided on. If Asana has lost a field the task needs (town, Property Type, # of Units), nothing is made and the page names the field. A task that has left TJ New Dev is never moved, and one a teammate put there keeps its title. Asana's own rule adds New Jersey's people to the task, so they may get a notice; the question says so.
A two-house lot can have one pipeline line for both homes (2 units, no house in its name): that line stays as it is, and each home gets its own task (`ownLine` in `helper/dev-asks.js`).
A start tried again shows what the earlier try made already, never "Not made" (`req.made`, `assets/js/dev-start.js`).
`node helper/dev-asks-prove.js` runs the real code against live Asana with every write caught and printed.
