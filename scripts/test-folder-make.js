/* ============================================================
   The folder maker (helper/folder-make.js, stage 9, 0033): a request for a property's Drive folder is worked
   through with a made-up database and a made-up Drive in a temp folder, never G:. Also folder-where.js's
   read-only reads, folder-request.js, and that the maker only ever runs mkdir.

     node scripts/test-folder-make.js
   ============================================================ */
'use strict';

const fs = require('fs'), os = require('os'), path = require('path'), cp = require('child_process');

/* a wrapped fs: any rename, remove, unlink or rmdir fails the test (the maker may only mkdir) */
const forbidden = [];
['renameSync', 'rmSync', 'unlinkSync', 'rmdirSync', 'rename', 'rm', 'unlink', 'rmdir', 'copyFileSync', 'writeFileSync', 'truncateSync'].forEach(k => {
  const orig = fs[k];
  fs[k] = function () { if (guard.on) forbidden.push(k + ' ' + String(arguments[0])); return orig.apply(this, arguments); };
});
const guard = { on: false };

const { createMaker, readSwitch } = require('../helper/folder-make.js');
const FW = require('../helper/folder-where.js');
const FR = require('../assets/js/folder-request.js');
const MK = require('../assets/js/markets.js');

let pass = 0;
const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}

const NYB = 'GVC - New York/Building Information';
const NJR = 'GVC - New Jersey/1. Residential Sales/1. Resale';
const NJRENT = 'GVC - New Jersey/Rentals';
const FLR = 'GVC - Florida/Resale';

/* a Drive in a temp folder with these folders (and files, marked "file:") */
function drive(list) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-fmake-'));
  [NYB, NJR, NJRENT, FLR].forEach(d => fs.mkdirSync(path.join(root, ...d.split('/')), { recursive: true }));
  (list || []).forEach(d => {
    const file = d.startsWith('file:'), rel = file ? d.slice(5) : d;
    const abs = path.join(root, ...rel.split('/'));
    if (file) { fs.mkdirSync(path.dirname(abs), { recursive: true }); fs.writeFileSync(abs, 'x'); } else fs.mkdirSync(abs, { recursive: true });
  });
  return root;
}
function tree(root) {
  const out = [];
  (function walk(d, rel) { fs.readdirSync(d, { withFileTypes: true }).forEach(e => { const r = rel ? rel + '/' + e.name : e.name; out.push(r + (e.isDirectory() ? '/' : '')); if (e.isDirectory()) walk(path.join(d, e.name), r); }); })(root, '');
  return out.sort();
}
const newOnes = (before, after) => after.filter(x => before.indexOf(x) === -1);

/* a database in memory, as the helper's supabase.js client sees it */
function fakeDb(T, o) {
  o = o || {};
  const match = (row, m) => Object.keys(m || {}).every(k => String(row[k]) === String(m[k]));
  let seq = 0;
  const db = {
    ready: () => true, conflicts: o.conflicts || 0, calls: [],
    async select(table, m, cols, opts) {
      if (o.missing && table === 'folder_requests') throw Object.assign(new Error('GET /rest/v1/' + table + ' failed (404)'), { status: 404 });
      if (!T[table]) T[table] = [];
      let rows = T[table].filter(r => match(r, m));
      if (opts && opts.order === 'asked_at.asc') rows = rows.slice().sort((a, b) => (a.asked_at < b.asked_at ? -1 : 1));
      if (opts && opts.limit) rows = rows.slice(0, opts.limit);
      return JSON.parse(JSON.stringify(rows));
    },
    async update(table, m, patch, opts) {
      db.calls.push(['update', table, patch, opts]);
      const rows = (T[table] || []).filter(r => match(r, m));
      if (opts && opts.version !== undefined) {
        if (db.conflicts > 0) { db.conflicts--; throw Object.assign(new Error('conflict'), { name: 'ConflictError' }); }
        if (rows[0] && rows[0].version !== opts.version) throw Object.assign(new Error('conflict'), { name: 'ConflictError' });
      }
      rows.forEach(r => { Object.assign(r, patch); if (opts && opts.version !== undefined) r.version = (r.version || 1) + 1; });
      return JSON.parse(JSON.stringify(rows));
    },
    async insert(table, rows) {
      db.calls.push(['insert', table, rows]);
      if (!T[table]) T[table] = [];
      return [].concat(rows).map(r => { const x = Object.assign({ id: table + '-' + (++seq) }, r); T[table].push(x); return JSON.parse(JSON.stringify(x)); });
    }
  };
  return db;
}

const baseTables = () => ({ folder_requests: [], properties: [], places: [], buildings: [], changes: [] });
let reqN = 0;
const request = (T, r) => { const x = Object.assign({ id: 'r' + (++reqN), status: 'waiting', asked_at: '2026-12-11T10:' + String(reqN).padStart(2, '0') + ':00Z', type: 'resale', unit: null, town: null, property_id: null }, r); T.folder_requests.push(x); return x; };

function maker(root, T, o) {
  o = o || {};
  const logs = [], steps = [];
  const db = fakeDb(T, o.db);
  const m = createMaker({
    db, driveRoot: root, markets: o.markets, now: o.now, linkMs: o.linkMs || 2000, sleep: async () => {}, log: x => logs.push(x),
    driveLink: abs => (o.noLink ? null : 'https://drive.google.com/drive/folders/' + 'id' + path.basename(abs).replace(/\W/g, '') + '0123456789'),
    switchFile: o.switchFile || path.join(root, 'no-switch-file.json'),
    call: () => (o.noCall ? null : (() => { throw new Error('the fake call must not be used directly'); })),
    writeFolderStep: async (call, a) => { steps.push(a); return o.step || { wrote: true, ticked: false, stepOpen: true, notes: [] }; }
  });
  return { m, db, logs, steps };
}
async function run(root, T, r, o) {
  const req = request(T, r), w = maker(root, T, o);
  guard.on = true;
  const out = await w.m.runOne();
  guard.on = false;
  return Object.assign({ out, req: T.folder_requests.find(x => x.id === req.id) }, w);
}
const STARTER = ['Floorplan/', 'Photos/', 'Photos/1 Raw/'];

(async () => {
  /* ---------- making folders, market by market ---------- */
  {
    const root = drive(), T = baseTables(), before = tree(root);
    const r = await run(root, T, { market: 'NYC', address: '200 Fresh St', unit: '3C' });
    check('NYC: a new building and unit are made, starter folders only', [r.req.status, newOnes(before, tree(root))],
      ['done', [NYB + '/200 Fresh St/', NYB + '/200 Fresh St/3C/'].concat(STARTER.map(x => NYB + '/200 Fresh St/3C/' + x)).sort()]);
    check('NYC: the result says where, with Drive\'s link, and the place and building are recorded', [r.req.result.path, /^https:\/\/drive\.google\.com\/drive\/folders\//.test(r.req.result.url), T.places.length, T.buildings.length, r.req.result.place_id === T.places[0].id],
      [NYB + '/200 Fresh St/3C', true, 1, 1, true]);
    check('NYC: no file rename, remove or move ever ran', forbidden, []);
  }
  {
    const root = drive([NYB + '/100 Example St/4A/Photos']), T = baseTables(), before = tree(root);
    const r = await run(root, T, { market: 'NYC', address: '100 Example St', unit: '5B' });
    check('NYC: a unit in an existing building makes just the unit (an existing building doesn\'t block it)', [r.req.status, newOnes(before, tree(root)).filter(x => x.split('/').length === 4 + 1 + 0 || x.split('/').length === 4)],
      ['done', [NYB + '/100 Example St/5B/']]);
    check('NYC: a unit in an existing building has the starter folders', STARTER.every(s => fs.existsSync(path.join(root, ...(NYB + '/100 Example St/5B/' + s).split('/')))), true);
  }
  {
    const root = drive(), T = baseTables(), before = tree(root);
    const r = await run(root, T, { market: 'NYC', address: '300 Bare Ave' });
    check('NYC: a building with no unit is made with the starter folders inside it', [r.req.status, newOnes(before, tree(root))], ['done', [NYB + '/300 Bare Ave/', ...STARTER.map(s => NYB + '/300 Bare Ave/' + s)].sort()]);
  }
  {
    const root = drive([NJR + '/Colts Neck/12 Other Rd']), T = baseTables(), before = tree(root);
    const r = await run(root, T, { market: 'NJ', address: '45 Clover Hill Ln', town: 'colts neck' });
    check('NJ resale in an existing town (matched case-blind, filed under its own spelling)', [r.req.status, r.req.result && r.req.result.path, newOnes(before, tree(root)).length], ['done', NJR + '/Colts Neck/45 Clover Hill Ln', 4]);
  }
  {
    const root = drive(), T = baseTables(), before = tree(root);
    const r = await run(root, T, { market: 'NJ', address: '45 Clover Hill Ln', town: 'Brielle' });
    check('NJ with a missing town fails plainly, nothing made', [r.req.status, r.req.message, newOnes(before, tree(root))], ['failed', 'There\'s no Brielle folder under Resale yet. Make the town folder first.', []]);
  }
  {
    const root = drive(), T = baseTables();
    const r = await run(root, T, { market: 'NJ', type: 'rental', address: '84 Diane Dr' });
    check('NJ rental goes under Rentals, no town', [r.req.status, r.req.result && r.req.result.path], ['done', NJRENT + '/84 Diane Dr']);
  }
  {
    const root = drive(), T = baseTables();
    const r = await run(root, T, { market: 'FL', address: '9 Palm Way', unit: '2B' });
    check('FL resale', [r.req.status, r.req.result && r.req.result.path], ['done', FLR + '/9 Palm Way - 2B']);
    const r2 = await run(root, T, { market: 'FL', type: 'rental', address: '10 Palm Way' });
    check('an FL rental lands in Resale, named without "(Rental)"', [r2.req.status, r2.req.result && r2.req.result.path], ['done', FLR + '/10 Palm Way']);
  }

  /* ---------- an existing folder blocks the request ---------- */
  {
    const cases = [
      ['an exact match that holds files', [NJR + '/Colts Neck/45 Clover Hill Ln/Photos', 'file:' + NJR + '/Colts Neck/45 Clover Hill Ln/Notes.txt'], { market: 'NJ', address: '45 Clover Hill Ln', town: 'Colts Neck' }, /already a folder here/],
      ['an apostrophe-different match', [NJR + '/Colts Neck/19 Colt\'s Gait Ln'], { market: 'NJ', address: '19 Colts Gait Ln', town: 'Colts Neck' }, /looks like this one/],
      ['a town-suffixed match', [NJR + '/Colts Neck/45 Clover Hill Ln, Colts Neck NJ'], { market: 'NJ', address: '45 Clover Hill Ln', town: 'Colts Neck' }, /looks like this one/],
      ['an NJ sibling unit (named in the message)', [NJR + '/Colts Neck/45 Clover Hill Ln - 4A'], { market: 'NJ', address: '45 Clover Hill Ln', unit: '5B', town: 'Colts Neck' }, /45 Clover Hill Ln - 4A/],
      ['a case-different folder that holds something', [NJR + '/Colts Neck/45 CLOVER HILL LN/Photos/x.jpg'.replace('/x.jpg', ''), 'file:' + NJR + '/Colts Neck/45 CLOVER HILL LN/readme.txt'], { market: 'NJ', address: '45 Clover Hill Ln', town: 'Colts Neck' }, /already a folder here/]
    ];
    for (const [what, list, req, msg] of cases) {
      const root = drive(list), T = baseTables(), before = tree(root);
      const r = await run(root, T, req);
      check('blocked: ' + what + ': nothing is made', [r.req.status, msg.test(r.req.message || ''), newOnes(before, tree(root))], ['failed', true, []]);
    }
    // a New York hit blocks a non-NYC request, and says so
    const root = drive([NYB + '/3 Misfiled Lane NJ', NJR + '/Brielle/1 Seed Ln']), T = baseTables(), before = tree(root);
    const r = await run(root, T, { market: 'NJ', address: '3 Misfiled Lane', town: 'Brielle' });
    check('a hit in New York\'s Building Information blocks an NJ request, and the message says so', [r.req.status, /New York drive/.test(r.req.message || ''), newOnes(before, tree(root))], ['failed', true, []]);
  }
  {
    // a case-different folder at the exact path: adopted when empty or only starter folders
    const root = drive([NJR + '/Colts Neck/45 CLOVER HILL LN']), T = baseTables(), before = tree(root);
    const r = await run(root, T, { market: 'NJ', address: '45 Clover Hill Ln', town: 'Colts Neck' });
    check('a case-different empty folder is adopted (no second folder), and gets the starter folders', [r.req.status, r.req.result.path, tree(root).filter(x => /clover hill ln\/?$/i.test(x)).length, newOnes(before, tree(root)).length], ['done', NJR + '/Colts Neck/45 CLOVER HILL LN', 1, 3]);
  }
  {
    // an interrupted request finishes on its retry: the exact folder is there with only starter folders
    const root = drive([NJR + '/Colts Neck/45 Clover Hill Ln/Photos']), T = baseTables(), before = tree(root);
    const r = await run(root, T, { market: 'NJ', address: '45 Clover Hill Ln', town: 'Colts Neck' });
    check('an interrupted request is adopted on its retry (LINK.suggest also returns the exact path)', [r.req.status, newOnes(before, tree(root))], ['done', [NJR + '/Colts Neck/45 Clover Hill Ln/Floorplan/', NJR + '/Colts Neck/45 Clover Hill Ln/Photos/1 Raw/']]);
    // ... and a second, different hit still blocks
    const root2 = drive([NJR + '/Colts Neck/45 Clover Hill Ln', NJR + '/Wall/45 Clover Hill Ln']), T2 = baseTables(), b2 = tree(root2);
    const r2 = await run(root2, T2, { market: 'NJ', address: '45 Clover Hill Ln', town: 'Colts Neck' });
    check('an empty exact folder plus a different hit: the other hit blocks, nothing is made', [r2.req.status, /Wall/.test(r2.req.message || ''), newOnes(b2, tree(root2))], ['failed', true, []]);
  }
  {
    // the building folder is named differently: never a second building folder
    const root = drive([NYB + '/153 East 57th/8F']), T = baseTables(), before = tree(root);
    const r = await run(root, T, { market: 'NYC', address: '153 E57', unit: '9K' });
    check('an NYC building under another name stops it, naming that folder (never a second building)', [r.req.status, /153 East 57th/.test(r.req.message || '') && /rename it first/.test(r.req.message || ''), newOnes(before, tree(root))], ['failed', true, []]);
    // the sixth similar hit past the cap fails safe
    const names = ['153 E57', '153 East 57', '153 E 57th', '153 East 57th St', '153 E57 St', '153 East 57th Street', '153 E. 57th St'];
    const root2 = drive(names.map(n => NYB + '/' + n)), T2 = baseTables(), b2 = tree(root2);
    const raw = await require('../assets/js/folder-link.js').suggest(FW.driveLister(root2), require('../assets/js/address-aliases.js'), 'properties', { market: 'NYC', core: { address: '153 E57', unit: '3Z' } });
    const r2 = await run(root2, T2, { market: 'NYC', address: '153 E57', unit: '3Z' });
    check('suggest returns up to 5 building hits here (the cap)', raw.length, 5);
    check('five similar hits dropped by the unit-depth filter fail safe', [r2.req.status, r2.req.message, newOnes(b2, tree(root2))], ['failed', 'There are several folders with similar names: make this one by hand.', []]);
  }

  /* ---------- unsafe input ---------- */
  {
    const root = drive(), before = tree(root);
    const T = baseTables();
    const a = await run(root, T, { market: 'FL', address: '123 1/2 Main St' });
    check('a "/" in the address column is refused on purpose', [a.req.status, /by hand/.test(a.req.message || '')], ['failed', true]);
    const b = await run(root, T, { market: 'FL', address: '5 Main St', unit: '..\\x' });
    check('".." in the unit column is refused', b.req.status, 'failed');
    const b2 = await run(root, T, { market: 'NYC', address: '5 Main St', unit: '4/B' });
    check('a "/" in the unit column is refused (it would add a folder level)', [b2.req.status, newOnes(before, tree(root))], ['failed', []]);
    const b3 = await run(root, T, { market: 'NJ', address: '5 Main St', town: 'Red/Bank' });
    check('a "/" in the town column is refused', b3.req.status, 'failed');
    const c = await run(root, T, { market: 'NJ', address: '5 Main St', town: '..' });
    check('".." as a town is refused', c.req.status, 'failed');
    T.properties.push({ id: 'pe', label: '5 Evil St\\..\\..\\x', market: 'FL', kind: 'sale', stage: 'Live', core: { address: '5 Evil St' }, version: 1, folder_state: 'unlinked' });
    const d = await run(root, T, { market: 'FL', address: '5 Evil St', property_id: 'pe' });
    check('a deal whose label holds "\\..\\" is refused', [d.req.status, newOnes(before, tree(root))], ['failed', []]);
    check('...and its Asana label is the only thing it used', /can't be used in a folder name/.test(d.req.message || ''), true);
    const e = await run(root, T, { market: 'FL', address: 'Contract St Offer 5' });
    check('a paperwork word in the name is refused', e.req.status, 'failed');
  }
  {
    // a junction on the way is refused
    const root = drive(), outside = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-out-')), T = baseTables();
    fs.rmSync(path.join(root, 'GVC - Florida', 'Resale'), { recursive: true });
    let linked = true;
    try { fs.symlinkSync(outside, path.join(root, 'GVC - Florida', 'Resale'), 'junction'); } catch (e) { linked = false; }
    if (linked) {
      const r = await run(root, T, { market: 'FL', address: '8 Link St' });
      check('a junction on the way is refused and nothing is made outside', [r.req.status, /link/.test(r.req.message || ''), fs.readdirSync(outside)], ['failed', true, []]);
    }
  }
  {
    const root = drive(), T = baseTables(), before = tree(root);
    fs.rmSync(path.join(root, 'GVC - New Jersey', '1. Residential Sales', '1. Resale'), { recursive: true });
    const r = await run(root, T, { market: 'NJ', address: '5 Main St', town: 'Wall' });
    check('a missing market root is never made', [r.req.status, fs.existsSync(path.join(root, ...NJR.split('/')))], ['failed', false]);
  }

  /* ---------- a deal's request ---------- */
  const NJdeal = (extra) => Object.assign({ id: 'p1', slug: 'p1', label: '88 Rent Rd', market: 'NJ', kind: 'sale', stage: 'Live', side: 'list', version: 3, folder_state: 'unlinked', drive_folder: null,
    place_id: 'pl1', asana_gid: null, core: { address: '88 Rent Rd' }, asana: { fields: { '📍 City/Hood': 'Colts Neck' } } }, extra || {});
  const placeRow = { id: 'pl1', address: '88 Rent Rd', key: 'NJ|88 rent', town: 'Colts Neck', market: 'NJ', dev_project_id: null };
  {
    const root = drive([NJR + '/Colts Neck/1 Seed Ln']), T = baseTables();
    T.properties.push(NJdeal()); T.places.push(placeRow);
    const r = await run(root, T, { market: 'NJ', type: 'rental', address: '88 Rent Rd', property_id: 'p1' });
    check('a pitch whose card asked Rental gets the rental path (the request\'s type, not the deal\'s kind)', [r.req.status, r.req.result.path], ['done', NJRENT + '/88 Rent Rd']);
    const p = T.properties[0], ch = T.changes[0];
    check('the deal is linked with a versioned update', [p.drive_folder, p.folder_state, p.version, r.db.calls.filter(c => c[0] === 'update' && c[1] === 'properties').map(c => c[3])], [NJRENT + '/88 Rent Rd', 'linked', 4, [{ version: 3 }]]);
    check('its changes row: the owner key, the field, old and new, source Helper, no run_id', [ch.property_id, ch.field, ch.old_value, ch.new_value, ch.source, 'run_id' in ch, !!ch.at], ['p1', 'drive_folder', null, NJRENT + '/88 Rent Rd', 'Helper', false, true]);
    check('a deal\'s request leaves the place count unchanged', [T.places.length, r.req.result.place_id], [1, 'pl1']);
  }
  {
    // a deal labelled Rental whose card asks Sale still gets its town
    const root = drive([NJR + '/Colts Neck/1 Seed Ln']), T = baseTables();
    T.properties.push(NJdeal({ label: '77 Town Rd (Rental)', kind: 'rental', core: { address: '77 Town Rd' } })); T.places.push(placeRow);
    const r = await run(root, T, { market: 'NJ', type: 'resale', address: '77 Town Rd', property_id: 'p1' });
    check('a rental-labelled deal whose card asks Sale still gets its town from City/Hood', [r.req.status, r.req.result && r.req.result.path], ['done', NJR + '/Colts Neck/77 Town Rd']);
  }
  {
    // the label wins over a core.address that differs
    const root = drive(), T = baseTables();
    T.properties.push(NJdeal({ market: 'FL', label: '9 Palm Way - 2B', core: { address: '9 Other Way' }, asana: null })); T.places.push(Object.assign({}, placeRow, { market: 'FL' }));
    const r = await run(root, T, { market: 'FL', address: '9 Other Way', property_id: 'p1' });
    check('the folder follows the deal\'s label, not the request\'s address column', [r.req.status, r.req.result && r.req.result.path], ['done', FLR + '/9 Palm Way - 2B']);
  }
  {
    const root = drive(), T = baseTables(), before = tree(root);
    T.properties.push(NJdeal({ market: 'FL', drive_folder: 'GVC - Florida/Resale/Old', folder_state: 'linked', core: { address: '88 Rent Rd' } }));
    const r = await run(root, T, { market: 'FL', address: '88 Rent Rd', property_id: 'p1' });
    check('a deal that already has a folder linked: nothing is made', [r.req.status, r.req.message, newOnes(before, tree(root))], ['failed', 'This job already has a folder linked. Nothing was made.', []]);
  }
  {
    const root = drive(), T = baseTables();
    T.properties.push(NJdeal({ market: 'FL', drive_folder: 'GVC - Florida/Resale/Old', folder_state: 'broken', label: '9 Palm Way' }));
    const r = await run(root, T, { market: 'FL', address: '9 Palm Way', property_id: 'p1' });
    check('a broken deal is linked to the new folder', [r.req.status, T.properties[0].drive_folder, T.properties[0].folder_state, T.changes[0].old_value], ['done', FLR + '/9 Palm Way', 'linked', 'GVC - Florida/Resale/Old']);
  }
  {
    const root = drive(), T = baseTables(), before = tree(root);
    T.properties.push(NJdeal({ market: 'FL', dev_project_id: 'dev1' }));
    const a = await run(root, T, { market: 'FL', address: '88 Rent Rd', property_id: 'p1' });
    T.properties[0].dev_project_id = null; T.places.push(Object.assign({}, placeRow, { market: 'FL', dev_project_id: 'dev9' }));
    const b = await run(root, T, { market: 'FL', address: '88 Rent Rd', property_id: 'p1' });
    T.places.length = 0; T.places.push({ id: 'pl2', address: '1 Tower Dr', key: require('../helper/place-store.js').keyOfCore({ address: '1 Tower Dr', unit: '2A' }, 'FL'), town: null, market: 'FL', dev_project_id: 'dev9' });
    const c = await run(root, T, { market: 'FL', address: '1 Tower Dr', unit: '2A' });
    check('a development\'s house, a deal on a development place and a no-deal place on a development all stop', [a.req.message, b.req.message, c.req.message, newOnes(before, tree(root))],
      Array(3).fill('Developments and their houses are made by hand.').concat([[]]));
  }
  {
    // a conflict on the deal link re-reads and retries once, then fails plainly
    const root = drive(), T = baseTables();
    T.properties.push(NJdeal({ market: 'FL', label: '9 Palm Way' })); T.places.push(Object.assign({}, placeRow, { market: 'FL' }));
    const r = await run(root, T, { market: 'FL', address: '9 Palm Way', property_id: 'p1' }, { db: { conflicts: 1 } });
    check('one ConflictError on the deal link: re-read, retried once, linked', [r.req.status, T.properties[0].folder_state, T.changes.length], ['done', 'linked', 1]);
    const root2 = drive(), T2 = baseTables();
    T2.properties.push(NJdeal({ market: 'FL', label: '9 Palm Way' })); T2.places.push(Object.assign({}, placeRow, { market: 'FL' }));
    const r2 = await run(root2, T2, { market: 'FL', address: '9 Palm Way', property_id: 'p1' }, { db: { conflicts: 2 } });
    check('two in a row fail plainly, with the folder named and no changes row', [r2.req.status, /wasn't linked/.test(r2.req.message || ''), T2.changes.length], ['failed', true, 0]);
  }
  {
    // the Drive link wait ends with done and no link
    const root = drive(), T = baseTables();
    const r = await run(root, T, { market: 'FL', address: '4 Slow Dr' }, { noLink: true });
    check('no Drive id in time: done, with the path and no link', [r.req.status, r.req.result.path, r.req.result.url], ['done', FLR + '/4 Slow Dr', null]);
  }

  /* ---------- the Asana switch (folder-asana.json) ---------- */
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-sw-')), sw = path.join(dir, 'folder-asana.json');
    const put = j => fs.writeFileSync(sw, JSON.stringify(j));
    const dealT = () => { const T = baseTables(); T.properties.push(NJdeal({ market: 'FL', label: '9 Palm Way', asana_gid: 'g1' })); T.places.push(Object.assign({}, placeRow, { market: 'FL' })); return T; };
    const cases = [
      ['on:false, only:[]', { on: false, only: [], tick: false }, false],
      ['on:true', { on: true, only: [], tick: false }, true],
      ['on:false, only:[another gid]', { on: false, only: ['g9'], tick: false }, false],
      ['on:false, only:[this gid]', { on: false, only: ['g1'], tick: false }, true]
    ];
    for (const [what, j, runs] of cases) {
      put(j);
      const T = dealT(), r = await run(drive(), T, { market: 'FL', address: '9 Palm Way', property_id: 'p1' }, { switchFile: sw });
      check('switch ' + what + ': the Asana step ' + (runs ? 'runs' : 'never runs'), [r.req.status, r.steps.length], ['done', runs ? 1 : 0]);
      if (runs) check('switch ' + what + ': it is given the task, the link and tick:false', [r.steps[0].taskGid, /^https/.test(r.steps[0].url), r.steps[0].tick], ['g1', true, false]);
      if (!runs) check('switch ' + what + ': the result has no Asana note', r.req.result.asana, null);
    }
    put({ on: false, only: ['g1'], tick: true });
    const t1 = await run(drive(), dealT(), { market: 'FL', address: '9 Palm Way', property_id: 'p1' }, { switchFile: sw });
    check('tick:true with this gid in only: the step is told it may tick', t1.steps[0].tick, true);
    put({ on: true, only: [], tick: false });
    const t2 = await run(drive(), dealT(), { market: 'FL', address: '9 Palm Way', property_id: 'p1' }, { switchFile: sw });
    check('tick:false with on:true: never ticks', t2.steps[0].tick, false);
    // the file is re-read on each request
    const root = drive(), T = dealT(), mk2 = maker(root, T, { switchFile: sw });
    put({ on: false, only: [], tick: false });
    request(T, { market: 'FL', address: '9 Palm Way', property_id: 'p1' });
    await mk2.m.runOne();
    const first = mk2.steps.length;
    T.properties[0].drive_folder = null; T.properties[0].folder_state = 'unlinked';
    put({ on: true, only: [], tick: false });
    request(T, { market: 'FL', address: '9 Palm Way', property_id: 'p1' });
    await mk2.m.runOne();
    check('the switch file is re-read on each request (off, then on)', [first, mk2.steps.length], [0, 1]);
    check('a missing or unreadable folder-asana.json means off', [readSwitch(path.join(dir, 'nope.json')), (fs.writeFileSync(path.join(dir, 'bad.json'), '{oops'), readSwitch(path.join(dir, 'bad.json')))], [{ on: false, only: [], tick: false }, { on: false, only: [], tick: false }]);
    // a step that left the subtask open: the result carries it; a request with no deal writes nothing to Asana
    put({ on: true, only: [], tick: false });
    const open = await run(drive(), dealT(), { market: 'FL', address: '9 Palm Way', property_id: 'p1' }, { switchFile: sw, step: { wrote: true, ticked: false, stepOpen: true, notes: ['x'] } });
    check('a step that left the subtask open: the result says so', open.req.result.asana.stepOpen, true);
    const nodeal = await run(drive(), baseTables(), { market: 'FL', address: '12 Plain Ln' }, { switchFile: sw });
    check('a request with no deal writes nothing to Asana', [nodeal.steps.length, nodeal.req.status, nodeal.req.result && nodeal.req.result.asana], [0, 'done', null]);
    check('the maker names no Asana verb', /asana\.com|'(PUT|POST)'|\/stories/.test(fs.readFileSync(path.join(__dirname, '..', 'helper', 'folder-make.js'), 'utf8')), false);
  }

  /* ---------- a request to start a listing (0044, R6 part 1): a folder only, no step, Asana never ---------- */
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-fstart-')), sw = path.join(dir, 'folder-asana.json');
    fs.writeFileSync(sw, JSON.stringify({ on: true, only: [], tick: true }));
    fs.writeFileSync(path.join(dir, 'start-listing.json'), JSON.stringify({ on: true, markets: ['NYC', 'NJ', 'FL'] }));   // a file nothing here reads
    const root = drive(), T = baseTables(), before = tree(root);
    const r = await run(root, T, { market: 'NYC', address: '1 Test St', unit: '4A', start_listing: true, point_person: 'some-agent', step: null, task_gid: null, listing_id: null }, { switchFile: sw });
    const plain = await run(drive(), baseTables(), { market: 'NYC', address: '1 Test St', unit: '4A' }, { switchFile: sw });
    check('a start_listing request makes the folder and its starter folders, exactly as a folder-only one does', [r.req.status, newOnes(before, tree(root)), r.req.result.path, r.req.message],
      ['done', [NYB + '/1 Test St/', NYB + '/1 Test St/4A/'].concat(STARTER.map(x => NYB + '/1 Test St/4A/' + x)).sort(), plain.req.result.path, plain.req.message]);
    check('a start_listing request: no step, task or listing is ever set, in the row or in any write', [[r.req.step, r.req.task_gid, r.req.listing_id],
      r.db.calls.filter(c => c[0] === 'update' && ['step', 'task_gid', 'listing_id', 'start_listing', 'point_person'].some(k => k in c[2])).length], [[null, null, null], 0]);
    const shape = w => w.db.calls.map(c => [c[0], c[1], Object.keys(c[0] === 'update' ? c[2] : [].concat(c[2])[0]).sort()]);
    check('a start_listing request: its writes are the same as a folder-only request\'s (the claim, the place, the done mark)', shape(r), shape(plain));
    check('a start_listing request: Asana is never called, even with the folder switch on, and no properties row is made', [r.steps.length, T.properties.length], [0, 0]);
    check('a start_listing request: the log says a listing was asked for, and a folder-only one does not', [r.logs.filter(x => /a listing was asked for/.test(x)).length, plain.logs.filter(x => /listing/.test(x)).length], [1, 0]);
    const src = fs.readFileSync(path.join(__dirname, '..', 'helper', 'folder-make.js'), 'utf8'), code = src.slice(src.indexOf("'use strict'"));
    check('the maker reads no start-listing switch file and sets no step (part 2\'s work)', [/start-listing|startSwitch/.test(code), /\bstep\s*:|task_gid|listing_id/.test(code)], [false, false]);
  }

  /* ---------- the queue, recover, a missing table, an old market ---------- */
  {
    const T = baseTables();
    T.folder_requests.push({ id: 'stuck', status: 'working', started_at: 'x', asked_at: '2026-12-11T09:00:00Z' });
    const w = maker(drive(), T);
    await w.m.recover();
    check('recover() puts a stuck working request back to waiting', [T.folder_requests[0].status, T.folder_requests[0].started_at], ['waiting', null]);
    const q = baseTables(), w2 = maker(drive(), q, { db: { missing: true } });
    const out = await w2.m.runAll(); await w2.m.recover();
    check('a 404 on folder_requests (before the migration) is quiet', [out, w2.logs], [[], []]);
    const root = drive(), T3 = baseTables();
    const old = { get: c => { const m = MK.get(c); return m && Object.assign({}, m, { needsTownFolder: undefined }); } };
    const r = await run(root, T3, { market: 'FL', address: '3 Old Shape St' }, { markets: old });
    check('an old-shape market (no folder flags) makes nothing', [r.req.status, /isn't known/.test(r.req.message || '')], ['failed', true]);
    // only the oldest waiting is taken, and a second runs after it
    const T4 = baseTables(), root4 = drive();
    request(T4, { market: 'FL', address: '1 First Dr' }); request(T4, { market: 'FL', address: '2 Second Dr' });
    const w4 = maker(root4, T4); guard.on = true; const all = await w4.m.runAll(); guard.on = false;
    check('runAll works through the waiting ones, oldest first', all.map(x => x.path), [FLR + '/1 First Dr', FLR + '/2 Second Dr']);
    /* a status write that throws: the done write is tried twice and a made folder is never called failed; the failed write is tried twice */
    {
      const flaky = (db, status, times) => { const inner = db.update; let n = 0; db.update = async function (t, m, patch) { if (patch.status === status && n++ < times) throw new Error('database away'); return inner.apply(this, arguments); }; return () => n; };
      const rootD = drive(), TD = baseTables(); const reqD = request(TD, { market: 'FL', address: '5 Once Dr' });
      const wD = maker(rootD, TD); const nD = flaky(wD.db, 'done', 1);
      const outD = await wD.m.runOne();
      check('the done write that throws once is tried again, the request ends done', [TD.folder_requests[0].status, outD.done, nD(), wD.db.calls.some(c => c[2] && c[2].status === 'failed')], ['done', reqD.id, 2, false]);
      const rootE = drive(), TE = baseTables(); request(TE, { market: 'FL', address: '6 Twice Dr' });
      const wE = maker(rootE, TE); flaky(wE.db, 'done', 2);
      const outE = await wE.m.runOne();
      check('the done write that throws twice: the folder exists, so the request is NOT marked failed, and the log says so',
        [TE.folder_requests[0].status, !!outE.failed, wE.db.calls.some(c => c[2] && c[2].status === 'failed'), tree(rootE).indexOf(FLR + '/6 Twice Dr/') !== -1, wE.logs.some(l => /exists, but its done mark/.test(l))], ['working', false, false, true, true]);
      const rootF = drive(), TF = baseTables(); request(TF, { market: 'FL', address: '7 Bad Dr', type: 'sale' });
      const wF = maker(rootF, TF); const nF = flaky(wF.db, 'failed', 1);
      await wF.m.runOne();
      check('the failed write that throws once is tried again', [TF.folder_requests[0].status, nF()], ['failed', 2]);
    }
    /* runAll takes back a request left working for more than 10 minutes (a helper that stopped mid-way), and leaves a fresh one alone */
    {
      const T5 = baseTables(), root5 = drive(), t0 = new Date('2026-12-12T12:00:00Z');
      T5.folder_requests.push({ id: 'old', status: 'working', started_at: '2026-12-12T11:40:00Z', asked_at: '2026-12-12T11:39:00Z', market: 'FL', type: 'resale', address: '8 Late Dr', unit: null, town: null, property_id: null });
      T5.folder_requests.push({ id: 'fresh', status: 'working', started_at: '2026-12-12T11:55:00Z', asked_at: '2026-12-12T11:54:00Z', market: 'FL', type: 'resale', address: '9 Busy Dr', unit: null, town: null, property_id: null });
      const w5 = maker(root5, T5, { now: () => t0 });
      guard.on = true; const r5 = await w5.m.runAll(); guard.on = false;
      check('runAll reclaims a request working for over 10 minutes and leaves a recent one', [r5.map(x => x.done), T5.folder_requests.map(r => r.status)], [['old'], ['done', 'working']]);
    }
    check('no rename, remove or move ever ran, in any test', forbidden, []);
  }

  /* ---------- folder-where.js and folder-request.js ---------- */
  {
    const root = drive([NJR + '/Colts Neck/19 Colt\'s Gait Ln', NYB + '/100 Example St/4A']), D = FW.driveLister(root);
    const ex = await FW.existingFolders(D, { market: 'NJ', core: { address: '19 Colts Gait Ln' } });
    check('existingFolders: an apostrophe difference is found by the second look', ex.hits, [NJR + '/Colts Neck/19 Colt\'s Gait Ln']);
    const ny = await FW.existingFolders(D, { market: 'NYC', core: { address: '100 Example St', unit: '5B' } });
    check('existingFolders: an existing NYC building doesn\'t count for a new unit', ny.hits, []);
    check('resolveCI matches case-blind and returns the real spelling', [await FW.resolveCI(D, NJR, ['colts neck', '19 colt\'s gait ln']), await FW.resolveCI(D, NJR, ['Brielle'])], [NJR + '/Colts Neck/19 Colt\'s Gait Ln', null]);
    check('folder-request: the same tidying everywhere (who may ask is who-sees.js, tested by test-who-sees.js)', [FR.rowOf({ market: 'NYC', type: 'rental', address: '  1  Main   St ', unit: ' 4A ', town: '' })],
      [{ market: 'NYC', type: 'rental', address: '1 Main St', unit: '4A', town: null }]);
    const base44 = { market: 'NYC', type: 'resale', address: '1 Test St', unit: null, town: null };
    check('folder-request: a listing ask carries start_listing and its point person; without a point person, without the flag, or for a deal that exists, the row is the one it always was',
      [FR.rowOf({ market: 'NYC', address: '1 Test St', startListing: true, pointPerson: ' some-agent ' }), FR.rowOf({ market: 'NYC', address: '1 Test St', startListing: true }), FR.rowOf({ market: 'NYC', address: '1 Test St', pointPerson: 'some-agent' }),
        FR.rowOf({ market: 'NYC', address: '1 Test St', startListing: 'yes', pointPerson: 'some-agent' }), FR.rowOf({ market: 'NYC', address: '1 Test St', startListing: true, pointPerson: 'some-agent', propertyId: 'p1' })],
      [Object.assign({}, base44, { start_listing: true, point_person: 'some-agent' }), base44, base44, base44, Object.assign({}, base44, { property_id: 'p1' })]);
    const stages25 = (/properties_stage_check check \(stage in\s*\(([^)]*)\)/.exec(fs.readFileSync(path.join(__dirname, '..', 'supabase', 'migrations', '0025_places.sql'), 'utf8')) || ['', ''])[1].split(',').map(x => x.trim().replace(/'/g, ''));
    check('folder-request: the open and the over stages are, together, exactly the stages the database allows (0025), and the over ones are the workspace\'s archived ones',
      [FR.LIVE_STAGES.concat(FR.CLOSED_STAGES).sort(), FR.LIVE_STAGES.filter(s => FR.CLOSED_STAGES.indexOf(s) !== -1), FR.CLOSED_STAGES], [stages25.slice().sort(), [], ['Sold', 'Rented', 'Off market', 'Archived']]);
    const sw44 = (d, mins) => FR.startMarkets({ kind: 'start-listing', ok: true, detail: d, checked_at: new Date(Date.now() - (mins || 0) * 60000).toISOString() });
    check('folder-request: the switch row names its markets; a stale, odd or unknown one is none', [sw44('on:NYC'), sw44('on:NJ,NYC'), sw44('on:NYC', 16), sw44('on'), sw44('off'), sw44('on:CT'), sw44('on:nyc'), FR.startMarkets(null), FR.startMarkets({ ok: true, detail: 'on:NYC' })],
      [['NYC'], ['NYC', 'NJ'], [], [], [], [], [], [], []]);
    const st44 = (step, status) => FR.stepStates({ step: step || null, status }).join(' ');
    check('folder-request: a listing ask\'s three lines follow its step and status',
      [st44(null, 'waiting'), st44(null, 'working'), st44('folder', 'working'), st44('sending', 'working'), st44('task', 'working'), st44('listing', 'done'), st44(null, 'failed'), st44('sending', 'failed'), st44('task', 'failed'), st44(null, 'done')],
      ['doing wait wait', 'doing wait wait', 'done doing wait', 'done doing wait', 'done done doing', 'done done done', 'failed wait wait', 'done failed wait', 'done done failed', 'done wait wait']);
  }

  /* ---------- load order: neither file needs the other first ---------- */
  {
    const run1 = src => cp.spawnSync(process.execPath, ['-e', src], { cwd: path.join(__dirname, '..'), encoding: 'utf8' });
    const probe = "const w=require('./helper/folder-where.js');console.log([typeof w.existingFolders,typeof w.wouldGoFor,typeof w.driveLister,typeof require('./helper/scan.js').driveLister].join())";
    const a = run1("require('./helper/scan.js');" + probe), b = run1("require('./helper/folder-make.js');" + probe);
    check('scan.js loaded first: the shared reads are functions', a.stdout.trim(), 'function,function,function,function');
    check('folder-make.js loaded first: the same', b.stdout.trim(), 'function,function,function,function');
    check('folder-make.js never pulls in scan.js or the AI', cp.spawnSync(process.execPath, ['-e', "require('./helper/folder-make.js');console.log(Object.keys(require.cache).some(k=>/helper[\\\\/](scan|folder-ai)\\.js$/.test(k)))"], { cwd: path.join(__dirname, '..'), encoding: 'utf8' }).stdout.trim(), 'false');
  }

  if (failures.length) { console.log(pass + ' passed, ' + failures.length + ' failed\n'); failures.forEach(f => console.log('  FAIL ' + f)); process.exit(1); }
  console.log(pass + ' passed');
})().catch(e => { console.log('  FAIL ' + (e.stack || e)); process.exit(1); });
