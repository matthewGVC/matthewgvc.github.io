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

     await writeWaiting({ db, cfg, fetch }) → { done, failed }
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
const MAP = require('../assets/js/asana-map.js');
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
   asanaCall({ token, fetch }) → (method, path, body) → the answer's data */
function asanaCall(o) {
  const token = o.token, doFetch = o.fetch || globalThis.fetch;
  const sleep = o.sleep || (ms => new Promise(r => setTimeout(r, ms)));
  return async (method, path, body) => {
    let r;
    // a 429 (Asana's rate limit) waits the Retry-After seconds (2 when Asana doesn't say, never more than 30) and asks again, up to three times,
    // the way helper/asana/client.js does: one busy moment must not fail a teammate's edit for good
    for (let tries = 0; ; tries++) {
      try {
        r = await doFetch(BASE + path, { method, headers: { authorization: 'Bearer ' + token, accept: 'application/json', 'content-type': 'application/json' },
          body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(30000) });
      } catch (e) { throw new Error('Asana couldn\'t be reached'); }
      if (r.status !== 429) break;
      if (tries >= 3) throw new Error('Asana is busy; try again in a few minutes');
      const said = String((r.headers && r.headers.get && r.headers.get('retry-after')) || '').trim();
      const wait = said === '' ? NaN : Number(said);
      await sleep(Math.min(Number.isFinite(wait) && wait >= 0 ? wait : 2, 30) * 1000);
    }
    if (r.status === 401 || r.status === 403) throw new Error('Asana refused the helper\'s token for this task');
    if (r.status === 404) throw new Error('The Asana task is gone');
    if (!r.ok) throw new Error('Asana answered ' + r.status);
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

async function writeWaiting(o) {
  const db = o.db, token = o.cfg && o.cfg.asanaToken;
  if (!token) return { done: 0, failed: 0 };
  const now = () => new Date().toISOString();
  const call = asanaCall({ token, fetch: o.fetch, sleep: o.sleep });
  const rows = await db.select('asana_writes', { status: 'waiting' }, '*', { order: 'asked_at.asc', limit: BATCH });
  let done = 0, failed = 0;
  for (const w of rows) {
    // take it: a second helper (or a second tick) finds it no longer waiting
    const took = await db.update('asana_writes', { id: w.id, status: 'waiting' }, { status: 'working' });
    if (!took || !took.length) continue;
    try {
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
      const patch = { status: 'failed', done_at: now(), error: String(e.message).slice(0, 300) };
      await db.update('asana_writes', { id: w.id }, patch).catch(() => db.update('asana_writes', { id: w.id }, patch)).catch(() => {});
      failed++;
    }
  }
  return { done, failed };
}

module.exports = { writeWaiting, asanaCall, valueFor, writeFolderStep, folderCaller, FIELDS };
