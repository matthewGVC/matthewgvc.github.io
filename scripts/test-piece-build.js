/* ============================================================
   The helper makes and rebuilds a job's pieces itself (0017; overturns D89,
   D91): the queue (helper/piece-build.js) with a made-up database, the
   folder reads a browser on the desktop may ask for (routes.js /job-tree,
   /job-file and pdf/lay.js readJobFile), and, with a site to load, the real
   thing end to end: the piece's own page laid out in the hidden browser from a
   made-up job folder (pdf/lay.js), then drawn (pdf/render.js).

     BASE=http://localhost:8080 node scripts/test-piece-build.js
     (without BASE, or NO_BROWSER=1, the browser part is skipped)
   Made-up jobs and files only; everything is written under the system temp folder.
   ============================================================ */
'use strict';

const fs = require('fs'), os = require('os'), path = require('path');
const { createBuilder } = require('../helper/piece-build.js');
const { readJobFile, pageUrl } = require('../helper/pdf/lay.js');
const { treeOf } = require('../helper/scan.js');

let pass = 0;
const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
function put(root, rel, buf) {
  const abs = path.join(root, ...rel.split('/'));
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, buf || PNG);
  return abs;
}

/* a database in memory, as the helper's supabase.js client sees it */
function fakeDb(T, o) {
  o = o || {};
  const calls = { rpc: [], updates: [] };
  const match = (row, m) => Object.keys(m || {}).every(k => String(row[k]) === String(m[k]));
  return {
    calls,
    ready: () => true,
    async select(table, m, cols, opts) {
      if (o.missing) throw Object.assign(new Error('GET /rest/v1/' + table + ' failed (404)'), { status: 404 });
      let rows = (T[table] || []).filter(r => match(r, m));
      if (opts && opts.order === 'asked_at.asc') rows = rows.slice().sort((a, b) => (a.asked_at < b.asked_at ? -1 : 1));
      if (opts && opts.limit) rows = rows.slice(0, opts.limit);
      return JSON.parse(JSON.stringify(rows));
    },
    async update(table, m, patch) {
      calls.updates.push([table, m, patch]);
      const rows = (T[table] || []).filter(r => match(r, m));
      rows.forEach(r => Object.assign(r, patch));
      return JSON.parse(JSON.stringify(rows));
    },
    async remove(table, m) {
      const keep = [], gone = [];
      (T[table] || []).forEach(r => (match(r, m) ? gone : keep).push(r));
      T[table] = keep;
      return gone;
    },
    async rpc(name, args) {
      if (name === 'piece_request_age') return o.age === undefined ? null : o.age;
      if (name === 'may_make_piece_for') { calls.asked = (calls.asked || []).concat(args.p_request); return o.may === undefined ? true : o.may; }
      calls.rpc.push([name, JSON.parse(JSON.stringify(args))]);
      if (o.conflict) throw Object.assign(new Error('POST /rest/v1/rpc/save_piece_build failed (400): conflict'), { status: 400 });
      const req = T.piece_requests.find(r => r.id === args.p_request);
      req.status = 'done'; req.result = { name: args.p_output.name };
      return {};
    }
  };
}

(async () => {
  /* ---------- the queue, with everything around it made up ---------- */
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-build-'));
  const JOB = 'GVC - New York/Building Information/100 Example St/4A';
  const jobAbs = path.join(root, ...JOB.split('/'));
  put(jobAbs, 'Photos/Edited/01.jpg'); put(jobAbs, 'Photos/Edited/02.jpg');
  put(jobAbs, 'Floorplan/v2/Plan v2.jpg');
  put(jobAbs, 'Docs/Exclusive - Jane Client.pdf', Buffer.from('%PDF private'));
  const T = {
    properties: [{ id: 'p1', slug: '100-example-st-4a', label: '100 Example St, 4A', market: 'NYC', core: { address: '100 Example St', unit: '4A' }, drive_folder: JOB },
      { id: 'p2', slug: 'no-folder', label: 'No Folder', market: 'NJ', core: { address: '2 Nowhere Ln' } },
      { id: 'p3', slug: 'paper', label: 'Paper', market: 'NJ', core: { address: '3 Paper St' }, drive_folder: 'GVC - New Jersey/Docs/3 Paper St' }],
    pitches: [],
    documents: [{ property_id: 'p1', tool: 'showsheet', version: 4, state: { x: 1 }, output: null, outputs: [] }],
    piece_requests: [
      { id: 'r2', property_id: 'p1', tool: 'brochure', status: 'waiting', asked_at: '2026-10-29T10:05:00Z' },
      { id: 'r1', property_id: 'p1', tool: 'showsheet', status: 'waiting', asked_at: '2026-10-29T10:00:00Z' },
      { id: 'r3', property_id: 'p2', tool: 'showsheet', status: 'waiting', asked_at: '2026-10-29T10:06:00Z' },
      { id: 'r4', property_id: 'p3', tool: 'signage', status: 'waiting', asked_at: '2026-10-29T10:07:00Z' },
      { id: 'r5', property_id: 'p1', tool: 'pitch-map', status: 'waiting', asked_at: '2026-10-29T10:08:00Z' }
    ]
  };
  const db = fakeDb(T);
  const lays = [], renders = [];
  const NOW = new Date('2026-10-29T12:00:00Z');
  const b = createBuilder({
    db, driveRoot: root, siteBase: 'http://localhost:9', today: () => '2026-10-29', now: () => NOW, sleep: async () => {},
    treeOf,
    layPiece: async x => {
      lays.push(x);
      if (x.tool === 'brochure') return { why: 'Drive hasn\'t downloaded 03.jpg on Matt\'s desktop yet.' };
      return { state: { address: '100 Example St', drawn: x.tool }, storable: { kept: true }, builtFrom: { v: 1, via: 'helper', facts: { price: 1 } }, paper: 'a5' };
    },
    render: async x => { renders.push(x); return { pdf: Buffer.from('%PDF-1.4 drawn ' + x.tool), pages: 2 }; },
    driveLink: () => 'https://drive.google.com/file/d/MADE/view'
  });
  const first = await b.runOne();
  check('queue: the oldest waiting request first', first, { done: 'r1', name: 'Showsheet - 100 Example St 4A - 2026-10-29.pdf' });
  check('queue: claimed before it was made (waiting → working, only if still waiting)', db.calls.updates[0], ['piece_requests', { id: 'r1', status: 'waiting' }, { status: 'working', started_at: NOW.toISOString() }]);
  const lay = lays[0];
  check('lay: the job, its records and its folder\'s tree handed to the page', [lay.tool, lay.kind, lay.row.id, lay.docs.length, lay.jobAbs === jobAbs, lay.siteBase],
    ['showsheet', 'listing', 'p1', 1, true, 'http://localhost:9']);
  const names = JSON.stringify(lay.tree);
  check('lay: the tree has the photos and plans, never paperwork', [/01\.jpg/.test(names), /Plan v2\.jpg/.test(names), /Jane Client/.test(names)], [true, true, false]);
  check('render: what the page laid out, on its paper', renders[0], { tool: 'showsheet', state: { address: '100 Example St', drawn: 'showsheet' }, paper: 'a5', siteBase: 'http://localhost:9' });
  check('write: into Showsheet\\ at the top, made for it', fs.existsSync(path.join(jobAbs, 'Showsheet', 'Showsheet - 100 Example St 4A - 2026-10-29.pdf')), true);
  const [rpcName, args] = db.calls.rpc[0] || [];
  check('record: save_piece_build with the request, the version read and what the page keeps', [rpcName, args.p_request, args.p_version, args.p_state, args.p_built_from.via],
    ['save_piece_build', 'r1', 4, { kept: true }, 'helper']);
  check('record: the file as written', [args.p_output.path, args.p_output.name, args.p_output.url, args.p_output.paper, args.p_output.via, args.p_output.madeAt, args.p_archived],
    ['Showsheet/Showsheet - 100 Example St 4A - 2026-10-29.pdf', 'Showsheet - 100 Example St 4A - 2026-10-29.pdf', 'https://drive.google.com/file/d/MADE/view', 'a5', 'helper', NOW.toISOString(), null]);
  check('record: the request is done', T.piece_requests.find(r => r.id === 'r1').status, 'done');

  const rest = await b.runAll();
  check('queue: the rest in order', rest.map(r => r.done || r.failed), ['r2', 'r3', 'r4', 'r5']);
  const msg = id => T.piece_requests.find(r => r.id === id);
  check('the page refuses: failed with its sentence, nothing drawn or written', [msg('r2').status, msg('r2').message, renders.length, fs.existsSync(path.join(jobAbs, 'Brochure'))],
    ['failed', 'Drive hasn\'t downloaded 03.jpg on Matt\'s desktop yet.', 1, false]);
  check('no folder linked: failed before anything is laid out', [msg('r3').status, msg('r3').message, lays.length], ['failed', 'This listing has no Drive folder linked.', 2]);
  check('a paperwork folder: refused', [msg('r4').status, msg('r4').message], ['failed', 'The workspace doesn\'t write into that folder.']);
  check('the map is not made here', [msg('r5').status, msg('r5').message], ['failed', 'The helper can\'t make a pitch-map from a job.']);
  check('every failure is dated', ['r2', 'r3', 'r4', 'r5'].every(id => msg(id).finished_at === NOW.toISOString()), true);
  check('nothing left waiting', await b.runOne(), null);

  // a rebuild the same day: never overwrites; the record's own older file goes to Archive
  T.documents[0].output = Object.assign({}, args.p_output, { size: fs.statSync(path.join(jobAbs, 'Showsheet', args.p_output.name)).size,
    modified: fs.statSync(path.join(jobAbs, 'Showsheet', args.p_output.name)).mtime.toISOString() });
  T.documents[0].outputs = [T.documents[0].output];
  T.documents[0].version = 5;
  T.piece_requests.push({ id: 'r6', property_id: 'p1', tool: 'showsheet', status: 'waiting', asked_at: '2026-10-29T11:00:00Z' });
  const again = await b.runOne();
  const a2 = db.calls.rpc[db.calls.rpc.length - 1][1];
  check('rebuild: a new file, the older one moved into Archive', [again.name, a2.p_version, a2.p_archived && a2.p_archived.to],
    ['Showsheet - 100 Example St 4A - 2026-10-29 (2).pdf', 5, 'Showsheet/Archive/Showsheet - 100 Example St 4A - 2026-10-29.pdf']);

  // older files that couldn't be moved are recorded with the piece: eight named, the rest counted
  {
    const T7 = JSON.parse(JSON.stringify(T)), sheets = path.join(jobAbs, 'Showsheet'), was = new Date('2026-06-12T12:00:00Z'), realRename = fs.renameSync;
    T7.documents = [];
    const make = async () => {
      T7.piece_requests = [{ id: 'k1', property_id: 'p1', tool: 'showsheet', status: 'waiting', asked_at: '2026-10-29T12:00:00Z' }];
      const db7 = fakeDb(T7), said = [];
      await createBuilder({ db: db7, driveRoot: root, siteBase: 'x', today: () => '2026-10-30', now: () => NOW, sleep: async () => {}, treeOf, log: m => said.push(m),
        layPiece: async () => ({ state: {}, storable: {}, builtFrom: { v: 1 }, paper: 'a5' }), render: async () => ({ pdf: Buffer.from('%PDF'), pages: 1 }), driveLink: () => null }).runOne();
      return { out: db7.calls.rpc[0][1].p_output, said };
    };
    for (let i = 0; i < 10; i++) { const f = path.join(sheets, 'Open file ' + i + '.ai'); fs.writeFileSync(f, 'x'); fs.utimesSync(f, was, was); }
    fs.renameSync = (f, t) => { if (/Open file/.test(f)) throw Object.assign(new Error('busy'), { code: 'EBUSY' }); return realRename(f, t); };
    let g;
    try { g = await make(); } finally { fs.renameSync = realRename; }
    check('left: eight named, the rest counted, all said in the log', [g.out.left[0], g.out.left.length, g.out.leftMore, g.said.filter(m => /^not archived \(stuck\)/.test(m)).length], [{ name: 'Open file 0.ai', why: 'stuck' }, 8, 2, 8]);
    g = await make();
    check('left: once they can be moved they go, and nothing is said', ['left' in g.out, 'leftMore' in g.out, fs.readdirSync(sheets).filter(n => /Open file/.test(n))], [false, false, []]);
  }

  // showsheets for ops (0097): only the files the person was shown move; the asker is checked again
  {
    const JOB8 = 'GVC - New Jersey/1. Residential Sales/1. Resale/Deal/510 Deal Lake Drive', job8 = path.join(root, ...JOB8.split('/')), dir8 = path.join(job8, 'Showsheet'), was = new Date('2026-06-12T12:00:00Z');
    const OWN = 'Showsheet - 510 Deal Lake Drive - 2026-06-01.pdf', PDFNAME = 'Showsheet - 510 Deal Lake Drive - 2026-10-29.pdf', ids = {};
    const file = (name, id) => { const f = path.join(dir8, name); fs.mkdirSync(dir8, { recursive: true }); fs.writeFileSync(f, 'x ' + name); fs.utimesSync(f, was, was); if (id) ids[name] = id; return fs.statSync(f); };
    const top = () => fs.readdirSync(dir8).filter(n => n !== 'Archive').sort(), old = () => { try { return fs.readdirSync(path.join(dir8, 'Archive')).sort(); } catch (e) { return []; } };
    const fill = () => {
      fs.rmSync(dir8, { recursive: true, force: true }); Object.keys(ids).forEach(k => delete ids[k]);
      const own = file(OWN, 'own-id'); file('Showsheet final.pdf', 'hand-id'); file('Sheet.ai', 'ai-id'); file('passport.jpg', 'pass-id'); file('Offer.pdf', 'offer-id'); file('510 Deal Lake Drive flyer.pdf', 'added-id'); file('Notes.gdoc', 'doc-id');
      return [{ via: 'helper', name: OWN, path: 'Showsheet/' + OWN, size: own.size, modified: own.mtime.toISOString() }, { via: 'added', name: '510 Deal Lake Drive flyer.pdf', path: 'x', files: [{ id: 'added-id', name: '510 Deal Lake Drive flyer.pdf' }] }];
    };
    const ALL8 = [['own-id', OWN], ['hand-id', 'Showsheet final.pdf'], ['ai-id', 'Sheet.ai'], ['added-id', '510 Deal Lake Drive flyer.pdf'], ['doc-id', 'Notes']].map(x => ({ id: x[0], name: x[1] }));
    const go = async (seen, o) => {
      o = o || {}; const outputs = fill(); if (o.before) o.before();
      const T8 = { properties: [{ id: 'd1', label: '510 Deal Lake Drive', market: 'NJ', core: { address: '510 Deal Lake Drive' }, drive_folder: JOB8 }], documents: [{ property_id: 'd1', tool: 'showsheet', version: 1, state: {}, output: outputs[0], outputs }],
        piece_requests: [{ id: 's1', property_id: 'd1', tool: 'showsheet', status: 'waiting', asked_at: '2026-10-29T12:00:00Z', seen }] };
      const db8 = fakeDb(T8, { may: o.may, age: o.age }); let laid = 0;
      await createBuilder({ db: db8, driveRoot: root, siteBase: 'x', today: () => '2026-10-29', now: () => NOW, sleep: async () => {}, treeOf, idOf: abs => ids[path.basename(abs)] || null,
        layPiece: async () => { laid++; return { state: {}, storable: {}, builtFrom: { v: 1 }, paper: 'a5' }; }, render: async () => { if (o.during) o.during(); return { pdf: Buffer.from('%PDF'), pages: 1 }; }, driveLink: () => null }).runOne();
      const r = T8.piece_requests[0], rec = db8.calls.rpc[0];
      return { r, laid, asked: db8.calls.asked, out: rec && rec[1].p_output, top: top(), old: old() };
    };
    let g = await go(ALL8);
    check('ops: what was shown moves (own by its record, by hand, added, a Google Doc); paperwork and private stay, never named', [g.r.status, g.top, g.old, 'left' in g.out, g.asked],
      ['done', ['Offer.pdf', PDFNAME, 'passport.jpg'], ['510 Deal Lake Drive flyer.pdf', 'Notes.gdoc', 'Sheet.ai', 'Showsheet final.pdf', OWN].sort(), false, ['s1']]);
    const owner = await go(null);
    check('the owner: the same move, with no list', [owner.r.status, owner.top, owner.old], [g.r.status, g.top, g.old]);
    g = await go(ALL8, { before: () => file('Another.pdf', 'late-id') });
    check('a file added after they looked: nothing laid out, made or moved, and it says so', [g.r.status, g.r.message, g.laid, g.old, g.top.length], ['failed', 'A file was added to the Showsheet folder after you looked. Look again, then press Make.', 0, [], 8]);
    g = await go(ALL8.map(f => (f.id === 'hand-id' ? { id: 'another-id', name: f.name } : f)));
    check('the same name but another file: not the one they saw', [g.r.status, g.laid, g.old], ['failed', 0, []]);
    g = await go(ALL8, { during: () => file('Came in.pdf', 'late-id') });
    check('one that turns up while it is made stays, and is said', [g.r.status, g.top, g.out.left, 'leftMore' in g.out], ['done', ['Came in.pdf', 'Offer.pdf', PDFNAME, 'passport.jpg'].sort(), [{ name: 'Came in.pdf', why: 'new' }], false]);
    g = await go(ALL8, { before: () => { delete ids['Sheet.ai']; } });
    check('the same name saved again, with no Drive id yet: not the one they saw', [g.r.status, g.laid, g.old], ['failed', 0, []]);
    g = await go(ALL8, { during: () => { delete ids['Sheet.ai']; } });
    check('and while it is made: it stays, and is said', [g.r.status, g.top.indexOf('Sheet.ai') !== -1, g.out.left], ['done', true, [{ name: 'Sheet.ai', why: 'new' }]]);
    g = await go(ALL8, { before: () => { fs.renameSync(path.join(dir8, 'Showsheet final.pdf'), path.join(dir8, 'Client notes.pdf')); ids['Client notes.pdf'] = 'hand-id'; } });
    check('renamed to something private since: it stays, unsaid', [g.r.status, g.top.indexOf('Client notes.pdf') !== -1, 'left' in g.out], ['done', true, false]);
    g = await go([]); check('shown an empty folder, and there is something in it: nothing is made', [g.r.status, g.laid], ['failed', 0]);
    const fresh8 = n => { file(n, 'made-since'); const t = new Date(); fs.utimesSync(path.join(dir8, n), t, t); };
    g = await go(ALL8, { age: 60, before: () => fresh8('By hand.pdf') });
    check('but a person\'s file saved since is still "look again"', [g.r.status, g.laid, g.old], ['failed', 0, []]);
    g = await go(ALL8, { age: 60, during: () => { const t = new Date(); fs.utimesSync(path.join(dir8, '510 Deal Lake Drive flyer.pdf'), t, t); } });
    check('one marked current, then changed after the press: it stays, and is said', [g.r.status, g.out.left], ['done', [{ name: '510 Deal Lake Drive flyer.pdf', why: 'new' }]]);
    // the office computer stopped just after it saved one; a folder that isn't the one they looked at; the system's own words
    g = await go(ALL8, { before: () => file(PDFNAME, 'made-before') });
    check('one named the workspace\'s way but older than the press: a file they weren\'t shown, no more', g.r.message, 'A file was added to the Showsheet folder after you looked. Look again, then press Make.');
    g = await go(ALL8, { age: 60, before: () => fresh8(PDFNAME) });
    check('made and saved before the computer stopped: says to look at it, and makes no second', [g.r.status, /^There's a \w+ in the folder you weren't shown\. It may be the one you asked for, saved just before the office computer stopped\./i.test(g.r.message), g.laid, g.old], ['failed', true, 0, []]);
    g = await go([{ id: 'elsewhere-1', name: 'a.pdf' }, { id: 'elsewhere-2', name: 'b.pdf' }]);
    check('not one of the files they saw is there: it says so, not "a file was added"', [g.r.status, g.r.message, g.laid], ['failed', 'None of the files you were shown are in the Showsheet folder now, so nothing was made. Look again, then press Make.', 0]);
    g = await go(ALL8, { during: () => { throw Object.assign(new Error('EPERM: operation not permitted, scandir C:\\secret'), { code: 'EPERM' }); } });
    check('the system\'s own words never reach the page', [g.r.status, /EPERM|scandir|secret/.test(g.r.message), /^The office computer couldn't finish the \w+\. Press Make again in a few minutes\.$/i.test(g.r.message)], ['failed', false, true]);
    g = await go(ALL8, { may: false });
    check('whoever asked may not any more: nothing is made', [g.r.status, g.r.message, g.laid, g.old], ['failed', 'This can\'t be made from here any more, so nothing was made. The job may have changed, or another one uses its folder now. Open the page again to see.', 0, []]);
    fs.rmSync(dir8, { recursive: true, force: true }); const T9 = { properties: [{ id: 'd1', label: 'x', market: 'NJ', core: { address: '510 Deal Lake Drive' }, drive_folder: JOB8 }], documents: [], piece_requests: [{ id: 's2', property_id: 'd1', tool: 'showsheet', status: 'waiting', asked_at: '2026-10-29T12:00:00Z', seen: [] }] };
    fs.mkdirSync(job8, { recursive: true });
    await createBuilder({ db: fakeDb(T9), driveRoot: root, siteBase: 'x', today: () => '2026-10-29', now: () => NOW, sleep: async () => {}, treeOf, layPiece: async () => ({ state: {}, storable: {}, builtFrom: { v: 1 }, paper: 'a5' }), render: async () => ({ pdf: Buffer.from('%PDF'), pages: 1 }), driveLink: () => null }).runOne();
    check('no folder yet: made, with the folder', [T9.piece_requests[0].status, top()], ['done', [PDFNAME]]);
  }

  // what was saved after the press stays (the coordinator, 2027-01-01: not an older version); what was there before it goes, as Matt kept it (2026-12-31)
  {
    const JOB9 = 'GVC - New York/Building Information/900 Press St/1A', job9 = path.join(root, ...JOB9.split('/')), dir9 = path.join(job9, 'Showsheet'), MIN = 60000;
    const PDF = d => 'Showsheet - 900 Press St 1A - ' + d + '.pdf', put9 = (n, at) => { const f = path.join(dir9, n); fs.mkdirSync(dir9, { recursive: true }); fs.writeFileSync(f, n); fs.utimesSync(f, new Date(at), new Date(at)); };
    const T9 = { properties: [{ id: 'n1', label: '900 Press St 1A', market: 'NYC', core: { address: '900 Press St', unit: '1A' }, drive_folder: JOB9 }], documents: [], piece_requests: [] };
    const press = async (age, o9) => {
      o9 = o9 || {}; T9.piece_requests = [{ id: 'q' + Math.random(), property_id: 'n1', tool: 'showsheet', status: 'waiting', seen: o9.seen || null, asked_at: 'the database\'s own time, never compared with this computer\'s' }];
      const d9 = fakeDb(T9, { age }); await new Promise(r => setTimeout(r, 40));   // Windows dates a file by a clock that ticks every 16 ms: two presses in one tick would look alike
      await createBuilder({ db: d9, driveRoot: root, siteBase: 'x', today: () => '2026-10-29', now: () => NOW, sleep: async () => {}, treeOf, layPiece: async () => ({ state: {}, storable: {}, builtFrom: { v: 1 }, paper: 'a5' }),
        render: async () => { if (o9.during) o9.during(); return { pdf: Buffer.from('%PDF'), pages: 1 }; }, driveLink: () => null }).runOne();
      const r = d9.calls.rpc.filter(c => c[0] === 'save_piece_build')[0]; if (T9.piece_requests[0].status !== 'done') T9.piece_requests[0].status = r ? 'done' : 'failed';
      return { status: T9.piece_requests[0].status, left: r ? r[1].p_output.left || [] : null, top: fs.readdirSync(dir9).filter(n => n !== 'Archive').sort() };
    };
    const t0 = Date.now();
    put9('before.ai', t0 - 20 * MIN); put9('while the PC was off.ai', t0 - 5 * MIN); put9(PDF('2026-10-28'), t0 - 4 * MIN); put9('Showsheet - 900 Press St 1A - by hand.pdf', t0 - 3 * MIN);
    let x = await press(600, { during: () => put9('just now.ai', Date.now() - 1000) });
    check('pressed ten minutes ago: before it goes; after it, or during the make, stays and is said; the workspace\'s own goes whenever it was made', [x.status, x.top, x.left],
      ['done', ['Showsheet - 900 Press St 1A - by hand.pdf', PDF('2026-10-29'), 'just now.ai', 'while the PC was off.ai'].sort(), ['just now.ai', 'Showsheet - 900 Press St 1A - by hand.pdf', 'while the PC was off.ai'].map(name => ({ name, why: 'new' }))]);
    x = await press(0);
    check('pressed again: what had stayed is older now, so it goes, and so does the last press\'s PDF', [x.top.length, /^Showsheet - 900 Press St 1A - 2026-10-29/.test(x.top[0]), x.left], [1, true, []]);
    x = await press(600);
    check('a second press made before the first was finished, or a try after a failure: the earlier PDF isn\'t left behind', [x.top.length, x.left], [1, []]);
    x = await press(600, { seen: [] });
    check('ops, and a file under the workspace\'s own name that they weren\'t shown (saved by hand, or a try the PC restarted in): nothing is made or moved, so they look again', [x.status, x.top.length, x.left], ['failed', 1, null]);
    const mid = PDF('2026-10-29').replace('.pdf', ' (9).pdf'); fs.rmSync(dir9, { recursive: true, force: true }); x = await press(600, { seen: [], during: () => put9(mid, Date.now() - 1000) });
    check('...and one that turns up during the make stays, and is said', [x.status, x.top.indexOf(mid) !== -1, x.left], ['done', true, [{ name: mid, why: 'new' }]]);
    fs.rmSync(dir9, { recursive: true, force: true }); await press(0);
    put9('old.ai', Date.now() - 5000); x = await press(null);
    check('the time can\'t be told: as before', [x.top.length, x.left], [1, []]);
    fs.rmSync(job9, { recursive: true, force: true });
  }

  // the piece saved elsewhere while the helper made it: the file is said, the request failed
  const T2 = JSON.parse(JSON.stringify(T)); T2.piece_requests = [{ id: 'c1', property_id: 'p1', tool: 'showsheet', status: 'waiting', asked_at: '2026-10-29T11:00:00Z' }];
  const db2 = fakeDb(T2, { conflict: true });
  const b2 = createBuilder({ db: db2, driveRoot: root, siteBase: 'x', today: () => '2026-10-29', now: () => NOW, sleep: async () => {}, treeOf,
    layPiece: async () => ({ state: {}, storable: {}, builtFrom: { v: 1 }, paper: 'a5' }), render: async () => ({ pdf: Buffer.from('%PDF'), pages: 1 }), driveLink: () => null });
  await b2.runOne();
  check('conflict: the request fails, naming the file already on Drive', [T2.piece_requests[0].status, T2.piece_requests[0].message],
    ['failed', 'Saved Showsheet - 100 Example St 4A - 2026-10-29.pdf to Drive, but the showsheet was saved somewhere else while the helper made it. Ask again.']);

  // Drive for Desktop's stand-in id ("local-249850") until the upload lands: the helper waits for
  // the real one (up to LINK_MS), so the record never carries a link that opens nothing
  const { driveLink } = require('../helper/drive-link.js');
  const { LINK_MS } = require('../helper/piece-build.js');
  if (process.platform === 'win32') {
    const f = put(root, 'stream-test.pdf', Buffer.from('%PDF'));
    fs.writeFileSync(f + ':user.drive.id', 'local-249850');
    check('drive-link: a stand-in local- id is no id yet', driveLink(f, false), null);
    fs.writeFileSync(f + ':user.drive.id', '1WmlSw_rzYZVFuBlKo8rrRt3KITHEdk4x');
    check('drive-link: the real id is the file link', driveLink(f, false), 'https://drive.google.com/file/d/1WmlSw_rzYZVFuBlKo8rrRt3KITHEdk4x/view');
    fs.unlinkSync(f);
  }
  const T5 = JSON.parse(JSON.stringify(T)); T5.piece_requests = [{ id: 'l1', property_id: 'p1', tool: 'showsheet', status: 'waiting', asked_at: '2026-10-29T11:30:00Z' }];
  let looks = 0, slept = 0;
  const db5 = fakeDb(T5);
  const b5 = createBuilder({ db: db5, driveRoot: root, siteBase: 'x', today: () => '2026-10-29', now: () => NOW, sleep: async ms => { slept += ms; }, treeOf,
    layPiece: async () => ({ state: {}, storable: {}, builtFrom: { v: 1 }, paper: 'a5' }), render: async () => ({ pdf: Buffer.from('%PDF'), pages: 1 }),
    driveLink: () => (++looks > 70 ? 'https://drive.google.com/file/d/REAL1234567/view' : null) });
  await b5.runOne();
  check('real link: waited past a minute for the real id, then recorded it', [T5.piece_requests[0].status, looks, slept, LINK_MS >= 2 * 60 * 1000],
    ['done', 71, 70000, true]);
  check('real link: recorded with the piece', db5.calls.rpc[0][1].p_output.url, 'https://drive.google.com/file/d/REAL1234567/view');

  // a helper that stopped mid-build: its request waits again; old finished ones are cleared
  const T3 = { piece_requests: [{ id: 'w1', status: 'working' }, { id: 'd1', status: 'done', finished_at: '2026-09-01T00:00:00Z' }, { id: 'd2', status: 'failed', finished_at: '2026-10-28T00:00:00Z' }] };
  const b3 = createBuilder({ db: fakeDb(T3), driveRoot: root, now: () => NOW, treeOf, layPiece: async () => ({}), render: async () => ({}) });
  await b3.recover();
  await b3.clean();
  check('recover and clean', T3.piece_requests.map(r => [r.id, r.status]), [['w1', 'waiting'], ['d2', 'failed']]);
  // before migration 0017 the table isn't there: quiet
  const b4 = createBuilder({ db: fakeDb({}, { missing: true }), driveRoot: root, treeOf, layPiece: async () => ({}), render: async () => ({}), log: m => { throw new Error('logged ' + m); } });
  check('no table yet: nothing done, nothing logged', await b4.runAll(), []);
  check('poke answers at once', b4.poke(), { ok: true });

  /* ---------- the files a page may read ---------- */
  const rd = rel => { try { const f = readJobFile(jobAbs, rel); return [f.type, f.buf.length > 0]; } catch (e) { return [e.status, e.message]; } };
  check('read: a photo', rd('Photos/Edited/01.jpg'), ['image/jpeg', true]);
  check('read: a plan in "Floor plans"', (put(jobAbs, 'Floor plans/10E.jpg'), rd('Floor plans/10E.jpg')), ['image/jpeg', true]);
  check('read: never paperwork', rd('Docs/Exclusive - Jane Client.pdf')[0], 403);
  check('read: never out of the job', rd('../4B/Photos/x.jpg')[0], 400);
  check('read: never a non-picture, even allowed', (put(jobAbs, 'Marketing/notes.txt', Buffer.from('x')), rd('Marketing/notes.txt'))[0], 403);
  /* the flat piece folders and deal folders, in a job of their own (a photo in 5 Finals would change the e2e job's photos) */
  const flat = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-flat-'));
  const rdF = rel => { try { const f = readJobFile(flat, rel); return [f.type, f.buf.length > 0]; } catch (e) { return [e.status, e.message]; } };
  check('read: a picture in Pitch', (put(flat, 'Pitch/Map.png'), rdF('Pitch/Map.png')), ['image/png', true]);
  check('read: a picture in Docs refused', (put(flat, 'Docs/x.png'), rdF('Docs/x.png'))[0], 403);
  check('read: never a photo in another listing\'s year folder', (put(flat, '2026 listing/Photos/a.jpg'), rdF('2026 listing/Photos/a.jpg'))[0], 403);
  check('read: a photo in a deal folder', (put(flat, '2026 Sale/Photos/a.jpg'), rdF('2026 Sale/Photos/a.jpg')), ['image/jpeg', true]);
  check('read: the numbered photo folders and every flat piece folder, any case',
    ['Photos/5 Finals/a.jpg', 'showsheet/a.jpg', 'Brochure/a.jpg', 'POSTCARD/a.jpg', 'Signage/a.jpg', 'Open House/a.jpg', '2026 - Rental/Pitch/a.jpg'].map(r => (put(flat, r), rdF(r)[0])),
    ['image/jpeg', 'image/jpeg', 'image/jpeg', 'image/jpeg', 'image/jpeg', 'image/jpeg', 'image/jpeg']);
  check('read: the old pitch folders a map may be written into', ['Pitches/Map.png', 'Seller Pitch/Map.png', 'seller pitches/Map.png', '2026 Sale/Seller Pitch/Map.png'].map(r => (put(flat, r), rdF(r)[0])),
    ['image/png', 'image/png', 'image/png', 'image/png']);
  check('read: a deal folder then paperwork refused', (put(flat, '2026 Sale/Docs/a.jpg'), rdF('2026 Sale/Docs/a.jpg'))[0], 403);
  fs.rmSync(flat, { recursive: true, force: true });
  check('read: a missing file is said', rd('Photos/Edited/09.jpg'), [404, 'Drive hasn\'t got 09.jpg on this computer.']);
  check('read: a paperwork word in a photo name', (put(jobAbs, 'Photos/Edited/Signed contract.jpg'), rd('Photos/Edited/Signed contract.jpg'))[0], 403);
  check('page addresses', [pageUrl('postcard-sold', 'listing', 'a b', 'http://x/'), pageUrl('seller', 'pitch', 'q', 'http://x')],
    ['http://x/tools/postcard/?listing=a%20b&build=1&card=sold', 'http://x/tools/seller-package/?pitch=q&build=1']);
  const { jobReadRoutes } = require('../helper/routes.js');
  const jr = jobReadRoutes({ driveRoot: root, treeOf });
  const tr = await jr.tree({ folder: JOB });
  check('/job-tree: the scan\'s tree', [tr.ok, /01\.jpg/.test(JSON.stringify(tr.tree)), /Jane Client/.test(JSON.stringify(tr.tree))], [true, true, false]);
  const fr = await jr.file({ folder: JOB, file: 'Photos/Edited/02.jpg' });
  check('/job-file: base64 of the picture', [fr.ok, fr.type, Buffer.from(fr.data, 'base64').equals(PNG)], [true, 'image/jpeg', true]);
  const jrErr = b => jr.file(b).then(() => null, e => e.status);
  check('/job-file refusals', [await jrErr({ folder: 'GVC - New Jersey/Docs/x', file: 'Photos/a.jpg' }), await jrErr({ folder: JOB, file: 'Docs/Exclusive - Jane Client.pdf' }),
    await jrErr({ folder: '../../Windows', file: 'Photos/a.jpg' }), await jrErr({ folder: 'one', file: 'Photos/a.jpg' })], [403, 403, 400, 400]);
  check('/job-tree: a folder that is gone says so', (await jr.tree({ folder: 'GVC - New York/Gone/9 Gone St' })).tree.broken, true);

  /* ---------- end to end: the real pages laid out and drawn in the hidden browser ---------- */
  if (process.env.BASE && !process.env.NO_BROWSER) {
    const { layPiece } = require('../helper/pdf/lay.js');
    const { renderPiece } = require('../helper/pdf/render.js');
    const rec = (value, source) => ({ value, source: source || 'DE', bySource: { [source || 'DE']: value } });
    const row = { id: 'p1', slug: '100-example-st-4a', label: '100 Example St, 4A', kind: 'sale', market: 'NYC', stage: 'Live', version: 7,
      core: { address: '100 Example St', unit: '4A', neighborhood: 'Testville', propertyType: 'Condo', price: 4500000, beds: 3, baths: 2, commonCharges: 2100, taxesMonthly: 1900,
        agentIds: ['john-gasdaska'], buildingFeatures: ['Pre-war'], interiorFeatures: ['South exposure'],
        facts: { price: rec(4500000), beds: rec(3), baths: rec(2), commonCharges: rec(2100), taxesMonthly: rec(1900), buildingFeatures: rec(['Pre-war']), interiorFeatures: rec(['South exposure']) } },
      de: { listingUrl: 'https://www.elliman.com/new-york-city/100-example-st/4a/9001' }, drive_folder: JOB, photo_hero: null, photo_order: [] };
    const saved = { property_id: 'p1', tool: 'showsheet', version: 4, state: { residence: { features: ['Kept wording'] },
      listsFrom: { buildingFeatures: ['Pre-war'], interiorFeatures: ['South exposure'] } }, outputs: [] };   // the lists its wording came from: unchanged
    const tree = treeOf(jobAbs, 4);
    const sheet = await layPiece({ tool: 'showsheet', kind: 'listing', row, docs: [saved], tree, jobAbs, siteBase: process.env.BASE });
    check('e2e showsheet: laid out, nothing missing', sheet.why, undefined);
    check('e2e showsheet: two photos and the plan, inline, from the folder', [sheet.state.photos.length, sheet.state.photos.every(p => /^data:image\//.test(p.src)), /^data:image\//.test(sheet.state.floorplan || ''), sheet.paper],
      [2, true, true, 'a5']);
    check('e2e showsheet: the job\'s facts and the sheet\'s own wording', [sheet.state.address, sheet.state.price, sheet.state.residence.features], ['100 Example Street', '$4,500,000', ['Kept wording']]);
    check('e2e showsheet: built_from names the files it printed', [sheet.builtFrom.photos.front.path, sheet.builtFrom.photos.back.path, sheet.builtFrom.floorplan.path, sheet.builtFrom.via],
      ['Photos/Edited/01.jpg', 'Photos/Edited/02.jpg', 'Floorplan/v2/Plan v2.jpg', 'helper']);
    check('e2e showsheet: what is kept has paths, no pictures', [JSON.stringify(sheet.storable).includes('data:'), sheet.storable.photos.map(p => p.path)], [false, ['Photos/Edited/01.jpg', 'Photos/Edited/02.jpg']]);
    const pdf = await renderPiece({ tool: 'showsheet', state: sheet.state, paper: sheet.paper, siteBase: process.env.BASE });
    check('e2e showsheet: drawn as before, two pages', [pdf.pages, pdf.pdf.slice(0, 5).toString()], [2, '%PDF-']);

    const brochure = await layPiece({ tool: 'brochure', kind: 'listing', row, docs: [], tree, jobAbs, siteBase: process.env.BASE });
    check('e2e brochure: photos and the plan from the folder', [brochure.why, brochure.state.images.length, brochure.state.floorplans.length, brochure.builtFrom.tool], [undefined, 2, 1, 'brochure']);
    const sign = await layPiece({ tool: 'signage', kind: 'listing', row: Object.assign({}, row, { market: 'NJ' }), docs: [], tree, jobAbs, siteBase: process.env.BASE });
    check('e2e sign: the job\'s agents and its DE link', [sign.why, sign.state.agents, sign.builtFrom.listingUrl], [undefined, ['john-gasdaska'], 'https://www.elliman.com/new-york-city/100-example-st/4a/9001']);
    // a printed photo that can't be read (Drive's placeholder, a broken file): refused, named
    const JOB2 = 'GVC - New York/Building Information/100 Example St/5B', job2 = path.join(root, ...JOB2.split('/'));
    put(job2, 'Photos/Edited/01.jpg', Buffer.from('not a picture')); put(job2, 'Photos/Edited/02.jpg');
    const missing = await layPiece({ tool: 'showsheet', kind: 'listing', row: Object.assign({}, row, { drive_folder: JOB2 }), docs: [], tree: treeOf(job2, 4), jobAbs: job2, siteBase: process.env.BASE });
    check('e2e: a printed photo that can\'t be read is refused, named', /01\.jpg/.test(missing.why || ''), true);
  } else console.log('  (browser part skipped: set BASE to the local site)');

  fs.rmSync(root, { recursive: true, force: true });
  console.log('\n  ' + pass + ' passed' + (failures.length ? ', ' + failures.length + ' failed' : ''));
  if (failures.length) { console.log('\n  ' + failures.join('\n\n  ') + '\n'); process.exit(1); }
  console.log();
})().catch(e => { console.log('  FAIL ' + (e.stack || e)); process.exit(1); });
