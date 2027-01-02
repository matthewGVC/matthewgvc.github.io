/* the backfill run and its undo (helper/backfill/run.js), on a temp folder standing in for
   G:\Shared drives, a fake database and a fake Asana `call`. Made-up names only; nothing here
   reaches the real drive, Asana or the database.
     node scripts/test-backfill-run.js      (the Asana writes themselves: test-backfill-run-asana.js) */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const R = require('../helper/backfill/run.js');
const L = require('../helper/backfill/logs.js');
const PL = require('../helper/backfill/plan.js');
const S = require('../helper/backfill/snapshot.js');

let pass = 0, fail = 0;
function check(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  ok ? pass++ : (fail++, console.log('FAIL ' + name + '\n  expected ' + JSON.stringify(want) + '\n  got      ' + JSON.stringify(got)));
}

const NY = 'GVC - New York/Building Information', NJRENT = 'GVC - New Jersey/Rentals', NJD = 'GVC - New Jersey/New Development';
const FLR = 'GVC - Florida/Resale', SSDG = 'South Street Development Docs';
const SEVEN = ['Co-op', 'Condo', 'Townhouse', 'Single Family Home', 'Land', 'Commercial', 'Multi-family'];
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-backfill-run-'));
let n = 0;
/* a fresh drive: two shared drives (and SSDG) as top folders; spec paths ending "/" are folders */
function drive(spec) {
  const root = path.join(scratch, 'g' + (++n));
  [NY, NJRENT, NJD, FLR, SSDG].forEach(p => fs.mkdirSync(path.join(root, ...p.split('/')), { recursive: true }));
  (spec || []).forEach(p => {
    const abs = path.join(root, ...p.replace(/\/$/, '').split('/'));
    if (p.endsWith('/')) fs.mkdirSync(abs, { recursive: true });
    else { fs.mkdirSync(path.dirname(abs), { recursive: true }); fs.writeFileSync(abs, 'x'); }
  });
  const exports = path.join(root, '..', 'exports-' + n);
  fs.mkdirSync(exports, { recursive: true });
  return { root, exports, has: p => fs.existsSync(path.join(root, ...p.split('/'))), ls: p => fs.readdirSync(path.join(root, ...p.split('/'))).sort() };
}
const row = (id, ops, extra) => Object.assign({ id, ops, questions: [], inside: [], check: PL.hash(ops) }, extra || {});
const okOf = rows => rows.reduce((o, r) => (o[r.id] = r.check, o), {});
const clone = v => v === undefined ? undefined : JSON.parse(JSON.stringify(v));
function fakeDb(t) {
  t = t || {};
  ['properties', 'pitches', 'dev_projects', 'documents', 'piece_requests', 'floorplans', 'changes'].forEach(k => { t[k] = t[k] || []; });
  const match = (r, m) => Object.keys(m || {}).every(k => r[k] === m[k]);
  return { t,
    select: async (table, m) => t[table].filter(r => match(r, m)).map(clone),
    update: async (table, m, patch) => { const hit = t[table].filter(r => match(r, m)); hit.forEach(r => Object.assign(r, clone(patch))); return hit.map(clone); },
    insert: async (table, rows) => { [].concat(rows).forEach(r => t[table].push(clone(r))); return rows; },
    rpc: async (name, a) => {
      if (name !== 'backfill_set_document') throw new Error('no such function');
      const d = t.documents.find(r => r.property_id === a.p_property && r.tool === a.p_tool);
      if (!d) throw new Error('no such piece');
      ['output', 'outputs', 'built_from', 'state'].forEach(f => { if (a['p_' + f] !== null && a['p_' + f] !== undefined) d[f] = clone(a['p_' + f]); });
      return clone(d);
    } };
}
let runNo = 0;
async function run(g, rows, ok, o) {
  o = o || {};
  const file = path.join(g.exports, 'backfill-log-2026-11-14-' + String(++runNo).padStart(4, '0') + '.jsonl');
  const res = await R.runRows({ rows, ok: ok || okOf(rows), driveRoot: g.root, db: o.db || fakeDb(), call: o.call, log: R.fileLog(file), priorLogs: o.priorLogs || L.readLogs(g.exports) });
  const lines = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim().split('\n').map(JSON.parse) : [];
  return { res, lines, file };
}
async function undo(g, file, o) {
  o = o || {};
  const ufile = path.join(g.exports, 'backfill-undo-2026-11-14-' + String(++runNo).padStart(4, '0') + '.jsonl');
  const res = await R.undo({ logFile: file, driveRoot: g.root, db: o.db || fakeDb(), call: o.call, log: R.fileLog(ufile) });
  return { res, lines: fs.readFileSync(ufile, 'utf8').trim().split('\n').map(JSON.parse), file: ufile };
}
const states = (lines, op) => lines.filter(l => l.op === op).map(l => l.state);
const keptLines = lines => lines.filter(l => l.op === 'kept').map(l => [l.from.split('/').pop(), l.why]);

/* a deal, its task and its place, for the tests that plan (fields full, so no Asana op) */
let seq = 0;
function deal(o) {
  const k = ++seq, id = o.id || 'p' + k, gid = 'g' + k;
  const fields = { 'Deal Side': 'List Side', 'Sale/Rent': 'For Sale', '📍 City/Hood': 'Testville', '📍 County': 'Testcounty', '📍 Zip': '00001', 'ℹ️ Property Type': ['Condo'] };
  return { prop: { id, place_id: o.place || 'pl' + k, asana_gid: gid, asana: { name: o.name, fields }, market: o.market, kind: 'sale', side: 'list', stage: 'Live',
    created_at: '2026-01-0' + (k % 9 + 1), core: {}, drive_folder: o.folder || null, photo_hero: o.hero || null, photo_order: null, dev_project_id: null, label: o.name },
  task: { gid, name: o.name, kind: 'listing', fields, property_id: id } };
}
function planOf(g, deals, extra) {
  extra = extra || {};
  return PL.planBackfill({ props: deals.map(d => d.prop), places: [], devs: extra.devs || [], pitches: [], docs: extra.docs || [], requests: [], floorplans: [],
    tasks: deals.map(d => d.task), found: {}, snapshot: S.snapshot({ driveRoot: g.root }), de: [], propertyTypeOptions: SEVEN, overrides: {}, priorLogs: L.readLogs(g.exports) });
}
const dbOfDeals = deals => fakeDb({ properties: deals.map(d => clone(d.prop)) });

(async () => {
  /* ---------- a rename, logged and undone ---------- */
  {
    const g = drive([NJRENT + '/12 Sample Rd old/Photos/']);
    const db = fakeDb({ properties: [{ id: 'p1', drive_folder: NJRENT + '/12 Sample Rd old' }] });
    const r = row('P:a', [{ op: 'rename', from: NJRENT + '/12 Sample Rd old', to: NJRENT + '/12 Sample Rd' },
      { op: 'db-folder', table: 'properties', id: 'p1', from: NJRENT + '/12 Sample Rd old', to: NJRENT + '/12 Sample Rd' }]);
    const x = await run(g, [r], null, { db });
    check('a rename: done, the folder moved', [x.res.applied, g.has(NJRENT + '/12 Sample Rd/Photos'), g.has(NJRENT + '/12 Sample Rd old')], [['P:a'], true, false]);
    check('a rename: start then done, then the row ends', x.lines.map(l => l.op + ':' + l.state), ['rename:start', 'rename:done', 'db-folder:start', 'db-folder:done', 'row-end:done']);
    check('a rename: the lines carry from/to', [x.lines[1].from, x.lines[1].to], [NJRENT + '/12 Sample Rd old', NJRENT + '/12 Sample Rd']);
    check('db-folder: the stored folder follows, with a changes row', [db.t.properties[0].drive_folder, db.t.changes.map(c => [c.property_id, c.field, c.old_value, c.new_value, c.source, c.note])],
      [NJRENT + '/12 Sample Rd', [['p1', 'drive_folder', NJRENT + '/12 Sample Rd old', NJRENT + '/12 Sample Rd', 'Helper', 'Backfill (review Sheet row P:a)']]]);
    check('db-folder keeps what undo needs', [x.lines[3].before, x.lines[3].after], [{ table: 'properties', id: 'p1', drive_folder: NJRENT + '/12 Sample Rd old' }, { drive_folder: NJRENT + '/12 Sample Rd' }]);
    check('the row reads as applied', L.rowStatus(L.readLogs(g.exports), 'P:a'), 'done');
    const u = await undo(g, x.file, { db });
    check('undo puts it back', [g.has(NJRENT + '/12 Sample Rd old/Photos'), g.has(NJRENT + '/12 Sample Rd'), db.t.properties[0].drive_folder, u.res.undone], [true, false, NJRENT + '/12 Sample Rd old', 2]);
    check('the undo log: every line says what it undoes, newest first, then row-end undone', [u.lines.every(l => l.undoes === path.basename(x.file)), u.lines.map(l => l.op + ':' + l.state)],
      [true, ['db-folder:done', 'rename:done', 'row-end:undone']]);
    check('after undo the row is not applied', L.rowStatus(L.readLogs(g.exports), 'P:a'), 'undone');
    // B5: a log undone once is refused, nothing done
    fs.mkdirSync(path.join(g.root, ...(NJRENT + '/12 Sample Rd').split('/')));
    let e2 = null; try { await undo(g, x.file, { db }); } catch (e) { e2 = e.message; }
    check('B5: undo refuses a log already undone', [/^backfill-log-.*was undone already \(backfill-undo-.*\): nothing done$/.test(e2 || ''), g.has(NJRENT + '/12 Sample Rd old'), db.t.properties[0].drive_folder],
      [true, true, NJRENT + '/12 Sample Rd old']);
  }
  /* ---------- B5: rmdir-if-empty says what is left; a db update that matched no row fails ---------- */
  {
    const P1 = FLR + '/5 Sample Rd';
    const g = drive([P1 + '/Marketing/Social/y.png', P1 + '/Marketing/notes.txt']);
    const x = await run(g, [row('P:k', [{ op: 'rmdir-if-empty', path: P1 + '/Marketing' }])]);
    check('B5: rmdir-if-empty with no paperwork left says how many', (x.lines.find(l => l.op === 'rmdir-if-empty' && l.state !== 'start') || {}).why, 'Marketing kept: 2 things left in it');
    const g2 = drive([NJRENT + '/9 Sample Rd old/']);
    const db = fakeDb({ properties: [{ id: 'p9', drive_folder: NJRENT + '/9 Sample Rd old' }] });
    db.update = async () => [];   // the row went between the select and the update
    const y = await run(g2, [row('P:z', [{ op: 'rename', from: NJRENT + '/9 Sample Rd old', to: NJRENT + '/9 Sample Rd' },
      { op: 'db-folder', table: 'properties', id: 'p9', from: NJRENT + '/9 Sample Rd old', to: NJRENT + '/9 Sample Rd' }])], null, { db });
    check('B5: a db update that matched no row fails', [y.lines.filter(l => l.op === 'db-folder' && l.state !== 'start').map(l => l.state + ':' + l.why), y.res.failed.map(f => f.id), db.t.changes.length],
      [['failed:The stored row is gone'], ['P:z'], 0]);
  }

  /* ---------- refusals ---------- */
  {
    const g = drive([NJRENT + '/1 Sample Rd/Docs/', NJRENT + '/2 Sample Rd/', NJRENT + '/3 Sample Rd/', NJRENT + '/Taken/', SSDG + '/A/']);
    const x = await run(g, [
      row('P:drive', [{ op: 'move', from: NJRENT + '/2 Sample Rd', to: FLR + '/2 Sample Rd' }]),
      row('P:ssdg', [{ op: 'rename', from: SSDG + '/A', to: SSDG + '/B' }]),
      row('P:paper', [{ op: 'rename', from: NJRENT + '/1 Sample Rd/Docs', to: NJRENT + '/1 Sample Rd/Documents' }, { op: 'mkdir', path: NJRENT + '/1 Sample Rd/Photos' }]),
      row('P:taken', [{ op: 'rename', from: NJRENT + '/3 Sample Rd', to: NJRENT + '/Taken' }])]);
    const why = id => (x.res.failed.find(f => f.id === id) || {}).why;
    check('a move refuses another shared drive', [why('P:drive'), g.has(NJRENT + '/2 Sample Rd')], ['Another shared drive: ' + FLR + '/2 Sample Rd', true]);
    check('refuses SSDG', [why('P:ssdg'), g.has(SSDG + '/A')], ['In SSDG: read-only', true]);
    check('refuses a paperwork folder (skipped, kept, and the row goes on)', [x.res.applied.includes('P:paper'), g.has(NJRENT + '/1 Sample Rd/Docs'), g.has(NJRENT + '/1 Sample Rd/Photos'),
      keptLines(x.lines), x.res.notes['P:paper']], [true, true, true, [['Docs', 'paperwork']], ['Docs kept: it holds paperwork']]);
    check('refuses when the target exists', [why('P:taken'), g.has(NJRENT + '/3 Sample Rd')], ['Taken is already there: ' + NJRENT + '/Taken', true]);
  }

  /* ---------- merges ---------- */
  {
    const g = drive([NY + '/135 East 83/Closed/', NY + '/135 East 83/x.max', NY + '/135 East 83/4C/', NY + '/135 E83/']);
    const x = await run(g, [row('B:135 East 83', [{ op: 'merge', from: NY + '/135 East 83', to: NY + '/135 E83' }])]);
    check('a merge leaves Closed and .max, with the reason', [g.ls(NY + '/135 East 83'), g.ls(NY + '/135 E83'), x.res.notes['B:135 East 83'], states(x.lines, 'merge-rmdir')],
      [['Closed', 'x.max'], ['4C'], ['Closed kept: it holds paperwork', 'x.max kept: it holds paperwork'], []]);
  }
  {
    const g = drive([FLR + '/1 Sample Rd/Marketing/Showsheet/Offer.pdf', FLR + '/1 Sample Rd/Marketing/Social/a.png', FLR + '/1 Sample Rd/Old/']);
    const x = await run(g, [row('P:m', [{ op: 'merge', from: FLR + '/1 Sample Rd/Marketing', to: FLR + '/1 Sample Rd/Old' }])]);
    check('a merge keeps a folder with paperwork deep inside', [g.ls(FLR + '/1 Sample Rd/Marketing'), g.ls(FLR + '/1 Sample Rd/Old'), x.res.notes['P:m']],
      [['Showsheet'], ['Social'], ['Showsheet kept: it holds paperwork']]);
  }
  {
    const P1 = FLR + '/2 Sample Rd';
    const g = drive([P1 + '/Marketing/Showsheet/a.pdf', P1 + '/Marketing/Showsheet/b.pdf', P1 + '/Marketing/Showsheet/Offer.pdf', P1 + '/Showsheet/a.pdf']);
    const x = await run(g, [row('P:c', [{ op: 'merge', from: P1 + '/Marketing/Showsheet', to: P1 + '/Showsheet' }, { op: 'rmdir-if-empty', path: P1 + '/Marketing' }])]);
    check('a merge moves children, keeps paperwork and clashes', [g.ls(P1 + '/Showsheet'), g.ls(P1 + '/Marketing/Showsheet'), keptLines(x.lines), states(x.lines, 'merge-child')],
      [['a.pdf', 'b.pdf'], ['Offer.pdf', 'a.pdf'], [['Offer.pdf', 'paperwork'], ['a.pdf', 'clash']], ['start', 'done']]);
    check('the clash is reported plainly; Marketing stays', [x.res.notes['P:c'], g.has(P1 + '/Marketing'), (x.lines.find(l => l.op === 'rmdir-if-empty' && l.state !== 'start') || {}).why],
      [['Offer.pdf kept: it holds paperwork', 'a.pdf kept: Showsheet already holds one'], true, 'Marketing kept: it holds paperwork']);
    await undo(g, x.file);
    check('undo puts b.pdf back', [g.ls(P1 + '/Marketing/Showsheet'), g.ls(P1 + '/Showsheet')], [['Offer.pdf', 'a.pdf', 'b.pdf'], ['a.pdf']]);
  }
  {
    const g = drive([NY + '/135 East 83/2A/Photos/', NY + '/135 East 83/3B/', NY + '/135 E83/']);
    const x = await run(g, [row('B:135 East 83', [{ op: 'merge', from: NY + '/135 East 83', to: NY + '/135 E83' }])]);
    check('a merge that empties its source removes it, logged after its children', [g.has(NY + '/135 East 83'), g.ls(NY + '/135 E83'), x.lines.map(l => l.op + ':' + l.state)],
      [false, ['2A', '3B'], ['merge:start', 'merge-child:start', 'merge-child:done', 'merge-child:start', 'merge-child:done', 'merge-rmdir:done', 'merge:done', 'row-end:done']]);
    const u = await undo(g, x.file);
    check('a merge that empties its source is undone', [g.ls(NY + '/135 East 83'), g.ls(NY + '/135 E83'), g.has(NY + '/135 East 83/2A/Photos'), u.lines.map(l => l.op)],
      [['2A', '3B'], [], true, ['merge-rmdir', 'merge-child', 'merge-child', 'row-end']]);
  }
  {
    const g = drive([NY + '/400 East 59/5A/', NY + '/400 East 59/02 Contract of Sale.pdf', NY + '/400 East 59/desktop.ini', NY + '/400 E59/']);
    const x = await run(g, [row('B:400 East 59', [{ op: 'merge', from: NY + '/400 East 59', to: NY + '/400 E59' }])]);
    check('a building merge leaves loose paperwork (and junk keeps the source)', [g.ls(NY + '/400 East 59'), g.ls(NY + '/400 E59'), x.res.notes['B:400 East 59']],
      [['02 Contract of Sale.pdf', 'desktop.ini'], ['5A'], ['02 Contract of Sale.pdf kept: it holds paperwork']]);
  }
  {
    const g = drive([NY + '/400 East 59/Docs/', NY + '/400 East 59/Lease.pdf', NY + '/400 East 59/3H/']);
    const x = await run(g, [row('B:400 East 59', [{ op: 'rename', from: NY + '/400 East 59', to: NY + '/400 E59' }])]);
    check('a building rename with paperwork inside runs (own name only judged)', [x.res.applied, g.ls(NY + '/400 E59')], [['B:400 East 59'], ['3H', 'Docs', 'Lease.pdf']]);
  }

  /* ---------- rule 4's Marketing ops ---------- */
  {
    const P1 = FLR + '/3 Sample Rd', P2 = FLR + '/4 Sample Rd';
    const g = drive([P1 + '/Marketing/Brochures/x.pdf', P1 + '/Marketing/Docs/x.pdf', P1 + '/Marketing/Offer.pdf', P1 + '/Marketing/Social/y.png', P2 + '/Marketing/Brochures/x.pdf']);
    const ops = p => [{ op: 'move', from: p + '/Marketing/Brochures', to: p + '/Brochure', deep: true }, { op: 'rmdir-if-empty', path: p + '/Marketing' }];
    const x = await run(g, [row('P:3', ops(P1)), row('P:4', ops(P2))]);
    const rm = x.lines.filter(l => l.op === 'rmdir-if-empty' && l.state !== 'start');
    check("rule 4's Marketing ops: Brochures moves up, the rest stays, Marketing kept with the count", [g.has(P1 + '/Brochure/x.pdf'), g.ls(P1 + '/Marketing'), rm[0].state, rm[0].why],
      [true, ['Docs', 'Offer.pdf', 'Social'], 'skipped', 'Marketing kept: it holds paperwork']);
    check("rule 4's Marketing ops: with only Brochures, Marketing is removed", [g.has(P2 + '/Brochure/x.pdf'), g.has(P2 + '/Marketing'), rm[1].state], [true, false, 'done']);
    await undo(g, x.file);
    check("rule 4's Marketing ops: undo restores both", [g.ls(P1 + '/Marketing'), g.ls(P2 + '/Marketing'), g.has(P1 + '/Brochure'), g.has(P2 + '/Brochure')],
      [['Brochures', 'Docs', 'Offer.pdf', 'Social'], ['Brochures'], false, false]);
  }

  /* ---------- ticks, checks, failures, order ---------- */
  {
    const g = drive([FLR + '/5 Sample Rd/', FLR + '/6 Sample Rd/']);
    const a = row('P:5', [{ op: 'mkdir', path: FLR + '/5 Sample Rd/Photos' }]), b = row('P:6', [{ op: 'mkdir', path: FLR + '/6 Sample Rd/Photos' }]);
    const x = await run(g, [a, b], { 'P:6': 'old-check' });
    check('an unticked row and a stale check are skipped', x.res.skipped, [{ id: 'P:5', why: 'Not ticked' }, { id: 'P:6', why: 'Changed since the Sheet; run plan again' }]);
    check('and nothing in them runs (no log line either)', [g.has(FLR + '/5 Sample Rd/Photos'), g.has(FLR + '/6 Sample Rd/Photos'), x.lines.length], [false, false, 0]);
  }
  {
    const g = drive([FLR + '/7 Sample Rd/', FLR + '/8 Sample Rd/']);
    const a = row('P:7', [{ op: 'mkdir', path: FLR + '/7 Sample Rd/Photos' }, { op: 'move', from: FLR + '/7 Sample Rd/Nothing', to: FLR + '/7 Sample Rd/Video' }, { op: 'mkdir', path: FLR + '/7 Sample Rd/Pitch' }]);
    const b = row('P:8', [{ op: 'mkdir', path: FLR + '/8 Sample Rd/Photos' }]);
    const x = await run(g, [a, b]);
    check('a failure stops its row only', [g.has(FLR + '/7 Sample Rd/Photos'), g.has(FLR + '/7 Sample Rd/Pitch'), g.has(FLR + '/8 Sample Rd/Photos'), x.res.failed, x.res.applied],
      [true, false, true, [{ id: 'P:7', why: FLR + "/7 Sample Rd/Nothing isn't there" }], ['P:8']]);
    check('the failed row ends failed, its done op stays logged', [x.lines.filter(l => l.row === 'P:7').map(l => l.op + ':' + l.state)],
      [['mkdir:start', 'mkdir:done', 'move:start', 'move:failed', 'row-end:failed']]);
  }
  {
    const g = drive([FLR + '/9 Sample Rd/Photos/']);
    const x = await run(g, [row('P:9', [{ op: 'mkdir', path: FLR + '/9 Sample Rd/Photos' }])]);
    check('mkdir of a folder already there is skipped, not failed', [x.res.applied, x.lines[1].state, x.lines[1].why], [['P:9'], 'skipped', 'Already there']);
  }
  {
    const g = drive([]);
    const mk = p => [{ op: 'mkdir', path: FLR + '/' + p }];
    const rows = [row('P:a', mk('a'), { after: 'B:z' }), row('T:b', mk('b')), row('B:z', mk('z'), { after: 'B:y' }), row('D:d', mk('d')), row('B:y', mk('y'))];
    const x = await run(g, rows);
    check('rows run D:, then B:, then the rest, after respected', x.lines.filter(l => l.op === 'row-end').map(l => l.row), ['D:d', 'B:y', 'B:z', 'P:a', 'T:b']);
  }
  {
    const g = drive([]);
    const b = row('B:q', [{ op: 'mkdir', path: FLR + '/q' }]), p = row('P:w', [{ op: 'mkdir', path: FLR + '/w' }], { after: 'B:q' });
    const qOnly = row('B:only', [], { questions: ["A unit or a nickname in a building folder's name: x"] }), p2 = row('P:w2', [{ op: 'mkdir', path: FLR + '/w2' }], { after: 'B:only' });
    const x = await run(g, [b, p, qOnly, p2], { 'B:q': 'stale', 'P:w': p.check, 'P:w2': p2.check });
    check("a row whose after row wasn't applied is skipped with its reason", x.res.skipped.filter(s => /^P:/.test(s.id)),
      [{ id: 'P:w', why: "Waits for row B:q, which wasn't applied" }, { id: 'P:w2', why: "Waits for row B:only, which wasn't applied" }]);
    check('… and a question-only row is never run', x.res.skipped.find(s => s.id === 'B:only').why, 'Only a question: nothing to run');
  }

  /* ---------- the database ---------- */
  {
    const g = drive([NJRENT + '/10 Sample Rd/']);
    const db = fakeDb({ properties: [{ id: 'p1', drive_folder: NJRENT + '/Hand Moved' }] });
    const x = await run(g, [row('P:x', [{ op: 'db-folder', table: 'properties', id: 'p1', from: NJRENT + '/10 Sample Rd old', to: NJRENT + '/10 Sample Rd' }])], null, { db });
    check('db-folder fails when the stored folder changed', [x.res.failed, db.t.properties[0].drive_folder, db.t.changes.length],
      [[{ id: 'P:x', why: 'The stored folder changed' }], NJRENT + '/Hand Moved', 0]);
  }
  {
    const J = FLR + '/5 Sample Ave';
    const g = drive([J + '/Photos/Edited/a.jpg', J + '/Photos/Other/z.jpg', J + '/Marketing/Showsheet/s.pdf', J + '/Marketing/Showsheet/a.pdf', J + '/Showsheet/a.pdf', J + '/Floorplans/Design/x.svg']);
    const doc = { property_id: 'p5', tool: 'showsheet', output: { path: 'Marketing/Showsheet/s.pdf', url: 'https://drive.google.com/file/d/X/view' },
      outputs: [{ path: 'Marketing/Showsheet/s.pdf' }, { path: 'Marketing/Showsheet/a.pdf' }], built_from: { v: 2, photos: ['Photos/Edited/a.jpg', 'Photos/Other/z.jpg'] },
      state: { photos: [{ path: 'Photos/Edited/a.jpg' }], floorplanFrom: { path: 'Floorplans/Design/x.svg' }, note: 'kept as/is' } };
    const db = fakeDb({ properties: [{ id: 'p5', drive_folder: J, photo_hero: 'Photos/Edited/a.jpg', photo_order: ['Photos/Edited/a.jpg', 'Photos/Other/z.jpg'] }],
      documents: [clone(doc), { property_id: 'p6', tool: 'showsheet', output: { path: 'Photos/Edited/a.jpg' } }],
      piece_requests: [{ id: 'r1', property_id: 'p5', result: { path: 'Marketing/Showsheet/s.pdf', name: 's.pdf' } }],
      floorplans: [{ id: 'f1', property_id: 'p5', geometry_path: 'Floorplans/Design/x.svg' }] });
    const ops = [{ op: 'rename', from: J + '/Floorplans', to: J + '/Floorplan' }, { op: 'rename', from: J + '/Photos/Edited', to: J + '/Photos/2 Edits' },
      { op: 'merge', from: J + '/Marketing/Showsheet', to: J + '/Showsheet' }, { op: 'rmdir-if-empty', path: J + '/Marketing' },
      { op: 'db-paths', propertyId: 'p5', jobFolder: J, map: [['Marketing/Showsheet/', 'Showsheet/'], ['Photos/Edited/', 'Photos/2 Edits/'], ['Floorplans/', 'Floorplan/']] }];
    const x = await run(g, [row('P:5a', ops)], null, { db });
    const d = db.t.documents[0];
    check('db-paths rewrites photo_hero and photo_order (other strings left)', [db.t.properties[0].photo_hero, db.t.properties[0].photo_order], ['Photos/2 Edits/a.jpg', ['Photos/2 Edits/a.jpg', 'Photos/Other/z.jpg']]);
    check("db-paths rewrites a document's output, outputs, built_from and state (through the RPC)", [d.output, d.outputs, d.built_from.photos, d.state],
      [{ path: 'Showsheet/s.pdf', url: 'https://drive.google.com/file/d/X/view' }, [{ path: 'Showsheet/s.pdf' }, { path: 'Marketing/Showsheet/a.pdf' }], ['Photos/2 Edits/a.jpg', 'Photos/Other/z.jpg'],
        { photos: [{ path: 'Photos/2 Edits/a.jpg' }], floorplanFrom: { path: 'Floorplan/Design/x.svg' }, note: 'kept as/is' }]);
    check('a clashing a.pdf left in Marketing/Showsheet keeps its stored path', d.outputs[1].path, 'Marketing/Showsheet/a.pdf');
    check("db-paths rewrites a piece request's result and a floorplan's geometry_path", [db.t.piece_requests[0].result, db.t.floorplans[0].geometry_path],
      [{ path: 'Showsheet/s.pdf', name: 's.pdf' }, 'Floorplan/Design/x.svg']);
    check("another deal's document is not touched", db.t.documents[1].output.path, 'Photos/Edited/a.jpg');
    const line = x.lines.find(l => l.op === 'db-paths' && l.state === 'done');
    check('db-paths logs only the values rewritten, keyed by table, id and field', [Object.keys(line.before), Object.keys(line.before.documents['p5|showsheet']).sort(), line.after.floorplans.f1],
      [['properties', 'documents', 'piece_requests', 'floorplans'], ['built_from', 'output', 'outputs', 'state'], { geometry_path: 'Floorplan/Design/x.svg' }]);
    check('db-paths adds a changes row', db.t.changes.map(c => [c.property_id, c.field, c.source, c.note]), [['p5', 'stored paths', 'Helper', 'Backfill (review Sheet row P:5a)']]);
    await undo(g, x.file, { db });
    check('undo puts the stored paths back', [db.t.properties[0].photo_hero, db.t.documents[0], db.t.piece_requests[0].result.path, db.t.floorplans[0].geometry_path, g.ls(J)],
      ['Photos/Edited/a.jpg', doc, 'Marketing/Showsheet/s.pdf', 'Floorplans/Design/x.svg', ['Floorplans', 'Marketing', 'Photos', 'Showsheet']]);
  }
  {
    const J = FLR + '/6 Sample Ave';
    const g = drive([J + '/Marketing/Showsheet/s.pdf', J + '/Marketing/Showsheet/Offer.pdf']);
    const db = fakeDb({ properties: [{ id: 'p6', drive_folder: J, photo_hero: null, photo_order: null }],
      documents: [{ property_id: 'p6', tool: 'showsheet', output: { path: 'Marketing/Showsheet/s.pdf' } }] });
    const x = await run(g, [row('P:6a', [{ op: 'move', from: J + '/Marketing/Showsheet', to: J + '/Showsheet', deep: true }, { op: 'rmdir-if-empty', path: J + '/Marketing' },
      { op: 'db-paths', propertyId: 'p6', jobFolder: J, map: [['Marketing/Showsheet/', 'Showsheet/']] }])], null, { db });
    check('a paperwork-kept Marketing/Showsheet keeps every stored path under it', [db.t.documents[0].output.path, keptLines(x.lines), x.lines.filter(l => l.op === 'db-paths').pop().why, x.res.applied],
      ['Marketing/Showsheet/s.pdf', [['Showsheet', 'paperwork']], 'No stored path moved', ['P:6a']]);
  }
  {
    const g = drive([NY + '/400 E59/3H/']);
    const db = fakeDb({ properties: [{ id: 'p1', drive_folder: NY + '/400 E59' }] });
    const x = await run(g, [row('P:r', [{ op: 'db-folder', table: 'properties', id: 'p1', from: NY + '/400 E59', to: NY + '/400 E59/3H', repoint: true }])], null, { db });
    check('a repoint updates while the old folder stays', [x.res.applied, db.t.properties[0].drive_folder, g.has(NY + '/400 E59')], [['P:r'], NY + '/400 E59/3H', true]);
  }
  {
    const g = drive([NY + '/400 East 59/3H/x.jpg', NY + '/400 East 59/4J/', NY + '/400 E59/3H/']);
    const db = fakeDb({ properties: [{ id: 'p1', drive_folder: NY + '/400 East 59/3H' }, { id: 'p2', drive_folder: NY + '/400 East 59/4J' }] });
    const x = await run(g, [row('B:400 East 59', [{ op: 'merge', from: NY + '/400 East 59', to: NY + '/400 E59' },
      { op: 'db-folder', table: 'properties', id: 'p1', from: NY + '/400 East 59/3H', to: NY + '/400 E59/3H' },
      { op: 'db-folder', table: 'properties', id: 'p2', from: NY + '/400 East 59/4J', to: NY + '/400 E59/4J' }])], null, { db });
    const dbl = x.lines.filter(l => l.op === 'db-folder' && l.state !== 'start');
    check('a kept unit keeps its folder', [db.t.properties.map(p => p.drive_folder), dbl.map(l => l.state + ':' + (l.why || '')), x.res.applied],
      [[NY + '/400 East 59/3H', NY + '/400 E59/4J'], ["skipped:The folder didn't move", 'done:'], ['B:400 East 59']]);
  }

  /* ---------- a place merge's kept children ---------- */
  {
    const F = FLR + '/7 Sample Ct', T = FLR + '/7 Sample Court';
    const g = drive([F + '/Docs/', F + '/Photos/a.jpg', F + '/2026 Sale/Docs/', T + '/']);
    const db = fakeDb({ properties: [{ id: 'p1', drive_folder: F }, { id: 'p2', drive_folder: F + '/2026 Sale' }] });
    const x = await run(g, [row('P:7', [{ op: 'merge', from: F, to: T }, { op: 'db-folder', table: 'properties', id: 'p1', from: F, to: T, repoint: true },
      { op: 'db-folder', table: 'properties', id: 'p2', from: F + '/2026 Sale', to: T + '/2026 Sale' }])], null, { db });
    check('a place merge that keeps Docs still repoints', [g.ls(F), g.ls(T), db.t.properties.map(p => p.drive_folder), x.res.applied, keptLines(x.lines)],
      [['2026 Sale', 'Docs'], ['Photos'], [T, F + '/2026 Sale'], ['P:7'], [['2026 Sale', 'paperwork'], ['Docs', 'paperwork']]]);
  }
  {
    const F = FLR + '/8 Sample Ct', T = FLR + '/8 Sample Court';
    const g = drive([F + '/Marketing/Offers 2024/', F + '/Marketing/Showsheet/s.pdf', F + '/Photos/', T + '/']);
    const db = fakeDb({ properties: [{ id: 'p1', drive_folder: F }] });
    const x = await run(g, [row('P:8', [{ op: 'merge', from: F, to: T }, { op: 'move', from: T + '/Marketing/Showsheet', to: T + '/Showsheet', deep: true },
      { op: 'rmdir-if-empty', path: T + '/Marketing' }, { op: 'db-folder', table: 'properties', id: 'p1', from: F, to: T, repoint: true }])], null, { db });
    check('an inside op under a kept merge child is skipped', [x.lines.filter(l => l.state !== 'start').map(l => l.op + ':' + l.state), keptLines(x.lines)],
      [['kept:skipped', 'merge-child:done', 'merge:done', 'kept:skipped', 'move:skipped', 'kept:skipped', 'rmdir-if-empty:skipped', 'db-folder:done', 'row-end:done'],
        [['Marketing', 'paperwork'], ['Showsheet', 'paperwork'], ['Marketing', 'paperwork']]]);
    check('… the repoint still runs and the row ends done', [db.t.properties[0].drive_folder, x.res.applied, g.has(F + '/Marketing/Showsheet/s.pdf')], [T, ['P:8'], true]);
  }
  {
    const g = drive([FLR + '/9 Sample Ct/Lease Box/Leases/x.pdf', FLR + '/9 Sample Ct/Keep/Docs/', FLR + '/9 Sample Ct/Dest/']);
    const x = await run(g, [row('P:9', [{ op: 'move', from: FLR + '/9 Sample Ct/Lease Box', to: FLR + '/9 Sample Ct/Dest/Lease Box', deep: true },
      { op: 'move', from: FLR + '/9 Sample Ct/Keep', to: FLR + '/9 Sample Ct/Dest/Keep' }])]);
    check('deep moves: deep true keeps a folder with paperwork inside; without deep it moves', [keptLines(x.lines), g.ls(FLR + '/9 Sample Ct'), g.ls(FLR + '/9 Sample Ct/Dest')],
      [[['Lease Box', 'paperwork']], ['Dest', 'Lease Box'], ['Keep']]);
  }
  {
    const D = NJD + '/Sample Dev';
    const g = drive([D + '/FINAL RENDERS/a.jpg']);
    const x = await run(g, [row('D:x', [{ op: 'rename', from: D + '/FINAL RENDERS', to: D + '/Final Renders' }])]);
    check('a case-only rename goes through a temp name', [g.ls(D), x.res.applied], [['Final Renders'], ['D:x']]);
    await undo(g, x.file);
    check('a case-only rename is undone', g.ls(D), ['FINAL RENDERS']);
  }

  /* ---------- runs that plan again ---------- */
  {
    const D = NJD + '/Sample Dev';
    const g = drive([D + '/Marketing/Leases/x.pdf', D + '/Marketing/Flyers/f.pdf']);
    const dev = { id: 'dv1', drive_folder: D, market: 'NJ', label: 'Sample Dev' };
    const p1 = planOf(g, [], { devs: [dev] });
    const r1 = p1.rows.find(r => r.id === 'D:dv1');
    check('the dev row moves Marketing into its template folder (deep)', r1.ops.map(o => o.op + (o.deep ? ' deep' : '')), ['mkdir', 'move deep']);
    const x = await run(g, p1.rows, okOf([r1]));
    check('a kept move is skipped with a kept line, the row done', [keptLines(x.lines), x.res.applied, g.has(D + '/Marketing/Leases/x.pdf')], [[['Marketing', 'paperwork']], ['D:dv1'], true]);
    const p2 = planOf(g, [], { devs: [dev] });
    const r2 = p2.rows.find(r => r.id === 'D:dv1');
    check('a kept move is proposed again, with kept words', [r2.ops.map(o => o.op), r2.inside.includes('kept: Marketing (paperwork)')], [['move'], true]);
  }
  {
    const B = NY + '/135 E83', OLD = NY + '/135 East 83';
    const g = drive([B + '/', OLD + '/2A/Floorplans/x.png', OLD + '/Lease.pdf']);
    const x2a = deal({ name: '135 E83 - 2A', market: 'NYC', folder: OLD + '/2A' });
    const db = dbOfDeals([x2a]);
    const p1 = planOf(g, [x2a]);
    const bRow = p1.rows.find(r => r.id === 'B:135 East 83'), pRow = p1.rows.find(r => r.id === 'P:' + x2a.prop.place_id);
    check('the plan: a B: merge, and the P: row waits on it', [bRow.ops.map(o => o.op), pRow.after, pRow.ops.map(o => o.op)], [['merge', 'db-folder'], 'B:135 East 83', ['rename', 'db-paths']]);
    const x = await run(g, p1.rows, okOf([bRow]), { db });
    check('a row with kept items still counts as applied', [x.res.applied, keptLines(x.lines), L.rowStatus(L.readLogs(g.exports), 'B:135 East 83'), db.t.properties[0].drive_folder],
      [['B:135 East 83'], [['Lease.pdf', 'paperwork']], 'done', B + '/2A']);
    x2a.prop.drive_folder = db.t.properties[0].drive_folder;
    const p2 = planOf(g, [x2a]);
    const b2 = p2.rows.find(r => r.id === 'B:135 East 83'), p2Row = p2.rows.find(r => r.id === pRow.id);
    const y = await run(g, p2.rows, okOf([p2Row]), { db });
    check('a second run with --rows only its P: row runs that P: row', [y.res.applied, g.has(B + '/2A/Floorplan/x.png')], [[pRow.id], true]);
    check('a fresh plan proposes the merge again, with only the merge, and says what was kept', [b2.ops.map(o => o.op), b2.inside.includes('kept: Lease.pdf (paperwork)')], [['merge'], true]);
    const z = await run(g, [b2], okOf([b2]), { db });
    check('ticked and run again, it keeps Lease.pdf again and moves nothing else', [keptLines(z.lines), states(z.lines, 'merge-child'), g.ls(OLD)], [[['Lease.pdf', 'paperwork']], [], ['Lease.pdf']]);
  }
  {
    // a second run after a stop finishes the rest
    const A = FLR + '/1 Sample Rd', Bf = FLR + '/2 Sample Rd', C = FLR + '/3 Sample Rd';
    const g = drive([A + '/Floorplans/', A + '/Photos/Edited/', Bf + '/Floorplans/', Bf + '/Photos/', C + '/Floorplans/', C + '/Photos/Edited/']);
    const ds = [deal({ name: '1 Sample Rd', market: 'FL', folder: A }), deal({ name: '2 Sample Rd', market: 'FL', folder: Bf }), deal({ name: '3 Sample Rd', market: 'FL', folder: C })];
    const db = dbOfDeals(ds);
    const p1 = planOf(g, ds);
    const ok = okOf(p1.rows);
    const idOf = d => 'P:' + d.prop.place_id;
    check('three place rows planned', p1.rows.map(r => [r.id, r.ops.map(o => o.op)]), [[idOf(ds[0]), ['rename', 'rename', 'db-paths']], [idOf(ds[1]), ['rename', 'db-paths']], [idOf(ds[2]), ['rename', 'rename', 'db-paths']]]);
    fs.mkdirSync(path.join(g.root, ...(Bf + '/Floorplan').split('/')));          // row 2's first op will fail
    fs.mkdirSync(path.join(g.root, ...(C + '/Photos/2 Edits').split('/')));      // row 3 stops half-way
    const x = await run(g, p1.rows, ok, { db });
    check('the stop: row 1 applied, rows 2 and 3 failed', [x.res.applied, x.res.failed.map(f => f.id)], [[idOf(ds[0])], [idOf(ds[1]), idOf(ds[2])]]);
    fs.rmdirSync(path.join(g.root, ...(Bf + '/Floorplan').split('/')));
    fs.rmdirSync(path.join(g.root, ...(C + '/Photos/2 Edits').split('/')));
    const p2 = planOf(g, ds);
    const y = await run(g, p2.rows, ok, { db });
    check('a second run after a stop finishes the rest', [y.res.applied, y.res.skipped], [[idOf(ds[1])],
      [{ id: idOf(ds[0]), why: 'Already applied' }, { id: idOf(ds[2]), why: 'Changed since the Sheet; run plan again' }]]);
    const p3 = planOf(g, ds);
    const z = await run(g, p3.rows, okOf(p3.rows), { db });
    check('re-ticked with its new check, the half-way row finishes', [z.res.applied, g.ls(C), g.ls(C + '/Photos')], [[idOf(ds[2])], ['Floorplan', 'Photos'], ['2 Edits']]);
  }

  /* ---------- Asana ops in a run ---------- */
  {
    const tasks = { t1: { name: 'Hand renamed', custom_fields: [{ gid: 'fz', name: '📍 Zip', resource_subtype: 'text', display_value: null }, { gid: 'fc', name: '📍 County', resource_subtype: 'text', display_value: null }] } };
    const projects = { pj: { html_notes: '<body>About it</body>' } };
    const calls = [];
    const call = async (m, p, b) => {
      calls.push(m + ' ' + p.split('?')[0]);
      const t = /^\/tasks\/(\w+)/.exec(p), pr = /^\/projects\/(\w+)/.exec(p);
      if (t && m === 'GET') return clone(Object.assign({ gid: t[1] }, tasks[t[1]]));
      if (t && m === 'POST') { (tasks[t[1]].stories = tasks[t[1]].stories || []).push(b.data.text); return {}; }
      if (t && m === 'PUT') { Object.keys(b.data.custom_fields || {}).forEach(g => { tasks[t[1]].custom_fields.find(f => f.gid === g).display_value = b.data.custom_fields[g]; }); if (b.data.name) tasks[t[1]].name = b.data.name; return {}; }
      if (pr && m === 'GET') return clone(projects[pr[1]]);
      if (pr && m === 'PUT') { projects[pr[1]].html_notes = b.data.html_notes; return {}; }
      throw new Error('unexpected');
    };
    const g = drive([NJRENT + '/1 sample rd/']);
    // B3: a name changed in Asana since the plan fails the op, so the row stops before any Drive op
    const nameOps = [{ op: 'asana-name', gid: 't1', from: '1 sample rd', to: '1 Sample Rd', town: null },
      { op: 'rename', from: NJRENT + '/1 sample rd', to: NJRENT + '/1 Sample Rd' }];
    const w = await run(g, [row('P:nm', nameOps)], null, { call });
    check('asana-name fails when the live name changed; the row stops before its Drive op',
      [w.lines.filter(l => l.op === 'asana-name' && l.state !== 'start').map(l => l.state + ':' + l.why), w.lines.some(l => l.op === 'rename'), g.has(NJRENT + '/1 sample rd'), tasks.t1.name, w.res.failed],
      [['failed:The name changed in Asana since the plan; run plan again'], false, true, 'Hand renamed', [{ id: 'P:nm', why: 'The name changed in Asana since the plan; run plan again' }]]);
    const ops = [{ op: 'asana-field', gid: 't1', field: '📍 Zip', value: '00001' },
      { op: 'asana-field', gid: 't1', field: '📍 County', value: 'Testcounty' }, { op: 'asana-project-address', projectGid: 'pj', address: '1 Sample Rd' }];
    const x = await run(g, [row('P:as', ops)], null, { call });
    check('the field ops run', x.res.applied, ['P:as']);
    check('no comment on the task (Asana emails every follower for each one)', [tasks.t1.stories, calls.filter(c => /^POST/.test(c))], [undefined, []]);
    check('the project address is prepended', projects.pj.html_notes, '<body>1 Sample Rd\nAbout it</body>');
    const y = await run(g, [row('P:as', ops)], null, { call });
    check('a second run does not prepend again, nor fill again', [projects.pj.html_notes, y.lines.filter(l => /^asana-/.test(l.op) && l.state !== 'start').map(l => l.state), tasks.t1.stories],
      ['<body>1 Sample Rd\nAbout it</body>', ['skipped', 'skipped', 'skipped'], undefined]);
    await undo(g, x.file, { call });
    check('undoAsana puts each back', [tasks.t1.custom_fields.map(f => f.display_value), projects.pj.html_notes], [[null, null], '<body>About it</body>']);
  }
  {
    // undo refuses a database value changed since the run
    const g = drive([NJRENT + '/11 Sample Rd old/']);
    const db = fakeDb({ properties: [{ id: 'p1', drive_folder: NJRENT + '/11 Sample Rd old' }] });
    const x = await run(g, [row('P:u', [{ op: 'rename', from: NJRENT + '/11 Sample Rd old', to: NJRENT + '/11 Sample Rd' },
      { op: 'db-folder', table: 'properties', id: 'p1', from: NJRENT + '/11 Sample Rd old', to: NJRENT + '/11 Sample Rd' }])], null, { db });
    db.t.properties[0].drive_folder = NJRENT + '/Someone Else';
    fs.mkdirSync(path.join(g.root, ...(NJRENT + '/11 Sample Rd old').split('/')));
    const u = await undo(g, x.file, { db });
    check('undo: a changed value and a clash fail their lines, nothing overwritten', [u.res.failed.map(f => f.op + ': ' + f.why), db.t.properties[0].drive_folder, g.has(NJRENT + '/11 Sample Rd')],
      [['db-folder: Changed since the run', 'rename: 11 Sample Rd old is already there again: nothing overwritten'], NJRENT + '/Someone Else', true]);
    // the clash and the changed value are sorted out by hand: running the undo again puts back only what failed
    db.t.properties[0].drive_folder = NJRENT + '/11 Sample Rd';
    fs.rmdirSync(path.join(g.root, ...(NJRENT + '/11 Sample Rd old').split('/')));
    const u2 = await undo(g, x.file, { db });
    check('a partly failed undo can be run again: only the failed lines', [u2.res.retried, u2.res.undone, u2.res.failed.length, g.has(NJRENT + '/11 Sample Rd old'), db.t.properties[0].drive_folder],
      [true, 2, 0, true, NJRENT + '/11 Sample Rd old']);
    let e3 = null; try { await undo(g, x.file, { db }); } catch (e) { e3 = e.message; }
    check('once nothing is left, undo refuses', /was undone already \(.*\): nothing done$/.test(e3 || ''), true);
  }
  {
    // a retry never redoes a line an earlier undo already put back
    const g = drive([NJRENT + '/13 Sample Rd old/', NJRENT + '/14 Sample Rd old/']);
    const x = await run(g, [row('P:v', [{ op: 'rename', from: NJRENT + '/13 Sample Rd old', to: NJRENT + '/13 Sample Rd' }]),
      row('P:w', [{ op: 'rename', from: NJRENT + '/14 Sample Rd old', to: NJRENT + '/14 Sample Rd' }])]);
    fs.mkdirSync(path.join(g.root, ...(NJRENT + '/14 Sample Rd old').split('/')));   // a clash: P:w fails, P:v is put back
    const u = await undo(g, x.file, {});
    check('first undo: one back, one failed', [u.res.undone, u.res.failed.length], [1, 1]);
    fs.rmdirSync(path.join(g.root, ...(NJRENT + '/14 Sample Rd old').split('/')));
    fs.mkdirSync(path.join(g.root, ...(NJRENT + '/13 Sample Rd').split('/')));      // were P:v retried, it would fail on this
    const u2 = await undo(g, x.file, {});
    check('retry: only the failed row, the done one left alone', [u2.res.undone, u2.res.failed.length, g.has(NJRENT + '/14 Sample Rd old'), g.has(NJRENT + '/13 Sample Rd old')], [1, 0, true, true]);
  }

  /* ---------- the CLI (helper/backfill.js), with a fake database, Asana, Sheet and drive ---------- */
  const CLI = require('../helper/backfill.js');
  const SH = require('../helper/backfill/sheet.js');
  const NOW = () => new Date(2026, 10, 14, 9, 30, 0);
  function fakeDoor() {
    const d = { tabs: null, writes: 0, unticks: [], created: 0 };
    d.create = async () => { d.created++; return 'sheet-1'; };
    d.write = async (id, tabs) => { d.tabs = clone(tabs); d.writes++; };
    d.read = async () => clone(d.tabs);
    d.untick = async (id, rows, note) => { d.unticks.push([rows.slice().sort(), note]); };
    d.tick = ids => SH.TABS.slice(0, 3).forEach(t => (d.tabs[t] || []).forEach(r => { if (ids.indexOf(r[0]) !== -1) r[11] = true; }));
    return d;
  }
  /* the CLI's reads: tables from the fake db, Asana answering GETs only */
  function cliDeps(g, db, tasks) {
    const asked = [];
    const call = async (m, p) => {
      asked.push(m);
      if (m !== 'GET') throw new Error('the plan only reads');
      if (/^\/tasks\//.test(p)) return { custom_fields: [{ name: 'ℹ️  Property Type', enum_options: SEVEN.map((x, i) => ({ gid: 'o' + i, name: x, enabled: true })).concat([{ gid: 'ox', name: 'Retired', enabled: false }]) }] };
      if (/^\/projects\//.test(p)) return { html_notes: '<body>About it</body>' };
      throw new Error('unexpected');
    };
    ['places', 'asana_tasks', 'de_listings'].forEach(k => { db.t[k] = db.t[k] || []; });
    (tasks || []).forEach(t => db.t.asana_tasks.push(t));
    return { deps: { db, call, listings: { NYC: 'projNY', NJ: 'projNJ', FL: 'projFL' }, snapshot: () => S.snapshot({ driveRoot: g.root }) }, asked };
  }
  {
    // one run tells 50 people at most, counted and taken before its first change (notices.js)
    const fol = { 1: 30, 2: 20, 3: 51 }, took = [], deps = n => ({ call: async (m, p) => { const g = /(\d+)\?/.exec(p)[1]; if (g === '4') throw new Error('away'); const l = Array.from({ length: fol[g] }, () => ({ gid: 'x' })); return /^\/projects/.test(p) ? { members: l } : { followers: l }; },
      db: { rpc: async (f, a) => { took.push(a.p_n); if (n === 'away') throw new Error('away'); return { ok: !n, stopped: !!n }; } } });
    const t = (ops, n) => CLI.takeFor(deps(n), ops, 'the backfill').then(() => null, e => e.message);
    check('50 goes, counted once; a project\'s members count too', [await t([{ gid: '1' }, { projectGid: '2' }]), took], [null, [50]]);
    check('two changes to one task count twice: too many, in words, and nothing is asked', [/tell 60 people at once, and the limit is 50.*--rows/.test(await t([{ gid: '1' }, { gid: '1' }])), took.length], [true, 1]);
    check('followers that can\'t be read, or the stop: nothing is changed', [/could not be read. Nothing was changed/.test(await t([{ gid: '4' }])), /Matt starts them again/.test(await t([{ gid: '2' }], true))], [true, true]);
    require('../helper/notices.js').state.held = false;
    { const e = await t([{ gid: '2' }], 'away'); check('the count can\'t be reached: it says so, and never that Matt stopped it', [/could not be looked up, so nothing was changed/.test(e), /stopped|Matt/.test(e)], [true, false]); }
  }
  {
    // an undone row is planned again
    const OLD = NY + '/400 East 59';
    const g = drive([OLD + '/3H/Floorplans/x.png']);
    const x3h = deal({ name: '400 E59 - 3H', market: 'NYC', folder: OLD + '/3H' });
    const db = dbOfDeals([x3h]);
    const c = cliDeps(g, db, [Object.assign({ project_gid: 'projNY' }, x3h.task)]);
    const door = fakeDoor();
    const p = await CLI.planCommand({ deps: c.deps, door, out: g.exports, now: NOW, say: () => {} });
    const pid = 'P:' + x3h.prop.place_id;
    check('plan makes the Sheet once and writes the plan files', [door.created, door.writes, fs.existsSync(p.md), fs.existsSync(p.json), p.rows.map(r => r.id)],
      [1, 1, true, true, ['B:400 East 59', pid]]);
    check('plan saves the snapshot it planned from, named by date and time', [fs.existsSync(p.snapshotFile), /drive-snapshot-2026-11-14-093000\.json$/.test(p.snapshotFile),
      /backfill-plan-2026-11-14-093000\.md$/.test(p.md), !!JSON.parse(fs.readFileSync(p.snapshotFile, 'utf8')).roots], [true, true, true, true]);
    check('plan only reads Asana', c.asked.every(m => m === 'GET'), true);
    door.tick(['B:400 East 59', pid]);
    const ran = await CLI.runCommand({ deps: c.deps, door, sheetId: 'sheet-1', out: g.exports, driveRoot: g.root, now: NOW, helperUp: async () => false, say: () => {} });
    check('run applies the ticked rows, B: first', [ran.applied, g.has(NY + '/400 E59/3H/Floorplan/x.png'), db.t.properties[0].drive_folder], [['B:400 East 59', pid], true, NY + '/400 E59/3H']);
    const before = fs.readdirSync(g.exports).filter(f => /^backfill-sheet-before-/.test(f)).length;
    const u = await CLI.undoCommand({ helperUp: async () => false, deps: c.deps, door, sheetId: 'sheet-1', out: g.exports, logFile: path.basename(ran.logFile), driveRoot: g.root, now: NOW, say: () => {} });
    check('undo with --sheet: the touched rows lose their tick and say so', [door.unticks, u.failed], [[[['B:400 East 59', pid].sort(), 'Undone: tick again']], []]);
    check('the Sheet is saved before it is unticked', fs.readdirSync(g.exports).filter(f => /^backfill-sheet-before-/.test(f)).length, before + 1);
    check('undo puts the drive and the folder back', [g.has(OLD + '/3H/Floorplans/x.png'), db.t.properties[0].drive_folder], [true, OLD + '/3H']);
    x3h.prop.drive_folder = db.t.properties[0].drive_folder;
    const again = planOf(g, [x3h]);
    check('an undone row is planned again: the B: row is back and its P: row waits on it', [again.rows.map(r => r.id), (again.rows.find(r => r.id === pid) || {}).after],
      [['B:400 East 59', pid], 'B:400 East 59']);
    let e = null; try { await CLI.undoCommand({ helperUp: async () => false, deps: c.deps, door, out: g.exports, logFile: ran.logFile, driveRoot: g.root, say: () => {} }); } catch (er) { e = er.message; }
    check('undo needs --sheet', e, 'Say which Sheet: undo <log> --sheet <id>, so the undone rows lose their tick.');
  }
  {
    // run's guards and --rows; plan --sheet reads Matt's corrections and saves the Sheet first
    const g = drive([FLR + '/21 Sample Rd/Floorplans/', FLR + '/22 Sample Rd/Floorplans/']);
    const ds = [deal({ name: '21 Sample Rd', market: 'FL', folder: FLR + '/21 Sample Rd' }), deal({ name: '22 Sample Rd', market: 'FL', folder: FLR + '/22 Sample Rd' })];
    const db = dbOfDeals(ds);
    const c = cliDeps(g, db, ds.map(d => Object.assign({ project_gid: 'projFL' }, d.task)));
    const door = fakeDoor();
    await CLI.planCommand({ deps: c.deps, door, out: g.exports, now: NOW, say: () => {} });
    const ids = ds.map(d => 'P:' + d.prop.place_id);
    door.tick(ids);
    const err = async o => { try { await CLI.runCommand(Object.assign({ deps: c.deps, door, sheetId: 'sheet-1', out: g.exports, driveRoot: g.root, now: NOW, say: () => {} }, o)); return null; } catch (e) { return e.message; } };
    check('run refuses while the helper is running', await err({ helperUp: async () => true }), 'The helper is running. Stop it first, so nothing scans or makes a piece mid-run.');
    check("run refuses when the drive isn't there", await err({ helperUp: async () => false, driveRoot: path.join(g.root, 'nope') }), path.join(g.root, 'nope') + " isn't there: is Google Drive for Desktop running?");
    check('nothing ran', [g.has(FLR + '/21 Sample Rd/Floorplan'), fs.readdirSync(g.exports).filter(f => /^backfill-log-/.test(f)).length], [false, 0]);
    const r = await CLI.runCommand({ deps: c.deps, door, sheetId: 'sheet-1', out: g.exports, driveRoot: g.root, now: NOW, helperUp: async () => false, only: [ids[1]], say: () => {} });
    check('--rows runs only those rows', [r.applied, g.has(FLR + '/21 Sample Rd/Floorplan'), g.has(FLR + '/22 Sample Rd/Floorplan')], [[ids[1]], false, true]);
    door.tabs.Places.forEach(row => { if (row[0] === ids[0]) row[12] = 'folder: ' + FLR + '/21 Sample Road'; });
    const kept = clone(door.tabs);
    const p2 = await CLI.planCommand({ deps: c.deps, door, sheetId: 'sheet-1', out: g.exports, now: NOW, say: () => {} });
    const saved = fs.readdirSync(g.exports).filter(f => /^backfill-sheet-before-/.test(f));
    check("plan --sheet saves the Sheet first, then uses Matt's correction", [saved.length, JSON.parse(fs.readFileSync(path.join(g.exports, saved[0]), 'utf8')).Places, (p2.rows.find(x => x.id === ids[0]) || {}).folderWant],
      [1, kept.Places, FLR + '/21 Sample Road']);
  }
  {
    const srv = require('net').createServer(s => s.end()).listen(0, '127.0.0.1');
    await new Promise(res => srv.once('listening', res));
    const port = srv.address().port;
    const up = await CLI.helperAnswering(port);
    await new Promise(res => srv.close(res));
    check('the helper check sees a port answering, and one that is not', [up, await CLI.helperAnswering(port)], [true, false]);
    check('every --out defaults to the main checkout exports (the helper config\'s one)', CLI.MAIN_EXPORTS, require('../helper/config.js').MAIN_EXPORTS);
    // check reads the database only: a PC with the helper's account but no Asana token can still run it
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-backfill-home-')), was = process.env.GVC_HELPER_HOME;
    fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ pairCode: '000000', helperEmail: 'h@example.test', helperPassword: 'x' }));
    process.env.GVC_HELPER_HOME = home;
    try {
      const noTokenFor = f => { try { f(); return null; } catch (e) { return /No Asana token/.test(e.message) ? 'no token' : e.message; } };
      check('check builds only the database door (no Asana token needed)', noTokenFor(() => CLI.realDeps({ check: true })), null);
      check('plan, run and undo still need the Asana token', noTokenFor(() => CLI.realDeps()), 'no token');
    } finally { if (was === undefined) delete process.env.GVC_HELPER_HOME; else process.env.GVC_HELPER_HOME = was; }
    check('a task market comes from its listing project', CLI.marketOfProjects({ NYC: 'a', FL: 'b' }, [{ market: 'NJ', asana: { projectGid: 'c' } }]).get('c'), 'NJ');
  }

  /* ---------- fix round 1: ignored tasks kept, nothing swallowed, undo guarded ---------- */
  {
    // gather keeps an ignored, unlinked List Side task: the planner decides about it
    const g = drive([]);
    const db = fakeDb();
    const ign = { gid: 'gi1', project_gid: 'projFL', kind: 'listing', name: '31 Sample Rd', ignored: true, property_id: null, pitch_id: null,
      fields: { 'Deal Side': 'List Side', 'Sale/Rent': 'For Sale', '📍 City/Hood': 'Testville', '📍 County': 'Testcounty', '📍 Zip': '00001', 'ℹ️ Property Type': ['Condo'] } };
    const c = cliDeps(g, db, [ign]);
    const input = await CLI.gather(c.deps);
    const got = input.tasks.find(t => t.gid === 'gi1');
    check('gather keeps an ignored, unlinked List Side task (with ignored and its market)', [!!got, got && got.ignored, got && got.market], [true, true, 'FL']);
    let threw = null; try { PL.planBackfill(Object.assign({ overrides: {}, priorLogs: [] }, input)); } catch (e) { threw = e.message; }
    check('… and the planner takes it', threw, null);
  }
  {
    // a run comments on nothing, so a rename and a fill send no email to the task's followers
    const tasks = { t1: { name: 'old name', custom_fields: [{ gid: 'fz', name: '📍 Zip', resource_subtype: 'text', display_value: null }] } };
    const stories = [];
    const call = async (m, p, b) => {
      const t = /^\/tasks\/(\w+)/.exec(p);
      if (m === 'GET') return clone(Object.assign({ gid: t[1] }, tasks[t[1]]));
      if (m === 'POST') { stories.push(b.data.text); return {}; }
      if (m === 'PUT') { if (b.data.name) tasks[t[1]].name = b.data.name; Object.keys(b.data.custom_fields || {}).forEach(k => { tasks[t[1]].custom_fields[0].display_value = b.data.custom_fields[k]; }); return {}; }
    };
    const g = drive([]);
    const x = await run(g, [row('P:cm', [{ op: 'asana-name', gid: 't1', from: 'old name', to: 'mid name' }, { op: 'asana-field', gid: 't1', field: '📍 Zip', value: '00001' }]),
      row('P:cm2', [{ op: 'asana-name', gid: 't1', from: 'mid name', to: 'new name' }])], null, { call });
    const done = x.lines.filter(l => /^asana-/.test(l.op) && l.state === 'done');
    check('renames and fills are done with no note', [done.map(l => l.op + ': ' + (l.why || '')), x.res.notes['P:cm'], x.res.applied],
      [['asana-name: ', 'asana-field: ', 'asana-name: '], undefined, ['P:cm', 'P:cm2']]);
    check('no comment is posted', [tasks.t1.name, stories], ['new name', []]);
  }
  {
    // a failed changes insert: on the line, in the notes with the row id, printed by run; and on undo's line
    const g = drive([NJRENT + '/32 Sample Rd old/']);
    const db = fakeDb({ properties: [{ id: 'p1', drive_folder: NJRENT + '/32 Sample Rd old' }] });
    db.insert = async () => { throw new Error('changes refused'); };
    const x = await run(g, [row('P:ch', [{ op: 'rename', from: NJRENT + '/32 Sample Rd old', to: NJRENT + '/32 Sample Rd' },
      { op: 'db-folder', table: 'properties', id: 'p1', from: NJRENT + '/32 Sample Rd old', to: NJRENT + '/32 Sample Rd' }])], null, { db });
    const msg = 'Row P:ch: the change log line (drive_folder) could not be added: changes refused';
    check('a failed changes insert is on the done line and in the notes, with the row id', [x.lines.find(l => l.op === 'db-folder' && l.state === 'done').why, x.res.notes['P:ch'], db.t.properties[0].drive_folder],
      [msg, [msg], NJRENT + '/32 Sample Rd']);
    const u = await undo(g, x.file, { db });
    const ul = u.lines.find(l => l.op === 'db-folder');
    check('undo says a failed changes insert, never drops it', [ul.state, ul.why, u.res.notes.map(n => n.why), db.t.properties[0].drive_folder],
      ['done', 'Row P:ch: the change log line could not be added: changes refused', ['Row P:ch: the change log line could not be added: changes refused'], NJRENT + '/32 Sample Rd old']);
  }
  {
    // runCommand prints the notes; undo has run's two refusals
    const g = drive([FLR + '/33 Sample Rd/Marketing/Showsheet/Offer.pdf', FLR + '/33 Sample Rd/Marketing/Brochures/b.pdf']);
    const d33 = deal({ name: '33 Sample Rd', market: 'FL', folder: FLR + '/33 Sample Rd' });
    const db = dbOfDeals([d33]);
    const c = cliDeps(g, db, [Object.assign({ project_gid: 'projFL' }, d33.task)]);
    const door = fakeDoor();
    await CLI.planCommand({ deps: c.deps, door, out: g.exports, now: NOW, say: () => {} });
    door.tick(['P:' + d33.prop.place_id]);
    const said = [];
    const r = await CLI.runCommand({ deps: c.deps, door, sheetId: 'sheet-1', out: g.exports, driveRoot: g.root, now: NOW, helperUp: async () => false, say: s => said.push(s) });
    check('run prints each row note', said.some(s => s === '  P:' + d33.prop.place_id + ': Showsheet kept: it holds paperwork'), true);
    const err = async o => { try { await CLI.undoCommand(Object.assign({ deps: c.deps, door, sheetId: 'sheet-1', out: g.exports, logFile: r.logFile, driveRoot: g.root, now: NOW, say: () => {} }, o)); return null; } catch (e) { return e.message; } };
    check('undo refuses while the helper is running', await err({ helperUp: async () => true }), 'The helper is running. Stop it first, so nothing scans or makes a piece mid-undo.');
    check("undo refuses when the drive isn't there", await err({ helperUp: async () => false, driveRoot: path.join(g.root, 'nope') }), path.join(g.root, 'nope') + " isn't there: is Google Drive for Desktop running?");
    check('nothing was undone', [g.has(FLR + '/33 Sample Rd/Brochure/b.pdf'), fs.readdirSync(g.exports).filter(f => /^backfill-undo-/.test(f)).length, door.unticks.length], [true, 0, 0]);
  }

  fs.rmSync(scratch, { recursive: true, force: true });
  console.log(pass + ' passed' + (fail ? ', ' + fail + ' failed' : ''));
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('FAIL (threw) ' + (e && e.stack || e)); try { fs.rmSync(scratch, { recursive: true, force: true }); } catch (x) { /* */ } process.exit(1); });
