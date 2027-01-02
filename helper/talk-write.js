/* ============================================================
   TALK WRITE: the desktop app's half of "who has this" and a comment, from a listing's page. A person presses, every time: nothing here queues a row.
   The rules and every sentence are assets/js/talk-fix.js; helper/asana-write.js takes the rows from its queue and is the only caller of the writers.
     - field 'assign'  { from, to } (Asana account ids, null for nobody); task_gid is the listing's task, or a step's. ONE PUT of { assignee }.
     - field 'comment' { text, print }: text is exactly what Asana gets. ONE POST of a story, sent once and never again: after an unclear answer the
       task's comments are searched once for it, and that is all.
     - The switches are fix-write.json's markets, only while its `assign`, or its `comments`, is exactly true; each is its own. Their words go to
       sync_state ('assign-write', 'comment-write'). No code makes the file.
     - Nothing is sent before everything has passed: not too old, the listing fit, the switch, whoever asked (by asked_uid, never by name) still
       allowed, and the task as Asana has it at that moment and again just before every try (lastLook).
     - Then 30 of each in a New York day (assign-write-count.json, comment-write-count.json, counted first), the people told (notices.js), the one write.
     - A row left half-done is never sent: Asana is asked at the next start and at ten minutes.
   The log never holds a comment's words, a person's name or an id.

   THE ACCOUNTS (keepAccounts, the runner's 'accounts' job): the team's Asana accounts into asana_users, once a day, while either switch is on. With
   both off it says `held`, so it isn't counted as run and is asked again the next minute: a switch turned on has its list within a minute. A read that
   fails while the table is empty is `held` too, so a first list never waits a day. A failed or empty read changes nothing; nothing is ever deleted.
   ============================================================ */
'use strict';

const F = require('../assets/js/talk-fix.js');
const LINK = require('./asana/link.js');
const AD = require('./address-write.js');
const { createAsana } = require('./asana/client.js');
const AW = () => require('./asana-write.js');   // asked for when used: that file requires this one

const TALK_DAILY = 30;             // of each kind in a New York day, over every market
const OLD_READ = 50;               // the old and half-done rows looked at in a run
const SLACK_MS = 2 * 60000;        // Asana's clock and the database's (asked_at) may differ: a comment this much older than the press still counts
const STORY_PAGES = 30;            // of a task's stories, 100 each. More than that and nobody knows whether a comment is there
const USER_PAGES = 20;             // of the workspace's accounts, 100 each
const TEAM = /@gvcrealestateteam\.com$/i;
const STATE = { assign: { at: 0 }, comment: { at: 0 }, me: null, empty: false };   // me: our own Asana account, asked once a run
const COUNT = { assign: 'assign-write-count.json', comment: 'comment-write-count.json' };
const TASK_READ = '?opt_fields=name,completed,assignee.gid,memberships.project.gid,memberships.section.name';
const STEP_READ = '?opt_fields=name,completed,resource_subtype,parent.gid,assignee.gid,memberships.project.gid';
const STORY_READ = '?limit=100&opt_fields=type,text,created_at,created_by.gid';
const taskPath = gid => '/tasks/' + encodeURIComponent(gid);

/* a refusal: its reason is both the row's and the log's */
function stop(said, more) { return Object.assign(new Error(said), { said }, more || {}); }
const readSwitch = (file, kind) => AD.readNameSwitch(file, F.SWITCH[kind]);
const tooOld = (w, at) => { const t = Date.parse(w && w.asked_at); return !Number.isFinite(t) || at.getTime() - t > F.WAIT_MS; };
const account = v => v === null || (typeof v === 'string' && /^\d+$/.test(v));
function shaped(w) {
  const v = w.value;
  if (!v || typeof v !== 'object' || !/^\d+$/.test(String(w.task_gid || ''))) return false;
  return w.field === F.COMMENT ? typeof v.text === 'string' && !!v.text.trim() : account(v.from) && account(v.to) && v.from !== v.to;
}
/* whom a task as Asana answered it is with: an id, null for nobody, undefined when the answer doesn't say */
const holds = task => (task && Object.prototype.hasOwnProperty.call(task, 'assignee') ? (task.assignee && task.assignee.gid ? String(task.assignee.gid) : task.assignee === null ? null : undefined) : undefined);

const listingOf = async (db, w) => (w.property_id ? ((await db.select('properties', { id: w.property_id }, 'id,market,stage,dev_project_id,asana_gid,asana', { limit: 1 })) || [])[0] || null : null);

/* the sync reads the listing again: for a step, by the listing's own task, which is read even when the step has gone */
async function readAgain(db, w, sent) {
  if (!sent || w.field !== F.ASSIGN) return;
  let p = null;
  try { p = await listingOf(db, w); } catch (e) { /* the step's own id leads to it */ }
  sent(p && p.asana_gid && String(p.asana_gid) !== String(w.task_gid) ? Object.assign({}, w, { task_gid: String(p.asana_gid) }) : w);
}

/* ---------- a comment that is there already ---------- */
/* one by our own account, since the press, with exactly these words → true or false. Throws when it can't be known: never "not there" by halves */
async function commentThere(call, w) {
  if (!STATE.me) STATE.me = await AW().accountOf(call);
  const since = Date.parse(w.asked_at) - SLACK_MS, base = taskPath(w.task_gid) + '/stories' + STORY_READ;
  let offset = null;
  for (let page = 0; page < STORY_PAGES; page++) {
    const got = await call('GET', base + (offset ? '&offset=' + encodeURIComponent(offset) : ''), undefined, undefined, undefined, true);
    if (!got || !Array.isArray(got.data)) throw stop(F.SAY.maybe);
    if (got.data.some(s => s && s.type === 'comment' && s.created_by && String(s.created_by.gid) === STATE.me && s.text === w.value.text && Date.parse(s.created_at) >= since)) return true;
    offset = got.next_page && got.next_page.offset;
    if (!offset) return false;
  }
  throw stop(F.SAY.maybe);
}

/* ---------- the writers ---------- */
/* the listing as it is here, with the tests our own copy can answer */
async function listingNow(w, x) {
  const S = F.SAY, p = await listingOf(x.db, w);
  if (!p || !p.asana_gid) throw stop(S.link);
  const own = String(p.asana_gid) === String(w.task_gid);
  if (!own && (w.field === F.COMMENT || w.asana_field === 'Assignee')) throw stop(S.link);
  if (!x.sw.on || x.sw.markets.indexOf(p.market) === -1) throw stop(S.dark);
  if (!F.fits(p)) throw stop(S.fit);
  return { p, step: !own };
}
async function stillAllowed(w, x, p) {
  let may = false;
  try { may = !!w.asked_uid && await AW().stillMay(x.db, { user_id: w.asked_uid }, p.market); } catch (e) { throw stop(F.SAY.wrong); }
  if (!may) throw stop(F.SAY.person);
}
/* a listing's own task as Asana has it now */
function fitTask(task, p, listings) {
  const S = F.SAY, project = listings[p.market], inside = ((task && task.memberships) || []).find(m => m && m.project && String(m.project.gid) === String(project));
  if (!project || !inside) throw stop(S.link);
  if (LINK.isDuplicate(task.name)) throw stop(S.duplicate);
  if (task.completed) throw stop(S.complete);
  if (/TJ New Dev/i.test(String((inside.section && inside.section.name) || ''))) throw stop(S.fit);
}
/* one of the day's thirty, counted first → the way to give it back when nothing was sent */
function take(x) {
  const S = F.SAY, c = AW().readCount(x.countFile, x.at);
  if (c.bad) throw stop(S.count);
  if (c.n >= TALK_DAILY) throw stop(S.cap);
  try { AW().writeCount(x.countFile, { day: c.day, n: c.n + 1 }); } catch (e) { throw stop(S.count); }
  return () => { try { AW().writeCount(x.countFile, c); } catch (e) { /* the day has one fewer */ } };
}

/* one assign row, already claimed → { wrote } once Asana has it that way; throws a stop otherwise (`seen` on it when somebody else has the task).
   x: { db, call (with who is asking), at, sw, listings, countFile } */
async function writeAssignRow(w, x) {
  const S = F.SAY;
  if (tooOld(w, x.at)) throw stop(S.old);
  if (!shaped(w)) throw stop(S.wrong);
  const v = w.value, path = taskPath(w.task_gid);
  const { p, step } = await listingNow(w, x);   // every look asks again, so a relink meanwhile is caught there (a listing's row) or by the step's parent
  if (v.to !== null && !((await x.db.select('asana_users', { gid: v.to }, 'gid', { limit: 1 })) || []).length) throw stop(S.someone);
  const at = path + (step ? STEP_READ : TASK_READ);
  const look = async () => {
    const now = await listingNow(w, x);
    await stillAllowed(w, x, now.p);
    if (step) fitTask(await x.call('GET', taskPath(now.p.asana_gid) + TASK_READ), now.p, x.listings);   // the listing's own task first: still live, in its market's project
    const task = await x.call('GET', at);
    if (!step) fitTask(task, now.p, x.listings);
    else if (LINK.isDuplicate(task && task.name)) throw stop(S.duplicate);
    else if (String((task && task.parent && task.parent.gid) || '') !== String(now.p.asana_gid) || task.completed || task.resource_subtype === 'approval' || (task.memberships || []).some(m => m && m.project)) throw stop(S.step);
    const has = holds(task);
    if (has === undefined) throw stop(S.wrong);
    if (has === v.to) return true;
    if (has !== v.from) throw stop(S.newer, { seen: { v: has } });
    return false;
  };
  if (await look()) return { wrote: false };

  const giveBack = take(x);
  let answer = null, lost = false;
  try {
    const put = await AW().lastLook(x.call, 'PUT', at, { data: { assignee: v.to } }, look);
    if (put.there) { giveBack(); return { wrote: false }; }
    answer = put.data;
  } catch (e) { if (e.notSent) giveBack(); if (e.notSent || e.status >= 400 && e.status < 500) throw e; lost = true; }   // refused: nothing was written. Anything else may have landed, or may still
  if (holds(answer) === v.to) return { wrote: true };
  let back;
  try { back = await x.call('GET', at); } catch (e) { throw stop(S.maybe, { later: true }); }   // the row stays half-done, and is looked up (never sent)
  if (holds(back) === v.to) return { wrote: true };
  throw stop(!lost && holds(back) === v.from ? S.unsaved : S.maybe);
}

/* one comment row, already claimed → { wrote } once the comment is in Asana; throws a stop otherwise. x: as writeAssignRow's */
async function writeCommentRow(w, x) {
  const S = F.SAY;
  if (tooOld(w, x.at)) throw stop(S.old);
  if (!shaped(w)) throw stop(S.wrong);
  const path = taskPath(w.task_gid), { p } = await listingNow(w, x);
  const look = async () => {
    const now = await listingNow(w, x);
    await stillAllowed(w, x, now.p);
    fitTask(await x.call('GET', path + TASK_READ), now.p, x.listings);
    return commentThere(x.call, w);
  };
  if (await look()) return { wrote: false };

  const giveBack = take(x);
  let answer = null;
  try {
    const post = await AW().lastLook(x.call, 'POST', path + '/stories', { data: { text: w.value.text } }, look);   // lastLook asks again only after a 429, which Asana took nothing of
    if (post.there) { giveBack(); return { wrote: false }; }
    answer = post.data;
  } catch (e) { if (e.notSent) giveBack(); if (e.notSent || e.status >= 400 && e.status < 500) throw e; }   // refused: nothing was written. Anything else may have landed
  if (answer && answer.gid) return { wrote: true };
  let there = false;
  try { there = await commentThere(x.call, w); } catch (e) { /* nobody knows */ }
  if (there) return { wrote: true };
  throw stop(S.maybe);
}

/* ---------- the rows ---------- */
const mark = (db, w, status, patch) => db.update('asana_writes', { id: w.id, status }, patch);

/* waiting over ten minutes: failed whatever the switch says, nothing was sent for them */
async function failOldRows(db, at) {
  let n = 0;
  for (const field of F.KINDS) for (const w of (await db.select('asana_writes', { field, status: 'waiting' }, 'id,status,asked_at', { order: 'asked_at.asc', limit: OLD_READ })) || []) {
    if (!tooOld(w, at)) continue;
    const hit = await mark(db, w, 'waiting', { status: 'failed', done_at: at.toISOString(), error: F.SAY.old });
    if (hit && hit.length) n++;
  }
  return n;
}

/* a row left working (the app stopped part-way) is never sent: Asana is asked on the first run after a start and at ten minutes.
   x: { call, at, looked, sent } */
async function finishHalfDone(db, x) {
  let done = 0, failed = 0;
  for (const field of F.KINDS) for (const w of (await db.select('asana_writes', { field, status: 'working' }, '*', { order: 'asked_at.asc', limit: OLD_READ })) || []) {
    const old = tooOld(w, x.at), gone = field === F.COMMENT && !shaped(w);   // a comment whose words have gone can never be looked for
    if (x.looked.has(w.id) && !old && !gone) continue;
    x.looked.add(w.id);
    let there = false;
    if (shaped(w)) try { there = field === F.COMMENT ? await commentThere(x.call, w) : holds(await x.call('GET', taskPath(w.task_gid) + '?opt_fields=assignee.gid')) === w.value.to; } catch (e) { /* no answer */ }
    if (there) {
      await readAgain(db, w, x.sent);
      const hit = await mark(db, w, 'working', { status: 'done', done_at: x.at.toISOString(), error: null });
      if (hit && hit.length) done++;
    } else if (old || gone) {
      const hit = await mark(db, w, 'working', { status: 'failed', done_at: x.at.toISOString(), error: F.SAY.unsure });
      if (hit && hit.length) failed++;
    }
  }
  return { done, failed };
}

/* one waiting row: claimed, written, marked → 'done' | 'failed' | null (someone else had it)
   x: the writers', and { clock, sent(w), log } */
async function runRow(w, x) {
  const db = x.db, got = await mark(db, w, 'waiting', { status: 'working' });
  if (!got || !got.length) return null;
  const comment = w.field === F.COMMENT;
  let res = null;
  try {
    res = await (comment ? writeCommentRow : writeAssignRow)(w, Object.assign({}, x, { at: x.clock() }));
    await mark(db, w, 'working', { status: 'done', done_at: x.clock().toISOString(), error: null });
    await readAgain(db, w, x.sent);
    return 'done';
  } catch (e) {
    await readAgain(db, w, x.sent);   // it may have landed, or a person changed it: read what Asana says now
    if (res || e && e.later) return 'failed';   // Asana has it and our own row could not be marked, or nobody could ask: it stays half-done, and the next run looks
    const said = e && e.said && Object.values(F.SAY).indexOf(e.said) !== -1 ? e.said : AW().fixReason(e);
    const patch = Object.assign({ status: 'failed', done_at: x.clock().toISOString(), error: said }, e && e.seen ? { seen: e.seen } : {});
    try { x.log((comment ? 'A comment was not sent: ' : 'A change of who has a task was not made: ') + said); } catch (y) { /* the log is never why a row is left working */ }
    await db.update('asana_writes', { id: w.id }, patch).catch(() => db.update('asana_writes', { id: w.id }, patch)).catch(() => {});
    return 'failed';
  }
}

/* ---------- the team's accounts ---------- */
/* o: { db, cfg, fetch?, sleep?, now?, log? } → { ok, accounts } | { held: true, off? } (the header says when; off: nobody wants it now, so an old failure is forgotten too); throws when a read fails and there is a list already */
async function keepAccounts(o) {
  const cfg = o.cfg || {}, db = o.db, file = AW().fixSwitchFile(cfg.home);
  if (!cfg.asanaToken || !F.KINDS.some(k => readSwitch(file, k).on)) return { held: true, off: true };
  try {
    // Asana's read-only door (asana/client.js): every page, and no way to write through it
    const asana = createAsana(cfg, { fetch: o.fetch, sleep: o.sleep }), defaults = require('./config.js').DEFAULTS.asana;
    const users = await asana.get('/users', { workspace: (cfg.asana && cfg.asana.workspace) || defaults.workspace, opt_fields: 'name,email' }, { maxPages: USER_PAGES });
    const team = users.filter(u => u && u.gid && u.name && TEAM.test(String(u.email || '')));
    if (!team.length) throw new Error('Asana sent no team accounts, so the list was left as it was');
    const named = u => String(u.name).trim().toLowerCase(), seen = (o.now ? new Date(o.now) : new Date()).toISOString();
    const rows = team.map(u => ({ gid: String(u.gid), name: String(u.name), short: team.filter(t => named(t) === named(u)).length > 1 ? String(u.email).split('@')[0] : null, seen_at: seen }));
    await db.upsert('asana_users', rows, 'gid');
    STATE.empty = false;
    return { ok: true, accounts: rows.length };
  } catch (e) {
    let some = true;
    try { some = !!((await db.select('asana_users', {}, 'gid', { limit: 1 })) || []).length; } catch (y) { /* the table can't be read: a failure like any other */ }
    if (some) throw e;
    if (!STATE.empty) { STATE.empty = true; (o.log || console.log)('The team\'s Asana accounts could not be read yet, so they are asked for again each minute'); }
    return { held: true };
  }
}

module.exports = { TALK_DAILY, SLACK_MS, STORY_PAGES, STATE, COUNT, readSwitch, failOldRows, finishHalfDone, writeAssignRow, writeCommentRow, runRow, keepAccounts };
