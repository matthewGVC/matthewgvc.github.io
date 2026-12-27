/* ============================================================
   Pairing with the desktop helper (helper/server.js): wrong codes are limited, a slip or two changes nothing, and the
   local preview's address is let in only when a setting asks for it.

   Plain Node:  node scripts/test-pair-limit.js   (a free port, a throwaway config folder)
   ============================================================ */
'use strict';

const fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
process.env.GVC_HELPER_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-pair-'));
const { loadConfig } = require('../helper/config.js');
const { startServer, route } = require('../helper/server.js');

let pass = 0;
const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}

const SITE = 'https://matthewgvc.github.io', LOCAL = 'http://localhost:8080';
const LOCKED = 'Too many wrong pairing codes. Wait 15 minutes, or restart the desktop app, then try again.';
const servers = [];
async function server(over) {
  const s = await startServer(Object.assign(loadConfig(), { port: 0, pairCode: '123456' }, over || {}));
  servers.push(s);
  const port = s.address().port;
  return (method, p, origin, code) => new Promise((resolve, reject) => {
    const headers = { origin };
    if (code !== undefined) headers['x-gvc-pair'] = code;
    const r = http.request({ host: '127.0.0.1', port, method, path: p, headers }, res => {
      let text = '';
      res.on('data', c => { text += c; });
      res.on('end', () => { let j = null; try { j = JSON.parse(text); } catch (e) { /* none */ } resolve({ status: res.statusCode, json: j }); });
    });
    r.on('error', reject);
    r.end();
  });
}

(async () => {
  route('POST', '/echo', () => Promise.resolve({ ok: true }));
  check('the local preview is off unless asked for', loadConfig().allowLocalSite, false);
  let req = await server();
  check('local preview refused', (await req('POST', '/echo', LOCAL, '123456')).status, 403);
  check('…its preflight too', (await req('OPTIONS', '/echo', LOCAL)).status, 403);
  check('the live site is let in', (await req('POST', '/echo', SITE, '123456')).status, 200);
  req = await server({ allowLocalSite: true });
  check('local preview let in when asked for', (await req('POST', '/echo', LOCAL, '123456')).status, 200);

  let now = 1000000;
  req = await server({ now: () => now });
  const post = code => req('POST', '/echo', SITE, code).then(r => r.status);
  const paired = code => req('GET', '/health', SITE, code).then(r => r.json.paired);
  check('a slip or two changes nothing', [await post('000000'), await post('000001'), await post('123456')], [403, 403, 200]);
  for (let i = 0; i < 40; i++) { await post(undefined); await post(''); }
  check('no code at all is not a try', await post('123456'), 200);
  for (let i = 0; i < 60; i++) await post('000000'); check('a browser left with an old code, asking all day, locks nobody out', await post('123456'), 200);
  for (let i = 0; i < 17; i++) await post('88' + (1000 + i));
  check('19 wrong: the right code still works', [await post('123456'), await paired('123456')], [200, true]);
  check('a wrong code on /health counts too', await paired('999999'), false);
  const r = await req('POST', '/echo', SITE, '123456');
  check('after 20 wrong codes even the right one waits, and says why', [r.status, r.json.error], [429, LOCKED]);
  check('…and /health gives nothing away', [await paired('123456'), await paired('999999')], [false, false]);
  check('a wrong guess gets the same answer as the right one', (await req('POST', '/echo', SITE, '999999')).json.error, LOCKED);
  now += 15 * 60 * 1000 - 1;
  check('still locked just short of 15 minutes', await post('123456'), 429);
  now += 2;
  check('open again after 15 minutes', [await post('123456'), await paired('123456')], [200, true]);
  check('a code of another length is just wrong', [await post('1234567'), await post('1')], [403, 403]);
  const src = fs.readFileSync(path.join(__dirname, '..', 'helper', 'server.js'), 'utf8');
  check('the code is compared in constant time', [/timingSafeEqual/.test(src), /[!=]==\s*cfg\.pairCode/.test(src)], [true, false]);

  servers.forEach(s => s.close());
  fs.rmSync(process.env.GVC_HELPER_HOME, { recursive: true, force: true });
  console.log(failures.length ? failures.length + ' FAILED, ' + pass + ' passed\n  - ' + failures.join('\n  - ') : 'pair limit: all ' + pass + ' checks passed');
  process.exit(failures.length ? 1 : 0);
})();
