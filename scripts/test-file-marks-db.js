/* ============================================================
   Add files to a listing's piece, the database half (migration *_add_files.sql), in a local Postgres (PGlite): every migration runs twice, then
   the rules are tried as each person.
     - who may ask, read and cancel; nobody writes the table by hand
     - what may be asked: the piece, the lists, the folder; one open ask per listing; never beside a make or a folder request
     - the app's side: claim, note, fail, finish; the asker checked again; what is stuck is closed
     - the record it writes, and the undo

   Plain Node:  node scripts/test-file-marks-db.js
   ============================================================ */
'use strict';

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
const D = 'gvcrealestateteam.com', NO = 'not allowed';
const fid = n => 'File_id-' + String(n).padStart(12, '0'), F = (n, name) => ({ id: fid(n), name: name || 'file ' + n + '.pdf' });

(async () => {
  const file = fs.readdirSync(DIR).filter(f => /^\d{4}_add_files\.sql$/.test(f))[0];
  if (!file) { console.error('no *_add_files.sql in supabase/migrations'); process.exit(1); }
  const db = new PGlite(), id = {};
  await db.exec(STUBS);
  const q = async (sql, p) => (await db.query(sql, p)).rows;
  const user = async (key, email) => { id[key] = (await q('insert into auth.users (email, email_confirmed_at) values ($1, now()) returning id', [email]))[0].id;
    await db.query('insert into auth.identities (user_id, provider, email) values ($1, $2, $3)', [id[key], 'email', email]); };
  await user('matt', 'matthew@' + D); await user('helper', 'helper@' + D); await user('shared', 'team@' + D); await user('stranger', 'someone@example.com'); await user('tv', 'tv@' + D);
  const files = fs.readdirSync(DIR).filter(f => /^\d{4}_.*\.sql$/.test(f)).sort(), sqlOf = f => fs.readFileSync(path.join(DIR, f), 'utf8');
  for (const f of files.filter(f => f < '0004')) await db.exec(sqlOf(f));
  for (let round = 1; round <= 2; round++) for (const f of files.filter(f => f >= '0004')) { try { await db.exec(sqlOf(f)); } catch (e) { failures.push('apply ' + f + ' (round ' + round + '): ' + e.message); } }
  const member = async (key, role, markets) => { await user(key, key + '@' + D); await db.query("insert into public.members (user_id, name, initials, role, markets, email) values ($1, $2, 'XX', $3, $4, $5)", [id[key], key, role, markets, key + '@' + D]); };
  await member('admin', 'admin', null); await member('mktg', 'marketing', null); await member('opsnj', 'ops', ['NJ']); await member('opsny', 'ops', ['NYC']); await member('opsnone', 'ops', null);
  await member('agent', 'team', ['NJ']); await member('site', 'site', ['NJ']);
  const as = async (who, sql, params) => {
    if (who === 'anon') await db.exec("set role anon; select set_config('request.jwt.claim.sub', '', false);");
    else { await db.query("select set_config('request.jwt.claim.sub', $1, false)", [id[who]]); await db.exec('set role authenticated'); }
    try { return await db.query(sql, params); } finally { await db.exec("reset role; select set_config('request.jwt.claim.sub', '', false);"); }
  };
  let n = 0;
  const mk = async o => (await q(`insert into public.properties (slug, label, market, stage, stage_source, side, kind, drive_folder) values ($1, $1, $2, $3, 'Asana', $4, $5, $6) returning id`,
    ['fm-' + (++n), o.market || 'NJ', o.stage || 'Live', o.side || 'list', o.kind || 'sale', o.folder === undefined ? 'GVC - New Jersey/' + n : o.folder]))[0].id;
  const nj = await mk({}), ny = await mk({ market: 'NYC' }), rental = await mk({ kind: 'rental' }), buy = await mk({ side: 'buy' }), bare = await mk({ folder: '' });
  const mark = async (who, o) => { o = Object.assign({ p: nj, tool: 'brochure', folder: 'Folder_id-0001', keep: [F(1)], move: [F(2)] }, o);
    try { return (await as(who, 'select public.mark_files($1, $2, $3, $4, $5' + (o.label === undefined ? '' : ', $6') + ') r', [o.p, o.tool, o.folder, JSON.stringify(o.keep), JSON.stringify(o.move)].concat(o.label === undefined ? [] : [o.label]))).rows[0].r; } catch (e) { return e.message; } };
  const ok = r => (r && r.id ? 'ok' : r), wipe = () => db.exec('delete from public.file_marks');
  const call = async (who, fn, params) => { try { return (await as(who, 'select public.' + fn + '(' + (params || []).map((_, i) => '$' + (i + 1)).join(', ') + ') r', params || [])).rows[0].r; } catch (e) { return e.message; } };
  const row = async x => (await q('select * from public.file_marks where id = $1', [x]))[0];

  /* ---------- who ---------- */
  const got = {};
  for (const w of ['matt', 'admin', 'mktg', 'opsnj', 'opsny', 'opsnone', 'agent', 'site', 'shared', 'helper', 'stranger', 'tv']) { await wipe(); got[w] = [ok(await mark(w)), ok(await mark(w, { p: ny }))]; }
  check('who may ask, New Jersey then New York', got, { matt: ['ok', 'ok'], admin: ['ok', 'ok'], mktg: ['ok', 'ok'], opsnj: ['ok', NO], opsny: [NO, 'ok'], opsnone: [NO, NO], agent: [NO, NO], site: [NO, NO], shared: [NO, NO], helper: [NO, NO], stranger: [NO, NO], tv: [NO, NO] });
  check('nobody signed in: refused', /permission denied/.test(await mark('anon')), true);
  await wipe();
  const one = await mark('opsnj', { move: [F(2), F(3)] });
  check('the ask names the asker itself, and keeps only ids and names', [one.asked_name, one.asked_by === id.opsnj, one.status, one.keep, one.move.length, one.tries], ['opsnj', true, 'waiting', [F(1)], 2, 0]);
  const reads = {}; for (const w of ['matt', 'admin', 'mktg', 'opsnj', 'opsny', 'agent', 'site', 'shared', 'helper', 'stranger']) reads[w] = (await as(w, 'select count(*)::int n from public.file_marks')).rows[0].n;
  check('who reads it', reads, { matt: 1, admin: 1, mktg: 1, opsnj: 1, opsny: 0, agent: 0, site: 0, shared: 0, helper: 1, stranger: 0 });
  const hand = []; for (const w of ['matt', 'opsnj', 'helper']) for (const s of ["update public.file_marks set status = 'done'", 'delete from public.file_marks', "insert into public.file_marks (property_id, tool, folder_id, keep, move, asked_name) values ('" + nj + "', 'brochure', 'x', '[]', '[]', 'x')"])
    hand.push(await as(w, s).then(() => 'did', e => /permission denied/.test(e.message) ? 'no' : e.message));
  check('nobody writes the table by hand, not even the app', hand, Array(9).fill('no'));
  const inner = []; for (const [fn, p] of [['file_marks_tidy', [null]], ['may_mark_files_as', [id.matt, 'NJ']], ['file_mark_list', ['[]', 1]]]) inner.push(/permission denied/.test(await call('matt', fn, p)));
  check('the inner functions are nobody\'s to call', inner, [true, true, true]);

  /* ---------- what ---------- */
  await wipe();
  const bad = async o => { const r = ok(await mark('matt', o)); await wipe(); return r; };
  check('pieces a listing can have', [await bad({ tool: 'showsheet' }), await bad({ tool: 'postcard-sold' }), await bad({ tool: 'signage' }), await bad({ p: ny, tool: 'signage' }), await bad({ p: rental, tool: 'brochure' }), await bad({ p: rental, tool: 'postcard-listed' }), await bad({ p: rental, tool: 'signage' }), await bad({ p: buy }), await bad({ tool: 'seller' }), await bad({ tool: null })],
    ['ok', 'ok', 'ok', 'not this', 'ok', 'not this', 'not this', 'not this', 'bad value', 'bad value']);
  await db.query("update public.properties set stage = 'Archived' where id = $1", [nj]); check('an archived listing: refused', await bad({}), 'not this'); await db.query("update public.properties set stage = 'Live' where id = $1", [nj]);
  const many = (a, b) => Array.from({ length: b }, (_, i) => F(a + i));
  check('the lists', [await bad({ keep: [] }), await bad({ keep: many(1, 6), move: many(10, 200) }), await bad({ keep: many(1, 7) }), await bad({ move: many(10, 201) }), await bad({ move: [F(1)] }), await bad({ keep: [F(1), F(1)] }), await bad({ keep: [{ id: 'short', name: 'a' }] }),
    await bad({ keep: [{ id: fid(1) }] }), await bad({ keep: [{ id: fid(1), name: '' }] }), await bad({ keep: ['x'] }), await bad({ keep: {} }), await bad({ move: [] }), await bad({ folder: '../up' }), await bad({ folder: null }), await bad({ keep: [{ id: fid(1), name: 'a.pdf', path: 'C:/x' }] })],
    ['bad value', 'ok', 'bad value', 'bad value', 'bad value', 'bad value', 'bad value', 'bad value', 'bad value', 'bad value', 'bad value', 'ok', 'bad value', 'bad value', 'ok']);
  check('a listing with no folder, or one it shares with another live listing', [await bad({ p: bare }), await (async () => { const a = await mk({ folder: 'GVC - New Jersey/Same' }), b = await mk({ folder: 'gvc - new jersey\\same/' }), c = await mk({ folder: 'GVC - New Jersey/Was' }); await mk({ folder: 'GVC - New Jersey/Was', stage: 'Sold' });
    return [await bad({ p: a }), await bad({ p: b }), await bad({ p: c })]; })()], ['no folder', ['shared folder', 'shared folder', 'ok']]);
  {
    // the same answers as the app's own rule (sharedFolder in helper/piece.js), so what a person is shown is what a make does
    const { sharedFolder } = require('../helper/piece.js'), L = 'GVC - New Jersey/Both', s = await mk({ folder: L }), P = async () => (await q('select * from public.properties where id = $1', [s]))[0];
    const client = { select: async (t, w) => q('select * from public.' + t + ' where drive_folder = $1', [w.drive_folder]) };
    const both = async () => [ok(await mark('matt', { p: s })), await call('matt', 'folder_also', [s]) !== null, await sharedFolder(client, await P(), false)].concat((await wipe(), []));
    const other = async (o, sql) => { const x = await mk(Object.assign({ folder: L }, o)); if (sql) await db.query(sql, [x]); const r = await both(); await q('delete from public.properties where id = $1', [x]); return r; };
    const NOT = ['ok', false, false], YES = ['shared folder', true, true];
    check('shared: a rental off the market counts for the sale, a sale off the market does not; over, a purchase: no', [await other({ kind: 'rental', stage: 'Off market' }), await other({ stage: 'Off market' }), await other({ kind: 'rental', stage: 'Rented' }), await other({ side: 'buy' }), await other({ kind: 'rental' })], [YES, NOT, NOT, NOT, YES]);
    const pitch = async (o, gid) => { await q("insert into public.pitches (slug, label, market, outcome, drive_folder, asana_gid) values ('fm-p', 'A pitch', 'NJ', $1, $2, $3)", [o, L, gid || null]); const r = await both(); await q("delete from public.pitches where slug = 'fm-p'"); return r; };
    await q("update public.properties set asana_gid = '77001' where id = $1", [s]);
    check('shared: an open pitch counts, a won one and the listing\'s own do not', [await pitch('open'), await pitch('won'), await pitch('open', '77001')], [YES, NOT, NOT]);
    check('whose folder it is: only who may mark files, and the inner function is nobody\'s', [await call('agent', 'folder_also', [s]), await call('opsny', 'folder_also', [s]), await call('opsnj', 'folder_also', [s]), /permission denied/.test(await call('matt', 'folder_also_of', [s]))], [NO, NO, null, true]);
  }

  /* ---------- one at a time ---------- */
  const a1 = await mark('matt');
  check('a second ask for the listing waits, whatever the piece; another listing does not', [await mark('admin', { tool: 'showsheet' }), ok(await mark('admin', { p: ny }))], ['busy', 'ok']);
  const makes = (who, p) => as(who, "insert into public.piece_requests (property_id, tool) values ($1, 'showsheet')", [p]).then(() => 'ok', e => e.message);
  check('a make is refused while it is open', await makes('matt', nj), 'files being filed');
  check('cancel: not by somebody else, by the asker, and only once', [await call('admin', 'cancel_file_mark', [a1.id]), await call('matt', 'cancel_file_mark', [a1.id]), await call('matt', 'cancel_file_mark', [a1.id]), (await row(a1.id)).status], [false, true, false, 'cancelled']);
  check('the make goes in once it is closed, and then an ask is refused', [await makes('matt', nj), await mark('matt')], ['ok', 'making']);
  await db.exec('delete from public.piece_requests');
  await db.query("insert into public.folder_requests (market, type, address, property_id) values ('NJ', 'resale', '1 Sample Ln', $1)", [nj]);
  check('nor while its folder is being made', await mark('matt'), 'folder busy'); await db.exec('delete from public.folder_requests');
  await wipe(); await db.query(`insert into public.file_marks (property_id, tool, folder_id, keep, move, asked_name, status) select $1, 'brochure', 'x', '[]', '[]', 'x', 'done' from generate_series(1, 60)`, [nj]);
  check('sixty a day, for everybody together', await mark('matt'), 'too many'); await wipe();

  /* ---------- the app ---------- */
  const people = []; for (const [fn, p] of [['claim_file_mark', []], ['note_file_mark', [nj, '{}']], ['fail_file_mark', [nj, 'x']], ['finish_file_mark', [nj, '{}', '{}']]]) people.push(await call('matt', fn, p));
  check('the app\'s functions are the app\'s alone, not even the owner\'s', people, [NO, NO, NO, NO]);
  check('nothing waiting: nothing claimed', await call('helper', 'claim_file_mark'), null);
  const first = await mark('opsnj'), second = await mark('opsny', { p: ny });
  await db.query("update public.file_marks set asked_at = now() - interval '2 minutes' where id = $1", [first.id]);
  check('the app\'s one look says so', (await call('helper', 'helper_look')).marks, true);
  const c1 = await call('helper', 'claim_file_mark'), c2 = await call('helper', 'claim_file_mark');
  check('claimed oldest first, each once', [c1.id === first.id, c1.status, c1.tries, c2.id === second.id, await call('helper', 'claim_file_mark')], [true, 'working', 1, true, null]);
  check('one being worked on can\'t be cancelled', await call('opsnj', 'cancel_file_mark', [first.id]), false);
  check('the plan is kept, and a beat alone leaves it', [await call('helper', 'note_file_mark', [first.id, { a: 1 }]), await call('helper', 'note_file_mark', [first.id, null]), (await row(first.id)).plan], [true, true, { a: 1 }]);
  const OUT = { name: '1 Sample Ln - Brochure.pdf', path: 'GVC - New Jersey/x/Brochure/1 Sample Ln - Brochure.pdf', url: 'https://drive.google.com/file/d/x/view', files: [{ id: fid(1), name: '1 Sample Ln - Brochure.pdf' }], via: 'hand', by: 'nobody', madeAt: '2001-01-01' };
  await db.query(`insert into public.documents (property_id, tool, state, version, built_from, output, outputs, built_at) values ($1, 'brochure', '{"kept":1}', 4, '{"price":1}', '{"name":"old.pdf"}', '[{"name":"old.pdf"}]', now() - interval '9 days')`, [nj]);
  check('finish refuses a record that says nothing', [await call('helper', 'finish_file_mark', [first.id, { name: 'x' }, null]), await call('helper', 'finish_file_mark', [first.id, null, null])], ['bad value', 'bad value']);
  const done = await call('helper', 'finish_file_mark', [first.id, OUT, { moved: [] }]), end = await row(first.id);
  check('finish: the record, the old one kept behind it, the tool\'s own saved work untouched', [done.output.via, done.output.by, done.output.madeAt > '2026', done.output.files, done.built_from, done.state, done.version, done.outputs.map(o => o.name), end.status, end.result],
    ['added', 'opsnj', true, OUT.files, null, { kept: 1 }, 4, [OUT.name, 'old.pdf'], 'done', { moved: [] }]);
  check('and a line in the listing\'s history', (await q("select note, asked_by, source from public.changes where property_id = $1 and field = 'piece:brochure'", [nj]))[0], { note: 'Brochure added', asked_by: 'opsnj', source: 'Helper' });
  check('finished once only', await call('helper', 'finish_file_mark', [first.id, OUT, null]), 'no such ask');
  check('a piece with no record yet gets one', [(await call('helper', 'finish_file_mark', [second.id, OUT, null])).output.via, (await call('helper', 'helper_look')).marks], ['added', false]);
  check('the app still can\'t write a record any other way', await as('helper', "update public.documents set output = '{}' where property_id = $1", [nj]).then(() => 'did', e => e.message), NO);

  /* ---------- what is stuck, and who has gone ---------- */
  await wipe();
  const gone = await mark('opsnj'); await db.query('update public.members set active = false where user_id = $1', [id.opsnj]);
  check('an asker who has left: closed, nothing moved', [await call('helper', 'claim_file_mark'), (await row(gone.id)).status, /Nothing was moved/.test((await row(gone.id)).error)], [null, 'failed', true]);
  await db.query('update public.members set active = true where user_id = $1', [id.opsnj]);
  const half = await mark('opsnj'); await call('helper', 'claim_file_mark'); await call('helper', 'note_file_mark', [half.id, { a: 1 }]);
  await db.query('update public.members set active = false where user_id = $1', [id.opsnj]); await db.query("update public.file_marks set beat_at = now() - interval '6 minutes'");
  check('but one that has already moved files is finished', [(await call('helper', 'claim_file_mark')).id === half.id, (await row(half.id)).tries], [true, 2]);
  await db.query('update public.members set active = true where user_id = $1', [id.opsnj]);
  await db.query("update public.file_marks set beat_at = now() - interval '4 minutes'"); check('one still being worked on is left to it', await call('helper', 'claim_file_mark'), null);
  await db.query("update public.file_marks set beat_at = now() - interval '6 minutes', tries = 3");
  check('three tries and no life: a make closes it and goes ahead', [await makes('matt', nj), (await row(half.id)).status], ['ok', 'failed']); await db.exec('delete from public.piece_requests');
  const old = await mark('matt'); await db.query("update public.file_marks set asked_at = now() - interval '61 minutes' where id = $1", [old.id]);
  check('an hour unstarted: the next ask closes it and goes ahead', [ok(await mark('admin')), (await row(old.id)).status], ['ok', 'failed']);
  check('a failure says why, and only a working one can fail', [await call('helper', 'fail_file_mark', [old.id, 'x']), await (async () => { const c = await call('helper', 'claim_file_mark'); return [await call('helper', 'fail_file_mark', [c.id, 'It was open on a computer.']), (await row(c.id)).error]; })()], [false, [true, 'It was open on a computer.']]);

  /* ---------- 0103: the name they saw, and one the office computer left half done ---------- */
  await wipe();
  const named = await mark('opsnj', { label: ' 1 Sample Ln ' });
  check('the name they saw is kept; a page that sends none is served; one far too long isn\'t', [(await row(named.id)).label, await (async () => { await wipe(); return (await row((await mark('opsnj')).id)).label; })(), await (async () => { await wipe(); return mark('opsnj', { label: 'x'.repeat(121) }); })()], ['1 Sample Ln', null, 'bad value']);
  await wipe(); const stop = await mark('opsnj'); await call('helper', 'claim_file_mark'); await call('helper', 'note_file_mark', [stop.id, { a: 1 }]);
  const fresh = await call('opsnj', 'cancel_file_mark', [stop.id]); await db.query("update public.file_marks set beat_at = now() - interval '6 minutes'");
  check('half done and quiet for five minutes: whoever asked can end it, nobody else, and not while it is worked on', [fresh, await call('admin', 'cancel_file_mark', [stop.id]), await call('opsnj', 'cancel_file_mark', [stop.id]), (await row(stop.id)).status, (await row(stop.id)).error], [false, false, true, 'failed', 'Stopped partway. Some files may have moved: look in the folder and its Archive.']);
  check('then the app stops too, and the listing is free', [await call('helper', 'note_file_mark', [stop.id, null]), ok(await mark('admin'))], [false, 'ok']);

  /* ---------- the undo ---------- */
  {
    let err = null; for (const l of fs.readdirSync(UNDO).filter(x => x > file.slice(0, 4) + '_undo.sql').sort().reverse()) await db.exec(fs.readFileSync(path.join(UNDO, l), 'utf8'));   // the later ones call this one's functions, so they go back first
    const undo = fs.readFileSync(path.join(UNDO, file.slice(0, 4) + '_undo.sql'), 'utf8');
    try { await db.exec(undo); await db.exec(undo); } catch (e) { err = e.message; }
    const left = await q("select (select count(*)::int from pg_proc where proname like '%file_mark%' or proname in ('mark_files', 'may_mark_files', 'may_mark_files_as', 'piece_requests_marks', 'folder_also', 'folder_also_of')) f, to_regclass('public.file_marks') t");
    check('the undo runs, twice, and leaves nothing behind but the records', [err, left[0].f, left[0].t, 'marks' in (await call('helper', 'helper_look')), await makes('matt', nj), (await q("select output ->> 'via' v from public.documents where property_id = $1", [nj]))[0].v], [null, 0, null, false, 'ok', 'added']);
    try { await db.exec(sqlOf(file)); } catch (e) { err = e.message; }
    await db.exec('delete from public.piece_requests'); check('and the migration can run again after it', [err, ok(await mark('matt'))], [null, 'ok']);
  }

  console.log(pass + ' passed, ' + failures.length + ' failed');
  failures.forEach(f => console.log('  FAIL ' + f));
  process.exit(failures.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
