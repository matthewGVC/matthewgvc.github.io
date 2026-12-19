/* ============================================================
   FOLDER MAKER — the helper makes a property's Drive folder by the rule (stage 9; 0033 folder_requests;
   decisions 21-26; docs/superpowers/plans/2026-12-11-stage-9-tiles-folders-cleanup.md, Architecture A).

     const m = createMaker({ db, driveRoot, driveLink, switchFile, call, writeFolderStep, sleep, now, log })
     await m.runAll()     works through every waiting request, oldest first, one at a time
     m.poke()             starts runAll now (POST /folders/run)
     await m.recover()    a request left 'working' by a helper that stopped goes back to waiting
                          (runAll also takes back one left 'working' for more than 10 minutes)
     m.start(ms)          recover, then runAll every ms (15 s)
     startMaker(cfg)      the real one, once the helper has its account

   One request: claim it (waiting -> working), work out the folder's name and path from the rule
   (assets/js/naming.js, place-folder.js, markets.js; the deal's own label when there is a deal), refuse anything
   unsafe, look for a folder already there (an exact one is adopted only if empty or holding starter folders; any
   other is a stop), make the place folder (and its NYC building folder when new) and the starter folders, wait up
   to 3 minutes for Drive's real id, record the place and link the deal, and (only while folder-asana.json lets it)
   do the quiet Asana step. Anything that stops it marks the request failed with the sentence that says why.

   A request may ask to start a listing (start_listing with a point_person; migration 0044, R6 part 1). Making the
   listing's Asana task is not built yet, so such a request is worked exactly as a folder-only one: the folder is
   made, no step, task_gid or listing_id is ever set, no switch file is read for it and Asana is not called. The log
   says a listing was asked for.

   It ONLY ever makes folders (fs.mkdirSync): it never renames, moves or deletes anything, never opens paperwork,
   never makes a missing market root, and never names an Asana verb (asana-write.js's writeFolderStep does that,
   reached through `call`). Rows are kept as the record (a handful a month): there is no clean().
   ============================================================ */
'use strict';

const fs = require('fs'), path = require('path');
const FW = require('./folder-where.js');
const WHERE = require('../assets/js/place-folder.js');
const RULES = require('../assets/js/drive-rules.js');
const MK = require('../assets/js/markets.js');
const FR = require('../assets/js/folder-request.js');
const CK = require('./backfill/check.js');
const PS = require('./place-store.js');
const JOBF = require('../scripts/job-folders.js');

const EVERY_MS = 15 * 1000;
// a new folder's real Drive id comes about a minute after it is made: wait for it (piece-build.js does the same)
const LINK_MS = 3 * 60 * 1000;
// a request 'working' longer than this was left by a helper that stopped: runAll takes it back
const STUCK_MS = 10 * 60 * 1000;
const DEV_MSG = 'Developments and their houses are made by hand.';

const fail = msg => Object.assign(new Error(msg), { status: 409 });
const lc = s => String(s == null ? '' : s).toLowerCase();
const tidy = FR.tidy;
const linkedAlready = r => !!r.drive_folder && r.folder_state !== 'unlinked' && r.folder_state !== 'broken';

/* a segment that must never reach a path: dot-dot, a separator, a drive letter, a control character, a name Windows
   refuses, a trailing dot or space, a paperwork word */
function unsafeSegment(seg) {
  const s = String(seg);
  return !s || s.indexOf('..') !== -1 || /[\\/:<>|*?"\x00-\x1f]/.test(s) || /[. ]$/.test(s) || /^\s/.test(s) || RULES.hasPaperworkWord(s) || RULES.isPaperworkFolder(s);
}

/* the folder is empty or holds only starter folders (a request interrupted after its mkdir finishes on its retry) */
function onlyStarters(abs) {
  const STARTER = RULES.STARTER.map(lc);
  let bad = false;
  (function walk(dir, rel) {
    let es;
    try { es = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { bad = true; return; }
    for (const e of es) {
      if (e.name.startsWith('.') || RULES.isJunk(e.name)) continue;
      const r = rel ? rel + '/' + e.name : e.name;
      if (!e.isDirectory() || rel.split('/').filter(Boolean).length >= 2 || STARTER.indexOf(lc(RULES.standardName(r) || r)) === -1) { bad = true; return; }
      walk(path.join(dir, e.name), r);
    }
  })(abs, '');
  return !bad;
}

/* where a switch file lives, and what it says: { on, only, tick }, never throws (missing or unreadable means off) */
function readSwitch(file) {
  const off = { on: false, only: [], tick: false };
  try {
    const j = JSON.parse(fs.readFileSync(typeof file === 'function' ? file() : file, 'utf8'));
    return { on: j.on === true, only: Array.isArray(j.only) ? j.only.map(String) : [], tick: j.tick === true };
  } catch (e) { return off; }
}

function createMaker(o) {
  const db = o.db;
  const root = path.resolve(o.driveRoot);
  const mkt = o.markets || MK;
  const now = o.now || (() => new Date());
  const sleep = o.sleep || (ms => new Promise(r => setTimeout(r, ms)));
  const log = o.log || (() => {});
  let running = null, again = false, timer = null;

  async function oldest() {
    return (await db.select('folder_requests', { status: 'waiting' }, '*', { order: 'asked_at.asc', limit: 1 }))[0] || null;
  }
  async function claim(req) {
    const rows = await db.update('folder_requests', { id: req.id, status: 'waiting' }, { status: 'working', started_at: now().toISOString() });
    return rows.length ? rows[0] : null;
  }
  /* a status write is tried twice: a row whose status write is lost stays 'working' until the helper restarts */
  async function setStatus(req, patch) {
    try { return await db.update('folder_requests', { id: req.id }, patch); }
    catch (e) { return db.update('folder_requests', { id: req.id }, patch); }
  }
  async function failed(req, msg) {
    try { await setStatus(req, { status: 'failed', finished_at: now().toISOString(), message: String(msg || 'It stopped.').slice(0, 500) }); }
    catch (e) { log('folder request ' + req.id + ' could not be marked failed: ' + e.message); }
  }

  /* each existing folder on the way down to `abs` (under the Drive root) must be a real folder, not a link or junction */
  function checkParents(abs) {
    const rel = path.relative(root, abs).split(path.sep);
    let cur = root;
    for (const seg of rel) {
      cur = path.join(cur, seg);
      let st;
      try { st = fs.lstatSync(cur); } catch (e) { return; }   // from here down nothing exists yet
      if (st.isSymbolicLink()) throw fail('A folder on the way (' + seg + ') is a link, not a real folder. Nothing was made.');
      if (!st.isDirectory()) throw fail('A file is in the way at ' + seg + '. Nothing was made.');
    }
  }
  const mkdir = abs => { try { fs.mkdirSync(abs); } catch (e) { if (e.code !== 'EEXIST') throw e; } };

  async function make(req) {
    const D = FW.driveLister(root);   // a fresh lister for each request: its memo would go stale after our own mkdir
    // ---- the columns the person (or the scan) sent: never a path
    if (/[\\/]/.test(req.address || '') || /\.\./.test([req.address, req.unit, req.town].join(' ')) || /[\\/:]/.test([req.unit, req.town].join(' ')))
      throw fail('That address has a slash, a colon or ".." in it, which can\'t go in a folder name. Make this folder by hand.');
    if (req.type !== 'resale' && req.type !== 'rental') throw fail('Only a resale or a rental folder is made here.');

    let row = null, place = null, name, town = req.town || null, market = req.market;
    if (req.property_id) {
      row = (await db.select('properties', { id: req.property_id }, '*'))[0];
      if (!row) throw fail('The job isn\'t there any more.');
      if (linkedAlready(row)) throw fail('This job already has a folder linked. Nothing was made.');
      place = row.place_id ? (await db.select('places', { id: row.place_id }, '*'))[0] || null : null;
      if (row.dev_project_id || (place && place.dev_project_id)) throw fail(DEV_MSG);
      const w = CK.wantOf(row, null, []);
      if (!w) throw fail('The job\'s name can\'t be read, so its folder can\'t be told.');
      if (w.type === 'build' || w.type === 'newdev') throw fail(DEV_MSG);
      market = w.market || row.market; name = w.name; town = w.town || null;
      const m0 = mkt.get(market);
      if (req.type === 'resale' && !town && m0 && m0.needsTownFolder) {   // wantOf gives a town only for its own resale type: a rental-labelled deal whose card asks Sale still has its city
        const f = (row.asana && row.asana.fields) || {};
        town = tidy(f['📍 City/Hood']) || null;
      }
    } else {
      market = req.market;
      const cache = { places: await db.select('places', {}, '*'), buildings: await db.select('buildings', {}, '*') };
      const found = PS.findPlace(cache, { core: { address: req.address, unit: req.unit, city: req.town }, market });
      if (found && found.dev_project_id) throw fail(DEV_MSG);
      place = found;
      name = tidy(req.address) + (tidy(req.unit) ? ' - ' + tidy(req.unit) : '') + (req.type === 'rental' ? ' (Rental)' : '');
    }
    const m = mkt.get(market);
    if (!m || typeof m.needsTownFolder !== 'boolean' || typeof m.buildingFolders !== 'boolean') throw fail('The folder rule for ' + (market || 'this market') + ' isn\'t known here. Nothing was made.');
    if (!fs.existsSync(path.join(root, m.drive))) throw fail('Google Drive isn\'t there (no ' + m.drive + '), so nothing was made.');

    // ---- name and path, from the rule
    const plan = await FW.planPlace(D, { market, type: req.type, name, town }, mkt);
    if (!plan.ok) throw fail(/town/i.test(plan.why || '') ? 'This job has no town (Asana\'s City/Hood), and a New Jersey resale is filed under its town. Nothing was made.' : (plan.why || 'The folder can\'t be told.') + ' Nothing was made.');
    if (plan.townMissing) throw fail('There\'s no ' + plan.town + ' folder under Resale yet. Make the town folder first.');
    const rootSegs = (m.needsTownFolder && req.type === 'resale' ? m.folders.resale : plan.root).split('/').length;
    const segs = plan.path.split('/');
    // ---- path safety, on the strings actually used to build the path
    segs.slice(rootSegs).forEach(sg => { if (unsafeSegment(sg)) throw fail('"' + sg + '" can\'t be used in a folder name. Make this folder by hand.'); });
    const abs = path.resolve(root, ...segs), marketAbs = path.resolve(root, m.drive);
    if (abs.indexOf(marketAbs + path.sep) !== 0) throw fail('That folder would land outside ' + m.drive + '. Nothing was made.');
    if (!plan.rootThere) throw fail('The ' + plan.root + ' folder isn\'t on Drive, so nothing was made.');

    // ---- a folder already there
    const exactReal = await FW.resolveCI(D, path.posix.dirname(plan.path), [path.posix.basename(plan.path)]);
    let adopted = null;
    if (exactReal) {
      if (!onlyStarters(path.resolve(root, ...exactReal.split('/')))) throw fail('There\'s already a folder here: ' + exactReal + '. Nothing was made.');
      adopted = exactReal;   // an interrupted request finishes; a case-different empty folder is the same
    }
    const ex = await FW.existingFolders(D, FW.probeRow(row, { market, name, town }));
    const others = ex.hits.filter(h => !adopted || lc(h) !== lc(adopted));
    if (others.length) {
      const nyc = market !== 'NYC' && lc(others[0]).indexOf(lc(WHERE.NYC_ROOT)) === 0;
      throw fail('There\'s already a folder that looks like this one' + (nyc ? ' on the New York drive' : '') + ': ' + others[0] + '. Nothing was made.');
    }
    if (ex.capped) throw fail('There are several folders with similar names: make this one by hand.');

    // ---- make the folders (mkdir only)
    const finalPath = adopted || plan.path, finalAbs = path.resolve(root, ...finalPath.split('/'));
    checkParents(finalAbs);
    if (!adopted) {
      if (m.buildingFolders) {
        const bReal = plan.buildingExists || plan.building;
        if (!plan.buildingExists) {
          const depth = WHERE.NYC_ROOT.split('/').length + 1;
          const odd = ex.all.find(p => p.split('/').length === depth && lc(p.split('/').pop()) !== lc(plan.building.split('/').pop()));
          if (odd) throw fail('The building folder is named ' + odd.split('/').pop() + '; rename it first, or make this one by hand.');
          mkdir(path.resolve(root, ...bReal.split('/')));
        }
        if (finalPath !== bReal) mkdir(finalAbs);
      } else {
        if (!plan.parentOk && !plan.rootThere) throw fail('The folder this goes in isn\'t on Drive. Nothing was made.');
        mkdir(finalAbs);
      }
    }
    JOBF.run(req.type === 'rental' ? 'rental' : 'resale', finalAbs, true);   // the starter folders only (decision 23)

    // ---- Drive's real id
    const tries = Math.max(1, Math.ceil((o.linkMs || LINK_MS) / 1000));
    let url = null;
    for (let i = 0; i < tries && !url; i++) {
      try { url = o.driveLink(finalAbs, true); } catch (e) { url = null; }
      if (!url && i < tries - 1) await sleep(1000);
    }

    // ---- the place and the deal
    const cache = { places: await db.select('places', {}, '*'), buildings: await db.select('buildings', {}, '*') };
    let placeId = row ? row.place_id : null;
    if (!placeId) {
      const core = row ? (row.core || {}) : { address: req.address, unit: req.unit, city: req.town };
      const p = await PS.findOrMakePlace(db, cache, { core, market, devId: (place && place.dev_project_id) || null });
      placeId = p ? p.id : null;
    }
    const notes = [];
    let linked = null;
    if (row) {
      for (let attempt = 0; attempt < 2 && linked === null; attempt++) {
        const fresh = (await db.select('properties', { id: row.id }, '*'))[0];
        if (!fresh) { notes.push('The job isn\'t there any more.'); linked = false; break; }
        if (linkedAlready(fresh)) { notes.push('Someone linked this job to a folder meanwhile, so its link was left alone.'); linked = false; break; }
        try {
          await db.update('properties', { id: row.id }, { drive_folder: finalPath, folder_state: 'linked' }, { version: fresh.version });
          // source 'Helper' (0017 allows it), not the scan's 'folder': there is no sync run, so no run_id
          await db.insert('changes', [{ property_id: row.id, at: now().toISOString(), field: 'drive_folder', old_value: fresh.drive_folder || null, new_value: finalPath, source: 'Helper' }]);
          linked = true;
        } catch (e) {
          if (e.name !== 'ConflictError') throw e;
          if (attempt === 1) throw fail('Made the folder at ' + finalPath + ', but someone changed the job while it was made, so it wasn\'t linked. Link it from the job page.');
        }
      }
    }

    // ---- Asana, the quiet way (the switch ships off)
    let asana = null;
    if (row && row.asana_gid) {
      const sw = readSwitch(o.switchFile);
      if (sw.on || sw.only.indexOf(String(row.asana_gid)) !== -1) {
        try {
          const call = o.call && o.call();
          if (!call) asana = { skipped: 'No Asana token.' };
          else asana = await o.writeFolderStep(call, { taskGid: row.asana_gid, url, tick: sw.tick });
        } catch (e) { asana = { error: String(e.message).slice(0, 200) }; log('folder request ' + req.id + ': the Asana step failed: ' + e.message); }
      }
    }
    return { path: finalPath, url, place_id: placeId, asana, linked, notes };
  }

  async function runOne() {
    const req = await oldest();
    if (!req) return null;
    const mine = await claim(req);
    if (!mine) return { skipped: req.id };
    let r;
    try { r = await make(mine); }
    catch (e) {
      log('folder request ' + mine.id + ' failed: ' + e.message);
      await failed(mine, e.message);
      return { failed: mine.id, message: e.message };
    }
    // the folder exists now: a lost 'done' write must never turn into 'failed' (the row is taken back after 10 minutes and finishes)
    try {
      await setStatus(mine, { status: 'done', finished_at: now().toISOString(), message: r.notes.join(' ') || null,
        result: { path: r.path, url: r.url, place_id: r.place_id, asana: r.asana } });
    } catch (e) { log('folder request ' + mine.id + ': the folder ' + r.path + ' exists, but its done mark could not be written: ' + e.message); }
    log('made folder ' + r.path + (mine.start_listing === true ? ' (a listing was asked for; listings are not started from here yet)' : ''));
    return { done: mine.id, path: r.path };
  }

  /* a request left 'working' for more than 10 minutes (a helper that stopped, or a lost status write) goes back to waiting;
     started_at is set when a request is claimed (0033). The folder, if it was made, is adopted on the retry. */
  async function reclaim() {
    const cutoff = now().getTime() - STUCK_MS;
    const rows = await db.select('folder_requests', { status: 'working' }, '*');
    for (const r of rows) {
      const at = Date.parse(r.started_at);
      if (Number.isFinite(at) && at < cutoff) await db.update('folder_requests', { id: r.id, status: 'working' }, { status: 'waiting', started_at: null });
    }
  }

  function runAll() {
    if (running) { again = true; return running; }
    running = (async () => {
      const results = [];
      try {
        await reclaim();
        do {
          again = false;
          for (let i = 0; i < 20; i++) {
            const r = await runOne();
            if (!r) break;
            results.push(r);
          }
        } while (again);
      } catch (e) {
        // the table not there yet (0033 not run), or the database away: quiet until the next round
        if (e.status !== 404) log('folder requests could not be read: ' + e.message);
      } finally { running = null; }
      return results;
    })();
    return running;
  }

  async function recover() {
    try { await db.update('folder_requests', { status: 'working' }, { status: 'waiting', started_at: null }); }
    catch (e) { if (e.status !== 404) log('folder requests could not be recovered: ' + e.message); }
  }

  return {
    runOne, runAll, recover, make,
    poke() { runAll().catch(() => {}); return { ok: true }; },
    start(ms) { recover().then(() => runAll()); timer = setInterval(() => runAll(), ms || EVERY_MS); return timer; },
    stop() { clearInterval(timer); }
  };
}

let current = null;
function startMaker(cfg) {
  const db = require('./supabase.js').createClient(cfg);
  if (!db.ready()) return null;
  const AW = require('./asana-write.js');
  current = createMaker({
    db,
    driveRoot: 'G:\\Shared drives',
    driveLink: (abs, isFolder) => require('./drive-link.js').driveLink(abs, isFolder),
    switchFile: () => path.join(require('./config.js').home(), 'folder-asana.json'),   // its own small file, never config.json
    call: () => AW.folderCaller(cfg),
    writeFolderStep: AW.writeFolderStep,
    log: m => console.log(new Date().toISOString() + ' ' + m)
  });
  current.start();
  return current;
}
function poke() {
  if (!current) throw Object.assign(new Error('The helper has no account yet, so it can\'t make folders.'), { status: 503 });
  return current.poke();
}

module.exports = { createMaker, startMaker, poke, readSwitch, EVERY_MS, LINK_MS };
