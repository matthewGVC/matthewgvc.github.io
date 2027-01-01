---
paths:
  - "assets/css/workspace-phone.css"
  - "assets/js/{sheet,photo,panel-keep,workspace-shell}.js"
  - "workspace/more/**"
  - "helper/de/cover-copies.js"
  - "scripts/test-{phone-frame,photo,shell-sees,panel-keep}.js"
---
# The phone, and the listing photos (Matt, 2026-12-28)

**One site.** A phone (720px and under) gets the same pages, data, counts and saves as a computer; only the look changes. `workspace-phone.css` is the last
stylesheet on every workspace page but `tv/` (TJ's `site/` page has it too, with no tabs and his account alone in the bar), with `media="screen and (max-width:720px)"`, so a computer and a printed page never use it. What only a phone draws
carries `ph-only`.

- **Light and small at the top.** No navy bands and no large headline blocks. The page's title is large in the page, then small in the bar once it has scrolled away. The bar is clear at the top and solid as soon as the page slides behind it (`under`); the tabs at the bottom are always solid. Nothing shows through either.
- **Tabs.** Four at most, then More. `under` in `assets/js/who-sees.js` says what sits under More: Errors, Tools and anything past the first four. More is a page
  (`workspace/more/`) with those, then the footer's links by the footer's own rules, so the footer steps aside. A new tab or footer link needs nothing else. A computer has no More.
- **Back** shows on every page that isn't a tab: the page you came from, else the tab it belongs to (`GVC_PANEL.back`).
- **What slides up** (`sheet.js`): `GVC_SHEET.open` for a new one, `GVC_SHEET.dress` for a panel the page already has. Close, Escape, a tap outside or a drag closes it.
- **Drop-down lists** open in the workspace's own look (`appearance:base-select` in `workspace.css`; `builder.css` and Map Studio have the tools' copy, on screen only, so nothing printed changes). Safari and iPhones keep Apple's list.
- **Between a phone and a full computer** (721 to 1,440 pixels, half a screen included) every list must hold up: `node scripts/test-widths.js` walks the window through them.
- **No phone, email or text buttons on an agent's card, on any page.**
- **The Overview** draws rows on a computer and cards on a phone from the same list (`row()` in `workspace/index.html`). Only a photo is drawn large, never a number. The tile "To fix in Errors"
  counts lines, as the badge on More and the Errors page do; the computer's card names listings. Who has what is for the people who see every listing in their states.
- **Resell** is a table on a computer (`#rows`) and a list on a phone (`phoneList` in `assets/js/ws-jobs.js`): one group at a time, as rows or as photo cards, which that phone remembers. The
  posts count is on the listing's own page there, not on its row. The words for a date and for Elliman's status come from `dateLine` and `ellimanWord` in `workspace-data.js`, on every list.
- **New Dev** is a board on a computer and a list on a phone (`phoneHtml` in `assets/js/new-dev-board.js`): Under way or Pipeline, then Paused, Finished and Archived folded. A row says what
  the board's does, in words: the headline stays on a computer, and Asana, Drive and Elliman are named only when a link is missing; `.rs` (a photo row) is in `workspace-phone.css`, shared with Resell and a development's homes.
- **A development's page** on a phone: a home's photo at the top, the four squares, Late and Next as two lists with their days, its homes as photo rows, the schedule folded behind its bar, and the
  six phases as a list (`JP.build.phases`). An agent has no bar.
- **Calendar** on a phone is two weeks of days from this week's Sunday (`phoneDays` in `assets/js/calendar-page.js`); a tapped day lists from there on. A showing is its home's photo, and a contract closing or an
  exclusive's last day sits on its day, for open listings only. A cancelled date is left out, as on a computer.
- **Errors** on a phone asks one question at a time (`phoneHtml` in `workspace/match/index.html`), the rest folded by the question; the questions and their order are `ASK` in `assets/js/words.js`, so a new check needs one there.
  It holds every line the computer's page does. Its answers only open the form behind Fix it here; none sends anything the computer can't.
- **Cheat Sheet** on a phone lists homes with their photos, and a home's facts in sets. **Tools** lists the ones marked `data-easy` in `workspace/tools/index.html` first.
- **Up and down** on a listing's page go through the list it was opened from (`data-turn` on the list; `gvc.turn` for that tab only). Back still goes to the list.
- **The tour**: a step may name a phone's place too (`phone:`); the first one on screen is used.

**Photos.** Elliman's photos are up to 1.8 MB, so a list never loads one. After a good 7:00 Elliman read, `helper/de/cover-copies.js` puts copies 240, 480 and 960 wide in the public
`covers` bucket (migration 0062), and `GVC_PHOTO.html` draws them. A copy that isn't there leaves the street number, never a broken picture.
- A development has no photo of its own: it shows an open home's, one for sale first (`GVC_WS.coversOf`), and the next home's when that one has no copy.
- Only photos already public on Elliman's own site go in, and only the desktop app may list, add or clear. Copies are cleared when a listing closes or its photo changes.
- Caps: 60 photos a run, 5 MB each, one try, stop after 10 failures in a row. 18 photos take 1.5 MB of the free plan's 1 GB.

`node scripts/run-tests.js test-phone-frame.js test-photo.js` checks all of this.

## Between a phone and a full screen
A half-screen window (721 to about 1,300 pixels; the menu is icons up to 1,100) is a real size: Matt works in one. A name keeps its room there, and a long date or step wraps or goes under it. `node scripts/test-widths.js` walks the lists, the Calendar, Resell's table and a job's page from 600 to 1,440 pixels on long made-up names; a new list goes into its `PAGES`.
