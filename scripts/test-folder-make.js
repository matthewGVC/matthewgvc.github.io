/* ============================================================
   The folder maker (helper/folder-make.js, stage 9, 0033): a request for a property's Drive folder is worked
   through with a made-up database and a made-up Drive in a temp folder, never G:. Also folder-where.js's
   read-only reads, folder-request.js, and that the maker only ever runs mkdir.

     node scripts/test-folder-make.js
   ============================================================ */
'use strict';
const { filtersOf } = require('../helper/supabase.js');
require('./pretend-clock.js').pin('2026-12-21T15:00:05Z');   // the words below hold fixed dates, so the day is fixed too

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

/* the columns each table really has, read out of the migrations: a read, a match or a write that names another is refused, as the real one would */
const COLS = {};
fs.readdirSync(path.join(__dirname, '..', 'supabase', 'migrations')).sort().forEach(f => {
  const sql = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'migrations', f), 'utf8').replace(/--.*$/gm, '');
  for (const m of sql.matchAll(/create table (?:if not exists )?(?:public\.)?(\w+)\s*\(([\s\S]*?)\r?\n\);/gi))
    COLS[m[1]] = m[2].split('\n').map(l => (/^\s*(\w+)\s+\w/.exec(l) || [])[1]).filter(c => c && !/^(primary|unique|check|constraint|foreign|references|or|and)$/i.test(c));
  for (const m of sql.matchAll(/alter table (?:only )?(?:public\.)?(\w+)([\s\S]*?);/gi)) {
    for (const c of m[2].matchAll(/add column (?:if not exists )?(\w+)/gi)) (COLS[m[1]] = COLS[m[1]] || []).push(c[1]);
    for (const c of m[2].matchAll(/drop column (?:if exists )?(\w+)/gi)) COLS[m[1]] = COLS[m[1]].filter(x => x !== c[1]);
  }
});
const known = (table, names) => names.forEach(n => { if (!COLS[table]) throw new Error('no such table: ' + table); if (COLS[table].indexOf(n) === -1) throw Object.assign(new Error('column ' + table + '.' + n + ' does not exist'), { status: 400 }); });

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
      const want = !cols || cols === '*' ? null : cols.split(',').map(c => { const x = /^(?:(\w+):)?(\w+)(?:->>(\w+))?$/.exec(c.trim()); return { as: x[1] || x[3] || x[2], col: x[2], key: x[3] }; });
      known(table, Object.keys(m || {}).concat((want || []).map(w => w.col)));
      let rows = T[table].filter(r => match(r, m));
      filtersOf((opts && opts.where) || []);   // the real client's own rule: a filter it would refuse is refused here too
      // a `where` line 'core->>address=ilike.1 %' (the real client turns the % into a *): the column's value starts as the pattern says
      ((opts && opts.where) || []).forEach(w => {
        if (/=is\.null$/.test(w)) { rows = rows.filter(r => r[w.split('=')[0]] == null); return; }
        const x = /^([^=]+)=ilike\.(.*)$/.exec(w); if (!x) return;
        const col = x[1] === 'core->>address' ? 'address' : x[1], of = r => (col === 'address' && r.core && r.core.address) || r[col], re = new RegExp('^' + x[2].replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*') + '$', 'i');
        rows = rows.filter(r => re.test(String(of(r) == null ? '' : of(r))));
      });
      const od = opts && opts.order && /^(\w+)\.(asc|desc)$/.exec(opts.order);
      if (od) rows = rows.slice().sort((a, b) => (a[od[1]] < b[od[1]] ? -1 : a[od[1]] > b[od[1]] ? 1 : 0) * (od[2] === 'asc' ? 1 : -1));
      if (opts && opts.limit) rows = rows.slice(0, opts.limit);
      db.reads.push([table, m, cols, opts]); db.readRows.push([table, rows.map(r => r.id || r.gid)]);
      // a listing in these tests may keep its address beside its other columns, or in `core` as the real one does
      const cut = r => { const out = {}; want.forEach(w => { out[w.as] = w.key ? ((r.core || {})[w.key] !== undefined ? r.core[w.key] : r[w.key]) : r[w.col]; }); return out; };
      return JSON.parse(JSON.stringify(want ? rows.map(cut) : rows));
    },
    async upsert(table, rows, key) {
      rows.forEach(r => { known(table, Object.keys(r)); const at = (T[table] = T[table] || []).find(x => x[key] === r[key]); at ? Object.assign(at, r) : T[table].push(Object.assign({}, r)); });
    },
    async update(table, m, patch, opts) {
      db.calls.push(['update', table, patch, opts]);
      known(table, Object.keys(patch).concat(Object.keys(m)));
      if (o.onUpdate) o.onUpdate(table, m, patch, T);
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
      [].concat(rows).forEach(r => known(table, Object.keys(r)));
      if (o.onInsert) o.onInsert(table, rows);
      return [].concat(rows).map(r => { const x = Object.assign({ id: table + '-' + (++seq) }, table === 'properties' ? { version: 1, created_at: '2026-12-21T12:00:00Z' } : {}, r); T[table].push(x); return JSON.parse(JSON.stringify(x)); });
    }
  };
  return db;
}

const baseTables = () => ({ members: [{ user_id: 'u-ops', active: true, role: 'ops', market: 'NYC', markets: ['NYC', 'NJ', 'FL'] }], folder_requests: [], properties: [], places: [], buildings: [], changes: [] });
let reqN = 0;
const request = (T, r) => { const x = Object.assign({ id: 'r' + (++reqN), status: 'waiting', asked_at: new Date(Date.now() - 60000 + reqN).toISOString(), type: 'resale', unit: null, town: null, property_id: null, asked_by: 'u-ops' }, r); if (!x.market) x.market = ((T.properties || []).find(p => p.id === x.property_id) || {}).market || 'NYC'; T.folder_requests.push(x); return x; };

function maker(root, T, o) {
  o = o || {};
  const logs = [], steps = [];
  const db = fakeDb(T, o.db);
  const m = createMaker({
    db, driveRoot: root, markets: o.markets, now: o.now, linkMs: o.linkMs || 2000, sleep: async () => {}, log: x => logs.push(x),
    driveLink: abs => (o.noLink ? null : 'https://drive.google.com/drive/folders/' + 'id' + path.basename(abs).replace(/\W/g, '') + '0123456789'),
    switchFile: o.switchFile || path.join(root, 'no-switch-file.json'),
    call: o.callFn || (() => (o.noCall ? null : (() => { throw new Error('the fake call must not be used directly'); }))),
    writeFolderStep: o.realStep ? require('../helper/asana-write.js').writeFolderStep : async (call, a) => { steps.push(a); return o.step || { wrote: true, notes: [] }; },
    findFolderStep: o.find, stepSwitch: o.stepSwitch,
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
    check('NJ with no town folders at all: Drive may still be loading, so nothing is made', [r.req.status, /may still be loading/.test(r.req.message), newOnes(before, tree(root))], ['failed', true, []]);
  }
  {
    const at = async (have, town) => { const root = drive(have.map(x => NJR + '/' + x)), before = tree(root), r = await run(root, baseTables(), { market: 'NJ', address: '45 Clover Hill Ln', town }); return [r.req.status, (r.req.result || {}).path || r.req.message, newOnes(before, tree(root)).filter(p => p.split('/').length === NJR.split('/').length + 2)]; };
    check('NJ: a first sale in a town makes the town\'s folder too, by its own name', [await at(['Colts Neck'], 'Brielle'), await at(['Colts Neck'], 'hazlet TWP')],
      [['done', NJR + '/Brielle/45 Clover Hill Ln', [NJR + '/Brielle/']], ['done', NJR + '/Hazlet/45 Clover Hill Ln', [NJR + '/Hazlet/']]]);
    check('...a town filed under its longer name is that folder, never a second one', await at(['Wall Township', 'Colts Neck'], 'Wall'), ['done', NJR + '/Wall Township/45 Clover Hill Ln', []]);
    check('...nor for a space or a hyphen', [await at(['Redbank'], 'Red Bank'), await at(['Ho Ho Kus'], 'Ho-Ho-Kus')].map(x => [x[0], x[2]]), [['done', []], ['done', []]]);
    check('...two towns of one name never share a folder, and neither is guessed', [await at(['Chatham'], 'Chatham Township'), await at(['Chatham Township'], 'Chatham'), await at(['Colts Neck'], 'Freehold')].map(x => [x[0], /more than one town called (Chatham|Freehold)/.test(x[1]), x[2]]), [['failed', true, []], ['failed', true, []], ['failed', true, []]]);
    check('...but a folder with that very name is used', await at(['Chatham', 'Chatham Township'], 'chatham township'), ['done', NJR + '/Chatham Township/45 Clover Hill Ln', []]);
    check('...and a state is no town', (await at(['Colts Neck'], 'NJ'))[0], 'failed');
    check('...two folders for it are asked about', await at(['Wall Township', 'Wall Twp'], 'Wall'), ['failed', 'There is more than one folder for Wall: Wall Township and Wall Twp. Nothing was made. Ask Matt which one to use.', []]);
    check('...and a name that is no town makes nothing', await at(['Colts Neck'], 'Breille'), ['failed', 'There\'s no Breille folder yet, and it isn\'t on the list of New Jersey towns. Nothing was made. Check the town\'s spelling. If it is right, ask Matt to make the folder.', []]);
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
    for (const name of ['9 Palm Way 2B', '9 Palm Way #2B', '9 Palm Way Unit 2B', '9 Palm Way-2B', '9 Palm Way -2B', '9 Palm Way 2-B', '9 Palm Way - 2-B']) {
      const root2 = drive(), T2 = baseTables(); fs.mkdirSync(path.join(root2, FLR, name, 'Photos', '2 Edits'), { recursive: true }); fs.writeFileSync(path.join(root2, FLR, name, 'Photos', '2 Edits', 'a.jpg'), 'x');
      const was = tree(root2), q = await run(root2, T2, { market: 'FL', address: '9 Palm Way', unit: '2B' });
      check('FL: a unit whose folder is named "' + name + '": that one is used or named, and no second folder is made beside it', [fs.readdirSync(path.join(root2, FLR)).filter(x => /^9 Palm/.test(x)), was.every(x => tree(root2).includes(x)), q.req.status === 'done' ? q.req.result.path.indexOf(FLR + '/' + name) === 0 : (q.req.message || '').indexOf(name) !== -1], [[name], true, true]);
    }
    { const root3 = drive(); fs.mkdirSync(path.join(root3, FLR, '9 Palm Way 3B'), { recursive: true }); const q = await run(root3, baseTables(), { market: 'FL', address: '9 Palm Way', unit: '2B' }); check('FL: another unit\'s folder is not this one\'s', [q.req.status, q.req.result && q.req.result.path], ['done', FLR + '/9 Palm Way - 2B']); }
  /* asked for while Matt's computer was off (folder-request.js lapsed): until the end of that New York day, and two hours at least */
  {
    const at = (asked, now, more) => { const root = drive(), T = baseTables(), before = tree(root); return run(root, T, Object.assign({ market: 'NYC', address: '200 Fresh St', unit: '3C', asked_at: asked }, more), { now: () => new Date(now) }).then(r => [r.req.status, newOnes(before, tree(root)).length > 0, r.req.message || null]); };
    const SAY = 'Matt\'s computer was off for too long after this was asked for';
    check('late: the same New York evening it is still made', await at('2026-12-20T15:00:00Z', '2026-12-21T04:59:00Z').then(x => x.slice(0, 2)), ['done', true]);
    check('late: past that midnight it is not, and it says so', await at('2026-12-20T15:00:00Z', '2026-12-21T05:01:00Z'), ['failed', false, SAY + ', so it was stopped. Ask again when you\'re ready.']);
    check('late: asked just before midnight, it has two hours', [(await at('2026-12-21T04:50:00Z', '2026-12-21T06:49:00Z'))[0], (await at('2026-12-21T04:50:00Z', '2026-12-21T06:51:00Z'))[0]], ['done', 'failed']);
    check('late: five days later a listing and a pitch are stopped too', [await at('2026-12-15T15:00:00Z', '2026-12-20T15:00:00Z', { start_listing: true, point_person: 'x' }), await at('2026-12-15T15:00:00Z', '2026-12-20T15:00:00Z', { start_listing: true, pitch: true, point_person: 'x' })], Array(2).fill(['failed', false, SAY + '. Nothing was made. Ask again when you\'re ready.']));
    check('late: one whose folder was made says that', (await at('2026-12-15T15:00:00Z', '2026-12-20T15:00:00Z', { start_listing: true, step: 'folder', point_person: 'x' }))[2], 'Matt\'s computer was off for too long after this was asked for. Its folder was made. No Asana task was. Ask again when you\'re ready.');
  }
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
      check('blocked: ' + what + ': nothing is made', [r.req.status, msg.test(r.req.message || ''), newOnes(before, tree(root)), /Ask Matt to link/.test(r.req.message || '')], ['failed', true, [], false]);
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
    check('an NYC building under another spelling is used (never a second building)', [r.req.status, r.req.result && r.req.result.path, newOnes(before, tree(root)).filter(x => x.split('/').length <= 5)], ['done', NYB + '/153 East 57th/9K', [NYB + '/153 East 57th/9K/']]);
    // every way the team shortens a street, long typed with the short folder there, and the other way round
    const got = [], want = [];
    for (const [long, short] of [['565 West End Avenue', '565 WEA'], ['210 Riverside Drive', '210 RSD'], ['200 Riverside Boulevard', '200 RSB'], ['106 Central Park South', '106 CPS'], ['415 Central Park West', '415 CPW'],
      ['404 Park Avenue South', '404 PAS'], ['200 East End Avenue', '200 EEA'], ['36 Sutton Place South', '36 SPS'], ['160 Prospect Park West', '160 PPW'], ['104 East 37th Street', '104 E37'], ['310 West 99th Street', '310 W99'], ['1050 Fifth Avenue', '1050 Fifth'], ['1050 Park Avenue', '1050 Park']])
      for (const [typed, there] of [[long, short], [short, long]]) {
        const rs = drive([NYB + '/' + there + '/10E/Photos']), bs = tree(rs), x = await run(rs, baseTables(), { market: 'NYC', address: typed, unit: '3G' });
        got.push([typed, x.req.status, newOnes(bs, tree(rs)).filter(y => y.split('/').length <= 5)]);
        want.push([typed, 'done', [NYB + '/' + there + '/3G/']]);
      }
    check('NYC: long and short spellings of one building share its folder', got, want);
    // not this building: another street, a street type that differs, a folder that also names a unit or a second address
    const no = [];
    for (const [typed, there] of [['106 Central Park West', '106 CPS'], ['132 East 65th Street', '132A E65'], ['200 Riverside Drive', '200 RSB']]) {
      const rs = drive([NYB + '/' + there + '/10E']), x = await run(rs, baseTables(), { market: 'NYC', address: typed, unit: '3G', different_from: ['folder:' + NYB + '/' + there] });
      no.push([x.req.status, x.req.result && x.req.result.path]);
    }
    check('NYC: a building with no folder still gets one under its own name, once the person has said the near one is another building', no, ['106 Central Park West', '132 East 65th Street', '200 Riverside Drive'].map(a => ['done', NYB + '/' + a + '/3G']));
    const stops = [];
    for (const [typed, there] of [['1050 Park Place', ['1050 Park']], ['404 Park Avenue', ['404 PAS']], ['220 Madison Street', ['220 Madison']], ['59 Fourth Street', ['59 Fourth', '59 Fourth Ave']], ['565 West End Avenue', ['565 WEA (old)']], ['238 East 58th Street', ['238 E58 - 7']], ['30 West 60th Street', ['30 W60 - 345 W58 - Coliseum Park']], ['115 4th Ave', ['115 Fourth', '115 Fourth Avenue']], ['225 East 74th Street', ['225 E74', '225 E74 (1)']]]) {
      const rs = drive(there.map(n => NYB + '/' + n + '/10E')), bs = tree(rs), x = await run(rs, baseTables(), { market: 'NYC', address: typed, unit: '3G' });
      stops.push([typed, x.req.status, there.length < 2 || typed === '59 Fourth Street' || there.every(n => x.req.message.indexOf(n) !== -1), newOnes(bs, tree(rs))]);
    }
    check('NYC: a folder that may be another building, or two for one building, still stops and nothing is made', stops, ['1050 Park Place', '404 Park Avenue', '220 Madison Street', '59 Fourth Street', '565 West End Avenue', '238 East 58th Street', '30 West 60th Street', '115 4th Ave', '225 East 74th Street'].map(a => [a, 'failed', true, []]));
    // an apartment folder with a word after the unit, in a building found under another spelling: asked about, never doubled
    const near = [];
    for (const [typed, there, unit] of [['565 West End Avenue', '565 WEA/3G Smith', '3G'], ['200 Riverside Boulevard', '200 RSB/35E - Smith', '35E'], ['565 West End Avenue', '565 WEA/3GK', '3G']]) {
      const rs = drive([NYB + '/' + there + '/Photos']), bs = tree(rs), x = await run(rs, baseTables(), { market: 'NYC', address: typed, unit });
      near.push([x.req.status, x.req.status === 'done' || x.req.message.indexOf(NYB + '/' + there) !== -1, newOnes(bs, tree(rs)).filter(y => y.split('/').length <= 5).length]);
    }
    check('NYC: a unit folder with more in its name stops; another unit does not', near, [['failed', true, 0], ['failed', true, 0], ['done', true, 1]]);
    // the night's scan makes folders with nobody asking: another spelling is never sure enough for it
    const sure = [];
    for (const label of ['565 West End Avenue - 3G', '565 WEA - 3G', '115 4th Ave - 3G']) {
      const D = FW.driveLister(drive([NYB + '/565 WEA/3G Smith', NYB + '/115 Fourth', NYB + '/115 Fourth Avenue']));
      const w = await FW.wouldGoFor({ id: 'p', market: 'NYC', label, stage: 'Prep', kind: 'sale', core: { address: label.split(' - ')[0], unit: '3G' }, scan: { candidateAiAt: '2026-12-10T00:00:00Z' } }, null, D, new Date('2026-12-11T00:00:00Z'));
      sure.push([w.certain, w.why]);
    }
    check('scan: a building found under another spelling, or two for one building, is never made by itself', [sure[0], sure[2]], [[false, 'The building\'s folder is spelled another way: 565 WEA.'], [false, 'This building has more than one folder: 115 Fourth and 115 Fourth Avenue.']]);
    // the exact name wins over another spelling beside it
    const rx = drive([NYB + '/962 Park/1A', NYB + '/962 Park Ave/2A']), x2 = await run(rx, baseTables(), { market: 'NYC', address: '962 Park Ave', unit: '3G' });
    check('NYC: a folder with the very name typed is used, whatever is beside it', [x2.req.status, x2.req.result.path], ['done', NYB + '/962 Park Ave/3G']);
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
    const PP = (...x) => FR.paperPart(...x), SALE = 'GVC - New Jersey/1. Residential Sales/1. Resale/';
    check('a street or the town of Deal is no paperwork; paperwork beside the address is', [PP('12 Lease St', SALE + 'Wall/12 Lease St'), PP('510 Deal Lake Dr', SALE + 'Asbury Park/510 Deal Lake Dr'), PP('12 Contract St', 'GVC - New York/Building Information/12 Contract St/4A'), PP('Deal', SALE + 'Deal/12 Elm St', true),
      PP('Deal', SALE + 'Deal/12 Elm St'), PP('12 Elm St Offer', SALE + 'Wall/12 Elm St Offer'), PP('12 Lease St Lease', SALE + 'Wall/12 Lease St Lease'), PP('Offers', SALE + 'Wall/Offers', true), PP('12 Lease St')], [false, false, false, false, true, true, true, true, true]);
    check('fits: the same, on the page', [['', 'Wall/12 Lease St'], ['Deal', 'Deal/12 Elm St'], ['', 'Wall/12 Elm St Offer'], ['', 'Offers/12 Elm St'], ['', 'Deal']].map(x => FR.fits({ market: 'NJ', type: 'resale', unit: '', town: x[0] }, SALE + x[1])), ['ok', 'ok', 'no', 'no', 'no']);
    const ls = await run(root, T, { market: 'FL', address: '12 Lease St' });
    check('a home on Lease St gets its folder', [ls.req.status, newOnes(before, tree(root)).indexOf('GVC - Florida/Resale/12 Lease St/') !== -1], ['done', true]);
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
    check('a deal that already has a folder linked: nothing is made', [r.req.status, r.req.message, newOnes(before, tree(root))], ['failed', 'This listing already has a folder linked. Nothing was made.', []]);
  }
  {
    const root = drive(), T = baseTables();
    T.properties.push(NJdeal({ market: 'FL', drive_folder: 'GVC - Florida/Resale/Old', folder_state: 'broken', label: '9 Palm Way' }));
    const r = await run(root, T, { market: 'FL', address: '9 Palm Way', property_id: 'p1' });
    const r4 = drive([FLR + '/9 Palm Way/Photos', 'file:' + FLR + '/9 Palm Way/Notes.txt']), T4 = baseTables();
    T4.properties.push(NJdeal({ market: 'FL', stage: 'Pitch', label: '9 Palm Way' }));
    const q4 = await run(r4, T4, { market: 'FL', address: '9 Palm Way', property_id: 'p1' });
    check('a pitch whose home has a folder with files: it says what to do next', [q4.req.status, q4.req.message], ['failed', 'There\'s already a folder here: ' + FLR + '/9 Palm Way. Nothing was made. Ask Matt to link that folder to this page.']);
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

  /* ---------- a fresh folder for a listing already here (R7, D166): door A ---------- */
  {
    const FF = require('../helper/fresh-folder.js');
    // which home a folder or a listing is
    const H = (address, unit, town) => ({ address, unit: unit || '', town: town || '' });
    const same = [[H('15 East 69th Street', '5A'), H('15 E69', '5A')], [H('19 Colt\'s Gait Ln', '', 'Colts Neck'), H('19 Colts Gait Ln', '', 'Colts Neck')], [H('19 Colt’s Gait Ln'), H('19 Colts Gait Ln')], [H('12 Elm St', '', 'Wall Township'), H('12 Elm Street', '', 'Wall')], [H('1 Test St', 'Apt. 4a'), H('1 Test Street', '4A')], [H('1 Test St', 'Penthouse A'), H('1 Test St', 'PHA')], [H('1 Test St', 'PH - A'), H('1 Test St', 'PHA')], [H('1 Test St', 'Townhouse'), H('1 Test St', 'TH')], [H('1 Test St', 'Suite 4'), H('1 Test St', '#4')]];
    const differ = [[H('12 Elm Road'), H('12 Elm St')], [H('12 Elm St North'), H('12 Elm St')], [H('12 Elm St', '', 'Wall'), H('12 Elm St', '', 'Brielle')], [H('1 Test St', '4A'), H('1 Test St', '4B')], [H('1 Test St', 'Penthouse A'), H('1 Test St', 'PHB')], [H('1 Test St', 'Penthouse'), H('1 Test St', 'PHA')], [H('1 Test St', '4A'), H('1 Test St')], [H('', ''), H('1 Test St')]];
    check('sameHome: another spelling, either apostrophe, "Township" and "Apt." are the same home', same.map(p => FF.sameHome(p[0], p[1])), same.map(() => true));
    check('sameHome: another street type, street, town or unit is not', differ.map(p => FF.sameHome(p[0], p[1])), differ.map(() => false));
    check('folderHome: each market\'s way, less a last year folder', [FF.folderHome('NYC', NYB + '/15 East 69th Street/5A/2026 listing'), FF.folderHome('NYC', NYB + '/15 E69'), FF.folderHome('NJ', NJR + '/Wall/12 Elm St'), FF.folderHome('NJ', NJRENT + '/12 Elm St, Wall NJ'), FF.folderHome('FL', FLR + '/9 Palm Way - 2B/2025 Sale'),
      FF.folderHome('NJ', NJR + '/Wall'), FF.folderHome('NJ', NYB + '/12 Elm St'), FF.folderHome('NYC', NYB + '/15 E69/5A/Photos')],
      [H('15 East 69th Street', '5A'), H('15 E69'), H('12 Elm St', '', 'Wall'), H('12 Elm St', '', 'Wall NJ'), H('9 Palm Way', '2B'), null, null, null]);
    check('fits: this type\'s root and deep enough is ok; New Jersey\'s other root is "other"; the rest is no', [['NYC', 'resale', '4A', NYB + '/1 Test St/4A/2025 listing'], ['NYC', 'resale', '4A', NYB + '/1 Test St'], ['NYC', 'resale', '', NYB + '/1 Test St'], ['NYC', 'resale', '4A', NYB + '/1 Test St/4A/Offers'], ['NJ', 'resale', '', NJR + '/Wall/1 A St'], ['NJ', 'resale', '', NJR + '/Wall'],
      ['NJ', 'resale', '', NJRENT + '/1 A St'], ['NJ', 'rental', '', NJR + '/Wall/1 A St'], ['NJ', 'rental', '', NYB + '/1 A St'], ['FL', 'rental', '', FLR + '/1 A St'], ['FL', 'resale', '', FLR]].map(x => FR.fits({ market: x[0], type: x[1], unit: x[2] }, x[3])),
      ['ok', 'no', 'ok', 'no', 'ok', 'no', 'other', 'other', 'no', 'ok', 'no']);
    check('fits: a folder inside the home\'s is not the home\'s, in every market', [['NYC', 'resale', NYB + '/1 Test St/Photos'], ['NJ', 'resale', NJR + '/Wall/12 Elm St/Photos'], ['NJ', 'rental', NJRENT + '/12 Elm St/Photos'], ['FL', 'resale', FLR + '/9 Palm Way/Photos'], ['FL', 'rental', FLR + '/9 Palm Way/2025 rental']].map(x => FR.fits({ market: x[0], type: x[1], unit: '' }, x[2])), ['no', 'no', 'no', 'no', 'ok']);
    check('fits: a New Jersey sale folder of another town is no; a town not known passes', ['Brielle', 'Wall Township', '', undefined].map(town => FR.fits({ market: 'NJ', type: 'resale', unit: '', town }, NJR + '/Wall/12 Elm St')), ['no', 'ok', 'ok', 'ok']);

    const HOME = NYB + '/1 Test St/4A', FRESH = HOME + '/2026 listing', NOT_PREP = 'Only a listing in Prep gets a fresh folder. Nothing was made.';
    const OLD = ['file:' + HOME + '/Photos/2 Edits/a.jpg', 'file:' + HOME + '/Showsheet/s.pdf'];
    const lst = x => Object.assign({ id: 'pA', slug: 'pA', label: '1 Test St - 4A', market: 'NYC', kind: 'sale', stage: 'Prep', side: 'list', version: 5, created_at: '2026-12-01T00:00:00Z', folder_state: 'linked', drive_folder: HOME, place_id: 'plA', asana_gid: 'gA',
      core: { address: '1 Test St', unit: '4A' }, asana: { fields: {} }, scan: { found: { showsheet: '2024-01-01' } }, photo_hero: 'Photos/2 Edits/a.jpg', photo_order: ['Photos/2 Edits/a.jpg'] }, x || {});
    const world = (rows, more) => Object.assign(baseTables(), { properties: rows, pitches: [], piece_requests: [], places: [{ id: 'plA', address: '1 Test St', key: 'k', market: 'NYC', dev_project_id: null }] }, more || {});
    const ask = x => Object.assign({ type: 'resale', address: '1 Test St', unit: '4A', property_id: 'pA', fresh_folder: true, asked_at: '2026-12-21T15:00:00Z', result: null }, x || {});
    const NOW = { now: () => new Date('2026-12-21T15:00:05Z') };
    const fresh = async (dirs, T, x, o) => { const root = drive(dirs), before = tree(root), r = await run(root, T, ask(x), Object.assign({}, NOW, o)); return Object.assign(r, { root, made: newOnes(before, tree(root)), gone: newOnes(tree(root), before), p: T.properties.find(q => q.id === 'pA') }); };
    const url = p => 'https://drive.google.com/drive/folders/id' + path.basename(p).replace(/\W/g, '') + '0123456789';
    const nothing = r => [r.req.status, r.made, r.p && r.p.drive_folder, r.db.calls.filter(c => c[1] === 'properties').length];

    {
      const T = world([lst()]), r = await fresh(OLD, T);
      check('fresh: a clean year folder with the starter folders, inside the old one, which is untouched', [r.req.status, r.made, r.gone, forbidden], ['done', [FRESH + '/'].concat(STARTER.map(s => FRESH + '/' + s)).sort(), [], []]);
      check('fresh: the listing points at it, in one versioned write that starts a new scan and clears the photo picks', [r.p.drive_folder, r.p.folder_state, r.p.version, r.p.scan, r.p.photo_hero, r.p.photo_order, r.db.calls.filter(c => c[1] === 'properties').length],
        [FRESH, 'linked', 6, { folderUrl: url(FRESH), fresh: { since: '2026-12-21T15:00:05.000Z', earlierUrl: url(HOME), own: true } }, null, null, 1]);
      check('fresh: two lines in the change log: the folder, and the picks as the photo card writes them', T.changes.map(c => [c.property_id, c.field, c.old_value, c.new_value, c.source]),
        [['pA', 'drive_folder', HOME, FRESH, 'Helper'], ['pA', 'photo_order', { hero: 'Photos/2 Edits/a.jpg', order: ['Photos/2 Edits/a.jpg'] }, { hero: null, order: [] }, 'Helper']]);
      check('fresh: the done row says where, and starts no listing', [r.req.result, r.req.message, T.properties.length, r.req.task_gid], [{ path: FRESH, url: url(FRESH), place_id: 'plA', asana: null }, null, 1, undefined]);
      const T0 = world([lst({ photo_hero: null, photo_order: null })]), r0 = await fresh(OLD, T0);
      check('fresh: with no picks there is no picks line and no picks column in the write', [T0.changes.length, 'photo_hero' in r0.db.calls.find(c => c[1] === 'properties')[2]], [1, false]);
    }
    /* each market, and a rental's name */
    for (const [what, x, dirs, want] of [
      ['a New York rental', { kind: 'rental', label: '1 Test St - 4A (Rental)' }, OLD, HOME + '/2026 rental'],
      ['a relist of a relist is a sibling', { drive_folder: HOME + '/2025 listing' }, ['file:' + HOME + '/2025 listing/a.pdf'], FRESH],
      ['a hand-made "2026 Sale" is not one of ours', { drive_folder: HOME + '/2026 Sale' }, ['file:' + HOME + '/2026 Sale/a.pdf'], FRESH],
      ['a New Jersey sale', { market: 'NJ', label: '12 Elm St', core: { address: '12 Elm St', city: 'Wall' }, drive_folder: NJR + '/Wall/12 Elm St' }, ['file:' + NJR + '/Wall/12 Elm St/a.pdf'], NJR + '/Wall/12 Elm St/2026 listing'],
      ['a New Jersey rental', { market: 'NJ', kind: 'rental', label: '12 Elm St', core: { address: '12 Elm St', city: 'Wall' }, drive_folder: NJRENT + '/12 Elm St' }, ['file:' + NJRENT + '/12 Elm St/a.pdf'], NJRENT + '/12 Elm St/2026 rental'],
      ['a Florida sale', { market: 'FL', label: '9 Palm Way - 2B', core: { address: '9 Palm Way', unit: '2B' }, drive_folder: FLR + '/9 Palm Way - 2B' }, ['file:' + FLR + '/9 Palm Way - 2B/a.pdf'], FLR + '/9 Palm Way - 2B/2026 listing'],
      ['a rental linked to the home\'s New Jersey sale folder gets its own rental folder, and the sale one is left alone', { market: 'NJ', kind: 'rental', label: '12 Elm St', core: { address: '12 Elm St', city: 'Wall' }, drive_folder: NJR + '/Wall/12 Elm St' }, ['file:' + NJR + '/Wall/12 Elm St/a.pdf', NJRENT + '/9 Other Rd'], NJRENT + '/12 Elm St/2026 rental'],
      ['a sale linked to the home\'s New Jersey rental folder, the other way round', { market: 'NJ', label: '12 Elm St', core: { address: '12 Elm St', city: 'Wall' }, asana: { fields: { '📍 City/Hood': 'Wall' } }, drive_folder: NJRENT + '/12 Elm St' }, ['file:' + NJRENT + '/12 Elm St/a.pdf', NJR + '/Wall/9 Other Rd'], NJR + '/Wall/12 Elm St/2026 listing']
    ]) {
      const from = x.drive_folder || HOME, r = await fresh(dirs, world([lst(x)]));
      check('fresh: ' + what, [r.req.status, r.req.message, r.p.drive_folder, r.p.scan.fresh && r.p.scan.fresh.earlierUrl, r.p.scan.fresh && r.p.scan.fresh.own], ['done', null, want, url(from), true]);
    }
    {
      const r = await fresh(OLD, world([lst()]), { asked_at: '2027-01-01T03:00:00Z' });
      check('fresh: the year is the New York year it was asked in', r.p.drive_folder, FRESH);
    }
    /* the year folder: adopted while clean, else the next number */
    {
      const n = async (dirs, rows) => { const r = await fresh(OLD.concat(dirs), world([lst()].concat(rows || []))); return r.req.status === 'done' ? r.p.drive_folder : r.req.message; };
      const own = (id, folder, x) => lst(Object.assign({ id, asana_gid: 'g' + id, drive_folder: folder, stage: 'Sold', created_at: '2020-01-01T00:00:00Z' }, x || {}));
      check('year folder: an empty one, or one with only starter folders, is adopted', [await n([FRESH]), await n([FRESH + '/Photos/1 Raw'])], [FRESH, FRESH]);
      check('year folder: one with a file, one spelled another way, or one a listing is linked to: the next number', [await n(['file:' + FRESH + '/a.pdf']), await n([HOME + '/2026 LISTING']), await n([FRESH], [own('o1', FRESH)]), await n(['file:' + FRESH + '/a.pdf', 'file:' + FRESH + ' 2/a.pdf'])], [FRESH + ' 2', FRESH + ' 2', FRESH + ' 2', FRESH + ' 3']);
      check('year folder: nine and no more', await n([''].concat([2, 3, 4, 5, 6, 7, 8, 9]).map(k => 'file:' + FRESH + (k ? ' ' + k : '') + '/a.pdf')), 'There are already nine folders for 2026 here. Ask Matt.');
      // a person makes the folder in the instant between the look and the mkdir
      const real = fs.mkdirSync; let raced = 0;
      fs.mkdirSync = function (p) { if (!raced && path.basename(String(p)) === '2026 listing') { raced++; real.call(fs, p); fs.closeSync(fs.openSync(path.join(p, 'theirs.pdf'), 'w')); } return real.apply(fs, arguments); };
      const race = await fresh(OLD, world([lst()])); fs.mkdirSync = real;
      check('year folder: made by a person in that instant, with a file in it: left alone, the next number', [raced, race.p.drive_folder], [1, FRESH + ' 2']);
    }
    /* already on this year's folder */
    {
      const on = await fresh(OLD.concat('file:' + FRESH + '/a.pdf'), world([lst({ drive_folder: FRESH })]));
      check('already on this year\'s folder: nothing is made or written, and it ends as done', [on.req.status, on.made, on.db.calls.filter(c => c[1] === 'properties').length, on.req.result.path], ['done', [], 0, FRESH]);
      const other = at => lst({ id: 'pB', asana_gid: 'gB', stage: 'Sold', drive_folder: FRESH, created_at: at });
      const older = await fresh(OLD.concat('file:' + FRESH + '/a.pdf'), world([lst({ drive_folder: FRESH }), other('2026-02-01T00:00:00Z')]));
      check('shared with an older listing (linked by hand): the next one is made for this one, and the older keeps its own', [older.p.drive_folder, older.p.scan.fresh.earlierUrl], [FRESH + ' 2', url(FRESH)]);
      const newer = await fresh(OLD.concat('file:' + FRESH + '/a.pdf'), world([lst({ drive_folder: FRESH }), other('2026-12-20T00:00:00Z')]));
      check('shared with a newer listing: this is the one it was made for, so nothing is made', [newer.req.status, newer.made], ['done', []]);
    }
    /* who gets none */
    {
      for (const st of ['Pitch', 'Live', 'Accepted offer', 'In contract', 'Sold', 'Rented', 'Off market', 'Archived']) { const r = await fresh(OLD, world([lst({ stage: st })])); check('refused at ' + st, [nothing(r), r.req.message], [['failed', [], HOME, 0], NOT_PREP]); }
      const buy = await fresh(OLD, world([lst({ side: 'buy' })])), dev = await fresh(OLD, world([lst({ dev_project_id: 'd1' })])), devPl = await fresh(OLD, world([lst()], { places: [{ id: 'plA', dev_project_id: 'd1' }] }));
      check('refused: our own purchase, a development\'s, a house on a development\'s place', [nothing(buy), nothing(dev)[0], dev.req.message, devPl.req.message], [['failed', [], HOME, 0], 'failed', 'Developments and their houses are made by hand.', 'Developments and their houses are made by hand.']);
      const gone = await fresh(OLD, world([])), none = await fresh(OLD, world([lst()]), { property_id: null });
      check('refused: a listing that is gone, or a request that names none', [gone.req.message, gone.made, none.req.message, none.made], ['The listing isn\'t there any more.', [], 'The listing isn\'t there any more.', []]);
      const PIECE = 'A piece is being made for this listing. Nothing was changed. Try again when it is done.';
      for (const st of ['waiting', 'working']) { const r = await fresh(OLD, world([lst()], { piece_requests: [{ id: 'q', property_id: 'pA', status: st }] })); check('refused while a piece is ' + st, [nothing(r), r.req.message], [['failed', [], HOME, 0], PIECE]); }
      const FILES = 'Files are being sorted into this listing\'s folder. Nothing was changed. Try again in a few minutes.';
      for (const st of ['waiting', 'working']) { const r = await fresh(OLD, world([lst()], { file_marks: [{ id: 'm', property_id: 'pA', status: st }] })); check('refused while added files are ' + st, [nothing(r), r.req.message], [['failed', [], HOME, 0], FILES]); }
      check('added files already sorted stop nothing', (await fresh(OLD, world([lst()], { file_marks: [{ id: 'm', property_id: 'pA', status: 'done' }, { id: 'n', property_id: 'pA', status: 'failed' }] }))).req.status, 'done');
      check('a finished piece stops nothing', (await fresh(OLD, world([lst()], { piece_requests: [{ id: 'q', property_id: 'pA', status: 'done' }] }))).req.status, 'done');
      const Tq = world([lst()]), late = await fresh(OLD, Tq, null, { db: { onUpdate: (t, m, patch, T) => { if (t === 'folder_requests' && patch.result && patch.result.partial) T.piece_requests.push({ id: 'q', property_id: 'pA', status: 'waiting' }); } } });
      check('a piece asked for just before the link: refused, still on the old folder, and the empty folder is adopted the next time', [late.req.status, late.req.message, late.p.drive_folder, (Tq.piece_requests.length = 0, (await run(late.root, Tq, ask(), NOW)).req.status), Tq.properties[0].drive_folder, fs.readdirSync(path.join(late.root, ...HOME.split('/'))).filter(n => /^2026/.test(n))], ['failed', PIECE, HOME, 'done', FRESH, ['2026 listing']]);
    }
    /* a linked folder that is not this home's own */
    {
      const wrong = await fresh(['file:' + NYB + '/1 Test St/a.pdf'], world([lst({ drive_folder: NYB + '/1 Test St' })]));
      check('a linked building folder is not a unit\'s: a stop in words', [wrong.req.message, wrong.made], ['The folder this listing is linked to isn\'t where the standard keeps a sale: ' + NYB + '/1 Test St. Nothing was made. Ask Matt.', []]);
      const paper = await fresh([HOME + '/Offers'], world([lst({ drive_folder: HOME + '/Offers' })]));
      check('a paperwork folder is a stop', [paper.req.status, paper.made], ['failed', []]);
      const lost = await fresh([], world([lst()]));
      check('a linked folder that is not on the drive is a stop', [lost.req.message, lost.made], ['The folder for this address could not be found on the drive. Ask Matt.', []]);
      const HOLDS = p => 'This folder holds other homes too: ' + p + '. Nothing was made. Ask Matt to make this one by hand.';
      const nb = x => Object.assign(lst({ id: 'pN', asana_gid: 'gN', stage: 'Live', core: { address: '1 Test St', unit: '9Z' }, drive_folder: HOME + '/Sub' }), x || {});
      const held = await fresh(OLD.concat(HOME + '/Sub'), world([lst(), nb()])), pitch = await fresh(OLD, world([lst()], { pitches: [{ id: 'pt', market: 'NYC', drive_folder: HOME, folder_state: 'linked', core: { address: '9 Other St', unit: '1' } }] }));
      check('another home\'s listing inside it, or another home\'s pitch on it: a stop', [held.req.message, held.made, pitch.req.message], [HOLDS(HOME), [], HOLDS(HOME)]);
      const ok = await fresh(OLD.concat(HOME + '/Sub'), world([lst(), nb({ folder_state: 'broken' }), lst({ id: 'pS', stage: 'Sold', core: { address: '1 Test Street', unit: 'Apt 4a' } })]));
      check('a broken link of another home, and this home\'s own older listing, stop nothing', ok.req.status, 'done');
      const bld = x => lst(Object.assign({ label: '300 Bare Ave', core: { address: '300 Bare Ave' }, drive_folder: NYB + '/300 Bare Ave' }, x));
      const flats = await fresh([NYB + '/300 Bare Ave/PHB'], world([bld()])), house = await fresh([NYB + '/300 Bare Ave/Photos', 'file:' + NYB + '/300 Bare Ave/a.pdf'], world([bld()]));
      check('New York with no unit: a building that holds apartments is a stop; a house is not', [flats.req.message, flats.made, house.p.drive_folder], [HOLDS(NYB + '/300 Bare Ave'), [], NYB + '/300 Bare Ave/2026 listing']);
      const many = Array.from({ length: 1200 }, (_, i) => lst({ id: 'm' + i, asana_gid: 'm' + i, core: { address: (i + 2) + ' Far St', unit: '1' }, drive_folder: NYB + '/' + (i + 2) + ' Far St/1' })).concat(nb());
      check('more than a thousand listings: the last one still counts', (await fresh(OLD.concat(HOME + '/Sub'), world([lst()].concat(many)))).req.message, HOLDS(HOME));
    }
    /* no linked folder: the one at the rule's path, a safely similar one, or a plain folder */
    {
      const free = x => lst(Object.assign({ drive_folder: null, folder_state: 'unlinked' }, x));
      const exact = await fresh(OLD, world([free()]));
      check('no link: the old folder at the rule\'s path holds the new one; its own link is the earlier one, not "own"', [exact.p.drive_folder, exact.p.scan.fresh], [FRESH, { since: '2026-12-21T15:00:05.000Z', earlierUrl: url(HOME) }]);
      for (const st of ['unlinked', 'broken']) { const r = await fresh(OLD, world([lst({ folder_state: st, drive_folder: NYB + '/Old/1' })])); check('a folder left on a row marked ' + st + ' is no base and no "own", and is still replaced', [r.p.drive_folder, r.p.folder_state, 'own' in r.p.scan.fresh], [FRESH, 'linked', false]); }
      const far = NYB + '/1 East Test Street', E = { label: '1 E Test St - 4A', core: { address: '1 E Test St', unit: '4A' } };
      const like = await fresh(['file:' + far + '/4A/a.pdf'], world([free(E)]));
      check('no link: a single similar folder that is safely this home holds the new one', [like.req.status, like.p.drive_folder], ['done', far + '/4A/2026 listing']);
      const LOOKS = (p, n) => 'There is a folder that looks like this home: ' + p + '. Nothing was made. If it is this home, ask Matt to rename it to ' + n + ', then try again. If it is another home, ask Matt to make this folder by hand.';
      const NJf = x => free(Object.assign({ market: 'NJ', label: '19 Colts Gait Ln', core: { address: '19 Colts Gait Ln', city: 'Colts Neck' }, asana: { fields: { '📍 City/Hood': 'Colts Neck' } } }, x));
      const apo = await fresh(['file:' + NJR + '/Colts Neck/19 Colt\'s Gait Ln/a.pdf'], world([NJf(), NJf({ id: 'pS', stage: 'Sold', asana_gid: 'gS', core: { address: '19 Colt\'s Gait Ln', city: 'Colts Neck' }, drive_folder: NJR + '/Colts Neck/19 Colt\'s Gait Ln', folder_state: 'linked' })]));
      check('no link: the apostrophe pair is one home, with the closed listing under the other spelling on it', apo.p.drive_folder, NJR + '/Colts Neck/19 Colt\'s Gait Ln/2026 listing');
      const town = await fresh(['file:' + NJR + '/Wall/19 Colts Gait Ln/a.pdf', NJR + '/Colts Neck/1 A St'], world([NJf()]));
      check('no link: the same street in another town is a stop that names the rule\'s name', [town.req.message, town.made], [LOOKS(NJR + '/Wall/19 Colts Gait Ln', '19 Colts Gait Ln'), []]);
      const two = await fresh(['file:' + NJR + '/Colts Neck/19 Colt\'s Gait Ln/a.pdf', 'file:' + NJR + '/Wall/19 Colts Gait Ln/a.pdf'], world([NJf()]));
      check('no link: two similar folders are a stop', [two.req.status, two.made], ['failed', []]);
      const rent = () => NJf({ kind: 'rental' }), noTown = await fresh(['file:' + NJRENT + '/19 Colt\'s Gait Ln/a.pdf'], world([rent()])), withTown = await fresh(['file:' + NJRENT + '/19 Colt\'s Gait Ln, Colts Neck NJ/a.pdf'], world([rent()]));
      check('no link: a similar New Jersey rental folder must name the town', [noTown.req.status, noTown.made, withTown.p.drive_folder], ['failed', [], NJRENT + '/19 Colt\'s Gait Ln, Colts Neck NJ/2026 rental']);
      const oth = await fresh(['file:' + NJR + '/Colts Neck/19 Colts Gait Ln/a.pdf', NJRENT + '/9 Other Rd'], world([rent()]));
      check('no link: a rental whose home was sold before: the sale folder is not a similar one; a plain rental folder, with no fresh mark', [oth.req.status, oth.p.drive_folder, oth.p.scan], ['done', NJRENT + '/19 Colts Gait Ln', { folderUrl: url('19 Colts Gait Ln') }]);
    }
    /* "Make its folder" says when a fresh one could go inside the folder it stopped at */
    {
      const free = x => lst(Object.assign({ drive_folder: null, folder_state: 'unlinked' }, x)), plain = { fresh_folder: false };
      const a = await fresh(OLD, world([free()]), plain);
      check('a plain ask still stops at the old folder, and stores it for the card', [a.req.status, /already a folder here/.test(a.req.message), a.made, a.req.result], ['failed', true, [], { existing: HOME }]);
      const live = await fresh(OLD, world([free({ stage: 'Live' })]), plain), held = await fresh(OLD, world([free(), lst({ id: 'pN', core: { address: '9 Other St' } })]), plain), nodeal = await fresh(OLD, world([]), { fresh_folder: false, property_id: null });
      // the fresh ask that follows and fails keeps the folder, so the card still has its button
      const busy = { piece_requests: [{ id: 'q', property_id: 'pA', status: 'waiting' }] }, b = await fresh(OLD, world([free()], busy));
      check('a fresh ask for a listing with no link, refused: the folder is kept', [b.req.status, b.req.message, b.made, b.req.result], ['failed', 'A piece is being made for this listing. Nothing was changed. Try again when it is done.', [], { existing: HOME }]);
      const Tl = world([free()]), late = await fresh(OLD, Tl, null, { db: { onUpdate: (t, m, patch, T) => { if (t === 'folder_requests' && patch.result && patch.result.partial) T.piece_requests.push({ id: 'q', property_id: 'pA', status: 'waiting' }); } } });
      check('refused after its folder was made: the same', [late.req.status, late.req.result], ['failed', { existing: HOME }]);
      const linkd = await fresh(OLD, world([lst()], busy));
      check('a linked listing\'s failed ask has nothing to keep', [linkd.req.status, linkd.req.result], ['failed', null]);
      check('it stores nothing past Prep, for a folder another home is on, or with no listing', [live.req.result, held.req.result, nodeal.req.result], [null, null, null]);
    }
    /* someone changes the listing meanwhile */
    {
      const RELINK = 'The listing\'s folder was changed while this was being made, so it was left alone. Try again.';
      const go = async (change) => { const T = world([lst()]), root = drive(OLD), req = request(T, ask()), w = maker(root, T, NOW); const sel = w.db.select; let n = 0; w.db.select = async function (t, m) { if (t === 'properties' && m && m.id === 'pA' && ++n === 2) change(T.properties[0]); return sel.apply(this, arguments); }; await w.m.runOne(); return [T.folder_requests.find(x => x.id === req.id).message, T.properties[0].drive_folder]; };
      check('relinked meanwhile: left alone, in words', await go(p => { p.drive_folder = NYB + '/Elsewhere/1'; p.version++; }), [RELINK, NYB + '/Elsewhere/1']);
      check('unlinked meanwhile: left alone too', await go(p => { p.drive_folder = null; p.version++; }), [RELINK, null]);
      check('moved out of Prep meanwhile: not linked', await go(p => { p.stage = 'Live'; p.version++; }), [NOT_PREP, HOME]);
      const T1 = world([lst()]), c1 = await fresh(OLD, T1, null, { db: { conflicts: 1 } }), T2 = world([lst()]), c2 = await fresh(OLD, T2, null, { db: { conflicts: 2 } });
      check('one conflict is read again; two end in words, with no line in the log', [c1.p.drive_folder, T1.changes.length, c2.req.message, c2.p.drive_folder, T2.changes.length], [FRESH, 2, RELINK, HOME, 0]);
    }
    /* the app stops partway: each request is taken back and finishes */
    {
      const T = world([lst()]), r = await fresh(OLD, T, null, { db: { onInsert: t => { if (t === 'changes') throw new Error('stopped'); } } });
      check('stopped between the link and its log lines: left working, with what is needed on the request', [r.req.status, r.p.drive_folder, T.changes.length, r.req.result.partial, r.req.result.was, r.req.result.from, r.req.result.base], ['working', FRESH, 0, true, HOME, HOME, HOME]);
      T.properties[0].stage = 'Live'; Object.assign(r.req, { status: 'waiting' });
      const again = maker(r.root, T, NOW); await again.m.runOne();
      const kept2 = T.changes.slice();
      check('taken back: the lines are put in and it is done, though the listing has left Prep; nothing is linked or made again', [r.req.status, T.changes.map(c => [c.field, c.new_value]), again.db.calls.filter(c => c[1] === 'properties').length], ['done', [['drive_folder', FRESH], ['photo_order', { hero: null, order: [] }]], 0]);
      { const mem = T.members, n = T.changes.length; T.members = []; T.changes.length = 0; Object.assign(r.req, { status: 'waiting', result: { partial: true, path: FRESH, url: url(FRESH), from: HOME, was: HOME, base: HOME } }); await again.m.runOne();
        check('who asked: a listing on its new folder already is finished, though whoever asked has left', [r.req.status, T.changes.length > 0], ['done', true]); if (mem) T.members = mem; else delete T.members; if (T.changes.length !== n) { T.changes.length = 0; for (const c of kept2) T.changes.push(c); } }
      Object.assign(r.req, { status: 'waiting', result: { partial: true, path: FRESH, url: url(FRESH), from: HOME, was: HOME, base: HOME, picks: { hero: 'Photos/2 Edits/a.jpg', order: [] } } }); await again.m.runOne();
      check('taken back once more: no line is written twice', T.changes.length, 2);
      {
        const LOG = { onInsert: t => { if (t === 'changes') throw new Error('stopped'); } };
        const Tb = world([lst()]), root = drive(OLD); let clock = Date.parse('2026-12-21T15:00:05Z');
        const w = maker(root, Tb, { now: () => new Date(clock), db: LOG }), rq = request(Tb, ask()), get = () => Tb.folder_requests.find(x => x.id === rq.id), seen = [];
        for (let i = 0; i < 5; i++) { await w.m.runAll(); seen.push(get().status); clock += 11 * 60 * 1000; }
        check('it is taken back by itself, and after three tries it ends, in words', [seen, get().message, Tb.properties[0].drive_folder], [['working', 'working', 'failed', 'failed', 'failed'], 'The fresh folder is made and the listing is on it, but the last step did not finish. Ask Matt.', FRESH]);
        const Tc = world([lst()]), rootC = drive(OLD); let c2 = Date.parse('2026-12-21T15:00:05Z'), down = true;
        const wc = maker(rootC, Tc, { now: () => new Date(c2), db: { onInsert: t => { if (t === 'changes' && down) throw new Error('stopped'); } } }), qc = request(Tc, ask());
        await wc.m.runAll(); down = false; await wc.m.runAll(); const early = Tc.folder_requests.find(x => x.id === qc.id).status; c2 += 11 * 60 * 1000; await wc.m.runAll();
        check('it finishes on the next try: the log lines are in, the request is done', [early, Tc.folder_requests.find(x => x.id === qc.id).status, Tc.changes.length], ['working', 'done', 2]);
      }
      const T2 = world([lst()]), mid = drive(OLD.concat(FRESH + '/Photos')), r2 = await run(mid, T2, ask({ result: { partial: true, path: FRESH, url: null, from: HOME, was: HOME, base: HOME } }), NOW);
      check('stopped before the link: the empty folder is adopted', [r2.req.status, T2.properties[0].drive_folder], ['done', FRESH]);
    }
    /* Asana's Drive Link */
    {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-swf-')), sw = path.join(dir, 'folder-asana.json'); fs.writeFileSync(sw, JSON.stringify({ on: true, only: [] }));
      const DF = '🛜 Google Drive Link';
      const go = async (filled, o, T0) => { const calls = [], call = async (m, p, b) => { calls.push(m); if (/subtasks/.test(p)) return [{ gid: 's', name: 'Create New Folder in Teams Files', completed: false }]; if (m === 'GET' && filled === 'down') throw new Error('Asana couldn\'t be reached'); return m === 'GET' ? { custom_fields: [{ gid: 'f', name: DF, resource_subtype: 'text', text_value: filled }] } : (calls.put = b, {}); };
        const r = await fresh(OLD, T0 || world([lst()]), null, Object.assign({ switchFile: sw, realStep: true, callFn: () => call }, o)); return [r.req.status, calls.join(), calls.put ? Object.values(calls.put.data.custom_fields)[0] : null]; };
      check('Asana: a field that is blank, or holds the old folder, gets the new link: one read and one write', [await go(''), await go(url(HOME) + '?usp=sharing')], Array(2).fill(['done', 'GET,PUT', url(FRESH)]));
      check('Asana: a field that holds another folder is left', await go('https://drive.google.com/drive/folders/someoneelse99'), ['done', 'GET', null]);
      check('Asana: no answer is a note, not a failure', await go('down'), ['done', 'GET', null]);
      check('Asana: with no Drive id nothing is asked or written', await go('', { noLink: true }), ['done', '', null]);
      check('Asana: a listing with no task', await go('', null, world([lst({ asana_gid: null })])), ['done', '', null]);
      const off = await fresh(OLD, world([lst()]));
      check('Asana: with the switch off it is never called', off.steps.length, 0);
      check('fresh: with no Drive id the listing is still linked, and the scan says what is known', [(await fresh(OLD, world([lst()]), null, { noLink: true })).p.scan], [{ folderUrl: null, fresh: { since: '2026-12-21T15:00:05.000Z', earlierUrl: null, own: true } }]);
    }
    check('fresh: no rename, remove, copy or file write ever ran', forbidden, []);
  }

  /* ---------- the Asana switch (folder-asana.json) ---------- */
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-sw-')), sw = path.join(dir, 'folder-asana.json');
    const put = j => fs.writeFileSync(sw, JSON.stringify(j));
    const dealT = () => { const T = baseTables(); T.properties.push(NJdeal({ market: 'FL', label: '9 Palm Way', asana_gid: 'g1' })); T.places.push(Object.assign({}, placeRow, { market: 'FL' })); return T; };
    const cases = [
      ['on:false, only:[]', { on: false, only: [] }, false],
      ['on:true', { on: true, only: [] }, true],
      ['on:false, only:[another gid]', { on: false, only: ['g9'] }, false],
      ['on:false, only:[this gid]', { on: false, only: ['g1'] }, true]
    ];
    for (const [what, j, runs] of cases) {
      put(j);
      const T = dealT(), r = await run(drive(), T, { market: 'FL', address: '9 Palm Way', property_id: 'p1' }, { switchFile: sw });
      check('switch ' + what + ': the Asana step ' + (runs ? 'runs' : 'never runs'), [r.req.status, r.steps.length], ['done', runs ? 1 : 0]);
      if (runs) check('switch ' + what + ': it is given the task and the link', [r.steps[0].taskGid, /^https/.test(r.steps[0].url)], ['g1', true]);
      if (!runs) check('switch ' + what + ': the result has no Asana note', r.req.result.asana, null);
    }
    // the file is re-read on each request
    const root = drive(), T = dealT(), mk2 = maker(root, T, { switchFile: sw });
    put({ on: false, only: [] });
    request(T, { market: 'FL', address: '9 Palm Way', property_id: 'p1' });
    await mk2.m.runOne();
    const first = mk2.steps.length;
    T.properties[0].drive_folder = null; T.properties[0].folder_state = 'unlinked';
    put({ on: true, only: [] });
    request(T, { market: 'FL', address: '9 Palm Way', property_id: 'p1' });
    await mk2.m.runOne();
    check('the switch file is re-read on each request (off, then on)', [first, mk2.steps.length], [0, 1]);
    check('a missing or unreadable folder-asana.json means off', [readSwitch(path.join(dir, 'nope.json')), (fs.writeFileSync(path.join(dir, 'bad.json'), '{oops'), readSwitch(path.join(dir, 'bad.json')))], [{ on: false, only: [] }, { on: false, only: [] }]);
    // the folder step (0070): once the folder is made, linked and in Asana's Drive Link, the step is looked for, once a minute, until Asana has made it
    put({ on: true, only: [] });
    {
      const SW = { on: true, markets: ['NYC', 'NJ'] }, home = (m, o) => { const T = dealT(); Object.assign(T.properties[0], { market: m }, o); T.places[0].market = m; return T; };
      const rig = async (T, ans, o) => {
        const asked = [], clock = { t: Date.parse('2026-12-28T17:00:00Z') };
        const r = await run(drive(), T, Object.assign({ market: T.properties[0].market, address: '9 Palm Way', town: 'Rumson', property_id: 'p1', asked_at: '2026-12-28T16:59:00Z' }, (o || {}).req), Object.assign({ switchFile: sw, callFn: () => (() => {}), now: () => new Date(clock.t),
          stepSwitch: () => (o && o.sw) || SW, find: async (c, a) => { asked.push(a.taskGid); const x = ans[Math.min(asked.length, ans.length) - 1]; if (x === 'down') throw new Error('Asana couldn\'t be reached'); return x; } }, o));
        const rpc = []; r.db.rpc = async (n, a) => { rpc.push([n, a]); return { id: 'w1' }; };
        return { r, asked, rpc, look: async min => { clock.t += min * 60000; await r.m.lookSteps(); }, reads: () => r.db.reads.length };
      };
      const HIT = { step: { gid: '77', name: 'Create New Folder in Teams Files' } };
      let g = await rig(home('NYC'), [{ wait: true }, 'down', HIT]); const before = g.reads();
      check('folder step: nothing is ticked while the folder is being made', [g.r.req.status, g.asked.length, g.rpc.length], ['done', 0, 0]);
      await g.look(0); await g.look(0.25); check('folder step: asked at once, then once a minute', g.asked, ['g1']);
      await g.look(1); await g.look(1); await g.look(1); await g.look(1);
      check('folder step: Asana away is asked again; once the step is there it is queued once, and the wait ends', [g.asked.length, g.rpc], [3, [['queue_folder_step', { p_property: 'p1', p_gid: '77', p_name: 'Create New Folder in Teams Files' }]]]);
      check('folder step: the wait reads nothing from the database', g.reads() - before, 0);
      g = await rig(home('NYC'), [{ wait: true }]); for (let i = 0; i < 40; i++) await g.look(1); check('folder step: after half an hour it stops asking', [g.asked.length, g.rpc.length], [30, 0]);
      g = await rig(home('NYC'), [{ no: 'more than one open folder step' }]); await g.look(0); await g.look(1); check('folder step: a doubt is left alone at once', [g.asked.length, g.rpc.length], [1, 0]);
      for (const [what, T, o] of [['Florida has no checklist', home('FL'), { sw: { on: true, markets: ['NYC', 'NJ', 'FL'] } }], ['the switch is off', home('NYC'), { sw: { on: false, markets: [] } }], ['a market the switch leaves out', home('NYC'), { sw: { on: true, markets: ['NJ'] } }],
        ['a listing with no Asana task', home('NYC', { asana_gid: null }), {}], ['no Drive link yet', home('NYC'), { noLink: true }]]) { g = await rig(T, [HIT], o); await g.look(0); await g.look(1); check('folder step: never looked for: ' + what, [g.r.req.status, g.asked.length], ['done', 0]); }
    }
    const nodeal = await run(drive(), baseTables(), { market: 'FL', address: '12 Plain Ln' }, { switchFile: sw });
    check('a request with no deal writes nothing to Asana', [nodeal.steps.length, nodeal.req.status, nodeal.req.result && nodeal.req.result.asana], [0, 'done', null]);
    check('the maker names no Asana verb', /asana\.com|'(PUT|POST)'|\/stories/.test(fs.readFileSync(path.join(__dirname, '..', 'helper', 'folder-make.js'), 'utf8')), false);
  }

  /* ---------- a request to start a listing (0044, R6): switch off or a market it does not name, a folder only; on, the six steps ---------- */
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-fstart-')), sw = path.join(dir, 'folder-asana.json');
    fs.writeFileSync(sw, JSON.stringify({ on: true, only: [] }));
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
      { gid: 'fS', name: 'Listing Status', resource_subtype: 'enum', enum_options: opts('s', ['Active', 'In Prep to List', 'Lead']) }, { gid: 'fH', name: '🗓️ Pitch', resource_subtype: 'date' },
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
        if (/^\/sections\/[^/]+\/tasks/.test(p)) return ((o.open || {})[p.split('/')[2]] || []);
        if (/\/sections/.test(p)) return [{ gid: 'sec1', name: '🟡 In Prep to List' }, { gid: 'sec0', name: '🟠 Leads' }];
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
    /* the sync, made up: it makes the listing row for the task, in the place the folder step recorded, on the newest other listing's folder there (what the
       real one does: test-asana-sync.js, and the last checks of "comes back" below run the real one) */
    const syncMakes = (T, x) => {
      x = x || {};
      const f = async (gid, market) => {
        f.calls.push([gid, market]);
        if (!x.nothing && !x.unlinked) {
          const place = (T.places[T.places.length - 1] || {}).id || null;
          const from = T.properties.filter(p => place && p.place_id === place && p.side !== 'buy' && p.drive_folder && !/\/\d{4} (listing|rental)( \d)?$/.test(p.drive_folder)).sort((a, b) => (a.created_at < b.created_at ? 1 : -1))[0], folder = from ? from.drive_folder : null;
          T.properties.push({ id: 'new-' + gid, asana_gid: gid, market, side: 'list', stage: 'Prep', kind: 'sale', place_id: place, drive_folder: folder, folder_state: folder ? 'linked' : 'unlinked', version: 1, core: { address: '1 Test St' } });
          if (folder) T.changes.push({ id: 'sync-' + gid, property_id: 'new-' + gid, at: new Date(0).toISOString(), field: 'drive_folder', old_value: null, new_value: folder, source: 'Asana' });
        }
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
    // ---- a pitch (0072): one task in Leads and its row, and never a folder
    {
      const P = x => REQ(Object.assign({ pitch: true, pitch_on: '2027-01-05' }, x || {}));
      const lead = (gid, name, x) => Object.assign({ gid, name, completed: false, custom_fields: [{ name: 'Deal Side', display_value: 'List Side' }, { name: 'Sale/Rent', display_value: 'For Sale' }] }, x || {});
      const T = tables(), fake = asanaFake(), root = drive(), before = tree(root), r = await go(P(), T, fake, null, root), d = ((fake.posts()[0] || [])[2] || { data: { memberships: [{}], custom_fields: {} } }).data;
      check('pitch: one task in Leads with the Lead status and its day, its row, done', [r.req.status, r.req.step, r.req.listing_id === (T.properties[0] || {}).id, fake.posts().length, d.name, d.memberships[0].section, d.custom_fields.fS, d.custom_fields.fH, r.req.message],
        ['done', 'listing', true, 1, '1 Test St - 4A', 'sec0', 's2', { date: '2027-01-05' }, null]);
      check('pitch: no folder is made and none is named, on the drive, the row or the task', [newOnes(before, tree(root)), r.req.result.path, T.properties[0].drive_folder, d.custom_fields.fL, fake.puts().length, T.places.length], [[], undefined, null, undefined, 0, 0]);
      const off = [];
      for (const sw of [{ on: false }, { on: true, markets: ['NYC'], pitch: false }, { on: true, markets: ['NJ'] }]) {
        const f = asanaFake(), rt = drive(), was = tree(rt), q = await go(P(), tables(), f, { listing: { switch: () => sw } }, rt); off.push([q.req.status, q.req.message, f.calls.length, newOnes(was, tree(rt)).length]);
      }
      check('pitch: switched off, off for a pitch, or not on in the market: it fails and nothing is made, never a folder in its place', off,
        [['failed', S.pitchOff, 0, 0], ['failed', S.pitchOff, 0, 0], ['failed', 'Adding a pitch is not on for this market. Nothing was made.', 0, 0]]);
      const ls = asanaFake(), lr = await go(REQ(), tables(), ls, { listing: { switch: () => ({ on: true, markets: ['NYC'], pitch: false }) } });
      check('pitch: its own word off leaves a new listing as it was', [lr.req.status, ls.posts().length], ['done', 1]);
      const has = async (q, x) => { const T2 = tables(), f = asanaFake(x && x.asana), rt = drive(), was = tree(rt); Object.assign(T2, (x && x.T) || {}); const z = await go(q, T2, f, null, rt); return [z.req.status, z.req.message, z.req.task_gid, f.posts().length, newOnes(was, tree(rt)).length]; };
      const row = stage => ({ properties: [{ id: 'px', asana_gid: 'gx', market: 'NYC', side: 'list', stage, kind: 'sale', place_id: null, drive_folder: null, folder_state: 'unlinked', version: 1, core: { address: '1 Test Street', unit: '4A' } }] });
      check('pitch: the home is a pitch here already, or a listing already: said in words, nothing made', [await has(P(), { T: row('Pitch') }), await has(P(), { T: row('Live') }), await has(REQ(), { T: row('Pitch') })],
        [['failed', S.pitch, null, 0, 0], ['failed', S.taken, null, 0, 0], ['failed', S.pitch, null, 0, 0]]);
      check('pitch: its task is in Leads but Matt archived it here: said, and never "ready"', await has(P(), { T: { properties: [Object.assign(row('Archived').properties[0], { asana_gid: 'gl', stage_source: 'Matt' })] }, asana: { open: { sec0: [lead('gl', '1 Test St - 4A')] } } }),
        ['failed', 'Its task is in Asana, but this pitch was archived here. Ask Matt to bring it back.', 'gl', 0, 0]);
      check('pitch: a task made in Leads by hand a moment ago, not read yet, is taken, spelled another way too', [await has(P(), { asana: { open: { sec0: [lead('gl', '1 Test Street - 4A')] } } })], [['done', null, 'gl', 0, 0]]);
      check('pitch: never beside one it can\'t read: the unit unmarked, or its sides blank', [await has(P(), { asana: { open: { sec0: [lead('gl', '1 Test St 4A')] } } }), await has(P(), { asana: { open: { sec0: [lead('gl', '1 Test St - 4A', { custom_fields: [] })] } } })],
        [['failed', S.unclear, null, 0, 0], ['failed', S.unclear, null, 0, 0]]);
      const side = v => ({ custom_fields: [{ name: 'Deal Side', display_value: v[0] }, { name: 'Sale/Rent', display_value: v[1] }] });
      check('pitch: another unit, a buyer\'s, a rental, a [Duplicate] and a finished one are passed by', [await has(P(), { asana: { open: { sec0: [lead('a', '1 Test St - 9Z'), lead('b', '1 Test St - 4A', side(['Buy Side', 'For Sale'])), lead('c', '1 Test St - 4A', side(['Landlord', 'For Rent'])), lead('d', '1 Test St - 4A [Duplicate]'), lead('e', '1 Test St - 4A', { completed: true })] } } })],
        [['done', null, 'g-new', 1, 0]]);
      check('pitch and listing never make one home twice: a pitch stops at a task in In Prep, a listing at one in Leads', [await has(P(), { asana: { open: { sec1: [lead('gp', '1 Test St - 4A')] } } }), (await has(REQ(), { asana: { open: { sec0: [lead('gl', '1 Test St - 4A')] } } })).slice(0, 4)],
        [['failed', S.taken, null, 0, 0], ['failed', S.pitch, null, 0]]);
      check('pitch: a hundred open leads is too many to be sure: nothing is sent', (await has(P(), { asana: { open: { sec0: Array.from({ length: 100 }, (_, i) => lead('n' + i, (i + 10) + ' Elm St')) } } })).slice(0, 4), ['failed', S.crowded, null, 0]);
      // no answer from Asana: never said to be added, and asking again finds the first task
      const T3 = tables(), f3 = asanaFake({ post: () => { throw Object.assign(new Error('Asana answered 503'), { status: 503 }); } }), at = SYSNEW(), a = await go(P({ asked_at: at }), T3, f3);
      const f4 = asanaFake({ open: { sec0: [lead('first', '1 Test St - 4A')] } }), b = await go(P({ asked_at: at }), T3, f4), f5 = asanaFake();
      T3.folder_requests.pop(); T3.properties.length = 0; const c = await go(P({ asked_at: at }), T3, f5);
      check('pitch: no answer: it says so and is not marked added', [a.req.status, a.req.message, a.req.step], ['failed', S.maybe, 'sending']);
      check('pitch: asked again: the first task is found and taken; while it isn\'t there yet, nothing is sent', [b.req.status, b.req.task_gid, f4.posts().length, c.req.status, c.req.message, f5.posts().length], ['done', 'first', 0, 'failed', 'Look in Asana for this pitch\'s task before trying again. Ask Matt.', 0]);
      const no = asanaFake({ post: () => { throw Object.assign(new Error('Asana answered 400'), { status: 400 }); } }), n = await go(P(), tables(), no);
      check('pitch: plainly refused: back to no step, never "folder"', [n.req.status, n.req.message, n.req.step], ['failed', S.refused, null]);
      // Asana refuses the Point Person alone: the pitch is added once and the request says who to add; so when its row comes later, too
      const noPerson = () => { let n = 0; return asanaFake({ post: b => { if ('fP' in b.data.custom_fields) throw Object.assign(new Error('Asana answered 400'), { status: 400 }); return { gid: 'g-new' + (n++ || '') }; } }); };
      const TP = tables(), fp = noPerson(), rp = await go(P(), TP, fp), TQ = tables(), fq = noPerson(), rq = await go(P(), TQ, fq, { sync: { nothing: true } }), kept = (rq.req.result || {}).pointLeftOut;
      TQ.properties.push(Object.assign(row('Pitch').properties[0], { asana_gid: 'g-new' })); guard.on = true; await rq.m.finishTasks(); guard.on = false;
      check('pitch: Asana refuses only the point person: added once, done, and the person to add is named', [rp.req.status, rp.req.step, rp.req.message, rp.req.result.pointLeftOut, TP.properties.length, fp.posts().length], ['done', 'listing', null, PERSON, 1, 2]);
      check('pitch: and still named when its row comes later', [kept, TQ.folder_requests[0].status, TQ.folder_requests[0].result.pointLeftOut, fq.posts().length], [PERSON, 'done', PERSON, 2]);
      const T6 = tables(), f6 = asanaFake(), slow = await go(P(), T6, f6, { sync: { nothing: true } }), was6 = [slow.req.status, slow.req.step];
      T6.properties.push(Object.assign(row('Pitch').properties[0], { asana_gid: 'g-new' })); guard.on = true; await slow.m.finishTasks(); guard.on = false;
      { const TA = tables(), fa = asanaFake(), ra = await go(P(), TA, fa, { sync: { nothing: true } });
        TA.properties.push(Object.assign(row('Archived').properties[0], { asana_gid: 'g-new', stage_source: 'Matt' })); guard.on = true; await ra.m.finishTasks(); guard.on = false;
        check('pitch: its row comes later and is one archived here: said, never "ready"', [TA.folder_requests[0].status, TA.folder_requests[0].message], ['failed', 'Its task is in Asana, but this pitch was archived here. Ask Matt to bring it back.']);
        const TD = tables(), fd = asanaFake(); await run(drive(), TD, { market: 'NYC', address: '1 Test St', unit: '4A' }); TD.folder_requests.length = 0; TD.places.forEach(x => { x.dev_project_id = 'dv'; }); const rd = await go(P(), TD, fd);
        check('pitch: a home kept under a development is refused as a listing there is, and nothing is sent', [rd.req.status, rd.req.message, fd.posts().length], ['failed', 'Developments and their houses are made by hand.', 0]); }
      const q6 = T6.folder_requests[0]; check('pitch: its row comes later: it waits at the task, then is done with that row, with no folder and no second task', [was6, q6.status, q6.step, q6.listing_id, f6.posts().length, T6.properties[0].drive_folder], [['working', 'task'], 'done', 'listing', 'px', 1, null]);
    }
    // ---- with the folder switch on, the Drive link goes in the create call and is not filled again
    {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-fsw-')), swf = path.join(dir, 'folder-asana.json');
      fs.writeFileSync(swf, JSON.stringify({ on: true, only: [] }));
      const T = tables(), fake = asanaFake(), r = await go(REQ(), T, fake, { maker: { switchFile: swf } });
      check('listing: folder-asana on: the link is in the create call and is not filled again', [r.req.status, fake.posts()[0][2].data.custom_fields.fL === r.req.result.url, fake.puts().length], ['done', true, 0]);
      const T2 = tables(), f2 = asanaFake(), r2 = await go(REQ(), T2, f2, { maker: { switchFile: swf, noLink: true } });
      check('listing: no link ready at the post: the create call has none and there is nothing to fill afterwards', [r2.req.status, f2.posts()[0][2].data.custom_fields.fL, f2.puts().length], ['done', undefined, 0]);
    }
    // ---- a request put back by hand with its task
    {
      const T = tables(), fake = asanaFake({ tasks: { gx: { gid: 'gx', custom_fields: [] } } });
      const r = await go(REQ({ task_gid: 'gx', step: 'task', result: { partial: true, path: NYB + '/1 Test St/4A', url: 'https://u' } }), T, fake);
      check('resume: a row put back with its task reads the task, makes the folder and the listing, and never posts', [r.req.status, r.req.step, fake.posts().length, fake.taskReads().map(c => c[1]), r.req.listing_id], ['done', 'listing', 0, ['/tasks/gx'], 'new-gx']);
    }
    // ---- New Jersey and Florida (R11)
    {
      const NJ = x => REQ(Object.assign({ market: 'NJ', address: '12 Elm St', unit: null, town: 'Red Bank' }, x || {})), FL = x => NJ(Object.assign({ market: 'FL' }, x || {}));
      const elm = p => tree(p).filter(x => /Elm St/.test(x) && !/Photos|Floorplan/.test(x));
      const tabs = () => Object.assign(tables(), { dev_projects: [], pitches: [] });
      const listing = x => Object.assign({ id: 'px', asana_gid: 'gx', market: 'NJ', side: 'list', stage: 'Live', kind: 'sale', place_id: null, drive_folder: null, folder_state: 'unlinked', created_at: '2025-01-01T00:00:00Z', core: { address: '12 Elm St', city: 'Wall' }, asana: { name: '12 Elm St', fields: { '📍 City/Hood': 'Wall' } } }, x || {});
      const out = r => [r.req.status, r.req.message], NONE = f => f.posts().length;
      const place = [], posted = [];
      for (const [q, root] of [[NJ(), drive([NJR + '/Red Bank'])], [NJ({ type: 'rental' }), drive()], [FL({ type: 'rental' }), drive()], [FL(), drive()]]) {
        const f = asanaFake(), r = await go(q, tabs(), f, null, root);
        place.push([r.req.status, r.req.result && r.req.result.path, (r.req.result || {}).townLeftOut]); posted.push((f.posts()[0] || [])[2].data.custom_fields.fC);
      }
      check('R11: a New Jersey sale goes under its town; a New Jersey rental and Florida take the town for Asana only', [place, posted],
        [[['done', NJR + '/Red Bank/12 Elm St', undefined], ['done', NJRENT + '/12 Elm St', undefined], ['done', FLR + '/12 Elm St', undefined], ['done', FLR + '/12 Elm St', undefined]], ['c0', 'c0', 'c0', 'c0']]);
      { const f = asanaFake(), r = await go(NJ({ town: 'Breille' }), tabs(), f, null, drive([NJR + '/Red Bank'])); check('R11: a town whose folder can\'t be made stops before any task', [out(r)[0], /isn't on the list of New Jersey towns/.test(r.req.message), NONE(f), elm(r.root)], ['failed', true, 0, []]);
        const f2 = asanaFake(), r2 = await go(NJ({ town: 'Brielle' }), tabs(), f2, null, drive([NJR + '/Red Bank'])); check('R11: starting a listing in a new town makes the town\'s folder, then the one task', [r2.req.status, r2.req.result && r2.req.result.path, NONE(f2)], ['done', NJR + '/Brielle/12 Elm St', 1]); }
      for (const q of [NJ({ town: null }), NJ({ town: ' ', type: 'rental' }), FL({ town: null })]) {
        const f = asanaFake(), r = await go(q, tabs(), f, null, drive([NJR + '/Red Bank'])); check('R11: no town is refused: ' + q.market + ' ' + (q.type || 'sale'), [out(r), NONE(f), elm(r.root)], [['failed', 'The town is missing. Reload the page and fill it in.'], 0, []]);
      }
      // Asana has no Point Person field there, so the person chosen is kept on the listing itself
      { const who = p => [(p.core || {}).agentIds || null, p.drive_folder ? 'linked' : 'no folder'], lines = T => T.changes.filter(c => c.field === 'agentIds').map(c => [c.property_id, c.old_value, c.new_value, c.source]);
        for (const q of [NJ(), FL()]) {
          const T = tabs(), r = await go(q, T, asanaFake(), null, drive([NJR + '/Red Bank']));
          check('person: ' + q.market + ': the point person is the new listing\'s agent, with a change line of the app\'s own', [r.req.status, r.req.message, who(T.properties[0]), T.properties[0].core.address, lines(T)], ['done', null, [[PERSON], 'linked'], '1 Test St', [['new-g-new', null, [PERSON], 'Helper']]]);
        }
        const ny = tables(), n = await go(REQ(), ny, asanaFake()); check('person: New York\'s goes to Asana, and the listing is left alone', [n.req.status, who(ny.properties[0]), lines(ny)], ['done', [null, 'linked'], []]);
        // finished later, twice, or with agents there already
        const late = async (core, x) => { const T = tabs(), l = await go(FL(), T, asanaFake(), Object.assign({ sync: { nothing: true } }, x)); T.properties.push(listing({ id: 'late', asana_gid: 'g-new', market: 'FL', stage: 'Prep', version: 1, core: Object.assign({ address: '12 Elm St' }, core) })); await l.m.finishTasks(); return { T, l }; };
        const a = await late(); check('person: kept when the listing shows up later too', [a.l.req.status, who(a.T.properties[0]), lines(a.T).length], ['done', [[PERSON], 'linked'], 1]);
        Object.assign(a.T.folder_requests[0], { status: 'working', step: 'task', result: Object.assign({ partial: true }, a.T.folder_requests[0].result) });
        await a.l.m.recover(); await a.l.m.finishTasks();
        check('person: finished twice, it is saved once', [a.T.folder_requests[0].status, who(a.T.properties[0]), lines(a.T).length], ['done', [[PERSON], 'linked'], 1]);
        const got = []; for (const had of [['someone-else'], []]) { const b = await late({ agentIds: had }); got.push([b.l.req.status, b.T.properties[0].core.agentIds, lines(b.T).length]); }
        check('person: agents a person has set, or emptied, are never replaced', got, [['done', ['someone-else'], 0], ['done', [], 0]]);
        // someone saves the listing at the same moment: once is tried again on what is there now; for ever is a note, and the request is still done
        const race = n => { let k = 0; return { maker: { db: { onUpdate: (t, m, p, T) => { if (t === 'properties' && p.core && k++ < n) { const row = T.properties[0]; row.version++; row.core = Object.assign({}, row.core, { beds: k }); } } } } }; };
        const NOTE = 'The point person could not be saved on the listing. Add them on its Agents card.';
        const c1 = await late({}, race(1)); check('person: a save at the same moment is kept, and the person added to it', [c1.l.req.status, c1.l.req.message, c1.T.properties[0].core.beds, who(c1.T.properties[0])], ['done', null, 1, [[PERSON], 'linked']]);
        const c2 = await late({}, race(9)); check('person: when it cannot be saved the listing is still done, with its folder, and a note says so', [c2.l.req.status, c2.l.req.message, who(c2.T.properties[0]), lines(c2.T)], ['done', NOTE, [null, 'linked'], []]);
        const down = { maker: { db: { onUpdate: (t, m, p) => { if (t === 'properties' && p.core) throw new Error('database away'); } } } };
        const c3 = await late({}, down); check('person: nor does a database error stop it', [c3.l.req.status, c3.l.req.message], ['done', NOTE]);
        const hist = { maker: { db: { onInsert: (t, rows) => { if (t === 'changes' && rows.some(x => x.field === 'agentIds')) throw new Error('database away'); } } } };
        const c4 = await late({}, hist); check('person: saved, with only its change line lost: no note, for the person is there', [c4.l.req.status, c4.l.req.message, who(c4.T.properties[0])], ['done', null, [[PERSON], 'linked']]);
      }
      // a town Asana lacks
      { const f = asanaFake(), r = await go(FL({ town: 'Exampleton' }), tabs(), f);
        check('R11: a town Asana lacks: the task is made with the field blank, and the result names the town', [r.req.status, r.req.result.townLeftOut, 'fC' in f.posts()[0][2].data.custom_fields], ['done', 'Exampleton', false]);
        const T = tabs(), f2 = asanaFake(), r2 = await go(FL({ town: 'Exampleton' }), T, f2, { sync: { nothing: true } });
        const kept = r2.req.result.townLeftOut; T.properties.push(listing({ id: 'late', asana_gid: 'g-new', market: 'FL', stage: 'Prep', core: { address: '12 Elm St' } }));
        await r2.m.finishTasks();
        check('R11: and still names it when the listing shows up later', [kept, r2.req.status, r2.req.result.townLeftOut], ['Exampleton', 'done', 'Exampleton']);
      }
      // one street and number, two towns
      { const wall = NJR + '/Wall/12 Elm St', T = tabs(), f = asanaFake(); T.properties.push(listing({ drive_folder: wall, folder_state: 'linked' }));
        const root = drive([wall + '/Photos', NJR + '/Red Bank']), r = await go(NJ(), T, f, null, root);
        check('R11: two towns, a New Jersey sale: the other town\'s linked folder is passed over', [r.req.status, r.req.result.path, NONE(f), T.properties[0].drive_folder], ['done', NJR + '/Red Bank/12 Elm St', 1, wall]);
        const T2 = tabs(), f2 = asanaFake(); T2.properties.push(listing());
        const r2 = await go(NJ(), T2, f2, null, drive([wall + '/Photos', NJR + '/Red Bank']));
        check('R11: and an unlinked one still stops', [r2.req.status, /^There is a folder that looks like this home: .*Wall\/12 Elm St/.test(r2.req.message), NONE(f2)], ['failed', true, 0]);
        const T3 = tabs(), f3 = asanaFake(); T3.properties.push(listing({ drive_folder: wall, folder_state: 'linked' }));
        const r3 = await go(NJ({ town: 'Exampleton' }), T3, f3, null, drive([wall, NJR + '/Exampleton']));
        check('R11: two towns where Asana lacks the new one: a stop, nothing made', [out(r3), NONE(f3), elm(r3.root)], [['failed', 'Asana\'s City/Hood list has no Exampleton, and there is another home at this address. Ask Matt.'], 0, [wall + '/']]);
      }
      const TAKEN_TOWN = 'That listing already exists. If it is a home in another town, fill in City/Hood on its Asana task, wait a few minutes and try again.';
      const WHOSE = p => 'There is already a folder with files in it at ' + p + ', and it may belong to the home at this address in Wall. Nothing was made. Ask Matt to make this one by hand.';
      const SHARED = 'There is another home at this address in Wall, and they would share a folder. Ask Matt to make this one by hand.';
      for (const [q, had] of [[NJ({ type: 'rental' }), NJRENT + '/12 Elm St'], [FL(), FLR + '/12 Elm St']]) {
        const T = tabs(), f = asanaFake(); T.properties.push(listing({ market: q.market, kind: q.type === 'rental' ? 'rental' : 'sale', drive_folder: had, folder_state: 'linked' }));
        const r = await go(q, T, f, null, drive([had + '/Photos', had + '/Floorplan']));
        const T2 = tabs(), f2 = asanaFake(); T2.places.push({ id: 'pl', market: q.market, address: '12 Elm St', town: 'Wall', key: q.market + '|12 elm|' });
        const r2 = await go(q, T2, f2, null, drive([had + '/Photos']));
        check('R11: two towns, one folder (' + q.market + '): the by-hand stop, also when the first folder holds only starter folders, and for a home only its place names', [out(r), NONE(f), out(r2), NONE(f2)], [['failed', SHARED], 0, ['failed', SHARED], 0]);
      }
      // in New Jersey a rental and a sale are in different folders, so a home of the other kind shares none
      { const sale = NJR + '/Wall/12 Elm St', T = tabs(), f = asanaFake(); T.places.push({ id: 'pl', market: 'NJ', address: '12 Elm St', town: 'Wall', key: 'NJ|12 elm|' }); T.properties.push(listing({ place_id: 'pl', drive_folder: sale, folder_state: 'linked' }));
        const r = await go(NJ({ type: 'rental' }), T, f, null, drive([sale + '/Photos']));
        check('R11: a New Jersey rental where another town has a sale at the address: they share no folder, so it is made', [r.req.status, r.req.result && r.req.result.path, NONE(f)], ['done', NJRENT + '/12 Elm St', 1]);
        const T2 = tabs(), f2 = asanaFake(); T2.properties.push(listing({ drive_folder: sale, folder_state: 'linked' }));
        const r2 = await go(NJ({ type: 'rental', town: 'Exampleton' }), T2, f2, null, drive([sale + '/Photos']));
        check('R11: and still a stop when Asana lacks the new town', [out(r2), NONE(f2)], [['failed', 'Asana\'s City/Hood list has no Exampleton, and there is another home at this address. Ask Matt.'], 0]);
        const T3 = tabs(), f3 = asanaFake(), had = FLR + '/12 Elm St'; T3.properties.push(listing({ market: 'FL', drive_folder: had, folder_state: 'linked' }));
        check('R11: in Florida both kinds are in one folder: a rental against a sale stops', [out(await go(FL({ type: 'rental' }), T3, f3, null, drive([had + '/Photos']))), NONE(f3)], [['failed', SHARED], 0]);
      }
      // the sync would tie the new task to a listing whose town Asana never gave: said before anything is made
      { const T = tabs(), f = asanaFake(); T.properties.push(listing({ asana: { name: '12 Elm St', fields: {} } }));
        const r = await go(NJ(), T, f, null, drive([NJR + '/Red Bank'])); check('R11: a live listing whose town Asana never gave is the same listing, as the sync has it, and the way out is in the same line', [out(r), NONE(f), elm(r.root)], [['failed', TAKEN_TOWN], 0, []]);
        const T1 = tabs(); T1.properties.push(listing({ core: { address: '12 Elm St' }, asana: null }));
        check('R11: the same when the listing shows no town at all', out(await go(NJ(), T1, asanaFake(), null, drive([NJR + '/Red Bank']))), ['failed', TAKEN_TOWN]);
        const T2 = tabs(); T2.properties.push(listing({ market: 'NYC', core: { address: '12 Elm St' }, asana: null }));
        check('R11: New York keeps its words', out(await go(NJ({ market: 'NYC', town: null }), T2, asanaFake(), null, drive())), ['failed', 'That listing already exists.']); }
      // a folder already there with files in it, on no listing, when another town has a home at the address (R11)
      { const at = NJRENT + '/12 Elm St', other = () => { const t = tabs(); t.properties.push(listing()); return t; };
        const f = asanaFake(), r = await go(NJ({ type: 'rental' }), other(), f, null, drive([at + '/Old photos']));
        check('R11: a folder with files, on no listing, stops the ask when another town has a home there', [out(r), NONE(f), tree(r.root).filter(x => /2026/.test(x))], [['failed', WHOSE(at)], 0, []]);
        const f2 = asanaFake(), r2 = await go(NJ({ type: 'rental' }), tabs(), f2, null, drive([at + '/Old photos']));
        check('R11: with no other home known it is this home\'s, as before', [r2.req.status, r2.req.result.path], ['done', at + '/2026 rental']);
        const T3 = other(); T3.properties.push(listing({ id: 'mine', asana_gid: 'gm', stage: 'Rented', kind: 'rental', core: { address: '12 Elm St', city: 'Red Bank' }, asana: { name: '12 Elm St', fields: { '📍 City/Hood': 'Red Bank' } }, drive_folder: at, folder_state: 'linked' }));
        const r3 = await go(NJ({ type: 'rental' }), T3, asanaFake(), null, drive([at + '/Old photos']));
        check('R11: and so is one an earlier listing of this home is linked to', [r3.req.status, r3.req.result.path], ['done', at + '/2026 rental']);
        const own = NJR + '/Red Bank/12 Elm St', r4 = await go(NJ(), other(), asanaFake(), null, drive([own + '/Old photos']));
        check('R11: a sale\'s folder under this town\'s own folder says whose it is', [r4.req.status, r4.req.result.path], ['done', own + '/2026 listing']);
        const f5 = asanaFake({ tasks: { gx: { gid: 'gx', custom_fields: [] } } }), r5 = await go(NJ({ type: 'rental', task_gid: 'gx', step: 'task' }), other(), f5, null, drive([at + '/Old photos']));
        check('R11: a request worked again with its task made stops there too', out(r5), ['failed', WHOSE(at)]);
        const r6 = await go(NJ({ type: 'rental' }), other(), asanaFake(), null, drive([at + '/Photos']));
        check('R11: one that holds only empty starter folders is used, as before', [r6.req.status, r6.req.result && r6.req.result.path], ['done', at]);
      }
      // step 1's place: never the other town's, and never given this town's name (R11)
      { const T = tabs(), sale = NJR + '/Wall/12 Elm St'; T.places.push({ id: 'pl', market: 'NJ', address: '12 Elm St', town: null, key: 'NJ|12 elm|' });
        T.properties.push(listing({ place_id: 'pl', stage: 'Sold', drive_folder: sale, folder_state: 'linked' }));
        const r = await go(NJ(), T, asanaFake(), null, drive([sale + '/Photos', NJR + '/Red Bank']));
        check('R11: another town\'s place with no town of its own is left alone', [r.req.status, T.places.find(p => p.id === 'pl').town, T.places.filter(p => p.town === 'Red Bank').length], ['done', null, 1]); }
      { const T = tabs(), f = asanaFake(); T.properties.push(listing({ core: { address: '12 Elm St', city: 'Red Bank' }, asana: null }));
        const r = await go(NJ(), T, f, null, drive([NJR + '/Red Bank'])); check('R11: the same town is the same listing', [out(r), NONE(f)], [['failed', S.taken], 0]);
        const T2 = tabs(), f2 = asanaFake({ tasks: { gold: { gid: 'gold', custom_fields: [] } } });
        T2.folder_requests.push({ id: 'o', market: 'NJ', address: '12 Elm St', unit: null, town: null, type: 'resale', status: 'failed', step: 'task', task_gid: 'gold', start_listing: true, asked_at: '2026-12-10T10:00:00Z' });
        const r2 = await go(NJ(), T2, f2, null, drive([NJR + '/Red Bank'])); check('R11: asked twice, once with no town: one task', [r2.req.status, r2.req.task_gid, NONE(f2)], ['done', 'gold', 0]);
        const T3 = tabs(), f3 = asanaFake(); T3.folder_requests.push({ id: 'o', market: 'NJ', address: '12 Elm St', unit: null, town: 'Wall', type: 'resale', status: 'failed', step: 'task', task_gid: 'gold', start_listing: true, asked_at: '2026-12-10T10:00:00Z' });
        const r3 = await go(NJ(), T3, f3, null, drive([NJR + '/Red Bank'])); check('R11: an earlier request in another town is another home', [r3.req.status, r3.req.task_gid, NONE(f3)], ['done', 'g-new', 1]);
      }
      // a development's own house, whatever its unit says
      { const dev = { id: 'd1', slug: '304-union-ln', label: '304 Union Ln', market: 'NJ', status: 'active', archived_at: null, house_listing_id: 'h1' }, got = [];
        const T = (d, city) => { const t = tabs(); t.dev_projects.push(Object.assign({}, dev, d)); t.properties.push(listing({ id: 'h1', stage: 'Prep', dev_project_id: 'd1', core: { address: '304 Union Ln', unit: 'House 1', city } })); return t; };
        const ask = (u, t, not) => { const f = asanaFake(); return go(NJ({ address: '304 Union Ln', unit: u, different_from: not || [] }), t, f, null, drive([NJR + '/Red Bank'])).then(r => [r.req.status, r.req.message, NONE(f)]); };
        for (const u of [null, 'House 2', 'Unit 2', 'Lot 2', '2', 'B']) got.push(await ask(u, T({}, 'Red Bank')));
        check('R11: a development\'s house is refused whatever its unit says', got, got.map(() => ['failed', 'Developments and their houses are made by hand.', 0]));
        check('R11: also when the house\'s town isn\'t known; the same street in another town, once the person has said so, and a finished development, are let through', [(await ask(null, T({}, null)))[0], (await ask(null, T({}, 'Wall'), ['dev:d1', 'listing:h1'])).slice(0, 1), (await ask('9', T({ status: 'finished', archived_at: '2026-01-01T00:00:00Z' }, 'Red Bank')))[0]], ['failed', ['done'], 'done']);
      }
      // a development started from the form (R12): its own facts say its address and town, whatever its name is, before it has a house listing
      { const got = [], dev = (facts, d) => { const t = tabs(); t.dev_projects.push(Object.assign({ id: 'd9', slug: 'the-sample-house', label: 'The Sample House', market: 'NJ', status: 'active', archived_at: null, house_listing_id: null, facts }, d)); return t; };
        const ask = async (t, x) => { const f = asanaFake(), r = await go(NJ(Object.assign({ address: '14 Sample Ave', town: 'Red Bank' }, x)), t, f, null, drive([NJR + '/Red Bank', NJR + '/Wall'])); return [r.req.status, r.req.status === 'failed' ? r.req.message : null, NONE(f)]; };
        const F = { kind: 'sfh', homes: 1, address: '14 Sample Ave', town: 'Red Bank' }, no = ['failed', 'Developments and their houses are made by hand.', 0], yes = ['done', null, 1];
        got.push(await ask(dev(F)), await ask(dev(Object.assign({}, F, { homes: 2 })), { unit: 'House 2' }), await ask(dev(F), { town: 'Wall', different_from: ['dev:d9'] }), await ask(dev(F, { status: 'finished', archived_at: '2026-01-01T00:00:00Z' })));
        check('R12: a listing at a started development\'s own house is refused; in another town, once the person has said it is a different one, or once it is finished, it is let through', got, [no, no, yes, yes]);
      }
      // stopped while asking Asana: the same words with the market on, off, and after a restart
      { const got = [];
        for (const sw of [['NYC', 'NJ'], ['NYC'], []]) { const T = tabs(), f = asanaFake(), r = await go(NJ({ step: 'sending' }), T, f, { listing: { switch: () => ({ on: sw.length > 0, markets: sw }) } }); got.push([out(r), NONE(f)]); }
        const T = tabs(), f = asanaFake(), w = MAKER(drive(), T, f, { listing: { switch: () => ({ on: false, markets: [] }) } }); request(T, NJ({ step: 'sending', status: 'working', started_at: '2026-12-20T10:00:00Z' }));
        guard.on = true; await w.m.recover(); await w.m.runAll(); guard.on = false; got.push([[T.folder_requests[0].status, T.folder_requests[0].message], NONE(f)]);
        check('R11: stopped while asking Asana keeps its words, market on, off or after a restart', got, got.map(() => [['failed', S.maybe], 0]));
      }
      // the listing's own market must be the request's
      { const T = tabs(); T.properties.push(listing({ id: 'pm', stage: 'Prep', label: '12 Elm St' })); const got = [];
        for (const x of [{}, { fresh_folder: true }]) got.push((await run(drive([NJR + '/Wall']), T, Object.assign({ market: 'FL', type: 'resale', address: '12 Elm St', property_id: 'pm' }, x))).req.message);
        check('R11: a request for a listing in another market is refused', got, got.map(() => 'This listing is in a different market from the one that was asked for. Reload the page and try again.'));
      }
    }
    // ---- an earlier request's task is adopted while no listing holds it, and not after
    {
      const prior = x => Object.assign({ id: 'old1', market: 'NYC', address: '1 Test St', unit: '4A', type: 'resale', status: 'failed', step: 'task', task_gid: 'gold', start_listing: true, asked_at: '2026-12-10T10:00:00Z' }, x || {});
      const T = tables(), fake = asanaFake({ tasks: { gold: { gid: 'gold', custom_fields: [] } } }); T.folder_requests.push(prior());
      const r = await go(REQ(), T, fake);
      check('adopt: an earlier request\'s task is taken (never a second one): the task is saved on this row, then folder, sync, link, done', [r.req.status, r.req.task_gid, fake.posts().length, r.req.listing_id, r.req.result.usedTask], ['done', 'gold', 0, 'new-gold', true]);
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
      check('sending with no task (the request\'s own row): it may have been made, nothing made, no post', [r.req.status, r.req.message, fake.posts().length, tree(r.root).filter(x => /Test St/.test(x))], ['failed', S.maybe, 0, []]);
      // stopped at 'sending', then the app starts again: the same whatever the switch says by then, and it is never asked again
      const OFF = { on: false, markets: [] };
      for (const [what, x] of [['switched off', { listing: { switch: () => OFF } }], ['on for another market only', { listing: { switch: () => ({ on: true, markets: ['FL'] }) } }], ['still on', {}], ['with no start-listing set up at all', { maker: { listing: null } }]]) {
        const Ts = tables(), fs1 = asanaFake(), root = drive(), w = MAKER(root, Ts, fs1, x), kept = { partial: true, path: NYB + '/1 Test St/4A', url: 'https://u' };
        Ts.folder_requests.push(Object.assign({ id: 'st', type: 'resale', unit: null, town: null, property_id: null, asked_at: '2026-12-20T09:00:00Z' }, REQ({ step: 'sending', task_gid: null, result: kept }), { status: 'working', started_at: '2026-12-20T09:00:05Z' }));
        const row = Ts.folder_requests[0];
        await w.m.recover(); await w.m.runAll(); const first = [row.status, row.step, row.message, row.result];
        await w.m.recover(); await w.m.runAll();
        check('stopped at sending, then started again ' + what + ': the task may have been made, said once and left', [first, [row.status, row.step], fs1.calls.length, tree(root).filter(q => /Test St/.test(q)), Ts.properties.length], [['failed', 'sending', S.maybe, kept], ['failed', 'sending'], 0, [], 0]);
      }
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
      const cases = [['a live listing at that address (taken)', [row('a', { stage: 'Live' })], S.taken], ['a rental held here whose task is for the sale as well (one task for both)', [row('a', { stage: 'Accepted offer', kind: 'rental', asana: { fields: { 'Sale/Rent': 'For Sale' } } })], S.taken], ['the same as a pitch', [row('a', { stage: 'Pitch', kind: 'rental', asana: { fields: { 'Sale/Rent': 'For Sale' } } })], S.pitch], ['two free old records (a tie)', [row('a', { asana_gid: null, stage: 'Prep' }), row('b', { asana_gid: null, stage: 'Prep' })], S.tie],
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
      const held = (gid, x) => ({ tasks: { [gid]: Object.assign({ gid, name: '1 Test St - 4A', completed: false }, x) } }), T = tables(), fake = asanaFake(held('ct1')); T.asana_tasks.push(ct());
      const r = await go(REQ(), T, fake);
      check('cache: a live task at this address and unit that is no listing yet is adopted (looked at in Asana first, not made again)', [r.req.status, r.req.task_gid, fake.posts().length, r.req.result.usedTask], ['done', 'ct1', 0, true]);
      for (const [what, x] of [['finished', { completed: true }], ['marked [Duplicate]', { name: '1 Test St - 4A [Duplicate]' }]]) { const T4 = tables(), f4 = asanaFake(held('ct1', x)); T4.asana_tasks.push(ct()); const r4 = await go(REQ(), T4, f4); check('cache: one ' + what + ' in Asana since we last read it is not adopted: a new task is made', [r4.req.status, r4.req.task_gid, f4.posts().length], ['done', 'g-new', 1]); }
      for (const [what, fields, section] of [['no sale or rent', { 'Deal Side': 'List Side', 'Listing Status': 'Active' }], ['no Deal Side', { 'Sale/Rent': 'For Sale', 'Listing Status': 'Active' }], ['a stage the workspace doesn\'t know', { 'Deal Side': 'List Side', 'Sale/Rent': 'For Sale' }, 'TOTM']]) {
        const go1 = async more => { const Tq = tables(), fq = asanaFake(held('ct1')); Tq.asana_tasks.push(ct(Object.assign({ fields }, section ? { section } : {}))); const rq = await go(REQ(more), Tq, fq); return [rq.req.status, fq.posts().length, ((rq.req.result || {}).near || []).map(n => n.key)]; };
        check('cache: a task by this home\'s name with ' + what + ' is asked about, and a new one is made once the person says it is another home', [await go1(), await go1({ different_from: ['task:ct1'] })], [['failed', 0, ['task:ct1']], ['done', 1, []]]);
      }
      for (const [what, x] of [['a closed-stage task', { fields: { 'Deal Side': 'List Side', 'Listing Status': 'Sold', 'Sale/Rent': 'For Sale' }, section: 'Sold' }], ['a buy-side task', { fields: { 'Deal Side': 'Buy Side', 'Listing Status': 'Active', 'Sale/Rent': 'For Sale' } }],
        ['a rental task for a sale', { name: '1 Test St - 4A (Rental)' }], ['a task another listing already holds', { property_id: 'p9' }], ['a task of another unit', { name: '1 Test St - 9Z' }], ['a task in another project', { project_gid: 'PRJ-NJ' }], ['a task marked as a duplicate', { name: '1 Test St - 4A, [Duplicate]' }]]) {
        const T2 = tables(), f2 = asanaFake(); T2.asana_tasks.push(ct(x));
        const r2 = await go(REQ(), T2, f2);
        check('cache: ' + what + ' stops nothing and is not adopted: a new task is made', [r2.req.status, r2.req.task_gid, f2.posts().length], ['done', 'g-new', 1]);
      }
      const T3 = tables(), f3 = asanaFake(held('late')); T3.asana_tasks.push(ct({ gid: 'early', modified_at: '2026-12-18T12:00:00Z' }), ct({ gid: 'late', modified_at: '2026-12-19T12:00:00Z' }));
      check('cache: several at the same stage: the newest', (await go(REQ(), T3, f3)).req.task_gid, 'late');
    }
    // ---- the folder: a home that comes back gets a clean year folder inside its old one (R7, D166)
    {
      const HOME = NYB + '/1 Test St/4A', FRESH = HOME + '/2026 listing', FILES = ['file:' + HOME + '/Photos/2 Edits/a.jpg'], AT = { asked_at: '2026-12-21T15:00:00Z' };
      const Q = x => REQ(Object.assign({}, AT, x || {}));
      const earlier = x => Object.assign({ id: 'old', market: 'NYC', place_id: null, side: 'list', stage: 'Sold', kind: 'sale', asana_gid: 'gold', created_at: '2020-01-01T00:00:00Z', core: { address: '1 Test St', unit: '4A' }, drive_folder: HOME, folder_state: 'linked' }, x || {});
      const withPlace = async () => { const T = tables(); await run(drive(), T, { market: 'NYC', address: '1 Test St', unit: '4A' }); T.folder_requests.length = 0; return T; };   // a place the workspace knows
      const url = p => 'https://drive.google.com/drive/folders/id' + path.basename(p).replace(/\W/g, '') + '0123456789';
      const newRow = T => T.properties.find(p => /^new-/.test(p.id)) || {};
      const go2 = async (rows, dirs, q, x) => { const T = await withPlace(), fake = asanaFake(x && x.asana), root = drive(dirs), b = tree(root); rows.forEach(r => T.properties.push(Object.assign({ }, r, r.place_id === 'here' ? { place_id: T.places[0].id } : {}))); const was = JSON.stringify(T.properties);
        const r = await go(Q(q), T, fake, x, root); return Object.assign(r, { T, fake, made: newOnes(b, tree(root)), gone: newOnes(tree(root), b), n: newRow(T), oldSame: JSON.stringify(T.properties.filter(p => !/^new-/.test(p.id))) === was }); };

      const a = await go2([earlier({ place_id: 'here' })], FILES);
      check('comes back: a year folder with starters inside the old one, one task, and the old listing and its files untouched', [a.req.status, a.req.message, a.made, a.gone, a.fake.posts().length, a.oldSame],
        ['done', null, [FRESH + '/'].concat(STARTER.map(s => FRESH + '/' + s)).sort(), [], 1, true]);
      check('comes back: the new listing is moved off the folder the sync copied, onto its own, with a fresh mark that is not "own"', [a.n.drive_folder, a.n.scan], [FRESH, { folderUrl: url(FRESH), fresh: { since: a.n.scan.fresh.since, earlierUrl: url(HOME) } }]);
      check('comes back: the change log has the sync\'s copy, then the move', a.T.changes.filter(c => c.property_id === a.n.id).map(c => [c.source, c.old_value, c.new_value]), [['Asana', null, HOME], ['Helper', HOME, FRESH]]);
      check('comes back: the request keeps the new path; no older folder is named, since a listing here holds it', [a.req.result.path, a.req.result.olderFolder], [FRESH, undefined]);
      const u = await go2([], FILES);
      check('an old folder with no listing in the workspace: the same, and the finished page is told of it', [u.req.status, u.n.drive_folder, u.req.result.olderFolder, u.n.scan.fresh.earlierUrl], ['done', FRESH, HOME, url(HOME)]);
      const none = await go2([], []);
      check('no old folder: the plain folder, with no fresh mark', [none.n.drive_folder, none.n.scan, none.req.result.olderFolder], [HOME, undefined, undefined]);
      const rental = await go2([earlier({ stage: 'Live', place_id: 'here' })], FILES, { type: 'rental' });
      check('a rental beside a live sale gets "2026 rental" inside the home\'s folder', [rental.req.status, rental.n.drive_folder], ['done', HOME + '/2026 rental']);
      const sib = await go2([earlier({ place_id: 'here', drive_folder: HOME + '/2025 listing', created_at: '2025-01-01T00:00:00Z' }), earlier({ id: 'older', asana_gid: 'g0', place_id: 'here' })], FILES.concat(HOME + '/2025 listing'));
      check('back a second time: beside the last one\'s year folder', [sib.n.drive_folder, sib.oldSame], [FRESH, true]);
      const spelt = await go2([earlier({ core: { address: '1 Test Street', unit: 'Apt 4A' } })], FILES);
      check('a closed listing under another spelling is the same home', [spelt.req.status, spelt.n.drive_folder, spelt.oldSame], ['done', FRESH, true]);
      const buy = await go2([earlier({ side: 'buy', place_id: 'here' })], FILES);
      check('our own purchase is no earlier listing, but its folder at the rule\'s path is this home\'s', [buy.n.drive_folder, buy.req.result.olderFolder], [FRESH, HOME]);

      // stops: always before any folder or task
      const stop = r => [r.req.status, r.req.message, r.made, r.fake.posts().length];
      const lost = await go2([earlier({ place_id: 'here' })], []);
      check('the earlier listing\'s folder is not on the drive', stop(lost), ['failed', 'The folder for this address could not be found on the drive. Ask Matt.', [], 0]);
      const T1n = await withPlace(), f1n = asanaFake(), root1n = drive(FILES); T1n.properties.push(earlier({ place_id: T1n.places[0].id })); fs.rmSync(path.join(root1n, ...NYB.split('/')), { recursive: true, force: true });
      const r1n = await go(Q(), T1n, f1n, null, root1n);
      check('the drive itself is not there', [r1n.req.status, f1n.posts().length], ['failed', 0]);
      // a listing whose record has only its label is still known by it
      const named = await go2([earlier({ label: '1 Test St - 4A', core: {} })], FILES);
      check('an earlier listing with no address in its facts is matched by its label', [named.req.status, named.n.drive_folder, (named.req.result || {}).olderFolder], ['done', FRESH, undefined]);
      const T9 = await withPlace(), f9 = asanaFake(), root9 = drive(FILES); T9.pitches = [{ id: 'pt', market: 'NYC', label: '1 Test St - 4A', drive_folder: HOME, folder_state: 'linked', core: {} }];
      check('a pitch the same way: it is this home, so nothing is refused', [(await go(Q(), T9, f9, null, root9)).req.status], ['done']);
      const held = await go2([earlier({ place_id: 'here' }), earlier({ id: 'nb', asana_gid: 'gnb', core: { address: '1 Test St', unit: '9Z' } })], FILES);
      check('another home is linked to the same folder', stop(held), ['failed', 'This folder holds other homes too: ' + HOME + '. Nothing was made. Ask Matt to make this one by hand.', [], 0]);
      const live = await go2([earlier({ stage: 'Live', core: { address: '1 Test Street', unit: 'Apt 4A' } })], FILES), pitchSt = await go2([earlier({ stage: 'Pitch', core: { address: '1 Test Street', unit: '4A' } })], FILES);
      check('a live listing under another spelling, which the sync would miss: it already exists', [stop(live), stop(pitchSt)[1]], [['failed', S.taken, [], 0], S.pitch]);
      // the unit typed in the address: the same home, so never a second listing, task or folder (2026-12-27)
      const here = () => [earlier({ stage: 'Live', core: { address: '1 Test St', unit: '4A' } })], typed = [];
      for (const a of ['1 Test St #4A', '1 Test St, #4A', '1 Test St - 4A', '1 Test St Apt 4A', '1 Test St, Residence 4A', '1 Test St 4A']) typed.push(stop(await go2(here(), FILES, { address: a, unit: null })));
      check('the unit typed in the address: the listing already exists, however it was typed', typed, Array(6).fill(['failed', S.taken, [], 0]));
      const kept = await go2([earlier({ stage: 'Live', core: { address: '1 Test St 4A' } })], FILES);
      check('...and the other way round: a listing kept with its unit in the address', stop(kept), ['failed', S.taken, [], 0]);
      check('two different units in one ask: nothing is made', stop(await go2([], FILES, { address: '1 Test St #9Z', unit: '4A' })), ['failed', 'The address says unit 9Z and the unit says 4A. Nothing was made. Ask again with one unit.', [], 0]);
      const fresh4 = await go2([], [], { address: '1 Test St #4A', unit: null });
      check('a new home typed that way: its folder and its task are the usual ones', [fresh4.req.status, fresh4.req.result.path, fresh4.fake.posts().length, fresh4.fake.posts()[0][2].data.name], ['done', NYB + '/1 Test St/4A', 1, '1 Test St - 4A']);
      // what must still be made, with the unit typed in the address
      const T4A = { address: '1 Test St #4A', unit: null };
      const relist = await go2([earlier({ place_id: 'here' })], FILES, T4A);
      check('a home sold before, listed again: its own listing, the old one untouched', [relist.req.status, relist.n.drive_folder, relist.fake.posts().length, relist.oldSame, relist.gone], ['done', FRESH, 1, true, []]);
      const twoKinds = await go2([earlier({ stage: 'Live', place_id: 'here' })], FILES, Object.assign({ type: 'rental' }, T4A));
      check('for sale and for rent at once: the rental is made beside the live sale', [twoKinds.req.status, twoKinds.n.drive_folder, twoKinds.fake.posts().length, twoKinds.oldSame], ['done', HOME + '/2026 rental', 1, true]);
      const NJH = x => Object.assign({ market: 'NJ', address: '12 Elm St (House 2)', unit: null, town: 'Red Bank' }, x || {});
      const house1 = earlier({ id: 'h1', market: 'NJ', stage: 'Live', core: { address: '12 Elm St (House 1)', city: 'Red Bank' }, drive_folder: NJR + '/Red Bank/12 Elm St (House 1)' });
      const h2 = await go2([house1], [NJR + '/Red Bank/12 Elm St (House 1)'], NJH()), h1 = await go2([house1], [NJR + '/Red Bank/12 Elm St (House 1)'], NJH({ address: '12 Elm St (House 1)' }));
      const LOT = (u, x) => earlier(Object.assign({ id: 'h2', market: 'NJ', stage: 'Prep', core: { address: '12 Elm St', unit: u, city: 'Red Bank' } }, x)), asks = (row, a, u, x) => go2([row], [], NJH(Object.assign({ address: a, unit: u }, x))).then(r => [r.req.message === S.taken, r.fake.posts().length]);
      check('a house kept as House 2 is found again as 2, or the other way round, and no second task is made', [await asks(LOT('House 2'), '12 Elm St', '2'), await asks(LOT('House 2'), '12 Elm St - 2', null), await asks(LOT('2'), '12 Elm St', 'House 2'), await asks(LOT('House 2'), '12 Elm St', 'House 2')], Array(4).fill([true, 0]));
      check('...but not the other house, a house in another town, or one that was sold', [(await asks(LOT('House 2'), '12 Elm St', '1'))[0], (await asks(LOT('House 2', { core: { address: '12 Elm St', unit: 'House 2', city: 'Rumson' } }), '12 Elm St', '2'))[0], (await asks(LOT('House 2', { stage: 'Sold' }), '12 Elm St', '2'))[0]], [false, false, false]);
      check('House 2 beside a live House 1 is not taken for it; House 1 again is', [h2.req.message !== S.taken, h1.req.message], [true, S.taken]);
      check('...and as Asana could not read its name as the address, that is said before any folder or task is made', [h2.req.status, h2.req.message, h2.made, h2.fake.posts().length], ['failed', AW.START_SAY.nameBad, [], 0]);
      const more = await go2([], [NJR + '/Red Bank'], NJH({ address: '12 Elm St, North Tower' }));
      const only = await go2([], [NJR + '/Red Bank'], NJH({ address: '12 Elm St, Unit 5B, North Tower', start_listing: false, point_person: null }));
      check('only a folder, with a unit and words that have no place: named, and no folder is made', [only.req.status, only.req.message, only.made], ['failed', 'Only the street goes in the address, and North Tower isn\'t part of it. If it\'s the unit, put it in the Unit box. If not, take it out. Then ask again. Nothing was made.', []]);
      check('more than the street in the address: named, and nothing is made', [more.req.status, more.req.message, more.made, more.fake.posts().length], ['failed', 'Only the street goes in the address, and North Tower isn\'t part of it. If it\'s the unit, put it in the Unit box. If not, take it out. Then ask again. Nothing was made.', [], 0]);
      const farTown = await go2([earlier({ id: 'aw', market: 'NJ', stage: 'Live', core: { address: '12 Elm St', city: 'Wall' }, asana: { name: '12 Elm St', fields: { '📍 City/Hood': 'Wall' } }, drive_folder: NJR + '/Wall/12 Elm St' })], [NJR + '/Wall/12 Elm St', NJR + '/Red Bank'], NJH({ address: '12 Elm St' }));
      check('the same address in another town is another home', [farTown.req.status, farTown.fake.posts().length, farTown.oldSame], ['done', 1, true]);
      const NJQ = { market: 'NJ', address: '19 Colts Gait Ln', unit: null, town: 'Colts Neck' };
      const other = await go2([], ['file:' + NJR + '/Wall/19 Colts Gait Ln/a.pdf', NJR + '/Colts Neck/1 A St'], NJQ);
      check('a similar folder that may be another home', [stop(other)[0], /^There is a folder that looks like this home: /.test(other.req.message), other.made, other.fake.posts().length], ['failed', true, [], 0]);
      const like = await go2([], ['file:' + NJR + '/Colts Neck/19 Colt\'s Gait Ln/a.pdf'], NJQ);
      check('a similar folder that is safely this home (an apostrophe apart) holds the new one', [like.req.status, like.req.result.path, like.req.result.olderFolder], ['done', NJR + '/Colts Neck/19 Colt\'s Gait Ln/2026 listing', NJR + '/Colts Neck/19 Colt\'s Gait Ln']);

      // an earlier link that is not a home's own folder for this type is passed over
      const deep = await go2([earlier({ place_id: 'here', drive_folder: NYB + '/1 Test St' })], FILES);
      check('an earlier listing linked to the whole building: passed over for the unit\'s own folder, and the copied link is replaced', [deep.req.status, deep.n.drive_folder, deep.req.result.olderFolder], ['done', FRESH, HOME]);
      const sale = { id: 'njs', market: 'NJ', core: { address: '12 Elm St', city: 'Wall' }, drive_folder: NJR + '/Wall/12 Elm St' };
      const nj = await go2([earlier(sale)], ['file:' + NJR + '/Wall/12 Elm St/a.pdf', NJRENT + '/9 Other Rd'], { market: 'NJ', type: 'rental', address: '12 Elm St', unit: null, town: 'Wall' });
      check('New Jersey: a rental after a sale gets its own plain rental folder; the sale\'s is left alone', [nj.req.status, nj.n.drive_folder, nj.gone, nj.req.result.olderFolder], ['done', NJRENT + '/12 Elm St', [], undefined]);

      const wall = { id: 'njw', market: 'NJ', core: { address: '12 Elm St' }, drive_folder: NJR + '/Wall/12 Elm St' }, NJE = { market: 'NJ', address: '12 Elm St', unit: null, town: 'Brielle' };
      const towns = await go2([earlier(wall)], ['file:' + NJR + '/Wall/12 Elm St/a.pdf', 'file:' + NJR + '/Brielle/12 Elm St/a.pdf'], NJE);
      check('New Jersey: an earlier listing with no town, linked in another town\'s folder, is not the base', [towns.req.status, towns.req.result && towns.req.result.path], ['done', NJR + '/Brielle/12 Elm St/2026 listing']);

      // who linked the new row decides whether it is moved
      const hand = async folder => { const T = await withPlace(), f = asanaFake(), root = drive(FILES); T.properties.push(earlier({ place_id: T.places[0].id }));
        const make = syncMakes(T); const sync = async (g, m) => { const r = await make(g, m); const n = newRow(T); n.drive_folder = folder; n.folder_state = 'linked'; T.changes.push({ id: 'h', property_id: n.id, at: '2099-01-01T00:00:00Z', field: 'drive_folder', old_value: null, new_value: folder, source: 'Matt' }); return r; };
        const r = await go(Q(), T, f, { listing: { sync } }, root); return [r.req.status, newRow(T).drive_folder, /Someone linked this listing/.test(r.req.message || '')]; };
      check('a listing a person linked first keeps that folder, even the shared old one, and the note says so', [await hand(NYB + '/Elsewhere/1'), await hand(HOME)], [['done', NYB + '/Elsewhere/1', true], ['done', HOME, true]]);

      // the listing comes late: finishTasks links it from what the request kept
      const late = await go2([], FILES, null, { sync: { nothing: true } });
      check('late: the request waits with everything finishTasks needs', [late.req.status, late.req.result], ['working', { partial: true, path: FRESH, url: url(FRESH), base: HOME, baseUrl: url(HOME), olderFolder: HOME }]);
      late.T.properties.push({ id: 'new-late', asana_gid: 'g-new', market: 'NYC', side: 'list', stage: 'Prep', kind: 'sale', place_id: 'x', version: 1, core: { address: '1 Test St', unit: '4A' }, drive_folder: HOME, folder_state: 'linked' });
      late.T.changes.push({ id: 'c1', property_id: 'new-late', at: '2026-12-21T15:05:00Z', field: 'drive_folder', new_value: HOME, source: 'Asana' });
      await late.m.finishTasks();
      check('late: linked to its own folder in place of the copy, and the finished request names the older folder', [late.req.status, newRow(late.T).drive_folder, newRow(late.T).scan.fresh.earlierUrl, late.req.result.olderFolder], ['done', FRESH, url(HOME), HOME]);
      // worked again from the start with its own listing already here: neither an earlier listing nor an owner
      const again = await go2([earlier({ place_id: 'here' }), earlier({ id: 'new-own', asana_gid: 'gown', stage: 'Prep', place_id: 'here', created_at: '2026-12-21T15:01:00Z', drive_folder: FRESH })], FILES.concat(FRESH), { task_gid: 'gown', step: 'folder' }, { sync: { nothing: true }, asana: { tasks: { gown: { gid: 'gown', custom_fields: [] } } } });
      check('worked again: its own listing does not stop it, or push it to "2026 listing 2"', [again.req.status, again.req.result.path, again.made.filter(x => /listing/.test(x) && x.split('/').length === 6), again.fake.posts().length], ['done', FRESH, [], 0]);

      const root3b = drive(FILES), r3b = await run(root3b, baseTables(), { market: 'NYC', address: '1 Test St', unit: '4A' });
      check('a folder-only request still stops at the same folder', [r3b.req.status, /already a folder here/.test(r3b.req.message || '')], ['failed', true]);

      // the same, through the sync's real code: one new row, on its own folder, and the old row as it was
      {
        const { applyRun } = require('../helper/asana/apply.js');
        const real = (T, w) => async gid => { const post = w.fake.posts()[0][2].data; const f = { 'Deal Side': post.custom_fields.fD === 'd3' ? 'Landlord' : 'List Side', 'Listing Status': 'In Prep to List', 'Sale/Rent': post.custom_fields.fR === 'r1' ? 'For Rent' : 'For Sale' };
          return applyRun({ client: w.db(), now: new Date('2026-12-21T15:01:00Z'), roster: [], initials: {}, run: { ok: true, full: false, kind: 'asana', devs: [], loose: [], readProjects: ['PRJ-NYC'],
            listings: [{ gid, name: post.name, projectGid: 'PRJ-NYC', market: 'NYC', section: 'In Prep to List', assignee: null, completed: false, modifiedAt: '2026-12-21T15:00:30Z', fields: f, history: [] }] } }); };
        const go3 = async (rows, q) => { const T = await withPlace(); T.asana_tasks.push({ gid: 'marker', project_gid: 'PRJ-NYC', kind: 'listing', ignored: true }); rows.forEach(r => T.properties.push(Object.assign({ version: 1, slug: r.id, label: '1 Test St - 4A', milestones: {} }, r, { place_id: r.place_id === 'here' ? T.places[0].id : r.place_id })));
          const plain = ps => JSON.stringify(ps.map(p => Object.assign({}, p, { match: 0, version: 0 })));   // the sync's own Errors check is stored on every row it looks at
          const was = plain(T.properties), fake = asanaFake(), root = drive(FILES), hold = {}; const w = MAKER(root, T, fake, { listing: { sync: (g, m) => real(T, { fake, db: () => hold.db })(g, m) } }); hold.db = w.db;
          const rq = request(T, Q(q)); await w.m.runOne(); const rr = T.folder_requests.find(x => x.id === rq.id); const added = T.properties.slice(rows.length);
          return { req: rr, T, added, oldSame: plain(T.properties.slice(0, rows.length)) === was, posts: fake.posts().length }; };
        const facts = { address: '1 Test St', unit: '4A', beds: 3, facts: { beds: { value: 3, source: 'Matt' } } };
        for (const [what, rows] of [['nothing here', []], ['a closed one with its own task', [earlier({ place_id: 'here', core: facts })]], ['one off market with its own task', [earlier({ place_id: 'here', stage: 'Off market', core: facts })]],
          ['a closed one under another spelling', [earlier({ core: { address: '1 Test Street', unit: '4A', beds: 3 } })]], ['an archived one with no task', [earlier({ place_id: 'here', stage: 'Archived', asana_gid: null, core: facts })]]]) {
          const r = await go3(rows);
          check('through the real sync, ' + what + ': one task, one new listing on its own folder with none of the old facts, and the old row unchanged', [r.req.status, r.req.message, r.posts, r.added.map(p => [p.asana_gid, p.drive_folder, (p.core || {}).beds]), r.oldSame], ['done', null, 1, [['g-new', FRESH, undefined]], true]);
        }
        for (const [what, rows, say] of [['closed with no task', [earlier({ place_id: 'here', stage: 'Off market', asana_gid: null })], S.old], ['live, the same kind', [earlier({ place_id: 'here', stage: 'Live' })], S.taken], ['live under another spelling', [earlier({ stage: 'Live', core: { address: '1 Test Street', unit: '4A' } })], S.taken],
          ['two with no task', [earlier({ stage: 'Prep', asana_gid: null }), earlier({ id: 'o2', stage: 'Prep', asana_gid: null })], S.tie]]) {
          const r = await go3(rows);
          check('through the real sync, ' + what + ': refused before any task', [r.req.status, r.req.message, r.posts, r.added.length, r.oldSame], ['failed', say, 0, 0, true]);
        }
      }
    }
    // ---- the caps and the switch
    {
      const cf = countFile(), T = tables(), f1 = asanaFake(); fs.writeFileSync(cf, JSON.stringify({ day: require('../helper/fub/counts.js').nyDay(new Date()), n: 10 }));
      const r = await go(REQ(), T, f1, { listing: { countFile: cf } });
      check('daily cap: at ten the request fails in those words, after its folder (the folder is made), with the step at folder and nothing posted', [r.req.status, r.req.message, r.req.step, f1.posts().length], ['failed', 'Ten listings and pitches were started today. Ask Matt.', 'folder', 0]);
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
      check('refused (422): the step goes back to the folder, the request fails in plain words, and Try again may post', [r.req.status, r.req.step, r.req.task_gid, r.req.message, f.posts().length], ['failed', 'folder', null, S.refused.replace('Nothing was made', 'Its folder was made, and nothing in Asana'), 1]);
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
      check('a 404 on the post is a refusal, not "the task is gone"', [r5.req.status, r5.req.step, r5.req.message], ['failed', 'folder', S.refused.replace('Nothing was made', 'Its folder was made, and nothing in Asana')]);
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
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-fsw-')), swf = path.join(dir, 'folder-asana.json'); fs.writeFileSync(swf, JSON.stringify({ on: true, only: [] }));
        const w2 = MAKER(drive(), T2, f2, { maker: { now: () => new Date(what === 'at 5 minutes' ? '2026-12-20T' + age + ':00Z' : '2026-12-21T' + age + ':00Z'), switchFile: swf } });
        T2.folder_requests.push(base()); T2.properties.push({ id: 'lp', asana_gid: 'gA', place_id: 'pl9', drive_folder: null, folder_state: 'unlinked', version: 1, market: 'NYC' });
        await w2.m.recover(); const o2 = await w2.m.finishTasks();
        const q = T2.folder_requests[0];
        check('finishTasks ' + what + ': the listing is there: done with listing_id, step listing, the path and link kept on the request; the folder linked; the Drive Link filled (one read, one write); no sync, no post',
          [o2.length, q.status, q.step, q.listing_id, q.result.path, q.result.url, T2.properties[0].drive_folder, f2.calls.map(c => c[0]).sort().join(), f2.posts().length, w2.sync.calls.length],
          [1, 'done', 'listing', 'lp', NYB + '/1 Test St/4A', 'https://drive.example/f/1', NYB + '/1 Test St/4A', 'GET,PUT', 0, 0]);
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
      T5.folder_requests.push(base({ id: 'old-task' }), base({ id: 'old-folder', asked_by: 'u-ops', step: 'folder', task_gid: null, address: '9 Other St', started_at: '2026-12-20T09:00:00Z', asked_at: '2026-12-20T08:59:00Z' }));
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
        const pick = t => w.db.reads.map((x, i) => [x, w.db.readRows[i]]).filter(([x, rows]) => x[0] === t && x[3] && /ilike/.test((x[3].where || [])[0] || ''));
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
      T5.folder_requests.push({ id: 'old', status: 'working', asked_by: 'u-ops', started_at: '2026-12-12T11:40:00Z', asked_at: '2026-12-12T11:39:00Z', market: 'FL', type: 'resale', address: '8 Late Dr', unit: null, town: null, property_id: null });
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

  // whoever asked has to be on the team, in that market, when it is made and not only when it was pressed
  {
    const was = { active: true, role: 'ops', market: 'NYC', markets: ['NYC'] }, out = [];
    for (const [who, asker] of [[was], [{ active: false }], [{ role: 'agent' }], [{ markets: ['NJ'] }], [{ markets: [], market: 'NYC' }], [{ role: 'admin', markets: null, market: null }], [{ role: 'helper', markets: null, market: null }], [was, null]]) {
      const T = baseTables(), root = drive(), before = tree(root); T.members = [Object.assign({ user_id: 'u-ops' }, was, who)];
      const r = request(T, { market: 'NYC', address: '1 Test St', unit: '4A', asked_by: asker === undefined ? 'u-ops' : asker }); await maker(root, T).m.runOne();
      out.push([r.status, newOnes(before, tree(root)).length > 0, r.status === 'failed' ? r.message : null]);
    }
    const OK = ['done', true, null], NO = ['failed', false, 'Whoever asked for this can\'t start jobs in this market now, so it was stopped.'];
    check('who asked: off the team, in another role or another market by now: nothing is made and the page says why', out, [OK, NO, NO, NO, OK, OK, OK, NO]);
    const T = baseTables(), root = drive(), before = tree(root), r = request(T, { market: 'NYC', address: '1 Test St', unit: '4A' }); delete T.members;
    const w = maker(root, T), sel = w.db.select; w.db.select = async (t, ...x) => { if (t === 'members') throw new Error('away'); return sel.call(w.db, t, ...x); };
    await w.m.runOne();
    const first = [r.status, r.message || null, r.started_at || null, newOnes(before, tree(root)).length]; w.db.select = sel; T.members = [Object.assign({ user_id: 'u-ops' }, was)]; await w.m.runOne();
    check('who asked: the team can\'t be read: nothing is made and it waits, and the next look does it', [first, r.status], [['waiting', null, null, 0], 'done']);
    const T2 = baseTables(), r2 = request(T2, { market: 'NYC', address: '1 Test St', unit: '4A', start_listing: true, step: 'folder' }); T2.members = []; await maker(drive(), T2).m.runOne();
    check('who asked: a start stopped once its folder was made says so', [r2.status, r2.message], ['failed', 'Whoever asked for this can\'t start jobs in this market now, so it was stopped. Its folder was made. No Asana task was.']);
  }

  if (failures.length) { console.log(pass + ' passed, ' + failures.length + ' failed\n'); failures.forEach(f => console.log('  FAIL ' + f)); process.exit(1); }
  console.log(pass + ' passed');
})().catch(e => { console.log('  FAIL ' + (e.stack || e)); process.exit(1); });
