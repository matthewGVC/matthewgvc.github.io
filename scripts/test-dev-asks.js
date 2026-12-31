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
  ['Give it a name.', 'That name is too long.', 'Choose where it goes.', 'Choose where it goes.', 'A start needs a due date too.']);
check('a house\'s lot', [null, 1, 2, 3, '1'].map(lot => bad('house', { lot })), [null, null, null, D.SAID['bad value'], D.SAID['bad value']]);
check('a house takes no address from the page', bad('house', { lot: 1, address: '1 Sample St' }), D.SAID['bad value']);
check('a line that is fine', [bad('line', { section: 'DD/Approvals' }), bad('line', { est: null }), bad('line', { units: 12, est: '2027-05-01' })], [null, null, null]);
check('a line that is not', [{}, { section: 'Leads' }, { units: 0 }, { units: 1.5 }, { units: '5' }, { units: 2001 }, { sellout: 1 }].map(v => !!bad('line', v)), [true, true, true, true, true, true, true]);
check('a new line', [bad('newline', { name: 'The Sample', state: 'FL', section: 'Imminent' }), bad('newline', { name: 'The Sample', state: 'NYC', section: 'Imminent' }), bad('newline', { name: 'The Sample', state: 'NJ' })],
  [null, 'Choose New Jersey or Florida.', 'Choose where it is in the pipeline.']);
check('a kind nobody knows', bad('price', {}), D.SAID['bad value']);

check('the database\'s refusals, the longer one first', [D.said({ message: 'not your market' }), D.said('not allowed'), D.said('boom')], [D.SAID['not your market'], D.SAID['not allowed'], 'It couldn\'t be sent. Try again.']);
check('a failure: only our own sentences are shown', [D.failed('dates', D.SAY.changed), D.failed('step', D.SAY.there), D.failed('line', 'HTTP 500 at /tasks/1')],
  ['Not saved: Asana has something newer. Nothing was changed.', 'Not added: it is in Asana already. Nothing was added.', 'Not saved: Asana did not answer. Check Asana.']);
check('a line leaving the open list says so', [D.question('line', { section: 'Graveyard' }), D.question('line', { section: 'Active' })],
  ['Move this to Graveyard in Asana\'s pipeline list? It leaves the open list here.', 'Change this in Asana\'s pipeline list?']);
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
check('one name, whatever its capitals and spaces', [D.sameName('Order  Tile ', 'order tile'), D.sameName('Order tile', 'Order tiles')], [true, false]);

/* ---------- 2. the desktop app's writer: dates and new steps ---------- */
const fs = require('fs'), os = require('os'), path = require('path');
const { createWriter, ON, OFF_FILE, CAPS } = require('../helper/dev-asks.js');
const NOW = Date.parse('2026-12-31T20:00:00.000Z'), ALL = { dates: ['NJ', 'FL'], step: ['NJ', 'FL'], house: ['NJ'], line: ['NJ', 'FL'], newline: ['NJ', 'FL'] };
const err = (status, m) => Object.assign(new Error(m || 'Asana answered ' + status), status ? { status } : {});

/* a made-up database: tables of plain rows, the few questions the writer asks of it */
function fakeDb(tables) {
  const log = [], hit = (r, m) => Object.keys(m).every(k => String(r[k]) === String(m[k]));
  const db = { tables, log, fail: null, ready: () => true,
    async select(t, m, cols, o) {
      let rows = (tables[t] || []).filter(r => hit(r, m || {}));
      ((o && o.where) || []).forEach(w => { const x = /^status=in\.\((.*)\)$/.exec(w); if (!x) throw new Error('unknown filter ' + w); rows = rows.filter(r => x[1].split(',').indexOf(r.status) !== -1); });
      return JSON.parse(JSON.stringify(rows.slice(0, (o && o.limit) || 1000)));
    },
    async update(t, m, patch) { if (db.fail && db.fail(patch)) throw new Error('the database is away'); log.push([t, patch]); return (tables[t] || []).filter(r => hit(r, m)).map(r => JSON.parse(JSON.stringify(Object.assign(r, patch)))); },
    async upsert(t, rows) { log.push([t, rows[0]]); return rows; } };
  return db;
}
/* a made-up Asana: tasks by gid. `sent` is every write; `answer(kind, body)` may throw in place of an answer, before or after the write lands */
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
    if (how !== 'lost') tasks[gid] = { gid, name: d.name, parent: d.parent ? { gid: d.parent } : null, inSection: d.memberships && d.memberships[0].section, created_at: new Date(NOW).toISOString() };
    if (how !== 'ok') throw err(0, 'no answer');
    return { gid, name: d.name };
  };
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
  return { A, db, home, w, logs, tick: ms => { at += ms; }, row: i => db.tables.dev_asks[i || 0], put: a => db.tables.dev_asks.push(Object.assign({ id: 'q' + db.tables.dev_asks.length, market: 'NJ', dev_project_id: 'D', status: 'waiting', asked_at: new Date(at).toISOString(), sent_at: null }, a)) };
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

  const later = { b: { gid: 'b', name: 'Roof ', start_on: '2027-02-03', due_on: '2027-02-09', after: ['a'] }, c: { gid: 'c', name: 'Windows', due_on: '2027-03-01', after: ['a'] }, e: { gid: 'e', name: 'Old', due_on: '2026-01-01', completed: true, after: ['a'] } };
  s = set({ asks: [{ value: V, seen: SEEN }], tasks: later }); s.A.after = () => { s.A.tasks.c.due_on = '2027-03-08'; }; await s.w.run();
  check('later steps: the one Asana moved, and the one that now overlaps', [s.row().result.moved, s.row().result.overlap], [[{ gid: 'c', name: 'Windows', start: null, due: '2027-03-08' }], [{ gid: 'b', name: 'Roof' }]]);

  for (const st of [400, 403, 404, 429]) { s = set({ asks: [{ value: V, seen: SEEN }] }); s.A.onWrite = () => st; await s.w.run(); check('refused with ' + st + ': nothing changed, and the count is given back', [s.row().status, s.row().error, count(s, 'dates')], ['failed', { 400: D.SAY.no, 403: D.SAY.refused, 404: D.SAY.gone, 429: D.SAY.busy }[st], 0]); }
  s = set({ asks: [{ value: V, seen: SEEN }] }); s.A.onWrite = () => 'landed'; await s.w.run(); check('no answer, but it landed: done, and sent once', [s.row().status, s.A.sent.length], ['done', 1]);
  s = set({ asks: [{ value: V, seen: SEEN }] }); s.A.onWrite = () => 'lost'; await s.w.run(); check('no answer, and it didn\'t land', [s.row().error, s.A.sent.length], [D.SAY.unsaved, 1]);
  s = set({ asks: [{ value: V, seen: SEEN }] }); s.A.onWrite = () => { s.A.down = true; return 'lost'; }; await s.w.run(); check('no answer, and Asana can\'t be read: check Asana', [s.row().error, s.A.sent.length], [D.SAY.maybe, 1]);
  s = set({ asks: [{ value: V, seen: SEEN }] }); s.A.down = true; await s.w.run(); check('Asana away from the start', [s.row().error, s.A.sent], [D.SAY.away, []]);
  s = set({ asks: [{ value: V, seen: SEEN }] }); s.db.fail = p => 'sent_at' in p; await s.w.run(); check('the stamp can\'t be saved: nothing sent', [s.A.sent, s.row().error, count(s, 'dates')], [[], D.SAY.away, 0]);

  /* a new step */
  const N = { kind: 'step', task_gid: null, label: 'Order tile', value: { name: 'Order tile', parentGid: 'ph', due: '2027-02-05' } }, NS = { kind: 'step', task_gid: null, label: 'Punch list', value: { name: 'Punch list', section: '3. Construction' } };
  s = await go({ asks: [N] }); check('a step under a phase: one POST, nothing else in it', [s.A.sent, end(s.row())], [[['POST', '/tasks', { data: { name: 'Order tile', parent: 'ph', due_on: '2027-02-05' } }]], ['done', null, { gid: 'n900' }]]);
  s = await go({ asks: [NS] }); check('a step in a section', s.A.sent[0][2], { data: { name: 'Punch list', projects: ['P'], memberships: [{ project: 'P', section: 's3' }] } });
  s = await go({ asks: [Object.assign({}, N, { value: { name: 'WALLS ', parentGid: 'ph' }, label: 'WALLS' })] }); check('there already: nothing added', [s.A.sent, s.row().error], [[], D.SAY.there]);
  s = await go({ asks: [Object.assign({}, N, { value: { name: 'x', parentGid: 'k' } })] }); check('a phase that sits under another now', [s.A.sent, s.row().error], [[], D.SAY.wrong]);
  s = await go({ asks: [Object.assign({}, NS, { value: { name: 'x', section: '9. Gone' } })] }); check('a section that is gone', [s.A.sent, s.row().error], [[], D.SAY.noPlace]);
  s = set({ asks: [NS] }); s.A.long = true; await s.w.run(); check('a list too long to check: nothing added', [s.A.sent, s.row().error], [[], D.SAY.long]);
  s = set({ asks: [N] }); s.A.onWrite = () => 'landed'; await s.w.run(); check('no answer, but it is there: done, sent once', [s.row().status, s.A.sent.length, s.row().result.gid], ['done', 1, 'n900']);
  s = set({ asks: [N] }); s.A.onWrite = () => { s.A.down = true; return 'landed'; }; await s.w.run(); check('no answer, can\'t look', s.row().error, D.SAY.maybeAdded);
  s.A.down = false; s.A.onWrite = null; s.tick(3600000); s.put(Object.assign({}, N)); await s.w.run(); check('asked again: found, not added twice', [s.row(1).status, s.row(1).result, s.A.sent.length], ['done', { gid: 'n900', found: true }, 1]);
  s.put(Object.assign({}, N, { value: { name: 'Order tile', section: '3. Construction' } })); await s.w.run(); check('...even when it is asked for somewhere else', [s.row(2).result, s.A.sent.length], [{ gid: 'n900', found: true }, 1]);
  s = set({ asks: [N] }); s.A.onWrite = () => { s.A.down = true; return 'lost'; }; await s.w.run(); s.A.down = false; s.A.onWrite = null; s.put(Object.assign({}, N)); await s.w.run(); check('one that never landed is added on the second ask', [s.row(1).status, s.A.sent.length], ['done', 2]);

  /* the restart, the age, the switch, the caps */
  const half = (o, x) => go(Object.assign({ asks: [Object.assign({ status: 'working', started_at: new Date(NOW - 9000).toISOString() }, o)] }, x)), SENT = new Date(NOW - 8000).toISOString();
  s = await half({ value: V, seen: SEEN }); check('half done and never sent: failed, nothing sent', [s.A.sent, s.row().error], [[], D.SAY.away]);
  s = await half({ value: V, seen: SEEN, sent_at: SENT }); check('sent, and Asana is as it was', [s.A.sent, s.row().error], [[], D.SAY.unsaved]);
  s = await half({ value: V, seen: SEEN, sent_at: SENT }, { tasks: { a: { gid: 'a', name: 'Framing', start_on: V.start, due_on: V.due } } }); check('sent, and it landed', [s.A.sent, s.row().status], [[], 'done']);
  s = await half(Object.assign({}, N, { sent_at: SENT })); check('a new step sent, and not there: may have been added', [s.A.sent, s.row().error], [[], D.SAY.maybeAdded]);
  s = await half(Object.assign({}, N, { sent_at: SENT }), { tasks: { t: { gid: 't', name: 'Order tile', parent: { gid: 'ph' }, created_at: SENT } } }); check('a new step sent, and there', [s.A.sent, s.row().result], [[], { gid: 't' }]);
  s = set({ asks: [{ status: 'working', value: V, seen: SEEN, sent_at: SENT }] }); s.A.down = true; await s.w.run(); check('Asana away: it waits', s.row().status, 'working'); s.A.down = false; await s.w.run(); check('...and is settled at the next look', s.row().status, 'failed');
  s = set({ asks: [{ value: V, seen: SEEN }] }); s.db.fail = p => p.status === 'done'; await s.w.run(); s.db.fail = null; await s.w.run(); check('the last save failed: settled by reading, sent once', [s.row().status, s.A.sent.length], ['done', 1]);
  s = await go({ asks: [{ value: V, seen: SEEN, asked_at: new Date(NOW - 600000).toISOString() }] }); check('ten minutes old: never sent', [s.A.sent, s.row().error], [[], D.SAY.old]);
  s = await go({ asks: [{ value: V, seen: SEEN }], on: ON }); check('as it ships, everything is off', [s.A.sent, s.A.reads, s.row().error, Object.values(ON)], [[], 0, D.SAY.dark, [[], [], [], [], []]]);
  await s.w.say(); check('...and says so once', [await s.w.say(), s.db.log.filter(x => x[0] === 'sync_state').map(x => [x[1].kind, x[1].ok, x[1].detail])], [false, [['dev-asks', true, 'off']]]);
  s = set({ asks: [{ value: V, seen: SEEN }], on: { dates: ['NJ'] } }); const word = async () => (await s.w.say() ? s.db.log[s.db.log.length - 1][1].detail : null), words2 = [await word(), await word()];
  s.tick(180000); words2.push(await word()); fs.writeFileSync(path.join(s.home, OFF_FILE), ''); words2.push(await word()); check('the word: when it changes, and every three minutes while on; the off file at once', words2, ['on:dates:NJ', null, 'on:dates:NJ', 'off']);
  await s.w.run(); check('with the off file nothing is sent', [s.A.sent, s.row().error], [[], D.SAY.dark]); fs.unlinkSync(path.join(s.home, OFF_FILE)); check('and without it, on again', await word(), 'on:dates:NJ');
  s = set({ asks: [{ value: V, seen: SEEN }] }); fs.writeFileSync(path.join(s.home, 'dev-asks-dates.json'), JSON.stringify({ day: '2026-12-31', n: CAPS.dates })); await s.w.run(); check('the day\'s cap', [s.A.sent, s.row().error], [[], D.SAY.cap]);
  s = set({ asks: [{ value: V, seen: SEEN }] }); fs.writeFileSync(path.join(s.home, 'dev-asks-dates.json'), '{'); await s.w.run(); check('a damaged count stops', [s.A.sent, s.row().error], [[], D.SAY.count]);
  s = set({ asks: [{ value: V, seen: SEEN }, Object.assign({}, N)] }); await Promise.all([s.w.run(), s.w.run()]); check('two looks at once: each ask sent once', [s.A.sent.length, s.row(0).status, s.row(1).status], [2, 'done', 'done']);
  homes.forEach(h => fs.rmSync(h, { recursive: true, force: true }));

  if (failures.length) { console.log('FAILED ' + failures.length + '\n  ' + failures.join('\n  ')); process.exit(1); }
  console.log('All ' + pass + ' checks passed.');
})().catch(e => { console.log('FAIL ' + e.stack); process.exit(1); });
