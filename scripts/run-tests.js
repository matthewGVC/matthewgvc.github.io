/* ============================================================
   Runs the tests that cover what changed, several at once.

     node scripts/run-tests.js              the tests that cover what this branch changed
                                            (against main, plus uncommitted and new files)
     node scripts/run-tests.js --all        every test (the go-live run)
     node scripts/run-tests.js --list       say which tests would run and why; run nothing
     node scripts/run-tests.js test-tv.js test-words.js     just these
     options: --base <ref> (default main)  --jobs <n>  --browsers <n>  --no-shards (run a split test as one job)
              --clock <time>  every test starts at that moment, e.g. 2027-06-15T17:00:00Z (scripts/pretend-clock.js)
              --no-browser    only the tests that open no browser

   It starts its own static server for the repo on a free port in 8150-8199 (no
   python -m http.server needed, and never a clash with another thread's server) and
   gives each test BASE=<that server>. Each test's output is kept and shown only if it
   fails. The times go to exports/test-runs/<date-time>.json, one new file per run.

   No test reaches anything live: scripts/stay-off-live.js is loaded into each one, and an address it
   refused is listed at the end. Run a test through this file, not by itself, to have that guard.

   Everything the tests put in the temporary folder goes in one folder made for the run, which is deleted
   when the run ends or is stopped (scripts/run-tests-temp.js). A failed test's own folder is kept, and
   the end of the run says where.

   Which test covers which file is worked out from the tests themselves (scripts/run-tests-map.js):
   the files a test requires or names, the pages it opens and the scripts and styles
   those pages load. A changed file no test reaches is listed as "not covered".
   ============================================================ */
'use strict';

const fs = require('fs'), path = require('path'), http = require('http'), os = require('os');
const { spawn, execFileSync } = require('child_process');
const deps = require('./run-tests-map.js'), temp = require('./run-tests-temp.js');
const ASKED = '[asked for something live] ', GUARD = path.join(__dirname, 'stay-off-live.js').replace(/\\/g, '/'), CLOCK = path.join(__dirname, 'pretend-clock.js').replace(/\\/g, '/');

const ROOT = path.join(__dirname, '..');
const PORTS = [8150, 8199];

const argv = process.argv.slice(2);
const flag = n => argv.includes(n);
const opt = (n, d) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : d; };
const named = argv.filter((a, i) => !a.startsWith('--') && !['--base', '--jobs', '--browsers', '--clock'].includes(argv[i - 1]));
const AT = opt('--clock', '');
if (flag('--clock') && isNaN(Date.parse(AT)) || argv.some(a => a.startsWith('--clock='))) { console.log('--clock needs a time after a space, for example 2027-06-15T17:00:00Z'); process.exit(2); }
const CPUS = os.cpus().length;
const JOBS = +opt('--jobs', Math.max(2, Math.min(16, CPUS - 2)));
const BROWSERS = +opt('--browsers', Math.max(1, Math.min(12, Math.floor(CPUS / 3))));   // 12 on Matt's 32-core PC: the whole run in under 3 minutes

function git(args) { return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).trim(); }

function changedFiles(base) {
  const mb = git(['merge-base', base, 'HEAD']);
  const set = new Set();
  const add = s => s.split('\n').map(x => x.trim()).filter(Boolean).forEach(f => set.add(f.replace(/\\/g, '/')));
  // committed on the branch + uncommitted tracked; --no-renames lists a rename as its old (deleted) and new names
  const status = git(['diff', '--name-status', '--no-renames', mb]).split('\n').filter(Boolean).map(l => l.split('\t'));
  add(status.map(x => x[1]).join('\n'));
  add(git(['ls-files', '--others', '--exclude-standard']));       // new files
  const deleted = status.filter(x => x[0] === 'D').map(x => x[1].replace(/\\/g, '/'));
  return { files: [...set].filter(f => !f.startsWith('docs/') && !f.startsWith('exports/')), deleted };
}

/* ---------- a worktree needs its node_modules linked (scripts\\ and helper\\) ---------- */
for (const dir of ['scripts', 'helper']) {
  try { require.resolve('playwright', { paths: [path.join(ROOT, dir)] }); }
  catch (e) {
    console.log('No node_modules for ' + dir + '\\ (playwright not found). In a worktree, link it from the main checkout first:\n' +
      '  New-Item -ItemType Junction -Path "<worktree>\\' + dir + '\\node_modules" -Target "<main checkout>\\' + dir + '\\node_modules"');
    process.exit(2);
  }
}

/* ---------- pick ---------- */
const graph = deps.build(ROOT);
let pick, why = {};
if (named.length) {
  pick = named.map(n => path.basename(n)).map(n => n.endsWith('.js') ? n : n + '.js');
  for (const n of pick) if (!graph.tests[n]) { console.log('No such test: ' + n); process.exit(2); }
} else if (flag('--all')) {
  pick = Object.keys(graph.tests);
} else {
  const base = opt('--base', 'main');
  const { files: changed, deleted } = changedFiles(base);
  const r = deps.select(graph, changed);
  // a deleted (or renamed-away) code file is in no test's reach any more, so nothing would pick the tests that used it
  const gone = deleted.filter(f => /^(assets|workspace|tools|helper|supabase|listing-rules)\/.*\.(js|mjs|html|css|sql|json)$/.test(f));
  if (gone.length && !r.everything) { r.tests = Object.keys(graph.tests); r.everything = gone[0] + ' was deleted or renamed'; }
  pick = r.tests; why = r.why;
  console.log(changed.length + ' file(s) changed against ' + base + '.');
  if (r.everything) console.log('  ' + r.everything + ' changed, so every test runs.');
  if (r.scanned.length) {
    console.log('  Reached only by tests that read the whole repo (no test opens or runs them):');
    r.scanned.forEach(f => console.log('    ' + f));
  }
  if (r.uncovered.length) {
    console.log('  Not covered by any test (check these by hand):');
    r.uncovered.forEach(f => console.log('    ' + f));
  }
}
if (flag('--no-browser')) pick = pick.filter(t => !graph.tests[t].browser);
pick.sort((a, b) => (graph.tests[b].weight || 0) - (graph.tests[a].weight || 0));   // slow first, so the run ends sooner

if (flag('--list')) {
  for (const t of pick) console.log('  ' + t + (why[t] ? '   <- ' + why[t].slice(0, 3).join(', ') + (why[t].length > 3 ? ' +' + (why[t].length - 3) : '') : ''));
  console.log(pick.length + ' test(s).');
  process.exit(0);
}
if (!pick.length) { console.log('Nothing to run.'); process.exit(0); }

/* a long test can split itself: `const SHARDS = n;` in its file runs n copies at once, each told SHARD=k/n */
const jobs = [];
for (const name of pick) {
  const m = /^const SHARDS = (\d+);/m.exec(fs.readFileSync(path.join(__dirname, name), 'utf8'));
  const n = m && !flag('--no-shards') ? +m[1] : 1;
  for (let k = 1; k <= n; k++) jobs.push({ name, shard: n > 1 ? k + '/' + n : null, label: n > 1 ? name + ' ' + k + '/' + n : name,
    browser: graph.tests[name].browser, weight: (graph.tests[name].weight || 0) / n });
}
jobs.sort((a, b) => b.weight - a.weight);

/* ---------- a static server, like python -m http.server ---------- */
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.ico': 'image/x-icon', '.woff': 'font/woff', '.woff2': 'font/woff2',
  '.ttf': 'font/ttf', '.otf': 'font/otf', '.pdf': 'application/pdf', '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', '.mp4': 'video/mp4', '.webm': 'video/webm', '.xml': 'text/xml' };

function serve(req, res) {
  let p;
  try { p = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch (e) { res.writeHead(400); return res.end(); }
  const file = path.join(ROOT, p), rel = path.relative(ROOT, file);
  if (rel.startsWith('..') || path.isAbsolute(rel) || p.includes('\0')) { res.writeHead(403); return res.end(); }
  fs.stat(file, (err, st) => {
    if (!err && st.isDirectory()) {
      if (!p.endsWith('/')) { const u = new URL(req.url, 'http://x'); res.writeHead(301, { Location: p + '/' + u.search }); return res.end(); }
      return send(path.join(file, 'index.html'), res);
    }
    send(file, res);
  });
}
function send(file, res) {
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/html' }); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(buf);
  });
}
function listen() {
  return new Promise((resolve, reject) => {
    const ports = []; for (let p = PORTS[0]; p <= PORTS[1]; p++) ports.push(p);
    ports.sort(() => Math.random() - 0.5);
    const next = () => {
      const port = ports.pop();
      if (!port) return reject(new Error('No free port in ' + PORTS.join('-')));
      // this machine only, on both loopbacks: 'localhost' is ::1 first on Windows, and a 127.0.0.1-only server made every request wait
      const a = http.createServer(serve), b = http.createServer(serve);
      a.once('error', () => next());
      a.listen(port, '::1', () => {
        b.once('error', () => { a.close(); next(); });
        b.listen(port, '127.0.0.1', () => resolve({ srv: { close: () => { a.close(); b.close(); } }, port }));
      });
    };
    next();
  });
}

/* ---------- run ---------- */
function runOne(job, env) {
  const name = job.label;
  if (job.shard) env = Object.assign({}, env, { SHARD: job.shard });
  return new Promise(resolve => {
    const t0 = Date.now();
    const child = spawn(process.execPath, [path.join(__dirname, job.name)], { cwd: ROOT, env, windowsHide: true });
    let out = '';
    child.stdout.on('data', d => out += d); child.stderr.on('data', d => out += d);
    child.on('close', code => {
      const m = out.match(/(\d+)\s+(?:checks?\s+)?passed/g) || out.match(/\bok (\d+) checks/g) || out.match(/^(\d+) photo placements measured/gm);
      const checks = m ? m.reduce((s, x) => s + parseInt(x.replace(/^\D+/, ""), 10), 0) : null;
      // a part that ends without its count never reached the file's own pass/fail report: count it a failure
      if (code !== 0) code = code || 1;   // killed by a signal: code is null, still a failure
      if (job.shard && !code && checks == null) { code = 1; out += '\n(this part printed no "N passed" line, so its result was never reported)'; }
      resolve({ name, code, dir: env.TEMP, ms: Date.now() - t0, checks, out });
    });
  });
}

(async () => {
  const { srv, port } = await listen();
  const BASE = 'http://localhost:' + port;
  const env = Object.assign({}, process.env, { BASE, GVC_TEST_RUN: '1', NODE_OPTIONS: ((process.env.NODE_OPTIONS || '') + ' --require "' + GUARD + '"' + (AT ? ' --require "' + CLOCK + '"' : '')).trim() }, AT ? { GVC_TEST_CLOCK: AT } : {});
  if (AT) console.log('Pretend clock: every test starts at ' + AT);
  console.log('Running ' + pick.length + ' test(s) as ' + jobs.length + ' jobs, ' + JOBS + ' at a time (' + BROWSERS + ' browser tests at most), server ' + BASE + '\n');
  const t0 = Date.now(), results = [], queue = jobs.slice(), tmp = temp.open();
  let running = 0, browsers = 0, started = 0;
  await new Promise(done => {
    const tick = () => {
      if (!queue.length && !running) return done();
      while (running < JOBS && queue.length) {
        const i = queue.findIndex(j => !j.browser || browsers < BROWSERS);
        if (i < 0) break;
        const job = queue.splice(i, 1)[0], b = job.browser, name = job.label;
        running++; if (b) browsers++;
        runOne(job, Object.assign({}, env, tmp.env(tmp.job(++started, name)))).then(r => {
          running--; if (b) browsers--;
          results.push(r);
          console.log((r.code ? 'FAIL ' : '  ok ') + name.padEnd(34) + (r.ms / 1000).toFixed(1).padStart(6) + 's' + (r.checks != null ? '  ' + r.checks + ' checks' : ''));
          if (r.code) console.log(r.out.split('\n').slice(-40).map(l => '       | ' + l).join('\n'));
          tick();
        });
      }
    };
    tick();
  });
  srv.close();
  const wall = Date.now() - t0, sum = results.reduce((s, r) => s + r.ms, 0);
  const failed = results.filter(r => r.code);
  const left = await tmp.close(failed.map(r => r.dir));
  const checks = results.reduce((s, r) => s + (r.checks || 0), 0);
  console.log('\n' + (failed.length ? failed.length + ' FAILED: ' + failed.map(r => r.name).join(', ') : 'All ' + results.length + ' passed') +
    '. ' + checks + ' checks. ' + (wall / 1000).toFixed(0) + 's wall clock (' + (sum / 1000).toFixed(0) + 's if run one after another).');
  if (left.kept.length) console.log('\nThe failed tests\' temporary files are kept; delete them when you are done:\n' + left.kept.map(d => '  ' + d).join('\n'));
  if (!left.clean) console.log('\nSome of this run\'s temporary files are still there. If this folder is still there in a few minutes, delete it: ' + tmp.dir);
  const live = {};
  for (const r of results) for (const l of r.out.split('\n')) if (l.startsWith(ASKED)) (live[l.slice(ASKED.length).trim()] = live[l.slice(ASKED.length).trim()] || new Set()).add(r.name);
  if (Object.keys(live).length) {
    console.log('\nAsked for something live (refused; give the test a stand-in):');
    for (const k of Object.keys(live).sort()) console.log('  ' + k + '   <- ' + [...live[k]].sort().join(', '));
  }
  try {
    const dir = path.join(ROOT, 'exports', 'test-runs'); fs.mkdirSync(dir, { recursive: true });
    const d = new Date(), stamp = d.toISOString().slice(0, 19).replace('T', '-').replace(/:/g, '');
    let file = path.join(dir, stamp + '.json'), k = 1; while (fs.existsSync(file)) file = path.join(dir, stamp + '-' + (++k) + '.json');
    fs.writeFileSync(file, JSON.stringify({ at: d.toISOString(), head: git(['rev-parse', '--short', 'HEAD']), jobs: JOBS, browsers: BROWSERS,
      wall_ms: wall, sum_ms: sum, results: results.map(r => ({ name: r.name, ok: !r.code, ms: r.ms, checks: r.checks })) }, null, 1));
  } catch (e) { /* the times are a nicety */ }
  process.exit(failed.length ? 1 : 0);
})();
