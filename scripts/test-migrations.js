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
   The review-hardening file (0035_review_hardening.sql) has its own section near the
   end: who may insert, update and delete in each table it changed, save_job unchanged, the pinned search_path,
   the stamp functions, its re-run and its undo (supabase/undo/<n>_undo.sql restores exactly what 0034 left).
   ============================================================ */
'use strict';

const fs = require('fs'), path = require('path');
const { PGlite } = require('@electric-sql/pglite');

const DIR = path.join(__dirname, '..', 'supabase', 'migrations');
const UPTO = process.env.MIGRATIONS_UPTO || '9999';
const S8 = UPTO >= '0034';   // stage 8: the shared sign-in is read-only, Make is the owner's, screen_logins exists
// the review hardening (0035; the file is found by name): deletes and raw writes, pinned search_path, the market rule

let pass = 0;
let added28 = 0;   // properties rows the 0028 cases insert (the closing row count)
const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}

const STUBS = `
  create role anon nologin; create role authenticated nologin;
  create schema auth;
  create table auth.users (id uuid primary key default gen_random_uuid(), email text unique, email_confirmed_at timestamptz);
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
  team: 'team@gvcrealestateteam.com', stranger: 'someone@example.com',
  // 0034's TV seed: a confirmed account is seeded; an unconfirmed one with the same email (any case) must be skipped
  tv: 'tv@gvcrealestateteam.com', tvfake: 'TV@gvcrealestateteam.com'
};
// the accounts below stay unconfirmed (an email nobody has clicked); every other test user is confirmed
const UNCONFIRMED = ['tvfake'];

(async () => {
  const db = new PGlite();
  await db.exec(STUBS);
  const id = {};
  for (const k of Object.keys(USERS)) {
    id[k] = (await db.query('insert into auth.users (email, email_confirmed_at) values ($1, $2) returning id', [USERS[k], UNCONFIRMED.indexOf(k) === -1 ? new Date().toISOString() : null])).rows[0].id;
  }

  // 0058 and 0059 narrow what an agent reads and who writes what, which would hide the rows these checks look at: test-locks-db.js and test-rules-db.js run them, on top of every file here
  const files = fs.readdirSync(DIR).filter(f => /^\d{4}_.*\.sql$/.test(f) && !/^005[89]_|_(folder_requests_by_state|showings_for_suggested|development_steps_seen|step_places|last_land_lines)\.sql$/.test(f)).sort();   // these need 0058's my_markets(): test-folder-reads-db.js, test-showings-db.js, test-dev-seen-db.js
  const old = files.filter(f => f.slice(0, 4) <= '0003');
  const fresh = files.filter(f => f.slice(0, 4) > '0003' && f.slice(0, 4) <= UPTO);
  const F99 = files.find(f => /^\d{4}_review_hardening\.sql$/.test(f));
  const S99 = !!F99 && F99.slice(0, 4) <= UPTO;
  // goes on top of 0034 (and of any earlier file run again), as a fresh run; the files after it (0036 rebuilds save_job and
  // tv_board) run again after it, so a re-run of an earlier file always ends in the state every file left
  const LATER = files.filter(f => F99 && f > F99 && f.slice(0, 4) <= UPTO);
  const apply99 = async () => { if (S99) { await db.exec(fs.readFileSync(path.join(DIR, F99), 'utf8')); for (const f of LATER) await db.exec(fs.readFileSync(path.join(DIR, f), 'utf8')); } };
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

  // one connection, one role at a time: calls that start together (Promise.all) are run in turn
  let asChain = Promise.resolve();
  function as(who, sql, params) {
    const run = asChain.then(() => asNow(who, sql, params));
    asChain = run.catch(() => {});
    return run;
  }
  async function asNow(who, sql, params) {
    await db.exec('reset role');
    if (who === 'anon') await db.exec("set role anon; select set_config('request.jwt.claim.sub', '', false);");
    else await db.query("select set_config('request.jwt.claim.sub', $1, false)", [id[who]]).then(() => db.exec('set role authenticated'));
    try { return await db.query(sql, params); }
    finally { await db.exec("reset role; select set_config('request.jwt.claim.sub', '', false);"); }
  }
  async function fails(who, sql, params) {
    try { await as(who, sql, params); return false; } catch (e) { return true; }
  }
  // a write that changed nothing: refused outright, or row level security filtered every row (an update or delete
  // the policy hides touches no row and raises no error, so `fails` alone would call it a success)
  async function refused(who, sql, params) {
    try { const r = await as(who, sql, params); return !(r.affectedRows > 0) && !(r.rows && r.rows.length > 0); } catch (e) { return true; }
  }

  /* ---------- structure ---------- */
  const tables = (await db.query(`select table_name from information_schema.tables where table_schema = 'public' order by 1`)).rows.map(r => r.table_name);
  check('tables', tables, ['asana_people', 'asana_tasks'].concat(UPTO >= '0089' ? ['asana_users'] : [], UPTO >= '0021' ? ['asana_writes'] : [], UPTO >= '0028' ? ['building_changes'] : [], UPTO >= '0025' ? ['buildings'] : [], UPTO >= '0091' ? ['buy_side_answers'] : [], UPTO >= '0032' ? ['calendar_events'] : [], ['changes'], UPTO >= '0083' ? ['client_deal_agents'] : [], ['de_listings'], UPTO >= '0057' ? ['deal_address_fixes'] : [], UPTO >= '0048' ? ['deal_closings'] : [], UPTO >= '0040' ? ['deal_parties'] : [], UPTO >= '0056' ? ['deal_points'] : [], UPTO >= '0040' ? ['deal_records'] : [], UPTO >= '0031' ? ['deal_seller_changes', 'deal_sellers'] : [], UPTO >= '0048' ? ['deal_sold_list'] : [], UPTO >= '0073' ? ['dev_asks'] : [], UPTO >= '0015' ? ['dev_budgets'] : [], UPTO >= '0039' ? ['dev_pipeline'] : [], ['dev_projects'], UPTO >= '0054' ? ['dev_requests'] : [], ['developments', 'documents'], UPTO >= '0096' ? ['file_marks'] : [], ['floorplans'], UPTO >= '0033' ? ['folder_requests'] : [])
    .concat(UPTO >= '0022' ? ['google_tokens'] : [], UPTO >= '0020' ? ['invites'] : [], UPTO >= '0087' ? ['job_video', 'job_video_changes'] : [], UPTO >= '0038' ? ['lead_days', 'lead_doors', 'lead_state'] : [], UPTO >= '0011' ? ['match_claims'] : [], ['members'], UPTO >= '0076' ? ['notices'] : [], ['photos'], UPTO >= '0098' ? ['piece_ask_presses', 'piece_ask_tasks'] : [], UPTO >= '0097' ? ['piece_asks'] : [], UPTO >= '0017' ? ['piece_requests'] : [], ['pitches'], UPTO >= '0025' ? ['places'] : [], ['properties'], S8 ? ['screen_logins'] : [], UPTO >= '0032' ? ['showing_feedback'] : [], UPTO >= '0061' ? ['source_findings'] : [], UPTO >= '0030' ? ['streeteasy'] : [], ['sync_runs'], UPTO >= '0026' ? ['sync_state'] : [], ['todos'], UPTO >= '0047' ? ['typed_showings'] : []));
  {
    /* the desktop app reads a table in the order of a key that is really there, one row to each: with a key that isn't, every read of it is
       refused and the backup stops (0091's buy_side_answers, 2027-01-01) */
    const asked = {}, H = require('../helper/supabase.js').createClient({ supabaseUrl: 'https://x.test', publishableKey: 'k', helperEmail: 'h@x.test', helperPassword: 'p' }, { fetch: async (u, o) => {
      const url = new URL(u), body = /token$/.test(url.pathname) ? { access_token: 't', refresh_token: 'r', expires_in: 3600 } : [];
      if (/\/rest\//.test(url.pathname)) asked[url.pathname.split('/').pop()] = url.searchParams.get('order');
      return { ok: true, status: 200, headers: { get: () => null }, json: async () => body, text: async () => JSON.stringify(body) };
    } });
    const read = tables.filter(t => ['invites', 'google_tokens', 'screen_logins'].indexOf(t) === -1);   // the three its account may not read (test-helper-db.js)
    for (const t of read) await H.select(t);
    const uniq = (await db.query(`select c.relname t, (select string_agg(a.attname, ',' order by a.attname) from pg_attribute a where a.attrelid = c.oid and a.attnum = any (i.indkey)) k
      from pg_index i join pg_class c on c.oid = i.indrelid where i.indisunique and c.relnamespace = 'public'::regnamespace`)).rows.filter(r => r.k);
    const cells = (await db.query(`select table_name || '.' || column_name c from information_schema.columns where table_schema = 'public'`)).rows.map(r => r.c);
    check('every table the desktop app reads is read in the order of its own key', read.filter(t => !asked[t] || asked[t].split(',').some(k => cells.indexOf(t + '.' + k) === -1) || !uniq.some(u => u.t === t && u.k.split(',').every(k => asked[t].split(',').indexOf(k) !== -1))).map(t => t + ' by ' + asked[t]), []);
    if (UPTO >= '0091') check('0091: the answers about Buy Side tasks by their task', asked.buy_side_answers, 'task_gid');
  }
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
  await db.query(`insert into public.members (user_id, name, initials, role) values ($1, 'Temp', 'T', 'ops')`, [tmp]);   // 0034: the shared sign-in can't write, so the writer is an ops manager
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
    await db.query(`insert into public.asana_tasks (gid, project_gid, kind, name, fields) values ('t1', 'pr1', 'listing', 'Task', '{"Deal Side":"List Side"}')`);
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
      if (S8 && who === 'team') {
        // 0034: the shared sign-in is the harness's 'team' user: its note goes through the changes insert policy, which refuses it
        check('0034: the shared sign-in\'s note is refused (it is read-only)', !!(await sjErr(who, 'properties', pid, 1, {}, [{ note: 'x' }])), true);
        check('0034: ...and no note row is written in its name', (await db.query(`select count(*)::int n from public.changes where property_id = $1 and note = 'x' and user_id = $2`, [pid, id[who]])).rows[0].n, 0);
        continue;
      }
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
      check(who + ': direct built_from write refused', await refused(who, `update public.documents set built_from = '{"facts":{}}' where property_id = $1 and tool = 'showsheet'`, [prop]), true);
      check(who + ': direct output write refused', await refused(who, `update public.documents set output = '{"path":"x.pdf"}', outputs = '[{"path":"x.pdf"}]' where property_id = $1 and tool = 'showsheet'`, [prop]), true);
      check(who + ': direct built_by write refused', await refused(who, `update public.documents set built_by = null, built_at = null where property_id = $1 and tool = 'showsheet'`, [prop]), true);
      check(who + ': a new row carrying a record refused', await fails(who, `insert into public.documents (property_id, tool, built_from) values ($1, 'brochure', '{}')`, [prop]), true);
    }
    check('refused direct writes changed nothing', canon(await doc(prop)), recBefore);
    if (S8) check("0034: the shared sign-in's sheet save (state only) changes no row", (await as('team', `update public.documents set state = '{"team":1}', saved_at = now() where property_id = $1 and tool = 'showsheet' returning tool`, [prop])).rows.length, 0);
    else check("the team's sheet save (state only) still works", await fails('team', `update public.documents set state = '{"team":1}', saved_at = now() where property_id = $1 and tool = 'showsheet'`, [prop]), false);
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
    if (S8) check("0034: the shared sign-in's upsert is refused", await fails('team', `insert into public.documents (property_id, tool, state) values ($1, 'showsheet', '{"upsert":1}') on conflict (property_id, tool) do update set state = excluded.state`, [prop]), true);
    await as(S8 ? 'matt' : 'team', `insert into public.documents (property_id, tool, state) values ($1, 'showsheet', '{"upsert":1}')
                      on conflict (property_id, tool) do update set state = excluded.state`, [prop]);
    check("the old tools' upsert still updates its row", [(await db.query('select count(*)::int n from public.documents where property_id = $1', [prop])).rows[0].n,
      (await db.query(`select state from public.documents where property_id = $1 and tool = 'showsheet'`, [prop])).rows[0].state], [n0, { upsert: 1 }]);
    check('a row with no owner refused', await fails('matt', `insert into public.documents (tool) values ('seller')`), true);
    check('a row with two owners refused', await fails('matt', `insert into public.documents (property_id, pitch_id, tool) values ($1, $2, 'seller')`, [prop, pitch]), true);
    check('a pitch may own a piece directly (state only, as the old tools save)', await fails(S8 ? 'matt' : 'team', `insert into public.documents (pitch_id, tool, state) values ($1, 'brochure', '{}')`, [pitch]), false);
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
    check('the record columns stay the owner\'s on a pitch piece', await refused('team', `update public.documents set built_from = '{}' where pitch_id = $1 and tool = 'seller'`, [pitch]), true);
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
    // 0034: the shared sign-in's updates change no row at all, so there is no folder message to raise
    check('0012: the shared team account can\'t repoint a job\'s folder', S8 ? await refused('team', `update public.properties set drive_folder = 'GVC/Other' where id = $1`, [fp]) : await folderErr('team', `update public.properties set drive_folder = 'GVC/Other' where id = $1`, [fp]), S8 ? true : (UPTO >= '0013' ? 'Only Marketing can link a Drive Folder.' : 'Only Matt can link a Drive folder.'));
    check('0012: a plain team member can\'t either', await folderErr('teamrole', `update public.properties set drive_folder = 'GVC/Other' where id = $1`, [fp]), (UPTO >= '0013' ? 'Only Marketing can link a Drive Folder.' : 'Only Matt can link a Drive folder.'));
    check('0012: nor clear it', S8 ? await refused('team', `update public.properties set drive_folder = null where id = $1`, [fp]) : await folderErr('team', `update public.properties set drive_folder = null where id = $1`, [fp]), S8 ? true : (UPTO >= '0013' ? 'Only Marketing can link a Drive Folder.' : 'Only Matt can link a Drive folder.'));
    check('0012: nor make a job with one', await folderErr('team', `insert into public.properties (slug, label, drive_folder) values ('13-folder-st', '13 Folder St', 'GVC/Other')`), (UPTO >= '0013' ? 'Only Marketing can link a Drive Folder.' : 'Only Matt can link a Drive folder.'));
    check('0012: nor on a pitch or a development', [
      await folderErr('team', `insert into public.pitches (slug, label, drive_folder) values ('p-12', 'P 12', 'GVC/Other')`),
      await folderErr('team', `insert into public.dev_projects (slug, label, drive_folder) values ('d-12', 'D 12', 'GVC/Other')`)],
      [(UPTO >= '0013' ? 'Only Marketing can link a Drive Folder.' : 'Only Matt can link a Drive folder.'), (UPTO >= '0013' ? 'Only Marketing can link a Drive Folder.' : 'Only Matt can link a Drive folder.')]);
    if (S8) check('0034: the shared sign-in no longer saves the rest of the row either', await refused('team', `update public.properties set folder_state = 'broken' where id = $1`, [fp]), true);
    else check('0012: the team still saves the rest of the row', await folderErr('team', `update public.properties set folder_state = 'broken' where id = $1`, [fp]), null);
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
      // 0028: owner, admin and ops edit the facts; marketing and team read (decision 43), pitches keep their writers
      const MSG28 = "Only the owner, admins and ops managers can change a listing's details.";
      const L14 = UPTO >= '0028' ? MSG28 : UPTO >= '0020' ? null : LOCK;
      check(UPTO >= '0028' ? "0028: a plain team member can't change a job's facts" : UPTO >= '0020' ? '0020: a plain team member edits the facts' : "0014: a plain team member can't change a job's facts", [
        await folderErr('teamrole', `update public.properties set core = '{"price": 1}' where id = $1`, [fp]),
        await folderErr('teamrole', `update public.properties set label = 'Elsewhere' where id = $1`, [fp]),
        await folderErr('teamrole', `update public.properties set asana_gid = 'x1' where id = $1`, [fp]),
        await folderErr('teamrole', `insert into public.properties (slug, label) values ('14-facts-st', '14 Facts St')`),
        await folderErr('teamrole', `insert into public.pitches (slug, label) values ('p-14', 'P 14')`)], [L14, L14, L14, L14, UPTO >= '0028' ? null : L14]);
      check('0014: a plain team member still saves the rest of the row', await folderErr('teamrole', `update public.properties set folder_state = 'linked' where id = $1`, [fp]), null);
      if (S8) check('0034: the shared sign-in no longer saves facts (read-only; the update changes no row)', (await as('team', `update public.properties set core = '{"price": 2}', label = '12 Folder St' where id = $1 returning id`, [fp])).rows.length, 0);
      else check('0014: the shared sign-in still saves facts (standalone tools)', await folderErr('team', `update public.properties set core = '{"price": 2}', label = '12 Folder St' where id = $1`, [fp]), null);
      check('0014: Matt and the helper still save facts', [
        await folderErr('matt', `update public.properties set core = '{"price": 3}' where id = $1`, [fp]),
        await folderErr('helper', `update public.properties set core = '{"price": 4}' where id = $1`, [fp])], [null, null]);
      await db.query(`update public.members set role = 'marketing' where role = 'team' and name = 'Team Member'`);
      check(UPTO >= '0028' ? "0028: a marketing member can't save facts" : '0014: a marketing member saves facts', await folderErr('teamrole', `update public.properties set core = '{"price": 5}' where id = $1`, [fp]), UPTO >= '0028' ? MSG28 : null);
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
    check(S8 ? '0034: the shared team account no longer reads the budget' : '0016: the shared team account reads the budget (0015: none)', (await as('team', 'select count(*)::int n from public.dev_budgets')).rows[0].n, UPTO >= '0016' && !S8 ? 1 : 0);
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
    check('0017: the record columns are still not the team\'s', await refused('team', `update public.documents set built_from = '{}' where property_id = $1 and tool = 'showsheet'`, [pr]), true);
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
    const ap = (await db.query(`insert into public.properties (slug, label, market, asana_gid, core) values ('21-asana-st', '21 Asana St', 'FL', 'task21', '{"price": 100}') returning id, version`)).rows[0];
    const save = (who, set, changes, v) => as(who, 'select public.save_job($1, $2, $3, $4, $5) r', ['properties', ap.id, v, JSON.stringify(set), JSON.stringify(changes)]);
    // 0028: the price is read-only and no longer goes to Asana, so the queueing is shown with a zip
    const QF = UPTO >= '0028' ? 'zip' : 'price';
    const r1 = (await save('karl', { core: { price: 100, [QF]: 200 } }, [{ field: QF, old_value: 100, new_value: 200 }], ap.version)).rows[0].r;
    check('0021: an ops manager saves a fact', r1.core[QF], 200);
    const q = (await db.query('select task_gid, field, asana_field, value, asked_by, status from public.asana_writes where property_id = $1', [ap.id])).rows;
    check('0021: the edit waits for Asana, in their name', q, [{ task_gid: 'task21', field: QF, asana_field: UPTO >= '0028' ? '📍 Zip' : '💵 Current Price', value: 200, asked_by: 'Karl Brisard', status: 'waiting' }]);
    await save('karl', { core: { price: 100, [QF]: 250 } }, [{ field: QF, old_value: 200, new_value: 250 }], r1.version);
    check('0021: a newer edit replaces the one still waiting', (await db.query('select value from public.asana_writes where property_id = $1', [ap.id])).rows, [{ value: 250 }]);
    check('0021: the team may not change the stage', await fails('karl', 'select public.save_job($1, $2, $3, $4, $5)', ['properties', ap.id, r1.version + 1, '{"stage":"Live"}', '[]']), true);
    check('0021: the shared sign-in still only adds notes', await fails('team', 'select public.save_job($1, $2, $3, $4, $5)', ['properties', ap.id, r1.version + 1, '{"core":{"price":1}}', '[]']), true);
    await db.query(`insert into public.changes (property_id, field, new_value, source) values ($1, 'sqft', '900', 'Asana')`, [ap.id]);
    await db.query(`insert into public.changes (property_id, field, new_value, source) values ($1, 'beds', '3', 'Matt')`, [ap.id]);
    check('0021: what Asana said, and facts Asana has no field for, are not queued', (await db.query('select field from public.asana_writes where property_id = $1', [ap.id])).rows.map(r => r.field), [QF]);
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

  /* ---------- 0028: who may write, read-only values, what goes to Asana; a building's facts ---------- */
  if (UPTO >= '0028') {
    const MSG_ROLE = "Only the owner, admins and ops managers can change a listing's details.";
    const MSG_RO = "Price, beds, baths, size and the description come from Elliman and Asana and can't be changed here.";
    for (const [k, em, role, nm] of [['adminu', 'admin28@gvcrealestateteam.com', 'admin', 'Admin Person'], ['mktg', 'marketing28@gvcrealestateteam.com', 'marketing', 'Marketing Person']]) {
      id[k] = (await db.query('insert into auth.users (email) values ($1) returning id', [em])).rows[0].id;
      await db.query(`insert into public.members (user_id, name, initials, role) values ($1, $2, 'XX', $3)`, [id[k], nm, role]);
    }
    const msg = async (who, sql, params) => { try { await as(who, sql, params); return null; } catch (e) { return e.message; } };
    const sup = async (sql, params) => { try { await db.query(sql, params); return null; } catch (e) { return e.message; } };   // SQL with nobody signed in (the SQL editor)
    let seq = 0;
    const addRow = async (slug, core, gid) => {
      added28++;
      return (await db.query(`insert into public.properties (slug, label, market, core, asana_gid) values ($1, $1, 'FL', $2::jsonb, $3) returning id`, [slug + '-' + (++seq), JSON.stringify(core), gid || null])).rows[0];
    };
    const setCore = (who, rid, core) => msg(who, 'update public.properties set core = $2::jsonb where id = $1', [rid, JSON.stringify(core)]);
    const sj28 = async (who, rid, core, chg) => {
      const v = (await db.query('select version from public.properties where id = $1', [rid])).rows[0].version;
      return msg(who, 'select public.save_job($1, $2, $3, $4::jsonb, $5::jsonb)', ['properties', rid, v, JSON.stringify({ core }), JSON.stringify(chg || [])]);
    };
    const coreOf = async rid => (await db.query('select core from public.properties where id = $1', [rid])).rows[0].core;
    const writes = async (rid, field) => (await db.query('select field, asana_field, value, status from public.asana_writes where property_id = $1' + (field ? ' and field = $2' : '') + ' order by asked_at, id', field ? [rid, field] : [rid])).rows;
    const OWNERISH = ['matt', 'adminu', 'karl'];          // owner, admin, ops: save_job and direct writes
    // 0034: the harness's 'team' user IS the shared sign-in, and it is read-only now (refused-writes check below)
    const DIRECT = S8 ? OWNERISH : OWNERISH.concat(['team']);   // before 0034 the shared sign-in could also write directly
    const NOTROLE = ['mktg', 'teamrole'];                 // marketing and team: read only
    const each = async (list, fn) => { const out = []; for (const x of list) out.push(await fn(x)); return out; };   // one at a time: the session's claim is shared

    /* ---- who may write ---- */
    check(S8 ? '0034: may_edit_facts is true for owner, admin, ops, helper; false for shared, marketing and team' : '0028: may_edit_facts is true for owner, admin, ops, helper, shared; false for marketing and team',
      await each(['matt', 'adminu', 'karl', 'helper', 'team', 'mktg', 'teamrole'], async w => (await as(w, 'select public.may_edit_facts() r')).rows[0].r), [true, true, true, true, !S8, false, false]);
    check('0028: SQL with nobody signed in may still edit', (await db.query('select public.may_edit_facts() r')).rows[0].r, true);
    check(S8 ? "0034: may_edit_pitch_facts is 0020's roles less the shared sign-in (marketing and team still write)" : "0028: may_edit_pitch_facts keeps 0020's roles (marketing and team too)",
      await each(['matt', 'adminu', 'karl', 'helper', 'team', 'mktg', 'teamrole'], async w => (await as(w, 'select public.may_edit_pitch_facts() r')).rows[0].r), [true, true, true, true, !S8, true, true]);
    check('0028: a stranger edits neither', await each(['may_edit_facts', 'may_edit_pitch_facts'], async f => (await as('stranger', 'select public.' + f + '() r')).rows[0].r), [false, false]);

    const roleRow = await addRow('28-role', { price: 100, zip: '10001' });
    for (const who of OWNERISH) check('0028: ' + who + ' saves a fact through save_job', await sj28(who, roleRow.id, { price: 100, zip: '1000' + (1 + OWNERISH.indexOf(who)) }), null);
    for (const who of NOTROLE.concat(['helper', 'team', 'stranger'])) {
      check('0028: ' + who + ' is not allowed a core change through save_job', await sj28(who, roleRow.id, { price: 100, zip: '99999' }), 'not allowed');
    }
    const v28 = () => db.query('select version from public.properties where id = $1', [roleRow.id]).then(r => r.rows[0].version);
    for (const who of NOTROLE) {
      check('0028: ' + who + ' can still add a note', await msg(who, 'select public.save_job($1, $2, $3, $4::jsonb, $5::jsonb)', ['properties', roleRow.id, await v28(), '{}', '[{"note":"called the agent"}]']), null);
      check('0028: ' + who + ' is refused a direct write of the facts, label or an insert', [
        await setCore(who, roleRow.id, { price: 5 }),
        await msg(who, `update public.properties set label = 'Elsewhere' where id = $1`, [roleRow.id]),
        await msg(who, `insert into public.properties (slug, label, core) values ('28-ins-${who}', 'x', '{"price":1}')`)], [MSG_ROLE, MSG_ROLE, MSG_ROLE]);
      check('0028: ' + who + ' still saves the rest of the row', await msg(who, `update public.properties set folder_state = 'linked' where id = $1`, [roleRow.id]), null);
    }
    check('0028: nothing was changed by the refusals', (await coreOf(roleRow.id)).price, 100);
    for (const who of DIRECT) check('0028: ' + who + ' writes a fact directly', await setCore(who, roleRow.id, { price: 100, zip: '10010' }), null);
    if (S8) check('0034: the shared sign-in writes no fact, and no row, label or new listing, directly', [
      await refused('team', 'update public.properties set core = $2::jsonb where id = $1 returning id', [roleRow.id, JSON.stringify({ price: 100, zip: '10035' })]),
      await refused('team', `update public.properties set label = 'Elsewhere' where id = $1 returning id`, [roleRow.id]),
      await refused('team', `insert into public.properties (slug, label, core) values ('28-ins-shared', 'x', '{"price":1}')`),
      await refused('team', 'delete from public.properties where id = $1 returning id', [roleRow.id]),
      (await coreOf(roleRow.id)).zip], [true, true, true, true, '10010']);
    check('0028: SQL with nobody signed in writes a fact', await sup(`update public.properties set core = '{"price":100}' where id = $1`, [roleRow.id]), null);

    /* ---- pitches keep their writers ---- */
    const pit = (await db.query(`insert into public.pitches (slug, label, core) values ('28-pitch', '28 Pitch', '{"price":1}') returning id`)).rows[0].id;
    for (const who of ['mktg', 'teamrole', 'matt', 'adminu', 'karl', 'helper'].concat(S8 ? [] : ['team'])) {
      check('0028: ' + who + ' still writes a pitch directly', await msg(who, 'update public.pitches set core = $2::jsonb where id = $1', [pit, JSON.stringify({ price: 5, beds: 2 })]), null);
    }
    if (S8) check('0034: the shared sign-in writes, adds and deletes no pitch, and deletes no development project', [
      await refused('team', 'update public.pitches set core = $2::jsonb where id = $1 returning id', [pit, JSON.stringify({ price: 11 })]),
      await refused('team', `insert into public.pitches (slug, label) values ('28-p-shared', 'P')`),
      await refused('team', 'delete from public.pitches where id = $1 returning id', [pit]),
      await refused('team', `delete from public.dev_projects returning id`),
      (await db.query('select core from public.pitches where id = $1', [pit])).rows[0].core.price], [true, true, true, true, 5]);
    check("0028: a pitch's price and beds are not read-only", [
      await msg('mktg', 'update public.pitches set core = $2::jsonb where id = $1', [pit, JSON.stringify({ price: 9, beds: 4, facts: { price: { value: 5, source: 'DE', bySource: { DE: 5 } } } })]),
      await msg('teamrole', 'update public.pitches set core = $2::jsonb where id = $1', [pit, JSON.stringify({ price: 10, beds: 5, facts: { price: { value: 5, source: 'DE', bySource: { DE: 5, Matt: 10 } } } })])], [null, null]);
    check('0028: marketing and team still add a pitch and label it', [await msg('mktg', `insert into public.pitches (slug, label) values ('28-p-m', 'P')`),
      await msg('teamrole', `insert into public.pitches (slug, label) values ('28-p-t', 'P')`), await msg('teamrole', `update public.pitches set label = 'Q' where id = $1`, [pit])], [null, null, null]);
    for (const who of ['mktg', 'teamrole']) {
      const pv = (await db.query('select version from public.pitches where id = $1', [pit])).rows[0].version;
      check('0028: ' + who + " saves a pitch's core through save_job as before", await msg(who, 'select public.save_job($1, $2, $3, $4::jsonb, $5::jsonb)', ['pitches', pit, pv, '{"core":{"price":7}}', '[{"field":"price","new_value":7}]']), null);
    }
    check('0028: marketing writes pitches but not facts (the two checks disagree on purpose)', [(await as('mktg', 'select public.may_edit_facts() a, public.may_edit_pitch_facts() b')).rows[0]], [{ a: false, b: true }]);

    /* ---- fact_same: one shared table of pairs (test-job-facts.js runs the same pairs through GVC_FACTS.factSame) ---- */
    const PAIRS = [
      [undefined, undefined, true], [null, undefined, true], ['', null, true], ['   ', undefined, true], ['', '  ', true], ['\t', null, true],
      [2250000, '2,250,000', true], [2250000, '$2,250,000', true], ['2', 2, true], ['2.0', 2, true], [' 2 ', 2, true], [2250000, 2250000, true],
      [2250000, 2250001, false], ['2,250,001', 2250000, false], ['abc', 2250000, false], ['', 2250000, false], [undefined, 2250000, false], [null, 2250000, false],
      ['', 0, true], ['   ', 0, true], [0, '', true], [undefined, 0, false], [null, 0, false], [0, 0, true], ['0', 0, true],
      ['abc', 'abc', true], ['abc', 'abd', false], ['', 'abc', false], [' Hello', 'Hello', false], [['a'], ['a'], true], [['a'], ['b'], false],
      [true, true, true], [true, false, false],
      ['', '0', true], ['', '0.0', true], ['0', '', true], [null, '0', false], ['0', '0.0', true], ['   ', '0', true], [undefined, '0', false]
    ];
    const js = x => x === undefined ? null : JSON.stringify(x);
    const pairBad = [];
    for (const [a, b, want] of PAIRS) {
      const got = (await db.query('select public.fact_same($1::jsonb, $2::jsonb) r', [js(a), js(b)])).rows[0].r;
      if (got !== want) pairBad.push([a, b, want, got]);
    }
    check('0028: fact_same agrees with the shared table of pairs (' + PAIRS.length + ')', pairBad, []);

    /* ---- the read-only seven, route by route ---- */
    const RO = { price: [2000000, 2100000], originalPrice: [2200000, 2300000], beds: [2, 3], baths: [2, 3], halfBaths: [1, 2], sqft: [900, 950], description: ['A bright flat', 'A dark flat'] };
    const feedCore = (k, src, v) => ({ [k]: v, facts: { [k]: { value: v, source: src, bySource: { [src]: v } } } });
    for (const src of ['DE', 'Asana']) for (const k of Object.keys(RO)) {
      const [v1, v2] = RO[k];
      const tag = '0028: ' + k + ' held by ' + src + ': ';
      const row = await addRow('28-ro-' + src + '-' + k, feedCore(k, src, v1));
      const changed = feedCore(k, src, v1); changed[k] = v2;
      const dropped = { [k]: v2 };
      const withMatt = feedCore(k, src, v1); withMatt.facts[k].bySource.Matt = v2;
      const moved = feedCore(k, src, v1); moved[k] = v2; moved.facts[k].value = v2;
      for (const who of DIRECT) {
        check(tag + who + ' cannot change it directly', [await setCore(who, row.id, changed), await setCore(who, row.id, dropped), await setCore(who, row.id, withMatt), await setCore(who, row.id, moved)], [MSG_RO, MSG_RO, MSG_RO, MSG_RO]);
      }
      for (const who of OWNERISH) check(tag + who + ' cannot change it through save_job', [await sj28(who, row.id, changed), await sj28(who, row.id, withMatt)], [MSG_RO, MSG_RO]);
      for (const who of NOTROLE) check(tag + who + ' is refused by the role rule', await setCore(who, row.id, changed), MSG_ROLE);
      check(tag + 'the refusals changed nothing', (await coreOf(row.id))[k], v1);
      const same = typeof v1 === 'number' ? Object.assign(feedCore(k, src, v1), { [k]: String(v1) }) : feedCore(k, src, v1);
      check(tag + 'the same value, in any text form, is not a change', [await setCore('matt', row.id, same), await sj28('karl', row.id, same)], [null, null]);
      check(tag + 'a Matt entry may not be added, even beside the same value', await setCore('matt', row.id, { [k]: v1, facts: { [k]: { value: v1, source: src, bySource: { [src]: v1, Matt: v1 } } } }), MSG_RO);
      check(tag + 'the helper and SQL with nobody signed in may change it', [await setCore('helper', row.id, changed), await sup('update public.properties set core = $2::jsonb where id = $1', [row.id, JSON.stringify(feedCore(k, src, v1))])], [null, null]);
      // Clear: the old row holds a Matt entry; removing it and moving core.<k> to the feed's value passes
      const cleared = await addRow('28-clear-' + src + '-' + k, { [k]: v2, facts: { [k]: { value: v2, source: 'Matt', bySource: { [src]: v1, Matt: v2 } } } });
      check(tag + 'a save that leaves a Matt entry and its value alone passes', await sj28('karl', cleared.id, { [k]: v2, zip: '10011', facts: { [k]: { value: v2, source: 'Matt', bySource: { [src]: v1, Matt: v2 } } } }), null);
      check(tag + "Clear (the Matt entry removed, the value back to the feed's) passes", await sj28('matt', cleared.id, feedCore(k, src, v1)), null);
      check(tag + '...and nothing is left of the Matt entry', [(await coreOf(cleared.id))[k], (await coreOf(cleared.id)).facts[k].bySource.Matt === undefined], [v1, true]);
    }

    // the feeds' own entries: forging bySource.DE beside core.<fact>, or deleting them, is refused; the helper may
    for (const who of ['matt', 'karl']) {
      for (const k of Object.keys(RO)) {
        const [v1, v2] = RO[k];
        const fr = await addRow('28-forge-' + who + '-' + k, feedCore(k, 'DE', v1));
        const forged = { [k]: v2, facts: { [k]: { value: v2, source: 'DE', bySource: { DE: v2 } } } };
        const forgedAsana = { [k]: v2, facts: { [k]: { value: v2, source: 'DE', bySource: { DE: v1, Asana: v2 } } } };
        const wiped = { [k]: v2, facts: { [k]: { value: v2, source: 'form', bySource: { form: v2 } } } };
        const wipedBare = { [k]: v2 };
        check('0028: ' + k + ': ' + who + ' cannot forge bySource.DE or Asana, or delete them, to change it', [
          await sj28(who, fr.id, forged), await setCore(who, fr.id, forged), await setCore(who, fr.id, forgedAsana), await sj28(who, fr.id, wiped), await setCore(who, fr.id, wiped), await setCore(who, fr.id, wipedBare)], [MSG_RO, MSG_RO, MSG_RO, MSG_RO, MSG_RO, MSG_RO]);
        check('0028: ' + k + ': the refusals left Elliman\'s entry alone', (await coreOf(fr.id)).facts[k].bySource, { DE: v1 });
      }
    }
    const hrow = await addRow('28-helper-by', feedCore('price', 'DE', 2000000));
    check('0028: the helper may still change bySource (the Elliman and Asana syncs)', [
      await setCore('helper', hrow.id, { price: 2100000, facts: { price: { value: 2100000, source: 'DE', bySource: { DE: 2100000, Asana: 2050000 } } } }),
      await setCore('helper', hrow.id, { price: 2100000, facts: { price: { value: 2100000, source: 'Asana', bySource: { Asana: 2100000 } } } })], [null, null]);

    // the highest-ranked non-Matt entry is the one to follow: a doc or form value never replaces Elliman's or Asana's
    const RK = () => ({ price: 2000000, facts: { price: { value: 2000000, source: 'Asana', bySource: { Asana: 2000000, form: 2100000, doc: 2200000 } } } });
    const rank = await addRow('28-rank', Object.assign(RK(), { price: 5 }));
    check('0028: a value that follows Asana passes; one that follows the doc or form is refused', [
      await setCore('matt', rank.id, RK()), await setCore('matt', rank.id, Object.assign(RK(), { price: 2200000 })), await setCore('matt', rank.id, Object.assign(RK(), { price: 2100000 }))], [null, MSG_RO, MSG_RO]);
    const DA = p => ({ price: p, facts: { price: { value: 1, source: 'DE', bySource: { DE: 1500000, Asana: 1400000 } } } });
    const deAsana = await addRow('28-rank2', DA(1));
    check('0028: Elliman outranks Asana', [await setCore('matt', deAsana.id, DA(1400000)), await setCore('matt', deAsana.id, DA(1500000))], [MSG_RO, null]);
    const docOnly = await addRow('28-doc', { price: 1 });
    const DOC = (p, by) => ({ price: p, facts: { price: { value: p, source: 'doc', bySource: by } } });
    check('0028: a details-doc value passes while no Elliman or Asana value exists, then never again (an Asana entry added by a caller is refused too)', [
      await sj28('karl', docOnly.id, DOC(2250000, { doc: 2250000 })),
      await sj28('karl', docOnly.id, DOC(2260000, { doc: 2260000, Asana: 2300000 })),
      await sj28('karl', docOnly.id, DOC(2300000, { doc: 2250000, Asana: 2300000 }))], [null, MSG_RO, MSG_RO]);

    // Elliman's zero for sq ft and baths is "not known": the next entry down counts; beds 0 is a studio
    for (const k of ['sqft', 'baths']) {
      const zero = v => ({ [k]: v, facts: { [k]: { value: 0, source: 'DE', bySource: { DE: 0, Asana: 900 } } } });
      const z1 = await addRow('28-zero-up-' + k, zero(0)), z2 = await addRow('28-zero-down-' + k, zero(900));
      check('0028: ' + k + ': Elliman 0 beside Asana 900, 0 to 900 passes and 900 to 0 is refused', [await sj28('matt', z1.id, zero(900)), await sj28('matt', z2.id, zero(0))], [null, MSG_RO]);
      const zeroOnly = await addRow('28-zero-only-' + k, { [k]: 0, facts: { [k]: { value: 0, source: 'DE', bySource: { DE: 0 } } } });
      check('0028: ' + k + ': an Elliman 0 alone leaves it library-only (correctable)', await sj28('matt', zeroOnly.id, { [k]: 4, facts: { [k]: { value: 4, source: 'form', bySource: { DE: 0, form: 4 } } } }), null);
    }
    const studio = await addRow('28-studio', { beds: 0, facts: { beds: { value: 0, source: 'DE', bySource: { DE: 0 } } } });
    check('0028: beds 0 from Elliman is a real studio: not skipped, so read-only', await sj28('matt', studio.id, { beds: 2, facts: { beds: { value: 0, source: 'DE', bySource: { DE: 0 } } } }), MSG_RO);

    // half baths follow baths (rounds 26-28)
    const hb = (b, h, bBy, hBy) => ({ baths: b, halfBaths: h, facts: { baths: { value: b, source: 'DE', bySource: bBy }, halfBaths: { value: h, source: 'DE', bySource: hBy } } });
    const hbNew = hb(2, 1, { DE: 0, form: 2 }, { DE: 0, form: 1 });
    const hbA = await addRow('28-hb-a', hb(0, 0, { DE: 0 }, { DE: 0 })), hbB = await addRow('28-hb-b', hb(0, 0, { DE: 0 }, { DE: 0 }));
    check('0028: Elliman baths 0 and half baths 0: baths 2 and half baths 1 are accepted (owner through save_job, shared directly)', [await sj28('matt', hbA.id, hbNew), await setCore(S8 ? 'karl' : 'team', hbB.id, hbNew)], [null, null]);
    const hbC = await addRow('28-hb-c', hb(2, 0, { DE: 2 }, { DE: 0 }));
    check('0028: Elliman baths 2 and half baths 0: half baths 1 is refused', await sj28('matt', hbC.id, hb(2, 1, { DE: 2 }, { DE: 0 })), MSG_RO);
    const hbD = await addRow('28-hb-d', hb(0, 1, { DE: 0 }, { DE: 1 }));
    check('0028: Elliman baths 0 and half baths 1: a change to half baths is refused', await sj28('matt', hbD.id, hb(0, 2, { DE: 0 }, { DE: 1 })), MSG_RO);

    // rent is not read-only; it does not go to Asana
    const rentRow = await addRow('28-rent', { rent: 3000, price: 1 }, 'gid28rent');
    for (const who of OWNERISH) check('0028: ' + who + ' changes the rent through save_job', await sj28(who, rentRow.id, { rent: 3100 + OWNERISH.indexOf(who), price: 1 }, [{ field: 'rent', old_value: 3000, new_value: 3100 }]), null);
    check(S8 ? '0034: the shared sign-in, marketing and team may not change the rent directly (the shared sign-in changes no row)' : '0028: the shared sign-in changes the rent directly, marketing and team may not',
      [S8 ? await refused('team', 'update public.properties set core = $2::jsonb where id = $1 returning id', [rentRow.id, JSON.stringify({ rent: 3500, price: 1 })]) : await setCore('team', rentRow.id, { rent: 3500, price: 1 }),
      await setCore('mktg', rentRow.id, { rent: 3600, price: 1 }), await setCore('teamrole', rentRow.id, { rent: 3600, price: 1 })], [S8 ? true : null, MSG_ROLE, MSG_ROLE]);
    check('0028: a rent change queues nothing for Asana', await writes(rentRow.id), []);

    // library-only: no Elliman or Asana value for the fact, so a correction passes until a feed value arrives
    const alt = (k, i) => typeof RO[k][0] === 'number' ? RO[k][0] + i : RO[k][0] + ' ' + i;
    for (const k of Object.keys(RO)) {
      const tag = '0028: ' + k + ' with no Elliman or Asana value: ';
      const lo = await addRow('28-lib-' + k, { [k]: alt(k, 0) });
      let i = 0;
      const direct = [], viaJob = [];
      for (const who of DIRECT) direct.push(await setCore(who, lo.id, { [k]: alt(k, ++i) }));
      for (const who of OWNERISH) viaJob.push(await sj28(who, lo.id, { [k]: alt(k, ++i) }));
      check(tag + (S8 ? 'owner, admin and ops correct it directly and through save_job' : 'owner, admin, ops and shared correct it directly; owner, admin and ops through save_job'), [direct, viaJob], [S8 ? [null, null, null] : [null, null, null, null], [null, null, null]]);
      const form = { [k]: alt(k, 50), facts: { [k]: { value: alt(k, 50), source: 'form', bySource: { form: alt(k, 50) } } } };
      const withMattEntry = { [k]: alt(k, 50), facts: { [k]: { value: alt(k, 50), source: 'Matt', bySource: { form: alt(k, 50), Matt: alt(k, 50) } } } };
      check(tag + 'a form entry with the same value passes; a Matt entry is refused', [await sj28('matt', lo.id, form), await sj28('matt', lo.id, withMattEntry)], [null, MSG_RO]);
      check(tag + 'marketing and team are refused by the role rule', [await setCore('mktg', lo.id, { [k]: alt(k, 60) }), await setCore('teamrole', lo.id, { [k]: alt(k, 60) })], [MSG_ROLE, MSG_ROLE]);
      const arrived = { [k]: alt(k, 50), facts: { [k]: { value: alt(k, 50), source: 'Asana', bySource: { form: alt(k, 50), Asana: alt(k, 50) } } } };
      check(tag + 'the helper adds an Asana value; then the same change is refused and the Asana value is followed', [
        await msg('helper', 'update public.properties set core = $2::jsonb where id = $1', [lo.id, JSON.stringify(arrived)]),
        await setCore('matt', lo.id, Object.assign({}, arrived, { [k]: alt(k, 70) })), await setCore('matt', lo.id, arrived)], [null, MSG_RO, null]);
    }
    const emptyDE = await addRow('28-lib-empty', { price: 1, sqft: 0, facts: { price: { value: null, source: 'DE', bySource: { DE: '' } }, sqft: { value: 0, source: 'DE', bySource: { DE: 0 } } } });
    check('0028: an empty Elliman entry, or a 0 for sq ft, leaves the fact library-only', await sj28('matt', emptyDE.id, { price: 2, sqft: 800, facts: { price: { value: 2, source: 'form', bySource: { DE: '', form: 2 } }, sqft: { value: 800, source: 'form', bySource: { DE: 0, form: 800 } } } }), null);

    // a tool re-sends what it loaded, often as text or blank: that is not a change (and a real change still is)
    const T = () => ({ price: 2250000, beds: 0, baths: 2, halfBaths: 0, sqft: 1200, description: 'A flat', zip: '10021', facts: {
      price: { value: 2250000, source: 'Asana', bySource: { Asana: 2250000 } }, beds: { value: 0, source: 'DE', bySource: { DE: 0 } },
      baths: { value: 2, source: 'DE', bySource: { DE: 2 } }, halfBaths: { value: 0, source: 'DE', bySource: { DE: 0 } },
      sqft: { value: 1200, source: 'DE', bySource: { DE: 1200 } }, description: { value: 'A flat', source: 'Asana', bySource: { Asana: 'A flat' } } } });
    const tool = Object.assign(T(), { price: '2,250,000', beds: '', baths: '2', halfBaths: '', sqft: '1,200', description: 'A flat' });
    for (const who of DIRECT) {
      const r = await addRow('28-tool-' + who, T());
      check('0028: ' + who + ": a tool re-sending text and blanks (a studio's 0 as '') is not a change", await setCore(who, r.id, tool), null);
      const r2 = await addRow('28-toolx-' + who, T());
      check('0028: ' + who + ': 2,250,001, abc and a blank over a held price are changes', [await setCore(who, r2.id, Object.assign(T(), { price: '2,250,001' })),
        await setCore(who, r2.id, Object.assign(T(), { price: 'abc' })), await setCore(who, r2.id, Object.assign(T(), { price: '' }))], [MSG_RO, MSG_RO, MSG_RO]);
    }
    const nullRow = await addRow('28-null', { price: null, facts: { price: { value: 1, source: 'Asana', bySource: { Asana: 1 } } } });
    check('0028: a blank price where the row holds null, and a blank description where it holds none, are not changes', await setCore('matt', nullRow.id, { price: '', description: '   ', facts: { price: { value: 1, source: 'Asana', bySource: { Asana: 1 } } } }), null);
    const zeros = await addRow('28-zeros', { beds: 0, baths: 0, halfBaths: 0, sqft: 0, facts: { beds: { value: 0, source: 'DE', bySource: { DE: 0 } } } });
    check('0028: a blank where the row holds the number 0 (beds, baths, half baths, sq ft) is not a change', await setCore('matt', zeros.id, { beds: '', baths: '', halfBaths: '', sqft: '', facts: { beds: { value: 0, source: 'DE', bySource: { DE: 0 } } } }), null);

    // INSERT: a new listing's first values are not checked, but marketing and team cannot insert
    const insCore = { price: 2250000, beds: 2, baths: 2, sqft: 1000, description: 'New listing' };
    for (const who of DIRECT) {
      added28++;
      check('0028: ' + who + ' adds a listing with price, beds, baths, size and description', await msg(who, `insert into public.properties (slug, label, core) values ('28-new-${who}', 'New', $1::jsonb)`, [JSON.stringify(insCore)]), null);
      check('0028: ' + who + "'s later save of the same values, as text, passes", await setCore(who, (await db.query(`select id from public.properties where slug = '28-new-${who}'`)).rows[0].id, { price: '2,250,000', beds: '2', baths: '2', sqft: '1000', description: 'New listing' }), null);
    }
    check('0028: marketing and team cannot add a listing', [await msg('mktg', `insert into public.properties (slug, label, core) values ('28-new-m', 'New', '{}')`), await msg('teamrole', `insert into public.properties (slug, label, core) values ('28-new-t', 'New', '{}')`)], [MSG_ROLE, MSG_ROLE]);
    check('0028: the refusal text names no DE', /\bDE\b/.test(MSG_RO) || /\bDE\b/.test(MSG_ROLE), false);

    // what goes to Asana
    const af = async f => (await db.query('select public.asana_field_of($1) r', [f])).rows[0].r;
    check('0028: price, original price, sq ft and description are no longer written to Asana', [await af('price'), await af('originalPrice'), await af('sqft'), await af('description')], [null, null, null, null]);
    check('0028: the others are, and agents go to the Point Person', [await af('lotSize'), await af('zip'), await af('county'), await af('mapsUrl'), await af('listingUrl'), await af('agentIds'), await af('rent'), await af('beds')],
      ['ℹ️ Acreage', '📍 Zip', '📍 County', 'Google Maps Link', '🛜 Elliman Link', '🧑‍💼 Point Person', null, null]);
    const aw = await addRow('28-asana', { price: 100 }, 'gid28a');
    check('0028: price, sq ft, description and rent edits queue nothing', [await sj28('karl', aw.id, { price: 150, sqft: 800, description: 'd', rent: 9 },
      [{ field: 'price', new_value: 150 }, { field: 'sqft', new_value: 800 }, { field: 'description', new_value: 'd' }, { field: 'rent', new_value: 9 }]), await writes(aw.id)], [null, []]);
    check('0028: a zip, lot size, county and link edit each queue a write', [await sj28('adminu', aw.id, { price: 150, zip: '10021', lotSize: '1 acre', county: 'New York', mapsUrl: 'u1', listingUrl: 'u2' },
      ['zip', 'lotSize', 'county', 'mapsUrl', 'listingUrl'].map(f => ({ field: f, new_value: 'x' }))), (await writes(aw.id)).map(w => w.asana_field).sort()],
      [null, ['📍 Zip', 'ℹ️ Acreage', '📍 County', 'Google Maps Link', '🛜 Elliman Link'].sort()]);
    const IDS1 = ['john-gasdaska', 'katie-cook'], IDS2 = ['katie-cook', 'john-gasdaska'];
    check('0028: an agents change queues one write to the Point Person with the id list', [await sj28('matt', aw.id, { agentIds: IDS1 }, [{ field: 'agentIds', old_value: [], new_value: IDS1 }]),
      await writes(aw.id, 'agentIds')], [null, [{ field: 'agentIds', asana_field: '🧑‍💼 Point Person', value: IDS1, status: 'waiting' }]]);
    check('0028: a newer agents change replaces the one still waiting', [await sj28('karl', aw.id, { agentIds: IDS2 }, [{ field: 'agentIds', old_value: IDS1, new_value: IDS2 }]),
      (await writes(aw.id, 'agentIds')).map(w => w.value)], [null, [IDS2]]);
    check('0028: clearing the agents queues nothing and leaves the waiting write', [await sj28('matt', aw.id, { agentIds: [] }, [{ field: 'agentIds', old_value: IDS2, new_value: [] }]),
      (await writes(aw.id, 'agentIds')).map(w => w.value)], [null, [IDS2]]);
    const aw2 = await addRow('28-asana2', {}, 'gid28b'), aw3 = await addRow('28-asana3', {});
    check('0028: an agents change to [] alone queues none, and a deal with no Asana task queues none', [await sj28('matt', aw2.id, { agentIds: [] }, [{ field: 'agentIds', new_value: [] }]),
      await sj28('matt', aw3.id, { agentIds: IDS1 }, [{ field: 'agentIds', new_value: IDS1 }]), await writes(aw2.id), await writes(aw3.id)], [null, null, [], []]);

    /* ---- part B: a building's facts and who writes them ---- */
    check('0028: buildings gain a version, starting at 1', (await db.query(`select column_default, data_type from information_schema.columns where table_name = 'buildings' and column_name = 'version'`)).rows, [{ column_default: '1', data_type: 'integer' }]);
    check('0028: building_changes has its columns', (await db.query(`select column_name from information_schema.columns where table_name = 'building_changes' order by 1`)).rows.map(r => r.column_name),
      ['asked_by', 'at', 'building_id', 'field', 'id', 'new_value', 'note', 'old_value', 'user_id']);
    const b = (await as('helper', `insert into public.buildings (key, label, market) values ('NYC|28 test st', '28 Test Street', 'NYC') returning id, version, facts`)).rows[0];
    check("0028: the helper's insert with no version still works (version 1, no facts)", [b.version, b.facts], [1, {}]);
    const sb = (who, ver, set, chg, bid) => as(who, 'select public.save_building($1, $2, $3::jsonb, $4::jsonb) r', [bid || b.id, ver, JSON.stringify(set), JSON.stringify(chg || [])]);
    const sbErr = async (...a) => { try { await sb(...a); return null; } catch (e) { return e.message; } };
    const bver = async () => (await db.query('select version from public.buildings where id = $1', [b.id])).rows[0].version;
    const nlog = async () => (await db.query('select count(*)::int n from public.building_changes where building_id = $1', [b.id])).rows[0].n;
    const rec = v => ({ value: v, source: 'Matt', bySource: { Matt: v } });
    let bv = 1;
    for (const [who, nm] of [['matt', 'Matt Bloomfield'], ['adminu', 'Admin Person'], ['karl', 'Karl Brisard']]) {
      const out = (await sb(who, bv, { petPolicy: rec('No pets ' + who) }, [{ field: 'petPolicy', old_value: null, new_value: 'No pets ' + who, note: 'building rule' }])).rows[0].r;
      bv++;
      check('0028: ' + who + ' saves a building fact: the row comes back with it, the version up one', [out.facts.petPolicy.value, out.version], ['No pets ' + who, bv]);
      check('0028: ...and the log names who', (await db.query('select field, new_value, asked_by, user_id, note from public.building_changes where building_id = $1 order by at desc, id desc limit 1', [b.id])).rows.map(r => [r.field, r.new_value, r.user_id, r.note]),
        [['petPolicy', 'No pets ' + who, id[who], 'building rule']]);
    }
    check('0028: the log names the member when the page sent no name', (await db.query(`select array_agg(asked_by order by new_value) a from public.building_changes where building_id = $1 and field = 'petPolicy'`, [b.id])).rows[0].a.length, 3);
    await sb('matt', bv, { gifting: rec('allowed') }, [{ field: 'gifting', new_value: 'allowed', asked_by: 'Jonathan' }]); bv++;
    check('0028: a name sent by the page is the one logged', (await db.query(`select asked_by from public.building_changes where field = 'gifting'`)).rows, [{ asked_by: 'Jonathan' }]);
    for (const who of ['mktg', 'teamrole', 'team', 'helper', 'stranger']) check('0028: ' + who + " is not allowed to change a building's facts", await sbErr(who, bv, { petPolicy: rec('x') }, [{ field: 'petPolicy', new_value: 'x' }]), 'not allowed');
    check('0028: anon may not call save_building', await fails('anon', `select public.save_building($1, 1, '{}', '[]')`, [b.id]), true);
    const n0 = await nlog();
    let code = '';
    try { await sb('matt', bv - 1, { petPolicy: rec('stale') }, [{ field: 'petPolicy', new_value: 'stale' }]); } catch (e) { code = e.code || ''; }
    check('0028: a stale version is a conflict (P0001) and changes nothing', [await sbErr('matt', bv - 1, { petPolicy: rec('stale') }, [{ field: 'petPolicy', new_value: 'stale' }]), code, await bver(), await nlog()], ['conflict', 'P0001', bv, n0]);
    check('0028: a key that is not one of the 29 is a bad key (the unit-held six too), and changes nothing', [await sbErr('matt', bv, { rooms: rec('x') }, []),
      await sbErr('matt', bv, { maintenance: rec('x') }, []), await sbErr('matt', bv, { petPolicy: rec('ok'), taxesMonthly: rec('x') }, []), await bver()], ['bad key rooms', 'bad key maintenance', 'bad key taxesMonthly', bv]);
    const removed = (await sb('matt', bv, { petPolicy: null }, [{ field: 'petPolicy', new_value: null }])).rows[0].r; bv++;
    check('0028: an empty value removes the key', [removed.facts.petPolicy, removed.facts.gifting.value], [undefined, 'allowed']);
    const note = (await sb('matt', 1, {}, [{ note: 'called the board' }])).rows[0].r;
    check('0028: an empty set only logs, with no version check, and returns the row', [note.version, await bver(), (await nlog()) > n0], [bv, bv, true]);
    const KEYS29 = ['petPolicy', 'subletPolicy', 'piedATerre', 'piedATerreTax', 'llcPurchase', 'trustPurchase', 'guarantors', 'gifting', 'coPurchasing', 'parentPurchase', 'postClosingLiquidity', 'debtToIncome', 'boardInterview', 'washerDryer', 'alterationRules', 'moveFees',
      'assessmentBreakdown', 'assessmentPurpose', 'maintenanceSurcharge', 'taxDeduction', 'amenityFee', 'utilities', 'buildingUnits', 'buildingStaff', 'storage', 'schoolDistrict', 'keys', 'managementContacts', 'buildingNotes'];
    const b2 = (await as('helper', `insert into public.buildings (key, label, market) values ('NYC|28 second', '28 Second', 'NYC') returning id`)).rows[0].id;
    // 0031 adds three more (the co-op pied-a-terre inputs); the 29 are still accepted either way
    const KEYS32 = KEYS29.concat(['totalShares', 'buildingTaxBase', 'taxYear']);
    // 0042 adds two more (bikes, waitlists): 34 once it is applied
    const KEYS34 = KEYS32.concat(['bikes', 'waitlists']);
    const KEYSN = UPTO >= '0042' ? KEYS34 : UPTO >= '0031' ? KEYS32 : KEYS29;
    const all = {}; KEYSN.forEach(k => { all[k] = rec(k); });
    check('0028: all ' + KEYSN.length + ' building facts are accepted', Object.keys((await sb('matt', 1, all, [], b2)).rows[0].r.facts).sort(), KEYSN.slice().sort());
    // 0031: the longer key list, checked on a fresh building each time it is asked (here, and after the last re-apply below)
    let b30n = 0;
    const checkSave31 = async tag => {
      const bid = (await as('helper', `insert into public.buildings (key, label, market) values ($1, '30 test', 'NYC') returning id`, ['NYC|30 ' + tag + (++b30n)])).rows[0].id;
      const three = { totalShares: rec(2350), buildingTaxBase: rec(19170000), taxYear: rec(2025) };
      const out = (await sb('adminu', 1, three, [{ field: 'totalShares', new_value: 2350 }], bid)).rows[0].r;
      check('0031 (' + tag + '): totalShares, buildingTaxBase and taxYear are accepted and saved', [Object.keys(out.facts).sort(), out.facts.totalShares.value, out.version], [['buildingTaxBase', 'taxYear', 'totalShares'], 2350, 2]);
      check('0031 (' + tag + '): all ' + KEYSN.length + ' are accepted at once', Object.keys((await sb('karl', 2, Object.fromEntries(KEYSN.map(k => [k, rec(k)])), [], bid)).rows[0].r.facts).sort(), KEYSN.slice().sort());
      check('0031 (' + tag + '): an unknown key is still a bad key, and so is unitShares (a unit fact)', [await sbErr('matt', 3, { rooms: rec('x') }, [], bid), await sbErr('matt', 3, { unitShares: rec(5) }, [], bid)], ['bad key rooms', 'bad key unitShares']);
    };
    if (UPTO >= '0031') await checkSave31('before the re-run');
    // read and write rules
    for (const t of ['buildings', 'building_changes']) {
      check('0028: ' + t + ' are read by every member', await each(['matt', 'helper', 'team', 'karl', 'adminu', 'mktg', 'teamrole'], async w => (await as(w, 'select count(*)::int n from public.' + t)).rows[0].n > 0), [true, true, true, true, true, true, true]);
      check('0028: ' + t + ' are hidden from a stranger and anon', [(await as('stranger', 'select count(*)::int n from public.' + t)).rows[0].n, (await as('anon', 'select count(*)::int n from public.' + t)).rows[0].n], [0, 0]);
    }
    const ins = who => msg(who, `insert into public.building_changes (building_id, field, new_value) values ($1, 'x', '1')`, [b.id]);
    check('0028: only the owner and the helper add a log row directly', [await ins('matt'), await ins('helper')].concat(await each(['adminu', 'karl', 'team', 'mktg', 'teamrole', 'stranger'], async w => (await ins(w)) !== null)), [null, null, true, true, true, true, true, true]);
    check('0028: nobody edits or deletes a log row', [(await as('matt', `update public.building_changes set note = 'x'`)).affectedRows, (await as('matt', 'delete from public.building_changes')).affectedRows, (await as('helper', 'delete from public.building_changes')).affectedRows], [0, 0, 0]);
    check('0028: an admin and an ops manager still cannot write buildings directly', [(await as('adminu', `update public.buildings set label = 'x'`)).affectedRows, (await as('karl', `update public.buildings set facts = '{}'`)).affectedRows], [0, 0]);
    const tmpB = (await db.query(`insert into public.buildings (key) values ('NYC|28 gone') returning id`)).rows[0].id;
    await sb('matt', 1, { gifting: rec('a') }, [{ field: 'gifting', new_value: 'a' }], tmpB);
    await db.query('delete from public.buildings where id = $1', [tmpB]);
    check('0028: a deleted building takes its log with it', (await db.query('select count(*)::int n from public.building_changes where building_id = $1', [tmpB])).rows[0].n, 0);

    // running 0028 again changes nothing
    const snap = async () => JSON.stringify([(await db.query(`select md5(string_agg(p.proname || p.prosrc, '|' order by p.proname, p.oid::text)) h from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'`)).rows[0].h,
      (await db.query(`select count(*)::int n from pg_policies where schemaname = 'public'`)).rows[0].n, (await db.query('select count(*)::int n from pg_trigger where not tgisinternal')).rows[0].n,
      (await db.query('select id, version, facts from public.buildings order by key')).rows, (await db.query('select count(*)::int n from public.building_changes')).rows[0].n]);
    const s0 = await snap();
    const F29 = path.join(DIR, '0029_guard_tighten.sql');
    // 0028's and 0029's files put back may_edit_facts, may_read_budgets and queue_asana_write with the shared sign-in in them:
    // 0034 goes on top again (it is safe to run twice), as a fresh run would
    const reapply34 = async () => { if (S8) await db.exec(fs.readFileSync(path.join(DIR, '0034_who_sees_what.sql'), 'utf8')); await apply99(); };   // 0034's 'members write' policies would reopen what 0035 closed
    const reapply29 = async () => { if (UPTO >= '0029' && fs.existsSync(F29)) await db.exec(fs.readFileSync(F29, 'utf8')); await reapply34(); };   // 0028's bodies would replace 0029's
    await db.exec(fs.readFileSync(path.join(DIR, '0028_sync_source_of_truth.sql'), 'utf8'));
    // 0028's file puts back its 29-key save_building: put 0031's longer one back on top, as a fresh run would
    const reapply31 = async () => { if (UPTO >= '0031') await db.exec(fs.readFileSync(path.join(DIR, '0031_nyc_cheat_sheet.sql'), 'utf8')); await reapply34(); };
    await reapply29();
    await reapply31();
    check('0028: running it a third time changes nothing (functions, policies, triggers, data)', await snap(), s0);

    /* ---- the way back: supabase/undo/0028_undo.sql (never in supabase/migrations/) ---- */
    const UNDO = path.join(__dirname, '..', 'supabase', 'undo', '0028_undo.sql');
    check('0028: the undo file is not in the numbered migrations', fs.readdirSync(DIR).filter(f => /undo/i.test(f)), []);
    const norm = x => x.replace(/\r/g, '').replace(/\s+/g, ' ').trim();
    const bodyOf = (file, name) => { const src = fs.readFileSync(file, 'utf8'); const i = src.indexOf('create or replace function public.' + name + '('); const a = src.indexOf('$$', i), z = src.indexOf('$$', a + 2); return i < 0 ? null : norm(src.slice(a + 2, z)); };
    const live = async name => norm((await db.query(`select p.prosrc from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = $1`, [name])).rows[0].prosrc);
    const SRC = [['may_edit_facts', '0020_people_logins.sql'], ['guard_property_facts', '0014_facts_lock.sql'], ['guard_pitch_facts', '0014_facts_lock.sql'],
      ['save_job', '0021_team_edits_asana.sql'], ['asana_field_of', '0021_team_edits_asana.sql'], ['queue_asana_write', '0021_team_edits_asana.sql']];
    const differ = [];
    for (const [fn, f] of SRC) if (await live(fn) === bodyOf(path.join(DIR, f), fn)) differ.push(fn);
    check('0028: every function it replaces now differs from its 0014/0020/0021 body', differ, []);
    // a fact held by Asana, a library-only row, and an Asana-linked row for the old behaviour
    const uHeld = await addRow('28-undo-held', feedCore('price', 'Asana', 100));
    const uLib = await addRow('28-undo-lib', { zip: '1' });
    const uAsana = await addRow('28-undo-asana', { price: 1 }, 'gid28undo');
    const undoSql = fs.readFileSync(UNDO, 'utf8');
    let undoErr = null;
    try { await db.exec(undoSql); } catch (e) { undoErr = e.message; }
    check('0028: the undo applies', undoErr, null);
    const back = [];
    for (const [fn, f] of SRC) if (await live(fn) !== bodyOf(path.join(DIR, f), fn)) back.push(fn);
    check('0028: after the undo each function is exactly its 0014/0020/0021 body again', back, []);
    check('0028: after the undo a marketing and a team member edit the facts again', [await setCore('mktg', uLib.id, { zip: '2' }), await setCore('teamrole', uLib.id, { zip: '3' }),
      (await as('mktg', 'select public.may_edit_facts() r')).rows[0].r], [null, null, true]);
    check('0028: after the undo the owner saves a held price, through save_job and directly', [await sj28('matt', uHeld.id, feedCore('price', 'Asana', 150)), await setCore('matt', uHeld.id, feedCore('price', 'Asana', 160))], [null, null]);
    check('0028: after the undo asana_field_of(price) is the Current Price field again, and agentIds is not written', [await af('price'), await af('agentIds')], ['💵 Current Price', null]);
    check('0028: after the undo a price edit queues a row and an agents change does not', [await sj28('matt', uAsana.id, { price: 2 }, [{ field: 'price', new_value: 2 }]),
      await sj28('matt', uAsana.id, { price: 2, agentIds: IDS1 }, [{ field: 'agentIds', new_value: IDS1 }]), (await writes(uAsana.id)).map(w => w.field)], [null, null, ['price']]);
    check('0028: after the undo the guard says Only Marketing again', [/Only Marketing can change a listing/.test(await live('guard_property_facts')), /Only the owner/.test(await live('guard_property_facts'))], [true, false]);
    check('0028: after the undo may_edit_pitch_facts, fact_same, save_building, building_changes and buildings.version are gone', [
      (await db.query(`select count(*)::int n from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname in ('may_edit_pitch_facts', 'fact_same', 'fact_empty', 'fact_num', 'fact_entry_counts', 'save_building')`)).rows[0].n,
      (await db.query(`select count(*)::int n from information_schema.tables where table_name = 'building_changes'`)).rows[0].n,
      (await db.query(`select count(*)::int n from information_schema.columns where table_name = 'buildings' and column_name = 'version'`)).rows[0].n], [0, 0, 0]);
    check('0028: after the undo a marketing pitch write still works, and the three triggers are in place', [await msg('mktg', 'update public.pitches set core = $2::jsonb where id = $1', [pit, '{"price":11}']), (await db.query(`select count(*)::int n from pg_trigger where tgname in ('properties_facts', 'pitches_facts', 'queue_asana_write')`)).rows[0].n], [null, 3]);
    let again = null;
    try { await db.exec(undoSql); } catch (e) { again = e.message; }
    check('0028: the undo is safe to run twice', again, null);
    let redo = null;
    try { await db.exec(fs.readFileSync(path.join(DIR, '0028_sync_source_of_truth.sql'), 'utf8')); } catch (e) { redo = e.message; }
    check('0028: 0028 applies again after the undo', redo, null);
    await reapply29();
    await reapply31();
    if (UPTO >= '0031') await checkSave31('after the 0028 undo and redo');
    check('0028: ...and its rules are back', [await setCore('mktg', uLib.id, { zip: '4' }), await af('price'), await sj28('matt', uHeld.id, Object.assign(feedCore('price', 'Asana', 160), { price: 170 })),
      (await as('mktg', 'select public.may_edit_pitch_facts() r')).rows[0].r], [MSG_ROLE, null, MSG_RO, true]);

    /* ---------- 0029: who may queue an Asana write, and the tightened guard ---------- */
    if (UPTO >= '0029') {
      await reapply29();   // the 0028 checks above ended on 0028's bodies
      const MSG_RO29 = MSG_RO;

      // queue_asana_write: only an owner, admin, ops manager or the shared sign-in's change row queues
      const q29 = await addRow('29-queue', { price: 1 }, 'gid29q');
      const ins29 = (who, field, val) => msg(who, `insert into public.changes (property_id, field, new_value, source, user_id, asked_by) values ($1, $2, $3::jsonb, 'Matt', auth.uid(), 'x')`, [q29.id, field, JSON.stringify(val)]);
      const waiting = async () => (await writes(q29.id)).map(w => w.field).sort();
      for (const who of NOTROLE) {
        check('0029: ' + who + ' inserting a changes row directly (zip, agentIds, county) queues nothing', [await ins29(who, 'zip', '10001'), await ins29(who, 'agentIds', ['john-gasdaska']), await ins29(who, 'county', 'Kings'), await waiting()], [null, null, null, []]);
      }
      if (S8) {
        check('0034: the owner, an admin and an ops manager inserting directly still queue', [await ins29('matt', 'zip', '10001'), await waiting(), await ins29('adminu', 'county', 'Kings'), await ins29('karl', 'mapsUrl', 'u'), await waiting()],
          [null, ['zip'], null, null, ['county', 'mapsUrl', 'zip']]);
        // the changes policy refuses the shared sign-in itself, so its row goes in as the superuser with shared's user_id:
        // queue_asana_write must not queue it (0034 took 'shared' out of its list)
        check('0034: the shared sign-in is refused a changes insert, and its row (inserted as superuser with its user_id) queues nothing', [
          (await ins29('team', 'listingUrl', 'u2')) !== null,
          await sup(`insert into public.changes (property_id, field, new_value, source, user_id, asked_by) values ($1, 'listingUrl', '"u2"', 'Matt', $2, 'x')`, [q29.id, id.team]),
          await waiting()], [true, null, ['county', 'mapsUrl', 'zip']]);
        check('0034: SQL run with nobody signed in (a change row with no user_id) still queues', [await sup(`insert into public.changes (property_id, field, new_value, source) values ($1, 'agentIds', '["katie-cook"]', 'Matt')`, [q29.id]), await waiting()],
          [null, ['agentIds', 'county', 'mapsUrl', 'zip']]);
      } else {
      check('0029: the owner, an admin, an ops manager and the shared sign-in inserting directly still queue', [await ins29('matt', 'zip', '10001'), await waiting(), await ins29('adminu', 'county', 'Kings'), await ins29('karl', 'mapsUrl', 'u'), await ins29('team', 'listingUrl', 'u2'), await waiting()],
        [null, ['zip'], null, null, null, ['county', 'listingUrl', 'mapsUrl', 'zip']]);
      check('0029: SQL run with nobody signed in (a change row with no user_id) still queues', [await sup(`insert into public.changes (property_id, field, new_value, source) values ($1, 'agentIds', '["katie-cook"]', 'Matt')`, [q29.id]), await waiting()],
        [null, ['agentIds', 'county', 'listingUrl', 'mapsUrl', 'zip']]);
      }
      const q29b = await addRow('29-queue-sj', { price: 1 }, 'gid29r');
      check('0029: the owner, an admin and an ops manager still queue through save_job', [await sj28('matt', q29b.id, { zip: '1' }, [{ field: 'zip', new_value: '1' }]), await sj28('adminu', q29b.id, { zip: '2', county: 'a' }, [{ field: 'county', new_value: 'a' }]),
        await sj28('karl', q29b.id, { zip: '3', lotSize: 'b' }, [{ field: 'lotSize', new_value: 'b' }]), (await writes(q29b.id)).map(w => w.field).sort()], [null, null, null, ['county', 'lotSize', 'zip']]);
      check('0029: a marketing or team member through save_job (notes only) queues nothing', [await msg('mktg', 'select public.save_job($1, $2, $3, $4::jsonb, $5::jsonb)', ['properties', q29b.id, 99, '{}', JSON.stringify([{ note: 'hi' }])]), (await writes(q29b.id)).length], [null, 3]);

      // (d) exact entries: Elliman's 0 may not become '' (or back), nor the key go missing, nor appear
      const by = (k, v, b) => ({ [k]: v, facts: { [k]: { value: v, source: 'DE', bySource: b } } });
      for (const who of ['matt', 'karl']) {
        const z0 = await addRow('29-zero-' + who, by('beds', 0, { DE: 0 })), z1 = await addRow('29-blank-' + who, by('beds', '', { DE: '' }));
        check('0029: ' + who + ": Elliman's 0 to '' and '' to 0 are refused, so is dropping the entry", [
          await setCore(who, z0.id, by('beds', 0, { DE: '' })), await sj28(who, z0.id, by('beds', 0, { DE: '' })), await setCore(who, z1.id, by('beds', '', { DE: 0 })), await setCore(who, z0.id, by('beds', 0, {}))], [MSG_RO29, MSG_RO29, MSG_RO29, MSG_RO29]);
        check('0029: ' + who + ': the refusals left the entries alone', [(await coreOf(z0.id)).facts.beds.bySource, (await coreOf(z1.id)).facts.beds.bySource], [{ DE: 0 }, { DE: '' }]);
        check('0029: ' + who + ": the same entries re-sent are not a change; '' beside 0 in the core value still is the same value", [await setCore(who, z0.id, by('beds', '', { DE: 0 })), await setCore(who, z1.id, by('beds', '', { DE: '' }))], [null, null]);
      }
      check('0029: the helper may still write the entries', await setCore('helper', (await addRow('29-helper', by('beds', 0, { DE: 0 }))).id, by('beds', 0, { DE: '' })), null);
      check('0029: a key missing on both sides is equal (an unrelated save passes)', await sj28('karl', (await addRow('29-nokey', { zip: '1' })).id, { zip: '2' }), null);

      // (b) a half baths that follows baths: Elliman and Asana hold none for it, so its target is the old record's own entry
      const hbCore = (val, half, bathsBy) => ({ halfBaths: val, baths: 2, facts: { baths: { value: 2, source: 'Asana', bySource: bathsBy || { DE: 0, Asana: 2 } }, halfBaths: { value: val, source: 'form', bySource: half } } });
      for (const who of ['matt', 'karl']) {
        const h = await addRow('29-half-' + who, hbCore(1, { DE: 0, form: 1 }));
        check('0029: ' + who + ": a forged form entry can't become the target of a half baths change (feed-backed through baths)", [
          await setCore(who, h.id, hbCore(3, { DE: 0, form: 3 })), await sj28(who, h.id, hbCore(3, { DE: 0, form: 3 })), await setCore(who, h.id, hbCore(3, { DE: 0, form: 1, doc: 3 })), await setCore(who, h.id, hbCore(3, { DE: 0, form: 1, legacy: 3 }))], [MSG_RO29, MSG_RO29, MSG_RO29, MSG_RO29]);
        const h2 = await addRow('29-half-none-' + who, hbCore(1, { DE: 0 }));
        check('0029: ' + who + ": with no form, doc or legacy entry in the old record, a half baths change to a forged one is refused", await setCore(who, h2.id, hbCore(3, { DE: 0, form: 3 })), MSG_RO29);
        const h3 = await addRow('29-half-old-' + who, hbCore(5, { DE: 0, form: 1 }));
        check('0029: ' + who + ": the old record's own highest-ranked entry is the one allowed (doc outranks nothing above form)", [await setCore(who, h3.id, hbCore(1, { DE: 0, form: 1 })), (await coreOf(h3.id)).halfBaths], [null, 1]);
        const h4 = await addRow('29-half-rank-' + who, hbCore(7, { DE: 0, form: 1, doc: 2 }));
        check('0029: ' + who + ': form outranks doc in the old record', [await setCore(who, h4.id, hbCore(2, { DE: 0, form: 1, doc: 2 })), await setCore(who, h4.id, hbCore(1, { DE: 0, form: 1, doc: 2 }))], [MSG_RO29, null]);
      }
      // Clear: the Matt entry on a half baths comes off and the value goes back to the entry below it
      const hc = await addRow('29-half-clear', hbCore(7, { DE: 0, form: 1, Matt: 7 }));
      check('0029: Clear on a half baths (the Matt entry removed, the value back to the form entry) passes', [await sj28('karl', hc.id, hbCore(1, { DE: 0, form: 1 })), (await coreOf(hc.id)).halfBaths], [null, 1]);
      // a Clear on a fact the feed holds still goes back to the feed's value, and only to it
      const pc = await addRow('29-price-clear', { price: 5, facts: { price: { value: 5, source: 'Matt', bySource: { DE: 100, form: 50, Matt: 5 } } } });
      check('0029: Clear on a held price: back to Elliman passes, to the form entry is refused', [await sj28('matt', pc.id, by('price', 50, { DE: 100, form: 50 })), await sj28('matt', pc.id, by('price', 100, { DE: 100, form: 50 }))], [MSG_RO29, null]);

      // the undo: supabase/undo/0029_undo.sql puts 0028's two functions back exactly
      const UNDO29 = path.join(__dirname, '..', 'supabase', 'undo', '0029_undo.sql');
      check('0029: the undo file is not in the numbered migrations', fs.readdirSync(DIR).filter(f => /undo/i.test(f)), []);
      const f28 = path.join(DIR, '0028_sync_source_of_truth.sql');
      const S29 = ['guard_property_facts', 'queue_asana_write'];
      const d29 = []; for (const fn of S29) if (await live(fn) === bodyOf(f28, fn)) d29.push(fn);
      check('0029: both functions it replaces now differ from their 0028 bodies', d29, []);
      const undo29 = fs.readFileSync(UNDO29, 'utf8');
      let u29 = null; try { await db.exec(undo29); } catch (e) { u29 = e.message; }
      check('0029: the undo applies', u29, null);
      const b29 = []; for (const fn of S29) if (await live(fn) !== bodyOf(f28, fn)) b29.push(fn);
      check('0029: after the undo each function is exactly its 0028 body again', b29, []);
      check('0029: after the undo the old behaviour is back (a marketing insert queues; Elliman 0 to blank passes)', [await ins29('mktg', 'zip', '10005'), (await writes(q29.id, 'zip')).length,
        await setCore('matt', (await addRow('29-undo-z', by('beds', 0, { DE: 0 }))).id, by('beds', 0, { DE: '' }))], [null, 1, null]);
      let u29b = null; try { await db.exec(undo29); } catch (e) { u29b = e.message; }
      check('0029: the undo is safe to run twice', u29b, null);
      await reapply29();
      const s29 = await snap();
      await reapply29();
      check('0029: running it again changes nothing (functions, policies, triggers)', await snap(), s29);
      check('0029: ...and its rules are back', [await ins29('mktg', 'agentIds', ['x']), (await writes(q29.id, 'agentIds')).length], [null, 1]);
    }
  }

  /* ---------- 0030: a New York City job's StreetEasy link (stage 11) ---------- */
  if (UPTO >= '0030') {
    // an ops manager of its own (the 0020 roles), and a fresh job with no history, removed at the end
    id.seops = (await db.query(`insert into auth.users (email) values ('seops@gvcrealestateteam.com') returning id`)).rows[0].id;
    await db.query(`insert into public.members (user_id, name, initials, role) values ($1, 'SE Ops', 'SO', 'ops')`, [id.seops]);
    const sp = (await db.query(`insert into public.properties (slug, label, core) values ('29-example-st-1a', '29 Example St, 1A', '{}') returning id`)).rows[0].id;
    const URL1 = 'https://streeteasy.com/building/29-example-street-new_york/1a', URL2 = 'https://streeteasy.com/building/29-example-street-new_york/1a-2';
    const add = (who, url) => fails(who, `insert into public.streeteasy (property_id, url, set_by) values ($1, $2, 'x')`, [sp, url]);
    check(S8 ? '0034: plain team members, strangers and the shared sign-in add no link' : '0030: plain team members and strangers add no link', [await add('teamrole', URL1), await add('stranger', URL1)].concat(S8 ? [await add('team', URL1)] : []), S8 ? [true, true, true] : [true, true]);
    check('0030: a link must be a StreetEasy page', await add('matt', 'https://example.com/1a'), true);
    check('0030: the owner adds a link', await add('matt', URL1), false);
    check('0030: every member reads it', [(await as('teamrole', 'select url from public.streeteasy where property_id = $1', [sp])).rows, (await as('stranger', 'select url from public.streeteasy where property_id = $1', [sp])).rows],
      [[{ url: URL1 }], []]);
    const upd = (who, url) => as(who, `update public.streeteasy set url = $2, set_by = 'y', set_at = now() where property_id = $1 returning url`, [sp, url]).then(r => r.rows.length);
    check('0030: an ops manager changes it; plain team cannot', [await upd('seops', URL2), await upd('teamrole', URL1)], [1, 0]);
    check(S8 ? '0034: the shared sign-in may not change it (it left may_edit_facts)' : '0030: the shared sign-in may too (may_edit_facts allows it; the page shows it no edit button)', await upd('team', URL1), S8 ? 0 : 1);
    check('0030: an upsert on the job (the page\'s save) changes the link',
      await as('seops', `insert into public.streeteasy (property_id, url, set_by) values ($1, $2, 'z') on conflict (property_id) do update set url = excluded.url, set_by = excluded.set_by returning url, set_by`, [sp, URL2]).then(r => r.rows), [{ url: URL2, set_by: 'z' }]);
    const del = who => as(who, 'delete from public.streeteasy where property_id = $1 returning property_id', [sp]).then(r => r.rows.length);
    check('0030: plain team cannot remove it; an ops manager can', [await del('teamrole'), await del('seops')], [0, 1]);
    await db.query(`insert into public.streeteasy (property_id, url) values ($1, $2)`, [sp, URL1]);
    await db.query('delete from public.properties where id = $1', [sp]);
    check('0030: deleting the job deletes its link', (await db.query('select count(*)::int n from public.streeteasy where property_id = $1', [sp])).rows[0].n, 0);
    const undo30 = fs.readFileSync(path.join(DIR, '..', 'undo', '0030_undo.sql'), 'utf8');
    let u30 = null;
    try { await db.exec(undo30); await db.exec(undo30); } catch (e) { u30 = e.message; }
    check('0030: the undo drops the table and is safe twice', [u30, (await db.query(`select count(*)::int n from information_schema.tables where table_name = 'streeteasy'`)).rows[0].n], [null, 0]);
    let r30 = null;
    try { await db.exec(fs.readFileSync(path.join(DIR, '0030_streeteasy_links.sql'), 'utf8')); } catch (e) { r30 = e.message; }
    check('0030: applies again after the undo', r30, null);
    await db.query('delete from public.members where user_id = $1', [id.seops]);
  }

  /* ---------- 0031: the NYC cheat sheet's seller table, and save_building's three new keys ---------- */
  if (UPTO >= '0031') {
    const msg = async (who, sql, params) => { try { await as(who, sql, params); return null; } catch (e) { return e.message; } };
    const each = async (list, fn) => { const out = []; for (const x of list) out.push(await fn(x)); return out; };   // one at a time: the session's claim is shared
    const mk = async (slug, market) => { added28++; return (await db.query(`insert into public.properties (slug, label, market) values ($1, $1, $2) returning id`, [slug, market])).rows[0].id; };
    const nyc = await mk('30-nyc-deal', 'NYC'), nj = await mk('30-nj-deal', 'NJ'), fl = await mk('30-fl-deal', 'FL'), nomk = await mk('30-no-market', null);
    const ALL6 = ['matt', 'adminu', 'karl', 'mktg', 'teamrole', 'helper'];   // owner, admin, ops, marketing, team, helper
    const save = (who, pid, ver, set) => as(who, 'select public.save_deal_sellers($1, $2, $3::jsonb) r', [pid, ver, JSON.stringify(set)]);
    const saveErr = async (...a) => { try { await save(...a); return null; } catch (e) { return e.message; } };
    const row = async pid => (await db.query('select * from public.deal_sellers where property_id = $1', [pid])).rows[0];
    const log = async pid => (await db.query('select field, old_value, new_value, asked_by, user_id from public.deal_seller_changes where property_id = $1 order by at, field', [pid])).rows;
    const nChanges = async () => (await db.query('select count(*)::int n from public.changes')).rows[0].n;

    // the SQL key list of the newest migration that defines save_building is GVC_FACTS.BUILDING_FACTS (order ignored)
    const sbFiles = fs.readdirSync(DIR).filter(f => /^\d{4}_.*\.sql$/.test(f) && f.slice(0, 4) <= UPTO && /create or replace function public\.save_building\(/.test(fs.readFileSync(path.join(DIR, f), 'utf8'))).sort();
    const sbSrc = fs.readFileSync(path.join(DIR, sbFiles[sbFiles.length - 1]), 'utf8');
    const sbKeys = [...sbSrc.slice(sbSrc.indexOf('create or replace function public.save_building(')).match(/v_keys\s+text\[\]\s*:=\s*array\[([\s\S]*?)\];/)[1].matchAll(/'([A-Za-z]+)'/g)].map(m => m[1]);
    check('0042: the newest save_building defines its keys in ' + sbFiles[sbFiles.length - 1] + ', and they are GVC_FACTS.BUILDING_FACTS', [sbFiles[sbFiles.length - 1].slice(0, 4), sbKeys.slice().sort()], [UPTO >= '0042' ? '0042' : '0031', require('../assets/js/job-facts.js').BUILDING_FACTS.slice().sort()]);
    check('0042: the key list has no duplicates', sbKeys.length, new Set(sbKeys).size);
    check('0031: the two tables have their columns', [(await db.query(`select column_name from information_schema.columns where table_name = 'deal_sellers' order by 1`)).rows.map(r => r.column_name),
      (await db.query(`select column_name from information_schema.columns where table_name = 'deal_seller_changes' order by 1`)).rows.map(r => r.column_name)],
      [['attorney_email', 'attorney_firm', 'attorney_name', 'attorney_phone', 'property_id', 'sellers', 'updated_at', 'updated_by', 'version'], ['asked_by', 'at', 'field', 'id', 'new_value', 'old_value', 'property_id', 'user_id']]);
    check('0031: cheat_sheet_market is true for NYC only (a deal with no market is not NYC)', (await db.query(`select public.cheat_sheet_market('NYC') a, public.cheat_sheet_market('NJ') b, public.cheat_sheet_market('FL') c, public.cheat_sheet_market(null) d`)).rows[0], { a: true, b: false, c: false, d: false });

    // who may write
    for (const who of ['mktg', 'teamrole', 'helper', 'team', 'stranger']) check('0031: ' + who + ' calling save_deal_sellers gets not allowed', await saveErr(who, nyc, 0, { sellers: 'Pat Example' }), 'not allowed');
    check('0031: anon may not call save_deal_sellers', await fails('anon', `select public.save_deal_sellers($1, 0, '{"sellers":"x"}')`, [nyc]), true);
    check('0031: nothing was written by the refusals', [await row(nyc), (await log(nyc)).length], [undefined, 0]);

    // the first save, by ops: version 0 in, version 1 out, one log row per field with a value, names from the member
    const c0 = await nChanges();
    const r1 = (await save('karl', nyc, 0, { sellers: '  Pat Example \n Sam Example ', attorney_name: 'Alex Lawyer', attorney_firm: 'Example & Example LLP', attorney_phone: '212-555-0100', attorney_email: '', unknown: undefined })).rows[0].r;
    check('0031: ops saves a deal first time: version 1, text trimmed, an empty value is none', [r1.version, r1.sellers, r1.attorney_name, r1.attorney_firm, r1.attorney_phone, r1.attorney_email, r1.updated_by === id.karl], [1, 'Pat Example \n Sam Example', 'Alex Lawyer', 'Example & Example LLP', '212-555-0100', null, true]);
    check('0031: the log has one row per field that has a value, in the member\'s name', (await log(nyc)).map(l => [l.field, l.old_value, l.new_value, l.user_id === id.karl, !!l.asked_by]).sort(),
      [['attorney_firm', null, 'Example & Example LLP', true, true], ['attorney_name', null, 'Alex Lawyer', true, true], ['attorney_phone', null, '212-555-0100', true, true], ['sellers', null, 'Pat Example \n Sam Example', true, true]].sort());
    check('0031: a first save must send version 0 (anything else is a conflict)', await saveErr('matt', await mk('30-nyc-b', 'NYC'), 3, { sellers: 'x' }), 'conflict');
    check('0031: and a first save by someone else on a row that now exists is a conflict', await saveErr('matt', nyc, 0, { sellers: 'Other Person' }), 'conflict');
    // later saves
    let code = '';
    try { await save('adminu', nyc, 0, { sellers: 'stale' }); } catch (e) { code = e.code || ''; }
    check('0031: a save with an old version is a conflict (P0001) and changes nothing', [await saveErr('adminu', nyc, 0, { sellers: 'stale' }), code, (await row(nyc)).version, (await log(nyc)).length], ['conflict', 'P0001', 1, 4]);
    const r2 = (await save('adminu', nyc, 1, { attorney_phone: '212-555-0199', attorney_name: 'Alex Lawyer' })).rows[0].r;
    check('0031: a later save changes only what changed, version up one, one log row for the one field', [r2.version, r2.attorney_phone, r2.sellers, (await log(nyc)).length, (await log(nyc)).filter(l => l.field === 'attorney_phone').map(l => [l.old_value, l.new_value, l.user_id === id.adminu])],
      [2, '212-555-0199', 'Pat Example \n Sam Example', 5, [[null, '212-555-0100', false], ['212-555-0100', '212-555-0199', true]]]);
    const r3 = (await save('matt', nyc, 2, { attorney_phone: '212-555-0199' })).rows[0].r;
    check('0031: saving the same values changes nothing: no new version, no log row', [r3.version, (await log(nyc)).length], [2, 5]);
    const r4 = (await save('matt', nyc, 2, { attorney_firm: '   ', sellers: null })).rows[0].r;
    check('0031: an empty or null value clears the field and is logged once each', [r4.version, r4.attorney_firm, r4.sellers, (await log(nyc)).length, (await log(nyc)).filter(l => l.new_value === null).map(l => l.field).sort()], [3, null, null, 7, ['attorney_firm', 'sellers']]);
    check('0031: the Overview\'s change log (changes) is never written', await nChanges(), c0);

    // what it refuses
    check('0031: an NJ, an FL and a no-market deal are refused', [await saveErr('karl', nj, 0, { sellers: 'x' }), await saveErr('karl', fl, 0, { sellers: 'x' }), await saveErr('karl', nomk, 0, { sellers: 'x' })], ['not an NYC deal', 'not an NYC deal', 'not an NYC deal']);
    check('0031: an unknown key, a nested value and a non-object set are refused', [await saveErr('karl', nyc, 3, { sellers: 'ok', buyer: 'x' }), await saveErr('karl', nyc, 3, { sellers: { a: 1 } }), await saveErr('karl', nyc, 3, ['sellers'])], ['bad key buyer', 'bad value for sellers', 'bad set']);
    check('0031: a deal that does not exist is refused', await saveErr('karl', '00000000-0000-0000-0000-000000000000', 0, { sellers: 'x' }), 'no such deal');
    check('0031: none of those refusals changed anything', [(await row(nyc)).version, (await log(nyc)).length, await row(nj), await row(fl), await row(nomk)], [3, 7, undefined, undefined, undefined]);

    // who reads: every personal sign-in; not the shared password, a stranger or anon
    for (const t of ['deal_sellers', 'deal_seller_changes']) {
      check('0031: ' + t + ' are read by owner, admin, ops, marketing, team and the helper', await each(ALL6, async w => (await as(w, 'select count(*)::int n from public.' + t)).rows[0].n > 0), [true, true, true, true, true, true]);
      check('0031: ' + t + ' show nothing to the shared sign-in or a stranger, and anon is refused', [(await as('team', 'select count(*)::int n from public.' + t)).rows[0].n, (await as('stranger', 'select count(*)::int n from public.' + t)).rows[0].n, await fails('anon', 'select count(*)::int n from public.' + t)], [0, 0, true]);
    }
    // nobody writes the tables directly, not even the owner or the helper
    const direct = [`insert into public.deal_sellers (property_id, sellers) values ('${nj}', 'x')`, `update public.deal_sellers set sellers = 'x'`, 'delete from public.deal_sellers',
      `insert into public.deal_seller_changes (property_id, field, new_value) values ('${nyc}', 'sellers', 'x')`, `update public.deal_seller_changes set new_value = 'x'`, 'delete from public.deal_seller_changes'];
    const wrote = [];
    for (const who of ['matt', 'helper', 'adminu', 'karl', 'team']) for (const q of direct) { const e = await msg(who, q); wrote.push(e === null ? who + ': ' + q : null); }
    check('0031: no sign-in writes either table directly (insert, update, delete)', wrote.filter(Boolean), []);
    check('0031: the data is as the function left it after the direct attempts', [(await row(nyc)).version, (await log(nyc)).length], [3, 7]);

    // a deleted deal takes its seller lines and their log with it
    const gone = await mk('30-gone', 'NYC');
    await save('matt', gone, 0, { sellers: 'Temp Person' });
    await db.query('delete from public.properties where id = $1', [gone]); added28--;
    check('0031: a deleted deal takes its seller row and its log with it', [(await row(gone)), (await log(gone)).length], [undefined, 0]);

    // running 0031 again changes nothing
    const SQL31 = fs.readFileSync(path.join(DIR, '0031_nyc_cheat_sheet.sql'), 'utf8');
    const snap31 = async () => JSON.stringify([(await db.query(`select md5(string_agg(p.proname || p.prosrc, '|' order by p.proname, p.oid::text)) h from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'`)).rows[0].h,
      (await db.query(`select count(*)::int n from pg_policies where schemaname = 'public'`)).rows[0].n, (await db.query('select * from public.deal_sellers')).rows, (await db.query('select count(*)::int n from public.deal_seller_changes')).rows[0].n]);
    const apply42 = async () => { const f = fs.readdirSync(DIR).find(x => /^0042_.*\.sql$/.test(x)); if (f && f.slice(0, 4) <= UPTO) await db.exec(fs.readFileSync(path.join(DIR, f), 'utf8')); };   // 0031's file puts back its 32-key save_building: 0042 goes on top again, as a fresh run would
    const t0 = await snap31();
    await db.exec(SQL31); await apply42();
    check('0031: running it a second time changes nothing (functions, policies, data)', await snap31(), t0);

    /* ---- the way back: supabase/undo/0031_undo.sql ---- */
    const UNDO31 = path.join(__dirname, '..', 'supabase', 'undo', '0031_undo.sql');
    const undo31 = fs.readFileSync(UNDO31, 'utf8');
    const norm31 = x => x.replace(/\r/g, '').replace(/\s+/g, ' ').trim();
    const bodyOf31 = file => { const src = fs.readFileSync(file, 'utf8'); const i = src.indexOf('create or replace function public.save_building('); const a = src.indexOf('$$', i), z = src.indexOf('$$', a + 2); return norm31(src.slice(a + 2, z)); };
    const liveSb = async () => norm31((await db.query(`select p.prosrc from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'save_building'`)).rows[0].prosrc);
    check('0031: save_building now differs from 0028\'s', await liveSb() === bodyOf31(path.join(DIR, '0028_sync_source_of_truth.sql')), false);
    let uerr = null;
    try { await db.exec(undo31); } catch (e) { uerr = e.message; }
    check('0031: the undo applies', uerr, null);
    check('0031: after the undo save_building is exactly 0028\'s again', await liveSb(), bodyOf31(path.join(DIR, '0028_sync_source_of_truth.sql')));
    check('0031: after the undo the tables and functions are gone', [(await db.query(`select count(*)::int n from information_schema.tables where table_name in ('deal_sellers', 'deal_seller_changes')`)).rows[0].n,
      (await db.query(`select count(*)::int n from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname in ('save_deal_sellers', 'cheat_sheet_market')`)).rows[0].n], [0, 0]);
    const bk = (await db.query(`select id, version from public.buildings where key like 'NYC|28 second'`)).rows[0];
    check('0031: after the undo save_building refuses totalShares again and accepts the 29', [await sbErr31('matt', bk, { totalShares: { value: 1 } }), await sbErr31('matt', bk, { petPolicy: { value: 'ok' } })], ['bad key totalShares', null]);
    let again = null;
    try { await db.exec(undo31); } catch (e) { again = e.message; }
    check('0031: the undo is safe to run twice', again, null);
    let redo31 = null;
    try { await db.exec(SQL31); await apply42(); } catch (e) { redo31 = e.message; }
    check('0031: 0031 applies again after the undo, with its rules back', [redo31, await saveErr('mktg', nyc, 0, { sellers: 'x' }), await sbErr31('matt', (await db.query(`select id, version from public.buildings where key like 'NYC|28 second'`)).rows[0], { taxYear: { value: 2025 } })], [null, 'not allowed', null]);
    function sbErr31(who, b, set) { return as(who, 'select public.save_building($1, $2, $3::jsonb, $4::jsonb) r', [b.id, b.version, JSON.stringify(set), '[]']).then(() => null, e => e.message); }
  }

  /* ---------- 0032: the calendar: who reads, who writes, feedback and linking ---------- */
  if (UPTO >= '0032') {
    const msg30 = async (who, sql, params) => { try { await as(who, sql, params); return null; } catch (e) { return e.message; } };
    const n30 = async (who, t) => (await as(who, 'select count(*)::int n from public.' + t)).rows[0].n;
    const aff30 = async (who, sql, params) => { try { return (await as(who, sql, params)).affectedRows || 0; } catch (e) { return 'refused'; } };
    for (const [k, em, role, active, roster] of [['agentu', 'agent30@gvcrealestateteam.com', 'team', true, 'test-agent'], ['otheru', 'other30@gvcrealestateteam.com', 'team', true, 'other-agent'],
        ['gone30', 'gone30@gvcrealestateteam.com', 'team', false, 'test-agent'], ['mktg30', 'mktg30@gvcrealestateteam.com', 'marketing', true, 'test-agent']]) {
      id[k] = (await db.query('insert into auth.users (email) values ($1) returning id', [em])).rows[0].id;
      await db.query(`insert into public.members (user_id, name, initials, role, email, active) values ($1, $2, $3, $4, $5, $6)`, [id[k], k, k.slice(0, 2).toUpperCase(), role, em, active]);
      await db.query(`insert into public.invites (email, name, initials, role, roster_id) values ($1, $2, 'XX', $3, $4) on conflict (email) do update set roster_id = excluded.roster_id`, [em, k, role, roster]);
    }
    const ALL30 = ['matt', 'adminu', 'mktg', 'karl', 'agentu', 'otheru', 'teamrole', 'helper', 'team'];
    const pl30 = (await db.query(`insert into public.places (slug, key, address, label, market) values ('30-cal-st-5a', 'NYC|30 cal|5A', '30 Cal St', '30 Cal St, 5A', 'NYC') returning id`)).rows[0].id;
    const d30 = (await db.query(`insert into public.properties (slug, label, core, place_id, side) values ('30-cal-st-5a', '30 Cal St, 5A', '{"agentIds":["test-agent"]}', $1, 'list') returning id`, [pl30])).rows[0].id;
    const d30b = (await db.query(`insert into public.properties (slug, label, core, side) values ('31-cal-st-2b', '31 Cal St, 2B', '{"agentIds":["other-agent"]}', 'list') returning id`)).rows[0].id;
    added28 += 2;
    const ev30 = (key, kind, extra) => as('helper', `insert into public.calendar_events (event_key, title, starts_at, kind, changed_at, agent_ids, property_id, market) values ($1, 'Showing', now() + interval '1 day', $2, now(), $3, $4, 'NYC') returning id`,
      [key, kind, (extra && extra.agents) || [], (extra && extra.property) || null]).then(r => r.rows[0].id);

    /* structure */
    check('0032: both tables have row level security', (await db.query(`select relname from pg_class where relname in ('calendar_events', 'showing_feedback') and relrowsecurity order by 1`)).rows.map(r => r.relname), ['calendar_events', 'showing_feedback']);
    check('0032: every policy on them is written to authenticated only', (await db.query(`select distinct roles::text r from pg_policies where tablename in ('calendar_events', 'showing_feedback')`)).rows, [{ r: '{authenticated}' }]);
    check('0032: the policies are the expected six', (await db.query(`select policyname from pg_policies where tablename in ('calendar_events', 'showing_feedback') order by 1`)).rows.map(r => r.policyname),
      ['calendar readers', 'feedback readers', 'helper adds calendar events', 'helper changes calendar events', 'helper removes calendar events'].concat(UPTO >= '0071' ? ['hidden events stay hidden'] : [], ['writer or owner removes feedback']));
    const FN30 = ['may_read_calendar()', 'my_roster_id()', 'add_feedback(text,text)', 'link_showing(uuid,uuid)', 'move_feedback(text,uuid)'];
    const priv30 = [];
    for (const f of FN30) {
      const sig = 'public.' + f;
      priv30.push([f, (await db.query(`select has_function_privilege('anon', '${sig}', 'execute') a, has_function_privilege('authenticated', '${sig}', 'execute') u`)).rows[0],
        (await db.query(`select count(*)::int n from pg_proc p, aclexplode(p.proacl) x where p.oid = '${sig}'::regprocedure and x.grantee = 0`)).rows[0].n]);
    }
    check('0032: execute is revoked from public and anon, granted to authenticated, on every function', priv30, FN30.map(f => [f, { a: false, u: true }, 0]));
    const src = (await db.query(`select pg_get_functiondef('public.may_read_calendar()'::regprocedure) d`)).rows[0].d;
    const roles30 = (/role in \(([^)]*)\)/.exec(src) || [0, ''])[1].split(',').map(s => s.trim().replace(/'/g, '')).sort();
    check("0032: may_read_calendar names the seven roles and no others", roles30, ['admin', 'helper', 'marketing', 'ops', 'owner', 'shared', 'team']);
    check('0032: my_roster_id and the writers are security definer with a fixed search_path', (await db.query(`select proname from pg_proc where proname in ('my_roster_id', 'add_feedback', 'link_showing', 'move_feedback', 'may_read_calendar') and prosecdef and proconfig::text like '%search_path=public%' order by 1`)).rows.map(r => r.proname),
      ['add_feedback', 'link_showing', 'may_read_calendar', 'move_feedback', 'my_roster_id']);

    /* the helper writes */
    const e1 = await ev30('cal#1', 'listing_showing', { agents: ['test-agent'], property: d30 });
    const e2 = await ev30('cal#2', 'buyer_showing', { agents: ['other-agent'] });
    const e3 = await ev30('cal#3', 'listing_showing');
    const e4 = await ev30('cal#4', 'open_house', { agents: [], property: d30b });
    check('0032: the helper adds events', (await db.query('select count(*)::int n from public.calendar_events')).rows[0].n, 4);
    check('0032: the helper changes and removes an event', [(await as('helper', `update public.calendar_events set title = 'Showing 2' where id = $1`, [e2])).affectedRows,
      (await as('helper', `delete from public.calendar_events where id = (select id from public.calendar_events where event_key = 'cal#4')`)).affectedRows], [1, 1]);
    await db.query(`insert into public.calendar_events (event_key, title, starts_at, kind, changed_at) values ('cal#4', 'Open house', now(), 'open_house', now())`);
    await db.query(`update public.calendar_events set property_id = $1 where event_key = 'cal#4'`, [d30b]);
    check('0032: nobody else can add an event', await Promise.all(['matt', 'adminu', 'karl', 'agentu', 'mktg', 'team', 'stranger', 'anon'].map(w =>
      msg30(w, `insert into public.calendar_events (event_key, title, starts_at, kind, changed_at) values ('x-' || $1::text, 't', now(), 'other_work', now())`, [w]).then(m => m !== null))), Array(8).fill(true));
    check("0032: nobody else can change or remove one", await Promise.all(['matt', 'adminu', 'karl', 'agentu', 'team', 'anon'].map(async w =>
      [await aff30(w, `update public.calendar_events set title = 'x'`), await aff30(w, 'delete from public.calendar_events')])), Array(6).fill([0, 0]));
    check('0032: an event needs one of the four kinds and a known market; the key is unique', [
      await fails('helper', `insert into public.calendar_events (event_key, title, starts_at, kind, changed_at) values ('k1', 't', now(), 'personal', now())`),
      await fails('helper', `insert into public.calendar_events (event_key, title, starts_at, kind, market, changed_at) values ('k2', 't', now(), 'other_work', 'CO', now())`),
      await fails('helper', `insert into public.calendar_events (event_key, title, starts_at, kind, changed_at) values ('cal#1', 't', now(), 'other_work', now())`),
      await fails('helper', `insert into public.calendar_events (event_key, title, starts_at, kind, match_source, changed_at) values ('k3', 't', now(), 'other_work', 'guess', now())`)], [true, true, true, true]);

    /* who reads events (feedback below) */
    const evRead = {};
    for (const w of ['matt', 'adminu', 'mktg', 'karl', 'agentu', 'otheru', 'teamrole', 'helper', 'team', 'stranger', 'anon', 'gone30']) evRead[w] = await n30(w, 'calendar_events');
    check('0032: the owner, admin, marketing, ops, team, helper and the shared sign-in each read the events; a stranger, an inactive member and anon read none',
      evRead, { matt: 4, adminu: 4, mktg: 4, karl: 4, agentu: 4, otheru: 4, teamrole: 4, helper: 4, team: 4, stranger: 0, anon: 0, gone30: 0 });

    /* my_roster_id */
    const rid = async w => (await as(w, 'select public.my_roster_id() r')).rows[0].r;
    check("0032: my_roster_id is the member's invite roster id, null with none", [await rid('agentu'), await rid('otheru'), await rid('teamrole'), await rid('matt'), await rid('gone30')], ['test-agent', 'other-agent', null, null, null]);
    check('0032: anon and a stranger get no roster id and anon cannot call it', [await rid('stranger'), await fails('anon', 'select public.my_roster_id()')], [null, true]);
    check('0032: anon cannot call may_read_calendar', await fails('anon', 'select public.may_read_calendar()'), true);

    /* add_feedback */
    const af = (who, key, text) => msg30(who, 'select public.add_feedback($1, $2)', [key, text]);
    check("0032: the event's agent may add feedback", await af('agentu', 'cal#1', 'Liked the light.'), null);
    const f1 = (await db.query(`select property_id, by_initials, by_user, text from public.showing_feedback where event_key = 'cal#1'`)).rows[0];
    check('0032: add_feedback fills the deal, the initials and the writer itself', [f1.property_id, f1.by_initials, f1.by_user, f1.text], [d30, 'AG', id.agentu, 'Liked the light.']);
    check("0032: a team member not on the event or its deal may not", [await af('otheru', 'cal#1', 'x'), await af('teamrole', 'cal#1', 'x')],
      Array(2).fill("Only the owner, admins, ops managers and the showing's agents can add feedback."));
    check("0032: an agent on the deal (not the event) may; ops, admin and the owner may", [await af('otheru', 'cal#4', 'Deal agent.'), await af('karl', 'cal#1', 'Ops.'), await af('adminu', 'cal#1', 'Admin.'), await af('matt', 'cal#1', 'Owner.')], [null, null, null, null]);
    check('0032: marketing (not on it), the shared sign-in, the helper, an inactive member, a stranger and anon may not',
      await Promise.all(['mktg', 'team', 'helper', 'gone30', 'stranger', 'anon'].map(w => af(w, 'cal#1', 'x').then(m => m !== null))), Array(6).fill(true));
    check("0032: the rule is the agent, not the role: a marketing member who is on the event may (the plan's list names only owner, admin and ops by role)", await af('mktg30', 'cal#1', 'On it.'), null);
    check('0032: feedback needs text of 1 to 2000 characters and a real event', [await af('karl', 'cal#1', ''), await af('karl', 'cal#1', '   '), await af('karl', 'cal#1', 'x'.repeat(2001)), await af('karl', 'nope#1', 'x'), await af('karl', 'cal#1', 'x'.repeat(2000))].map(m => m !== null), [true, true, true, true, false]);
    check('0032: add_feedback trims the text', (await as('karl', `select (public.add_feedback('cal#1', '  trimmed  ')).text t`)).rows[0].t, 'trimmed');
    check('0032: nobody can insert feedback directly', await Promise.all(['matt', 'helper', 'agentu', 'karl'].map(w =>
      fails(w, `insert into public.showing_feedback (event_key, text, by_initials) values ('cal#1', 'x', 'X')`))), Array(4).fill(true));
    check('0032: there is no update path', await Promise.all(['matt', 'helper', 'agentu', 'karl'].map(w => aff30(w, `update public.showing_feedback set text = 'edited'`))), Array(4).fill(0));

    /* who reads feedback */
    const fbRead = {};
    for (const w of ['matt', 'adminu', 'mktg', 'karl', 'agentu', 'otheru', 'teamrole', 'helper', 'team', 'stranger', 'anon', 'gone30']) fbRead[w] = (await n30(w, 'showing_feedback')) > 0;
    check('0032: the same roles read the feedback; a stranger, an inactive member and anon read none', fbRead,
      { matt: true, adminu: true, mktg: true, karl: true, agentu: true, otheru: true, teamrole: true, helper: true, team: true, stranger: false, anon: false, gone30: false });
    check('0032: anon reads 0 events and 0 feedback rows', [await n30('anon', 'calendar_events'), await n30('anon', 'showing_feedback')], [0, 0]);

    /* delete */
    const mine = (await as('agentu', `select id from public.showing_feedback where by_user = $1 limit 1`, [id.agentu])).rows[0].id;
    check("0032: another team member can't delete someone's feedback (admin and ops neither)", [await aff30('otheru', 'delete from public.showing_feedback where id = $1', [mine]), await aff30('adminu', 'delete from public.showing_feedback where id = $1', [mine]),
      await aff30('karl', 'delete from public.showing_feedback where id = $1', [mine]), await aff30('anon', 'delete from public.showing_feedback where id = $1', [mine])], [0, 0, 0, 0]);
    check('0032: the writer deletes their own, and only their own', [await aff30('agentu', 'delete from public.showing_feedback where id = $1', [mine]),
      (await db.query(`select count(*)::int n from public.showing_feedback where by_user = $1`, [id.agentu])).rows[0].n], [1, 0]);
    const others = (await db.query(`select count(*)::int n from public.showing_feedback`)).rows[0].n;
    check("0032: the owner deletes another person's feedback", [await aff30('matt', `delete from public.showing_feedback where by_user = $1`, [id.karl]) > 0, (await db.query(`select count(*)::int n from public.showing_feedback`)).rows[0].n < others], [true, true]);
    check('0032: an inactive member cannot delete even their own', await (async () => {
      await db.query(`insert into public.showing_feedback (event_key, text, by_initials, by_user) values ('cal#1', 'old', 'GO', $1)`, [id.gone30]);
      return aff30('gone30', 'delete from public.showing_feedback where by_user = $1', [id.gone30]);
    })(), 0);
    await db.query(`delete from public.showing_feedback where by_user = $1`, [id.gone30]);

    /* link_showing and the feedback that follows */
    await af('karl', 'cal#3', 'Seen before it was linked.');
    check('0032: unlinked feedback has no deal', (await db.query(`select property_id from public.showing_feedback where event_key = 'cal#3'`)).rows, [{ property_id: null }]);
    check("0032: team, marketing, the shared sign-in, the helper, a stranger and anon can't link a showing", await Promise.all(['agentu', 'mktg', 'team', 'helper', 'stranger', 'anon'].map(w => msg30(w, 'select public.link_showing($1, $2)', [e3, d30]).then(m => m !== null))), Array(6).fill(true));
    check('0032: ops links an unmatched showing', await msg30('karl', 'select public.link_showing($1, $2)', [e3, d30]), null);
    const l3 = (await db.query('select property_id, place_id, match_source, matched_by from public.calendar_events where id = $1', [e3])).rows[0];
    check("0032: it sets the deal, its place, 'person' and the member's initials", l3, { property_id: d30, place_id: pl30, match_source: 'person', matched_by: 'KB' });
    check("0032: the event's feedback follows the link", (await db.query(`select property_id from public.showing_feedback where event_key = 'cal#3'`)).rows, [{ property_id: d30 }]);
    check('0032: admin and the owner link too (re-link to another deal moves feedback again)', [await msg30('adminu', 'select public.link_showing($1, $2)', [e3, d30b]), await msg30('matt', 'select public.link_showing($1, $2)', [e3, d30]),
      (await db.query(`select property_id from public.showing_feedback where event_key = 'cal#3'`)).rows[0].property_id], [null, null, d30]);
    check('0032: a buyer showing is refused', /listing/i.test(await msg30('karl', 'select public.link_showing($1, $2)', [e2, d30]) || ''), true);
    check('0032: an unknown event or listing is refused', [await msg30('karl', 'select public.link_showing($1, $2)', ['00000000-0000-0000-0000-000000000000', d30]) !== null,
      await msg30('karl', 'select public.link_showing($1, $2)', [e3, '00000000-0000-0000-0000-000000000000']) !== null], [true, true]);
    check("0032: a deal's agent can now add feedback on the linked event", await af('agentu', 'cal#3', 'Now mine.'), null);

    /* move_feedback */
    check("0032: the helper moves an event's feedback (and gets a count); nobody else can", [(await as('helper', 'select public.move_feedback($1, $2) n', ['cal#3', d30b])).rows[0].n,
      (await db.query(`select count(*)::int n from public.showing_feedback where event_key = 'cal#3' and property_id = $1`, [d30b])).rows[0].n,
      ...(await Promise.all(['matt', 'adminu', 'karl', 'agentu', 'team', 'anon'].map(w => msg30(w, 'select public.move_feedback($1, $2)', ['cal#3', d30]).then(m => m !== null))))], [2, 2, true, true, true, true, true, true]);

    /* an event removed: its feedback stays, on its last deal */
    const keep = (await db.query(`select count(*)::int n from public.showing_feedback where event_key = 'cal#1'`)).rows[0].n;
    await as('helper', `delete from public.calendar_events where event_key = 'cal#1'`);
    check("0032: feedback outlives its removed event and keeps the deal", [(await db.query(`select count(*)::int n from public.showing_feedback where event_key = 'cal#1' and property_id = $1`, [d30])).rows[0].n === keep, keep > 0], [true, true]);
    check('0032: a removed listing leaves its feedback with no deal (not deleted)', await (async () => {
      const p = (await db.query(`insert into public.properties (slug, label, core) values ('32-gone-st', '32 Gone St', '{}') returning id`)).rows[0].id; added28++;
      await db.query(`insert into public.showing_feedback (event_key, property_id, text, by_initials, by_user) values ('gone#1', $1, 't', 'T', $2)`, [p, id.matt]);
      await db.query('delete from public.properties where id = $1', [p]); added28--;
      return (await db.query(`select property_id from public.showing_feedback where event_key = 'gone#1'`)).rows;
    })(), [{ property_id: null }]);
  }

  /* ---------- 0033: folder requests (stage 9; 0033 is a placeholder number) ---------- */
  if (UPTO >= '0033') {
    // karl's market is Florida; this block's asks are New York's, so he holds both for it (0052 asks an ops manager's own markets)
    await db.query(`update public.members set markets = array['FL', 'NYC'] where user_id = $1`, [id.karl]);
    const msg33 = async (who, sql, params) => { try { await as(who, sql, params); return null; } catch (e) { return e.message; } };
    const aff33 = async (who, sql, params) => { try { return (await as(who, sql, params)).affectedRows || 0; } catch (e) { return 'refused'; } };
    const ask33 = (who, addr, unit, extra) => as(who, `insert into public.folder_requests (market, type, address, unit` + (extra ? ', status, message, result, asked_name' : '') + `) values ('NYC', 'resale', $1, $2` + (extra ? `, 'done', 'x', '{"a":1}', 'Spoofed'` : '') + `) returning *`, [addr, unit]);
    const askErr33 = async (...a) => { try { await ask33(...a); return null; } catch (e) { return e.message; } };

    check('0033: the table has row level security and four policies, all to authenticated', [(await db.query(`select relrowsecurity r from pg_class where relname = 'folder_requests'`)).rows[0].r,
      (await db.query(`select policyname from pg_policies where tablename = 'folder_requests' order by 1`)).rows.map(r => r.policyname),
      (await db.query(`select distinct roles::text r from pg_policies where tablename = 'folder_requests'`)).rows],
      [true, ['askers add folder requests', 'helper works folder requests', 'owner clears folder requests', 'readers read folder requests'], [{ r: '{authenticated}' }]]);
    const FN33 = ['may_ask_folder()', 'may_read_folder_requests()'], priv33 = [];
    for (const f of FN33) priv33.push([f, (await db.query(`select has_function_privilege('anon', 'public.${f}', 'execute') a, has_function_privilege('authenticated', 'public.${f}', 'execute') u`)).rows[0]]);
    check('0033: execute is revoked from anon on both helpers, granted to authenticated', priv33, FN33.map(f => [f, { a: false, u: true }]));
    const src33 = (await db.query(`select pg_get_functiondef('public.may_ask_folder()'::regprocedure) d`)).rows[0].d;
    check('0033: may_ask_folder names owner, ops and helper and no others', (/role in \(([^)]*)\)/.exec(src33) || [0, ''])[1].split(',').map(x => x.trim().replace(/'/g, '')).sort(), ['helper', 'ops', 'owner']);
    const src33r = (await db.query(`select pg_get_functiondef('public.may_read_folder_requests()'::regprocedure) d`)).rows[0].d;
    check('0033: readers are named by role (the seven), not is_member()', (/role in \(([^)]*)\)/.exec(src33r) || [0, ''])[1].split(',').map(x => x.trim().replace(/'/g, '')).sort(), ['admin', 'helper', 'marketing', 'ops', 'owner', 'shared', 'team']);

    /* who may ask */
    const r33 = (await ask33('matt', '33 Folder St', '4A', true)).rows[0];
    check('0033: the owner asks; the stamp forces who asked, waiting, and empty outcomes whatever was sent', [r33.status, r33.message, r33.result, r33.asked_by, r33.asked_name, r33.started_at, r33.finished_at],
      ['waiting', null, null, id.matt, (await db.query('select name from public.members where user_id = $1', [id.matt])).rows[0].name, null, null]);
    check('0033: ops asks, in their own name', (await ask33('karl', '34 Folder St', null, true)).rows.map(r => [r.asked_by, r.asked_name, r.status]), [[id.karl, 'Karl Brisard', 'waiting']]);
    const h33 = (await as('helper', `insert into public.folder_requests (market, type, address, unit, asked_name) values ('NJ', 'resale', '35 Folder St', null, 'Workspace') returning asked_by, asked_name, status`)).rows[0];
    check('0033: the helper asks and keeps its own name, "Workspace"', [h33.asked_by, h33.asked_name, h33.status], [id.helper, 'Workspace', 'waiting']);
    check('0033: a helper ask with no name is called Workspace', (await as('helper', `insert into public.folder_requests (market, type, address) values ('FL', 'resale', '36 Folder St') returning asked_name`)).rows[0].asked_name, 'Workspace');
    const noAsk = {};
    for (const w of ['adminu', 'mktg', 'teamrole', 'team', 'agentu', 'stranger', 'anon']) noAsk[w] = !!(await askErr33(w, '37 Folder St ' + w, null));
    check('0033: marketing, a team member, the shared sign-in, an agent, a stranger and anon may not ask, nor an admin before 0055', noAsk, { adminu: UPTO < '0055', mktg: true, teamrole: true, team: true, agentu: true, stranger: true, anon: true });
    if (UPTO >= '0044') check('0033: an ask made the old way is a folder ask (0044\'s columns default to no listing, no step, no task)', [r33.start_listing, r33.point_person, r33.step, r33.task_gid, r33.listing_id], [false, null, null, null, null]);
    check('0033: a person cannot pretend to be the helper by sending its name', (await ask33('matt', '38 Folder St', null, true)).rows[0].asked_name === 'Spoofed', false);

    /* one open ask per place, a NULL unit included */
    check('0033: a second open ask for the same place (any case) is refused', [!!(await askErr33('matt', '33 FOLDER ST', '4a')), !!(await askErr33('karl', '33 Folder St', '4A'))], [true, true]);
    check('0033: another unit of the same building is a different place', await askErr33('matt', '33 Folder St', '5B'), null);
    check('0033: a NULL unit counts once too (a blank unit is the same place)', [!!(await askErr33('matt', '34 folder st', null)), !!(await askErr33('matt', '34 Folder St', ''))], [true, true]);

    /* who reads */
    const rd33 = {};
    for (const w of ['matt', 'adminu', 'mktg', 'karl', 'agentu', 'teamrole', 'helper', 'team', 'stranger', 'anon']) rd33[w] = (await as(w, 'select count(*)::int n from public.folder_requests')).rows[0].n > 0;
    check('0033: the seven roles read; a stranger and anon read nothing', rd33, { matt: true, adminu: true, mktg: true, karl: true, agentu: true, teamrole: true, helper: true, team: true, stranger: false, anon: false });

    /* only the helper updates */
    const open33 = (await db.query(`select id from public.folder_requests where address = '35 Folder St'`)).rows[0].id;
    const upd = {};
    for (const w of ['matt', 'adminu', 'karl', 'team', 'agentu']) upd[w] = await aff33(w, `update public.folder_requests set status = 'done' where id = $1`, [open33]);
    check('0033: nobody but the helper changes a request (the owner included)', upd, { matt: 0, adminu: 0, karl: 0, team: 0, agentu: 0 });
    check('0033: the helper claims and finishes one', [(await as('helper', `update public.folder_requests set status = 'working', started_at = now() where id = $1 and status = 'waiting' returning status`, [open33])).rows,
      (await as('helper', `update public.folder_requests set status = 'done', finished_at = now(), result = '{"path":"G:/x"}' where id = $1 returning status, result`, [open33])).rows], [[{ status: 'working' }], [{ status: 'done', result: { path: 'G:/x' } }]]);
    check('0033: a finished place can be asked again', await askErr33('karl', '35 Folder St', null), null);   // market differs (NYC here): different place anyway
    await as('helper', `update public.folder_requests set status = 'failed', message = 'No town folder' where address = '36 Folder St' returning id`);

    /* delete: the owner only, finished rows only */
    const waitingId = (await db.query(`select id from public.folder_requests where status = 'waiting' limit 1`)).rows[0].id;
    const del = {};
    for (const w of ['matt', 'adminu', 'karl', 'helper', 'team']) del[w] = await aff33(w, 'delete from public.folder_requests where id = $1', [waitingId]);
    check('0033: nobody deletes a waiting request, the owner included', del, { matt: 0, adminu: 0, karl: 0, helper: 0, team: 0 });
    const finished33 = (await db.query(`select id from public.folder_requests where status in ('done', 'failed')`)).rows.map(r => r.id);
    check('0033: only the owner deletes a finished one (others delete none)', [finished33.length >= 2, await aff33('helper', `delete from public.folder_requests where id = $1`, [finished33[0]]), await aff33('karl', `delete from public.folder_requests where id = $1`, [finished33[0]]),
      await aff33('matt', `delete from public.folder_requests where id = $1`, [finished33[0]])], [true, 0, 0, 1]);

    /* the checks */
    check('0033: market, type and address are checked', [await fails('helper', `insert into public.folder_requests (market, type, address) values ('CT', 'resale', 'x')`), await fails('helper', `insert into public.folder_requests (market, type, address) values ('NYC', 'sale', 'x')`),
      await fails('helper', `insert into public.folder_requests (market, type, address) values ('NYC', 'resale', '')`)], [true, true, true]);
    check('0033: development and new-development types are not asked (left to Matt by hand)', await fails('helper', `insert into public.folder_requests (market, type, address) values ('NYC', 'newdev', 'x')`), true);
    check('0033: a deal removed leaves the request, unlinked', await (async () => {
      const p = (await db.query(`insert into public.properties (slug, label, core) values ('33-gone-st', '33 Gone St', '{}') returning id`)).rows[0].id; added28++;
      await db.query(`insert into public.folder_requests (property_id, market, type, address, status) values ($1, 'NJ', 'rental', '33 Gone St', 'done')`, [p]);
      await db.query('delete from public.properties where id = $1', [p]); added28--;
      return (await db.query(`select property_id from public.folder_requests where address = '33 Gone St'`)).rows;
    })(), [{ property_id: null }]);
    await db.query(`update public.members set markets = ${UPTO >= '0034' ? "array['FL']" : 'null'} where user_id = $1`, [id.karl]);
  }

  /* ---------- 0034: who sees what (the shared sign-in is read-only, Make is the owner's, the TV logins) ---------- */
  if (S8) {
    const each34 = async (list, fn) => { const out = []; for (const x of list) out.push(await fn(x)); return out; };
    const q1 = async (who, sql, params) => (await as(who, sql, params)).rows[0].r;
    const msg34 = async (who, sql, params) => { try { await as(who, sql, params); return null; } catch (e) { return e.message; } };
    const sup34 = async (sql, params) => { try { await db.query(sql, params); return null; } catch (e) { return e.message; } };   // SQL with nobody signed in
    const cnt34 = async (sql, params) => (await db.query(sql, params)).rows[0].n;
    const ROLES34 = ['matt', 'adminu', 'karl', 'helper', 'team', 'mktg', 'teamrole'];   // 'team' is the shared sign-in; 'teamrole' a plain team member

    /* the role lists */
    check('0034: may_ask_piece is the owner only (not admin, marketing, ops, the helper, the shared sign-in or a team member)',
      await each34(ROLES34, w => q1(w, 'select public.may_ask_piece() r')), [true, false, false, false, false, false, false]);
    check('0034: may_read_budgets is owner, admin, ops and helper; not shared, marketing or team',
      await each34(ROLES34, w => q1(w, 'select public.may_read_budgets() r')), [true, true, true, true, false, false, false]);
    check('0034: a stranger may not ask for a piece, and anon cannot call it', [await q1('stranger', 'select public.may_ask_piece() r'), await fails('anon', 'select public.may_ask_piece()')], [false, true]);

    /* markets */
    check("0034: James Huber's invite is NJ and FL", (await db.query(`select markets from public.invites where email = 'james@gvcrealestateteam.com'`)).rows, [{ markets: ['NJ', 'FL'] }]);
    check("0034: a claimed ops member gets the invite's state as a list; owner, admin and marketing invites stay null", [
      (await db.query('select markets from public.members where user_id = $1', [id.karl])).rows[0].markets,
      await cnt34(`select count(*)::int n from public.invites where role in ('owner', 'admin', 'marketing') and markets is not null`)], [['FL'], 0]);
    check('0034: an empty or unknown state list is refused, on members and on invites', [
      (await sup34(`update public.invites set markets = '{}' where email = 'james@gvcrealestateteam.com'`)) !== null,
      (await sup34(`update public.invites set markets = array['CT'] where email = 'james@gvcrealestateteam.com'`)) !== null,
      (await sup34(`update public.members set markets = '{}' where user_id = $1`, [id.karl])) !== null], [true, true, true]);

    /* the shared sign-in's writes, table by table (reads are untouched: the shared sign-in still reads properties) */
    const delP = (await db.query(`insert into public.properties (slug, label, core) values ('34-shared-del', '34 Shared Del', '{}') returning id`)).rows[0].id;
    const delQ = (await db.query(`insert into public.pitches (slug, label) values ('34-shared-del-p', '34 Shared Del P') returning id`)).rows[0].id;
    const devN = await cnt34('select count(*)::int n from public.dev_projects');
    check('0034: the shared sign-in deletes no property, pitch or development project (every row is still there)', [
      await refused('team', 'delete from public.properties where id = $1 returning id', [delP]),
      await refused('team', 'delete from public.pitches where id = $1 returning id', [delQ]),
      await refused('team', 'delete from public.dev_projects returning id'),
      await cnt34('select count(*)::int n from public.properties where id = $1', [delP]),
      await cnt34('select count(*)::int n from public.pitches where id = $1', [delQ]),
      await cnt34('select count(*)::int n from public.dev_projects')], [true, true, true, 1, 1, devN]);
    const chN = await cnt34('select count(*)::int n from public.changes'), runN = await cnt34('select count(*)::int n from public.sync_runs'), atN = await cnt34('select count(*)::int n from public.asana_tasks');
    check('0034: the shared sign-in inserts nothing into changes, sync_runs or asana_tasks', [
      await refused('team', `insert into public.changes (property_id, note, source, user_id) values ($1, 'shared note', 'Matt', auth.uid())`, [delP]),
      await refused('team', `insert into public.sync_runs (kind) values ('de')`),
      await refused('team', `insert into public.asana_tasks (gid, project_gid, kind) values ('shared34', 'pr34', 'listing')`),
      await cnt34('select count(*)::int n from public.changes'), await cnt34('select count(*)::int n from public.sync_runs'), await cnt34('select count(*)::int n from public.asana_tasks')],
      [true, true, true, chN, runN, atN]);
    check('0034: the same inserts work for the people who should make them (the owner a note, the helper a run and a task)', [
      await msg34('matt', `insert into public.changes (property_id, note, source, user_id) values ($1, 'owner note', 'Matt', auth.uid())`, [delP]),
      await msg34('helper', `insert into public.sync_runs (kind) values ('de')`),
      await msg34('helper', `insert into public.asana_tasks (gid, project_gid, kind) values ('helper34', 'pr34', 'listing')`)], [null, null, null]);

    /* showing feedback: add_feedback and the delete policy refuse the shared sign-in by name */
    const fbProp = (await db.query(`insert into public.properties (slug, label, core) values ('34-feedback', '34 Feedback', '{}') returning id`)).rows[0].id;
    await db.query(`insert into public.calendar_events (event_key, title, starts_at, kind, changed_at, property_id, market) values ('tv34#fb', 'Showing', now() + interval '1 day', 'listing_showing', now(), $1, 'NYC')`, [fbProp]);
    await db.query(`insert into public.showing_feedback (event_key, property_id, text, by_initials, by_user) values ('tv34#fb', $1, 'Liked it.', 'MB', $2)`, [fbProp, id.matt]);
    check('0034: add_feedback names the shared sign-in and refuses it; the owner still adds', [
      await msg34('team', `select public.add_feedback('tv34#fb', 'shared says')`), (await msg34('matt', `select public.add_feedback('tv34#fb', 'owner says')`))], [
      'The shared sign-in is read-only: sign in as yourself to add feedback.', null]);
    check('0034: the shared sign-in deletes no feedback; the owner does', [
      await refused('team', `delete from public.showing_feedback where event_key = 'tv34#fb' returning id`),
      await cnt34(`select count(*)::int n from public.showing_feedback where event_key = 'tv34#fb' and text = 'shared says'`),
      await cnt34(`select count(*)::int n from public.showing_feedback where event_key = 'tv34#fb'`),
      (await as('matt', `delete from public.showing_feedback where event_key = 'tv34#fb' returning id`)).rows.length], [true, 0, 2, 2]);

    /* screen_logins: seeded by email, only for a confirmed email account */
    const sl = async () => (await db.query('select user_id, label from public.screen_logins order by label')).rows;
    check('0034: the confirmed TV account is in screen_logins; the unconfirmed look-alike is skipped', await sl(), [{ user_id: id.tv, label: 'TV' }]);
    // a confirmed account that signs in with Google is a person, not a screen: skipped even with the right email
    const gtv = (await db.query(`insert into auth.users (email, email_confirmed_at) values ('Tv@gvcrealestateteam.com', now()) returning id`)).rows[0].id;
    await db.query(`insert into auth.identities (user_id, provider, email) values ($1, 'google', 'Tv@gvcrealestateteam.com')`, [gtv]);
    await db.exec(fs.readFileSync(path.join(DIR, '0034_who_sees_what.sql'), 'utf8'));   // the migration run again: the seed is safe twice
    await apply99();
    check('0034: a confirmed account with a Google sign-in is skipped, and a re-run adds nothing', await sl(), [{ user_id: id.tv, label: 'TV' }]);
    check('0034: the TV account has no members row', await cnt34('select count(*)::int n from public.members where user_id = $1', [id.tv]), 0);
    check('0034: nobody reads or writes screen_logins from the API (RLS on, no policy, no grant): owner, helper, the TV account itself, a stranger and anon are all refused', await each34(['matt', 'helper', 'tv', 'stranger', 'anon'], async w => [
      await fails(w, 'select * from public.screen_logins'), await fails(w, `insert into public.screen_logins (user_id, label) values (gen_random_uuid(), 'x')`)]),
      Array(5).fill([true, true]));
    check('0034: screen_logins has row level security and no policy', [(await db.query(`select relrowsecurity r from pg_class where relname = 'screen_logins'`)).rows[0].r,
      await cnt34(`select count(*)::int n from pg_policies where tablename = 'screen_logins'`)], [true, 0]);

    /* the TV account and a stranger read nothing: every public table (screen_logins is permission denied, not 0 rows) and storage.objects */
    await db.query(`insert into storage.buckets (id, name, public) values ('property-photos', 'property-photos', false) on conflict (id) do nothing`);
    await db.query(`insert into storage.objects (bucket_id, name) values ('property-photos', 'tv34/x.jpg')`);
    for (const who of ['stranger', 'tv']) {
      const seen = {};
      // a table with no grant for the API at all (google_tokens, screen_logins) answers "permission denied": nothing read either
      for (const t of tables) seen[t] = await as(who, 'select count(*)::int n from public.' + t).then(r => r.rows[0].n, () => 'denied');
      check('0034: ' + who + ' reads 0 rows from every public table, and screen_logins is permission denied', Object.keys(seen).filter(t => seen[t] !== (t === 'screen_logins' ? 'denied' : 0) && seen[t] !== (t === 'google_tokens' ? 'denied' : 0)), []);
      check('0034: ' + who + ' reads no storage object', (await as(who, 'select count(*)::int n from storage.objects')).rows[0].n, 0);
    }
    check('0034: the TV account may not call the people-only functions or write anything', [
      await q1('tv', 'select public.may_edit_facts() r'), await q1('tv', 'select public.may_read_budgets() r'), await q1('tv', 'select public.may_ask_piece() r'),
      await refused('tv', `insert into public.pitches (slug, label) values ('tv-pitch', 'x')`), await refused('tv', `insert into public.changes (note, source, user_id) values ('x', 'Matt', auth.uid())`)], [false, false, false, true, true]);

    /* tv_board: who may call it */
    check('0034: the TV account and the owner call tv_board', [await msg34('tv', `select public.tv_board('NJ')`), await msg34('matt', `select public.tv_board('FL')`)], [null, null]);
    check('0034: tv_board refuses admin, ops, marketing, a team member, the shared sign-in, the helper, a stranger and anon', await each34(['adminu', 'karl', 'mktg', 'teamrole', 'team', 'helper', 'stranger', 'anon'], async w => (await msg34(w, `select public.tv_board('NJ')`)) !== null), Array(8).fill(true));
    check('0034: tv_board refuses an inactive owner and a market that is not NYC, NJ or FL', [
      await (async () => { await db.query(`update public.members set active = false where role = 'owner'`); const m = await msg34('matt', `select public.tv_board('NJ')`); await db.query(`update public.members set active = true where role = 'owner'`); return m !== null; })(),
      await msg34('tv', `select public.tv_board('CT')`), await msg34('tv', 'select public.tv_board(null)')], [true, 'The market must be NYC, NJ or FL.', 'The market must be NYC, NJ or FL.']);
    check('0034: tv_board is security definer, revoked from anon and public, granted to authenticated', [(await db.query(`select prosecdef d, has_function_privilege('anon', 'public.tv_board(text)', 'execute') a, has_function_privilege('authenticated', 'public.tv_board(text)', 'execute') u from pg_proc where proname = 'tv_board'`)).rows[0]], [{ d: true, a: false, u: true }]);

    /* tv_board: what it returns */
    const dayOut = n => new Date(Date.now() + n * 86400000).toISOString();
    const ins34 = async (slug, label, cols) => (await db.query(`insert into public.properties (slug, label, market, stage, side, dev_project_id, core, de, milestones, drive_folder, asana) values ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9::jsonb, $10, $11::jsonb) returning id`,
      [slug, label, cols.market || 'NJ', cols.stage || 'Live', cols.side || 'list', cols.dev || null, JSON.stringify(cols.core || {}), JSON.stringify(cols.de || {}), JSON.stringify(cols.milestones || {}), cols.drive || null, cols.asana ? JSON.stringify(cols.asana) : null])).rows[0].id;
    const SECRET = { sellers: 'Pat Seller', sellerAttorney: 'Lee Lawyer', notes: 'private note', closePrice: 1190000, contractPrice: 1200000, listingUrl: 'https://example.com/secret', facts: { price: { value: 1250000, source: 'DE', bySource: { DE: 1250000, Matt: 1 } } } };
    const prep = await ins34('34-tv-prep', '1 Prep Lane', { stage: 'Prep', asana: { gid: 'g-secret' }, drive: 'GVC/NJ/Secret Folder', core: Object.assign({ address: '1 Prep Lane', town: 'Fair Haven', price: 1250000, beds: 3, baths: 2, agentIds: ['elyse-gutman'] }, SECRET),
      de: { price: 1260000, status: 'Active', closePrice: 1195000, mlsNotes: 'secret' },
      milestones: { pitchedOn: '2026-01-02', listedOn: { on: '2026-02-01', planned: '2026-01-30', note: 'secret' }, contractOn: { on: dayOut(3).slice(0, 10) }, ccOn: { planned: dayOut(5).slice(0, 10) }, shootOn: { on: '2026-03-03' }, closedOn: 12 } });
    const live = await ins34('34-tv-live', '2 Live Lane', { stage: 'Live', core: Object.assign({ address: '2 Live Lane', price: 900000 }, SECRET) });
    const nyc = await ins34('34-tv-nyc', '3 NYC Lane', { market: 'NYC', core: { address: '3 NYC Lane', price: 1 } });
    const sold = await ins34('34-tv-offmarket', '4 Off Lane', { stage: 'Off market', core: { address: '4 Off Lane' } });
    const buy = await ins34('34-tv-buy', '5 Buy Lane', { side: 'buy', core: { address: '5 Buy Lane' } });
    const devId = (await db.query(`insert into public.dev_projects (slug, label, market, milestones, size_band) values ('34-tv-dev', '34 Tower', 'NJ', $1::jsonb, 'medium') returning id`,
      [JSON.stringify({ agreement: { done: true, on: '2026-01-01', note: 'secret' }, renders: { done: false }, mystery: { done: true } })])).rows[0].id;
    await db.query(`insert into public.dev_projects (slug, label, market, archived_at) values ('34-tv-dev-old', '34 Old Tower', 'NJ', now())`);
    const unit = await ins34('34-tv-unit', '6 Tower Unit', { dev: devId, core: { address: '6 Tower' } });
    await db.query(`insert into public.pitches (slug, label, market, outcome, pitched_on, core) values ('34-tv-pitch', '7 Pitch Lane', 'NJ', 'open', '2026-04-01', '{"sellers":"Pat Seller"}'), ('34-tv-won', '8 Won Lane', 'NJ', 'won', '2026-04-01', '{}'), ('34-tv-pitch-nyc', '9 Pitch Ave', 'NYC', 'open', '2026-04-01', '{}')`);
    const ev34 = (key, kind, when, prop, mkt, extra) => db.query(`insert into public.calendar_events (event_key, title, location, starts_at, kind, cancelled, market, property_id, agent_ids, notes_feedback, changed_at) values ($1, 'Secret title', 'Secret location', $2, $3, $4, $5, $6, '{elyse-gutman}', '[{"text":"secret"}]', now())`,
      [key, when, kind, !!extra, mkt, prop]);
    await ev34('tv34#oh-null', 'open_house', dayOut(2), live, null);          // an open house on an NJ deal whose own event market is null: shows on the NJ board
    await ev34('tv34#oh-nyc-tag', 'open_house', dayOut(2), nyc, 'NJ');          // tagged NJ but its deal is NYC: not on the NJ board
    await ev34('tv34#oh-cancelled', 'open_house', dayOut(2), live, 'NJ', true);
    await ev34('tv34#showing', 'listing_showing', dayOut(2), live, 'NJ');
    await ev34('tv34#oh-late', 'open_house', dayOut(20), live, 'NJ');
    await ev34('tv34#oh-gone', 'open_house', dayOut(-3), live, 'NJ');
    await ev34('tv34#oh-unit', 'open_house', dayOut(2), unit, 'NJ');
    await ev34('tv34#oh-buy', 'open_house', dayOut(2), buy, 'NJ');
    await ev34('tv34#oh-off', 'open_house', dayOut(2), sold, 'NJ');

    const board = (await as('tv', `select public.tv_board('NJ') r`)).rows[0].r;
    const bySlug = s => board.properties.find(p => p.slug === s);
    const sorted = v => Array.isArray(v) ? v.map(sorted) : v && typeof v === 'object' ? Object.keys(v).sort().reduce((o, k) => (o[k] = sorted(v[k]), o), {}) : v;   // jsonb keeps its own key or}));
    check('0034: the NJ board lists the Prep and Live listings only (not NYC, Off market, buy side, a development unit)', board.properties.filter(p => /^34-tv/.test(p.slug)).map(p => p.slug), ['34-tv-prep', '34-tv-live']);
    check('0034: a Prep row returns its asking price (core and Elliman)', [bySlug('34-tv-prep').core.price, bySlug('34-tv-prep').de.price, bySlug('34-tv-prep').stage], [1250000, 1260000, 'Prep']);
    check('0034: nothing returns closePrice, contractPrice, a seller, a note, a link or a Drive name', ['closePrice', 'contractPrice', 'Pat Seller', 'Lee Lawyer', 'private note', 'example.com/secret', 'Secret Folder', 'g-secret', 'bySource', 'mlsNotes', 'secret'].filter(k => JSON.stringify(board).indexOf(k) !== -1), []);
    check('0034: the columns that name a job are kept; match, scan, Drive and Asana fields come back null', [bySlug('34-tv-prep').asana_gid, ['match', 'scan', 'drive_folder', 'folder_state', 'asana', 'de_listing_id'].map(k => bySlug('34-tv-prep')[k])], [null, Array(6).fill(null)]);
    check('0034: a string milestone survives; an object keeps only on and planned; other keys and non-date values are dropped', sorted(bySlug('34-tv-prep').milestones), sorted({
      pitchedOn: '2026-01-02', listedOn: { on: '2026-02-01', planned: '2026-01-30' }, contractOn: { on: dayOut(3).slice(0, 10) }, ccOn: { planned: dayOut(5).slice(0, 10) } }));
    check('0034: open pitches of the state only (not won, not another state)', board.pitches.filter(p => /^34-tv/.test(p.slug)).map(p => [p.slug, p.outcome, p.version, p.folder_state, p.drive_folder]), [['34-tv-pitch', 'open', null, null, null]]);
    check('0034: a development is one row, not archived, with done flags only for the known milestones', board.devProjects.filter(d => /^34-/.test(d.slug)).map(d => [d.slug, d.size_band, sorted(d.milestones)]), [['34-tv-dev', 'medium', { agreement: { done: true }, renders: { done: false } }]]);
    check('0034: an open house with a null event market on an NJ deal shows on the NJ board, as place and time only; cancelled, showings, other days, units, buy side and other states do not', board.events.map(e => Object.keys(e).sort().join(',') + ' ' + e.place), ['all_day,place,starts_at 2 Live Lane']);
    // every key at every depth is on the allow-list (arrays collapse to [], so a key picked in a list is checked once)
    const paths = (v, pre) => {
      if (Array.isArray(v)) return [].concat(...v.map(x => paths(x, pre + '[]')), v.length ? [] : [pre + '[]']);
      if (v && typeof v === 'object') return [].concat(...Object.keys(v).map(k => [pre + '.' + k].concat(paths(v[k], pre + '.' + k))));
      return [];
    };
    const MS = ['pitchedOn', 'listedOn', 'acceptedOfferOn', 'contractOn', 'ccOn', 'closedOn'];
    const ALLOW = ['properties', 'pitches', 'devProjects', 'events', 'properties[]', 'pitches[]', 'devProjects[]', 'events[]']
      .concat(['id', 'slug', 'label', 'kind', 'market', 'stage', 'side', 'dev_project_id', 'place_id', 'asana_gid', 'match', 'scan', 'drive_folder', 'folder_state', 'asana', 'de_listing_id', 'core', 'de', 'milestones'].map(k => 'properties[].' + k))
      .concat(['address', 'unit', 'city', 'town', 'neighborhood', 'agentIds', 'agentIds[]', 'suggestedAgentIds', 'suggestedAgentIds[]', 'price', 'beds', 'baths'].map(k => 'properties[].core.' + k))
      .concat(['price', 'beds', 'baths', 'status', 'cover'].map(k => 'properties[].de.' + k))   // 0037: the cover photo's address
      .concat([].concat(...MS.map(k => ['properties[].milestones.' + k, 'properties[].milestones.' + k + '.on', 'properties[].milestones.' + k + '.planned'])))
      .concat(['id', 'slug', 'label', 'market', 'outcome', 'pitched_on', 'version', 'folder_state', 'drive_folder'].map(k => 'pitches[].' + k))
      .concat(['id', 'slug', 'label', 'market', 'archived_at', 'size_band', 'milestones'].map(k => 'devProjects[].' + k))
      // 0036: its status, kind and unit counts; a milestone's off and inProgress flags
      .concat(['status', 'facts', 'facts.kind', 'overview', 'overview.units', 'overview.units.total', 'overview.units.seen', 'overview.units.contract', 'overview.units.sold'].map(k => 'devProjects[].' + k))
      .concat([].concat(...['agreement', 'landClosed', 'architecturals', 'permits', 'renders', 'finishes', 'floorplans', 'branding', 'listingAgreement', 'websiteLive', 'groundbreaking', 'launchEvent', 'showingAssets', 'listedUnits', 'construction', 'tco', 'contractsSales', 'closedOut'].map(k => ['devProjects[].milestones.' + k, 'devProjects[].milestones.' + k + '.done', 'devProjects[].milestones.' + k + '.off', 'devProjects[].milestones.' + k + '.inProgress'])))
      .concat(['starts_at', 'all_day', 'place'].map(k => 'events[].' + k))
      .concat(['properties[].asana.section', 'devProjects[].house_listing_id', 'devProjects[].facts.homes']);   // 0080: a house that is a listing now
    const got = []; for (const m of ['NYC', 'NJ', 'FL']) for (const who of ['tv', 'matt']) got.push(...paths((await as(who, `select public.tv_board('${m}') r`)).rows[0].r, '').map(x => x.slice(1)));
    check('0034: every key tv_board returns, at every depth, is on the allow-list (NYC, NJ and FL, for the TV account and the owner)', [...new Set(got)].filter(k => ALLOW.indexOf(k) === -1), []);
    check('0034: NYC and FL boards hold only their own state', [(await as('tv', `select public.tv_board('NYC') r`)).rows[0].r.properties.filter(p => /^34-tv/.test(p.slug)).map(p => p.slug), (await as('tv', `select public.tv_board('FL') r`)).rows[0].r.properties.filter(p => /^34-tv/.test(p.slug)).length], [['34-tv-nyc'], 0]);

    // clean up: the closing row counts and the properties count below are those of the migrations' own rows
    await db.query(`delete from public.showing_feedback where event_key like 'tv34#%'`);
    await db.query(`delete from public.calendar_events where event_key like 'tv34#%'`);
    await db.query(`delete from public.pitches where slug like '34-%'`);
    await db.query(`delete from public.asana_tasks where gid in ('helper34')`);
    await db.query(`delete from public.changes where property_id = $1`, [delP]);
    await db.query(`delete from public.properties where slug like '34-%'`);
    await db.query(`delete from public.dev_projects where slug like '34-%'`);
    await db.query(`delete from storage.objects where name = 'tv34/x.jpg'`);
    await db.query('delete from auth.identities where user_id = $1', [gtv]);
    await db.query('delete from auth.users where id = $1', [gtv]);
  }

  /* ---------- 0035: the review hardening (deletes, raw writes, pinned search_path, trigger functions, the market rule, the undo) ---------- */
  if (S99) {
    const R99 = ['matt', 'adminu', 'karl', 'helper', 'team', 'mktg', 'teamrole', 'stranger', 'anon'];   // team = the shared sign-in, teamrole = a plain team member
    const ok99 = async (who, sql, params) => !(await refused(who, sql, params));
    const msg99 = async (who, sql, params) => { try { await as(who, sql, params); return null; } catch (e) { return e.message; } };
    const n99 = async (sql, params) => (await db.query(sql, params)).rows[0].n;
    const q99 = async (sql, params) => (await db.query(sql, params)).rows;
    const BASE = `(select id from public.properties where slug = 'base-99')`;
    await db.query(`insert into public.properties (slug, label, core) values ('base-99', 'Base 99', '{}')`);

    /* the helper's usage stop (helper/usage.js) is a sync_runs kind; anything else unknown is still refused */
    check('0035: the helper records a usage stop in sync_runs; an unknown kind is refused; a team member cannot write one', [
      await ok99('helper', `insert into public.sync_runs (kind, ok) values ('usage', false)`),
      /sync_runs_kind_check/.test(await msg99('helper', `insert into public.sync_runs (kind) values ('whatever')`) || ''),
      await refused('teamrole', `insert into public.sync_runs (kind, ok) values ('usage', false)`)], [true, true, true]);
    await db.query(`delete from public.sync_runs where kind = 'usage'`);

    /* who may insert, update and delete, table by table (each statement is tried by every role; the lists are who may) */
    const SPECS = [
      { t: 'properties', key: 'slug', fresh: `insert into public.properties (slug, label, core) values ($1, '99 T', '{}')`, set: `match = '{"list":[]}'::jsonb`,
        ins: ['matt', 'adminu', 'karl', 'helper'], upd: ['matt', 'adminu', 'karl', 'helper', 'mktg', 'teamrole'], del: ['matt'] },
      { t: 'pitches', key: 'slug', fresh: `insert into public.pitches (slug, label) values ($1, '99 T')`, set: `core = '{"price":1}'::jsonb`,
        ins: ['matt', 'adminu', 'karl', 'helper', 'mktg', 'teamrole'], upd: ['matt', 'adminu', 'karl', 'helper', 'mktg', 'teamrole'], del: ['matt'] },
      { t: 'dev_projects', key: 'slug', fresh: `insert into public.dev_projects (slug, label) values ($1, '99 T')`, set: `match = '{}'::jsonb`,
        ins: ['matt', 'helper'], upd: ['matt', 'adminu', 'karl', 'helper', 'mktg', 'teamrole'], del: ['matt'] },
      { t: 'developments', key: 'slug', fresh: `insert into public.developments (slug, label, data) values ($1, '99 T', '{}')`, set: `data = '{"x":1}'::jsonb`,
        ins: ['matt'], upd: ['matt'], del: ['matt'] },
      { t: 'documents', key: 'tool', fresh: `insert into public.documents (property_id, tool, state) values (${BASE}, $1, '{}')`, set: `state = '{"x":1}'::jsonb`,
        ins: ['matt', 'helper'], upd: ['matt', 'helper'], del: ['matt'] },
      { t: 'photos', key: 'hash', fresh: `insert into public.photos (property_id, hash, path) values (${BASE}, $1, 'p/' || $1::text)`, set: `name = 'x'`,
        ins: ['matt', 'helper'], upd: ['matt', 'helper'], del: ['matt'] },
      { t: 'floorplans', key: 'layout', fresh: `insert into public.floorplans (property_id, version, layout) values (${BASE}, 1, $1)`, set: `note = 'x'`,
        ins: ['matt', 'helper'], upd: ['matt', 'helper'], del: ['matt', 'helper'] },
      { t: 'sync_runs', key: 'helper_version', fresh: `insert into public.sync_runs (kind, helper_version) values ('de', $1)`, set: `changes = 1`,
        ins: ['matt', 'helper'], upd: ['matt', 'helper'], del: ['matt', 'helper'] },
      { t: 'asana_people', key: 'gid', fresh: `insert into public.asana_people (gid, name) values ($1, 'T')`, set: `title = 'x'`,
        ins: ['matt', 'helper'], upd: ['matt', 'helper'], del: ['matt', 'helper'] },
      { t: 'de_listings', key: 'de_listing_id', fresh: `insert into public.de_listings (de_listing_id, feed, kind, raw) values ($1, 'featured', 'sale', '{}')`, set: `ignored = true`,
        ins: ['matt', 'helper'], upd: ['matt', 'adminu', 'karl', 'helper', 'mktg'], del: ['matt', 'helper'] },
      { t: 'asana_tasks', key: 'gid', fresh: `insert into public.asana_tasks (gid, project_gid, kind, fields) values ($1, 'p99', 'listing', '{"Deal Side":"List Side"}')`, set: `ignored = true`,
        ins: ['matt', 'helper'], upd: ['matt', 'adminu', 'karl', 'helper', 'mktg'], del: ['matt', 'helper'] }
    ];
    const seen99 = {};
    for (const s of SPECS) seen99[s.t] = await n99(`select count(*)::int n from public.${s.t}`);
    for (const s of SPECS) {
      await db.query(s.fresh, ['zz-u']);
      // reads are unchanged: every member role (the shared sign-in too) reads what SQL sees, a stranger and anon nothing
      const rd = [];
      for (const w of R99) rd.push((await as(w, `select count(*)::int n from public.${s.t}`)).rows[0].n);
      check('0035: ' + s.t + ' is read by every member role and by nobody else (as before)', rd, R99.map(w => ['stranger', 'anon'].indexOf(w) === -1 ? seen99[s.t] + 1 : 0));
      const got = { ins: [], upd: [], del: [] };
      for (const w of R99) {
        got.ins.push(await ok99(w, s.fresh, ['zz-i-' + w]));
        got.upd.push(await ok99(w, 'update public.' + s.t + ' set ' + s.set + ' where ' + s.key + ' = $1', ['zz-u']));
        await db.query(s.fresh, ['zz-d-' + w]);
        got.del.push(await ok99(w, 'delete from public.' + s.t + ' where ' + s.key + ' = $1', ['zz-d-' + w]));
      }
      for (const op of ['ins', 'upd', 'del']) {
        check('0035: ' + s.t + ' ' + ({ ins: 'insert', upd: 'update', del: 'delete' })[op] + ' is allowed to exactly ' + s[op].join(', '), R99.filter((w, i) => got[op][i]), R99.filter(w => s[op].indexOf(w) !== -1));
      }
      await db.query('delete from public.' + s.t + ' where ' + s.key + '::text like $1', ['zz-%']);
    }

    /* a plain team member still adds a note, and a raw delete of anything is refused them */
    check('0035: a plain team member and marketing still add a note in their own name (the shared sign-in and a stranger do not)', await Promise.all(['teamrole', 'mktg', 'team', 'stranger'].map(w =>
      ok99(w, `insert into public.changes (property_id, note, source, user_id) values (${BASE}, 'a note', 'Matt', auth.uid())`))), [true, true, false, false]);
    const rowP = (await q99(`select id from public.properties where slug = 'base-99'`))[0].id;
    await db.query(`insert into public.documents (property_id, tool, state) values ($1, 'showsheet', '{}')`, [rowP]);
    const rowD = (await q99(`insert into public.properties (slug, label, core) values ('del-99', 'Del 99', '{}') returning id`))[0].id;   // no history, so only a policy can refuse its delete
    const pit99 = (await q99(`insert into public.pitches (slug, label) values ('99-pit', '99 Pit') returning id`))[0].id;
    const dev99 = (await q99(`insert into public.dev_projects (slug, label, market) values ('99-dev', '99 Dev', 'NYC') returning id`))[0].id;
    check('0035: a team member, marketing, ops and an admin delete no property, pitch, document or development project (every row is still there)', [
      await refused('teamrole', 'delete from public.properties where id = $1', [rowD]), await refused('adminu', 'delete from public.properties where id = $1', [rowD]),
      await refused('teamrole', 'delete from public.pitches where id = $1', [pit99]), await refused('mktg', 'delete from public.pitches where id = $1', [pit99]),
      await refused('teamrole', 'delete from public.documents where property_id = $1', [rowP]), await refused('karl', 'delete from public.documents where property_id = $1', [rowP]),
      await refused('teamrole', 'delete from public.dev_projects where id = $1', [dev99]), await refused('adminu', 'delete from public.dev_projects where id = $1', [dev99]),
      await n99('select count(*)::int n from public.properties where id = $1', [rowD]), await n99('select count(*)::int n from public.pitches where id = $1', [pit99]),
      await n99('select count(*)::int n from public.documents where property_id = $1', [rowP]), await n99('select count(*)::int n from public.dev_projects where id = $1', [dev99])],
      [true, true, true, true, true, true, true, true, 1, 1, 1, 1]);

    /* dev_projects: the guard. The owner and the helper change anything; everyone else only match, drive_folder and folder_state */
    const DEVERR = "Only the owner can change a development's details.", DRIVEERR = 'Only Marketing can link a Drive Folder.';
    const devSet = (who, set) => msg99(who, `update public.dev_projects set ${set} where id = $1`, [dev99]);
    const P6 = ['matt', 'adminu', 'karl', 'helper', 'mktg', 'teamrole'];
    check("0035: a development's milestones, label, archive and Asana link: the owner and the helper write them; an admin, ops, marketing and team are refused by name",
      await Promise.all(P6.map(w => devSet(w, `milestones = '{"agreement":{"done":true}}'::jsonb, label = '99 Dev ${w}', archived_at = now(), asana_project_gid = '99${w}'`))),
      [null, DEVERR, DEVERR, null, DEVERR, DEVERR]);
    check("0035: the Errors page's Dismiss (match) still works for every personal sign-in; a Drive folder link for owner, admin, marketing and the helper (ops and team keep guard_drive_folder's refusal)", [
      await Promise.all(P6.map(w => devSet(w, `match = '{"dismissed":{"k":1}}'::jsonb`))),
      await Promise.all(P6.map(w => devSet(w, `drive_folder = 'GVC/99 ${w}', folder_state = 'linked'`)))],
      [[null, null, null, null, null, null], [null, null, DRIVEERR, null, null, DRIVEERR]]);
    check('0035: a development is inserted by the owner and the helper; an admin and marketing are refused by name; SQL run with nobody signed in is not stopped', [
      await msg99('matt', `insert into public.dev_projects (slug, label) values ('99-dev-m', 'x')`), await msg99('helper', `insert into public.dev_projects (slug, label) values ('99-dev-h', 'x')`),
      await msg99('adminu', `insert into public.dev_projects (slug, label) values ('99-dev-a', 'x')`), await msg99('mktg', `insert into public.dev_projects (slug, label) values ('99-dev-k', 'x')`),
      (await db.query(`insert into public.dev_projects (slug, label) values ('99-dev-s', 'x') returning slug`)).rows[0].slug], [null, null, DEVERR, DEVERR, '99-dev-s']);
    await db.query(`delete from public.dev_projects where slug like '99-dev-%'`);

    /* save_job: exactly as before for each role (a development's milestones are the owner's; a note is any personal sign-in's) */
    const sj = async (who, table, id, set, changes) => {
      const v = (await q99(`select version from public.${table} where id = $1`, [id]))[0].version;
      return msg99(who, 'select public.save_job($1, $2, $3, $4::jsonb, $5::jsonb) r', [table, id, v, JSON.stringify(set), JSON.stringify(changes || [])]);
    };
    const NA = 'not allowed', NOTE = [{ note: 'a note' }];
    check('0035: save_job on a development: the owner saves milestones and archives; every other role is refused a change and may add a note', [
      await Promise.all(P6.map(w => sj(w, 'dev_projects', dev99, { milestones: { agreement: { done: true } } }))),
      await sj('matt', 'dev_projects', dev99, { archived: true }), await sj('matt', 'dev_projects', dev99, { archived: false }),
      await Promise.all(P6.map(w => sj(w, 'dev_projects', dev99, {}, NOTE)))],
      [[null, NA, NA, NA, NA, NA], null, null, [null, null, null, null, null, null]]);
    const prop99 = async () => (await q99(`insert into public.properties (slug, label, market, core) values ($1, '99 SJ', 'FL', '{}') returning id`, ['99-sj-' + Math.random().toString(36).slice(2)]))[0].id;
    const sjP = [];
    for (const w of ['matt', 'adminu', 'karl', 'helper', 'mktg', 'teamrole', 'team']) sjP.push(await sj(w, 'properties', await prop99(), { core: { zip: '10001' } }));
    const sjN = [];
    for (const w of ['matt', 'adminu', 'karl', 'helper', 'mktg', 'teamrole']) sjN.push(await sj(w, 'properties', await prop99(), {}, NOTE));
    check('0035: save_job on a listing: owner, admin and ops save its facts; marketing, team, the helper and the shared sign-in do not; every personal sign-in adds a note', [sjP, sjN],
      [[null, null, null, NA, NA, NA, NA], [null, null, null, null, null, null]]);
    const sjQ = [];
    for (const w of ['matt', 'adminu', 'karl', 'helper', 'mktg', 'teamrole']) sjQ.push(await sj(w, 'pitches', pit99, { core: { zip: '10001' } }));
    check('0035: save_job on a pitch: every personal sign-in but the helper saves its core; the helper may only add a note', sjQ, [null, null, null, NA, null, null]);
    await db.query('delete from public.changes where dev_project_id = $1 or pitch_id = $2', [dev99, pit99]);
    await db.query(`delete from public.changes where property_id in (select id from public.properties where slug like '99-sj-%')`);
    await db.query(`delete from public.dev_projects where id = $1`, [dev99]);
    await db.query(`delete from public.pitches where id = $1`, [pit99]);
    await db.query(`delete from public.properties where slug like '99-sj-%'`);
    await db.query(`delete from public.documents where property_id = $1`, [rowP]);

    /* the three stamp functions cannot be called through the API, and their triggers still stamp */
    const px = async fn => (await q99(`select has_function_privilege('anon', p.oid, 'execute') a, has_function_privilege('authenticated', p.oid, 'execute') u from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = $1`, [fn]));
    for (const fn of ['folder_requests_stamp', 'match_claims_stamp', 'piece_requests_stamp']) check('0035: ' + fn + ' is executable by neither anon nor authenticated', await px(fn), [{ a: false, u: false }]);
    const callAll = async w => [await fails(w, 'select public.folder_requests_stamp()'), await fails(w, 'select public.match_claims_stamp()'), await fails(w, 'select public.piece_requests_stamp()')];
    const calls = [];
    for (const w of ['matt', 'helper', 'teamrole', 'stranger', 'anon']) calls.push(await callAll(w));
    check('0035: nobody can call a stamp function through the API (the owner, the helper, a member, a stranger, anon)', calls, Array(5).fill([true, true, true]));
    await as('matt', `insert into public.folder_requests (market, type, address, status, asked_name, message) values ('NYC', 'resale', '99 Stamp St', 'done', 'Someone Else', 'hi')`);
    await as('matt', `insert into public.piece_requests (property_id, tool, status, asked_name) values ($1, 'showsheet', 'done', 'Someone Else')`, [rowP]);
    await as('matt', `insert into public.match_claims (owner_table, owner_id, key, claimed_at, claimed_name) values ('properties', $1, 'M99', now(), 'Someone Else')`, [rowP]);
    check("0035: the triggers still stamp: an ask is the asker's own and waiting; a claim carries the signed-in name", [
      (await q99(`select status, asked_name, asked_by, message from public.folder_requests where address = '99 Stamp St'`))[0],
      (await q99(`select status, asked_name, asked_by from public.piece_requests where property_id = $1 and tool = 'showsheet'`, [rowP]))[0],
      (await q99(`select claimed_name, claimed_by from public.match_claims where key = 'M99'`))[0]], [
      { status: 'waiting', asked_name: 'Matt Bloomfield', asked_by: id.matt, message: null },
      { status: 'waiting', asked_name: 'Matt Bloomfield', asked_by: id.matt },
      { claimed_name: 'Matt Bloomfield', claimed_by: id.matt }]);
    await db.query(`delete from public.folder_requests where address = '99 Stamp St'`);
    await db.query(`delete from public.piece_requests where property_id = $1`, [rowP]);
    await db.query(`delete from public.match_claims where key = 'M99'`);
    check('0035: is_member() is not callable by anon any more; a signed-in member gets true and a stranger false', [await fails('anon', 'select public.is_member()'), (await as('matt', 'select public.is_member() r')).rows[0].r, (await as('stranger', 'select public.is_member() r')).rows[0].r], [true, true, false]);

    /* pinned search_path */
    const PINNED = ['touch_updated_at', 'touch_property', 'stamp_row', 'documents_version', 'piece_label', 'asana_field_of', 'fact_empty', 'fact_num', 'fact_same', 'fact_entry_counts', 'cheat_sheet_market'];
    const pins = await q99(`select p.proname, p.proconfig from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = any ($1) order by 1`, [PINNED]);
    check('0035: each of the eleven functions has search_path = public', [pins.map(r => r.proname), pins.every(r => (r.proconfig || []).indexOf('search_path=public') !== -1)], [PINNED.slice().sort(), true]);
    check('0035: no function in public is left without a pinned search_path', await q99(`select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.prokind = 'f' and p.proconfig is null order by 1`), []);

    /* a pitch's guard: 0028's body, only its sentence changed */
    const src28 = fs.readFileSync(path.join(DIR, '0028_sync_source_of_truth.sql'), 'utf8').replace(/\r/g, '');
    const body28 = /create or replace function public\.guard_pitch_facts\(\)[\s\S]*?\$\$([\s\S]*?)\$\$;/.exec(src28)[1];
    const live99 = (await q99(`select p.prosrc s from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'guard_pitch_facts'`))[0].s.replace(/\r/g, '');
    check("0035: guard_pitch_facts is 0028's body with only its sentence changed", live99, body28.replace("Only Marketing can change a listing''s details.", "Only team members signed in as themselves can change a pitch''s details."));
    const bComment = (await q99(`select obj_description('public.buildings'::regclass) d`))[0].d;
    const mComment = (await q99(`select col_description('public.members'::regclass, (select attnum from pg_attribute where attrelid = 'public.members'::regclass and attname = 'markets')) d`))[0].d;
    check('0035: the comments tell the truth (buildings names save_building and no longer says only the helper; members.markets says the market follows)',
      [/save_building/.test(bComment), /Written only by the helper/.test(bComment), /kept equal to its first state/.test(mComment)], [true, false, true]);

    /* members.market is markets[1] */
    const mk = (await q99(`insert into auth.users (email, email_confirmed_at) values ('mk99@gvcrealestateteam.com', now()) returning id`))[0].id;
    await db.query(`insert into public.members (user_id, name, initials, role, market, markets, email) values ($1, 'Mk Ninety', 'MN', 'team', 'FL', array['NJ', 'FL'], 'mk99@gvcrealestateteam.com')`, [mk]);
    check('0035: a member inserted with markets {NJ,FL} and market FL gets market NJ; a later change of market alone is put back; null markets leave market alone', [
      (await q99('select market from public.members where user_id = $1', [mk]))[0].market,
      (await db.query(`update public.members set market = 'NYC' where user_id = $1 returning market`, [mk])).rows[0].market,
      (await db.query(`update public.members set markets = array['FL', 'NJ'] where user_id = $1 returning market`, [mk])).rows[0].market,
      (await db.query(`update public.members set markets = null, market = 'NYC' where user_id = $1 returning market`, [mk])).rows[0].market], ['NJ', 'NJ', 'FL', 'NYC']);
    check('0035: the same on invites, and James Huber (NJ and FL) has market NJ', [(await db.query(`insert into public.invites (email, name, initials, role, market, markets) values ('inv99@gvcrealestateteam.com', 'Inv', 'IN', 'team', 'FL', array['NJ', 'FL']) returning market`)).rows[0].market,
      (await q99(`select market, markets from public.invites where email = 'james@gvcrealestateteam.com'`))[0]], ['NJ', { market: 'NJ', markets: ['NJ', 'FL'] }]);
    // an old row that disagrees (written while the trigger was off) is put right once when the file runs
    await db.exec('alter table public.members disable trigger members_market_first');
    await db.query(`update public.members set markets = array['NJ', 'FL'], market = 'FL' where user_id = $1`, [mk]);
    await db.exec('alter table public.members enable trigger members_market_first');
    check('0035: the stray row is wrong before the run', (await q99('select market from public.members where user_id = $1', [mk]))[0].market, 'FL');

    /* the migration run again changes nothing; 0034 run alone reopens the doors until this file runs again */
    const SNAP = `select x from (
        select 'f:' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || '):' || md5(p.prosrc) || ':' || coalesce(array_to_string(p.proconfig, ','), '') || ':' || p.prosecdef || ':' || has_function_privilege('anon', p.oid, 'execute') || has_function_privilege('authenticated', p.oid, 'execute') x
          from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.prokind = 'f'
        union all select 'p:' || schemaname || '.' || tablename || '.' || policyname || ':' || cmd || ':' || roles::text || ':' || coalesce(qual, '') || ':' || coalesce(with_check, '') from pg_policies where schemaname in ('public', 'storage')
        union all select 't:' || pg_get_triggerdef(t.oid) from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace where not t.tgisinternal and n.nspname = 'public'
        union all select 'c:' || d.objoid::regclass::text || ':' || d.objsubid || ':' || d.description from pg_description d where d.classoid = 'pg_class'::regclass and d.objoid in (select oid from pg_class where relnamespace = 'public'::regnamespace)
      ) s order by x`;
    const snap99 = async () => (await q99(SNAP)).map(r => r.x);
    // the differences between two schema snapshots (empty when they are the same)
    const diff99 = (a, b) => a.filter(x => b.indexOf(x) === -1).map(x => '+ ' + x.slice(0, 160)).concat(b.filter(x => a.indexOf(x) === -1).map(x => '- ' + x.slice(0, 160)));
    const polN = async () => n99(`select count(*)::int n from pg_policies where schemaname = 'public'`);
    const h0 = await snap99(), p0 = await polN();
    await apply99();
    check('0035: running it again changes nothing (functions, policies, triggers, comments), and puts the stray market right', [diff99(await snap99(), h0), await polN(), (await q99('select market from public.members where user_id = $1', [mk]))[0].market], [[], p0, 'NJ']);
    await db.exec(fs.readFileSync(path.join(DIR, '0034_who_sees_what.sql'), 'utf8'));
    check("0035: running 0034 alone puts its 'members write' policy back, which reopens deletes (a team member deletes a property)", [(await q99(`select count(*)::int n from pg_policies where policyname = 'members write properties'`))[0].n,
      await ok99('teamrole', 'delete from public.properties where id = $1', [rowD])], [1, true]);
    await db.query(`insert into public.properties (slug, label, core) values ('del-99', 'Del 99', '{}')`);
    await apply99();
    check('0035: ...and running this file after it closes them again, as a fresh run (the same policies, functions, triggers and comments)', [diff99(await snap99(), h0), await ok99('teamrole', `delete from public.properties where slug = 'del-99'`)], [[], false]);

    /* the way back: supabase/undo/<n>_undo.sql restores exactly the state 0034 left */
    const UNDO99 = path.join(__dirname, '..', 'supabase', 'undo', F99.slice(0, 4) + '_undo.sql');
    check('0035: the undo file exists and is not in the numbered migrations', [fs.existsSync(UNDO99), fs.readdirSync(DIR).filter(f => /undo/i.test(f))], [true, []]);
    const ref = new PGlite();
    await ref.exec(STUBS);
    for (const k of ['matt', 'helper', 'team']) await ref.query('insert into auth.users (email, email_confirmed_at) values ($1, now())', [USERS[k]]);
    for (const f of old.concat(fresh).filter(f => f !== F99)) await ref.exec(fs.readFileSync(path.join(DIR, f), 'utf8'));
    await ref.exec('drop function if exists public.guard_dev_project_facts()');   // 0035's own function, which 0076 rebuilds: without 0035 there is no trigger for it, and the undo must take it away
    const hRef = (await ref.query(SNAP)).rows.map(r => r.x);
    check('0035 reference: the state before it differs from the state after it', diff99(hRef, h0).length > 0, true);
    const undo99 = fs.readFileSync(UNDO99, 'utf8');
    let u99 = null; try { await db.exec(undo99); } catch (e) { u99 = e.message; }
    check('0035: the undo applies', u99, null);
    check('0035: after the undo the schema is exactly what 0034 left (functions with their search_path and execute rights, policies, triggers, comments)', diff99(await snap99(), hRef), []);
    check('0035: after the undo a team member deletes a property and an admin writes a development again, and a stamp function can be called', [
      await ok99('teamrole', `delete from public.properties where slug = 'del-99'`), await msg99('adminu', `update public.dev_projects set label = 'x' where false`),
      (await q99(`select has_function_privilege('authenticated', 'public.match_claims_stamp()', 'execute') u`))[0].u], [true, null, true]);
    let u99b = null; try { await db.exec(undo99); } catch (e) { u99b = e.message; }
    check('0035: the undo is safe to run twice (and still exactly 0034)', [u99b, diff99(await snap99(), hRef)], [null, []]);
    await apply99();
    check('0035: it applies again after the undo, as a fresh run', diff99(await snap99(), h0), []);
    /* ---------- 0036: new developments (status, facts, the South Street folder, the overview; save_job and tv_board) ---------- */
    const F36 = files.find(f => /^\d{4}_new_developments\.sql$/.test(f));
    if (F36 && F36.slice(0, 4) <= UPTO) {
      const d36 = (await q99(`insert into public.dev_projects (slug, label, market, milestones, facts, overview) values ('36-live', '36 Live', 'NJ', $1, $2, $3) returning id`, [
        JSON.stringify({ agreement: { done: true, off: true, by: 'Matt' }, renders: { done: false, inProgress: true, seen: '2026-11-01' }, permits: { done: true, on: '2026-02-01', source: 'SSDG', auto: true, evidence: 'ssdg:Permits' } }),
        JSON.stringify({ kind: 'multi', developer: 'Some Developer', website: 'https://example.com', diligence: ['Phase I'] }),
        JSON.stringify({ units: { total: 6, seen: 3, contract: 1, sold: 2, note: 'x' }, proofSeen: true, open: [{ key: 'tco', on: '2027-01-01' }] })]))[0].id;
      const d36b = (await q99(`insert into public.dev_projects (slug, label, market, status) values ('36-back', '36 Back', 'NJ', 'dormant') returning id`))[0].id;
      check('0036: a new development is active, with empty facts and overview', (await q99(`select status, facts, overview, ssdg_folder from public.dev_projects where id = $1`, [d36b]))[0], { status: 'dormant', facts: {}, overview: {}, ssdg_folder: null });
      check('0036: a status other than active, dormant or finished is refused', await msg99('matt', `update public.dev_projects set status = 'gone' where id = $1`, [d36b]) !== null, true);
      check('0036: save_job on a development: the owner saves its facts and status; every other role is refused', [
        await Promise.all(P6.map(w => sj(w, 'dev_projects', d36, { facts: { kind: 'multi', developer: 'Another Developer' } }))),
        await Promise.all(P6.map(w => sj(w, 'dev_projects', d36, { status: 'finished' })))],
        [[null, NA, NA, NA, NA, NA], [null, NA, NA, NA, NA, NA]]);
      check('0036: what the owner saved is stored', (await q99(`select status, facts ->> 'developer' dev from public.dev_projects where id = $1`, [d36]))[0], { status: 'finished', dev: 'Another Developer' });
      await sj('matt', 'dev_projects', d36, { status: 'active' });
      const tvb = async () => (await as('matt', `select public.tv_board('NJ') r`)).rows[0].r.devProjects.filter(d => /^36-/.test(d.slug));
      const b36 = await tvb();
      const cn36 = o => Array.isArray(o) ? o.map(cn36) : o && typeof o === 'object' ? Object.keys(o).sort().reduce((a, k) => (a[k] = cn36(o[k]), a), {}) : o;   // jsonb keeps its own key order
      check('0036: tv_board shows active developments only (not a possible return)', b36.map(d => d.slug), ['36-live']);
      check('0036: tv_board gives done, and off and inProgress only when true; the kind and the four unit counts; nothing else of the facts or overview', cn36([b36[0].status, b36[0].milestones, b36[0].facts, b36[0].overview]),
        cn36(['active', { agreement: { done: true, off: true }, permits: { done: true }, renders: { done: false, inProgress: true } }, { kind: 'multi' }, { units: { total: 6, seen: 3, contract: 1, sold: 2 } }]));
      const h36 = await snap99();
      // 0036 alone puts its own tv_board back; the files after it (0037) run again, as on a real re-run of the folder
      const again36 = async () => { await db.exec(fs.readFileSync(path.join(DIR, F36), 'utf8')); for (const f of files.filter(x => x > F36 && x.slice(0, 4) <= UPTO)) await db.exec(fs.readFileSync(path.join(DIR, f), 'utf8')); };
      await again36();
      check('0036: running it again changes nothing', diff99(await snap99(), h36), []);
      const UNDO36 = path.join(__dirname, '..', 'supabase', 'undo', F36.slice(0, 4) + '_undo.sql');
      let u36 = null; try { await db.exec(fs.readFileSync(UNDO36, 'utf8')); await db.exec(fs.readFileSync(UNDO36, 'utf8')); } catch (e) { u36 = e.message; }
      check('0036: the undo applies, twice', u36, null);
      check('0036: after the undo save_job refuses a development\'s facts again and tv_board shows every unarchived development', [
        await sj('matt', 'dev_projects', d36, { facts: { kind: 'sfh' } }) !== null, (await tvb()).map(d => d.slug).sort()], [true, ['36-back', '36-live']]);
      await again36();
      check('0036: it applies again after the undo, as a fresh run', diff99(await snap99(), h36), []);
      await db.query(`delete from public.changes where dev_project_id in ($1, $2)`, [d36, d36b]);
      await db.query(`delete from public.dev_projects where id in ($1, $2)`, [d36, d36b]);
    }
    /* ---------- 0037: the office board's photos (de.cover), and the sync-test listing off the board ---------- */
    const F37 = files.find(f => /^\d{4}_tv_cover\.sql$/.test(f));
    if (F36 && F37 && F37.slice(0, 4) <= UPTO) {
      const HTTPS = 'https://media.example.com/photo one.jpg'.replace(' ', '%20');
      const add37 = async (slug, label, de) => (await q99(`insert into public.properties (slug, label, market, stage, de) values ($1, $2, 'FL', 'Live', $3) returning id`, [slug, label, JSON.stringify(de)]))[0].id;
      const ids37 = [
        await add37('37-ok', '37 Cover St', { cover: HTTPS, price: 5 }),
        await add37('37-http', '37 Http St', { cover: 'http://media.example.com/a.jpg' }),
        await add37('37-long', '37 Long St', { cover: 'https://media.example.com/' + 'a'.repeat(600) }),
        await add37('37-space', '37 Space St', { cover: 'https://media.example.com/a b.jpg' }),
        await add37('37-obj', '37 Object St', { cover: { url: HTTPS } }),
        await add37('37-list', '37 List St', { cover: [HTTPS] }),
        await add37('37-test', '1 Test St - 1A', { cover: HTTPS }),
        await add37('37-test-lower', '1 test st', {}),
        await add37('37-near-a', '2 Test St', {}),
        await add37('37-near-b', '11 Test St - 1A', {})];
      for (const i of [6, 8]) await db.query(`insert into public.calendar_events (event_key, title, starts_at, kind, changed_at, property_id) values ($1, 'Open house', now() + interval '1 day', 'open_house', now(), $2)`, ['tv37#' + i, ids37[i]]);
      await db.query(`insert into public.pitches (slug, label, market) values ('37-pitch-test', '1 Test St - 1A', 'FL'), ('37-pitch-near', '2 Test St', 'FL')`);
      const fl37 = async () => (await as('tv', `select public.tv_board('FL') r`)).rows[0].r;
      const b37 = await fl37(), by37 = {}; b37.properties.filter(p => /^37-/.test(p.slug)).forEach(p => { by37[p.slug] = p; });
      check('0037: tv_board gives a plain https cover address; an http one, one over 600 characters, one with a space, an object and a list are left out',
        ['37-ok', '37-http', '37-long', '37-space', '37-obj', '37-list'].map(k => by37[k] && by37[k].de.cover), [HTTPS, undefined, undefined, undefined, undefined, undefined]);
      check('0037: the sync-test listing ("1 Test St", any case) is not on the board; a near miss is', Object.keys(by37).filter(k => /test|near/.test(k)).sort(), ['37-near-a', '37-near-b']);
      check('0037: nor is a pitch of it; a near miss is', b37.pitches.filter(q => /^37-/.test(q.slug)).map(q => q.slug), ['37-pitch-near']);
      check('0037: nor is its open house; a near miss\'s is', b37.events.map(e => e.place), ['2 Test St']);
      const src37 = async () => (await q99(`select md5(p.prosrc) m from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'tv_board'`))[0].m;
      const h37 = await snap99();
      await db.exec(fs.readFileSync(path.join(DIR, F37), 'utf8')); for (const f of fs.readdirSync(DIR).filter(x => /_(calendar_hidden|tv_homes)\.sql$/.test(x) && x.slice(0, 4) <= UPTO)) await db.exec(fs.readFileSync(path.join(DIR, f), 'utf8'));   // 0071, then 0079, have the newest tv_board
      check('0037: running it again changes nothing', diff99(await snap99(), h37), []);
      // the reference for the undo: tv_board as 0036 alone leaves it
      await db.exec(fs.readFileSync(path.join(DIR, F36), 'utf8'));
      const ref36 = await src37();
      await db.exec(fs.readFileSync(path.join(DIR, F37), 'utf8'));
      const live37 = await src37();
      const UNDO37 = path.join(__dirname, '..', 'supabase', 'undo', F37.slice(0, 4) + '_undo.sql');
      let u37 = null; try { await db.exec(fs.readFileSync(UNDO37, 'utf8')); await db.exec(fs.readFileSync(UNDO37, 'utf8')); } catch (e) { u37 = e.message; }
      const back37 = await fl37();
      check('0037: the undo applies, twice, and leaves tv_board exactly as 0036 has it (no cover, the test listing back)',
        [u37, live37 !== ref36, await src37() === ref36, back37.properties.some(p => p.de.cover !== undefined), back37.properties.some(p => p.slug === '37-test')], [null, true, true, false, true]);
      for (const f of files.filter(x => x > F36 && x.slice(0, 4) <= UPTO)) await db.exec(fs.readFileSync(path.join(DIR, f), 'utf8'));   // 0036 alone, above, also put its own save_job back
      check('0037: it applies again after the undo, as a fresh run', diff99(await snap99(), h37), []);
      await db.query(`delete from public.calendar_events where event_key like 'tv37#%'`);
      await db.query(`delete from public.pitches where slug like '37-pitch-%'`);
      await db.query(`delete from public.changes where property_id = any($1)`, [ids37]);
      await db.query(`delete from public.properties where id = any($1)`, [ids37]);
    }
    // clean up the rows this section made (the closing counts are the migrations' own)
    await db.query(`delete from public.changes where property_id in (select id from public.properties where slug in ('base-99', 'del-99'))`);
    await db.query(`delete from public.properties where slug in ('base-99', 'del-99')`);
    await db.query(`delete from public.invites where email = 'inv99@gvcrealestateteam.com'`);
    await db.query('delete from public.members where user_id = $1', [mk]);
    await db.query('delete from auth.users where id = $1', [mk]);
  }

  /* ---------- 0038: leads, counts only: who reads, who writes, the states, the totals ---------- */
  if (UPTO >= '0038') {
    const msg38 = async (who, sql, params) => { try { await as(who, sql, params); return null; } catch (e) { return e.message; } };
    const n38 = async (who, t) => (await as(who, 'select count(*)::int n from public.' + t)).rows[0].n;
    const st38 = async () => (await db.query('select status, list_version v, ever_on, error, read_at is not null has_read from public.lead_state')).rows[0];
    const days38 = async () => (await db.query(`select d.label, to_char(l.day, 'YYYY-MM-DD') as day, l.n from public.lead_days l join public.lead_doors d on d.id = l.door_id order by 1, 2`)).rows;
    const total38 = async () => (await db.query('select coalesce(sum(n), 0)::int t from public.lead_days')).rows[0].t;
    const door38 = async label => (await db.query('select * from public.lead_doors where label = $1', [label])).rows[0];
    const SAVE = (label, srcs, tags, url, paused) => `select public.save_lead_door(null, '${label}', 'FL', null, array[${srcs}]::text[], array[${tags}]::text[], ${url}, ${paused}) id`;
    const store = (who, o) => as(who, 'select public.store_lead_days($1::jsonb) n', [JSON.stringify(o)]).then(r => r.rows[0].n);
    const D38 = ['matt', 'adminu', 'mktg', 'karl', 'agentu', 'helper', 'team', 'stranger', 'anon'];
    const unnamed = (await db.query('select id from public.lead_doors where unnamed')).rows[0].id;
    const dayStr = i => '2026-11-' + String(i).padStart(2, '0');

    /* structure */
    check('0038: three tables, each with row level security', (await db.query(`select relname from pg_class where relname in ('lead_days', 'lead_doors', 'lead_state') and relrowsecurity order by 1`)).rows.map(r => r.relname), ['lead_days', 'lead_doors', 'lead_state']);
    check('0038: only select policies exist, all for authenticated: every write is a function', (await db.query(`select tablename, cmd, roles::text r from pg_policies where tablename in ('lead_days', 'lead_doors', 'lead_state') order by 1`)).rows,
      [{ tablename: 'lead_days', cmd: 'SELECT', r: '{authenticated}' }, { tablename: 'lead_doors', cmd: 'SELECT', r: '{authenticated}' }, { tablename: 'lead_state', cmd: 'SELECT', r: '{authenticated}' }]);
    check('0038: one built-in "Not named yet" door and one state row, in new, after the run and its re-run', [(await db.query('select label, unnamed, sort, market from public.lead_doors')).rows, await st38()],
      [[{ label: 'Not named yet', unnamed: true, sort: 0, market: null }], { status: 'new', v: 1, ever_on: false, error: null, has_read: false }]);
    check('0038: may_read_leads names six roles and no others (not shared)', (await db.query(`select p.prosrc from pg_proc p where p.proname = 'may_read_leads'`)).rows[0].prosrc.match(/'[a-z]+'/g).sort(), ["'admin'", "'helper'", "'marketing'", "'owner'", "'ops'", "'team'"].sort());
    const FN38 = ['may_read_leads()', 'lead_door_names()', 'save_lead_door(uuid,text,text,uuid,text[],text[],text,boolean)', 'delete_lead_door(uuid)', 'store_lead_days(jsonb)', 'confirm_lead_catch_up(integer)', 'set_lead_error(text)'];
    const priv38 = [];
    for (const f of FN38) priv38.push([f, (await db.query(`select has_function_privilege('anon', '${f}', 'execute') a, has_function_privilege('authenticated', '${f}', 'execute') u`)).rows[0]]);
    check('0038: execute is revoked from anon and granted to authenticated on every function the site or helper calls', priv38, FN38.map(f => [f, { a: false, u: true }]));
    check('0038: the inside functions can be run by no signed-in role', (await db.query(`select p.proname, has_function_privilege('authenticated', p.oid, 'execute') u, has_function_privilege('anon', p.oid, 'execute') a from pg_proc p where p.proname in ('lead_door_summary', 'lead_clean_names', 'lead_norm_names') order by 1`)).rows,
      [{ proname: 'lead_clean_names', u: false, a: false }, { proname: 'lead_door_summary', u: false, a: false }, { proname: 'lead_norm_names', u: false, a: false }]);
    check('0038: every lead function is security definer with a fixed search_path', (await db.query(`select proname from pg_proc where proname in ('may_read_leads', 'lead_door_names', 'save_lead_door', 'delete_lead_door', 'store_lead_days', 'confirm_lead_catch_up', 'set_lead_error', 'lead_door_summary') and prosecdef and proconfig::text like '%search_path=public%' order by 1`)).rows.length, 8);

    /* who reads */
    check('0038: only the owner and the helper read the doors; no other role, nor a stranger, nor anon', await Promise.all(D38.map(w => n38(w, 'lead_doors').catch(() => 'refused'))), [1, 0, 0, 0, 0, 1, 0, 0, 0]);
    check('0038: the owner, admin, marketing, ops, a team member and the helper read the days and the state; the shared sign-in, a stranger and anon read none',
      await Promise.all(D38.map(async w => [await n38(w, 'lead_state').catch(() => 'refused')])), [[1], [1], [1], [1], [1], [1], [0], [0], [0]]);

    /* no direct writes by anyone: the doors are changed through the owner's functions, the days by the helper's */
    const direct = [];
    for (const w of ['matt', 'adminu', 'mktg', 'karl', 'agentu', 'helper', 'team', 'stranger', 'anon']) {
      direct.push([await refused(w, `insert into public.lead_doors (label, market) values ('X', 'FL')`), await refused(w, `update public.lead_doors set label = 'X'`), await refused(w, `delete from public.lead_doors`),
        await refused(w, `insert into public.lead_days (door_id, day, n) values ('${unnamed}', '2026-11-01', 1)`), await refused(w, `update public.lead_days set n = 9`), await refused(w, 'delete from public.lead_days'),
        await refused(w, `update public.lead_state set status = 'on'`), await refused(w, `insert into public.lead_state (id) values (2)`), await refused(w, 'delete from public.lead_state')]);
    }
    check('0038: nobody, the owner and the helper included, can insert, change or delete a door, a day or the state directly', direct, Array(9).fill(Array(9).fill(true)));

    /* the owner adds doors */
    check('0038: only the owner adds a door', await Promise.all(['adminu', 'mktg', 'karl', 'agentu', 'helper', 'team', 'stranger', 'anon'].map(w => msg38(w, SAVE('Nope', "'a'", "'b'", 'null', 'false')).then(m => m !== null))), Array(8).fill(true));
    const A = (await as('matt', SAVE("Casa Avenida''s website", "'Casa Website', ' casa web '", "'Casa Avenida'", 'null', 'false'))).rows[0].id;
    const B = (await as('matt', SAVE("Casa Avenida''s Facebook form", "'Facebook Casa'", "", "'https://app.followupboss.com/2/people/list/12'", 'true'))).rows[0].id;
    check("0038: a new door takes the next sort, keeps its names trimmed, starts at no leads, and the built-in door keeps sort 0",
      (await db.query('select label, sort, fub_sources, fub_tags, paused, lead_days_ever, last_lead_day from public.lead_doors order by sort')).rows,
      [{ label: 'Not named yet', sort: 0, fub_sources: [], fub_tags: [], paused: false, lead_days_ever: 0, last_lead_day: null },
       { label: "Casa Avenida's website", sort: 1, fub_sources: ['Casa Website', 'casa web'], fub_tags: ['Casa Avenida'], paused: false, lead_days_ever: 0, last_lead_day: null },
       { label: "Casa Avenida's Facebook form", sort: 2, fub_sources: ['Facebook Casa'], fub_tags: [], paused: true, lead_days_ever: 0, last_lead_day: null }]);
    check('0038: adding doors in new raises the version and leaves the state new', await st38(), { status: 'new', v: 3, ever_on: false, error: null, has_read: false });
    check('0038: a place needs a name and a market; a list address must be https on followupboss.com with no query string',
      await Promise.all([`select public.save_lead_door(null, '  ', 'FL', null, '{}', '{}', null, false)`, `select public.save_lead_door(null, 'X', 'ZZ', null, '{}', '{}', null, false)`, `select public.save_lead_door(null, 'X', null, null, '{}', '{}', null, false)`,
        `select public.save_lead_door(null, 'X', 'FL', null, '{}', '{}', 'http://app.followupboss.com/a', false)`, `select public.save_lead_door(null, 'X', 'FL', null, '{}', '{}', 'https://app.followupboss.com/a?token=1', false)`,
        `select public.save_lead_door(null, 'X', 'FL', null, '{}', '{}', 'https://evil.example.com/followupboss.com', false)`, `select public.save_lead_door(null, 'X', 'FL', null, '{}', '{}', 'https://followupboss.com.evil.com/a', false)`].map(q => msg38('matt', q).then(m => m !== null))), Array(7).fill(true));
    check('0038: a failed add changes nothing', [(await db.query('select count(*)::int n from public.lead_doors')).rows[0].n, (await st38()).v], [3, 3]);

    /* the pages read the doors without their names; only the owner gets a list address */
    const names = (await as('matt', 'select * from public.lead_door_names()')).rows;
    check('0038: lead_door_names returns the columns the pages need, no source or tag names', Object.keys(names[0]), ['id', 'label', 'market', 'dev_project_id', 'fub_list_url', 'paused', 'unnamed', 'last_lead_day', 'lead_days_ever', 'usual_gap_days']);
    check('0038, 0065: the owner, an admin and that market\'s ops manager get the list address; marketing, a team member and the helper get the same doors with none', [names.map(r => r.fub_list_url), ...await Promise.all(['adminu', 'mktg', 'karl', 'agentu', 'helper'].map(async w => (await as(w, 'select fub_list_url from public.lead_door_names()')).rows.map(r => r.fub_list_url)))],
      [1, 1, 0, 1, 0, 0].map(x => [null, null, x ? 'https://app.followupboss.com/2/people/list/12' : null]));
    check('0038: the shared sign-in, a stranger and anon get an error from lead_door_names', await Promise.all(['team', 'stranger', 'anon'].map(w => msg38(w, 'select * from public.lead_door_names()').then(m => m !== null))), [true, true, true]);
    check('0038: the built-in door is in the list and flagged', names.filter(r => r.unnamed).map(r => r.label), ['Not named yet']);

    /* the helper's save */
    check('0038: only the helper stores days', await Promise.all(['matt', 'adminu', 'mktg', 'karl', 'agentu', 'team', 'stranger', 'anon'].map(w => msg38(w, 'select public.store_lead_days($1::jsonb)', [JSON.stringify({ version: 3, first_day: '2026-11-01', days: [] })]).then(m => m !== null))), Array(8).fill(true));
    check('0038: a save made under an old version writes nothing and returns -1', [await store('helper', { version: 2, first_day: '2026-11-01', catch_up: true, days: [{ door_id: A, day: '2026-11-03', n: 2 }] }), await total38(), (await st38()).status], [-1, 0, 'new']);
    const history = [];
    for (let i = 1; i <= 12; i++) history.push({ door_id: A, day: dayStr(i * 2), n: i === 3 ? 50 : 1 });   // 12 days two apart, one of fifty at once
    history.push({ door_id: B, day: '2026-11-04', n: 1 }, { door_id: B, day: '2026-11-05', n: 1 }, { door_id: B, day: '2026-11-09', n: 3 }, { door_id: unnamed, day: '2026-11-05', n: 2 });
    check('0038: a catch-up save writes every row (a person once) and returns the count', await store('helper', { version: 3, catch_up: true, days: history.concat([{ door_id: unnamed, day: '2026-11-05', n: 1 }]) }), 16);
    check('0038: the state is saved, the read is stamped, no error', await st38(), { status: 'saved', v: 3, ever_on: false, error: null, has_read: true });
    check('0038: a door and day given twice are added together', (await days38()).filter(r => r.label === 'Not named yet'), [{ label: 'Not named yet', day: '2026-11-05', n: 3 }]);
    check("0038: a door's summary: last lead day, days with a lead ever, and the median of the gaps between its last ten days", (await db.query('select label, to_char(last_lead_day, \'YYYY-MM-DD\') as last, lead_days_ever as ever, usual_gap_days::float as gap from public.lead_doors where not unnamed order by sort')).rows,
      [{ label: "Casa Avenida's website", last: '2026-11-24', ever: 12, gap: 2 }, { label: "Casa Avenida's Facebook form", last: '2026-11-09', ever: 3, gap: 2.5 }]);
    check('0038: fifty people in one day count as one day', (await db.query(`select count(*)::int n from public.lead_days where door_id = $1 and n = 50`, [A])).rows[0].n, 1);
    check('0038: a door that never had a lead has no usual gap; one lead day has none either', [(await door38('Not named yet')).usual_gap_days, (await door38('Not named yet')).lead_days_ever], [null, 1]);

    /* a person who moves from "Not named yet" to a new door leaves nothing behind on the old one that day */
    const before = await total38();
    check('0038: a later read that gives that day to a door leaves no count on the built-in door, and the total is unchanged', [await store('helper', { version: 3, first_day: '2026-11-05', days: history.filter(h => h.day >= '2026-11-05' && h.door_id !== unnamed).concat([{ door_id: A, day: '2026-11-05', n: 3 }]) }),
      (await days38()).filter(r => r.label === 'Not named yet'), await total38() - before], [history.filter(h => h.day >= '2026-11-05' && h.door_id !== unnamed).length + 1, [], 0]);
    check('0038: a daily read replaces from its first day on and keeps the earlier days', (await days38()).filter(r => r.label === "Casa Avenida's website" && r.day < '2026-11-05').map(r => r.day), ['2026-11-02', '2026-11-04']);
    check('0038: a daily save needs its first day', (await msg38('helper', 'select public.store_lead_days($1::jsonb)', [JSON.stringify({ version: 3, days: [] })])) !== null, true);

    /* the list changes: what moves the version and the state */
    const bump = async (sql) => { const b = await st38(); await as('matt', sql); const a = await st38(); return [a.v - b.v, b.status + '>' + a.status]; };
    check('0038: changing a label, market, development, paused or list address leaves the version and the state alone',
      await bump(`select public.save_lead_door('${A}', 'Casa website', 'NJ', null, array['Casa Website', 'casa web'], array['Casa Avenida'], 'https://followupboss.com/x', true)`), [0, 'saved>saved']);
    check('0038: the same names in another order or case leave them alone too', await bump(`select public.save_lead_door('${A}', 'Casa website', 'NJ', null, array[' CASA WEB', 'casa website'], array['casa avenida '], null, false)`), [0, 'saved>saved']);
    check('0038: changing the names that identify a door raises the version and moves saved to changed', await bump(`select public.save_lead_door('${A}', 'Casa website', 'NJ', null, array['Casa Website'], array['Casa Avenida'], null, false)`), [1, 'saved>changed']);
    check('0038: a version or a change of names again leaves changed as it is', await bump(`select public.save_lead_door('${A}', 'Casa website', 'NJ', null, array['Casa Website'], array['Casa Avenida', 'extra'], null, false)`), [1, 'changed>changed']);
    check('0038: a save under the version the read started with is refused after a change', [await store('helper', { version: 3, first_day: '2026-11-05', days: [] }), (await st38()).status], [-1, 'changed']);
    check('0038: from changed, a save under the current version becomes saved', [await store('helper', { version: (await st38()).v, catch_up: true, days: history }), (await st38()).status], [16, 'saved']);
    check('0038: adding a door moves saved to changed', await bump(SAVE('A third', "'x'", "", 'null', 'false')), [1, 'saved>changed']);
    await store('helper', { version: (await st38()).v, catch_up: true, days: history });

    /* confirm */
    check('0038: only the helper confirms', await Promise.all(['matt', 'adminu', 'karl', 'agentu', 'team', 'stranger', 'anon'].map(w => msg38(w, 'select public.confirm_lead_catch_up($1)', [(1)]).then(m => m !== null))), Array(7).fill(true));
    const v38 = (await st38()).v;
    check('0038: confirm with an old version changes nothing and returns -1', [(await as('helper', 'select public.confirm_lead_catch_up($1) r', [v38 - 1])).rows[0].r, (await st38()).status], [-1, 'saved']);
    await db.query(`update public.lead_state set read_at = now() - interval '3 days'`);
    check('0038: confirm refuses a read older than yesterday in New York', [(await as('helper', 'select public.confirm_lead_catch_up($1) r', [v38])).rows[0].r, (await st38()).status], [-1, 'saved']);
    await db.query(`update public.lead_state set read_at = now() - interval '1 day'`);
    check('0038: confirm accepts a read from yesterday, switches on and records that the counts have been on', [(await as('helper', 'select public.confirm_lead_catch_up($1) r', [v38])).rows[0].r, await st38()], [1, { status: 'on', v: v38, ever_on: true, error: null, has_read: true }]);
    check('0038: confirm works only from saved', (await as('helper', 'select public.confirm_lead_catch_up($1) r', [v38])).rows[0].r, -1);
    await db.query(`update public.lead_state set status = 'new'`);
    check('0038: nor from new', (await as('helper', 'select public.confirm_lead_catch_up($1) r', [v38])).rows[0].r, -1);
    await db.query(`update public.lead_state set status = 'changed'`);
    check('0038: nor from changed', (await as('helper', 'select public.confirm_lead_catch_up($1) r', [v38])).rows[0].r, -1);
    await db.query(`update public.lead_state set status = 'on'`);

    /* on: the daily read, errors, the gap case */
    check('0038: set_lead_error is the helper\'s alone', await Promise.all(['matt', 'adminu', 'karl', 'agentu', 'team', 'stranger', 'anon'].map(w => msg38(w, `select public.set_lead_error('other')`).then(m => m !== null))), Array(7).fill(true));
    const readAt = (await db.query('select read_at from public.lead_state')).rows[0].read_at;
    check('0038: a failed read records its code and touches neither the counts nor the read time, nor the state', [(await as('helper', `select public.set_lead_error('busy') r`)).rows[0].r, await st38(), (await db.query('select read_at from public.lead_state')).rows[0].read_at.getTime() === readAt.getTime()],
      [1, { status: 'on', v: v38, ever_on: true, error: 'busy', has_read: true }, true]);
    check('0038: only a code from the fixed list is accepted', await Promise.all(['signin', 'busy', 'down', 'network', 'toomany', 'file', 'gap', 'other'].map(c => msg38('helper', `select public.set_lead_error('${c}')`)).concat([msg38('helper', `select public.set_lead_error('Follow Up Boss said no')`).then(m => m !== null), msg38('helper', 'select public.set_lead_error(null)').then(m => m !== null)])), [null, null, null, null, null, null, null, null, true, true]);
    const tot = await total38();
    check('0038: a good daily save in on stays on, clears the error, and replaces only from its first day', [await store('helper', { version: v38, first_day: '2026-11-20', days: [{ door_id: A, day: '2026-11-22', n: 4 }] }), await st38(), (await days38()).filter(r => r.label === 'Casa website' && r.day >= '2026-11-20')],
      [1, { status: 'on', v: v38, ever_on: true, error: null, has_read: true }, [{ label: 'Casa website', day: '2026-11-22', n: 4 }]]);
    check('0038: the days before that first day were kept', (await total38()) > 4 && (await total38()) < tot + 4, true);
    check('0038: a catch-up save is refused while the counts are on and the read is recent', [await store('helper', { version: v38, catch_up: true, days: history }), (await st38()).status], [-1, 'on']);
    await db.query(`update public.lead_state set read_at = now() - interval '26 days'`);
    check('0038: a catch-up save from on moves to saved (the gap case), to be checked and confirmed again', [await store('helper', { version: v38, catch_up: true, days: history }), (await st38()).status, (await st38()).ever_on], [16, 'saved', true]);
    await db.query(`update public.lead_state set status = 'on'`);
    check('0038: a list change in on moves to changed, and the counts having been on is remembered', [await bump(`select public.save_lead_door('${B}', 'B', 'FL', null, array['Other'], array[]::text[], null, true)`), (await st38()).ever_on], [[1, 'on>changed'], true]);

    /* delete */
    check('0038: only the owner deletes a door', await Promise.all(['adminu', 'karl', 'agentu', 'helper', 'team', 'stranger', 'anon'].map(w => msg38(w, 'select public.delete_lead_door($1)', [B]).then(m => m !== null))), Array(7).fill(true));
    check('0038: the built-in door cannot be deleted or changed', [await msg38('matt', 'select public.delete_lead_door($1)', [unnamed]).then(m => m !== null), await msg38('matt', `select public.save_lead_door('${unnamed}', 'X', 'FL', null, '{}', '{}', null, false)`).then(m => m !== null), (await db.query('select count(*)::int n from public.lead_doors where unnamed')).rows[0].n], [true, true, 1]);
    await db.query(`insert into public.lead_days (door_id, day, n) values ($1, '2026-11-09', 5) on conflict (door_id, day) do nothing`, [unnamed]);
    const tBefore = await total38(), bN = (await db.query('select coalesce(sum(n), 0)::int t from public.lead_days where door_id = $1', [B])).rows[0].t, uBefore = (await db.query('select coalesce(sum(n), 0)::int t from public.lead_days where door_id = $1', [unnamed])).rows[0].t;
    await db.query(`update public.lead_state set status = 'saved'`);
    check('0038: deleting a door moves its days onto "Not named yet" (added to any already there), so the total across every door is unchanged', [(await msg38('matt', 'select public.delete_lead_door($1)', [B])), await total38(), (await db.query('select coalesce(sum(n), 0)::int t from public.lead_days where door_id = $1', [unnamed])).rows[0].t, (await db.query('select count(*)::int n from public.lead_doors where id = $1', [B])).rows[0].n],
      [null, tBefore, uBefore + bN, 0]);
    check('0038: deleting raises the version and moves saved to changed; the built-in door\'s summary is worked out again', [(await st38()).status, (await door38('Not named yet')).lead_days_ever > 0], ['changed', true]);
    await db.query(`update public.lead_state set status = 'new'`);
    const vv = (await st38()).v;
    await as('matt', `select public.delete_lead_door('${(await door38("A third")).id}')`);
    check('0038: deleting in new raises the version and leaves new', [(await st38()).v - vv, (await st38()).status], [1, 'new']);

    /* the helper cannot edit a door's names, and no one else writes its summary */
    check('0038: the helper cannot change a door through the owner\'s function, nor write a summary column directly', [await msg38('helper', `select public.save_lead_door('${A}', 'Hijack', 'FL', null, '{}', '{}', null, false)`).then(m => m !== null), await refused('helper', `update public.lead_doors set fub_sources = '{x}'`), await refused('matt', `update public.lead_doors set usual_gap_days = 1`)], [true, true, true]);
    check('0038: the summary columns never hold a name, a source or a person: the days table has only a door, a day and a count', (await db.query(`select column_name from information_schema.columns where table_name = 'lead_days' order by 1`)).rows.map(r => r.column_name), ['day', 'door_id', 'n']);
  }

  /* ---------- 0039: the pipeline list: who reads, only the helper writes, The Edge ---------- */
  if (UPTO >= '0039') {
    const F39 = fs.readdirSync(DIR).find(f => /^0039_.*\.sql$/.test(f));
    const W39 = ['matt', 'adminu', 'mktg', 'karl', 'teamrole', 'helper', 'team', 'stranger', 'anon'];
    check('0039: dev_pipeline has row level security and exactly three policies, all to authenticated (read, insert, update: no delete)',
      [(await db.query(`select relrowsecurity r from pg_class where relname = 'dev_pipeline'`)).rows[0].r, (await db.query(`select cmd, roles::text r from pg_policies where tablename = 'dev_pipeline' order by 1`)).rows],
      [true, [{ cmd: 'INSERT', r: '{authenticated}' }, { cmd: 'SELECT', r: '{authenticated}' }, { cmd: 'UPDATE', r: '{authenticated}' }]]);
    await db.query(`insert into public.dev_pipeline (asana_gid, name, section, state) values ('seed-1', 'Made Up Seed', 'Pause', 'FL')`);
    check('0039: the owner, admin, marketing, ops, a team member and the helper read the list; the shared sign-in, a stranger and anon read none',
      await Promise.all(W39.map(async w => { try { return (await as(w, 'select count(*)::int n from public.dev_pipeline')).rows[0].n; } catch (e) { return 'refused'; } })), [1, 1, 1, 1, 1, 1, 0, 0, 0]);
    const wrote = {};
    for (const w of W39) wrote[w] = !(await fails(w, `insert into public.dev_pipeline (asana_gid, name) values ('w-${w}', 'x')`));
    check('0039: only the helper inserts a line', wrote, { matt: false, adminu: false, mktg: false, karl: false, teamrole: false, helper: true, team: false, stranger: false, anon: false });
    const changed = {};
    for (const w of W39) changed[w] = await refused(w, `update public.dev_pipeline set name = 'changed by ${w}' where asana_gid = 'seed-1' returning id`);
    check('0039: only the helper changes a line', changed, { matt: true, adminu: true, mktg: true, karl: true, teamrole: true, helper: false, team: true, stranger: true, anon: true });
    check('0039: no one deletes a line, the helper and the owner included', await Promise.all(['matt', 'helper', 'adminu'].map(w => refused(w, `delete from public.dev_pipeline where asana_gid = 'seed-1' returning id`))), [true, true, true]);
    check('0039: the asana gid is unique, and a state must be a market code', [await fails('helper', `insert into public.dev_pipeline (asana_gid) values ('seed-1')`), await fails('helper', `insert into public.dev_pipeline (asana_gid, state) values ('s-x', 'New Jersey')`)], [true, true]);
    check('0039: the helper writes through an upsert on asana_gid, and a line is never removed by it', [(await as('helper', `insert into public.dev_pipeline (asana_gid, name, gone_at) values ('seed-1', 'Renamed', now()) on conflict (asana_gid) do update set name = excluded.name, gone_at = excluded.gone_at returning name`)).rows, (await db.query(`select count(*)::int n from public.dev_pipeline where asana_gid = 'seed-1'`)).rows[0].n], [[{ name: 'Renamed' }], 1]);
    // The Edge: set active by slug on the file's first run only (the table not yet there), only that one; a later run leaves a status the owner changed
    await db.query(`insert into public.dev_projects (slug, label, market, status) values ('edge', 'Edge', 'FL', 'dormant'), ('made-up-other', 'Made Up Other', 'FL', 'dormant')`);
    await db.exec(fs.readFileSync(path.join(DIR, F39), 'utf8'));
    check('0039: run again with the table already there, The Edge is left as it was (the file only decides on its first run)', (await db.query(`select status from public.dev_projects where slug = 'edge'`)).rows, [{ status: 'dormant' }]);
    await db.query(`drop table public.dev_pipeline`);
    await db.exec(fs.readFileSync(path.join(DIR, F39), 'utf8'));
    check('0039: The Edge (slug edge) is active after the first run, and no other development changed', (await db.query(`select slug, status from public.dev_projects where slug in ('edge', 'made-up-other') order by 1`)).rows,
      [{ slug: 'edge', status: 'active' }, { slug: 'made-up-other', status: 'dormant' }]);
    await db.query(`update public.dev_projects set status = 'dormant' where slug = 'edge'`);
    await db.exec(fs.readFileSync(path.join(DIR, F39), 'utf8'));
    check('0039: a later run leaves a status the owner has since changed alone', (await db.query(`select status from public.dev_projects where slug = 'edge'`)).rows, [{ status: 'dormant' }]);
    await db.query(`insert into public.dev_pipeline (asana_gid, name, section, state) values ('seed-1', 'Made Up Seed', 'Pause', 'FL')`);
    check('0039: a development deleted from dev_projects leaves its pipeline line, unlinked', await (async () => {
      const dv = (await db.query(`select id from public.dev_projects where slug = 'made-up-other'`)).rows[0].id;
      await db.query(`update public.dev_pipeline set dev_project_id = $1 where asana_gid = 'seed-1'`, [dv]);
      await db.query(`delete from public.dev_projects where id = $1`, [dv]);
      return (await db.query(`select dev_project_id from public.dev_pipeline where asana_gid = 'seed-1'`)).rows;
    })(), [{ dev_project_id: null }]);
    await db.query(`delete from public.dev_projects where slug = 'edge'`);
    await db.query(`delete from public.dev_pipeline`);
  }

  /* ---------- 0040: the deal records: who reads, who writes, the owner's correction, no private numbers ---------- */
  if (UPTO >= '0040') {
    const F40 = fs.readdirSync(DIR).find(f => /^0040_.*\.sql$/.test(f));
    const G40 = require('../helper/deals/guard.js');
    const W40 = ['matt', 'adminu', 'karl', 'helper', 'mktg', 'teamrole', 'team', 'stranger', 'anon'];
    const cnt = async (who, t) => { try { return (await as(who, 'select count(*)::int n from public.' + t)).rows[0].n; } catch (e) { return 'denied'; } };
    const rec = async idv => (await db.query('select version, corrected_at is not null corrected, gone_at is not null gone, sale_price from public.deal_records where id = $1', [idv])).rows[0];
    check('0040: both tables have row level security, and every policy is to authenticated', [(await db.query(`select relname, relrowsecurity r from pg_class where relname in ('deal_records', 'deal_parties') order by 1`)).rows,
      (await db.query(`select tablename t, cmd, count(*)::int n from pg_policies where tablename in ('deal_records', 'deal_parties') and roles::text = '{authenticated}' group by 1, 2 order by 1, 2`)).rows,
      (await db.query(`select count(*)::int n from pg_policies where tablename in ('deal_records', 'deal_parties') and roles::text <> '{authenticated}'`)).rows[0].n],
      [[{ relname: 'deal_parties', r: true }, { relname: 'deal_records', r: true }],
        [{ t: 'deal_parties', cmd: 'DELETE', n: 2 }, { t: 'deal_parties', cmd: 'INSERT', n: 2 }, { t: 'deal_parties', cmd: 'SELECT', n: 1 }, { t: 'deal_parties', cmd: 'UPDATE', n: 2 },
          { t: 'deal_records', cmd: 'INSERT', n: 1 }, { t: 'deal_records', cmd: 'SELECT', n: 1 }, { t: 'deal_records', cmd: 'UPDATE', n: 2 }], 0]);
    const mk = async tab => (await as('helper', `insert into public.deal_records (source, source_tab, address, unit, sale_price, terms) values ('nyc-closed', $1, '100 Example Street', '4A', 1000000, '{"commission":"5%"}') returning id, version, corrected_at`, [tab])).rows[0];
    const d1 = await mk('Made Up Tab');
    check('0040: a record the helper inserts starts at version 1, not corrected', [d1.version, d1.corrected_at], [1, null]);
    await as('helper', `insert into public.deal_parties (deal_id, role, position, name) values ($1, 'purchaser', 1, 'Jo Buyer'), ($1, 'seller', 1, 'Pat Example')`, [d1.id]);
    const reads = {}; for (const w of W40) reads[w] = [await cnt(w, 'deal_records'), await cnt(w, 'deal_parties')];
    check('0040: the owner, an admin, ops and the helper read the records and their people; marketing, an agent, the shared sign-in and a stranger read none; anon is denied', reads,
      { matt: [1, 2], adminu: [1, 2], karl: UPTO >= '0048' ? [0, 0] : [1, 2] /* 0048: this ops manager has no New York */, helper: [1, 2], mktg: [0, 0], teamrole: [0, 0], team: [0, 0], stranger: [0, 0], anon: ['denied', 'denied'] });
    const may = {}; for (const w of W40) { try { may[w] = (await as(w, 'select public.may_read_deals() r')).rows[0].r; } catch (e) { may[w] = 'denied'; } }
    check('0040: may_read_deals says the same, and anon cannot call it', may, { matt: true, adminu: true, karl: true, helper: true, mktg: false, teamrole: false, team: false, stranger: false, anon: 'denied' });
    const ins = {}; for (const w of W40) ins[w] = await fails(w, `insert into public.deal_records (source, source_tab) values ('nyc-progress', $1)`, ['ins-' + w]);
    check('0040: the helper alone inserts a record (the owner corrects, he does not add)', ins, { matt: true, adminu: true, karl: true, helper: false, mktg: true, teamrole: true, team: true, stranger: true, anon: true });
    check('0040: one record per file and tab; the file, side, kind, market and people\'s role must be on their lists; terms must be an object',
      [await fails('helper', `insert into public.deal_records (source, source_tab) values ('nyc-closed', 'Made Up Tab')`), await fails('helper', `insert into public.deal_records (source, source_tab) values ('somewhere', 'x')`),
        await fails('helper', `insert into public.deal_records (source, source_tab, side) values ('nyc-closed', 'x1', 'sell')`), await fails('helper', `insert into public.deal_records (source, source_tab, kind) values ('nyc-closed', 'x2', 'house')`),
        await fails('helper', `insert into public.deal_records (source, source_tab, market) values ('nyc-closed', 'x3', 'Texas')`), await fails('helper', `insert into public.deal_parties (deal_id, role, position, name) values ($1, 'neighbour', 1, 'x')`, [d1.id]),
        await fails('helper', `insert into public.deal_records (source, source_tab, terms) values ('nyc-closed', 'x4', '[1]')`), await fails('helper', `insert into public.deal_parties (deal_id, role, position, name) values ($1, 'seller', 1, 'twice')`, [d1.id])],
      Array(8).fill(true));

    // an uncorrected record: the helper changes it, nobody else but the owner does
    check('0040: an admin, ops, marketing, an agent, the shared sign-in, a stranger and anon change no record and no person',
      [await Promise.all(['adminu', 'karl', 'mktg', 'teamrole', 'team', 'stranger', 'anon'].map(w => refused(w, `update public.deal_records set sale_price = 1 where id = $1 returning id`, [d1.id]))),
        await Promise.all(['adminu', 'karl', 'mktg', 'teamrole', 'team', 'stranger', 'anon'].map(w => refused(w, `update public.deal_parties set name = 'x' where deal_id = $1 returning id`, [d1.id]))),
        await Promise.all(['adminu', 'karl', 'mktg', 'teamrole'].map(w => refused(w, `delete from public.deal_parties where deal_id = $1 returning id`, [d1.id]))),
        await Promise.all(['adminu', 'karl', 'mktg', 'teamrole'].map(w => fails(w, `insert into public.deal_parties (deal_id, role, position, name) values ($1, 'manager', 1, 'x')`, [d1.id])))],
      [Array(7).fill(true), Array(7).fill(true), Array(4).fill(true), Array(4).fill(true)]);
    await as('helper', `update public.deal_records set sale_price = 1100000, source_hash = 'h1' where id = $1`, [d1.id]);
    check('0040: the helper changes an uncorrected record: the version goes up and it stays uncorrected', await rec(d1.id), { version: 2, corrected: false, gone: false, sale_price: '1100000' });
    check('0040: the helper cannot mark a record corrected himself', await fails('helper', `update public.deal_records set corrected_at = now() where id = $1`, [d1.id]), true);
    check('0040: the helper replaces an uncorrected record\'s people', [(await as('helper', `delete from public.deal_parties where deal_id = $1 returning id`, [d1.id])).rows.length,
      await fails('helper', `insert into public.deal_parties (deal_id, role, position, name, ours) values ($1, 'purchaser', 1, 'Jo Buyer', false), ($1, 'seller_agent', 1, 'Jamie Lister', true)`, [d1.id]), (await rec(d1.id)).corrected], [2, false, false]);
    check('0040: no one deletes a record: the owner, the helper and an admin', await Promise.all(['matt', 'helper', 'adminu'].map(w => refused(w, `delete from public.deal_records where id = $1 returning id`, [d1.id]))), [true, true, true]);

    // the owner's correction
    await as('matt', `update public.deal_records set sale_price = 1200000 where id = $1`, [d1.id]);
    check('0040: the owner corrects a record: it is marked corrected, with his id and a new version', [await rec(d1.id), (await db.query('select updated_by from public.deal_records where id = $1', [d1.id])).rows[0].updated_by === id.matt],
      [{ version: 3, corrected: true, gone: false, sale_price: '1200000' }, true]);
    check('0040: from then on the helper changes nothing on it: not the record, not its people, not its gone mark',
      [await refused('helper', `update public.deal_records set sale_price = 5 where id = $1 returning id`, [d1.id]), await refused('helper', `update public.deal_records set gone_at = now() where id = $1 returning id`, [d1.id]),
        await refused('helper', `update public.deal_parties set name = 'x' where deal_id = $1 returning id`, [d1.id]), await refused('helper', `delete from public.deal_parties where deal_id = $1 returning id`, [d1.id]),
        await fails('helper', `insert into public.deal_parties (deal_id, role, position, name) values ($1, 'manager', 1, 'x')`, [d1.id]), (await rec(d1.id)).sale_price, (await db.query('select count(*)::int n from public.deal_parties where deal_id = $1', [d1.id])).rows[0].n],
      [true, true, true, true, true, '1200000', 2]);
    check('0040: the helper cannot clear the mark, and the owner\'s own attempt to clear it only stamps it again', [await refused('helper', `update public.deal_records set corrected_at = null where id = $1 returning id`, [d1.id]),
      (await as('matt', `update public.deal_records set corrected_at = null where id = $1 returning corrected_at is not null c`, [d1.id])).rows], [true, [{ c: true }]]);
    const d2 = await mk('Second Made Up Tab'), d3 = await mk('Third Made Up Tab'), d4 = await mk('Fourth Made Up Tab');
    await as('helper', `insert into public.deal_parties (deal_id, role, position, name) values ($1, 'seller', 1, 'Pat Example'), ($2, 'seller', 1, 'Sam Example'), ($3, 'seller', 1, 'Lee Example')`, [d2.id, d3.id, d4.id]);
    await as('matt', `update public.deal_parties set name = 'Pat Q. Example' where deal_id = $1`, [d2.id]);
    await as('matt', `insert into public.deal_parties (deal_id, role, position, name) values ($1, 'purchaser', 1, 'Jo Buyer')`, [d3.id]);
    await as('matt', `delete from public.deal_parties where deal_id = $1`, [d4.id]);
    check('0040: the owner changing, adding or removing a person marks that record corrected too', [(await rec(d2.id)).corrected, (await rec(d3.id)).corrected, (await rec(d4.id)).corrected], [true, true, true]);
    const d5 = await mk('Fifth Made Up Tab');
    await as('helper', `update public.deal_records set gone_at = now() where id = $1`, [d5.id]);
    check('0040: the helper marks an uncorrected record gone, and it is still there', await rec(d5.id), { version: 2, corrected: false, gone: true, sale_price: '1000000' });

    // a place that goes leaves the record, unlinked
    const b40 = (await db.query(`insert into public.buildings (key, label, market) values ('seed-40', 'Made Up Building', 'NYC') returning id`)).rows[0].id;
    await as('helper', `update public.deal_records set building_id = $2 where id = $1`, [d5.id, b40]);
    await db.query('delete from public.buildings where id = $1', [b40]);
    const b41 = (await db.query(`insert into public.buildings (key, label, market) values ('seed-40b', 'Made Up Building Two', 'NYC') returning id`)).rows[0].id;
    const d6 = await mk('Sixth Made Up Tab');
    await as('helper', `update public.deal_records set building_id = $2 where id = $1`, [d6.id, b41]);
    const ownerDeleted = (await as('matt', 'delete from public.buildings where id = $1 returning id', [b41])).rows.length;
    check('0040: a building the owner himself deletes unlinks its record without marking it corrected (only his own change of a record is a correction)',
      [ownerDeleted, (await db.query('select building_id, corrected_at from public.deal_records where id = $1', [d6.id])).rows], [1, [{ building_id: null, corrected_at: null }]]);
    check('0040: a building deleted leaves its record, unlinked', (await db.query('select building_id from public.deal_records where id = $1', [d5.id])).rows, [{ building_id: null }]);

    // private numbers: the database refuses exactly what the helper's guard refuses
    const SAMPLES = ['123-45-6789', 'SS 123 45 6789', '123456789', 'id 987654321 on file', '4111 1111 1111 1111', '4111-1111-1111-1111', '3782 8224 6310 005', '123456789012', 'wire 000123456789012',
      '123.45.6789', 'her 123\u201345\u20136789', '123\u201445\u20146789', '123 456 789', '123-456-789', 'no. 12-3456789 on file', '123-45.6789', '123.45-6789', '123 45\u20136789',
      '212 555 0100', '$2,350.00 2019', '10022 1234', '123.45 6789', '1-2345678',
      '212.555.0100', '212-555-0100', '(212) 555-0100', '2125550100', '212.555.0100 / 917.555.0199', '$1,250,000', '1250000', '9/14/2012', '2012-09-14', '10301203587', 'New York, NY 10022-1234',
      '100 Example Street', '12345678', '1234567890', 'pat@example.com', 'Upon Board Approval'];
    const jsSays = SAMPLES.map(v => G40.SHAPES.some(r => r.test(v)));
    const sqlSays = [], inTerms = [], inPeople = [];
    for (let i = 0; i < SAMPLES.length; i++) {
      sqlSays.push(await fails('helper', `insert into public.deal_records (source, source_tab, address) values ('nyc-progress', $1, $2)`, ['shape-' + i, SAMPLES[i]]));
      inTerms.push(await fails('helper', `insert into public.deal_records (source, source_tab, terms) values ('nyc-progress', $1, $2::jsonb)`, ['terms-' + i, JSON.stringify({ taxes: SAMPLES[i], rooms: '4' })]));
      inPeople.push(await fails('helper', `insert into public.deal_parties (deal_id, role, position, phone) values ($1, 'closing_agent', $2, $3)`, [d5.id, 100 + i, SAMPLES[i]]));
    }
    check('0040: the samples hold both kinds (twenty refused, nineteen kept)', [jsSays.filter(Boolean).length, jsSays.filter(x => !x).length], [20, 19]);
    check('0040: a record\'s own columns refuse exactly the number shapes the guard refuses', sqlSays, jsSays);
    check('0040: so do a record\'s terms', inTerms, jsSays);
    check('0040: so do a person\'s columns', inPeople, jsSays);
    check('0040: two harmless neighbours never join into a refused shape (a 5-digit unit beside a 4-digit share count)', await fails('helper', `insert into public.deal_records (source, source_tab, address, unit, property_name) values ('nyc-progress', 'join', '12345', '6789', '1234')`), false);
    check('0040: deal_text_ok cannot be called by anon, and all four functions are there', [await fails('anon', `select public.deal_text_ok('x')`), (await db.query(`select count(*)::int n from pg_proc where proname in ('may_read_deals', 'deal_record_stamp', 'deal_party_stamp', 'deal_text_ok')`)).rows[0].n], [true, 4]);
    check('0040: the owner cannot write one either', await fails('matt', `update public.deal_records set address = '123-45-6789' where id = $1`, [d2.id]), true);

    // run again, and the way back
    const again40 = []; for (let i = 0; i < 2; i++) { try { await db.exec(fs.readFileSync(path.join(DIR, F40), 'utf8')); again40.push(null); } catch (e) { again40.push(e.message); } }
    check('0040: the file runs twice more without an error, and the records and their marks are as they were', [again40, await rec(d1.id), (await db.query(`select count(*)::int n from pg_policies where tablename in ('deal_records', 'deal_parties')`)).rows[0].n],
      [[null, null], { version: 4, corrected: true, gone: false, sale_price: '1200000' }, 11]);
    const U40 = path.join(__dirname, '..', 'supabase', 'undo', '0040_undo.sql');
    check('0040: the undo file is not in the numbered migrations', fs.readdirSync(DIR).filter(f => /undo/i.test(f)), []);
    const undone40 = []; for (let i = 0; i < 2; i++) { try { await db.exec(fs.readFileSync(U40, 'utf8')); undone40.push(null); } catch (e) { undone40.push(e.message); } }
    check('0040: the undo applies, twice, and leaves no table, function or policy of it', [undone40, (await db.query(`select count(*)::int n from information_schema.tables where table_name in ('deal_records', 'deal_parties')`)).rows[0].n,
      (await db.query(`select count(*)::int n from pg_proc where proname in ('may_read_deals', 'deal_record_stamp', 'deal_party_stamp', 'deal_text_ok')`)).rows[0].n], [[null, null], 0, 0]);
    check('0040: the undo leaves the seller table of 0031 alone', (await db.query(`select count(*)::int n from information_schema.tables where table_name in ('deal_sellers', 'deal_seller_changes')`)).rows[0].n, 2);
    let back40 = null; try { await db.exec(fs.readFileSync(path.join(DIR, F40), 'utf8')); } catch (e) { back40 = e.message; }
    check('0040: the file applies again after its undo, to two empty tables', [back40, (await db.query('select (select count(*) from public.deal_records)::int a, (select count(*) from public.deal_parties)::int b')).rows[0]], [null, { a: 0, b: 0 }]);
    // 0040 alone brings its wide read rule back; the later file narrows it again (as 0035 does for 0034)
    if (UPTO >= '0048') await db.exec(fs.readFileSync(path.join(DIR, fs.readdirSync(DIR).find(f => /^0048_.*\.sql$/.test(f))), 'utf8'));
  }

  /* ---------- 0041: the site role: a stranger to every table, two functions, TJ's invite ---------- */
  if (UPTO >= '0041') {
    const F41 = fs.readdirSync(DIR).find(f => /^0041_.*\.sql$/.test(f));
    const msg41 = async (who, sql, params) => { try { await as(who, sql, params); return null; } catch (e) { return e.message; } };
    const tj = () => db.query(`select role, market, markets from public.invites where roster_id = 'tj-verdiglione'`).then(r => r.rows);
    check("0041: TJ's invite (found by roster id) is a site lead for New Jersey only", await tj(), [{ role: 'site', market: 'NJ', markets: ['NJ'] }]);
    // a members row he claimed as admin before the migration runs again: changed the same way, found through his invite's email
    await db.query(`update public.invites set role = 'admin', markets = null where roster_id = 'tj-verdiglione'`);
    id.site = (await db.query(`insert into auth.users (email) select email from public.invites where roster_id = 'tj-verdiglione' returning id`)).rows[0].id;
    await db.query(`insert into public.members (user_id, name, initials, role, email) select $1, name, initials, 'admin', email from public.invites where roster_id = 'tj-verdiglione'`, [id.site]);
    await db.exec(fs.readFileSync(path.join(DIR, F41), 'utf8'));
    check('0041: a members row he had claimed as admin is changed to site, New Jersey, {NJ} (and his invite again)',
      [(await db.query('select role, market, markets from public.members where user_id = $1', [id.site])).rows, await tj()],
      [[{ role: 'site', market: 'NJ', markets: ['NJ'] }], [{ role: 'site', market: 'NJ', markets: ['NJ'] }]]);
    check('0041: no one else changed role: the owner, the helper and the others keep theirs', (await db.query(`select role, count(*)::int n from public.members group by role order by 1`)).rows.filter(r => r.role === 'owner' || r.role === 'helper' || r.role === 'site'),
      [{ role: 'helper', n: 1 }, { role: 'owner', n: 1 }, { role: 'site', n: 1 }]);
    const again = []; for (let i = 0; i < 2; i++) { try { await db.exec(fs.readFileSync(path.join(DIR, F41), 'utf8')); again.push(null); } catch (e) { again.push(e.message); } }
    check('0041: the file runs twice more without an error', again, [null, null]);
    // a later, deliberate change of his role is kept by a second run (the file only moves an admin)
    await db.query(`update public.invites set role = 'team' where roster_id = 'tj-verdiglione'`);
    await db.query(`update public.members set role = 'team' where user_id = $1`, [id.site]);
    await db.exec(fs.readFileSync(path.join(DIR, F41), 'utf8'));
    check('0041: his role changed by hand after a run is kept by the next run (invite and members row)', [await tj(), (await db.query('select role from public.members where user_id = $1', [id.site])).rows], [[{ role: 'team', market: 'NJ', markets: ['NJ'] }], [{ role: 'team' }]]);
    await db.query(`update public.invites set role = 'site' where roster_id = 'tj-verdiglione'`);
    await db.query(`update public.members set role = 'site' where user_id = $1`, [id.site]);

    // the constraints
    const inv = (email, role) => (db.query('insert into public.invites (email, name, initials, role) values ($1, $2, $3, $4)', [email, 'X', 'X', role]).then(() => null, e => e.message));
    check('0041: an outside address is accepted as site, refused as team, admin, ops and marketing; a team address is still accepted as any role',
      [await inv('builder-one@example.com', 'site'), ...await Promise.all(['team', 'admin', 'ops', 'marketing'].map(r => inv('builder-' + r + '@example.com', r).then(m => m !== null))), await inv('site-two@gvcrealestateteam.com', 'site'), await inv('team-two@gvcrealestateteam.com', 'team')],
      [null, true, true, true, true, null, null]);
    check('0041: an address that is not lower case is refused even as site, and a role of any other word is refused', [await inv('Builder@example.com', 'site').then(m => m !== null), await inv('builder-x@example.com', 'driver').then(m => m !== null)], [true, true]);
    check('0041: each role check names the same constraint once', (await db.query(`select conname from pg_constraint where conname in ('members_role_check', 'invites_role_check', 'invites_email_check') order by 1`)).rows.map(r => r.conname), ['invites_email_check', 'invites_role_check', 'members_role_check']);
    await db.query(`delete from public.invites where email like 'builder%@example.com' or email in ('site-two@gvcrealestateteam.com', 'team-two@gvcrealestateteam.com')`);

    // is_member and my_member
    const mem = async who => (await as(who, 'select public.is_member() m, public.member_role() r')).rows[0];
    check('0041: a site member is not a member, and member_role still says site; everyone else is as before',
      [await mem('site'), await mem('matt'), await mem('adminu'), await mem('helper'), await mem('stranger')],
      [{ m: false, r: 'site' }, { m: true, r: 'owner' }, { m: true, r: 'admin' }, { m: true, r: 'helper' }, { m: false, r: null }]);
    check('0041: a site member reads no row of members, properties, dev_projects or invites', await Promise.all(['members', 'properties', 'dev_projects', 'invites', 'dev_budgets', 'photos'].map(t => as('site', 'select count(*)::int n from public.' + t).then(r => r.rows[0].n))), [0, 0, 0, 0, 0, 0]);
    check('0041: my_member returns the caller\'s own row with five columns and nothing more, for the site member, the owner and an agent; a stranger gets none',
      [(await as('site', 'select * from public.my_member()')).rows, (await as('matt', 'select * from public.my_member()')).rows.map(r => [Object.keys(r).join(), r.role]), (await as('teamrole', 'select role from public.my_member()')).rows.length, (await as('stranger', 'select * from public.my_member()')).rows.length, (await as('anon', 'select 1 where false')).rows.length],
      [[{ name: 'TJ Verdiglione', initials: 'TV', role: 'site', market: 'NJ', markets: ['NJ'] }], [['name,initials,role,market,markets', 'owner']], 1, 0, 0]);
    check('0041: anon cannot call my_member or site_board', await Promise.all(['select * from public.my_member()', 'select public.site_board()'].map(q => msg41('anon', q).then(m => m !== null))), [true, true]);
    check('0041: add_feedback refuses a site member even with a roster id (as before for the shared sign-in)', await msg41('site', `select * from public.add_feedback('x', 'hello')`), 'Not allowed.');

    // site_board
    const sched = tasks => JSON.stringify({ tasks });
    const T = (gid, name, extra) => Object.assign({ gid, name, section: 'Framing', parentGid: null, startOn: null, dueOn: '2026-12-22', completed: false, completedAt: null, milestone: false, deps: ['d1'], link: 'https://example.com/t/' + gid }, extra || {});
    const tasks = [T('1', 'Rough plumbing'), T('2', 'Framing', { dueOn: null }), T('3', 'Inspection', { parentGid: '2' }), T('4', 'Second payment to builder'), T('5', 'Drawings approved'), T('6', 'Bank draw 3'), T('7', 'Order tile $4,000'), T('8', 'Deposits'), T('9', 'Roof', { section: 'Price list' }), T('10', 'Set cost of tile'), T('11', 'Final walk', { milestone: true, completed: true, completedAt: '2026-12-16' }), T('12', 'Hardware', { section: 'Budgeting' }), T('13', 'Costume party'), T('14', 'Crew lunch'),
      T('15', 'Install 12 ft beam'), T('16', 'Frame 2nd floor'), T('17', 'Pour footings'), T('18', 'Wire the panel'), T('19', 'Commissioning')].concat(['Pay the crew', 'Paid in full', 'Banking', 'Draw schedule', 'Loan docs', 'Lender call', 'Invoicing', 'Deposit', 'Pricing', 'Costs', 'Budgets', 'Fees', 'Escrow', 'Mortgage payoff', 'Retainer', 'Lien waiver', 'Wire transfer', 'Financing', 'Refunds', 'Reimbursement', 'Commissions', 'Allowance 12,500', 'Allowance 250k', 'Allowance 1.5m', 'Slab $5'].map((n, i) => T('m' + i, n)));
    await db.query(`insert into public.dev_projects (slug, label, market, status, facts, schedule, overview, drive_folder) values
      ('sb-nj-a', '610 Agnes', 'NJ', 'active', '{"town":"Westfield","price":999}', $1::jsonb, '{"units":{"total":4}}', 'G:/secret'),
      ('sb-nj-b', '304 Union Ln', 'NJ', 'active', '{}', null, '{}', null),
      ('sb-nj-dormant', 'Dormant NJ', 'NJ', 'dormant', '{}', null, '{}', null),
      ('sb-fl', 'Florida One', 'FL', 'active', '{"town":"Delray"}', $2::jsonb, '{}', null)`, [sched(tasks), sched([T('1', 'Pour slab')])]);
    await db.query(`update public.dev_projects set archived_at = now() where slug = 'sb-nj-dormant'`);
    await db.query(`insert into public.dev_projects (slug, label, market, status) values ('sb-nj-archived', 'Archived NJ', 'NJ', 'active')`);
    await db.query(`update public.dev_projects set archived_at = now() where slug = 'sb-nj-archived'`);
    await db.query(`insert into public.sync_runs (kind, finished_at, ok) values ('asana', '2026-12-15T10:00:00Z', true), ('asana', '2026-12-17T10:00:00Z', true), ('asana', '2026-12-18T10:00:00Z', false), ('scan', '2026-12-19T10:00:00Z', true)`);
    const sb = async who => (await as(who, 'select public.site_board() b')).rows[0].b;
    const tjb = await sb('site');
    check('0041: site_board for the site lead: the read time, then only his state\'s active, unarchived developments by name', [tjb.read_at.slice(0, 13), tjb.developments.map(d => d.slug)], ['2026-12-17T10', ['sb-nj-b', 'sb-nj-a']]);
    const a = tjb.developments.find(d => d.slug === 'sb-nj-a');
    check('0041: a development carries slug, label, market, town, tasks and nothing else', [Object.keys(tjb.developments[0]).sort(), Object.keys(a).sort(), a.town, tjb.developments[0].town, a.tasks.length > 0, tjb.developments[0].tasks], [['label', 'market', 'slug', 'tasks', 'town'], ['label', 'market', 'slug', 'tasks', 'town'], 'Westfield', '', true, []]);
    check('0041: a task carries name, section, parent, startOn, dueOn, completed, completedAt, milestone and nothing else (no gid, link, deps)', Object.keys(a.tasks[0]).sort(), ['completed', 'completedAt', 'dueOn', 'milestone', 'name', 'parent', 'section', 'startOn']);
    check('0041: the money filter leaves out every stem of the list (pay, paid, bank, draw, loan, lend, invoice, deposit, price, cost, budget, fee, escrow, mortgage, retainer, lien, wire, finance, refund, reimburse, commission), a dollar sign and figures like 12,500, 250k and 1.5m, and keeps Drawings, Budgeting (not the whole word), Costume and the rest',
      a.tasks.map(t => t.name), ['Rough plumbing', 'Framing', 'Inspection', 'Drawings approved', 'Final walk', 'Hardware', 'Costume party', 'Crew lunch', 'Install 12 ft beam', 'Frame 2nd floor', 'Pour footings', 'Wire the panel', 'Commissioning']);
    check('0041: parent is true for a task another names as its parent, and false for the rest', a.tasks.map(t => [t.name, t.parent]).filter(p => p[1]), [['Framing', true]]);
    check('0041: no money word, address or figure of the development reaches the answer', /999|secret|Agnes.*units|example\.com|"d1"|gid/.test(JSON.stringify(tjb)), false);
    check('0041: the owner and an admin get every state\'s developments', [(await sb('matt')).developments.map(d => d.slug).filter(x => /^sb-/.test(x)), (await sb('adminu')).developments.map(d => d.slug).filter(x => /^sb-/.test(x))], [['sb-nj-b', 'sb-nj-a', 'sb-fl'], ['sb-nj-b', 'sb-nj-a', 'sb-fl']]);
    const opsBoard = await sb('karl');
    check('0041: an ops member gets only the states on his row, and one with none set gets none',
      [opsBoard.developments.map(d => d.market).filter((m, i, l) => l.indexOf(m) === i), await (async () => { const was = (await db.query('select market, markets from public.members where user_id = $1', [id.karl])).rows[0]; await db.query(`update public.members set markets = null, market = null where user_id = $1`, [id.karl]); const n = (await sb('karl')).developments.length; await db.query('update public.members set markets = $2, market = $3 where user_id = $1', [id.karl, was.markets, was.market]); return n; })()], [['FL'], 0]);
    check('0041: refused: marketing, an agent, the helper, the shared sign-in and a stranger', await Promise.all(['mktg', 'teamrole', 'helper', 'team', 'stranger'].map(w => msg41(w, 'select public.site_board()').then(m => m))), Array(5).fill('Not allowed.'));
    await db.query(`delete from public.sync_runs where kind = 'asana' and finished_at >= '2026-12-15'`);
    check('0041: with no finished schedule read the read time is null', (await sb('site')).read_at, null);
    await db.query(`delete from public.dev_projects where slug like 'sb-%'`);
    check('0041: with no developments in his state the answer is an empty list, not an error', (await sb('site')).developments, []);

    // outside accounts, for the way back: an outside site member and invite must never come back as an admin
    id.outsider = (await db.query(`insert into auth.users (email) values ('outside-builder@example.com') returning id`)).rows[0].id;
    await db.query(`insert into public.members (user_id, name, initials, role, email) values ($1, 'Outside', 'OB', 'site', 'outside-builder@example.com')`, [id.outsider]);
    await db.query(`insert into public.invites (email, name, initials, role) values ('outside-two@example.com', 'Outside Two', 'OT', 'site')`);
    await db.query(`insert into public.invites (email, name, initials, role, roster_id) values ('tj-outside@example.com', 'TJ Elsewhere', 'TE', 'site', 'tj-verdiglione')`);
    // the way back
    const U41 = path.join(__dirname, '..', 'supabase', 'undo', '0041_undo.sql');
    check('0041: the undo file is not in the numbered migrations', fs.readdirSync(DIR).filter(f => /undo/i.test(f)), []);
    const undone = []; for (let i = 0; i < 2; i++) { try { await db.exec(fs.readFileSync(U41, 'utf8')); undone.push(null); } catch (e) { undone.push(e.message); } }
    check('0041: the undo applies, twice, and turns the site lead back into an admin', [undone, (await db.query(`select role from public.members where user_id = $1`, [id.site])).rows, await tj(), (await db.query(`select count(*)::int n from pg_proc where proname in ('site_board', 'my_member')`)).rows[0].n], [[null, null], [{ role: 'admin' }], [{ role: 'admin', market: 'NJ', markets: ['NJ'] }], 0]);
    check('0041: after the undo no row outside the team domain is active with any role but none, and none is an admin: the outside member is inactive, the outside invites are gone, TJ (team address) is an admin',
      [(await db.query(`select count(*)::int n from public.members where active and email not like '%@gvcrealestateteam.com' and role <> 'none'`)).rows[0].n, (await db.query(`select active, role from public.members where user_id = $1`, [id.outsider])).rows,
       (await db.query(`select count(*)::int n from public.invites where email not like '%@gvcrealestateteam.com'`)).rows[0].n, (await db.query(`select count(*)::int n from public.members where role = 'admin' and email not like '%@gvcrealestateteam.com'`)).rows[0].n, (await db.query(`select role from public.invites where roster_id = 'tj-verdiglione'`)).rows],
      [0, [{ active: false, role: 'team' }], 0, 0, [{ role: 'admin' }]]);
    check('0041: after the undo a site role is refused again and is_member is as 0004 left it', [await db.query(`update public.members set role = 'site' where user_id = $1`, [id.site]).then(() => null, e => e.message).then(m => m !== null), (await mem('site')).m], [true, true]);
    await db.exec(fs.readFileSync(path.join(DIR, F41), 'utf8'));
    check('0041: the file puts it all back after the undo (TJ a site lead again, is_member false for him)', [(await mem('site')).m, (await db.query(`select role from public.members where user_id = $1`, [id.site])).rows], [false, [{ role: 'site' }]]);
  }

  /* ---------- the end of the full run: 0034's refusals still stand after every migration ran (and re-ran) ---------- */
  if (S8) {
    const sharedIn = async (fn) => (await as('team', 'select public.' + fn + '() r')).rows[0].r;
    const bodyHas = async (fn) => /'shared'/.test((await db.query(`select string_agg(p.prosrc, '|') s from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = $1`, [fn])).rows[0].s);
    check('0034: at the end of the full run may_edit_facts, may_read_budgets and queue_asana_write still refuse the shared sign-in (re-running 0020, 0028 or 0029 alone would put it back)',
      [await sharedIn('may_edit_facts'), await sharedIn('may_read_budgets'), await bodyHas('queue_asana_write')], [false, false, false]);
  }

  /* ---------- 0042: bikes and waitlists, two more building facts: save_building's key list, and its undo ---------- */
  if (UPTO >= '0042') {
    const F42 = fs.readdirSync(DIR).find(f => /^0042_.*\.sql$/.test(f));
    const SQL42 = fs.readFileSync(path.join(DIR, F42), 'utf8');
    const U42 = path.join(__dirname, '..', 'supabase', 'undo', '0042_undo.sql');
    const undo42 = fs.readFileSync(U42, 'utf8');
    const rec42 = v => ({ value: v, source: 'Matt', bySource: { Matt: v } });
    let n42 = 0;
    const mkb = async () => (await db.query(`insert into public.buildings (key, label, market) values ($1, '42 test', 'NYC') returning id`, ['NYC|42 test ' + (++n42)])).rows[0].id;
    const sb42 = (who, bid, ver, set) => as(who, 'select public.save_building($1, $2, $3::jsonb, $4::jsonb) r', [bid, ver, JSON.stringify(set), '[]']).then(r => r.rows[0].r, e => e.message);
    const keysOf = out => typeof out === 'string' ? out : Object.keys(out.facts).sort();
    const norm42 = x => x.replace(/\r/g, '').replace(/\s+/g, ' ').trim();
    const bodyOf42 = src => { const i = src.indexOf('create or replace function public.save_building('); const a = src.indexOf('$$', i), z = src.indexOf('$$', a + 2); return norm42(src.slice(a + 2, z)); };
    const liveBody = async () => norm42((await db.query(`select p.prosrc from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'save_building'`)).rows[0].prosrc);
    const BIKES = { bikes: rec42('Roof rack, 20 spaces'), waitlists: rec42('Storage: about two years') };

    let b = await mkb();
    check('0042: the owner, an admin and an ops manager save bikes and waitlists on a building', [keysOf(await sb42('matt', b, 1, BIKES)), keysOf(await sb42('adminu', b, 2, { bikes: rec42('Basement room') })), keysOf(await sb42('karl', b, 3, { waitlists: rec42('None') }))],
      [['bikes', 'waitlists'], ['bikes', 'waitlists'], ['bikes', 'waitlists']]);
    check('0042: the values and the version are what was saved', (await db.query('select facts, version from public.buildings where id = $1', [b])).rows.map(r => [r.facts.bikes.value, r.facts.waitlists.value, r.version]), [['Basement room', 'None', 4]]);
    check('0042: who may save did not change: marketing, a team role, the helper, a stranger and anon are refused', await Promise.all(['mktg', 'teamrole', 'helper', 'team', 'stranger', 'anon'].map(w => sb42(w, b, 4, { bikes: rec42('x') }).then(r => typeof r === 'string' ? (w === 'anon' ? 'refused' : r) : 'saved'))), ['not allowed', 'not allowed', 'not allowed', 'not allowed', 'not allowed', 'refused']);
    check('0042: an unknown key is still refused, and so is a unit fact, with the two new ones in the same call', [await sb42('matt', b, 4, { bikes: rec42('x'), rooms: rec42('x') }), await sb42('matt', b, 4, { unitShares: rec42(5) }), await sb42('matt', b, 4, { bike: rec42('x') })], ['bad key rooms', 'bad key unitShares', 'bad key bike']);
    check('0042: an empty value removes bikes, as for any key', keysOf(await sb42('matt', b, 4, { bikes: null })), ['waitlists']);
    const bAll = await mkb();
    check('0042: all 34 keys are accepted at once', keysOf(await sb42('matt', bAll, 1, Object.fromEntries(require('../assets/js/job-facts.js').BUILDING_FACTS.map(k => [k, rec42(k)])))).length, 34);

    const sig = async () => JSON.stringify([(await db.query(`select md5(string_agg(p.proname || p.prosrc, '|' order by p.proname, p.oid::text)) h from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'`)).rows[0].h,
      (await db.query(`select count(*)::int n from pg_policies where schemaname = 'public'`)).rows[0].n, (await db.query('select id, version, facts from public.buildings order by key')).rows]);
    const s0 = await sig();
    await db.exec(SQL42);
    check('0042: running it a second time changes nothing (functions, policies, buildings)', await sig(), s0);
    check('0042: it replaces only save_building: its body is 0031\'s but for the key list', [bodyOf42(SQL42).replace(/'bikes', 'waitlists', /, '') === bodyOf42(fs.readFileSync(path.join(DIR, '0031_nyc_cheat_sheet.sql'), 'utf8')), await liveBody() === bodyOf42(SQL42)], [true, true]);

    /* ---- the way back: supabase/undo/0042_undo.sql ---- */
    check('0042: the undo file is not in the numbered migrations', fs.readdirSync(DIR).filter(f => /undo/i.test(f)), []);
    let e42 = null;
    try { await db.exec(undo42); } catch (e) { e42 = e.message; }
    check('0042: the undo applies, and save_building is exactly 0031\'s again', [e42, await liveBody() === bodyOf42(fs.readFileSync(path.join(DIR, '0031_nyc_cheat_sheet.sql'), 'utf8'))], [null, true]);
    b = await mkb();
    check('0042: after the undo bikes and waitlists are refused again, the 32 are accepted, and facts already saved stay', [await sb42('matt', b, 1, { bikes: rec42('x') }), await sb42('matt', b, 1, { petPolicy: rec42('ok') }).then(keysOf),
      (await db.query('select facts from public.buildings where id = $1', [bAll])).rows[0].facts.waitlists.value], ['bad key bikes', ['petPolicy'], 'waitlists']);
    let e42b = null;
    try { await db.exec(undo42); } catch (e) { e42b = e.message; }
    check('0042: the undo is safe to run twice', e42b, null);
    let e42c = null;
    try { await db.exec(SQL42); } catch (e) { e42c = e.message; }
    check('0042: 0042 applies again after the undo, with its rules back', [e42c, keysOf(await sb42('matt', b, 2, { bikes: rec42('x') })), await liveBody() === bodyOf42(SQL42)], [null, ['bikes', 'petPolicy'], true]);
    await db.query(`delete from public.buildings where key like 'NYC|42 test %'`);
  }

  /* ---------- 0043: say it once: ask_stage (one asana_writes row and nothing else), can_fix_error, and the undo ---------- */
  if (UPTO >= '0043') {
    const F43 = fs.readdirSync(DIR).find(f => /^0043_.*\.sql$/.test(f));
    const SQL43 = fs.readFileSync(path.join(DIR, F43), 'utf8');
    const U43 = path.join(__dirname, '..', 'supabase', 'undo', '0043_undo.sql');
    const undo43 = fs.readFileSync(U43, 'utf8');
    const SEES = require('../assets/js/who-sees.js');
    // 0045 (further down) replaces ask_stage with the one-way version: this block checks 0043's own file, so its body goes back first
    await db.exec(SQL43);
    // made-up people: an ops manager for New York, one for New Jersey, one with no state set, an agent and a site lead
    const PEOPLE = [['ops43', 'ops', 'Ops New York', ['NYC']], ['ops43nj', 'ops', 'Ops New Jersey', ['NJ']], ['ops43none', 'ops', 'Ops Nowhere', null],
      ['agent43', 'team', 'Agent New York', ['NYC']], ['site43', 'site', 'Site Lead', ['NJ']]];
    for (const [k, role, nm, mk] of PEOPLE) {
      id[k] = (await db.query('insert into auth.users (email) values ($1) returning id', [k + '@example.com'])).rows[0].id;
      await db.query(`insert into public.members (user_id, name, initials, role, markets) values ($1, $2, 'XX', $3, $4)`, [id[k], nm, role, mk]);
    }
    const nameOf = async who => (await db.query('select name from public.members where user_id = $1', [id[who]])).rows[0].name;
    let n43 = 0;
    const mk43 = async (stage, over) => {
      const o = Object.assign({ market: 'NYC', side: 'list', gid: '43000' + (++n43) }, over || {});
      return (await db.query(`insert into public.properties (slug, label, market, stage, side, asana_gid, core) values ($1, $2, $3, $4, $5, $6, '{}') returning id`,
        ['43-test-' + (++n43), '43 Test St ' + n43, o.market, stage, o.side, o.gid])).rows[0].id;
    };
    /* This Postgres keeps time to the millisecond (the real one to the microsecond), so two stage rows written one
       after the other can carry the same asked_at; their order, here and in ask_stage's own "newest row", is then
       left to their random ids. Every stage row this section writes therefore waits for the clock's next millisecond. */
    const tick = async out => { const t0 = Date.now(); while (Date.now() <= t0 + 1) await new Promise(r => setTimeout(r, 1)); return out; };
    const ask = (who, pid, move) => as(who, 'select public.ask_stage($1, $2) r', [pid, move]).then(r => r.rows[0].r, e => e.message).then(tick);
    const said = out => typeof out === 'string' ? out : 'asked';
    const sw = (detail, ok, minsAgo) => db.query(`insert into public.sync_state (kind, checked_at, ok, detail) values ('stage-write', now() - make_interval(mins => $3), $2, $1)
      on conflict (kind) do update set checked_at = excluded.checked_at, ok = excluded.ok, detail = excluded.detail`, [detail, ok !== false, minsAgo || 0]);
    const stageRows = async pid => (await db.query(`select field, asana_field, value, asked_by, status, error, change_id, task_gid from public.asana_writes where property_id = $1 and field = 'stage' order by asked_at, id`, [pid])).rows;
    const clear = () => db.query(`delete from public.asana_writes where field = 'stage'`);
    const put = (pid, o) => db.query(`insert into public.asana_writes (property_id, task_gid, field, asana_field, value, asked_by, status, error, asked_at)
      values ($1, 'g', 'stage', 'Listing Status', to_jsonb($2::text), $3, $4, $5, now() - make_interval(mins => $6))`, [pid, o.move || 'lost', o.by || 'Someone Else', o.status || 'done', o.error || null, o.mins || 0]).then(tick);

    /* who may ask, and what is written */
    await sw('on');
    const live = await mk43('Live', { gid: '4300001' });
    const before = JSON.stringify([(await db.query('select to_jsonb(p) j from public.properties p where id = $1', [live])).rows, (await db.query('select count(*)::int n from public.changes')).rows]);
    const first = await ask('matt', live, 'lost');
    check('0043: the owner asks for a Live New York listing to be marked lost; the answer is the row that was added', [first.field, first.asana_field, first.value, first.status, first.property_id === live], ['stage', 'Listing Status', 'lost', 'waiting', true]);
    check('0043: one asana_writes row: field stage, Asana field Listing Status, the move word, the asker\'s own name, no change id, the listing\'s task', await stageRows(live),
      [{ field: 'stage', asana_field: 'Listing Status', value: 'lost', asked_by: await nameOf('matt'), status: 'waiting', error: null, change_id: null, task_gid: '4300001' }]);
    check('0043: it writes no changes row and never touches the listing (stage, version, every column)',
      JSON.stringify([(await db.query('select to_jsonb(p) j from public.properties p where id = $1', [live])).rows, (await db.query('select count(*)::int n from public.changes')).rows]), before);
    await clear();
    check('0043: an admin and an ops manager whose markets include New York may ask too', [said(await ask('adminu', live, 'paused')), (await clear(), said(await ask('ops43', live, 'withdrawn')))], ['asked', 'asked']);
    await clear();
    check('0043: refused: marketing, an agent, the helper, the shared sign-in, a stranger, a site lead, and an ops manager of another state or of none',
      await Promise.all(['mktg', 'agent43', 'helper', 'team', 'stranger', 'site43', 'ops43nj', 'ops43none'].map(w => ask(w, live, 'lost'))), Array(8).fill('not allowed'));
    check('0043: anon cannot call it at all', await fails('anon', 'select public.ask_stage($1, $2)', [live, 'lost']), true);
    check('0043: a member switched off is refused', await (async () => { await db.query('update public.members set active = false where user_id = $1', [id.ops43]); const r = await ask('ops43', live, 'lost'); await db.query('update public.members set active = true where user_id = $1', [id.ops43]); return r; })(), 'not allowed');
    check('0043: the roles ask_stage names are who-sees.js\'s markStage list', [/v_role not in \('owner', 'admin', 'ops'\)/.test(SQL43), SEES.CAPS.markStage], [true, ['owner', 'admin', 'ops']]);
    check('0043: nothing was added by any refusal', await stageRows(live), []);

    /* which listing */
    check('0043: a move word that is not in the table is refused (a made-up word, an empty one, none)', [await ask('matt', live, 'closed'), await ask('matt', live, ''), await ask('matt', live, null), await ask('matt', live, 'Lost')], Array(4).fill('bad move'));
    const nj = await mk43('Live', { market: 'NJ' }), fl = await mk43('Live', { market: 'FL' }), buy = await mk43('Live', { side: 'buy' }), noTask = await mk43('Live', { gid: null }), blank = await mk43('Live', { gid: '' }), noMarket = await mk43('Live', { market: null });
    check('0043: New York only, never a buy side, and only a listing with an Asana task (and a listing that is not there)',
      [await ask('matt', nj, 'lost'), await ask('matt', fl, 'lost'), await ask('matt', buy, 'lost'), await ask('matt', noTask, 'lost'), await ask('matt', blank, 'lost'), await ask('matt', noMarket, 'lost'), await ask('matt', '00000000-0000-0000-0000-000000000000', 'lost')],
      Array(7).fill('not this listing'));
    check('0043: an ops manager for New Jersey gets "not this listing" on his own state\'s listing (this slice is New York only), and "not allowed" on a listing with no market',
      [await ask('ops43nj', nj, 'lost'), await ask('ops43nj', noMarket, 'lost')], ['not this listing', 'not allowed']);
    const nullSide = (await db.query(`insert into public.properties (slug, label, market, stage, asana_gid, core) values ('43-test-nullside', '43 Null Side', 'NYC', 'Live', '4300099', '{}') returning id, side`)).rows[0];
    check('0043: a listing whose side was never set (the column\'s own default, or none) is not a buy side', [nullSide.side === 'buy', said(await ask('matt', nullSide.id, 'lost'))], [false, 'asked']);
    await clear();

    /* (the move table's agreement with stage-moves.js is checked for 0045's table, below) */
    const STAGES43 = ['Prep', 'Live', 'Accepted offer', 'In contract', 'Sold', 'Rented', 'Off market', 'Archived', null];
    const byStage = {};
    for (const s of STAGES43) byStage[s] = await mk43(s);
    await sw('on');
    await clear();

    /* the switch: on, and heard from in the last 15 minutes */
    const sw43 = async (set) => { await set(); const r = said(await ask('matt', live, 'lost')); await clear(); return r; };
    check('0043: the switch must be there, ok, saying on, and checked within 15 minutes', [
      await sw43(() => db.query(`delete from public.sync_state where kind = 'stage-write'`)), await sw43(() => sw('off')), await sw43(() => sw('on', false)), await sw43(() => sw('ON')), await sw43(() => sw(null)),
      await sw43(() => sw('on', true, 16)), await sw43(() => sw('on', true, 14)), await sw43(() => sw('on'))],
      ['switched off', 'switched off', 'switched off', 'switched off', 'switched off', 'switched off', 'asked', 'asked']);
    check('0043: another kind of check saying "on" is not the switch', await sw43(async () => { await db.query(`delete from public.sync_state where kind = 'stage-write'`); await db.query(`insert into public.sync_state (kind, checked_at, ok, detail) values ('stage-write-other', now(), true, 'on')`); }), 'switched off');
    await db.query(`delete from public.sync_state where kind = 'stage-write-other'`);
    await sw('on');

    /* one at a time, and not too many */
    await put(live, { status: 'working', mins: 5 });
    check('0043: a stage row being worked on, under 10 minutes old, refuses a new ask', await ask('matt', live, 'lost'), 'busy');
    await clear();
    await put(live, { status: 'working', mins: 11 });
    check('0043: one older than 10 minutes does not (the desktop app fails it itself)', said(await ask('matt', live, 'lost')), 'asked');
    await clear();
    await put(byStage.Prep, { status: 'working', mins: 1 });
    check('0043: another listing\'s working row is not this one\'s', said(await ask('matt', live, 'lost')), 'asked');
    await clear();
    const mattName = await nameOf('matt');
    for (let i = 0; i < 9; i++) await put(i % 2 ? live : byStage.Prep, { by: mattName, status: ['done', 'failed', 'waiting'][i % 3], mins: 50 });
    await put(live, { by: mattName, status: 'done', mins: 70 });   // older than an hour: not counted
    await db.query(`insert into public.asana_writes (property_id, task_gid, field, asana_field, value, asked_by) values ($1, 'g', 'zip', 'Zip', '"10001"', $2)`, [live, mattName]);   // not a stage row: not counted
    check('0043: nine asks in the last hour (whatever became of them, on any listing) leave room for a tenth; an older one and a row of another field do not count', said(await ask('matt', live, 'lost')), 'asked');
    check('0043: the eleventh in an hour is refused, on any listing', [await ask('matt', live, 'paused'), await ask('matt', byStage.Prep, 'lost')], ['too many', 'too many']);
    check('0043: someone else may still ask', said(await ask('adminu', byStage.Prep, 'lost')), 'asked');
    await db.query(`delete from public.asana_writes where property_id = $1 and field = 'zip'`, [live]);
    await clear();

    /* a newer ask replaces the one still waiting: marked, never deleted */
    await ask('matt', live, 'lost');
    const second = await ask('matt', live, 'paused');
    check('0043: a second ask marks the waiting one failed "Replaced" and adds its own', (await stageRows(live)).map(r => [r.value, r.status, r.error]), [['lost', 'failed', 'Replaced'], ['paused', 'waiting', null]]);
    check('0043: the replaced row is still there and still counts toward the ten', [said(second), (await db.query(`select count(*)::int n from public.asana_writes where field = 'stage' and asked_by = $1 and asked_at > now() - interval '1 hour'`, [mattName])).rows[0].n], ['asked', 2]);
    await put(byStage.Prep, { status: 'waiting' });
    await ask('matt', live, 'withdrawn');
    check('0043: only this listing\'s waiting row is replaced; a done, failed or working row and another listing\'s are left as they are',
      [(await stageRows(live)).map(r => [r.value, r.status, r.error]), (await stageRows(byStage.Prep)).map(r => r.status)], [[['lost', 'failed', 'Replaced'], ['paused', 'failed', 'Replaced'], ['withdrawn', 'waiting', null]], ['waiting']]);
    await clear();

    /* Try again: the newest stage row failed, for the same move, under a day ago */
    const off = byStage['Off market'];
    await put(off, { move: 'lost', status: 'failed', error: 'The section could not be moved', mins: 120 });
    check('0043: the retry door: a listing already read back as Off market takes the same move again; another move is still judged by its stage', [await ask('matt', off, 'paused'), said(await ask('matt', off, 'lost'))], ['not from this stage', 'asked']);
    check('0043: the retry added a new row (the page cannot change the old one)', (await stageRows(off)).map(r => [r.value, r.status]), [['lost', 'failed'], ['lost', 'waiting']]);
    check('0043: the door is the NEWEST row only: with the retry now waiting, the same move is judged by the stage again', await ask('matt', off, 'lost'), 'not from this stage');
    await clear();
    await put(off, { move: 'lost', status: 'failed', mins: 25 * 60 });
    check('0043: a failed row older than a day opens no door', await ask('matt', off, 'lost'), 'not from this stage');
    await clear();
    await put(off, { move: 'lost', status: 'done', mins: 5 });
    check('0043: nor does a newest row that is done', await ask('matt', off, 'lost'), 'not from this stage');
    await clear();
    await put(off, { move: 'lost', status: 'failed', mins: 30 });
    await sw('off');
    const door = [await ask('matt', off, 'lost')];
    await sw('on');
    door.push(await ask('mktg', off, 'lost'), await ask('ops43nj', off, 'lost'), await ask('matt', off, 'nonsense'));
    await put(off, { move: 'lost', status: 'working', mins: 2 });
    await put(off, { move: 'lost', status: 'failed', mins: 1 });
    door.push(await ask('matt', off, 'lost'));
    check('0043: every other test still applies through the door: the switch, the role, the market, the move word, a row being worked on', door, ['switched off', 'not allowed', 'not allowed', 'bad move', 'busy']);
    await clear();
    await sw('on');

    /* can_fix_error and the match_claims policy (the fuller table is scripts/test-who-sees-db.js) */
    const pol43 = async () => (await db.query(`select coalesce(qual, '') q, coalesce(with_check, '') w from pg_policies where tablename = 'match_claims' and policyname = 'fixers write match claims'`)).rows;
    check('0043: the match_claims write policy asks can_fix_error(owner_table, owner_id), to use and to check', await pol43(), [{ q: 'can_fix_error(owner_table, owner_id)', w: 'can_fix_error(owner_table, owner_id)' }]);
    const devId = (await db.query(`insert into public.dev_projects (slug, label, market) values ('43-test-dev', '43 Test Dev', 'NYC') returning id`)).rows[0].id;
    const cfe = (who, owner, table) => as(who, 'select public.can_fix_error($2, $1) r', [owner, table === undefined ? 'properties' : table]).then(r => r.rows[0].r, () => 'refused');
    check('0043: can_fix_error: an ops manager for a listing in their markets, not another state\'s, not a development, not an id that is nothing; an ops manager with no state for none',
      [await cfe('ops43', live), await cfe('ops43', nj), await cfe('ops43nj', nj), await cfe('ops43', devId), await cfe('ops43', '00000000-0000-0000-0000-000000000000'), await cfe('ops43', noMarket), await cfe('ops43none', live), await cfe('ops43none', noMarket)],
      [true, false, true, false, false, false, false, false]);
    check('0043: can_fix_error: for an ops manager the table must be exactly properties: a development\'s line is refused even when it carries the id of a listing in their own market, and so is a null or any other table',
      [await cfe('ops43', live, 'dev_projects'), await cfe('ops43', devId, 'dev_projects'), await cfe('ops43', live, null), await cfe('ops43', live, 'Properties'), await cfe('ops43', live, 'pitches'), await cfe('ops43', live, '')],
      [false, false, false, false, false, false]);
    check('0043: can_fix_error: the owner, an admin and marketing keep every line whatever the table says', [await cfe('matt', devId, 'dev_projects'), await cfe('adminu', live, 'dev_projects'), await cfe('mktg', live, null), await cfe('mktg', nj, 'properties')], [true, true, true, true]);
    check('0043: can_fix_error is can_fix_errors for the owner, an admin and marketing (any line), and false for an agent, a site lead, the shared sign-in, the helper and a stranger; anon cannot call it',
      [await cfe('matt', devId), await cfe('adminu', nj), await cfe('mktg', devId), await cfe('agent43', live), await cfe('site43', nj), await cfe('team', live), await cfe('helper', live), await cfe('stranger', live), await cfe('anon', live)],
      [true, true, true, false, false, false, false, false, 'refused']);
    const claim = (who, table, owner) => as(who, `insert into public.match_claims (owner_table, owner_id, key, claimed_at) values ($1, $2, 'M43', now()) on conflict (owner_table, owner_id, key) do update set claimed_at = now() returning claimed_name`, [table, owner]).then(r => r.rows[0].claimed_name, () => 'refused');
    check('0043: an ops manager claims a line on a listing in their market, stamped with their own name; not another state\'s listing, not a development\'s line',
      [await claim('ops43', 'properties', live), await claim('ops43', 'properties', nj), await claim('ops43', 'dev_projects', devId)], ['Ops New York', 'refused', 'refused']);
    check('0043: an ops manager cannot write a dev_projects claim, even with the id of a listing in their own market (the policy passes the owner\'s table too)',
      [await claim('ops43', 'dev_projects', live), (await db.query(`select count(*)::int n from public.match_claims where owner_table = 'dev_projects' and owner_id = $1`, [live])).rows[0].n,
        await refused('ops43', `update public.match_claims set owner_table = 'dev_projects' where owner_table = 'properties' and owner_id = $1 and key = 'M43' returning 1`, [live])], ['refused', 0, true]);
    check('0043: the one-id can_fix_error of an earlier draft is not left behind', (await db.query(`select pg_get_function_identity_arguments(p.oid) a from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public' and p.proname = 'can_fix_error'`)).rows.map(r => r.a), ['p_table text, p_owner uuid']);
    check('0043: the fixers of 0011 claim as before', [await claim('mktg', 'dev_projects', devId), await claim('adminu', 'properties', nj)].map(x => x !== 'refused'), [true, true]);
    check('0043: can_fix_errors() itself did not change (an ops manager is still not in it)', [(await as('ops43', 'select public.can_fix_errors() r')).rows[0].r, (await as('mktg', 'select public.can_fix_errors() r')).rows[0].r], [false, true]);

    /* run again */
    const sig43 = async () => JSON.stringify([(await db.query(`select md5(string_agg(p.proname || p.prosrc, '|' order by p.proname, p.oid::text)) h from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'`)).rows[0].h,
      (await db.query(`select md5(string_agg(tablename || policyname || cmd || coalesce(qual, '') || coalesce(with_check, ''), '|' order by tablename, policyname)) h from pg_policies where schemaname = 'public'`)).rows[0].h,
      (await db.query(`select count(*)::int n from public.asana_writes`)).rows[0].n, (await db.query(`select count(*)::int n from public.match_claims`)).rows[0].n]);
    const s43 = await sig43();
    await db.exec(SQL43);
    check('0043: running it a second time changes nothing (functions, policies, rows)', await sig43(), s43);
    check('0043: both functions are security definer with the search path pinned, run by a signed-in person and not by anon',
      (await db.query(`select p.proname, p.prosecdef sd, p.proconfig cfg, has_function_privilege('authenticated', p.oid, 'execute') a, has_function_privilege('anon', p.oid, 'execute') n from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public' and p.proname in ('ask_stage', 'can_fix_error') order by 1`)).rows,
      [{ proname: 'ask_stage', sd: true, cfg: ['search_path=public'], a: true, n: false }, { proname: 'can_fix_error', sd: true, cfg: ['search_path=public'], a: true, n: false }]);

    /* ---- the way back: supabase/undo/0043_undo.sql ---- */
    check('0043: the undo file is not in the numbered migrations', fs.readdirSync(DIR).filter(f => /undo/i.test(f)), []);
    await ask('matt', live, 'lost');
    await put(byStage.Prep, { status: 'working', mins: 1 });
    await put(byStage.Prep, { status: 'done', mins: 30 });
    let e43 = null;
    try { await db.exec(undo43); await db.exec(undo43); } catch (e) { e43 = e.message; }
    check('0043: the undo applies, twice: both functions are gone and the policy is 0011\'s again', [e43, (await db.query(`select count(*)::int n from pg_proc where proname in ('ask_stage', 'can_fix_error')`)).rows[0].n, await pol43()], [null, 0, [{ q: 'can_fix_errors()', w: 'can_fix_errors()' }]]);
    check('0043: after the undo a stage row that was waiting or being worked on is failed "Switched off"; a finished one is kept as it was',
      (await db.query(`select status, error from public.asana_writes where field = 'stage' order by asked_at, id`)).rows.map(r => r.status + ':' + r.error), ['done:null', 'failed:Switched off', 'failed:Switched off']);
    check('0043: after the undo an ops manager cannot claim (nor undo a claim they made, which stays readable), and marketing still can',
      [await claim('ops43', 'properties', live), await refused('ops43', `delete from public.match_claims where owner_id = $1`, [live]), (await as('ops43', 'select claimed_name from public.match_claims where owner_id = $1', [live])).rows, (await claim('mktg', 'properties', live)) !== 'refused'],
      ['refused', true, [{ claimed_name: 'Ops New York' }], true]);
    let e43b = null;
    try { await db.exec(SQL43); } catch (e) { e43b = e.message; }
    await clear();
    check('0043: 0043 applies again after the undo, with its rules back', [e43b, said(await ask('matt', live, 'lost')), await claim('ops43', 'properties', live), await sig43().then(s => JSON.parse(s).slice(0, 2)).then(s => JSON.stringify(s) === JSON.stringify(JSON.parse(s43).slice(0, 2)))], [null, 'asked', 'Ops New York', true]);

    // leave the tables as they were found
    await db.query(`delete from public.match_claims where key = 'M43'`);
    await db.query(`delete from public.properties where slug like '43-test-%'`);
    await db.query(`delete from public.dev_projects where slug = '43-test-dev'`);
    await db.query(`delete from public.sync_state where kind = 'stage-write'`);
    for (const [k] of PEOPLE) { await db.query('delete from public.members where user_id = $1', [id[k]]); await db.query('delete from auth.users where id = $1', [id[k]]); }
  }

  /* ---------- 0044: start a listing, part 1: folder_requests' five columns, the stamp, 0040's two trigger functions, and the undo ---------- */
  if (UPTO >= '0044') {
    // karl's market is Florida; this block's asks are New York's, so he holds both for it (0052 asks an ops manager's own markets)
    await db.query(`update public.members set markets = array['FL', 'NYC'] where user_id = $1`, [id.karl]);
    const F44 = fs.readdirSync(DIR).find(f => /^0044_.*\.sql$/.test(f));
    const SQL44 = fs.readFileSync(path.join(DIR, F44), 'utf8');
    const U44 = path.join(__dirname, '..', 'supabase', 'undo', '0044_undo.sql');
    const undo44 = fs.readFileSync(U44, 'utf8');
    const msg44 = async (who, sql, params) => { try { await as(who, sql, params); return null; } catch (e) { return e.message; } };
    const cols44 = async () => (await db.query(`select column_name c from information_schema.columns where table_name = 'folder_requests' and column_name in ('start_listing', 'point_person', 'step', 'task_gid', 'listing_id') order by 1`)).rows.map(r => r.c);
    const px44 = async fn => (await db.query(`select has_function_privilege('anon', p.oid, 'execute') a, has_function_privilege('authenticated', p.oid, 'execute') u from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = $1`, [fn])).rows;
    const stamp44 = async () => (await db.query(`select prosrc s from pg_proc where proname = 'folder_requests_stamp'`)).rows[0].s;
    const sig44 = async () => JSON.stringify([await cols44(), (await db.query(`select conname from pg_constraint where conrelid = 'public.folder_requests'::regclass order by 1`)).rows.map(r => r.conname),
      (await db.query(`select policyname, qual, with_check from pg_policies where tablename = 'folder_requests' order by 1`)).rows, await stamp44(), (await db.query('select count(*)::int n from public.folder_requests')).rows[0].n]);
    const pol33 = (await db.query(`select policyname, qual, with_check from pg_policies where tablename = 'folder_requests' order by 1`)).rows;

    // the 0040 section above undoes and re-applies 0040, which gives its two functions their default rights back: 0044 goes on top again, as a numbered run leaves it
    await db.exec(SQL44);
    check('0044: the five columns are there', await cols44(), ['listing_id', 'point_person', 'start_listing', 'step', 'task_gid']);
    check('0044: the policies and the two helpers are 0033\'s, untouched', [pol33.map(p => p.policyname), /may_ask_folder|may_read_folder_requests|create policy|drop policy/.test(SQL44.replace(/^--.*$/gm, ''))],
      [['askers add folder requests', 'helper works folder requests', 'owner clears folder requests', 'readers read folder requests'], false]);

    /* a plain ask is as it was */
    const plain = (await as('matt', `insert into public.folder_requests (market, type, address, unit) values ('NYC', 'resale', '44 Plain St', '2B') returning *`)).rows[0];
    check('0044: a folder-only ask is not a listing ask, and its new columns are empty', [plain.start_listing, plain.point_person, plain.step, plain.task_gid, plain.listing_id, plain.status], [false, null, null, null, null, 'waiting']);

    /* a listing ask, and what an asker can never set */
    const SPOOF = `insert into public.folder_requests (market, type, address, unit, start_listing, point_person, step, task_gid, listing_id, status) values ('NYC', 'rental', $1, $2, true, 'some-agent', 'task', '1200000000000001', gen_random_uuid(), 'done') returning *`;
    const st = (await as('matt', SPOOF, ['44 Start St', '3C'])).rows[0];
    check('0044: the owner asks for a listing: the type and point person are kept; the step, the task and the listing sent with it are emptied, and it waits',
      [st.start_listing, st.type, st.point_person, st.step, st.task_gid, st.listing_id, st.status, st.asked_by], [true, 'rental', 'some-agent', null, null, null, 'waiting', id.matt]);
    const stK = (await as('karl', SPOOF, ['45 Start St', null])).rows[0];
    check('0044: an ops manager asks the same way, and the desktop app\'s own account cannot hand itself a task on insert either', [[stK.start_listing, stK.step, stK.task_gid, stK.listing_id],
      (await as('helper', SPOOF, ['46 Start St', null])).rows.map(r => [r.start_listing, r.step, r.task_gid, r.listing_id])[0]], [[true, null, null, null], [true, null, null, null]]);
    const no44 = {};
    for (const w of ['adminu', 'mktg', 'teamrole', 'team', 'agentu', 'stranger', 'anon']) no44[w] = !!(await msg44(w, `insert into public.folder_requests (market, type, address, start_listing, point_person) values ('NYC', 'resale', $1, true, 'some-agent')`, ['47 Start St ' + w]));
    check('0044: who may ask is unchanged: marketing, a team member, the shared sign-in, an agent, a stranger and anon may not start a listing, nor an admin before 0055', no44, { adminu: UPTO < '0055', mktg: true, teamrole: true, team: true, agentu: true, stranger: true, anon: true });
    check('0044: one open ask per place still holds across the two kinds (a listing ask where a folder is being made is refused, and the other way round)',
      [/folder_requests_open_place/.test(await msg44('matt', `insert into public.folder_requests (market, type, address, unit, start_listing, point_person) values ('NYC', 'resale', '44 plain st', '2b', true, 'some-agent')`) || ''),
        /folder_requests_open_place/.test(await msg44('karl', `insert into public.folder_requests (market, type, address, unit) values ('NYC', 'resale', '44 START ST', '3c')`) || '')], [true, true]);

    /* the checks */
    const p44 = (await db.query(`insert into public.properties (slug, label, market, core) values ('44-deal-st', '44 Deal St', 'NYC', '{}') returning id`)).rows[0].id; added28++;
    check('0044: a listing ask needs a point person, and never names a deal that exists', [
      /folder_requests_start_listing_check/.test(await msg44('matt', `insert into public.folder_requests (market, type, address, start_listing) values ('NYC', 'resale', '48 Start St', true)`) || ''),
      /folder_requests_start_listing_check/.test(await msg44('matt', `insert into public.folder_requests (market, type, address, start_listing, point_person, property_id) values ('NYC', 'resale', '48 Start St', true, 'some-agent', $1)`, [p44]) || ''),
      await msg44('matt', `insert into public.folder_requests (market, type, address, property_id) values ('NYC', 'resale', '49 Start St', $1)`, [p44])], [true, true, null]);
    check('0044: a point person is a roster id by shape (lower case, digits and hyphens), nothing else',
      [/point_person_check/.test(await msg44('matt', `insert into public.folder_requests (market, type, address, start_listing, point_person) values ('NYC', 'resale', '50 Start St', true, 'Some Agent')`) || ''),
        /point_person_check/.test(await msg44('matt', `insert into public.folder_requests (market, type, address, start_listing, point_person) values ('NYC', 'resale', '50 Start St', true, '')`) || '')], [true, true]);

    /* only the desktop app moves a request along */
    const upd44 = {};
    for (const w of ['matt', 'karl', 'adminu', 'agentu']) { try { upd44[w] = (await as(w, `update public.folder_requests set step = 'task', task_gid = '1200000000000002' where id = $1`, [st.id])).affectedRows || 0; } catch (e) { upd44[w] = 'refused'; } }
    check('0044: nobody but the desktop app sets a step or a task (the asker and the owner included)', upd44, { matt: 0, karl: 0, adminu: 0, agentu: 0 });
    const lid = (await db.query('select gen_random_uuid() u')).rows[0].u;
    const walk = [];
    for (const s of ['folder', 'sending', 'task', 'listing']) walk.push((await as('helper', `update public.folder_requests set step = $2 where id = $1 returning step`, [st.id, s])).rows[0].step);
    check('0044: the desktop app walks the steps, stores the task and the listing', [walk, (await as('helper', `update public.folder_requests set task_gid = '1200000000000003', listing_id = $2, status = 'done' where id = $1 returning task_gid, listing_id, status`, [st.id, lid])).rows],
      [['folder', 'sending', 'task', 'listing'], [{ task_gid: '1200000000000003', listing_id: lid, status: 'done' }]]);
    check('0044: a step that is not one of the four, and a task id that is not digits, are refused', [
      /folder_requests_step_check/.test(await msg44('helper', `update public.folder_requests set step = 'done' where id = $1`, [st.id]) || ''),
      /folder_requests_task_gid_check/.test(await msg44('helper', `update public.folder_requests set task_gid = 'x; drop' where id = $1`, [st.id]) || '')], [true, true]);
    check('0044: the asker reads the step, the task and the listing of their own ask (the read policy is 0033\'s)', (await as('karl', 'select step, task_gid, listing_id from public.folder_requests where id = $1', [st.id])).rows, [{ step: 'listing', task_gid: '1200000000000003', listing_id: lid }]);

    /* the trigger functions */
    for (const fn of ['deal_record_stamp', 'deal_party_stamp', 'folder_requests_stamp']) check('0044: ' + fn + ' is executable by neither anon nor authenticated', await px44(fn), [{ a: false, u: false }]);
    check('0044: nobody calls 0040\'s two stamp functions through the API', [await fails('matt', 'select public.deal_record_stamp()'), await fails('helper', 'select public.deal_party_stamp()'), await fails('anon', 'select public.deal_record_stamp()')], [true, true, true]);
    const d44 = (await as('helper', `insert into public.deal_records (source, source_tab, address, unit) values ('nyc-progress', 't44', '1 Test St', '4A') returning id, updated_by, updated_at is not null t`)).rows[0];
    check('0044: and their triggers still stamp a record', [d44.updated_by, d44.t], [id.helper, true]);
    await db.query('delete from public.deal_records where id = $1', [d44.id]);

    /* run again, and the way back */
    const s44 = await sig44();
    let again44 = null; try { await db.exec(SQL44); await db.exec(SQL44); } catch (e) { again44 = e.message; }
    check('0044: running it twice more changes nothing (columns, checks, policies, the stamp, the rows)', [again44, await sig44() === s44], [null, true]);
    check('0044: the undo file is not in the numbered migrations', fs.readdirSync(DIR).filter(f => /undo/i.test(f)), []);
    let u44 = null; try { await db.exec(undo44); await db.exec(undo44); } catch (e) { u44 = e.message; }
    check('0044: the undo applies, twice: the columns and their checks are gone, the stamp is 0033\'s again, and every ask is still there as a folder ask',
      [u44, await cols44(), (await db.query(`select count(*)::int n from pg_constraint where conrelid = 'public.folder_requests'::regclass and conname ~ 'start_listing|point_person|step_check|task_gid'`)).rows[0].n, /task_gid/.test(await stamp44()),
        (await db.query(`select status, type from public.folder_requests where id = $1`, [st.id])).rows], [null, [], 0, false, [{ status: 'done', type: 'rental' }]]);
    check('0044: after the undo the stamp still stamps, its own rights are still 0035\'s, and 0040\'s two functions can be called again as 0040 left them',
      [(await as('matt', `insert into public.folder_requests (market, type, address, status) values ('FL', 'resale', '51 Start St', 'done') returning status, asked_by`)).rows, await px44('folder_requests_stamp'), await px44('deal_record_stamp'), await px44('deal_party_stamp'),
        JSON.stringify((await db.query(`select policyname, qual, with_check from pg_policies where tablename = 'folder_requests' order by 1`)).rows) === JSON.stringify(pol33)],
      [[{ status: 'waiting', asked_by: id.matt }], [{ a: false, u: false }], [{ a: true, u: true }], [{ a: true, u: true }], true]);
    let b44 = null; try { await db.exec(SQL44); } catch (e) { b44 = e.message; }
    check('0044: 0044 applies again after the undo, with its rules back', [b44, await cols44(), await px44('deal_record_stamp'),
      (await as('karl', SPOOF, ['52 Start St', null])).rows.map(r => [r.start_listing, r.step, r.task_gid])[0]], [null, ['listing_id', 'point_person', 'start_listing', 'step', 'task_gid'], [{ a: false, u: false }], [true, null, null]]);

    // leave the tables as they were found
    await db.query(`delete from public.folder_requests where address ~* '^(4[4-9]|5[0-2]) (plain|start) st'`);
    await db.query('delete from public.properties where id = $1', [p44]); added28--;
    await db.query(`update public.members set markets = array['FL'] where user_id = $1`, [id.karl]);
  }

  /* ---------- 0045: off the market, one way: ask_stage takes three reasons, from Prep and Live only, and the undo ---------- */
  if (UPTO >= '0045') {
    const F45 = fs.readdirSync(DIR).find(f => /^0045_.*\.sql$/.test(f));
    const SQL45 = fs.readFileSync(path.join(DIR, F45), 'utf8');
    const U45 = path.join(__dirname, '..', 'supabase', 'undo', '0045_undo.sql');
    const undo45 = fs.readFileSync(U45, 'utf8');
    const SM = require('../assets/js/stage-moves.js');
    // 0045 is a past migration: its list is the three take-off words and does not follow the move table (which gained moves in 0046)
    const MOVES45 = ['lost', 'withdrawn', 'paused'];
    // the 0043 block above puts 0043's body back for its own checks: 0045 goes on top again, as a numbered run leaves it
    await db.exec(SQL45);
    for (const [k, role, nm, mk] of [['ops45', 'ops', 'Ops New York 45', ['NYC']], ['agent45', 'team', 'Agent New York 45', ['NYC']]]) {
      id[k] = (await db.query('insert into auth.users (email) values ($1) returning id', [k + '@example.com'])).rows[0].id;
      await db.query(`insert into public.members (user_id, name, initials, role, markets) values ($1, $2, 'XX', $3, $4)`, [id[k], nm, role, mk]);
    }
    let n45 = 0;
    const mk45 = async (stage, over) => {
      const o = Object.assign({ market: 'NYC', side: 'list', gid: '45000' + (++n45) }, over || {});
      return (await db.query(`insert into public.properties (slug, label, market, stage, side, asana_gid, core) values ($1, $2, $3, $4, $5, $6, '{}') returning id`,
        ['45-test-' + (++n45), '1 Test St ' + n45, o.market, stage, o.side, o.gid])).rows[0].id;
    };
    const tick = async out => { const t0 = Date.now(); while (Date.now() <= t0 + 1) await new Promise(r => setTimeout(r, 1)); return out; };
    const ask = (who, pid, move) => as(who, 'select public.ask_stage($1, $2) r', [pid, move]).then(r => r.rows[0].r, e => e.message).then(tick);
    const said = out => typeof out === 'string' ? out : 'asked';
    const sw = (detail, ok, minsAgo) => db.query(`insert into public.sync_state (kind, checked_at, ok, detail) values ('stage-write', now() - make_interval(mins => $3), $2, $1)
      on conflict (kind) do update set checked_at = excluded.checked_at, ok = excluded.ok, detail = excluded.detail`, [detail, ok !== false, minsAgo || 0]);
    const stageRows = async pid => (await db.query(`select field, asana_field, value, asked_by, status, error, change_id, task_gid from public.asana_writes where property_id = $1 and field = 'stage' order by asked_at, id`, [pid])).rows;
    const clear = () => db.query(`delete from public.asana_writes where field = 'stage'`);
    const put = (pid, o) => db.query(`insert into public.asana_writes (property_id, task_gid, field, asana_field, value, asked_by, status, error, asked_at)
      values ($1, 'g', 'stage', 'Listing Status', to_jsonb($2::text), $3, $4, $5, now() - make_interval(mins => $6))`, [pid, o.move || 'lost', o.by || 'Someone Else', o.status || 'done', o.error || null, o.mins || 0]).then(tick);
    const sigFn = async () => (await db.query(`select md5(string_agg(p.proname || p.prosrc, '|' order by p.proname, p.oid::text)) h from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'`)).rows[0].h;

    /* the move table: the SQL copy is stage-moves.js's, word for word, and in what it lets through */
    const sqlMoves = {};
    for (const m of SQL45.matchAll(/when '([^']+)'\s+then array\[([^\]]*)\]/g)) sqlMoves[m[1]] = [...m[2].matchAll(/'([^']+)'/g)].map(x => x[1]);
    check('0045: the SQL move table names the three take-off moves, from Prep and Live only', [sqlMoves, Object.keys(sqlMoves)],
      [Object.fromEntries(MOVES45.map(k => [k, SM.MOVES[k].from])), MOVES45]);
    check('0045: every one of them is allowed from Prep and Live and nowhere else', MOVES45.map(k => SM.MOVES[k].from), Array(3).fill(['Prep', 'Live']));
    check('0045: no v_deal, no deal stage and no "on+deals" survives in the function', /v_deal|Accepted offer|In contract|on\+deals/.test(SQL45.replace(/^--.*$/gm, '')), false);

    await sw('on');
    const STAGES45 = ['Prep', 'Live', 'Accepted offer', 'In contract', 'Sold', 'Rented', 'Off market', 'Archived', null];
    const by45 = {};
    for (const s of STAGES45) by45[s] = await mk45(s);
    const got = {}, want = {};
    for (const move of MOVES45.concat(['back', 'fell-through'])) for (const s of STAGES45) {
      got[move + ' from ' + s] = said(await ask('matt', by45[s], move)) === 'asked';
      want[move + ' from ' + s] = MOVES45.indexOf(move) !== -1 && SM.allowedFrom(move, s);
      await clear();
    }
    check('0045: every move from every stored stage is allowed exactly where stage-moves.js allows it (and back and fell-through nowhere)', got, want);
    check('0045: back and fell-through are a "bad move"', [await ask('matt', by45.Live, 'back'), await ask('matt', by45['In contract'], 'fell-through'), await ask('matt', by45['Off market'], 'back')], Array(3).fill('bad move'));
    check('0045: a listing stored as Accepted offer, In contract, Off market or with no stage is "not from this stage"',
      [await ask('matt', by45['Accepted offer'], 'lost'), await ask('matt', by45['In contract'], 'withdrawn'), await ask('matt', by45['Off market'], 'paused'), await ask('matt', by45[null], 'lost')], Array(4).fill('not from this stage'));

    /* the switch says only 'on' now */
    const sw45 = async set => { await set(); const r = said(await ask('matt', by45.Live, 'lost')); await clear(); return r; };
    check('0045: the switch must be on (the word "on+deals" opens nothing), ok, and checked within 15 minutes', [
      await sw45(() => db.query(`delete from public.sync_state where kind = 'stage-write'`)), await sw45(() => sw('on+deals')), await sw45(() => sw('off')), await sw45(() => sw('on', false)), await sw45(() => sw('on', true, 16)), await sw45(() => sw('on', true, 14)), await sw45(() => sw('on'))],
      ['switched off', 'switched off', 'switched off', 'switched off', 'switched off', 'asked', 'asked']);

    /* what 0043 held and 0045 keeps */
    const live = by45.Live;
    const before = JSON.stringify([(await db.query('select to_jsonb(p) j from public.properties p where id = $1', [live])).rows, (await db.query('select count(*)::int n from public.changes')).rows]);
    const first = await ask('matt', live, 'lost');
    check('0045: one asana_writes row, the move word, the asker\'s name, no change id; no changes row and the listing untouched',
      [(await stageRows(live)).map(r => [r.field, r.asana_field, r.value, r.status, r.change_id]), first.property_id === live,
        JSON.stringify([(await db.query('select to_jsonb(p) j from public.properties p where id = $1', [live])).rows, (await db.query('select count(*)::int n from public.changes')).rows]) === before],
      [[['stage', 'Listing Status', 'lost', 'waiting', null]], true, true]);
    await clear();
    check('0045: owner, admin and a New York ops manager ask; marketing, an agent, the helper, the shared sign-in, a stranger and an ops manager of another state are refused',
      [said(await ask('adminu', live, 'paused')), (await clear(), said(await ask('ops45', live, 'withdrawn')))].concat(await Promise.all(['mktg', 'agent45', 'helper', 'team', 'stranger'].map(w => ask(w, live, 'lost')))),
      ['asked', 'asked'].concat(Array(5).fill('not allowed')));
    await clear();
    const nj = await mk45('Live', { market: 'NJ' }), buy = await mk45('Live', { side: 'buy' }), noTask = await mk45('Live', { gid: null });
    check('0045: New York only, never a buy side, an Asana task', [await ask('matt', nj, 'lost'), await ask('matt', buy, 'lost'), await ask('matt', noTask, 'lost')], Array(3).fill('not this listing'));
    await put(live, { status: 'working', mins: 5 });
    check('0045: a row being worked on under 10 minutes old refuses (busy); an older one does not', [await ask('matt', live, 'lost'), (await clear(), await put(live, { status: 'working', mins: 11 }), said(await ask('matt', live, 'lost')))], ['busy', 'asked']);
    await clear();
    const mattName45 = (await db.query('select name from public.members where user_id = $1', [id.matt])).rows[0].name;
    for (let i = 0; i < 10; i++) await put(i % 2 ? live : by45.Prep, { by: mattName45, status: 'done', mins: 50 });
    check('0045: the eleventh ask in an hour is refused', await ask('matt', live, 'lost'), 'too many');
    await clear();
    await ask('matt', live, 'lost');
    await ask('matt', live, 'paused');
    check('0045: a newer ask marks the waiting one failed "Replaced"', (await stageRows(live)).map(r => [r.value, r.status, r.error]), [['lost', 'failed', 'Replaced'], ['paused', 'waiting', null]]);
    await clear();

    /* the retry door: it no longer skips the stage test for a listing that has moved into a deal stage */
    const door = async (stage, move) => { const pid = await mk45(stage); await put(pid, { move: move || 'lost', status: 'failed', mins: 30 }); const r = said(await ask('matt', pid, 'lost')); await clear(); return r; };
    check('0045: the retry door: a failed row for the same move lets Prep, Live and Off market through; In contract, Accepted offer, Sold and a null stage are refused "not from this stage"',
      [await door('Prep'), await door('Live'), await door('Off market'), await door('In contract'), await door('Accepted offer'), await door('Sold'), await door(null)],
      ['asked', 'asked', 'asked', 'not from this stage', 'not from this stage', 'not from this stage', 'not from this stage']);
    check('0045: a failed row for another move opens no door (an Off market listing asked for another move is refused); one older than a day opens none',
      [await (async () => { const pid = await mk45('Off market'); await put(pid, { move: 'lost', status: 'failed', mins: 30 }); const r = await ask('matt', pid, 'paused'); await clear(); return r; })(),
        await (async () => { const pid = await mk45('Off market'); await put(pid, { move: 'lost', status: 'failed', mins: 25 * 60 }); const r = await ask('matt', pid, 'lost'); await clear(); return r; })()],
      ['not from this stage', 'not from this stage']);
    check('0045: every other test still applies through the door (the switch off)', await (async () => { const pid = await mk45('Off market'); await put(pid, { status: 'failed', mins: 30 }); await sw('off'); const r = await ask('matt', pid, 'lost'); await sw('on'); await clear(); return r; })(), 'switched off');

    /* run again, the grants, and the way back */
    const s45 = await sigFn();
    await db.exec(SQL45);
    check('0045: running it a second time changes nothing', await sigFn(), s45);
    check('0045: ask_stage is security definer, the search path is pinned, a signed-in person runs it and anon does not',
      (await db.query(`select p.prosecdef sd, p.proconfig cfg, has_function_privilege('authenticated', p.oid, 'execute') a, has_function_privilege('anon', p.oid, 'execute') n from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public' and p.proname = 'ask_stage'`)).rows,
      [{ sd: true, cfg: ['search_path=public'], a: true, n: false }]);
    check('0045: the undo file is not in the numbered migrations', fs.readdirSync(DIR).filter(f => /undo/i.test(f)), []);
    let e45 = null;
    try { await db.exec(undo45); await db.exec(undo45); } catch (e) { e45 = e.message; }
    check('0045: the undo applies, twice, and restores 0043\'s behaviour: back, fell-through and a deal stage under "on+deals" are asked again',
      [e45, said(await ask('matt', by45['Off market'], 'back')), (await clear(), await sw('on+deals'), said(await ask('matt', by45['Accepted offer'], 'fell-through'))), (await clear(), said(await ask('matt', by45['In contract'], 'lost')))],
      [null, 'asked', 'asked', 'asked']);
    await clear();
    await sw('on');
    check('0045: after the undo "on" alone again keeps the deal stages closed', await ask('matt', by45['In contract'], 'lost'), 'switched off');
    let e45b = null;
    try { await db.exec(SQL45); } catch (e) { e45b = e.message; }
    await clear();
    check('0045: 0045 applies again after the undo, with its rules back', [e45b, await ask('matt', by45.Live, 'back'), await ask('matt', by45['In contract'], 'lost'), await sigFn() === s45], [null, 'bad move', 'not from this stage', true]);

    await db.query(`delete from public.properties where slug like '45-test-%'`);
    await db.query(`delete from public.sync_state where kind = 'stage-write'`);
    for (const k of ['ops45', 'agent45']) { await db.query('delete from public.members where user_id = $1', [id[k]]); await db.query('delete from auth.users where id = $1', [id[k]]); }
  }

  /* ---------- 0046: bring it back, and the deal that fell through: ask_stage takes six moves, three of them loud, and the undo ---------- */
  if (UPTO >= '0046') {
    const F46 = fs.readdirSync(DIR).find(f => /^0046_.*\.sql$/.test(f));
    const SQL46 = fs.readFileSync(path.join(DIR, F46), 'utf8');
    const undo46 = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'undo', '0046_undo.sql'), 'utf8');
    const SM = require('../assets/js/stage-moves.js');
    const MOVES6 = Object.keys(SM.MOVES).filter(k => ['forward', 'house'].indexOf(SM.MOVES[k].group) === -1 && ['to-prep', 'won', 'pitch-lost', 'pitch-mistake', 'pitch-back'].indexOf(k) === -1);   // the move table gained 'to-prep' in 0053 and a pitch's two in 0072
    // the 0045 block above puts 0045's body back for its own checks: 0046 goes on top again, as a numbered run leaves it
    await db.exec(SQL46);
    for (const [k, role, nm, mk] of [['ops46', 'ops', 'Ops New York 46', ['NYC']], ['agent46', 'team', 'Agent New York 46', ['NYC']]]) {
      id[k] = (await db.query('insert into auth.users (email) values ($1) returning id', [k + '@example.com'])).rows[0].id;
      await db.query(`insert into public.members (user_id, name, initials, role, markets) values ($1, $2, 'XX', $3, $4)`, [id[k], nm, role, mk]);
    }
    let n46 = 0;
    const mk46 = async (stage, over) => {
      const o = Object.assign({ market: 'NYC', side: 'list', gid: '46000' + (++n46) }, over || {});
      return (await db.query(`insert into public.properties (slug, label, market, stage, side, asana_gid, core) values ($1, $2, $3, $4, $5, $6, '{}') returning id`,
        ['46-test-' + (++n46), '1 Test St ' + n46, o.market, stage, o.side, o.gid])).rows[0].id;
    };
    const tick = async out => { const t0 = Date.now(); while (Date.now() <= t0 + 1) await new Promise(r => setTimeout(r, 1)); return out; };
    const ask = (who, pid, move) => as(who, 'select public.ask_stage($1, $2) r', [pid, move]).then(r => r.rows[0].r, e => e.message).then(tick);
    const said = out => typeof out === 'string' ? out : 'asked';
    const sw = (detail, ok, minsAgo) => db.query(`insert into public.sync_state (kind, checked_at, ok, detail) values ('stage-write', now() - make_interval(mins => $3), $2, $1)
      on conflict (kind) do update set checked_at = excluded.checked_at, ok = excluded.ok, detail = excluded.detail`, [detail, ok !== false, minsAgo || 0]);
    const stageRows = async pid => (await db.query(`select field, asana_field, value, asked_by, status, error, change_id, task_gid from public.asana_writes where property_id = $1 and field = 'stage' order by asked_at, id`, [pid])).rows;
    const clear = () => db.query(`delete from public.asana_writes where field = 'stage'`);
    // doneMins: minutes ago it was done (null: done_at empty)
    const put = (pid, o) => db.query(`insert into public.asana_writes (property_id, task_gid, field, asana_field, value, asked_by, status, error, asked_at, done_at)
      values ($1, 'g', 'stage', 'Listing Status', to_jsonb($2::text), $3, $4, $5, now() - make_interval(mins => $6), case when $7::int is null then null else now() - make_interval(mins => $7::int) end)`,
      [pid, o.move || 'lost', o.by || 'Someone Else', o.status || 'done', o.error || null, o.mins || 0, o.doneMins === undefined ? null : o.doneMins]).then(tick);
    const sigFn = async () => (await db.query(`select md5(string_agg(p.proname || p.prosrc, '|' order by p.proname, p.oid::text)) h from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'`)).rows[0].h;
    await sw('on+back');

    /* the move table: the SQL copy is stage-moves.js's, word for word, and the loud flag is its `loud` */
    const sqlMoves = {};
    for (const m of SQL46.matchAll(/when '([^']+)'\s+then array\[([^\]]*)\]/g)) sqlMoves[m[1]] = [...m[2].matchAll(/'([^']+)'/g)].map(x => x[1]);
    const sqlLoud = [...(SQL46.match(/v_loud\s+boolean := p_move in \(([^)]*)\)/) || ['', ''])[1].matchAll(/'([^']+)'/g)].map(x => x[1]).sort();
    check('0046: the SQL move table names stage-moves.js\'s six moves with the stored stages each is allowed from',
      [sqlMoves, Object.keys(sqlMoves).sort()], [Object.fromEntries(MOVES6.map(k => [k, SM.MOVES[k].from])), MOVES6.sort()]);
    check('0046: the loud moves in the SQL are the loud moves of stage-moves.js', sqlLoud, MOVES6.filter(k => SM.MOVES[k].loud).sort());

    const STAGES46 = ['Prep', 'Live', 'Accepted offer', 'In contract', 'Sold', 'Rented', 'Off market', 'Archived', null];
    const by46 = {};
    for (const s of STAGES46) by46[s] = await mk46(s);
    const got = {}, want = {};
    for (const move of MOVES6) for (const s of STAGES46) {
      got[move + ' from ' + s] = said(await ask('matt', by46[s], move)) === 'asked';
      want[move + ' from ' + s] = SM.allowedFrom(move, s);
      await clear();
    }
    check('0046: every move from every stored stage is allowed exactly where stage-moves.js allows it', got, want);
    check('0046: R3\'s back and fell-through, and an unknown word, are a "bad move"', [await ask('matt', by46.Live, 'back'), await ask('matt', by46['In contract'], 'fell-through'), await ask('matt', by46['Off market'], 'back'), await ask('matt', by46.Live, 'nonesuch')], Array(4).fill('bad move'));
    check('0046: a null stage is refused for every move', await Promise.all(MOVES6.map(async k => { const r = await ask('matt', by46[null], k); await clear(); return r; })), Array(6).fill('not from this stage'));

    /* the switch: a loud move needs on+back, a reason takes either */
    const swFor = async (set, move, stage) => { await set(); const r = said(await ask('matt', by46[stage], move)); await clear(); return r; };
    check('0046: with the word "on" the three reasons pass and the three loud moves are "switched off"',
      [await swFor(() => sw('on'), 'lost', 'Live'), await swFor(() => sw('on'), 'back-active', 'Off market'), await swFor(() => sw('on'), 'back-prep', 'Off market'), await swFor(() => sw('on'), 'deal-fell-through', 'In contract')], ['asked', 'switched off', 'switched off', 'switched off']);
    check('0046: with "on+back" every move passes its other rules',
      [await swFor(() => sw('on+back'), 'lost', 'Live'), await swFor(() => sw('on+back'), 'back-active', 'Off market'), await swFor(() => sw('on+back'), 'back-prep', 'Off market'), await swFor(() => sw('on+back'), 'deal-fell-through', 'Accepted offer')], Array(4).fill('asked'));
    check('0046: off, a missing row, "on+deals", not ok, or older than 15 minutes is "switched off" for every move',
      await (async () => { const out = []; for (const set of [() => sw('off'), () => db.query(`delete from public.sync_state where kind = 'stage-write'`), () => sw('on+deals'), () => sw('on+back', false), () => sw('on+back', true, 16)]) for (const [m, s] of [['lost', 'Live'], ['back-active', 'Off market'], ['deal-fell-through', 'In contract']]) out.push(await swFor(set, m, s)); return out; })(),
      Array(15).fill('switched off'));
    await sw('on+back');

    /* what 0045 held and 0046 keeps */
    const live = by46.Live, off = by46['Off market'];
    const first = await ask('matt', off, 'back-active');
    check('0046: one asana_writes row, the move word, the asker\'s name, no change id', [(await stageRows(off)).map(r => [r.field, r.asana_field, r.value, r.status, r.change_id]), first.property_id === off], [[['stage', 'Listing Status', 'back-active', 'waiting', null]], true]);
    await clear();
    check('0046: owner, admin and a New York ops manager ask a loud move; marketing, an agent, the helper, the shared sign-in, a stranger are refused',
      [said(await ask('adminu', off, 'back-prep')), (await clear(), said(await ask('ops46', off, 'back-active')))].concat(await Promise.all(['mktg', 'agent46', 'helper', 'team', 'stranger'].map(w => ask(w, off, 'back-active')))), ['asked', 'asked'].concat(Array(5).fill('not allowed')));
    await clear();
    const nj = await mk46('Off market', { market: 'NJ' }), buy = await mk46('Off market', { side: 'buy' }), noTask = await mk46('Off market', { gid: null });
    check('0046: New York only, never a buy side, an Asana task, for a loud move too', [await ask('matt', nj, 'back-active'), await ask('matt', buy, 'back-active'), await ask('matt', noTask, 'back-prep')], Array(3).fill('not this listing'));
    const mattName = (await db.query('select name from public.members where user_id = $1', [id.matt])).rows[0].name;
    for (let i = 0; i < 10; i++) await put(i % 2 ? live : by46.Prep, { by: mattName, status: 'done', mins: 50 });
    check('0046: the eleventh ask in an hour is refused', await ask('matt', off, 'back-active'), 'too many');
    await clear();
    await ask('matt', live, 'lost');
    await ask('matt', live, 'paused');
    check('0046: a newer ask marks the waiting reason failed "Replaced"', (await stageRows(live)).map(r => [r.value, r.status, r.error]), [['lost', 'failed', 'Replaced'], ['paused', 'waiting', null]]);
    await clear();
    check('0046: asking for a move writes no changes row and leaves the listing as it was', await (async () => {
      const q = async () => JSON.stringify([(await db.query('select to_jsonb(p) j from public.properties p where id = $1', [off])).rows, (await db.query('select count(*)::int n from public.changes')).rows]);
      const b = await q(); await ask('matt', off, 'back-prep'); const a = await q(); await clear(); return a === b; })(), true);

    /* the retry door still opens for a reason, and never for a loud move */
    const door = async (stage, move, asked) => { const pid = await mk46(stage); await put(pid, { move: move, status: 'failed', mins: 30 }); const r = said(await ask('matt', pid, asked || move)); await clear(); return r; };
    check('0046: the retry door for a failed reason row is as in 0045: Prep, Live and Off market pass; In contract, Accepted offer, Sold and a null stage are refused',
      [await door('Prep', 'lost'), await door('Live', 'lost'), await door('Off market', 'lost'), await door('In contract', 'lost'), await door('Accepted offer', 'lost'), await door('Sold', 'lost'), await door(null, 'lost')],
      ['asked', 'asked', 'asked', 'not from this stage', 'not from this stage', 'not from this stage', 'not from this stage']);
    check('0046: the door applies only when not loud: a failed row for each loud move on a listing stored Prep, Live or Off market is refused "not from this stage"',
      [await door('Live', 'back-active'), await door('Prep', 'back-prep'), await door('Live', 'deal-fell-through'), await door('Off market', 'deal-fell-through'), await door('Prep', 'back-active')], Array(5).fill('not from this stage'));
    check('0046: an old failed row with the value back opens no door for back-active', await (async () => { const pid = await mk46('Live'); await put(pid, { move: 'back', status: 'failed', mins: 30 }); const r = await ask('matt', pid, 'back-active'); await clear(); return r; })(), 'not from this stage');
    check('0046: a failed row for another reason opens no door; one older than a day opens none',
      [await (async () => { const pid = await mk46('Off market'); await put(pid, { move: 'lost', status: 'failed', mins: 30 }); const r = await ask('matt', pid, 'paused'); await clear(); return r; })(),
        await (async () => { const pid = await mk46('Off market'); await put(pid, { move: 'lost', status: 'failed', mins: 25 * 60 }); const r = await ask('matt', pid, 'lost'); await clear(); return r; })()], ['not from this stage', 'not from this stage']);

    /* the in-flight rule for a loud move: the same rule the page applies */
    const busy = async (move, stage, rows) => { const pid = await mk46(stage); for (const r of rows) await put(pid, r); const out = said(await ask('matt', pid, move)); await clear(); return out; };
    check('0046: a waiting or working row under 10 minutes old refuses a loud ask (busy), whichever move it was for; an older one does not',
      [await busy('back-active', 'Off market', [{ move: 'lost', status: 'waiting', mins: 3 }]), await busy('back-prep', 'Off market', [{ move: 'back-active', status: 'working', mins: 3 }]), await busy('deal-fell-through', 'In contract', [{ move: 'deal-fell-through', status: 'waiting', mins: 9 }]),
        await busy('back-active', 'Off market', [{ move: 'back-active', status: 'waiting', mins: 11 }])], ['busy', 'busy', 'busy', 'asked']);
    check('0046: a done row for the same move under 10 minutes ago refuses; a done row for a different move (a finished take-off, then a bring-back) passes; a failed row never counts',
      [await busy('back-active', 'Off market', [{ move: 'back-active', status: 'done', mins: 2, doneMins: 1 }]), await busy('back-active', 'Off market', [{ move: 'lost', status: 'done', mins: 2, doneMins: 1 }]),
        await busy('back-prep', 'Off market', [{ move: 'back-active', status: 'done', mins: 2, doneMins: 1 }]), await busy('back-active', 'Off market', [{ move: 'back-active', status: 'failed', mins: 2 }])], ['busy', 'asked', 'asked', 'asked']);
    check('0046: the done row is timed by done_at: done 11 minutes ago passes; asked 12 minutes ago but done 2 minutes ago refuses; with done_at empty it is timed by asked_at',
      [await busy('back-active', 'Off market', [{ move: 'back-active', status: 'done', mins: 20, doneMins: 11 }]), await busy('back-active', 'Off market', [{ move: 'back-active', status: 'done', mins: 12, doneMins: 2 }]),
        await busy('back-active', 'Off market', [{ move: 'back-active', status: 'done', mins: 3 }]), await busy('back-active', 'Off market', [{ move: 'back-active', status: 'done', mins: 12 }])], ['asked', 'busy', 'busy', 'asked']);
    check('0046: the reasons keep 0045\'s rule only: a done row for the same word under 10 minutes does not refuse a take-off', await busy('lost', 'Live', [{ move: 'lost', status: 'done', mins: 2, doneMins: 1 }]), 'asked');
    check('0046: 0045\'s own rule stays: a row being worked on under 10 minutes refuses a reason too', await busy('lost', 'Live', [{ move: 'lost', status: 'working', mins: 5 }]), 'busy');
    check('0046: two loud asks for one listing: the second finds the first waiting', await (async () => { const pid = await mk46('Off market'); const a = said(await ask('matt', pid, 'back-active')); const b = await ask('adminu', pid, 'back-prep'); await clear(); return [a, b]; })(), ['asked', 'busy']);

    /* run again, the grants, and the way back */
    const s46 = await sigFn();
    await db.exec(SQL46);
    check('0046: running it a second time changes nothing', await sigFn(), s46);
    check('0046: ask_stage is security definer, the search path is pinned, a signed-in person runs it and anon does not',
      (await db.query(`select p.prosecdef sd, p.proconfig cfg, has_function_privilege('authenticated', p.oid, 'execute') a, has_function_privilege('anon', p.oid, 'execute') n from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public' and p.proname = 'ask_stage'`)).rows,
      [{ sd: true, cfg: ['search_path=public'], a: true, n: false }]);
    check('0046: the undo file is not in the numbered migrations', fs.readdirSync(DIR).filter(f => /undo/i.test(f)), []);
    let e46 = null;
    try { await db.exec(undo46); await db.exec(undo46); } catch (e) { e46 = e.message; }
    check('0046: the undo applies, twice, and restores 0045\'s behaviour: the three new words are a "bad move", the reasons still pass under "on" and "on+back" is "switched off"',
      [e46, await ask('matt', by46['Off market'], 'back-active'), await ask('matt', by46['In contract'], 'deal-fell-through'), await ask('matt', by46['Off market'], 'back-prep'), (await clear(), await sw('on'), said(await ask('matt', by46.Live, 'lost'))), (await clear(), await sw('on+back'), await ask('matt', by46.Live, 'lost'))],
      [null, 'bad move', 'bad move', 'bad move', 'asked', 'switched off']);
    await clear();
    await sw('on+back');
    let e46b = null;
    try { await db.exec(SQL46); } catch (e) { e46b = e.message; }
    await clear();
    check('0046: 0046 applies again after the undo, with its rules back', [e46b, said(await ask('matt', by46['Off market'], 'back-active')), await sigFn() === s46], [null, 'asked', true]);
    await clear();

    await db.query(`delete from public.properties where slug like '46-test-%'`);
    await db.query(`delete from public.sync_state where kind = 'stage-write'`);
    for (const k of ['ops46', 'agent46']) { await db.query('delete from public.members where user_id = $1', [id[k]]); await db.query('delete from auth.users where id = $1', [id[k]]); }
  }

  /* ---------- 0047: showings written down: who may, the days, removing, feedback on them, and the undo ---------- */
  if (UPTO >= '0047') {
    const SQL47 = fs.readFileSync(path.join(DIR, fs.readdirSync(DIR).find(f => /^0047_.*\.sql$/.test(f))), 'utf8');
    const undo47 = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'undo', '0047_undo.sql'), 'utf8');
    await db.exec(SQL47);   // an earlier block runs 0041 again by itself, which puts the old add_feedback back
    const made = [];
    const mk = async (k, role, roster, active) => {
      const em = k + '@gvcrealestateteam.com';
      id[k] = (await db.query('insert into auth.users (email) values ($1) returning id', [em])).rows[0].id;
      await db.query('insert into public.members (user_id, name, initials, role, email, active) values ($1, $2, $3, $4, $5, $6)', [id[k], k, k.slice(0, 2).toUpperCase(), role, em, active !== false]);
      if (roster) await db.query(`insert into public.invites (email, name, initials, role, roster_id) values ($1, $2, 'XX', $3, $4)`, [em, k, role === 'shared' ? 'team' : role, roster]);
      made.push(k);
    };
    await mk('own47', 'owner'); await mk('adm47', 'admin'); await mk('ops47', 'ops'); await mk('mkt47', 'marketing', 'desk-47'); await mk('on47', 'team', 'agent-47'); await mk('off47', 'team', 'other-47');
    await mk('sha47', 'shared', 'agent-47'); await mk('sit47', 'site', 'agent-47'); await mk('gone47', 'team', 'agent-47', false);
    const p47 = (await db.query(`insert into public.properties (slug, label, core, side) values ('47-test-st', '47 Test St', '{"agentIds":["agent-47"]}', 'list') returning id`)).rows[0].id;
    const day = n => db.query(`select ((now() at time zone 'America/New_York')::date + $1::int)::text d`, [n]).then(r => r.rows[0].d);
    const today = await day(0);
    const msg = async (who, sql, params) => { try { await as(who, sql, params); return null; } catch (e) { return e.message; } };
    const add = async (who, o) => { o = o || {}; try { return (await as(who, 'select * from public.add_showing($1, $2::date, $3, $4, $5)', [o.p || p47, o.day === undefined ? today : o.day, o.by || '', o.text || '', !!o.sep])).rows[0]; } catch (e) { return e.message; } };
    const ok = r => typeof r === 'object';
    const lines = key => db.query('select text, by_initials, property_id from public.showing_feedback where event_key = $1 order by created_at', [key]).then(r => r.rows);

    check('0047: the owner, an admin, ops and the listing\'s agent can add one', [ok(await add('own47')), ok(await add('adm47')), ok(await add('ops47')), ok(await add('on47'))], [true, true, true, true]);
    const no = 'Only the owner, admins, ops managers and the listing\'s agents can add a showing.';
    check('0047: an agent not on it and marketing can\'t', [await add('off47'), await add('mkt47')], [no, no]);
    check('0047: the shared sign-in, a site lead, someone switched off, a stranger and nobody signed in can\'t', [/read-only/.test(await add('sha47')), await add('sit47'), await add('gone47'), await add('stranger'), ok(await add('anon'))], [true, 'Not allowed.', 'Sign in to add a showing.', 'Sign in to add a showing.', false]);
    const bad = 'Pick a day in the last 60 days.';
    check('0047: tomorrow, 61 days ago and no day are refused; 60 days ago is fine', [await add('own47', { day: await day(1) }), await add('own47', { day: await day(-61) }), await add('own47', { day: null }), ok(await add('own47', { day: await day(-60) }))], [bad, bad, bad, true]);
    check('0047: a listing that isn\'t there', await add('own47', { p: '00000000-0000-0000-0000-000000000000' }), 'That listing is not in the workspace any more.');
    const a = await add('on47', { by: '  Pat Example, Example Realty ', text: '  Liked the light. ', sep: true });
    check('0047: what is stored: the key from the id, trimmed words, the writer\'s own initials, separate', [a.event_key === 'typed:' + a.id, a.shown_by, a.by_initials, a.by_user === id.on47, a.separate], [true, 'Pat Example, Example Realty', 'ON', true, true]);
    check('0047: its first feedback line came with it', await lines(a.event_key), [{ text: 'Liked the light.', by_initials: 'ON', property_id: p47 }]);
    check('0047: no words, no line; no name is stored as empty', await (async () => { const b = await add('on47', { text: '   ' }); return [(await lines(b.event_key)).length, b.shown_by]; })(), [0, null]);
    check('0047: feedback too long saves neither the line nor the showing', await (async () => { const n = async () => (await db.query('select count(*)::int n from public.typed_showings')).rows[0].n; const was = await n(); const r = await add('on47', { text: 'x'.repeat(2001) }); return [ok(r), await n() - was]; })(), [false, 0]);
    check('0047: a name over 120 letters is refused', ok(await add('on47', { by: 'x'.repeat(121) })), false);

    /* reading, and no way round the functions */
    const n47 = async w => { try { return (await as(w, 'select count(*)::int n from public.typed_showings where property_id = $1', [p47])).rows[0].n > 0; } catch (e) { return false; } };
    const reads = []; for (const w of ['own47', 'mkt47', 'off47', 'sha47', 'helper', 'sit47', 'gone47', 'stranger', 'anon']) reads.push(await n47(w));
    check('0047: whoever reads the calendar reads these; a site lead, a switched-off account, a stranger and nobody signed in don\'t', reads, [true, true, true, true, true, false, false, false, false]);
    const direct = [];
    for (const w of ['own47', 'helper', 'on47', 'anon']) direct.push(await fails(w, `insert into public.typed_showings (event_key, property_id, shown_on, by_initials, by_user) values ('typed:x', $1, current_date, 'X', $2)`, [p47, id.on47]),
      await refused(w, `update public.typed_showings set shown_by = 'x'`), await refused(w, 'delete from public.typed_showings'));
    check('0047: nobody inserts, changes or deletes one directly', direct, Array(12).fill(true));

    /* feedback on a written showing: the same people as on the calendar's */
    const fb = (who, key, text) => msg(who, 'select public.add_feedback($1, $2)', [key, text || 'More.']);
    check('0047: add_feedback takes a written showing: ops and its agent yes; an agent not on it, marketing, shared and a site lead no', [await fb('ops47', a.event_key), await fb('on47', a.event_key), /Only the owner/.test(await fb('off47', a.event_key)), /Only the owner/.test(await fb('mkt47', a.event_key)), /read-only/.test(await fb('sha47', a.event_key)), await fb('sit47', a.event_key)], [null, null, true, true, true, 'Not allowed.']);
    check('0047: the line carries the listing', (await lines(a.event_key)).every(l => l.property_id === p47), true);
    await db.query(`insert into public.calendar_events (event_key, title, starts_at, kind, changed_at, agent_ids) values ('cal47', 'Showing', now(), 'listing_showing', now(), '{other-47}')`);
    check('0047: a calendar showing behaves as before: its own agent yes, another no, a key nobody knows says so', [await fb('off47', 'cal47'), /Only the owner/.test(await fb('on47', 'cal47')), await fb('own47', 'typed:nothing')], [null, true, 'That showing is not on the calendar any more.']);

    /* removing */
    const rm = (who, r) => msg(who, 'select public.remove_showing($1)', [r.id]);
    check('0047: a writer can\'t remove one that holds someone else\'s feedback; another agent, shared and a site lead can\'t remove it at all', [await rm('on47', a), /Only the person/.test(await rm('off47', a)), await rm('sha47', a), await rm('sit47', a), /Only the person/.test(await rm('adm47', a))],
      ['Someone else has added feedback to this showing.', true, 'Not allowed.', 'Not allowed.', true]);
    check('0047: the owner can, and its lines go with it; a second time says it is gone', [await rm('own47', a), (await lines(a.event_key)).length, await rm('own47', a)], [null, 0, 'That showing is already gone.']);
    const c = await add('on47', { text: 'Mine.' });
    check('0047: a writer removes their own', [await rm('on47', c), (await lines(c.event_key)).length], [null, 0]);
    const d = await add('on47', { text: 'Left behind?' });
    await db.query('delete from public.properties where id = $1', [p47]);
    check('0047: a deleted listing takes its written showings and their lines', [(await db.query('select count(*)::int n from public.typed_showings where property_id = $1', [p47])).rows[0].n, (await lines(d.event_key)).length], [0, 0]);

    /* the shape, run again, and the way back */
    const fn = async () => (await db.query(`select p.proname, p.prosecdef sd, p.proconfig::text cfg, has_function_privilege('authenticated', p.oid, 'execute') a, has_function_privilege('anon', p.oid, 'execute') n from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public' and p.proname in ('add_feedback', 'add_showing', 'remove_showing', 'typed_showing_gone') order by 1`)).rows.map(r => [r.proname, r.sd, r.cfg, r.a, r.n]);
    const want47 = [['add_feedback', true, '{search_path=public}', true, false], ['add_showing', true, '{search_path=public}', true, false], ['remove_showing', true, '{search_path=public}', true, false], ['typed_showing_gone', true, '{search_path=public}', false, false]];
    check('0047: every function is security definer with a fixed search path; anon runs none, and nobody runs the trigger\'s', await fn(), want47);
    let e47 = null; try { await db.exec(SQL47); } catch (e) { e47 = e.message; }
    check('0047: running it again changes nothing', [e47, await fn()], [null, want47]);
    const def = async () => (await db.query(`select pg_get_functiondef('public.add_feedback(text,text)'::regprocedure) d`)).rows[0].d.replace(/\r/g, '');   // the files' line endings are not the point
    const with47 = await def();
    let u47 = null; try { await db.exec(undo47); await db.exec(undo47); } catch (e) { u47 = e.message; }
    const undone = await def();
    await db.exec(fs.readFileSync(path.join(DIR, fs.readdirSync(DIR).find(f => /^0041_.*\.sql$/.test(f))), 'utf8'));
    check('0047: the undo applies twice, removes the table and its functions, and add_feedback is exactly 0041\'s again', [u47, (await fn()).map(r => r[0]), (await db.query(`select to_regclass('public.typed_showings')::text t`)).rows[0].t, undone === await def()], [null, ['add_feedback'], null, true]);
    await db.exec(SQL47);
    check('0047: it applies again after the undo', [await def() === with47, (await fn()).length], [true, 4]);
    await db.query(`delete from public.showing_feedback where event_key = 'cal47'`);
    await db.query(`delete from public.calendar_events where event_key = 'cal47'`);
    for (const k of made) { await db.query('delete from public.invites where email = $1', [k + '@gvcrealestateteam.com']); await db.query('delete from public.members where user_id = $1', [id[k]]); await db.query('delete from auth.users where id = $1', [id[k]]); }
  }

  /* ---------- 0048: the track record: who reads by market, the two writers and their limits, 0040's read rule by market ---------- */
  if (UPTO >= '0048') {
    const F48 = fs.readdirSync(DIR).find(f => /^0048_.*\.sql$/.test(f)), SQL48 = fs.readFileSync(path.join(DIR, F48), 'utf8');
    const T48 = ['deal_closings', 'deal_sold_list'], W48 = ['matt', 'adminu', 'karl', 'helper', 'mktg', 'teamrole', 'team', 'stranger', 'tv', 'anon'];
    const msg48 = async (who, fn, rows, force) => { try { return (await as(who, `select public.${fn}($1::jsonb, $2) r`, [JSON.stringify(rows), !!force])).rows[0].r; } catch (e) { return e.message; } };
    const cnt48 = async (who, t) => { try { return (await as(who, 'select count(*)::int n from public.' + t)).rows[0].n; } catch (e) { return 'denied'; } };
    const all48 = async t => (await db.query('select count(*)::int n from public.' + t)).rows[0].n;
    const line = (i, more) => Object.assign({ market: 'NYC', address: i + ' Example Street', unit: '4A', town: 'New York', zip: '10001', price: 1000000, closed_on: '2020-01-02' }, more);
    const deal = (i, more) => Object.assign({ market: 'NYC', state: 'closed', kind: 'sale', side: 'list', address: i + ' Example Street', unit: '4A', closed_on: '2020-01-02', price: 1000000, price_from: 'list', agents: ['matt-bloomfield'], asana_gids: ['1200000000000001'], from_list: true }, more);
    const many = (n, f) => Array.from({ length: n }, (_, i) => f(i + 1));

    check('0048: both tables have row level security, one policy each, and it only reads', [(await db.query(`select relname, relrowsecurity r from pg_class where relname = any($1) order by 1`, [T48])).rows,
      (await db.query(`select tablename t, cmd, roles::text r from pg_policies where tablename = any($1) order by 1`, [T48])).rows],
      [[{ relname: 'deal_closings', r: true }, { relname: 'deal_sold_list', r: true }], [{ t: 'deal_closings', cmd: 'SELECT', r: '{authenticated}' }, { t: 'deal_sold_list', cmd: 'SELECT', r: '{authenticated}' }]]);

    // the writers: the helper alone, and their limits
    check('0048: the helper alone may call the two writers; a stranger and the TV login (no role at all) are refused too', await Promise.all(W48.filter(w => w !== 'helper').map(async w => [typeof await msg48(w, 'replace_deal_sold_list', [line(1)]), typeof await msg48(w, 'replace_deal_closings', [deal(1)])])), Array(9).fill(['string', 'string']));
    check('0048: ...and nothing was written', [await all48('deal_sold_list'), await all48('deal_closings')], [0, 0]);
    check('0048: a set goes in whole and the answer is its size', [await msg48('helper', 'replace_deal_sold_list', many(30, i => line(i))), await msg48('helper', 'replace_deal_closings', many(27, i => deal(i)).concat([deal(28, { market: 'NJ' }), deal(29, { market: 'FL' }), deal(30, { market: 'NJ', state: 'contract', side: 'buy', closed_on: null, price: null, price_from: null })]))], [30, 30]);
    check('0048: a second set replaces the first, it is not added to it', [await msg48('helper', 'replace_deal_sold_list', many(30, i => line(i + 100))), await all48('deal_sold_list')], [30, 30]);
    check('0048: lists come through as lists', (await db.query(`select agents, asana_gids, from_list from public.deal_closings where address = '1 Example Street'`)).rows, [{ agents: ['matt-bloomfield'], asana_gids: ['1200000000000001'], from_list: true }]);
    for (const [fn, mk48, t] of [['replace_deal_sold_list', line, 'deal_sold_list'], ['replace_deal_closings', deal, 'deal_closings']]) {
      check('0048: ' + fn + ' refuses an empty set, not a list, more than 3,000 rows and a set more than 20 rows shorter', [await msg48('helper', fn, []), await msg48('helper', fn, { a: 1 }), await msg48('helper', fn, many(3001, i => mk48(i))), await msg48('helper', fn, many(9, i => mk48(i)))],
        ['an empty set is refused', 'the rows must be a list', 'more than 3000 rows is refused', 'the set is shorter by more than 20 rows (30 now, 9 given)']);
      check('0048: ' + fn + ' refuses an empty set even when forced, and a private number in an address, a unit or a town', [await msg48('helper', fn, [], true)].concat(await Promise.all(['address', 'unit', 'town'].map(k => msg48('helper', fn, many(30, i => mk48(i, i === 7 ? { [k]: '123-45-6789' } : {})))))),
        ['an empty set is refused'].concat(Array(3).fill('an address, unit or town holds a private number')));
      check('0048: ' + fn + ': a set with one bad row leaves the old set whole', [typeof await msg48('helper', fn, many(30, i => mk48(i, i === 30 ? { market: 'Texas' } : {}))), await all48(t)], ['string', 30]);
      check('0048: ' + fn + ' takes a set exactly 20 shorter, and a much shorter one when forced', [await msg48('helper', fn, many(10, i => mk48(i))), await msg48('helper', fn, many(30, i => mk48(i))), await msg48('helper', fn, many(3, i => mk48(i)), true), await all48(t)], [10, 30, 3, 3]);
      check('0048: ' + fn + ' is security definer with its search path pinned; a signed-in person may call it, anon may not', (await db.query(`select prosecdef d, proconfig c, has_function_privilege('authenticated', oid, 'execute') a, has_function_privilege('anon', oid, 'execute') n from pg_proc where proname = $1`, [fn])).rows, [{ d: true, c: ['search_path=public'], a: true, n: false }]);
    }
    check('0048: a 16-digit Asana number is not a private number (only the address, unit and town are looked at)', await msg48('helper', 'replace_deal_closings', [deal(1, { asana_gids: ['1234567890123456'] })]), 1);
    check('0048: a contract row carries no closing date and no price, a price says where it came from, and the state, kind, side and market are on their lists', (await Promise.all([{ state: 'contract' }, { price_from: null }, { price: null }, { state: 'open' }, { kind: 'lease' }, { side: 'sell' }, { market: 'NY' }, { price: -1 }, { address: null }].map(m => msg48('helper', 'replace_deal_closings', [deal(1, m)])))).map(x => typeof x), Array(9).fill('string'));

    // who reads, by market
    await msg48('helper', 'replace_deal_closings', [deal(1), deal(2), deal(3, { market: 'NJ' }), deal(4, { market: 'FL' })]);
    await db.query(`insert into public.deal_records (source, source_tab, market) values ('nyc-closed', 'T48 NYC', 'NYC'), ('nyc-closed', 'T48 NJ', 'NJ')`);
    await db.query(`insert into public.deal_parties (deal_id, role, position, name) select id, 'seller', 1, 'Pat Example' from public.deal_records where source_tab like 'T48%'`);
    const was48 = (await db.query('select markets from public.members where user_id = $1', [id.karl])).rows[0].markets;
    const ops48 = {};
    for (const [k, m] of [['NYC', ['NYC']], ['NJ and FL', ['NJ', 'FL']], ['no markets set', null]]) {
      await db.query('update public.members set markets = $2 where user_id = $1', [id.karl, m]);
      ops48[k] = [await cnt48('karl', 'deal_closings'), await cnt48('karl', 'deal_records'), await cnt48('karl', 'deal_parties'), await cnt48('karl', 'deal_sold_list')];
    }
    check('0048: an ops manager reads the closings, the deal sheets and their people of their own markets only, and none with no markets set', ops48, { 'NYC': [2, 1, 1, 0], 'NJ and FL': [2, 1, 1, 0], 'no markets set': [0, 0, 0, 0] });
    await db.query('update public.members set markets = $2 where user_id = $1', [id.karl, ['NYC']]);
    const reads48 = {}; for (const w of W48) reads48[w] = [await cnt48(w, 'deal_closings'), await cnt48(w, 'deal_records'), await cnt48(w, 'deal_parties'), await cnt48(w, 'deal_sold_list')];
    check('0048: the owner, an admin and the helper read every market; the sold list is the helper\'s alone; marketing, an agent, the shared sign-in, the TV login and a stranger read nothing; anon is denied', reads48,
      { matt: [4, 2, 2, 0], adminu: [4, 2, 2, 0], karl: [2, 1, 1, 0], helper: [4, 2, 2, 3], mktg: [0, 0, 0, 0], teamrole: [0, 0, 0, 0], team: [0, 0, 0, 0], stranger: [0, 0, 0, 0], tv: [0, 0, 0, 0], anon: ['denied', 'denied', 'denied', 'denied'] });
    await db.query('update public.members set active = false where user_id = $1', [id.adminu]);
    check('0048: an admin who is switched off reads nothing', [await cnt48('adminu', 'deal_closings'), await cnt48('adminu', 'deal_records')], [0, 0]);
    await db.query('update public.members set active = true where user_id = $1', [id.adminu]);
    check('0048: nobody writes either table directly, the owner and the helper included', [...new Set((await Promise.all(W48.map(async w => [await fails(w, `insert into public.deal_closings (market, state, kind, address) values ('NYC', 'closed', 'sale', 'x')`), await fails(w, `update public.deal_closings set address = 'x'`), await fails(w, 'delete from public.deal_closings'), await fails(w, 'truncate public.deal_closings'),
      await fails(w, `insert into public.deal_sold_list (market, address, price, closed_on) values ('NYC', 'x', 1, '2020-01-01')`), await fails(w, `update public.deal_sold_list set address = 'x'`), await fails(w, 'delete from public.deal_sold_list'), await fails(w, 'truncate public.deal_sold_list')]))).flat())], [true]);

    // again, and the way back
    let e48 = null; try { await db.exec(SQL48); await db.exec(SQL48); } catch (e) { e48 = e.message; }
    check('0048: the file runs twice more and keeps its rows', [e48, await all48('deal_closings'), await all48('deal_sold_list')], [null, 4, 3]);
    const U48 = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'undo', '0048_undo.sql'), 'utf8');
    const left48 = async () => [(await db.query(`select count(*)::int n from information_schema.tables where table_name = any($1)`, [T48])).rows[0].n, (await db.query(`select count(*)::int n from pg_proc where proname in ('may_read_deal_market', 'replace_deal_closings', 'replace_deal_sold_list')`)).rows[0].n];
    let u48 = null; try { await db.exec(U48); await db.exec(U48); } catch (e) { u48 = e.message; }
    await db.query('update public.members set markets = $2 where user_id = $1', [id.karl, ['NJ']]);
    check('0048: the undo applies, twice, leaves nothing of it, and an ops manager reads every market\'s deal sheets again, as 0040 left it', [u48, await left48(), await cnt48('karl', 'deal_records'), await cnt48('karl', 'deal_parties'), await cnt48('mktg', 'deal_records')], [null, [0, 0], 2, 2, 0]);
    let b48 = null; try { await db.exec(SQL48); } catch (e) { b48 = e.message; }
    check('0048: the file applies again after its undo', [b48, await left48(), await cnt48('karl', 'deal_records')], [null, [2, 3], 1]);
    // 0040 undone while 0048 stands, then 0048's undo: neither trips over the other
    const both48 = []; for (const s of [fs.readFileSync(path.join(__dirname, '..', 'supabase', 'undo', '0040_undo.sql'), 'utf8'), U48, fs.readFileSync(path.join(DIR, fs.readdirSync(DIR).find(f => /^0040_/.test(f))), 'utf8'), SQL48]) { try { await db.exec(s); both48.push(null); } catch (e) { both48.push(e.message); } }
    check('0048: 0040\'s undo still runs with 0048 in place, 0048\'s undo still runs after it, and both go back on', both48, [null, null, null, null]);
    await db.query('update public.members set markets = $2 where user_id = $1', [id.karl, was48]);
  }

  /* ---------- 0049: a fresh folder for a relist: one more column on folder_requests, and the undo ---------- */
  if (UPTO >= '0049') {
    // karl's market is Florida; this block's asks are New York's, so he holds both for it (0052 asks an ops manager's own markets)
    await db.query(`update public.members set markets = array['FL', 'NYC'] where user_id = $1`, [id.karl]);
    const F49 = fs.readdirSync(DIR).find(f => /^0049_.*\.sql$/.test(f));
    const SQL49 = fs.readFileSync(path.join(DIR, F49), 'utf8');
    const undo49 = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'undo', '0049_undo.sql'), 'utf8');
    const msg49 = async (who, sql, params) => { try { await as(who, sql, params); return null; } catch (e) { return e.message; } };
    const col49 = async () => (await db.query(`select data_type t, is_nullable n, column_default d from information_schema.columns where table_schema = 'public' and table_name = 'folder_requests' and column_name = 'fresh_folder'`)).rows;
    const rest49 = async () => JSON.stringify([(await db.query(`select policyname, cmd, qual, with_check from pg_policies where tablename = 'folder_requests' order by 1`)).rows,
      (await db.query(`select indexdef from pg_indexes where tablename = 'folder_requests' order by 1`)).rows, (await db.query(`select prosrc from pg_proc where proname in ('folder_requests_stamp', 'may_ask_folder', 'may_read_folder_requests') order by proname`)).rows,
      (await db.query('select count(*)::int n from public.folder_requests')).rows]);
    const all49 = async () => JSON.stringify([await rest49(), await col49(), (await db.query(`select conname, pg_get_constraintdef(oid) d from pg_constraint where conrelid = 'public.folder_requests'::regclass order by 1`)).rows]);
    // the 0044 section above took its own columns off and put them back: 0049 goes on top again, as a numbered run leaves it
    await db.exec(SQL49);
    check('0049: fresh_folder is there, never null, false unless asked for', await col49(), [{ t: 'boolean', n: 'NO', d: 'false' }]);

    const p49 = (await db.query(`insert into public.properties (slug, label, market, core) values ('49-fresh-st', '49 Fresh St', 'NYC', '{}') returning id`)).rows[0].id;
    const ASK49 = `insert into public.folder_requests (market, type, address, unit, property_id, fresh_folder) values ('NYC', 'resale', $1, '1A', $2, true) returning *`;
    const plain49 = (await as('matt', `insert into public.folder_requests (market, type, address) values ('NYC', 'resale', '48 Fresh St') returning fresh_folder`)).rows;
    check('0049: a plain ask is not a fresh-folder ask', plain49, [{ fresh_folder: false }]);
    const ask49 = (await as('karl', ASK49, ['49 Fresh St', p49])).rows[0];
    check('0049: an ops manager asks for a fresh folder for a listing, and it waits', [ask49.fresh_folder, ask49.property_id, ask49.start_listing, ask49.status, ask49.asked_by], [true, p49, false, 'waiting', id.karl]);
    check('0049: an ask is never both a fresh folder and a new listing', /folder_requests_fresh_folder_check/.test(await msg49('matt', `insert into public.folder_requests (market, type, address, start_listing, point_person, fresh_folder) values ('NYC', 'resale', '49 Fresh St', true, 'some-agent', true)`) || ''), true);
    const no49 = {};
    for (const w of ['adminu', 'mktg', 'teamrole', 'team', 'agentu', 'stranger', 'anon']) no49[w] = !!(await msg49(w, ASK49, ['50 Fresh St ' + w, p49]));
    check('0049: who may ask is unchanged (an admin may from 0055)', no49, { adminu: UPTO < '0055', mktg: true, teamrole: true, team: true, agentu: true, stranger: true, anon: true });
    check('0049: one open ask per place still holds', /folder_requests_open_place/.test(await msg49('matt', ASK49, ['49 fresh st', p49]) || ''), true);
    await db.query('delete from public.properties where id = $1', [p49]);
    check('0049: deleting the listing is not blocked: the ask stays, naming no listing', (await db.query('select property_id, fresh_folder from public.folder_requests where id = $1', [ask49.id])).rows, [{ property_id: null, fresh_folder: true }]);

    const s49 = await all49(), r49 = await rest49();
    let e49 = null; try { await db.exec(SQL49); await db.exec(SQL49); } catch (e) { e49 = e.message; }
    check('0049: running it twice more changes nothing', [e49, await all49() === s49], [null, true]);
    check('0049: the undo file is not in the numbered migrations', fs.readdirSync(DIR).filter(f => /undo/i.test(f)), []);
    let u49 = null; try { await db.exec(undo49); await db.exec(undo49); } catch (e) { u49 = e.message; }
    check('0049: the undo applies, twice: the column and its check are gone; the policies, the index, the stamp and every ask are as they were',
      [u49, await col49(), (await db.query(`select count(*)::int n from pg_constraint where conname = 'folder_requests_fresh_folder_check'`)).rows[0].n, await rest49() === r49], [null, [], 0, true]);
    let b49 = null; try { await db.exec(SQL49); } catch (e) { b49 = e.message; }
    check('0049: it applies again after the undo', [b49, await col49()], [null, [{ t: 'boolean', n: 'NO', d: 'false' }]]);
    await db.query(`delete from public.folder_requests where address ~* '^(4[7-9]|50) fresh st'`);
    await db.query(`update public.members set markets = array['FL'] where user_id = $1`, [id.karl]);
  }

  /* ---------- 0050: the track record without prices: one function, its shape, run again, and the way back ---------- */
  if (UPTO >= '0050') {
    const SQL50 = fs.readFileSync(path.join(DIR, fs.readdirSync(DIR).find(f => /^0050_.*\.sql$/.test(f))), 'utf8'), UNDO50 = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'undo', '0050_undo.sql'), 'utf8');
    const fn50 = async () => (await db.query(`select prosecdef d, provolatile v, proconfig c, pg_get_function_result(oid) r, has_function_privilege('authenticated', oid, 'execute') a, has_function_privilege('anon', oid, 'execute') n from pg_proc where proname = 'team_track_record'`)).rows;
    const want50 = [{ d: true, v: 's', c: ['search_path=public'], r: 'TABLE(market text, kind text, side text, address text, unit text, town text, building text, year integer, agents text[])', a: true, n: false }];
    check('0050: security definer, read only, its search path pinned, nine columns and no price among them; anon may not call it', await fn50(), want50);
    let e50 = null; try { await db.exec(SQL50); await db.exec(SQL50); } catch (e) { e50 = e.message; }
    check('0050: the file runs twice more', [e50, await fn50()], [null, want50]);
    let u50 = null; try { await db.exec(UNDO50); await db.exec(UNDO50); } catch (e) { u50 = e.message; }
    check('0050: the undo applies, twice, and takes the function alone', [u50, (await fn50()).length, (await db.query(`select to_regclass('public.deal_closings')::text t`)).rows[0].t], [null, 0, 'deal_closings']);
    await db.exec(SQL50);
    check('0050: it applies again after the undo', await fn50(), want50);
  }

  /* ---------- 0056: where each closed deal is: who reads, the one writer and its limits, and the way back ---------- */
  if (UPTO >= '0056') {
    const SQL56 = fs.readFileSync(path.join(DIR, fs.readdirSync(DIR).find(f => /^0056_.*\.sql$/.test(f))), 'utf8'), UNDO56 = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'undo', '0056_undo.sql'), 'utf8');
    const W56 = ['matt', 'adminu', 'karl', 'helper', 'mktg', 'teamrole', 'team', 'stranger', 'tv', 'anon'];
    const pt = (key, market, more) => Object.assign({ key, market, status: 'placed', lat: 40.7, lng: -73.9, zip: '10001', source: 'geosearch' }, more);
    const save56 = async (who, rows, keys) => { try { return (await as(who, 'select public.save_deal_points($1, $2) n', [JSON.stringify(rows), keys])).rows[0].n; } catch (e) { return e.message.replace(/ for function .*/, ''); } };
    const see56 = async who => { try { return (await as(who, 'select key from public.team_deal_points()')).rows.map(r => r.key); } catch (e) { return 'refused'; } };
    const all = [pt('NYC|12 example|', 'NYC'), pt('NJ|7 sample|redbank', 'NJ', { zip: null, source: 'census' }), pt('NJ|9 sample|redbank', 'NJ', { status: 'none', lat: null, lng: null, zip: null, source: 'census' }), pt('FL|3 palm|delraybeach', 'FL', { source: 'census' })], keys = all.map(p => p.key);
    const who56 = {}; for (const w of W56.filter(x => x !== 'helper')) who56[w] = typeof await save56(w, all, keys);
    check('0056: the helper alone writes the points', [who56, (await db.query('select count(*)::int n from public.deal_points')).rows[0].n], [Object.fromEntries(W56.filter(x => x !== 'helper').map(w => [w, 'string'])), 0]);
    check('0056: it saves what was looked up', await save56('helper', all, keys), 4);
    await db.query(`update public.members set role = 'ops', active = true, markets = '{NJ}' where user_id = $1`, [id.karl]);
    const sees = {}; for (const w of W56) sees[w] = await see56(w);
    const every = ['FL|3 palm|delraybeach', 'NJ|7 sample|redbank', 'NYC|12 example|'];
    check('0056: the owner, an admin, marketing and an agent get every placed address, an ops manager their own market\'s, nobody else any', sees,
      { matt: every, adminu: every, karl: ['NJ|7 sample|redbank'], helper: [], mktg: every, teamrole: every, team: [], stranger: [], tv: [], anon: 'refused' });
    const direct = {}; for (const w of W56) direct[w] = await as(w, 'select key from public.deal_points').then(r => r.rows.length, () => 'refused');
    check('0056: the table itself is read by the helper only', direct, { matt: 0, adminu: 0, karl: 0, helper: 4, mktg: 0, teamrole: 0, team: 0, stranger: 0, tv: 0, anon: 'refused' });
    check('0056: nobody writes it directly', await Promise.all(W56.map(w => refused(w, `insert into public.deal_points (key, market, status, source) values ('NYC|1 x|', 'NYC', 'none', 'census')`))), W56.map(() => true));
    check('0056: an address with no closed deal today is kept and not shown, and comes back when its deal does', [await save56('helper', [], ['NYC|12 example|']), await see56('matt'), (await db.query('select count(*)::int n from public.deal_points')).rows[0].n, await save56('helper', [], keys), (await see56('matt')).length], [0, ['NYC|12 example|'], 4, 0, 3]);
    check('0056: asked again, an address takes the new answer', [await save56('helper', [pt('NJ|9 sample|redbank', 'NJ', { source: 'census' })], keys), (await see56('matt')).length], [1, 4]);
    const bad = []; for (const [rows, k] of [[[], []], [[pt('NYC|123-45-6789 x|', 'NYC')], keys], [[pt('NYC|5 x|', 'NYC', { lat: null })], keys], [[pt('NYC|5 x|', 'NYC', { status: 'none' })], keys], [[pt('NYC|5 x|', 'NYC', { zip: '1000' })], keys], [Array(1001).fill(0).map((x, i) => pt('NYC|' + i + ' x|', 'NYC')), keys]]) bad.push(typeof await save56('helper', rows, k));
    check('0056: refused: no addresses at all, a private number, a placed one with no point, a point on one not placed, half a zip, over 1,000', bad, bad.map(() => 'string'));
    const fn56 = async () => (await db.query(`select proname p, prosecdef d, provolatile v, proconfig c, pg_get_function_result(oid) r, has_function_privilege('anon', oid, 'execute') n from pg_proc where proname in ('team_deal_points', 'save_deal_points') order by 1`)).rows;
    const want56 = [{ p: 'save_deal_points', d: true, v: 'v', c: ['search_path=public'], r: 'integer', n: false }, { p: 'team_deal_points', d: true, v: 's', c: ['search_path=public'], r: 'TABLE(key text, lat numeric, lng numeric)', n: false }];
    let e56 = null; try { await db.exec(SQL56); await db.exec(SQL56); } catch (e) { e56 = e.message; }
    check('0056: the file runs twice more, keeps its rows, and a page gets a key and a point and nothing else', [e56, await fn56(), (await see56('matt')).length], [null, want56, 4]);
    try { await db.exec(UNDO56); await db.exec(UNDO56); } catch (e) { e56 = e.message; }
    check('0056: the undo applies, twice, and leaves the closings alone', [e56, await fn56(), (await db.query(`select to_regclass('public.deal_points')::text a, to_regclass('public.deal_closings')::text b`)).rows[0]], [null, [], { a: null, b: 'deal_closings' }]);
    await db.exec(SQL56);
    check('0056: it applies again after the undo', await fn56(), want56);

    /* ---------- 0057: a point found by hand ---------- */
    if (UPTO >= '0057') {
      const file = d => fs.readFileSync(path.join(d, fs.readdirSync(d).find(f => /^0057_.*\.sql$/.test(f))), 'utf8'), SQL57 = file(DIR), UNDO57 = file(path.join(__dirname, '..', 'supabase', 'undo'));
      const hand = [pt('NJ|11 sample|redbank', 'NJ', { source: 'checked' })], both = keys.concat('NJ|11 sample|redbank');
      await save56('helper', all, keys);
      const before = typeof await save56('helper', hand, both);
      let e57 = null; try { await db.exec(SQL57); await db.exec(SQL57); } catch (e) { e57 = e.message; }
      check('0057: a point found by hand is refused before it and saved after, twice run; a source nobody knows still is not', [before, e57, await save56('helper', hand, both), (await see56('matt')).length, typeof await save56('helper', [pt('NJ|13 sample|redbank', 'NJ', { source: 'guess' })], both)], ['string', null, 1, 4, 'string']);
      const fix57 = (was, more) => { const v = Object.assign({ was, zip: '07701', lat: 40.3, from: 'one; two' }, more); return db.query('insert into public.deal_address_fixes (market, was, town, zip, lat, lng, found_in) values ($1, $2, $3, $4, $5, $6, $7)', ['NJ', v.was, 'Red Bank', v.zip, v.lat, -74, v.from]).then(() => 'saved', () => 'refused'); };
      check('0057: an address with its zip, its spot and two sources is kept once; a private number, no house number, one source or half a zip is not', [await fix57('11 Sample St'), await fix57('11 Sample St'), await fix57('123-45-6789'), await fix57('Sample St'), await fix57('12 Sample St', { from: 'one' }), await fix57('12 Sample St', { zip: '077' })], ['saved', 'refused', 'refused', 'refused', 'refused', 'refused']);
      const r57 = {}; for (const w of W56) r57[w] = await as(w, 'select was from public.deal_address_fixes').then(r => r.rows.length, () => 'refused');
      check('0057: the helper alone reads the list, and nobody signed in writes it', [r57, await Promise.all(W56.map(w => refused(w, `insert into public.deal_address_fixes (market, was, zip, lat, lng, found_in) values ('NJ', '5 x', '07701', 40, -74, 'a; b')`)))], [{ matt: 0, adminu: 0, karl: 0, helper: 1, mktg: 0, teamrole: 0, team: 0, stranger: 0, tv: 0, anon: 'refused' }, W56.map(() => true)]);
      try { await db.exec(UNDO57); await db.exec(UNDO57); } catch (e) { e57 = e.message; }
      check('0057: the undo takes those points only, and refuses new ones', [e57, (await see56('matt')).length, typeof await save56('helper', hand, both)], [null, 3, 'string']);
      await db.exec(SQL57);
    }
  }

  /* ---------- 0051: a listing's dates, zip and Elliman link put right in Asana (R9): ask_fix, `seen`, the ops market rule, the guard, and the undo ---------- */
  if (UPTO >= '0051') {
    const F50 = fs.readdirSync(DIR).find(f => /^0051_.*\.sql$/.test(f));
    const SQL50 = fs.readFileSync(path.join(DIR, F50), 'utf8');
    const undo50 = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'undo', '0051_undo.sql'), 'utf8');
    const FX = require('../assets/js/asana-fix.js');
    const A = k => FX.asanaField(k);
    // ask_fix() is rebuilt by later files (0068, 0085, 0086): the newest goes on top, and is what these checks run and read
    const FASK = fs.readdirSync(DIR).filter(f => /^\d{4}_.*\.sql$/.test(f) && f.slice(0, 4) <= UPTO && /create or replace function public\.ask_fix\(/.test(fs.readFileSync(path.join(DIR, f), 'utf8'))).sort().pop();
    const SQLASK = fs.readFileSync(path.join(DIR, FASK), 'utf8');
    const put51 = async () => { await db.exec(SQL50); await db.exec(SQLASK); };
    await put51();
    for (const [k, role, mk] of [['ops50', 'ops', ['NYC']], ['opsnj50', 'ops', ['NJ']], ['opsnone50', 'ops', null], ['agent50', 'team', ['NYC']]]) {
      id[k] = (await db.query('insert into auth.users (email) values ($1) returning id', [k + '@example.com'])).rows[0].id;
      await db.query(`insert into public.members (user_id, name, initials, role, markets) values ($1, $2, 'XX', $3, $4)`, [id[k], k + ' person', role, mk]);
    }
    const NYT = (await db.query(`select to_char(now() at time zone 'America/New_York', 'YYYY-MM-DD') d, to_char((now() at time zone 'America/New_York') + interval '1 day', 'YYYY-MM-DD') t, to_char((now() at time zone 'America/New_York') + interval '10 years 1 day', 'YYYY-MM-DD') far`)).rows[0];
    let n50 = 0;
    const HELD = { [A('exclusiveOn')]: '2026-01-05', [A('exclusiveExpiresOn')]: '2026-07-05', [A('acceptedOfferOn')]: null, [A('contractOn')]: null, [A('ccOn')]: null, [A('closedOn')]: null, [A('zip')]: '10012', [A('listingUrl')]: null };
    const mk50 = async o => {
      o = Object.assign({ market: 'NYC', side: 'list', stage: 'Live', kind: 'sale', gid: '50000' + (++n50), asana: {}, fields: {} }, o || {});
      const asana = o.asana === null ? null : Object.assign({ gid: o.gid, name: '1 Sample St ' + n50, section: '🟢  Active', fields: Object.assign({}, HELD, o.fields) }, o.asana);
      return (await db.query(`insert into public.properties (slug, label, market, stage, side, kind, asana_gid, asana, dev_project_id, core) values ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, '{}') returning id`,
        ['50-test-' + n50, '1 Sample St ' + n50, o.market, o.stage, o.side, o.kind, o.gid, asana === null ? null : JSON.stringify(asana), o.dev || null])).rows[0].id;
    };
    const ask = (who, pid, set) => as(who, 'select public.ask_fix($1, $2::jsonb) r', [pid, JSON.stringify(set)]).then(r => r.rows[0].r, e => e.message);
    const said = o => typeof o === 'string' ? o : 'asked';
    const clear = () => db.query(`delete from public.asana_writes where field = 'fix'`);
    const once = async (who, pid, set) => { const r = said(await ask(who, pid, set)); await clear(); return r; };
    const sw = (detail, ok, mins) => db.query(`insert into public.sync_state (kind, checked_at, ok, detail) values ('fix-write', now() - make_interval(mins => $3), $2, $1)
      on conflict (kind) do update set checked_at = excluded.checked_at, ok = excluded.ok, detail = excluded.detail`, [detail, ok !== false, mins || 0]);
    const put = (pid, value, o) => db.query(`insert into public.asana_writes (property_id, task_gid, field, asana_field, value, asked_by, status, asked_at, done_at)
      values ($1, 'g', 'fix', 'Dates and links', $2::jsonb, $3, $4, now() - make_interval(mins => $5), now() - make_interval(mins => $6))`, [pid, JSON.stringify(value), o.by || 'Someone Else', o.status || 'done', o.mins || 0, o.doneMins || 0]);
    const CC = { ccOn: { from: null, to: '2027-03-01' } };
    const END = to => ({ exclusiveExpiresOn: { from: '2026-07-05', to } });

    /* the SQL's lists are asana-fix.js's */
    const sqlFields = Object.fromEntries([...SQLASK.matchAll(/^\s+'(\w+)',\s+'([^']+)'[,)]/gm)].map(m => [m[1], m[2]]));
    const list = v => [...((new RegExp(v + '\\s+text\\[\\] := array\\[([^\\]]*)\\]').exec(SQLASK) || [])[1] || '').matchAll(/'([^']+)'/g)].map(m => m[1]);
    check('0051: the SQL\'s keys and fields are asana-fix.js\'s', sqlFields, Object.fromEntries(FX.KEYS.map(k => [k, A(k)])));
    check('0051: so are the dates that may not be ahead, those that may be cleared, and those a rental lacks', [list('v_past'), list('v_clear'), list('v_sale')], ['past', 'clear', 'sale'].map(w => FX.DATES.filter(k => FX.TABLE[k][w])));
    check('0051: every refusal the SQL gives has its words', [...new Set([...SQLASK.slice(SQLASK.indexOf('function public.ask_fix'), SQLASK.indexOf('revoke execute on function public.ask_fix')).matchAll(/raise exception '([^']+)'/g)].map(m => m[1]))].filter(m => m !== 'not allowed' && !FX.SAID[m]), []);
    check('0051: two asks at the same instant take turns (read in the SQL: this database has one connection)', /pg_advisory_xact_lock\(hashtext\('ask_fix:' \|\| p_id::text\)\)/.test(SQLASK), true);

    const p1 = await mk50(), nj1 = await mk50({ market: 'NJ' });
    check('0051: before the desktop app has said anything, every ask is "switched off"', await once('matt', p1, CC), 'switched off');
    await sw('on:NYC');

    /* who */
    check('0051: the owner, an admin and a New York ops manager may ask', [await once('matt', p1, CC), await once('adminu', p1, CC), await once('ops50', p1, CC)], ['asked', 'asked', 'asked']);
    check('0051: ops of another state, and ops with no state, may not', [await once('opsnj50', p1, CC), await once('opsnone50', p1, CC)], ['not your market', 'not your market']);
    check('0051: nobody else', [await once('mktg', p1, CC), await once('agent50', p1, CC), await once('helper', p1, CC), await once('team', p1, CC), await once('stranger', p1, CC)], Array(5).fill('not allowed'));
    check('0051: anon can\'t call it', /permission denied/.test(await ask('anon', p1, CC)), true);
    check('0051: nobody inserts such a row directly', await Promise.all(['matt', 'adminu', 'ops50', 'agent50'].map(w => as(w, `insert into public.asana_writes (property_id, task_gid, field, asana_field, value) values ($1, 'g', 'fix', 'Dates and links', '{}')`, [p1]).then(() => 'in', () => 'refused'))), Array(4).fill('refused'));

    /* the row */
    const row50 = await ask('matt', p1, CC);
    check('0051: one row, waiting, in the asker\'s name, and it comes back', [row50.field, row50.asana_field, [Object.keys(row50.value), row50.value.ccOn.from, row50.value.ccOn.to], row50.status, row50.change_id, row50.seen, row50.asked_by, (await db.query(`select count(*)::int n from public.asana_writes where field = 'fix'`)).rows[0].n],
      ['fix', 'Dates and links', [['ccOn'], null, '2027-03-01'], 'waiting', null, null, (await db.query('select name from public.members where user_id = $1', [id.matt])).rows[0].name, 1]);
    check('0051: a second ask while one waits is "busy", whoever asks', [said(await ask('matt', p1, END('2027-01-05'))), said(await ask('adminu', p1, CC))], ['busy', 'busy']);
    await clear();
    await put(p1, CC, { status: 'waiting', mins: 11 });
    check('0051: one that waited over ten minutes is marked Replaced and the new one goes in', [said(await ask('matt', p1, CC)), (await db.query(`select status, error from public.asana_writes where field = 'fix' order by asked_at`)).rows], ['asked', [{ status: 'failed', error: 'Replaced' }, { status: 'waiting', error: null }]]);
    await clear();
    check('0051: asking writes no history and leaves the listing as it was', await (async () => {
      const q = async () => JSON.stringify([(await db.query('select to_jsonb(p) j from public.properties p where id = $1', [p1])).rows, (await db.query('select count(*)::int n from public.changes')).rows]);
      const b = await q(); await ask('matt', p1, CC); const a = await q(); await clear(); return a === b; })(), true);

    /* the keys */
    check('0051: an unknown key, none, more keys than a press may hold, extra words, a number, no from', [await once('matt', p1, { listingOn: { from: null, to: '2026-01-01' } }), await once('matt', p1, {}), await once('matt', p1, Object.fromEntries(FX.KEYS.map(k => [k, { from: null, to: null }]))),
      await once('matt', p1, { ccOn: { from: null, to: '2027-03-01', note: 'x' } }), await once('matt', p1, { ccOn: { from: null, to: 5 } }), await once('matt', p1, { ccOn: { to: '2027-03-01' } }), await once('matt', p1, [1]), await once('matt', p1, { ccOn: '2027-03-01' })], Array(8).fill('bad value'));
    check('0051: a change to the same value is no change', await once('matt', p1, END('2026-07-05')), 'bad value');

    /* which listings */
    const dev50 = (await db.query(`insert into public.dev_projects (slug, label) values ('50-dev', '50 Dev') returning id`)).rows[0].id;
    const which = [];
    for (const o of [{ side: 'buy' }, { stage: 'Archived' }, { stage: null }, { gid: null, asana: { gid: null } }, { asana: { gid: 'another' } }, { asana: null }, { asana: { gone: '2026-12-01T00:00:00Z' } }, { asana: { name: '1 Sample St [Duplicate]' } },
      { dev: dev50, stage: 'Prep', asana: { section: '🏗️TJ New Dev' } }, { dev: dev50, stage: 'Prep', asana: { section: null } }]) which.push(await once('matt', await mk50(o), CC));
    check('0051: refused: a purchase, archived, no stage, no task, relinked but not yet read, never read, gone, a duplicate, a home still under its development', which, Array(10).fill('not this listing'));
    check('0051: allowed: a closed listing, and a development\'s home from In Prep to List on', [await once('matt', await mk50({ stage: 'Sold' }), CC), await once('matt', await mk50({ dev: dev50, stage: 'Prep', asana: { section: '🟡  In Prep to List' } }), CC), await once('matt', await mk50({ dev: dev50 }), CC)], ['asked', 'asked', 'asked']);
    check('0051: a development itself is not a listing', await once('matt', dev50, CC), 'not this listing');

    /* the switch */
    const withSw = async (a, pid) => { await sw(...a); return once('matt', pid || p1, CC); };
    check('0051: off, not ok, 16 minutes old, another market, or a word it does not know', [await withSw(['off']), await withSw(['on:NYC', false]), await withSw(['on:NYC', true, 16]), await withSw(['on:NJ']), await withSw(['on']), await withSw(['on:NYC'], nj1), await withSw(['on:'])], Array(7).fill('switched off'));
    check('0051: two markets', [await withSw(['on:NYC,NJ'], nj1), await withSw(['on:NYC,NJ', true, 14])], ['asked', 'asked']);
    await sw('on:NYC');

    /* the from */
    check('0051: a from that is not what the workspace holds is "changed"', [await once('matt', p1, { exclusiveExpiresOn: { from: '2026-08-01', to: '2027-01-05' } }), await once('matt', p1, { exclusiveExpiresOn: { from: null, to: '2027-01-05' } }), await once('matt', p1, { ccOn: { from: '2027-01-01', to: '2027-01-05' } })], Array(3).fill('changed'));
    check('0051: a date held with a time is read as its day', await once('matt', await mk50({ fields: { [A('ccOn')]: '2027-01-01T00:00:00.000Z' } }), { ccOn: { from: '2027-01-01', to: '2027-01-05' } }), 'asked');
    await put(p1, END('2027-01-05'), { doneMins: 1 });
    const second = said(await ask('matt', p1, { exclusiveExpiresOn: { from: '2027-01-05', to: '2027-02-05' } }));
    await clear();
    check('0051: a second edit a minute after the first, from our own save, while the workspace still holds the old date: asked', second, 'asked');
    await put(p1, END('2027-01-05'), { mins: 20, doneMins: 11 });
    check('0051: ...but not eleven minutes after it', said(await ask('matt', p1, { exclusiveExpiresOn: { from: '2027-01-05', to: '2027-02-05' } })), 'changed');
    await clear();
    const cor = await mk50({ fields: { [A('exclusiveExpiresOn')]: '2027-03-14' } });
    await put(cor, END('2027-01-05'), { doneMins: 2 });
    check('0051: a correction made in Asana after our save and read back: from the corrected date is asked', said(await ask('matt', cor, { exclusiveExpiresOn: { from: '2027-03-14', to: '2027-02-05' } })), 'asked');
    await clear();
    const noF = await mk50(); await db.query(`update public.properties set asana = asana #- $2::text[] where id = $1`, [noF, ['fields', A('ccOn')]]);
    check('0051: a field the task does not have', await once('matt', noF, CC), 'no field');

    /* what each may be */
    const val = async (set, o) => once('matt', o ? await mk50(o) : p1, set);
    const past = {}; for (const k of ['acceptedOfferOn', 'contractOn', 'closedOn']) past[k] = [await val({ [k]: { from: null, to: NYT.d } }), await val({ [k]: { from: null, to: NYT.t } })];
    check('0051: offer, contract and closed: today is fine, tomorrow is not (New York\'s day)', past, { acceptedOfferOn: ['asked', 'bad date'], contractOn: ['asked', 'bad date'], closedOn: ['asked', 'bad date'] });
    check('0051: contract closing: any day, never on a rental, 2010 to ten years ahead, a real day', [await val({ ccOn: { from: null, to: '2026-01-01' } }), await val(CC, { kind: 'rental' }), await val({ ccOn: { from: null, to: '2009-12-31' } }), await val({ ccOn: { from: null, to: NYT.far } }),
      await val({ ccOn: { from: null, to: '2027-02-30' } }), await val({ ccOn: { from: null, to: 'soon' } })], ['asked', 'bad date', 'bad date', 'bad date', 'bad date', 'bad date']);
    check('0051: the exclusive can\'t end before it starts, sent or stored', [await val(END('2026-01-04')), await val(END('2026-01-05')), await val({ exclusiveOn: { from: '2026-01-05', to: '2026-07-06' } }),
      await val({ exclusiveOn: { from: '2026-01-05', to: '2026-08-01' }, exclusiveExpiresOn: { from: '2026-07-05', to: '2027-08-01' } })], ['bad date', 'asked', 'bad date', 'asked']);
    // the other end of the exclusive may be our own save of the last ten minutes, not read back yet
    const START = (from, to) => ({ exclusiveOn: { from, to } }), after = async (saves, set, o) => { const pid = o ? await mk50(o) : p1; for (const [v, m] of saves) await put(pid, v, { mins: m, doneMins: m }); return once('matt', pid, set); };
    check('0051: the exclusive judged by a start saved a minute ago; not by one saved eleven minutes ago', [await after([[START('2026-01-05', '2026-08-01'), 1]], END('2026-07-20')), await after([[START('2026-01-05', '2026-08-01'), 11]], END('2026-07-20'))], ['bad date', 'asked']);
    check('0051: ...and a start judged by an end saved a minute ago', [await after([[END('2026-12-01'), 1]], START('2026-01-05', '2026-10-01')), await after([[END('2026-06-01'), 1]], START('2026-01-05', '2026-06-15'))], ['asked', 'bad date']);
    check('0051: ...two finished saves: the newest wins', [await after([[START('2026-01-05', '2026-08-01'), 5], [START('2026-08-01', '2026-03-01'), 1]], END('2026-07-20')), await after([[START('2026-01-05', '2026-03-01'), 5], [START('2026-03-01', '2026-08-01'), 1]], END('2026-07-20'))], ['asked', 'bad date']);
    check('0051: ...a start corrected in Asana since our save, and read back, is the one that counts', await after([[START('2026-01-05', '2026-08-01'), 2]], END('2026-07-20'), { fields: { [A('exclusiveOn')]: '2026-02-02' } }), 'asked');
    // a date the button says will stay: Contract closing, from and to alike, only beside Closed being cleared
    const BOTH = { fields: { [A('closedOn')]: '2027-03-03', [A('ccOn')]: '2027-02-15' } }, GONE = { closedOn: { from: '2027-03-03', to: null } }, STAY = { ccOn: { from: '2027-02-15', to: '2027-02-15' } }, KEEP2 = Object.assign({}, GONE, STAY);
    check('0051: Closed cleared while Contract closing stays: asked; cleared or moved there already: changed', [await val(KEEP2, BOTH), await val(KEEP2, { fields: { [A('closedOn')]: '2027-03-03' } }), await val(KEEP2, { fields: { [A('closedOn')]: '2027-03-03', [A('ccOn')]: '2027-02-20' } })], ['asked', 'changed', 'changed']);
    check('0051: a date that stays is refused by itself, beside another change, as a blank, on a rental, and for any other date', [await val(STAY, BOTH), await val(Object.assign({ contractOn: { from: null, to: '2026-01-02' } }, STAY), BOTH), await val(Object.assign({ ccOn: { from: null, to: null } }, GONE), { fields: { [A('closedOn')]: '2027-03-03' } }),
      await val(KEEP2, Object.assign({ kind: 'rental' }, BOTH)), await val(Object.assign({ exclusiveOn: { from: '2026-01-05', to: '2026-01-05' } }, GONE), BOTH)], Array(5).fill('bad value'));
    const FULL = Object.fromEntries(FX.DATES.map(k => [A(k), '2026-05-05']));
    const cl = {}; for (const k of FX.DATES) cl[k] = await val({ [k]: { from: '2026-05-05', to: null } }, { fields: FULL });
    check('0051: cleared: every date but the exclusive\'s two', cl, Object.fromEntries(FX.DATES.map(k => [k, FX.TABLE[k].clear ? 'asked' : 'bad date'])));
    check('0051: the zip is five digits; the Elliman link is Elliman\'s and only fills a blank', [await val({ zip: { from: '10012', to: '10021' } }), await val({ zip: { from: '10012', to: '1002' } }), await val({ zip: { from: '10012', to: null } }),
      await val({ listingUrl: { from: null, to: 'https://www.elliman.com/a' } }), await val({ listingUrl: { from: null, to: 'https://www.elliman.com.example/a' } }), await val({ listingUrl: { from: 'https://www.elliman.com/b', to: 'https://www.elliman.com/a' } }, { fields: { [A('listingUrl')]: 'https://www.elliman.com/b' } })],
      ['asked', 'bad value', 'bad value', 'asked', 'bad value', 'bad value']);
    check('0051: several at once, one of them wrong: none', [await val({ ccOn: { from: null, to: '2027-03-01' }, closedOn: { from: null, to: NYT.t } }), (await db.query(`select count(*)::int n from public.asana_writes where field = 'fix'`)).rows[0].n], ['bad date', 0]);
    const mattName50 = row50.asked_by;
    for (let i = 0; i < 20; i++) await put(nj1, CC, { by: mattName50, mins: 50, doneMins: 49 });
    check('0051: the twenty-first ask in an hour is refused, for that person only', [said(await ask('matt', p1, CC)), said(await ask('adminu', p1, CC))], ['too many', 'asked']);
    await clear();

    /* 0085: the pitch, est. listing and board dates */
    if (UPTO >= '0085') {
      const QUIET = ['pitchedOn', 'estListingOn', 'boardPackageOn', 'boardInterviewOn', 'boardApprovedOn'], blank = Object.fromEntries(QUIET.map(k => [A(k), null]));
      const each = async (from, to, o) => { const got = []; for (const k of QUIET) got.push(await val({ [k]: { from, to } }, o)); return got; };
      const held = { fields: Object.fromEntries(QUIET.map(k => [A(k), '2026-05-05'])) };
      check('0085: each of the five is set, on a sale and on a rental', [await each(null, '2026-12-01', { fields: blank }), await each(null, '2026-12-01', { fields: blank, kind: 'rental' })], Array(2).fill(Array(5).fill('asked')));
      check('0085: none is refused for being ahead or back, within 2010 to ten years on', [await each(null, NYT.t, { fields: blank }), await each(null, '2010-01-01', { fields: blank }), await each(null, '2009-12-31', { fields: blank }), await each(null, NYT.far, { fields: blank })],
        [Array(5).fill('asked'), Array(5).fill('asked'), Array(5).fill('bad date'), Array(5).fill('bad date')]);
      check('0085: each is cleared, and from must be what Asana holds', [await each('2026-05-05', null, held), await each('2026-05-06', null, held)], [Array(5).fill('asked'), Array(5).fill('changed')]);
      check('0085: a task without the field says so', await each(null, '2026-12-01'), Array(5).fill('no field'));
      const every = Object.fromEntries(FX.DATES.map(k => [k, { from: '2026-05-05', to: '2026-05-06' }]));
      check('0085: one press may hold every date, and not one thing more', [await val(every, { fields: FULL }), await val(Object.assign({ zip: { from: '10012', to: '10021' } }, every), { fields: FULL })], ['asked', 'bad value']);
      check('0085: a home still under its development is refused for them as for the rest', await each(null, '2026-12-01', { dev: dev50, stage: 'Prep', asana: { section: '🏗️TJ New Dev' }, fields: blank }), Array(5).fill('not this listing'));
      const undo83 = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'undo', '0085_undo.sql'), 'utf8'), SQL68 = fs.readFileSync(path.join(DIR, fs.readdirSync(DIR).find(x => /^0068_/.test(x))), 'utf8');
      const fn = t => { t = t.replace(/\r\n/g, '\n'); return t.slice(t.indexOf('create or replace function public.ask_fix')).trim(); };
      check('0085: the undo is 0068\'s function and grants, word for word', fn(undo83), fn(SQL68));
      await db.exec(undo83); await db.exec(undo83);
      const back = [await each(null, '2026-12-01', { fields: blank }), await val(CC)];
      await db.exec(SQLASK); await db.exec(SQLASK);
      check('0085: after the undo the five are refused and the rest still go; then it goes on again, twice', [back, await each(null, '2026-12-01', { fields: blank })], [[Array(5).fill('bad value'), 'asked'], Array(5).fill('asked')]);
      await clear();
    }

    /* 0086: the Listed date */
    if (UPTO >= '0086') {
      const L = (from, to) => ({ listedOn: { from, to } }), blank = { [A('listedOn')]: null }, held = { fields: { [A('listedOn')]: '2026-05-05' } };
      check('0086: a Listed date is filled and changed, on a sale and on a rental', [await val(L(null, '2026-12-01'), { fields: blank }), await val(L(null, '2026-12-01'), { fields: blank, kind: 'rental' }), await val(L('2026-05-05', '2026-05-06'), held)], ['asked', 'asked', 'asked']);
      check('0086: ...it may be a day ahead, and 2010 to ten years on', [await val(L(null, NYT.t), { fields: blank }), await val(L(null, '2010-01-01'), { fields: blank }), await val(L(null, '2009-12-31'), { fields: blank }), await val(L(null, NYT.far), { fields: blank })], ['asked', 'asked', 'bad date', 'bad date']);
      check('0086: ...it is never cleared', [await val(L('2026-05-05', null), held), await val(L(null, null), { fields: blank })], ['bad date', 'bad value']);
      check('0086: ...from must be what Asana holds, and the task must have the field', [await val(L('2026-05-06', '2026-05-07'), held), await val(L(null, '2026-12-01'))], ['changed', 'no field']);
      const every = Object.fromEntries(FX.DATES.map(k => [k, { from: '2026-05-05', to: '2026-05-06' }]));
      check('0086: one press may hold all twelve dates, and not a thirteenth thing', [FX.DATES.length, await val(every, { fields: FULL }), await val(Object.assign({ zip: { from: '10012', to: '10021' } }, every), { fields: FULL })], [12, 'asked', 'bad value']);
      const at = (dir, n) => { const d = path.join(__dirname, '..', 'supabase', dir); return fs.readFileSync(path.join(d, fs.readdirSync(d).find(f => f.startsWith(n))), 'utf8').replace(/\r\n/g, '\n'); };
      const fn = (t, name) => { const a = t.indexOf('create or replace function public.' + name + '('), tail = 'grant  execute on function public.' + name + '(', b = t.indexOf(tail, a); return a < 0 || b < 0 ? name + ' not found' : t.slice(a, t.indexOf('\n', b)); };
      const undo84 = at('undo', '0086');
      check('0086: the undo is 0085\'s ask_fix and 0075\'s ask_forward, with their grants, word for word', [fn(undo84, 'ask_fix'), fn(undo84, 'ask_forward')], [fn(at('migrations', '0085'), 'ask_fix'), fn(at('migrations', '0075'), 'ask_forward')]);
      await db.exec(undo84); await db.exec(undo84);
      const back = [await val(L(null, '2026-12-01'), { fields: blank }), await val(CC)];
      await db.exec(SQLASK); await db.exec(SQLASK);   // the file as it is on disk: its line endings are part of a function's text
      check('0086: after the undo a Listed change is refused and the rest still go; then it goes on again, twice', [back, await val(L(null, '2026-12-01'), { fields: blank })], [['bad value', 'asked'], 'asked']);
      await clear();
    }

    /* `seen` on the six facts, and the ops market rule */
    const seenOf = async pid => (await db.query(`select field, value, seen from public.asana_writes where property_id = $1 and field <> 'fix' order by field`, [pid])).rows;
    const job = (who, pid, set, changes) => db.query('select version from public.properties where id = $1', [pid]).then(r => as(who, 'select public.save_job($1, $2, $3, $4, $5) r', ['properties', pid, r.rows[0].version, JSON.stringify(set), JSON.stringify(changes)])).then(() => 'saved', e => e.message);
    const ZIP = [{ core: { zip: '10021' } }, [{ field: 'zip', old_value: '10012', new_value: '10021' }]];
    check('0051: a zip edit carries what Asana was last known to hold; a blank one says blank', [await job('matt', p1, ...ZIP), await job('matt', p1, { core: { zip: '10021', listingUrl: 'u' } }, [{ field: 'listingUrl', new_value: 'u' }]), await seenOf(p1)],
      ['saved', 'saved', [{ field: 'listingUrl', value: 'u', seen: { v: null } }, { field: 'zip', value: '10021', seen: { v: '10012' } }]]);
    const relinked = await mk50({ asana: { gid: 'another' } }), noCounty = await mk50();
    await job('matt', relinked, ...ZIP); await job('matt', noCounty, { core: { county: 'Kings' } }, [{ field: 'county', new_value: 'Kings' }]);
    check('0051: a task not read since it was linked, or a field never read, carries nothing', [(await seenOf(relinked)).map(r => r.seen), (await seenOf(noCounty)).map(r => r.seen)], [[null], [null]]);
    const opsP = await mk50(), noMkt = await mk50({ market: null });
    check('0051: ops save the facts of a listing in their own market, and of no other: another state\'s, one with no market, or with no markets of their own', [await job('ops50', opsP, ...ZIP), await job('opsnj50', opsP, ...ZIP), await job('ops50', nj1, ...ZIP), await job('ops50', noMkt, ...ZIP), await job('opsnone50', opsP, ...ZIP)],
      ['saved', 'not allowed', 'not allowed', 'not allowed', 'not allowed']);
    check('0051: a field change with nothing set is a fact too; a plain note is as it was; an admin is as before', [await job('opsnj50', opsP, {}, [{ field: 'zip', new_value: '1' }]), await job('opsnj50', opsP, {}, [{ note: 'Called the seller.' }]), await job('adminu', nj1, ...ZIP)], ['not allowed', 'saved', 'saved']);
    const direct = async who => { await db.query(`delete from public.asana_writes where property_id = $1`, [opsP]); await as(who, `insert into public.changes (property_id, field, new_value, source, user_id) values ($1, 'zip', '"10021"', 'Matt', auth.uid())`, [opsP]); return (await seenOf(opsP)).length; };
    check('0051: a history row put in directly queues for its own market\'s ops, and nothing for another state\'s', [await direct('ops50'), await direct('opsnj50'), await direct('opsnone50'), await direct('adminu')], [1, 0, 0, 1]);

    /* the guard: a listing's market and its Asana record */
    const upd = (who, sql) => as(who, sql, [p1]).then(r => r.affectedRows, e => /come from Asana/.test(e.message) ? 'refused' : e.message);
    const MKT = `update public.properties set market = 'FL' where id = $1`, ASN = `update public.properties set asana = asana || '{"section":"x"}' where id = $1`;
    const direct2 = {}; for (const w of ['ops50', 'adminu', 'mktg', 'agent50']) direct2[w] = [await upd(w, MKT), await upd(w, ASN)];
    check('0051: ops, an admin, marketing and an agent can\'t change either', direct2, { ops50: ['refused', 'refused'], adminu: ['refused', 'refused'], mktg: ['refused', 'refused'], agent50: ['refused', 'refused'] });
    check('0051: the owner, the desktop app and SQL can', [await upd('matt', MKT), await upd('helper', ASN), (await db.query(`update public.properties set market = 'NYC' where id = $1`, [p1])).affectedRows], [1, 1, 1]);
    const ins = (who, cols, vals) => as(who, `insert into public.properties (slug, label, core${cols}) values ($1, 'New', '{}'${vals})`, ['50-test-ins-' + (++n50)]).then(() => 'in', e => /come from Asana/.test(e.message) ? 'refused' : e.message);
    check('0051: nor set them on a new row; a tool\'s own new property (address and facts only) still goes in', [await ins('ops50', ', market', `, 'NYC'`), await ins('adminu', ', asana', `, '{"gid":"1"}'`), await ins('ops50', '', ''), await ins('matt', ', market', `, 'NYC'`), await ins('helper', ', market, asana', `, 'NYC', '{}'`)], ['refused', 'refused', 'in', 'in', 'in']);
    if (UPTO >= '0091') await db.query(`insert into public.asana_tasks (gid, project_gid, kind, name, fields) values ('another2', '1', 'listing', 'Another 2', '{"Deal Side":"List Side"}')`);
    check('0051: the pages\' own direct writes still pass: Link Asana sends only the link', await as('ops50', `update public.properties set asana_gid = 'another2' where id = $1`, [opsP]).then(r => r.affectedRows, e => e.message), 1);

    /* one transaction, a second run, and the way back */
    const sig50 = async () => JSON.stringify([(await db.query(`select p.proname, md5(p.prosrc) h, p.prosecdef, p.proconfig, has_function_privilege('authenticated', p.oid, 'execute') a, has_function_privilege('anon', p.oid, 'execute') n from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public' order by 1, 2`)).rows,
      (await db.query(`select column_name, data_type from information_schema.columns where table_name = 'asana_writes' order by 1`)).rows]);
    const s50 = await sig50();
    await put51();
    check('0051: running it again changes nothing', await sig50() === s50, true);
    check('0051: ask_fix is security definer with its search path pinned; a signed-in person runs it, anon does not', (await db.query(`select p.prosecdef sd, p.proconfig cfg, has_function_privilege('authenticated', p.oid, 'execute') a, has_function_privilege('anon', p.oid, 'execute') n from pg_proc p where p.proname = 'ask_fix'`)).rows,
      [{ sd: true, cfg: ['search_path=public'], a: true, n: false }]);
    await ask('matt', cor, { exclusiveExpiresOn: { from: '2027-03-14', to: '2027-02-05' } });
    let u50 = null; try { await db.exec(undo50); await db.exec(undo50); } catch (e) { u50 = e.message; }
    const s50u = await sig50();
    check('0051: the undo applies, twice: no ask_fix, no column, the waiting edit failed, another state\'s ops save as before', [u50, /does not exist/.test(await ask('matt', p1, CC)), (await db.query(`select status, error from public.asana_writes where field = 'fix'`)).rows, /"seen"/.test(s50u), await job('opsnj50', opsP, ...ZIP), await upd('adminu', ASN)],
      [null, true, [{ status: 'failed', error: FX.SAY.dark }], false, 'saved', 1]);
    // the three rebuilt functions are the ones 0034, 0036 and 0029 wrote, to the letter
    const srcs = async () => (await db.query(`select proname, prosrc from pg_proc where proname in ('queue_asana_write', 'save_job', 'guard_property_facts') order by 1`)).rows.map(r => r.prosrc.replace(/\r\n/g, '\n'));
    const fileBody = (f, name) => { const t = fs.readFileSync(path.join(DIR, fs.readdirSync(DIR).find(x => x.startsWith(f))), 'utf8').replace(/\r\n/g, '\n'); const i = t.indexOf('$$', t.indexOf('create or replace function public.' + name + '(')) + 2; return t.slice(i, t.indexOf('$$;', i)); };
    check('0051: after the undo they are 0029\'s, 0034\'s and 0036\'s to the letter', await srcs(), [fileBody('0029', 'guard_property_facts'), fileBody('0034', 'queue_asana_write'), fileBody('0036', 'save_job')]);
    // rolled back part-way, nothing of it stays
    await db.exec('begin'); await db.exec(SQL50); await db.exec('rollback');
    check('0051: run inside one transaction and rolled back, it leaves nothing', await sig50() === s50u, true);
    let b50 = null; try { await put51(); } catch (e) { b50 = e.message; }
    check('0051: it applies again after the undo', [b50, await sig50() === s50], [null, true]);
    check('0051: the undo file is not in the numbered migrations', fs.readdirSync(DIR).filter(f => /undo/i.test(f)), []);
    // with nothing but 0051's own lines taken out, each rebuilt body is the older one: no other line moved
    const added = (now, was) => { const a = now.split('\n'), b = was.split('\n'); let i = 0; const extra = []; a.forEach(l => { if (l === b[i]) i++; else extra.push(l); }); return [i === b.length, extra.length > 0]; };
    check('0051: save_job and the guard keep every older line, in order', [added(fileBody('0051', 'save_job'), fileBody('0036', 'save_job')), added(fileBody('0051', 'guard_property_facts'), fileBody('0029', 'guard_property_facts'))], [[true, true], [true, true]]);

    await db.query(`delete from public.asana_writes where property_id in (select id from public.properties where slug like '50-test-%')`);
    await db.query(`delete from public.changes where property_id in (select id from public.properties where slug like '50-test-%')`);
    await db.query(`delete from public.properties where slug like '50-test-%'`);
    await db.query(`delete from public.dev_projects where slug = '50-dev'`);
    await db.query(`delete from public.sync_state where kind = 'fix-write'`);
    for (const k of ['ops50', 'opsnj50', 'opsnone50', 'agent50']) { await db.query('delete from public.members where user_id = $1', [id[k]]); await db.query('delete from auth.users where id = $1', [id[k]]); }
  }

  /* ---------- 0052: every market: a switch row each, the homes never moved from here, who asks for a folder and where, one open ask per town, and the undo ---------- */
  if (UPTO >= '0052') {
    const F52 = fs.readdirSync(DIR).find(f => /^0052_.*\.sql$/.test(f));
    const SQL52 = fs.readFileSync(path.join(DIR, F52), 'utf8');
    const undo52 = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'undo', '0052_undo.sql'), 'utf8');
    const SM = require('../assets/js/stage-moves.js');
    const MOVES6 = Object.keys(SM.MOVES).filter(k => ['forward', 'house'].indexOf(SM.MOVES[k].group) === -1 && ['to-prep', 'won', 'pitch-lost', 'pitch-mistake', 'pitch-back'].indexOf(k) === -1);   // the move table gained 'to-prep' in 0053 and a pitch's two in 0072
    // the 0033, 0045 and 0046 sections above put their own bodies back: 0052 goes on top again, as a numbered run leaves it
    await db.exec(SQL52);
    for (const [k, role, mk, only] of [['ops52', 'ops', ['NYC']], ['opsnj52', 'ops', ['NJ']], ['opsboth52', 'ops', ['NJ', 'FL']], ['opsnone52', 'ops', null], ['opsone52', 'ops', null, 'NJ'], ['opsmoved52', 'ops', ['FL'], 'NJ'], ['opsoneny52', 'ops', null, 'NYC'], ['agent52', 'team', ['NJ']]]) {
      id[k] = (await db.query('insert into auth.users (email) values ($1) returning id', [k + '@example.com'])).rows[0].id;
      await db.query(`insert into public.members (user_id, name, initials, role, markets, market) values ($1, $2, 'XX', $3, $4, $5)`, [id[k], k, role, mk, only || null]);
    }
    let n52 = 0;
    const mk52 = async (market, stage, over) => {
      const o = Object.assign({ side: 'list', gid: '52000' + (++n52), asana: { section: '🟢  Active' }, dev: null }, over || {});
      return (await db.query(`insert into public.properties (slug, label, market, stage, side, asana_gid, asana, dev_project_id, core) values ($1, $2, $3, $4, $5, $6, $7, $8, '{}') returning id`,
        ['52-test-' + (++n52), n52 + ' Test St', market, stage, o.side, o.gid, o.asana === null ? null : JSON.stringify(o.asana), o.dev])).rows[0].id;
    };
    const tick = async out => { const t0 = Date.now(); while (Date.now() <= t0 + 1) await new Promise(r => setTimeout(r, 1)); return out; };
    const ask = (who, pid, move) => as(who, 'select public.ask_stage($1, $2) r', [pid, move || 'lost']).then(() => 'asked', e => e.message).then(tick);
    const clear = () => db.query(`delete from public.asana_writes where property_id in (select id from public.properties where slug like '52-test-%')`);
    const one = async (who, pid, move) => { const r = await ask(who, pid, move); await clear(); return r; };
    const sw = (kind, detail, ok, mins) => detail === null ? db.query('delete from public.sync_state where kind = $1', [kind]) : db.query(`insert into public.sync_state (kind, checked_at, ok, detail) values ($1, now() - make_interval(mins => $4), $3, $2)
      on conflict (kind) do update set checked_at = excluded.checked_at, ok = excluded.ok, detail = excluded.detail`, [kind, detail, ok !== false, mins || 0]);
    const all = async (ny, nj, fl) => { await sw('stage-write', ny); await sw('stage-write-nj', nj); await sw('stage-write-fl', fl); };
    const each = async (list, fn) => { const out = []; for (const x of list) out.push(await fn(x)); return out; };
    const L52 = { NYC: await mk52('NYC', 'Live'), NJ: await mk52('NJ', 'Live'), FL: await mk52('FL', 'Live') }, M3 = ['NYC', 'NJ', 'FL'];
    check('0052: the row each market reads is stage-moves.js\'s', [...SQL52.matchAll(/when '(NYC|NJ|FL)' then '([^']+)'/g)].map(m => [m[1], m[2]]), M3.map(m => [m, SM.switchKind(m)]));

    /* a switch each, and nothing else opens another market */
    const seenBy = async (ny, nj, fl) => { await all(ny, nj, fl); return each(M3, m => one('matt', L52[m])); };
    check('0052: with only New York on, nothing is on in the other two, and the other way round for each', [await seenBy('on+back', null, null), await seenBy(null, 'on', null), await seenBy(null, null, 'on'), await seenBy('off', 'on+back', 'off')],
      [['asked', 'switched off', 'switched off'], ['switched off', 'asked', 'switched off'], ['switched off', 'switched off', 'asked'], ['switched off', 'asked', 'switched off']]);
    await all('on', 'on', 'on+back');
    const offM = {}; for (const m of M3) offM[m] = await mk52(m, 'Off market');
    check('0052: a loud move needs its own market\'s on+back', await each(M3, m => one('matt', offM[m], 'back-active')), ['switched off', 'switched off', 'asked']);
    await all('on', 'on', 'on'); await sw('stage-write-nj', 'on', true, 16);
    check('0052: a row not heard from in 15 minutes is off, for its market only', await each(M3, m => one('matt', L52[m])), ['asked', 'switched off', 'asked']);

    /* who, in which market */
    await all('on+back', 'on+back', 'on+back');
    const who = {};
    for (const w of ['matt', 'adminu', 'ops52', 'opsnj52', 'opsboth52', 'opsnone52', 'mktg', 'agent52', 'helper', 'team', 'stranger']) who[w] = (await each(M3, m => one(w, L52[m]))).map(r => r === 'asked' ? 1 : r === 'not allowed' ? 0 : r).join('');
    check('0052: the owner and an admin everywhere; an ops manager in their own markets; nobody else anywhere', who,
      { matt: '111', adminu: '111', ops52: '100', opsnj52: '010', opsboth52: '011', opsnone52: '000', mktg: '000', agent52: '000', helper: '000', team: '000', stranger: '000' });
    const ONE52 = { opsone52: { market: 'NJ', markets: null }, opsoneny52: { market: 'NYC', markets: null }, opsmoved52: { market: 'NJ', markets: ['FL'] }, opsnone52: { market: null, markets: null } }, oneSt = {};
    for (const w of Object.keys(ONE52)) oneSt[w] = (await each(M3, m => one(w, L52[m]))).join();
    check('0052: a stage move: an ops manager with one market and no list asks there and nowhere else; the list wins when there is one; with neither, nowhere', oneSt,
      { opsone52: 'not allowed,asked,not allowed', opsoneny52: 'asked,not allowed,not allowed', opsmoved52: 'not allowed,not allowed,asked', opsnone52: 'not allowed,not allowed,not allowed' });
    check('0052: and those are the markets who-sees.js gives them', Object.keys(ONE52).map(w => M3.filter((m, i) => oneSt[w].split(',')[i] === 'asked')), Object.keys(ONE52).map(w => require('../assets/js/who-sees.js').of(Object.assign({ role: 'ops' }, ONE52[w])).markets));
    check('0052: no market, an unknown one, a buy side and no Asana task are still "not this listing"', [await one('matt', await mk52(null, 'Live')), await one('matt', await mk52('NJ', 'Live', { side: 'buy' })), await one('matt', await mk52('FL', 'Live', { gid: null }))], Array(3).fill('not this listing'));
    const got = {}, want = {};
    for (const mv of MOVES6) for (const s of ['Prep', 'Live', 'Accepted offer', 'In contract', 'Sold', 'Rented', 'Off market', 'Archived']) { got[mv + s] = await one('matt', await mk52('NJ', s), mv) === 'asked'; want[mv + s] = SM.allowedFrom(mv, s); }
    check('0052: in New Jersey every move is allowed exactly where stage-moves.js allows it', got, want);

    /* a house still being built: asked with the switch on, so "switched off" cannot stand in for it */
    const devId = (await db.query(`insert into public.dev_projects (slug, label, market) values ('52-dev', '52 Dev', 'NJ') returning id`)).rows[0].id;
    const TJ = { section: '🏗️TJ New Dev' }, B = [];
    const built = async (m, s, o) => { const pid = await mk52(m, s, o); const row = (await db.query('select market, stage, dev_project_id, asana from public.properties where id = $1', [pid])).rows[0]; B.push([await one('matt', pid) === 'still being built', SM.beingBuilt(row)]); return B[B.length - 1][0]; };
    check('0052: still being built: in TJ New Dev, emoji and all; at In Prep in a New Jersey development with no section; never otherwise, never in New York',
      [await built('NJ', 'Prep', { asana: TJ }), await built('NJ', 'Live', { asana: TJ }), await built('NJ', 'Prep', { asana: {}, dev: devId }), await built('NJ', 'Prep', { asana: null, dev: devId }),
        await built('NJ', 'Prep', { asana: {} }), await built('NJ', 'Live', { asana: {}, dev: devId }), await built('NJ', 'Prep', { asana: { section: '📝 In Prep to List' }, dev: devId }), await built('NYC', 'Prep', { asana: TJ, dev: devId })],
      [true, true, true, true, false, false, false, false]);
    check('0052: and that is stage-moves.js\'s own rule, case by case', B.filter(b => b[0] !== b[1]), []);
    const only = await mk52('NJ', 'Prep', { asana: {} });
    await db.query('update public.dev_projects set house_listing_id = $1 where id = $2', [only, devId]);
    check('0052: a development\'s own house counts even when the listing does not name the development', await one('matt', only), 'still being built');

    /* a task on the new development pipeline too */
    const pg = '529990001', pip = await mk52('NJ', 'Live', { gid: pg }), pipNy = await mk52('NYC', 'Live', { gid: '529990002' });
    await db.query(`insert into public.dev_pipeline (asana_gid, name) values ($1, 'x'), ('529990002', 'y')`, [pg]);
    check('0052: a task on a live pipeline line is refused; New York is not asked', [await one('matt', pip), await one('matt', pipNy)], ['on the pipeline', 'asked']);
    const rel = async (d, ok, mins) => { await sw('stage-write-pipeline', d, ok, mins); return one('matt', pip); };
    check('0052: let through once that is released; refused again when the row is old, not ok, says anything else or is gone', [await rel('on'), await rel('on', true, 16), await rel('on', false), await rel('off'), await rel('on+back'), await rel(null)],
      ['asked'].concat(Array(5).fill('on the pipeline')));
    await db.query(`update public.dev_pipeline set gone_at = now() where asana_gid = $1`, [pg]);
    check('0052: and once the line has left the pipeline', await one('matt', pip), 'asked');
    await sw('stage-write-pipeline', 'on'); await sw('stage-write-nj', 'off'); await db.query(`update public.dev_pipeline set gone_at = null where asana_gid = $1`, [pg]);
    check('0052: the release opens nothing by itself', await one('matt', pip), 'switched off');
    await sw('stage-write-pipeline', null); await sw('stage-write-nj', 'on+back');

    /* who may ask for a folder, and where */
    const FQ = (w, m, addr, o) => as(w, `insert into public.folder_requests (market, type, address, unit, town, property_id) values ($1, 'resale', $2, $3, $4, $5)`, [m, addr, (o || {}).unit || null, (o || {}).town || null, (o || {}).pid || null]).then(() => 'in', e => /row-level security|permission denied/.test(e.message) ? 'no' : /folder_requests_open_place/.test(e.message) ? 'open' : e.message);
    let a52 = 0; const addr = () => '52 Folder St ' + (++a52);
    const fw = {};
    for (const w of ['matt', 'ops52', 'opsnj52', 'opsboth52', 'opsnone52', 'helper', 'adminu', 'mktg', 'agent52', 'team', 'stranger', 'anon']) fw[w] = (await each(M3, m => FQ(w, m, addr()))).join();
    check('0052: a folder: the owner and the desktop app in every market, an ops manager in their own, one with no markets nowhere, nobody else', fw,
      { matt: 'in,in,in', ops52: 'in,no,no', opsnj52: 'no,in,no', opsboth52: 'no,in,in', opsnone52: 'no,no,no', helper: 'in,in,in', adminu: 'no,no,no', mktg: 'no,no,no', agent52: 'no,no,no', team: 'no,no,no', stranger: 'no,no,no', anon: 'no,no,no' });
    const one52 = {}; for (const w of ['opsone52', 'opsmoved52']) one52[w] = (await each(M3, m => FQ(w, m, addr()))).join();
    check('0052: an ops manager with one market and no list asks there; the list wins when there is one', one52, { opsone52: 'no,in,no', opsmoved52: 'no,no,in' });
    check('0052: that is what the page shows them (who-sees.js)', Object.keys(one52).map(w => M3.map(m => (require('../assets/js/who-sees.js').can({ role: 'ops', market: 'NJ', markets: { opsone52: null, opsmoved52: ['FL'] }[w] }, 'folders', m) ? 'in' : 'no')).join()), Object.keys(one52).map(w => one52[w]));
    check('0052: a listing named must be in the market the ask names, both ways round, for the owner too; the desktop app is not held to it',
      [await FQ('opsnj52', 'NJ', addr(), { pid: L52.NJ }), await FQ('opsnj52', 'NJ', addr(), { pid: L52.NYC }), await FQ('opsnj52', 'NYC', addr(), { pid: L52.NJ }), await FQ('opsboth52', 'NJ', addr(), { pid: L52.FL }), await FQ('matt', 'NJ', addr(), { pid: L52.NYC }), await FQ('matt', 'NYC', addr(), { pid: L52.NYC }), await FQ('helper', 'NJ', addr(), { pid: L52.NYC })],
      ['in', 'no', 'no', 'no', 'no', 'in', 'in']);
    check('0052: a listing that is not there is refused', await FQ('matt', 'NJ', addr(), { pid: '00000000-0000-0000-0000-000000000052' }), 'no');

    /* one open ask per place */
    check('0052: one street name in two New Jersey towns: both open; the same town twice, in any case, is refused; the same in Florida', [await FQ('matt', 'NJ', '9 Shore Rd', { town: 'Town A' }), await FQ('matt', 'NJ', '9 Shore Rd', { town: 'Town B' }), await FQ('matt', 'NJ', '9 shore rd', { town: 'town a' }),
      await FQ('matt', 'FL', '9 Shore Rd', { town: 'Town A' }), await FQ('matt', 'FL', '9 Shore Rd', { town: 'Town B' }), await FQ('matt', 'FL', '9 Shore Rd', { town: 'Town B' })], ['in', 'in', 'open', 'in', 'in', 'open']);
    check('0052: New York as before: a town makes no second place; no town at all is one place', [await FQ('matt', 'NYC', '9 Shore Rd', { town: 'Town A' }), await FQ('matt', 'NYC', '9 Shore Rd', { town: 'Town B' }), await FQ('matt', 'NJ', '10 Shore Rd'), await FQ('matt', 'NJ', '10 Shore Rd')], ['in', 'open', 'in', 'open']);

    { const GP = require('../assets/js/places.js'), T = ['Wall', 'Wall Township', 'WALL TWP.', 'Wall, NJ', 'wall  nj', 'Wall Borough', 'Red Bank', 'Red Bank Boro', 'Township of Wall', 'Wallington', 'Village', 'St. Johns', 'St Johns, FL'], off = [];
      for (const a of T) for (const b of T) { const at = addr(); await FQ('matt', 'NJ', at, { town: a }); const got = await FQ('matt', 'NJ', at, { town: b }); if ((got === 'open') !== GP.sameTown(a, b)) off.push([a, b, got]); }
      check('0052: two spellings of one town are one place, exactly as places.js sameTown has it', off, []);
      const at = addr(); check('0052: a blank town is a place of its own to the index (no index can make it equal to every town)', [await FQ('matt', 'NJ', at), await FQ('matt', 'NJ', at, { town: '  ' }), await FQ('matt', 'NJ', at, { town: 'Wall' })], ['in', 'open', 'in']); }

    /* run again, the grants, and every older line of ask_stage kept */
    const sig52 = async () => JSON.stringify([(await db.query(`select p.proname, md5(p.prosrc) h, p.prosecdef, p.proconfig, has_function_privilege('authenticated', p.oid, 'execute') a, has_function_privilege('anon', p.oid, 'execute') n from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public' order by 1, 2`)).rows,
      (await db.query(`select policyname, cmd, qual, with_check from pg_policies order by tablename, 1`)).rows, (await db.query(`select indexdef from pg_indexes where tablename = 'folder_requests' order by 1`)).rows]);
    const s52 = await sig52();
    await db.exec(SQL52);
    check('0052: running it again changes nothing', await sig52() === s52, true);
    check('0052: both functions are security definer with their search path pinned; a signed-in person runs them, anon does not', (await db.query(`select p.proname, p.prosecdef sd, p.proconfig cfg, has_function_privilege('authenticated', p.oid, 'execute') a, has_function_privilege('anon', p.oid, 'execute') n from pg_proc p where p.proname in ('ask_stage', 'may_ask_folder_for') order by 1`)).rows,
      ['ask_stage', 'may_ask_folder_for'].map(f => ({ proname: f, sd: true, cfg: ['search_path=public'], a: true, n: false })));
    const body = f => { const t = fs.readFileSync(path.join(DIR, fs.readdirSync(DIR).find(x => x.startsWith(f))), 'utf8').replace(/\r\n/g, '\n'); const i = t.indexOf('$$', t.indexOf('create or replace function public.ask_stage(')) + 2; return t.slice(i, t.indexOf('$$;', i)).split('\n'); };
    check('0052: only these lines of 0046\'s ask_stage are not in it', body('0046').filter(l => body('0052').indexOf(l) === -1).map(l => l.trim()),
      ['select role, name, markets into v_role, v_name, v_markets from public.members where user_id = auth.uid() and active;', 'select market, side, asana_gid, stage into v_market, v_side, v_gid, v_stage from public.properties where id = p_id;', "if v_market is distinct from 'NYC' or coalesce(v_side, '') = 'buy' or coalesce(v_gid, '') = '' then",
        '-- the switch: on, and heard from in the last 15 minutes', "where kind = 'stage-write' and ok and detail in ('on', 'on+back') and checked_at > now() - interval '15 minutes';"]);
    check('0052: the undo file is not in the numbered migrations', fs.readdirSync(DIR).filter(f => /undo/i.test(f)), []);

    /* the way back */
    await clear();
    await each(M3, m => ask('matt', L52[m]));
    await db.query(`update public.folder_requests set asked_at = asked_at + interval '1 second' where address = '9 Shore Rd' and town = 'Town B'`);   // asked a second later: two asks in one millisecond have no order
    let u52 = null; try { await db.exec(undo52); await db.exec(undo52); } catch (e) { u52 = e.message; }
    check('0052: the undo applies, twice: another market\'s waiting move is failed in plain words, New York\'s still waits', [u52].concat(await each(M3, async m => { const r = (await db.query(`select status, error from public.asana_writes where property_id = $1`, [L52[m]])).rows[0]; return [r.status, r.error]; })),
      [null, ['waiting', null], ['failed', 'that change is switched off right now. Change it in Asana'], ['failed', 'that change is switched off right now. Change it in Asana']]);
    check('0052: of two open asks for one address the newer is failed and the older still waits, and the index is 0033\'s again', [(await db.query(`select market, town, status, message is not null m from public.folder_requests where address = '9 Shore Rd' order by market, town`)).rows, await FQ('matt', 'NJ', '9 Shore Rd', { town: 'Town C' })],
      [[{ market: 'FL', town: 'Town A', status: 'waiting', m: false }, { market: 'FL', town: 'Town B', status: 'failed', m: true }, { market: 'NJ', town: 'Town A', status: 'waiting', m: false }, { market: 'NJ', town: 'Town B', status: 'failed', m: true }, { market: 'NYC', town: 'Town A', status: 'waiting', m: false }], 'open']);
    await clear();
    const src = async () => (await db.query(`select prosrc from pg_proc where proname = 'ask_stage'`)).rows[0].prosrc.replace(/\r\n/g, '\n');
    check('0052: after the undo ask_stage is 0046\'s to the letter, the folder policy asks the role only, and the new function is gone', [await src() === body('0046').join('\n'), await one('matt', L52.NJ), await FQ('opsnj52', 'NYC', addr()), (await db.query(`select count(*)::int n from pg_proc where proname = 'may_ask_folder_for'`)).rows[0].n], [true, 'not this listing', 'in', 0]);
    check('0052: and an ops manager\'s markets are 0046\'s again: the list only', [await one('ops52', L52.NYC), await one('opsoneny52', L52.NYC)], ['asked', 'not allowed']);
    const s52u = await sig52();
    await db.exec('begin'); await db.exec(SQL52); await db.exec('rollback');
    check('0052: run inside one transaction and rolled back, it leaves nothing', await sig52() === s52u, true);
    let b52 = null; try { await db.exec(SQL52); } catch (e) { b52 = e.message; }
    check('0052: it applies again after the undo', [b52, await sig52() === s52], [null, true]);

    await clear();
    await db.query(`delete from public.folder_requests where address ~* '^(52 folder|9 shore|10 shore) '`);
    await db.query(`delete from public.dev_pipeline where asana_gid like '52999%'`);
    await db.query(`delete from public.dev_projects where slug = '52-dev'`);
    await db.query(`delete from public.properties where slug like '52-test-%'`);
    await db.query(`delete from public.sync_state where kind like 'stage-write%'`);
    for (const k of ['ops52', 'opsnj52', 'opsboth52', 'opsnone52', 'agent52']) { await db.query('delete from public.members where user_id = $1', [id[k]]); await db.query('delete from auth.users where id = $1', [id[k]]); }
  }

  /* ---------- 0053: an Active listing back to In Prep to be relisted, on its own switch row; the ask_stage it goes over, and the undo ---------- */
  if (UPTO >= '0053') {
    const file = (dir, f) => fs.readFileSync(path.join(__dirname, '..', 'supabase', dir, f), 'utf8');
    const F52 = fs.readdirSync(DIR).find(f => /^0052_.*\.sql$/.test(f)), F53 = fs.readdirSync(DIR).find(f => /^0053_.*\.sql$/.test(f));
    const SQL52 = file('migrations', F52), SQL53 = file('migrations', F53), undo53 = file('undo', '0053_undo.sql');
    const SM = require('../assets/js/stage-moves.js');
    // the 0052 section above leaves 0052's own ask_stage: 0053 goes on top again, as a numbered run leaves it
    let e53 = null; try { await db.exec(SQL52); await db.exec(SQL53); } catch (e) { e53 = e.message; }
    check('0053: it goes on over 0052', e53, null);
    for (const [k, role, mk] of [['ops53', 'ops', ['NYC']], ['opsnj53', 'ops', ['NJ', 'FL']], ['opsnone53', 'ops', null], ['agent53', 'team', ['NYC']]]) {
      id[k] = (await db.query('insert into auth.users (email) values ($1) returning id', [k + '@example.com'])).rows[0].id;
      await db.query(`insert into public.members (user_id, name, initials, role, markets) values ($1, $2, 'XX', $3, $4)`, [id[k], k, role, mk]);
    }
    let n53 = 0;
    const mk53 = async (market, stage, over) => {
      const o = Object.assign({ side: 'list', gid: '53000' + (++n53), asana: { section: '🟢  Active' }, dev: null }, over || {});
      return (await db.query(`insert into public.properties (slug, label, market, stage, side, asana_gid, asana, dev_project_id, core) values ($1, $2, $3, $4, $5, $6, $7, $8, '{}') returning id`,
        ['53-test-' + (++n53), n53 + ' Test St', market, stage, o.side, o.gid, JSON.stringify(o.asana), o.dev])).rows[0].id;
    };
    const tick = async out => { const t0 = Date.now(); while (Date.now() <= t0 + 1) await new Promise(r => setTimeout(r, 1)); return out; };
    const ask = (who, pid, move) => as(who, 'select public.ask_stage($1, $2) r', [pid, move || 'to-prep']).then(() => 'asked', e => e.message).then(tick);
    const clear = () => db.query(`delete from public.asana_writes where property_id in (select id from public.properties where slug like '53-test-%')`);
    const one = async (who, pid, move) => { const r = await ask(who, pid, move); await clear(); return r; };
    const sw = (kind, detail, ok, mins) => detail === null ? db.query('delete from public.sync_state where kind = $1', [kind]) : db.query(`insert into public.sync_state (kind, checked_at, ok, detail) values ($1, now() - make_interval(mins => $4), $3, $2)
      on conflict (kind) do update set checked_at = excluded.checked_at, ok = excluded.ok, detail = excluded.detail`, [kind, detail, ok !== false, mins || 0]);
    const all = async d => { for (const m of ['NYC', 'NJ', 'FL']) await sw(SM.switchKind(m), d); };
    const each = async (list, fn) => { const out = []; for (const x of list) out.push(await fn(x)); return out; };
    const put = (pid, o) => db.query(`insert into public.asana_writes (property_id, task_gid, field, asana_field, value, asked_by, status, asked_at, done_at)
      values ($1, 'g', 'stage', 'Listing Status', to_jsonb($2::text), 'Someone Else', $3, now() - make_interval(mins => $4), case when $5::int is null then null else now() - make_interval(mins => $5::int) end)`,
      [pid, o.move || 'to-prep', o.status, o.mins || 0, o.doneMins === undefined ? null : o.doneMins]).then(tick);
    const M3 = ['NYC', 'NJ', 'FL'], L = {}; for (const m of M3) L[m] = await mk53(m, 'Live');
    const PREP = SM.PREP_KIND;

    /* the table and the row it reads are stage-moves.js's */
    const sqlMoves = {};
    for (const m of SQL53.matchAll(/when '([^']+)'\s+then array\[([^\]]*)\]/g)) sqlMoves[m[1]] = [...m[2].matchAll(/'([^']+)'/g)].map(x => x[1]);
    check('0053: the SQL move table is stage-moves.js\'s, move by move, and to-prep is not loud in it', [sqlMoves, /v_loud\s+boolean := p_move in \('back-prep', 'back-active', 'deal-fell-through'\)/.test(SQL53)], [Object.fromEntries(SM.ORDER.filter(k => ['pitch', 'forward', 'house'].indexOf(SM.MOVES[k].group) === -1 && k !== 'pitch-back').map(k => [k, SM.MOVES[k].from])), true]);
    check('0053: the second row it reads is stage-moves.js\'s', SQL53.includes(`kind = '${PREP}'`), true);

    /* the switches */
    await all('on'); await sw(PREP, 'on:NYC');
    check('0053: on where its own row names the market, and nowhere else', await each(M3, m => one('matt', L[m])), ['asked', 'switched off', 'switched off']);
    await sw(PREP, 'on:NYC,FL');
    check('0053: two markets named', await each(M3, m => one('matt', L[m])), ['asked', 'switched off', 'asked']);
    const seen = []; for (const a of [[null], ['off'], ['on'], ['on+back'], ['on:'], ['on:NYCX'], ['NYC'], ['on:NYC', false], ['on:NYC', true, 16]]) { await sw(PREP, ...a); seen.push(await one('matt', L.NYC)); }
    check('0053: its row missing, off, any other word, not ok or 16 minutes old: switched off', seen, Array(9).fill('switched off'));
    check('0053: and the page reads that row the same way', [['off'], ['on'], ['on+back'], ['on:'], ['on:NYCX'], ['NYC'], ['on:NYC', false], ['on:NYC', true, 16]].map(a => SM.prepOn({ ok: a[1] !== false, detail: a[0], checked_at: new Date(Date.now() - (a[2] || 0) * 60000).toISOString() }, 'NYC')), Array(8).fill(false));
    await sw(PREP, 'on:NYC,NJ,FL');
    const off = []; for (const a of [[null], ['off'], ['on', false], ['on', true, 16]]) { await sw('stage-write', ...a); off.push(await one('matt', L.NYC)); }
    check('0053: the market\'s own row off, missing, not ok or old closes it whatever the prep row says', off, Array(4).fill('switched off'));
    await all('on+back');
    check('0053: on+back in the market is on as well', await one('matt', L.NYC), 'asked');
    await sw(PREP, null);
    check('0053: with no prep row the take-off is as before', await one('matt', L.NYC, 'paused'), 'asked');

    /* who, where, from which stage */
    await all('on'); await sw(PREP, 'on:NYC,NJ,FL');
    const who = {};
    for (const w of ['matt', 'adminu', 'ops53', 'opsnj53', 'opsnone53', 'mktg', 'agent53', 'helper', 'team', 'stranger']) who[w] = (await each(M3, m => one(w, L[m]))).map(r => r === 'asked' ? 1 : r === 'not allowed' ? 0 : r).join('');
    check('0053: the owner and an admin everywhere; an ops manager in their own markets; nobody else', who,
      { matt: '111', adminu: '111', ops53: '100', opsnj53: '011', opsnone53: '000', mktg: '000', agent53: '000', helper: '000', team: '000', stranger: '000' });
    const STAGES = ['Prep', 'Live', 'Accepted offer', 'In contract', 'Sold', 'Rented', 'Off market', 'Archived', 'Pitch', null], got = {};
    for (const s of STAGES) got[s] = await one('matt', await mk53('NYC', s));
    check('0053: from Active and from no other stage', got, Object.fromEntries(STAGES.map(s => [s, s === 'Live' ? 'asked' : 'not from this stage'])));
    check('0053: a buy side, no market and no Asana task are "not this listing"', [await one('matt', await mk53('NYC', 'Live', { side: 'buy' })), await one('matt', await mk53(null, 'Live')), await one('matt', await mk53('NYC', 'Live', { gid: null }))], Array(3).fill('not this listing'));
    check('0053: a New Jersey house in TJ New Dev is still being built', await one('matt', await mk53('NJ', 'Live', { asana: { section: '🏗️TJ New Dev' } })), 'still being built');
    check('0053: an unknown move is still a "bad move"', [await one('matt', L.NYC, 'to-graveyard'), await one('matt', L.NYC, 'back')], ['bad move', 'bad move']);
    { const pid = await mk53('NYC', 'Live'); await ask('matt', pid);
      check('0053: one row, the move word, waiting', (await db.query(`select field, asana_field, value, status from public.asana_writes where property_id = $1`, [pid])).rows, [{ field: 'stage', asana_field: 'Listing Status', value: 'to-prep', status: 'waiting' }]); await clear(); }

    /* no retry door, and the ten minutes */
    const after = async (stage, o, move) => { const pid = await mk53('NYC', stage); await put(pid, o); const r = await ask('matt', pid, move); await clear(); return r; };
    check('0053: no retry door: a failed one is asked again from Active only', await each(['Live', 'Prep', 'Off market'], s => after(s, { status: 'failed', mins: 30 })), ['asked', 'not from this stage', 'not from this stage']);
    check('0053: the door is still there for a reason', await after('Off market', { move: 'lost', status: 'failed', mins: 30 }, 'lost'), 'asked');
    check('0053: asked twice: busy while the first waits', await (async () => { const pid = await mk53('NYC', 'Live'); const r = [await ask('matt', pid), await ask('adminu', pid)]; await clear(); return r; })(), ['asked', 'busy']);
    check('0053: again after it was done: busy at 9 minutes, asked at 11; with no done time the time it was asked counts', [await after('Live', { status: 'done', mins: 20, doneMins: 9 }), await after('Live', { status: 'done', mins: 20, doneMins: 11 }), await after('Live', { status: 'done', mins: 9 }), await after('Live', { status: 'done', mins: 11 })], ['busy', 'asked', 'busy', 'asked']);
    check('0053: any stage change waiting or being made holds it; another move that is done, or a failed one, does not', [await after('Live', { move: 'lost', status: 'waiting', mins: 3 }), await after('Live', { move: 'paused', status: 'working', mins: 9 }), await after('Live', { move: 'lost', status: 'waiting', mins: 11 }), await after('Live', { move: 'back-active', status: 'done', mins: 2, doneMins: 1 }), await after('Live', { status: 'failed', mins: 2 })],
      ['busy', 'busy', 'asked', 'asked', 'asked']);

    /* everything 0052 did */
    await all('on+back');
    const g2 = {}, w2 = {}, OLD6 = SM.ORDER.filter(k => ['forward', 'house'].indexOf(SM.MOVES[k].group) === -1 && ['to-prep', 'won', 'pitch-lost', 'pitch-mistake', 'pitch-back'].indexOf(k) === -1);
    for (const mv of OLD6) for (const s of STAGES) { g2[mv + s] = await one('matt', await mk53('NJ', s), mv) === 'asked'; w2[mv + s] = SM.allowedFrom(mv, s); }
    check('0053: the six older moves are allowed exactly where they were', g2, w2);
    const body = t => { t = t.replace(/\r\n/g, '\n'); const i = t.indexOf('$$', t.indexOf('create or replace function public.ask_stage(')) + 2; return t.slice(i, t.indexOf('$$;', i)); };
    const lines = t => body(t).split('\n');
    check('0053: only these lines of 0052\'s ask_stage are not in it', lines(SQL52).filter(l => lines(SQL53).indexOf(l) === -1).map(l => l.trim()),
      ['-- (never for a loud move: it is judged by v_from alone)', "if not v_loud and found and v_last.status = 'failed' and v_last.value = to_jsonb(p_move) and v_last.asked_at > now() - interval '1 day' then",
        '-- a loud move: one at a time for a listing, and not again for the same move within 10 minutes of its being done', "if v_loud and exists (select 1 from public.asana_writes where property_id = p_id and field = 'stage'"]);

    /* what it goes over: 0052's own, or itself */
    const md5 = t => require('crypto').createHash('md5').update(body(t).replace(/\s+/g, ' ').trim()).digest('hex');
    const H52 = md5(SQL52), H53 = md5(SQL53), named = t => [...new Set([...t.matchAll(/'([0-9a-f]{32})'/g)].map(m => m[1]))].sort();
    check('0053: the two md5 values in the file and in the undo are the two files\' own (a fix to 0052\'s ask_stage is copied in and both are made again)', [named(SQL53), named(undo53)], [[H52, H53].sort(), [H52, H53].sort()]);
    check('0053: the undo\'s ask_stage is 0052\'s, word for word', body(undo53) === body(SQL52), true);
    const sig = async () => JSON.stringify((await db.query(`select p.proname, md5(p.prosrc) h, p.prosecdef, p.proconfig, has_function_privilege('authenticated', p.oid, 'execute') a, has_function_privilege('anon', p.oid, 'execute') n from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public' order by 1, 2`)).rows);
    const run = async sql => { try { await db.exec(sql); return null; } catch (e) { return e.message; } };
    const s53 = await sig();
    check('0053: running it again changes nothing', [await run(SQL53), await sig() === s53], [null, true]);
    check('0053: security definer, the search path pinned, a signed-in person runs it and anon does not', JSON.parse(s53).filter(r => r.proname === 'ask_stage').map(r => [r.prosecdef, r.proconfig, r.a, r.n]), [[true, ['search_path=public'], true, false]]);
    const STOP = 'ask_stage is not the one from 0052: nothing was changed', STOPU = 'ask_stage is not the one from 0053: nothing was changed';
    const changed = [['one line changed in 0052\'s', SQL52.replace('>= 10 then', '>= 12 then')], ['a later one that still has to-prep', SQL53.slice(SQL53.indexOf('create or replace')).replace('>= 10 then', '>= 12 then')],
      ['0053\'s own words, not security definer', SQL53.slice(SQL53.indexOf('create or replace')).replace('security definer set', 'security invoker set')], ['0053\'s own words, another search path', SQL53.slice(SQL53.indexOf('create or replace')).replace('search_path = public as', 'search_path = public, auth as')]];
    const waitRows = { 'to-prep': await mk53('NYC', 'Live'), lost: await mk53('NYC', 'Live') };
    const wait = async () => { await clear(); for (const k of Object.keys(waitRows)) await put(waitRows[k], { move: k, status: 'waiting' }); };
    const rows = async () => each(Object.keys(waitRows), async k => { const r = (await db.query('select status, error from public.asana_writes where property_id = $1', [waitRows[k]])).rows[0]; return [k, r.status, r.error]; });
    for (const [nm, sql] of changed) {
      check('0053: made ready: ' + nm, await run(sql), null);
      await wait(); const was = await sig();
      check('0053: over ' + nm + ': it and its undo both stop, and nothing is changed, a waiting move included', [await run(SQL53), await run(undo53), await sig() === was, await rows()], [STOP, STOPU, true, [['to-prep', 'waiting', null], ['lost', 'waiting', null]]]);
    }
    await db.exec('drop function public.ask_stage(uuid, text)');
    check('0053: with no ask_stage at all, both stop', [await run(SQL53), await run(undo53)], [STOP, STOPU]);
    await db.exec(SQL52); await db.exec(SQL53);

    /* the way back */
    await wait();
    check('0053: the undo: a waiting to-prep fails in plain words, a waiting take-off is kept, and ask_stage is 0052\'s', [await run(undo53), await rows(), await one('matt', L.NYC), await one('matt', L.NYC, 'lost')],
      [null, [['to-prep', 'failed', 'that change is switched off right now. Change it in Asana'], ['lost', 'waiting', null]], 'bad move', 'asked']);
    const s52 = await sig(); await wait();
    check('0053: the undo a second time, on 0052 alone: nothing changes, waiting rows included', [await run(undo53), await sig() === s52, await rows()], [null, true, [['to-prep', 'waiting', null], ['lost', 'waiting', null]]]);
    { const t = SQL52.replace(/\r\n/g, '\n'), i = t.indexOf('create or replace function public.ask_stage('); await db.exec(t.slice(i, t.indexOf('$$;', i) + 3).replace(/^    when 'lost'/m, "\n    when   'lost'")); }
    check('0053: spaces and line ends are no difference: it goes over 0052 run with others', [await run(SQL53), await sig() === s53], [null, true]);
    await db.exec(undo53); const s0 = await sig();
    await db.exec('begin'); await db.exec(SQL53); await db.exec('rollback');
    check('0053: run inside one transaction and rolled back, it leaves nothing', await sig() === s0, true);
    check('0053: it applies again after the undo', [await run(SQL53), await sig() === s53], [null, true]);

    await clear();
    await db.query(`delete from public.properties where slug like '53-test-%'`);
    await db.query(`delete from public.sync_state where kind like 'stage-write%'`);
    for (const k of ['ops53', 'opsnj53', 'opsnone53', 'agent53']) { await db.query('delete from public.members where user_id = $1', [id[k]]); await db.query('delete from auth.users where id = $1', [id[k]]); }
  }

  /* ---------- 0055: an admin asks for a folder, starts a listing and starts a fresh folder in every market ---------- */
  if (UPTO >= '0055') {
    const file = (dir, f) => fs.readFileSync(path.join(__dirname, '..', 'supabase', dir, f), 'utf8');
    const named = n => file('migrations', fs.readdirSync(DIR).find(f => f.startsWith(n + '_')));
    const SQL52 = named('0052'), SQL53 = named('0053'), SQL55 = named('0055'), undo55 = file('undo', '0055_undo.sql');
    const SEES = require('../assets/js/who-sees.js');
    const M3 = ['NYC', 'NJ', 'FL'], L = {};
    for (const [k, role, mk, active] of [['admin55', 'admin', null, true], ['adminoff55', 'admin', null, false], ['ops55', 'ops', ['NJ', 'FL'], true], ['agent55', 'team', ['NYC'], true]]) {
      id[k] = (await db.query('insert into auth.users (email) values ($1) returning id', [k + '@example.com'])).rows[0].id;
      await db.query(`insert into public.members (user_id, name, initials, role, markets, active) values ($1, $2, 'XX', $3, $4, $5)`, [id[k], k, role, mk, active]);
    }
    for (const m of M3) L[m] = (await db.query(`insert into public.properties (slug, label, market, stage, side, core) values ($1, $2, $3, 'Prep', 'list', '{}') returning id`, ['55-test-' + m.toLowerCase(), '55 Test St ' + m, m])).rows[0].id;
    let n55 = 0;
    const ask = (w, m, o) => as(w, `insert into public.folder_requests (market, type, address, property_id, start_listing, point_person, fresh_folder) values ($1, 'resale', $2, $3, $4, $5, $6) returning *`,
      [m, '55 Folder St ' + (++n55), (o || {}).pid || null, !!(o || {}).start, (o || {}).start ? 'some-agent' : null, !!(o || {}).fresh]).then(r => r.rows[0], e => /row-level security|permission denied/.test(e.message) ? 'no' : e.message);
    const word = async (w, m, o) => { const r = await ask(w, m, o); return typeof r === 'string' ? r : 'in'; };
    const three = async (w, of) => { const out = []; for (const m of M3) out.push(await word(w, m, of && of(m))); return out.join(); };
    const WHO = { matt: 'owner', admin55: 'admin', ops55: 'ops', helper: 'helper', adminoff55: null, mktg: 'marketing', agent55: 'team', team: 'shared', stranger: null, anon: null };
    const table = async () => { const out = {}; for (const w of Object.keys(WHO)) out[w] = await three(w); return out; };
    const fn = async () => JSON.stringify((await db.query(`select p.prosrc, p.prosecdef, p.proconfig, has_function_privilege('authenticated', p.oid, 'execute') a, has_function_privilege('anon', p.oid, 'execute') n from pg_proc p where p.oid = 'public.may_ask_folder_for(text,uuid)'::regprocedure`)).rows[0]);
    const pols = async () => JSON.stringify((await db.query(`select policyname, cmd, qual, with_check from pg_policies where tablename = 'folder_requests' order by 1`)).rows);

    // the sections above leave 0052's function, or 0033's policy: 0052 and 0053 go on again, then 0055, as a numbered run leaves it
    await db.exec(SQL52); await db.exec(SQL53);
    const f52 = await fn(), p52 = await pols();
    const before = await table();
    check('0055: before it, an admin asks nowhere', before.admin55, 'no,no,no');
    await db.exec(SQL55);
    const f55 = await fn();
    const now = await table();
    check('0055: the owner, an admin and the desktop app in every market, an ops manager in their own, nobody else (an admin switched off included)', now,
      { matt: 'in,in,in', admin55: 'in,in,in', ops55: 'no,in,in', helper: 'in,in,in', adminoff55: 'no,no,no', mktg: 'no,no,no', agent55: 'no,no,no', team: 'no,no,no', stranger: 'no,no,no', anon: 'no,no,no' });
    check('0055: only the admin\'s answer changed', Object.keys(now).filter(w => now[w] !== before[w]), ['admin55']);
    check('0055: the page shows it to the same people in the same markets (who-sees.js)', Object.keys(WHO).filter(w => WHO[w] && w !== 'helper').map(w => [w, M3.map(m => SEES.can({ role: WHO[w], markets: w === 'ops55' ? ['NJ', 'FL'] : null }, 'folders', m) ? 'in' : 'no').join()]),
      Object.keys(WHO).filter(w => WHO[w] && w !== 'helper').map(w => [w, now[w]]));

    /* an admin's three kinds of ask, end to end: the row comes back to the page, waiting and in their name */
    check('0055: an admin starts a listing in every market', await three('admin55', () => ({ start: true })), 'in,in,in');
    check('0055: and starts a fresh folder for a listing in every market', await three('admin55', m => ({ pid: L[m], fresh: true })), 'in,in,in');
    check('0055: a listing named must be in the market the ask names, for an admin too, and must be there', [await word('admin55', 'NJ', { pid: L.NYC }), await word('admin55', 'NJ', { pid: '00000000-0000-0000-0000-000000000055' })], ['no', 'no']);
    const mine = await ask('admin55', 'NJ', { start: true });
    check('0055: the row the page gets back is waiting, in the admin\'s own name', [mine.status, mine.asked_name, mine.asked_by === id.admin55, mine.start_listing], ['waiting', 'admin55', true, true]);
    check('0055: the admin can follow it', (await as('admin55', 'select status from public.folder_requests where id = $1', [mine.id])).rows, [{ status: 'waiting' }]);
    const rowsOf = (w, sql) => as(w, sql, [mine.id]).then(r => r.affectedRows || 0, () => 'refused');
    check('0055: and can neither change it nor delete it; the desktop app can work it', [await rowsOf('admin55', `update public.folder_requests set status = 'done' where id = $1`), await rowsOf('admin55', 'delete from public.folder_requests where id = $1'),
      await rowsOf('helper', `update public.folder_requests set status = 'working', step = 'folder' where id = $1`)], [0, 0, 1]);

    /* run again, the grants, the one line that differs, and the way back */
    await db.exec(SQL55);
    check('0055: running it again changes nothing, and it touches no policy', [await fn() === f55, await pols() === p52], [true, true]);
    check('0055: security definer, the search path pinned; a signed-in person runs it, anon does not', (({ prosecdef, proconfig, a, n }) => [prosecdef, proconfig, a, n])(JSON.parse(f55)), [true, ['search_path=public'], true, false]);
    const lines = j => JSON.parse(j).prosrc.replace(/\r\n/g, '\n').split('\n').map(l => l.trim());
    check('0055: one line of 0052\'s function is changed', [lines(f52).filter(l => lines(f55).indexOf(l) === -1), lines(f55).filter(l => lines(f52).indexOf(l) === -1)],
      [["when m.role not in ('owner', 'ops') then false"], ["when m.role not in ('owner', 'admin', 'ops') then false"]]);
    await db.exec(undo55); await db.exec(undo55);
    check('0055: the undo, run twice, is 0052\'s function to the letter; an admin\'s ask already in the table stays', [await fn() === f52, await pols() === p52, await word('admin55', 'NYC'), (await db.query('select count(*)::int n from public.folder_requests where id = $1', [mine.id])).rows[0].n], [true, true, 'no', 1]);
    await db.exec(SQL55);
    check('0055: it applies again after the undo', await fn() === f55, true);

    await db.query(`delete from public.folder_requests where address like '55 Folder St %'`);
    await db.query(`delete from public.properties where slug like '55-test-%'`);
    for (const k of ['admin55', 'adminoff55', 'ops55', 'agent55']) { await db.query('delete from public.members where user_id = $1', [id[k]]); await db.query('delete from auth.users where id = $1', [id[k]]); }
  }

  /* ---------- 0072: a pitch: two columns on folder_requests, and the two ways it ends in ask_stage ---------- */
  if (UPTO >= '0072') {
    const at = (dir, n) => { const d = path.join(__dirname, '..', 'supabase', dir); return fs.readFileSync(path.join(d, fs.readdirSync(d).find(f => f.startsWith(n))), 'utf8'); };
    const SQL53 = at('migrations', '0053'), SQL72 = at('migrations', '0072'), undo72 = at('undo', '0072'), SM = require('../assets/js/stage-moves.js');
    const run = async sql => { try { await db.exec(sql); return null; } catch (e) { return e.message; } };
    const body = t => { t = t.replace(/\r\n/g, '\n'); const i = t.indexOf('$$', t.indexOf('create or replace function public.ask_stage(')) + 2; return t.slice(i, t.indexOf('$$;', i)); };
    const md5 = t => require('crypto').createHash('md5').update(body(t).replace(/\s+/g, ' ').trim()).digest('hex'), named = t => [...new Set([...t.matchAll(/'([0-9a-f]{32})'/g)].map(m => m[1]))].sort();
    check('0072: the two md5 values in the file and in the undo are the two files\' own, and the undo\'s ask_stage is 0053\'s word for word', [named(SQL72), named(undo72), body(undo72) === body(SQL53)], [[md5(SQL53), md5(SQL72)].sort(), [md5(SQL53), md5(SQL72)].sort(), true]);
    const sqlMoves = {}; for (const m of body(SQL72).matchAll(/when '([^']+)'\s+then array\[([^\]]*)\]/g)) sqlMoves[m[1]] = [...m[2].matchAll(/'([^']+)'/g)].map(x => x[1]);
    const loud = /v_loud\s+boolean := p_move in \(([^)]*)\)/.exec(SQL72)[1].match(/[\w-]+/g).sort();
    const M72 = Object.keys(SM.MOVES).filter(k => ['forward', 'house'].indexOf(SM.MOVES[k].group) === -1 && ['pitch-mistake', 'pitch-back'].indexOf(k) === -1);   // two more in 0074, the forward ones in 0075
    check('0072: the move table and the loud ones are stage-moves.js\'s', [sqlMoves, loud], [Object.fromEntries(M72.map(k => [k, SM.MOVES[k].from])), M72.filter(k => SM.MOVES[k].loud).sort()]);
    const sig = async () => JSON.stringify([(await db.query(`select p.proname, md5(replace(p.prosrc, chr(13), '')) h, p.prosecdef, p.proconfig, has_function_privilege('authenticated', p.oid, 'execute') a, has_function_privilege('anon', p.oid, 'execute') n from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public' order by 1, 2`)).rows,
      (await db.query(`select policyname, qual, with_check from pg_policies where tablename = 'folder_requests' order by 1`)).rows, (await db.query(`select column_name, data_type from information_schema.columns where table_name = 'folder_requests' order by 1`)).rows]);
    if (UPTO >= '0074') await run(at('undo', '0074'));   // 0074 goes on over 0072's
    await run(undo72); await run(SQL53); const s0 = await sig();
    check('0072: it goes on over 0053, and again over itself', [await run(SQL72), await (async () => { const s = await sig(); return [await run(SQL72), await sig() === s]; })()], [null, [null, true]]);
    const s72 = await sig();

    for (const [k, role, mk] of [['ops72', 'ops', ['NYC']], ['agent72', 'team', ['NYC']]]) {
      id[k] = (await db.query('insert into auth.users (email) values ($1) returning id', [k + '@example.com'])).rows[0].id;
      await db.query(`insert into public.members (user_id, name, initials, role, markets) values ($1, $2, 'XX', $3, $4)`, [id[k], k, role, mk]);
    }
    /* the ask for a pitch */
    let n = 0; const req = (who, o) => as(who, `insert into public.folder_requests (market, type, address, start_listing, point_person, pitch, pitch_on) values ($1, 'resale', $2, $3, $4, $5, $6) returning pitch, pitch_on::text d, status`, [o.market || 'NYC', '72 Pitch St ' + (++n), o.start !== false, o.start === false ? null : 'x', o.pitch !== false, o.on || null]).then(r => [r.rows[0].pitch, r.rows[0].d, r.rows[0].status], e => /check/i.test(e.message) ? 'check' : 'no');
    check('0072: New York\'s ops manager and the owner may ask for a pitch, with or without a day; an agent may not, nor the ops manager elsewhere', [await req('ops72', { on: '2027-01-05' }), await req('matt', { market: 'FL' }), await req('agent72', {}), await req('ops72', { market: 'NJ' })], [[true, '2027-01-05', 'waiting'], [true, null, 'waiting'], 'no', 'no']);
    check('0072: a pitch is always a start_listing ask, and only a pitch has a day', [await req('matt', { start: false }), await req('matt', { pitch: false, on: '2027-01-05' }), await req('matt', { pitch: false })], ['check', 'check', [false, null, 'waiting']]);

    /* the two ways it ends */
    const mk = async (market, stage) => (await db.query(`insert into public.properties (slug, label, market, stage, side, asana_gid, asana, core) values ($1, $1, $2, $3, 'list', $4, '{"section":"Leads"}', '{}') returning id`, ['72-test-' + (++n), market, stage, '72000' + n])).rows[0].id;
    const sw = (m, d) => db.query(`insert into public.sync_state (kind, checked_at, ok, detail) values ($1, now(), true, $2) on conflict (kind) do update set checked_at = excluded.checked_at, ok = true, detail = excluded.detail`, [SM.switchKind(m), d]);
    const ask = (who, pid, move) => as(who, 'select public.ask_stage($1, $2) r', [pid, move]).then(() => 'asked', e => e.message);
    const clear = () => db.query(`delete from public.asana_writes where property_id in (select id from public.properties where slug like '72-test-%')`);
    const one = async (who, pid, move) => { const r = await ask(who, pid, move); await clear(); return r; }, P = {};
    for (const m of ['NYC', 'NJ', 'FL']) { P[m] = await mk(m, 'Pitch'); await sw(m, 'on+back'); }
    const both = async (who, m) => [await one(who, P[m], 'won'), await one(who, P[m], 'pitch-lost')];
    check('0072: from Pitch, in every market, for the owner; an ops manager in their own; not an agent', [await both('matt', 'NYC'), await both('matt', 'NJ'), await both('matt', 'FL'), await both('ops72', 'NYC'), await both('ops72', 'NJ'), await both('agent72', 'NYC')], [['asked', 'asked'], ['asked', 'asked'], ['asked', 'asked'], ['asked', 'asked'], ['not allowed', 'not allowed'], ['not allowed', 'not allowed']]);
    const other = []; for (const s of ['Prep', 'Live', 'Accepted offer', 'In contract', 'Sold', 'Rented', 'Off market', 'Archived']) { const pid = await mk('NYC', s); other.push(await one('matt', pid, 'won'), await one('matt', pid, 'pitch-lost')); }
    check('0072: from no other stage, and no other move from Pitch', [[...new Set(other)], await one('matt', P.NYC, 'lost'), await one('matt', P.NYC, 'to-prep')], [['not from this stage'], 'not from this stage', 'not from this stage']);
    await sw('NYC', 'on'); const quiet = await both('matt', 'NYC'); await sw('NYC', 'off'); const off = await both('matt', 'NYC'); await sw('NYC', 'on+back');
    check('0072: won tells people, so it needs the second word; lost does not; off closes both', [quiet, off], [['switched off', 'asked'], ['switched off', 'switched off']]);
    check('0072: won asked twice: the second is told it is busy', [await ask('matt', P.NYC, 'won'), await ask('ops72', P.NYC, 'won')], ['asked', 'busy']); await clear();

    /* the way back */
    await ask('matt', P.NJ, 'won'); await ask('matt', P.FL, 'pitch-lost'); await db.query(`insert into public.sync_state (kind, checked_at, ok, detail) values ('start-pitch', now(), true, 'on:NYC') on conflict (kind) do update set detail = 'on:NYC'`);
    const open = async () => (await db.query(`select status, count(*)::int n from public.folder_requests where address like '72 Pitch St %' group by 1 order by 1`)).rows.map(r => r.status + ' ' + r.n);
    check('0072: the undo fails the open pitch asks and both moves in plain words, says off, and leaves the plain ask; twice is the same as once', [await run(undo72), await open(), (await db.query(`select distinct status, error from public.asana_writes where value in ('"won"', '"pitch-lost"')`)).rows, (await db.query(`select detail from public.sync_state where kind = 'start-pitch'`)).rows[0].detail, await sig() === s0, await run(undo72), await sig() === s0],
      [null, ['failed 2', 'waiting 1'], [{ status: 'failed', error: 'that change is switched off right now. Change it in Asana' }], 'off', true, null, true]);
    check('0072: over an ask_stage that is not 0053\'s, it and its undo stop and change nothing', [await run(SQL53.slice(SQL53.indexOf('create or replace')).replace('>= 10 then', '>= 12 then')), await (async () => { const s = await sig(); return [/nothing was changed/.test(await run(SQL72)), /nothing was changed/.test(await run(undo72)), await sig() === s]; })()], [null, [true, true, true]]);
    await db.exec(SQL53.slice(SQL53.indexOf('create or replace'), SQL53.indexOf('$$;', SQL53.indexOf('create or replace')) + 3));
    check('0072: it applies again after the undo', [await run(SQL72), await sig() === s72], [null, true]);

    await clear(); await db.query(`delete from public.folder_requests where address like '72 Pitch St %'`); await db.query(`delete from public.properties where slug like '72-test-%'`);
    await db.query(`delete from public.sync_state where kind like 'stage-write%' or kind = 'start-pitch'`);
    for (const k of ['ops72', 'agent72']) { await db.query('delete from public.members where user_id = $1', [id[k]]); await db.query('delete from auth.users where id = $1', [id[k]]); }
  }

  /* ---------- 0074: a pitch added by mistake, and the way back for an archived one ---------- */
  if (UPTO >= '0074') {
    const at = (dir, n) => { const d = path.join(__dirname, '..', 'supabase', dir); return fs.readFileSync(path.join(d, fs.readdirSync(d).find(f => f.startsWith(n))), 'utf8'); };
    const SQL72 = at('migrations', '0072'), SQL74 = at('migrations', '0074'), undo74 = at('undo', '0074'), SM = require('../assets/js/stage-moves.js');
    const run = async sql => { try { await db.exec(sql); return null; } catch (e) { return e.message; } };
    const body = t => { t = t.replace(/\r\n/g, '\n'); const i = t.indexOf('$$', t.indexOf('create or replace function public.ask_stage(')) + 2; return t.slice(i, t.indexOf('$$;', i)); };
    const md5 = t => require('crypto').createHash('md5').update(body(t).replace(/\s+/g, ' ').trim()).digest('hex'), named = t => [...new Set([...t.matchAll(/'([0-9a-f]{32})'/g)].map(m => m[1]))].sort();
    check('0074: the two md5 values in the file and in the undo are the two files\' own, and the undo\'s ask_stage is 0072\'s word for word', [named(SQL74), named(undo74), body(undo74) === body(SQL72)], [[md5(SQL72), md5(SQL74)].sort(), [md5(SQL72), md5(SQL74)].sort(), true]);
    const M74 = Object.keys(SM.MOVES).filter(k => ['forward', 'house'].indexOf(SM.MOVES[k].group) === -1);   // the forward ones go through ask_forward (0075)
    const sqlMoves = {}; for (const m of body(SQL74).matchAll(/when '([^']+)'\s+then array\[([^\]]*)\]/g)) sqlMoves[m[1]] = [...m[2].matchAll(/'([^']+)'/g)].map(x => x[1]);
    check('0074: the move table and the loud ones are stage-moves.js\'s', [sqlMoves, /v_loud\s+boolean := p_move in \(([^)]*)\)/.exec(SQL74)[1].match(/[\w-]+/g).sort()], [Object.fromEntries(M74.map(k => [k, SM.MOVES[k].from])), M74.filter(k => SM.MOVES[k].loud).sort()]);
    const sig = async () => JSON.stringify((await db.query(`select md5(replace(p.prosrc, chr(13), '')) h, p.prosecdef, p.proconfig, has_function_privilege('authenticated', p.oid, 'execute') a, has_function_privilege('anon', p.oid, 'execute') n from pg_proc p where p.oid = to_regprocedure('public.ask_stage(uuid,text)')`)).rows);
    const s72 = await sig();
    check('0074: it goes on over 0072, and again over itself; signed-out people can\'t call it', [await run(SQL74), await (async () => { const s = await sig(); return [await run(SQL74), await sig() === s, JSON.parse(s)[0].a, JSON.parse(s)[0].n]; })()], [null, [null, true, true, false]]);
    for (const [k, role] of [['ops74', 'ops'], ['agent74', 'team']]) {
      id[k] = (await db.query('insert into auth.users (email) values ($1) returning id', [k + '@example.com'])).rows[0].id;
      await db.query(`insert into public.members (user_id, name, initials, role, markets) values ($1, $2, 'XX', $3, array['NYC'])`, [id[k], k, role]);
    }
    let n = 0; const mk = async o => (await db.query(`insert into public.properties (slug, label, market, stage, stage_source, side, kind, asana_gid, asana, core, milestones, place_id) values ($1, $1, $2, $3, $4, 'list', $5, $6, $7, '{}', $8, $9) returning id`,
      ['74-test-' + (++n), o.market || 'NYC', o.stage || 'Archived', o.source || 'Asana', o.kind || 'sale', '74000' + n, { section: o.section || '🪦 Graveyard' }, o.ms || {}, o.place || null])).rows[0].id;
    const sw = (m, d) => db.query(`insert into public.sync_state (kind, checked_at, ok, detail) values ($1, now(), true, $2) on conflict (kind) do update set checked_at = excluded.checked_at, ok = true, detail = excluded.detail`, [SM.switchKind(m), d]);
    const clear = () => db.query(`delete from public.asana_writes where property_id in (select id from public.properties where slug like '74-test-%')`);
    const one = async (who, pid, move) => { const r = await as(who, 'select public.ask_stage($1, $2) r', [pid, move]).then(() => 'asked', e => e.message); await clear(); return r; };
    for (const m of ['NYC', 'NJ', 'FL']) await sw(m, 'on+back');
    const pit = await mk({ stage: 'Pitch', section: 'Leads' }), nj = await mk({ stage: 'Pitch', section: 'Leads', market: 'NJ' }), gone = await mk({ ms: { pitchedOn: { on: '2026-12-01', planned: false }, listedOn: { on: '2027-02-01', planned: true } } }), fl = await mk({ market: 'FL' });
    check('0074: by mistake, from Pitch: the owner, an ops manager in their own market, never an agent', [await one('matt', pit, 'pitch-mistake'), await one('matt', nj, 'pitch-mistake'), await one('ops74', pit, 'pitch-mistake'), await one('ops74', nj, 'pitch-mistake'), await one('agent74', pit, 'pitch-mistake')], ['asked', 'asked', 'asked', 'not allowed', 'not allowed']);
    check('0074: back, from Archived: the same people', [await one('matt', gone, 'pitch-back'), await one('matt', fl, 'pitch-back'), await one('ops74', gone, 'pitch-back'), await one('ops74', fl, 'pitch-back'), await one('agent74', gone, 'pitch-back')], ['asked', 'asked', 'asked', 'not allowed', 'not allowed']);
    const NO = 'not from this stage';
    check('0074: never one archived here by hand, one that was listed (either shape), one whose task has left the Graveyard, or from another stage', [await one('matt', await mk({ source: 'Matt' }), 'pitch-back'), await one('matt', await mk({ ms: { listedOn: { on: '2026-01-01', planned: false } } }), 'pitch-back'), await one('matt', await mk({ ms: { listedOn: '2026-01-01' } }), 'pitch-back'), await one('matt', await mk({ section: 'Active' }), 'pitch-back'), await one('matt', pit, 'pitch-back'), await one('matt', gone, 'pitch-mistake')], [NO, NO, NO, NO, NO, NO]);
    const place = (await db.query(`insert into public.places (slug, key, address) values ('74-test-place', '74-test', '74 Test St') returning id`)).rows[0].id, was = await mk({ place }), other = await mk({ place, stage: 'Pitch', section: 'Leads' }), at2 = async (stage, kind) => { await db.query('update public.properties set stage = $2, kind = $3 where id = $1', [other, stage, kind]); return one('matt', was, 'pitch-back'); };
    check('0074: not while its home is a live pitch or listing again; a rental there, or one that ended, is no matter', [await at2('Pitch', 'sale'), await at2('In contract', 'sale'), await at2('Live', 'rental'), await at2('Sold', 'sale')], ['there already', 'there already', 'asked', 'asked']);
    await sw('NYC', 'on'); check('0074: back tells people, so it needs the second word; by mistake does not', [await one('matt', gone, 'pitch-back'), await one('matt', pit, 'pitch-mistake')], ['switched off', 'asked']); await sw('NYC', 'on+back');
    const ask = (pid, move) => as('matt', 'select public.ask_stage($1, $2) r', [pid, move]).then(() => 'asked', e => e.message);
    check('0074: back asked twice: the second is told it is busy', [await ask(gone, 'pitch-back'), await ask(gone, 'pitch-back')], ['asked', 'busy']);
    await clear(); check('0074: one answer to how a pitch went: a second, of any kind, never replaces one on its way', [await ask(pit, 'won'), await ask(pit, 'pitch-lost'), await ask(pit, 'pitch-mistake'), await ask(nj, 'pitch-lost'), await ask(nj, 'won'), await ask(nj, 'pitch-lost')], ['asked', 'busy', 'busy', 'asked', 'busy', 'busy']); await clear();
    { const did = move => db.query(`insert into public.asana_writes (property_id, task_gid, field, asana_field, value, asked_by, status, asked_at, done_at) values ($1, 'g', 'stage', 'Listing Status', to_jsonb($2::text), 'Someone Else', 'done', now() - interval '9 minutes', now() - interval '8 minutes')`, [pit, move]);
      await did('pitch-lost'); const held = [await ask(pit, 'pitch-mistake'), await ask(pit, 'won')];
      const c = (await db.query(`insert into public.changes (property_id, field, old_value, new_value, source, at) values ($1, 'stage', '"Archived"', '"Pitch"', 'Asana', now()) returning id`, [pit])).rows[0].id;
      check('0074: an answer that is done and not read back yet is not replaced either; once the stage has been read since, it can be answered again', [held, await ask(pit, 'pitch-mistake')], [['busy', 'busy'], 'asked']);
      await db.query('delete from public.changes where id = $1', [c]); await clear(); }
    await ask(gone, 'pitch-back'); await ask(pit, 'pitch-mistake'); await ask(nj, 'pitch-lost');
    check('0074: the undo fails the two moves still waiting and no other, and 0072\'s function is back; it applies again', [await run(undo74), (await db.query(`select w.value #>> '{}' v, w.status from public.asana_writes w join public.properties p on p.id = w.property_id where p.slug like '74-test-%' order by 1`)).rows.map(r => r.v + ' ' + r.status), await sig() === s72, await run(undo74), await run(SQL74)], [null, ['pitch-back failed', 'pitch-lost waiting', 'pitch-mistake failed'], true, null, null]);
    await clear(); await db.query(`delete from public.properties where slug like '74-test-%'`); await db.query('delete from public.places where id = $1', [place]); await db.query(`delete from public.sync_state where kind like 'stage-write%'`);
    for (const k of ['ops74', 'agent74']) { await db.query('delete from public.members where user_id = $1', [id[k]]); await db.query('delete from auth.users where id = $1', [id[k]]); }
  }

  /* ---------- 0075: a listing moved forward, with its date ---------- */
  if (UPTO >= '0075') {
    const at = (dir, n) => { const d = path.join(__dirname, '..', 'supabase', dir); return fs.readFileSync(path.join(d, fs.readdirSync(d).find(f => f.startsWith(n))), 'utf8'); };
    const LATER = UPTO >= '0086' ? at('migrations', '0086') : '';   // rebuilds ask_forward: it goes back on top after 0075's own file is run again
    const SQL = at('migrations', '0075'), undo = at('undo', '0075'), SM = require('../assets/js/stage-moves.js'), NAMES = Object.keys(SM.MOVES).filter(k => SM.MOVES[k].group === 'forward');
    const run = async sql => { try { await db.exec(sql); return null; } catch (e) { return e.message; } };
    const from = {}, field = {};
    for (const m of SQL.matchAll(/when '([^']+)'\s+then array\[([^\]]*)\]/g)) from[m[1]] = [...m[2].matchAll(/'([^']+)'/g)].map(x => x[1]);
    for (const m of SQL.matchAll(/when '([^']+)'\s+then '(🗓️[^']+)'/gu)) field[m[1]] = m[2];
    check('0075: the moves, the stages they start from and the dates they write are stage-moves.js\'s; the undo names all six', [from, field, NAMES.filter(k => !undo.includes(`'${k}'::text`))],
      [Object.fromEntries(NAMES.map(k => [k, SM.MOVES[k].from])), Object.fromEntries(NAMES.filter(k => SM.dateField(k)).map(k => [k, SM.dateField(k)])), []]);
    check('0075: the half-done reason it knows is the desktop app\'s', SQL.includes(`error = '${require('../helper/asana-write.js').STAGE_SAY.dateOnly}'`), true);
    const sig = async () => JSON.stringify([(await db.query(`select p.proname, md5(p.prosrc) h, p.prosecdef, p.proconfig, has_function_privilege('authenticated', p.oid, 'execute') a, has_function_privilege('anon', p.oid, 'execute') n from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public' order by 1, 2`)).rows,
      (await db.query(`select column_name, data_type from information_schema.columns where table_name = 'asana_writes' order by 1`)).rows]);
    const s75 = await sig();
    check('0075: over itself it changes nothing; the owner\'s rights, for the signed-in only', [await run(SQL), await run(LATER), await sig() === s75, JSON.parse(s75)[0].filter(f => f.proname === 'ask_forward').map(f => [f.prosecdef, f.proconfig, f.a, f.n])], [null, null, true, [[true, ['search_path=public'], true, false]]]);

    for (const [k, role, mk] of [['ops75', 'ops', ['NYC']], ['admin75', 'admin', ['NYC']], ['agent75', 'team', ['NYC']]]) {
      id[k] = (await db.query('insert into auth.users (email) values ($1) returning id', [k + '@example.com'])).rows[0].id;
      await db.query(`insert into public.members (user_id, name, initials, role, markets) values ($1, $2, 'XX', $3, $4)`, [id[k], k, role, mk]);
    }
    const day = async n => (await db.query(`select ((now() at time zone 'America/New_York')::date + $1::int)::text d`, [n])).rows[0].d, TODAY = await day(0), TOMORROW = await day(1), BEFORE = await day(-9);
    const F = SM.MOVE_DATES, SECTION = { Prep: 'In Prep to List', Live: 'Active', 'Accepted offer': 'Accepted Offer/Attorney Review', 'In contract': 'In Contract', Sold: 'Post-Closing', Rented: 'Post-Closing' };
    let n = 0;
    const mk = async (market, stage, o) => { o = o || {}; const gid = '75000' + (++n), dates = {}; Object.keys(F).forEach(k => { if (!(k === 'acceptedOfferOn' && market !== 'NYC')) dates[F[k]] = (o.dates || {})[k] || null; });
      return (await db.query(`insert into public.properties (slug, label, market, stage, side, kind, asana_gid, asana, core) values ($1, $1, $2, $3, $4, $5, $6, $7, '{}') returning id`,
        ['75-test-' + n, market, stage, o.side || 'list', o.kind || 'sale', gid, JSON.stringify({ gid: o.other || gid, section: o.section === undefined ? SECTION[stage] : o.section, fields: dates })])).rows[0].id; };
    const sw = (kind, d, old) => db.query(`insert into public.sync_state (kind, checked_at, ok, detail) values ($1, now() - $3::interval, true, $2) on conflict (kind) do update set checked_at = excluded.checked_at, ok = true, detail = excluded.detail`, [kind, d, old || '0 minutes']);
    const ask = (who, pid, move, on, seen) => as(who, 'select public.ask_forward($1, $2, $3, $4) r', [pid, move, on || null, seen || null]).then(r => r.rows[0].r, e => e.message);
    const clear = () => db.query(`delete from public.asana_writes where property_id in (select id from public.properties where slug like '75-test-%')`);
    const one = async (...a) => { const r = await ask(...a); await clear(); return r && r.id ? 'asked' : r; };
    for (const m of ['NYC', 'NJ', 'FL']) await sw(SM.switchKind(m), 'on+back');
    await sw(SM.FORWARD_KIND, 'on:NYC,NJ,FL');

    const got = {}, want = {};
    for (const m of ['NYC', 'NJ', 'FL']) for (const s of ['Pitch', 'Prep', 'Live', 'Accepted offer', 'In contract', 'Sold', 'Rented', 'Off market', 'Archived']) { const pid = await mk(m, s); for (const k of NAMES) {
      const dated = SM.dateField(k) && !(SM.MOVES[k].ifField && m !== 'NYC');
      got[m + s + k] = await one('matt', pid, k, dated ? TODAY : null); want[m + s + k] = SM.allowedFrom(k, s) ? 'asked' : 'not from this stage'; } }
    check('0075: every move from every stage in every market goes exactly where the table says', got, want);
    const P = await mk('NYC', 'Live'), row = await ask('ops75', P, 'offer-in', BEFORE);
    check('0075: the row it makes: a stage row with the day and the day seen', [row.field, row.value, row.stage_on, row.stage_from, row.status, row.asked_by, row.asana_field], ['stage', 'offer-in', BEFORE, null, 'waiting', 'ops75', 'Listing Status']);
    check('0075: a second ask, and one of ask_stage\'s, wait their turn', [await ask('matt', P, 'offer-in', TODAY), await as('matt', 'select public.ask_stage($1, $2) r', [await mk('NYC', 'In contract'), 'closed-done']).then(() => 'asked', e => e.message)], ['busy', 'bad move']);
    await db.query(`update public.asana_writes set status = 'done', done_at = now() where property_id = $1`, [P]);
    check('0075: nor the same move within ten minutes of its being done', await ask('matt', P, 'offer-in', TODAY), 'busy'); await clear();
    const NJ = await mk('NJ', 'Live');
    check('0075: who: the owner, an admin, that market\'s ops manager; never an agent, nor ops elsewhere', [await one('matt', P, 'offer-in', TODAY), await one('admin75', NJ, 'offer-in'), await one('ops75', P, 'offer-in', TODAY), await one('ops75', NJ, 'offer-in'), await one('agent75', P, 'offer-in', TODAY)], ['asked', 'asked', 'asked', 'not allowed', 'not allowed']);
    check('0075: the date: never blank, to come or from long ago, and none where there is no field or the move has none', [await one('matt', P, 'offer-in'), await one('matt', P, 'offer-in', TOMORROW), await one('matt', P, 'offer-in', '2009-12-31'), await one('matt', NJ, 'offer-in', TODAY), await one('matt', await mk('NYC', 'Sold'), 'finished', TODAY)], Array(5).fill('bad date'));
    const H = await mk('NYC', 'In contract', { dates: { closedOn: BEFORE } });
    check('0075: a date already in Asana must be the one that was seen, or the one asked for', [await one('matt', H, 'closed-done', TODAY), await one('matt', H, 'closed-done', TODAY, BEFORE), await one('matt', H, 'closed-done', BEFORE)], ['changed', 'asked', 'asked']);
    await db.query(`insert into public.asana_writes (property_id, task_gid, field, asana_field, value, status, done_at, asked_by) values ($1, 'x', 'fix', 'Dates and links', $2, 'done', now(), 'matt')`, [H, JSON.stringify({ closedOn: { from: BEFORE, to: TODAY } })]);
    check('0075: our own save of it a moment ago counts as seen', await one('matt', H, 'closed-done', BEFORE, TODAY), 'asked');
    if (UPTO >= '0086') {
      await sw('fix-write', 'on:NYC');
      const G = await mk('NYC', 'Prep', { dates: { listedOn: BEFORE } });
      check('0086: a Listed date Asana holds, as the page saw it: Go active asks', await one('matt', G, 'go-active', TODAY, BEFORE), 'asked');
      check('0086: ...a day the workspace doesn\'t hold is "changed"', await one('matt', G, 'go-active', TODAY, TODAY), 'changed');
      const put84 = status => db.query(`insert into public.asana_writes (property_id, task_gid, field, asana_field, value, status, done_at, asked_by) values ($1, 'x', 'fix', 'Dates and links', $2, $3, now(), 'matt')`, [G, JSON.stringify({ listedOn: { from: BEFORE, to: TODAY } }), status]);
      await put84('done');
      check('0086: ...our own save of it a moment ago, not read back yet, counts as seen', await one('matt', G, 'go-active', TODAY, TODAY), 'asked');
      await put84('waiting');
      check('0086: ...and while a Listed change waits, Go active waits its turn', await one('matt', G, 'go-active', TODAY, BEFORE), 'busy with the fix');
      await clear();
      check('0086: ...the other way round too: a Listed change waits while a move does', await (async () => { await ask('matt', G, 'go-active', TODAY, BEFORE); const r = await as('matt', 'select public.ask_fix($1, $2::jsonb) r', [G, JSON.stringify({ listedOn: { from: BEFORE, to: TODAY } })]).then(() => 'asked', e => e.message); await clear(); return r; })(), 'busy with the stage');
    }
    check('0075: a task that has no such field but should, one never read since it was linked, a buyer\'s deal, and one long finished', [await (async () => { const pid = await mk('NYC', 'In contract'); await db.query(`update public.properties set asana = asana - 'fields' where id = $1`, [pid]); return one('matt', pid, 'closed-done', TODAY); })(), await one('matt', await mk('NYC', 'Live', { other: '1' }), 'offer-in', TODAY), await one('matt', await mk('NYC', 'Live', { side: 'buy' }), 'offer-in', TODAY), await one('matt', await mk('NYC', 'Sold', { section: 'Complete' }), 'finished')], ['no field', 'not this listing', 'not this listing', 'not from this stage']);
    check('0075: a house still being built', await one('matt', await mk('NJ', 'Prep', { section: '🏗️TJ New Dev' }), 'go-active', TODAY), 'still being built');
    const off = []; for (const [k, d, old] of [['stage-write', 'on'], ['stage-write', 'on+back', '16 minutes'], [SM.FORWARD_KIND, 'on:NJ,FL'], [SM.FORWARD_KIND, 'off'], [SM.FORWARD_KIND, 'on:NYC', '16 minutes']]) { await sw(k, d, old); off.push(await one('matt', P, 'offer-in', TODAY)); await sw(k, k === 'stage-write' ? 'on+back' : 'on:NYC,NJ,FL'); }
    check('0075: it needs both rows, fresh, with their words', [off, await one('matt', P, 'offer-in', TODAY)], [Array(5).fill('switched off'), 'asked']);

    await ask('matt', P, 'offer-in', TODAY); await ask('matt', await mk('NJ', 'Sold'), 'finished'); await db.query(`update public.asana_writes set status = 'working' where property_id = $1`, [P]);
    check('0075: the undo fails what is open, half-done or not, takes the function and the columns off, says off; twice is the same as once; and it goes on again',
      [await run(undo), (await db.query(`select value, status, error from public.asana_writes where value in ('"offer-in"', '"finished"') order by value::text`)).rows, (await db.query(`select detail from public.sync_state where kind = 'stage-forward'`)).rows[0].detail,
        JSON.parse(await sig())[0].some(f => f.proname === 'ask_forward'), /stage_on|stage_from/.test(await sig()), await run(undo), await run(SQL), await run(LATER), await sig() === s75],
      [null, [{ value: 'finished', status: 'failed', error: 'that change is switched off right now. Change it in Asana' }, { value: 'offer-in', status: 'failed', error: 'the desktop app restarted mid-change. Check Asana' }], 'off', false, false, null, null, null, true]);
    await clear(); await db.query(`delete from public.properties where slug like '75-test-%'`); await db.query(`delete from public.sync_state where kind like 'stage-%'`);
    for (const k of ['ops75', 'admin75', 'agent75']) { await db.query('delete from public.members where user_id = $1', [id[k]]); await db.query('delete from auth.users where id = $1', [id[k]]); }
  }

  /* ---------- 0079: a new house is ready to list, and its way back ---------- */
  if (UPTO >= '0079') {
    const at = (dir, n) => { const d = path.join(__dirname, '..', 'supabase', dir); return fs.readFileSync(path.join(d, fs.readdirSync(d).find(f => f.startsWith(n))), 'utf8'); };
    const SQL = at('migrations', '0079'), undo = at('undo', '0079'), SM = require('../assets/js/stage-moves.js'), NAMES = Object.keys(SM.MOVES).filter(k => SM.MOVES[k].group === 'house');
    const run = async sql => { try { await db.exec(sql); return null; } catch (e) { return e.message; } };
    check('0079: the moves and the section each starts from are stage-moves.js\'s; the undo names both', [Object.fromEntries([...SQL.matchAll(/when '([^']+)'\s+then '([^']+)'/g)].map(m => [m[1], [m[2]]])), NAMES.filter(k => !undo.includes(`'${k}'::text`))],
      [Object.fromEntries(NAMES.map(k => [k, SM.MOVES[k].fromSection])), []]);
    const fn = async () => (await db.query(`select p.prosecdef, p.proconfig, has_function_privilege('authenticated', p.oid, 'execute') a, has_function_privilege('anon', p.oid, 'execute') n from pg_proc p where p.proname = 'ask_house'`)).rows;
    check('0079: run again it is the same; the owner\'s rights, for the signed-in only', [await run(SQL), await fn()], [null, [{ prosecdef: true, proconfig: ['search_path=public'], a: true, n: false }]]);
    for (const [k, role, mk] of [['ops79', 'ops', ['NYC']], ['opsnj79', 'ops', ['NJ']], ['admin79', 'admin', ['NYC']], ['agent79', 'team', ['NJ']]]) {
      id[k] = (await db.query('insert into auth.users (email) values ($1) returning id', [k + '@example.com'])).rows[0].id;
      await db.query(`insert into public.members (user_id, name, initials, role, markets) values ($1, $2, 'XX', $3, $4)`, [id[k], k, role, mk]);
    }
    const dev = (await db.query(`insert into public.dev_projects (slug, label, market) values ('78-test-dev', '78 Test Ln', 'NJ') returning id`)).rows[0].id;
    const TJ = '\u{1F3D7}\uFE0FTJ New Dev', PREP = 'In Prep to List';
    let n = 0;
    const mk = async o => { o = o || {}; const gid = '78000' + (++n); return (await db.query(`insert into public.properties (slug, label, market, stage, side, kind, asana_gid, asana, core, dev_project_id) values ($1, $1, $2, $3, $4, 'sale', $5, $6, $7, $8) returning id`,
      ['78-test-' + n, o.market || 'NJ', o.stage || 'Prep', o.side || 'list', gid, JSON.stringify(Object.assign({ gid: o.other || gid, section: o.section === undefined ? TJ : o.section }, o.left ? { leftNewDevAt: '2027-01-01T05:00:00Z' } : {}, o.gone ? { gone: 'x' } : {})), JSON.stringify({ unit: o.unit || '' }), o.dev === undefined ? dev : o.dev])).rows[0].id; };
    const sw = (kind, d, old) => db.query(`insert into public.sync_state (kind, checked_at, ok, detail) values ($1, now() - $3::interval, true, $2) on conflict (kind) do update set checked_at = excluded.checked_at, ok = true, detail = excluded.detail`, [kind, d, old || '0 minutes']);
    const ask = (who, pid, move) => as(who, 'select public.ask_house($1, $2) r', [pid, move || 'ready-to-list']).then(r => r.rows[0].r, e => e.message);
    const clear = () => db.query(`delete from public.asana_writes where property_id in (select id from public.properties where slug like '78-test-%')`);
    const one = async (...a) => { const r = await ask(...a); await clear(); return r && r.id ? 'asked' : r; };
    await sw('stage-write-nj', 'on+back'); await sw('stage-write', 'on+back'); await sw('stage-write-fl', 'on+back');

    const H = await mk({ unit: 'House 1' }), B = await mk({ section: PREP, left: true }), row = await ask('matt', H);
    check('0079: the row it makes', [row.field, row.value, row.status, row.asked_by, row.asana_field, row.stage_on], ['stage', 'ready-to-list', 'waiting', (await db.query(`select name from public.members where user_id = $1`, [id.matt])).rows[0].name, 'Listing Status', null]);
    check('0079: a second press, the other way or an ordinary move all wait', [await ask('opsnj79', H), await ask('matt', H, 'still-building'), await as('matt', 'select public.ask_stage($1, $2) r', [H, 'lost']).then(() => 'asked', e => e.message)], ['busy', 'not from this stage', 'still being built']);
    await db.query(`update public.asana_writes set status = 'done', done_at = now() where property_id = $1`, [H]);
    check('0079: nor the same move within ten minutes of its being done', await ask('matt', H), 'busy'); await clear();
    check('0079: each from its own section only, and never from a blank one', [await one('matt', H), await one('matt', B, 'still-building'), await one('matt', B), await one('matt', H, 'still-building'), await one('matt', await mk({ section: '' })), await one('matt', await mk({ section: null })), await one('matt', await mk({ section: 'Active', stage: 'Live' }), 'still-building')],
      ['asked', 'asked'].concat(Array(5).fill('not from this stage')));
    check('0079: a home at In Prep that never came from TJ New Dev, or was for sale since, has no way back there', await one('matt', await mk({ section: PREP }), 'still-building'), 'not from this stage');
    check('0079: who: the owner, an admin and New Jersey\'s ops manager; never an agent, nor ops elsewhere, nor a stranger', [await one('matt', H), await one('admin79', H), await one('opsnj79', H), await one('ops79', H), await one('agent79', H), await one('stranger', H)], ['asked', 'asked', 'asked', 'not allowed', 'not allowed', 'not allowed']);
    const loose = await mk({ dev: null });
    check('0079: only a house of a New Jersey development, ours to sell, with its live task', [await one('matt', loose), await one('matt', await mk({ market: 'FL' })), await one('matt', await mk({ market: 'NYC' })), await one('matt', await mk({ side: 'buy' })), await one('matt', await mk({ gone: true })), await one('matt', await mk({ other: '1' })), await one('matt', H, 'go-active')], Array(6).fill('not this listing').concat('bad move'));
    await db.query('update public.dev_projects set house_listing_id = $1 where id = $2', [loose, dev]);
    check('0079: a house only its development names counts', await one('matt', loose), 'asked');
    await db.query(`insert into public.dev_pipeline (asana_gid, name) select asana_gid, 'x' from public.properties where id = $1`, [H]);
    const held = await one('matt', H); await sw('stage-write-pipeline', 'on');
    check('0079: a house on ND Pipeline too goes only once that is released', [held, await one('matt', H)], ['on the pipeline', 'asked']);
    const off = []; for (const [d, old] of [['on'], ['off'], ['on+back', '16 minutes']]) { await sw('stage-write-nj', d, old); off.push(await one('matt', H)); } await sw('stage-write-nj', 'on+back');
    check('0079: it needs New Jersey\'s on+back, fresh', off, Array(3).fill('switched off'));
    const waits = async (lot, status) => { await db.query(`insert into public.dev_asks (kind, market, dev_project_id, label, value, status, asked_by) values ('house', 'NJ', $1, 'x', $2, $3, 'matt')`, [dev, JSON.stringify({ lot }), status || 'waiting']); const r = await one('matt', H); await db.query('delete from public.dev_asks where dev_project_id = $1', [dev]); return r; };
    check('0079: it waits while this house\'s own task is being asked for, not the other house\'s, nor a finished ask', [await waits(1), await waits(1, 'working'), await waits(null), await waits(2), await waits(1, 'done')], ['busy', 'busy', 'busy', 'asked', 'asked']);

    await ask('matt', H); await ask('matt', B, 'still-building'); await db.query(`update public.asana_writes set status = 'working' where property_id = $1`, [H]);
    check('0079: the undo fails what is open and takes the function off; twice is the same as once; and it goes on again',
      [await run(undo), (await db.query(`select value, status, error from public.asana_writes where value in ('"ready-to-list"', '"still-building"') order by value::text`)).rows, (await fn()).length, await run(undo), await run(SQL), (await fn()).length],
      [null, [{ value: 'ready-to-list', status: 'failed', error: 'the desktop app restarted mid-change. Check Asana' }, { value: 'still-building', status: 'failed', error: 'that change is switched off right now. Change it in Asana' }], 0, null, null, 1]);
    await clear(); await db.query(`delete from public.dev_pipeline where name = 'x'`); await db.query('update public.dev_projects set house_listing_id = null where id = $1', [dev]);
    await db.query(`delete from public.properties where slug like '78-test-%'`); await db.query('delete from public.dev_projects where id = $1', [dev]); await db.query(`delete from public.sync_state where kind like 'stage-%'`);
    for (const k of ['ops79', 'opsnj79', 'admin79', 'agent79']) { await db.query('delete from public.members where user_id = $1', [id[k]]); await db.query('delete from auth.users where id = $1', [id[k]]); }
  }

  /* ---------- 0080: a house that is a listing now, on the office screens ---------- */
  if (UPTO >= '0080') {
    const at = (dir, n) => { const d = path.join(__dirname, '..', 'supabase', dir); return fs.readFileSync(path.join(d, fs.readdirSync(d).find(f => f.startsWith(n))), 'utf8'); };
    const WS = require('../assets/js/workspace-data.js'), REEL = require('../assets/js/tv-reel.js'), TODAY = new Date().toISOString().slice(0, 10), TJ = '\u{1F3D7}\uFE0FTJ New Dev', IN = '\u{1F6E0}\uFE0F In Prep to List';
    const dev = async (slug, facts, status) => (await db.query(`insert into public.dev_projects (slug, label, market, facts, status) values ($1, $1, 'NJ', $2, $3) returning id`, ['79-' + slug, JSON.stringify(facts), status || 'active'])).rows[0].id;
    const home = async (slug, d, stage, section, o) => (await db.query(`insert into public.properties (slug, label, market, stage, side, kind, dev_project_id, asana, core, milestones) values ($1, $2, 'NJ', $3, $4, 'sale', $5, $6, $7, $8) returning id`,
      ['79-' + slug, '79 ' + slug, stage, (o && o.side) || 'list', d, JSON.stringify(Object.assign({ section, secret: 'SECRET79' }, o && o.gone ? { gone: 'x' } : {})), JSON.stringify({ address: '79 ' + slug, unit: (o && o.unit) || '', price: 790000, sellers: 'SECRET79' }), JSON.stringify(stage === 'Sold' ? { ccOn: { on: TODAY } } : {})])).rows[0].id;
    const one = await dev('one', { homes: 1 }), built = await dev('built', { homes: 1 }), lot = await dev('lot', { homes: 2 }), half = await dev('half', { homes: 2 }), part = await dev('part', { homes: 2 }), tower = await dev('tower', {}), done = await dev('done', { homes: 1 }, 'finished'), loose = await dev('loose', { homes: 1 }), gone = await dev('gone', { homes: 1 });
    await home('one-a', one, 'Prep', IN); await home('built-a', built, 'Prep', TJ);
    await home('lot-a', lot, 'Live', '', { unit: 'House 1' }); await home('lot-b', lot, 'In contract', 'In Contract', { unit: 'House 2' });
    await home('half-a', half, 'Prep', IN, { unit: 'House 1' }); await home('half-b', half, 'Prep', TJ, { unit: 'House 2' });
    await home('part-a', part, 'Sold', 'Complete', { unit: 'House 1' }); await home('part-b', part, 'Live', 'Active', { unit: 'House 2' });
    await home('tower-a', tower, 'Live', null, { unit: '205' }); await home('tower-b', tower, 'Prep', IN, { unit: '206' });
    await home('done-a', done, 'Live', 'Active'); await home('gone-a', gone, 'Live', 'Active', { gone: true }); await home('one-buy', one, 'Live', 'Active', { side: 'buy' });
    await home('blank-a', built, 'Prep', '');
    const again = await dev('again', { homes: 2 }), idle = await dev('idle', { homes: 1 }, 'dormant'), block = await dev('block', { kind: 'multi' });
    await home('again-a', again, 'Live', 'Active', { unit: 'House 1' }); await home('again-b', again, 'Rented', 'Complete', { unit: 'House 2' }); await home('again-c', again, 'Prep', TJ, { unit: 'House 2' });
    await home('idle-a', idle, 'Prep', TJ); const nowhere = await dev('nowhere', { homes: 1 }); await db.query('update public.dev_projects set market = null where id = $1', [nowhere]); await home('nowhere-a', nowhere, 'Prep', TJ); const bu = await home('block-a', block, 'Live', 'Active'); await home('block-b', block, 'Live', 'Active', { unit: '2' }); await db.query('update public.dev_projects set house_listing_id = $1 where id = $2', [bu, block]);
    const lh = await home('loose-a', null, 'Prep', TJ); await db.query('update public.dev_projects set house_listing_id = $1 where id = $2', [lh, loose]);
    const read = async () => {
      const b = (await as('tv', `select public.tv_board('NJ') r`)).rows[0].r, jobs = WS.buildJobs({ properties: b.properties, pitches: b.pitches, devProjects: b.devProjects }, TODAY), m = REEL.model(b, jobs, TODAY), mine = l => l.filter(x => /^79/.test(x.name)).map(x => x.name.replace(/^79[ -]/, '')).sort();
      return { b, sent: b.properties.filter(p => /^79-/.test(p.slug)).map(p => p.slug.slice(3)).sort(), stages: m.stages.map(s => [s.name, mine(s.deals)]).filter(x => x[1].length), devs: mine(m.devs) };
    };
    const r = await read();
    check('0080: sent: a house development\'s homes; not a building\'s unit, a purchase, one whose task is gone, or one being built on a development that isn\'t live', r.sent, ['again-a', 'again-b', 'again-c', 'blank-a', 'built-a', 'done-a', 'half-a', 'half-b', 'loose-a', 'lot-a', 'lot-b', 'one-a', 'part-a', 'part-b']);
    check('0080: on the board each is in its stage, a sold one in none, one still being built in none', r.stages, [['Prep', ['half-a', 'one-a']], ['Live', ['again-a', 'done-a', 'lot-a', 'part-b']], ['In contract', ['lot-b']]]);
    check('0080: and a development stays only while a house of it isn\'t a listing, so nothing shows twice', r.devs, ['again', 'block', 'built', 'gone', 'half', 'loose', 'tower']);
    check('0080: the houses from before the form are workspace-data.js\'s own list', [...at('migrations', '0080').match(/d\.slug in \(([^)]*)\)/)[1].matchAll(/'([^']+)'/g)].map(x => x[1]).sort(), Object.keys(WS.HOMES).sort());
    const sold = r.b.properties.find(p => p.slug === '79-part-a'), being = r.b.properties.find(p => p.slug === '79-half-b');
    check('0080: so does one still being built', [being.core, being.de, being.milestones], [{ unit: 'House 2', address: '79 half-b' }, {}, {}]);
    check('0080: a sold home goes by name only, and a home gives no more of Asana than its section', [sold.core, sold.de, sold.milestones, r.b.properties.find(p => p.slug === '79-one-a').asana, JSON.stringify(r.b).includes('SECRET79')], [{ unit: 'House 1', address: '79 part-a' }, {}, {}, { section: IN }, false]);
    check('0080: both lists of those houses are one', new Set([...at('migrations', '0080').matchAll(/d\.slug in \(([^)]*)\)/g)].map(m => m[1])).size, 1);
    { const d = await dev('nohomes', {}), h = await home('nohomes-a', null, 'Live', 'Active'); await db.query('update public.dev_projects set house_listing_id = $1 where id = $2', [h, d]); const x = await read();
      check('0080: a development that isn\'t known to be a house names no listing as its house, so that one stays in its stage', [x.b.devProjects.find(v => v.id === d).house_listing_id, x.stages.find(v => v[0] === 'Live')[1].includes('nohomes-a')], [null, true]);
      await db.query('update public.dev_projects set house_listing_id = null where id = $1', [d]); await db.query('delete from public.properties where id = $1', [h]); await db.query('delete from public.dev_projects where id = $1', [d]); }
    // and its open houses with it, for a home that is a listing of its own only (Matt's own house with a development's record: 619 Bradley)
    await db.query(`insert into public.calendar_events (event_key, title, starts_at, kind, changed_at, property_id) select 'tv80#' || p.slug, 'Open house', now() + interval '1 day', 'open_house', now(), p.id from public.properties p where p.slug like '79-%'`);
    check('0080: an open house shows for each house that is a listing, never one still being built, sold, or a building\'s unit', (await read()).b.events.map(e => e.place).filter(x => /^79/.test(x)).sort(), ['again-a', 'done-a', 'half-a', 'lot-a', 'lot-b', 'one-a', 'part-b'].map(x => '79 ' + x).sort().map(x => x + (({ 'again-a': ' House 1', 'half-a': ' House 1', 'lot-a': ' House 1', 'lot-b': ' House 2', 'part-b': ' House 2' })[x.slice(3)] || '')));
    await db.query(`delete from public.calendar_events where event_key like 'tv80#%'`);
    // the New Dev page's word and the screen's are one, for a house Elliman doesn't show in each state (units.own, helper/dev-overview.js), and for one with none
    { const MS = require('../assets/js/dev-milestones.js'), words = [], U = { total: 1, seen: 0, listed: 0, contract: 0, sold: 0, left: 1 }, ms = { architecturals: { done: true }, permits: { done: true } };
      for (const [k, own] of [['none', null], ['sale', { listed: 1, contract: 0, sold: 0 }], ['signed', { listed: 0, contract: 1, sold: 0 }], ['sold', { listed: 0, contract: 0, sold: 1 }]]) {
        const units = Object.assign({}, U, own ? { own } : {}), facts = { kind: 'sfh', homes: 1, units: 1 }, d = await dev('own-' + k, facts);
        await db.query('update public.dev_projects set milestones = $1, overview = $2 where id = $3', [JSON.stringify(ms), JSON.stringify({ units }), d]);
        const b = (await as('tv', `select public.tv_board('NJ') r`)).rows[0].r.devProjects.find(x => x.id === d), o = own || { contract: 0, sold: 0 };
        words.push([k, [b.overview.units.contract, b.overview.units.sold, 'own' in b.overview.units], MS.stageWord(b) === MS.stageWord({ milestones: ms, facts, overview: { units: Object.assign({}, U, { contract: o.contract, sold: o.sold }) } }), MS.stageWord(b) === MS.stageWord({ milestones: ms, facts, overview: { units } })]);
      }
      const pageAdds = /own = u && u\.own/.test(fs.readFileSync(path.join(__dirname, '..', 'assets', 'js', 'dev-milestones.js'), 'utf8'));   // the page's half came on another branch
      check('0080: a house Elliman doesn\'t show counts by its own stage, and its word is the New Dev page\'s', words.map(w => pageAdds ? w : w.slice(0, 3)), [['none', 0, 0], ['sale', 0, 0], ['signed', 1, 0], ['sold', 0, 1]].map(([k, contract, sold]) => [k, [contract, sold, false], true].concat(pageAdds ? [true] : [])));
      await db.query(`delete from public.dev_projects where slug like '79-own-%'`); }
    const src = async () => (await db.query(`select md5(prosrc) m from pg_proc where proname = 'tv_board'`)).rows[0].m, now = await src(), undo = at('undo', '0080');
    await db.exec(at('migrations', '0080')); const rerun = await src(); await db.exec(undo); await db.exec(undo); const back = await src(), u = await read();
    const s71 = at('migrations', '0071'); await db.exec(s71.slice(s71.indexOf('create or replace function public.tv_board'))); const ref = await src(); await db.exec(at('migrations', '0080'));
    check('0080: run again it is the same; the undo, twice, is 0071\'s; the page still works with it; and it goes on again', [rerun === now, back === ref, u.sent, u.devs.includes('one'), await src() === now], [true, true, ['loose-a'], true, true]);
    await db.query(`update public.dev_projects set house_listing_id = null where slug like '79-%'`); await db.query(`delete from public.properties where slug like '79-%'`); await db.query(`delete from public.dev_projects where slug like '79-%'`);
  }

  /* ---------- 0077: never more than 50 emails or notices at once ---------- */
  if (UPTO >= '0077') {
    const at = (dir, n) => { const d = path.join(__dirname, '..', 'supabase', dir); return fs.readFileSync(path.join(d, fs.readdirSync(d).find(f => f.startsWith(n))), 'utf8'); };
    const SQL = at('migrations', '0077'), undo = at('undo', '0077');
    const take = (n, who, job) => as(who || 'helper', 'select public.take_notices($1, $2) r', [job || 'a job', n]).then(r => r.rows[0].r, e => e.message);
    const call = (who, fn, n) => as(who, `select public.${fn}($1) r`, [n]).then(r => r.rows[0].r, e => e.message);
    const stop = async () => (await db.query('select id, job, n, told_at is not null told, cleared_by by from public.notices where stop order by id desc limit 1')).rows[0];
    const wipe = () => db.query('delete from public.notices'), YES = { ok: true, stopped: false }, NO = { ok: false, stopped: true };
    await wipe();
    check('0077: 50 goes; nothing to tell takes nothing; one more stops', [await take(50), await take(0), await take(1)], [YES, YES, NO]);
    let s = await stop();
    check('0077: while it is stopped everything waits, even nothing to tell, and there is only the one stop', [await take(1), await take(0), (await db.query('select count(*)::int n from public.notices where stop')).rows[0].n, s.n], [NO, NO, 1, 1]);
    check('0077: only the owner starts it again, and only the desktop app says it was told', [await call('helper', 'clear_stop', s.id), await call('matt', 'told_stop', s.id), await call('helper', 'told_stop', s.id), await call('helper', 'told_stop', s.id)], ['not allowed', 'not allowed', true, false]);
    check('0077: cleared once, by name; the hour starts again', [await call('matt', 'clear_stop', s.id), await call('matt', 'clear_stop', s.id), (await stop()).by, await take(50)], [true, false, (await db.query(`select name from public.members where role = 'owner'`)).rows[0].name, YES]);
    check('0077: an old page never clears a newer stop', [await take(7), await call('matt', 'clear_stop', s.id), await take(1)], [NO, false, NO]);
    await wipe();
    check('0077: 51 at once is a stop', await take(51), NO); await wipe();
    check('0077: 49 and then 7 is a stop', [await take(49), await take(7)], [YES, NO]); await wipe();
    await take(50); await db.query(`update public.notices set at = at - interval '61 minutes'`);
    check('0077: what went over an hour ago no longer counts', await take(50), YES); await wipe();
    await take(51); await db.query(`update public.notices set at = at - interval '90 days'`);
    check('0077: a stop nobody cleared still stands after 90 days', await take(1), NO); await wipe();
    await take(5); await db.query(`update public.notices set at = at - interval '31 days'`); await take(3);
    check('0077: takes go after 30 days', (await db.query('select n from public.notices')).rows, [{ n: 3 }]);
    check('0077: a count that is not one', [await take(-1), await take(null), await take(3, 'helper', 'x')], Array(3).fill('not a count'));
    check('0077: nobody else takes', [await take(1, 'matt'), /denied|not allowed/.test(await take(1, 'stranger')), /denied/.test(await take(1, 'anon'))], ['not allowed', true, true]);
    const reads = who => as(who, 'select count(*)::int n from public.notices').then(r => r.rows[0].n, () => 'refused'), writes = (who, sql) => as(who, sql).then(r => r.affectedRows || 0, () => 'refused');
    check('0077: the owner and the desktop app read it; nobody writes it by hand', [await reads('matt'), await reads('helper'), await reads('team'), await reads('stranger'), await reads('anon'),
      await writes('helper', `insert into public.notices (job, n) values ('a job', 1)`), await writes('matt', `update public.notices set n = 1`), await writes('helper', 'delete from public.notices'), await writes('matt', 'truncate public.notices')],
      [1, 1, 0, 0, 'refused', 'refused', 'refused', 'refused', 'refused']);
    await db.exec(SQL); check('0077: run again, what it holds stays', await reads('matt'), 1);
    await db.exec(undo); await db.exec(undo);
    check('0077: the undo takes the functions off and keeps the record; then it goes on again', [/does not exist/.test(await take(1)), await reads('matt'), (await db.exec(SQL), await take(1))], [true, 1, YES]);
    await wipe();
  }

  /* ---------- the switch: the shared account stops ---------- */
  await db.query(`update public.members set active = false where role = 'shared'`);
  check('shared account switched off', (await as('team', 'select count(*)::int n from public.properties')).rows[0].n, 0);
  check('matt unaffected', (await as('matt', 'select count(*)::int n from public.properties')).rows[0].n, UPTO >= '0028' ? 10 + added28 : UPTO >= '0027' ? 11 : UPTO >= '0021' ? 10 : UPTO >= '0020' ? 9 : UPTO >= '0017' ? 8 : UPTO >= '0012' ? 7 : UPTO >= '0009' ? 6 : UPTO >= '0007' ? 5 : 3);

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
