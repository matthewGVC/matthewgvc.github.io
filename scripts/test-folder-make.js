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
  fs[k] = function () {
    // the one file a listing's creator may write is its daily count, in a folder a test made for it
    const ok = k === 'writeFileSync' && guard.allowWrite && String(arguments[0]).indexOf(guard.allowWrite) === 0;
    if (guard.on && !ok) forbidden.push(k + ' ' + String(arguments[0]));
    return orig.apply(this, arguments);
  };
});
const guard = { on: false, allowWrite: null };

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
    ready: () => true, conflicts: o.conflicts || 0, calls: [], reads: [], readRows: [],
    async select(table, m, cols, opts) {
      if (o.missing && table === 'folder_requests') throw Object.assign(new Error('GET /rest/v1/' + table + ' failed (404)'), { status: 404 });
      if (!T[table]) T[table] = [];
      let rows = T[table].filter(r => match(r, m));
      // a `where` line 'core->>address=ilike.1 %' (the real client turns the % into a *): the column's value starts as the pattern says
      ((opts && opts.where) || []).forEach(w => {
        const x = /^([^=]+)=ilike\.(.*)$/.exec(w); if (!x) return;
        const col = x[1] === 'core->>address' ? 'address' : x[1], re = new RegExp('^' + x[2].replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*') + '$', 'i');
        rows = rows.filter(r => re.test(String(r[col] == null ? '' : r[col])));
      });
      const od = opts && opts.order && /^(\w+)\.(asc|desc)$/.exec(opts.order);
      if (od) rows = rows.slice().sort((a, b) => (a[od[1]] < b[od[1]] ? -1 : a[od[1]] > b[od[1]] ? 1 : 0) * (od[2] === 'asc' ? 1 : -1));
      if (opts && opts.limit) rows = rows.slice(0, opts.limit);
      db.reads.push([table, m, cols, opts]); db.readRows.push([table, rows.map(r => r.id || r.gid)]);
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
    call: o.callFn || (() => (o.noCall ? null : (() => { throw new Error('the fake call must not be used directly'); }))),
    writeFolderStep: o.realStep ? require('../helper/asana-write.js').writeFolderStep : async (call, a) => { steps.push(a); return o.step || { wrote: true, ticked: false, stepOpen: true, notes: [] }; },
    listing: o.listing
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

  /* ---------- a request to start a listing (0044, R6): switch off or a market it does not name, a folder only; on, the six steps ---------- */
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-fstart-')), sw = path.join(dir, 'folder-asana.json');
    fs.writeFileSync(sw, JSON.stringify({ on: true, only: [], tick: true }));
    fs.writeFileSync(path.join(dir, 'start-listing.json'), JSON.stringify({ on: true, markets: ['NYC', 'NJ', 'FL'] }));   // a file this maker is never handed (no `listing`)
    const root = drive(), T = baseTables(), before = tree(root);
    const r = await run(root, T, { market: 'NYC', address: '1 Test St', unit: '4A', start_listing: true, point_person: 'some-agent', step: null, task_gid: null, listing_id: null }, { switchFile: sw });
    const plain = await run(drive(), baseTables(), { market: 'NYC', address: '1 Test St', unit: '4A' }, { switchFile: sw });
    check('switch off (no listing hook): a start_listing request makes the folder and its starter folders, exactly as a folder-only one does', [r.req.status, newOnes(before, tree(root)), r.req.result.path, r.req.message],
      ['done', [NYB + '/1 Test St/', NYB + '/1 Test St/4A/'].concat(STARTER.map(x => NYB + '/1 Test St/4A/' + x)).sort(), plain.req.result.path, plain.req.message]);
    check('switch off: no step, task or listing is ever set, in the row or in any write', [[r.req.step, r.req.task_gid, r.req.listing_id],
      r.db.calls.filter(c => c[0] === 'update' && ['step', 'task_gid', 'listing_id', 'start_listing', 'point_person'].some(k => k in c[2])).length], [[null, null, null], 0]);
    const shape = w => w.db.calls.map(c => [c[0], c[1], Object.keys(c[0] === 'update' ? c[2] : [].concat(c[2])[0]).sort()]);
    check('switch off: its writes are the same as a folder-only request\'s (the claim, the place, the done mark)', shape(r), shape(plain));
    check('switch off: Asana is never called, even with the folder switch on, and no properties row is made', [r.steps.length, T.properties.length], [0, 0]);
    check('switch off: the log says a listing was asked for and not started, and a folder-only one says nothing of listings', [r.logs.filter(x => /a listing was asked for, and was not started/.test(x)).length, plain.logs.filter(x => /listing/.test(x)).length], [1, 0]);
  }
  {
    const AW = require('../helper/asana-write.js'), ROSTER = require('../helper/roster.js');
    const PERSON = ROSTER.rosterInitials().JG, S = AW.START_SAY, PPF = '🧑‍💼 Point Person', DF = '🛜 Google Drive Link';
    const opts = (id, names) => names.map((n, i) => ({ gid: id + i, name: n, enabled: true }));
    const FIELDS = () => [
      { gid: 'fS', name: 'Listing Status', resource_subtype: 'enum', enum_options: opts('s', ['Active', 'In Prep to List']) },
      { gid: 'fD', name: 'Deal Side', resource_subtype: 'enum', enum_options: opts('d', ['List Side', 'Direct', 'Buy Side', 'Landlord']) },
      { gid: 'fR', name: 'Sale/Rent', resource_subtype: 'enum', enum_options: opts('r', ['For Sale', 'For Rent']) },
      { gid: 'fT', name: '📍 State', resource_subtype: 'enum', enum_options: opts('t', ['New York', 'New Jersey', 'Florida']) },
      { gid: 'fC', name: '📍 City/Hood', resource_subtype: 'enum', enum_options: opts('c', ['Red Bank']) },
      { gid: 'fL', name: DF, resource_subtype: 'text' }, { gid: 'fP', name: PPF, resource_subtype: 'text' }];
    /* a made-up Asana: a task read gives the Drive Link field blank; unknown gids are gone (404); a post makes the next task */
    const asanaFake = o => {
      o = o || {}; const calls = [], tasks = Object.assign({}, o.tasks || {}); let seq = 0;
      const call = async (method, p, body) => {
        calls.push([method, p.split('?')[0], body || null]);
        if (/custom_field_settings/.test(p)) return FIELDS().map(f => ({ custom_field: f }));
        if (/\/sections/.test(p)) return [{ gid: 'sec1', name: '🟡 In Prep to List' }];
        if (method === 'POST') { if (o.post) return o.post(body); const g = 'g-new' + (seq ? seq : ''); seq++; tasks[g] = { gid: g, custom_fields: [{ gid: 'fL', name: DF, resource_subtype: 'text', text_value: null }] }; return { gid: g }; }
        if (method === 'PUT') return {};
        if (/\/subtasks/.test(p)) return [];
        const t = /^\/tasks\/([^/?]+)/.exec(p);
        if (t) { if (!(t[1] in tasks)) throw Object.assign(new Error('The Asana task is gone'), { status: 404 }); return tasks[t[1]]; }
        return {};
      };
      return { call, calls, posts: () => calls.filter(c => c[0] === 'POST'), taskReads: () => calls.filter(c => c[0] === 'GET' && /^\/tasks\/[^/]+$/.test(c[1])), puts: () => calls.filter(c => c[0] === 'PUT') };
    };
    const countFile = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-fcount-')), 'start-listing-count.json');
    guard.allowWrite = path.join(os.tmpdir(), 'gvc-fcount-');   // the one file a listing's creator may write: its daily count
    /* the sync, made up: it makes the listing row for the task, in the place the folder step recorded (what the real one does: test-asana-sync.js) */
    const syncMakes = (T, x) => {
      x = x || {};
      const f = async (gid, market) => {
        f.calls.push([gid, market]);
        if (!x.nothing && !x.unlinked) T.properties.push({ id: 'new-' + gid, asana_gid: gid, market, side: 'list', stage: 'Prep', kind: 'sale', place_id: (T.places[T.places.length - 1] || {}).id || null, drive_folder: x.folder || null, folder_state: 'unlinked', version: 1, core: { address: '1 Test St' } });
        if (x.throws) throw new Error('sync broke');
        if (x.notOk) return { ok: false };
        return x.unlinked ? { ok: true, unlinked: [{ gid, why: x.unlinked }] } : { ok: true, unlinked: [] };
      };
      f.calls = []; return f;
    };
    const L = (T, fake, x) => Object.assign({ switch: () => ({ on: true, markets: ['NYC', 'NJ', 'FL'] }), project: m => 'PRJ-' + m, call: () => fake.call, sync: syncMakes(T, x && x.sync), countFile: countFile(), dailyCap: 10,
      initials: ROSTER.rosterInitials(), roster: ROSTER.roster(), slotMs: 40, syncMs: 40 }, (x && x.listing) || {});
    const REQ = x => Object.assign({ market: 'NYC', address: '1 Test St', unit: '4A', start_listing: true, point_person: PERSON, step: null, task_gid: null, listing_id: null }, x || {});
    const tables = () => { const T = baseTables(); T.asana_tasks = []; return T; };
    const MAKER = (root, T, fake, x) => { const l = L(T, fake, x), w = maker(root, T, Object.assign({ listing: l, callFn: () => fake.call, realStep: true }, (x && x.maker) || {})); w.sync = l.sync; return w; };
    const go = async (reqRow, T, fake, x, rootArg) => {
      const root = rootArg || drive(), w = MAKER(root, T, fake, x), req = request(T, reqRow);
      guard.on = true; const out = await w.m.runOne(); guard.on = false;
      return Object.assign({ out, root, req: T.folder_requests.find(q => q.id === req.id) }, w);
    };
    const NYSTAR = (b, u) => [NYB + '/' + b + '/', NYB + '/' + b + '/' + u + '/'].concat(STARTER.map(x => NYB + '/' + b + '/' + u + '/' + x)).sort();
    const SYSNEW = () => new Date().toISOString();

    // ---- the whole way: the three lines, the step after each write, one task, the listing, the folder, done
    {
      const T = tables(), fake = asanaFake(), root = drive(), before = tree(root);
      const w = MAKER(root, T, fake); const rq = request(T, REQ());
      const seen = []; const upd = w.db.update; w.db.update = async function (t, m, patch) { if (t === 'folder_requests' && ('step' in patch || 'task_gid' in patch)) seen.push([patch.step, patch.task_gid || null, !!patch.result]); return upd.apply(this, arguments); };
      guard.on = true; const out = await w.m.runOne(); guard.on = false;
      const q = T.folder_requests.find(x => x.id === rq.id), prop = T.properties[0];
      check('listing: one request, one task, one listing: done, with the listing, the step, the folder\'s path and link and the place', [out.done === rq.id, q.status, q.step, q.listing_id === prop.id, q.task_gid, q.result.path, /^https:\/\/drive/.test(q.result.url), q.result.place_id === T.places[0].id, q.finished_at !== null, q.message],
        [true, 'done', 'listing', true, 'g-new', NYB + '/1 Test St/4A', true, true, true, null]);
      check('listing: the steps are written in order: the folder, then sending BEFORE the post, then the task with its gid, then the listing with the done mark', seen, [['folder', null, true], ['sending', null, false], ['task', 'g-new', false], ['listing', null, true]]);
      check('listing: the folder and its starter folders are made, and nothing else', newOnes(before, tree(root)), NYSTAR('1 Test St', '4A'));
      check('listing: exactly one post, and nothing is edited afterwards (the Drive link fill is off here: the folder switch is off)', [fake.posts().length, fake.puts().length], [1, 0]);
      check('listing: the sync is asked for that one task, in its market, once', w.sync.calls, [['g-new', 'NYC']]);
      check('listing: step 5 links the folder to the new listing\'s row, with a change line', [prop.drive_folder, prop.folder_state, T.changes.filter(c => c.property_id === prop.id).map(c => [c.field, c.new_value])], [NYB + '/1 Test St/4A', 'linked', [['drive_folder', NYB + '/1 Test St/4A']]]);
      check('listing: no property_id is ever put on the request, and no rename, remove or move ran', [q.property_id, forbidden], [null, []]);
    }
    // ---- with the folder switch on, the Drive link goes in the create call and is not filled again
    {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-fsw-')), swf = path.join(dir, 'folder-asana.json');
      fs.writeFileSync(swf, JSON.stringify({ on: true, only: [], tick: true }));
      const T = tables(), fake = asanaFake(), r = await go(REQ(), T, fake, { maker: { switchFile: swf } });
      check('listing: folder-asana on: the link is in the create call and is not filled again, and nothing is ticked', [r.req.status, fake.posts()[0][2].data.custom_fields.fL === r.req.result.url, fake.puts().length], ['done', true, 0]);
      const T2 = tables(), f2 = asanaFake(), r2 = await go(REQ(), T2, f2, { maker: { switchFile: swf, noLink: true } });
      check('listing: no link ready at the post: the create call has none and there is nothing to fill afterwards', [r2.req.status, f2.posts()[0][2].data.custom_fields.fL, f2.puts().length], ['done', undefined, 0]);
    }
    // ---- a request put back by hand with its task
    {
      const T = tables(), fake = asanaFake({ tasks: { gx: { gid: 'gx', custom_fields: [] } } });
      const r = await go(REQ({ task_gid: 'gx', step: 'task', result: { partial: true, path: NYB + '/1 Test St/4A', url: 'https://u' } }), T, fake);
      check('resume: a row put back with its task reads the task, makes the folder and the listing, and never posts', [r.req.status, r.req.step, fake.posts().length, fake.taskReads().map(c => c[1]), r.req.listing_id], ['done', 'listing', 0, ['/tasks/gx'], 'new-gx']);
    }
    // ---- an earlier request's task is adopted while no listing holds it, and not after
    {
      const prior = x => Object.assign({ id: 'old1', market: 'NYC', address: '1 Test St', unit: '4A', type: 'resale', status: 'failed', step: 'task', task_gid: 'gold', start_listing: true, asked_at: '2026-12-10T10:00:00Z' }, x || {});
      const T = tables(), fake = asanaFake({ tasks: { gold: { gid: 'gold', custom_fields: [] } } }); T.folder_requests.push(prior());
      const r = await go(REQ(), T, fake);
      check('adopt: an earlier request\'s task is taken (never a second one): the task is saved on this row, then folder, sync, link, done', [r.req.status, r.req.task_gid, fake.posts().length, r.req.listing_id], ['done', 'gold', 0, 'new-gold']);
      const T2 = tables(), f2 = asanaFake({ tasks: { gold: { gid: 'gold', custom_fields: [] } } }); T2.folder_requests.push(prior({ status: 'done', step: 'listing' }));
      T2.properties.push({ id: 'oldp', market: 'NYC', asana_gid: 'gold', place_id: 'pl-old', side: 'list', stage: 'Sold', kind: 'sale', address: '1 Test St', unit: '4A', city: null, drive_folder: null });
      const r2 = await go(REQ(), T2, f2);
      check('adopt: once a listing holds that task the earlier request is finished business: a new task is made', [r2.req.status, r2.req.task_gid, f2.posts().length], ['done', 'g-new', 1]);
      const T3 = tables(), f3 = asanaFake(); T3.folder_requests.push(prior({ task_gid: 'deleted-by-hand' }));
      const r3 = await go(REQ(), T3, f3);
      check('adopt: an earlier request\'s task deleted by hand is passed over and a new task is made', [r3.req.status, r3.req.task_gid, f3.posts().length], ['done', 'g-new', 1]);
    }
    // ---- the request's own task deleted by hand: it fails and never posts again
    {
      const T = tables(), fake = asanaFake(), r = await go(REQ({ task_gid: 'gone-task', step: 'task' }), T, fake);
      check('own task: deleted in Asana: the request fails in those words, makes no folder, and never posts a second task', [r.req.status, r.req.message, fake.posts().length, tree(r.root).filter(x => /Test St/.test(x))], ['failed', S.deleted, 0, []]);
    }
    // ---- 'sending' with no task: look in Asana first; and three failures in an hour
    {
      const T = tables(), fake = asanaFake(), r = await go(REQ({ step: 'sending' }), T, fake);
      check('sending with no task (the request\'s own row): refused in those words, nothing made, no post', [r.req.status, r.req.message, fake.posts().length, tree(r.root).filter(x => /Test St/.test(x))], ['failed', S.look, 0, []]);
      const T2 = tables(), f2 = asanaFake(); T2.folder_requests.push({ id: 'old2', market: 'NYC', address: '1 Test St', unit: '4A', type: 'resale', status: 'working', step: 'sending', task_gid: null, start_listing: true, asked_at: SYSNEW() });
      const r2 = await go(REQ(), T2, f2);
      check('sending with no task (an earlier request, in the last hour): refused the same way', [r2.req.status, r2.req.message, f2.posts().length], ['failed', S.look, 0]);
      const T3 = tables(), f3 = asanaFake(); for (let i = 0; i < 3; i++) T3.folder_requests.push({ id: 'k' + i, market: 'NYC', address: '1 Test St', unit: '4A', type: 'resale', status: 'failed', step: 'folder', task_gid: null, start_listing: true, asked_at: new Date(Date.now() - (5 + i) * 60000 - 1000).toISOString() });
      const r3 = await go(REQ({ asked_at: SYSNEW() }), T3, f3);
      check('keeps failing: three requests for the place in the last hour refuse the fourth', [r3.req.status, r3.req.message, f3.posts().length], ['failed', S.failing, 0]);
    }
    // ---- three earlier successes are not "keeps failing": the listing exists, and it says so
    {
      const T = tables(), fake = asanaFake(); for (let i = 0; i < 3; i++) T.folder_requests.push({ id: 'd' + i, market: 'NYC', address: '1 Test St', unit: '4A', type: 'resale', status: 'done', step: 'listing', task_gid: 'gd' + i, start_listing: true, asked_at: new Date(Date.now() - (5 + i) * 60000 - 1000).toISOString() });
      T.properties.push({ id: 'live1', market: 'NYC', place_id: 'pl-old', side: 'list', stage: 'Live', kind: 'sale', asana_gid: 'gd0', address: '1 Test St', unit: '4A', city: null, drive_folder: null, driveLink: null });
      const r = await go(REQ({ asked_at: SYSNEW() }), T, fake);
      check('keeps failing: three earlier successes at this address say the listing already exists, not "keeps failing"', [r.req.status, r.req.message, fake.posts().length], ['failed', S.taken, 0]);
    }
    // ---- older records at the address: each of the sync's answers, in its own words, refused before the folder is made
    {
      const row = (id, x) => Object.assign({ id, market: 'NYC', place_id: 'pl-old', side: 'list', stage: 'Sold', kind: 'sale', asana_gid: 'gold-' + id, address: '1 Test St', unit: '4A', city: null, drive_folder: null, driveLink: null }, x || {});
      const cases = [['a live listing at that address (taken)', [row('a', { stage: 'Live' })], S.taken], ['two free old records (a tie)', [row('a', { asana_gid: null, stage: 'Prep' }), row('b', { asana_gid: null, stage: 'Prep' })], S.tie],
        ['one free old record with no task (the sync would attach the new task to it)', [row('a', { asana_gid: null, stage: 'Off market' })], S.old]];
      for (const [what, props, say] of cases) {
        const T = tables(), fake = asanaFake(); props.forEach(p => T.properties.push(p));
        const r = await go(REQ(), T, fake);
        check('refuse: ' + what + ': failed in the sync\'s own words before any folder or task', [r.req.status, r.req.message, fake.posts().length, r.req.step, tree(r.root).filter(x => /Test St/.test(x))], ['failed', say, 0, null, []]);
      }
      const T = tables(), fake = asanaFake(); T.properties.push(row('a', { stage: 'Sold' }));
      check('proceed: every older deal at the address is over (a new deal on the place): the listing is made', [(await go(REQ(), T, fake)).req.status, fake.posts().length], ['done', 1]);
      const T2 = tables(), f2 = asanaFake(); T2.properties.push(row('a', { stage: 'Live', side: 'buy' }));
      check('proceed: our own purchase at the address never stops a listing', (await go(REQ(), T2, f2)).req.status, 'done');
      const T3 = tables(), f3 = asanaFake(); T3.properties.push(row('a', { stage: 'Live', kind: 'rental' }));
      check('proceed: a rental there does not stop a sale', (await go(REQ(), T3, f3)).req.status, 'done');
    }
    // ---- the cache of Asana's tasks: a live task adopted, a closed one stops nothing
    {
      const ct = x => Object.assign({ gid: 'ct1', name: '1 Test St - 4A', section: 'Active', fields: { 'Deal Side': 'List Side', 'Listing Status': 'Active', 'Sale/Rent': 'For Sale' }, modified_at: '2026-12-19T10:00:00Z', property_id: null, ignored: false, kind: 'listing', project_gid: 'PRJ-NYC' }, x || {});
      const T = tables(), fake = asanaFake(); T.asana_tasks.push(ct());
      const r = await go(REQ(), T, fake);
      check('cache: a live task at this address and unit that is no listing yet is adopted (not read again from Asana, not made again)', [r.req.status, r.req.task_gid, fake.posts().length, fake.taskReads().length], ['done', 'ct1', 0, 0]);
      for (const [what, x] of [['a closed-stage task', { fields: { 'Deal Side': 'List Side', 'Listing Status': 'Sold', 'Sale/Rent': 'For Sale' }, section: 'Sold' }], ['a buy-side task', { fields: { 'Deal Side': 'Buy Side', 'Listing Status': 'Active', 'Sale/Rent': 'For Sale' } }],
        ['a rental task for a sale', { name: '1 Test St - 4A (Rental)' }], ['a task another listing already holds', { property_id: 'p9' }], ['a task of another unit', { name: '1 Test St - 9Z' }], ['a task with no sale or rent', { fields: { 'Deal Side': 'List Side', 'Listing Status': 'Active' } }], ['a task in another project', { project_gid: 'PRJ-NJ' }], ['a task marked as a duplicate', { name: '1 Test St - 4A, [Duplicate]' }]]) {
        const T2 = tables(), f2 = asanaFake(); T2.asana_tasks.push(ct(x));
        const r2 = await go(REQ(), T2, f2);
        check('cache: ' + what + ' stops nothing and is not adopted: a new task is made', [r2.req.status, r2.req.task_gid, f2.posts().length], ['done', 'g-new', 1]);
      }
      const T3 = tables(), f3 = asanaFake(); T3.asana_tasks.push(ct({ gid: 'early', modified_at: '2026-12-18T12:00:00Z' }), ct({ gid: 'late', modified_at: '2026-12-19T12:00:00Z' }));
      check('cache: several at the same stage: the newest', (await go(REQ(), T3, f3)).req.task_gid, 'late');
    }
    // ---- the folder: an earlier deal's folder is the folder; a buy-side one is not; a folder already there is kept; a similar one still stops it
    {
      const earlier = x => Object.assign({ id: 'old', market: 'NYC', place_id: null, side: 'list', stage: 'Sold', kind: 'sale', asana_gid: 'gold', address: '1 Test St', unit: '4A', city: null, drive_folder: NYB + '/1 Test St/Earlier', driveLink: null }, x || {});
      const withPlace = async () => { const T = tables(); await run(drive(), T, { market: 'NYC', address: '1 Test St', unit: '4A' }); T.folder_requests.length = 0; return T; };   // a place the workspace knows
      const T = await withPlace(), fake = asanaFake(), root1 = drive([NYB + '/1 Test St/Earlier']), b1 = tree(root1); T.properties.push(earlier({ place_id: T.places[0].id }));
      const r = await go(REQ(), T, fake, null, root1);
      check('folder: an earlier non-buy-side deal at the place with a folder is the folder: nothing made, its path is kept', [r.req.status, r.req.result && r.req.result.path, newOnes(b1, tree(root1)), forbidden.length], ['done', NYB + '/1 Test St/Earlier', [], 0]);
      check('folder: and the new listing is linked to a folder only when it ends with none', [T.properties.find(p => p.id === 'new-g-new').drive_folder], [NYB + '/1 Test St/Earlier']);
      const T2 = await withPlace(), f2 = asanaFake(), root2 = drive(); T2.properties.push(earlier({ place_id: T2.places[0].id, side: 'buy' }));
      const r2 = await go(REQ(), T2, f2, null, root2);
      check('folder: a buy-side deal\'s folder does not count: the folder is made at its own path', [r2.req.status, r2.req.result.path, tree(root2).indexOf(NYB + '/1 Test St/4A/Photos/') !== -1], ['done', NYB + '/1 Test St/4A', true]);
      const T2b = await withPlace(), f2b = asanaFake(); T2b.properties.push(earlier({ place_id: T2b.places[0].id, side: 'buy' }));
      const r2b = await go(REQ(), T2b, f2b, { sync: { folder: null } });
      check('folder: after a buy-side one the new row ends with no folder, so step 5 links it', [r2b.req.status, T2b.properties.find(p => p.id === 'new-g-new').drive_folder], ['done', NYB + '/1 Test St/4A']);
      // an earlier deal's folder that is gone from the drive: no task is made, in plain words
      const T1m = await withPlace(), f1m = asanaFake(), root1m = drive(); T1m.properties.push(earlier({ place_id: T1m.places[0].id }));
      const r1m = await go(REQ(), T1m, f1m, null, root1m);
      check('folder: an earlier deal\'s folder that is not on the drive: failed in plain words and no task is posted', [r1m.req.status, r1m.req.message, f1m.posts().length], ['failed', 'The folder for this address could not be found on the drive. Ask Matt.', 0]);
      const T1n = await withPlace(), f1n = asanaFake(), root1n = drive([NYB + '/1 Test St/Earlier']); T1n.properties.push(earlier({ place_id: T1n.places[0].id }));
      fs.rmSync(path.join(root1n, ...NYB.split('/')), { recursive: true, force: true });
      const r1n = await go(REQ(), T1n, f1n, null, root1n);
      check('folder: the drive itself not there: the same plain words and no task is posted', [r1n.req.status, f1n.posts().length, /could not be found on the drive|isn.t there/.test(r1n.req.message || '')], ['failed', 0, true]);
      // a non-empty folder at the exact path that another row (any side) already owns is not kept; an unowned one is
      const root3o = drive([NYB + '/1 Test St/4A/Photos', 'file:' + NYB + '/1 Test St/4A/Photos/a.jpg']);
      const T3o = tables(), f3o = asanaFake(), b3o = tree(root3o); T3o.properties.push(earlier({ id: 'buy1', side: 'buy', asana_gid: 'gbuy', drive_folder: (NYB + '/1 Test St/4A').toUpperCase().replace(/\//g, '\\') }));
      const r3o = await go(REQ(), T3o, f3o, null, root3o);
      check('folder: a folder at the exact path that a buy-side row already owns is refused ("already a folder here"), nothing made, no task', [r3o.req.status, /already a folder here: /.test(r3o.req.message || ''), newOnes(b3o, tree(root3o)), f3o.posts().length], ['failed', true, [], 0]);
      const root3 = drive([NYB + '/1 Test St/4A/Photos', 'file:' + NYB + '/1 Test St/4A/Photos/a.jpg']);
      const T3 = tables(), f3 = asanaFake(), b3 = tree(root3), r3 = await go(REQ(), T3, f3, null, root3);
      check('folder: a folder already at the exact path with files in it is kept for a listing: no mkdir, no starter folders, nothing moved', [r3.req.status, r3.req.result.path, newOnes(b3, tree(root3)), forbidden.length], ['done', NYB + '/1 Test St/4A', [], 0]);
      const root3b = drive([NYB + '/1 Test St/4A/Photos', 'file:' + NYB + '/1 Test St/4A/Photos/a.jpg']);
      const r3b = await run(root3b, baseTables(), { market: 'NYC', address: '1 Test St', unit: '4A' });
      check('folder: the same folder still stops a folder-only request ("There is already a folder here")', [r3b.req.status, /already a folder here/.test(r3b.req.message || '')], ['failed', true]);
      const root4 = drive([NJR + '/Colts Neck/19 Colt\'s Gait Ln']);
      const T4 = tables(), f4 = asanaFake(), r4 = await go(REQ({ market: 'NJ', address: '19 Colts Gait Ln', town: 'Colts Neck' }), T4, f4, null, root4);
      check('folder: a similar folder with another spelling still stops a listing, with its own words, before any task', [r4.req.status, /looks like this one/.test(r4.req.message || ''), f4.posts().length], ['failed', true, 0]);
    }
    // ---- the caps and the switch
    {
      const cf = countFile(), T = tables(), f1 = asanaFake(); fs.writeFileSync(cf, JSON.stringify({ day: require('../helper/fub/counts.js').nyDay(new Date()), n: 10 }));
      const r = await go(REQ(), T, f1, { listing: { countFile: cf } });
      check('daily cap: at ten the request fails in those words, after its folder (the folder is made), with the step at folder and nothing posted', [r.req.status, r.req.message, r.req.step, f1.posts().length], ['failed', 'Ten listings were started today. Ask Matt.', 'folder', 0]);
      const T2 = tables(), f2 = asanaFake(), r2 = await go(REQ({ market: 'FL', address: '5 Palm Way' }), T2, f2, { listing: { switch: () => ({ on: true, markets: ['NYC'] }) } });
      check('market: a market the file does not name is a folder only: no step, no task, no sync, ending "not on for this market"', [r2.req.status, r2.req.step, r2.req.task_gid, r2.req.listing_id, r2.req.message, f2.calls.length, T2.properties.length], ['done', null, null, null, 'The listing was not started: starting listings is not on for this market.', 0, 0]);
      const T3 = tables(), f3 = asanaFake(), r3 = await go(REQ(), T3, f3, { listing: { switch: () => ({ on: false, markets: [] }) } });
      check('market: the file off is today\'s folder only, with no message', [r3.req.status, r3.req.step, r3.req.message, f3.calls.length], ['done', null, null, 0]);
      const T4 = tables(), r4 = await go(REQ(), T4, asanaFake(), { listing: { call: () => null } });
      check('no Asana sign-in: nothing is made at all, in plain words', [r4.req.status, r4.req.message, tree(r4.root).filter(x => /Test St/.test(x))], ['failed', S.noSignIn, []]);
      const r5 = await go(REQ({ address: 'Test St' }), tables(), asanaFake());
      check('no street number: nothing is made, in plain words', [r5.req.status, r5.req.message], ['failed', S.noNumber]);
    }
    // ---- Asana's answers: a refusal puts the request back; a 500 or no answer keeps it at sending; the task not saved says so
    {
      const st = n => Object.assign(new Error('Asana answered ' + n), { status: n });
      const T = tables(), f = asanaFake({ post: () => { throw st(422); } }), r = await go(REQ(), T, f);
      check('refused (422): the step goes back to the folder, the request fails in plain words, and Try again may post', [r.req.status, r.req.step, r.req.task_gid, r.req.message, f.posts().length], ['failed', 'folder', null, S.refused, 1]);
      const T2 = tables(), f2 = asanaFake({ post: () => { throw st(500); } }), r2 = await go(REQ({ asked_at: new Date(Date.now() - 60000).toISOString() }), T2, f2);
      check('a 500: the step stays sending, the words say it may have been made', [r2.req.status, r2.req.step, r2.req.message], ['failed', 'sending', S.maybe]);
      const w = MAKER(drive(), T2, f2), again = request(T2, REQ({ id: 'q-again', asked_at: SYSNEW() })); const o2 = await w.m.runOne();
      check('a 500, then Try again: "look in Asana first", no second post', [o2.failed === again.id, T2.folder_requests.find(x => x.id === again.id).message, f2.posts().length], [true, S.look, 1]);
      const T3 = tables(), f3 = asanaFake({ post: () => { throw new Error('Asana couldn\'t be reached'); } }), r3 = await go(REQ(), T3, f3);
      check('no answer at all: the step stays sending and the words say it may have been made', [r3.req.status, r3.req.step, r3.req.message], ['failed', 'sending', S.maybe]);
      const T4 = tables(), f4 = asanaFake(), w4 = MAKER(drive(), T4, f4), q4 = request(T4, REQ()); const upd = w4.db.update;
      w4.db.update = async function (t, m, patch) { if (t === 'folder_requests' && patch.task_gid) throw new Error('database away'); return upd.apply(this, arguments); };
      await w4.m.runOne(); const row4 = T4.folder_requests.find(x => x.id === q4.id);
      check('the task made but its row not saved (twice): the step stays sending, the words say check Asana, and one post only', [row4.status, row4.step, row4.task_gid, row4.message, f4.posts().length], ['failed', 'sending', null, S.maybe, 1]);
      const r5 = await go(REQ(), tables(), asanaFake({ post: () => { throw st(404); } }));
      check('a 404 on the post is a refusal, not "the task is gone"', [r5.req.status, r5.req.step, r5.req.message], ['failed', 'folder', S.refused]);
    }
    // ---- the sync: it throws, says not ok, names the task unlinked, times out; the listing never appears
    {
      for (const [what, sync, say] of [['names the task unlinked: same address', { unlinked: 'same address' }, 'The task is made, but another listing in the workspace already holds this address, so the new one was not linked. Ask Matt.'],
        ['names the task unlinked: more than one job', { unlinked: 'more than one job at this address' }, 'The task is made, but more than one listing here could be it, so it was not linked. Ask Matt.']]) {
        const T = tables(), f = asanaFake(), r = await go(REQ(), T, f, { sync });
        check('sync: it ' + what + ': the request fails with that real reason, keeps its task, and Try again would adopt it', [r.req.status, r.req.message, r.req.task_gid, r.req.step, f.posts().length], ['failed', say, 'g-new', 'task', 1]);
      }
      for (const [what, sync] of [['throws', { throws: true }], ['says ok: false', { notOk: true }]]) {
        const T = tables(), f = asanaFake(), r = await go(REQ(), T, f, { sync });
        check('sync: it ' + what + ' but the listing is there (made by a run that overtook it): the request still finishes', [r.req.status, r.req.step], ['done', 'listing']);
        const T2 = tables(), f2 = asanaFake(), r2 = await go(REQ(), T2, f2, { sync: Object.assign({}, sync, { nothing: true }) });
        check('sync: it ' + what + ' and no listing appears: the request does not fail, it waits at task for finishTasks', [r2.req.status, r2.req.step, r2.req.task_gid, r2.out.working === r2.req.id], ['working', 'task', 'g-new', true]);
      }
      const T = tables(), f = asanaFake(), r = await go(REQ(), T, f, { sync: { nothing: true } });
      check('sync: no listing appears in 6 looks: the request stays working at task, its path and link kept, and no message for the page', [r.req.status, r.req.step, r.req.message, r.req.result.partial, r.req.result.path, T.properties.length], ['working', 'task', null, true, NYB + '/1 Test St/4A', 0]);
      // a sync that times out holds the slot: a plain run does not join or pass it
      const { runAsana } = require('../helper/inflight.js');
      let release, called = 0; const gate = new Promise(res => { release = res; });
      const Tt = tables(), ft = asanaFake();
      const rt = await go(REQ(), Tt, ft, { listing: { sync: async () => { called++; await gate; return { ok: true, unlinked: [] }; }, slotMs: 20, syncMs: 20 } });
      let plainRan = false; const plain = runAsana('plain', async () => { plainRan = true; return 'p'; });
      await new Promise(res => setTimeout(res, 40));
      check('sync timeout: the request waits at task (no failure), and the slot is held: a plain run does not join or pass it', [rt.req.status, rt.req.step, called, plainRan], ['working', 'task', 1, false]);
      release(); await plain;
      check('sync timeout: once the sync settles the plain run goes on', plainRan, true);
      // a wait for the slot that gives up leaves the queued run to do nothing
      let rel2; const gate2 = new Promise(res => { rel2 = res; }); const hog = runAsana('plain', async () => { await gate2; });
      const Tc = tables(), fc = asanaFake(), sc = syncMakes(Tc), rc = await go(REQ(), Tc, fc, { listing: { sync: sc, slotMs: 20, syncMs: 20 } });
      rel2(); await hog; await new Promise(res => setTimeout(res, 20));
      check('slot: a wait for the slot that gave up leaves the queued task run to do nothing, and the request waits at task', [rc.req.status, rc.req.step, sc.calls.length], ['working', 'task', 0]);
    }
    // ---- finishTasks: a made task whose listing was not there
    {
      const base = x => Object.assign({ id: 'f1', market: 'NYC', address: '1 Test St', unit: '4A', type: 'resale', start_listing: true, status: 'working', step: 'task', task_gid: 'gA', started_at: '2026-12-20T10:00:00Z', asked_at: '2026-12-20T09:59:00Z',
        result: { partial: true, path: NYB + '/1 Test St/4A', url: 'https://drive.example/f/1' }, point_person: PERSON }, x || {});
      const at = s => ({ now: () => new Date('2026-12-20T' + s + ':00Z') });
      const T = tables(), fake = asanaFake(), w = MAKER(drive(), T, fake, { maker: at('10:20') });
      T.folder_requests.push(base());
      const n0 = w.db.reads.length; await w.m.finishTasks();
      check('finishTasks: with no request waiting at task (the flag not set) it makes no read at all', w.db.reads.length - n0, 0);
      await w.m.recover();
      check('recover: a listing that holds its task stays working at task (and sets the flag)', [T.folder_requests[0].status, T.folder_requests[0].step], ['working', 'task']);
      T.folder_requests.push({ id: 'stuck', status: 'working', started_at: 'x', asked_at: '2026-12-20T09:00:00Z', start_listing: true, step: 'sending', task_gid: null });
      await w.m.recover();
      check('recover: a listing request at sending with no task is put back to waiting, as every other', T.folder_requests.find(x => x.id === 'stuck').status, 'waiting');
      const n1 = w.db.reads.length; let out = await w.m.finishTasks();
      check('finishTasks: at 20 minutes with no listing it leaves the request open, reads only the two tables and calls neither Asana nor the sync', [out, T.folder_requests[0].status, fake.calls.length, w.sync.calls.length, w.db.reads.slice(n1).map(x => x[0]).join()], [[], 'working', 0, 0, 'folder_requests,properties']);
      const w29 = MAKER(drive(), T, fake, { maker: at('10:29') }); await w29.m.recover();
      check('finishTasks: at 29 minutes it is still open', [await w29.m.finishTasks(), T.folder_requests[0].status], [[], 'working']);
      const w31 = MAKER(drive(), T, fake, { maker: at('10:31') }); await w31.m.recover();
      out = await w31.m.finishTasks();
      check('finishTasks: after 30 minutes it fails in those words, keeps its task (so Try again adopts it), and the flag is cleared', [out, T.folder_requests[0].status, T.folder_requests[0].message, T.folder_requests[0].task_gid], [[{ failed: 'f1' }], 'failed', 'The Asana task is made but the listing has not appeared. Ask Matt.', 'gA']);
      const r0 = w31.db.reads.length; await w31.m.finishTasks();
      check('finishTasks: and then it reads nothing again', w31.db.reads.length - r0, 0);
      // the listing appears: done with the path and link from `result`, the folder linked, whatever the age; never synced; the Drive Link fill only
      for (const [what, age] of [['at 5 minutes', '10:05'], ['a day later', '10:05']]) {
        const T2 = tables(), f2 = asanaFake({ tasks: { gA: { gid: 'gA', custom_fields: [{ gid: 'fL', name: DF, resource_subtype: 'text', text_value: null }] } } });
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-fsw-')), swf = path.join(dir, 'folder-asana.json'); fs.writeFileSync(swf, JSON.stringify({ on: true, only: [], tick: true }));
        const w2 = MAKER(drive(), T2, f2, { maker: { now: () => new Date(what === 'at 5 minutes' ? '2026-12-20T' + age + ':00Z' : '2026-12-21T' + age + ':00Z'), switchFile: swf } });
        T2.folder_requests.push(base()); T2.properties.push({ id: 'lp', asana_gid: 'gA', place_id: 'pl9', drive_folder: null, folder_state: 'unlinked', version: 1, market: 'NYC' });
        await w2.m.recover(); const o2 = await w2.m.finishTasks();
        const q = T2.folder_requests[0];
        check('finishTasks ' + what + ': the listing is there: done with listing_id, step listing, the path and link kept on the request; the folder linked; the Drive Link filled (two reads, one write); no sync, no post',
          [o2.length, q.status, q.step, q.listing_id, q.result.path, q.result.url, T2.properties[0].drive_folder, f2.calls.map(c => c[0]).sort().join(), f2.posts().length, w2.sync.calls.length],
          [1, 'done', 'listing', 'lp', NYB + '/1 Test St/4A', 'https://drive.example/f/1', NYB + '/1 Test St/4A', 'GET,GET,PUT', 0, 0]);
      }
      const T3 = tables(), f3 = asanaFake(), w3 = MAKER(drive(), T3, f3, { maker: at('10:05') });
      T3.folder_requests.push(base()); T3.properties.push({ id: 'lp', asana_gid: 'gA', place_id: 'pl9', drive_folder: NYB + '/Elsewhere/1', folder_state: 'linked', version: 1, market: 'NYC' });
      await w3.m.recover(); await w3.m.finishTasks();
      check('finishTasks: a listing that already has a folder keeps it; with the folder switch off Asana is not called at all', [T3.properties[0].drive_folder, f3.calls.length, T3.folder_requests[0].status], [NYB + '/Elsewhere/1', 0, 'done']);
      const T4 = tables(), w4 = MAKER(drive(), T4, asanaFake(), { maker: at('10:05') });
      T4.folder_requests.push(base({ result: null })); T4.properties.push({ id: 'lp', asana_gid: 'gA', place_id: 'pl9', drive_folder: null, version: 1, market: 'NYC' });
      await w4.m.recover(); await w4.m.finishTasks();
      check('finishTasks: a listing there but no kept path: the request is put back to waiting with its task, to make the folder', [T4.folder_requests[0].status, T4.folder_requests[0].task_gid], ['waiting', 'gA']);
      // reclaim never takes back a listing waiting at task, however old; any other long-working request is taken back
      const T5 = tables(), w5 = MAKER(drive(), T5, asanaFake(), { maker: at('12:00') });
      T5.folder_requests.push(base({ id: 'old-task' }), base({ id: 'old-folder', step: 'folder', task_gid: null, address: '9 Other St', started_at: '2026-12-20T09:00:00Z', asked_at: '2026-12-20T08:59:00Z' }));
      await w5.m.runAll();
      check('reclaim: a listing at task is not taken back, however old; a long-working one at another step is taken back and worked', [T5.folder_requests.find(x => x.id === 'old-task').status, T5.folder_requests.find(x => x.id === 'old-folder').status], ['working', 'done']);
    }
    // ---- the pattern reads: the number, a space, %: "1 Test St" never reads "10 Test St" or "100 Test St"; a hyphenated or lettered number reads its leading digits; 200 rows fail
    {
      const reads = async addr => {
        const T = tables(), f = asanaFake();
        ['1 Test St', '10 Test St', '100 Test St', '37-10 Test St', '37 Test St', '12A Test St', '12 Test St'].forEach((a, i) => {
          T.properties.push({ id: 'pp' + i, market: 'NYC', place_id: 'x' + i, side: 'list', stage: 'Sold', kind: 'sale', asana_gid: 'g' + i, address: a, unit: '4A', city: null, drive_folder: null });
          T.asana_tasks.push({ gid: 'ts' + i, name: a + ' - 4A', section: 'Active', fields: {}, modified_at: '2026-12-19T10:00:00Z', property_id: null, ignored: false, kind: 'listing', project_gid: 'PRJ-NYC' });
        });
        const w = MAKER(drive(), T, f); request(T, REQ({ address: addr })); await w.m.runOne();
        const pick = t => w.db.reads.map((x, i) => [x, w.db.readRows[i]]).filter(([x, rows]) => x[0] === t && x[3] && x[3].where);
        return [pick('properties').map(([x]) => x[3].where[0]), pick('asana_tasks').map(([x]) => x[3].where[0]), pick('properties').map(([, rows]) => rows[1].slice().sort().join()), pick('asana_tasks').map(([, rows]) => rows[1].slice().sort().join())];
      };
      const a1 = await reads('1 Test St'), a2 = await reads('37-10 Test St'), a3 = await reads('12A Test St');
      check('pattern: "1 Test St" reads "1 %": the seeded 10 and 100 Test St are not read, in both the properties and the asana_tasks reads', a1, [['core->>address=ilike.1 %'], ['name=ilike.1 %'], ['pp0'], ['ts0']]);
      check('pattern: "37-10 Test St" reads "37%" and "12A Test St" reads "12%", in both reads', [a2, a3], [[['core->>address=ilike.37%'], ['name=ilike.37%'], ['pp3,pp4'], ['ts3,ts4']], [['core->>address=ilike.12%'], ['name=ilike.12%'], ['pp5,pp6'], ['ts5,ts6']]]);
      const T = tables(), f = asanaFake(); for (let i = 0; i < 200; i++) T.properties.push({ id: 'w' + i, market: 'NYC', place_id: 'z' + i, side: 'list', stage: 'Sold', kind: 'sale', asana_gid: 'gw' + i, address: '1 Test St', unit: 'U' + i, city: null, drive_folder: null });
      const r = await go(REQ(), T, f);
      check('pattern: exactly 200 properties rows fails ("Too many listings match this address"), before the folder', [r.req.status, r.req.message, f.posts().length], ['failed', S.wide, 0]);
      const T2 = tables(), f2 = asanaFake(); for (let i = 0; i < 200; i++) T2.asana_tasks.push({ gid: 'wt' + i, name: '1 Test St - U' + i, section: 'Active', fields: {}, modified_at: '2026-12-19T10:00:00Z', property_id: null, ignored: false, kind: 'listing', project_gid: 'PRJ-NYC' });
      const r2 = await go(REQ(), T2, f2);
      check('pattern: exactly 200 cached tasks fails the same way', [r2.req.status, r2.req.message, f2.posts().length], ['failed', S.wide, 0]);
    }
    // ---- the maker is built with the creator
    {
      const orig = globalThis.fetch, say = console.log; globalThis.fetch = async () => { throw new Error('no network in this test'); }; console.log = () => {};
      const home = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-fhome-'));
      const cfg = { supabaseUrl: 'http://127.0.0.1:1', publishableKey: 'k', helperEmail: 'a@b.c', helperPassword: 'x', home, asanaToken: 'tok', asana: { listings: { NYC: 'PRJ-NYC' } } };
      const m = require('../helper/folder-make.js').startMaker(cfg); m.stop();
      const l = m.listing;
      fs.writeFileSync(path.join(home, 'start-listing.json'), JSON.stringify({ on: true, markets: ['NYC'] }));
      check('startMaker hands the maker the creator: the switch file in its home, the market\'s project, the two-ask caller, the real count file and the cap of ten',
        [l.switch(), l.project('NYC'), l.project('NJ'), typeof l.call(), l.countFile === path.join(home, 'start-listing-count.json'), l.dailyCap, typeof l.sync], [{ on: true, markets: ['NYC'] }, 'PRJ-NYC', undefined, 'function', true, 10, 'function']);
      fs.unlinkSync(path.join(home, 'start-listing.json'));
      check('startMaker: the switch file gone is off', l.switch(), { on: false, markets: [] });
      await new Promise(res => setTimeout(res, 20));
      globalThis.fetch = orig; console.log = say;
    }
    check('no rename, remove or move ran in any listing test, and the count file was the only file written', forbidden, []);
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
