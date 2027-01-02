/* ============================================================
   POST /piece — a piece drawn from a given state (or the map's ready PNG)
   written into a job's folder (Slice 4 spec §2.3, §5; Slice 5: every piece in
   pieces.js, owned by a listing or a pitch). Since 0017 the pieces made from a
   job go through the helper's own queue (piece-build.js), which uses the same
   two steps below; Map Studio still sends its map here.

     pieceRoute({ db, render, driveRoot, driveLink, today, sleep })
       → async (body, cfg) → { ok, path, name, size, modified, url, pages, archived, moved, left, leftMore, folderMade }
     jobFolderOf(row, root, noun)      → the job folder's absolute path, checked (or throws)
     wouldMove({ jobAbs, spec, tool, row, doc, seen })
                                       → what the move below would do now (archive.js plan); reads only
     writePiece({ jobAbs, spec, row, file, doc, today, driveLink, sleep, linkMs, seen })
                                       → the file written, the older one archived, its link
                                         (looked for once a second for linkMs, 10 s unless said)

   body: { propertyId | pitchId, tool, state | image, paper }. The helper reads
   the owner row itself (drive_folder, label, market, core) and the piece's
   record (output, outputs): nothing path-like from the browser is trusted.
   Refused before anything is drawn: no folder linked, folder gone, or a
   paperwork word or folder anywhere in the path. Then: draw the given state
   (or, for the map, take the PNG as sent), write it into the piece's folder
   (never overwriting), move every older file there into Archive\ and say which couldn't be moved
   (archive.js). path is relative to the job folder.
   ============================================================ */
'use strict';

const fs = require('fs'), path = require('path');
const { isPaperworkFolder, hasPaperworkWord, homeOf } = require('../assets/js/drive-rules.js');
const { ROOTS, isDealPaperwork } = require('./backfill/snapshot.js');
const { PIECES } = require('./pieces.js');
const { pieceDir, findPieceDir } = require('./pdf/piece-folder.js');
const { plan, archiveOld } = require('./pdf/archive.js');
const { insideJobPiece } = require('./pdf/guard.js');
const { placeTrouble, realTrouble } = require('./drive-guard.js');
const { savePdf } = require('./pdf/name.js');

const RENDER_MS = 3 * 60 * 1000;
const LINK_MS = 10 * 1000;
const MAX_PNG = 20 * 1024 * 1024;
const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const MAX_LEFT = 8;   // the older files that couldn't be moved, named on the job's page; the rest are counted
const PAPERS = ['a5', 'letter', 'half'];

/* the address part of the file name: the job's own, no control characters, at most 80 characters.
   Paperwork words are not stripped (an address can hold one: "510 Deal Lake Drive"); writePiece
   checks the finished label with labelAllowed. */
const safeLabel = require('../assets/js/file-marks.js').label;   // the page promises a name by the same rule

/* A label may hold the word Deal or Deals only when the job's own place path (its drive_folder, which
   jobFolderOf has already passed) carries that word too ("Resale/Deal/510 Deal Lake Drive"): the address is
   then a place, not a deal. Any other paperwork word, or Deal on a job whose folder has none, is refused. */
function labelAllowed(label, driveFolder, row) {
  if (!hasPaperworkWord(label) || (row && !hasPaperworkWord(label, row))) return true;   // the listing's own street ("12 Lease St") is no lease
  const rest = label.replace(/\bdeals?\b/gi, ' ');
  return !hasPaperworkWord(rest) && /\bdeals?\b/i.test(String(driveFolder || ''));
}

/* Is any segment of the job's own place path paperwork? The path (market, section, town, place, unit) is where
   the job lives, so under a known market (backfill/snapshot.js ROOTS) it is judged as the Drive scan judges it
   (isDealPaperwork): a town called Deal or a street like "510 Deal Lake Drive" is a place, while a folder named
   Offers or Contracts, or a town like "Lease" or "Deal Files", is still paperwork. Under no known market every
   segment is judged strictly, by folder name and by word. */
function placePaperwork(segs) {
  const low = segs.map(s => s.toLowerCase());
  const root = ROOTS.find(r => { const rs = r.path.toLowerCase().split('/'); return rs.length < segs.length && rs.every((x, i) => low[i] === x); });
  if (!root) return segs.some(s => isPaperworkFolder(s) || hasPaperworkWord(s));
  const n = root.path.split('/').length;
  return segs.some((s, i) => isDealPaperwork(s, { isFolder: i >= n, root, level: i - n + 1 }));
}
function capped(p, ms, msg) {
  let t;
  return Promise.race([p, new Promise((res, rej) => { t = setTimeout(() => rej(fail(504, msg)), ms); })]).finally(() => clearTimeout(t));
}

function fail(status, msg) { return Object.assign(new Error(msg), { status, plain: true }); }   // plain: words written for a person
/* the day a piece is made, for its file's name: the team's day, New York's, wherever this PC is */
function localDay(d) { return require('../assets/js/markets.js').nyDay(d); }
/* a ready-made map: a PNG data URL, checked by its first bytes */
function pngOf(image) {
  const m = /^data:image\/png;base64,([A-Za-z0-9+/=\s]+)$/.exec(typeof image === 'string' ? image : '');
  if (!m) throw fail(400, 'The map has to come as a PNG picture.');
  const buf = Buffer.from(m[1], 'base64');
  if (buf.length > MAX_PNG) throw fail(413, 'That map is too large.');
  if (buf.length < 9 || !buf.subarray(0, 8).equals(PNG_SIG)) throw fail(400, 'The map has to come as a PNG picture.');
  return buf;
}

/* what the person pressing Make is told when the folder is somewhere the helper never writes (drive-guard.js) */
const notHere = (why, noun) => ({
  ssdg: 'This ' + noun + '\'s folder is in South Street Development Docs, which the workspace only reads. Link the ' + noun + ' to its GVC folder, then press Make again.',
  off: 'This ' + noun + '\'s folder isn\'t on a GVC listings drive, so nothing was made. Link the ' + noun + ' to its GVC folder, then press Make again.'
})[why];

/* The job's folder on this computer, checked before anything is drawn: a folder linked, a path on a market drive (a
   pitch's may be in the pitches folder) and never under South Street Development Docs, a path that stays under the Drive
   root and lands in such a place too (junctions), and no paperwork word or folder anywhere in it. */
function jobFolderOf(row, root, noun) {
  if (!row.drive_folder) throw fail(409, 'This ' + noun + ' has no Drive folder linked.');
  const segs = String(row.drive_folder).split(/[\\/]+/).filter(Boolean);
  if (segs.length < 2 || segs.some(s => /^[.\s]+$/.test(s) || /[:"<>|*?]/.test(s))) throw fail(400, 'The ' + noun + '\'s Drive folder isn\'t a path the helper writes to.');
  const may = { pitch: noun === 'pitch' };
  const away = placeTrouble(row.drive_folder, may);
  if (away) throw fail(403, notHere(away, noun));
  if (placePaperwork(segs)) throw fail(403, 'The workspace doesn\'t write into that folder.');
  const jobAbs = path.resolve(root, ...segs);
  if (jobAbs.indexOf(root + path.sep) !== 0) throw fail(400, 'The ' + noun + '\'s Drive folder isn\'t a path the helper writes to.');
  if (!fs.existsSync(jobAbs) || !fs.statSync(jobAbs).isDirectory()) throw fail(404, 'The ' + noun + '\'s Drive folder isn\'t on this computer.');
  // the folder itself (or a folder on its way) may be a junction: it must still land under the Drive root
  if (fs.realpathSync(jobAbs).toLowerCase().indexOf(fs.realpathSync(root).toLowerCase() + path.sep) !== 0) {
    throw fail(403, 'The ' + noun + '\'s Drive folder points outside the shared drives.');
  }
  const lands = realTrouble(root, jobAbs, may);
  if (lands) throw fail(403, notHere(lands, noun));
  return jobAbs;
}

/* the address part of the piece's file name */
function labelOf(o) {
  const core = o.row.core || {};
  return safeLabel([core.address, core.unit].filter(Boolean).join(' ')) || safeLabel(o.row.label) || safeLabel((o.file || {}).label) || 'Job';
}
/* what archive.js is told, the same for the look beforehand and the move itself */
function archiveArgs(o, dir) {
  const doc = o.doc || {};
  return { jobAbs: o.jobAbs, dir, spec: o.spec, tool: o.tool, home: homeOf(o.row), outputs: [doc.output].concat(doc.outputs || []),
    allowed: n => labelAllowed(n, o.row.drive_folder, o.row), seen: o.seen || null, idOf: o.idOf, pressed: o.pressed || null, shared: !!o.shared };
}
function wouldMove(o) {
  const dir = findPieceDir(o.jobAbs, o.spec);
  if (!dir) return { dir: null, move: [], left: [] };
  return Object.assign({ dir }, plan(Object.assign(archiveArgs(o, dir), { keep: path.join(dir, 'the new one'), before: Date.now() })));
}
/* Is this folder another open listing's too? A home with one Asana task for its sale and one for its rental has one folder for both, and each keeps
   its own current pieces there. When it can't be told, it counts as shared: then only this listing's own earlier pieces are moved. */
const OVER = ['Sold', 'Rented', 'Archived'];   // off the market counts as open when it is the other kind: it may come back, its pieces with it
async function sharedFolder(client, row, pitch) {
  if (!row || !row.drive_folder) return false;
  try {
    if ((await client.select('properties', { drive_folder: row.drive_folder }, 'id,kind,stage,side')).some(p => p.id !== row.id && p.id !== row.won_property_id && p.side !== 'buy' && OVER.indexOf(p.stage) === -1 && !(p.stage === 'Off market' && p.kind === row.kind))) return true;
    return (await client.select('pitches', { drive_folder: row.drive_folder }, 'id,outcome,asana_gid')).some(p => p.id !== (pitch ? row.id : null) && p.outcome === 'open' && !(p.asana_gid && p.asana_gid === row.asana_gid));   // a listing's own pitch is no other job
  } catch (e) { return true; }
}

/* A drawn piece written into its folder (never overwriting), every older file there moved into
   Archive\ (archive.js), and its Drive link looked up. file = { pdf, label? }; doc = the piece's record { output, outputs };
   shared = sharedFolder(): a rental's file then says it is the rental's, as the two stand side by side. */
async function writePiece(o) {
  const { jobAbs, spec } = o;
  const { dir, made } = pieceDir(jobAbs, spec);
  // a junction or link inside the job folder must not carry the write somewhere else
  const realDir = fs.realpathSync(dir).toLowerCase(), realJob = fs.realpathSync(jobAbs).toLowerCase();
  if (realDir.indexOf(realJob + path.sep) !== 0) {
    throw fail(403, 'The job\'s ' + spec.words + ' folder points outside the job folder.');
  }
  const rel = abs => path.relative(jobAbs, abs).split(path.sep).join('/');
  if (rel(dir).split('/').some(s => isPaperworkFolder(s) || hasPaperworkWord(s))) throw fail(403, 'The workspace doesn\'t write into that folder.');
  const label = labelOf(o) + (o.shared && o.row.kind === 'rental' ? ' rental' : '');
  if (!labelAllowed(label, o.row.drive_folder, o.row)) throw fail(403, 'The workspace doesn\'t write a file with that name.');
  const file = await savePdf(o.file.pdf, dir, spec.prefix, label, o.today(), spec.ext);
  if (!insideJobPiece(file, jobAbs, dir)) throw fail(500, 'The helper wrote somewhere it shouldn\'t have: ' + file);

  // the file is on Drive now: nothing after this may turn the answer into an error
  const doc = o.doc || {};
  // only the current version stays at the folder's top (D124); one that couldn't be moved is said (archive.js)
  let moved = [], left = [];
  try {
    ({ moved, left } = archiveOld(Object.assign(archiveArgs(o, dir), { keep: file })));
  } catch (e) { left = [{ name: null, why: 'unread' }]; }   // the folder couldn't be looked through: said, never swallowed
  const late = left.filter(l => l.why === 'new'), rest = left.filter(l => l.why !== 'new');   // one that turned up during the make is nothing to tidy
  const leftMore = Math.max(0, rest.length - MAX_LEFT);
  left = rest.slice(0, MAX_LEFT).concat(late.slice(0, MAX_LEFT));
  const prev = doc.output && doc.output.via === 'helper' && doc.output.path ? String(doc.output.path).split(/[\\/]+/).pop().toLowerCase() : null;
  const gone = prev && moved.filter(m => m.from.split('/').pop().toLowerCase() === prev)[0], stays = prev && left.filter(l => l.name && l.name.toLowerCase() === prev)[0];
  const archived = gone || (stays ? { left: doc.output.path, why: stays.why } : null);
  const st = fs.statSync(file);
  // Drive for Desktop gives a new file its real id once the upload lands (until then a stand-in)
  const tries = Math.max(1, Math.ceil((o.linkMs || LINK_MS) / 1000));
  let url = null;
  for (let i = 0; i < tries && !url; i++) {
    try { url = o.driveLink(file, false); } catch (e) { url = null; }
    if (!url && i < tries - 1) await o.sleep(1000);
  }
  return { path: rel(file), name: path.basename(file), size: st.size, modified: st.mtime.toISOString(), url, archived, moved, left, leftMore, folderMade: made };
}

function pieceRoute(o) {
  const root = path.resolve(o.driveRoot);
  const today = o.today || (() => localDay(new Date()));
  const sleep = o.sleep || (ms => new Promise(r => setTimeout(r, ms)));
  const renderMs = o.renderMs || RENDER_MS;
  const db = typeof o.db === 'function' ? o.db : () => o.db;

  return async (body, cfg) => {
    body = body || {};
    const spec = typeof body.tool === 'string' && Object.prototype.hasOwnProperty.call(PIECES, body.tool) ? PIECES[body.tool] : null;
    if (!spec) throw fail(400, 'The helper can\'t make a ' + String(body.tool || 'piece') + ' yet.');
    const hasP = typeof body.propertyId === 'string' && body.propertyId, hasQ = typeof body.pitchId === 'string' && body.pitchId;
    if (!hasP === !hasQ) throw fail(400, 'The request didn\'t say which job.');
    const table = hasQ ? 'pitches' : 'properties';
    if (spec.owners.indexOf(table) === -1) throw fail(400, 'A pitch doesn\'t have a ' + spec.words + '.');
    const ready = spec.ext === 'png' ? pngOf(body.image) : null;
    if (!ready && (!body.state || typeof body.state !== 'object' || Array.isArray(body.state))) throw fail(400, 'The request had no ' + spec.words + ' to print.');
    const client = db(cfg);
    if (client.ready && !client.ready()) throw fail(503, 'The helper has no account yet, so it can\'t read the job.');

    const row = (await client.select(table, { id: hasQ ? body.pitchId : body.propertyId }, 'id,drive_folder,label,market,core,asana_gid,' + (hasQ ? 'won_property_id' : 'kind')))[0];
    const noun = table === 'pitches' ? 'pitch' : 'listing';
    if (!row) throw fail(404, 'No ' + noun + ' with that id.');
    const jobAbs = jobFolderOf(row, root, noun);
    // files a person added are waiting to be named and moved in this folder (file_marks, 0096): the builder's makes are refused by the database
    const filing = async () => {
      if (!hasP) return;
      const rows = await Promise.all(['waiting', 'working'].map(s => client.select('file_marks', { property_id: row.id, status: s }, 'id', { limit: 1 }).catch(e => { if (e.status === 404) return []; throw e; })));
      if (rows.some(r => r && r.length)) throw fail(409, 'Files are waiting to be sorted into this listing\'s folder, or being sorted now. Nothing was made. Try again when that\'s done.');
    };
    await filing();
    const pressed = Date.now();

    const owner = table === 'pitches' ? { pitch_id: row.id, tool: body.tool } : { property_id: row.id, tool: body.tool };
    const doc = (await client.select('documents', owner, 'output,outputs'))[0] || {};
    const paper = PAPERS.indexOf(body.paper) !== -1 ? body.paper : (body.tool === 'showsheet' ? 'a5' : null);
    let r;
    if (ready) r = { pdf: ready, pages: 1 };
    else {
      r = await capped(o.render({ tool: body.tool, state: body.state, paper, siteBase: cfg.siteBase }), renderMs,
        'The ' + spec.words + ' took too long to draw. Nothing was saved; try again.');
    }
    await filing();
    // checked again: drawing takes minutes, and the folder may lead elsewhere by now
    const w = await writePiece({ jobAbs: jobFolderOf(row, root, noun), spec, tool: body.tool, row, file: r, doc, shared: await sharedFolder(client, row, hasQ), pressed, today, sleep, driveLink: o.driveLink });
    return { ok: true, path: w.path, name: w.name, size: w.size, modified: w.modified, url: w.url, pages: r.pages,
      archived: w.archived, moved: w.moved, left: w.left, leftMore: w.leftMore, folderMade: w.folderMade };
  };
}

module.exports = { placePaperwork, sharedFolder, pieceRoute, labelAllowed, safeLabel, jobFolderOf, wouldMove, writePiece, capped, fail, localDay, RENDER_MS };
