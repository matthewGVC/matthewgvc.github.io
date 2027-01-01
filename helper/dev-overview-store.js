/* ============================================================
   DEV OVERVIEW STORE — each development's units on Elliman, stored each morning
   (new developments, 2026-12; plan docs/superpowers/plans/2026-12-14-0500-new-dev.md, B3).

     storeUnits(client, { now?, log? }) → { read, saved, rows: { devs, houses, de, changes } }

   Run by helper/de-sync.js right after dev-units.js, never after an aborted Elliman read.
   For each development that is live or finished (not archived, status active or finished):
     - its deals (properties with its dev_project_id), its Elliman rows (de_listings linked to
       those deals) and those deals' stage changes: three filtered reads (in.(ids)), never a
       whole table, and only the columns unitsOf needs (status and unit out of raw)
     - helper/dev-overview.js unitsOf → overview.units; proofSeen turns on the first morning any
       unit is seen on Elliman and never turns off (it lets the Asana pass trust early batch ticks)
     - its listedUnits / contractsSales merge as 'Elliman' (dev-milestones.js; a hand-ticked or
       turned-down milestone is never changed)
   One update per development, only when something changed; a version conflict reads the row again
   and saves once more. A changes row (source 'DE') only when a milestone's day, done or source moved.
   ============================================================ */
'use strict';

const DEVMS = require('../assets/js/dev-milestones.js');
const { unitsOf } = require('./dev-overview.js');
const { DEV_LABEL } = require('../assets/js/workspace-data.js');

const CHUNK = 100;   // ids per in.(…) read: keeps each request short
const sorted = x => Array.isArray(x) ? x.map(sorted) : (x && typeof x === 'object')
  ? Object.keys(x).sort().reduce((o, k) => { o[k] = sorted(x[k]); return o; }, {}) : x;
const eq = (a, b) => JSON.stringify(sorted(a == null ? null : a)) === JSON.stringify(sorted(b == null ? null : b));

async function readIn(client, table, col, ids, cols, match) {
  const out = [];
  for (let i = 0; i < ids.length; i += CHUNK) {
    const part = ids.slice(i, i + CHUNK);
    out.push(...((await client.select(table, match || null, cols, { where: [col + '=in.(' + part.join(',') + ')'] })) || []));
  }
  return out;
}

function patchOf(row, ctx) {
  const units = unitsOf(row, ctx);
  const ov0 = row.overview || {};
  const overview = Object.assign({}, ov0, { units, proofSeen: !!ov0.proofSeen || units.seen > 0 });
  const mg = DEVMS.merge(row.milestones || {}, 'Elliman', DEVMS.fromElliman(units));
  const patch = {}, notes = [];
  if (!eq(overview, ov0)) patch.overview = overview;
  if (mg.changed.length) {
    patch.milestones = mg.milestones;
    mg.changed.filter(c => !(c.was && c.now && c.was.done === c.now.done && c.was.on === c.now.on && c.was.source === c.now.source))
      .forEach(c => notes.push({ key: c.key, was: c.was, now: c.now }));
  }
  return { patch, notes };
}

async function storeUnits(client, o) {
  o = o || {};
  const now = o.now || new Date().toISOString(), log = o.log || (m => console.log(m));
  const res = { read: 0, saved: 0, rows: { devs: 0, houses: 0, de: 0, changes: 0 } };
  const devs = ((await client.select('dev_projects', null, 'id,slug,label,status,archived_at,facts,milestones,overview,version')) || [])
    .filter(d => !d.archived_at && (!d.status || d.status === 'active' || d.status === 'finished'));
  res.rows.devs = devs.length;
  if (!devs.length) return res;
  const houses = await readIn(client, 'properties', 'dev_project_id', devs.map(d => d.id), 'id,side,stage,de_listing_id,dev_project_id,kind,unit:core->>unit');
  res.rows.houses = houses.length;
  const hids = houses.map(h => h.id);
  const de = hids.length ? await readIn(client, 'de_listings', 'property_id', hids,
    'de_listing_id,kind,property_id,first_seen,last_seen,gvc_listed,ignored,status:raw->>status,unit:raw->>unit') : [];
  const changes = hids.length ? await readIn(client, 'changes', 'property_id', hids, 'property_id,old_value,new_value,source,at', { field: 'stage' }) : [];
  res.rows.de = de.length; res.rows.changes = changes.length;

  for (const d0 of devs) {
    let row = d0;
    const mine = houses.filter(h => h.dev_project_id === row.id), ids = new Set(mine.map(h => h.id));
    const ctx = { houses: mine, deRows: de.filter(r => ids.has(r.property_id)), changes: changes.filter(c => ids.has(c.property_id)), now };
    res.read++;
    for (let i = 0; i < 2; i++) {
      const { patch, notes } = patchOf(row, ctx);
      if (!Object.keys(patch).length) break;
      try {
        await client.update('dev_projects', { id: row.id }, patch, { version: row.version });
        res.saved++;
        if (notes.length) await client.insert('changes', notes.map(n => ({ at: now, dev_project_id: row.id, field: 'milestones', old_value: n.was, new_value: n.now,
          source: 'DE', note: (DEV_LABEL[n.key] || n.key) + ': ' + (n.now ? 'From Elliman' : 'No longer shown on Elliman') })));
        break;
      } catch (e) {
        if (e.name !== 'ConflictError') throw e;
        const fresh = i ? null : ((await client.select('dev_projects', { id: row.id }, 'id,slug,label,status,archived_at,facts,milestones,overview,version')) || [])[0];
        if (!fresh) { log('dev overview: ' + (row.label || row.slug) + ' changed while it was saved; tried again tomorrow.'); break; }
        row = fresh;
      }
    }
  }
  return res;
}

module.exports = { storeUnits, patchOf, CHUNK };
