/* "Fix the address" in the database: ask_name() and the one-ask-at-a-time trigger, and their undo, in a local Postgres with every migration on
   it. The rules' other half is test-address-fix.js. Nothing live is read.
     node scripts/test-address-db.js */
'use strict';
const fs = require('fs'), path = require('path'), { PGlite } = require('@electric-sql/pglite');
const F = require('../assets/js/address-fix.js'), DIR = path.join(__dirname, '../supabase/migrations'), read = f => fs.readFileSync(f, 'utf8');
let pass = 0; const failures = [];
const check = (name, got, want) => { const g = JSON.stringify(got), w = JSON.stringify(want); if (g === w) pass++; else failures.push(name + '\n      expected ' + w + '\n      got      ' + g); };

(async () => {
  const db = new PGlite(), id = {}; await db.exec(read(path.join(__dirname, 'test-locks-db.js')).match(/const STUBS = `([\s\S]*?)`;/)[1]);
  const PEOPLE = { matthew: ['owner'], helper: ['helper'], admin: ['admin'], opsnj: ['ops', ['NJ', 'FL']], opsnyc: ['ops', ['NYC']], mktg: ['marketing'], agent: ['team', ['NYC']] };
  for (const k of Object.keys(PEOPLE)) id[k] = (await db.query('insert into auth.users (email, email_confirmed_at) values ($1, now()) returning id', [k + '@gvcrealestateteam.com'])).rows[0].id;
  const files = fs.readdirSync(DIR).filter(f => /^\d{4}_.*\.sql$/.test(f)).sort(); for (const f of files) await db.exec(read(path.join(DIR, f)));
  const file = files.find(f => /_fix_address\.sql$/.test(f)), SQL = read(path.join(DIR, file)), UNDO = read(path.join(__dirname, '../supabase/undo/' + file.slice(0, 4) + '_undo.sql'));
  for (const k of Object.keys(PEOPLE)) await db.query("insert into public.members (user_id, name, initials, role, markets, active) values ($1, $2, 'XX', $3, $4, true) on conflict (user_id) do update set role = excluded.role, markets = excluded.markets, name = excluded.name, active = true", [id[k], k, PEOPLE[k][0], PEOPLE[k][1] || null]);
  const sw = (kind, detail, at) => db.query("insert into public.sync_state (kind, checked_at, ok, detail) values ($1, now() - $3::interval, true, $2) on conflict (kind) do update set checked_at = excluded.checked_at, ok = true, detail = excluded.detail", [kind, detail, at || '0 minutes']);
  await sw('name-write', 'on:NYC,NJ,FL'); await sw('fix-write', 'on:NYC,NJ,FL'); await sw('stage-write', 'on+back');
  const dev = (await db.query("insert into public.dev_projects (slug, label) values ('s-dev', 'S Dev') returning id")).rows[0].id;
  const placeCols = (await db.query("select column_name c from information_schema.columns where table_name = 'places' and is_nullable = 'NO' and column_default is null")).rows.map(r => r.c);

  let n = 0;
  const home = async (o, asana) => { n++; const r = Object.assign({ slug: 'h' + n, label: '7 Made Up - 2', market: 'NYC', stage: 'Live', kind: 'sale', asana_gid: 'g' + n }, o);
    r.asana = JSON.stringify(Object.assign({ gid: r.asana_gid, name: '7 Made Up - 2', section: 'Active', fields: { '🗓️ CC Date': null, 'Listing Status': 'Active' } }, asana)); const k = Object.keys(r);
    return (await db.query('insert into public.properties (' + k.join() + ') values (' + k.map((_, i) => '$' + (i + 1)).join() + ') returning id', k.map(x => r[x]))).rows[0].id; };
  const as = async (who, sql, args) => {
    await db.exec('begin; set local role ' + (who === 'anon' ? 'anon' : 'authenticated')); await db.query("select set_config('request.jwt.claim.sub', $1, true)", [id[who] || '']);
    try { const r = (await db.query(sql, args)).rows[0].r; await db.exec('commit'); return r; } catch (e) { await db.exec('rollback'); return e.message; }
  };
  const rowOf = async pid => (await db.query('select * from public.properties where id = $1', [pid])).rows[0];
  const ask = async (who, pid, address, unit, more) => { const v = Object.assign(F.valueOf(await rowOf(pid), address, unit), more); return as(who, 'select public.ask_name($1, $2, $3, $4, $5) r', [pid, v.from, v.address, v.unit, v.to]); };
  const fix = pid => as('matthew', 'select public.ask_fix($1, $2::jsonb) r', [pid, JSON.stringify({ ccOn: { from: null, to: '2027-03-01' } })]);
  const stage = pid => as('matthew', 'select public.ask_stage($1, $2) r', [pid, 'lost']);
  const word = r => (typeof r === 'string' ? r : 'asked'), ok = async (who, pid, a, u, m) => word(await ask(who, pid, a, u, m));
  const RD = ['7 Made Up Rd', '2'];

  const h = await home(), got = {};
  for (const w of Object.keys(PEOPLE).concat('anon')) { got[w] = await ok(w, h, ...RD); await db.exec("delete from public.asana_writes"); }
  check('who may ask', [got.matthew, got.admin, got.opsnyc, got.opsnj, got.mktg, got.agent, got.helper, /permission denied/.test(got.anon)], ['asked', 'asked', 'asked', 'not your market', 'not allowed', 'not allowed', 'not allowed', true]);
  const r = await ask('opsnyc', h, ...RD);
  check('the row it leaves is the page\'s own value', [r.field, r.asana_field, r.status, r.asked_by, r.task_gid, r.value], [F.FIELD, F.ASANA_FIELD, 'waiting', 'opsnyc', 'g1', Object.fromEntries(Object.entries(F.valueOf(await rowOf(h), ...RD)).sort((a, b) => a[0].length - b[0].length || (a[0] < b[0] ? -1 : 1)))]);
  check('a second one waits', await ok('matthew', h, ...RD), 'busy');
  const end = (pid, status, error, ago) => db.query("update public.asana_writes set status = $2, error = $3, asked_at = now() - $4::interval, done_at = now() - $4::interval where property_id = $1", [pid, status, error || null, ago || '1 minute']);
  await end(h, 'done'); check('landed and not read back: it waits', await ok('matthew', h, ...RD), 'still reading');
  await end(h, 'done', null, '25 hours'); check('for a day at most', await ok('matthew', h, ...RD), 'asked');
  await db.exec('delete from public.asana_writes'); const again = await ask('matthew', h, ...RD); await end(h, 'done');
  await db.query("update public.properties set asana = asana || jsonb_build_object('nameAsk', $2::text) where id = $1", [h, again.id]); check('used by the sync: free', await ok('matthew', h, ...RD), 'asked');
  await db.exec('delete from public.asana_writes'); await ask('matthew', h, ...RD); await end(h, 'done'); await db.query("update public.properties set asana = asana || '{\"name\":\"8 Made Up - 2\",\"nameAsk\":null}' where id = $1", [h]);
  check('renamed by hand in between: free', await ok('matthew', h, '8 Made Up Rd', '2'), 'asked');
  for (const e of [F.SAY.maybe, F.SAY.unsure]) { await end(h, 'failed', e); check('no answer from Asana (' + e + '): ten minutes', await ok('matthew', h, '8 Made Up Rd', '2'), 'still reading'); }
  await end(h, 'failed', F.SAY.maybe, '11 minutes'); check('then free', await ok('matthew', h, '8 Made Up Rd', '2'), 'asked');
  await end(h, 'failed', F.SAY.taken); check('a plain refusal holds nothing', await ok('matthew', h, '8 Made Up Rd', '2'), 'asked');

  /* which listings: the same answer as the page's own rule, but for what only the database sees */
  const cases = { ordinary: [{}], pitch: [{ stage: 'Pitch' }], sold: [{ stage: 'Sold' }], off: [{ stage: 'Off market' }], archived: [{ stage: 'Archived' }], purchase: [{ side: 'buy' }], gone: [{}, { gone: '2027-01-01' }],
    duplicate: [{}, { name: '7 Made Up - 2 [Duplicate]' }], otherTask: [{}, { gid: 'x' }], 'a development\'s': [{ dev_project_id: dev }] };
  for (const k of Object.keys(cases)) { const pid = await home(...cases[k]), row = await rowOf(pid); check('which: ' + k, (await ok('matthew', pid, ...RD)) === 'asked', F.fits(row) === ''); }
  check('being built, in any state\'s TJ New Dev', await ok('matthew', await home({ market: 'NJ' }, { section: '🏗️TJ New Dev' }), ...RD), 'not this listing');
  const hh = await home(); await db.query("insert into public.dev_projects (slug, label, house_listing_id) values ('s-h', 'H', $1)", [hh]); check('a development\'s own house', await ok('matthew', hh, ...RD), 'not this listing');

  const pp = await home({ market: 'NJ' }), pg = (await rowOf(pp)).asana_gid, need = (await db.query("select column_name c from information_schema.columns where table_schema = 'public' and table_name = 'dev_pipeline' and is_nullable = 'NO' and column_default is null")).rows.map(r => r.c).filter(c => c !== 'asana_gid');
  await db.query('insert into public.dev_pipeline (asana_gid' + need.map(c => ', ' + c).join('') + ') values ($1' + need.map((_, i) => ', $' + (i + 2)).join('') + ')', [pg].concat(need.map(c => (c === 'market' ? 'NJ' : 'x'))));
  check('on ND Pipeline', await ok('matthew', pp, ...RD), 'not this listing');
  await db.query('update public.dev_pipeline set gone_at = now() where asana_gid = $1', [pg]); check('off it again', await ok('matthew', pp, ...RD), 'asked');

  /* the name's shape */
  const s = await home(), bad = async (m, a) => ok('matthew', s, a || '7 Made Up Rd', '2', m);
  check('a name that isn\'t the two put together', [await bad({ to: '7 Made Up Rd - 3' }), await bad({ to: '7 Made Up Rd' }), await bad({ to: '7 Made Up Rd - 2 (Rental)' }), await bad({ address: '8 Made Up Rd' })], Array(4).fill('bad value'));
  check('a street that can\'t be one', [await ok('matthew', s, 'Made Up Rd', '2'), await ok('matthew', s, '7', '2'), await ok('matthew', s, '7 Made Up Rd, Brick', '2'), await ok('matthew', s, '7 Made Up Rd (House 2)', ''), await ok('matthew', s, '7 Made Up Rd - 9', '2'), await ok('matthew', s, '7 Made Up [x]', '2')], Array(6).fill('bad value'));
  check('a unit that can\'t be one', [await ok('matthew', s, '7 Made Up Rd', '2 (x)'), await ok('matthew', s, '7 Made Up Rd', '9 - A'), await ok('matthew', s, '7 Made Up Rd', 'x'.repeat(21))], Array(3).fill('bad value'));
  check('nothing changed', await ok('matthew', s, '7 Made Up', '2'), 'bad value');
  check('a rental says so, and only a rental', [await ok('matthew', await home({ kind: 'rental' }, { name: '7 Made Up - 2 (Rental)' }), ...RD), await ok('matthew', await home({ kind: 'rental' }, { name: '7 Made Up - 2 (Rental)' }), '7 Made Up Rd', '2', { to: '7 Made Up Rd - 2' })], ['asked', 'bad value']);
  check('someone renamed it since', await bad({ from: '9 Made Up - 2' }), 'changed');
  check('a unit taken away', await ok('matthew', await home(), '7 Made Up', ''), 'asked');

  /* another deal on the home */
  const place = (await db.query('insert into public.places (' + placeCols.join() + ') values (' + placeCols.map((_, i) => '$' + (i + 1)).join() + ') returning id', placeCols.map(c => (c === 'market' ? 'NYC' : 'p-x')))).rows[0].id;
  const alone = await home({ place_id: place }); check('alone on its home', await ok('matthew', alone, ...RD), 'asked'); await db.exec('delete from public.asana_writes');
  await home({ place_id: place, stage: 'Archived', kind: 'rental' }); check('an old rental there', await ok('matthew', alone, ...RD), 'another deal');

  /* the switch */
  const q = await home();
  await sw('name-write', 'on:NJ'); check('off in this market', await ok('matthew', q, ...RD), 'switched off');
  await sw('name-write', 'on:NYC', '16 minutes'); check('the app gone quiet', await ok('matthew', q, ...RD), 'switched off');
  await sw('name-write', 'off'); check('off', await ok('matthew', q, ...RD), 'switched off');
  await db.query(`delete from public.sync_state where kind = 'name-write'`); check('never switched on (no row, as on the day it goes live): refused for the owner, an admin and ops, and nothing is left behind', [await ok('matthew', q, ...RD), await ok('admin', q, ...RD), await ok('opsnyc', q, ...RD),
    (await db.query(`select count(*)::int n from public.asana_writes where property_id = $1`, [q])).rows[0].n], ['switched off', 'switched off', 'switched off', 0]); await sw('name-write', 'on:NYC');

  /* one kind at a time, every way round */
  const KIND = { name: p => ok('matthew', p, ...RD), fix: async p => word(await fix(p)), stage: async p => word(await stage(p)) };
  for (const a of Object.keys(KIND)) for (const b of Object.keys(KIND)) if (a !== b) { await db.exec('delete from public.asana_writes'); const p = await home(); check(a + ' then ' + b, [await KIND[a](p), await KIND[b](p)], ['asked', 'busy with the ' + a]);
    await db.exec('delete from public.asana_writes');
    for (const [state, old] of [['waiting', 11], ['working', 11], ['working', 2000], ['failed', 0]]) { const d = await home(); await KIND[a](d); await db.query("update public.asana_writes set status = $2, asked_at = now() - make_interval(mins => $3) where property_id = $1", [d, state, old]);
      check(a + ' ' + state + ' ' + old + ' minutes (stuck, refused, or the PC off), then ' + b, await KIND[b](d), 'asked'); }
    await db.query("update public.asana_writes set asked_at = now() - interval '11 minutes' where property_id = $1", [p]); check(a + ', dead for ten minutes, then ' + b, await KIND[b](p), 'asked');
    const e = await home(); await KIND[a](e); await end(e, 'done'); check(a + ' done, then ' + b, await KIND[b](e), 'asked'); }
  const o = await home(); for (const f of ['step', 'zip', 'listingUrl', 'agentIds']) await db.query("insert into public.asana_writes (property_id, task_gid, field, asana_field, value) values ($1, 'g', $2, 'x', '1')", [o, f]);
  check('a tick, a zip, a link and the agents hold nothing', await KIND.name(o), 'asked');
  await db.query("insert into public.asana_writes (property_id, task_gid, field, asana_field, value) values ($1, 'g', 'zip', 'x', '1')", [o]); check('nor are they held', (await db.query("select count(*)::int c from public.asana_writes where property_id = $1 and field = 'zip'", [o])).rows[0].c, 2);
  const st = await home(); await stage(st); check('a newer stage change still replaces its own', word(await stage(st)), 'asked');
  await db.exec('delete from public.asana_writes');
  await db.query("insert into public.asana_writes (property_id, task_gid, field, asana_field, value, asked_by, status) select $1, 'g', 'name', 'Name', '{}', 'matthew', 'failed' from generate_series(1, 20)", [o]);
  check('twenty an hour', [await KIND.name(q), await ok('admin', q, ...RD)], ['too many', 'asked']);

  await db.exec(UNDO); await db.exec(UNDO); const u = await home(); check('after the undo: no ask, and the others as before', [/does not exist/.test(await ok('matthew', u, ...RD)), await KIND.fix(u), await KIND.stage(u)], [true, 'asked', 'asked']);
  await db.exec(SQL); await db.exec(SQL); await sw('name-write', 'on:NYC'); check('and on again, twice', await ok('admin', await home(), ...RD), 'asked');
  console.log(pass + ' passed, ' + failures.length + ' failed'); failures.forEach(f => console.log('FAIL ' + f)); process.exit(failures.length ? 1 : 0);
})().catch(e => { console.log('FAIL ' + e.stack.slice(0, 600)); process.exit(1); });
