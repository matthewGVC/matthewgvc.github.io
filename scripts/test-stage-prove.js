/* ============================================================
   The proof on the test listing (helper/stage-prove.js; R3, D158).
     node scripts/test-stage-prove.js
   Asana is a made-up stand-in here: nothing leaves this PC, and the helper's home is a folder of this test's own.
   ============================================================ */
const fs = require('fs'), path = require('path'), os = require('os');
const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-stage-prove-'));
process.env.GVC_HELPER_HOME = HOME;
const SP = require('../helper/stage-prove.js');
let pass = 0, fail = 0;
function check(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  ok ? pass++ : fail++;
  if (!ok) console.log('  FAIL ' + name + '\n      expected ' + JSON.stringify(want) + '\n      got      ' + JSON.stringify(got));
}

const T = SP.TASK, P = SP.PROJECT;
const OPTS = [['o-prep', 'In Prep to List'], ['o-act', '🟢 Active'], ['o-totm', 'TOTM'], ['o-rem', 'Listing Removed'], ['o-grave', '🪦 Graveyard'], ['o-ao', 'Accepted Offer'], ['o-ic', 'In Contract']];
const SECS = [['s-leads', '👋 Leads'], ['s-prep', '🛠️ In Prep to List'], ['s-act', '🟢 Active'], ['s-ao', '🤝 Accepted Offer/Attorney Review'], ['s-ic', '📝 In Contract'], ['s-grave', '🪦 Graveyard']];

/* a made-up Asana with the one task. o: { name, status, section, completed, onStatus: { <option name>: st => … },
   failAdd: <section gid>, failWritesAfter: n }. Entering Accepted Offer makes four subtasks and adds a follower, as
   the real project rule does. Any call but the proof's own reads and writeStage's two writes throws. */
function asana(o) {
  o = o || {};
  const st = { status: o.status === undefined ? null : o.status, section: o.section || '👋 Leads', completed: !!o.completed,
    followers: [{ gid: 'u1', name: 'Owner Person' }], subtasks: [{ gid: 'k1', name: 'Take photos', completed: false }] };
  const calls = []; let writes = 0;
  const copy = x => JSON.parse(JSON.stringify(x));
  const call = async (method, p, body) => {
    const bare = p.split('?')[0];
    calls.push(method + ' ' + bare + (body ? ' ' + JSON.stringify(body.data) : ''));
    if (method === 'GET' && bare === '/tasks/' + T) return { gid: T, name: o.name === undefined ? '1 Test St - 1A' : o.name, completed: st.completed, followers: copy(st.followers),
      memberships: o.noMember ? [] : [{ project: { gid: P }, section: { gid: (SECS.find(s => s[1] === st.section) || [])[0], name: st.section } }],
      custom_fields: [{ gid: 'cfS', name: 'Listing Status', resource_subtype: 'enum', enum_value: st.status ? { gid: 'x', name: st.status } : null, enum_options: OPTS.map(x => ({ gid: x[0], name: x[1], enabled: true })) }] };
    if (method === 'GET' && bare === '/tasks/' + T + '/subtasks') return copy(st.subtasks);
    if (method === 'GET' && bare === '/projects/' + P + '/sections') return SECS.map(s => ({ gid: s[0], name: s[1] }));
    if (method === 'PUT' && bare === '/tasks/' + T) {
      if (o.failWritesAfter !== undefined && writes++ >= o.failWritesAfter) throw new Error('Asana answered 500');
      const v = body.data.custom_fields.cfS;
      st.status = v === null ? null : OPTS.find(x => x[0] === v)[1];
      if (st.status === 'Accepted Offer') { ['Send deal sheet', 'Order title', 'Book attorney call', 'Tell the building'].forEach((n, i) => st.subtasks.push({ gid: 'ao' + i, name: n, completed: false })); st.followers.push({ gid: 'u2', name: 'Ops Person' }); }
      if (o.onStatus && o.onStatus[st.status]) o.onStatus[st.status](st);
      return {};
    }
    const add = /^\/sections\/([^/]+)\/addTask$/.exec(bare);
    if (method === 'POST' && add && JSON.stringify(body) === JSON.stringify({ data: { task: T } })) {
      if (o.failAdd === add[1] || (o.failWritesAfter !== undefined && writes++ >= o.failWritesAfter)) throw new Error('Asana answered 500');
      st.section = SECS.find(s => s[0] === add[1])[1];
      return {};
    }
    throw new Error('not a call the proof may make: ' + method + ' ' + bare);
  };
  return { st, calls, call, writes: () => calls.filter(c => !/^GET /.test(c)) };
}
const home = json => { const d = fs.mkdtempSync(path.join(HOME, 'h-')); if (json !== undefined) fs.writeFileSync(path.join(d, 'stage-write.json'), json); return d; };
const go = async (a, mode, extra) => {
  const said = [], o = Object.assign({ mode, call: a.call, home: home(undefined), helperUp: async () => false, say: s => said.push(s) }, extra || {});
  let r = null, err = null;
  try { r = await SP.prove(o); } catch (e) { err = e.message; }
  return { r, err, said, home: o.home };
};
const put = gid => 'PUT /tasks/' + T + ' {"custom_fields":{"cfS":' + (gid === null ? 'null' : '"' + gid + '"') + '}}';
const add = gid => 'POST /sections/' + gid + '/addTask {"task":"' + T + '"}';

(async () => {
  /* it cannot be pointed at another task */
  check('the task and project are the test listing\'s, fixed in the file', [SP.TASK, SP.PROJECT, SP.NAME], ['1221427282771698', '1209188026968555', '1 Test St']);
  const bad = argv => { try { return SP.modeOf(argv); } catch (e) { return /test listing only/.test(e.message) ? 'refused' : e.message; } };
  check('the command line takes nothing but "deals"', [bad([]), bad(['deals']), bad(['1209188026968555']), bad(['deals', '1221427282771698']), bad(['--task', '1']), bad(['first']), bad(['Deals'])], ['first', 'deals', 'refused', 'refused', 'refused', 'refused', 'refused']);
  for (const k of ['task', 'taskGid', 'project', 'projectGid']) {
    const a = asana({}), x = await go(a, 'first', { [k]: '1200000000000001' });
    check('prove() given another ' + k + ' refuses and asks Asana nothing', [x.err, a.calls.length], ['This proof runs on the test listing only.', 0]);
  }
  {
    const a = asana({}); let err = null;
    try { await SP.main(['1200000000000001'], { call: a.call, home: home(undefined), helperUp: async () => false, say: () => {} }); } catch (e) { err = e.message; }
    check('main() given another task refuses and asks Asana nothing', [/test listing only/.test(err), a.calls.length], [true, 0]);
  }
  for (const name of ['2 Other St - 4B', ' 1 Test St - 1A', '11 Test St', '']) {
    const a = asana({ name }), x = await go(a, 'first');
    check('a task whose name does not start with "1 Test St" (' + JSON.stringify(name) + ') is refused after the read, nothing written', [/is not the test listing/.test(x.err), a.writes(), a.calls.length], [true, [], 2]);
  }
  {
    const a = asana({}), x = await go(a, 'first');
    check('every call names only the test task or its project', a.calls.filter(c => !(c.indexOf('/tasks/' + T) !== -1 || c.indexOf('/projects/' + P + '/sections') !== -1 || /^POST \/sections\/s-[a-z]+\/addTask \{"task":"1221427282771698"\}$/.test(c))), []);
    check('(that run was a whole clean proof)', x.r && x.r.ok, true);
  }

  /* the guards */
  {
    let a = asana({}), x = await go(a, 'first', { home: home('{"on":true}') });
    check('the first proof refuses when the switch says on, before Asana is asked anything', [/already says on/.test(x.err), a.calls.length], [true, 0]);
    a = asana({}); x = await go(a, 'first', { home: home('{"on":true,"deals":true}') });
    check('the first proof refuses when the switch says on with deals', [/already says on/.test(x.err), a.calls.length], [true, 0]);
    a = asana({}); x = await go(a, 'deals', { home: home('{"on":true,"deals":true}') });
    check('the deals proof refuses when deals is already true', [/already says deals/.test(x.err), a.calls.length], [true, 0]);
    a = asana({}); x = await go(a, 'deals', { home: home('{"on":true}') });
    check('the deals proof does not refuse when the switch says on', [x.err, x.r && x.r.ok], [null, true]);
    a = asana({}); x = await go(a, 'first', { home: home('{"on":"true"}') });
    check('a switch file that is not strictly on does not stop the first proof', [x.err, x.r && x.r.ok], [null, true]);
    for (const mode of ['first', 'deals']) {
      a = asana({}); x = await go(a, mode, { helperUp: async () => true });
      check('the ' + mode + ' proof refuses while the helper answers, before Asana is asked anything', [/helper is running/.test(x.err), a.calls.length], [true, 0]);
    }
    a = asana({}); x = await go(a, 'first', { call: null });
    check('no Asana token: refused', /no Asana token/.test(x.err), true);
    a = asana({ completed: true }); x = await go(a, 'first');
    check('a completed test task is refused, nothing written', [/marked complete/.test(x.err), a.writes()], [true, []]);
    a = asana({ noMember: true }); x = await go(a, 'first');
    check('a test task outside the project is refused, nothing written', [/not in the NYC Listings project/.test(x.err), a.writes()], [true, []]);
    for (const mode of ['first', 'deals']) {
      a = asana({ status: 'Accepted Offer', section: '🤝 Accepted Offer/Attorney Review' }); x = await go(a, mode);
      check('the ' + mode + ' proof refuses a test task already in a deal stage, nothing written', [/already in Accepted offer/.test(x.err), a.writes()], [true, []]);
    }
  }

  /* the first proof */
  {
    const a = asana({}), x = await go(a, 'first');
    check('first: its moves in order, then the way back (no status at the start: the field is cleared)', a.writes(), [
      put('o-prep'), add('s-prep'), put('o-act'), add('s-act'), put('o-totm'), add('s-grave'), put('o-rem'), put('o-grave'), put('o-prep'), add('s-prep'), put(null), add('s-leads')]);
    check('first: clean, put back, six steps reported', [x.r.ok, x.r.restored, x.r.steps.map(s => s.label), x.r.differences, a.st.status, a.st.section],
      [true, true, ['To In Prep to List', 'To Active', 'Paused', 'Withdrawn', 'Lost', 'Back'], [], null, '👋 Leads']);
    check('first: it never enters Accepted Offer or In Contract', [a.calls.some(c => /o-ao|s-ao|o-ic|s-ic/.test(c)), x.r.entered, fs.existsSync(path.join(x.home, SP.ENTERED_FILE))], [false, 0, false]);
    check('first: the sections are read once', a.calls.filter(c => /\/sections$/.test(c)).length, 1);
    check('first: a plain line for each step, and the end', [x.said.filter(s => /^\d\. /.test(s)).length, /first proof was quiet/.test(x.said.join('\n')), /^Put back: /m.test(x.said.join('\n'))], [6, true, true]);
    check('first: it makes no stage-write.json', fs.existsSync(path.join(x.home, 'stage-write.json')), false);
    const b = asana({ status: '🟢 Active', section: '🟢 Active' }), y = await go(b, 'first');
    check('first: a task that started with a status is put back to that status and section', [y.r.ok, b.writes().slice(-2), b.st.status, b.st.section], [true, [put('o-act'), add('s-act')], '🟢 Active', '🟢 Active']);
  }
  /* it stops at the first difference, and always tries to put the task back */
  {
    const rules = [
      ['a subtask a rule made', st => st.subtasks.push({ gid: 'k9', name: 'Pull the listing', completed: false }), 'Lost: A subtask was made: Pull the listing'],
      ['a follower a rule added', st => st.followers.push({ gid: 'u9', name: 'Rule Person' }), 'Lost: A follower was added: Rule Person'],
      ['a subtask a rule ticked', st => { st.subtasks[0].completed = true; }, 'Lost: A subtask was ticked: Take photos']
    ];
    for (const [what, rule, line] of rules) {
      const a = asana({ onStatus: { '🪦 Graveyard': rule } }), x = await go(a, 'first');
      check('stops at the first difference (' + what + '): Back is never made, and the task is still put back', [x.r.ok, x.r.steps.map(s => s.label), x.r.differences, a.writes().slice(-3), x.r.restored, a.st.section],
        [false, ['To In Prep to List', 'To Active', 'Paused', 'Withdrawn', 'Lost'], [line], [put('o-grave'), put(null), add('s-leads')], true, '👋 Leads']);
      check('…and it removes nothing it found, and says the proof was not clean', [a.calls.some(c => /^DELETE|removeFollowers|stories/.test(c)), /NOT clean/.test(x.said.join('\n'))], [false, true]);
    }
    { /* a rule that completed the task: the way back is tried, the writer refuses a completed task, and the proof says so loudly (it never un-completes) */
      const a = asana({ onStatus: { '🪦 Graveyard': st => { st.completed = true; } } }), x = await go(a, 'first');
      check('stops at the first difference (a task a rule completed): the way back is tried and refused, and it says the task was not put back', [x.r.ok, x.r.differences, x.r.restored, a.writes().slice(-1), /Putting the task back FAILED: The Asana task is marked complete/.test(x.said.join('\n')), /THE TASK IS NOT BACK WHERE IT STARTED/.test(x.said.join('\n'))],
        [false, ['Lost: The task is now marked complete'], false, [put('o-grave')], true, true]);
    }
    let a = asana({ onStatus: { 'In Prep to List': st => st.subtasks.push({ gid: 'k8', name: 'Order sign', completed: false }) } }), x = await go(a, 'first');
    check('a difference after the very first move stops there: one move, then the way back', [x.r.steps.map(s => s.label), a.writes()], [['To In Prep to List'], [put('o-prep'), add('s-prep'), put(null), add('s-leads')]]);
    a = asana({ failAdd: 's-grave' }); x = await go(a, 'first');
    check('a move that fails stops the proof, and the task is still put back', [x.r.ok, x.r.steps.map(s => [s.label, s.ok]).slice(-1), a.writes().slice(-3), x.r.restored, a.st.status, a.st.section],
      [false, [['Paused', false]], [add('s-grave'), put(null), add('s-leads')], true, null, '👋 Leads']);
    a = asana({ failWritesAfter: 5 }); x = await go(a, 'first');
    check('when putting it back fails too, it says so loudly and is not ok', [x.r.ok, x.r.restored, /THE TASK IS NOT BACK WHERE IT STARTED/.test(x.said.join('\n')), /status \(none\), section 👋 Leads/.test(x.said.join('\n')), a.writes().length], [false, false, true, true, 7]);
  }

  /* the deals proof */
  {
    const a = asana({}), x = await go(a, 'deals');
    check('deals: into Accepted Offer once, fell through to Active, then the way back', a.writes(), [put('o-ao'), add('s-ao'), put('o-act'), add('s-act'), put(null), add('s-leads')]);
    check('deals: Accepted Offer is entered exactly once', [a.calls.filter(c => c === put('o-ao')).length, a.calls.filter(c => c === add('s-ao')).length, x.r.entered], [1, 1, 1]);
    check('deals: what the entry made is listed, not counted against the proof, and not deleted', [x.r.ok, x.r.caused.length, x.r.caused[0], x.r.differences, a.st.subtasks.length, a.calls.some(c => /^DELETE/.test(c))],
      [true, 5, 'A follower was added: Ops Person', [], 5, false]);
    check('deals: it records that the one entry was made, and a second run refuses before Asana is asked anything', await (async () => { const b = asana({}), y = await go(b, 'deals', { home: x.home }); return [fs.existsSync(path.join(x.home, SP.ENTERED_FILE)), /already entered Accepted Offer once/.test(y.err), b.calls.length]; })(), [true, true, 0]);
    const c = asana({ onStatus: { '🟢 Active': st => st.followers.push({ gid: 'u9', name: 'Rule Person' }) } }), z = await go(c, 'deals');
    check('deals: a difference after fell through: not clean, still put back, still one entry', [z.r.ok, z.r.differences, c.writes().slice(-2), c.calls.filter(k => k === put('o-ao')).length], [false, ['The deal fell through (to Active): A follower was added: Rule Person'], [put(null), add('s-leads')], 1]);
    const d = asana({ failAdd: 's-ao' }), h = await go(d, 'deals');
    check('deals: an entry that half fails is never tried again; the task is put back', [h.r.ok, d.writes(), h.r.restored], [false, [put('o-ao'), add('s-ao'), put(null)], true]);
  }

  /* the file itself */
  {
    const src = fs.readFileSync(path.join(__dirname, '..', 'helper', 'stage-prove.js'), 'utf8');
    check('it holds no Asana address, verb or path of its own: every request is asana-write.js\'s', [/asana\.com|https?:/.test(src), /\b(PUT|POST|PATCH|DELETE)\b|asanaCall/.test(src), /['"`]\/(tasks|sections|projects)/.test(src)], [false, false, false]);
    check('it reads no database and no command-line task', [/supabase|createClient/.test(src), src.split('process.argv').length - 1], [false, 1]);
    check('the gids appear once each, as the two constants', [src.split('1221427282771698').length - 1 >= 1, /const TASK = '1221427282771698';/.test(src), /const PROJECT = '1209188026968555';/.test(src)], [true, true, true]);
    check('it never writes the switch file', /writeFileSync\([^)]*stage-write/.test(src) || (src.match(/writeFileSync\(/g) || []).length !== 1, false);
  }

  console.log('\n' + pass + ' passed' + (fail ? ', ' + fail + ' failed' : ''));
  process.exit(fail ? 1 : 0);
})();
