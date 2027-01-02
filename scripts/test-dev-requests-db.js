/* ============================================================
   Start a development, the database half (migration *_start_development.sql, R12), in a local Postgres (PGlite), set up as
   scripts/test-who-sees-db.js does: every migration runs twice, then the table's rules are tried as each person.

     - who may ask, read and change; New York never
     - the insert check: a development, a listing or a pipeline line that is missing, gone, taken or in another market; the `existing` word
       off, on and stale; one open ask per development and per address; an outcome a person sets is dropped
     - Try again, Check and Clear: each by each role, at each status and step, and pressed twice
     - the undo

   Plain Node:  node scripts/test-dev-requests-db.js
   ============================================================ */
'use strict';
require('./pretend-clock.js').pin('2027-01-01T17:00:00Z');   // the start dates below are fixed ones, so the day is fixed too

const fs = require('fs'), path = require('path');
const { PGlite } = require('@electric-sql/pglite');
const DIR = path.join(__dirname, '..', 'supabase', 'migrations'), UNDO = path.join(__dirname, '..', 'supabase', 'undo');

let pass = 0;
const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}

const STUBS = `
  create role anon nologin; create role authenticated nologin;
  create schema auth;
  create table auth.users (id uuid primary key default gen_random_uuid(), email text unique, email_confirmed_at timestamptz);
  create table auth.identities (user_id uuid references auth.users(id) on delete cascade, provider text, email text);
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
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

(async () => {
  const file = fs.readdirSync(DIR).filter(f => /^\d{4}_start_development\.sql$/.test(f))[0];
  if (!file) { console.error('no *_start_development.sql in supabase/migrations'); process.exit(1); }
  const db = new PGlite(), id = {};
  await db.exec(STUBS);
  const q = async (sql, p) => (await db.query(sql, p)).rows;
  const user = async (key, email) => { id[key] = (await q('insert into auth.users (email, email_confirmed_at) values ($1, now()) returning id', [email]))[0].id;
    await db.query('insert into auth.identities (user_id, provider, email) values ($1, $2, $3)', [id[key], 'email', email]); };
  await user('matt', 'matthew@' + D); await user('helper', 'helper@' + D); await user('shared', 'team@' + D); await user('stranger', 'someone@example.com'); await user('tv', 'tv@' + D);
  const files = fs.readdirSync(DIR).filter(f => /^\d{4}_.*\.sql$/.test(f)).sort(), sqlOf = f => fs.readFileSync(path.join(DIR, f), 'utf8');
  for (const f of files.filter(f => f < '0004')) await db.exec(sqlOf(f));
  for (let round = 1; round <= 2; round++) for (const f of files.filter(f => f >= '0004')) { try { await db.exec(sqlOf(f)); } catch (e) { failures.push('apply ' + f + ' (round ' + round + '): ' + e.message); } }
  const member = async (key, role, markets) => { await user(key, key + '@' + D); await db.query('insert into public.members (user_id, name, initials, role, markets, email) values ($1, $2, \'XX\', $3, $4, $5)', [id[key], key, role, markets, key + '@' + D]); };
  await member('admin', 'admin', null); await member('mktg', 'marketing', null); await member('opsnj', 'ops', ['NJ']); await member('opsfl', 'ops', ['FL']); await member('opsny', 'ops', ['NYC']);
  await member('opsnone', 'ops', null); await member('opsone', 'ops', null); await db.query("update public.members set market = 'NJ' where user_id = $1", [id.opsone]);   // one market in the old single column, none in the list
  await member('agent', 'team', ['NJ']); await member('site', 'site', ['NJ']);

  const as = async (who, sql, params) => {
    if (who === 'anon') await db.exec("set role anon; select set_config('request.jwt.claim.sub', '', false);");
    else { await db.query("select set_config('request.jwt.claim.sub', $1, false)", [id[who]]); await db.exec('set role authenticated'); }
    try { return await db.query(sql, params); } finally { await db.exec("reset role; select set_config('request.jwt.claim.sub', '', false);"); }
  };
  /* an ask by a person → its row, or the reason it was refused */
  const ask = async (who, over) => {
    const r = Object.assign({ ask: 'new', market: 'NJ', kind: 'house', name: '', address: '12 Sample Ln', town: 'Madeup' }, over); if (r.start_on && !('notices_ok' in r)) r.notices_ok = true; const k = Object.keys(r);
    const sql = 'insert into public.dev_requests (' + k.join(',') + ') values (' + k.map((_, i) => '$' + (i + 1)).join(',') + ') returning *';
    try { return (await as(who, sql, k.map(x => (x === 'pipeline' && typeof r[x] !== 'string' ? JSON.stringify(r[x]) : r[x])))).rows[0]; } catch (e) { return e.message; }
  };
  const wipe = () => db.exec('delete from public.dev_requests');
  const ok = r => (r && r.id ? 'ok' : r);
  const NO = 'not allowed';

  /* ---------- who may ask ---------- */
  const who = ['matt', 'admin', 'opsnj', 'opsfl', 'opsny', 'opsnone', 'opsone', 'mktg', 'agent', 'site', 'shared', 'helper', 'stranger', 'tv'];
  const got = {};
  for (const w of who) { await wipe(); const nj = ok(await ask(w)), fl = ok(await ask(w, { market: 'FL' })); got[w] = [nj, fl]; }
  check('who may ask, New Jersey then Florida', got, { matt: ['ok', 'ok'], admin: ['ok', 'ok'], opsnj: ['ok', NO], opsfl: [NO, 'ok'], opsny: [NO, NO], opsnone: [NO, NO], opsone: ['ok', NO], mktg: [NO, NO], agent: [NO, NO], site: [NO, NO],
    shared: [NO, NO], helper: [NO, NO], stranger: [NO, NO], tv: [NO, NO] });
  await wipe();
  check('nobody signed in: refused', typeof (await ask('anon')), 'string');
  check('New York is never offered, not even to the owner', /check constraint/.test(await ask('matt', { market: 'NYC' })), true);

  /* ---------- what a person sends is only the ask ---------- */
  {
    const r = await ask('opsnj', { status: 'done', step: 'making', job_gid: '1', project_gid: '2', sent_at: '2020-01-01', checked_at: '2020-01-01', check_asked_at: '2020-01-01', check_found: 0, cleared_at: '2020-01-01', message: 'x',
      started_at: '2020-01-01', finished_at: '2020-01-01', sent_name: 'x', team_gid: '3', asked_name: 'Somebody Else', asked_at: '2020-01-01', asked_by: id.matt, name: 'Another Name', address: '  12   Sample Ln ', town: ' Madeup ', homes: 2, units: 9 });
    check('an outcome a person sets is dropped, and the ask is their own', [r.status, r.step, r.job_gid, r.project_gid, r.sent_at, r.checked_at, r.check_asked_at, r.check_found, r.cleared_at, r.message, r.started_at, r.finished_at, r.sent_name, r.team_gid, r.asked_name, r.asked_by === id.opsnj, new Date(r.asked_at) > new Date('2026-01-01')],
      ['waiting', null, null, null, null, null, null, null, null, null, null, null, null, null, 'opsnj', true, true]);
    check('a house is named by its street, tidied; homes follow the kind; units are a building\'s', [r.name, r.address, r.town, r.homes, r.units], ['12 Sample Ln', '12 Sample Ln', 'Madeup', 1, null]);
    check('a second open ask for the address is refused, however it is typed', /duplicate key/.test(await ask('matt', { address: '12 SAMPLE LN', town: 'madeup' })), true);
    await db.query("update public.dev_requests set status = 'failed', step = 'check' where id = $1", [r.id]);
    check('once it is finished the address may be asked for again', ok(await ask('matt')), 'ok');
    await wipe();
    const two = await ask('opsnj', { kind: 'two' }), b = await ask('opsfl', { kind: 'building', market: 'FL', name: ' Sample  Court', address: '40 Sample Ave', units: 9 });
    check('two houses are two homes; a building keeps its name, its street and its units', [two.homes, b.homes, b.name, b.address, b.units, b.town], [2, null, 'Sample Court', '40 Sample Ave', 9, 'Madeup']);
    await wipe();
    check('no town is refused, for a house and for a building', [await ask('matt', { town: '  ' }), await ask('matt', { town: null, kind: 'building', name: 'Sample Court' })].map(x => /dev_requests_ask_fits/.test(x)), [true, true]);
    const dot = await ask('matt', { address: '12 Sample Ln., ', kind: 'building', name: 'Sample Court.' });
    check('a full stop or a comma at the end is dropped', [dot.address, dot.name], ['12 Sample Ln', 'Sample Court']);
    check('so the same address with one is a second ask', /duplicate key/.test(await ask('matt', { address: '12 Sample Ln' })), true);
    const inY = async y => { await wipe(); const d = new Date(); d.setUTCFullYear(d.getUTCFullYear() + Math.trunc(y)); d.setUTCDate(d.getUTCDate() + (y % 1 ? Math.sign(y) * 10 : 0)); return ok(await ask('matt', { start_on: d.toISOString().slice(0, 10) })); };
    check('a start no more than two years back or five ahead', [await inY(-2), await inY(-2.5), await inY(5), await inY(5.5)], ['ok', 'start date out of range', 'ok', 'start date out of range']);
    check('a building with no name is called by its street', (await ask('opsfl', { kind: 'building', market: 'FL', address: '41 Sample Ave' })).name, '41 Sample Ave');
    check('no kind, no street, a street with no number, another kind: refused', [typeof (await ask('matt', { kind: null, address: '1 A St' })), typeof (await ask('matt', { address: '  ' })), typeof (await ask('matt', { kind: 'building', name: 'Sample Court', address: null })), typeof (await ask('matt', { address: 'Sample Ln' })), typeof (await ask('matt', { kind: 'castle' }))], Array(5).fill('string'));
    await wipe();
  }

  /* ---------- who reads and who changes ---------- */
  {
    await ask('matt'); await ask('matt', { market: 'FL', address: '9 Sample Way' });
    const seen = {};
    for (const w of who.concat('anon')) { try { seen[w] = (await as(w, 'select market from public.dev_requests order by market')).rows.map(r => r.market).join(); } catch (e) { seen[w] = 'refused'; } }
    check('who reads: the people who may ask, in their own markets, and the desktop app', seen, { matt: 'FL,NJ', admin: 'FL,NJ', opsnj: 'NJ', opsfl: 'FL', opsny: '', opsnone: '', opsone: 'NJ', mktg: '', agent: '', site: '', shared: '', helper: 'FL,NJ', stranger: '', tv: '', anon: seen.anon });
    check('nobody signed in reads nothing', ['', 'refused'].indexOf(seen.anon) !== -1, true);
    const ch = {};
    for (const w of who) ch[w] = (await as(w, "update public.dev_requests set message = 'x'")).affectedRows;
    check('only the desktop app changes a row', ch, { matt: 0, admin: 0, opsnj: 0, opsfl: 0, opsny: 0, opsnone: 0, opsone: 0, mktg: 0, agent: 0, site: 0, shared: 0, helper: 2, stranger: 0, tv: 0 });
    const del = [];
    for (const w of who) del.push((await as(w, 'delete from public.dev_requests')).affectedRows);
    check('nobody deletes one', del, who.map(() => 0));
    const r = (await q("select id from public.dev_requests where market = 'NJ'"))[0].id;
    const upd = async (set) => { try { await as('helper', 'update public.dev_requests set ' + set + ' where id = $1', [r]); return 'ok'; } catch (e) { return e.message; } };
    check('the ask never changes, not even by the desktop app', [await upd("ask = 'project', dev_project_id = gen_random_uuid(), start_on = '2027-01-01'"), await upd("market = 'FL'"), await upd('id = gen_random_uuid()')], Array(3).fill('an ask does not change'));
    check('past the send it never waits again; a finished one stays finished', [await upd("status = 'working', step = 'sending'"), await upd("status = 'waiting'"), await upd("status = 'done'"), await upd("status = 'failed'")], ['ok', 'may have been made', 'ok', 'finished']);
    await wipe();
  }

  /* ---------- a new one: the listing and the pipeline lines it names ---------- */
  const dev = async (o) => (await q('insert into public.dev_projects (slug, label, market, status, archived_at, asana_project_gid) values ($1, $2, $3, $4, $5, $6) returning id',
    [o.slug, o.label || o.slug, o.market || 'NJ', o.status || 'active', o.archived || null, o.project || null]))[0].id;
  const D1 = await dev({ slug: 'one', label: '1 Old Rd' }), DFL = await dev({ slug: 'fl', market: 'FL' }), DSLEEP = await dev({ slug: 'sleep', status: 'dormant' }), DARCH = await dev({ slug: 'arch', archived: '2026-01-01' }), DHAS = await dev({ slug: 'has', project: '77' });
  {
    const prop = async m => (await q("insert into public.properties (slug, label, kind, market, stage, core) values ($1, $1, 'sale', $2, 'Prep', '{}') returning id", ['p' + m, m]))[0].id;
    const nj = await prop('NJ'), fl = await prop('FL');
    const one = async o => { await wipe(); return ok(await ask('matt', o)); };
    check('a listing: in the market, in another, missing', [await one({ listing_id: nj }), await one({ listing_id: fl }), await one({ listing_id: '00000000-0000-4000-8000-000000000001' })], ['ok', 'no such listing', 'no such listing']);
    check('a new one names no development, and may not borrow one\'s id', [await one({ dev_project_id: D1 }), await one({ id: D1 })], Array(2).fill('a new one names no development'));
    const line = (g, st, d, gone) => db.query('insert into public.dev_pipeline (asana_gid, name, state, dev_project_id, gone_at) values ($1, $1, $2, $3, $4)', [g, st, d || null, gone || null]);
    await line('101', 'NJ'); await line('102', 'NJ'); await line('103', 'FL'); await line('104', 'NJ', D1); await line('105', 'NJ', null, '2026-12-01'); await line('106', null);
    const NOLINE = 'no such pipeline line', BAD = 'bad pipeline line';
    check('a pipeline line: live and free; in another market, taken, gone, with no state, unknown',
      [await one({ pipeline: [{ gid: '101' }] }), await one({ pipeline: [{ gid: '103' }] }), await one({ pipeline: [{ gid: '104' }] }), await one({ pipeline: [{ gid: '105' }] }), await one({ pipeline: [{ gid: '106' }] }), await one({ pipeline: [{ gid: '999' }] })],
      ['ok', NOLINE, NOLINE, NOLINE, NOLINE, NOLINE]);
    check('two lines are for two houses, each with its own', [await one({ kind: 'two', pipeline: [{ gid: '101', lot: '1' }, { gid: '102', lot: '2' }] }), await one({ pipeline: [{ gid: '101' }, { gid: '102' }] }), await one({ kind: 'two', pipeline: [{ gid: '101' }, { gid: '101' }] })], ['ok', BAD, BAD]);
    check('a line in any other shape is refused', [await one({ pipeline: [{ gid: 101 }] }), await one({ pipeline: ['101'] }), await one({ pipeline: '{"gid":"101"}' }), await one({ pipeline: [{ gid: '101', x: 1 }] }), await one({ pipeline: [{ gid: '101', lot: '1' }] }), await one({ kind: 'two', pipeline: [{ gid: '101', lot: '3' }] })], Array(6).fill(BAD));
    await wipe();
  }

  /* ---------- a project for a development already here ---------- */
  const word = async (detail, age, okay) => { await db.exec("delete from public.sync_state where kind = 'start-dev'"); if (detail) await db.query("insert into public.sync_state (kind, checked_at, ok, detail) values ('start-dev', now() - ($2 || ' minutes')::interval, $3, $1)", [detail, String(age || 0), okay !== false]); };
  const proj = (w, d, over) => ask(w, Object.assign({ ask: 'project', kind: null, name: 'x', address: null, town: null, dev_project_id: d, start_on: '2027-03-01' }, over));
  const one = async (w, d, over) => { await wipe(); return ok(await proj(w, d, over)); };
  {
    const NOT = 'not started here';
    const seen = [];
    for (const [d, a, k] of [[null], ['on:NJ'], ['on:NJ+existing'], ['on:NJ,FL+existing', 14], ['on:NJ+existing', 16], ['on:FL+existing'], ['off'], ['on:NJ+existing', 0, false], ['on:NJ+existing please']]) { await word(d, a, k); seen.push(await one('opsnj', D1)); }
    check('`existing`: no row, off, on, on for both, stale, another market, off, not ok, another word', seen, [NOT, NOT, 'ok', 'ok', NOT, NOT, NOT, NOT, NOT]);
    await word('on:NJ,FL+existing');
    await wipe();
    const r = await proj('opsnj', D1, { homes: 2, units: 4, kind: 'two', town: 'x', address: '1 x', pipeline: [{ gid: '101' }], confirmed_new: true });
    check('the development says its name; nothing else of the form is kept', [r.name, r.kind, r.address, r.town, r.homes, r.units, r.pipeline, r.confirmed_new], ['1 Old Rd', null, null, null, null, null, [], false]);
    check('a second open ask for the development is refused', /duplicate key/.test(await proj('matt', D1)), true);
    check('missing, another market, a possible return, archived, one with a project',
      [await one('matt', '00000000-0000-4000-8000-000000000001'), await one('matt', DFL), await one('matt', DSLEEP), await one('matt', DARCH), await one('matt', DHAS)],
      ['no such development', 'no such development', 'not a live development', 'not a live development', 'already has a project']);
    check('it names a development and a start', [typeof (await one('matt', null)), /dev_requests_ask_fits/.test(await one('matt', D1, { start_on: null }))], ['string', true]);
    // made here: its own ask, by the same id
    await word(null); await wipe();
    const own = await ask('opsnj'), at = async (st, step) => { await db.exec('alter table public.dev_requests disable trigger dev_requests_guard'); await db.query('update public.dev_requests set status = $2, step = $3, dev_project_id = $1 where id = $1', [own.id, st, step]); await db.exec('alter table public.dev_requests enable trigger dev_requests_guard'); await db.query("delete from public.dev_requests where ask = 'project'"); };
    await db.query("insert into public.dev_projects (id, slug, label, market) values ($1, 'made', '12 Sample Ln', 'NJ')", [own.id]);
    const res = {};
    for (const [st, step] of [['waiting', null], ['working', 'development'], ['working', 'sending'], ['working', 'making'], ['failed', 'folder'], ['failed', 'ready'], ['failed', 'sending'], ['failed', 'making'], ['done', 'ready'], ['cleared', 'making']]) { await at(st, step); res[st + ' ' + step] = ok(await proj('opsnj', own.id)); }
    check('one started here: only when the ask that made it is done or cleared, with no word needed', res, { 'waiting null': 'not finished', 'working development': 'not finished', 'working sending': 'not finished', 'working making': 'not finished',
      'failed folder': 'not finished', 'failed ready': 'not finished', 'failed sending': 'not finished', 'failed making': 'not finished', 'done ready': 'ok', 'cleared making': 'ok' });
    await at('done', 'ready');
    const p1 = await proj('opsnj', own.id);
    await db.query("update public.dev_requests set status = 'failed', step = 'making' where id = $1", [p1.id]);
    check('while a project may have been made for it, no second ask', await proj('matt', own.id), 'may have been made');
    await db.query("update public.dev_requests set status = 'cleared' where id = $1", [p1.id]);
    check('once that is cleared, the ask is taken', ok(await proj('matt', own.id)), 'ok');
  }

  /* ---------- Try again, Check, Clear ---------- */
  {
    const fn = async (w, name, i) => { try { return (await as(w, 'select public.' + name + '($1) r', [i])).rows[0].r; } catch (e) { return e.message; } };
    const FULL = { retry_dev_request: 'retry', check_dev_request: 'check', clear_dev_request: 'clear', put_away_dev_request: 'away' };
    const put = async (st, step, more) => { await wipe(); const r = await ask('opsnj'); await db.exec('alter table public.dev_requests disable trigger dev_requests_guard');
      const m = Object.assign({ status: st, step, message: 'why', sent_at: /sending|making/.test(step || '') ? new Date(Date.now() - 2 * 3600e3).toISOString() : null }, more), k = Object.keys(m);
      await db.query('update public.dev_requests set ' + k.map((x, i) => x + ' = $' + (i + 2)).join(', ') + ' where id = $1', [r.id].concat(k.map(x => m[x]))); await db.exec('alter table public.dev_requests enable trigger dev_requests_guard'); return r.id; };
    const now = async i => (await q('select status, step, message, sent_at, check_asked_at, checked_at, check_found, cleared_at from public.dev_requests where id = $1', [i]))[0];
    const ago = min => new Date(Date.now() - min * 60e3).toISOString();
    const clearable = { check_asked_at: ago(11), checked_at: ago(10), check_found: 0 };

    const by = {};
    for (const w of who.concat('anon')) {
      by[w] = [await fn(w, 'retry_dev_request', await put('failed', 'folder')), await fn(w, 'check_dev_request', await put('failed', 'making')), await fn(w, 'clear_dev_request', await put('failed', 'making', clearable))].map(x => (x === true || x === NO ? x : 'refused'));
    }
    const yes = [true, true, NO], none = [NO, NO, NO];
    check('who may press: Try again, Check, Clear', by, { matt: [true, true, true], admin: yes, opsnj: yes, opsfl: none, opsny: none, opsnone: none, opsone: yes, mktg: none, agent: none, site: none, shared: none, helper: none, stranger: none, tv: none, anon: ['refused', 'refused', 'refused'] });

    const states = [['waiting', null], ['working', 'check'], ['working', 'sending'], ['working', 'making'], ['failed', null], ['failed', 'check'], ['failed', 'development'], ['failed', 'folder'], ['failed', 'ready'], ['failed', 'sending'], ['failed', 'making'], ['done', 'making'], ['cleared', 'making']];
    const res = {};
    for (const [st, step] of states) { res[st + ' ' + step] = []; for (const f of Object.keys(FULL)) if (await fn('matt', f, await put(st, step, clearable)) === true) res[st + ' ' + step].push(FULL[f]); }
    check('which press does something, at each status and step', res, { 'waiting null': [], 'working check': [], 'working sending': [], 'working making': [], 'failed null': ['retry', 'away'], 'failed check': ['retry', 'away'], 'failed development': ['retry', 'away'], 'failed folder': ['retry', 'away'],
      'failed ready': ['retry', 'away'], 'failed sending': ['check', 'clear'], 'failed making': ['check', 'clear'], 'done making': [], 'cleared making': [] });

    const away = {};
    for (const w of who.concat('anon')) { const x = await fn(w, 'put_away_dev_request', await put('failed', 'folder')); away[w] = x === true || x === NO ? x : 'refused'; }
    check('who may put one away: the person who asked, and the owner', away, { matt: true, admin: NO, opsnj: true, opsfl: NO, opsny: NO, opsnone: NO, opsone: NO, mktg: NO, agent: NO, site: NO, shared: NO, helper: NO, stranger: NO, tv: NO, anon: 'refused' });
    let i = await put('failed', 'ready', { sent_at: ago(5) });
    check('one Asana refused may be put away; pressed twice, the second does nothing', [await fn('opsnj', 'put_away_dev_request', i), await fn('opsnj', 'put_away_dev_request', i)], [true, false]);
    { const n = await now(i); check('it keeps its story, and is never tried again', [n.status, n.step, n.message, !!n.cleared_at, await fn('opsnj', 'retry_dev_request', i)], ['cleared', 'ready', 'why', true, false]); }
    check('its address may be asked for again', ok(await ask('opsnj')), 'ok');
    i = await put('failed', 'ready', { sent_at: ago(5), sent_name: 'x' });
    check('Try again, pressed twice: the second does nothing', [await fn('opsnj', 'retry_dev_request', i), await fn('opsnj', 'retry_dev_request', i)], [true, false]);
    check('it starts again from the beginning', await now(i), { status: 'waiting', step: null, message: null, sent_at: null, check_asked_at: null, checked_at: null, check_found: null, cleared_at: null });
    i = await put('failed', 'folder'); await ask('matt');
    check('Try again while the address is asked for again', await fn('opsnj', 'retry_dev_request', i), 'another ask is open');
    i = await put('failed', 'ready', { dev_project_id: D1 }); await word('on:NJ+existing');
    const other = await proj('matt', D1);
    check('Try again while another ask for the development is open', [ok(other), await fn('opsnj', 'retry_dev_request', i)], ['ok', 'another ask is open']);
    await db.query("update public.dev_requests set status = 'failed', step = 'sending' where id = $1", [other.id]);
    check('...or may have made a project', await fn('opsnj', 'retry_dev_request', i), 'another ask is open');
    await db.query("update public.dev_requests set status = 'cleared' where id = $1", [other.id]);
    check('...but not once that is cleared', await fn('opsnj', 'retry_dev_request', i), true);
    { const k = await put('failed', 'folder'), by = async () => (await q('select asked_by, asked_name, status from public.dev_requests where id = $1', [k]))[0], was = await by(); await fn('admin', 'retry_dev_request', k); const r = await by(); check('Try again is the ask of whoever pressed it', [was.asked_by === id.opsnj, r.asked_by === id.admin, r.asked_name, r.status], [true, true, 'admin', 'waiting']); await db.query('delete from public.dev_requests where id = $1', [k]); }
    { const mark = async (sql, set) => { const k = await put('failed', 'folder', { notices_ok: set }); await as('opsnj', sql, [k]); return (await q('select notices_ok from public.dev_requests where id = $1', [k]))[0].notices_ok; };
      check('Try again sets the mark afresh: an old page never carries the last yes over', [await mark('select public.retry_dev_request(p_id => $1)', true), await mark('select public.retry_dev_request(p_id => $1, p_notices_ok => true)', false), await mark('select public.retry_dev_request(p_id => $1, p_notices_ok => null)', true)], [false, true, false]);
      check('a new ask says no unless the page says yes', [(await ask('matt', { address: '77 Sample St', name: '77 Sample St' })).notices_ok, (await ask('matt', { address: '78 Sample St', name: '78 Sample St', notices_ok: true })).notices_ok], [false, true]); }
    { await wipe(); const day = { address: '79 Sample St', name: '79 Sample St', start_on: '2027-03-01' }, n = async () => (await q('select count(*)::int n from public.dev_requests'))[0].n;
      check('a start with a day and no mark is turned down by the database itself', [await ask('matt', Object.assign({ notices_ok: false }, day)), await ask('opsnj', Object.assign({ notices_ok: false }, day)), await n()], ['notices not agreed', 'notices not agreed', 0]);
      check('...somebody who may not ask is still told that first', /not allowed/.test(await ask('agent', Object.assign({ notices_ok: false }, day))), true);
      const k = await put('failed', 'folder', { start_on: '2027-03-01' }), st = async () => (await q('select status from public.dev_requests where id = $1', [k]))[0].status;
      check('...and so is Try again on one', [await fn('opsnj', 'retry_dev_request', k), await st(), (await as('opsnj', 'select public.retry_dev_request(p_id => $1, p_notices_ok => true) r', [k])).rows[0].r, await st()], ['notices not agreed', 'failed', true, 'waiting']); await wipe(); }
    check('an id nobody has', [await fn('matt', 'retry_dev_request', D1), await fn('matt', 'check_dev_request', D1), await fn('matt', 'clear_dev_request', D1)], [NO, NO, NO]);

    i = await put('failed', 'sending');
    check('Check, pressed twice: one is waiting', [await fn('opsnj', 'check_dev_request', i), await fn('opsnj', 'check_dev_request', i)], [true, false]);
    const n = await now(i);
    check('Check sets when it was asked and nothing else', [!!n.check_asked_at, n.status, n.step, n.message, n.checked_at, n.check_found], [true, 'failed', 'sending', 'why', null, null]);
    const ahead = new Date(Date.now() + 10 * 60e3).toISOString();
    i = await put('failed', 'sending', { check_asked_at: ago(1), checked_at: ahead });
    await fn('opsnj', 'check_dev_request', i);
    check('a new check is later than the last one even when the desktop\'s clock is ahead', +new Date((await now(i)).check_asked_at) > +new Date(ahead), true);

    const tries = { 'found one': { check_found: 1 }, 'one that could not finish': { check_found: null }, 'too soon after the send': { sent_at: ago(65), check_asked_at: ago(11), checked_at: ago(10) }, 'a newer check is waiting': { check_asked_at: ago(1) }, 'never checked': { checked_at: null, check_asked_at: null, check_found: null },
      'never sent, as far as the row says': { sent_at: null } }, out = {};
    for (const k of Object.keys(tries)) out[k] = await fn('matt', 'clear_dev_request', await put('failed', 'making', Object.assign({}, clearable, tries[k])));
    check('Clear is refused after anything but a finished check, an hour on, that found none', out, Object.keys(tries).reduce((o, k) => Object.assign(o, { [k]: false }), {}));
    i = await put('failed', 'making', clearable);
    check('Clear, pressed twice', [await fn('matt', 'clear_dev_request', i), await fn('matt', 'clear_dev_request', i)], [true, false]);
    const c = await now(i);
    check('a cleared one keeps its story', [c.status, c.step, c.message, !!c.cleared_at], ['cleared', 'making', 'why', true]);
  }

  /* ---------- the owner's link to a project that is already there ---------- */
  {
    const two = (await q("insert into public.dev_projects (slug, label, market) values ('link-a', '1 Link St', 'NJ'), ('link-b', '2 Link St', 'NJ') returning id, version"));
    const now = async i => (await q('select asana_project_gid g, version v from public.dev_projects where id = $1', [two[i].id]))[0];
    const link = async (who, i, gid, v) => { try { await as(who, 'select public.link_dev_project($1, $2, $3) x', [two[i].id, v === undefined ? (await now(i)).v : v, gid]); return 'ok'; } catch (e) { return e.message; } };
    const refused = {};
    for (const who of ['admin', 'mktg', 'opsnj', 'agent', 'site', 'shared', 'helper', 'stranger', 'tv', 'anon']) refused[who] = await link(who, 0, '4001');
    check('nobody but the owner links a development to a project', Object.keys(refused).filter(k => !/not allowed|permission denied/.test(refused[k])), []);
    check('not a number: no', [await link('matt', 0, 'abc'), await link('matt', 0, null)], ['bad project', 'bad project']);
    // the team's own lists, by the settings the desktop app ships with; its `devs` are developments' own projects, so they aren't lists
    const { DEFAULTS: { asana: S }, teamLists } = require('../helper/config.js'), lists = teamLists(S), said = [];
    for (const g of lists) said.push(await link('matt', 0, g));
    check('none of the team\'s own lists is ever a development\'s project', [lists.length, said.filter(x => x !== 'team list'), (await now(0)).g], [9, [], null]);
    check('and the function names those and no other', (/v_lists constant text\[\] := array\[([^\]]*)\]/.exec(sqlOf(file)) || ['', ''])[1].match(/\d+/g), lists);
    const v0 = (await now(0)).v;
    check('the owner links it', [await link('matt', 0, '4001'), (await now(0)).g, (await now(0)).v > v0], ['ok', '4001', true]);
    check('the log says so, once, even when it is asked for again', [await link('matt', 0, '4001'), (await q("select field, new_value, note, source from public.changes where dev_project_id = $1", [two[0].id]))], ['ok', [{ field: 'asana_project_gid', new_value: '4001', note: 'Linked to its Asana project by hand', source: 'Matt' }]]);
    check('another development never takes it', [await link('matt', 1, '4001'), (await now(1)).g], ['taken: 1 Link St', null]);
    check('changed meanwhile: a conflict, nothing written', [await link('matt', 1, '4002', 99), (await now(1)).g], ['conflict', null]);
    check('a development\'s own project that the settings name: linked, and never by a second development', [await link('matt', 0, S.devs[0]), (await now(0)).g, await link('matt', 1, S.devs[0]), (await now(1)).g], ['ok', S.devs[0], 'taken: 1 Link St', null]);
    check('a wrong link is put right', [await link('matt', 0, '4003'), (await now(0)).g, await link('matt', 1, '4001')], ['ok', '4003', 'ok']);
  }

  /* ---------- the way back ---------- */
  {
    const undo = fs.readFileSync(path.join(UNDO, file.slice(0, 4) + '_undo.sql'), 'utf8');
    await wipe(); await ask('matt');
    let err = null;
    {   // the mark of the second button (*_start_warning.sql)
      const mark = files.find(f => /_start_warning\.sql$/.test(f)), un = fs.readFileSync(path.join(UNDO, mark.slice(0, 4) + '_undo.sql'), 'utf8'), has = async () => (await q("select (select count(*)::int from information_schema.columns where table_name = 'dev_requests' and column_name = 'notices_ok') c, (select array_agg(pg_get_function_identity_arguments(oid)) from pg_proc where proname = 'retry_dev_request') f"))[0];
      const near = files.find(f => /_different_from\.sql$/.test(f)), nun = fs.readFileSync(path.join(UNDO, near.slice(0, 4) + '_undo.sql'), 'utf8');   // the later one that adds the answers to Try again goes first
      const with3 = await has(); await db.exec(nun); await db.exec(nun); const before = await has(); await db.exec(un); await db.exec(un); const gone = await has(); await db.exec(sqlOf(mark)); const back = await has(); await db.exec(sqlOf(near)); const again = await has(); await db.exec(nun); await db.exec(un);
      check('the mark\'s own undo, twice, and the migration again: one function each time', [with3, before, gone, back, again], [{ c: 1, f: ['p_id uuid, p_notices_ok boolean, p_different text[]'] }, { c: 1, f: ['p_id uuid, p_notices_ok boolean'] }, { c: 0, f: ['p_id uuid'] }, { c: 1, f: ['p_id uuid, p_notices_ok boolean'] }, { c: 1, f: ['p_id uuid, p_notices_ok boolean, p_different text[]'] }]);
    }
    await db.exec(fs.readFileSync(path.join(UNDO, '0073_undo.sql'), 'utf8'));   // the later table that leans on may_start_dev goes first
    try { await db.exec(undo); await db.exec(undo); } catch (e) { err = e.message; }
    const left = await q("select (select count(*)::int from pg_proc where proname in ('retry_dev_request','check_dev_request','clear_dev_request','put_away_dev_request','dev_requests_stamp','dev_requests_guard','may_start_dev','link_dev_project')) f, to_regclass('public.dev_requests') t, (select count(*)::int from public.dev_projects) d");
    check('the undo runs, twice, takes the table and the functions away and leaves the developments', [err, left[0].f, left[0].t, left[0].d >= 5], [null, 0, null, true]);
    try { await db.exec(sqlOf(file)); } catch (e) { err = e.message; }
    check('and the migration can run again after it', [err, ok(await ask('matt'))], [null, 'ok']);
  }

  console.log(pass + ' passed, ' + failures.length + ' failed');
  failures.forEach(f => console.log('  FAIL ' + f));
  process.exit(failures.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
