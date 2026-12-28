/* The guard that keeps the tests off everything live (scripts/stay-off-live.js, loaded by scripts/run-tests.js).
   node scripts/run-tests.js test-stay-off-live.js */
'use strict';
const http = require('http'), path = require('path'), { spawnSync } = require('child_process');
const G = require('./stay-off-live.js');   // the page part opens playwright in a process of its own
let passed = 0; const bad = [];
const check = (n, got, want) => { if (JSON.stringify(got) === JSON.stringify(want)) passed++; else bad.push(n + '\n      expected ' + JSON.stringify(want) + '\n      got      ' + JSON.stringify(got)); };
const DB = 'nothing-real.supabase.co';   // a made-up project: refused by name, never looked up

(async () => {
  check('this PC and the public libraries', ['localhost', '127.0.0.1', '::1', 'cdn.jsdelivr.net'].map(G.allowed), [true, true, true, true]);
  check('nothing live', [DB, 'oauth2.googleapis.com', 'app.asana.com', 'matthewgvc.github.io', 'localhost.example.com', 'evilcdn.jsdelivr.net.example.com'].map(G.allowed), [false, false, false, false, false, false]);

  // a test's own code, in a process of its own so what it asks for isn't listed against this test
  const run = code => spawnSync(process.execPath, ['--require', path.join(__dirname, 'stay-off-live.js'), '-e', code], { encoding: 'utf8', env: Object.assign({}, process.env, { NODE_OPTIONS: '' }) });
  const f = run("fetch('https://" + DB + "/auth/v1/logout?x=secret').catch(e => console.log(e.cause.code))");
  check('fetch is refused, and named without what it carried', [f.stdout.trim(), f.stderr.includes(G.MARK + DB), /secret/.test(f.stderr)], ['ENOTFOUND', true, false]);
  const h = run("require('https').get('https://" + DB + "').on('error', e => console.log(e.code))");
  check('so is https', h.stdout.trim(), 'ENOTFOUND');

  // a page
  const srv = http.createServer((q, r) => { r.writeHead(200, { 'Content-Type': 'text/html' }); r.end('<title>here</title>'); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = 'http://localhost:' + srv.address().port;
  const code = "(async (o) => { const { chromium } = require('playwright'), b = await chromium.launch(); for (const p of [await b.newPage(), await (await b.newContext()).newPage()]) { await p.goto(o); " +
    "console.log(await p.evaluate(() => fetch('https://" + DB + "/storage/v1/object?key=secret', { method: 'POST' }).then(() => 'reached', () => 'refused'))); " +
    "console.log(await p.evaluate(() => fetch('http://localhost:47610/health').then(() => 'reached', () => 'refused'))); " +
    "await p.route('**/rest/v1/**', r => r.fulfill({ status: 200, headers: { 'Access-Control-Allow-Origin': '*' }, body: 'stand-in' })); " +
    "console.log(await p.evaluate(() => fetch('https://" + DB + "/rest/v1/x').then(r => r.text(), () => 'refused'))); " +
    "const out = () => p.evaluate(() => fetch('https://" + DB + "/auth/v1/logout?scope=local', { method: 'POST' }).then(r => r.status, () => 'refused')); console.log(await out()); " +
    "await p.route('**/auth/v1/logout**', r => r.fulfill({ status: 200, body: 'the test' })); console.log(await out()); } await b.close(); })(" + JSON.stringify(base) + ")";
  const child = await new Promise(res => { const c = require('child_process').spawn(process.execPath, ['--require', path.join(__dirname, 'stay-off-live.js'), '-e', code], { cwd: __dirname, env: Object.assign({}, process.env, { NODE_OPTIONS: '' }) }); let out = '', err = ''; c.stdout.on('data', d => out += d); c.stderr.on('data', d => err += d); c.on('close', () => res({ out, err })); });
  check('a page is refused the database and the real desktop app, its stand-ins still answer, a sign-out is heard, and the test\'s own answer wins', child.out.trim().split(/\s*\n\s*/), ['refused', 'refused', 'stand-in', '204', '200', 'refused', 'refused', 'stand-in', '204', '200']);
  check('and it is named, without what it carried', [child.err.includes(G.MARK + 'POST ' + DB + '/storage/v1/object'), child.err.includes('localhost:47610'), /secret/.test(child.err)], [true, false, false]);
  srv.close();

  console.log(passed + ' passed' + (bad.length ? ', ' + bad.length + ' failed\n  FAIL ' + bad.join('\n  FAIL ') : ''));
  process.exit(bad.length ? 1 : 0);
})();
