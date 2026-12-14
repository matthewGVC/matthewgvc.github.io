/* ============================================================
   Tests for scripts/floorplan/plan.js — the plan description and its validator.
   Plain Node:  node scripts/test-floorplan-plan.js
   ============================================================ */
'use strict';

const { validate } = require('./floorplan/plan.js');
const studio = require('./floorplan/fixtures/studio.json');

let pass = 0;
const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}
const clone = (o) => JSON.parse(JSON.stringify(o));
const has = (r, msg) => r.errors.includes(msg);

check('fixture is valid', validate(studio).errors, []);
check('the skill\'s worked example (555 W59 PHC) is valid', validate(require('./floorplan/fixtures/555-w59-phc.json')), { errors: [], warnings: [] });
check('fixture has no warnings but its missing north (every branded sheet carries the compass)', [validate({ ...clone(studio), north: 0 }).warnings, validate(studio).warnings.length, /no north/.test(validate(studio).warnings[0])], [[], 1, true]);

check('schema must be 1', has(validate({ ...clone(studio), schema: 2 }), 'schema must be 1'), true);

let p = clone(studio); p.levels[0].fixtures[0].type = 'piano';
check('unknown fixture type', has(validate(p), 'level 1 fixture 1: unknown type "piano"'), true);

p = clone(studio); p.levels[0].openings[0].wall = 99;
check('opening points at a missing wall', has(validate(p), 'level 1 opening 1: no wall 99'), true);

p = clone(studio); p.levels[0].rooms[0].name = 'Living room';
check('room name must be capitals', has(validate(p), 'level 1 room "Living room": name must be in capitals'), true);

p = clone(studio); p.levels[0].rooms[0].size = '12 by 20';
check('size format', has(validate(p), 'level 1 room "LIVING ROOM": size must look like 12\'0" x 20\'3" (or 13\' x 24\', as printed)'), true);
p = clone(studio); p.levels[0].rooms[0].size = '12\' x 19\'6"';
check('a size printed in feet alone on a side is fine', validate(p).errors, []);
p = clone(studio); p.levels[0].rooms[0].size = null;
check('null size is fine', validate(p).errors, []);

p = clone(studio); p.north = 0;
p.levels[0].rooms = [{ name: 'PRIMARY BEDROOM / LIBRARY', size: null, at: [20, 20], rot: 0, box: [0, 0, 40, 40] }];
let r = validate(p);
check('label wider than its room warns', [r.warnings.length, r.errors], [1, []]);

p = clone(studio); p.levels.push(clone(p.levels[0])); p.levels[0].name = 'LOWER LEVEL';
check('multi-level needs names', has(validate(p), 'level 2: a plan with several levels needs every level named'), true);

/* curves, glass, lines */
const arcPlan = (wall, opening) => { const q = clone(studio); q.levels[0].walls[0] = Object.assign({}, q.levels[0].walls[0], wall); if (opening) q.levels[0].openings = [opening]; return validate(q); };
check('a curved wall is valid', arcPlan({ via: [120, -30] }).errors, []);
check('via on the line is refused', has(arcPlan({ via: [120, 0] }), 'level 1 wall 1: via must be [x, y], off the line from a to b'), true);
check('a door on a curved wall is refused', has(arcPlan({ via: [120, -30] }, { wall: 0, from: 0.2, to: 0.4, type: 'door', hinge: 'from', side: 'left' }), 'level 1 opening 1: only a window or an opening can sit on a curved wall'), true);
check('a window on a curved wall is fine', arcPlan({ via: [120, -30] }, { wall: 0, from: 0, to: 1, type: 'window' }).errors, []);
check('glass is a wall type', arcPlan({ type: 'glass' }).errors, []);
let lp = clone(studio); lp.levels[0].lines = [{ pts: [[0, 0]] }];
check('a line needs two points', has(validate(lp), 'level 1 line 1: pts needs at least 2 [x, y] points'), true);
lp = clone(studio); lp.levels[0].fixtures[0].bowls = 3;
check('bowls is 1 or 2', has(validate(lp), 'level 1 fixture 1: bowls must be 1 or 2'), true);

/* furniture, ranges, swatches */
lp = clone(studio); lp.levels[0].fixtures[0] = { type: 'range', at: [0, 0], w: 10, h: 10, burners: 5 };
check('burners is 4 or 6', has(validate(lp), 'level 1 fixture 1: burners must be 4 or 6'), true);
lp = clone(studio); lp.levels[0].fixtures.push({ type: 'dining-table', at: [0, 0], w: 10, h: 10, seats: 6, shape: 'round' }, { type: 'bed', at: [0, 0], w: 10, h: 10 });
check('furniture is valid', validate(lp).errors, []);
lp = clone(studio); lp.levels[0].areas = [{ type: 'floor', pattern: 'marble', poly: [[0, 0], [1, 0], [1, 1]] }];
check('an unknown pattern is refused', has(validate(lp), 'level 1 area 1: unknown pattern "marble"'), true);
lp = clone(studio); lp.levels[0].areas = [{ type: 'stair', break: 2, poly: [[0, 0], [1, 0], [1, 1]] }];
check('break is true or between 0 and 1', has(validate(lp), 'level 1 area 1: break must be true or a number between 0 and 1'), true);
lp = clone(studio); lp.levels[0].rooms[0].backing = true;
{
  const { draw } = require('./floorplan/draw.js');
  const svg = (p) => { const d = draw(p, 0); return typeof d === 'string' ? d : d.svg || d.unbranded; };
  const label = (p) => svg(p).split('data-label="' + p.levels[0].rooms[0].name + '"')[1].split('</g>')[0];
  check('a room with backing draws a white box behind its label, and only then', [validate(lp).errors, /<rect fill="#ffffff"/.test(label(lp)), /<rect/.test(label(studio))], [[], true, false]);
  const small = (p) => svg(p).split('data-label="CL" data-small="1"')[1].split('</g>')[0];
  const sl = clone(studio); sl.levels[0].labels = [{ text: 'CL', at: [50, 50] }];
  const sb = clone(sl); sb.levels[0].labels[0].backing = true;
  check('a small label with backing draws a white box behind it, and only then', [validate(sb).errors, /<rect fill="#ffffff"/.test(small(sb)), /<rect/.test(small(sl))], [[], true, false]);
}
lp = clone(studio); lp.levels[0].rooms[0].name = 'PRIMARY CLOSET';
check('a closet is CL, never CLOSET (Matt, 10-27)', validate(lp).warnings.some((w) => /write CL, never CLOSET/.test(w)), true);
lp = clone(studio); lp.levels[0].fixtures.push({ type: 'chair', at: [50, 50], w: 20, h: 10, rot: 0 });
check('a single chair (a stool at an island) is a fixture', validate(lp).errors, []);
{
  const { draw } = require('./floorplan/draw.js');
  const door = (glazed) => { const q = clone(studio); q.levels[0].openings[0] = Object.assign({ wall: 4, from: 0.6, to: 0.9, type: 'double-door', hinge: 'from', side: 'left' }, glazed ? { glazed: true } : {}); return draw(q, 0, {}); };
  const panes = (svg) => (svg.match(/stroke-width="0.3" d="M[^"]*"/g) || []).length;
  check('a glazed French door draws a pane in each leaf, over a plain one', panes(door(true)) - panes(door(false)), 2);
}
{
  const { levelPoints } = require('./floorplan/plan.js');
  const q = clone(studio); q.levels[0].lines = [{ pts: [[-500, -400], [-450, -400]] }];
  const ys = (l) => Math.min(...levelPoints(l).map((p) => p[1]));
  check('lines past the walls count in the size of the floor (the 806 Riverview trellis ran into the header)', ys(q.levels[0]), -400);
}

/* compassAt / compassLevel, and a small label's rot and box (its fit checked turned as it is drawn) */
p = clone(studio); p.north = 0; p.compassAt = [10, 10];
check('compassAt [x, y] is valid', validate(p).errors, []);
p.compassAt = [10]; check('compassAt must be a point', has(validate(p), 'compassAt must be [x, y]'), true);
p = clone(studio); p.compassLevel = 3; check('compassLevel must name a level', has(validate(p), 'compassLevel must be the index of a level'), true);
{
  const lab = (o) => { const q = clone(studio); q.north = 0; q.levels[0].labels = [Object.assign({ text: 'WINE FRIDGE', at: [100, 100] }, o)]; return validate(q); };
  check('a small label takes rot 90 or -90', [lab({ rot: 90 }).errors, lab({ rot: -90 }).errors], [[], []]);
  check('…not any other angle', has(lab({ rot: 45 }), 'level 1 label 1: rot must be 90 or -90 (or left out)'), true);
  check('a label box must be four numbers', has(lab({ box: [0, 0, 1] }), 'level 1 label 1: box must be [x0, y0, x1, y1]'), true);
  /* a tall narrow box: too narrow for the words level, long enough for them upright */
  const { fitScale } = require('./floorplan/plan.js'), STYLE = require('./floorplan/style.js');
  const q = clone(studio); const k = fitScale(q.levels[0], STYLE.BOX_UNBRANDED);
  const box = [100, 100, 100 + 20 / k, 100 + 120 / k];   // 20 pt wide, 120 pt tall on the sheet
  const fits = (o) => !lab(Object.assign({ box }, o)).warnings.some((w) => /label is wider than its box/.test(w));
  check('the fit is checked on the label as turned: level it is warned, upright it fits', [fits({}), fits({ rot: 90 }), fits({ rot: -90 })], [false, true, true]);
}

/* the standard appliance labels (Jonathan's notes on 200 E57 8K v3, 12-11) */
{
  const withLabel = (text) => { const q = clone(studio); q.north = 0; q.levels[0].labels = [{ text, at: [100, 100] }]; return validate(q).warnings; };
  check('a refrigerator labelled FR warns: it is REF, never FR', withLabel('FR').some((w) => /a refrigerator is REF, never FR/.test(w)), true);
  check('a WINE FRIDGE label warns: it is WF on its own box', withLabel('WINE FRIDGE').some((w) => /a wine fridge is WF/.test(w)), true);
  check('REF, WF and W/D raise no warning', ['REF', 'WF', 'W/D'].map((t) => withLabel(t)), [[], [], []]);
  const asRoom = clone(studio); asRoom.north = 0; asRoom.levels[0].rooms[0].name = 'WINE FRIDGE';
  check('…and an appliance named as a room warns', validate(asRoom).warnings.some((w) => /an appliance is not a room/.test(w)), true);
}

if (failures.length) {
  console.log(failures.join('\n'));
  console.log(pass + ' passed, ' + failures.length + ' FAILED');
  process.exit(1);
}
console.log(pass + ' passed');
