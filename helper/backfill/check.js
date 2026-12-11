/* ============================================================
   BACKFILL CHECK: does every deal agree with the standard? (stage 3, Task 8)

     agreement({ props, tasks, devs, priorLogs }) -> [{ propertyId, what, have, want, kept?: true }]
       PURE: it reads its input and changes nothing. For every deal with a stage and an Asana task:
         'Asana name'   Asana's task name, less "(Rental)", is the deal's label less "(Rental)"
         'Folder'       the place folder (compared ignoring case: a case slip is no rename) (drive_folder less a last year folder, DEAL_FOLDER) is the folder
                        the standard wants (where.placeFolder: an NYC unit's `18 19E`, a house `House 2`, a
                        single-house build the development's folder); a unit of a development has none
         'Folder inside' no folder inside it still has an old name: scan.folderRule.renames, which the
                        nightly scan stores (missingFolders), one line per folder
       An NJ resale's town folder agrees, whatever City/Hood says, when a done run row put the place
       there or changed it in place (a Drive op's `to`, or a db-folder's new folder, at or under the place
       folder): the plan chose that town folder with Matt's tick (an existing "Wall Township" for "Wall").
       kept: true when the deal's folder sits under a child the run kept (a clash or paperwork,
       logs.keptOps), so it can't agree yet. A later undo clears it, since keptOps only reads rows
       still done. The CLI prints those rows apart.
       props   properties rows; tasks asana_tasks rows (gid, name, fields); devs dev_projects rows
       No drive, no database, no network.
   ============================================================ */
'use strict';

const N = require('../../assets/js/naming.js');
const A = require('../../assets/js/address-aliases.js');
const RULES = require('../../assets/js/drive-rules.js');
const W = require('../../assets/js/place-folder.js');
const L = require('./logs.js');

const norm = p => String(p == null ? '' : p).replace(/\\/g, '/').replace(/\/+/g, '/').replace(/^\/|\/$/g, '');
const last = p => norm(p).split('/').pop();
const parent = p => norm(p).split('/').slice(0, -1).join('/');
const lc = p => norm(p).toLowerCase();
const under = (p, base) => !!norm(base) && (lc(p) === lc(base) || lc(p).indexOf(lc(base) + '/') === 0);
const tidy = s => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();

/* the place folder a deal's drive_folder stands for: less a year folder */
const placeOf = folder => { const n = norm(folder); return n && RULES.DEAL_FOLDER.test(last(n)) ? parent(n) : n; };

/* what placeFolder needs for a deal, or null when the deal has no folder of its own */
function wantOf(p, task, devs, settled) {
  const label = tidy(p.label || (task && task.name) || '');
  const rental = p.kind === 'rental' || N.isRental(label);
  const dev = p.dev_project_id ? (devs || []).find(d => d && d.id === p.dev_project_id) : null;
  const o = { market: p.market, type: rental ? 'rental' : 'resale', name: N.baseName(label) };
  if (dev) {
    if (dev.house_listing_id === p.id) { o.type = 'build'; o.devFolder = dev.drive_folder; }
    else {
      const house = A.splitName(label).house;
      if (!house) return null;                           // a unit of a development: no folder of its own
      o.type = 'build'; o.devFolder = dev.drive_folder; o.house = house;
    }
  }
  if (p.market === 'NJ' && o.type === 'resale') {
    const hood = tidy(((task && task.fields) || {})['📍 City/Hood'] || (p.asana && p.asana.fields && p.asana.fields['📍 City/Hood']));
    const m = new RegExp('^' + W.NJ_RESALE.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '/([^/]+)', 'i').exec(placeOf(p.drive_folder));
    const here = placeOf(p.drive_folder);
    const chosen = (settled || []).some(s => under(s, here));
    o.town = m && (!hood || chosen || m[1].toLowerCase() === hood.toLowerCase()) ? m[1] : hood;
  }
  return o;
}

function agreement(input) {
  input = input || {};
  const tasks = new Map((input.tasks || []).filter(Boolean).map(t => [String(t.gid), t]));
  const kept = L.keptOps(input.priorLogs || []);
  const keptFrom = [];
  // the folders done run rows wrote (rows whose newest row-end is done: an undone row's don't count)
  const settled = [];
  (input.priorLogs || []).forEach(l => {
    if (!l || l.state !== 'done' || !l.row || L.rowStatus(input.priorLogs, l.row) !== 'done') return;
    if (l.to) settled.push(norm(l.to));
    if (l.op === 'db-folder' && l.after && l.after.drive_folder) settled.push(norm(l.after.drive_folder));
  });
  Object.keys(kept).forEach(id => kept[id].forEach(k => { if (k.from) keptFrom.push(norm(k.from)); }));
  const rows = [];
  (input.props || []).filter(p => p && p.stage && p.asana_gid && p.side !== 'buy')
    .slice().sort((a, b) => String(a.id) < String(b.id) ? -1 : String(a.id) > String(b.id) ? 1 : 0)
    .forEach(p => {
      const task = tasks.get(String(p.asana_gid)) || (p.asana && { gid: p.asana_gid, name: p.asana.name, fields: p.asana.fields }) || null;
      const push = (what, have, want) => {
        const r = { propertyId: p.id, what, have, want };
        if (p.drive_folder && keptFrom.some(k => under(p.drive_folder, k))) r.kept = true;
        rows.push(r);
      };
      if (task && task.name && p.label && N.baseName(task.name) !== N.baseName(p.label)) push('Asana name', N.baseName(task.name), N.baseName(p.label));
      if (!p.drive_folder) return;
      const o = wantOf(p, task, input.devs, settled);
      if (o) {
        const w = W.placeFolder(o);
        const have = placeOf(p.drive_folder);
        if (w.path && lc(w.path) !== lc(have)) push('Folder', have, norm(w.path));
      }
      const rule = p.scan && p.scan.folderRule;
      ((rule && rule.renames) || []).forEach(r => push('Folder inside', r.from, r.to));
    });
  return rows;
}

module.exports = { agreement, placeOf, wantOf };
