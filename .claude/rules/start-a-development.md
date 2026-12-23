---
paths:
  - "workspace/start-development/**"
  - "helper/dev-make.js"
  - "helper/dev-prove.js"
  - "assets/js/dev-start.js"
  - "assets/js/dev-addresses.js"
  - "assets/js/dev-pipeline.js"
---

## Starting a development
**Start a development** (R12, migration 0054; on for New Jersey and Florida since 2026-12-22) is `workspace/start-development/`, reached from New Dev and from a pipeline line there. For one house, two houses on one
lot or a building in New Jersey or Florida it makes the development's page and Drive folder, and, once a construction start is given, its Asana project from the
template; without a date the project waits, and **Make its Asana project** in the page's Schedule card asks for the day later. Who may ask is `GVC_SEES.can(who, 'startDev', market)`: the
owner, admins, and an ops manager in their own markets; never marketing or an agent. A market is offered only when `usualDev` in `markets.js` names what is usually built there.
An ask is a row in `dev_requests`; the desktop app (`helper/dev-make.js`) works them one at a time, and the rules and every sentence both ends share are `assets/js/dev-start.js`.
**One ask never makes two projects**: the request to Asana goes once (`projectMaker` in `helper/asana-write.js`), and an answer that can't be told from a made project is "may have been made", with only Check Asana
again, never a retry. A stopped ask can be put away by the person who asked or the owner, only when nothing reached Asana or Asana refused. Three projects a day (`start-dev-count.json`). Nothing in Drive is moved, renamed or deleted; the South Street folders are never written; the home's task in TJ New Dev and the project's portfolio stay a person's to do.
The switch is `%USERPROFILE%\.gvc-helper\start-dev.json`, made by hand; the templates' numbers and the projects' privacy live only there, never in the repo (`helper/README.md` has its shape). The app says it in the `sync_state` row
`start-dev`; `+existing` there means Make its Asana project is also offered on developments that were here before. `helper/dev-prove.js` is the proof, run by a person on Matt's own OK before the file is made.
**On a development's page** the owner alone has two more rows under Facts, **All facts and milestones**: What it is (House or Building, `facts.kind`) and Asana project, a box for its link (`link_dev_project`; it is checked in Asana first, so only on Matt's own computer).
A development's own street and town are `facts.address` and `facts.town`, its number of homes `facts.homes`, and its pipeline lines `facts.pipeline`; `assets/js/dev-addresses.js` and `LINKS` hold only those from before the form. The same street in two towns is two places.
