/* ============================================================
   ASK TASKS, the desktop app's side of an ask that is also a task in Asana's Creative Requests (migration 0098).

     startAskTasks(cfg, { look })   the real one, or null with no account or no Asana token
     createWorker({ db, call, post, list, home, project, now?, log? }) → { run(), settle(), copy(), say() }
       db     the app's Supabase client;  call  reads and PUTs (asana-write.js folderCaller);  post  one ask in all (asanaCall, tries 1);
       list   reads that run over pages (asana/client.js get);  project  Creative Requests (cfg.asana.loose[0])
       run()     what people pressed, then the new asks, one at a time. Asked at each look (look.js, `asks`)
       settle()  each minute: what was left part way
       copy()    each half hour: how the asks that are going stand in Asana
       say()     on or off, in sync_state (kind 'ask-tasks')
     fieldsFor(what, settings) → custom_fields for a new task;  known(db, home) → { gids, names } of our own tasks, for the sync to leave out

   Asana holds where an ask stands. This file makes the task once, sends one change for each press, and copies what Asana says; the pages show the copy.
   Never twice: an ask is claimed before its one POST, and one whose answer never came is looked for, never sent again. A press left part way is settled by
   reading, never sent again. Never over a teammate's change: the last look (asana-write.js lastLook) reads the task right before the write.
   It never comments or follows, and never touches a task of that project it didn't make.
   A file called ask-tasks-off.json in the app's folder, whatever is in it, turns the sending off at once; deleting it turns it back on.
   ============================================================ */
'use strict';

const fs = require('fs'), path = require('path');
const A = require('../assets/js/asks.js');
const W = require('./asana-write.js'), NT = require('./notices.js');
const { findField } = require('./asana/allow.js'), { isDuplicate } = require('./asana/link.js');

const KIND = 'ask-tasks', OFF_FILE = 'ask-tasks-off.json', MADE = 'ask-tasks-made.json', PRESSED = 'ask-tasks-presses.json', IDS = 'ask-tasks-ids.json', KEPT = 'ask-tasks-unsaved.json';
const HOUR = 36e5, DAY = 24 * HOUR, MINUTE = 6e4;
const MOST = { hour: 10, day: 30, presses: 60 };
const SITE = 'https://matthewgvc.github.io/workspace/job/';
const READ = '?opt_fields=completed,completed_at,completed_by.gid,completed_by.name,assignee.gid,assignee.name,assignee.email,due_on,name,memberships.project.gid';
const SETTINGS = ['gid', 'name', 'resource_subtype', 'enum_options.gid', 'enum_options.name', 'enum_options.enabled'].map(k => 'custom_field.' + k).join(',');
const SAY = {
  twice: 'This is marked as a duplicate in Asana, so it was left alone.',
  changed: 'Somebody changed this in Asana. Here is how it stands now.', unsent: 'This didn\'t reach Asana. Press again.', off: 'Sending to Asana is off for now.',
  person: 'You can\'t do that on this request any more.', account: 'Your Asana account wasn\'t found. Ask Matt.', cap: 'That\'s 60 changes to Asana today, the most there can be. Change this one in Asana.',
  refused: 'Asana didn\'t take this.', refusedPress: 'Asana didn\'t take this. Change it in Asana.', gone: 'This was deleted in Asana.', lost: 'It may not be in Asana. Ask Matt or Sydney to look.'
};
/* [Request type, Graphics Type]: only a choice that is there and plainly means the same. null: left empty for a person */
const SORT = {
  showsheet: ['Graphics', 'Show Sheet'], brochure: ['Graphics', 'Brochure'], signage: ['Graphics', 'Signage'], floorplan: ['Graphics', 'Floorplans'],
  'postcard-listed': ['Graphics', null], 'postcard-sold': ['Graphics', null], seller: ['Graphics', null], email: ['Graphics', null],
  social: ['Social Media', null], photos: [null, null], video: [null, null], other: [null, null]
};
const stop = (say, more) => Object.assign(new Error(say), { say }, more || {});
const enc = encodeURIComponent, taskAt = gid => '/tasks/' + enc(gid);
const refused = e => !!e && e.status >= 400 && e.status < 500;

function readFile(file, none) { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { if (e.code === 'ENOENT') return none; throw e; } }
function writeFile(file, v) { fs.writeFileSync(file + '.tmp', JSON.stringify(v)); fs.renameSync(file + '.tmp', file); }

function fieldsFor(what, settings, log) {
  const out = {};
  ['Request type', 'Graphics Type'].forEach((name, i) => {
    const want = (SORT[what] || [])[i];
    if (!want) return;
    const f = findField(settings, name);
    try { if (!f) throw new Error('no such field'); out[f.gid] = W.valueFor(f, want); }
    catch (e) { if (log) log('requests in Asana: ' + name + ' was left empty: Asana has no choice "' + want + '" there'); }
  });
  return out;
}
function taskOf(c, project, fields) {
  const a = c.ask;
  const data = { name: A.title(a) + ', ' + a.job_name, projects: [project],
    notes: 'Requested by ' + a.asked_name + ' in the workspace on ' + A.day(a.asked_at) + '. ' + (a.change ? 'A change to the one there is.' : 'A new one.') + '\n\n' + a.note + '\n\n' + (c.path ? SITE + c.path + '\n\n' : '') + 'Request ' + a.id };
  if (a.need_by) data.due_on = a.need_by;
  if (fields && Object.keys(fields).length) data.custom_fields = fields;
  return data;
}

function createWorker(o) {
  const { db, list, home, project } = o, clock = o.now || (() => new Date()), iso = () => clock().toISOString(), log = o.log || (() => {});
  const file = n => path.join(home, n), isOff = () => fs.existsSync(file(OFF_FILE));
  // sending and settling take turns, so whatever settle() finds part way is nobody's: this copy is the only one (server.js), and it isn't working it
  let tail = Promise.resolve(), waiting = {};
  const turn = (key, f) => waiting[key] || (waiting[key] = tail = tail.then(() => { waiting[key] = null; return f(); }).catch(e => log('requests in Asana: ' + e.message)));
  let me = null, fields = null, fieldsAt = -Infinity, rest = -Infinity, copying = false, said = null, saidAt = -Infinity;

  /* ---------- reading one task, and copying it ---------- */
  async function look(gid) {
    const at = iso(), t = await o.call('GET', taskAt(gid) + READ);
    if (!t || typeof t.completed !== 'boolean' || t.assignee === undefined) throw new Error('Asana\'s answer left out how the task stands');
    return { at, t, gid: t.assignee ? String(t.assignee.gid) : null, completed: t.completed };
  }
  async function copied(ask, r, press, state, say) {
    if (!me) me = await W.accountOf(o.call);
    const t = r.t, by = t.completed_by || {};
    return db.rpc('copy_ask', { p_ask: ask, p_read_at: r.at, p_press: press || null, p_state: state || null, p_say: say || null,
      p_task: { completed: t.completed, completed_at: t.completed_at || null, completed_by: by.name || null, by_app: String(by.gid || '') === me, assignee_gid: r.gid, assignee_name: (t.assignee && t.assignee.name) || null, assignee_email: (t.assignee && t.assignee.email) || null, due_on: t.due_on || null,
        duplicate: t.completed && /^\s*\[duplicate\]/i.test(t.name || ''), elsewhere: Array.isArray(t.memberships) && !t.memberships.some(m => m && m.project && String(m.project.gid) === String(project)) } });
  }
  const gone = (ask, from, say) => db.rpc('lose_ask', { p_ask: ask, p_from: from, p_say: say });

  /* ---------- a press ---------- */
  const met = (want, r) => (Object.prototype.hasOwnProperty.call(want, 'gid') ? r.gid === want.gid : r.completed === want.completed);
  /* a count that can't be read (an empty file after a power cut): taken from the database, so the day's limit holds and nothing waits for a person to mend a file */
  async function fromDb(table, col, when) { log('requests in Asana: a count kept here could not be read, so it is taken from the database'); return (await db.select(table, {}, col, { where: [col + '=gte.' + new Date(+clock() - DAY).toISOString()] })).map(r => r[col] && new Date(r[col]).toISOString()).filter(x => x && when(x)); }
  async function takePress() {
    let c; const day = iso().slice(0, 10);
    try { c = readFile(file(PRESSED), { day, n: 0 }); if (!c || typeof c.n !== 'number') throw new Error('not a count'); }
    catch (e) { c = { day, n: await fromDb('piece_ask_presses', 'asked_at', x => x.slice(0, 10) === day).then(a => a.length, () => { throw stop(SAY.unsent); }) }; }
    if (c.day !== day) c = { day, n: 0 };
    if (c.n >= MOST.presses) throw stop(SAY.cap);
    try { writeFile(file(PRESSED), { day, n: c.n + 1 }); } catch (e) { throw stop(SAY.unsent); }
  }
  async function wanted(p) {
    if (p.action === 'done') return { completed: true };
    if (p.action === 'undo') return { completed: false };
    if (p.action === 'back') return { gid: null };
    let u = null;
    try { u = p.email && await o.call('GET', '/users/' + enc(p.email) + '?opt_fields=name'); } catch (e) { if (!refused(e) || e.status === 429) throw e; }
    if (!u || !u.gid) throw stop(SAY.account);
    return { gid: String(u.gid) };
  }
  async function press(p) {
    let want = null, say = SAY.unsent;
    const late = +clock() + 10 * MINUTE - (Number(p.age) || 0) * 1000;   // ten minutes from the press itself: the PC may sleep between here and the change
    if (!p.task_gid) { await db.update('piece_ask_presses', { id: p.id, state: 'working' }, { state: 'failed', say: SAY.unsent, ended_at: iso() }); return; }
    try {
      if (isOff()) throw stop(SAY.off);
      if (!p.may) throw stop(SAY.person);
      want = await wanted(p);
      await takePress();
      const last = async () => {
        if (isOff()) throw stop(SAY.off);
        if (+clock() > late) throw stop(SAY.unsent);
        const r = await look(p.task_gid);
        if (met(want, r)) return true;
        if (isDuplicate(r.t.name)) throw stop(SAY.twice);
        if (r.gid !== ((p.seen && p.seen.gid) || null) || r.completed !== !!(p.seen && p.seen.completed)) throw stop(SAY.changed);
        return false;
      };
      if (!await last()) {
        await db.update('piece_ask_presses', { id: p.id }, { want });   // from here on a restart knows something may have been sent
        await W.lastLook(NT.telling(o.call, NT.press('a marketing request', { extra: want.gid ? 1 : 0 })), 'PUT', taskAt(p.task_gid), { data: Object.prototype.hasOwnProperty.call(want, 'gid') ? { assignee: want.gid } : { completed: want.completed } }, last);
      }
    } catch (e) { if (e.say) say = e.say; else if (e.said) say = e.said; else if (refused(e) && [401, 404, 429].indexOf(e.status) === -1) say = SAY.refusedPress; log('requests in Asana: a press was not sent, or had no answer: ' + (e.say || e.message)); }
    await settled(p, want, say);
  }
  /* read again whatever happened: what Asana says is what the ask says. A read that fails leaves the press working, for settle() */
  async function settled(p, want, say) {
    let r;
    try { r = await look(p.task_gid); }
    catch (e) { if (e.status === 404) await gone(p.ask_id, ['sent'], SAY.gone); return; }
    const ok = !!want && met(want, r);
    await copied(p.ask_id, r, p.id, ok ? 'done' : 'failed', ok ? null : say);
  }

  /* ---------- a new task ---------- */
  async function room() {
    const t = +clock(); let v = null;
    try { v = readFile(file(MADE), { at: [] }); } catch (e) { /* below */ }
    if (!v || !Array.isArray(v.at)) v = { at: (await fromDb('piece_ask_tasks', 'sent_at', () => true)).map(x => Math.min(Date.parse(x), t)) };   // the database's clock may be ahead of this one: what it just made still counts
    const at = v.at.filter(x => t - x < DAY && x <= t);
    return at.length < MOST.day && at.filter(x => t - x < HOUR).length < MOST.hour ? at : null;
  }
  async function settings() {
    if (fields && +clock() - fieldsAt < HOUR) return fields;
    try { fields = (await list('/projects/' + enc(project) + '/custom_field_settings', { opt_fields: SETTINGS })).map(s => s && s.custom_field).filter(Boolean); fieldsAt = +clock(); }
    catch (e) { fields = null; log('requests in Asana: the sorting fields could not be read, so they are left empty'); return []; }
    return fields;
  }
  const keep = gid => { try { const v = readFile(file(IDS), []); if (v.indexOf(gid) === -1) writeFile(file(IDS), v.concat(gid).slice(-5000)); } catch (e) { log('requests in Asana: a task\'s number could not be kept here'); } };
  // a list that can't be read is started again: each of its requests is still marked as being sent, so halfDone looks for it in Asana
  function kept() { let v = null; try { v = readFile(file(KEPT), {}); } catch (e) { log('requests in Asana: the list of tasks not saved yet could not be read, so they are looked for in Asana'); try { writeFile(file(KEPT), {}); } catch (x) { /* the next minute */ } } return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; }
  async function saveSent(ask, gid) {
    keep(gid);
    try { await db.rpc('sent_ask', { p_ask: ask, p_gid: gid }); return true; }
    catch (e) { const v = kept(); v[ask] = gid; writeFile(file(KEPT), v); return false; }
  }
  const writeBack = at => { try { writeFile(file(MADE), { at }); } catch (e) { /* counted: the limit is only reached sooner */ } };   // nothing was made, so it doesn't count
  const row = (ask, state, patch) => db.update('piece_ask_tasks', { ask_id: ask, state }, patch);
  /* → true when the next one may follow */
  async function make() {
    if (isOff() || +clock() < rest) return false;
    const at = await room();
    if (!at) return false;
    const has = await settings(), c = await db.rpc('claim_ask_task');
    if (!c || !c.ask) return false;
    const id = c.ask.id, pause = () => { rest = +clock() + MINUTE; return false; };
    let t, sent = false;
    const sorted = c.plain ? {} : fieldsFor(c.ask.what, has, log);
    try {
      writeFile(file(MADE), { at: at.concat(+clock()) });
      const post = NT.telling(o.post, NT.press('a marketing request')); sent = true;
      t = await post('POST', '/tasks', { data: taskOf(c, project, sorted) });
      if (!t || !t.gid) throw new Error('Asana\'s answer named no task');
    } catch (e) {
      if (!sent || e.notSent || [401, 403, 429].indexOf(e.status) !== -1) { writeBack(at); await row(id, 'sending', { state: 'waiting', sent_at: null }); log('requests in Asana: nothing was made, so it waits: ' + e.message); return pause(); }
      if (e.status === 400 && Object.keys(sorted).length) { fields = null; await row(id, 'sending', { state: 'waiting', plain: true, sent_at: null }); return pause(); }
      if (refused(e)) { await row(id, 'sending', { state: 'lost', say: SAY.refused, sent_at: null }); log('requests in Asana: Asana refused a new task (' + e.status + ')'); return true; }
      await row(id, 'sending', { state: 'unsure' }); log('requests in Asana: no answer for a new task, so it is looked for'); return true;
    }
    await saveSent(id, String(t.gid));
    return true;
  }

  /* ---------- what was left part way ---------- */
  async function find(x) {
    const since = new Date(Date.parse(x.sent_at) - 5 * MINUTE).toISOString();
    const rows = await list('/tasks', { project, modified_since: since, opt_fields: 'notes' }), hit = rows.find(t => t && String(t.notes || '').indexOf('Request ' + x.ask_id) !== -1);
    return hit ? String(hit.gid) : null;
  }
  async function halfDone() {
    const unsaved = kept();
    for (const id of Object.keys(unsaved)) { await db.rpc('sent_ask', { p_ask: id, p_gid: unsaved[id] }); const v = kept(); delete v[id]; writeFile(file(KEPT), v); }
    const h = await db.rpc('asks_half_done') || {};
    for (const x of h.tasks || []) {
      if (x.state === 'sending') await row(x.ask_id, 'sending', { state: 'unsure' });
      if (x.looked_at && +clock() - Date.parse(x.looked_at) < HOUR / 2 - 5000 && !(x.late && Date.parse(x.looked_at) < Date.parse(x.sent_at) + DAY)) continue;
      try {
        const gid = await find(x);
        if (gid) await saveSent(x.ask_id, gid);
        await db.update('piece_ask_tasks', { ask_id: x.ask_id }, { looked_at: iso() });
        if (!gid && x.late && x.state !== 'lost') await gone(x.ask_id, ['unsure'], SAY.lost);
      } catch (e) { log('requests in Asana: a task could not be looked for: ' + e.message); }
    }
    for (const p of h.presses || []) if (p.task_gid) await settled(p, p.want, SAY.unsent);
  }

  async function copy() {
    if (copying) return 0;
    copying = true;
    let n = 0;
    try {
      for (const x of ((await db.rpc('asks_to_read')) || {}).asks || []) {
        let r;
        try { r = await look(x.task_gid); }
        catch (e) { if (e.status === 429 || e.status === 401) throw e; if (e.status === 404) await gone(x.ask_id, ['sent'], SAY.gone); else log('requests in Asana: how one request stands could not be read: ' + e.message); continue; }
        if (await copied(x.ask_id, r)) n++;
      }
    } catch (e) { log('requests in Asana: how the requests stand could not be read: ' + e.message); }
    finally { copying = false; }
    return n;
  }

  async function work() {
    for (let i = 0; i < 20; i++) {
      const p = await db.rpc('claim_ask_press');
      if (!p || !p.id) break;
      await press(p);
    }
    for (let i = 0; i < MOST.hour; i++) if (!await make()) break;
  }
  const run = () => turn('work', work), settle = () => turn('settle', halfDone);
  async function say() {
    const w = isOff() ? 'off' : 'on', t = +clock();
    if (w === said && (w === 'off' || t - saidAt < 3 * MINUTE - 1000)) return false;
    try { await db.upsert('sync_state', [{ kind: KIND, checked_at: iso(), ok: true, detail: w }], 'kind', { quiet: true }); said = w; saidAt = t; return true; }
    catch (e) { return false; }
  }
  return { run, settle, copy, say };
}

/* the tasks made from asks, for the sync to leave out of a development's hints → { gids: Set, names: Set (of those whose number isn't known yet) } */
async function known(db, home, log) {
  const say = log || (t => console.log(new Date().toISOString() + ' ' + t));
  const gids = new Set(), names = new Set();
  try { readFile(path.join(home, IDS), []).forEach(g => gids.add(String(g))); } catch (e) { say('requests in Asana: the numbers kept here could not be read, so the database\'s alone are left out of the hints: ' + e.message); }
  try {
    (await db.select('piece_ask_tasks', null, 'ask_id,task_gid')).forEach(t => { if (t.task_gid) gids.add(String(t.task_gid)); });
    const open = (await db.select('piece_ask_tasks', {}, 'ask_id', { where: ['state=in.(sending,unsure)'] })).map(t => t.ask_id);
    if (open.length) (await db.select('piece_asks', {}, 'id,what,change,job_name', { where: ['id=in.(' + open.join(',') + ')'] })).forEach(a => names.add(A.title(a) + ', ' + a.job_name));
  } catch (e) { say('requests in Asana: piece_ask_tasks could not be read, so only the numbers kept here are left out of the hints: ' + e.message); }
  return { gids, names };
}

function startAskTasks(cfg, x) {
  x = x || {};
  const db = x.db || require('./supabase.js').createClient(cfg), project = ((cfg.asana && cfg.asana.loose) || [])[0];
  if (!db.ready() || !cfg.asanaToken || !project) return null;
  const w = createWorker({ db, call: W.folderCaller(cfg), post: W.asanaCall({ token: cfg.asanaToken, tries: 1 }), list: require('./asana/client.js').createAsana(cfg).get, project,
    home: cfg.home || require('./config.js').home(), log: t => console.log(new Date().toISOString() + ' ' + t) });
  w.say(); w.settle().then(w.run).then(w.copy);
  const timers = [setInterval(() => { w.say(); w.settle(); }, MINUTE), setInterval(w.copy, HOUR / 2)];
  if (x.look) x.look.add(r => (!r || r.asks ? w.run() : null)); else timers.push(setInterval(w.run, MINUTE));
  return { run: w.run, stop() { timers.forEach(clearInterval); } };
}

module.exports = { createWorker, startAskTasks, fieldsFor, known, SORT, SAY, MOST, KIND, OFF_FILE };
