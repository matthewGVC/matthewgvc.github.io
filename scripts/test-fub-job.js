/* node scripts/test-fub-job.js: the daily leads read, the catch-up and the counting (helper/fub/job.js, counts.js; stage 11d).
   No request leaves this test: the reader is a stand-in (or read.js's own reader on a stand-in network, for the caps)
   and the database is a fake held in memory. Nothing here is a real person, key or place. */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const C = require('../helper/fub/counts.js');
const J = require('../helper/fub/job.js');
const R = require('../helper/fub/read.js');

let pass = 0, fail = 0;
const check = (name, got, want) => { if (JSON.stringify(got) === JSON.stringify(want)) pass++; else { fail++; console.log(name + '\n      expected ' + JSON.stringify(want) + '\n      got      ' + JSON.stringify(got)); } };
const home = () => fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-leads-'));
const NOW = Date.parse('2026-12-17T10:00:00Z');           // 05:00 on 17 Dec in New York
const iso = (daysAgo, hour) => new Date(NOW - daysAgo * 86400000 - 10 * 3600000 + (hour || 15) * 3600000).toISOString();   // that day at `hour` UTC (15:00 by default)
const SECRET = { source: 'Secret Source Name', tag: 'Jane Q Public', id: 987654 };

/* ---- the places ---- */
const DOORS = [
  { id: 'u', label: 'Not named yet', fub_sources: [], fub_tags: [], sort: 0, unnamed: true },
  { id: 'a', label: 'Casa website', fub_sources: ['Casa Website'], fub_tags: [], sort: 1, unnamed: false },
  { id: 'b', label: 'Casa Facebook form', fub_sources: [], fub_tags: ['Facebook Casa'], sort: 2, unnamed: false }
];

/* ---- a fake database ---- */
function fakeDb(o) {
  o = o || {};
  const T = { lead_state: [Object.assign({ status: 'on', list_version: 3, read_at: iso(1), error: null }, o.state)], lead_doors: (o.doors || DOORS).map(d => Object.assign({}, d)) };
  const calls = [], order = [];
  return { T, calls, order,
    select: async t => { order.push(t); if (o.failRead === t) throw Object.assign(new Error('down'), { status: 500 }); return T[t].map(r => Object.assign({}, r)); },
    rpc: async (name, args) => {
      calls.push({ name, args: JSON.parse(JSON.stringify(args)) });
      const s = T.lead_state[0];
      if (name === 'store_lead_days') { if (args.p.version !== s.list_version) return -1; s.read_at = new Date(NOW).toISOString(); s.error = null; if (args.p.catch_up || s.status !== 'on') s.status = 'saved'; return args.p.days.length; }
      if (name === 'set_lead_error') { s.error = args.p_code; return 1; }
      if (name === 'confirm_lead_catch_up') { if (s.status !== 'saved' || args.p_version !== s.list_version) return -1; s.status = 'on'; return 1; }
      throw new Error('unexpected ' + name);
    } };
}
/* ---- a fake reader that holds the real reader's caps ---- */
function fakeFub(handler) {
  const made = [], reqs = [];
  const factory = o => {
    let n = 0; const perRun = Math.min(o.perRun || 1500, 1500); made.push(o);
    return { get: async (p, q) => {
      if (n >= perRun) throw Object.assign(new Error('cap'), { stopped: true, code: 'toomany' });
      n++; reqs.push({ p, q: Object.assign({}, q) }); return handler(q, n, p);
    }, status: () => ({ thisRun: n, perRun }) };
  };
  return { factory, made, reqs };
}
const person = (id, created, via, source, tags) => ({ id, created, createdVia: via, source: source || null, tags: tags || [] });
const pagesOf = list => q => ({ _metadata: { total: list.length }, people: list.slice(q.offset || 0, (q.offset || 0) + q.limit) });
const sorted = list => list.slice().sort((x, y) => Date.parse(y.created) - Date.parse(x.created));
const stores = db => db.calls.filter(c => c.name === 'store_lead_days').length;

/* the standard day: six people, newest first, the last one older than the 30 days */
const STANDARD = sorted([
  person(SECRET.id, iso(1), 'API', 'Casa Website', []),
  person(2, iso(1, 14), 'API', 'Casa Website', [SECRET.tag, 'Facebook Casa']),   // matches two places: the tag wins
  person(3, iso(2), 'Import', 'Casa Website', []),
  person(4, iso(2, 13), 'Manually', null, []),
  person(5, iso(7), 'API', SECRET.source, []),
  person(6, iso(30), 'API', 'Casa Website', [])
]);
const STANDARD_DAYS = [{ door_id: 'a', day: '2026-12-16', n: 1 }, { door_id: 'b', day: '2026-12-16', n: 1 }, { door_id: 'u', day: '2026-12-10', n: 1 }];
const errs = (code, status) => Object.assign(new Error('their words: ' + SECRET.source), { code, status });
const runDaily = (db, fub, h, extra) => J.run(Object.assign({ createFub: fub.factory, client: db, home: h, now: NOW, log: () => {} }, extra || {}));

(async () => {
  /* 1. counting: pure */
  {
    const row = o => Object.assign({ id: 1, created: iso(1), createdVia: 'API', source: null, tags: [] }, o);
    check('a source match, case and outer spaces ignored', C.matchDoor(row({ source: ' casa WEBSITE ' }), DOORS), 'a');
    check('a tag match beats a source match', C.matchDoor(row({ source: 'Casa Website', tags: ['facebook casa'] }), DOORS), 'b');
    check('no match: the built-in place, whatever the createdVia', [C.matchDoor(row({ source: 'Zillow' }), DOORS), C.matchDoor(row({ createdVia: 'Import', source: 'Zillow' }), DOORS), C.matchDoor(row({ tags: null }), DOORS)], ['u', 'u', 'u']);
    const two = [DOORS[0], { id: 'z', label: 'Z', fub_sources: ['Shared'], fub_tags: [], sort: 5 }, { id: 'y', label: 'Y', fub_sources: ['Shared'], fub_tags: [], sort: 5 }, { id: 'x', label: 'X', fub_sources: ['Shared'], fub_tags: [], sort: 9 }];
    check('two places on the same names: the one listed first (sort, then id)', C.matchDoor(row({ source: 'Shared' }), two), 'y');
    check('no built-in place in the list: it refuses loudly', (() => { try { C.matchDoor(row({}), [DOORS[1]]); return 'no error'; } catch (e) { return 'threw'; } })(), 'threw');
    const rows = STANDARD.concat([STANDARD[0], Object.assign({}, STANDARD[1])]);   // two repeats
    check('tally: only people who came in on their own, each once by id, a person matching two places once, by New York day', C.tally(rows, DOORS),
      [{ door_id: 'a', day: '2026-11-17', n: 1 }, { door_id: 'a', day: '2026-12-16', n: 1 }, { door_id: 'b', day: '2026-12-16', n: 1 }, { door_id: 'u', day: '2026-12-10', n: 1 }]);
    check('a day is the New York day, whatever the clock', [C.nyDay('2026-12-17T03:30:00Z'), C.nyDay('2026-12-17T05:30:00Z'), C.nyDay('2026-07-01T03:59:00Z'), C.nyDay('not a date')], ['2026-12-16', '2026-12-17', '2026-06-30', null]);
    check('the 30 days are the day and the 29 before it', [C.firstOfWindow('2026-12-17'), C.firstOfWindow('2026-03-01')], ['2026-11-18', '2026-01-31']);
    check('byVia: every matched person by how they arrived', C.byVia(STANDARD, DOORS), { u: { api: 1, import: 0, hand: 1 }, a: { api: 2, import: 1, hand: 0 }, b: { api: 1, import: 0, hand: 0 } });
    {
      const one = (id, source, tags) => ({ id, created: '2026-12-17T15:00:00Z', createdVia: 'API', source, tags: tags || [] });
      check('tally: a contact list loaded by API (SOI, Referral) is not leads, unless a named place claims the person', C.tally([one(1, 'SOI'), one(2, ' referral '), one(3, 'soi', ['Facebook Casa']), one(4, 'Somewhere new')], DOORS),
        [{ door_id: 'b', day: '2026-12-17', n: 1 }, { door_id: 'u', day: '2026-12-17', n: 1 }]);
      check('byVia still accounts for everyone, contact lists too', C.byVia([one(1, 'SOI'), one(2, 'Referral')], DOORS).u, { api: 2, import: 0, hand: 0 });
    }
    const out = JSON.stringify([C.tally(STANDARD, DOORS), C.byVia(STANDARD, DOORS)]);
    check('nothing from a person\'s row appears in what counting returns: no tag, source or id', [SECRET.tag, SECRET.source, String(SECRET.id), 'Casa Website', 'Facebook Casa'].filter(t => out.includes(t)), []);
  }

  /* 2. the daily job rests unless the counts are on, and then writes no file */
  for (const status of ['new', 'saved', 'changed']) {
    const h = home(), db = fakeDb({ state: { status } }), fub = fakeFub(pagesOf(STANDARD));
    const r = await runDaily(db, fub, h);
    check('inert in ' + status + ': no reader, no request, no file, no database write', [r.ok, fub.made.length, fs.readdirSync(h), db.calls.length], [true, 0, [], 0]);
  }
  {
    const h = home(), db = fakeDb({ state: { status: 'saved' } }), fub = fakeFub(pagesOf(STANDARD));
    await runDaily(db, fub, h);
    check('between the catch-up and confirm nothing is read', fub.reqs.length, 0);
    check('confirm switches on', await J.confirm({ client: db, version: 3, log: () => {} }), { on: true });
    await runDaily(db, fub, h);
    check('a restart after confirm starts the read (nothing was written while it rested)', [fub.reqs.length, stores(db)], [1, 1]);
  }

  /* 3. a good daily read: people only, the right ask, the counts, the version noted first */
  {
    const h = home(), db = fakeDb(), fub = fakeFub(pagesOf(STANDARD)), log = [];
    const r = await runDaily(db, fub, h, { log: m => log.push(String(m)) });
    check('a good read saves the 30 days it counted, from the first of them, under the version it started with', db.calls, [{ name: 'store_lead_days', args: { p: { version: 3, first_day: '2026-11-18', catch_up: false, days: STANDARD_DAYS } } }]);
    check('the reader was made with a run cap of 40; one request; only people, newest first, 100 a page, the five columns', [fub.made, fub.reqs.map(q => [q.p, q.q])],
      [[{ perRun: 40 }], [['people', { fields: 'id,created,createdVia,source,tags', limit: 100, offset: 0, sort: '-created' }]]]);   // newest first, proven against Follow Up Boss 2026-12-17
    check('the state is read before the places (the version is noted first)', db.order, ['lead_state', 'lead_doors']);
    check('the day is in the run file with its request count, and the day\'s claim exists', [JSON.parse(fs.readFileSync(path.join(h, 'leads-run.json'), 'utf8')), fs.existsSync(path.join(h, 'leads-claim-2026-12-17'))], [{ day: '2026-12-17', n: 1 }, true]);
    check('the result is a count and the log is one line', [r.ok, r.saved, log.length], [true, 3, 1]);
    const everything = JSON.stringify([db.calls, r, log]);
    check('nothing from a person\'s row is logged, returned or sent to the database: no id, source, tag or time of day', [SECRET.tag, SECRET.source, String(SECRET.id), 'Casa Website', 'T15:00', 'Manually'].filter(t => everything.includes(t)), []);
    check('imports and people added by hand are not counted', db.calls[0].args.p.days.reduce((s, d) => s + d.n, 0), 3);
  }

  /* 4. one run a day: across ticks and restarts, with the PC's clock in another zone */
  {
    const keep = process.env.TZ; process.env.TZ = 'Pacific/Auckland';
    const late = Date.parse('2026-12-17T03:30:00Z');   // 22:30 on 16 Dec in New York, already the 17th in UTC and in Auckland
    const h = home(), db = fakeDb({ state: { read_at: '2026-12-16T12:00:00Z' } }), list = sorted([person(1, '2026-12-16T20:00:00Z', 'API', 'Casa Website', []), person(2, '2026-10-01T20:00:00Z', 'API', null, [])]);
    const fub = fakeFub(pagesOf(list));
    await runDaily(db, fub, h, { now: late });
    check('the run file holds the New York day, not the PC\'s', JSON.parse(fs.readFileSync(path.join(h, 'leads-run.json'), 'utf8')).day, '2026-12-16');
    await runDaily(db, fub, h, { now: late + 60000 });
    await runDaily(db, fakeFub(pagesOf(list)), h, { now: late + 3600000 });
    check('another tick and a restart (a new reader, the same home) the same New York day make no request', fub.reqs.length, 1);
    await runDaily(db, fub, h, { now: late + 2 * 3600000 + 600000 });   // 00:40 on the 17th in New York
    check('the next New York day it reads again', fub.reqs.length, 2);
    if (keep === undefined) delete process.env.TZ; else process.env.TZ = keep;
  }

  /* 5. each reader failure carries its code; one run a day holds after any of them */
  for (const [what, e, code] of [['a 401', errs('signin', 401), 'signin'], ['a refused key (403)', Object.assign(new Error('x'), { status: 403 }), 'signin'], ['a second 429', errs('busy'), 'busy'], ['a bare 429', Object.assign(new Error('x'), { status: 429 }), 'busy'],
      ['a 503', Object.assign(new Error('x'), { status: 503 }), 'down'], ['no answer', errs('network'), 'network'], ['the run cap', errs('toomany'), 'toomany'], ['an answer that is not JSON', errs('other'), 'other'], ['an odd error', new Error('x'), 'other'], ['a 400', Object.assign(new Error('x'), { status: 400 }), 'other']]) {
    const h = home(), db = fakeDb(), log = [], fub = fakeFub(() => { throw e; });
    const r = await runDaily(db, fub, h, { log: m => log.push(String(m)) });
    const second = await runDaily(db, fub, h);
    check('a failure (' + what + ') records its code and saves nothing', [db.T.lead_state[0].error, stores(db), r.ok], [code, 0, false]);
    check('and the log line is the day, the code and the status, never their words (' + what + ')', [log.length, /^leads 2026-12-17: not saved \(/.test(log[0]), log.join('').includes(SECRET.source)], [1, true, false]);
    check('and the day is not started again (' + what + ')', [fub.reqs.length, second.skipped], [1, 'Already read today.']);
  }
  {
    /* the real reader on a stand-in network: a 401, a network error and two 429s each end the day, and its cap is 40 */
    const mk = async transport => {
      const h = home(), fk = home(); fs.writeFileSync(path.join(fk, 'fub.json'), JSON.stringify({ apiKey: 'fka_TESTONLY' }));
      let seen = null; const db = fakeDb(), sent = [];
      const createFub = o => { seen = o; return R.createFub(Object.assign({}, o, { home: fk, sleep: async () => {}, transport: async (k, p) => { sent.push(p); return transport(k, p); } })); };
      const r = await J.run({ createFub, client: db, home: h, now: NOW, log: () => {} });
      const again = await J.run({ createFub, client: db, home: h, now: NOW + 1000, log: () => {} });
      return [seen, db.T.lead_state[0].error, sent.length, again.skipped, r.ok];
    };
    check('a 401 from the real reader: signin, one request, the cap passed is 40, no second try', await mk(async () => ({ status: 401, headers: {}, body: '' })), [{ perRun: 40 }, 'signin', 1, 'Already read today.', false]);
    check('no answer from the real reader: network', await mk(async () => { throw new Error('reset'); }), [{ perRun: 40 }, 'network', 1, 'Already read today.', false]);
    check('two 429s from the real reader: busy, two requests, no more', await mk(async () => ({ status: 429, headers: {}, body: '' })), [{ perRun: 40 }, 'busy', 2, 'Already read today.', false]);
    check('a 500 from the real reader: down', (await mk(async () => ({ status: 500, headers: {}, body: '' })))[1], 'down');
    check('something that is not JSON from the real reader: other', (await mk(async () => ({ status: 200, headers: {}, body: '<html>' })))[1], 'other');
    const fk = home(); fs.writeFileSync(path.join(fk, 'fub.json'), '{"apiKey":"k"}');
    check('the real reader made with the job\'s cap holds 40', R.createFub({ home: fk, perRun: J.DAILY_REQUESTS }).status().perRun, 40);
  }

  /* 6. a run that died is never resumed that day, and nothing is saved */
  {
    const h = home(), db = fakeDb(), fub = fakeFub(pagesOf(STANDARD));
    fs.writeFileSync(path.join(h, 'leads-run.json'), JSON.stringify({ day: '2026-12-17', n: 30 })); fs.writeFileSync(path.join(h, 'leads-claim-2026-12-17'), '');
    const r = await runDaily(db, fub, h);
    check('a run killed at request 30 is not resumed that day and saves nothing', [fub.made.length, db.calls.length, r.skipped], [0, 0, 'Already read today.']);
    const h2 = home(); fs.writeFileSync(path.join(h2, 'leads-claim-2026-12-17'), '');
    const fub2 = fakeFub(pagesOf(STANDARD)), db2 = fakeDb(), r2 = await runDaily(db2, fub2, h2);
    check('a claim with no run file (a program that stopped between the two) stops this one too, with nothing recorded', [fub2.made.length, r2.skipped, db2.T.lead_state[0].error], [0, 'Another program has today.', null]);
    const h3 = home(), fub3 = fakeFub(pagesOf(STANDARD));
    fs.writeFileSync(path.join(h3, 'leads-run.json'), JSON.stringify({ day: '2026-12-16', n: 3 }));
    await runDaily(fakeDb(), fub3, h3);
    check('yesterday\'s entry does not stop today', fub3.reqs.length, 1);
  }

  /* 7. the run file: missing, damaged, unwritable; two starts at once; old claims */
  {
    const h = home(), db = fakeDb(), fub = fakeFub(pagesOf(STANDARD));
    fs.writeFileSync(path.join(h, 'leads-run.json'), '{"day":"2026-12-1');   // truncated
    const r = await runDaily(db, fub, h);
    check('a truncated run file counts as already run today: no request, `file` recorded, overwritten with today', [fub.made.length, db.T.lead_state[0].error, JSON.parse(fs.readFileSync(path.join(h, 'leads-run.json'), 'utf8')), r.ok], [0, 'file', { day: '2026-12-17', n: 0 }, false]);
    await runDaily(db, fub, h, { now: NOW + 86400000 });
    check('and the next day starts clean', fub.reqs.length, 1);
    const h2 = home(), fub2 = fakeFub(pagesOf(STANDARD));
    await runDaily(fakeDb(), fub2, h2);
    check('a missing run file means no run yet', fub2.reqs.length, 1);
    const db3 = fakeDb(), fub3 = fakeFub(pagesOf(STANDARD));
    await runDaily(db3, fub3, path.join(home(), 'not', 'here'));
    check('if the claim and the file cannot be made, no request is made and `file` is recorded', [fub3.made.length, db3.T.lead_state[0].error], [0, 'file']);
    const h4 = home(), db4 = fakeDb(), fub4 = fakeFub(pagesOf(STANDARD));
    const both = await Promise.all([runDaily(db4, fub4, h4), runDaily(db4, fub4, h4)]);
    check('two starts at once make one set of requests', [fub4.made.length, fub4.reqs.length, both.filter(x => x.skipped).length, stores(db4)], [1, 1, 1, 1]);
    const h5 = home(); ['2026-12-01', '2026-12-09', '2026-12-10', '2026-12-16'].forEach(d => fs.writeFileSync(path.join(h5, 'leads-claim-' + d), '')); fs.writeFileSync(path.join(h5, 'other.txt'), '');
    await runDaily(fakeDb(), fakeFub(pagesOf(STANDARD)), h5);
    check('claim files more than 7 days old are deleted, the rest stay', fs.readdirSync(h5).sort(), ['leads-claim-2026-12-10', 'leads-claim-2026-12-16', 'leads-claim-2026-12-17', 'leads-run.json', 'other.txt']);
  }

  /* 8. the gap */
  {
    const h = home(), db = fakeDb({ state: { read_at: iso(26) } }), fub = fakeFub(pagesOf(STANDARD));
    const r = await runDaily(db, fub, h);
    check('a last good read 26 days back makes no request and records `gap`', [fub.made.length, db.T.lead_state[0].error, fs.readdirSync(h), r.ok], [0, 'gap', [], false]);
    const db2 = fakeDb({ state: { read_at: iso(25) } }), fub2 = fakeFub(pagesOf(STANDARD));
    await runDaily(db2, fub2, home());
    check('25 days back still reads', fub2.reqs.length, 1);
  }

  /* 9. a page the job cannot trust saves nothing */
  {
    const cases = [
      ['an empty first page', () => ({ _metadata: { total: 5 }, people: [] })],
      ['no people list', () => ({ _metadata: { total: 5 } })],
      ['a page out of order (oldest first)', () => ({ _metadata: { total: 9 }, people: STANDARD.slice().reverse() })],
      ['a date that is not a date', () => ({ _metadata: { total: 9 }, people: [person(1, 'not a date', 'API')] })],
      ['a person with no id', () => ({ _metadata: { total: 9 }, people: [{ created: iso(1), createdVia: 'API' }] })],
      ['a list that ends short of its total without reaching the edge', () => ({ _metadata: { total: 500 }, people: Array.from({ length: 40 }, (x, i) => person(i + 1, iso(1, 20 - Math.floor(i / 4)), 'API')) })]
    ];
    for (const [what, handler] of cases) {
      const db = fakeDb(), r = await runDaily(db, fakeFub(handler), home());
      check('saves nothing: ' + what, [stores(db), db.T.lead_state[0].error, r.ok], [0, 'other', false]);
    }
    const stream = q => ({ _metadata: { total: 50000 }, people: Array.from({ length: 100 }, (x, i) => person(q.offset + i + 1, new Date(NOW - 3600000 - (q.offset + i) * 1000).toISOString(), 'API')) });
    const db = fakeDb(), fub = fakeFub(stream), r = await runDaily(db, fub, home());
    check('pages that never reach the 30-day edge: no offset of 2,000 is ever sent, nothing saved, `toomany`', [Math.max.apply(null, fub.reqs.map(x => x.q.offset)), fub.reqs.length, db.T.lead_state[0].error, stores(db), r.ok], [1900, 20, 'toomany', 0, false]);
    const db2 = fakeDb();
    await runDaily(db2, fakeFub((q, n) => { if (n === 3) throw errs('toomany'); return stream(q); }), home());
    check('a read cut off by a cap saves nothing', [stores(db2), db2.T.lead_state[0].error], [0, 'toomany']);
    /* a person on two pages is counted once; everyone read counts as enough without anyone older */
    const L = Array.from({ length: 150 }, (x, i) => person(i + 1, new Date(NOW - 3600000 - i * 1000).toISOString(), 'API', 'Casa Website'));
    const db3 = fakeDb(), fub3 = fakeFub(q => ({ _metadata: { total: 150 }, people: q.offset === 0 ? L.slice(0, 100) : [L[99]].concat(L.slice(100)) }));
    await runDaily(db3, fub3, home());
    check('a person on two pages is counted once, and everyone read (the total reached) is enough', [fub3.reqs.length, db3.calls[0] && db3.calls[0].args.p.days], [2, [{ door_id: 'a', day: '2026-12-17', n: 150 }]]);
  }

  /* 10. a list change during a read; a failed database read */
  {
    const db = fakeDb(), log = [], fub = fakeFub(q => { db.T.lead_state[0].list_version = 4; return pagesOf(STANDARD)(q); });
    const r = await runDaily(db, fub, home(), { log: m => log.push(String(m)) });
    check('a list change made during a daily read: the database refuses (-1), the job logs it and records no error', [db.calls[0].args.p.version, r.refused, db.T.lead_state[0].error, db.T.lead_state[0].status, log.length], [3, true, null, 'on', 1]);
    const d1 = fakeDb({ failRead: 'lead_state' }), h1 = home(), f1 = fakeFub(pagesOf(STANDARD));
    check('a state that cannot be read throws (the runner shows it), with no request and no file', await runDaily(d1, f1, h1).then(() => 'no error', () => [f1.made.length, fs.readdirSync(h1)]), [0, []]);
    const d2 = fakeDb({ failRead: 'lead_doors' }); await runDaily(d2, fakeFub(pagesOf(STANDARD)), home());
    check('places that cannot be read: nothing saved, `other` (our own database is not Follow Up Boss being down)', [d2.T.lead_state[0].error, stores(d2)], ['other', 0]);
    const d3 = fakeDb({ doors: [] }), f3 = fakeFub(pagesOf(STANDARD)); await runDaily(d3, f3, home());
    check('no places at all: nothing saved, `other`, no request', [d3.T.lead_state[0].error, stores(d3), f3.reqs.length], ['other', 0, 0]);
  }

  /* 11. the catch-up */
  const people = (n, from) => Array.from({ length: n }, (x, i) => person((from || 0) + i + 1, new Date(NOW - (i + 1) * 5400000).toISOString(), i % 3 === 0 ? 'Import' : 'API', i % 2 ? 'Casa Website' : null, i % 5 === 0 ? ['Facebook Casa'] : []));
  const chain = (list, size) => { const pages = []; for (let i = 0; i < list.length; i += size) pages.push(list.slice(i, i + size)); return q => { const k = q.next ? Number(q.next.slice(1)) : 0; return { _metadata: { total: list.length, next: k + 1 < pages.length ? 'n' + (k + 1) : null }, people: pages[k] }; }; };
  {
    const all = people(250), db = fakeDb({ state: { status: 'new' } }), fub = fakeFub(chain(all, 100)), log = [];
    const r = await J.catchUp({ createFub: fub.factory, client: db, now: NOW, log: m => log.push(String(m)) });
    check('a chain of next pages is followed to its end: no offset, no sort, the five columns; the reader is capped at 80', [fub.reqs.map(x => x.q), fub.made],
      [[{ fields: J.FIELDS, limit: 100 }, { fields: J.FIELDS, limit: 100, next: 'n1' }, { fields: J.FIELDS, limit: 100, next: 'n2' }], [{ perRun: 80 }]]);
    check('it saves every person\'s day in one call, as a catch-up, under the version it started with, and says the counts are not on', [db.calls.length, db.calls[0].args.p.catch_up, db.calls[0].args.p.version, db.calls[0].args.p.first_day, r.saved, db.T.lead_state[0].status, /NOT switched on/.test(log.join('\n'))], [1, true, 3, undefined, true, 'saved', true]);
    check('it reports, per place, everyone matched by how they arrived', r.report.map(x => [x.label, x.api, x.import, x.hand]), [['Casa website', 66, 34, 0], ['Casa Facebook form', 33, 17, 0], ['Not named yet', 67, 33, 0]]);
    const before = all.filter(p => p.createdVia === 'API' && Date.parse(p.created) < Date.parse('2026-12-15T21:04:00Z')).length;
    check('and how many arrived by themselves before the export, and how many were read', [r.beforeExport, r.people, r.total], [before, 250, 250]);
    check('the version to confirm is printed last', /confirm 3$/.test(log[log.length - 1]), true);
    check('the state is read before the places', db.order, ['lead_state', 'lead_doors']);
    check('days saved = people who arrived by themselves, once each', db.calls[0].args.p.days.reduce((s, d) => s + d.n, 0), all.filter(p => p.createdVia === 'API').length);
    check('nothing from a person\'s row is printed or sent: no source, tag or id', /Casa Website|Facebook Casa/.test(JSON.stringify([log, db.calls, r.report])), false);
  }
  {
    const all = people(250), db = fakeDb({ state: { status: 'new' } });
    const r = await J.catchUp({ createFub: fakeFub(q => { const p = chain(all, 100)(q); p._metadata.total = 300; return p; }).factory, client: db, now: NOW, log: () => {} });
    check('pages that end short of the reported total save nothing', [r.saved, r.reason, db.calls.length, db.T.lead_state[0].status], [false, 'short', 0, 'new']);
    const db2 = fakeDb({ state: { status: 'new' } });
    check('no reported total: nothing saved', [(await J.catchUp({ createFub: fakeFub(q => { const p = chain(all, 100)(q); delete p._metadata.total; return p; }).factory, client: db2, now: NOW, log: () => {} })).saved, db2.calls.length], [false, 0]);
    const db3 = fakeDb({ state: { status: 'new' } }), fub3 = fakeFub(q => { const k = q.next ? Number(q.next.slice(1)) : 0; return { _metadata: { total: 99999, next: 'n' + (k + 1) }, people: people(100, k * 100) }; });
    const r3 = await J.catchUp({ createFub: fub3.factory, client: db3, now: NOW, log: () => {} });
    check('a catch-up cut off by its cap of 80 saves nothing', [r3.saved, r3.reason, fub3.reqs.length, db3.calls.length], [false, 'toomany', 80, 0]);
    const db4 = fakeDb({ state: { status: 'new' } });
    const r4 = await J.catchUp({ createFub: fakeFub((q, n) => { if (n === 2) throw errs('busy'); return chain(all, 100)(q); }).factory, client: db4, now: NOW, log: () => {} });
    check('an error in the middle saves nothing and says its code', [r4.saved, r4.reason, db4.calls.length], [false, 'busy', 0]);
    const db5 = fakeDb({ state: { status: 'new' } });
    check('a repeated place in the list stops it', (await J.catchUp({ createFub: fakeFub(() => ({ _metadata: { total: 500, next: 'same' }, people: people(100) })).factory, client: db5, now: NOW, log: () => {} })).reason, 'loop');
    const db6 = fakeDb({ state: { status: 'new' } });
    const r6 = await J.catchUp({ createFub: fakeFub(q => { db6.T.lead_state[0].list_version = 9; return chain(all, 100)(q); }).factory, client: db6, now: NOW, log: () => {} });
    check('a list change made during a catch-up: the save is refused and nothing changes', [r6.saved, r6.reason, db6.T.lead_state[0].status, db6.calls[0].args.p.version], [false, 'version', 'new', 3]);
  }
  for (const status of ['new', 'saved', 'changed']) {
    const db = fakeDb({ state: { status } }), r = await J.catchUp({ createFub: fakeFub(chain(people(10), 100)).factory, client: db, now: NOW, log: () => {} });
    check('a catch-up runs in ' + status, [r.saved, db.T.lead_state[0].status], [true, 'saved']);
  }
  {
    const db = fakeDb({ state: { status: 'on', read_at: iso(1) } }), fub = fakeFub(chain(people(10), 100)), r = await J.catchUp({ createFub: fub.factory, client: db, now: NOW, log: () => {} });
    check('in on it refuses, with no request', [r.saved, fub.made.length, db.calls.length], [false, 0, 0]);
    const db2 = fakeDb({ state: { status: 'on', read_at: iso(26) } }), r2 = await J.catchUp({ createFub: fakeFub(chain(people(10), 100)).factory, client: db2, now: NOW, log: () => {} });
    check('in on after a gap of more than 25 days it runs and its save moves the state to saved, to be checked and confirmed again', [r2.saved, db2.T.lead_state[0].status], [true, 'saved']);
  }
  {
    const all = sorted([person(1, iso(3), 'API', 'Casa Website'), person(2, iso(9), 'API', 'Casa Website'), person(3, iso(40), 'API', 'Casa Website'), person(4, '2026-12-14T12:00:00Z', 'API', 'Casa Website'), person(5, iso(2), 'API', null)]);
    const db = fakeDb({ state: { status: 'new' } }), log = [];
    const r = await J.catchUp({ createFub: fakeFub(chain(all, 100)).factory, client: db, now: NOW, upto: '2026-12-10', log: m => log.push(String(m)) });
    const a = r.report.find(x => x.label === 'Casa website');
    check('with --upto, each place also prints its total and last lead date up to that New York day, inclusive', [a.total, a.last, a.last30, a.uptoTotal, a.uptoLast], [4, '2026-12-14', 3, 2, '2026-12-08']);
    check('and the line says so, with the place\'s label and counts only', /^Casa website: everyone matched 4 .*up to 2026-12-10: 2, last 2026-12-08$/.test(log[0]), true);
    check('how many arrived by themselves before the export', r.beforeExport, 5);
    check('a place with no lead says none', r.report.find(x => x.label === 'Casa Facebook form').last, null);
  }

  /* 12. confirm and the code mapping */
  {
    const db = fakeDb({ state: { status: 'saved' } });
    check('confirm passes the version it is given', [await J.confirm({ client: db, version: '3', log: () => {} }), db.calls], [{ on: true }, [{ name: 'confirm_lead_catch_up', args: { p_version: 3 } }]]);
    check('a refusal from the database (-1) is said and changes nothing', [await J.confirm({ client: db, version: 3, log: () => {} }), db.T.lead_state[0].status], [{ on: false, reason: 'refused' }, 'on']);
    const none = fakeDb();
    check('no version, or nonsense, is refused before the database', [await J.confirm({ client: none, version: undefined, log: () => {} }), await J.confirm({ client: none, version: 'x', log: () => {} }), none.calls.length], [{ on: false, reason: 'usage' }, { on: false, reason: 'usage' }, 0]);
    check('codeOf reads the reader\'s code and status, never a message', [J.codeOf({ code: 'busy' }), J.codeOf({ status: 401 }), J.codeOf({ status: 403 }), J.codeOf({ status: 429 }), J.codeOf({ status: 502 }), J.codeOf({ code: 'network' }), J.codeOf({}), J.codeOf(null), J.codeOf({ code: 'weird' })],
      ['busy', 'signin', 'signin', 'busy', 'down', 'network', 'other', 'other', 'other']);
  }

  /* 13. the source holds the fence */
  {
    const strip = f => fs.readFileSync(path.join(__dirname, '..', 'helper', 'fub', f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    const src = strip('job.js');
    check('the job asks Follow Up Boss only for people, only through its reader, and makes no network call of its own', [(src.match(/\.get\('/g) || []).length === (src.match(/\.get\('people'/g) || []).length, /require\('(https?|node-fetch|undici)'\)|\bfetch\(/.test(src)], [true, false]);
    check('the job never opens fub.json', /fub\.json/.test(src), false);
    check('counting has no file, no network and no clock of its own', /require\('(fs|https?|path)'\)|Date\.now|new Date\(\)/.test(strip('counts.js')), false);
  }

  console.log((fail ? 'FAILED ' : 'ok ') + 'test-fub-job: ' + pass + ' passed' + (fail ? ', ' + fail + ' failed' : ''));
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('FAILED ' + (e.stack || e)); process.exit(1); });
