---
paths:
  - "helper/weekly/**"
  - "scripts/test-weekly-team.js"
---

## The team's weekly emails (off)
`helper/weekly/` builds one Sunday email a person from the Overview's own rules: agents, ops managers and marketing (an admin gets Matt's every-market one).
**Nothing sends until Matt says so** and `team-emails.json` is made by hand in the helper's home (`helper/README.md` has its shape). An email gets forwarded, so a person's
own never holds a price, a client's or teammate's name, a note or a deal record. `node helper/weekly/preview.js` draws them as pages and can't send (add a new teammate to its list); `node scripts/test-weekly-team.js` checks it.
