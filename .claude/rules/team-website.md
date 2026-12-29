---
paths:
  - "helper/site/**"
  - "helper/site-sync.js"
  - "scripts/test-site-plan.js"
  - "scripts/test-site-job.js"
---

## The listings on the team's public website
gvcrealestateteam.com is a Framer project. `helper/site/plan.js` works out which homes it should show, `helper/site/framer.js` reads the site and writes a plan (the real site
and its test copy only, by the id the connection was opened with), and `helper/site/job.js` is the daily run at 7:30 on the PC's clock (9:30 in New York), after the Elliman read and never before it, and the only thing that publishes.
It exists only with `framer.json` (Matt's keys, one for each project; never opened by hand or printed) and `site-on.json` in `%USERPROFILE%\.gvc-helper`. `node helper/site/job.js look` says what would change and writes nothing; its header lists the other commands.
`node helper/site-sync.js --site <saved copy>` compares with a saved copy and needs no key.

- It never puts anyone else's work live: anything waiting in Framer, or a version on the test address that the real one doesn't have, stops it until a person has looked and said yes by hand (`--waiting <code>` for that exact list, `--staged <id>` for that version). Framer's own list leaves out changes to homes, posts and people, so the job keeps a print of every entry as last published (`site-seen.json`, hashes only) and compares. Framer can't say which list edits went out when a person publishes, so after someone adds a post or changes a home and publishes it themselves, the daily run waits for one yes; a page edit they published doesn't stop it. With that file lost, everything counts as waiting. An update of its own that was written but never published counts as waiting too: it is never read as a success. A person's step back to an older version stands, whenever they make it: the job goes on only from its own version that never reached the real address, and only while that address still shows what it did when the version was made.
- It publishes to the test address first, waits until Framer says that version is ready and without a fault, moves it to the real address, then checks the real address shows it. Any stop emails Matt. The next day's run finishes a version of its own that Framer could not prepare; everything else waits for a person.
- A home comes off only because our own records say it is over (sold, rented, off market, archived, or its exclusive ended and Elliman dropped it), or it is another brokerage's or a second copy. Dropping off Elliman's page alone never takes one down, and a home we can't place is kept and listed for a person.
- A page is made only for a home our records say is ours and on show, with a price and a photo. A home Elliman no longer lists keeps the price and status the site has. A home not linked to its listing gets no page while an older one in its building is still up: it may be the same home, relisted.
- The facts are Elliman's, because the site shows Elliman's listing; the workspace adds the type, the year and the description. A listing with no type in the workspace takes the one on its Elliman page (`de.homeType`, read by `helper/de/page-facts.js`; kept beside the listing's facts, never in them), and the report names any home still without one, because the site's type filter misses it. An accepted offer shows as active: no stage, client or note ever goes to the site.
- An empty or old read, or a workspace list with listings missing, stops the run. Elliman's list coming back short stops nothing: what it lost is kept as it was. More changes of one kind than `MOST` in `plan.js` also wait, until a person says yes to that exact number.
- It makes no paid calls (Framer's API is free while in beta, and Framer says it will charge for use later). One run reads the team's sale rows and the workspace's listings (32 and 162 on 2026-12-28), and is meant for once a day, never each minute.
- No price goes in the printed report, a test or the repo; `plan.json` holds them and stays in `exports/`. `node scripts/test-site-plan.js` and `node scripts/test-site-job.js` check all of this with made-up homes.
