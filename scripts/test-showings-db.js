/* ============================================================
   An agent Asana names on a listing, while nobody here has confirmed its agents, adds its showings and feedback; nobody else gains
   by it. In a local Postgres (PGlite) with every migration in it, through the same functions the pages call; made-up rows only.
   `node scripts/run-tests.js test-showings-db.js`
   Covers supabase/migrations/0093_showings_for_suggested.sql and supabase/undo/0093_undo.sql.
   ============================================================ */
'use strict';
const fs = require('fs'), path = require('path');
const { PGlite } = require('@electric-sql/pglite');
const SB = path.join(__dirname, '..', 'supabase'), DIR = path.join(SB, 'migrations');
const file = (dir, end) => fs.readFileSync(path.join(SB, dir, fs.readdirSync(path.join(SB, dir)).find(f => f.slice(4) === end || f === end)), 'utf8');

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
  const db = new PGlite(), id = {};
  await db.exec(STUBS);
  for (const k of ['matthew', 'helper', 'team', 'stranger']) id[k] = (await db.query('insert into auth.users (email, email_confirmed_at) values ($1, now()) returning id', [k + '@gvcrealestateteam.com'])).rows[0].id;
  const files = fs.readdirSync(DIR).filter(f => /^\d{4}_.*\.sql$/.test(f)).sort(), NUM = files.find(f => f.endsWith('_showings_for_suggested.sql')).slice(0, 4);
  let polBefore = null, polAfter = null;   // taken either side of it alone: a later one may add rules of its own
  for (const f of files) { if (f.endsWith('_showings_for_suggested.sql')) polBefore = (await db.query(`select tablename, policyname, cmd, qual, with_check from pg_policies order by 1, 2`)).rows; await db.exec(fs.readFileSync(path.join(DIR, f), 'utf8')); if (f.endsWith('_showings_for_suggested.sql')) polAfter = (await db.query(`select tablename, policyname, cmd, qual, with_check from pg_policies order by 1, 2`)).rows; }
  /* run as someone, and keep what it did */
  const as = async (who, sql, args) => {
    await db.exec('begin');
    try {
      await db.query("select set_config('request.jwt.claim.sub', $1, true)", [who === 'anon' ? '' : id[who]]);
      await db.exec('set local role ' + (who === 'anon' ? 'anon' : 'authenticated'));
      const r = await db.query(sql, args); await db.exec('commit'); return r;
    } catch (e) { await db.exec('rollback'); throw e; }
  };

  const made = [], props = [];
  const mk = async (k, role, roster, market, active) => {
    const em = k + '@gvcrealestateteam.com';
    id[k] = (await db.query('insert into auth.users (email) values ($1) returning id', [em])).rows[0].id;
    await db.query('insert into public.members (user_id, name, initials, role, email, active, market) values ($1, $2, $3, $4, $5, $6, $7)', [id[k], k, k.slice(0, 2).toUpperCase(), role, em, active !== false, market]);
    await db.query(`insert into public.invites (email, name, initials, role, roster_id) values ($1, $2, 'XX', $3, $4)`, [em, k, role === 'shared' ? 'team' : role, roster]);
    made.push(k);
  };
  await mk('sug80', 'team', 'agent-80', 'NYC'); await mk('con80', 'team', 'agent-81', 'NYC'); await mk('far80', 'team', 'agent-80', 'NJ'); await mk('out80', 'team', 'agent-82', 'NYC'); await mk('mkt80', 'marketing', 'agent-80', 'NYC');
  await mk('sha80', 'shared', 'agent-80', 'NYC'); await mk('sit80', 'site', 'agent-80', 'NYC'); await mk('off80', 'team', 'agent-80', 'NYC', false);
  const prop = async (slug, core, o) => { o = Object.assign({ stage: 'Prep', market: 'NYC', dev: null }, o); const r = (await db.query(`insert into public.properties (slug, label, core, side, market, stage, dev_project_id) values ($1, $1, $2::jsonb, 'list', $3, $4, $5) returning id`, [slug, JSON.stringify(core), o.market, o.stage, o.dev])).rows[0].id; props.push(r); return r; };
  const S80 = { suggestedAgentIds: ['agent-80'] };
  const dev = (await db.query(`insert into public.dev_projects (slug, label, market) values ('dev-80', 'Dev 80', 'FL') returning id`)).rows[0].id;
  const p = await prop('80-a-st', S80), both = await prop('80-b-st', { agentIds: ['agent-81'], suggestedAgentIds: ['agent-80'] }), unit = await prop('80-unit', S80, { market: 'FL', dev }), fl = await prop('80-fl', S80, { market: 'FL' });
  const house = await prop('80-house', S80, { market: 'FL' }); await db.query('update public.dev_projects set house_listing_id = $1 where id = $2', [house, dev]);
  const day = (await db.query(`select (now() at time zone 'America/New_York')::date::text d`)).rows[0].d;
  const add = (who, prp, text) => as(who, 'select * from public.add_showing($1, $2::date, $3, $4, false)', [prp, day, 'Pat Example', text || '']).then(r => r.rows[0], e => e.message);
  const fb = (who, key, text) => as(who, 'select (public.add_feedback($1, $2)).by_initials i', [key, text || 'More.']).then(r => r.rows[0].i, e => e.message);
  const ok = r => typeof r === 'object', NOT = 'Only the owner, admins, ops managers and the listing\'s agents can add a showing.', NOTF = 'Only the owner, admins, ops managers and the showing\'s agents can add feedback.';
  const ev = async (key, prp) => db.query(`insert into public.calendar_events (event_key, title, starts_at, kind, changed_at, property_id, market) values ($1, 'Showing', now(), 'listing_showing', now(), $2, 'NYC')`, [key, prp]);
  await ev('cal80', p); await ev('cal80b', both); await ev('cal80u', unit);

  const a = await add('sug80', p, 'Liked the light.');
  check('suggested, nobody confirmed: adds a showing with its line, and feedback on it and on the calendar\'s, in their own initials', [ok(a), a.by_initials, await fb('sug80', a.event_key), await fb('sug80', 'cal80')], [true, 'SU', 'SU', 'SU']);
  {
    // our own purchase (0100): nobody named on it writes on it as an agent; ops and admins still do
    const ours = await prop('80-bought', { agentIds: ['agent-81'], suggestedAgentIds: ['agent-80'] }, { dev }); await db.query("update public.properties set side = 'buy' where id = $1", [ours]); await ev('cal80x', ours);
    const video = who => as(who, "select public.set_job_video($1, 'https://drive.google.com/drive/folders/abc', null, null, null, null) r", [ours]).then(r => r.rows[0].r && r.rows[0].r.ok === true, e => e.message);
    check('our own purchase: no showing, no feedback and no video from an agent named on it', [await add('con80', ours), await add('sug80', ours), await fb('con80', 'cal80x'), await video('con80')], ['Not allowed.', NOT, 'Not allowed.', 'Not allowed.']);   // agent-80 is only suggested beside a confirmed agent, so 0093 refuses it first
    await db.query("update public.properties set core = '{\"suggestedAgentIds\": [\"agent-80\"]}' where id = $1", [ours]); check('...nor from one suggested alone', await add('sug80', ours), 'Not allowed.');
    await db.query("update public.properties set core = '{\"agentIds\": [\"agent-81\"]}' where id = $1", [ours]);
    await db.query("update public.properties set side = 'list' where id = $1", [ours]); check('...the same home for sale: all of them', [ok(await add('con80', ours)), await fb('con80', 'cal80x'), await video('con80')], [true, 'CO', true]);
    await db.query('delete from public.job_video where property_id = $1', [ours]);
  }
  check('a development\'s unit and its house, in another market', [ok(await add('sug80', unit)), await fb('sug80', 'cal80u'), ok(await add('sug80', house))], [true, 'SU', true]);
  check('once someone is confirmed the suggestion counts for nothing; the confirmed one adds as before', [await add('sug80', both), await fb('sug80', 'cal80b'), ok(await add('con80', both)), await fb('con80', 'cal80b')], [NOT, NOTF, true, 'CO']);
  check('not suggested, or a listing in another market', [await add('out80', p), await fb('out80', 'cal80'), await add('sug80', fl), await add('far80', p), await fb('far80', 'cal80')], [NOT, NOTF, NOT, NOT, NOTF]);
  const odd = [];
  for (const r of ['mkt80', 'sha80', 'sit80', 'off80', 'stranger', 'anon']) odd.push(ok(await add(r, p)), (await fb(r, 'cal80')).length < 4);
  check('nobody but an agent gains by it, whatever roster id they carry', odd, Array(12).fill(false));
  const shut = [];
  for (const st of ['Archived', 'Off market', 'Sold', 'Rented', null]) { await db.query('update public.properties set stage = $1 where id = $2', [st, p]); shut.push(await add('sug80', p), await fb('sug80', 'cal80')); }
  check('a closed listing, or one with no stage, takes nothing from a suggested agent', shut, [].concat(...Array(5).fill([NOT, NOTF])));
  const open = []; for (const st of ['Pitch', 'Prep', 'Live', 'Accepted offer', 'In contract']) { await db.query('update public.properties set stage = $1 where id = $2', [st, p]); open.push(ok(await add('sug80', p))); }
  const shutUnit = [];
  for (const st of ['Sold', 'Archived', null]) { await db.query('update public.properties set stage = $1 where id = $2', [st, unit]); shutUnit.push(await add('sug80', unit), await fb('sug80', 'cal80u')); }
  await db.query("update public.properties set stage = 'Prep' where id = $1", [unit]);
  check('nor does a closed unit', shutUnit, [].concat(...Array(3).fill([NOT, NOTF])));
  await ev('cal80hid', p); await db.query("update public.properties set stage = 'Prep' where id = $1", [p]); await db.query("update public.calendar_events set hidden_at = now() where event_key = 'cal80hid'");
  const GONE = 'That showing is not on the calendar any more.';
  check('an event taken off the calendar takes no feedback, from anyone', [await fb('sug80', 'cal80hid'), await fb('con80', 'cal80hid'), await fb('matthew', 'cal80hid')], [GONE, GONE, GONE]);
  await ev('cal80none', null);
  check('an event tied to no listing: the suggestion on a listing gives nothing there', await fb('sug80', 'cal80none'), NOTF);
  await db.query('insert into public.members (user_id, name, initials, role, email, active) values ($1, $2, $3, $4, $5, true)', [id.adm80 = (await db.query("insert into auth.users (email) values ('adm80@gvcrealestateteam.com') returning id")).rows[0].id, 'adm80', 'AD', 'admin', 'adm80@gvcrealestateteam.com']);
  check('the owner and an admin add as before', [ok(await add('matthew', p)), await fb('adm80', 'cal80')], [true, 'AD']);
  check('every open stage does', open, Array(5).fill(true));
  const core = c => db.query('update public.properties set core = $1::jsonb where id = $2', [JSON.stringify(c), p]), shapes = [];
  for (const c of [{ suggestedAgentIds: 'agent-80' }, { suggestedAgentIds: { a: 'agent-80' } }, { suggestedAgentIds: [['agent-80']] }, { suggestedAgentIds: [] }, { agentIds: 'agent-81', suggestedAgentIds: ['agent-80'] }, {}]) { await core(c); shapes.push(await add('sug80', p)); }
  check('a suggestion, or a confirmed list, that isn\'t a plain list lets nobody in', shapes, Array(6).fill(NOT));
  const blank = []; for (const v of [[], null]) { await core({ agentIds: v, suggestedAgentIds: ['agent-82', 'agent-80'] }); blank.push(ok(await add('sug80', p))); }
  check('an empty confirmed list is nobody confirmed; a second name on the suggestion counts', blank, [true, true]);

  /* the suggestion goes */
  await fb('con80', 'cal80'); const mine = await add('sug80', p, 'Mine.');
  await core({ suggestedAgentIds: ['agent-82'] });
  const rm = (who, r) => as(who, 'select public.remove_showing($1)', [r.id]).then(() => null, e => e.message);
  const line = who => as(who, `delete from public.showing_feedback where event_key = 'cal80'`).then(r => r.affectedRows);
  check('named no more: they add nothing, what they wrote is still there, and the next agent reads it', [await add('sug80', p), await fb('sug80', 'cal80'), (await as('out80', 'select count(*)::int n from public.typed_showings where id = any($1)', [[a.id, mine.id]])).rows[0].n], [NOT, NOTF, 2]);
  await fb('out80', a.event_key);
  check('they still take back their own, not one holding someone else\'s words; nobody takes theirs', [await rm('out80', mine), await rm('sug80', mine), await rm('sug80', a)], ['Only the person who wrote it down, or the owner, can remove a showing.', null, 'Someone else has added feedback to this showing.']);
  await fb('out80', 'cal80');
  check('on the calendar\'s, only their own line goes', [await line('sug80'), (await db.query(`select by_user from public.showing_feedback where event_key = 'cal80'`)).rows.map(r => r.by_user).sort()], [1, [id.adm80, id.out80].sort()]);

  /* nothing else came with it */
  await core(S80);
  const no = (who, sql, params) => as(who, sql, params).then(r => !(r.affectedRows || 0), () => true);
  check('a suggested agent still changes nothing on the listing, and writes in neither table by hand', [
    await no('sug80', `update public.properties set core = core || '{"agentIds":["agent-80"]}' where id = $1`, [p]), await no('sug80', `update public.properties set stage = 'Sold' where id = $1`, [p]),
    await no('sug80', `insert into public.typed_showings (event_key, property_id, shown_on, by_initials, by_user) values ('typed:x', $1, current_date, 'X', $2)`, [p, id.sug80]),
    await no('sug80', `insert into public.showing_feedback (event_key, property_id, text, by_initials, by_user) values ('cal80', $1, 'x', 'X', $2)`, [p, id.sug80]),
    await as('sug80', 'select public.suggested_to_me($1)', [p]).then(() => 'ran', e => /permission denied/.test(e.message))], [true, true, true, true, true]);
  const sees = async () => JSON.stringify([(await as('sug80', 'select id from public.properties order by id')).rows, (await as('sug80', 'select event_key from public.calendar_events order by 1')).rows, (await as('sug80', 'select id from public.typed_showings order by 1')).rows, (await as('sug80', 'select id from public.showing_feedback order by 1')).rows]);
  const SQL = file('migrations', '_showings_for_suggested.sql'), undo = file('undo', NUM + '_undo.sql');
  const defs = async () => (await db.query(`select p.proname, pg_get_functiondef(p.oid) d from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public' and p.proname in ('add_showing', 'add_feedback', 'suggested_to_me') order by 1`)).rows.map(r => [r.proname, r.d.replace(/\r/g, '')]);
  const on = await defs(), saw = await sees(); await db.exec(SQL);
  check('run again, nothing changes', await defs(), on);
  const policies = async () => (await db.query(`select tablename, policyname, cmd, qual, with_check from pg_policies order by 1, 2`)).rows;
  const polOn = await policies();
  await db.exec(undo); await db.exec(undo); const off = await defs(), sawOff = await sees(), noMore = [await add('sug80', p), await fb('sug80', 'cal80'), ok(await add('con80', both)), await fb('con80', 'cal80b')];
  await db.exec(file('migrations', '_showings.sql')); const was = await defs(); await db.exec(SQL);
  check('the undo, twice, puts both functions back exactly as they were; then it goes on again', [off.map(r => r[0]), off, noMore, await defs()], [['add_feedback', 'add_showing'], was, [NOT, NOTF, true, 'CO'], on]);
  check('what the agent can read is the same with it and without it, and no read rule is any different from before it ran', [saw === sawOff, JSON.stringify(polAfter) === JSON.stringify(polBefore) && JSON.stringify(await policies()) === JSON.stringify(polOn)], [true, true]);

  console.log(pass + ' passed, ' + failures.length + ' failed');
  failures.forEach(f => console.log('  FAIL ' + f));
  process.exit(failures.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
