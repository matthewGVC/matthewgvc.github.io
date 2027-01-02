/* ============================================================
   Where the piece maker may write, and which older files it tidies:
     - a job in a town or on a street named Deal (helper/piece.js jobFolderOf, writePiece)
     - paperwork folders still refused anywhere in a job's path
     - the sweep into Archive\ leaves the other piece that shares a folder alone
       (Just Listed / Just Sold postcards, seller package / map)
   Made-up folders under the system temp folder only.

     node scripts/test-piece-paths.js
   ============================================================ */
'use strict';

const fs = require('fs'), os = require('os'), path = require('path');
const { jobFolderOf, writePiece } = require('../helper/piece.js');
const { PIECES } = require('../helper/pieces.js');
const { archiveOld } = require('../helper/pdf/archive.js');

let pass = 0;
const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}
const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-paths-')));
const mk = rel => { const a = path.join(root, ...rel.split('/')); fs.mkdirSync(a, { recursive: true }); return a; };
const status = (fn) => { try { fn(); return 'ok'; } catch (e) { return e.status || e.message; } };
const NJ = 'GVC - New Jersey/1. Residential Sales/1. Resale';

(async () => {
  /* jobFolderOf */
  mk(NJ + '/Deal/510 Deal Lake Drive');
  mk(NJ + '/Lease/12 Main Street');
  mk(NJ + '/Contracts/12 Main Street');
  mk(NJ + '/Fair Haven/12 Main Street/2026 Sale/Offers');
  mk(NJ + '/Fair Haven/12 Main Street/2026 Sale');
  mk(NJ + '/Deal Files/12 Main Street');
  check('Deal town + street is allowed', status(() => jobFolderOf({ drive_folder: NJ + '/Deal/510 Deal Lake Drive' }, root, 'job')), 'ok');
  check('Deal town + street with a unit is allowed', status(() => jobFolderOf({ drive_folder: NJ + '/Deal/510 Deal Lake Drive' }, root, 'job')), 'ok');
  check('Lease as a town is judged like Deal: only Deal is a place, so it is refused', status(() => jobFolderOf({ drive_folder: NJ + '/Lease/12 Main Street' }, root, 'job')), 403);
  check('a Contracts folder in the path is refused', status(() => jobFolderOf({ drive_folder: NJ + '/Contracts/12 Main Street' }, root, 'job')), 403);
  check('2026 Sale/Offers is refused', status(() => jobFolderOf({ drive_folder: NJ + '/Fair Haven/12 Main Street/2026 Sale/Offers' }, root, 'job')), 403);
  check('2026 Sale alone is allowed', status(() => jobFolderOf({ drive_folder: NJ + '/Fair Haven/12 Main Street/2026 Sale' }, root, 'job')), 'ok');
  check('"Deal Files" is not a town', status(() => jobFolderOf({ drive_folder: NJ + '/Deal Files/12 Main Street' }, root, 'job')), 403);
  check('a path outside any known market stays strict about the word', status(() => { mk('Elsewhere/Deal/510 Deal Lake Drive'); jobFolderOf({ drive_folder: 'Elsewhere/Deal/510 Deal Lake Drive' }, root, 'job'); }), 403);

  /* writePiece: the full address in the file name */
  const jobAbs = jobFolderOf({ drive_folder: NJ + '/Deal/510 Deal Lake Drive' }, root, 'job');
  const row = { drive_folder: NJ + '/Deal/510 Deal Lake Drive', label: '510 Deal Lake Drive', core: { address: '510 Deal Lake Drive', unit: '5J' } };
  const base = { jobAbs, spec: PIECES.showsheet, row, file: { pdf: Buffer.from('%PDF-1') }, doc: {}, today: () => '2026-12-13', driveLink: () => null, sleep: async () => {}, linkMs: 1000 };
  const w = await writePiece(base);
  check('the Deal address is kept whole in the file name', w.name, 'Showsheet - 510 Deal Lake Drive 5J - 2026-12-13.pdf');
  let refused = null;
  try { await writePiece(Object.assign({}, base, { row: { drive_folder: row.drive_folder, core: { address: 'Signed Contract' } } })); } catch (e) { refused = e.status; }
  check('a label that is paperwork is still refused', refused, 403);
  refused = null;
  try { await writePiece(Object.assign({}, base, { row: { drive_folder: NJ + '/Fair Haven/12 Main Street', core: { address: '12 Deal' } } })); } catch (e) { refused = e.status; }
  check('a listed word with no street type isn\'t an address', refused, 403);
  const lease = NJ + '/Fair Haven/12 Lease St'; mk(lease);
  const atLease = { drive_folder: lease, label: '12 Lease St', core: { address: '12 Lease St' } };
  const wl = await writePiece(Object.assign({}, base, { jobAbs: jobFolderOf(atLease, root, 'job'), row: atLease }));
  check('a piece for a home on Lease St can be made', wl.name, 'Showsheet - 12 Lease St - 2026-12-13.pdf');
  check('"12 Lease" with no street type is still paperwork', status(() => { mk(NJ + '/Fair Haven/12 Lease'); jobFolderOf({ drive_folder: NJ + '/Fair Haven/12 Lease' }, root, 'job'); }), 403);

  /* the sweep leaves the other piece sharing the folder alone */
  const sweepOf = (dirRel, files, keepName, spec) => {
    const dir = mk(dirRel);
    const t0 = Date.now() - 60000;
    files.forEach((f, i) => { const a = path.join(dir, f); fs.writeFileSync(a, 'x'); fs.utimesSync(a, new Date(t0 + i), new Date(t0 + i)); });
    const keep = path.join(dir, keepName);
    fs.writeFileSync(keep, 'x');
    archiveOld({ jobAbs: path.dirname(dir), dir, keep, spec, tool: Object.keys(PIECES).find(k => PIECES[k] === spec) });
    return { top: fs.readdirSync(dir).filter(n => n !== 'Archive').sort(), archived: fs.existsSync(path.join(dir, 'Archive')) ? fs.readdirSync(path.join(dir, 'Archive')).sort() : [] };
  };
  let r = sweepOf('J1/Postcard', ['Just Listed Postcard - 5 A St - 2026-12-01.pdf', 'Just Sold Postcard - 5 A St - 2026-11-01.pdf', 'Old hand made card.pdf'],
    'Just Sold Postcard - 5 A St - 2026-12-13.pdf', PIECES['postcard-sold']);
  check('Just Sold made: Just Listed stays at the top', r.top, ['Just Listed Postcard - 5 A St - 2026-12-01.pdf', 'Just Sold Postcard - 5 A St - 2026-12-13.pdf']);
  check('Just Sold made: older Just Sold and an unknown file go to Archive', r.archived, ['Just Sold Postcard - 5 A St - 2026-11-01.pdf', 'Old hand made card.pdf']);
  r = sweepOf('J2/Postcard', ['Just Listed Postcard - 5 A St - 2026-12-01.pdf', 'Just Sold Postcard - 5 A St - 2026-11-01.pdf'],
    'Just Listed Postcard - 5 A St - 2026-12-13.pdf', PIECES['postcard-listed']);
  check('Just Listed made: Just Sold stays, older Just Listed goes', [r.top, r.archived],
    [['Just Listed Postcard - 5 A St - 2026-12-13.pdf', 'Just Sold Postcard - 5 A St - 2026-11-01.pdf'], ['Just Listed Postcard - 5 A St - 2026-12-01.pdf']]);
  r = sweepOf('J3/Pitch', ['Map - 5 A St - 2026-12-01.png', 'Seller Package - 5 A St - 2026-11-01.pdf'],
    'Seller Package - 5 A St - 2026-12-13.pdf', PIECES.seller);
  check('seller package made: the map stays, the older package goes', [r.top, r.archived],
    [['Map - 5 A St - 2026-12-01.png', 'Seller Package - 5 A St - 2026-12-13.pdf'], ['Seller Package - 5 A St - 2026-11-01.pdf']]);
  r = sweepOf('J4b/Pitch', ['5 A St Seller Package v2.ai', 'Seller net sheet.pdf', 'Seller Package passport.jpg'], 'Seller Package - 5 A St - 2026-12-13.pdf', PIECES.seller);
  check('a piece\'s own name never hides a private word', [sweepOf('J4c/Signage', ['For Sale Sign in sheet.pdf', 'For Sale Sign ins.xlsx', 'For Sale Sign old.ai'], 'For Sale Sign - 5 A St - 2026-12-13.pdf', PIECES.signage).archived,
    sweepOf('J4d/Pitch', ['Seller Package letter.pdf', 'Seller Package old.pdf'], 'Seller Package - 5 A St - 2026-12-13.pdf', PIECES.seller).archived], [['For Sale Sign old.ai'], ['Seller Package old.pdf']]);
  check('seller package made: one made by hand goes too; what is private stays', r.archived, ['5 A St Seller Package v2.ai']);
  r = sweepOf('J4/Pitch', ['Map - 5 A St - 2026-11-01.png', 'Seller Package - 5 A St - 2026-12-01.pdf'],
    'Map - 5 A St - 2026-12-13.png', PIECES['pitch-map']);
  check('map made: the package stays, the older map goes', [r.top, r.archived],
    [['Map - 5 A St - 2026-12-13.png', 'Seller Package - 5 A St - 2026-12-01.pdf'], ['Map - 5 A St - 2026-11-01.png']]);

  r = sweepOf('J5/Showsheet', ['Brochure - 5 A St - 2026-11-01.pdf'], 'Showsheet - 5 A St - 2026-12-13.pdf', PIECES.showsheet);
  check('another piece saved in the wrong folder is only an older file there', r.archived, ['Brochure - 5 A St - 2026-11-01.pdf']);

  /* nothing after the file is written may turn the answer into an error, and what went wrong is said */
  {
    const jobAbs = mk('J6'), dir = mk('J6/Showsheet'), was = new Date('2026-06-12T12:00:00Z');
    const make = extra => writePiece({ jobAbs, spec: PIECES.showsheet, row: { drive_folder: NJ + '/Deal/6 A St', core: { address: '6 A St' } }, file: { pdf: Buffer.from('%PDF') }, today: () => '2026-12-31', driveLink: () => null, sleep: async () => {}, linkMs: 1, ...extra });
    // on a job in the town of Deal only that word is let through: a contract stays though the record names it
    const N = 'Showsheet - 6 A St Contract.pdf', at = path.join(dir, N);
    fs.writeFileSync(at, 'x'); fs.utimesSync(at, was, was);
    let w = await make({ doc: { outputs: [{ path: 'Showsheet/' + N, size: 1, modified: was.toISOString(), via: 'helper' }] } });
    check('a contract is never moved or named, even one in the record', [w.moved, w.left, fs.existsSync(at)], [[], [], true]);
    const real = fs.readdirSync;
    fs.readdirSync = function (d) { if (path.resolve(String(d)) === path.resolve(dir) && arguments[1] && arguments[1].withFileTypes) throw Object.assign(new Error('no'), { code: 'EPERM' }); return real.apply(fs, arguments); };
    try { w = await make({}); } finally { fs.readdirSync = real; }
    check('a folder that can\'t be read: the new file is kept, and it is said', [fs.existsSync(path.join(dir, w.name)), w.moved, w.left], [true, [], [{ name: null, why: 'unread' }]]);
  }

  /* one folder for a home's sale and its rental: neither's piece archives the other's (the listings audit, L9) */
  {
    const { sharedFolder } = require('../helper/piece.js'), F = NJ + '/Deal/7 A St', wait = () => new Promise(r => setTimeout(r, 30));
    const both = [{ id: 's', stage: 'Live', side: 'list', kind: 'sale' }, { id: 'r', stage: 'Live', side: 'list', kind: 'rental' }], db = (rows, pitches) => ({ select: async (t, m) => m.drive_folder !== F ? [] : t === 'properties' ? rows : pitches || [] });
    const off = k => [both[1], { id: 's', stage: 'Off market', side: 'list', kind: k }], R = { id: 'r', kind: 'rental', drive_folder: F };
    check('shared: an off-market one of the other kind; an open pitch there, not its own; a pitch beside a listing, but not the listing it won', [await sharedFolder(db(off('sale')), R), await sharedFolder(db(off('rental')), R), await sharedFolder(db([both[1]], [{ id: 'q', outcome: 'open' }]), R), await sharedFolder(db([both[1]], [{ id: 'q', outcome: 'won' }]), R), await sharedFolder(db([both[1]], [{ id: 'q', outcome: 'open', asana_gid: '7' }]), Object.assign({ asana_gid: '7' }, R)), await sharedFolder(db([both[1]]), { id: 'q', drive_folder: F }, true), await sharedFolder(db([both[1]], [{ id: 'q', outcome: 'open' }]), { id: 'q', drive_folder: F, won_property_id: 'r' }, true)], [true, false, true, false, false, true, false]);
    check('shared: another open listing on the folder; not one that is over, a purchase, or itself; unreadable counts as shared', [await sharedFolder(db(both), { id: 'r', drive_folder: F }), await sharedFolder(db([both[1], { id: 's', stage: 'Sold', side: 'list' }, { id: 'b', stage: 'Prep', side: 'buy' }]), { id: 'r', drive_folder: F }),
      await sharedFolder({ select: async () => { throw new Error('down'); } }, { id: 'r', drive_folder: F })], [true, false, true]);
    { // the record has the name, but the file under it now is the other listing's
      const jobAbs = mk('J7-name'), dir = mk('J7-name/Showsheet'), N = 'Showsheet - 7 A St - 2026-12-01.pdf'; fs.writeFileSync(path.join(dir, N), 'the sale\'s'); const was = new Date('2026-12-01T12:00:00Z'); fs.utimesSync(path.join(dir, N), was, was);
      const w = await writePiece({ jobAbs, spec: PIECES.showsheet, row: { kind: 'rental', drive_folder: F, core: { address: '7 A St' } }, shared: true, doc: { outputs: [{ path: 'Showsheet/' + N, size: 4, modified: '2026-12-01T09:00:00Z', via: 'helper' }] }, file: { pdf: Buffer.from('%PDF') }, today: () => '2026-12-31', driveLink: () => null, sleep: async () => {}, linkMs: 1 });
      check('a name in the record that is another file now stays', w.moved, []); }
    for (const tool of Object.keys(PIECES).filter(k => PIECES[k].owners.indexOf('properties') !== -1)) {
      const jobAbs = mk('J7-' + tool), spec = PIECES[tool], seen = {};
      const make = async (kind, day) => {
        const w = await writePiece({ jobAbs, spec, row: { kind, drive_folder: F, core: { address: '7 A St' } }, shared: true, doc: { outputs: seen[kind] || [] }, file: { pdf: Buffer.from('%PDF') }, today: () => day, driveLink: () => null, sleep: async () => {}, linkMs: 1 });
        seen[kind] = [{ path: w.path, size: w.size, modified: w.modified, via: 'helper' }].concat(seen[kind] || []); await wait(); return w;
      };
      const sale = await make('sale', '2026-12-01'), rent = await make('rental', '2026-12-02'), again = await make('sale', '2026-12-03'), rent2 = await make('rental', '2026-12-04');
      const here = p => fs.existsSync(path.join(jobAbs, p));
      check(tool + ': each archives its own earlier one only', [rent.moved, again.moved.map(m => m.from), rent2.moved.map(m => m.from), here(again.path), here(rent2.path), / rental - /.test(rent.name), / rental/.test(sale.name)], [[], [sale.path], [rent.path], true, true, true, false]);
    }
  }

  /* the drawing step takes a state only (the old file-input path went with POST /pdf) */
  let noState = null;
  try { await require('../helper/pdf/render.js').renderPiece({ tool: 'showsheet', siteBase: 'http://localhost:1' }); } catch (e) { noState = e.status; }
  check('renderPiece without a state is refused before any browser starts', noState, 400);

  try { fs.rmSync(root, { recursive: true, force: true }); } catch (e) { /* temp */ }
  if (failures.length) {
    console.log(pass + ' passed, ' + failures.length + ' failed\n');
    failures.forEach(f => console.log('  FAIL ' + f));
    process.exit(1);
  }
  console.log(pass + ' passed');
})().catch(e => { console.log('  FAIL ' + (e.stack || e)); process.exit(1); });
