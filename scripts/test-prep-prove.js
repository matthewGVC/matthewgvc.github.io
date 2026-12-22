/* ============================================================
   The proof of "We're getting it ready to relist" on the test listing (helper/prep-prove.js; R11b).
     node scripts/test-prep-prove.js
   Asana is a made-up stand-in here: nothing leaves this PC, and the desktop app's home is a folder of this test's own.
   The proof itself is NEVER run by this test or by anything but a person, on Matt's own OK.
   ============================================================ */
const fs = require('fs'), path = require('path'), os = require('os');
const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-prep-prove-'));
process.env.GVC_HELPER_HOME = HOME;
const PP = require('../helper/prep-prove.js');
const AW = require('../helper/asana-write.js');
const FX = require('../assets/js/asana-fix.js');
let pass = 0, fail = 0;
function check(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  ok ? pass++ : fail++;
  if (!ok) console.log('  FAIL ' + name + '\n      expected ' + JSON.stringify(want) + '\n      got      ' + JSON.stringify(got));
}
const T = PP.TASK, P = PP.PROJECT, NOW = new Date('2026-12-23T03:30:00Z'), DAY = '2026-12-22';   // still the 22nd in New York
const copy = x => JSON.parse(JSON.stringify(x));
const PREP = '🛠️ In Prep to List', ACTIVE = '🟢  Active', SECS = [['s1', PREP], ['s2', ACTIVE], ['s3', '🪦 Graveyard']];

/* a made-up Asana with the one task. o: { name, completed, noMember, section, date, noDate, noRule (the status never follows),
   fail: { <nth write>: 'throw' | <status> }, lands: [nth write that lands although it failed], failReads: [nth full read], after(st, nth write) what Asana's rules do } */
function asana(o) {
  o = o || {};
  const st = { name: o.name || PP.NAME, completed: !!o.completed, section: o.section || 's1', followers: [{ gid: 'u1', name: 'Owner Person' }],
    subtasks: [{ gid: 'k1', name: 'Old step', completed: false, assignee: { gid: 'u2', name: 'Pat' }, due_on: null }], stories: [{ gid: 'z1', type: 'comment', resource_subtype: 'comment_added' }],
    status: 'In Prep to List', date: o.date || null };
  const calls = [], writes = [];
  let reads = 0;
  const nameOf = s => SECS.find(x => x[0] === s)[1];
  const task = () => ({ gid: T, name: st.name, completed: st.completed, due_on: null, assignee: { gid: 'u1', name: 'Owner Person' }, followers: copy(st.followers),
    memberships: o.noMember ? [] : [{ project: { gid: P, name: 'Listings' }, section: { gid: st.section, name: nameOf(st.section) } }],
    custom_fields: [{ gid: 'cfS', name: 'Listing Status', resource_subtype: 'enum', enum_value: { gid: 'x', name: st.status }, enum_options: ['In Prep to List', 'Active', 'Graveyard'].map((n, i) => ({ gid: 'o' + i, name: n, enabled: true })) },
      { gid: 'cfL', name: '🗓️ Listing Date', resource_subtype: 'date', date_value: null }].concat(o.noDate ? [] : [{ gid: 'cfX', name: FX.asanaField('exclusiveOn'), resource_subtype: 'date', date_value: st.date ? { date: st.date } : null }]) });
  const story = kind => st.stories.push({ gid: 'z' + (st.stories.length + 1), type: 'system', resource_subtype: kind });
  const call = async (method, p, body) => {
    const bare = p.split('?')[0];
    calls.push(method + ' ' + bare);
    if (method === 'GET' && bare === '/tasks/' + T) { if (/followers/.test(p) && (o.failReads || []).indexOf(++reads) !== -1) throw new Error('Asana couldn\'t be reached'); return task(); }
    if (method === 'GET' && bare === '/tasks/' + T + '/subtasks') return copy(st.subtasks);
    if (method === 'GET' && bare === '/tasks/' + T + '/stories') return copy(st.stories);
    if (method === 'GET' && bare === '/projects/' + P + '/sections') return SECS.map(s => ({ gid: s[0], name: s[1] }));
    const add = /^\/sections\/([^/]+)\/addTask$/.exec(bare), put = method === 'PUT' && bare === '/tasks/' + T;
    if (!(method === 'POST' && add) && !put) throw new Error('not a call the proof may make: ' + method + ' ' + p);
    writes.push(add ? 'move ' + nameOf(add[1]) : body.data.custom_fields); const n = writes.length, bad = (o.fail || {})[n];
    const land = () => {
      if (add) { st.section = add[1]; story('section_changed'); if (!o.noRule) { st.status = nameOf(add[1]).replace(/^\S+\s+/, ''); story('enum_custom_field_changed'); } }
      else { st.date = body.data.custom_fields.cfX.date; story('date_custom_field_changed'); }
      if (o.after) o.after(st, n);
    };
    if (!bad || (o.lands || []).indexOf(n) !== -1) land();
    if (bad) throw bad === 'throw' ? new Error('Asana couldn\'t be reached') : Object.assign(new Error('Asana answered ' + bad), { status: bad });
    return add ? {} : task();
  };
  return { st, calls, writes, call };
}
const home = (stage, fix) => { const d = fs.mkdtempSync(path.join(HOME, 'h-')); if (stage !== undefined) fs.writeFileSync(path.join(d, 'stage-write.json'), stage); if (fix !== undefined) fs.writeFileSync(path.join(d, 'fix-write.json'), fix); return d; };
const go = async (a, extra) => {
  const said = [], naps = [];
  const o = Object.assign({ call: a.call, home: home('{"on":true,"back":true}'), helperUp: async () => false, say: s => said.push(s), sleep: async ms => { naps.push(ms / 1000); }, now: () => NOW }, extra || {});
  let r = null, err = null;
  try { r = await PP.prove(o); } catch (e) { err = e.message; }
  return { r, err, naps, home: o.home, out: said.join('\n') };
};
const MOVE1 = 'move ' + ACTIVE, FILL = { cfX: { date: DAY } }, MOVE2 = 'move ' + PREP;
const step9 = st => st.subtasks.push({ gid: 'k9', name: 'Order photos', completed: false, assignee: { gid: 'u2', name: 'Pat' }, due_on: null });

(async () => {
  let a = asana(), x;
  /* what it refuses, with nothing written */
  for (const k of ['task', 'taskGid', 'project', 'projectGid']) { x = await go(a, { [k]: '5' }); check('refuses to be pointed at another task (' + k + ')', [/test listing only/.test(x.err), a.calls.length], [true, 0]); }
  check('the command line takes nothing', (() => { try { PP.modeOf(['1202']); return 'ran'; } catch (e) { return /takes nothing else/.test(e.message); } })(), true);
  x = await go(a, { helperUp: async () => true }); check('refuses while the desktop app runs', [/desktop app is running/.test(x.err), a.calls.length], [true, 0]);
  for (const j of ['{"on":true,"prep":["NYC"]}', '{"on":true,"prep":[]}', '{"on":false,"prep":true}']) { x = await go(a, { home: home(j) }); check('refuses when the switch file has prep: ' + j, [/already says prep/.test(x.err), a.calls.length], [true, 0]); }
  x = await go(a, { home: home('{"on":true}', '{"on":true,"markets":["NYC"]}') }); check('refuses while changing dates is on', [/Changing dates is switched on/.test(x.err), a.calls.length], [true, 0]);
  for (const [name, o, re] of [['another name', { name: '2 Other St' }, /not the test listing/], ['a name that only starts the same', { name: '1 Test St - 1AB' }, /not the test listing/], ['complete', { completed: true }, /complete/], ['not in the project', { noMember: true }, /not in the NYC Listings/], ['already in Active', { section: 's2' }, /starts from In Prep to List/], ['in the Graveyard', { section: 's3' }, /starts from In Prep to List/]]) {
    a = asana(o); x = await go(a); check('refuses: ' + name + ', nothing written', [re.test(x.err), /Nothing was done\.$/.test(x.err), a.writes.length], [true, true, 0]);
  }

  /* the whole run */
  const real = AW.prepOptions, given = []; AW.prepOptions = (...q) => { given.push(q); return real(...q); };
  a = asana(); x = await go(a); AW.prepOptions = real;
  check('a clean run passes: three writes, in order', [x.err, x.r && x.r.ok, x.r && x.r.stop, x.r && x.r.found, a.writes], [null, true, null, [], [MOVE1, FILL, MOVE2]]);
  check('the looks: to five minutes after each move, to a minute after the date', x.naps, [5, 10, 15, 30, 240, 5, 10, 15, 30, 5, 10, 15, 30, 240]);
  check('steps 3 and 5 take what the desktop app takes', given, [['NYC', 'sale', 'list'], ['NYC', 'sale', 'list']]);
  check('it says the blank date was refused, prints the time of each step, and asks for the inboxes', [x.r.blankProven, /Refused: its Exclusive Date is blank in Asana/.test(x.out), (x.out.match(/ at 2026-12-23 03:30:00 UTC/g) || []).length, /Now the inboxes/.test(x.out), /Nobody is emailed" is not said/.test(x.out)], [true, true, 4, true, true]);
  check('it ends in In Prep to List with the date filled', [a.st.section, a.st.date], ['s1', DAY]);
  check('its day\'s count is a file of its own', fs.readdirSync(x.home).sort(), ['prep-prove-count.json', 'stage-write.json']);
  a = asana({ date: '2026-10-01' }); x = await go(a);
  check('the date filled already: two writes, and it says the stop was not proven', [x.r.ok, x.r.blankProven, a.writes, a.st.date, /NOT proven on the real task/.test(x.out)], [true, false, [MOVE1, MOVE2], '2026-10-01', true]);

  /* each stop: which, how many writes, where it says the task is, what to do */
  const reached = new Set();
  const stop = async (name, o, want, writes, re, extra) => {
    a = asana(o); x = await go(a, extra);
    const row = PP.STOPS[want] || {}; reached.add(x.r && x.r.stop);
    check('stop: ' + name, [x.err, x.r && x.r.ok, x.r && x.r.stop, a.writes.length], [null, false, want, writes]);
    check('   it prints where the task is, its date and what to do, and the rule once something was written', [x.out.indexOf('Where the task should be: ' + row.where + '. Its Exclusive Date: ' + row.date + '. What to do: ' + row.todo + '.') !== -1, x.out.indexOf(PP.RULE) !== -1, x.out.indexOf(PP.PUT_BACK) !== -1, re.test(x.out)],
      [true, writes > 0, /Put it back/.test(row.todo), true]);
    return x;
  };
  await stop('the first read fails twice', { failReads: [1, 2] }, 'step 1', 0, /first read of the task failed/);
  await stop('Asana refuses the first move', { fail: { 1: 400 } }, 'step 2, refused', 1, /did not accept/);
  await stop('no answer to the first move', { fail: { 1: 'throw' } }, 'step 2, no clear answer', 1, /did not go through/);
  await stop('a server error on the first move, which landed', { fail: { 1: 500 }, lands: [1] }, 'step 2, no clear answer', 1, /did not go through/);
  x = await stop('a new subtask after the first move', { after: (st, n) => { if (n === 1) step9(st); } }, 'step 2, a look', 1, /New subtasks: Order photos \(Pat\)\./);
  check('   each new subtask by name and who has it', [x.r.newSubtasks, x.r.found], [[{ name: 'Order photos', assignee: 'Pat' }], ['A new subtask: Order photos (Pat)']]);
  await stop('the status never follows the move', { noRule: true }, 'step 2, a look', 1, /The status is In Prep to List/);
  await stop('a look fails twice', { failReads: [3, 4] }, 'step 2, a look', 1, /failed twice/);
  a = asana({ failReads: [3] }); x = await go(a); check('a look that fails once is read again', x.r.ok, true);
  await stop('no Exclusive Date field on the task', { noDate: true }, 'step 3', 1, /refused with other words: Asana has no Exclusive Date/);
  AW.prepOptions = (...q) => Object.assign(real(...q), { ready: () => {} });
  await stop('the code would have moved it with the date blank', {}, 'step 3', 1, /a write was tried, and was not let through/); AW.prepOptions = real;
  check('   and the task never left Active', a.st.section, 's2');
  await stop('Asana refuses the date', { fail: { 2: 400 } }, 'step 4, refused', 2, /date did not go in/);
  await stop('no answer to the date, and it is not there', { fail: { 2: 'throw' } }, 'step 4, refused', 2, /did not save it/);
  await stop('something else changes with the date', { after: (st, n) => { if (n === 2) step9(st); } }, 'step 4, a look', 2, /New subtasks: Order photos/);
  await stop('Asana refuses the move back', { fail: { 3: 403 } }, 'step 5, refused', 3, /did not go through/);
  await stop('no answer to the move back, and it did not land', { fail: { 3: 'throw' } }, 'step 5, no clear answer', 3, /The section is/);
  a = asana({ fail: { 3: 'throw' }, lands: [3] }); x = await go(a); check('no answer to the move back, but it landed quietly: the looks decide, and it says so', [x.r.ok, x.r.mayHaveLanded, /may have landed/.test(x.out)], [true, true, true]);
  x = await stop('the second checklist comes after all', { after: (st, n) => { if (n === 3) { step9(st); st.followers.push({ gid: 'u7', name: 'New Follower' }); } } }, 'step 6, a look', 3, /New subtasks: Order photos \(Pat\)/);
  check('   the follower too', x.r.found, ['A new follower: New Follower', 'A new subtask: Order photos (Pat)']);
  await stop('a comment after the move back', { after: (st, n) => { if (n === 3) st.stories.push({ gid: 'zz', type: 'comment', resource_subtype: 'comment_added' }); } }, 'step 6, a look', 3, /comment_added/);
  await stop('it appears late: only the five-minute look sees it', { after: (st, n) => { if (n === 3) st.late = true; } }, 'step 6, a look', 3, /At 300 s/, (() => { let slept = 0; return { sleep: async ms => { slept++; if (slept === 14) step9(a.st); } }; })());
  { // the date's answer and the read after it both lost
    a = asana({ fail: { 2: 'throw' }, lands: [2] }); let sent = false; const inner = a.call;
    x = await go(a, { call: async (m, p, b) => { if (m === 'GET' && sent && /tasks/.test(p)) throw new Error('Asana couldn\'t be reached'); if (m === 'PUT') sent = true; return inner(m, p, b); } });
    check('stop: no clear answer about the date: read it first', [x.r.stop, a.writes.length, /Read it, then: Put it back/.test(x.out)], ['step 4, no clear answer', 2, true]); reached.add(x.r.stop); }
  check('every stop in the table was reached here', Object.keys(PP.STOPS).filter(k => !reached.has(k)), []);

  /* the gate: nothing but the step's own write, and never a fourth */
  { const w = AW.writeStage; let seen = null;
    AW.writeStage = async (t, p, target, o) => { const r = await w(t, p, target, o); if (/prep/.test(String(target.section))) { try { await o.call('POST', '/sections/s2/addTask', { data: { task: t } }); } catch (e) { seen = e.message; } } return r; };
    a = asana(); x = await go(a); AW.writeStage = w;
    check('a fourth write is not let through', [a.writes.length, seen], [3, 'The proof does not let that write through']);
    AW.writeStage = async (t, p, target, o) => { await o.call('GET', '/projects/' + P + '/sections?opt_fields=name'); try { await o.call('POST', '/sections/s3/addTask', { data: { task: t } }); } catch (e) { seen = 'blocked'; throw e; } };
    seen = null; a = asana(); x = await go(a); AW.writeStage = w;
    check('a move into another section is not let through', [a.writes.length, seen, x.r.stop], [0, 'blocked', 'step 2, refused']); }

  /* the file itself */
  const code = fs.readFileSync(path.join(__dirname, '..', 'helper', 'prep-prove.js'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  check('no Asana address, verb or path of its own', /app\.asana\.com|asanaCall|'PUT'|'POST'|'DELETE'|\/tasks\/|addTask/.test(code), false);
  check('it never writes a file or the database', /writeFileSync|upsert\(|insert\(/.test(code), false);
  check('nothing it says uses a word of the workspace\'s insides', /\bhelper\b(?!\/)/.test(Object.values(PP.STOPS).map(s => s.where + s.todo).join() + PP.RULE + PP.PUT_BACK), false);
  fs.rmSync(HOME, { recursive: true, force: true });
  console.log(pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
