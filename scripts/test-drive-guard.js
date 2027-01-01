/* ============================================================
   Where the helper may write on Drive (helper/drive-guard.js): a piece only into a folder on one of the three market
   drives (a pitch's into the pitches folder too), nothing under South Street Development Docs, whatever the spelling and
   wherever a junction leads; and a rename only to a safe folder name. Temp folders and made-up addresses only.

   Plain Node:  node scripts/test-drive-guard.js
   ============================================================ */
'use strict';

const fs = require('fs'), os = require('os'), path = require('path');
process.env.GVC_HELPER_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-guard-home-'));
globalThis.fetch = async () => { throw new Error('a real fetch was made'); };
const { jobFolderOf, pieceRoute } = require('../helper/piece.js');
const F = require('../helper/drive-follow.js');
const MK = require('../assets/js/markets.js');

let pass = 0;
const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}

const SSDG_SAY = 'This listing\'s folder is in South Street Development Docs, which the workspace only reads. Link the listing to its GVC folder, then press Make again.';
const OFF_SAY = 'This listing\'s folder isn\'t on a GVC listings drive, so nothing was made. Link the listing to its GVC folder, then press Make again.';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-guard-drive-'));
const abs = rel => path.join(root, ...rel.split('/'));
const mk = rel => fs.mkdirSync(abs(rel), { recursive: true });
const has = rel => fs.existsSync(abs(rel));
const junction = (to, at) => fs.symlinkSync(abs(to), abs(at), 'junction');
const tried = (folder, noun) => { try { jobFolderOf({ drive_folder: folder }, root, noun || 'listing'); return 'ok'; } catch (e) { return [e.status, e.message]; } };

(async () => {
  /* ---------- the layouts that are used today still pass ---------- */
  const fine = ['GVC - New York/Building Information/100 Example St/4A', 'GVC - New York/Building Information/100 Example St/4A/2026 listing',
    'GVC - New Jersey/1. Residential Sales/1. Resale/Deal/510 Deal Lake Drive', 'GVC - New Jersey/Rentals/8 Example Rd',
    'GVC - New Jersey/New Development/9 Example Ave/House 2', 'GVC - Florida/Resale/7 Example Way', 'GVC - Florida/New Development/6 Example Ct'];
  for (const f of fine) { mk(f); check('allowed: ' + f, tried(f), 'ok'); }
  check('allowed: another case, back slashes, doubled and trailing slashes', tried('gvc - florida\\\\RESALE//7 Example Way/'), 'ok');
  mk(MK.PITCHES + '/2026-10-01 12 Sample Ln');
  check('a pitch in the pitches folder is allowed', tried(MK.PITCHES + '/2026-10-01 12 Sample Ln', 'pitch'), 'ok');
  check('a listing is not written into the pitches folder', tried(MK.PITCHES + '/2026-10-01 12 Sample Ln'), [403, OFF_SAY]);
  mk('GVC - Marketing/Elsewhere');
  check('a pitch elsewhere on the marketing drive is refused', tried('GVC - Marketing/Elsewhere', 'pitch'), [403, OFF_SAY.replace(/listing(?=\'s| to)/g, 'pitch')]);

  /* ---------- South Street Development Docs ---------- */
  mk('South Street Development Docs/1. Projects/1 Example St');
  mk('GVC - Florida/Resale/South Street Development Docs/2 Example St');
  for (const f of ['South Street Development Docs/1. Projects/1 Example St', 'south street development docs\\1. Projects\\1 Example St',
    'South Street Development Docs./1. Projects/1 Example St', 'South Street Development Docs /1. Projects/1 Example St',
    '//South Street Development Docs//1. Projects//1 Example St', 'GVC - Florida/Resale/South Street Development Docs/2 Example St',
    'GVC - Florida/Resale/SOUTH STREET DEVELOPMENT DOCS. ./2 Example St']) check('South Street: ' + f, tried(f), [403, SSDG_SAY]);

  /* ---------- any other drive ---------- */
  mk('GVC - Test/1 Example St'); mk('GVC - New York Old/Building Information/1 Example St');
  for (const f of ['GVC - Test/1 Example St', 'GVC - New York Old/Building Information/1 Example St']) check('another drive: ' + f, tried(f), [403, OFF_SAY]);

  /* ---------- a junction that leads there ---------- */
  junction('South Street Development Docs/1. Projects/1 Example St', 'GVC - Florida/Resale/1 Linked St');
  check('a junction into South Street', tried('GVC - Florida/Resale/1 Linked St'), [403, SSDG_SAY]);
  junction('GVC - Test/1 Example St', 'GVC - Florida/Resale/2 Linked St');
  check('a junction onto another drive', tried('GVC - Florida/Resale/2 Linked St'), [403, OFF_SAY]);

  /* ---------- Make (POST /piece) says it, and nothing is drawn or written ---------- */
  let drawn = 0;
  const rows = { p1: { id: 'p1', drive_folder: 'South Street Development Docs/1. Projects/1 Example St', core: {} }, p2: { id: 'p2', drive_folder: 'GVC - Test/1 Example St', core: {} } };
  const route = pieceRoute({ db: { select: async (t, m) => (rows[m.id] ? [rows[m.id]] : []) }, driveRoot: root,
    render: async () => { drawn++; return { pdf: Buffer.from('x'), pages: 1 }; }, driveLink: () => null });
  const make = id => route({ propertyId: id, tool: 'showsheet', state: {} }, {}).then(() => null, e => [e.status, e.message]);
  check('Make, South Street', await make('p1'), [403, SSDG_SAY]);
  check('Make, another drive', await make('p2'), [403, OFF_SAY]);
  check('nothing drawn, nothing made', [drawn, fs.readdirSync(abs('South Street Development Docs/1. Projects/1 Example St')), fs.readdirSync(abs('GVC - Test/1 Example St'))], [0, [], []]);
  // the folder is swapped for a junction into South Street while the piece is being drawn, or laid out by the queue
  const swapped = 'GVC - Florida/Resale/3 Swapped St', there = 'South Street Development Docs/1. Projects/3 Swapped St';
  const swap = () => { fs.renameSync(abs(swapped), abs(swapped + ' was')); junction(there, swapped); return { pdf: Buffer.from('x'), pages: 1 }; };
  const unswap = () => { fs.rmdirSync(abs(swapped)); fs.renameSync(abs(swapped + ' was'), abs(swapped)); };
  mk(swapped); mk(there);
  const db3 = { select: async t => (t === 'properties' ? [{ id: 'p3', drive_folder: swapped, core: {} }] : []) };
  check('Make: a folder swapped while drawing', await pieceRoute({ db: db3, driveRoot: root, render: async () => swap(), driveLink: () => null })({ propertyId: 'p3', tool: 'showsheet', state: {} }, {}).then(() => null, e => [e.status, e.message]), [403, SSDG_SAY]);
  check('...nothing written there', fs.readdirSync(abs(there)), []);
  unswap();
  const said = [], asked = { id: 'q1', property_id: 'p3', tool: 'showsheet', status: 'waiting', asked_at: '2026-11-02T11:00:00Z' };
  await require('../helper/piece-build.js').createBuilder({ driveRoot: root, siteBase: 'x', treeOf: () => ({}), layPiece: async () => ({ state: {}, builtFrom: {} }), render: async () => swap(), driveLink: () => null,
    db: { select: async t => (t === 'piece_requests' ? (asked.status === 'waiting' ? [asked] : []) : db3.select(t)), rpc: async n => (n === 'may_make_piece_for' ? true : {}), insert: async () => [],
      update: async (t, m, patch) => { said.push(patch); Object.assign(asked, patch); return [asked]; } } }).runAll();
  check('the queue: the same', [JSON.stringify(said).indexOf(SSDG_SAY) !== -1, fs.readdirSync(abs(there))], [true, []]);
  unswap();
  const W = require('../assets/js/words.js');
  check('the message shows as written on the page', [W.plain(SSDG_SAY), W.plain(OFF_SAY)], [SSDG_SAY, OFF_SAY]);

  /* ---------- a rename never takes an unsafe name, or happens in South Street ---------- */
  let seq = 0;
  const deal = (label, folder) => { const gid = 'g' + (++seq); return { id: 'r' + seq, asana_gid: gid, dev_project_id: null, market: 'FL', kind: 'sale', side: 'list', stage: 'Active', label, drive_folder: folder, asana: { gid, name: label, fields: {} } }; };
  const follow = async p => {
    const T = { properties: [p], changes: [{ property_id: p.id, field: 'label', at: '2026-11-02T11:00:00Z' }], dev_projects: [], pitches: [] };
    const db = { select: async t => T[t] || [], insert: async () => [], update: async (t, m, patch) => Object.assign(p, patch) };
    return F.followFolders({ db, driveRoot: root, now: '2026-11-02T12:00:00Z', since: '2026-11-01T00:00:00Z' });
  };
  let n = 20;
  for (const bad of ['Test Ln.', 'Test ..Ln', 'Test\u0007Ln', 'Test Ln|x', 'Test*Ln']) {
    const was = 'GVC - Florida/Resale/' + (++n) + ' Old Way', label = (++n) + ' ' + bad;
    mk(was);
    const p = deal(label, was), r = await follow(p).catch(e => ({ threw: e.message }));
    check('not renamed to ' + JSON.stringify(bad) + ', flagged in plain words',
      [has(was), p.drive_folder === was, r.renamed.length, r.flagged.map(x => [x.why, x.failed])], [true, true, 0, [['The new name can\'t be used for a folder: not renamed', false]]]);
  }
  // the folder a rename would happen in is really South Street's
  const root2 = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-guard-drive2-'));
  fs.mkdirSync(path.join(root2, 'South Street Development Docs', 'x', '40 Old Way'), { recursive: true });
  fs.mkdirSync(path.join(root2, 'GVC - Florida'), { recursive: true });
  fs.symlinkSync(path.join(root2, 'South Street Development Docs', 'x'), path.join(root2, 'GVC - Florida', 'Resale'), 'junction');
  const q = deal('41 New Way', 'GVC - Florida/Resale/40 Old Way');
  const T = { properties: [q], changes: [{ property_id: q.id, field: 'label', at: '2026-11-02T11:00:00Z' }], dev_projects: [], pitches: [] };
  const r2 = await F.followFolders({ db: { select: async t => T[t] || [], insert: async () => [], update: async () => [] }, driveRoot: root2, now: '2026-11-02T12:00:00Z', since: '2026-11-01T00:00:00Z' });
  check('a junction into South Street: nothing renamed', [fs.readdirSync(path.join(root2, 'South Street Development Docs', 'x')), r2.renamed.length, r2.flagged.map(x => x.why)],
    [['40 Old Way'], 0, ['South Street Development Docs is never touched']]);

  // ...or the listing's own folder there is itself a junction back out to its drive: the entry renamed would still be South Street's
  fs.rmSync(path.join(root2, 'South Street Development Docs', 'x', '40 Old Way'), { recursive: true });
  fs.mkdirSync(path.join(root2, 'GVC - Florida', 'Real'));
  fs.symlinkSync(path.join(root2, 'GVC - Florida', 'Real'), path.join(root2, 'South Street Development Docs', 'x', '40 Old Way'), 'junction');
  const r4 = await F.followFolders({ db: { select: async t => T[t] || [], insert: async () => [], update: async () => [] }, driveRoot: root2, now: '2026-11-02T12:00:00Z', since: '2026-11-01T00:00:00Z' });
  check('a junction in and back out: nothing renamed', [fs.readdirSync(path.join(root2, 'South Street Development Docs', 'x')), r4.renamed.length, r4.flagged.map(x => x.why)],
    [['40 Old Way'], 0, ['South Street Development Docs is never touched']]);

  [root, root2, process.env.GVC_HELPER_HOME].forEach(d => fs.rmSync(d, { recursive: true, force: true }));
  console.log(failures.length ? failures.length + ' FAILED, ' + pass + ' passed\n  - ' + failures.join('\n  - ') : 'drive guard: all ' + pass + ' checks passed');
  process.exit(failures.length ? 1 : 0);
})();
