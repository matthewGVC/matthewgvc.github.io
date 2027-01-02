/* Who reads the folder and pitch requests (migration 0092), in a local Postgres: an agent only their own state's, everyone else as before.
   node scripts/test-folder-reads-db.js */
'use strict';
const fs = require('fs'), path = require('path'), { PGlite } = require('@electric-sql/pglite');
const DIR = path.join(__dirname, '..', 'supabase'), read = f => fs.readFileSync(path.join(DIR, f), 'utf8');
const STUBS = fs.readFileSync(path.join(__dirname, 'test-locks-db.js'), 'utf8').match(/const STUBS = `([\s\S]*?)`;/)[1], D = '@gvcrealestateteam.com';
let pass = 0; const bad = [];
const check = (name, got, want) => { const g = JSON.stringify(got), w = JSON.stringify(want); if (g === w) pass++; else bad.push(name + '\n      expected ' + w + '\n      got      ' + g); };

(async () => {
  const db = new PGlite(), id = {}; await db.exec(STUBS);
  const user = async k => { id[k] = (await db.query('insert into auth.users (email, email_confirmed_at) values ($1, now()) returning id', [k + D])).rows[0].id; };
  for (const k of ['matthew', 'helper', 'team']) await user(k);   // the three that 0004 makes members
  const files = fs.readdirSync(path.join(DIR, 'migrations')).filter(f => /^\d{4}_.*\.sql$/.test(f)).sort(), mine = files.filter(f => /_folder_requests_by_state\.sql$/.test(f))[0], undo = 'undo/' + mine.slice(0, 4) + '_undo.sql';
  for (const f of files) await db.exec(read('migrations/' + f));
  const PEOPLE = { nyAgent: ['team', ['NYC']], njAgent: ['team', ['NJ']], flAgent: ['team', ['FL']], twoAgent: ['team', ['NJ', 'FL']], noneAgent: ['team', null], opsNy: ['ops', ['NYC']], opsNj: ['ops', ['NJ', 'FL']],
    mkt: ['marketing', null], adm: ['admin', null], tj: ['site', ['NJ']], gone: ['team', ['NJ'], false], lone: null };
  for (const k of Object.keys(PEOPLE)) {
    await user(k); const p = PEOPLE[k];
    if (p) await db.query('insert into public.members (user_id, email, role, name, initials, active, markets) values ($1, $2, $3, $4, $5, $6, $7)', [id[k], k + D, p[0], k, k.slice(0, 2), p[2] !== false, p[1]]);
  }
  for (const m of ['NYC', 'NJ', 'FL']) for (const pitch of [false, true]) await db.query(`insert into public.folder_requests (market, type, address, start_listing, pitch, point_person) values ($1, 'resale', $2, $3, $3, $4)`, [m, (pitch ? '2' : '1') + ' Example St', pitch, pitch ? 'ann-agent' : null]);
  const as = async (who, sql) => {
    await db.exec('begin');
    try { await db.query("select set_config('request.jwt.claim.sub', $1, true)", [id[who] || '']); await db.exec('set local role ' + (who ? 'authenticated' : 'anon')); return (await db.query(sql)).rows; }
    catch (e) { return 'refused'; } finally { await db.exec('rollback'); }
  };
  const sees = async who => { const r = await as(who, 'select market, count(*)::int n from public.folder_requests group by 1 order by 1'); return r === 'refused' ? r : r.map(x => x.market + x.n).join(' '); };
  const ALL = 'FL2 NJ2 NYC2', AGENTS = ['nyAgent', 'njAgent', 'flAgent', 'twoAgent', 'noneAgent'], REST = ['opsNy', 'opsNj', 'mkt', 'adm', 'matthew', 'helper'];
  const each = async list => { const out = []; for (const k of list) out.push(await sees(k)); return out; };
  check('an agent reads their own state\'s requests, pitches too, and nothing of another state', await each(AGENTS), ['NYC2', 'NJ2', 'FL2', 'FL2 NJ2', '']);
  check('ops, marketing, an admin, the owner and the desktop app read every one, as before', await each(REST), REST.map(() => ALL));
  check('TJ, somebody who left and a sign-in that is nobody\'s read none', await each(['tj', 'gone', 'lone']), ['', '', '']);
  check('asking for another state by name, or counting, gives an agent nothing', [await as('nyAgent', "select address from public.folder_requests where market = 'FL'"), await as('njAgent', "select count(*)::int n from public.folder_requests where market <> 'NJ'")], [[], [{ n: 0 }]]);
  // what a home is not, and the folder that is its own, ride on the request (0108)
  const put = (who, cols, vals) => as(who, `insert into public.folder_requests (market, type, address${cols}) values ('NYC', 'resale', '9 Test Way'${vals}) returning different_from, same_folder`);
  check('a request says what it isn\'t, or nothing', [await put('opsNy', ', different_from, same_folder', ", array['listing:x','folder:GVC - New York/a'], 'GVC - New York/b'"), await put('opsNy', '', '')], [[{ different_from: ['listing:x', 'folder:GVC - New York/a'], same_folder: 'GVC - New York/b' }], [{ different_from: [], same_folder: null }]]);
  check('more than it may hold is refused', [await put('opsNy', ', different_from', ", array(select 'listing:' || g from generate_series(1, 41) g)"), await put('opsNy', ', same_folder', ", repeat('a', 401)")], ['refused', 'refused']);
  await db.exec(read(undo));
  check('undone: as it was', await each(['nyAgent', 'mkt', 'tj']), [ALL, ALL, '']);
  await db.exec(read('migrations/' + mine)); await db.exec(read('migrations/' + mine));
  check('on again, twice', await each(['nyAgent', 'mkt', 'tj']), ['NYC2', ALL, '']);
  await db.exec(read('undo/0058_undo.sql'));
  check('the way back from 0058 still runs with this in, and takes it along', await each(['nyAgent', 'mkt']), [ALL, ALL]);
  if (bad.length) console.log(bad.map(x => '  FAIL ' + x).join('\n'));
  console.log(pass + ' passed' + (bad.length ? ', ' + bad.length + ' failed' : '')); process.exit(bad.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
