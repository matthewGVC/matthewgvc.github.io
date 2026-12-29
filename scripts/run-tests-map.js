/* ============================================================
   Which test covers which file, worked out from the tests themselves.
   Used by scripts/run-tests.js; `node scripts/run-tests-map.js <file>` lists the tests that reach a file,
   `node scripts/run-tests-map.js --test test-tv.js` lists what one test reaches.

   A test reaches: every repo file it requires (and what those require, all the way down), every repo
   file or folder it names in a string (a path.join(...) of plain strings counts), every page it opens
   (a string naming a folder with an index.html), and every script, style and file those pages load,
   with one more step for the paths a loaded script names itself (piece-loader.js, for one).

   EXTRA holds the few reaches no string shows: tests that search the whole repo.
   ============================================================ */
'use strict';

const fs = require('fs'), path = require('path');

/* Tests that read the repo wide, by walking folders. */
const EXTRA = {
  'test-seller-readers.js': ['assets/', 'workspace/', 'tools/', 'helper/', 'scripts/'],
  'test-deals-readers.js': ['assets/', 'workspace/', 'tools/', 'helper/', 'scripts/', 'supabase/', 'email/', 'listing-rules/'],
  'check-tools.js': ['tools/', 'assets/js/', 'assets/css/'],
  'test-import-symbols.js': ['assets/js/', 'helper/'],
};
/* A change here runs every test. */
const EVERYTHING = ['scripts/run-tests.js', 'scripts/run-tests-map.js', 'scripts/run-tests-temp.js', 'scripts/package.json', 'scripts/package-lock.json'];
/* The go-live scripts that aren't named test-*.js. */
const OTHERS = ['verify-local.js', 'check-tools.js', 'interact-local.js', 'dnd-local.js'];

function literals(src) {
  const out = [];
  // path.join(...) / path.resolve(...) of plain strings: join the strings
  for (const m of src.matchAll(/path\.(?:join|resolve)\(([^()]*)\)/g)) {
    const parts = [...m[1].matchAll(/(['"])((?:(?!\1)[^\\\n]|\\.)*)\1/g)].map(x => x[2]);
    if (parts.length > 1) out.push(parts.join('/'));
  }
  for (const m of src.matchAll(/(['"])((?:(?!\1)[^\\\n]|\\.){2,200})\1/g)) out.push(m[2]);
  for (const m of src.matchAll(/`([^`]{2,400})`/g)) for (const piece of m[1].split(/\$\{[^}]*\}/)) out.push(piece);
  return out;
}

function clean(s) {
  s = s.replace(/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?/, '').replace(/[?#].*$/, '').replace(/\\\\/g, '/').replace(/\\/g, '/').trim();
  return s;
}

function build(ROOT) {
  const exists = rel => { try { return fs.statSync(path.join(ROOT, rel)); } catch (e) { return null; } };
  const norm = p => path.relative(ROOT, p).split(path.sep).join('/');
  const inRepo = rel => rel && !rel.startsWith('..') && !path.isAbsolute(rel) && !/(^|\/)node_modules(\/|$)/.test(rel) && !rel.startsWith('exports');

  // resolve a path-ish string seen in `fromRel` to repo-relative paths (file or folder)
  function resolveStr(s, fromRel, allowDir) {
    s = clean(s);
    if (!s || s.length < 2 || /\s{2}|^\.+$|^[a-z]+:/i.test(s) || !/[\/.]/.test(s)) return null;
    const cands = [];
    if (s.startsWith('/')) cands.push(s.slice(1));
    else {
      cands.push(norm(path.resolve(path.join(ROOT, path.dirname(fromRel)), s)));
      cands.push(s.replace(/^(\.\.?\/)+/, ''));
    }
    for (const c of cands) {
      const rel = c.replace(/\/+$/, '');
      if (!inRepo(rel) || !rel) continue;
      const st = exists(rel);
      if (!st) continue;
      if (st.isFile()) return { file: rel };
      if (st.isDirectory()) {
        if (exists(rel + '/index.html')) return { page: rel + '/index.html', dir: allowDir && rel.includes('/') ? rel + '/' : null };
        if (allowDir && (rel.includes('/') || s.includes('/'))) return { dir: rel + '/' };
      }
    }
    return null;
  }

  const moduleCache = {};
  // everything a Node file reaches (requires followed all the way)
  // isTest: the test file itself (its pages count); a required module only reaches the files it names
  function nodeReach(rel, seen, isTest) {
    if (seen.has(rel)) return;
    seen.add(rel);
    let src; try { src = fs.readFileSync(path.join(ROOT, rel), 'utf8'); } catch (e) { return; }
    for (const m of src.matchAll(/require\(\s*['"](\.{1,2}\/[^'"]+)['"]\s*\)/g)) {
      let r = norm(path.resolve(path.join(ROOT, path.dirname(rel)), m[1]));
      if (!exists(r) && exists(r + '.js')) r += '.js';
      else if (exists(r) && exists(r).isDirectory() && exists(r + '/index.js')) r += '/index.js';
      if (exists(r) && exists(r).isFile() && inRepo(r)) nodeReach(r, seen, false);
    }
    const joined = new Set([...src.matchAll(/path\.(?:join|resolve)\(([^()]*)\)/g)].map(m => [...m[1].matchAll(/(['"])((?:(?!\1)[^\\\n]|\\.)*)\1/g)].map(x => x[2]).join('/')));
    for (const s of literals(src)) {
      const r = resolveStr(s, rel, true);
      if (!r) continue;
      if (r.file) { seen.add(r.file); if (isTest && /\.html$/.test(r.file)) pageReach(r.file, seen); }
      if (r.page && isTest) pageReach(r.page, seen);
      if (r.dir && (isTest || joined.has(s))) seen.add(r.dir);
    }
  }
  function pageReach(rel, seen) {
    if (seen.has('page:' + rel)) return;
    seen.add('page:' + rel); seen.add(rel);
    let src; try { src = fs.readFileSync(path.join(ROOT, rel), 'utf8'); } catch (e) { return; }
    for (const m of src.matchAll(/(?:src|href)\s*=\s*["']([^"']+)["']/g)) {
      const r = resolveStr(m[1], rel, false);
      if (!r) continue;
      if (r.file) { seen.add(r.file); if (/\.js$/.test(r.file)) scriptReach(r.file, rel, seen); }
      if (r.page) pageReach(r.page, seen);
    }
  }
  // one step into a browser script: the files it names (loaders, data files)
  function scriptReach(rel, pageRel, seen) {
    if (seen.has('script:' + rel)) return;
    seen.add('script:' + rel);
    let src; try { src = fs.readFileSync(path.join(ROOT, rel), 'utf8'); } catch (e) { return; }
    for (const s of literals(src)) {
      if (!/\.(js|css|json|html|svg|png|jpe?g|webp|woff2?|docx)$/i.test(clean(s))) continue;
      const r = resolveStr(s, pageRel, false) || resolveStr(s, rel, false);
      if (r && r.file) seen.add(r.file);
    }
  }

  const tests = {};
  const names = fs.readdirSync(path.join(ROOT, 'scripts')).filter(f => /^test-.*\.js$/.test(f)).concat(OTHERS.filter(f => exists('scripts/' + f)));
  let times = {};
  try {
    const dir = path.join(ROOT, 'exports', 'test-runs');
    const last = fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort();
    for (const f of last) {
      const run = {};   // a split test's jobs ("test-job-page.js 2/4") add up to the test's own weight
      for (const r of JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')).results) { const n = r.name.split(' ')[0]; run[n] = (run[n] || 0) + r.ms; }
      Object.assign(times, run);
    }
  } catch (e) { /* no past runs */ }
  for (const name of names) {
    const rel = 'scripts/' + name, seen = new Set();
    nodeReach(rel, seen, true);
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    const reach = [...seen].filter(x => !/^(page|script):/.test(x)).concat(EXTRA[name] || []);
    tests[name] = { reach: new Set(reach), scans: (EXTRA[name] || []).slice(), browser: /require\(['"]playwright['"]\)/.test(src) || /chromium/.test(src),
      weight: times[name] || src.length / 20 };
  }
  return { tests, EVERYTHING };
}

function select(graph, changed) {
  const why = {}, uncovered = [], scanned = [];
  const ev = changed.find(f => graph.EVERYTHING.includes(f));
  if (ev) return { tests: Object.keys(graph.tests), why, uncovered, scanned, everything: ev };
  for (const f of changed) {
    let hit = false, real = false;
    for (const [name, t] of Object.entries(graph.tests)) {
      const direct = f === 'scripts/' + name;
      const reached = t.reach.has(f) || [...t.reach].some(r => r.endsWith('/') && f.startsWith(r));
      if (direct || reached) {
        (why[name] = why[name] || []).push(f); hit = true;
        // a whole-repo scan (EXTRA) reaching it doesn't count as a test of it
        if (direct || [...t.reach].some(r => !t.scans.includes(r) && (r === f || (r.endsWith('/') && f.startsWith(r))))) real = true;
      }
    }
    if (/\.(js|mjs|html|css|sql|json)$/.test(f)) { if (!hit) uncovered.push(f); else if (!real) scanned.push(f); }
  }
  return { tests: Object.keys(why), why, uncovered, scanned };
}

module.exports = { build, select };

if (require.main === module) {
  const ROOT = path.join(__dirname, '..');
  const g = build(ROOT);
  const a = process.argv.slice(2);
  if (a[0] === '--test') { console.log([...g.tests[a[1]].reach].sort().join('\n')); }
  else if (a[0] === '--uncovered') {
    const { execFileSync } = require('child_process');
    const files = execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8' }).split('\n')
      .filter(f => /^(assets|workspace|tools|helper|supabase)\/.*\.(js|html|css|sql)$/.test(f));
    const r = select(g, files);
    console.log(r.uncovered.concat(r.scanned.map(f => f + '   (only a whole-repo scan)')).join('\n') + '\n' + r.uncovered.length + ' of ' + files.length +
      ' code files reached by no test, ' + r.scanned.length + ' only by a whole-repo scan');
  } else for (const f of a) console.log(f + ': ' + (select(g, [f]).tests.join(', ') || 'no test'));
}
