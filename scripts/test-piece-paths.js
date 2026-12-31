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
  try { await writePiece(Object.assign({}, base, { row: { drive_folder: NJ + '/Fair Haven/12 Main Street', core: { address: '510 Deal Lake Drive' } } })); } catch (e) { refused = e.status; }
  check('the word Deal in a label needs the job\'s own folder to carry it', refused, 403);

  /* the sweep leaves the other piece sharing the folder alone */
  const sweepOf = (dirRel, files, keepName, spec) => {
    const dir = mk(dirRel);
    const t0 = Date.now() - 60000;
    files.forEach((f, i) => { const a = path.join(dir, f); fs.writeFileSync(a, 'x'); fs.utimesSync(a, new Date(t0 + i), new Date(t0 + i)); });
    const keep = path.join(dir, keepName);
    fs.writeFileSync(keep, 'x');
    // the workspace's record holds its own pieces; a hand-made file is in no record
    const outputs = files.filter(f => !/hand made|Listing Deck/.test(f)).map(f => { const st = fs.statSync(path.join(dir, f)); return { path: path.basename(dir) + '/' + f, size: st.size, modified: st.mtime.toISOString(), via: 'helper' }; });
    const did = archiveOld({ jobAbs: path.dirname(dir), dir, keep, spec, outputs });
    return { left: did.left.map(l => l.name), top: fs.readdirSync(dir).filter(n => n !== 'Archive').sort(), archived: fs.existsSync(path.join(dir, 'Archive')) ? fs.readdirSync(path.join(dir, 'Archive')).sort() : [] };
  };
  let r = sweepOf('J1/Postcard', ['Just Listed Postcard - 5 A St - 2026-12-01.pdf', 'Just Sold Postcard - 5 A St - 2026-11-01.pdf', 'Old hand made card.pdf'],
    'Just Sold Postcard - 5 A St - 2026-12-13.pdf', PIECES['postcard-sold']);
  check('Just Sold made: Just Listed stays at the top', r.top, ['Just Listed Postcard - 5 A St - 2026-12-01.pdf', 'Just Sold Postcard - 5 A St - 2026-12-13.pdf', 'Old hand made card.pdf']);
  check('Just Sold made: only the older Just Sold goes; the hand-made card is named, Just Listed isn\'t', [r.archived, r.left], [['Just Sold Postcard - 5 A St - 2026-11-01.pdf'], ['Old hand made card.pdf']]);
  r = sweepOf('J2/Postcard', ['Just Listed Postcard - 5 A St - 2026-12-01.pdf', 'Just Sold Postcard - 5 A St - 2026-11-01.pdf'],
    'Just Listed Postcard - 5 A St - 2026-12-13.pdf', PIECES['postcard-listed']);
  check('Just Listed made: Just Sold stays, older Just Listed goes', [r.top, r.archived],
    [['Just Listed Postcard - 5 A St - 2026-12-13.pdf', 'Just Sold Postcard - 5 A St - 2026-11-01.pdf'], ['Just Listed Postcard - 5 A St - 2026-12-01.pdf']]);
  r = sweepOf('J3/Pitch', ['Listing Deck for 5 A St.pdf', 'Map - 5 A St - 2026-12-01.png', 'Seller Package - 5 A St - 2026-11-01.pdf'],
    'Seller Package - 5 A St - 2026-12-13.pdf', PIECES.seller);
  check('seller package made: the map and another deck stay, the older package goes', [r.top, r.archived],
    [['Listing Deck for 5 A St.pdf', 'Map - 5 A St - 2026-12-01.png', 'Seller Package - 5 A St - 2026-12-13.pdf'], ['Seller Package - 5 A St - 2026-11-01.pdf']]);
  r = sweepOf('J4/Pitch', ['Map - 5 A St - 2026-11-01.png', 'Seller Package - 5 A St - 2026-12-01.pdf'],
    'Map - 5 A St - 2026-12-13.png', PIECES['pitch-map']);
  check('map made: the package stays, the older map goes', [r.top, r.archived],
    [['Map - 5 A St - 2026-12-13.png', 'Seller Package - 5 A St - 2026-12-01.pdf'], ['Map - 5 A St - 2026-11-01.png']]);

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
