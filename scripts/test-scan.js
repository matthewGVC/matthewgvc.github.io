/* ============================================================
   Tests for the nightly folder scan (helper/scan.js) and the helper's
   schedule (helper/schedule.js). The scan runs on a made-up folder tree in
   a temp folder, never on Drive.

   Plain Node:  node scripts/test-scan.js
   ============================================================ */
'use strict';

const fs = require('fs'), os = require('os'), path = require('path');
const { scanFolder, mondayOf, scanAll, treeOf, richScan, devScan } = require('../helper/scan.js');
const { due } = require('../helper/schedule.js');

let pass = 0;
const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}

function file(root, rel, date) {
  const p = path.join(root, ...rel.split('/'));
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, 'x');
  const t = new Date(date + 'T12:00:00Z');
  fs.utimesSync(p, t, t);
}

(async () => {
  /* ---------- one job folder ---------- */
  const job = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-scan-'));
  file(job, 'Photos/raws/a.jpg', '2026-09-08');
  file(job, 'Photos/raws/b.jpg', '2026-09-09');
  file(job, 'Photos/edits/a.jpg', '2026-09-12');
  file(job, 'ShowSheet/Showsheet - x.pdf', '2026-09-14');
  file(job, 'Floorplan/v1.pdf', '2026-09-15');
  file(job, 'Floor Plans/old.png', '2026-09-16');
  file(job, 'Offers/offer 1.pdf', '2026-09-20');            // paperwork folder: never counted
  file(job, 'Exclusive signed.pdf', '2026-09-20');          // loose paperwork: never counted
  file(job, 'showsheet details.docx', '2026-09-07');
  file(job, 'Old asset.png', '2020-01-01');                 // before the job: ignored
  file(job, 'Photos/edits/a.jpg.xmp', '2026-09-12');        // sidecars and system files: never counted (tune-up 3)
  file(job, 'Photos/edits/Thumbs.db', '2026-09-12');
  file(job, 'ShowSheet/~$draft.docx', '2026-09-14');
  file(job, 'Photos/edits/._a.jpg', '2026-09-12');

  check('monday of', mondayOf(new Date('2026-09-10T12:00:00Z')), '2026-09-07');
  const s = scanFolder(job, { since: '2026-08-01' });
  check('weekly counts', s.weeks, { '2026-09-07': 4, '2026-09-14': 3 });
  check('pieces found', s.found, { floorplan: '2026-09-15', showsheet: '2026-09-14', photos: '2026-09-12' });
  check('not missing', s.missing, false);
  check('no file names kept', JSON.stringify(s).includes('.jpg') || JSON.stringify(s).includes('offer'), false);
  check('missing folder', scanFolder(path.join(job, 'nope'), {}).missing, true);
  // finished photos loose in Photos\ (no Edited / Finals folder) count; Raws don't (Matt, 10-30)
  const job2 = path.join(path.dirname(job), 'loose-photos-job');
  file(job2, 'Photos/Raws/r.jpg', '2026-09-01');
  file(job2, 'Photos/Photo-1.jpg', '2026-09-05');
  check('photos loose in Photos count', scanFolder(job2, {}).found, { photos: '2026-09-05' });
  // a reference in Floorplan\\Design is not a floorplan: the Errors checks and the timeline read found
  const jobR = path.join(path.dirname(job), 'reference-only-job');
  file(jobR, 'Floorplan/Design/ref.pdf', '2026-09-03');
  check('a reference in Floorplan/Design is not a found floorplan', scanFolder(jobR, {}).found, {});
  const jobP = path.join(path.dirname(job), 'reference-and-plan-job');
  file(jobP, 'Floorplan/Design/ref.pdf', '2026-09-03');
  file(jobP, 'Floorplan/Unbranded/plan v1.png', '2026-09-08');
  check('the plan beside it is, with its own date', scanFolder(jobP, {}).found, { floorplan: '2026-09-08' });
  const job3 = path.join(path.dirname(job), 'finals-job');
  file(job3, 'Photos/Finals/a.jpg', '2026-09-06');
  check('Photos/Finals counts', scanFolder(job3, {}).found, { photos: '2026-09-06' });
  // a listing's own year folder (D166) belongs to that listing: the old one's scan never reads it; a hand-made "2026 Sale" still counts
  const job6 = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-scan6-'));
  file(job6, 'Showsheet/old.pdf', '2026-09-01');
  file(job6, '2026 Sale/Photos/2 Edits/a.jpg', '2026-09-08');
  file(job6, '2026 listing/Floorplan/new.pdf', '2026-09-15');
  file(job6, '2026 rental 2/Showsheet/new.pdf', '2026-08-03');
  check('the scan of the old folder leaves the listing folders out', [scanFolder(job6, {}).found, Object.keys(scanFolder(job6, {}).weeks)], [{ showsheet: '2026-09-01', photos: '2026-09-08' }, ['2026-08-31', '2026-09-07']]);
  check('its tree only counts them', [treeOf(job6, 4).children.map(c => c.name).sort(), treeOf(job6, 4).otherCount], [['2026 Sale', 'Showsheet'], 2]);
  check('the listing folder itself is read as a job folder', scanFolder(path.join(job6, '2026 listing'), {}).found, { floorplan: '2026-09-15' });
  // the numbered folders (75): 2 Edits and 5 Finals make the photos piece; Selects alone doesn't
  const job4 = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-scan4-'));
  file(job4, 'Photos/2 Edits/a.jpg', '2026-09-07');
  check('Photos/2 Edits counts', scanFolder(job4, {}).found, { photos: '2026-09-07' });
  const job5 = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-scan5-'));
  file(job5, 'Photos/6 Selects/a.jpg', '2026-09-07');
  file(job5, 'Photos/1 Raw/r.jpg', '2026-09-02');
  check('Photos/6 Selects alone does not', scanFolder(job5, {}).found, {});
  [job4, job5, job6].forEach(j => fs.rmSync(j, { recursive: true, force: true }));


  /* ---------- scanAll writes the scan and breaks missing links; the stage is Asana's (D50, S8) ---------- */
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-drive-'));
  fs.mkdirSync(path.join(root, 'NY', 'A'), { recursive: true });
  file(root, 'NY/A/Floorplan/v1.pdf', '2026-10-01');
  file(root, 'NY/B/ShowSheet/s.pdf', '2026-10-02');
  const T = {
    properties: [
      { id: 'a', slug: 'a', version: 1, stage: 'Prep', stage_source: 'Asana', drive_folder: 'NY/A', folder_state: 'linked' },
      { id: 'b', slug: 'b', version: 1, stage: 'Live', stage_source: 'DE', drive_folder: 'NY/B', folder_state: 'linked' },
      { id: 'c', slug: 'c', version: 1, stage: 'Prep', stage_source: 'Matt', drive_folder: 'NY/GONE', folder_state: 'linked' },
      { id: 'd', slug: 'd', version: 1, stage: null, drive_folder: null, folder_state: 'unlinked' }
    ],
    pitches: [], changes: [], sync_runs: [], places: [], folder_requests: [],
    dev_projects: [
      { id: 'dv', version: 1, drive_folder: 'NJ/Dev', folder_state: 'linked' },
      { id: 'dx', version: 1, drive_folder: 'NJ/Old', folder_state: 'linked', archived_at: '2026-10-01T00:00:00Z' }
    ]
  };
  file(root, 'NJ/Dev/FINAL RENDERS/front.jpg', '2026-10-03');
  file(root, 'NJ/Dev/FINAL RENDERS/scene.c4d', '2026-10-04');
  file(root, 'NJ/Dev/Floorplan/Plans/1ST.pdf', '2026-10-01');
  file(root, 'NJ/Dev/Reporting/Wire Report_6.27.pdf', '2026-10-05');
  file(root, 'NJ/Dev/Reporting/p1.jpg', '2026-10-02');
  file(root, 'NJ/Dev/Contracts/sale.pdf', '2026-10-02');
  file(root, 'NJ/Dev/Budget 2026/b.pdf', '2026-10-02');
  file(root, 'NJ/Dev/notes.gdoc', '2026-10-02');
  file(root, 'NJ/Dev/6 - Documents/scope.pdf', '2026-10-02');
  file(root, 'NJ/Dev/Floorplan/Project Proposal.pdf', '2026-10-09');
  file(root, 'NJ/Old/Renders/a.jpg', '2026-10-02');
  file(root, 'NJ/Dev/2 - Assets/8 - Events/Gala 2026-12-07/Trifold/tri.pdf', '2026-11-01');
  file(root, 'NJ/Dev/2 - Assets/8 - Events/Gala 2026-12-07/Trifold/Archive/old.pdf', '2026-11-09');
  file(root, 'NJ/Dev/2 - Assets/8 - Events/Gala 2026-12-07/Trifold/Source/src.png', '2026-11-09');
  file(root, 'NJ/Dev/2 - Assets/8 - Events/Gala 2026-12-07/Screen loop/loop.mp4', '2026-11-05');
  file(root, 'NJ/Dev/2 - Assets/8 - Events/Gala 2026-12-07/Notes/n.docx', '2026-11-05');
  file(root, 'NJ/Dev/2 - Assets/8 - Events/Gala 2026-12-07/Budget/b.pdf', '2026-11-05');
  const db = {
    ready: () => true,
    select: async t => JSON.parse(JSON.stringify(T[t])),
    insert: async (t, rows) => [].concat(rows).map((r, i) => { const x = Object.assign({ id: t + T[t].length + i }, r); T[t].push(x); return x; }),
    update: async (t, m, patch) => { const r = T[t].find(x => x.id === m.id); Object.assign(r, patch); return [r]; }
  };
  const out = await scanAll({ client: db, driveRoot: root, now: new Date('2026-10-20T02:00:00Z') });
  check('scanned the linked ones and the development', out.scanned, 4);
  const ds = T.dev_projects[0].scan;
  check('development: its own top folders, paperwork and money never listed', ds.groups.map(g => g.name), ['2 - Assets', 'FINAL RENDERS', 'Floorplan', 'Reporting']);
  check('development: counts every file, lists finished ones only', ds.groups.map(g => [g.count, g.files.map(f => f.name)]),
    [[3, ['loop.mp4', 'tri.pdf']], [2, ['front.jpg']], [1, ['1ST.pdf']], [1, ['p1.jpg']]]);
  check('development: newest date and loose top files', [ds.groups[1].newest.slice(0, 10), ds.looseTop, !!ds.scannedAt], ['2026-10-04', 1, true]);
  check('development: each event piece with its newest finished file, Source/Archive/paperwork left out',
    ds.groups[0].events.map(e => [e.name, e.pieces.map(p => p.name)]), [['Gala 2026-12-07', ['Screen loop', 'Trifold']]]);
  check('development: a piece links to its own file, not an archived one', ds.groups[0].events[0].pieces.map(p => p.modified.slice(0, 10)), ['2026-11-05', '2026-11-01']);
  check('an archived development is not scanned', T.dev_projects[1].scan, undefined);
  check('devScan reads names only', JSON.stringify(devScan(path.join(root, 'NJ', 'Dev'))).indexOf('Wire'), -1);
  ['Brochure & Presentations/Brochure.pdf|2026-05-01', 'Brochure & Presentations/Archives/Brochure v1.pdf|2026-11-30', '_Archive/Fact Sheet.pdf|2026-11-30', 'Floor Plans/Unit A Floorplan.pdf|2026-05-01', 'Floor Plans/Floor Plan Book.pdf|2026-05-02', 'Finish board.png|2026-05-02']
    .concat([1, 2, 3, 4, 5, 6].map(n => 'Renders/r' + n + '.jpg|2026-11-0' + n)).forEach(x => file(root, 'NJ/Dev/0 - Approved Assets/' + x.split('|')[0], x.split('|')[1]));
  const ap = devScan(path.join(root, 'NJ', 'Dev')).groups[0];
  check('development: the approved folder keeps the newest PDF of each kind, never an archived one, however many newer renders there are', [Object.keys(ap.pieces).map(k => k + ': ' + ap.pieces[k].name), ap.count, ap.files.some(f => /v1|Fact/.test(f.name))],
    [['brochure: Brochure.pdf', 'floorplans: Floor Plan Book.pdf'], 12, false]);
  check('scan stored', Object.keys(T.properties[0].scan.weeks), ['2026-09-28']);
  check('the folder never moves the stage', [T.properties[0].stage, T.properties[0].stage_source, 'folderStage' in require('../helper/scan.js')], ['Prep', 'Asana', false]);
  check('pieces found are kept in the scan', T.properties[0].scan.found, { floorplan: '2026-10-01' });
  check('DE stage untouched', T.properties[1].stage, 'Live');
  check('gone folder marked broken', T.properties[2].folder_state, 'broken');
  check('broken link logged', T.changes.some(c => c.property_id === 'c' && c.field === 'folder_state' && c.source === 'folder'), true);
  check('no stage change logged', T.changes.some(c => c.field === 'stage'), false);
  check('run logged', [T.sync_runs[0].kind, T.sync_runs[0].ok], ['scan', true]);

  /* Drive not mounted at 2:00: nothing is marked broken, the run says why */
  T.properties.forEach(p => { if (p.folder_state === 'broken') p.folder_state = 'linked'; });
  const before = T.changes.length;
  const gone = await scanAll({ client: db, driveRoot: path.join(root, 'not-mounted'), now: new Date('2026-10-21T02:00:00Z') });
  check('unmounted Drive: nothing broken', [T.properties.filter(p => p.folder_state === 'broken').length, T.changes.length - before], [0, 0]);
  check('unmounted Drive: run fails with the reason', [gone.aborted ? true : false, T.sync_runs[T.sync_runs.length - 1].ok], [true, false]);

  /* ---------- deepen M18: a job with no linked folder gets the folder the Link suggestions would offer ---------- */
  const root2 = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-drive2-'));
  const NYB = 'GVC - New York/Building Information';
  file(root2, NYB + '/100 Example St/4A/Photos/a.jpg', '2026-10-01');
  fs.mkdirSync(path.join(root2, ...(NYB + '/100 Example St/5B').split('/')), { recursive: true });
  fs.mkdirSync(path.join(root2, ...'GVC - New Jersey/1. Residential Sales/1. Resale/Wall Township/40 Chapel Lane'.split('/')), { recursive: true });
  fs.mkdirSync(path.join(root2, ...'GVC - New Jersey/New Development/610 Agnes Ave'.split('/')), { recursive: true });
  // an NJ house filed under New Development with no development row (619 Bradley Ave), a house inside a development's folder
  fs.mkdirSync(path.join(root2, ...'GVC - New Jersey/New Development/619 Bradley Ave/619 Bradley Export'.split('/')), { recursive: true });
  fs.mkdirSync(path.join(root2, ...'GVC - New Jersey/New Development/Westwood/12 Sample Rd'.split('/')), { recursive: true });
  fs.mkdirSync(path.join(root2, ...'GVC - New Jersey/New Development/00 SFH TEMPLATE'.split('/')), { recursive: true });
  const tree = dir => { const out = []; (function walk(d) { fs.readdirSync(d, { withFileTypes: true }).forEach(e => { const p = path.join(d, e.name);
    out.push(p + (e.isDirectory() ? '/' : ':' + fs.statSync(p).mtimeMs)); if (e.isDirectory()) walk(p); }); })(dir); return out.sort(); };
  const before2 = tree(root2);
  const T2 = {
    properties: [
      { id: 'n1', slug: 'n1', version: 1, stage: 'Live', market: 'NYC', core: { address: '100 Example St', unit: '4A' }, drive_folder: null, folder_state: 'unlinked' },
      { id: 'n2', slug: 'n2', version: 1, stage: 'Live', market: 'NYC', core: { address: '100 Example St', unit: '9Z' }, drive_folder: null, folder_state: 'unlinked' },
      { id: 'j1', slug: 'j1', version: 1, stage: 'In contract', market: 'NJ', core: { address: '40 Chapel Ln', city: 'Wall' }, drive_folder: null, folder_state: 'unlinked' },
      { id: 'd1', slug: 'd1', version: 1, stage: 'Prep', market: 'NJ', dev_project_id: 'dev1', asana_gid: 'g-d1', core: { address: '610 Agnes Ave' }, drive_folder: null, folder_state: 'unlinked' },
      { id: 'b1', slug: 'b1', version: 1, stage: 'Off market', market: 'NJ', dev_project_id: null, core: { address: '619 Bradley Ave', city: 'Brielle' }, drive_folder: null, folder_state: 'unlinked' },
      { id: 'w1', slug: 'w1', version: 1, stage: 'Live', market: 'NJ', core: { address: '12 Sample Rd', city: 'Westwood' }, drive_folder: null, folder_state: 'unlinked' },
      { id: 'y1', slug: 'y1', version: 1, stage: 'Live', market: 'NYC', core: { address: '12 Sample Rd' }, drive_folder: null, folder_state: 'unlinked' },
      { id: 'x1', slug: 'x1', version: 1, stage: null, market: 'NYC', core: { address: '100 Example St', unit: '4A' }, drive_folder: null, folder_state: 'unlinked' },
      { id: 'o1', slug: 'o1', version: 1, stage: 'Off market', market: 'NYC', core: { address: '100 Example St', unit: '4A' }, drive_folder: null, folder_state: 'unlinked' },
      // no folder looked for: a Pitch deal (a Lead needs none yet), our own purchase, an Elliman-only unit
      { id: 'q1', slug: 'q1', version: 1, stage: 'Pitch', market: 'NYC', core: { address: '100 Example St', unit: '4A' }, drive_folder: null, folder_state: 'unlinked' },
      { id: 'u1', slug: 'u1', version: 1, stage: 'Live', side: 'buy', market: 'NYC', core: { address: '100 Example St', unit: '4A' }, drive_folder: null, folder_state: 'unlinked' },
      { id: 'e1', slug: 'e1', version: 1, stage: 'Live', market: 'NJ', dev_project_id: 'dev1', asana_gid: null, core: { address: '610 Agnes Ave', unit: 'B' }, drive_folder: null, folder_state: 'unlinked' }
    ],
    pitches: [], changes: [], sync_runs: [], places: [], folder_requests: [], dev_projects: []
  };
  let writes2 = 0;
  const db2 = {
    ready: () => true,
    select: async t => JSON.parse(JSON.stringify(T2[t])),
    insert: async (t, rows) => [].concat(rows).map((r, i) => { const x = Object.assign({ id: t + T2[t].length + i }, r); T2[t].push(x); return x; }),
    update: async (t, m, patch) => { if (t === 'properties') writes2++; const r = T2[t].find(x => x.id === m.id); Object.assign(r, patch); return [r]; }
  };
  const out2 = await scanAll({ client: db2, driveRoot: root2, now: new Date('2026-10-21T02:00:00Z') });
  const cand = id => ((T2.properties.find(p => p.id === id) || {}).scan || {}).candidate || null;
  check('M18 scan: the NYC unit folder', cand('n1'), NYB + '/100 Example St/4A');
  check('M18 scan: only the building folder (no unit folder): no candidate', cand('n2'), null);
  check('M18 scan: NJ resale by town', cand('j1'), 'GVC - New Jersey/1. Residential Sales/1. Resale/Wall Township/40 Chapel Lane');
  check('M18 scan: a development house in New Development', cand('d1'), 'GVC - New Jersey/New Development/610 Agnes Ave');
  check('M18 scan: an NJ house filed in New Development without a development row (619 Bradley Ave)', cand('b1'), 'GVC - New Jersey/New Development/619 Bradley Ave');
  check('M18 scan: an NJ house one level inside a development\'s folder', cand('w1'), 'GVC - New Jersey/New Development/Westwood/12 Sample Rd');
  check('M18 scan: an NYC job never looks in NJ New Development', cand('y1'), null);
  {
    const LINK = require('../assets/js/folder-link.js'), ADDR = require('../assets/js/address-aliases.js');
    const got = await LINK.suggest(require('../helper/scan.js').driveLister(root2), ADDR, 'properties', T2.properties.find(p => p.id === 'b1'));
    check('Link suggestions: the house folder once, not the folders inside it', got, ['GVC - New Jersey/New Development/619 Bradley Ave']);
    // Matt, 10-30: a house of several at one address, and an NJ job filed on the New York drive
    const root3 = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-link-'));
    ['GVC - New Jersey/1. Residential Sales/1. Resale', 'GVC - New Jersey/New Development/405 Sample Rd/House 1',
      'GVC - New Jersey/New Development/405 Sample Rd/House 2', NYB + '/3 Misfiled lane NJ'].forEach(d => fs.mkdirSync(path.join(root3, d), { recursive: true }));
    const lister = require('../helper/scan.js').driveLister(root3);
    check('Link suggestions: the house\'s own folder first', await LINK.suggest(lister, ADDR, 'properties', { market: 'NJ', core: { address: '405 Sample Rd', unit: 'House 1' } }),
      ['GVC - New Jersey/New Development/405 Sample Rd/House 1', 'GVC - New Jersey/New Development/405 Sample Rd']);
    check('Link suggestions: an NJ job filed on the New York drive is found there', await LINK.suggest(lister, ADDR, 'properties', { market: 'NJ', core: { address: '3 Misfiled Ln', unit: '' } }),
      [NYB + '/3 Misfiled lane NJ']);
  }
  check('M18 scan: never for a row with no stage', T2.properties.find(p => p.id === 'x1').scan, undefined);
  check('M18 scan: the folder guess skips a Pitch deal, a purchase and an Elliman-only unit', ['q1', 'u1', 'e1'].map(id => T2.properties.find(p => p.id === id).scan), [undefined, undefined, undefined]);
  check('M18 scan: an Off market job is looked for too (D88: prep happens while off market)', cand('o1'), NYB + '/100 Example St/4A');
  check('M18 scan: nothing linked by itself', T2.properties.map(p => [p.drive_folder, p.folder_state]).filter(x => x[0] || x[1] !== 'unlinked'), []);
  check('M18 scan: counted, and Drive left exactly as it was', [out2.candidates, JSON.stringify(tree(root2)) === JSON.stringify(before2)], [6, true]);
  const w2 = writes2;
  await scanAll({ client: db2, driveRoot: root2, now: new Date('2026-10-22T02:00:00Z') });
  check('M18 scan: the same candidate again is not written again', writes2 - w2, 0);

  /* ---------- D123: the AI pass, with a stubbed model (never a real call) ---------- */
  {
    const AI = require('../helper/folder-ai.js');
    const rootA = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-ai-'));
    const RS = 'GVC - New Jersey/1. Residential Sales/1. Resale', ND = 'GVC - New Jersey/New Development';
    [RS + '/Edison/Nixon Estate', RS + '/Edison/Offers', RS + '/Edison/Linked Job', RS + '/Edison/Signed Contract Copies', RS + '/Wall Township/12 Elm St',
      ND + '/6A - Sampleton/Photos', ND + '/Seaside/Lot 4/Floorplan/Deep', 'GVC - New York/Building Information/9 Far Away St',
      'South Street Development Docs/Budget', ND + '/South Street Development Docs/Budget'].forEach(d => fs.mkdirSync(path.join(rootA, ...d.split('/')), { recursive: true }));
    const nj = (id, extra) => Object.assign({ id, slug: id, version: 1, market: 'NJ', stage: 'Live', drive_folder: null, folder_state: 'unlinked' }, extra);
    const TA = { properties: [
      nj('a1', { core: { address: '1000 Nixon Ln', city: 'Edison', state: 'NJ' } }),   // the AI picks a folder
      nj('a2', { core: { address: '19 Sample Gait Ln' }, stage: 'Prep' }),              // the AI says none
      nj('a3', { core: { address: '7 Gone Rd' }, stage: 'Archived' }),                  // archived: never asked
      nj('a4', { core: { address: '8 Library Rd' }, stage: null }),                     // no stage: never asked
      nj('a5', { core: { address: '12 Elm St' } }),                                     // the address matching places it
      nj('a6', { core: { address: '1 Linked Rd' }, drive_folder: RS + '/Edison/Linked Job', folder_state: 'linked' }),
      nj('a7', { core: { address: '3 Madeup Rd' } }),                                   // the AI names a folder not on the list
      nj('a8', { core: { address: '4 Broken Rd' } }),                                   // the call fails
      nj('a9', { core: { address: '5 Lead Rd' }, stage: 'Pitch' }),                     // a Pitch deal, a purchase, an Elliman-only unit: never asked
      nj('a10', { core: { address: '6 Bought Rd' }, side: 'buy' }),
      nj('a11', { core: { address: '7 Unit Rd', unit: 'B' }, dev_project_id: 'dev1', asana_gid: null })
    ], pitches: [], changes: [], sync_runs: [], places: [], folder_requests: [], dev_projects: [] };
    const dbA = {
      ready: () => true,
      select: async t => JSON.parse(JSON.stringify(TA[t])),
      insert: async (t, rows) => [].concat(rows).map((r, i) => { const x = Object.assign({ id: t + TA[t].length + i }, r); TA[t].push(x); return x; }),
      update: async (t, m, patch, opt) => { const r = TA[t].find(x => x.id === m.id); if (opt && opt.version !== r.version) { const e = new Error('c'); e.name = 'ConflictError'; throw e; }
        Object.assign(r, patch, { version: r.version + 1 }); return [r]; }
    };
    const prompts = [], logs = [];
    const ask = async prompt => {
      prompts.push(prompt);
      if (prompt.includes('1000 Nixon Ln')) return { folder: RS + '/Edison/Nixon Estate', reason: 'Nixon is the street and the folder is in Edison.' };
      if (prompt.includes('3 Madeup Rd')) return { folder: RS + '/Edison/3 Madeup Rd', reason: 'made up' };
      if (prompt.includes('4 Broken Rd')) throw new Error('network down');
      return { folder: '', reason: 'Nothing fits.' };
    };
    const beforeA = tree(rootA);
    const sc = id => TA.properties.find(p => p.id === id).scan || {};
    await scanAll({ client: dbA, driveRoot: rootA, now: new Date('2026-10-30T02:00:00Z') });
    check('AI pass: off without ask (no key): nothing asked, nothing stamped', [prompts.length, sc('a1').candidateAiAt || null], [0, null]);
    const outA = await scanAll({ client: dbA, driveRoot: rootA, now: new Date('2026-10-31T02:00:00Z'), ask, log: m => logs.push(m) });
    check('AI pass: asked once per unplaced staged job (not archived, not stageless, not placed, not linked)',
      prompts.map(p => /Address: (.*)/.exec(p)[1]).sort(), ['1000 Nixon Ln', '19 Sample Gait Ln', '3 Madeup Rd', '4 Broken Rd']);
    check('AI pass: the pick is kept as an AI candidate with its reason', [sc('a1').candidate, sc('a1').candidateBy, sc('a1').candidateWhy, sc('a1').candidateAiAt],
      [RS + '/Edison/Nixon Estate', 'ai', 'Nixon is the street and the folder is in Edison.', '2026-10-31T02:00:00.000Z']);
    check('AI pass: none: no candidate, the ask is stamped', [sc('a2').candidate || null, sc('a2').candidateAiAt], [null, '2026-10-31T02:00:00.000Z']);
    check('AI pass: a path not on the list is no answer', [sc('a7').candidate || null, sc('a7').candidateBy || null], [null, null]);
    check('AI pass: a failed call is not stamped, so it is asked again', sc('a8').candidateAiAt || null, null);
    check('AI pass: the matching\'s own candidate is not marked AI', [sc('a5').candidate, sc('a5').candidateBy || null], [RS + '/Wall Township/12 Elm St', null]);
    check('AI pass: counted', [outA.aiAsked, outA.aiGuesses], [3, 1]);
    const p1 = prompts.find(p => p.includes('1000 Nixon Ln'));
    check('AI pass: the prompt has the job, its town and the market\'s folders, three levels down', [p1.includes('Town: Edison, NJ'), p1.includes(ND + '/6A - Sampleton'),
      p1.includes(ND + '/Seaside/Lot 4/Floorplan'), p1.includes('Floorplan/Deep')], [true, true, true, false]);
    check('AI pass: never paperwork, SSDG, another drive, or a folder linked to another job', ['Offers', 'Signed Contract', 'South Street', '9 Far Away', 'Linked Job'].filter(w => p1.includes(w)), []);
    check('AI pass: the log names the job and the path chosen, never the folder list',
      [logs.includes('AI folder guess: 1000 Nixon Ln -> ' + RS + '/Edison/Nixon Estate'), logs.includes('AI folder guess: 19 Sample Gait Ln -> none'),
        logs.some(l => /4 Broken Rd: failed \(network down\)/.test(l)), logs.some(l => l.includes('Sampleton'))], [true, true, true, false]);
    check('AI pass: nothing linked by itself', TA.properties.filter(p => p.id !== 'a6' && p.drive_folder).length, 0);
    prompts.length = 0;
    await scanAll({ client: dbA, driveRoot: rootA, now: new Date('2026-11-01T02:00:00Z'), ask, log: m => logs.push(m) });
    check('AI pass: next night only the failed one is asked again; the guess stands', [prompts.map(p => /Address: (.*)/.exec(p)[1]), sc('a1').candidate, sc('a1').candidateBy],
      [['4 Broken Rd'], RS + '/Edison/Nixon Estate', 'ai']);
    prompts.length = 0;
    await scanAll({ client: dbA, driveRoot: rootA, now: new Date('2026-11-08T02:00:00Z'), ask, log: m => logs.push(m) });
    check('AI pass: a none is asked again after a week', prompts.map(p => /Address: (.*)/.exec(p)[1]).sort(), ['19 Sample Gait Ln', '3 Madeup Rd', '4 Broken Rd']);
    fs.mkdirSync(path.join(rootA, ...(RS + '/Edison/1000 Nixon Ln').split('/')), { recursive: true });
    await scanAll({ client: dbA, driveRoot: rootA, now: new Date('2026-11-09T02:00:00Z'), ask, log: m => logs.push(m) });
    check('AI pass: the matching finding a folder replaces the AI guess', [sc('a1').candidate, sc('a1').candidateBy || null, sc('a1').candidateWhy || null], [RS + '/Edison/1000 Nixon Ln', null, null]);
    fs.rmdirSync(path.join(rootA, ...(RS + '/Edison/1000 Nixon Ln').split('/')));
    check('AI pass: Drive left exactly as it was', JSON.stringify(tree(rootA)) === JSON.stringify(beforeA), true);
    check('AI pass: off without a key', [AI.makeAsk(null), AI.makeAsk({}), typeof AI.makeAsk({ anthropicKey: 'k' })], [null, null, 'function']);
    check('AI pass: the latest Haiku', AI.MODEL, 'claude-haiku-5-5');
  }

  /* ---------- S15: the folder link, pieces with links, health notes; paperwork never kept ---------- */
  const root3 = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-drive3-'));
  const JF = 'GVC - New York/Building Information/9 Sample Pl/2A';
  file(root3, JF + '/Floorplan/v1/plan.pdf', '2026-10-01');
  for (let i = 1; i <= 7; i++) file(root3, JF + '/Floorplan/v2/plan ' + i + '.pdf', '2026-10-0' + i);
  file(root3, JF + '/Floorplan/Archive/old plan.pdf', '2026-09-01');
  file(root3, JF + '/Photos/Edited/a.jpg', '2026-10-05');
  file(root3, JF + '/Photos/Raw/r1.cr2', '2026-10-05');
  file(root3, JF + '/Showsheet 2A.pdf', '2026-10-06');                // a piece loose at the top
  file(root3, JF + '/Details 2A.docx', '2026-10-02');
  file(root3, JF + '/Exclusive - Jane Client.pdf', '2026-10-03');     // loose paperwork
  file(root3, JF + '/Notes.txt', '2026-10-03');                       // loose, not a piece
  file(root3, JF + '/Docs/Offer from Jane Client.pdf', '2026-10-03');
  file(root3, JF + '/Marketing/Offer - Jane Client.pdf', '2026-10-03');
  file(root3, JF + '/Marketing/Brochure/Brochure.pdf', '2026-10-04');
  file(root3, JF + '/Video/GVC Video Clips.m4v', '2026-10-05');                 // a film and its sidecars (tune-up 3)
  file(root3, JF + '/Video/GVC Video Clips.m4v.xmpses.xmp', '2026-10-09');
  file(root3, JF + '/Photos/Edited/a.jpg.xmp', '2026-10-09');
  file(root3, JF + '/Photos/Edited/Thumbs.db', '2026-10-09');
  file(root3, JF + '/Thumbs.db', '2026-10-09');
  const tr = treeOf(path.join(root3, ...JF.split('/')), 4);
  check('tree: Docs is one skipped line, loose files counted', [tr.children.filter(c => c.skipped).map(c => c.name), tr.looseCount, tr.otherCount], [['Docs'], 2, 0]);
  check('tree: a piece loose at the top is named; paperwork and notes are not', tr.children.filter(c => c.kind === 'file').map(c => c.name).sort(), ['Details 2A.docx', 'Showsheet 2A.pdf']);
  check('tree: nothing from paperwork anywhere', JSON.stringify(tr).includes('Jane Client'), false);
  const raw = tr.children.find(c => c.name === 'Photos').children.find(c => c.name === 'Raw').children[0];
  check('tree: raw photos are counted by name, not statted', raw, { name: 'r1.cr2', kind: 'file' });
  file(root3, JF + '/Photos/1 Raw/r2.cr2', '2026-10-05');
  file(root3, JF + '/Photos/4 Virtual Staged/s.jpg', '2026-10-05');
  file(root3, JF + '/Photos/3 PS/p.psd', '2026-10-05');
  const trN = treeOf(path.join(root3, ...JF.split('/')), 4), phN = trN.children.find(c => c.name === 'Photos').children;
  check('tree: 1 Raw, 4 Virtual Staged and 3 PS are counted by name, not statted', ['1 Raw', '4 Virtual Staged', '3 PS'].map(n => phN.find(c => c.name === n).children[0].modified === undefined), [true, true, true]);
  ['Photos/1 Raw/r2.cr2', 'Photos/4 Virtual Staged/s.jpg', 'Photos/3 PS/p.psd'].forEach(r => fs.unlinkSync(path.join(root3, ...JF.split('/'), ...r.split('/'))));
  ['Photos/1 Raw', 'Photos/4 Virtual Staged', 'Photos/3 PS'].forEach(r => fs.rmdirSync(path.join(root3, ...JF.split('/'), ...r.split('/'))));
  /* final review 1: a paperwork folder below the top is never listed nor opened */
  file(root3, JF + '/Marketing/Docs/Seller ID.pdf', '2026-10-03');
  file(root3, JF + '/Photos/Dock photos/d1.jpg', '2026-10-03');
  const opened = [], realReaddir = fs.readdirSync;
  fs.readdirSync = function (p) { opened.push(String(p)); return realReaddir.apply(fs, arguments); };
  let tr2;
  try { tr2 = treeOf(path.join(root3, ...JF.split('/')), 4); } finally { fs.readdirSync = realReaddir; }
  const mk = tr2.children.find(c => c.name === 'Marketing');
  check('tree: Marketing/Docs is not listed', mk.children.map(c => c.name), ['Brochure']);
  check('tree: Marketing/Docs is never opened', opened.some(p => /[\\/]Docs$/.test(p)), false);
  check('tree: Seller ID never named', JSON.stringify(tr2).includes('Seller ID'), false);
  check('tree: Dock photos is a folder like any other', tr2.children.find(c => c.name === 'Photos').children.map(c => c.name), ['Dock photos', 'Edited', 'Raw']);
  const T3 = { properties: [
    { id: 'p', slug: 'p', version: 1, stage: 'Live', market: 'NYC', drive_folder: JF, folder_state: 'linked',
      scan: { candidate: 'GVC - New York/Somewhere', candidateAt: '2026-10-01T02:00:00Z', weeks: { old: 1 } } }
  ], pitches: [], changes: [], sync_runs: [], places: [], folder_requests: [], dev_projects: [] };
  const db3 = {
    ready: () => true,
    select: async t => JSON.parse(JSON.stringify(T3[t])),
    insert: async (t, rows) => [].concat(rows).map((r, i) => { const x = Object.assign({ id: t + T3[t].length + i }, r); T3[t].push(x); return x; }),
    update: async (t, m, patch) => { const r = T3[t].find(x => x.id === m.id); Object.assign(r, patch); return [r]; }
  };
  const before3 = tree(root3);
  await scanAll({ client: db3, driveRoot: root3, now: new Date('2026-10-20T02:00:00Z') });
  const sc = T3.properties[0].scan;
  check('scan: found has the same pieces and dates the old scan found', [sc.found.floorplan, sc.found.photos, sc.found.showsheet || null, sc.found.brochure || null], ['2026-09-01', '2026-10-05', null, '2026-10-04']);
  check('scan: candidate kept', [sc.candidate, sc.candidateAt], ['GVC - New York/Somewhere', '2026-10-01T02:00:00Z']);
  check('scan: weeks and scannedAt', [typeof sc.weeks, sc.scannedAt], ['object', '2026-10-20T02:00:00.000Z']);
  check('scan: no stream means no links, not an error', [sc.folderUrl, sc.pieces.floorplan.every(f => f.url === null)], [null, true]);
  check('scan: newest 5 per piece, newest first', [sc.pieces.floorplan.length, sc.pieces.floorplan[0].name], [5, 'plan 7.pdf']);
  check('scan: archived flag', sc.pieces.floorplan.filter(f => f.archived).length, 0);
  {
    // a reference in Floorplan/Design/ is marked (the stored rows have no path to tell it by), and neither it nor an archived file pushes the real plan off the five
    const at = d => '2026-10-' + d + 'T10:00:00.000Z', fp = (p, d) => ({ name: p.split('/').pop(), kind: 'file', size: 1000, modified: at(d) });
    const dir = (name, children) => ({ name, kind: 'directory', children });
    const job = dir('job', [dir('Floorplan', [
      dir('Design', ['11', '12', '13', '14', '15'].map(d => fp('reference ' + d + '.pdf', d))), dir('Archive', [fp('plan old.pdf', '16')]), dir('Unbranded', [fp('plan v1.png', '01')])])]);
    const r = richScan('X:/job', job, { market: 'NYC', drive_folder: 'GVC - New York/x' }).pieces.floorplan;
    check('scan: the real plan comes first, then references and archived files, each marked', [r.length, r[0].name, !!r[0].design, !!r[0].archived, r.slice(1).every(f => f.design || f.archived)], [5, 'plan v1.png', false, false, true]);
  }
  {
    // what a brochure was made with is marked, and never pushes the finished one off the five
    const at = d => '2026-10-' + d + 'T10:00:00.000Z', fp = (n, d) => ({ name: n, kind: 'file', size: 1000, modified: at(d) }), dir = (name, children) => ({ name, kind: 'directory', children });
    const days = ['11', '12', '13', '14', '15'], job = dir('job', [dir('Brochure', [fp('Brochure.pdf', '01'), dir('Links', days.map(d => fp('logo ' + d + '.pdf', d))), dir('Photos', days.map(d => fp('p' + d + '.jpg', d)))].concat(days.map(d => fp('work ' + d + '.ai', d))))]);
    const x = richScan('X:/job', job, { market: 'NYC', drive_folder: 'GVC - New York/x' }), r = x.pieces.brochure;
    check('scan: the finished brochure comes first, unmarked, and the scan says it tells them apart', [r[0].name, !!r[0].work, !!r[0].under, r.length, x.marks], ['Brochure.pdf', false, false, 5, 1]);
    const two = richScan('X:/job', dir('job', [dir('Brochure', [fp('B.pdf', '01'), dir('Design', [fp('d.pdf', '12')]), dir('Final', [fp('p.jpg', '11')])])]), { market: 'NYC', drive_folder: 'GVC - New York/x' }).pieces.brochure;
    check('scan: a design file and a picture further down are each marked', two.map(f => [f.name, !!f.work, !!f.under]), [['p.jpg', false, true], ['B.pdf', false, false], ['d.pdf', true, false]]);
    const card = (o, k) => richScan('X:/job', dir('job', [dir('Postcard', o)]), { market: 'NYC', drive_folder: 'GVC - New York/x' }).pieces.postcard.map(f => f.name);
    check('scan: the newest picture a folder down stays in the five, and newer pictures never push the finished PDF out', [card(['01', '02', '03', '04', '05'].map(d => fp('old' + d + '.pdf', d)).concat(dir('Just Listed', [fp('card.jpg', '25')])))[0], card([fp('card.pdf', '01'), dir('Final', days.map(d => fp('p' + d + '.jpg', d)))]).includes('card.pdf')], ['card.jpg', true]);
    const arch = richScan('X:/job', dir('job', [dir('Brochure', [dir('Archive', [fp('old.pdf', '01')]), dir('Links', days.map(d => fp('logo ' + d + '.pdf', d)))])]), { market: 'NYC', drive_folder: 'GVC - New York/x' }).pieces.brochure;
    check('scan: five newer files in Links never push an archived one out', [arch[0].name, arch[0].archived, arch.length], ['old.pdf', true, 5]);
    const one = (ext, k, top) => richScan('X:/job', dir('job', [dir(top, [fp('current.' + ext, '01'), dir('Archive', days.map(d => fp('old ' + d + '.pdf', d)))])]), { market: 'NYC', drive_folder: 'GVC - New York/x' }).pieces[k][0];
    check('scan: a current .ai, Word or .tif file comes before newer archived ones', ['ai', 'docx', 'tif'].map(x => [one(x, 'showsheet', 'Showsheet'), one(x, 'postcard', 'Postcard')].map(f => [f.name, !!f.archived])), ['ai', 'docx', 'tif'].map(x => [['current.' + x, false], ['current.' + x, false]]));
    const named = (top, sub) => richScan('X:/job', dir('job', [dir(top, [dir(sub, [fp('new.jpg', '12')])])]), { market: 'NYC', drive_folder: 'GVC - New York/x' }).pieces[top.toLowerCase()].map(f => !!f.under);
    check('scan: "Post Cards" and "Show-Sheet Final" are the piece\'s own folders, as on the live page; "Final" is not', [named('Postcard', 'Post Cards'), named('Showsheet', 'Show-Sheet Final'), named('Showsheet', 'Final')], [[false], [false], [true]]);
    const root = fs.mkdtempSync(path.join(require('os').tmpdir(), 'gvc-work-')); fs.mkdirSync(path.join(root, 'Showsheet', 'Links'), { recursive: true }); fs.mkdirSync(path.join(root, 'Brochure', 'Design'), { recursive: true });
    fs.writeFileSync(path.join(root, 'Showsheet', 'Links', 'logo.pdf'), 'x'); fs.writeFileSync(path.join(root, 'Brochure', 'Design', 'd.pdf'), 'x'); fs.writeFileSync(path.join(root, 'Brochure', 'b.pdf'), 'x');
    check('scan: a file in Links isn\'t a showsheet that was found; the brochure beside Design is', Object.keys(scanFolder(root).found), ['brochure']); fs.rmSync(root, { recursive: true, force: true });
  }
  check('scan: the loose showsheet is a piece and the health says so', [sc.pieces.showsheet.map(f => f.name), sc.health.notes.some(n => n.code === 'pieceAtTop')], [['Showsheet 2A.pdf'], true]);
  check('scan: brochure under Marketing is found', (sc.pieces.brochure || []).map(f => f.name), ['Brochure.pdf']);
  check('scan: the video piece is the film, never its sidecar', (sc.pieces.video || []).map(f => f.name), ['GVC Video Clips.m4v']);
  check('scan: sidecars and system files never counted', [sc.health.counts.photos.edited, JSON.stringify(sc).includes('xmp') || JSON.stringify(sc).includes('Thumbs')], [1, false]);
  check('scan: details doc and counts', [sc.detailsDoc && sc.detailsDoc.name, sc.health.counts.looseTop, sc.health.counts.photos.raw], ['Details 2A.docx', 2, 1]);
  check('scan: no paperwork name anywhere in what is stored', JSON.stringify(T3.properties[0].scan).includes('Jane Client'), false);
  check('scan: Drive left exactly as it was', JSON.stringify(tree(root3)) === JSON.stringify(before3), true);
  if (process.platform === 'win32') {
    const ds = (p, id) => fs.writeFileSync(p + ':user.drive.id', id);
    const jabs = path.join(root3, ...JF.split('/'));
    ds(jabs, 'FOLDERID1234567');
    ds(path.join(jabs, 'Floorplan', 'v2', 'plan 7.pdf'), 'FILEID1234567');
    ds(path.join(jabs, 'Floorplan', 'v2', 'plan 6.pdf'), 'bad id');
    await scanAll({ client: db3, driveRoot: root3, now: new Date('2026-10-21T02:00:00Z') });
    const s2 = T3.properties[0].scan;
    check('scan: folder and file links from the Drive ids', [s2.folderUrl, (s2.pieces.floorplan.find(f => f.name === 'plan 7.pdf') || {}).url, (s2.pieces.floorplan.find(f => f.name === 'plan 6.pdf') || {}).url],
      ['https://drive.google.com/drive/folders/FOLDERID1234567', 'https://drive.google.com/file/d/FILEID1234567/view', null]);
  }

  /* ---------- the schedule ---------- */
  const at = s2 => new Date(s2);   // local time strings
  check('nothing ran yet: all due', due(at('2026-10-20T08:00:00'), {}).sort(), ['backup', 'de', 'scan']);
  check('after 7:00, DE ran at 7:00: none', due(at('2026-10-20T08:00:00'), {
    de: at('2026-10-20T07:00:05'), scan: at('2026-10-20T02:00:05'), backup: at('2026-10-20T02:30:05') }), []);
  check('PC was off at 7:00: DE catches up', due(at('2026-10-20T09:15:00'), {
    de: at('2026-10-19T07:00:05'), scan: at('2026-10-20T02:00:05'), backup: at('2026-10-20T02:30:05') }), ['de']);
  check('before 7:00, yesterday 7:00 counts', due(at('2026-10-20T06:00:00'), {
    de: at('2026-10-19T07:00:05'), scan: at('2026-10-20T02:00:05'), backup: at('2026-10-20T02:30:05') }), []);
  check('2:00 passed: scan due', due(at('2026-10-20T02:01:00'), {
    de: at('2026-10-19T07:00:05'), scan: at('2026-10-19T02:00:05'), backup: at('2026-10-19T02:30:05') }), ['scan']);

  /* ---------- the runner: due jobs run once, one at a time, and are remembered ---------- */
  const { createRunner } = require('../helper/runner.js');
  const ran = [];
  const runner = createRunner({
    jobs: { de: async () => { ran.push('de'); }, scan: async () => { ran.push('scan'); }, backup: async () => { throw new Error('disk full'); } },
    last: { de: at('2026-10-19T07:00:05'), scan: at('2026-10-20T02:00:05') }
  });
  await runner.tick(at('2026-10-20T08:00:00'));
  check('runner ran what was due', ran, ['de']);
  const lr = runner.lastRuns();
  check('runner remembers results', [lr.de.ok, lr.backup.ok, lr.backup.error], [true, false, 'disk full']);
  await runner.tick(at('2026-10-20T08:01:00'));
  check('nothing twice in one slot', ran, ['de']);
  const r2 = createRunner({ jobs: { de: async () => ({ report: { ok: false, aborted: 'DE used an unknown status' } }) }, last: {} });
  await r2.tick(at('2026-10-20T08:00:00'));
  check('an aborted sync shows as not ok', [r2.lastRuns().de.ok, r2.lastRuns().de.error], [false, 'DE used an unknown status']);

  /* ---------- scan.folderRule: the folder the standard wants and the old names inside it (stage 3, Task 8) ---------- */
  const fr = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-rule-'));
  const NYX = 'GVC - New York/Building Information';
  file(fr, NYX + '/100 Example St/4A/Photos/Edited/a.jpg', '2026-10-01');
  file(fr, NYX + '/100 Example St/4A/Floorplans/p.pdf', '2026-10-01');
  file(fr, NYX + '/100 Example St/4A/Docs/c.pdf', '2026-10-01');
  file(fr, NYX + '/100 Example St - 5B/Photos/5 Finals/a.jpg', '2026-10-01');
  file(fr, NYX + '/200 Sample Ave/6C/2026 Sale/Photos/Edits/a.jpg', '2026-10-01');
  file(fr, 'GVC - Florida/New Development/3 - Sample Tower/Floorplan/p.pdf', '2026-10-01');
  file(fr, NYX + '/100 Example St/4A/2026 listing/Showsheet/s.pdf', '2026-10-10');
  const FRESH = { since: '2026-10-05T14:00:00.000Z', earlierUrl: 'https://drive.google.com/drive/folders/OLD', own: true };
  const TR = {
    properties: [
      { id: 'r1', version: 1, stage: 'Live', asana_gid: '1', market: 'NYC', label: '100 Example St - 4A', drive_folder: NYX + '/100 Example St/4A', folder_state: 'linked' },
      { id: 'r2', version: 1, stage: 'Live', asana_gid: '2', market: 'NYC', label: '100 Example St - 5B', drive_folder: NYX + '/100 Example St - 5B', folder_state: 'linked' },
      { id: 'r3', version: 1, stage: 'Live', asana_gid: '3', market: 'NYC', label: '200 Sample Ave - 6C', drive_folder: NYX + '/200 Sample Ave/6C/2026 Sale', folder_state: 'linked' },
      { id: 'r4', version: 1, stage: 'Live', asana_gid: '4', market: 'FL', label: '1 Sample Way - 801', dev_project_id: 'dev1', drive_folder: 'GVC - Florida/New Development/3 - Sample Tower', folder_state: 'linked' },
      { id: 'r5', version: 1, stage: 'Live', asana_gid: null, market: 'NYC', label: '100 Example St - 4A', drive_folder: NYX + '/100 Example St/4A', folder_state: 'linked' },
      { id: 'r6', version: 1, stage: 'Prep', asana_gid: '6', market: 'NYC', label: '100 Example St - 4A', drive_folder: NYX + '/100 Example St/4A/2026 listing', folder_state: 'linked', scan: { fresh: FRESH } },
      { id: 'r7', version: 1, stage: 'Prep', asana_gid: '7', market: 'NYC', label: '100 Example St - 4A', drive_folder: NYX + '/100 Example St/4A', folder_state: 'linked', scan: { fresh: FRESH } }
    ],
    pitches: [], changes: [], sync_runs: [], dev_projects: [{ id: 'dev1', version: 1, drive_folder: 'GVC - Florida/New Development/3 - Sample Tower', folder_state: 'linked', house_listing_id: null }]
  };
  const dbr = {
    ready: () => true,
    select: async t => JSON.parse(JSON.stringify(TR[t] || [])),
    insert: async (t, rows) => [].concat(rows).map((r, i) => { const x = Object.assign({ id: t + i }, r); (TR[t] = TR[t] || []).push(x); return x; }),
    update: async (t, m, patch) => { const r = TR[t].find(x => x.id === m.id); Object.assign(r, patch); return [r]; }
  };
  await scanAll({ client: dbr, driveRoot: fr, now: new Date('2026-10-20T02:00:00Z') });
  const rule = id => (TR.properties.find(x => x.id === id).scan || {}).folderRule;
  check('folderRule: the right place, two old names inside', rule('r1'), { want: NYX + '/100 Example St/4A', renames: [{ from: 'Floorplans', to: 'Floorplan' }, { from: 'Photos/Edited', to: 'Photos/2 Edits' }] });
  check('folderRule: a unit stored as its building - unit folder wants the unit folder', rule('r2'), { want: NYX + '/100 Example St/5B', renames: [] });
  check('folderRule: the place under a year folder is wanted as it is; the old name is read inside the year folder', rule('r3').want, NYX + '/200 Sample Ave/6C');
  const got = id => TR.properties.find(x => x.id === id);
  check('a fresh folder (D166): `fresh` survives the night, the home is still the wanted place, and each listing sees only its own files',
    [got('r6').scan.fresh, got('r6').scan.found, rule('r6'), Object.keys(got('r1').scan.found)], [FRESH, { showsheet: '2026-10-10' }, { want: NYX + '/100 Example St/4A', renames: [] }, ['floorplan', 'photos']]);
  check('back on the old folder, `fresh` is dropped', got('r7').scan.fresh, undefined);
  check('the scan re-points neither row', ['r1', 'r6'].map(id => got(id).drive_folder), [NYX + '/100 Example St/4A', NYX + '/100 Example St/4A/2026 listing']);
  check('folderRule: a development unit has no folder: want null, no renames', rule('r4'), { want: null, renames: [] });
  check('folderRule: a deal with no Asana task gets none', rule('r5'), undefined);

  /* ---------- stage 9, decision 25: where a folder would go (scan.wouldGo), the queue, and --would-go ---------- */
  {
    const FW = require('../helper/folder-where.js'), { wouldGoReport } = require('../helper/scan.js');
    const NJR = 'GVC - New Jersey/1. Residential Sales/1. Resale', NJRENT = 'GVC - New Jersey/Rentals', NYB9 = 'GVC - New York/Building Information';
    const w9 = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-wgo-'));
    ['/Colts Neck/1 Seed Ln', '/Wall/2 Seed Ln'].forEach(d => fs.mkdirSync(path.join(w9, ...(NJR + d).split('/')), { recursive: true }));
    fs.mkdirSync(path.join(w9, ...(NJR + '/Colts Neck/19 Colt\'s Gait Ln').split('/')), { recursive: true });
    fs.mkdirSync(path.join(w9, ...(NJRENT + '/9 Seed Rd').split('/')), { recursive: true });
    fs.mkdirSync(path.join(w9, ...(NYB9 + '/100 Example St/4A').split('/')), { recursive: true });
    fs.mkdirSync(path.join(w9, ...'GVC - Florida/Resale'.split('/')), { recursive: true });
    fs.mkdirSync(path.join(w9, 'LINKED/Place'), { recursive: true });
    const NOW = new Date('2026-12-11T02:00:00Z'), FRESH = '2026-12-10T02:00:00Z', STALE = '2026-12-02T02:00:00Z';
    const deal = (id, o) => Object.assign({ id, slug: id, label: id, version: 1, stage: 'Live', kind: 'sale', side: 'list', market: 'NJ', drive_folder: null, folder_state: 'unlinked', asana_gid: 'g-' + id, place_id: null,
      core: {}, asana: { fields: {} }, scan: { candidateAiAt: FRESH } }, o);
    const nj = (id, address, town, o) => deal(id, Object.assign({ label: address, core: { address, city: town }, asana: { fields: { '📍 City/Hood': town } } }, o || {}));
    const mkRows = () => [
      nj('c1', '45 Clover Hill Ln', 'Colts Neck'),                                                              // certain
      nj('t1', '5 Brielle Way', 'Brielle'),                                                                      // no town folder
      nj('a1', '46 Clover Hill Ln', 'Colts Neck', { scan: {} }),                                                 // the AI hasn't looked
      nj('a2', '47 Clover Hill Ln', 'Colts Neck', { scan: { candidateAiAt: STALE } }),                           // looked 9 days ago
      nj('p1', '19 Colts Gait Ln', 'Colts Neck'),                                                                // an apostrophe-different folder is on the drive
      nj('r1', '84 Diane Dr (Rental)', null, { kind: 'rental', market: 'NJ', asana: { fields: {} } }),           // NJ rental: Rentals lists a folder: certain
      deal('y1', { market: 'NYC', label: '100 Example St - 6C', core: { address: '100 Example St', unit: '6C' } }),   // NYC unit in an existing building: certain
      deal('y2', { market: 'NYC', label: '700 New Bldg Ave - 2A', core: { address: '700 New Bldg Ave', unit: '2A' } }),   // a new building
      deal('f1', { market: 'FL', label: '9 Palm Way', core: { address: '9 Palm Way' } }),                       // Florida's Resale folder lists nothing
      nj('s1', '60 Sold Ln', 'Colts Neck', { stage: 'Sold' }),
      nj('q1', '61 Pitch Ln', 'Colts Neck', { stage: 'Pitch' }),
      nj('b1', '62 Buy Ln', 'Colts Neck', { side: 'buy' }),
      nj('d1', '63 Dev Ln', 'Colts Neck', { dev_project_id: 'dv1' }),
      nj('g1', '64 Guess Ln', 'Colts Neck', { scan: { candidate: NJR + '/Wall/2 Seed Ln', candidateBy: 'ai', candidateAt: FRESH, candidateAiAt: FRESH } }),   // an AI guess stands: M18, not M35
      nj('x1', '65 Failed Ln', 'Colts Neck'),                                                                    // a failed request is already there
      nj('k1', '66 Clash Ln', 'Colts Neck'),                                                                     // the insert answers 409
      nj('e1', '67 Exact Ln', 'Colts Neck', { scan: { candidateAiAt: FRESH } }),
      // a stored answer that no longer holds: each is removed
      nj('z1', '70 Stale Ln', 'Colts Neck', { stage: 'Sold', scan: { candidateAiAt: FRESH, wouldGo: { path: 'x', why: null, certain: true, type: 'resale', address: '70 Stale Ln', unit: null, town: 'Colts Neck' } } }),
      nj('z2', '71 Stale Ln', 'Colts Neck', { stage: 'Pitch', scan: { wouldGo: { path: 'x', certain: false } } }),
      nj('z3', '72 Stale Ln', 'Colts Neck', { dev_project_id: 'dv1', scan: { wouldGo: { path: 'x', certain: false } } }),
      nj('z4', '73 Stale Ln', 'Colts Neck', { drive_folder: 'LINKED/Place', folder_state: 'linked', scan: { wouldGo: { path: 'x', certain: false } } }),
      nj('z5', '1 Seed Ln', 'Colts Neck', { scan: { candidateAiAt: FRESH, wouldGo: { path: 'x', certain: true } } }),   // a folder with its address is on the drive: a candidate now
      nj('z6', '74 Stale Ln', 'Colts Neck', { stage: 'Off market', scan: { wouldGo: { path: 'x', certain: false } } })
    ];
    fs.mkdirSync(path.join(w9, ...(NJR + '/Colts Neck/67 Exact Ln').split('/')), { recursive: true });
    const clone = o => JSON.parse(JSON.stringify(o));
    const mkDb = (T, hooks) => {
      hooks = hooks || {};
      const d = { ready: () => true, updates: [], inserts: [],
        select: async t => {
          if (hooks.fail && hooks.fail[t]) throw Object.assign(new Error('boom'), { status: hooks.fail[t] });
          if (t === 'folder_requests' && hooks.noRequests) throw Object.assign(new Error('missing'), { status: 404 });
          return clone(T[t] || []);
        },
        insert: async (t, rows) => {
          if (hooks.deny) throw new Error('insert refused: ' + t);
          if (t === 'folder_requests' && hooks.clash && [].concat(rows).some(r => r.address === hooks.clash)) throw Object.assign(new Error('duplicate'), { status: 409 });
          if (t === 'folder_requests' && hooks.insertError && [].concat(rows).some(r => r.address === hooks.insertError)) throw Object.assign(new Error('server broke'), { status: 500 });
          d.inserts.push([t, rows]);
          return [].concat(rows).map((r, i) => { const x = Object.assign({ id: t + (T[t] || []).length + i }, t === 'folder_requests' ? { status: 'waiting' } : {}, r); (T[t] = T[t] || []).push(x); return x; });
        },
        update: async (t, m, patch) => { if (hooks.deny) throw new Error('update refused: ' + t); d.updates.push([t, m.id]); const r = T[t].find(x => x.id === m.id); Object.assign(r, patch); return [r]; },
        remove: async () => { throw new Error('delete refused'); }
      };
      return d;
    };
    const tables = rows => ({ properties: rows, pitches: [], changes: [], sync_runs: [], dev_projects: [], places: [], folder_requests: [{ id: 'fr-old', property_id: 'x1', status: 'failed', message: 'There\'s already a folder here' }] });
    const T9 = tables(mkRows()), log9 = [], db9 = mkDb(T9, { clash: '66 Clash Ln' });
    const out9 = await scanAll({ client: db9, driveRoot: w9, now: NOW, log: m => log9.push(m) });
    const wg = id => (T9.properties.find(x => x.id === id).scan || {}).wouldGo;
    const row9 = id => T9.properties.find(x => x.id === id);
    check('wouldGo: a certain NJ resale (the town folder is there, nothing like it, the AI looked)', [wg('c1').certain, wg('c1').path, wg('c1').type, wg('c1').address, wg('c1').town], [true, NJR + '/Colts Neck/45 Clover Hill Ln', 'resale', '45 Clover Hill Ln', 'Colts Neck']);
    check('wouldGo: certain deals are queued as "Workspace", with the same strings the page would send', T9.folder_requests.filter(r => r.id !== 'fr-old').map(r => [r.property_id, r.asked_name, r.market, r.type, r.address, r.unit, r.town]).sort(),
      [['c1', 'Workspace', 'NJ', 'resale', '45 Clover Hill Ln', null, 'Colts Neck'], ['r1', 'Workspace', 'NJ', 'rental', '84 Diane Dr', null, null], ['y1', 'Workspace', 'NYC', 'resale', '100 Example St', '6C', null]].sort());
    check('wouldGo: an NJ rental is certain when Rentals lists a folder; no town', [wg('r1').certain, wg('r1').path], [true, NJRENT + '/84 Diane Dr']);
    check('wouldGo: an NYC unit in an existing building is certain', [wg('y1').certain, wg('y1').path], [true, NYB9 + '/100 Example St/6C']);
    check('not certain: no town folder', [wg('t1').certain, /no Brielle folder/.test(wg('t1').why), wg('t1').path], [false, true, NJR + '/Brielle/5 Brielle Way']);
    check('not certain: the AI hasn\'t looked yet (a newly staged deal is never certain on its first night)', [wg('a1').certain, /hasn.t looked/.test(wg('a1').why)], [false, true]);
    check('not certain: the AI looked more than 7 days ago (aged out for one night)', [wg('a2').certain, /hasn.t looked/.test(wg('a2').why)], [false, true]);
    check('"19 Colts Gait Ln" with "19 Colt\'s Gait Ln" on the drive: that folder is offered as its own, and no new one is asked for', [wg('p1') || null, (row9('p1').scan || {}).candidate || null], [null, NJR + '/Colts Neck/19 Colt\'s Gait Ln']);
    check('not certain: a new NYC building', [wg('y2').certain, /new building/.test(wg('y2').why)], [false, true]);
    check('not certain: Florida\'s Resale folder lists nothing (half synced)', [wg('f1').certain, /empty/.test(wg('f1').why)], [false, true]);
    ['s1', 'q1', 'b1', 'd1'].forEach(id => check('no wouldGo for ' + id + ' (not live, a pitch, our own purchase, a development unit: M6 stays), whatever the AI stamp', wg(id), undefined));
    check('no wouldGo after an AI guess: the guess stands (M18)', [wg('g1'), row9('g1').scan.candidate], [undefined, NJR + '/Wall/2 Seed Ln']);
    check('a failed request already there: wouldGo is stored, nothing is queued', [wg('x1').certain, T9.folder_requests.some(r => r.property_id === 'x1' && r.status !== 'failed')], [true, false]);
    check('a 409 from the queue insert is caught, and the rest still queue', [wg('k1').certain, T9.folder_requests.some(r => r.property_id === 'k1'), out9.queued], [true, false, 3]);
    check('an exact folder already on the drive is a candidate (M18), never wouldGo', [wg('e1'), (row9('e1').scan || {}).candidate], [undefined, NJR + '/Colts Neck/67 Exact Ln']);
    ['z1', 'z2', 'z3', 'z4', 'z5', 'z6'].forEach(id => check('the pass deletes a stored wouldGo that no longer holds: ' + id, wg(id), undefined));
    check('the pass keeps the rest of a deal\'s scan when it removes wouldGo', row9('z1').scan.candidateAiAt, FRESH);
    {   // who a new folder's Drive Link could tell is counted before it is queued (notices.js)
      const NT = require('../helper/notices.js');
      const night = async (followers, links, had, blank) => {
        const T = tables(mkRows()), d = mkDb(T, { clash: '66 Clash Ln' }), took = []; let stop = false, sum = had || 0;
        if (blank === false) T.properties.forEach(p => { p.core = Object.assign({}, p.core, { driveLink: 'https://x' }); });
        d.rpc = async (f, a) => { if (stop || sum + a.p_n > 50) { stop = true; return { ok: false, stopped: true }; } sum += a.p_n; took.push(a.p_n); return { ok: true, stopped: false }; };
        const r = await scanAll({ client: d, driveRoot: w9, now: NOW, log: () => {}, links: () => links, read: async () => { if (followers === null) throw new Error('away'); return { followers: Array.from({ length: followers }, () => ({ gid: '1' })) }; } });
        NT.state.held = false; return [r.queued || 0, took];
      };
      check('the scan: each folder is counted, then queued', await night(6, true), [3, [6, 6, 6, 6]]);
      check('the scan: at 50 the rest wait for another night', await night(20, true), [2, [20, 20]]);
      check('the scan: followers that can not be read, not queued', await night(null, true), [0, []]);
      check('the scan: nothing is counted when no link will be written', [await night(20, false), await night(20, true, 0, false)], [[3, []], [3, []]]);
    }
    // unchanged answers are not written again (no version bump every night)
    const upd0 = db9.updates.filter(u => u[0] === 'properties' && ['c1', 't1', 'p1', 'y2'].indexOf(u[1]) !== -1).length;
    await scanAll({ client: db9, driveRoot: w9, now: NOW, log: () => {} });
    check('a second night with nothing changed writes nothing to those deals', db9.updates.filter(u => u[0] === 'properties' && ['c1', 't1', 'p1', 'y2'].indexOf(u[1]) !== -1).length, upd0);
    check('and queues no second request for a deal already open', T9.folder_requests.filter(r => r.property_id === 'c1').length, 1);

    // a failed read of places (not a 404) skips the whole pass for the night; stored answers stay
    const T10 = tables(mkRows()); T10.properties.find(x => x.id === 'z1').scan.wouldGo = { path: 'kept', certain: false };
    const log10 = [], db10 = mkDb(T10, { fail: { places: 500 } });
    await scanAll({ client: db10, driveRoot: w9, now: NOW, log: m => log10.push(m) });
    check('places unreadable (a 500): nothing queued, nothing stored or removed, logged', [T10.folder_requests.length, T10.properties.find(x => x.id === 'c1').scan.wouldGo, T10.properties.find(x => x.id === 'z1').scan.wouldGo.path, log10.some(l => /places could not be read/.test(l))], [1, undefined, 'kept', true]);
    const T11 = tables(mkRows()), db11 = mkDb(T11, { fail: { folder_requests: 500 } });
    await scanAll({ client: db11, driveRoot: w9, now: NOW, log: () => {} });
    check('folder_requests unreadable (a 500): nothing queued either', [T11.folder_requests.length, T11.properties.find(x => x.id === 'c1').scan.wouldGo], [1, undefined]);
    const T12 = tables(mkRows()), db12 = mkDb(T12, { noRequests: true });
    await scanAll({ client: db12, driveRoot: w9, now: NOW, log: () => {} });
    check('a 404 on folder_requests (before the migration) is empty: it still works out where folders would go', [T12.properties.find(x => x.id === 'c1').scan.wouldGo.certain], [true]);
    const T13 = tables(mkRows()), db13 = mkDb(T13, { insertError: '66 Clash Ln' });
    await scanAll({ client: db13, driveRoot: w9, now: NOW, log: () => {} });
    check('any other insert error is caught, so one failure never stops the nightly scan', T13.properties.find(x => x.id === 'c1').scan.wouldGo.certain, true);

    // --would-go: read-only, whatever the rows
    const T14 = tables(mkRows()), db14 = mkDb(T14, { deny: true });
    const rep = await wouldGoReport({ client: db14, D: FW.driveLister(w9), now: NOW });
    check('--would-go lists the certain deals and writes nothing (a client that fails on any insert, update or delete)', [rep.certain.map(c => c.label).sort(), db14.inserts.length, db14.updates.length], [['100 Example St - 6C', '45 Clover Hill Ln', '65 Failed Ln', '66 Clash Ln', '84 Diane Dr (Rental)'], 0, 0]);
    check('--would-go never lists a Sold, Pitch, own-purchase or development deal, even with a fresh stamp', ['60 Sold Ln', '61 Pitch Ln', '62 Buy Ln', '63 Dev Ln'].some(l => rep.certain.some(c => c.label === l)), false);
    check('--would-go reads the market roots and says how many it read', [rep.roots.NYC, rep.roots.NJ, rep.read], [1, 2, 'read 1 NYC buildings, 2 NJ towns']);
    check('--would-go counts every unlinked deal as examined, and the Errors lines that would show', [rep.examined, rep.eligible > 0, rep.m35 > 0], [rep.examined, true, true]);
    check('wouldGoFor: an old-shape market (no folder flags) is never certain, and is logged', await (async () => {
      const logs = [], old = { get: c => { const m = require('../assets/js/markets.js').get(c); return m && Object.assign({}, m, { buildingFolders: undefined }); } };
      const r = await FW.wouldGoFor(mkRows()[0], null, FW.driveLister(w9), NOW, { markets: old, log: m => logs.push(m) });
      return [r.certain, logs.length];
    })(), [false, 1]);
    for (const st of ['Sold', 'Rented', 'Off market']) {
      const r = await FW.wouldGoFor(Object.assign(mkRows()[0], { stage: st }), null, FW.driveLister(w9), NOW);
      check('wouldGoFor: a ' + st + ' deal is never certain or eligible', [r.certain, r.eligible], [false, false]);
    }
    check('wouldGoFor: a deal on a development place is not eligible either', (await FW.wouldGoFor(mkRows()[0], { dev_project_id: 'dv1' }, FW.driveLister(w9), NOW)).eligible, false);
    // a live deal with no market is never queued (the table's check wants one) and never counted certain
    {
      const Tn = tables([nj('m1', '45 Clover Hill Ln', 'Colts Neck', { market: null }), nj('m2', '46 Clover Hill Ln', 'Colts Neck', { market: null, scan: { candidateAiAt: FRESH } })]);
      // the rule can't name a path for a deal with no market today; make it do so, to hold the queue's own guard
      const real = FW.wouldGoFor;
      FW.wouldGoFor = async () => ({ eligible: true, certain: true, why: null, path: NJR + '/Colts Neck/45 Clover Hill Ln', type: 'resale', address: '45 Clover Hill Ln', unit: null, town: 'Colts Neck' });
      let dbn, outn;
      try { dbn = mkDb(Tn); outn = await scanAll({ client: dbn, driveRoot: w9, now: NOW, log: () => {} }); } finally { FW.wouldGoFor = real; }
      check('wouldGo: a deal with no market is never queued, and no stored answer says certain', [dbn.inserts.filter(i => i[0] === 'folder_requests').length, Tn.properties.some(r => (r.scan || {}).wouldGo && r.scan.wouldGo.certain), outn.queued || 0], [0, false, 0]);
    }
    check('--would-go leaves the drive as it was', fs.readdirSync(path.join(w9, 'LINKED')), ['Place']);
  }

  if (failures.length) {
    console.log(pass + ' passed, ' + failures.length + ' failed\n');
    failures.forEach(f => console.log('  FAIL ' + f));
    process.exit(1);
  }
  console.log(pass + ' passed');
})().catch(e => { console.log('  FAIL ' + (e.stack || e)); process.exit(1); });
