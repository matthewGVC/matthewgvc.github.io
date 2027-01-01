/* ============================================================
   Tests for the one-minute sync (helper/asana-events.js, Asana's Events API):
   the client's events() call, readRun's single-task read (gids), applyRun's
   'events' runs, and the in-flight rule, on a made-up Asana (a fake fetch)
   and an in-memory database (never the real Asana or the real Supabase).

   Plain Node:  node scripts/test-asana-events.js
   ============================================================ */
'use strict';

// never this computer's own helper settings
process.env.GVC_HELPER_HOME = require('fs').mkdtempSync(require('path').join(require('os').tmpdir(), 'gvc-asana-events-'));
const fs = require('fs'), path = require('path');
const { createAsana } = require('../helper/asana/client.js');
const { readRun } = require('../helper/asana/read.js');
const { applyRun } = require('../helper/asana/apply.js');
const { replayFetch } = require('../helper/asana/replay.js');
const { checkEvents } = require('../helper/asana-events.js');
const { syncNow } = require('../helper/asana-sync.js');
const { runAsana } = require('../helper/inflight.js');

let pass = 0;
const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}

/* ---------- an in-memory database with the helper client's shape (as scripts/test-asana-sync.js) ---------- */
const TABLES = ['properties', 'asana_writes', 'pitches', 'dev_projects', 'changes', 'sync_runs', 'asana_tasks', 'asana_people', 'de_listings', 'places', 'buildings', 'sync_state', 'buy_side_answers'];
function fakeDb(seed) {
  const T = {};
  TABLES.forEach(t => { T[t] = []; });
  Object.keys(seed || {}).forEach(k => { T[k] = seed[k].map(r => Object.assign(k === 'asana_tasks' || k === 'sync_runs' || k === 'sync_state' ? {} : { version: 1 }, r)); });
  let n = 0;
  const field = (row, k) => { const j = /^(\w+)->>(\w+)$/.exec(k); return j ? (row[j[1]] || {})[j[2]] : row[k]; };
  const matches = (row, m) => Object.keys(m || {}).every(k => String(field(row, k)) === String(m[k]));
  const copy = x => JSON.parse(JSON.stringify(x));
  const db = {
    T, calls: [],
    ready: () => true,
    select: async (t, m, cols, o) => {
      db.calls.push({ t, m, cols, o });
      let rows = T[t].filter(r => matches(r, m));
      if (cols) { const want = String(cols).split(','); rows = rows.map(r => want.reduce((x, c) => { if (c in r) x[c] = r[c]; return x; }, {})); }
      if (o && o.order) {
        const [f, dir] = o.order.split('.');
        rows = rows.slice().sort((a, b) => (a[f] < b[f] ? -1 : a[f] > b[f] ? 1 : 0) * (dir === 'desc' ? -1 : 1));
      }
      if (o && o.limit) rows = rows.slice(0, o.limit);
      return rows.map(copy);
    },
    insert: async (t, rows) => [].concat(rows).map(r => {
      const x = Object.assign({ id: t + '-' + (++n) }, TABLES.indexOf(t) < 3 ? { version: 1 } : {}, copy(r)); T[t].push(x); return copy(x);
    }),
    upsert: async (t, rows, key) => {
      const keys = [].concat(rows).map(r => r[key]);
      if (new Set(keys).size !== keys.length) throw new Error('ON CONFLICT DO UPDATE command cannot affect row a second time');
      return [].concat(rows).map(r => {
        const hit = T[t].find(x => x[key] === r[key]);
        if (hit) return copy(Object.assign(hit, copy(r)));
        const x = copy(r); T[t].push(x); return copy(x);
      });
    },
    update: async (t, m, patch, o) => {
      const hits = T[t].filter(r => matches(r, m) && (!o || o.version === undefined || r.version === o.version));
      hits.forEach(r => { Object.assign(r, copy(patch)); if (r.version !== undefined) r.version++; });
      return hits.map(copy);
    }
  };
  return db;
}

/* ---------- a made-up Asana: /events per project (a queue of answers), /tasks/<gid>, the rest replayed ---------- */
const FIX = path.join(__dirname, '..', 'helper', 'fixtures', 'synthetic', 'asana');
const NYC = '1209188026968555', NJ = '1209188026968552', DEV = '1210736852899934';
const res = (body, status) => ({ ok: !status || status < 400, status: status || 200, headers: { get: () => null }, json: async () => body });
function fakeFetch(o) {
  const calls = [];
  const replay = replayFetch(FIX, o.replay || {});
  const f = async url => {
    const u = new URL(url), p = u.pathname.replace(/^\/api\/1\.0/, '');
    calls.push(p + u.search);
    if (p === '/events') {
      const project = u.searchParams.get('resource'), token = u.searchParams.get('sync');
      if (!token) return res({ errors: [{ message: 'Sync token invalid or too old' }], sync: 'new-' + project }, 412);
      const q = (o.events || {})[project] || [];
      const a = q.length ? q.shift() : { data: [], sync: token, has_more: false };
      if (a.expired) return res({ errors: [{ message: 'Sync token invalid or too old' }], sync: a.sync }, 412);
      if (a.throws) return res({ errors: [] }, a.throws);
      return res({ data: a.data || [], sync: a.sync, has_more: !!a.has_more });
    }
    if (p === '/tasks' && u.searchParams.get('modified_since') && u.searchParams.get('opt_fields') === 'modified_at') return res({ data: (o.modified || {})[u.searchParams.get('project')] || [] });
    let m;
    if ((m = p.match(/^\/tasks\/([\w-]+)$/))) {
      if (o.taskStatus && o.taskStatus[m[1]]) return res({ errors: [{ message: 'no' }] }, o.taskStatus[m[1]]);
      const t = (o.tasks || {})[m[1]];
      return t ? res({ data: t }) : res({ errors: [{ message: 'Not found' }] }, 404);
    }
    return replay(url);
  };
  f.calls = calls;
  return f;
}
const ev = (gid, type, parent) => ({ action: 'changed', resource: { gid, resource_type: type || 'task' }, parent: parent ? { gid: parent, resource_type: 'task' } : null });
const cfg = { asanaToken: 'tok-test-secret', asana: { listings: { NYC, NJ } } };
const NOW = new Date('2026-11-06T15:00:00Z');

let dir = fs.mkdtempSync(path.join(process.env.GVC_HELPER_HOME, 'state-'));
let k = 0;
const stateAt = tokens => { const f = path.join(dir, 'asana-events-' + (++k) + '.json'); if (tokens) fs.writeFileSync(f, JSON.stringify(Object.assign({ heard: { [NYC]: NOW.toISOString(), [NJ]: NOW.toISOString() } }, tokens))); return f; };
const stateIn = f => (fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null);
const tokensIn = f => { const j = stateIn(f); if (j) { delete j.failures; delete j.firstFailedAt; delete j.lastFailedAt; delete j.plainWaiting; delete j.lastPlainAt; ['looked', 'unheard', 'heard', 'restarted', 'named', 'old', 'again', 'day'].forEach(x => { delete j[x]; }); } return j; };
const LINKED = [{ gid: 'g1', project_gid: NYC, kind: 'listing', property_id: 'p1' }, { gid: 'g2', project_gid: NJ, kind: 'listing', property_id: 'p2' },
  { gid: 'g7', project_gid: NJ, kind: 'listing', pitch_id: 'pi7' }, { gid: 'g8', project_gid: NYC, kind: 'listing', ignored: true }, { gid: 'g6', project_gid: NYC, kind: 'listing', property_id: 'p6', ignored: true },
  { gid: 'g9', project_gid: NYC, kind: 'listing', property_id: null, pitch_id: null }];
const fakeSync = (answer) => {
  const calls = [];
  const s = async o => { calls.push(JSON.parse(JSON.stringify(o))); return typeof answer === 'function' ? answer(o) : (answer || { ok: true, report: { ok: true } }); };
  s.calls = calls;
  return s;
};
async function check1(o) {
  const db = o.db || fakeDb({ asana_tasks: LINKED });
  const fetch = fakeFetch(o);
  const sync = o.sync || fakeSync();
  const stateFile = o.stateFile || stateAt(o.tokens === undefined ? { [NYC]: 'tN', [NJ]: 'tJ' } : o.tokens);
  const r = await checkEvents({ cfg, client: db, asana: createAsana(cfg, { fetch, sleep: async () => {} }), sync, stateFile, now: o.now || NOW, log: o.log });
  return { r, db, fetch, sync, stateFile, state: db.T.sync_state.find(s => s.kind === 'asana-events') || null };
}

(async () => {
  /* ================= the client's events() ================= */
  {
    const fetch = fakeFetch({ events: { [NYC]: [{ data: [ev('g1')], sync: 's2', has_more: true }] } });
    const asana = createAsana(cfg, { fetch });
    const a = await asana.events(NYC, 's1');
    check('events: one page, the next token and more', [a.events.length, a.sync, a.more, a.expired], [1, 's2', true, false]);
    check('events: a GET on /events with the resource and the token', fetch.calls[0], '/events?resource=' + NYC + '&sync=s1');
    const b = await asana.events(NJ, null);
    check('events: no token is a 412 that hands a new one', [b.expired, b.sync, b.events], [true, 'new-' + NJ, []]);
    check('events: no token, no sync parameter', fetch.calls[1], '/events?resource=' + NJ);
    let err = null;
    try { await createAsana(cfg, { fetch: async () => res({ errors: [] }, 500) }).events(NYC, 's1'); } catch (e) { err = e.message; }
    check('events: a server error throws', err, 'Asana answered 500 for /events');
  }

  /* ================= checkEvents ================= */
  let t = await check1({ tokens: null });
  check('no token yet: saves the new one and reads since the last good run', [t.r.gap, t.sync.calls.map(c => c.kind), tokensIn(t.stateFile)],
    [true, ['plain'], { [NYC]: 'new-' + NYC, [NJ]: 'new-' + NJ }]);
  check('no token yet: the check is ok, caught up', [t.state.ok, t.state.detail, t.state.checked_at], [true, 'caught up from the last full read', NOW.toISOString()]);

  t = await check1({ events: { [NYC]: [{ data: [ev('g1')], sync: 'tN2' }] } });
  check('a changed task is read alone', [t.r.gap, t.sync.calls], [false, [{ kind: 'events', gids: { g1: 'NYC' } }]]);
  check('a changed task: tokens saved, 1 task changed', [tokensIn(t.stateFile), t.state.ok, t.state.detail], [{ [NYC]: 'tN2', [NJ]: 'tJ' }, true, '1 task changed']);

  const ago = min => new Date(NOW.getTime() - min * 60000).toISOString();

  /* ---- the feed is not trusted alone ---- */
  const mod = (gid, min) => ({ gid, modified_at: ago(min) }), base = x => Object.assign({ [NYC]: 'tN', [NJ]: 'tJ', looked: { [NYC]: ago(1), [NJ]: ago(1) } }, x || {});
  t = await check1({ tokens: base(), modified: { [NYC]: [mod('g1', 0.5)] } });
  check('a change the feed never named is read all the same, and noted as unheard', [t.sync.calls, stateIn(t.stateFile).unheard[NYC], stateIn(t.stateFile).looked[NYC], t.state.detail, tokensIn(t.stateFile)[NYC]],
    [[{ kind: 'events', gids: { g1: 'NYC' } }], { g1: NOW.toISOString() }, ago(0.5), '1 task changed', 'tN']);
  t = await check1({ tokens: base(), modified: { [NYC]: [mod('g1', 1)] } });
  check('the last one already seen is not read again', [t.sync.calls, stateIn(t.stateFile).unheard[NYC]], [[], {}]);
  t = await check1({ tokens: base(), modified: { [NYC]: [mod('g1', 0.5)] }, events: { [NYC]: [{ data: [ev('g1')], sync: 'tN2' }] } });
  check('named by both: read once, nothing unheard', [t.sync.calls.length, stateIn(t.stateFile).unheard[NYC]], [1, {}]);
  t = await check1({ tokens: base({ unheard: { [NYC]: { g1: ago(2) } } }), events: { [NYC]: [{ data: [ev('g1')], sync: 'tN2' }] } });
  check('a feed that is only late is left alone', [stateIn(t.stateFile).unheard[NYC], tokensIn(t.stateFile)[NYC], t.r.gap], [{}, 'tN2', false]);
  t = await check1({ tokens: base({ unheard: { [NYC]: { g1: ago(4) } } }) });
  check('unheard for four minutes: still waiting', [t.r.gap, tokensIn(t.stateFile)[NYC], t.state.detail], [false, 'tN', '0 tasks changed']);
  t = await check1({ tokens: base({ unheard: { [NYC]: { g1: ago(5) } } }) });
  check('unheard for five: the feed is started again in that market only, a plain read catches up, and it says so', [t.r.gap, t.sync.calls.map(c => c.kind), tokensIn(t.stateFile), stateIn(t.stateFile).unheard[NYC], t.state.ok, t.state.detail],
    [true, ['plain'], { [NYC]: 'new-' + NYC, [NJ]: 'tJ' }, {}, true, "caught up from the last full read; Asana's change feed had stopped for NYC and was started again"]);
  t = await check1({ tokens: base({ restarted: { [NYC]: ago(30) } }) });
  check('it goes on saying so for an hour', t.state.detail, "0 tasks changed; Asana's change feed had stopped for NYC and was started again");
  t = await check1({ tokens: base({ restarted: { [NYC]: ago(30) }, unheard: { [NYC]: { g1: ago(20) } } }), modified: { [NYC]: [mod('g1', 0.5)] } });
  check('a feed that keeps stopping is not started again within the hour; its changes are read all the same', [t.r.gap, tokensIn(t.stateFile)[NYC], t.sync.calls], [false, 'tN', [{ kind: 'events', gids: { g1: 'NYC' } }]]);
  t = await check1({ tokens: base({ restarted: { [NYC]: ago(61) }, unheard: { [NYC]: { g1: ago(59) } } }) });
  check('one change missed long ago never restarts a feed that works', [t.r.gap, stateIn(t.stateFile).unheard[NYC], tokensIn(t.stateFile)[NYC]], [false, {}, 'tN']);
  t = await check1({ tokens: base({ restarted: { [NYC]: ago(61) } }) });
  check('and then not', t.state.detail, '0 tasks changed');
  t = await check1({ tokens: base({ heard: { [NYC]: ago(61), [NJ]: ago(59) } }), events: { [NYC]: [{ data: [ev('g1')], sync: 'tN2' }] } });
  check('a place an hour quiet is swapped for a fresh one, opened before the old one is read to its end', [t.fetch.calls.filter(c => c.indexOf('/events') === 0), tokensIn(t.stateFile), t.sync.calls],
    [['/events?resource=' + NYC, '/events?resource=' + NYC + '&sync=tN', '/events?resource=' + NJ + '&sync=tJ'], { [NYC]: 'new-' + NYC, [NJ]: 'tJ' }, [{ kind: 'events', gids: { g1: 'NYC' } }]]);
  check('the place just left is kept', stateIn(t.stateFile).old[NYC], [{ sync: 'tN2', since: NOW.toISOString() }]);
  t = await check1({ tokens: base({ old: { [NYC]: [{ sync: 'tO', since: ago(4) }] } }), events: { [NYC]: [{ data: [], sync: 'tN2' }, { data: [ev('g1')], sync: 'tO2' }] } });
  check('and still read: a tick on its way to it is not lost', [t.sync.calls, stateIn(t.stateFile).old[NYC], tokensIn(t.stateFile)[NYC]], [[{ kind: 'events', gids: { g1: 'NYC' } }], [{ sync: 'tO2', since: ago(4) }], 'tN2']);
  t = await check1({ tokens: base({ old: { [NYC]: [{ sync: 'tO', since: ago(10) }], [NJ]: [{ sync: 'tP', since: ago(3) }] } }), events: { [NYC]: [{ data: [], sync: 'tN2' }, { data: [ev('g1')], sync: 'tO2' }], [NJ]: [{ data: [], sync: 'tJ2' }, { expired: true, sync: 'x' }] } });
  check('after ten minutes it is read once more and let go; one that ran out is let go with no catch-up', [t.sync.calls, stateIn(t.stateFile).old, t.r.gap, tokensIn(t.stateFile)], [[{ kind: 'events', gids: { g1: 'NYC' } }], { [NYC]: [], [NJ]: [] }, false, { [NYC]: 'tN2', [NJ]: 'tJ2' }]);
  t = await check1({ tokens: base({ unheard: { [NYC]: { g1: ago(5) } } }) });
  check('a restart keeps the old place too', stateIn(t.stateFile).old[NYC], [{ sync: 'tN', since: NOW.toISOString() }]);
  t = await check1({ tokens: base({ unheard: { [NYC]: { g1: ago(5) } }, old: { [NYC]: [{ sync: 'tO', since: ago(3) }] } }), events: { [NYC]: [{ data: [], sync: 'tN2' }, { data: [], sync: 'tO2' }] } });
  check('and one kept from a swap beside it', stateIn(t.stateFile).old[NYC], [{ sync: 'tO2', since: ago(3) }, { sync: 'tN2', since: NOW.toISOString() }]);
  t = await check1({ tokens: base({ heard: { [NYC]: ago(65), [NJ]: ago(1) }, old: { [NYC]: [{ sync: 'tO', since: ago(64) }] } }), events: { [NYC]: [{ data: [], sync: 'tN2' }, { data: [ev('g1')], sync: 'tO2' }] } });
  check('a swap after the PC slept still reads the older place once more', [t.sync.calls, stateIn(t.stateFile).old[NYC]], [[{ kind: 'events', gids: { g1: 'NYC' } }], [{ sync: 'tN2', since: NOW.toISOString() }]]);
  t = await check1({ tokens: base({ old: { [NYC]: [{ sync: 'tO', since: ago(3) }] } }), events: { [NYC]: [{ data: [ev('g1')], sync: 'tN2' }, { throws: 500 }] } });
  check('an older place that cannot be read never fails the check, and is kept', [t.r.ok, t.sync.calls, stateIn(t.stateFile).old[NYC]], [true, [{ kind: 'events', gids: { g1: 'NYC' } }], [{ sync: 'tO', since: ago(3) }]]);
  {
    const bad = { ok: true, report: { ok: true, warnings: ['a task could not be read (g1): Asana answered 500'] } };
    t = await check1({ tokens: base(), events: { [NYC]: [{ data: [ev('g1')], sync: 'tN2' }] }, sync: fakeSync(bad) });
    check('a task Asana would not give: the check stands, and it is kept to ask for again', [t.r.ok, tokensIn(t.stateFile)[NYC], stateIn(t.stateFile).again], [true, 'tN2', { g1: { market: 'NYC', tries: 1 } }]);
    const f = t.stateFile; let calls = 0; for (let i = 0; i < 8; i++) calls += (await check1({ stateFile: f, sync: fakeSync(bad) })).sync.calls.length;
    check('asked for five more times at most', [calls, stateIn(f).again], [5, {}]);
    t = await check1({ tokens: base({ again: { g1: { market: 'NYC', tries: 5 } } }), events: { [NYC]: [{ data: [ev('g2')], sync: 'tN2' }] }, sync: fakeSync({ ok: true, report: { ok: true, warnings: ['a task could not be read (g1): x', 'a task could not be read (g2): x'] } }) });
    check('each task has its own five: one let go never takes a new one with it', stateIn(t.stateFile).again, { g2: { market: 'NYC', tries: 1 } });
    t = await check1({ tokens: base(), events: { [NYC]: [{ data: [ev('g1'), ev('g2')], sync: 'tN2' }] }, sync: fakeSync(bad) });
    check('only the one not given is asked for again', stateIn(t.stateFile).again, { g1: { market: 'NYC', tries: 1 } });
    t = await check1({ tokens: base(), events: { [NYC]: [{ data: [ev('g1'), ev('g2')], sync: 'tN2' }] }, sync: fakeSync({ ok: true, report: { ok: true, warnings: ['a task could not be read (parent9): x'] } }) });
    check('one told by its listing\'s name and not its own: all are', Object.keys(stateIn(t.stateFile).again), ['g1', 'g2']);
    t = await check1({ tokens: base({ again: { g1: { market: 'NYC', tries: 2 } } }) });
    check('and once given, let go', [t.sync.calls, stateIn(t.stateFile).again], [[{ kind: 'events', gids: { g1: 'NYC' } }], {}]);
  }
  t = await check1({ tokens: base({ named: { [NYC]: { g1: ago(2), g6: ago(11) } } }), modified: { [NYC]: [mod('g1', 0.5), mod('g6', 0.4)] } });
  check('a change the feed named a check earlier is not unheard; one named long ago is', [stateIn(t.stateFile).unheard[NYC], stateIn(t.stateFile).named[NYC], t.sync.calls], [{ g6: NOW.toISOString() }, { g1: ago(2) }, [{ kind: 'events', gids: { g1: 'NYC', g6: 'NYC' } }]]);
  t = await check1({ tokens: base(), modified: { [NYC]: [mod('g6', 0.5)] }, events: { [NYC]: [{ data: [ev('g1')], sync: 'tN2' }], [NJ]: [{ expired: true, sync: 'tJ2' }] } });
  {
    const f = stateAt(base({ unheard: { [NYC]: { g1: ago(5) } } })), on = NOW.toISOString().slice(0, 10), said = [];
    const go = o => check1(Object.assign({ stateFile: f, log: m => said.push(m) }, o));
    await go({ modified: { [NJ]: [mod('g6', 0.5)] }, events: { [NYC]: [{ data: [ev('g6')], sync: 'tN2' }] } });
    check('the day is counted as it goes, and nothing is said yet', [stateIn(f).day, said.filter(x => /on \d{4}-/.test(x))], [{ on, checks: 1, restarts: 1, plains: 1, named: 1, own: 0, again: 0 }, []]);
    await go({ modified: { [NYC]: [mod('g1', 0.2)] } });
    check('one found only by looking is counted apart', stateIn(f).day, { on, checks: 2, restarts: 1, plains: 1, named: 1, own: 1, again: 0 });
    await go({ modified: { [NYC]: [mod('g1', 0.1)] }, events: { [NJ]: [{ expired: true, sync: 'tJ3' }] } });
    check('and on a check with a catch-up read too', stateIn(f).day, { on, checks: 3, restarts: 1, plains: 2, named: 1, own: 2, again: 0 });
    await go({ now: new Date(NOW.getTime() + 864e5) });
    check('once the day is over, one line says it', said.filter(x => /on \d{4}-/.test(x)), ["Asana's change feed on " + on + ' (UTC): 3 checks, started again 1 time, 2 catch-up reads; 1 changed task the feed named, 2 found only by looking, 0 asked for again']);
    await go({ now: new Date(NOW.getTime() + 864e5 + 60000) });
    check('and only once', said.filter(x => /on \d{4}-/.test(x)).length, 1);
  }
  check('beside a plain read only what the feed named is read again', t.sync.calls, [{ kind: 'plain' }, { kind: 'events', gids: { g1: 'NYC' } }]);
  t = await check1({ tokens: base({ looked: { [NYC]: ago(3000), [NJ]: ago(3000) }, unheard: { [NYC]: { g6: ago(3000) } } }), modified: { [NYC]: [mod('g1', 20), mod('g6', 10)] }, events: { [NYC]: [{ expired: true, sync: 'tN2' }], [NJ]: [{ expired: true, sync: 'tJ2' }] } });
  check('after a long time off: one plain read, nothing read twice, nothing called unheard, no restart', [t.sync.calls, stateIn(t.stateFile).unheard, stateIn(t.stateFile).restarted, tokensIn(t.stateFile)], [[{ kind: 'plain' }], { [NYC]: {}, [NJ]: {} }, {}, { [NYC]: 'tN2', [NJ]: 'tJ2' }]);
  t = await check1({ modified: { [NYC]: [mod('g1', 5)] } });
  check('the first look of all reads the last ten minutes and blames no feed', [t.sync.calls, stateIn(t.stateFile).unheard[NYC], stateIn(t.stateFile).looked, t.fetch.calls.filter(c => /modified_since/.test(c)).every(c => c.indexOf(encodeURIComponent(ago(10))) !== -1)],
    [[{ kind: 'events', gids: { g1: 'NYC' } }], {}, { [NYC]: ago(5), [NJ]: ago(10) }, true]);
  t = await check1({ tokens: base(), modified: { [NYC]: [mod('g1', 0.5)] }, sync: fakeSync({ ok: false, report: { ok: false, aborted: 'down' } }) });
  check('a read that fails keeps the old marks, so the change is looked for again', [t.r.ok, stateIn(t.stateFile).looked[NYC], stateIn(t.stateFile).unheard], [false, ago(1), undefined]);
  t = await check1({ tokens: { [NYC]: 'tN', [NJ]: 'tJ', lastPlainAt: ago(1) }, events: { [NYC]: [{ data: [ev('g9')], sync: 'tN2' }] }, tasks: { g9: { gid: 'g9', parent: null } } });
  check('a known task with no deal waits for the 15-minute read', [t.r.gap, t.sync.calls.map(c => c.kind), !!stateIn(t.stateFile).plainWaiting], [false, [], true]);
  t = await check1({ db: fakeDb({ asana_tasks: LINKED.filter(c => c.gid !== 'g9') }), tokens: { [NYC]: 'tN', [NJ]: 'tJ', lastPlainAt: ago(1) },
    events: { [NYC]: [{ data: [ev('g9')], sync: 'tN2' }] }, tasks: { g9: { gid: 'g9', parent: null } } });
  check('a task with no deal that is not known goes to the plain read', [t.r.gap, t.sync.calls.map(c => c.kind)], [true, ['plain']]);

  t = await check1({ events: { [NJ]: [{ data: [ev('st1', 'story', 'g2')], sync: 'tJ2' }] } });
  check('a comment counts for its task', t.sync.calls, [{ kind: 'events', gids: { g2: 'NJ' } }]);

  t = await check1({ events: { [NYC]: [{ data: [ev('g1')], sync: 'tN2', has_more: true }, { data: [ev('g1', 'story', 'g1')], sync: 'tN3' }] } });
  check('two pages of events: both read, the last token saved', [t.fetch.calls.filter(c => c.indexOf('/events?resource=' + NYC) === 0),
    tokensIn(t.stateFile)[NYC], t.sync.calls], [['/events?resource=' + NYC + '&sync=tN', '/events?resource=' + NYC + '&sync=tN2'], 'tN3', [{ kind: 'events', gids: { g1: 'NYC' } }]]);

  t = await check1({ events: { [NJ]: [{ expired: true, sync: 'tJnew' }] } });
  check('an expired token is a gap, the new token saved', [t.r.gap, t.sync.calls.map(c => c.kind), tokensIn(t.stateFile)], [true, ['plain'], { [NYC]: 'tN', [NJ]: 'tJnew' }]);

  {
    let mid = null;
    const sf = stateAt({ [NYC]: 'tN', [NJ]: 'tJ' });
    const sync = fakeSync(o => { if (o.kind === 'plain') mid = tokensIn(sf); return { ok: true, report: { ok: true } }; });
    t = await check1({ stateFile: sf, sync, db: fakeDb({ asana_tasks: LINKED.filter(c => c.gid !== 'g9') }), events: { [NYC]: [{ data: [ev('g9'), ev('s1')], sync: 'tN2' }] },
      tasks: { g9: { gid: 'g9', parent: null }, s1: { gid: 's1', parent: { gid: 'g1' } } } });
    check('a gap still re-reads a ticked subtask\'s listing', t.sync.calls, [{ kind: 'plain' }, { kind: 'events', gids: { g1: 'NYC' } }]);
    check('a gap: tokens saved after both, not between', [mid, tokensIn(sf)], [{ [NYC]: 'tN', [NJ]: 'tJ' }, { [NYC]: 'tN2', [NJ]: 'tJ' }]);
  }

  t = await check1({ sync: fakeSync(() => { throw new Error('Asana couldn\'t be reached'); }), events: { [NYC]: [{ data: [ev('g1')], sync: 'tN2' }] } });
  check('a failed run keeps the old token', [t.r.ok, tokensIn(t.stateFile)], [false, { [NYC]: 'tN', [NJ]: 'tJ' }]);
  check('a failed run: sync_state not ok, with the reason', [t.state.ok, t.state.detail], [false, 'Asana couldn\'t be reached']);

  t = await check1({ sync: fakeSync({ ok: false, report: { ok: false, aborted: 'Asana refused the token' } }), events: { [NYC]: [{ data: [ev('g1')], sync: 'tN2' }] } });
  check('a stopped read is a failed run', [t.r.ok, tokensIn(t.stateFile), t.state.ok, t.state.detail], [false, { [NYC]: 'tN', [NJ]: 'tJ' }, false, 'Asana refused the token']);

  t = await check1({ sync: fakeSync({ ok: false, report: { ok: true, warnings: ['NJ listings could not be read: Asana answered 500'] } }), events: { [NYC]: [{ data: [ev('g1')], sync: 'tN2' }] } });
  check('a partial read is a failed run too', [t.r.ok, tokensIn(t.stateFile)[NYC], t.state.ok, t.state.detail], [false, 'tN', false, 'NJ listings could not be read: Asana answered 500']);

  t = await check1({ sync: fakeSync({ ok: false, errors: [{ what: 'conflict', detail: 'a note' }, { what: 'partial', detail: 'NJ listings could not be read: x' }], report: { ok: true, warnings: ['a small warning', 'NJ listings could not be read: x'] } }), events: { [NYC]: [{ data: [ev('g1')], sync: 'tN2' }] } });
  check('a partial read with notes and a small warning before it: the real reason', t.state.detail, 'NJ listings could not be read: x');
  t = await check1({ events: { [NYC]: [{ data: [ev('s9')], sync: 'tN2' }] } });
  check('a deleted subtask doesn\'t stop the feed', [t.r.ok, t.r.gap, t.sync.calls, t.state.ok, tokensIn(t.stateFile)[NYC]], [true, false, [], true, 'tN2']);

  /* fix round 1 */
  t = await check1({ events: { [NYC]: [{ data: [ev('s5'), ev('g1')], sync: 'tN2' }] }, taskStatus: { s5: 403 } });
  check('a task that answers 403 on its parent lookup is a gap, not a failure', [t.r.ok, t.r.gap, t.sync.calls, tokensIn(t.stateFile)[NYC], t.state.ok],
    [true, true, [{ kind: 'plain' }, { kind: 'events', gids: { g1: 'NYC' } }], 'tN2', true]);
  t = await check1({ events: { [NYC]: [{ data: [ev('s5')], sync: 'tN2' }] }, taskStatus: { s5: 401 } });
  check('a refused token on the parent lookup still fails the check', [t.r.ok, t.state.ok, t.state.detail, tokensIn(t.stateFile)[NYC]], [false, false, 'Asana refused the token', 'tN']);
  t = await check1({ events: { [NJ]: [{ data: [ev('g7')], sync: 'tJ2' }] }, tasks: { g7: { gid: 'g7', parent: null } } });
  check('a task linked only by a pitch goes to the plain read', [t.r.gap, t.sync.calls.map(c => c.kind)], [true, ['plain']]);
  t = await check1({ events: { [NYC]: [{ data: [ev('g8'), ev('st8', 'story', 'g8')], sync: 'tN2' }] } });
  { const t6 = await check1({ events: { [NYC]: [{ data: [ev('g6')], sync: 'tN2' }] } });
    check('a linked task once cached as ignored is still read', [t6.r.ok, t6.r.gap, t6.sync.calls], [true, false, [{ kind: 'events', gids: { g6: 'NYC' } }]]); }
  check('an ignored task\'s edit runs no read', [t.r.ok, t.r.gap, t.sync.calls, t.fetch.calls.some(c => /^\/tasks\//.test(c)), tokensIn(t.stateFile)[NYC]], [true, false, [], false, 'tN2']);
  {
    const P1 = { id: 'p1', slug: '3-sample-ave-4c', label: '3 Sample Ave - 4C', kind: 'sale', market: 'NYC', stage: 'Live', stage_source: 'Asana', asana_gid: 'g1',
      core: { address: '3 Sample Ave', unit: '4C' }, place_id: 'pl1' };
    const db = fakeDb({ properties: [P1], places: [{ id: 'pl1', slug: 'pl1', key: 'k', address: '3 Sample Ave', label: '3 Sample Ave - 4C', market: 'NYC' }],
      asana_tasks: [{ gid: 'g1', project_gid: NYC, kind: 'listing', property_id: 'p1' }] });
    const g1 = { gid: 'g1', name: '3 Sample Ave - 4C', completed: false, modified_at: '2026-11-06T14:00:00.000Z', parent: null,
      memberships: [{ project: { gid: NYC }, section: { name: 'Accepted Offer/Attorney Review' } }],
      custom_fields: [{ name: 'Listing Status', enum_value: { name: 'Accepted Offer/Attorney Review' }, display_value: 'Accepted Offer/Attorney Review' }] };
    const fetch = fakeFetch({ tasks: { g1 }, taskStatus: { g6: 500 } });
    const r = await syncNow({ cfg, client: db, fetch, kind: 'events', gids: { g6: 'NYC', g1: 'NYC' }, now: NOW });
    check('a task that answers 500 in the events read is skipped with a warning; the others still apply',
      [r.ok, r.report.ok, r.report.listings, r.report.warnings.some(w => /g6/.test(w)), db.T.properties[0].stage, db.T.sync_runs.map(x => [x.kind, x.ok])],
      [true, true, 1, true, 'Accepted offer', [['events', true]]]);
    const db2 = fakeDb({ asana_tasks: [{ gid: 'g1', project_gid: NYC, kind: 'listing', property_id: 'p1' }] });
    const r2 = await syncNow({ cfg, client: db2, fetch: async () => res({}, 401), kind: 'events', gids: { g1: 'NYC' }, now: NOW });
    check('an aborted events read writes no sync_runs row', [r2.ok, r2.report.ok, r2.report.aborted, db2.T.sync_runs.length], [false, false, 'Asana refused the token', 0]);
  }

  t = await check1({});
  check('nothing changed: no sync, but checked_at moves', [t.sync.calls, t.state.ok, t.state.checked_at, t.r.gap], [[], true, NOW.toISOString(), false]);

  t = await check1({ events: { [NYC]: [{ data: [ev('s1')], sync: 'tN2' }] }, tasks: { s1: { gid: 's1', parent: { gid: 'g1' } } } });
  check('a subtask of a linked listing counts as that listing', [t.r.gap, t.sync.calls], [false, [{ kind: 'events', gids: { g1: 'NYC' } }]]);
  t = await check1({ events: { [NYC]: [{ data: [ev('s3')], sync: 'tN2' }] }, tasks: { s3: { gid: 's3', parent: { gid: 's2' } }, s2: { gid: 's2', parent: { gid: 'g1' } } } });
  check('a sub-subtask counts as its listing too', t.sync.calls, [{ kind: 'events', gids: { g1: 'NYC' } }]);
  t = await check1({ events: { [NYC]: [{ data: [{ action: 'changed', resource: { gid: 'sec1', resource_type: 'section' }, parent: null }], sync: 'tN2' }] } });
  check('a section event is no task', [t.sync.calls, t.r.gap], [[], false]);

  {
    const db = fakeDb({ asana_tasks: LINKED });
    t = await check1({ db, events: { [NYC]: [{ data: [ev('g1')], sync: 'tN2' }] } });
    check('the links are read once per check', db.calls.filter(c => c.t === 'asana_tasks').length, 1);
  }

  /* known tasks with no deal: one plain read in 15 minutes, not one per edit */
  {
    const KNOWN = LINKED.concat([{ gid: 'k1', project_gid: NYC, kind: 'listing', property_id: null, ignored: false }]);
    const kdb = () => fakeDb({ asana_tasks: KNOWN });
    const kev = (...g) => ({ [NYC]: [{ data: g.map(x => ev(x)), sync: 'tN2' }] });
    t = await check1({ db: kdb(), tokens: { [NYC]: 'tN', [NJ]: 'tJ' }, events: kev('k1') });
    const s1 = stateIn(t.stateFile);
    check('a known task with no deal waits: the first read runs once', [t.r.gap, t.sync.calls, s1.lastPlainAt, s1.plainWaiting], [false, [{ kind: 'plain' }], NOW.toISOString(), undefined]);
    t = await check1({ db: kdb(), tokens: { [NYC]: 'tN', [NJ]: 'tJ', lastPlainAt: ago(5) }, events: kev('k1') });
    const s2 = stateIn(t.stateFile);
    check('a second known edit inside 15 minutes waits', [t.sync.calls, t.fetch.calls.some(c => /^\/tasks\//.test(c)), !!s2.plainWaiting, s2.lastPlainAt, t.r.gap, t.r.ok, / \(1 waiting for the 15-minute read\)$/.test(t.r.detail)],
      [[], false, true, ago(5), false, true, true]);
    check('a known task read waits: sync_state says so', / \(1 waiting for the 15-minute read\)$/.test(t.state.detail), true);
    t = await check1({ db: kdb(), tokens: { [NYC]: 'tN', [NJ]: 'tJ', plainWaiting: ago(20), lastPlainAt: ago(16) } });
    const s3 = stateIn(t.stateFile);
    check('the waiting read runs on a quiet minute', [t.sync.calls, s3.plainWaiting, s3.lastPlainAt], [[{ kind: 'plain' }], undefined, NOW.toISOString()]);
    t = await check1({ db: kdb(), tokens: { [NYC]: 'tN', [NJ]: 'tJ', plainWaiting: ago(10), lastPlainAt: ago(5) } });
    check('a quiet minute inside 15 minutes keeps waiting', [t.sync.calls, !!stateIn(t.stateFile).plainWaiting], [[], true]);
    t = await check1({ db: kdb(), tokens: { [NYC]: 'tN', [NJ]: 'tJ', lastPlainAt: ago(1) }, events: { [NYC]: [{ data: [ev('n1')], sync: 'tN2' }] }, tasks: { n1: { gid: 'n1', parent: null } } });
    check('an unknown task is still read at once', [t.r.gap, t.sync.calls.map(c => c.kind)], [true, ['plain']]);
    {
      const sf = stateAt({ [NYC]: 'tN', [NJ]: 'tJ', lastPlainAt: ago(1) });
      const kdb2 = fakeDb({ asana_tasks: Array.from({ length: 200 }, (_, i) => ({ gid: 'x' + i, project_gid: NYC, kind: 'listing', property_id: null, ignored: false })) });
      const gids = Array.from({ length: 200 }, (_, i) => 'x' + i);
      let plains = 0, gets = 0;
      for (let i = 0; i < 10; i++) {
        const r = await check1({ db: kdb2, stateFile: sf, now: new Date(NOW.getTime() + i * 60000), events: kev.apply(null, gids) });
        plains += r.sync.calls.length; gets += r.fetch.calls.filter(c => /^\/tasks\//.test(c)).length;
      }
      check('200 known edits in a row cost one plain read: zero in ten minutes', [plains, gets], [0, 0]);
    }
    t = await check1({ db: kdb(), tokens: { [NYC]: 'tN', [NJ]: 'tJ', lastPlainAt: ago(1) }, events: { [NYC]: [{ data: [ev('sub1')], sync: 'tN2' }] }, tasks: { sub1: { gid: 'sub1', parent: { gid: 'k1' } } } });
    check('a subtask of a known no-deal task waits too', [t.r.gap, t.sync.calls, !!stateIn(t.stateFile).plainWaiting, stateIn(t.stateFile).lastPlainAt], [false, [], true, ago(1)]);
    {
      const sf = stateAt({ [NYC]: 'tN', [NJ]: 'tJ' });
      let mid = null;
      const sync = fakeSync(o => { if (o.kind === 'events') mid = tokensIn(sf); return { ok: true, report: { ok: true } }; });
      t = await check1({ db: kdb(), stateFile: sf, sync, events: { [NYC]: [{ data: [ev('k1'), ev('g1')], sync: 'tN2' }] } });
      check('a deferred plain read with a linked task: plain then events, tokens saved after both', [t.sync.calls, mid, tokensIn(sf)],
        [[{ kind: 'plain' }, { kind: 'events', gids: { g1: 'NYC' } }], { [NYC]: 'tN', [NJ]: 'tJ' }, { [NYC]: 'tN2', [NJ]: 'tJ' }]);
    }
    t = await check1({ db: kdb(), tokens: { [NYC]: 'tN', [NJ]: 'tJ', plainWaiting: ago(20), lastPlainAt: ago(16) }, sync: fakeSync({ ok: false, report: { ok: false, aborted: 'Asana is down' } }) });
    const s4 = stateIn(t.stateFile);
    check('a failed plain read keeps plainWaiting', [t.r.ok, !!s4.plainWaiting, s4.lastPlainAt], [false, true, ago(16)]);
  }

  /* a new house still joins its development, through that plain read (the real sync) */
  {
    const nj = JSON.parse(fs.readFileSync(path.join(FIX, 'tasks-' + NJ + '.json'), 'utf8')).data;
    const house = Object.assign(JSON.parse(JSON.stringify(nj.find(x => x.gid === '9000000000178'))),
      { gid: '9000000000999', name: '30 Lot Rd, Exampleton (House 3)', modified_at: '2026-11-06T14:00:00.000Z' });
    const db = fakeDb({
      dev_projects: [{ id: 'dev1', slug: '30-lot-rd', label: '30 Lot Rd', market: 'NJ', milestones: {}, asana_project_gid: DEV }],
      asana_tasks: [{ gid: 'marker', project_gid: NJ, kind: 'listing', ignored: true }],
      sync_runs: [{ id: 'r0', kind: 'asana', ok: true, started_at: '2026-11-06T12:00:00.000Z', finished_at: '2026-11-06T12:01:00.000Z', totals: { full: false } }]
    });
    const fullCfg = { asanaToken: 'tok-test-secret', asana: Object.assign({}, require('../helper/config.js').DEFAULTS.asana, { posts: null }) };
    const fetch = fakeFetch({ events: { [NJ]: [{ data: [ev('9000000000999')], sync: 'tJ2' }] }, tasks: { '9000000000999': { gid: '9000000000999', parent: null } },
      // a development of several houses has a 🚧 project per house, named for it (L.devAddresses, A.sameStreet keeps houses apart)
      replay: { tasks: { [NJ]: nj.concat([house]) }, projects: { [DEV]: { gid: DEV, name: '🚧 30 Lot Rd (House 3)' } } } });
    const sync = o => syncNow(Object.assign({ cfg: fullCfg, client: db, fetch, now: NOW }, o));
    const r = await checkEvents({ cfg: fullCfg, client: db, asana: createAsana(fullCfg, { fetch }), sync, stateFile: stateAt({ [NYC]: 'tN', [NJ]: 'tJ', '1209188026968549': 'tF' }), now: NOW });
    const job = db.T.properties.find(p => p.asana_gid === '9000000000999') || {};
    const place = db.T.places.find(p => p.id === job.place_id) || {};
    check('a new house still joins its development', [r.ok, r.gap, job.dev_project_id, place.dev_project_id], [true, true, 'dev1', 'dev1']);
    check('a new house: made by a plain read', db.T.sync_runs.slice(1).map(x => x.kind), ['asana']);
  }

  /* ================= readRun with gids ================= */
  const raw = (gid, name, project, extra) => Object.assign({ gid, name, completed: false, modified_at: '2026-11-06T14:00:00.000Z', parent: null,
    memberships: [{ project: { gid: project }, section: { name: 'Active' } }], custom_fields: [{ name: 'Listing Status', enum_value: { name: 'Active' }, display_value: 'Active' }] }, extra || {});
  {
    const fetch = fakeFetch({ tasks: { g1: raw('g1', '3 Sample Ave - 4C', NYC), s1: raw('s1', 'Order Photos', NYC, { parent: { gid: 'g1' }, memberships: [] }) },
      replay: { subtasks: { g1: [{ gid: 's1', name: 'Order Photos', completed: true, completed_at: '2026-11-06T14:00:00.000Z', parent: { gid: 'g1' } }] } } });
    const run = await readRun({ asana: createAsana(cfg, { fetch }), cfg, gids: { s1: 'NYC' } });
    check('a subtask event re-reads its parent', [run.ok, run.kind, run.full, run.listings.map(x => [x.gid, x.market, (x.subtasks || []).map(s => s.completed)])],
      [true, 'events', false, [['g1', 'NYC', [true]]]]);
    check('events run shape', [run.devs, run.loose, run.people, run.readProjects, run.totals, run.rowsRead], [[], [], null, [], { events: true }, { events: 1 }]);
    check('a task is read with limit off and the task fields', fetch.calls.filter(c => /^\/tasks\/s1\?/.test(c)).map(c => /limit=/.test(c)), [false]);
  }
  {
    const fetch = fakeFetch({ tasks: { g1: raw('g1', '3 Sample Ave - 4C', NYC) } });
    const run = await readRun({ asana: createAsana(cfg, { fetch }), cfg, gids: { g3: 'NYC', g1: 'NYC' } });
    check('a deleted task is skipped', [run.ok, run.listings.map(x => x.gid)], [true, ['g1']]);
    const gone = await readRun({ asana: createAsana(cfg, { fetch }), cfg, gids: { g3: 'NYC' } });
    check('a deleted task alone: listings empty, the run ok', [gone.ok, gone.listings], [true, []]);
  }
  {
    const fetch = fakeFetch({ tasks: { g1: raw('g1', '3 Sample Ave - 4C', '999') } });
    const run = await readRun({ asana: createAsana(cfg, { fetch }), cfg, gids: { g1: 'NYC' } });
    check('a task moved out of the listings is skipped', [run.ok, run.listings], [true, []]);
  }
  {
    const run = await readRun({ asana: createAsana(cfg, { fetch: async () => res({}, 401) }), cfg, gids: { g1: 'NYC' } });
    check('a refused token stops an events read', [run.ok, run.aborted], [false, 'Asana refused the token']);
  }

  /* ================= applyRun with an events run ================= */
  {
    const OLD = { id: 'r0', kind: 'asana', ok: true, started_at: '2026-11-06T12:00:00.000Z', finished_at: '2026-11-06T12:01:00.000Z', totals: { full: false, unlinked: [] } };
    const db = fakeDb({ sync_runs: [OLD], asana_tasks: [{ gid: 'marker', project_gid: NYC, kind: 'listing', ignored: true }] });
    const fetch = fakeFetch({ tasks: { g5: raw('g5', '5 Nowhere St - 1A', NYC) } });
    const run = await readRun({ asana: createAsana(cfg, { fetch }), cfg, gids: { g5: 'NYC' } });
    const out = await applyRun({ client: db, run, now: NOW, roster: [], initials: {} });
    const row = db.T.sync_runs.find(r => r.id === out.runId) || {};
    check('an events run is a sync_runs row of kind events', [row.kind, row.ok], ['events', true]);
    const good = db.T.sync_runs.filter(r => r.kind === 'asana' && r.ok).sort((a, b) => (a.started_at < b.started_at ? 1 : -1))[0];
    check('an events run leaves the plain read\'s starting point alone', good.id, 'r0');
    check('an events run doesn\'t touch the Errors page\'s list', 'unlinked' in (row.totals || {}), false);
  }

  /* ================= back-off ================= */
  {
    const bad = () => fakeSync(() => { throw new Error('one task keeps failing'); });
    const mk = () => ({ events: { [NYC]: [{ data: [ev('g1')], sync: 'tN2' }] } });
    const at = min => new Date(NOW.getTime() + min * 60000);
    const sf = stateAt({ [NYC]: 'tN', [NJ]: 'tJ' });
    for (let i = 0; i < 3; i++) await check1(Object.assign({ stateFile: sf, sync: bad(), now: at(i) }, mk()));
    check('three failures in a row slow the check to once in 10 minutes: count kept', [stateIn(sf).failures, stateIn(sf).firstFailedAt, stateIn(sf)[NYC]], [3, at(0).toISOString(), 'tN']);
    const s9 = fakeSync();
    t = await check1(Object.assign({ stateFile: sf, sync: s9, now: at(5) }, mk()));
    check('a skipped minute calls no Asana and no sync', [t.r.skipped, t.fetch.calls, s9.calls, t.db.T.sync_state || []], [true, [], [], []]);
    t = await check1(Object.assign({ stateFile: sf, sync: bad(), now: at(12) }, mk()));
    check('three failures in a row slow the check to once in 10 minutes: the 10th minute runs', [t.r.skipped, t.fetch.calls.length > 0, t.state.ok, stateIn(sf).failures], [undefined, true, false, 4]);
    t = await check1(Object.assign({ stateFile: sf, sync: bad(), now: at(15) }, mk()));
    check('three failures in a row slow the check to once in 10 minutes: still waiting after a failed try', [t.r.skipped, t.fetch.calls], [true, []]);
    t = await check1(Object.assign({ stateFile: sf, sync: fakeSync(), now: at(25) }, mk()));
    check('a success resets the count', [t.r.ok, stateIn(sf).failures, stateIn(sf).firstFailedAt, stateIn(sf)[NYC]], [true, undefined, undefined, 'tN2']);
    const sf2 = stateAt({ [NYC]: 'tN', [NJ]: 'tJ' });
    for (let i = 0; i < 2; i++) await check1(Object.assign({ stateFile: sf2, sync: bad(), now: at(i) }, mk()));
    t = await check1(Object.assign({ stateFile: sf2, sync: fakeSync(), now: at(2) }, mk()));
    check('two failures do not slow the check', [t.r.ok, t.r.skipped], [true, undefined]);
  }

  /* ================= one Asana run at a time ================= */
  {
    const order = []; let rel;
    const gate = new Promise(r => { rel = r; });
    const plain = runAsana('plain', async () => { order.push('plain start'); await gate; order.push('plain end'); return 'p'; });
    const events = runAsana('events', async () => { order.push('events'); return 'e'; });
    await new Promise(r => setImmediate(r));
    check('a plain read doesn\'t swallow an events run: it waits', order, ['plain start']);
    rel();
    check('then runs its own', [await plain, await events, order], ['p', 'e', ['plain start', 'plain end', 'events']]);
    let rel2;
    const gate2 = new Promise(r => { rel2 = r; });
    const ev1 = runAsana('events', async () => { await gate2; return 'e1'; });
    const pl = runAsana('plain', async () => 'p2');
    const ev2 = runAsana('events', async () => 'e2');
    rel2();
    check('an events run doesn\'t swallow a plain read; a second events check shares the first', [await ev1, await pl, await ev2], ['e1', 'p2', 'e1']);
  }

  /* the one-task sync of a new listing (R6): kind 'task' covers nothing. No kind joins it, it joins none, and everything waits its turn */
  {
    const order = []; let rel;
    const gate = new Promise(r => { rel = r; });
    const t1 = runAsana('task', async () => { order.push('task1 start'); await gate; order.push('task1 end'); return 't1'; });
    const pl = runAsana('plain', async () => { order.push('plain'); return 'p'; });
    const ev = runAsana('events', async () => { order.push('events'); return 'e'; });
    const t2 = runAsana('task', async () => { order.push('task2'); return 't2'; });
    await new Promise(r => setImmediate(r));
    check('a plain read, an events run and a second task sync do not join a running task sync: they wait', order, ['task1 start']);
    rel();
    const got = [await t1, await pl, await ev, await t2];
    check('then each runs its own, and a task sync never returned another run\'s answer', got, ['t1', 'p', 'e', 't2']);
    let rel3;
    const gate3 = new Promise(r => { rel3 = r; });
    const pl3 = runAsana('plain', async () => { await gate3; return 'p3'; });
    const tk = runAsana('task', async () => 'task-ran');
    const pl4 = runAsana('plain', async () => 'p4');
    rel3();
    check('a task sync waits for a running plain read and does not join it, and a later plain joiner still joins the plain read it met', [await pl3, await tk, await pl4], ['p3', 'task-ran', 'p3']);
  }

  if (failures.length) {
    console.log(pass + ' passed, ' + failures.length + ' failed\n');
    failures.forEach(f => console.log('  FAIL ' + f));
    process.exit(1);
  }
  console.log(pass + ' passed');
})().catch(e => { console.log('  FAIL ' + (e.stack || e)); process.exit(1); });
