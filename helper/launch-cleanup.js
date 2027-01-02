/* ============================================================
   THE LAUNCH CLEANUP COUNTER (stage 9, decision 61): how many live listings' pieces were made before
   2026 or have fallen behind, counted on a Sheet. READ ONLY: it reads the database and writes one local
   CSV and one new Sheet in Matt's Drive. Nothing goes to the database, the shared Drive folders or Asana.

     node helper/launch-cleanup.js [--out <dir>] [--no-sheet]

       --out <dir>   where the CSV goes (default: the main checkout's exports\, from a worktree too)
       --no-sheet    the CSV only

   It reads properties (with their nightly scan), documents, piece_requests and dev_projects, and asks the
   job page's own judgement (assets/js/job-page/kit.js judgeAll, with no live Drive read) about each live
   listing's six helper-made pieces: showsheet, brochure, Just Listed and Just Sold postcards, Seller
   Package, signage. Because no Drive read is made, a changed photo or floorplan date isn't seen: the Out
   of date count is a floor, and the Totals tab says so.

   Live jobs (Prep, Live, Accepted offer, In contract) get one row per piece:
     Done                made in 2026 or later
     Made before 2026    counts as out of date (decision 61); a piece both out of date and old lands here
     Out of date         changed on the job since it was made (what changed, in Notes)
     Not made            nothing made, no file found
     Not tracked         a file is there but no helper PDF (showsheet, brochure and signage only)
   A piece with no date from any source is still Done or Out of date, with "date unknown" in Notes.
   Date order: documents.built_at, documents.output.madeAt, the newest finished piece_requests result.madeAt,
   then the scan's file date (brochure and signage only).
   Sold, Rented and Off market jobs get one row per file found, "Recorded as is".
   Left out: pitches, archived and Not won, our own purchases, a development's own house listing, and the
   Just Sold postcard of a job that isn't sold and has none.
   No price and no client data ever reaches the output.

   PURE: rowsFor(data, kit), totalsOf(rows), toCsv(rows), tabsOf(rows), checkSheet(tabs, rows). run() does the I/O.
   ============================================================ */
'use strict';

const fs = require('fs'), path = require('path');

const { MAIN_EXPORTS } = require('./config.js');   // the main checkout's exports, even from a worktree
const LIVE = ['Prep', 'Live', 'Accepted offer', 'In contract'];
const CLOSED = ['Sold', 'Rented', 'Off market'];
const MARKETS = ['NYC', 'NJ', 'FL'];
const UNKNOWN = 'Unknown market';
const HEAD = ['Job', 'Market', 'Stage', 'Piece', 'State', 'Date', 'Drive link', 'Notes'];
const STATES = ['Done', 'Made before 2026', 'Out of date', 'Not made', 'Not tracked', 'Recorded as is'];
const PIECE = { showsheet: 'Showsheet', brochure: 'Brochure', 'postcard-listed': 'Just Listed postcard', 'postcard-sold': 'Just Sold postcard',
  seller: 'Seller Package', signage: 'Signage', floorplan: 'Floorplan', photos: 'Photos', postcard: 'Postcard', video: 'Video', openhouse: 'Open house' };
const FOLDER_KEY = { brochure: 'brochure', signage: 'signage' };   // the pieces the scan can date by file (kit.js FOLDER_KEY)
const DRIVE_LINK = /^https:\/\/drive\.google\.com\//;
const FLOOR_NOTE = 'Out of date is a floor: no live Drive read is made, so a changed photo or floorplan date is not seen here.';

/* ---------- kit.js in plain Node: the same globals scripts/test-kit-judge.js sets ---------- */
function loadKit() {
  if (global.GVC_JP && global.GVC_JP.kit && global.GVC_JP.kit.judgeAll) return global.GVC_JP.kit;
  const root = path.join(__dirname, '..', 'assets', 'js');
  global.window = global;
  global.GVC_SHEETJOB = require(path.join(root, 'sheet-job.js'));
  global.GVC_PIECEJOB = require(path.join(root, 'piece-job.js'));
  global.GVC_STALE = require(path.join(root, 'piece-stale.js'));
  global.GVC_DRIVE_RULES = require(path.join(root, 'drive-rules.js'));
  global.GVC_KIT = require(path.join(root, 'kit-track.js'));
  global.GVC_MARKETS = require(path.join(root, 'markets.js'));   // kit.js asks it whether a market has signs
  global.GVC_JP = global.GVC_JP || { drive: { day: () => '', msgs: {} } };
  require(path.join(root, 'job-page', 'kit.js'));
  return global.GVC_JP.kit;
}

/* ---------- small helpers ---------- */
const ms = v => { const t = Date.parse(v); return isNaN(t) ? 0 : t; };
// a day in New York, YYYY-MM-DD, or ''
function dayOf(v) {
  const t = ms(v);
  return t ? new Date(t).toLocaleDateString('en-CA', { timeZone: 'America/New_York' }) : '';
}
function jobName(p) {
  const core = p.core || {};
  if (p.label) return String(p.label);
  const a = [core.address, core.unit].filter(Boolean).join(' ');
  return a || String(p.slug || 'Untitled listing');
}
const marketOf = p => MARKETS.indexOf(p.market) !== -1 ? p.market : UNKNOWN;
const driveUrl = u => DRIVE_LINK.test(String(u || '')) ? String(u) : '';

/* the newest finished request's result for a property's tool */
function requestResult(requests, propertyId, tool) {
  return (requests || []).filter(r => r && r.property_id === propertyId && r.tool === tool && r.status === 'done' && r.result)
    .sort((a, b) => ms((b.result || {}).madeAt) - ms((a.result || {}).madeAt))[0] || null;
}
function scanFile(p, tool) {
  const key = FOLDER_KEY[tool], list = key && ((p.scan && p.scan.pieces) || {})[key];
  return (list || []).filter(f => f && !f.archived && !f.design && !f.work).sort((a, b) => ms(b.modified) - ms(a.modified))[0] || null;
}

/* ---------- the rows ---------- */
function rowsFor(data, kit) {
  kit = kit || loadKit();
  const houses = new Set((data.devs || []).map(d => d && d.house_listing_id).filter(Boolean));
  const docsBy = {}, reqBy = data.requests || [];
  (data.documents || []).forEach(d => { if (d && d.property_id) (docsBy[d.property_id] = docsBy[d.property_id] || []).push(d); });
  const out = [];
  const props = (data.properties || []).slice().sort((a, b) => jobName(a).localeCompare(jobName(b)) || String(a.id).localeCompare(String(b.id)));
  props.forEach(p => {
    if (!p || p.side === 'buy' || houses.has(p.id)) return;
    const base = { job: jobName(p), market: marketOf(p), stage: p.stage };
    if (CLOSED.indexOf(p.stage) !== -1) {
      Object.keys((p.scan && p.scan.pieces) || {}).forEach(key => {
        p.scan.pieces[key].filter(f => f && !f.archived && !f.design && !f.work).forEach(f => out.push(Object.assign({}, base, {
          piece: PIECE[key] || key, state: 'Recorded as is', date: dayOf(f.modified), link: driveUrl(f.url), notes: '' })));
      });
      return;
    }
    if (LIVE.indexOf(p.stage) === -1) return;
    const docs = docsBy[p.id] || [];
    const ctx = { kind: 'listing', row: Object.assign({}, p, { kind: p.kind || 'sale' }),
      doc: docs.filter(d => d.tool === 'showsheet')[0] || null, docs: docs.filter(d => d.tool !== 'showsheet'), requests: [] };
    (kit.judgeAll(ctx, {}, false) || []).forEach(x => {
      const s = x.s || {};
      if (x.tool === 'postcard-sold' && !kit.soldYet(ctx) && s.state === 'none') return;   // as kit.js does: not asked for yet
      const doc = docs.filter(d => d.tool === x.tool)[0] || null;
      const req = requestResult(reqBy, p.id, x.tool), file = scanFile(p, x.tool);
      const date = dayOf((doc && doc.built_at) || ((doc && doc.output) || {}).madeAt || (req && req.result.madeAt) || (file && file.modified));
      const link = driveUrl(((doc && doc.output) || {}).url) || driveUrl(req && req.result.url) || driveUrl(file && file.url);
      let state, notes = '';
      if (s.state === 'untracked') state = 'Not tracked';
      else if (s.state === 'fresh' || s.state === 'added' || s.state === 'stale') {
        const old = date && date < '2026';
        state = old ? 'Made before 2026' : s.state === 'stale' ? 'Out of date' : 'Done';
        if (s.state === 'stale' && !old) notes = global.GVC_STALE.words(s.changes || []);
        if (s.state === 'stale' && old) notes = 'Also changed since: ' + global.GVC_STALE.words(s.changes || []);
        if (!date) notes = (notes ? notes + '; ' : '') + 'date unknown';
      } else state = 'Not made';
      out.push(Object.assign({}, base, { piece: PIECE[x.tool] || x.tool, state, date, link: state === 'Not made' ? '' : link, notes }));
    });
  });
  return out;
}

/* ---------- counts, CSV and the Sheet's tabs ---------- */
function totalsOf(rows) {
  const blank = () => { const o = { rows: 0, unknownDate: 0 }; STATES.forEach(s => { o[s] = 0; }); return o; };
  const by = { 'All markets': blank() };
  MARKETS.concat(UNKNOWN).forEach(m => { by[m] = blank(); });
  rows.forEach(r => {
    [by[r.market], by['All markets']].forEach(t => {
      t.rows++; t[r.state]++;
      if (/date unknown/.test(r.notes || '')) t.unknownDate++;
    });
  });
  return by;
}
const cells = r => [r.job, r.market, r.stage, r.piece, r.state, r.date, r.link, r.notes];
// a cell starting with = + @ would run as a formula in Excel
const safe = v => /^[=+\-@\t\r]/.test(String(v)) ? "'" + v : String(v == null ? '' : v);
function toCsv(rows) {
  const q = v => '"' + safe(v).replace(/"/g, '""') + '"';
  return '\ufeff' + [HEAD].concat(rows.map(cells)).map(r => r.map(q).join(',')).join('\r\n') + '\r\n';
}
function tabsOf(rows) {
  const tabs = {};
  MARKETS.concat(UNKNOWN).forEach(m => { tabs[m] = [HEAD.slice()].concat(rows.filter(r => r.market === m).map(cells)); });
  const t = totalsOf(rows);
  const head = ['Market', 'Rows'].concat(STATES, ['Date unknown']);
  tabs.Totals = [head].concat(['All markets'].concat(MARKETS, UNKNOWN).map(k => [k, t[k].rows].concat(STATES.map(s => t[k][s]), [t[k].unknownDate])));
  tabs.Totals.push([], [FLOOR_NOTE], ['Made before 2026 counts as out of date (decision 61). Sold, Rented and Off market jobs are recorded as is, not listed for a remake.']);
  return tabs;
}
/* the Sheet read back against the rows: every market tab's rows, and every Totals line, must match */
function checkSheet(back, rows) {
  const problems = [], want = totalsOf(rows);
  let sum = 0;
  MARKETS.concat(UNKNOWN).forEach(m => {
    const n = Math.max(0, ((back || {})[m] || []).length - 1);
    sum += n;
    if (n !== want[m].rows) problems.push(m + ' tab has ' + n + ' rows, the CSV has ' + want[m].rows);
  });
  if (sum !== rows.length) problems.push('the tabs hold ' + sum + ' rows in all, the CSV has ' + rows.length);
  const totals = ((back || {}).Totals || []), head = totals[0] || [];
  ['All markets'].concat(MARKETS, UNKNOWN).forEach(k => {
    const line = totals.filter(r => r[0] === k)[0];
    if (!line) { problems.push('Totals has no ' + k + ' line'); return; }
    const got = {};
    head.forEach((h, i) => { got[h] = Number(line[i]); });
    const w = { Rows: want[k].rows, 'Date unknown': want[k].unknownDate };
    STATES.forEach(s => { w[s] = want[k][s]; });
    Object.keys(w).forEach(h => { if (got[h] !== w[h]) problems.push('Totals ' + k + ' ' + h + ' is ' + got[h] + ', the CSV says ' + w[h]); });
  });
  return { ok: !problems.length, problems };
}

/* ---------- reading, and the run ---------- */
async function readAll(db) {
  const properties = await db.select('properties', null, '*');
  const documents = (await db.select('documents', null, 'property_id,tool,built_at,built_from,output')).filter(d => d.property_id);
  const requests = await db.select('piece_requests', { status: 'done' }, 'property_id,tool,status,result');
  const devs = await db.select('dev_projects', null, 'id,house_listing_id');
  return { properties, documents, requests, devs };
}
const pad = n => String(n).padStart(2, '0');
const stampOf = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const timeOf = d => pad(d.getHours()) + pad(d.getMinutes()) + pad(d.getSeconds());

/* deps: { db, door (createTabsDoor, optional), now, out, kit, log } */
async function run(deps) {
  const log = deps.log || console.log, now = (deps.now || (() => new Date()))();
  const rows = rowsFor(await readAll(deps.db), deps.kit);
  const dir = deps.out || MAIN_EXPORTS;
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'launch-cleanup-' + stampOf(now) + '-' + timeOf(now) + '.csv');
  fs.writeFileSync(file, toCsv(rows), { flag: 'wx' });   // never overwrites an earlier count
  const result = { rows, file, totals: totalsOf(rows), sheetId: null, check: null };
  log(rows.length + ' rows counted. CSV: ' + file);
  const door = deps.door;
  if (!door || !door.ready()) { log(door ? 'Not signed in to Google yet, so no Sheet was made. Run node helper/backfill/sign-in.js, then run this again.' : 'CSV only.'); return result; }
  try {
    const tabs = tabsOf(rows), names = Object.keys(tabs);
    result.sheetId = await door.createSheet('Launch cleanup ' + stampOf(now) + ' ' + pad(now.getHours()) + ':' + pad(now.getMinutes()), names);
    await door.writeTabs(result.sheetId, tabs);
    result.check = checkSheet(await door.readTabs(result.sheetId, names), rows);
    log('Sheet: https://docs.google.com/spreadsheets/d/' + result.sheetId + '/edit');
    log(result.check.ok ? 'Check: the Sheet matches the CSV.' : 'Check FAILED: ' + result.check.problems.join('; '));
  } catch (e) { log("The Sheet couldn't be made: " + e.message + ' The CSV is saved.'); }
  return result;
}

async function main(argv) {
  const arg = n => { const i = argv.indexOf(n); return i === -1 ? null : argv[i + 1]; };
  const cfg = require('./config.js').loadConfig();
  const db = require('./supabase.js').createClient(cfg);
  const door = argv.indexOf('--no-sheet') === -1 ? require('./backfill/sheet.js').createTabsDoor(cfg, {}) : null;
  const r = await run({ db, door, out: arg('--out') });
  const t = r.totals['All markets'];
  console.log(STATES.map(s => s + ' ' + t[s]).join(' | '));
  console.log(FLOOR_NOTE);
  if (r.check && !r.check.ok) process.exit(1);
}

if (require.main === module) main(process.argv.slice(2)).catch(e => { console.log(e.message); process.exit(1); });

module.exports = { rowsFor, totalsOf, toCsv, tabsOf, checkSheet, run, loadKit, dayOf, HEAD, STATES, MAIN_EXPORTS, FLOOR_NOTE };
