/* ============================================================
   A stage move is never asked for on a listing whose Asana task is marked [Duplicate], in a local Postgres (PGlite).
   Covers supabase/migrations/0094_duplicate_moves.sql and supabase/undo/0094_undo.sql. Made-up rows only.
   `node scripts/run-tests.js test-duplicate-moves-db.js`
   ============================================================ */
'use strict';
const fs = require('fs'), path = require('path');
const { PGlite } = require('@electric-sql/pglite');
const DIR = path.join(__dirname, '..', 'supabase', 'migrations'), FILE = '0094_duplicate_moves.sql', UNDO = path.join(__dirname, '..', 'supabase', 'undo', '0094_undo.sql');
let pass = 0; const failures = [];
function check(name, got, want) { const g = JSON.stringify(got), w = JSON.stringify(want); if (g === w) pass++; else failures.push(name + '\n      expected ' + w + '\n      got      ' + g); }
const STUBS = fs.readFileSync(path.join(__dirname, 'test-locks-db.js'), 'utf8').match(/const STUBS = `([\s\S]*?)`;/)[1];

(async () => {
  const db = new PGlite(), D = '@gvcrealestateteam.com', id = {};
  await db.exec(STUBS);
  for (const k of ['matthew', 'helper', 'team']) id[k] = (await db.query('insert into auth.users (email, email_confirmed_at) values ($1, now()) returning id', [k + D])).rows[0].id;
  for (const f of fs.readdirSync(DIR).filter(f => /^\d{4}_.*\.sql$/.test(f)).sort()) await db.exec(fs.readFileSync(path.join(DIR, f), 'utf8'));
  const SQL = fs.readFileSync(path.join(DIR, FILE), 'utf8');
  await db.exec(SQL);   // twice
  for (const [key, role, markets] of [['ops', 'ops', ['NYC', 'NJ', 'FL']], ['agent', 'team', ['NYC']]]) {
    id[key] = (await db.query('insert into auth.users (email, email_confirmed_at) values ($1, now()) returning id', [key + D])).rows[0].id;
    await db.query('insert into public.members (user_id, email, role, name, initials, active, markets) values ($1, $2, $3, $2, $4, true, $5)', [id[key], key + D, role, 'X' + key[0], markets]);
  }
  for (const k of ['stage-write', 'stage-write-nj', 'stage-write-fl']) await db.query("insert into public.sync_state (kind, ok, detail, checked_at) values ($1, true, 'on+back', now()) on conflict (kind) do update set ok = true, detail = 'on+back', checked_at = now()", [k]);
  for (const k of ['stage-write-prep', 'stage-forward']) await db.query("insert into public.sync_state (kind, ok, detail, checked_at) values ($1, true, 'on:NYC,NJ,FL', now()) on conflict (kind) do update set ok = true, detail = 'on:NYC,NJ,FL', checked_at = now()", [k]);
  let seq = 0;
  const listing = async (stage, section, name, o) => { o = o || {}; const gid = String(500 + (++seq)); return (await db.query("insert into public.properties (slug, label, market, stage, stage_source, side, core, asana_gid, asana) values ($1, $1, $2, $3, 'Asana', 'list', '{}', $4, $5) returning id",
    ['l' + seq, o.market || 'NYC', stage, gid, { gid: o.old ? '1' : gid, name, section, fields: { '🗓️ Listing Date': null } }])).rows[0].id; };
  async function as(who, sql, args) {
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [id[who] || '']);
    await db.exec('set role authenticated');
    try { await db.query(sql, args); return 'asked'; } catch (e) { return e.message; }
    finally { await db.exec('reset role'); await db.query("select set_config('request.jwt.claim.sub', '', false)"); }
  }
  const move = async (who, p, m) => { await db.query("update public.asana_writes set asked_at = now() - interval '2 days', status = 'failed'"); return as(who, 'select public.ask_stage($1, $2)', [p, m]); };
  const M = '12 Made Up St - 1A', X = M + ' [Duplicate]', HAD = async p => (await db.query('select count(*)::int n from public.asana_writes where property_id = $1', [p])).rows[0].n;
  for (const [m, stage, section] of [['lost', 'Live', '🟢 Active'], ['to-prep', 'Live', '🟢 Active'], ['won', 'Pitch', '📞 Leads'], ['pitch-lost', 'Pitch', '📞 Leads'], ['pitch-mistake', 'Pitch', '📞 Leads'], ['back-active', 'Off market', '🪦 Graveyard'], ['back-prep', 'Off market', '🪦 Graveyard'], ['pitch-back', 'Archived', '🪦 Graveyard'], ['deal-fell-through', 'In contract', '🔴 In Contract']]) {
    const good = await listing(stage, section, M), dup = await listing(stage, section, X);
    check(m + ': goes on an ordinary task, refused on a duplicate, and nothing is left behind', [await move('ops', good, m), await move('ops', dup, m), await HAD(dup)], ['asked', 'marked duplicate', 0]);
  }
  const fwd = (p, m, on) => as('ops', 'select public.ask_forward($1, $2, $3, null)', [p, m, on]);
  { const today = (await db.query("select (now() at time zone 'America/New_York')::date::text d")).rows[0].d, g = await listing('Prep', '🛠️ In Prep to List', M), d = await listing('Prep', '🛠️ In Prep to List', X);
    const a = [await fwd(g, 'go-active', today), await fwd(d, 'go-active', today), await HAD(d)];
    check('Go active the same', a, ['asked', 'marked duplicate', 0]); }
  check('each market the same', [await move('ops', await listing('Live', '🟢 Active', X, { market: 'NJ' }), 'lost'), await move('ops', await listing('Live', '🟢 Active', X, { market: 'FL' }), 'lost')], ['marked duplicate', 'marked duplicate']);
  check('however the mark is typed', await move('ops', await listing('Live', '🟢 Active', '[ DUPLICATE ] ' + M), 'lost'), 'marked duplicate');
  { const p = await listing('Live', '🟢 Active', M); await db.query("update public.properties set asana = asana || '{\"gone\": \"2027-01-01T10:00:00Z\", \"goneWhy\": \"duplicate\"}' where id = $1", [p]); check('as the update leaves it: the old name, and goneWhy', await move('ops', p, 'lost'), 'marked duplicate'); }
  check('the word without its brackets is an address like any other', await move('ops', await listing('Live', '🟢 Active', '12 Duplicate St - 1A'), 'lost'), 'asked');
  check('linked to another task since it was read: the old mark doesn\'t count', await move('ops', await listing('Live', '🟢 Active', X, { old: true }), 'lost'), 'asked');
  check('somebody who may not move a listing is told that, not about the mark', await move('agent', await listing('Live', '🟢 Active', X), 'lost'), 'not allowed');
  { const p = await listing('Live', '🟢 Active', X); await db.query("insert into public.asana_writes (property_id, task_gid, field, asana_field, value) values ($1, '1', 'zip', '📍 Zip', '\"10001\"')", [p]); check('only moves: the save of a fact goes through, and the desktop app refuses to send it', await HAD(p), 1); }
  { const p = await listing('Live', '🟢 Active', X); let e = null; try { await db.query("insert into public.asana_writes (property_id, task_gid, field, asana_field, value) values ($1, '1', 'stage', 'Listing Status', '\"ready-to-list\"')", [p]); } catch (x) { e = x.message; } check('a move asked for any other way (a new house is ready, ask_house) is refused by the same test', e, 'marked duplicate'); }
  const fn = async () => (await db.query("select (select count(*)::int from pg_proc where proname = 'no_moves_on_duplicates') f, (select count(*)::int from pg_trigger where tgname = 'asana_writes_no_duplicates') t")).rows[0];
  check('nobody calls the function by hand', (await db.query("select has_function_privilege('authenticated', 'public.no_moves_on_duplicates()', 'execute') a")).rows[0].a, false);
  const U = fs.readFileSync(UNDO, 'utf8'); await db.exec(U); await db.exec(U);
  check('the undo takes both away, twice over', [await fn(), await move('ops', await listing('Live', '🟢 Active', X), 'lost')], [{ f: 0, t: 0 }, 'asked']);
  await db.exec(SQL); check('and it goes on again', await fn(), { f: 1, t: 1 });
  console.log(pass + ' passed' + (failures.length ? ', ' + failures.length + ' failed\n' + failures.map(f => '  FAIL ' + f).join('\n') : ''));
  process.exit(failures.length ? 1 : 0);
})().catch(e => { console.log('  FAIL ' + (e.stack || e)); process.exit(1); });
