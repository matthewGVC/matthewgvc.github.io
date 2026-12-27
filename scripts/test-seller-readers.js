/* ============================================================
   Who may name the seller table (stage 7, decision 53).

   Seller names and sellers' attorneys are on screen for personal sign-ins and nowhere else:
   never printed, never in Errors, emails, tiles, pieces, the TV or the AI folder guess. This
   test searches the repo for the three names that reach the table and fails if any file outside
   the short list below mentions them. To let a new file read it, change this list on purpose.

   Not searched: node_modules, docs, exports, supabase/undo, .git, the test scripts and Markdown (*.md) files.

   Plain Node:  node scripts/test-seller-readers.js
   ============================================================ */
'use strict';

const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');

const NAMES = ['deal_sellers', 'deal_seller_changes', 'save_deal_sellers'];
const ALLOWED = [
  'supabase/migrations/0031_nyc_cheat_sheet.sql',
  'supabase/migrations/0058_locks_in_the_database.sql',   // who reads them, narrowed for agents
  'supabase/migrations/0059_the_rest_of_the_rules.sql',   // an ops manager writes them in their own markets only
  'workspace/cheat-sheet/index.html',
  'assets/js/job-page/sellers.js',
  'helper/facts-backup.js',
  'helper/backup.js',
  'helper/supabase.js'          // its read order (KEY), so the helper can read a table that has no id
];
const SKIP_DIRS = new Set(['node_modules', 'docs', 'exports', '.git', '.claude', '.superpowers']);
const SKIP_PATHS = ['supabase/undo'];
const TEXT = /\.(js|mjs|cjs|html|css|sql|json|txt|yml|yaml)$/i;   // not .md: Markdown is documentation (supabase/README.md lists the tables), not a reader

let pass = 0;
const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}

const files = [];
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const rel = path.relative(ROOT, path.join(dir, e.name)).split(path.sep).join('/');
    if (e.isDirectory()) {
      if (SKIP_DIRS.has(e.name) || SKIP_PATHS.includes(rel)) continue;
      walk(path.join(dir, e.name));
    } else if (TEXT.test(e.name)) {
      if (/^scripts\/test-[^/]*\.js$/.test(rel)) continue;   // the tests name them to test them
      files.push(rel);
    }
  }
})(ROOT);

const readers = [];
for (const rel of files) {
  const text = fs.readFileSync(path.join(ROOT, rel), 'utf8');
  if (NAMES.some(n => text.includes(n))) readers.push(rel);
}

check('the search looked at the repo (not an empty walk)', files.length > 100, true);
check('Markdown files are documentation: none is searched', files.filter(f => /\.md$/i.test(f)), []);
check('the node_modules, docs, exports and supabase/undo folders are not searched', files.filter(f => /^(docs|exports|supabase\/undo)\//.test(f) || /(^|\/)node_modules\//.test(f)), []);
check('only the allowed files name the seller table or its function', readers.filter(f => !ALLOWED.includes(f)).sort(), []);
// the files that must never read it, named so a failure above has a plain reason
for (const f of ['helper/weekly-report.js', 'helper/folder-ai.js', 'tools/cheat-sheet/index.html', 'workspace/match/index.html', 'workspace/index.html', 'workspace/tv/index.html', 'assets/js/tv.js', 'workspace/building/index.html', 'assets/js/building-page.js']) {
  check(f + ' exists (a renamed page must not slip out of this list)', fs.existsSync(path.join(ROOT, f)), true);
  check(f + ' never names it', readers.includes(f), false);
}
// every file on the allowed list must exist, or the list is out of date
for (const f of ALLOWED) check(f + ' (allowed) exists', fs.existsSync(path.join(ROOT, f)), true);
check('every allowed file really names the table (the list is exactly the readers)', ALLOWED.filter(f => !readers.includes(f)), []);
check('the allowed list holds no file twice', ALLOWED.length, new Set(ALLOWED).size);

if (failures.length) {
  console.log(pass + ' passed, ' + failures.length + ' failed\n');
  failures.forEach(f => console.log('  FAIL ' + f));
  process.exit(1);
}
console.log(pass + ' passed');
