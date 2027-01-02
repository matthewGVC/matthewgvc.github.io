/* A tick kept on our own copy at once (helper/keep-tick.js), for a development's schedule and a listing's checklist.   node scripts/test-keep-tick.js */
'use strict';
const { keepTick } = require('../helper/keep-tick.js');
let pass = 0, fail = 0;
const check = (name, got, want) => { const g = JSON.stringify(got), w = JSON.stringify(want); if (g === w) pass++; else { fail++; console.log('  FAIL ' + name + '\n      expected ' + w + '\n      got      ' + g); } };
const copy = x => JSON.parse(JSON.stringify(x)), AT = '2027-01-01T03:30:00.000Z';   // the evening before, in New York
const LIST = () => ({ id: 'p1', version: 4, asana: { gid: '900', name: 'A Sample St', checklist: [{ block: 'prep', steps: [{ name: 'Order Photos', done: false, doneOn: null, gid: '1' }, { name: 'Old one', done: false }] }, { block: 'contract', steps: [{ name: 'Order Photos', done: false, doneOn: null, gid: '2', under: 3 }] }] } });
const DEV = () => ({ id: 'd1', version: 2, overview: { kept: 'yes' }, schedule: { tasks: [{ gid: '1', name: 'Roof', completed: false }, { gid: '2', name: 'Stairs', completed: false }] } });
function db(row, o) {
  o = o || {}; const d = { row, puts: 0, said: [], log: m => d.said.push(m) };
  d.select = async () => { if (o.down) throw new Error('no answer'); return row ? [copy(d.row)] : []; };
  d.update = async (t, m, p, x) => { d.puts++; if (o.clash && d.puts <= o.clash) { d.row.version++; const e = new Error('changed'); e.name = 'ConflictError'; throw e; } if (x.version !== d.row.version) throw new Error('wrong version'); d.table = t; Object.assign(d.row, p); };
  return d;
}
const L = (gid, done) => ({ property_id: 'p1', task_gid: gid, value: { done: done !== false } }), D = gid => ({ dev_project_id: 'd1', task_gid: gid, value: { done: true } });
(async () => {
  let d = db(LIST()); const was = copy(d.row.asana);
  check('a listing\'s step: done, on the New York day Asana gives', [await keepTick(d, L('2'), AT, d.log), d.table, d.row.asana.checklist[1].steps[0]], [true, 'properties', { name: 'Order Photos', done: true, doneOn: '2026-12-31', gid: '2', under: 3 }]);
  was.checklist[1].steps[0] = d.row.asana.checklist[1].steps[0]; check('nothing else changes, the step of the same name included', d.row.asana, was);
  check('taken back: open, with no day', [await keepTick(d, L('2', false), AT, d.log), d.row.asana.checklist[1].steps[0].done, d.row.asana.checklist[1].steps[0].doneOn], [true, false, null]);
  check('ticked in Asana already, its day not known: done with none', [await keepTick(d, L('1'), null, d.log), d.row.asana.checklist[0].steps[0].doneOn], [true, null]);
  d = db(LIST()); check('a step we don\'t hold, and no listing: nothing written', [await keepTick(d, L('77'), AT, d.log), await keepTick(db(null), L('1'), AT, d.log), d.puts], [false, false, 0]);
  d = db(LIST(), { clash: 1 }); check('someone saved meanwhile: read again, then kept', [await keepTick(d, L('1'), AT, d.log), d.puts, d.said.length], [true, 2, 0]);
  d = db(LIST(), { clash: 9 }); check('four times over: left for the next read, and said in the log', [await keepTick(d, L('1'), AT, d.log), d.puts, d.said.length], [false, 4, 1]);
  d = db(LIST(), { down: true }); check('the database away: it never throws', [await keepTick(d, L('1'), AT, d.log), d.said.length], [false, 1]);
  d = db(DEV()); check('a development\'s step, and what New Dev and the Overview count from', [await keepTick(d, D('1'), AT, d.log), d.table, d.row.schedule.tasks.map(t => t.completed), d.row.schedule.tasks[0].completedAt, d.row.overview.kept, !!d.row.overview.askedAt], [true, 'dev_projects', [true, false], AT, 'yes', true]);
  console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})().catch(e => { console.log(e.stack); process.exit(1); });
