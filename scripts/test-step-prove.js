/* ============================================================
   The proof of ticking a finished step, on the test listing (helper/step-prove.js; 0070).
     node scripts/test-step-prove.js
   Asana is a made-up stand-in: nothing leaves this PC. The proof itself is run by a person, never by this test.
   ============================================================ */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const SP = require('../helper/step-prove.js'), { TASK: T, PROJECT: P, NAME } = require('../helper/prep-prove.js');
let pass = 0, fail = 0;
const check = (name, got, want) => { const g = JSON.stringify(got), w = JSON.stringify(want); if (g === w) pass++; else { fail++; console.log('  FAIL ' + name + '\n      expected ' + w + '\n      got      ' + g); } };
const copy = x => JSON.parse(JSON.stringify(x)), NOW = new Date('2026-12-28T18:00:00Z'), ME = 'me1', dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-step-'));
let runs = 0;

/* a made-up Asana: the test task with steps { gid, name, who, followers, kids, completed }. after(st, nth write) lets a rule answer; by: who Asana says ticked it */
function asana(o) {
  o = o || {};
  const st = { section: 's1', followers: ['me1', 'u9'], comments: 0, steps: (o.steps || [{ gid: '11', name: 'Order photos', who: 'u2' }, { gid: '12', name: 'Matt own step', who: ME }]).map(s => Object.assign({ followers: [], kids: 0, completed: false, at: null }, s)) }, writes = [];
  const step = s => ({ gid: s.gid, name: s.name, completed: s.completed, completed_at: s.at, completed_by: s.completed ? { gid: o.by || ME } : null, resource_subtype: s.kind || 'default_task', num_subtasks: s.kids, parent: { gid: T }, memberships: [],
    assignee: s.who ? { gid: s.who, name: s.who } : null, followers: s.followers.map(g => ({ gid: g })), dependents: (s.waits || []).map(g => ({ gid: g })), due_on: null });
  const task = () => ({ gid: T, name: o.name || NAME, completed: false, due_on: null, assignee: null, followers: st.followers.map(g => ({ gid: g, name: g })), custom_fields: [],
    memberships: [{ project: { gid: P, name: 'Listings' }, section: { gid: st.section, name: st.section } }] });
  const call = async (method, p, body) => {
    const b = p.split('?')[0], s = st.steps.find(x => b === '/tasks/' + x.gid);
    if (method === 'GET') {
      if (o.down) throw new Error('down');
      if (b === '/tasks/' + T) return task();
      if (b === '/tasks/' + T + '/subtasks') return copy(st.steps.map(step));
      if (b === '/tasks/' + T + '/stories') return Array.from({ length: st.comments }, (x, i) => ({ gid: 'c' + i, type: 'comment', resource_subtype: 'comment_added' }));
      if (b === '/users/me') return { gid: ME };
      if (s) return copy(step(s));
    }
    if (method !== 'PUT' || !s) throw new Error('not a call the proof may make: ' + method + ' ' + p);
    writes.push([s.gid, body.data]);
    if (o.refuse === writes.length) throw Object.assign(new Error('Asana answered 403'), { status: 403 });
    s.completed = body.data.completed; s.at = s.completed ? NOW.toISOString() : null;
    if (o.after) o.after(st, writes.length);
    return copy(step(s));
  };
  return { st, writes, call };
}
const go = async (a, extra) => { const said = [], naps = []; let r = null, err = null;
  try { r = await SP.prove(Object.assign({ call: a.call, helperUp: async () => false, countFile: path.join(dir, ++runs + '.json'), say: s => said.push(s), sleep: async ms => { naps.push(ms / 1000); }, now: () => NOW }, extra)); } catch (e) { err = e.message; }
  return { r, err, naps, out: said.join('\n') }; };
const ON = ['12', { completed: true }], OFF = ['12', { completed: false }];

(async () => {
  let a, x;
  for (const k of ['task', 'taskGid', 'step', 'project']) { a = asana(); x = await go(a, { [k]: '5' }); check('can\'t be pointed elsewhere: ' + k, [/test listing only/.test(x.err), a.writes.length], [true, 0]); }
  check('the command line takes nothing', await SP.main(['12'], {}).then(() => 'ran', e => /takes nothing else/.test(e.message)), true);
  a = asana(); x = await go(a, { helperUp: async () => true }); check('refuses while the desktop app runs', [/desktop app is running/.test(x.err), a.writes.length], [true, 0]);

  a = asana(); x = await go(a);
  check('a clean run: Matt\'s own step, ticked and unticked, nobody else\'s touched', [x.err, x.r && x.r.ok, x.r && x.r.found, a.writes, a.st.steps.map(s => s.completed)], [null, true, [], [ON, OFF], [false, false]]);
  check('looks at 5, 15, 30 and 60 seconds after each', x.naps, [5, 10, 15, 30, 5, 10, 15, 30]);

  const S = o => ({ steps: [Object.assign({ gid: '12', name: 'A step', who: ME }, o)] });
  for (const [name, o] of [['another person\'s', S({ who: 'u2' })], ['one somebody else follows', S({ followers: [ME, 'u3'] })], ['one another step waits on', S({ waits: ['31'] })], ['one with steps under it', S({ kids: 2 })], ['one done already', S({ completed: true })], ['an approval', S({ kind: 'approval' })], ['a task with another name', { name: '2 Other St' }], ['no answer from Asana', { down: true }]]) {
    a = asana(o); x = await go(a); check('writes nothing: ' + name, [x.r && x.r.ok, x.r && x.r.stop, a.writes.length, /Nothing was written/.test(x.out)], [false, 'step 1', 0, true]); }
  a = asana(S({ who: null, followers: [] })); x = await go(a); check('a step that is nobody\'s will do', [x.r && x.r.ok, a.writes.length], [true, 2]);

  const stops = async (name, o, stop, n, re) => { a = asana(o); x = await go(a); check('stops: ' + name, [x.err, x.r && x.r.ok, x.r && x.r.stop, a.writes.length, re.test(x.out), /must not be switched on/.test(x.out)], [null, false, stop, n, true, true]); };
  await stops('Asana refuses the tick', { refuse: 1 }, 'step 2', 1, /did not go through/);
  await stops('somebody else is said to have ticked it', { by: 'u7' }, 'step 2', 1, /somebody else ticked it/);
  await stops('the tick moves the task', { after: st => { st.section = 's2'; } }, 'step 2', 1, /project or section/);
  await stops('the tick brings a step', { after: st => { st.steps.push({ gid: '19', name: 'More', who: 'u2', followers: [], kids: 0, completed: false, at: null }); } }, 'step 2', 1, /A new subtask: More/);
  await stops('the tick adds a follower', { after: st => { st.followers.push('u8'); } }, 'step 2', 1, /A new follower: u8/);
  await stops('the tick gives the step to somebody', { after: st => { st.steps[1].who = 'u2'; } }, 'step 2', 1, /person or followers changed|A subtask changed/);
  await stops('the tick brings a comment', { after: st => { st.comments++; } }, 'step 2', 1, /comment_added/);
  await stops('the untick is refused', { refuse: 2 }, 'step 3', 2, /did not go through/);
  await stops('the untick changes something else', { after: (st, n) => { if (n === 2) st.followers.pop(); } }, 'step 3', 2, /A follower went/);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})();
