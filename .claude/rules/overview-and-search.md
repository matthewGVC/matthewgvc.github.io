---
paths:
  - "workspace/index.html"
  - "assets/js/to-make.js"
  - "assets/js/since.js"
  - "assets/js/stuck.js"
  - "assets/js/nearby.js"
  - "assets/js/workspace-shell.js"
  - "assets/js/panel-keep.js"
---

## To make next (marketing's Overview)
Marketing's Overview opens on **To make next**: each listing's next piece in bold, the rest it needs, and whether its facts can go on a piece ("Facts match
Elliman", what is missing, or what to check). `assets/js/to-make.js` holds every rule (`node scripts/test-to-make.js`); `GVC_SEES` `marketingHome` says who gets
it (marketing only). An Active home Elliman's latest read didn't show never says its facts match: it says the day it was last there (`missed` and `facts` in
`to-make.js`, the one place for it; marketing's Sunday email prints the same sentence, and Errors has its own line after three days, M44). The card's one read of its
own is that day (`LAST_SHOWN`, marketing only); it has no buttons: a row opens the listing. Developments are left off, and so is a home until it is a listing of its own (D169). What a sold listing
still owes sits at its foot for marketing, and on the Tasks card for everyone else who has one. If its script fails, the card goes and the page stays.

## Last 7 days
A development's land purchase is never named to an agent, here or in the Sunday email, even once it is done (`seesMilestone` in `assets/js/who-sees.js`).

The Overview has three cards. The third, **Last 7 days**, says what changed on the listings a person answers for (an agent's own, an ops manager's
markets, the whole book for the owner, admins and marketing) and on their developments (an ops manager's own states, an agent's the ones they
have a home on), one line each, newest first. The window is the same 7 days for everyone on every visit; nothing is remembered, and the card is
absent only when nothing changed. The rules are `assets/js/since.js` (`node scripts/test-since.js`): it reads only a change row's listing, time,
field and source, never a price, a name or the row's note, and it makes no read of its own. A development's milestone and completion values are
compared with what it holds now, never shown; a milestone filled in late, for a day over 30 days before, says nothing.
"Late", "today" and how long ago go by the team's day, New York's, on every device and in the desktop app: `GVC_MARKETS.nyDay` is the one calculation, and `W.today` and
`W.day` (`assets/js/workspace-data.js`) ask it. Never work a day out from the device's own clock (`scripts/test-ny-day.js`); only the time something synced or changed is on the reader's (`W.fmtWhen`).
The first card, **Needs you**, has what is late, showings waiting for feedback, and "N listings to fix"; the count of errors is beside Errors in the menu.
A home in a deal shows its closing on its row (`closingDate` in `assets/js/workspace-data.js`), never a listing date.

## A job that hasn't moved
The Overview's rows say it in the date's place (unless a date is late or within two weeks) when a job hasn't moved: 60 days in Prep ("62 days in Prep"), 90 Active with no price or stage change, 30 for a pitch (a note
counts as a move), 60 for a development with no milestone, finished Asana step or move on its listings ("No change in 95 days"). The rules, days and words are `assets/js/stuck.js` (`node scripts/test-stuck.js`). It is
never an Errors line, in no count and in no email (Matt, 2026-12-22: "not an error, just a flag or something"), and whoever sees the row sees it. The count is never longer than what is known: price changes
are kept since 2026-10-21, so a listing whose price had already moved by then counts from that day. One read, 1,000 rows at most; a failed read flags nobody. A development's last finished step is
`overview.lastDone`, written by the Asana sync (`lastDoneOf` in `helper/dev-overview.js`).

## A list's own search and its filters
The Overview, Resell and New Dev lists match what is typed with `GVC_SEEK.match` (`assets/js/seek.js`): "555 West 59th St" finds "555 W59", a house or street number is
only ever that number, and a home finds the development it is in. It reads a street name only through `GVC_ADDR.full` (`address-aliases.js`), never its own way. The filters are kept
with the page in the browser's history (`GVC_SEEK.keep` and `kept`), so Back from a listing brings the list back as it was left; opening the page fresh starts clean. A list with nothing in it says so and
offers **Show everything**. Test: `node scripts/test-seek.js`, and "Back" in `scripts/test-workspace.js`.

## The search, and what is coming to market nearby
An address is found however it is written (`assets/js/seek.js`, fetched on the first search). Signed out, there is no search button.
One function draws every workspace search (`searchBox` in `assets/js/workspace-shell.js`): the pop-up behind Ctrl K and the header's button, and, on an agent's phone
(720px and under), the box that opens the Overview. For a person whose New Dev board shows New Jersey or Florida (`comingUp` in `assets/js/markets.js`), a search of three
letters or more ends with up to four pipeline lines within 10 miles, nearest first; a line whose own
name or town matches the words shows first, whatever the distance. `assets/js/nearby.js` holds the towns (a town's middle, never an address), which place
the words mean and the rows; a town it doesn't know is near only itself, so add new ones there (`node scripts/test-nearby.js`). It reads `dev_pipeline` once a page load, on
the first search, and never for a New York agent.

## The side panel stays still from page to page
Every page is a full load, so the panel as it was left is kept for the tab and drawn again before the next page's first paint (`assets/js/panel-keep.js`); the shell takes
that same panel over and checks everything in it as before (`node scripts/test-panel-keep.js`). It is drawn only for the person and the View as it was kept for. A new workspace page
needs both lines the others have: the script ahead of the styles, and `GVC_PANEL.draw()` first thing in the body. What a page adds to the panel must be safe to keep, and an open
menu or box is left behind (`keep`). The logo is drawn in the shell itself (`LOGO`), because an image file blinked: if `assets/logos/monogram.svg` changes, change it there too.

## The big lists are kept in the tab
The Overview, Listings and Errors draw from `GVC_PROPS.allListings()` and `latestChanges()` (`assets/js/property-library.js`): the first page in a tab reads the rows, and each one after asks for ids and versions (`xmin`) and then only the rows that changed. The rows sit in that tab under the person's id, go at sign-out, and a listing hidden from someone goes at the next page. A page that needs another column adds it to the one shared wording there, never a second read. A list with another table's rows inside, or `select=*`, is never kept. `scripts/test-kept-lists.js` and `scripts/test-kept-pages.js` check it.
