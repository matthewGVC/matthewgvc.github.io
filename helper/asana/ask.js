/* ============================================================
   ASANA ASK: one small question about each task that did not come back, before anything is called gone (D167).

     const r = await askAll({ asana, home, key, lists, max, now })
       asana   helper/asana/client.js's createAsana(cfg); none = nothing is asked and every answer is unknown
       home    the app's home folder, for asana-asked.json; none = nothing is remembered
       key     whose questions these are: 'listings' or 'pipeline'
       lists   [{ gids, max? }] in order: at most `max` from that list
       max     at most this many questions in all
     → { of(gid) → { state, projects }, asked, waiting }   waiting = missing tasks not asked this time

   state   'deleted'  Asana says 404
           'found'    the task exists, in `projects` (their gids, possibly none). A 403 is found with none: a task is asked about
                      only when its own project was just read in full, so one we may not see has left that project.
                      (client.js words a 403 as "Asana refused the token"; only a 401 means that.)
           'unknown'  anything else, or not asked. Nothing is ever changed on an unknown.

   Never asked goes first, then asked longest ago, so a few stuck tasks can't block the rest. asana-asked.json holds the New York
   day each still-missing task was last asked; a lost or damaged file only means "never asked".
   Three 429, 5xx or network failures in a row end the asking for that run; a 401 ends it at once.
   scripts/test-asana-ask.js checks it.
   ============================================================ */
'use strict';

const fs = require('fs'), path = require('path');
const MAP = require('../../assets/js/asana-map.js');

const FILE = 'asana-asked.json';
const STOP_AFTER = 3;
const UNKNOWN = { state: 'unknown', projects: [] };
const isObj = x => !!x && typeof x === 'object' && !Array.isArray(x);

function readFile(file) {
  try { const j = JSON.parse(fs.readFileSync(file, 'utf8')); return isObj(j) ? j : {}; } catch (e) { return {}; }
}

async function askOne(asana, gid) {
  try {
    const row = (await asana.get('/tasks/' + encodeURIComponent(gid), { opt_fields: 'memberships.project.gid', limit: null }))[0];
    if (!row || !Array.isArray(row.memberships)) return { answer: UNKNOWN };
    return { answer: { state: 'found', projects: row.memberships.map(m => m && m.project && m.project.gid).filter(Boolean).map(String) } };
  } catch (e) {
    const s = e && e.status;
    if (s === 404) return { answer: { state: 'deleted', projects: [] } };
    if (s === 403) return { answer: { state: 'found', projects: [] } };
    return { answer: UNKNOWN, end: s === 401, failed: s === undefined || s === 429 || s >= 500 };
  }
}

async function askAll(o) {
  const file = o.home ? path.join(o.home, FILE) : null;
  const all = file ? readFile(file) : {}, days = isObj(all[o.key]) ? all[o.key] : {};
  const today = MAP.localDay(new Date(o.now === undefined ? Date.now() : +new Date(o.now)));
  const last = g => (Object.prototype.hasOwnProperty.call(days, g) && typeof days[g] === 'string' ? days[g] : '');
  const missing = new Set(), turn = [];
  (o.lists || []).forEach(l => {
    const fresh = Array.from(new Set((l.gids || []).map(String))).filter(g => !missing.has(g));
    fresh.forEach(g => missing.add(g));
    turn.push(...fresh.map((g, i) => ({ g, i, d: last(g) })).sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : a.i - b.i))
      .slice(0, l.max === undefined ? fresh.length : l.max).map(x => x.g));
  });
  const answers = new Map();
  let row = 0;
  for (const g of o.asana ? turn.slice(0, o.max) : []) {
    const r = await askOne(o.asana, g);
    answers.set(g, r.answer);
    row = r.failed ? row + 1 : 0;
    if (r.end || row >= STOP_AFTER) break;
  }
  if (file) {
    const keep = {};
    missing.forEach(g => { const d = answers.has(g) ? today : last(g); if (d) keep[g] = d; });
    if (JSON.stringify(keep) !== JSON.stringify(days)) {
      try { fs.writeFileSync(file + '.tmp', JSON.stringify(Object.assign({}, all, { [o.key]: keep }))); fs.renameSync(file + '.tmp', file); }
      catch (e) { /* only the order of the next questions is lost */ }
    }
  }
  return { of: g => answers.get(String(g)) || UNKNOWN, asked: answers.size, waiting: missing.size - answers.size };
}

module.exports = { askAll, FILE };
