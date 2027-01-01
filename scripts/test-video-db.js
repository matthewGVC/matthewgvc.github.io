/* ============================================================
   The shoot and video line, the database half (migration *_job_video.sql), in a local Postgres (PGlite): every migration runs twice, then who may
   write and read, what is refused, two people at once, what is kept of the words before, and the undo.

   Plain Node:  node scripts/test-video-db.js
   ============================================================ */
'use strict';

const fs = require('fs'), path = require('path');
const { PGlite } = require('@electric-sql/pglite');
const DIR = path.join(__dirname, '..', 'supabase', 'migrations'), UNDO = path.join(__dirname, '..', 'supabase', 'undo');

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
  create table auth.users (id uuid primary key default gen_random_uuid(), email text unique, email_confirmed_at timestamptz);
  create table auth.identities (user_id uuid references auth.users(id) on delete cascade, provider text, email text);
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
const D = 'gvcrealestateteam.com';

(async () => {
  const file = fs.readdirSync(DIR).filter(f => /^\d{4}_job_video\.sql$/.test(f))[0];
  if (!file) { console.error('no *_job_video.sql in supabase/migrations'); process.exit(1); }
  const db = new PGlite(), id = {};
  await db.exec(STUBS);
  const q = async (sql, p) => (await db.query(sql, p)).rows;
  const user = async (key, email) => { id[key] = (await q('insert into auth.users (email, email_confirmed_at) values ($1, now()) returning id', [email]))[0].id;
    await db.query('insert into auth.identities (user_id, provider, email) values ($1, $2, $3)', [id[key], 'email', email]); };
  await user('matt', 'matthew@' + D); await user('helper', 'helper@' + D); await user('shared', 'team@' + D); await user('stranger', 'someone@example.com'); await user('tv', 'tv@' + D);
  const files = fs.readdirSync(DIR).filter(f => /^\d{4}_.*\.sql$/.test(f)).sort(), sqlOf = f => fs.readFileSync(path.join(DIR, f), 'utf8');
  for (const f of files.filter(f => f < '0004')) await db.exec(sqlOf(f));
  for (let round = 1; round <= 2; round++) for (const f of files.filter(f => f >= '0004')) { try { await db.exec(sqlOf(f)); } catch (e) { failures.push('apply ' + f + ' (round ' + round + '): ' + e.message); } }
  const member = async (key, role, markets) => { await user(key, key + '@' + D); await db.query("insert into public.members (user_id, name, initials, role, markets, email) values ($1, $2, 'XX', $3, $4, $5)", [id[key], key, role, markets, key + '@' + D]); };
  await member('admin', 'admin', null); await member('mktg', 'marketing', null); await member('opsnj', 'ops', ['NJ']); await member('opsny', 'ops', ['NYC']); await member('opsnone', 'ops', null);
  await member('agent', 'team', ['NJ']); await member('agent2', 'team', ['NJ']); await member('site', 'site', ['NJ']);
  const as = async (who, sql, params) => {
    if (who === 'anon') await db.exec("set role anon; select set_config('request.jwt.claim.sub', '', false);");
    else { await db.query("select set_config('request.jwt.claim.sub', $1, false)", [id[who]]); await db.exec('set role authenticated'); }
    try { return await db.query(sql, params); } finally { await db.exec("reset role; select set_config('request.jwt.claim.sub', '', false);"); }
  };
  let n = 0;
  const mk = async o => (await q(`insert into public.properties (slug, label, market, stage, stage_source, side, kind, drive_folder) values ($1, $1, $2, $3, 'Asana', $4, $5, $6) returning id`,
    ['as-' + (++n), o.market || 'NJ', o.stage || 'Live', o.side || 'list', o.kind || 'sale', o.folder === undefined ? 'GVC - New Jersey/' + n : o.folder]))[0].id;
  const roster = async (key, rid) => { await db.query('delete from public.invites where email = $1', [key + '@' + D]); if (rid) await db.query("insert into public.invites (email, name, initials, role, roster_id) values ($1, $2, 'XX', 'team', $3)", [key + '@' + D, key, rid]); };
  await roster('agent', 'avery-sample'); await roster('agent2', 'blake-sample');
  const own = async (p, ids) => db.query(`update public.properties set core = coalesce(core, '{}'::jsonb) || jsonb_build_object('agentIds', $2::jsonb) where id = $1`, [p, JSON.stringify(ids)]);
  const nj = await mk({}), ny = await mk({ market: 'NYC' }), sold = await mk({ stage: 'Sold' }), bare = await mk({});
  for (const p of [nj, ny, sold]) await own(p, ['avery-sample']);
  const ALL = ['matt', 'admin', 'mktg', 'opsnj', 'opsny', 'opsnone', 'agent', 'agent2', 'site', 'shared', 'helper', 'stranger', 'tv', 'anon'];
  const set = async (who, p, o) => { o = Object.assign({ f: null, n: null, by: null, on: null, seen: null }, o);
    try { return (await as(who, 'select public.set_job_video($1, $2, $3, $4, $5, $6) r', [p, o.f, o.n, o.by, o.on, o.seen])).rows[0].r; } catch (e) { return e.message; } };
  const row = async p => (await q('select * from public.job_video where property_id = $1', [p]))[0];
  const seen = async p => { const r = (await q('select updated_at::text u from public.job_video where property_id = $1', [p]))[0]; return r ? r.u : null; };
  const wipe = () => db.exec('delete from public.job_video; delete from public.job_video_changes');
  const who = async p => { const yes = []; for (const w of ALL) { await wipe(); const r = await set(w, p, { f: 'drive A' }); if (r && r.ok) yes.push(w); } await wipe(); return yes; };
  const day = async n => (await q(`select ((now() at time zone 'America/New_York')::date + $1::int)::text d`, [n]))[0].d;

  check('who may write: a New Jersey listing', await who(nj), ['matt', 'admin', 'mktg', 'opsnj', 'agent']);
  check('a New York one the New Jersey agent is named on', await who(ny), ['matt', 'admin', 'mktg', 'opsny']);
  check('a sold one', await who(sold), ['matt', 'admin', 'mktg', 'opsnj']);
  check('one with no agents', await who(bare), ['matt', 'admin', 'mktg', 'opsnj']);
  await roster('agent', null);
  check('an agent with no roster id', await who(nj), ['matt', 'admin', 'mktg', 'opsnj']);
  await roster('agent', 'avery-sample');

  let r = await set('mktg', nj, { f: '  Drive A, folder 3 ', n: ' ', by: 'avery-sample', on: await day(-1) });
  check('saved, trimmed, an empty note is none', [r.ok, r.row.footage, r.row.note, r.row.ok_by, r.row.ok_noted_by], [true, 'Drive A, folder 3', null, 'avery-sample', 'XX']);
  await db.query("update public.members set initials = 'YY' where user_id = $1", [id.opsnj]);
  r = await set('opsnj', nj, { f: 'Drive B', by: 'avery-sample', on: await day(-1), seen: await seen(nj) });
  check('a change to the footage keeps whose word the OK was', [r.ok, r.row.ok_noted_by, r.row.by_initials], [true, 'XX', 'YY']);
  check('what it said before is kept', (await q('select was->>\'footage\' f from public.job_video_changes')).map(x => x.f), ['Drive A, folder 3']);
  { const at = async () => (await q('select footage_at::text f, note_at::text n from public.job_video where property_id = $1', [nj]))[0], a = await at();
    await set('opsnj', nj, { f: 'Drive B', n: 'New note', by: 'avery-sample', on: await day(-1), seen: await seen(nj) }); const b = await at();
    check('a note leaves the footage\'s own day alone', [a.n, b.f === a.f, !!b.n], [null, true, true]);
    await set('opsnj', nj, { f: 'Drive B', by: 'avery-sample', on: await day(-1), seen: await seen(nj) }); check('a note taken away takes its day', (await at()).n, null); }
  r = await set('opsnj', nj, { f: 'Drive B', by: 'blake-sample', on: await day(0), seen: await seen(nj) });
  check('a new OK is the new writer\'s', r.row.ok_noted_by, 'YY');
  r = await set('admin', nj, { f: 'Mine', seen: '2020-01-01' });
  check('changed since it was read: nothing is written, and theirs comes back', [r.ok, r.row.footage, (await row(nj)).footage], [false, 'Drive B', 'Drive B']);
  r = await set('admin', nj, { f: 'Mine' });
  check('a first save over somebody else\'s first save', [r.ok, r.row.footage], [false, 'Drive B']);
  const n0 = (await q('select count(*)::int n from public.job_video_changes'))[0].n;
  r = await set('admin', nj, { f: 'Drive B', by: 'blake-sample', on: await day(0), seen: await seen(nj) });
  check('the same again changes nothing', [r.ok, r.row.by_initials, (await q('select count(*)::int n from public.job_video_changes'))[0].n - n0], [true, 'YY', 0]);
  r = await set('admin', nj, { f: 'Drive B', by: 'blake-sample', on: await day(0), seen: '2020-01-01' }); check('the same again after its answer was lost is no clash', [r.ok, r.row.footage], [true, 'Drive B']);
  const S = await seen(nj), bads = [{ by: 'avery-sample' }, { on: await day(0) }, { by: 'avery-sample', on: await day(1) }, { by: 'avery-sample', on: await day(-400) }, { by: 'Avery Sample', on: await day(0) }, { by: 'a'.repeat(61), on: await day(0) }, { f: 'x'.repeat(201) }, { n: 'x'.repeat(301) }];
  const said = []; for (const b of bads) said.push(await set('matt', nj, Object.assign({ seen: S }, b)));
  check('half an OK, a day ahead or too far back, a name that is no id, too long', said, bads.map(() => 'bad value'));
  await db.query("update public.job_video set ok_on = current_date - 500 where property_id = $1", [nj]);
  r = await set('matt', nj, { f: 'Drive C', by: 'blake-sample', on: (await q('select ok_on::text d from public.job_video where property_id = $1', [nj]))[0].d, seen: await seen(nj) });
  check('an old OK stays while the rest changes', [r.ok, r.row.footage], [true, 'Drive C']);

  const reads = async (t, p) => { const yes = []; for (const w of ALL) { try { if ((await as(w, 'select 1 from public.' + t + ' where property_id = $1', [p])).rows.length) yes.push(w); } catch (e) { /* no */ } } return yes; };
  check('who reads it, and what it said before', [await reads('job_video', nj), await reads('job_video_changes', nj)], [['matt', 'admin', 'mktg', 'opsnj', 'opsny', 'opsnone', 'agent', 'agent2', 'shared', 'helper'], ['matt', 'helper']]);
  await set('matt', sold, { f: 'Drive S' }); await set('matt', ny, { f: 'Drive N' });
  check('a closed listing and another state\'s: not an agent', [(await reads('job_video', sold)).filter(w => /agent/.test(w)), (await reads('job_video', ny)).filter(w => /agent/.test(w))], [[], []]);
  const direct = []; for (const w of ['matt', 'admin', 'agent', 'helper']) for (const sql of ["insert into public.job_video (property_id, by_initials, by_user) values ('" + bare + "', 'x', gen_random_uuid())", "update public.job_video set footage = 'x'", 'delete from public.job_video', 'delete from public.job_video_changes']) { try { await as(w, sql); direct.push(w + ': ' + sql); } catch (e) { /* refused */ } }
  check('nobody writes the tables directly', direct, []);

  r = await set('matt', nj, { seen: await seen(nj) });
  check('all blank takes the row away, kept in what it said before', [r.ok, r.row, await row(nj) || null, (await q("select was->>'footage' f from public.job_video_changes order by id desc limit 1"))[0].f], [true, null, null, 'Drive C']);
  check('...and asked again, it is still away', await set('matt', nj, { seen: '2020-01-01' }), { ok: true, row: null });
  check('and the next save starts again', (await set('matt', nj, { n: 'Again' })).ok, true);
  await db.query('delete from public.properties where id = $1', [nj]);
  check('a listing that goes takes both along', [(await q('select 1 from public.job_video where property_id = $1', [nj])).length, (await q('select 1 from public.job_video_changes where property_id = $1', [nj])).length], [0, 0]);

  const undo = fs.readFileSync(path.join(UNDO, file.slice(0, 4) + '_undo.sql'), 'utf8');
  await db.exec(undo); await db.exec(undo);
  check('the undo takes it all back, twice', (await q("select count(*)::int n from information_schema.tables where table_name like 'job_video%'"))[0].n + (await q("select count(*)::int n from pg_proc where proname in ('set_job_video', 'may_note_video')"))[0].n, 0);
  await db.exec(sqlOf(file)); check('and it goes back on', (await set('matt', ny, { f: 'x' })).ok, true);

  if (failures.length) { console.log(pass + ' passed, ' + failures.length + ' failed\n'); failures.forEach(f => console.log('  FAIL ' + f)); process.exit(1); }
  console.log(pass + ' passed');
})().catch(e => { console.log('  FAIL ' + (e.stack || e)); process.exit(1); });
