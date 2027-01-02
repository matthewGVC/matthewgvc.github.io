# The workspace's database

Everything the workspace knows about its jobs lives here: listings, pitches, developments, their pieces,
the change log, the Asana and DE caches, and the queue of pieces the desktop helper makes. Files stay on
Google Drive; the database keeps paths relative to `G:\Shared drives\`, never copies. It started as the
property library (0001) behind the Showsheet, Brochure and Seller Package, whose property bar still
uses it standalone. The Buyer Package does not use it.

- **Project:** `hoszxrrlfhzbbrzenqvp` (Supabase, free tier, region `us-west-2`)
- **Client config:** `assets/js/supabase-config.js` — the project URL and the publishable key,
  both of which are meant to be public.
- **Migrations:** `migrations/*.sql`, applied in filename order. Each opens with a comment saying what
  it adds; `node scripts/test-migrations.js` checks them (a local Postgres, twice over, and the undo files);
  0058 is checked by `node scripts/test-locks-db.js`.
  Back up the tables to `exports/supabase-backup-<date>/` before running one. `undo/*.sql` are the ways back
  from a few of them (owner SQL, never applied by a run).

## What is in it

| Table | Holds | Since |
|---|---|---|
| `properties` | Deals (a sale, a rental, a pitch): one row per deal, on a place (`place_id`, 0025), and our listing or our own purchase (`side`, 'list' or 'buy': a client's buy side never becomes a deal); a lead is a deal at stage `Pitch` (0025). `core` (the facts the builders share, incl. `agentIds`), each fact's sources, stage, Drive folder, the Asana and DE snapshots, milestones, the Match result, the details doc last read. A listing's facts are written only by the owner, admins, ops managers and the helper, and price, beds, baths, size and the description can only follow what Elliman and Asana hold (the helper writes those); a delete is the owner's alone (0035). | 0001, grown by 0004–0007, 0025, 0028, 0029, 0035 |
| `documents` | One saved piece per tool per listing or pitch (`tool` is any lower-case slug, 0009): its wording and settings (`state`), what it printed from the job (`built_from`) and the files it made (`output`, `outputs`). Written by the owner (the tools) and the helper (it makes pieces); only the owner deletes (0035). | 0001, 0009, 0010 |
| `photos` | The property bar's photo shelf. The files live in the private `property-photos` bucket; pages render them through short-lived signed URLs. Written by the owner and the helper; only the owner deletes (0035). | 0001 |
| `developments` | The removed New Development tool's saved documents (`data`, stored verbatim). Only the owner writes it (0035). | 0002 |
| `todos` | Matt's to-do list behind `tools/todo/`, owner only (0008). | 0003 |
| `members` | Who may sign in, and their role: `owner`, `admin`, `marketing`, `ops`, `team`, `helper`, `shared`, `site` (0041); and their market. `markets` (0034) is the list of states they work: null = no own state set (every state for owner, admin and marketing by role; no deals for ops or team). When `markets` is set, `market` is kept equal to its first state (0035). | 0004, 0011, 0020, 0034, 0035 |
| `pitches` | Seller pitches, linked to their Asana task; the outcome follows Asana (D55). Dormant: new Leads are Pitch deals (0025). Any personal sign-in saves one's core (the shared sign-in cannot); only the owner deletes (0035). | 0005, 0006 |
| `dev_projects` | Developments: milestones, the 🚧 Asana link and hints, the schedule (0015), `archived_at` (0018), the nightly folder `scan` (0023), `house_listing_id` for a development that is one house (0024). Only the owner and the helper change a development's details or milestones, and only the owner deletes one; admins and marketing may only dismiss an Errors line (`match`) or link a Drive folder (`drive_folder`, `folder_state`), and ops managers only dismiss (the `guard_dev_project_facts` trigger, 0035, and `guard_member_writes`, 0058). An agent and the shared sign-in can't read it: they read the view `dev_projects_seen`, the same columns without the steps for buying the land and setting up the company (0101). A new column goes in the view too. | 0005, 0006, 0015, 0018, 0023, 0024, 0035 |
| `places` | An apartment or house: one row each, with its clean address, town, market, building and development. A deal is a `properties` row with `place_id`. The helper and the owner write it; no page does (0025). | 0025 |
| `buildings` | NYC buildings: the facts every unit in one shares. The helper writes it; the owner, admins and ops managers also save a building's facts through `save_building()` (0028, 0031); every member reads it. | 0025 |
| `building_changes` | Who changed which building fact, and when: field, old and new value, who. Written by `save_building()` (and directly only by the owner and the helper); read by every member; never edited or deleted. | 0028 |
| `changes` | The change log: one row per change, with its source and who made it. | 0005 |
| `floorplans` | Floorplan versions × layouts per listing. Written by the owner and the helper (0035). | 0005 |
| `sync_runs` | Every run of the desktop helper (DE, Asana, People, budget, scan, backup, pdf, seed, and `events`: the one-minute sync's re-read of the tasks Asana's events feed named, 0026). Written by the helper and the owner (0035). | 0005 |
| `sync_state` | The helper's last check of each kind (`asana-events`: the one-minute sync, every 55 seconds): when, whether it worked, a plain line. The header's "Synced N min ago" reads it. Only the helper writes it; members read it (0026). | 0026 |
| `streeteasy` | A New York City listing's StreetEasy link: one row per job (`property_id`), the link itself (`url`, a streeteasy.com address), who set it and when. Members read it; the owner, admins, ops and the helper change it (`may_edit_facts`, 0028; the shared sign-in lost it in 0034). Link only: nothing reads StreetEasy (its robot check blocked the test, 2026-12-11). | 0030 |
| `deal_sellers` | A New York deal's sellers and their attorney (name, firm, phone, email): one row per deal, NYC only. Read by personal sign-ins on the Cheat Sheet and the job page; never by the shared sign-in. Written only through `save_deal_sellers` (owner, admins and ops). Never printed, never in Errors, emails or pieces. | 0031 |
| `deal_seller_changes` | The log of changes to `deal_sellers`: field, old and new value, who and when. Written only by `save_deal_sellers`; read by the same personal sign-ins. | 0031 |
| `deal_records` | The team's private deal records (D153): one row per tab of a deal file, with its address, the team's side, price, shares, the deal sheet's terms and its milestone dates, and the place or building it matched. Read only by the owner, admins, ops and the helper (`may_read_deals`); never by the shared sign-in, a site lead or a TV login. Added only by the helper's hand-run import; corrected only by the owner, and a corrected row is closed to the import. Never deleted: a tab that leaves its file gets `gone_at`, and a deal that falls through gets `fell_at` and `fell_from` from the trigger `properties_deal_fell` (0065; `deal_back()` takes it off). Social Security numbers, tax IDs and account numbers are left out by design, and the table refuses their usual shapes (`deal_text_ok`). | 0040, 0065 |
| `deal_parties` | The people on a deal record: sellers, purchasers, their attorneys and agents, the managing agent, their assistant and the closing agent, each with name, firm, address, phones and email. Same readers and the same refused shapes as `deal_records`. Written by the helper's import while the record is uncorrected, and by the owner, whose change marks the record corrected. Never in a list, a search, a printed piece or an export. | 0040 |
| `deal_closings` | The track record: one row per closed deal, and per buyer's deal under contract, with its address, side, date, price and agents. Built whole each morning by the helper from `deal_sold_list`, `asana_tasks` and `deal_records`, only through `replace_deal_closings()`, so its ids change: link to nothing here. Read by the owner, admins, the helper, and an ops manager in their own markets; agents and marketing get it through `team_track_record()` (0050), which has no price, day, deal under contract or deal sheet to give. No client's name. | 0048 |
| `deal_points` | Where each closed deal is on the track record's map: one row per address (market, street, town), its point and zip, and whether it could be placed. Looked up once by the helper and saved only through `save_deal_points()`. Only the helper reads the table; pages call `team_deal_points()`, which gives an ops manager their own markets and a site lead nothing. No unit, name, price or date. | 0056 |
| `deal_address_fixes` | Closed deals' addresses put right by hand, where no address service could place them: as typed, as really spelled, zip, spot and the two sources. Rows are added in Supabase; only the helper reads it. | 0057 |
| `deal_sold_list` | The team's "All Sold" list as imported: address, price and closing date. Only the helper reads it, and it is written whole, by hand, through `replace_deal_sold_list()`. | 0048 |
| `calendar_events` | Work events read from the team's Google calendars (showings, open houses, other work), one row per event, with its kind, market, agents and the listing it belongs to. Read-only toward Google (D143). Written only by the desktop sync; read by the team's personal sign-ins and the shared sign-in. | 0032 |
| `showing_feedback` | Feedback lines the team types on a calendar date, kept in the workspace and never written back to Google. Added only through `add_feedback`; a line is removed by its writer or the owner (never the shared sign-in, 0034). | 0032 |
| `typed_showings` | Showings a person wrote down on a listing's page, for the ones the calendar doesn't hold: the day, who showed it, who wrote it (no buyer's name). Added only through `add_showing` (owner, admins, ops and the listing's agents) and removed through `remove_showing` (the writer or the owner), which takes its feedback lines along. Read by whoever reads the calendar. | 0047 |
| `folder_requests` | Asks for the desktop helper to make a property's Drive folder by the rule: market, type, address, unit, town, the deal (`property_id`), status (waiting, working, done, failed), who asked and what was made. The helper works the waiting rows oldest first; one open ask per place. Rows are kept as the record. Added by the owner, admins, ops (in their own markets) and the helper only (`may_ask_folder_for`, 0055); read by every role but the site lead, an agent only in their own markets (0092); only the helper updates; only the owner deletes a finished row. Backed up nightly. | 0033 |
| `screen_logins` | The office TV logins: one Supabase account each (`tv@gvcrealestateteam.com`) with no `members` row, listed by email only when it is confirmed, has no Google sign-in and is not a member. Row security on, no policy, no grant: only `tv_board()` reads it; changed by SQL only. `tv_board(market)` is the one thing a TV login (or the owner) can read, built key by key from an allow-list (asking prices only, never a closing or contract price, a seller, a note or a link; the one address it gives is a deal's Elliman cover photo, 0037, which also keeps the sync-test listing off the board). | 0034 |
| `de_listings` | What the DE sync knows about each DE listing, incl. the GVC-listed check. The helper fills it; the Errors page also updates a row (`property_id`, `ignored`: linking a listing, "Not ours") for the owner, admins, marketing and ops (0035); marketing may change `ignored` only, and ops only in their own markets (0058). | 0005 |
| `asana_tasks` | The helper's read-only cache of Asana tasks (allowlisted fields only, D49). The helper fills it; the Errors page also updates a row (`property_id`, `ignored`: linking, "Ignore") for the owner, admins, marketing and ops (0035); marketing may change `ignored` only, and ops only in their own markets (0058). | 0006 |
| `asana_people` | The allowlisted 👋 People fields (D71): roster drift and M16. Written by the helper and the owner (0035). | 0006 |
| `source_findings` | What a check of the signed papers or the public record found wrong in a listing's Asana task (Errors M45): the field, what Asana held then, what the source says and what to do. No price and no person's name. Added by hand in Supabase; read by the helper only. | 0061 |
| `match_claims` | Who claimed or fixed each error on the Errors page. Owner, admin and marketing write; every member reads. | 0011 |
| `dev_budgets` | A development's pro-forma sheet link and what the helper keeps of it (D112). Owner, admin and the helper write it (`may_see_budgets`); owner, admin, ops and the helper read it (`may_read_budgets`; the shared sign-in lost it in 0034). | 0015 |
| `piece_requests` | The queue of pieces to make from a job. Make or Update adds a row; the desktop helper claims the oldest waiting row and marks it done or failed. | 0017 |
| `invites` | Who may sign in with Google: GVC email, name, role, market and, from 0034, `markets` (the states they will work; `claim_member()` copies it to the member). Only the owner reads it; changed by SQL. `claim_member()` turns a first sign-in into a `members` row. | 0020 |
| `asana_writes` | The queue of fact edits for Asana from the owner, admins and ops managers (marketing and team add notes only); the helper writes each and marks it done or failed. A row belongs to a listing or, for a development's step, to a development (`dev_project_id`, 0070); steps are asked for only through `ask_step`, `undo_step` and `queue_folder_step`. | 0021, 0070 |
| `google_tokens` | The lasting Drive permission from each Google sign-in. Row security on and no rule: only the `drive-token` edge function reads it. | 0022 |
| `lead_doors` | The places leads come from: a label, a market, a development and the Follow Up Boss source and tag names. Read by the owner and the helper (a list's address also goes to admins, and to ops for their markets, through `lead_door_names()`, 0065); the owner edits through `save_lead_door()` and `delete_lead_door()`. | 0038 |
| `lead_days` | Per place per day, how many people came in. Counts only: no name, no person's id. Read by owner, admin, marketing, ops, team and helper (`may_read_leads`), never the shared sign-in. | 0038 |
| `lead_state` | One row: where the lead counts stand and why the last read failed. Same readers as `lead_days`. | 0038 |
| `dev_pipeline` | One row per line of Asana's ND Pipeline: no money, no people, no notes. Read by owner, admin, marketing, ops, team and helper; written by the helper only; rows are never deleted. | 0039 |
| `dev_requests` | Asks to start a development, or to make one's Asana project. Asked and read by the owner and admins, and ops in their own markets; New Jersey and Florida only. Only the helper changes a row (people have the functions of 0054); nobody deletes one. | 0054 |

Saves go through database functions that check the row's `version` and write the change log in the
same step: `save_job` (0007, last rewritten in 0051), `save_piece_of` (0010; `save_piece` is the Showsheet's name for it), `save_piece_build` (0017, the helper's),
`save_building` (0028, 0031, 0042) and `save_deal_sellers` (0031). The calendar adds `add_feedback`, `link_showing` and `move_feedback`
(0032), a showing written down adds `add_showing` and `remove_showing` (0047, which also rebuilds `add_feedback`), and a repair run by the helper uses `backfill_set_document` (0027). Four of these are `security invoker` (`save_job`, `save_piece`, `save_piece_of`, `save_piece_build`), so the
row rules below apply to them as the caller; the rest are `security definer` and check the role themselves.

## Who can read it

Nobody, unless they are signed in. Row level security is on for every table and the storage bucket, and
nothing is readable by an anonymous visitor: the site is public, so an anonymous request gets an empty
list. The two database helpers the policies lean on, `is_member()` and `member_role()`, are not callable by an
anonymous visitor (0035 took `is_member()` away from `anon`).

Sign-in is per person (D3, D134): everyone signs in with Google on their GVC email, a first sign-in on the
team domain that matches a row in `invites` becomes a `members` row (only a Google identity can claim, never
a password account), and only an active row in `members` can read or write. The exceptions are the office
TV login (0034): a password account with no `members` row, listed in `screen_logins`, which can call
`tv_board()` and read nothing else; and a site lead (role `site`, 0041), who has a `members` row but for whom
`is_member()` is false: they read `site_board()` and their own row through `my_member()`, and nothing else. Every write is stamped with who made it. The team's shared account,
`team@gvcrealestateteam.com`, is a member with role `shared`; since 0034 it **only reads** (it cannot save a
fact, a note, a document or a photo, ask for a piece, or delete anything). **Its password is not in this repo and
must not be.** Some writes are narrower than "any member":

- Only owner, admin, marketing and the helper link or change a job's Drive folder (0012, 0013).
- The database keeps the pages' rules too (0058). On `properties`, `dev_projects`, `asana_tasks` and `de_listings`, everyone but the owner and the
  helper may change only the columns their own pages change, and an ops manager only in their own markets (`guard_member_writes`; a new column a page
  changes goes there in a new migration). In the change log an agent adds notes only, and marketing notes and Errors dismissals.
- An agent (`team`) reads less (0058): a listing only while it is live and in their markets, or part of a development; a pitch while it is open and in
  their markets; what hangs from those only; of the Asana copies only social posts; no sync runs.
- A listing's facts (and its label, slug, stage and links) are written only by owner, admin, ops and the helper
  (`may_edit_facts`, 0028; 0034 took `shared` out), whether through `save_job` or by writing the table directly;
  marketing and team add notes only. Price, original price, beds, baths, half baths, size and the description come from Elliman and
  Asana: a direct write may only move them to the value those hold, and only the helper writes the feeds' own entries (0028, 0029). A pitch's core, label and slug are written by every personal sign-in
  (`may_edit_pitch_facts`: owner, admin, marketing, ops, team, helper; not `shared`).
- A development's details and milestones are the owner's and the helper's to change, directly or through `save_job`;
  admins and marketing may only dismiss an Errors line or link a Drive folder, ops managers only dismiss, and nobody else changes anything (0035, 0058).
- **Someone leaves the team:** set `members.active = false` and keep the row. If the row is deleted while their `invites` row stays,
  `claim_member()` lets them back in at their next sign-in. 0059 takes away their kept Drive permission.
- The `covers` bucket (0062) is the one public bucket: small copies of open listings' photos that are already public on Elliman. Only the helper lists, adds or
  clears files in it (`helper/de/cover-copies.js`); a backup leaves it out, since the copies are made again.
- `dev_asks` (0073) holds what a person asked Asana to change on a development or a pipeline line. Rows are added only through `ask_dev`, read by whoever may start a development in that market, and worked only by the helper.
- `file_marks` (0096) holds asks to make files a person put in a listing's Drive folder the current version of a piece. Added only through `mark_files` (owner, admin, marketing, an ops manager in their markets), worked only by the helper through its own functions; nobody writes the table directly. While one is open for a listing, a make is refused for it, and the reverse. Its `label` (0104) is the listing's name the person saw; whoever asked can end one that has been quiet for five minutes.
- `helper_pulse()` (0060) is the one function anyone may call without signing in. The check on GitHub (`.github/workflows/watch.yml`) calls it,
  and it says only whether the desktop app is running and can send its emails.
- `helper_look()` (0064) answers the desktop app alone, six yes-or-noes: is a piece, a folder, a development (or a change to one, 0073), an edit to Asana or an added file (0096) waiting, and was a listing just renamed. Without it the app asks each table itself.
- The schema `watch` (0063) is closed to every signed-in account: a timer looks at `helper_pulse()` every 15 minutes and starts that check when the
  answer changes, with a GitHub token kept in the vault (`github_watch`). `update watch.state set is_on = false` stops it. Only the helper may ask `watch_clock()` how it is doing.
- Deleting a listing, pitch, development project, document or photo row is the owner's alone (the photo FILES in storage are added, changed or removed only by the owner and the helper, and only pictures, 0058); `documents` and `photos` are
  written by the owner (the tools) and the helper (0035). `floorplans`, `sync_runs`, `asana_people` and
  `developments` are written by the owner and the helper (the owner alone for `developments`); `de_listings` and
  `asana_tasks` by the owner and the helper, with an update also open to admins, marketing and ops for the Errors page's
  link and set-aside buttons (0035; since 0058 marketing may only set aside, and ops only in their own markets).
- Development budgets: owner, admin and the helper write them (`may_see_budgets`, 0015); owner, admin, ops and the
  helper read them (`may_read_budgets`: 0016 added the shared account, 0020 ops, 0034 took the shared account out).
- Only the owner may ask for a piece (0019 let owner, admin and marketing; stage 8 narrows it to the owner; 0017 also let the shared account).
- Only owner, admins, ops (in their own markets) and the helper may ask for a property's folder to be made (`folder_requests`, 0033, 0055).
- Owner, admin and ops save a listing's facts through `save_job`; each fact Asana has a field for is queued in
  `asana_writes` (0021, 0028). Marketing and team add notes only on a listing. The shared account saves nothing.
- Owner, admin and ops save a building's facts (`save_building`) and a New York deal's sellers (`save_deal_sellers`).
- Deal records (`deal_records`, `deal_parties`, 0040): owner, admin, ops and the helper read, through `may_read_deals()`, which names its roles and so refuses everyone else, a site lead included. Only the helper adds a record; only the owner corrects one. Since 0048 an ops manager reads their own markets only (`may_read_deal_market()`), here and in `deal_closings`; the two track record tables have no write policy at all, only their two functions, which the helper alone may call. Agents and marketing read neither table: `team_track_record()` (0050, `security definer`) answers them market, kind, side, address, unit, town, building, year and agents of closed deals.
- To-dos: Matt reads and writes, the helper reads for the backup (0008).
- Functions only a trigger runs (`queue_asana_write`, the three `*_stamp` functions, 0035) are not callable through the API.
- The shared account is read-only from 0034: it is out of `may_edit_facts`, `may_edit_pitch_facts`, `may_read_budgets` and `queue_asana_write`, and every write policy that admitted any member, the change log insert and the feedback delete carry `member_role() <> 'shared'`.
  `supabase/undo/0034_undo.sql` and `supabase/undo/0035_undo.sql` are the ways back (owner SQL; the undo files are not migrations).

**Re-running an earlier file.** A migration that defines something a later file replaces puts the old version back when it
is run again alone: 0004–0007, 0009–0012, 0014–0021, 0028, 0029, 0031–0036, 0038, 0040, 0041, 0043, 0045, 0046, 0051 and 0052 (the role
lists, the guards, the write policies, `save_job`, `queue_asana_write`, `add_feedback`, `ask_stage`, `lead_door_names`, `deal_record_stamp`). Run every later file again after it, in order, ending
with the newest (0070 now). `scripts/test-migrations.js` does this through 0057 and checks the state afterwards;
`scripts/test-locks-db.js` runs 0058 on top, `scripts/test-rules-db.js` 0059, `scripts/test-heartbeat.js` 0060 and 0063, and
`scripts/test-photo.js` 0062, `scripts/test-look.js` 0064, `scripts/test-fell-through-db.js` 0065, 0066 and 0069, `scripts/test-agents-from.js` 0067, `scripts/test-blank-status-db.js` 0068, `scripts/test-steps-db.js` 0070. Never run 0001, 0002 or 0003 alone on
the live database: they let every signed-in account write, until 0004 and the files after it run again.

**The nightly backup** (`helper/backup.js`) leaves out `invites`, `google_tokens` and `screen_logins`: no signed-in account
may read the last two, and only the owner reads `invites`, so the helper's account cannot select them. Everything else is
in it, and `scripts/test-helper-db.js` fails when a new table is neither in the list nor on the exclude list.

## Managing it

Every listing is a job in the workspace (`workspace/`); the old Properties page was removed
on 2026-12-14. The builders' property bar can only load and save. To see how much photo storage
is used, look in the Supabase dashboard (Storage).

Two conventions the library keeps:

- **`core.displayLabel`** — a property's `label` is normally derived from its address, and
  `saveCore` rebuilds it on every save. A name stored here is preferred, so a rename survives the
  next time a builder saves facts. The `slug` is never touched by a rename: the address is the
  identity and duplicate detection matches on it.
- **Photos are deleted files first, rows second.** A row whose file is already gone is harmless —
  `hydrate()` resolves its token to an empty string. A file with no row is not: it consumes quota
  with nothing pointing at it. Keep that order in anything new.

## Applying a migration

The direct database host (`db.<ref>.supabase.co`) is IPv6-only, so on an IPv4 network it will not
resolve at all. Use the pooler instead:

    host      aws-0-us-west-2.pooler.supabase.com
    port      5432                       (session mode — needed for DDL)
    user      postgres.hoszxrrlfhzbbrzenqvp
    database  postgres

TLS is served by Supabase's own root, which is not in the system trust store. Download it once —
`https://supabase-downloads.s3-ap-southeast-1.amazonaws.com/prod/ssl/prod-ca-2021.crt` — and pass
it as the CA rather than turning verification off.

Or, with the CLI:

    supabase login
    supabase link --project-ref hoszxrrlfhzbbrzenqvp
    supabase db push

## Free-tier limits worth knowing

- **1 GB** of file storage. Photos are downscaled to 2000 px on the long edge on the way in, so a
  ten-photo property is about 7 MB — roughly 140 properties before it needs paying for.
  The Supabase dashboard (Storage) shows how much of it is gone.
- **500 MB** of database, **5 GB** of transfer a month. Every property load pulls its photos.
- A free project **pauses after a week with no activity** and needs a click in the dashboard to
  wake up.
