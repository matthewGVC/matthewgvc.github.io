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
  almost always the file they mean. See `.claude/rules/showsheet.md`.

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
python -m http.server 8080 --bind localhost  # if Python is installed (most common)
# or
npx serve -l tcp://localhost:8080             # if Node.js is installed
```
Keep the `localhost` part of the command: without it, any other device on the same network can open the whole folder.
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
those by hand, or add a test); `--all` runs every test, which is the run before anything goes live (6 to 7 minutes on Matt's PC);
naming files (`node scripts/run-tests.js test-tv.js`) runs just those. `--clock 2027-06-15T17:00:00Z` runs them
on a pretend day (`scripts/pretend-clock.js`), to see what a new year or month changes; a test whose expected words hold a fixed date pins its own day on its first lines,
`require('./pretend-clock.js').pin('2026-12-15T17:00:00Z')`, so no New Year breaks it (and `--clock` doesn't move it). Which test covers which file is read from the
tests themselves (`scripts/run-tests-map.js`). A failing test's output is printed; the times go to
`exports/test-runs/`. What the tests put in the temporary folder is deleted when the run ends or is stopped; a failed
test's own files are kept, and the run says where. The slowest tests split themselves into parts that run side by side: `const SHARDS = n;` and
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

### Before you change a feature, read its file
Each feature's rules are in a file of their own in `.claude/rules/`. Claude Code opens one by itself when a file it covers is read; if you haven't
seen it, read it before you change or explain that feature, and keep it current when the feature changes. A new feature gets its rules there, not here.

- `new-listings-and-folders.md`: a folder or a listing started from the workspace, a home that comes back
- `start-a-development.md`: the form that makes a development, its folder and its Asana project
- `job-page-and-pieces.md`: a job's page, and Make or Update through the desktop app
- `calendar-and-showings.md`: the read-only calendar, showings and their feedback
- `errors-and-asana-tidying.md`: the Errors page, zips, and what happens when Asana is tidied
- `follow-up-boss-and-newsletter.md`: Follow Up Boss, the lead counts, the Delray newsletter sign-ups
- `developments-and-rentals.md`: the pipeline, a new home showing once, a home for sale and for rent at once
- `roles-and-asana-moves.md`: who may see and do what, stage moves and dates sent to Asana, the switches for each market
- `overview-and-search.md`: the Overview cards, a job that hasn't moved, the search and what is nearby
- `phone-and-photos.md`: the phone's tabs, More, Back and what slides up, and the small copies of the listing photos
- `deals-and-cheat-sheet.md`: the Cheat Sheet, sellers, deal records, the track record and its map
- `weekly-emails.md`: the team's Sunday emails, built and switched off
- `team-website.md`: the listings on the team's public website, updated each day at 9:30 AM New York time
- `asks-and-showsheets.md`: asking a person for a piece, a showsheet made by an ops manager, and what goes to Archive when a piece is made
- `fifty-stop.md`: never more than 50 emails or Asana notices at once, and what every new write to Asana or email must say first
- `shoot-and-video.md`: the day of a listing's shoot, where its footage is, and who OK'd its video
- `showsheet.md`: the Showsheet Generator, the most asked-for change

Always true, whichever file you are in: nothing is written to Follow Up Boss or to the calendar; Asana stays the master of which listings exist, their stage and
their dates; one request never makes two Asana tasks or projects; no file in Drive is ever deleted by the app; it moves an old version to its piece folder's Archive, and can rename a job's folder to follow Asana; South Street Development Docs is never written to; sellers are never printed on a piece; client
names and prices never go in the repo, a test, a log or a commit message; the switch and key files in `%USERPROFILE%\.gvc-helper` are made by Matt, and the key files are never opened.

### Anything that costs money needs a cap
Every question the helper asks Claude goes through `helper/usage.js` (300 a day across all jobs; a refusal from Claude's
side stops them until the next day; one usage line a day in the log). A new job that calls a paid service, or reads a table
that can grow past a few thousand rows, needs a cap in code and a cost estimate in its plan before it is built, and a job
that runs each minute never reads a whole table (Matt, 2026-12-14, after the calendar job used up the Claude credit and
the database's traffic allowance). `node scripts/test-usage.js` checks the guard. When Claude refuses a question because the paid credit is used up, the guard sends that day's questions through the Claude Code signed in on the PC, 150 at most, and tries the key again the next day. When the API credit is out, `claude-via.json` in
the helper's home sends the questions through the Claude Code signed in on the PC instead, at 150 a day, with the calendar job
resting, until the date in the file (`helper/claude-via.js`, `node scripts/test-claude-via.js`). Starting a listing makes an Asana
task (free, but a task is a real record the team sees): ten a day, counted in `start-listing-count.json` before each call, and a
listing request's sync and reads are one task's worth (`finishTasks` reads at most 20 rows and never syncs).

### The team roster
Agents' names, titles, phones and emails live in `assets/js/roster.js` (bios in `assets/js/bios.js`),
but **Asana's 👋 People project is the master**: change a contact there first, then make the roster
match. A new agent also needs a headshot at `assets/agents/<id>.png` (the roster's header says how), and
`python scripts/make-faces.py` run after it, for the small copy the screens show (`node scripts/test-faces.js` checks).

### View as (the owner's preview)
Matt's account menu has **View as**: the workspace pages drawn as Jonathan, an ops manager, marketing, an agent or a site lead would see them
(`GVC_SEES.PREVIEWS` in `assets/js/who-sees.js`; `GVC_PROPS.whoAmI()` applies it for the owner only, on workspace pages only,
for that browser tab only). It changes what is drawn, never what the database allows, so anything that stamps a name on a
save uses `GVC_PROPS.realName(who)`, never `who.name`.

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
piece ("999 E57" to "999 East 57th Street") and finds one however it is typed. A development's steps for buying the land and setting up its company are left off an agent's pages (`steps`, `seesStep` and `devRows` in `assets/js/who-sees.js`; Matt, 2026-12-22: "Not for agents"), and the database keeps them from an agent too (0101: `.claude/rules/roles-and-asana-moves.md`). Our own purchase of that land (a listing with side `buy`) isn't an agent's either, and there the database refuses it too (0100, `seesDeal`).

### Plain words and the three markets
The team aren't developers, so the workspace never shows "DE", "helper" or a bare check code.
`assets/js/words.js` holds the swaps (DE → Elliman; the stage stored as Live is shown as Active) and each Errors check's short name, and rewrites
what the workspace pages show; add a new term there, not in each page. Its `GVC_WORDS.date` writes every date a person reads, month first ("Dec 12"), so no page writes its own
(`node scripts/test-date-words.js`); dates that are stored, compared or sent, and those in file names, stay as they are. `assets/js/markets.js` holds
everything that differs between NYC, NJ and FL (drive, signage, houses, the Seller Package's wording):
ask it instead of testing `market === 'NYC'`. Both load before the other scripts on every workspace
page, and `assets/js/piece-loader.js` loads markets.js for the tools.

### Adding a new tool
Follow the project skill `.claude/skills/building-gvc-tools/` (Claude loads it automatically):
questions to settle first, copy-exact templates, the wiring checklist, and
`node scripts/check-tools.js <slug>`, which must pass before the tool ships.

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
