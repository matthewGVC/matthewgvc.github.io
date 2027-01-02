/* A price change and a contract price in the database: ask_price(), contract_price(), who reads a contract price's row, and their undo, in a local
   Postgres with every migration on it. The rules' other half is test-price-fix.js. Nothing live is read; every figure is made up.
     node scripts/test-price-db.js */
'use strict';
const fs = require('fs'), path = require('path'), { PGlite } = require('@electric-sql/pglite');
const P = require('../assets/js/price-fix.js'), DIR = path.join(__dirname, '../supabase/migrations'), read = f => fs.readFileSync(f, 'utf8');
let pass = 0; const failures = [];
const check = (name, got, want) => { const g = JSON.stringify(got), w = JSON.stringify(want); if (g === w) pass++; else failures.push(name + '\n      expected ' + w + '\n      got      ' + g); };
const CUR = P.ASANA.current, ORI = P.ASANA.original;

(async () => {
  const db = new PGlite(), id = {}; await db.exec(read(path.join(__dirname, 'test-locks-db.js')).match(/const STUBS = `([\s\S]*?)`;/)[1]);
  const PEOPLE = { matthew: ['owner'], helper: ['helper'], admin: ['admin'], opsnj: ['ops', ['NJ', 'FL']], opsnyc: ['ops', ['NYC']], mktg: ['marketing'], agent: ['team', ['NYC']], site: ['site'], tv: ['tv'], shared: ['shared'] };
  const roles = (await db.exec('select 1')) && Object.keys(PEOPLE);
  for (const k of roles) id[k] = (await db.query('insert into auth.users (email, email_confirmed_at) values ($1, now()) returning id', [k + '@gvcrealestateteam.com'])).rows[0].id;
  const files = fs.readdirSync(DIR).filter(f => /^\d{4}_.*\.sql$/.test(f)).sort(); for (const f of files) await db.exec(read(path.join(DIR, f)));
  const file = files.find(f => /_prices\.sql$/.test(f)), SQL = read(path.join(DIR, file)), UNDO = read(path.join(__dirname, '../supabase/undo/' + file.slice(0, 4) + '_undo.sql'));
  const known = (await db.query("select pg_get_constraintdef(oid) d from pg_constraint where conrelid = 'public.members'::regclass and contype = 'c'")).rows.map(r => r.d).join(' ');
  const real = roles.filter(k => known.indexOf("'" + PEOPLE[k][0] + "'") !== -1), strangers = roles.filter(k => real.indexOf(k) === -1);   // a role the table doesn't know stays a sign-in with no place on the team
  for (const k of real) await db.query("insert into public.members (user_id, name, initials, role, markets, active) values ($1, $2, 'XX', $3, $4, true) on conflict (user_id) do update set role = excluded.role, markets = excluded.markets, name = excluded.name, active = true", [id[k], k, PEOPLE[k][0], PEOPLE[k][1] || null]);
  if (strangers.length) await db.query('delete from public.members where user_id = any ($1::uuid[])', [strangers.map(k => id[k])]);
  check('the office screens\' sign-in is nobody on the team', strangers, ['tv']);
  const sw = (kind, detail, at) => db.query("insert into public.sync_state (kind, checked_at, ok, detail) values ($1, now() - $3::interval, true, $2) on conflict (kind) do update set checked_at = excluded.checked_at, ok = true, detail = excluded.detail", [kind, detail, at || '0 minutes']);
  await sw('fix-write', 'on:NYC,NJ,FL'); await sw('stage-write', 'on+back'); await sw('name-write', 'on:NYC,NJ,FL');
  const dev = (await db.query("insert into public.dev_projects (slug, label) values ('s-dev', 'S Dev') returning id")).rows[0].id;

  let n = 0;
  const home = async (o, f, a) => { n++; const r = Object.assign({ slug: 'h' + n, label: '7 Made Up - 2', market: 'NYC', stage: 'Live', kind: 'sale', asana_gid: 'g' + n }, o);
    r.asana = JSON.stringify(Object.assign({ gid: r.asana_gid, name: '7 Made Up - 2', section: 'Active', fields: Object.assign({ 'Sale/Rent': 'For Sale', [CUR]: 2000000, [ORI]: 2100000, '🗓️ CC Date': null }, f) }, a)); const k = Object.keys(r);
    return (await db.query('insert into public.properties (' + k.join() + ') values (' + k.map((_, i) => '$' + (i + 1)).join() + ') returning id', k.map(x => r[x]))).rows[0].id; };
  const as = async (who, sql, args, all) => {
    await db.exec('begin; set local role ' + (who === 'anon' ? 'anon' : 'authenticated')); await db.query("select set_config('request.jwt.claim.sub', $1, true)", [id[who] || '']);
    try { const r = (await db.query(sql, args)).rows; await db.exec('commit'); return all ? r : r[0].r; } catch (e) { await db.exec('rollback'); return e.message; }
  };
  const rowOf = async pid => (await db.query('select * from public.properties where id = $1', [pid])).rows[0], clear = () => db.exec('delete from public.asana_writes');
  const ask = (who, pid, what, from, to) => as(who, 'select public.ask_price($1, $2, $3, $4) r', [pid, what, from, to]);
  const word = r => (r && typeof r === 'object' ? 'asked' : r), ok = async (...a) => word(await ask(...a)), cp = (who, pid) => as(who, 'select public.contract_price($1) r', [pid]);
  const end = (pid, status, o) => { o = o || {}; return db.query("update public.asana_writes set status = $2, error = $3, seen = $5::jsonb, asked_at = now() - $4::interval, done_at = now() - $4::interval where property_id = $1 and status in ('waiting', 'working')", [pid, status, o.error || null, o.ago || '1 minute', o.seen ? JSON.stringify(o.seen) : null]); };
  const stageLine = (pid, to, ago) => db.query("insert into public.changes (property_id, field, old_value, new_value, source, at) values ($1, 'stage', '\"x\"', $2::jsonb, 'Asana', now() - $3::interval)", [pid, JSON.stringify(to), ago || '0 minutes']);

  /* ---------- the switch ---------- */
  const h = await home(), deal = await home({ stage: 'In contract' });
  check('never on', await ok('matthew', h, 'current', 2000000, 1900000), 'switched off');
  await sw('price-write', 'off'); check('off', await ok('matthew', h, 'current', 2000000, 1900000), 'switched off');
  await sw('price-write', 'on:NYC,NJ,FL', '16 minutes'); check('not heard from', [await ok('matthew', h, 'current', 2000000, 1900000), await ok('matthew', deal, 'contract', null, 1900000)], ['switched off', 'switched off']);
  await sw('price-write', 'on:NJ'); check('on elsewhere', await ok('matthew', h, 'current', 2000000, 1900000), 'switched off');
  await sw('price-write', 'on:NYC,NJ,FL');

  /* ---------- who ---------- */
  for (const [pid, what, from] of [[h, 'current', 2000000], [deal, 'contract', null]]) {
    const got = {}; for (const w of roles.concat('anon')) { got[w] = await ok(w, pid, what, from, 1900000); await clear(); }
    check('who may save: ' + what, [got.matthew, got.admin, got.opsnyc, got.opsnj], ['asked', 'asked', 'asked', 'not your market']);
    check('and nobody else: ' + what, ['helper', 'mktg', 'agent', 'site', 'tv', 'shared', 'anon'].map(k => /^not allowed$|permission denied/.test(got[k])), Array(7).fill(true));
  }
  const a = await ask('opsnyc', h, 'current', 2000000, 1900000);
  check('the row', [a.field, a.asana_field, a.status, a.asked_by, a.task_gid, a.value.field, a.value.from, a.value.to, a.value.stage, a.change_id], ['price', CUR, 'waiting', 'opsnyc', 'g1', 'current', 2000000, 1900000, 'Live', null]);
  check('the page reads it as an ask', P.overlay([a], await rowOf(h), Date.now()), 1900000);
  const b = await ask('opsnyc', deal, 'contract', null, 1900000);
  check('a contract price\'s row', [b.field, b.asana_field, Object.keys(b.value).sort(), b.value.from, b.value.to, b.value.stage], ['contract', P.ASANA.contract, ['from', 'stage', 'to'], null, 1900000, 'In contract']);

  /* ---------- who reads a contract price ---------- */
  const sees = async who => { const r = await as(who, "select field from public.asana_writes where property_id = $1", [deal], true); return Array.isArray(r) ? r.length : 0; }, reads = async who => { const r = await cp(who, deal); return !!(r && typeof r === 'object'); };
  for (const st of ['waiting', 'done', 'failed']) {
    if (st !== 'waiting') await db.query("update public.asana_writes set status = $2, seen = '{\"v\": 1234567}', error = $3, done_at = now() where property_id = $1", [deal, st, st === 'failed' ? P.SAY.changed : null]);
    const rows = {}, fn = {}; for (const w of roles.concat('anon')) { rows[w] = await sees(w); fn[w] = await reads(w); }
    check('the rows, ' + st, rows, Object.assign(Object.fromEntries(roles.concat('anon').map(k => [k, 0])), { matthew: 1, admin: 1, opsnyc: 1, helper: 1 }));
    check('the function, ' + st, fn, Object.assign(Object.fromEntries(roles.concat('anon').map(k => [k, false])), { matthew: true, admin: true, opsnyc: true }));
  }
  check('an asking price\'s row is the team\'s', [(await as('mktg', 'select field from public.asana_writes where property_id = $1', [h], true)).length], [1]);
  check('the app can still take one', (await as('helper', "update public.asana_writes set status = 'working' where property_id = $1 returning id", [deal], true)).length, 1);
  check('nothing in the log of changes', (await db.query('select count(*)::int c from public.changes where property_id = any ($1::uuid[])', [[h, deal]])).rows[0].c, 0);
  await clear();

  /* ---------- which listings and which field: the page's own rule ---------- */
  const R = { 'Sale/Rent': 'For Rent' }, cases = { ordinary: [{}], pitch: [{ stage: 'Pitch' }], 'a pitch, original only': [{ stage: 'Pitch' }, { [CUR]: null }], 'prep, 0': [{ stage: 'Prep' }, { [CUR]: 0 }], 'active, blank': [{}, { [CUR]: null }], accepted: [{ stage: 'Accepted offer' }], contract: [{ stage: 'In contract' }], sold: [{ stage: 'Sold' }],
    rented: [{ stage: 'Rented', kind: 'rental' }, R], off: [{ stage: 'Off market' }], archived: [{ stage: 'Archived' }], purchase: [{ side: 'buy' }], gone: [{}, {}, { gone: '2027-01-01' }], duplicate: [{}, {}, { name: '7 Made Up - 2 [Duplicate]' }], 'another task': [{}, {}, { gid: 'x' }], 'no task': [{ asana_gid: null }],
    'a development\'s home': [{ dev_project_id: dev }], 'being built': [{ dev_project_id: dev, stage: 'Prep' }, {}, { section: '🏗️TJ New Dev' }], 'being built, no section': [{ dev_project_id: dev, stage: 'Prep' }, {}, { section: null }], rental: [{ kind: 'rental' }, R], 'rental in a deal': [{ kind: 'rental', stage: 'In contract' }, R], 'a rental by name': [{ kind: 'rental' }, { 'Sale/Rent': null }, { name: '7 Made Up - 2 (Rental)' }],
    both: [{ stage: 'In contract' }, { 'Sale/Rent': 'For Sale or Rent' }], 'both, by name': [{ kind: 'rental' }, { 'Sale/Rent': 'For Sale or Rent' }, { name: '7 Made Up - 2 (Rental)' }], blank: [{ stage: 'In contract' }, { 'Sale/Rent': null }], 'the other kind': [{ stage: 'In contract' }, R], 'the other kind, a rental': [{ kind: 'rental' }], 'no kind here': [{ kind: null }] };
  for (const k of Object.keys(cases)) {
    let pid; try { pid = await home(...cases[k]); } catch (e) { if (k !== 'no kind here') throw e; continue; }
    const row = await rowOf(pid), want = P.fits(row).ok, fld = P.fieldFor(row), other = fld === 'current' ? 'original' : 'current';
    check('asking: ' + k, (await ok('matthew', pid, fld || 'current', fld ? P.held(row, fld) : 2000000, 1900000)) === 'asked', want); await clear();
    if (want) check('not the other field: ' + k, await ok('matthew', pid, other, P.held(row, other), 1900000), 'moved');
    check('contract: ' + k, (await ok('matthew', pid, 'contract', null, 1900000)) === 'asked', P.fitsContract(row)); await clear();
  }
  { const pid = await home(); await db.query("update public.properties set asana = asana #- array['fields', $2::text] where id = $1", [pid, CUR]); check('no such field', await ok('matthew', pid, 'current', null, 1900000), 'no field'); }

  /* ---------- the price ---------- */
  const s = await home(), t = (from, to, what) => ok('matthew', s, what || 'current', from, to);
  check('what it can\'t be', [await t(2000000, 499), await t(2000000, 500000001), await t(2000000, 1900000.5), await t(2000000, null), await t(2000000, 2000000), await t(-1, 1900000), await t(2000000, 1900000, 'rent'), await ok('matthew', s, null, 2000000, 1900000)], Array(8).fill('bad value'));
  check('the ends are allowed', [await t(2000000, 500), (await clear(), await t(2000000, 500000000))], ['asked', 'asked']); await clear();
  check('not what the page saw', [await t(1950000, 1900000), await t(null, 1900000)], ['changed', 'changed']);
  await t(2000000, 1900000); await end(s, 'done'); check('another figure than our own save', await t(1870000, 1800000), 'changed'); check('from our own save, not read back', await t(1900000, 1800000), 'asked');
  await clear(); await t(2000000, 1900000); await end(s, 'done', { ago: '11 minutes' }); check('ten minutes of it', await t(1900000, 1800000), 'changed'); await clear();
  await db.query("insert into public.asana_writes (property_id, task_gid, field, asana_field, value, status, done_at) select id, asana_gid, 'price', 'x', '1900000', 'done', now() from public.properties where id = $1", [s]); check('an older kind of row is no save of ours', await t(1900000, 1800000), 'changed'); await clear();

  /* ---------- one at a time ---------- */
  const d = await home({ stage: 'In contract' }), fix = pid => as('matthew', 'select public.ask_fix($1, $2::jsonb) r', [pid, JSON.stringify({ ccOn: { from: null, to: '2027-03-01' } })]).then(word);
  await ok('matthew', d, 'current', 2000000, 1900000);
  check('a second, of either kind', [await ok('opsnyc', d, 'current', 2000000, 1800000), await ok('opsnyc', d, 'contract', null, 1800000), await fix(d)], ['busy', 'busy', 'busy with the price']);
  await db.exec("update public.asana_writes set status = 'working'"); check('half-done is the same', await ok('opsnyc', d, 'contract', null, 1800000), 'busy'); await clear();
  await ok('matthew', d, 'contract', null, 1900000); check('the other way', [await ok('opsnyc', d, 'current', 2000000, 1800000), await fix(d)], ['busy', 'busy with the contract']); await clear();
  await fix(d); check('dates on their way', [await ok('matthew', d, 'current', 2000000, 1900000), await ok('matthew', d, 'contract', null, 1900000)], ['busy with the fix', 'busy with the fix']); await clear();
  await ok('matthew', d, 'contract', null, 1900000); await db.exec("update public.asana_writes set asked_at = now() - interval '11 minutes'"); await ok('matthew', d, 'contract', null, 1850000);
  check('one that never went is replaced', (await db.query('select status, error from public.asana_writes order by asked_at')).rows.map(r => [r.status, r.error]), [['failed', 'Replaced'], ['waiting', null]]);
  check('and is never offered', (await cp('matthew', d)).tried.to, 1850000); await clear();
  for (let i = 0; i < 20; i++) { await ok('opsnyc', d, i % 2 ? 'contract' : 'current', i % 2 ? null : 2000000, 1900000); await end(d, 'failed', { error: P.SAY.cap }); }
  check('twenty an hour, the two together, for one person', [await ok('opsnyc', d, 'contract', null, 1900000), await ok('matthew', d, 'contract', null, 1900000)], ['too many', 'asked']); await clear();

  /* ---------- what a contract price says, and when it is an older deal's ---------- */
  const line = async pid => { const r = await cp('opsnyc', pid); return [r.last && r.last.to, r.tried && [r.tried.to, r.tried.status], r.older]; };
  const c = await home({ stage: 'In contract' });
  check('nothing', await line(c), [null, null, false]);
  await ok('opsnyc', c, 'contract', null, 1900000); check('on its way', await line(c), [null, [1900000, 'waiting'], false]);
  await end(c, 'done', { ago: '50 minutes' }); const r1 = await cp('matthew', c); check('saved, by whom and when', [r1.last.to, r1.last.by, Date.now() - Date.parse(r1.last.at) > 45 * 60000, r1.tried], [1900000, 'opsnyc', true, null]);
  await ok('opsnyc', c, 'contract', 1900000, 1950000); await end(c, 'failed', { error: P.SAY.changed, seen: { v: 1870000 }, ago: '40 minutes' });
  check('a newer try beside it, with what Asana had', [await line(c), (await cp('matthew', c)).tried.seen], [[1900000, [1950000, 'failed'], false], { v: 1870000 }]);
  await ok('opsnyc', c, 'contract', 1870000, 1950000); await end(c, 'done', { ago: '30 minutes' }); check('a later save ends the try', await line(c), [1950000, null, false]);
  for (const st of ['Accepted offer', 'In contract', 'Sold']) { await stageLine(c, st); check('kept at ' + st, await line(c), [1950000, null, false]); }
  for (const st of ['Pitch', 'Prep', 'Live', 'Off market']) { const x = await home({ stage: 'In contract' }); await ok('opsnyc', x, 'contract', null, 1900000); await end(x, 'done', { ago: '20 minutes' }); await stageLine(x, st, '10 minutes'); check('an older deal\'s after ' + st, await line(x), [null, null, true]);
    await ok('opsnyc', x, 'contract', null, 1800000); check('and a new one is the new deal\'s', await line(x), [null, [1800000, 'waiting'], true]); }
  { const day = n => new Date(Date.now() - n * 86400000).toLocaleDateString('en-CA', { timeZone: 'America/New_York' }), ao = async (x, d) => db.query("update public.properties set asana = jsonb_set(asana, '{fields,🗓️ AO Date}', to_jsonb($2::text)) where id = $1", [x, d]);
    const x = await home({ stage: 'In contract' }); await ok('opsnyc', x, 'contract', null, 1900000); await end(x, 'done', { ago: '5 days' });
    const got = []; for (const d of [day(5), day(20), day(-3), 'soon', day(2)]) { await ao(x, d); got.push(await line(x)); }
    check('the offer\'s day: the same or earlier keeps the price, one still to come or no day at all too; a later one is a new deal\'s', got, [[1900000, null, false], [1900000, null, false], [1900000, null, false], [1900000, null, false], [null, null, true]]);
    const y = await home({ stage: 'In contract' }); await ok('opsnyc', y, 'contract', null, 1900000); await end(y, 'done', { ago: '20 minutes' });
    await db.query("insert into public.changes (property_id, field, old_value, new_value, source, at) values ($1, 'stage', '\"In contract\"', '\"Accepted offer\"', 'Asana', now() - interval '10 minutes')", [y]);
    check('back from In contract to Accepted offer: an older deal\'s', await line(y), [null, null, true]);
    for (const [st, mins, want] of [['In contract', 15, [1900000, null, false]], ['Sold', 15, [1900000, null, false]], ['In contract', 200, [null, null, true]]]) {
      const z = await home({ stage: 'Accepted offer' }); await ok('opsnyc', z, 'contract', null, 1900000); await end(z, 'done', { ago: '5 hours' }); await stageLine(z, st, (mins + 10) + ' minutes');
      await db.query("insert into public.changes (property_id, field, old_value, new_value, source, at) values ($1, 'stage', $2::jsonb, '\"Accepted offer\"', 'Asana', now() - interval '10 minutes')", [z, JSON.stringify(st)]);
      check('back to Accepted offer after ' + mins + ' minutes at ' + st + (mins < 120 ? ': a wrong move put right, the price stays' : ': an older deal\'s'), await line(z), want); }
    for (const [was, to, mins, want] of [['In contract', 'Accepted offer', 5, [1900000, null, false]], ['Accepted offer', 'Live', 5, [1900000, null, false]], ['Sold', 'Off market', 5, [1900000, null, false]], ['In contract', 'Accepted offer', 150, [null, null, true]], ['Accepted offer', 'Live', 150, [null, null, true]]]) {
      const z = await home({ stage: was }), put = (a, b, ago) => db.query("insert into public.changes (property_id, field, old_value, new_value, source, at) values ($1, 'stage', $2::jsonb, $3::jsonb, 'Asana', now() - $4::interval)", [z, JSON.stringify(a), JSON.stringify(b), ago + ' minutes']);
      await ok('opsnyc', z, 'contract', null, 1900000); await end(z, 'done', { ago: '5 hours' }); await put(was, to, mins + 10); await put(to, was, 10);
      check(was + ' to ' + to + ' and back after ' + mins + ' minutes' + (mins < 120 ? ': the price stays' : ': an older deal\'s'), await line(z), want); } }
  check('a fix of any length is not stored', await db.query("insert into public.asana_writes (property_id, task_gid, field, asana_field, value) values ($1, 'g', 'fix', 'x', jsonb_build_object('listingUrl', repeat('a', 2000)))", [c]).then(() => 'stored', e => /asana_writes_fix_length/.test(e.message)), true);
  for (const [e, older] of [[P.SAY.cap, false], [P.SAY.maybe, true], [P.SAY.unsure, true]]) { const x = await home({ stage: 'In contract' }); await ok('opsnyc', x, 'contract', null, 1900000); await end(x, 'failed', { error: e, seen: { v: 1 }, ago: '20 minutes' }); await stageLine(x, 'Live', '10 minutes'); check('an older try, its figure never shown: ' + e, await line(x), [null, null, older]); }
  await db.query("update public.properties set asana_gid = 'other', asana = asana || '{\"gid\":\"other\"}' where id = $1", [c]); check('on another task', await line(c), [null, null, false]);
  check('a listing that isn\'t there', await cp('matthew', '00000000-0000-0000-0000-000000000000'), null);

  /* ---------- run again, and the way back ---------- */
  { const n7 = files.find(f => /_small_rules\.sql$/.test(f)), S7 = read(path.join(DIR, n7)), U7 = read(path.join(__dirname, '../supabase/undo/' + n7.slice(0, 4) + '_undo.sql')), fn = async () => (await db.query("select replace(prosrc, chr(13), '') s from pg_proc where proname = 'contract_price'")).rows[0].s, now = await fn();
    await db.exec(S7); const again = await fn(); await db.exec(U7); await db.exec(U7); const back = await fn(), was = SQL.replace(/\r/g, '').match(/contract_price\(p_property uuid\) returns jsonb[\s\S]*?as \$\$([\s\S]*?)\$\$/)[1];
    check('0107 twice, its way back twice, and on again', [again === now, back === was, (await db.query("select count(*)::int c from pg_constraint where conname = 'asana_writes_fix_length'")).rows[0].c], [true, true, 0]); await db.exec(S7); check('...on again', await fn() === now, true); }
  await db.exec(SQL); await clear(); check('run twice', await ok('opsnyc', d, 'contract', null, 1900000), 'asked');
  await ok('opsnyc', h, 'current', 2000000, 1900000); await db.query("update public.asana_writes set status = 'working' where property_id = $1", [h]);
  const trigger = async () => (await db.query("select prosrc from pg_proc where proname = 'one_ask_at_a_time'")).rows[0].prosrc.replace(/\s+/g, ' ');
  await db.exec(UNDO);
  check('undone: nothing left on its way', (await db.query('select field, status, error from public.asana_writes order by field')).rows, [{ field: 'contract', status: 'failed', error: 'Replaced' }, { field: 'price', status: 'failed', error: P.SAY.unsure }]);
  check('undone: no function and no switch', [/does not exist/.test(await ok('matthew', h, 'current', 2000000, 1900000)), /does not exist/.test(await cp('matthew', d)), (await db.query("select count(*)::int c from public.sync_state where kind = 'price-write'")).rows[0].c], [true, true, 0]);
  check('undone: an agent still can\'t read the old rows', [(await as('agent', 'select id from public.asana_writes where field = $1', ['contract'], true)).length, (await as('opsnyc', 'select id from public.asana_writes where field = $1', ['contract'], true)).length], [0, 1]);
  const old = read(path.join(DIR, files.find(f => /_fix_address\.sql$/.test(f)))).match(/one_ask_at_a_time\(\) returns trigger[\s\S]*?as \$\$([\s\S]*?)\$\$/)[1].replace(/\s+/g, ' ');
  check('undone: one at a time as it was', await trigger(), old);
  await db.exec(UNDO); await db.exec(SQL); await sw('price-write', 'on:NYC,NJ,FL'); check('and on again', await ok('matthew', d, 'current', 2000000, 1900000), 'asked');

  console.log(failures.length ? 'FAIL\n  ' + failures.join('\n  ') : 'ok'); console.log(pass + ' passed, ' + failures.length + ' failed'); process.exit(failures.length ? 1 : 0);
})().catch(e => { console.error('FAIL', e); process.exit(1); });
