/* ============================================================
   Every table the desktop app reads can be read, asked the way it really asks: its own database client (helper/supabase.js) against a
   local Postgres (PGlite) with every migration run, signed in as its own account. The other tests stand in for the database with plain
   lists, which hold any column they are asked for; on 2027-01-01 a new table with no "id" passed them all and could not be read live.
   Two rounds: every table the backup names, whole; then every table and columns written out in a select() under helper/.
   `node scripts/run-tests.js test-table-reads.js`
   ============================================================ */
'use strict';
const fs = require('fs'), path = require('path');
const { PGlite } = require('@electric-sql/pglite');
const ROOT = path.join(__dirname, '..'), DIR = path.join(ROOT, 'supabase', 'migrations');
const { createClient } = require('../helper/supabase.js');
let pass = 0; const failures = [];
function check(name, got, want) { const g = JSON.stringify(got), w = JSON.stringify(want); if (g === w) pass++; else failures.push(name + '\n      expected ' + w + '\n      got      ' + g); }
const STUBS = fs.readFileSync(path.join(__dirname, 'test-locks-db.js'), 'utf8').match(/const STUBS = `([\s\S]*?)`;/)[1];

/* what the web address asks for, as SQL: "was:asana->>gid" is a column by another name, "core->x" one inside a json column */
const column = c => { const m = /^(?:([a-z_]\w*):)?(.+)$/i.exec(c.trim()), parts = m[2].split(/(->>?)/); return parts.map((x, i) => (i === 0 ? (x === '*' ? '*' : '"' + x + '"') : i % 2 ? x : "'" + x + "'")).join('') + (m[1] ? ' as "' + m[1] + '"' : ''); };
const sqlOf = url => {
  const u = new URL(url), q = u.searchParams, table = u.pathname.split('/').pop();
  const order = (q.get('order') || '').split(',').filter(Boolean).map(o => { const [c, d] = o.split('.'); return column(c) + (d === 'desc' ? ' desc' : ''); });
  return { table, order: (q.get('order') || '').split(',').map(o => o.split('.')[0]), sql: 'select ' + (q.get('select') || '*').split(',').map(column).join(', ') + ' from public."' + table + '"' + (order.length ? ' order by ' + order.join(', ') : '') + ' limit 0' };
};

/* every select('table', match, 'columns') written out in the app's own files */
const filesIn = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.name === 'node_modules' || e.name === 'fixtures' ? [] : e.isDirectory() ? filesIn(path.join(d, e.name)) : /\.js$/.test(e.name) ? [path.join(d, e.name)] : []);
const written = () => {
  const out = new Map();
  filesIn(path.join(ROOT, 'helper')).forEach(f => {
    const s = fs.readFileSync(f, 'utf8');
    for (const m of s.matchAll(/\b(?:select\(|read\(client, ?)'([a-z_]+)'(?:, ?(?:null|undefined|\{[^{}]*\})(?:, ?'([^']*)'(?! ?\+))?)?/g)) { const k = m[1] + '|' + (m[2] || '*'); out.set(k, { table: m[1], cols: m[2] || null, at: path.relative(ROOT, f).replace(/\\/g, '/') }); }
  });
  return Array.from(out.values());
};

(async () => {
  const db = new PGlite();
  await db.exec(STUBS);
  let id = null;
  for (const k of ['matthew', 'team', 'helper']) id = (await db.query('insert into auth.users (email, email_confirmed_at) values ($1, now()) returning id', [k + '@gvcrealestateteam.com'])).rows[0].id;   // the last is the app's
  for (const f of fs.readdirSync(DIR).filter(f => /^\d{4}_.*\.sql$/.test(f)).sort()) await db.exec(fs.readFileSync(path.join(DIR, f), 'utf8'));
  const real = new Set((await db.query("select table_name from information_schema.tables where table_schema = 'public'")).rows.map(r => r.table_name));
  const unique = {};
  (await db.query("select c.relname t, array_agg(a.attname::text) cols from pg_index i join pg_class c on c.oid = i.indrelid join pg_namespace n on n.oid = c.relnamespace join pg_attribute a on a.attrelid = c.oid and a.attnum = any(i.indkey) where n.nspname = 'public' and i.indisunique and i.indpred is null group by c.relname, i.indexrelid")).rows
    .forEach(r => (unique[r.t] = unique[r.t] || []).push(r.cols));
  const asked = [];
  const answer = (status, body) => ({ ok: status < 400, status, json: async () => body });
  const fetch = async url => {
    if (/\/auth\/v1\/token/.test(url)) return answer(200, { access_token: 'x', refresh_token: 'y', expires_in: 3600 });
    const q = sqlOf(url); asked.push(q);
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [id]); await db.exec('set role authenticated');
    try { return answer(200, (await db.query(q.sql)).rows); } catch (e) { return answer(400, { message: e.message }); } finally { await db.exec('reset role'); }
  };
  const client = createClient({ supabaseUrl: 'http://made.up', publishableKey: 'k', helperEmail: 'helper@gvcrealestateteam.com', helperPassword: 'p' }, { fetch });
  const ask = async (t, cols) => { try { await client.select(t, null, cols); return null; } catch (e) { return e.message; } };

  const TABLES = /const TABLES = \[([\s\S]*?)\];/.exec(fs.readFileSync(path.join(ROOT, 'helper', 'backup.js'), 'utf8'))[1].match(/'([a-z_]+)'/g).map(x => x.slice(1, -1));
  check('the backup names its tables', TABLES.length > 40, true);
  for (const t of TABLES) {
    check('the backup can read ' + t, await ask(t), null);
    // a long table is read a page at a time, in this order: one that isn't unique could skip a row or give it twice
    const by = asked[asked.length - 1].order;
    check(t + ' is read in an order no two rows share', (unique[t] || []).some(u => u.every(c => by.indexOf(c) !== -1)), true);
  }
  const all = written();
  check('the app\'s own reads are found', all.length > 60, true);
  for (const w of all.filter(w => real.has(w.table))) check(w.at + ' can read ' + w.table + (w.cols ? ' (' + w.cols + ')' : ''), await ask(w.table, w.cols), null);
  check('every table it names is there', all.filter(w => !real.has(w.table)).map(w => w.at + ': ' + w.table), []);

  failures.forEach(f => console.log('FAIL ' + f));
  console.log(pass + ' passed, ' + failures.length + ' failed');
  process.exit(failures.length ? 1 : 0);
})().catch(e => { console.log('FAIL ' + (e.stack || e)); process.exit(1); });
