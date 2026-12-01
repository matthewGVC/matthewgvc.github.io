/* ============================================================
   BACKFILL RUN: Matt's ticked Sheet rows applied, every operation logged, and undo (stage 3, Task 7).
   The only code that changes Drive, Asana or the database for the backfill, and only for rows
   Matt ticked whose check still matches a fresh plan. The one definition of a log line is Task 7's
   "The run log"; helper/backfill/logs.js reads them.

     runRows({ rows, ok, driveRoot, db, call, log, now, priorLogs })
         -> { applied: [rowId], skipped: [{ id, why }], failed: [{ id, why }], notes: { rowId: [text] } }
       rows       a fresh planBackfill's rows (with Matt's overrides); ok = decisions(...).ok,
                  { rowId: check } of the ticked rows (the CLI narrows it for --rows)
       log        line => void, called before (start) and after each operation; fileLog(file) appends
       A done op whose run says more (a comment or change log line that failed, what a merge kept)
       carries it as its line's why and in notes. Rows run D:, then B:, then the rest, each after its `after` row. A row runs only when
       ok[id] === row.check; the first failed op stops that row (row-end failed), the run goes on.
     undo({ logFile, driveRoot, db, call, log }) -> { undone, failed: [{ row, op, why }], notes: [{ row, op, why }], rows: [rowId] }
       every done line of that one log, newest first, each line written with undoes: <log file name>,
       then a row-end `undone` for each row the log touched. Undo files (beside it, or beside log.file)
       that already name it in `undoes` are read first: a line they put back is skipped, a line that failed
       there is tried again (so a partly failed undo is simply run again); a log with nothing left is
       refused: it throws, nothing is done. retried: true when an earlier undo was found.
     A merge logs a merge-child `start` line before each child's move; an rmdir-if-empty left standing
     says why ("Marketing kept: it holds paperwork", else "Marketing kept: <n> things left in it");
     a database update that matched no row fails ("The stored row is gone").
     fileLog(file) -> line => void (appendFileSync, one JSON line each, so a stop keeps what was done)

   Drive (paths relative to G:\Shared drives): rename / move (one shared drive, never SSDG, `to` free,
   a case-only rename through <name>.gvc-tmp, paperwork judged on the folder's own name with the place
   exemption, and on everything inside it for deep: true), mkdir (parent must exist; EEXIST is
   "Already there"), merge (each child moved unless junk, paperwork, holding paperwork anywhere
   inside, or a name the target has; the emptied source removed with rmdirSync), rmdir-if-empty.
   Nothing here removes, moves, renames or overwrites a file on its own, or opens one.
   Database: db-folder and db-paths through the helper's client (select, update, insert, rpc
   backfill_set_document, migration 0027), each with a `changes` row (user_id defaults to the
   signed-in helper). Asana: helper/asana-backfill.js only.
   ============================================================ */
'use strict';

const fs = require('fs'), path = require('path');
const RULES = require('../../assets/js/drive-rules.js');
const S = require('./snapshot.js');
const L = require('./logs.js');
const { P } = require('./plan-tree.js');
const AB = require('../asana-backfill.js');

const TMP = '.gvc-tmp';
const CHANGED = 'Changed since the run';
const DRIVE_OPS = ['rename', 'move', 'mkdir', 'merge', 'rmdir-if-empty'];
const REVERSIBLE = ['merge-rmdir', 'merge-child', 'rename', 'move', 'rmdir-if-empty', 'mkdir', 'db-folder', 'db-paths',
  'asana-name', 'asana-field', 'asana-project-address'];
const OWNER = { properties: 'property_id', pitches: 'pitch_id', dev_projects: 'dev_project_id' };

/* every line's `at` is later than the one before, so lines sort the way they were written */
let lastAt = 0;
function stamp(now) {
  let t = +(typeof now === 'function' ? new Date(now()) : now ? new Date(now) : new Date());
  if (!(t > lastAt)) t = lastAt + 1;
  lastAt = t;
  return new Date(t).toISOString();
}

function fileLog(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const f = line => fs.appendFileSync(file, JSON.stringify(line) + '\n');
  f.file = file;
  return f;
}

/* ---------------- the drive, as it is ---------------- */

function driveOf(driveRoot) {
  const abs = rel => path.join(driveRoot, ...P.norm(rel).split('/').filter(Boolean));
  /* the real names along a path (an exact name first, else ignoring case), or null */
  function real(rel) {
    const out = [];
    let cur = driveRoot;
    for (const seg of P.norm(rel).split('/').filter(Boolean)) {
      let names;
      try { names = fs.readdirSync(cur); } catch (e) { return null; }
      const hit = names.find(n => n === seg) || names.find(n => n.toLowerCase() === seg.toLowerCase());
      if (!hit) return null;
      out.push(hit); cur = path.join(cur, hit);
    }
    return out;
  }
  const exists = rel => real(rel) !== null;
  /* moved from `from` to `to`: the new one there and the old one gone; a case-only change
     counts when the real names now read as `to` where the two differ */
  function moved(from, to) {
    if (P.lc(from) !== P.lc(to)) return exists(to) && !exists(from);
    const r = real(to);
    if (!r) return false;
    const f = P.norm(from).split('/'), t = P.norm(to).split('/');
    return t.every((seg, i) => seg === f[i] || r[i] === seg);
  }
  const isDir = rel => { try { return fs.statSync(abs(rel)).isDirectory(); } catch (e) { return false; } };
  return { abs, real, exists, moved, isDir };
}

/* the snapshot root a path is under, and its level (1 = a child of the root) */
function rootOf(rel) {
  const r = S.ROOTS.find(x => P.under(rel, x.path));
  if (!r) return { root: null, level: 0 };
  return { root: r, level: P.norm(rel).split('/').length - r.path.split('/').length };
}
const ownPaper = (rel, isFolder) => { const w = rootOf(rel); return S.isDealPaperwork(P.last(rel), { isFolder, root: w.root, level: w.level }); };
/* a paperwork file or folder anywhere inside (an unreadable folder counts: it stays) */
function deepPaper(absDir) {
  let entries;
  try { entries = fs.readdirSync(absDir, { withFileTypes: true }); } catch (e) { return true; }
  for (const e of entries) {
    if (e.isDirectory()) { if (S.dealPaperwork(e.name) || deepPaper(path.join(absDir, e.name))) return true; }
    else if (!RULES.isJunk(e.name) && S.dealPaperwork(e.name)) return true;
  }
  return false;
}

/* ---------------- the run ---------------- */

const rank = id => /^D:/.test(id) ? 0 : /^B:/.test(id) ? 1 : 2;
function ordered(rows) {
  const list = rows.map((r, i) => [r, i]).sort((a, b) => rank(a[0].id) - rank(b[0].id) || a[1] - b[1]).map(x => x[0]);
  const byId = new Map(list.map(r => [r.id, r])), seen = new Set(), out = [];
  const visit = (r, trail) => {
    if (seen.has(r.id) || trail.has(r.id)) return;
    trail.add(r.id);
    if (r.after && byId.has(r.after)) visit(byId.get(r.after), trail);
    seen.add(r.id); out.push(r);
  };
  list.forEach(r => visit(r, new Set()));
  return out;
}

const URLISH = /^[a-z][a-z0-9+.-]*:/i;
const pathish = s => typeof s === 'string' && s.indexOf('/') !== -1 && !URLISH.test(s) && s[0] !== '/' && s.length < 500;
function mapDeep(v, fn) {
  if (typeof v === 'string') return fn(v);
  if (Array.isArray(v)) return v.map(x => mapDeep(x, fn));
  if (v && typeof v === 'object') { const o = {}; Object.keys(v).forEach(k => { o[k] = mapDeep(v[k], fn); }); return o; }
  return v;
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

async function runRows(o) {
  const rows = (o.rows || []).filter(Boolean), ok = o.ok || {}, log = o.log, db = o.db, call = o.call;
  const prior = o.priorLogs || [];
  const D = driveOf(o.driveRoot);
  const out = { applied: [], skipped: [], failed: [], notes: {} };
  const byId = new Map(rows.map(r => [r.id, r]));
  const tried = new Map();                 // row id -> true (applied this run) | false
  const runKept = [];                      // this run's kept lines
  const priorKept = prior.filter(l => l && l.op === 'kept');
  const told = new Set();                  // tasks given their fields story this run
  const named = new Set();                 // tasks given their rename story this run
  const at = () => stamp(o.now);
  const write = line => log(Object.assign({ at: at() }, line));

  Object.keys(ok).forEach(id => { if (!byId.has(id)) out.skipped.push({ id, why: 'Already applied' }); });

  for (const row of ordered(rows)) {
    const skip = why => out.skipped.push({ id: row.id, why });
    if (!row.ops || !row.ops.length) { skip(row.questions && row.questions.length ? 'Only a question: nothing to run' : 'Already applied'); continue; }
    if (!Object.prototype.hasOwnProperty.call(ok, row.id)) { skip('Not ticked'); continue; }
    tried.set(row.id, false);
    if (ok[row.id] !== row.check) { skip('Changed since the Sheet; run plan again'); continue; }
    if (row.after) {
      const a = row.after, ar = byId.get(a);
      const fine = tried.has(a) ? tried.get(a) === true : ar ? !!(ar.ops && ar.ops.length) && L.rowStatus(prior, a) === 'done' : true;
      if (!fine) { skip('Waits for row ' + a + ", which wasn't applied"); continue; }
    }

    // the merges whose kept children can explain a missing path in this row
    const merges = row.ops.filter(x => x.op === 'merge').map(x => ({ from: x.from, to: x.to }));
    if (row.after) {
      const ar = byId.get(row.after);
      (ar ? ar.ops.filter(x => x.op === 'merge') : prior.filter(l => l.row === row.after && l.op === 'merge' && l.from && l.to))
        .forEach(x => merges.push({ from: x.from, to: x.to }));
    }
    const notes = [];
    let opNotes = [];   // what the op being run says beyond its result: goes on its own log line too
    const note = s => { if (!s) return; if (notes.indexOf(s) === -1) notes.push(s); if (opNotes.indexOf(s) === -1) opNotes.push(s); };

    const kept = (op, from, to, why) => {
      const line = { row: row.id, op: 'kept', state: 'skipped', from, to, why };
      write(line); runKept.push(line);
      const what = P.last(from) + ' kept: ' + (why === 'clash' ? P.last(P.parent(to || '')) + ' already holds one' : 'it holds paperwork');
      note(what);
      return { state: 'skipped', why: what };
    };
    /* a path missing because a merge kept its top child in the source: { why } or null */
    const keptByMerge = rel => {
      for (const m of merges) {
        if (!P.under(rel, m.to)) continue;
        const alt = P.rebase(rel, m.to, m.from);
        if (!D.exists(alt)) continue;
        const line = runKept.concat(priorKept).find(k => k.from && P.under(alt, k.from) && P.under(k.from, m.from));
        if (line) return { why: line.why };
        const top = P.norm(alt).slice(P.norm(m.from).length + 1).split('/')[0];
        return { why: D.exists(P.join(m.to, top)) ? 'clash' : 'paperwork' };
      }
      return null;
    };
    const ssdg = (...ps) => ps.some(p => p && P.drive(p) === P.SSDG);

    async function drive(op) {
      if (op.op === 'mkdir') {
        if (ssdg(op.path)) return { state: 'failed', why: 'In SSDG: read-only' };
        if (!D.exists(P.parent(op.path))) return { state: 'failed', why: 'No folder ' + P.parent(op.path) };
        try { fs.mkdirSync(D.abs(op.path), { recursive: false }); }
        catch (e) { if (e.code === 'EEXIST') return { state: 'skipped', why: 'Already there' }; return { state: 'failed', why: e.message }; }
        return { state: 'done' };
      }
      if (op.op === 'rmdir-if-empty') {
        if (ssdg(op.path)) return { state: 'failed', why: 'In SSDG: read-only' };
        if (!D.exists(op.path)) {
          const k = keptByMerge(op.path);
          if (k) return kept(op, op.path, null, k.why);
          return { state: 'skipped', why: 'Already gone' };
        }
        let left;
        try { left = fs.readdirSync(D.abs(op.path), { withFileTypes: true }); } catch (e) { return { state: 'failed', why: e.message }; }
        if (left.length) {
          const w = rootOf(op.path);
          const paper = left.some(e => S.isDealPaperwork(e.name, { isFolder: e.isDirectory(), root: w.root, level: w.level + 1 }) ||
            (e.isDirectory() && deepPaper(path.join(D.abs(op.path), e.name))));
          return { state: 'skipped', why: P.last(op.path) + ' kept: ' + (paper ? 'it holds paperwork' : left.length + ' thing' + (left.length === 1 ? '' : 's') + ' left in it') };
        }
        try { fs.rmdirSync(D.abs(op.path)); } catch (e) { return { state: 'failed', why: e.message }; }
        return { state: 'done' };
      }
      // rename, move, merge
      const from = P.norm(op.from), to = P.norm(op.to);
      if (P.drive(from) !== P.drive(to)) return { state: 'failed', why: 'Another shared drive: ' + to };
      if (ssdg(from, to)) return { state: 'failed', why: 'In SSDG: read-only' };
      if (!D.exists(from)) {
        const k = keptByMerge(from);
        if (k) return kept(op, from, to, k.why);
        return { state: 'failed', why: from + " isn't there" };
      }
      if (!D.isDir(from)) return { state: 'failed', why: from + ' is not a folder' };
      if (ownPaper(from, true)) return kept(op, from, to, 'paperwork');

      if (op.op === 'merge') {
        if (!D.exists(to) || !D.isDir(to)) return { state: 'failed', why: 'No folder ' + to };
        const w = rootOf(from);
        let entries;
        try { entries = fs.readdirSync(D.abs(from), { withFileTypes: true }).sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0); }
        catch (e) { return { state: 'failed', why: e.message }; }
        const have = new Set(fs.readdirSync(D.abs(to)).map(n => n.toLowerCase()));
        const said = [];
        for (const e of entries) {
          if (e.name.startsWith('.') || (!e.isDirectory() && RULES.isJunk(e.name))) continue;   // junk stays
          const kid = P.join(from, e.name), dest = P.join(to, e.name);
          const dir = e.isDirectory();
          if (S.isDealPaperwork(e.name, { isFolder: dir, root: w.root, level: w.level + 1 }) || (dir && deepPaper(D.abs(kid)))) { said.push(kept(op, kid, dest, 'paperwork').why); continue; }
          if (have.has(e.name.toLowerCase())) { said.push(kept(op, kid, dest, 'clash').why); continue; }
          // a name Drive synced into the target meanwhile is never overwritten
          if (fs.existsSync(D.abs(dest))) { have.add(e.name.toLowerCase()); said.push(kept(op, kid, dest, 'clash').why); continue; }
          write({ row: row.id, op: 'merge-child', state: 'start', from: kid, to: dest });
          try { fs.renameSync(D.abs(kid), D.abs(dest)); }
          catch (err) { write({ row: row.id, op: 'merge-child', state: 'failed', from: kid, to: dest, why: err.message }); return { state: 'failed', why: 'Moving ' + e.name + ': ' + err.message }; }
          have.add(e.name.toLowerCase());
          write({ row: row.id, op: 'merge-child', state: 'done', from: kid, to: dest });
        }
        let left = [];
        try { left = fs.readdirSync(D.abs(from)); } catch (e) { /* gone */ }
        if (!left.length) {
          try { fs.rmdirSync(D.abs(from)); write({ row: row.id, op: 'merge-rmdir', state: 'done', path: from }); }
          catch (e) { said.push(P.last(from) + ' stays: ' + e.message); }
        }
        return { state: 'done', why: said.length ? said.join('; ') : undefined };
      }

      const caseOnly = P.lc(from) === P.lc(to);
      if (caseOnly) { const r = D.real(from); if (r && r[r.length - 1] === P.last(to)) return { state: 'skipped', why: 'Already named ' + P.last(to) }; }
      else if (D.exists(to)) return { state: 'failed', why: P.last(to) + ' is already there: ' + to };
      if (!D.exists(P.parent(to))) return { state: 'failed', why: 'No folder ' + P.parent(to) };
      if (op.deep && deepPaper(D.abs(from))) return kept(op, from, to, 'paperwork');
      try {
        if (caseOnly) {
          const tmp = from + TMP;
          if (D.exists(tmp)) return { state: 'failed', why: P.last(tmp) + ' is already there' };
          fs.renameSync(D.abs(from), D.abs(tmp));
          try { fs.renameSync(D.abs(tmp), D.abs(to)); }
          catch (e) {
            try { fs.renameSync(D.abs(tmp), D.abs(from)); }
            catch (e2) { throw new Error(e.message + '; the folder is left as ' + P.last(tmp) + ': rename it back to ' + P.last(from) + ' by hand'); }
            throw e;
          }
        } else fs.renameSync(D.abs(from), D.abs(to));
      } catch (e) { return { state: 'failed', why: e.message }; }
      return { state: 'done' };
    }

    async function change(table, id, field, oldValue, newValue) {
      try {
        await db.insert('changes', [{ [OWNER[table] || 'property_id']: id, field, old_value: oldValue, new_value: newValue,
          note: 'Backfill (review Sheet row ' + row.id + ')', source: 'Helper' }]);
      } catch (e) { note('Row ' + row.id + ': the change log line (' + field + ') could not be added: ' + e.message); }
    }

    async function dbFolder(op) {
      const got = await db.select(op.table, { id: op.id }, 'id,drive_folder');
      if (!got || !got.length) return { state: 'failed', why: 'The record is gone' };
      const stored = got[0].drive_folder;
      if (P.norm(stored) === P.norm(op.to)) return { state: 'skipped', why: 'Already there' };
      if (P.lc(stored) !== P.lc(op.from)) return { state: 'failed', why: 'The stored folder changed' };
      if (op.repoint) { if (!D.exists(op.to)) return { state: 'failed', why: 'No folder ' + op.to }; }
      else if (!D.moved(op.from, op.to)) return { state: 'skipped', why: "The folder didn't move" };
      await updated(db, op.table, { id: op.id }, { drive_folder: op.to });
      await change(op.table, op.id, 'drive_folder', stored, op.to);
      return { state: 'done', before: { table: op.table, id: op.id, drive_folder: stored }, after: { drive_folder: op.to } };
    }

    async function dbPaths(op) {
      const pid = op.propertyId, job = op.jobFolder, map = op.map || [];
      const olds = [], news = [];
      const fn = s => {
        if (!pathish(s)) return s;
        const e = map.find(m => s.toLowerCase().startsWith(String(m[0]).toLowerCase()));
        if (!e) return s;
        const ns = e[1] + s.slice(e[0].length);
        if (ns === s || !D.moved(P.join(job, s), P.join(job, ns))) return s;
        if (olds.indexOf(s) === -1) { olds.push(s); news.push(ns); }
        return ns;
      };
      const before = {}, after = {}, writes = [];
      const put = (table, key, field, oldV, newV) => {
        ((before[table] = before[table] || {})[key] = before[table][key] || {})[field] = oldV;
        ((after[table] = after[table] || {})[key] = after[table][key] || {})[field] = newV;
      };
      const prop = (await db.select('properties', { id: pid }, 'id,photo_hero,photo_order'))[0];
      if (prop) ['photo_hero', 'photo_order'].forEach(f => { const n = mapDeep(prop[f], fn); if (!same(n, prop[f])) put('properties', pid, f, prop[f], n); });
      (await db.select('documents', { property_id: pid }, 'property_id,tool,output,outputs,built_from,state') || []).forEach(d => {
        ['output', 'outputs', 'built_from', 'state'].forEach(f => { const n = mapDeep(d[f], fn); if (!same(n, d[f])) put('documents', pid + '|' + d.tool, f, d[f], n); });
      });
      (await db.select('piece_requests', { property_id: pid }, 'id,result') || []).forEach(r => { const n = mapDeep(r.result, fn); if (!same(n, r.result)) put('piece_requests', r.id, 'result', r.result, n); });
      (await db.select('floorplans', { property_id: pid }, 'id,geometry_path') || []).forEach(r => { const n = mapDeep(r.geometry_path, fn); if (!same(n, r.geometry_path)) put('floorplans', r.id, 'geometry_path', r.geometry_path, n); });
      if (!Object.keys(after).length) return { state: 'skipped', why: 'No stored path moved' };
      const done = [];
      try {
        for (const w of setters(after)) { await w.set(db); done.push(w); }
      } catch (e) {
        let back = '';
        for (const w of setters(before).filter(b => done.some(d => d.key === b.key)).reverse()) {
          try { await w.set(db); } catch (e2) { back = '; putting back what was written failed too: ' + e2.message; }
        }
        return { state: 'failed', why: e.message + back };
      }
      await change('properties', pid, 'stored paths', olds, news);
      return { state: 'done', before, after };
    }

    async function asana(op, i) {
      // each comment at most once per task per run: the rename's here, the fields' after the row's last field op
      const r = await AB.applyAsana(op, { call, story: op.op === 'asana-field' ? false : op.op === 'asana-name' ? !named.has(String(op.gid)) : undefined });
      if (op.op === 'asana-name' && r.done) named.add(String(op.gid));
      if (op.op === 'asana-field') {
        if (r.done) (row._filled = row._filled || {})[op.gid] = (row._filled[op.gid] || []).concat([r.filled]);
        const lastField = row.ops.map((x, j) => x.op === 'asana-field' && x.gid === op.gid ? j : -1).reduce((a, b) => Math.max(a, b), -1);
        const filled = (row._filled || {})[op.gid];
        if (i === lastField && filled && filled.length && !told.has(op.gid)) {
          told.add(op.gid);
          try { await AB.fieldStory(call, op.gid, filled); } catch (e) { note('The comment could not be added: ' + e.message); }
        }
      }
      if (r.why && r.done) note(r.why);
      if (r.failed) return { state: 'failed', why: r.why };   // the name changed in Asana: the row stops before any Drive op
      return r.done ? { state: 'done', before: r.before, after: r.after } : { state: 'skipped', why: r.why };
    }

    let failedWhy = null;
    for (let i = 0; i < row.ops.length; i++) {
      const op = row.ops[i];
      opNotes = [];
      const where = op.path ? { path: op.path } : DRIVE_OPS.indexOf(op.op) !== -1 ? { from: op.from, to: op.to } : {};
      write(Object.assign({ row: row.id, op: op.op, state: 'start' }, where));
      let r;
      try {
        if (DRIVE_OPS.indexOf(op.op) !== -1) r = await drive(op);
        else if (op.op === 'db-folder') r = await dbFolder(op);
        else if (op.op === 'db-paths') r = await dbPaths(op);
        else if (/^asana-/.test(op.op)) r = await asana(op, i);
        else r = { state: 'failed', why: 'Not an operation the run knows: ' + op.op };
      } catch (e) { r = { state: 'failed', why: String((e && e.message) || e).slice(0, 300) }; }
      const line = Object.assign({ row: row.id, op: op.op, state: r.state }, where);
      const whys = [r.why].concat(opNotes.filter(s => !(r.why && String(r.why).indexOf(s) !== -1))).filter(Boolean);
      if (whys.length) line.why = whys.join('; ');
      if (r.before !== undefined) line.before = r.before;
      if (r.after !== undefined) line.after = r.after;
      write(line);
      if (r.state === 'failed') { failedWhy = r.why; break; }
    }
    delete row._filled;
    if (notes.length) out.notes[row.id] = notes;
    if (failedWhy) {
      write({ row: row.id, op: 'row-end', state: 'failed', why: failedWhy });
      out.failed.push({ id: row.id, why: failedWhy });
    } else {
      write({ row: row.id, op: 'row-end', state: 'done' });
      tried.set(row.id, true);
      out.applied.push(row.id);
    }
  }
  return out;
}

/* an update that matched no row failed: the row it was for is gone */
async function updated(db, table, match, patch) {
  const got = await db.update(table, match, patch);
  if (Array.isArray(got) && !got.length) throw new Error('The stored row is gone');
  return got;
}

/* the writes that set db-paths' values (after on the way in, before on the way back) */
function setters(vals) {
  const out = [];
  Object.keys(vals.properties || {}).forEach(id => out.push({ key: 'p|' + id, set: db => updated(db, 'properties', { id }, vals.properties[id]) }));
  Object.keys(vals.documents || {}).forEach(k => {
    const i = k.lastIndexOf('|'), pid = k.slice(0, i), tool = k.slice(i + 1), v = vals.documents[k];
    const arg = f => v[f] === undefined ? null : v[f];
    out.push({ key: 'd|' + k, set: db => db.rpc('backfill_set_document', { p_property: pid, p_tool: tool, p_output: arg('output'), p_outputs: arg('outputs'),
      p_built_from: arg('built_from'), p_state: arg('state') }) });
  });
  Object.keys(vals.piece_requests || {}).forEach(id => out.push({ key: 'r|' + id, set: db => updated(db, 'piece_requests', { id }, vals.piece_requests[id]) }));
  Object.keys(vals.floorplans || {}).forEach(id => out.push({ key: 'f|' + id, set: db => updated(db, 'floorplans', { id }, vals.floorplans[id]) }));
  return out;
}

/* ---------------- undo ---------------- */

async function liveOf(db, after) {
  const live = {};
  for (const id of Object.keys(after.properties || {})) {
    const r = (await db.select('properties', { id }, 'id,photo_hero,photo_order'))[0] || {};
    live['properties|' + id] = r;
  }
  for (const k of Object.keys(after.documents || {})) {
    const i = k.lastIndexOf('|'), pid = k.slice(0, i), tool = k.slice(i + 1);
    const r = (await db.select('documents', { property_id: pid, tool }, 'property_id,tool,output,outputs,built_from,state'))[0] || {};
    live['documents|' + k] = r;
  }
  for (const id of Object.keys(after.piece_requests || {})) live['piece_requests|' + id] = (await db.select('piece_requests', { id }, 'id,result'))[0] || {};
  for (const id of Object.keys(after.floorplans || {})) live['floorplans|' + id] = (await db.select('floorplans', { id }, 'id,geometry_path'))[0] || {};
  return live;
}

async function undo(o) {
  const file = o.logFile, name = path.basename(file), log = o.log, db = o.db, call = o.call;
  // an earlier undo of this log (any undo file beside the log, or where this one goes, naming it): its lines that were
  // put back are never done twice; the ones that failed are tried again, so a partly failed undo can simply be run again
  const dirs = [path.dirname(file)].concat(log && log.file ? [path.dirname(log.file)] : []).filter((d, i, a) => a.indexOf(d) === i);
  const putBack = new Set(), earlier = [];
  const keyOf = (row, op, where) => [row, op, where.path || '', where.from || '', where.to || ''].join('|');
  for (const dir of dirs) {
    let names = [];
    try { names = fs.readdirSync(dir).filter(n => /^backfill-undo-.*\.jsonl$/.test(n)); } catch (e) { /* no folder */ }
    for (const n of names) {
      const full = path.join(dir, n);
      if (log && log.file && path.resolve(full) === path.resolve(log.file)) continue;
      let text = '';
      try { text = fs.readFileSync(full, 'utf8'); } catch (e) { continue; }
      let named = false;
      text.split(/\r?\n/).forEach(l => {
        if (!l.trim()) return;
        let u; try { u = JSON.parse(l); } catch (e) { return; }
        if (u.undoes !== name) return;
        named = true;
        if (u.state === 'done' && u.op !== 'row-end') putBack.add(keyOf(u.row, u.op, { path: u.path, from: u.from, to: u.to }));
      });
      if (named && earlier.indexOf(n) === -1) earlier.push(n);
    }
  }
  const D = driveOf(o.driveRoot);
  const lines = [];
  fs.readFileSync(file, 'utf8').split(/\r?\n/).forEach(l => { if (!l.trim()) return; try { lines.push(JSON.parse(l)); } catch (e) { /* torn */ } });
  const rowsTouched = [];
  lines.forEach(l => { if (l.state === 'done' && l.row && rowsTouched.indexOf(l.row) === -1) rowsTouched.push(l.row); });
  const whereOf = l => l.path ? { path: l.path } : l.from || l.to ? { from: l.to, to: l.from } : {};
  const todo = lines.map((l, i) => [l, i]).filter(x => x[0].state === 'done' && REVERSIBLE.indexOf(x[0].op) !== -1 && !putBack.has(keyOf(x[0].row, x[0].op, whereOf(x[0]))))
    .sort((a, b) => String(b[0].at) < String(a[0].at) ? -1 : String(b[0].at) > String(a[0].at) ? 1 : b[1] - a[1]).map(x => x[0]);
  if (earlier.length && !todo.length) throw new Error(name + ' was undone already (' + earlier.join(', ') + '): nothing done');
  const out = { undone: 0, failed: [], notes: [], rows: rowsTouched, retried: earlier.length > 0 };
  const write = line => log(Object.assign({ at: stamp(o.now) }, line, { undoes: name }));
  const ssdg = (...ps) => ps.some(p => p && P.drive(p) === P.SSDG);

  /* the value is back; a change log line that can't be added is said on the undo line, never dropped */
  async function changeBack(rows, rowId) {
    try { await db.insert('changes', rows); return null; }
    catch (e) { return 'Row ' + rowId + ': the change log line could not be added: ' + e.message; }
  }

  async function back(l) {
    if (l.op === 'merge-rmdir' || l.op === 'rmdir-if-empty') {
      if (ssdg(l.path)) throw new Error('In SSDG: read-only');
      try { fs.mkdirSync(D.abs(l.path), { recursive: false }); } catch (e) { if (e.code === 'EEXIST') return 'Already there'; throw e; }
      return null;
    }
    if (l.op === 'mkdir') {
      if (!D.exists(l.path)) return 'Already gone';
      if (fs.readdirSync(D.abs(l.path)).length) throw new Error('Not empty: left as it is');
      fs.rmdirSync(D.abs(l.path));
      return null;
    }
    if (l.op === 'rename' || l.op === 'move' || l.op === 'merge-child') {
      const from = P.norm(l.from), to = P.norm(l.to);
      if (ssdg(from, to)) throw new Error('In SSDG: read-only');
      if (!D.exists(to)) throw new Error(to + " isn't there");
      if (P.lc(from) === P.lc(to)) {
        const tmp = to + TMP;
        if (D.exists(tmp)) throw new Error(P.last(tmp) + ' is already there');
        fs.renameSync(D.abs(to), D.abs(tmp));
        try { fs.renameSync(D.abs(tmp), D.abs(from)); } catch (e) { try { fs.renameSync(D.abs(tmp), D.abs(to)); } catch (e2) { /* */ } throw e; }
        return null;
      }
      if (D.exists(from)) throw new Error(P.last(from) + ' is already there again: nothing overwritten');
      if (!D.exists(P.parent(from))) throw new Error('No folder ' + P.parent(from));
      fs.renameSync(D.abs(to), D.abs(from));
      return null;
    }
    if (l.op === 'db-folder') {
      const b = l.before || {}, a = l.after || {};
      const got = (await db.select(b.table, { id: b.id }, 'id,drive_folder'))[0];
      if (!got || P.norm(got.drive_folder) !== P.norm(a.drive_folder)) throw new Error(CHANGED);
      await updated(db, b.table, { id: b.id }, { drive_folder: b.drive_folder });
      return changeBack([{ [OWNER[b.table] || 'property_id']: b.id, field: 'drive_folder', old_value: a.drive_folder, new_value: b.drive_folder,
        note: 'Backfill undone (review Sheet row ' + l.row + ')', source: 'Helper' }], l.row);
    }
    if (l.op === 'db-paths') {
      const a = l.after || {}, b = l.before || {};
      const live = await liveOf(db, a);
      for (const table of Object.keys(a)) for (const key of Object.keys(a[table])) for (const f of Object.keys(a[table][key])) {
        if (!same((live[table + '|' + key] || {})[f], a[table][key][f])) throw new Error(CHANGED);
      }
      for (const w of setters(b)) await w.set(db);
      const pid = Object.keys(a.properties || {})[0] || (Object.keys(a.documents || {})[0] || '').split('|')[0] || null;
      return pid ? changeBack([{ property_id: pid, field: 'stored paths', note: 'Backfill undone (review Sheet row ' + l.row + ')', source: 'Helper' }], l.row) : null;
    }
    if (/^asana-/.test(l.op)) {
      const b = l.before || {};
      await AB.undoAsana({ op: l.op, gid: b.gid, field: b.field, projectGid: b.projectGid }, b, { call, after: l.after });
      return null;
    }
    return null;
  }

  for (const l of todo) {
    const where = whereOf(l);
    try {
      const why = await back(l);
      write(Object.assign({ row: l.row, op: l.op, state: 'done' }, where, why ? { why } : {}));
      out.undone++;
      if (why) out.notes.push({ row: l.row, op: l.op, why });
    } catch (e) {
      const why = String((e && e.message) || e).slice(0, 300);
      write(Object.assign({ row: l.row, op: l.op, state: 'failed', why }, where));
      out.failed.push({ row: l.row, op: l.op, why });
    }
  }
  rowsTouched.forEach(id => {
    const n = out.failed.filter(f => f.row === id).length;
    write({ row: id, op: 'row-end', state: 'undone', why: n ? 'Undone, but ' + n + ' line' + (n === 1 ? '' : 's') + ' could not be' : 'Undone' });
  });
  return out;
}

module.exports = { runRows, undo, fileLog, stamp, ordered };
