/* ============================================================
   THE BACKFILL CLI (stage 3): plan, run and undo the folder, name and path backfill.
   Nothing is changed until Matt ticks a row on the review Sheet and `run` is asked for.

     node helper/backfill.js plan [--sheet <id>] [--out <dir>]
         snapshot the drives, read the database and Asana (reads only), read Matt's corrections
         from the Sheet when --sheet is given, plan, write the Sheet (a new one the first time:
         its link is printed; --sheet rewrites that one), <out>/backfill-plan-<date>-<time>.md / .json and the
         drive snapshot it planned from, <out>/drive-snapshot-<date>-<time>.json (a later plan the same day never
         overwrites an earlier one).
     node helper/backfill.js run --sheet <id> [--rows P:…,B:…] [--out <dir>]
         only while the helper is stopped (nothing answering on 127.0.0.1:47610) and G:\Shared drives
         is there: plans afresh with the Sheet's corrections, runs the ticked rows whose check still
         matches (--rows: only those), writes <out>/backfill-log-<date>-<time>.jsonl.
     node helper/backfill.js undo <log> --sheet <id> [--out <dir>]
         (like run, only while the helper is stopped and G:\Shared drives is there)
         reverses that log's done lines, writes <out>/backfill-undo-<date>-<time>.jsonl, then takes
         the tick off every row it touched with "Undone: tick again" in its Questions cell.
     node helper/backfill.js check [--out <dir>]
         reads the database only: prints every deal whose Asana name, folder or folder names still
         differ from the standard (kept ones apart: the run left them for a clash or paperwork) and
         the count. 0 after a full run.

   Every --out defaults to the main checkout's exports\ (absolute), from a worktree too. Before each
   time the Sheet is rewritten or unticked, what it held is saved to <out>/backfill-sheet-before-
   <date>-<time>.json (rewriting clears it first, so a stop in between would lose Matt's corrections).
   Asana is reached only through helper/asana-backfill.js asanaCaller; this file sends nothing itself.
   ============================================================ */
'use strict';

const fs = require('fs'), path = require('path'), net = require('net');
const N = require('../assets/js/naming.js');
const ADDR = require('../assets/js/address-aliases.js');
const LINK = require('../assets/js/folder-link.js');
const S = require('./backfill/snapshot.js');
const L = require('./backfill/logs.js');
const SH = require('./backfill/sheet.js');
const R = require('./backfill/run.js');
const { planBackfill } = require('./backfill/plan.js');
const AB = require('./asana-backfill.js');
const NT = require('./notices.js');
const CK = require('./backfill/check.js');

const { MAIN_EXPORTS } = require('./config.js');   // the main checkout's exports, even from a worktree
const DRIVE_ROOT = 'G:\\Shared drives';
const HELPER_PORT = 47610;
const UNDONE = 'Undone: tick again';

const pad = x => String(x).padStart(2, '0');
function stampOf(now) {
  const d = now ? new Date(typeof now === 'function' ? now() : now) : new Date();
  return { date: d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()), time: pad(d.getHours()) + pad(d.getMinutes()) + pad(d.getSeconds()) };
}

/* ---------------- what the planner reads ---------------- */

/* each listing task's market: the listing project it is in (the helper's own map), else a deal's */
function marketOfProjects(listings, props) {
  const m = new Map();
  Object.keys(listings || {}).forEach(k => m.set(String(listings[k]), k));
  (props || []).forEach(p => { if (p && p.asana && p.asana.projectGid && p.market) m.set(String(p.asana.projectGid), p.market); });
  return m;
}

/* the folder a task with no deal would have, found by its address among the snapshot's folder names */
async function foundByAddress(snap, tasks, marketOf) {
  const D = S.lister(snap), out = {};
  for (const t of tasks) {
    if (t.property_id || t.pitch_id) continue;
    const s = ADDR.splitName(N.baseName(t.name || ''));
    const market = t.market || marketOf.get(String(t.project_gid)) || null;
    if (!s.street || !market) continue;
    const row = { core: { address: s.street, unit: s.unit || '' }, label: t.name, market };
    let paths = [];
    try { paths = await LINK.suggest(D, ADDR, 'properties', row); } catch (e) { paths = []; }
    const nycUnit = market === 'NYC' && s.unit;
    const hit = paths.find(p => !nycUnit || p.split('/').length === 'GVC - New York/Building Information'.split('/').length + 2);
    out[t.gid] = hit || null;
  }
  return out;
}

/* deps = { db, call, snapshot: () => snap, listings } -> the planner's input (overrides and priorLogs added by the caller) */
async function gather(deps) {
  const db = deps.db, call = deps.call;
  const props = await db.select('properties', null, '*');
  const places = await db.select('places', null, '*');
  const devs = await db.select('dev_projects', null, '*');
  for (const d of devs) {
    if (!d.asana_project_gid) continue;
    const p = await call('GET', '/projects/' + encodeURIComponent(d.asana_project_gid) + '?opt_fields=html_notes');
    d.notesFirstLine = AB.firstLine((p && p.html_notes) || '');
  }
  const pitches = await db.select('pitches', null, '*');
  const docs = await db.select('documents', null, 'property_id,pitch_id,tool,output,outputs,built_from,state');
  const requests = await db.select('piece_requests', null, 'id,property_id,pitch_id,result');
  const floorplans = await db.select('floorplans', null, 'id,property_id,geometry_path');
  const marketOf = marketOfProjects(deps.listings, props);
  const tasks = (await db.select('asana_tasks', { kind: 'listing' }, 'gid,project_gid,kind,name,fields,property_id,pitch_id,ignored'))
    .map(t => Object.assign({}, t, { market: marketOf.get(String(t.project_gid)) || null }));
  const de = await db.select('de_listings', null, 'de_listing_id,raw');
  const snapshot = deps.snapshot();
  const found = await foundByAddress(snapshot, tasks, marketOf);
  const linked = props.find(p => p && p.asana_gid && p.side !== 'buy');
  const propertyTypeOptions = linked ? await AB.readPropertyTypeOptions(call, linked.asana_gid) : null;
  const hoodOptions = linked ? await AB.readHoodOptions(call, linked.asana_gid) : null;
  return { props, places, devs, pitches, docs, requests, floorplans, tasks, found, snapshot, de, propertyTypeOptions, hoodOptions };
}

function saveSheetBefore(out, tabs, now) {
  const s = stampOf(now);
  fs.mkdirSync(out, { recursive: true });
  const file = path.join(out, 'backfill-sheet-before-' + s.date + '-' + s.time + '.json');
  fs.writeFileSync(file, JSON.stringify(tabs));
  return file;
}

function planReport(plan, tabs, date) {
  const lines = ['# Backfill plan ' + date, '', 'Nothing was changed. Rows per tab:', ''];
  SH.TABS.forEach(t => lines.push('- ' + t + ': ' + Math.max(0, (tabs[t] || []).length - 1)));
  lines.push('', '## Questions', '');
  if (!plan.questions.length) lines.push('None.');
  plan.questions.forEach(r => r.questions.forEach(q => lines.push('- ' + r.id + ': ' + q)));
  return lines.join('\n') + '\n';
}

/* ---------------- the commands ---------------- */

async function planCommand(o) {
  const out = o.out || MAIN_EXPORTS, s = stampOf(o.now), say = o.say || console.log;
  const input = await gather(o.deps);
  let before = null, sheetId = o.sheetId || null;
  if (sheetId) before = await o.door.read(sheetId);
  input.overrides = before ? SH.decisions(before).overrides : {};
  input.priorLogs = L.readLogs(out);
  const plan = planBackfill(input);
  const tabs = SH.toTabs(plan.rows, plan.questions, before || {});
  if (sheetId) { saveSheetBefore(out, before, o.now); await o.door.write(sheetId, tabs); }
  else {
    sheetId = await o.door.create('GVC backfill review ' + s.date);
    await o.door.write(sheetId, tabs);
    say('Made the review Sheet: https://docs.google.com/spreadsheets/d/' + sheetId);
  }
  fs.mkdirSync(out, { recursive: true });
  const stem = s.date + '-' + s.time;
  const md = path.join(out, 'backfill-plan-' + stem + '.md'), json = path.join(out, 'backfill-plan-' + stem + '.json');
  const snapFile = path.join(out, 'drive-snapshot-' + stem + '.json');
  fs.writeFileSync(snapFile, JSON.stringify(input.snapshot));   // the "before" record this plan was made from
  fs.writeFileSync(md, planReport(plan, tabs, s.date));
  fs.writeFileSync(json, JSON.stringify(plan.rows, null, 1));
  say(plan.rows.length + ' rows, ' + plan.questions.length + ' with a question. ' + md);
  return { sheetId, rows: plan.rows, md, json, snapshotFile: snapFile };
}

function helperAnswering(port) {
  return new Promise(resolve => {
    const sock = net.connect({ host: '127.0.0.1', port: port || HELPER_PORT });
    const done = v => { sock.destroy(); resolve(v); };
    sock.once('connect', () => done(true));
    sock.once('error', () => done(false));
    sock.setTimeout(1500, () => done(false));
  });
}

/* one run tells 50 people at most, counted and taken before its first change (notices.js): `ops` are its writes to Asana, { gid } or { projectGid } */
async function takeFor(deps, ops, job) {
  const counts = {}, read = p => deps.call('GET', p);
  for (const op of ops) {
    const gid = String(op.gid || op.projectGid), t = await NT.told({ path: (op.gid ? '/tasks/' : '/projects/') + gid, body: {} }, read);
    if (t.n === null) throw new Error('The people who follow task ' + gid + ' could not be read. Nothing was changed.');
    counts[gid] = (counts[gid] || 0) + t.n;
  }
  if (!ops.length) return deps.call;
  const got = await NT.chunk(deps.db, job, counts);
  if (got.tooMany) throw new Error('That would tell ' + got.tooMany + ' people at once, and the limit is ' + NT.LIMIT + '. Nothing was changed. Pick fewer rows with --rows.');
  if (got.away) throw new Error('How many people have been told in the last hour could not be looked up, so nothing was changed. Try again in a few minutes.');
  if (got.held) throw new Error('Automatic changes are stopped at ' + NT.LIMIT + ' people in an hour. Matt starts them again on the Errors page. Nothing was changed.');
  return NT.telling(deps.call, got.tells);
}

async function runCommand(o) {
  const out = o.out || MAIN_EXPORTS, s = stampOf(o.now), say = o.say || console.log;
  const driveRoot = o.driveRoot || DRIVE_ROOT;
  if (!o.sheetId) throw new Error('Say which Sheet: run --sheet <id>.');
  if (await (o.helperUp || helperAnswering)()) throw new Error('The helper is running. Stop it first, so nothing scans or makes a piece mid-run.');
  if (!fs.existsSync(driveRoot)) throw new Error(driveRoot + " isn't there: is Google Drive for Desktop running?");
  const input = await gather(o.deps);
  const tabs = await o.door.read(o.sheetId);
  const dec = SH.decisions(tabs);
  input.overrides = dec.overrides;
  input.priorLogs = L.readLogs(out);
  const plan = planBackfill(input);
  let ok = dec.ok;
  if (o.only && o.only.length) { ok = {}; o.only.forEach(id => { if (Object.prototype.hasOwnProperty.call(dec.ok, id)) ok[id] = dec.ok[id]; }); }
  fs.mkdirSync(out, { recursive: true });
  const logFile = path.join(out, 'backfill-log-' + s.date + '-' + s.time + '.jsonl');
  const has = id => Object.prototype.hasOwnProperty.call(ok, id);
  const call = await takeFor(o.deps, [].concat(...plan.rows.filter(r => r && has(r.id)).map(r => r.ops || [])).filter(op => /^asana-/.test(op.op)), 'the backfill');
  const res = await R.runRows({ rows: plan.rows, ok, driveRoot, db: o.deps.db, call, log: R.fileLog(logFile), now: o.now, priorLogs: input.priorLogs });
  say(res.applied.length + ' applied, ' + res.skipped.filter(x => x.why !== 'Not ticked').length + ' skipped, ' + res.failed.length + ' failed. Log: ' + logFile);
  res.failed.forEach(f => say('  failed ' + f.id + ': ' + f.why));
  Object.keys(res.notes || {}).forEach(id => res.notes[id].forEach(t => say('  ' + id + ': ' + t)));
  return Object.assign({ logFile }, res);
}

async function undoCommand(o) {
  const out = o.out || MAIN_EXPORTS, s = stampOf(o.now), say = o.say || console.log;
  if (!o.sheetId) throw new Error('Say which Sheet: undo <log> --sheet <id>, so the undone rows lose their tick.');
  let logFile = o.logFile;
  if (!logFile) throw new Error('Say which log to undo.');
  if (!fs.existsSync(logFile) && fs.existsSync(path.join(out, logFile))) logFile = path.join(out, logFile);
  if (!fs.existsSync(logFile)) throw new Error("That log isn't there: " + logFile);
  const driveRoot = o.driveRoot || DRIVE_ROOT;
  if (await (o.helperUp || helperAnswering)()) throw new Error('The helper is running. Stop it first, so nothing scans or makes a piece mid-undo.');
  if (!fs.existsSync(driveRoot)) throw new Error(driveRoot + " isn't there: is Google Drive for Desktop running?");
  fs.mkdirSync(out, { recursive: true });
  const ufile = path.join(out, 'backfill-undo-' + s.date + '-' + s.time + '.jsonl');
  const res = await R.undo({ logFile, driveRoot, db: o.deps.db, call: o.deps.call, rows: o.only && o.only.length ? o.only : null, take: ops => takeFor(o.deps, ops, 'the backfill undo'), log: R.fileLog(ufile), now: o.now });
  if (res.rows.length) {
    saveSheetBefore(out, await o.door.read(o.sheetId), o.now);
    await o.door.untick(o.sheetId, res.rows, UNDONE);
  }
  say(res.undone + ' undone, ' + res.failed.length + ' could not be. Log: ' + ufile);
  res.failed.forEach(f => say('  ' + f.row + ' ' + f.op + ': ' + f.why));
  (res.notes || []).forEach(f => say('  ' + f.row + ' ' + f.op + ': ' + f.why));
  return Object.assign({ undoFile: ufile }, res);
}

async function checkCommand(o) {
  const out = o.out || MAIN_EXPORTS, say = o.say || console.log, db = o.deps.db;
  const props = await db.select('properties', null, '*');
  const devs = await db.select('dev_projects', null, '*');
  const tasks = await db.select('asana_tasks', { kind: 'listing' }, 'gid,name,fields');
  const rows = CK.agreement({ props, tasks, devs, priorLogs: L.readLogs(out) });
  const open = rows.filter(r => !r.kept), kept = rows.filter(r => r.kept);
  const show = r => '  ' + r.propertyId + ' ' + r.what + ': ' + r.have + ' -> ' + r.want;
  open.forEach(r => say(show(r)));
  if (kept.length) { say('Kept by the run (a clash or paperwork):'); kept.forEach(r => say(show(r))); }
  say(open.length + ' to fix' + (kept.length ? ', ' + kept.length + ' kept' : '') + '.');
  return { rows, open, kept };
}

/* ---------------- the command line ---------------- */

const USAGE = [
  'node helper/backfill.js plan [--sheet <id>] [--out <dir>]',
  'node helper/backfill.js run --sheet <id> [--rows P:x,B:y] [--out <dir>]',
  'node helper/backfill.js undo <log> --sheet <id> [--rows P:x,B:y] [--out <dir>]',
  'node helper/backfill.js check [--out <dir>]'
].join('\n');

/* check reads the database only, so { check: true } builds neither the Asana caller nor the Sheet door
   (a PC with no Asana token can still run it) */
function realDeps(o) {
  const { loadConfig, DEFAULTS } = require('./config.js');
  const cfg = loadConfig();
  const db = require('./supabase.js').createClient(cfg);
  if (!db.ready()) throw new Error('The helper has no database sign-in yet.');
  if (o && o.check) return { deps: { db }, door: null };
  const call = AB.asanaCaller(cfg);
  const listings = (cfg.asana && cfg.asana.listings) || DEFAULTS.asana.listings;
  return { deps: { db, call, listings, snapshot: () => S.snapshot({}) }, door: SH.createSheetDoor(cfg, {}) };
}

async function main(argv) {
  const a = argv.slice(), cmd = a.shift();
  const arg = k => { const i = a.indexOf(k); return i === -1 ? null : a[i + 1]; };
  const out = arg('--out') || MAIN_EXPORTS, sheetId = arg('--sheet');
  if (cmd === 'plan') { const r = realDeps(); return planCommand({ deps: r.deps, door: r.door, sheetId, out }); }
  if (cmd === 'run') {
    const r = realDeps(), rows = arg('--rows');
    return runCommand({ deps: r.deps, door: r.door, sheetId, out, only: rows ? rows.split(',').map(x => x.trim()).filter(Boolean) : null });
  }
  if (cmd === 'undo') { const r = realDeps(), rows = arg('--rows'); return undoCommand({ only: rows ? rows.split(',').map(x => x.trim()).filter(Boolean) : null, deps: r.deps, door: r.door, sheetId, out, logFile: a[0] && !/^--/.test(a[0]) ? a[0] : null }); }
  if (cmd === 'check') { const r = realDeps({ check: true }); return checkCommand({ deps: r.deps, out }); }
  throw new Error(USAGE);
}

if (require.main === module) main(process.argv.slice(2)).catch(e => { console.log(e.message); process.exit(1); });

module.exports = { takeFor, planCommand, runCommand, undoCommand, checkCommand, gather, marketOfProjects, foundByAddress, helperAnswering, saveSheetBefore, stampOf, realDeps, MAIN_EXPORTS, UNDONE };
