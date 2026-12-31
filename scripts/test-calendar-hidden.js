/* A calendar event hidden, not deleted (supabase/migrations/0071_calendar_hidden.sql and its undo), in a local Postgres with every migration on it; the
   second look that hides them (scripts/calendar-second-look.js); and the job showing one again (helper/calendar/job.js, store.js). Made-up rows,
   nothing live is read or asked.   node scripts/test-calendar-hidden.js */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), { PGlite } = require('@electric-sql/pglite');
const DIR = path.join(__dirname, '../supabase/migrations'), read = f => fs.readFileSync(f, 'utf8');
const L = require('./calendar-second-look.js'), Review = require('../helper/calendar/review.js'), { createUsage } = require('../helper/usage.js'), Store = require('../helper/calendar/store.js');
let pass = 0; const failures = [];
const check = (name, got, want) => { const g = JSON.stringify(got), w = JSON.stringify(want); if (g === w) pass++; else failures.push(name + '\n      expected ' + w + '\n      got      ' + g); };
const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-hidden-'));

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

  /* ----- the second look ----- */
  const NOW = Date.now(), at = h => new Date(NOW + h * 3600000).toISOString();
  const row = (k, title, h, o) => Object.assign({ event_key: k, title, location: null, starts_at: at(h), ends_at: at(h + 1), all_day: false, copies: [{ calendar: 'NYC - All', eventId: 'e-' + k }], agent_ids: [], match_source: null, hidden_at: null }, o);
  const rows = [row('old', 'Old review', -200), row('party', 'Spring party', -5), row('late', 'Budget review', 90), row('soon', 'Planning call', 4), row('soon2', 'Planning call', 28), row('mine', 'Spring party', 50, { match_source: 'person' }), row('fb', 'Spring party', 60)];
  check('upcoming first, then the latest', L.inOrder(rows, NOW).map(r => r.event_key), ['soon', 'soon2', 'mine', 'fb', 'late', 'party', 'old']);
  const file = path.join(HOME, 'look.json'), asked = [], usage = createUsage(HOME);
  const ask = async q => { asked.push(/Title: (.*)/.exec(q)[1]); return { work: /party/.test(q) ? 'no' : 'yes', kind: 'other_work', cancelled: false, place: -1, agentInitials: '' }; };
  const never = () => false;
  const go = (max, a) => L.look({ rows, twice: never, places: [], file, ask: a || ask, usage, max, now: NOW });
  check('it stops at the day\'s number', [await go(2), asked], ['today\'s questions are used', ['Planning call', 'Spring party']]);
  check('it carries on, one question for a title and place', [await go(100), asked.length, usage.status().jobs[L.JOB]], [null, 4, 4]);
  check('the answers hold no title', /party|review|call/i.test(read(file)), false);
  check('the counts', L.tally(rows, JSON.parse(read(file)), never), { events: 7, work: 4, personal: 3, unsure: 0, 'read twice by the hourly job': 0, 'not asked yet': 0, hidden: 0 });
  { /* what the hourly job has read since it asks two models needs no question; its older "work", an unsure one and one it never read do */
    const home = path.join(HOME, 'twice'); fs.mkdirSync(home); const seenBy = { soon: { work: 'yes', at: '2026-12-31T07:05:00Z' }, soon2: { work: 'yes', at: '2026-12-31T07:05:00Z' }, late: { work: 'yes', at: '2026-12-11T09:00:00Z' }, party: { work: 'unsure', at: '2026-12-31T07:05:00Z' } };
    const twice = L.twiceIn({ get: k => seenBy[k] || null }), n = [], f = path.join(home, 'l.json');
    check('read twice already: only a new "work" counts', rows.filter(twice).map(r => r.event_key), ['soon', 'soon2']);
    await L.look({ rows, twice, places: [], file: f, ask: async q => { n.push(/Title: (.*)/.exec(q)[1]); return ask(q); }, usage: createUsage(home), max: 2, now: NOW });
    check('and the day\'s questions go to the others', n, ['Spring party', 'Budget review']);
    check('the counts say so', L.tally(rows, JSON.parse(read(f)), twice), { events: 7, work: 1, personal: 3, unsure: 0, 'read twice by the hourly job': 2, 'not asked yet': 1, hidden: 0 }); }
  { const home = path.join(HOME, 'full'); fs.mkdirSync(home); const u = createUsage(home); for (let i = 0; i < 140; i++) u.count('folders');
    let n = 0; check('it leaves the desktop app its questions', [await L.look({ rows, twice: never, places: [], file: path.join(home, 'l.json'), ask: async () => { n++; }, usage: u, max: 100, now: NOW }), n], ['today\'s questions are used', 0]); }
  { const home = path.join(HOME, 'down'); fs.mkdirSync(home); let n = 0;
    check('three failures in a row end the run', [await L.look({ rows, twice: never, places: [], file: path.join(home, 'l.json'), ask: async () => { n++; throw new Error('down'); }, usage: createUsage(home), max: 100, now: NOW }), n], ['three questions failed in a row', 3]); }
  const wrote = [], client = { update: async (t, m, patch) => { wrote.push([t, m.event_key, Object.keys(patch).join()]); } };
  const h = await L.hide({ rows, said: JSON.parse(read(file)), feedback: new Set(['fb']), his: {}, client, home: HOME, now: NOW });
  check('it hides only what wasn\'t called work, and leaves a linked one and one with feedback', [h, wrote], [{ hidden: 1, left: 2 }, [['calendar_events', 'party', 'hidden_at']]]);
  check('the hidden one waits on Matt\'s list, with its copies', Review.load(HOME).items.map(i => [i.key, i.copies]), [['party', [{ calendar: 'NYC - All', eventId: 'e-party' }]]]);

  check('one Matt called work is not hidden, the first time or again', await L.hide({ rows, said: JSON.parse(read(file)), feedback: new Set(['fb']), his: { party: 'work' }, client, home: HOME, now: NOW }), { hidden: 0, left: 3 });
  check('times are asked about in New York hours, summer and winter', [L.localTime('2026-12-30T23:00:00+00:00'), L.localTime('2026-07-01T22:30:00Z')], ['2026-12-30T18:00:00-05:00', '2026-07-01T18:30:00-04:00']);

  /* ----- shown again ----- */
  const built = (existing, show) => Store.buildRow({ show, group: { key: 'k', copies: [{ calendar: 'c', event: { id: 'x', summary: 'Budget review', start: { dateTime: at(1) }, end: { dateTime: at(2) } } }] }, verdict: { kind: 'other_work' }, existing });
  check('Matt\'s work shows it again; any other write leaves the mark alone', [built({ hidden_at: at(0) }, true).hidden_at, 'hidden_at' in built({ hidden_at: at(0) }), 'hidden_at' in built({ hidden_at: null }, true), 'hidden_at' in built(null, true)], [null, false, false, false]);

  await db.close(); fs.rmSync(HOME, { recursive: true, force: true });
  if (failures.length) { console.log(failures.join('\n') + '\n'); console.log('calendar hidden: ' + failures.length + ' FAILED, ' + pass + ' passed'); process.exit(1); }
  console.log('calendar hidden: all ' + pass + ' checks passed');
})().catch(e => { console.error(e); process.exit(1); });
