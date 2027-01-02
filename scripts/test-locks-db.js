/* ============================================================
   Migration 0058, in a local Postgres (PGlite): what someone signed in can do by asking the database directly, round every page.
   Every migration runs, 0058 twice; made-up rows only. `node scripts/run-tests.js test-locks-db.js`
   Covers supabase/migrations/0058_locks_in_the_database.sql and supabase/undo/0058_undo.sql.
   ============================================================ */
'use strict';
const fs = require('fs'), path = require('path');
const { PGlite } = require('@electric-sql/pglite');
const DIR = path.join(__dirname, '..', 'supabase', 'migrations'), UNDO = path.join(__dirname, '..', 'supabase', 'undo', '0058_undo.sql');

let pass = 0; const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) pass++; else failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}
const STUBS = `
  create role anon nologin; create role authenticated nologin;
  create schema auth;
  create table auth.users (id uuid primary key default gen_random_uuid(), email text unique, email_confirmed_at timestamptz);
  create table auth.identities (user_id uuid references auth.users(id) on delete cascade, provider text, email text);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create schema storage;
  create table storage.buckets (id text primary key, name text, public boolean, file_size_limit integer, allowed_mime_types text[]);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
  alter table storage.objects enable row level security;
  grant usage on schema public, auth, storage to anon, authenticated;
  grant select on auth.users to authenticated;
  grant all on storage.objects to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated;
  alter default privileges in schema public grant all on functions to anon, authenticated;`;

(async () => {
  const db = new PGlite(), D = '@gvcrealestateteam.com', id = {};
  await db.exec(STUBS);
  for (const k of ['matthew', 'helper', 'team']) id[k] = (await db.query('insert into auth.users (email, email_confirmed_at) values ($1, now()) returning id', [k + D])).rows[0].id;
  const files = fs.readdirSync(DIR).filter(f => /^\d{4}_.*\.sql$/.test(f)).sort();
  for (const f of files) await db.exec(fs.readFileSync(path.join(DIR, f), 'utf8'));
  const SQL = fs.readFileSync(path.join(DIR, files.find(f => f.startsWith('0058_'))), 'utf8'), SEEN = fs.readFileSync(path.join(DIR, files.find(f => /_development_steps_seen\.sql$/.test(f))), 'utf8');
  await db.exec(SQL); await db.exec(SEEN);   // 0058 run again puts two of its rules back: the newer file goes on after it, as its header says

  const person = async (key, role, name, markets) => {
    id[key] = (await db.query('insert into auth.users (email, email_confirmed_at) values ($1, now()) returning id', [key + D])).rows[0].id;
    await db.query('insert into public.members (user_id, email, role, name, initials, active, markets) values ($1, $2, $3, $4, $5, true, $6)', [id[key], key + D, role, name, name.slice(0, 2), markets]);
  };
  await person('agent', 'team', 'Agent One', ['NJ']); await person('mkt', 'marketing', 'Mark Eting', null); await person('ops', 'ops', 'Ops NJ', ['NJ', 'FL']); await person('adm', 'admin', 'Ad Min', null);
  const one = async (sql, args) => (await db.query(sql, args)).rows[0].id;
  const dev = await one("insert into public.dev_projects (slug, label, market, status) values ('d1', 'D1', 'NJ', 'active') returning id");
  const L = {};
  for (const [k, m, st, d] of [['njLive', 'NJ', 'Live'], ['njSold', 'NJ', 'Sold'], ['nyLive', 'NYC', 'Live'], ['nySold', 'NYC', 'Sold'], ['njOff', 'NJ', 'Off market'], ['unit', 'NYC', 'Sold', dev], ['noStage', 'NJ', null]]) {
    L[k] = await one('insert into public.properties (slug, label, market, stage, dev_project_id, core) values ($1, $1, $2, $3, $4, $5) returning id', [k, m, st, d || null, { address: k }]);
    await db.query("insert into public.changes (property_id, field, old_value, new_value, source) values ($1, 'price', '1', '2', 'DE')", [L[k]]);
    await db.query("insert into public.asana_tasks (gid, kind, name, project_gid, property_id, fields) values ($1, 'listing', $1, '1', $2, '{\"Deal Side\":\"List Side\"}'), ($3, 'post', $3, '1', $2, '{}')", ['t' + k, L[k], 'p' + k]);
    await db.query("insert into public.de_listings (de_listing_id, property_id, feed, kind, raw) values ($1, $2, 'featured', 'sale', '{}')", ['de' + k, L[k]]);
    await db.query("insert into public.documents (property_id, tool, state) values ($1, 'showsheet', '{}')", [L[k]]);
    await db.query("insert into public.photos (property_id, hash, path) values ($1, $2, $2)", [L[k], 'h' + k]);
  }
  await db.query("insert into public.sync_runs (kind, started_at, ok) values ('de', now(), true)");
  await db.query("insert into storage.objects (bucket_id, name) values ('property-photos', $1), ('property-photos', $2), ('property-photos', $3)", [L.njLive + '/a.jpg', L.njSold + '/a.jpg', dev + '/a.jpg']);
  for (const k of ['njLive', 'njSold', 'nyLive']) await db.query("insert into public.deal_sellers (property_id, sellers) values ($1, '[]')", [L[k]]);
  for (const [s, m, o] of [['pOpen', 'NJ', 'open'], ['pLost', 'NJ', 'not won'], ['pNy', 'NYC', 'open']]) {
    const q = await one('insert into public.pitches (slug, label, market, outcome) values ($1, $1, $2, $3) returning id', [s, m, o]);
    await db.query("insert into public.documents (pitch_id, tool, state) values ($1, 'sellerpackage', '{}')", [q]);
  }

  /* run as someone, always rolled back */
  const as = async (who, sql, args) => {
    await db.exec('begin');
    try {
      await db.query("select set_config('request.jwt.claim.sub', $1, true)", [who ? id[who] : '']);
      await db.exec('set local role ' + (who ? 'authenticated' : 'anon'));
      const r = await db.query(sql, args);
      return r.fields && r.fields.length ? r.rows : r.affectedRows;
    } catch (e) { return 'no: ' + e.message; } finally { await db.exec('rollback'); }
  };
  const slugs = async who => (await as(who, 'select slug from public.properties order by slug')).map(r => r.slug);
  const n = async (who, t) => { const r = await as(who, 'select count(*)::int n from public.' + t); return Array.isArray(r) ? r[0].n : r; };
  const EVERY = ['njLive', 'njOff', 'njSold', 'noStage', 'nyLive', 'nySold', 'unit'];

  // ---------- reads ----------
  check('an agent reads the live listings of their market and the developments\' own', await slugs('agent'), ['njLive', 'unit']);
  for (const w of ['mkt', 'ops', 'adm', 'matthew', 'helper']) check(w + ' reads every listing, as before', await slugs(w), EVERY);
  check('nobody signed in reads none', await slugs(null), []);
  for (const t of ['changes', 'documents', 'photos', 'asana_tasks']) check('an agent\'s ' + t + ' follow the listings and pitches', await n('agent', t), t === 'documents' ? 3 : 2);
  check('sellers and pitches follow the same rule', [await n('agent', 'deal_sellers'), await n('mkt', 'deal_sellers'), (await as('agent', 'select slug from public.pitches')).map(r => r.slug), await n('ops', 'pitches')], [1, 3, ['pOpen'], 3]);
  check('and only the posts of the Asana copies', (await as('agent', 'select distinct kind from public.asana_tasks')).map(r => r.kind), ['post']);
  check('everyone else reads all of them', [await n('ops', 'changes'), await n('mkt', 'documents'), await n('adm', 'asana_tasks')], [7, 10, 14]);
  check('sync runs: not an agent', [await n('agent', 'sync_runs'), await n('ops', 'sync_runs')], [0, 1]);

  // our own purchase of a development's land, and everything kept with it (0100)
  const before = await Promise.all(['changes', 'documents', 'photos', 'de_listings', 'asana_tasks'].map(t => n('agent', t)));
  await db.query("update public.properties set side = 'buy' where id = $1", [L.unit]);
  check('our own purchase: an agent reads neither the listing nor its rows', [await slugs('agent'), await Promise.all(['changes', 'documents', 'photos', 'de_listings', 'asana_tasks'].map(t => n('agent', t)))], [['njLive'], before.map(x => x - 1)]);
  for (const w of ['mkt', 'ops', 'adm', 'matthew', 'helper']) check('our own purchase: ' + w + ' reads it as before', await slugs(w), EVERY);
  {
    // its own undo, twice, then the rule again, twice
    const mine = files.find(f => /own_purchases_not_for_agents/.test(f)), rule = fs.readFileSync(path.join(DIR, mine), 'utf8'), back = fs.readFileSync(path.join(DIR, '..', 'undo', mine.slice(0, 4) + '_undo.sql'), 'utf8');
    const body = async () => (await db.query("select prosrc from pg_proc where proname = 'may_ask_on'")).rows[0].prosrc.includes("side is distinct from 'buy'");
    await db.exec(back); await db.exec(back); check('undone: an agent reads it again, as before the rule', [await slugs('agent'), await body()], [['njLive', 'unit'], false]);
    await db.exec(rule); await db.exec(rule); check('and the rule goes back on', [await slugs('agent'), await body()], [['njLive'], true]);
  }
  await db.query("update public.properties set side = 'list' where id = $1", [L.unit]);

  // ---------- writes to a listing ----------
  const COLS = { de: "'{\"price\":1}'", milestones: "'{\"closedOn\":\"2026-01-01\"}'", scan: "'{\"x\":1}'", match: "'{\"dismissed\":{}}'", side: "'buy'", kind: "'rental'", de_stage: "'Sold'", de_status: "'x'", photo_order: "'{x}'",
    mls_id: "'x'", dev_project_id: "'" + dev + "'", stage: "'Sold'", extras: "'{\"x\":1}'", slug: "'zz'", core: "'{\"address\":\"new\"}'", drive_folder: "'GVC/NYC/x'", de_listing_id: "'dex'", asana_gid: "'9'", market: "'FL'" };
  await db.query("insert into public.asana_tasks (gid, project_gid, kind, name, fields) values ('9', '1', 'listing', 'Task 9', '{\"Deal Side\":\"List Side\"}')");   // 0091: only a task on our side can be linked
  const put = (who, k, where) => as(who, 'update public.properties set ' + k + ' = ' + COLS[k] + " where id = '" + L[where] + "'");
  const may = async (who, where) => { const out = []; for (const k of Object.keys(COLS)) if (await put(who, k, where) === 1) out.push(k); return out; };
  check('an agent changes nothing on a listing', await may('agent', 'njLive'), []);
  check('marketing: a dismissal and a Drive folder, as 0013 has it', await may('mkt', 'njLive'), ['match', 'drive_folder']);
  const EDIT = ['match', 'core', 'de_listing_id', 'asana_gid'];
  check('an ops manager, their market', await may('ops', 'njLive'), EDIT);
  await db.query("update public.properties set de_stage = 'Sold', de_status = 'x' where id = '" + L.njLive + "'");
  const untie = (w, extra) => as(w, "update public.properties set de_listing_id = null, de = null, de_status = null, de_stage = null" + (extra || '') + " where id = '" + L.njLive + "'");
  check('unlink from Elliman: an ops manager may, with what Elliman said; nothing else rides along; an agent may not', [/^no: /.test(String(await untie('ops', ", stage = 'Sold'"))), await untie('agent') === 1, await untie('ops')], [true, false, 1]);
  check('an ops manager, another market', await may('ops', 'nyLive'), []);
  check('an admin, any market', await may('adm', 'nyLive'), ['match', 'core', 'drive_folder', 'de_listing_id', 'asana_gid']);
  check('the owner and the desktop app as before', [(await may('matthew', 'nyLive')).length, (await may('helper', 'nyLive')).length], [Object.keys(COLS).length, Object.keys(COLS).length]);

  // ---------- a development, and the copies ----------
  const devPut = (w, k, v) => as(w, 'update public.dev_projects set ' + k + ' = ' + v);
  check('a development\'s dismissals: everyone who fixes Errors, never an agent', [/^no: /.test(String(await devPut('agent', 'match', "'{\"dismissed\":{\"M1\":{}}}'"))), await devPut('ops', 'match', "'{\"dismissed\":{\"M1\":{}}}'"), await devPut('mkt', 'match', "'{\"dismissed\":{\"M1\":{}}}'"), await devPut('adm', 'match', "'{\"dismissed\":{\"M1\":{}}}'")], [true, 1, 1, 1]);
  check('and its details stay the owner\'s', /^no: /.test(String(await devPut('ops', 'label', "'x'"))), true);
  check('an ops manager dismisses on another state\'s development home, and changes nothing else there', [await put('ops', 'match', 'unit'), /another market/.test(await put('ops', 'core', 'unit'))], [1, true]);
  const copy = (w, t, key, k, set) => as(w, 'update public.' + t + ' set ' + set + ' where ' + key + " = '" + k + "'");
  check('the copies: link and set aside, nothing else', [await copy('ops', 'asana_tasks', 'gid', 'tnjLive', 'property_id = null'), await copy('mkt', 'de_listings', 'de_listing_id', 'denjLive', 'ignored = true')]
    .concat([await copy('ops', 'asana_tasks', 'gid', 'tnjLive', "name = 'x'"), await copy('ops', 'asana_tasks', 'gid', 'tnyLive', 'property_id = null'), await copy('mkt', 'asana_tasks', 'gid', 'tnjLive', 'property_id = null')].map(x => /^no: /.test(String(x)))), [1, 1, true, true, true]);

  // ---------- save_job still saves, and the history says who ----------
  const save = (who, k, chg) => as(who, 'select public.save_job($1, $2, (select version from public.properties where id = $2), $3, $4) r', ['properties', L[k], chg ? { core: { address: 'new' } } : {}, JSON.stringify([{ field: chg ? 'beds' : undefined, new_value: chg ? 2 : undefined, note: 'n', asked_by: 'Somebody Else' }].map(o => JSON.parse(JSON.stringify(o))))]);
  check('save_job: an ops manager\'s fact, an agent\'s and marketing\'s note', [Array.isArray(await save('ops', 'njLive', true)), Array.isArray(await save('agent', 'njLive', false)), Array.isArray(await save('mkt', 'nySold', false))], [true, true, true]);
  const hist = async (who, cols, vals) => as(who, 'insert into public.changes (property_id, user_id, ' + cols + ") values ('" + L.njLive + "', auth.uid(), " + vals + ') returning asked_by, source');
  check('a history row is in the person\'s own name', await hist('ops', 'field, new_value, asked_by, source', "'asana_gid', '1', 'Matt', 'DE'"), [{ asked_by: 'Ops NJ', source: 'Matt' }]);
  check('a note keeps who asked, as the page lets them choose', await hist('agent', 'note, asked_by, source', "'hi', 'Katie Cook', 'DE'"), [{ asked_by: 'Katie Cook', source: 'Matt' }]);
  check('and a change row isn\'t theirs to add', [await hist('agent', 'field, new_value, source', "'price', '1', 'Matt'"), await hist('mkt', 'field, new_value, source', "'price', '1', 'Matt'")].map(x => /^no: /.test(String(x))), [true, true]);
  check('marketing\'s dismissal and an ops manager\'s link are kept', [Array.isArray(await hist('mkt', 'field, note, source', "'match', 'x', 'match'")), Array.isArray(await hist('ops', 'field, new_value, source', "'asana_gid', '1', 'Matt'"))], [true, true]);

  // ---------- photo files ----------
  const file = w => as(w, "insert into storage.objects (bucket_id, name) values ('property-photos', 'b.jpg')");
  check('photo files: the owner and the desktop app', [await file('matthew'), await file('helper')].concat([await file('agent'), await file('mkt'), await file('ops'), await file('adm')].map(x => /^no: /.test(String(x)))), [1, 1, true, true, true, true]);
  check('an agent sees the files of the listings they may open and the developments\'; everyone else all', [(await as('agent', 'select name from storage.objects')).length, (await as('mkt', 'select name from storage.objects')).length], [2, 3]);
  check('pictures only', (await db.query('select allowed_mime_types a from storage.buckets where id = $1', ['property-photos'])).rows.map(r => r.a), [['image/jpeg', 'image/png', 'image/webp']]);

  // ---------- once a query, not once a row ----------
  check('no read rule asks is_member() row by row', (await db.query("select tablename from pg_policies where schemaname = 'public' and cmd = 'SELECT' and qual = 'is_member()'")).rows, []);

  // ---------- the way back ----------
  for (let i = 0; i < 2; i++) await db.exec(fs.readFileSync(UNDO, 'utf8'));
  check('undone: as it was', [await slugs('agent'), await may('agent', 'njLive').then(x => x.includes('milestones'))], [EVERY, true]);
  await db.exec(SQL);
  check('and on again', await slugs('agent'), ['njLive', 'unit']);

  console.log(pass + ' passed, ' + failures.length + ' failed');
  failures.forEach(f => console.log('  FAIL ' + f));
  process.exit(failures.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
