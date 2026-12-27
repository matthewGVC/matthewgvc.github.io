/* ============================================================
   FACTS BACKUP — the nightly, dated copy of every listing's facts, per market,
   saved as CSV files on Matt's PC (stage 5, decisions 40-41; Matt, 2026-12-11:
   "You/me only - can honestly save that locally to my pc").

     exports\facts-backup\<YYYY-MM-DD>\
        <market> buildings.csv   only when that market has a building that holds facts
                                 or has a unit in it (a deal's place has a building_id)
        <market> units.csv       one row per deal (live and archived, every stage);
        <market> houses.csv      the word comes from GVC_MARKETS.houses(market), wording only
        <market> sellers.csv     only where GVC_MARKETS.cheatSheet(market) is true (NYC): one row per
                                 deal that has a deal_sellers row (stage 7, decision 53)

   The layout is decided by the data, never by a market's name: a market gets a
   buildings file when its data has buildings, and not otherwise. Each known
   market always gets its units or houses file (a header and END,0 when it has no deals).

   Format: UTF-8 with a byte-order mark (Excel shows accents correctly), a header
   row, every value quoted, Windows line breaks, and a last row END,<number of rows>.
   Each file is written to <name>.tmp and then renamed into place, so a file that
   exists is complete. A complete file is never rewritten: a second run the same day
   writes nothing and says so. A file that exists without its END row (made by hand
   or by another tool) is never touched: the run writes "<name> (2).csv" beside it
   and says so. Nothing is ever deleted or cleared; older days stay beside the newest
   (small files; Matt prunes by hand if he wants).

   It holds no buyer, price of sale or commission (D2, D49), and no seller either, with
   one exception: the sellers file, NYC only, on Matt's PC only (decision 53). It reads
   four tables (buildings, places, properties, deal_sellers) and needs no Google sign-in.
   The sellers file is always written for an NYC deal list, even with no rows (a header and
   END,0). Before migration 0031 the table is not there: then no sellers file is written, the
   log says "seller table not there yet", and the other files are written as usual.

   RESTORE: open a night's file in Excel and re-enter what you need on the job page
   (the building's page for a building's facts). The machine restore is still the
   nightly database copy, exports\supabase-nightly-* (kept as backup.js says).
   ============================================================ */
'use strict';

const fs = require('fs'), path = require('path');
const F = require('../assets/js/job-facts.js');
const MK = require('../assets/js/markets.js');

const DEFAULT_ROOT = path.join(__dirname, '..', 'exports', 'facts-backup');
const BUILDING_GROUPS = ['rules', 'money', 'building'];

/* the 34 building facts: GVC_FACTS.BUILDING_FACTS (names or fields), else the grouped cheat-sheet extras */
function buildingFacts() {
  const list = Array.isArray(F.BUILDING_FACTS) ? F.BUILDING_FACTS : F.FIELDS.filter(f => BUILDING_GROUPS.indexOf(f.group) !== -1);
  return list.map(x => typeof x === 'string' ? x : x.name);
}
const FIELD = {};
F.FIELDS.forEach(f => { FIELD[f.name] = f; });
const labelOf = name => (FIELD[name] && FIELD[name].label) || name;

/* the sellers file: deal_sellers' five fields (migration 0031), after the deal's name, slug and stage */
const SELLER_FIELDS = [['sellers', 'Sellers'], ['attorney_name', 'Attorney name'], ['attorney_firm', 'Attorney firm'], ['attorney_phone', 'Attorney phone'], ['attorney_email', 'Attorney email']];
const SELLER_COLUMNS = 'property_id,' + SELLER_FIELDS.map(f => f[0]).join(',') + ',updated_at';

/* ---------- values as plain text ---------- */
function plain(v) {
  if (v === null || v === undefined) return '';
  if (Array.isArray(v)) return v.map(plain).filter(x => x !== '').join('; ');
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}
/* a building's fact is a record { value, source, bySource } (or a bare value) */
function recordValue(rec) {
  if (rec && typeof rec === 'object' && !Array.isArray(rec) && 'value' in rec) return rec.value;
  return rec;
}
const hasValue = v => plain(v).trim() !== '';

/* ---------- CSV ---------- */
/* Cells come from team-entered text and Matt opens the files in Excel: text that starts with = + - @, a tab or a
   carriage return would run as a formula, so it gets a leading ' (inside the quotes). A value that is only a
   number (-5, -0.5) is left alone. */
const isNumber = t => /^-?(\d+(\.\d+)?|\.\d+)$/.test(t);
const safe = t => (/^[=+\-@\t\r]/.test(t) && !isNumber(t)) ? "'" + t : t;
const q = v => '"' + safe(plain(v)).replace(/"/g, '""') + '"';
function csv(header, rows) {
  const lines = [header.map(q).join(',')].concat(rows.map(r => r.map(q).join(',')));
  lines.push('END,' + rows.length);
  return '﻿' + lines.join('\r\n') + '\r\n';
}
/* a finished file ends in an END row; anything else is somebody's and is never touched */
function complete(file) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (e) { return false; }
  const lines = text.split(/\r?\n/).filter(l => l !== '');
  return lines.length > 0 && /^"?END"?,"?\d+"?$/.test(lines[lines.length - 1]);
}

/* ---------- what goes in the files ---------- */
function build(data) {
  const bFacts = buildingFacts();
  const byBuilding = {}, byPlace = {};
  (data.buildings || []).forEach(b => { byBuilding[b.id] = b; });
  (data.places || []).forEach(p => { byPlace[p.id] = p; });
  const buildingOf = d => { const p = d.place_id && byPlace[d.place_id]; return (p && p.building_id && byBuilding[p.building_id]) || null; };
  const marketOf = d => d.market || (d.place_id && byPlace[d.place_id] && byPlace[d.place_id].market) || '';

  const deals = data.properties || [];
  const marketDeals = {}, buildingMarket = {}, hasDeal = {};
  deals.forEach(d => {
    const m = marketOf(d);
    (marketDeals[m] = marketDeals[m] || []).push(d);
    const b = buildingOf(d);
    if (b) { hasDeal[b.id] = true; if (!buildingMarket[b.id]) buildingMarket[b.id] = m; }
  });
  const marketBuildings = {};
  (data.buildings || []).forEach(b => {
    const holds = bFacts.some(n => hasValue(recordValue((b.facts || {})[n])));
    if (!holds && !hasDeal[b.id]) return;
    const m = b.market || buildingMarket[b.id] || '';
    (marketBuildings[m] = marketBuildings[m] || []).push(b);
  });

  const sellerOf = {};
  (data.sellers || []).forEach(s => { sellerOf[s.property_id] = s; });

  const markets = MK.CODES.slice();
  Object.keys(marketDeals).concat(Object.keys(marketBuildings)).forEach(m => { if (markets.indexOf(m) === -1) markets.push(m); });

  const files = [];
  markets.forEach(m => {
    const name = m || 'Unassigned';
    const bs = marketBuildings[m] || [];
    if (bs.length) {
      const rows = bs.slice().sort((a, b) => plain(a.label || a.key).localeCompare(plain(b.label || b.key)))
        .map(b => [b.label || b.key || ''].concat(bFacts.map(n => plain(recordValue((b.facts || {})[n])))));
      files.push({ name: name + ' buildings.csv', header: ['Building'].concat(bFacts.map(labelOf)), rows });
    }

    // the columns: every fact that applies to this market, for a sale or a rental
    const applies = {};
    ['sale', 'rental'].forEach(kind => F.fieldsFor({ market: m, kind }).forEach(f => { applies[f.name] = true; }));
    const names = F.FIELDS.map(f => f.name).filter(n => applies[n]);
    const rows = (marketDeals[m] || []).slice().sort((a, b) => plain(a.label || a.slug).localeCompare(plain(b.label || b.slug)))
      .map(d => {
        // the unit's own values only (no building passed, so nothing is inherited)
        const own = {};
        F.shown(d.core || {}, { market: m, kind: d.kind, core: d.core || {} }).forEach(s => { if (hasValue(s.value)) own[s.name] = s.value; });
        const b = buildingOf(d);
        const overrides = b ? bFacts.filter(n => hasValue(own[n])).map(labelOf).join('; ') : '';
        return [d.label || d.slug || '', d.slug || '', d.stage || '', d.kind || '', d.side || '', b ? (b.label || b.key || '') : '', overrides]
          .concat(names.map(n => plain(own[n])));
      });
    const kind = MK.houses(m) ? 'houses' : 'units';
    if (rows.length || MK.CODES.indexOf(m) !== -1) {
      files.push({ name: name + ' ' + kind + '.csv', rows,
        header: ['Deal', 'Slug', 'Stage', 'Kind', 'Side', 'Building', 'Overrides building facts'].concat(names.map(labelOf)) });
    }

    // the sellers file: only where the market has the Cheat Sheet, and only when the table could be read
    if (MK.cheatSheet(m) && Array.isArray(data.sellers)) {
      const srows = (marketDeals[m] || []).filter(d => sellerOf[d.id]).sort((a, b) => plain(a.label || a.slug).localeCompare(plain(b.label || b.slug)))
        .map(d => [d.label || d.slug || '', d.slug || '', d.stage || ''].concat(SELLER_FIELDS.map(f => plain(sellerOf[d.id][f[0]])), [plain(sellerOf[d.id].updated_at)]));
      files.push({ name: name + ' sellers.csv', rows: srows, header: ['Deal', 'Slug', 'Stage'].concat(SELLER_FIELDS.map(f => f[1]), ['Updated at']) });
    }
  });
  return files;
}

/* the local date, YYYY-MM-DD (the slot is on the PC's clock) */
function dateOf(now) {
  const p = n => String(n).padStart(2, '0');
  return now.getFullYear() + '-' + p(now.getMonth() + 1) + '-' + p(now.getDate());
}

/* one file, written to .tmp and renamed; returns the name written, or null when it was already there */
function place(dir, name, text, notes, log) {
  const base = name.replace(/\.csv$/, '');
  for (let n = 1; ; n++) {
    const file = path.join(dir, n === 1 ? name : base + ' (' + n + ').csv');
    if (!fs.existsSync(file)) {
      fs.writeFileSync(file + '.tmp', text);
      fs.renameSync(file + '.tmp', file);
      return path.basename(file);
    }
    if (complete(file)) return null;
    const sentence = path.basename(file) + ' has no END row, so it was left alone; writing "' + base + ' (' + (n + 1) + ').csv" beside it.';
    notes.push(sentence);
    log(sentence);
  }
}

/* the job: reads the database, writes today's files. Never throws. */
async function run(o) {
  const log = o.log || (m => console.log('facts backup: ' + m));
  const root = o.outRoot || DEFAULT_ROOT;
  const dir = path.join(root, dateOf(o.now || new Date()));
  const result = { ok: true, dir, written: [], notes: [] };
  try {
    const data = {};
    data.buildings = await o.client.select('buildings', {}, 'id,key,label,market,facts');
    data.places = await o.client.select('places', {}, 'id,market,building_id');
    data.properties = await o.client.select('properties', {}, 'id,label,slug,market,stage,kind,side,place_id,core');
    // the seller table is read after the others; before migration 0031 it is not there (a 404): no sellers file then
    try { data.sellers = await o.client.select('deal_sellers', {}, SELLER_COLUMNS); }
    catch (e) {
      if (e.status === 404 || /does not exist|not found/i.test(e.message || '')) { data.sellers = null; log('seller table not there yet; no sellers file today.'); }
      else throw e;
    }
    const files = build(data);
    fs.mkdirSync(dir, { recursive: true });
    files.forEach(f => {
      const w = place(dir, f.name, csv(f.header, f.rows), result.notes, log);
      if (w) result.written.push(w);
    });
    log(result.written.length
      ? 'saved ' + result.written.length + ' file' + (result.written.length === 1 ? '' : 's') + ' in ' + dir + '.'
      : 'today\'s files were already saved in ' + dir + '; nothing was written.');
    return result;
  } catch (e) {
    const sentence = 'The facts backup could not be saved: ' + e.message;
    log(sentence);
    return Object.assign(result, { ok: false, error: sentence, aborted: sentence });
  }
}

module.exports = { run, build, csv, complete, dateOf, DEFAULT_ROOT };
