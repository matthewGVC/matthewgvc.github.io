/* ============================================================
   A buyer's or a tenant's Asana task never gets behind a listing, in a local Postgres (PGlite), signed in as each role.
   Covers supabase/migrations/0091_buyer_tasks.sql and supabase/undo/0091_undo.sql, and that its five sides are those of
   assets/js/asana-map.js. Made-up rows only. `node scripts/run-tests.js test-buyer-tasks-db.js`
   ============================================================ */
'use strict';
const fs = require('fs'), path = require('path');
const { PGlite } = require('@electric-sql/pglite');
const DIR = path.join(__dirname, '..', 'supabase', 'migrations'), UNDO = path.join(__dirname, '..', 'supabase', 'undo', '0091_undo.sql');
const MAP = require('../assets/js/asana-map.js');
let pass = 0; const failures = [];
function check(name, got, want) { const g = JSON.stringify(got), w = JSON.stringify(want); if (g === w) pass++; else failures.push(name + '\n      expected ' + w + '\n      got      ' + g); }
const STUBS = fs.readFileSync(path.join(__dirname, 'test-locks-db.js'), 'utf8').match(/const STUBS = `([\s\S]*?)`;/)[1];
const PROJ = { NYC: '1209188026968555', NJ: '1209188026968552', FL: '1209188026968549' }, NAME = '7 Made Up Rd (Sample Client)';
const SIDES = ['List Side', 'List (Direct)', 'Direct', 'Both Sides', ' LANDLORD ', 'Buy Side', 'Buy (Direct)', 'Tenant', '', null, 'Odd', 'not list side'];

(async () => {
  const db = new PGlite(), D = '@gvcrealestateteam.com', id = {};
  await db.exec(STUBS);
  for (const k of ['matthew', 'helper', 'team']) id[k] = (await db.query('insert into auth.users (email, email_confirmed_at) values ($1, now()) returning id', [k + D])).rows[0].id;
  for (const f of fs.readdirSync(DIR).filter(f => /^\d{4}_.*\.sql$/.test(f)).sort()) await db.exec(fs.readFileSync(path.join(DIR, f), 'utf8'));
  const SQL = fs.readFileSync(path.join(DIR, fs.readdirSync(DIR).find(f => /_buyer_tasks\.sql$/.test(f))), 'utf8');
  await db.exec(SQL);   // twice
  for (const [key, role, markets, active] of [['adm', 'admin', null], ['mkt', 'marketing', null], ['opsNj', 'ops', ['NJ', 'FL']], ['opsNy', 'ops', ['NYC']], ['agent', 'team', ['NJ']], ['site', 'site', ['NJ']], ['shared', 'shared', null], ['gone', 'admin', null, false]]) {
    id[key] = (await db.query('insert into auth.users (email, email_confirmed_at) values ($1, now()) returning id', [key + D])).rows[0].id;
    await db.query('insert into public.members (user_id, email, role, name, initials, active, markets) values ($1, $2, $3, $2, $4, $5, $6)', [id[key], key + D, role, 'X' + key[0], active !== false, markets]);
  }
  const ALL = ['matthew', 'adm', 'opsNj', 'opsNy', 'mkt', 'agent', 'site', 'shared', 'gone', 'nobody'];
  let seq = 0;
  const listing = async (side, gid, market) => (await db.query("insert into public.properties (slug, label, market, stage, side, core, asana_gid) values ($1, $1, $4, 'Live', $2, '{}', $3) returning id", ['l' + (++seq), side || 'list', gid || null, market || 'NJ'])).rows[0].id;
  const task = async (gid, side, market, kind) => { await db.query('insert into public.asana_tasks (gid, project_gid, kind, name, fields) values ($1, $2, $3, $4, $5)', [gid, PROJ[market || 'NJ'], kind || 'listing', NAME, { 'Deal Side': side }]); return gid; };
  async function as(who, sql, args) {
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [id[who] || '']);
    await db.exec('set role ' + (who === 'nobody' ? 'anon' : 'authenticated'));
    try { const r = await db.query(sql, args); return r.fields && r.fields.length ? r.rows : r.affectedRows; }
    catch (e) { return 'no: ' + e.message; }
    finally { await db.exec('reset role'); await db.query("select set_config('request.jwt.claim.sub', '', false)"); }
  }
  const each = async f => { const o = {}; for (const w of ALL) o[w] = await f(w); return o; };
  const answer = async (who, gid, ours) => { const r = await as(who, 'select public.answer_buy_side($1, $2)', [gid, ours]); return Array.isArray(r) ? 'ok' : r.replace(/^no: /, ''); };
  const said = async gid => (await db.query('select ours, answered_by from public.buy_side_answers where task_gid = $1', [gid])).rows;
  const link = (who, p, gid) => as(who, 'update public.properties set asana_gid = $2 where id = $1', [p, gid]);
  const CANT = /^no: That task can't be linked\./;

  // ---------- linking: every side, and every way ----------
  for (let i = 0; i < SIDES.length; i++) await task(String(100 + i), SIDES[i]);
  const may = async who => { const out = []; for (let i = 0; i < SIDES.length; i++) { const p = await listing(); if (await link(who, p, String(100 + i)) === 1) out.push(SIDES[i]); await db.query('delete from public.properties where id = $1', [p]); } return out; };
  const ours = SIDES.filter(s => MAP.isGvcListing({ fields: { 'Deal Side': s } }));
  check('the five sides are the page\'s own', ours.length, 5);
  check('the owner, an admin and ops link one of ours and nothing else', [await may('matthew'), await may('adm'), await may('opsNj')], [ours, ours, ours]);
  check('the desktop app, which has just read the task, is let through', (await may('helper')).length, SIDES.length);
  const p0 = await listing();
  check('a task the workspace has no copy of, or one that is no listing task, is refused in the same words', [CANT.test(await link('matthew', p0, '999')), CANT.test(await link('adm', p0, await task('998', 'List Side', 'NJ', 'dev'))), await link('adm', p0, '999') === await link('adm', p0, '105')], [true, true, true]);
  check('a refusal never says the name', /Sample|Made Up/.test(JSON.stringify([await link('matthew', p0, '105'), await link('opsNj', p0, '107'), await answer('mkt', '105', true), await answer('adm', '107', true)])), false);
  check('nobody else links anything', Object.entries(await each(async w => { await db.query('update public.properties set asana_gid = null where id = $1', [p0]); return link(w, p0, '100'); })).filter(x => x[1] === 1).map(x => x[0]), ['matthew', 'adm', 'opsNj']);
  await db.query('update public.properties set asana_gid = null where id = $1', [p0]);
  check('a new listing made with one is refused', CANT.test(await as('matthew', "insert into public.properties (slug, label, market, side, asana_gid, core) values ('n1', 'n1', 'NJ', 'list', '105', '{}')")), true);
  check('calling the new listing our purchase doesn\'t open it', CANT.test(await as('matthew', "insert into public.properties (slug, label, market, side, asana_gid, core) values ('n2', 'n2', 'NJ', 'buy', '105', '{}')")), true);
  check('the task\'s own half is refused too', [CANT.test(await as('matthew', 'update public.asana_tasks set property_id = $1 where gid = $2', [p0, '105'])), CANT.test(await as('opsNj', 'update public.asana_tasks set property_id = $1 where gid = $2', [p0, '107'])), await as('opsNj', 'update public.asana_tasks set property_id = $1 where gid = $2', [p0, '100'])], [true, true, 1]);
  check('unlinking, and setting one aside, still work', [await link('opsNj', p0, null), await as('opsNj', 'update public.asana_tasks set ignored = true where gid = $1', ['107'])], [1, 1]);
  const old = await listing('buy', '105'), was = await listing('list', '107');
  check('a listing already held by one can still be changed otherwise, and taken off it', [await as('matthew', "update public.properties set core = '{\"beds\": 2}' where id = $1", [old]), await as('adm', "update public.properties set core = '{\"beds\": 2}' where id = $1", [was]), await link('adm', was, null)], [1, 1, 1]);
  await db.query('update public.properties set asana_gid = null where id = $1', [old]);

  // ---------- nothing is sent to one from the listing it is behind ----------
  { const put = async (side, pside, o) => { o = o || {}; const gid = await task(String(700 + (++seq)), side), p = await listing(pside, gid); if (o.bare) await db.query("update public.asana_tasks set fields = '{}' where gid = $1", [gid]);
      const ch = o.change ? (await db.query("insert into public.changes (property_id, field, new_value, source) values ($1, 'note', '1', 'Asana') returning id", [p])).rows[0].id : null;
      let e = 'sent'; try { await db.query('insert into public.asana_writes (property_id, change_id, task_gid, field, asana_field, value, asked_by) values ($1, $2, $3, $4, $5, $6, $7)', [p, ch, o.task || gid, o.field || 'fix', 'x', '{}', o.by === undefined ? 'Someone' : o.by]); } catch (x) { e = x.message; }
      return [e, (await db.query('select count(*)::int n from public.asana_writes where property_id = $1', [p])).rows[0].n]; };
    const no = ['not this listing', 0], yes = ['sent', 1];
    const all = []; for (const s of SIDES) all.push((await put(s, 'list'))[1]);
    check('asked for from a listing: only when its task is on our side', all, SIDES.map(s => (ours.indexOf(s) !== -1 ? 1 : 0)));
    const kinds = []; for (const f of ['stage', 'fix', 'assign', 'comment', 'name']) kinds.push(await put('Tenant', 'list', { field: f, task: f === 'assign' ? '55' : null }));
    check('a move, a date, a new person on one of its steps, a comment and an address are refused in words the page has', kinds, [no, no, no, no, no]);
    check('our own purchase, and a task read without the field, as before', [await put('Buy Side', 'buy'), await put(null, 'list', { bare: true })], [yes, yes]);
    check('a saved fact and the app\'s own tick are left out quietly, so the save itself goes through', [await put('Buy Side', 'list', { change: true, field: 'zip' }), await put('Buy Side', 'list', { by: null, field: 'step' })], [['sent', 0], ['sent', 0]]); }

  // ---------- the answer ----------
  const B = await task('200', 'Buy Side'), T = await task('201', 'Tenant'), N = await task('202', 'Buy Side', 'NYC'), X = '203';
  await db.query("insert into public.asana_tasks (gid, project_gid, kind, name, fields) values ('203', '1221681919401908', 'listing', 'x', '{\"Deal Side\":\"Buy Side\"}')");
  const no = 'not allowed';
  check('who may answer for a New Jersey task', await each(w => answer(w, B, true)), { matthew: 'ok', adm: 'ok', opsNj: 'ok', opsNy: no, mkt: no, agent: no, site: no, shared: no, gone: no, nobody: 'permission denied for function answer_buy_side' });
  check('kept once, with who said so last', await said(B), [{ ours: true, answered_by: 'opsNj' + D }]);
  check('ops answer for their own markets', [await answer('opsNy', N, false), await answer('opsNj', N, true), await said(N)], ['ok', no, [{ ours: false, answered_by: 'opsNy' + D }]]);
  check('a task in no listings project, one we don\'t have, and nothing at all', [await answer('matthew', X, true), await answer('matthew', '999', true), await answer('matthew', null, true)], [no, no, no]);
  check('a tenant\'s is never ours', [/isn't Buy Side/.test(await answer('matthew', T, true)), await said(T)], [true, []]);
  const reads = async w => { const r = await as(w, 'select task_gid from public.buy_side_answers'); return Array.isArray(r) ? r.length : 0; };
  check('who reads the answers', [await each(reads), await reads('helper')], [{ matthew: 2, adm: 2, opsNj: 2, opsNy: 2, mkt: 0, agent: 0, site: 0, shared: 0, gone: 0, nobody: 0 }, 2]);
  check('nobody writes them straight into the table', Object.values(await each(async w => [await as(w, "insert into public.buy_side_answers (task_gid, ours, answered_by) values ('300', true, 'x')"), await as(w, 'update public.buy_side_answers set ours = true'), await as(w, 'delete from public.buy_side_answers')])).every(r => r.every(x => /^no: /.test(x))), true);

  // ---------- what the answer opens: our own purchase, and no more ----------
  const pb = await listing('buy'), pl = await listing('list');
  check('answered ours: a purchase may hold it, a listing may not', [CANT.test(await link('adm', pl, B)), await link('adm', pb, B)], [true, 1]);
  check('once it is a listing the answer stays', [/already/.test(await answer('matthew', B, false)), /already/.test(await answer('matthew', B, null)), (await said(B))[0].ours], [true, true, true]);
  await db.query('update public.properties set asana_gid = null where id = $1', [pb]);
  check('answered a client\'s: not even a purchase may', [await answer('adm', B, false), CANT.test(await link('adm', pb, B))], ['ok', true]);
  check('Undo takes the answer back', [await answer('opsNj', B, null), await said(B), await answer('opsNj', B, null)], ['ok', [], 'ok']);

  // ---------- the way back ----------
  const undo = fs.readFileSync(UNDO, 'utf8');
  await db.exec(undo); await db.exec(undo);
  check('undone: linking is as it was, and the answers are gone', [await link('matthew', pl, '105'), (await db.query("select to_regclass('public.buy_side_answers') t")).rows[0].t], [1, null]);
  await db.query('update public.properties set asana_gid = null where id = $1', [pl]);
  await db.exec(SQL);
  check('and put back', CANT.test(await link('matthew', pl, '105')), true);

  if (failures.length) { console.log(failures.length + ' FAILED\n  ' + failures.join('\n  ')); process.exit(1); }
  console.log(pass + ' passed');
})().catch(e => { console.error(e); process.exit(1); });
