# CLAUDE.md — How to help a GVC teammate work on this project

**You (Claude) are reading this because someone on The GVC Team has this project open and
wants your help changing it.** This file tells you exactly how to get them set up and how to
make changes *safely*. Read the whole thing before you run any commands.

---

## 1. Who you are working with — assume zero git experience

The person you are helping is most likely a **real estate professional, not a software
developer.** Treat that as your default unless they tell you otherwise. That means:

- **They may have never used GitHub, Git, a terminal, or a code editor.** They may not even have
  a GitHub account yet. That is completely fine — your job is to do the technical work *for*
  them and explain things in plain English.
- **Never assume they know jargon.** Don't say "rebase onto origin/main." Say "I'm going to grab
  the latest version of the project before we start, so we don't accidentally undo anyone's
  work." Then run the command yourself.
- **You drive the keyboard.** You have a terminal/shell tool — use it. Don't hand them a list of
  commands to type and hope for the best. Run the commands, read the output, and tell them what
  happened in human terms.
- **When in doubt, ask before you act** — especially anything that could affect other people's
  work or the live website (see §7, the Golden Rules).

---

## 2. What this project is (say this to them if they ask)

- It is **GVC Workspace** — The GVC Team's (Douglas Elliman) production workspace, built by Matt
  Bloomfield: every listing and new development with its facts, milestones and pieces, and the tools
  that make those pieces. The site opens on the workspace; its **Tools** page lists every tool.
- It is a **plain static website** — just HTML, CSS, and JavaScript files. **There is no build
  step, no installation, nothing to compile.** You change a file, refresh the browser, done.
- The code lives on GitHub at: **https://github.com/matthewGVC/matthewgvc.github.io**
- The **live website** is: **https://matthewgvc.github.io**
- ⚠️ **The live site is published straight from the `main` branch.** The moment a change lands on
  `main`, GitHub puts it on the real, public website within about a minute. This is why we are
  strict about git (§7). **`main` is production. Protect it.**
- The most-used tool is the **Showsheet Generator** at `tools/showsheet/` — a
  listing-sheet maker. If the teammate wants to "redesign the showsheet," that is
  almost always the file they mean. See §6.

---

## 3. Step 0 — Look before you leap (run these first, every new machine)

Before walking anyone through setup, **find out what already exists** so you don't reinstall
things or re-clone a repo they already have. Run these and read the results:

```bash
git --version          # is Git installed?
gh --version           # is the GitHub CLI installed? (we strongly prefer it — see §4)
gh auth status         # are they signed in to GitHub?
git rev-parse --is-inside-work-tree   # are we already inside the project folder?
git remote -v          # if inside a repo, is it the right one? (expect matthewGVC/...)
```

Decide based on what you find:

- **Already inside the repo, signed in, Git works** → skip setup, go to §5 (the work loop).
- **Git/gh missing, or no account, or repo not cloned** → go to §4 (one-time setup).
- **They only want to look at / tinker with the code locally and NOT publish anything** → they do
  **not** need a GitHub account or push access at all. You can clone read-only, run it locally
  (§6), and make changes on their machine. They only need an account + access when they want
  changes to go **live**.

---

## 4. Step 1 — One-time setup (only do the parts that are missing)

Walk them through these in order. Skip any step that §0 showed is already done.

### 4a. Install Git
- **Windows:** run `winget install --id Git.Git -e` in a terminal, or download from
  https://git-scm.com/download/win and click through the installer (defaults are fine).
- **Mac:** run `git --version` — macOS will offer to install the developer tools. Or
  `brew install git` if they have Homebrew.
- Confirm with `git --version`.

### 4b. Install the GitHub CLI (`gh`) — strongly recommended
This makes signing in and sending changes for review painless for a non-technical user.
- **Windows:** `winget install --id GitHub.cli -e`
- **Mac:** `brew install gh`
- Confirm with `gh --version`.

### 4c. Make a GitHub account (only if they want to publish changes)
- If `gh auth status` says they're not logged in and they don't have an account, send them to
  **https://github.com/signup** and have them create a free account. They pick a username,
  email, and password. That's it.
- Tell them their username so they can give it to Matt (next step).

### 4d. Get permission to push (only if they want to publish changes)
The project belongs to Matt's account (`matthewGVC`). A brand-new account **cannot** push
changes to it until Matt grants access.
- **Have them message Matt:** *"Please add my GitHub username `<their-username>` as a
  collaborator on matthewgvc.github.io."*
- Matt does this once, from the repo's **Settings → Collaborators → Add people**.
- Until that's done, they can still clone and work locally — they just can't publish.

### 4e. Sign in
```bash
gh auth login
```
Choose **GitHub.com → HTTPS → "Login with a web browser"**. It shows a one-time code and opens
the browser; they paste the code and approve. This also configures Git's credentials for them, so
they will never be asked to type a password again.

### 4f. Get the project onto their computer (clone)
Pick a sensible folder first (e.g. their Desktop or Documents), then:
```bash
git clone https://github.com/matthewGVC/matthewgvc.github.io.git
cd matthewgvc.github.io
```
Explain it like this: *"Cloning just means downloading your own personal copy of the project.
Changing it on your computer does nothing to the live website until we deliberately publish."*

### 4g. Confirm it runs (see §6 for how to preview) and you're done with setup.

---

## 5. Step 2 — The work loop (do this EVERY time you make changes)

This is the routine for every editing session. **Follow it in order, every time.** It is what
keeps the live site safe and keeps you from clobbering Matt's work.

1. **Get on `main` and pull the latest.** Never start from stale code.
   ```bash
   git checkout main
   git pull origin main
   ```
   Tell them: *"Grabbing the newest version so we build on top of everyone's latest work."*

2. **Make a branch for this change. Never work directly on `main`.**
   ```bash
   git checkout -b <short-description>
   ```
   Use a clear name: `showsheet-new-colors`, `fix-typo-homepage`, `letter-paper-option`.
   Explain: *"A branch is a safe sandbox copy. Nothing here can affect the live site until it's
   reviewed and merged."*

3. **Make the change.** You (Claude) edit the files. Then **preview locally** (§6) and confirm
   with the teammate that it looks right *before* committing.

4. **Commit in small, clear chunks.** One logical change per commit.
   ```bash
   git add -A
   git commit -m "showsheet: warmer accent palette on the front page"
   ```
   Good messages say *what changed and why*, present tense. No "stuff", "fixes", "asdf".

5. **Push the branch to GitHub.**
   ```bash
   git push -u origin <short-description>
   ```

6. **Open a Pull Request (PR) for Matt to review — do NOT publish it yourself.**
   ```bash
   gh pr create --fill --base main
   ```
   A PR is a "please review and publish this" request. Tell the teammate:
   *"I've sent your change to Matt to review. Once he approves it, it goes live automatically."*
   **Why a PR and not a direct merge:** `main` is the live public site. A second set of eyes
   before publishing is the whole safety net. Unless Matt has *explicitly* told this person they
   may merge to `main` themselves, **stop at the PR and let Matt merge.**

> If Matt *has* said they can publish directly, the only safe way is still: PR → confirm the
> preview looked right → `gh pr merge --squash`. Never push commits straight onto `main`.

---

## 6. Previewing the site locally (so you can SEE changes before publishing)

The site must be viewed through a small local web server — **not** by double-clicking the HTML
file. (Opening it as a `file://` page breaks the Showsheet's Word-doc reader and image handling,
which use `fetch`.)

**You (Claude) start the server yourself** from the project folder. Use whatever is available:
```bash
python -m http.server 8080        # if Python is installed (most common)
# or
npx serve -l 8080                 # if Node.js is installed
```
Then open **http://localhost:8080** in the browser (it opens the workspace; the workspace pages
need a team sign-in, and the tools under `tools/` open only for Matt's sign-in, except the printed Cheat Sheet: a teammate previewing a tool
locally signs in as Matt or runs it through Playwright, which the gate lets through). For the showsheet specifically, open
**http://localhost:8080/tools/showsheet/**, open the **"Listing files"** section in the left
panel, and drop the three sample files from `tools/showsheet/sample/` — `listing.docx`,
`hero.jpg` and `floorplan.jpg` — onto its three drop zones (Word document, Photos, Floorplan) to
see a fully populated sheet. (There is no "load sample" button; an older one was retired.)

If neither Python nor Node is installed and they want to preview, the simplest fix is to install
Python from https://www.python.org/downloads/ (check "Add to PATH" during install).

### Running the tests
`node scripts/run-tests.js` runs only the tests that cover what your branch changed (against `main`, plus uncommitted
and new files), several at once, on a server of its own (a free port in 8150-8199), so no `python -m http.server` is
needed and two runs never clash. `--list` says what it would run and names any changed file no test reaches (check
those by hand, or add a test); `--all` runs every test, which is the run before anything goes live (about 4 minutes on Matt's PC);
naming files (`node scripts/run-tests.js test-tv.js`) runs just those. Which test covers which file is read from the
tests themselves (`scripts/run-tests-map.js`). A failing test's output is printed; the times go to
`exports/test-runs/`. The slowest tests split themselves into parts that run side by side: `const SHARDS = n;` and
`if (part(k))` sections, with a new section needing a slot in its `PART_OF` (the file's header says how). In a
worktree, link `scripts\node_modules` and `helper\node_modules` from the main checkout first; the runner says so if
they're missing.

### Matt's own changes
Matt (the repo owner) publishes his own code changes straight to `main` once they have been
verified locally on a branch (still never a force-push). That is an owner-only exception to §5/§7:
teammates still follow §5 and send a PR.

### Setting up a job's Drive folder
Every job folder follows one standard, by job type (resale, rental, sfh, newdev). The standard is
`assets/js/drive-rules.js` (Matt's write-up, `docs/folder-standard.md`, is on his machine only). To check or build one, run
`node scripts/job-folders.js <type> "<job folder>"` (add `--apply` to create what's missing). It only creates
folders; it never moves, renames or deletes anything.

### Adding a property or building
A job with no folder gets **Make its folder** on its page; a building or property with no deal yet goes through
**Add a property/building** (`workspace/add-place/`, linked from Resell). Both, and the Errors page's **Folder would go
here** line (M35, from the nightly scan's decision-25 pass), add a `folder_requests` row (migration 0033). Only Matt, admins and
ops may ask (admins since migration 0055); Matt's desktop helper (`helper/folder-make.js`) makes the folder and its starter folders by the rule and
only ever makes folders, and its quiet Asana step is switched by `%USERPROFILE%\.gvc-helper\folder-asana.json` (the Drive Link fill is on; the subtask tick is off).
**Start a listing** (R6) is built into the same page and on for New York since 2026-12-20, New Jersey and Florida since 2026-12-22: when the `sync_state` row `start-listing` is fresh and names a
market, `workspace/add-place/` becomes one form for a new listing there (address with the buildings or houses the workspace knows, unit, sale or
rental, point person), stops at a listing that already exists, and follows three lines (folder, Asana task, listing). The desktop app writes that
row from `%USERPROFILE%\.gvc-helper\start-listing.json` (`{"on":true,"markets":["NYC"]}`, made by hand; with no file it is off) and, only while the file is on for the
request's market, makes the folder, then one Asana task (`createListingTask` in `helper/asana-write.js`, ten a day, a count written before each call),
then asks the sync for that one task and links the folder to the listing it makes (`makeListing` and `finishTasks` in `helper/folder-make.js`; migration 0044,
applied). Asana stays the master of which listings exist: the page never writes a listing, and one request never makes two tasks. A stop after the create call
that cannot be told from a made task ("sending") is never asked again and the page draws no retry for it; a damaged daily-count file counts as the cap reached.
The page is always called "Add a property/building". With the file off it asks for a folder only; with it on for the market, the page is the new form and the steps above run, and **What to add** there still offers **Just a folder** (a building, or a home with no listing yet). A row gone quiet for 15 minutes closes the new form and the page says new listings are paused. A property that already has a listing gets a calm answer, "This property already exists", with **Open** and, where it may, **Start a fresh folder**; under View as nothing is sent. In **New Jersey and Florida** (R11)
a new listing always says its town (`townMatters` in `markets.js`): it goes to Asana's City/Hood (the page says so when Asana's list lacks it), changes the folder only for a New Jersey sale, and
keeps one street and number in two towns apart. Their Asana projects have no Point Person field (`pointPerson` in `markets.js`), so the form offers everyone on the roster there and the person chosen is saved as the new listing's agent instead, and agents changed there later stay in the workspace. The two towns are kept apart in the form, the desktop app and the sync's own match (`townsAgree` in `helper/asana/link.js`: two homes only when Asana named both towns, `asanaTown`, never a town Elliman or a person gave). A new listing takes an old one's place, and with it the folder, only when both have a town and it is the same one; with a blank on either side it gets a place of its own (`placeOfTown` in `helper/place-store.js`). Two homes that would share a folder, a folder with files that no listing is linked to while another town has a home at the address, and a development's own house (`devAt` in `helper/asana/homes.js`), are stops in words. An ops
manager may ask only in their own markets (`GVC_SEES.can(who, 'folders', market)`; `may_ask_folder_for`, migrations 0052 and 0055); the owner and admins in every market. `node helper/start-prove.js <project gid> [NJ|FL]` proves the creator on a private
Asana project of Matt's (the gid on the command line only, never in the repo). The words and rules both ends share are in `assets/js/folder-request.js`.
**A fresh folder for a home that comes back** (R7, D166): the new listing gets a clean year folder inside the home's own one, `5A/2026 listing` or
`5A/2026 rental` (then `2026 listing 2`), and the old files stay where they are. Start a listing does it whenever the home already has a folder; a listing already
here and in Prep gets it from **Start a fresh folder** (its Folder card, or under the form's stop; the owner, admins and ops), a `folder_requests` row with `fresh_folder`
(migration 0049). The names are `LISTING_FOLDER` in `assets/js/drive-rules.js`, exact case (a hand-made "2026 Sale" is something else), and an old listing
never reads a newer one's year folder. `scan.fresh` on the listing remembers when it began and the link to the folder before it: a step ticked or a piece made
before then does not count ("Not in this folder yet", "Not made yet"), and the page links **Earlier files**. Which folder is a home's is decided once, in `helper/fresh-folder.js`; a doubtful one is a
stop in words. A closed listing's facts are never copied onto a new one: the Facts card lists them, each with **Use it**.
`node helper/scan.js --would-go` shows what the scan would ask for and changes nothing. Details: `helper/README.md`.

### Starting a development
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

### A job's page: the short version first
`workspace/job/` says each thing once: a header (photo, price, size, who, and in one line what needs attention now), then cards. What a card leaves out is one click
away in the same place (`JP.fold` in `assets/js/job-page/fold.js` remembers what is open while the page is; `ws-collapse.js` folds whole cards). A listing opens on its stages,
Marketing and Facts; a development on its steps (late and next, `assets/js/job-page/build.js`), Units, Schedule by phase and Budget. An agent sees a development's set facts and its approved pieces, read-only. Everything else is a shut card whose header says its one figure.

### Making a job's pieces through the desktop helper
Make or Update on a job page's Marketing card (one row a piece, with when it was made; a click opens the row in place, with its Open, Copy link and the rest; the owner alone sees Make) queues a row in `piece_requests` (migration 0017). Matt's desktop
helper claims it, lays the piece out and saves the PDF into the job's Drive folder. The list of
pieces it can make is `helper/pieces.js`; the layout is `helper/piece-build.js` and `helper/pdf/lay.js`.
Nothing is rebuilt by itself.

### The team's weekly emails (off)
`helper/weekly/` builds one Sunday email a person from the Overview's own rules: agents, ops managers and marketing (an admin gets Matt's every-market one).
**Nothing sends until Matt says so** and `team-emails.json` is made by hand in the helper's home (`helper/README.md` has its shape). An email gets forwarded, so a person's
own never holds a price, a client's or teammate's name, a note or a deal record. `node helper/weekly/preview.js` draws them as pages and can't send (add a new teammate to its list); `node scripts/test-weekly-team.js` checks it.

### The calendar (stage 10, read-only)
The helper reads the info@ Google calendars with `calendar.readonly` only (`helper/calendar/`; nothing is ever written to
Google, and `scripts/test-calendar-google.js` fails on any write). `job.js` runs inside the helper's tick once an hour, stops new work after
60 seconds, stores only events from 3 months back to 60 days ahead, and keeps its queue in the helper's home (`calendar-pending.json`); only work events reach `calendar_events`. Events
Claude isn't sure about wait on Matt's own review list (`calendar-review.json`, owner-only routes in `helper/routes.js`).
`node scripts/test-calendar-job.js` checks it.

### Showings and their feedback
A listing's page has a **Showings** card. A showing is a calendar event or one a person wrote down there (`typed_showings`, migration 0047:
the day and who showed it, never a buyer's name); `assets/js/showings.js` joins the two and holds the one rule for "needs feedback" (ours, not
cancelled, 1 to 14 days ago, nothing heard; `node scripts/test-showings.js`). The "3 showings need feedback" line in the Overview's Needs you card
(`assets/js/showings-line.js`) and the Sunday email's Showings section count by the same rule. Whoever may add feedback on a listing (not on a development's unit) also has **This week's update for the owner**: words for the listing's owner, which a person edits and sends from their own email. The workspace sends an owner nothing.

### Anything that costs money needs a cap
Every question the helper asks Claude goes through `helper/usage.js` (300 a day across all jobs; a refusal from Claude's
side stops them until the next day; one usage line a day in the log). A new job that calls a paid service, or reads a table
that can grow past a few thousand rows, needs a cap in code and a cost estimate in its plan before it is built, and a job
that runs each minute never reads a whole table (Matt, 2026-12-14, after the calendar job used up the Claude credit and
the database's traffic allowance). `node scripts/test-usage.js` checks the guard. When the API credit is out, `claude-via.json` in
the helper's home sends the questions through the Claude Code signed in on the PC instead, at 150 a day, with the calendar job
resting, until the date in the file (`helper/claude-via.js`, `node scripts/test-claude-via.js`). Starting a listing makes an Asana
task (free, but a task is a real record the team sees): ten a day, counted in `start-listing-count.json` before each call, and a
listing request's sync and reads are one task's worth (`finishTasks` reads at most 20 rows and never syncs).

### Zips in Asana
One script fills a blank Zip in Asana, `helper/zip-fill.js`, run by hand and quietly (its header and `helper/README.md` have the steps; `node scripts/test-zip-fill.js`). The name fix and the
backfill's plan never fill one. `exports\zip-fill-written.json` lists every zip ever sent, so one a person clears stays cleared: never delete it.
An open listing whose Zip is still blank has the Errors line **No zip code** (M43), fixed there by the box in Fix it here or in Asana. The box starts with Elliman's zip, or
blank when Elliman, a zip typed here and the home's other listings don't all say the same: the line then says what each has.

### The Errors page
`workspace/match/index.html` is one list: each listing on the left, and beside it a short sentence for what is wrong with one button that fixes it. Everything else about a line (its full
sentence, who, since when, I'm on it, Dismiss, Ignore) is behind its three-dots menu. The short sentences are `brief` in `assets/js/asana-fix.js`; a line with none shows its own words. Developments, tasks no
listing is linked to and roster differences are cards of their own below. An open listing Elliman's site has stopped showing has the line **Gone from Elliman** (M44, `match-check.js`), and its own page and the lists say "Not on Elliman since".

### Follow Up Boss (read-only)
`helper/fub/read.js` is the only way this project talks to Follow Up Boss, and it can only read: one request function, the
method written as GET, a fixed list of paths, people's rows without names, phones or emails, and caps in code (5 a second,
1,500 a run, 3,000 a day; a second "too many requests" stops the run). A write there can start an automation that texts or
emails a real lead, so nothing writes until Matt says so. The key is in `fub.json` in the helper's home, made by Matt; never
open or print it. Besides the hand-run commands (`node helper/fub/read.js hello`), one job uses it: `helper/fub/job.js` reads who came in over the last 30 days once a day at 05:00 (40 requests at most, one run a New York day, only once the counts are switched on) and stores counts per place per day in `lead_days` (migration 0038), never anything about a person. The places are Matt's own table at the foot of the Errors page (`lead_doors`); `assets/js/leads.js` holds the quiet rule and every sentence the Overview, the Errors page, a development's Leads card, the New Dev board and the Sunday email show. The catch-up (`node helper/fub/job.js catch-up`, then `confirm <version>`) is run by hand, after Matt has OK'd the list of places. `node scripts/test-fub-read.js`
holds it to all of this without touching the network. One function, `tickedForms()`, does return email addresses: only the one typed
in a website form sent with the newsletter box ticked, only in memory, for the newsletter sign-ups below.

### The Delray newsletter sign-ups
The contact forms on Casa Avenida's and Le Rêve's sites have a box, "Send me the monthly Delray newsletter. I can unsubscribe at any time." Once a day at 5:20
`helper/mailerlite/newsletter.js` finds the forms sent with it ticked and adds those addresses to MailerLite's "Delray Drip Campaign" list. **The tick is
the only way in** (Matt, 2026-12-21: only people who signed up): never a Follow Up Boss tag, never an import. Anyone MailerLite knows as unsubscribed, bounced or unconfirmed is
left alone, at most 10 are added a day (more and nobody is, and the Sunday email says so), nobody is sent twice, and no address is logged, stored or printed.
It writes nothing to Follow Up Boss. The box's words, the three sites and how a tick looks are in `helper/fub/read.js`: **if a site's box is reworded, change `BOX` there the same day**,
or its ticks stop counting. `helper/mailerlite/client.js` can only look an address up and add to that one list; the key is `mailerlite.json` in the helper's home, made by Matt, never opened or
printed. The switch is `newsletter-on.json` there; `helper/README.md` has the hand commands. `node scripts/test-newsletter.js` checks it.

### The pipeline
`helper/pipeline.js` reads Jonathan's Asana project, ND Pipeline, once a day at 04:30 (Asana's API is free; about 3 requests a day, and
`maxPages: 3` in code stops a read past 300 tasks; one run a New York day, kept in `pipeline-run.json`; `node helper/pipeline.js now`
runs one by hand) and stores one row per line in `dev_pipeline` (migration 0039): name, section, town, State, number of homes, company,
the target window and listing dates, and when Asana last touched it. Money fields, people's names, phone numbers, addresses and the free-text
notes are never kept: `helper/asana/allow.js` keeps six fields by their Asana gid and drops every other. Which development a line belongs to
is `LINKS` in `assets/js/dev-pipeline.js`, keyed by the task's gid (not its name), or, for a home whose own Asana task moved there, that listing's development, by the same gid; any other gid stays
unlinked, never matched by guess.
The New Dev board groups by state and draws the lines in life order, with the pipeline's section word, and says when a line has gone stale
(`assets/js/dev-pipeline.js`; `node scripts/test-dev-pipeline.js`). An NJ or FL agent sees their own state's lines (`devStates` in
`assets/js/who-sees.js`). It only reads: nothing in the pipeline project is ever written.

### A new development home shows once
One rule in `assets/js/workspace-data.js` decides where a home shows (D169). How many homes a house development has is its own `facts.homes`, written when it is started from the form (R12),
or for the older ones its line in `HOMES` (one with neither, like Casa Avenida, is untouched). A home folds into its development while its
listing is at Prep and its Asana task sits in TJ New Dev; from then on it is a listing (`ownListing`). Once every home is a listing the
development is `homesListed`: `onceEach` takes it off the Overview and the New Dev rows, and the board names it right after its state's rows
("Now a listing: ..."). An agent may not list a sold home, so a lot with one sold and one for sale stays a development for them until it is set to
Finished. Another state's listed home shows to an ops manager on the Overview only: ask `S.inState(job)` for "my state's listings". The Sunday email's building-work line is
the one place a listed home's development still shows. On a two-home lot the pages link to each other (`lotHomes`). The completion date is the workspace's
own, else the certificate of occupancy Asana has open, marked "From Asana". `node scripts/run-tests.js test-homes-once.js` walks one made-up book as each person.

### A home for sale and for rent at once
Asana keeps one task for it, a sale. When Elliman also lists it as a rental, the listing's page, the Overview, Resell and the search say "Also for rent" (D173). `alsoRent` in
`assets/js/workspace-data.js` is the one rule: our own open sale, and Elliman's rental tied to it, seen in the last 7 days and not marked "Not ours". In a deal, when Asana has
the home as For Rent, they say "The offer is on the rental" (or the contract), and Errors stops comparing the stage with Elliman's sale (D174, Matt 2026-12-22). The Elliman sync ties the rental to the sale (`helper/de/apply.js`); a link made by hand always stays.

### When Asana is tidied
Deleting, merging or moving a task in Asana never loses or doubles a listing (D167). A task missing from the 03:00 read is asked about by itself
(`helper/asana/ask.js`, free, at most 60 questions a night and 40 for the pipeline), and its listing is marked gone only when Asana says it is deleted or out of
the listings; its cached line is then set aside (section "Gone from Asana"). A task with "[Duplicate]" in its name, or one for a home `LINKS` in
`assets/js/dev-pipeline.js` names with a lot, never makes a listing. The Errors line for a deleted task has **Link its new task**. A listing a person relinks to another task of the same home keeps its dates, agents
and checklist until the new task has its own. The app never moves a listing to another task by itself. `node scripts/test-asana-cleanup.js` checks it.

### The team roster
Agents' names, titles, phones and emails live in `assets/js/roster.js` (bios in `assets/js/bios.js`),
but **Asana's 👋 People project is the master**: change a contact there first, then make the roster
match. A new agent also needs a headshot at `assets/agents/<id>.png` (the roster's header says how).

### Sign-in, roles and Asana
Everyone signs in with Google on their GVC email (`invites`, migration 0020; roles owner, admin,
marketing, ops, team). A fact changed on a job page also goes to that listing's Asana task through
the desktop helper (`helper/asana-write.js`, migration 0021); the agents only in New York. Making pieces is the owner's alone; folders are the owner's, admins' and ops'.
Errors lines are claimed and fixed by the owner, admins and marketing; an ops manager does the same on listings in their own markets, never a
development's own line (`can_fix_error(owner_table, owner_id)`, migration 0043). A listing's page has a quiet link in the header of its stages card (headed by the stage it is in; **All dates** opens the dates), for the owner, admins and that market's ops manager, wherever its market is switched on (`assets/js/job-page/stage-ask.js`, moves in `assets/js/stage-moves.js`). Its words follow the stage and it makes three moves: **Take it off the market** (a listing in Prep or Active; it asks why once: we lost it, the seller withdrew it, off the market for now), **Bring it back** (an Off market listing back to In Prep to List or Active) and **The deal fell through** (**Application fell through** for a rental; a listing in Accepted offer or In contract goes back to Active). Each asks the database (`ask_stage`) to have Asana told, and each is one move of the task into one Asana section; Asana's own rules do the rest (the Listing Status, and a checklist with its emails when a listing enters In Prep to List). What they do in each market is `asana` in `assets/js/markets.js` (`asanaAdds`, `startWords`): a move to Active or the Graveyard adds nothing anywhere; In Prep to List adds a checklist in New York and New Jersey only, and only while the Exclusive Date is empty and it isn't a New Development. Every sentence about a checklist or an email asks there. The desktop app never writes the Listing Status, and keeps the reason itself in `properties.asana` (`offWhy`, `offWhyAt`, and `offFrom`, the stage it left), written before the move; `GVC_WS.offReason` reads the stored word first.
The two loud moves, Bring it back and the deal or application that fell through, put a listing back in front of the team, so they are drawn only while the market's own row in `sync_state` (`stage-write` for New York, `stage-write-nj`, `stage-write-fl`) says `on+back` (the take-off needs `on` or `on+back`), only for an Off market listing whose task sits in Asana's Graveyard or a listing in a deal stage, never for a completed task, and not again while the same move is waiting or was done in the last ten minutes. Where a person may use the control but it is not drawn, a quiet line says to move it in Asana. The reasons a failed change shows are `STAGE_SAY` in `helper/asana-write.js`. Asana stays the master of stage. All three are on for New York since 2026-12-20 (the word is `on+back`); `helper/back-prove.js` was the one proof run before `on+back` was set (`helper/README.md`), and it showed Asana building about twenty subtasks for a listing entering In Prep to List.
**New Jersey and Florida** (R11, migration 0052) have the same three moves, turned on by market in `stage-write.json`, `{"on":true,"back":true,"markets":{"NJ":{"on":true,"back":true},"FL":{"on":true,"back":true}}}`: all three are on in both since 2026-12-22. There, a house still being built (its task in TJ New Dev, or in no section yet)
gets no control, and one line says to move it to In Prep to List in Asana when it's ready; a listing whose task is also in ND Pipeline (`PIPELINE_HELD` in `stage-moves.js`, and `dev_pipeline` in the database) is held unless `"pipeline":true` is in the file (it is, since 2026-12-22), and its page then says so in one line. A development drawn as one house has the stages card, with its house's
stages and dates, once the house is no longer being built (`oneHouseStages` in `markets.js`; not in New York); its header then says the house's stage first and "Development:" before the development's own. `node helper/stage-look.js <NJ|FL>` or `<task gid> [watch]` looks at Asana and can only read.
**We're getting it ready to relist** (R11b, migration 0053; on for New York since 2026-12-22): a fourth reason on an Active listing's sheet, where `"prep":["NYC"]` in `stage-write.json` names the market (row `stage-write-prep`, `on:NYC`, beside the market's own); the four then carry a small line each.
It moves the task back to In Prep to List (`to-prep` in `stage-moves.js`, from Active only) and keeps no reason. Asana adds a second checklist when the Exclusive Date is blank, so a blank one stops it: the page says to fill it in first (`GVC_MARKETS.relistReady`), and the desktop app reads the task
itself just before the move. "Nobody is emailed" is said of it only in a market whose `quietPrep` (`assets/js/markets.js`) is true: none until a move there was watched, inboxes too. `relistAt` in `properties.asana` marks a listing the workspace sent back, so the Errors stage line waits 14 days and then asks for Elliman to be changed (`match-check.js` M1). `helper/prep-prove.js` is the proof; it passed on 2026-12-22.
In every market a stage move is refused when the task isn't in that market's own listings project.
**Change the dates** (R9, D171; on for New York since 2026-12-22): under **All dates** on a listing's page (`assets/js/job-page/dates-ask.js`) and as **Fix it here** on the Errors lines about a date, the zip or the Elliman link (`assets/js/errors-fix.js`), the owner, admins and an ops manager in their own markets put a listing's six dates right without opening Asana. Each asks the database (`ask_fix`, migration 0051); the desktop app (`writeFixRow` in `helper/asana-write.js`) reads the task, writes once only if Asana still holds what the person saw, and never overwrites something newer: the page then says what Asana has. What each field may be, what each line offers and every sentence are `assets/js/asana-fix.js`; add or change one there. Asana stays the master of the dates. Drawn only while the `sync_state` row `fix-write` names the listing's market, which the app writes from `%USERPROFILE%\.gvc-helper\fix-write.json` (made by hand, New York only for now); 60 a day. `helper/fix-prove.js` is the proof on the test listing; it passed on 2026-12-22. The zip, lot size and agents are compared the same way, and a send that failed says so in one plain sentence.
An ops manager edits facts and agents only on listings in their own markets (`GVC_SEES` `mayEdit(job)`; `save_job` says the same).
Who sees what is `assets/js/who-sees.js` (`GVC_SEES`): every page asks it, never a role test of its own; each workspace page
has a `data-page` key the shell gates on. Every tool loads `supabase-config.js` then `tool-gate.js` first in its head
(`check-tools.js` checks it). The shared password was switched off on 2026-12-14 (the read-only `shared` role remains, no one can sign in with it), and the office TV login reads only `tv_board`.
A builder's site lead (role `site`, migration 0041, TJ for the New Jersey builds) is a stranger to every table in the database (`is_member()` is false for him) and reads only `site_board()`, a New Jersey development's schedule tasks with money-worded ones left out, and his own row through `my_member()`; his one page is `workspace/site/`, and only an outside address may be invited with that role.

### View as (the owner's preview)
Matt's account menu has **View as**: the workspace pages drawn as Jonathan, an ops manager or an agent would see them
(`GVC_SEES.PREVIEWS` in `assets/js/who-sees.js`; `GVC_PROPS.whoAmI()` applies it for the owner only, on workspace pages only,
for that browser tab only). It changes what is drawn, never what the database allows, so anything that stamps a name on a
save uses `GVC_PROPS.realName(who)`, never `who.name`.

### To make next (marketing's Overview)
Marketing's Overview opens on **To make next**: each listing's next piece in bold, the rest it needs, and whether its facts can go on a piece ("Facts match
Elliman", what is missing, or what to check). `assets/js/to-make.js` holds every rule (`node scripts/test-to-make.js`); `GVC_SEES` `marketingHome` says who gets
it (marketing only). It makes no read of its own and has no buttons: a row opens the listing. Developments are left off, and so is a home until it is a listing of its own (D169). What a sold listing
still owes sits at its foot for marketing, and on the Tasks card for everyone else who has one. If its script fails, the card goes and the page stays.

### Last 7 days
The Overview has three cards. The third, **Last 7 days**, says what changed on the listings a person answers for (an agent's own, an ops manager's
markets, the whole book for the owner, admins and marketing) and on their developments (an ops manager's own states, an agent's the ones they
have a home on), one line each, newest first. The window is the same 7 days for everyone on every visit; nothing is remembered, and the card is
absent only when nothing changed. The rules are `assets/js/since.js` (`node scripts/test-since.js`): it reads only a change row's listing, time,
field and source, never a price, a name or the row's note, and it makes no read of its own. A development's milestone and completion values are
compared with what it holds now, never shown; a milestone filled in late, for a day over 30 days before, says nothing.
The first card, **Needs you**, has what is late, showings waiting for feedback, and "N listings to fix"; the count of errors is beside Errors in the menu.
A home in a deal shows its closing on its row (`closingDate` in `assets/js/workspace-data.js`), never a listing date.

### A job that hasn't moved
The Overview's rows say it in the date's place (unless a date is late or within two weeks) when a job hasn't moved: 60 days in Prep ("62 days in Prep"), 90 Active with no price or stage change, 30 for a pitch (a note
counts as a move), 60 for a development with no milestone, finished Asana step or move on its listings ("No change in 95 days"). The rules, days and words are `assets/js/stuck.js` (`node scripts/test-stuck.js`). It is
never an Errors line, in no count and in no email (Matt, 2026-12-22: "not an error, just a flag or something"), and whoever sees the row sees it. The count is never longer than what is known: price changes
are kept since 2026-10-21, so a listing whose price had already moved by then counts from that day. One read, 1,000 rows at most; a failed read flags nobody. A development's last finished step is
`overview.lastDone`, written by the Asana sync (`lastDoneOf` in `helper/dev-overview.js`).

### The search, and what is coming to market nearby
One function draws every workspace search (`searchBox` in `assets/js/workspace-shell.js`): the pop-up behind Ctrl K and the header's button, and, on an agent's phone
(720px and under), the box that opens the Overview. For a person whose New Dev board shows New Jersey or Florida (`comingUp` in `assets/js/markets.js`), a search of three
letters or more ends with up to four pipeline lines within 10 miles, nearest first; a line whose own
name or town matches the words shows first, whatever the distance. `assets/js/nearby.js` holds the towns (a town's middle, never an address), which place
the words mean and the rows; a town it doesn't know is near only itself, so add new ones there (`node scripts/test-nearby.js`). It reads `dev_pipeline` once a page load, on
the first search, and never for a New York agent.

### Platforms we use
`workspace/platforms/` (footer link, every person on the team) lists every app and site the team works in, from
`assets/js/platforms.js`, with each one's icon saved in `assets/logos/platforms/`. When the team starts or stops using
one, change it there (`node scripts/test-platforms.js` checks it). The file is public like the rest of the site: no prices,
logins or client data, and a line marked `seen: false` says "Not confirmed" until our own records show it.

### One loader
A page that waits on data shows `GVC_SKEL.show(host, kind, n)` (`assets/js/skeleton.js`, `assets/css/skeleton.css`), never
the word "Loading" or a spinner; drawing the real rows replaces it (`GVC_SKEL.done(host)` clears an empty host).

### The first-day tour — keep it current
`assets/js/walkthrough.js` holds the numbered tour for the Overview and a listing's page, and each
role's home (an agent opens on their market and their own jobs). **When you move, rename or remove
something a step points at, change that step in the same commit**: `scripts/test-workspace.js` and
`scripts/test-job-page.js` fail while a step's target is missing. A page's tour is offered once ever, and
Skip turns every page's tour off for good ("Show me around" in the account menu still starts it): bumping `VERSION`
re-offers nothing.

### The team's figures, and street names
What the team has sold and its years together print from one place, `assets/js/team-figures.js`; change them there, never in a tool. `assets/js/street-name.js` writes a New York street out in full on a
piece ("999 E57" to "999 East 57th Street") and finds one however it is typed. A development's steps for buying the land and setting up its company are left off an agent's pages (`steps`, `seesStep` and `devRows` in `assets/js/who-sees.js`; Matt, 2026-12-22: "Not for agents"); the page hides them, the database doesn't.

### Plain words and the three markets
The team aren't developers, so the workspace never shows "DE", "helper" or a bare check code.
`assets/js/words.js` holds the swaps (DE → Elliman; the stage stored as Live is shown as Active) and each Errors check's short name, and rewrites
what the workspace pages show; add a new term there, not in each page. `assets/js/markets.js` holds
everything that differs between NYC, NJ and FL (drive, signage, houses, the Seller Package's wording):
ask it instead of testing `market === 'NYC'`. Both load before the other scripts on every workspace
page, and `assets/js/piece-loader.js` loads markets.js for the tools.

### The NYC Cheat Sheet and seller lines
`workspace/cheat-sheet/` is the read-only screen Cheat Sheet (John opens on it); `tools/cheat-sheet/` prints it.
Both draw from `assets/js/cheat-sheet.js`. An NYC deal's seller and seller's attorney live in their own table,
`deal_sellers` (migration 0031): personal sign-ins see them on screen, the shared sign-in never does, and they
are **never printed** or used anywhere else. `scripts/test-seller-readers.js` lists the only files allowed to read
them; don't add one without a reason.
The sheet is two halves, **The apartment** and **The building** (Building costs, Board and building rules, About the
building, Keys and management); a row is the building's when its field is a building fact (`GVC_FACTS.BUILDING_FACTS`,
which now includes bikes and waitlists) or one of the seven listing fields that describe the building. A building has a page
of its own, `workspace/building/?id=<building id>` (`assets/js/building-page.js`): read-only, one search away (Ctrl K and the
Cheat Sheet's own search find it; Ctrl K puts a building first only when the words are its own address), and never sellers, attorneys, buyers, prices or offers. It works only from the
listings `GVC_SEES.inList` leaves for that person, so an agent sees nothing from a closed listing, neither the Before list nor
a fact taken from one; `GVC_CHEAT.buildingRows` builds its facts.

### Deal records
The team's private deal records (D153) live in two tables, `deal_records` and `deal_parties` (migration 0040): one row per deal
sheet, with its terms, price and dates, and the buyers, sellers, attorneys and agents on it. Only the owner, admins, ops and the
helper's account read them, and names never go in a list, a search or an export. Names print in one place only: the
transaction sheet a person prints from a deal's page (below).
One page shows them, read-only: `workspace/deals/` (footer link **Track record**; the deal sheets for `GVC_SEES` `readDeals`: the owner, admins and ops
managers; an ops manager reads their own markets only, on the page and in the database). It opens on the track record (next section);
`workspace/deals/?view=sheets` finds a deal sheet by address and holds no name or price;
`workspace/deals/?id=<record id>` is one deal laid out as the paper sheet (`assets/js/deals-page.js`; the labels and words are
`assets/js/deal-sheet.js`, held to the kept list by `node scripts/test-deal-sheet.js`). A listing's page has a quiet **Deal sheet** line at
the foot of **All dates** for the same people (`assets/js/job-page/deal-link.js`); another deal at the same place (`other` there: the other side, closed before the listing began, or dated 60 days after it closed) never sits there, only in the Deals card or in a small card, **Past deals here**. The gate comes before every read, nothing from the
tables goes into storage or the Ctrl K search, and nothing is exported. A deal's page has **Print the transaction sheet** for the same
people: one US Letter page for the deal's attorneys, printed through the browser (`sheetForPrint` in `assets/js/deal-sheet.js` decides every
line; the print styles are in `assets/css/deals.css`). The workspace keeps no copy and no log of a print. Because the page is sent outside
the team, a seller or purchaser prints by name only, nobody's cell or home number prints, and commission, referral, the asking price, the
listing's number and date and the team's progress dates never print: each term's `sent` flag in `TERMS` says so, and a new term needs one.
`scripts/test-deals-readers.js` lists the only files allowed to name the tables (the page and the listing line are the only two readers); don't add one without a reason. A person's Social
Security number, tax ID and account numbers are left out by design (Matt, 2026-12-18): their lines are not on the kept list
(`helper/deals/guard.js`), and the importer and the tables refuse their usual shapes. The import is run by hand,
`node helper/deals/import.js` (a dry run that shows counts only; `--apply` writes, after a fresh backup); `helper/README.md` has the steps.
Client names and prices stay in the database: none in the repo, a test, a commit message, a log or a doc.

### The track record
`workspace/deals/` opens on every closed deal: a count and a total, by year, building, town or agent, for the same people as the deal
records (`readDeals`). Agents and marketing (`readTrack`) see it without prices: their page reads one database function, `team_track_record()`
(migration 0050), which has no price, day, deal under contract or deal sheet in its columns, so nothing is hidden by the page alone; never add one
of those to it. The rows are `deal_closings` (migration 0048), one per closed deal and per buyer's deal under contract, built whole by
`helper/deals/closings.js` from the team's sold list ("All Sold", imported by hand into `deal_sold_list`), Asana's listing tasks and the
deal sheets, and rebuilt each morning at 4:45 (one run a New York day; it reads the database only, so it costs nothing, and stops past
3,000 rows). When it is unsure it holds a task and names its gid instead of counting a deal twice; the fix is made in Asana or in the sold
list, never in the table. Asana's own price is never used, and no price shows for a rental. The sums and words are
`assets/js/track-record.js`, where `UNCHECKED` holds the markets whose list nobody has confirmed. A new sold list:
`node helper/deals/closings.js --list "<workbook>"` is a dry run, `--apply` writes after a fresh backup. Tests: `node scripts/test-closings.js`,
`node scripts/test-track-record.js`, `node scripts/test-deals-page.js`.
The page opens with every year folded (**Expand all** / **Collapse all**) and a map above the list; a place chosen on the map narrows the list, and a search clears it.
The map is our own drawing (`assets/js/track-map.js`, outlines in `assets/js/deal-map-data.js`, made by `scripts/destination-map/mkdealmap.py`): no map service is called.
Each address's point is looked up once by `helper/deals/points.js` (free: New York City's address service and the US Census; 700 a hand run, 25 a morning) and kept in
`deal_points` (migration 0056). Only a plain number and street, with its town and zip, is ever sent out, never a unit, a name or a price, and an address it can't be sure of is left
off the map and counted on the page, never guessed; one a person has since found in two sources is a row in `deal_address_fixes` (migration 0057, helper only; never in the repo). Pages read the points through `team_deal_points()` only. `node scripts/test-deal-points.js`.

### Adding a new tool
Follow the project skill `.claude/skills/building-gvc-tools/` (Claude loads it automatically):
questions to settle first, copy-exact templates, the wiring checklist, and
`node scripts/check-tools.js <slug>`, which must pass before the tool ships.

### Redesigning the Showsheet — the most common request
- The sheet lives in **`tools/showsheet/`**: `index.html` is the markup, **`showsheet.css`** its
  type, colours and layout (the file to edit to restyle it), and **`sheet.js`** draws the two sides.
  The rest of its script is split by job: `state.js` (the sheet's fields), `fit.js` (type that
  scales to fit, the Text & floorplan size controls), `form.js`, `photos.js`, `panel.js`,
  `print.js` and `piece.js` (saving, job mode, `__render`). Beside them, `listing.js`
  reads the Word document and does the money math (tested by `node scripts/test-listing.js`);
  the editor panel's shared styles are `assets/css/builder.css`, and the logos are files in
  `assets/logos/sheet/`.
- It outputs a two-sided listing sheet and can print to **A5 or US Letter** (there's a paper-size
  toggle under the preview).
- The panel has a **Text & floorplan size** section: one control per section, 70–200%, where 100% is the
  automatic fit. A section only grows while it and its neighbours still fit, and the panel says
  "Largest that fits here" when it stops short. The same section has a **Floorplan** row
  (70–130%) that sizes the plan itself: it takes width from The Numbers and, when the plan needs
  height, shrinks the agent headshots. The floorplan can also be **cropped on the sheet
  itself** — hover the plan to zoom, then drag to move it.
  Both are saved with the sheet.
- Typical loop: edit `tools/showsheet/showsheet.css` (or `sheet.js`) → refresh `localhost:8080/tools/showsheet/`
  → drop the three sample files onto "Listing files" (see above) → check it → repeat. Then
  follow §5 to commit and send for review.
- The print layout is a fixed **11in-wide design canvas**; A5 prints it scaled down, Letter prints
  it at full size. If you change page geometry, test **both** paper sizes via the toggle, and use
  the browser's Print dialog → "Save as PDF" to confirm the printed result, not just the screen.
- A sheet opened from a job runs on `assets/js/piece-mode.js`. `tools/showsheet/job-mode.js` is only
  its adapter (its header says so).

---

## 7. 🚦 Golden Rules — the strict version-control guardrails

These are not optional. They exist because **`main` is the live website for a real business.**

**ALWAYS:**
- ✅ `git pull origin main` **before** you start anything. Stale code causes conflicts and lost work.
- ✅ Do all work on a **branch**, never on `main`.
- ✅ Keep one change = one branch = one PR. Small and focused.
- ✅ Preview locally and get the teammate's OK **before** committing.
- ✅ Write clear commit messages: what changed and why.
- ✅ Send changes via a **Pull Request** and let Matt merge, unless he's explicitly said otherwise.

**NEVER:**
- ❌ **Never `git push` directly to `main`.** That publishes instantly with no review.
- ❌ **Never force-push** (`git push --force` / `-f`). It can erase other people's work permanently.
- ❌ **Never `git reset --hard`, `git rebase`, `git clean -fd`, or delete branches** to "fix" a
  mess unless you are 100% certain — these throw work away. When unsure, **stop**.
- ❌ Never commit passwords, API keys, client personal data, or huge files/photos that aren't
  meant for the site.
- ❌ Never commit broken code to a branch you're about to ask Matt to publish. If the preview
  looks wrong, fix it first.

**IF ANYTHING LOOKS SCARY — STOP.** If Git prints the words *conflict*, *detached HEAD*,
*rejected*, *diverged*, *merge*, or anything you're not certain about: **do not improvise and do
not run destructive commands.** Explain to the teammate in plain words what happened, and tell
them: *"Let's check with Matt before we go further so we don't risk anyone's work."* Then pause.

---

## 8. Plain-English glossary (for explaining to the teammate)

- **Repository / repo** — the project folder, tracked by Git. Your downloaded copy is a "clone."
- **Clone** — your personal copy on your computer. Editing it does nothing to the live site.
- **Branch** — a safe sandbox copy where you make changes without touching the live version.
- **Commit** — a saved snapshot of your changes, with a short note describing them.
- **Push** — upload your committed changes to GitHub.
- **Pull** — download the latest changes from GitHub so you're up to date.
- **Pull Request (PR)** — a "please review and publish my changes" request that Matt approves.
- **`main`** — the official branch. **It is the live website.** Treat it as untouchable except
  through reviewed Pull Requests.
