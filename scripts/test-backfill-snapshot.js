/* the read-only snapshot of the drives' job folders (helper/backfill/snapshot.js), on a made-up temp tree */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const S = require('../helper/backfill/snapshot.js');
let pass = 0, fail = 0;
function check(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  ok ? pass++ : (fail++, console.log('FAIL ' + name + '\n  expected ' + JSON.stringify(want) + '\n  got      ' + JSON.stringify(got)));
}

/* dealPaperwork and the place exemption */
check('Docs is paperwork', S.dealPaperwork('Docs'), true);
check('Offers 2024 is paperwork', S.dealPaperwork('Offers 2024'), true);
check('Closed 2024 is paperwork', S.dealPaperwork('Closed 2024'), true);
check('Closed alone is paperwork', S.dealPaperwork('Closed'), true);
check('BP.max is paperwork', S.dealPaperwork('BP.max'), true);
check('Photos is not', S.dealPaperwork('Photos'), false);
check('a folder 12 Deal Rd at place depth is not paperwork', S.isDealPaperwork('12 Deal Rd', { isFolder: true, root: 'GVC - New Jersey/1. Residential Sales/1. Resale', level: 2 }), false);
check('510 Deal Lake Drive, 5J at NYC building depth is not paperwork', S.isDealPaperwork('510 Deal Lake Drive, 5J', { isFolder: true, root: 'GVC - New York/Building Information', level: 1 }), false);
check('the same name as a loose file is paperwork', S.isDealPaperwork('510 Deal Lake Drive, 5J', { isFolder: false, root: 'GVC - New York/Building Information', level: 1 }), true);
check('a loose contract file beside a unit', S.isDealPaperwork('02 Contract of Sale - Executed.pdf', { isFolder: false, root: 'GVC - New York/Building Information', level: 1 }), true);
check('12 Deal Rd deeper than place depth is paperwork', S.isDealPaperwork('12 Deal Rd', { isFolder: true, root: 'GVC - New York/Building Information', level: 3 }), true);
check('a town Deal under Resale is not paperwork', S.isDealPaperwork('Deal', { isFolder: true, root: 'GVC - New Jersey/1. Residential Sales/1. Resale', level: 1 }), false);
check('a town folder Documents stays paperwork', S.isDealPaperwork('Documents', { isFolder: true, root: 'GVC - New Jersey/1. Residential Sales/1. Resale', level: 1 }), true);
check('Deal under a unit is paperwork', S.isDealPaperwork('Deal', { isFolder: true, root: 'GVC - New Jersey/1. Residential Sales/1. Resale', level: 3 }), true);
check('a development Deal Lake under New Development is not paperwork', S.isDealPaperwork('Deal Lake', { isFolder: true, root: 'GVC - New Jersey/New Development', level: 1 }), false);
check('Docs at place depth is paperwork', S.isDealPaperwork('Docs', { isFolder: true, root: 'GVC - New York/Building Information', level: 1 }), true);
check('Closed at a building is paperwork', S.isDealPaperwork('Closed', { isFolder: true, root: 'GVC - New York/Building Information', level: 1 }), true);
const NJR_ = 'GVC - New Jersey/1. Residential Sales/1. Resale', NJD = 'GVC - New Jersey/New Development', FLD = 'GVC - Florida/New Development', NYR_ = 'GVC - New York/Building Information';
const fold = (root, level) => n => S.isDealPaperwork(n, { isFolder: true, root, level });
check('a house directly under NJ New Development is not paperwork', fold(NJD, 1)('510 Deal Lake Drive'), false);
check('a house directly under FL New Development is not paperwork', fold(FLD, 1)('510 Deal Lake Drive'), false);
check('a house one deeper in NJ New Development', fold(NJD, 2)('12 Deal Rd'), false);
check('bare: Deal exempt', fold(NJR_, 1)('Deal'), false);
check('bare: Deal Lake exempt', fold(NJD, 1)('Deal Lake'), false);
['Deals 2024', 'Deal Files', 'Deal Memos', 'Docs'].forEach(n => check('bare: ' + n + ' is paperwork', fold(NJR_, 1)(n), true));
check('place: 510 Deal Lake Drive, 5J exempt', fold(NYR_, 1)('510 Deal Lake Drive, 5J'), false);
check('place: 12 Deal Rd exempt', fold(NYR_, 1)('12 Deal Rd'), false);
['02 Contract of Sale - Executed', '2024 Offers', '1 Signed Lease'].forEach(n => check('place: ' + n + ' folder stays paperwork', fold(NYR_, 1)(n), true));
check('ROOTS names', S.ROOTS.map(r => r.path), ['GVC - New York/Building Information', 'GVC - New Jersey/1. Residential Sales/1. Resale', 'GVC - New Jersey/Rentals',
  'GVC - New Jersey/New Development', 'GVC - Florida/Resale', 'GVC - Florida/New Development']);
check('ROOTS depths', S.ROOTS.map(r => r.depth), [5, 5, 3, 4, 3, 3]);

/* a temp tree */
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-snaptest-'));
const mk = (...p) => fs.mkdirSync(path.join(tmp, ...p), { recursive: true });
const wr = (...p) => fs.writeFileSync(path.join(tmp, ...p), 'x');
const NYR = 'GVC - New York/Building Information', NJR = 'GVC - New Jersey/1. Residential Sales/1. Resale';
try {
  // NYC: a building with a unit, paperwork folders and loose files
  mk('GVC - New York', 'Building Information', '100 TST', '3H', '2026 Sale', 'Photos', 'Edited');
  wr('GVC - New York', 'Building Information', '100 TST', '3H', '2026 Sale', 'Photos', 'Edited', 'a.jpg');
  wr('GVC - New York', 'Building Information', '100 TST', '3H', '2026 Sale', 'Photos', 'Edited', 'b.jpg');
  wr('GVC - New York', 'Building Information', '100 TST', '3H', '2026 Sale', 'Photos', 'Edited', 'b.jpg.xmp');
  wr('GVC - New York', 'Building Information', '100 TST', '3H', '2026 Sale', 'Photos', 'Edited', 'Thumbs.db');
  wr('GVC - New York', 'Building Information', '100 TST', '3H', '2026 Sale', 'Photos', 'Edited', 'desktop.ini');
  mk('GVC - New York', 'Building Information', '100 TST', '3H', '2026 Sale', 'Photos', 'Edited', 'Deeper');
  mk('GVC - New York', 'Building Information', '100 TST', 'Closed'); wr('GVC - New York', 'Building Information', '100 TST', 'Closed', 'deal.pdf');
  mk('GVC - New York', 'Building Information', '100 TST', 'Docs'); wr('GVC - New York', 'Building Information', '100 TST', 'Docs', 'x.pdf');
  wr('GVC - New York', 'Building Information', '100 TST', 'Lease.pdf');
  wr('GVC - New York', 'Building Information', '100 TST', '02 Contract of Sale.pdf');
  wr('GVC - New York', 'Building Information', '100 TST', 'Floorplan.png');
  mk('GVC - New York', 'Building Information', '510 Deal Lake Drive, 5J', 'Photos');
  // NJ resale: a made-up town and place, a Deal town, a Documents folder
  mk('GVC - New Jersey', '1. Residential Sales', '1. Resale', 'Neptune', '12 Deal Rd', 'Photos'); wr('GVC - New Jersey', '1. Residential Sales', '1. Resale', 'Neptune', '12 Deal Rd', 'Photos', 'p.jpg');
  mk('GVC - New Jersey', '1. Residential Sales', '1. Resale', 'Neptune', 'Documents');
  mk('GVC - New Jersey', '1. Residential Sales', '1. Resale', 'Deal', '7 Beach Ln'); wr('GVC - New Jersey', '1. Residential Sales', '1. Resale', 'Deal', '7 Beach Ln', 'a.txt');
  mk('GVC - New Jersey', '1. Residential Sales', '1. Resale', 'Documents');

  const snap = S.snapshot({ driveRoot: tmp, roots: [S.ROOTS[0], S.ROOTS[1]] });
  check('has an at', typeof snap.at, 'string');
  check('only the roots asked for', Object.keys(snap.roots), [NYR, NJR]);
  const bld = S.at(snap, NYR + '/100 TST');
  check('building: names', bld.dirs.map(d => d.name).sort(), ['02 Contract of Sale.pdf', '3H', 'Closed', 'Docs', 'Lease.pdf']);
  check('building: its own loose non-paperwork file counts', bld.files, 1);
  check('Closed kept as paperwork, unopened', S.at(snap, NYR + '/100 TST/Closed'), { name: 'Closed', id: null, paperwork: true });
  check('Docs kept as paperwork, unopened', S.at(snap, NYR + '/100 TST/Docs'), { name: 'Docs', id: null, paperwork: true });
  check('Lease.pdf kept as paperwork, no children', S.at(snap, NYR + '/100 TST/Lease.pdf'), { name: 'Lease.pdf', id: null, paperwork: true, file: true });
  check('the contract file is paperwork', S.at(snap, NYR + '/100 TST/02 Contract of Sale.pdf').paperwork, true);
  check('paperwork nodes have no files count', ['Closed', 'Docs'].map(n => 'files' in S.at(snap, NYR + '/100 TST/' + n)), [false, false]);
  const ed = S.at(snap, NYR + '/100 TST/3H/2026 Sale/Photos/Edited');
  check('depth 5 is seen and its files counted, junk not', [ed.name, ed.files], ['Edited', 2]);
  check('below the depth is cut with more', S.at(snap, NYR + '/100 TST/3H/2026 Sale/Photos/Edited/Deeper'), { name: 'Deeper', id: null, more: true });
  check('Photos lists its folders', S.at(snap, NYR + '/100 TST/3H/2026 Sale/Photos').dirs.map(d => d.name), ['Edited']);
  check('the address-named building is opened', (S.at(snap, NYR + '/510 Deal Lake Drive, 5J') || {}).paperwork, undefined);
  check('and read', S.at(snap, NYR + '/510 Deal Lake Drive, 5J').dirs.map(d => d.name), ['Photos']);
  check('made-up NJ place is opened and read', S.at(snap, NJR + '/Neptune/12 Deal Rd/Photos').files, 1);
  check('the town Deal is opened and read', S.at(snap, NJR + '/Deal/7 Beach Ln').files, 1);
  check('a town Documents is paperwork', S.at(snap, NJR + '/Neptune/Documents'), { name: 'Documents', id: null, paperwork: true });
  check('a top-level Documents under Resale is paperwork', S.at(snap, NJR + '/Documents').paperwork, true);
  check('at() of nothing', S.at(snap, NYR + '/nope'), null);
  check('at() outside any root', S.at(snap, 'GVC - Florida/Resale'), null);
  check('byId of an unlinked tree is empty', S.byId(snap).size, 0);

  const cut = S.snapshot({ driveRoot: tmp, roots: [NYR], depth: 2 });
  check('depth override cuts', S.at(cut, NYR + '/100 TST/3H/2026 Sale'), { name: '2026 Sale', id: null, more: true });
  check('a string root picks the ROOTS entry', Object.keys(cut.roots), [NYR]);
  const miss = S.snapshot({ driveRoot: tmp, roots: ['GVC - Florida/Resale'] }).roots['GVC - Florida/Resale'];
  check('a missing root is marked missing, with its error', [miss.missing, miss.error, miss.dirs], [true, 'ENOENT', []]);
  const realFs = fs, bad = path.join(tmp, 'GVC - New York', 'Building Information', '100 TST', '3H');
  const injected = { readdirSync(p, o) { if (p === bad) { const e = new Error('denied'); e.code = 'EPERM'; throw e; } return realFs.readdirSync(p, o); } };
  const unread = S.snapshot({ driveRoot: tmp, roots: [S.ROOTS[0]], fs: injected });
  check('an unreadable folder carries its error, not a quiet empty', (({ name, files, dirs, error }) => ({ name, files, dirs, error }))(S.at(unread, NYR + '/100 TST/3H')), { name: '3H', files: 0, dirs: [], error: 'EPERM' });
  check('a readable folder has no error', 'error' in S.at(unread, NYR + '/100 TST'), false);
  check('the root is not marked missing', 'missing' in unread.roots[NYR], false);

  // byId with made-up ids
  const fake = { at: 'x', roots: { R: { name: 'R', id: 'rootid', files: 0, dirs: [{ name: 'A', id: 'idA12345678', files: 0, dirs: [{ name: 'B', id: 'idB12345678', files: 0, dirs: [] }] }, { name: 'C', id: null, files: 0, dirs: [] }] } } };
  check('byId', [...S.byId(fake)], [['rootid', 'R'], ['idA12345678', 'R/A'], ['idB12345678', 'R/A/B']]);
  check('at() two deep', S.at(fake, 'R/A/B').id, 'idB12345678');
  check('at() takes backslashes', S.at(fake, 'R\\A').id, 'idA12345678');
  check('at() of the root', S.at(fake, 'R').id, 'rootid');

  // the lister, in the shape GVC_LINK.suggest takes
  const LINK = require('../assets/js/folder-link.js'), ADDR = require('../assets/js/address-aliases.js');
  const L = S.lister(snap);
  const run = async () => {
    const byName = (x, y) => x.name < y.name ? -1 : 1;
    check('lister lists names and kinds', (await L.list(NYR + '/100 TST')).sort(byName), [{ kind: 'file', name: '02 Contract of Sale.pdf' }, { kind: 'directory', name: '3H' },
      { kind: 'directory', name: 'Closed' }, { kind: 'directory', name: 'Docs' }, { kind: 'file', name: 'Lease.pdf' }]);
    let err = null; try { await L.list(NYR + '/nope'); } catch (e) { err = e.message; }
    check('lister rejects an unknown path', err, 'Not on Drive: ' + NYR + '/nope');
    check('an unopened folder lists empty', await L.list(NYR + '/100 TST/Docs'), []);
    const hit = await LINK.suggest(L, ADDR, 'properties', { market: 'NYC', core: { address: '100 TST', unit: '3H' } });
    check('suggest runs on the snapshot', hit, [NYR + '/100 TST/3H', NYR + '/100 TST']);
  };
  run().then(() => { done(); }, e => { fail++; console.log('FAIL lister: ' + e.stack); done(); });
} catch (e) { fail++; console.log('FAIL crash: ' + e.stack); done(); }

function done() {
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* temp only */ }
  console.log(pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
}
