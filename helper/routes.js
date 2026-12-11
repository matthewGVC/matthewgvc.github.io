/* ============================================================
   HELPER ROUTES — what the workspace can ask the helper to do.

     POST /de/dry-run   {}                        → the dry-run report (writes nothing)
     POST /asana/sync   {}                        → one Asana read (joins one already running)
     POST /sync         {}                        → Asana, then DE: {asana:{...}, de:{...}}
     POST /pdf          {tool, inputs, paper, outDir}
                                                  → {ok, path, pages}
     POST /drive-link   {folder, file?}           → {url} (the real Google Drive link; paperwork refused)
     POST /piece        {propertyId, tool, state, paper}
                                                  → the showsheet PDF written into the job's
                                                    folder (helper/piece.js); body up to 40 MB
                                                    (Map Studio's map; pieces from a job now go
                                                    through the queue below)
     POST /pieces/run   {}                        → the waiting piece requests start now (0017)
     POST /job-tree     {folder}                  → {tree}: the job folder as the scan reads it
     POST /job-file     {folder, file}            → {name, type, modified, data (base64)}: one
                                                    picture under Floorplan, Photos or Marketing

     POST /calendar/review         {token}  → Matt's list of calendar events Claude wasn't sure about, and new
                                                calendars (owner only: the page's Supabase token is checked, 403 otherwise)
     POST /calendar/review/answer  {token, key, work} or {token, calendar, read}   → {ok}

   /pdf in Slice 0 accepts only the repo's sample files as inputs, and
   writes only inside the configured output roots (helper/pdf/guard.js).
   ============================================================ */
'use strict';

const fs = require('fs'), path = require('path');
const { route } = require('./server.js');
const { insideRoots } = require('./pdf/guard.js');
const { savePdf } = require('./pdf/name.js');

const SAMPLES = path.join(__dirname, '..', 'tools', 'showsheet', 'sample');
// the Slice 0 test route draws the Showsheet only; its file prefix comes from the one table
const PIECE = { showsheet: require('./pieces.js').PIECES.showsheet.prefix };

function fail(status, msg) { return Object.assign(new Error(msg), { status }); }
function today() {
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

route('POST', '/de/dry-run', () => require('./de-sync.js').dryRun({}));

/* "Sync now" on the overview. Refused (with the reason) until the helper has its account. */
let syncing = null;
function deSync() {
  if (!syncing) {
    syncing = require('./de-sync.js').syncNow({})
      .then(r => ({ ok: !!r.report.ok, changes: r.changes, created: r.created, skipped: r.errors.length, aborted: r.report.aborted || null }))
      .finally(() => { syncing = null; });
  }
  return syncing;
}
route('POST', '/de/sync', deSync);

/* Asana: one sync at a time (a second call joins the one running). Refused with
   the reason until the token is in the config. ok is the stored run's ok
   (sync_runs.ok): a partial read or a run before the link plan is not OK, and
   aborted then says why. */
function shapeRun(r) {
  const ok = r.ok === undefined ? !!r.report.ok : !!r.ok;
  const errs = r.errors || [];
  const why = r.report.aborted || (ok ? null
    : ((errs.find(e => e.what === 'no plan') || errs.find(e => e.what === 'failed') || {}).detail || (r.report.warnings || [])[0] || 'the run was not complete'));
  return { ok, changes: r.changes, created: r.created, skipped: errs.length, aborted: why || null };
}
function asanaSyncRoute(syncNow) {
  // the same in-flight run the scheduled jobs use (inflight.js)
  return () => require('./inflight.js').runAsana('plain', syncNow).then(shapeRun);
}
/* Sync now: Asana first, then DE. A problem in one never stops the other. */
function syncRoute(o) {
  const soft = fn => Promise.resolve().then(fn).catch(e => ({ ok: false, error: e.message || String(e) }));
  return async () => {
    const asana = await soft(o.asana);
    const de = await soft(o.de);
    return { ok: !!(asana.ok && de.ok), asana, de };
  };
}
const asanaOne = asanaSyncRoute(() => require('./asana-sync.js').syncNow({}));
route('POST', '/asana/sync', asanaOne);
route('POST', '/sync', syncRoute({ asana: asanaOne, de: () => deSync() }));

route('POST', '/pdf', async (body, cfg) => {
  if (!PIECE[body.tool]) throw fail(400, 'The helper can\'t make a ' + body.tool + ' yet.');
  if (!insideRoots(body.outDir, cfg.outputRoots)) throw fail(403, 'That folder is outside the places the helper may write to.');
  const inputs = body.inputs || {};
  for (const k of Object.keys(inputs)) {
    const p = path.resolve(String(inputs[k]));
    if (path.dirname(p).toLowerCase() !== SAMPLES.toLowerCase() || !fs.existsSync(p)) {
      throw fail(403, 'In this test the helper only reads the Showsheet sample files.');
    }
  }
  const { renderPiece } = require('./pdf/render.js');
  const r = await renderPiece({ tool: body.tool, inputs, paper: body.paper || 'a5', siteBase: cfg.siteBase });
  const file = await savePdf(r.pdf, body.outDir, PIECE[body.tool], r.label, today());
  return { ok: true, path: file, pages: r.pages };
});

/* "Open folder" on a job page: opens the job's folder in File Explorer.
   Only a folder that exists under G:\Shared drives; launched without a shell. */
function openFolderRoute(o) {
  const root = path.resolve(o.driveRoot);
  const launch = o.launch || (p => require('child_process').spawn('explorer.exe', [p], { detached: true, stdio: 'ignore' }).unref());
  return async body => {
    const rel = String(body.folder || '');
    const segs = rel.split(/[\\/]+/).filter(Boolean);
    if (!segs.length || segs.some(s => /^[.\s]+$/.test(s) || /[:"<>|*?]/.test(s))) throw fail(400, 'That isn\'t a folder path the helper opens.');
    const abs = path.resolve(root, ...segs);
    if (abs.indexOf(root + path.sep) !== 0) throw fail(403, 'Only folders in Shared drives can be opened.');
    if (!fs.existsSync(abs) || !fs.statSync(abs).isDirectory()) throw fail(404, 'That folder isn\'t on Drive any more.');
    launch(abs);
    return { ok: true };
  };
}
route('POST', '/open-folder', openFolderRoute({ driveRoot: 'G:\\Shared drives' }));

/* "Copy Drive link": the real drive.google.com link of a job folder, or of one file in it
   (relative to the folder). Reads the Drive id Google Drive for Desktop keeps beside the item;
   writes nothing. Paperwork files, a folder with paperwork in its path ("<job>/Docs") and a
   whole shared drive are refused before anything is touched. */
function driveLinkRoute(o) {
  const root = path.resolve(o.driveRoot);
  const { allowedInJob, isPaperworkFolder, hasPaperworkWord } = require('../assets/js/drive-rules.js');
  const { driveLink } = require('./drive-link.js');
  const under = rel => {
    const segs = String(rel || '').split(/[\\/]+/).filter(Boolean);
    if (!segs.length || segs.some(s => /^[.\s]+$/.test(s) || /[:"<>|*?]/.test(s))) throw fail(400, 'That isn\'t a path the helper reads.');
    const abs = path.resolve(root, ...segs);
    if (abs.indexOf(root + path.sep) !== 0) throw fail(400, 'Not under Shared drives');
    return { abs, segs };
  };
  return async body => {
    const f = under(body.folder);
    if (f.segs.length < 2 || f.segs.some(s => isPaperworkFolder(s) || hasPaperworkWord(s))) throw fail(403, 'The workspace doesn\'t link that folder.');
    if (!body.file) {
      const url = driveLink(f.abs, true);
      if (!url) throw fail(404, 'No Drive id beside this item');
      return { url };
    }
    const inside = String(body.file).split(/[\\/]+/).filter(Boolean).join('/');
    if (!allowedInJob(inside) || /[:"<>|*?]/.test(inside)) throw fail(403, 'The workspace doesn\'t link that file.');
    const abs = path.resolve(f.abs, ...inside.split('/'));
    if (abs.indexOf(f.abs + path.sep) !== 0) throw fail(400, 'That isn\'t a path the helper reads.');
    const url = driveLink(abs, false);
    if (!url) throw fail(404, 'No Drive id beside this item');
    return { url };
  };
}
route('POST', '/drive-link', driveLinkRoute({ driveRoot: 'G:\\Shared drives' }));

/* A drawn piece or the map written into a job's folder (pieces.js). Since 0017 the job pages ask through
   piece_requests instead; Map Studio still saves its map here. The helper's own account reads the job. */
let pieceDb = null;
route('POST', '/piece', require('./piece.js').pieceRoute({
  db: cfg => (pieceDb = pieceDb || require('./supabase.js').createClient(cfg)),
  render: o => require('./pdf/render.js').renderPiece(o),
  driveRoot: 'G:\\Shared drives',
  driveLink: (abs, isFolder) => require('./drive-link.js').driveLink(abs, isFolder)
}), { maxBody: 40 * 1024 * 1024 });

/* 0017: "Make" / "Rebuild" asked on this desktop: the waiting piece requests start now instead of
   at the next 15-second round (piece-build.js). The request itself is in the database already. */
route('POST', '/pieces/run', () => require('./piece-build.js').poke());

/* 0033: a folder asked for on this desktop starts now instead of at the next 15-second round (folder-make.js).
   Its own route, beside /pieces/run and not inside the /piece block above. */
route('POST', '/folders/run', () => require('./folder-make.js').poke());

/* A piece opened from a job on this desktop reads its photos and plans through the helper, so the
   browser never needs Drive connected (0017). Only a job folder under Shared drives with no paperwork
   in its path; the tree is the nightly scan's (names, sizes, dates of allowed files only), and a file
   is a picture under Floorplan\, Photos\ or Marketing\ (pdf/lay.js readJobFile), sent as base64. */
function jobReadRoutes(o) {
  const root = path.resolve(o.driveRoot);
  const { isPaperworkFolder, hasPaperworkWord } = require('../assets/js/drive-rules.js');
  const folderOf = body => {
    const segs = String((body && body.folder) || '').split(/[\\/]+/).filter(Boolean);
    if (segs.length < 2 || segs.some(s => /^[.\s]+$/.test(s) || /[:"<>|*?]/.test(s))) throw fail(400, 'That isn\'t a job folder the helper reads.');
    if (segs.some(s => isPaperworkFolder(s) || hasPaperworkWord(s))) throw fail(403, 'The workspace doesn\'t read that folder.');
    const abs = path.resolve(root, ...segs);
    if (abs.indexOf(root + path.sep) !== 0) throw fail(400, 'That isn\'t a job folder the helper reads.');
    return { abs, name: segs[segs.length - 1] };
  };
  return {
    tree: async body => {
      const f = folderOf(body);
      if (!fs.existsSync(f.abs) || !fs.statSync(f.abs).isDirectory()) return { ok: true, tree: { name: f.name, kind: 'directory', broken: true } };
      if (fs.realpathSync(f.abs).toLowerCase().indexOf(fs.realpathSync(root).toLowerCase() + path.sep) !== 0) throw fail(403, 'That folder points outside the shared drives.');
      return { ok: true, tree: (o.treeOf || require('./scan.js').treeOf)(f.abs, 4) };
    },
    file: async body => {
      const f = folderOf(body);
      const x = require('./pdf/lay.js').readJobFile(f.abs, body.file);
      return { ok: true, name: x.name, type: x.type, modified: x.modified, data: x.buf.toString('base64') };
    }
  };
}
const jobRead = jobReadRoutes({ driveRoot: 'G:\\Shared drives' });
route('POST', '/job-tree', jobRead.tree);
route('POST', '/job-file', jobRead.file);

/* stage 10, Task 6: Matt's calendar review list. Pairing is per browser and doesn't know who is signed in, so
   the page's Supabase token comes in the body and the helper checks it is the active owner (calendar/review.js). */
let reviewDb = null;
const reviewApi = cfg => require('./calendar/review.js').createApi({ cfg, db: (reviewDb = reviewDb || require('./supabase.js').createClient(cfg)) });
route('POST', '/calendar/review', (body, cfg) => reviewApi(cfg).list(body));
route('POST', '/calendar/review/answer', (body, cfg) => reviewApi(cfg).answer(body));

module.exports = { driveLinkRoute, openFolderRoute, asanaSyncRoute, syncRoute, jobReadRoutes };
