/* The app working the asks to file what a person added (helper/file-marks-run.js), in the piece builder's loop, on made-up folders with a made-up
   database. A file's Drive id is its contents. Plain Node:  node scripts/test-file-marks-run.js */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const { fileMarks } = require('../helper/file-marks.js'), { createBuilder } = require('../helper/piece-build.js'), { createLook } = require('../helper/look.js'), F = require('../helper/drive-follow.js');
let pass = 0; const bad = [];
const check = (n, got, want) => { const g = JSON.stringify(got), w = JSON.stringify(want); if (g === w) pass++; else bad.push(n + '\n      expected ' + w + '\n      got      ' + g); };
const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-marks-')), NOW = new Date('2026-12-31T18:00:00Z');
const idOf = (p, dir) => (dir ? 'DIR' : fs.readFileSync(p, 'utf8'));
const mv = async (a, b) => { if (fs.existsSync(b) && a.toLowerCase() !== b.toLowerCase()) throw new Error('taken'); fs.renameSync(a, b); };
const ago = min => new Date(NOW - min * 60000).toISOString();
let n = 0;

/* one listing with files in its Brochure folder, and the database as the app sees it (the functions of the migration, in small) */
function home(files, o) {
  o = o || {};
  const rel = o.folder || 'GVC - New Jersey/1. Residential Sales/1. Resale/Sampletown/' + (++n) + ' Sample Ln', dir = path.join(ROOT, rel, 'Brochure');
  fs.mkdirSync(path.join(dir, 'Archive'), { recursive: true }); Object.keys(files).forEach(f => fs.writeFileSync(path.join(dir, f), files[f]));
  const T = { properties: [{ id: 'p1', label: n + ' Sample Ln', core: o.core || { address: n + ' Sample Ln' }, drive_folder: o.at || rel }], documents: [], file_marks: [], piece_requests: [] }, calls = [], said = [];
  const db = { T, calls, down: null,
    select: async (t, m, c, x) => { if (o.noTable && t === 'file_marks') throw Object.assign(new Error('404'), { status: 404 }); let r = (T[t] || []).filter(y => Object.keys(m || {}).every(k => y[k] === m[k])); if (x && x.order) r = r.slice().sort((a, b) => (a.asked_at < b.asked_at ? -1 : 1)); return JSON.parse(JSON.stringify(x && x.limit ? r.slice(0, x.limit) : r)); },
    update: async (t, m, patch) => { const r = (T[t] || []).filter(y => Object.keys(m).every(k => y[k] === m[k])); r.forEach(y => Object.assign(y, patch)); return r; },
    rpc: async (fn, a) => {
      calls.push(fn); if (db.down === fn) throw new Error('POST /rest/v1/rpc/' + fn + ' failed (503)');
      const m = T.file_marks.filter(x => x.id === a.p_id)[0];
      if (fn === 'claim_file_mark') { const x = T.file_marks.filter(y => y.status === 'waiting' || (y.status === 'working' && NOW - new Date(y.beat_at) > 300000)).sort((p, q) => (p.asked_at < q.asked_at ? -1 : 1))[0]; if (!x) return null; x.status = 'working'; x.beat_at = NOW.toISOString(); x.tries = (x.tries || 0) + 1; return JSON.parse(JSON.stringify(x)); }
      if (fn === 'note_file_mark') { if (m.status !== 'working') return false; if (a.p_plan) m.plan = JSON.parse(JSON.stringify(a.p_plan)); if (o.onBeat) o.onBeat(m, db); return true; }
      if (fn === 'fail_file_mark') { m.status = 'failed'; m.error = a.p_error; return true; }
      if (fn === 'finish_file_mark') { m.status = 'done'; m.output = a.p_output; m.result = a.p_result; return {}; }
      throw new Error('no ' + fn); } };
  const b = createBuilder({ db, driveRoot: o.root || ROOT, now: () => NOW, today: () => '2026-12-31', log: m => said.push(m), treeOf: () => ({}), layPiece: async () => ({ why: 'not now' }), render: async () => ({}), fileMarks: x => fileMarks(Object.assign({}, x, { idOf, mv: o.mv || mv })) });
  const nameOf = id => fs.readdirSync(dir).filter(f => f !== 'Archive' && fs.readFileSync(path.join(dir, f), 'utf8') === id)[0] || id;   // as the page sends it
  const ask = (keep, move, x) => { const m = Object.assign({ id: 'm' + (T.file_marks.length + 1), property_id: 'p1', tool: 'brochure', folder_id: 'DIR', keep: keep.map(id => ({ id, name: nameOf(id) })), move: move.map(id => ({ id, name: nameOf(id) })), plan: null, status: 'waiting', asked_at: ago(1), beat_at: null }, x); T.file_marks.push(m); return m; };
  return { T, db, b, ask, dir, said, calls, look: () => fs.readdirSync(dir).filter(x => x !== 'Archive').sort(), arch: () => fs.readdirSync(path.join(dir, 'Archive')).sort() };
}
const name = (h, end) => 'Brochure - ' + h.T.properties[0].label + ' - 2026-12-31' + end;

(async () => {
  let h = home({ 'new one.pdf': 'new', 'old.pdf': 'old' }), m = h.ask(['new'], ['old']), r = await h.b.runAll();
  check('an ask is worked: the files, then the record', [r, h.look(), h.arch(), m.status, m.output], [[{ done: 'm1' }], [name(h, '.pdf')], ['old.pdf'], 'done', { name: name(h, '.pdf'), path: 'Brochure/' + name(h, '.pdf'), url: 'https://drive.google.com/file/d/new/view', files: [{ id: 'new', name: name(h, '.pdf') }] }]);
  check('its result, and a log that names no file', [m.result, h.said], [{ moved: ['old.pdf'], left: [], unnamed: [], gone: 0, newcomers: 0 }, ['filed an added brochure: 1 current, 1 to Archive']]);

  // both queues, in the order asked
  h = home({ 'a.pdf': 'a' }); h.ask(['a'], [], { asked_at: ago(5) }); h.T.piece_requests.push({ id: 'r0', property_id: 'p1', tool: 'showsheet', status: 'waiting', asked_at: ago(9) }, { id: 'r1', property_id: 'p1', tool: 'showsheet', status: 'waiting', asked_at: ago(2) });
  check('a make asked before, the files, a make asked after', (await h.b.runAll()).map(x => x.done || x.failed), ['r0', 'm1', 'r1']);
  h = home({}, { noTable: true }); h.T.piece_requests.push({ id: 'r1', property_id: 'p1', tool: 'showsheet', status: 'waiting', asked_at: ago(2) });
  check('the table not there yet: makes go on as before', (await h.b.runAll()).map(x => x.failed), ['r1']);
  h = home({ 'a.pdf': 'a' }); h.ask(['a'], [], { status: 'working', beat_at: ago(2), plan: null });
  check('one worked on a moment ago is left alone', [await h.b.runAll(), h.calls], [[], []]);

  /* ---------- nothing moves, and it says so ---------- */
  const no = async (what, h2, say, x) => { const was = [h2.look(), h2.arch()], k = h2.ask(['a'], [], x); await h2.b.runAll(); check(what, [k.status, k.error, [h2.look(), h2.arch()]], ['failed', say, was]); };
  await no('a file arrived since', home({ 'a.pdf': 'a', 'b.pdf': 'b' }), 'The folder changed since you looked. Look again, then press again. Nothing was moved.');
  await no('Drive isn\'t running', home({ 'a.pdf': 'a' }, { root: path.join(ROOT, 'gone') }), 'Drive isn\'t running on the office computer. Nothing was moved.');
  await no('the listing\'s folder isn\'t there', home({ 'a.pdf': 'a' }, { at: 'GVC - New Jersey/1. Residential Sales/1. Resale/Sampletown/Nowhere' }), 'The listing\'s Drive folder isn\'t on the office computer. Nothing was moved.');
  await no('no folder linked', (() => { const x = home({ 'a.pdf': 'a' }); x.T.properties[0].drive_folder = null; return x; })(), 'This listing has no Drive folder linked. Nothing was moved.');
  { const x = home({ 'a.pdf': 'a' }, { folder: 'South Street Development Docs/1. Projects/1 Sample Ave, Sampletown' }), k = x.ask(['a'], []); await x.b.runAll(); check('South Street is never touched', [k.status, x.look(), /Nothing was moved\.$/.test(k.error)], ['failed', ['a.pdf'], true]); }
  { const x = home({ 'a.pdf': 'a' }, { folder: 'GVC - New Jersey/1. Residential Sales/1. Resale/Deal/5 Deal Lake Dr', core: { address: '5 Deal Lake Dr' } }); x.T.properties[0].label = '5 Deal Lake Dr'; const k = x.ask(['a'], []); await x.b.runAll();
    check('a home in the town of Deal is filed like any other', [k.status, x.look()], ['done', ['Brochure - 5 Deal Lake Dr - 2026-12-31.pdf']]); }
  { const x = home({ 'a.pdf': 'a' }, { core: { address: 'Offer House' } }), k = x.ask(['a'], []); await x.b.runAll(); check('a name that would read as paperwork is never given', [k.status, x.look()], ['failed', ['a.pdf']]); }

  { const x = home({ 'a.pdf': 'a' }), k = x.ask(['a'], [], { asked_at: '2027-01-01T04:30:00Z' }); await x.b.runAll(); check('named for New York\'s day when it was asked', x.look(), [name(x, '.pdf')]); }
  await no('a folder outside the market drives: its own words, nothing about making', home({ 'a.pdf': 'a' }, { folder: 'GVC - Nowhere/x/y' }), 'The listing\'s Drive folder is one the workspace doesn\'t change. Nothing was moved.');

  await no('the address was corrected after the press: no name they never saw', home({ 'a.pdf': 'a' }), 'The listing\'s address changed after you pressed, so the files would get another name than the one you saw. Look again, then press again. Nothing was moved.', { label: '9 Old Name Ln' });
  { const x = home({ 'a.pdf': 'a' }), k = x.ask(['a'], [], { label: x.T.properties[0].label }); await x.b.runAll(); check('the same name as they saw: filed', [k.status, x.look()], ['done', [name(x, '.pdf')]]); }

  /* ---------- stops ---------- */
  h = home({ 'new.pdf': 'new', 'o1.pdf': 'o1', 'o2.pdf': 'o2' }, { onBeat: (k, db) => { db.T.beats = (db.T.beats || 0) + 1; if (db.T.beats === 3) throw new Error('503'); } }); m = h.ask(['new'], ['o1', 'o2']);
  r = await h.b.runAll(); check('the database goes away half way: the ask is left as it is', [r, m.status, h.arch(), h.look().length], [[{ later: 'm1' }], 'working', ['o1.pdf'], 2]);
  fs.writeFileSync(path.join(h.dir, 'late.pdf'), 'late'); m.beat_at = ago(6); r = await h.b.runAll();
  check('and finished five minutes later from its plan, a newcomer left where it is', [r, m.status, h.arch(), h.look(), m.result.newcomers, m.tries], [[{ done: 'm1' }], 'done', ['o1.pdf', 'o2.pdf'], [name(h, '.pdf'), 'late.pdf'], 1, 2]);
  h = home({ 'new.pdf': 'new', 'o1.pdf': 'o1', 'o2.pdf': 'o2' }, { onBeat: (k, db) => { db.T.beats = (db.T.beats || 0) + 1; if (db.T.beats === 3) { db.T.properties[0].core = { address: '9 Corrected Ln' }; throw new Error('503'); } } }); const was = name(h, '.pdf'); m = h.ask(['new'], ['o1', 'o2'], { label: h.T.properties[0].label }); await h.b.runAll(); m.beat_at = ago(6); await h.b.runAll();
  check('the address corrected when some had moved: finished with the names it began with', [m.status, h.look(), h.arch()], ['done', [was], ['o1.pdf', 'o2.pdf']]);
  h = home({ 'new.pdf': 'new', 'old.pdf': 'old' }); m = h.ask(['new'], ['old']); h.db.down = 'finish_file_mark'; await h.b.runAll(); const mid = m.status; h.db.down = null; m.beat_at = ago(6); await h.b.runAll();
  check('the record couldn\'t be written: written the next time, nothing moved twice', [mid, m.status, h.look(), h.arch(), m.result.moved], ['working', 'done', [name(h, '.pdf')], ['old.pdf'], ['old.pdf']]);
  h = home({ 'new.pdf': 'new', 'o1.pdf': 'o1', 'o2.pdf': 'o2' }, { onBeat: k => { if (k.plan && !k.shut) { k.shut = true; k.status = 'failed'; } } }); m = h.ask(['new'], ['o1', 'o2']); await h.b.runAll();
  check('closed by somebody meanwhile: it stops there', [m.status, h.calls.indexOf('finish_file_mark'), h.arch()], ['failed', -1, []]);
  h = home({ 'new.pdf': 'new', 'old.pdf': 'old' }, { onBeat: () => { const p = path.join(h.dir, 'new.pdf'); if (fs.existsSync(path.join(h.dir, 'Archive', 'old.pdf')) && fs.existsSync(p)) fs.rmSync(p); } }); m = h.ask(['new'], ['old']); await h.b.runAll();
  check('the ticked one taken away half way: said, with what moved', [m.status, m.error], ['failed', 'The files you ticked are no longer in the folder. 1 older file is in Archive.']);
  h = home({ 'new.pdf': 'new', 'old.pdf': 'old' }, { mv: async (a, b) => { if (/old/.test(a)) throw new Error('open'); return mv(a, b); } }); m = h.ask(['new'], ['old']); await h.b.runAll();
  check('an older one that is open stays, and the record says so', [m.status, m.output.left, h.look()], ['done', [{ name: 'old.pdf', why: 'stuck' }], [name(h, '.pdf'), 'old.pdf']]);

  /* ---------- the one look, and the folder renames ---------- */
  { const runs = [], ans = { pieces: false, folders: false, devs: false, writes: false, named: false }; const l = createLook({ db: { rpc: async () => ans } });
    h = home({ 'a.pdf': 'a' }); h.b.start(undefined, { add: f => l.add(x => { const p = f(x); runs.push(p !== null); return p; }) }); await new Promise(s => setTimeout(s, 20));
    await l.look(); ans.marks = true; await l.look(); ans.marks = false; await l.look(); h.b.stop(); check('the builder wakes for an ask, and without the new word nothing changes', runs, [false, true, false]); }
  { const NYC = 'GVC - New York/Building Information/700 E59', was = NYC + '/4H', marks = [{ id: 'm', status: 'working' }], state = path.join(ROOT, 'state'); fs.mkdirSync(path.join(ROOT, was, 'Photos'), { recursive: true }); fs.mkdirSync(state);
    const p = { id: 'x', asana_gid: 'g', stage: 'Live', market: 'NYC', kind: 'sale', side: 'list', label: '700 E59 - 3H', drive_folder: was, core: { address: '700 E59', unit: '3H' }, asana: { name: '700 E59 - 3H', fields: {} } };
    const T = { properties: [p], changes: [{ property_id: 'x', field: 'label', at: '2026-12-31T17:59:00Z' }], dev_projects: [], pitches: [], file_marks: marks };
    const db = { select: async (t, k) => T[t].filter(y => Object.keys(k || {}).every(z => y[z] === k[z])), insert: async (t, rows) => { T[t].push(...[].concat(rows)); }, update: async (t, k, patch) => { T[t].filter(y => y.id === k.id).forEach(y => Object.assign(y, patch)); return [1]; } };
    fs.writeFileSync(path.join(state, 'drive-follow.json'), JSON.stringify({ at: '2026-12-31T17:58:00Z', flagged: [{ label: 'kept' }] }));
    const go = () => F.run({ cfg: { home: state, driveFollowsNames: true }, db, driveRoot: ROOT, now: NOW }), st = () => JSON.parse(fs.readFileSync(path.join(state, 'drive-follow.json'), 'utf8'));
    await go(); check('a listing\'s folder isn\'t renamed while files are being filed, and the rename isn\'t forgotten', [p.drive_folder, st().at, st().flagged.length, !!st().stopped], [was, '2026-12-31T17:58:00Z', 1, false]);
    marks.length = 0; await go(); check('it is renamed once they are', [p.drive_folder, st().at], [NYC + '/3H', NOW.toISOString()]); }

  fs.rmSync(ROOT, { recursive: true, force: true });
  if (bad.length) { console.log(bad.map(b => '  FAIL ' + b).join('\n')); console.log(pass + ' passed, ' + bad.length + ' failed'); process.exit(1); }
  console.log(pass + ' passed, 0 failed');
})().catch(e => { console.error(e); process.exit(1); });
