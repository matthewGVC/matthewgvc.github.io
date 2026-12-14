/* ============================================================
   SOUTH STREET READER — what a house's South Street folder says about it (new developments, 2026-12).

     readProject(folder, o) → { exists, entries, diligence, unmapped }
       folder   the project folder's name under South Street Development Docs/1. Projects
                (dev_projects.ssdg_folder, e.g. "619 Bradley Avenue, Brielle")
       o        { ssdgRoot?, driveRoot? } — the root is o.ssdgRoot, else
                <driveRoot>/South Street Development Docs/1. Projects

   South Street Development Docs is READ-ONLY and holds deal paperwork. This reader only lists
   the project's top-level folder names (readdir) and the modified times of the files directly in
   them (stat). It never opens, copies, moves or renames anything, and it never returns a file
   name: only folder names, which say what kind of paperwork exists (HUD, Survey, Architecturals).

   A folder counts when it holds at least one file that isn't junk (GVC_DRIVE_RULES.isJunk). Its
   date is the OLDEST modified time of those files, as a day, always approximate: a HUD folder gets
   receipts and copies added later, so its first file is the closest to when the thing happened.
   An in-progress folder (an application, progress photos) keeps its newest day as `seen`. The meaning of
   each folder name is assets/js/dev-ssdg-map.js.

   entries    milestone entries by key, in the shape of dev_projects.milestones (source 'SSDG',
              auto, approx, evidence 'ssdg:<folder name>'); an applied permit is
              { done: false, inProgress: true, seen } with no `on`.
   diligence  ['Survey', 'Geotech', ...]: due-diligence work that exists, for facts.diligence
   unmapped   folder names that mean nothing here (for Matt to look at, never guessed)
   exists     false when the root isn't reachable or the project folder is missing: the caller
              then merges nothing, so a drive that isn't mounted never wipes anything.

   Writes nothing. helper/scan.js stores the result (phase B of the new-developments plan).
   ============================================================ */
'use strict';

const fs = require('fs');
const path = require('path');
const MAP = require('../assets/js/dev-ssdg-map.js');
const RULES = require('../assets/js/drive-rules.js');

const NONE = () => ({ exists: false, entries: {}, diligence: [], unmapped: [] });

function rootOf(o) {
  o = o || {};
  if (o.ssdgRoot) return o.ssdgRoot;
  if (o.driveRoot) return path.join(o.driveRoot, 'South Street Development Docs', '1. Projects');
  return null;
}

function day(ms) {
  const d = new Date(ms);
  const p = n => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
}

// the oldest and newest modified times of the real files directly in a folder; null when it has none
function fileTimes(dir) {
  let names;
  try { names = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return null; }
  let lo = null, hi = null;
  names.forEach(d => {
    if (!d.isFile() || RULES.isJunk(d.name)) return;
    let st;
    try { st = fs.statSync(path.join(dir, d.name)); } catch (e) { return; }
    if (lo === null || st.mtimeMs < lo) lo = st.mtimeMs;
    if (hi === null || st.mtimeMs > hi) hi = st.mtimeMs;
  });
  return lo === null ? null : { lo, hi };
}

function readProject(folder, o) {
  const root = rootOf(o);
  if (!root || !folder || !fs.existsSync(root)) return NONE();
  const top = path.join(root, folder);
  let kids;
  try {
    if (!fs.statSync(top).isDirectory()) return NONE();
    kids = fs.readdirSync(top, { withFileTypes: true });
  } catch (e) { return NONE(); }

  const out = { exists: true, entries: {}, diligence: [], unmapped: [] };
  kids.forEach(k => {
    if (!k.isDirectory()) return;
    const when = fileTimes(path.join(top, k.name));
    if (when === null) return;                       // an empty folder says nothing
    const m = MAP.read(k.name);
    if (!m) { out.unmapped.push(k.name); return; }
    if (m.diligence) { if (out.diligence.indexOf(m.diligence) === -1) out.diligence.push(m.diligence); return; }
    const on = day(when.lo), seen = day(when.hi), evidence = 'ssdg:' + k.name, had = out.entries[m.key];
    if (m.inProgress) {
      // an application is never done here; a done entry for the key (none today) would win
      if (!had) out.entries[m.key] = { done: false, inProgress: true, seen, source: 'SSDG', auto: true, evidence };
      else if (had.inProgress && seen > had.seen) had.seen = seen;
      return;
    }
    // two folders for one key (Architecturals and Floor Plans): the earlier day is when it first happened
    if (!had || had.inProgress || on < had.on) out.entries[m.key] = { done: true, on, approx: true, source: 'SSDG', auto: true, evidence };
  });
  // a project folder with nothing readable in it (still syncing, or emptied) says nothing: treated as not there, so it wipes nothing
  if (!Object.keys(out.entries).length && !out.diligence.length && !out.unmapped.length) return NONE();
  out.diligence.sort();
  out.unmapped.sort();
  return out;
}

module.exports = { readProject, rootOf };
