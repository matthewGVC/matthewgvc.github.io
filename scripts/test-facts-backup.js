/* ============================================================
   The nightly facts backup (helper/facts-backup.js, stage 5 task 9): dated CSV files
   per market on Matt's PC. A fake database and a temp folder; never the real
   exports folder, never the network.

     node scripts/test-facts-backup.js
   ============================================================ */
'use strict';

const fs = require('fs'), os = require('os'), path = require('path');
const B = require('../helper/facts-backup.js');
const F = require('../assets/js/job-facts.js');

let pass = 0, fail = 0;
function check(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  ok ? pass++ : fail++;
  if (!ok) console.log('  FAIL ' + name + '\n      expected ' + JSON.stringify(want) + '\n      got      ' + JSON.stringify(got));
}

/* ---------- a tiny CSV reader that also reports whether each field was quoted ---------- */
function readCsv(file) {
  const raw = fs.readFileSync(file);
  const bom = raw[0] === 0xEF && raw[1] === 0xBB && raw[2] === 0xBF;
  const text = raw.toString('utf8').replace(/^﻿/, '');
  const rows = [], quoted = [];
  let row = [], q = [], f = '', inQ = false, wasQ = false, i = 0;
  const endField = () => { row.push(f); q.push(wasQ); f = ''; wasQ = false; };
  for (; i < text.length; i++) {
    const c = text[i];
    if (inQ) {
      if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else inQ = false; } else f += c;
    } else if (c === '"') { inQ = true; wasQ = true; }
    else if (c === ',') endField();
    else if (c === '\r') { /* part of \r\n */ }
    else if (c === '\n') { endField(); rows.push(row); quoted.push(q); row = []; q = []; }
    else f += c;
  }
  if (f !== '' || row.length) { endField(); rows.push(row); quoted.push(q); }
  return { bom, rows, quoted, text };
}

/* ---------- made-up data (the repo is public: nothing real) ---------- */
const NAMES = (F.BUILDING_FACTS || F.FIELDS.filter(f => ['rules', 'money', 'building'].indexOf(f.group) !== -1)).map(f => typeof f === 'string' ? f : f.name);
const labelOf = n => (F.FIELDS.filter(f => f.name === n)[0] || {}).label;
const rec = (value, source) => ({ value, source: source || 'Matt', bySource: { [source || 'Matt']: value } });

const buildings = [
  { id: 'b1', key: '1 test plaza', label: '1 Test Plaza', market: 'NYC', facts: { petPolicy: rec('No dogs, "small" cats ok'), buildingUnits: rec(120), storage: rec('Cage in the cellar\nsecond line') } },
  { id: 'b2', key: '2 empty court', label: '2 Empty Court', market: 'NYC', facts: {} },
  { id: 'b3', key: '9 lonely hall', label: '9 Lonely Hall', market: 'NYC', facts: { keys: rec('Doorman holds them') } },
  { id: 'b4', key: 'void tower', label: 'Void Tower', market: 'NYC', facts: {} },
  { id: 'b5', key: 'made up tower', label: 'Made-up Tower', market: 'TX', facts: {} },
  { id: 'b6', key: '7 jersey row', label: '7 Jersey Row', market: 'NJ', facts: {} }
];
const places = [
  { id: 'pl1', market: 'NYC', building_id: 'b1' }, { id: 'pl2', market: 'NYC', building_id: 'b2' },
  { id: 'pl3', market: 'NJ', building_id: null }, { id: 'pl4', market: 'NYC', building_id: null },
  { id: 'pl5', market: 'FL', building_id: null }, { id: 'pl6', market: 'TX', building_id: 'b5' },
  { id: 'pl7', market: 'NJ', building_id: 'b6' }, { id: 'pl8', market: 'NYC', building_id: 'b1' }
];
const deal = o => Object.assign({ id: 'd?', label: '?', slug: '?', market: 'NYC', stage: 'Live', kind: 'sale', side: 'list', place_id: null, core: {} }, o);
const properties = [
  deal({ id: 'd1', label: '1 Test Plaza #4A', slug: '1-test-plaza-4a', place_id: 'pl1',
    core: { propertyType: 'Co-op', price: 1250000, interiorFeatures: ['Sun', 'Air'], petPolicy: 'Cats only', facts: { price: rec(1250000, 'DE'), petPolicy: rec('Cats only'), beds: rec(2, 'Asana') }, sellerName: 'Zed Seller', closePrice: 1200000, commission: 3 } }),
  deal({ id: 'd2', label: '1 Test Plaza #9B', slug: '1-test-plaza-9b', place_id: 'pl8', stage: 'Sold', core: { propertyType: 'Townhouse', price: 900000 } }),
  deal({ id: 'd3', label: '2 Empty Court #1', slug: '2-empty-court-1', place_id: 'pl2', stage: 'Archived', core: {} }),
  deal({ id: 'd4', label: '4 Plain Ave #2', slug: '4-plain-ave-2', place_id: 'pl4', kind: 'rental', core: { rent: 4200 } }),
  deal({ id: 'd5', label: '5 Maple Rd', slug: '5-maple-rd', market: 'NJ', place_id: 'pl3', core: { propertyType: 'Single family', price: 700000, lotSize: '0.3 acre' } }),
  deal({ id: 'd6', label: '6 Palm Ln', slug: '6-palm-ln', market: 'FL', place_id: 'pl5', core: { propertyType: 'Single family', price: 800000 } }),
  deal({ id: 'd7', label: '7 Tex Tower #1', slug: '7-tex-tower-1', market: 'TX', place_id: 'pl6', core: { price: 100 } }),
  deal({ id: 'd8', label: '7 Jersey Row #5', slug: '7-jersey-row-5', market: 'NJ', place_id: 'pl7', core: { price: 500000 } }),
  deal({ id: 'd9', label: 'No Place Yet', slug: 'no-place-yet', market: 'NYC', place_id: null, stage: 'Pitch', core: {} })
];

/* a fake database: reads only. Anything else on it is a failure of the test. */
function fakeDb(data, opts) {
  const calls = [], missing = (opts && opts.missing) || [];
  const db = {
    calls,
    select: async (t, match, cols) => {
      calls.push({ t, match: match || null, cols: cols || '*' });
      if (missing.includes(t)) { const e = new Error('GET /rest/v1/' + t + ' failed (404): relation "public.' + t + '" does not exist'); e.status = 404; throw e; }
      return (data[t] || []).map(r => JSON.parse(JSON.stringify(r)));
    }
  };
  return db;
}
/* the seller table (stage 7): made-up names; an NJ deal has a row too, which must go nowhere */
const sellers = [
  { property_id: 'd1', sellers: 'Pat Example\nSam Example', attorney_name: 'Alex Lawyer', attorney_firm: 'Example & "Sample" LLP', attorney_phone: '212-555-0100', attorney_email: 'alex@example.com', updated_at: '2026-12-10T15:00:00Z' },
  { property_id: 'd2', sellers: 'Robin Example', attorney_name: null, attorney_firm: null, attorney_phone: null, attorney_email: null, updated_at: '2026-12-09T09:00:00Z' },
  { property_id: 'd5', sellers: 'Jo Jersey', attorney_name: 'Lee Jersey', attorney_firm: null, attorney_phone: null, attorney_email: null, updated_at: '2026-12-01T09:00:00Z' },
  { property_id: 'gone', sellers: 'Nobody Example', attorney_name: null, attorney_firm: null, attorney_phone: null, attorney_email: null, updated_at: '2026-12-01T09:00:00Z' }
];
const SELLER_NAMES = /Pat Example|Sam Example|Alex Lawyer|Robin Example|Jo Jersey|Lee Jersey|alex@example|212-555-0100|Nobody Example|Sample/;
const full = { buildings, places, properties, deal_sellers: sellers };

/* a spy on every way fs could change or remove a finished file */
const real = { writeFileSync: fs.writeFileSync, renameSync: fs.renameSync, unlinkSync: fs.unlinkSync, rmSync: fs.rmSync, truncateSync: fs.truncateSync,
  ftruncateSync: fs.ftruncateSync, appendFileSync: fs.appendFileSync, copyFileSync: fs.copyFileSync };
const spy = { writes: [], renames: [], bad: [] };
function spyOn() {
  spy.writes = []; spy.renames = []; spy.bad = [];
  fs.writeFileSync = function (p) { spy.writes.push(String(p)); return real.writeFileSync.apply(fs, arguments); };
  fs.renameSync = function (a, b) { spy.renames.push([String(a), String(b)]); return real.renameSync.apply(fs, arguments); };
  ['unlinkSync', 'rmSync', 'truncateSync', 'ftruncateSync', 'appendFileSync'].forEach(k => { fs[k] = function (p) { spy.bad.push(k + ' ' + p); return real[k].apply(fs, arguments); }; });
}
function spyOff() { Object.keys(real).forEach(k => { fs[k] = real[k]; }); }

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'facts-backup-'));
const NOW = new Date(2026, 11, 12, 2, 46, 0);           // 12 Dec 2026, local clock
const quiet = [];
const logTo = a => m => a.push(m);

(async () => {
  /* ---------- where it writes ---------- */
  check('the default folder is exports\\facts-backup in the checkout, never docs\\ and never a drive', [
    path.normalize(B.DEFAULT_ROOT).endsWith(path.join('exports', 'facts-backup')), /docs/i.test(B.DEFAULT_ROOT), /^[gG]:/.test(B.DEFAULT_ROOT)], [true, false, false]);

  /* ---------- the layout is decided by the data ---------- */
  let root = tmp(), logs = [], db = fakeDb(full);
  spyOn();
  let r = await B.run({ client: db, outRoot: root, now: NOW, log: logTo(logs) });
  spyOff();
  const dir = path.join(root, '2026-12-12');
  const files = d => fs.readdirSync(d).sort();
  check('the dated folder is the local date', r.dir, dir);
  check('files per market, by data: NYC buildings and units; NJ a building and houses; FL houses; a made-up market with a building: buildings and units',
    files(dir), ['FL houses.csv', 'NJ buildings.csv', 'NJ houses.csv', 'NYC buildings.csv', 'NYC sellers.csv', 'NYC units.csv', 'TX buildings.csv', 'TX units.csv']);
  check('it only reads: buildings, places, the deals and the seller table; nothing else', db.calls.map(c => c.t).sort(), ['buildings', 'deal_sellers', 'places', 'properties']);
  check('it reads these columns and no migration 0028 column', db.calls.map(c => c.t + ':' + c.cols).sort(), [
    'buildings:id,key,label,market,facts', 'deal_sellers:property_id,sellers,attorney_name,attorney_firm,attorney_phone,attorney_email,updated_at', 'places:id,market,building_id',
    'properties:id,label,slug,market,stage,kind,side,place_id,core']);
  check('every write was a .tmp, and every .tmp was renamed into place', [spy.writes.every(p => /\.tmp$/.test(p)), spy.renames.length, spy.renames.every(x => x[0] === x[1] + '.tmp')], [true, 8, true]);
  check('nothing was deleted, truncated or appended to', spy.bad, []);
  check('no .tmp left behind', files(dir).filter(f => /\.tmp$/.test(f)), []);
  check('the result lists the eight files written', r.written.length, 8);

  /* ---------- a market with no data still gets its units or houses file; no buildings file without buildings ---------- */
  const root0 = tmp(), r0 = await B.run({ client: fakeDb({ buildings: [], places: [], properties: [] }), outRoot: root0, now: NOW, log: logTo([]) });
  check('no data at all: an (empty) units or houses file for each known market, no buildings file', files(path.join(root0, '2026-12-12')), ['FL houses.csv', 'NJ houses.csv', 'NYC sellers.csv', 'NYC units.csv']);
  const e0 = readCsv(path.join(root0, '2026-12-12', 'NYC units.csv'));
  check('an empty file is a header and END,0', [e0.rows.length, e0.rows[1]], [2, ['END', '0']]);
  const rootN = tmp();
  await B.run({ client: fakeDb({ buildings: [], places: [places[3]], properties: [properties[3]] }), outRoot: rootN, now: NOW, log: logTo([]) });
  check('an NYC market with no building: units only, followed by its data', files(path.join(rootN, '2026-12-12')), ['FL houses.csv', 'NJ houses.csv', 'NYC sellers.csv', 'NYC units.csv']);

  /* ---------- the file format ---------- */
  const nyb = readCsv(path.join(dir, 'NYC buildings.csv'));
  check('UTF-8 with a byte-order mark', nyb.bom, true);
  check('the header: the building label, then the 32 facts as plain text', nyb.rows[0], ['Building'].concat(NAMES.map(labelOf)));
  check('32 building facts, the three pied-a-terre ones among them', [NAMES.length, ['totalShares', 'buildingTaxBase', 'taxYear'].every(n => NAMES.includes(n)), NAMES.includes('unitShares')], [32, true, false]);
  const nyu0 = readCsv(path.join(dir, 'NYC units.csv')).rows[0], njh0 = readCsv(path.join(dir, 'NJ houses.csv')).rows[0];
  check('the NYC buildings file has the three pied-a-terre columns (by their money group)', ['Total shares', 'Assessed value (from the tax bill)', 'Tax year'].map(l => nyb.rows[0].includes(l)), [true, true, true]);
  check('unitShares is a column of the NYC units file, not the buildings file; NJ houses get none of the four', [nyu0.includes('Shares (this unit)'), nyb.rows[0].includes('Shares (this unit)'),
    ['Shares (this unit)', 'Total shares', 'Assessed value (from the tax bill)', 'Tax year'].some(l => njh0.includes(l))], [true, false, false]);
  const last = nyb.rows[nyb.rows.length - 1];
  check('the last row is END and the number of data rows', [last, nyb.rows.length - 2], [['END', String(nyb.rows.length - 2)], 3]);
  check('every value is quoted, except the END row', nyb.quoted.slice(0, -1).every(q => q.every(x => x === true)), true);
  check('lines end in a Windows line break', /\r\n$/.test(nyb.text), true);
  const byLabel = {}; nyb.rows.slice(1, -1).forEach(row => { byLabel[row[0]] = row; });
  const col = n => 1 + NAMES.indexOf(n);
  check('buildings with facts or with a deal are in, a building with neither is not', Object.keys(byLabel).sort(), ['1 Test Plaza', '2 Empty Court', '9 Lonely Hall']);
  check('a building with facts and no deal is still backed up (after task 7 the building holds the only copy)', byLabel['9 Lonely Hall'][col('keys')], 'Doorman holds them');
  check('a building with a deal and no facts has empty cells', byLabel['2 Empty Court'].slice(1).every(x => x === ''), true);
  check('text, a number, quotes and a line break all survive', [byLabel['1 Test Plaza'][col('petPolicy')], byLabel['1 Test Plaza'][col('buildingUnits')], byLabel['1 Test Plaza'][col('storage')]],
    ['No dogs, "small" cats ok', '120', 'Cage in the cellar\nsecond line']);

  const nyu = readCsv(path.join(dir, 'NYC units.csv'));
  const head = nyu.rows[0];
  check('units: one row per deal in the market, live and archived and every stage', nyu.rows.slice(1, -1).map(x => x[0]).sort(),
    ['1 Test Plaza #4A', '1 Test Plaza #9B', '2 Empty Court #1', '4 Plain Ave #2', 'No Place Yet']);
  check('units: END counts them', nyu.rows[nyu.rows.length - 1], ['END', '5']);
  const u = {}; nyu.rows.slice(1, -1).forEach(row => { u[row[0]] = {}; head.forEach((h, i) => { u[row[0]][h] = row[i]; }); });
  check('units: the stage, building and what the unit overrides', [u['1 Test Plaza #4A'].Stage, u['1 Test Plaza #4A'].Building, u['1 Test Plaza #4A']['Overrides building facts'], u['2 Empty Court #1'].Stage, u['2 Empty Court #1']['Overrides building facts']],
    ['Live', '1 Test Plaza', labelOf('petPolicy'), 'Archived', '']);
  check('units: a unit not in a building has no building', [u['4 Plain Ave #2'].Building, u['No Place Yet'].Building], ['', '']);
  check('units: a unit in a building appears whatever its type (an NYC townhouse in a building stays a unit row)', u['1 Test Plaza #9B'].Stage, 'Sold');
  check('units: the shown value and its list text', [u['1 Test Plaza #4A'].Price, u['1 Test Plaza #4A']['Interior features'], u['1 Test Plaza #4A'].Beds, u['1 Test Plaza #9B'].Price],
    ['1250000', 'Sun; Air', '2', '900000']);
  check('units: a rental carries its rent', u['4 Plain Ave #2']['Rent per month'], '4200');
  check('units: the unit\'s own value of a building fact, not the building\'s', u['1 Test Plaza #4A'][labelOf('petPolicy')], 'Cats only');
  check('units: every value quoted', nyu.quoted.slice(0, -1).every(q => q.every(x => x === true)), true);

  const njh = readCsv(path.join(dir, 'NJ houses.csv'));
  check('houses: the NJ deals, and a market-appropriate column set (lot size is NJ and FL only)', [njh.rows.slice(1, -1).map(x => x[0]).sort(), njh.rows[0].indexOf('Lot size') > 0, nyu.rows[0].indexOf('Lot size')],
    [['5 Maple Rd', '7 Jersey Row #5'], true, -1]);
  check('layout follows the data: an NJ unit in a building makes an NJ buildings file', readCsv(path.join(dir, 'NJ buildings.csv')).rows.slice(1, -1).map(x => x[0]), ['7 Jersey Row']);
  const flh = readCsv(path.join(dir, 'FL houses.csv'));
  check('houses: FL', flh.rows.slice(1, -1).map(x => x[0]), ['6 Palm Ln']);
  check('a made-up market gets its buildings and a units file from its data', [readCsv(path.join(dir, 'TX buildings.csv')).rows.slice(1, -1).map(x => x[0]), readCsv(path.join(dir, 'TX units.csv')).rows.slice(1, -1).map(x => x[0])],
    [['Made-up Tower'], ['7 Tex Tower #1']]);

  /* ---------- nothing about the sale, the seller, the buyer or a commission (D2, D49) ---------- */
  // the one exception (decision 53): the NYC sellers file. Every other file keeps the promise.
  const BANNED = /seller|buyer|commission|sale price|sold price|close price|closing price|closeprice/i;
  const others = files(dir).filter(f => !/ sellers\.csv$/.test(f));
  const everything = others.map(f => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n');
  const heads = others.map(f => readCsv(path.join(dir, f)).rows[0].join('|')).join('|');
  check('no header (outside the sellers file) is named like a seller, buyer, commission or sale price', BANNED.test(heads), false);
  check('and no such value leaked from a deal\'s core (a seller\'s name, a closing price, a commission)', [/Zed Seller/.test(everything), /1200000/.test(everything)], [false, false]);
  check('no file but the sellers file holds a name, attorney, phone or email from the seller table', [SELLER_NAMES.test(everything), SELLER_NAMES.test(heads)], [false, false]);

  /* ---------- the NYC sellers file (stage 7, decision 53) ---------- */
  const nys = readCsv(path.join(dir, 'NYC sellers.csv'));
  check('sellers: the header is the deal, then the five fields, then when', nys.rows[0], ['Deal', 'Slug', 'Stage', 'Sellers', 'Attorney name', 'Attorney firm', 'Attorney phone', 'Attorney email', 'Updated at']);
  check('sellers: one row per NYC deal that has a seller row (by name), an NJ deal\'s row and an orphan row go nowhere', nys.rows.slice(1, -1).map(x => x[0]), ['1 Test Plaza #4A', '1 Test Plaza #9B']);
  check('sellers: the values, quotes and line breaks survive; empty fields are empty', [nys.rows[1].slice(1), nys.rows[2].slice(3)],
    [['1-test-plaza-4a', 'Live', 'Pat Example\nSam Example', 'Alex Lawyer', 'Example & "Sample" LLP', '212-555-0100', 'alex@example.com', '2026-12-10T15:00:00Z'], ['Robin Example', '', '', '', '', '2026-12-09T09:00:00Z']]);
  check('sellers: BOM, every value quoted, END counts the rows, Windows line breaks', [nys.bom, nys.quoted.slice(0, -1).every(q => q.every(x => x === true)), nys.rows[nys.rows.length - 1], /\r\n$/.test(nys.text)], [true, true, ['END', '2'], true]);
  check('sellers: NJ and FL get no sellers file (GVC_MARKETS.cheatSheet is false there)', files(dir).filter(f => /sellers/.test(f) && !/^NYC/.test(f)), []);
  const rootS = tmp(), logS = [];
  await B.run({ client: fakeDb(Object.assign({}, full, { deal_sellers: [] })), outRoot: rootS, now: NOW, log: logTo(logS) });
  const e1 = readCsv(path.join(rootS, '2026-12-12', 'NYC sellers.csv'));
  check('sellers: no rows is still a file, a header and END,0', [e1.rows.length, e1.rows[0].slice(0, 3), e1.rows[1]], [2, ['Deal', 'Slug', 'Stage'], ['END', '0']]);
  const rootM = tmp(), logM = [];
  const rM = await B.run({ client: fakeDb(full, { missing: ['deal_sellers'] }), outRoot: rootM, now: NOW, log: logTo(logM) });
  check('sellers: before migration 0030 (no table) there is no sellers file, the log says so, and every other file is written as usual', [files(path.join(rootM, '2026-12-12')), rM.ok, logM.some(m => /seller table not there yet/.test(m)), rM.written.length],
    [files(dir).filter(f => !/sellers/.test(f)), true, true, 7]);
  const rootE = tmp();
  const rE = await B.run({ client: { select: async t => { if (t === 'deal_sellers') { const e = new Error('GET /rest/v1/deal_sellers failed (500): boom'); e.status = 500; throw e; } return []; } }, outRoot: rootE, now: NOW, log: logTo([]) });
  check('sellers: any other read error is a failed run (a plain sentence), not a silent missing file', [rE.ok, /boom/.test(rE.error || '')], [false, true]);

  /* ---------- a complete file for the day is never rewritten ---------- */
  const stamp = f => fs.readFileSync(path.join(dir, f), 'utf8') + fs.statSync(path.join(dir, f)).mtimeMs;
  const before = files(dir).map(stamp);
  logs.length = 0;
  spyOn();
  const r2 = await B.run({ client: fakeDb(full), outRoot: root, now: new Date(2026, 11, 12, 18, 0, 0), log: logTo(logs) });
  spyOff();
  check('a second run the same day writes nothing and says so', [r2.written, spy.writes, spy.renames, spy.bad, logs.some(m => /already/i.test(m)), files(dir).map(stamp)],
    [[], [], [], [], true, before]);
  check('a second run the same day: ok', r2.ok, true);

  /* ---------- a later day is a new folder beside the old one ---------- */
  await B.run({ client: fakeDb(full), outRoot: root, now: new Date(2026, 11, 13, 2, 46, 0), log: logTo([]) });
  check('the next night adds a folder; the old one is still there, unchanged', [fs.readdirSync(root).sort(), files(dir).map(stamp)], [['2026-12-12', '2026-12-13'], before]);

  /* ---------- a crash leftover .tmp is replaced, never kept as a record ---------- */
  root = tmp();
  fs.mkdirSync(path.join(root, '2026-12-12'));
  fs.writeFileSync(path.join(root, '2026-12-12', 'FL houses.csv.tmp'), 'half a file');
  await B.run({ client: fakeDb(full), outRoot: root, now: NOW, log: logTo([]) });
  const fl = readCsv(path.join(root, '2026-12-12', 'FL houses.csv'));
  check('a leftover .tmp is overwritten by the run\'s own and renamed into place', [fl.rows[fl.rows.length - 1], files(path.join(root, '2026-12-12')).filter(f => /\.tmp$/.test(f))], [['END', '1'], []]);

  /* ---------- a file without END is never touched: a "(2)" copy is written ---------- */
  root = tmp(); logs = [];
  const d2 = path.join(root, '2026-12-12'); fs.mkdirSync(d2);
  fs.writeFileSync(path.join(d2, 'NYC units.csv'), 'written by hand,no end row\r\n');
  spyOn();
  const r3 = await B.run({ client: fakeDb(full), outRoot: root, now: NOW, log: logTo(logs) });
  spyOff();
  check('a file without END: left exactly as it was, a "(2)" copy beside it, a plain sentence in the log', [fs.readFileSync(path.join(d2, 'NYC units.csv'), 'utf8'), fs.existsSync(path.join(d2, 'NYC units (2).csv')),
    readCsv(path.join(d2, 'NYC units (2).csv')).rows.slice(-1)[0], logs.some(m => /NYC units\.csv/.test(m) && /END/.test(m) && /\(2\)/.test(m)), spy.bad], ['written by hand,no end row\r\n', true, ['END', '5'], true, []]);
  const again = await B.run({ client: fakeDb(full), outRoot: root, now: NOW, log: logTo([]) });
  check('run again: the complete (2) copy counts, no (3), nothing written', [again.written, fs.existsSync(path.join(d2, 'NYC units (3).csv'))], [[], false]);
  fs.writeFileSync(path.join(d2, 'NJ houses.csv'), 'x');
  fs.writeFileSync(path.join(d2, 'NJ houses (2).csv'), 'y');
  await B.run({ client: fakeDb(full), outRoot: root, now: NOW, log: logTo([]) });
  check('two incomplete files: the copy is "(3)"', [fs.existsSync(path.join(d2, 'NJ houses (3).csv')), fs.readFileSync(path.join(d2, 'NJ houses (2).csv'), 'utf8')], [true, 'y']);

  /* ---------- a failure is a plain sentence, never a throw ---------- */
  logs = [];
  const bad = await B.run({ client: { select: async () => { throw new Error('the database said no'); } }, outRoot: tmp(), now: NOW, log: logTo(logs) });
  check('a database error: ok false, a plain sentence, no throw', [bad.ok, /database said no/.test(bad.error), logs.length > 0], [false, true, true]);
  const blocker = path.join(tmp(), 'iamafile'); fs.writeFileSync(blocker, 'x');
  logs = [];
  const bad2 = await B.run({ client: fakeDb(full), outRoot: path.join(blocker, 'sub'), now: NOW, log: logTo(logs) });
  check('a write error: ok false, a plain sentence, no throw', [bad2.ok, typeof bad2.error, logs.length > 0], [false, 'string', true]);
  check('the failure reaches the runner as an abort, so /health shows it without stopping other jobs', typeof bad2.aborted, 'string');

  /* ---------- a cell that would run as a formula in Excel ---------- */
  const cell = v => B.csv(['H'], [[v]]).split('\r\n')[1];
  check('text starting with = + - @ tab or CR gets a leading quote mark, inside the quotes',
    ['=SUM(A1)', '+1 call', '-cmd', '@x', '\tx', '\rx'].map(cell), ['"\'=SUM(A1)"', '"\'+1 call"', '"\'-cmd"', '"\'@x"', '"\'\tx"', '"\'\rx"']);
  check('a plain number, even a negative or decimal one, is left alone', ['-5', '-0.5', '12', 5, -3, '-.5'].map(cell), ['"-5"', '"-0.5"', '"12"', '"5"', '"-3"', '"-.5"']);
  check('text that only looks like a number is quoted; ordinary text, an inner quote mark and blank are unchanged', ['-5 units', '-', '5=5', 'a=b', 'say "hi"', ''].map(cell), ['"\'-5 units"', '"\'-"', '"5=5"', '"a=b"', '"say ""hi"""', '""']);
  check('a header cell is made safe; the END row is not touched', B.csv(['=H'], []).split('\r\n').slice(0, 2), ['\uFEFF"\'=H"', 'END,0']);
  const rootF = tmp();
  await B.run({ client: fakeDb({ buildings: [{ id: 'f1', key: 'f test', label: 'F Test', market: 'NYC', facts: { petPolicy: rec('=HYPERLINK("http://x","y")'), buildingUnits: rec(-5) } }], places: [{ id: 'pf', market: 'NYC', building_id: 'f1' }], properties: [deal({ id: 'df', label: '@home', slug: 'home', place_id: 'pf' })] }), outRoot: rootF, now: NOW, log: logTo([]) });
  const nf = readCsv(path.join(rootF, '2026-12-12', 'NYC buildings.csv')), nu = readCsv(path.join(rootF, '2026-12-12', 'NYC units.csv'));
  check('in a real file: a formula in a building fact is defused, a negative number is not, a deal label starting with @ is defused',
    [nf.rows[1].includes('\'=HYPERLINK("http://x","y")'), nf.rows[1].includes('-5'), nu.rows.slice(1, -1).some(r => r.includes("'@home"))], [true, true, true]);

  const rootX = tmp();
  await B.run({ client: fakeDb({ buildings: [], places: [], properties: [deal({ id: 'dx', label: '1 Test Plaza #1', slug: 'x-1', stage: 'Live' })], deal_sellers: [{ property_id: 'dx', sellers: '=Pat Example', attorney_name: '+Alex Lawyer', attorney_firm: '@Firm', attorney_phone: '-212 555 0100', attorney_email: 'a@example.com', updated_at: '2026-12-10T15:00:00Z' }] }), outRoot: rootX, now: NOW, log: logTo([]) });
  const nx = readCsv(path.join(rootX, '2026-12-12', 'NYC sellers.csv'));
  check('sellers file: a made-up name starting with = (and + @ -) is defused like every other file', nx.rows[1].slice(3, 7), ["'=Pat Example", "'+Alex Lawyer", "'@Firm", "'-212 555 0100"]);

  /* ---------- the file says what a restore is ---------- */
  check('the source says what a restore is and that the sellers file is the one exception', [/Excel/.test(fs.readFileSync(path.join(__dirname, '..', 'helper', 'facts-backup.js'), 'utf8')),
    /supabase-nightly/.test(fs.readFileSync(path.join(__dirname, '..', 'helper', 'facts-backup.js'), 'utf8')), /sellers file/i.test(fs.readFileSync(path.join(__dirname, '..', 'helper', 'facts-backup.js'), 'utf8'))], [true, true, true]);

  console.log(pass + ' passed' + (fail ? ', ' + fail + ' failed' : ''));
  process.exit(fail ? 1 : 0);
})().catch(e => { spyOff(); console.log('  FAIL ' + (e.stack || e)); process.exit(1); });
