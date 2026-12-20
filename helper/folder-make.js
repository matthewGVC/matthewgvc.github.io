/* ============================================================
   FOLDER MAKER — the helper makes a property's Drive folder by the rule (stage 9; 0033 folder_requests;
   decisions 21-26; docs/superpowers/plans/2026-12-11-stage-9-tiles-folders-cleanup.md, Architecture A).

     const m = createMaker({ db, driveRoot, driveLink, switchFile, call, writeFolderStep, sleep, now, log, listing })
     await m.runAll()     works through every waiting request, oldest first, one at a time
     m.poke()             starts runAll now (POST /folders/run)
     await m.recover()    a request left 'working' by a helper that stopped goes back to waiting (one that holds an Asana task
                          stays 'working' at step 'task' for finishTasks); runAll also takes back one left 'working' for more
                          than 10 minutes (never one at step 'task')
     await m.finishTasks() the listings whose task is made and whose listing was not there yet (only while one is waiting)
     m.start(ms)          recover, then runAll every ms (15 s)
     startMaker(cfg)      the real one, once the helper has its account

   One request: claim it (waiting -> working), work out the folder's name and path from the rule
   (assets/js/naming.js, place-folder.js, markets.js; the deal's own label when there is a deal), refuse anything
   unsafe, look for a folder already there (an exact one is adopted only if empty or holding starter folders; any
   other is a stop), make the place folder (and its NYC building folder when new) and the starter folders, wait up
   to 3 minutes for Drive's real id, record the place and link the deal, and (only while folder-asana.json lets it)
   do the quiet Asana step. Anything that stops it marks the request failed with the sentence that says why.

   A request may ask to start a listing (start_listing with a point_person; migration 0044, R6). While the switch
   (%USERPROFILE%\.gvc-helper\start-listing.json, read at use by asana-write.js) is off, or does not name the request's market,
   it is worked exactly as a folder-only one: the folder is made, no step, task_gid or listing_id is ever set and Asana is not
   called (for a market the file does not name the done row says the listing was not started). While it is on for the market
   (o.listing is given), the request goes through six steps, each written to the row's `step` so the page can show its three lines:
     1 refuse or adopt, before anything is made (asana-write.js checkBefore: an earlier request's task, a cached task, an older
       record of the address), 2 the folder (as below; a folder already there is kept, not a stop, and an earlier deal's folder at the
       same place is the folder), 3 ONE Asana task (asana-write.js createListingTask: step 'sending' first, then the post, then
       'task' with its gid), 4 the sync of that one task (asana-write.js syncOneTask) and a look for the listing it makes, 5 the
       folder linked to the new listing, 6 done (listing_id, step 'listing').
   A task that is made but whose listing has not appeared stays 'working' at step 'task'; finishTasks() (the top of each runAll)
   finishes it when the listing shows up and fails it after 30 minutes, and recover() and reclaim() leave it alone. This file
   holds no Asana call: the creator is reached through asana-write.js.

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
const AW = require('./asana-write.js');
const CK = require('./backfill/check.js');
const PS = require('./place-store.js');
const JOBF = require('../scripts/job-folders.js');

const EVERY_MS = 15 * 1000;
// a new folder's real Drive id comes about a minute after it is made: wait for it (piece-build.js does the same)
const LINK_MS = 3 * 60 * 1000;
// a request 'working' longer than this was left by a helper that stopped: runAll takes it back
const STUCK_MS = 10 * 60 * 1000;
const DEV_MSG = 'Developments and their houses are made by hand.';
// a task that is made but whose listing has not appeared: finishTasks fails it this long after it was claimed (the in-line phase is up to
// 520 s of it, then one full 15-minute plain read (asana-events.js PLAIN_EVERY), a plain run and a margin)
const TASK_WAIT_MS = 30 * 60 * 1000;
const LOOKUPS = 6, LOOKUP_MS = 5000;
const NOT_ON = 'The listing was not started: starting listings is not on for this market.';
const NOT_APPEARED = 'The Asana task is made but the listing has not appeared. Ask Matt.';
// why the sync left the new task unlinked, in plain words
const UNLINKED = { 'same address': 'The task is made, but another listing in the workspace already holds this address, so the new one was not linked. Ask Matt.',
  'more than one job at this address': 'The task is made, but more than one listing here could be it, so it was not linked. Ask Matt.',
  'no street number': 'The task is made, but its address has no street number, so it was not linked. Ask Matt.' };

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

  /* link a folder to a listing's row (tried again once when someone changed the row meanwhile): the one place a folder is linked to a
     job, used for a deal asked about by id and for a listing started here (step 5) → { linked, notes } */
  async function linkRow(row, finalPath) {
    const notes = [];
    let linked = null;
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
    return { linked, notes };
  }

  /* the quiet Asana step on a task (the switch ships off): the Drive Link fill, and the tick only when `mayTick` and the file says so */
  async function quiet(req, taskGid, url, mayTick) {
    const sw = readSwitch(o.switchFile);
    if (!(sw.on || sw.only.indexOf(String(taskGid)) !== -1)) return null;
    try {
      const call = o.call && o.call();
      if (!call) return { skipped: 'No Asana token.' };
      return await o.writeFolderStep(call, { taskGid, url, tick: mayTick && sw.tick });
    } catch (e) { log('folder request ' + req.id + ': the Asana step failed: ' + e.message); return { error: String(e.message).slice(0, 200) }; }
  }

  /* `L` (a request that starts a listing) is { before(place) → the earlier deal's { path, url } or null }: it runs before anything is
     made, and a folder already at the exact path is kept as it is (nothing made, moved or renamed) instead of being a stop */
  async function make(req, L) {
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
    // ---- a listing's step 1: refuse, or adopt, before anything is made; an earlier deal's folder at this place is the folder
    const earlier = L ? await L.before(place) : null;

    let finalPath, finalAbs, url = null;
    if (earlier) {
      // the earlier deal's folder must really be there before an Asana task is made for it
      if (!fs.existsSync(root) || !fs.existsSync(path.resolve(root, ...String(earlier.path).split(/[\\/]+/).filter(Boolean))))
        throw fail('The folder for this address could not be found on the drive. Ask Matt.');
      finalPath = earlier.path; url = earlier.url || null;
    }
    else {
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
      let adopted = null, keep = false;
      if (exactReal) {
        if (!onlyStarters(path.resolve(root, ...exactReal.split('/')))) {
          if (!L) throw fail('There\'s already a folder here: ' + exactReal + '. Nothing was made.');
          // ...unless some deal (any side, any place) already owns that folder: then it is not ours to keep
          if (L.owned && L.owned(exactReal)) throw fail('There\'s already a folder here: ' + exactReal + '. Nothing was made.');
          keep = true;   // a listing keeps the folder that is there: no mkdir, no starter folders, nothing moved or renamed
        }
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
      finalPath = adopted || plan.path; finalAbs = path.resolve(root, ...finalPath.split('/'));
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
      if (!keep) JOBF.run(req.type === 'rental' ? 'rental' : 'resale', finalAbs, true);   // the starter folders only (decision 23)

      // ---- Drive's real id
      const tries = Math.max(1, Math.ceil((o.linkMs || LINK_MS) / 1000));
      for (let i = 0; i < tries && !url; i++) {
        try { url = o.driveLink(finalAbs, true); } catch (e) { url = null; }
        if (!url && i < tries - 1) await sleep(1000);
      }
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
    if (row) { const x = await linkRow(row, finalPath); linked = x.linked; notes.push.apply(notes, x.notes); }

    // ---- Asana, the quiet way (the switch ships off)
    const asana = row && row.asana_gid ? await quiet(req, row.asana_gid, url, true) : null;
    return { path: finalPath, url, place_id: placeId, asana, linked, notes };
  }

  /* ---------- start a listing (R6): the steps after the folder, and the pieces they share ---------- */
  const LS = o.listing || null;
  let watch = false;   // a request is waiting at step 'task': finishTasks reads only while this is set

  /* the switch for a request: 'on' (a listing is made), 'market' (it is on, but not for this market) or 'off' */
  function startMode(req) {
    if (req.start_listing !== true || !LS) return 'off';
    const sw = (LS.switch && LS.switch()) || { on: false, markets: [] };
    if (!sw || sw.on !== true) return 'off';
    return (sw.markets || []).indexOf(req.market) !== -1 ? 'on' : 'market';
  }

  /* the listing the sync made from the task, 6 looks 5 seconds apart */
  async function listingOf(gid) {
    for (let i = 0; i < LOOKUPS; i++) {
      const rows = await db.select('properties', { asana_gid: String(gid) }, '*', { limit: 1 });
      if (rows && rows[0]) return rows[0];
      if (i < LOOKUPS - 1) await sleep(LOOKUP_MS);
    }
    return null;
  }

  /* steps 5 and 6's work: the folder linked to the new row (when it ends with none), the Drive Link filled when it was left out of the
     create call, and the result a done row carries */
  async function finish(req, row, folder, sentLink) {
    const notes = [];
    if (!row.drive_folder && folder.path) { const x = await linkRow(row, folder.path); notes.push.apply(notes, x.notes); }
    const asana = !sentLink && folder.url ? await quiet(req, req.task_gid, folder.url, false) : null;
    return { path: folder.path, url: folder.url || null, place_id: row.place_id || folder.place_id || null, asana, listing_id: row.id, notes };
  }
  const doneRow = (r, extra) => Object.assign({ status: 'done', finished_at: now().toISOString(), message: r.notes.join(' ') || null,
    result: { path: r.path, url: r.url, place_id: r.place_id, asana: r.asana } }, extra || {});

  /* the earlier deal's folder at this place: any row there that is not buy-side and has a folder (the sync's newestOn skips buy-side rows
     the same way), as { path, url } */
  function earlierFolder(props, place) {
    if (!place || !place.id) return null;
    const mine = (props || []).filter(p => p.place_id === place.id && p.side !== 'buy' && p.drive_folder)[0];
    if (!mine) return null;
    let url = null;
    try { url = o.driveLink(path.resolve(root, ...String(mine.drive_folder).split('/')), true) || null; } catch (e) { url = null; }
    return { path: mine.drive_folder, url };
  }

  async function makeListing(mine) {
    const S = AW.START_SAY, call = LS.call && LS.call();
    if (!call) throw fail(S.noSignIn);
    const pattern = AW.addressPattern(mine.address);
    if (!pattern) throw fail(S.noNumber);
    const project = LS.project && LS.project(mine.market);
    if (!project) throw fail(S.noProject);
    let task = mine.task_gid ? { gid: String(mine.task_gid), own: true } : null, sentLink = false;
    let allProps = [];
    const normPath = x => String(x || '').replace(/\\/g, '/').replace(/\/+/g, '/').replace(/\/$/, '').toLowerCase();
    const owned = pth => allProps.some(p => p.drive_folder && normPath(p.drive_folder) === normPath(pth));
    const before = async place => {
      const b = AW.makeBudget(LS.checkMs || 30000);
      const read = p => b.race(p);
      const rows = {
        requests: await read(db.select('folder_requests', { market: mine.market, start_listing: true }, 'id,market,address,unit,type,status,step,task_gid,asked_at', { order: 'asked_at.desc', limit: 20 })),
        properties: await read(db.select('properties', { market: mine.market }, 'id,place_id,kind,stage,side,asana_gid,drive_folder,address:core->>address,unit:core->>unit,city:core->>city,driveLink:core->>driveLink', { where: ['core->>address=ilike.' + pattern], limit: 200 })),
        tasks: await read(db.select('asana_tasks', { project_gid: String(project), kind: 'listing', ignored: false }, 'gid,name,section,fields,modified_at,property_id,ignored', { where: ['name=ilike.' + pattern], order: 'modified_at.desc', limit: 200 }))
      };
      allProps = rows.properties || [];
      const earlier = earlierFolder(rows.properties, place);
      const found = await AW.checkBefore(call, mine, rows, { budget: b, now, driveLink: earlier && earlier.url });
      if (found.adopt) {
        task = found.adopt;
        // whenever a task is adopted it is saved on this row first, so finishTasks and recover find it after a stop
        if (!found.adopt.own) {
          try { await setStatus(mine, { task_gid: task.gid, step: 'task' }); } catch (e) { throw fail(S.unsaved); }
          mine.task_gid = task.gid;
        }
        watch = true;
      }
      return earlier;
    };
    const r = await make(mine, { before, owned });
    // step 2 done: the path and link are kept on the row, where finishTasks reads them after a stop
    await setStatus(mine, task ? { result: { partial: true, path: r.path, url: r.url } } : { step: 'folder', result: { partial: true, path: r.path, url: r.url } });
    // step 3: the task, once and only once
    if (!task) {
      const sw = readSwitch(o.switchFile);
      const made = await AW.createListingTask(call, { req: mine, project, countFile: LS.countFile, dailyCap: LS.dailyCap, driveLink: sw.on === true && r.url ? r.url : null,
        now, log, initials: LS.initials, roster: LS.roster, budgetMs: LS.readMs,
        onSending: () => setStatus(mine, { step: 'sending' }),
        onCreated: gid => setStatus(mine, { task_gid: gid, step: 'task' }),
        onReset: () => setStatus(mine, { step: 'folder' }) });
      task = { gid: made.gid }; sentLink = made.sentLink;
      mine.task_gid = task.gid;
      watch = true;
    }
    // step 4: the sync of that one task, then the listing it made
    const sy = await AW.syncOneTask({ gid: task.gid, market: mine.market, sync: LS.sync, runAsana: LS.runAsana, slotMs: LS.slotMs, syncMs: LS.syncMs });
    const unlinked = sy.res && Array.isArray(sy.res.unlinked) ? sy.res.unlinked.find(u => u && String(u.gid) === String(task.gid)) : null;
    if (unlinked) throw fail(UNLINKED[unlinked.why] || 'The task is made, but the workspace could not make a listing of it (' + String(unlinked.why || 'no reason given').slice(0, 80) + '). Ask Matt.');
    // a sync that timed out leaves the task for finishTasks; one that threw or said not ok may still have been overtaken, so look
    const row = sy.slow ? null : await listingOf(task.gid);
    if (!row) { log('a listing was asked for at ' + r.path + ' and its task is made; the listing has not appeared yet'); return { pending: true, path: r.path }; }
    const f = await finish(mine, row, { path: r.path, url: r.url, place_id: r.place_id }, sentLink);
    return Object.assign(f, { listing: true });
  }

  async function runOne() {
    const req = await oldest();
    if (!req) return null;
    const mine = await claim(req);
    if (!mine) return { skipped: req.id };
    let r;
    const mode = startMode(mine);
    try {
      r = mode === 'on' ? await makeListing(mine) : await make(mine);
      if (mode === 'market') r.notes.push(NOT_ON);
    } catch (e) {
      log('folder request ' + mine.id + ' failed: ' + e.message);
      await failed(mine, mode === 'on' && e.status !== 409 && !('said' in e) ? 'Something went wrong on this computer, so the listing was not finished. Try again, or ask Matt.' : e.message);
      return { failed: mine.id, message: e.message };
    }
    if (r.pending) return { working: mine.id, path: r.path };
    // the folder exists now: a lost 'done' write must never turn into 'failed' (the row is taken back after 10 minutes and finishes)
    try { await setStatus(mine, doneRow(r, r.listing ? { listing_id: r.listing_id, step: 'listing' } : null)); }
    catch (e) { log('folder request ' + mine.id + ': the folder ' + r.path + ' exists, but its done mark could not be written: ' + e.message); }
    log('made folder ' + r.path + (r.listing ? ' and started its listing' : mine.start_listing === true ? ' (a listing was asked for, and was not started)' : ''));
    return { done: mine.id, path: r.path };
  }

  /* the listings whose task is made and whose listing was not there when the request was worked: one read of the 'working' rows (never
     more than 20), only while one is waiting; for each, one read of properties by the task's gid, and nothing from Asana but step 5's
     Drive Link fill. It never syncs: the one-minute events check or the plain read makes the listing. */
  async function finishTasks() {
    if (!watch) return [];
    const rows = (await db.select('folder_requests', { status: 'working', start_listing: true }, '*', { limit: 20 })).filter(r => r.step === 'task' && r.task_gid);
    const out = [];
    let open = 0;
    for (const r of rows) {
      const found = ((await db.select('properties', { asana_gid: String(r.task_gid) }, '*', { limit: 1 })) || [])[0];
      const res = r.result || {};
      if (found && res.partial && res.path) {
        const f = await finish(r, found, { path: res.path, url: res.url || null }, false);
        await setStatus(r, doneRow(f, { listing_id: found.id, step: 'listing' }));
        log('made folder ' + res.path + ' and started its listing');
        out.push({ done: r.id, path: res.path });
      } else if (found) {
        // the folder step never finished (the app stopped between adopting the task and making the folder): work the request again; its task is kept
        await db.update('folder_requests', { id: r.id, status: 'working' }, { status: 'waiting', started_at: null });
      } else {
        const t = Date.parse(r.started_at) || Date.parse(r.asked_at);
        if (Number.isFinite(t) && now().getTime() - t > TASK_WAIT_MS) { await failed(r, NOT_APPEARED); out.push({ failed: r.id }); }
        else open++;
      }
    }
    if (!open) watch = false;
    return out;
  }

  /* a request left 'working' for more than 10 minutes (a helper that stopped, or a lost status write) goes back to waiting;
     started_at is set when a request is claimed (0033). The folder, if it was made, is adopted on the retry. A listing whose task is
     made (step 'task') is never taken back: it may wait half an hour for its listing, and finishTasks decides its end. */
  async function reclaim() {
    const cutoff = now().getTime() - STUCK_MS;
    const rows = await db.select('folder_requests', { status: 'working' }, '*');
    for (const r of rows) {
      if (r.step === 'task') continue;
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
        try { await finishTasks(); } catch (e) { log('listings waiting for their task could not be looked at: ' + e.message); }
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

  /* a request left 'working' by an app that stopped goes back to waiting, except a listing that holds an Asana task: it stays 'working' at
     step 'task' for finishTasks (a task is never made twice), and this one read is what sets finishTasks's flag at start */
  async function recover() {
    try {
      const rows = await db.select('folder_requests', { status: 'working' }, 'id,start_listing,task_gid,step');
      for (const r of rows) {
        if (r.start_listing === true && r.task_gid) { watch = true; continue; }
        await db.update('folder_requests', { id: r.id, status: 'working' }, { status: 'waiting', started_at: null });
      }
    } catch (e) { if (e.status !== 404) log('folder requests could not be recovered: ' + e.message); }
  }

  return {
    runOne, runAll, recover, make, finishTasks, listing: LS,
    poke() { runAll().catch(() => {}); return { ok: true }; },
    start(ms) { recover().then(() => runAll()); timer = setInterval(() => runAll(), ms || EVERY_MS); return timer; },
    stop() { clearInterval(timer); }
  };
}

let current = null;
function startMaker(cfg) {
  const db = require('./supabase.js').createClient(cfg);
  if (!db.ready()) return null;
  const home = cfg.home || require('./config.js').home();
  current = createMaker({
    db,
    driveRoot: 'G:\\Shared drives',
    driveLink: (abs, isFolder) => require('./drive-link.js').driveLink(abs, isFolder),
    switchFile: () => path.join(require('./config.js').home(), 'folder-asana.json'),   // its own small file, never config.json
    call: () => AW.folderCaller(cfg),
    writeFolderStep: AW.writeFolderStep,
    log: m => console.log(new Date().toISOString() + ' ' + m),
    // a listing is made only while start-listing.json says on for the request's market (read at use, never cached)
    listing: {
      switch: () => AW.readStartSwitch(AW.startSwitchFile(home)),
      project: market => cfg.asana && cfg.asana.listings && cfg.asana.listings[market],
      call: () => AW.creatorCaller(cfg),
      sync: (gid, market) => require('./asana-sync.js').syncNow({ cfg, client: db, kind: 'events', gids: { [gid]: market } }),
      countFile: path.join(home, 'start-listing-count.json'),
      dailyCap: AW.START_DAILY
    }
  });
  current.start();
  return current;
}
function poke() {
  if (!current) throw Object.assign(new Error('The helper has no account yet, so it can\'t make folders.'), { status: 503 });
  return current.poke();
}

module.exports = { createMaker, startMaker, poke, readSwitch, EVERY_MS, LINK_MS };
