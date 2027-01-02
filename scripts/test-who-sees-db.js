/* ============================================================
   Stage 8, the database half: "who sees what" (migration *_who_sees_what.sql), in a local Postgres
   (PGlite). It sets up the harness the same way scripts/test-migrations.js does (stubs for auth and storage,
   the anon and authenticated roles, Supabase's default grants), runs every migration, the new one included,
   TWICE, and then checks:

     - markets: James's {NJ,FL} survives a rerun; claim_member copies markets
     - Make (may_ask_piece) is the owner's alone
     - the shared sign-in is read-only everywhere (facts, notes, every table's writes, deletes, feedback)
     - a signed-in non-member reads nothing; screen_logins is closed to every signed-in role
     - the TV login: tv_board and nothing else; who may call it; the allow-list at every depth
     - the audit: every write policy refuses the shared sign-in, and the list of security definer functions

   AUDIT=1 node scripts/test-who-sees-db.js also prints the audit list.
   ============================================================ */
'use strict';

const fs = require('fs'), path = require('path');
const { PGlite } = require('@electric-sql/pglite');

const DIR = path.join(__dirname, '..', 'supabase', 'migrations');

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
const NEW_FILE = fs.readdirSync(DIR).filter(f => /^\d{4}_who_sees_what\.sql$/.test(f))[0];

(async () => {
  if (!NEW_FILE) { console.error('no *_who_sees_what.sql in supabase/migrations'); process.exit(1); }
  const db = new PGlite();
  await db.exec(STUBS);
  const id = {};
  async function user(key, email, opts) {
    opts = opts || {};
    id[key] = (await db.query('insert into auth.users (email, email_confirmed_at) values ($1, $2) returning id',
      [email, opts.unconfirmed ? null : new Date().toISOString()])).rows[0].id;
    if (opts.provider) await db.query('insert into auth.identities (user_id, provider, email) values ($1, $2, $3)', [id[key], opts.provider, email]);
    return id[key];
  }
  // the three accounts 0004 turns into members by email, then the rest
  await user('matt', 'matthew@' + D, { provider: 'email' });
  await user('helper', 'helper@' + D, { provider: 'email' });
  await user('team', 'team@' + D, { provider: 'email' });          // the shared sign-in
  await user('stranger', 'someone@example.com', { provider: 'google' });   // signed in, on no list
  await user('tv', 'tv@' + D, { provider: 'email' });              // the TV account: confirmed, no members row

  const files = fs.readdirSync(DIR).filter(f => /^\d{4}_.*\.sql$/.test(f)).sort();
  const old = files.filter(f => f.slice(0, 4) <= '0003');
  const fresh = files.filter(f => f.slice(0, 4) > '0003');
  const sqlOf = f => fs.readFileSync(path.join(DIR, f), 'utf8');
  const beforeNew = fresh.filter(f => f < NEW_FILE), afterNew = fresh.filter(f => f > NEW_FILE);   // later files (the review hardening) build on this one
  const newAndAfter = async () => { for (const f of [NEW_FILE].concat(afterNew)) await db.exec(sqlOf(f)); };
  async function applyAll(list, round) {
    for (const f of list) {
      try { await db.exec(sqlOf(f)); }
      catch (e) { failures.push('apply ' + f + ' (round ' + round + '): ' + e.message); }
    }
  }
  for (const f of old) await db.exec(sqlOf(f));
  await applyAll(beforeNew, 1);
  await applyAll([NEW_FILE].concat(afterNew), 1);
  await applyAll(fresh, 2);   // everything again, the new one last: must be safe to re-run

  // people who existed before the migration, shaped like production: a market, markets still empty. (Added after
  // the two rounds: 0011 re-adds a role list without 'ops', which a re-run refuses once an ops row exists.)
  const member = async (key, email, role, name, market) => {
    await user(key, email, { provider: 'email' });
    await db.query(`insert into public.members (user_id, name, initials, role, market, email) values ($1, $2, 'XX', $3, $4, $5)`, [id[key], name, role, market, email]);
  };
  await member('adminu', 'jonathan@' + D, 'admin', 'Jonathan Conlon', null);
  await member('mktg', 'ilin@' + D, 'marketing', 'Ilin Test', null);
  await member('jamesu', 'james@' + D, 'ops', 'James Huber', 'NJ');
  await member('karlu', 'karl@' + D, 'ops', 'Karl Brisard', 'FL');
  await member('katieu', 'katie@' + D, 'team', 'Katie Cook', 'NYC');
  await member('karenu', 'karen@' + D, 'team', 'Karen Conlon', null);
  await member('agentu', 'agent99@' + D, 'team', 'Agent Ninety-nine', 'NJ');

  await newAndAfter();   // a third run fills the markets of those existing rows

  // a site lead (0041), through the real first claim: TJ's invite (found by roster id, no address written here) turned site by the
  // migration, a Google sign-in on its email, claim_member
  const tjEmail = (await db.query(`select email from public.invites where roster_id = 'tj-verdiglione'`)).rows[0].email;
  await user('sitem', tjEmail, { provider: 'google' });
  // one more, an outside address invited as site only (a builder's own person): claims the same way
  await db.query(`insert into public.invites (email, name, initials, role, markets) values ('builder-site@example.com', 'Builder Site', 'BS', 'site', array['NJ'])`);
  await user('sitem2', 'builder-site@example.com', { provider: 'google' });

  /* ---------- the harness ---------- */
  let asChain = Promise.resolve();
  function as(who, sql, params) {
    const run = asChain.then(() => asNow(who, sql, params));
    asChain = run.catch(() => {});
    return run;
  }
  async function asNow(who, sql, params) {
    await db.exec('reset role');
    if (who === 'anon') await db.exec("set role anon; select set_config('request.jwt.claim.sub', '', false);");
    else await db.query("select set_config('request.jwt.claim.sub', $1, false)", [id[who]]).then(() => db.exec('set role authenticated'));
    try { return await db.query(sql, params); }
    finally { await db.exec("reset role; select set_config('request.jwt.claim.sub', '', false);"); }
  }
  async function fails(who, sql, params) { try { await as(who, sql, params); return false; } catch (e) { return true; } }
  // refused = it threw, or it changed no row (a policy that hides rows from an update or delete changes none)
  async function refused(who, sql, params) {
    try { const r = await as(who, sql, params); return !(r.affectedRows > 0 || (r.rows && r.rows.length > 0)); } catch (e) { return true; }
  }
  const sup = (sql, params) => db.query(sql, params);
  const n = async (who, t) => { try { return (await as(who, 'select count(*)::int n from ' + t)).rows[0].n; } catch (e) { return 'denied'; } };
  const rerun = newAndAfter;

  /* ---------- seed rows (as the database owner) ---------- */
  const SECRET = 'SECRET-DO-NOT-SHOW';
  const prop = async (slug, label, market, stage, core, extra) => {
    extra = extra || {};
    return (await sup(`insert into public.properties (slug, label, market, stage, side, core, de, milestones, asana_gid, drive_folder, match, scan, asana, dev_project_id)
      values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14) returning id`,
      [slug, label, market, stage, extra.side || 'list', JSON.stringify(core || {}), extra.de ? JSON.stringify(extra.de) : null, JSON.stringify(extra.milestones || {}),
        extra.gid || null, extra.drive || SECRET + '-folder', JSON.stringify({ list: [{ code: 'M1', text: SECRET }] }), JSON.stringify({ weeks: { x: 1 } }),
        JSON.stringify({ permalink: 'https://app.asana.com/' + SECRET }), extra.dev || null])).rows[0].id;
  };
  const devNj = (await sup(`insert into public.dev_projects (slug, label, market, size_band, milestones, schedule, next_milestone, milestone_hints, drive_folder)
    values ('nj-tower', 'NJ Tower', 'NJ', 'medium', $1, $2, $3, $4, $5) returning id`,
    [JSON.stringify({ agreement: { done: true, on: '2026-01-02', note: SECRET }, renders: { done: false, on: '2026-12-31' }, bogusKey: { done: true }, permits: 'text' }),
      JSON.stringify({ phases: [SECRET] }), JSON.stringify({ key: 'renders', dueOn: '2026-12-31' }), JSON.stringify([{ text: SECRET }]), SECRET + '-devfolder'])).rows[0].id;
  await sup(`insert into public.dev_projects (slug, label, market, archived_at) values ('nj-old', 'NJ Old', 'NJ', now())`);
  await sup(`insert into public.dev_projects (slug, label, market) values ('fl-tower', 'FL Tower', 'FL')`);

  const ap = {};
  ap.live = await prop('1-main-st', 'Main St label', 'NJ', 'Live',
    { address: '1 Main St', unit: '4A', city: 'Hoboken', neighborhood: 'Downtown', agentIds: ['agent-a'], suggestedAgentIds: ['agent-b'], price: 900000, beds: 3, baths: 2,
      closePrice: 850000, contractPrice: 870000, notes: SECRET, seller: SECRET, listingUrl: 'https://example.com/' + SECRET, facts: { price: { bySource: { DE: 1 } } } },
    { gid: 'g1', de: { price: 950000, beds: 3, baths: 2, status: 'Active', listingUrl: 'https://example.com/' + SECRET, closePrice: 1, openHouses: [SECRET] },
      milestones: { listedOn: { on: '2026-12-01', planned: false, source: SECRET }, contractOn: '2026-12-20', ccOn: { on: '2027-01-05', planned: true }, closedOn: { on: '2027-02-01', planned: true },
        exclusiveOn: { on: '2026-10-01' }, offMarketOn: { on: '2026-11-01' } } });
  ap.prep = await prop('2-oak-st', 'Oak St label', 'NJ', 'Prep', { address: '2 Oak St', price: 500000, beds: 2, baths: 1 }, { gid: 'g2' });
  ap.pitchStage = await prop('3-elm-st', 'Elm lead', 'NJ', 'Pitch', { address: '3 Elm St' }, { milestones: { pitchedOn: { on: '2026-12-02', planned: false } } });
  ap.sold = await prop('4-sold-st', 'Sold St', 'NJ', 'Sold', { address: '4 Sold St', closePrice: 777777 }, { gid: 'g4' });
  ap.buy = await prop('5-buy-st', 'Buy St', 'NJ', 'Live', { address: '5 Buy St', price: 1 }, { side: 'buy', gid: 'g5' });
  ap.nyc = await prop('6-nyc-st', 'NYC St', 'NYC', 'Live', { address: '6 NYC St', price: 2 }, { gid: 'g6' });
  ap.unit = await prop('7-unit', 'Tower unit 7', 'NJ', 'Live', { address: '7 Tower Unit', price: 3 }, { gid: 'g7', dev: devNj });
  ap.contract = await prop('8-pine-st', 'Pine St', 'NJ', 'In contract', { address: '8 Pine St', price: 600000 }, { gid: 'g8' });
  const pitchNj = (await sup(`insert into public.pitches (slug, label, market, outcome, pitched_on, core, drive_folder) values ('nj-pitch', 'NJ pitch', 'NJ', 'open', '2026-12-03', $1, $2) returning id`, [JSON.stringify({ seller: SECRET }), SECRET])).rows[0].id;
  await sup(`insert into public.pitches (slug, label, market, outcome) values ('nj-won', 'NJ won', 'NJ', 'won')`);
  await sup(`insert into public.pitches (slug, label, market, outcome) values ('nj-lost', 'NJ lost', 'NJ', 'not won')`);
  await sup(`insert into public.pitches (slug, label, market, outcome) values ('nyc-pitch', 'NYC pitch', 'NYC', 'open')`);
  const ev = (key, kind, prop_, when, extra) => sup(`insert into public.calendar_events (event_key, title, location, kind, starts_at, all_day, cancelled, market, property_id, agent_ids, notes_feedback, changed_at)
    values ($1, $2, $3, $4, ${when}, false, $5, $6, $7, '{secret-agent}', $8, now())`,
    [key, SECRET + ' title', SECRET + ' location', kind, !!(extra && extra.cancelled), extra && extra.market || null, prop_, JSON.stringify([{ text: SECRET, at: 'x' }])]);
  await ev('oh-main', 'open_house', ap.live, "now() + interval '3 days'");            // event market null, deal NJ: on the NJ board
  await ev('oh-prep', 'open_house', ap.prep, "now() + interval '5 days'", { market: 'NYC' });   // event says NYC, the deal is NJ: still NJ's
  await ev('showing', 'listing_showing', ap.live, "now() + interval '2 days'");        // not an open house
  await sup(`with x as (select gen_random_uuid() i) insert into public.typed_showings (id, event_key, property_id, shown_on, shown_by, by_initials, by_user)
    select i, 'typed:' || i::text, $1, current_date, $2, 'MB', $3 from x`, [ap.live, SECRET + ' agent', id.matt]);   // 0047: written on the listing's page
  await ev('oh-cancelled', 'open_house', ap.live, "now() + interval '2 days'", { cancelled: true });
  await ev('oh-far', 'open_house', ap.live, "now() + interval '20 days'");
  await ev('oh-past', 'open_house', ap.live, "now() - interval '3 days'");
  await ev('oh-nyc', 'open_house', ap.nyc, "now() + interval '3 days'");
  await ev('oh-unit', 'open_house', ap.unit, "now() + interval '3 days'");
  await ev('oh-sold', 'open_house', ap.sold, "now() + interval '3 days'");
  await ev('oh-none', 'open_house', null, "now() + interval '3 days'");
  await sup(`insert into public.deal_sellers (property_id, sellers) values ($1, 'Seller Name')`, [ap.nyc]);
  await sup(`insert into public.dev_budgets (dev_project_id, sheet_id, budget) values ($1, 'abcdefghijklmnopqrstuvwxyz', '{"x":1}')`, [devNj]);
  await sup(`insert into storage.objects (bucket_id, name) values ('property-photos', 'a/b.jpg')`);
  await sup(`insert into public.documents (property_id, tool, state) values ($1, 'showsheet', '{}')`, [ap.live]);
  await sup(`insert into public.developments (slug, label, data) values ('dd', 'DD', '{}')`);
  await sup(`insert into public.sync_runs (kind) values ('de')`);
  await sup(`insert into public.asana_tasks (gid, project_gid, kind, name) values ('t1', 'pr1', 'listing', 'T')`);
  await sup(`insert into public.asana_people (gid, name) values ('u1', 'U')`);
  await sup(`insert into public.changes (property_id, field, new_value, source) values ($1, 'x', '1', 'Matt')`, [ap.live]);

  /* ---------- markets ---------- */
  const mk = async (key) => (await sup('select market, markets from public.members where user_id = $1', [id[key]])).rows[0];
  check('markets: James Huber (ops) is {NJ,FL}, his market stays NJ', await mk('jamesu'), { market: 'NJ', markets: ['NJ', 'FL'] });
  check('markets: Karl (ops FL) gets {FL}, Katie (team NYC) {NYC}', [(await mk('karlu')).markets, (await mk('katieu')).markets], [['FL'], ['NYC']]);
  check('markets: owner-ish rows and a team row with no market stay null (every state by role; Karen sees no deals)',
    [(await mk('adminu')).markets, (await mk('mktg')).markets, (await mk('karenu')).markets, (await mk('matt')).markets], [null, null, null, null]);
  check('markets: the invites too (James {NJ,FL}, Karl {FL}, Jonathan null, Karen null)', (await sup(`select email, markets from public.invites where email in ('james@${D}', 'karl@${D}', 'jonathan@${D}', 'karen@${D}') order by email`)).rows.map(r => r.markets),
    [['NJ', 'FL'], null, null, ['FL']]);
  check('markets: an empty list is refused, so is an unknown state', [await sup(`update public.members set markets = '{}' where user_id = $1`, [id.karlu]).then(() => false, () => true),
    (await sup(`update public.members set markets = array['CT'] where user_id = $1`, [id.karlu]).then(() => false, () => true))], [true, true]);
  check('markets: the check is the same on invites', await sup(`update public.invites set markets = '{}' where email = 'karl@${D}'`).then(() => false, () => true), true);
  // claim_member copies markets: James claims again from scratch, and a team invite with a market only
  await sup('delete from public.members where user_id = $1', [id.jamesu]);
  await sup('insert into auth.identities (user_id, provider, email) values ($1, $2, $3)', [id.jamesu, 'google', 'james@' + D]);
  check('markets: claim_member makes James a member with {NJ,FL}', [(await as('jamesu', 'select public.claim_member() r')).rows[0].r, (await mk('jamesu'))], [{ role: 'ops' }, { market: 'NJ', markets: ['NJ', 'FL'] }]);
  await user('georgeu', 'george@' + D, { provider: 'google' });
  check('markets: a claimed team invite gets its one state', [(await as('georgeu', 'select public.claim_member() r')).rows[0].r, (await mk('georgeu')).markets], [{ role: 'team' }, ['NJ']]);
  await sup(`insert into public.invites (email, name, initials, role, market) values ('newops@${D}', 'New Ops', 'NO', 'ops', 'NYC')`);
  await user('newopsu', 'newops@' + D, { provider: 'google' });
  check("markets: an invite added by SQL with only a market still gets that state when claimed", [(await as('newopsu', 'select public.claim_member() r')).rows[0].r, (await mk('newopsu')).markets], [{ role: 'ops' }, ['NYC']]);
  await rerun(); await rerun();
  check('markets: James {NJ,FL} survives a rerun (members and invites), Karl and Katie too', [(await mk('jamesu')).markets, (await sup(`select markets from public.invites where email = 'james@${D}'`)).rows[0].markets, (await mk('karlu')).markets, (await mk('katieu')).markets],
    [['NJ', 'FL'], ['NJ', 'FL'], ['FL'], ['NYC']]);
  await sup(`update public.members set markets = array['NYC'] where user_id = $1`, [id.karlu]);
  await rerun();
  check("markets: a rerun never overwrites a value someone set", (await mk('karlu')).markets, ['NYC']);
  await sup(`update public.members set markets = array['FL'] where user_id = $1`, [id.karlu]);

  /* ---------- Make is the owner's ---------- */
  const mp = async (who) => (await as(who, 'select public.may_ask_piece() r')).rows[0].r;
  check('may_ask_piece: owner true; admin, marketing, ops, team, shared, helper false', [await mp('matt'), await mp('adminu'), await mp('mktg'), await mp('karlu'), await mp('katieu'), await mp('team'), await mp('helper')],
    [true, false, false, false, false, false, false]);
  check('may_ask_piece: a non-member false', await mp('stranger'), false);
  const mf = async (who) => (await as(who, 'select public.may_ask_folder() r')).rows[0].r;
  check('may_ask_folder (0033): the shared sign-in, team and a non-member false', [await mf('team'), await mf('katieu'), await mf('stranger')], [false, false, false]);
  check('may_ask_folder_for (0052): the same three and the TV login false in every market', await Promise.all(['team', 'katieu', 'stranger', 'tv'].map(async w => (await as(w, `select public.may_ask_folder_for('NJ', null) or public.may_ask_folder_for('NYC', null) or public.may_ask_folder_for('FL', null) r`)).rows[0].r)), [false, false, false, false]);
  const pr = (who) => as(who, `insert into public.piece_requests (property_id, tool, status) values ($1, 'showsheet', 'waiting')`, [ap.live]);
  check('a piece request: refused to admin, marketing and shared; the owner may add one', [await fails('adminu', `insert into public.piece_requests (property_id, tool) values ($1, 'showsheet')`, [ap.live]),
    await fails('mktg', `insert into public.piece_requests (property_id, tool) values ($1, 'showsheet')`, [ap.live]), await fails('team', `insert into public.piece_requests (property_id, tool) values ($1, 'showsheet')`, [ap.live]),
    await fails('matt', `insert into public.piece_requests (property_id, tool) values ($1, 'showsheet')`, [ap.live])], [true, true, true, false]);

  /* ---------- the fact and budget lists lose 'shared' ---------- */
  const fnr = async (who, fn) => (await as(who, `select public.${fn}() r`)).rows[0].r;
  check('may_edit_facts: owner, admin, ops true; marketing, team, shared false', [await fnr('matt', 'may_edit_facts'), await fnr('adminu', 'may_edit_facts'), await fnr('karlu', 'may_edit_facts'), await fnr('mktg', 'may_edit_facts'), await fnr('katieu', 'may_edit_facts'), await fnr('team', 'may_edit_facts')],
    [true, true, true, false, false, false]);
  check('may_edit_pitch_facts: team and marketing still true, shared false', [await fnr('katieu', 'may_edit_pitch_facts'), await fnr('mktg', 'may_edit_pitch_facts'), await fnr('team', 'may_edit_pitch_facts')], [true, true, false]);
  check('may_read_budgets: owner, admin, ops true; marketing, team, shared false', [await fnr('matt', 'may_read_budgets'), await fnr('adminu', 'may_read_budgets'), await fnr('karlu', 'may_read_budgets'), await fnr('mktg', 'may_read_budgets'), await fnr('katieu', 'may_read_budgets'), await fnr('team', 'may_read_budgets')],
    [true, true, true, false, false, false]);
  check('budgets: the shared sign-in reads none, ops read them', [await n('team', 'public.dev_budgets'), await n('karlu', 'public.dev_budgets'), await n('matt', 'public.dev_budgets')], [0, 1, 1]);

  /* ---------- the pipeline list (0039): every signed-in role but shared reads it; only the helper writes ---------- */
  await sup(`insert into public.dev_pipeline (asana_gid, name, section, state) values ('wsd-1', 'Made Up Line', 'Imminent', 'NJ')`);
  check('pipeline list: an NJ agent, a FL ops manager, an NYC agent, marketing, admin and the owner read it; the shared sign-in and anon read none',
    [await n('agentu', 'public.dev_pipeline'), await n('karlu', 'public.dev_pipeline'), await n('katieu', 'public.dev_pipeline'), await n('mktg', 'public.dev_pipeline'), await n('adminu', 'public.dev_pipeline'), await n('matt', 'public.dev_pipeline'), await n('team', 'public.dev_pipeline'), await n('anon', 'public.dev_pipeline')],
    [1, 1, 1, 1, 1, 1, 0, 0]);
  check('pipeline list: no member, the owner included, writes a line (the helper alone does)', await Promise.all(['agentu', 'karlu', 'mktg', 'adminu', 'matt', 'team'].map(w => fails(w, `insert into public.dev_pipeline (asana_gid) values ('wsd-w-${w}')`))), [true, true, true, true, true, true]);
  check('pipeline list: an update by any member changes nothing', await Promise.all(['agentu', 'karlu', 'matt', 'adminu'].map(w => refused(w, `update public.dev_pipeline set name = 'x' where asana_gid = 'wsd-1'`))), [true, true, true, true]);
  await sup(`delete from public.dev_pipeline`);

  /* ---------- the shared sign-in is read-only ---------- */
  check('shared still reads the workspace', [await n('team', 'public.properties') > 0, await n('team', 'public.pitches') > 0, await n('team', 'public.changes') > 0, await n('team', 'public.dev_projects_seen') > 0 && await n('team', 'public.dev_projects') === 0, await n('team', 'public.calendar_events') > 0], [true, true, true, true, true]);
  check('shared fact write: refused (an update changes nothing); the owner changes it', [await refused('team', `update public.properties set core = jsonb_set(core, '{zip}', '"07030"') where id = $1`, [ap.live]),
    await refused('matt', `update public.properties set core = jsonb_set(core, '{zip}', '"07030"') where id = $1`, [ap.live])], [true, false]);
  check('shared pitch write and dev project write: refused', [await refused('team', `update public.pitches set label = 'x' where id = $1`, [pitchNj]), await refused('team', `update public.dev_projects set label = 'x' where id = $1`, [devNj])], [true, true]);
  check('shared insert into changes (a note) refused; the owner may', [await fails('team', `insert into public.changes (property_id, note, source) values ($1, 'hi', 'Matt')`, [ap.live]),
    await fails('matt', `insert into public.changes (property_id, note, source) values ($1, 'hi', 'Matt')`, [ap.live])], [true, false]);
  // the live version first (a stale one would be refused for that reason alone), and the owner's same call as the control
  const liveVer = (await sup('select version from public.properties where id = $1', [ap.live])).rows[0].version;
  const noteCall = ['select public.save_job($1, $2, $3, $4::jsonb, $5::jsonb)', ['properties', ap.live, liveVer, '{}', JSON.stringify([{ note: 'hi' }])]];
  const sharedNote = await as('team', noteCall[0], noteCall[1]).then(() => 'ran', (e) => e.message);
  check('shared save_job (a note) refused for the changes policy, not for anything else; the owner\'s identical call succeeds',
    [/row-level security/i.test(sharedNote), await fails('matt', noteCall[0], noteCall[1])], [true, false]);
  check('shared insert into sync_runs, asana_tasks, asana_people, documents, developments, pitches, photos: refused', [
    await fails('team', `insert into public.sync_runs (kind) values ('de')`),
    await fails('team', `insert into public.asana_tasks (gid, project_gid, kind) values ('t2', 'p', 'listing')`),
    await fails('team', `insert into public.asana_people (gid, name) values ('u2', 'x')`),
    await fails('team', `insert into public.documents (property_id, tool, state) values ($1, 'brochure', '{}')`, [ap.live]),
    await fails('team', `insert into public.developments (slug, label, data) values ('d2', 'x', '{}')`),
    await fails('team', `insert into public.pitches (slug, label) values ('sp', 'x')`),
    await fails('team', `insert into public.photos (property_id, hash, path) values ($1, 'h', 'p')`, [ap.live])], Array(7).fill(true));
  check('the owner can do the same inserts (the block is the shared role, not the tables)', [
    await fails('matt', `insert into public.sync_runs (kind) values ('de')`),
    await fails('matt', `insert into public.asana_tasks (gid, project_gid, kind) values ('t2', 'p', 'listing')`),
    await fails('matt', `insert into public.asana_people (gid, name) values ('u2', 'x')`),
    await fails('matt', `insert into public.documents (property_id, tool, state) values ($1, 'brochure', '{}')`, [ap.live]),
    await fails('matt', `insert into public.developments (slug, label, data) values ('d2', 'x', '{}')`),
    await fails('matt', `insert into public.pitches (slug, label) values ('sp', 'x')`),
    await fails('matt', `insert into public.photos (property_id, hash, path) values ($1, 'h', 'p')`, [ap.live])], Array(7).fill(false));
  // delete: a row with no history, so only the policy can stop it
  const own = {};
  own.prop = (await sup(`insert into public.properties (slug, label, market, stage) values ('del-p', 'D', 'NJ', 'Archived') returning id`)).rows[0].id;
  own.prop2 = (await sup(`insert into public.properties (slug, label, market, stage) values ('del-p2', 'D2', 'NJ', 'Archived') returning id`)).rows[0].id;
  own.pitch = (await sup(`insert into public.pitches (slug, label, market, outcome) values ('del-q', 'D', 'NJ', 'not won') returning id`)).rows[0].id;
  own.pitch2 = (await sup(`insert into public.pitches (slug, label, market, outcome) values ('del-q2', 'D2', 'NJ', 'not won') returning id`)).rows[0].id;
  own.dev = (await sup(`insert into public.dev_projects (slug, label, market, archived_at) values ('del-d', 'D', 'NJ', now()) returning id`)).rows[0].id;
  own.dev2 = (await sup(`insert into public.dev_projects (slug, label, market, archived_at) values ('del-d2', 'D2', 'NJ', now()) returning id`)).rows[0].id;
  check('shared delete of a property, a pitch and a development: refused', [await refused('team', 'delete from public.properties where id = $1', [own.prop]),
    await refused('team', 'delete from public.pitches where id = $1', [own.pitch]), await refused('team', 'delete from public.dev_projects where id = $1', [own.dev]),
    (await sup('select (select count(*)::int from public.properties where id = $1) + (select count(*)::int from public.pitches where id = $2) + (select count(*)::int from public.dev_projects where id = $3) n', [own.prop, own.pitch, own.dev])).rows[0].n], [true, true, true, 3]);
  check('the owner deletes the same kind of row', [await refused('matt', 'delete from public.properties where id = $1', [own.prop2]), await refused('matt', 'delete from public.pitches where id = $1', [own.pitch2]),
    await refused('matt', 'delete from public.dev_projects where id = $1', [own.dev2])], [false, false, false]);
  check('shared delete of documents, asana_tasks, sync_runs, asana_people, photos files: refused', [await refused('team', 'delete from public.documents'), await refused('team', 'delete from public.asana_tasks'), await refused('team', 'delete from public.sync_runs'),
    await refused('team', 'delete from public.asana_people'), await refused('team', "delete from storage.objects where bucket_id = 'property-photos'"), await refused('team', "insert into storage.objects (bucket_id, name) values ('property-photos', 'x')")], Array(6).fill(true));
  check('the owner adds and removes a photo file', [await fails('matt', "insert into storage.objects (bucket_id, name) values ('property-photos', 'y')"), await refused('matt', "delete from storage.objects where name = 'y'")], [false, false]);
  await sup("insert into public.photos (property_id, hash, path) select id, 'ab', 'a/b.jpg' from public.properties where side is distinct from 'buy' limit 1");   // a photo's own listing says who sees its file
  check('shared reads the photo files', await n('team', 'storage.objects') > 0, true); await sup("delete from public.photos where hash = 'ab'");
  // a shared change row (as the database owner, so the policy is not in the way) queues no Asana write
  const queued = async (field, uid) => {
    await sup(`delete from public.asana_writes`);
    await sup(`insert into public.changes (property_id, field, new_value, source, user_id, asked_by) values ($1, $2, '["agent-x"]', 'Matt', $3, 'x')`, [ap.live, field, uid]);
    return (await sup('select count(*)::int n from public.asana_writes where property_id = $1', [ap.live])).rows[0].n;
  };
  check('a shared changes row queues no Asana write; an owner row does', [await queued('agentIds', id.team), await queued('agentIds', id.matt)], [0, 1]);
  // feedback
  const evKey = 'oh-main';
  check('add_feedback: the shared sign-in is refused, the owner may', [await fails('team', 'select public.add_feedback($1, $2)', [evKey, 'nice']), await fails('matt', 'select public.add_feedback($1, $2)', [evKey, 'nice'])], [true, false]);
  await sup(`insert into public.showing_feedback (event_key, property_id, text, by_initials, by_user) values ($1, $2, 'by shared', 'GVC', $3)`, [evKey, ap.live, id.team]);
  check('a feedback delete as the shared sign-in (even its own line): refused; the owner removes it', [await refused('team', `delete from public.showing_feedback where by_user = $1`, [id.team]),
    await refused('matt', `delete from public.showing_feedback where by_user = $1`, [id.team])], [true, false]);
  check('link_showing, save_deal_sellers, save_building by shared: refused', [await fails('team', 'select public.link_showing((select id from public.calendar_events limit 1), $1)', [ap.live]),
    await fails('team', 'select public.save_deal_sellers($1, 1, $2::jsonb)', [ap.nyc, '{"sellers":"x"}']), await fails('team', 'select public.save_building($1, 1, $2::jsonb, $3::jsonb)', ['00000000-0000-0000-0000-000000000000', '{}', '[]'])], [true, true, true]);

  /* ---------- the first claim of a site invite (0041) ---------- */
  check('0041: the first claim of a site invite makes a site member with the invite\'s state, role only is returned', [(await as('sitem', 'select public.claim_member() r')).rows[0].r, (await as('sitem2', 'select public.claim_member() r')).rows[0].r], [{ role: 'site' }, { role: 'site' }]);
  check('0041: the claimed rows are site, NJ, {NJ}; the first one carries the roster id through its invite', [(await sup(`select role, market, markets from public.members where user_id in ($1, $2) order by name`, [id.sitem, id.sitem2])).rows, (await as('sitem', 'select public.my_roster_id() r')).rows[0].r],
    [[{ role: 'site', market: 'NJ', markets: ['NJ'] }, { role: 'site', market: 'NJ', markets: ['NJ'] }], 'tj-verdiglione']);

  /* ---------- a signed-in non-member reads nothing ---------- */
  const tables = (await sup(`select table_name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' order by 1`)).rows.map(r => r.table_name);
  // a row in every table nobody has filled yet, so "0 rows" below means refused, not empty
  const bId = (await sup(`insert into public.buildings (key, label, market) values ('seed-b', 'Seed Building', 'NJ') returning id`)).rows[0].id;
  await sup(`insert into public.building_changes (building_id, field, note) values ($1, 'x', 'n')`, [bId]);
  await sup(`insert into public.places (slug, key, address, market, building_id) values ('seed-place', 'seed-place', '1 Seed St', 'NJ', $1)`, [bId]);
  await sup(`insert into public.de_listings (de_listing_id, feed, kind, raw) values ('seed-de', 'featured', 'sale', '{}')`);
  await sup(`insert into public.deal_seller_changes (property_id, field, new_value) values ($1, 'sellers', 'x')`, [ap.nyc]);
  await sup(`insert into public.floorplans (property_id, version, layout) values ($1, 1, 'current')`, [ap.live]);
  await sup(`insert into public.folder_requests (market, type, address) values ('NJ', 'resale', '1 Seed St')`);
  await sup(`insert into public.google_tokens (user_id, refresh_token) values ($1, 'seed-token')`, [id.stranger]);
  await sup(`insert into public.match_claims (owner_table, owner_id, key) values ('properties', $1, 'M1')`, [ap.live]);
  await sup(`insert into public.streeteasy (property_id, url) values ($1, 'https://streeteasy.com/seed')`, [ap.nyc]);
  await sup(`insert into public.sync_state (kind, checked_at, ok) values ('seed', now(), true)`);
  await sup(`insert into public.todos (body) values ('seed')`);
  await sup(`insert into public.asana_users (gid, name, seen_at) values ('seed-user', 'Made Up Person', now())`);   // 0089: the team's Asana accounts
  await sup(`insert into public.dev_pipeline (asana_gid, name, section, state) values ('seed-pipe', 'Made Up Line', 'Pause', 'FL')`);
  await sup(`insert into public.dev_requests (ask, market, kind, name, address, town) values ('new', 'NJ', 'house', '1 Seed St', '1 Seed St', 'Seedtown')`);
  await sup(`insert into public.dev_asks (kind, market, label, value, asked_by) values ('newline', 'NJ', 'Seed Court', '{"name": "Seed Court"}', 'Seed')`);   // 0073: read by whoever may ask in that market
  await sup(`insert into public.file_marks (property_id, tool, folder_id, keep, move, asked_name) values ($1, 'brochure', 'seed-folder-1', '[]', '[]', 'Seed')`, [ap.live]);   // 0096: read by whoever may ask for that listing
  await sup(`insert into public.job_video (property_id, footage, by_initials, by_user) values ($1, 'seed', 'XX', gen_random_uuid())`, [ap.live]);   // 0087: with its listing
  await sup(`insert into public.job_video_changes (property_id, was, by_user) values ($1, '{}', gen_random_uuid())`, [ap.live]);   // 0087: the owner and the helper
  await sup(`insert into public.piece_asks (id, property_id, job_name, what, note, asked_name) values (gen_random_uuid(), $1, 'Seed', 'other', 'seed', 'Seed')`, [ap.live]);   // 0097: the owner, admin, marketing and the helper read all, anyone else their own
  await sup(`insert into public.piece_ask_tasks (ask_id) select id from public.piece_asks`); await sup(`insert into public.piece_ask_presses (ask_id, action, asked_name, seen) select id, 'take', 'Seed', '{}' from public.piece_asks`);   // 0098: read by the helper only; the pages are given ask_view()
  await sup(`insert into public.lead_days (door_id, day, n) select id, '2026-11-01', 1 from public.lead_doors where unnamed`);
  const dealId = (await sup(`insert into public.deal_records (source, source_tab, address, sale_price) values ('nyc-closed', 'Seed Tab', '1 Seed St', 1000000) returning id`)).rows[0].id;
  await sup(`insert into public.deal_parties (deal_id, role, position, name) values ($1, 'purchaser', 1, 'Seed Buyer')`, [dealId]);
  // 0048: the track record, one row a market, and the sold list it is partly built from
  await sup(`insert into public.deal_closings (market, state, kind, side, address, closed_on, price, price_from) values ('NYC', 'closed', 'sale', 'list', '1 Seed St', '2020-01-02', 1000000, 'list'), ('NJ', 'closed', 'sale', 'buy', '2 Seed St', '2021-01-02', 1000000, 'list'), ('FL', 'closed', 'rental', 'buy', '3 Seed St', '2022-01-02', null, null)`);
  await sup(`insert into public.deal_sold_list (market, address, price, closed_on) values ('NYC', '1 Seed St', 1000000, '2020-01-02')`);
  await sup(`insert into public.deal_points (key, market, status, lat, lng, source) values ('NYC|1 seed st|', 'NYC', 'placed', 40.7, -73.9, 'geosearch')`);   // 0056: where it is on the map
  await sup(`insert into public.client_deal_agents (market, kind, address, asana_gids, agents, chosen_by) values ('NJ', 'sale', '1 Seed St', '{1}', '{katie-cook}', 'x')`);   // 0083: read by the owner and the helper; the pages ask client_deals()
  await sup(`insert into public.buy_side_answers (task_gid, ours, answered_by) values ('1', true, 'x')`);   // 0091: read by the owner, admins, ops and the helper
  await sup(`insert into public.deal_address_fixes (market, was, zip, lat, lng, found_in) values ('NYC', '1 Seed St', '10001', 40.7, -73.9, 'one; two')`);   // 0057: read by the helper only
  await sup(`insert into public.source_findings (property_id, field, asana_field, says, fix) values ($1, 'propertyType', 'Property Type', 'the building is a co-op', 'Change it to Co-op')`, [ap.nyc]);   // 0061: read by the helper only
  await sup(`insert into public.notices (job, n) values ('a seed job', 1)`);   // 0077: read by the owner and the helper only
  const rowCount = {};
  for (const t of tables) rowCount[t] = (await sup('select count(*)::int n from public.' + t)).rows[0].n;
  check('every public table has at least one row before the sweep (so 0 rows means refused)', tables.filter(t => rowCount[t] === 0), []);
  const strangerReads = {}, tvReads = {};
  for (const t of tables) { strangerReads[t] = await n('stranger', 'public.' + t); tvReads[t] = await n('tv', 'public.' + t); }
  const leaked = (m) => Object.keys(m).filter(t => m[t] !== 0 && m[t] !== 'denied');
  check('a signed-in non-member reads 0 rows from every public table (or is denied)', leaked(strangerReads), []);
  check('the TV login reads 0 rows from every public table (or is denied)', leaked(tvReads), []);
  check('a non-member and the TV login read no storage.objects row', [await n('stranger', 'storage.objects'), await n('tv', 'storage.objects')], [0, 0]);
  // the owner reads every table with a row in it, except the two nobody signed in can read at all (a token store and the TV logins)
  // and the sold list, which only the helper reads (0048: a page reads deal_closings), and the map's points (0056: a page calls team_deal_points)
  const closedToAll = ['google_tokens', 'screen_logins'], helperOnly = ['deal_sold_list', 'deal_points', 'deal_address_fixes', 'source_findings', 'piece_ask_tasks', 'piece_ask_presses'];
  const ownerReads = {}; for (const t of tables) ownerReads[t] = await n('matt', 'public.' + t);
  check('control: the owner reads more than 0 rows from every table the others were refused (so 0 means refused, not empty)', tables.filter(t => closedToAll.indexOf(t) === -1 && helperOnly.indexOf(t) === -1 && !(ownerReads[t] > 0)), []);
  check('control: what a check of the sources found (0061) reads 0 rows for the owner and 1 for the helper', [ownerReads.source_findings, await n('helper', 'public.source_findings')], [0, 1]);
  check('control: the sold list and the map\'s points read 0 rows for the owner and 1 for the helper', [ownerReads.deal_sold_list, await n('helper', 'public.deal_sold_list'), ownerReads.deal_points, await n('helper', 'public.deal_points'), ownerReads.deal_address_fixes, await n('helper', 'public.deal_address_fixes')], [0, 1, 0, 1, 0, 1]);
  check('control: an ask\'s task and its presses (0098) read 0 rows for the owner and 1 for the helper', [ownerReads.piece_ask_tasks, await n('helper', 'public.piece_ask_tasks'), ownerReads.piece_ask_presses, await n('helper', 'public.piece_ask_presses')], [0, 1, 0, 1]);
  check('control: the two tables closed to everyone are denied to the owner too', closedToAll.map(t => ownerReads[t]), ['denied', 'denied']);
  check('screen_logins is closed to every signed-in role and to anon (permission denied, not 0 rows)', await Promise.all(['matt', 'helper', 'team', 'adminu', 'stranger', 'tv', 'anon'].map(w => n(w, 'public.screen_logins'))), Array(7).fill('denied'));
  check('screen_logins cannot be written by anyone signed in', await Promise.all(['matt', 'tv', 'stranger'].map(w => fails(w, `insert into public.screen_logins (user_id) values ($1)`, [id.stranger]))), [true, true, true]);
  // a site lead (0041): a member of nothing, whatever his members row says
  const siteReads = {}; for (const t of tables) siteReads[t] = await n('sitem', 'public.' + t);
  check('0041: a site lead reads 0 rows from every public table (or is denied), his own members row included', leaked(siteReads), []);
  check('0041: a site lead reads no storage.objects row (the photo policy is on is_member), and there are rows to read', [await n('sitem', 'storage.objects'), (await sup('select count(*)::int n from storage.objects')).rows[0].n > 0], [0, true]);
  check('0041: my_member gives him his own row and nothing else, five columns; the owner gets only the owner\'s', [(await as('sitem', 'select * from public.my_member()')).rows, (await as('matt', 'select count(*)::int n from public.my_member()')).rows[0].n],
    [[{ name: 'TJ Verdiglione', initials: 'TV', role: 'site', market: 'NJ', markets: ['NJ'] }], 1]);
  check('0041: is_member is false for him, member_role says site, and he carries a roster id (so add_feedback\'s agent rule would have let him in)', [(await as('sitem', 'select public.is_member() a, public.member_role() b, public.my_roster_id() c')).rows[0]], [{ a: false, b: 'site', c: 'tj-verdiglione' }]);
  const KEYS = o => Object.keys(o).sort();
  const siteBoard = async w => (await as(w, 'select public.site_board() b')).rows[0].b;
  const sb = await siteBoard('sitem');
  check('0041: site_board gives a site lead the read time and developments, and a development only slug, label, market, town, tasks, and whether its Asana project is gone', [KEYS(sb), sb.developments.length > 0, sb.developments.every(d => JSON.stringify(KEYS(d)) === JSON.stringify(['gone', 'label', 'market', 'slug', 'tasks', 'town']))], [['developments', 'read_at'], true, true]);
  check('0041: site_board answers a site lead NJ developments only, and nothing of the schedule\'s phases, hints, folder or notes', [sb.developments.map(d => d.market).filter((m, i, l) => l.indexOf(m) === i), JSON.stringify(sb).indexOf(SECRET)], [['NJ'], -1]);
  check('0041: site_board is refused to an agent, a marketing member, the helper, the shared sign-in, the TV login, a stranger and anon', await Promise.all(['agentu', 'mktg', 'helper', 'team', 'tv', 'stranger', 'anon'].map(w => fails(w, 'select public.site_board()'))), Array(7).fill(true));
  check('0041: site_board is allowed to the owner, an admin and an ops member', await Promise.all(['matt', 'adminu', 'jamesu'].map(w => fails(w, 'select public.site_board()'))), [false, false, false]);
  check('0041: a site lead\'s own writes are refused too: no insert, update or delete on members, invites or properties', await Promise.all([`insert into public.members (user_id, name, initials, role) values ('${id.stranger}', 'x', 'x', 'owner')`, `update public.members set role = 'owner' where true returning 1`, `update public.invites set role = 'admin' where true returning 1`, `delete from public.properties returning 1`].map(q => refused('sitem', q))), Array(4).fill(true));
  // the deal records (0040, D153): the owner, an admin and ops, and the helper's account; nobody else, whatever their sign-in
  const dealReads = {}; for (const w of ['matt', 'adminu', 'jamesu', 'helper', 'mktg', 'agentu', 'team', 'tv', 'sitem', 'stranger', 'anon']) dealReads[w] = [await n(w, 'public.deal_records'), await n(w, 'public.deal_parties')];
  check('0040: deal records and their people: read by the owner, an admin, ops and the helper; 0 rows for marketing, an agent, the shared sign-in, the TV login, a site lead and a stranger; anon denied', dealReads,
    { matt: [1, 1], adminu: [1, 1], jamesu: [0, 0] /* 0048: New Jersey and Florida; the seeded sheet is New York's */, helper: [1, 1], mktg: [0, 0], agentu: [0, 0], team: [0, 0], tv: [0, 0], sitem: [0, 0], stranger: [0, 0], anon: ['denied', 'denied'] });
  // the track record (0048): the same people, an ops manager in their own markets, and nobody else
  const trackReads = {}; for (const w of ['matt', 'adminu', 'jamesu', 'karlu', 'helper', 'mktg', 'agentu', 'team', 'tv', 'sitem', 'stranger', 'anon']) trackReads[w] = await n(w, 'public.deal_closings');
  check('0048: the track record: every market for the owner, an admin and the helper; NJ and FL for James, FL for Karl; nothing for marketing, an agent, the shared sign-in, the TV login, a site lead and a stranger; anon denied', trackReads,
    { matt: 3, adminu: 3, jamesu: 2, karlu: 1, helper: 3, mktg: 0, agentu: 0, team: 0, tv: 0, sitem: 0, stranger: 0, anon: 'denied' });
  // 0050: the same deals for agents and marketing, from a function that has no price to give
  await sup(`insert into public.deal_closings (market, state, kind, side, address, deal_id, asana_gids) values ('NYC', 'contract', 'sale', 'buy', '4 Seed Contract St', $1, '{1200000000000009}')`, [dealId]);
  await sup(`update public.deal_closings set deal_id = $1, asana_gids = '{1200000000000008}' where address = '1 Seed St'`, [dealId]);
  const teamRows = async w => (await as(w, 'select * from public.team_track_record()')).rows;
  const COLS50 = ['address', 'agents', 'building', 'kind', 'market', 'side', 'town', 'unit', 'year'];
  for (const w of ['agentu', 'mktg']) {
    const got = await teamRows(w), said = JSON.stringify(got);
    check('0050: ' + w + ' gets every closed deal in every market, newest year first, and no deal under contract', got.map(r => [r.market, r.address, r.year]), [['FL', '3 Seed St', 2022], ['NJ', '2 Seed St', 2021], ['NYC', '1 Seed St', 2020]]);
    check('0050: ' + w + ' gets nine columns and none is a price, a day, an id, a deal sheet or an Asana number', got.map(r => Object.keys(r).sort()), [COLS50, COLS50, COLS50]);
    check('0050: ' + w + ': no price, day, sheet id or Asana number is anywhere in the answer', [/1000000/.test(said), /\d{4}-\d{2}-\d{2}/.test(said), said.includes(dealId), /12000000/.test(said), /price|deal_id|gid|closed_on/i.test(said)], Array(5).fill(false));
    check('0050: ' + w + ' cannot ask the function for a price, or read the table behind it', [await fails(w, 'select price from public.team_track_record()'), await fails(w, 'select closed_on from public.team_track_record()'), await n(w, 'public.deal_closings'), await n(w, 'public.deal_records'), await n(w, 'public.deal_parties')], [true, true, 0, 0, 0]);
  }
  const count50 = {}; for (const w of ['matt', 'adminu', 'jamesu', 'karlu', 'helper', 'team', 'tv', 'sitem', 'stranger']) count50[w] = (await teamRows(w)).length;
  check('0050: the owner and an admin get every market, an ops manager their own; the helper, the shared sign-in, the TV login, a site lead and a stranger get no row', count50, { matt: 3, adminu: 3, jamesu: 2, karlu: 1, helper: 0, team: 0, tv: 0, sitem: 0, stranger: 0 });
  check('0050: anon cannot call it', await fails('anon', 'select * from public.team_track_record()'), true);
  // our own purchase on the record: everybody but an agent keeps it
  await sup(`update public.deal_closings set our_purchase = true where address = '2 Seed St'`);
  const ours = {}; for (const w of ['agentu', 'mktg', 'matt', 'adminu', 'jamesu']) ours[w] = (await teamRows(w)).some(r => r.address === '2 Seed St');
  check('our own purchase: not given to an agent, kept by everybody else, and its other deals stay', [ours, (await teamRows('agentu')).length], [{ agentu: false, mktg: true, matt: true, adminu: true, jamesu: true }, 2]);
  {
    const fs = require('fs'), path = require('path'), up = path.join(__dirname, '..', 'supabase/migrations'), f = fs.readdirSync(up).find(x => /_our_purchases_on_the_record\.sql$/.test(x)), read = p => fs.readFileSync(p, 'utf8');
    await db.exec('reset role'); await db.exec(read(path.join(up, '../undo', f.slice(0, 4) + '_undo.sql')));
    check('its undo: an agent has the row again, and the mark is gone', [(await teamRows('agentu')).some(r => r.address === '2 Seed St'), (await sup(`select count(*)::int n from information_schema.columns where table_name = 'deal_closings' and column_name = 'our_purchase'`)).rows[0].n], [true, 0]);
    await db.exec('reset role'); await db.exec(read(path.join(up, f)));
  }
  // two deals of one year, the later one first by address, one of them in a building we know: the order must not give the day away
  const bld = (await sup('select id, label from public.buildings limit 1')).rows[0];
  await sup(`insert into public.deal_closings (market, state, kind, side, address, closed_on, building_id) values ('NYC', 'closed', 'sale', 'list', '7 Seed St', '2019-02-01', $1), ('NYC', 'closed', 'sale', 'list', '6 Seed St', '2019-01-01', null), ('NYC', 'closed', 'sale', 'list', '8 Seed St', '2019-03-01', null)`, [bld.id]);
  check('0050: within a year the rows come by address, never by day, and a building comes by its name', (await teamRows('agentu')).filter(r => r.year === 2019).map(r => [r.address, r.building]), [['6 Seed St', null], ['7 Seed St', bld.label], ['8 Seed St', null]]);
  await sup(`delete from public.deal_closings where address in ('6 Seed St', '7 Seed St', '8 Seed St')`);
  const jm = (await sup('select markets from public.members where user_id = $1', [id.jamesu])).rows[0].markets;
  await sup('update public.members set markets = null where user_id = $1', [id.jamesu]);   // the table refuses an empty list, so null is the only "none"
  const none50 = (await teamRows('jamesu')).length;
  await sup('update public.members set markets = $2 where user_id = $1', [id.jamesu, jm]);
  check('0050: an ops manager with no markets gets no row', none50, 0);
  await sup('update public.members set active = false where user_id = $1', [id.agentu]);
  check('0050: an agent who is switched off gets no row', (await teamRows('agentu')).length, 0);
  await sup('update public.members set active = true where user_id = $1', [id.agentu]);
  check('0048: may_read_deal_market is false in every market for the same six, and anon cannot call it',
    [(await Promise.all(['mktg', 'agentu', 'team', 'tv', 'sitem', 'stranger'].map(w => as(w, `select public.may_read_deal_market('NYC') or public.may_read_deal_market('NJ') or public.may_read_deal_market('FL') r`).then(r => r.rows[0].r)))), await fails('anon', `select public.may_read_deal_market('NJ')`)], [Array(6).fill(false), true]);
  check('0048: only the helper may replace either set', await Promise.all(['matt', 'adminu', 'jamesu', 'mktg', 'agentu', 'team', 'tv', 'sitem', 'stranger', 'anon'].map(async w => [await fails(w, `select public.replace_deal_closings('[{"market":"NJ","state":"closed","kind":"sale","address":"x"}]'::jsonb, true)`), await fails(w, `select public.replace_deal_sold_list('[{"market":"NJ","address":"x","price":1,"closed_on":"2020-01-01"}]'::jsonb, true)`)].every(Boolean))), Array(10).fill(true));
  check('0040: may_read_deals is false for marketing, an agent, the shared sign-in, the TV login, a site lead and a stranger, and anon cannot call it',
    [await Promise.all(['mktg', 'agentu', 'team', 'tv', 'sitem', 'stranger'].map(w => as(w, 'select public.may_read_deals() r').then(r => r.rows[0].r))), await fails('anon', 'select public.may_read_deals()')], [Array(6).fill(false), true]);
  check('0040: none of them writes a record or a person either', await Promise.all(['mktg', 'agentu', 'team', 'tv', 'sitem', 'stranger', 'adminu', 'jamesu'].map(async w => [await fails(w, `insert into public.deal_records (source, source_tab) values ('nyc-closed', $1)`, ['w-' + w]),
    await refused(w, `update public.deal_records set sale_price = 1 where id = $1 returning id`, [dealId]), await refused(w, `delete from public.deal_parties where deal_id = $1 returning id`, [dealId])].every(Boolean))), Array(8).fill(true));
  check('anon reads no table row', (await Promise.all(tables.map(t => n('anon', 'public.' + t)))).filter(x => x !== 0 && x !== 'denied'), []);
  check('screen_logins: RLS is on and it has no policy', [(await sup(`select relrowsecurity from pg_class where relname = 'screen_logins'`)).rows[0].relrowsecurity, (await sup(`select count(*)::int n from pg_policies where tablename = 'screen_logins'`)).rows[0].n], [true, 0]);
  check('screen_logins: seeded for the confirmed tv account only', (await sup('select user_id from public.screen_logins')).rows.map(r => r.user_id), [id.tv]);

  /* ---------- tv_board: who may call it ---------- */
  const board = async (who, m) => JSON.parse(JSON.stringify((await as(who, 'select public.tv_board($1) b', [m])).rows[0].b));
  check('tv_board: the TV login and the owner may call it', [await fails('tv', "select public.tv_board('NJ')"), await fails('matt', "select public.tv_board('NJ')")], [false, false]);
  check('tv_board: refused to a team member, an admin, an ops manager, marketing, the shared sign-in, the helper, a non-member, anon and nobody signed in',
    await Promise.all(['agentu', 'adminu', 'karlu', 'mktg', 'team', 'helper', 'stranger', 'anon'].map(w => fails(w, "select public.tv_board('NJ')"))).then(async r => r.concat([await sup("select public.tv_board('NJ')").then(() => false, () => true)])), Array(9).fill(true));
  check('tv_board: a bad market is refused', await Promise.all(['CT', 'nj', '', null].map(m => fails('tv', 'select public.tv_board($1)', [m]))), Array(4).fill(true));
  await sup(`update public.members set active = false where user_id = $1`, [id.matt]);
  check('tv_board: an inactive owner is refused', await fails('matt', "select public.tv_board('NJ')"), true);
  await sup(`update public.members set active = true where user_id = $1`, [id.matt]);

  /* ---------- tv_board: the allow-list ---------- */
  const PROP_KEYS = ['id', 'slug', 'label', 'kind', 'market', 'stage', 'side', 'dev_project_id', 'place_id', 'asana_gid', 'match', 'scan', 'drive_folder', 'folder_state', 'asana', 'de_listing_id', 'core', 'de', 'milestones'];
  const CORE_KEYS = ['address', 'unit', 'city', 'town', 'neighborhood', 'agentIds', 'suggestedAgentIds', 'price', 'beds', 'baths'];
  const DE_KEYS = ['price', 'beds', 'baths', 'status', 'cover'];   // 0037: the cover photo's address
  const MS_KEYS = ['pitchedOn', 'listedOn', 'acceptedOfferOn', 'contractOn', 'ccOn', 'closedOn'];
  const DEV_MS = ['agreement', 'landClosed', 'architecturals', 'permits', 'renders', 'finishes', 'floorplans', 'branding', 'listingAgreement', 'websiteLive', 'groundbreaking', 'launchEvent', 'showingAssets', 'listedUnits', 'construction', 'tco', 'contractsSales', 'closedOut'];
  const PITCH_KEYS = ['id', 'slug', 'label', 'market', 'outcome', 'pitched_on', 'version', 'folder_state', 'drive_folder'];
  const DEVP_KEYS = ['id', 'slug', 'label', 'market', 'archived_at', 'size_band', 'milestones', 'status', 'facts', 'overview', 'house_listing_id'];   // 0036: status, kind, unit counts; 0080: which listing is its house
  const EV_KEYS = ['starts_at', 'all_day', 'place'];
  // every key at every depth, against its own list; anything else is a violation, named by its path
  function violations(b) {
    const bad = [];
    const keysIn = (o, allowed, p) => { if (o === null || typeof o !== 'object' || Array.isArray(o)) return false; Object.keys(o).forEach(k => { if (allowed.indexOf(k) === -1) bad.push(p + '.' + k); }); return true; };
    keysIn(b, ['properties', 'pitches', 'devProjects', 'events'], 'board');
    (b.properties || []).forEach((r, i) => {
      const p = 'properties[' + i + ']';
      keysIn(r, PROP_KEYS, p); keysIn(r.core, CORE_KEYS, p + '.core'); keysIn(r.de, DE_KEYS, p + '.de'); keysIn(r.milestones, MS_KEYS, p + '.milestones');
      Object.keys(r.milestones || {}).forEach(k => { const v = r.milestones[k]; if (typeof v !== 'string' && !keysIn(v, ['on', 'planned'], p + '.milestones.' + k)) bad.push(p + '.milestones.' + k + ' type'); });
      ['agentIds', 'suggestedAgentIds'].forEach(k => { if (r.core && r.core[k] !== undefined && !(Array.isArray(r.core[k]) && r.core[k].every(x => typeof x === 'string'))) bad.push(p + '.core.' + k + ' shape'); });
      ['match', 'scan', 'drive_folder', 'folder_state', 'de_listing_id'].forEach(k => { if (r[k] !== null) bad.push(p + '.' + k + ' not null'); });
      // 0080: a house development's home carries the name of its Asana section, and nothing else of its task
      if (r.asana !== null && !(keysIn(r.asana, ['section'], p + '.asana') && (r.asana.section === null || typeof r.asana.section === 'string'))) bad.push(p + '.asana shape');
    });
    (b.pitches || []).forEach((r, i) => { keysIn(r, PITCH_KEYS, 'pitches[' + i + ']'); ['version', 'folder_state', 'drive_folder'].forEach(k => { if (r[k] !== null) bad.push('pitches[' + i + '].' + k + ' not null'); }); });
    (b.devProjects || []).forEach((r, i) => {
      const p = 'devProjects[' + i + ']';
      keysIn(r, DEVP_KEYS, p); keysIn(r.milestones, DEV_MS, p + '.milestones');
      Object.keys(r.milestones || {}).forEach(k => keysIn(r.milestones[k], ['done', 'off', 'inProgress'], p + '.milestones.' + k));
      if (r.facts !== undefined) { keysIn(r.facts, ['kind', 'homes'], p + '.facts'); if (r.facts.homes !== undefined && r.facts.homes !== 1 && r.facts.homes !== 2) bad.push(p + '.facts.homes type'); }
      if (r.house_listing_id !== null && typeof r.house_listing_id !== 'string') bad.push(p + '.house_listing_id type');
      if (r.overview !== undefined) { keysIn(r.overview, ['units'], p + '.overview'); keysIn(r.overview.units, ['total', 'seen', 'contract', 'sold'], p + '.overview.units'); Object.keys((r.overview || {}).units || {}).forEach(k => { if (typeof r.overview.units[k] !== 'number') bad.push(p + '.overview.units.' + k + ' type'); }); }
      if (r.status !== undefined && typeof r.status !== 'string') bad.push(p + '.status type');
    });
    (b.events || []).forEach((r, i) => keysIn(r, EV_KEYS, 'events[' + i + ']'));
    return bad;
  }
  const canon = o => Array.isArray(o) ? o.map(canon) : o && typeof o === 'object' ? Object.keys(o).sort().reduce((a, k) => (a[k] = canon(o[k]), a), {}) : o;
  const bd = {};
  for (const m of ['NYC', 'NJ', 'FL']) bd[m] = await board('tv', m);
  check('tv_board: the top level is exactly the four parts', Object.keys(bd.NJ).sort(), ['devProjects', 'events', 'pitches', 'properties']);
  check('tv_board: every key at every depth is on the allow-list (NYC, NJ, FL, and for the owner)', [violations(bd.NYC), violations(bd.NJ), violations(bd.FL), violations(await board('matt', 'NJ'))], [[], [], [], []]);
  check('tv_board: the same answer for the TV login and the owner', await board('matt', 'NJ'), bd.NJ);
  const text = JSON.stringify(bd);
  // 0036: a development's kind is its one fact on the board
  check('tv_board: no closePrice or contractPrice, no seller, note, folder, link or secret text anywhere', [/closePrice/i.test(text), /contractPrice/i.test(text), /seller/i.test(text), text.indexOf(SECRET) !== -1, /listingUrl|permalink|openHouses|bySource|facts|notes/.test(text.replace(/"facts":\{("kind":"(sfh|multi)")?\}/g, '')), /850000|870000|777777/.test(text)],
    [false, false, false, false, false, false]);
  const byslug = {}; bd.NJ.properties.forEach(r => { byslug[r.slug] = r; });
  check('tv_board NJ: the listings and the Pitch-stage lead of the state, not a sold one, our own purchase, another state or a development unit',
    Object.keys(byslug).sort(), ['1-main-st', '2-oak-st', '3-elm-st', '8-pine-st']);
  check("tv_board NJ: a development's unit never appears as a property; the development is one row, the archived and other-state ones are not",
    [bd.NJ.properties.some(r => r.id === ap.unit || r.dev_project_id !== null), bd.NJ.devProjects.map(d => d.label)], [false, ['NJ Tower']]);
  check('tv_board: a Prep row returns its asking price (core, and Elliman\'s when it has one)', [byslug['2-oak-st'].core.price, byslug['2-oak-st'].stage, byslug['1-main-st'].de.price, byslug['1-main-st'].core.price], [500000, 'Prep', 950000, 900000]);
  check('tv_board: a Pitch-stage property is on the board', [byslug['3-elm-st'].stage, byslug['3-elm-st'].milestones], ['Pitch', { pitchedOn: { on: '2026-12-02', planned: false } }]);
  check('tv_board: a string milestone survives as a string; an object keeps on and planned only; keys the page does not read are dropped',
    canon(byslug['1-main-st'].milestones), canon({ listedOn: { on: '2026-12-01', planned: false }, contractOn: '2026-12-20', ccOn: { on: '2027-01-05', planned: true }, closedOn: { on: '2027-02-01', planned: true } }));
  check('tv_board: the deal is named by what buildJobs reads (label, asana id, address, agents, beds, baths)', [byslug['1-main-st'].label, byslug['1-main-st'].asana_gid, byslug['1-main-st'].core.address, byslug['1-main-st'].core.agentIds, byslug['1-main-st'].core.suggestedAgentIds, byslug['1-main-st'].de.beds, byslug['1-main-st'].core.baths],
    ['Main St label', 'g1', '1 Main St', ['agent-a'], ['agent-b'], 3, 2]);
  check('tv_board: open pitches only (not won, not lost, not another state)', bd.NJ.pitches.map(q => [q.label, q.outcome, q.pitched_on, q.drive_folder]), [['NJ pitch', 'open', '2026-12-03', null]]);
  check("tv_board: a development's milestones are done flags only, known keys only", canon(bd.NJ.devProjects[0].milestones), canon({ agreement: { done: true }, renders: { done: false } }));
  check('tv_board: each state sees only its own (NYC board has the NYC listing and pitch, FL the FL development)', [bd.NYC.properties.map(r => r.slug), bd.NYC.pitches.map(q => q.label), bd.FL.devProjects.map(d => d.label), bd.FL.properties.length], [['6-nyc-st'], ['NYC pitch'], ['FL Tower'], 0]);
  check('tv_board: open houses in the next two weeks on the listed deals only: an open house with a null event market on an NJ deal shows on the NJ board, a cancelled, far, past, showing, unit, sold or untied one does not',
    bd.NJ.events.map(e => e.place), ['Main St label', 'Oak St label']);
  check('tv_board: an event carries when, all day and the deal name, nothing else', bd.NJ.events.map(e => Object.keys(e).sort()), [['all_day', 'place', 'starts_at'], ['all_day', 'place', 'starts_at']]);
  check('tv_board: the NYC board has the NYC open house, an event whose own market says NYC but whose deal is NJ stays off it', bd.NYC.events.map(e => e.place), ['NYC St']);
  check('tv_board: the board does not change what a TV login can read directly (still nothing)', [await n('tv', 'public.properties'), await n('tv', 'public.deal_sellers'), await n('tv', 'public.dev_budgets'), await n('tv', 'public.calendar_events'), await n('tv', 'public.members'), await n('tv', 'public.invites')], [0, 0, 0, 0, 0, 0]);

  /* ---------- tv_board: a picked key holding an object or a list leaks nothing ---------- */
  // every picked key carries an object (or a list of objects) with a marker inside it; only text and numbers may pass
  const LK = 'LEAKMARK';
  const trap = () => ({ value: 1, bySource: { secret: LK }, note: LK });
  const trapCore = {}; for (const k of ['address', 'unit', 'city', 'town', 'neighborhood', 'price', 'beds', 'baths']) trapCore[k] = trap();
  trapCore.agentIds = [{ id: LK }, 'real-agent', [LK], 7, null]; trapCore.suggestedAgentIds = { a: LK };
  const trapDe = {}; for (const k of ['price', 'beds', 'baths', 'status', 'cover']) trapDe[k] = [trap()];
  const trapMs = {}; for (const k of MS_KEYS) trapMs[k] = { on: { x: LK }, planned: LK, source: LK };
  const okId = (await sup(`insert into public.properties (slug, label, market, stage, core, de, milestones) values ('trap-1', 'Trap One', 'FL', 'Live', $1, $2, $3) returning id`,
    [JSON.stringify(trapCore), JSON.stringify(trapDe), JSON.stringify(trapMs)])).rows[0].id;
  const oddId = (await sup(`insert into public.properties (slug, label, market, stage, core, de, milestones) values ('trap-2', 'Trap Two', 'FL', 'Prep', $1, '{"cover": {"url": "https://x.example/LEAKMARK.jpg"}}', $2) returning id`,
    [JSON.stringify({ address: '2 Odd St', price: 250000, agentIds: 'LEAKMARK', suggestedAgentIds: ['a-1', 'a-2'], beds: true }),
     JSON.stringify({ contractOn: '2026-12-01 ' + LK, ccOn: { on: '2027-01-05', planned: true, extra: LK }, closedOn: { on: '2026-12-01 ' + LK, planned: '2026-12-02 ' + LK }, listedOn: 12345, pitchedOn: ['2026-01-01'], acceptedOfferOn: '2026-12-09T10:00:00Z' })])).rows[0].id;
  const trapBoard = await board('tv', 'FL');
  const trapText = JSON.stringify(trapBoard);
  const trapOne = trapBoard.properties.find(r => r.id === okId), trapTwo = trapBoard.properties.find(r => r.id === oddId);
  check('tv_board: nothing seeded under a picked key (an object, a list of objects) reaches the board', [trapText.indexOf(LK), violations(trapBoard)], [-1, []]);
  check('tv_board: a picked core or Elliman value is text or a number, never an object, a list or a flag',
    trapBoard.properties.every(r => [r.core, r.de].every(o => Object.keys(o).every(k => ['agentIds', 'suggestedAgentIds'].indexOf(k) !== -1 || ['string', 'number'].indexOf(typeof o[k]) !== -1))), true);
  check('tv_board: an object under every picked key is simply left out (agents keep their text ids only)', [trapOne.core, trapOne.de, trapOne.milestones], [{ agentIds: ['real-agent'] }, {}, {}]);
  check('tv_board: a milestone keeps only a date as text or {on: a date, planned: true or false}; text that is not a date, numbers and lists are dropped',
    canon(trapTwo.milestones), canon({ ccOn: { on: '2027-01-05', planned: true }, acceptedOfferOn: '2026-12-09T10:00:00Z' }));
  check('tv_board: real values still pass (text, a number, a list of text ids); a non-list agents value and a flag are dropped',
    [trapTwo.core.address, trapTwo.core.price, trapTwo.core.suggestedAgentIds, trapTwo.core.agentIds === undefined, trapTwo.core.beds === undefined], ['2 Odd St', 250000, ['a-1', 'a-2'], true, true]);
  // 0037: a cover is a plain https address or nothing
  const covId = async (slug, cover) => (await sup(`insert into public.properties (slug, label, market, stage, de) values ($1, $1, 'FL', 'Live', $2) returning id`, [slug, JSON.stringify({ cover })])).rows[0].id;
  const covIds = [await covId('trap-cov-ok', 'https://media.example.com/a.jpg'), await covId('trap-cov-http', 'http://media.example.com/a.jpg'), await covId('trap-cov-js', 'javascript:alert(1)'),
    await covId('trap-cov-data', 'data:image/png;base64,AAAA'), await covId('trap-cov-sp', 'https://media.example.com/a.jpg onerror=x'), await covId('trap-cov-num', 7)];
  const covBoard = (await board('tv', 'FL')).properties.filter(r => /^trap-cov-/.test(r.slug));
  check('tv_board: a cover photo reaches the board only as a plain https address (not http, javascript:, data:, one with a space, or a number)',
    covBoard.map(r => [r.slug, r.de.cover]).sort(), [['trap-cov-data', undefined], ['trap-cov-http', undefined], ['trap-cov-js', undefined], ['trap-cov-num', undefined], ['trap-cov-ok', 'https://media.example.com/a.jpg'], ['trap-cov-sp', undefined]]);
  await sup(`delete from public.properties where id = any($1)`, [covIds]);
  check('tv_board: the helper functions are not callable by anyone signed in or by anon', await Promise.all(['tv', 'matt', 'anon'].map(w => fails(w, "select public.tv_scalar('1'::jsonb)"))), [true, true, true]);
  await sup(`delete from public.properties where id in ($1, $2)`, [okId, oddId]);

  /* ---------- the TV seed ---------- */
  const seeded = async () => (await sup('select count(*)::int n from public.screen_logins')).rows[0].n;
  await sup('delete from public.screen_logins');
  await sup('update auth.users set email_confirmed_at = null where id = $1', [id.tv]);
  await rerun();
  check('the seed skips an unconfirmed tv account', await seeded(), 0);
  await sup('update auth.users set email_confirmed_at = now() where id = $1', [id.tv]);
  await sup('insert into auth.identities (user_id, provider, email) values ($1, $2, $3)', [id.tv, 'google', 'tv@' + D]);
  await rerun();
  check('the seed skips a confirmed account that has a Google sign-in', await seeded(), 0);
  await sup(`delete from auth.identities where user_id = $1 and provider = 'google'`, [id.tv]);
  await rerun();
  check('the seed lists a confirmed email-and-password account (and again on a rerun)', [await seeded(), (await rerun(), await seeded())], [1, 1]);
  await sup('delete from public.screen_logins');
  await sup(`insert into public.members (user_id, name, initials, role, market, email) values ($1, 'Tv Person', 'TP', 'team', 'NYC', $2)`, [id.tv, 'tv@' + D]);
  await rerun();
  check('the seed skips a confirmed email account that already has a members row (a person, not a screen)', await seeded(), 0);
  await sup('delete from public.members where user_id = $1', [id.tv]);
  await rerun();
  check('and lists it again once it is not a member', await seeded(), 1);
  await sup('delete from auth.users where id = $1', [id.tv]);
  check('deleting the account removes its screen_logins row; the seed is quietly skipped when the account is absent', [await seeded(), await rerun().then(() => true, () => false), await seeded()], [0, true, 0]);
  await user('tv', 'tv@' + D, { provider: 'email' });
  await rerun();
  check('and when Matt makes it later, running the seed again lists it, and it can call tv_board', [await seeded(), await fails('tv', "select public.tv_board('FL')")], [1, false]);
  // the stand-alone seed file Matt runs, in the Claude workspace's exports folder, is the same statement
  const exp = path.join(__dirname, '..', '..', 'GVC Workspace', 'exports', 'stage8-tv-seed-2026-12-12.sql');
  if (fs.existsSync(exp)) {
    await sup('delete from public.screen_logins');
    await db.exec(fs.readFileSync(exp, 'utf8'));
    check('the stand-alone seed file lists the same account, and holds no password', [await seeded(), /password\s*=|crypt\(|secret/i.test(fs.readFileSync(exp, 'utf8').replace(/--.*$/gm, ''))], [1, false]);
    await sup(`insert into public.members (user_id, name, initials, role, market, email) values ($1, 'Tv Person', 'TP', 'team', 'NYC', $2)`, [id.tv, 'tv@' + D]);
    await sup('delete from public.screen_logins');
    await db.exec(fs.readFileSync(exp, 'utf8'));
    check('the stand-alone seed file also skips an account that is a member', await seeded(), 0);
    await sup('delete from public.members where user_id = $1', [id.tv]);
    await sup('delete from public.screen_logins');
    await db.exec(fs.readFileSync(exp, 'utf8'));
  }

  /* ---------- R3 (0043): who may say a listing left the market, and ops' own Errors lines ---------- */
  {
    const SEES = require('../assets/js/who-sees.js');
    await member('opsnyc', 'ops-nyc@' + D, 'ops', 'Ops New York', 'NYC');
    await sup(`update public.members set markets = array['NYC'] where user_id = $1`, [id.opsnyc]);
    await sup(`insert into public.sync_state (kind, checked_at, ok, detail) values ('stage-write', now(), true, 'on')`);
    const ask = (who, pid) => as(who, `select public.ask_stage($1, 'lost') r`, [pid]).then(() => 'asked', e => e.message.replace(/^permission denied.*/, 'refused'));
    const ROLE_OF = { matt: 'owner', adminu: 'admin', opsnyc: 'ops', jamesu: 'ops', mktg: 'marketing', katieu: 'team', team: 'shared', sitem: 'site', helper: 'helper' };
    const asked = {};
    for (const w of Object.keys(ROLE_OF)) { asked[w] = await ask(w, ap.nyc); await sup(`delete from public.asana_writes where field = 'stage'`); }
    check('markStage: ask_stage lets through the owner, an admin and the ops manager whose markets hold the listing\'s; everyone else is refused, an ops manager of another state included',
      asked, { matt: 'asked', adminu: 'asked', opsnyc: 'asked', jamesu: 'not allowed', mktg: 'not allowed', katieu: 'not allowed', team: 'not allowed', sitem: 'not allowed', helper: 'not allowed' });
    check('markStage: the database lets through no role who-sees.js leaves out, and refuses none it names but for the market',
      Object.keys(ROLE_OF).filter(w => (asked[w] === 'asked') !== (SEES.can({ role: ROLE_OF[w] }, 'markStage') && w !== 'jamesu')), []);
    check('markStage: a stranger, the TV login and anon are refused', [await ask('stranger', ap.nyc), await ask('tv', ap.nyc), await ask('anon', ap.nyc)], ['not allowed', 'not allowed', 'refused']);
    check('markStage: New York\'s switch opens nothing in New Jersey, even for its own ops manager and the owner', [await ask('jamesu', ap.live), await ask('matt', ap.live)], ['switched off', 'switched off']);
    // R11 (0052): each market has its own row; the same roles, an ops manager in their own markets
    await sup(`insert into public.sync_state (kind, checked_at, ok, detail) values ('stage-write-nj', now(), true, 'on')`);
    const askedNj = {};
    for (const w of Object.keys(ROLE_OF)) { askedNj[w] = await ask(w, ap.live); await sup(`delete from public.asana_writes where field = 'stage'`); }
    check('markStage: with New Jersey on, the owner, an admin and New Jersey\'s ops manager; New York\'s is refused', askedNj, { matt: 'asked', adminu: 'asked', opsnyc: 'not allowed', jamesu: 'asked', mktg: 'not allowed', katieu: 'not allowed', team: 'not allowed', sitem: 'not allowed', helper: 'not allowed' });
    await sup(`delete from public.sync_state where kind = 'stage-write-nj'`);
    // R11b (0053): back to In Prep to relist, the same people, on its own row
    await sup(`insert into public.sync_state (kind, checked_at, ok, detail) values ('stage-write-prep', now(), true, 'on:NYC')`);
    const askedPrep = {};
    for (const w of Object.keys(ROLE_OF)) { askedPrep[w] = await as(w, `select public.ask_stage($1, 'to-prep') r`, [ap.nyc]).then(() => 'asked', e => e.message.replace(/^permission denied.*/, 'refused')); await sup(`delete from public.asana_writes where field = 'stage'`); }
    check('markStage: back to In Prep to relist is asked by the same people as a take-off', askedPrep, asked);
    await sup(`delete from public.sync_state where kind = 'stage-write-prep'`);
    // a folder: the database and who-sees.js agree for every role in every market
    const MK_OF = { opsnyc: ['NYC'], jamesu: ['NJ', 'FL'] }, differ = [];
    for (const w of Object.keys(ROLE_OF)) for (const m of ['NYC', 'NJ', 'FL']) {
      const db1 = (await as(w, 'select public.may_ask_folder_for($1, null) r', [m])).rows[0].r;
      if (db1 !== (w === 'helper' || SEES.can({ role: ROLE_OF[w], markets: MK_OF[w] }, 'folders', m))) differ.push(w + ' ' + m);
    }
    check('folders: the database and who-sees.js name the same people in the same markets (and the desktop app)', differ, []);
    check('markStage: no refusal left a row, and no one may add an asana_writes row by hand', [(await sup(`select count(*)::int n from public.asana_writes where field = 'stage'`)).rows[0].n,
      await Promise.all(['matt', 'adminu', 'opsnyc', 'mktg', 'team'].map(w => fails(w, `insert into public.asana_writes (property_id, task_gid, field, asana_field, value) values ($1, 'g6', 'stage', 'Listing Status', '"lost"')`, [ap.nyc])))], [0, Array(5).fill(true)]);

    // R9 (0051): the same people may put a listing's dates right in Asana, and only save facts in their own markets
    const FIXF = '🗓️ CC Date';
    await sup(`insert into public.sync_state (kind, checked_at, ok, detail) values ('fix-write', now(), true, 'on:NYC')`);
    await sup(`update public.properties set asana = coalesce(asana, '{}') || jsonb_build_object('gid', asana_gid, 'section', '🟢  Active', 'fields', jsonb_build_object($2::text, null)) where id = $1`, [ap.nyc, FIXF]);
    const askFix = (who, pid) => as(who, `select public.ask_fix($1, '{"ccOn":{"from":null,"to":"2027-03-01"}}'::jsonb) r`, [pid]).then(() => 'asked', e => e.message.replace(/^permission denied.*/, 'refused'));
    const fixed = {};
    for (const w of Object.keys(ROLE_OF)) { fixed[w] = await askFix(w, ap.nyc); await sup(`delete from public.asana_writes where field = 'fix'`); }
    check('fixInAsana: ask_fix lets through the owner, an admin and the ops manager whose markets hold the listing\'s; everyone else is refused',
      fixed, { matt: 'asked', adminu: 'asked', opsnyc: 'asked', jamesu: 'not your market', mktg: 'not allowed', katieu: 'not allowed', team: 'not allowed', sitem: 'not allowed', helper: 'not allowed' });
    check('fixInAsana: the database and who-sees.js name the same people, but for the market', Object.keys(ROLE_OF).filter(w => (fixed[w] === 'asked') !== (SEES.can({ role: ROLE_OF[w] }, 'fixInAsana') && w !== 'jamesu')), []);
    check('fixInAsana: a stranger, the TV login and anon are refused', [await askFix('stranger', ap.nyc), await askFix('tv', ap.nyc), await askFix('anon', ap.nyc)], ['not allowed', 'not allowed', 'refused']);
    await sup(`delete from public.sync_state where kind = 'fix-write'`);

    // the Errors page's claim buttons: match_claims, one policy, can_fix_error(owner_table, owner_id)
    const claim = (who, table, owner) => as(who, `insert into public.match_claims (owner_table, owner_id, key, claimed_at) values ($1, $2, 'R3', now())
      on conflict (owner_table, owner_id, key) do update set claimed_at = now() returning claimed_name`, [table, owner]).then(r => r.rows[0].claimed_name, () => 'refused');
    const unclaim = (who, owner) => refused(who, `update public.match_claims set claimed_at = null where owner_id = $1 and key = 'R3' returning 1`, [owner]);
    const drop = () => sup(`delete from public.match_claims where key = 'R3'`);
    check('fixOwnErrors: an ops manager claims a line on a listing in one of his states (New Jersey and Florida: a New Jersey listing, a development\'s unit there), under his own name',
      [await claim('jamesu', 'properties', ap.live), await claim('jamesu', 'properties', ap.unit), await claim('opsnyc', 'properties', ap.nyc)], ['James Huber', 'James Huber', 'Ops New York']);
    check('fixOwnErrors: and marks it fixed, undoes that, and unclaims (every button is the same policy)',
      [await refused('jamesu', `update public.match_claims set fixed_at = now() where owner_id = $1 and key = 'R3' returning 1`, [ap.live]), await refused('jamesu', `update public.match_claims set fixed_at = null where owner_id = $1 and key = 'R3' returning 1`, [ap.live]), await unclaim('jamesu', ap.live)], [false, false, false]);
    check('fixOwnErrors: not out of his states: a New York listing for the New Jersey manager, a New Jersey listing or a development\'s unit there for the Florida and New York ones',
      [await claim('jamesu', 'properties', ap.nyc), await claim('karlu', 'properties', ap.live), await claim('karlu', 'properties', ap.unit), await claim('opsnyc', 'properties', ap.live), await claim('opsnyc', 'properties', ap.unit)], Array(5).fill('refused'));
    check('fixOwnErrors: nor may he change or remove a claim on another state\'s listing (the row is hidden from his update and delete)',
      [await unclaim('karlu', ap.unit), await refused('karlu', `delete from public.match_claims where owner_id = $1 and key = 'R3'`, [ap.unit]), await refused('opsnyc', `delete from public.match_claims where owner_id = $1 and key = 'M1'`, [ap.live])], [true, true, true]);
    check('fixOwnErrors: a development\'s own line (its owner is the development, not a property) stays closed to every ops manager, in his state or not',
      [await claim('jamesu', 'dev_projects', devNj), await claim('karlu', 'dev_projects', devNj), await claim('opsnyc', 'dev_projects', devNj)], ['refused', 'refused', 'refused']);
    check('fixOwnErrors: an ops manager cannot write a dev_projects claim even with the id of a property in his own market (the policy asks about the owner\'s table as well as its id)',
      [await claim('jamesu', 'dev_projects', ap.live), await claim('jamesu', 'dev_projects', ap.unit), await claim('opsnyc', 'dev_projects', ap.nyc), await claim('opsnyc', 'pitches', ap.nyc),
        (await sup(`select count(*)::int n from public.match_claims where key = 'R3' and owner_table <> 'properties'`)).rows[0].n], ['refused', 'refused', 'refused', 'refused', 0]);
    check('fixOwnErrors: nor may he turn a claim he made on his own listing into a development\'s (the check side of the same policy)', await (async () => {
      await claim('jamesu', 'properties', ap.live);
      const r = await refused('jamesu', `update public.match_claims set owner_table = 'dev_projects' where owner_id = $1 and key = 'R3' returning 1`, [ap.live]);
      return [r, (await sup(`select owner_table from public.match_claims where owner_id = $1 and key = 'R3'`, [ap.live])).rows.map(x => x.owner_table)]; })(), [true, ['properties']]);
    check('fixErrors: marketing, an admin and the owner claim any line as before, a development\'s too',
      [await claim('mktg', 'properties', ap.nyc), await claim('adminu', 'properties', ap.live), await claim('matt', 'dev_projects', devNj), await claim('mktg', 'dev_projects', devNj)].map(x => x !== 'refused'), [true, true, true, true]);
    check('an agent, a site lead, the shared sign-in, the helper, a stranger and anon claim nothing, in their own state or any',
      await Promise.all([['katieu', ap.nyc], ['agentu', ap.live], ['sitem', ap.live], ['sitem2', ap.unit], ['team', ap.live], ['helper', ap.live], ['stranger', ap.live], ['anon', ap.live]].map(([w, o]) => claim(w, 'properties', o))), Array(8).fill('refused'));
    check('an ops manager with no state set claims nothing', await (async () => { await sup('update public.members set markets = null, market = null where user_id = $1', [id.opsnyc]); const r = await claim('opsnyc', 'properties', ap.nyc);
      await sup(`update public.members set markets = array['NYC'] where user_id = $1`, [id.opsnyc]); return r; })(), 'refused');
    check('the office reads the claims; an agent (who has no Errors page), a site lead and a stranger read none', [await n('katieu', 'match_claims') > 0, await n('jamesu', 'match_claims') > 0, await n('sitem', 'match_claims'), await n('stranger', 'match_claims')], [false, true, 0, 0]);
    await drop();
    await sup(`delete from public.sync_state where kind = 'stage-write'`);
    await sup('delete from public.members where user_id = $1', [id.opsnyc]);
    await sup('delete from auth.users where id = $1', [id.opsnyc]);
  }

  /* ---------- the audit ---------- */
  const polSql = `select schemaname, tablename, policyname, cmd, permissive, coalesce(qual, '') q, coalesce(with_check, '') w from pg_policies where schemaname in ('public', 'storage') order by 1, 2, 3`;
  const pols = (await sup(polSql)).rows;
  // a restrictive rule only narrows what another lets through, so it admits nobody
  const writes = pols.filter(p => p.permissive === 'PERMISSIVE' && ['INSERT', 'UPDATE', 'DELETE', 'ALL'].includes(p.cmd));
  const memberWrites = writes.filter(p => /is_member\(\)/.test(p.q + p.w) || (p.tablename === 'showing_feedback'));
  check('audit: every write policy that admits any member also blocks the shared sign-in', memberWrites.filter(p => !/member_role\(\) <> 'shared'/.test(p.q + p.w)).map(p => p.tablename + ': ' + p.policyname), []);
  check('audit: the write policies that admit any member are the expected ones (the review hardening split properties, pitches and dev_projects into insert and update, and closed the rest to the owner and the desktop helper; 0058 did the same for the photo files, 0059 for adding a listing, a pitch or a development)', memberWrites.map(p => p.tablename).sort(),
    ['changes', 'dev_projects', 'pitches', 'properties', 'showing_feedback']);
  check('audit: dev_pipeline has write policies for the helper only, and none for any member', writes.filter(p => p.tablename === 'dev_pipeline').map(p => p.cmd + ': ' + (p.q + p.w).replace(/\s+/g, ' ')),
    ["INSERT: (member_role() = 'helper'::text)", "UPDATE: (member_role() = 'helper'::text)(member_role() = 'helper'::text)"]);
  check('audit: match_claims has one write policy, and it asks can_fix_error(owner_table, owner_id) to use and to check (0043; can_fix_errors() alone no longer guards a table)',
    [writes.filter(p => p.tablename === 'match_claims').map(p => p.cmd + ': ' + p.q + ' | ' + p.w), writes.filter(p => /can_fix_errors\(\)/.test(p.q + p.w)).length], [['ALL: can_fix_error(owner_table, owner_id) | can_fix_error(owner_table, owner_id)'], 0]);
  const otherWrites = writes.filter(p => memberWrites.indexOf(p) === -1);
  check('audit: every other write policy names a role the shared sign-in is not in', otherWrites.filter(p => /member_role\(\) <> 'shared'/.test(p.q + p.w) === false &&
    !/(member_role\(\)\s*=|member_role\(\) in|may_make_piece\(property_id, pitch_id, tool\)|may_ask_folder|may_start_dev\(market\)|may_edit_facts|can_fix_error\(owner_table, owner_id\)|may_see_budgets|\.owner)/.test(p.q + p.w)).map(p => p.tablename + ': ' + p.policyname + ' [' + p.q + '|' + p.w + ']'), []);
  const fns = (await sup(`select p.proname, pg_get_function_identity_arguments(p.oid) args, p.prosecdef sd, p.prorettype::regtype::text ret,
      has_function_privilege('authenticated', p.oid, 'execute') auth_x, has_function_privilege('anon', p.oid, 'execute') anon_x
    from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public' and p.prokind = 'f' order by 1, 2`)).rows;
  const callable = fns.filter(f => f.sd && f.auth_x && f.ret !== 'trigger');
  check('audit: no security definer function can be run by anon but helper_pulse(), which says ok or quiet (0060), and end_sign_in(), which ends the one sign-in whose id the caller holds and answers nothing (0081; is_member() aside: it returns false)', fns.filter(f => f.sd && f.anon_x && f.ret !== 'trigger' && f.proname !== 'is_member').map(f => f.proname + '(' + f.args + ')'), ['end_sign_in(p_session uuid)', 'helper_pulse()']);   // is_member() (0004) is the one left open to anon: it returns false for them
  check('audit: no function a person or a stranger can run uses the database\'s web caller (0063)', (await sup('select watch.opened() o')).rows[0].o, false);
  check('audit: tv_board is security definer, run by authenticated, not by anon', callable.filter(f => f.proname === 'tv_board').length === 1 && !fns.filter(f => f.proname === 'tv_board')[0].anon_x, true);
  // the people-facing writers each refuse a non-member and the shared sign-in when called
  const rw = [['save_job', 'select public.save_job($1, $2, $3, $4::jsonb, $5::jsonb)', ['properties', ap.live, 1, '{"core":{}}', '[]']],
    ['save_piece_of', "select public.save_piece_of('properties', $1, 'showsheet', null, '{}'::jsonb, null, null, null)", [ap.live]],
    ['save_piece', "select public.save_piece($1, 'showsheet', null, '{}'::jsonb, null, null, null)", [ap.live]],
    ['save_piece_build', 'select public.save_piece_build($1, 1, $2::jsonb, $3::jsonb, $4::jsonb, null)', [ap.live, '{}', '{}', '{}']],
    ['backfill_set_document', "select public.backfill_set_document($1, 'showsheet', null, null, null, null)", [ap.live]],
    ['save_building', "select public.save_building('00000000-0000-0000-0000-000000000000', 1, '{}'::jsonb, '[]'::jsonb)", []],
    ['save_deal_sellers', "select public.save_deal_sellers($1, 1, '{\"sellers\":\"x\"}'::jsonb)", [ap.nyc]],
    ['link_showing', 'select public.link_showing((select id from public.calendar_events limit 1), $1)', [ap.live]],
    ['move_feedback', "select public.move_feedback('oh-main', $1)", [ap.live]],
    ['add_feedback', "select public.add_feedback('oh-main', 'x')", []],
    ['add_showing', "select public.add_showing($1, (now() at time zone 'America/New_York')::date, 'x', 'x')", [ap.live]],
    ['remove_showing', 'select public.remove_showing((select id from public.typed_showings limit 1))', []],
    ['save_lead_door', "select public.save_lead_door(null, 'x', 'NJ', null, '{}', '{}', null, false)", []],
    ['delete_lead_door', "select public.delete_lead_door((select id from public.lead_doors where not unnamed limit 1))", []],
    ['store_lead_days', "select public.store_lead_days('{\"version\":1,\"catch_up\":true,\"days\":[]}'::jsonb)", []],
    ['confirm_lead_catch_up', 'select public.confirm_lead_catch_up(1)', []],
    ['set_lead_error', "select public.set_lead_error('other')", []],
    ['ask_stage', "select public.ask_stage($1, 'lost')", [ap.nyc]],
    ['ask_fix', `select public.ask_fix($1, '{"ccOn":{"from":null,"to":"2027-03-01"}}'::jsonb)`, [ap.nyc]]];
  for (const [name, sql, params] of rw) {
    check('audit: ' + name + ' is refused to a non-member, the TV login, the shared sign-in, anon and a site lead', await Promise.all(['stranger', 'tv', 'team', 'anon', 'sitem'].map(w => fails(w, sql, params))), Array(5).fill(true));
  }
  const rd = [['claim_member', 'select public.claim_member() r'], ['my_roster_id', 'select public.my_roster_id() r'], ['member_role', 'select public.member_role() r'], ['is_member', 'select public.is_member() r']];
  check('audit: the identity helpers give a non-member and the TV login nothing (null or false)', await Promise.all(rd.map(async ([nm, sql]) => [nm, (await as('stranger', sql)).rows[0].r, (await as('tv', sql)).rows[0].r])),
    [['claim_member', null, null], ['my_roster_id', null, null], ['member_role', null, null], ['is_member', false, false]]);

  if (process.env.AUDIT) {
    console.log('\n--- security definer functions run by authenticated (not trigger functions) ---');
    callable.forEach(f => console.log('  ' + f.proname + '(' + f.args + ')'));
    console.log('\n--- write policies ---');
    writes.forEach(p => console.log('  ' + p.tablename + ' | ' + p.policyname + ' | ' + p.cmd + ' | using: ' + p.q + ' | check: ' + p.w));
  }

  if (failures.length) {
    console.log('\n' + failures.length + ' FAILED, ' + pass + ' passed\n');
    failures.forEach(f => console.log('  FAIL ' + f));
    process.exit(1);
  }
  console.log(pass + ' checks passed (migrations run twice, ' + NEW_FILE + ' last)');
})().catch(e => { console.error(e); process.exit(1); });
