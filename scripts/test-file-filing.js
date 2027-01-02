/* Filing what a person added: helper/file-marks.js and helper/pdf/archive.js, on made-up folders. A file's Drive id is its contents here.
   Plain Node:  node scripts/test-file-filing.js */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const F = require('../helper/file-marks.js'), { PIECES } = require('../helper/pieces.js'), A = require('../helper/pdf/archive.js');
let pass = 0; const bad = [];
const check = (n, got, want) => { const g = JSON.stringify(got), w = JSON.stringify(want); if (g === w) pass++; else bad.push(n + '\n      expected ' + w + '\n      got      ' + g); };
const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-filing-'));
const idOf = (p, isFolder) => { if (isFolder) return 'DIR'; const s = fs.readFileSync(p, 'utf8'); return /^local/.test(s) ? null : s; };
const quick = async (a, b) => { if (fs.existsSync(b) && a.toLowerCase() !== b.toLowerCase()) throw new Error('taken'); fs.renameSync(a, b); };
const STEM = 'Showsheet - 200 E57 17A - 2026-12-31', HOME = { address: '200 E57', unit: '17A', label: '200 E57 17A' };
let n = 0;
/* files: { name: id }, in the piece's folder; 'Archive/x' inside its Archive */
function job(files, o) {
  o = o || {};
  const jobAbs = path.join(ROOT, 'GVC - New York', 'Building Information', 'B' + (++n), '1A'), tool = o.tool || 'showsheet', dir = path.join(jobAbs, o.folder || PIECES[tool].make);
  fs.mkdirSync(path.join(dir, 'Archive'), { recursive: true });
  Object.keys(files).forEach(f => fs.writeFileSync(path.join(dir, f), files[f]));
  const J = { dir, jobAbs, saved: null, moves: 0,
    look: () => fs.readdirSync(dir).filter(x => x !== 'Archive').sort().map(x => x + '=' + fs.readFileSync(path.join(dir, x), 'utf8')),
    arch: () => fs.readdirSync(path.join(dir, 'Archive')).sort().map(x => x + '=' + fs.readFileSync(path.join(dir, 'Archive', x), 'utf8')),
    run: (keep, move, x) => F.fileMarks(Object.assign({ root: ROOT, jobAbs, spec: PIECES[tool], tool, home: o.home || HOME, label: (o.home || HOME).label, date: '2026-12-31', folderId: 'DIR', idOf,
      keep: keep.map(id => ({ id })), move: move.map(id => ({ id })), plan: J.saved, save: async p => { J.saved = JSON.parse(JSON.stringify(p)); }, mv: async (a, b) => { J.moves++; await quick(a, b); } }, x)).then(r => r, e => ({ error: e.message, before: !!e.before })) };
  return J;
}
const refused = async (name, j, keep, move, msg, x) => { const was = [j.look(), j.arch()], r = await j.run(keep, move, x); check(name, [r.error, r.before, j.moves, [j.look(), j.arch()]], [msg, true, 0, was]); };

(async () => {
  let j = job({ 'old sheet.pdf': 'o1', 'older.ai': 'o2', 'scan.pdf': 'new' }), r = await j.run(['new'], ['o1', 'o2']);
  check('a normal replacement', [j.look(), j.arch()], [[STEM + '.pdf=new'], ['old sheet.pdf=o1', 'older.ai=o2']]);
  check('what it says', r, { files: [{ id: 'new', name: STEM + '.pdf' }], main: { id: 'new', name: STEM + '.pdf', path: 'Showsheet/' + STEM + '.pdf' }, moved: ['old sheet.pdf', 'older.ai'], left: [], unnamed: [], gone: 0, newcomers: 0 });
  j.saved = null; fs.writeFileSync(path.join(j.dir, 'second.pdf'), 'n2'); r = await j.run(['n2'], ['new']);
  check('again the same day: the name is free once the first has gone', [j.look(), j.arch()], [[STEM + '.pdf=n2'], [STEM + '.pdf=new', 'old sheet.pdf=o1', 'older.ai=o2']]);
  j.saved = null; fs.writeFileSync(path.join(j.dir, 'third.pdf'), 'n3'); r = await j.run(['n3'], ['n2']);
  check('a name already in Archive gets (2)', j.arch()[0] + ' ' + j.arch()[1], STEM + ' (2).pdf=n2 ' + STEM + '.pdf=new');

  j = job({ 'a.pdf': 'p', 'a.ai': 'i', 'x.pdf': 'o' }); r = await j.run(['p', 'i'], ['o']);
  check('a PDF with its design file', [j.look(), r.main.id, r.files.length], [[STEM + '.ai=i', STEM + '.pdf=p'], 'p', 2]);
  j = job({ 'Back.pdf': 'b', 'Front.pdf': 'f' }); r = await j.run(['b', 'f'], []);
  check('front and back, nothing older', [j.look(), r.main.id], [[STEM + ' - Back.pdf=b', STEM + ' - Front.pdf=f'], 'f']);
  j = job({ [STEM + ' - 1.pdf']: 'a', [STEM + ' - 2.pdf']: 'b' }); r = await j.run(['a', 'b'], []);
  check('already named: nothing moves', [j.moves, r.files.length], [0, 2]);
  j = job({ [STEM.toUpperCase() + '.pdf']: 'a' }); await j.run(['a'], []);
  check('capitals only', j.look(), [STEM + '.pdf=a']);
  // two that want each other's names
  j = job({ [STEM + ' - Front.pdf']: 'b', 'z.pdf': 'f' }); j.saved = { date: '2026-12-31', keep: [{ id: 'b', was: 'back.pdf' }, { id: 'f', was: 'front.pdf' }], names: [] };
  r = await j.run(['b', 'f'], []); check('one in the other\'s name', j.look(), [STEM + ' - Back.pdf=b', STEM + ' - Front.pdf=f']);
  j = job({ [STEM + ' - Front.pdf']: 'b', [STEM + ' - Back.pdf']: 'f' }); j.saved = { date: '2026-12-31', keep: [{ id: 'b', was: 'back.pdf' }, { id: 'f', was: 'front.pdf' }], names: [] };
  r = await j.run(['b', 'f'], []); check('a straight swap', [j.look(), r.unnamed], [[STEM + ' - Back.pdf=b', STEM + ' - Front.pdf=f'], []]);

  /* ---------- nothing moves unless the folder is what the person saw ---------- */
  await refused('a file added since', job({ 'a.pdf': 'a', 'late.pdf': 'l' }), ['a'], [], F.CHANGED);
  await refused('a listed one gone', job({ 'a.pdf': 'a' }), ['a'], ['o'], F.CHANGED);
  await refused('the ticked one not here yet', job({ 'o.pdf': 'o' }), ['a'], ['o'], F.GONE);
  await refused('the disk says no before anything moves: no path is shown', job({ 'a.pdf': 'a' }), ['a'], [], 'The office computer couldn\'t read that folder. Nothing was moved.', { idOf: () => { throw Object.assign(new Error('EPERM: scandir G:/x'), { code: 'EPERM' }); } });
  await refused('an older one renamed since: its new name was never shown', job({ 'a.pdf': 'a', 'Keep this one.pdf': 'o' }), [], [], F.CHANGED, { keep: [{ id: 'a', name: 'a.pdf' }], move: [{ id: 'o', name: 'o.pdf' }] });
  await refused('the ticked one renamed since', job({ 'b back.pdf': 'a' }), [], [], F.CHANGED, { keep: [{ id: 'a', name: 'a.pdf' }], move: [] });
  { const q = job({ 'a_b (1).pdf': 'a', 'Notes.gdoc': 'o' }), x = await q.run([], [], { keep: [{ id: 'a', name: 'a/b.pdf' }], move: [{ id: 'o', name: 'Notes' }] });
    check('names as Drive writes them on the web are the same files', [x.error, q.arch()], [undefined, ['Notes.gdoc=o']]); }
  await refused('one still without an id', job({ 'a.pdf': 'a', 'b.pdf': 'local-7' }), ['a'], [], F.LATE);
  await refused('another folder', job({ 'a.pdf': 'a' }), ['a'], [], F.CHANGED, { folderId: 'OTHER' });
  await refused('a file in both lists', job({ 'a.pdf': 'a' }), ['a'], ['a'], 'The request didn\'t say which files. Nothing was moved.');
  await refused('nothing ticked', job({ 'a.pdf': 'a' }), [], ['a'], 'The request didn\'t say which files. Nothing was moved.');
  await refused('a made-up request naming paperwork', job({ 'a.pdf': 'a', 'Offer Smith.pdf': 'paper' }), ['a'], ['paper'], F.CHANGED);
  await refused('ticking paperwork', job({ 'Offer Smith.pdf': 'paper' }), ['paper'], [], F.CHANGED);
  await refused('naming the other postcard', job({ 'a.pdf': 'a', 'Just Sold card.pdf': 's' }, { tool: 'postcard-listed' }), ['a'], ['s'], F.CHANGED);
  j = job({ 'a.pdf': 'a' }); fs.renameSync(j.dir, path.join(j.jobAbs, 'Docs')); r = await j.run(['a'], []);
  check('no such folder: not made', [r.before, fs.readdirSync(j.jobAbs)], [true, ['Docs']]);

  /* ---------- what stays ---------- */
  j = job({ 'a.pdf': 'a', 'o.pdf': 'o', 'Offer Smith.pdf': 'paper', 'seller copy.pdf': 'priv', 'desktop.ini': 'x' }); r = await j.run(['a'], ['o']);
  check('paperwork, private and system files stay', [j.look(), j.arch(), JSON.stringify(r).indexOf('Smith')], [['Offer Smith.pdf=paper', STEM + '.pdf=a', 'desktop.ini=x', 'seller copy.pdf=priv'].sort(), ['o.pdf=o'], -1]);
  j = job({ 'card.pdf': 'a', 'Just Sold Postcard - x.pdf': 's', 'plain.pdf': 'o' }, { tool: 'postcard-listed' }); r = await j.run(['a'], ['o']);
  check('the other postcard stays', [j.look(), j.arch()], [['Just Listed Postcard - 200 E57 17A - 2026-12-31.pdf=a', 'Just Sold Postcard - x.pdf=s'], ['plain.pdf=o']]);
  const DEAL = { address: '510 Deal Lake Drive', unit: '', label: '510 Deal Lake Drive' };
  j = job({ '510 Deal Lake Drive brochure.pdf': 'a', 'Brochure - 510 Deal Lake Drive - 2026-11-01.pdf': 'o', 'Deal sheet.pdf': 'paper' }, { tool: 'brochure', home: DEAL, folder: 'Brochures' }); r = await j.run(['a'], ['o']);
  check('an address that holds the word', [j.look(), j.arch()], [['Brochure - 510 Deal Lake Drive - 2026-12-31.pdf=a', 'Deal sheet.pdf=paper'], ['Brochure - 510 Deal Lake Drive - 2026-11-01.pdf=o']]);

  /* ---------- stopped half way ---------- */
  for (let stop = 1; stop <= 4; stop++) {
    j = job({ 'a.pdf': 'a', 'a.ai': 'i', 'o1.pdf': 'o1', 'o2.pdf': 'o2' }); let c = 0;
    await j.run(['a', 'i'], ['o1', 'o2'], { beat: async () => { if (++c === stop) throw new Error('the app stopped'); } });
    fs.writeFileSync(path.join(j.dir, 'newcomer.pdf'), 'z');
    r = await j.run(['a', 'i'], ['o1', 'o2']);
    check('stopped at step ' + stop + ', a newcomer since: finished', [j.look(), j.arch(), r.moved, r.newcomers, r.gone], [[STEM + '.ai=i', STEM + '.pdf=a', 'newcomer.pdf=z'], ['o1.pdf=o1', 'o2.pdf=o2'], ['o1.pdf', 'o2.pdf'], 1, 0]);
  }
  j = job({ 'a.pdf': 'a', 'o.pdf': 'o', 'o2.pdf': 'o2' }); let k = 0;
  await j.run(['a'], ['o', 'o2'], { beat: async () => { if (++k === 2) throw new Error('stopped'); } });
  fs.renameSync(path.join(j.dir, 'o2.pdf'), path.join(j.dir, 'Offer from buyer.pdf')); r = await j.run(['a'], ['o', 'o2']);
  check('renamed to paperwork since: it stays, unnamed', [j.look(), r.left], [['Offer from buyer.pdf=o2', STEM + '.pdf=a'].sort(), [{ name: null, why: 'private' }]]);
  j = job({ 'a.pdf': 'a' }); j.saved = { date: '2026-12-31', keep: [{ id: 'a', was: 'a.pdf' }], names: [] }; fs.renameSync(path.join(j.dir, 'a.pdf'), path.join(j.dir, 'Contract.pdf')); r = await j.run(['a'], []);
  check('the only ticked one renamed to paperwork: not touched, no piece of it is made, and its name is said nowhere', [j.look(), /given another name/.test(r.error), /Contract/.test(JSON.stringify(r))], [['Contract.pdf=a'], true, false]);
  j = job({ 'a.pdf': 'a', 'b.ai': 'b' }); j.saved = { date: '2026-12-31', keep: [{ id: 'a', was: 'a.pdf' }, { id: 'b', was: 'b.ai' }], names: [] }; fs.renameSync(path.join(j.dir, 'a.pdf'), path.join(j.dir, 'Net sheet - Jane Doe.pdf')); r = await j.run(['a', 'b'], []);
  check('one of two renamed to something private: the other is the piece', [r.files, r.main.id, r.unnamed, /Jane/.test(JSON.stringify(r))], [[{ id: 'b', name: STEM + '.ai' }], 'b', [null], false]);
  j = job({ 'a.pdf': 'a', 'o.pdf': 'o', 'o2.pdf': 'o2' }); k = 0; await j.run(['a'], ['o', 'o2'], { beat: async () => { if (++k === 2) throw new Error('stopped'); } });
  fs.renameSync(j.dir, j.dir + ' gone'); r = await j.run(['a'], ['o', 'o2']); fs.renameSync(j.dir + ' gone', j.dir);
  check('stopped after some had moved, then its folder can\'t be found: it never says nothing was moved', [/Nothing was moved/.test(r.error), r.before], [false, false]);
  j = job({ 'o.pdf': 'o' }); j.saved = { date: '2026-12-31', keep: [{ id: 'a', was: 'a.pdf' }], names: [] }; r = await j.run(['a'], ['o']);
  check('the ticked one gone after the plan: said, with what moved', r, { error: 'The files you ticked are no longer in the folder. 1 older file is in Archive.', before: false });

  j = job({ 'a.pdf': 'a', 'b.ai': 'b' }); r = await j.run(['a', 'b'], [], { idOf: (x, ...o) => (path.basename(x).indexOf(STEM) === 0 ? null : idOf(x, ...o)) });
  check('Drive gives no number yet for a file just renamed: still the piece, by its new name', [r.files, r.gone, r.error], [[{ id: 'a', name: STEM + '.pdf' }, { id: 'b', name: STEM + '.ai' }], 0, undefined]);
  j = job({ 'a.pdf': 'a', 'b.ai': 'b' }); r = await j.run(['a', 'b'], [], { mv: async (x, y) => { if (/b\.ai$/.test(x)) { fs.renameSync(x, path.join(j.dir, 'Net sheet - Jane Doe.ai')); throw new Error('open'); } await quick(x, y); } });
  check('one that couldn\'t be named, then renamed to something private: counted once, unsaid', [r.files.length, r.unnamed], [1, [null]]);

  /* ---------- a file that won't move ---------- */
  j = job({ 'a.pdf': 'a', [STEM + '.pdf']: 'o' }); r = await j.run(['a'], ['o'], { mv: async (x, y) => { if (/Archive/.test(y)) throw new Error('open'); await quick(x, y); } });
  check('the old one is open and holds the name: (2)', [j.look(), r.left], [[STEM + ' (2).pdf=a', STEM + '.pdf=o'], [{ name: STEM + '.pdf', why: 'stuck' }]]);
  j = job({ 'a.pdf': 'a', 'o.pdf': 'o' }); r = await j.run(['a'], ['o'], { mv: async (x, y) => { if (!/Archive/.test(y)) throw new Error('open'); await quick(x, y); } });
  check('the new one is open: it keeps its name and is still the one', [j.look(), r.unnamed, r.main.name], [['a.pdf=a'], ['a.pdf'], 'a.pdf']);

  /* ---------- links out of the folder, and the read-only drive ---------- */
  const out = path.join(ROOT, 'GVC - New York', 'Elsewhere'); fs.mkdirSync(out);
  j = job({ 'a.pdf': 'a', 'o.pdf': 'o' }); fs.rmdirSync(path.join(j.dir, 'Archive')); fs.symlinkSync(out, path.join(j.dir, 'Archive'), 'junction'); r = await j.run(['a'], ['o']);
  check('an Archive that leads out', [r.before, fs.readdirSync(out), j.moves], [true, [], 0]);
  j = job({ 'a.pdf': 'a' }); fs.writeFileSync(path.join(out, 'b.pdf'), 'b'); const j2 = path.join(path.dirname(j.jobAbs), 'J2'); fs.mkdirSync(j2); fs.symlinkSync(out, path.join(j2, 'Showsheet'), 'junction');
  r = await j.run(['b'], [], { jobAbs: j2 }); check('a piece folder that leads out', [r.before, fs.readdirSync(out)], [true, ['b.pdf']]);
  const ss = path.join(ROOT, 'South Street Development Docs', '1. Projects', 'X'); fs.mkdirSync(path.join(ss, 'Showsheet'), { recursive: true }); fs.writeFileSync(path.join(ss, 'Showsheet', 'a.pdf'), 'a');
  r = await j.run(['a'], [], { jobAbs: ss }); check('South Street is never written to', [r.before, fs.readdirSync(path.join(ss, 'Showsheet'))], [true, ['a.pdf']]);

  /* ---------- the real move, on this computer ---------- */
  if (process.platform === 'win32') {
    const d = path.join(ROOT, 'it\'s $env & 100% [x]'); fs.mkdirSync(d); fs.writeFileSync(path.join(d, 'a.txt'), 'a'); fs.writeFileSync(path.join(d, 'b.txt'), 'b');
    const e = await F.winMove(path.join(d, 'a.txt'), path.join(d, 'b.txt')).then(() => 'moved', () => 'refused');
    check('a taken name is refused and both files stand', [e, fs.readFileSync(path.join(d, 'a.txt'), 'utf8'), fs.readFileSync(path.join(d, 'b.txt'), 'utf8')], ['refused', 'a', 'b']);
    await F.winMove(path.join(d, 'a.txt'), path.join(d, 'A $(x) `y`;.txt')); check('odd letters in a name', fs.readdirSync(d).sort(), ['A $(x) `y`;.txt', 'b.txt']);
  }

  /* ---------- a later Make archives what was added ---------- */
  j = job({ 'made.pdf': 'm', 'Showsheet - 510 Deal Lake Drive - 2026-12-31.ai': 'i', 'Offer now.pdf': 'p', 'Offer B.pdf': 'never ours', 'later.pdf': 'l' });
  fs.utimesSync(path.join(j.dir, 'made.pdf'), new Date('2026-12-01'), new Date('2026-12-01'));
  const arch = { jobAbs: j.jobAbs, dir: j.dir, keep: path.join(j.dir, 'made.pdf'), spec: PIECES.showsheet, tool: 'showsheet', home: DEAL, idOf, allowed: () => true };
  check('added files go by id, whatever their date or ending; one renamed to paperwork stays', A.plan(Object.assign({ outputs: [null, { via: 'added', files: [{ id: 'i' }, { id: 'p' }] }] }, arch)),
    { move: ['Showsheet - 510 Deal Lake Drive - 2026-12-31.ai'], left: [{ name: null, why: 'private' }] });
  // a private name with no paperwork word in it stays too, unsaid, for everyone who presses Make; an ordinary old file still goes
  const pj = job({ 'passport.jpg': 'x1', 'W9.pdf': 'x2', 'Client notes.pdf': 'x3', 'Showsheet v2.ai': 'x4' }, { tool: 'showsheet', folder: 'Showsheets' });
  check('privately named files never go to Archive, and are never named', A.plan({ jobAbs: pj.jobAbs, dir: pj.dir, keep: path.join(pj.dir, 'made.pdf'), before: Date.now() + 60000, spec: PIECES.showsheet, tool: 'showsheet', home: HOME, idOf, outputs: [], allowed: () => true }), { move: ['Showsheet v2.ai'], left: [] });
  check('no added record: as before', A.plan(Object.assign({ outputs: [] }, arch)), { move: [], left: [] });

  fs.rmSync(ROOT, { recursive: true, force: true });
  if (bad.length) { console.log(bad.map(b => '  FAIL ' + b).join('\n')); console.log(pass + ' passed, ' + bad.length + ' FAILED'); process.exit(1); }
  console.log('All ' + pass + ' checks passed.');
})();
