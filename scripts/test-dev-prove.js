/* ============================================================
   The proof for starting a development's Asana project (helper/dev-prove.js, R12). Asana is a stand-in here, the numbers are made up and
   the app's home is this test's own folder: the proof itself is never run by a test.
     node scripts/test-dev-prove.js
   ============================================================ */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
process.env.GVC_HELPER_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-devprove-'));
const orig = globalThis.fetch; let net = 0;
globalThis.fetch = async () => { net++; throw new Error('no network in this test'); };
const DP = require('../helper/dev-prove.js');

let pass = 0; const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}
const T = '999000000001', TEAM = '999000000002', ME = '999000000003', NEW = '999000000004', NOW = Date.parse('2026-12-22T12:00:00Z');
const ON = { on: false, markets: [], privacy: 'private_to_team', templates: { house: { gid: '999000000009', name: 'x' } } };

async function run(o) {
  o = Object.assign({ kind: 'house', template: T, team: TEAM }, o);
  const home = o.home || fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-devprove-')), said = [], sent = [], reads = [];
  if (o.file !== null) fs.writeFileSync(path.join(home, 'start-dev.json'), typeof o.file === 'string' ? o.file : JSON.stringify(o.file || ON));
  let t = NOW, looks = 0;
  const get = async (p, q) => {
    reads.push(p);
    if (o.away && o.away.test(p)) throw new Error('Asana couldn\'t be reached');
    if (p === '/users/me') return [{ gid: ME }];
    if (p === '/teams/' + TEAM) return [Object.assign({ gid: TEAM, visibility: 'secret' }, o.teamRow)];
    if (p === '/teams/' + TEAM + '/users') return o.members || [{ gid: ME }];
    if (p === '/teams/' + TEAM + '/projects') return (o.projects || []).map((n, i) => ({ gid: 'p' + i, name: n }));
    if (p === '/project_templates/' + T) return [Object.assign({ gid: T, name: 'Sample', team: { gid: TEAM }, requested_dates: [{ gid: '1', name: 'Start' }] }, o.tpl)];
    if (p === '/jobs/555') return [o.job ? o.job(++looks) : { gid: '555', status: ++looks < 3 ? 'in_progress' : 'succeeded', new_project: { gid: NEW } }];
    if (p === '/projects/' + NEW) return [Object.assign({ gid: NEW, name: sent[0][1].name, privacy_setting: 'private', team: { gid: TEAM }, members: [{ gid: ME }], followers: [{ gid: ME }], start_on: '2027-01-21', due_on: '2027-12-01' }, o.made)];
    if (p === '/projects/' + NEW + '/tasks') return o.tasks || [{ gid: 'a', assignee: null, due_on: '2027-02-01' }, { gid: 'b', assignee: null, due_on: null }];
    throw new Error('unexpected ' + p);
  };
  const instantiate = async (g, d) => { sent.push([g, d]); if (o.sendFails) throw o.sendFails; return { gid: '555', status: 'in_progress' }; };
  let r = null, err = null;
  try { r = await DP.prove({ kind: o.kind, template: o.template, team: o.team, cfg: { asana: { listings: { NJ: '999000000007' } } }, home, get, instantiate, say: x => said.push(x), now: () => t, sleep: async ms => { t += ms; } }); } catch (e) { err = e.message; }
  return { r, err, said: said.join('\n'), sent, reads, home, files: fs.readdirSync(home).sort() };
}

(async () => {
  const bad = a => { try { return DP.argsOf(a); } catch (e) { return 'refused'; } };
  check('the command line: a template, a team, and house or building', [bad([T, TEAM, 'house']), bad([T, TEAM]), bad([T]), bad([T, TEAM, 'shed']), bad(['x', TEAM, 'house']), bad([T, T, 'house']), bad([T, TEAM, 'house', 'more'])],
    [{ template: T, team: TEAM, kind: 'house' }, 'refused', 'refused', 'refused', 'refused', 'refused', 'refused']);

  let x = await run();
  check('clean: one send, private, named as a test, with the day', [x.err, x.r.ok, x.r.made, x.sent], [null, true, true, [[T, { name: 'Private test - Start a development (house)', team: TEAM, privacy_setting: 'private', is_strict: true, requested_dates: [{ gid: '1', value: '2027-01-21' }] }]]]);
  check('it says how long, who, the dates, the tasks, its privacy, and the privacy a real one gets', ['It took 15 seconds', '1 member', '2 tasks', '1 with a date', '2027-01-21', 'private_to_team', 'The proof was clean'].filter(w => x.said.indexOf(w) === -1), []);
  check('no whole number of Asana\'s is printed', [T, TEAM, ME, NEW].filter(g => x.said.indexOf(g) !== -1), []);
  check('nothing but its own mark is written', x.files, ['dev-prove-house.json', 'start-dev.json']);
  const again = await run({ home: x.home });
  check('a second run the same day is never sent', [/already sent today/.test(again.err), again.sent.length], [true, 0]);
  check('the building has a name and a mark of its own', await run({ kind: 'building', home: x.home, file: ON }).then(y => [y.sent[0][1].name, y.files]), ['Private test - Start a development (building)', ['dev-prove-building.json', 'dev-prove-house.json', 'start-dev.json']]);
  check('a template that asks for no date is sent none', (await run({ tpl: { requested_dates: [] } })).sent[0][1].requested_dates, undefined);

  const no = [];
  for (const [what, o, re] of [
    ['the team isn\'t private', { teamRow: { visibility: 'request_to_join' } }, /not private/], ['nobody says whether it is', { teamRow: { visibility: undefined } }, /not private/],
    ['two members', { members: [{ gid: ME }, { gid: '8' }] }, /2 members/], ['one, someone else', { members: [{ gid: '8' }] }, /someone else/], ['none', { members: [] }, /0 members/],
    ['the template is another team\'s', { tpl: { team: { gid: '7' } } }, /not in that team/], ['the real template', { file: Object.assign({}, ON, { templates: { house: { gid: T, name: 'x' } } }) }, /real template/],
    ['a switch file that can\'t be read', { file: '{ "on"' }, /can't be read/], ['a number the app works in', { team: '999000000007' }, /already works in/],
    ['a test is there already', { projects: ['private test - start a development (HOUSE)'] }, /already has/], ['Asana can\'t be read', { away: /projects$/ }, /reached/]
  ]) { const y = await run(o); if (!re.test(y.err || '') || y.sent.length || y.files.some(f => /prove/.test(f))) no.push([what, y.err, y.sent.length, y.files]); }
  check('refused before anything is sent', no, []);
  check('no switch file is fine: there is no real template to mistake it for, and it says the privacy isn\'t known', await run({ file: null }).then(y => [y.err, y.r && y.r.ok, /no privacy value/.test(y.said)]), [null, true, true]);

  const dirty = [];
  for (const [what, o, re] of [['another member', { made: { members: [{ gid: ME }, { gid: '8' }] } }, /2 members/], ['another follower', { made: { followers: [{ gid: '8' }] } }, /follow/], ['not private', { made: { privacy_setting: 'private_to_team' } }, /not private/],
    ['a task given to someone', { tasks: [{ gid: 'a', assignee: { gid: '8' } }] }, /1 task is given to someone/], ['no tasks', { tasks: [] }, /no tasks/], ['another team', { made: { team: { gid: '7' } } }, /another team/]]) {
    const y = await run(o); if (y.err || y.r.ok || !y.r.made || !re.test(y.said) || !/NOT clean/.test(y.said)) dirty.push([what, y.err, y.said]);
  }
  check('made, but not clean', dirty, []);
  x = await run({ sendFails: Object.assign(new Error('Asana answered 400'), { status: 400 }) });
  check('refused by Asana: said, not made, sent once', [x.r.ok, x.r.made, x.sent.length, /Asana refused/.test(x.said)], [false, false, 1, true]);
  x = await run({ sendFails: new Error('reset') });
  check('no answer: it may have been made, look before another run', [x.r.ok, x.r.made, x.sent.length, /may have been made/.test(x.said)], [false, null, 1, true]);
  x = await run({ job: () => ({ gid: '555', status: 'failed' }) });
  check('the job fails', [x.r.ok, /says it failed/.test(x.said), x.sent.length], [false, true, 1]);
  x = await run({ job: () => ({ gid: '555', status: 'in_progress' }) });
  check('it never ends: given up after half an hour, never sent again', [x.r.ok, x.r.made, /still making it after 30 minutes/.test(x.said), x.sent.length], [false, null, true, 1]);

  const src = fs.readFileSync(path.join(__dirname, '..', 'helper', 'dev-prove.js'), 'utf8');
  check('it holds no address of Asana\'s and no writing of its own', /app\.asana\.com|asanaCall|'(POST|PUT|DELETE)'|supabase\.js|mkdir/.test(src), false);
  check('nothing went out to the network', net, 0);
  globalThis.fetch = orig;
  failures.forEach(f => console.log('  FAIL ' + f));
  console.log(pass + ' passed' + (failures.length ? ', ' + failures.length + ' failed' : ''));
  process.exit(failures.length ? 1 : 0);
})().catch(e => { console.log('  FAIL ' + (e.stack || e)); process.exit(1); });
