/* ============================================================
   What an agent can read of a development in the database itself (migration *_development_steps_seen.sql, 0101), in a local Postgres (PGlite)
   set up from every migration, each applied twice. Made-up names only. The rule is held to assets/js/who-sees.js, the pages' own.
   Run: node scripts/test-dev-seen-db.js
   ============================================================ */
'use strict';
const fs = require('fs'), path = require('path');
const { PGlite } = require('@electric-sql/pglite');
const SEES = require('../assets/js/who-sees.js');
const DIR = path.join(__dirname, '..', 'supabase', 'migrations'), UNDO = path.join(__dirname, '..', 'supabase', 'undo');
let pass = 0; const failures = [];
function check(name, got, want) { const g = JSON.stringify(got), w = JSON.stringify(want); if (g === w) { pass++; return; } failures.push(name + '\n      expected ' + w + '\n      got      ' + g); }
const sorted = o => (o && typeof o === 'object' && !Array.isArray(o) ? Object.keys(o).sort().reduce((a, k) => (a[k] = sorted(o[k]), a), {}) : Array.isArray(o) ? o.map(sorted) : o);
const read = p => fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n');

const STUBS = `
  create role anon nologin; create role authenticated nologin;
  create schema auth;
  create table auth.users (id uuid primary key default gen_random_uuid(), email text unique, email_confirmed_at timestamptz);
  create table auth.identities (user_id uuid references auth.users(id) on delete cascade, provider text, email text);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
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
const T = (gid, name, section, parentGid, more) => Object.assign({ gid, name, section: section === undefined ? 'Construction' : section, parentGid: parentGid || null, startOn: null, dueOn: '2027-03-01', completed: false, completedAt: null, milestone: false }, more);

(async () => {
  const files = fs.readdirSync(DIR).filter(f => /^\d{4}_.*\.sql$/.test(f)).sort(), FILE = files.filter(f => /_development_steps_seen\.sql$/.test(f))[0];
  if (!FILE) { console.error('no *_development_steps_seen.sql in supabase/migrations'); process.exit(1); }
  const SQL = read(path.join(DIR, FILE)), BACK = read(path.join(UNDO, FILE.slice(0, 4) + '_undo.sql'));
  const db = new PGlite(), id = {};
  await db.exec(STUBS);
  const q = async (sql, p) => (await db.query(sql, p)).rows;
  const user = async key => { const email = (key === 'matt' ? 'matthew' : key === 'shared' ? 'team' : key) + '@' + D;
    id[key] = (await q('insert into auth.users (email, email_confirmed_at) values ($1, now()) returning id', [email]))[0].id;
    await q('insert into auth.identities (user_id, provider, email) values ($1, $2, $3)', [id[key], 'email', email]); };
  for (const k of ['matt', 'helper', 'shared', 'tv', 'stranger']) await user(k);
  for (const f of files.filter(f => f < '0004')) await db.exec(read(path.join(DIR, f)));
  for (let round = 1; round <= 2; round++) for (const f of files.filter(f => f >= '0004')) { try { await db.exec(read(path.join(DIR, f))); } catch (e) { failures.push('apply ' + f + ' (round ' + round + '): ' + e.message); } }
  const member = async (key, role, markets, off) => { await user(key); await q("insert into public.members (user_id, name, initials, role, markets, email, active) values ($1, $2, 'XX', $3, $4, $5, $6)", [id[key], key, role, markets, key + '@' + D, !off]); };
  await member('admin', 'admin', null); await member('mktg', 'marketing', null); await member('opsnj', 'ops', ['NJ']); await member('opsfl', 'ops', ['FL']);
  await member('agentnj', 'team', ['NJ']); await member('agentfl', 'team', ['FL']); await member('agentny', 'team', ['NYC']); await member('tj', 'site', ['NJ']); await member('off', 'team', ['NJ'], true);
  await q("update public.members set active = true where user_id = $1", [id.shared]);

  const as = async (who, sql, params) => {
    if (who === 'anon') await db.exec("set role anon; select set_config('request.jwt.claim.sub', '', false);");
    else { await db.query("select set_config('request.jwt.claim.sub', $1, false)", [id[who]]); await db.exec('set role authenticated'); }
    try { return (await db.query(sql, params)).rows; } catch (e) { return e.message; } finally { await db.exec("reset role; select set_config('request.jwt.claim.sub', '', false);"); }
  };
  const roles = (await q('select u.email, m.role, m.active from public.members m join auth.users u on u.id = m.user_id')).reduce((a, r) => (a[r.email.split('@')[0]] = r.role + (r.active ? '' : ' off'), a), {});
  check('the people are who the test thinks', [roles.matthew, roles.helper, roles.team, roles.agentnj, roles.tj, roles.off], ['owner', 'helper', 'shared', 'team', 'site', 'team off']);

  /* ---------- the rule is the pages' rule ---------- */
  const shownJs = ts => SEES.withoutLand(ts).map(t => t.gid).sort();
  const shownSql = async ts => { const r = await q('select public.seen_schedule($1::jsonb, public.land_steps($1::jsonb -> \'tasks\')) s', [JSON.stringify({ tasks: ts })]); return r[0].s.tasks.map(t => t.gid).sort(); };
  const cases = {
    'the usual sections': ['Construction', '1. Planning / Zoning / Design', ' 3) Post-Construction', 'Advisory', 'Asset Generation', 'ONGOING', '4 - Construction and Design', '2:Ongoing'].map((s, i) => T('a' + i, 'Work', s)),
    'sections that are not': ['Purchase', '1. Purchasing', 'Land', 'New Dev LLC', 'Construction loan', 'and', '12', '', null, ' ', 'Acquisition', 'Construcción'].map((s, i) => T('b' + i, 'Work', s)),
    'the company by name': ['Open LLC bank account', 'llc', 'HUD signed', 'Checks', 'Order checks', 'Bank Accounts', 'Checkset', 'Chudley', 'LLC_2', 'Recheck', 'Checkswork', '(LLC)', 'Bank  account', null, ''].map((n, i) => T('c' + i, n)),
    'everything under one': [T('p', 'Set up LLC'), T('p1', 'Call the bank', null, 'p'), T('p2', 'Sign', null, 'p1'), T('o', 'Frame'), T('o1', 'Order', null, 'o')],
    'a part under another section than its parent': [T('p', 'Frame'), T('p1', 'Close', 'Purchase', 'p'), T('p2', 'Nails', 'Construction', 'p')],
    'a parent hidden with all its parts': [T('p', 'Paperwork'), T('p1', 'LLC', null, 'p'), T('p2', 'Checks', null, 'p'), T('q', 'Paperwork'), T('q1', 'LLC', null, 'q'), T('q2', 'Plans', null, 'q')],
    'and the one above it, in either order': [T('g', 'Top'), T('p', 'Paperwork', null, 'g'), T('p1', 'LLC', null, 'p'), T('y1', 'LLC', null, 'y'), T('y', 'Paperwork', null, 'z'), T('z', 'Top')],
    'a parent that is not there': [T('x', 'Work', 'Construction', 'gone'), T('x1', 'Work', null, 'x')],
    'a loop': [T('x', 'Work', null, 'y'), T('y', 'Work', null, 'x'), T('z', 'Work')],
    'one read twice, in the project and under a step': [T('p', 'Frame'), T('x', 'Work', 'Purchase'), T('x', 'Work', null, 'p'), T('y', 'Work', null, 'p'), T('y', 'Work', 'Advisory'), T('z', 'Work', null, 'x')],
    'nothing': []
  };
  for (const k of Object.keys(cases)) check('the same steps as the pages: ' + k, await shownSql(cases[k]), shownJs(cases[k]));
  let seed = 20270101; const rnd = n => (seed = (seed * 1103515245 + 12345) % 2147483648, Math.floor(seed / 65536) % n);
  const SEC = ['Construction', '2. Advisory', 'Purchase', 'Land', null, '', 'Ongoing', 'Planning / Zoning / Design'], NAM = ['Work', 'Plans', 'Open LLC', 'Checks', 'HUD', 'Order', 'Frame', 'Survey'];
  let differ = [], hidden = 0;
  for (let n = 0; n < 200; n++) {
    const ts = Array.from({ length: 2 + rnd(14) }, (_, i) => T('t' + i, NAM[rnd(3) ? [0, 1, 5, 6, 7][rnd(5)] : rnd(8)], SEC[rnd(3) ? [0, 1, 6, 7][rnd(4)] : rnd(8)], null));
    ts.forEach((t, i) => { if (rnd(2)) { const p = rnd(ts.length + 1); if (p !== i) { t.parentGid = 't' + p; if (rnd(4)) t.section = null; } } });
    if (!rnd(3)) ts.push(Object.assign({}, ts[rnd(ts.length)], { section: SEC[rnd(8)], parentGid: rnd(2) ? 't' + rnd(ts.length) : null }));   // read twice
    const a = await shownSql(ts), b = shownJs(ts); hidden += ts.length - b.length; if (JSON.stringify(a) !== JSON.stringify(b)) differ.push({ n, a, b, ts: ts.map(t => [t.gid, t.name, t.section, t.parentGid]) });
  }
  check('the same steps on 200 made-up schedules', differ.slice(0, 1), []); check('...and they do hide some', hidden > 200, true);
  const odd = async p => (await q('select public.seen_schedule($1::jsonb, public.land_steps($1::jsonb -> \'tasks\')) s', [p === undefined ? null : JSON.stringify(p)]))[0].s;
  check('a schedule that is missing, or isn\'t a list, comes back as it is', [await odd(undefined), await odd({ tasks: null }), await odd({ tasks: 'x' }), await odd({ a: 1 })], [null, { tasks: null }, { tasks: 'x' }, { a: 1 }]);
  check('a null among the steps is no step', (await odd({ tasks: [null, T('a', 'Work')] })).tasks.map(t => t.gid), ['a']);

  /* ---------- a development with everything on it ---------- */
  const tasks = [T('L1', 'Close on Property', 'Purchase'), T('L2', 'Open LLC bank account', 'Purchase'), T('L3', 'Survey the lot', 'Purchase'), T('C1', 'Frame the house'), T('C2', 'Order windows', null, 'C1'), T('C3', 'New Dev LLC filing'), T('C4', 'Send forms', null, 'C3'), T('A1', 'Renders', 'Asset Generation'),
    T('D1', 'Pay deposit'), T('H1', 'Send the HUD, take the meter out'), T('S1', 'Site visit', 'Land')];
  const DEV = {
    milestones: { landClosed: { done: true, on: '2026-03-17', source: 'Asana', note: 'Asana: Close on Property', asanaGid: 'L1', evidence: 'L1' }, permits: { done: true, on: '2026-05-01', note: 'Asana: Permits', asanaGid: 'C1' }, renders: { done: true, on: '2026-06-01', source: 'Asana', note: 'Asana: 12 Sample, Survey the lot', asanaGid: 'L3', evidence: 'L3' }, finishes: { on: '2027-06-01', note: 'From Site visit' }, agreement: { done: true, on: '2026-01-02', note: 'Filed by the LLC' } },
    milestone_hints: [{ key: 'landClosed', date: '2026-03-17', rule: 'Close on Property' }], asana_map: { landClosed: ['L1'], permits: ['C1'] },
    next_milestone: { key: 'renders', name: 'Renders', dueOn: '2027-03-01', family: 'NJ', early: [{ key: null, name: 'Frame the house', gid: 'L1', dueOn: '2027-01-05' }, { key: null, name: 'Survey the lot' }, { key: 'landClosed', name: 'Close' }, { key: null, name: 'Order windows' }], slips: { L3: { count: 1, days: 4 }, C2: { count: 2, days: 9 } } },
    match: { list: [{ code: 'M31', text: "'Survey the lot' was due" }, { code: 'M47', text: 'Its project was deleted', values: { lost: 'deleted', name: 'x' } }] },
    schedule: { readAt: '2027-01-01', tasks }, scan: { scannedAt: '2027-01-01', folderUrl: 'https://drive.google.com/x', groups: [{ name: '6 - Documents', count: 4, pieces: { brochure: [{ name: 'B.png' }] } }, { name: 'Empty' }], found: { x: 1 } },
    facts: { kind: 'sfh', town: 'Madeup' }, overview: { steps: { done: 1, total: 9 }, open: [{ label: 'Survey the lot', on: '2027-01-10', section: 'Purchase', land: true }, { label: 'Close on Property', on: '2027-01-11' }, { label: 'Order windows', on: '2027-01-12' }, { label: 'Site visit', on: '2027-01-13', section: 'Land' }], lastDone: '2026-12-01', asanaOpen: { landClosed: '2027-01-11', tco: '2027-09-01' }, units: { total: 1 } }
  };
  const cols = Object.keys(DEV), dev = async (slug, market) => (await q('insert into public.dev_projects (slug, label, market, ssdg_folder, ' + cols.join(', ') + ") values ($1, $1, $2, 'A folder', " + cols.map((_, i) => '$' + (i + 3) + '::jsonb').join(', ') + ') returning id', [slug, market].concat(cols.map(c => JSON.stringify(DEV[c])))))[0].id;
  const nj = await dev('12-sample-ln', 'NJ'), fl = await dev('sample-court', 'FL');
  const prop = async (slug, market, stage, extra) => (await q('insert into public.properties (slug, label, market, stage, core) values ($1, $1, $2, $3, $4) returning id', [slug, market, stage, JSON.stringify(extra || {})]))[0].id;
  const house = await prop('12-sample-ln-house', 'NJ', 'Prep'), gone = await prop('9-gone-st', 'NJ', 'Sold'), live = await prop('5-live-st', 'NJ', 'Live');
  await q('update public.dev_projects set house_listing_id = $1 where id = $2', [house, nj]); await q("update public.properties set stage = 'Sold' where id = $1", [house]);

  const NARROW = ['agentnj', 'agentfl', 'agentny', 'shared'], WIDE = ['matt', 'helper', 'admin', 'mktg', 'opsnj', 'opsfl'], NONE = ['tj', 'tv', 'stranger', 'off'];
  const same = async (who, sql, p) => { const r = await as(who, sql, p); return Array.isArray(r) ? r.length : r; };
  const counts = {}; for (const w of WIDE.concat(NARROW, NONE)) counts[w] = [await same(w, 'select id from public.dev_projects'), await same(w, 'select id from public.dev_projects_seen')];
  const want = {}; WIDE.forEach(w => { want[w] = [2, 2]; }); NARROW.forEach(w => { want[w] = [0, 2]; }); NONE.forEach(w => { want[w] = [0, 0]; });
  check('who gets a development from the table, and from the cleaned copy', counts, want);
  check('nobody signed in gets neither', [/permission denied/.test(await as('anon', 'select id from public.dev_projects_seen')), (r => (Array.isArray(r) ? r.length : 0))(await as('anon', 'select id from public.dev_projects'))], [true, 0]);

  const whole = (await q('select to_jsonb(d) r from public.dev_projects d where id = $1', [nj]))[0].r, wide = {};
  for (const w of WIDE) wide[w] = JSON.stringify(sorted((await as(w, 'select to_jsonb(d) r from public.dev_projects_seen d where id = $1', [nj]))[0].r)) === JSON.stringify(sorted(whole));
  check('everyone else reads the row exactly as it is', wide, WIDE.reduce((a, w) => (a[w] = true, a), {}));
  const clean = Object.assign({}, whole, {
    milestones: { landClosed: { done: true }, permits: DEV.milestones.permits, renders: { done: true, on: '2026-06-01', source: 'Asana' }, finishes: { on: '2027-06-01' }, agreement: { done: true, on: '2026-01-02' } }, milestone_hints: [], asana_map: { permits: ['C1'] },
    next_milestone: Object.assign({}, DEV.next_milestone, { early: [{ key: null, name: 'Order windows' }], slips: { C2: { count: 2, days: 9 } } }),
    match: { list: [{ code: 'M47', values: { lost: 'deleted' } }] }, schedule: { readAt: '2027-01-01', hid: true, tasks: tasks.filter(t => ['C1', 'C2', 'A1', 'D1'].includes(t.gid)) },
    scan: { scannedAt: '2027-01-01', folderUrl: 'https://drive.google.com/x', groups: [{ pieces: { brochure: [{ name: 'B.png' }] } }, { pieces: {} }] }, ssdg_folder: null,
    overview: { open: [{ label: 'Order windows', on: '2027-01-12' }], lastDone: '2026-12-01', asanaOpen: { tco: '2027-09-01' }, units: { total: 1 } }
  });
  for (const w of NARROW) check(w + ' reads it cleaned', sorted((await as(w, 'select to_jsonb(d) r from public.dev_projects_seen d where id = $1', [nj]))[0].r), sorted(clean));
  check('no word of a hidden step is left in it', JSON.stringify(clean).match(/survey|close on|llc|bank|site visit|send forms|2026-03-17/i), null);
  const next = async (n, ts) => { await q('update public.dev_projects set next_milestone = $1, schedule = $2 where id = $3', [JSON.stringify(n), JSON.stringify({ tasks: ts || tasks }), fl]); return (await as('agentfl', 'select next_milestone n from public.dev_projects_seen where id = $1', [fl]))[0].n; };
  check('what comes next is never a hidden step', [await next({ key: 'landClosed', name: 'x' }), await next({ key: null, name: 'Survey the lot' }), await next({ key: null, name: 'Get the HUD' }), (await next({ key: null, name: 'Renders' }) || {}).name], [null, null, null, 'Renders']);
  check('a shown step that shares its name with a hidden one stays', (await next({ key: null, name: 'Survey' }, [T('a', 'Survey', 'Purchase'), T('b', 'Survey')]) || {}).name, 'Survey');
  check('...but not when the day is the hidden one\'s', await next({ key: null, name: 'Survey', dueOn: '2027-01-09' }, [T('a', 'Survey', 'Purchase', null, { dueOn: '2027-01-09' }), T('b', 'Survey')]), null);
  check('an open land purchase isn\'t there at all', await (async () => { await q("update public.dev_projects set milestones = '{\"landClosed\": {\"on\": \"2027-02-01\"}, \"permits\": {\"on\": \"2027-03-01\"}}' where id = $1", [fl]); return (await as('agentfl', 'select milestones m from public.dev_projects_seen where id = $1', [fl]))[0].m; })(), { permits: { on: '2027-03-01' } });
  for (const s of ['1. Purchasing', 'Land', 'New Dev LLC', '', null]) { await q('update public.dev_projects set schedule = $1 where id = $2', [JSON.stringify({ tasks: [T('r1', 'Close the sale', s), T('r2', 'Frame')] }), fl]);
    check('a renamed section brings nothing back: ' + s, (await as('agentfl', 'select schedule s from public.dev_projects_seen where id = $1', [fl]))[0].s.tasks.map(t => t.gid), ['r2']); }
  check('a filter typed by hand works on the cleaned row', [await same('agentnj', "select id from public.dev_projects_seen where schedule::text ilike '%LLC%'"), await same('agentnj', "select id from public.dev_projects_seen where ssdg_folder is not null"), await same('matt', "select id from public.dev_projects_seen where schedule::text ilike '%LLC%'")], [0, 0, 1]);
  const colsOf = async t => (await q("select string_agg(column_name || ':' || data_type, ',' order by ordinal_position) c from information_schema.columns where table_schema = 'public' and table_name = $1", [t]))[0].c;
  check('the cleaned copy has every column of the table, in order', await colsOf('dev_projects_seen'), await colsOf('dev_projects'));
  await q("update public.members set role = 'ops' where user_id = $1", [id.agentnj]); check('made an ops manager, they read the table at the next ask', await same('agentnj', 'select id from public.dev_projects'), 2); await q("update public.members set role = 'team' where user_id = $1", [id.agentnj]);

  /* ---------- nobody writes through it ---------- */
  const wr = {}; for (const w of WIDE.concat(NARROW, NONE, 'anon')) { const r = []; for (const s of ["insert into public.dev_projects_seen (slug, label, market) values ('x', 'x', 'NJ')", "update public.dev_projects_seen set label = 'x'", 'delete from public.dev_projects_seen']) r.push(typeof (await as(w, s)) === 'string'); wr[w] = r.join(); }
  check('nobody writes through the cleaned copy', wr, WIDE.concat(NARROW, NONE, 'anon').reduce((a, w) => (a[w] = 'true,true,true', a), {}));
  check('...nor has anybody the right to', (await q("select string_agg(grantee || ' ' || privilege_type, ', ' order by grantee, privilege_type) g from information_schema.role_table_grants where table_name = 'dev_projects_seen' and grantee in ('anon', 'authenticated', 'PUBLIC')"))[0].g, 'authenticated SELECT');
  check('...and the developments are there', (await q('select count(*)::int n from public.dev_projects'))[0].n, 2);

  /* ---------- a listing, and the photo files ---------- */
  const line0 = async () => { await q('delete from public.changes'); await q("insert into public.changes (dev_project_id, note, source) values ($1, 'Framing is done', 'Matt')", [nj]); };
  await q("insert into storage.objects (bucket_id, name) values ('property-photos', $1), ('property-photos', $2), ('property-photos', $3)", [nj + '/a.jpg', house + '/a.jpg', gone + '/a.jpg']);
  const reach = {}; for (const w of NARROW.concat('opsnj')) reach[w] = [(await as(w, 'select slug from public.properties order by slug')).map(r => r.slug).join(), await same(w, 'select id from storage.objects')];
  check('an agent still opens a development\'s house, and sees its photos', reach, { agentnj: ['12-sample-ln-house,5-live-st', 2], agentfl: ['12-sample-ln-house', 2], agentny: ['12-sample-ln-house', 2], shared: ['12-sample-ln-house,5-live-st,9-gone-st', 3], opsnj: ['12-sample-ln-house,5-live-st,9-gone-st', 3] });
  check('the keys are for members only', [await same('tj', 'select * from public.dev_keys()'), await same('off', 'select * from public.dev_keys()'), /permission denied/.test(await as('anon', 'select * from public.dev_keys()'))], [0, 0, true]);
  await line0(); check('the history\'s list is for members only too', [await same('tj', 'select * from public.dev_lines_seen()'), await same('off', 'select * from public.dev_lines_seen()'), await same('agentnj', 'select * from public.dev_lines_seen()'), /permission denied/.test(await as('anon', 'select * from public.dev_lines_seen()'))], [0, 0, 1, true]);

  /* ---------- a note ---------- */
  const note = (w, n) => as(w, "select public.save_job('dev_projects', $1, 1, '{}'::jsonb, $2::jsonb) r", [nj, JSON.stringify([{ note: n }])]);
  for (const w of ['agentnj', 'agentny']) { const r = await note(w, 'Called the LLC, from ' + w); check('a note on a development saves: ' + w, Array.isArray(r) ? [r[0].r.slug, r[0].r.ssdg_folder, r[0].r.schedule.hid] : r, ['12-sample-ln', null, true]); }
  check('the shared sign-in writes no note, as before', /row-level security/.test(await note('shared', 'x')), true);
  const ops = await note('opsnj', 'The HUD is in'); check('an ops manager\'s comes back whole', Array.isArray(ops) && ops[0].r.ssdg_folder, 'A folder');
  check('a development that isn\'t there is still a conflict', await as('agentnj', "select public.save_job('dev_projects', gen_random_uuid(), 1, '{}'::jsonb, '[{\"note\":\"x\"}]'::jsonb) r"), 'conflict');
  check('and an agent still changes none of its fields', await as('agentnj', "select public.save_job('dev_projects', $1, 1, '{\"facts\":{}}'::jsonb, '[]'::jsonb) r", [nj]), 'not allowed');

  /* ---------- a step that was deleted in Asana since ---------- */
  {
    const G = '1200000000000001', S = '1200000000000002', was = (await q('select milestones, schedule from public.dev_projects where id = $1', [nj]))[0];
    const tell = async ts => {
      await q('update public.dev_projects set milestones = $1, schedule = $2 where id = $3', [JSON.stringify({ agreement: { done: true, on: '2026-01-02', note: 'Asana: Quiet title', asanaGid: G }, permits: { done: true, on: '2026-02-02', note: 'Asana: Frame', asanaGid: S } }), JSON.stringify({ tasks: ts }), nj]);
      const m = (await as('agentnj', 'select milestones m from public.dev_projects_seen where id = $1', [nj]))[0].m;
      return [m.agreement.note || null, m.agreement.on, m.permits.note || null, (await as('agentnj', 'select note from public.changes order by note')).map(r => r.note)];
    };
    await q('delete from public.changes');
    for (const [id, name] of [[G, 'Quiet title'], [S, 'Frame']]) await q("insert into public.changes (dev_project_id, field, new_value, note, source) values ($1, 'milestones', $2, $3, 'Asana')", [nj, JSON.stringify({ note: 'Asana: ' + name, asanaGid: id }), 'Agreement: Filled from Asana: ' + name]);
    const land = T(G, 'Quiet title', 'Purchase'), work = T(S, 'Frame');
    const keeps = [null, '2026-01-02', 'Asana: Frame', ['Agreement: Filled from Asana: Frame']];
    check('a land step\'s name stays hidden, in the milestone and the history, after the step is deleted in Asana', [await tell([land, work]), await tell([work])], [keeps, keeps]);
    // one our copy of Asana has as a marketing task, a post or a listing was never a step: what it filled shows, name and all. As a step that is gone, it doesn't
    const asKind = {}; for (const k of ['loose', 'post', 'listing', 'dev']) { await q("insert into public.asana_tasks (gid, project_gid, kind, name) values ($1, 'p', $2, 'Quiet title')", [G, k]); asKind[k] = await tell([work]); await q('delete from public.asana_tasks where gid = $1', [G]); }
    const told = ['Asana: Quiet title', '2026-01-02', 'Asana: Frame', ['Agreement: Filled from Asana: Frame', 'Agreement: Filled from Asana: Quiet title']];
    check('a milestone filled from a task that was never a step of the schedule is read by an agent', asKind, { loose: told, post: told, listing: told, dev: keeps });
    await q('delete from public.changes'); await q("insert into public.changes (dev_project_id, field, old_value, new_value, note, source) values ($1, 'milestones', $2, $3, 'Website live: Filled from Asana: Frame', 'Asana')", [nj, JSON.stringify({ note: 'Asana: Site', asanaGid: G }), JSON.stringify({ note: 'Asana: Frame', asanaGid: S })]);
    await q("insert into public.asana_tasks (gid, project_gid, kind, name) values ($1, 'p', 'loose', 'Site')", [G]);
    // a land step moved out of its project is stored as a loose task too: its words still name the project
    { const moved = JSON.stringify({ done: true, on: '2026-01-02', note: 'Asana: 🚧 12 Sample, Quiet title', asanaGid: G }), bare = JSON.stringify({ done: true, on: '2026-01-02', note: 'Quiet title', asanaGid: G });
      const keep = await q('select id from public.changes'), seen = [];
      for (const m of [moved, bare]) {
        await q("insert into public.changes (dev_project_id, field, new_value, note, source) values ($1, 'milestones', $2, 'Agreement: Filled from Asana: Quiet title', 'Asana')", [nj, m]);
        await q("insert into public.changes (dev_project_id, field, old_value, note, source) values ($1, 'milestones', $2, 'Agreement: No longer ticked in Asana', 'Asana')", [nj, m]);
        await q('update public.dev_projects set milestones = $1, schedule = $2 where id = $3', [JSON.stringify({ agreement: JSON.parse(m) }), JSON.stringify({ tasks: [work] }), nj]);
        const a = (await as('agentnj', 'select milestones m from public.dev_projects_seen where id = $1', [nj]))[0].m.agreement;
        seen.push([a.note || null, a.asanaGid || null, a.on, (await as('agentnj', 'select note from public.changes')).filter(r => /^Agreement/.test(r.note)).length]);
        await q('delete from public.changes where not (id = any ($1))', [keep.map(r => r.id)]);
      }
      check('a land step moved out of its project is still not named to an agent', seen, [[null, null, '2026-01-02', 0], [null, null, '2026-01-02', 0]]); }
    check('so is one that took over from such a task', (await tell([work]))[3], ['Website live: Filled from Asana: Frame']);
    await q('delete from public.asana_tasks where gid = $1', [G]);
    await q('delete from public.changes'); await q('update public.dev_projects set milestones = $1, schedule = $2 where id = $3', [JSON.stringify(was.milestones), JSON.stringify(was.schedule), nj]);
  }

  /* ---------- the history ---------- */
  await q('delete from public.changes');
  const line = (o, f, a, b, n, who) => q('insert into public.changes (' + o[0] + ', field, old_value, new_value, note, source, user_id) values ($1, $2, $3, $4, $5, $6, $7)', [o[1], f, a && JSON.stringify(a), b && JSON.stringify(b), n, 'Asana', who || null]);
  const dv = ['dev_project_id', nj], ls = ['property_id', live];
  await line(dv, 'milestones', null, DEV.milestones.landClosed, "Land closed: Asana: the land purchase's closing date"); await line(dv, 'milestones', null, { done: true, on: '2026-03-17' }, null);
  await line(dv, 'milestones', null, { done: true, on: '2026-05-01' }, 'Permits / zoning: Filled from Asana'); await line(dv, 'match', null, null, "Mismatch found: 'Survey the lot' was due"); await line(dv, 'milestone_hints', null, [1], 'x');
  await q('update public.dev_projects set schedule = $1 where id = $2', [JSON.stringify({ tasks }), nj]);
  await line(dv, 'milestones', null, { done: true, on: '2026-06-01', note: 'Asana: 12 Sample, Survey the lot', asanaGid: 'L3' }, 'Renders: Filled from Asana: 12 Sample, Survey the lot'); await line(dv, 'milestones', { done: true, asanaGid: 'L3' }, null, 'Renders: No longer ticked'); await line(dv, null, null, null, 'Site visit went well', id.matt);
  await line(dv, null, null, null, 'Ask about the LLC', id.matt); await line(dv, null, null, null, 'My own note on the LLC', id.agentnj); await line(dv, null, null, null, 'Framing is done', id.matt); await line(dv, 'facts', null, { town: 'Madeup' }, 'Town');
  await line(ls, null, null, null, 'The buyer has an LLC', id.matt); await line(ls, 'match', null, null, 'A listing\'s own line');
  const log = async w => (await as(w, 'select note from public.changes order by note nulls last')).map(r => r.note);
  const few = ['A listing\'s own line', 'Framing is done', 'Permits / zoning: Filled from Asana', 'The buyer has an LLC', 'Town'];
  check('an agent reads their own note, and no line of a hidden step', [await log('agentnj'), await log('shared')], [few.concat('My own note on the LLC').sort(), few]);
  check('an agent elsewhere, the development\'s lines only', await log('agentfl'), ['Framing is done', 'Permits / zoning: Filled from Asana', 'Town']);
  const all = {}; for (const w of WIDE) all[w] = (await log(w)).length; check('everyone else reads every line', all, WIDE.reduce((a, w) => (a[w] = 14, a), {}));

  /* ---------- the copies of Asana ---------- */
  await q("insert into public.asana_tasks (gid, project_gid, kind, name, section, dev_project_id) values ('L2', 'p', 'dev', 'Open LLC bank account', 'Purchase', $1), ('P1', 'p', 'post', 'A post', null, $1), ('G1', 'p', 'listing', 'A listing', null, null), ('X1', 'p', 'loose', 'Set up LLC', null, null)", [nj]);
  await q(`update public.asana_tasks set fields = '{"Deal Side": "List Side"}' where gid = 'G1'`);
  const at = {}; for (const w of ['agentnj', 'shared', 'mktg', 'opsnj', 'admin']) at[w] = (await as(w, 'select gid from public.asana_tasks order by gid')).map(r => r.gid).join();
  check('the copies of Asana\'s tasks: no development step for the two, the rest as before', at, { agentnj: 'P1', shared: 'G1,P1', mktg: 'G1,L2,P1,X1', opsnj: 'G1,L2,P1,X1', admin: 'G1,L2,P1,X1' });
  await q("insert into public.asana_writes (dev_project_id, task_gid, field, asana_field, value, asked_by, status) values ($1, 'L2', 'step', 'Open LLC bank account', '{}', 'x', 'done')", [nj]);
  await q("insert into public.asana_writes (property_id, task_gid, field, asana_field, value, asked_by, status) values ($1, 'Z9', 'step', 'Get the HUD', '{}', 'x', 'done')", [live]);
  const aw = {}; for (const w of ['agentnj', 'agentfl', 'shared', 'mktg', 'opsnj', 'matt', 'helper']) aw[w] = (await as(w, 'select task_gid g from public.asana_writes order by 1')).map(r => r.g).join();
  check('a listing\'s ticked step is read by whoever opens the listing; a development\'s is not the two\'s', aw, { agentnj: 'Z9', agentfl: '', shared: 'Z9', mktg: 'L2,Z9', opsnj: 'L2,Z9', matt: 'L2,Z9', helper: 'L2,Z9' });

  /* ---------- 0106: Errors lines, our own purchases, the South Street folders ---------- */
  await q("insert into public.match_claims (owner_table, owner_id, key, fixed_at, fixed_values) values ('dev_projects', $1, 'M1:land', now(), '{\"landClosed\": \"2026-01-02\"}'), ('properties', $2, 'M7:elliman', null, null)", [nj, live]);
  const mc = {}; for (const w of ['agentnj', 'agentfl', 'shared', 'mktg', 'opsnj', 'admin', 'matt', 'helper']) mc[w] = (await as(w, 'select count(*)::int n from public.match_claims'))[0].n;
  check('who claimed or fixed an Errors line is the office\'s: none for an agent or the shared sign-in', mc, { agentnj: 0, agentfl: 0, shared: 0, mktg: 2, opsnj: 2, admin: 2, matt: 2, helper: 2 });
  check('marketing still claims one', await as('mktg', "update public.match_claims set claimed_at = now() where key = 'M7:elliman' returning claimed_name is not null n"), [{ n: true }]);
  const bought = (await q("insert into public.properties (slug, label, market, side, stage) values ('77-bought-ln', '77 Bought Ln', 'NJ', 'buy', 'Prep') returning id"))[0].id;
  // one row in every table that hangs on a listing, on a home we bought and on one we list: [table, what to put in, the listing's id as $1]
  const HANG = [['changes', "(property_id, field, new_value, source) values ($1, 'price', '7', 'folder')"], ['de_listings', "(property_id, de_listing_id, feed, kind, raw) values ($1, 'own-' || left($1::text, 8), 'featured', 'sale', '{}')"],
    ['asana_tasks', "(property_id, gid, project_gid, kind, name) values ($1, 'own-' || left($1::text, 8), 'p', 'post', 'A post')"], ['asana_writes', "(property_id, task_gid, field, asana_field, value) values ($1, 'own', 'zip', 'x', '1')"],
    ['calendar_events', "(property_id, event_key, title, starts_at, kind, market, changed_at) values ($1, 'own-' || left($1::text, 8), 'A showing', now(), 'listing_showing', 'NJ', now())"], ['documents', "(property_id, tool, state, version) values ($1, 'brochure', '{}', 1)"],
    ['floorplans', "(property_id, version, layout) values ($1, 9, 'current')"], ['photos', "(property_id, hash, path) values ($1, 'own', 'own')"], ['piece_requests', "(property_id, tool) values ($1, 'brochure')"], ['streeteasy', "(property_id, url) values ($1, 'https://streeteasy.com/x')"],
    ['showing_feedback', "(property_id, event_key, text, by_initials, by_user) values ($1, 'own-' || left($1::text, 8), 'fine', 'MB', '" + id.matt + "')"], ['typed_showings', "(property_id, id, event_key, shown_on, by_initials, by_user) values ($1, $1, 'typed:' || $1::text, current_date, 'MB', '" + id.matt + "')"],
    ['folder_requests', "(property_id, market, type, address) values ($1, 'NJ', 'resale', left($1::text, 8) || ' Made Up Ln')"]];
  for (const [t, v] of HANG) { await q(`alter table public.${t} disable trigger user`); for (const p of [bought, live]) await q(`insert into public.${t} ${v.split('$1').join("'" + p + "'::uuid")} on conflict do nothing`); await q(`alter table public.${t} enable trigger user`); }
  for (const p of [bought, live]) await q("insert into storage.objects (bucket_id, name) values ('property-photos', $1)", [p + '/own.jpg']);
  // the tables a person reads a row of this listing in, by name
  const reads = async (w, p) => { const out = []; for (const [t] of HANG) { const r = await as(w, `select count(*)::int n from public.${t} where property_id = '${p}'`); if (r[0].n > 0) out.push(t); } const f = await as(w, `select count(*)::int n from storage.objects where name like '${p}/%'`); if (f[0].n > 0) out.push('files'); const h = await as(w, `select count(*)::int n from public.properties where id = '${p}'`); if (h[0].n > 0) out.push('properties'); return out; };
  const ALL = HANG.map(x => x[0]).concat('files', 'properties');
  check('a home we bought, and everything that hangs on it: none for an agent or the shared sign-in, all of it for the office', { agentnj: await reads('agentnj', bought), shared: await reads('shared', bought), matt: await reads('matt', bought), opsnj: await reads('opsnj', bought) }, { agentnj: [], shared: [], matt: ALL, opsnj: ALL });
  check('a home we list reads as before for all of them', { agentnj: await reads('agentnj', live), shared: await reads('shared', live), matt: await reads('matt', live) }, { agentnj: ALL, shared: ALL, matt: ALL });
  await q("insert into public.folder_requests (listing_id, market, type, address) values ($1, 'NJ', 'resale', '3 Started Ln'), ($2, 'NJ', 'resale', '5 Started Ln')", [bought, live]);
  const started = async w => (await as(w, "select address a from public.folder_requests where address like '% Started Ln' order by 1")).map(r => r.a[0]).join('');
  check('a request that started a listing follows that listing', [await started('agentnj'), await started('shared'), await started('opsnj')], ['5', '5', '35']); await q("delete from public.folder_requests where address like '% Started Ln'");
  // two listings made one: the file stays in the folder named by the old id
  await q("insert into storage.objects (bucket_id, name) values ('property-photos', 'an-old-id/own.jpg'), ('property-photos', 'an-old-id-2/own.jpg'), ('property-photos', 'nobody/own.jpg')");
  await q("insert into public.photos (property_id, hash, path) values ($1, 'old', 'an-old-id/own.jpg'), ($2, 'old', 'an-old-id-2/own.jpg')", [live, bought]);
  const oldOnes = async w => (await as(w, "select name from storage.objects where name ~ '^(an-old|nobody)' ")).map(r => r.name.split('/')[0]).sort();
  check('a photo kept under an older id is seen by whoever sees its listing', { agentnj: await oldOnes('agentnj'), agentfl: await oldOnes('agentfl'), shared: await oldOnes('shared'), mktg: await oldOnes('mktg') }, { agentnj: ['an-old-id'], agentfl: [], shared: ['an-old-id'], mktg: ['an-old-id', 'an-old-id-2', 'nobody'] });
  const SS = 'South Street Development Docs/1. Projects/5 Live St', OURS = 'GVC - New Jersey/5 Live St';
  for (const [a, b] of [[null, SS], [SS, OURS], [OURS, OURS + 'reet']]) await q("insert into public.changes (property_id, field, old_value, new_value, source) values ($1, 'drive_folder', $2, $3, 'folder')", [live, a && JSON.stringify(a), JSON.stringify(b)]);
  const fold = {}; for (const w of ['agentnj', 'shared', 'mktg', 'opsnj']) fold[w] = (await as(w, `select count(*)::int n from public.changes where field = 'drive_folder' and property_id = '${live}'`))[0].n;
  check('a listing\'s folder lines: none that names a South Street folder for an agent or the shared sign-in', fold, { agentnj: 1, shared: 1, mktg: 3, opsnj: 3 });
  const LAST = files.find(f => /_last_land_lines\.sql$/.test(f)), rules = async () => JSON.stringify(await q("select tablename t, policyname p, qual from pg_policies where schemaname in ('public', 'storage') order by 1, 2")), with103 = await rules();
  await db.exec(read(path.join(UNDO, LAST.slice(0, 4) + '_undo.sql'))); await db.exec(read(path.join(UNDO, LAST.slice(0, 4) + '_undo.sql')));
  check('its undo takes it all off: the claims, our purchase and the folder lines read as before', (await as('shared', "select (select count(*)::int from public.match_claims) a, (select count(*)::int from public.changes where field = 'drive_folder') b, (select count(*)::int from pg_policies where policyname like 'the shared sign-in follows%') c"))[0], { a: 2, b: 3, c: 0 });
  check('...and the shared sign-in reads the purchase again, every table', [await reads('shared', bought), await reads('agentnj', bought)], [ALL, ['folder_requests']]);
  await db.exec(read(path.join(DIR, LAST))); await db.exec(read(path.join(DIR, LAST))); check('and it goes on again, twice', await rules() === with103, true);
  for (const [t] of HANG) for (const p of [bought, live]) await q(`delete from public.${t} where property_id = $1`, [p]); await q('delete from public.properties where id = $1', [bought]); await q("delete from storage.objects where name like '%/own.jpg'");

  /* ---------- TJ's page, and the office screen ---------- */
  const board = async w => { const r = await as(w, 'select public.site_board() r'); return typeof r === 'string' ? r : r[0].r.developments.filter(d => d.slug === '12-sample-ln').map(d => d.tasks.map(t => t.name).sort().join('|'))[0]; };
  check('TJ\'s page: no company step, nothing under one, no money, and the rest as it was (the step for the meter names the HUD and stays)', await board('tj'), 'Close on Property|Frame the house|Order windows|Renders|Send the HUD, take the meter out|Site visit|Survey the lot');
  check('the same for the others who may open it, and nobody else', [await board('matt') === await board('tj'), await board('agentnj'), await board('shared'), await board('mktg')], [true, 'Not allowed.', 'Not allowed.', 'Not allowed.']);
  for (const s of ['New Dev LLC', 'Entity', 'Construction']) { await q("update public.dev_projects set schedule = $1 where id = $2", [JSON.stringify({ tasks: [T('n1', 'Open LLC', s), T('n2', 'Call them', null, 'n1'), T('n3', 'Pay the bank', s), T('n4', 'Frame', 'Construction')] }), nj]); check('a renamed section brings none of it back there: ' + s, await board('tj'), 'Frame'); }
  await q('update public.dev_projects set schedule = $1, next_milestone = $2 where id = $3', [JSON.stringify({ tasks }), JSON.stringify({ key: 'landClosed', name: 'Close on Property', dueOn: '2027-03-01' }), nj]);
  const tv = []; for (const w of ['tv', 'matt']) { const r = await as(w, "select public.tv_board('NJ') r"), t = JSON.stringify(r); tv.push([Array.isArray(r), /12 sample|12-sample/i.test(t), /LLC|Survey|Close on|Frame the/.test(t)]); }
  check('the office screen shows the development and names no step', tv, [[true, true, false], [true, true, false]]);

  /* ---------- what ask_dev takes ---------- */
  await q("insert into public.sync_state (kind, checked_at, ok, detail) values ('dev-asks', now(), true, 'on:newline:NJ,line:NJ') on conflict (kind) do update set checked_at = now(), ok = true, detail = excluded.detail");
  const askNew = async v => { const r = await as('matt', "select public.ask_dev('newline', null, null, $1::jsonb, null) r", [JSON.stringify(Object.assign({ name: 'A line', state: 'NJ', section: 'Active' }, v))]); await q('delete from public.dev_asks'); return Array.isArray(r) ? 'ok' : r; };
  check('a town that isn\'t words, and one too long', [await askNew({ town: 'Madeup' }), await askNew({ town: null }), await askNew({ town: 10.2 }), await askNew({ town: { a: 1 } }), await askNew({ town: 'x'.repeat(3000) })], ['ok', 'ok', 'bad value', 'bad value', 'bad value']);
  check('what was seen is kept short', await as('matt', "select public.ask_dev('line', null, 'none', '{\"units\":2}'::jsonb, $1::jsonb) r", [JSON.stringify({ units: null, x: 'x'.repeat(10000) })]), 'bad value');

  /* ---------- 0102: a deleted project, one state without a list, and the same step under two phases ---------- */
  const PLACES = files.find(f => /_step_places\.sql$/.test(f)), AGAIN = async () => { for (const f of files.filter(f => f > FILE)) await db.exec(read(path.join(DIR, f))); };
  const lost = async () => (await as('tj', 'select public.site_board() r'))[0].r.developments.filter(d => d.slug === '12-sample-ln').map(d => d.gone)[0], wasMatch = (await q('select match from public.dev_projects where id = $1', [nj]))[0].match;
  const said = []; for (const m of [null, {}, { list: [] }, { list: [{ code: 'M47', values: { lost: 'shut' } }] }, { list: [{ code: 'M12' }, { code: 'M47', values: { lost: 'deleted' } }] }]) { await q('update public.dev_projects set match = $1 where id = $2', [m && JSON.stringify(m), nj]); said.push(await lost()); }
  check('TJ\'s page is told a development\'s Asana project was deleted, and only then', said, [false, false, false, false, true]);
  await q('update public.dev_projects set match = $1 where id = $2', [JSON.stringify(wasMatch), nj]);
  const opsWas = (await q('select market, markets from public.members where user_id = $1', [id.opsnj]))[0];
  await q('alter table public.members disable trigger user'); await q("update public.members set market = 'NJ', markets = null where user_id = $1", [id.opsnj]);
  check('an ops manager with one state and no list sees that state\'s builds', (await as('opsnj', 'select public.site_board() r'))[0].r.developments.map(d => d.market).filter((m, i, l) => l.indexOf(m) === i), ['NJ']);
  await q('update public.members set market = $1, markets = $2 where user_id = $3', [opsWas.market, opsWas.markets, id.opsnj]); await q('alter table public.members enable trigger user');
  const kept100 = (await q('select schedule, asana_project_gid g from public.dev_projects where id = $1', [nj]))[0];
  await q("update public.dev_projects set asana_project_gid = '77', schedule = $1 where id = $2", [JSON.stringify({ tasks: [T('a', 'Frame', 'Construction'), T('b', 'Plans', 'Design'), T('p', 'Roof', 'Construction'), T('p1', 'Order it', null, 'p'), T('r', 'Siding', 'Construction'), T('r1', 'Pick it', null, 'r')] }), nj]);
  await q("update public.sync_state set checked_at = now(), detail = 'on:step:NJ' where kind = 'dev-asks'");
  const step100 = async v => { const r = await as('matt', "select public.ask_dev('step', $1, null, $2::jsonb, null) r", [nj, JSON.stringify(Object.assign({ name: 'Inspection' }, v))]); return Array.isArray(r) ? 'ok' : r === 'busy' ? 'on its way' : r; };
  await q('delete from public.dev_asks');
  check('a step of the same name can go under each phase and each step, once', [await step100({ section: 'Construction' }), await step100({ section: 'Design' }), await step100({ parentGid: 'p' }), await step100({ parentGid: 'r' }), await step100({ section: 'Design', name: ' inspection ' }), await step100({ parentGid: 'p' })], ['ok', 'ok', 'ok', 'ok', 'on its way', 'on its way']);
  await q('delete from public.dev_asks'); await q('update public.dev_projects set schedule = $1, asana_project_gid = $2 where id = $3', [JSON.stringify(kept100.schedule), kept100.g, nj]);

  /* ---------- the way back ---------- */
  const state = async where => (await (where || db).query("select (select json_agg(json_build_object('n', p.oid::regprocedure::text, 'b', replace(p.prosrc, chr(13), ''), 'a', p.proacl::text, 'c', p.proconfig, 'd', p.prosecdef) order by p.oid::regprocedure::text) from pg_proc p where p.pronamespace = 'public'::regnamespace) f, (select json_agg(json_build_object('t', tablename, 'p', policyname, 'c', cmd, 'r', permissive, 'q', qual, 'w', with_check) order by tablename, policyname) from pg_policies) p, (select json_agg(viewname) from pg_views where schemaname = 'public') v")).rows[0];
  const now = await state(); await db.exec(read(path.join(UNDO, LAST.slice(0, 4) + '_undo.sql'))); await db.exec(BACK);   // the newest off first: its rule for the photo files asks dev_keys()
  await db.exec(SQL); await AGAIN();
  const alone = new PGlite(); await alone.exec(STUBS);   // the files before this one, then this one on and off: whatever comes later
  await alone.query("insert into auth.users (email, email_confirmed_at) values ('matthew@" + D + "', now()), ('helper@" + D + "', now()), ('team@" + D + "', now()), ('tv@" + D + "', now())");
  for (const f of files.filter(f => f < FILE)) await alone.exec(read(path.join(DIR, f)));
  const was = await state(alone); await alone.exec(SQL); await alone.exec(SQL); const on = await state(alone); await alone.exec(BACK); await alone.exec(BACK); const back = await state(alone);
  const diff = k => was[k].filter((x, i) => JSON.stringify(x) !== JSON.stringify((back[k] || [])[i])).map(x => x.n || x.t + ' ' + x.p).slice(0, 5);
  check('the undo, twice, puts every function and rule back word for word', [was.f.length === back.f.length, diff('f'), was.p.length === back.p.length, diff('p'), back.v, on.f.length > was.f.length], [true, [], true, [], was.v, true]);
  await db.exec(SQL); await db.exec(SQL); await AGAIN(); await AGAIN(); check('and it goes on again, twice, with the ones after it', JSON.stringify(await state()) === JSON.stringify(now), true);
  await alone.exec(SQL); const before = await state(alone), file = read(path.join(DIR, PLACES)), undo = read(path.join(UNDO, PLACES.slice(0, 4) + '_undo.sql'));
  await alone.exec(file); const with100 = await state(alone); await alone.exec(undo); await alone.exec(undo);
  check('0102 changes two functions, and its undo puts them back', [with100.f.filter((x, i) => JSON.stringify(x) !== JSON.stringify(before.f[i])).map(x => x.n.replace(/\(.*/, '')), JSON.stringify(await state(alone)) === JSON.stringify(before)], [['ask_dev', 'site_board'], true]);
  const every = async () => JSON.stringify((await alone.query("select schemaname s, tablename t, policyname p, cmd, permissive, roles::text, qual, with_check from pg_policies order by 1, 2, 3")).rows), was103 = await every();
  await alone.exec(read(path.join(DIR, LAST))); const on103 = await every(); await alone.exec(read(path.join(UNDO, LAST.slice(0, 4) + '_undo.sql')));
  check('the last rules come off and leave every rule word for word as it was, the photo files\' too', [on103 !== was103, await every() === was103], [true, true]);

  console.log(pass + ' passed, ' + failures.length + ' failed'); failures.forEach(x => console.log('FAIL ' + x)); process.exit(failures.length ? 1 : 0);
})().catch(e => { console.log('FAIL ' + e.stack); process.exit(1); });
