/* ============================================================
   The proof of filling in a blank Listing Status, on the test listing (helper/status-prove.js; 0066).
     node scripts/test-status-prove.js
   Asana is a made-up stand-in: nothing leaves this PC. The proof itself is run by a person, never by this test.
   ============================================================ */
'use strict';
const SP = require('../helper/status-prove.js'), AW = require('../helper/asana-write.js'), FX = require('../assets/js/asana-fix.js'), { TASK: T, PROJECT: P, NAME } = require('../helper/prep-prove.js');
let pass = 0, fail = 0;
const check = (name, got, want) => { const g = JSON.stringify(got), w = JSON.stringify(want); if (g === w) pass++; else { fail++; console.log('  FAIL ' + name + '\n      expected ' + w + '\n      got      ' + g); } };
const copy = x => JSON.parse(JSON.stringify(x)), NOW = new Date('2026-12-28T17:00:00Z'), ME = { gid: 'me1', resource_type: 'user' };
const SECS = [['s1', '🛠️ In Prep to List'], ['s2', '🟢  Active'], ['s3', '🪦 Graveyard']], bare = n => n.replace(/^\S+\s+/, '');

/* a made-up Asana with the one task. o: { name, completed, noMember, section, status, noDate, fold (a second change of the status takes the first one's story
   away), after(st, nth write), fail: { nth write: 'throw' | status }, lands: [nth], failReads: [nth] } */
function asana(o) {
  o = o || {};
  const st = { section: o.section || 's1', status: o.status === undefined ? 'In Prep to List' : o.status, date: o.noDate ? null : '2026-12-22', followers: [{ gid: 'u1', name: 'Owner Person' }], subtasks: [{ gid: 'k1', name: 'Old step', completed: false, assignee: null, due_on: null }],
    stories: [{ gid: 'z1', type: 'comment', resource_subtype: 'comment_added', created_by: { gid: 'u2', resource_type: 'user' } }] };
  const writes = []; let reads = 0, next = 2, last = null;
  const nameOf = s => SECS.find(x => x[0] === s)[1];
  const story = (kind, field, by) => { const s = Object.assign({ gid: 'z' + next++, type: 'system', resource_subtype: kind, created_by: by || ME }, field ? { custom_field: { name: field }, text: field + next } : {}); st.stories.push(s); return s.gid; };
  const setStatus = v => { st.status = v; if (o.fold && last) st.stories = st.stories.filter(s => s.gid !== last); last = story('enum_custom_field_changed', 'Listing Status'); };
  const task = () => ({ gid: T, name: o.name || NAME, completed: !!o.completed, due_on: null, assignee: null, followers: copy(st.followers), memberships: o.noMember ? [] : [{ project: { gid: P, name: 'Listings' }, section: { gid: st.section, name: nameOf(st.section) } }],
    custom_fields: [{ gid: 'cfS', name: 'Listing Status', resource_subtype: 'enum', enum_value: st.status ? { gid: 'x', name: st.status } : null, display_value: st.status, enum_options: SECS.map((s, i) => ({ gid: 'o' + (i + 1), name: bare(s[1]), enabled: true })) },
      { gid: 'cfX', name: FX.asanaField('exclusiveOn'), resource_subtype: 'date', date_value: st.date ? { date: st.date } : null }] });
  const call = async (method, p, body) => {
    const b = p.split('?')[0];
    if (method === 'GET') {
      if (b === '/tasks/' + T) { if (/followers/.test(p) && (o.failReads || []).includes(++reads)) throw new Error('down'); return task(); }
      if (b === '/tasks/' + T + '/subtasks') return copy(st.subtasks);
      if (b === '/tasks/' + T + '/stories') return copy(st.stories);
      if (b === '/users/me') return { gid: 'me1' };
      if (b === '/projects/' + P + '/sections') return SECS.map(s => ({ gid: s[0], name: s[1] }));
    }
    const add = /^\/sections\/([^/]+)\/addTask$/.exec(b);
    if (!(method === 'POST' && add) && !(method === 'PUT' && b === '/tasks/' + T)) throw new Error('not a call the proof may make: ' + method + ' ' + p);
    writes.push(add ? 'move ' + bare(nameOf(add[1])) : body.data.custom_fields); const n = writes.length, bad = (o.fail || {})[n];
    if (!bad || (o.lands || []).includes(n)) {
      if (add) { st.section = add[1]; story('section_changed'); setStatus(bare(nameOf(add[1]))); }
      else { const v = body.data.custom_fields.cfS; setStatus(v === null ? null : bare(SECS[+v.slice(1) - 1][1])); }
      if (o.after) o.after(st, n);
    }
    if (bad) throw bad === 'throw' ? new Error('down') : Object.assign(new Error('Asana answered ' + bad), { status: bad });
    return add ? {} : task();
  };
  return { st, writes, call };
}
const go = async (a, extra) => { const said = [], naps = []; let r = null, err = null;
  try { r = await SP.prove(Object.assign({ call: a.call, helperUp: async () => false, say: s => said.push(s), sleep: async ms => { naps.push(ms / 1000); }, now: () => NOW }, extra)); } catch (e) { err = e.message; }
  return { r, err, naps, out: said.join('\n') }; };
const OUT = 'move Graveyard', HOME = 'move In Prep to List', CLEAR = { cfS: null }, FILL = { cfS: 'o3' };

(async () => {
  let a, x;
  for (const k of ['task', 'taskGid', 'project', 'projectGid']) { a = asana(); x = await go(a, { [k]: '5' }); check('can\'t be pointed at another task: ' + k, [/test listing only/.test(x.err), a.writes.length], [true, 0]); }
  check('the command line takes nothing', await SP.main(['12'], {}).then(() => 'ran', e => /takes nothing else/.test(e.message)), true);
  a = asana(); x = await go(a, { helperUp: async () => true }); check('refuses while the desktop app runs', [/desktop app is running/.test(x.err), a.writes.length], [true, 0]);
  for (const [name, o, re] of [['another name', { name: '2 Other St' }, /not the test listing/], ['a name that only starts the same', { name: '1 Test St - 1AB' }, /not the test listing/], ['complete', { completed: true }, /complete/], ['not in the project', { noMember: true }, /not in the NYC/],
    ['in Active', { section: 's2' }, /starts from In Prep/], ['no status', { status: null }, /no Listing Status/], ['a blank Exclusive Date', { noDate: true }, /second checklist/]]) {
    a = asana(o); x = await go(a); check('refuses: ' + name, [re.test(x.err), /Nothing was done\.$/.test(x.err), a.writes.length], [true, true, 0]); }

  for (const fold of [false, true]) { a = asana({ fold }); x = await go(a);
    check('a clean run: four writes in order, back where it began' + (fold ? ', Asana folding its own stories' : ''), [x.err, x.r && x.r.ok, x.r && x.r.found, a.writes, a.st.section, a.st.status], [null, true, [], [OUT, CLEAR, FILL, HOME], 's1', 'In Prep to List']); }
  check('looks at 5, 15, 30 and 60 seconds after each', x.naps, [5, 10, 15, 30, 5, 10, 15, 30, 5, 10, 15, 30, 5, 10, 15, 30]);

  const sub = st => st.subtasks.push({ gid: 'k9', name: 'Order photos', completed: false, assignee: { gid: 'u2', name: 'Pat' }, due_on: null });
  const stops = async (name, o, stop, n, re) => { a = asana(o); x = await go(a); check('stops: ' + name, [x.err, x.r && x.r.ok, x.r && x.r.stop, a.writes.length, re.test(x.out), x.out.includes(SP.STOPS[stop])], [null, false, stop, n, true, true]); };
  await stops('the first read fails twice', { failReads: [1, 2] }, 'step 1', 0, /first read/);
  await stops('the first move refused', { fail: { 1: 400 } }, 'step 2', 1, /did not go through/);
  await stops('a subtask after the first move', { after: (st, n) => { if (n === 1) sub(st); } }, 'step 2', 1, /A new subtask: Order photos \(Pat\)/);
  await stops('clearing the status moves the task', { after: (st, n) => { if (n === 2) st.section = 's1'; } }, 'step 3', 2, /The section is/);
  await stops('clearing gives no clear answer', { fail: { 2: 'throw' }, lands: [2] }, 'step 3', 2, /no clear answer[\s\S]*Asana now shows it in 🪦 Graveyard, status \(none\), 1 subtask/);
  await stops('the fill builds a checklist', { after: (st, n) => { if (n === 3) sub(st); } }, 'step 4', 3, /must not go live/);
  await stops('the fill adds a follower', { after: (st, n) => { if (n === 3) st.followers.push({ gid: 'u5', name: 'Sam' }); } }, 'step 4', 3, /A new follower: Sam/);
  await stops('the fill moves the task', { after: (st, n) => { if (n === 3) st.section = 's2'; } }, 'step 4', 3, /The section is/);
  await stops('the fill brings a comment', { after: (st, n) => { if (n === 3) st.stories.push({ gid: 'c1', type: 'comment', resource_subtype: 'comment_added', created_by: { gid: 'u2', resource_type: 'user' } }); } }, 'step 4', 3, /comment_added/);
  await stops('the fill does not hold', { after: (st, n) => { if (n === 3) st.status = null; } }, 'step 4', 3, /The status is \(none\)/);
  await stops('the date goes blank before the way back', { after: (st, n) => { if (n === 3) st.date = null; } }, 'step 4', 3, /Exclusive/);
  await stops('a subtask after the way back', { after: (st, n) => { if (n === 4) sub(st); } }, 'step 5', 4, /Order photos/);

  /* the writer it uses knows one task and one section */
  const tried = async (o, fill) => { a = asana(o); return [await AW.proofStatus(a.call, fill).then(() => 'wrote', e => e.message), a.writes]; };
  check('proofStatus: only in the Graveyard, only the test listing, only from what the step expects', [await tried({}, false), await tried({ section: 's3', name: '2 Other St' }, false), await tried({ section: 's3', status: null }, false), await tried({ section: 's3' }, true)],
    [['The test listing is not in the Graveyard section', []], ['The test listing is not in the Graveyard section', []], ['The test listing\'s status is not as this step expects', []], ['The test listing\'s status is not as this step expects', []]]);
  check('proofStatus sends what the button\'s own write sends: the field\'s one choice', await tried({ section: 's3', status: null }, true), ['wrote', [FILL]]);
  console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})();
