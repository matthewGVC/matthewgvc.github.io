/* the agreement check (helper/backfill/check.js) and `backfill.js check`; made-up deals only */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const { agreement } = require('../helper/backfill/check.js');
const B = require('../helper/backfill.js');
let pass = 0, fail = 0;
function check(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  ok ? pass++ : (fail++, console.log('FAIL ' + name + '\n  expected ' + JSON.stringify(want) + '\n  got      ' + JSON.stringify(got)));
}
const NY = 'GVC - New York/Building Information';
const deal = (id, label, folder, extra) => Object.assign({ id, stage: 'Live', asana_gid: 'g-' + id, market: 'NYC', label, drive_folder: folder }, extra || {});
const task = (id, name) => ({ gid: 'g-' + id, name, fields: {} });

/* three made-up deals: one agrees, one has a folder named the old way, one's Asana name differs */
const props = [
  deal('a', '400 E59 - 3H', NY + '/400 E59/3H'),
  deal('b', '12 Elm Rd - 2A', NY + '/12 Elm Rd - 2A'),
  deal('c', '9 Oak St - 1B', NY + '/9 Oak St/1B')
];
const tasks = [task('a', '400 E59 - 3H'), task('b', '12 Elm Rd - 2A'), task('c', '9 Oak Street - 1B')];
check('three deals: only the two that differ are listed', agreement({ props, tasks, devs: [], priorLogs: [] }), [
  { propertyId: 'b', what: 'Folder', have: NY + '/12 Elm Rd - 2A', want: NY + '/12 Elm Rd/2A' },
  { propertyId: 'c', what: 'Asana name', have: '9 Oak Street - 1B', want: '9 Oak St - 1B' }
]);

check('a case-only difference in the folder agrees', agreement({ props: [deal('i', '400 E59 - 3H', NY + '/400 e59/3h')], tasks: [task('i', '400 E59 - 3H')] }), []);

/* a year folder: the place is compared, not the year folder; a combined unit compares as 18 19E */
check('a deal under 2026 Sale agrees when its place does', agreement({ props: [deal('d', '565 WEA - 10E', NY + '/565 WEA/10E/2026 Sale')], tasks: [task('d', '565 WEA - 10E')] }), []);
check('a deal in its own year folder agrees when its place does, in any market (D166)', agreement({ props: [
  deal('y1', '565 WEA - 10E', NY + '/565 WEA/10E/2026 listing'), deal('y2', '565 WEA - 10E', NY + '/565 WEA/10E/2026 rental 2', { kind: 'rental' }),
  deal('y3', '84 Diane Dr', 'GVC - New Jersey/Rentals/84 Diane Dr/2026 rental', { market: 'NJ', kind: 'rental' }), deal('y4', '9 Palm Way', 'GVC - Florida/Resale/9 Palm Way/2026 listing', { market: 'FL' })],
  tasks: [task('y1', '565 WEA - 10E'), task('y2', '565 WEA - 10E (Rental)'), task('y3', '84 Diane Dr (Rental)'), task('y4', '9 Palm Way')] }), []);
check('18/19E is 18 19E', agreement({ props: [deal('e', '401 E89 - 18/19E', NY + '/401 E89/18 19E')], tasks: [task('e', '401 E89 - 18/19E')] }), []);
check('a rental Asana name and label agree without (Rental)', agreement({ props: [deal('f', '84 Diane Dr', 'GVC - New Jersey/Rentals/84 Diane Dr', { market: 'NJ', kind: 'rental' })], tasks: [task('f', '84 Diane Dr (Rental)')] }), []);
check('an NJ resale wants its town folder', agreement({ props: [deal('g', '12 Elm Rd', 'GVC - New Jersey/1. Residential Sales/1. Resale/Colts Neck/12 Elm Rd', { market: 'NJ' })],
  tasks: [{ gid: 'g-g', name: '12 Elm Rd', fields: { '📍 City/Hood': 'colts neck' } }] }), []);

/* a town folder the run settled on agrees though City/Hood names the town otherwise (12-02: Wall Township for Wall) */
{
  const NJR = 'GVC - New Jersey/1. Residential Sales/1. Resale';
  const wall = [deal('w', '40 Chapel Ln', NJR + '/Wall Township/40 Chapel Ln', { market: 'NJ' })];
  const wt = [{ gid: 'g-w', name: '40 Chapel Ln', fields: { '📍 City/Hood': 'Wall' } }];
  check('no run: Wall Township is Wall\'s folder, and another town\'s is not', [agreement({ props: wall, tasks: wt, priorLogs: [] }).length, agreement({ props: wall, tasks: [{ gid: 'g-w', name: '40 Chapel Ln', fields: { '📍 City/Hood': 'Brielle' } }], priorLogs: [] }).map(r => r.want)], [0, [NJR + '/Brielle/40 Chapel Ln']]);
  const chat = f => agreement({ props: [deal('w', '40 Chapel Ln', NJR + '/' + f + '/40 Chapel Ln', { market: 'NJ' })], tasks: [{ gid: 'g-w', name: '40 Chapel Ln', fields: { '📍 City/Hood': 'Chatham' } }], priorLogs: [] }).length;
  check('Chatham and Chatham Township are two towns', [chat('Chatham Township'), chat('Chatham Borough'), chat('Chatham')], [1, 1, 0]);
  const far = [{ gid: 'g-w', name: '40 Chapel Ln', fields: { '📍 City/Hood': 'Brielle' } }];   // a town whose name differs, so only the run settles it
  const ran = [{ at: '2026-12-02T10:00:00Z', row: 'P:w', op: 'rename', state: 'done', from: NJR + '/Wall Township/40 Chapel Lane', to: NJR + '/Wall Township/40 Chapel Ln' },
    { at: '2026-12-02T10:00:01Z', row: 'P:w', op: 'row-end', state: 'done' }];
  check('a done run row put it there: it agrees', agreement({ props: wall, tasks: far, priorLogs: ran }), []);
  const inside = [{ at: '2026-12-02T10:00:00Z', row: 'P:w', op: 'rename', state: 'done', from: NJR + '/Wall Township/40 Chapel Ln/Floor Plans', to: NJR + '/Wall Township/40 Chapel Ln/Floorplan' },
    { at: '2026-12-02T10:00:01Z', row: 'P:w', op: 'row-end', state: 'done' }];
  check('a done rename inside it settles the town too', agreement({ props: wall, tasks: far, priorLogs: inside }), []);
  const undone = ran.concat([{ at: '2026-12-02T11:00:00Z', row: 'P:w', op: 'row-end', state: 'undone' }]);
  check('an undone row settles nothing', agreement({ props: wall, tasks: far, priorLogs: undone }).length, 1);
}

/* a house of a build, a single-house build, a development's unit */
const devs = [{ id: 'dm', drive_folder: 'GVC - New Jersey/New Development/Test Farms', house_listing_id: null },
  { id: 'ds', drive_folder: 'GVC - New Jersey/New Development/610 Test Ave', house_listing_id: 'h1' },
  { id: 'du', drive_folder: 'GVC - Florida/New Development/3 - Sample Tower', house_listing_id: null }];
check('a multi-house build wants House N; a single-house build wants the development folder; a unit has no folder', agreement({
  props: [deal('h2', '315 Test Ave (House 2)', 'GVC - New Jersey/New Development/Test Farms', { market: 'NJ', dev_project_id: 'dm' }),
    deal('h1', '610 Test Ave', 'GVC - New Jersey/New Development/610 Test Ave', { market: 'NJ', dev_project_id: 'ds' }),
    deal('u1', '1 Sample Way - 801', 'GVC - Florida/New Development/3 - Sample Tower', { market: 'FL', dev_project_id: 'du' })],
  tasks: [task('h2', '315 Test Ave (House 2)'), task('h1', '610 Test Ave'), task('u1', '1 Sample Way - 801')], devs }),
  [{ propertyId: 'h2', what: 'Folder', have: 'GVC - New Jersey/New Development/Test Farms', want: 'GVC - New Jersey/New Development/Test Farms/House 2' }]);

/* the old names inside, from the nightly scan */
check('scan.folderRule.renames: a line for each folder', agreement({ props: [deal('a', '400 E59 - 3H', NY + '/400 E59/3H', { scan: { folderRule: { want: NY + '/400 E59/3H', renames: [{ from: 'Floorplans', to: 'Floorplan' }, { from: 'Photos/Edited', to: 'Photos/2 Edits' }] } } })],
  tasks: [task('a', '400 E59 - 3H')] }).map(r => [r.what, r.have, r.want]), [['Folder inside', 'Floorplans', 'Floorplan'], ['Folder inside', 'Photos/Edited', 'Photos/2 Edits']]);

/* not a deal with a stage and a task, or our own purchase */
check('no stage, no task and a purchase are left out', agreement({ props: [deal('x', 'a', 'b', { stage: null }), deal('y', 'a', 'b', { asana_gid: null }), deal('z', 'a', 'b', { side: 'buy' })], tasks: [] }), []);

/* a deal under a child the run kept is listed kept; a later undo clears it */
const lines = [
  { at: '2026-11-20T10:00:00Z', row: 'P:1', op: 'kept', state: 'skipped', from: NY + '/12 Elm Rd - 2A/Marketing', to: NY + '/12 Elm Rd/2A/Marketing', why: 'paperwork' },
  { at: '2026-11-20T10:00:01Z', row: 'P:1', op: 'row-end', state: 'done' }
];
const withKept = agreement({ props, tasks, devs: [], priorLogs: lines });
check('a deal under a kept merge child is kept', withKept.map(r => [r.propertyId, !!r.kept]), [['b', false], ['c', false]]);
const underKept = [deal('k', '12 Elm Rd - 2A', NY + '/12 Elm Rd - 2A/Marketing')];
check('under a kept child: listed with kept: true', agreement({ props: underKept, tasks: [task('k', '12 Elm Rd - 2A')], priorLogs: lines }).map(r => [r.what, r.kept]), [['Folder', true]]);
check('after an undo the kept goes', agreement({ props: underKept, tasks: [task('k', '12 Elm Rd - 2A')], priorLogs: lines.concat([{ at: '2026-11-21T10:00:00Z', row: 'P:1', op: 'row-end', state: 'undone' }]) }).map(r => [r.what, r.kept]),
  [['Folder', undefined]]);

(async () => {
  /* the CLI prints each mismatch, the kept ones apart, and the count; it reads the database only */
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-check-'));
  const db = { select: async t => JSON.parse(JSON.stringify({ properties: props.concat(underKept), dev_projects: [], asana_tasks: tasks.concat([task('k', '12 Elm Rd - 2A')]) }[t])) };
  fs.writeFileSync(path.join(out, 'backfill-log-2026-11-20-100000.jsonl'), lines.map(l => JSON.stringify(l)).join('\n') + '\n');
  const said = [];
  const r = await B.checkCommand({ deps: { db }, out, say: m => said.push(m) });
  check('the CLI: open and kept counts', [r.open.length, r.kept.length], [2, 1]);
  check('the CLI: each mismatch, the kept ones apart, then the count', said, [
    '  b Folder: ' + NY + '/12 Elm Rd - 2A -> ' + NY + '/12 Elm Rd/2A',
    '  c Asana name: 9 Oak Street - 1B -> 9 Oak St - 1B',
    'Kept by the run (a clash or paperwork):',
    '  k Folder: ' + NY + '/12 Elm Rd - 2A/Marketing -> ' + NY + '/12 Elm Rd/2A',
    '2 to fix, 1 kept.'
  ]);
  const clean = [];
  await B.checkCommand({ deps: { db: { select: async t => ({ properties: [props[0]], dev_projects: [], asana_tasks: [tasks[0]] }[t]) } }, out: fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-check-')), say: m => clean.push(m) });
  check('the CLI: 0 when every deal agrees', clean, ['0 to fix.']);
  fs.rmSync(out, { recursive: true, force: true });
  console.log(pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
