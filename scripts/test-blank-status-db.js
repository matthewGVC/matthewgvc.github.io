/* A blank Listing Status filled in from the Errors page: ask_fix() as supabase/migrations/0068_blank_listing_status.sql made it (0085 keeps it), its undo, in a
   local Postgres with every migration on it. The page's half is test-asana-fix.js, the desktop app's test-asana-write.js. Nothing live is read.
     node scripts/test-blank-status-db.js */
'use strict';
const fs = require('fs'), path = require('path'), { PGlite } = require('@electric-sql/pglite');
const FX = require('../assets/js/asana-fix.js'), DIR = path.join(__dirname, '../supabase/migrations'), read = f => fs.readFileSync(f, 'utf8');
let pass = 0; const failures = [];
const check = (name, got, want) => { const g = JSON.stringify(got), w = JSON.stringify(want); if (g === w) pass++; else failures.push(name + '\n      expected ' + w + '\n      got      ' + g); };

(async () => {
  const db = new PGlite(), id = {}; await db.exec(read(path.join(__dirname, 'test-locks-db.js')).match(/const STUBS = `([\s\S]*?)`;/)[1]);
  const PEOPLE = { matthew: ['owner'], helper: ['helper'], admin: ['admin'], opsnj: ['ops', ['NJ', 'FL']], opsnyc: ['ops', ['NYC']], mktg: ['marketing'], agent: ['team', ['NJ']] };
  for (const k of Object.keys(PEOPLE)) id[k] = (await db.query('insert into auth.users (email, email_confirmed_at) values ($1, now()) returning id', [k + '@gvcrealestateteam.com'])).rows[0].id;
  const files = fs.readdirSync(DIR).filter(f => /^\d{4}_.*\.sql$/.test(f)).sort(); for (const f of files) await db.exec(read(path.join(DIR, f)));
  const SQL = read(path.join(DIR, files.find(f => f.startsWith('0068_')))), UNDO = read(path.join(__dirname, '../supabase/undo/0068_undo.sql')), OLD = read(path.join(DIR, files.find(f => f.startsWith('0051_'))));
  for (const k of Object.keys(PEOPLE)) await db.query("insert into public.members (user_id, name, initials, role, markets, active) values ($1, $2, 'XX', $3, $4, true) on conflict (user_id) do update set role = excluded.role, markets = excluded.markets, active = true", [id[k], k, PEOPLE[k][0], PEOPLE[k][1] || null]);
  await db.query("insert into public.sync_state (kind, checked_at, ok, detail) values ('fix-write', now(), true, 'on:NYC,NJ,FL') on conflict (kind) do update set checked_at = now(), ok = true, detail = excluded.detail");
  const dev = (await db.query("insert into public.dev_projects (slug, label) values ('s-dev', 'S Dev') returning id")).rows[0].id;

  let n = 0;
  const home = async (o, asana) => { n++; const r = Object.assign({ slug: 'h' + n, label: 'H' + n, market: 'NJ', stage: 'Prep', side: 'list', kind: 'sale', asana_gid: 'g' + n, dev_project_id: dev }, o);
    r.asana = JSON.stringify(Object.assign({ gid: r.asana_gid, name: 'H' + n, section: '🏗️TJ New Dev', fields: { 'Listing Status': null, '🗓️ CC Date': null, '📍 Zip': null } }, asana)); const k = Object.keys(r);
    return (await db.query('insert into public.properties (' + k.join() + ') values (' + k.map((_, i) => '$' + (i + 1)).join() + ') returning id', k.map(x => r[x]))).rows[0].id; };
  const ask = async (who, pid, set) => {
    await db.exec('begin; set local role ' + (who === 'anon' ? 'anon' : 'authenticated')); await db.query("select set_config('request.jwt.claim.sub', $1, true)", [id[who] || '']);
    try { const r = (await db.query('select public.ask_fix($1, $2::jsonb) r', [pid, JSON.stringify(set)])).rows[0].r; return [r.field, r.status, Object.fromEntries(Object.entries(r.value).map(([k, v]) => [k, { from: v.from, to: v.to }]))]; } catch (e) { return e.message; } finally { await db.exec('rollback'); }
  };
  const SET = { listingStatus: { from: null, to: 'TJ New Dev' } }, YES = ['fix', 'waiting', SET];

  const newest = read(path.join(DIR, files.filter(f => /create or replace function public\.ask_fix\(/.test(read(path.join(DIR, f)))).pop()));
  const keys = [...newest.matchAll(/^\s+'(\w+)',\s+'([^']+)'[,)]/gm)].map(m => [m[1], m[2]]);
  check('the SQL\'s keys and fields are asana-fix.js\'s', keys, FX.KEYS.map(k => [k, FX.asanaField(k)]));
  const h = await home();
  const got = {}; for (const w of Object.keys(PEOPLE).concat('anon')) got[w] = typeof (await ask(w, h, SET)) !== 'string';
  check('the owner, an admin and that market\'s ops manager may ask; nobody else', got, { matthew: true, helper: false, admin: true, opsnj: true, opsnyc: false, mktg: false, agent: false, anon: false });
  check('the row it leaves', await ask('opsnj', h, SET), YES);
  check('on a listing in that section with no development too', await ask('matthew', await home({ dev_project_id: null }), SET), YES);
  check('any other status, a blank, one that replaces, or a date beside it: refused', [await ask('matthew', h, { listingStatus: { from: null, to: 'In Prep to List' } }), await ask('matthew', h, { listingStatus: { from: 'Active', to: null } }), await ask('matthew', h, { listingStatus: { from: 'Active', to: 'TJ New Dev' } }),
    await ask('matthew', h, Object.assign({ zip: { from: null, to: '07760' } }, SET))], Array(4).fill('bad value'));
  check('another section, or none: not this listing', [await ask('matthew', await home({}, { section: '🟡  In Prep to List' }), SET), await ask('matthew', await home({}, { section: null }), SET), await ask('matthew', await home({ stage: 'Live', dev_project_id: null }, { section: '🟢  Active' }), SET)], Array(3).fill('not this listing'));
  check('a purchase, an archived one, a gone task: not this listing', [await ask('matthew', await home({ side: 'buy' }), SET), await ask('matthew', await home({ stage: 'Archived' }), SET), await ask('matthew', await home({}, { gone: '2026-12-01' }), SET)], Array(3).fill('not this listing'));
  check('a status there already is "changed"; a task with no such field says so', [await ask('matthew', await home({}, { fields: { 'Listing Status': 'Active' } }), SET), await ask('matthew', await home({}, { fields: {} }), SET)], ['changed', 'no field']);
  const ZIP = { zip: { from: null, to: '07760' } };
  check('every other change to a home still under its development is refused as before; one In Prep to List takes it', [await ask('matthew', h, ZIP), (await ask('matthew', await home({}, { section: '🟡  In Prep to List' }), ZIP))[1]], ['not this listing', 'waiting']);

  const body = s => s.slice(s.indexOf('create or replace function public.ask_fix'), s.indexOf('revoke execute on function public.ask_fix'));
  const lf = s => s.replace(/\r\n/g, '\n');
  check('the undo is 0051\'s function word for word', lf(body(UNDO)) === lf(body(OLD)), true);
  await db.exec(UNDO); await db.exec(UNDO); check('after the undo it is refused', await ask('matthew', h, SET), 'bad value');
  await db.exec(SQL); await db.exec(SQL); check('and the file goes on again, twice', await ask('matthew', h, SET), YES);

  console.log(pass + ' passed, ' + failures.length + ' failed'); failures.forEach(f => console.log('FAIL ' + f)); process.exit(failures.length ? 1 : 0);
})().catch(e => { console.log('FAIL ' + e.stack); process.exit(1); });
