/* ============================================================
   The proof on the test listing (helper/stage-prove.js; R3b, D164).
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

/* a made-up Asana with the one task. o: { name, status, section, completed, noMember, onSection: { <section>: st => … } (a rule that fires on entering it),
   failAdd, stories }. The real Asana's rule sets the Listing Status from the section a moment after a move: `rule` (default true) does that
   here. Any call but the proof's own reads and writeStage's one write throws; a PUT never happens. */
function asana(o) {
  o = o || {};
  const st = { status: o.status === undefined ? null : o.status, section: o.section || '🛠️ In Prep to List', completed: !!o.completed,
    followers: [{ gid: 'u1', name: 'Owner Person' }], subtasks: [{ gid: 'k1', name: 'Take photos', completed: false }], stories: (o.stories || []).slice() };
  const calls = [], seen = [];
  const copy = x => JSON.parse(JSON.stringify(x));
  const call = async (method, p, body) => {
    const bare = p.split('?')[0];
    calls.push(method + ' ' + bare + (body ? ' ' + JSON.stringify(body.data) : ''));
    if (method === 'GET' && bare === '/tasks/' + T) return { gid: T, name: o.name === undefined ? '1 Test St - 1A' : o.name, completed: st.completed, followers: copy(st.followers),
      memberships: o.noMember ? [] : [{ project: { gid: P }, section: { gid: (SECS.find(s => s[1] === st.section) || [])[0], name: st.section } }],
      custom_fields: [{ gid: 'cfS', name: 'Listing Status', resource_subtype: 'enum', enum_value: st.status ? { gid: 'x', name: st.status } : null, enum_options: OPTS.map(x => ({ gid: x[0], name: x[1], enabled: true })) }] };
    if (method === 'GET' && bare === '/tasks/' + T + '/subtasks') return copy(st.subtasks);
    if (method === 'GET' && bare === '/tasks/' + T + '/stories') return copy(st.stories);
    if (method === 'GET' && bare === '/projects/' + P + '/sections') return SECS.map(s => ({ gid: s[0], name: s[1] }));
    const add = /^\/sections\/([^/]+)\/addTask$/.exec(bare);
    if (method === 'POST' && add && JSON.stringify(body) === JSON.stringify({ data: { task: T } })) {
      if (o.failAdd === add[1]) throw new Error('Asana answered 500');
      st.section = SECS.find(s => s[0] === add[1])[1];
      st.stories.push({ type: 'system' });   // a section change is a system story
      if (o.rule !== false && st.section === '🪦 Graveyard') st.status = '🪦 Graveyard';   // Asana's own rule
      if (o.onSection && o.onSection[st.section]) o.onSection[st.section](st);
      return {};
    }
    throw new Error('not a call the proof may make: ' + method + ' ' + bare);
  };
  return { st, calls, call, writes: () => calls.filter(c => !/^GET /.test(c)) };
}
const home = json => { const d = fs.mkdtempSync(path.join(HOME, 'h-')); if (json !== undefined) fs.writeFileSync(path.join(d, 'stage-write.json'), json); return d; };
const go = async (a, again, extra) => {
  const said = [], naps = [], o = Object.assign({ again, call: a.call, home: home(undefined), helperUp: async () => false, say: s => said.push(s), sleep: async ms => { naps.push(ms); } }, extra || {});
  let r = null, err = null;
  try { r = await SP.prove(o); } catch (e) { err = e.message; }
  return { r, err, said, naps, home: o.home };
};
const add = gid => 'POST /sections/' + gid + '/addTask {"task":"' + T + '"}';

(async () => {
  /* it cannot be pointed at another task */
  check('the task and project are the test listing\'s, fixed in the file', [SP.TASK, SP.PROJECT, SP.NAME, SP.LOOKS], ['1221427282771698', '1209188026968555', '1 Test St', [5, 15, 30]]);
  const bad = argv => { try { return SP.modeOf(argv); } catch (e) { return /test listing only/.test(e.message) ? 'refused' : e.message; } };
  check('the command line takes nothing but "again" (the deals mode is gone)', [bad([]), bad(['again']), bad(['deals']), bad(['1209188026968555']), bad(['again', '1221427282771698']), bad(['--task', '1']), bad(['first']), bad(['Again'])], ['first', 'again', 'refused', 'refused', 'refused', 'refused', 'refused', 'refused']);
  for (const k of ['task', 'taskGid', 'project', 'projectGid']) {
    const a = asana({}), x = await go(a, false, { [k]: '1200000000000001' });
    check('prove() given another ' + k + ' refuses and asks Asana nothing', [x.err, a.calls.length], ['This proof runs on the test listing only.', 0]);
  }
  {
    const a = asana({}); let err = null;
    try { await SP.main(['1200000000000001'], { call: a.call, home: home(undefined), helperUp: async () => false, say: () => {}, sleep: async () => {} }); } catch (e) { err = e.message; }
    check('main() given another task refuses and asks Asana nothing', [/test listing only/.test(err), a.calls.length], [true, 0]);
  }
  for (const name of ['2 Other St - 4B', ' 1 Test St - 1A', '11 Test St', '']) {
    const a = asana({ name }), x = await go(a, false);
    check('a task whose name does not start with "1 Test St" (' + JSON.stringify(name) + ') is refused after the read, nothing written', [/is not the test listing/.test(x.err), a.writes(), a.calls.length], [true, [], 3]);
  }
  {
    const a = asana({}), x = await go(a, false);
    check('every call names only the test task or its project', a.calls.filter(c => !(c.indexOf('/tasks/' + T) !== -1 || c.indexOf('/projects/' + P + '/sections') !== -1 || /^POST \/sections\/s-[a-z]+\/addTask \{"task":"1221427282771698"\}$/.test(c))), []);
    check('(that run was a whole clean proof)', x.r && x.r.ok, true);
  }

  /* the guards */
  {
    let a = asana({}), x = await go(a, false, { home: home('{"on":true}') });
    check('the proof refuses when the switch says on, before Asana is asked anything', [/already says on/.test(x.err), a.calls.length], [true, 0]);
    a = asana({}); x = await go(a, false, { home: home('{"on":true,"deals":true}') });
    check('…and when it says on with a stray deals key', [/already says on/.test(x.err), a.calls.length], [true, 0]);
    a = asana({}); x = await go(a, false, { home: home('{"on":"true"}') });
    check('a switch file that is not strictly on does not stop the proof', [x.err, x.r && x.r.ok], [null, true]);
    a = asana({}); x = await go(a, false, { helperUp: async () => true });
    check('the proof refuses while the helper answers, before Asana is asked anything', [/helper is running/.test(x.err), a.calls.length], [true, 0]);
    a = asana({}); x = await go(a, false, { call: null });
    check('no Asana token: refused', /no Asana token/.test(x.err), true);
    a = asana({ completed: true }); x = await go(a, false);
    check('a completed test task is refused, nothing written', [/marked complete/.test(x.err), a.writes()], [true, []]);
    a = asana({ noMember: true }); x = await go(a, false);
    check('a test task outside the project is refused, nothing written', [/not in the NYC Listings project/.test(x.err), a.writes()], [true, []]);
    for (const again of [false, true]) {
      a = asana({ status: 'Accepted Offer', section: '🤝 Accepted Offer/Attorney Review' }); x = await go(a, again);
      check('a test task in a deal stage is refused' + (again ? ' with "again" too' : '') + ', nothing written', [/moves it from Prep or Live/.test(x.err), /Accepted offer/.test(x.err) || /in Accepted/.test(x.err), a.writes()], [true, true, []]);
    }
    a = asana({ section: '👋 Leads' }); x = await go(a, false);
    check('a test task in no stage the move is allowed from (Leads) is refused, nothing written', [/moves it from Prep or Live/.test(x.err), a.writes()], [true, []]);
    a = asana({ status: '🪦 Graveyard', section: '🪦 Graveyard' }); x = await go(a, false);
    check('a test task already in the Graveyard is refused without "again": nothing to prove, put it back by hand first; nothing written', [/Nothing to prove/.test(x.err), /by hand first, which fires that stage/.test(x.err), a.writes(), x.naps], [true, true, [], []]);
    a = asana({ section: '🪦 Graveyard' }); x = await go(a, false);
    check('…also when only its section says Graveyard (the status is not there yet)', [/Nothing to prove/.test(x.err), a.writes()], [true, []]);
  }

  /* the proof: one move, no status, three looks */
  {
    const a = asana({ status: 'In Prep to List' }), x = await go(a, false);
    check('one move into the Graveyard section, and no write of any status (no PUT at all)', [a.writes(), a.calls.some(c => /^PUT/.test(c))], [[add('s-grave')], false]);
    check('three looks at 5, 15 and 30 seconds after the move (the waits between them are 5, 10 and 15 seconds)', [x.naps, x.r.looks.map(l => l.seconds)], [[5000, 10000, 15000], [5, 15, 30]]);
    check('clean: one move, three looks, nothing different; the status is reported as the rule set it, and the section', [x.r.ok, x.r.moved, x.r.differences, x.r.looks.map(l => [l.status, l.section])],
      [true, true, [], Array(3).fill(['🪦 Graveyard', '🪦 Graveyard'])]);
    const out = x.said.join('\n');
    check('the output says the status Asana\'s rule set at each look, that the listing stays in Graveyard, and that it was quiet',
      [/At 5 s the status is 🪦 Graveyard/.test(out), /At 15 s the status is 🪦 Graveyard/.test(out), /At 30 s the status is 🪦 Graveyard/.test(out), /^The test listing stays in Graveyard\.$/m.test(out), /proof was quiet/.test(out)], Array(5).fill(true));
    check('it never puts the task back: the only write is the one move, and the task ends in the Graveyard', [a.writes().length, a.st.section, /Put back/.test(out)], [1, '🪦 Graveyard', false]);
    check('it makes no stage-write.json and no deals file', [fs.existsSync(path.join(x.home, 'stage-write.json')), fs.existsSync(path.join(x.home, 'stage-prove-deals.json')), fs.readdirSync(x.home)], [false, false, []]);
    check('the calls: the baseline (3 reads), the move (the task, the sections, the add), then 3 looks of 3 reads: about 15 Asana calls', [a.calls.length, a.calls.filter(c => /^GET/.test(c)).length], [15, 14]);
    const b = asana({ status: '🟢 Active', section: '🟢 Active' }), y = await go(b, false);
    check('a Live task works the same', [y.r.ok, b.writes()], [true, [add('s-grave')]]);
    const c = asana({ status: 'In Prep to List', rule: false }), z = await go(c, false);
    check('if the rule does not set the status, the looks say so (a status that is still the old one is reported, not hidden)', [z.r.ok, z.r.looks.map(l => l.status)], [true, Array(3).fill('In Prep to List')]);
  }

  /* any difference, at any look, is reported and stops it being "quiet" */
  {
    const rules = [
      ['a subtask a rule made', st => st.subtasks.push({ gid: 'k9', name: 'Pull the listing', completed: false }), 'A subtask was made: Pull the listing'],
      ['a follower a rule added', st => st.followers.push({ gid: 'u9', name: 'Rule Person' }), 'A follower was added: Rule Person'],
      ['a subtask a rule ticked', st => { st.subtasks[0].completed = true; }, 'A subtask was ticked: Take photos'],
      ['a task a rule completed', st => { st.completed = true; }, 'The task is now marked complete'],
      ['a comment a rule posted', st => st.stories.push({ type: 'comment' }), '1 comment(s) were added']
    ];
    for (const [what, rule, line] of rules) {
      const a = asana({ onSection: { '🪦 Graveyard': rule } }), x = await go(a, false);
      check('a difference (' + what + ') is listed at every look, the proof is not clean, nothing is removed or put back',
        [x.r.ok, x.r.differences, a.calls.some(c => /^DELETE|removeFollowers|^PUT/.test(c)), /NOT clean/.test(x.said.join('\n')), /quiet/.test(x.said.join('\n')), a.writes().length], [false, [5, 15, 30].map(s => 'At ' + s + ' s: ' + line), false, true, false, 1]);
    }
    check('a rule that fires late (only at the 15 s look) is still caught', await (async () => {
      let n = 0; const a = asana({}), inner = a.call; const late = async (m, p, b) => { if (m === 'GET' && /\/subtasks(\?|$)/.test(p) && ++n === 3) a.st.subtasks.push({ gid: 'k7', name: 'Late', completed: false }); return inner(m, p, b); };
      const x = await go({ call: late, st: a.st, calls: a.calls, writes: a.writes }, false); return [x.r.ok, x.r.differences]; })(), [false, ['At 15 s: A subtask was made: Late', 'At 30 s: A subtask was made: Late']]);
    check('system stories (a section change) are not comments', await (async () => { const a = asana({ onSection: { '🪦 Graveyard': st => st.stories.push({ type: 'system' }, { type: 'system' }) } }), x = await go(a, false); return [x.r.ok, x.r.differences]; })(), [true, []]);
    check('comments that were already there are not new ones', await (async () => { const a = asana({ stories: [{ type: 'comment' }, { type: 'comment' }] }), x = await go(a, false); return [x.r.ok, x.r.start.comments]; })(), [true, 2]);
    const a = asana({ failAdd: 's-grave' }), x = await go(a, false);
    check('a move that fails stops the proof: no looks, not ok, nothing else written, and it says so', [x.r.ok, x.r.looks.length, x.r.differences[0], a.writes(), x.naps, /move FAILED/.test(x.said.join('\n'))], [false, 0, 'The move failed: Asana did not accept the change', [add('s-grave')], [], true]);
  }

  /* "again": a task already in the Graveyard is only looked at */
  {
    const a = asana({ status: '🪦 Graveyard', section: '🪦 Graveyard' }), x = await go(a, true);
    check('again with a task already in the Graveyard moves nothing and only reports the three looks', [x.r.ok, x.r.moved, x.r.looks.length, a.writes(), a.calls.filter(c => /sections$/.test(c)).length, x.naps], [true, false, 3, [], 0, [5000, 10000, 15000]]);
    check('…and says so', [/nothing will be moved/.test(x.said.join('\n')), /nothing moved, 3 looks/.test(x.said.join('\n'))], [true, true]);
    const b = asana({ status: 'In Prep to List' }), y = await go(b, true);
    check('again with a task that is not in the Graveyard moves it, as the first run does', [y.r.ok, y.r.moved, b.writes()], [true, true, [add('s-grave')]]);
  }

  /* the file itself */
  {
    const src = fs.readFileSync(path.join(__dirname, '..', 'helper', 'stage-prove.js'), 'utf8');
    check('it holds no Asana address, verb or path of its own: every request is asana-write.js\'s', [/asana\.com|https?:/.test(src), /\b(PUT|POST|PATCH|DELETE)\b|asanaCall/.test(src), /['"`]\/(tasks|sections|projects)/.test(src)], [false, false, false]);
    check('it reads no database and no command-line task', [/supabase|createClient/.test(src), src.split('process.argv').length - 1], [false, 1]);
    check('the gids appear once each, as the two constants', [src.split('1221427282771698').length - 1 >= 1, /const TASK = '1221427282771698';/.test(src), /const PROJECT = '1209188026968555';/.test(src)], [true, true, true]);
    check('it never writes any file (no switch, no deals file)', /writeFileSync|appendFileSync|mkdirSync|unlinkSync/.test(src), false);
    check('the deals proof is gone: no deals mode, no entered file, no Accepted Offer target, no restore, no status written', [/deals|ENTERED_FILE|TO_ACCEPTED|TO_PREP|TO_ACTIVE|restored/i.test(src.replace(/\/\*[\s\S]*?\*\//g, '')), /stage-prove-deals/.test(src.replace(/\/\*[\s\S]*?\*\//g, ''))], [false, false]);
  }

  console.log('\n' + pass + ' passed' + (fail ? ', ' + fail + ' failed' : ''));
  process.exit(fail ? 1 : 0);
})();
