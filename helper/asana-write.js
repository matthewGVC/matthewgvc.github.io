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
   done) when Asana already says the same people with the same lead.

   A listing's stage (R3 and R3b, D158 and D164; migration 0045's ask_stage): a row whose field is 'stage' is not a
   custom-field edit. Its value is a move word of assets/js/stage-moves.js (lost, withdrawn, paused): three REASONS a
   listing is off the market, all one move, the task into Asana's Graveyard section. The writer does two things, in
   this order:
     1. keepWhy: it stores the reason in the listing's own properties.asana (offWhy and offWhyAt), because Asana cannot
        hold "lost" versus "withdrawn" versus "paused". If that write fails, the row fails ("the reason could not be
        saved. Try again") and NOTHING is sent to Asana.
     2. writeStage: the section move, at most three calls on the one task (GET the task, GET the project's sections
        once per run, POST addTask) and nothing else: it never writes the Listing Status (Asana's own rule, "Section/
        Status Sync", sets it from the section a second or two later), completes a task, adds a follower, posts a
        comment or creates anything.
     Then the row is marked done and that is all: no sync is requested. The stage here follows from the sync's next
     events read (every 55 seconds, helper/schedule.js), once Asana's rule has set the status.
     - The switch is %USERPROFILE%\.gvc-helper\stage-write.json, read at use (never at start, never config.json):
       on only when the file is an object whose `on` is exactly true (any other key is ignored). Anything else is off.
       It ships off: no such file is made by any code here.
     - While off, stage rows are left out of the writer's read and of the runner's 15-second look (queueFilter), so
       they are never claimed.
     - A stage row older than 10 minutes is marked failed ("took too long"; one left working, "took too long. Check
       Asana") on every run, whatever the switch says, and is never written.
     - Before the move, Asana's own state decides: a task already in the Graveyard section moves nothing and the row is
       done (the reason is still stored); otherwise Asana's stage now (asana-map.js stageOf) must be one the move is
       allowed from (Prep or Live), else the row fails "Asana already shows a different status" with nothing written.
     - Each run says what the switch is in sync_state (kind 'stage-write', detail 'on' or 'off'), at most once a
       minute; the page and ask_stage need 'on' within 15 minutes, so a stopped helper closes the door.
     - A stage row's failure reason is shown to the team on the job page after "Asana could not be updated: ", so it
       is one of STAGE_SAY's and nothing else: it starts lower-case (or with "Asana"), has no full stop at the end and
       no word of the workspace's insides. The fuller reason (which section was missing, say) goes to the log. The page
       reads two of them for itself: `keep` (the reason was not saved: Asana was never called) and any ending "Check
       Asana" (nobody knows what was written).
   helper/stage-prove.js (the proof on the test listing) is the only other caller of writeStage.

   Start a listing's switch (R6, part 1; migration 0044). Built and tested by itself, and NOTHING HERE CALLS IT YET: the
   call inside writeWaiting comes with the code that makes a listing's Asana task (part 2), so no file on the PC can
   open the page's form before the task can be made. This file still creates nothing in Asana.
     - The switch is %USERPROFILE%\.gvc-helper\start-listing.json, read at use: on only when the file is an object
       whose `on` is exactly true and whose `markets` is a list naming at least one known market
       ({ "on": true, "markets": ["NYC"] }). Anything else is off. It ships off: no such file is made by any code here.
     - sayStartSwitch upserts one sync_state row (kind 'start-listing', detail 'on:NYC' or 'on:NYC,NJ') at most once a
       minute, with a once-a-minute memory of its own (never SAID). While the switch is off it writes NOTHING, not
       even 'off': the page needs the row within 15 minutes, so a row that goes stale closes the form by itself.
     readStartSwitch(file) → { on, markets }; startSwitchFile(home); startWord(sw) → the detail, or null while off;
     await sayStartSwitch(db, sw, at, state) → true when the row was written

     await writeWaiting({ db, cfg, fetch, home?, now? }) → { done, failed }
     await writeStage(taskGid, projectGid, { section }, { call, allowed?, sections? })   (a word, or a list of words that mean one place)
                                  → { before: { status, section, stage }, wrote: { section } }   (a section move only: no status is ever written)
     await keepWhy(db, p, word, at?) → true when the reason is stored, false when it could not be (never throws)
     stageCaller(cfg) → the proof's Asana call (null with no token)
     stageRecord(call, taskGid, projectGid) → what the proof compares: name, completed, status, section, followers, subtasks, comments (three GETs)
     plainReason(e) → a stage row's stored reason (one of STAGE_SAY); fullReason(e) → the log's and the proof's words
     readStageSwitch(file) → { on }; stageSwitchFile(home); stageWord(sw) → 'on' or 'off'; queueFilter(sw); WORKSPACE_KEYS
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
const MAP = require('../assets/js/asana-map.js');
const MOVES = require('../assets/js/stage-moves.js');
const FR = require('../assets/js/folder-request.js');
const ROSTER = require('./roster.js');
const { findField } = require('./asana/allow.js');

/* the value as Asana takes it, by the field's type */
function valueFor(field, value) {
  const t = field.resource_subtype || field.type;
  if (value === null || value === undefined || value === '') throw new Error('There is no value to write.');
  if (t === 'number') {
    const n = typeof value === 'number' ? value : parseFloat(String(value).replace(/[$,\s]/g, ''));
    if (!Number.isFinite(n)) throw new Error('Asana\'s ' + field.name + ' takes a number, not "' + value + '".');
    return n;
  }
  if (t === 'text') return Array.isArray(value) ? value.join('\n') : String(value);
  if (t === 'enum') {
    const want = String(value).trim().toLowerCase();
    const o = (field.enum_options || []).find(x => x.enabled !== false && String(x.name).trim().toLowerCase() === want);
    if (!o) throw new Error('Asana\'s ' + field.name + ' has no choice "' + value + '".');
    return o.gid;
  }
  if (t === 'multi_enum') {
    const names = (Array.isArray(value) ? value : [value]).map(v => String(v == null ? '' : v).trim()).filter(Boolean);
    if (!names.length) throw new Error('There is no value to write.');
    return names.map(n => {
      const o = (field.enum_options || []).find(x => x.enabled !== false && String(x.name).trim().toLowerCase() === n.toLowerCase());
      if (!o) throw new Error("Asana's " + field.name + ' has no choice "' + n + '".');
      return o.gid;
    });
  }
  if (t === 'date') return { date: String(value).slice(0, 10) };
  throw new Error('The workspace can\'t write Asana\'s ' + field.name + ' (a ' + t + ' field).');
}

/* the one Asana request both writers make (this file and asana-name-fix.js), with plain errors:
   asanaCall({ token, fetch, sleep?, tries?, maxWait?, clock? }) → (method, path, body, until?) → the answer's data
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
  return async (method, path, body, until) => {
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
    }
    if (r.status === 401 || r.status === 403) throw err('Asana refused the helper\'s token for this task', r.status);
    if (r.status === 404) throw err('The Asana task is gone', 404);
    if (!r.ok) throw err('Asana answered ' + r.status, r.status);
    return (await r.json()).data;
  };
}

/* ---------- the folder step (stage 9, helper/folder-make.js) ----------
   When the helper has made a job's Drive folder it may do two small things on the job's Asana task, only while
   folder-make.js's own switch lets it (%USERPROFILE%\.gvc-helper\folder-asana.json; it ships off; this file never
   sees `on` or `only`):
     1. fill the "🛜 Google Drive Link" field with the folder's link when that field is blank. This field is written
        HERE ON PURPOSE, outside FIELDS (the queue's list, 0021's asana_field_of): a custom field change makes no Inbox
        notification, and the folder step is not a fact someone edited in the workspace.
     2. tick "Create New Folder in Teams Files" (only when `tick` is true), and only when that subtask is open and
        nobody but the account the helper writes as is on the subtask or on its parent task: completing a task can
        notify the followers of both, so the tick is quiet by construction. Otherwise the subtask is left open.
   It never comments, assigns or follows: no story is ever posted.
     writeFolderStep(call, { taskGid, url, tick }) → { wrote, ticked, stepOpen, notes } (null with no task gid)
     folderCaller(cfg) → the helper's Asana call for folder-make.js (null with no token), wrapping asanaCall */
const DRIVE_FIELD = '🛜 Google Drive Link';
const FOLDER_STEP = /create new folder in teams files/i;

function folderCaller(cfg, fetch) {
  const token = cfg && cfg.asanaToken;
  return token ? asanaCall({ token, fetch }) : null;
}

async function writeFolderStep(call, o) {
  o = o || {};
  if (!o.taskGid || typeof call !== 'function') return null;
  const gid = encodeURIComponent(o.taskGid);
  const out = { wrote: false, ticked: false, stepOpen: false, notes: [] };
  const task = await call('GET', '/tasks/' + gid + '?opt_fields=assignee.gid,followers.gid,custom_fields.name,custom_fields.type,custom_fields.resource_subtype,custom_fields.text_value,custom_fields.display_value');
  if (o.url) {
    const field = findField(task.custom_fields, DRIVE_FIELD);
    if (!field) out.notes.push('The Asana task has no ' + DRIVE_FIELD + ' field.');
    else if (String(field.text_value != null ? field.text_value : field.display_value || '').trim()) out.notes.push('Asana\'s Drive Link already has a value; left as it is.');
    else {
      await call('PUT', '/tasks/' + gid, { data: { custom_fields: { [field.gid]: valueFor(field, o.url) } } });
      out.wrote = true;
    }
  } else out.notes.push('No Drive link yet, so Asana\'s Drive Link was not filled.');

  const subs = await call('GET', '/tasks/' + gid + '/subtasks?opt_fields=name,completed,assignee.gid,followers.gid');
  const sub = (subs || []).find(t => FOLDER_STEP.test(String(t.name || '')) && !t.completed);
  if (!sub) return out;
  out.stepOpen = true;
  if (!o.tick) { out.notes.push('Asana\'s folder step is still open: tick it when you like.'); return out; }
  const me = await call('GET', '/users/me');
  const onlyMe = t => [t.assignee && t.assignee.gid].concat((t.followers || []).map(f => f.gid)).filter(Boolean).every(g => g === me.gid);
  const full = Object.assign({}, sub, (await call('GET', '/tasks/' + encodeURIComponent(sub.gid) + '?opt_fields=assignee.gid,followers.gid')) || {});
  if (!onlyMe(full) || !onlyMe(task)) { out.notes.push('Asana\'s folder step is still open: someone else follows it or its task, so ticking it could notify them. Tick it when you like.'); return out; }
  await call('PUT', '/tasks/' + encodeURIComponent(sub.gid), { data: { completed: true } });
  out.ticked = true; out.stepOpen = false;
  return out;
}

/* ---------- a listing's stage (R3, D158): the header says the rules ---------- */
// the workspace field keys 0028's asana_field_of maps: the only rows the queue reads while the stage switch is off
const WORKSPACE_KEYS = ['agentIds', 'lotSize', 'zip', 'county', 'mapsUrl', 'listingUrl'];
const STAGE_FIELD = 'Listing Status';
const STAGE_OLD_MS = 10 * 60000;   // a stage row older than this is failed, never written
const STAGE_SAY_MS = 60000;        // the switch's word goes to sync_state at most this often
const STAGE_OLD_READ = 50;         // the old-row read's cap (a handful of rows at most are ever there)
const WHY_TRIES = 3;               // keepWhy's tries on a version conflict
const STAGE_TASK_FIELDS = ['name', 'completed', 'memberships.project.gid', 'memberships.section.gid', 'memberships.section.name',
  'custom_fields.name', 'custom_fields.resource_subtype', 'custom_fields.enum_value.name', 'custom_fields.enum_options.name',
  'custom_fields.enum_options.enabled'].join(',');
const SECTIONS = new Map();        // a project's sections, read once per helper run
const SAID = { at: 0 };            // when the switch's word last went to sync_state

/* the switch, read strictly and never thrown from: { on } */
function readStageSwitch(file) {
  const off = { on: false };
  try {
    const j = JSON.parse(fs.readFileSync(typeof file === 'function' ? file() : file, 'utf8'));
    if (!j || typeof j !== 'object' || Array.isArray(j) || j.on !== true) return off;
    return { on: true };
  } catch (e) { return off; }
}
function stageSwitchFile(home) { return path.join(home || require('./config.js').home(), 'stage-write.json'); }
function stageWord(sw) { return sw && sw.on === true ? 'on' : 'off'; }
/* the queue's read: only the workspace's field edits, and stage rows only while the switch is on */
function queueFilter(sw) { return 'field=in.(' + WORKSPACE_KEYS.concat(sw && sw.on === true ? ['stage'] : []).join(',') + ')'; }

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
  busy: 'Asana is busy. Try again in a few minutes',
  gone: 'the Asana task is gone',
  wrong: 'something went wrong. Tell Matt'
};
/* a refusal: `message` is the full reason (the log's and the proof's), `said` the row's (one of STAGE_SAY) */
function stop(message, said) { const e = new Error(message); e.said = said; return e; }

/* a stage row's stored reason: always one of STAGE_SAY, whatever was thrown */
function plainReason(e) {
  const S = STAGE_SAY, said = e && e.said, t = String((e && e.message) || e || '').trim();
  if (said && Object.keys(S).some(k => S[k] === said)) return said;
  if (/refused the helper/i.test(t)) return S.refused;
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
   in that project, a stage the move is not allowed from (opts.allowed), a missing section. */
async function writeStage(taskGid, projectGid, target, opts) {
  const o = opts || {}, call = o.call;
  if (typeof call !== 'function') throw new Error('There is no Asana sign-in to write with');
  if (!taskGid || !projectGid) throw new Error('The listing has no Asana task or project');
  if (!target || !target.section) throw new Error('There is no section to move the task to');
  const cache = o.sections || SECTIONS;
  const gid = encodeURIComponent(taskGid);
  const task = await call('GET', '/tasks/' + gid + '?opt_fields=' + STAGE_TASK_FIELDS);
  const now = stageShape(task, projectGid);
  const before = { status: now.shape.fields[STAGE_FIELD], section: now.shape.section, stage: MAP.stageOf(now.shape).stage || null };
  if (!task || task.completed) throw stop('The Asana task is marked complete', STAGE_SAY.complete);
  if (!now.member) throw stop('The Asana task is not in its listings project', STAGE_SAY.link);
  // a word, or a list of words that mean the same place
  const wantSection = [].concat(target.section).map(MAP.norm).filter(Boolean);
  if (!wantSection.length) throw new Error('There is no section to move the task to');
  const wrote = { section: false };
  if (wantSection.indexOf(MAP.norm(before.section)) !== -1) return { before, wrote };
  if (typeof o.allowed === 'function' && o.allowed(before.stage) !== true) throw stop(STAGE_SAY.changed, STAGE_SAY.changed);
  const key = String(projectGid);
  if (!cache.has(key)) cache.set(key, (await call('GET', '/projects/' + encodeURIComponent(projectGid) + '/sections?opt_fields=name')) || []);
  const section = cache.get(key).find(x => x && x.gid && wantSection.indexOf(MAP.norm(x.name)) !== -1) || null;
  if (!section) throw stop('Asana\'s project has no section called ' + [].concat(target.section)[0], STAGE_SAY.setup);
  try { await call('POST', '/sections/' + encodeURIComponent(section.gid) + '/addTask', { data: { task: String(taskGid) } }); }
  catch (e) { e.wrote = wrote; e.before = before; throw e; }
  wrote.section = true;
  return { before, wrote };
}

/* THE REASON (R3b, D164): the word kept in the listing's own properties.asana before the task is moved, because Asana
   cannot hold it. It re-reads the row (id, version, asana), spreads the FRESH asana (a field another writer added
   survives), sets only offWhy and offWhyAt and updates by version; a version conflict re-reads and tries again, three
   tries in all. It never throws: true when stored, false when not (the third failure goes to the log). */
async function keepWhy(db, p, word, at, log) {
  const when = (at instanceof Date ? at : new Date()).toISOString();
  let last = null;
  for (let i = 0; i < WHY_TRIES; i++) {
    try {
      const rows = await db.select('properties', { id: p.id }, 'id,version,asana', { limit: 1 });
      const row = rows && rows[0];
      if (!row) { last = new Error('the listing is not there'); break; }
      await db.update('properties', { id: row.id }, { asana: Object.assign({}, row.asana || {}, { offWhy: word, offWhyAt: when }) }, { version: row.version });
      return true;
    } catch (e) {
      last = e;
      if (!e || e.name !== 'ConflictError') break;
    }
  }
  try { (log || console.log)('A stage change could not keep its reason: ' + fullReason(last)); } catch (x) { /* the log is never why a row is left working */ }
  return false;
}

/* the proof's Asana call (null with no token): the same shared request, so stage-prove.js names no request of its own */
function stageCaller(cfg, fetch) { return folderCaller(cfg, fetch); }

/* what the proof (helper/stage-prove.js) records and compares, read with two GETs and nothing written:
   { name, completed, status, section, stage, followers: [{ gid, name }], subtasks: [{ gid, name, completed }], comments }
   (comments is the number of comment stories in the task's one response: system stories such as a section change do not count) */
async function stageRecord(call, taskGid, projectGid) {
  const gid = encodeURIComponent(taskGid);
  const task = await call('GET', '/tasks/' + gid + '?opt_fields=' + STAGE_TASK_FIELDS + ',followers.name');
  const subs = await call('GET', '/tasks/' + gid + '/subtasks?opt_fields=name,completed');
  const stories = await call('GET', '/tasks/' + gid + '/stories?opt_fields=type');
  const now = stageShape(task, projectGid);
  const by = (a, b) => String(a.gid).localeCompare(String(b.gid));
  return { name: String((task && task.name) || ''), completed: !!(task && task.completed), inProject: !!now.member,
    status: now.shape.fields[STAGE_FIELD], section: now.shape.section, stage: MAP.stageOf(now.shape).stage || null,
    followers: ((task && task.followers) || []).map(f => ({ gid: String(f.gid), name: String(f.name || '') })).sort(by),
    subtasks: (subs || []).map(s => ({ gid: String(s.gid), name: String(s.name || ''), completed: !!s.completed })).sort(by),
    comments: (stories || []).filter(x => x && x.type === 'comment').length };
}

const stageTooOld = (w, at) => { const t = Date.parse(w && w.asked_at); return !Number.isFinite(t) || at.getTime() - t > STAGE_OLD_MS; };

/* old stage rows are never written: every waiting or working one older than 10 minutes is failed, one by id,
   whatever the switch says (equality filters, a capped read) */
async function failOldStageRows(db, at) {
  let n = 0;
  for (const status of ['waiting', 'working']) {
    const rows = await db.select('asana_writes', { field: 'stage', status }, 'id,status,asked_at', { order: 'asked_at.asc', limit: STAGE_OLD_READ });
    for (const w of rows || []) {
      if (!stageTooOld(w, at)) continue;
      // a waiting row was never started, so nothing was written; a working one may have been stopped part-way
      const hit = await db.update('asana_writes', { id: w.id, status }, { status: 'failed', done_at: at.toISOString(), error: status === 'working' ? STAGE_SAY.oldWorking : STAGE_SAY.old });
      if (hit && hit.length) n++;
    }
  }
  return n;
}

/* the switch's word for the page and ask_stage: one row upserted, at most once a minute, no table read */
async function sayStageSwitch(db, sw, at, state) {
  if (typeof db.upsert !== 'function' || (state.at && Math.abs(at.getTime() - state.at) < STAGE_SAY_MS)) return false;
  state.at = at.getTime();
  try { await db.upsert('sync_state', [{ kind: 'stage-write', checked_at: at.toISOString(), ok: true, detail: stageWord(sw) }], 'kind'); return true; }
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
    return word ? { on: true, markets: word.slice(3).split(',') } : off;
  } catch (e) { return off; }
}
function startSwitchFile(home) { return path.join(home || require('./config.js').home(), 'start-listing.json'); }
function startWord(sw) { return sw && sw.on === true ? FR.startWord(sw.markets) : null; }
/* the word for the page: one row upserted, at most once a minute, and nothing at all while the switch is off */
async function sayStartSwitch(db, sw, at, state) {
  const word = startWord(sw);
  state = state || START_SAID;
  if (!word || typeof db.upsert !== 'function' || (state.at && Math.abs(at.getTime() - state.at) < STAGE_SAY_MS)) return false;
  state.at = at.getTime();
  try { await db.upsert('sync_state', [{ kind: FR.START_KIND, checked_at: at.toISOString(), ok: true, detail: word }], 'kind'); return true; }
  catch (e) { state.at = 0; return false; }
}

/* one stage row, already claimed: the row's own tests, its property for the project, then the reason, then the move.
   The reason comes FIRST: if it cannot be stored the row fails and nothing is sent to Asana. When the move then fails
   the stored word is left for the sync's snapshot to drop (apply.js snapshotOf). The row is marked done by the caller
   and no sync is requested: the stage follows from the sync's next events read. */
async function writeStageRow(w, x) {
  if (stageTooOld(w, x.at)) throw stop('Took too long', STAGE_SAY.old);
  if (w.asana_field !== STAGE_FIELD) throw stop('The workspace does not write that as a stage', STAGE_SAY.link);
  const word = typeof w.value === 'string' ? w.value : '', move = MOVES.of(word);
  if (!move) throw stop('The workspace does not know that change', STAGE_SAY.link);
  const props = w.property_id ? await x.db.select('properties', { id: w.property_id }, 'id,version,asana_gid,asana', { limit: 1 }) : [];
  const p = props && props[0];
  if (!p) throw stop('The listing is no longer in the workspace', STAGE_SAY.link);
  if (!w.task_gid || String(p.asana_gid || '') !== String(w.task_gid)) throw stop('The listing is linked to a different Asana task now', STAGE_SAY.link);
  const projectGid = p.asana && p.asana.projectGid;
  if (!projectGid) throw stop('The workspace does not know which Asana project this listing is in', STAGE_SAY.link);
  // The reason is stored before the "already moved on" refusal on purpose. A word left on a listing that was never moved is not shown
  // (the page needs Off market to show it) and the sync drops it after ten minutes.
  const keep = x.keepWhy || keepWhy;
  if (!(await keep(x.db, p, word, x.at, x.log))) throw stop('The reason could not be saved', STAGE_SAY.keep);
  return writeStage(w.task_gid, projectGid, { section: move.section },
    { call: x.call, sections: x.sections, allowed: stage => MOVES.allowedFrom(word, stage) });
}

async function writeWaiting(o) {
  const db = o.db, token = o.cfg && o.cfg.asanaToken;
  if (!token) return { done: 0, failed: 0 };
  const clock = () => (o.now ? new Date(typeof o.now === 'function' ? o.now() : o.now) : new Date());
  const now = () => clock().toISOString();
  const call = asanaCall({ token, fetch: o.fetch, sleep: o.sleep });
  let done = 0, failed = 0;
  // the stage switch, read at use; old stage rows failed first, whatever it says; then its word for the page
  const swFile = o.switchFile || stageSwitchFile(o.home || (o.cfg && o.cfg.home));
  const sw = readStageSwitch(swFile);
  try { failed += await failOldStageRows(db, clock()); } catch (e) { /* the next run tries again; a row's own age is checked before it is written */ }
  await sayStageSwitch(db, sw, clock(), o.stageState || SAID);
  const rows = await db.select('asana_writes', { status: 'waiting' }, '*', { order: 'asked_at.asc', limit: BATCH, where: [queueFilter(sw)] });
  for (const w of rows) {
    const isStage = w.field === 'stage';
    // a stage row is touched only while the switch says on, asked again here (it may have been switched off mid-run)
    const swNow = isStage ? readStageSwitch(swFile) : null;
    if (isStage && !swNow.on) continue;
    // take it: a second helper (or a second tick) finds it no longer waiting
    const took = await db.update('asana_writes', { id: w.id, status: 'waiting' }, { status: 'working' });
    if (!took || !took.length) continue;
    try {
      if (isStage) {
        await writeStageRow(w, { db, call, at: clock(), sections: o.sections, keepWhy: o.keepWhy, log: o.log });
        await db.update('asana_writes', { id: w.id }, { status: 'done', done_at: now(), error: null });
        done++; continue;
      }
      if (FIELDS.indexOf(w.asana_field) === -1) throw new Error('The workspace doesn\'t write Asana\'s ' + w.asana_field + '.');
      const task = await call('GET', '/tasks/' + encodeURIComponent(w.task_gid) + '?opt_fields=custom_fields.name,custom_fields.type,custom_fields.resource_subtype,custom_fields.enum_options.name,custom_fields.enum_options.enabled,custom_fields.text_value,custom_fields.display_value');
      const field = findField(task.custom_fields, w.asana_field);
      if (!field) throw new Error('The Asana task has no ' + w.asana_field + ' field.');
      let value = w.value;
      if (w.field === 'agentIds') {
        const ids = Array.isArray(value) ? value : [], current = field.text_value != null ? field.text_value : field.display_value;
        const initials = o.initials || ROSTER.rosterInitials(), people = o.roster || ROSTER.roster();
        if (MAP.samePointPerson(current, ids, initials, people)) {   // Asana already says it: nothing to write
          await db.update('asana_writes', { id: w.id }, { status: 'done', done_at: now(), error: null });
          done++; continue;
        }
        const pp = MAP.pointPersonOf(ids, initials, people, current);
        if (pp && pp.error) throw new Error(pp.error);
        value = pp;
      }
      await call('PUT', '/tasks/' + encodeURIComponent(w.task_gid), { data: { custom_fields: { [field.gid]: valueFor(field, value) } } });
      await db.update('asana_writes', { id: w.id }, { status: 'done', done_at: now(), error: null });
      done++;
    } catch (e) {
      // if this status write fails too the row would stay 'working' until the helper restarts: try it once more
      const patch = { status: 'failed', done_at: now(), error: w.field === 'stage' ? plainReason(e) : String(e.message).slice(0, 300) };
      // a stage row stores only the words the team reads; the full reason (which option or section, say) goes to the log
      if (w.field === 'stage' && fullReason(e) !== patch.error) { try { (o.log || console.log)('A stage change failed (' + patch.error + '): ' + fullReason(e)); } catch (x) { /* the log is never why a row is left working */ } }
      await db.update('asana_writes', { id: w.id }, patch).catch(() => db.update('asana_writes', { id: w.id }, patch)).catch(() => {});
      failed++;
    }
  }
  return { done, failed };
}

module.exports = { writeWaiting, asanaCall, valueFor, writeFolderStep, folderCaller, FIELDS,
  writeStage, keepWhy, stageRecord, stageCaller, readStageSwitch, stageSwitchFile, stageWord, queueFilter, plainReason, fullReason, STAGE_SAY, WORKSPACE_KEYS,
  readStartSwitch, startSwitchFile, startWord, sayStartSwitch };
