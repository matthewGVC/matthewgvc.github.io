/* ============================================================
   SOUTH STREET READER — what a house's South Street folder says about it (new developments, 2026-12).

     readProject(folder, o) → { exists, entries, diligence, unmapped }
       folder   the project folder's name under South Street Development Docs/1. Projects
                (dev_projects.ssdg_folder, e.g. "619 Bradley Avenue, Brielle")
       o        { ssdgRoot?, driveRoot? } — the root is o.ssdgRoot, else
                <driveRoot>/South Street Development Docs/1. Projects

   South Street Development Docs is READ-ONLY and holds deal paperwork. This reader only lists
   the project's top-level folder names (readdir) and the modified times of the files in them and one
   folder down (stat; an Old or Archive folder is skipped). It never opens, copies, moves or renames anything, and it never returns a file
   name: only folder names, which say what kind of paperwork exists (HUD, Survey, Architecturals).

   A folder counts when it holds at least one file that isn't junk (GVC_DRIVE_RULES.isJunk). A file's
   day is the day it was saved, not the day a thing happened (four closings read months late, 2026-12-27),
   so a done step carries NO date here: the date comes from Asana, or by hand from the signed statement.
   A preliminary statement ("Prelim HUD") comes before the closing and proves nothing. An in-progress
   folder (drawings, an application, progress photos) keeps its newest file's day as `seen`, the last time
   anything moved, never shown as a start. The meaning of each folder name is assets/js/dev-ssdg-map.js.

   entries    milestone entries by key, in the shape of dev_projects.milestones (source 'SSDG',
              auto, approx, evidence 'ssdg:<folder name>'), with no `on`; an applied permit is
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

const OLD = /^(old|archive|_archive)\b/i, PRELIM = /\bprelim/i;

// the newest modified time of the real files in a folder and one folder down; null when it has none
function newestIn(dir, skip, deeper) {
  let names;
  try { names = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return null; }
  let hi = null;
  names.forEach(d => {
    if (d.isDirectory() && !deeper && !OLD.test(d.name)) {
      const t = newestIn(path.join(dir, d.name), skip, true);
      if (t !== null && (hi === null || t > hi)) hi = t;
      return;
    }
    if (!d.isFile() || RULES.isJunk(d.name) || (skip && skip.test(d.name))) return;
    let st;
    try { st = fs.statSync(path.join(dir, d.name)); } catch (e) { return; }
    if (hi === null || st.mtimeMs > hi) hi = st.mtimeMs;
  });
  return hi;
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
    const m = MAP.read(k.name), when = newestIn(path.join(top, k.name), m && m.key && !m.inProgress ? PRELIM : null);
    if (when === null) return;                       // an empty folder says nothing
    if (!m) { out.unmapped.push(k.name); return; }
    if (m.nothing) return;
    if (m.diligence) { if (out.diligence.indexOf(m.diligence) === -1) out.diligence.push(m.diligence); return; }
    const seen = day(when), evidence = 'ssdg:' + k.name, had = out.entries[m.key];
    if (m.inProgress) {
      // never done here; of two folders for one key (Architecturals and Floor Plans) the newer one speaks
      if (!had || (had.inProgress && seen > had.seen)) out.entries[m.key] = { done: false, inProgress: true, seen, source: 'SSDG', auto: true, evidence };
      return;
    }
    // approx: a step with no day gives way to any source that has one
    if (!had || had.inProgress) out.entries[m.key] = { done: true, approx: true, source: 'SSDG', auto: true, evidence };
  });
  // a project folder with nothing readable in it (still syncing, or emptied) says nothing: treated as not there, so it wipes nothing
  if (!Object.keys(out.entries).length && !out.diligence.length && !out.unmapped.length) return NONE();
  out.diligence.sort();
  out.unmapped.sort();
  return out;
}

module.exports = { readProject, rootOf };
