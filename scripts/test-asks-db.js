/* ============================================================
   Ask for a piece, and showsheets made by ops, the database half (migration *_ask_for_a_piece.sql), in a local Postgres (PGlite): every
   migration runs twice, then the rules are tried as each person.
     - a make: who may ask the app for which piece, on which listing; the list they saw; the cap; asked again when the app picks it up
     - an ask: who may ask on which job, the same press twice, the same thing twice, the cap
     - working one: take, back, done, can't do, cancel, and by whom
     - reading: the table, and a job's asks with its pitch's and its development's; people who have left
     - the undo

   Plain Node:  node scripts/test-asks-db.js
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
  const file = fs.readdirSync(DIR).filter(f => /^\d{4}_ask_for_a_piece\.sql$/.test(f))[0];
  if (!file) { console.error('no *_ask_for_a_piece.sql in supabase/migrations'); process.exit(1); }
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
  await member('agent', 'team', ['NJ']); await member('agent2', 'team', ['NJ']); await member('site', 'site', ['NJ']);
  const as = async (who, sql, params) => {
    if (who === 'anon') await db.exec("set role anon; select set_config('request.jwt.claim.sub', '', false);");
    else { await db.query("select set_config('request.jwt.claim.sub', $1, false)", [id[who]]); await db.exec('set role authenticated'); }
    try { return await db.query(sql, params); } finally { await db.exec("reset role; select set_config('request.jwt.claim.sub', '', false);"); }
  };
  let n = 0;
  const mk = async o => (await q(`insert into public.properties (slug, label, market, stage, stage_source, side, kind, drive_folder) values ($1, $1, $2, $3, 'Asana', $4, $5, $6) returning id`,
    ['as-' + (++n), o.market || 'NJ', o.stage || 'Live', o.side || 'list', o.kind || 'sale', o.folder === undefined ? 'GVC - New Jersey/' + n : o.folder]))[0].id;
  const nj = await mk({}), ny = await mk({ market: 'NYC' });
  const ALL = ['matt', 'admin', 'mktg', 'opsnj', 'opsny', 'opsnone', 'agent', 'site', 'shared', 'helper', 'stranger', 'tv'];
  const call = async (who, fn, params) => { try { return (await as(who, 'select public.' + fn + '(' + (params || []).map((_, i) => '$' + (i + 1)).join(', ') + ') r', params || [])).rows[0].r; } catch (e) { return e.message; } };
  const tally = async f => { const o = {}; for (const w of ALL) o[w] = await f(w); return o; };
  const only = (yes, a, b) => { const o = {}; ALL.forEach(w => { o[w] = yes.indexOf(w) > -1 ? a : b; }); return o; };
  const active = (who, on) => db.query('update public.members set active = $2 where user_id = $1', [id[who], on]);

  /* ---------- A. a make ---------- */
  const wipeR = () => db.exec('delete from public.piece_requests'), SEEN = [F(1, 'Old.pdf')], KEPT = SEEN.map(f => ({ id: f.id }));
  const make = async (who, o) => { o = Object.assign({ p: nj, tool: 'showsheet', seen: SEEN }, o);
    try { await as(who, 'insert into public.piece_requests (property_id, pitch_id, tool, seen) values ($1, $2, $3, $4)', [o.p, o.q || null, o.tool, o.seen === null ? null : JSON.stringify(o.seen)]); return 'ok'; }
    catch (e) { return /row-level security/.test(e.message) ? 'no' : e.message; } };
  const once = async (who, o) => { await wipeR(); const r = await make(who, o); await wipeR(); return r; };
  check('a showsheet in New Jersey: the owner and its own ops manager', await tally(w => once(w)), only(['matt', 'opsnj'], 'ok', 'no'));
  check('and in New York', await tally(w => once(w, { p: ny })), only(['matt', 'opsny'], 'ok', 'no'));
  const tools = {}; for (const t of ['showsheet', 'brochure', 'postcard-listed', 'postcard-sold', 'signage']) tools[t] = [await once('matt', { tool: t }), await once('opsnj', { tool: t })];
  check('every other piece stays the owner\'s', tools, { showsheet: ['ok', 'ok'], brochure: ['ok', 'no'], 'postcard-listed': ['ok', 'no'], 'postcard-sold': ['ok', 'no'], signage: ['ok', 'no'] });
  const st = {}; for (const s of ['In prep', 'Live', 'Archived', 'Sold', 'Rented', 'Off market']) { try { st[s] = await once('opsnj', { p: await mk({ stage: s }) }); } catch (e) { st[s] = e.message; } }
  check('by stage', [st.Live, st.Archived, st.Sold, st.Rented, st['Off market']], ['ok', 'no', 'no', 'no', 'no']);
  check('a buyer\'s deal, no folder, a rental', [await once('opsnj', { p: await mk({ side: 'buy' }) }), await once('opsnj', { p: await mk({ folder: '' }) }), await once('opsnj', { p: await mk({ kind: 'rental' }) })], ['no', 'no', 'ok']);
  const s1 = await mk({ folder: 'GVC - New Jersey/Same' }); await mk({ folder: 'gvc - new jersey\\same/' }); const s2 = await mk({ folder: 'GVC - New Jersey/Was' }); await mk({ folder: 'GVC - New Jersey/Was', stage: 'Sold' });
  check('a folder another live listing shares; one a sold listing had', [await once('opsnj', { p: s1 }), await once('opsnj', { p: s2 })], ['no', 'ok']);
  const pitch = async o => (await q('insert into public.pitches (slug, label, market, outcome, won_property_id) values ($1, $1, $2, $3, $4) returning id', ['pi-' + (++n), o.market || 'NJ', o.outcome || 'open', o.won || null]))[0].id;
  const pnj = await pitch({});
  check('a pitch: the owner\'s', [await once('matt', { p: null, q: pnj, tool: 'seller' }), await once('opsnj', { p: null, q: pnj, tool: 'showsheet' })], ['ok', 'no']);
  check('the list they saw: needed, may be empty, ids and names only', [await once('opsnj', { seen: null }), await once('opsnj', { seen: [] }), await once('opsnj', { seen: [{ id: 'x', name: 'a' }] }), await once('opsnj', { seen: Array.from({ length: 201 }, (_, i) => F(i)) }), await once('matt', { seen: null })], ['bad value', 'ok', 'bad value', 'bad value', 'ok']);
  await make('opsnj', { seen: [Object.assign({ path: 'C:/x' }, F(1, 'Old.pdf'))] });
  const r1 = (await q('select * from public.piece_requests'))[0];
  check('the row is the asker\'s, waiting, with the list, and no file\'s name in it: an agent can read it', [r1.asked_by === id.opsnj, r1.asked_name, r1.status, r1.seen, (await as('agent', 'select seen from public.piece_requests')).rows[0].seen], [true, 'opsnj', 'waiting', KEPT, KEPT]);
  check('the app asks again: still allowed', await call('helper', 'may_make_piece_for', [r1.id]), true);
  await db.query("update public.piece_requests set asked_at = now() - interval '90 seconds' where id = $1", [r1.id]);
  const age = await call('helper', 'piece_request_age', [r1.id]);
  check('how long ago it was pressed, for the app alone; none that isn\'t there', [typeof age, age >= 90 && age < 120, await call('helper', 'piece_request_age', [nj]), await call('matt', 'piece_request_age', [r1.id]), /permission denied/.test(await call('anon', 'piece_request_age', [r1.id]))], ['number', true, null, NO, true]);
  check('nobody else may ask that', [await call('opsnj', 'may_make_piece_for', [r1.id]), await call('matt', 'may_make_piece_for', [r1.id])], [NO, NO]);
  await db.query("update public.properties set stage = 'Sold' where id = $1", [nj]); const sold = await call('helper', 'may_make_piece_for', [r1.id]);
  await db.query("update public.properties set stage = 'Live' where id = $1", [nj]); await active('opsnj', false); const left0 = await call('helper', 'may_make_piece_for', [r1.id]); await active('opsnj', true);
  check('sold since, or the asker has left: no; a request that isn\'t there: no', [sold, left0, await call('helper', 'may_make_piece_for', [nj])], [false, false, false]);
  check('the inner function is nobody\'s to call', /permission denied/.test(await call('matt', 'may_make_piece_as', [id.matt, nj, null, 'showsheet'])), true);
  const seenAt = async s => { await as('helper', 'update public.piece_requests set status = $1', [s]); return (await q('select seen from public.piece_requests'))[0].seen; };
  check('the list stays while it is worked on, and goes when it ends', [await seenAt('working'), await seenAt('waiting'), await seenAt('failed')], [KEPT, KEPT, null]);
  await wipeR(); await make('opsnj'); check('and when it is done', await seenAt('done'), null);
  await wipeR(); await db.query("insert into public.piece_requests (property_id, tool, status, asked_by) select $1, 'showsheet', 'done', $2 from generate_series(1, 30)", [nj, id.opsnj]);
  await db.query("insert into public.piece_requests (property_id, tool, status, asked_by) select $1, 'showsheet', 'done', $2 from generate_series(1, 30)", [nj, id.matt]);
  check('thirty a day a person, the owner apart', [await make('opsnj'), await make('matt')], ['too many', 'ok']); await wipeR();

  /* ---------- B. asking ---------- */
  const uuid = () => require('crypto').randomUUID(), wipe = () => db.exec('delete from public.piece_asks'), day = async k => (await q("select to_char((now() at time zone 'America/New_York')::date + $1::int, 'YYYY-MM-DD') d", [k]))[0].d;
  const dev = async o => (await q('insert into public.dev_projects (slug, label, market, status, archived_at, house_listing_id) values ($1, $1, $2, $3, $4, $5) returning id', ['dv-' + (++n), o.market || 'NJ', o.status || 'active', o.archived ? new Date().toISOString() : null, o.house || null]))[0].id;
  const ask = async (who, o) => { o = Object.assign({ id: uuid(), p: nj, q: null, d: null, what: 'brochure', change: false, note: 'For the open house', by: null }, o); if (o.q || o.d) o.p = o.both ? o.p : null;
    return call(who, 'ask_piece', [o.id, o.p, o.q, o.d, o.what, o.change, o.note, o.by]); };
  const ok = r => (r && r.ask ? (r.already ? 'already' : 'ok') : r), ask1 = async (who, o) => { await wipe(); const r = ok(await ask(who, o)); await wipe(); return r; };
  const ANY = ['matt', 'admin', 'mktg'];
  const jobs = { live: { p: nj }, newyork: { p: ny }, sold: { p: await mk({ stage: 'Sold' }) }, pitch: { q: pnj }, pitchny: { q: await pitch({ market: 'NYC' }) }, pitchwon: { q: await pitch({ outcome: 'won' }) },
    dev: { d: await dev({}) }, devny: { d: await dev({ market: 'NYC' }) }, devdone: { d: await dev({ status: 'finished' }) }, devarch: { d: await dev({ archived: true }) } };
  const unit = await mk({ market: 'NYC', stage: 'Sold' }); await db.query('update public.properties set dev_project_id = $1 where id = $2', [jobs.dev.d, unit]); jobs.unit = { p: unit };
  const bought = await mk({ side: 'buy' }); await db.query('update public.properties set dev_project_id = $1 where id = $2', [jobs.dev.d, bought]); jobs.bought = { p: bought };   // our own purchase (0100)
  const who = { live: ['opsnj', 'agent'], newyork: ['opsny'], sold: ['opsnj'], pitch: ['opsnj', 'agent'], pitchny: ['opsny'], pitchwon: ['opsnj'], dev: ['opsnj', 'agent'], devny: ['opsny', 'agent'], devdone: ['opsnj'], devarch: ['opsnj'], unit: ['opsny', 'agent'], bought: ['opsnj'] };
  for (const k of Object.keys(jobs)) {
    check('who may ask: ' + k, await tally(w => ask1(w, jobs[k])), only(ANY.concat(who[k]), 'ok', NO));
    await wipe(); const a = await ask('matt', jobs[k]);
    check('and reads the job\'s asks: ' + k, await tally(async w => { const r = await call(w, 'asks_of', [jobs[k].p || null, jobs[k].q || null, jobs[k].d || null]); return Array.isArray(r) ? r.map(x => x.id === a.ask.id) : r; }), only(ANY.concat(who[k]), [true], []));
  }
  // the page's own rules (assets/js/who-sees.js) say the same, role by role
  const SEES = require('../assets/js/who-sees.js'), roleOf = {}, rowOf = async (t, x) => (await q('select * from public.' + t + ' where id = $1', [x]))[0];
  for (const w of ALL) { const m = (await q('select name, role, market, markets from public.members where user_id = $1 and active', [id[w]]))[0]; roleOf[w] = SEES.of(m || {}); }
  for (const k of Object.keys(jobs)) {
    const j = jobs[k], kind = j.p ? 'listing' : j.q ? 'pitch' : 'dev', row = await rowOf(j.p ? 'properties' : j.q ? 'pitches' : 'dev_projects', j.p || j.q || j.d);
    check('the page shows the button to the same people: ' + k, await tally(w => roleOf[w].mayAsk(kind, row)), only(ANY.concat(who[k]), true, false));
  }
  const sheets = { live: nj, newyork: ny, sold: jobs.sold.p, buyer: await mk({ side: 'buy' }), nofolder: await mk({ folder: '' }), rental: await mk({ kind: 'rental' }) };
  for (const k of Object.keys(sheets)) {
    const row = await rowOf('properties', sheets[k]);
    check('and Make showsheet to the same ops managers: ' + k, await tally(async w => (/^ops/.test(w) ? roleOf[w].mayMakeSheet(row) : null)), await tally(async w => (/^ops/.test(w) ? (await once(w, { p: sheets[k] })) === 'ok' : null)));
  }
  // what the database lets an agent open is what they may ask on
  const opens = async (t, x) => (await as('agent', 'select count(*)::int c from public.' + t + ' where id = $1', [x])).rows[0].c === 1;
  check('an agent\'s listings and pitches: the same ones they can read', [await opens('properties', nj), await opens('properties', ny), await opens('properties', jobs.sold.p), await opens('properties', unit), await opens('pitches', pnj), await opens('pitches', jobs.pitchny.q), await opens('pitches', jobs.pitchwon.q)], [true, false, false, true, true, false, false]);
  check('nobody signed in', [/permission denied/.test(await ask('anon')), /permission denied/.test(await call('anon', 'asks_of', [nj, null, null])), /permission denied/.test(await call('anon', 'work_piece_ask', [nj, 'take', null]))], [true, true, true]);
  check('one job, no more and no fewer', [await ask1('matt', { q: pnj, both: true }), await ask1('matt', { p: null }), await ask1('matt', { p: uuid() })], [NO, NO, NO]);
  check('the note', [await ask1('matt', { note: '' }), await ask1('matt', { note: ' \n\t ' }), await ask1('matt', { note: null }), await ask1('matt', { note: 'x'.repeat(500) }), await ask1('matt', { note: 'x'.repeat(501) })], ['bad value', 'bad value', 'bad value', 'ok', 'bad value']);
  check('the day it is needed', [await ask1('matt', { by: await day(0) }), await ask1('matt', { by: await day(-1) }), await ask1('matt', { by: await day(360) }), await ask1('matt', { by: await day(367) })], ['ok', 'bad value', 'ok', 'bad value']);
  check('what, and the id', [await ask1('matt', { what: 'lunch' }), await ask1('matt', { what: null }), await ask1('matt', { change: null }), await ask1('matt', { id: null })], ['bad value', 'bad value', 'bad value', 'bad value']);
  await wipe();
  const x1 = uuid(), a1 = await ask('agent', { id: x1, note: '  Two lines\nhere ' });
  check('the row: the asker\'s own name, the job\'s, open', [a1.ask.asked_name, a1.ask.asked_by === id.agent, a1.ask.job_name, a1.ask.note, a1.ask.status, a1.ask.change], ['agent', true, (await q('select label from public.properties where id = $1', [nj]))[0].label, 'Two lines\nhere', 'open', false]);
  check('the same press sent twice is one ask; its id is nobody else\'s to use', [ok(await ask('agent', { id: x1 })), await ask('matt', { id: x1 }), (await q('select count(*)::int c from public.piece_asks'))[0].c], ['ok', 'bad value', 1]);
  check('the same thing again is already asked; a change, another piece, another person is not', [(r => [ok(r), r.ask.id === x1])(await ask('agent')), ok(await ask('agent', { change: true })), ok(await ask('agent', { what: 'showsheet' })), ok(await ask('matt'))], [['already', true], 'ok', 'ok', 'ok']);
  check('"other" is never the same', [ok(await ask('agent', { what: 'other' })), ok(await ask('agent', { what: 'other' }))], ['ok', 'ok']);
  await call('matt', 'work_piece_ask', [x1, 'done', null]); check('once it has ended it can be asked for again', ok(await ask('agent')), 'ok');
  await wipe(); await db.query("insert into public.piece_asks (id, property_id, job_name, what, note, asked_by, asked_name) select gen_random_uuid(), $1, 'x', 'other', 'x', $2, 'x' from generate_series(1, 20)", [nj, id.agent]);
  check('twenty a day a person', [await ask('agent'), ok(await ask('agent2'))], ['too many', 'ok']);

  /* ---------- working one ---------- */
  const fresh = async w => { await wipe(); return (await ask(w || 'agent')).ask.id; }, work = async (w, x, a, t, s) => { s = s || (await q('select status, taken_name from public.piece_asks where id = $1', [x]))[0] || {}; const r = await call(w, 'work_piece_ask', [x, a, t === undefined ? null : t, s.status || null, s.taken_name || null]); return r && r.ask ? [r.ok, r.ask.status] : r; };
  for (const a of ['take', 'done', 'close']) check(a + ': the owner, admins and marketing', await tally(async w => work(w, await fresh(), a, 'We have no photos yet')), only(['matt', 'admin', 'mktg'], [true, { take: 'taken', done: 'done', close: 'closed' }[a]], NO));
  check('cancel: the asker alone', [await work('matt', await fresh(), 'cancel'), await work('agent2', await fresh(), 'cancel'), await work('agent', await fresh(), 'cancel'), await work('opsnj', await fresh('opsnj'), 'cancel')], [NO, NO, [true, 'cancelled'], [true, 'cancelled']]);
  let x = await fresh();
  check('take, by one person; then back, by either', [await work('mktg', x, 'take'), await work('matt', x, 'take'), (await q('select taken_name from public.piece_asks'))[0].taken_name, await work('matt', x, 'back'), (await q('select taken_name, taken_by, taken_at from public.piece_asks'))[0], await work('matt', x, 'back')],
    [[true, 'taken'], [false, 'taken'], 'mktg', [true, 'open'], { taken_name: null, taken_by: null, taken_at: null }, [false, 'open']]);
  await work('mktg', x, 'take'); check('a taken one can be cancelled, and is then over for everybody', [await work('agent', x, 'cancel'), await work('mktg', x, 'done'), await work('agent', x, 'cancel')], [[true, 'cancelled'], [false, 'cancelled'], [false, 'cancelled']]);
  x = await fresh(); check('can\'t do needs a reason, of 300 at most', [await work('matt', x, 'close'), await work('matt', x, 'close', ' \n'), await work('matt', x, 'close', 'x'.repeat(301)), await work('matt', x, 'close', ' No photos yet '), (await q('select answer, ended_name from public.piece_asks'))[0]], ['bad value', 'bad value', 'bad value', [true, 'closed'], { answer: 'No photos yet', ended_name: 'Matt Bloomfield' }]);
  check('nothing else is an action, and no such ask', [await work('matt', x, 'delete'), await work('matt', uuid(), 'take')], ['bad value', NO]);

  /* ---------- reading ---------- */
  await wipe(); await ask('agent'); await ask('opsnj'); await ask('matt', { p: ny });
  const reads = w => as(w, 'select count(*)::int c from public.piece_asks').then(r => r.rows[0].c);
  check('the table: all for the owner, admin, marketing and the app; anyone else their own', await tally(reads), { matt: 3, admin: 3, mktg: 3, opsnj: 1, opsny: 0, opsnone: 0, agent: 1, site: 0, shared: 0, helper: 3, stranger: 0, tv: 0 });
  const mine = (await q('select id from public.piece_asks where asked_by = $1', [id.agent]))[0].id;
  await db.query("update public.properties set stage = 'Sold' where id = $1", [nj]);
  check('sold since: the asker still reads theirs, and can cancel it, but not the job\'s', [await reads('agent'), await call('agent', 'asks_of', [nj, null, null]), await work('agent', mine, 'cancel')], [1, [], [true, 'cancelled']]);
  await db.query("update public.properties set stage = 'Live' where id = $1", [nj]);
  await wipe(); const gone = (await ask('agent')).ask.id; await active('agent', false);
  check('somebody who has left reads nothing and can do nothing', [await reads('agent'), await call('agent', 'asks_of', [nj, null, null]), await work('agent', gone, 'cancel'), await ask('agent')], [0, [], NO, NO]); await active('agent', true);
  for (const role of ['site', 'shared']) { await db.query('update public.members set role = $2 where user_id = $1', [id.agent, role]); check('nor somebody who is now ' + role, [await reads('agent'), await work('agent', gone, 'cancel'), await ask('agent')], [0, NO, NO]); }
  await db.query("update public.members set role = 'team' where user_id = $1", [id.agent]);
  const hand = []; for (const w of ['matt', 'agent', 'helper']) for (const s of ["update public.piece_asks set status = 'done'", 'delete from public.piece_asks', "insert into public.piece_asks (id, property_id, job_name, what, note, asked_name) values (gen_random_uuid(), '" + nj + "', 'x', 'other', 'x', 'x')"])
    hand.push(await as(w, s).then(() => 'did', e => /permission denied/.test(e.message) ? 'no' : e.message));
  check('nobody writes the table by hand', hand, Array(9).fill('no'));

  // a listing with the pitch it came from and the development whose house it is
  await wipe();
  const won = await pitch({ outcome: 'won', won: nj }), old = await pitch({ outcome: 'won' }), one = await dev({}), two = await dev({});
  await db.query('update public.properties set from_pitch_id = $1 where id = $2', [old, nj]);
  await ask('matt', { q: won }); await ask('matt', { q: old, what: 'photos' }); await ask('matt', { d: one }); await ask('matt', { d: two, what: 'photos' });
  const of = async (w, p, pi, d) => { const r = await call(w, 'asks_of', [p, pi, d]); return Array.isArray(r) ? r.length : r; };
  check('its pitch\'s asks, either way the two are linked; no development yet', [await of('agent', nj, null, null), await of('agent', null, won, null)], [2, 0]);
  await db.query('update public.dev_projects set house_listing_id = $1 where id = any($2)', [nj, [one, two]]); await mk({}); await db.query('update public.properties set dev_project_id = $1 where id = $2', [two, (await mk({}))]);
  check('linked after the ask: the development\'s too, with one home or two', await of('agent', nj, null, null), 4);
  check('one job under two records: the same request is already there, whichever it was made on', [ok(await ask('matt')), ok(await ask('matt', { what: 'photos' })), ok(await ask('matt', { q: won, what: 'photos' })), ok(await ask('matt', { d: two })), ok(await ask('agent', { q: null, what: 'video' })), ok(await ask('matt', { p: ny }))], ['already', 'already', 'already', 'already', 'ok', 'ok']);
  await db.exec("delete from public.piece_asks where what = 'video'");
  const last = (await ask('agent')).ask.id; await call('matt', 'work_piece_ask', [last, 'done', null]);
  check('open ones first, then the newest', (await call('agent', 'asks_of', [nj, null, null])).map(a => a.status), ['open', 'open', 'open', 'open', 'done']);
  // a page left open: nothing is done over what it hasn't shown, and one from before this says nothing of it
  const open0 = { status: 'open', taken_name: null };
  x = await fresh(); await work('mktg', x, 'take'); const over = {}; for (const a of ['back', 'done', 'close', 'take']) over[a] = await work('matt', x, a, a === 'close' ? 'no' : null, open0); over.cancel = await work('agent', x, 'cancel', null, open0);
  for (const a of ['back', 'done', 'close']) { const r = await call('matt', 'work_piece_ask', [x, a, a === 'close' ? 'no' : null]); over['old ' + a] = [r.ok, r.ask.status]; }
  check('pressed on a page that still shows it open: refused, and it stays the teammate\'s', [over, (await q('select taken_name from public.piece_asks where id = $1', [x]))[0].taken_name], [{ back: [false, 'taken'], done: [false, 'taken'], close: [false, 'taken'], take: [false, 'taken'], cancel: [false, 'taken'], 'old back': [false, 'taken'], 'old done': [false, 'taken'], 'old close': [false, 'taken'] }, 'mktg']);
  check('an old page on one of their own, or one nobody has', [(await call('mktg', 'work_piece_ask', [x, 'back', null])).ok, (await call('matt', 'work_piece_ask', [x, 'done', null])).ok], [true, true]);
  // a sign, and a home that is for sale and for rent
  check('no sign for a New York home, whatever the page', [await ask1('matt', { p: ny, what: 'signage' }), await ask1('matt', { q: jobs.pitchny.q, what: 'signage' }), await ask1('matt', { d: jobs.devny.d, what: 'signage' }), await ask1('matt', { what: 'signage' })], ['bad value', 'bad value', 'bad value', 'ok']);
  await wipe(); const both = [await mk({}), await mk({})]; await db.query("update public.properties set label = '9 Both St', kind = case when id = $1 then 'rental' else 'sale' end where id = any($2)", [both[1], both]);
  const names = []; for (const p of both) names.push((await ask('matt', { p })).ask.job_name); await db.query("update public.properties set label = '9 Alone St' where id = $1", [both[1]]); await wipe(); names.push((await ask('matt', { p: both[1] })).ask.job_name);
  check('for sale and for rent: the rental says so; a rental alone is only its name', names, ['9 Both St', '9 Both St, rental', '9 Alone St']);
  check('the helper function is nobody\'s to call', /permission denied/.test(await call('matt', 'may_ask_on', [nj, null, null])), true);

  /* ---------- the undo ---------- */
  {
    let err = null; const undo = fs.readFileSync(path.join(UNDO, file.slice(0, 4) + '_undo.sql'), 'utf8');
    await wipeR(); await make('opsnj'); await make('matt', { tool: 'brochure' });
    const later = files.filter(f => f > file && fs.existsSync(path.join(UNDO, f.slice(0, 4) + '_undo.sql')) && /piece_asks/.test(sqlOf(f))).reverse();   // what was built on it goes back first
    try { for (const f of later) await db.exec(fs.readFileSync(path.join(UNDO, f.slice(0, 4) + '_undo.sql'), 'utf8')); await db.exec(undo); await db.exec(undo); } catch (e) { err = e.message; }
    const left = await q("select (select count(*)::int from pg_proc where proname in ('piece_request_age', 'may_make_piece', 'may_make_piece_as', 'may_make_piece_for', 'piece_requests_ended', 'ask_piece', 'work_piece_ask', 'asks_of', 'may_ask_on')) f, to_regclass('public.piece_asks') t, (select count(*)::int from information_schema.columns where table_name = 'piece_requests' and column_name = 'seen') c");
    check('the undo runs, twice, and leaves nothing behind', [err, left[0]], [null, { f: 0, t: null, c: 0 }]);
    check('a waiting request of somebody else\'s is closed, the owner\'s is not', (await q('select tool, status from public.piece_requests order by tool')), [{ tool: 'brochure', status: 'waiting' }, { tool: 'showsheet', status: 'failed' }]);
    await wipeR(); const plain = w => as(w, "insert into public.piece_requests (property_id, tool) values ($1, 'showsheet')", [nj]).then(() => 'ok', e => /row-level/.test(e.message) ? 'no' : e.message);
    check('and only the owner may ask for a make again', [await plain('opsnj'), await plain('matt')], ['no', 'ok']); await wipeR();
    try { await db.exec(sqlOf(file)); } catch (e) { err = e.message; }
    check('and the migration can run again after it', [err, await once('opsnj'), ok(await ask('agent'))], [null, 'ok', 'ok']);
  }

  console.log(pass + ' passed, ' + failures.length + ' failed');
  failures.forEach(f => console.log('  FAIL ' + f));
  process.exit(failures.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
