/* ============================================================
   ASANA READ — one run's worth of Asana, read-only, through the allowlist.

     await readRun({ asana, cfg, full, since, lastOpen?, looseNames?, devProjects?, also?, only? })
       asana       createAsana(...) (GET only)
       cfg         the helper config (cfg.asana: listings, devs, devPortfolios, loose, people)
       full        true: every listing task (catches deletions and moves);
                   false: only tasks modified since `since` (Asana's modified_since)
       since       the start of the last good run (ISO), or null on the first run
       lastOpen    { NYC: 40, … } open tasks per listing project at the last good
                   full run; a full read under half of that aborts (plan §8a)
       notLoose    { gids, names }: tasks the workspace made from its own asks (ask-tasks.js known), never a sign of progress
       looseNames  lower-case names / streets of the linked developments; loose
                   tasks (Creative Requests etc.) naming none of them are dropped
                   before anything is kept (D65). Empty → loose projects not read.
       devProjects the projects the workspace's own developments are linked to: read too, once
                   each, when no portfolio or setting names them (one Start a development made)
       only        'people' → read just 👋 People (the 3:15 job)
       gids        { [taskGid]: market } → the events run (asana-events.js): just these tasks,
                   each read alone (GET /tasks/<gid>); a subtask is replaced by its parent (up
                   to three levels), a 404 or a task in no listing project is skipped, a task
                   that fails to read otherwise (a 403, a 500) is skipped with a warning (the
                   rest still apply; a refused token still stops the run), and each is
                   detailed (checklist and history). kind 'events', full false, no devs,
                   loose or people, totals { events: true }, rowsRead { events: n }.
     → { ok, aborted?, full, since, listings, devs, loose, people, warnings,
         missing, readProjects, totals, rowsRead }

   listings  allowlisted tasks (allow.keepTask) + market; tasks changed since
             `since` (all of them on a full read: ticking a subtask doesn't move
             its parent's modified_at) also carry subtasks (allow.keepSubtask)
             and history (allow.keepStory, kept kinds only). A task whose
             subtasks or history fail to read keeps neither (the writer keeps
             what it had) and the run gets a warning.
   devs      [{ project: { gid, name }, tasks, schedule }] for every 🚧 project: all
             its tasks (batch days need every tick), history for the changed ones
             (every one on a full read), and schedule = every task and work item
             (subtasks, three levels down) through allow.keepScheduleTask, read on
             every run (a work item's change doesn't touch its parent's modified_at);
             null when a work item failed to read (the writer keeps the last one)
   devsLost  { [project gid]: 'deleted' | 'shut' } for a 🚧 project Asana says is gone (404) or won't open for
             us (403); any other failure is a warning only, and says nothing about the project
   loose     allow.keepLoose rows that name a linked development
   people    allow.keepPerson rows, or null when not asked
   missing   kept field names no listing task has (a renamed field), judged on a
             clean full read only; null when a listing project failed to read
             (a partial set gives no verdict)
   readProjects  listing project gids read in full without error (the writer
             only treats a task as gone when its project was read whole)

   partial   true when a listing project failed to read (the rest was read):
             the writer stores the warnings and doesn't count the run as good;
             partialWhy is the warning that says which

   Stops: a refused token ("Asana refused the token": a 401 anywhere, or a 403
   on a listing project), every listing project failing ("Asana couldn't be
   reached"), a page sequence that repeats a gid, or a full read under half the
   last good open count. Any other failure is a warning and the rest is read.
   A task in two listing projects is kept once (the first project read).
   Writes nothing, anywhere.
   ============================================================ */
'use strict';

const allow = require('./allow.js');

const SUBTASK_FIELDS = 'name,completed,completed_at,due_on,assignee.name,assignee.gid,parent.gid,resource_subtype,num_subtasks,memberships.project.gid';
const LOOSE_FIELDS = 'name,completed_at,due_on,assignee.name,memberships.project.gid,custom_fields.name,custom_fields.display_value,custom_fields.enum_value.name';
const PEOPLE_FIELDS = 'name,memberships.section.name,custom_fields.name,custom_fields.display_value,custom_fields.enum_value.name,custom_fields.multi_enum_values.name';

class StopRun extends Error {}

function stopFor(e) {
  if (e instanceof StopRun) return e.message;
  if (e && e.status === 401) return 'Asana refused the token';
  if (e && e.message === 'Asana sent a task twice') return 'Asana sent a task twice, so its pages can\'t be trusted. Nothing was changed.';
  return null;
}

/* the lower-case names a loose task must contain to be about a development */
function looseNeedles(devs) {
  const out = [];
  (devs || []).forEach(d => {
    [d.label, d.name].filter(Boolean).forEach(n => {
      const s = String(n).replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
      if (!s) return;
      out.push(s);
      const w = s.split(' ');
      if (/^\d/.test(s) && w.length > 2) out.push(w.slice(0, 2).join(' '));   // "619 bradley ave" → "619 bradley"
      else if (!/^\d/.test(s) && w.length > 1 && w[0].length >= 4) out.push(w[0]);   // "casa avenida" → "casa"
    });
  });
  return Array.from(new Set(out));
}

function namesOne(name, needles) {
  const n = ' ' + String(name || '').replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim().toLowerCase() + ' ';
  return (needles || []).some(x => n.indexOf(' ' + x + ' ') !== -1);
}

async function readRun(o) {
  const { asana } = o;
  const a = (o.cfg && o.cfg.asana) || {};
  const since = o.since || null;
  const full = !!(o.full || !since);
  const out = { ok: true, full, since, listings: [], devs: [], loose: [], people: null, warnings: [], missing: null,
    readProjects: [], totals: { full, open: {} }, rowsRead: {} };
  // a full read refreshes every task's checklist and history (a subtask tick doesn't touch the parent's modified_at)
  const changed = t => full || !since || (t.modifiedAt && t.modifiedAt > since);

  /* one task's subtasks and history; a failure there is that task's warning, not the run's end
     (a refused token still stops everything) */
  async function detail(t, withSubtasks) {
    try {
      const subtasks = withSubtasks ? (await asana.get('/tasks/' + t.gid + '/subtasks', { opt_fields: SUBTASK_FIELDS })).map(allow.keepSubtask) : undefined;
      const history = (await asana.get('/tasks/' + t.gid + '/stories', { opt_fields: allow.STORY_FIELDS })).map(allow.keepStory).filter(Boolean);
      if (withSubtasks) t.subtasks = subtasks;
      t.history = history;
    } catch (e) {
      if (stopFor(e)) throw e;
      out.warnings.push("a task's checklist or history could not be read (" + t.gid + '): ' + e.message + '; what was known before is kept');
    }
  }

  const marketOf = {};
  Object.keys(a.listings || {}).forEach(m => { marketOf[a.listings[m]] = m; });
  // one task, or null when Asana no longer has it (deleted) or it failed to read (a warning:
  // one bad task never holds up the rest, nor the feed)
  const one = async gid => {
    try { return (await asana.get('/tasks/' + encodeURIComponent(gid), { opt_fields: allow.TASK_FIELDS, limit: null }))[0] || null; }
    catch (e) {
      if (e && e.status === 404) return null;
      if (stopFor(e)) throw e;
      out.warnings.push('a task could not be read (' + gid + '): ' + e.message + '; it is read again by the next plain or full read');
      return null;
    }
  };

  try {
    if (o.gids) {
      out.kind = 'events';
      out.full = false;
      out.totals = { events: true };
      const seen = new Set();
      for (const gid of Object.keys(o.gids)) {
        let raw = await one(gid);
        // project events bubble up subtask changes: the listing is the subtask's parent
        for (let depth = 0; raw && raw.parent && raw.parent.gid && depth < 3; depth++) raw = await one(raw.parent.gid);
        if (!raw || (raw.parent && raw.parent.gid) || seen.has(raw.gid)) continue;
        const m = (raw.memberships || []).find(x => x && x.project && marketOf[x.project.gid]);
        if (!m) continue;                                  // moved out of the listing projects
        seen.add(raw.gid);
        const t = Object.assign(allow.keepTask(raw, m.project.gid), { market: marketOf[m.project.gid] });
        await detail(t, true);
        out.listings.push(t);
      }
      out.rowsRead.events = out.listings.length;
      return out;
    }
    if (o.only === 'people') {
      out.kind = 'people';
      const raw = await asana.get('/projects/' + a.people + '/tasks', { opt_fields: PEOPLE_FIELDS });
      out.people = raw.map(allow.keepPerson);
      out.rowsRead.people = out.people.length;
      return out;
    }

    /* listings */
    let listingError = false, firstError = null;
    const markets = Object.keys(a.listings || {}), seen = new Set();
    for (const market of markets) {
      const gid = a.listings[market];
      let kept;
      try {
        const q = { project: gid, opt_fields: allow.TASK_FIELDS };
        if (!full) q.modified_since = since;
        kept = (await asana.get('/tasks', q)).map(r => Object.assign(allow.keepTask(r, gid), { market }));
      } catch (e) {
        if (stopFor(e)) throw e;
        if (e.status === 403) throw new StopRun('Asana refused the token');
        listingError = true;
        firstError = firstError || e.message;
        out.warnings.push(market + ' listings could not be read: ' + e.message);
        out.partialWhy = out.partialWhy || out.warnings[out.warnings.length - 1];
        continue;
      }
      for (const t of kept) if (changed(t)) await detail(t, true);
      const open = kept.filter(t => !t.completed).length;
      if (full) {
        out.totals.open[market] = open;
        out.readProjects.push(gid);
        const before = o.lastOpen && o.lastOpen[market];
        if (before && open < before / 2) {
          throw new StopRun('Asana sent fewer than half the open ' + market + ' tasks of the last good run (' + open + ' of ' + before + '), so nothing was changed.');
        }
      }
      out.rowsRead[market] = kept.length;
      kept.forEach(t => { if (!seen.has(t.gid)) { seen.add(t.gid); out.listings.push(t); } });
    }
    if (markets.length && markets.every(m => out.rowsRead[m] === undefined)) {   // not one listing project answered
      throw new StopRun('Asana couldn\'t be reached (' + firstError + '), so nothing was changed.');
    }
    /* a listing just linked to another task: that one task is read now, changed or not */
    for (const gid of (o.also || []).filter(g => !seen.has(g))) {
      const raw = await one(gid), m = raw && !(raw.parent && raw.parent.gid) && (raw.memberships || []).find(x => x && x.project && marketOf[x.project.gid]);
      if (!m) continue;
      seen.add(gid);
      const t = Object.assign(allow.keepTask(raw, m.project.gid), { market: marketOf[m.project.gid] });
      await detail(t, true);
      out.listings.push(t);
    }
    out.partial = listingError;
    out.missing = full && !listingError ? allow.missingKept(out.listings) : null;
    if (out.missing && out.missing.length) out.warnings.push('kept field missing from every task: ' + out.missing.join(', '));

    /* 🚧 development projects (the config list, any the portfolios add, and any a development here is linked to) */
    const devGids = (a.devs || []).slice();
    for (const pf of a.devPortfolios || []) {
      try {
        (await asana.get('/portfolios/' + pf + '/items', { opt_fields: 'name,resource_type' }))
          .filter(i => i.resource_type === 'project' && devGids.indexOf(i.gid) === -1).forEach(i => devGids.push(i.gid));
      } catch (e) {
        if (stopFor(e)) throw e;
        out.warnings.push('a development portfolio could not be listed; the config list is used alone');
      }
    }
    (o.devProjects || []).forEach(gid => { if (gid && devGids.indexOf(String(gid)) === -1) devGids.push(String(gid)); });
    /* a task's work items and theirs, as schedule rows; null when one failed to read */
    async function workItems(raw, depth) {
      if (!(raw.num_subtasks > 0) || depth > 3) return [];
      try {
        const subs = await asana.get('/tasks/' + raw.gid + '/subtasks', { opt_fields: allow.SUBTASK_SCHEDULE_FIELDS });
        const rows = subs.map(r => allow.keepScheduleTask(r));
        for (const r of subs) {
          const deeper = await workItems(r, depth + 1);
          if (deeper === null) return null;
          rows.push(...deeper);
        }
        return rows;
      } catch (e) {
        if (stopFor(e)) throw e;
        out.warnings.push('the work items of a development task (' + raw.gid + ') could not be read: ' + e.message + '; the last schedule is kept');
        return null;
      }
    }
    out.devsLost = {};
    for (const gid of devGids) {
      try {
        let name = null;
        try { name = ((await asana.get('/projects/' + gid, { opt_fields: 'name', limit: null }))[0] || {}).name || null; }
        catch (e) { if (stopFor(e)) throw e; }
        const raws = await asana.get('/projects/' + gid + '/tasks', { opt_fields: allow.TASK_FIELDS + ',' + allow.SCHEDULE_FIELDS });
        const tasks = raws.map(r => allow.keepTask(r, gid));
        for (const t of tasks) if (changed(t)) await detail(t, false);
        let schedule = raws.map(r => allow.keepScheduleTask(r, gid));
        for (const r of raws) {
          const items = await workItems(r, 1);
          if (items === null) { schedule = null; break; }
          schedule.push(...items);
        }
        out.devs.push({ project: { gid, name }, tasks, schedule });
      } catch (e) {
        if (stopFor(e)) throw e;
        if (e.status === 404 || e.status === 403) out.devsLost[gid] = e.status === 404 ? 'deleted' : 'shut';
        out.warnings.push('a development project (' + gid + ') could not be read: ' + e.message);
      }
    }

    /* loose tasks: dropped in code unless they name a linked development */
    if (o.looseNames && o.looseNames.length) {
      for (const gid of a.loose || []) {
        try {
          const raw = await asana.get('/projects/' + gid + '/tasks', { opt_fields: LOOSE_FIELDS });
          raw.filter(r => namesOne(r.name, o.looseNames) && !(o.notLoose && (o.notLoose.gids.has(String(r.gid)) || o.notLoose.names.has(String(r.name))))).forEach(r => out.loose.push(allow.keepLoose(r, gid)));
        } catch (e) {
          if (stopFor(e)) throw e;
          out.warnings.push('a loose-task project (' + gid + ') could not be read: ' + e.message);
        }
      }
    }
    out.rowsRead.devs = out.devs.length;
    out.rowsRead.loose = out.loose.length;
    return out;
  } catch (e) {
    const why = stopFor(e);
    if (!why) throw e;
    return { ok: false, aborted: why, full, since, listings: [], devs: [], loose: [], people: null, warnings: out.warnings, missing: null,
      readProjects: [], totals: out.totals, rowsRead: out.rowsRead };
  }
}

module.exports = { readRun, looseNeedles, namesOne, stopFor };
