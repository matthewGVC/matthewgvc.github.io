/* ============================================================
   Who may read and change a buyer's or a tenant's Asana task, in a local Postgres (PGlite), signed in as each role.
   Covers supabase/migrations/0078_client_deal_tasks.sql and supabase/undo/0078_undo.sql, and that its five sides are those of
   assets/js/asana-map.js. Made-up rows only. `node scripts/run-tests.js test-client-tasks-db.js`
   ============================================================ */
'use strict';
const fs = require('fs'), path = require('path');
const { PGlite } = require('@electric-sql/pglite');
const DIR = path.join(__dirname, '..', 'supabase', 'migrations'), UNDO = path.join(__dirname, '..', 'supabase', 'undo', '0078_undo.sql');
const MAP = require('../assets/js/asana-map.js');
let pass = 0; const failures = [];
function check(name, got, want) { const g = JSON.stringify(got), w = JSON.stringify(want); if (g === w) pass++; else failures.push(name + '\n      expected ' + w + '\n      got      ' + g); }
const STUBS = fs.readFileSync(path.join(__dirname, 'test-locks-db.js'), 'utf8').match(/const STUBS = `([\s\S]*?)`;/)[1];

const SIDES = { list: 'List Side', direct: 'List (Direct)', both: 'Both Sides', one: 'Direct', landlord: ' LANDLORD ',
  buy: 'Buy Side', buyDirect: 'Buy (Direct)', tenant: 'Tenant', blank: null, empty: '', odd: 'Listing side?', near: 'not list side' };
const OURS = ['list', 'direct', 'both', 'one', 'landlord'], ALL = Object.keys(SIDES).concat('none');

(async () => {
  const db = new PGlite(), D = '@gvcrealestateteam.com', id = {};
  await db.exec(STUBS);
  for (const k of ['matthew', 'helper', 'team']) id[k] = (await db.query('insert into auth.users (email, email_confirmed_at) values ($1, now()) returning id', [k + D])).rows[0].id;
  const files = fs.readdirSync(DIR).filter(f => /^\d{4}_.*\.sql$/.test(f)).sort(), mine = files.find(f => /_client_deal_tasks\.sql$/.test(f));
  for (const f of files) await db.exec(fs.readFileSync(path.join(DIR, f), 'utf8'));
  const SQL = fs.readFileSync(path.join(DIR, mine), 'utf8');
  await db.exec(SQL);   // twice
  for (const [key, role, markets, active] of [['adm', 'admin', null], ['mkt', 'marketing', null], ['opsNj', 'ops', ['NJ', 'FL']], ['opsNy', 'ops', ['NYC']], ['agent', 'team', ['NJ']], ['site', 'site', ['NJ']], ['shared', 'shared', null], ['gone', 'admin', null, false]]) {
    id[key] = (await db.query('insert into auth.users (email, email_confirmed_at) values ($1, now()) returning id', [key + D])).rows[0].id;
    await db.query('insert into public.members (user_id, email, role, name, initials, active, markets) values ($1, $2, $3, $2, $4, $5, $6)', [id[key], key + D, role, 'X' + key[0], active !== false, markets]);
  }
  const job = (await db.query("insert into public.properties (slug, label, market, stage, core) values ('j1', 'j1', 'NJ', 'Live', '{}') returning id")).rows[0].id;
  for (const k of ALL) await db.query("insert into public.asana_tasks (gid, project_gid, kind, name, fields) values ($1, '1', 'listing', $2, $3)", [k, 'Sample ' + k, k === 'none' ? {} : { 'Deal Side': SIDES[k] }]);
  for (const k of ['dev', 'loose', 'post']) await db.query("insert into public.asana_tasks (gid, project_gid, kind, name, property_id) values ($1, '1', $1, $1, $2)", [k, k === 'post' ? job : null]);

  async function as(who, sql, args) {
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [id[who] || '']);
    await db.exec('set role ' + (who === 'nobody' ? 'anon' : 'authenticated'));
    try { const r = await db.query(sql, args); return /^\s*(select|with)/i.test(sql) || /returning/i.test(sql) ? r.rows : r.affectedRows; }
    catch (e) { return 'no: ' + e.message; }
    finally { await db.exec('reset role'); await db.query("select set_config('request.jwt.claim.sub', '', false)"); }
  }
  const reads = async who => { const r = await as(who, "select gid from public.asana_tasks where kind = 'listing'"); return Array.isArray(r) ? r.map(x => x.gid).sort() : r; };
  const every = ALL.slice().sort(), ours = OURS.slice().sort();

  check('the owner, an admin, ops in any market and the desktop app read every listing task', [await reads('matthew'), await reads('adm'), await reads('opsNj'), await reads('opsNy'), await reads('helper')], [every, every, every, every, every]);
  check('marketing and the shared sign-in read our side only; blank and unknown sides are kept back', [await reads('mkt'), await reads('shared')], [ours, ours]);
  check('an agent, a site lead, someone who left and nobody at all: none', [await reads('agent'), await reads('site'), await reads('gone'), [].concat(await reads('nobody')).filter(x => !/^no: /.test(x))], [[], [], [], []]);
  check('the page\'s rule and the database\'s are the same', ALL.filter(k => MAP.isGvcListing({ fields: k === 'none' ? {} : { 'Deal Side': SIDES[k] } })).sort(), ours);
  const kinds = async who => (await as(who, "select gid from public.asana_tasks where kind <> 'listing' order by gid")).map(r => r.gid);
  check('the other kinds are as before', [await kinds('mkt'), await kinds('opsNj'), await kinds('agent')], [['dev', 'loose', 'post'], ['dev', 'loose', 'post'], ['post']]);

  // ---------- round the back ----------
  check('marketing: a count, a search, a sort and a join say nothing of them', [
    (await as('mkt', "select count(*)::int n from public.asana_tasks where kind = 'listing'"))[0].n,
    (await as('mkt', "select gid from public.asana_tasks where name ilike '%tenant%' or gid = 'buy' or fields ->> 'Deal Side' = 'Buy Side'")).length,
    (await as('mkt', "select max(name) m from public.asana_tasks where kind = 'listing'"))[0].m,
    (await as('mkt', "select count(*)::int n from (values ('buy'), ('list')) v(g) join public.asana_tasks t on t.gid = v.g"))[0].n], [5, 0, 'Sample one', 1]);
  check('marketing: a change that names no row touches only what they can see', await as('mkt', "update public.asana_tasks set ignored = true where true"), 8);
  check('and the rest were left alone', (await db.query("select gid from public.asana_tasks where ignored and kind = 'listing' order by gid")).rows.map(r => r.gid), ours);
  check('marketing: setting a buyer\'s aside, or asking for the row back, does nothing', [await as('mkt', "update public.asana_tasks set ignored = true where gid = 'buy'"), await as('mkt', "update public.asana_tasks set ignored = true where gid = 'buy' returning name")], [0, []]);
  check('marketing: setting one of ours aside still works, and back', [await as('mkt', "update public.asana_tasks set ignored = false where gid = 'list'"), await as('mkt', "update public.asana_tasks set ignored = true where gid = 'list' returning gid")], [1, [{ gid: 'list' }]]);
  check('marketing: the side can\'t be changed to open a row', /^no: /.test(String(await as('mkt', "update public.asana_tasks set fields = '{\"Deal Side\":\"List Side\"}'"))), true);
  check('ops set aside a buyer\'s task as before, and can\'t link one (0091)', [/^no: That task can't be linked/.test(await as('opsNj', "update public.asana_tasks set property_id = '" + job + "' where gid = 'buy'")), await as('opsNj', "update public.asana_tasks set ignored = true where gid = 'tenant'")], [true, 1]);
  await as('helper', "update public.asana_tasks set property_id = '" + job + "' where gid = 'buy'");   // one linked before 0091
  check('linked to a listing, a buyer\'s task is still kept back', [await reads('mkt'), await reads('agent')], [ours, []]);
  check('the desktop app adds, changes and removes one', [await as('helper', "insert into public.asana_tasks (gid, project_gid, kind, name, fields) values ('new', '1', 'listing', 'n', '{\"Deal Side\":\"Buy Side\"}') on conflict (gid) do update set name = excluded.name"), await as('helper', "update public.asana_tasks set name = 'm' where gid = 'new'"), await as('helper', "delete from public.asana_tasks where gid = 'new'")], [1, 1, 1]);
  const views = (await db.query("select viewname v from pg_views where schemaname = 'public' and definition ilike '%asana_tasks%'")).rows.map(r => r.v);
  const fns = (await db.query("select proname from pg_proc where pronamespace = 'public'::regnamespace and prosrc ~* '(from|join)\\s+(public\\.)?asana_tasks'")).rows;
  check('no view or function reads the table for somebody but these, which give back none of its rows: the three of 0091, and the developments\' view and history of 0101, which only ask whether an id is a step', [views, fns.map(f => f.proname).sort()], [['dev_projects_seen'], ['answer_buy_side', 'dev_lines_seen', 'guard_buyer_links', 'no_writes_to_buyers']]);

  // ---------- the way back ----------
  const undo = fs.readFileSync(UNDO, 'utf8');
  await db.exec(undo); await db.exec(undo);
  check('undone: as it was', [(await reads('mkt')).length, (await reads('agent')).length], [ALL.length, 0]);
  await db.exec(SQL);
  check('and put back', await reads('mkt'), ours);

  if (failures.length) { console.log(failures.length + ' FAILED\n  ' + failures.join('\n  ')); process.exit(1); }
  console.log(pass + ' passed');
})().catch(e => { console.error(e); process.exit(1); });
