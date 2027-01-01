/* ============================================================
   Who has a listing's task, and a comment on it, the desktop app's half (helper/talk-write.js): one row, one write to Asana, once, or one sentence why
   not; a comment never twice. And the team's accounts. Made-up people and words, an in-memory database and a fake Asana: nothing here reaches anything real.
     node scripts/test-talk-write.js
   ============================================================ */
'use strict';
const fs = require('fs'), path = require('path'), os = require('os');
const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-talk-write-'));
process.env.GVC_HELPER_HOME = HOME;
globalThis.fetch = async () => { throw new Error('a real fetch was made'); };
const AW = require('../helper/asana-write.js');
const TW = require('../helper/talk-write.js');
const TF = require('../assets/js/talk-fix.js');
const NT = require('../helper/notices.js');
const { asanaWritePoll } = require('../helper/runner.js');
const { createClient } = require('../helper/supabase.js');
const S = TF.SAY;

let pass = 0, fail = 0;
function check(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want === undefined ? true : want);
  ok ? pass++ : fail++;
  if (!ok) console.log('  FAIL ' + name + '\n      expected ' + JSON.stringify(want === undefined ? true : want) + '\n      got      ' + JSON.stringify(got));
}
const copy = x => JSON.parse(JSON.stringify(x));
const NOW = new Date('2027-03-10T17:00:00Z');
const ago = min => new Date(NOW.getTime() - min * 60000).toISOString();
const PROJECT = { NYC: 'P1', NJ: 'P2', FL: 'P3' };
const CFG = { asanaToken: 'tok', asana: { listings: PROJECT, workspace: 'W' } };
const WORDS = 'Ayuen Gai (from the workspace): the madeup words';
const ME = '900', TASK = '500', STEP = '601';

function fakeDb(T) {
  const db = { T, said: {}, failUpdate: null, selects: [] };
  const where = (rows, w) => (w || []).reduce((r, f) => { const m = /^([a-z_]+)=in\.\(([^)]*)\)$/.exec(f); if (!m) throw new Error('not a filter: ' + f); return r.filter(x => m[2].split(',').includes(x[m[1]])); }, rows);
  const match = (r, m) => Object.keys(m || {}).every(k => r[k] === m[k]);
  return Object.assign(db, {
    select: async (t, m, cols, o) => {
      db.selects.push([t, m]);
      if (db.failSelect && db.failSelect(t, m)) throw new Error('database away');
      let r = where((T[t] || []).filter(x => match(x, m)), o && o.where);
      if (o && o.order) { const [k, d] = o.order.split('.'); r = r.slice().sort((a, b) => String(a[k]).localeCompare(String(b[k])) * (d === 'desc' ? -1 : 1)); }
      return copy(o && o.limit ? r.slice(0, o.limit) : r);
    },
    update: async (t, m, patch, o) => {
      if (db.failUpdate && db.failUpdate(t, patch)) throw new Error('database away');
      const hit = (T[t] || []).filter(x => match(x, m));
      hit.forEach(x => {
        Object.assign(x, copy(patch));
        if (t === 'asana_writes' && x.field === 'comment' && (x.status === 'done' || x.status === 'failed')) x.value = { print: x.value.print };   // the database's trigger
      });
      return copy(hit);
    },
    insert: async (t, rows) => { (T[t] = T[t] || []).push(...copy([].concat(rows))); return rows; },
    upsert: async (t, rows, on) => {
      if (t === 'sync_state') { rows.forEach(r => { (db.said[r.kind] = db.said[r.kind] || []).push(r.detail); }); return rows; }
      const list = (T[t] = T[t] || []);
      copy(rows).forEach(r => { const had = list.find(x => x[on] === r[on]); if (had) Object.assign(had, r); else list.push(r); });
      return rows;
    },
    rpc: async () => ({ ok: true })
  });
}

/* a task, its step, its stories (oldest first, 100 to a page) and the workspace's accounts */
function fakeAsana(o) {
  const a = { calls: [], puts: [], posts: [], gets: 0, meAsked: 0, stories: copy(o.stories || []) };
  a.tasks = {
    [TASK]: Object.assign({ name: '9 Made Up Rd - 2', completed: false, assignee: { gid: '11' }, memberships: [{ project: { gid: 'P1' }, section: { name: 'Active' } }] }, o.task),
    [STEP]: Object.assign({ completed: false, resource_subtype: 'default_task', parent: { gid: TASK }, assignee: { gid: '11' }, memberships: [] }, o.step)
  };
  const ok = (data, more) => ({ ok: true, status: 200, headers: { get: () => null }, json: async () => Object.assign({ data }, more) });
  const no = status => ({ ok: false, status, headers: { get: () => '1' } });
  a.story = (text, more) => Object.assign({ gid: 's' + a.stories.length, type: 'comment', text, created_at: ago(1), created_by: { gid: ME } }, more);
  a.fetch = async (url, init) => {
    const p = String(url).replace('https://app.asana.com/api/1.0', ''), at = p.split('?')[0], method = (init && init.method) || 'GET', q = new URLSearchParams(p.split('?')[1] || '');
    if (/\?opt_fields=followers\.gid$/.test(p)) return ok({ followers: Array.from({ length: o.followers || 0 }, (_, i) => ({ gid: 'f' + i })) });
    a.calls.push(method + ' ' + at);
    if (at === '/users/me') { a.meAsked++; return ok({ gid: ME, name: 'The app' }); }
    let m;
    if ((m = /^\/tasks\/(\d+)\/stories$/.exec(at))) {
      if (method === 'GET') {
        if (o.storiesFail && o.storiesFail(a)) return no(500);
        const from = +(q.get('offset') || 0), more = from + 100 < a.stories.length;
        return ok(copy(a.stories.slice(from, from + 100)), { next_page: more ? { offset: String(from + 100) } : null });
      }
      const text = JSON.parse(init.body).data.text;
      a.posts.push(text);
      const how = o.post ? o.post(a, text) : null;
      if (how === 'network') throw new Error('network');
      if (typeof how === 'number') return no(how);
      a.stories.push(a.story(text, { created_at: NOW.toISOString() }));
      return ok(how === 'nothing' ? {} : { gid: 'new' });
    }
    const task = (m = /^\/tasks\/(\d+)$/.exec(at)) && a.tasks[m[1]];
    if (!task || o.missing) return no(404);
    if (method === 'GET') { a.gets++; if (o.onGet) o.onGet(a); if (o.getFails && o.getFails(a)) throw new Error('network'); return ok(copy(task)); }
    const body = JSON.parse(init.body).data;
    a.puts.push(body);
    const how = o.put ? o.put(a, body) : null;
    if (how === 'network') throw new Error('network');
    if (typeof how === 'number') return no(how);
    if (how !== 'nothing') a.give(m[1], body.assignee);
    return ok(how === 'nothing' ? {} : copy(task));
  };
  a.give = (gid, who) => { a.tasks[gid].assignee = who === null ? null : { gid: who }; };
  return a;
}

const SWITCH = { on: true, markets: ['NYC', 'NJ', 'FL'], assign: true, comments: true };
const listing = o => Object.assign({ id: 'me', market: 'NYC', kind: 'sale', stage: 'Live', asana_gid: TASK, asana: { gid: TASK, name: '9 Made Up Rd - 2', section: 'Active' } }, o);
const row = (kind, o) => Object.assign(kind === 'comment' ? { field: 'comment', asana_field: 'Comment', value: { text: WORDS, print: 'abc' } }
  : { field: 'assign', asana_field: 'Assignee', value: { from: '11', to: '22' } },
{ id: 'w1', property_id: 'me', task_gid: TASK, status: 'waiting', asked_by: 'Ayuen Gai', asked_uid: 'u1', asked_at: ago(1) }, o);
const stepRow = o => row('assign', Object.assign({ task_gid: STEP, asana_field: 'Order Photos' }, o));

let homes = 0;
async function go(o) {
  o = o || {};
  const dir = fs.mkdtempSync(path.join(HOME, 'h' + (homes++) + '-'));
  if (o.sw !== null) fs.writeFileSync(path.join(dir, 'fix-write.json'), JSON.stringify(o.sw || SWITCH));
  if (o.count) fs.writeFileSync(path.join(dir, TW.COUNT[o.kind || 'assign']), o.count);
  const T = Object.assign({ asana_writes: [o.raw || (o.kind === 'comment' ? row('comment', o.row) : row('assign', o.row))], properties: [listing(o.p)], members: [{ user_id: 'u1', active: true, role: 'ops', market: 'NYC', markets: [] }],
    asana_users: [{ gid: '11', name: 'A' }, { gid: '22', name: 'B' }], changes: [], notices: [] }, o.T);
  const db = fakeDb(T), a = fakeAsana(o), logs = [], sent = [];
  if (o.tweak) o.tweak(db, a);
  TW.STATE.me = null;
  const run = () => AW.writeWaiting({ db, cfg: CFG, fetch: a.fetch, home: dir, now: o.now || NOW, sleep: async () => { if (o.onSleep) o.onSleep(a, db); }, log: m => logs.push(m), onSent: w => sent.push(w.task_gid),
    nameState: { at: 0 }, priceState: { at: 0 }, talkState: { assign: { at: 0 }, comment: { at: 0 } }, fixLooked: o.looked || new Set() });
  const noisy = [], was = console.log; console.log = m => { noisy.push(String(m)); };
  let result; try { result = await run(); } finally { console.log = was; }
  const r = { result, T, a, db, dir, sent, logs: logs.concat(noisy), run, get row() { return T.asana_writes[0]; } };
  r.count = kind => { try { return JSON.parse(fs.readFileSync(path.join(dir, TW.COUNT[kind || o.kind || 'assign']), 'utf8')).n; } catch (e) { return null; } };
  r.is = [r.row.status, r.row.error || null, a.puts.length + a.posts.length];
  return r;
}
const refused = async (name, said, o) => { const r = await go(o); check(name, r.is, ['failed', said, 0]); return r; };
const passes = async (name, o) => { const r = await go(o); check(name, r.is, ['done', null, 1]); return r; };
const C = o => Object.assign({ kind: 'comment' }, o);

(async () => {
  /* ---------- assigning: the write ---------- */
  {
    const r = await passes('a listing is given to somebody', {});
    check('one PUT of the assignee and nothing else', r.a.puts, [{ assignee: '22' }]);
    check('the run, the count, the read again, the word', [r.result, r.count(), r.sent, r.db.said['assign-write'], r.db.said['comment-write']], [{ done: 1, failed: 0 }, 1, [TASK], ['on:NYC,NJ,FL'], ['on:NYC,NJ,FL']]);
    check('Asana is not asked who we are, nor for any story', [r.a.meAsked, r.a.calls.some(c => /stories/.test(c))], [0, false]);
    const n = await passes('given to nobody', { row: { value: { from: '11', to: null } } });
    check('nobody is a null', n.a.puts, [{ assignee: null }]);
    await passes('from nobody', { row: { value: { from: null, to: '22' } }, task: { assignee: null } });
    const there = await go({ task: { assignee: { gid: '22' } } });
    check('they have it already: done, nothing sent, nothing counted', [there.is, there.count()], [['done', null, 0], null]);
    const st = await passes('a step is given to somebody', { raw: stepRow() });
    check('the step is what changes, and the listing is what is read again', [st.a.calls.filter(c => /^PUT/.test(c)), st.sent], [['PUT /tasks/' + STEP], [TASK]]);
  }

  /* ---------- assigning: each refusal, nothing sent ---------- */
  await refused('over ten minutes old', S.old, { row: { asked_at: ago(11) } });
  check('its own age is asked again as it is written', await TW.writeAssignRow({ asked_at: ago(11) }, { at: NOW }).then(() => null, e => e.said), S.old);
  check('the same for a comment', await TW.writeCommentRow({ asked_at: ago(11) }, { at: NOW }).then(() => null, e => e.said), S.old);
  for (const [name, value] of [['no from', { to: '22' }], ['no to', { from: '11' }], ['the same', { from: '11', to: '11' }], ['a name', { from: '11', to: 'Bo' }], ['a number', { from: '11', to: 22 }]])
    await refused('not an ask\'s shape: ' + name, S.wrong, { row: { value } });
  await refused('no such listing', S.link, { row: { property_id: 'nobody' }, T: { members: [{ user_id: 'u1', active: true, role: 'owner' }] } });
  await refused('a step of a listing that is gone', S.link, { raw: stepRow({ property_id: 'nobody' }), T: { members: [{ user_id: 'u1', active: true, role: 'owner' }] } });
  await refused('no sign-in on the row, and a member who has none yet', S.person, { row: { asked_uid: null }, T: { members: [{ user_id: null, active: true, role: 'owner' }] } });
  {
    const r = await go({ onGet: a => { if (a.gets === 2) a.give(TASK, '22'); } });
    check('given to them by hand just before the send: done, nothing sent, and the day has it back', [r.is, r.count()], [['done', null, 0], 0]);
  }
  await refused('a listing\'s row whose task is not the listing\'s any more', S.link, { p: { asana_gid: '501' } });
  await refused('a market that is off', S.dark, { sw: Object.assign({}, SWITCH, { markets: ['NJ'] }) });
  await refused('archived here', S.fit, { p: { stage: 'Archived' } });
  await refused('a person who is not in the accounts', S.someone, { row: { value: { from: '11', to: '33' } } });
  await refused('in another project', S.link, { task: { memberships: [{ project: { gid: 'P9' }, section: { name: 'Active' } }] } });
  await refused('the task is gone', S.gone, { missing: true });
  await refused('marked a duplicate', S.duplicate, { task: { name: '9 Made Up Rd - 2 [Duplicate]' } });
  await refused('marked complete', S.complete, { task: { completed: true } });
  await refused('in TJ New Dev', S.fit, { task: { memberships: [{ project: { gid: 'P1' }, section: { name: '🏗️TJ New Dev' } }] } });
  {
    const r = await refused('somebody else has it', S.newer, { task: { assignee: { gid: '44' } } });
    check('who has it is kept for the page', r.row.seen, { v: '44' });
    check('nobody has it, and somebody was expected', (await refused('emptied', S.newer, { task: { assignee: null } })).row.seen, { v: null });
  }
  await refused('a step, its listing marked complete in Asana meanwhile', S.complete, { raw: stepRow(), task: { completed: true } });
  await refused('a step, its listing marked a duplicate', S.duplicate, { raw: stepRow(), task: { name: '9 Made Up Rd - 2 [Duplicate]' } });
  await refused('a step, its listing in another project', S.link, { raw: stepRow(), task: { memberships: [{ project: { gid: 'P9' }, section: { name: 'Active' } }] } });
  await refused('a step marked a duplicate itself', S.duplicate, { raw: stepRow(), step: { name: 'Pour the slab [Duplicate]' } });
  await refused('a step under another task', S.step, { raw: stepRow(), step: { parent: { gid: '999' } } });
  await refused('a step that is done', S.step, { raw: stepRow(), step: { completed: true } });
  await refused('a step that is an approval', S.step, { raw: stepRow(), step: { resource_subtype: 'approval' } });
  await refused('a step that is in a project too', S.step, { raw: stepRow(), step: { memberships: [{ project: { gid: 'P1' } }] } });
  await refused('a step somebody else has', S.newer, { raw: stepRow(), step: { assignee: { gid: '44' } } });
  await refused('no sign-in on the row, whatever name it carries', S.person, { row: { asked_uid: null } });
  await refused('no name and no sign-in', S.person, { row: { asked_uid: null, asked_by: null } });
  await refused('whoever asked has left the team', S.person, { T: { members: [] } });
  await refused('an ops manager of another market', S.person, { T: { members: [{ user_id: 'u1', active: true, role: 'ops', market: 'NJ', markets: [] }] } });
  await refused('two people with one name: the other one may, this sign-in may not', S.person,
    { T: { members: [{ user_id: 'u2', name: 'Ayuen Gai', active: true, role: 'owner' }, { user_id: 'u1', name: 'Ayuen Gai', active: true, role: 'agent' }] } });
  await passes('the sign-in that may, among two with one name', { row: { asked_uid: 'u2' }, T: { members: [{ user_id: 'u2', name: 'Ayuen Gai', active: true, role: 'owner' }, { user_id: 'u1', name: 'Ayuen Gai', active: true, role: 'agent' }] } });
  for (const kind of ['assign', 'comment']) {
    // removed after the press was taken up: during the first read of the task, before the look that comes just before the send
    const T = { members: [{ user_id: 'u1', active: true, role: 'admin' }] };
    await refused(kind + ': removed from the team between the press and the send', S.person, { kind, T, onGet: a => { if (a.gets === 1) T.members.length = 0; } });
    await refused(kind + ': the task is ticked complete between the first look and the send', S.complete, { kind, onGet: a => { if (a.gets === 2) a.tasks[TASK].completed = true; } });
  }
  {
    const r = await refused('changed by hand just before the send', S.newer, { onGet: a => { if (a.gets === 2) a.give(TASK, '44'); } });
    check('and the day has it back', r.count(), 0);
    const q = await go({ put: () => 429, onSleep: a => a.give(TASK, '44') });
    check('Asana busy, then a teammate\'s change: not written over, and given back', [q.is, q.a.tasks[TASK].assignee.gid, q.count()], [['failed', S.newer, 1], '44', 0]);
    check('Asana busy once: sent again', (await go({ put: a => (a.puts.length === 1 ? 429 : null) })).is, ['done', null, 2]);
  }

  /* ---------- assigning: the day, the people, an unclear answer ---------- */
  await refused('the day\'s thirty are used', S.cap, { count: '{"day":"2027-03-10","n":30}' });
  await passes('the thirtieth goes', { count: '{"day":"2027-03-10","n":29}' });
  await refused('a damaged count', S.count, { count: '{oops' });
  {
    const over = await refused('the followers and the new person make 51', 'that would tell 51 people at once, and the limit is 50', { followers: 50 });
    check('nothing sent, so not one of the thirty', over.count(), 0);
    await passes('49 and the new person', { followers: 49 });
    await passes('taking it off adds nobody', { followers: 50, row: { value: { from: '11', to: null } } });
  }
  for (const how of ['network', 500]) await passes('no clear answer (' + how + '), but it landed', { put: (a, b) => { a.give(TASK, b.assignee); return how; } });
  check('a server error and it is not there yet: it may still land, so never "did not save it"', [(await go({ put: () => 500 })).is, (await go({ put: () => 'network' })).is], Array(2).fill(['failed', S.maybe, 1]));
  check('an answer that says nothing is read back', (await go({ put: () => 'nothing' })).is, ['failed', S.unsaved, 1]);
  check('an answer that says nothing is not "nobody"', (await go({ put: () => 'nothing', row: { value: { from: '11', to: null } } })).is, ['failed', S.unsaved, 1]);
  check('somebody else is there afterwards', (await go({ put: a => { a.give(TASK, '44'); return 500; } })).is, ['failed', S.maybe, 1]);
  check('refused by Asana', (await go({ put: () => 400 })).is, ['failed', S.no, 1]);
  for (const landed of [true, false]) {
    let down = true;
    const r = await go({ put: (a, b) => { if (landed) a.give(TASK, b.assignee); return 500; }, getFails: a => a.puts.length > 0 && down });
    const first = r.is; down = false; await r.run();
    check('no answer and no read back: half-done, looked up, never sent again (' + (landed ? 'it landed' : 'it did not') + ')', [first, r.row.status, r.a.puts.length], [['working', null, 1], landed ? 'done' : 'working', 1]);
  }

  /* ---------- a comment ---------- */
  {
    const r = await passes('a comment goes', C());
    check('one POST of exactly the text', r.a.posts, [WORDS]);
    check('done, the words emptied, counted, no read of the listing, its own count file', [r.row.value, r.count(), r.sent, fs.existsSync(path.join(r.dir, TW.COUNT.assign))], [{ print: 'abc' }, 1, [], false]);
    check('our account is asked once, however often the comments are searched', r.a.meAsked, 1);
    const old = Array.from({ length: 250 }, (_, i) => ({ gid: 'o' + i, type: i % 2 ? 'system' : 'comment', text: 'x' + i, created_at: ago(600), created_by: { gid: '7' } }));
    const mine = { gid: 'm', type: 'comment', text: WORDS, created_at: ago(0.5), created_by: { gid: ME } };
    const found = await go(C({ stories: old.concat(mine) }));
    check('it is on page three already: done, nothing posted, nothing counted', [found.is, found.count()], [['done', null, 0], null]);
    await passes('the same words by somebody else are not ours', C({ stories: [Object.assign({}, mine, { created_by: { gid: '7' } })] }));
    await passes('the same words from before the press are not this one', C({ stories: [Object.assign({}, mine, { created_at: ago(4) })] }));
    check('a clock a minute or so out still counts', (await go(C({ stories: [Object.assign({}, mine, { created_at: ago(2.5) })] }))).is, ['done', null, 0]);
    await passes('a line Asana wrote itself is not a comment', C({ stories: [Object.assign({}, mine, { type: 'system' })] }));
    await passes('other words are other words', C({ stories: [Object.assign({}, mine, { text: WORDS + '.' })] }));
  }
  for (const how of ['network', 500, 'nothing']) {
    const landed = how === 'nothing' ? {} : { post: (a, t) => { a.stories.push(a.story(t, { created_at: NOW.toISOString() })); return how; } };
    await passes('no clear answer (' + how + '), and it is there: done', C(how === 'nothing' ? { post: () => 'nothing' } : landed));
    if (how === 'nothing') continue;
    const r = await go(C({ post: () => how }));
    check('no clear answer (' + how + '), and it is not there: nobody knows, and it is sent once', [r.is, r.count()], [['failed', S.maybe, 1], 1]);
  }
  check('no clear answer, and the search fails too', (await go(C({ post: () => 500, storiesFail: a => a.posts.length > 0 }))).is, ['failed', S.maybe, 1]);
  await refused('the comments cannot be read: nothing is sent', S.away, C({ storiesFail: () => true }));
  {
    const many = Array.from({ length: 100 * TW.STORY_PAGES + 1 }, (_, i) => ({ gid: 'o' + i, type: 'system', text: '', created_at: ago(600), created_by: { gid: '7' } }));
    await refused('more pages than the cap is "nobody knows", never "not there"', S.maybe, C({ stories: many }));
    await passes('exactly the cap is read through', C({ stories: many.slice(1) }));
  }
  check('refused by Asana', (await go(C({ post: () => 400 }))).is, ['failed', S.no, 1]);
  {
    const r = await go(C({ post: a => (a.posts.length === 1 ? 429 : null) }));
    check('Asana busy once, which takes nothing: sent again', [r.is, r.a.stories.length], [['done', null, 2], 1]);
    const q = await go(C({ post: () => 429, onSleep: a => a.stories.push(a.story(WORDS)) }));
    check('busy, and it is there by the next look: done, not sent again', [q.is, q.count()], [['done', null, 1], 0]);
    const m = await go(C({ post: () => 429, onSleep: a => { a.tasks[TASK].completed = true; } }));
    check('busy, and the task was ticked meanwhile: nothing more, and given back', [m.is, m.count()], [['failed', S.complete, 1], 0]);
  }
  await refused('no words', S.wrong, C({ row: { value: { print: 'abc' } } }));
  await refused('a comment on a step\'s task', S.link, C({ row: { task_gid: STEP } }));
  await refused('a comment, switched off for its market', S.dark, C({ sw: Object.assign({}, SWITCH, { markets: ['NJ'] }) }));
  await refused('a comment on a duplicate', S.duplicate, C({ task: { name: 'x [duplicate]' } }));
  await refused('a comment, the day\'s thirty used', S.cap, C({ count: '{"day":"2027-03-10","n":30}' }));
  await refused('51 followers are not told', 'that would tell 51 people at once, and the limit is 50', C({ followers: 51 }));
  await passes('50 are', C({ followers: 50 }));

  /* ---------- the log ---------- */
  for (const o of [C(), C({ post: () => 400 }), C({ T: { members: [] } }), {}, { task: { assignee: { gid: '44' } } }, { put: () => 400 }]) {
    const r = await go(o);
    check('the log holds no words, name or id', /madeup|Ayuen|500|601|\bu1\b|\b11\b|\b22\b|\b44\b|\bme\b/i.test(r.logs.join('\n').replace(/^\S+Z /gm, '')), false);
  }

  /* ---------- left half-done, old rows, the switches ---------- */
  for (const kind of ['assign', 'comment']) {
    const there = kind === 'assign' ? { task: { assignee: { gid: '22' } } } : { stories: [{ gid: 'm', type: 'comment', text: WORDS, created_at: ago(1), created_by: { gid: ME } }] };
    let r = await go(Object.assign({ kind, row: { status: 'working' } }, there));
    check(kind + ' half-done and there: done, never sent', r.is, ['done', null, 0]);
    r = await go(Object.assign({ kind, row: { status: 'working' }, sw: null }, there));
    check(kind + ' half-done and there, with the switch off: still looked up', r.is, ['done', null, 0]);
    const looked = new Set();
    r = await go({ kind, row: { status: 'working' }, looked });
    const calls = r.a.calls.length; await r.run();
    check(kind + ' half-done and not there yet: asked once, left as it is', [r.is, calls > 0, r.a.calls.length === calls], [['working', null, 0], true, true]);
    r = await go({ kind, row: { status: 'working', asked_at: ago(11) } });
    check(kind + ' half-done for ten minutes: nobody knows', r.is, ['failed', S.unsure, 0]);
    r = await go({ kind, row: { asked_at: ago(11) }, sw: null });
    check(kind + ' waiting too long is failed with the switch off, Asana not asked', [r.is, r.a.calls], [['failed', S.old, 0], []]);
    for (const [why, sw] of [['no file', null], ['not named', { on: true, markets: ['NYC'], prices: true }], ['a word', Object.assign({}, SWITCH, { assign: 'true', comments: 'true' })], ['on is not true', Object.assign({}, SWITCH, { on: false })]]) {
      r = await go({ kind, sw });
      check(kind + ', off (' + why + '): waits, Asana not asked, nothing said', [r.is, r.a.calls, r.db.said['assign-write'], r.db.said['comment-write']], [['waiting', null, 0], [], undefined, undefined]);
    }
  }
  {
    const r = await go({ raw: row('comment', { status: 'working', value: { print: 'abc' } }) });
    check('a half-done comment whose words are gone ends at once', [r.is, r.a.calls], [['failed', S.unsure, 0], []]);
    const two = () => ({ asana_writes: [row('assign', { asked_at: ago(2) }), row('comment', { id: 'w2' })] });
    for (const [name, sw, want, words] of [['only assigning on', { on: true, markets: ['NYC'], assign: true }, ['done', 'waiting'], ['on:NYC', undefined]], ['only comments on', { on: true, markets: ['NYC'], comments: true }, ['waiting', 'done'], [undefined, 'on:NYC']]]) {
      const x = await go({ T: two(), sw });
      check(name + ': only its own rows, and its own word', [x.T.asana_writes.map(w => w.status), ['assign-write', 'comment-write'].map(k => x.db.said[k] && x.db.said[k][0])], [want, words]);
    }
    let dir = null;
    const T = { asana_writes: [row('assign', { asked_at: ago(2) }), row('assign', { id: 'w2', value: { from: '22', to: '11' } })] };
    const x = await go({ T, put: () => { dir = fs.readdirSync(HOME).filter(n => n.startsWith('h' + (homes - 1) + '-'))[0]; fs.writeFileSync(path.join(HOME, dir, 'fix-write.json'), '{"on":true,"markets":["NYC"]}'); } });
    check('the switch is read again before each row', x.T.asana_writes.map(w => w.status), ['done', 'waiting']);
    const f = await go(C({ failUpdate: 1, tweak: db => { db.failUpdate = (t, patch) => t === 'asana_writes' && patch.status === 'done'; } }));
    check('posted, but the row cannot be marked: half-done', f.is, ['working', null, 1]);
    f.db.failUpdate = null; await f.run();
    check('and the next run finds it there, without a second post', [f.row.status, f.a.posts.length], ['done', 1]);
  }
  {
    const look = async (sw, field) => {
      const dir = fs.mkdtempSync(path.join(HOME, 'l-'));
      fs.writeFileSync(path.join(dir, 'fix-write.json'), JSON.stringify(sw));
      return asanaWritePoll({ asanaToken: 'tok', home: dir }, fakeDb({ asana_writes: [{ id: 'w', status: 'waiting', field }], notices: [] }))();
    };
    const A = { on: true, markets: ['NYC'], assign: true }, B = { on: true, markets: ['NYC'], comments: true };
    check('the fifteen-second look starts the writer for each, only while its own switch is on', [await look(A, 'assign'), await look(A, 'comment'), await look(B, 'comment'), await look(B, 'assign')], [true, false, true, false]);
  }

  /* ---------- the accounts ---------- */
  {
    const users = [{ gid: '1', name: 'Sam Made', email: 'sam@gvcrealestateteam.com' }, { gid: '2', name: 'Jo Up', email: 'Jo.Up@GVCRealEstateTeam.com' }, { gid: '3', name: 'Sam Made', email: 'sam.m@gvcrealestateteam.com' },
      { gid: '4', name: 'Out Side', email: 'o@elsewhere.com' }, { gid: '5', name: 'Look Alike', email: 'x@gvcrealestateteam.com.au' }, { gid: '6', name: 'Other', email: 'y@notgvcrealestateteam.com' }, { gid: '7', name: 'No Mail' }];
    const keep = async o => {
      const dir = fs.mkdtempSync(path.join(HOME, 'a-'));
      if (o.sw !== null) fs.writeFileSync(path.join(dir, 'fix-write.json'), JSON.stringify(o.sw || { on: true, markets: ['NYC'], comments: true }));
      const T = { asana_users: copy(o.had || []) }, db = fakeDb(T), asked = [], logs = [];
      const fetch = async url => {
        const q = new URL(url).searchParams; asked.push(new URL(url).pathname.replace('/api/1.0', '') + ' ' + q.get('workspace') + ' ' + q.get('opt_fields'));
        if (o.status) return { ok: false, status: o.status, headers: { get: () => null } };
        const list = o.users || users, from = +(q.get('offset') || 0);
        return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ data: copy(list.slice(from, from + 2)), next_page: from + 2 < list.length ? { offset: String(from + 2) } : null }) };
      };
      TW.STATE.empty = false;
      let r, threw = null;
      try { r = await TW.keepAccounts({ db, cfg: Object.assign({ home: dir }, CFG), fetch, now: NOW, sleep: async () => {}, log: m => logs.push(m) }); } catch (e) { threw = e.message; }
      return { r, threw, T, asked, logs };
    };
    const g = await keep({});
    check('the team\'s accounts alone, every page, a short name only where two have one', g.T.asana_users.map(u => [u.gid, u.name, u.short, u.seen_at === NOW.toISOString()]),
      [['1', 'Sam Made', 'sam', true], ['2', 'Jo Up', null, true], ['3', 'Sam Made', 'sam.m', true]]);
    check('asked of the team\'s workspace, page after page', [g.r, g.asked.length, g.asked[0]], [{ ok: true, accounts: 3 }, 4, '/users W name,email']);
    check('no address is stored or logged', /@/.test(JSON.stringify(g.T) + g.logs.join()), false);
    const off = await keep({ sw: { on: true, markets: ['NYC'], prices: true } });
    check('both switches off: not run, Asana not asked', [off.r, off.asked], [{ held: true, off: true }, []]);
    check('either switch is enough', (await keep({ sw: { on: true, markets: ['NYC'], assign: true } })).r.ok, true);
    const had = [{ gid: '1', name: 'Sam Made', short: null, seen_at: ago(9000) }];
    for (const [what, more] of [['a failed read', { status: 500 }], ['an empty read', { users: [] }], ['nobody of the team', { users: [users[3]] }]]) {
      const x = await keep(Object.assign({ had }, more));
      check(what + ' changes nothing, and is a failure once there is a list', [!!x.threw, x.T.asana_users], [true, had]);
      const y = await keep(more);
      check(what + ' with no list yet is asked again', [y.r, y.threw, y.T.asana_users, y.logs.length], [{ held: true }, null, [], 1]);
    }
    const more = await keep({ had: [{ gid: '99', name: 'Gone Since', short: null, seen_at: ago(9000) }] });
    check('nothing is deleted', more.T.asana_users.some(u => u.gid === '99'), true);
  }
  {
    const urls = [];
    const db = createClient({ supabaseUrl: 'https://x.test', publishableKey: 'k', helperEmail: 'a@b.test', helperPassword: 'p' }, { fetch: async url => {
      urls.push(String(url));
      return /\/auth\//.test(url) ? { ok: true, json: async () => ({ access_token: 't', refresh_token: 'r' }) } : { ok: true, status: 200, headers: { get: () => null }, json: async () => [] };
    } });
    await db.select('asana_users');
    check('the accounts are read in order of gid, having no id', /order=gid(&|$)/.test(urls[urls.length - 1]), true);
  }

  /* ---------- nothing queues a row but a person's press ---------- */
  {
    const dir = path.join(__dirname, '..', 'helper');
    const walk = d => fs.readdirSync(d, { withFileTypes: true }).reduce((l, e) => l.concat(e.isDirectory() ? (/node_modules|fixtures/.test(e.name) ? [] : walk(path.join(d, e.name))) : /\.js$/.test(e.name) ? [path.join(d, e.name)] : []), []);
    const queues = src => /\.(insert|upsert)\(\s*['"`]asana_writes/.test(src) || /rpc\(\s*['"`]ask_(assign|comment)/.test(src) || /rest\/v1\/(rpc\/ask_(assign|comment)|asana_writes)/.test(src) ||
      /field\s*:\s*(['"`](assign|comment)['"`]|(TF|F)\.(ASSIGN|COMMENT))/.test(src);
    check('the reading of the code catches each way of queuing one', ["db.insert('asana_writes', r)", "db.rpc('ask_comment', x)", "db.rpc('ask_assign', x)", "{ field: 'assign' }", '{ field: TF.COMMENT }'].map(queues), [true, true, true, true, true]);
    const files = walk(dir);
    check('nothing in helper/ queues an assignment or a comment', [files.length > 40, files.filter(f => queues(fs.readFileSync(f, 'utf8'))).map(f => path.relative(dir, f))], [true, []]);
  }

  console.log(pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
