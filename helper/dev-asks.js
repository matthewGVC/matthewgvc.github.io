/* ============================================================
   DEV ASKS, the desktop app's side (migration 0073): what a person changed about a new house or development on the workspace's pages, sent to
   Asana. One row of dev_asks at a time: read Asana, compare it with what the person saw, send one write, read it back, and only then say done.

     startDevAsks(cfg, { look })   the real one, or null with no account or no Asana token. helper/server.js starts it once the app has its port, so
                                   only one copy ever works the asks
     createWriter({ db, call, post, list, home, on?, now?, sleep?, log? }) → { run(), say() }
       db     the app's Supabase client;  call  reads and PUTs (asana-write.js folderCaller);  post  the one POST of something new (creatorCaller:
              repeated only after Asana's own "too busy", which makes nothing);  list  reads that run over pages (asana/client.js get)
       home   the app's folder: the day's counts (dev-asks-dates.json, dev-asks-step.json, dev-asks-new.json) and the off file
       on     what is on, by kind and market; default ON

   ON is changed by a release, one go-live batch at a time. A file called dev-asks-off.json in the app's folder, whatever is in it, turns all of it off
   at once with no release and no restart; deleting it turns it back on. The pages read the word this leaves in sync_state (kind 'dev-asks').

   Never twice: a new step whose answer never came is failed as "may have been added"; asked for again, it is looked for first and found. A row this copy
   isn't working (the app was restarted, or the last save failed) is settled by reading Asana, never sent again.
   It never assigns, comments, follows or completes anything, and sends no field but the ones named here. The sentences are assets/js/dev-asks.js.
   ============================================================ */
'use strict';

const fs = require('fs'), path = require('path');
const D = require('../assets/js/dev-asks.js');
const MAP = require('../assets/js/asana-map.js');
const { readCount, writeCount } = require('./asana-write.js');

const ON = { dates: [], step: [], house: [], line: [], newline: [] };
const OFF_FILE = 'dev-asks-off.json';
const CAPS = { dates: 60, step: 20, new: 5 }, COUNTS = { dates: 'dates', line: 'dates', step: 'step', house: 'new', newline: 'new' };
const TICK_MS = 60 * 1000, SAME_MS = 3 * 60 * 1000, SETTLE_MS = 5000, EARLY_MS = 5 * 60 * 1000, OPEN_CAP = 50, PAGES = { maxPages: 3 };
const STEP_READ = '?opt_fields=name,completed,start_on,due_on,due_at,resource_subtype,num_subtasks,parent.gid,memberships.project.gid';

const S = D.SAY;
const stop = (say, result) => Object.assign(new Error(say), { say, result });
const day = v => v || null;
const datesOf = t => ({ start: day(t && t.start_on), due: day(t && t.due_on) });
const same = (a, b) => day(a && a.start) === day(b && b.start) && day(a && a.due) === day(b && b.due);
const enc = encodeURIComponent;
/* an answer that means nothing was written */
const refused = e => !!e && e.status >= 400 && e.status < 500;
const whyRefused = e => (e.status === 401 || e.status === 403 ? S.refused : e.status === 404 ? S.gone : e.status === 429 ? S.busy : S.no);

function createWriter(o) {
  const { db, call, post, list } = o, on = o.on || ON, clock = o.now || (() => new Date()), iso = () => clock().toISOString();
  const sleep = o.sleep || (n => new Promise(r => setTimeout(r, n))), log = o.log || (() => {});
  const mine = new Set();   // the asks this copy is working right now
  let running = null, again = false, said = null, saidAt = -Infinity;

  const isOff = () => fs.existsSync(path.join(o.home, OFF_FILE));
  const word = () => (isOff() ? 'off' : D.switchWord(on));
  const allowed = a => !isOff() && (on[a.kind] || []).indexOf(a.market) !== -1;

  async function finish(a, patch) {
    let err;
    for (let i = 0; i < 3; i++) {
      try { await db.update('dev_asks', { id: a.id }, Object.assign({ done_at: iso() }, patch)); return; }
      catch (e) { err = e; await sleep(1000 * (i + 1)); }
    }
    throw err;   // the row stays half done: the next look settles it by reading Asana
  }
  const done = (a, result) => finish(a, { status: 'done', error: null, result: result || null });
  const failed = (a, say, result) => finish(a, { status: 'failed', error: say, result: result || null });

  /* the one write: the count, then the stamp, then the request. A refusal gives the count back and stops; no answer comes back as null */
  async function send(a, request) {
    const kind = COUNTS[a.kind], file = path.join(o.home, 'dev-asks-' + kind + '.json'), c = readCount(file, clock());
    if (c.bad) throw stop(S.count);
    if (c.n >= CAPS[kind]) throw stop(S.cap);
    try { writeCount(file, { day: c.day, n: c.n + 1 }); } catch (e) { throw stop(S.count); }
    const back = () => { try { writeCount(file, { day: c.day, n: c.n }); } catch (e) { /* one of the day's is lost, no more */ } };
    try { const r = await db.update('dev_asks', { id: a.id }, { sent_at: iso() }); a.sent_at = r[0].sent_at; }
    catch (e) { back(); throw stop(S.away); }
    try { return await request(); }
    catch (e) { if (refused(e)) { back(); throw stop(whyRefused(e)); } log('dev asks: no answer from Asana for ' + a.kind); return null; }
  }

  async function devOf(a) {
    const d = (await db.select('dev_projects', { id: a.dev_project_id }, 'id,slug,label,market,archived_at,asana_project_gid,house_listing_id,facts,schedule,version', { limit: 1 }))[0];
    if (!d || d.archived_at || d.market !== a.market) throw stop(S.wrong);
    return d;
  }
  const inProject = (t, gid) => ((t && t.memberships) || []).some(m => m && m.project && String(m.project.gid) === String(gid));

  /* ---------- a step's dates ---------- */
  async function waitingOn(gid) {
    const rows = (await call('GET', '/tasks/' + enc(gid) + '/dependents?limit=100&opt_fields=name,completed,start_on,due_on')) || [];
    return rows.filter(t => t && !t.completed).map(t => Object.assign({ gid: String(t.gid), name: D.tidy(t.name) }, datesOf(t)));
  }
  async function dates(a) {
    const d = await devOf(a), at = '/tasks/' + enc(a.task_gid) + STEP_READ;
    const kept = ((d.schedule && d.schedule.tasks) || []).find(t => t && String(t.gid) === String(a.task_gid)), t = await call('GET', at);
    const parent = String((t.parent && t.parent.gid) || '');
    if (!kept || (kept.parentGid ? parent !== String(kept.parentGid) : parent || !inProject(t, d.asana_project_gid))) throw stop(S.wrong);
    if (t.completed) throw stop(S.done);
    if (t.num_subtasks > 0) throw stop(S.phase);
    if (t.due_at) throw stop(S.timed);
    const has = datesOf(t);
    if (same(has, a.value)) return Object.assign({ moved: [], overlap: [] }, has);
    if (!same(has, a.seen)) throw stop(S.changed, has);
    if (t.resource_subtype === 'milestone' && a.value.start) throw stop(S.no);
    const before = await waitingOn(a.task_gid);
    const answer = await send(a, () => call('PUT', at, { data: { start_on: day(a.value.start), due_on: day(a.value.due) } }));
    let now = answer && datesOf(answer);
    if (!now || !same(now, a.value)) {
      try { now = datesOf(await call('GET', at)); } catch (e) { throw stop(S.maybe); }
      if (!same(now, a.value)) throw stop(answer || same(now, has) ? S.unsaved : S.changed, now);
    }
    // the write is confirmed: what follows only adds to the answer, so nothing here may fail it
    const out = Object.assign({ moved: [], overlap: [] }, now);
    if (before.length) try {
      await sleep(SETTLE_MS);
      const was = new Map(before.map(x => [x.gid, x])), due = now.due;
      for (const x of await waitingOn(a.task_gid)) {
        const b = was.get(x.gid);
        if (b && !same(b, x)) out.moved.push(x);
        if (due && (x.start || x.due) && (x.start || x.due) < due) out.overlap.push({ gid: x.gid, name: x.name });
      }
    } catch (e) { out.unread = true; }
    return out;
  }

  /* ---------- a new step ---------- */
  const placeKey = v => (v.parentGid ? 'p:' + v.parentGid : 's:' + v.section);
  async function placeOf(d, v) {
    if (v.parentGid) {
      const p = await call('GET', '/tasks/' + enc(v.parentGid) + '?opt_fields=name,completed,parent.gid,memberships.project.gid');
      if ((p.parent && p.parent.gid) || !inProject(p, d.asana_project_gid)) throw stop(S.wrong);
      return { list: '/tasks/' + enc(v.parentGid) + '/subtasks', body: { parent: String(v.parentGid) } };
    }
    const all = await list('/projects/' + enc(d.asana_project_gid) + '/sections', { opt_fields: 'name' }, PAGES), hit = all.filter(s => MAP.norm(s.name) === MAP.norm(v.section));
    if (hit.length !== 1) throw stop(S.noPlace);
    return { list: '/sections/' + enc(hit[0].gid) + '/tasks', body: { projects: [String(d.asana_project_gid)], memberships: [{ project: String(d.asana_project_gid), section: String(hit[0].gid) }] } };
  }
  const named = async (place, name) => (await list(place.list, { opt_fields: 'name,completed,created_at' }, PAGES)).filter(t => D.sameName(t.name, name));
  const madeSince = (rows, sent) => rows.filter(t => Date.parse(t.created_at) >= Date.parse(sent) - EARLY_MS);
  const added = (t, found) => Object.assign({ gid: String(t.gid) }, found ? { found: true } : {});
  async function step(a) {
    const d = await devOf(a), v = a.value, place = await placeOf(d, v), there = await named(place, v.name);
    // an earlier ask for it whose answer never came, wherever that one was to go
    const lost = (await db.select('dev_asks', { kind: 'step', dev_project_id: a.dev_project_id, status: 'failed', error: S.maybeAdded }, 'id,value,label,sent_at', { order: 'asked_at.desc', limit: OPEN_CAP })).filter(x => x.sent_at && D.sameName(x.label, v.name));
    for (const x of lost) {
      let rows = there;
      if (placeKey(x.value) !== placeKey(v)) { try { rows = await named(await placeOf(d, x.value), v.name); } catch (e) { if (e.say === S.wrong || e.say === S.noPlace || e.status === 404) continue; throw e; } }
      const hit = madeSince(rows, x.sent_at);
      if (hit.length) return added(hit[0], true);
    }
    if (there.length) throw stop(S.there);
    const data = Object.assign({ name: v.name }, place.body, v.due ? { due_on: v.due } : {}, v.start ? { start_on: v.start } : {});
    const t = await send(a, () => post('POST', '/tasks?opt_fields=name', { data }));
    if (t && t.gid) return added(t);
    let late; try { late = madeSince(await named(place, v.name), a.sent_at); } catch (e) { late = []; }
    if (late.length) return added(late[0]);
    throw stop(S.maybeAdded);
  }

  /* ---------- a row this copy isn't working: read Asana, never send ---------- */
  async function settle(a) {
    if (!a.sent_at) return failed(a, S.away);
    if (a.kind === 'dates') {
      const now = datesOf(await call('GET', '/tasks/' + enc(a.task_gid) + STEP_READ));
      return same(now, a.value) ? done(a, now) : failed(a, same(now, a.seen) ? S.unsaved : S.changed, now);
    }
    if (a.kind === 'step') {
      const hit = madeSince(await named(await placeOf(await devOf(a), a.value), a.value.name), a.sent_at);
      return hit.length ? done(a, added(hit[0])) : failed(a, S.maybeAdded);
    }
    return failed(a, S.maybe);
  }

  const DO = { dates, step };
  async function work(a) {
    if (!DO[a.kind]) return failed(a, S.dark);
    let result;
    try { result = await DO[a.kind](a); }
    catch (e) {
      if (!e.say) log('dev asks: ' + a.kind + ' stopped: ' + e.message);
      const pages = /more than \d+ pages/.test(e.message);
      return failed(a, e.say || (pages ? S.long : refused(e) ? whyRefused(e) : S.away), e.result);
    }
    return done(a, result);
  }

  async function round() {
    const rows = await db.select('dev_asks', {}, '*', { where: ['status=in.(waiting,working)'], order: 'asked_at.asc', limit: OPEN_CAP });
    for (const a of rows) {
      if (mine.has(a.id)) continue;
      mine.add(a.id);
      try {
        if (a.status === 'working') { await settle(a).catch(e => (e.say || refused(e) ? failed(a, a.kind === 'step' ? S.maybeAdded : S.maybe) : Promise.reject(e))); continue; }
        if (!(clock() - Date.parse(a.asked_at) < D.WAIT_MS)) { await failed(a, S.old); continue; }
        if (!allowed(a)) { await failed(a, S.dark); continue; }
        const got = (await db.update('dev_asks', { id: a.id, status: 'waiting' }, { status: 'working', started_at: iso() }))[0];
        if (got) await work(got);
      } catch (e) { log('dev asks: ' + a.kind + ' could not be finished: ' + e.message); }
      finally { mine.delete(a.id); }
    }
  }
  function run() {
    if (running) { again = true; return running; }
    running = (async () => {
      try { do { again = false; await round(); } while (again); }
      catch (e) { if (e.status !== 404) log('dev asks could not be read: ' + e.message); }   // 404: 0073 isn't there yet
      finally { running = null; }
    })();
    return running;
  }

  /* the word the pages read: at once when it changes, every three minutes while on, once when off */
  async function say() {
    const w = word(), t = +clock();
    if (w === said && (w === 'off' || t - saidAt < SAME_MS - 1000)) return false;
    try { await db.upsert('sync_state', [{ kind: D.KIND, checked_at: iso(), ok: true, detail: w }], 'kind', { quiet: true }); said = w; saidAt = t; return true; }
    catch (e) { return false; }
  }
  return { run, say };
}

function startDevAsks(cfg, x) {
  x = x || {};
  const W = require('./asana-write.js'), db = x.db || require('./supabase.js').createClient(cfg);
  if (!db.ready() || !cfg.asanaToken) return null;
  const asana = require('./asana/client.js').createAsana(cfg);
  const w = createWriter({ db, call: W.folderCaller(cfg), post: W.creatorCaller(cfg), list: asana.get, home: cfg.home || require('./config.js').home(), log: t => console.log(new Date().toISOString() + ' ' + t) });
  w.say(); w.run();
  const timers = [setInterval(w.say, TICK_MS)];
  if (x.look) x.look.add(r => (!r || r.devs ? w.run() : null)); else timers.push(setInterval(w.run, TICK_MS));
  return { run: w.run, stop() { timers.forEach(clearInterval); } };
}

module.exports = { createWriter, startDevAsks, ON, OFF_FILE, CAPS };
