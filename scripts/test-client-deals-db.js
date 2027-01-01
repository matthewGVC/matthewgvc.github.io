/* ============================================================
   Who reads a buyer's or tenant's deal under way, and who may say whose it is, in a local Postgres (PGlite), signed in as each role.
   Covers supabase/migrations/0083_client_deals.sql, the one on two people choosing at once (chosen_agent_clash), and their undos. Made-up rows only.
   `node scripts/run-tests.js test-client-deals-db.js`
   ============================================================ */
'use strict';
const fs = require('fs'), path = require('path');
const { PGlite } = require('@electric-sql/pglite');
const DIR = path.join(__dirname, '..', 'supabase', 'migrations'), FILE = fs.readdirSync(DIR).find(f => /_client_deals\.sql$/.test(f)), UNDO = path.join(__dirname, '..', 'supabase', 'undo', FILE.slice(0, 4) + '_undo.sql'),
  NEXT = fs.readdirSync(DIR).find(f => /_chosen_agent_clash\.sql$/.test(f)), NEXT_UNDO = path.join(__dirname, '..', 'supabase', 'undo', NEXT.slice(0, 4) + '_undo.sql');
let pass = 0; const failures = [];
function check(name, got, want) { const g = JSON.stringify(got), w = JSON.stringify(want); if (g === w) pass++; else failures.push(name + '\n      expected ' + w + '\n      got      ' + g); }
const STUBS = fs.readFileSync(path.join(__dirname, 'test-locks-db.js'), 'utf8').match(/const STUBS = `([\s\S]*?)`;/)[1];

(async () => {
  const db = new PGlite(), D = '@gvcrealestateteam.com', id = {};
  await db.exec(STUBS);
  for (const k of ['matthew', 'helper', 'team']) id[k] = (await db.query('insert into auth.users (email, email_confirmed_at) values ($1, now()) returning id', [k + D])).rows[0].id;
  const files = fs.readdirSync(DIR).filter(f => /^\d{4}_.*\.sql$/.test(f)).sort(), SQL = fs.readFileSync(path.join(DIR, FILE), 'utf8'), CLASH = fs.readFileSync(path.join(DIR, NEXT), 'utf8');
  for (const f of files) await db.exec(fs.readFileSync(path.join(DIR, f), 'utf8'));
  await db.exec(SQL);   // twice
  await db.exec(CLASH); await db.exec(CLASH);   // it took the one before's place
  const people = [['adm', 'admin', null], ['mkt', 'marketing', null], ['opsNj', 'ops', ['NJ', 'FL']], ['opsNy', 'ops', ['NYC']], ['opsNone', 'ops', null], ['ann', 'team', ['NJ'], 'ann-agent'], ['bob', 'team', ['NYC'], 'bob-agent'], ['noid', 'team', ['NJ']],
    ['site', 'site', ['NJ'], 'sue-site'], ['shared', 'shared', null], ['gone', 'team', ['NJ'], 'gone-agent', false]];
  for (const [key, role, markets, roster, active] of people) {
    id[key] = (await db.query('insert into auth.users (email, email_confirmed_at) values ($1, now()) returning id', [key + D])).rows[0].id;
    await db.query('insert into public.members (user_id, email, role, name, initials, active, markets) values ($1, $2, $3, $4, $5, $6, $7)', [id[key], key + D, role, 'Name ' + key, 'X' + key[0], active !== false, markets]);
    if (roster) await db.query("insert into public.invites (email, name, initials, role, roster_id) values ($1, $2, 'XX', $3, $4)", [key + D, 'Name ' + key, role, roster]);
  }
  async function as(who, sql, args) {
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [id[who] || '']);
    await db.exec('set role ' + (who === 'nobody' ? 'anon' : 'authenticated'));
    try { const r = await db.query(sql, args); return /^\s*select/i.test(sql) ? r.rows : r.affectedRows; }
    catch (e) { return 'no: ' + e.message; }
    finally { await db.exec('reset role'); await db.query("select set_config('request.jwt.claim.sub', '', false)"); }
  }
  const row = (address, o) => Object.assign({ market: 'NJ', state: 'contract', kind: 'sale', side: 'buy', address, unit: null, town: 'Sampleton', agents: [], asana_gids: ['g' + address.split(' ')[0]], stage: 'In contract', offer_on: '2026-11-01', signed_on: '2026-12-01', closing_on: '2027-01-15' }, o);
  const build = rows => as('helper', 'select public.replace_deal_closings($1::jsonb, true) n', [JSON.stringify(rows)]);
  const SET = [row('1 Example St', { agents: ['ann-agent'] }), row('2 Example St', { agents: ['bob-agent'], market: 'NYC', town: null, kind: 'rental', stage: 'Accepted offer' }), row('3 Example St', { agents: ['ann-agent', 'bob-agent'] }), row('4 Example St'),
    row('5 Example St', { market: 'FL' }), row('6 Example St', { agents: ['ann-agent'], stage: null }), row('7 Example St', { agents: ['sue-site'] }),
    { market: 'NJ', state: 'closed', kind: 'sale', side: 'buy', address: '8 Example St', agents: ['ann-agent'], asana_gids: ['g8'], closed_on: '2026-10-01' }];
  check('the morning job writes the set', await build(SET), [{ n: 8 }]);
  const sees = async who => { const r = await as(who, 'select address from public.client_deals()'); return Array.isArray(r) ? r.map(x => x.address[0]).sort().join('') : r.slice(0, 3); };
  const all = async () => Object.fromEntries(await ['matthew', 'adm', 'opsNj', 'opsNy', 'opsNone', 'mkt', 'ann', 'bob', 'noid', 'site', 'shared', 'gone', 'helper', 'nobody'].reduce((p, w) => p.then(async l => l.concat([[w, await sees(w)]])), Promise.resolve([])));
  const FIRST = { matthew: '123457', adm: '123457', opsNj: '13457', opsNy: '2', opsNone: '', mkt: '', ann: '13', bob: '23', noid: '', site: '', shared: '', gone: '', helper: '', nobody: 'no:' };
  check('each person gets theirs: no closed deal, and none the old job wrote', await all(), FIRST);
  const one = async (who, n) => (await as(who, 'select * from public.client_deals()')).filter(r => r.address[0] === String(n))[0];
  check('an agent is told neither the agents nor who chose them', (r => [r.agents, r.chosen_by, r.chosen_at, r.asana_gid, r.stage])(await one('ann', 3)), [null, null, null, 'g3', 'In contract']);
  check('the answer has these columns and no other', Object.keys(await one('matthew', 1)), ['deal', 'market', 'kind', 'address', 'unit', 'town', 'stage', 'offer_on', 'signed_on', 'closing_on', 'asana_gid', 'built_at', 'agents', 'chosen_by', 'chosen_at']);

  // ---------- saying whose it is ----------
  const dealOf = async n => (await db.query('select id from public.deal_closings where address like $1', [n + ' %'])).rows[0].id;
  // seen: what that person's page showed; left out, it is what a page read this minute shows. null: a page opened before 0088, which says nothing
  const choose = async (who, n, list, seen) => { const at = typeof n === 'number' ? await dealOf(n) : n; if (seen === undefined) { const now = (await as('matthew', 'select * from public.client_deals()')).filter(x => x.deal === at)[0]; seen = now ? now.agents : []; }
    const r = await as(who, 'select public.set_client_deal_agents($1, $2' + (seen === null ? ')' : ', $3)'), [at, list].concat(seen === null ? [] : [seen])); return Array.isArray(r) ? 'yes' : r; };
  const NO = 'no: not allowed', MOVED = 'no: This deal has changed since the page opened. Reload the page.';
  const who = {}; for (const w of ['mkt', 'ann', 'site', 'shared', 'gone', 'helper', 'opsNy', 'opsNone']) who[w] = await choose(w, 4, ['ann-agent']);
  check('marketing, agents, the site lead, the shared sign-in and the app can\'t; nor can ops in another market', who, { mkt: NO, ann: NO, site: NO, shared: NO, gone: NO, helper: NO, opsNy: MOVED, opsNone: MOVED });
  check('nobody signed in can\'t', /^no: permission denied/.test(await choose('nobody', 4, ['ann-agent'])), true);
  check('not three people, not a name, not an empty word, not a closed deal, not one that isn\'t there, not one Asana names', [await choose('adm', 4, ['a-a', 'b-b', 'c-c']), await choose('adm', 4, ['Pat Planted']), await choose('adm', 4, [null]), await choose('adm', 8, ['ann-agent']), await choose('adm', '00000000-0000-4000-8000-000000000000', ['ann-agent']), await choose('adm', 6, ['ann-agent']), await choose('adm', 1, ['bob-agent'])],
    ['no: two people at most', 'no: that is not somebody on the team list', 'no: that is not somebody on the team list', MOVED, MOVED, MOVED, 'no: Asana already names the agent. Reload the page.']);
  check('nothing was saved by any of that', (await db.query('select count(*)::int n from public.client_deal_agents')).rows[0].n, 0);
  check('ops choose in their own market, and the agent has it at once', [await choose('opsNj', 4, ['ann-agent', 'ann-agent']), (r => [r.agents, r.chosen_by, !!r.chosen_at])(await one('opsNj', 4)), await sees('ann'), await sees('bob')], ['yes', [['ann-agent'], 'Name opsNj', true], '134', '23']);
  check('changed to two others: the first no longer has it', [await choose('adm', 4, ['bob-agent', 'cat-agent']), (await one('matthew', 4)).agents, await sees('ann'), await sees('bob')], ['yes', ['bob-agent', 'cat-agent'], '13', '234']);
  check('taken away', [await choose('matthew', 4, []), (r => [r.agents, r.chosen_by])(await one('matthew', 4)), await sees('bob')], ['yes', [[], null], '23']);

  // ---------- two people at once ----------
  const CLASHED = 'no: The agent was changed after this page was opened. Reload the page.', OLD = 'no: Reload the page to change the agent.', holds = async () => (r => [r.agents, r.chosen_by])(await one('matthew', 4));
  check('both pages showed nobody: the first save stands, the second is refused', [await choose('opsNj', 4, ['ann-agent'], []), await choose('adm', 4, ['bob-agent'], []), await holds(), await sees('bob')], ['yes', CLASHED, [['ann-agent'], 'Name opsNj'], '23']);
  check('...nor can the second take it away, or write over it from a page opened before this', [await choose('adm', 4, [], ['cat-agent']), await choose('adm', 4, ['bob-agent'], null), await holds()], [CLASHED, OLD, [['ann-agent'], 'Name opsNj']]);
  check('two who agree, or a try again after a lost answer: no clash, and the first one\'s name stays', [await choose('adm', 4, ['ann-agent'], []), await holds()], ['yes', [['ann-agent'], 'Name opsNj']]);
  check('having seen it, the second may change it, in either order', [await choose('adm', 4, ['cat-agent', 'bob-agent'], ['ann-agent']), await choose('opsNj', 4, ['ann-agent'], ['cat-agent', 'bob-agent']), await holds()], ['yes', 'yes', [['ann-agent'], 'Name opsNj']]);
  check('taken away meanwhile: a change to what is gone is refused', [await choose('adm', 4, [], ['ann-agent']), await choose('opsNj', 4, ['bob-agent'], ['ann-agent']), (await holds())[0]], ['yes', CLASHED, []]);
  check('a page opened before this still chooses where there is nobody', [await choose('adm', 4, ['ann-agent'], null), (await holds())[0], await choose('adm', 4, [])], ['yes', ['ann-agent'], 'yes']);
  check('one way in, and not for somebody who isn\'t signed in', (await db.query("select count(*)::int n, bool_or(has_function_privilege('anon', oid, 'execute')) anon from pg_proc where proname = 'set_client_deal_agents'")).rows[0], { n: 1, anon: false });

  // ---------- the next morning ----------
  await choose('adm', 4, ['ann-agent']);
  const was = await dealOf(4), next = over => SET.map(r => r.address[0] === '4' ? Object.assign({}, r, over) : r);
  const after = async over => { await build(next(over)); return [await sees('ann'), (await db.query('select agents from public.deal_closings where asana_gids && $1', [['g4', 'g99']])).rows.map(r => r.agents.join()).join('|')]; };
  check('the rebuild keeps the choice, though every id is new, and never writes it into the rows', [await after({ stage: 'Accepted offer', closing_on: '2027-02-01' }), was !== await dealOf(4), await choose('adm', was, ['bob-agent'])], [['134', ''], true, MOVED]);
  check('a second task joining, another home, unit, kind or market, or another task: asked again', [await after({ asana_gids: ['g99', 'g4'] }), await after({ address: '4 Other St' }), await after({ unit: '2' }), await after({ kind: 'rental' }), await after({ market: 'FL' }), await after({ asana_gids: ['g99'] }), await after({ asana_gids: [] })].map(x => x[0]), Array(7).fill('13'));
  check('Asana naming somebody wins', [await after({ agents: ['bob-agent'] }), await sees('bob'), (r => [r.agents, r.chosen_by])(await one('matthew', 4))], [['13', 'bob-agent'], '234', [['bob-agent'], null]]);
  await build(next({ asana_gids: ['g4', 'g5x'] })); await choose('adm', 4, ['ann-agent']);
  check('one of two tasks going keeps it', (await after({ asana_gids: ['g5x'] }))[0], '134');
  check('closed: nobody has it', (await after({ state: 'closed', stage: null, offer_on: null, signed_on: null, closing_on: null }))[0], '13');

  // ---------- round the back ----------
  const reads = {}; for (const w of ['matthew', 'helper', 'adm', 'opsNj', 'mkt', 'ann', 'site', 'shared']) reads[w] = (r => Array.isArray(r) ? r[0].n : 'no')(await as(w, 'select count(*)::int n from public.client_deal_agents'));
  check('the choices themselves: the owner and the app only', reads, { matthew: 1, helper: 1, adm: 0, opsNj: 0, mkt: 0, ann: 0, site: 0, shared: 0 });
  const wr = []; for (const w of ['matthew', 'helper', 'adm', 'ann']) for (const q of ["insert into public.client_deal_agents (market, kind, address, asana_gids, agents, chosen_by) values ('NJ', 'sale', '1 Example St', '{g1}', '{ann-agent}', 'x')", "update public.client_deal_agents set agents = '{ann-agent}'", 'delete from public.client_deal_agents']) wr.push(/^no: permission denied/.test(await as(w, q)));
  check('nobody writes them directly', wr.every(Boolean) && wr.length, 12);
  check('an agent and marketing still read no row of the record itself', [(await as('ann', 'select id from public.deal_closings')).length, (await as('mkt', 'select id from public.deal_closings')).length], [0, 0]);
  check('the team\'s record says nothing of a deal under way', (await as('ann', 'select address from public.team_track_record()')).map(r => r.address).sort(), ['4 Example St', '8 Example St']);
  check('a closed row can\'t hold them, and a stage is one of two', [await build([row('1 Example St', { state: 'closed', stage: null })]), await build([row('1 Example St', { state: 'closed', stage: 'In contract', offer_on: null, signed_on: null, closing_on: null })]), await build([row('1 Example St', { stage: 'Sold' })])].map(x => /stage_of_a_contract/.test(x)), [true, true, true]);
  const old = SET.map(r => { const o = Object.assign({}, r); ['stage', 'offer_on', 'signed_on', 'closing_on'].forEach(k => delete o[k]); return o; });
  check('the old job\'s rows still go in, and no agent gets one', [await build(old), await sees('ann'), await sees('matthew')], [[{ n: 8 }], '', '']);

  // ---------- the way back ----------
  const back = fs.readFileSync(NEXT_UNDO, 'utf8'); await build(SET); await choose('adm', 4, ['ann-agent']); await db.exec(back); await db.exec(back);
  check('back to the last save wins, with every choice kept', [(await holds())[0], await choose('adm', 4, ['bob-agent'], null), (await holds())[0], (await db.query("select count(*)::int n from pg_proc where proname = 'set_client_deal_agents'")).rows[0].n], [['ann-agent'], 'yes', ['bob-agent'], 1]);
  const undo = fs.readFileSync(UNDO, 'utf8'); await db.exec(undo); await db.exec(undo);
  check('the undo takes all of it, and both jobs still write', [(await db.query("select to_regclass('public.client_deal_agents')::text t, (select count(*)::int from pg_proc where proname in ('client_deals', 'set_client_deal_agents')) f, (select count(*)::int from information_schema.columns where table_name = 'deal_closings' and column_name in ('stage', 'offer_on', 'signed_on', 'closing_on')) c")).rows[0], await build(SET), await build(old)], [{ t: null, f: 0, c: 0 }, [{ n: 8 }], [{ n: 8 }]]);
  await db.exec(SQL); await db.exec(CLASH);
  check('and it goes on again', [await build(SET), await all()], [[{ n: 8 }], FIRST]);

  console.log(pass + ' passed' + (failures.length ? ', ' + failures.length + ' failed' : ''));
  failures.forEach(f => console.log('FAIL ' + f));
  process.exit(failures.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
