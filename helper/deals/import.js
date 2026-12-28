/* ============================================================
   THE DEAL FILE IMPORT (stage R5, first half; D153): reads the team's deal files, one tab per deal, into
   deal_records and deal_parties. Run by hand, never by the helper's schedule.

     node helper/deals/import.js
         the DRY RUN (the default): reads the files, works out what would change, prints counts. Writes nothing.
     node helper/deals/import.js --apply
         writes. Only when a backup taken in the last hour is in exports\ (node helper/backup.js --out
         exports\supabase-backup-<date>-<time>-before-deals), and only once Matt has said so. Saves the counts to
         exports\deals-import-<date>-<time>.json.

   Which files: %USERPROFILE%\.gvc-helper\deals.json, { "nyc-progress": "<sheet id>", "nyc-closed": "<sheet id>" }.
   The ids are kept out of the repo. The files are read as Matt, read-only (helper/budget/sheets.js); nothing is
   ever written to Google, Drive or Asana, and no paid service is called.

   What is kept of a tab is decided by guard.js alone and read by parse.js. Never kept: a Social Security number,
   a tax ID, a card or account number, the comments, the notes.

   What is printed, logged or saved: COUNTS ONLY. Never a name, an address, a price, a tab's title, or an error's
   own text (a database error can quote the row it refused). A tab that could not be read, parsed or written is
   named by its place in its file ("nyc-closed #212").

   One row per tab, known by its file and title. A tab that changed is written again; one no longer in its file is
   marked gone, never deleted; a record the owner has corrected is never touched (if it was marked gone before he
   corrected it, it stays so). The record of a deal that fell through (fell_at, 0065) is never changed: when its tab
   holds a new deal the record is set aside whole, for good, and the tab starts a new one (newDeal, below).
   A record, its people and its hash are written in one step (save_deal_record, 0066): a run that stopped
   halfway leaves each record as it was or as it should be, never between. The command ends with exit code 1 when a write failed, a tab
   or file could not be read or parsed, or the run stopped early. A record's hash also covers the place and
   building it matched, so a record is written again when the workspace later gains its place.

   Caps: 700 tabs a file, 1,500 requests to Google a run, one request at a time at least 1.1 seconds apart
   (Google allows one user 60 reads a minute). About 520 requests and 10 minutes for the two files.
   ============================================================ */
'use strict';

const fs = require('fs'), path = require('path'), crypto = require('crypto');
const G = require('./guard.js');
const { parseSheet } = require('./parse.js');
const { findPlace } = require('../place-store.js');
const GP = require('../../assets/js/places.js');

const RECORDS = 'deal_records', PEOPLE = 'deal_parties';
const SOURCES = ['nyc-progress', 'nyc-closed'];
const MARKET = { 'nyc-progress': 'NYC', 'nyc-closed': 'NYC' };
const CAPS = { tabs: 700, requests: 1500, gapMs: 1100, tries: 3, backupMinutes: 60 };
const PARTY_FIELDS = ['role', 'position', 'name', 'firm', 'address', 'office', 'cell', 'home', 'fax', 'phone', 'email', 'ours'];

const blank = v => (v === '' || v === undefined ? null : v);
/* the only errors whose words are ever printed: fixed sentences written here, never another module's or the database's */
const plain = m => Object.assign(new Error(m), { plain: true });

/* what a parsed sheet becomes in the database: the record's own columns, and its people */
function shape(source, tab, parsed, cache) {
  const market = MARKET[source];
  const record = {
    source, source_tab: tab, market, side: parsed.side, address: blank(parsed.address), unit: blank(parsed.unit),
    property_name: blank(parsed.propertyName), kind: parsed.kind, sale_price: parsed.salePrice, shares: parsed.shares,
    closing_date: parsed.closingDate, contract_date: parsed.contractDate, terms: parsed.terms, place_id: null, building_id: null
  };
  if (parsed.address && cache) {
    const core = { address: parsed.address, unit: parsed.unit || '' };
    const place = findPlace(cache, { core, market });
    if (place) { record.place_id = place.id; record.building_id = place.building_id || null; }
    if (!record.building_id) {
      const key = GP.buildingKey(core, market);
      const b = key && cache.buildings.find(x => x.key === key);
      if (b) record.building_id = b.id;
    }
  }
  const people = parsed.parties.map(p => { const o = {}; PARTY_FIELDS.forEach(f => { o[f] = f === 'ours' ? !!p[f] : blank(p[f]); }); return o; });
  const hash = crypto.createHash('sha256').update(JSON.stringify([record, people])).digest('hex');
  return { record, people, hash };
}

/* the newest hand backup in exports\ that was taken after the tables existed, within the last hour */
function freshBackup(exportsDir, now) {
  let dirs = [];
  try { dirs = fs.readdirSync(exportsDir).filter(d => /^supabase-backup-/.test(d)); } catch (e) { return false; }
  return dirs.some(d => {
    try {
      const m = JSON.parse(fs.readFileSync(path.join(exportsDir, d, 'manifest.json'), 'utf8'));
      const age = now - Date.parse(m.takenAt);
      return age >= 0 && age <= CAPS.backupMinutes * 60000 && typeof (m.tables || {})[RECORDS] === 'number' && typeof m.tables[PEOPLE] === 'number';
    } catch (e) { return false; }
  });
}

/* A DEAL THAT FELL THROUGH. Its record is what the deal was, so this import never changes a fact or a person of it and never takes the mark off
   (a person does, on the deal's page). It asks one thing: does the tab hold a new deal now? Yes when its buyers are written any differently, or when it
   has a contract signed after New York's day of the fall: the old record is set aside whole and the tab starts one of its own. A buyer's name wiped, a
   price edited: not yet, and nothing is written. Whether two names are one person is never guessed at: a wrong yes would write over the old deal,
   where the same buyer coming back, or a name spelled again, only makes a second record.
   A mark taken off again (fell_before, 0069: a new offer within 2 hours, or the button) may have been right after all: once the tab's buyers are
   written any differently the record gets its mark back and is set aside too, and while they are blank nothing is written. A new contract alone says nothing there: the deal is on. */
const nyDay = at => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(at));
const dayWords = d => { const p = d.split('-'); return +p[2] + ' ' + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][+p[1] - 1] + ' ' + p[0]; };
const buyers = people => (people || []).filter(p => p.role === 'purchaser').map(p => String(p.name || '').trim()).filter(Boolean).sort();
function newDeal(row, record, was, now) {
  const b = buyers(now);
  return (b.length > 0 && JSON.stringify(b) !== JSON.stringify(buyers(was))) ||
    (!!row.fell_at && !!record.contract_date && record.contract_date !== row.contract_date && record.contract_date > nyDay(row.fell_at));
}

/* o: { sheets, db, ids, apply, exportsDir, now?, sleep?, caps? } → the counts */
async function run(o) {
  const caps = Object.assign({}, CAPS, o.caps), now = o.now || (() => Date.now());
  const sleep = o.sleep || (ms => new Promise(r => setTimeout(r, ms)));
  const n = { apply: !!o.apply, tablesExist: true, files: 0, tabs: 0, requests: 0, unread: [], unparsed: [], empty: 0, notSheets: 0, titleRefused: 0, parsed: 0,
    fresh: 0, changed: 0, unchanged: 0, gone: 0, setAside: 0, kept: 0, heldBack: 0, failed: [], people: 0, valuesDropped: 0, labelsDropped: 0,
    sides: { list: 0, buy: 0, both: 0, unknown: 0 }, placesMatched: 0, buildingsMatched: 0, stopped: null, written: { records: 0, people: 0 } };

  let existing = [];
  try { existing = await o.db.select(RECORDS, {}, 'id,source,source_tab,source_hash,version,corrected_at,gone_at,contract_date,fell_at,fell_before'); }
  catch (e) { if (e && e.status === 404) n.tablesExist = false; else throw plain('The database could not be read.'); }
  if (o.apply && !n.tablesExist) throw plain('The deal tables are not in the database yet: apply the migration first.');
  if (o.apply && !freshBackup(o.exportsDir, now())) throw plain('No backup from the last hour holds the deal tables. Run node helper/backup.js --out <a new folder in exports> first.');
  let cache;
  try { cache = { places: await o.db.select('places'), buildings: await o.db.select('buildings') }; }
  catch (e) { throw plain('The database could not be read.'); }
  const have = new Map(existing.map(r => [r.source + '\n' + r.source_tab, r]));

  let last = 0;
  const ask = async fn => {
    if (n.requests >= caps.requests) { n.stopped = 'The run stopped at ' + caps.requests + ' requests to Google.'; return undefined; }
    const wait = last + caps.gapMs - now();
    if (wait > 0) await sleep(wait);
    n.requests++; last = now();
    return fn();
  };

  for (const source of SOURCES) {
    const id = o.ids && o.ids[source];
    if (n.stopped) continue;
    if (!id) { n.unread.push(source + ' (the file)'); continue; }   // not named in deals.json: said, never passed over
    let titles;
    try { const t = await ask(() => o.sheets.tabs(id)); if (!t) break; titles = t.tabs; }
    catch (e) { n.unread.push(source + ' (the file)'); continue; }
    // a file that answers with no tabs at all is not believed: its records would all be marked gone
    if (!titles.length) { n.unread.push(source + ' (the file)'); continue; }
    if (titles.length > caps.tabs) { n.stopped = source + ' has more than ' + caps.tabs + ' tabs.'; break; }
    n.files++;
    const seen = new Set();

    for (let i = 0; i < titles.length && !n.stopped; i++) {
      const tab = titles[i], at = source + ' #' + (i + 1);
      n.tabs++; seen.add(tab);
      let grid, read = false;
      for (let t = 0; t < caps.tries && !read && !n.stopped; t++) {
        try { grid = await ask(() => o.sheets.grid(id, tab)); read = grid !== undefined; } catch (e) { /* tried again */ }
      }
      if (!read) { if (!n.stopped) n.unread.push(at); continue; }
      let parsed;
      try { parsed = parseSheet(grid); } catch (e) { n.unparsed.push(at); continue; }
      if (!parsed) { if ((grid || []).some(r => (r || []).some(c => c !== '' && c !== null && c !== undefined))) n.notSheets++; else n.empty++; continue; }
      if (G.private(tab)) { n.titleRefused++; continue; }
      let want;
      try { want = shape(source, tab, parsed, cache); } catch (e) { n.unparsed.push(at); continue; }
      n.parsed++;
      n.valuesDropped += parsed.dropped.values; n.labelsDropped += parsed.dropped.labels;
      n.sides[parsed.side || 'unknown']++;
      n.people += want.people.length;
      if (want.record.place_id) n.placesMatched++;
      if (want.record.building_id) n.buildingsMatched++;

      let row = have.get(source + '\n' + tab);
      if (row && row.corrected_at) { n.heldBack++; continue; }
      if (row && row.source_hash === want.hash && !row.gone_at) { n.unchanged++; continue; }
      let aside = null;
      if (row && (row.fell_at || row.fell_before)) {
        let was;
        try { was = await o.db.select(PEOPLE, { deal_id: row.id }, 'deal_id,role,name'); } catch (e) { n.failed.push(at); continue; }   // not known who was on it: nothing is written over
        was = was.filter(p => p.deal_id === row.id);
        const wiped = buyers(want.people).length === 0 && buyers(was).length > 0;   // the next buyer may be on the way: nothing is written over the last one
        if (newDeal(row, want.record, was, want.people)) { aside = row; row = null; n.setAside++; }
        else if (row.fell_at || wiped) {
          n.kept++;
          // its tab left the file for a while and is back: only that is put right, so the deal's page has its way back again
          if (row.gone_at && o.apply) { try { await o.db.update(RECORDS, { id: row.id }, { gone_at: null }, { version: row.version }); } catch (e) { n.failed.push(at); } }
          continue;
        }
      }
      if (row) n.changed++; else n.fresh++;
      if (!o.apply) continue;
      try {
        // the old deal keeps its people and its mark and frees the tab's title; a run that stops right here adds the new one next time
        if (aside) {
          const fell = aside.fell_at || aside.fell_before, title = tab + ' (fell through ' + dayWords(nyDay(fell)) + ')';
          let k = 1;
          while (have.has(source + '\n' + title + (k > 1 ? ' #' + k : ''))) k++;   // twice in one day
          await o.db.update(RECORDS, { id: aside.id }, { source_tab: title + (k > 1 ? ' #' + k : ''), gone_at: aside.gone_at || new Date(now()).toISOString(), fell_at: fell, fell_before: null }, { version: aside.version });
        }
        // the record, its people and its hash in one step (0066): all of it or none, and refused if the record was corrected, changed or marked since the read
        await o.db.rpc('save_deal_record', { p_id: row ? row.id : null, p_version: row ? row.version : null, p_record: Object.assign({}, want.record, { source_hash: want.hash }), p_people: want.people });
        n.written.records++; n.written.people += want.people.length;
      } catch (e) { n.failed.push(at); }
    }

    // tabs that left the file: marked gone, never deleted; a corrected record is left as the owner has it
    if (!n.stopped) {
      for (const row of existing.filter(r => r.source === source && !seen.has(r.source_tab) && !r.gone_at)) {
        if (row.corrected_at) { n.heldBack++; continue; }
        n.gone++;
        if (!o.apply) continue;
        try { await o.db.update(RECORDS, { id: row.id }, { gone_at: new Date(now()).toISOString() }, { version: row.version }); }
        catch (e) { n.failed.push(source + ' (a record whose tab is gone)'); }
      }
    }
  }
  return n;
}

/* the counts as plain lines: nothing here can hold a name, an address, a price or a title */
function report(n) {
  const list = a => (a.length ? a.length + ' (' + a.slice(0, 40).join(', ') + (a.length > 40 ? ', …' : '') + ')' : '0');
  return [
    n.apply ? 'DEAL FILE IMPORT: applied' : 'DEAL FILE IMPORT: dry run, nothing written',
    n.tablesExist ? null : 'The deal tables are not in the database yet, so every record counts as new.',
    'files read ' + n.files + ', tabs ' + n.tabs + ', requests to Google ' + n.requests,
    'empty tabs ' + n.empty + ', tabs that are not deal sheets ' + n.notSheets + ', titles refused ' + n.titleRefused,
    'could not be read ' + list(n.unread) + ', could not be parsed ' + list(n.unparsed),
    'deal sheets parsed ' + n.parsed + ': new ' + n.fresh + ', changed ' + n.changed + ', unchanged ' + n.unchanged + ', held back as corrected ' + n.heldBack + ', gone from their file ' + n.gone + ', set aside because the tab holds a new deal ' + n.setAside + ', left as they were when they fell through ' + n.kept,
    'people rows ' + n.people + '; side: list ' + n.sides.list + ', buy ' + n.sides.buy + ', both ' + n.sides.both + ', unknown ' + n.sides.unknown,
    'matched to a place ' + n.placesMatched + ', to a building ' + n.buildingsMatched,
    'left out: ' + n.valuesDropped + ' values with a private number or word, ' + n.labelsDropped + ' lines not on the kept list',
    n.apply ? 'written: ' + n.written.records + ' records, ' + n.written.people + ' people rows; failed ' + list(n.failed) : null,
    n.stopped ? 'STOPPED EARLY: ' + n.stopped : null
  ].filter(Boolean);
}

module.exports = { run, report, shape, freshBackup, CAPS, SOURCES };

if (require.main === module) {
  const { loadConfig } = require('../config.js');
  const { createClient } = require('../supabase.js');
  const { createSheets } = require('../budget/sheets.js');
  const a = process.argv.slice(2);
  const stop = line => { console.log(line); process.exit(1); };
  let cfg, db, sheets;
  try { cfg = loadConfig(); db = createClient(cfg); sheets = createSheets(cfg); } catch (e) { stop('The helper\'s settings could not be read.'); }
  const exportsDir = path.join(__dirname, '..', '..', 'exports');
  let ids = null;
  try { ids = JSON.parse(fs.readFileSync(path.join(cfg.home, 'deals.json'), 'utf8')); } catch (e) { /* said below */ }
  if (!ids || !SOURCES.some(s => ids[s])) stop('No deal files are named yet: deals.json in the helper\'s home is missing or empty.');
  if (!db.ready()) stop('No helper account yet, so the database cannot be reached.');
  if (!sheets.ready()) stop('No Google sign-in yet: run node helper/budget/sign-in.js.');
  const apply = a.includes('--apply');
  run({ sheets, db, ids, apply, exportsDir }).then(n => {
    report(n).forEach(l => console.log(l));
    if (apply) {
      const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 16);
      const file = path.join(exportsDir, 'deals-import-' + stamp + '.json');
      let saved = true;
      try { fs.writeFileSync(file, JSON.stringify(Object.assign({ at: new Date().toISOString() }, n), null, 2)); } catch (e) { saved = false; }
      console.log(saved ? 'counts saved to ' + file : 'The counts could not be saved to exports: copy the lines above.');
    }
    if (n.stopped || n.failed.length || n.unread.length || n.unparsed.length) process.exit(1);
  }, e => stop('IMPORT FAILED: ' + (e && e.plain ? e.message : 'an error the import does not print (it could quote a row).')));
}
