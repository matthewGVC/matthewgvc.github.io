/* ============================================================
   An ask that is also a task in Asana (migration *_asks_in_asana.sql with helper/ask-tasks.js), against a local Postgres (PGlite) and a stand-in Asana.
     - the switch's word, and which asks get a task
     - making it: once, whatever Asana answers and wherever the app stops; the two sorting fields; the limits
     - every button, by role and by how the ask stands; a change in Asana before, during and after a press; no answer; a press ten minutes old
     - the copy; the asker's mark; what is left out of a development's hints; the undo

   Plain Node:  node scripts/test-asks-asana-db.js
   ============================================================ */
'use strict';

const fs = require('fs'), path = require('path'), os = require('os');
const { PGlite } = require('@electric-sql/pglite');
const T = require('../helper/ask-tasks.js'), A = require('../assets/js/asks.js'), W = require('../helper/asana-write.js');
const DIR = path.join(__dirname, '..', 'supabase', 'migrations'), UNDO = path.join(__dirname, '..', 'supabase', 'undo');
console.log = (l => (...x) => { if (!/notices:/.test(String(x[0]))) l(...x); })(console.log);

let pass = 0;
const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}
const stubs = fs.readFileSync(path.join(__dirname, 'test-asks-db.js'), 'utf8').split('const STUBS = `')[1].split('`;')[0];
const D = 'gvcrealestateteam.com', NO = 'not allowed', P = '1211384244337827', ME = '100', HOUR = 36e5, MIN = 6e4;

(async () => {
  const file = fs.readdirSync(DIR).filter(f => /^\d{4}_asks_in_asana\.sql$/.test(f))[0], pg = new PGlite(), id = {};
  await pg.exec(stubs);
  const q = async (sql, p) => (await pg.query(sql, p)).rows, files = fs.readdirSync(DIR).filter(f => /^\d{4}_.*\.sql$/.test(f)).sort(), sqlOf = f => fs.readFileSync(path.join(DIR, f), 'utf8');
  const user = async (key, email) => { id[key] = (await q('insert into auth.users (email, email_confirmed_at) values ($1, now()) returning id', [email]))[0].id; await pg.query('insert into auth.identities (user_id, provider, email) values ($1, $2, $3)', [id[key], 'email', email]); };
  await user('matt', 'matthew@' + D); await user('helper', 'helper@' + D); await user('shared', 'team@' + D); await user('tv', 'tv@' + D); await user('stranger', 'x@example.com');
  for (const f of files.filter(f => f < '0004')) await pg.exec(sqlOf(f));
  for (let n = 1; n <= 2; n++) for (const f of files.filter(f => f >= '0004')) { try { await pg.exec(sqlOf(f)); } catch (e) { failures.push('apply ' + f + ' (round ' + n + '): ' + e.message); } }
  const member = async (key, role, markets) => { await user(key, key + '@' + D); await pg.query("insert into public.members (user_id, name, initials, role, markets, email) values ($1, $2, 'XX', $3, $4, $5)", [id[key], key, role, markets, key + '@' + D]); };
  await member('admin', 'admin', null); await member('mktg', 'marketing', null); await member('mktg2', 'marketing', null); await member('ops', 'ops', ['NJ']); await member('agent', 'team', ['NJ']);
  const ALL = ['matt', 'admin', 'mktg', 'ops', 'agent', 'shared', 'helper', 'tv', 'stranger'];
  const as = async (who, sql, params) => { await pg.query("select set_config('request.jwt.claim.sub', $1, false)", [id[who]]); await pg.exec('set role authenticated');
    try { return await pg.query(sql, params); } finally { await pg.exec("reset role; select set_config('request.jwt.claim.sub', '', false);"); } };
  // one connection, and what changes who is asking spans several lines: one at a time
  let line = Promise.resolve(); const inLine = f => { const r = line.then(f); line = r.catch(() => {}); return r; };
  const call = (who, fn, params) => inLine(async () => { try { return (await as(who, 'select public.' + fn + '(' + (params || []).map((_, i) => '$' + (i + 1)).join(', ') + ') r', params || [])).rows[0].r; } catch (e) { return e.message; } });
  const tally = async f => { const o = {}; for (const w of ALL) o[w] = await f(w); return o; }, only = (yes, a, b) => { const o = {}; ALL.forEach(w => { o[w] = yes.indexOf(w) > -1 ? a : b; }); return o; };
  const nj = (await q("insert into public.properties (slug, label, market, stage, stage_source, side, kind) values ('one', '1 Test St - 1A', 'NJ', 'Live', 'Asana', 'list', 'sale') returning id"))[0].id;

  /* ---------- the database as the app reaches it ---------- */
  let dead = {};   // a call that fails: { rpc name or table: true (before it lands) | 'late' (after) }
  const db = {
    ready: () => true,
    rpc: (n, a) => inLine(async () => { const ks = Object.keys(a || {}); if (dead[n] === true) throw new Error('away');
      const r = (await as('helper', 'select public.' + n + '(' + ks.map((k, i) => k + ' => $' + (i + 1)).join(', ') + ') r', ks.map(k => (a[k] && typeof a[k] === 'object' && !Array.isArray(a[k]) ? JSON.stringify(a[k]) : a[k])))).rows[0].r;
      if (dead[n] === 'late') throw new Error('away'); return Array.isArray(r) ? r[0] : r; }),
    update: (t, m, patch) => inLine(async () => { if (dead[t]) throw new Error('away'); const k = Object.keys(patch), w = Object.keys(m);
      return (await as('helper', 'update public.' + t + ' set ' + k.map((x, i) => x + ' = $' + (i + 1)).join(', ') + ' where ' + w.map((x, i) => x + ' = $' + (k.length + i + 1)).join(' and ') + ' returning *', k.map(x => (patch[x] && typeof patch[x] === 'object' ? JSON.stringify(patch[x]) : patch[x])).concat(w.map(x => m[x])))).rows; }),
    upsert: (t, rows) => inLine(() => as('helper', "insert into public.sync_state (kind, checked_at, ok, detail) values ($1, now(), $2, $3) on conflict (kind) do update set checked_at = now(), ok = $2, detail = $3", [rows[0].kind, rows[0].ok, rows[0].detail])),
    select: (t, m, cols, o) => inLine(async () => { if (dead[t]) throw new Error('away'); const rows = (await as('helper', 'select * from public.' + t)).rows;
      if (!o || !o.where) return rows; const g = /^(\w+)=gte\.(.*)$/.exec(o.where[0]); if (g) return rows.filter(r => r[g[1]] && new Date(r[g[1]]) >= new Date(g[2])); const m = /^(\w+)=in\.\((.*)\)$/.exec(o.where[0]), list = m[2].split(','); return rows.filter(r => list.indexOf(r[m[1]]) !== -1); })
  };

  /* ---------- a stand-in Asana ---------- */
  const PEOPLE = { [ME]: ['matt', 'matthew@' + D], 201: ['Mktg In Asana', 'mktg@' + D], 202: ['Ann Outside', 'ann@' + D], 203: ['admin', 'admin@' + D] }, who = g => (g ? { gid: String(g), name: PEOPLE[g][0], email: PEOPLE[g][1] } : null);
  const choice = (n, on) => ({ gid: 'o-' + n, name: n, enabled: on !== false });
  let tasks, sent, mode, clock, hook, settings, seq = 9000;
  const SETTINGS = () => [{ custom_field: { gid: 'f1', name: 'Request type', resource_subtype: 'enum', enum_options: [choice('Graphics'), choice('Social Media'), choice('Floorplans', false)] } },
    { custom_field: { gid: 'f2', name: 'Graphics Type', resource_subtype: 'enum', enum_options: ['Show Sheet', 'Brochure', 'Signage', 'Floorplans'].map(n => choice(n)) } }];
  const err = (m, s, x) => Object.assign(new Error(m), s ? { status: s } : {}, x || {});
  async function asana(method, p, body, until, again) {
    if (again && again.first) await again();
    const m = /^\/tasks\/([^?]+)/.exec(p);
    if (method === 'GET') {
      if (/^\/users\/me/.test(p)) return { gid: ME };
      const u = /^\/users\/([^?]+)/.exec(p); if (u) { const g = Object.keys(PEOPLE).find(k => PEOPLE[k][1] === decodeURIComponent(u[1])); if (!g) throw err('no', 404); return { gid: g }; }
      if (mode.get) throw mode.get === 'away' ? err('away') : err('no', mode.get);
      const t = tasks[m[1]]; if (!t) throw err('gone', 404);
      return Object.assign({}, t, { assignee: who(t.assignee), completed_by: who(t.completed_by) });
    }
    sent.push([method, p, body.data]);
    if (hook) { const h = hook; hook = null; await h(); }
    if (method === 'POST') {
      const how = mode.post; if (Array.isArray(how)) mode.post = how.slice(1); const now = Array.isArray(how) ? how[0] : how;
      if (typeof now === 'number' && now < 500) throw err('no', now);
      const g = String(++seq); if (now !== 'away' && now !== 500 || mode.lands) tasks[g] = { gid: g, name: body.data.name, notes: body.data.notes, completed: false, completed_at: null, completed_by: null, assignee: null, due_on: body.data.due_on || null, custom_fields: body.data.custom_fields || null };
      if (now === 'away') throw err('away'); if (now === 500) throw err('no', 500);
      return { gid: g };
    }
    if (typeof mode.put === 'number') throw err('no', mode.put);
    const t = tasks[m[1]], go = () => { if ('assignee' in body.data) t.assignee = body.data.assignee; else { t.completed = body.data.completed; t.completed_by = t.completed ? ME : null; t.completed_at = t.completed ? new Date().toISOString() : null; } };
    if (mode.put === 'away') { if (mode.lands) go(); throw err('away'); }
    go(); return t;
  }
  asana.telling = tells => { if (!tells) throw new Error('who is asking?'); const f = (...a) => asana(...a); return f; };
  const list = async (p, query) => { if (mode.list) throw err('away'); if (/custom_field_settings/.test(p)) return settings; return Object.values(tasks); };
  let home, w;
  const app = () => { w = T.createWorker({ db, call: asana, post: asana, list, home, project: P, now: () => new Date(clock += 5), log: () => {} }); return w; };
  const fresh = async () => { await inLine(() => pg.exec('delete from public.piece_asks')); tasks = {}; sent = []; mode = {}; hook = null; dead = {}; settings = SETTINGS(); clock = Date.now(); home = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-asks-')); app(); await w.say(); };
  const ask = async (o) => { o = Object.assign({ who: 'agent', what: 'brochure', change: false, by: null }, o); const r = await call(o.who, 'ask_piece', [o.id || require('crypto').randomUUID(), nj, null, null, o.what, o.change, 'For the open house', o.by]); return r.ask || r; };
  const of = async (a, k) => (await call(k || 'mktg', 'asks_of', [nj, null, null])).find(x => x.id === a.id), press = async (k, a, act, as1) => { const s = as1 || (await inLine(() => q('select status, taken_name from public.piece_asks where id = $1', [a.id])))[0] || {}, r = await call(k, 'press_ask', [a.id, act, s.status || null, s.taken_name || null]); return typeof r === 'string' ? r : r.ok; };
  const state = async a => (await inLine(() => q('select * from public.piece_ask_tasks where ask_id = $1', [a.id])))[0], go = sql => inLine(() => pg.exec(sql));
  const made = async o => { await fresh(); const a = await ask(o); await w.run(); return a; }, task = async a => tasks[(await state(a)).task_gid], n = m => sent.filter(x => x[0] === m).length;
  const brief = x => [x.status, x.taken_name, x.ended_name, x.task && x.task.press && [x.task.press.action, x.task.press.state, x.task.press.say]];

  /* ---------- the switch ---------- */
  await fresh(); await go("delete from public.sync_state where kind = 'ask-tasks'");
  check('the app has never said: off, and an ask gets no task', [await call('agent', 'asks_word'), (await ask()).task], ['off', null]);
  await fresh(); check('on', [await call('agent', 'asks_word'), (await ask()).task.state], ['on', 'waiting']);
  await fresh(); await go("update public.sync_state set checked_at = now() - interval '3 hours' where kind = 'ask-tasks'");
  let a = await ask(); check('on, but the PC is off: the task waits for it', [await call('agent', 'asks_word'), a.task.state], ['late', 'waiting']);
  app(); await w.run(); check('and is made when it is back', [(await of(a)).task.state, n('POST')], ['sent', 1]);
  await fresh(); fs.writeFileSync(path.join(home, T.OFF_FILE), ''); await w.say(); a = await ask(); check('switched off: no task', [await call('agent', 'asks_word'), a.task], ['off', null]);
  await fresh(); a = await ask(); fs.writeFileSync(path.join(home, T.OFF_FILE), ''); await w.run(); check('switched off while one waited: not sent', [(await of(a)).task.state, sent.length], ['waiting', 0]);

  /* ---------- making it ---------- */
  a = await made({ what: 'brochure', by: null }); let t = await task(a);
  check('one task: its name, its words, nobody on it', [n('POST'), t.name, t.assignee, Object.keys(sent[0][2]).sort(), sent[0][2].projects], [1, 'Brochure, 1 Test St - 1A', null, ['custom_fields', 'name', 'notes', 'projects'], [P]]);
  check('who asked, the note, the job and the ask\'s own number', [/Requested by agent in the workspace on /.test(t.notes), /For the open house/.test(t.notes), /workspace\/job\/\?listing=one/.test(t.notes), t.notes.indexOf('Request ' + a.id) > 0], [true, true, true, true]);
  await w.run(); await w.settle(); await w.run(); check('looked at again and again: still one', n('POST'), 1);
  const sorted = {}; for (const x of A.WHAT) { const v = T.fieldsFor(x[0], SETTINGS().map(s => s.custom_field)); sorted[x[0]] = [v.f1 || null, v.f2 || null]; }
  check('the two sorting fields, for everything that can be asked for', sorted, { showsheet: ['o-Graphics', 'o-Show Sheet'], brochure: ['o-Graphics', 'o-Brochure'], 'postcard-listed': ['o-Graphics', null], 'postcard-sold': ['o-Graphics', null], seller: ['o-Graphics', null], signage: ['o-Graphics', 'o-Signage'],
    floorplan: ['o-Graphics', 'o-Floorplans'], photos: [null, null], video: [null, null], email: ['o-Graphics', null], social: ['o-Social Media', null], other: [null, null] });
  check('the list names every kind of ask, and no other', Object.keys(T.SORT).sort(), A.WHAT.map(x => x[0]).sort());
  const off = SETTINGS(); off[0].custom_field.enum_options[0].enabled = false; check('a choice switched off, a field gone: left out', [T.fieldsFor('brochure', off.map(s => s.custom_field)), T.fieldsFor('brochure', [])], [{ f2: 'o-Brochure' }, {}]);
  await fresh(); mode.list = true; a = await ask(); await w.run(); check('the fields can\'t be read: made without them', [(await of(a)).task.state, 'custom_fields' in sent[0][2]], ['sent', false]);
  const day = (await q("select to_char((now() at time zone 'America/New_York')::date + 3, 'YYYY-MM-DD') d"))[0].d; a = await made({ by: day, change: true }); check('a change, with its day', [(await task(a)).name, (await task(a)).due_on], ['Brochure, a change, 1 Test St - 1A', day]);
  for (const act of ['take', 'cancel']) { await fresh(); a = await ask({ who: 'mktg' }); await call('mktg', 'work_piece_ask', [a.id, act, null]); await w.run(); check('one ' + act + ' here first stays here', [(await state(a)).state, sent.length, (await of(a)).task], ['none', 0, null]); }

  for (const c of [429, 401, 403]) { await fresh(); mode.post = [c, 'ok']; a = await ask(); await w.run(); const was = (await state(a)).state; await w.run(); const soon = n('POST'); clock += MIN + 1; await w.run(); check('Asana answers ' + c + ': it waits a minute, then is made', [was, soon, (await state(a)).state, n('POST'), Object.keys(tasks).length], ['waiting', 1, 'sent', 2, 1]); }
  await fresh(); mode.post = [400, 'ok']; a = await ask(); await w.run(); clock += MIN + 1; await w.run(); check('refused with the sorting fields: once more without them', [(await state(a)).state, sent.map(x => 'custom_fields' in x[2])], ['sent', [true, false]]);
  await fresh(); mode.post = 400; a = await ask(); await w.run(); clock += MIN + 1; await w.run(); clock += MIN + 1; await w.run(); await w.settle(); let x = await of(a);
  check('refused again: here alone, never sent a third time, never looked for', [x.task.state, x.task.say, n('POST'), (await call('mktg', 'work_piece_ask', [a.id, 'take', null])).ok], ['lost', T.SAY.refused, 2, true]);
  for (const c of ['away', 500]) {
    await fresh(); mode.post = c; mode.lands = true; a = await ask(); await w.run(); const was = (await of(a)).task.state; await w.settle(); check('no answer (' + c + '), and it was made: found, not sent again', [was, (await of(a)).task.state, n('POST')], ['unsure', 'sent', 1]);
    await fresh(); mode.post = c; a = await ask(); await w.run(); await w.settle(); await w.run(); const held = await call('mktg', 'work_piece_ask', [a.id, 'take', null]);
    check('no answer (' + c + '), and it wasn\'t: looked for a day, nothing to press', [(await of(a)).task.state, held.ok, n('POST')], ['unsure', false, 1]);
    await go("update public.piece_ask_tasks set sent_at = sent_at - interval '25 hours', looked_at = looked_at - interval '25 hours'"); check('a day later the pages say so, app or no app', [(await of(a)).task.state, (await of(a)).task.say], ['lost', T.SAY.lost]);
    await w.settle(); check('the app looks once more, then gives it up', [(await state(a)).state, (await state(a)).looked_at > (await state(a)).sent_at, n('POST'), (await call('mktg', 'work_piece_ask', [a.id, 'done', null])).ok], ['lost', true, 1, true]);
  }
  await fresh(); mode.post = 'away'; mode.lands = true; a = await ask(); await w.run(); await go("update public.piece_ask_tasks set sent_at = sent_at - interval '49 hours'"); const took = await call('mktg', 'work_piece_ask', [a.id, 'take', null]); await w.settle(); x = await of(a);
  check('the PC off two days, and somebody took it meanwhile: the late look only adds the link', [took.ok, x.status, x.task.state, !!x.task.gid], [true, 'taken', 'lost', true]);
  await fresh(); dead.sent_ask = true; a = await ask(); await w.run(); const un = (await state(a)).state; app(); dead = {}; await w.settle(); await w.run(); check('made, but it couldn\'t be saved, and the app was restarted: saved after', [un, (await state(a)).state, n('POST')], ['sending', 'sent', 1]);
  await fresh(); dead.sent_ask = true; a = await ask(); await w.run(); app(); dead = {}; fs.writeFileSync(path.join(home, 'ask-tasks-unsaved.json'), ''); await w.settle(); await w.settle(); check('...and the list of what wasn\'t saved can\'t be read: looked for in Asana, found, not sent again', [(await state(a)).state, n('POST')], ['sent', 1]);
  await fresh(); dead.claim_ask_task = 'late'; a = await ask(); await w.run(); dead = {}; const lost = (await state(a)).state; await w.settle(); check('claimed, and the answer never came: looked for, not sent', [lost, (await state(a)).state, sent.length], ['sending', 'unsure', 0]);

  await fresh(); for (let i = 0; i < 12; i++) await ask({ what: 'other' }); await w.run(); const first = n('POST'); await w.run(); const second = n('POST'); app(); await w.run(); const third = n('POST'); clock += HOUR + MIN; await w.run();
  check('ten an hour, a restart or not; the rest wait their turn', [first, second, third, n('POST')], [10, 10, 10, 12]);
  await fresh(); fs.writeFileSync(path.join(home, 'ask-tasks-made.json'), JSON.stringify({ at: Array.from({ length: 30 }, (_, i) => clock - 2 * HOUR - i) })); a = await ask(); await w.run(); check('thirty a day', [n('POST'), (await state(a)).state], [0, 'waiting']);

  /* ---------- the buttons ---------- */
  a = await made(); check('who may press: the owner, admins, marketing', await tally(async k => { const r = await press(k, a, 'take'); await go("delete from public.piece_ask_presses"); return r; }), only(['matt', 'admin', 'mktg'], true, NO));
  check('only they are given the task\'s number', await tally(async k => { const r = await call(k, 'asks_of', [nj, null, null]); return Array.isArray(r) && r[0] ? !!r[0].task.gid : null; }), Object.assign(only(['matt', 'admin', 'mktg'], true, null), { ops: false, agent: false }));
  a = await made(); await press('mktg', a, 'take'); x = await of(a, 'agent'); check('pressed: on its way, and the ask itself hasn\'t moved', brief(x), ['open', null, null, ['take', 'waiting', null]]);
  check('a second press while one is going: no', [await press('mktg2', a, 'take'), await press('matt', a, 'done')], [false, false]);
  await w.run(); x = await of(a); check('Take: given to them in Asana, and read back', [brief(x), (await task(a)).assignee, sent[1]], [['taken', 'mktg', null, ['take', 'done', null]], '201', ['PUT', '/tasks/' + x.task.gid, { assignee: '201' }]]);
  check('what fits one that is taken', [await press('mktg2', a, 'take'), await press('mktg2', a, 'back'), await press('mktg', a, 'undo')], [false, false, false]);
  await press('mktg', a, 'back'); await w.run(); check('Give back', [brief(await of(a)), (await task(a)).assignee], [['open', null, null, ['back', 'done', null]], null]);
  await press('mktg', a, 'done'); await w.run(); check('Done: by whoever pressed, not the account it is sent with', [brief(await of(a)), (await task(a)).completed], [['done', null, 'mktg', ['done', 'done', null]], true]);
  await press('admin', a, 'undo'); await w.run(); check('Not done after all', [brief(await of(a)), (await task(a)).completed], [['open', null, null, ['undo', 'done', null]], false]);
  check('each press was one change, and nothing else', sent.slice(1).map(s => [s[0], Object.keys(s[2])]), [['PUT', ['assignee']], ['PUT', ['assignee']], ['PUT', ['completed']], ['PUT', ['completed']]]);
  await press('mktg', a, 'done'); await w.run(); await go("update public.piece_asks set ended_at = now() - interval '15 days'"); check('fifteen days later: no more', await press('mktg', a, 'undo'), false);
  a = await made(); check('a wrong word, no such ask, the old way in', [await press('matt', a, 'x'), await press('matt', { id: nj }, 'take'), (await call('mktg', 'work_piece_ask', [a.id, 'take', null])).ok], ['bad value', NO, false]);

  a = await made(); await press('mktg', a, 'done'); { const t = await task(a), was = t.name; t.name = was + ' [Duplicate]'; await w.run(); check('marked [Duplicate] in Asana by then: left alone, and said', [n('PUT'), (await brief(await of(a)))[3]], [0, ['done', 'failed', T.SAY.twice]]); t.name = was; }
  a = await made(); await press('mktg', a, 'take'); (await task(a)).assignee = '202'; await w.run(); check('somebody else has it by then: nothing sent, and how it stands now', [brief(await of(a)), n('PUT')], [['taken', 'Ann Outside', null, ['take', 'failed', T.SAY.changed]], 0]);
  a = await made(); await press('mktg', a, 'done'); t = await task(a); Object.assign(t, { completed: true, completed_by: '202', completed_at: new Date().toISOString() }); await w.run(); check('done there already: nothing sent, the press is met', [brief(await of(a)).slice(0, 2), n('PUT')], [['done', null], 0]);
  a = await made(); await press('mktg', a, 'take'); { let k = 0; const g = asana, t1 = await task(a), old = Object.getOwnPropertyDescriptor(t1, 'assignee').value; Object.defineProperty(t1, 'assignee', { enumerable: true, configurable: true, get: () => (++k >= 2 ? '202' : old), set: v => { throw new Error('written over: ' + v); } }); await w.run(); }
  check('changed between the first look and the last one: not written over', [brief(await of(a)), n('PUT')], [['taken', 'Ann Outside', null, ['take', 'failed', T.SAY.changed]], 0]);
  a = await made(); await press('mktg', a, 'take'); mode.put = 'away'; mode.lands = true; await w.run(); check('no answer, and it landed: done', [brief(await of(a)), n('PUT')], [['taken', 'mktg', null, ['take', 'done', null]], 1]);
  a = await made(); await press('mktg', a, 'take'); mode.put = 'away'; await w.run(); await w.run(); await w.settle(); check('no answer, and it didn\'t: press again, and it isn\'t sent by itself', [brief(await of(a)), n('PUT')], [['open', null, null, ['take', 'failed', T.SAY.unsent]], 1]);
  mode = {}; await press('mktg', a, 'take'); await w.run(); check('pressed again: it goes', (await of(a)).status, 'taken');
  a = await made(); await press('mktg', a, 'done'); hook = () => { mode.get = 'away'; }; await w.run(); const mid = brief(await of(a)); app(); await w.settle(); const still = (await of(a)).task.press.state; mode = {}; await w.settle();
  check('sent, then Asana goes quiet and the app restarts: on its way until it is read, never sent twice', [mid, still, brief(await of(a)), n('PUT')], [['open', null, null, ['done', 'working', null]], 'working', ['done', null, 'mktg', ['done', 'done', null]], 1]);
  a = await made(); await press('mktg', a, 'done'); await db.rpc('claim_ask_press'); app(); await w.run(); await w.settle(); check('the app stopped before anything was sent: it didn\'t reach Asana', [brief(await of(a)), n('PUT')], [['open', null, null, ['done', 'failed', T.SAY.unsent]], 0]);
  a = await made(); await press('mktg', a, 'done'); dead.copy_ask = true; await w.run(); dead = {}; await w.settle(); check('sent, and the result couldn\'t be saved: saved after', [brief(await of(a)), n('PUT')], [['done', null, 'mktg', ['done', 'done', null]], 1]);

  const old10 = "update public.piece_ask_presses set asked_at = now() - interval '11 minutes' where state in ('waiting', 'working')";
  a = await made(); await press('mktg', a, 'done'); await go(old10); x = brief(await of(a)); await w.run(); check('the PC slept: a press ten minutes old is never sent', [x, brief(await of(a)), n('PUT')], [['open', null, null, ['done', 'failed', 'This didn\'t go to Asana. Press again.']], ['open', null, null, ['done', 'failed', 'This didn\'t go to Asana. Press again.']], 0]);
  a = await made(); await press('mktg', a, 'done'); await go(old10); await w.say(); check('and the next press takes its place', [await press('matt', a, 'done'), (await inLine(() => q('select state from public.piece_ask_presses order by asked_at'))).map(r => r.state)], [true, ['failed', 'waiting']]);
  a = await made(); await press('mktg', a, 'done'); await db.rpc('claim_ask_press'); await go(old10); x = brief(await of(a)); check('one on its way that long: look before you press again, and one can', [x[3][2], await press('matt', a, 'done')], ['Asana hasn\'t confirmed this. Look before you press again.', true]);

  a = await made(); await press('mktg', a, 'take'); await go("update public.members set active = false where name = 'mktg'"); await w.run(); await go("update public.members set active = true where name = 'mktg'"); check('off the team by then', [brief(await of(a))[3], n('PUT')], [['take', 'failed', T.SAY.person], 0]);
  a = await made(); await press('mktg2', a, 'take'); await w.run(); check('no account in Asana', [brief(await of(a))[3], n('PUT')], [['take', 'failed', T.SAY.account], 0]);
  a = await made(); await press('mktg', a, 'take'); fs.writeFileSync(path.join(home, T.OFF_FILE), ''); await w.run(); check('switched off after the press', [brief(await of(a))[3], n('PUT')], [['take', 'failed', T.SAY.off], 0]);
  await w.say(); check('and the next one is refused', await press('mktg', a, 'take'), 'off');
  a = await made(); await go("update public.sync_state set checked_at = now() - interval '11 minutes' where kind = 'ask-tasks'"); check('the app not heard from for ten minutes: refused, and it says so, in words a page opened before this knows too', [await press('mktg', a, 'take'), await inLine(async () => { try { await as('mktg', 'select public.press_ask($1, $2, $3, $4) r', [a.id, 'take', 'open', null]); } catch (e) { return [e.message, e.hint]; } }), A.said({ message: 'off', hint: 'late' }) === A.said({ message: 'late' })], ['off', ['off', 'late'], true]);
  a = await made(); fs.writeFileSync(path.join(home, 'ask-tasks-presses.json'), JSON.stringify({ day: new Date(clock).toISOString().slice(0, 10), n: 60 })); await press('mktg', a, 'done'); await w.run(); check('sixty a day', [brief(await of(a))[3], n('PUT')], [['done', 'failed', T.SAY.cap], 0]);
  a = await made(); await press('mktg', a, 'done'); tasks = {}; await w.run(); x = await of(a); check('deleted in Asana: said, and it goes on here', [x.task.state, x.task.say, x.task.press.state, (await call('mktg', 'work_piece_ask', [a.id, 'take', null])).ok], ['lost', T.SAY.gone, 'failed', true]);

  a = await made(); const page = { status: 'open', taken_name: null }; (await task(a)).assignee = '202'; await w.copy(); check('a page that still shows it open: Done is refused, and the newer state given', [await press('mktg', a, 'done', page), (await of(a)).taken_name], [false, 'Ann Outside']);
  a = await made(); await press('mktg', a, 'done'); { const real = db.update; db.update = async (...x) => { const r = await real(...x); if (x[0] === 'piece_ask_presses' && x[2].want) clock += 11 * MIN; return r; }; await w.run(); db.update = real; } check('the PC slept just before the change: not sent', [brief(await of(a))[3], n('PUT')], [['done', 'failed', T.SAY.unsent], 0]);
  a = await made(); await press('mktg', a, 'done'); const one = await db.rpc('claim_ask_press'); check('a press is claimed once', [!!one.id, await db.rpc('claim_ask_press')], [true, null]);
  await fresh(); await ask(); const c1 = await db.rpc('claim_ask_task'); check('an ask is claimed once', [!!c1.ask, await db.rpc('claim_ask_task')], [true, null]);
  await fresh(); mode.post = 401; a = await ask(); for (let i = 0; i < 12; i++) { await w.run(); clock += MIN + 1; } mode.post = null; await w.run(); check('twelve tries with a bad key, then a good one: none of them counted', [n('POST'), (await state(a)).state], [13, 'sent']);

  /* ---------- the copy ---------- */
  a = await made(); t = await task(a); Object.assign(t, { assignee: '201', due_on: '2030-05-06' }); await w.copy(); x = await of(a); check('given to a teammate there, with a day: known by their email', [x.status, x.taken_name, x.taken_by === id.mktg, x.need_by], ['taken', 'mktg', true, '2030-05-06']);
  Object.assign(t, { assignee: '202', due_on: null }); await w.copy(); x = await of(a); check('to somebody we don\'t know: Asana\'s name', [x.status, x.taken_name, x.taken_by, x.need_by], ['taken', 'Ann Outside', null, null]);
  Object.assign(t, { completed: true, completed_by: ME, completed_at: '2026-12-31T15:00:00Z' }); await w.copy(); x = await of(a); check('ticked there by the owner, with no press here: Asana\'s name and time', [x.status, x.ended_name, Date.parse(x.ended_at) === Date.parse('2026-12-31T15:00:00Z')], ['done', 'matt', true]);
  const older = await db.rpc('copy_ask', { p_ask: a.id, p_read_at: new Date(clock - HOUR).toISOString(), p_task: { completed: false }, p_press: null, p_state: null, p_say: null }); check('a slow older read never lands on a newer one', [older, (await of(a)).status], [false, 'done']);
  await go("update public.piece_asks set ended_at = now() - interval '15 days'"); check('over for two weeks: not read any more', (await db.rpc('asks_to_read')).asks.length, 0);
  a = await made(); dead.copy_ask = true; await w.copy(); dead = {}; check('the database away during a copy is never "deleted in Asana"', (await of(a)).task.state, 'sent');
  await fresh(); const odd = await ask(), fine = await ask({ what: 'signage' }); await w.run(); delete (await task(odd)).completed; Object.assign(await task(fine), { assignee: '201' }); await w.copy(); check('one odd answer doesn\'t hold up the rest', [(await of(odd)).status, (await of(fine)).status], ['open', 'taken']);
  a = await made(); const own = async k => { const r = await call(k, 'asks_tasks', [[a.id]]); return typeof r === 'string' ? r : r[a.id] ? [r[a.id].state, !!r[a.id].gid] : null; };
  check('the Overview\'s card: marketing with the link, the asker without, nobody else', [await own('mktg'), await own('agent'), await own('ops'), await own('tv'), await own('stranger')], [['sent', true], ['sent', false], null, null, null]);
  a = await made(); mode.get = 500; await w.copy(); check('a read that fails changes nothing', (await of(a)).status, 'open'); mode = {}; tasks = {}; await w.copy(); check('deleted: no link to it', [(await of(a)).task.state, (await of(a)).task.gid], ['lost', null]);
  check('the app\'s own functions are nobody else\'s', [await call('matt', 'claim_ask_task'), await call('mktg', 'claim_ask_press'), await call('matt', 'asks_to_read'), await call('matt', 'asks_half_done'), await call('matt', 'sent_ask', [a.id, '1']), await call('matt', 'lose_ask', [a.id, ['sent'], 'x']), await call('matt', 'copy_ask', [a.id, '{}', new Date().toISOString()])], Array(7).fill(NO));
  const hand = []; for (const k of ['matt', 'mktg', 'agent']) for (const tb of ['piece_ask_tasks', 'piece_ask_presses']) hand.push(await inLine(() => as(k, 'select * from public.' + tb).then(r => r.rows.length, () => 'no')), await inLine(() => as(k, 'update public.' + tb + " set say = 'x'").then(r => r.affectedRows, () => 'no')));
  check('and nobody reads or changes its tables', hand, Array(12).fill(0));
  await fresh(); const see = async () => (await call('helper', 'helper_look')).asks, seen = [await see()]; a = await ask(); seen.push(await see()); await w.run(); seen.push(await see()); await press('mktg', a, 'take'); seen.push(await see()); await w.run(); seen.push(await see());
  check('the one look: an ask waiting, then sent; a press waiting, then sent', seen, [false, true, false, true, false]);

  /* ---------- the asker's mark ---------- */
  a = await made(); const mark = async (k, v) => { const r = await call(k, 'want_ask', [a.id, v]); return typeof r === 'string' ? r : [r.ok, !!r.ask.unwanted_at, r.ask.unwanted_name]; };
  check('no longer needed: the asker alone', [await mark('matt', false), await mark('ops', false), await mark('agent', false)], [NO, NO, [true, true, 'agent']]);
  check('marketing sees it; Asana hears nothing', [(await of(a)).unwanted_name, (await of(a)).status, n('PUT')], ['agent', 'open', 0]);
  const other = await ask(); check('the same thing may be asked for again', [other.id !== a.id, (await ask()).id === other.id], [true, true]);
  check('needed after all', await mark('agent', true), [true, false, null]); await press('mktg', a, 'done'); await w.run(); check('and not on one that is over', (await mark('agent', false))[0], false);

  /* ---------- the sync ---------- */
  a = await made(); let k = await T.known(db, home); check('our own tasks, by number', [Array.from(k.gids), Array.from(k.names)], [[(await state(a)).task_gid], []]);
  dead.piece_ask_tasks = true; const told = []; k = await T.known(db, home, t => told.push(t)); check('the table away: the numbers kept here, and it is logged', [k.gids.size, told.length, /piece_ask_tasks could not be read.*away/.test(told[0])], [1, 1, true]);
  await fresh(); mode.post = 'away'; await ask({ change: true }); await w.run(); k = await T.known(db, home); check('one being looked for, by its name', [k.gids.size, Array.from(k.names)], [0, ['Brochure, a change, 1 Test St - 1A']]);
  { const urls = [], real = require('../helper/supabase.js').createClient({ supabaseUrl: 'http://db.test', publishableKey: 'k', helperEmail: 'e', helperPassword: 'p' }, { fetch: async u => { urls.push(decodeURIComponent(u)); const b = /token/.test(u) ? { access_token: 't', refresh_token: 'r', expires_in: 3600 } : /v1\/piece_asks/.test(u) ? [{ id: 'a', what: 'photos', change: false, job_name: 'J' }] : [{ ask_id: 'a', task_gid: '7' }]; return { ok: true, status: 200, headers: { get: () => null }, json: async () => b, text: async () => JSON.stringify(b) }; } });
    k = await T.known(real, home, () => {}); check('through the real database client', [Array.from(k.gids).indexOf('7') !== -1, Array.from(k.names), urls.some(u => /piece_ask_tasks\?.*state=in\.\(sending,unsure\)/.test(u)) && urls.some(u => /piece_asks\?.*id=in\.\(a\)/.test(u))], [true, ['Photos, J'], true]); }
  const { readRun } = require('../helper/asana/read.js'), rows = [{ gid: '1', name: 'Brochure, 9 Made Up Way', completed: true }, { gid: '2', name: 'Logo, 9 Made Up Way', completed: true }, { gid: '3', name: 'Sign, 9 Made Up Way', completed: true }];
  const read = async notLoose => (await readRun({ asana: { ready: () => true, get: async p => (p === '/projects/' + P + '/tasks' ? rows : []) }, cfg: { asana: { listings: {}, devs: [], loose: [P] } }, full: true, since: null, looseNames: ['9 made up way'], notLoose })).loose.map(r => r.gid);
  check('the sync leaves them out of a development\'s hints', [await read(null), await read({ gids: new Set(['1']), names: new Set(['Sign, 9 Made Up Way']) })], [['1', '2', '3'], ['2']]);

  /* ---------- the undo ---------- */
  /* ---------- what a second walk through them found (0103) ---------- */
  a = await made(); { const t = await task(a); t.completed = true; t.completed_by = 202; t.completed_at = new Date().toISOString(); t.name = '[Duplicate] ' + t.name; } await w.copy(); let b = await of(a);
  check('marked a duplicate in Asana: closed, and never said to be done', [b.status, A.ended(b).replace(/ on .*\./, '.')], ['closed', 'Closed as a duplicate by Ann Outside.']);
  (await task(a)).completed = false; await w.copy(); b = await of(a); check('opened again there: going again', [b.status, b.answer], ['open', null]);
  a = await made(); (await task(a)).memberships = [{ project: { gid: '77' } }]; await w.copy(); check('moved to another project: said, with its link', [A.where(await of(a)).replace(/, last read .*?[AP]M/, ''), !!(await of(a)).task.gid], ['In Asana. It isn\'t in Creative Requests any more.', true]);
  (await task(a)).memberships = [{ project: { gid: '77' } }, { project: { gid: P } }]; await w.copy(); check('moved back: no longer said', (await of(a)).task.say, null);
  a = await made(); await press('mktg', a, 'take'); mode.put = 403; await w.run(); check('a press Asana refuses: said, and not that it never got there', brief(await of(a))[3], ['take', 'failed', T.SAY.refusedPress]);
  await fresh(); fs.writeFileSync(path.join(home, 'ask-tasks-made.json'), ''); a = await ask(); await w.run(); check('an empty count of what was made: it still goes', [(await state(a)).state, JSON.parse(fs.readFileSync(path.join(home, 'ask-tasks-made.json'), 'utf8')).at.length], ['sent', 1]);
  await fresh(); for (let i = 0; i < 10; i++) await call('mktg', 'ask_piece', [require('crypto').randomUUID(), nj, null, null, 'other', false, 'n' + i, null]); await w.run(); await go("update public.piece_ask_tasks set sent_at = sent_at + interval '2 minutes'");   // the database's clock runs ahead
  fs.writeFileSync(path.join(home, 'ask-tasks-made.json'), '{}'); a = await ask(); await w.run(); check('and ten an hour still holds, counted from the database', [n('POST'), (await state(a)).state], [10, 'waiting']);
  a = await made(); fs.writeFileSync(path.join(home, 'ask-tasks-presses.json'), ''); await press('mktg', a, 'take'); await w.run(); check('an empty count of presses: the press still goes', [brief(await of(a))[3], JSON.parse(fs.readFileSync(path.join(home, 'ask-tasks-presses.json'), 'utf8')).n], [['take', 'done', null], 2]);
  a = await made(); await inLine(() => pg.query("insert into public.piece_ask_presses (ask_id, action, asked_by, asked_name, seen, state) select $1, 'take', $2, 'x', '{}', 'done' from generate_series(1, 60)", [a.id, id.mktg])); fs.writeFileSync(path.join(home, 'ask-tasks-presses.json'), ''); await press('mktg', a, 'done'); await w.run(); check('and sixty a day still holds', [brief(await of(a))[3], n('PUT')], [['done', 'failed', T.SAY.cap], 0]);

  a = await made(); let bad = null; const undo = files.filter(f => f >= file && /piece_ask_tasks/.test(sqlOf(f))).reverse().map(f => fs.readFileSync(path.join(UNDO, f.slice(0, 4) + '_undo.sql'), 'utf8')), last = undo.pop(); await inLine(async () => { try { for (const u of undo) await pg.exec(u); await pg.exec(last); await pg.exec(last); } catch (e) { bad = e.message; } });
  const left = await q("select (select count(*)::int from pg_proc where proname in ('press_ask', 'want_ask', 'claim_ask_task', 'claim_ask_press', 'sent_ask', 'copy_ask', 'lose_ask', 'asks_to_read', 'asks_half_done', 'ask_view', 'asks_word')) f, to_regclass('public.piece_ask_tasks') t, to_regclass('public.piece_ask_presses') p, (select count(*)::int from information_schema.columns where table_name = 'piece_asks' and column_name like 'unwanted%') c");
  check('the undo runs, twice, and leaves nothing behind; the asks stay', [bad, left[0], (await call('mktg', 'asks_of', [nj, null, null])).length, (await call('mktg', 'work_piece_ask', [a.id, 'take', null])).ok, 'asks' in await call('helper', 'helper_look')], [null, { f: 0, t: null, p: null, c: 0 }, 1, true, false]);
  await inLine(async () => { try { await pg.exec(sqlOf(file)); } catch (e) { bad = e.message; } }); check('and the migration can run again after it', [bad, (await ask({ what: 'signage' })).task.state], [null, 'waiting']);

  console.log(pass + ' passed, ' + failures.length + ' failed');
  failures.forEach(f => console.log('  FAIL ' + f));
  process.exit(failures.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
