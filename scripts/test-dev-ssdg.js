/* ============================================================
   Tests for helper/dev-ssdg.js and assets/js/dev-ssdg-map.js — what a house's South Street
   folder names say about it. Builds a throwaway folder tree; never touches the real drive.

   Plain Node:  node scripts/test-dev-ssdg.js
   ============================================================ */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const S = require('../helper/dev-ssdg.js');
const MAP = require('../assets/js/dev-ssdg-map.js');

let pass = 0;
const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}

/* ---------- the name map ---------- */
check('map: purchase HUD is land closed', MAP.read('Purchase HUD'), { key: 'landClosed' });
check('map: bare HUD too', MAP.read('HUD'), { key: 'landClosed' });
check('map: a "Sale HUD" proves nothing (308 South\'s was a loan)', MAP.read('Sale HUD'), { nothing: true });
check('map: dated architectural plans', MAP.read('Architectural Plans 7 6 26'), { key: 'architecturals', inProgress: true });
check('map: dated floor plans', MAP.read('Floor Plans 3 12 26'), { key: 'architecturals', inProgress: true });
check('map: a finish schedule proves nothing (366\'s was a blank template)', MAP.read('Finish Schedule'), { nothing: true });
check('map: variance plan is a permit in progress', MAP.read('Variance Plan'), { key: 'permits', inProgress: true });
check('map: resolution compliance transmittal', MAP.read('Resolution Compliance Transmittal'), { key: 'permits', inProgress: true });
check('map: survey topo is diligence', MAP.read('Survey Topo'), { diligence: 'Survey' });
check('map: Geo Tech spelling', MAP.read('Geo Tech'), { diligence: 'Geotech' });
check('map: GeoTech spelling', MAP.read('GeoTech'), { diligence: 'Geotech' });
check('map: the misspelt Enviornmental', MAP.read('Enviornmental'), { diligence: 'Environmental' });
check('map: tank sweep report', MAP.read('Tank Sweep Report'), { diligence: 'Tank sweep' });
check('map: case and spaces', MAP.read('  PURCHASE   hud '), { key: 'landClosed' });
check('map: site plan', MAP.read('Site Plan'), { key: 'architecturals', inProgress: true });
check('map: plot grading plan, odd spaces', MAP.read('Plot   Grading Plan'), { key: 'architecturals', inProgress: true });
check('map: an environmental docs folder', MAP.read('LAWES Environmental - Docs'), { diligence: 'Environmental' });
check('map: a loan HUD is not the land', MAP.read('Snowpoint HUD'), null);
check('map: receipts mean nothing', MAP.read('Receipts'), null);
check('map: LLC docs mean nothing', MAP.read('LLC Docs'), null);
check('map: the pro-forma means nothing', MAP.read('Pro-Forma'), null);

/* ---------- the reader, on a temp tree ---------- */
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ssdg-'));
function file(rel, isoDay) {
  const p = path.join(root, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, 'x');
  if (isoDay) { const t = new Date(isoDay + 'T12:00:00').getTime() / 1000; fs.utimesSync(p, t, t); }
}
const P = 'Test House, Brielle';
file(P + '/Purchase HUD/secret-hud-name.pdf', '2026-03-17');
file(P + '/Architecturals/plans-a.pdf', '2026-05-01');
file(P + '/Architecturals/plans-b.pdf', '2026-06-10');
file(P + '/Floor Plans 3 12 26/fp.pdf', '2026-03-12');
file(P + '/Variance Plan/v.pdf', '2026-08-01');
file(P + '/Survey Topo/s.pdf', '2026-02-01');
file(P + '/Geotech/g.pdf', '2026-02-02');
file(P + '/Receipts/r.pdf', '2026-04-01');
file(P + '/Mystery Folder/m.pdf', '2026-04-01');
fs.mkdirSync(path.join(root, P, 'Finish Schedule'), { recursive: true });   // empty: says nothing
file(P + '/Sale HUD/.DS_Store');                                              // junk only: says nothing
file(P + '/loose-top-file.pdf', '2026-04-01');                                // a file at the top: ignored

const r = S.readProject(P, { ssdgRoot: root });
check('reader: exists', r.exists, true);
check('reader: land closed from the HUD folder, with no day (a file\'s day is when it was saved)', r.entries.landClosed,
  { done: true, approx: true, source: 'SSDG', auto: true, evidence: 'ssdg:Purchase HUD' });
check('reader: drawings are under way, never done; the newer of its two folders speaks', r.entries.architecturals,
  { done: false, inProgress: true, seen: '2026-06-10', source: 'SSDG', auto: true, evidence: 'ssdg:Architecturals' });
check('reader: permit applied is in progress, no on', r.entries.permits,
  { done: false, inProgress: true, seen: '2026-08-01', source: 'SSDG', auto: true, evidence: 'ssdg:Variance Plan' });
check('reader: empty folder ignored', 'finishes' in r.entries, false);
check('reader: junk-only folder ignored', 'closedOut' in r.entries, false);
check('reader: diligence listed', r.diligence, ['Geotech', 'Survey']);
check('reader: unmapped folder names returned', r.unmapped, ['Mystery Folder', 'Receipts']);
check('reader: no file name anywhere in the output', /secret-hud-name|plans-a|plans-b|fp\.pdf|loose-top/.test(JSON.stringify(r)), false);

// an in-progress folder's seen is its newest file
file('Other/Architecturals/a.pdf', '2026-01-01');
file('Other/Architecturals/b.pdf', '2026-02-15');
file('Other/Progress Photos/p1.jpg', '2026-09-01');
file('Other/Progress Photos/p2.jpg', '2026-11-20');
const o2 = S.readProject('Other', { ssdgRoot: root });
check('reader: newest file in a folder of drawings', o2.entries.architecturals.seen, '2026-02-15');
// files one folder down count (405 Old Bridge keeps a folder for each house); an Old folder doesn't
file('Lots/Architecturals/House 1/Old/x.pdf', '2026-12-01');
file('Lots/Architecturals/House 1/plans.pdf', '2026-11-18');
file('Lots/Architecturals/Old/y.pdf', '2026-12-02');
file('Lots/HUD/Prelim HUD.pdf', '2026-10-27');
const o3 = S.readProject('Lots', { ssdgRoot: root });
check('reader: one folder down is read, Old is not', o3.entries.architecturals && o3.entries.architecturals.seen, '2026-11-18');
check('reader: a preliminary statement alone does not close the land', 'landClosed' in o3.entries, false);
file('Lots/HUD/HUD - Fully Executed.pdf', '2026-11-04');
check('reader: the signed one does', (S.readProject('Lots', { ssdgRoot: root }).entries.landClosed || {}).done, true);
check('reader: progress photos are construction in progress, seen = newest', o2.entries.construction,
  { done: false, inProgress: true, seen: '2026-11-20', source: 'SSDG', auto: true, evidence: 'ssdg:Progress Photos' });

// missing things merge nothing
fs.mkdirSync(path.join(root, 'Syncing'), { recursive: true }); fs.mkdirSync(path.join(root, 'Syncing', 'Purchase HUD'));
check('reader: a project folder with nothing readable yet counts as not there (wipes nothing)', S.readProject('Syncing', { ssdgRoot: root }).exists, false);
check('reader: missing project folder', S.readProject('Nope', { ssdgRoot: root }).exists, false);
check('reader: missing root', S.readProject(P, { ssdgRoot: path.join(root, 'not-here') }).exists, false);
check('reader: no root at all', S.readProject(P, {}).exists, false);
check('reader: root from driveRoot', S.rootOf({ driveRoot: 'G:/Shared drives' }),
  path.join('G:/Shared drives', 'South Street Development Docs', '1. Projects'));

fs.rmSync(root, { recursive: true, force: true });

if (failures.length) {
  console.log('FAIL ' + failures.length + ' of ' + (pass + failures.length));
  failures.forEach(f => console.log('  ✗ ' + f));
  process.exit(1);
}
console.log('ok ' + pass + ' checks (test-dev-ssdg)');
