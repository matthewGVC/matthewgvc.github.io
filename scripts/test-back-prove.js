/* ============================================================
   The bring-back proof on the test listing (helper/back-prove.js; R3c, D165).
     node scripts/test-back-prove.js
   Asana is a made-up stand-in here: nothing leaves this PC, and the desktop app's home is a folder of this test's own.
   The proof itself is NEVER run by this test or by anything but a person, after Matt has been told.
   ============================================================ */
const fs = require('fs'), path = require('path'), os = require('os');
const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-back-prove-'));
process.env.GVC_HELPER_HOME = HOME;
const BP = require('../helper/back-prove.js');
const AW = require('../helper/asana-write.js');
let pass = 0, fail = 0;
function check(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  ok ? pass++ : fail++;
  if (!ok) console.log('  FAIL ' + name + '\n      expected ' + JSON.stringify(want) + '\n      got      ' + JSON.stringify(got));
}

const T = BP.TASK, P = BP.PROJECT;
const OPTS = [['o-prep', 'In Prep to List'], ['o-act', '🟢 Active'], ['o-grave', '🪦 Graveyard'], ['o-ao', 'Accepted Offer']];
const SECS = [['s-leads', '👋 Leads'], ['s-prep', '🛠️ In Prep to List'], ['s-act', '🟢 Active'], ['s-ao', '🤝 Accepted Offer/Attorney Review'], ['s-grave', '🪦 Graveyard']];

/* a made-up Asana with the one task. o: { name, status, section, completed, noMember, failAdd: 'throw' | <status>, landsAnyway (a failed POST that did land),
   rule (default true: entering In Prep to List sets the status and makes ten subtasks assigned to people), failReads: [n, ...] (the nth GET of the task throws) }.
   Any call but the proof's own reads and writeStage's one write throws; a PUT never happens. */
function asana(o) {
  o = o || {};
  const st = { status: o.status === undefined ? '🪦 Graveyard' : o.status, section: o.section || '🪦 Graveyard', completed: !!o.completed,
    followers: [{ gid: 'u1', name: 'Owner Person' }], subtasks: [{ gid: 'k1', name: 'Old step', completed: false, assignee: { name: 'Pat' } }], stories: [] };
  const calls = [];
  let taskReads = 0;
  const copy = x => JSON.parse(JSON.stringify(x));
  const call = async (method, p, body) => {
    const bare = p.split('?')[0];
    calls.push(method + ' ' + p.replace(/^.*?(\/tasks\/|\/projects\/|\/sections\/)/, '$1'));
    if (method === 'GET' && bare === '/tasks/' + T) {
      taskReads++;
      if ((o.failReads || []).indexOf(taskReads) !== -1) throw new Error('Asana couldn\'t be reached');
      return { gid: T, name: o.name === undefined ? '1 Test St - 1A' : o.name, completed: st.completed, followers: copy(st.followers),
        memberships: o.noMember ? [] : [{ project: { gid: P }, section: { gid: (SECS.find(s => s[1] === st.section) || [])[0], name: st.section } }],
        custom_fields: [{ gid: 'cfS', name: 'Listing Status', resource_subtype: 'enum', enum_value: st.status ? { gid: 'x', name: st.status } : null, enum_options: OPTS.map(x => ({ gid: x[0], name: x[1], enabled: true })) }] };
    }
    if (method === 'GET' && bare === '/tasks/' + T + '/subtasks') return copy(st.subtasks);
    if (method === 'GET' && bare === '/tasks/' + T + '/stories') return copy(st.stories);
    if (method === 'GET' && bare === '/projects/' + P + '/sections') return SECS.map(s => ({ gid: s[0], name: s[1] }));
    const add = /^\/sections\/([^/]+)\/addTask$/.exec(bare);
    if (method === 'POST' && add && JSON.stringify(body) === JSON.stringify({ data: { task: T } })) {
      const land = () => {
        st.section = SECS.find(s => s[0] === add[1])[1];
        st.stories.push({ type: 'system', resource_subtype: 'section_changed' });
        if (o.rule !== false && st.section === '🛠️ In Prep to List') {
          st.status = 'In Prep to List';
          for (let i = 0; i < 10; i++) st.subtasks.push({ gid: 'n' + i, name: 'New step ' + i, completed: false, assignee: { name: i % 2 ? 'Ayuen' : 'Matt' } });
        }
      };
      if (o.failAdd) {
        if (o.landsAnyway) land();
        if (o.failAdd === 'throw') throw Object.assign(new Error('Asana couldn\'t be reached'), {});
        throw Object.assign(new Error('Asana answered ' + o.failAdd), { status: o.failAdd });
      }
      land();
      return {};
    }
    throw new Error('not a call the proof may make: ' + method + ' ' + bare);
  };
  return { st, calls, call, writes: () => calls.filter(c => !/^GET /.test(c)) };
}
const home = json => { const d = fs.mkdtempSync(path.join(HOME, 'h-')); if (json !== undefined) fs.writeFileSync(path.join(d, 'stage-write.json'), json); return d; };
const go = async (a, extra) => {
  const said = [], naps = [], o = Object.assign({ call: a.call, home: home(undefined), helperUp: async () => false, say: s => said.push(s), sleep: async ms => { naps.push(ms); } }, extra || {});
  let r = null, err = null;
  try { r = await BP.prove(o); } catch (e) { err = e.message; }
  return { r, err, said, naps, home: o.home, out: said.join('\n') };
};
const add = gid => 'POST /sections/' + gid + '/addTask';

(async () => {
  /* it cannot be pointed at another task */
  check('the task and project are the test listing\'s, fixed in the file; four looks', [BP.TASK, BP.PROJECT, BP.NAME, BP.LOOKS, BP.MOVE], ['1221427282771698', '1209188026968555', '1 Test St', [5, 15, 30, 60], 'back-prep']);
  const bad = argv => { try { return BP.modeOf(argv); } catch (e) { return /test listing only/.test(e.message) ? 'refused' : e.message; } };
  check('the command line takes nothing at all', [bad([]), bad(['again']), bad(['1209188026968555']), bad(['--task', '1'])], ['first', 'refused', 'refused', 'refused']);
  for (const k of ['task', 'taskGid', 'project', 'projectGid']) {
    const a = asana({}), x = await go(a, { [k]: '1200000000000001' });
    check('prove() given another ' + k + ' refuses and asks Asana nothing', [x.err, a.calls.length], ['This proof runs on the test listing only.', 0]);
  }
  for (const name of ['2 Other St - 4B', ' 1 Test St - 1A', '11 Test St', '']) {
    const a = asana({ name }), x = await go(a);
    check('a task whose name does not start with "1 Test St" (' + JSON.stringify(name) + ') is refused after the read, nothing written', [/is not the test listing/.test(x.err), a.writes()], [true, []]);
  }

  /* the guards */
  {
    let a = asana({}), x = await go(a, { home: home('{"on":true,"back":true}') });
    check('the proof refuses when the switch already says back, before Asana is asked anything', [/already says back/.test(x.err), a.calls.length], [true, 0]);
    a = asana({}); x = await go(a, { home: home('{"on":true}') });
    check('the switch at "on" alone does not stop it (the quiet take-off is on in real life)', [x.err, x.r && x.r.ok], [null, true]);
    a = asana({}); x = await go(a, { helperUp: async () => true });
    check('the proof refuses while the desktop app answers, before Asana is asked anything', [/desktop app is running/.test(x.err), a.calls.length], [true, 0]);
    a = asana({}); x = await go(a, { call: null });
    check('no Asana sign-in: refused', /no Asana sign-in/.test(x.err), true);
    a = asana({ completed: true }); x = await go(a);
    check('a completed test task is refused, nothing written', [/marked complete/.test(x.err), a.writes()], [true, []]);
    a = asana({ noMember: true }); x = await go(a);
    check('a test task outside the project is refused, nothing written', [/not in the NYC Listings project/.test(x.err), a.writes()], [true, []]);
    for (const [what, o] of [['Active', { status: '🟢 Active', section: '🟢 Active' }], ['a deal stage', { status: 'Accepted Offer', section: '🤝 Accepted Offer/Attorney Review' }], ['Leads', { status: null, section: '👋 Leads' }], ['the Graveyard by section but not by status', { status: '🟢 Active', section: '🪦 Graveyard' }]]) {
      a = asana(o); x = await go(a);
      check('a test task not in the Graveyard (' + what + ') is refused, nothing written', [/the proof moves it out of the Graveyard/.test(x.err) || /Nothing to prove/.test(x.err), a.writes()], [true, []]);
    }
    a = asana({ status: 'In Prep to List', section: '🛠️ In Prep to List' }); x = await go(a);
    check('a test task already in In Prep to List is "nothing to prove", nothing written', [/Nothing to prove/.test(x.err), a.writes()], [true, []]);
  }

  /* the proof: one move, four looks, the call log */
  {
    const a = asana({}), x = await go(a);
    check('exactly one write: the POST to the In Prep to List section, and no PUT at all', [a.writes(), a.calls.some(c => /^PUT/.test(c))], [[add('s-prep')], false]);
    check('four looks at 5, 15, 30 and 60 seconds after the move (the waits between them are 5, 10, 15 and 30 seconds)', [x.naps, x.r.looks.map(l => l.seconds)], [[5000, 10000, 15000, 30000], [5, 15, 30, 60]]);
    check('it passes: one move, the status Asana\'s rule set and the section are reported at each look', [x.r.ok, x.r.moved, x.r.notProven, x.r.mayHaveLanded, x.r.looks.map(l => [l.status, l.section])], [true, true, false, false, Array(4).fill(['In Prep to List', '🛠️ In Prep to List'])]);
    check('Asana\'s rule (ten new subtasks, with who each is assigned to) is reported for Matt and is never a failure', [x.r.looks[0].newSubtasks.length, x.r.looks[0].newSubtasks[0], x.r.found, /10 new subtask\(s\)/.test(x.out), /New step 0 \(Matt\)/.test(x.out), /New step 1 \(Ayuen\)/.test(x.out)], [10, { name: 'New step 0', assignee: 'Matt' }, [], true, true, true]);
    check('the output names the status Asana set, the story kinds and that the test listing keeps a second checklist; nothing is ticked or removed', [/At 60 s the status is In Prep to List/.test(x.out), /Stories by kind: section_changed 1/.test(x.out), /second checklist/.test(x.out), /nothing ticked or removed/.test(x.out), x.r.looks[3].ticked, x.r.looks[3].goneSubtasks], [true, true, true, true, [], []]);
    check('every read asks for who each subtask is assigned to and the stories\' subtypes (baseline and all four looks)', [a.calls.filter(c => /\/subtasks\?opt_fields=name,completed,assignee\.name$/.test(c)).length, a.calls.filter(c => /\/stories\?opt_fields=type,resource_subtype$/.test(c)).length], [5, 5]);
    check('the calls: the baseline (3 reads), the move (the task, the sections, the add), then 4 looks of 3 reads: 18 Asana calls', [a.calls.length, a.calls.filter(c => /^GET/.test(c)).length], [18, 17]);
    check('it makes no file in the desktop app\'s home: no switch, nothing', fs.readdirSync(x.home), []);
    const b = asana({ rule: false }), y = await go(b);
    check('if Asana\'s rule does not run, the looks say so (the status is still the old one) and the proof still passes: it is not the proof\'s to judge', [y.r.ok, y.r.looks.map(l => l.status), y.r.looks[0].newSubtasks.length], [true, Array(4).fill('🪦 Graveyard').map(() => '🪦 Graveyard'), 0]);
    check('nothing is ever ticked, removed, commented or completed by us', [a.writes().length, a.st.completed, a.st.stories.filter(s => s.type === 'comment').length], [1, false, 0]);
  }

  /* the pass test on the call log */
  {
    const g = (m, p) => ({ method: m, path: p });
    const move = AW.sectionAddPath('s-prep');
    check('the call log: reads and one move to the named section pass', BP.checkCalls([g('GET', '/a'), g('GET', '/b'), g('POST', move)], 's-prep').ok, true);
    check('the call log: an extra write, two moves, a PUT, a move to another section, or no move fails', [
      BP.checkCalls([g('GET', '/a'), g('POST', move), g('PUT', '/tasks/1')], 's-prep').ok, BP.checkCalls([g('POST', move), g('POST', move)], 's-prep').ok, BP.checkCalls([g('PUT', '/tasks/1')], 's-prep').ok,
      BP.checkCalls([g('POST', AW.sectionAddPath('s-act'))], 's-prep').ok, BP.checkCalls([g('GET', '/a')], 's-prep').ok, BP.checkCalls([g('POST', move)], undefined).ok, BP.checkCalls(null, 's-prep').ok], Array(7).fill(false));
  }

  /* after the one POST, whatever the answer, the looks are taken */
  {
    for (const [what, o, landsOk] of [['a refusal (403)', { failAdd: 403 }, false], ['a server error (503) that did not land', { failAdd: 503 }, false], ['no answer that did not land', { failAdd: 'throw' }, false]]) {
      const a = asana(o), x = await go(a);
      check(what + ': one POST only, the four looks are still taken, and the proof does not pass (the task did not move)', [a.writes(), x.r.looks.length, x.r.ok, x.r.moved, x.naps.length], [[add('s-prep')], 4, false, false, 4]);
      check(what + ': the output says it' + (o.failAdd === 403 ? ' was refused' : ' may have landed, and the looks decide'), [/was refused by Asana/.test(x.out), /MAY HAVE LANDED/.test(x.out), x.r.mayHaveLanded], o.failAdd === 403 ? [true, false, false] : [false, true, true]);
    }
    for (const fa of [503, 'throw']) {
      const a = asana({ failAdd: fa, landsAnyway: true }), x = await go(a);
      check('a ' + (fa === 503 ? '503' : 'lost answer') + ' to a POST that DID land: reported "may have landed", and the looks see the move, so the proof passes; still one POST, no second try',
        [x.r.mayHaveLanded, x.r.moved, x.r.ok, a.writes().length, x.r.looks[3].section], [true, true, true, 1, '🛠️ In Prep to List']);
    }
  }

  /* reads that fail, and a refusal before the POST */
  {
    let a = asana({ failReads: [1] }), x = await go(a);
    check('a failed baseline read is tried once more, and the proof goes on', [x.err, x.r.ok, a.writes().length], [null, true, 1]);
    a = asana({ failReads: [1, 2] }); x = await go(a);
    check('a baseline that fails twice ends as "not proven", with nothing written and no looks', [x.r.notProven, x.r.ok, a.writes(), x.r.looks.length, /Not proven: the first read/.test(x.out)], [true, false, [], 0, true]);
    // the third task read is the move's own; reads 4 onward are the looks (a look's first try is read 4 and 5 for its retry)
    a = asana({ failReads: [5] }); x = await go(a);
    check('a look whose first read fails is retried once and goes on', [x.r.notProven, x.r.looks.length, x.r.ok], [false, 4, true]);
    a = asana({ failReads: [5, 6] }); x = await go(a);
    check('a look that fails twice ends as "not proven, do not rerun: look at the task in Asana", after the one move', [x.r.notProven, x.r.ok, a.writes().length, /do not rerun: look at the task in Asana/.test(x.out), x.r.found.some(f => /do not rerun/.test(f))], [true, false, 1, true, true]);
    a = asana({ sections: undefined }); a.call = (inner => async (m, p, b) => (m === 'GET' && /sections$/.test(p.split('?')[0]) ? [{ gid: 's-act', name: '🟢 Active' }] : inner(m, p, b)))(a.call);
    x = await go(a);
    check('a refusal before the POST (the project has no In Prep to List section) stops with no looks and nothing written', [x.r.refused !== null, x.r.looks.length, a.writes(), x.r.ok, /REFUSED/.test(x.out)], [true, 0, [], false, true]);
    const none = asana({});
    check('a rerun is never automatic: one go makes one POST at most, whatever happens', [(await go(none)) && none.writes().length, (await go(asana({ failAdd: 503 }))).r.mayHaveLanded], [1, true]);
  }

  /* the file itself */
  {
    const src = fs.readFileSync(path.join(__dirname, '..', 'helper', 'back-prove.js'), 'utf8');
    check('it holds no Asana address, verb or path of its own: every request is asana-write.js\'s', [/asana\.com|https?:/.test(src), /\b(PUT|POST|PATCH|DELETE)\b|asanaCall/.test(src), /['"`]\/(tasks|sections|projects)/.test(src)], [false, false, false]);
    check('it reads no database and no command-line task', [/supabase|createClient/.test(src), src.split('process.argv').length - 1], [false, 1]);
    check('the gids appear once each, as the two constants', [/const TASK = '1221427282771698';/.test(src), /const PROJECT = '1209188026968555';/.test(src)], [true, true]);
    check('it never writes any file (it never writes the switch)', /writeFileSync|appendFileSync|mkdirSync|unlinkSync/.test(src), false);
    check('it asks the writer what the section move is (isSectionMove) and takes the move from the table, never a status', [/AW\.isSectionMove/.test(src), /MOVES\.of\(MOVE\)/.test(src), /MOVES\.of\('back-prep'\)|const MOVE = 'back-prep'/.test(src)], [true, true, true]);
    check('the one-writer pin: back-prove.js is not a file that changes Asana (only asana-write.js is)', fs.readdirSync(path.join(__dirname, '..', 'helper')).filter(f => f.endsWith('.js') && /app\.asana\.com/.test(fs.readFileSync(path.join(__dirname, '..', 'helper', f), 'utf8')) && /\b(PUT|POST|PATCH|DELETE)\b/.test(fs.readFileSync(path.join(__dirname, '..', 'helper', f), 'utf8'))), ['asana-write.js']);
  }

  console.log('\n' + pass + ' passed' + (fail ? ', ' + fail + ' failed' : ''));
  process.exit(fail ? 1 : 0);
})();
