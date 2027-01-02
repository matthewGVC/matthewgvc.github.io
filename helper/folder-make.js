/* ============================================================
   FOLDER MAKER — the helper makes a property's Drive folder by the rule (stage 9; 0033 folder_requests;
   decisions 21-26; docs/superpowers/plans/2026-12-11-stage-9-tiles-folders-cleanup.md, Architecture A).

     const m = createMaker({ db, driveRoot, driveLink, switchFile, call, writeFolderStep, sleep, now, log, listing })
     await m.runAll()     works through every waiting request, oldest first, one at a time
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
       record of the address; and a live listing of this home under another spelling), 2 the folder (when the home already has one, a
       clean year folder inside it: below), 3 ONE Asana task (asana-write.js createListingTask: step 'sending' first, then the post, then
       'task' with its gid), 4 the sync of that one task (asana-write.js syncOneTask) and a look for the listing it makes, 5 the
       folder linked to the new listing (in place of the one the sync copied from the earlier listing, never one a person linked) and, where Asana has no
       Point Person field (New Jersey, Florida), the person chosen saved as its agent when it has none, 6 done (listing_id, step 'listing').
   A task that is made but whose listing has not appeared stays 'working' at step 'task'; finishTasks() (the top of each runAll)
   finishes it when the listing shows up and fails it after 30 minutes, and recover() and reclaim() leave it alone. This file
   holds no Asana call: the creator is reached through asana-write.js.

   A home that comes back gets a clean folder of its own inside its old one ("5A/2026 listing", a rental "5A/2026 rental";
   R7, D166; fresh-folder.js has the rules). Two doors: Start a listing (above), and a request with fresh_folder (migration
   0049) for a listing in Prep that is already here (makeFresh). freshPlace() picks the old folder for both: the linked one, or
   the one at the rule's path when it holds something, or a single similar one that is safely this home; none, and the plain
   folder is made as ever; one that is not surely this one home's is a stop, in words. The listing is then pointed at the new
   folder in one write that also starts a new `scan` ({ folderUrl, fresh: { since, earlierUrl, own } }). A plain request that stops at
   an old folder these rules would accept says so in result.existing, so the job page can offer a fresh one inside it.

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
const NT = require('./notices.js');
const CK = require('./backfill/check.js');
const PS = require('./place-store.js');
const FF = require('./fresh-folder.js');
const DS = require('../assets/js/dev-start.js');
const GP = require('../assets/js/places.js');
const JOBF = require('../scripts/job-folders.js');
const ADDR = require('../assets/js/address-aliases.js');
const MAP = require('../assets/js/asana-map.js');
const LINK = require('./asana/link.js');
const NEAR = require('../assets/js/near-home.js');
const { nearData, nearStop } = require('./near-check.js');
const { knownHomes } = require('./asana/homes.js');

const EVERY_MS = 15 * 1000;
// a new folder's real Drive id comes about a minute after it is made: wait for it (piece-build.js does the same)
const LINK_MS = 3 * 60 * 1000;
// a request 'working' longer than this was left by a helper that stopped: runAll takes it back
const STUCK_MS = 10 * 60 * 1000;
const OTHER_MARKET = 'This listing is in a different market from the one that was asked for. Reload the page and try again.';
const NOT_NOW = 'Whoever asked for this can\'t start jobs in this market now, so it was stopped.';   // no "Nothing was made": one taken up again after a restart may have its folder
const DEV_MSG = 'Developments and their houses are made by hand.';
// a task that is made but whose listing has not appeared: finishTasks fails it this long after it was claimed (the in-line phase is up to
// 520 s of it, then one full 15-minute plain read (asana-events.js PLAIN_EVERY), a plain run and a margin)
const TASK_WAIT_MS = 30 * 60 * 1000;
// how often a fresh folder's last steps are tried once the listing is on it, before the request ends as failed
const FRESH_TRIES = 3;
const RECLAIM_MS = 60 * 1000;
const LOOKUPS = 6, LOOKUP_MS = 5000;
const NOT_ON = 'The listing was not started: starting listings is not on for this market.';
const PITCH_NOT_ON = 'Adding a pitch is not on for this market. Nothing was made.';
const NOT_APPEARED = 'The Asana task is made but the listing has not appeared. Ask Matt.';
// why the sync left the new task unlinked, in plain words
const UNLINKED = { 'same address': 'The task is made, but another listing in the workspace already holds this address, so the new one was not linked. Ask Matt.',
  'more than one job at this address': 'The task is made, but more than one listing here could be it, so it was not linked. Ask Matt.',
  'no street number': 'The task is made, but its address has no street number, so it was not linked. Ask Matt.' };

// a fresh folder's stops (D166); fresh-folder.js has the ones about the folder itself
const NOT_PREP = 'Only a listing in Prep gets a fresh folder. Nothing was made.';
const FILES_OPEN = 'Files are being sorted into this listing\'s folder. Nothing was changed. Try again in a few minutes.';   // file_marks (0096)
const PIECE_OPEN = 'A piece is being made for this listing. Nothing was changed. Try again when it is done.';
const UNFINISHED = 'The fresh folder is made and the listing is on it, but the last step did not finish. Ask Matt.';
const RELINKED = 'The listing\'s folder was changed while this was being made, so it was left alone. Try again.';
// what the one read of a market's listings and pitches takes: enough to tell whose folder is whose
const HOME_COLS = 'address:core->>address,unit:core->>unit,city:core->>city';
const PROP_COLS = 'id,slug,label,market,place_id,side,stage,kind,asana_gid,dev_project_id,drive_folder,folder_state,created_at,' + HOME_COLS;
const PITCH_COLS = 'id,slug,label,market,drive_folder,folder_state,created_at,' + HOME_COLS;

const fail = FF.fail;
const lc = s => String(s == null ? '' : s).toLowerCase();
const tidy = FR.tidy;
const linkedAlready = FF.linked;

/* a town's own name as the US Census has it (the Track record map's outlines), or null: what a new town folder may be called */
function officialTown(market, town) {
  const areas = (require('../assets/js/deal-map-data.js')[market] || {}).areas || [], key = CK.townLetters(town), hit = key ? areas.find(a => a.n && CK.townLetters(a.n) === key) : null;
  return hit ? hit.n : null;
}

/* a segment that must never reach a path: dot-dot, a separator, a drive letter, a control character, a name Windows
   refuses, a trailing dot or space, a paperwork word. path and town: as GVC_FOLDER_REQUEST.paperPart takes them */
function unsafeSegment(seg, path, town) {
  const s = String(seg);
  return !s || s.indexOf('..') !== -1 || /[\\/:<>|*?"\x00-\x1f]/.test(s) || /[. ]$/.test(s) || /^\s/.test(s) || FR.paperPart(s, path, town);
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

/* where a switch file lives, and what it says: { on, only }, never throws (missing or unreadable means off) */
function readSwitch(file) {
  const off = { on: false, only: [] };
  try {
    const j = JSON.parse(fs.readFileSync(typeof file === 'function' ? file() : file, 'utf8'));
    return { on: j.on === true, only: Array.isArray(j.only) ? j.only.map(String) : [] };
  } catch (e) { return off; }
}

const STEP_EVERY_MS = 60000, STEP_WAIT_MS = 30 * 60000;   // the wait for Asana's checklist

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
  async function failed(req, msg, more) {
    try { await setStatus(req, Object.assign({ status: 'failed', finished_at: now().toISOString(), message: String(msg || 'It stopped.').slice(0, 500) }, more || {})); }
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
     job, used for a deal asked about by id, for a listing started here (step 5) and for a fresh folder. `x`, all optional:
       may(fresh)      may this row be linked (default: only one with no folder)? It may throw its own sentence
       patch(fresh)    more columns for the same write; log(fresh) more `changes` rows for it
       conflict        the sentence when the row was changed twice under it
     → { linked, notes } */
  async function linkRow(row, finalPath, x) {
    x = x || {};
    const notes = [];
    let linked = null;
    for (let attempt = 0; attempt < 2 && linked === null; attempt++) {
      const fresh = (await db.select('properties', { id: row.id }, '*'))[0];
      if (!fresh) { notes.push('The listing isn\'t there any more.'); linked = false; break; }
      if (!(x.may ? await x.may(fresh) : !linkedAlready(fresh))) { notes.push('Someone linked this listing to a folder meanwhile, so its link was left alone.'); linked = false; break; }
      const patch = Object.assign({ drive_folder: finalPath, folder_state: 'linked' }, x.patch ? await x.patch(fresh) : {});
      const log1 = folderChanges(row.id, fresh.drive_folder, finalPath).concat(x.log ? x.log(fresh) : []);
      try {
        await db.update('properties', { id: row.id }, patch, { version: fresh.version });
        await db.insert('changes', log1);
        linked = true;
      } catch (e) {
        if (e.name !== 'ConflictError') throw e;
        if (attempt === 1) throw fail(x.conflict || 'Made the folder at ' + finalPath + ', but someone changed the listing while it was made, so it wasn\'t linked. Link it from the listing\'s page.');
      }
    }
    return { linked, notes };
  }
  // source 'Helper' (0017 allows it), not the scan's 'folder': there is no sync run, so no run_id
  const change = (id, field, was, is) => ({ property_id: id, at: now().toISOString(), field, old_value: was, new_value: is, source: 'Helper' });
  const folderChanges = (id, was, is) => [change(id, 'drive_folder', was || null, is)];

  /* the quiet Asana step on a task (the switch ships off): the Drive Link fill, over `replaces`, the old folder's link, too, when it is
     given */
  async function quiet(req, taskGid, url, replaces) {
    const sw = readSwitch(o.switchFile);
    if (!(sw.on || sw.only.indexOf(String(taskGid)) !== -1)) return null;
    try {
      const call = o.call && o.call();
      if (!call) return { skipped: 'No Asana token.' };
      // a person's press; the nightly scan has counted its own before it asked (scan.js)
      return await o.writeFolderStep(NT.telling(call, NT.press('a folder')), Object.assign({ taskGid, url }, replaces ? { replaces } : {}));
    } catch (e) { log('folder request ' + req.id + ': the Asana step failed: ' + e.message); return { error: String(e.message).slice(0, 200) }; }
  }

  /* the listing's "Create New Folder in Teams Files" (0070): its folder is made and linked, so the step is really done. Asana may still be making the
     checklist, so the wait is kept here: one read of the task's steps a minute, for half an hour, and no read of the database. A restart forgets it and
     the step stays open, which harms nothing. The tick is a row of the queue (queue_folder_step), sent and undone like every other. */
  const steps = new Map();
  let stepping = false;
  const stepsOn = market => { const sw = o.stepSwitch && o.stepSwitch(); return !!sw && sw.on === true && sw.markets.indexOf(market) !== -1; };
  function waitStep(p, url) {
    if (!url || !p || !p.asana_gid || MK.asanaAdds({ market: p.market, side: 'list', asana: { fields: { '🗓️ Exclusive Date': '' } } }, 'Prep') === false || !stepsOn(p.market)) return;
    steps.set(p.id, { gid: String(p.asana_gid), url, market: p.market, until: now().getTime() + STEP_WAIT_MS, next: 0 });
  }
  async function lookSteps() {
    if (stepping || !steps.size) return;
    stepping = true;
    try {
      for (const [id, s] of steps) {
        const t = now().getTime();
        if (t > s.until || !stepsOn(s.market)) { steps.delete(id); continue; }
        if (t < s.next) continue;
        s.next = t + STEP_EVERY_MS;
        try {
          const call = o.call && o.call(), r = call ? await o.findFolderStep(call, { taskGid: s.gid, url: s.url }) : { no: 'no Asana token' };
          if (r.wait) continue;
          if (r.step) await db.rpc('queue_folder_step', { p_property: id, p_gid: r.step.gid, p_name: r.step.name });
          else log('the folder step of listing ' + id + ' is left as it is: ' + r.no);
          steps.delete(id);
        } catch (e) { log('the folder step of listing ' + id + ' could not be looked at: ' + e.message); }   // asked again in a minute
      }
    } finally { stepping = false; }
  }

  const linkOf = p => { try { return o.driveLink(path.resolve(root, ...FF.slashes(p).split('/')), true) || null; } catch (e) { return null; } };
  /* Drive's real id for a folder just made */
  async function awaitLink(p) {
    const tries = Math.max(1, Math.ceil((o.linkMs || LINK_MS) / 1000));
    for (let i = 0; i < tries; i++) {
      const url = linkOf(p);
      if (url) return url;
      if (i < tries - 1) await sleep(1000);
    }
    return null;
  }

  /* where the rule puts this home, checked safe. c = { market, type, name, town } */
  async function rulePath(D, c) {
    const m = mkt.get(c.market);
    if (!m || typeof m.needsTownFolder !== 'boolean' || typeof m.buildingFolders !== 'boolean') throw fail('The folder rule for ' + (c.market || 'this market') + ' isn\'t known here. Nothing was made.');
    if (!fs.existsSync(path.join(root, m.drive))) throw fail('Google Drive isn\'t there (no ' + m.drive + '), so nothing was made.');
    let plan = await FW.planPlace(D, { market: c.market, type: c.type, name: c.name, town: c.town }, mkt);
    if (!plan.ok) throw fail(/town/i.test(plan.why || '') ? 'This listing has no town (Asana\'s City/Hood), and a New Jersey resale is filed under its town. Nothing was made.' : (plan.why || 'The folder can\'t be told.') + ' Nothing was made.');
    let newTown = null;
    if (plan.townMissing) {   // the town's folder under another spelling ("Wall Township" for Wall), else a new one, for a real town only: a typing slip never makes a folder
      if (!plan.rootThere || !plan.rootCount) throw fail('The ' + plan.root + ' folder looks empty, so Drive may still be loading. Nothing was made. Try again in a few minutes.');
      const key = CK.townLetters(plan.town), there = !key ? [] : fs.readdirSync(path.resolve(root, ...m.folders.resale.split('/')), { withFileTypes: true }).filter(e => e.isDirectory() && CK.townLetters(e.name) === key).map(e => e.name);
      // two towns of one name (Chatham Borough and Chatham Township): which one is never guessed, and neither goes in the other's folder
      if (key && CK.sharedName(plan.town)) throw fail('New Jersey has more than one town called ' + officialTown(c.market, plan.town) + ', and there\'s no folder named ' + plan.town + '. Nothing was made. Ask Matt to make the town\'s folder, or to say which one to use.');
      if (there.length > 1) throw fail('There is more than one folder for ' + plan.town + ': ' + there.join(' and ') + '. Nothing was made. Ask Matt which one to use.');
      if (!there.length) newTown = officialTown(c.market, plan.town);
      if (!there.length && !newTown) throw fail('There\'s no ' + plan.town + ' folder yet, and it isn\'t on the list of ' + (c.market === 'NJ' ? 'New Jersey' : c.market) + ' towns. Nothing was made. Check the town\'s spelling. If it is right, ask Matt to make the folder.');
      plan = await FW.planPlace(D, { market: c.market, type: c.type, name: c.name, town: there[0] || newTown }, mkt);
      if (!plan.ok || (!newTown && plan.townMissing)) throw fail('The town\'s folder can\'t be told. Nothing was made.');
      plan.newTown = newTown;
    }
    const rootSegs = (m.needsTownFolder && c.type === 'resale' ? m.folders.resale : plan.root).split('/').length;
    const segs = plan.path.split('/');
    // path safety, on the strings actually used to build the path
    const byTown = m.needsTownFolder && c.type === 'resale';
    segs.slice(rootSegs).forEach((sg, i) => { if (unsafeSegment(sg, plan.path, byTown && i === 0)) throw fail('"' + sg + '" can\'t be used in a folder name. Make this folder by hand.'); });
    const abs = path.resolve(root, ...segs), marketAbs = path.resolve(root, m.drive);
    if (abs.indexOf(marketAbs + path.sep) !== 0) throw fail('That folder would land outside ' + m.drive + '. Nothing was made.');
    if (!plan.rootThere) throw fail('The ' + plan.root + ' folder isn\'t on Drive, so nothing was made.');
    return { m, plan, rootSegs };
  }

  /* the home's plain folder (mkdir only), or the empty one already there; `all` is every similar folder found */
  function makePlain(m, plan, adopted, all) {
    const finalPath = adopted || plan.path, finalAbs = path.resolve(root, ...finalPath.split('/'));
    checkParents(finalAbs);
    if (adopted) return finalPath;
    if (m.buildingFolders) {
      const bReal = plan.buildingExists || plan.building;
      if (!plan.buildingExists) {
        if (plan.twins.length) throw fail('This building has more than one folder: ' + plan.twins.join(' and ') + '. Nothing was made. Ask Matt which one to use.');
        const depth = WHERE.NYC_ROOT.split('/').length + 1;
        const odd = all.find(p => p.split('/').length === depth && lc(p.split('/').pop()) !== lc(plan.building.split('/').pop()));
        if (odd) throw fail('The building folder is named ' + odd.split('/').pop() + '; rename it first, or make this one by hand.');
        mkdir(path.resolve(root, ...bReal.split('/')));
      }
      if (finalPath !== bReal) mkdir(finalAbs);
    } else {
      if (!plan.parentOk && !plan.rootThere) throw fail('The folder this goes in isn\'t on Drive. Nothing was made.');
      if (plan.newTown) mkdir(path.dirname(finalAbs));
      mkdir(finalAbs);
    }
    return finalPath;
  }
  const nearOpts = market => ({ market, state: (mkt.get(market) || {}).name, readings: FR.readings, streetsOf: DS.streetsOf, sameTown: GP.sameTown });
  // a task by this home's exact name that checkBefore takes or stops at; any other is asked about
  const covers = (home, market) => t => LINK.sameHome(Object.assign({}, t, { market }), home, tidy(home.town)) && MAP.isGvcListing(t) && !!LINK.saleRentOf(t) && LINK.ACTIVE.concat('Pitch').indexOf(MAP.stageOf(t).stage) !== -1;
  const realPath = (D, p) => FW.resolveCI(D, path.posix.dirname(p), [path.posix.basename(p)]);
  const startersIn = p => onlyStarters(path.resolve(root, ...p.split('/')));

  /* ---------- a clean year folder for a home that comes back (R7, D166; fresh-folder.js) ---------- */
  const freshYear = req => FR.nyYear(req.asked_at);
  /* every listing and pitch of the market, once a request: whose folder is whose */
  async function marketRows(market) {
    return { props: await db.select('properties', { market }, PROP_COLS), pitches: await db.select('pitches', { market }, PITCH_COLS) };
  }
  /* a folder that may be this home's, spelled or named a way the rule doesn't know ("3G Smith" for 3G): the person says it is another home's (different_from), or
     that it is this one's (same_folder: a clean year folder then goes inside it, as in any home's own), and until then nothing is made. → the one to use, or null.
     c = { market, type, home, rows, req } */
  async function nearFolder(D, c) {
    const near = await FW.nearFolders(D, c), use = c.req.same_folder && near.find(f => f.same && lc(f.path) === lc(c.req.same_folder));
    if (use) return use.path;
    nearStop(near, c.req);
    return null;
  }
  /* the home's old folder on the drive when none is linked: the one at the rule's path when it holds more than starter folders, else a
     single similar one that is safely this home. → { base (or null), m, plan, adopted, all }; anything unsure throws */
  async function olderFolder(D, c) {
    const { m, plan, rootSegs } = await rulePath(D, c);
    const exact = await realPath(D, plan.path);
    // files already in a folder no listing is on, at an address another town has a home at too: whose they are can't be told, unless the
    // folder is filed under a town (R11)
    const whose = h => {
      if (c.otherTown && !tidy((FF.folderHome(c.market, h) || {}).town) && !startersIn(h) && !c.rows.some(r => linkedAlready(r) && FF.under(r.drive_folder, h)))
        throw fail('There is already a folder with files in it at ' + h + ', and it may belong to the home at this address in ' + c.otherTown + '. Nothing was made. Ask Matt to make this one by hand.');
    };
    if (exact && !startersIn(exact)) { whose(exact); FF.oneHome(c, exact); return { base: exact, m, plan }; }
    const ex = await FW.existingFolders(D, FW.probeRow(c.row, c));
    // a New Jersey folder under the other type's root is another folder, not a similar one; nor is one filed under another town, once a
    // listing in that town is linked to it (R11: one address, two towns)
    const elsewhere = h => {
      const t = m.needsTownFolder && tidy(c.home.town) ? (FF.folderHome(c.market, h) || {}).town : '';
      return !!t && !GP.sameTown(t, c.home.town) && c.rows.some(r => {
        const w = FF.homeOf(r);
        return linkedAlready(r) && FF.under(r.drive_folder, h) && !!tidy(w.town) && GP.sameTown(w.town, t) && FF.sameHome(Object.assign({}, w, { town: '' }), c.home);
      });
    };
    const mine = ex.hits.filter(h => FR.fits(c.fit, h) !== 'other' && !elsewhere(h)), others = mine.filter(h => !exact || lc(h) !== lc(exact));
    if (others.length) {
      const h = others[0], home = FF.folderHome(c.market, h);
      const sure = others.length === 1 && !ex.capped && !exact && FR.fits(c.fit, h) === 'ok' && FF.sameHome(home, c.home) && (!m.needsTownFolder || (tidy(home.town) && tidy(c.home.town)));
      if (!sure) throw fail('There is a folder that looks like this home: ' + h + '. Nothing was made. If it is this home, ask Matt to rename it to ' + plan.path.split('/').slice(m.buildingFolders ? rootSegs : -1).join('/') + ', then try again. If it is another home, ask Matt to make this folder by hand.');
      whose(h);
      FF.oneHome(c, h);
      return { base: h, m, plan };
    }
    if (ex.capped) throw fail('There are several folders with similar names: make this one by hand.');
    const use = await nearFolder(D, c);
    if (use) { FF.oneHome(c, use); return { base: use, m, plan }; }
    return { base: null, m, plan, adopted: exact, all: ex.all };
  }
  /* the folder for both doors. c = { row, own (door A), linked, from, market, type, name, town, home, rows, year }
     → { path, base, older }: base is the folder the year folder sits in (null: a plain folder), older the one found on the drive */
  async function freshPlace(D, c) {
    Object.assign(c, { root, kind: c.type === 'rental' ? 'rental' : 'sale', fit: { market: c.market, type: c.type, unit: c.home.unit, town: c.own ? '' : c.home.town }, onlyStarters, checkParents });
    let base = null, older = null;
    if (c.linked) {
      const p = RULES.freshBase(FF.slashes(c.linked)), fit = FR.fits(c.fit, p);
      if (fit === 'ok') { FF.oneHome(c, p); base = p; }
      else if (c.own && fit === 'no') throw fail('The folder this listing is linked to isn\'t where the standard keeps a ' + c.kind + ': ' + p + '. Nothing was made. Ask Matt.');
    }
    if (!base) {
      const f = await olderFolder(D, c);
      if (f.base) base = older = f.base;
      else {
        const plain = makePlain(f.m, f.plan, f.adopted, f.all);
        if (!c.from) return { path: plain, base: null, older: null };
        base = plain;   // linked under New Jersey's other root: the year folder goes inside this home's folder of the right type
      }
    }
    return { path: FF.yearFolder(c, base), base, older };
  }
  const starters = (type, p) => JOBF.run(type === 'rental' ? 'rental' : 'resale', path.resolve(root, ...p.split('/')), true);   // the starter folders only (decision 23)

  /* `L` (a request that starts a listing) is { before() → { rows, linked } }: it runs before anything is made, and the folder is
     freshPlace's */
  async function make(req, L) {
    const D = FW.driveLister(root);   // a fresh lister for each request: its memo would go stale after our own mkdir
    // ---- the columns the person (or the scan) sent: never a path
    if (/[\\/]/.test(req.address || '') || /\.\./.test([req.address, req.unit, req.town].join(' ')) || /[\\/:]/.test([req.unit, req.town].join(' ')))
      throw fail('That address has a slash, a colon or ".." in it, which can\'t go in a folder name. Make this folder by hand.');
    if (req.type !== 'resale' && req.type !== 'rental') throw fail('Only a resale or a rental folder is made here.');

    let row = null, place = null, name, town = req.town || null, market = req.market;
    if (req.property_id) {
      row = (await db.select('properties', { id: req.property_id }, '*'))[0];
      if (!row) throw fail('The listing isn\'t there any more.');
      if (linkedAlready(row)) throw fail('This listing already has a folder linked. Nothing was made.');
      place = row.place_id ? (await db.select('places', { id: row.place_id }, '*'))[0] || null : null;
      if (row.dev_project_id || (place && place.dev_project_id)) throw fail(DEV_MSG);
      const w = CK.wantOf(row, null, []);
      if (!w) throw fail('The listing\'s name can\'t be read, so its folder can\'t be told.');
      if (w.type === 'build' || w.type === 'newdev') throw fail(DEV_MSG);
      market = w.market || row.market; name = w.name; town = w.town || null;
      if (req.market && market !== req.market) throw fail(OTHER_MARKET);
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
    let finalPath, base = null, older = null, deals = null;
    if (L) {
      // ---- a listing's step 1: refuse, or adopt, before anything is made; then its folder
      const b = await L.before();
      deals = b.rows;
      const put = await freshPlace(D, { row: null, own: false, linked: b.linked, from: null, market, type: req.type, name, town,
        home: { address: req.address, unit: req.unit, town: MK.townMatters(market) ? req.town : '' }, rows: b.rows, req, otherTown: b.otherTown, year: freshYear(req) });
      finalPath = put.path; base = put.base; older = put.older;
    } else {
      const { m, plan } = await rulePath(D, { market, type: req.type, name, town });
      // a stop at a folder already there: for a listing in Prep, say when a fresh folder could go inside it
      const stop = async msg => {
        const existing = row ? await freshBaseFor(D, row, { market, type: req.type, name, town }) : null;
        throw Object.assign(fail(msg + (row && !existing ? ' Ask Matt to link that folder to this page.' : '')), { existing });
      };
      const exactReal = await realPath(D, plan.path);
      if (exactReal && !startersIn(exactReal)) await stop('There\'s already a folder here: ' + exactReal + '. Nothing was made.');
      const ex = await FW.existingFolders(D, FW.probeRow(row, { market, name, town }));
      const others = ex.hits.filter(h => !exactReal || lc(h) !== lc(exactReal));
      if (others.length) {
        const nyc = market !== 'NYC' && lc(others[0]).indexOf(lc(WHERE.NYC_ROOT)) === 0;
        await stop('There\'s already a folder that looks like this one' + (nyc ? ' on the New York drive' : '') + ': ' + others[0] + '. Nothing was made.');
      }
      if (ex.capped) throw fail('There are several folders with similar names: make this one by hand.');
      const sp = ADDR.splitName(name), home = { address: sp.street, unit: sp.unit, town: MK.townMatters(market) ? town : '' }, all = await marketRows(market);
      // only a folder was asked for, at a home typed by hand: it may be a home we have
      if (!row) nearStop(NEAR.found(home, await nearData(db, market, all), nearOpts(market)), req);
      // `same` is for a new listing, whose year folder goes inside it: here nothing would be left to make
      nearStop((await FW.nearFolders(D, { market, type: req.type, home, rows: all.props.filter(r => !row || r.id !== row.id).concat(all.pitches) })).map(f => Object.assign(f, { same: false })), req,
        row ? 'If it is this home\'s, ask Matt to link it to this page.' : 'If it is this home\'s, use that one.');
      finalPath = makePlain(m, plan, exactReal, ex.all);   // an interrupted request finishes; a case-different empty folder is the same
    }
    starters(req.type, finalPath);
    const url = await awaitLink(finalPath);

    // ---- the place and the deal
    const cache = { places: await db.select('places', {}, '*'), buildings: await db.select('buildings', {}, '*') };
    let placeId = row ? row.place_id : null;
    if (!placeId) {
      const core = row ? (row.core || {}) : { address: req.address, unit: req.unit, city: req.town };
      const p = await PS.findOrMakePlace(db, cache, Object.assign({ core, market, devId: (place && place.dev_project_id) || null }, deals ? { rows: deals } : {}));
      placeId = p ? p.id : null;
    }
    const notes = [];
    let linked = null;
    if (row) { const x = await linkRow(row, finalPath); linked = x.linked; notes.push.apply(notes, x.notes); }

    // ---- Asana, the quiet way (the switch ships off)
    const asana = row && row.asana_gid ? await quiet(req, row.asana_gid, url) : null;
    if (linked) waitStep(row, url);
    return { path: finalPath, url, place_id: placeId, asana, linked, notes, base, baseUrl: base ? linkOf(base) : null, olderFolder: older };
  }

  /* who may have a fresh folder: a listing in Prep, ours to sell, not a development's. → the sentence that refuses it, or null */
  async function notFresh(row) {
    const place = row.place_id ? (await db.select('places', { id: row.place_id }, 'id,dev_project_id'))[0] : null;
    if (row.dev_project_id || (place && place.dev_project_id)) return DEV_MSG;
    if (row.side === 'buy') return 'A purchase of ours gets no fresh folder. Nothing was made.';
    return row.stage === 'Prep' ? null : NOT_PREP;
  }
  const homeOfRow = (row, town) => { const h = FF.homeOf(row); return Object.assign(h, { town: h.town || town || '' }); };
  /* the old folder a fresh one could go inside, for a plain request that stopped at it; null when these rules would refuse it too */
  async function freshBaseFor(D, row, c) {
    try {
      if (await notFresh(row)) return null;
      const all = await marketRows(c.market), home = homeOfRow(row, c.town);
      return (await olderFolder(D, Object.assign({ row, root, home, fit: { market: c.market, type: c.type, unit: home.unit }, rows: all.props.concat(all.pitches).filter(r => r.id !== row.id) }, c))).base;
    } catch (e) { if (e.status !== 409) log('the folder already there could not be looked at: ' + e.message); return null; }
  }

  /* a fresh ask that failed: is the listing on the folder it made all the same (it stopped between the link and its last steps)?
     Then the row stays 'working' and reclaim works it again, FRESH_TRIES times in all. Else it has failed, and for a listing with no
     link its row keeps the old folder it could go inside, so the page can offer it again. → { left } or { say, existing } */
  async function freshFailed(req) {
    const row = (await db.select('properties', { id: req.property_id }, '*'))[0], saved = ((await db.select('folder_requests', { id: req.id }, 'result'))[0] || {}).result || {};
    if (!row) return {};
    if (!linkedAlready(row)) {
      const w = CK.wantOf(row, null, []);
      return { existing: w && w.type !== 'build' && w.type !== 'newdev' ? await freshBaseFor(FW.driveLister(root), row, { market: w.market || row.market, type: w.type, name: w.name, town: w.town || null }) : null };
    }
    if (!saved.path || FF.norm(row.drive_folder) !== FF.norm(saved.path)) return {};
    const tries = (saved.tries || 0) + 1;
    if (tries >= FRESH_TRIES) return { say: UNFINISHED };
    await setStatus(req, { result: Object.assign({}, saved, { tries }) });
    return { left: true };
  }

  /* a fresh folder for a listing already here (a request with fresh_folder) */
  async function makeFresh(req) {
    const GONE = 'The listing isn\'t there any more.';
    let row = req.property_id ? (await db.select('properties', { id: req.property_id }, '*'))[0] : null;
    if (!row) throw fail(GONE);
    const saved = req.result && req.result.path ? req.result : null;
    const onIt = r => !!saved && linkedAlready(r) && FF.norm(r.drive_folder) === FF.norm(saved.path);
    const asanaStep = async r => {
      // Asana's Drive Link, over the old folder's; an id still unknown writes nothing
      const old = r.from || r.base, replaces = old ? linkOf(old) : null;
      const asana = !row.asana_gid ? null : !r.url || (old && !replaces) ? { skipped: 'No Drive link yet, so Asana\'s Drive Link was not changed.' } : await quiet(req, row.asana_gid, r.url, replaces);
      waitStep(row, r.url);
      return { path: r.path, url: r.url, place_id: row.place_id || null, asana, notes: [] };
    };
    if (onIt(row)) {
      // stopped after the link: the log lines are a write of their own, so put in any that is missing, then finish, whatever its stage is now
      const logged = await db.select('changes', { property_id: row.id }, 'field,new_value,source,at', { order: 'at.desc', limit: 200 });
      const missing = [];
      if (!logged.some(c => c.field === 'drive_folder' && c.source === 'Helper' && FF.norm(c.new_value) === FF.norm(saved.path))) missing.push(...folderChanges(row.id, saved.was, saved.path));
      if (saved.picks && !logged.some(c => c.field === 'photo_order' && c.source === 'Helper' && c.at >= String(req.asked_at))) missing.push(pickChange(row.id, saved.picks));
      if (missing.length) await db.insert('changes', missing);
      return asanaStep(saved);
    }
    const no = await notFresh(row);
    if (no) throw fail(no);
    const going = rows => (rows || []).some(p => p.status === 'waiting' || p.status === 'working');
    const marksOf = () => db.select('file_marks', { property_id: row.id }, 'id,status').catch(e => { if (e.status === 404) return []; throw e; });   // the table comes with 0096
    const inUse = async () => going(await db.select('piece_requests', { property_id: row.id }, 'id,status')) ? PIECE_OPEN : going(await marksOf()) ? FILES_OPEN : null;
    const use = await inUse();
    if (use) throw fail(use);
    const w = CK.wantOf(row, null, []);
    if (!w) throw fail('The listing\'s name can\'t be read, so its folder can\'t be told.');
    if (w.type === 'build' || w.type === 'newdev') throw fail(DEV_MSG);
    if (req.market && (w.market || row.market) !== req.market) throw fail(OTHER_MARKET);
    const market = w.market || row.market, year = freshYear(req), all = await marketRows(market);
    const others = all.props.filter(r => r.id !== row.id);
    const from = linkedAlready(row) ? row.drive_folder : null, was = row.drive_folder || null;
    // already on this year's: nothing to make, unless an older listing holds the same folder (a person linked it by hand)
    if (from && FR.onThisYears(row, year) && !others.some(r => linkedAlready(r) && FF.norm(r.drive_folder) === FF.norm(from) && Date.parse(r.created_at) < Date.parse(row.created_at)))
      return { path: from, url: linkOf(from), place_id: row.place_id || null, asana: null, notes: [] };
    const city = tidy(((row.asana && row.asana.fields) || {})['📍 City/Hood']);
    const put = await freshPlace(FW.driveLister(root), { row, own: true, linked: from, from, market, type: w.type, name: w.name, town: w.town || null,
      home: homeOfRow(row, w.town || city), rows: others.concat(all.pitches), req, year });
    starters(w.type, put.path);
    const url = await awaitLink(put.path);

    // the link, in one versioned write. What it needs after a stop is saved on the request first, against the same row version
    const result = { partial: true, path: put.path, url, from, was, base: put.base };
    await linkRow(row, put.path, {
      conflict: RELINKED,
      may: async r => {
        if ((r.drive_folder || null) !== was) throw fail(RELINKED);
        const left = await notFresh(r);
        if (left) throw fail(left);
        result.picks = r.photo_hero || (r.photo_order || []).length ? { hero: r.photo_hero || null, order: r.photo_order || [] } : null;
        await setStatus(req, { result: Object.assign({}, result) });
        const late = await inUse();
        if (late) throw fail(late);
        return true;
      },
      // last night's scan and the photo picks are the old folder's
      patch: () => Object.assign({ scan: scanOf(url, from ? { earlierUrl: linkOf(from), own: true } : put.base ? { earlierUrl: linkOf(put.base) } : null) }, result.picks ? { photo_hero: null, photo_order: null } : {}),
      log: () => (result.picks ? [pickChange(row.id, result.picks)] : [])
    }).then(x => { if (!x.linked) throw fail(GONE); });
    row = Object.assign({}, row, { drive_folder: put.path });
    return asanaStep(result);
  }
  const scanOf = (folderUrl, fresh) => Object.assign({ folderUrl }, fresh ? { fresh: Object.assign({ since: now().toISOString() }, fresh) } : {});
  const pickChange = (id, picks) => change(id, 'photo_order', picks, { hero: null, order: [] });

  /* ---------- start a listing (R6): the steps after the folder, and the pieces they share ---------- */
  const LS = o.listing || null;
  let watch = false;   // a request is waiting at step 'task': finishTasks reads only while this is set

  /* the switch for a request: 'on' (a listing is made), 'market' (it is on, but not for this market) or 'off' */
  function startMode(req) {
    if (req.start_listing !== true || !LS) return 'off';
    const sw = (LS.switch && LS.switch()) || { on: false, markets: [] };
    if (!sw || sw.on !== true || (req.pitch === true && sw.pitch === false)) return 'off';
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

  /* where Asana has no Point Person field (markets.js), the person chosen is saved as the listing's agent, unless it has an agents list already (an
     emptied one counts). → a note when it could not be saved: that never fails the request */
  async function keepPerson(req, row) {
    if (!req.point_person || MK.pointPerson(req.market)) return [];
    const list = [req.point_person];
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const fresh = (await db.select('properties', { id: row.id }, '*'))[0];
        if (!fresh || (fresh.core || {}).agentIds) return [];
        await db.update('properties', { id: row.id }, { core: Object.assign({}, fresh.core, { agentIds: list }) }, { version: fresh.version });
      } catch (e) {
        if (e.name === 'ConflictError' && attempt === 0) continue;
        log('the point person of listing ' + row.id + ' could not be saved: ' + e.message);
        break;
      }
      try { await db.insert('changes', [change(row.id, 'agentIds', null, list)]); } catch (e) { log('the point person of listing ' + row.id + ' is saved, but not its change line: ' + e.message); }
      return [];
    }
    return ['The point person could not be saved on the listing. Add them on its Agents card.'];
  }

  /* steps 5 and 6's work: the point person kept (keepPerson), the folder linked to the new row (when it has none, or only the earlier listing's, which the sync copied), the
     Drive Link filled when it was left out of the create call, and the result a done row carries */
  async function finish(req, row, folder, sentLink) {
    const notes = await keepPerson(req, row);
    let ours = !!folder.path;
    if (folder.path && !(linkedAlready(row) && FF.norm(row.drive_folder) === FF.norm(folder.path))) {
      const x = await linkRow(row, folder.path, {
        may: async r => !linkedAlready(r) || ((await db.select('changes', { property_id: r.id, field: 'drive_folder' }, 'at,source', { order: 'at.desc', limit: 1 }))[0] || {}).source === 'Asana',
        patch: () => (folder.base ? { scan: scanOf(folder.url || null, { earlierUrl: folder.baseUrl || null }) } : {})
      });
      notes.push.apply(notes, x.notes); ours = x.linked === true;
    }
    const asana = !sentLink && folder.url ? await quiet(req, req.task_gid, folder.url) : null;
    if (ours) waitStep(row, folder.url);
    return { path: folder.path, url: folder.url || null, place_id: row.place_id || folder.place_id || null, asana, listing_id: row.id, notes, olderFolder: folder.olderFolder, townLeftOut: folder.townLeftOut, pointLeftOut: folder.pointLeftOut, usedTask: folder.usedTask };
  }
  const doneRow = (r, extra) => Object.assign({ status: 'done', finished_at: now().toISOString(), message: r.notes.join(' ') || null,
    result: Object.assign({ path: r.path, url: r.url, place_id: r.place_id, asana: r.asana }, r.olderFolder ? { olderFolder: r.olderFolder } : {}, r.townLeftOut ? { townLeftOut: r.townLeftOut } : {}, r.pointLeftOut ? { pointLeftOut: r.pointLeftOut } : {}, r.usedTask ? { usedTask: true } : {}) }, extra || {});

  /* New Jersey and Florida (R11), before anything is made: a development's own house is made by hand, and a home at the same street, number and
     unit in another town. → { town, shares }, or null. shares: that home's folder would be this one's too, by the rule (not where the town is in the
     path, and not between a rental and a sale kept under two roots). made: the request's task is made, so its house is not refused now. A place with no listing or pitch to say its kind counts as sharing */
  async function otherTown(mine, home, all, read, made) {
    const devs = await read(db.select('dev_projects', { market: mine.market }, 'id,slug,label,market,status,archived_at,house_listing_id,facts', { limit: 200 }));
    if (!made && knownHomes({ devs }).devAt({ address: home.address, unit: home.unit, city: tidy(home.town) }, all.props)) throw fail(DEV_MSG);
    const spots = await read(db.select('places', { market: mine.market }, 'id,address,town,key'));
    const key = GP.placeKey(home, mine.market), away = t => !!tidy(t) && !GP.sameTown(t, home.town);
    const m = mkt.get(mine.market), root = rental => (rental ? m.folders.rental : m.folders.resale), rental = mine.type === 'rental';
    const deals = all.props.filter(p => p.side !== 'buy').concat(all.pitches);
    const near = deals.map(r => ({ h: FF.homeOf(r), r })).filter(x => away(x.h.town) && FF.sameHome(Object.assign({}, x.h, { town: '' }), home))
      .map(x => ({ town: tidy(x.h.town), one: root(x.r.kind === 'rental') === root(rental) }));
    spots.filter(x => away(x.town) && x.key === key && ADDR.sameStreet(x.address, GP.cleanStreet(home.address)))
      .forEach(x => { if (!deals.some(r => r.place_id && r.place_id === x.id)) near.push({ town: tidy(x.town), one: true }); });
    if (!near.length) return null;
    const shared = m.needsTownFolder && !rental ? null : near.find(x => x.one);
    return { town: (shared || near[0]).town, shares: !!shared };
  }

  /* a listing: its folder, its task, its row. A pitch (0072): its task in Leads and its row, never a folder (that comes from the pitch's page) */
  const ARCHIVED = pitch => 'Its task is in Asana, but this ' + (pitch ? 'pitch' : 'listing') + ' was archived here. Ask Matt to bring it back.';
  async function makeListing(mine) {
    const pitch = mine.pitch === true, S = AW.START_SAY, call = LS.call && LS.call();
    if (!call) throw fail(S.noSignIn);
    const pattern = AW.addressPattern(mine.address);
    if (!pattern) throw fail(S.noNumber);
    const byTown = MK.townMatters(mine.market);
    if (byTown && !tidy(mine.town)) throw fail(S.noTown);
    const project = LS.project && LS.project(mine.market);
    if (!project) throw fail(S.noProject);
    let task = mine.task_gid ? { gid: String(mine.task_gid), own: true } : null, sentLink = false, unanswered = false;
    // New York knows a home by its street and unit: Brooklyn and Greenpoint are one place
    const home = { address: mine.address, unit: mine.unit, town: byTown ? mine.town : '' }, kind = mine.type === 'rental' ? 'rental' : 'sale';
    const before = async () => {
      const b = AW.makeBudget(LS.checkMs || 30000);
      const read = p => b.race(p);
      const rows = {
        requests: await read(db.select('folder_requests', { market: mine.market, start_listing: true }, 'id,market,address,unit,town,type,status,step,task_gid,asked_at,pitch', { order: 'asked_at.desc', limit: 20 })),
        properties: await read(db.select('properties', { market: mine.market }, 'id,place_id,kind,stage,side,asana_gid,address:core->>address,unit:core->>unit,city:core->>city,driveLink:core->>driveLink,asana', { where: ['core->>address=ilike.' + pattern], limit: 200 })),
        tasks: await read(db.select('asana_tasks', { project_gid: String(project), kind: 'listing', ignored: false }, 'gid,name,section,fields,modified_at,property_id,ignored', { where: ['name=ilike.' + pattern], order: 'modified_at.desc', limit: 200 }))
      };
      rows.requests.forEach(r => { const h = FR.homeTyped(r); if (!h.clash && !h.townClash) Object.assign(r, { address: h.address, unit: h.unit || null, town: h.town || null }); });   // an earlier ask, however it was typed
      const all = await read(marketRows(mine.market));
      // a row that holds this request's own task is this listing, not an earlier one
      const not = gid => r => !gid || String(r.asana_gid || '') !== String(gid);
      const same = all.props.filter(r => r.side !== 'buy' && FF.sameHome(FF.homeOf(r), home));
      const live = same.filter(not(mine.task_gid)).filter(r => GP.LIVE.indexOf(r.stage) !== -1 && (r.kind || 'sale') === kind), taken = live.length > 0;
      const other = byTown ? await otherTown(mine, home, all, read, !!task) : null;
      if (other && other.shares && !taken && !task && !pitch) throw fail(AW.sharedSay(other.town));
      const found = await AW.checkBefore(call, mine, rows, { budget: b, now, taken, takenPitch: taken && live.every(r => r.stage === 'Pitch'), takenNoTown: byTown && taken && live.every(r => !tidy(r.city)) });
      if (other && !found.adopt && !AW.hasTown(await AW.readProject(call, project, b.until), mine.town)) throw fail(AW.townSay(tidy(mine.town)));
      unanswered = found.unanswered === true;
      if (!found.adopt && !task && !AW.nameReads(mine)) throw fail(AW.START_SAY.nameBad);   // before the folder: Asana would be refused the task after it
      if (found.adopt) {
        task = found.adopt;
        // whenever a task is adopted it is saved on this row first, so finishTasks and recover find it after a stop
        if (!found.adopt.own) {
          // somebody's task: nothing typed here is put on it, and the page says so
          const result = Object.assign({}, mine.result || {}, { partial: true, usedTask: true });
          try { await setStatus(mine, { task_gid: task.gid, step: 'task', result }); } catch (e) { throw fail(S.unsaved); }
          mine.task_gid = task.gid; mine.result = result;
        }
        watch = true;
      }
      // near one of ours, and not by the exact rules above: asked about first, unless its own task is made or was adopted
      if (!task) {
        nearStop(NEAR.found(home, await nearData(db, mine.market, all, project, read), Object.assign(nearOpts(mine.market), { covers: covers(home, mine.market) })), mine);
        mine.judged = all.props.map(p => String(p.asana_gid || '')).filter(Boolean);   // their tasks were asked about as listings, or are clearly other homes
      }
      const theirs = not(mine.task_gid);
      const last = same.filter(theirs).filter(linkedAlready).sort((x, y) => (Date.parse(y.created_at) || 0) - (Date.parse(x.created_at) || 0))[0];
      return { rows: all.props.filter(theirs).concat(all.pitches), linked: last ? last.drive_folder : null, otherTown: other ? other.town : null };
    };
    if (pitch) await before();
    // a pitch makes no folder, so the development stop a folder gets is asked here
    if (pitch && !task) {
      const found = PS.findPlace({ places: await db.select('places', {}, '*'), buildings: await db.select('buildings', {}, '*') }, { core: { address: mine.address, unit: mine.unit, city: mine.town }, market: mine.market });
      if (found && found.dev_project_id) throw fail(DEV_MSG);
    }
    const r = pitch ? {} : await make(mine, { before });
    // step 2 done: the path and link are kept on the row, where finishTasks reads them after a stop
    const folder = { path: r.path, url: r.url, base: r.base, baseUrl: r.baseUrl, olderFolder: r.olderFolder };
    ['townLeftOut', 'pointLeftOut', 'usedTask'].forEach(k => { if ((mine.result || {})[k]) folder[k] = mine.result[k]; });   // worked again after its task was made
    if (!pitch) await setStatus(mine, Object.assign({ result: Object.assign({ partial: true }, folder) }, task ? {} : { step: 'folder' }));
    if (!pitch && !task) mine.step = 'folder';
    // step 3: the task, once and only once
    if (!task) {
      const sw = readSwitch(o.switchFile);
      const made = await AW.createListingTask(call, { req: mine, project, unanswered, countFile: LS.countFile, dailyCap: LS.dailyCap, driveLink: sw.on === true && r.url ? r.url : null,
        now, log, initials: LS.initials, roster: LS.roster, budgetMs: LS.readMs,
        onSending: () => setStatus(mine, { step: 'sending' }),
        onCreated: (gid, x) => { Object.assign(folder, x); return setStatus(mine, Object.assign({ task_gid: gid, step: 'task' }, x.townLeftOut || x.pointLeftOut ? { result: Object.assign({ partial: true }, folder) } : {})); },
        onReset: () => setStatus(mine, { step: pitch ? null : 'folder' }) });
      if (made.adopted) { folder.usedTask = true; try { await setStatus(mine, { task_gid: made.gid, step: 'task', result: Object.assign({ partial: true }, folder) }); } catch (e) { throw fail(S.unsaved); } }
      task = { gid: made.gid }; sentLink = made.sentLink;
      mine.task_gid = task.gid;
      watch = true;
    }
    // step 4: the sync of that one task, then the listing it made
    const sy = await AW.syncOneTask({ gid: task.gid, market: mine.market, sync: LS.sync, runAsana: LS.runAsana, slotMs: LS.slotMs, syncMs: LS.syncMs });
    const unlinked = sy.res && Array.isArray(sy.res.unlinked) ? sy.res.unlinked.find(u => u && String(u.gid) === String(task.gid)) : null;
    if (unlinked) throw fail(UNLINKED[unlinked.why] || 'The task is made, but the workspace could not make a ' + (pitch ? 'pitch' : 'listing') + ' of it (' + String(unlinked.why || 'no reason given').slice(0, 80) + '). Ask Matt.');
    // a sync that timed out leaves the task for finishTasks; one that threw or said not ok may still have been overtaken, so look
    const row = sy.slow ? null : await listingOf(task.gid);
    if (!row) { log((pitch ? 'a pitch was asked for' : 'a listing was asked for at ' + r.path) + ' and its task is made; it has not appeared yet'); return { pending: true, path: r.path }; }
    if (row.stage === 'Archived') throw fail(ARCHIVED(pitch));   // never "ready" for one that no list shows
    const f = await finish(mine, row, Object.assign({ place_id: r.place_id }, folder), sentLink);
    return Object.assign(f, { listing: true });
  }

  /* a unit typed in the address ("435 E57 #12B") goes where it belongs before anything is looked up or named: left there, it read as a
     home we don't have, and a second listing, task and folder were made */
  function typedHome(req) {
    if (req.property_id) return;
    const h = FR.homeTyped(req);
    if (h.clash) throw fail('The address says unit ' + h.clash + ' and the unit says ' + h.unit + '. Nothing was made. Ask again with one unit.');
    if (h.townClash) throw fail('The address says ' + h.townClash + ' and the town says ' + h.town + '. Nothing was made. Ask again with one town.');
    if (h.extra && !FR.isHouse(h.extra) && (req.start_listing || h.mixed) && !req.task_gid) throw fail(FR.extraSay(h.extra) + ' Then ask again. Nothing was made.');   // its task's name would not read as the address, and a folder would be the building's and not the unit's
    Object.assign(req, { address: h.address, unit: h.unit || null, town: h.town || null });
  }

  // a fresh folder's listing that was put on it before the app stopped: only its last steps are left
  async function onItsNew(req) {
    const path = req.fresh_folder === true && req.result && req.result.path, row = path && (await db.select('properties', { id: req.property_id }, 'drive_folder,folder_state'))[0];
    return !!row && linkedAlready(row) && FF.norm(row.drive_folder) === FF.norm(path);
  }

  async function runOne() {
    const req = await oldest();
    if (!req) return null;
    const mine = await claim(req);
    if (!mine) return { skipped: req.id };
    // stopped while the Asana task was being asked for: it may exist, so this is never asked again, whatever the switch says now
    if (mine.start_listing === true && mine.step === 'sending' && !mine.task_gid) {
      await failed(mine, AW.START_SAY.maybe);
      return { failed: mine.id, message: AW.START_SAY.maybe };
    }
    let r;
    const mode = startMode(mine), pitch = mine.pitch === true;
    // asked for while this computer was off, and the day is over: it stops, and the page says to ask again (folder-request.js has the rule)
    if (!mine.task_gid && FR.tooLate(mine, now()) && !await onItsNew(mine)) {
      const say = FR.lapsedSay(mine);
      log('folder request ' + mine.id + ': asked ' + mine.asked_at + ', too long ago');
      await failed(mine, say);
      return { failed: mine.id, message: say };
    }
    // one whose task is made, or whose listing is on its new folder already, is finished whoever asked; any other only while that person may still ask for it
    if (!mine.task_gid && !await onItsNew(mine)) {
      let may; try { may = !!mine.asked_by && await AW.stillMay(db, { user_id: mine.asked_by }, mine.market); } catch (e) { may = null; }
      if (may === null) {   // it waits for the next look, as a change to a task does
        log('folder request ' + mine.id + ': who asked couldn\'t be checked just now, so it waits');
        await setStatus(mine, { status: 'waiting', started_at: null });
        return null;
      }
      if (may !== true) {
        const say = NOT_NOW + (mine.start_listing === true && mine.step === 'folder' ? ' Its folder was made. No Asana task was.' : '');
        log('folder request ' + mine.id + ': ' + say);
        await failed(mine, say);
        return { failed: mine.id, message: say };
      }
    }
    try {
      if (pitch && mode !== 'on') throw fail(mode === 'market' ? PITCH_NOT_ON : AW.START_SAY.pitchOff);   // never a folder in its place
      typedHome(mine);
      r = mine.fresh_folder === true ? await makeFresh(mine) : mode === 'on' ? await makeListing(mine) : await make(mine);
      if (mode === 'market') r.notes.push(NOT_ON);
    } catch (e) {
      log('folder request ' + mine.id + ' failed: ' + e.message);
      if (mine.fresh_folder === true && mine.property_id) {
        let f = {};
        try { f = await freshFailed(mine); } catch (x) { log('folder request ' + mine.id + ': how it stopped could not be looked at: ' + x.message); }
        if (f.left) return { working: mine.id };
        if (f.say) e = fail(f.say);
        e.existing = f.existing;
      }
      const ownWords = e.status === 409 || 'said' in e;
      let say = e.message;
      // the folder is made by now: a sentence that says nothing was is put right
      if (mode === 'on' && !pitch && !mine.task_gid && mine.step === 'folder') say = say.replace(/Nothing was made( in Asana)?(?=[.:])/, 'Its folder was made, and nothing in Asana');
      await failed(mine, !ownWords && mode !== 'on' ? 'Something went wrong on Matt\'s computer, so the folder may not be finished. Try again, or ask Matt.' : !ownWords ? (mine.task_gid ? 'Its task is in Asana, but something went wrong on Matt\'s computer before its page was ready. The page should follow by itself within the hour. If it doesn\'t, ask Matt.'
        : 'Something went wrong on Matt\'s computer, so the ' + (pitch ? 'pitch was not added' : 'listing was not finished') + '. Try again, or ask Matt.') : say, e.existing || e.near ? { result: Object.assign({}, e.existing ? { existing: e.existing } : {}, e.near ? { near: e.near } : {}) } : null);
      return { failed: mine.id, message: e.message };
    }
    if (r.pending) return { working: mine.id, path: r.path };
    // the folder exists now: a lost 'done' write must never turn into 'failed' (the row is taken back after 10 minutes and finishes)
    try { await setStatus(mine, doneRow(r, r.listing ? { listing_id: r.listing_id, step: 'listing' } : null)); }
    catch (e) { log('folder request ' + mine.id + ': the ' + (pitch ? 'pitch' : 'folder ' + r.path) + ' exists, but its done mark could not be written: ' + e.message); }
    log(pitch ? 'added a pitch' : 'made folder ' + r.path + (r.listing ? ' and started its listing' : mine.start_listing === true ? ' (a listing was asked for, and was not started)' : ''));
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
      if (found && found.stage === 'Archived') { await failed(r, ARCHIVED(r.pitch === true)); out.push({ failed: r.id }); continue; }
      if (found && (r.pitch === true || (res.partial && res.path))) {
        const f = await finish(r, found, res, false);
        await setStatus(r, doneRow(f, { listing_id: found.id, step: 'listing' }));
        log(r.pitch === true ? 'added a pitch' : 'made folder ' + res.path + ' and started its listing');
        out.push({ done: r.id, path: res.path });
      } else if (found) {
        // the folder step never finished (the app stopped between adopting the task and making the folder): work the request again; its task is kept
        await db.update('folder_requests', { id: r.id, status: 'working' }, { status: 'waiting', started_at: null });
      } else {
        const t = Date.parse(r.started_at) || Date.parse(r.asked_at);
        if (Number.isFinite(t) && now().getTime() - t > TASK_WAIT_MS) { await failed(r, r.pitch === true ? NOT_APPEARED.replace(/listing/g, 'pitch') : NOT_APPEARED); out.push({ failed: r.id }); }
        else open++;
      }
    }
    if (!open) watch = false;
    return out;
  }

  /* a request left 'working' for more than 10 minutes (a helper that stopped, or a lost status write) goes back to waiting;
     started_at is set when a request is claimed (0033). The folder, if it was made, is adopted on the retry. A listing whose task is
     made (step 'task') is never taken back: it may wait half an hour for its listing, and finishTasks decides its end. */
  let reclaimed = 0;   // the look is every 15 seconds; this read is once a minute
  async function reclaim() {
    if (Math.abs(now().getTime() - reclaimed) < RECLAIM_MS) return;
    reclaimed = now().getTime();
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
    runOne, runAll, recover, make, finishTasks, lookSteps, listing: LS,
    /* look (look.js): the app's one look for all its workers, in place of a timer of its own */
    start(ms, look) { recover().then(() => runAll()); if (look) { look.add(r => (!r || r.folders ? runAll() : null)); look.add(() => lookSteps()); return null; } timer = setInterval(() => { runAll(); lookSteps(); }, ms || EVERY_MS); return timer; },
    stop() { clearInterval(timer); }
  };
}

function startMaker(cfg, look) {
  const db = require('./supabase.js').createClient(cfg);
  if (!db.ready()) return null;
  const home = cfg.home || require('./config.js').home();
  const maker = createMaker({
    db,
    driveRoot: 'G:\\Shared drives',
    driveLink: (abs, isFolder) => require('./drive-link.js').driveLink(abs, isFolder),
    switchFile: () => path.join(require('./config.js').home(), 'folder-asana.json'),   // its own small file, never config.json
    call: () => AW.folderCaller(cfg),
    writeFolderStep: AW.writeFolderStep, findFolderStep: AW.findFolderStep,
    stepSwitch: () => AW.readStepSwitch(AW.fixSwitchFile(home)),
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
  maker.start(undefined, look);
  return maker;
}

module.exports = { createMaker, startMaker, readSwitch, unsafeSegment, EVERY_MS, LINK_MS };
