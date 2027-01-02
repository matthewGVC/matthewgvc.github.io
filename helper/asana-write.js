/* ============================================================
   ASANA WRITE — the one place the helper changes Asana (overhaul step 5;
   D77 lifted by Matt, 11-03: "Yes. Remove rule D77").

   A fact changed in the workspace (a job page's Facts card, anyone who may
   edit facts) is queued in asana_writes by the database (migration 0021,
   narrowed by 0028). Every minute the helper takes the waiting rows, oldest
   first, and sets that field on the listing's Asana task, then marks each
   done or failed with a plain sentence. It writes only the fields in FIELDS
   (0028's asana_field_of); the reading client (helper/asana/) stays GET-only.

   Stage 5 (0028): price, original price, sq ft and the description are
   read-only in the workspace, so they are no longer written; the agents are:
   an `agentIds` row (a list of roster ids) sets Asana's 🧑‍💼 Point Person to
   the initials, lead first (asana-map.js pointPersonOf). The field's current
   text is read first (text_value): initials the roster cannot place are kept,
   a departed person's are dropped, and a write is skipped (the row marked
   done) when Asana already says the same people with the same lead. New Jersey's
   and Florida's projects have no such field (markets.js pointPerson): their
   agents rows are marked done without asking Asana anything.

   Before each of these writes Asana's value is compared with what it was last known to hold when the edit was made (`seen`, migration 0051): the new
   value already there is done, the last-seen one (or the same person's own save of the last hour) is written over, anything else, a field someone
   has cleared included, fails as "Asana has something newer". A row with no `seen` is written as before. A failed row stores one of
   asana-fix.js's fixed sentences (SAY); the full reason goes to the log.

   A listing's stage (R3, R3b and R3c, D158, D164 and D165; migration 0046's ask_stage): a row whose field is 'stage' is not a
   custom-field edit. Its value is a move word of assets/js/stage-moves.js: lost, withdrawn, paused (three REASONS a
   listing is off the market, all one move, the task into Asana's Graveyard section), and the three LOUD moves back-active, back-prep
   and deal-fell-through (one section move each, into Active or In Prep to List: Asana's own rules then rebuild the checklist and email
   the team, which Matt allowed for a single move on 2026-12-20). A loud move is made only while stage-write.json also says
   "back": true (else the row fails as switched off, never left waiting); it stores no reason first, makes the one section move,
   and only after that clears the old offWhy, offWhyAt and offFrom (a bring-back). A bring-back is tested by the Graveyard section
   (opts.fromSection), the deal move by Asana's stage. The take-off does two things, in this order:
     1. keepWhy: it stores the reason in the listing's own properties.asana (offWhy and offWhyAt), because Asana cannot
        hold "lost" versus "withdrawn" versus "paused". If that write fails, the row fails ("the reason could not be
        saved. Try again") and NOTHING is sent to Asana. It also keeps offFrom, the stage it left (Prep or Live).
     2. writeStage: the section move, at most three calls on the one task (GET the task, GET the project's sections
        once per run, POST addTask) and nothing else: it never writes the Listing Status (Asana's own rule, "Section/
        Status Sync", sets it from the section a second or two later), completes a task, adds a follower, posts a
        comment or creates anything.
     Then the row is marked done and that is all: no sync is requested. The stage here follows from the sync's next
     events read (every 55 seconds, helper/schedule.js), once Asana's rule has set the status.
     - The switch is %USERPROFILE%\.gvc-helper\stage-write.json, read at use (never at start, never config.json):
       on only when the file is an object whose `on` is exactly true; `back` is true only with `on` and the key exactly true (any
       other key is ignored). Anything else is off.
       It ships off: no such file is made by any code here.
     - New Jersey and Florida (R11, migration 0052) each have a part of the same file and a sync_state row of their own ('stage-write-nj',
       'stage-write-fl'; stage-moves.js switchKind): { "on": true, "back": true, "markets": { "NJ": { "on": true, "back": false } } }. Each row is held to
       its own listing's market, New Jersey may be on while New York is off, and a market switched off fails its waiting rows on the next run.
       Three refusals are theirs alone, before anything is sent: the market is off, the house is still being built, or its task is on ND
       Pipeline too. (A task that is not in its market's own listings project is refused in every market.) That last one of
       the three is let through once the file also says "pipeline": true (row 'stage-write-pipeline').
       A new house's own two moves ('ready-to-list' and 'still-building', migration 0079) are the exception to the second: they move its one task
       between TJ New Dev and In Prep to List, tested on the task as Asana has it now, and only for a house of a New Jersey development.
     - Back to In Prep to be relisted (R11b, migration 0053): 'to-prep' moves an Active listing's task into In Prep to List, only where the file
       also says "prep": ["NYC"] (row 'stage-write-prep', 'on:NYC'), and only while Asana adds no second checklist: its Exclusive Date is
       filled in on the task as it is now (Florida has no such rule). No reason is kept. relistAt goes on the listing just before the move.
     - While off, stage rows are left out of the writer's read and of the runner's 15-second look (queueFilter), so
       they are never claimed.
     - A stage row older than 10 minutes is marked failed ("took too long"; one left working, "took too long. Check
       Asana") on every run, whatever the switch says, and is never written.
     - Before the move, Asana's own state decides: a task already in the Graveyard section moves nothing and the row is
       done (the reason is still stored); otherwise Asana's stage now (asana-map.js stageOf) must be one the move is
       allowed from (Prep or Live), else the row fails "Asana already shows a different status" with nothing written.
     - Each run says what the switch is in sync_state (kind 'stage-write', detail 'off', 'on' or 'on+back'), at most once a
       minute; the page and ask_stage need 'on' within 15 minutes, so a stopped helper closes the door.
     - A stage row's failure reason is shown to the team on the job page after "Asana could not be updated: ", so it
       is one of STAGE_SAY's and nothing else: it starts lower-case (or with "Asana"), has no full stop at the end and
       no word of the workspace's insides. The fuller reason (which section was missing, say) goes to the log. The page
       reads some for itself: `keep` (the reason was not saved: Asana was never called), `moved` and `notGrave`, and any ending
       "Check Asana" (nobody knows what was written: a POST that may have landed, any later failure of a row whose move landed).
   helper/stage-prove.js, helper/back-prove.js and helper/prep-prove.js (the proofs on the test listing) are the only other callers of writeStage.

   A listing's street and unit ("Fix the address", field 'name') are helper/address-write.js's: this file only queues, starts and says them.
   An asking price and a contract price (fields 'price' and 'contract') are helper/price-write.js's in the same way.
   Who has a task and a comment on it (fields 'assign' and 'comment') are helper/talk-write.js's, each with a switch of its own. For these two, whoever
   asked is looked up by the row's `asked_uid`, never by name; a row without one is refused. Neither is ever in WORKSPACE_KEYS: a half-done one is
   looked up, never put back to waiting.

   Start a listing (R6, migration 0044; docs/superpowers/plans/2026-12-18-2300-r6-born-in-the-workspace.md). This file holds the ONE
   place the desktop app creates anything in Asana: a listing's task, made only for a request the person asked for on the Start a
   listing page, only while the switch below says on for that request's market.
     - The switch is %USERPROFILE%\.gvc-helper\start-listing.json, read at use: on only when the file is an object
       whose `on` is exactly true and whose `markets` is a list naming at least one known market
       ({ "on": true, "markets": ["NYC"] }). Anything else is off. It ships off: no such file is made by any code here.
     - writeWaiting says the switch to the page through sayStartSwitch: one sync_state row (kind 'start-listing', detail 'on:NYC' or
       'on:NYC,NJ') at most once a minute, with a once-a-minute memory of its own (never SAID), after the check for an Asana sign-in. While the
       switch is off it writes NOTHING, not even 'off': the page needs the row within 15 minutes, so a row that goes stale closes the form by itself.
     readStartSwitch(file) → { on, markets }; startSwitchFile(home); startWord(sw) → the detail, or null while off;
     await sayStartSwitch(db, sw, at, state) → true when the row was written
     - The task: helper/folder-make.js works a request through six steps and calls the pieces here (it holds no Asana call itself):
         checkBefore(call, req, rows, o)      step 1: refuse, or adopt a task an earlier request made or the sync already cached; only GETs
         createListingTask(call, o)           step 3: the two project reads, the daily count, then ONE post of ONE task; never edits it after
         syncOneTask(o)                       step 4's wait: the sync of that one task in the one-at-a-time slot (helper/inflight.js, kind 'task')
         creatorCaller(cfg)                   the caller for both: two asks and a wait of at most ten seconds
       One Asana task per request, ever: the request's step goes to 'sending' BEFORE the post; a refusal (a 4xx answer) puts it back so the
       request may post again; a server error or no answer at all leaves 'sending' and the request is never run again; a task made by an
       earlier request is adopted (by its gid), never made twice; a task deleted in Asana fails the request and is never made again.
       The task is made with Listing Status and the section both "In Prep to List" (Asana's own rule sets the status from the section, so
       the same value is a no-op for it), Deal Side, Sale/Rent, State, City/Hood when Asana has that name, Point Person as initials text (where the project has it: markets.js pointPerson) and
       the Drive link only when its folder link is known and folder-asana.json is on; no assignee, follower, note, comment or subtask.
       Asana's own rules in the listings project then make the usual checklist and tell the people on it (Matt, 2026-12-20: yes).
       The proof, helper/start-prove.js, runs createListingTask in a private project of its own and makes at most one task a run.

   A listing's dates, zip and Elliman link (R9, migration 0051's ask_fix; docs/superpowers/plans/2026-12-21-2330-r9-dates-and-fixes-to-asana.md):
   a row whose field is 'fix' holds { "<key>": { "from", "to" } } for fields of ONE listing (the keys, their Asana fields and every
   sentence are assets/js/asana-fix.js). All of them go in one PUT of custom_fields and nothing else: no comment, follower, status, section.
     - The switch is fix-write.json in the desktop app's home, { "on": true, "markets": ["NYC"] }, read strictly before each row; off by default (no code
       makes it). Its word ('on:NYC' or 'off') goes to sync_state (kind 'fix-write') at most once a minute; the pages and ask_fix need it.
     - The compare: Asana has the new value already → done, nothing written; Asana holds what the person saw → one write;
       anything else, for any key, their own newer save included → nothing is written and the row's `seen` says what Asana holds.
       A key with `from` and `to` alike is a date that must still be there: checked, never written.
     - Three calls a row at most (read, write, one more read when the answer is unclear), two tries on "busy"; 60 writes a day, counted in
       fix-write-count.json before each write (a damaged file is the cap reached).
     - A row waiting over ten minutes is failed, never sent, whatever the switch says. A row left half-done is never written again: Asana is asked
       at the next start and at ten minutes, and then it is done or "Check Asana".
     - After a write lands the listing's log gets one note, in the person's name.

     await writeWaiting({ db, cfg, fetch, home?, now? }) → { done, failed }
     readFixSwitch(file) → { on, markets }; fixSwitchFile(home); fixReason(e, put?) → one of FIX_SAY
     await writeStage(taskGid, projectGid, { section }, { call, allowed?, fromSection?, sections? })   (a word, or a list of words that mean one place)
                                  → { before: { status, section, stage }, wrote: { section } }   (a section move only: no status is ever written)
     await keepWhy(db, p, word, at?, log?, stage?) → true when the reason (and offFrom, for Prep or Live) is stored, false when it could not be (never throws)
     await clearWhy(db, p, log?) → the same, removing offWhy, offWhyAt and offFrom after a bring-back
     prepOptions(market, kind, side) → what writeStage takes for 'to-prep' (its section, its stages, its date test), for the row and the proof alike
     sectionAddPath(sectionGid), isSectionMove(method, path, sectionGid) → the one address of a section move, and whether a call is it
     stageCaller(cfg) → the proof's Asana call (null with no token)
     stageRecord(call, taskGid, projectGid, { who? }) → what the proof compares: name, completed, status, section, followers, subtasks, comments (three GETs);
                                  with { who: true } (the bring-back proof only) each subtask also says who it is assigned to and `stories` counts by subtype
     plainReason(e) → a stage row's stored reason (one of STAGE_SAY); fullReason(e) → the log's and the proof's words
     readStageSwitch(file) → { on, back, markets?, pipeline?, prep? }; stageFor(sw, market) → that market's { on, back }; stageSwitchFile(home); stageWord(sw) → 'off', 'on' or 'on+back'; queueFilter(sw); WORKSPACE_KEYS
     asanaCall({ token, fetch, sleep }) → (method, path, body) → data: the request (a 429 waits and tries again, up to 3 times), shared with
                                    asana-name-fix.js and asana-backfill.js (the only other files that change Asana)
     valueFor(field, value)  → what Asana takes for that field, or throws (tested)
                               (a multi_enum: a name or a list of names → their option gids, each must exist)

   The token is the helper's asanaToken; it goes in one header, never in a
   log or an error.
   ============================================================ */
'use strict';

const BASE = 'https://app.asana.com/api/1.0';
// the Asana fields the workspace may write: the same list as 0028's asana_field_of
const FIELDS = ['ℹ️ Acreage', '📍 Zip', '📍 County', 'Google Maps Link', '🛜 Elliman Link', '🧑‍💼 Point Person'];
const BATCH = 20;
const fs = require('fs'), path = require('path');
const NT = require('./notices.js'), NT_PEOPLE = 'or=(field.neq.step,asked_by.not.is.null)';   // never more than 50 told at once
const { keepTick } = require('./keep-tick.js');
const MAP = require('../assets/js/asana-map.js');
const MOVES = require('../assets/js/stage-moves.js');
const FR = require('../assets/js/folder-request.js');
const ROSTER = require('./roster.js');
const FIX = require('../assets/js/asana-fix.js');
const STEP = FIX.STEP;
const MK = require('../assets/js/markets.js');
const GP = require('../assets/js/places.js');
const ADDR = require('../assets/js/address-aliases.js');
const AF = require('../assets/js/address-fix.js');
const AD = require('./address-write.js');
const PF = require('../assets/js/price-fix.js');
const PW = require('./price-write.js');
const TF = require('../assets/js/talk-fix.js');
const TW = require('./talk-write.js');
const { findField, valueOf, keptFields } = require('./asana/allow.js');

/* the value as Asana takes it, by the field's type */
function valueFor(field, value) {
  const t = field.resource_subtype || field.type;
  if (value === null || value === undefined || value === '') throw new Error('There is no value to write.');
  if (t === 'number') {
    const n = typeof value === 'number' ? value : parseFloat(String(value).replace(/[$,\s]/g, ''));
    if (!Number.isFinite(n)) throw stop('Asana\'s ' + field.name + ' takes a number, not "' + value + '".', FIX.SAY.number);
    return n;
  }
  if (t === 'text') return Array.isArray(value) ? value.join('\n') : String(value);
  if (t === 'enum') {
    const want = String(value).trim().toLowerCase();
    const o = (field.enum_options || []).find(x => x.enabled !== false && String(x.name).trim().toLowerCase() === want);
    if (!o) throw stop('Asana\'s ' + field.name + ' has no choice "' + value + '".', findField([field], '📍 Zip') ? FIX.SAY.zipList : FIX.SAY.choice);
    return o.gid;
  }
  if (t === 'multi_enum') {
    const names = (Array.isArray(value) ? value : [value]).map(v => String(v == null ? '' : v).trim()).filter(Boolean);
    if (!names.length) throw new Error('There is no value to write.');
    return names.map(n => {
      const o = (field.enum_options || []).find(x => x.enabled !== false && String(x.name).trim().toLowerCase() === n.toLowerCase());
      if (!o) throw stop("Asana's " + field.name + ' has no choice "' + n + '".', FIX.SAY.choice);
      return o.gid;
    });
  }
  if (t === 'date') return { date: String(value).slice(0, 10) };
  throw new Error('The workspace can\'t write Asana\'s ' + field.name + ' (a ' + t + ' field).');
}

/* the one Asana request both writers make (this file and asana-name-fix.js), with plain errors:
   asanaCall({ token, fetch, sleep?, tries?, maxWait?, clock?, tells? }) → (method, path, body, until?, again?) → the answer's data (again: awaited before each new try, and with
   again.first before the first one too, after the count of who it could tell: lastLook, below, is the one way to pass it)
   Without `tells` it can only read; call.telling(t) gives the same call with one. A write it refuses carries `notSent`: nothing was sent.
   Every error carries `status` when Asana answered (401 and 403, 404, any other not-ok answer, 429 when it stayed busy) and has
   none when Asana could not be reached: the listing's creator tells a refusal (4xx) from "nobody knows" by it. `tries` is the number
   of asks in all (4 by default) and `maxWait` the longest a 429 wait may be in seconds (30 by default); the creator uses 2 and 10, so one
   call takes 70 seconds at most. `until` (a time in ms, the creator's budget) caps every wait and every ask to what is left of it, and
   a call that starts after it throws an error with `slow` true and nothing is sent. Existing callers read only `e.message`. */
function asanaCall(o) {
  const token = o.token, doFetch = o.fetch || globalThis.fetch;
  const sleep = o.sleep || (ms => new Promise(r => setTimeout(r, ms)));
  const attempts = o.tries > 0 ? o.tries : 4, maxWait = o.maxWait >= 0 ? o.maxWait : 30, clock = o.clock || Date.now;
  const err = (message, status, extra) => Object.assign(new Error(message), status === undefined ? {} : { status }, extra || {});
  const made = tells => { const call = async (method, path, body, until, again, whole) => {
    // never more than 50 told at once (notices.js): every write says who is asking, and is counted before anything is sent
    if (method !== 'GET') {
      if (!tells) throw NT.NOBODY();
      try { await tells({ method, path, body }, p => call('GET', p, undefined, until)); } catch (e) { e.notSent = true; throw e; }   // whatever stopped it, nothing was sent
    }
    if (again && again.first) await again();
    let r;
    const left = () => (until === undefined ? Infinity : until - clock());
    // a 429 (Asana's rate limit) waits the Retry-After seconds (2 when Asana doesn't say, never more than maxWait) and asks again, up to
    // `attempts` asks in all, the way helper/asana/client.js does: one busy moment must not fail a teammate's edit for good
    for (let tries = 0; ; tries++) {
      if (left() <= 0) throw err('Asana was slow', undefined, { slow: true });
      try {
        r = await doFetch(BASE + path, { method, headers: { authorization: 'Bearer ' + token, accept: 'application/json', 'content-type': 'application/json' },
          body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(Math.max(1, Math.min(30000, left()))) });
      } catch (e) { throw err(left() <= 0 ? 'Asana was slow' : 'Asana couldn\'t be reached', undefined, left() <= 0 ? { slow: true } : {}); }
      if (r.status !== 429) break;
      if (tries + 1 >= attempts) throw err('Asana is busy; try again in a few minutes', 429);
      const said = String((r.headers && r.headers.get && r.headers.get('retry-after')) || '').trim();
      const wait = said === '' ? NaN : Number(said);
      const ms = Math.min(Math.min(Number.isFinite(wait) && wait >= 0 ? wait : 2, 30), maxWait) * 1000;
      if (ms > left()) throw err('Asana was slow', undefined, { slow: true });
      await sleep(ms);
      if (again) await again();   // the caller's own last look before the same request is sent once more; it throws to stop it
    }
    if (r.status === 401 || r.status === 403) throw err('Asana refused the helper\'s token for this task', r.status);
    if (r.status === 404) throw err('The Asana task is gone', 404);
    if (!r.ok) throw err('Asana answered ' + r.status, r.status);
    const j = await r.json();
    return whole ? j : j.data;   // `whole`: a paged list's next_page with it
  }; call.telling = made; return call; };
  return made(o.tells);
}

/* THE LAST LOOK. Every write here goes through it: `look` reads the task again right before the write (after notices.js has read its followers, which
   takes time) and once more before each new try when Asana was busy (up to 30 seconds), so a teammate's change made meanwhile is never written over.
   look() → true when there is nothing left to send, or throws to stop; anything else lets the write go.
   → { data } (Asana's answer) or { there: true }. What a look throws carries `notSent`: nothing was written. */
async function lastLook(call, method, path, body, look, until) {
  let late = null;
  const again = async () => {
    try { if (await look()) late = { there: true }; }
    catch (e) { const x = e && typeof e === 'object' ? e : new Error(String(e)); x.notSent = true; late = { e: x }; }
    if (late) throw late.e || new Error('It is there already');
  };
  again.first = true;
  try { return { data: await call(method, path, body, until, again) }; }
  catch (e) { if (late && late.there) return { there: true }; throw e; }
}

/* ---------- the folder step (stage 9, helper/folder-make.js) ----------
   When the helper has made a job's Drive folder it may fill the "🛜 Google Drive Link" field of the job's Asana task with the folder's link, only while
   folder-make.js's own switch lets it (%USERPROFILE%\.gvc-helper\folder-asana.json; this file never sees `on` or `only`) and only when that field is
   blank. This field is written HERE ON PURPOSE, outside FIELDS (the queue's list, 0021's asana_field_of): a custom field change makes no Inbox
   notification, and the folder step is not a fact someone edited in the workspace. It never comments, assigns, follows or ticks: the folder step
   itself is ticked through the queue (findFolderStep, then a row of field 'step').
     writeFolderStep(call, { taskGid, url, replaces }) → { wrote, notes } (null with no task gid)
       `replaces` (a fresh folder, D166): the old folder's link; the field is also written when it holds that folder's id
     folderCaller(cfg) → the helper's Asana call for folder-make.js (null with no token), wrapping asanaCall */
const DRIVE_FIELD = '🛜 Google Drive Link';

function folderCaller(cfg, fetch) {
  const token = cfg && cfg.asanaToken;
  return token ? asanaCall({ token, fetch }) : null;
}

// a Drive folder's id in a link (match-check.js folderIdOf reads the same two shapes)
const driveId = url => (/\/folders\/([\w-]+)/.exec(String(url || '')) || /[?&]id=([\w-]+)/.exec(String(url || '')) || [])[1] || null;
async function writeFolderStep(call, o) {
  o = o || {};
  if (!o.taskGid || typeof call !== 'function') return null;
  const gid = encodeURIComponent(o.taskGid);
  const out = { wrote: false, notes: [] };
  const at = '/tasks/' + gid + '?opt_fields=name,custom_fields.name,custom_fields.type,custom_fields.resource_subtype,custom_fields.text_value,custom_fields.display_value';
  const task = await call('GET', at), linkIn = f => (f ? String(f.text_value != null ? f.text_value : f.display_value || '').trim() : '');
  const DUP = 'The Asana task is marked as a duplicate, so its Drive Link was left as it is.';
  if (o.url && LINK.isDuplicate(task.name)) out.notes.push(DUP);
  else if (o.url) {
    const field = findField(task.custom_fields, DRIVE_FIELD), has = linkIn(field);
    const old = !!o.replaces && !!driveId(o.replaces) && driveId(has) === driveId(o.replaces);
    if (!field) out.notes.push('The Asana task has no ' + DRIVE_FIELD + ' field.');
    else if (has && !old) out.notes.push('Asana\'s Drive Link already has a value; left as it is.');
    else {
      let marked = false;
      const r = await lastLook(call, 'PUT', '/tasks/' + gid, { data: { custom_fields: { [field.gid]: valueFor(field, o.url) } } },
        async () => { const t = await call('GET', at); marked = LINK.isDuplicate(t.name); return marked || linkIn(findField(t.custom_fields, DRIVE_FIELD)) !== has; });
      if (r.there) out.notes.push(marked ? DUP : 'Asana\'s Drive Link was filled meanwhile; left as it is.');
      else out.wrote = true;
    }
  } else out.notes.push('No Drive link yet, so Asana\'s Drive Link was not filled.');

  return out;
}

/* the folder step of a listing's checklist, once Asana has made it (folder-make.js asks, at most once a minute): { step: { gid, name } } when exactly one open
   step is called that and the task's Drive Link still holds this folder; { wait: true } while there is no such step yet; { no: why } otherwise.
   It only reads: the tick itself is a row of the queue, like every other (writeStepRow). */
async function findFolderStep(call, o) {
  const gid = encodeURIComponent(o.taskGid);
  const subs = ((await call('GET', '/tasks/' + gid + '/subtasks?limit=100&opt_fields=name,completed')) || []).filter(t => t && STEP.FOLDER.test(String(t.name || '')));
  if (!subs.length) return { wait: true };
  const open = subs.filter(t => !t.completed);
  if (open.length !== 1) return { no: open.length ? 'more than one open folder step' : 'the folder step is done already' };
  const task = await call('GET', '/tasks/' + gid + '?opt_fields=name,custom_fields.name,custom_fields.text_value,custom_fields.display_value');
  if (LINK.isDuplicate(task && task.name)) return { no: 'the Asana task is marked as a duplicate' };
  const field = findField(task && task.custom_fields, DRIVE_FIELD), has = field ? (field.text_value != null ? field.text_value : field.display_value) : null;
  if (!driveId(o.url) || driveId(has) !== driveId(o.url)) return { no: 'Asana\'s Drive Link is not this folder' };
  return { step: { gid: String(open[0].gid), name: String(open[0].name) } };
}

/* ---------- a listing's stage (R3, D158): the header says the rules ---------- */
// the workspace field keys 0028's asana_field_of maps: the only rows the queue reads while the stage switch is off
const WORKSPACE_KEYS = ['agentIds', 'lotSize', 'zip', 'county', 'mapsUrl', 'listingUrl'];
const STAGE_FIELD = 'Listing Status';
const STAGE_OLD_MS = 10 * 60000;   // a stage row older than this is failed, never written
const STAGE_SAY_MS = 60000;        // a switch's new word goes to sync_state at most this often
const SAME_SAY_MS = 3 * 60000;     // and the same word again this often (a page believes it for 15 minutes, and a long job can hold a minute's run up)
const tooSoon = (state, at, word) => !!state.at && Math.abs(at.getTime() - state.at) < (state.said === word ? SAME_SAY_MS : STAGE_SAY_MS);
const STAGE_OLD_READ = 50;         // the old-row read's cap (a handful of rows at most are ever there)
const WHY_TRIES = 3;               // keepWhy's tries on a version conflict
const STAGE_TASK_FIELDS = ['name', 'completed', 'memberships.project.gid', 'memberships.section.gid', 'memberships.section.name',
  'custom_fields.name', 'custom_fields.resource_subtype', 'custom_fields.enum_value.name', 'custom_fields.enum_options.name',
  'custom_fields.enum_options.enabled'].join(',');
const SECTIONS = new Map();        // a project's sections, read once per helper run
const SAID = { at: 0 };            // when the switch's word last went to sync_state
const MORE_MARKETS = MK.CODES.filter(m => m !== 'NYC' && MOVES.switchKind(m));   // the markets R11 added, each with a switch row of its own
const elsewhere = market => MORE_MARKETS.indexOf(market) !== -1;

/* the switch, read strictly and never thrown from: { on, back } for New York. A file that names other markets (R11,
   { "on": true, "markets": { "NJ": { "on": true } } }) adds `markets` ({ NJ: { on, back } }, for the ones it names, on or not), and one that has the
   word `pipeline` adds that (exactly true lets a task that is on ND Pipeline too be moved). A file with neither gives New York's two and nothing else,
   and a market can be on while New York is off. `back` (R3c) is true only when `on` is too and the key is exactly true:
   it is the second word that lets the moves that email people (bring it back, the deal that fell through) be made. `prep` (R11b,
   { "prep": ["NYC"] }) lists the markets where an Active listing may go back to In Prep to List to be relisted; only a list of markets
   counts (anything else is none), and a market needs its own `on` as well (prepIsOn) */
function readStageSwitch(file) {
  const off = { on: false, back: false };
  try {
    const j = JSON.parse(fs.readFileSync(typeof file === 'function' ? file() : file, 'utf8'));
    if (!j || typeof j !== 'object' || Array.isArray(j)) return off;
    const one = m => { const on = !!m && typeof m === 'object' && !Array.isArray(m) && m.on === true; return { on, back: on && m.back === true }; };
    const sw = one(j), own = k => Object.prototype.hasOwnProperty.call(j, k);
    if (own('markets') && j.markets && typeof j.markets === 'object' && !Array.isArray(j.markets)) {
      const named = MORE_MARKETS.filter(m => Object.prototype.hasOwnProperty.call(j.markets, m));
      if (named.length) sw.markets = Object.assign({}, ...named.map(m => ({ [m]: one(j.markets[m]) })));
    }
    if (own('forward') && j.forward !== true) sw.forward = false;
    if (own('pipeline')) sw.pipeline = j.pipeline === true;
    if (own('prep')) sw.prep = MK.CODES.filter(m => Array.isArray(j.prep) && j.prep.indexOf(m) !== -1);
    return sw;
  } catch (e) { return off; }
}
/* one market's own part of it ({ on, back }); a listing with no market is New York's, as it always was here */
function stageFor(sw, market) {
  if (!elsewhere(market)) return { on: !!sw && sw.on === true, back: !!sw && sw.on === true && sw.back === true };
  return (sw && sw.markets && sw.markets[market]) || { on: false, back: false };
}
const prepIsOn = (sw, market) => !!sw && Array.isArray(sw.prep) && sw.prep.indexOf(market) !== -1 && stageFor(sw, market).on;
const anyStageOn = sw => !!sw && (sw.on === true || MORE_MARKETS.some(m => stageFor(sw, m).on));
function stageSwitchFile(home) { return path.join(home || require('./config.js').home(), 'stage-write.json'); }
function stageWord(sw) { return sw && sw.on === true ? (sw.back === true ? 'on+back' : 'on') : 'off'; }
/* the queue's read: only the workspace's field edits, stage rows only while the stage switch is on in some market (each is then held to its own), fix rows (R9) only while theirs is */
function queueFilter(sw, fix, step, name, price, assign, comment) { return 'field=in.(' + WORKSPACE_KEYS.concat(anyStageOn(sw) ? ['stage'] : [], fix && fix.on === true ? [FIX.FIELD] : [], step && step.on === true ? [STEP.FIELD] : [], name && name.on === true ? [AF.FIELD] : [], price && price.on === true ? PW.KINDS : [], assign && assign.on === true ? [TF.ASSIGN] : [], comment && comment.on === true ? [TF.COMMENT] : []).join(',') + ')'; }

/* every reason a stage row can store. The job page shows it after "Asana could not be updated: ", so each starts
   lower-case (or with "Asana"), ends without a full stop and uses no word of the workspace's insides. The page reads
   two of them for itself (assets/js/job-page/stage-ask.js; a test holds both ends to these words): `keep` means the
   reason could not be saved, so Asana was never called, and a reason ending "Check Asana" means nobody knows what was
   written. After every other reason nothing was written, and the page says so. */
const STAGE_SAY = {
  changed: 'Asana already shows a different status',
  setup: 'Asana doesn\'t have that section set up. Tell Matt',
  link: 'this listing\'s Asana link has changed. Tell Matt',
  complete: 'the Asana task is marked complete',
  old: 'took too long',
  oldWorking: 'took too long. Check Asana',
  restart: 'the desktop app restarted mid-change. Check Asana',
  keep: 'the reason could not be saved. Try again',
  refused: 'Asana refused the change. Tell Matt',
  no: 'Asana did not accept the change',
  away: 'Asana couldn\'t be reached',
  awayMaybe: 'Asana did not answer. Check Asana',
  dark: 'that change is switched off right now. Change it in Asana',
  moved: 'it has already been moved in Asana',
  notGrave: 'it is not in Asana\'s Graveyard any more',
  busy: 'Asana is busy. Try again in a few minutes',
  built: 'this house is still being built, so it can\'t be moved that way yet',
  house: 'only a new house in a New Jersey development can be moved that way',
  noDate: 'its Exclusive Date is blank in Asana. Fill it in, then try again',
  noStatusField: 'Asana has no Listing Status on this listing. Tell Matt',
  noDateField: 'Asana has no Exclusive Date on this listing. Tell Matt',
  dateNewer: 'Asana has a different date for this now',
  dateNoField: 'Asana has no place for that date on this listing. Tell Matt',
  dateCap: 'that is all the date changes for today. Change it in Asana',
  dateCount: 'today\'s count of changes could not be read. Tell Matt',
  dateMaybe: 'Asana did not answer when the date was sent. Check Asana',
  dateOnly: 'the date was saved, but the listing was not moved',
  dateAway: 'the date was saved, then Asana did not answer. Check Asana',
  pipeline: 'this listing is on the new development pipeline too. Move it in Asana',
  project: 'this listing is in a different Asana project from its market\'s. Tell Matt',
  buy: 'this is a buyer\'s deal, so it can\'t be moved from here',
  gone: 'the Asana task is gone',
  duplicate: 'the Asana task is marked as a duplicate. Tell Matt',
  split: 'Asana\'s section and Listing Status don\'t agree on it. Fix that in Asana, then try again',
  again: 'this home is already a pitch or a listing again',
  unsure: 'Asana may already have an open task for this home, or could not be checked. Look in Leads and In Prep to List first',
  wrong: 'something went wrong. Tell Matt'
};
/* a refusal: `message` is the full reason (the log's and the proof's), `said` the row's (one of STAGE_SAY) */
function stop(message, said) { const e = new Error(message); e.said = said; return e; }

/* the one address of a section move (writeStage's POST) and the test of whether a call is that move: the string exists here only, so the proof
   (helper/back-prove.js) can count what it did without holding an address of its own */
function sectionAddPath(sectionGid) { return '/sections/' + encodeURIComponent(sectionGid) + '/addTask'; }
function isSectionMove(method, path, sectionGid) { return method === 'POST' && !!sectionGid && path === sectionAddPath(sectionGid); }

/* a stage row's stored reason: always one of STAGE_SAY, whatever was thrown */
function plainReason(e) {
  const S = STAGE_SAY, said = e && e.said, t = String((e && e.message) || e || '').trim();
  if (said && (e.notSent || Object.keys(S).some(k => S[k] === said))) return said;
  if (/refused the helper/i.test(t)) return S.refused;
  if (/^Asana answered 5\d\d/.test(t)) return S.away;   // Asana is down: no refusal
  if (/^Asana answered \d+/.test(t)) return S.no;
  if (/^Asana couldn.t be reached/.test(t)) return S.away;
  if (/^Asana is busy/.test(t)) return S.busy;
  if (/^The Asana task is gone/.test(t)) return S.gone;
  return S.wrong;
}
/* the full reason, for the log and the proof (never stored in a row): plain, no full stop at the end, never "helper" */
function fullReason(e) {
  let t = String((e && e.message) || e || '').trim();
  if (/refused the helper/i.test(t)) t = 'Asana refused the desktop app\'s sign-in for this task';
  else if (/^Asana answered \d+/.test(t)) t = 'Asana did not accept the change';
  return t.replace(/\bhelper\b/gi, 'desktop app').replace(/[.\s]+$/, '').slice(0, 300) || 'Something went wrong';
}

/* the task as stageOf takes it: its Listing Status option's name, and its section in THIS project */
function stageShape(task, projectGid) {
  const field = findField(task && task.custom_fields, STAGE_FIELD) || null;
  const member = ((task && task.memberships) || []).find(m => m && m.project && String(m.project.gid) === String(projectGid)) || null;
  const status = field && field.enum_value && field.enum_value.name ? String(field.enum_value.name) : null;
  return { field, member, shape: { fields: { [STAGE_FIELD]: status }, section: member && member.section && member.section.name ? String(member.section.name) : null } };
}

/* THE STAGE WRITE: a section move, at most three calls on one task, and nothing else.
     1. GET the task (custom fields, memberships, completed)
     2. GET the project's sections (once per helper run per project; only when the section must change)
     3. POST the task into the section
   The Listing Status is read (it decides the task's stage) and NEVER written: Asana's own rule sets it from the section.
   A task already in the section returns with nothing written, before any other test of its stage (a retry after
   Asana's rule has set the status finds it quiet). Every refusal comes before the write: a completed task, a task not
   in that project, a task marked [Duplicate], one with no Listing Status field (renamed in Asana), one whose section and status disagree (opts.agree: a forward move or a pitch's answer), a task outside the section a bring-back must start from (opts.fromSection, a word or list of words: a status can
   lag a section move, so the section is that move's own test; with o.moved that refusal and the next one say "it has already been moved in Asana"), a house whose task is in TJ New Dev now (opts.notBuilt, its market), a stage the move is not allowed from (opts.allowed), a missing
   section. opts.hold(task) (a forward move's date) looks at the task last of all, there already or not, and throws to refuse. opts.ready(task) is the move's own last test of the task as it is now: it throws to refuse, and only with it does the read ask for the
   fields' values. opts.before() runs just before the POST, after every refusal. The task is read and every test above asked once more after before(), right before the POST,
   and again before a POST that Asana was too busy for (429) is sent anew (lastLook); a refusal there sends nothing, and a task found in the section by then is left as it is. A failure of the POST itself carries `wrote` (and `before`) so the caller knows the move may have landed. */
async function writeStage(taskGid, projectGid, target, opts) {
  const o = opts || {}, call = o.call;
  if (typeof call !== 'function') throw new Error('There is no Asana sign-in to write with');
  if (!taskGid || !projectGid) throw new Error('The listing has no Asana task or project');
  if (!target || !target.section) throw new Error('There is no section to move the task to');
  const cache = o.sections || SECTIONS;
  const gid = encodeURIComponent(taskGid);
  const wrote = { section: false };
  // a word, or a list of words that mean the same place
  const wantSection = [].concat(target.section).map(MAP.norm).filter(Boolean);
  let before = null, section = null;
  // the task as it is now, and every test of it. → true when it is there already
  const look = async () => {
    const task = await call('GET', '/tasks/' + gid + '?opt_fields=' + STAGE_TASK_FIELDS + (o.ready || o.hold ? ',' + VALUE_FIELDS : ''));
    const now = stageShape(task, projectGid);
    before = { status: now.shape.fields[STAGE_FIELD], section: now.shape.section, stage: MAP.stageOf(now.shape).stage || null };
    if (!task || task.completed) throw stop('The Asana task is marked complete', STAGE_SAY.complete);
    if (!now.member) throw stop('The Asana task is not in its listings project', STAGE_SAY.link);
    if (LINK.isDuplicate(task.name)) throw stop('The Asana task is marked as a duplicate', STAGE_SAY.duplicate);   // there already or not: a date is never sent to one either
    if (!now.field) throw stop('The Asana task has no Listing Status field', STAGE_SAY.noStatusField);   // renamed or taken off: the move would land, but the sync would never show it here
    if (!wantSection.length) throw new Error('There is no section to move the task to');
    if (o.notBuilt && MOVES.beingBuilt({ market: o.notBuilt, asana: { section: before.section } })) throw stop('The Asana task is in TJ New Dev', STAGE_SAY.built);
    if (wantSection.indexOf(MAP.norm(before.section)) !== -1) {
      // there already, but its status still says the stage it was to leave: "done" would leave it reading In contract here
      if (o.statusToo && before.status && o.statusToo(MAP.stageOf({ section: null, fields: { [STAGE_FIELD]: before.status } }).stage)) throw stop('The task\'s section (' + before.section + ') and Listing Status (' + before.status + ') disagree', STAGE_SAY.split);
      if (o.hold) o.hold(task); return true;
    }
    if (o.fromSection) {
      const from = [].concat(o.fromSection).map(MAP.norm).filter(Boolean);
      if (from.indexOf(MAP.norm(before.section)) === -1) throw o.moved ? stop('The Asana task is not in the section this move starts from', STAGE_SAY.moved) : stop('The Asana task is not in the Graveyard section any more', STAGE_SAY.notGrave);
    }
    // a person set one and not the other: which is right can't be told, and the move would settle it unasked. A blank status, or one nobody here knows, says nothing
    if (o.agree) {
      const by = f => MAP.stageOf(f).stage, said = before.status && by({ section: null, fields: { [STAGE_FIELD]: before.status } }), sits = by({ section: before.section, fields: {} });
      if (said && sits && said !== sits) throw stop('The task\'s section (' + before.section + ') and Listing Status (' + before.status + ') disagree', STAGE_SAY.split);
    }
    // the section has to say so too: a status can be left behind when a task is dragged to Complete or Closed, and a section nobody here knows is no go
    if (typeof o.allowed === 'function' && (o.allowed(before.stage) !== true || o.allowed(MAP.stageOf({ section: before.section, fields: {} }).stage) !== true)) throw o.moved ? stop('The Asana task is not at a stage this move starts from', STAGE_SAY.moved) : stop(STAGE_SAY.changed, STAGE_SAY.changed);
    if (o.ready) o.ready(task);
    if (o.hold) o.hold(task);
    if (o.also && section) await o.also();   // right before the move only: it needs the project's sections
    return false;
  };
  if (await look()) return { before, wrote };
  const key = String(projectGid);
  if (!cache.has(key)) cache.set(key, (await call('GET', '/projects/' + encodeURIComponent(projectGid) + '/sections?opt_fields=name')) || []);
  section = cache.get(key).find(x => x && x.gid && wantSection.indexOf(MAP.norm(x.name)) !== -1) || null;
  if (!section) throw stop('Asana\'s project has no section called ' + [].concat(target.section)[0], STAGE_SAY.setup);
  if (o.before) await o.before();
  try { if ((await lastLook(call, 'POST', sectionAddPath(section.gid), { data: { task: String(taskGid) } }, look)).there) return { before, wrote }; }
  catch (e) { if (!(e && e.notSent)) { e.wrote = wrote; e.before = before; } throw e; }
  wrote.section = true;
  return { before, wrote };
}

/* BACK TO PREP (R11b): what writeStage is given for 'to-prep', here once for the desktop app and for its proof. The task as it is now must be
   in the Active section, at a stage the move is allowed from, and ready: a blank Exclusive Date would have Asana add a second checklist, so it
   is refused, and so is a task whose date can't be read (GVC_MARKETS.relistReady). New Jersey and Florida also ask that it isn't in TJ New Dev. */
function prepOptions(market, kind, side) {
  return Object.assign({
    fromSection: MOVES.of('to-prep').fromSection, allowed: stage => MOVES.allowedFrom('to-prep', stage), moved: true,
    ready: task => {
      const r = MK.relistReady({ market, kind, side, asana: { fields: keptFields(task || {}) } });
      if (r === 'blank') throw stop('The Exclusive Date is blank in Asana', STAGE_SAY.noDate);
      if (r !== 'ok') throw stop('The Asana task has no Exclusive Date field', STAGE_SAY.noDateField);
    }
  }, elsewhere(market) ? { notBuilt: market } : {});
}

/* THE REASON (R3b, D164): the word kept in the listing's own properties.asana before the task is moved, because Asana
   cannot hold it, and (R3c) the stage it left, offFrom, so Bring it back can offer to go back to where it was. storeWhy is
   the one place the row is changed: it re-reads the row (id, version, asana), makes the new asana from the FRESH one (a field
   another writer added survives) and updates by version; a version conflict re-reads and tries again, three tries in all. It
   never throws: true when stored, false when not (the third failure goes to the log). */
async function storeWhy(db, p, make, log, what) {
  let last = null;
  for (let i = 0; i < WHY_TRIES; i++) {
    try {
      const rows = await db.select('properties', { id: p.id }, 'id,version,asana', { limit: 1 });
      const row = rows && rows[0];
      if (!row) { last = new Error('the listing is not there'); break; }
      await db.update('properties', { id: row.id }, { asana: make(Object.assign({}, row.asana || {})) }, { version: row.version });
      return true;
    } catch (e) {
      last = e;
      if (!e || e.name !== 'ConflictError') break;
    }
  }
  try { (log || console.log)(what + ': ' + fullReason(last)); } catch (x) { /* the log is never why a row is left working */ }
  return false;
}
/* keepWhy(db, p, word, at, log, stage): sets offWhy and offWhyAt, and offFrom only when the stage it left (the sixth argument) is Prep or
   Live. Through the retry door the stored stage may already read Off market: offFrom is then left as it was. */
async function keepWhy(db, p, word, at, log, stage) {
  const when = (at instanceof Date ? at : new Date()).toISOString();
  const from = stage === 'Prep' || stage === 'Live' ? { offFrom: stage } : {};
  return storeWhy(db, p, asana => Object.assign(asana, { offWhy: word, offWhyAt: when }, from), log, 'A stage change could not keep its reason');
}
/* clearWhy: after a bring-back, takes offWhy, offWhyAt and offFrom out of the listing's asana. Never throws; true or false. */
async function clearWhy(db, p, log) {
  return storeWhy(db, p, asana => { delete asana.offWhy; delete asana.offWhyAt; delete asana.offFrom; return asana; }, log, 'A bring-back could not clear the old reason');
}

/* relistAt (R11b): when the workspace itself sent an Active listing back to In Prep to be relisted. The Errors page's stage line waits on it
   (assets/js/match-check.js M1), and the sync keeps it only while it is true (apply.js snapshotOf). Never throws; true or false. */
async function markRelist(db, p, at, log) {
  return storeWhy(db, p, asana => Object.assign(asana, { relistAt: at.toISOString() }), log, 'A move back to In Prep could not be noted on the listing');
}
async function unmarkRelist(db, p, log) {
  return storeWhy(db, p, asana => { delete asana.relistAt; return asana; }, log, 'A move back to In Prep that Asana refused could not be taken off the listing');
}

/* the proof's Asana call (null with no token): the same shared request, so stage-prove.js names no request of its own */
function stageCaller(cfg, fetch) { return folderCaller(cfg, fetch); }

/* what the proof (helper/stage-prove.js) records and compares, read with two GETs and nothing written:
   { name, completed, status, section, stage, followers: [{ gid, name }], subtasks: [{ gid, name, completed }], comments }
   (comments is the number of comment stories in the task's one response: system stories such as a section change do not count)
   `full` (helper/fix-prove.js) adds: fields { name: value } for every custom field, due, assignee, places (every project and section the task is in)
   and each subtask's due date */
async function stageRecord(call, taskGid, projectGid, opts) {
  const who = !!(opts && opts.who), full = !!(opts && opts.full);   // only the bring-back proof asks who each subtask is assigned to and what kind of story each is
  const gid = encodeURIComponent(taskGid);
  const task = await call('GET', '/tasks/' + gid + '?opt_fields=' + STAGE_TASK_FIELDS + ',followers.name' + (full ? ',due_on,assignee.name,memberships.project.name,' + VALUE_FIELDS : ''));
  const subs = await call('GET', '/tasks/' + gid + '/subtasks?opt_fields=name,completed' + (who ? ',assignee.name' : '') + (full ? ',due_on' : ''));
  const stories = await call('GET', '/tasks/' + gid + '/stories?opt_fields=type' + (who ? ',resource_subtype' : '') + (opts && opts.list ? ',created_by.gid,created_by.resource_type,custom_field.name,text' : ''));
  const now = stageShape(task, projectGid);
  const by = (a, b) => String(a.gid).localeCompare(String(b.gid));
  return Object.assign({ name: String((task && task.name) || ''), completed: !!(task && task.completed), inProject: !!now.member,
    status: now.shape.fields[STAGE_FIELD], section: now.shape.section, stage: MAP.stageOf(now.shape).stage || null,
    followers: ((task && task.followers) || []).map(f => ({ gid: String(f.gid), name: String(f.name || '') })).sort(by),
    subtasks: (subs || []).map(s => Object.assign({ gid: String(s.gid), name: String(s.name || ''), completed: !!s.completed }, who ? { assignee: s.assignee && s.assignee.name ? String(s.assignee.name) : null } : {}, full ? { due: s.due_on || null } : {})).sort(by),
    comments: (stories || []).filter(x => x && x.type === 'comment').length }, who ? { stories: (stories || []).reduce((n, x) => { const k = String((x && x.resource_subtype) || (x && x.type) || 'unknown'); n[k] = (n[k] || 0) + 1; return n; }, {}) } : {}, full ? {
    fields: ((task && task.custom_fields) || []).reduce((n, f) => { const v = valueOf(f); n[String(f.name)] = v === undefined ? null : v; return n; }, {}),
    due: (task && task.due_on) || null, assignee: task && task.assignee ? String(task.assignee.name || task.assignee.gid) : null,
    places: ((task && task.memberships) || []).filter(m => m && m.project).map(m => ({ gid: String(m.project.gid) + '/' + String((m.section && m.section.gid) || ''), project: String(m.project.name || m.project.gid), section: (m.section && m.section.name) || null })).sort(by)
  } : {}, opts && opts.list ? {   // each story by its number, for the scripts that change one field twice (fix-prove.js `storyLines`); the words of a field's change only, never a comment's
    list: (stories || []).filter(Boolean).map(s => { const kind = String(s.resource_subtype || s.type || 'unknown'), one = { gid: String(s.gid), kind, by: s.created_by && s.created_by.gid && s.created_by.resource_type === 'user' ? String(s.created_by.gid) : null };
      return /custom_field_changed$/.test(kind) ? Object.assign(one, { field: (s.custom_field && s.custom_field.name) || null, text: s.text || null }) : one; })
  } : {});
}

/* the account every write here is made under, by its number: whose stories are the app's own */
async function accountOf(call) {
  const me = await call('GET', '/users/me?opt_fields=name');
  if (!me || !me.gid) throw new Error('Asana did not say which account this is');
  return String(me.gid);
}

const stageTooOld = (w, at) => { const t = Date.parse(w && w.asked_at); return !Number.isFinite(t) || at.getTime() - t > STAGE_OLD_MS; };

/* old stage rows are never written: every waiting or working one older than 10 minutes is failed, one by id,
   whatever the switch says (equality filters, a capped read). Then (R11) a waiting row of a New Jersey or Florida listing whose market is
   off is failed at once: with that market the only one on and then switched off, nothing else would look at its rows for ten
   minutes. New York's are left waiting, as they always were. */
async function failOldStageRows(db, at, sw) {
  let n = 0;
  const young = [];
  for (const status of ['waiting', 'working']) {
    const rows = await db.select('asana_writes', { field: 'stage', status }, 'id,status,asked_at,property_id', { order: 'asked_at.asc', limit: STAGE_OLD_READ });
    for (const w of rows || []) {
      if (!stageTooOld(w, at)) { if (status === 'waiting' && w.property_id) young.push(w); continue; }
      // a waiting row was never started, so nothing was written; a working one may have been stopped part-way
      const hit = await db.update('asana_writes', { id: w.id, status }, { status: 'failed', done_at: at.toISOString(), error: status === 'working' ? STAGE_SAY.oldWorking : STAGE_SAY.old });
      if (hit && hit.length) n++;
    }
  }
  if (!young.length || (sw && sw.on === true)) return n;   // with New York on every stage row is taken in the same run, and writeStageRow refuses these there
  const ids = [...new Set(young.map(w => String(w.property_id)))];
  const props = await db.select('properties', {}, 'id,market', { limit: ids.length, where: ['id=in.(' + ids.join(',') + ')'] });
  const marketOf = new Map((props || []).map(p => [String(p.id), p.market]));
  for (const w of young) {
    const market = marketOf.get(String(w.property_id));
    if (!elsewhere(market) || stageFor(sw, market).on) continue;
    const hit = await db.update('asana_writes', { id: w.id, status: 'waiting' }, { status: 'failed', done_at: at.toISOString(), error: STAGE_SAY.dark });
    if (hit && hit.length) n++;
  }
  return n;
}

/* the switch's word for the page and ask_stage: one row upserted, at most once a minute, no table read. A market the file names has a row of its
   own beside it, and so has the pipeline's release; one it named before and names no longer is said to be off (once, or it would stand for 15 minutes). */
/* THE DATE A FORWARD MOVE CARRIES (0075): the row's stage_on, over stage_from, the date the person saw. `hold` looks at the task at each read: owed when
   Asana still holds stage_from, nothing owed when it holds stage_on already, refused (with Asana's date in `seen`) on anything else. `send` is the one
   write, counted in the day's 60 with the other date changes; an unclear answer is settled by one more read. */
function moveDate(w, move, x, taskGid, projectGid) {
  const name = MOVES.dateField(w.value), day = v => (v ? String(v).slice(0, 10) : null), on = day(w.stage_on), from = day(w.stage_from);
  const fieldOf = task => findField(task && task.custom_fields, name) || null;
  const d = { owed: null, landed: false };
  if (!name || !on) return Object.assign(d, { hold: () => {}, send: async () => {} });
  if (FIX.yearWrong(on, NY.nyDay(x.at)) || on > NY.nyDay(x.at)) throw stop('That is not a day this can have happened', STAGE_SAY.wrong);
  // right before the date is sent: a task finished, marked [Duplicate] or moved elsewhere in that moment gets none, as the move itself would be refused
  const places = [].concat(move.fromSection || [], move.section).map(MAP.norm);
  const still = task => {
    if (!task || task.completed) throw stop('The Asana task is marked complete', STAGE_SAY.complete);
    if (LINK.isDuplicate(task.name)) throw stop('The Asana task is marked as a duplicate', STAGE_SAY.duplicate);
    if (!(task.memberships || []).some(m => m && m.section && m.project && String(m.project.gid) === String(projectGid) && places.indexOf(MAP.norm(m.section.name)) !== -1)) throw stop('The Asana task is not in the section this move starts from', STAGE_SAY.moved);
  };
  d.hold = task => {
    const field = fieldOf(task);
    if (!field || (field.resource_subtype || field.type) !== 'date') throw stop('The Asana task has no ' + name + ' field', STAGE_SAY.dateNoField);
    const now = valueOf(field);
    d.owed = sameIn(field, now, on) ? null : field;
    if (d.owed && !sameIn(field, now, from)) throw Object.assign(stop('Asana holds another date for ' + name, STAGE_SAY.dateNewer), { seen: { [move.date]: day(now) } });
  };
  d.send = async () => {
    const field = d.owed;
    if (!field) return;
    const c = readCount(x.countFile, x.at);
    if (c.bad) throw stop('The day\'s count of changes could not be read', STAGE_SAY.dateCount);
    if (c.n >= FIX_DAILY) throw stop('The day\'s changes are used up', STAGE_SAY.dateCap);
    try { writeCount(x.countFile, { day: c.day, n: c.n + 1 }); } catch (e) { throw stop('The day\'s count of changes could not be saved', STAGE_SAY.dateCount); }
    const at = '/tasks/' + encodeURIComponent(taskGid) + FIX_READ, has = t => { const f = fieldOf(t); return !!f && sameIn(f, valueOf(f), on); };
    let answer = null, lost = false;
    try {
      const r = await lastLook(x.call, 'PUT', at, { data: { custom_fields: { [field.gid]: valueFor(field, on) } } }, async () => { const t = await x.call('GET', at); still(t); d.hold(t); return !d.owed; });
      if (r.there) { d.landed = true; return; }
      answer = r.data;
    } catch (e) { if (e.notSent || (e.status >= 400 && e.status < 500)) throw e; lost = true; }   // refused: nothing was written. Anything else may have landed, or may still
    if (!has(answer)) {
      let again;
      try { again = await x.call('GET', at); } catch (e) { throw stop('Asana did not answer after the date was sent', STAGE_SAY.dateMaybe); }
      if (!has(again)) {
        if (lost) throw stop('Asana did not answer after the date was sent, and the date is not there', STAGE_SAY.dateMaybe);   // it may still land
        const f = fieldOf(again);
        throw f && sameIn(f, valueOf(f), from) ? stop('Asana did not save the date', STAGE_SAY.no) : stop('Asana holds another date after it was sent', STAGE_SAY.dateMaybe);
      }
    }
    d.owed = null; d.landed = true;
  };
  return d;
}
/* the forward moves' own word for the page and ask_forward(): the markets whose word is on+back, or 'off' ("forward": false in stage-write.json). Only an app
   that can make them writes this row, so one from before them is never sent one */
const FORWARD_SAID = { at: 0 };
function forwardWord(sw) {
  const on = sw && sw.forward !== false ? MK.CODES.filter(m => MOVES.switchKind(m) && stageFor(sw, m).back) : [];
  return on.length ? 'on:' + on.join(',') : 'off';
}
async function sayForwardSwitch(db, sw, at, state) {
  const word = forwardWord(sw);
  state = state || FORWARD_SAID;
  if (typeof db.upsert !== 'function' || tooSoon(state, at, word)) return false;
  state.at = at.getTime();
  try { await db.upsert('sync_state', [{ kind: MOVES.FORWARD_KIND, checked_at: at.toISOString(), ok: true, detail: word }], 'kind', { quiet: true }); state.said = word; return true; }
  catch (e) { state.at = 0; return false; }
}
async function sayStageSwitch(db, sw, at, state) {
  if (typeof db.upsert !== 'function') return false;
  const word = {}, was = state.words || {}, more = sw && sw.markets;
  MORE_MARKETS.forEach(m => { if (more && more[m]) word[MOVES.switchKind(m)] = stageWord(stageFor(sw, m)); });
  if (sw && 'pipeline' in sw) word[MOVES.PIPELINE_KIND] = sw.pipeline === true ? 'on' : 'off';
  if (sw && sw.prep) { const on = sw.prep.filter(m => prepIsOn(sw, m)); word[MOVES.PREP_KIND] = on.length ? 'on:' + on.join(',') : 'off'; }
  Object.keys(was).forEach(k => { if (!(k in word) && was[k] !== 'off') word[k] = 'off'; });
  const row = (kind, detail) => ({ kind, checked_at: at.toISOString(), ok: true, detail });
  const said = JSON.stringify([stageWord(sw), word]);
  if (tooSoon(state, at, said)) return false;
  state.at = at.getTime();
  try { await db.upsert('sync_state', [row('stage-write', stageWord(sw))].concat(Object.keys(word).map(k => row(k, word[k]))), 'kind', { quiet: true }); state.words = word; state.said = said; return true; }
  catch (e) { state.at = 0; return false; }
}

/* ---------- start a listing's switch (part 1: nothing calls its writer yet, see the header) ---------- */
const START_SAID = { at: 0 };      // when the start-listing word last went to sync_state (its own memory, never SAID)
function readStartSwitch(file) {
  const off = { on: false, markets: [] };
  try {
    const j = JSON.parse(fs.readFileSync(typeof file === 'function' ? file() : file, 'utf8'));
    if (!j || typeof j !== 'object' || Array.isArray(j) || j.on !== true || !Array.isArray(j.markets)) return off;
    const word = FR.startWord(j.markets.filter(m => typeof m === 'string'));
    return word ? Object.assign({ on: true, markets: word.slice(3).split(',') }, j.pitch === false ? { pitch: false } : {}) : off;
  } catch (e) { return off; }
}
function startSwitchFile(home) { return path.join(home || require('./config.js').home(), 'start-listing.json'); }
function startWord(sw) { return sw && sw.on === true ? FR.startWord(sw.markets) : null; }
/* a pitch (0072) goes with it, in a row of its own that only an app that can make one writes: the same markets, or 'off' when the file says
   "pitch": false or the whole switch is off. Its own memory, so neither word holds the other back */
const PITCH_SAID = { at: 0 };
const pitchOn = sw => !!startWord(sw) && sw.pitch !== false;
async function sayPitchSwitch(db, sw, at, state) {
  const word = pitchOn(sw) ? startWord(sw) : 'off';
  state = state || PITCH_SAID;
  if (typeof db.upsert !== 'function' || tooSoon(state, at, word)) return false;
  state.at = at.getTime();
  try { await db.upsert('sync_state', [{ kind: FR.PITCH_KIND, checked_at: at.toISOString(), ok: true, detail: word }], 'kind', { quiet: true }); state.said = word; return true; }
  catch (e) { state.at = 0; return false; }
}
/* the word for the page: one row upserted, at most once a minute, and nothing at all while the switch is off */
async function sayStartSwitch(db, sw, at, state) {
  const word = startWord(sw);
  state = state || START_SAID;
  if (!word || typeof db.upsert !== 'function' || tooSoon(state, at, word)) return false;
  state.at = at.getTime();
  try { await db.upsert('sync_state', [{ kind: FR.START_KIND, checked_at: at.toISOString(), ok: true, detail: word }], 'kind', { quiet: true }); state.said = word; return true; }
  catch (e) { state.at = 0; return false; }
}

/* one stage row, already claimed: the row's own tests, its property for the project, then (a take-off only) the reason, then
   the move. The reason comes FIRST for a take-off: if it cannot be stored the row fails and nothing is sent to Asana. When the
   move then fails the stored word is left for the sync's snapshot to drop (apply.js snapshotOf).
   A `loud` move (a bring-back, the deal that fell through: R3c) stores no reason first: it needs the switch's second word (x.back,
   else STAGE_SAY.dark, before anything is written), makes the one section move, and only after the move landed clears the old
   reason words from the listing (a bring-back, and only when the row's own read held one). A move that may have landed (its POST had no
   answer, a server error or a body that would not parse) is stored as awayMaybe, never as a plain failure. The row is marked done by
   the caller, and the task is read again at once (follow-write.js): the stage follows from that read.
   Any listing is refused before anything is stored or sent when its task's project is not its own market's listings project (x.listings; no market
   counts as New York's, and a setup that names no project for the market refuses too). A New Jersey or Florida listing (R11) is also refused when its
   market is off (x.sw), when it is a house still being built, or when its task is a live line of ND Pipeline and that
   has not been released; its live section is tested again just before the move.
   A pitch's two (0072: 'won' and 'pitch-lost') start from the Leads section alone, say "already moved" when the task isn't there, and keep no reason.
   'pitch-mistake' is that same move with the word 'mistake' kept on the listing first, and 'pitch-back' the way back from either, to Leads.
   A forward move (0075) starts from its own section, says "already moved" when the task isn't there, writes its date first (moveDate), looks at the
   task again, then moves it. A task there already still gets the date it is owed. The date saved and the move not is said as exactly that.
   'to-prep' (R11b, an Active listing taken off to be relisted) keeps no reason: it needs the switch to name the market (sw.prep) and a listing of
   ours to sell or rent, is tested by prepOptions on the task as it is now, and stores relistAt just before the move. */
/* the last look before a pitch comes back: the same home added again a moment ago may have a task Asana holds and no page here yet */
async function nowhereElse(p, gid, x, projectGid) {
  const c = p.core || {};
  let there;
  try {
    if (!FR.tidy(c.address)) throw stop('The pitch has no address');
    there = await openHere(x.call, { pitch: true, market: p.market || 'NYC', type: p.kind === 'rental' ? 'rental' : 'resale', address: c.address, unit: c.unit, town: c.city, settled: true }, { sections: (x.sections || SECTIONS).get(String(projectGid)) });
  } catch (e) { if (e && (e.message === START_SAY.pitch || e.message === START_SAY.taken)) throw stop('The home is a pitch or a listing in Asana again', STAGE_SAY.again); throw stop('Asana could not say that the home has no other open task', STAGE_SAY.unsure); }
  if (there && String(there) !== String(gid)) throw stop('The home is a pitch again', STAGE_SAY.again);
}

async function writeStageRow(w, x) {
  if (stageTooOld(w, x.at)) throw stop('Took too long', STAGE_SAY.old);
  if (w.asana_field !== STAGE_FIELD) throw stop('The workspace does not write that as a stage', STAGE_SAY.link);
  const word = typeof w.value === 'string' ? w.value : '', move = MOVES.of(word);
  if (!move) throw stop('The workspace does not know that change', STAGE_SAY.link);
  const props = w.property_id ? await x.db.select('properties', { id: w.property_id }, 'id,version,stage,side,market,kind,dev_project_id,asana_gid,asana,place_id,core', { limit: 1 }) : [];
  const p = props && props[0];
  if (!p) throw stop('The listing is no longer in the workspace', STAGE_SAY.link);
  if (p.side === 'buy') throw stop('The listing is a buyer\'s deal', STAGE_SAY.buy);   // every move, every market; ask_stage() refuses one too
  if (!w.task_gid || String(p.asana_gid || '') !== String(w.task_gid)) throw stop('The listing is linked to a different Asana task now', STAGE_SAY.link);
  const projectGid = p.asana && p.asana.projectGid;
  if (!projectGid) throw stop('The workspace does not know which Asana project this listing is in', STAGE_SAY.link);
  // every market, New York too: the move is made inside the task's own project, so that has to be its market's listings project
  if (String((x.listings || {})[p.market || 'NYC'] || '') !== String(projectGid)) throw stop('The task is not in its market\'s listings project', STAGE_SAY.project);
  const more = elsewhere(p.market), back = more ? stageFor(x.sw, p.market).back : x.back === true;
  if (more) {
    if (!stageFor(x.sw, p.market).on) throw stop('That market is switched off', STAGE_SAY.dark);
    // its development may name it as the house without the listing naming the development (the database asks the same)
    const bare = p.market === 'NJ' && p.stage === 'Prep' && !p.dev_project_id && (move.group === 'house' || !p.asana.section);
    const house = bare && ((await x.db.select('dev_projects', { house_listing_id: p.id }, 'id', { limit: 1 })) || [])[0];
    // a house's own two moves: where its task is now is tested on the task itself (fromSection)
    if (move.group === 'house') { if (!MOVES.houseOk(p, !!house)) throw stop('That is no house of a New Jersey development', STAGE_SAY.house); }
    else if (MOVES.beingBuilt(house ? Object.assign({}, p, { dev_project_id: house.id }) : p)) throw stop('The house is still being built', STAGE_SAY.built);
    if (!x.sw || x.sw.pipeline !== true) {
      const line = ((await x.db.select('dev_pipeline', { asana_gid: String(w.task_gid) }, 'id,gone_at', { limit: 1 })) || [])[0];
      if (line && !line.gone_at) throw stop('The task is on ND Pipeline too, and that is not released', STAGE_SAY.pipeline);
    }
  }
  if (move.group === 'house' && !more) throw stop('That is no house of a New Jersey development', STAGE_SAY.house);
  if (move.loud && !back) throw stop('That change is switched off', STAGE_SAY.dark);
  const prep = move.group === 'prep', forward = move.group === 'forward', market = p.market || 'NYC';
  if (forward && x.sw && x.sw.forward === false) throw stop('Moving a listing forward is switched off', STAGE_SAY.dark);
  if (prep && !prepIsOn(x.sw, market)) throw stop('That change is switched off in this market', STAGE_SAY.dark);
  if (move.group === 'off') {
    // The reason is stored before the "already moved on" refusal on purpose. A word left on a listing that was never moved is not shown
    // (the page needs Off market to show it) and the sync drops it after ten minutes.
    const keep = x.keepWhy || keepWhy;
    if (!(await keep(x.db, p, word, x.at, x.log, p.stage))) throw stop('The reason could not be saved', STAGE_SAY.keep);
  }
  // a pitch added by mistake keeps that word (first, as a take-off's reason), so it never reads as one we lost; a lost one carries no such word
  const mistake = word === 'pitch-mistake', held = !!p.asana && 'offWhy' in p.asana;
  // another answer was given and done, and its move has not been read back yet: the task being where this one goes is that answer's doing, not this one's
  const other = move.group === 'pitch' && ((await x.db.select('asana_writes', { property_id: p.id, field: 'stage', status: 'done' }, 'id,value,done_at', { order: 'done_at.desc', limit: 1 })) || [])
    .some(q => q.id !== w.id && q.value !== word && (MOVES.of(q.value) || {}).group === 'pitch' && x.at.getTime() - Date.parse(q.done_at) < 86400000);
  if (other) {
    const t = await x.call('GET', '/tasks/' + encodeURIComponent(w.task_gid) + '?opt_fields=' + STAGE_TASK_FIELDS), now = stageShape(t, projectGid);
    if (move.fromSection.map(MAP.norm).indexOf(MAP.norm(now.shape.section)) === -1) throw stop('The task has left Leads since another answer', STAGE_SAY.moved);
  }
  if (mistake && !(await (x.keepWhy || keepWhy)(x.db, p, 'mistake', x.at, x.log))) throw stop('The reason could not be saved', STAGE_SAY.keep);
  if (word === 'pitch-lost' && held && !(await clearWhy(x.db, p, x.log))) throw stop('The old reason could not be cleared', STAGE_SAY.keep);
  // a pitch comes back only while its home isn't a live pitch or listing again (ask_stage asks the same)
  if (word === 'pitch-back' && p.place_id && ((await x.db.select('properties', { place_id: p.place_id }, 'id,stage,side,kind', { limit: 50 })) || [])
    .some(q => q.id !== p.id && q.side !== 'buy' && (q.kind || 'sale') === (p.kind || 'sale') && GP.LIVE.indexOf(q.stage) !== -1)) throw stop('The home is a pitch or a listing again', STAGE_SAY.again);
  // a bring-back is tested by the Graveyard section alone (a status can lag), the deal move by Asana's stage alone
  const opts = { call: x.call, sections: x.sections };
  if (forward || (move.group === 'pitch' && word !== 'pitch-back')) opts.agree = true;   // one out of the Graveyard is tested by its section alone
  if (more && move.group !== 'house') opts.notBuilt = p.market;
  let marked = false;
  const date = forward ? moveDate(w, move, x, w.task_gid, projectGid) : null;
  if (word === 'pitch-back') opts.also = () => nowhereElse(p, w.task_gid, x, projectGid);
  // the marker goes in just before the move, after every refusal; one that can't be stored is logged and the move is still made
  if (prep) Object.assign(opts, prepOptions(market, p.kind, p.side), { before: async () => { marked = await markRelist(x.db, p, x.at, x.log); } });
  else if (move.fromSection) { opts.fromSection = move.fromSection; if (['pitch', 'house'].indexOf(move.group) !== -1 || forward) opts.moved = true; if (forward) Object.assign(opts, { hold: date.hold, before: date.send }); } else { opts.allowed = stage => MOVES.allowedFrom(word, stage); if (move.group === 'fell') opts.statusToo = opts.allowed; }
  let res;
  try { res = await writeStage(w.task_gid, projectGid, { section: move.section }, opts); }
  catch (e) {
    if (move.group === 'fell' && e && e.said === STAGE_SAY.changed) throw stop('The deal task has already been moved in Asana', STAGE_SAY.moved);
    // the POST may have landed: no answer, a server error, or an answer whose body would not parse (a 4xx is a plain refusal)
    if (e && e.wrote && !(e.status >= 400 && e.status < 500)) e.said = date && date.landed ? STAGE_SAY.dateAway : STAGE_SAY.awayMaybe;
    else if (date && date.landed) throw stop('The date was saved; then: ' + fullReason(e), STAGE_SAY.dateOnly);
    else if (marked) await unmarkRelist(x.db, p, x.log);   // plainly refused, or never sent: nothing moved
    else if (mistake) await clearWhy(x.db, p, x.log);
    throw e;
  }
  if (date && date.owed) await date.send();   // the task was there already, without its date
  if (marked && !res.wrote.section) await unmarkRelist(x.db, p, x.log);   // a person moved it there in that moment
  // after the move: a bring-back clears the reason words, and only when the row's own read held one (never throws)
  if (move.group === 'back' && ['offWhy', 'offWhyAt', 'offFrom'].some(k => p.asana && Object.prototype.hasOwnProperty.call(p.asana, k))) await clearWhy(x.db, p, x.log);
  return res;
}

/* a stage row's market, read before it is taken; null (New York's way) when the listing is not there: the row then fails in its own words */
async function marketOfRow(db, w) {
  const p = w.property_id ? ((await db.select('properties', { id: w.property_id }, 'id,market', { limit: 1 })) || [])[0] : null;
  return (p && p.market) || null;
}

/* may whoever asked still ask, now that it is about to be sent? On the team today, in a role and a market that may: the rule the database asked when
   it was pressed (may_tick, may_ask_folder_for; helper/dev-asks.js asks the same). `who`: { name } for a change, { user_id } for a folder request.
   (The app itself asks for some folders: helper/scan.js, role 'helper'.) A read that fails throws: the row is left as it was, for the next run */
async function stillMay(db, who, market) {
  const m = await db.select('members', Object.assign({ active: true }, who), 'role,market,markets');
  if ((m || []).some(x => ['owner', 'admin', 'helper'].indexOf(x.role) !== -1)) return true;
  const ops = (m || []).filter(x => x.role === 'ops'), at = ops.length ? (typeof market === 'function' ? await market() : market) : null;   // the market is read for an ops manager only
  return !!at && ops.some(x => ((x.markets || []).length ? x.markets : [x.market]).indexOf(at) !== -1);
}
/* the market a waiting change is in: its listing's, else its development's */
async function marketAsked(db, w) {
  if (w.property_id || !w.dev_project_id) return marketOfRow(db, w);
  const d = ((await db.select('dev_projects', { id: w.dev_project_id }, 'id,market', { limit: 1 })) || [])[0];
  return (d && d.market) || null;
}

/* no edit is waiting or half-done; a read that fails says nothing, so the run goes on as usual */
async function nothingOpen(db) {
  try { const r = await db.select('asana_writes', {}, 'id,status', { limit: 1, where: ['status=in.(waiting,working)'] }); return Array.isArray(r) && !r.length; } catch (e) { return false; }
}

async function writeWaiting(o) {
  const db = o.db, token = o.cfg && o.cfg.asanaToken;
  if (!token) return { done: 0, failed: 0 };
  const clock = () => (o.now ? new Date(typeof o.now === 'function' ? o.now() : o.now) : new Date());
  const now = () => clock().toISOString();
  const call = asanaCall({ token, fetch: o.fetch, sleep: o.sleep });
  let done = 0, failed = 0;
  const sent = w => { if (o.onSent) { try { o.onSent(w); } catch (e) { /* reading it back never fails the write */ } } };   // follow-write.js reads the task again
  // the stage switch, read at use; old stage rows failed first, whatever it says; then its word for the page
  const swFile = o.switchFile || stageSwitchFile(o.home || (o.cfg && o.cfg.home));
  const sw = readStageSwitch(swFile);
  const idle = o.nothingWaits && o.nothingWaits() ? true : await nothingOpen(db);   // most minutes the app's one look (look.js) has just said so; else one read answers for the five below
  if (!idle) try { failed += await failOldStageRows(db, clock(), sw); } catch (e) { /* the next run tries again; a row's own age is checked before it is written */ }
  await sayStageSwitch(db, sw, clock(), o.stageState || SAID);
  await sayForwardSwitch(db, sw, clock(), o.forwardState);
  // Start a listing's switch, said to the page beside the stage one (and only from a home the app knows: a file that is not there says nothing)
  const startFile = o.startFile || ((o.home || (o.cfg && o.cfg.home)) ? startSwitchFile(o.home || o.cfg.home) : null);
  if (startFile) { const st = readStartSwitch(startFile); await sayStartSwitch(db, st, clock(), o.startState); await sayPitchSwitch(db, st, clock(), o.pitchState); }
  // a listing's dates (R9): old rows failed and half-done ones looked at whatever the switch says; then the switch's word
  const home = o.home || (o.cfg && o.cfg.home), fixFile = o.fixFile || fixSwitchFile(home), fixCall = asanaCall({ token, fetch: o.fetch, sleep: o.sleep, tries: 2, maxWait: 10 });
  if (!idle) try {
    failed += await failOldFixRows(db, clock());
    const h = await finishHalfDone(db, { call: fixCall, at: clock(), looked: o.fixLooked || FIX_LOOKED, sent });
    done += h.done; failed += h.failed;
  } catch (e) { /* the next run tries again; a row's own age is checked before it is written */ }
  const fixSw = readFixSwitch(fixFile);
  await sayFixSwitch(db, fixSw, clock(), o.fixState || FIX_STATE);
  // a finished step (0070): old rows failed whatever the switch says; then its word
  if (!idle) try { failed += await failOldStepRows(db, clock()); } catch (e) { /* as above */ }
  const stepSw = readStepSwitch(fixFile);
  await sayStepSwitch(db, stepSw, clock(), o.stepState || STEP_STATE);
  // a listing's address (address-write.js): old rows failed and half-done ones looked at whatever the switch says; then its word
  if (!idle) try {
    failed += await AD.failOldNameRows(db, clock());
    const h = await AD.finishHalfDoneNames(db, { call: fixCall, at: clock(), looked: o.fixLooked || FIX_LOOKED, sent });
    done += h.done; failed += h.failed;
  } catch (e) { /* the next run tries again; a row's own age is checked before it is written */ }
  const nameSw = AD.readNameSwitch(fixFile);
  await AD.sayNameSwitch(db, nameSw, clock(), o.nameState || AD.STATE);
  // an asking price and a contract price (price-write.js): the same three
  if (!idle) try {
    for (const k of PW.KINDS) failed += await AD.failOldNameRows(db, clock(), k);
    const h = await PW.finishHalfDonePrices(db, { call: fixCall, at: clock(), looked: o.fixLooked || FIX_LOOKED, sent, log: o.log || console.log });
    done += h.done; failed += h.failed;
  } catch (e) { /* the next run tries again; a row's own age is checked before it is written */ }
  const priceSw = AD.readNameSwitch(fixFile, 'prices');
  await AD.sayNameSwitch(db, priceSw, clock(), o.priceState || PW.STATE, PF.KIND);
  // who has a task, and a comment on it (talk-write.js): the same three, each kind with its own switch and word
  if (!idle) try {
    failed += await TW.failOldRows(db, clock());
    const h = await TW.finishHalfDone(db, { call: fixCall, at: clock(), looked: o.fixLooked || FIX_LOOKED, sent });
    done += h.done; failed += h.failed;
  } catch (e) { /* the next run tries again; a row's own age is checked before it is written */ }
  const talkSw = {};
  for (const k of TF.KINDS) {
    talkSw[k] = TW.readSwitch(fixFile, k);
    await AD.sayNameSwitch(db, talkSw[k], clock(), (o.talkState || TW.STATE)[k], TF.KIND[k]);
  }
  const rows = idle ? [] : await db.select('asana_writes', { status: 'waiting' }, '*', { order: 'asked_at.asc', limit: BATCH, where: [queueFilter(sw, fixSw, stepSw, nameSw, priceSw, talkSw.assign, talkSw.comment)].concat(await NT.holding(db) ? [NT_PEOPLE] : []) });
  // who is asking (notices.js): the fields a person saved in one go are one press; the app's own row may have to wait
  const same = (a, b) => a.task_gid === b.task_gid && a.asked_at === b.asked_at && a.asked_by === b.asked_by && a.field !== 'stage' && b.field !== 'stage', presses = [];
  const ours = w => w.field === STEP.FIELD && !w.asked_by;   // the one row nobody asks for: the folder step's tick (0070). Every other comes from a person's save
  const askingFor = async w => {
    if (w.field === TF.COMMENT) return NT.press('a comment');   // the task's followers
    if (w.field === TF.ASSIGN) return NT.press('a change of who has a task', { extra: w.value && w.value.to ? 1 : 0 });   // and the new person
    if (w.field === 'stage') return NT.press('a move', { times: w.stage_on ? 2 : 1, extra: { graveyard: 0, 'in prep to list': NT.PREP }[(MOVES.of(w.value) || {}).section] ?? NT.STEPS });   // Asana adds nothing in the Graveyard, and its longest checklist in In Prep to List
    // a Listed date changed (0086): Asana's Just Listed steps may tell people on top of the task's followers. Null: the listing can't be read, so it waits
    const l = w.field === FIX.FIELD && w.value && w.value.listedOn;
    if (l && l.from !== l.to) {
      let p; try { p = ((await db.select('properties', { id: w.property_id }, 'id,market,asana', { limit: 1 })) || [])[0]; } catch (e) { return null; }
      return NT.press('a change', { extra: MK.listedSteps(p) });
    }
    if (PW.KINDS.indexOf(w.field) !== -1) {   // Asana's price change steps come with a Current Price, at any stage (markets.js priceSteps)
      let p; try { p = ((await db.select('properties', { id: w.property_id }, 'id,market', { limit: 1 })) || [])[0]; } catch (e) { return null; }
      return NT.press('a price', { extra: w.field === PF.ASKING && w.value && w.value.field === 'current' ? MK.priceSteps(p) : 0 });
    }
    let p = presses.find(x => same(x.w, w));
    if (!p) {
      let more = rows;
      if (rows.length >= BATCH) try { more = (await db.select('asana_writes', { task_gid: w.task_gid, status: 'waiting' }, '*', { limit: 50 })).concat(w); } catch (e) { return null; }   // the batch may have cut it in two: not read, not counted, so it waits
      presses.push(p = { w, tells: NT.press('a change', { times: new Set(more.filter(x => same(x, w)).map(x => x.id)).size || 1 }) });
    }
    return p.tells;
  };
  // the app's own row is counted before it is touched: while it has to wait it stays 'waiting', and costs none of the day's ticks
  const mayGo = async w => {
    if (!readStepSwitch(fixFile).on || await NT.holding(db)) return false;
    const n = await NT.people(p => fixCall('GET', p), w.task_gid);
    return n !== null && await NT.take(db, 'a change the app makes itself', n);
  };
  for (const w of rows) {
    if (ours(w) && !(await mayGo(w))) continue;
    const talk = TF.KINDS.indexOf(w.field) !== -1;
    if (talk || w.asked_by) {
      // a talk row is its sign-in's, whatever name it carries: two people may share one
      let may; try { may = talk && !w.asked_uid ? false : await stillMay(db, talk ? { user_id: w.asked_uid } : { name: w.asked_by }, () => marketAsked(db, w)); } catch (e) { continue; }   // couldn't be read: it waits for the next run
      if (!may) {
        const no = { status: 'failed', done_at: now(), error: FIX_SAY.person };
        const hit = await db.update('asana_writes', { id: w.id, status: 'waiting' }, no).catch(() => []);
        if (hit && hit.length) { failed++; (o.log || console.log)('A change was not sent: whoever asked for it is no longer on the team, or no longer works in that market'); }
        continue;
      }
    }
    const tells = await askingFor(w);
    if (!tells) continue;
    const isStage = w.field === 'stage', isFix = w.field === FIX.FIELD;
    if (talk) {
      const now_ = TW.readSwitch(fixFile, w.field);   // read again before each row
      if (!now_.on) continue;
      const got = await TW.runRow(w, { db, call: NT.telling(fixCall, tells), clock, sw: now_, listings: listingsOf(o.cfg), sent, log: o.log || console.log,
        countFile: path.join(home || require('./config.js').home(), TW.COUNT[w.field]) });
      if (got === 'done') done++; else if (got === 'failed') failed++;
      continue;
    }
    if (w.field === AF.FIELD) {
      const now_ = AD.readNameSwitch(fixFile);   // read again before each row
      if (!now_.on) continue;
      const got = await AD.runNameRow(w, { db, call: NT.telling(fixCall, tells), clock, sw: now_, listings: listingsOf(o.cfg), sent, log: o.log || console.log, fullReason,
        countFile: path.join(home || require('./config.js').home(), 'name-write-count.json') });
      if (got === 'done') done++; else if (got === 'failed') failed++;
      continue;
    }
    if (PW.KINDS.indexOf(w.field) !== -1) {
      const now_ = AD.readNameSwitch(fixFile, 'prices');   // read again before each row
      if (!now_.on) continue;
      const got = await PW.runPriceRow(w, { db, call: NT.telling(fixCall, tells), clock, sw: now_, listings: listingsOf(o.cfg), sent, log: o.log || console.log,
        countFile: path.join(home || require('./config.js').home(), 'price-write-count.json') });
      if (got === 'done') done++; else if (got === 'failed') failed++;
      continue;
    }
    if (isFix) {
      const now_ = readFixSwitch(fixFile);   // read again before each row
      if (!now_.on) continue;
      const got = await db.update('asana_writes', { id: w.id, status: 'waiting' }, { status: 'working' });
      if (!got || !got.length) continue;
      let res = null;
      try {
        res = await writeFixRow(w, { db, call: NT.telling(fixCall, tells), at: clock(), sw: now_, listings: listingsOf(o.cfg), countFile: path.join(home || require('./config.js').home(), 'fix-write-count.json') });
        sent(w);
        await fixDone(db, w, res.kind, clock(), res.wrote);
        done++;
      } catch (e) {
        if (!res) sent(w);   // it may have landed, or Asana holds something newer: read what it says now
        if (res) { failed++; continue; }   // Asana has it and only our own row could not be marked: it stays half-done, and the next run finds it there
        const patch = Object.assign({ status: 'failed', done_at: now(), error: fixReason(e) }, e && e.seen ? { seen: e.seen } : {});
        if (fullReason(e) !== patch.error) { try { (o.log || console.log)('A change to a listing\'s dates failed (' + patch.error + '): ' + fullReason(e)); } catch (x) { /* as below */ } }
        await db.update('asana_writes', { id: w.id }, patch).catch(() => db.update('asana_writes', { id: w.id }, patch)).catch(() => {});
        failed++;
      }
      continue;
    }
    if (w.field === STEP.FIELD) {
      const now_ = readStepSwitch(fixFile);   // read again before each row
      if (!now_.on) continue;
      const got = await db.update('asana_writes', { id: w.id, status: 'waiting' }, { status: 'working' });
      if (!got || !got.length) continue;
      let patch;
      try {
        const res = await writeStepRow(w, { db, call: NT.telling(fixCall, tells), at: clock(), clock, sw: now_, log: o.log || console.log, countFile: path.join(home || require('./config.js').home(), 'step-write-count.json') });
        sent(w);
        patch = Object.assign({ status: 'done', done_at: now(), error: null }, w.value.done ? { seen: res.completedAt ? { completedAt: res.completedAt } : null } : {});
        done++;
      } catch (e) {
        sent(w);   // as a date's: it may have landed
        patch = { status: 'failed', done_at: now(), error: stepReason(e) };
        if (fullReason(e) !== patch.error) { try { (o.log || console.log)('A step\'s tick failed (' + patch.error + '): ' + fullReason(e)); } catch (x) { /* as below */ } }
        failed++;
      }
      // a row that can't be marked stays half-done: the sweep says "Check Asana" for it, and it is never sent again
      await db.update('asana_writes', { id: w.id }, patch).catch(() => db.update('asana_writes', { id: w.id }, patch)).catch(() => {});
      continue;
    }
    // a stage row is touched only while the switch says on in its listing's own market, asked again here (it may have been switched off mid-run)
    const swNow = isStage ? readStageSwitch(swFile) : null;
    if (isStage && !swNow.on && (!anyStageOn(swNow) || !stageFor(swNow, await marketOfRow(db, w)).on)) continue;   // (with New York on, writeStageRow refuses the others')
    // take it: a second helper (or a second tick) finds it no longer waiting
    const took = await db.update('asana_writes', { id: w.id, status: 'waiting' }, { status: 'working' });
    if (!took || !took.length) continue;
    let put = false;      // true once a field's write has been sent: a failure after it may have landed
    let landed = false;   // true once a section move's POST has returned: any later failure of this row is "Check Asana", never a plain one
    try {
      if (isStage) {
        const res = await writeStageRow(w, { db, call: NT.telling(call, tells), at: clock(), sections: o.sections, keepWhy: o.keepWhy, log: o.log, countFile: path.join(home || require('./config.js').home(), 'fix-write-count.json'), back: swNow.back === true, sw: swNow, listings: listingsOf(o.cfg) });
        landed = !!(res && res.wrote && res.wrote.section === true);
        sent(w);
        await db.update('asana_writes', { id: w.id }, { status: 'done', done_at: now(), error: null });
        done++; continue;
      }
      if (FIELDS.indexOf(w.asana_field) === -1) throw new Error('The workspace doesn\'t write Asana\'s ' + w.asana_field + '.');
      const own = w.property_id ? (await db.select('properties', { id: w.property_id }, 'id,market,asana_gid', { limit: 1 }))[0] : null;
      // agents where Asana has no Point Person field: the workspace holds them, and there is nothing to send
      if (w.field === 'agentIds' && own && !MK.pointPerson(own.market)) {
        await db.update('asana_writes', { id: w.id }, { status: 'done', done_at: now(), error: null });
        done++; continue;
      }
      // relinked since the edit: that task is not this listing's any more. An archived listing's facts may still be edited, so those go
      if (own && String(own.asana_gid || '') !== String(w.task_gid)) throw stop('The listing is linked to a different Asana task now', FIX_SAY.link);
      // the task as it is now, with every test of it → { field, value } to send, or null when Asana already says it
      const read = async () => {
        const task = await call('GET', '/tasks/' + encodeURIComponent(w.task_gid) + '?opt_fields=name,memberships.project.gid,' + VALUE_FIELDS);
        if (LINK.isDuplicate(task.name)) throw stop('The Asana task is marked as a duplicate', FIX_SAY.duplicate);
        if (otherMarket(task, own && own.market, listingsOf(o.cfg))) throw stop('The Asana task is in another market\'s listings project', FIX_SAY.link);
        const field = findField(task.custom_fields, w.asana_field);
        if (!field) throw stop('The Asana task has no ' + w.asana_field + ' field.', FIX_SAY.field);
        if (w.field !== 'agentIds') return await compareSeen(db, w, field, clock()) === 'done' ? null : { field, value: w.value };
        const ids = Array.isArray(w.value) ? w.value : [], current = field.text_value != null ? field.text_value : field.display_value;
        const initials = o.initials || ROSTER.rosterInitials(), people = o.roster || ROSTER.roster();
        if (MAP.samePointPerson(current, ids, initials, people)) return null;
        const pp = MAP.pointPersonOf(ids, initials, people, current);
        if (pp && pp.error) throw stop(pp.error, /initials/.test(pp.error) ? FIX_SAY.initials : FIX_SAY.wrong);
        await compareSeen(db, w, field, clock(), initials, people);
        return { field, value: pp };
      };
      const first = await read();
      if (!first) {
        await db.update('asana_writes', { id: w.id }, { status: 'done', done_at: now(), error: null });
        done++; continue;
      }
      const held = valueOf(first.field), body = { data: { custom_fields: { [first.field.gid]: toSend(first.field, first.value) } } };
      put = true;
      const r = await lastLook(NT.telling(call, tells), 'PUT', '/tasks/' + encodeURIComponent(w.task_gid), body, async () => {
        const n = await read();
        if (n && !sameIn(n.field, valueOf(n.field), held)) throw stop('Asana\'s ' + w.asana_field + ' changed just before it was sent', FIX_SAY.changed);   // a row that keeps no "seen", too
        return !n;
      });
      if (!r.there) sent(w);
      await db.update('asana_writes', { id: w.id }, { status: 'done', done_at: now(), error: null });
      done++;
    } catch (e) {
      if (e && e.notSent) put = false;
      // if this status write fails too the row would stay 'working' until the helper restarts: try it once more
      const patch = { status: 'failed', done_at: now(), error: w.field === 'stage' ? (landed ? STAGE_SAY.awayMaybe : plainReason(e)) : fixReason(e, put) };
      if (w.field === 'stage' && !landed && e && e.seen) patch.seen = e.seen;   // the date Asana has
      if (put || patch.seen || / Check Asana$/.test(patch.error) || [STAGE_SAY.moved, STAGE_SAY.changed, STAGE_SAY.dateNewer, STAGE_SAY.dateOnly].indexOf(patch.error) !== -1) sent(w);   // it or its date may have landed, or a person changed it: read what Asana says now
      // a stage row stores only the words the team reads; the full reason (which option or section, say) goes to the log
      if (w.field === 'stage' && fullReason(e) !== patch.error) { try { (o.log || console.log)('A stage change failed (' + patch.error + '): ' + fullReason(e)); } catch (x) { /* the log is never why a row is left working */ } }
      else if (w.field !== 'stage') { try { (o.log || console.log)('An edit to Asana failed (' + patch.error + '): ' + fullReason(e)); } catch (x) { /* as above */ } }
      await db.update('asana_writes', { id: w.id }, patch).catch(() => db.update('asana_writes', { id: w.id }, patch)).catch(() => {});
      failed++;
    }
  }
  return { done, failed };
}

/* ---------- a listing's dates, zip and Elliman link (R9): the header says the rules ---------- */
const FIX_SAY = FIX.SAY;           // every reason a failed row stores, for these rows and the six older fields
const FIX_DAILY = 60;              // writes in a New York day, over every market
const FIX_OWN_MS = 60 * 60000;     // for the six older fields, a person's own save is taken as what they saw for this long
const FIX_OWN_READ = 20;           // the finished rows of one listing looked at for it
const FIX_OLD_READ = 50;           // the old-row reads' cap
const FIX_STATE = { at: 0 };       // when the fix switch's word last went to sync_state
const FIX_LOOKED = new Set();      // half-done rows this run of the app has already asked Asana about once
const VALUE_FIELDS = ['name', 'type', 'resource_subtype', 'enum_options.name', 'enum_options.enabled', 'enum_value.name', 'multi_enum_values.name',
  'text_value', 'display_value', 'number_value', 'date_value'].map(f => 'custom_fields.' + f).join(',');
const FIX_READ = '?opt_fields=name,completed,memberships.project.gid,memberships.section.name,' + VALUE_FIELDS;

function fixSwitchFile(home) { return path.join(home || require('./config.js').home(), 'fix-write.json'); }
/* read strictly, as start-listing.json is: { on, markets } */
function readFixSwitch(file) { return readStartSwitch(file); }
async function sayFixSwitch(db, sw, at, state) {
  const word = startWord(sw) || 'off';
  if (typeof db.upsert !== 'function' || tooSoon(state, at, word)) return false;
  state.at = at.getTime();
  try { await db.upsert('sync_state', [{ kind: FIX.KIND, checked_at: at.toISOString(), ok: true, detail: word }], 'kind', { quiet: true }); state.said = word; return true; }
  catch (e) { state.at = 0; return false; }
}

/* a failed row's stored reason, for a fix row and the six older fields: always one of FIX_SAY. `put`: the write had been sent */
function fixReason(e, put) {
  const said = e && e.said, s = e && e.status, t = String((e && e.message) || '');
  if (said && (e.notSent || Object.keys(FIX_SAY).some(k => FIX_SAY[k] === said))) return said;
  if (s === 401 || s === 403) return FIX_SAY.refused;
  if (s === 404) return FIX_SAY.gone;
  if (s === 429) return FIX_SAY.busy;
  if (s >= 400 && s < 500) return FIX_SAY.no;
  if (s >= 500 || /^Asana couldn.t be reached/.test(t)) return put ? FIX_SAY.maybe : FIX_SAY.away;
  return put ? FIX_SAY.maybe : FIX_SAY.wrong;
}

/* what goes to Asana in a field. A date whose year can't be right is never sent, whatever asked for it */
function toSend(field, value, say) {
  if ((field.resource_subtype || field.type) === 'date' && FIX.yearWrong(String(value).slice(0, 10), FIX.nyDay(Date.now()))) throw say ? stop(say) : stop('That date\'s year can\'t be right', FIX_SAY.year);
  return valueFor(field, value);
}

/* two values of one Asana field, whatever either side typed them as: blank is null, the rest goes through valueFor, so 0.5 is "0.50" */
function plainOf(field, v) {
  if (v === null || v === undefined || (typeof v === 'string' && !v.trim()) || (Array.isArray(v) && !v.length)) return null;
  const t = field.resource_subtype || field.type;
  try { const x = valueFor(field, typeof v === 'string' ? v.trim() : v); return JSON.stringify(Array.isArray(x) ? x.slice().sort() : t === 'date' ? x.date : x); }
  catch (e) { return 'unknown:' + JSON.stringify(v); }
}
const sameIn = (field, a, b) => plainOf(field, a) === plainOf(field, b);

/* the listings project of each market, as the sync reads them */
const listingsOf = cfg => ((cfg && cfg.asana) || require('./config.js').DEFAULTS.asana).listings || {};
/* the six older fields: is this task a listing of another market, and not of this one? A task in no listings project, or a listing with no
   market, says nothing and is written as it always was (a fix row is stricter: writeFixRow wants its own market's project). */
function otherMarket(task, market, listings) {
  const own = market && listings[market], inside = ((task && task.memberships) || []).map(m => String((m && m.project && m.project.gid) || ''));
  return !!own && inside.indexOf(String(own)) === -1 && Object.keys(listings).some(m => listings[m] && inside.indexOf(String(listings[m])) !== -1);
}

/* this person's own last save of one Asana box, landed within the hour: { v } or null. `key`: a fact's name. The zip and the Elliman link
   are sent from Facts (a row of that field) and from the Errors page (a fix row naming it): the same box, so both are looked at */
async function ownLast(db, w, at, key) {
  if (!w.property_id || !w.asked_by) return null;
  const rows = await db.select('asana_writes', { property_id: w.property_id, status: 'done' }, 'id,field,value,asked_by,done_at',
    { order: 'done_at.desc', limit: FIX_OWN_READ, where: ['field=in.(' + (FIX.has(key) ? [key, FIX.FIELD] : [key]).join(',') + ')'] });
  for (const r of rows || []) {
    const v = r.id === w.id ? undefined : r.field !== FIX.FIELD ? r.value : r.value && r.value[key] ? r.value[key].to : undefined;
    if (v === undefined) continue;
    // the last save of it, by anyone: only the same person's own, and only within the hour
    const t = Date.parse(r.done_at);
    return r.asked_by === w.asked_by && at.getTime() - t <= FIX_OWN_MS ? { v } : null;
  }
  return null;
}

/* the six older fields: may this row still be written? `seen` is what Asana was last known to hold when the edit was made (0051).
   → 'done' (Asana has it already), 'write', or throws "Asana has something newer". A row with no `seen` is written as it always was. */
async function compareSeen(db, w, field, at, initials, people) {
  if (!w.seen || typeof w.seen !== 'object' || !('v' in w.seen)) return 'write';
  const now = valueOf(field);
  if (w.field === 'agentIds') {
    const text = v => (v === null || v === undefined ? '' : String(v)).split(/[^\p{L}\p{N}]+/u).filter(Boolean).join('/').toUpperCase();
    if (text(now) === text(w.seen.v)) return 'write';
    const own = await ownLast(db, w, at, w.field);
    if (own && Array.isArray(own.v) && MAP.samePointPerson(now, own.v, initials, people)) return 'write';
  } else {
    if (sameIn(field, now, w.value)) return 'done';
    if (sameIn(field, now, w.seen.v)) return 'write';
    const own = await ownLast(db, w, at, w.field);
    if (own && sameIn(field, now, own.v)) return 'write';
  }
  throw stop('Asana holds something newer for ' + w.asana_field, FIX_SAY.changed);
}

/* waiting fix rows over ten minutes old are failed on every run, whatever the switch says: nothing was sent for them */
const fixTooOld = (w, at) => { const t = Date.parse(w && w.asked_at); return !Number.isFinite(t) || at.getTime() - t > FIX.WAIT_MS; };
async function failOldFixRows(db, at) {
  let n = 0;
  for (const w of (await db.select('asana_writes', { field: FIX.FIELD, status: 'waiting' }, 'id,status,asked_at', { order: 'asked_at.asc', limit: FIX_OLD_READ })) || []) {
    if (!fixTooOld(w, at)) continue;
    const hit = await db.update('asana_writes', { id: w.id, status: 'waiting' }, { status: 'failed', done_at: at.toISOString(), error: FIX_SAY.old });
    if (hit && hit.length) n++;
  }
  return n;
}

/* each key of the row with its Asana field on this task */
function fixParts(w, task) {
  const v = w.value, keys = v && typeof v === 'object' && !Array.isArray(v) ? Object.keys(v) : [];
  if (!keys.length || keys.some(k => !FIX.has(k) || !v[k] || typeof v[k] !== 'object')) throw stop('The workspace does not know that change', FIX_SAY.wrong);
  return keys.map(k => {
    const field = findField(task && task.custom_fields, FIX.asanaField(k));
    if (!field) throw stop('The Asana task has no ' + FIX.asanaField(k) + ' field', FIX_SAY.field);
    if (FIX.TABLE[k].date && (field.resource_subtype || field.type) !== 'date') throw stop('Asana\'s ' + field.name + ' is not a date', FIX_SAY.field);
    return { k, field, from: v[k].from, to: v[k].to, now: valueOf(field) };
  });
}
/* what goes to Asana for one key. Clearing is allowed only where asana-fix.js says so (every date but the exclusive's two) */
function fixValue(p) {
  if (p.to !== null && p.to !== undefined && p.to !== '') return toSend(p.field, p.to);
  if (!FIX.TABLE[p.k].clear) throw stop('Asana\'s ' + p.field.name + ' can not be cleared from here', FIX_SAY.no);
  return null;
}
const fixLandedIn = (w, task) => fixParts(w, task).every(p => sameIn(p.field, p.now, p.to));

/* the row is done, and the listing's log says so once (no `field`: the sync's own line is the change itself) */
async function fixDone(db, w, kind, at, wrote) {
  const hit = await db.update('asana_writes', { id: w.id, status: 'working' }, { status: 'done', done_at: at.toISOString(), error: null });
  if (!wrote || !hit || !hit.length) return;
  try { await db.insert('changes', [{ property_id: w.property_id, field: null, note: FIX.note(w.value, kind), asked_by: w.asked_by || null, source: 'Helper' }]); }
  catch (e) { /* the edit landed: a missing note is never why it looks failed */ }
}

/* a fix row left half-done (the app stopped between taking it and the result) is never written again. Asana is asked twice at most: on the
   first run after a start, and at ten minutes. There: done. Not there at ten minutes, or no answer then: nobody knows. */
async function finishHalfDone(db, x) {
  let done = 0, failed = 0;
  for (const w of (await db.select('asana_writes', { field: FIX.FIELD, status: 'working' }, '*', { order: 'asked_at.asc', limit: FIX_OLD_READ })) || []) {
    const old = fixTooOld(w, x.at);
    if (x.looked.has(w.id) && !old) continue;
    x.looked.add(w.id);
    let there = false;
    try { there = fixLandedIn(w, await x.call('GET', '/tasks/' + encodeURIComponent(w.task_gid) + FIX_READ)); } catch (e) { /* no answer */ }
    if (there) {
      if (x.sent) x.sent(w);
      const p = (await db.select('properties', { id: w.property_id }, 'id,kind', { limit: 1 }))[0];
      await fixDone(db, w, p && p.kind, x.at, true); done++;
    } else if (old) {
      await db.update('asana_writes', { id: w.id, status: 'working' }, { status: 'failed', done_at: x.at.toISOString(), error: FIX_SAY.unsure }); failed++;
    }
  }
  return { done, failed };
}

/* one fix row, already claimed: at most three calls (read, one write of every date together, one more read when the answer is unclear).
   → { wrote, kind } once Asana holds every value; throws a stop otherwise (`seen` on it when Asana holds something newer) */
async function writeFixRow(w, x) {
  if (fixTooOld(w, x.at)) throw stop('Waited too long', FIX_SAY.old);
  const p = w.property_id ? (await x.db.select('properties', { id: w.property_id }, 'id,market,kind,stage,dev_project_id,asana_gid,asana', { limit: 1 }))[0] : null;
  if (!p || !w.task_gid || String(p.asana_gid || '') !== String(w.task_gid)) throw stop('The listing is linked to a different Asana task now', FIX_SAY.link);
  // ask_fix refused these when it was asked; the listing may have changed since
  const status = !!w.value && FIX.has('listingStatus') && 'listingStatus' in w.value;   // a blank Listing Status (0068): the one change a home under its development takes
  if (p.stage === 'Archived' || (!status && FIX.underDev(p))) throw stop('The listing is archived, or a home still under its development', FIX_SAY.fit);
  if (!x.sw.on || x.sw.markets.indexOf(p.market) === -1) throw stop('Changing dates is switched off for this market', FIX_SAY.dark);
  const project = x.listings[p.market], at = '/tasks/' + encodeURIComponent(w.task_gid) + FIX_READ;
  let parts, todo;
  // the task as it is now, with every test of it: parts, and todo (what Asana doesn't say yet)
  const read = async () => {
    const task = await x.call('GET', at);
    if (!project || !((task && task.memberships) || []).some(m => m && m.project && String(m.project.gid) === String(project))) throw stop('The Asana task is not in its market\'s listings project', FIX_SAY.link);
    if (LINK.isDuplicate(task.name)) throw stop('The Asana task is marked as a duplicate', FIX_SAY.duplicate);
    // Asana moves a task to the section its status names: only the status of the section it is in at this moment, into a blank, and nothing with it
    if (status) {
      const v = w.value.listingStatus || {}, inside = task.memberships.find(m => m && m.project && String(m.project.gid) === String(project));
      if (Object.keys(w.value).length !== 1 || v.to !== FIX.NEW_DEV || v.from !== null || MAP.norm(inside.section && inside.section.name) !== MAP.norm(FIX.NEW_DEV)) throw stop('Not a blank status in the TJ New Dev section', FIX_SAY.fit);
      // finished, or in another state's listings too, whose own sections would answer to the status as well
      if (task.completed || task.memberships.some(m => m && m !== inside && m.project && Object.values(x.listings).map(String).includes(String(m.project.gid)))) throw stop('The Asana task is complete, or in two listings projects', FIX_SAY.fit);
    }
    const newer = {};
    parts = fixParts(w, task); todo = parts.filter(q => !sameIn(q.field, q.now, q.to));
    for (const q of todo) {
      if (sameIn(q.field, q.now, q.from)) continue;   // a date that must still be there has from and to alike, so one that has moved stops here too
      newer[q.k] = plainOf(q.field, q.now) === null ? null : FIX.TABLE[q.k].date ? String(q.now).slice(0, 10) : String(q.now);
    }
    if (Object.keys(newer).length) throw Object.assign(stop('Asana holds something newer', FIX_SAY.changed), { seen: newer });
  };
  await read();
  if (!todo.length) return { wrote: false, kind: p.kind };
  const set = {};
  todo.forEach(q => { set[q.field.gid] = fixValue(q); });
  const c = readCount(x.countFile, x.at);
  if (c.bad) throw stop('The day\'s count of changes could not be read', FIX_SAY.count);
  if (c.n >= FIX_DAILY) throw stop('The day\'s changes are used up', FIX_SAY.cap);
  try { writeCount(x.countFile, { day: c.day, n: c.n + 1 }); } catch (e) { throw stop('The day\'s count of changes could not be saved', FIX_SAY.count); }
  let answer = null, lost = false;
  try {
    const r = await lastLook(x.call, 'PUT', at, { data: { custom_fields: set } }, async () => { await read(); return !todo.length; });
    if (r.there) return { wrote: false, kind: p.kind };
    answer = r.data;
  } catch (e) { if (e.notSent || e.status >= 400 && e.status < 500) throw e; lost = true; }   // refused: nothing was written. Anything else may have landed, or may still
  const has = t => { try { return fixLandedIn(w, t); } catch (e) { return false; } };
  if (has(answer)) return { wrote: true, kind: p.kind };
  let again;
  try { again = await x.call('GET', at); } catch (e) { throw stop('Asana did not answer after the change was sent', FIX_SAY.maybe); }
  if (has(again)) return { wrote: true, kind: p.kind };
  let old = false;
  try { old = fixParts(w, again).every(q => sameIn(q.field, q.now, parts.find(o => o.k === q.k).now)); } catch (e) { /* the task changed shape */ }
  if (old && lost) throw stop('Asana did not answer, and the change is not there yet', FIX_SAY.maybe);   // it may still land
  throw old ? stop('Asana did not save it', FIX_SAY.unsaved) : stop('Asana holds something else after the change was sent', FIX_SAY.maybe);
}
/* ---------- a finished step ticked, or its tick taken back (0070) ----------
   A row of field 'step': task_gid is the step's own id, value { done: true | false }. With dev_project_id it is a development's step a person pressed; with
   property_id a listing's "Create New Folder in Teams Files", queued by folder-make.js once that folder is made (or its Undo). One write of `completed`
   and nothing else: no comment, person or date. A tick is refused on an approval, or with a smaller step still open under it. Our own copy of a
   development's schedule follows it at once (keep-tick.js). A tick is taken back only
   while Asana still shows the very tick this app made (`seen.completedAt`, and its own account): one made by hand is never undone from here. */
const STEP_DAILY = 60;             // ticks and undos in a New York day
const STEP_WINDOW_MS = 5000;       // an unclear answer: a completed_at this near the write is taken as ours
const STEP_STATE = { at: 0 };      // when the switch's word last went to sync_state
const STEP_READ = '?opt_fields=name,completed,completed_at,completed_by.gid,resource_subtype,num_subtasks,parent.gid,parent.name,memberships.project.gid';
/* { on, markets }: fix-write.json's markets, only while its `steps` is exactly true; anything else is off */
function readStepSwitch(file) {
  const off = { on: false, markets: [] };
  try { if (JSON.parse(fs.readFileSync(typeof file === 'function' ? file() : file, 'utf8')).steps !== true) return off; } catch (e) { return off; }
  return readStartSwitch(file);
}
async function sayStepSwitch(db, sw, at, state) {
  const word = startWord(sw) || 'off';
  if (typeof db.upsert !== 'function' || tooSoon(state, at, word) || (word === 'off' && state.said === 'off')) return false;
  state.at = at.getTime();
  // off is said once, over a row that is there: an "on" from before a restart is corrected, and where it was never on no row is made
  if (word === 'off') { try { await db.update('sync_state', { kind: STEP.KIND }, { checked_at: at.toISOString(), ok: true, detail: word }); state.said = word; return true; } catch (e) { state.at = 0; return false; } }
  try { await db.upsert('sync_state', [{ kind: STEP.KIND, checked_at: at.toISOString(), ok: true, detail: word }], 'kind', { quiet: true }); state.said = word; return true; }
  catch (e) { state.at = 0; return false; }
}
/* over ten minutes old: a waiting row was never sent; a half-done one may have been. The same at a start (runner.js), for every half-done one */
async function failOldStepRows(db, at) {
  let n = 0;
  for (const status of ['waiting', 'working']) {
    for (const w of (await db.select('asana_writes', { field: STEP.FIELD, status }, 'id,asked_at,asked_by', { order: 'asked_at.asc', limit: FIX_OLD_READ })) || []) {
      if (!fixTooOld(w, at) || (status === 'waiting' && !w.asked_by)) continue;   // the app's own may be waiting for Matt (notices.js)
      const hit = await db.update('asana_writes', { id: w.id, status }, { status: 'failed', done_at: at.toISOString(), error: status === 'waiting' ? STEP.SAY.old : STEP.SAY.maybe });
      if (hit && hit.length) n++;
    }
  }
  return n;
}
function stepReason(e) {
  const s = e && e.status, S = STEP.SAY;
  if (e && e.said && (e.notSent || Object.keys(S).some(k => S[k] === e.said))) return e.said;
  return s === 401 || s === 403 ? S.refused : s === 404 ? S.gone : s === 429 ? S.busy : s >= 400 && s < 500 ? S.no : S.away;   // after the write nothing reaches here without its own words
}
/* one step row, already claimed → { wrote, completedAt } (completedAt only for a tick that is surely ours), or throws a stop */
/* the one kind of call writeStepRow writes with, for its proof's gate (step-prove.js) */
const isStepTick = method => method === 'PUT';
async function writeStepRow(w, x) {
  const r = await tickStep(w, x);
  await keepTick(x.db, w, r.completedAt || null, x.log || console.log);
  return r;
}
async function tickStep(w, x) {
  const S = STEP.SAY, want = w.value && w.value.done, gid = String(w.task_gid || '');
  if (w.asked_by && fixTooOld(w, x.at)) throw stop('Waited too long', S.old);
  if (typeof want !== 'boolean' || !/^\d+$/.test(gid) || !w.property_id === !w.dev_project_id) throw stop('The workspace does not know that change', S.wrong);
  const owner = w.dev_project_id ? (await x.db.select('dev_projects', { id: w.dev_project_id }, 'id,market,archived_at,asana_project_gid,schedule', { limit: 1 }))[0]
    : (await x.db.select('properties', { id: w.property_id }, 'id,market,asana_gid', { limit: 1 }))[0];
  if (!owner || owner.archived_at) throw stop('Its listing or development is gone', S.wrong);
  if (!x.sw.on || x.sw.markets.indexOf(owner.market) === -1) throw stop('Ticking is switched off for this market', S.dark);
  const at = '/tasks/' + encodeURIComponent(gid) + STEP_READ;
  // the step as it is now, with every test of it → true when it is as asked already
  const look = async () => {
    const task = await x.call('GET', at), parent = String((task.parent && task.parent.gid) || '');
    if (LINK.isDuplicate(task.name) || LINK.isDuplicate((task.parent || {}).name)) throw stop('The step, or the one it is under, is marked as a duplicate', S.duplicate);
    if (w.dev_project_id) {
      const step = ((owner.schedule && owner.schedule.tasks) || []).find(t => t && String(t.gid) === gid);
      const inside = (task.memberships || []).some(m => m && m.project && String(m.project.gid) === String(owner.asana_project_gid));
      if (!step || (step.parentGid ? parent !== String(step.parentGid) : parent || !inside)) throw stop('The step is not in that development any more', S.wrong);
    } else if (!STEP.FOLDER.test(String(task.name || '')) || !parent || parent !== String(owner.asana_gid || '')) throw stop('Not the folder step of that listing', S.wrong);
    else if (LINK.isDuplicate(task.parent.name)) throw stop('The listing\'s Asana task is marked as a duplicate', S.duplicate);
    if (task.completed === want) return true;
    if (want) {
      if (task.resource_subtype === 'approval') throw stop('The step is an approval', S.approval);
      if (task.num_subtasks > 0) {
        const under = (await x.call('GET', '/tasks/' + encodeURIComponent(gid) + '/subtasks?limit=100&opt_fields=completed')) || [];
        if (under.length < Math.min(task.num_subtasks, 100) || task.num_subtasks > 100 || under.some(t => !t.completed)) throw stop('A step under it is open', S.open);
      }
    } else {
      const kept = w.seen && w.seen.completedAt;
      if (!kept || Date.parse(kept) !== Date.parse(task.completed_at) || String((task.completed_by && task.completed_by.gid) || '') !== await accountOf(x.call)) throw stop('The tick there is not the one made from here', S.hand);
    }
    return false;
  };
  if (await look()) return { wrote: false };
  const c = readCount(x.countFile, x.at);
  if (c.bad) throw stop('The day\'s count of ticks could not be read', S.count);
  if (c.n >= STEP_DAILY) throw stop('The day\'s ticks are used up', S.cap);
  try { writeCount(x.countFile, { day: c.day, n: c.n + 1 }); } catch (e) { throw stop('The day\'s count of ticks could not be saved', S.count); }
  const from = +x.clock();
  let answer = null;
  try {
    const r = await lastLook(x.call, 'PUT', at, { data: { completed: want } }, look);
    if (r.there) return { wrote: false };
    answer = r.data;
  } catch (e) { if (e.notSent || e.status >= 400 && e.status < 500) throw e; }   // refused: nothing was written. Anything else may have landed
  if (answer && answer.completed === want) return { wrote: true, completedAt: want ? answer.completed_at || null : null };
  const to = +x.clock();
  let again;
  try { again = await x.call('GET', at); } catch (e) { throw stop('Asana did not answer after the change was sent', S.maybe); }
  if (!again || again.completed !== want) throw answer ? stop('Asana did not save it', S.unsaved) : stop('Asana did not answer, and the change is not there yet', S.maybe);   // no answer: it may still land
  const when = Date.parse(again.completed_at);
  return { wrote: true, completedAt: want && when >= from - STEP_WINDOW_MS && when <= to + STEP_WINDOW_MS ? again.completed_at : null };
}
/* for helper/status-prove.js alone (0068): the test listing's Listing Status cleared, or filled with the name of the section it is in. It takes no
   other task and no other section, so no listing of the team's can reach it. The status is sent the way writeFixRow sends it. */
const PROOF_TASK = '1221427282771698', PROOF_PROJECT = '1209188026968555', PROOF_SECTION = 'Graveyard';
async function proofStatus(call, fill) {
  const at = '/tasks/' + PROOF_TASK + FIX_READ, task = await call('GET', at), field = findField(task && task.custom_fields, STAGE_FIELD);
  const inside = ((task && task.memberships) || []).find(m => m && m.project && String(m.project.gid) === PROOF_PROJECT);
  if (!field || !/^1 Test St - 1A( |$)/.test(String(task.name || '')) || !inside || !MAP.norm(inside.section && inside.section.name).includes(MAP.norm(PROOF_SECTION))) throw new Error('The test listing is not in the Graveyard section');
  if (fill !== (plainOf(field, valueOf(field)) === null)) throw new Error('The test listing\'s status is not as this step expects');
  await call('PUT', at, { data: { custom_fields: { [field.gid]: fill ? valueFor(field, PROOF_SECTION) : null } } });
}
/* ---------- a new listing's Asana task (R6 part 2: the header says the rules) ---------- */
const LINK = require('./asana/link.js');
const NEAR = require('../assets/js/near-home.js');
const { nearStop } = require('./near-check.js');
const NY = require('./fub/counts.js');
const { CREATE_FIELDS } = require('./asana/allow.js');

const START_DAILY = 10;            // listings started in a New York day, over every market (the proof's own file holds one a day)
const START_STATUS = 'In Prep to List';
const START_SECTION = 'In Prep to List';
const PITCH_STATUS = 'Lead', PITCH_SECTION = 'Leads', PITCH_FIELD = '🗓️ Pitch';   // a pitch's (0072)
const START_FIELD_OPTS = 'custom_field.name,custom_field.gid,custom_field.resource_subtype,custom_field.enum_options.name,custom_field.enum_options.gid,custom_field.enum_options.enabled';
const CHECK_MS = 30000, READ_MS = 60000;   // step 1's reads share one budget, step 3's two project reads and the count another
const EARLIER_TASKS = 3;            // earlier requests whose task is looked at
const KEEPS_FAILING = 3, FAILING_MS = 60 * 60000;
const READ_CAP = 200;               // a pattern read that fills this is too wide to trust

/* every sentence a person can be shown from starting a listing: plain, and nothing here says "helper", a check code or "DE" */
const START_SAY = {
  slow: 'Asana was slow. Nothing was made. Try again.',
  away: 'Asana couldn\'t be reached. Nothing was made. Try again.',
  maybe: 'The Asana task may have been made. Check Asana before trying again.',
  deleted: 'The Asana task was deleted in Asana. Ask Matt.',
  over: 'The Asana task is finished or marked as a duplicate now. Ask Matt.',
  look: 'Look in Asana for this listing\'s task before trying again. Ask Matt.',
  failing: 'This keeps failing. Ask Matt.',
  noProject: 'Asana does not show the listings project to this account. Ask Matt.',
  nameBad: 'Nothing was made in Asana: the task\'s name would not read as this address. Ask Matt.',
  crowded: 'Asana\'s Leads or In Prep to List is too long to check for this address. Nothing was made. Ask Matt.',
  noSection: 'Asana\'s Leads or In Prep to List section can\'t be found, so this address can\'t be checked. Nothing was made. Ask Matt.',
  wide: 'Too many listings match this address. Ask Matt.',
  justMade: 'A task for this home was made in Asana a moment ago. Nothing was sent. Press Try again to use it.',
  taken: 'That listing already exists.',
  pitch: 'This address is already a pitch.',
  unclear: 'Asana already has a task for this address, but its name, Deal Side or Sale/Rent isn\'t filled in the usual way, so it can\'t show here. Nothing was made. Ask Matt.',
  pitchOff: 'Adding a pitch is switched off right now. Nothing was made. Ask Matt.',
  takenTown: 'That listing already exists. If it is a home in another town, fill in City/Hood on its Asana task, wait a few minutes and try again.',
  tie: 'More than one older record at this address would match. Ask Matt.',
  old: 'An older record of this address has no Asana task, and the sync would attach the new task to it. Ask Matt to link or archive it first.',
  unsaved: 'The Asana task was found but not saved. Try again.',
  noSignIn: 'Asana is not signed in on this computer. Nothing was made. Ask Matt.',
  noNumber: 'The address needs a street number. Nothing was made.',
  noTown: 'The town is missing. Reload the page and fill it in.',
  year: 'The year of the pitch date can\'t be right. Nothing was made. Press Try again and correct it.',
  refused: 'Asana refused the new task. Nothing was made. Ask Matt.',
  busy: 'Asana is busy. Nothing was made. Try again in a few minutes.',
  countBad: 'Today\'s count of started listings could not be read. Nothing was made. Ask Matt.',
  notSent: 'The database was away, so nothing was sent to Asana. Try again.'
};
/* two homes at one street and number in two towns (R11): they would share a folder, or the sync could not tell them apart */
const sharedSay = town => 'There is another home at this address in ' + town + ', and they would share a folder. Ask Matt to make this one by hand.';
const townSay = town => 'Asana\'s City/Hood list has no ' + town + ', and there is another home at this address. Ask Matt.';
const capSay = cap => (cap === START_DAILY ? 'Ten listings and pitches were started today. Ask Matt.' : cap === 1 ? 'A listing was already started today. Ask Matt.' : cap + ' listings were started today. Ask Matt.');

/* the caller the creator uses: two asks and a wait of at most ten seconds, so one call takes at most 70 */
function creatorCaller(cfg, fetch) {
  const token = cfg && cfg.asanaToken;
  return token ? asanaCall({ token, fetch, tries: 2, maxWait: 10 }) : null;
}

/* the ONE request that makes a development's Asana project from its template (R12; helper/dev-make.js and helper/dev-prove.js hand it the
   template's number, which is only ever in the switch file): projectMaker(cfg) → (templateGid, data) → Asana's job { gid, status, new_project }.
   One ask in all, a busy answer included: it never repeats itself. An error has `.status` only when Asana answered with one. */
function projectMaker(cfg, fetch) {
  const token = cfg && cfg.asanaToken;
  if (!token) return null;
  const call = asanaCall({ token, fetch, tries: 1, tells: NT.press('start a development') });
  return async (templateGid, data) => {
    if (!/^\d{1,30}$/.test(String(templateGid))) throw new Error('That template has no number');
    return call('POST', '/project_templates/' + templateGid + '/instantiateProject?opt_fields=status,new_project.gid,new_project.name', { data });
  };
}

/* a time budget: a read that starts after it, or outlasts it, is "Asana was slow" and nothing was made */
function makeBudget(ms, clock) {
  const now = clock || Date.now, until = now() + ms;
  return { until, left: () => until - now(), over: () => now() >= until,
    race(p) {
      let timer;
      const late = new Promise((_, no) => { timer = setTimeout(() => no(stop(START_SAY.slow)), Math.max(1, until - now())); });
      return Promise.race([Promise.resolve(p), late]).finally(() => clearTimeout(timer));
    } };
}

/* what was thrown by a read made before anything was made, as a sentence */
function readFailure(e, project) {
  if (e && e.said) return e;
  if (e && e.slow) return stop(START_SAY.slow);
  if (e && e.status === 404 && project) return stop(START_SAY.noProject);
  if (e && e.status === undefined) return stop(START_SAY.away);
  if (e && (e.status === 401 || e.status === 403)) return stop(START_SAY.refused);
  return stop(START_SAY.away);
}

/* the task's name, as the folder's: the rule's, never GVC_NAME.nameOf's shorthand */
function taskNameOf(req) {
  const unit = FR.tidy(req.unit);
  return FR.tidy(req.address) + (unit ? ' - ' + unit : '') + (req.type === 'rental' ? ' (Rental)' : '');
}
const coreOf = req => ({ address: FR.tidy(req.address), unit: FR.tidy(req.unit), city: FR.tidy(req.town) });
const kindOf = req => (req.type === 'rental' ? 'rental' : 'sale');

/* the pattern a read for this address uses: the street number then one space then % when the number is digits only ("12 %", so "1 %"
   never reaches 10 or 100), the leading digits then % when it is hyphenated or lettered ("37%", "12%"); null with no street number */
function addressPattern(address) {
  const m = /^(\d+)(.*)$/.exec(FR.tidy(address));
  if (!m) return null;
  return m[2] === '' || /^\s/.test(m[2]) ? m[1] + ' %' : m[1] + '%';
}

/* ----- step 1: refuse, or adopt, before anything is made. `rows` are what the desktop app has read from the database:
     { requests, properties, tasks }, and `placeId` is not needed here. Returns { adopt: { gid, own, cached } | null }, or throws a stop
     with the sentence to show. The only Asana calls are GETs of a task an earlier request made (one for the request's own row, three for
     earlier ones). o.budget is step 1's one budget (reads and calls together); o.now the clock; o.taken says a live listing of this home and kind is
     here under another spelling, which the sync's match would miss (folder-make.js looks); o.takenNoTown that it shows no town, outside New York. */
async function checkBefore(call, req, rows, o) {
  o = o || {};
  const b = o.budget || makeBudget(CHECK_MS), now = typeof o.now === 'function' ? +o.now() : Date.now();
  const lc = s => FR.tidy(s).toLowerCase();
  const over = t => t.completed === true || LINK.isDuplicate(t.name);   // finished, or marked [Duplicate]: never taken for a new listing
  const getTask = async gid => {
    try { return (await call('GET', '/tasks/' + encodeURIComponent(gid) + '?opt_fields=name,completed', undefined, b.until)) || {}; }
    catch (e) { if (e && e.status === 404) return null; throw readFailure(e, false); }
  };
  // the request's own row (the app puts a stopped request back in the queue)
  if (req.task_gid) {
    const t = await getTask(req.task_gid);
    if (!t) throw stop(START_SAY.deleted);
    if (over(t)) throw stop(START_SAY.over);
    return { adopt: { gid: String(req.task_gid), own: true } };
  }
  if (req.step === 'sending') throw stop(START_SAY.look);
  const pitch = req.pitch === true, sameTyped = r => lc(r.address) === lc(req.address) && lc(r.unit) === lc(req.unit);
  const here = r => r && r.id !== req.id && r.market === req.market && (sameTyped(r) || LINK.sameAddress(taskNameOf(r), { address: coreOf(req).address, unit: coreOf(req).unit })) && (r.type || 'resale') === (req.type || 'resale') &&
    (!MK.townMatters(req.market) || GP.sameTown(r.town, req.town));
  const props = (rows.properties || []);
  const earlier = (rows.requests || []).filter(here);
  // earlier requests that hold a task and whose task is not yet a listing (a listing holding it means that request is finished business)
  const held = earlier.filter(r => r.task_gid && !props.some(p => String(p.asana_gid || '') === String(r.task_gid)))
    .sort((x, y) => (Date.parse(y.asked_at) || 0) - (Date.parse(x.asked_at) || 0)).slice(0, EARLIER_TASKS);
  for (const r of held) {
    const t = await getTask(r.task_gid);
    if (!t || over(t)) continue;
    if ((r.pitch === true) !== pitch) throw stop(r.pitch === true ? START_SAY.pitch : START_SAY.taken);   // the other sort: never one task for both
    return { adopt: { gid: String(r.task_gid), own: false, from: r.id } };
  }
  // one that got no answer: a pitch, which has no folder to make first, goes on to the live look (createListingTask), takes the task if it is there, and stops for this when it isn't
  const unanswered = earlier.some(r => r.step === 'sending' && !r.task_gid && now - (Date.parse(r.asked_at) || 0) < FAILING_MS);
  if (unanswered && !pitch) throw stop(START_SAY.look);
  // its properties rows (every stage), by the sync's own match
  if (props.length >= READ_CAP) throw stop(START_SAY.wide);
  // one of two houses on a lot, said another way: "2" or "House 2" here, the other there. The form sends people to its page; this is for an ask that got past it
  const no = MK.townMatters(req.market) && kindOf(req) !== 'rental' ? FR.houseOf(req) : null;
  if (no && props.some(p => { const q = FR.houseOf(p); return !!q && q.n === no.n && (q.said || no.said) && p.side !== 'buy' && (p.kind || 'sale') === 'sale' && GP.LIVE.indexOf(p.stage) !== -1 &&
    ADDR.sameStreet(q.address, no.address) && (!p.city || !req.town || GP.sameTown(p.city, req.town)); })) throw stop(START_SAY.taken);
  // one task for a home that is for sale and for rent, held here as the other kind (GP.isFor)
  const both = props.find(p => p.side !== 'buy' && GP.LIVE.indexOf(p.stage) !== -1 && (p.kind || 'sale') !== kindOf(req) && GP.isFor(p, kindOf(req)) && (p.stage !== 'Pitch' || p.asana_gid) &&
    LINK.sameAddress(taskNameOf(req), { address: p.address, unit: p.unit, city: p.city }) && (!MK.townMatters(req.market) || GP.sameTown(p.city, req.town)));
  if (both) throw stop(both.stage === 'Pitch' ? START_SAY.pitch : START_SAY.taken);
  const task = { gid: 'new-listing', name: taskNameOf(req), market: req.market, fields: { 'Sale/Rent': kindOf(req) === 'rental' ? 'For Rent' : 'For Sale', '📍 City/Hood': FR.tidy(req.town) || null } };
  const withCore = props.map(p => Object.assign({}, p, { core: { address: p.address, unit: p.unit, city: p.city, driveLink: p.driveLink } }));
  const m = LINK.matchTask(task, { properties: withCore, pitches: [] }, 'listing');
  // Asana gave that listing no town, and it doesn't show this one: it may be another town's home, so the way out is said too (R11)
  if (m.taken) {
    const p = withCore.find(x => x.id === m.taken);
    if (p.stage === 'Pitch') throw stop(START_SAY.pitch);
    throw stop(MK.townMatters(req.market) && !LINK.asanaTown(p) && !LINK.oneTown(LINK.rowTown(p), req.town) ? START_SAY.takenTown : START_SAY.taken);
  }
  // "keeps failing": only earlier requests for this address that FAILED in the last hour, and only once the listing is known not to exist
  const mine = Date.parse(req.asked_at) || now;
  if (earlier.filter(r => r.status === 'failed' && mine - (Date.parse(r.asked_at) || 0) <= FAILING_MS && (Date.parse(r.asked_at) || 0) <= mine).length >= KEEPS_FAILING) throw stop(START_SAY.failing);
  if (m.tie) throw stop(START_SAY.tie);
  if (m.propertyId) throw stop(START_SAY.old);
  if (o.taken) throw stop(o.takenPitch ? START_SAY.pitch : o.takenNoTown ? START_SAY.takenTown : START_SAY.taken);
  // the cache of Asana's tasks: a live task at this address the sync has not made a listing of yet
  const tasks = rows.tasks || [];
  if (tasks.length >= READ_CAP) throw stop(START_SAY.wide);
  const all = tasks.filter(t => t && t.property_id == null && t.ignored !== true && !LINK.isDuplicate(t.name) && MAP.isGvcListing(t) && LINK.hasNumber(t.name) && LINK.sameHome(Object.assign({}, t, { market: req.market }), coreOf(req), FR.tidy(req.town)) &&
    LINK.saleRentOf(t) === kindOf(req) && (LINK.ACTIVE.indexOf(MAP.stageOf(t).stage) !== -1 || MAP.stageOf(t).stage === 'Pitch'))
    .sort((x, y) => { const a = LINK.ACTIVE.indexOf(MAP.stageOf(x).stage), c = LINK.ACTIVE.indexOf(MAP.stageOf(y).stage);
      return (a === -1 ? 9 : a) - (c === -1 ? 9 : c) || String(y.modified_at || '').localeCompare(String(x.modified_at || '')); });
  const hits = [];   // what we hold of Asana can be half an hour old, so each is looked at as it is now
  for (const t of all.slice(0, EARLIER_TASKS)) { const now1 = await getTask(t.gid); if (now1 && !over(now1)) { hits.push(t); break; } }
  if (hits.length && (MAP.stageOf(hits[0]).stage === 'Pitch') !== pitch) throw stop(pitch ? START_SAY.taken : START_SAY.pitch);   // the other sort: never one task for both
  if (hits.length) return { adopt: { gid: String(hits[0].gid), own: false, cached: true } };
  return unanswered ? { adopt: null, unanswered: true } : { adopt: null };
}

/* an option of an enum field by its exact name, case folded: none, two, or a disabled one fails by the field's name */
function optionGid(field, name) {
  const want = String(name).trim().toLowerCase();
  const all = (field.enum_options || []).filter(x => String(x.name).trim().toLowerCase() === want);
  const ok = all.filter(x => x.enabled !== false);
  if (all.length === 1 && ok.length === 1) return ok[0].gid;
  throw stop('Asana\'s ' + field.name + ' setting has no single choice "' + name + '" that can be used. Nothing was made. Ask Matt.');
}
/* the one thing the proof may leave out: a text field of the real project that a private project cannot hold (Asana keeps some fields to the project
   that made them). Only a name in CREATE_FIELDS that is not one of the five choice fields; a choice field here throws. Default: none. */
const CHOICE_FIELDS = ['Listing Status', 'Deal Side', 'Sale/Rent', '📍 State', '📍 City/Hood'];
const POINT_FIELD = '🧑‍💼 Point Person';
function skippedOf(o) {
  const list = (o && o.skipFields) || [];
  list.forEach(n => { if (CREATE_FIELDS.indexOf(n) === -1 || CHOICE_FIELDS.indexOf(n) !== -1) throw new Error('Only a text field can be left out of a new listing\'s task, not ' + n + '.'); });
  return list;
}
const noField = name => stop('The Asana listings project has no ' + name + ' field. Nothing was made. Ask Matt.');

/* the project's field list and sections, read once each: the two project reads of step 3 (and of the proof) */
async function readProject(call, project, until) {
  const gid = encodeURIComponent(project);
  try {
    const settings = (await call('GET', '/projects/' + gid + '/custom_field_settings?opt_fields=' + START_FIELD_OPTS, undefined, until)) || [];
    const sections = (await call('GET', '/projects/' + gid + '/sections?opt_fields=name', undefined, until)) || [];
    return { fields: settings.map(s => s && s.custom_field).filter(Boolean), sections };
  } catch (e) { throw readFailure(e, true); }
}

/* does the project's City/Hood list have this town */
const hasTown = (read, town) => ((findField(read.fields, '📍 City/Hood') || {}).enum_options || []).some(x => String(x.name).trim().toLowerCase() === FR.tidy(town).toLowerCase());

/* the last look before a post: is there an open task for this home in Leads or In Prep to List already, made by hand a moment ago or by an ask that
   got no answer? Both sections are read live, so this doesn't wait for a sync. → the gid to take, when it is of the same sort (a pitch's in Leads,
   a listing's in In Prep), or null. It stops, and nothing is posted, for one of the other sort, for one whose Deal Side or Sale/Rent is blank (it
   may never show here) and for one whose name only reads as this home with its unit unmarked ("435 E57 12B"). A buyer's, a [Duplicate] and the
   other of sale and rental are passed by. A section with 100 open tasks or more is too long to trust. */
const OPEN_FIELDS = 'name,completed,custom_fields.name,custom_fields.display_value';
async function openHere(call, req, read, until) {
  const FF = require('./fresh-folder.js'), other = kindOf(req) === 'rental' ? 'sale' : 'rental', home = { address: coreOf(req).address, unit: coreOf(req).unit, town: MK.townMatters(req.market) ? FR.tidy(req.town) : '' };
  for (const name of [PITCH_SECTION, START_SECTION]) {
    const mine = (name === PITCH_SECTION) === (req.pitch === true);
    const here = (read.sections || []).filter(x => x && x.gid && MAP.norm(x.name) === MAP.norm(name));
    if (!here.length) throw stop(START_SAY.noSection);   // renamed or gone: a task there would be missed, so nothing is sent
    for (const s of here) {
      let list;
      try { list = (await call('GET', '/sections/' + encodeURIComponent(s.gid) + '/tasks?completed_since=now&limit=100&opt_fields=' + OPEN_FIELDS, undefined, until)) || []; }
      catch (e) { throw readFailure(e, false); }
      if (list.length >= 100) throw stop(START_SAY.crowded);
      const near = list.filter(t => t && t.gid && !t.completed && !LINK.isDuplicate(t.name) && LINK.hasNumber(t.name)).map(t => {
        const fields = {};
        ['Deal Side', 'Sale/Rent', '📍 City/Hood'].forEach(n => { const f = findField(t.custom_fields, n); if (f) fields[n] = f.display_value; });
        const task = { gid: String(t.gid), name: t.name, market: req.market, fields };
        task.exact = LINK.sameHome(task, coreOf(req), FR.tidy(req.town));
        return task;
      }).filter(t => LINK.townsAgree(t, FR.tidy(req.town)) && (t.exact || FF.sameHome(FF.homeOf({ label: t.name, market: req.market }), home)) && LINK.saleRentOf(t) !== other && (MAP.isGvcListing(t) || !FR.tidy(t.fields['Deal Side'])));
      if (!near.length) {
        // a name that isn't this home's by the rule and may be all the same ("🏠 565 WEA - 3G", "Smith - 565 WEA 3G"): the person says (near-home.js)
        if (req.settled) continue;   // a pitch that comes back: nobody is there to ask, and its own task is the one being moved
        const known = (req.judged || []).map(String), maybe = list.filter(t => t && t.gid && !t.completed && !LINK.isDuplicate(t.name) && known.indexOf(String(t.gid)) === -1).map(t => {
          const side = findField(t.custom_fields, 'Deal Side');
          return { gid: String(t.gid), name: t.name, fields: { 'Deal Side': (side && side.display_value) || '' } };
        });
        nearStop(NEAR.found({ address: home.address, unit: home.unit }, { tasks: maybe }, { market: req.market, readings: FR.readings, covers: () => true }), req);   // by its exact name: looked at above
        continue;
      }
      // one with no Deal Side has no page here, so it is never called a pitch or a listing
      if (!mine && near.some(t => MAP.isGvcListing(t))) throw stop(name === PITCH_SECTION ? START_SAY.pitch : START_SAY.taken);
      const sure = near.find(t => t.exact && MAP.isGvcListing(t) && LINK.saleRentOf(t));
      if (sure) return sure.gid;
      throw stop(START_SAY.unclear);
    }
  }
  return null;
}

/* the create call's body, from what the project says: { data, sentLink }, and townLeftOut (the town) when a New Jersey or Florida town is not in the
   City/Hood list, so the field is left blank and the page says so. Throws a stop (nothing made) for a missing field, a choice Asana
   lacks or has twice or switched off, a name that does not read as the address, or a point person the roster cannot place. */
// the name the task would get reads back as this home: asked before a folder is made (folder-make.js), and again here
function nameReads(req) { const name = taskNameOf(req); return LINK.hasNumber(name) && LINK.sameAddress(name, coreOf(req)); }
function buildCreate(req, project, read, o) {
  o = o || {};
  const skip = skippedOf(o);
  const name = taskNameOf(req), core = coreOf(req);
  if (!nameReads(req)) throw stop(START_SAY.nameBad);
  const find = n => findField(read.fields, n);
  const need = n => find(n) || (() => { throw noField(n); })();
  const rental = kindOf(req) === 'rental', market = MK.get(req.market);
  if (!market || !market.name) throw stop('The market is not known here. Nothing was made.');
  const fields = {};
  const pitch = req.pitch === true, toSection = pitch ? PITCH_SECTION : START_SECTION;   // a pitch (0072) starts in Leads, with its day when it is known
  const status = need('Listing Status'); fields[status.gid] = optionGid(status, pitch ? PITCH_STATUS : START_STATUS);
  if (pitch && req.pitch_on) {
    const day = need(PITCH_FIELD);
    if ((day.resource_subtype || day.type) !== 'date') throw stop('Asana\'s ' + day.name + ' field is not a date here. Nothing was made. Ask Matt.');
    fields[day.gid] = toSend(day, String(req.pitch_on), START_SAY.year);
  }
  const side = need('Deal Side'); fields[side.gid] = optionGid(side, rental ? 'Landlord' : 'List Side');
  const sr = need('Sale/Rent'); fields[sr.gid] = optionGid(sr, rental ? 'For Rent' : 'For Sale');
  const st = need('📍 State'); fields[st.gid] = optionGid(st, market.name);
  const town = FR.tidy(req.town), city = find('📍 City/Hood');
  const townThere = !!town && hasTown(read, town);
  if (townThere) fields[city.gid] = optionGid(city, town);
  const people = o.roster || ROSTER.roster();
  let pointGid = null, pointLeftOut = null;
  if (!MK.pointPerson(req.market)) {   // no such field there: folder-make.js keeps the person on the listing
    if (!people.some(p => p.id === req.point_person)) throw stop('The point person is not on the roster. Nothing was made.');
  } else if (skip.indexOf(POINT_FIELD) === -1) {
    const pp = find(POINT_FIELD);
    const initials = MAP.pointPersonOf([req.point_person], o.initials || ROSTER.rosterInitials(), people, '');
    if (!initials || initials.error) throw stop((initials && initials.error) || 'The point person is not on the roster. Nothing was made.');
    // a field that is gone or no longer text never stops the task: it is left out, and the page says who to add
    if (pp && (pp.resource_subtype || pp.type) === 'text') { fields[pp.gid] = valueFor(pp, initials); pointGid = pp.gid; } else pointLeftOut = req.point_person;
  }
  // the Drive link goes in the create call only when the folder's link is known and the folder switch lets it (the caller decides: o.driveLink)
  const dl = find(DRIVE_FIELD);
  let sentLink = false;
  if (skip.indexOf(DRIVE_FIELD) === -1 && o.driveLink && dl && (dl.resource_subtype || dl.type) === 'text') { fields[dl.gid] = valueFor(dl, o.driveLink); sentLink = true; }
  const wantSection = MAP.norm(toSection);
  const sections = (read.sections || []).filter(s => s && s.gid && MAP.norm(s.name) === wantSection);
  if (sections.length !== 1) throw stop('The Asana listings project has no single "' + toSection + '" section. Nothing was made. Ask Matt.');
  // Asana refuses a new task with memberships alone ("You should specify one of workspace, parent, projects": the proof, 2026-12-20), so the project is named too
  return { data: { name, projects: [String(project)], memberships: [{ project: String(project), section: sections[0].gid }], custom_fields: fields }, sentLink, townLeftOut: town && !townThere && MK.townMatters(req.market) ? town : null, pointGid, pointLeftOut };
}

/* the daily count: one file { day, n } (a New York day), added to BEFORE the post and given back when Asana refuses */
function readCount(file, at) {
  const today = NY.nyDay(at);
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (e) { return e && e.code === 'ENOENT' ? { day: today, n: 0 } : { day: today, n: 0, bad: true }; }   // no file: none made yet; one that can't be read: fail closed
  try { const j = JSON.parse(text); if (j && Number.isInteger(j.n) && j.n >= 0 && typeof j.day === 'string') return j.day === today ? { day: today, n: j.n } : { day: today, n: 0 }; } catch (e) { /* damaged */ }
  return { day: today, n: 0, bad: true };
}
function writeCount(file, c) { fs.writeFileSync(file, JSON.stringify(c)); }

/* ----- step 3: the task. o: { req, project, countFile, dailyCap, onSending, onCreated, onReset, driveLink, now, log, budgetMs, initials, roster }
     → { gid, sentLink }, { adopted: true } too when its task was in Asana already (openHere) (nothing is posted, and the caller saves it), and what was left blank: townLeftOut (the town) and pointLeftOut (the person's roster id, when Asana has no usable Point Person field or refused the task with it) (onCreated is handed them too), or throws a stop. Never edits the task afterwards: no status, section, comment, follower or subtask. */
const RESETS = [400, 401, 403, 404, 409, 422, 429];
async function createListingTask(call, o) {
  const req = o.req, clock = typeof o.now === 'function' ? () => +o.now() : Date.now;
  const log = o.log || (() => {}), cap = o.dailyCap > 0 ? o.dailyCap : START_DAILY;
  const b = makeBudget(o.budgetMs || READ_MS, clock);
  call = NT.telling(call, NT.press('a new listing', { extra: NT.NEW }));
  if (!o.project) throw stop(START_SAY.noProject);
  const read = await readProject(call, o.project, b.until);
  const built = buildCreate(req, o.project, read, o);
  const there = await openHere(call, req, read, b.until);
  if (there) return { gid: there, adopted: true, sentLink: false };
  if (o.unanswered) throw stop(req.pitch === true ? START_SAY.look.replace('listing', 'pitch') : START_SAY.look);
  // the count first, then the post: a crash between the two costs one of the ten, never an extra task
  const at = new Date(clock()), c = readCount(o.countFile, at);
  if (c.bad) throw stop(START_SAY.countBad);
  if (c.n >= cap) throw stop(capSay(cap));
  try { writeCount(o.countFile, { day: c.day, n: c.n + 1 }); } catch (e) { throw stop(START_SAY.notSent); }
  const giveBack = () => { try { const x = readCount(o.countFile, at); if (x.bad) return; writeCount(o.countFile, { day: x.day, n: Math.max(0, x.n - 1) }); } catch (e) { /* the count only ever errs on the safe side */ } };
  try { await o.onSending(); } catch (e) { giveBack(); throw stop(START_SAY.notSent); }
  let data, pointLeftOut = built.pointLeftOut;
  // looked for once more right before the post, and before each new try: a teammate may have made the task by hand in that wait
  const look = async () => { if (await openHere(call, req, read, b.until)) throw stop(START_SAY.justMade); };
  const send = async d => (await lastLook(call, 'POST', '/tasks', { data: d }, look)).data, post = async () => {
    try { return await send(built.data); }
    catch (e) {
      // Asana read the request and said no, so nothing was made. The Point Person is the one field a listing can do without: asked once more without it
      if (!e || (e.status !== 400 && e.status !== 403) || !built.pointGid) throw e;
      log('start a listing: Asana refused the new task (' + e.status + '); asked once more without the Point Person');
      const fields = Object.assign({}, built.data.custom_fields); delete fields[built.pointGid];
      const again = await send(Object.assign({}, built.data, { custom_fields: fields }));
      pointLeftOut = req.point_person;
      return again;
    }
  };
  try { data = await post(); }
  catch (e) {
    if (e && (e.notSent || RESETS.indexOf(e.status) !== -1)) {
      // Asana answered and plainly refused: nothing was made, so the request may post again (any other answer, 408 and 418 too, stays 'sending')
      try { await o.onReset(); } catch (x) { log('start a listing: could not put the request back before the post: ' + x.message); }
      giveBack();
      throw stop(e.notSent ? e.message : e.status === 429 ? START_SAY.busy : START_SAY.refused);
    }
    // a server error, or no answer at all: nobody knows, so it stays 'sending' and never posts again
    throw stop(START_SAY.maybe);
  }
  const gid = data && data.gid ? String(data.gid) : '';
  if (!gid) throw stop(START_SAY.maybe);
  const left = Object.assign({}, built.townLeftOut ? { townLeftOut: built.townLeftOut } : {}, pointLeftOut ? { pointLeftOut } : {});
  try { await o.onCreated(gid, left); }
  catch (e) { log('start a listing: the task ' + gid + ' was made but could not be saved on its request: ' + e.message); throw stop(START_SAY.maybe); }
  return Object.assign({ gid, sentLink: built.sentLink }, left);
}

/* ----- step 4's wait: the sync of that one task, run in the one-at-a-time slot. Waiting for the slot is bounded (slotMs, 60 s); a
     gave-up wait leaves the queued run to check its cancelled flag and do nothing. The slot is held until the sync settles, even after
     the wait gives up (syncMs, 90 s), so a plain run never joins this one. → { res } | { slow: true } | { threw: error }. */
async function syncOneTask(o) {
  const run = o.runAsana || require('./inflight.js').runAsana;
  const slotMs = o.slotMs || 60000, syncMs = o.syncMs || 90000;
  let cancelled = false, started, begin;
  const began = new Promise(r => { begin = r; });
  const whole = run('task', async () => { if (cancelled) return null; started = true; begin(); return o.sync(o.gid, o.market); });
  const wait = (p, ms) => { let timer; return Promise.race([p.then(v => ({ v }), e => ({ e })), new Promise(r => { timer = setTimeout(() => r({ late: true }), ms); })]).finally(() => clearTimeout(timer)); };
  const got = await wait(began, slotMs);
  if (got.late && !started) { cancelled = true; whole.catch(() => {}); return { slow: true }; }
  const fin = await wait(whole, syncMs);
  if (fin.late) { whole.catch(() => {}); return { slow: true }; }
  if (fin.e) return { threw: fin.e };
  return { res: fin.v };
}

module.exports = { stillMay, NT_PEOPLE, accountOf, writeWaiting, asanaCall, lastLook, valueFor, writeFolderStep, findFolderStep, folderCaller, FIELDS, writeStepRow, isStepTick, readStepSwitch, sayStepSwitch, STEP_DAILY,
  writeStage, prepOptions, storeWhy, keepWhy, clearWhy, sectionAddPath, isSectionMove, stageRecord, stageCaller, readStageSwitch, stageSwitchFile, stageWord, stageFor, queueFilter, plainReason, fullReason, STAGE_SAY, WORKSPACE_KEYS,
  readStartSwitch, startSwitchFile, startWord, sayStartSwitch, sayPitchSwitch, pitchOn, forwardWord, sayForwardSwitch,
  readFixSwitch, fixSwitchFile, fixReason, writeFixRow, proofStatus, FIX_SAY, FIX_DAILY, readCount, writeCount,
  creatorCaller, projectMaker, createListingTask, checkBefore, buildCreate, readProject, syncOneTask, makeBudget, addressPattern, taskNameOf, nameReads, optionGid, hasTown, sharedSay, townSay, START_SAY, START_DAILY, CREATE_FIELDS, CHOICE_FIELDS, POINT_FIELD, PITCH_FIELD };
