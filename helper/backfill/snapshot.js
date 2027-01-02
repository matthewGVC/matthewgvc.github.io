/* ============================================================
   BACKFILL SNAPSHOT: the "before" picture of the drives' job folders (stage 3).

   Read-only. Only readdirSync, and the folder's Drive id stream through
   helper/drive-link.js. A file is never opened, written, moved or renamed;
   a file's name is never kept (only paperwork files are, so the run can see
   them and leave them alone).

     snapshot({ driveRoot, roots, depth }) -> { at, roots: { [root]: node } }
       roots  the ROOTS entries to read (default all); a plain string picks the
              ROOTS entry of that path. depth, when given, replaces every depth.
       node   { name, id, files, dirs: [node], paperwork?: true, more?: true }
         id     the Drive id (last segment of driveLink(abs, true)) or null
         files  the count of non-junk, non-paperwork files directly inside
         dirs   the subfolders, plus loose paperwork files as
                { name, id: null, paperwork: true, file: true }
       A paperwork node is { name, id, paperwork: true }: never opened, no
       files, no dirs. A folder below the root's depth is { name, id, more: true }.
       An unreadable folder carries error: '<code>' (EPERM...); a missing root also missing: true.
       A node at level <= depth is opened (level 1 = a child of the root), so
       NYC depth 5 sees building/unit/2026 Sale/Photos/Edited and counts its files.
     byId(snap)         Map(id -> 'root/.../path'), nodes with an id only
     at(snap, relPath)  the node at 'root/.../path', or null
     lister(snap)       { list(path) -> Promise<[{kind, name}]> }, the shape
                        GVC_LINK.suggest takes (helper/scan.js driveLister): answers
                        from the snapshot, rejects 'Not on Drive' for an unknown path.
                        An unopened (paperwork or more) folder lists as empty.

   dealPaperwork(name)  GVC_DRIVE_RULES.isPaperwork(name), or a name starting
                        "Closed", or ending ".max". Applies at every depth.
   isDealPaperwork(name, { isFolder, root, level })
                        dealPaperwork with the place exemption (Global Constraints):
                        a FOLDER (never a file) is NOT paperwork when
                          - level is one of the root's place levels and its street
                            reads as a place ("510 Deal Lake Drive, 5J", "12 Deal Rd"), or
                          - level is one of the root's bare levels (a town directly under
                            1. Resale, a development directly under New Development) and it
                            has no digit, is not paperwork once the word deal/deals is removed,
                            and is only "Deal" or "Deal" plus a place word ("Deal Lake"):
                            "Deals 2024", "Deal Files", "Documents", "Closed" stay paperwork
                            (live NJ towns hold two "Documents").
                        root is a ROOTS path or entry; the place test is stricter than the plan on purpose; level is 1 for a child of the root.
                        A loose file is always judged by dealPaperwork alone.

   CLI: node helper/backfill/snapshot.js [--out <dir>]
        writes <dir>/drive-snapshot-<date>-<time>.json, local time (default: the main checkout's exports\).
        `backfill.js plan` saves its own snapshot the same way, so this CLI is only for a snapshot on its own.
   ============================================================ */
'use strict';

const fs = require('fs'), path = require('path');
const RULES = require('../../assets/js/drive-rules.js');
const ADDR = require('../../assets/js/address-aliases.js');
const { driveLink } = require('../drive-link.js');

const DRIVE_ROOT = 'G:\\Shared drives';
const { MAIN_EXPORTS } = require('../config.js');   // the main checkout's exports, even from a worktree

/* place: levels whose folders are places (the address test); bare: levels whose folders are towns or developments */
const ROOTS = [
  { path: 'GVC - New York/Building Information', depth: 5, place: [1], bare: [] },
  { path: 'GVC - New Jersey/1. Residential Sales/1. Resale', depth: 5, place: [2], bare: [1] },
  { path: 'GVC - New Jersey/Rentals', depth: 3, place: [1], bare: [] },
  { path: 'GVC - New Jersey/New Development', depth: 4, place: [1, 2], bare: [1] },
  { path: 'GVC - Florida/Resale', depth: 3, place: [1], bare: [] },
  { path: 'GVC - Florida/New Development', depth: 3, place: [1, 2], bare: [1] }
];

const trim = s => String(s == null ? '' : s).trim();
const dealPaperwork = name => RULES.isPaperwork(name) || /^closed\b/i.test(trim(name)) || /\.max$/i.test(trim(name));

const withoutDeal = n => trim(n.replace(/\bdeals?\b/gi, ' ').replace(/\s+/g, ' '));
/* a place: starts with a house number AND is not paperwork once the word deal/deals is removed
   (stricter than the plan on purpose: "02 Contract of Sale - Executed", "2024 Offers" stay paperwork) */
const readsAsPlace = name => /^\d+[A-Z]?(-\d+)?\s+\S/.test(ADDR.splitName(name).street) && (!dealPaperwork(withoutDeal(name)) || !dealPaperwork(RULES.withoutHome(name, { at: [{ address: name.split(',')[0] }] })));   // "12 Lease St": a street with its type
/* a town or development named with the word Deal: no digit, nothing paperwork once "deal" is removed,
   and what is left is nothing or reads as a place word ("Deal", "Deal Lake"; not "Deal Files", "Deals 2024") */
const PLACE_WORD = /\b(lake|beach|park|point|heights|estates|village|woods|hills?|ridge|road|rd|street|st|avenue|ave|drive|dr|lane|ln|court|ct|place|pl)\b/i;
function readsAsDealPlace(name) {
  const n = trim(name);
  if (/\d/.test(n) || !/\bdeals?\b/i.test(n)) return false;
  const rest = withoutDeal(n);
  return !dealPaperwork(rest) && (rest === '' || PLACE_WORD.test(rest));
}

function cfgOf(root) {
  if (root && typeof root === 'object') return root;
  return ROOTS.find(r => r.path === root) || { place: [], bare: [] };
}

function isDealPaperwork(name, opts) {
  if (!dealPaperwork(name)) return false;
  const o = opts || {};
  if (!o.isFolder) return true;
  const cfg = cfgOf(o.root), n = trim(name);
  if ((cfg.place || []).indexOf(o.level) !== -1 && readsAsPlace(n)) return false;
  if ((cfg.bare || []).indexOf(o.level) !== -1 && readsAsDealPlace(n)) return false;
  return true;
}

function idOf(abs) {
  const url = driveLink(abs, true);
  return url ? url.split('/').pop() : null;
}

function readNode(abs, name, level, cfg, depth, FS) {
  const node = { name, id: idOf(abs), files: 0, dirs: [] };
  let entries;
  try { entries = FS.readdirSync(abs, { withFileTypes: true }); } catch (e) { node.error = e.code || 'ERROR'; if (level === 0 && e.code === 'ENOENT') node.missing = true; return node; }
  for (const e of entries) {
    if (e.name.startsWith('.')) continue;
    if (e.isDirectory()) {
      const p = path.join(abs, e.name);
      if (isDealPaperwork(e.name, { isFolder: true, root: cfg, level: level + 1 })) node.dirs.push({ name: e.name, id: idOf(p), paperwork: true });
      else if (level + 1 > depth) node.dirs.push({ name: e.name, id: idOf(p), more: true });
      else node.dirs.push(readNode(p, e.name, level + 1, cfg, depth, FS));
    } else {
      if (RULES.isJunk(e.name)) continue;
      if (isDealPaperwork(e.name, { isFolder: false, root: cfg, level: level + 1 })) node.dirs.push({ name: e.name, id: null, paperwork: true, file: true });
      else node.files++;
    }
  }
  return node;
}

function snapshot(o) {
  o = o || {};
  const driveRoot = o.driveRoot || DRIVE_ROOT;
  const picks = (o.roots || ROOTS).map(r => typeof r === 'string' ? ROOTS.find(x => x.path === r) || { path: r, depth: 3, place: [], bare: [] } : r);
  const out = { at: new Date().toISOString(), roots: {} };
  for (const r of picks) {
    const depth = o.depth != null ? o.depth : r.depth;
    out.roots[r.path] = readNode(path.join(driveRoot, ...r.path.split('/')), r.path, 0, r, depth, o.fs || fs);
  }
  return out;
}

function at(snap, rel) {
  const p = String(rel || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  const root = Object.keys(snap.roots).find(k => p === k || p.startsWith(k + '/'));
  if (!root) return null;
  let node = snap.roots[root];
  for (const seg of p.slice(root.length).split('/').filter(Boolean)) {
    node = (node.dirs || []).find(d => d.name === seg);
    if (!node) return null;
  }
  return node;
}

function byId(snap) {
  const m = new Map();
  const walk = (node, p) => {
    if (node.id) m.set(node.id, p);
    (node.dirs || []).forEach(d => walk(d, p + '/' + d.name));
  };
  Object.keys(snap.roots).forEach(k => walk(snap.roots[k], k));
  return m;
}

function lister(snap) {
  return { list(p) {
    const n = at(snap, p);
    if (!n) return Promise.reject(new Error('Not on Drive: ' + p));
    return Promise.resolve((n.dirs || []).map(d => ({ kind: d.file ? 'file' : 'directory', name: d.name })));
  } };
}

module.exports = { snapshot, at, byId, lister, ROOTS, dealPaperwork, isDealPaperwork };

if (require.main === module) {
  const i = process.argv.indexOf('--out');
  const dir = i !== -1 ? process.argv[i + 1] : MAIN_EXPORTS;
  fs.mkdirSync(dir, { recursive: true });
  const snap = snapshot({});
  const d = new Date(snap.at), p2 = n => String(n).padStart(2, '0');
  const file = path.join(dir, 'drive-snapshot-' + d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate()) + '-' + p2(d.getHours()) + p2(d.getMinutes()) + p2(d.getSeconds()) + '.json');
  fs.writeFileSync(file, JSON.stringify(snap));
  console.log('Wrote ' + file);
  Object.keys(snap.roots).forEach(k => console.log('  ' + k + ': ' + snap.roots[k].dirs.length + ' folders'));
}
