/* A finished step ticked in Asana from the workspace (supabase/migrations/0070_ticks.sql and its undo), in a local Postgres with every migration on it.
   The desktop app's half is test-asana-write.js, the page's test-job-page.js. Nothing live is read.   node scripts/test-steps-db.js */
'use strict';
const fs = require('fs'), path = require('path'), { PGlite } = require('@electric-sql/pglite');
const DIR = path.join(__dirname, '../supabase/migrations'), read = f => fs.readFileSync(f, 'utf8');
let pass = 0; const failures = [];
const check = (name, got, want) => { const g = JSON.stringify(got), w = JSON.stringify(want); if (g === w) pass++; else failures.push(name + '\n      expected ' + w + '\n      got      ' + g); };

(async () => {
  const db = new PGlite(), id = {}; await db.exec(read(path.join(__dirname, 'test-locks-db.js')).match(/const STUBS = `([\s\S]*?)`;/)[1]);
  const PEOPLE = { matthew: ['owner'], helper: ['helper'], admin: ['admin'], opsnj: ['ops', ['NJ']], opsnyc: ['ops', ['NYC']], mktg: ['marketing'], agent: ['team', ['NJ']], site: ['site'] };
  for (const k of Object.keys(PEOPLE)) id[k] = (await db.query('insert into auth.users (email, email_confirmed_at) values ($1, now()) returning id', [k + '@gvcrealestateteam.com'])).rows[0].id;
  const files = fs.readdirSync(DIR).filter(f => /^\d{4}_.*\.sql$/.test(f)).sort(); for (const f of files) await db.exec(read(path.join(DIR, f)));
  const SQL = read(path.join(DIR, files.find(f => /_ticks\.sql$/.test(f)))), UNDO = read(path.join(__dirname, '../supabase/undo/' + files.find(f => /_ticks\.sql$/.test(f)).slice(0, 4) + '_undo.sql'));
  for (const k of Object.keys(PEOPLE)) await db.query("insert into public.members (user_id, name, initials, role, markets, active) values ($1, $2, 'XX', $3, $4, true) on conflict (user_id) do update set role = excluded.role, markets = excluded.markets, active = true", [id[k], k, PEOPLE[k][0], PEOPLE[k][1] || null]);
  const sup = async (q, a) => (await db.query(q, a || [])).rows;
  const as = async (who, q, a) => {
    await db.exec('begin; set local role ' + (who === 'anon' ? 'anon' : 'authenticated')); await db.query("select set_config('request.jwt.claim.sub', $1, true)", [id[who] || '']);
    try { const r = (await db.query(q, a || [])).rows; await db.exec('commit'); return r; } catch (e) { await db.exec('rollback'); throw e; }
  };
  const sw = (detail, ago) => sup("insert into public.sync_state (kind, checked_at, ok, detail) values ('step-write', now() - $2::interval, true, $1) on conflict (kind) do update set checked_at = excluded.checked_at, detail = excluded.detail", [detail, ago || '0 seconds']);
  await sw('on:NYC,NJ,FL');
  const T = (gid, o) => Object.assign({ gid, name: 'Step ' + gid, parentGid: null, completed: false }, o);
  let n = 0;
  const dev = async (tasks, o) => { n++; const r = Object.assign({ slug: 'd' + n, label: 'D' + n, market: 'NJ', asana_project_gid: 'p' + n, schedule: JSON.stringify({ tasks }) }, o), k = Object.keys(r);
    return (await sup('insert into public.dev_projects (' + k.join() + ') values (' + k.map((_, i) => '$' + (i + 1)).join() + ') returning id', k.map(x => r[x])))[0].id; };
  const row = x => [x.field, x.value.done, x.task_gid, x.asana_field, x.status, x.asked_by];
  const call = (fn, who, a) => as(who, 'select public.' + fn + '(' + a.map((_, i) => '$' + (i + 1)).join() + ') r', a).then(r => r[0].r, e => e.message.replace(/^permission denied.*/, 'denied'));
  const ask = (who, d, g) => call('ask_step', who, [d, g]), undo = (who, w) => call('undo_step', who, [w]), queue = (who, p, g, nm) => call('queue_folder_step', who, [p, g, nm || 'Create New Folder in Teams Files']);
  const finish = (w, o) => { const r = Object.assign({ status: 'done', at: '0 seconds', seen: { completedAt: '2026-12-28T17:00:00.000Z' } }, o); return sup('update public.asana_writes set status = $2, done_at = now() - $3::interval, seen = $4 where id = $1', [w.id, r.status, r.at, r.seen ? JSON.stringify(r.seen) : null]); };
  const read_ = async ago => sup("insert into public.sync_runs (kind, started_at, finished_at, ok) values ('asana', now() - $1::interval, now(), true)", [ago]);

  /* ---------- who, and which step ---------- */
  const got = {}; for (const w of Object.keys(PEOPLE).concat('anon')) got[w] = await dev([T('w' + w)]).then(d => ask(w, d, 'w' + w)).then(r => typeof r !== 'string');
  check('the owner, an admin and that market\'s ops manager may tick; nobody else', got, { matthew: true, helper: false, admin: true, opsnj: true, opsnyc: false, mktg: false, agent: false, site: false, anon: false });
  const d = await dev([T('a'), T('ph'), T('ph1', { parentGid: 'ph' }), T('ph2', { parentGid: 'ph', completed: true }), T('x', { completed: true }), T('blank', { name: ' ' }), T('b')]);
  const a = await ask('opsnj', d, 'a'); check('the row it leaves', [row(a), a.property_id, a.dev_project_id === d], [['step', true, 'a', 'Step a', 'waiting', 'opsnj'], null, true]);
  check('asked for again while it waits: busy', await ask('matthew', d, 'a'), 'busy');
  check('a phase, a step with no name, one that isn\'t there, one done, no such development', [await ask('matthew', d, 'ph'), await ask('matthew', d, 'blank'), await ask('matthew', d, 'zz'), await ask('matthew', d, 'x'), await ask('matthew', '00000000-0000-0000-0000-000000000000', 'a')],
    ['not this step', 'not this step', 'not this step', 'done already', 'switched off']);
  check('a step inside a phase is one', row(await ask('matthew', d, 'ph1')).slice(0, 3), ['step', true, 'ph1']);
  check('an archived development, one with no Asana project', [await ask('matthew', await dev([T('q')], { archived_at: '2026-12-01' }), 'q'), await ask('matthew', await dev([T('q')], { asana_project_gid: null }), 'q')], ['not this step', 'not this step']);
  await sw('on:NYC,FL'); check('switched off for this market', await ask('matthew', d, 'b'), 'switched off');
  await sw('off'); check('switched off', await ask('matthew', d, 'b'), 'switched off');
  await sw('on:NJ', '16 minutes'); check('not heard from for 15 minutes', await ask('matthew', d, 'b'), 'switched off'); await sw('on:NYC,NJ,FL');

  /* ---------- tick, take back, tick again ---------- */
  await read_('1 hour'); await finish(a);
  check('ticked, and Asana not read since: done already, though the schedule still says open', await ask('matthew', d, 'a'), 'done already');
  check('taking it back: the same people only', [await undo('mktg', a.id), await undo('opsnyc', a.id), await undo('agent', a.id), await undo('helper', a.id)], ['not allowed', 'not your market', 'not allowed', 'not allowed']);
  const u = await undo('admin', a.id); check('the undo\'s row carries what Asana said', [row(u), u.seen, u.dev_project_id === d], [['step', false, 'a', 'Step a', 'waiting', 'admin'], { completedAt: '2026-12-28T17:00:00.000Z' }, true]);
  check('twice: busy', await undo('admin', a.id), 'busy');
  await finish(u, { status: 'failed' }); const u2 = await undo('matthew', a.id); check('one that failed can be tried again', row(u2)[1], false);
  await finish(u2, { seen: null }); check('once it is off: no more to take back', [await undo('matthew', a.id), await undo('matthew', u2.id)], ['too late', 'too late']);
  await sup("update public.dev_projects set schedule = $2 where id = $1", [d, JSON.stringify({ tasks: [T('a', { completed: true }), T('b')] })]);
  const a2 = await ask('matthew', d, 'a'); check('and it can be ticked again, whatever an older read left in the schedule', row(a2)[1], true);
  await finish(a2, { at: '31 days' }); await sup("update public.asana_writes set done_at = now() - interval '40 days' where task_gid = 'a' and id <> $1", [a2.id]); check('after 30 days: too late', await undo('matthew', a2.id), 'too late');
  const b = await ask('matthew', d, 'b'); await finish(b, { seen: null }); check('a tick that found it done already was never sent, so there is nothing to take back', await undo('matthew', b.id), 'too late');
  await read_('-1 minutes'); check('once Asana has been read again, the schedule decides', row(await ask('matthew', d, 'b'))[2], 'b');
  const many = await dev(Array.from({ length: 21 }, (_, i) => T('m' + i))); let last; for (let i = 0; i < 21; i++) last = await ask('admin', many, 'm' + i); check('twenty an hour for one person', last, 'too many');

  /* ---------- a listing's folder step ---------- */
  const home = async o => { n++; const r = Object.assign({ slug: 'h' + n, label: 'H' + n, market: 'NJ', stage: 'Prep', side: 'list', kind: 'sale', asana_gid: 'g' + n, drive_folder: 'NJ/H' + n }, o), k = Object.keys(r);
    return (await sup('insert into public.properties (' + k.join() + ') values (' + k.map((_, i) => '$' + (i + 1)).join() + ') returning id', k.map(x => r[x])))[0].id; };
  const h = await home(), who = {}; for (const w of ['matthew', 'admin', 'opsnj', 'agent', 'anon']) who[w] = await queue(w, h, 'f1');
  check('only the desktop app queues a folder step', who, { matthew: 'not allowed', admin: 'not allowed', opsnj: 'not allowed', agent: 'not allowed', anon: 'denied' });
  check('another step, a listing with no folder', [await queue('helper', h, 'f1', 'Take photos'), await queue('helper', await home({ drive_folder: null }), 'f1')], ['not this step', 'not this listing']);
  const f = await queue('helper', h, 'f1'); check('its row', [row(f), f.property_id === h, f.dev_project_id], [['step', true, 'f1', 'Create New Folder in Teams Files', 'waiting', null], true, null]);
  check('never twice', [await queue('helper', h, 'f1')], [null]); await finish(f); check('...nor once it is done', await queue('helper', h, 'f1'), null);
  const fu = await undo('opsnj', f.id); check('its undo', [row(fu).slice(0, 3), fu.property_id === h], [['step', false, 'f1'], true]); await finish(fu);
  check('once a person has taken it back, the app leaves this listing\'s folder step alone', [await queue('helper', h, 'f1'), await queue('helper', h, 'f2')], [null, null]);

  /* ---------- a listing's own checklist (0099) ---------- */
  const SL = (gid, o) => Object.assign({ gid, name: 'Step ' + gid, done: false }, o), file85 = files.find(f => /_listing_steps\.sql$/.test(f));
  const list = async (steps, o, snap) => { const g = 'L' + (n + 1); return home(Object.assign({ asana_gid: g, asana: JSON.stringify(Object.assign({ gid: g, name: 'A Sample St', checklist: [{ block: 'prep', steps }] }, snap)) }, o)); };
  const askL = (w, p, g) => call('ask_listing_step', w, [p, g]), may = {};
  for (const w of Object.keys(PEOPLE).concat('anon')) may[w] = await list([SL('v' + w)]).then(p => askL(w, p, 'v' + w)).then(r => (typeof r === 'string' ? r : true));
  check('a listing\'s step: the owner, an admin and that market\'s ops manager', may, { matthew: true, helper: 'not allowed', admin: true, opsnj: true, opsnyc: 'not your market', mktg: 'not allowed', agent: 'not allowed', site: 'not allowed', anon: 'denied' });
  const l = await list([SL('1a'), SL('1b', { done: true }), SL('1c', { fixed: 'approval' }), SL('1d', { fixed: 'elsewhere' }), SL('1e', { name: ' ' }), { name: 'No id', done: false }, SL('1f', { under: 3 })]), la = await askL('opsnj', l, '1a');
  check('its row', [row(la), la.property_id === l, la.dev_project_id], [['step', true, '1a', 'Step 1a', 'waiting', 'opsnj'], true, null]);
  check('asked twice, done already, an approval, one in a project, no name, another listing\'s, none', [await askL('matthew', l, '1a'), await askL('matthew', l, '1b'), await askL('matthew', l, '1c'), await askL('matthew', l, '1d'), await askL('matthew', l, '1e'), await askL('matthew', l, 'vadmin'), await askL('matthew', l, null)],
    ['busy', 'done already', 'not this step', 'not this step', 'not this step', 'not this step', 'not this step']);
  check('one with smaller steps under it is one', row(await askL('matthew', l, '1f')).slice(0, 3), ['step', true, '1f']);
  check('an archived listing, no task, another task\'s checklist, its task gone, a duplicate, no such listing, no checklist', [await askL('matthew', await list([SL('2a')], { stage: 'Archived' }), '2a'), await askL('matthew', await list([SL('2b')], { asana_gid: null }), '2b'), await askL('matthew', await list([SL('2c')], { asana_gid: 'other' }), '2c'),
    await askL('matthew', await list([SL('2d')], {}, { gone: '2027-01-01' }), '2d'), await askL('matthew', await list([SL('2e')], {}, { name: 'A Sample St [Duplicate]' }), '2e'), await askL('matthew', '00000000-0000-0000-0000-000000000000', '2a'), await askL('matthew', await home(), '2a')],
    ['not this step', 'not this step', 'not this step', 'not this step', 'not this step', 'switched off', 'not this step']);
  const other = []; for (const [i, o] of [{ stage: 'Sold' }, { stage: 'Rented' }, { stage: 'Off market' }, { stage: 'Pitch' }, { side: 'buy' }, { market: 'FL' }, { kind: 'rental' }].entries()) other.push(row(await askL('admin', await list([SL('3' + i)], o), '3' + i))[2]);
  check('sold, rented, off market, a pitch, a buyer\'s deal, Florida, a rental: all real work', other, ['30', '31', '32', '33', '34', '35', '36']);
  await sw('on:NYC'); check('switched off for this market', await askL('matthew', l, '1b'), 'switched off'); await sw('on:NYC,NJ,FL');
  await finish(la); const lu = await undo('opsnj', la.id); check('its undo is undo_step, as it is', [row(lu).slice(0, 3), lu.property_id === l], [['step', false, '1a'], true]); await finish(lu);
  check('ticked here, opened in Asana since: asked for again', row(await askL('matthew', l, '1a'))[1], true);
  const l2 = await list([SL('4a')]), l2a = await askL('admin', l2, '4a'); await finish(l2a); await finish(await undo('admin', l2a.id));
  check('another step of the listing undone: the app still ticks its folder step', row(await queue('helper', l2, '4f')).slice(0, 3), ['step', true, '4f']);
  const sixty = await list(Array.from({ length: 61 }, (_, i) => SL('5x' + i))), d60 = await dev([T('5d')]); await sup("update public.asana_writes set asked_at = now() - interval '2 hours'"); let l60; for (let i = 0; i < 61; i++) { const was = l60; l60 = await askL('opsnj', sixty, '5x' + i); if (i === 60) check('sixty an hour for one person, and not one more', [typeof was, l60], ['object', 'too many']); }
  check('...which leaves a development\'s twenty as they were', row(await ask('opsnj', d60, '5d'))[2], '5d');
  const d20 = await dev(Array.from({ length: 21 }, (_, i) => T('6d' + i))), l20 = await list([SL('6l')]); let lastD; for (let i = 0; i < 21; i++) lastD = await ask('admin', d20, '6d' + i);
  check('...and the other way round', [lastD, row(await askL('admin', l20, '6l'))[2]], ['too many', '6l']);
  const fnOf = async f => (await sup("select replace(prosrc, chr(13), '') s from pg_proc where proname = $1", [f]))[0], UNDO85 = read(path.join(__dirname, '../supabase/undo/' + file85.slice(0, 4) + '_undo.sql')), new85 = [await fnOf('ask_step'), await fnOf('queue_folder_step')];
  const keeps = async () => (await sup("select count(*) filter (where asana_field ~* 'create new folder')::int f, count(*) filter (where asana_field !~* 'create new folder')::int o from public.asana_writes where property_id is not null and status = 'done' and seen is not null"))[0], k85 = await keeps();
  await db.exec(UNDO85); await db.exec(UNDO85); const j85 = await keeps(); check('0099\'s undo: another step\'s tick loses its Undo, the folder step\'s keeps it', [k85.o > 0, j85.o, j85.f === k85.f && j85.f > 0], [true, 0, true]); const old85 = [await fnOf('ask_step'), await fnOf('queue_folder_step'), await fnOf('ask_listing_step')]; await db.exec(SQL);
  check('0099\'s undo, twice: 0070\'s two functions word for word, and the new one gone', [old85[0].s === (await fnOf('ask_step')).s, old85[1].s === (await fnOf('queue_folder_step')).s, old85[2] === undefined], [true, true, true]);
  await db.exec(read(path.join(DIR, file85))); await db.exec(read(path.join(DIR, file85))); check('...and it goes on again, twice', JSON.stringify([await fnOf('ask_step'), await fnOf('queue_folder_step')]) === JSON.stringify(new85) && !!(await fnOf('ask_listing_step')), true);

  /* ---------- reads, one owner a row, and the way back ---------- */
  const devRows = async w => (await as(w, 'select count(*)::int n from public.asana_writes where dev_project_id is not null'))[0].n > 0;
  check('an agent reads no development\'s rows, the others do', [await devRows('agent'), await devRows('mktg'), await devRows('matthew')], [false, true, true]);
  check('an agent still reads a listing\'s', (await as('agent', 'select count(*)::int n from public.asana_writes where property_id = $1', [h]))[0].n, 2);
  const put = (p, q) => sup("insert into public.asana_writes (property_id, dev_project_id, task_gid, field, asana_field) values ($1, $2, 'z', 'step', 'z')", [p, q]).then(() => true, () => false);
  check('a row has one owner: never none, never both', [await put(null, null), await put(h, d)], [false, false]);
  check('no page adds a row by itself', await as('matthew', "insert into public.asana_writes (dev_project_id, task_gid, field, asana_field) values ($1, 'z', 'step', 'z')", [d]).then(() => true, () => false), false);
  const left = async () => [(await sup("select count(*)::int n from information_schema.columns where table_name = 'asana_writes' and column_name = 'dev_project_id'"))[0].n, (await sup("select is_nullable v from information_schema.columns where table_name = 'asana_writes' and column_name = 'property_id'"))[0].v,
    (await sup("select count(*)::int n from pg_proc where proname in ('ask_step', 'undo_step', 'queue_folder_step', 'may_tick')"))[0].n, (await sup('select count(*)::int n from public.asana_writes where property_id = $1', [h]))[0].n];
  const rule = async () => (await sup("select qual from pg_policies where tablename = 'asana_writes' and policyname = 'agents read their own'"))[0].qual;
  await db.exec(read(path.join(__dirname, '../supabase/undo/' + files.find(f => /_development_steps_seen\.sql$/.test(f)).slice(0, 4) + '_undo.sql')));   // the newer one goes back first: its rule reads a column of this one
  await db.exec(UNDO85); await db.exec(UNDO); await db.exec(UNDO); check('the undo, twice: nothing of it left, a listing\'s rows kept', await left(), [0, 'NO', 0, 2]);
  const undone = await rule(); await db.exec(read(path.join(DIR, files.find(x => x.startsWith('0058_'))))); check('...and the agents\' rule is 0058\'s', undone === await rule(), true);
  await db.exec(SQL); await db.exec(SQL); check('and the file goes on again, twice', await left(), [1, 'YES', 4, 2]);

  console.log(pass + ' passed, ' + failures.length + ' failed'); failures.forEach(x => console.log('FAIL ' + x)); process.exit(failures.length ? 1 : 0);
})().catch(e => { console.log('FAIL ' + e.stack); process.exit(1); });
