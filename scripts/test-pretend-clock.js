/* The pretend clock (scripts/pretend-clock.js): the test's own code, a script in a box, a file's time and a page all go by it.
   node scripts/test-pretend-clock.js */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), vm = require('vm'), { spawnSync } = require('child_process');
const real = Date, clock = require('./pretend-clock.js');
let pass = 0; const failures = [];
const check = (name, got, want) => { const g = JSON.stringify(got), w = JSON.stringify(want); if (g === w) pass++; else failures.push(name + '\n      expected ' + w + '\n      got      ' + g); };

(async () => {
  clock.pin('2031-02-03T17:00:00Z');
  const DAY = '2031-02-03', day = (...d) => new Date(...d).toISOString().slice(0, 10);
  check('this code', [day(), day(Date.now()), new Date() instanceof Date, new Date() instanceof real, new Date().constructor === Date, new Date(0).getTime(), /Feb 03 2031|Feb 04 2031/.test(Date())], [DAY, DAY, true, true, true, 0, true]);
  { const was = Date.now; Date.now = () => was() + 864e5; const on = day(Date.now()); Date.now = was; check('a test\'s own Date.now goes in and comes out', [on, day(Date.now())], ['2031-02-04', DAY]); }
  check('a script in a box, and a box with its own clock', [vm.runInNewContext('new Date().toISOString().slice(0, 10)'), vm.runInNewContext('Date.now()', { Date: { now: () => 7 } })], [DAY, 7]);
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-clock-')), 'a.txt'); fs.writeFileSync(f, 'x');
  const made = day(fs.statSync(f).mtime); fs.utimesSync(f, new Date(), new Date(Date.now() - 2 * 864e5));
  check('a file\'s time: just made, then set back two days', [made, day(fs.statSync(f).mtimeMs), day((await fs.promises.stat(f)).mtime), await new Promise(r => fs.stat(f, (e, s) => r(day(s.mtime)))), fs.statSync(f).isFile()], [DAY, '2031-02-01', '2031-02-01', '2031-02-01', true]);
  fs.rmSync(path.dirname(f), { recursive: true });
  clock.pin('2026-12-15T17:00:00Z'); check('pinned again: the last day given', day(), '2026-12-15');
  { let said = ''; try { clock.pin('soon'); } catch (e) { said = e.message; } check('not a time: refused', /^Not a time: soon/.test(said), true); }
  const ask = (code, at) => spawnSync(process.execPath, ['-r', path.join(__dirname, 'pretend-clock.js'), '-e', code], { encoding: 'utf8', env: Object.assign({}, process.env, { NODE_OPTIONS: '', GVC_TEST_CLOCK: at }) }).stdout.trim();
  const SAY = 'console.log(new Date().toISOString().slice(0, 10))';
  check('--clock sets the day, a pinned test keeps its own, and no clock is today', [ask(SAY, '2031-02-03T17:00:00Z'), ask('require("./scripts/pretend-clock.js").pin("2026-12-15T17:00:00Z");' + SAY, '2031-02-03T17:00:00Z'), Math.abs(Number(ask('console.log(Date.now())', '')) - spawnSync(process.execPath, ['-p', 'Date.now()'], { encoding: 'utf8', env: Object.assign({}, process.env, { NODE_OPTIONS: '' }) }).stdout) < 60000], ['2031-02-03', '2026-12-15', true]);

  const { chromium } = require('playwright'), b = await chromium.launch();
  const see = async p => { await p.goto('data:text/html,hello'); return p.evaluate(() => [new Date().toISOString().slice(0, 10), new Date() instanceof Date]); };
  const c = await b.newContext();
  check('a page, in a context of its own or not', [await see(await c.newPage()), await see(await b.newPage())], [['2026-12-15', true], ['2026-12-15', true]]);
  await b.close();

  if (failures.length) { console.log(pass + ' passed, ' + failures.length + ' failed\n'); failures.forEach(x => console.log('  FAIL ' + x)); process.exit(1); }
  console.log(pass + ' passed');
})().catch(e => { console.log('FAIL', e); process.exit(1); });
