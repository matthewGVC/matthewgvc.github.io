/* Migration *_agents_from.sql and its undo, in a local Postgres.  node scripts/run-tests.js test-agents-from.js */
'use strict';
const fs = require('fs'), path = require('path');
const { PGlite } = require('@electric-sql/pglite');
const ROOT = path.join(__dirname, '..', 'supabase'), DIR = path.join(ROOT, 'migrations'), read = f => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n');
const file = re => fs.readdirSync(DIR).find(f => re.test(f)), OURS = file(/_agents_from\.sql$/);
let pass = 0, fail = 0;
const check = (n, g, w) => { if (JSON.stringify(g) === JSON.stringify(w)) pass++; else { fail++; console.log(n + '\n      expected ' + JSON.stringify(w) + '\n      got      ' + JSON.stringify(g)); } };

(async () => {
  const db = new PGlite(), base = read(path.join(DIR, file(/^0048_/)));
  await db.exec(`create role anon nologin; create role authenticated nologin; create schema auth;
    create function auth.uid() returns uuid language sql as $$ select null::uuid $$;
    create table members (user_id uuid, active boolean, role text, markets text[]); create table places (id uuid primary key); create table buildings (id uuid primary key); create table properties (id uuid primary key);
    create table deal_records (id uuid primary key, market text); create table deal_parties (deal_id uuid);
    create function member_role() returns text language sql as $$ select 'helper' $$; create function deal_text_ok(t text) returns boolean language sql as $$ select t !~ '\\d{3}-\\d{2}-\\d{4}' $$;`);
  await db.exec(base);
  const row = more => Object.assign({ market: 'NJ', state: 'closed', kind: 'sale', address: '1 Example St', agents: ['jamie-lister'] }, more);
  const put = rows => db.query('select replace_deal_closings($1::jsonb) n', [JSON.stringify(rows)]).then(r => r.rows[0].n, e => e.message);
  await put([row()]);
  const up = read(path.join(DIR, OURS)), undo = read(path.join(ROOT, 'undo', OURS.slice(0, 4) + '_undo.sql'));
  await db.exec(up); await db.exec(up);
  check('it runs twice and keeps the rows, unmarked', (await db.query('select agents_from f from deal_closings')).rows, [{ f: null }]);
  check('a marked name and an unmarked one are saved as given', [await put([row({ agents_from: 'mls' }), row({ address: '2 Example St' })]), (await db.query('select agents_from f from deal_closings order by address')).rows], [2, [{ f: 'mls' }, { f: null }]]);
  check('any other mark, or a mark with no name, is refused and the old set stays', [typeof await put([row({ agents_from: 'guess' })]), typeof await put([row({ agents: [], agents_from: 'mls' })]), (await db.query('select count(*)::int n from deal_closings')).rows[0].n], ['string', 'string', 2]);
  const body = async () => (await db.query(`select prosrc s, prosecdef d, proconfig c, has_function_privilege('anon', oid, 'execute') a from pg_proc where proname = 'replace_deal_closings'`)).rows[0];
  const ours = await body();
  check('still the owner\'s rights, a pinned path, and closed to anon', [ours.d, ours.c, ours.a], [true, ['search_path=public'], false]);
  check('the limits are 0048\'s', [typeof await put([]), await put([row({ address: '123-45-6789 Example St' })])], ['string', 'an address, unit or town holds a private number']);
  await db.exec(undo); await db.exec(undo);
  const back = await body(); await db.exec(base.slice(base.indexOf('create or replace function public.replace_deal_closings'), base.indexOf('-- ---------- row security')));
  check('the undo puts 0048\'s function back and takes the column off', [back.s === (await body()).s, (await db.query(`select count(*)::int n from information_schema.columns where column_name = 'agents_from'`)).rows[0].n, await put([row()])], [true, 0, 1]);
  console.log('agents from: ' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
