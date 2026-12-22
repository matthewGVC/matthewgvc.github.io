/* ============================================================
   Start a development: how the desktop app starts it, and the one request it sends to Asana (R12, task 5b).
   Stand-ins only: a made-up home folder, a made-up database, an Asana that is a function here.

     node scripts/run-tests.js test-dev-start-up.js
   ============================================================ */
'use strict';

const fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
process.env.GVC_HELPER_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-devstart-'));
const orig = globalThis.fetch; let net = 0;
globalThis.fetch = async () => { net++; throw new Error('no network in this test'); };
const AW = require('../helper/asana-write.js');
const DM = require('../helper/dev-make.js');
const S = require('../helper/server.js');
const F = require('../assets/js/dev-start.js');

let pass = 0;
const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}
const res = (status, body) => ({ ok: status < 400, status, headers: { get: () => null }, json: async () => { if (body === undefined) throw new Error('not JSON'); return body; } });
const home = () => fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-devhome-'));
const ON = { on: true, markets: ['NJ'], existing: false, privacy: 'private_to_team', templates: { house: { gid: '901', name: 'Sample House Template' } } };
const put = (h, x) => fs.writeFileSync(path.join(h, 'start-dev.json'), typeof x === 'string' ? x : JSON.stringify(x));
const wait = ms => new Promise(r => setTimeout(r, ms));

/* a database that holds the asks and remembers what the switch's row was told */
function fakeDb(asks, o) {
  o = o || {};
  const db = { said: [], reads: 0, asks: asks || [], ready: () => o.ready !== false,
    async select(t) { if (t !== 'dev_requests') return []; db.reads++; if (o.onRead) await o.onRead(); return db.asks.filter(r => ['waiting', 'working', 'failed'].indexOf(r.status) !== -1).map(r => Object.assign({}, r)); },
    async update(t, m, patch) { const hit = t === 'dev_requests' ? db.asks.filter(r => r.id === m.id && r.status === m.status) : []; hit.forEach(r => Object.assign(r, patch)); return hit.map(r => Object.assign({}, r)); },
    async insert() { return []; },
    async upsert(t, rows, key) { if (o.away) throw new Error('away'); [].concat(rows).forEach(r => db.said.push([t, key, r.kind, r.ok, r.detail])); return rows; } };
  return db;
}

(async () => {
  /* ---------- the one request ---------- */
  {
    const calls = [];
    const send = answers => AW.projectMaker({ asanaToken: 'tok' }, async (url, q) => { calls.push([q.method, url.replace(/^https:\/\/app\.asana\.com\/api\/1\.0/, ''), JSON.parse(q.body)]); const a = answers.shift(); if (a instanceof Error) throw a; return a; });
    const data = { name: '12 Sample St', team: '77', privacy_setting: 'private_to_team', is_strict: true };
    const job = await send([res(201, { data: { gid: '555', status: 'in_progress', new_project: { gid: '8000' } } })])('901', data);
    check('it returns the job as Asana gave it', job, { gid: '555', status: 'in_progress', new_project: { gid: '8000' } });
    check('one POST, to that template, with exactly what it was handed', calls, [['POST', '/project_templates/901/instantiateProject?opt_fields=status,new_project.gid,new_project.name', { data }]]);
    const tried = async a => { calls.length = 0; const e = await send([a, res(201, { data: { gid: '1' } })])('901', data).then(() => null, x => x); return [e && e.status, calls.length]; };
    check('refused: the number Asana answered with, and never a second send, busy included', [await tried(res(400, {})), await tried(res(403, {})), await tried(res(404, {})), await tried(res(429, {})), await tried(res(500, {}))],
      [[400, 1], [403, 1], [404, 1], [429, 1], [500, 1]]);
    check('no answer, or one that can\'t be read: no number, so nobody says it was refused', [await tried(new Error('reset')), await tried(res(200))], [[undefined, 1], [undefined, 1]]);
    calls.length = 0;
    const bad = await Promise.all(['', null, '9/../1', 'abc'].map(g => send([res(201, { data: {} })])(g, data).then(() => 'sent', () => 'not sent')));
    check('a template that is no number is never sent', [bad, calls.length], [['not sent', 'not sent', 'not sent', 'not sent'], 0]);
    check('no token: no maker', AW.projectMaker({}), null);
    check('the template\'s number is nowhere in the code', ['asana-write.js', 'dev-make.js', 'server.js'].filter(f => /project_templates\/\d/.test(fs.readFileSync(path.join(__dirname, '..', 'helper', f), 'utf8'))), []);
  }

  /* ---------- the owner's link: is it a project (routes.js) ---------- */
  {
    const { asanaProjectRoute } = require('../helper/routes.js'), asked = [];
    const cfg0 = { asana: { listings: { NJ: '9001' }, pipeline: '9002' } };
    const r = (get) => asanaProjectRoute({ asana: { ready: () => true, get: async (p, q) => { asked.push([p, q.limit]); return get(); } }, cfg: cfg0 });
    const err = s => () => { const e = new Error('x'); if (s) e.status = s; throw e; };
    check('a project: its name, from one read', [await r(() => [{ gid: '5', name: '🚧 5 Sample St', archived: false }])({ gid: '5' }), asked], [{ ok: true, name: '🚧 5 Sample St' }, [['/projects/5', null]]]);
    check('what is wrong with it', [await r(() => [{ gid: '5', name: 'x', archived: true }])({ gid: '5' }), await r(() => [])({ gid: '5' }), await r(err(404))({ gid: '5' }), await r(err(403))({ gid: '5' }), await r(err())({ gid: '5' }), await r(err(500))({ gid: '5' })].map(x => x.why), ['archived', 'none', 'none', 'none', 'away', 'away']);
    asked.length = 0;
    check('not a number, or one of the team\'s own lists: Asana isn\'t asked', [(await r(() => [])({ gid: '5/x' })).why, (await r(() => [])({})).why, (await r(() => [])({ gid: '9001' })).why, (await r(() => [])({ gid: '9002' })).why, asked.length], ['none', 'none', 'ours', 'ours', 0]);
    const { DEFAULTS, teamLists } = require('../helper/config.js'), real = gid => asanaProjectRoute({ cfg: DEFAULTS, asana: { ready: () => true, get: async () => [{ gid, name: 'x' }] } })({ gid });
    check('a development\'s own project that the settings name can be linked; each of the nine lists can\'t', [await Promise.all(DEFAULTS.asana.devs.map(g => real(g).then(x => x.ok))), await Promise.all((teamLists ? teamLists(DEFAULTS.asana) : []).map(g => real(g).then(x => x.why)))],
      [[true, true, true, true], Array(9).fill('ours')]);
    check('no token: away', (await asanaProjectRoute({ asana: { ready: () => false }, cfg: cfg0 })({ gid: '5' })).why, 'away');
  }

  /* ---------- it starts ---------- */
  const cfg = h => ({ supabaseUrl: 'http://127.0.0.1:1', publishableKey: 'k', helperEmail: 'a@b.c', helperPassword: 'x', home: h, asanaToken: 'tok' });
  const quiet = console.log; console.log = () => {};
  {
    check('no account yet: it does not start', DM.startDevMaker({ home: home() }), null);
    const h = home(), db = fakeDb([{ id: 'a1', ask: 'new', status: 'waiting', step: null, market: 'NJ', asked_at: '2026-12-20T10:00:00Z' }]);
    const m = DM.startDevMaker(cfg(h), { db }); await wait(30); m.stop();
    check('no switch file: an ask is not worked, its page says why, and the row says off once', [db.asks[0].status, db.asks[0].message, db.said], ['failed', F.SAY.off, [['sync_state', 'kind', 'start-dev', true, 'off']]]);
    check('it holds the files of its own home', [m.files.map(f => path.relative(h, f))], [['start-dev.json', 'start-dev-count.json']]);
  }
  {   // with the switch off it still follows one that was sent
    const h = home(), asked = [];
    const db = fakeDb([{ id: 'a2', ask: 'project', dev_project_id: 'd1', status: 'working', step: 'making', job_gid: '555', sent_at: new Date().toISOString(), started_at: '2026-12-20T10:00:00Z', market: 'NJ', asked_at: '2026-12-20T10:00:00Z' }]);
    const m = DM.startDevMaker(cfg(h), { db, asana: { get: async p => { asked.push(p); return [{ gid: '555', status: 'failed' }]; } } }); await wait(40); m.stop();
    check('the switch off: a project already being made is still followed', [asked, db.asks[0].status, db.asks[0].message], [['/jobs/555'], 'failed', F.SAY.maybe]);
  }
  /* ---------- the switch's row ---------- */
  {
    const h = home(), db = fakeDb(), words = () => db.said.splice(0).map(x => x[4]);
    let now = Date.parse('2026-12-21T12:00:00Z');
    put(h, ON);
    const say = DM.switchSayer(db, () => path.join(h, 'start-dev.json'), () => new Date(now));
    await say(); await say();
    check('on: said at most once a minute', words(), ['on:NJ']);
    now += 61000; put(h, Object.assign({}, ON, { markets: ['NJ', 'FL'], existing: true })); await say();
    check('it names the markets, and whether those already here count', words(), ['on:NJ,FL+existing']);
    now += 61000; fs.unlinkSync(path.join(h, 'start-dev.json')); await say(); now += 61000; await say(); now += 61000; await say();
    check('the file taken away: off, once', words(), ['off']);
    now += 61000; put(h, '{ "on": tru'); await say();
    check('a damaged file is off', words(), []);
    now += 61000; put(h, ON); await say();
    check('and on again', words(), ['on:NJ']);
    const away = fakeDb([], { away: true }), s2 = DM.switchSayer(away, () => path.join(h, 'start-dev.json'), () => new Date(now));
    check('the database away: no throw, and it is said at the next look', [await s2(), await s2()], [false, false]);
  }
  {   // its own timer: a long follow does not stop it; a second look never starts while one runs
    const h = home(); let on = 0, most = 0, free; const held = new Promise(r => { free = r; });
    const db = fakeDb([], { onRead: async () => { on++; most = Math.max(most, on); await held; on--; } });
    put(h, ON);
    const m = DM.startDevMaker(cfg(h), { db, every: 5, sayEvery: 5, sayMs: 0 }); await wait(80);
    check('while a look is held the row is still said, and only one look runs', [db.said.length > 2, db.reads, most], [true, 1, 1]);
    free(); m.stop(); await wait(20);
  }
  console.log = quiet;

  /* ---------- only once the port is this app's ---------- */
  {
    const c = { port: 0, pairCode: 'x' }; let started = 0; const said = [];
    const a = await S.startWhenBound(c, () => { started++; return {}; }, m => said.push(m));
    check('the port is bound: it starts, and says so', [started, said.length, /listening/.test(said[0]), /Developments/.test(said[1])], [1, 2, true, true]);
    const port = a.address().port;
    const e = await S.startWhenBound({ port, pairCode: 'x' }, () => { started++; return {}; }, m => said.push(m)).then(() => null, x => x.code);
    check('another copy has the port: this one never starts it', [e, started], ['EADDRINUSE', 1]);
    a.close();
    const b = await S.startWhenBound({ port: 0, pairCode: 'x' }, () => { throw new Error('boom'); }, m => said.push(m));
    check('a failure to start it does not stop the app', [b.listening, /boom/.test(said[said.length - 1])], [true, true]); b.close();
    const d = await S.startWhenBound({ port: 0, pairCode: 'x' }, () => null, m => said.push(m)); d.close();
    check('no account: it says it is off', /off/.test(said[said.length - 1]), true);
  }
  check('nothing went out to the network', net, 0);
  globalThis.fetch = orig;

  if (failures.length) {
    console.log(pass + ' passed, ' + failures.length + ' failed\n');
    failures.forEach(f => console.log('  FAIL ' + f));
    process.exit(1);
  }
  console.log(pass + ' passed');
  process.exit(0);
})().catch(e => { console.log('  FAIL ' + (e.stack || e)); process.exit(1); });
