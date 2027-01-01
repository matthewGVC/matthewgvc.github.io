/* ============================================================
   DRIVE FOLLOWS A RENAME (stage 3, Task 9): after the backfill, a deal renamed in
   Asana has its Drive folder renamed to match, in place.

     followFolders({ db, driveRoot, now, since }) -> { renamed, flagged }
       Only deals with a `changes` row (field "label" or "asana name") newer than `since`.
       No `since` (a first run) does nothing, so what Matt left unticked on the Sheet is
       never renamed by this job. For each such properties row with an Asana task, a stage
       and a drive_folder: the place folder is drive_folder less a year folder (drive-rules.js freshBase);
       the standard's name for it is where.placeFolder's last segment. When the two differ
       (ignoring case), the folder exists, its parent is the very parent the standard wants
       and <parent>/<want> does not exist, the folder is renamed (fs.renameSync). The row's
       drive_folder (and every other row's under it) follows, and a `changes` row
       (source 'Helper', field 'drive_folder') says so. Its scan.folderRule.want follows, and its Errors lines are checked again.
       Never a move, never a merge: a different building or town, a target that exists,
       paperwork in either name, a new name that isn't safe for a folder, a path that is or really lands (a junction) under
       South Street Development Docs, a path off the
       deal's market drive and a single-house build (its folder is the development's) are left,
       and the ones with something to say are listed in `flagged` (the Errors page's
       "Folder name" line shows them too).
     run({ cfg, db, driveRoot, now }) -> the job the runner calls each minute (off unless
       cfg.driveFollowsNames === true); it keeps the last run's time in <helper home>\drive-follow.json,
       and a `pending` rename there while one is under way (followFolders' o.pending { set, clear }).
   ============================================================ */
'use strict';

const fs = require('fs'), path = require('path');
const W = require('../assets/js/place-folder.js');
const { placeTrouble, realTrouble, MARKET_DRIVE } = require('./drive-guard.js');
const { unsafeSegment } = require('./folder-make.js');
const { wantOf, placeOf } = require('./backfill/check.js');
const RULES = require('../assets/js/drive-rules.js');
const { isDealPaperwork } = require('./backfill/snapshot.js');

const norm = p => String(p == null ? '' : p).replace(/\\/g, '/').replace(/\/+/g, '/').replace(/^\/|\/$/g, '');
const last = p => norm(p).split('/').pop();
const parent = p => norm(p).split('/').slice(0, -1).join('/');
const lc = p => norm(p).toLowerCase();
const under = (p, base) => lc(p) === lc(base) || lc(p).indexOf(lc(base) + '/') === 0;

const OWNER = { properties: 'property_id', pitches: 'pitch_id', dev_projects: 'dev_project_id' };   // as helper/backfill/run.js
const PLACE = { place: [1], bare: [] };
const DEFAULT_ROOT = 'G:\\Shared drives';
const NEWER = 1000;   // the newest label / name changes read per field

const isDir = p => { try { return fs.statSync(p).isDirectory(); } catch (e) { return false; } };
/* a folder of a building that may be another unit: anything not a standard piece, photo or year folder */
const ownFolder = n => RULES.allowedInJob(n) || RULES.isYearFolder(n) || /^docs?$/i.test(n);
const exists = p => { try { fs.lstatSync(p); return true; } catch (e) { return false; } };

/* an error that stops the job until Matt clears the marker */
function stop(why, rows) { const e = new Error(why); e.stopMarker = { rows }; return e; }

/* while files a person added are being filed (file_marks), no folder may change its name under them */
async function filing(db) {
  try { return (await Promise.all(['waiting', 'working'].map(s => db.select('file_marks', { status: s }, 'id', { limit: 1 })))).some(r => r.length); }
  catch (e) { if (e.status === 404) return false; throw e; }
}
/* the scan wrote down at night where the folder should be, by the old name: Errors would say "The folder should be ..." the old one (M32) until the next scan.
   So the rule follows the name too, and this listing's lines are looked at again. It never stops the job: the nightly scan puts the same things right */
async function errorsFollow(db, p, want, props, now) {
  try {
    const row = (await db.select('properties', { id: p.id }))[0];
    if (!row) return;
    Object.assign(p, row);
    if (row.scan && row.scan.folderRule && row.scan.folderRule.want !== want) {
      const scan = Object.assign({}, row.scan, { folderRule: Object.assign({}, row.scan.folderRule, { want }) });
      const r = await db.update('properties', { id: p.id }, { scan }, row.version === undefined ? undefined : { version: row.version });
      Object.assign(p, { scan }, (r && r[0]) || {});
    }
    await require('./match-store.js').storeMatches({ client: db, rows: props, now: now.toISOString(), skip: new Set(props.filter(x => x.id !== p.id).map(x => x.id)) });
  } catch (e) { console.log('drive follow: the Errors line of a renamed folder waits for the nightly scan (' + e.message + ')'); }
}

async function followFolders(o) {
  const out = { renamed: [], flagged: [] };
  const db = o.db, driveRoot = o.driveRoot;
  const since = o.since ? new Date(o.since) : null;
  if (!since || isNaN(since)) return out;
  const now = o.now ? new Date(o.now) : new Date();

  const ids = new Set();
  for (const field of ['label', 'asana name']) {
    const rows = await db.select('changes', { field }, 'property_id,at,field', { order: 'at.desc', limit: NEWER, where: ['at=gt.' + since.toISOString()] });   // only the new ones: this runs each minute
    rows.forEach(r => { if (r && r.property_id && new Date(r.at) > since) ids.add(r.property_id); });
    // the newest 1000 all newer than since: older ones may be unread, so the caller must not move since forward
    if (rows.length >= NEWER && rows[rows.length - 1] && new Date(rows[rows.length - 1].at) > since) out.incomplete = true;
  }
  if (out.incomplete) { out.stopped = { at: now.toISOString(), why: 'More than ' + NEWER + ' changes are newer than the last run, so some may not have been read', rows: [] }; return out; }
  if (!ids.size) return out;
  if (await filing(db)) { out.waiting = true; return out; }   // the caller keeps `since`, so the next run sees the same renames

  const props = await db.select('properties');
  const devs = await db.select('dev_projects');
  const pitches = await db.select('pitches');
  const tables = { properties: props, pitches, dev_projects: devs };
  const flag = (p, why, failed) => out.flagged.push({ propertyId: p.id, label: p.label, folder: p.drive_folder, why, failed: !!failed });

  for (const p of props.filter(x => x && ids.has(x.id) && x.asana_gid && x.stage && x.drive_folder)) {
    try {
      const folder = norm(p.drive_folder);
      const SSDG_SAY = 'South Street Development Docs is never touched';
      if (placeTrouble(folder) === 'ssdg') { flag(p, SSDG_SAY); continue; }
      if (!MARKET_DRIVE[p.market] || lc(folder.split('/')[0]) !== lc(MARKET_DRIVE[p.market])) { flag(p, "The folder isn't on this deal's drive"); continue; }
      const spec = wantOf(p, p.asana ? { gid: p.asana_gid, name: p.asana.name, fields: p.asana.fields } : null, devs);
      if (!spec) continue;                                        // a unit of a development: no folder of its own
      if (spec.type === 'build' && !spec.house) continue;         // a single-house build: its folder is the development's
      const w = W.placeFolder(spec);
      if (!w.path) { flag(p, w.why); continue; }
      const have = placeOf(folder), want = last(w.path);
      if (last(have).toLowerCase() === want.toLowerCase()) {
        // the folder has the name already (the home's other listing was renamed first): only what the scan wrote down is behind
        const wrote = p.scan && p.scan.folderRule && p.scan.folderRule.want;
        if (wrote && lc(have) === lc(w.path) && lc(wrote) !== lc(w.path)) await errorsFollow(db, p, w.path, props, now);
        continue;
      }
      const paper = n => isDealPaperwork(n, { isFolder: true, root: PLACE, level: 1 });
      if (paper(last(have)) || paper(want)) { flag(p, 'Paperwork in the name'); continue; }
      // the word Deal is a place here ("12 Deal Rd"), and paper() above has judged it: the rest is judged as a new folder's name is
      if (unsafeSegment(want.replace(/\bdeals?\b/gi, 'x'))) { flag(p, "The new name can't be used for a folder: not renamed"); continue; }
      if (lc(parent(have)) !== lc(parent(w.path))) { flag(p, 'The standard wants it in another folder: not moved'); continue; }
      const from = path.join(driveRoot, ...have.split('/')), to = path.join(driveRoot, ...parent(have).split('/'), want);
      if (!isDir(from)) { flag(p, 'The folder is not on the drive'); continue; }
      const lands = realTrouble(driveRoot, path.dirname(from)) || realTrouble(driveRoot, from);   // the rename itself happens in the folder above
      if (lands) { flag(p, lands === 'ssdg' ? SSDG_SAY : "The folder isn't on this deal's drive"); continue; }
      if (exists(to)) { flag(p, 'A folder named ' + want + ' is already there: not merged'); continue; }
      // a no-unit NYC place is the building's own folder: only while nothing else lives in it
      if (spec.market === 'NYC' && !W.unitFolder(spec.name)) {
        const others = Object.keys(tables).some(t => tables[t].some(q => q && q !== p && q.drive_folder && under(norm(q.drive_folder), have)));
        let odd = false;
        try { odd = fs.readdirSync(from, { withFileTypes: true }).some(e => e.isDirectory() && !e.name.startsWith('.') && !ownFolder(e.name)); } catch (e) { odd = true; }
        if (others || odd) { flag(p, 'Other places live in this building: not renamed'); continue; }
      }
      const newHave = parent(have) + '/' + want;
      const hits = [];
      Object.keys(tables).forEach(t => tables[t].forEach(q => {
        if (q && q.drive_folder && under(norm(q.drive_folder), have)) hits.push({ t, q, was: q.drive_folder, moved: newHave + norm(q.drive_folder).slice(have.length) });
      }));
      if (await filing(db)) { out.waiting = true; break; }
      // a rename cut off between the folder and its paths must never be guessed at later: say it first
      if (o.pending) await o.pending.set({ have, newHave, rows: hits.map(h => h.t + ' ' + h.q.id + ': ' + h.was + ' -> ' + h.moved) });
      fs.renameSync(from, to);
      const done = [];
      try {
        for (const h of hits) { await db.update(h.t, { id: h.q.id }, { drive_folder: h.moved }); h.q.drive_folder = h.moved; done.push(h); }
      } catch (e) {
        // put every path back, the failing one too (its write may have reached the database before it threw), then the
        // folder; a revert that fails stops the job and the folder keeps the name a stale row points at
        const stale = [];
        for (const h of hits.slice(0, done.length + 1).reverse()) {
          try { await db.update(h.t, { id: h.q.id }, { drive_folder: h.was }); h.q.drive_folder = h.was; }
          catch (e2) { stale.push(h.t + ' ' + h.q.id + (done.indexOf(h) === -1 ? ' (may be ' : ' (now ') + h.moved + ')'); }   // the failing row's write may not have landed
        }
        if (stale.length) throw stop('Could not put paths back after a failed update (' + e.message + '); the folder was left as ' + newHave + ' (it was ' + have + ')', stale);
        try { fs.renameSync(to, from); } catch (e2) { throw stop('The folder could not be renamed back from ' + newHave + ' to ' + have + ' (' + e2.message + ') after a failed update (' + e.message + ')', []); }
        if (o.pending) await o.pending.clear();
        throw new Error('The database update failed, so the folder was put back: ' + e.message);
      }
      if (o.pending) await o.pending.clear();
      for (const h of hits) {
        try {
          await db.insert('changes', [Object.assign({ field: 'drive_folder', old_value: h.was, new_value: h.moved,
            note: "The folder followed its Asana task's new name", source: 'Helper', at: now.toISOString() }, { [OWNER[h.t]]: h.q.id })]);
        } catch (e) { flag(p, 'Renamed, but the changes row for ' + h.t + ' ' + h.q.id + ' was not written: ' + e.message, true); }
      }
      await errorsFollow(db, p, w.path, props, now);
      out.renamed.push({ propertyId: p.id, from: have, to: newHave });
      continue;
    } catch (e) {
      flag(p, e.message, true);
      if (e.stopMarker) { out.stopped = { at: now.toISOString(), why: e.message, rows: e.stopMarker.rows }; break; }
    }
  }
  return out;
}

/* the runner's job. drive-follow.json keeps: at (the last run), flagged (what it left alone), failed
   (every failed deal, kept across runs), `pending` { have, newHave, rows }: written (atomic, merged) just
   before a folder is renamed and cleared once its paths are written, so a run that finds it knows a rename
   was cut off and stops; and `stopped` { at, why, rows }: set when the job cannot clean up by itself. While
   it is set every run does nothing and says why; it is cleared only by hand (helper/README.md). */
async function run(o) {
  const cfg = o.cfg || {};
  if (cfg.driveFollowsNames !== true) return { renamed: [], flagged: [] };
  const home = cfg.home || require('./config.js').home();
  const file = path.join(home, 'drive-follow.json');
  const now = o.now ? new Date(o.now) : new Date();
  // only a missing file means "no state yet"; any other read or parse error could hide a `stopped` marker, so nothing runs
  let state = {};
  try { state = JSON.parse(fs.readFileSync(file, 'utf8')); if (!state || typeof state !== 'object' || Array.isArray(state)) throw new Error('not an object'); }
  catch (e) {
    if (!(e && e.code === 'ENOENT')) return { renamed: [], flagged: [], aborted: "Folder following can't read its state file (" + e.message + '); fix or delete drive-follow.json by hand' };
    state = {};
  }
  const save = next => {
    fs.mkdirSync(home, { recursive: true });
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(next));
    fs.renameSync(tmp, file);
    state = next;
  };
  const stoppedSay = s => 'Folder following is stopped: ' + s.why + (Array.isArray(s.rows) && s.rows.length ? ' (stale: ' + s.rows.join('; ') + ')' : '');
  if (state.stopped) return { renamed: [], flagged: [], aborted: stoppedSay(state.stopped) };
  // a rename that was cut off (the PC stopped between the folder and its paths): stop, and let Matt look
  if (state.pending) {
    const p = state.pending;
    const s = { at: now.toISOString(), why: 'A rename was cut off: ' + p.have + ' -> ' + p.newHave, rows: Array.isArray(p.rows) ? p.rows : [] };
    // the stop marker now carries everything pending said, so pending goes: clearing `stopped` by hand is then enough
    const n = Object.assign({}, state, { stopped: s }); delete n.pending;
    save(n);
    return { renamed: [], flagged: [], aborted: stoppedSay(s) };
  }
  // pending is merged into the file before each rename and cleared once its paths are written
  const pending = {
    set: async p => { save(Object.assign({}, state, { pending: p })); },
    clear: async () => { const n = Object.assign({}, state); delete n.pending; save(n); }
  };
  const r = await followFolders({ db: o.db, driveRoot: o.driveRoot || DEFAULT_ROOT, now, since: state.at || null, pending });
  const failures = r.flagged.filter(x => x.failed);
  const next = Object.assign({}, state, { at: r.stopped || r.waiting ? state.at : now.toISOString(), flagged: r.waiting ? state.flagged : r.flagged,
    failed: (Array.isArray(state.failed) ? state.failed : []).concat(failures).slice(-50) });
  if (r.stopped) { next.stopped = r.stopped; delete next.pending; }   // the stop marker says what was left: one thing to clear by hand
  save(next);
  const bad = r.stopped ? 'Folder following stopped: ' + r.stopped.why : failures.length ? failures.length + ' folder rename(s) failed: ' + failures[0].why : null;
  return bad ? Object.assign({}, r, { aborted: bad }) : r;
}

module.exports = { followFolders, run, DEFAULT_ROOT };
