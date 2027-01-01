/* Who has a listing's task and a comment on it, in the database: ask_assign(), ask_comment(), asana_users, who reads a comment's row, its text
   going when it stops waiting, and their undo, in a local Postgres with every migration on it. The rules' other half is test-talk-fix.js, and
   the two are held to each other here. Nothing live is read; every name, id and link is made up.
     node scripts/test-talk-db.js          (TALK_SQL=<file> runs a changed copy of the migration, to see that a check catches it) */
'use strict';
const fs = require('fs'), path = require('path'), crypto = require('crypto'), { PGlite } = require('@electric-sql/pglite');
const T = require('../assets/js/talk-fix.js'), DIR = path.join(__dirname, '../supabase/migrations'), read = f => fs.readFileSync(f, 'utf8');
let pass = 0; const failures = [];
const sorted = v => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map(k => [k, sorted(v[k])])) : Array.isArray(v) ? v.map(sorted) : v);   // jsonb keeps its own key order
const check = (name, got, want) => { const g = JSON.stringify(sorted(got)), w = JSON.stringify(sorted(want)); if (g === w) pass++; else failures.push(name + '\n      expected ' + w + '\n      got      ' + g); };
const sha = s => crypto.createHash('sha256').update(s, 'utf8').digest('hex');

(async () => {
  const db = new PGlite(), id = {}; await db.exec(read(path.join(__dirname, 'test-locks-db.js')).match(/const STUBS = `([\s\S]*?)`;/)[1]);
  // twin: a second member with opsnyc's name
  const PEOPLE = { matthew: ['owner'], helper: ['helper'], admin: ['admin'], opsnj: ['ops', ['NJ', 'FL']], opsnyc: ['ops', ['NYC']], twin: ['ops', ['NYC']], opsfl: ['ops', ['FL']], gone: ['admin'],
    mktg: ['marketing'], agent: ['team', ['NYC']], site: ['site'], tv: ['tv'], shared: ['shared'] };
  const roles = Object.keys(PEOPLE), nameOf = k => (k === 'twin' ? 'opsnyc' : k === 'matthew' ? 'Matt' : k);
  for (const k of roles) id[k] = (await db.query('insert into auth.users (email, email_confirmed_at) values ($1, now()) returning id', [k + '@gvcrealestateteam.com'])).rows[0].id;
  const files = fs.readdirSync(DIR).filter(f => /^\d{4}_.*\.sql$/.test(f)).sort();
  const file = files.find(f => /_comments_and_assigning\.sql$/.test(f)), SQL = read(process.env.TALK_SQL || path.join(DIR, file)), UNDO = read(path.join(__dirname, '../supabase/undo/' + file.slice(0, 4) + '_undo.sql'));
  for (const f of files) await db.exec(f === file ? SQL : read(path.join(DIR, f)));
  const known = (await db.query("select pg_get_constraintdef(oid) d from pg_constraint where conrelid = 'public.members'::regclass and contype = 'c'")).rows.map(r => r.d).join(' ');
  const real = roles.filter(k => known.indexOf("'" + PEOPLE[k][0] + "'") !== -1), strangers = roles.filter(k => real.indexOf(k) === -1);
  for (const k of real) await db.query("insert into public.members (user_id, name, initials, role, markets, active) values ($1, $2, 'XX', $3, $4, $5) on conflict (user_id) do update set role = excluded.role, markets = excluded.markets, name = excluded.name, active = excluded.active",
    [id[k], nameOf(k), PEOPLE[k][0], PEOPLE[k][1] || null, k !== 'gone']);
  if (strangers.length) await db.query('delete from public.members where user_id = any ($1::uuid[])', [strangers.map(k => id[k])]);
  check('the office screens\' sign-in is nobody on the team', strangers, ['tv']);
  const everyone = roles.concat('anon');

  const sw = (kind, detail, at) => db.query("insert into public.sync_state (kind, checked_at, ok, detail) values ($1, now() - $3::interval, true, $2) on conflict (kind) do update set checked_at = excluded.checked_at, ok = true, detail = excluded.detail", [kind, detail, at || '0 minutes']);
  const on = async () => { await sw('assign-write', 'on:NYC,NJ,FL'); await sw('comment-write', 'on:NYC,NJ,FL'); };
  const as = async (who, sql, args, all) => {
    await db.exec('begin; set local role ' + (who === 'anon' ? 'anon' : 'authenticated')); await db.query("select set_config('request.jwt.claim.sub', $1, true)", [id[who] || '']);
    try { const r = await db.query(sql, args); await db.exec('commit'); return all ? r.rows : r.rows[0].r; } catch (e) { await db.exec('rollback'); return e.message; }
  };
  const q = async (sql, args) => (await db.query(sql, args)).rows, clear = () => db.exec('delete from public.asana_writes');
  const word = r => (r && typeof r === 'object' ? 'asked' : r);
  const assign = (who, pid, step, from, to) => as(who, 'select public.ask_assign($1, $2, $3, $4) r', [pid, step, from, to]);
  const say = (who, pid, text) => as(who, 'select public.ask_comment($1, $2) r', [pid, text]);
  const ok = async (...a) => word(await assign(...a)), said = async (...a) => word(await say(...a));
  const end = (status, o) => { o = o || {}; return db.query("update public.asana_writes set status = $1, error = $2, asked_at = now() - $3::interval, done_at = now() - $3::interval where status in ('waiting', 'working')", [status, o.error || null, o.ago || '1 minute']); };

  let n = 0;
  const step = o => Object.assign({ gid: 's1', name: 'Sign', done: false, who: null, whoGid: null }, o);
  const home = async (o, a, drop) => {
    n++; const r = Object.assign({ slug: 'h' + n, label: '7 Made Up - 2', market: 'NYC', stage: 'Live', kind: 'sale', asana_gid: 'g' + n }, o);
    const snap = Object.assign({ gid: r.asana_gid, name: '7 Made Up - 2', section: 'Active', assignee: 'Olly Ops', assigneeGid: '11', fields: {}, checklist: [{ block: 'prep', steps: [step({ gid: 's' + n })] }] }, a);
    if (drop) delete snap[drop];
    r.asana = JSON.stringify(snap); const k = Object.keys(r);
    return (await db.query('insert into public.properties (' + k.join() + ') values (' + k.map((_, i) => '$' + (i + 1)).join() + ') returning id', k.map(x => r[x]))).rows[0].id;
  };
  const rowOf = async pid => (await q('select * from public.properties where id = $1', [pid]))[0];
  const dev = (await q("insert into public.dev_projects (slug, label) values ('s-dev', 'S Dev') returning id"))[0].id;

  /* ---------- the accounts ---------- */
  const put = (who, gid, name, short, ago) => as(who, 'insert into public.asana_users (gid, name, short, seen_at) values ($1, $2, $3, now() - $4::interval) returning gid as r', [gid, name, short, ago || '1 hour']);
  check('the app writes the accounts', [await put('helper', '11', 'Olly Ops', null), await put('helper', '12', 'Ann Agent', null), await put('helper', '13', 'Sam Same', 'sam'), await put('helper', '14', 'Sam Same', 'ssame', '72 hours'), await put('helper', '15', 'Old Gone', null, '5 days'), await put('helper', '16', '', null)], ['11', '12', '13', '14', '15', '16']);
  const wrote = {}; for (const w of everyone) wrote[w] = await put(w, 'w-' + w, 'x', null);
  check('and nobody else', everyone.filter(w => wrote[w] === 'w-' + w), ['helper']);
  await db.exec("delete from public.asana_users where gid like 'w-%'");
  const readU = {}, changed = {}; for (const w of everyone) { const r = await as(w, 'select gid from public.asana_users', [], true); readU[w] = Array.isArray(r) ? r.length : 0; }
  check('every active member reads them (a site lead reads no table, as ever), nobody else', readU, Object.fromEntries(everyone.map(w => [w, ['tv', 'gone', 'anon', 'site'].includes(w) ? 0 : 6])));
  for (const w of everyone) { const u = await as(w, "update public.asana_users set name = name where gid = '11' returning gid", [], true), d = await as(w, "delete from public.asana_users where gid = 'none' returning gid", [], true); changed[w] = [u.length === 1, Array.isArray(d)]; }
  check('only the app changes one', everyone.filter(w => changed[w][0]), ['helper']);

  /* ---------- the switches: each its own, fresh, and on for the market ---------- */
  const h = await home(), hs = 's' + n;
  const both = async () => [await ok('matthew', h, null, '11', '12'), await said('matthew', h, 'Hi')];
  check('never on', await both(), ['switched off', 'switched off']);
  await sw('assign-write', 'off'); await sw('comment-write', 'off'); check('off', await both(), ['switched off', 'switched off']);
  await sw('assign-write', 'on:NYC', '16 minutes'); await sw('comment-write', 'on:NYC', '16 minutes'); check('not heard from', await both(), ['switched off', 'switched off']);
  await sw('assign-write', 'on:NJ'); await sw('comment-write', 'on:NJ'); check('on elsewhere', await both(), ['switched off', 'switched off']);
  await sw('assign-write', 'on:NYC'); check('one switch is not the other', await both(), ['asked', 'switched off']); await clear();
  await sw('assign-write', 'off'); await sw('comment-write', 'on:NYC'); check('nor the other the one', await both(), ['switched off', 'asked']); await clear();
  await on();

  /* ---------- who, in every market ---------- */
  const may = { matthew: ['NYC', 'NJ', 'FL'], admin: ['NYC', 'NJ', 'FL'], opsnyc: ['NYC'], twin: ['NYC'], opsnj: ['NJ', 'FL'], opsfl: ['FL'] };
  for (const m of ['NYC', 'NJ', 'FL']) {
    const p = await home({ market: m }), got = {};
    for (const w of everyone) { got[w] = [await ok(w, p, null, '11', '12'), await said(w, p, 'Hi ' + w)]; await clear(); }
    const want = w => (may[w] ? (may[w].includes(m) ? 'asked' : 'not your market') : 'not allowed');
    check('who may, ' + m, Object.fromEntries(everyone.map(w => [w, got[w].map(x => (/permission denied/.test(x) ? 'not allowed' : x))])), Object.fromEntries(everyone.map(w => [w, [want(w), want(w)]])));
  }

  /* ---------- the rows ---------- */
  const a = await assign('opsnyc', h, null, '11', '12');
  check('an assignment\'s row', [a.field, a.asana_field, a.task_gid, a.status, a.asked_by, a.asked_uid === id.opsnyc, a.value, a.change_id], ['assign', 'Assignee', 'g1', 'waiting', 'opsnyc', true, { from: '11', to: '12' }, null]);
  await clear();
  const s = await assign('opsnyc', h, hs, null, '12');
  check('a step\'s row', [s.field, s.asana_field, s.task_gid, s.value], ['assign', 'Sign', hs, { from: null, to: '12' }]); await clear();
  const off = await assign('opsnyc', h, null, '11', null); check('to nobody', off.value, { from: '11', to: null }); await clear();
  const c = await say('opsnyc', h, ' \u00a0Hi\r\nthere\t ');
  const full = 'opsnyc (from the workspace): Hi\nthere';
  check('a comment\'s row', [c.field, c.asana_field, c.task_gid, c.status, c.asked_by, c.asked_uid === id.opsnyc, c.value], ['comment', 'Comment', 'g1', 'waiting', 'opsnyc', true, { text: full, print: sha(full) }]);
  check('what the page would send is what is kept', c.value.text, T.sent('opsnyc', false, T.read(' \u00a0Hi\r\nthere\t ').text)); await clear();
  check('the owner\'s goes as typed', (await say('matthew', h, ' Hi ')).value, { text: 'Hi', print: sha('Hi') }); await clear();

  /* ---------- which listings: the page's own rule ---------- */
  const cases = { ordinary: [], pitch: [{ stage: 'Pitch' }], sold: [{ stage: 'Sold' }], off: [{ stage: 'Off market' }], purchase: [{ side: 'buy' }], 'a purchase in contract': [{ side: 'buy', stage: 'In contract' }], rental: [{ kind: 'rental' }], 'no kind': [{ kind: null }],
    archived: [{ stage: 'Archived' }], 'no stage': [{ stage: null }], 'no market': [{ market: null }], 'no task': [{ asana_gid: null }], 'another task': [{}, { gid: 'x' }], gone: [{}, { gone: '2027-01-01' }], 'gone false': [{}, { gone: false }], completed: [{}, { completed: true }], 'not completed': [{}, { completed: false }],
    duplicate: [{}, { name: '7 Made Up - 2 [ DUPLICATE ]' }], 'being built': [{}, { section: '🏗️TJ New Dev' }], 'a development\'s home': [{ dev_project_id: dev }], 'being built, no section': [{ dev_project_id: dev, stage: 'Prep' }, { section: null }], 'a development\'s, listed, no section': [{ dev_project_id: dev }, { section: null }] };
  const got = {}, want = {};
  for (const k of Object.keys(cases)) {
    let pid; try { pid = await home(...cases[k]); } catch (e) { if (!/no kind|no stage|no market/.test(k)) throw e; continue; }
    const row = await rowOf(pid), st = row.asana.checklist[0].steps[0];
    want[k] = [T.fits(row), T.fits(row), T.stepFits(row, st)];
    got[k] = [(await ok('matthew', pid, null, '11', '12')) === 'asked', (await said('matthew', pid, 'Hi ' + k)) === 'asked', (await ok('matthew', pid, st.gid, null, '12')) === 'asked']; await clear();
    if (!want[k][0]) check('refused as not this listing: ' + k, [await ok('matthew', pid, null, '11', '12'), await said('matthew', pid, 'x')], ['not this listing', 'not this listing']);
  }
  check('which listings, as talk-fix.js says', got, want);
  check('and some pass, some don\'t', [Object.values(got).filter(v => v[0]).length >= 8, Object.values(got).filter(v => !v[0]).length >= 8], [true, true]);
  check('a listing that isn\'t there', [await ok('matthew', '00000000-0000-0000-0000-000000000000', null, '11', '12'), await said('opsnyc', '00000000-0000-0000-0000-000000000000', 'x')], ['not this listing', 'not this listing']);

  /* ---------- steps ---------- */
  const steps = { open: step({ gid: 'k1' }), 'done': step({ gid: 'k2', done: true }), approval: step({ gid: 'k3', fixed: 'approval' }), project: step({ gid: 'k4', fixed: 'project' }), 'not read': (x => { delete x.whoGid; return x; })(step({ gid: 'k5' })), held: step({ gid: 'k6', who: 'Ann Agent', whoGid: '12' }), under: step({ gid: 'k7', under: 'Sign' }), nameless: step({ gid: 'k8', name: undefined }) };
  const sp = await home({}, { checklist: [{ block: 'prep', steps: Object.values(steps).slice(0, 4) }, { block: 'contract', steps: Object.values(steps).slice(4) }] }), row = await rowOf(sp);
  const sg = {}; for (const k of Object.keys(steps)) { sg[k] = await ok('matthew', sp, steps[k].gid, steps[k].whoGid || null, '13'); await clear(); }
  check('which steps', sg, { open: 'asked', done: 'not this step', approval: 'not this step', project: 'not this step', 'not read': 'not this step', held: 'asked', under: 'asked', nameless: 'asked' });
  check('as talk-fix.js says', Object.keys(steps).filter(k => T.stepFits(row, JSON.parse(JSON.stringify(steps[k]))) !== (sg[k] === 'asked')), []);
  check('no such step, another listing\'s, an empty id, the listing\'s own task', [await ok('matthew', sp, 'nope', null, '13'), await ok('matthew', sp, hs, null, '13'), await ok('matthew', sp, '', null, '13'), await ok('matthew', sp, row.asana_gid, null, '13')], Array(4).fill('not this step'));
  for (const v of [null, 'x', [1], [{ steps: 3 }]]) { const p = await home({}, { checklist: v }); check('a checklist that is ' + JSON.stringify(v), await ok('matthew', p, 's1', null, '12'), 'not this step'); }

  /* ---------- who can be picked ---------- */
  const offered = T.people(await q('select gid, name, short, seen_at from public.asana_users')).map(p => p.gid).sort(), pick = {};
  for (const g of ['11', '12', '13', '14', '15', '16', '99']) { pick[g] = await ok('matthew', h, null, '11', g); await clear(); }
  check('who can be picked: as talk-fix.js offers', Object.keys(pick).filter(g => pick[g] === 'asked').sort(), offered.filter(g => g !== '11'));
  check('the rest are refused', [pick['14'], pick['15'], pick['16'], pick['99']], ['asked', 'not this person', 'not this person', 'not this person']);
  await db.exec("update public.asana_users set seen_at = seen_at - interval '30 days'");
  check('a PC that was off for a month empties nothing', await ok('matthew', h, null, '11', '12'), 'asked'); await clear();

  /* ---------- the value, and who has it ---------- */
  check('to the same', [await ok('matthew', h, null, '11', '11'), await ok('matthew', h, null, null, null), await ok('matthew', h, null, null, ''), await ok('matthew', h, hs, '12', '12')], Array(4).fill('bad value'));
  check('not who our copy says', [await ok('matthew', h, null, '13', '12'), await ok('matthew', h, null, null, '12'), await ok('matthew', h, hs, '11', '12')], Array(3).fill('changed'));
  const nobody = await home({}, { assignee: null, assigneeGid: null }); check('nobody has it', [await ok('matthew', nobody, null, '11', '12'), await ok('matthew', nobody, null, null, '12')], ['changed', 'asked']); await clear();
  const unread = await home({}, {}, 'assigneeGid');
  check('not read since: not known', [await ok('matthew', unread, null, null, '12'), await ok('matthew', unread, null, '11', '12')], ['changed', 'changed']);
  await db.query("insert into public.asana_writes (property_id, task_gid, field, asana_field, value, status, done_at) select id, asana_gid, 'assign', 'Assignee', '{\"from\":\"11\",\"to\":\"12\"}', 'done', now() from public.properties where id = $1", [unread]);
  check('not even after a save of ours', await ok('matthew', unread, null, '12', '13'), 'changed'); await clear();
  await ok('matthew', h, null, '11', '12'); await end('done'); check('from our own save, not read back', await ok('matthew', h, null, '12', '13'), 'asked'); await end('done');
  check('another than any save', await ok('matthew', h, null, '14', '13'), 'changed'); await clear();
  await ok('matthew', h, null, '11', null); await end('done'); check('from our own taking off', await ok('matthew', h, null, null, '13'), 'asked'); await clear();
  await ok('matthew', h, null, '11', '12'); await end('done', { ago: '11 minutes' }); check('ten minutes of it', await ok('matthew', h, null, '12', '13'), 'changed'); await clear();
  await ok('matthew', h, null, '11', '12'); await end('failed', { error: T.SAY.maybe }); check('a failed one gives nothing', await ok('matthew', h, null, '12', '13'), 'changed'); await clear();
  await ok('matthew', h, hs, null, '12'); await end('done'); check('a step from our own save; not the listing\'s task', [await ok('matthew', h, null, '12', '13'), await ok('matthew', h, hs, '12', '13')], ['changed', 'asked']); await clear();

  /* ---------- one at a time, and nothing else waits ---------- */
  await ok('matthew', h, null, '11', '12');
  check('a second on the same task', [await ok('opsnyc', h, null, '11', '13'), await ok('matthew', h, null, '11', '13')], ['busy', 'busy']);
  check('a step beside it, and a comment beside it', [await ok('opsnyc', h, hs, null, '13'), await said('opsnyc', h, 'Beside')], ['asked', 'asked']);
  await db.exec("update public.asana_writes set status = 'working'"); check('half-done is the same', await ok('opsnyc', h, null, '11', '13'), 'busy');
  await db.exec("update public.asana_writes set asked_at = now() - interval '11 minutes'"); check('not for ever', await ok('opsnyc', h, null, '11', '13'), 'asked'); await clear();
  await sw('fix-write', 'on:NYC,NJ,FL');
  const fix = pid => as('matthew', 'select public.ask_fix($1, $2::jsonb) r', [pid, JSON.stringify({ ccOn: { from: null, to: '2027-03-01' } })]).then(word);
  const f = await home({ stage: 'In contract' }, { fields: { '🗓️ CC Date': null, 'Sale/Rent': 'For Sale' } });
  await ok('matthew', f, null, '11', '12'); await said('matthew', f, 'Hi'); check('dates don\'t wait for either', await fix(f), 'asked');
  await clear(); await fix(f); check('nor either for dates', [await ok('matthew', f, null, '11', '12'), await said('matthew', f, 'Hi')], ['asked', 'asked']); await clear();

  /* ---------- the text: the page and the database agree ---------- */
  const A = 'https://app.asana.com', texts = ['One\r\ntwo\rthree', ' \u00a0\r\nOne \t\n', '\u200bx\ufeff', 'x\u2003', '\u2003x', '\u2003', 'x\f', '', '   ', '\n\t ', '\u200b', '\u00a0', null,
    '🏠'.repeat(1000), '🏠'.repeat(1001), 'a'.repeat(1000), 'a'.repeat(1001), '  ' + 'a'.repeat(1000) + '\r\n', 'a\r\n'.repeat(500) + 'b', 'It\'s "<b>" & @Ann\\n $1,000,000',
    ...['/0/123/456', '/0/123/456/f', '/1/12/project/34', '/1/12/project/34/task/56?focus=true', '/1/12/task/56.', '/0/123/456/', '/1/12/task/56#x', '/1/12/task/56?a=b!?',
      '/0/profile/123', '/1/12/profile/34', '/0/%70rofile/1', '', '/0/123', '/0/123/456/profile/7', ':443/0/1/2', '/1/12/PROJECT/34', '/0/1/2/F', '/0/١/٢', '/0/1/2/profile', '/0/1/2?x\u2028y', '/0/1/2\u2028', '/0/1/2\u00a0ok'].map(u => 'see ' + A + u + ' ok'),
    A + '/0/1/2 ' + A + '/0/profile/3', 'HTTPS://APP.ASANA.COM/0/PROFILE/3', 'App.Asana.com/0/1/2', '(' + A + '/0/1/2)', '[' + A + '/0/1/2]', '<' + A + '/0/1/2>', '"' + A + '/0/1/2"', "'" + A + "/0/1/2'",
    A + '/0/1/2\n' + A + '/0/profile/1', A + '/0/1/2\t' + A + '/0/profile/1', A + '/0/1/2,' + A + '/0/profile/1', 'app.asana.com/0/profile/1', 'appXasana.com/0/profile/1', 'https://www.elliman.com/x', A + '/0/1/2).', A + '/0/1/2]x'];
  const differ = [];
  for (const [i, t] of texts.entries()) {
    const r = await say('matthew', h, t), js = T.read(t), want = js.no ? 'bad comment' : js.text, have = typeof r === 'object' ? r.value.text : r;
    if (have !== want || (typeof r === 'object' && r.value.print !== sha(want))) differ.push([i, JSON.stringify(t).slice(0, 80), js.no ? 'page refuses' : 'page sends', String(have).slice(0, 60)]);
    await clear();
  }
  check('text and links: ' + texts.length + ' cases, the page and the database alike', differ, []);
  check('some refused, some sent', [texts.filter(t => T.read(t).no).length > 20, texts.filter(t => T.read(t).text).length > 20], [true, true]);
  check('1,000 before the name goes in front', await said('opsnyc', h, '🏠'.repeat(1000)), 'asked'); await clear();

  /* ---------- the text goes when it stops waiting ---------- */
  const value = async () => (await q("select value from public.asana_writes where field = 'comment'"))[0].value;
  const P = sha('opsnyc (from the workspace): Secret'), again = async () => { await clear(); await say('opsnyc', h, 'Secret'); };
  const helper = (set, args) => as('helper', 'update public.asana_writes set ' + set + " where field = 'comment' returning value as r", args || []);
  await again(); await helper("status = 'working'"); check('kept while it waits and while it is sent', [(await value()).text, (await value()).print], ['opsnyc (from the workspace): Secret', P]);
  await helper("status = 'waiting'"); check('and back to waiting', (await value()).text, 'opsnyc (from the workspace): Secret');
  for (const [name, set, args] of [['done', "status = 'done', done_at = now()"], ['failed', "status = 'failed', error = $1", [T.SAY.cap]], ['nobody knows', "status = 'failed', error = $1", [T.SAY.maybe]], ['Replaced', "status = 'failed', error = 'Replaced'"]]) {
    await again(); await helper(set, args); check('gone when ' + name, await value(), { print: P });
    await helper("value = '{\"text\":\"back\",\"print\":\"x\"}'"); check('and not put back, the print kept: ' + name, await value(), { print: P });
  }
  await again(); await helper("status = 'done', value = '\"Secret\"'"); check('a value that is only words', await value(), { print: P });
  await again(); await helper("status = 'done', value = null"); check('a value emptied', await value(), { print: P });
  await again(); await db.exec("update public.asana_writes set status = 'done'"); check('whoever changes it', await value(), { print: P });
  await db.query("insert into public.asana_writes (property_id, task_gid, field, asana_field, value, status) values ($1, 'g1', 'comment', 'Comment', '{\"text\":\"x\",\"print\":\"p\"}', 'done')", [nobody]);
  check('a row that arrives finished', (await q('select value from public.asana_writes where property_id = $1', [nobody]))[0].value, { print: 'p' });
  await again(); await helper("field = 'zip', asked_uid = $1", [id.matthew]);
  check('a row keeps its kind and who asked', (await q('select field, asked_uid from public.asana_writes'))[0], { field: 'comment', asked_uid: id.opsnyc });
  await clear(); await assign('opsnyc', h, null, '11', '12'); await helper('value = value'); await as('helper', "update public.asana_writes set status = 'done', asked_uid = null returning id as r", []);
  check('an assignment keeps its value', (await q('select value, asked_uid from public.asana_writes'))[0], { value: { from: '11', to: '12' }, asked_uid: id.opsnyc });
  const ins = {}; for (const w of everyone) ins[w] = await as(w, "insert into public.asana_writes (property_id, task_gid, field, asana_field, asked_uid) values ($1, 'g', 'comment', 'Comment', $2) returning id as r", [h, id.matthew]);
  check('no sign-in adds a row itself', everyone.filter(w => !/row-level security|permission denied/.test(ins[w])), []);

  /* ---------- nothing else holds the text ---------- */
  check('the only triggers on the queue', (await q("select tgname from pg_trigger where tgrelid = 'public.asana_writes'::regclass and not tgisinternal order by 1")).map(r => r.tgname), ['asana_writes_no_buyers', 'asana_writes_no_duplicates', 'forget_comment_text', 'one_ask_at_a_time']);
  await again(); await helper("status = 'done'");
  check('nothing in the changes, the notices or the runs', (await q("select (select count(*) from public.changes c where c::text ilike '%Secret%') + (select count(*) from public.notices x where x::text ilike '%Secret%') + (select count(*) from public.sync_runs r where r::text ilike '%Secret%') + (select count(*) from public.asana_writes w where w::text ilike '%Secret%') as n"))[0].n, 0);

  /* ---------- who reads ---------- */
  await clear(); await say('opsnyc', h, 'Mine'); await assign('opsnyc', h, null, '11', '12');
  const sees = async field => { const o = {}; for (const w of everyone) { const r = await as(w, 'select id from public.asana_writes where field = $1', [field], true); o[w] = Array.isArray(r) ? r.length : 0; } return everyone.filter(w => o[w]); };
  for (const st of ['waiting', 'done', 'failed']) {
    await db.query('update public.asana_writes set status = $1', [st]);
    check('a comment\'s row, ' + st + ': the writer (not a namesake), the owner, admins, the app', await sees('comment'), ['matthew', 'helper', 'admin', 'opsnyc']);
  }
  check('an assignment\'s row is read as other rows are', await sees('assign'), everyone.filter(w => !['tv', 'gone', 'anon', 'site'].includes(w)));
  await db.query('update public.members set active = false where user_id = $1', [id.opsnyc]);
  check('a writer who has left reads nothing', (await sees('comment')).includes('opsnyc'), false);
  await db.query('update public.members set active = true where user_id = $1', [id.opsnyc]);

  const rule = async who => as(who, 'select public.may_read_comment($1) r', [id[who]]);
  check('the read rule asks for an active member itself', [await rule('gone'), await rule('opsnyc'), /permission denied/.test(await rule('anon'))], [false, true, true]);

  /* ---------- the same one twice ---------- */
  await clear(); await say('opsnyc', h, 'Same');
  check('waiting', await said('opsnyc', h, ' Same\r\n'), 'just sent');
  check('a namesake, another listing, another text', [await said('twin', h, 'Same'), await said('opsnyc', nobody, 'Same'), await said('opsnyc', h, 'Same.')], ['asked', 'asked', 'asked']);
  for (const [name, status, error, want] of [['working', 'working', null, 'just sent'], ['done', 'done', null, 'just sent'], ['no answer', 'failed', T.SAY.maybe, 'just sent'], ['too long', 'failed', T.SAY.unsure, 'just sent'],
    ['cap', 'failed', T.SAY.cap, 'asked'], ['Replaced', 'failed', 'Replaced', 'asked'], ['no reason', 'failed', null, 'asked']]) {
    await clear(); await say('opsnyc', h, 'Same'); await db.query('update public.asana_writes set status = $1, error = $2', [status, error]);
    check('after ' + name, await said('opsnyc', h, 'Same'), want);
  }
  await clear(); await say('opsnyc', h, 'Same'); await end('done', { ago: '11 minutes' }); check('ten minutes on', await said('opsnyc', h, 'Same'), 'asked');

  /* ---------- thirty an hour, by sign-in, each kind its own ---------- */
  await clear();
  for (let i = 0; i < 30; i++) { await ok('opsnyc', h, null, '11', '12'); await end('failed', { error: T.SAY.cap }); }
  check('assignments', [await ok('opsnyc', h, null, '11', '12'), await ok('twin', h, null, '11', '12'), await said('opsnyc', h, 'Hi')], ['too many', 'asked', 'asked']);
  await db.exec("update public.asana_writes set asked_at = now() - interval '61 minutes'"); check('an hour on', await ok('opsnyc', h, null, '11', '12'), 'asked');
  await clear();
  for (let i = 0; i < 30; i++) { await say('opsnyc', h, 'n' + i); await end('done'); }
  check('comments', [await said('opsnyc', h, 'one more'), await said('twin', h, 'one more'), await ok('opsnyc', h, null, '11', '12')], ['too many', 'asked', 'asked']);

  /* ---------- every refusal is one the page has words for ---------- */
  const mine = [...new Set([...SQL.matchAll(/raise exception '([^']+)'/g)].map(m => m[1]))].sort();
  check('the database\'s refusals', mine, ['bad comment', 'bad value', 'busy', 'changed', 'just sent', 'not allowed', 'not this listing', 'not this person', 'not this step', 'not your market', 'switched off', 'too many']);
  check('each has words (not allowed as every other ask\'s)', mine.filter(k => k !== 'not allowed' && !T.SAID[k]), []);

  /* ---------- the functions ---------- */
  check('definer, pinned, signed-in only', await q("select proname, prosecdef d, proconfig c, has_function_privilege('anon', oid, 'execute') a, has_function_privilege('authenticated', oid, 'execute') u from pg_proc where proname in ('ask_assign', 'ask_comment', 'may_read_comment', 'forget_comment_text') order by 1"),
    [['ask_assign', true, true], ['ask_comment', true, true], ['forget_comment_text', false, false], ['may_read_comment', true, true]].map(([proname, d, u]) => ({ proname, d, c: ['search_path=public'], a: false, u })));

  /* ---------- run again, and the way back ---------- */
  await clear(); await db.exec(SQL); await on(); check('run twice', [await ok('opsnyc', h, null, '11', '12'), await said('opsnyc', h, 'Twice')], ['asked', 'asked']);
  await db.query("update public.asana_writes set status = 'working' where field = 'assign'"); await say('opsnyc', nobody, 'Half'); await db.query("update public.asana_writes set status = 'working' where property_id = $1", [nobody]); await ok('opsnyc', h, hs, null, '12');
  await db.exec(UNDO);
  check('undone: nothing left on its way', (await q('select field, status, error from public.asana_writes order by field, status, error')).map(r => [r.field, r.status, r.error]),
    [['assign', 'failed', 'Replaced'], ['assign', 'failed', T.SAY.unsure], ['comment', 'failed', 'Replaced'], ['comment', 'failed', T.SAY.unsure]]);
  check('undone: the text is gone', (await q("select value from public.asana_writes where field = 'comment'")).map(r => Object.keys(r.value)), [['print'], ['print']]);
  check('undone: no functions and no switches', [/does not exist/.test(await ok('matthew', h, null, '11', '12')), /does not exist/.test(await said('matthew', h, 'x')), (await q("select count(*)::int c from public.sync_state where kind in ('assign-write', 'comment-write')"))[0].c], [true, true, 0]);
  check('undone: the read rule holds', await sees('comment'), ['matthew', 'helper', 'admin', 'opsnyc']);
  await db.query("insert into public.asana_writes (property_id, task_gid, field, asana_field, value, asked_uid) values ($1, 'g', 'comment', 'Comment', '{\"text\":\"t\",\"print\":\"q\"}', $2)", [f, id.opsnyc]);
  await db.query("update public.asana_writes set status = 'done' where property_id = $1", [f]);
  check('undone: the text rule holds', (await q('select value from public.asana_writes where property_id = $1', [f]))[0].value, { print: 'q' });
  await db.exec(UNDO); await db.exec(SQL); await on(); await clear(); check('and on again', [await ok('matthew', h, null, '11', '12'), await said('matthew', h, 'Again')], ['asked', 'asked']);

  console.log(failures.length ? 'FAIL\n  ' + failures.join('\n  ') : 'ok'); console.log(pass + ' passed, ' + failures.length + ' failed'); process.exit(failures.length ? 1 : 0);
})().catch(e => { console.error('FAIL', e); process.exit(1); });
