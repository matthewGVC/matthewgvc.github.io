/* A development's facts, changed by the people who run it (supabase/migrations/*_dev_facts.sql and its undo), in a local Postgres with every migration
   on it. The page is test-dev-facts.js. Nothing live is read.   node scripts/test-dev-facts-db.js */
'use strict';
const fs = require('fs'), path = require('path'), { PGlite } = require('@electric-sql/pglite');
const DIR = path.join(__dirname, '../supabase/migrations'), read = f => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n');
let pass = 0; const failures = [];
const check = (name, got, want) => { const flat = x => JSON.stringify(x, (k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort()) : v)), g = flat(got), w = flat(want); if (g === w) pass++; else failures.push(name + '\n      expected ' + w + '\n      got      ' + g); };

(async () => {
  const db = new PGlite(), id = {}; await db.exec(read(path.join(__dirname, 'test-locks-db.js')).match(/const STUBS = `([\s\S]*?)`;/)[1]);
  const PEOPLE = { matthew: ['owner'], helper: ['helper'], admin: ['admin'], opsnj: ['ops', ['NJ']], opsfl: ['ops', ['FL']], mktg: ['marketing'], agent: ['team', ['NJ']], site: ['site'], shared: ['shared'] };
  for (const k of Object.keys(PEOPLE)) id[k] = (await db.query('insert into auth.users (email, email_confirmed_at) values ($1, now()) returning id', [k + '@gvcrealestateteam.com'])).rows[0].id;
  const files = fs.readdirSync(DIR).filter(f => /^\d{4}_.*\.sql$/.test(f)).sort(); for (const f of files) await db.exec(read(path.join(DIR, f)));
  const file = files.find(f => /_dev_facts\.sql$/.test(f)), SQL = read(path.join(DIR, file)), UNDO = read(path.join(__dirname, '../supabase/undo/' + file.slice(0, 4) + '_undo.sql'));
  for (const k of Object.keys(PEOPLE)) await db.query("insert into public.members (user_id, name, initials, role, markets, active) values ($1, $2, 'XX', $3, $4, true) on conflict (user_id) do update set role = excluded.role, markets = excluded.markets, name = excluded.name", [id[k], k, PEOPLE[k][0], PEOPLE[k][1] || null]);
  const sup = async (q, a) => (await db.query(q, a || [])).rows;
  const as = async (who, q, a) => {
    await db.exec('begin; set local role ' + (who === 'anon' ? 'anon' : 'authenticated')); await db.query("select set_config('request.jwt.claim.sub', $1, true)", [id[who] || '']);
    try { const r = (await db.query(q, a || [])).rows; await db.exec('commit'); return r; } catch (e) { await db.exec('rollback'); throw e; }
  };
  const said = e => e.message.replace(/^(permission denied|new row violates).*/s, 'denied');
  let n = 0;
  const FACTS = { kind: 'sfh', homes: 2, pipeline: [{ gid: 'g1' }], units: 8, completion: 'Q4 2027', sources: { units: { from: 'Fact sheet' }, completion: { from: 'Fact sheet' } } };
  const dev = async (market, facts) => { n++; return (await sup('insert into public.dev_projects (slug, label, market, facts, status) values ($1, $2, $3, $4, $5) returning id', ['d' + n, n + ' Sample St', market || 'NJ', JSON.stringify(facts === undefined ? FACTS : facts), 'active']))[0].id; };
  const save = (who, d, k, v, was) => as(who, 'select public.save_dev_fact($1, $2, $3, $4) r', [d, k, JSON.stringify(v), JSON.stringify(was === undefined ? null : was)]).then(r => r[0].r, said);
  const row = async d => (await sup('select * from public.dev_projects where id = $1', [d]))[0], log = d => sup("select field, old_value, new_value, note, asked_by, source from public.changes where dev_project_id = $1 order by at, id", [d]);
  const TODAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date());

  const who = {}; for (const w of Object.keys(PEOPLE).concat('anon')) { const r = await save(w, await dev(), 'completion', 'Q1 2028', 'Q4 2027'); who[w] = typeof r === 'string' ? r : true; }
  check('the owner, an admin and that market\'s ops manager; nobody else', who, { matthew: true, helper: 'not allowed', admin: true, opsnj: true, opsfl: 'not allowed', mktg: 'not allowed', agent: 'not allowed', site: 'not allowed', shared: 'not allowed', anon: 'denied' });

  let d = await dev(), v = (await row(d)).version; const r = await save('opsnj', d, 'completion', '  Q1   2028 ', 'Q4 2027'), now = await row(d);
  check('one fact moves, its source says who and when, and the rest stays', now.facts, Object.assign({}, now.facts, FACTS, { completion: 'Q1 2028', sources: { units: { from: 'Fact sheet' }, completion: { from: 'Matt', by: 'opsnj', on: TODAY } } }));
  check('the row comes back, one version on', [r.id === d, r.version, now.version], [true, v + 1, v + 1]);
  check('and one line in the history, under their name', await log(d), [{ field: 'facts', old_value: 'Q4 2027', new_value: 'Q1 2028', note: 'Completion set by hand.', asked_by: 'opsnj', source: 'Matt' }]);
  check('somebody was there first: nothing is saved', [await save('admin', d, 'completion', 'Q2 2028', 'Q4 2027'), (await row(d)).facts.completion, (await log(d)).length], ['changed', 'Q1 2028', 1]);
  check('the same save again: no second line, no new version', [(await save('opsnj', d, 'completion', 'Q1 2028', 'Q4 2027')).version, (await log(d)).length], [v + 1, 1]);
  await save('opsnj', d, 'completion', null, 'Q1 2028'); const c = (await row(d)).facts;
  check('cleared: the fact and its source go', ['completion' in c, Object.keys(c.sources), (await log(d)).pop().note], [false, ['units'], 'Completion cleared.']);
  { const M = require('../assets/js/dev-milestones.js'), f = await dev('NJ', { kind: 'multi', units: 8 }), ou = { total: 8, left: 8, seen: 0, typed: true }; await save('opsnj', f, 'units', null, 8); const g = (await row(f)).facts;
    check('cleared on one made from the form, with no sources: the old count goes with it', [g, M.unitsNow({ facts: g, overview: { units: ou } }), M.unitsNow({ facts: { kind: 'multi', units: 8 }, overview: { units: ou } }).total], [{ kind: 'multi', sources: {} }, null, 8]); }
  check('a first value for a blank one', (await save('opsnj', d, 'architect', 'Sample Architects', null)).facts.architect, 'Sample Architects');
  check('the owner\'s own carries no name beside it', (await save('matthew', d, 'units', 9, 8)).facts.sources.units, { from: 'Matt', on: TODAY });
  check('a development with no facts at all', (await save('opsnj', await dev('NJ', {}), 'town', 'Rumson', null)).facts.town, 'Rumson');

  d = await dev();
  for (const k of ['kind', 'homes', 'pipeline', 'sources', 'checkedOn', 'diligence', 'address', 'price', '']) check('not one of the nine: ' + k, await save('matthew', d, k, 'x', null), 'bad value');
  for (const [k, x, was] of [['units', 0, 8], ['units', 2.5, 8], ['units', '9', 8], ['units', -1, 8], ['units', 10000, 8], ['website', 'http://a.com', null], ['website', 'https://a b', null], ['website', 'javascript:alert(1)', null], ['town', { a: 1 }, null], ['town', 5, null], ['town', 'x'.repeat(201), null]])
    check('refused: ' + k + ' ' + JSON.stringify(x).slice(0, 30), await save('matthew', d, k, x, was), 'bad value');
  check('a development that isn\'t there', await save('matthew', '00000000-0000-0000-0000-000000000000', 'town', 'Rumson', null), 'not this');
  check('nothing of those was kept', [(await row(d)).facts, await log(d)], [(await row(await dev())).facts, []]);

  const direct = (w, set) => as(w, 'update public.dev_projects set ' + set + ' where id = $1 returning id', [d]).then(x => x.length, said);
  const PATHS = ["facts = '{}'::jsonb", "status = 'finished'", "milestones = '{\"x\": 1}'::jsonb"], shut = [];
  for (const w of ['admin', 'opsnj', 'mktg', 'agent', 'site', 'shared']) for (const p of PATHS) shut.push(await direct(w, p));
  check('the function is the only way: a direct write is refused or changes nothing', shut.filter(x => x !== 0 && typeof x !== 'string'), []);
  check('the owner\'s direct write is as it was', await direct('matthew', "status = 'dormant'"), 1);
  check('save_job still refuses facts from ops', await as('opsnj', "select public.save_job('dev_projects', $1, $2, $3, '[]'::jsonb)", [d, (await row(d)).version, JSON.stringify({ facts: {} })]).then(() => 'saved', said), 'not allowed');
  check('the door is shut again in the same transaction', await (async () => {
    await db.exec('begin; set local role authenticated'); await db.query("select set_config('request.jwt.claim.sub', $1, true)", [id.opsnj]);
    try { await db.query('select public.save_dev_fact($1, $2, $3, $4)', [d, 'town', '"Rumson"', 'null']); const x = await db.query("update public.dev_projects set facts = '{}'::jsonb where id = $1 returning id", [d]); return x.rows.length ? 'open' : 'shut'; } catch (e) { return 'shut'; } finally { await db.exec('rollback'); }
  })(), 'shut');

  const body = (s, f) => { const i = s.indexOf('function public.' + f + '('); return s.slice(i, s.indexOf('end $$;', i)); };
  const was = { guard_dev_project_facts: read(path.join(DIR, '0035_review_hardening.sql')), guard_member_writes: read(path.join(DIR, '0058_locks_in_the_database.sql')) };
  check('no later migration has changed the two guards', files.filter(f => f !== file && /function public\.guard_(dev_project_facts|member_writes)\(/.test(read(path.join(DIR, f)))), ['0035_review_hardening.sql', '0058_locks_in_the_database.sql']);
  check('the undo\'s guards are theirs, word for word', Object.keys(was).map(f => body(UNDO, f) === body(was[f], f)), [true, true]);
  await db.exec(SQL); check('it goes on twice', typeof await save('opsnj', await dev(), 'town', 'Rumson', null), 'object');
  await db.exec(UNDO); await db.exec(UNDO);
  check('undone, twice: the function is gone, the guards hold and the owner still saves', [(await save('opsnj', d, 'town', 'Rumson', null)).includes('does not exist'), typeof await direct('admin', PATHS[0]), await direct('matthew', PATHS[1])], [true, 'string', 1]);
  await db.exec(SQL); check('and on again', typeof await save('opsnj', await dev(), 'town', 'Rumson', null), 'object');

  if (failures.length) { console.log(failures.length + ' of ' + (pass + failures.length) + ' checks FAILED:'); failures.forEach(f => console.log('  - ' + f)); process.exit(1); }
  console.log('All ' + pass + ' checks passed.');
})().catch(e => { console.error(e); process.exit(1); });
