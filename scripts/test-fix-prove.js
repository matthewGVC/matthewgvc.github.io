/* ============================================================
   The proof of dates, zip and link on the test listing (helper/fix-prove.js; R9, D171).
     node scripts/test-fix-prove.js
   Asana is a made-up stand-in here: nothing leaves this PC, and the desktop app's home is a folder of this test's own.
   The proof itself is NEVER run by this test or by anything but a person, on Matt's own OK.
   ============================================================ */
const fs = require('fs'), path = require('path'), os = require('os');
const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-fix-prove-'));
process.env.GVC_HELPER_HOME = HOME;
const FP = require('../helper/fix-prove.js');
const FX = require('../assets/js/asana-fix.js');
let pass = 0, fail = 0;
function check(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  ok ? pass++ : fail++;
  if (!ok) console.log('  FAIL ' + name + '\n      expected ' + JSON.stringify(want) + '\n      got      ' + JSON.stringify(got));
}
const T = FP.TASK, P = FP.PROJECT, NOW = new Date('2026-12-22T15:00:00Z');
const copy = x => JSON.parse(JSON.stringify(x));
const DATE = { exclusiveOn: '2026-10-01', exclusiveExpiresOn: '2027-04-01', acceptedOfferOn: null, contractOn: null, ccOn: null, closedOn: null };

/* the Zip is a dropdown in Asana: it takes a choice's own number, and only one that is switched on */
const zipBox = z => ({ gid: 'cfZ', name: '📍 Zip Code', resource_subtype: 'enum', enum_value: z ? { gid: 'z' + z, name: z } : null, display_value: z, enum_options: ['10002', '10003', '10021'].map(n => ({ gid: 'z' + n, name: n, enabled: true })).concat({ gid: 'z10001', name: '10001', enabled: false }) });
/* a made-up Asana with the one task. o: { name, completed, noMember, days, zip, link, failPut: 'throw' | <status>, landsAnyway, failReads: [nth full read], rule(state, names written) a rule Asana would fire } */
function asana(o) {
  o = o || {};
  const st = { name: o.name === undefined ? '1 Test St - 1A' : o.name, completed: !!o.completed, due_on: null, assignee: { gid: 'u1', name: 'Owner Person' },
    memberships: o.noMember ? [] : [{ project: { gid: P, name: 'Listings' }, section: { gid: 's1', name: '🟡  In Prep to List' } }], followers: [{ gid: 'u1', name: 'Owner Person' }],
    subtasks: [{ gid: 'k1', name: 'Old step', completed: false, assignee: { gid: 'u2', name: 'Pat' }, due_on: null }], stories: [{ gid: 'z1', type: 'comment', resource_subtype: 'comment_added', created_by: { gid: 'u2', resource_type: 'user' } }].concat(copy(o.stories || [])),
    fields: [{ gid: 'cfS', name: 'Listing Status', resource_subtype: 'enum', enum_value: { gid: 'x', name: 'In Prep to List' }, enum_options: [{ gid: 'x', name: 'In Prep to List', enabled: true }] },
      { gid: 'cfN', name: 'Note', resource_subtype: 'text', text_value: 'kept', display_value: 'kept' }]
      .concat(FX.DATES.map((k, i) => ({ gid: 'd' + i, name: FX.asanaField(k), resource_subtype: 'date', date_value: ((o.days || DATE)[k]) ? { date: (o.days || DATE)[k] } : null })))
      .concat([zipBox(o.zip === undefined ? '10021' : o.zip), { gid: 'cfL', name: FX.asanaField('listingUrl'), resource_subtype: 'text', text_value: o.link === undefined ? FX.LINK + 'before' : o.link, display_value: o.link === undefined ? FX.LINK + 'before' : o.link }]) };
  const calls = [], puts = [];
  let reads = 0, made = 0;
  /* Asana folds what one account changes twice soon: a change back takes the newest story of that field away, any other change rewrites it. o.fold false: a story each time */
  const last = {}, shown = f => (f.date_value ? f.date_value.date : f.enum_value ? f.enum_value.name : f.text_value) || null;
  const tell = (f, was) => {
    const now = shown(f), l = last[f.gid], i = l ? st.stories.indexOf(l.s) : -1, soon = o.fold !== false && i !== -1, from = soon ? l.from : was, text = 'changed ' + f.name + ' from ' + from + ' to ' + now;
    if (soon && from === now) { st.stories.splice(i, 1); delete last[f.gid]; return; }
    if (soon) { l.s.text = text; return; }
    const s = { gid: 'n' + made++, type: 'system', resource_subtype: f.resource_subtype + '_custom_field_changed', created_by: { gid: 'app', resource_type: 'user' }, custom_field: { name: f.name }, text };
    st.stories.push(s); last[f.gid] = { s, from };
  };
  const task = () => ({ gid: T, name: st.name, completed: st.completed, due_on: st.due_on, assignee: copy(st.assignee), followers: copy(st.followers), memberships: copy(st.memberships), custom_fields: copy(st.fields) });
  const call = async (method, p, body) => {
    const bare = p.split('?')[0];
    calls.push(method + ' ' + bare);
    if (method === 'GET' && bare === '/users/me') return { gid: 'app', name: 'The app' };
    if (method === 'GET' && bare === '/tasks/' + T) { if (/due_on/.test(p) && (o.failReads || []).indexOf(++reads) !== -1) throw new Error('Asana couldn\'t be reached'); return task(); }
    if (method === 'GET' && bare === '/tasks/' + T + '/subtasks') return copy(st.subtasks);
    if (method === 'GET' && bare === '/tasks/' + T + '/stories') return copy(st.stories);
    if (method === 'PUT' && bare === '/tasks/' + T && Object.keys(body.data).join() === 'custom_fields') {
      const names = [];
      puts.push(copy(body.data.custom_fields));
      const land = () => { Object.keys(body.data.custom_fields).forEach(g => { const f = st.fields.find(x => x.gid === g), v = body.data.custom_fields[g], was = shown(f);
        if (f.resource_subtype === 'enum') { const c = f.enum_options.find(q => q.gid === v && q.enabled); if (!c) throw Object.assign(new Error('Asana answered 400'), { status: 400 }); f.enum_value = { gid: c.gid, name: c.name }; f.display_value = c.name; }
        else if (f.resource_subtype === 'date') f.date_value = v; else f.text_value = f.display_value = v; names.push(f.name);
        tell(f, was); });
        if (o.rule) o.rule(st, names); };
      if (o.failPut) { if (o.landsAnyway) land(); throw o.failPut === 'throw' ? new Error('Asana couldn\'t be reached') : Object.assign(new Error('Asana answered ' + o.failPut), { status: o.failPut }); }
      land(); return task();
    }
    throw new Error('not a call the proof may make: ' + method + ' ' + p);
  };
  return { st, calls, puts, call };
}
const home = json => { const d = fs.mkdtempSync(path.join(HOME, 'h-')); if (json !== undefined) fs.writeFileSync(path.join(d, 'fix-write.json'), json); return d; };
const go = async (a, extra) => {
  const said = [], naps = [];
  const o = Object.assign({ call: a.call, home: home(), helperUp: async () => false, say: s => said.push(s), sleep: async ms => { naps.push(ms); }, now: () => NOW }, extra || {});
  let r = null, err = null;
  try { r = await FP.prove(o); } catch (e) { err = e.message; }
  return { r, err, said, naps, out: said.join('\n') };
};

(async () => {
  /* what it refuses, before Asana is asked anything */
  let a = asana(), x;
  for (const k of ['task', 'taskGid', 'project', 'projectGid']) { x = await go(a, { [k]: '5' }); check('refuses to be pointed at another task (' + k + ')', [/test listing only/.test(x.err), a.calls.length], [true, 0]); }
  check('the command line takes nothing', (() => { try { FP.modeOf(['1202']); return 'ran'; } catch (e) { return /takes nothing else/.test(e.message); } })(), true);
  x = await go(a, { helperUp: async () => true }); check('refuses while the desktop app runs', [/desktop app is running/.test(x.err), a.calls.length], [true, 0]);
  x = await go(a, { home: home('{"on":true,"markets":["NYC"]}') }); check('refuses while the switch is on', [/switched on/.test(x.err), a.calls.length], [true, 0]);
  x = await go(a, { home: home('{"on":false,"markets":["NYC"]}') }); check('a switch that says off does not stop it', x.err, null);
  for (const [name, o, re] of [['another name', { name: '2 Other St' }, /not the test listing/], ['a unit whose name only starts the same', { name: '1 Test Street West' }, /not the test listing/], ['complete', { completed: true }, /complete/], ['not in the project', { noMember: true }, /not in the NYC Listings/]]) {
    a = asana(o); x = await go(a); check('refuses: ' + name + ', nothing written', [re.test(x.err), a.puts.length], [true, 0]);
  }
  a = asana({ failReads: [1, 2] }); x = await go(a); check('a first read that fails twice: not proven, nothing written', [x.err, x.r.ok, x.r.notProven, a.puts.length], [null, false, true, 0]);

  /* the whole run */
  a = asana(); x = await go(a);
  const heldIn = f => [f.name, f.date_value || f.text_value || (f.enum_value && f.enum_value.name) || null], before = asana().st.fields.map(heldIn);
  check('a clean run passes and says so', [x.err, x.r.ok, x.r.found, /The proof passed/.test(x.out)], [null, true, [], true]);
  check('the order: each date alone, two in one, the zip, the link', FP.STEPS.map(s => s.keys), [['exclusiveOn'], ['exclusiveExpiresOn'], ['ccOn'], ['acceptedOfferOn'], ['contractOn'], ['closedOn'], ['ccOn', 'contractOn'], ['zip'], ['listingUrl']]);
  check('one write to fill and one to put back, for each', [a.puts.length, a.puts.map(p => Object.keys(p).length)], [18, [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2, 2, 1, 1, 1, 1]]);
  check('four looks after every write', [x.naps.length, x.naps.slice(0, 4)], [72, [5000, 10000, 15000, 30000]]);
  check('everything is as it was', a.st.fields.map(heldIn), before);
  a = asana({ fold: false }); x = await go(a); check('a clean run passes when Asana keeps every story too', [x.r.ok, a.puts.length], [true, 18]);
  check('the zip: a choice on Asana\'s list and back, by its own number, each with the dropdown\'s own story', [a.puts.filter(p => p.cfZ).map(p => p.cfZ), x.r.steps.filter(s => s.keys[0] === 'zip').map(s => s.stories)], [['z10002', 'z10021'], [['enum_custom_field_changed'], ['enum_custom_field_changed']]]);
  // one thing more than our own story, as the first date is put back
  for (const fold of [false, true]) {
    const D = FX.asanaField('exclusiveOn'), S = (gid, who, field, kind) => ({ gid, type: 'system', resource_subtype: (kind || 'date') + '_custom_field_changed', created_by: { gid: who, resource_type: 'user' }, custom_field: { name: field }, text: 'x' }), old = [S('o1', 'u2', D), S('o2', 'app', D), S('o3', 'app', 'Note', 'text')];
    const drop = g => st => { st.stories = st.stories.filter(s => s.gid !== g); };
    for (const [name, change, re] of [['somebody else\'s story of that date goes', drop('o1'), /fewer/], ['an older one of the same account goes', drop('o2'), /fewer/], ['a story of another field goes', drop('o3'), /fewer/], ['somebody else adds one of that date', st => { st.stories.push(S('o9', 'u2', D)); }, /new stories/], ['somebody else\'s is rewritten', st => { st.stories.find(s => s.gid === 'o1').text = 'y'; }, /rewritten/]]) {
      let n = 0; a = asana({ fold, stories: old, rule: st => { if (++n === 2) change(st); } }); x = await go(a); check('still stops when ' + name + ' (fold: ' + fold + ')', [x.r.ok, a.puts.length, x.r.found.some(f => re.test(f))], [false, 2, true]);
    }
    a = asana({ fold, stories: old }); x = await go(a); check('  and passes with them there and untouched (fold: ' + fold + ')', [x.err, x.r.ok, x.r.left], [null, true, []]);
  }
  a = asana({ zip: '10002' }); x = await go(a); check('  the task holds the first of its two: it uses the other', [x.r.ok, a.puts.filter(p => p.cfZ).map(p => p.cfZ)], [true, ['z10003', 'z10002']]);
  a = asana(); x = await go(a);
  check('only reads and that one write', a.calls.filter(c => !/^GET /.test(c)).every(c => c === 'PUT /tasks/' + T), true);
  // what can only be filled, never cleared, stays filled and is named
  a = asana({ days: {}, zip: null, link: null }); x = await go(a);
  check('a box that began blank and can\'t be cleared stays filled, and the report names it', [x.r.ok, x.r.left, a.puts.length], [true, [FX.asanaField('exclusiveOn'), FX.asanaField('exclusiveExpiresOn'), '📍 Zip Code', FX.asanaField('listingUrl')], 14]);

  /* each thing in the record: one rule, one difference, and it stops there */
  const R = {
    name: [st => { st.name = '1 Test St - 1A sold'; }, /name/], completion: [st => { st.completed = true; }, /complet/],
    status: [st => { st.fields[0].enum_value = { gid: 'y', name: 'Active' }; }, /Listing Status/], 'another field': [st => { st.fields[1].text_value = st.fields[1].display_value = 'changed'; }, /Note/],
    'due date': [st => { st.due_on = '2027-01-01'; }, /due date/], assignee: [st => { st.assignee = { gid: 'u9', name: 'Someone Else' }; }, /assignee/],
    section: [st => { st.memberships[0].section = { gid: 's2', name: '🟢  Active' }; }, /section/], 'another project': [st => { st.memberships.push({ project: { gid: 'q2', name: 'Other' }, section: { gid: 's9', name: 'New' } }); }, /project/],
    follower: [st => { st.followers.push({ gid: 'u7', name: 'New Follower' }); }, /follower/], 'a new subtask': [st => { st.subtasks.push({ gid: 'k9', name: 'New step', completed: false, assignee: null, due_on: null }); }, /New step/],
    'a subtask gone': [st => { st.subtasks = []; }, /Old step/], 'a subtask ticked': [st => { st.subtasks[0].completed = true; }, /Old step/], 'a subtask\'s name': [st => { st.subtasks[0].name = 'Other step'; }, /Other step/],
    'a subtask\'s assignee': [st => { st.subtasks[0].assignee = { gid: 'u3', name: 'Sam' }; }, /Old step/], 'a subtask\'s due date': [st => { st.subtasks[0].due_on = '2027-01-05'; }, /Old step/],
    'a comment': [st => { st.stories.push({ gid: 'zz', type: 'comment', resource_subtype: 'comment_added' }); }, /comment_added/], 'another kind of story': [st => { st.stories.push({ gid: 'zy', type: 'system', resource_subtype: 'section_changed' }); }, /section_changed/],
    'more field stories than fields written': [st => { st.stories.push({ gid: 'zx', type: 'system', resource_subtype: 'number_custom_field_changed' }); }, /custom_field_changed/]
  };
  for (const k of Object.keys(R)) {
    a = asana({ rule: R[k][0] }); x = await go(a);
    check('a difference in ' + k + ' is reported and stops it at the first write', [x.err, x.r.ok, x.r.found.some(f => R[k][1].test(f)), a.puts.length, /Nothing more was written/.test(x.out)], [null, false, true, 1, true]);
  }
  a = asana({ rule: (st, names) => { if (names.indexOf(FX.asanaField('contractOn')) !== -1) st.subtasks.push({ gid: 'k9', name: 'Attorney step', completed: false, assignee: { gid: 'u2', name: 'Pat' }, due_on: '2027-01-02' }); } }); x = await go(a);
  check('it says which step it was, what appeared, and what is left filled', [x.r.stoppedAt, x.r.found, x.r.left], [['contractOn'], ['A new subtask: Attorney step (Pat, due 2027-01-02)'], [FX.asanaField('contractOn')]]);

  /* a write with no clear answer: the looks decide, and it stops either way */
  a = asana({ failPut: 'throw', landsAnyway: true }); x = await go(a);
  check('no answer, but it landed: the writer\'s own read finds it and the proof goes on', [x.r.ok, a.puts.length], [true, 18]);
  a = asana({ failPut: 'throw' }); x = await go(a);
  check('no answer and nothing landed: stops, not passed', [x.r.ok, a.puts.length, x.r.found.length], [false, 1, 1]);
  a = asana({ failPut: 400 }); x = await go(a);
  check('refused: stops, not passed', [x.r.ok, a.puts.length, /did not accept/.test(x.r.found[0])], [false, 1, true]);
  a = asana({ failReads: [3, 4] }); x = await go(a);
  check('a look that fails twice: not proven, do not rerun', [x.r.ok, x.r.notProven, a.puts.length, /do not rerun/.test(x.out)], [false, true, 1, true]);
  const byHand = o => (/^Left different from the start, to put back by hand in Asana: (.*)\.$/m.exec(o) || [])[1];
  check('...and the box just written is named, to put back by hand', [x.r.left.length > 0 && x.r.left, byHand(x.out)], [FP.STEPS[0].keys.map(FX.asanaField), FP.STEPS[0].keys.map(FX.asanaField).join(', ')]);
  a = asana({ failReads: [4, 5] }); x = await go(a);
  check('a later look that fails after a good one: the same, and nothing more is written', [x.r.left, a.puts.length], [FP.STEPS[0].keys.map(FX.asanaField), 1]);
  a = asana({ failReads: [3] }); x = await go(a);
  check('a look that fails once is read again', x.r.ok, true);

  /* the file itself */
  const src = fs.readFileSync(path.join(__dirname, '..', 'helper', 'fix-prove.js'), 'utf8'), code = src.replace(/\/\*[\s\S]*?\*\//g, '');
  check('no Asana address, verb or path of its own', /app\.asana\.com|asanaCall|'PUT'|'POST'|'DELETE'|\/tasks\//.test(code), false);
  check('it never writes the switch', /writeFileSync|upsert\(/.test(code), false);
  fs.rmSync(HOME, { recursive: true, force: true });
  console.log(pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
