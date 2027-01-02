/* A calendar event hidden, not deleted (supabase/migrations/0071_calendar_hidden.sql and its undo), in a local Postgres with every migration on it; and
   the desktop app's own writes leaving the mark alone (helper/calendar/store.js). Made-up rows, nothing live is read or asked.   node scripts/test-calendar-hidden.js */
'use strict';
const fs = require('fs'), path = require('path'), { PGlite } = require('@electric-sql/pglite');
const DIR = path.join(__dirname, '../supabase/migrations'), read = f => fs.readFileSync(f, 'utf8');
const Store = require('../helper/calendar/store.js');
let pass = 0; const failures = [];
const check = (name, got, want) => { const g = JSON.stringify(got), w = JSON.stringify(want); if (g === w) pass++; else failures.push(name + '\n      expected ' + w + '\n      got      ' + g); };

(async () => {
  /* ----- the database ----- */
  const db = new PGlite(), id = {}; await db.exec(read(path.join(__dirname, 'test-locks-db.js')).match(/const STUBS = `([\s\S]*?)`;/)[1]);
  const PEOPLE = { matthew: ['owner'], helper: ['helper'], admin: ['admin'], ops: ['ops', ['NYC', 'NJ', 'FL']], mktg: ['marketing'], agent: ['team', ['NYC']] };
  for (const k of Object.keys(PEOPLE)) id[k] = (await db.query('insert into auth.users (email, email_confirmed_at) values ($1, now()) returning id', [k + '@gvcrealestateteam.com'])).rows[0].id;
  const files = fs.readdirSync(DIR).filter(f => /^\d{4}_.*\.sql$/.test(f)).sort(); for (const f of files) await db.exec(read(path.join(DIR, f)));
  const mine = files.find(f => /_calendar_hidden\.sql$/.test(f)), SQL = read(path.join(DIR, mine)), UNDO = read(path.join(__dirname, '../supabase/undo/' + mine.slice(0, 4) + '_undo.sql'));
  await db.exec(SQL);   // safe to run twice
  for (const k of Object.keys(PEOPLE)) await db.query("insert into public.members (user_id, name, initials, role, markets, active) values ($1, $2, 'XX', $3, $4, true) on conflict (user_id) do update set role = excluded.role, markets = excluded.markets, active = true", [id[k], k, PEOPLE[k][0], PEOPLE[k][1] || null]);
  const as = async (who, q, a) => {
    await db.exec('begin; set local role authenticated'); await db.query("select set_config('request.jwt.claim.sub', $1, true)", [id[who] || '']);
    try { const r = await db.query(q, a || []); await db.exec('commit'); return r; } catch (e) { await db.exec('rollback'); throw e; }
  };
  const p = (await db.query("insert into public.properties (slug, label, market, stage, core) values ('h1', '12 Sample St', 'NYC', 'Live', '{}') returning id")).rows[0].id;
  for (const [k, hid, prop] of [['shown', null, null], ['gone', 'now', null], ['oh', null, p], ['ohGone', 'now', p]])
    await db.query("insert into public.calendar_events (event_key, title, starts_at, kind, market, property_id, changed_at, hidden_at) values ($1, $1, now() + interval '1 day', $2, 'NYC', $3, now(), $4::timestamptz)", [k, prop ? 'open_house' : 'other_work', prop, hid]);
  const sees = async w => (await as(w, 'select event_key from public.calendar_events order by 1')).rows.map(r => r.event_key).join();
  const all = {}; for (const w of Object.keys(PEOPLE)) all[w] = await sees(w);
  check('a hidden event is read by the desktop app and nobody else, the owner included', all, { matthew: 'oh,shown', helper: 'gone,oh,ohGone,shown', admin: 'oh,shown', ops: 'oh,shown', mktg: 'oh,shown', agent: 'oh,shown' });
  const tv = async () => (await as('matthew', "select jsonb_array_length(public.tv_board('NYC') -> 'events') n")).rows[0].n;
  check('a hidden open house is not on the office screens', await tv(), 1);
  check('the desktop app hides and shows one', [(await as('helper', "update public.calendar_events set hidden_at = now() where event_key = 'shown'")).affectedRows, await sees('mktg'),
    (await as('helper', "update public.calendar_events set hidden_at = null where event_key = 'shown'")).affectedRows, await sees('mktg')], [1, 'oh', 1, 'oh,shown']);
  const fn = async () => (await db.query("select pg_get_functiondef('public.tv_board(text)'::regprocedure) d")).rows[0].d.replace(/\r/g, '');
  const now71 = await fn();
  await db.exec(UNDO); await db.exec(UNDO);
  const back = await fn();
  check('undone: the hidden rows are gone, never shown', [await sees('mktg'), await tv()], ['oh,shown', 1]);
  await db.exec(read(path.join(DIR, '0037_tv_cover.sql')));
  check('undone: tv_board is 0037\'s, word for word', back === await fn(), true);
  check('0071 changes one line of tv_board', now71.split('\n').filter(l => back.split('\n').indexOf(l) === -1).map(l => l.trim()), ['and e.hidden_at is null   -- 0071']);
  await db.exec(SQL);
  check('and on again', await sees('matthew'), 'oh,shown');

  const at = h => new Date(Date.now() + h * 3600000).toISOString();
  const row = Store.buildRow({ group: { key: 'k', copies: [{ calendar: 'c', event: { id: 'x', summary: 'Budget review', start: { dateTime: at(1) }, end: { dateTime: at(2) } } }] }, verdict: { kind: 'other_work' }, existing: { hidden_at: at(0) } });
  check('a write leaves the mark alone', 'hidden_at' in row, false);

  await db.close();
  if (failures.length) { console.log(failures.join('\n') + '\n'); console.log('calendar hidden: ' + failures.length + ' FAILED, ' + pass + ' passed'); process.exit(1); }
  console.log('calendar hidden: all ' + pass + ' checks passed');
})().catch(e => { console.error(e); process.exit(1); });
