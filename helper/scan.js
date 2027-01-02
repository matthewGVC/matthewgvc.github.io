/* ============================================================
   FOLDER SCAN — what each job folder shows, nightly (spec §2.5, C9).

     scanFolder(absPath, { since })  → { weeks, found, missing }
       weeks   files modified per week: { "<Monday YYYY-MM-DD>": count }
       found   first date a file appeared in each piece folder, old and new
               names alike: { floorplan, showsheet, photos, brochure }; photos
               only from Finals or Edits, old or new name (75: Selects alone is
               not done), else from photos loose in Photos\ (Matt, 10-30)
       missing the folder isn't there any more
     await scanAll({ client, driveRoot, now })
       scans every linked listing and pitch, stores `scan` and marks a
       vanished folder 'broken'; and (7b-1, 0023) each linked development's
       top folders as devScan(abs) sees them (never its stage, D30). It never moves the
       stage: that is Asana's (D50, S8); the pieces found feed Match's M8.

   Each listing's scan also stores scan.folderRule = { want, renames } (stage 3, Task 8): want is the place
   folder the standard wants (assets/js/place-folder.js placeFolder; null for a development's unit, a name the
   rule can't read or an NJ town with no town folder), renames the folders inside it whose name is old
   (drive-rules.js missingFolders). Errors M32 reads it; helper/backfill/check.js compares the same.

   A listing's own year folder at the top ("2026 listing", drive-rules.js LISTING_FOLDER, D166) belongs to the listing linked to
   it: the old listing's scan never reads it. scan.fresh is carried from night to night while the listing is on one.

   Sidecar and system files (.xmp, .xmpses, desktop.ini, Thumbs.db, ~$ and
   ._ files: drive-rules.js isJunk) are skipped everywhere, never counted.
   Reads names and dates only, never opens a file. It keeps weekly counts and
   dates, plus (S15) the folder's Drive link, the newest 5 finished files of
   each kit piece with their links, and the folder-health notes. Never a name
   from paperwork or Docs.

   No folder is looked for (by the matching or the AI pass) on a Pitch deal (a Lead needs
   none yet), our own purchase (side 'buy'), or a development unit with no Asana task
   (GVC_PLACES.ellimanOnly: such units have no folders of their own).
   A job at Prep or later with no linked folder: the scan looks for its
   folder with the Link folder suggestions' own matching (folder-link.js
   suggest, folder names only) and keeps the likely one as scan.candidate
   (with candidateAt), the evidence for Match's M18. An NYC job with a unit
   needs its unit folder; a building folder alone is not a candidate. It is a
   suggestion only: nothing is linked here, and nothing on Drive is written. Paperwork folders and loose paperwork files
   are skipped entirely (assets/js/drive-rules.js). Nothing on Drive is
   ever changed (D7, D10).

   The AI pass (D123, folder-ai.js), only when scanAll is given `ask` (the
   config holds anthropicKey): a staged job (not Archived) still with no
   folder and no candidate after the address matching gets one question to
   Claude Haiku over the folder NAMES of its market and New Development. A
   pick is kept as scan.candidate with candidateBy 'ai' and candidateWhy (the
   model's one-line reason); every ask stamps candidateAiAt, and a job is
   asked again only after AI_RETRY_DAYS. The guess stands until the address
   matching finds a folder or the job is linked; it is never linked by
   itself. Each ask logs the job and the path chosen, never the folder list.
   ============================================================ */
'use strict';

const fs = require('fs'), path = require('path');
const RULES = require('../assets/js/drive-rules.js');
const LINK = require('../assets/js/folder-link.js');
const ADDR = require('../assets/js/address-aliases.js');
const HEALTH = require('../assets/js/folder-health.js');
const CK = require('./backfill/check.js');
const WHERE = require('../assets/js/place-folder.js');
const { driveLink } = require('./drive-link.js');
const PREP_ON = ['Prep', 'Live', 'Accepted offer', 'In contract', 'Sold', 'Rented', 'Off market'];   // match-check.js's, M18 (D88)
// where a folder would go and what is already there (stage 9): shared with the folder maker, which never requires this file.
// noFolder (a Pitch deal, our own purchase, an Elliman-only unit), AI_RETRY_DAYS, driveLister and the NYC unit depth test live there.
const FW = require('./folder-where.js');
const { noFolder, AI_RETRY_DAYS, driveLister } = FW;
const FR = require('../assets/js/folder-request.js');
const NT = require('./notices.js');
const NYC_ROOT = WHERE.NYC_ROOT;
const AI = require('./folder-ai.js');
const SSDG = require('./dev-ssdg.js');
const DEVMS = require('../assets/js/dev-milestones.js');
const { DEV_LABEL } = require('../assets/js/workspace-data.js');
const CAND_KEYS = ['candidate', 'candidateAt', 'candidateBy', 'candidateWhy', 'candidateAiAt'];

/* the folders inside a job folder, two levels down, as relative paths: where an old name can sit
   (Photos/Edited, Marketing/Showsheet). Names only; paperwork and dot folders are never listed or opened. */
function insideFolders(abs) {
  const out = [];
  const dirs = dir => { try { return fs.readdirSync(dir, { withFileTypes: true }).filter(e => e.isDirectory() && !e.name.startsWith('.') && !RULES.isPaperwork(e.name)); } catch (e) { return []; } };
  dirs(abs).filter(a => !RULES.LISTING_FOLDER.test(a.name)).forEach(a => { out.push(a.name); dirs(path.join(abs, a.name)).forEach(b => out.push(a.name + '/' + b.name)); });
  return out;
}

/* { want, renames } for a listing with a linked folder (null when it can't be told) */
function folderRuleOf(r, devs, driveRoot) {
  const o = CK.wantOf(r, null, devs);
  const abs = path.join(driveRoot, ...String(r.drive_folder).split('/'));
  if (!o) return { want: null, renames: [] };
  if (o.market === 'NJ' && o.type === 'resale') {
    let towns = [];
    try { towns = fs.readdirSync(path.join(driveRoot, ...WHERE.NJ_RESALE.split('/')), { withFileTypes: true }).filter(e => e.isDirectory()).map(e => e.name); } catch (e) { towns = []; }
    const hit = towns.find(t => t.toLowerCase() === String(o.town || '').toLowerCase());
    o.town = hit || '';
  }
  const w = WHERE.placeFolder(o);
  const mf = RULES.missingFolders(o.type === 'build' ? 'sfh' : o.type, insideFolders(abs));
  return { want: w.path || null, renames: mf ? mf.renames : [] };
}

/* the likely folder of a job with none linked, or null */
async function candidateFor(D, row) {
  const paths = await LINK.suggest(D, ADDR, 'properties', row);
  const hit = paths.find(p => FW.depthOk(row, p));   // an NYC unit needs its unit folder; a building alone is not a candidate
  return hit || null;
}

const PIECES = [
  ['floorplan', /^floor ?plans?$/i],
  ['showsheet', /^show ?sheets?$/i],
  ['photos', { test: seg => ['finals', 'edits'].indexOf(RULES.photoSet(seg)) !== -1 }],   // "5 Finals", "Edited"... (drive-rules.js)
  ['brochure', /^brochures?$/i]
];

function mondayOf(d) {
  const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  x.setUTCDate(x.getUTCDate() - ((x.getUTCDay() + 6) % 7));
  return x.toISOString().slice(0, 10);
}

function scanFolder(abs, opts) {
  if (!fs.existsSync(abs)) return { weeks: {}, found: {}, missing: true };
  const R = RULES.of((opts && opts.home) || abs);
  const since = opts && opts.since ? new Date(opts.since + 'T00:00:00Z') : null;
  const weeks = {}, first = {};
  let loosePhoto = null;   // finished photos loose in Photos\ (no Edited / Finals folder): Matt, 10-30
  (function walk(dir, trail) {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
    for (const e of entries) {
      if (!e.isDirectory() && RULES.isJunk(e.name)) continue;   // sidecars, Thumbs.db, ~$ temp files (drive-rules.js)
      if (e.name.startsWith('.')) continue;
      if (RULES.isPaperworkFolder(e.name)) continue;          // folders and loose files alike
      const p = path.join(dir, e.name);
      if (e.isDirectory() && !trail.length && RULES.LISTING_FOLDER.test(e.name)) continue;   // another listing's own folder (D166)
      if (e.isDirectory()) { walk(p, trail.concat(e.name)); continue; }
      let t;
      try { t = fs.statSync(p).mtime; } catch (x) { continue; }
      if (since && t < since) continue;
      const wk = mondayOf(t);
      weeks[wk] = (weeks[wk] || 0) + 1;
      const day = t.toISOString().slice(0, 10);
      const reference = RULES.planPlace(trail.concat(e.name).join('/')) === 'design';   // Floorplan/Design holds what a plan is drawn from
      const working = RULES.inWorkFolder(trail.concat(e.name).join('/'));
      const hidden = R.privateName(trail.concat(e.name).join('/'));   // a net sheet saved in Showsheet is no showsheet
      PIECES.forEach(([k, re]) => {
        if (hidden) return;
        if ((k === 'floorplan' && reference) || working) return;
        if (trail.some(seg => re.test(seg)) && (!first[k] || day < first[k])) first[k] = day;
      });
      if (trail.length === 1 && /^(photos?|pictures)$/i.test(trail[0]) && /\.(jpe?g|png|tiff?|heic|webp)$/i.test(e.name) && (!loosePhoto || day < loosePhoto)) loosePhoto = day;
    }
  })(abs, []);
  if (!first.photos && loosePhoto) first.photos = loosePhoto;
  const found = {};
  PIECES.forEach(([k]) => { if (first[k]) found[k] = first[k]; });
  const sorted = {};
  Object.keys(weeks).sort().forEach(k => { sorted[k] = weeks[k]; });
  return { weeks: sorted, found, missing: false };
}

/* The job folder as GVC_HEALTH's tree, like assets/js/drive.js treeOf (depth 4): every name passes
   drive-rules BEFORE it is statted or opened. Paperwork folders come out as one skipped line, paperwork
   and other loose top files are only counted, and a loose top file named like a piece (a showsheet at the
   top) is passed by name so the health check can flag it. A paperwork folder deeper down ("Marketing/Docs")
   is dropped before it is read. Stats only; no file is ever opened. */
const NO_STAT = ['raw', 'staged', 'ps', 'print', 'web'];   // photo sets (drive-rules.js photoSet, old or new name: "1 Raw", "Raws"): counted by name
function treeOf(abs, depth, home) {
  const R = RULES.of(home || abs);
  const top = { name: path.basename(abs), kind: 'directory', children: [], looseCount: 0, otherCount: 0 };
  const read = dir => { try { return fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return []; } };
  const skip = (n, e) => n.startsWith('.') || (!e.isDirectory() && RULES.isJunk(n));   // sidecars and system files (drive-rules.js)
  function fileNode(p, name, segs) {
    const f = { name, kind: 'file' };
    if (segs.some(g => NO_STAT.indexOf(RULES.photoSet(g)) !== -1)) return f;
    try { const st = fs.statSync(p); f.size = st.size; f.modified = st.mtime.toISOString(); } catch (e) { /* no date */ }
    return f;
  }
  function walk(dir, segs, left, node) {
    read(dir).forEach(e => {
      if (skip(e.name, e) || !(e.isDirectory() || e.isFile())) return;
      const p = path.join(dir, e.name), at = segs.concat(e.name);
      if (!segs.length) {
        const paper = R.isPaperwork(e.name);
        if (e.isDirectory()) {
          if (paper) { node.children.push({ name: e.name, kind: 'directory', skipped: true }); return; }
          if (!R.allowedInJob(e.name)) { top.otherCount++; return; }
        } else {
          if (paper) { top.looseCount++; return; }
          if (!R.allowedInJob(e.name)) {
            if (HEALTH.topPieceKey(e.name, home || abs)) node.children.push(fileNode(p, e.name, segs)); else top.looseCount++;
            return;
          }
        }
      } else if (!R.allowedInJob(at.join('/')) || (e.isDirectory() && R.isPaperwork(e.name))) { const k = e.isDirectory() ? 'heldDirs' : 'held'; node[k] = (node[k] || 0) + 1; return; }   // "Marketing/Docs": never listed, never opened, only counted
      if (!e.isDirectory()) { node.children.push(fileNode(p, e.name, segs)); return; }
      const d = { name: e.name, kind: 'directory', children: [] };
      node.children.push(d);
      if (left <= 1) d.more = true; else walk(p, at, left - 1, d);
    });
    node.children.sort((a, b) => a.name.localeCompare(b.name));
  }
  walk(abs, [], depth || 4, top);
  return R.jobTree(top);
}

/* what the job page and the phone show without Drive: the folder's link, the newest 5 files of each kit
   piece with their links, the health notes and counts, the details doc. Names of allowed files only. */
/* the printed pieces, by the name of the folder a finished one sits in. marks: 1 says this scan tells a finished piece from what it was made with (old-price.js) */
const PRINTED = { showsheet: /showsheet/i, brochure: /brochure/i, postcard: /postcard/i, signage: /sign/i };
function richScan(abs, tree, r, together) {
  const h = HEALTH.health(tree, { market: r.market, driveRoot: String(r.drive_folder || '').split('/')[0], isNew: false, home: r, together });
  const pieces = {};
  HEALTH.KEYS.forEach(k => {
    const loose = f => f.path.indexOf('/') === -1 ? 1 : 0;   // a file loose at the top ranks after one in the piece's own folder
    const design = f => k === 'floorplan' && RULES.planPlace(f.path) === 'design';   // a reference a plan is drawn from, never the plan
    const work = f => RULES.inWorkFolder(f.path);   // what a piece was made with (Brochure/Links), never the piece
    const under = f => /\.(jpe?g|png|webp)$/i.test(f.name) && PRINTED[k] && f.path.indexOf('/') !== -1 && !PRINTED[k].test(f.path.split('/').slice(-2)[0].replace(/[^a-z]/gi, ''));   // a picture further down than the piece's own folder
    const aside = f => PRINTED[k] && !f.archived && work(f) ? 3 : f.archived || design(f) ? 2 : PRINTED[k] && !/\.(pdf|jpe?g|png|webp)$/i.test(f.name) ? 1 : 0;   // these rank last, so they never push the real file off the five; a current .ai or Word file still comes before an old one
    const all = (h.pieces[k] || []).slice().sort((a, b) => (aside(a) - aside(b)) || (loose(a) - loose(b)) || (Date.parse(b.modified) || 0) - (Date.parse(a.modified) || 0)), list = all.slice(0, 5);
    const own = PRINTED[k] && all.find(f => !aside(f) && !under(f));   // newer pictures further down never push the finished one off the five
    if (own && !list.includes(own)) list[4] = own;
    if (list.length) pieces[k] = list.map(f => Object.assign({ name: f.name, modified: f.modified, archived: !!f.archived,
      url: driveLink(path.join(abs, ...f.path.split('/')), false) }, f.path.indexOf('/') === -1 ? { top: true } : {}, design(f) ? { design: true } : {}, work(f) ? { work: true } : {}, under(f) ? { under: true } : {}));
  });
  return { folderUrl: driveLink(abs, true), pieces, marks: 1, health: { notes: h.notes, counts: h.counts }, detailsDoc: h.detailsDoc };
}

/* A development's folder (overhaul 7b-1, 0023): they don't follow the job standard (Casa Avenida's
   "0 - Approved Asset Collection", 619 Bradley's "FINAL RENDERS"), so the scan keeps the folder as it is:
   each top folder with its Drive link, file count, newest date and newest five finished files (a PDF,
   a picture, a video; working files like .ai or .c4d are counted, not listed). Paperwork folders and
   names are skipped before they are read, like everywhere else; nothing is opened. */
const FINISHED = /\.(pdf|jpe?g|png|gif|webp|mp4|mov)$/i;
/* every teammate sees this card, and a development's folder also holds its money (Casa Avenida's wire
   report): a name with a money word is skipped like paperwork; the budget has its own card (owner, admin, ops) */
const DEV_MONEY = /(^|[^a-z])(wires?|invoices?|budgets?|payments?|draws?|loans?|banks?|financ\w*|pro ?formas?|escrows?|deposits?|proposals?)([^a-z]|$)/i;
const DEV_FILES_MAX = 3000;   // a 3D-assets folder can hold thousands of textures: count up to here
/* An events folder ("8 - Events", "Events"): each event in it, each piece folder in the event, and the piece's newest
   finished file (Source and Archive subfolders are working copies, never shown). Names of folders only. */
const EVENTS_DIR = /^(\d+\s*[-.)]\s*)?events?$/i;
const WORKING_DIR = /^(source|archive|archived|old|previous)$/i;
const OLD_DIR = /^_?(archives?|archived|old|previous)\b/i;
const APPROVED_PIECES = [['brochure', /brochure/i], ['factsheet', /fact ?sheet/i], ['floorplans', /floor[ -]?plans?/i], ['finishes', /finish/i]];
function devEvents(top, read, skip) {
  const newestIn = (dir, left) => {
    let best = null;
    read(dir).forEach(c => {
      if (skip(c)) return;
      const p = path.join(dir, c.name);
      if (c.isDirectory()) {
        if (left > 1 && !WORKING_DIR.test(c.name)) { const f = newestIn(p, left - 1); if (f && (!best || String(f.modified) > String(best.modified))) best = f; }
        return;
      }
      if (!c.isFile() || !FINISHED.test(c.name)) return;
      let modified = null;
      try { modified = fs.statSync(p).mtime.toISOString(); } catch (err) { /* no date */ }
      if (!best || String(modified) > String(best.modified)) best = { abs: p, modified };
    });
    return best;
  };
  const out = [];
  (function find(dir, left) {
    read(dir).forEach(c => {
      if (!c.isDirectory() || skip(c) || WORKING_DIR.test(c.name)) return;
      const p = path.join(dir, c.name);
      if (!EVENTS_DIR.test(c.name)) { if (left > 1) find(p, left - 1); return; }
      read(p).filter(ev => ev.isDirectory() && !skip(ev) && !WORKING_DIR.test(ev.name)).forEach(ev => {
        const evp = path.join(p, ev.name);
        const pieces = read(evp).filter(pc => pc.isDirectory() && !skip(pc) && !WORKING_DIR.test(pc.name)).map(pc => {
          const f = newestIn(path.join(evp, pc.name), 3);
          return f ? { name: pc.name, modified: f.modified, url: driveLink(f.abs, false) } : null;
        }).filter(Boolean).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
        if (pieces.length) out.push({ name: ev.name, url: driveLink(evp, true), pieces });
      });
    });
  })(top, 3);
  return out;
}
function devScan(abs) {
  const read = dir => { try { return fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return []; } };
  // "6 - Documents": a development numbers its folders, so the paperwork rule reads past the number
  const skip = e => e.name.startsWith('.') || RULES.isPaperwork(e.name) || RULES.isPaperwork(e.name.replace(/^\d+\s*[-.)]\s*/, '')) || DEV_MONEY.test(e.name) || (!e.isDirectory() && RULES.isJunk(e.name));
  const groups = [];
  let looseTop = 0;
  read(abs).forEach(e => {
    if (skip(e)) return;
    if (!e.isDirectory()) { if (e.isFile()) looseTop++; return; }
    const top = path.join(abs, e.name), files = [];
    (function walk(dir, left, old) {
      read(dir).forEach(c => {
        if (skip(c) || files.length >= DEV_FILES_MAX) return;
        const p = path.join(dir, c.name);
        if (c.isDirectory()) { if (left > 1) walk(p, left - 1, old || OLD_DIR.test(c.name)); return; }
        if (!c.isFile()) return;
        let modified = null;
        try { modified = fs.statSync(p).mtime.toISOString(); } catch (err) { /* no date */ }
        files.push({ name: c.name, abs: p, modified, old: !!old });
      });
    })(top, 4, OLD_DIR.test(e.name));
    const newest = files.reduce((m, f) => (f.modified && f.modified > m ? f.modified : m), '');
    // what is in an Archive folder is counted, never offered
    const now = files.filter(f => !f.old && FINISHED.test(f.name)).sort((a, b) => String(b.modified).localeCompare(String(a.modified)));
    const say = f => ({ name: f.name, modified: f.modified, url: driveLink(f.abs, false) }), shown = now.slice(0, 5).map(say);
    const g = { name: e.name, url: driveLink(top, true), count: files.length, newest: newest || null, files: shown };
    // the approved folder: the newest PDF of each kind an agent's page offers (job-page/devfiles.js), however many newer files sit beside it
    if (/^0\b.*approved/i.test(e.name)) {
      g.pieces = {};
      APPROVED_PIECES.forEach(([k, re]) => { const f = now.filter(x => /\.pdf$/i.test(x.name) && re.test(x.name))[0]; if (f) g.pieces[k] = say(f); });
    }
    const events = devEvents(top, read, skip);
    if (events.length) g.events = events;
    groups.push(g);
  });
  groups.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  return { folderUrl: driveLink(abs, true), groups, looseTop };
}

/* Decision 25 (stage 9): for a deal with no folder, where one would go. Stores scan.wouldGo = { path, why, certain,
   type, address, unit, town } for a deal in Prep to In contract that isn't on a development and has no candidate; the
   Errors page's M35 reads it and its Make it queues the same request. When it is certain (the parent folder is there
   under the exact rule name, nothing like it is on Drive and the AI pass has looked), the folder is queued as the helper,
   "Workspace". It runs with or without the AI (it reads the AI's stored stamp), on a fresh read of the rows (the M18 loop
   above bumped versions), and visits every deal so a stored answer that no longer holds is removed. A failed read of
   places or folder_requests (anything but a 404, the table not made yet) skips the whole pass for the night. */
async function wouldGoPass(a) {
  const { client, D, now, say, out, read, links } = a;
  let places = [], reqs = [];
  for (const [table, set] of [['places', v => { places = v; }], ['folder_requests', v => { reqs = v; }]]) {
    try { set(await client.select(table)); } catch (e) {
      if (e.status === 404) continue;   // not made yet: empty
      say('Folder would go here: ' + table + ' could not be read (' + e.message + '); nothing checked or queued tonight.');
      return;
    }
  }
  const placeBy = new Map(places.map(p => [p.id, p]));
  const failed = new Set(reqs.filter(r => r.status === 'failed' && r.property_id).map(r => r.property_id));
  const open = new Set(reqs.filter(r => (r.status === 'waiting' || r.status === 'working') && r.property_id).map(r => r.property_id));
  const rows = await client.select('properties');
  for (const x of rows) {
    const unlinked = !x.drive_folder || x.folder_state === 'unlinked';
    const sc = x.scan || {}, had = sc.wouldGo || null;
    let w = null, next = null, market = null;
    if (unlinked) {
      try { w = await FW.wouldGoFor(x, placeBy.get(x.place_id) || null, D, now, { log: say }); } catch (e) { continue; }
      if (w.eligible && !sc.candidate && w.path) {
        next = { path: w.path, why: w.why, certain: w.certain, type: w.type, address: w.address, unit: w.unit, town: w.town };
        // the table's check wants a market: a deal without one is never certain, so it is never queued (the Errors line still shows)
        market = w.market || x.market || null;
        if (!market && next.certain) { next.certain = false; next.why = 'This job has no market yet, so the folder can\'t be made for it.'; }
      }
    }
    if (!next && !had) continue;
    if (next) out.wouldGo = (out.wouldGo || 0) + 1;
    if (JSON.stringify(next) !== JSON.stringify(had)) {   // only when it changed: no version bump every night
      const scan = Object.assign({}, sc);
      if (next) scan.wouldGo = next; else delete scan.wouldGo;
      try { await client.update('properties', { id: x.id }, { scan }, { version: x.version }); } catch (e) { if (e.name !== 'ConflictError') throw e; }
    }
    if (next && next.certain && !failed.has(x.id) && !open.has(x.id)) {
      // making it fills a blank Drive Link on the listing's task: whoever follows that is counted first (notices.js). Refused or unread: the next night asks again
      if (x.asana_gid && read && links(x.asana_gid) && !(x.core || {}).driveLink) {
        const n = await NT.people(read, x.asana_gid);
        if (n === null || !(await NT.take(client, 'a folder the nightly scan asked for', n))) continue;
      }
      try {
        await client.insert('folder_requests', Object.assign(FR.rowOf({ market: market, type: next.type, address: next.address, unit: next.unit, town: next.town, propertyId: x.id }), { asked_name: 'Workspace' }));
        out.queued = (out.queued || 0) + 1;
      } catch (e) {
        if (e.status !== 409) say('Folder would go here: ' + (x.label || x.id) + ' could not be queued (' + e.message + ').');   // 409: one is already open
      }
    }
  }
}

/* The go-live check (node helper/scan.js --would-go): which deals decision 25 would queue today. Read-only: it reads the
   rows, places and the drive and writes, queues and logs nothing (no sync run, no scan patch). Every unlinked deal is
   examined, eligible or not; the market roots and the NJ town list are always read, so a count of zero means the drive wasn't. */
async function wouldGoReport(o) {
  const { client, D } = o, now = o.now || new Date();
  let places = [];
  try { places = await client.select('places'); } catch (e) { if (e.status !== 404) throw e; }
  const placeBy = new Map(places.map(p => [p.id, p]));
  const rows = await client.select('properties');
  const names = async p => { try { return (await D.list(p)).filter(x => x.kind === 'directory').length; } catch (e) { return 0; } };
  const roots = { NYC: await names(NYC_ROOT), NJ: await names(WHERE.NJ_RESALE), NJrentals: await names(WHERE.NJ_RENTALS), FL: await names(WHERE.FL_RESALE) };
  const rep = { examined: 0, eligible: 0, certain: [], m35: 0, roots, read: 'read ' + roots.NYC + ' NYC buildings, ' + roots.NJ + ' NJ towns' };
  for (const x of rows) {
    if (!(!x.drive_folder || x.folder_state === 'unlinked')) continue;
    rep.examined++;
    const w = await FW.wouldGoFor(x, placeBy.get(x.place_id) || null, D, now);
    if (!w.eligible) continue;
    rep.eligible++;
    if (!(x.scan && x.scan.candidate) && w.path) rep.m35++;
    if (w.certain) rep.certain.push({ label: x.label || x.id, path: w.path, type: w.type });
  }
  return rep;
}

async function scanAll(o) {
  const { client } = o;
  const now = o.now || new Date();
  const since = new Date(now.getTime() - 400 * 864e5).toISOString().slice(0, 10);   // files older than this (a little over a year) are left out of the weekly counts
  const run = (await client.insert('sync_runs', { kind: 'scan', started_at: now.toISOString() }))[0];
  const out = { scanned: 0, broken: 0, candidates: 0, aiAsked: 0, aiGuesses: 0, ssdg: 0 };
  const say = o.log || (m => console.log(m));
  // G: not mounted (Drive for Desktop not running): every folder would look gone
  if (!fs.existsSync(o.driveRoot)) {
    out.aborted = 'Google Drive isn\'t mounted (no ' + o.driveRoot + '), so nothing was scanned or marked.';
    await client.update('sync_runs', { id: run.id }, { finished_at: new Date().toISOString(), ok: false, errors: [{ what: 'aborted', detail: out.aborted }] });
    return out;
  }
  const log = (owner, id, field, oldV, newV) => Object.assign({ [owner]: id, at: now.toISOString(), field,
    old_value: oldV, new_value: newV, source: 'folder', run_id: run.id });

  // files a person marked as one version (0096): together they are one current file, not two. Unreadable: each is judged by itself
  let addedDocs = [];
  try { addedDocs = (await client.select('documents', { 'output->>via': 'added' }, 'property_id,output')) || []; } catch (e) { /* as before */ }
  let devRows = null;
  try { devRows = await client.select('dev_projects'); } catch (e) { devRows = null; say('Folder rules not stored tonight: development rows unreadable (' + e.message + ').'); }
  for (const [table, owner] of [['properties', 'property_id'], ['pitches', 'pitch_id']]) {
    let rows = [];
    try { rows = await client.select(table); } catch (e) { if (e.status !== 404) throw e; }
    for (const r of rows.filter(x => x.drive_folder && x.folder_state !== 'unlinked')) {
      const s = scanFolder(path.join(o.driveRoot, ...r.drive_folder.split('/')), { since, home: r });
      out.scanned++;
      const patch = {}, changes = [];
      if (s.missing) {
        if (r.folder_state !== 'broken') { patch.folder_state = 'broken'; changes.push(log(owner, r.id, 'folder_state', r.folder_state, 'broken')); out.broken++; }
      } else {
        const abs = path.join(o.driveRoot, ...r.drive_folder.split('/'));
        const keep = {};
        CAND_KEYS.forEach(k => { if (r.scan && r.scan[k] !== undefined) keep[k] = r.scan[k]; });
        if (RULES.freshOf(r)) keep.fresh = r.scan.fresh;
        patch.scan = Object.assign({ weeks: s.weeks, found: s.found, scannedAt: now.toISOString() }, richScan(abs, treeOf(abs, 4, r), r, HEALTH.togetherOf(addedDocs.filter(d => d.property_id === r.id))), keep);
        if (table === 'properties' && devRows && r.stage && r.asana_gid) {
          try { patch.scan.folderRule = folderRuleOf(r, devRows, o.driveRoot); } catch (e) { /* no rule this night */ }
        }
        if (r.folder_state === 'broken') { patch.folder_state = 'linked'; changes.push(log(owner, r.id, 'folder_state', 'broken', 'linked')); }
      }
      try {
        await client.update(table, { id: r.id }, patch, { version: r.version });
        if (changes.length) await client.insert('changes', changes);
      } catch (e) { if (e.name !== 'ConflictError') throw e; }
    }
    if (table !== 'properties') continue;
    // M18: a job with no folder linked, and the folder its address points to
    const D = driveLister(o.driveRoot);
    for (const r of rows.filter(x => PREP_ON.indexOf(x.stage) !== -1 && !noFolder(x) && (!x.drive_folder || x.folder_state === 'unlinked'))) {
      let cand = null;
      try { cand = await candidateFor(D, r); } catch (e) { cand = null; }
      if (cand) out.candidates++;
      const prev = r.scan || {};
      if (!cand && prev.candidateBy === 'ai') continue;   // the AI's guess stands until the matching finds one
      if ((prev.candidate || null) === cand && prev.candidateBy !== 'ai') continue;
      const next = Object.assign({}, prev, { candidate: cand, candidateAt: now.toISOString() });
      delete next.candidateBy; delete next.candidateWhy;
      try {
        await client.update(table, { id: r.id }, { scan: next }, { version: r.version });
      } catch (e) { if (e.name !== 'ConflictError') throw e; }
    }
    await wouldGoPass({ client, D, now, say, out, read: o.read, links: o.links });
    if (!o.ask) continue;
    // the AI pass: staged jobs the matching couldn't place (D123); read again, the loop above moved versions
    const fresh = await client.select(table);
    const taken = fresh.filter(x => x.drive_folder && x.folder_state !== 'unlinked').map(x => x.drive_folder);
    const unplaced = fresh.filter(x => x.stage && x.stage !== 'Archived' && !noFolder(x) && (!x.drive_folder || x.folder_state === 'unlinked') &&
      !(x.scan && x.scan.candidate) && !(x.scan && Date.parse(x.scan.candidateAiAt) > now.getTime() - AI_RETRY_DAYS * 864e5));
    for (const r of unplaced) {
      const core = r.core || {};
      const name = [core.address || r.label || r.id, core.unit].filter(Boolean).join(' ');
      let g;
      try {
        g = await AI.guess({ ask: o.ask, row: r, paths: await AI.folderNames(D, r, { taken }) });
      } catch (e) {
        if (e && e.stopAsking) { say('AI folder guesses stopped: ' + e.message); break; }   // the helper's guard on paid questions (usage.js)
        say('AI folder guess: ' + name + ': failed (' + e.message + '); asked again next night.'); continue;
      }
      out.aiAsked++;
      if (g) out.aiGuesses++;
      say('AI folder guess: ' + name + ' -> ' + (g ? g.path : 'none'));
      const extra = g ? { candidate: g.path, candidateAt: now.toISOString(), candidateBy: 'ai', candidateWhy: g.why } : {};
      try {
        await client.update(table, { id: r.id }, { scan: Object.assign({}, r.scan || {}, extra, { candidateAiAt: now.toISOString() }) }, { version: r.version });
      } catch (e) { if (e.name !== 'ConflictError') throw e; }
    }
  }
  // the developments' folders (0023): linked, not archived and active (a possible return or finished one isn't followed); a vanished folder is left for Match to report
  let devs = [];
  try { devs = await client.select('dev_projects'); } catch (e) { say('Development folders not scanned: ' + e.message); }
  for (const r of (devs || []).filter(x => x.drive_folder && x.folder_state !== 'unlinked' && !x.archived_at && (!x.status || x.status === 'active'))) {
    const abs = path.join(o.driveRoot, ...r.drive_folder.split('/'));
    if (!fs.existsSync(abs)) continue;
    out.scanned++;
    try {
      await client.update('dev_projects', { id: r.id }, { scan: Object.assign({ scannedAt: now.toISOString() }, devScan(abs)) }, { version: r.version });
    } catch (e) { if (e.name !== 'ConflictError') throw e; }
  }
  await ssdgPass({ client, devs: devs || [], driveRoot: o.driveRoot, ssdgRoot: o.ssdgRoot, now, say, out });
  await client.update('sync_runs', { id: run.id }, { finished_at: new Date().toISOString(), ok: true, changes: out.broken,
    rows_read: { jobs: out.scanned } });
  return out;
}

/* ---------- the South Street folders (new developments, 2026-12) ----------
   Each development with an ssdg_folder, not archived, active or finished (308 South and 401 Brown are read without a
   Drive folder of their own): helper/dev-ssdg.js lists its folder names and file days (read-only, never a file name).
   Only when the folder was there (exists) does its milestones merge as 'SSDG' and facts.diligence change, so a drive
   that isn't mounted never wipes anything. A step Asana still has open (overview.asanaOpen, kept by the sync) is never
   ticked by a folder's file date (D169). One update; a version conflict reads the row again and saves once more.
   Folder names that mean nothing are counted in the log, never guessed and never written there. */
async function ssdgPass(o) {
  const { client, now, say, out } = o, at = now.toISOString();
  const rows = o.devs.filter(d => d.ssdg_folder && !d.archived_at && (!d.status || d.status === 'active' || d.status === 'finished'));
  for (const d0 of rows) {
    const read = SSDG.readProject(d0.ssdg_folder, { driveRoot: o.driveRoot, ssdgRoot: o.ssdgRoot });
    if (!read.exists) { say('South Street folder not found for ' + (d0.label || d0.slug) + '.'); continue; }
    out.ssdg++;
    if (read.unmapped.length) say('South Street folder names with no meaning yet, ' + (d0.label || d0.slug) + ': ' + read.unmapped.length + '.');   // a count only: a folder there can be named after a person
    let d = d0;
    for (let i = 0; i < 2; i++) {
      const open = (d.overview || {}).asanaOpen || {}, entries = {};
      Object.keys(read.entries).forEach(k => { if (!(k in open && read.entries[k].done)) entries[k] = read.entries[k]; });
      const mg = DEVMS.merge(d.milestones || {}, 'SSDG', entries), patch = {}, changes = [];
      if (mg.changed.length) {
        patch.milestones = mg.milestones;
        mg.changed.filter(c => !(c.was && c.now && c.was.done === c.now.done && c.was.on === c.now.on && c.was.source === c.now.source && !!c.was.inProgress === !!c.now.inProgress)).forEach(c => {
          changes.push({ at, dev_project_id: d.id, field: 'milestones', old_value: c.was, new_value: c.now, source: 'folder',
            note: (DEV_LABEL[c.key] || c.key) + ': ' + (c.now ? 'From the South Street folder (' + String(c.now.evidence || '').replace(/^ssdg:/, '') + ')' : read.entries[c.key] ? 'Still open in Asana' : 'Nothing in the South Street folder shows it now') });
        });
      }
      const facts = d.facts || {}, dil = read.diligence.slice();
      if (JSON.stringify(facts.diligence || []) !== JSON.stringify(dil)) patch.facts = Object.assign({}, facts, { diligence: dil });
      if (!Object.keys(patch).length) break;
      try {
        await client.update('dev_projects', { id: d.id }, patch, { version: d.version });
        if (changes.length) await client.insert('changes', changes);
        break;
      } catch (e) {
        if (e.name !== 'ConflictError') throw e;
        const fresh = i ? null : ((await client.select('dev_projects', { id: d.id }, 'id,slug,label,status,archived_at,ssdg_folder,milestones,facts,overview,version')) || [])[0];
        if (!fresh) { say('South Street: ' + (d.label || d.slug) + ' changed while it was read; tried again next night.'); break; }
        d = fresh;
      }
    }
  }
}

module.exports = { scanFolder, treeOf, richScan, devScan, scanAll, ssdgPass, mondayOf, candidateFor, driveLister, wouldGoReport };

if (require.main === module) {
  const { loadConfig } = require('./config.js');
  const cfg = loadConfig(), client = require('./supabase.js').createClient(cfg);
  if (!client.ready()) { console.log('No helper account yet.'); process.exit(1); }
  if (process.argv.includes('--would-go')) {
    // the go-live check: read-only; lists what decision 25 would queue today
    const driveRoot = 'G:\\Shared drives';
    if (!fs.existsSync(driveRoot)) { console.log('Google Drive isn\'t mounted (no ' + driveRoot + '), so nothing was read.'); process.exit(1); }
    wouldGoReport({ client, D: driveLister(driveRoot) }).then(r => {
      console.log('Examined ' + r.examined + ' deals with no folder linked (' + r.eligible + ' in Prep to In contract); ' + r.read + '.');
      console.log(r.certain.length + ' certain (a folder would be queued): ' + (r.certain.map(c => c.label + ' -> ' + c.path).join('; ') || 'none') + '. ' + r.m35 + ' would show as Folder would go here on the Errors page.');
      if (!r.roots.NYC || !r.roots.NJ) console.log('A market root listed no folders: the drive may not have been read. Stop and check.');
    }, e => { console.log('Would-go check failed: ' + e.message); process.exit(1); });
    return;
  }
  // a run by hand counts against the same daily limit as the helper's own questions (usage.js)
  scanAll({ client, driveRoot: 'G:\\Shared drives', ask: require('./usage.js').createUsage(cfg.home, { claudeADay: () => require('./claude-via.js').readVia(cfg.home).claudeADay }).guard(AI.makeAsk(cfg), 'folders') }).then(o => console.log('Scanned ' + o.scanned + ', ' + o.broken + ' broken.'),
    e => { console.log('Scan failed: ' + e.message); process.exit(1); });
}
