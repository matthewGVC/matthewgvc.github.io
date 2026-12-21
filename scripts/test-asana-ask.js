/* node scripts/test-asana-ask.js: asking Asana about a missing task before calling it gone (helper/asana/ask.js).
   Asana is the real client on a stand-in network; every id here is made up. */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const { askAll, FILE } = require('../helper/asana/ask.js');
const { createAsana } = require('../helper/asana/client.js');
const { replayFetch } = require('../helper/asana/replay.js');

let pass = 0, fail = 0;
const check = (name, got, want) => { if (JSON.stringify(got) === JSON.stringify(want)) pass++; else { fail++; console.log('FAIL ' + name + '\n      expected ' + JSON.stringify(want) + '\n      got      ' + JSON.stringify(got)); } };
const home = () => fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-ask-'));
const NOW = Date.parse('2026-12-22T08:00:00Z');                    // 03:00 in New York
const net = (answer, log) => createAsana({ asanaToken: 'tok' }, { sleep: async () => {}, fetch: async url => {
  const u = new URL(url), gid = u.pathname.split('/').pop();
  if (log) log.push(gid + '?' + u.searchParams);
  const a = answer(gid);
  if (a === 'down') throw new Error('no network');
  return typeof a === 'number' ? { ok: false, status: a, headers: { get: () => null }, json: async () => ({}) }
    : { ok: true, status: 200, headers: { get: () => null }, json: async () => a };
} });
const inProjects = (...g) => ({ data: { gid: 'x', memberships: g.map(x => ({ project: { gid: x } })) } });
const ids = (n, p) => Array.from({ length: n }, (_, i) => (p || 't') + i);
const saved = h => JSON.parse(fs.readFileSync(path.join(h, FILE), 'utf8'));

(async () => {
  {
    const log = [], table = { a: 404, b: 403, c: inProjects('p1', 'p2'), d: inProjects(), e: 500, f: 400, g: { data: { gid: 'g' } }, h: { data: [] } };
    const r = await askAll({ asana: net(g => table[g], log), home: home(), key: 'listings', lists: [{ gids: Object.keys(table), max: 40 }], max: 60, now: NOW });
    check('every answer', Object.keys(table).map(g => r.of(g)), [{ state: 'deleted', projects: [] }, { state: 'found', projects: [] }, { state: 'found', projects: ['p1', 'p2'] },
      { state: 'found', projects: [] }, { state: 'unknown', projects: [] }, { state: 'unknown', projects: [] }, { state: 'unknown', projects: [] }, { state: 'unknown', projects: [] }]);
    check('a task never asked about is unknown', r.of('zz').state, 'unknown');
    check('only the project ids are asked for', log[0], 'a?opt_fields=memberships.project.gid');
    check('counts', [r.asked, r.waiting], [8, 0]);
  }
  for (const [what, a] of [['5xx', 503], ['429', 429], ['no network', 'down']]) {
    const seen = [], r = await askAll({ asana: net(g => { if (seen.indexOf(g) === -1) seen.push(g); return a; }), home: home(), key: 'k', lists: [{ gids: ids(6) }], max: 60, now: NOW });
    check('three in a row end the asking: ' + what, [seen.length, r.asked, r.waiting], [3, 3, 3]);
  }
  {
    const r = await askAll({ asana: net(g => ({ t0: 500, t1: 500, t2: 404, t3: 500, t4: 500, t5: 404 })[g]), home: home(), key: 'k', lists: [{ gids: ids(6) }], max: 60, now: NOW });
    check('an answer between two failures starts the count again', [r.asked, r.of('t5').state], [6, 'deleted']);
    const r2 = await askAll({ asana: net(g => (g === 't1' ? 401 : 404)), home: home(), key: 'k', lists: [{ gids: ids(6) }], max: 60, now: NOW });
    check('a refused token ends it at once', [r2.asked, r2.of('t1').state, r2.of('t2').state], [2, 'unknown', 'unknown']);
    const r3 = await askAll({ asana: net(() => 403), home: home(), key: 'k', lists: [{ gids: ids(6) }], max: 60, now: NOW });
    check('403s and 400s are answers, not failures', r3.asked, 6);
  }
  {
    const log = [], r = await askAll({ asana: net(() => 404, log), home: home(), key: 'k', lists: [{ gids: ids(50, 'l'), max: 40 }, { gids: ids(50, 'c').concat('l0') }], max: 60, now: NOW });
    check('40 of the first list, 60 in all, nothing asked twice', [log.length, log.filter(x => x[0] === 'l').length, new Set(log).size, r.waiting], [60, 40, 60, 40]);
  }
  {
    const h = home(), day = n => NOW + n * 86400e3, asked = [];
    const go = (gids, n, key) => { asked.length = 0; return askAll({ asana: net(g => { asked.push(g); return 500 === n ? 500 : inProjects('p'); }), home: h, key: key || 'k', lists: [{ gids }], max: 2, now: day(n) }); };
    await go(['a', 'b', 'c', 'd', 'e'], 0); check('first night', asked.slice(), ['a', 'b']);
    await go(['a', 'b', 'c', 'd', 'e'], 1); check('never asked first', asked.slice(), ['c', 'd']);
    await go(['a', 'b', 'c', 'd', 'e'], 2); check('then asked longest ago', asked.slice(), ['e', 'a']);
    check('the file keeps the New York day', saved(h).k, { a: '2026-12-24', b: '2026-12-22', c: '2026-12-23', d: '2026-12-23', e: '2026-12-24' });
    await go(['x'], 2, 'pipeline'); check('each reader has its own part', Object.keys(saved(h)).sort(), ['k', 'pipeline']);
    await go(['b'], 3); check('an id no longer missing leaves the file', saved(h).k, { b: '2026-12-25' });
    fs.writeFileSync(path.join(h, FILE), '{broken'); await go(['a', 'b', 'c'], 4);
    check('a damaged file means never asked', [asked.slice(), Object.keys(saved(h).k)], [['a', 'b'], ['a', 'b']]);
    const dir = home(); fs.mkdirSync(path.join(dir, FILE));
    check('a file that cannot be written changes nothing', (await askAll({ asana: net(() => 404), home: dir, key: 'k', lists: [{ gids: ['a'] }], max: 5, now: NOW })).of('a').state, 'deleted');
  }
  {
    const none = await askAll({ asana: null, home: null, key: 'k', lists: [{ gids: ['a'] }], max: 5, now: NOW });
    check('with no Asana to ask, everything is unknown', [none.of('a').state, none.asked, none.waiting], ['unknown', 0, 1]);
    const dir = path.join(__dirname, '..', 'helper', 'fixtures', 'synthetic', 'asana');
    const asana = createAsana({ asanaToken: 't' }, { fetch: replayFetch(dir, { tasks: { '11': [{ gid: '1', memberships: [{ project: { gid: '11' } }] }] }, hidden: { '2': 403 } }) });
    const r = await askAll({ asana, home: null, key: 'k', lists: [{ gids: ['1', '2', '3'] }], max: 5, now: NOW });
    check('the replay answers one task', ['1', '2', '3'].map(g => r.of(g)), [{ state: 'found', projects: ['11'] }, { state: 'found', projects: [] }, { state: 'deleted', projects: [] }]);
  }
  console.log(pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('FAIL (threw) ' + (e && e.stack || e)); process.exit(1); });
