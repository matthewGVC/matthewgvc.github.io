/* ============================================================
   DRIVE FOLLOWS A RENAME (stage 3, Task 9): after the backfill, a deal renamed in
   Asana has its Drive folder renamed to match, in place.

     followFolders({ db, driveRoot, now, since }) -> { renamed, flagged }
       Only deals with a `changes` row (field "label" or "asana name") newer than `since`.
       No `since` (a first run) does nothing, so what Matt left unticked on the Sheet is
       never renamed by this job. For each such properties row with an Asana task, a stage
       and a drive_folder: the place folder is drive_folder less a year folder (DEAL_FOLDER);
       the standard's name for it is where.placeFolder's last segment. When the two differ
       (ignoring case), the folder exists, its parent is the very parent the standard wants
       and <parent>/<want> does not exist, the folder is renamed (fs.renameSync). The row's
       drive_folder (and every other row's under it) follows, and a `changes` row
       (source 'Helper', field 'drive_folder') says so.
       Never a move, never a merge: a different building or town, a target that exists,
       paperwork in either name, a path under South Street Development Docs, a path off the
       deal's market drive and a single-house build (its folder is the development's) are left,
       and the ones with something to say are listed in `flagged` (the Errors page's
       "Folder name" line shows them too).
     run({ cfg, db, driveRoot, now }) -> the job the runner calls each minute (off unless
       cfg.driveFollowsNames === true); it keeps the last run's time in <helper home>\drive-follow.json.
   ============================================================ */
'use strict';

const fs = require('fs'), path = require('path');
const W = require('./backfill/where.js');
const { wantOf, placeOf } = require('./backfill/check.js');
const { dealPaperwork } = require('./backfill/snapshot.js');

const norm = p => String(p == null ? '' : p).replace(/\\/g, '/').replace(/\/+/g, '/').replace(/^\/|\/$/g, '');
const last = p => norm(p).split('/').pop();
const parent = p => norm(p).split('/').slice(0, -1).join('/');
const lc = p => norm(p).toLowerCase();
const under = (p, base) => lc(p) === lc(base) || lc(p).indexOf(lc(base) + '/') === 0;

const SSDG = 'south street development docs';
const MARKET_DRIVE = { NYC: W.NYC_ROOT.split('/')[0], NJ: W.NJ_RESALE.split('/')[0], FL: W.FL_RESALE.split('/')[0] };
const NEWER = 1000;   // the newest label / name changes read per field

const isDir = p => { try { return fs.statSync(p).isDirectory(); } catch (e) { return false; } };
const exists = p => { try { fs.lstatSync(p); return true; } catch (e) { return false; } };

async function followFolders(o) {
  const out = { renamed: [], flagged: [] };
  const db = o.db, driveRoot = o.driveRoot;
  const since = o.since ? new Date(o.since) : null;
  if (!since || isNaN(since)) return out;
  const now = o.now ? new Date(o.now) : new Date();

  const ids = new Set();
  for (const field of ['label', 'asana name']) {
    const rows = await db.select('changes', { field }, 'property_id,at,field', { order: 'at.desc', limit: NEWER });
    rows.forEach(r => { if (r && r.property_id && new Date(r.at) > since) ids.add(r.property_id); });
  }
  if (!ids.size) return out;

  const props = await db.select('properties');
  const devs = await db.select('dev_projects');
  const flag = (p, why) => out.flagged.push({ propertyId: p.id, label: p.label, folder: p.drive_folder, why });

  for (const p of props.filter(x => x && ids.has(x.id) && x.asana_gid && x.stage && x.drive_folder)) {
    try {
      const folder = norm(p.drive_folder);
      if (folder.toLowerCase().split('/').indexOf(SSDG) !== -1) { flag(p, 'South Street Development Docs is never touched'); continue; }
      if (!MARKET_DRIVE[p.market] || lc(folder.split('/')[0]) !== lc(MARKET_DRIVE[p.market])) { flag(p, "The folder isn't on this deal's drive"); continue; }
      const spec = wantOf(p, p.asana ? { gid: p.asana_gid, name: p.asana.name, fields: p.asana.fields } : null, devs);
      if (!spec) continue;                                        // a unit of a development: no folder of its own
      if (spec.type === 'build' && !spec.house) continue;         // a single-house build: its folder is the development's
      const w = W.placeFolder(spec);
      if (!w.path) { flag(p, w.why); continue; }
      const have = placeOf(folder), want = last(w.path);
      if (last(have).toLowerCase() === want.toLowerCase()) continue;
      if (dealPaperwork(last(have)) || dealPaperwork(want)) { flag(p, 'Paperwork in the name'); continue; }
      if (lc(parent(have)) !== lc(parent(w.path))) { flag(p, 'The standard wants it in another folder: not moved'); continue; }
      const from = path.join(driveRoot, ...have.split('/')), to = path.join(driveRoot, ...parent(have).split('/'), want);
      if (!isDir(from)) { flag(p, 'The folder is not on the drive'); continue; }
      if (exists(to)) { flag(p, 'A folder named ' + want + ' is already there: not merged'); continue; }
      fs.renameSync(from, to);
      const newHave = parent(have) + '/' + want;
      for (const q of props) {
        if (!q || !q.drive_folder || !under(norm(q.drive_folder), have)) continue;
        const was = q.drive_folder, moved = newHave + norm(was).slice(have.length);
        await db.update('properties', { id: q.id }, { drive_folder: moved });
        q.drive_folder = moved;
        await db.insert('changes', [{ property_id: q.id, field: 'drive_folder', old_value: was, new_value: moved,
          note: "The folder followed its Asana task's new name", source: 'Helper', at: now.toISOString() }]).catch(() => {});
      }
      out.renamed.push({ propertyId: p.id, from: have, to: newHave });
    } catch (e) { flag(p, e.message); }
  }
  return out;
}

/* the runner's job: the last run's time is kept beside the helper's other state */
async function run(o) {
  const cfg = o.cfg || {};
  if (cfg.driveFollowsNames !== true) return { renamed: [], flagged: [] };
  const home = cfg.home || require('./config.js').home();
  const file = path.join(home, 'drive-follow.json');
  const now = o.now ? new Date(o.now) : new Date();
  let since = null;
  try { since = JSON.parse(fs.readFileSync(file, 'utf8')).at || null; } catch (e) { since = null; }
  const r = await followFolders({ db: o.db, driveRoot: o.driveRoot || 'G:\\Shared drives', now, since });
  fs.mkdirSync(home, { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ at: now.toISOString() }));
  return r;
}

module.exports = { followFolders, run };
