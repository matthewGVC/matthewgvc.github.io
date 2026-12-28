---
paths:
  - "helper/fub/**"
  - "helper/mailerlite/**"
  - "assets/js/leads.js"
---

## Follow Up Boss (read-only)
`helper/fub/read.js` is the only way this project talks to Follow Up Boss, and it can only read: one request function, the
method written as GET, a fixed list of paths, people's rows without names, phones or emails, and caps in code (5 a second,
1,500 a run, 3,000 a day; a second "too many requests" stops the run). A write there can start an automation that texts or
emails a real lead, so nothing writes until Matt says so. The key is in `fub.json` in the helper's home, made by Matt; never
open or print it. Besides the hand-run commands (`node helper/fub/read.js hello`), one job uses it: `helper/fub/job.js` reads who came in over the last 30 days once a day at 05:00 (40 requests at most, one run a New York day, only once the counts are switched on) and stores counts per place per day in `lead_days` (migration 0038), never anything about a person. The places are Matt's own table at the foot of the Errors page (`lead_doors`); `assets/js/leads.js` holds the quiet rule and every sentence the Overview, the Errors page, a development's Leads card, the New Dev board and the Sunday email show. The catch-up (`node helper/fub/job.js catch-up`, then `confirm <version>`) is run by hand, after Matt has OK'd the list of places. `node scripts/test-fub-read.js`
holds it to all of this without touching the network. One function, `tickedForms()`, does return email addresses: only the one typed
in a website form sent with the newsletter box ticked, only in memory, for the newsletter sign-ups below.
A development's Leads card links to a place's list in Follow Up Boss (**Open … in Follow Up Boss**) for the owner, admins, and an ops manager for places in their own markets (`openLeads` in `who-sees.js`; the database gives nobody else the address, `lead_door_names()`, migration 0065), once the list's address is in Matt's table. Marketing and agents see the counts only.

## The Delray newsletter sign-ups
The contact forms on Casa Avenida's and Le Rêve's sites have a box, "Send me the monthly Delray newsletter. I can unsubscribe at any time." Once a day at 5:20
`helper/mailerlite/newsletter.js` finds the forms sent with it ticked and adds those addresses to MailerLite's "Delray Drip Campaign" list. **The tick is
the only way in** (Matt, 2026-12-21: only people who signed up): never a Follow Up Boss tag, never an import. Anyone MailerLite knows as unsubscribed, bounced or unconfirmed is
left alone, at most 10 are added a day (more and nobody is, and the Sunday email says so), nobody is sent twice, and no address is logged, stored or printed.
It writes nothing to Follow Up Boss. The box's words, the three sites and how a tick looks are in `helper/fub/read.js`: **if a site's box is reworded, change `BOX` there the same day**,
or its ticks stop counting. `helper/mailerlite/client.js` can only look an address up and add to that one list; the key is `mailerlite.json` in the helper's home, made by Matt, never opened or
printed. The switch is `newsletter-on.json` there; `helper/README.md` has the hand commands. `node scripts/test-newsletter.js` checks it.
