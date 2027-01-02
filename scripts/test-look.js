/* ============================================================
   The app's one look for work (helper/look.js, supabase/migrations/0064_one_look.sql and its undo) and the tables it keeps
   between reads (opts.keep in helper/supabase.js): nothing waiting is missed, and a kept table is always the table as it is.
   Nothing live is read or written.   node scripts/run-tests.js test-look.js
   ============================================================ */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
process.env.GVC_HELPER_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-look-'));
const { createLook } = require('../helper/look.js'), { createClient } = require('../helper/supabase.js');
const { createRunner, driveFollowJobs } = require('../helper/runner.js');
let pass = 0; const failures = [];
function check(name, got, want) { const g = JSON.stringify(got), w = JSON.stringify(want); if (g === w) pass++; else failures.push(name + '\n      expected ' + w + '\n      got      ' + g); }
const NONE = { pieces: false, folders: false, devs: false, writes: false, named: false };
const wait = ms => new Promise(r => setTimeout(r, ms));

/* a stand-in for the API: every write gives a row a new version, as Postgres does */
function api(tables) {
  let v = 100; const log = [], x = { log, during: null };
  const put = (t, row) => Object.assign(row, { xmin: String(++v) });
  Object.values(tables).forEach(rows => rows.forEach(r => put(null, r)));
  x.write = (t, key, patch) => { const r = tables[t].find(q => Object.values(q)[0] === key); put(t, Object.assign(r, patch)); };
  x.add = (t, row) => tables[t].push(put(t, row));
  x.drop = (t, key) => { tables[t] = tables[t].filter(q => Object.values(q)[0] !== key); };
  x.fetch = async (url, o) => {
    const u = new URL(url), ok = (status, body) => ({ ok: status < 400, status, headers: { get: () => null }, json: async () => { if (body === undefined) throw new Error('no body'); return body; } });
    if (u.pathname === '/auth/v1/token') return ok(200, { access_token: 't', refresh_token: 'r', expires_in: 3600 });
    const t = u.pathname.split('/').pop(), q = u.searchParams, cols = q.get('select');
    if (o.method === 'POST') return /return=minimal/.test(o.headers.prefer) ? ok(201) : ok(201, JSON.parse(o.body));
    let rows = tables[t].slice().sort((p, r) => (Object.values(p)[0] < Object.values(r)[0] ? -1 : 1));   // in key order, as every read asks
    for (const [k, val] of q) if (!['select', 'order', 'limit', 'offset'].includes(k)) {
      const many = /^in\.\((.*)\)$/.exec(val); rows = rows.filter(r => (many ? many[1].split(',').includes(String(r[k])) : 'eq.' + r[k] === val));
    }
    const off = +(q.get('offset') || 0);
    const out = rows.slice(off, off + +(q.get('limit') || 1000)).map(r => { if (/^\*/.test(cols)) { const c = Object.assign({}, r); if (!/,xmin$/.test(cols)) delete c.xmin; return c; } const c = {}; cols.split(',').forEach(k => { c[k] = r[k]; }); return c; });
    log.push([t, cols, out.length]);
    if (x.during) { const f = x.during; x.during = null; f(); }
    return ok(200, JSON.parse(JSON.stringify(out)));
  };
  return x;
}
const CFG = { supabaseUrl: 'https://example.supabase.co', publishableKey: 'pk', helperEmail: 'h@example.com', helperPassword: 'pw' };

(async () => {
  /* ---------- the look ---------- */
  {
    let answer = Object.assign({}, NONE), t = 1000; const seen = [], asked = [], said = [];
    const db = { rpc: async f => { asked.push(f); if (answer instanceof Error) throw answer; return answer; } };
    const l = createLook({ db, clock: () => t, log: m => said.push(m) });
    l.add(r => seen.push(r && Object.keys(r).filter(k => r[k]).join()));
    check('before the first look nothing is taken as said', l.none('writes'), false);
    await l.look(); check('nothing waits: one question for all of them, and each is told so', [asked, seen.splice(0), l.none('writes')], [['helper_look'], [''], true]);
    t += 60000; check('an old answer says nothing', l.none('writes'), false);
    answer = Object.assign({}, NONE, { writes: true }); await l.look(); check('an edit waits', [seen.splice(0), l.none('writes'), l.none('pieces')], [['writes'], false, true]);
    answer = null; await l.look(); check('no answer (not the app\'s account): each looks for itself', [seen.splice(0), l.none('pieces')], [[null], false]);
    answer = { pieces: false }; await l.look(); check('half an answer is none', seen.splice(0), [null]);
    answer = Object.assign(new Error('gone'), { status: 404 }); await l.look(); await l.look(); check('the function not there: each looks for itself, and it is logged once', [seen.splice(0), said.length], [[null, null], 1]);
    l.add(() => { throw new Error('one'); }); l.add(async () => { throw new Error('two'); }); l.add(() => seen.push('last'));
    await l.look(); await wait(0); check('a worker that fails stops nobody else', [seen, said.slice(1)], [[null, 'last'], ['a look failed: one', 'a look failed: two']]);
  }
  {
    let n = 0; const seen = [], l = createLook({ db: { rpc: () => { n++; return new Promise(() => {}); } }, wait: 20 }); l.add(r => seen.push(r));
    await l.look(); await l.look(); check('a question that never comes back: each looks for itself, and the next look asks again', [n, seen], [2, [null, null]]);
  }
  /* ---------- the workers ---------- */
  {
    const reads = {}, db = { select: async t => { reads[t] = (reads[t] || 0) + 1; return []; }, update: async () => [], upsert: async () => [], remove: async () => [] };
    const adds = [], look = { add: f => adds.push(f), none: () => true }, home = process.env.GVC_HELPER_HOME;
    const b = require('../helper/piece-build.js').createBuilder({ db, driveRoot: home, now: () => new Date() }), f = require('../helper/folder-make.js').createMaker({ db, driveRoot: home, now: () => new Date() });
    const D = require('../helper/dev-make.js'), d = D.createDevMaker({ db, driveRoot: home, switchFile: path.join(home, 'none.json'), countFile: path.join(home, 'n.json') });
    b.start(undefined, look); f.start(undefined, look); d.start(undefined, look); await wait(30);
    const go = async r => { Object.keys(reads).forEach(k => delete reads[k]); adds.forEach(fn => fn(r)); await wait(30); return Object.keys(reads).sort(); };
    await go(NONE);
    check('four workers, one look, and nothing waiting is no read at all', [adds.length, await go(NONE)], [4, []]);
    check('a piece (with the added files the same worker files), a folder, a development: only its own table', [await go(Object.assign({}, NONE, { pieces: true })), await go(Object.assign({}, NONE, { folders: true })), await go(Object.assign({}, NONE, { devs: true }))], [['file_marks', 'piece_requests'], ['folder_requests'], ['dev_requests']]);
    check('no answer: pieces and folders read their own at once, as before', (await go(null)).filter(t => t !== 'dev_requests'), ['file_marks', 'folder_requests', 'piece_requests']);
    b.stop(); f.stop(); d.stop();
  }
  {
    let polls = 0; const adds = [], r = createRunner({ jobs: { asanaWrite: async () => ({}) }, pollWaiting: async () => { polls++; return false; }, look: { add: f => adds.push(f) }, last: {} });
    r.start(); r.stop(); await wait(10); await adds[0](NONE); const idle = polls; await adds[0](Object.assign({}, NONE, { writes: true })); await adds[0](null);
    check('edits to Asana: asked about only when one waits, or when the look has no answer', [idle, polls], [0, 2]);
  }
  {
    let runs = 0, named = false, out = {}; const job = driveFollowJobs({ driveFollowsNames: true }, {}, { none: k => k === 'named' && !named }, async () => { runs++; return out; }).driveFollow;
    await job(); await job(); await job(); const quiet = runs; named = true; await job(); await job(); const busy = runs; named = false; out = { aborted: 'x' }; named = true; await job(); named = false; await job();
    check('Drive follows a rename: one read while there is none, one a run while there is, and always after a run that failed', [quiet, busy, runs], [1, 3, 5]);
    check('without a look it reads every time', await (async () => { let n = 0; const j = driveFollowJobs({ driveFollowsNames: true }, {}, null, async () => { n++; }).driveFollow; await j(); await j(); return n; })(), 2);
  }

  /* ---------- a kept table ---------- */
  {
    const T = { properties: [], asana_tasks: [] }; for (let i = 0; i < 1203; i++) T.properties.push({ id: 'p' + String(i).padStart(4, '0'), n: i, facts: { a: [i] } });
    const a = api(T), c = createClient(CFG, { fetch: a.fetch }), K = { keep: true }, plain = () => T.properties.map(r => { const x = Object.assign({}, r); delete x.xmin; return x; }).sort((x, y) => (x.id < y.id ? -1 : 1));
    const read = async () => { a.log.length = 0; const r = await c.select('properties', null, null, K); return JSON.stringify(r) === JSON.stringify(plain()); };
    check('the first read is the whole table, and no version shows', [await read(), a.log.map(x => x[2])], [true, [1000, 203]]);
    check('nothing changed: versions only', [await read(), a.log.map(x => x.slice(1))], [true, [['id,xmin', 1000], ['id,xmin', 203]]]);
    a.write('properties', 'p0007', { n: -7 }); a.write('properties', 'p1100', { facts: { a: [] } }); a.add('properties', { id: 'p9999', n: 1, facts: null });
    check('two changed and one new: those three rows only', [await read(), a.log[2].slice(1)], [true, ['*,xmin', 3]]);
    a.drop('properties', 'p0003'); check('a deleted row is gone', [await read(), a.log.length], [true, 2]);
    a.drop('properties', 'p0004'); a.add('properties', { id: 'p0004', n: 'again', facts: null }); check('one deleted and made again is the new one', await read(), true);
    a.write('properties', 'p0010', { n: 1 }); a.during = () => a.write('properties', 'p0010', { n: 2 });
    check('a write between the two reads is not lost', [await read(), await read()], [true, true]);
    a.write('properties', 'p0011', { n: 5 });
    a.during = () => { a.during = () => a.drop('properties', 'p0011'); }; check('a row deleted between them is gone', await read(), true);
    const mine = await c.select('properties', null, null, K); mine[0].facts.a.push('mine'); mine[0].n = 'mine'; check('a caller changing its rows never changes the kept ones', await read(), true);
    for (let i = 20; i < 260; i++) a.write('properties', 'p' + String(i).padStart(4, '0'), { n: 0 }); check('many changed: the whole table again', [await read(), a.log[2][1]], [true, '*,xmin']);
    a.log.length = 0; await c.select('properties'); check('a plain read (the backup\'s) is always the whole table', a.log.map(x => x.slice(1)), [['*', 1000], ['*', 202]]);
    T.properties.forEach(r => { r.added = null; }); a.write('properties', 'p0300', { n: 9 }); check('a column added since: the whole table again', [await read(), a.log[a.log.length - 2][1]], [true, '*,xmin']);
    const real = Date.now; Date.now = () => real() + 25 * 3600 * 1000; const old = [await read(), a.log[0][1]]; Date.now = real; check('a day later it is read whole again', old, [true, '*,xmin']);
    T.asana_tasks.push({ gid: '1', kind: 'post', xmin: '1' }, { gid: '2', kind: 'deal', xmin: '2' });
    const post = () => c.select('asana_tasks', { kind: 'post' }, 'gid,kind', K); await post(); T.asana_tasks[1].kind = 'post'; T.asana_tasks[1].xmin = '3';
    check('part of a table, some columns: one that joins it shows', await post(), [{ gid: '1', kind: 'post' }, { gid: '2', kind: 'post' }]);
    T.asana_tasks[0].kind = 'deal'; T.asana_tasks[0].xmin = '4'; check('and one that leaves it goes', await post(), [{ gid: '2', kind: 'post' }]);
    check('a quiet save sends nothing back, another does', [await c.upsert('asana_tasks', { gid: '3' }, 'gid', { quiet: true }), await c.upsert('asana_tasks', { gid: '3' }, 'gid')], [[], [{ gid: '3' }]]);
  }

  /* ---------- the question itself, in a local Postgres with every migration ---------- */
  {
    const { PGlite } = require('@electric-sql/pglite'), DIR = path.join(__dirname, '../supabase/migrations'), UNDO = path.join(__dirname, '../supabase/undo/0064_undo.sql');
    const STUBS = fs.readFileSync(path.join(__dirname, 'test-locks-db.js'), 'utf8').match(/const STUBS = `([\s\S]*?)`;/)[1];
    const db = new PGlite(), id = {}; await db.exec(STUBS);
    for (const k of ['matthew', 'helper', 'team']) id[k] = (await db.query('insert into auth.users (email, email_confirmed_at) values ($1, now()) returning id', [k + '@gvcrealestateteam.com'])).rows[0].id;
    const files = fs.readdirSync(DIR).filter(f => /^\d{4}_.*\.sql$/.test(f)).sort(); for (const f of files) await db.exec(fs.readFileSync(path.join(DIR, f), 'utf8'));
    const SQL = fs.readFileSync(path.join(DIR, files.find(f => f.startsWith('0064_'))), 'utf8'); await db.exec(SQL);
    const as = async (role, who) => { await db.exec('begin; set local role ' + role); await db.query("select set_config('request.jwt.claim.sub', $1, true)", [who ? id[who] : '']); try { return (await db.query('select public.helper_look() r')).rows[0].r; } catch (e) { return /permission denied/.test(e.message) ? 'refused' : e.message; } finally { await db.exec('rollback'); } };
    const on = async () => { const r = await as('authenticated', 'helper'); return Object.keys(r).filter(k => r[k]).join(); };
    check('nothing there: five noes', await as('authenticated', 'helper'), NONE);
    check('anyone else gets no answer', [await as('authenticated', 'matthew'), await as('authenticated', 'team'), await as('anon')], [null, null, 'refused']);
    await db.exec('set session_replication_role = replica');
    const put = async (t, row) => { const need = (await db.query("select column_name c, data_type d, udt_name u from information_schema.columns where table_schema = 'public' and table_name = $1 and is_nullable = 'NO' and column_default is null", [t])).rows; const r = Object.assign({}, row);
      need.forEach(n => { if (!(n.c in r)) r[n.c] = n.d === 'uuid' ? '00000000-0000-4000-8000-000000000001' : /time|date/.test(n.d) ? '2027-01-01' : /int|num/.test(n.d) ? 1 : n.d === 'boolean' ? false : /json/.test(n.d) ? '{}' : n.d === 'ARRAY' ? '{}' : 'x'; });
      const cons = (await db.query("select conname from pg_constraint where conrelid = $1::regclass and contype = 'c'", ['public.' + t])).rows; for (const c of cons) await db.exec('alter table public.' + t + ' drop constraint "' + c.conname + '"');
      const ks = Object.keys(r); await db.query('insert into public.' + t + ' (' + ks.join() + ') values (' + ks.map((_, i) => '$' + (i + 1)).join() + ')', ks.map(q => r[q])); };
    const one = async (t, row) => { await put(t, row); const r = await on(); await db.exec('delete from public.' + t); return r; };
    check('each kind of work is seen, waiting or half done, and finished work is not', [
      await one('piece_requests', { status: 'waiting' }), await one('piece_requests', { status: 'done' }), await one('folder_requests', { status: 'waiting' }), await one('folder_requests', { status: 'working' }), await one('folder_requests', { status: 'failed' }),
      await one('asana_writes', { status: 'waiting' }), await one('asana_writes', { status: 'working' }), await one('asana_writes', { status: 'done' }),
      await one('dev_requests', { status: 'waiting' }), await one('dev_requests', { status: 'working' }), await one('dev_requests', { status: 'failed' }),
      await one('dev_requests', { status: 'failed', check_asked_at: '2027-01-02' }), await one('dev_requests', { status: 'failed', check_asked_at: '2027-01-02', checked_at: '2027-01-03' })],
      ['pieces', '', 'folders', 'folders', '', 'writes', 'writes', '', 'devs', 'devs', '', 'devs', '']);
    const ago = m => new Date(Date.now() - m * 60000).toISOString();
    check('a rename counts for 15 minutes, another change never', [await one('changes', { field: 'label', at: ago(1) }), await one('changes', { field: 'asana name', at: ago(14) }), await one('changes', { field: 'label', at: ago(16) }), await one('changes', { field: 'stage', at: ago(1) })], ['named', 'named', '', '']);
    /* the same kept read, on real versions: every answer is compared with the table itself after each kind of write */
    await db.exec("create table public.kept_try (id text primary key, n int, facts jsonb); insert into public.kept_try select 'k' || lpad(i::text, 3, '0'), i, '{}' from generate_series(1, 300) i");
    const real = { fetch: async (url, o) => {
      const u = new URL(url), q = u.searchParams, ok = body => ({ ok: true, status: 200, headers: { get: () => null }, json: async () => body });
      if (u.pathname === '/auth/v1/token') return ok({ access_token: 't', refresh_token: 'r', expires_in: 3600 });
      const cols = q.get('select').split(',').map(k => (k === 'xmin' ? 'xmin::text' : k)).join(), many = q.get('id') && q.get('id').slice(4, -1).split(',');
      asked.push(q.get('select')); return ok((await db.query('select ' + cols + ' from public.kept_try' + (many ? ' where id = any($1)' : '') + ' order by id limit 1000 offset ' + q.get('offset'), many ? [many] : [])).rows);
    } }, asked = [], kc = createClient(CFG, real), same = async () => { asked.length = 0; const k = await kc.select('kept_try', null, null, { keep: true }); return JSON.stringify(k) === JSON.stringify((await db.query('select * from public.kept_try order by id')).rows) && asked.length; };
    const after = async sql => { await db.exec(sql); return same(); };
    check('real versions: the first read, then nothing changed', [await same(), await same()], [1, 1]);
    check('an update, one by a function, an insert, a delete, one made again, a save of the same value, a save undone', [
      await after("update public.kept_try set n = -1 where id = 'k007'"),
      await after("create function public.kept_do() returns void language sql as $$ update public.kept_try set facts = '{\"a\":1}' where n between 20 and 25 $$; select public.kept_do()"),
      await after("insert into public.kept_try values ('k999', 1, null)"), await after("delete from public.kept_try where id = 'k010'"),
      await after("delete from public.kept_try where id = 'k011'; insert into public.kept_try values ('k011', 5, null)"), await after("update public.kept_try set n = n where id = 'k012'"),
      await after("begin; update public.kept_try set n = 99 where id = 'k013'; rollback")], [2, 2, 2, 1, 2, 2, 1]);
    await db.exec(fs.readFileSync(UNDO, 'utf8')); check('the undo takes it away', (await db.query("select count(*)::int n from pg_proc where proname = 'helper_look'")).rows[0].n, 0);
  }

  console.log(pass + ' passed, ' + failures.length + ' failed'); failures.forEach(f => console.log('FAIL ' + f)); process.exit(failures.length ? 1 : 0);
})().catch(e => { console.log('FAIL ' + e.stack); process.exit(1); });
