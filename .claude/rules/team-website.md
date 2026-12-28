---
paths:
  - "helper/site/**"
  - "helper/site-sync.js"
  - "scripts/test-site-plan.js"
---

## The listings on the team's public website (not live)
gvcrealestateteam.com is a Framer project. `helper/site/plan.js` works out which homes it should show, `helper/site/framer.js` reads the site and writes a plan, and
`node helper/site-sync.js --site <saved copy>` prints what would change and writes nothing to the site. **The write takes only the test copy, by the id its connection was opened with, and nothing here can publish.**
The real site waits for Matt's own yes.

- A home comes off only because our own records say it is over (sold, rented, off market, archived, or its exclusive ended and Elliman dropped it), or it is another brokerage's or a second copy. Dropping off Elliman's page alone never takes one down, and a home we can't place is kept and listed for a person.
- A page is made only for a home our records say is ours and on show, with a price and a photo. A home Elliman no longer lists keeps the price and status the site has. A home not linked to its listing gets no page while an older one in its building is still up: it may be the same home, relisted.
- The facts are Elliman's, because the site shows Elliman's listing; the workspace adds the type, the year and the description. An accepted offer shows as active: no stage, client or note ever goes to the site.
- An empty or old read, or a workspace list with listings missing, stops the run. Elliman's list coming back short stops nothing: what it lost is kept as it was. More changes of one kind than `MOST` in `plan.js` also wait, until a person says yes to that exact number.
- It makes no paid calls. One run reads the team's sale rows and the workspace's listings (32 and 162 on 2026-12-28), and is meant for once a day, never each minute.
- No price goes in the printed report, a test or the repo; `plan.json` holds them and stays in `exports/`. `node scripts/test-site-plan.js` checks all of this with made-up homes.
