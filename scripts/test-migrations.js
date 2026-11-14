/* ============================================================
   Dry run of every Supabase migration in a local Postgres (PGlite, Postgres
   compiled to run inside Node), so a migration is proven before it ever
   touches the real project.

     cd scripts && npm install        (once — playwright, pglite)
     node scripts/test-migrations.js

   It stubs the parts of Supabase that plain Postgres lacks (the auth and
   storage schemas, auth.uid(), the anon/authenticated roles and Supabase's
   default grants), applies 0001–0003, adds rows shaped like today's library,
   then applies 0004 onward TWICE (they must be safe to re-run) and checks the
   rules as Matt, the helper, the shared team account, a stranger and an
   anonymous visitor.

   MIGRATIONS_UPTO=0003 runs only the old files (the new checks then fail).
   ============================================================ */
'use strict';

const fs = require('fs'), path = require('path');
const { PGlite } = require('@electric-sql/pglite');

const DIR = path.join(__dirname, '..', 'supabase', 'migrations');
const UPTO = process.env.MIGRATIONS_UPTO || '9999';

let pass = 0;
const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}

const STUBS = `
  create role anon nologin; create role authenticated nologin;
  create schema auth;
  create table auth.users (id uuid primary key default gen_random_uuid(), email text unique);
  create table auth.identities (user_id uuid references auth.users(id), provider text, email text);
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create schema storage;
  create table storage.buckets (id text primary key, name text, public boolean, file_size_limit integer);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
  alter table storage.objects enable row level security;
  grant usage on schema public, auth, storage to anon, authenticated;
  grant select on auth.users to authenticated;
  grant all on storage.objects to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated;
  alter default privileges in schema public grant all on functions to anon, authenticated;
`;

const USERS = {
  matt: 'matthew@gvcrealestateteam.com', helper: 'helper@gvcrealestateteam.com',
  team: 'team@gvcrealestateteam.com', stranger: 'someone@example.com'
};

(async () => {
  const db = new PGlite();
  await db.exec(STUBS);
  const id = {};
  for (const k of Object.keys(USERS)) {
    id[k] = (await db.query('insert into auth.users (email) values ($1) returning id', [USERS[k]])).rows[0].id;
  }

  const files = fs.readdirSync(DIR).filter(f => /^\d{4}_.*\.sql$/.test(f)).sort();
  const old = files.filter(f => f.slice(0, 4) <= '0003');
  const fresh = files.filter(f => f.slice(0, 4) > '0003' && f.slice(0, 4) <= UPTO);
  for (const f of old) await db.exec(fs.readFileSync(path.join(DIR, f), 'utf8'));

  // rows shaped like today's library
  const prop = (await db.query(`insert into public.properties (slug, label, core) values
    ('100-example-st-4a', '100 Example St, 4A', '{"address":"100 Example St","agentIds":["elyse-gutman"]}') returning id`)).rows[0].id;
  await db.query(`insert into public.documents (property_id, tool, state) values ($1, 'showsheet', '{"x":1}')`, [prop]);
  await db.query(`insert into public.todos (body) values ('Florida office signage')`);
  await db.query(`insert into public.developments (slug, label, data) values ('example-dev', 'Example Developer', '{}')`);
  // a rule someone once added by hand in the dashboard: it must not survive
  await db.exec(`create policy "anyone reads properties" on public.properties for select to authenticated using (true)`);

  const early = fresh.filter(f => f.slice(0, 4) <= '0005'), late = fresh.filter(f => f.slice(0, 4) > '0005');
  async function applyAll(list, round) {
    for (const f of list) {
      try { await db.exec(fs.readFileSync(path.join(DIR, f), 'utf8')); }
      catch (e) { failures.push('apply ' + f + ' (round ' + round + '): ' + e.message); }
    }
  }
  await applyAll(early, 1);
  // v1.1 data that 0006 must carry over: an old stage, a current stage, a development with old milestone keys
  const fpId = (await db.query(`insert into public.properties (slug, label, core, stage) values ('200-example-st', '200 Example St', '{}', 'Floorplan') returning id`)).rows[0].id;
  const liveId = (await db.query(`insert into public.properties (slug, label, core, stage) values ('300-example-st', '300 Example St', '{}', 'Live') returning id`)).rows[0].id;
  await db.query(`insert into public.dev_projects (slug, label, milestones) values ('example-tower', 'Example Tower',
    '{"Renders":{"done":true,"on":"2026-05-21"},"Launch event":{"done":false},"Contracts & sales":{"done":true},"Agreement":{"done":true}}')`);
  await applyAll(late, 1);
  await applyAll(fresh, 2);

  async function as(who, sql, params) {
    await db.exec('reset role');
    if (who === 'anon') await db.exec("set role anon; select set_config('request.jwt.claim.sub', '', false);");
    else await db.query("select set_config('request.jwt.claim.sub', $1, false)", [id[who]]).then(() => db.exec('set role authenticated'));
    try { return await db.query(sql, params); }
    finally { await db.exec("reset role; select set_config('request.jwt.claim.sub', '', false);"); }
  }
  async function fails(who, sql, params) {
    try { await as(who, sql, params); return false; } catch (e) { return true; }
  }

  /* ---------- structure ---------- */
  const tables = (await db.query(`select table_name from information_schema.tables where table_schema = 'public' order by 1`)).rows.map(r => r.table_name);
  check('tables', tables, ['asana_people', 'asana_tasks'].concat(UPTO >= '0021' ? ['asana_writes'] : [], UPTO >= '0025' ? ['buildings'] : [], ['changes', 'de_listings'], UPTO >= '0015' ? ['dev_budgets'] : [], ['dev_projects', 'developments', 'documents', 'floorplans'])
    .concat(UPTO >= '0022' ? ['google_tokens'] : [], UPTO >= '0020' ? ['invites'] : [], UPTO >= '0011' ? ['match_claims'] : [], ['members', 'photos'], UPTO >= '0017' ? ['piece_requests'] : [], ['pitches'], UPTO >= '0025' ? ['places'] : [], ['properties', 'sync_runs'], UPTO >= '0026' ? ['sync_state'] : [], ['todos']));
  if (UPTO >= '0023') check('0023: a development keeps its folder scan', (await db.query(`select data_type from information_schema.columns where table_name = 'dev_projects' and column_name = 'scan'`)).rows, [{ data_type: 'jsonb' }]);
  const cols = (await db.query(`select column_name from information_schema.columns where table_name = 'properties' order by 1`)).rows.map(r => r.column_name);
  check('properties columns', ['kind', 'market', 'stage', 'stage_source', 'units', 'extras', 'de_listing_id', 'de_status', 'de', 'mls_id',
    'drive_folder', 'folder_state', 'scan', 'photo_hero', 'photo_order', 'version', 'updated_by', 'from_pitch_id',
    'asana_gid', 'asana', 'milestones', 'match', 'dev_project_id', 'de_stage'].filter(c => cols.indexOf(c) === -1), []);
  const members = (await db.query('select role from public.members order by role')).rows.map(r => r.role);
  check('members from existing accounts only', members, ['helper', 'owner', 'shared']);

  /* ---------- existing data survives ---------- */
  const p = (await db.query('select core, kind, folder_state, version, status from public.properties where id = $1', [prop])).rows[0] || {};
  check('old property kept', [p.core && p.core.address, p.kind, p.folder_state, p.status], ['100 Example St', 'sale', 'unlinked', 'active']);
  check('old document kept', (await db.query('select count(*)::int n from public.documents')).rows[0].n, 1);

  /* ---------- rules ---------- */
  check('matt reads', (await as('matt', 'select count(*)::int n from public.properties')).rows[0].n, 3);
  check('helper reads', (await as('helper', 'select count(*)::int n from public.properties')).rows[0].n, 3);
  // before 0008 the shared team account reads the to-dos; from 0008 they are Matt's own
  check('shared account and to-dos', (await as('team', 'select count(*)::int n from public.todos')).rows[0].n, UPTO >= '0008' ? 0 : 1);
  check('shared account still reads properties', (await as('team', 'select count(*)::int n from public.properties')).rows[0].n, 3);
  check('stranger reads nothing', (await as('stranger', 'select count(*)::int n from public.properties')).rows[0].n, 0);
  check('stranger reads no todos', (await as('stranger', 'select count(*)::int n from public.todos')).rows[0].n, 0);
  check('anon reads nothing', (await as('anon', 'select count(*)::int n from public.properties')).rows[0].n, 0);
  check('stranger cannot add a pitch', await fails('stranger', `insert into public.pitches (slug, label) values ('x', 'x')`), true);
  check('stranger cannot read members', (await as('stranger', 'select count(*)::int n from public.members')).rows[0].n, 0);

  /* ---------- stamping and versions ---------- */
  await as('matt', `update public.properties set stage = 'Live' where id = $1`, [prop]);
  const s = (await db.query('select stage, version, updated_by from public.properties where id = $1', [prop])).rows[0];
  check('stamped by matt, version 2', [s.stage, s.version, s.updated_by], ['Live', 2, id.matt]);
  const stale = await as('helper', `update public.properties set stage = 'Sold' where id = $1 and version = 1`, [prop]);
  check('stale version changes nothing', stale.affectedRows, 0);
  await as('helper', `update public.documents set state = '{"x":2}' where property_id = $1`, [prop]);
  // saving a piece touches the property's date but isn't a change to it: no false version conflicts
  check('saving a piece keeps the version', (await db.query('select version from public.properties where id = $1', [prop])).rows[0].version, 2);
  const pit = (await as('matt', `insert into public.pitches (slug, label, pitched_on) values ('250-w94-11b-2026-08-04', '250 W94 11B', '2026-08-04') returning version, updated_by, outcome`)).rows[0];
  check('new pitch stamped', [pit.version, pit.updated_by, pit.outcome], [1, id.matt, 'open']);

  /* ---------- checks ---------- */
  check('bad stage refused', await fails('matt', `update public.properties set stage = 'Pending' where id = $1`, [prop]), true);
  check('bad market refused', await fails('matt', `update public.properties set market = 'CT' where id = $1`, [prop]), true);
  check('bad outcome refused', await fails('matt', `update public.pitches set outcome = 'lost'`), true);
  const pitchId = (await db.query('select id from public.pitches limit 1')).rows[0].id;
  check('change with two owners refused', await fails('matt',
    `insert into public.changes (property_id, pitch_id, source) values ($1, $2, 'Matt')`, [prop, pitchId]), true);
  const ch = (await as('matt', `insert into public.changes (property_id, field, new_value, source) values ($1, 'stage', '"Live"', 'Matt') returning user_id`, [prop])).rows[0];
  check('change stamped with its author', ch.user_id, id.matt);
  const edit = await as('matt', `update public.changes set note = 'edited' where property_id = $1`, [prop]);
  check('change log cannot be edited', edit.affectedRows, 0);
  const del = await as('matt', `delete from public.changes where property_id = $1`, [prop]);
  check('change log cannot be deleted', del.affectedRows, 0);
  const run = (await as('helper', `insert into public.sync_runs (kind, ok, rows_read) values ('de', true, '{"featured-sale":32}') returning kind`)).rows[0];
  check('helper logs a run', run.kind, 'de');
  check('bad run kind refused', await fails('helper', `insert into public.sync_runs (kind) values ('social')`), true);

  /* ---------- the change log survives, and is honest ---------- */
  check('a job with history can\'t be deleted', await fails('matt', 'delete from public.properties where id = $1', [prop]), true);
  check('its change log is still there', (await db.query('select count(*)::int n from public.changes where property_id = $1', [prop])).rows[0].n, 1);
  check('no change written in someone else\'s name', await fails('matt',
    `insert into public.changes (property_id, source, user_id) values ($1, 'Matt', $2)`, [prop, id.helper]), true);

  /* an account that wrote things can still be removed later */
  const tmp = (await db.query(`insert into auth.users (email) values ('temp@example.com') returning id`)).rows[0].id;
  await db.query(`insert into public.members (user_id, name, initials, role) values ($1, 'Temp', 'T', 'shared')`, [tmp]);
  id.temp = tmp;
  await as('temp', `insert into public.pitches (slug, label) values ('temp-pitch', 'Temp pitch')`);
  await db.query("select set_config('request.jwt.claim.sub', '', false)");   // as the dashboard does it: nobody signed in
  check('removing an account that wrote works', await db.query('delete from auth.users where id = $1', [tmp]).then(() => true, () => false), true);
  check('its rows stay, unstamped', (await db.query(`select updated_by from public.pitches where slug = 'temp-pitch'`)).rows[0].updated_by, null);

  /* ---------- 0006: Asana columns, cache, people, new stage list ---------- */
  if (UPTO >= '0006') {
    const st = async x => (await db.query('select stage from public.properties where id = $1', [x])).rows[0].stage;
    check('old stage moved to Prep', await st(fpId), 'Prep');
    check('current stage kept', await st(liveId), 'Live');
    const mv = (await db.query(`select source, field, old_value, new_value, note from public.changes where property_id = $1`, [fpId])).rows;
    check('one change row for the move, even after two runs', mv, [{ source: 'seed', field: 'stage', old_value: 'Floorplan', new_value: 'Prep', note: 'stage list v1.2' }]);
    check('no change row for a stage that stayed', (await db.query(`select count(*)::int n from public.changes where property_id = $1`, [liveId])).rows[0].n, 0);
    check('old stage name refused now', await fails('matt', `update public.properties set stage = 'Won' where id = $1`, [liveId]), true);
    for (const ok of ['Accepted offer', 'Off market', 'Prep']) {
      check('new stage ' + ok + ' accepted', await fails('matt', `update public.properties set stage = '${ok}' where id = $1`, [liveId]), false);
    }
    await db.query(`update public.properties set stage = 'Live' where id = $1`, [liveId]);
    check('stage source Asana accepted', await fails('matt', `update public.properties set stage_source = 'Asana' where id = $1`, [liveId]), false);
    await db.query(`update public.properties set asana_gid = '1200000000000001' where id = $1`, [fpId]);
    check('one Asana task, one job', await fails('matt', `update public.properties set asana_gid = '1200000000000001' where id = $1`, [liveId]), true);
    await db.query(`insert into public.pitches (slug, label, asana_gid) values ('p-a', 'A', 'g9')`);
    check('pitch asana_gid is unique', await fails('matt', `insert into public.pitches (slug, label, asana_gid) values ('p-b', 'B', 'g9')`), true);
    for (const src of ['Asana', 'match', 'legacy'])
      check('change source ' + src, await fails('matt', `insert into public.changes (property_id, source) values ($1, '${src}')`, [liveId]), false);
    check('bad change source still refused', await fails('matt', `insert into public.changes (property_id, source) values ($1, 'email')`, [liveId]), true);
    for (const k of ['asana', 'people'])
      check('run kind ' + k, await fails('helper', `insert into public.sync_runs (kind) values ('${k}')`), false);
    const dp = (await db.query(`select milestones from public.dev_projects where slug = 'example-tower'`)).rows[0].milestones;
    check('milestone keys renamed', Object.keys(dp).sort(), ['agreement', 'contractsSales', 'launchEvent', 'renders']);
    check('milestone values kept', [dp.renders.done, dp.renders.on], [true, '2026-05-21']);
    await db.query(`insert into public.asana_tasks (gid, project_gid, kind, name) values ('t1', 'pr1', 'listing', 'Task')`);
    await db.query(`insert into public.asana_people (gid, name) values ('u1', 'Someone')`);
    for (const t of ['asana_tasks', 'asana_people']) {
      check(t + ': anon sees nothing', (await as('anon', 'select count(*)::int n from public.' + t)).rows[0].n, 0);
      check(t + ': stranger sees nothing', (await as('stranger', 'select count(*)::int n from public.' + t)).rows[0].n, 0);
      check(t + ': member sees all', (await as('matt', 'select count(*)::int n from public.' + t)).rows[0].n, 1);
    }
    check('helper can write the cache', await fails('helper', `update public.asana_tasks set name = 'Task 2' where gid = 't1'`), false);
    check('bad task kind refused', await fails('helper', `insert into public.asana_tasks (gid, project_gid, kind) values ('t2', 'pr1', 'odd')`), true);
  }

  /* ---------- 0008: to-dos are Matt's own (the helper may read them for the backup) ---------- */
  if (UPTO >= '0008') {
    const tr8 = (await db.query(`insert into auth.users (email) values ('todoteam@gvcrealestateteam.com') returning id`)).rows[0].id;
    await db.query(`insert into public.members (user_id, name, initials, role) values ($1, 'Todo Team', 'TT', 'team')`, [tr8]);
    id.todoteam = tr8;
    const n = async who => (await as(who, 'select count(*)::int n from public.todos')).rows[0].n;
    const tries = async (who, sql) => { try { const r = await as(who, sql); return r.affectedRows || 0; } catch (e) { return 'refused'; } };
    check('0008: Matt reads his to-dos', await n('matt'), 1);
    check('0008: Matt adds and ticks a to-do', [await tries('matt', `insert into public.todos (body) values ('Matt adds')`), await tries('matt', `update public.todos set done = true where body = 'Matt adds'`)], [1, 1]);
    check('0008: the helper reads them (nightly backup)', await n('helper'), 2);
    check('0008: the helper can\'t change them', [await tries('helper', `insert into public.todos (body) values ('helper adds')`), await tries('helper', `update public.todos set done = true`), await tries('helper', `delete from public.todos`)],
      ['refused', 0, 0]);
    check('0008: the shared team account sees and changes none', [await n('team'), await tries('team', `insert into public.todos (body) values ('team adds')`), await tries('team', `delete from public.todos`)], [0, 'refused', 0]);
    check('0008: a plain team member sees and changes none', [await n('todoteam'), await tries('todoteam', `update public.todos set done = true`)], [0, 0]);
    check('0008: strangers and anon see none', [await n('stranger'), await n('anon')], [0, 0]);
    check('0008: an inactive owner sees none', await (async () => { await db.query(`update public.members set active = false where role = 'owner'`); const x = await n('matt'); await db.query(`update public.members set active = true where role = 'owner'`); return x; })(), 0);
    await db.query(`delete from public.todos where body = 'Matt adds'`);
  }

  /* ---------- 0007: details_doc, no_rebuild, save_job ---------- */
  if (UPTO >= '0007') {
    const sj = (who, table, rid, ver, set, chg) => as(who, 'select public.save_job($1, $2, $3, $4::jsonb, $5::jsonb) r',
      [table, rid, ver, JSON.stringify(set), JSON.stringify(chg)]);
    const sjErr = async (who, ...a) => { try { await sj(who, ...a); return null; } catch (e) { return e.message; } };
    const count = async (where, ...params) => (await db.query('select count(*)::int n from public.changes where ' + where, params)).rows[0].n;
    const ver = async (t, x) => (await db.query('select version from public.' + t + ' where id = $1', [x])).rows[0].version;

    check('details_doc column', (await db.query(`select data_type from information_schema.columns where table_name = 'properties' and column_name = 'details_doc'`)).rows[0].data_type, 'jsonb');
    check('no_rebuild defaults false', (await db.query(`insert into public.changes (property_id, source) values ($1, 'Matt') returning no_rebuild`, [liveId])).rows[0].no_rebuild, false);
    check('anon cannot run save_job', await fails('anon', `select public.save_job('properties', $1, 1, '{}', '[]')`, [liveId]), true);

    // a member whose role is plain 'team' (the test accounts hold owner, helper and shared)
    const tr = (await db.query(`insert into auth.users (email) values ('teamrole@gvcrealestateteam.com') returning id`)).rows[0].id;
    await db.query(`insert into public.members (user_id, name, initials, role) values ($1, 'Team Member', 'TM', 'team')`, [tr]);
    id.teamrole = tr;

    const pid = (await db.query(`insert into public.properties (slug, label, core, asana) values ('400-example-st', '400 Example St', '{"price":1}',
      '{"stageFromStatus":"Live","stageFromSection":"Prep"}') returning id`)).rows[0].id;
    let v = await ver('properties', pid);
    const base = await count('property_id = $1', pid);

    const saved = (await sj('matt', 'properties', pid, v, { core: { price: 2 } }, [{ field: 'price', old_value: 1, new_value: 2, asked_by: 'Matt' }])).rows[0].r;
    check('save returns the new row', [saved.version, saved.core], [v + 1, { price: 2 }]);
    const row = (await db.query(`select source, property_id, field, old_value, new_value, asked_by, no_rebuild, user_id from public.changes where property_id = $1 and field = 'price'`, [pid])).rows;
    check('one change row, source Matt', row, [{ source: 'Matt', property_id: pid, field: 'price', old_value: 1, new_value: 2, asked_by: 'Matt', no_rebuild: false, user_id: id.matt }]);

    check('stale version raises conflict', await sjErr('matt', 'properties', pid, v, { core: { price: 3 } }, [{ field: 'price', new_value: 3 }]), 'conflict');
    check('conflict wrote no change row', await count('property_id = $1', pid), base + 1);
    check('conflict changed no data', (await db.query('select core from public.properties where id = $1', [pid])).rows[0].core, { price: 2 });
    let cfCode = '';
    try { await as('matt', `select public.save_job('properties', $1, 1, '{"core":{}}', '[]')`, [pid]); } catch (e) { cfCode = e.code || ''; }
    check('conflict errcode P0001', cfCode, 'P0001');
    v += 1;

    await sj('matt', 'properties', pid, v, { extras: { a: 1 } }, [{ field: 'x', source: 'DE', new_value: 1 }]);
    check('a sent source is ignored: source stays Matt', (await db.query(`select source from public.changes where property_id = $1 and field = 'x'`, [pid])).rows[0].source, 'Matt');
    v += 1;
    await sj('matt', 'properties', pid, v, { photo_hero: 'a.jpg', photo_order: ['a.jpg', 'b.jpg'] }, [{ field: 'typo', no_rebuild: true }]);
    v += 1;
    const ph = (await db.query('select photo_hero, photo_order from public.properties where id = $1', [pid])).rows[0];
    check('photo_hero and order saved', [ph.photo_hero, ph.photo_order], ['a.jpg', ['a.jpg', 'b.jpg']]);
    check('no_rebuild saved true', (await db.query(`select no_rebuild from public.changes where property_id = $1 and field = 'typo'`, [pid])).rows[0].no_rebuild, true);
    await sj('matt', 'properties', pid, v, { details_doc: { file: 'Details.docx', found: ['price'] } }, []);
    v += 1;
    check('details_doc saved', (await db.query('select details_doc from public.properties where id = $1', [pid])).rows[0].details_doc, { file: 'Details.docx', found: ['price'] });

    check('bad key slug', await sjErr('matt', 'properties', pid, v, { slug: 'x' }, []), 'bad key slug');
    check('bad key on a pitch', await sjErr('matt', 'pitches', pitchId, 1, { outcome: 'won' }, []), 'bad key outcome');
    check('bad table', await sjErr('matt', 'members', pid, v, { role: 'owner' }, []), 'bad table');
    check('bad key left the row alone', await ver('properties', pid), v);

    // stage: only Archived, and back to Asana's own stage
    check('Live from Prep refused', (await sjErr('matt', 'properties', pid, v, { stage: 'Live' }, [])) !== null, true);
    check('refused stage left the version', await ver('properties', pid), v);
    await sj('matt', 'properties', pid, v, { stage: 'Archived' }, [{ field: 'stage', old_value: 'Prep', new_value: 'Archived' }]);
    v += 1;
    let st = (await db.query('select stage, stage_source from public.properties where id = $1', [pid])).rows[0];
    check('archived by Matt', [st.stage, st.stage_source], ['Archived', 'Matt']);
    check('only the snapshot stage on the way back', (await sjErr('matt', 'properties', pid, v, { stage: 'Sold' }, [])) !== null, true);
    await sj('matt', 'properties', pid, v, { stage: 'Live' }, []);
    v += 1;
    st = (await db.query('select stage, stage_source from public.properties where id = $1', [pid])).rows[0];
    check('unarchived to the Asana stage', [st.stage, st.stage_source], ['Live', 'Asana']);
    // final review 6: a stale stage save is a conflict (the page reloads), not a bad stage
    check('stale stage save raises conflict', [await sjErr('matt', 'properties', pid, v - 1, { stage: 'Live' }, []), await sjErr('matt', 'properties', pid, v - 1, { stage: 'Sold' }, [])], ['conflict', 'conflict']);
    check('a current-version bad stage is still a bad stage', await sjErr('matt', 'properties', pid, v, { stage: 'Sold' }, []), 'bad stage Sold');
    const pid2 = (await db.query(`insert into public.properties (slug, label, core, stage) values ('500-example-st', '500 Example St', '{}', 'Archived') returning id`)).rows[0].id;
    check('no snapshot: back goes to Prep only', [(await sjErr('matt', 'properties', pid2, 1, { stage: 'Live' }, [])) !== null,
      (await sj('matt', 'properties', pid2, 1, { stage: 'Prep' }, [])).rows[0].r.stage], [true, 'Prep']);

    // pitches and development projects
    check('pitch core saved', (await sj('matt', 'pitches', pitchId, 1, { core: { agentIds: ['a'] } }, [{ field: 'agents' }])).rows[0].r.core, { agentIds: ['a'] });
    check('pitch change row has its owner', await count('pitch_id = $1 and field = $2', pitchId, 'agents'), 1);
    const devId = (await db.query(`select id from public.dev_projects where slug = 'example-tower'`)).rows[0].id;
    const dv = await ver('dev_projects', devId);
    check('dev milestones saved', (await sj('matt', 'dev_projects', devId, dv, { milestones: { renders: { done: true } } }, [{ field: 'renders', new_value: true }])).rows[0].r.milestones, { renders: { done: true } });
    check('dev change row has its owner', await count('dev_project_id = $1 and field = $2', devId, 'renders'), 1);
    if (UPTO >= '0018') {
      // 0018: a development is archived and brought back, only by true or false, only by the owner
      const av = await ver('dev_projects', devId);
      check('team: dev archive refused', await sjErr('team', 'dev_projects', devId, av, { archived: true }, []), 'not allowed');
      await sj('matt', 'dev_projects', devId, av, { archived: true }, [{ field: 'archived', old_value: false, new_value: true }]);
      check('dev archived', (await db.query('select archived_at is not null as a from public.dev_projects where id = $1', [devId])).rows[0].a, true);
      check('dev archive logged', await count('dev_project_id = $1 and field = $2', devId, 'archived'), 1);
      check('dev archived takes only true or false', await sjErr('matt', 'dev_projects', devId, av + 1, { archived: 'yes' }, []), 'bad archived');
      await sj('matt', 'dev_projects', devId, av + 1, { archived: false }, []);
      check('dev brought back', (await db.query('select archived_at from public.dev_projects where id = $1', [devId])).rows[0].archived_at, null);
    }

    // an empty set: only change rows, no version check, row returned as it is
    const e1 = (await sj('matt', 'properties', pid, 1, {}, [{ field: 'floorplan', new_value: 'v2' }, { note: 'called the agent' }])).rows[0].r;
    check('empty set ignores a stale version and changes nothing', [e1.version, await ver('properties', pid)], [v, v]);
    check('empty set still logs both rows', await count('property_id = $1 and (field = $2 or note = $3)', pid, 'floorplan', 'called the agent'), 2);

    // roles: team (role 'team' and the old 'shared' account) may only add notes; from 0021 a named
    // team member edits the facts (checked under 0021), so only the shared account is left here
    for (const who of UPTO >= '0021' ? ['team'] : ['teamrole', 'team']) {
      const n0 = await count('property_id = $1', pid);
      check(who + ': fact change refused', await sjErr(who, 'properties', pid, v, { core: { price: 9 } }, [{ field: 'price', new_value: 9 }]), 'not allowed');
      check(who + ': stage refused', await sjErr(who, 'properties', pid, v, { stage: 'Archived' }, []), 'not allowed');
      check(who + ': empty set with a field refused', await sjErr(who, 'properties', pid, v, {}, [{ field: 'price' }]), 'not allowed');
      check(who + ': a field row hidden behind a note refused as a whole', await sjErr(who, 'properties', pid, v, {}, [{ note: 'x' }, { field: 'price' }]), 'not allowed');
      // final review 5: a teammate's row is a note and nothing else
      for (const [what, rows] of [['no note', [{ asked_by: 'x' }]], ['empty note', [{ note: '' }]], ['not an object', ['a note']], ['a number', [5]],
        ['a null field', [{ note: 'x', field: null }]], ['old_value', [{ note: 'x', old_value: 1 }]], ['new_value', [{ note: 'x', new_value: 2 }]],
        ['no_rebuild', [{ note: 'x', no_rebuild: true }]]])
        check(who + ': note rows only, refused: ' + what, await sjErr(who, 'properties', pid, v, {}, rows), 'not allowed');
      check(who + ': refusals wrote nothing', [await count('property_id = $1', pid), await ver('properties', pid)], [n0, v]);
      check(who + ': note with a stale version ok', await sjErr(who, 'properties', pid, 1, {}, [{ note: 'x' }]), null);
      check(who + ': note row written in their name', (await db.query(`select source, user_id from public.changes where property_id = $1 and note = 'x' and user_id = $2`, [pid, id[who]])).rows, [{ source: 'Matt', user_id: id[who] }]);
    }
    check('helper may not save facts', await sjErr('helper', 'properties', pid, v, { core: { price: 9 } }, []), 'not allowed');

    // strangers and anon get nothing
    const n1 = await count('property_id = $1', pid);
    check('stranger refused', await sjErr('stranger', 'properties', pid, v, {}, [{ note: 'x' }]), 'not allowed');
    check('stranger fact refused', await sjErr('stranger', 'properties', pid, v, { core: { price: 9 } }, []), 'not allowed');
    check('stranger changed nothing', [await count('property_id = $1', pid), await ver('properties', pid)], [n1, v]);
    check('anon changed nothing', [await fails('anon', `select public.save_job('properties', $1, $2, '{}', '[{"note":"x"}]')`, [pid, v]), await count('property_id = $1', pid)], [true, n1]);
    // a switched-off member is a stranger
    await db.query(`update public.members set active = false where role = 'team'`);
    check('inactive member refused', await sjErr('teamrole', 'properties', pid, v, {}, [{ note: 'y' }]), 'not allowed');
    await db.query(`update public.members set active = true where role = 'team'`);
  }

  /* ---------- 0009: documents record a build, save_piece, the typo rule ---------- */
  if (UPTO >= '0009') {
    const sp = (who, pid, tool, ver, st, bf, out, arch) => as(who, 'select public.save_piece($1, $2, $3, $4::jsonb, $5::jsonb, $6::jsonb, $7::jsonb) r',
      [pid, tool, ver, JSON.stringify(st), bf == null ? null : JSON.stringify(bf), out == null ? null : JSON.stringify(out), arch == null ? null : JSON.stringify(arch)]);
    const spErr = async (...a) => { try { await sp(...a); return null; } catch (e) { return e.message; } };
    const doc = async (pid, tool) => (await db.query('select * from public.documents where property_id = $1 and tool = $2', [pid, tool || 'showsheet'])).rows[0];
    // jsonb keeps its own key order: compare objects with their keys sorted
    const canon = x => JSON.parse(JSON.stringify(x, (k, v) => v && typeof v === 'object' && !Array.isArray(v)
      ? Object.keys(v).sort().reduce((o, kk) => { o[kk] = v[kk]; return o; }, {}) : v));
    const pieceRows = async pid => (await db.query(`select field, new_value, note, source from public.changes where property_id = $1 and field like 'piece:%' order by at`, [pid])).rows;

    const dcols = (await db.query(`select column_name, data_type from information_schema.columns where table_name = 'documents' order by 1`)).rows;
    const has = n => (dcols.find(c => c.column_name === n) || {}).data_type || null;
    check('documents gain the record columns', ['built_from', 'output', 'outputs', 'built_at', 'built_by'].map(has),
      ['jsonb', 'jsonb', 'jsonb', 'timestamp with time zone', 'uuid']);
    check('anon cannot run save_piece', await fails('anon', `select public.save_piece($1, 'showsheet', null, '{}', null, null, null)`, [prop]), true);

    // the old library's showsheet row is there: inserting again is a conflict, saving over its version works
    const d0 = await doc(prop);
    check('old row has no outputs yet', [d0.outputs, d0.built_from], [[], null]);
    check('insert over an existing row is a conflict', await spErr('matt', prop, 'showsheet', null, { a: 1 }, null, null, null), 'conflict');
    check('stale version is a conflict', await spErr('matt', prop, 'showsheet', d0.version + 5, { a: 1 }, null, null, null), 'conflict');
    const draft = (await sp('matt', prop, 'showsheet', d0.version, { a: 1 }, null, null, null)).rows[0].r;
    check('draft save replaces state, bumps version', [draft.state, draft.version, draft.built_from, draft.outputs], [{ a: 1 }, d0.version + 1, null, []]);
    check('draft adds no change row', await pieceRows(prop), []);

    const BF = { v: 1, market: 'NYC', facts: { price: 2250000, beds: 3 }, agents: ['a'] };
    const OUT1 = { path: 'Marketing/Showsheet/Showsheet - 100 Example St 4A - 2026-10-22.pdf', name: 'Showsheet - 100 Example St 4A - 2026-10-22.pdf', size: 1000, via: 'helper' };
    check('built_from without output refused', await spErr('matt', prop, 'showsheet', draft.version, { a: 2 }, BF, null, null), 'bad build');
    check('output without built_from refused', await spErr('matt', prop, 'showsheet', draft.version, { a: 2 }, null, OUT1, null), 'bad build');
    const b1 = (await sp('matt', prop, 'showsheet', draft.version, { a: 2 }, BF, OUT1, null)).rows[0].r;
    check('build records built_from, output, who and when', canon([b1.built_from, b1.output, b1.built_by, !!b1.built_at, b1.outputs.length]), canon([BF, OUT1, id.matt, true, 1]));
    check('build adds one change row', await pieceRows(prop), [{ field: 'piece:showsheet', new_value: OUT1.name, note: 'Showsheet made', source: 'Matt' }]);
    const OUT2 = Object.assign({}, OUT1, { path: OUT1.path.replace('.pdf', ' (2).pdf'), name: OUT1.name.replace('.pdf', ' (2).pdf') });
    const b2 = (await sp('matt', prop, 'showsheet', b1.version, { a: 3 }, BF, OUT2, { from: OUT1.path, to: 'Marketing/Showsheet/Archive/' + OUT1.name })).rows[0].r;
    check('second build: newest first, the move kept on the older one', canon([b2.outputs.length, b2.outputs[0].name, b2.outputs[1].name, b2.outputs[1].archived, b2.outputs[0].archived]),
      canon([2, OUT2.name, OUT1.name, { from: OUT1.path, to: 'Marketing/Showsheet/Archive/' + OUT1.name }, null]));
    check('two builds, two change rows', (await pieceRows(prop)).length, 2);
    // an old tool's direct save of the same sheet now moves its version, so save_piece sees it
    const b2v = (await doc(prop)).version;
    await as('matt', `update public.documents set state = '{"from":"old tool"}' where property_id = $1 and tool = 'showsheet'`, [prop]);
    check("an old tool's save bumps the version", (await doc(prop)).version, b2v + 1);
    check('save_piece over it with the older version is a conflict', await spErr('matt', prop, 'showsheet', b2v, { a: 4 }, null, null, null), 'conflict');
    check("…and the old tool's save is kept", (await doc(prop)).state, { from: 'old tool' });
    await as('matt', `update public.documents set saved_at = now() where property_id = $1 and tool = 'showsheet'`, [prop]);
    check('a save that changes no state keeps the version', (await doc(prop)).version, b2v + 1);
    const vNow = (await doc(prop)).version;
    await sp('matt', prop, 'showsheet', vNow, { a: 5 }, BF, Object.assign({}, OUT2, { name: 'third.pdf' }), null);
    check('a build moves the version by exactly one', (await doc(prop)).version, vNow + 1);

    // a property with no showsheet yet: null version inserts
    const np = (await db.query(`insert into public.properties (slug, label, core) values ('900-example-st', '900 Example St', '{}') returning id`)).rows[0].id;
    const ins = (await sp('matt', np, 'showsheet', null, { b: 1 }, null, null, null)).rows[0].r;
    check('null version inserts', [ins.state, ins.version], [{ b: 1 }, 1]);
    check('a new piece name is allowed', (await sp('matt', np, 'postcard', null, {}, null, null, null)).rows[0].r.tool, 'postcard');
    check('junk piece names refused', await fails('matt', `insert into public.documents (property_id, tool) values ($1, 'Bad Tool!')`, [np]), true);
    check('one-letter piece name refused', await fails('matt', `insert into public.documents (property_id, tool) values ($1, 'x')`, [np]), true);

    // the record columns are the owner's alone, even through a direct write (the rule lets members write documents)
    const recBefore = canon(await doc(prop));
    for (const who of ['teamrole', 'team', 'helper']) {
      check(who + ': direct built_from write refused', await fails(who, `update public.documents set built_from = '{"facts":{}}' where property_id = $1 and tool = 'showsheet'`, [prop]), true);
      check(who + ': direct output write refused', await fails(who, `update public.documents set output = '{"path":"x.pdf"}', outputs = '[{"path":"x.pdf"}]' where property_id = $1 and tool = 'showsheet'`, [prop]), true);
      check(who + ': direct built_by write refused', await fails(who, `update public.documents set built_by = null, built_at = null where property_id = $1 and tool = 'showsheet'`, [prop]), true);
      check(who + ': a new row carrying a record refused', await fails(who, `insert into public.documents (property_id, tool, built_from) values ($1, 'brochure', '{}')`, [prop]), true);
    }
    check('refused direct writes changed nothing', canon(await doc(prop)), recBefore);
    check("the team's sheet save (state only) still works", await fails('team', `update public.documents set state = '{"team":1}', saved_at = now() where property_id = $1 and tool = 'showsheet'`, [prop]), false);
    check('the owner may still write a record directly', await fails('matt', `update public.documents set built_at = built_at where property_id = $1 and tool = 'showsheet'`, [prop]), false);

    // only the owner (D87)
    const before = await doc(np);
    for (const who of ['teamrole', 'team', 'helper', 'stranger']) {
      check(who + ': save_piece not allowed', await spErr(who, np, 'showsheet', before.version, { c: 1 }, null, null, null), 'not allowed');
    }
    check('refused saves changed nothing', (await doc(np)).state, { b: 1 });

    // the typo rule: save_job with no_rebuild writes the new value into built_from
    const sj = (who, rid, ver, set, chg) => as(who, 'select public.save_job($1, $2, $3, $4::jsonb, $5::jsonb) r',
      ['properties', rid, ver, JSON.stringify(set), JSON.stringify(chg)]);
    const pv = async x => (await db.query('select version from public.properties where id = $1', [x])).rows[0].version;
    await sj('matt', prop, await pv(prop), { core: { price: 2100000 } }, [{ field: 'price', old_value: 2250000, new_value: 2100000, no_rebuild: true }]);
    check('typo tick updates that fact in built_from only', canon((await doc(prop)).built_from.facts), canon({ price: 2100000, beds: 3 }));
    await sj('matt', prop, await pv(prop), { core: { beds: 4 } }, [{ field: 'beds', old_value: 3, new_value: 4 }]);
    check('a real change leaves built_from alone', (await doc(prop)).built_from.facts.beds, 3);
    await sj('matt', prop, await pv(prop), { core: { sqft: 900 } }, [{ field: 'sqft', new_value: 900, no_rebuild: true }]);
    check('a fact the sheet did not print adds nothing', Object.keys((await doc(prop)).built_from.facts).sort(), ['beds', 'price']);
    check('a draft with no built_from is untouched by the typo rule', (await doc(np)).built_from, null);
    const vTypo = (await doc(prop)).version;
    await sj('matt', prop, await pv(prop), { core: { price: 2000000 } }, [{ field: 'price', new_value: 2000000, no_rebuild: true }]);
    check("the typo rule does not move the sheet's version", (await doc(prop)).version, vTypo);
    await db.query(`update public.members set active = false where role = 'owner'`);
    check('an inactive owner may not save a piece', await spErr('matt', np, 'showsheet', (await doc(np)).version, { d: 1 }, null, null, null), 'not allowed');
    await db.query(`update public.members set active = true where role = 'owner'`);
  }

  /* ---------- 0010: a piece a pitch owns, save_piece_of, the typo rule on a pitch ---------- */
  if (UPTO >= '0010') {
    const spo = (who, table, oid, tool, ver, st, bf, out, arch) => as(who, 'select public.save_piece_of($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7::jsonb, $8::jsonb) r',
      [table, oid, tool, ver, JSON.stringify(st), bf == null ? null : JSON.stringify(bf), out == null ? null : JSON.stringify(out), arch == null ? null : JSON.stringify(arch)]);
    const spoErr = async (...a) => { try { await spo(...a); return null; } catch (e) { return e.message; } };
    const pdoc = async (pid, tool) => (await db.query('select * from public.documents where pitch_id = $1 and tool = $2', [pid, tool || 'seller'])).rows[0];
    const pitch = (await db.query(`insert into public.pitches (slug, label, market, core) values ('12-sample-ln-2026-10-01', '12 Sample Ln', 'NJ',
      '{"address":"12 Sample Ln","comps":[{"address":"14 Sample Ln"}]}') returning id`)).rows[0].id;

    const dc = (await db.query(`select column_name, is_nullable from information_schema.columns where table_name = 'documents' and column_name in ('property_id', 'pitch_id') order by 1`)).rows;
    check('documents: pitch_id added, property_id may be empty', dc, [{ column_name: 'pitch_id', is_nullable: 'YES' }, { column_name: 'property_id', is_nullable: 'YES' }]);
    // the old tools save with an upsert on (property_id, tool): it must still find its row
    const n0 = (await db.query('select count(*)::int n from public.documents where property_id = $1', [prop])).rows[0].n;
    await as('team', `insert into public.documents (property_id, tool, state) values ($1, 'showsheet', '{"upsert":1}')
                      on conflict (property_id, tool) do update set state = excluded.state`, [prop]);
    check("the old tools' upsert still updates its row", [(await db.query('select count(*)::int n from public.documents where property_id = $1', [prop])).rows[0].n,
      (await db.query(`select state from public.documents where property_id = $1 and tool = 'showsheet'`, [prop])).rows[0].state], [n0, { upsert: 1 }]);
    check('a row with no owner refused', await fails('matt', `insert into public.documents (tool) values ('seller')`), true);
    check('a row with two owners refused', await fails('matt', `insert into public.documents (property_id, pitch_id, tool) values ($1, $2, 'seller')`, [prop, pitch]), true);
    check('a pitch may own a piece directly (state only, as the old tools save)', await fails('team', `insert into public.documents (pitch_id, tool, state) values ($1, 'brochure', '{}')`, [pitch]), false);
    check('one piece per pitch and name', await fails('matt', `insert into public.documents (pitch_id, tool) values ($1, 'brochure')`, [pitch]), true);
    check('a listing and a pitch may each have a seller pitch', await fails('matt', `insert into public.documents (property_id, tool) values ($1, 'seller')`, [prop]), false);
    check('a pitch piece with no property saves (the touch rule skips it)', await fails('matt', `update public.documents set state = '{"t":2}' where pitch_id = $1 and tool = 'brochure'`, [pitch]), false);
    check('anon cannot run save_piece_of', await fails('anon', `select public.save_piece_of('pitches', $1, 'seller', null, '{}', null, null, null)`, [pitch]), true);

    const ins = (await spo('matt', 'pitches', pitch, 'seller', null, { s: 1 }, null, null, null)).rows[0].r;
    check('pitch piece inserted', [ins.state, ins.version, ins.pitch_id, ins.property_id], [{ s: 1 }, 1, pitch, null]);
    check('insert again is a conflict', await spoErr('matt', 'pitches', pitch, 'seller', null, { s: 2 }, null, null, null), 'conflict');
    check('stale version is a conflict', await spoErr('matt', 'pitches', pitch, 'seller', 9, { s: 2 }, null, null, null), 'conflict');
    const PBF = { v: 2, tool: 'seller', facts: { comps: [{ address: '14 Sample Ln' }], beds: 4 } };
    const POUT = { path: 'Seller Package - 12 Sample Ln - 2026-10-22.pdf', name: 'Seller Package - 12 Sample Ln - 2026-10-22.pdf', size: 10, via: 'helper' };
    check('pitch build without output refused', await spoErr('matt', 'pitches', pitch, 'seller', 1, { s: 2 }, PBF, null, null), 'bad build');
    const pb = (await spo('matt', 'pitches', pitch, 'seller', 1, { s: 2 }, PBF, POUT, null)).rows[0].r;
    check('pitch build recorded', [pb.version, pb.output.name, pb.outputs.length, pb.built_by], [2, POUT.name, 1, id.matt]);
    check('pitch build logs one change row on the pitch', (await db.query(`select field, new_value, note, property_id from public.changes where pitch_id = $1 and field like 'piece:%'`, [pitch])).rows,
      [{ field: 'piece:seller', new_value: POUT.name, note: 'Seller pitch made', property_id: null }]);
    const MOUT = { path: 'Map - 12 Sample Ln - 2026-10-22.png', name: 'Map - 12 Sample Ln - 2026-10-22.png', size: 5, via: 'helper' };
    await spo('matt', 'pitches', pitch, 'pitch-map', null, {}, { v: 2, tool: 'pitch-map', facts: {} }, MOUT, null);
    check('a map build logs "Map made"', (await db.query(`select note from public.changes where pitch_id = $1 and field = 'piece:pitch-map'`, [pitch])).rows, [{ note: 'Map made' }]);
    for (const who of ['teamrole', 'team', 'helper', 'stranger']) {
      check(who + ': save_piece_of not allowed', await spoErr(who, 'pitches', pitch, 'seller', pb.version, { x: 1 }, null, null, null), 'not allowed');
    }
    check('save_piece_of refuses another table', await spoErr('matt', 'dev_projects', pitch, 'seller', null, {}, null, null, null), 'bad table');
    // a listing's piece through the new function, and the old one still works
    const lb = (await spo('matt', 'properties', prop, 'brochure', null, { b: 1 }, null, null, null)).rows[0].r;
    check('save_piece_of on a listing', [lb.property_id, lb.pitch_id, lb.tool], [prop, null, 'brochure']);
    await spo('matt', 'properties', prop, 'brochure', lb.version, { b: 2 }, { v: 2, tool: 'brochure', facts: {} }, { name: 'B.pdf', via: 'helper' }, null);
    await spo('matt', 'properties', prop, 'postcard-sold', null, {}, { v: 2, tool: 'postcard-sold', facts: {} }, { name: 'P.pdf', via: 'helper' }, null);
    check('labels per piece', (await db.query(`select field, note from public.changes where property_id = $1 and field in ('piece:brochure', 'piece:postcard-sold') order by field`, [prop])).rows,
      [{ field: 'piece:brochure', note: 'Brochure made' }, { field: 'piece:postcard-sold', note: 'Just Sold postcard made' }]);
    const vOld = (await db.query(`select version from public.documents where property_id = $1 and tool = 'showsheet'`, [prop])).rows[0].version;
    check('save_piece still works for a listing', (await as('matt', `select public.save_piece($1, 'showsheet', $2, '{"old":1}', null, null, null) r`, [prop, vOld])).rows[0].r.state, { old: 1 });

    // the typo rule on a pitch: its pieces take the new value
    const pver = async () => (await db.query('select version from public.pitches where id = $1', [pitch])).rows[0].version;
    await as('matt', 'select public.save_job($1, $2, $3, $4::jsonb, $5::jsonb)', ['pitches', pitch, await pver(), JSON.stringify({ core: { address: '12 Sample Ln', beds: 5 } }),
      JSON.stringify([{ field: 'beds', old_value: 4, new_value: 5, no_rebuild: true }])]);
    check('typo tick on a pitch updates its piece', (await pdoc(pitch)).built_from.facts.beds, 5);
    await as('matt', 'select public.save_job($1, $2, $3, $4::jsonb, $5::jsonb)', ['pitches', pitch, await pver(), JSON.stringify({ core: { address: '12 Sample Ln', beds: 6 } }),
      JSON.stringify([{ field: 'beds', old_value: 5, new_value: 6 }])]);
    check('a real change on a pitch leaves it', (await pdoc(pitch)).built_from.facts.beds, 5);
    check('the record columns stay the owner\'s on a pitch piece', await fails('team', `update public.documents set built_from = '{}' where pitch_id = $1 and tool = 'seller'`, [pitch]), true);
    // a pitch that goes away takes its pieces with it (nothing else points at them)
    const gone = (await db.query(`insert into public.pitches (slug, label) values ('gone-pitch', 'Gone') returning id`)).rows[0].id;
    await db.query(`insert into public.documents (pitch_id, tool) values ($1, 'seller')`, [gone]);
    await db.query('delete from public.pitches where id = $1', [gone]);
    check('a deleted pitch takes its pieces', (await db.query('select count(*)::int n from public.documents where pitch_id = $1', [gone])).rows[0].n, 0);
  }

  /* ---------- 0011: who claims and fixes an error ---------- */
  if (UPTO >= '0011') {
    const pid = (await db.query('select id from public.properties order by slug limit 1')).rows[0].id;
    const ins = `insert into public.match_claims (owner_table, owner_id, key, claimed_at, claimed_name) values ('properties', $1, 'M7', now(), 'Someone else') returning claimed_name, claimed_by`;
    const mine = (await as('matt', ins, [pid])).rows[0];
    check('matt claims an error: his name, whatever the page sent', [mine.claimed_name, mine.claimed_by], ['Matt Bloomfield', id.matt]);
    check('the shared team account cannot claim', await fails('team', `insert into public.match_claims (owner_table, owner_id, key, claimed_at) values ('properties', $1, 'M8', now())`, [pid]), true);
    check('the team reads the claims', (await as('team', 'select count(*)::int n from public.match_claims')).rows[0].n, 1);
    check('the shared account cannot mark it fixed', (await as('team', `update public.match_claims set fixed_at = now() where key = 'M7' returning id`)).rows.length, 0);
    const fx = (await as('matt', `update public.match_claims set fixed_at = now(), fixed_values = '{"a":1}' where key = 'M7' returning fixed_name, fixed_values`)).rows[0];
    check('matt marks it fixed', [fx.fixed_name, fx.fixed_values], ['Matt Bloomfield', { a: 1 }]);
    const un = (await as('matt', `update public.match_claims set fixed_at = null where key = 'M7' returning fixed_name, fixed_values`)).rows[0];
    check('undo clears who fixed it', [un.fixed_name, un.fixed_values], [null, null]);
    await db.query(`update public.members set role = 'marketing' where role = 'shared'`);
    check('a marketing member can claim', await fails('team', `insert into public.match_claims (owner_table, owner_id, key, claimed_at) values ('properties', $1, 'M9', now())`, [pid]), false);
    await db.query(`update public.members set role = 'shared' where role = 'marketing'`);
    check('anon reads nothing', (await as('anon', 'select * from public.match_claims')).rows.length, 0);
  }

  /* ---------- 0012: only Matt, an admin or the helper links a Drive folder; posts in the cache ---------- */
  if (UPTO >= '0012') {
    const fp = (await db.query(`insert into public.properties (slug, label, drive_folder) values ('12-folder-st', '12 Folder St', 'GVC/NYC/12 Folder St') returning id`)).rows[0].id;
    check('0012: SQL with no sign-in still sets a folder', (await db.query('select drive_folder from public.properties where id = $1', [fp])).rows[0].drive_folder, 'GVC/NYC/12 Folder St');
    const folderErr = async (who, sql, params) => { try { await as(who, sql, params); return null; } catch (e) { return e.message; } };
    check('0012: the shared team account can\'t repoint a job\'s folder', await folderErr('team', `update public.properties set drive_folder = 'GVC/Other' where id = $1`, [fp]), (UPTO >= '0013' ? 'Only Marketing can link a Drive Folder.' : 'Only Matt can link a Drive folder.'));
    check('0012: a plain team member can\'t either', await folderErr('teamrole', `update public.properties set drive_folder = 'GVC/Other' where id = $1`, [fp]), (UPTO >= '0013' ? 'Only Marketing can link a Drive Folder.' : 'Only Matt can link a Drive folder.'));
    check('0012: nor clear it', await folderErr('team', `update public.properties set drive_folder = null where id = $1`, [fp]), (UPTO >= '0013' ? 'Only Marketing can link a Drive Folder.' : 'Only Matt can link a Drive folder.'));
    check('0012: nor make a job with one', await folderErr('team', `insert into public.properties (slug, label, drive_folder) values ('13-folder-st', '13 Folder St', 'GVC/Other')`), (UPTO >= '0013' ? 'Only Marketing can link a Drive Folder.' : 'Only Matt can link a Drive folder.'));
    check('0012: nor on a pitch or a development', [
      await folderErr('team', `insert into public.pitches (slug, label, drive_folder) values ('p-12', 'P 12', 'GVC/Other')`),
      await folderErr('team', `insert into public.dev_projects (slug, label, drive_folder) values ('d-12', 'D 12', 'GVC/Other')`)],
      [(UPTO >= '0013' ? 'Only Marketing can link a Drive Folder.' : 'Only Matt can link a Drive folder.'), (UPTO >= '0013' ? 'Only Marketing can link a Drive Folder.' : 'Only Matt can link a Drive folder.')]);
    check('0012: the team still saves the rest of the row', await folderErr('team', `update public.properties set folder_state = 'broken' where id = $1`, [fp]), null);
    check('0012: Matt links it', await folderErr('matt', `update public.properties set drive_folder = 'GVC/NYC/12 Folder St B', folder_state = 'linked' where id = $1`, [fp]), null);
    check('0012: the helper links it (scan)', await folderErr('helper', `update public.properties set drive_folder = 'GVC/NYC/12 Folder St' where id = $1`, [fp]), null);
    check('0012: the helper makes a pitch with a folder', await folderErr('helper', `insert into public.pitches (slug, label, drive_folder) values ('p-12h', 'P 12h', 'GVC/Pitches/P 12h')`), null);
    await db.query(`update public.members set role = 'admin' where role = 'team' and name = 'Team Member'`);
    check('0012: an admin links it', await folderErr('teamrole', `update public.properties set drive_folder = 'GVC/NYC/12 Folder St C' where id = $1`, [fp]), null);
    await db.query(`update public.members set role = 'team' where role = 'admin' and name = 'Team Member'`);
    if (UPTO >= '0013') {
      await db.query(`update public.members set role = 'marketing' where role = 'team' and name = 'Team Member'`);
      check('0013: a marketing member links it', await folderErr('teamrole', `update public.properties set drive_folder = 'GVC/NYC/12 Folder St D' where id = $1`, [fp]), null);
      await db.query(`update public.members set role = 'team' where role = 'marketing' and name = 'Team Member'`);
    }
    if (UPTO >= '0014') {
      const LOCK = "Only Marketing can change a listing's details.";
      // from 0020 everyone edits the facts (overhaul 4b): the lock keeps out only a non-member
      const L14 = UPTO >= '0020' ? null : LOCK;
      check(UPTO >= '0020' ? '0020: a plain team member edits the facts' : "0014: a plain team member can't change a job's facts", [
        await folderErr('teamrole', `update public.properties set core = '{"price": 1}' where id = $1`, [fp]),
        await folderErr('teamrole', `update public.properties set label = 'Elsewhere' where id = $1`, [fp]),
        await folderErr('teamrole', `update public.properties set asana_gid = 'x1' where id = $1`, [fp]),
        await folderErr('teamrole', `insert into public.properties (slug, label) values ('14-facts-st', '14 Facts St')`),
        await folderErr('teamrole', `insert into public.pitches (slug, label) values ('p-14', 'P 14')`)], [L14, L14, L14, L14, L14]);
      check('0014: a plain team member still saves the rest of the row', await folderErr('teamrole', `update public.properties set folder_state = 'linked' where id = $1`, [fp]), null);
      check('0014: the shared sign-in still saves facts (standalone tools)', await folderErr('team', `update public.properties set core = '{"price": 2}', label = '12 Folder St' where id = $1`, [fp]), null);
      check('0014: Matt and the helper still save facts', [
        await folderErr('matt', `update public.properties set core = '{"price": 3}' where id = $1`, [fp]),
        await folderErr('helper', `update public.properties set core = '{"price": 4}' where id = $1`, [fp])], [null, null]);
      await db.query(`update public.members set role = 'marketing' where role = 'team' and name = 'Team Member'`);
      check('0014: a marketing member saves facts', await folderErr('teamrole', `update public.properties set core = '{"price": 5}' where id = $1`, [fp]), null);
      await db.query(`update public.members set role = 'team' where role = 'marketing' and name = 'Team Member'`);
    }
    check('0012: a post goes in the cache', await fails('helper', `insert into public.asana_tasks (gid, project_gid, kind, property_id) values ('post1', 'social', 'post', $1)`, [fp]), false);
    check('0012: a made-up kind still refused', await fails('helper', `insert into public.asana_tasks (gid, project_gid, kind) values ('post2', 'social', 'tweet')`), true);
  }

  /* ---------- 0015: a development's schedule (everyone) and budget (owner, admin, helper) ---------- */
  if (UPTO >= '0015') {
    const dev = (await db.query(`insert into public.dev_projects (slug, label) values ('15-budget-st', '15 Budget St') returning id`)).rows[0].id;
    const sheet = '1_abcdefghijklmnopqrstuvwxyz0123';
    check('0015: the helper writes a schedule', await fails('helper', `update public.dev_projects set schedule = '{"tasks":[]}' where id = $1`, [dev]), false);
    check('0015: Matt links a budget sheet', await fails('matt', 'insert into public.dev_budgets (dev_project_id, sheet_id) values ($1, $2)', [dev, sheet]), false);
    check('0015: not a sheet id', await fails('matt', `update public.dev_budgets set sheet_id = 'https://example.com' where dev_project_id = $1`, [dev]), true);
    check('0015: the helper stores the budget', (await as('helper', `update public.dev_budgets set budget = '{"lines":[]}', synced_at = now() where dev_project_id = $1 returning version`, [dev])).rows[0].version, 2);
    check('0016: the shared team account reads the budget (0015: none)', (await as('team', 'select count(*)::int n from public.dev_budgets')).rows[0].n, UPTO >= '0016' ? 1 : 0);
    check('0016: but never writes it', (await as('team', `update public.dev_budgets set error = 'x' returning 1`)).rows.length, 0);
    check('0015: a plain team member sees none', (await as('teamrole', 'select count(*)::int n from public.dev_budgets')).rows[0].n, 0);
    check('0015: nor writes one', (await as('teamrole', `update public.dev_budgets set error = 'x' returning 1`)).rows.length, 0);
    await db.query(`update public.members set role = 'admin' where role = 'team' and name = 'Team Member'`);
    check('0015: an admin sees it', (await as('teamrole', 'select count(*)::int n from public.dev_budgets')).rows[0].n, 1);
    await db.query(`update public.members set role = 'team' where role = 'admin' and name = 'Team Member'`);
    check('0015: the helper logs a budget run', await fails('helper', `insert into public.sync_runs (kind) values ('budget')`), false);
    check('0015: anon reads no budget', (await as('anon', 'select * from public.dev_budgets')).rows.length, 0);
  }

  /* ---------- 0017: piece requests, worked by the helper, recorded by save_piece_build ---------- */
  if (UPTO >= '0017') {
    const pr = (await db.query(`insert into public.properties (slug, label, core) values ('17-piece-st', '17 Piece St', '{"address":"17 Piece St"}') returning id`)).rows[0].id;
    const ask = (who, tool, extra) => as(who, `insert into public.piece_requests (property_id, tool` + (extra ? ', status, message' : '') + `) values ($1, $2` + (extra ? `, 'done', 'x'` : '') + `) returning *`, [pr, tool]);
    const askErr = async (...a) => { try { await ask(...a); return null; } catch (e) { return e.message; } };
    // from 0019 only marketing and admins ask; the team account did in 0017
    const r1 = (await ask(UPTO >= '0019' ? 'matt' : 'team', 'showsheet', true)).rows[0];
    check('0017: an ask is waiting, in the name of whoever asked, whatever it sent', [r1.status, r1.message, r1.asked_by], ['waiting', null, UPTO >= '0019' ? id.matt : id.team]);
    if (UPTO >= '0019') check('0019: the team account may not ask', !!(await askErr('team', 'signage')), true);
    check('0017: asking again for the same piece joins the open one (refused)', !!(await askErr('matt', 'showsheet')), true);
    check('0017: another piece may be asked at once', await askErr('matt', 'brochure'), null);
    check('0017: a plain team member may not ask', !!(await askErr('teamrole', 'signage')), true);
    check('0017: the helper may not ask', !!(await askErr('helper', 'signage')), true);
    check('0017: a stranger may not ask', !!(await askErr('stranger', 'signage')), true);
    check('0017: the map is not a piece the helper makes', !!(await askErr('matt', 'pitch-map')), true);
    check('0017: the team reads the asks', (await as('team', 'select count(*)::int n from public.piece_requests')).rows[0].n, 2);
    check('0017: the team cannot mark one done', (await as('team', `update public.piece_requests set status = 'done' returning id`)).rows.length, 0);
    check('0017: nor delete a waiting one', (await as('matt', `delete from public.piece_requests where status = 'waiting' returning id`)).rows.length, 0);
    const claim = (await as('helper', `update public.piece_requests set status = 'working', started_at = now() where id = $1 and status = 'waiting' returning status`, [r1.id])).rows;
    check('0017: the helper claims it', claim, [{ status: 'working' }]);
    const spb = (who, req, ver, st, bf, out, arch) => as(who, 'select public.save_piece_build($1, $2, $3::jsonb, $4::jsonb, $5::jsonb, $6::jsonb) r',
      [req, ver, JSON.stringify(st), bf == null ? null : JSON.stringify(bf), out == null ? null : JSON.stringify(out), arch == null ? null : JSON.stringify(arch)]);
    const spbErr = async (...a) => { try { await spb(...a); return null; } catch (e) { return e.message; } };
    const OUT = { path: 'Marketing/Showsheet/Showsheet - 17 Piece St - 2026-10-29.pdf', name: 'Showsheet - 17 Piece St - 2026-10-29.pdf', url: 'https://drive.google.com/file/d/X/view', paper: 'a5', madeAt: '2026-10-29T12:00:00.000Z', via: 'helper' };
    const BF = { v: 2, tool: 'showsheet', facts: { price: 1 }, via: 'helper' };
    check('0017: Matt cannot record a helper build', await spbErr('matt', r1.id, null, {}, BF, OUT, null), 'not allowed');
    check('0017: a build needs its output', await spbErr('helper', r1.id, null, {}, BF, null, null), 'bad build');
    const brochureReq = (await db.query(`select id from public.piece_requests where tool = 'brochure' and property_id = $1`, [pr])).rows[0].id;
    check('0017: only a request being worked can be recorded', await spbErr('helper', brochureReq, null, {}, BF, OUT, null), 'no such request');
    const d1 = (await spb('helper', r1.id, null, { s: 1 }, BF, OUT, null)).rows[0].r;
    check('0017: the helper records the build on the right piece', [d1.property_id, d1.tool, d1.version, d1.output.name, d1.built_by, d1.outputs.length],
      [pr, 'showsheet', 1, OUT.name, id.helper, 1]);
    const done = (await db.query('select status, result, finished_at is not null f from public.piece_requests where id = $1', [r1.id])).rows[0];
    check('0017: the request is done, with the file', [done.status, done.result.name, done.result.url, done.f], ['done', OUT.name, OUT.url, true]);
    check('0017: the change log says the helper made it, asked by the team', (await db.query(`select note, source, asked_by from public.changes where property_id = $1 and field = 'piece:showsheet'`, [pr])).rows,
      [{ note: 'Showsheet made', source: 'Helper', asked_by: UPTO >= '0019' ? 'Matt Bloomfield' : 'Team (shared)' }]);
    // a rebuild: the old file's archive move is kept on its entry, the version check holds
    const r2 = (await ask(UPTO >= '0019' ? 'matt' : 'team', 'showsheet')).rows[0];
    await as('helper', `update public.piece_requests set status = 'working' where id = $1`, [r2.id]);
    check('0017: a stale version is a conflict', await spbErr('helper', r2.id, 9, { s: 2 }, BF, OUT, null), 'conflict');
    const d2 = (await spb('helper', r2.id, 1, { s: 2 }, BF, Object.assign({}, OUT, { name: 'B.pdf' }), { to: 'Marketing/Showsheet/Archive/x.pdf' })).rows[0].r;
    check('0017: the rebuild is recorded, the older file\'s move kept', [d2.version, d2.outputs.length, d2.outputs[1].archived.to], [2, 2, 'Marketing/Showsheet/Archive/x.pdf']);
    check('0017: the helper fails one with a reason', (await as('helper', `update public.piece_requests set status = 'failed', message = 'No photos' where id = $1 returning status`, [brochureReq])).rows, [{ status: 'failed' }]);
    check('0017: the helper clears finished asks', (await as('helper', `delete from public.piece_requests where property_id = $1 and status in ('done', 'failed') returning id`, [pr])).rows.length, 3);
    check('0017: the record columns are still not the team\'s', await fails('team', `update public.documents set built_from = '{}' where property_id = $1 and tool = 'showsheet'`, [pr]), true);
    check('0017: nor the helper\'s outside save_piece_build', await fails('helper', `update public.documents set built_from = '{}' where property_id = $1 and tool = 'showsheet'`, [pr]), true);
    check('0017: anon reads no asks', (await as('anon', 'select * from public.piece_requests')).rows.length, 0);
    check('0017: the change log still refuses a made-up source', await fails('matt', `insert into public.changes (property_id, field, source) values ($1, 'x', 'Robot')`, [pr]), true);
  }

  /* ---------- 0020: everyone signs in as themselves, with Google on the team domain ---------- */
  if (UPTO >= '0020') {
    const user = async (email, provider) => {
      const u = (await db.query('insert into auth.users (email) values ($1) returning id', [email])).rows[0].id;
      if (provider) await db.query('insert into auth.identities (user_id, provider, email) values ($1, $2, $3)', [u, provider, email]);
      return u;
    };
    id.karl = await user('karl@gvcrealestateteam.com', 'google');
    id.fake = await user('james@gvcrealestateteam.com', 'email');            // a password sign-up with someone's email
    id.stranger = await user('someone@gmail.com', 'google');
    check('0020: a Google sign-in on the invite list becomes that person', (await as('karl', 'select public.claim_member() r')).rows[0].r, { role: 'ops' });
    check("0020: with the invite's name, role and market", (await db.query('select name, role, market, email from public.members where user_id = $1', [id.karl])).rows[0],
      { name: 'Karl Brisard', role: 'ops', market: 'FL', email: 'karl@gvcrealestateteam.com' });
    check('0020: claiming again changes nothing', (await as('karl', 'select public.claim_member() r')).rows[0].r, { role: 'ops' });
    check("0020: a password account with a teammate's email claims nothing", [(await as('fake', 'select public.claim_member() r')).rows[0].r,
      (await db.query('select count(*)::int n from public.members where user_id = $1', [id.fake])).rows[0].n], [null, 0]);
    check('0020: a Google account not on the list claims nothing', (await as('stranger', 'select public.claim_member() r')).rows[0].r, null);
    check('0020: an ops manager reads the jobs and edits facts', [(await as('karl', 'select count(*)::int n from public.properties')).rows[0].n > 0,
      (await as('karl', 'select public.may_edit_facts() r')).rows[0].r, (await as('karl', 'select public.may_read_budgets() r')).rows[0].r], [true, true, true]);
    check('0020: only Matt reads the invite list', [(await as('karl', 'select count(*)::int n from public.invites')).rows[0].n,
      (await as('matt', 'select count(*)::int n from public.invites')).rows[0].n > 10], [0, true]);
    check('0020: an ops manager may not make pieces', (await as('karl', 'select public.may_ask_piece() r')).rows[0].r, false);
  }

  /* ---------- 0021: the team edits the facts, and each edit is queued for Asana ---------- */
  if (UPTO >= '0021') {
    const ap = (await db.query(`insert into public.properties (slug, label, asana_gid, core) values ('21-asana-st', '21 Asana St', 'task21', '{"price": 100}') returning id, version`)).rows[0];
    const save = (who, set, changes, v) => as(who, 'select public.save_job($1, $2, $3, $4, $5) r', ['properties', ap.id, v, JSON.stringify(set), JSON.stringify(changes)]);
    const r1 = (await save('karl', { core: { price: 200 } }, [{ field: 'price', old_value: 100, new_value: 200 }], ap.version)).rows[0].r;
    check('0021: an ops manager saves a fact', r1.core.price, 200);
    const q = (await db.query('select task_gid, field, asana_field, value, asked_by, status from public.asana_writes where property_id = $1', [ap.id])).rows;
    check('0021: the edit waits for Asana, in their name', q, [{ task_gid: 'task21', field: 'price', asana_field: '💵 Current Price', value: 200, asked_by: 'Karl Brisard', status: 'waiting' }]);
    await save('karl', { core: { price: 250 } }, [{ field: 'price', old_value: 200, new_value: 250 }], r1.version);
    check('0021: a newer edit replaces the one still waiting', (await db.query('select value from public.asana_writes where property_id = $1', [ap.id])).rows, [{ value: 250 }]);
    check('0021: the team may not change the stage', await fails('karl', 'select public.save_job($1, $2, $3, $4, $5)', ['properties', ap.id, r1.version + 1, '{"stage":"Live"}', '[]']), true);
    check('0021: the shared sign-in still only adds notes', await fails('team', 'select public.save_job($1, $2, $3, $4, $5)', ['properties', ap.id, r1.version + 1, '{"core":{"price":1}}', '[]']), true);
    await db.query(`insert into public.changes (property_id, field, new_value, source) values ($1, 'sqft', '900', 'Asana')`, [ap.id]);
    await db.query(`insert into public.changes (property_id, field, new_value, source) values ($1, 'beds', '3', 'Matt')`, [ap.id]);
    check('0021: what Asana said, and facts Asana has no field for, are not queued', (await db.query('select field from public.asana_writes where property_id = $1', [ap.id])).rows.map(r => r.field), ['price']);
    check('0021: a page cannot add a write itself', await fails('matt', `insert into public.asana_writes (property_id, task_gid, field, asana_field) values ($1, 'x', 'price', 'p')`, [ap.id]), true);
    check('0021: the helper marks it done; nobody else can', [await fails('karl', `update public.asana_writes set status = 'done'`),
      (await as('helper', `update public.asana_writes set status = 'done', done_at = now() where property_id = $1 returning status`, [ap.id])).rows.length], [false, 1]);
    check('0021: …and the team reads it', (await as('karl', 'select status from public.asana_writes where property_id = $1', [ap.id])).rows, [{ status: 'done' }]);
  }

  /* ---------- 0025: places and buildings; the helper writes them, members read them ---------- */
  if (UPTO >= '0025') {
    const bid = (await as('helper', `insert into public.buildings (key, label, market) values ('NYC|1050 fifth', '1050 Fifth Avenue', 'NYC') returning id`)).rows[0].id;
    const plId = (await as('helper', `insert into public.places (slug, key, address, town, label, market, building_id) values ('1050-fifth-avenue-10c', 'NYC|1050 fifth|10C', '1050 Fifth Avenue', null, '1050 Fifth Avenue, 10C', 'NYC', $1) returning id`, [bid])).rows[0].id;
    check('0025: a place has a building', (await db.query('select building_id from public.places where id = $1', [plId])).rows[0].building_id, bid);
    check('0025: a building key is unique', await fails('helper', `insert into public.buildings (key) values ('NYC|1050 fifth')`), true);
    check('0025: a place slug is unique', await fails('helper', `insert into public.places (slug, key, address) values ('1050-fifth-avenue-10c', 'k', 'a')`), true);
    check('0025: a place needs an address', await fails('helper', `insert into public.places (slug, key) values ('no-address', 'k')`), true);
    check('0025: the Pitch stage is allowed', await fails('matt', `update public.properties set stage = 'Pitch' where id = $1`, [liveId]), false);
    check('0025: an unknown stage is still refused', await fails('matt', `update public.properties set stage = 'Lead' where id = $1`, [liveId]), true);
    await db.query(`update public.properties set stage = 'Live' where id = $1`, [liveId]);
    check('0025: a deal defaults to our side', (await db.query('select side from public.properties where id = $1', [liveId])).rows[0].side, 'list');
    check('0025: a side is list or buy', [await fails('matt', `update public.properties set side = 'buy' where id = $1`, [liveId]), await fails('matt', `update public.properties set side = 'both' where id = $1`, [liveId])], [false, true]);
    await db.query(`update public.properties set side = 'list' where id = $1`, [liveId]);
    check('0025: a deal links to its place', await fails('matt', `update public.properties set place_id = $1 where id = $2`, [plId, liveId]), false);
    for (const t of ['places', 'buildings']) {
      check('0025: ' + t + ' are read by Matt, the helper and the shared login', [await as('matt', 'select count(*)::int n from public.' + t), await as('helper', 'select count(*)::int n from public.' + t),
        await as('team', 'select count(*)::int n from public.' + t)].map(r => r.rows[0].n), [1, 1, 1]);
      check('0025: ' + t + ' are hidden from a stranger and anon', [(await as('stranger', 'select count(*)::int n from public.' + t)).rows[0].n, (await as('anon', 'select count(*)::int n from public.' + t)).rows[0].n], [0, 0]);
    }
    const w = async (who, sql) => { try { return (await as(who, sql)).affectedRows || 0; } catch (e) { return 'refused'; } };
    check("0025: the shared login can't write places", [await w('team', `insert into public.places (slug, key, address) values ('x', 'k', 'a')`),
      await w('team', `update public.places set label = 'x'`), await w('team', 'delete from public.places')], ['refused', 0, 0]);
    check("0025: the shared login can't write buildings", [await w('team', `insert into public.buildings (key) values ('x')`),
      await w('team', `update public.buildings set label = 'x'`), await w('team', 'delete from public.buildings')], ['refused', 0, 0]);
    check("0025: a stranger can't write places", await w('stranger', `insert into public.places (slug, key, address) values ('x', 'k', 'a')`), 'refused');
    check('0025: the owner and the helper change a place', [await w('matt', `update public.places set label = 'Matt' where id = '${plId}'`), await w('helper', `update public.places set label = 'Helper' where id = '${plId}'`)], [1, 1]);
    check('0025: a place can sit in a development', await w('helper', `update public.places set dev_project_id = (select id from public.dev_projects limit 1) where id = '${plId}'`), 1);
  }

  /* ---------- 0026: the one-minute sync: events runs and the check's state ---------- */
  if (UPTO >= '0026') {
    check("0026: 'events' accepted by sync_runs", await fails('helper', `insert into public.sync_runs (kind) values ('events')`), false);
    check('0026: an unknown run kind is still refused', await fails('helper', `insert into public.sync_runs (kind) values ('social')`), true);
    check('0026: the helper writes the check', await fails('helper', `insert into public.sync_state (kind, checked_at, ok, detail) values ('asana-events', now(), true, '3 tasks changed')`), false);
    check('0026: the helper updates it', (await as('helper', `update public.sync_state set ok = false, detail = 'x' where kind = 'asana-events'`)).affectedRows, 1);
    check('0026: checked_at and ok are needed', [await fails('helper', `insert into public.sync_state (kind, ok) values ('a', true)`), await fails('helper', `insert into public.sync_state (kind, checked_at) values ('b', now())`)], [true, true]);
    check('0026: Matt and the shared login read it', [(await as('matt', 'select count(*)::int n from public.sync_state')).rows[0].n, (await as('team', 'select count(*)::int n from public.sync_state')).rows[0].n], [1, 1]);
    check('0026: a stranger and anon read nothing', [(await as('stranger', 'select count(*)::int n from public.sync_state')).rows[0].n, (await as('anon', 'select count(*)::int n from public.sync_state')).rows[0].n], [0, 0]);
    const w2 = async (who, sql) => { try { return (await as(who, sql)).affectedRows || 0; } catch (e) { return 'refused'; } };
    check("0026: the shared login can't write sync_state", [await fails('team', `insert into public.sync_state (kind, checked_at, ok) values ('t', now(), true)`),
      await w2('team', `update public.sync_state set ok = true`), await w2('team', 'delete from public.sync_state')], [true, 0, 0]);
    check("0026: a stranger can't write sync_state", await fails('stranger', `insert into public.sync_state (kind, checked_at, ok) values ('s', now(), true)`), true);
  }

  /* ---------- 0027: the backfill's stored paths, through the helper's own function ---------- */
  if (UPTO >= '0027') {
    const bp = (await db.query(`insert into public.properties (slug, label) values ('27-path-st', '27 Path St') returning id`)).rows[0].id;
    await db.query(`insert into public.documents (property_id, tool, state, output, outputs, built_from) values ($1, 'showsheet', '{"photos":[{"path":"Photos/Edited/a.jpg"}]}',
      '{"path":"Marketing/Showsheet/s.pdf"}', '[{"path":"Marketing/Showsheet/s.pdf"}]', '{"photos":["Photos/Edited/a.jpg"]}')`, [bp]);
    const bsd = (who, pid, tool, out, outs, bf, st) => as(who, 'select public.backfill_set_document($1, $2, $3::jsonb, $4::jsonb, $5::jsonb, $6::jsonb) r',
      [pid, tool, out == null ? null : JSON.stringify(out), outs == null ? null : JSON.stringify(outs), bf == null ? null : JSON.stringify(bf), st == null ? null : JSON.stringify(st)]);
    const bsdErr = async (...a) => { try { await bsd(...a); return null; } catch (e) { return e.message; } };
    const v0 = (await db.query(`select version from public.documents where property_id = $1 and tool = 'showsheet'`, [bp])).rows[0].version;
    const r = (await bsd('helper', bp, 'showsheet', { path: 'Showsheet/s.pdf' }, [{ path: 'Showsheet/s.pdf' }], { photos: ['Photos/2 Edits/a.jpg'] }, null)).rows[0].r;
    check('0027: the helper changes the stored paths', [r.output.path, r.outputs[0].path, r.built_from.photos[0], r.state.photos[0].path],
      ['Showsheet/s.pdf', 'Showsheet/s.pdf', 'Photos/2 Edits/a.jpg', 'Photos/Edited/a.jpg']);
    check('0027: a null leaves its column, and no state change keeps the version', r.version, v0);
    const r2 = (await bsd('helper', bp, 'showsheet', null, null, null, { photos: [{ path: 'Photos/2 Edits/a.jpg' }] })).rows[0].r;
    check('0027: a state change bumps the version', [r2.state.photos[0].path, r2.version, r2.output.path], ['Photos/2 Edits/a.jpg', v0 + 1, 'Showsheet/s.pdf']);
    check('0027: a team member is not allowed', await bsdErr('teamrole', bp, 'showsheet', { path: 'x' }, null, null, null), 'not allowed');
    check('0027: nor Matt, nor a stranger', [await bsdErr('matt', bp, 'showsheet', { path: 'x' }, null, null, null), await bsdErr('stranger', bp, 'showsheet', { path: 'x' }, null, null, null)], ['not allowed', 'not allowed']);
    check('0027: no row is no such piece', await bsdErr('helper', bp, 'brochure', { path: 'x' }, null, null, null), 'no such piece');
    check('0027: a plain update of output by the helper is still refused', await fails('helper', `update public.documents set output = '{"path":"y"}' where property_id = $1 and tool = 'showsheet'`, [bp]), true);
    check('0027: the flag is off again after the call', (await db.query(`select coalesce(current_setting('gvc.piece_build', true), '') v`)).rows[0].v !== 'on', true);
    check('0027: anon may not call it', await fails('anon', `select public.backfill_set_document(null, 'showsheet', null, null, null, null)`), true);
  }

  /* ---------- the switch: the shared account stops ---------- */
  await db.query(`update public.members set active = false where role = 'shared'`);
  check('shared account switched off', (await as('team', 'select count(*)::int n from public.properties')).rows[0].n, 0);
  check('matt unaffected', (await as('matt', 'select count(*)::int n from public.properties')).rows[0].n, UPTO >= '0027' ? 11 : UPTO >= '0021' ? 10 : UPTO >= '0020' ? 9 : UPTO >= '0017' ? 8 : UPTO >= '0012' ? 7 : UPTO >= '0009' ? 6 : UPTO >= '0007' ? 5 : 3);

  /* ---------- run before the accounts exist: refuse rather than lock everyone out ---------- */
  if (fresh.length) {
    const db2 = new PGlite();
    await db2.exec(STUBS);
    for (const f of old) await db2.exec(fs.readFileSync(path.join(DIR, f), 'utf8'));
    let err = null;
    try { await db2.exec(fs.readFileSync(path.join(DIR, fresh[0]), 'utf8')); } catch (e) { err = e.message; }
    check('0004 refuses when no account is a member yet', /create the accounts first/i.test(err || ''), true);
    check('nothing changed: old rules still open to the team', (await db2.query(`select count(*)::int n from pg_policies where policyname = 'team reads properties'`)).rows[0].n, 1);
  }

  if (failures.length) {
    console.log(pass + ' passed, ' + failures.length + ' failed\n');
    failures.forEach(f => console.log('  FAIL ' + f));
    process.exit(1);
  }
  console.log(pass + ' passed (migrations ' + old.concat(fresh).map(f => f.slice(0, 4)).join(', ') + ')');
})().catch(e => { console.log('  FAIL ' + (e.stack || e)); process.exit(1); });
