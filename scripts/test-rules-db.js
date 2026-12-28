/* ============================================================
   Migration 0059, in a local Postgres (PGlite): what 0058 left open (who adds a row, pitches, an ops manager's own markets, the budget
   sheet's line, showings tied to nothing), and "Unlink from Elliman", which it lets through at last. Every migration runs, 0059 twice;
   made-up rows only. `node scripts/run-tests.js test-rules-db.js`
   Covers supabase/migrations/0059_the_rest_of_the_rules.sql, supabase/undo/0059_undo.sql and assets/js/match-link.js (untie).
   ============================================================ */
'use strict';
const fs = require('fs'), path = require('path');
const { PGlite } = require('@electric-sql/pglite');
const { untie } = require('../assets/js/match-link.js');
const DIR = path.join(__dirname, '..', 'supabase', 'migrations'), UNDO = path.join(__dirname, '..', 'supabase', 'undo', '0059_undo.sql');

let pass = 0; const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) pass++; else failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}
const STUBS = `
  create role anon nologin; create role authenticated nologin;
  create schema auth;
  create table auth.users (id uuid primary key default gen_random_uuid(), email text unique, email_confirmed_at timestamptz);
  create table auth.identities (user_id uuid references auth.users(id) on delete cascade, provider text, email text);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create schema storage;
  create table storage.buckets (id text primary key, name text, public boolean, file_size_limit integer, allowed_mime_types text[]);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
  alter table storage.objects enable row level security;
  grant usage on schema public, auth, storage to anon, authenticated;
  grant select on auth.users to authenticated;
  grant all on storage.objects to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated;
  alter default privileges in schema public grant all on functions to anon, authenticated;`;

(async () => {
  const db = new PGlite(), D = '@gvcrealestateteam.com', id = {};
  await db.exec(STUBS);
  for (const k of ['matthew', 'helper', 'team']) id[k] = (await db.query('insert into auth.users (email, email_confirmed_at) values ($1, now()) returning id', [k + D])).rows[0].id;
  const files = fs.readdirSync(DIR).filter(f => /^\d{4}_.*\.sql$/.test(f)).sort();
  for (const f of files) await db.exec(fs.readFileSync(path.join(DIR, f), 'utf8'));
  const SQL = fs.readFileSync(path.join(DIR, files.find(f => f.endsWith('_the_rest_of_the_rules.sql'))), 'utf8');
  await db.exec(SQL);

  const person = async (key, role, name, markets) => {
    id[key] = (await db.query('insert into auth.users (email, email_confirmed_at) values ($1, now()) returning id', [key + D])).rows[0].id;
    await db.query('insert into public.members (user_id, email, role, name, initials, active, markets) values ($1, $2, $3, $4, $5, true, $6)', [id[key], key + D, role, name, name.slice(0, 2), markets]);
  };
  await person('agent', 'team', 'Agent One', ['NJ']); await person('mkt', 'marketing', 'Mark Eting', null); await person('ops', 'ops', 'Ops NJ', ['NJ', 'FL']);
  await person('opsNy', 'ops', 'Ops NY', ['NYC']); await person('adm', 'admin', 'Ad Min', null);
  const one = async (sql, args) => (await db.query(sql, args)).rows[0].id;
  const L = {}, Q = {};
  const facts = { price: { value: 5, source: 'DE', bySource: { DE: 5, Asana: 4 } }, beds: { value: 3, source: 'DE', bySource: { DE: 3 } }, baths: { value: 2, source: 'DE', bySource: { DE: 2, form: 1 } }, sqft: { value: 900, source: 'Asana', bySource: { Asana: 900 } } };
  for (const [k, m, st] of [['nj', 'NJ', 'Live'], ['ny', 'NYC', 'Live'], ['njSold', 'NJ', 'Sold']]) {
    L[k] = await one("insert into public.properties (slug, label, market, stage, core, de, de_status, de_stage, de_listing_id) values ($1, $1, $2, $3, $4, '{}', 'Active', 'Live', $5) returning id",
      [k, m, st, { address: k, price: 5, beds: 3, baths: 2, sqft: 900, facts }, 'de' + k]);
    await db.query("insert into public.de_listings (de_listing_id, property_id, feed, kind, raw) values ($1, $2, 'featured', 'sale', '{}')", ['de' + k, L[k]]);
  }
  for (const m of ['NJ', 'NYC']) Q[m] = await one("insert into public.pitches (slug, label, market, outcome, core) values ($1, $1, $2, 'open', '{}') returning id", ['q' + m, m]);
  const dev = await one("insert into public.dev_projects (slug, label, market, status) values ('d1', 'D1', 'NJ', 'active') returning id");
  const B = await one("insert into public.buildings (key, label, market) values ('b', 'B', 'NYC') returning id");
  const BJ = await one("insert into public.buildings (key, label, market) values ('bj', 'BJ', 'NJ') returning id");
  await db.query("insert into public.changes (dev_project_id, field, new_value, source) values ($1, 'budget_sheet', '\"sheet\"', 'Matt'), ($1, 'label', '\"x\"', 'Matt')", [dev]);
  const E = {};
  for (const [k, m, p] of [['njFree', 'NJ', null], ['nyFree', 'NYC', null], ['noMarket', null, null], ['njTied', 'NJ', L.nj], ['nyTied', 'NYC', L.ny]]) {
    E[k] = await one("insert into public.calendar_events (event_key, title, starts_at, kind, market, property_id, changed_at) values ($1, $1, now(), 'listing_showing', $2, $3, now()) returning id", [k, m, p]);
    await db.query("insert into public.showing_feedback (event_key, property_id, text, by_initials, by_user) values ($1, $2, 'fine', 'MB', $3)", [k, p, id.matthew]).catch(e => failures.push('feedback row: ' + e.message));
  }

  /* run as someone, always rolled back */
  const as = async (who, sql, args) => {
    await db.exec('begin');
    try {
      await db.query("select set_config('request.jwt.claim.sub', $1, true)", [who ? id[who] : '']);
      await db.exec('set local role ' + (who ? 'authenticated' : 'anon'));
      const r = await db.query(sql, args);
      return r.fields && r.fields.length ? r.rows : r.affectedRows;
    } catch (e) { return 'no: ' + e.message; } finally { await db.exec('rollback'); }
  };
  const ok = r => !(typeof r === 'string' || r === 0 || (Array.isArray(r) && !r.length));
  const all = async (whos, sql, args) => { const out = []; for (const w of whos) if (ok(await as(w, sql, args))) out.push(w); return out; };
  const EVERY = ['matthew', 'helper', 'adm', 'mkt', 'ops', 'opsNy', 'agent'], TWO = ['matthew', 'helper'];

  // ---------- who adds a row ----------
  check('a listing is added by the owner and the desktop app', await all(EVERY, "insert into public.properties (slug, label) values ('q', 'q')"), TWO);
  check('nor with Elliman\'s side filled in', await all(EVERY, "insert into public.properties (slug, label, de, de_status, de_stage, stage) values ('q', 'q', '{\"price\":1}', 'Active', 'Live', 'Live')"), TWO);
  check('so is a pitch', await all(EVERY, "insert into public.pitches (slug, label, market) values ('q', 'q', 'NJ')"), TWO);
  check('and a development', await all(EVERY, "insert into public.dev_projects (slug, label, market) values ('q', 'q', 'NJ')"), TWO);
  check('the copies of Asana and Elliman stay theirs too', [await all(EVERY, "insert into public.asana_tasks (gid, kind, name, project_gid) values ('zz', 'listing', 'z', '1')"), await all(EVERY, "insert into public.de_listings (de_listing_id, feed, kind, raw) values ('zz', 'featured', 'sale', '{}')")], [TWO, TWO]);
  check('nobody turns an insert into a way round the update rule', await all(EVERY, "insert into public.properties (id, slug, label, stage) values ($1, 'nj', 'nj', 'Sold') on conflict (id) do update set stage = 'Sold'", [L.nj]), TWO);

  // ---------- pitches ----------
  const pitch = (set, m) => ["update public.pitches set " + set + " where id = '" + Q[m] + "'"];
  check('a pitch\'s facts: their own market for ops and agents', [await all(EVERY, ...pitch("core = '{\"a\":1}'", 'NJ')), await all(EVERY, ...pitch("core = '{\"a\":1}'", 'NYC'))], [['matthew', 'helper', 'adm', 'mkt', 'ops', 'agent'], ['matthew', 'helper', 'adm', 'mkt', 'opsNy']]);
  for (const c of ["label = 'x'", "outcome = 'won'", "asana_gid = '9'", "market = 'FL'", "slug = 'x'"]) check('a pitch\'s ' + c.split(' ')[0] + ' is Asana\'s', await all(EVERY, ...pitch(c, 'NJ')), TWO);
  const job = w => as(w, "select public.save_job('pitches', $1, (select version from public.pitches where id = $1), '{\"core\":{\"x\":1}}', '[{\"field\":\"price\",\"new_value\":1}]') r", [Q.NJ]);
  check('the pitch page still saves', [ok(await job('agent')), ok(await job('mkt')), ok(await job('ops')), ok(await job('opsNy'))], [true, true, true, false]);

  // ---------- an ops manager's own markets ----------
  const bld = (w, b) => as(w, "select public.save_building($1, (select version from public.buildings where id = $1), '{\"bikes\":\"yes\"}', '[]') r", [b]);
  check('a building\'s facts', [ok(await bld('opsNy', B)), ok(await bld('ops', B)), ok(await bld('ops', BJ)), ok(await bld('adm', B)), ok(await bld('matthew', B))], [true, false, true, true, true]);
  const sell = w => as(w, "select public.save_deal_sellers($1, 0, '{\"sellers\":\"Made Up\"}') r", [L.ny]);
  check('a deal\'s sellers', [ok(await sell('opsNy')), ok(await sell('ops')), ok(await sell('adm'))], [true, false, true]);
  const se = (w, l) => as(w, "insert into public.streeteasy (property_id, url) values ($1, 'https://streeteasy.com/x') on conflict (property_id) do update set url = excluded.url", [l]);
  check('a StreetEasy link', [ok(await se('opsNy', L.ny)), ok(await se('ops', L.ny)), ok(await se('adm', L.ny))], [true, false, true]);
  const show = (w, e, l) => as(w, 'select public.link_showing($1, $2)', [E[e], L[l]]);
  check('a showing tied to a listing: the listing is theirs, before and after', [ok(await show('ops', 'njFree', 'nj')), ok(await show('ops', 'njFree', 'ny')), ok(await show('ops', 'nyTied', 'nj')), ok(await show('opsNy', 'nyFree', 'ny')), ok(await show('adm', 'nyFree', 'ny'))], [true, false, false, true, true]);

  const word = (w, e) => as(w, "select public.add_feedback($1, 'nice')", [e]), add = (w, l) => as(w, "select public.add_showing($1, (now() at time zone 'America/New_York')::date, '', 'nice', false)", [L[l]]);
  check('a loose showing of another market is not theirs to take', ok(await show('ops', 'nyFree', 'nj')), false);
  check('one with no market is', ok(await show('ops', 'noMarket', 'nj')), true);
  check('a showing written down, and what was said', [ok(await add('ops', 'nj')), ok(await add('ops', 'ny')), ok(await add('adm', 'ny')), ok(await word('ops', 'njTied')), ok(await word('ops', 'njFree')), ok(await word('ops', 'nyTied')), ok(await word('ops', 'nyFree')), ok(await word('opsNy', 'nyFree'))], [true, false, true, true, true, false, false, true]);

  // ---------- the history ----------
  check('the budget sheet\'s line: those who may read budgets', await all(EVERY, "select 1 from public.changes where field = 'budget_sheet'"), ['matthew', 'helper', 'adm', 'ops', 'opsNy']);
  check('the other lines as before', await all(EVERY, "select 1 from public.changes where field = 'label'"), EVERY);
  const note = (w, l) => as(w, "insert into public.changes (property_id, user_id, note, source) values ($1, auth.uid(), 'hi', 'Matt')", [l]);
  check('an agent\'s note: a job they may open', [ok(await note('agent', L.nj)), ok(await note('agent', L.ny)), ok(await note('agent', L.njSold)), ok(await note('mkt', L.njSold))], [true, false, false, true]);

  // ---------- the calendar ----------
  const evs = async (w, t) => (await as(w, 'select event_key from public.' + t + ' order by event_key')).map(r => r.event_key);
  check('an agent reads their listings\' showings and their market\'s loose ones', [await evs('agent', 'calendar_events'), await evs('agent', 'showing_feedback')], [['njFree', 'njTied'], ['njFree', 'njTied']]);
  // the agent's own, wherever it is: the Overview lists it
  await db.query("insert into public.invites (email, role, name, initials, roster_id) values ($1, 'team', 'Agent One', 'AO', 'agent-one') on conflict (email) do update set roster_id = excluded.roster_id", ['agent' + D]);
  await db.query("update public.calendar_events set agent_ids = '{agent-one}' where event_key in ('nyFree', 'noMarket')");
  check('and the ones that name them, in any market or none', [await evs('agent', 'calendar_events'), await evs('agent', 'showing_feedback')], [['njFree', 'njTied', 'noMarket', 'nyFree'], ['njFree', 'njTied', 'noMarket', 'nyFree']]);
  await db.query("update public.calendar_events set agent_ids = '{}'");
  // one agent a market: their market's loose showings, their own anywhere, nobody else's
  for (const [k, m] of [['aNj', 'NJ'], ['aNy', 'NYC'], ['aFl', 'FL']]) {
    await db.query("insert into public.invites (email, role, name, initials, roster_id) values ($1, 'team', $2, 'AA', $2)", [k.toLowerCase() + D, k]);
    await person(k.toLowerCase(), 'team', k, [m]);
  }
  for (const m of ['NJ', 'NYC', 'FL']) for (const who of ['aNj', 'aNy', 'aFl'])
    await db.query("insert into public.calendar_events (event_key, title, starts_at, kind, market, agent_ids, changed_at) values ($1, $1, now(), 'buyer_showing', $2, $3, now())", ['z' + m + '-' + who, m, [who]]);
  const zs = async w => (await evs(w, 'calendar_events')).filter(x => x[0] === 'z');
  check('an agent in each market: the market\'s loose showings and their own in the others', [await zs('anj'), await zs('any'), await zs('afl')],
    [['zFL-aNj', 'zNJ-aFl', 'zNJ-aNj', 'zNJ-aNy', 'zNYC-aNj'], ['zFL-aNy', 'zNJ-aNy', 'zNYC-aFl', 'zNYC-aNj', 'zNYC-aNy'], ['zFL-aFl', 'zFL-aNj', 'zFL-aNy', 'zNJ-aFl', 'zNYC-aFl']]);
  await db.query("delete from public.calendar_events where event_key like 'z%'");
  check('everyone else reads them all', [(await evs('mkt', 'calendar_events')).length, (await evs('ops', 'calendar_events')).length], [5, 5]);

  // ---------- table rights ----------
  check('nobody empties a table', await all(EVERY.concat([null]), 'truncate public.todos'), []);

  // ---------- unlink from Elliman, by the page's own code ----------
  const run = async (who, k, bend) => {
    await db.exec('begin');
    try {
      const row = (await db.query('select * from public.properties where id = $1', [L[k]])).rows[0];
      await db.query("select set_config('request.jwt.claim.sub', $1, true)", [id[who]]); await db.exec('set local role authenticated');
      const api = { signedIn: () => true, call: async (p, o) => {
        const table = p.split('?')[0].split('/').pop(), b = JSON.parse(o.body);
        if (bend && table === 'properties') bend(b);
        const cols = Object.keys(b), val = v => (v !== null && typeof v === 'object' ? JSON.stringify(v) : v);
        if (o.method === 'POST') return (await db.query('insert into public.' + table + ' (' + cols.concat('user_id').join(', ') + ') values (' + cols.map((c, i) => '$' + (i + 1) + (/_value$/.test(c) ? '::jsonb' : '')).join(', ') + ', auth.uid()) returning id', cols.map(c => (/_value$/.test(c) && b[c] !== null ? JSON.stringify(b[c]) : val(b[c]))))).rows;
        return (await db.query('update public.' + table + ' set ' + cols.map((c, i) => c + ' = $' + (i + 2)).join(', ') + ' where ' + (table === 'properties' ? 'id' : 'property_id') + ' = $1 returning *', [L[k]].concat(cols.map(c => val(b[c]))))).rows;
      } };
      const r = await untie(api, row);
      return { price: r.core.price, beds: r.core.beds, baths: r.core.baths, sqft: r.core.sqft, link: r.de_listing_id, not: r.core.notDe, de: Object.keys(r.core.facts).filter(f => 'DE' in r.core.facts[f].bySource) };
    } catch (e) { return 'no: ' + e.message; } finally { await db.exec('rollback'); }
  };
  const after = { price: 4, baths: 1, sqft: 900, link: null, not: ['denj'], de: [] };
  for (const w of ['matthew', 'adm', 'ops']) check('unlink: ' + w + ', and each fact shows the next source down, or nothing', await run(w, 'nj'), after);
  check('not another market\'s ops manager, nor an agent or marketing', [await run('opsNy', 'nj'), await run('agent', 'nj'), await run('mkt', 'nj')].map(x => typeof x === 'string'), [true, true, true]);
  const bent = [b => { b.core.price = 1; }, b => { b.core.beds = 9; }, b => { b.core.facts.price.bySource.Asana = 1; b.core.price = 1; }, b => { b.core.facts.price.bySource.DE = 1; b.core.price = 1; }, b => { b.core.facts.price.bySource.form = 1; b.core.price = 1; },
    b => { b.core.facts.price.bySource.Matt = 1; b.core.price = 1; }, b => { b.core.facts.baths.bySource.form = 7; b.core.baths = 7; }, b => { delete b.core.sqft; delete b.core.facts.sqft; }, b => { b.de_listing_id = 'other'; }, b => { b.de = { price: 1 }; }, b => { b.stage = 'Sold'; }];
  for (let i = 0; i < bent.length; i++) check('no value rides along with an unlink (' + (i + 1) + ')', String(await run('ops', 'nj', bent[i])).slice(0, 3), 'no:');
  check('nor without one: Elliman\'s values stay where the link stays', String(await run('matthew', 'nj', b => { delete b.de_listing_id; delete b.de; delete b.de_status; delete b.de_stage; })).slice(0, 3), 'no:');

  // ---------- Errors: a person changes only what is dismissed ----------
  const LINE = '{"list":[{"key":"M35","values":{"address":"1 Main St"}}],"dismissed":{}}';
  await db.query('update public.properties set match = $1', [LINE]); await db.query('update public.dev_projects set match = $1', [LINE]);
  const setMatch = (w, t, v) => as(w, 'update public.' + t + ' set match = $1' + (t === 'properties' ? " where id = '" + L.nj + "'" : ''), [v === null ? null : JSON.stringify(v)]).then(x => (x > 0 ? 'yes' : String(x).slice(0, 3)));
  const l0 = JSON.parse(LINE), hid = Object.assign({}, l0, { dismissed: { M35: { reason: 'x' } } });
  for (const t of ['properties', 'dev_projects']) {
    for (const w of ['ops', 'adm', 'mkt']) check(t + ': ' + w + ' dismisses a line and brings it back', [await setMatch(w, t, hid), await setMatch(w, t, l0)], ['yes', 'yes']);
    const bad = [{ list: [{ key: 'M35', values: { address: '9 Elsewhere St' } }], dismissed: {} }, { list: [], dismissed: {} }, { dismissed: {} }, null, 5, 'x', [], Object.assign({ waiting: { M1: '2020-01-01' } }, l0), Object.assign({}, l0, { dismissed: 'x' })];
    for (const b of bad) check(t + ': nobody but the desktop app and the owner writes ' + JSON.stringify(b), [await setMatch('ops', t, b), await setMatch('adm', t, b), await setMatch('mkt', t, b)], ['no:', 'no:', 'no:']);
    check(t + ': the desktop app and the owner still do', [await setMatch('helper', t, bad[0]), await setMatch('matthew', t, bad[0])], ['yes', 'yes']);
  }
  check('Errors: an ops manager still dismisses on another state\'s development', await setMatch('opsNy', 'dev_projects', hid), 'yes');

  // ---------- a kept Google permission goes with the place on the team ----------
  const kept = async sql => {
    await db.exec('begin');
    try { await db.query("insert into public.google_tokens (user_id, refresh_token) values ($1, 'x'), ($2, 'y')", [id.ops, id.adm]); await db.query(sql, [id.ops]); return (await db.query('select count(*)::int n, bool_or(user_id = $1) o from public.google_tokens', [id.ops])).rows.map(r => [r.n, r.o])[0]; } finally { await db.exec('rollback'); }
  };
  check('switched off, given a role without Drive, or taken off the list: gone, and nobody else\'s', [await kept('update public.members set active = false where user_id = $1'), await kept("update public.members set role = 'site' where user_id = $1"), await kept('delete from public.members where user_id = $1')], [[1, false], [1, false], [1, false]]);
  check('a new name or another team role: kept', [await kept("update public.members set name = 'New Name' where user_id = $1"), await kept("update public.members set role = 'marketing' where user_id = $1")], [[2, true], [2, true]]);

  // ---------- the way back ----------
  for (let i = 0; i < 2; i++) await db.exec(fs.readFileSync(UNDO, 'utf8'));
  check('undone: 0058\'s rules', [(await evs('agent', 'calendar_events')).length, ok(await as('agent', "select 1 from public.changes where field = 'budget_sheet'")), String(await run('matthew', 'nj')).slice(0, 3), ok(await sell('ops'))], [4, true, 'no:', true]);
  await db.exec(SQL);
  check('and on again', [(await evs('agent', 'calendar_events')).length, await run('ops', 'nj')], [2, after]);

  console.log(pass + ' passed, ' + failures.length + ' failed');
  failures.forEach(f => console.log('  FAIL ' + f));
  process.exit(failures.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
