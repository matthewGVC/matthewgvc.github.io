/* A step ticked done (or opened again) from a page goes on our kept copy at once, so New Dev, the Overview and a listing's checklist don't show it as
   open until the next read. Nothing here may fail the tick: that read puts it right.
     keepTick(db, w, at, log) → true when our copy was changed. w: the asana_writes row; at: when Asana says it was ticked, or null when it was so already
   A listing is read again seconds after every write (follow-write.js); a full read that was under way may put the old state back until then. */
'use strict';
const OV = require('./dev-overview.js');
const MAP = require('../assets/js/asana-map.js');

/* { table, id, version, patch } for this step, or null when our copy doesn't hold it or has it that way already */
async function ofDev(db, w, gid, done, at) {
  const d = (await db.select('dev_projects', { id: w.dev_project_id }, 'id,schedule,overview,version', { limit: 1 }))[0], tasks = d && d.schedule && d.schedule.tasks;
  if (!Array.isArray(tasks) || !tasks.some(t => t && String(t.gid) === gid && !!t.completed !== done)) return null;
  const schedule = Object.assign({}, d.schedule, { tasks: tasks.map(t => (t && String(t.gid) === gid ? Object.assign({}, t, { completed: done, completedAt: done ? at : null }) : t)) });
  const overview = Object.assign({}, d.overview || {}, { open: OV.openOf(schedule), steps: OV.stepsOf(schedule), lastDone: OV.lastDoneOf(schedule), askedAt: new Date().toISOString() });   // askedAt: when a tick was last put on our copy, so a read that began earlier can tell it is older
  return { table: 'dev_projects', id: d.id, version: d.version, patch: { schedule, overview } };
}
async function ofListing(db, w, gid, done, at) {
  const p = (await db.select('properties', { id: w.property_id }, 'id,asana,version', { limit: 1 }))[0], list = p && p.asana && p.asana.checklist;
  const is = s => s && s.gid && String(s.gid) === gid;
  if (!Array.isArray(list) || !list.some(b => (b.steps || []).some(s => is(s) && !!s.done !== done))) return null;
  const checklist = list.map(b => Object.assign({}, b, { steps: (b.steps || []).map(s => (is(s) ? Object.assign({}, s, { done, doneOn: done && at ? MAP.localDay(at) : null }) : s)) }));
  return { table: 'properties', id: p.id, version: p.version, patch: { asana: Object.assign({}, p.asana, { checklist }) } };
}
async function keepTick(db, w, at, log) {
  const gid = String(w.task_gid || ''), done = w.value.done;
  for (let i = 0; i < 2; i++) try {
    const c = await (w.dev_project_id ? ofDev : ofListing)(db, w, gid, done, at || null);
    if (!c) return false;
    await db.update(c.table, { id: c.id }, c.patch, { version: c.version });
    return true;
  } catch (e) { if (e.name !== 'ConflictError' || i) { log('a tick waits for the next read: ' + e.message); return false; } }
  return false;
}
module.exports = { keepTick };
