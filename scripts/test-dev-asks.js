/* New development changed in Asana from the workspace: the shared rules and words (assets/js/dev-asks.js), then the desktop app's writer
   (helper/dev-asks.js) against a made-up Asana and database. Nothing live is read.   node scripts/test-dev-asks.js */
'use strict';
const D = require('../assets/js/dev-asks.js');
let pass = 0; const failures = [];
const check = (name, got, want) => { const g = JSON.stringify(got), w = JSON.stringify(want); if (g === w) pass++; else failures.push(name + '\n      expected ' + w + '\n      got      ' + g); };
const TODAY = '2026-12-31', bad = (k, v) => D.problem(k, v, TODAY);

/* ---------- 1. the rules and the words ---------- */
check('dates that are fine', [{ start: '2027-02-01', due: '2027-02-01' }, { start: null, due: '2027-02-05' }, { start: null, due: null }].map(v => bad('dates', v)), [null, null, null]);
check('dates that are not', [{ start: null, due: '2027-02-31' }, { start: '2027-02-06', due: '2027-02-05' }, { start: '2027-02-01', due: null }, { start: null, due: '2009-12-31' }, { start: null, due: '2037-01-01' }, { due: '2027-02-05', who: 'x' }].map(v => bad('dates', v)),
  ['That isn\'t a real date.', 'The start is after the due date.', 'A start needs a due date too.', 'Check the year of that date.', 'Check the year of that date.', D.SAID['bad value']]);
check('the last day allowed', bad('dates', { start: null, due: '2036-12-31' }), null);
check('a step that is fine', [bad('step', { name: 'Order tile', parentGid: '1' }), bad('step', { name: 'Order tile', section: '3. Construction', due: '2027-02-05' })], [null, null]);
check('a step that is not', [{ name: '  ', parentGid: '1' }, { name: 'x'.repeat(201), parentGid: '1' }, { name: 'a' }, { name: 'a', parentGid: '1', section: 's' }, { name: 'a', parentGid: '1', start: '2027-01-01' }].map(v => bad('step', v)),
  ['Give it a name.', 'That name is too long.', 'Choose what it goes under.', 'Choose what it goes under.', 'A start needs a due date too.']);
check('a house\'s lot', [null, 1, 2, 3, '1'].map(lot => bad('house', { lot })), [null, null, null, D.SAID['bad value'], D.SAID['bad value']]);
check('a house takes no address from the page', bad('house', { lot: 1, address: '1 Sample St' }), D.SAID['bad value']);
check('a line that is fine', [bad('line', { section: 'DD/Approvals' }), bad('line', { est: null }), bad('line', { units: 12, est: '2027-05-01' })], [null, null, null]);
check('a line that is not', [{}, { section: 'Leads' }, { units: 0 }, { units: 1.5 }, { units: '5' }, { units: 2001 }, { sellout: 1 }].map(v => !!bad('line', v)), [true, true, true, true, true, true, true]);
check('a new line', [bad('newline', { name: 'The Sample', state: 'FL', section: 'Imminent' }), bad('newline', { name: 'The Sample', state: 'NYC', section: 'Imminent' }), bad('newline', { name: 'The Sample', state: 'NJ' })],
  [null, 'Choose New Jersey or Florida.', 'Choose where it is in the pipeline.']);
check('a kind nobody knows', bad('price', {}), D.SAID['bad value']);

check('the database\'s refusals, the longer one first', [D.said({ message: 'not your market' }), D.said('not allowed'), D.said({ status: 400, message: 'boom' })], [D.SAID['not your market'], D.SAID['not allowed'], 'It couldn\'t be sent. Try again.']);
check('somebody else\'s change is on its way: this one wasn\'t sent, and it says so', /yours wasn't sent/.test(D.said({ message: 'busy' })), true);
check('a sign-in the server turned down: it says so, never "try again" alone', /^It wasn't sent: your sign-in had run out/.test(D.said({ status: 401, message: 'JWT expired' })), true);
check('signed out: nothing was sent, and it says why', D.said(Object.assign(new Error('Sign in again.'), { signIn: true })), 'Sign in again.');
{ const n = (a, b, t, u) => D.near(a, b, t, u);
  check('one place, typed two ways', [n('12 1st Ave', '12 First Ave'), n('100 Highway #35', '100 Highway 35'), n('The 1st Residences', '1st Residences'), n('Haven', 'Haven', 'Seabright', 'Sea Bright'), n('Neptune', 'Neptune', 'Neptune', 'Neptune Township'), n('304 Union Ave', '304 Union Ln'), n('Covesail Marina', 'Cove Sail Marina'), n('12-14 Oak St', '12-14 Oak Street'), n('Harbor Club', 'Harbor Club (Phase 2)'), n('Le Rêve', 'Le Reve', 'Boca', 'Boca Raton'), n('Le Rêve', 'Le Reve', 'Delray', 'Delray Beach'), n('1st Avenue', 'First Ave'), n('Harbor Club Phase II', 'Harbor Club - Phase-2'), n('100 Rt. #35', '100 Rt. 35'), n('North End', 'N End'), n('12 Oak St Red Bank', '12 Oak St'), n('Oak House - 12 Oak St', '12 Oak Street'), n('12 Oak St', '🚧 12 Oak St')], Array(18).fill(true));
  check('a run of numbers, a town with no comma, one road, one saint', [n('12-14 Oak St', '12 Oak St'), n('12 Oak St', '12 Oak Street Rumson', 'Rumson', 'Rumson'), n('100 Hwy 35', '100 Route 35'), n('12 Saint James Pl', '12 St. James Pl'), n('Saint Andrews', 'St. Andrews'), n('12-14 Oak St', '16 Oak St'), n('100 Hwy 35', '100 Route 36')], [true, true, true, true, true, false, false]);
  check('two places', [n('Harbor Club (Phase 1)', 'Harbor Club (Phase 2)'), n('100 Ocean Ave - Phase 1', '100 Ocean Ave - Phase 2'), n('Haven', 'Haven', 'Sea Bright', 'Sea Girt'), n('Haven', 'Haven', 'Brielle', 'Belmar'), n('100 Highway 35', '100 Highway 36'), n('12 1st St', '12 2nd St'), n('North End', 'South End'), n('The', '()'), n('1', '2'), n('12 Oak St - 1', '12 Oak St - 2'), n('12 Oak Hill Rd', '12 Oak St'), n('Oak House - 12 Oak St', '12 Oak St', 'Brick', 'Rumson')], Array(12).fill(false)); }
check('no answer to the ask itself: it may have gone', [D.said({ status: 502, message: 'x' }), D.said(new Error('Failed to fetch'))].map(x => /may have been sent/.test(x)), [true, true]);
check('pressed with no internet, or the line down before it went: nothing was sent, so never "it may have been"', [Object.assign(new Error('You\'re offline. Connect to the internet, then try again.'), { reach: true, unsent: true }), Object.assign(new Error('x'), { unsent: true }), Object.assign(new Error('We couldn\'t reach the workspace.'), { reach: true })].map(e => D.said(e)),
  ['You\'re offline. Connect to the internet, then try again.', 'It couldn\'t be sent. Try again.', 'No answer came back, so it may have been sent. Load the page again to see.']);
check('a line that is a listing\'s own task says its listing changes too', [/listing too\.$/.test(D.question('line', { listing: true })), /listing/.test(D.question('line'))], [true, false]);
check('the 50 stop is said in its own words, and never as "it may have been changed"', [D.failed('dates', 'that would tell 60 people at once, and the limit is 50. Nothing was changed'), D.failed('dates', D.SAY.unsent)], ['Not saved: that would tell 60 people at once, and the limit is 50. Nothing was changed.', 'Not saved: it couldn\'t be sent. Nothing was changed. Tell Matt.']);
check('a failure: only our own sentences are shown', [D.failed('dates', D.SAY.changed), D.failed('step', D.SAY.there), D.failed('line', 'HTTP 500 at /tasks/1')],
  ['Not saved: Asana has something newer. Nothing was changed.', 'Not added: it is in Asana already. Nothing was added.', 'Asana did not answer, so it may have been changed. Check Asana.']);
check('a line leaving the open list says so', [D.question('line', { section: 'Graveyard' }), D.question('line', { section: 'Active' })],
  ['Move this to Graveyard in Asana\'s pipeline list? It leaves the open list here.', 'This changes Asana\'s pipeline list.']);
check('a development\'s line leaving says the development stays', D.question('line', { section: 'Closed', dev: true }), 'Move this to Closed in Asana\'s pipeline list? Its development stays on this page.');
check('a line that may be a listing\'s, when that couldn\'t be read, says so', /If it is a listing's own task/.test(D.question('line', { listing: 'maybe' })), true);
check('a house whose line is used says what its title becomes', [/If its title isn't the address, it becomes 12 Oak St\. /.test(D.question('house', { line: true, name: '12 Oak St' })), /becomes/.test(D.question('house', { name: '12 Oak St' }))], [true, false]);
check('a house says who hears of it, with a line and without', [true, false].map(line => /adds New Jersey's people to it, and they may get a notice\.$/.test(D.question('house', { line }))), [true, true]);
const words = Object.values(D.SAY).concat(Object.values(D.SAID), D.KINDS.map(k => D.question(k)), D.question('house', { line: true }));
check('no sentence says helper or DE, or uses a dash', words.filter(s => /helper|\bDE\b|[–—]/i.test(s)), []);

const sw = (detail, ago, ok) => ({ ok: ok !== false, detail, checked_at: new Date(1e12 - (ago || 0)).toISOString() }), has = (r, k, m) => D.switchHas(r, k, m, 1e12);
check('the switch', [has(sw('on:dates:NJ,dates:FL,step:NJ'), 'dates', 'FL'), has(sw('on:dates:NJ'), 'dates', 'FL'), has(sw('on:dates:NJ'), 'step', 'NJ'), has(sw('off'), 'dates', 'NJ'), has(sw('on:dates:NJ', 15 * 60000), 'dates', 'NJ'), has(sw('on:dates:NJ', 0, false), 'dates', 'NJ'), has(null, 'dates', 'NJ')],
  [true, false, false, false, false, false, false]);
check('the switch\'s word', [D.switchWord({ dates: ['NJ', 'FL'], line: ['NJ'] }), D.switchWord({}), D.switchWord({ dates: [] })], ['on:dates:NJ,dates:FL,line:NJ', 'off', 'off']);

const T = (gid, name, o) => Object.assign({ gid, name, parentGid: null, section: '3. Construction', completed: false }, o);
check('where a new step can go: each section, then its phases, finished ones last', D.phasesOf({ tasks: [T('1', 'Deed', { section: '1. Purchase / Acquisition' }), T('2', 'Demolition', { completed: true }), T('3', 'Framing'), T('4', 'Permit', { parentGid: '2', section: null }), T('5', 'Walls', { parentGid: '3', section: null }), T('6', 'Punch list')] }),
  [{ label: 'Purchase / Acquisition', section: '1. Purchase / Acquisition' }, { label: 'Construction', section: '3. Construction' }, { label: 'Framing', parentGid: '3', section: '3. Construction' }, { label: 'Demolition', parentGid: '2', section: '3. Construction' }]);
check('no schedule: nowhere', [D.phasesOf(null), D.phasesOf({ tasks: [] })], [[], []]);
check('a house\'s name', [D.houseName('315 Forman Ave', 2), D.houseName(' 12  Sample St ', null)], ['315 Forman Ave (House 2)', '12 Sample St']);
check('one town, however it is written, is one place; two towns are two', [['Mt Laurel', 'Mount Laurel'], ['Mt. Laurel, NJ', 'Mount Laurel Township'], ['Delray', 'Delray Beach'], ['Wall Twp', 'Wall Township'], ['', 'Mount Laurel'], ['Mt Laurel', 'Mt Holly'], ['Rumson', 'Red Bank']].map(t => !!D.near('12 Oak St', '12 Oak Street', t[0], t[1])), [true, true, true, true, true, false, false]);
check('one name, whatever its capitals and spaces', [D.sameName('Order  Tile ', 'order tile'), D.sameName('Order tile', 'Order tiles')], [true, false]);

/* ---------- 2. the desktop app's writer: dates and new steps ---------- */
const fs = require('fs'), os = require('os'), path = require('path');
const { createWriter, ON, OFF_FILE, CAPS } = require('../helper/dev-asks.js');
const NOW = Date.parse('2026-12-31T20:00:00.000Z'), ALL = { dates: ['NJ', 'FL'], step: ['NJ', 'FL'], house: ['NJ'], line: ['NJ', 'FL'], newline: ['NJ', 'FL'] };
const err = (status, m) => Object.assign(new Error(m || 'Asana answered ' + status), status ? { status } : {});

/* a made-up database: tables of plain rows, the few questions the writer asks of it */
function fakeDb(tables) {
  tables.members = tables.members || [{ name: 'Sam Ops', active: true, role: 'ops', markets: ['NJ', 'FL'] }]; (tables.dev_asks || []).forEach(a => { a.asked_by = a.asked_by || 'Sam Ops'; });
  const log = [], hit = (r, m) => Object.keys(m).every(k => String(r[k]) === String(m[k]));
  const db = { tables, log, fail: null, ready: () => true,
    async select(t, m, cols, o) {
      let rows = (tables[t] || []).filter(r => hit(r, m || {}));
      ((o && o.where) || []).forEach(w => { const x = /^status=in\.\((.*)\)$/.exec(w); if (!x) throw new Error('unknown filter ' + w); rows = rows.filter(r => x[1].split(',').indexOf(r.status) !== -1); });
      return JSON.parse(JSON.stringify(rows.slice(0, (o && o.limit) || 1000)));
    },
    async update(t, m, patch, o) { if (db.fail && db.fail(patch)) throw new Error('the database is away'); if (o && 'version' in o && db.clash && db.clash()) throw Object.assign(new Error('changed first'), { name: 'ConflictError' }); log.push([t, patch]); return (tables[t] || []).filter(r => hit(r, m)).map(r => JSON.parse(JSON.stringify(Object.assign(r, patch)))); },
    async upsert(t, rows, key) { log.push([t, rows[0]]); const T = tables[t] = tables[t] || [], h = T.find(x => x[key] === rows[0][key]); if (h) Object.assign(h, rows[0]); else T.push(Object.assign({}, rows[0])); return rows; } };
  return db;
}
/* a made-up Asana: tasks by gid. `sent` is every write; `answer(kind, body)` may throw in place of an answer, before or after the write lands */
/* like the real caller (asana-write.js asanaCall): a write nobody has labelled stops the test, and the count is asked before it goes. fans: followers a task has */
function strict(A) {
  A.fans = 1;
  const read = async p => (/dependents/.test(p) ? [] : { followers: Array.from({ length: A.fans }, (_, i) => ({ gid: 'f' + i })) });
  const wrap = f => { const made = t => { const c = async (m, at, body, until, again) => { if (m !== 'GET') { if (!t) { unlabelled.push(at); throw new Error('unlabelled write'); } try { await t({ method: m, path: at, body }, async p => { const r = await read(p); if (A.counted) { const f = A.counted; A.counted = null; f(); } return r; }); } catch (e) { e.notSent = true; throw e; } if (again && again.first) await again(); } return f(m, at, body); }; c.telling = made; return c; }; return made(); };
  A.call = wrap(A.call); A.post = wrap(A.post);
}
const unlabelled = [];
function fakeAsana(tasks, sections) {
  const A = { tasks, sent: [], reads: 0, onWrite: null, n: 900, down: false };
  const view = t => Object.assign({ start_on: null, due_on: null, due_at: null, completed: false, parent: null, memberships: [], num_subtasks: 0, resource_subtype: 'default_task', created_at: '2026-01-01T00:00:00.000Z' }, t);
  A.call = async (method, at, body) => {
    const g = /^\/tasks\/(\w+)(\/dependents)?/.exec(at);
    if (method === 'GET') { A.reads++; if (A.down) throw err(0, 'Asana couldn\'t be reached');
      if (g[2]) return Object.values(tasks).filter(t => (t.after || []).indexOf(g[1]) !== -1).map(view);
      if (!tasks[g[1]]) throw err(404); return view(tasks[g[1]]); }
    A.sent.push([method, at.split('?')[0], body]);
    const how = A.onWrite ? A.onWrite(method, body) : 'ok';
    if (typeof how === 'number') throw err(how);
    if (how !== 'lost') Object.assign(tasks[g[1]], body.data);
    if (how !== 'ok') throw err(0, 'no answer');
    if (A.after) A.after();
    return view(tasks[g[1]]);
  };
  A.post = async (method, at, body) => {
    A.sent.push([method, at.split('?')[0], body]);
    const how = A.onWrite ? A.onWrite(method, body) : 'ok'; if (typeof how === 'number') throw err(how);
    const gid = 'n' + (A.n++), d = body.data;
    if (how !== 'lost') tasks[gid] = { gid, name: d.name, parent: d.parent ? { gid: d.parent } : null, inSection: d.memberships && d.memberships[0].section, created_at: new Date(NOW).toISOString(), start_on: d.start_on || null, due_on: d.due_on || null };
    if (how !== 'ok') throw err(0, 'no answer');
    return { gid, name: d.name };
  };
  strict(A);
  A.list = async at => { A.reads++; if (A.down) throw err(0, 'Asana couldn\'t be reached'); let m;
    if ((m = /^\/projects\/(\w+)\/sections$/.exec(at))) return sections;
    if ((m = /^\/sections\/(\w+)\/tasks$/.exec(at))) { if (A.long) throw new Error('Asana sent more than 3 pages'); return Object.values(tasks).filter(t => t.inSection === m[1]).map(view); }
    if ((m = /^\/tasks\/(\w+)\/subtasks$/.exec(at))) return Object.values(tasks).filter(t => t.parent && t.parent.gid === m[1]).map(view);
    throw new Error('unknown list ' + at); };
  return A;
}
const homes = [];
function set(o) {
  o = o || {};
  const inP = [{ project: { gid: 'P' } }];
  const A = fakeAsana(Object.assign({ a: { gid: 'a', name: 'Framing', due_on: '2027-01-05', memberships: inP }, ph: { gid: 'ph', name: 'Shell', memberships: inP, num_subtasks: 1 }, k: { gid: 'k', name: 'Walls', parent: { gid: 'ph' } } }, o.tasks), [{ gid: 's3', name: '3. Construction' }, { gid: 's1', name: '1. Purchase' }]);
  const dev = Object.assign({ id: 'D', market: 'NJ', archived_at: null, asana_project_gid: 'P', schedule: { tasks: [{ gid: 'a', parentGid: null }, { gid: 'ph', parentGid: null }, { gid: 'k', parentGid: 'ph' }] } }, o.dev);
  const db = fakeDb({ dev_projects: [dev], dev_asks: (o.asks || []).map((a, i) => Object.assign({ id: 'q' + i, kind: 'dates', market: 'NJ', dev_project_id: 'D', task_gid: 'a', label: 'Framing', status: 'waiting', asked_at: new Date(NOW - 5000).toISOString(), sent_at: null }, a)), sync_state: [] });
  const home = o.home || fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-dev-asks-')); if (!o.home) homes.push(home);
  const logs = []; let at = NOW;
  const w = createWriter({ db, call: A.call, post: A.post, list: A.list, home, on: o.on || ALL, now: () => new Date(at), sleep: async () => {}, log: m => logs.push(m) });
  return { A, db, home, w, logs, tick: ms => { at += ms; }, row: i => db.tables.dev_asks[i || 0], put: a => db.tables.dev_asks.push(Object.assign({ id: 'q' + db.tables.dev_asks.length, asked_by: 'Sam Ops', market: 'NJ', dev_project_id: 'D', status: 'waiting', asked_at: new Date(at).toISOString(), sent_at: null }, a)) };
}
const V = { start: '2027-02-01', due: '2027-02-05' }, SEEN = { start: null, due: '2027-01-05' };
const end = r => [r.status, r.error || null, r.result || null], count = (s, k) => { try { return JSON.parse(fs.readFileSync(path.join(s.home, 'dev-asks-' + k + '.json'), 'utf8')).n; } catch (e) { return null; } };
const go = async o => { const s = set(o); await s.w.run(); return s; };

(async () => {
  let s = await go({ asks: [{ value: V, seen: SEEN }] });
  check('dates: one write, with only the two dates', s.A.sent, [['PUT', '/tasks/a', { data: { start_on: '2027-02-01', due_on: '2027-02-05' } }]]);
  check('...done, with what Asana holds; the stamp went first; the count is one', [end(s.row()), !!s.row().sent_at, count(s, 'dates')], [['done', null, { moved: [], overlap: [], start: '2027-02-01', due: '2027-02-05' }], true, 1]);
  s = await go({ asks: [{ value: { start: null, due: null }, seen: SEEN }] }); check('dates cleared: both sent as blank', s.A.sent[0][2], { data: { start_on: null, due_on: null } });
  s = await go({ asks: [{ value: V, seen: { start: null, due: '2027-01-04' } }] });
  check('Asana has something newer: nothing sent, and the row says what', [s.A.sent, end(s.row()), count(s, 'dates')], [[], ['failed', D.SAY.changed, { start: null, due: '2027-01-05' }], null]);
  s = await go({ asks: [{ value: { start: null, due: '2027-01-05' }, seen: { start: null, due: '2026-12-01' } }] }); check('it is that already: done, nothing sent', [s.A.sent, s.row().status], [[], 'done']);
  const stops = { 'done in Asana': [{ completed: true }, D.SAY.done], 'a phase now': [{ num_subtasks: 2 }, D.SAY.phase], 'a time of day': [{ due_at: '2027-01-05T17:00:00Z' }, D.SAY.timed], 'moved to another project': [{ memberships: [{ project: { gid: 'X' } }] }, D.SAY.wrong], 'moved under a step': [{ parent: { gid: 'ph' } }, D.SAY.wrong], 'a milestone with a start': [{ resource_subtype: 'milestone' }, D.SAY.no] };
  for (const n of Object.keys(stops)) { s = await go({ asks: [{ value: V, seen: SEEN }], tasks: { a: Object.assign({ gid: 'a', name: 'Framing', due_on: '2027-01-05', memberships: [{ project: { gid: 'P' } }] }, stops[n][0]) } }); check('a step that is ' + n + ': nothing sent', [s.A.sent, s.row().status, s.row().error], [[], 'failed', stops[n][1]]); }
  s = await go({ asks: [{ value: V, seen: SEEN, task_gid: 'zz' }] }); check('a step that is gone', [s.A.sent, s.row().error], [[], D.SAY.gone]);
  s = await go({ asks: [{ value: V, seen: SEEN }], dev: { archived_at: '2026-12-01' } }); check('an archived development', [s.A.sent, s.row().error], [[], D.SAY.wrong]);
  s = await go({ asks: [{ value: V, seen: { start: null, due: null }, task_gid: 'k' }] }); check('a step inside a phase', [s.A.sent.length, s.row().status], [1, 'done']);

  // whoever asked may have left the team, or the market, while it waited
  const who = async m => { const x = set({ asks: [{ value: V, seen: SEEN }] }); x.db.tables.members = m; await x.w.run(); return [x.A.sent.length, x.row().status, x.row().error, count(x, 'dates')]; }, M1 = { name: 'Sam Ops', active: true, role: 'ops', markets: ['NJ'] }, NOT = [0, 'failed', D.SAY.person, null];
  check('whoever asked: off the team, no longer active, another market, another role: nothing is sent', [await who([]), await who([Object.assign({}, M1, { active: false })]), await who([Object.assign({}, M1, { markets: ['FL'] })]), await who([Object.assign({}, M1, { role: 'agent' })])], [NOT, NOT, NOT, NOT]);
  check('an ops manager with one market and no list, as the database allows; another one market is not this one', [(await who([Object.assign({}, M1, { markets: null, market: 'NJ' })]))[1], (await who([Object.assign({}, M1, { markets: [], market: 'NJ' })]))[1], await who([Object.assign({}, M1, { markets: null, market: 'FL' })]), await who([Object.assign({}, M1, { markets: ['FL'], market: 'NJ' })])], ['done', 'done', NOT, NOT]);
  check('...and an ops manager in this market, an admin and the owner still can', (await Promise.all([M1, Object.assign({}, M1, { role: 'admin', markets: null }), Object.assign({}, M1, { role: 'owner', markets: null })].map(m => who([m])))).map(x => x[1]), ['done', 'done', 'done']);

  // what Asana confirmed is on the kept schedule and its open work at once
  const kept = [{ gid: 'a', name: 'Framing', section: '3. Construction', parentGid: null, startOn: null, dueOn: '2027-01-05', completed: false }, { gid: 'c', name: 'Windows', section: '3. Construction', parentGid: null, startOn: null, dueOn: '2027-03-01', completed: false }];
  const KD = () => ({ version: 4, overview: { open: [{ label: 'Framing', on: '2027-01-05' }], lastDone: '2026-12-01' }, schedule: { tasks: JSON.parse(JSON.stringify(kept)) } });
  s = set({ asks: [{ value: V, seen: SEEN }], dev: KD(), tasks: { c: { gid: 'c', name: 'Windows', due_on: '2027-03-01', after: ['a'] } } }); s.A.after = () => { s.A.tasks.c.due_on = '2027-03-08'; }; await s.w.run();
  let dv = s.db.tables.dev_projects[0];
  check('the kept schedule and its open work have the new day, and the day of the step Asana moved', [dv.schedule.tasks.map(t => [t.gid, t.startOn, t.dueOn]), dv.overview], [[['a', '2027-02-01', '2027-02-05'], ['c', null, '2027-03-08']],
    { open: [{ label: 'Framing', on: '2027-02-05', section: '3. Construction' }, { label: 'Windows', on: '2027-03-08', section: '3. Construction' }], lastDone: '2026-12-01', steps: { done: 0, total: 2 }, askedAt: dv.overview.askedAt }]);
  check('...and when that was, so a read that began before it leaves it alone', Date.parse(dv.overview.askedAt) >= NOW, true);
  { const d1 = w => w.db.tables.dev_projects[0], CD = () => { const k = KD(); k.schedule.tasks[0].name = 'Certificate of Occupancy'; k.overview.asanaOpen = { tco: '2027-01-05', permits: '2027-01-05' }; return k; };
    let k = set({ asks: [{ value: V, seen: SEEN }], dev: CD() }); await k.w.run(); check('the completion date shown moves with the certificate of occupancy, and nothing else does', d1(k).overview.asanaOpen, { tco: '2027-02-05', permits: '2027-01-05' });
    { const two = CD(); two.schedule.tasks.push({ gid: 'z', name: 'TCO', section: '3. Construction', parentGid: null, startOn: null, dueOn: '2027-06-01', completed: false }); k = set({ asks: [{ value: V, seen: SEEN }], dev: two }); await k.w.run(); check('...two open steps of such a name: the next read says which counts', [d1(k).schedule.tasks[0].dueOn, d1(k).overview.asanaOpen.tco], [V.due, '2027-01-05']); }
    k = set({ asks: [{ value: V, seen: SEEN }], dev: KD() }); await k.w.run(); check('...a step that isn\'t it leaves that alone', 'asanaOpen' in d1(k).overview, false);
    k = set({ asks: [{ value: V, seen: SEEN }], dev: KD() }); Object.assign(k.A.tasks.a, { start_on: V.start, due_on: V.due }); await k.w.run(); check('Asana has the day asked for already: nothing sent, and our copy has it too', [k.row().status, k.A.sent.length, d1(k).schedule.tasks[0].dueOn], ['done', 0, V.due]);
    k = set({ asks: [{ value: V, seen: SEEN }], dev: KD() }); Object.assign(k.A.tasks.a, { start_on: null, due_on: '2027-04-01' }); await k.w.run(); check('Asana has something newer: our copy has that', [k.row().error, k.A.sent.length, d1(k).schedule.tasks[0].dueOn], [D.SAY.changed, 0, '2027-04-01']);
    k = set({ asks: [{ value: V, seen: SEEN, status: 'working', sent_at: new Date(NOW).toISOString() }], dev: KD() }); Object.assign(k.A.tasks.a, { start_on: V.start, due_on: V.due }); await k.w.run(); check('settled by reading after a restart: our copy has it', [k.row().status, d1(k).schedule.tasks[0].dueOn], ['done', V.due]); }
  s = set({ asks: [{ value: V, seen: SEEN }], dev: KD() }); let clashes = 1; s.db.clash = () => clashes-- > 0; await s.w.run(); check('...somebody else saved the row first: read again, and saved', [s.row().status, s.db.tables.dev_projects[0].schedule.tasks[0].dueOn], ['done', '2027-02-05']);
  s = set({ asks: [{ value: V, seen: SEEN }], dev: KD() }); s.db.fail = x => 'schedule' in x; await s.w.run(); check('...the database refuses it: the change is still saved in Asana, and says so', [s.row().status, s.A.sent.length, s.db.tables.dev_projects[0].schedule.tasks[0].dueOn], ['done', 1, '2027-01-05']);
  s = set({ asks: [{ value: V, seen: { start: null, due: '2026-01-01' } }], dev: KD() }); await s.w.run(); check('...a change that was refused leaves it as it is', [s.row().status, s.db.tables.dev_projects[0].schedule.tasks[0].dueOn], ['failed', '2027-01-05']);
  s = set({ asks: [{ kind: 'step', task_gid: null, label: 'Order tile', value: { name: 'Order tile', section: '3. Construction', due: '2027-01-20' } }], dev: KD() }); await s.w.run(); dv = s.db.tables.dev_projects[0];
  check('a new step is on both, once', [s.row().status, dv.schedule.tasks.filter(t => t.name === 'Order tile').map(t => [t.section, t.parentGid, t.dueOn, t.completed]), dv.overview.open.map(x => x.label), dv.overview.steps.total], ['done', [['3. Construction', null, '2027-01-20', false]], ['Framing', 'Order tile', 'Windows'], 3]);

  const later = { b: { gid: 'b', name: 'Roof ', start_on: '2027-02-03', due_on: '2027-02-09', after: ['a'] }, c: { gid: 'c', name: 'Windows', due_on: '2027-03-01', after: ['a'] }, e: { gid: 'e', name: 'Old', due_on: '2026-01-01', completed: true, after: ['a'] } };
  s = set({ asks: [{ value: V, seen: SEEN }], tasks: later }); s.A.after = () => { s.A.tasks.c.due_on = '2027-03-08'; }; await s.w.run();
  check('later steps: the one Asana moved, and the one that now overlaps', [s.row().result.moved, s.row().result.overlap], [[{ gid: 'c', name: 'Windows', start: null, due: '2027-03-08' }], [{ gid: 'b', name: 'Roof' }]]);

  s = set({ asks: [{ value: V, seen: SEEN, status: 'working', sent_at: new Date(NOW - 9000).toISOString() }], tasks: Object.assign({}, later, { a: { gid: 'a', name: 'Framing', start_on: V.start, due_on: V.due, memberships: [{ project: { gid: 'P' } }] } }) }); await s.w.run();
  check('saved, then the app was restarted: what overlaps is still named, and that the rest wasn\'t watched', [s.row().status, s.row().result.overlap, s.row().result.unread, s.A.sent], ['done', [{ gid: 'b', name: 'Roof' }], true, []]);
  for (const st of [400, 403, 404, 429]) { s = set({ asks: [{ value: V, seen: SEEN }] }); s.A.onWrite = () => st; await s.w.run(); check('refused with ' + st + ': nothing changed, and the count is given back', [s.row().status, s.row().error, count(s, 'dates')], ['failed', { 400: D.SAY.no, 403: D.SAY.refused, 404: D.SAY.gone, 429: D.SAY.busy }[st], 0]); }
  s = set({ asks: [{ value: V, seen: SEEN }] }); s.A.onWrite = () => 'landed'; await s.w.run(); check('no answer, but it landed: done, and sent once', [s.row().status, s.A.sent.length], ['done', 1]);
  s = set({ asks: [{ value: V, seen: SEEN }] }); s.A.onWrite = () => 'lost'; await s.w.run(); check('no answer, and it isn\'t there yet: it may still land, so never "not saved"', [s.row().error, s.A.sent.length], [D.SAY.maybe, 1]);
  s = set({ asks: [{ value: V, seen: SEEN }], dev: { schedule: { tasks: [{ gid: 'a', parentGid: null, dueOn: '2027-01-05' }] } } }); s.A.onWrite = () => { Object.assign(s.A.tasks.a, { start_on: V.start, due_on: '2027-03-09' }); return 'lost'; }; await s.w.run();
    check('it landed, the answer was lost, and a teammate moved it on: never "nothing was changed", and our copy has theirs', [s.row().error, s.A.sent.length, s.row().result, s.db.tables.dev_projects[0].schedule.tasks[0].dueOn], [D.SAY.maybe, 1, { start: V.start, due: '2027-03-09' }, '2027-03-09']);
  s = set({ asks: [{ value: V, seen: SEEN }] }); s.A.onWrite = () => { s.A.down = true; return 'lost'; }; await s.w.run(); check('no answer, and Asana can\'t be read: check Asana', [s.row().error, s.A.sent.length], [D.SAY.maybe, 1]);
  s = set({ asks: [{ value: V, seen: SEEN }] }); s.A.down = true; await s.w.run(); check('Asana away from the start', [s.row().error, s.A.sent], [D.SAY.away, []]);
  s = set({ asks: [{ value: V, seen: SEEN }] }); s.db.fail = p => 'sent_at' in p; await s.w.run(); check('the stamp can\'t be saved: nothing sent', [s.A.sent, s.row().error, count(s, 'dates')], [[], D.SAY.ours, 0]);
  s = set({ asks: [{ value: V, seen: SEEN }] }); { const was = s.db.select; s.db.select = async (t, ...x) => { if (t === 'members') throw new Error('the database is away'); return was.call(s.db, t, ...x); }; } await s.w.run(); check('who asked can\'t be read: nothing sent, and it isn\'t called Asana\'s fault', [s.A.sent, s.row().error, count(s, 'dates')], [[], D.SAY.ours, null]);

  /* the last look: after the count, right before the write */
  for (const [n, ch, say] of [['its day moved', t => { t.due_on = '2027-01-20'; }, D.SAY.changed], ['marked done', t => { t.completed = true; }, D.SAY.done], ['given smaller steps', t => { t.num_subtasks = 2; }, D.SAY.phase], ['given a time', t => { t.due_at = '2027-01-05T17:00:00Z'; }, D.SAY.timed]]) {
    s = set({ asks: [{ value: V, seen: SEEN }] }); s.A.counted = () => ch(s.A.tasks.a); await s.w.run();
    check('a teammate got there between the read and the write, ' + n + ': nothing sent, the count handed back', [s.A.sent, s.row().status, s.row().error, count(s, 'dates')], [[], 'failed', say, 0]); }
  s = set({ asks: [{ value: V, seen: SEEN }] }); s.A.counted = () => { s.A.down = true; }; await s.w.run(); check('the last look gets no answer: nothing sent, and it says so', [s.A.sent, s.row().error, count(s, 'dates')], [[], D.SAY.away, 0]);

  /* the real caller, and Asana's "too busy": looked at again before the same write goes a second time */
  { const W = require('../helper/asana-write.js'), busy = async (change, early) => {
      const t = { gid: 'a', name: 'Framing', completed: false, start_on: null, due_on: '2027-01-05', due_at: null, num_subtasks: 0, parent: null, resource_subtype: 'default_task', followers: [{ gid: 'f' }], memberships: [{ project: { gid: 'P' } }] }, puts = [];
      const fetch = async (u, q) => { const ok = d => ({ ok: true, status: 200, json: async () => ({ data: d }) }); if (q.method === 'GET') { if (early && /dependents/.test(u)) early(t); return ok(/dependents/.test(u) ? [] : t); } puts.push(JSON.parse(q.body).data); if (puts.length === 1) { change(t); return { ok: false, status: 429, headers: { get: () => '0' } }; } Object.assign(t, puts[puts.length - 1]); return ok(t); };
      const s = set({ asks: [{ value: V, seen: SEEN }] }), call = W.asanaCall({ token: 'x', fetch, sleep: async () => {} });
      await createWriter({ db: s.db, call, post: call, list: s.A.list, home: s.home, on: ALL, now: () => new Date(NOW), sleep: async () => {}, log: () => {} }).run(); return [puts.length, s.row().status, s.row().error || null, t.due_on, count(s, 'dates')]; };
    check('too busy, then free: sent again and saved', await busy(() => {}), [2, 'done', null, '2027-02-05', 1]);
    check('too busy, and a teammate moved it meanwhile: theirs stays', await busy(t => { t.due_on = '2027-01-20'; }), [1, 'failed', D.SAY.changed, '2027-01-20', 0]);
    check('the real caller: a teammate moves it while who it could tell is counted: nothing is sent', await busy(() => {}, t => { t.due_on = '2027-01-20'; }), [0, 'failed', D.SAY.changed, '2027-01-20', 0]); }

  /* a new step */
  const N = { kind: 'step', task_gid: null, label: 'Order tile', value: { name: 'Order tile', parentGid: 'ph', due: '2027-02-05' } }, NS = { kind: 'step', task_gid: null, label: 'Punch list', value: { name: 'Punch list', section: '3. Construction' } };
  s = set({ asks: [N] }); s.db.fail = x => { if ('sent_at' in x) s.A.tasks.z = { gid: 'z', name: 'Order tile', parent: { gid: 'ph' } }; return false; }; await s.w.run(); check('a teammate added the same step meanwhile: no second one', [s.A.sent, s.row().error], [[], D.SAY.there]);
  s = await go({ asks: [N] }); check('a step under a phase: one POST, nothing else in it', [s.A.sent, end(s.row())], [[['POST', '/tasks', { data: { name: 'Order tile', parent: 'ph', due_on: '2027-02-05' } }]], ['done', null, { gid: 'n900' }]]);
  s = await go({ asks: [NS] }); check('a step in a section', s.A.sent[0][2], { data: { name: 'Punch list', projects: ['P'], memberships: [{ project: 'P', section: 's3' }] } });
  s = await go({ asks: [Object.assign({}, N, { value: { name: 'WALLS ', parentGid: 'ph' }, label: 'WALLS' })] }); check('there already: nothing added', [s.A.sent, s.row().error], [[], D.SAY.there]);
  s = await go({ asks: [Object.assign({}, N, { value: { name: 'x', parentGid: 'k' } })] }); check('a phase that sits under another now', [s.A.sent, s.row().error], [[], D.SAY.wrong]);
  s = await go({ asks: [Object.assign({}, NS, { value: { name: 'x', section: '9. Gone' } })] }); check('a section that is gone', [s.A.sent, s.row().error], [[], D.SAY.noPlace]);
  s = set({ asks: [NS] }); s.A.long = true; await s.w.run(); check('a list too long to check: nothing added', [s.A.sent, s.row().error], [[], D.SAY.long]);
  s = set({ asks: [N] }); s.A.onWrite = () => 'landed'; await s.w.run(); check('no answer, but it is there: done, sent once', [s.row().status, s.A.sent.length, s.row().result.gid], ['done', 1, 'n900']);
  s = set({ asks: [N] }); s.A.onWrite = () => { s.A.down = true; return 'landed'; }; await s.w.run(); check('no answer, can\'t look', s.row().error, D.SAY.maybeAdded);
  s.A.down = false; s.A.onWrite = null; s.tick(3600000); s.put(Object.assign({}, N)); await s.w.run(); check('asked again: found, not added twice', [s.row(1).status, s.row(1).result, s.A.sent.length], ['done', { gid: 'n900', found: true }, 1]);
  { const k = set({ asks: [N] }); k.A.onWrite = () => { k.A.down = true; return 'landed'; }; await k.w.run(); k.A.down = false; k.A.onWrite = null; k.tick(3600000); k.put(Object.assign({}, N, { value: { name: 'Order tile', section: '3. Construction' } })); await k.w.run();
    check('...even when it is asked for somewhere else, with no day this time', [k.row(1).result, k.A.sent.length], [{ gid: 'n900', found: true, otherDates: true }, 1]); }
  { const k = set({ asks: [N] }); k.A.onWrite = () => { k.A.down = true; return 'landed'; }; await k.w.run(); k.A.down = false; k.A.onWrite = null; k.tick(20 * 60000); k.put(N); await k.w.run();
    const was = [k.row(1).status, (k.row(1).result || {}).found]; k.tick(60000); k.put(Object.assign({}, N, { value: { name: 'Order tile', section: '3. Construction' } })); await k.w.run();
    check('found once already: the same name somewhere else, the same day, is another step', [was, k.row(2).status, (k.row(2).result || {}).found || false, k.A.sent.length], [['done', true], 'done', false, 2]); }
  { const k = set({ asks: [N] }); k.A.onWrite = () => { k.A.down = true; return 'landed'; }; await k.w.run(); k.A.down = false; k.A.onWrite = null; k.tick(25 * 3600000); k.put(Object.assign({}, N, { value: { name: 'Order tile', section: '3. Construction' } })); await k.w.run();
    check('a day later the same name somewhere else is another step: added', [k.row(1).status, k.row(1).result, k.A.sent.length], ['done', { gid: 'n901' }, 2]); }
  s.put(Object.assign({}, N, { value: { name: 'Order tile', parentGid: 'ph', due: '2027-03-09' } })); await s.w.run(); check('asked again with another day: found, and it says its dates are the last try\'s', [s.row(2).result, s.A.sent.length], [{ gid: 'n900', found: true, otherDates: true }, 1]);
  s = set({ asks: [N] }); s.A.onWrite = () => 'lost'; await s.w.run(); s.A.onWrite = null; s.A.tasks.z = { gid: 'z', name: 'Order tile', parent: { gid: 'ph' }, created_at: new Date(NOW + 3 * 3600000).toISOString() }; s.tick(4 * 3600000); s.put(Object.assign({}, N)); await s.w.run();
  check('a step somebody else made hours later is never taken for the lost one', [s.row(1).status, s.row(1).error, s.A.sent.length], ['failed', D.SAY.there, 1]);
  s = set({ asks: [N] }); s.A.onWrite = () => { s.A.down = true; return 'lost'; }; await s.w.run(); s.A.down = false; s.A.onWrite = null; s.put(Object.assign({}, N)); await s.w.run(); check('one that never landed is added on the second ask', [s.row(1).status, s.A.sent.length], ['done', 2]);

  for (const completed of [false, true]) {
    const k = set({ asks: [Object.assign({}, N, { status: 'working', sent_at: new Date(NOW - 8000).toISOString() })], dev: KD() }); k.A.tasks.z = { gid: 'z', name: 'Order tile', parent: { gid: 'ph' }, created_at: new Date(NOW - 7000).toISOString(), due_on: '2027-02-05', completed }; await k.w.run();
    check('a new step found after a restart, ' + (completed ? 'finished already: not kept as open' : 'still open: on our copy'), [k.row().status, k.row().result, k.db.tables.dev_projects[0].schedule.tasks.some(t => t.gid === 'z')], ['done', completed ? { gid: 'z', found: true } : { gid: 'z' }, !completed]);
  }
  /* the restart, the age, the switch, the caps */
  const half = (o, x) => go(Object.assign({ asks: [Object.assign({ status: 'working', started_at: new Date(NOW - 9000).toISOString() }, o)] }, x)), SENT = new Date(NOW - 8000).toISOString();
  s = await half({ value: V, seen: SEEN }); check('half done and never sent: failed, nothing sent, and Asana isn\'t blamed', [s.A.sent, s.row().error], [[], D.SAY.cut]);
  s = await half({ value: V, seen: SEEN, sent_at: SENT }); check('sent, no answer heard, and Asana is as it was', [s.A.sent, s.row().error], [[], D.SAY.maybe]);
  s = await half({ value: V, seen: SEEN, sent_at: SENT }, { tasks: { a: { gid: 'a', name: 'Framing', start_on: V.start, due_on: V.due } } }); check('sent, and it landed', [s.A.sent, s.row().status], [[], 'done']);
  s = await half({ value: V, seen: SEEN, sent_at: SENT }, { tasks: { a: { gid: 'a', name: 'Framing', start_on: null, due_on: '2027-03-09' } } }); check('sent, and Asana has a third date: it may have been saved first, so never "nothing was changed"', [s.A.sent, s.row().error, s.row().result], [[], D.SAY.maybe, { start: null, due: '2027-03-09' }]);
  s = await half(Object.assign({}, N, { sent_at: SENT })); check('a new step sent, and not there: may have been added', [s.A.sent, s.row().error], [[], D.SAY.maybeAdded]);
  s = await half(Object.assign({}, N, { sent_at: SENT }), { tasks: { t: { gid: 't', name: 'Order tile', parent: { gid: 'ph' }, created_at: SENT } } }); check('a new step sent, and there', [s.A.sent, s.row().result], [[], { gid: 't' }]);
  s = set({ asks: [{ status: 'working', value: V, seen: SEEN, sent_at: SENT }] }); s.A.down = true; await s.w.run(); check('Asana away: it waits', s.row().status, 'working'); s.A.down = false; await s.w.run(); check('...and is settled at the next look', s.row().status, 'failed');
  s = set({ asks: [{ value: V, seen: SEEN }] }); s.db.fail = p => p.status === 'done'; await s.w.run(); s.db.fail = null; await s.w.run(); check('the last save failed: settled by reading, sent once', [s.row().status, s.A.sent.length], ['done', 1]);
  s = await go({ asks: [{ value: V, seen: SEEN, asked_at: new Date(NOW - 600000).toISOString() }] }); check('ten minutes old: never sent', [s.A.sent, s.row().error], [[], D.SAY.old]);
  s = await go({ asks: [{ value: V, seen: SEEN }], on: {} }); check('switched off, nothing is read or sent', [s.A.sent, s.A.reads, s.row().error], [[], 0, D.SAY.dark]);
  check('what is on: dates and new steps in the two states that have developments, a New Jersey house\'s own task, and pipeline lines', ON, { dates: ['NJ', 'FL'], step: ['NJ', 'FL'], house: ['NJ'], line: ['NJ', 'FL'], newline: ['NJ', 'FL'] });
  await s.w.say(); check('...and says so once', [await s.w.say(), s.db.log.filter(x => x[0] === 'sync_state').map(x => [x[1].kind, x[1].ok, x[1].detail])], [false, [['dev-asks', true, 'off']]]);
  s = set({ asks: [{ value: V, seen: SEEN }], on: { dates: ['NJ'] } }); const word = async () => (await s.w.say() ? s.db.log[s.db.log.length - 1][1].detail : null), words2 = [await word(), await word()];
  s.tick(180000); words2.push(await word()); fs.writeFileSync(path.join(s.home, OFF_FILE), ''); words2.push(await word()); check('the word: when it changes, and every three minutes while on; the off file at once', words2, ['on:dates:NJ', null, 'on:dates:NJ', 'off']);
  await s.w.run(); check('with the off file nothing is sent', [s.A.sent, s.row().error], [[], D.SAY.dark]); fs.unlinkSync(path.join(s.home, OFF_FILE)); check('and without it, on again', await word(), 'on:dates:NJ');
  s = set({ asks: [{ value: V, seen: SEEN }] }); fs.writeFileSync(path.join(s.home, 'dev-asks-dates.json'), JSON.stringify({ day: '2026-12-31', n: CAPS.dates })); await s.w.run(); check('the day\'s cap', [s.A.sent, s.row().error], [[], D.SAY.cap]);
  s = set({ asks: [{ value: V, seen: SEEN }] }); fs.writeFileSync(path.join(s.home, 'dev-asks-dates.json'), '{'); await s.w.run(); check('a damaged count stops', [s.A.sent, s.row().error], [[], D.SAY.count]);
  s = set({ asks: [{ value: V, seen: SEEN, status: 'working', sent_at: new Date(NOW - 700000).toISOString(), asked_at: new Date(NOW - 700000).toISOString() }] }); s.A.down = true; await s.w.run(); check('half done for ten minutes and Asana still away: it ends, and says check Asana', [s.row().status, s.row().error], ['failed', D.SAY.maybe]);
  s = set({ asks: [{ value: V, seen: SEEN }, Object.assign({}, N)] }); await Promise.all([s.w.run(), s.w.run()]); check('two looks at once: each ask sent once', [s.A.sent.length, s.row(0).status, s.row(1).status], [2, 'done', 'done']);

  /* ---------- 3. a house's own task, and the pipeline's lines ---------- */
  const NJ = 'NJL', PIPE = 'PL', OPT = (...n) => n.map(name => ({ gid: 'o:' + name, name, enabled: true }));
  const FIELDS = { fst: ['Listing Status', 'enum', OPT('TJ New Dev', 'In Prep to List', 'Active')], fside: ['Deal Side', 'enum', OPT('List Side', 'Buy Side')], fsr: ['Sale/Rent', 'enum', OPT('For Sale', 'For Rent')], fstate: ['📍 State', 'enum', OPT('New Jersey', 'Florida')],
    ftown: ['📍 City/Hood', 'enum', OPT('Rumson', 'Brielle', 'Delray Beach')], ftype: ['ℹ️ Property Type', 'multi_enum', OPT('Single Family Home')], funits: ['# of Units', 'number'], fest: ['🗓️ Est. Listing Date', 'date'] };
  const ASANA = { listings: { NJ }, pipeline: PIPE, pipelineFields: { town: 'ftown', state: 'fstate', units: 'funits', estListing: 'fest' } };
  const SECS = { [NJ]: [['nd', '🏗️TJ New Dev'], ['prep', 'In Prep to List'], ['act', '🟢  Active']], [PIPE]: [['im', 'Imminent'], ['pa', 'Active'], ['gr', 'Graveyard'], ['cl', 'Closed']] };
  /* a made-up Asana with two projects: t.in = { project: section }, t.f = { field: value as written } */
  function two(tasks, o) {
    o = o || {}; const T = {}; tasks.forEach(t => { T[t.gid] = Object.assign({ in: {}, f: {}, created_at: '2026-01-01T00:00:00.000Z' }, JSON.parse(JSON.stringify(t))); });
    const X = { T, sent: [], how: null, down: false, n: 900 }, drop = o.drop || [];
    const word = (g, v) => (v === null || v === undefined ? null : FIELDS[g][1] === 'date' ? v.date : FIELDS[g][1] === 'number' ? String(v) : [].concat(v).map(x => x.replace(/^o:/, '')).join(', '));
    const view = t => ({ gid: t.gid, name: t.name, completed: !!t.completed, created_at: t.created_at, modified_at: '2026-12-31T20:00:01.000Z', memberships: Object.keys(t.in).map(p => ({ project: { gid: p }, section: { gid: t.in[p], name: SECS[p].find(s => s[0] === t.in[p])[1] } })),
      custom_fields: Object.keys(FIELDS).map(g => ({ gid: g, name: FIELDS[g][0], display_value: g === 'funits' && X.units && t.f[g] ? X.units : word(g, t.f[g]), number_value: FIELDS[g][1] === 'number' && t.f[g] !== undefined ? t.f[g] : null, date_value: FIELDS[g][1] === 'date' && t.f[g] ? { date: t.f[g].date } : null })) });
    const write = async (method, at, body) => {
      const p = at.split('?')[0], d = body.data; X.sent.push([method, p, d]); let m; const how = X.how ? X.how(method, p) : 'ok'; if (typeof how === 'number') throw err(how); let r = {};
      if (how !== 'lost') {
        if (p === '/tasks') { const t = T['n' + X.n] = { gid: 'n' + X.n++, name: d.name, in: {}, f: Object.assign({}, d.custom_fields), created_at: new Date(NOW).toISOString() }; d.memberships.forEach(z => { t.in[z.project] = z.section; }); r = { gid: t.gid, name: t.name }; }
        else if ((m = /^\/tasks\/(\w+)\/addProject$/.exec(p))) T[m[1]].in[d.project] = d.section;
        else if ((m = /^\/sections\/(\w+)\/addTask$/.exec(p))) T[d.task].in[PIPE] = m[1];
        else if ((m = /^\/tasks\/(\w+)$/.exec(p))) { if (d.name) T[m[1]].name = d.name; Object.assign(T[m[1]].f, d.custom_fields); r = view(T[m[1]]); }
        else throw new Error('unknown write ' + p);
      }
      if (how !== 'ok') throw err(0, 'no answer'); return r;
    };
    X.call = async (method, at, body) => { if (method !== 'GET') return write(method, at, body); if (X.down) throw err(0, 'away'); const g = /^\/tasks\/(\w+)/.exec(at)[1]; if (!T[g]) throw err(404); return view(T[g]); };
    X.post = write;
    X.list = async (at, q) => { if (X.down) throw err(0, 'away'); let m;
      if ((m = /^\/projects\/(\w+)\/tasks$/.exec(at))) return Object.values(T).filter(t => t.in[m[1]] && !(q.completed_since && t.completed)).map(view);
      if ((m = /^\/projects\/(\w+)\/sections$/.exec(at))) return SECS[m[1]].filter(s => (o.unnamed || []).indexOf(s[1]) === -1).map(s => ({ gid: s[0], name: s[1] }));
      if ((m = /^\/projects\/(\w+)\/custom_field_settings$/.exec(at))) return Object.keys(FIELDS).filter(g => drop.indexOf(g) === -1).map(g => ({ custom_field: { gid: g, name: FIELDS[g][0], resource_subtype: FIELDS[g][1], enum_options: FIELDS[g][2] } }));
      if ((m = /^\/sections\/(\w+)\/tasks$/.exec(at))) return Object.values(T).filter(t => Object.values(t.in).indexOf(m[1]) !== -1).map(view);
      throw new Error('unknown list ' + at); };
    strict(X); return X;
  }
  function world(tasks, asks, o) {
    o = o || {}; const X = two(tasks, o), home = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-dev-asks-')); homes.push(home);
    const base = { status: 'waiting', dev_project_id: 'D', market: 'NJ', asked_at: new Date(NOW - 5000).toISOString(), sent_at: null, task_gid: null };
    const db = fakeDb({ dev_projects: [Object.assign({ id: 'D', slug: '12-oak-st', label: '12 Oak St', market: 'NJ', archived_at: null, facts: {} }, o.dev)], dev_pipeline: o.lines || [], properties: o.props || [], sync_state: [], buy_side_answers: o.bought ? [{ task_gid: 'p1', ours: true }] : [], dev_asks: asks.map((a, i) => Object.assign({ id: 'q' + i }, base, a)) });
    const w = createWriter({ db, call: X.call, post: X.post, list: X.list, home, asana: ASANA, on: ALL, now: () => new Date(NOW), sleep: async () => {}, log: () => {} });
    return { X, db, home, w, row: i => db.tables.dev_asks[i || 0], put: a => db.tables.dev_asks.push(Object.assign({ id: 'q' + db.tables.dev_asks.length, asked_by: 'Sam Ops' }, base, a)) };
  }
  const play = async (t, a, o) => { const s = world(t, a, o); await s.w.run(); return s; };
  const H = (lot, address) => { address = address || '12 Oak St'; return { kind: 'house', label: D.houseName(address, lot), value: { lot, address, town: 'Rumson' } }; };
  const FULL = { fst: 'o:TJ New Dev', fside: 'o:List Side', fsr: 'o:For Sale', fstate: 'o:New Jersey', ftown: 'o:Rumson', ftype: ['o:Single Family Home'], funits: 1 };
  { const gone = { asana_gid: '77', dev_project_id: null, lot: null, gone_at: '2026-12-01' }, dev = { facts: { pipeline: [{ gid: '77' }] } };
    s = await play([], [H(null)], { dev, lines: [gone] }); check('its line was deleted in Asana: a task of its own, as if it never had one', [s.row().status, s.X.sent.length, (s.row().result || {}).used], ['done', 1, 'new']);
    s = await play([], [H(null)], { dev, lines: [Object.assign({}, gone, { gone_at: null })] }); check('...one that isn\'t marked gone here stops it', [s.row().status, s.X.sent.length], ['failed', 0]); }
  s = await play([], [H(null)]);
  check('a house with no line: one new task in both projects, and only the named fields', s.X.sent, [['POST', '/tasks', { name: '12 Oak St', projects: [NJ, PIPE], memberships: [{ project: NJ, section: 'nd' }, { project: PIPE, section: 'im' }], custom_fields: FULL }]]);
  check('...its answer, the board\'s line, the day\'s count', [end(s.row()), s.db.tables.dev_pipeline.map(l => [l.asana_gid, l.name, l.state, l.section, l.dev_project_id, 'read_at' in l]), count(s, 'new')], [['done', null, { gid: 'n900', link: 'https://app.asana.com/0/0/n900', used: 'new', townLeftOut: null }], [['n900', '12 Oak St', 'NJ', 'Imminent', 'D', false]], 1]);
  s = await play([], [Object.assign(H(2), { value: { lot: 2, address: '12 Oak St', town: 'Nowhere' } })]); check('a town Asana lacks is left out and named', [s.X.sent[0][2].name, 'ftown' in s.X.sent[0][2].custom_fields, s.row().result.townLeftOut], ['12 Oak St (House 2)', false, 'Nowhere']);

  const L1 = { gid: 'l1', name: 'Oak House', in: { [PIPE]: 'im' }, f: { fstate: 'o:New Jersey' } }, DEV1 = { label: 'Oak House', facts: { homes: 1, pipeline: [{ gid: 'l1', lot: null }] } };
  s = await play([L1], [H(null)], { dev: DEV1, lines: [{ asana_gid: 'l1', name: 'Oak House' }] });
  check('its pipeline line is used: added once, then named and only its blanks filled', s.X.sent, [['POST', '/tasks/l1/addProject', { project: NJ, section: 'nd' }], ['PUT', '/tasks/l1', { name: '12 Oak St', custom_fields: Object.assign({}, FULL, { fstate: undefined }) }]].map(x => JSON.parse(JSON.stringify(x))));
  check('...no second task, and the board\'s line has its name', [Object.keys(s.X.T), s.row().result.used, s.db.tables.dev_pipeline[0].name], [['l1'], 'line', '12 Oak St']);
  s = world([L1], [H(null)], { dev: DEV1 }); s.X.how = m => (m === 'PUT' ? 500 : 'ok'); await s.w.run(); check('added, but its details refused: half finished', [s.row().status, s.row().error], ['failed', D.SAY.half]);
  s.X.how = null; s.put(H(null)); await s.w.run(); check('...asked again: only the details', [s.row(1).status, s.X.sent.map(x => x[0] + ' ' + x[1])], ['done', ['POST /tasks/l1/addProject', 'PUT /tasks/l1', 'PUT /tasks/l1']]);
  // the review's cases: the finishing write is counted and stamped, and done only with the name and every detail there
  const HALF = () => Object.assign({}, L1, { in: { [PIPE]: 'im', [NJ]: 'nd' } });
  const TRIED = (error, was) => Object.assign(H(null), { status: 'failed', error: error || D.SAY.half, result: { was: was || 'Oak House' }, asked_at: new Date(NOW - 60000).toISOString() });
  s = await play([HALF()], [H(null), TRIED()], { dev: DEV1 }); check('finishing a half-done house counts for the day, and is stamped as sent', [s.row().status, count(s, 'new'), !!s.row().sent_at, s.X.sent.length], ['done', 1, true, 1]);
  s = world([HALF()], [H(null), TRIED()], { dev: DEV1 }); fs.writeFileSync(path.join(s.home, 'dev-asks-new.json'), JSON.stringify({ day: '2026-12-31', n: CAPS.new })); await s.w.run(); check('...and stops at the day\'s five', [s.X.sent, s.row().error], [[], D.SAY.cap]);
  const FULL1 = Object.assign({}, L1, { f: Object.assign({}, FULL, { ftown: undefined }) });
  s = world([FULL1], [H(null)], { dev: DEV1 }); s.X.how = m => (m === 'PUT' ? 400 : 'ok'); await s.w.run(); check('its name refused: never done, and the board keeps Asana\'s name', [s.row().status, s.row().error, s.X.T.l1.name], ['failed', D.SAY.half, 'Oak House']);
  s.X.how = null; s.put(H(null)); await s.w.run(); check('...asked again: its name and the rest are finished', [s.row(1).status, s.X.T.l1.name, s.X.T.l1.f.ftown], ['done', '12 Oak St', 'o:Rumson']);
  s.X.T.l1.name = '12 Oak St - The Cottage'; s.put(H(null)); await s.w.run(); check('finished, then renamed by a teammate: asked a third time, their name stays', [s.row(2).error, s.X.T.l1.name], [D.SAY.there, '12 Oak St - The Cottage']);
  s = world([L1], [H(null)], { dev: DEV1 }); s.X.how = m => (m === 'PUT' ? 500 : 'ok'); await s.w.run(); s.X.how = null; Object.assign(s.X.T.l1, { name: 'The Cottage', f: Object.assign({}, FULL) }); const sentThen = s.X.sent.length; s.put(H(null)); await s.w.run();
  check('left half done, then named and filled in by a teammate: nothing is sent', [s.row(1).error, s.X.T.l1.name, s.X.sent.length - sentThen], [D.SAY.there, 'The Cottage', 0]);
  // its name and the main details landed, one optional blank didn't: we said press it again to finish, so pressing again finishes it
  s = world([L1], [H(null)], { dev: DEV1 }); s.X.how = m => (m === 'PUT' ? 500 : 'ok'); await s.w.run(); s.X.how = null; Object.assign(s.X.T.l1, { name: '12 Oak St', f: Object.assign({}, FULL, { ftown: undefined }) }); const sentHalf = s.X.sent.length; s.put(H(null)); await s.w.run();
  check('half done with only its town blank: asked again, the town is filled in', [s.row(1).status, s.X.T.l1.f.ftown, s.X.sent.length - sentHalf], ['done', 'o:Rumson', 1]);
  s = await play([Object.assign(HALF(), { name: '12 Oak St', f: Object.assign({}, FULL, { ftown: undefined }) })], [H(null)], { dev: DEV1 }); check('there with a blank town, and no try of ours left half done: theirs, nothing sent', [s.row().error, s.X.sent], [D.SAY.there, []]);
  s = world([L1], [H(null)], { dev: DEV1 }); s.X.how = () => { s.X.down = true; return 'lost'; }; await s.w.run(); s.X.down = false; s.X.how = null; Object.assign(s.X.T.l1, { name: 'The Cottage', f: Object.assign({}, FULL) }); s.X.T.l1.in[NJ] = 'nd'; s.put(H(null)); await s.w.run();
  check('nothing landed, then a teammate added it: their name stays', [s.row(1).error, s.X.T.l1.name], [D.SAY.there, 'The Cottage']);
  s = world([L1], [H(null)], { dev: DEV1 }); s.X.how = m => { if (m !== 'PUT') return 'ok'; s.X.down = true; return 'lost'; }; await s.w.run(); check('no answer and no reading it back: said as not known, never as blank', s.row().error, D.SAY.maybeAdded);
  s = world([L1], [H(null)], { dev: DEV1 }); s.X.how = (m, p) => (/addProject/.test(p) ? 'landed' : 'ok'); await s.w.run(); check('no answer to the add, but it landed: finished', s.row().status, 'done');

  const TWO = { label: '304 Union Ln', slug: '304-union-ln', facts: { kind: 'sfh' } }, U = (gid, n, o) => Object.assign({ gid, name: '304 Union Ave (House ' + n + ')', in: { [PIPE]: 'im' }, f: {} }, o);
  const G1 = '1216663619002346', G2 = '1216663619002352', UH = n => H(n, '304 Union Ln');
  s = await play([U(G1, 1, { in: { [PIPE]: 'im', [NJ]: 'nd' }, f: Object.assign({}, FULL) }), U(G2, 2, { in: { [PIPE]: 'im', [NJ]: 'act' }, f: Object.assign({}, FULL, { fst: 'o:Active' }) })], [UH(1), UH(2)], { dev: TWO });
  check('found by its number though Asana says Ave and here says Ln; one that is Active is never moved', [s.X.sent, s.row(0).error, s.row(1).error], [[], D.SAY.there, D.SAY.there]);
  const near = async (t, lot, o) => { const x = await play(t, [H(lot)], o); return [x.X.sent.length, x.row().error]; }, IN = { [NJ]: 'nd' };
  /* two homes started from one pipeline line that says 2 homes: the line is both of theirs and stays as it is */
  const PAIR = { facts: { kind: 'sfh', homes: 2, pipeline: [{ gid: 'l2' }] } }, L2 = o => Object.assign({ gid: 'l2', name: '12 Oak St', in: { [PIPE]: 'im' }, f: { funits: 2 } }, o), ROW2 = units => [{ asana_gid: 'l2', dev_project_id: 'D', lot: null, units, gone_at: null }];
  s = await play([L2()], [H(1), H(2)], { dev: PAIR, lines: ROW2(2) });
  check('two homes from one line: each gets a task of its own, and the line is left alone', [s.row(0).status, s.row(1).status, s.X.sent.map(x => x[0] + ' ' + x[1] + ' ' + x[2].name), s.X.T.l2.name, Object.keys(s.X.T.l2.in)], ['done', 'done', ['POST /tasks 12 Oak St (House 1)', 'POST /tasks 12 Oak St (House 2)'], '12 Oak St', [PIPE]]);
  s.put(H(1)); await s.w.run(); check('...and asked again, no second one', [s.row(2).error, s.X.sent.length], [D.SAY.there, 2]);
  s = await play([L2()], [H(1)], { dev: PAIR, lines: ROW2(1) }); check('a line that doesn\'t say two homes: nothing sent, and the line is named', [s.X.sent, s.row().error, s.row().result.like.gid, s.row().result.like.name], [[], D.SAY.unclear, 'l2', '12 Oak St']);
  s = await play([L2({ in: { [PIPE]: 'im', [NJ]: 'nd' } })], [H(1)], { dev: PAIR, lines: ROW2(2) }); check('a line that is in the listings already may be one of the homes: a person looks', [s.X.sent, s.row().error, s.row().result.like.gid], [[], D.SAY.unclear, 'l2']);
  s = await play([L2(), { gid: 'z', name: '12 Oak St', in: { [PIPE]: 'im' } }], [H(2)], { dev: PAIR, lines: ROW2(2) }); check('another line there, not this development\'s: still stops, and names that one', [s.X.sent, s.row().error, s.row().result.like.gid], [[], D.SAY.unclear, 'z']);
  check('a run of numbers that holds this one, and our address with its town and no comma: a person looks (P2-12)', [await near([{ gid: 'x', name: '12-14 Oak St', in: IN }], null), await near([{ gid: 'x', name: '10-14 Oak St', in: { [PIPE]: 'im' } }], null), await play([{ gid: 'x', name: '12 Oak St', in: IN }], [H(null, '12 Oak Street Rumson')]).then(x => [x.X.sent.length, x.row().error]), await near([{ gid: 'x', name: '14-16 Oak St', in: IN }], null).then(x => x[0])], [[0, D.SAY.unclear], [0, D.SAY.unclear], [0, D.SAY.unclear], 1]);
  check('a task at that address in New Jersey\'s list: there already', [await near([{ gid: 'x', name: '12 Oak Street, Rumson', in: IN }], null), await near([{ gid: 'x', name: '12 Oak St (House 1)', in: IN }], 1), await near([{ gid: 'x', name: '12 Oak St - 1', in: IN }], 1), await near([{ gid: 'x', name: '12 Oak St House 1', in: { [NJ]: 'prep' } }], 1)], [[0, D.SAY.there], [0, D.SAY.there], [0, D.SAY.there], [0, D.SAY.there]]);
  check('one that can\'t be told apart, or an unlinked pipeline line there: ask Matt', [await near([{ gid: 'x', name: '12 Oak St', in: IN }], 1), await near([{ gid: 'x', name: '12 Oak St - 3B', in: IN }], null), await near([{ gid: 'x', name: '12 Oak St', in: { [PIPE]: 'im' } }], null)], [[0, D.SAY.unclear], [0, D.SAY.unclear], [0, D.SAY.unclear]]);
  check('the same number and name with another ending (Asana\'s Ave for a Ln): ask Matt, never a second', [await near([{ gid: 'x', name: '12 Oak Ave', in: IN }], null), await near([{ gid: 'x', name: '12 Oak Lane (House 1)', in: IN }], 1)], [[0, D.SAY.unclear], [0, D.SAY.unclear]]);
  const likeOf = async (o, t) => (await play([Object.assign({ gid: '55', name: '12 Oak Ave', in: IN }, t)], [H(null)], o)).row().result;
  check('...and what stopped it is handed back, with its page here where it has one', [await likeOf(), await likeOf({ lines: [{ asana_gid: '55' }] }), await likeOf({ props: [{ asana_gid: '55', slug: '12-oak-ave' }] }, { name: '12 Oak St' })],
    [{ like: { gid: '55', name: '12 Oak Ave' } }, { like: { gid: '55', name: '12 Oak Ave', line: true } }, { like: { gid: '55', name: '12 Oak St', listing: '12-oak-ave' } }]);
  check('one off the market may be this one: a person looks', await near([{ gid: 'x', name: '12 Oak St', in: { [NJ]: 'act' }, f: { fst: 'o:Temporarily Off Market' } }], null).then(x => x[0]), 0);
  check('another number, or another street that starts the same', [await near([{ gid: 'x', name: '14 Oak Ave', in: IN }], null), await near([{ gid: 'x', name: '12 Oak Hill Ave', in: IN }], null), await near([{ gid: 'x', name: '12 Oak Ave (House 2)', in: IN }], 1)].map(x => x[0]), [1, 1, 1]);
  check('not this house: the other lot, another town, our own purchase, one completed, a duplicate', [await near([{ gid: 'x', name: '12 Oak St (House 2)', in: IN }], 1), await near([{ gid: 'x', name: '12 Oak St', in: IN, f: { ftown: 'o:Brielle' } }], null), await near([{ gid: 'x', name: '12 Oak St', in: { [NJ]: 'act' }, f: { fside: 'o:Buy Side' } }], null), await near([{ gid: 'x', name: '12 Oak St', in: IN, completed: true }], null), await near([{ gid: 'x', name: '[Duplicate] 12 Oak St', in: IN }], null)].map(x => x[0]), [1, 1, 1, 1, 1]);
  // the review's cases, 2026-12-31: a second task, a teammate's title, a dead line
  const tails = []; for (const n of ['12 Oak St - The Cottage', '12 Oak St - Spec', '12 Oak St, Lot 2', '12 Oak St, Brielle']) tails.push(await near([{ gid: 'x', name: n, in: IN }], null)); tails.push(await near([{ gid: 'x', name: '12 Oak St, House 2', in: IN }], 2), await near([{ gid: 'x', name: '12 Oak St - The Cottage', in: { [PIPE]: 'im' } }], null));
  check('words after the street are never taken for another town: no second task', tails, [[0, D.SAY.unclear], [0, D.SAY.unclear], [0, D.SAY.unclear], [0, D.SAY.unclear], [0, D.SAY.there], [0, D.SAY.unclear]]);
  s = world([], [H(null)]); s.X.how = () => { s.X.down = true; return 'landed'; }; await s.w.run(); s.X.down = false; s.X.how = null; const made = Object.keys(s.X.T)[0]; if (made) s.X.T[made].name = '12 Oak St - Spec'; const madeSent = s.X.sent.length; s.put(H(null)); await s.w.run();
  check('made with no answer, then given a tail by a teammate: asked again, no second task', [!!made, s.row(0).error, s.row(1).status, Object.keys(s.X.T).length, s.X.sent.length - madeSent], [true, D.SAY.maybeAdded, 'failed', 1, 0]);
  s = await play([Object.assign(HALF(), { name: 'Oak House (corner lot)' })], [H(null)], { dev: DEV1 }); check('a teammate put the line there with their own title: nothing sent', [s.X.sent, s.row().error, s.X.T.l1.name], [[], D.SAY.there, 'Oak House (corner lot)']);
  s = await play([Object.assign(HALF(), { name: '12 Oak Street' })], [H(null)], { dev: DEV1 }); check('...and with the address as its title: only its blanks are filled', [s.row().status, s.X.T.l1.name, 'name' in s.X.sent[0][2], s.X.sent.length], ['done', '12 Oak Street', false, 1]);
  check('the title names our town and the town field another: a person looks, never a second task', [await near([{ gid: 'x', name: '12 Oak St, Rumson', in: IN, f: { ftown: 'o:Brielle' } }], null), await near([{ gid: 'x', name: '12 Oak St, Rumson', in: { [PIPE]: 'im' }, f: { ftown: 'o:Brielle' } }], null)], [[0, D.SAY.unclear], [0, D.SAY.unclear]]);
  const NOTOWN = Object.assign(H(null), { value: { lot: null, address: '12 Oak St', town: null } });
  s = await play([Object.assign({}, L1, { name: '12 Oak St - The Cottage' })], [NOTOWN], { dev: DEV1 }); check('no town here and words after the street: the title becomes the address, so the sync never reads them as a town', [s.row().status, s.X.T.l1.name], ['done', '12 Oak St']);
  s = await play([Object.assign({}, L1, { name: '12 Oak Street' })], [H(null)], { dev: DEV1, lines: [{ asana_gid: 'l1', name: '12 Oak Street' }] }); check('a line titled with the address keeps its title when it is added', [s.row().status, s.X.T.l1.name, s.db.tables.dev_pipeline[0].name], ['done', '12 Oak Street', '12 Oak Street']);
  s = await play([Object.assign({}, L1, { name: '[Duplicate] Oak House' })], [H(null)], { dev: DEV1 }); check('its line was marked a duplicate since: nothing sent, its title stays', [s.X.sent, s.row().error, s.X.T.l1.name], [[], D.SAY.unclear, '[Duplicate] Oak House']);
  s = await play([Object.assign({}, L1, { in: { [PIPE]: 'pa' } })], [H(null)], { dev: DEV1 }); check('...and in any other section it goes through', s.row().status, 'done');
  // the app stops between the two writes: the title it had is on the row, so a name given since is a person's own
  for (const [say, now, want] of [['a teammate names it meanwhile: theirs stays', '12 Oak St - The Cottage', [D.SAY.there, '12 Oak St - The Cottage', 0]], ['nobody touched it: asked again, it is finished', 'Oak House', [null, '12 Oak St', 1]]]) {
    s = world([L1], [H(null)], { dev: DEV1 }); const w0 = s.db.update; let dead = false; s.X.how = (m, p) => { if (/addProject/.test(p)) { dead = true; s.db.fail = q => q.status !== undefined; return 'ok'; } return 500; }; await s.w.run().catch(() => {}); s.db.fail = null; s.X.how = null;
    Object.assign(s.row(), { status: 'working' }); s.X.T.l1.name = now; s.X.T.l1.f = { fstate: 'o:New Jersey' }; const before = s.X.sent.length;
    const w2 = createWriter({ db: s.db, call: s.X.call, post: s.X.post, list: s.X.list, home: s.home, asana: ASANA, on: ALL, now: () => new Date(NOW), sleep: async () => {}, log: () => {} }); await w2.run(); const kept = (s.row().result || {}).was;
    s.put(Object.assign(H(null), { asked_at: new Date(NOW).toISOString() })); await w2.run(); check('the app stopped between adding and naming; ' + say, [dead, s.row().error, kept, s.row(1).error, s.X.T.l1.name, s.X.sent.length - before], [true, D.SAY.maybeAdded, 'Oak House'].concat(want));
  }
  for (const [id, sec] of [['gr', 'Graveyard'], ['cl', 'Closed']]) { s = await play([Object.assign({}, L1, { in: { [PIPE]: id } })], [H(null)], { dev: DEV1 }); check('its line is in ' + sec + ': nothing sent, and it says so', [s.X.sent, s.row().error, ((s.row().result || {}).like || {}).gid], [[], D.SAY.left, 'l1']); }
  check('its line says something else (For Rent), has another street, or its lot isn\'t known: nothing sent', [await near([Object.assign({}, L1, { f: { fsr: 'o:For Rent' } })], null, { dev: DEV1 }), await near([{ gid: 'l1', name: '9 Elm St', in: { [PIPE]: 'im' } }], null, { lines: [{ asana_gid: 'l1', dev_project_id: 'D', lot: null }] }), await near([L1], 1, { lines: [{ asana_gid: 'l1', dev_project_id: 'D', lot: null }] })], [[0, D.SAY.unclear], [0, D.SAY.unclear], [0, D.SAY.unclear]]);
  s = world([], [H(null)]); s.db.fail = x => { if ('sent_at' in x) s.X.T.late = { gid: 'late', name: '12 Oak St, Rumson', in: { [NJ]: 'nd' }, f: {} }; return false; }; await s.w.run();
  check('a teammate made the house\'s task meanwhile: no second one, and it is named', [s.X.sent, s.row().error, ((s.row().result || {}).like || {}).gid], [[], D.SAY.there, 'late']);
  // a teammate's edit right before each write goes: `meanwhile` runs when the ask is stamped, after everything was read
  const meanwhile = async (t, a, o, f) => { const x = world(t, a, o); let once = true; x.db.fail = q => { if ('sent_at' in q && once) { once = false; f(x.X.T); } return false; }; await x.w.run(); return x; };
  s = await meanwhile([L1], [H(null)], { dev: DEV1 }, T => { T.l1.in[PIPE] = 'gr'; }); check('its line went to Graveyard meanwhile: not added', [s.X.sent, s.row().error], [[], D.SAY.changed]);
  s = await meanwhile([L1], [H(null)], { dev: DEV1 }, T => { T.own = { gid: 'own', name: '12 Oak St', in: { [NJ]: 'nd' }, f: {} }; }); check('a task of its own was made meanwhile: its line isn\'t added too', [s.X.sent, s.row().error, s.row().result.like.gid], [[], D.SAY.unclear, 'own']);
  const after = async f => { const x = world([L1], [H(null)], { dev: DEV1 }); x.X.how = (m, p) => { if (/addProject/.test(p)) f(x.X.T.l1); return 'ok'; }; await x.w.run(); return x; };
  s = await after(t => { t.f.fst = 'o:TJ New Dev'; }); check('Asana\'s own rule set the status as it was added: still finished', [s.row().status, s.X.T.l1.name, s.X.sent.length], ['done', '12 Oak St', 2]);
  s = await after(t => { t.name = 'The Cottage'; }); check('added, then a teammate named it: their name stays, and it says to look there', [s.row().error, s.X.T.l1.name, s.X.sent.length], [D.SAY.halfSeen, 'The Cottage', 1]);
  s = await after(t => { t.f.ftown = 'o:Brielle'; }); check('...or filled in another town: theirs stays', [s.row().error, s.X.T.l1.f.ftown, s.X.sent.length], [D.SAY.halfSeen, 'o:Brielle', 1]);
  const blankTown = Object.assign({}, L1, { name: '12 Oak St', f: Object.assign({}, FULL, { ftown: undefined }) }), on = async f => { const x = world([JSON.parse(JSON.stringify(blankTown))], [H(null)], { dev: DEV1 }); x.X.how = (m, p) => { if (/addProject/.test(p)) f(x.X.T.l1); return 'ok'; }; await x.w.run(); return x; };
  s = await on(t => { t.f.ftown = 'o:Brielle'; }); check('only its town was blank, and a teammate filled it meanwhile: never called done as asked', [s.row().status, s.row().error, s.X.T.l1.f.ftown, s.X.sent.length], ['failed', D.SAY.halfSeen, 'o:Brielle', 1]);
  s = await on(t => { t.f.ftown = 'o:Rumson'; }); check('...with the same town: that is what was asked for', [s.row().status, s.row().error], ['done', null]);
  s = world([Object.assign({}, L1, { f: Object.assign({}, FULL, { funits: undefined }) })], [H(null)], { dev: DEV1 }); s.X.units = '1.0 homes'; s.X.how = (m, p) => { if (/addProject/.test(p)) s.X.T.l1.f.funits = 1; return 'ok'; }; await s.w.run(); check('a number is compared as a number, however Asana shows it', [s.row().status, s.X.T.l1.name], ['done', '12 Oak St']);
  s = await meanwhile([HALF()], [H(null), TRIED()], { dev: DEV1 }, T => { T.l1.name = 'The Cottage'; }); check('finishing a half-done one, and a teammate names it meanwhile: nothing sent', [s.X.sent, s.row().error, s.X.T.l1.name], [[], D.SAY.changed, 'The Cottage']);
  check('that is called not finished, never not made', D.failed('house', D.SAY.halfSeen).indexOf('Not finished: the house is in TJ New Dev now'), 0);
  for (const gone of D.LEAVES) { s = await play([L1], [H(null)], { dev: DEV1, unnamed: [gone] }); check(gone + ' has another name in Asana: nothing sent', [s.X.sent, s.row().error], [[], D.SAY.noPlace]); }
  check('a field it needs is missing: nothing sent', await near([], null, { drop: ['fside'] }), [0, D.SAY.noField('Deal Side')]);
  check('...the town, the type or the number of homes renamed too: it stops and says which, and never that the list has no such town', [await near([], null, { drop: ['ftown'] }), await near([], null, { drop: ['ftype'] }), await near([], null, { drop: ['funits'] })], [[0, D.SAY.noField('City/Hood')], [0, D.SAY.noField('Property Type')], [0, D.SAY.noField('# of Units')]]);
  check('...in words the page shows', D.failed('house', D.SAY.noField('📍 City/Hood')), 'Not made: Asana has no “City/Hood” field that the workspace can find. Nothing was changed. Ask Matt.');
  check('a title that holds the address, whatever else is in it: a person looks, never a second task', await Promise.all(['🚧 12 Oak St', 'Oak House - 12 Oak St', '12 Oak St Rumson', 'Oak House (12 Oak Street)'].map(name => near([{ gid: 'x', name, in: IN }], null))), Array(4).fill([0, D.SAY.unclear]));
  check('...the lot\'s other house, or another house, is not it', (await Promise.all([near([{ gid: 'x', name: 'Oak House - 12 Oak St (House 2)', in: IN }], 1), near([{ gid: 'x', name: 'Oak House - 112 Oak St', in: IN }], null), near([{ gid: 'x', name: 'Oak House - 12 Oak St', in: IN, f: { ftown: 'o:Brielle' } }], null)])).map(x => x[0]), [1, 1, 1]);
  s = world([], [H(1)]); s.X.how = () => { s.X.down = true; return 'landed'; }; await s.w.run(); const first = s.row().error; s.X.down = false; s.X.how = null; s.put(H(1)); await s.w.run(); check('may have been made, asked again: found, never a second', [first, s.row(1).error, s.X.sent.length], [D.SAY.maybeAdded, D.SAY.there, 1]);
  s = world([], [H(1)]); s.X.how = () => 'landed'; await s.w.run(); check('no answer, but it is there', [s.row().status, s.X.sent.length], ['done', 1]);

  /* a line */
  const LN = o => Object.assign({ gid: 'p1', name: 'Sample Point', in: { [PIPE]: 'im' }, f: { funits: 10, fstate: 'o:Florida' } }, o), A1 = (value, seen) => ({ kind: 'line', market: 'FL', dev_project_id: null, task_gid: 'p1', label: 'Sample Point', value, seen });
  s = world([{ gid: 'x', name: '12 Oak St', in: { [NJ]: 'nd' }, f: FULL }], [H(null)]); { const was = s.db.select; s.db.select = async (t, ...x) => { if (t === 'properties') throw new Error('away'); return was.call(s.db, t, ...x); }; await s.w.run(); }
  check('a house already there, and its page can\'t be read: still refused, nothing sent, named with its Asana link', [s.X.sent, s.row().status, s.row().result.like.gid], [[], 'failed', 'x']);
  // a task marked [Duplicate] in Asana since the page was drawn is never changed, whatever was asked of it
  s = await play([LN({ name: 'Sample Point [Duplicate]' })], [A1({ section: 'Pause' }, { section: 'Imminent' })]); check('a pipeline line marked a duplicate: nothing sent, and it says so', [s.X.sent, s.row().status, s.row().error], [[], 'failed', D.SAY.duplicate]);
  s = await play([LN({ name: '[duplicate] Sample Point' })], [A1({ units: 12 }, { units: 10 })]); check('...its homes neither', [s.X.sent, s.row().error], [[], D.SAY.duplicate]);
  s = await play([LN({ f: { fside: 'o:Buy Side' } })], [A1({ section: 'Pause' }, { section: 'Imminent' })]); check('a line that is a client\'s deal by now: nothing sent', [s.X.sent, s.row().error], [[], D.SAY.client]);
  s = await play([LN({ f: { funits: 10, fside: 'o:Buy Side' } })], [A1({ units: 12 }, { units: 10 })], { bought: true }); check('...one Errors was told is our own purchase is changed like any other', [s.row().status, s.X.sent.length], ['done', 1]);
  { const k = set({ asks: [{ value: V, seen: SEEN }], tasks: { a: { gid: 'a', name: 'Framing [Duplicate]', due_on: '2027-01-05', memberships: [{ project: { gid: 'P' } }] } } }); await k.w.run(); check('a step marked a duplicate: its dates stay', [k.A.sent, k.row().error], [[], D.SAY.duplicate]); }
  // our own copy still says the old name, as the Asana read leaves it: only Asana itself knows of the mark
  { const P1 = { ph: { gid: 'ph', name: 'Shell [Duplicate]', memberships: [{ project: { gid: 'P' } }], num_subtasks: 1 }, k: { gid: 'k', name: 'Walls', due_on: '2027-01-05', parent: { gid: 'ph', name: 'Shell [Duplicate]' } } }, dev = { schedule: { tasks: [{ gid: 'ph', name: 'Shell', parentGid: null }, { gid: 'k', name: 'Walls', parentGid: 'ph' }] } };
    let k = set({ asks: [{ task_gid: 'k', value: V, seen: SEEN }], tasks: P1, dev }); await k.w.run(); check('a step under one marked a duplicate: its dates stay, and Asana is asked that name', [k.A.sent, k.row().error, /parent\.name/.test(fs.readFileSync(path.join(__dirname, '../helper/dev-asks.js'), 'utf8').match(/STEP_READ = .*/)[0])], [[], D.SAY.duplicate, true]);
    k = set({ asks: [{ kind: 'step', task_gid: null, label: 'Order tile', value: { name: 'Order tile', parentGid: 'ph' } }], tasks: P1, dev }); await k.w.run(); check('a new step under one: not added', [k.A.sent, k.row().error], [[], D.SAY.duplicate]);
    k = set({ asks: [{ kind: 'step', task_gid: null, label: 'Order tile', value: { name: 'Order tile', parentGid: 'ph' } }] }); k.db.fail = x => { if ('sent_at' in x) k.A.tasks.ph.name = 'Shell [Duplicate]'; return false; }; await k.w.run(); check('...marked just before it was sent: not added either', [k.A.sent, k.row().error], [[], D.SAY.duplicate]); }
  { const up = { top: { gid: 'top', name: 'Shell [Duplicate]', memberships: [{ project: { gid: 'P' } }] }, mid: { gid: 'mid', name: 'Walls', parent: { gid: 'top', name: 'Shell [Duplicate]' } }, k: { gid: 'k', name: 'Paint', due_on: '2027-01-05', parent: { gid: 'mid', name: 'Walls' } } };
    const k = set({ asks: [{ task_gid: 'k', value: V, seen: SEEN }], tasks: up, dev: { schedule: { tasks: [{ gid: 'mid', name: 'Walls', parentGid: null }, { gid: 'k', name: 'Paint', parentGid: 'mid' }] } } }); await k.w.run();
    check('a step two levels under one marked a duplicate: its dates stay too (s16)', [k.A.sent, k.row().error], [[], D.SAY.duplicate]); }
  const KEPT = { lines: [{ asana_gid: 'p1', section: 'Imminent', units: 10, est_listing: null, read_at: 'r' }] };
  s = await play([LN()], [A1({ section: 'Active', units: 12, est: '2027-05-01' }, { section: 'Imminent', units: 10, est: null })], KEPT);
  check('a line: the fields in one write, then the section', s.X.sent, [['PUT', '/tasks/p1', { custom_fields: { fest: { date: '2027-05-01' }, funits: 12 } }], ['POST', '/sections/pa/addTask', { task: 'p1' }]]);
  check('...done with what Asana has, and the board\'s copy with it', [end(s.row()), s.db.tables.dev_pipeline[0]], [['done', null, { section: 'Active', est: '2027-05-01', units: 12 }], { asana_gid: 'p1', section: 'Active', units: 12, est_listing: '2027-05-01', read_at: 'r', touched_at: '2026-12-31T20:00:01.000Z' }]);
  s = await play([LN({ f: { funits: 14 } })], [A1({ units: 12 }, { units: 10 })], KEPT); check('newer in Asana: nothing sent, and the board shows Asana\'s', [s.X.sent, s.row().error, s.row().result, s.db.tables.dev_pipeline[0].units], [[], D.SAY.changed, { section: 'Imminent', est: null, units: 14 }, 14]);
  s = await play([LN()], [A1({ units: 10 }, { units: 9 })], KEPT); check('it is that already', [s.X.sent, s.row().status], [[], 'done']);
  s = await play([LN({ f: { funits: 10, fest: { date: '2027-01-01' } } })], [A1({ est: null, units: null }, { est: '2027-01-01', units: 10 })], KEPT); check('cleared', s.X.sent[0][2], { custom_fields: { fest: null, funits: null } });
  s = world([LN()], [A1({ units: 12 }, { units: 10 })], KEPT); s.X.how = () => { Object.values(s.X.T).forEach(t => { delete t.in[PIPE]; }); return 'ok'; }; await s.w.run();
  check('written, then it left the pipeline before it was read back: never "nothing was changed"', [s.row().status, s.row().error], ['failed', D.SAY.maybe]);
  s = world([LN()], [A1({ section: 'Active', units: 12 }, { section: 'Imminent', units: 10 })], KEPT); s.X.how = (m, p) => (/addTask/.test(p) ? 400 : 'ok'); await s.w.run(); check('the move refused after the fields went: only part of it, and which', [s.row().error, s.row().result], [D.SAY.halfLine, { section: 'Imminent', est: null, units: 12 }]);
  s = world([LN()], [A1({ section: 'Active' }, { section: 'Imminent' })], KEPT); s.X.how = () => 403; await s.w.run(); check('refused outright', [s.row().error, count(s, 'dates')], [D.SAY.refused, 0]);
  s = await play([LN({ in: { [NJ]: 'nd' } })], [A1({ units: 12 }, { units: 10 })], KEPT); check('no longer in the pipeline', [s.X.sent, s.row().error], [[], D.SAY.wrong]);
  s = world([LN()], [A1({ units: 12 }, { units: 10 })], KEPT); s.X.how = () => 'lost'; await s.w.run(); check('a line: no answer, and it isn\'t there yet: may have been changed', [s.row().error, s.row().result.units], [D.SAY.maybe, 10]);
  s = await play([LN({ f: { funits: 12 } })], [Object.assign(A1({ units: 12 }, { units: 10 }), { status: 'working', sent_at: new Date(NOW - 9000).toISOString() })], KEPT); check('half done after a restart: read, not sent, and the board has it', [s.X.sent, s.row().status, s.db.tables.dev_pipeline[0].units], [[], 'done', 12]);

  s = await meanwhile([LN()], [A1({ units: 12 }, { units: 10 })], KEPT, T => { T.p1.f.funits = 14; }); check('a line: its units changed meanwhile: nothing sent, and the board has theirs', [s.X.sent, s.row().error, s.row().result.units, s.db.tables.dev_pipeline[0].units], [[], D.SAY.changed, 14, 14]);
  s = await meanwhile([LN()], [A1({ section: 'Active' }, { section: 'Imminent' })], KEPT, T => { T.p1.in[PIPE] = 'gr'; }); check('...its section changed meanwhile: not moved', [s.X.sent, s.row().error, s.row().result.section], [[], D.SAY.changed, 'Graveyard']);
  s = await meanwhile([LN()], [A1({ units: 12 }, { units: 10 })], KEPT, T => { T.p1.f.fest = { date: '2027-09-09' }; }); check('...something else on it changed: saved, and theirs stays', [s.row().status, s.X.T.p1.f.fest], ['done', { date: '2027-09-09' }]);
  s = world([LN()], [A1({ section: 'Active', units: 12 }, { section: 'Imminent', units: 10 })], KEPT); s.X.how = m => { if (m === 'PUT') delete s.X.T.p1.in[PIPE]; return 'ok'; }; await s.w.run(); check('its units saved, then it left the pipeline: only part of it, never "did not answer"', [s.row().error, s.X.sent.length], [D.SAY.halfLine, 1]);

  s = world([LN()], [A1({ section: 'Active', units: 12 }, { section: 'Imminent', units: 10 })], KEPT); s.X.how = m => { if (m === 'PUT') { s.X.T.p1.in[PIPE] = 'gr'; return 'lost'; } return 'ok'; }; await s.w.run(); check('no answer about its units, then its section moved by a teammate: may have been changed, never "nothing was"', [s.row().error, s.X.sent.length], [D.SAY.maybe, 1]);

  /* a new line */
  const NW = o => ({ kind: 'newline', market: 'FL', dev_project_id: null, label: 'Sample Point', value: Object.assign({ name: 'Sample Point', state: 'FL', town: 'Delray Beach', units: 8, est: '2027-05-01', section: 'Imminent' }, o) });
  /* the dry run (helper/dev-asks-prove.js): a write is reached and caught, whoever is or isn't on the team */
  { const x = world([LN()], [], { lines: [{ asana_gid: 'p1', name: 'x', state: 'FL', section: 'Imminent', units: 8 }] }), told = []; await require('../helper/dev-asks-prove.js').check({ cfg: { asana: ASANA }, db: x.db, call: x.X.call, list: x.X.list, say: t => told.push(t) });
    check('the dry run: says what would be sent, and sends nothing', [told.filter(t => /^a new line would send: \[\[/.test(t)).length, x.X.sent], [1, []]); }
  s = await play([], [NW()]); check('a new line: one task, five fields at most', s.X.sent, [['POST', '/tasks', { name: 'Sample Point', projects: [PIPE], memberships: [{ project: PIPE, section: 'im' }], custom_fields: { fstate: 'o:Florida', ftown: 'o:Delray Beach', funits: 8, fest: { date: '2027-05-01' } } }]]);
  check('...and the board has it at once', s.db.tables.dev_pipeline.map(l => [l.asana_gid, l.name, l.town, l.state, l.units, l.est_listing, l.section]), [['n900', 'Sample Point', 'Delray Beach', 'FL', 8, '2027-05-01', 'Imminent']]);
  s = await play([LN({ name: 'sample  point' })], [NW()]); check('the same name in that state', [s.X.sent, s.row().error], [[], D.SAY.there]);
  s = await meanwhile([], [NW()], {}, T => { T.z = { gid: 'z', name: 'Sample Point', in: { [PIPE]: 'im' }, f: { fstate: 'o:Florida' } }; }); check('a teammate added the line meanwhile: no second one', [s.X.sent, s.row().error], [[], D.SAY.there]);
  s = await meanwhile([], [NW({ name: '304 Union Ave' })], {}, T => { T.z = { gid: 'z', name: '304 Union Avenue', in: { [PIPE]: 'im' }, f: { fstate: 'o:Florida' } }; }); check('...nor one that is nearly the same', [s.X.sent, s.row().error, s.row().result.like.gid], [[], D.SAY.unclear, 'z']);
  s = await play([LN({ f: { fstate: 'o:Florida', ftown: 'o:Rumson' } })], [NW()]); check('the same name in another town is another place', [s.X.sent.length, s.row().status], [1, 'done']);
  // the review's cases, 2026-12-31: a name that is nearly there is never a second line
  const nw = async (n, asked, f, town) => { const x = await play([LN({ name: n, f: Object.assign({ fstate: 'o:Florida' }, f) })], [Object.assign(NW({ name: asked, town: town === undefined ? 'Delray Beach' : town }), { label: asked })]); return [x.X.sent.length, x.row().error, ((x.row().result || {}).like || {}).name || null]; };
  for (const [is, asked] of [['304 Union Ave', '304 Union Avenue'], ['304 Union Ave.', '304 Union Ave'], ['Le Reve', 'Le Rêve'], ['405 Old Bridge - 1', '405 Old Bridge Rd'], ['405 Old Bridge Rd (House 1)', '405 Old Bridge Road - House 1'], ['366 N 3rd St', '366 North 3rd Street'], ['The Chelsea (Cigar Bar)', 'Chelsea'], ['12 Oak St - Rumson', '12 Oak St']]) check('nearly the same name: ' + is + ' and ' + asked, await nw(is, asked), [0, D.SAY.unclear, is]);
  check('nearly the same, in Graveyard or with no State', [(await play([LN({ name: 'Le Reve', in: { [PIPE]: 'gr' } })], [Object.assign(NW({ name: 'Le Rêve' }), { label: 'Le Rêve' })])).X.sent.length, (await nw('Le Reve', 'Le Rêve', { fstate: null }))[0]], [0, 0]);
  for (const [is, asked, f] of [['405 Old Bridge Rd (House 1)', '405 Old Bridge Rd (House 2)'], ['12 Oak St', '14 Oak St'], ['Haven', 'Haven Point'], ['12 Oak St', '12 Oak Ave', { ftown: 'o:Rumson' }], ['Le Reve', 'Le Rêve', { ftown: 'o:Rumson' }]]) check('another place: ' + is + ' and ' + asked, (await nw(is, asked, f)).slice(0, 2), [1, null]);
  s = await play([LN({ f: { fstate: 'o:New Jersey' } })], [NW({ town: 'Nowhere' })]); check('the same name in the other state is another; a town Asana lacks is named', [s.X.sent.length, s.row().result], [1, { gid: 'n900', townLeftOut: 'Nowhere' }]);
  const DEV = o => ({ dev: Object.assign({ market: 'FL', status: 'active', label: 'Sample Pt', facts: { address: '12 Oak St', town: 'Delray Beach' } }, o) });
  s = await play([], [NW({ name: '12 Oak Street' })], DEV()); check('a development here with no line of its own, by its address: nothing is added', [s.X.sent, s.row().error], [[], D.SAY.devHere]);
  s = await play([], [NW({ name: 'Sample Pt.' })], DEV()); check('...and by its name', [s.X.sent, s.row().error], [[], D.SAY.devHere]);
  s = await play([], [NW({ name: 'Sample Pt' })], DEV({ status: 'dormant' })); check('...and a paused one', [s.X.sent, s.row().error], [[], D.SAY.devHere]);
  s = await play([], [Object.assign(NW({ name: '77 Ridge Road', state: 'NJ', town: '' }), { market: 'NJ' })], DEV({ market: 'NJ', slug: 'opus', label: 'Opus', facts: {} })); check('...and by a street kept in the list of addresses', [s.X.sent, s.row().error], [[], D.SAY.devHere]);
  for (const [n, o] of [['finished', { status: 'finished' }], ['archived', { archived_at: '2026-01-01' }], ['in the other state', { market: 'NJ' }], ['in another town', { facts: { address: '12 Oak St', town: 'Boca Raton' } }]]) { s = await play([], [NW({ name: '12 Oak Street' })], DEV(o)); check('a development ' + n + ' is another place', [s.X.sent.length, s.row().status], [1, 'done']); }
  s = world([], [NW()]); s.X.how = () => { s.X.down = true; return 'landed'; }; await s.w.run(); s.X.down = false; s.X.how = null; s.put(NW()); await s.w.run(); check('may have been added, asked again: found, sent once, on the board', [s.row().error, s.row(1).result.found, s.X.sent.length, s.db.tables.dev_pipeline.length], [D.SAY.maybeAdded, true, 1, 1]);
  s = world([], [NW()]); s.X.how = () => { s.X.down = true; return 'landed'; }; await s.w.run(); s.X.down = false; s.X.how = null; s.put(NW({ section: 'Active', units: 99 })); await s.w.run();
  check('found with other details asked for: the board and the answer have what Asana has', [[s.row(1).result.section, s.row(1).result.units], s.db.tables.dev_pipeline.map(l => [l.section, l.units])], [['Imminent', 8], [['Imminent', 8]]]);
  s = world([], [NW()]); fs.writeFileSync(path.join(s.home, 'dev-asks-new.json'), JSON.stringify({ day: '2026-12-31', n: CAPS.new })); await s.w.run(); check('five new tasks a day', [s.X.sent, s.row().error], [[], D.SAY.cap]);
  {   // never more than 50 told at once (helper/notices.js): a line's units are one request; its units and its section are two
    const fans = async (n, v, seen) => { const s = world([LN()], [A1(Object.assign({ units: 12 }, v), Object.assign({ units: 10 }, seen))]); s.X.fans = n; await s.w.run(); return [s.row().status, s.row().error, s.X.sent.length, count(s, 'edit')]; };
    check('a line 50 people follow goes', (await fans(50)).slice(0, 3), ['done', null, 1]);
    check('units and section, 26 people: refused in words, nothing sent, the day\'s count handed back', (await fans(26, { section: 'Active' }, { section: 'Imminent' })).slice(0, 3), ['failed', 'that would tell 52 people at once, and the limit is 50. Nothing was changed', 0]);
    check('every write in these tests said who was asking', unlabelled, []);
  }
  homes.forEach(h => fs.rmSync(h, { recursive: true, force: true }));

  if (failures.length) { console.log('FAILED ' + failures.length + '\n  ' + failures.join('\n  ')); process.exit(1); }
  console.log('All ' + pass + ' checks passed.');
})().catch(e => { console.log('FAIL ' + e.stack); process.exit(1); });
