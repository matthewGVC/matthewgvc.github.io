/* node scripts/test-end-sign-in-db.js: migration 0081 on a database of its own: a sign-in is ended by its id, by anyone, and nothing is given away. */
'use strict';
const fs = require('fs'), path = require('path');
const { PGlite } = require('@electric-sql/pglite');
const SQL = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'migrations', '0081_end_sign_in.sql'), 'utf8'), UNDO = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'undo', '0081_undo.sql'), 'utf8');
let pass = 0; const failures = [];
const check = (n, got, want) => { if (JSON.stringify(got) === JSON.stringify(want)) pass++; else failures.push(n + '\n      expected ' + JSON.stringify(want) + '\n      got      ' + JSON.stringify(got)); };
(async () => {
  const db = new PGlite(), A = '00000001-aaaa-4bbb-8ccc-dddddddddddd', B = '00000002-aaaa-4bbb-8ccc-dddddddddddd';
  await db.exec(`create role anon nologin; create role authenticated nologin; create schema auth;
    create table auth.sessions (id uuid primary key, user_id uuid); create table auth.refresh_tokens (id serial, session_id uuid references auth.sessions(id) on delete cascade);
    grant usage on schema public, auth to anon, authenticated; alter default privileges in schema public grant all on functions to anon, authenticated;`);
  const fill = () => db.exec(`delete from auth.sessions; insert into auth.sessions (id) values ('${A}'), ('${B}'); insert into auth.refresh_tokens (session_id) values ('${A}'), ('${A}'), ('${B}');`);
  const left = async () => [(await db.query('select id from auth.sessions order by id')).rows.map(r => r.id), (await db.query('select session_id s from auth.refresh_tokens')).rows.map(r => r.s)];
  const as = async (who, sql) => { await db.exec('set role ' + who); try { return (await db.query(sql)).rows; } catch (e) { return e.message; } finally { await db.exec('reset role'); } };
  const end = (who, id) => as(who, 'select public.end_sign_in(' + (id ? "'" + id + "'" : 'null') + ')::text r');
  await db.exec(SQL); await db.exec(SQL);
  for (const who of ['anon', 'authenticated']) {
    await fill(); const was = await end(who, A); check(who + ': that sign-in ends, its refresh tokens with it, and the other stays', await left(), [[B], [B]]);
    check(who + ': the answer is the same when there was none', [was, await end(who, A)], [[{ r: '' }], [{ r: '' }]]);
  }
  await fill(); await end('anon', null); check('no id: nothing ends', (await left())[0], [A, B]);
  check('a malformed or empty id: refused, and nothing ends', [(await Promise.all(['x', ' ', '-'.repeat(36), A + '0', "x'' or true --"].map(x => end('anon', x)))).every(r => /invalid input syntax/.test(r)), /invalid input syntax/.test(await as('anon', "select public.end_sign_in('')")), (await left())[0]], [true, true, [A, B]]);
  check('it touches the one table: a single delete, by that id, and the leave to call it', SQL.replace(/--.*/g, '').match(/\b(delete from|insert into|update|select|truncate|execute)\b[^;]*;/gi).map(x => x.replace(/\s+/g, ' ').trim()), ['delete from auth.sessions where id = p_session;', 'execute on function public.end_sign_in(uuid) to anon, authenticated;']);
  check('nobody reads or ends them any other way', [await as('anon', 'select id from auth.sessions'), await as('authenticated', 'delete from auth.sessions')].map(x => /denied/.test(x)), [true, true]);
  check('it runs with no search path of the caller\'s', (await db.query("select prosecdef d, proconfig c from pg_proc where proname = 'end_sign_in'")).rows, [{ d: true, c: ['search_path=""'] }]);
  await db.exec(UNDO); await db.exec(UNDO); check('undone, twice', /does not exist/.test(await end('anon', A)), true);
  if (failures.length) { console.log(failures.length + ' FAILED:\n  - ' + failures.join('\n  - ')); process.exit(1); }
  console.log('All ' + pass + ' checks passed.');
})().catch(e => { console.error(e); process.exit(1); });
