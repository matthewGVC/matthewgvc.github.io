/* ============================================================
   DEV ASKS, the desktop app's side (migration 0073): what a person changed about a new house or development on the workspace's pages, sent to
   Asana. One row of dev_asks at a time: read Asana, compare it with what the person saw, send one write, read it back, and only then say done.

     startDevAsks(cfg, { look })   the real one, or null with no account or no Asana token. helper/server.js starts it once the app has its port, so
                                   only one copy ever works the asks
     createWriter({ db, call, post, list, home, asana, on?, now?, sleep?, log? }) → { run(), say() }
       db     the app's Supabase client;  call  reads and PUTs (asana-write.js folderCaller);  post  the one POST of something new (creatorCaller:
              repeated only after Asana's own "too busy", which makes nothing);  list  reads that run over pages (asana/client.js get)
       home   the app's folder: the day's counts (dev-asks-dates.json, dev-asks-step.json, dev-asks-new.json) and the off file
       asana  the projects and field numbers, cfg.asana (config.js): listings.NJ, pipeline, pipelineFields
       on     what is on, by kind and market; default ON

   ON is changed by a release, one go-live batch at a time. A file called dev-asks-off.json in the app's folder, whatever is in it, turns all of it off
   at once with no release and no restart; deleting it turns it back on. The pages read the word this leaves in sync_state (kind 'dev-asks').

   Never twice: a new step whose answer never came is failed as "may have been added"; asked for again, it is looked for first and found. A row this copy
   isn't working (the app was restarted, or the last save failed) is settled by reading Asana, never sent again.
   Never over a teammate's: Asana is read once more right before a write goes, and again before each new try after its "too busy" (write, below).
   A house: its development's own pipeline line, found by its number, is put in TJ New Dev and its blank fields filled; only with no line, and no task
   at that address in either project, is a new one made. A task that is in New Jersey's list already is never moved.
   It never assigns, comments, follows or completes anything, and sends no field but the ones named here. The sentences are assets/js/dev-asks.js.
   ============================================================ */
'use strict';

const fs = require('fs'), path = require('path');
const D = require('../assets/js/dev-asks.js');
const MAP = require('../assets/js/asana-map.js');
const ASANA = require('./asana-write.js'), { readCount, writeCount, lastLook } = ASANA;
const NT = require('./notices.js'), OV = require('./dev-overview.js');
const LINK = require('./asana/link.js'), ADDR = require('../assets/js/address-aliases.js'), GP = require('../assets/js/places.js'), PL = require('../assets/js/dev-pipeline.js');
const MK = require('../assets/js/markets.js'), DA = require('../assets/js/dev-addresses.js');

const ON = { dates: ['NJ', 'FL'], step: ['NJ', 'FL'], house: ['NJ'], line: ['NJ', 'FL'], newline: ['NJ', 'FL'] };
const OFF_FILE = 'dev-asks-off.json';
const CAPS = { dates: 60, step: 20, new: 5 }, COUNTS = { dates: 'dates', line: 'dates', step: 'step', house: 'new', newline: 'new' };
const TICK_MS = 60 * 1000, SAME_MS = 3 * 60 * 1000, SETTLE_MS = 5000, EARLY_MS = 5 * 60 * 1000, LATE_MS = 10 * 60 * 1000, AGAIN_MS = 24 * 60 * 60 * 1000, OPEN_CAP = 50, PAGES = { maxPages: 3 }, WIDE = { maxPages: 5 };
const NEW_DEV = 'TJ New Dev', IMMINENT = 'Imminent';
const FIELD_READ = 'custom_fields.gid,custom_fields.name,custom_fields.display_value,custom_fields.number_value,custom_fields.date_value';
const SETTING_READ = ['gid', 'name', 'resource_subtype', 'enum_options.gid', 'enum_options.name', 'enum_options.enabled'].map(k => 'custom_field.' + k).join(',');
const STEP_READ = '?opt_fields=name,completed,start_on,due_on,due_at,resource_subtype,num_subtasks,parent.gid,parent.name,memberships.project.gid';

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
  const { db, list } = o, on = o.on || ON, clock = o.now || (() => new Date()), iso = () => clock().toISOString();
  const sleep = o.sleep || (n => new Promise(r => setTimeout(r, n))), log = o.log || (() => {});
  const mine = new Set();   // the asks this copy is working right now
  let running = null, again = false, said = null, saidAt = -Infinity;
  // each ask is one person's press, counted whole before its first write (notices.js); the asks are worked one after another
  let asking = null;
  const tells = (req, read) => asking(req, read), call = NT.telling(o.call, tells), post = NT.telling(o.post, tells);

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
  const failed = (a, say, result) => finish(a, { status: 'failed', error: say, result: result || (a.result && a.result.was ? { was: a.result.was } : null) });

  /* a write with its last look (asana-write.js lastLook, the one every writer uses): `look` throws when Asana isn't as it was read, and then nothing is sent */
  const write = async (f, method, at, body, look) => (await lastLook(f, method, at, body, async () => { await look(); })).data;
  /* why nothing was sent, in words the page knows */
  const whyUnsent = e => (e.say ? e : stop(refused(e) ? whyRefused(e) : D.MANY.test(e.said + D.NOTHING) ? e.said + D.NOTHING : e.said ? S.unsent : S.away));

  /* whoever asked may still ask: on the team today, with a role and a market that may (0073 asks the same when it is pressed; asana-write.js has the one rule) */
  async function stillMay(a) {
    let ok; try { ok = await ASANA.stillMay(db, { name: a.asked_by }, a.market); } catch (e) { throw stop(S.ours); }
    if (!ok) throw stop(S.person);
  }

  /* the one write: who asked, the count, then the stamp, then the request. A refusal gives the count back and stops; no answer comes back as null */
  async function send(a, request, was) {   // was: the title the task had, kept with the stamp so a restart or a lost answer still knows it
    const kind = COUNTS[a.kind], file = path.join(o.home, 'dev-asks-' + kind + '.json'), c = readCount(file, clock());
    await stillMay(a);
    if (c.bad) throw stop(S.count);
    if (c.n >= CAPS[kind]) throw stop(S.cap);
    try { writeCount(file, { day: c.day, n: c.n + 1 }); } catch (e) { throw stop(S.count); }
    const back = () => { try { writeCount(file, { day: c.day, n: c.n }); } catch (e) { /* one of the day's is lost, no more */ } };
    try { const r = await db.update('dev_asks', { id: a.id }, Object.assign({ sent_at: iso() }, was ? { result: { was } } : {})); a.sent_at = r[0].sent_at; a.result = r[0].result; }
    catch (e) { back(); throw stop(S.ours); }
    try { return await request(); }
    catch (e) { if (e && e.notSent) { back(); throw whyUnsent(e); } if (refused(e)) { back(); throw stop(whyRefused(e)); } log('dev asks: no answer from Asana for ' + a.kind); return null; }
  }

  async function devOf(a) {
    const d = (await db.select('dev_projects', { id: a.dev_project_id }, 'id,slug,label,market,archived_at,asana_project_gid,house_listing_id,facts,schedule,version', { limit: 1 }))[0];
    if (!d || d.archived_at || d.market !== a.market) throw stop(S.wrong);
    return d;
  }
  /* a task somebody marked [Duplicate], or a step under one, is never changed or added to. Asked of Asana itself each time: our copy can keep the old name */
  const ours = async t => {
    if (LINK.isDuplicate(t.name) || LINK.isDuplicate((t.parent || {}).name)) throw stop(S.duplicate);
    let up = t.parent && t.parent.gid;
    for (let n = 0; up && n < 5; n++) { const p = await call('GET', '/tasks/' + enc(up) + '?opt_fields=name,parent.name'); if (LINK.isDuplicate(p.name) || LINK.isDuplicate((p.parent || {}).name)) throw stop(S.duplicate); up = p.parent && p.parent.gid; }   // and any above those
  };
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
    await ours(t);
    if (t.completed) throw stop(S.done);
    if (t.num_subtasks > 0) throw stop(S.phase);
    if (t.due_at) throw stop(S.timed);
    const has = datesOf(t);
    const keep = now => keepSteps(a, [Object.assign({ gid: a.task_gid }, now)]);   // also when somebody else put it there: our copy was behind
    if (same(has, a.value)) { await keep(has); return Object.assign({ moved: [], overlap: [] }, has); }
    if (!same(has, a.seen)) { await keep(has); throw stop(S.changed, has); }
    if (t.resource_subtype === 'milestone' && a.value.start) throw stop(S.no);
    const before = await waitingOn(a.task_gid);
    const look = async () => {
      const n = await call('GET', at);
      await ours(n);
      if (n.completed) throw stop(S.done);
      if (n.num_subtasks > 0) throw stop(S.phase);
      if (n.due_at) throw stop(S.timed);
      if (!same(datesOf(n), has)) throw stop(S.changed, datesOf(n));
    };
    const answer = await send(a, () => write(call, 'PUT', at, { data: { start_on: day(a.value.start), due_on: day(a.value.due) } }, look));
    let now = answer && datesOf(answer);
    if (!now || !same(now, a.value)) {
      try { now = datesOf(await call('GET', at)); } catch (e) { throw stop(S.maybe); }
      if (!same(now, a.value)) {
        if (!answer) await keep(now);
        throw stop(answer ? S.unsaved : S.maybe, now);   // no answer: it may still land, or have landed and been changed since
      }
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
    await keepSteps(a, [Object.assign({ gid: a.task_gid }, now)].concat(out.moved));
    return out;
  }

  /* what Asana has confirmed goes on the kept schedule and its open work at once, so New Dev, the Overview and the site lead's page don't show the old day
     until the next read (about half an hour). Nothing here may fail the ask: that read puts it right */
  async function keepSteps(a, days, step) {
    for (let i = 0; i < 2; i++) try {
      const d = (await db.select('dev_projects', { id: a.dev_project_id }, 'id,schedule,overview,version', { limit: 1 }))[0], tasks = d && d.schedule && d.schedule.tasks;
      if (!Array.isArray(tasks)) return;
      const on = new Map(days.map(x => [String(x.gid), x]));
      const next = tasks.map(t => { const x = t && on.get(String(t.gid)); return x ? Object.assign({}, t, { startOn: x.start || null, dueOn: x.due || null }) : t; });
      if (step && !next.some(t => t && String(t.gid) === String(step.gid))) next.push(step);
      const schedule = Object.assign({}, d.schedule, { tasks: next });
      // the completion date New Dev and the Overview show is the open certificate of occupancy's own day. With more than one open step of such a name, the next read says which counts
      const ahead = (d.overview || {}).asanaOpen, it = D.completionStep(tasks, ahead), co = it && on.has(String(it.gid)) && it;
      const overview = Object.assign({}, d.overview || {}, { open: OV.openOf(schedule), steps: OV.stepsOf(schedule), askedAt: iso() }, co ? { asanaOpen: Object.assign({}, ahead, { tco: on.get(String(co.gid)).due || null }) } : {});   // askedAt: a read that began before this leaves it alone (asana/apply.js)
      await db.update('dev_projects', { id: d.id }, { schedule, overview }, { version: d.version });
      return;
    } catch (e) { if (e.name !== 'ConflictError' || i) { log('dev asks: the kept schedule waits for the next read: ' + e.message); return; } }
  }

  /* ---------- a new step ---------- */
  /* a step that is in Asana and may not be in our copy yet */
  const keepNew = (a, v, gid, on) => keepSteps(a, [], { gid: String(gid), name: v.name, section: v.parentGid ? null : v.section, parentGid: v.parentGid ? String(v.parentGid) : null, startOn: on.start || null, dueOn: on.due || null, completed: false, completedAt: null, milestone: false, deps: [], link: null });
  const placeKey = v => (v.parentGid ? 'p:' + v.parentGid : 's:' + v.section);
  async function placeOf(d, v) {
    if (v.parentGid) {
      const p = await call('GET', '/tasks/' + enc(v.parentGid) + '?opt_fields=name,completed,parent.gid,memberships.project.gid');
      if ((p.parent && p.parent.gid) || !inProject(p, d.asana_project_gid)) throw stop(S.wrong);
      await ours(p);
      return { list: '/tasks/' + enc(v.parentGid) + '/subtasks', body: { parent: String(v.parentGid) } };
    }
    const all = await list('/projects/' + enc(d.asana_project_gid) + '/sections', { opt_fields: 'name' }, PAGES), hit = all.filter(s => MAP.norm(s.name) === MAP.norm(v.section));
    if (hit.length !== 1) throw stop(S.noPlace);
    return { list: '/sections/' + enc(hit[0].gid) + '/tasks', body: { projects: [String(d.asana_project_gid)], memberships: [{ project: String(d.asana_project_gid), section: String(hit[0].gid) }] } };
  }
  const named = async (place, name) => (await list(place.list, { opt_fields: 'name,completed,created_at,start_on,due_on' }, PAGES)).filter(t => D.sameName(t.name, name));
  /* made by the request sent then: one of that name from a later day is somebody else's */
  const madeSince = (rows, sent) => rows.filter(t => { const d = Date.parse(t.created_at) - Date.parse(sent); return d >= -EARLY_MS && d <= LATE_MS; });
  const added = (t, found) => Object.assign({ gid: String(t.gid) }, found ? { found: true } : {});
  async function step(a) {
    const d = await devOf(a), v = a.value, place = await placeOf(d, v), there = await named(place, v.name);
    // an earlier ask for it whose answer never came, wherever that one was to go
    const lost = (await db.select('dev_asks', { kind: 'step', dev_project_id: a.dev_project_id, status: 'failed', error: S.maybeAdded }, 'id,value,label,sent_at', { order: 'asked_at.desc', limit: OPEN_CAP })).filter(x => x.sent_at && D.sameName(x.label, v.name));
    // one that an ask has been told of since isn't lost any more: the same name asked for somewhere else is another step
    const told = lost.length ? new Set((await db.select('dev_asks', { kind: 'step', dev_project_id: a.dev_project_id, status: 'done' }, 'id,result', { order: 'asked_at.desc', limit: OPEN_CAP })).map(x => String((x.result || {}).gid || ''))) : null;
    for (const x of lost) {
      let rows = there;
      if (placeKey(x.value) !== placeKey(v) && !(clock() - Date.parse(x.sent_at) < AGAIN_MS)) continue;   // a day later, the same name somewhere else is another step
      if (placeKey(x.value) !== placeKey(v)) { try { rows = await named(await placeOf(d, x.value), v.name); } catch (e) { if (e.say === S.wrong || e.say === S.noPlace || e.status === 404) continue; throw e; } }
      const hit = madeSince(rows, x.sent_at).filter(t => placeKey(x.value) === placeKey(v) || !told.has(String(t.gid)));
      if (hit.length && !hit[0].completed) await keepNew(a, x.value, hit[0].gid, datesOf(hit[0]));
      if (hit.length) return Object.assign(added(hit[0], true), same(datesOf(hit[0]), v) ? {} : { otherDates: true });   // it has the last try's dates, not this one's
    }
    if (there.length) throw stop(S.there);
    const data = Object.assign({ name: v.name }, place.body, v.due ? { due_on: v.due } : {}, v.start ? { start_on: v.start } : {});
    const t = await send(a, () => write(post, 'POST', '/tasks?opt_fields=name', { data }, async () => { if (v.parentGid) await placeOf(d, v); if ((await named(place, v.name)).length) throw stop(S.there); }));
    const keep = t => keepNew(a, v, t.gid, v);
    if (t && t.gid) { await keep(t); return added(t); }
    let late; try { late = madeSince(await named(place, v.name), a.sent_at); } catch (e) { log('dev asks: whether a step landed could not be read: ' + e.message); late = []; }
    if (late.length) { await keep(late[0]); return added(late[0]); }
    throw stop(S.maybeAdded);
  }

  /* ---------- what a project has: its fields and sections, by name, exactly one each ---------- */
  const inside = (t, project) => ((t && t.memberships) || []).find(m => m && m.project && String(m.project.gid) === String(project)) || null;
  const secName = m => String((m && m.section && m.section.name) || '');
  async function shape(projects) {
    const fields = new Map(), sections = {};
    for (const p of projects) {
      (await list('/projects/' + enc(p) + '/custom_field_settings', { opt_fields: SETTING_READ }, PAGES)).forEach(s => { if (s && s.custom_field) fields.set(String(s.custom_field.gid), s.custom_field); });
      sections[p] = await list('/projects/' + enc(p) + '/sections', { opt_fields: 'name' }, PAGES);
    }
    const sectionOf = (p, name) => { const hit = sections[p].filter(s => MAP.norm(s.name) === MAP.norm(name)); if (hit.length !== 1) throw stop(S.noPlace); return String(hit[0].gid); };
    const fieldOf = name => { const hit = Array.from(fields.values()).filter(f => MAP.norm(f.name) === MAP.norm(name)); return hit.length === 1 ? hit[0] : null; };
    /* the choice called that: its number in the shape Asana takes, or null */
    const choice = (f, name) => {
      const hit = ((f && f.enum_options) || []).filter(x => x.enabled !== false && D.sameName(x.name, name));
      return hit.length !== 1 ? null : f.resource_subtype === 'multi_enum' ? [String(hit[0].gid)] : String(hit[0].gid);
    };
    return { byGid: g => fields.get(String(g)) || null, sectionOf, fieldOf, choice };
  }
  /* the four fields the sync needs, then the ones that may be missing. → [{ field, name, value, want }] and the town Asana's list lacks */
  function houseFields(sh, town) {
    const out = [], must = (n, want) => { const f = sh.fieldOf(n), v = sh.choice(f, want); if (!v) throw stop(S.noField(n, f && want)); out.push({ field: f, value: v, want, must: true }); };
    must('Listing Status', NEW_DEV); must('Deal Side', 'List Side'); must('Sale/Rent', 'For Sale'); must('📍 State', MK.get('NJ').name);
    const may = (f, v, want) => { if (f && v !== null) out.push({ field: f, value: v, want }); return !!f && v !== null; };
    const city = sh.fieldOf('📍 City/Hood'), count = o.asana.pipelineFields.units;
    if (!city) throw stop(S.noField('📍 City/Hood'));   // renamed: "Asana's list has no Rumson" would be untrue
    if (!sh.fieldOf('ℹ️ Property Type')) throw stop(S.noField('ℹ️ Property Type'));
    if ((sh.byGid(count) || {}).resource_subtype !== 'number') throw stop(S.noField('# of Units'));
    const there = !!town && may(city, sh.choice(city, town), town), type = sh.fieldOf('ℹ️ Property Type'), units = sh.byGid(count);
    may(type, sh.choice(type, 'Single Family Home'), 'Single Family Home'); may(units, 1, '1');
    return { list: out, townLeftOut: town && !there ? town : null };
  }
  const valuesOf = l => Object.assign({}, ...l.map(x => ({ [x.field.gid]: x.value })));
  const onTask = (t, f) => ((t && t.custom_fields) || []).find(x => x && String(x.gid) === String(f.gid)) || null;
  const blank = cf => !cf || cf.display_value === null || cf.display_value === undefined || String(cf.display_value).trim() === '';

  /* ---------- the board's own copy of a line, so it is right before the next daily read; Asana has it already, so a failure here is only logged ---------- */
  async function keepLine(row, fresh) {
    try { if (fresh) await db.upsert('dev_pipeline', [row], 'asana_gid', { quiet: true }); else await db.update('dev_pipeline', { asana_gid: row.asana_gid }, row); }
    catch (e) { log('dev asks: the pipeline line could not be kept here: ' + e.message); }
  }

  /* ---------- a New Jersey house's own task ---------- */
  const HOUSE_READ = 'name,completed,created_at,modified_at,memberships.project.gid,memberships.section.name,' + FIELD_READ;
  const streetKey = s => LINK.oneSpelling(D.tidy(s));
  /* "304 Union Ln" here is "304 Union Ave" in Asana: the same number and name with another ending is never taken for a different house */
  const bare = s => streetKey(s).toLowerCase().replace(/[.,]/g, '').replace(/\s+(?:avenue|ave|av|street|st|road|rd|lane|ln|drive|dr|court|ct|place|pl|terrace|ter|boulevard|blvd|way|circle|cir|parkway|pkwy)$/, '');
  const lotIn = unit => (/^(?:house|home|lot|unit)?\s*#?\s*(\d+)$/i.exec(D.tidy(unit)) || [])[1] || null;
  function nameOf(t) {   // "12 Oak St House 2", with no dash, reads as one street: its lot is taken off first
    const a = LINK.addrOf(LINK.withoutDuplicate(t.name)), tail = a.unit ? null : /^(.*\S)\s+(?:house|lot)\s*#?\s*(\d+)$/i.exec(a.street);
    return tail ? { street: tail[1], unit: tail[2], town: a.town } : a;
  }
  const show = (t, name) => { const f = ((t && t.custom_fields) || []).find(x => x && MAP.norm(x.name) === MAP.norm(name)); return f && !blank(f) ? String(f.display_value) : null; };
  /* ops or an admin said on Errors that this Buy Side task is our own purchase (0091) */
  const bought = async t => clientSide(t) && !!(await db.select('buy_side_answers', { task_gid: String(t.gid), ours: true }, 'task_gid', { limit: 1 })).length;
  const clientSide = t => MAP.isClientSide({ fields: { 'Deal Side': show(t, 'Deal Side') } });
  /* is this task the house? 'yes', 'no', or 'unsure' for one on its street that can't be told apart */
  function isHouse(t, v) {
    if (!t || t.completed || LINK.isDuplicate(t.name)) return 'no';
    const a = nameOf(t), tail = a.town, field = show(t, '📍 City/Hood');
    const same = /^\s*\d/.test(a.street) && ADDR.sameStreet(streetKey(a.street), streetKey(v.address));
    // more in the title than an address ("🚧 12 Oak St", "Oak House - 12 Oak St", "12 Oak St Red Bank"): only a person can say
    const held = !same && (bare(a.street) !== bare(v.address) || !/^\s*\d/.test(a.street));
    if (held && !ADDR.names(streetKey(t.name), streetKey(v.address), v.town)) return 'no';
    const at = held && v.lot && /\(?\s*\b(?:house|lot)\s*#?\s*(\d+)\s*\)?\s*$/i.exec(LINK.withoutDuplicate(t.name)); if (at && at[1] !== String(v.lot)) return 'no';   // the lot's other house
    const ours = !!tail && !!v.town && GP.sameTown(tail, v.town), clash = !!field && !!v.town && !GP.sameTown(field, v.town);
    if (clash && !ours) return 'no';
    // words after the street ("12 Oak St - The Cottage") read as a town, and only the town field can say it is another town's house
    const lotTail = lotIn(tail), odd = clash || (!!tail && !!v.town && !lotTail && !ours);
    const m = inside(t, o.asana.listings.NJ);
    if (clientSide(t)) return 'no';   // a buyer's or a tenant's deal, or our own purchase of the land
    if (m && MAP.norm(secName(m)) !== MAP.norm(NEW_DEV) && ['Sold', 'Rented'].indexOf(MAP.stageOf({ fields: { 'Listing Status': show(t, 'Listing Status') }, section: secName(m) }).stage) !== -1) return 'no';   // the house that stood there; one off the market may be this one, so a person looks
    if (held) return 'unsure';
    if (v.lot === null || v.lot === undefined) return a.unit || lotTail || odd || !same ? 'unsure' : 'yes';
    const lot = lotIn(a.unit) || lotTail; return !lot ? 'unsure' : lot !== String(v.lot) ? 'no' : same && !odd ? 'yes' : 'unsure';
  }
  /* → { line: the task this home goes on with, or null for a new one; both: a line that stands for both homes of a two-house lot, which is neither home's own } */
  async function ownLine(d, v) {
    const lines = new Map(), put = (gid, lot) => { gid = String(gid); lot = lot === null || lot === undefined || lot === '' ? null : String(lot); if (!lines.get(gid)) lines.set(gid, lot); };
    ((d.facts || {}).pipeline || []).forEach(x => { if (x && x.gid) put(x.gid, x.lot); });
    Object.keys(PL.LINKS).forEach(g => { if (PL.LINKS[g].slug === d.slug) put(g, PL.LINKS[g].lot); });
    (await db.select('dev_pipeline', { dev_project_id: d.id }, 'asana_gid,lot,gone_at', { limit: OPEN_CAP })).forEach(x => { if (!x.gone_at) put(x.asana_gid, x.lot); });
    // a line deleted in Asana is no line: marked gone here and not there any more, both (one that only left the pipeline still counts)
    for (const g of Array.from(lines.keys())) {
      const k = (await db.select('dev_pipeline', { asana_gid: g }, 'gone_at', { limit: 1 }))[0];
      if (k && k.gone_at) try { await call('GET', '/tasks/' + enc(g) + '?opt_fields=name'); } catch (e) { if (e.status !== 404) throw e; lines.delete(g); }
    }
    const all = Array.from(lines.keys());
    // the one it can't tell, by name, with a way to it on the page
    const which = async g => { let name = ''; try { name = String(((await call('GET', '/tasks/' + enc(g) + '?opt_fields=name')) || {}).name || ''); } catch (e) { log('dev asks: a line\'s name could not be read: ' + e.message); } throw stop(S.unclear, name ? await likeOf({ gid: g, name }) : undefined); };
    if (v.lot === null || v.lot === undefined) { if (all.length > 1) return which(all[1]); return { line: all[0] || null, both: null }; }
    const mine = all.filter(g => lines.get(g) === String(v.lot)); if (mine.length > 1) return which(mine[1]);
    // one line with "2" for its homes and no house in its name is both of them (dev-start.js fromLine starts two homes from it): it stays as it is, and each home gets its own task
    const open = all.filter(g => !lines.get(g)); if (!open.length) return { line: mine[0] || null, both: null };
    const k = open.length === 1 && (await db.select('dev_pipeline', { asana_gid: open[0] }, 'units', { limit: 1 }))[0];
    if (!k || +k.units !== 2) return which(open[0]);
    return { line: mine[0] || null, both: open[0] };
  }
  /* what stopped a house, by name, with a way to it: its own page here, else its line on New Dev, else Asana */
  async function likeOf(t) {
    const gid = String(t.gid), out = { gid, name: String(t.name || '') };
    try {
      const p = (await db.select('properties', { asana_gid: gid }, 'slug', { limit: 1 }))[0]; if (p && p.slug) out.listing = p.slug;
      else if ((await db.select('dev_pipeline', { asana_gid: gid }, 'gone_at,dev_project_id', { limit: 1 })).some(x => !x.gone_at && !x.dev_project_id)) out.line = true;
    } catch (e) { log('dev asks: the page link for what stopped a house could not be read: ' + e.message); }   // nothing is made either way, and the Asana link still stands
    return { like: out };
  }
  /* the title this house's task had when an earlier try was left half done, or null. The newest try that came to anything is the one that counts: once it was finished, a new title is a person's own */
  async function leftAs(a) {
    const rows = await db.select('dev_asks', { kind: 'house', dev_project_id: a.dev_project_id }, 'value,status,error,result', { order: 'asked_at.desc', limit: OPEN_CAP });
    const x = rows.find(r => String((r.value || {}).lot || '') === String(a.value.lot || '') && (r.status === 'done' || (r.status === 'failed' && (r.error === S.half || r.error === S.halfSeen || r.error === S.maybeAdded))));
    return (x && x.status === 'failed' && (x.result || {}).was) || null;
  }
  async function house(a) {
    const d = await devOf(a), v = a.value, NJ = String(o.asana.listings.NJ), PIPE = String(o.asana.pipeline), name = D.houseName(v.address, v.lot), { line, both } = await ownLine(d, v);
    const around = async () => { const near = new Map();
    for (const p of [NJ, PIPE]) (await list('/projects/' + enc(p) + '/tasks', { completed_since: 'now', opt_fields: HOUSE_READ }, WIDE)).forEach(t => near.set(String(t.gid), t));
    return Array.from(near.values()).filter(t => String(t.gid) !== line && !(String(t.gid) === both && !inside(t, NJ))).map(t => ({ t, is: isHouse(t, v) })).filter(x => x.is !== 'no'); };
    const others = await around();
    const same = others.filter(x => x.is === 'yes' && inside(x.t, NJ))[0];
    if (same) throw stop(S.there, await likeOf(same.t));
    if (others.length) throw stop(S.unclear, await likeOf(others[0].t));
    const sh = await shape([NJ, PIPE]), want = houseFields(sh, v.town), section = sh.sectionOf(NJ, NEW_DEV);
    const row = gid => ({ asana_gid: gid, name, dev_project_id: d.id, lot: v.lot ? String(v.lot) : null });
    const out = (gid, used) => ({ gid, link: D.taskLink(gid), used, townLeftOut: want.townLeftOut });

    if (line) {
      const at = '/tasks/' + enc(line) + '?opt_fields=' + HOUSE_READ, t = await call('GET', at), m = inside(t, NJ);
      if (clientSide(t)) throw stop(await bought(t) ? S.bought : S.client);   // the purchase of the land is never the house's own task
      if (t.completed || !inside(t, PIPE) || LINK.isDuplicate(t.name)) throw stop(S.unclear, await likeOf(t));
      const open = want.list.filter(x => blank(onTask(t, x.field)));
      const was = m ? await leftAs(a) : null;
      if (was && !D.sameName(t.name, was) && !D.sameName(t.name, name)) throw stop(S.there, await likeOf(t));   // somebody has named it since: theirs stays
      // a title that reads as this house is the team's own and stays; a two-home lot's needs its "(House 1)", which is how the sync knows the home
      const tail = nameOf(t).town, plain = !tail || !!lotIn(tail) || (!!v.town && GP.sameTown(tail, v.town));   // with no town here, words after the street would be read as one
      const reads = isHouse(t, v) === 'yes' && plain && (!v.lot || /\(\s*house\s*\d+\s*\)/i.test(t.name)), title = reads ? t.name : name;
      const half = m && MAP.norm(secName(m)) === MAP.norm(NEW_DEV) && (was ? open.length > 0 || !reads : reads && open.some(x => x.must));   // put there by somebody else: only its blanks, never its title
      if (m && !half) throw stop(S.there, await likeOf(t));
      if (!m) D.LEAVES.forEach(s => sh.sectionOf(PIPE, s));   // one renamed in Asana: a line that left can't be told from an open one, so nothing is sent
      if (!m && D.LEAVES.some(s => MAP.norm(s) === MAP.norm(secName(inside(t, PIPE))))) throw stop(S.left, await likeOf(t));
      const own = nameOf(t), named = isHouse(t, v) === 'yes' || (!/^\s*\d/.test(own.street) && D.sameName(t.name, d.label)) || (((d.facts || {}).pipeline || []).some(x => x && String(x.gid) === line));
      if (!named || want.list.some(x => x.must && !blank(onTask(t, x.field)) && MAP.norm(onTask(t, x.field).display_value) !== MAP.norm(x.want))) throw stop(S.unclear, await likeOf(t));
      const where = x => MAP.norm(secName(inside(x, PIPE)));
      if (!m) {
        const look = async () => { const n = await call('GET', at); if (n.completed || inside(n, NJ) || !inside(n, PIPE) || where(n) !== where(t) || !D.sameName(n.name, t.name)) throw stop(S.changed);
          const now = await around(); if (now.length) throw stop(S.unclear, await likeOf(now[0].t)); };   // a task of its own, made meanwhile
        const sent = await send(a, () => write(post, 'POST', '/tasks/' + enc(line) + '/addProject', { data: { project: NJ, section } }, look), t.name);
        if (sent === null) { let now; try { now = await call('GET', at); } catch (e) { throw stop(S.maybeAdded); } if (!inside(now, NJ)) throw stop(S.maybeAdded); }
      }
      // its name and its blanks: part of the write above, or the one write when it was in TJ New Dev already
      // a blank Asana's own rule has filled with what would be written is no teammate's edit
      const fine = (n, x) => { const f = onTask(n, x.field); return blank(f) || (typeof f.number_value === 'number' ? f.number_value === x.value : MAP.norm(f.display_value) === MAP.norm(x.want)); };
      const fill = () => write(call, 'PUT', at, { data: Object.assign(reads ? {} : { name }, { custom_fields: valuesOf(open) }) }, async () => {
        const n = await call('GET', at); if (!D.sameName(n.name, t.name) || open.some(x => !fine(n, x))) throw stop(S.changed); });
      let ok, seen = false; if (m) ok = await send(a, fill, was || t.name); else { try { ok = await fill(); } catch (e) { ok = null; seen = e.say === S.changed; } }
      if (!ok) { try { ok = await call('GET', at); } catch (e) { throw stop(S.maybeAdded, { was: t.name }); } }
      if (seen || !inside(ok, NJ) || !D.sameName(ok.name, title) || open.some(x => blank(onTask(ok, x.field)))) throw stop(seen ? S.halfSeen : S.half, { was: t.name });
      await keepLine(Object.assign(row(line), { name: title }));
      return out(line, 'line');
    }

    const pipeSection = sh.sectionOf(PIPE, IMMINENT);
    const t = await send(a, () => write(post, 'POST', '/tasks?opt_fields=name', { data: { name, projects: [NJ, PIPE], memberships: [{ project: NJ, section }, { project: PIPE, section: pipeSection }], custom_fields: valuesOf(want.list) } },
      async () => { const now = await around(); if (now.length) throw stop(now.some(x => x.is === 'yes' && inside(x.t, NJ)) ? S.there : S.unclear, await likeOf(now[0].t)); }));
    let gid = t && t.gid ? String(t.gid) : null;
    if (!gid) {
      let late = []; try { late = madeSince((await list('/sections/' + enc(section) + '/tasks', { opt_fields: 'name,created_at' }, PAGES)).filter(x => D.sameName(x.name, name)), a.sent_at); } catch (e) { log('dev asks: whether a house landed could not be read: ' + e.message); }   // asked again, it is found
      if (!late.length) throw stop(S.maybeAdded);
      gid = String(late[0].gid);
    }
    await keepLine(Object.assign(row(gid), { state: 'NJ', section: IMMINENT, town: want.townLeftOut ? null : v.town || null, units: 1, done: false, touched_at: iso(), gone_at: null }), true);
    return out(gid, 'new');
  }

  /* ---------- a pipeline line ---------- */
  const LINE_READ = 'name,completed,modified_at,memberships.project.gid,memberships.section.name,' + FIELD_READ;
  function lineOf(t) {
    const F = o.asana.pipelineFields, m = inside(t, o.asana.pipeline), est = onTask(t, { gid: F.estListing }), units = onTask(t, { gid: F.units });
    if (!m) throw stop(S.wrong);
    const d = est && est.date_value && (est.date_value.date || est.date_value.date_time);
    return { section: secName(m).trim() || null, est: d ? String(d).slice(0, 10) : null, units: units && units.number_value !== null && units.number_value !== undefined ? Math.round(units.number_value) : null };
  }
  const sameLine = (k, x, y) => (k === 'section' ? MAP.norm(x) === MAP.norm(y) : (x === undefined ? null : x) === (y === undefined ? null : y));
  async function line(a) {
    const at = '/tasks/' + enc(a.task_gid) + '?opt_fields=' + LINE_READ, v = a.value, keys = Object.keys(v), t = await call('GET', at), has = lineOf(t);
    await ours(t); if (clientSide(t) && !await bought(t)) throw stop(S.client);
    const keep = (now, touched) => keepLine({ asana_gid: String(a.task_gid), section: now.section, est_listing: now.est, units: now.units, touched_at: touched || iso() });
    const left = keys.filter(k => !sameLine(k, has[k], v[k]));
    if (left.some(k => !sameLine(k, has[k], a.seen[k]))) { await keep(has, t.modified_at); throw stop(S.changed, has); }
    if (!left.length) { await keep(has, t.modified_at); return has; }
    const F = o.asana.pipelineFields, sh = await shape([o.asana.pipeline]), fields = {};
    if (left.indexOf('est') !== -1) { if ((sh.byGid(F.estListing) || {}).resource_subtype !== 'date') throw stop(S.noField('Est. Listing Date')); fields[F.estListing] = v.est ? { date: v.est } : null; }
    if (left.indexOf('units') !== -1) { if ((sh.byGid(F.units) || {}).resource_subtype !== 'number') throw stop(S.noField('# of Units')); fields[F.units] = v.units === undefined ? null : v.units; }
    const section = left.indexOf('section') !== -1 ? sh.sectionOf(String(o.asana.pipeline), v.section) : null;
    const look = ks => async () => { const n = await call('GET', at), now = lineOf(n); await ours(n); if (clientSide(n) && !await bought(n)) throw stop(S.client); if (ks.some(k => !sameLine(k, now[k], has[k]))) { await keep(now, n.modified_at); throw stop(S.changed, now); } };
    let bad = null, lost = false;
    if (Object.keys(fields).length) lost = null === await send(a, () => write(call, 'PUT', at, { data: { custom_fields: fields } }, look(left.filter(k => k !== 'section'))));   // a refusal stops here, with nothing changed
    if (section) { try { lost = null === await send(a, () => write(post, 'POST', '/sections/' + section + '/addTask', { data: { task: String(a.task_gid) } }, look(['section']))) || lost; } catch (e) { if (!Object.keys(fields).length) throw e; bad = e; } }
    let after; try { after = await call('GET', at); } catch (e) { throw stop(S.maybe); }
    let now; try { now = lineOf(after); } catch (e) { throw stop(bad ? S.halfLine : S.maybe); }   // it left the pipeline meanwhile, after the write
    const wrong = left.filter(k => !sameLine(k, now[k], v[k]));
    await keep(now, after.modified_at);
    if (wrong.length) throw stop(wrong.length < left.length ? S.halfLine : lost ? S.maybe : (bad && bad.say) || S.unsaved, now);
    return now;
  }

  /* ---------- a new pipeline line ---------- */
  async function newline(a) {
    const v = a.value, P = String(o.asana.pipeline), F = o.asana.pipelineFields, state = MK.get(a.market).name;
    const own = new Set((await db.select('buy_side_answers', { ours: true }, 'task_gid')).map(x => String(x.task_gid)));
    const all = async () => (await list('/projects/' + enc(P) + '/tasks', { opt_fields: 'name,created_at,' + FIELD_READ }, PAGES)).filter(t => {
      const s = onTask(t, { gid: F.state }); return !LINK.isDuplicate(t.name) && (!clientSide(t) || own.has(String(t.gid))) && (blank(s) || MAP.norm(s.display_value) === MAP.norm(state)); });
    const townOf = t => { const c = onTask(t, { gid: F.town }); return blank(c) ? '' : c.display_value; };
    const exact = l => l.filter(t => D.sameName(t.name, v.name) && D.near(t.name, v.name, townOf(t), v.town)), look = async () => exact(await all());
    const keep = gid => keepLine({ asana_gid: gid, name: v.name, section: v.section, town: townLeftOut ? null : v.town || null, state: a.market, units: v.units || null, est_listing: v.est || null, done: false, touched_at: iso(), gone_at: null }, true);
    const lines = await all(), there = exact(lines), sh = await shape([P]), fields = {};
    const st = sh.byGid(F.state), city = sh.byGid(F.town), town = v.town ? sh.choice(city, v.town) : null, townLeftOut = v.town && !town ? v.town : null;
    if (there.length) {
      const lost = (await db.select('dev_asks', { kind: 'newline', market: a.market, status: 'failed', error: S.maybeAdded }, 'label,sent_at', { order: 'asked_at.desc', limit: OPEN_CAP })).filter(x => x.sent_at && D.sameName(x.label, v.name));
      const hit = lost.map(x => madeSince(there, x.sent_at)[0]).filter(Boolean)[0];
      if (!hit) throw stop(S.there);
      // found: the board has what Asana has, not what was asked for this time
      let now = null; try { const t = await call('GET', '/tasks/' + enc(hit.gid) + '?opt_fields=' + LINE_READ); now = lineOf(t); await keepLine({ asana_gid: String(hit.gid), name: t.name, section: now.section, state: a.market, units: now.units, est_listing: now.est, done: false, touched_at: iso(), gone_at: null }, true); } catch (e) { now = null; }
      return Object.assign(added(hit, true), now || {});
    }
    // "304 Union Avenue" is "304 Union Ave", "Le Rêve" is "Le Reve": one that may be the same place is named, never doubled
    const alike = lines.find(t => D.near(t.name, v.name, townOf(t), v.town));
    if (alike) throw stop(S.unclear, { like: { gid: String(alike.gid), name: String(alike.name || '') } });
    // a development here already, with no line of its own, is the same place too
    const devs = await db.select('dev_projects', { market: a.market }, 'slug,label,status,facts,archived_at');
    if (devs.some(x => !x.archived_at && /^(active|dormant)$/.test(x.status) && [x.label].concat(DA.ofDev(x)).some(n => n && D.near(n, v.name, (x.facts || {}).town, v.town)))) throw stop(S.devHere);
    if (!(fields[F.state] = sh.choice(st, state))) throw stop(S.noField('State', st && state));
    if (v.town && !city) throw stop(S.noField('City/Hood'));
    if (town) fields[F.town] = town;
    if (v.units) { if ((sh.byGid(F.units) || {}).resource_subtype !== 'number') throw stop(S.noField('# of Units')); fields[F.units] = v.units; }
    if (v.est) { if ((sh.byGid(F.estListing) || {}).resource_subtype !== 'date') throw stop(S.noField('Est. Listing Date')); fields[F.estListing] = { date: v.est }; }
    const section = sh.sectionOf(P, v.section);
    let t = await send(a, () => write(post, 'POST', '/tasks?opt_fields=name', { data: { name: v.name, projects: [P], memberships: [{ project: P, section }], custom_fields: fields } }, async () => {
      const now = await all(); if (exact(now).length) throw stop(S.there);
      const close = now.find(t => D.near(t.name, v.name, townOf(t), v.town)); if (close) throw stop(S.unclear, { like: { gid: String(close.gid), name: String(close.name || '') } }); }));
    if (!t || !t.gid) { try { t = madeSince(await look(), a.sent_at)[0]; } catch (e) { t = null; } if (!t) throw stop(S.maybeAdded); }
    await keep(String(t.gid));
    return Object.assign(added(t), { townLeftOut });
  }

  /* ---------- a row this copy isn't working: read Asana, never send ---------- */
  async function settle(a) {
    if (!a.sent_at) return failed(a, S.cut);
    if (a.kind === 'dates') {
      const now = datesOf(await call('GET', '/tasks/' + enc(a.task_gid) + STEP_READ));
      await keepSteps(a, [Object.assign({ gid: a.task_gid }, now)]);
      if (same(now, a.value)) {   // what Asana moved with it can't be known now; what overlaps can
        let next = null; try { next = await waitingOn(a.task_gid); } catch (e) { /* said below */ }
        return done(a, Object.assign({ moved: [], overlap: now.due ? (next || []).filter(x => (x.start || x.due) && (x.start || x.due) < now.due).map(x => ({ gid: x.gid, name: x.name })) : [] }, !next || next.length ? { unread: true } : {}, now));
      }
      return failed(a, S.maybe, now);   // sent, and no answer was heard: never "not saved", nor "nothing was changed" when a teammate has moved it since
    }
    if (a.kind === 'step') {
      const hit = madeSince(await named(await placeOf(await devOf(a), a.value), a.value.name), a.sent_at);
      if (hit.length && !hit[0].completed) await keepNew(a, a.value, hit[0].gid, datesOf(hit[0]));
      return hit.length ? done(a, added(hit[0], hit[0].completed)) : failed(a, S.maybeAdded);   // found: the page doesn't draw a finished one as open
    }
    if (a.kind === 'line') {
      const t = await call('GET', '/tasks/' + enc(a.task_gid) + '?opt_fields=' + LINE_READ), now = lineOf(t);
      await keepLine({ asana_gid: String(a.task_gid), section: now.section, est_listing: now.est, units: now.units, touched_at: t.modified_at || iso() });
      const keys = Object.keys(a.value), n = keys.filter(k => sameLine(k, now[k], a.value[k])).length;
      return n === keys.length ? done(a, now) : failed(a, n ? S.halfLine : S.maybe, now);
    }
    return failed(a, S.maybeAdded);   // a house or a new line: asked for again, it is looked for first
  }

  const DO = { dates, step, house, line, newline };
  const late = a => (a.kind === 'dates' || a.kind === 'line' ? S.maybe : S.maybeAdded);
  async function work(a) {
    if (!DO[a.kind]) return failed(a, S.dark);
    let result;
    asking = NT.press('a development\'s ' + a.kind, { times: a.kind === 'house' || (a.kind === 'line' && 'section' in a.value && Object.keys(a.value).length > 1) ? 2 : 1, extra: a.kind === 'dates' || a.kind === 'line' ? 0 : NT.STEPS });
    try { result = await DO[a.kind](a); }
    catch (e) {
      if (!e.say) log('dev asks: ' + a.kind + ' stopped: ' + e.message);
      if (!e.say && a.sent_at) return failed(a, late(a));   // it had gone to Asana: never "nothing was changed"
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
        if (a.status === 'working') { await settle(a).catch(e => (e.say || refused(e) || !(clock() - Date.parse(a.asked_at) < D.WAIT_MS) ? failed(a, late(a)) : Promise.reject(e))); continue; }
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
  const w = createWriter({ db, call: W.folderCaller(cfg), post: W.creatorCaller(cfg), list: asana.get, asana: cfg.asana, home: cfg.home || require('./config.js').home(), log: t => console.log(new Date().toISOString() + ' ' + t) });
  w.say(); w.run();
  const timers = [setInterval(w.say, TICK_MS)];
  if (x.look) x.look.add(r => (!r || r.devs ? w.run() : null)); else timers.push(setInterval(w.run, TICK_MS));
  return { run: w.run, stop() { timers.forEach(clearInterval); } };
}

module.exports = { createWriter, startDevAsks, ON, OFF_FILE, CAPS };
