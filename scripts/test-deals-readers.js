/* =====================================================   Who may name the deal records (stage R5, D153).

   Buyers, sellers, attorneys, prices and commission are read by the owner, an admin and ops, and nowhere else:
   never in Errors, an email, a tile, a piece, the TV or a question to Claude. This test searches the repo for
   the names that reach the tables and fails if any file outside the short list below mentions them. To
   let a new file read them, change this list on purpose.

   Names print in one place only: the transaction sheet a person prints from a deal's page. It is drawn by the page
   already on this list, from words in assets/js/deal-sheet.js, which names no table: it added no reader.

   Not searched: node_modules, docs, exports, supabase/undo, .git, the test scripts and Markdown (*.md) files.

   Plain Node:  node scripts/test-deals-readers.js
   ============================================================ */
'use strict';

const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');

const NAMES = ['deal_records', 'deal_parties', 'may_read_deals', 'deal_closings', 'deal_sold_list', 'may_read_deal_market', 'team_track_record', 'client_deals', 'client_deal_agents', 'deal_points', 'deal_address_fixes'];
const ALLOWED = [
  'supabase/migrations/0040_deal_records.sql',
  'supabase/migrations/0048_deal_closings.sql',
  'supabase/migrations/0050_team_track_record.sql',   // the same deals for agents and marketing, with no price to give
  'supabase/migrations/0057_deal_address_fixes.sql',  // the addresses put right by hand: the table, not the addresses
  'supabase/migrations/0067_agents_from.sql',        // whether an agent's name came from the MLS, and the same rebuild with that column
  'supabase/migrations/0083_client_deals.sql',       // deals under way for our buyers and tenants: who reads which, and whose each one is
  'supabase/migrations/0090_chosen_agent_clash.sql',   // two people choosing one deal's agent: the second is told
  'supabase/migrations/0091_buyer_tasks.sql',        // whose market an answer is in: the same people, and no deal table is read
  'supabase/migrations/0088_prices.sql',             // who may read a contract price asked for: the same people, and no deal table is read
  'supabase/migrations/0107_small_rules.sql',        // the same function as 0088's with the same people, and no deal table is read
  'assets/js/client-deals-card.js',                  // an agent's own, on their Overview: the one reader there
  'supabase/migrations/0069_mark_taken_off.sql',   // a mark taken off is remembered
  'supabase/migrations/0066_whole_deal_records.sql',   // the mark kept on a record set aside, and the import's one write
  'supabase/migrations/0065_deal_fell_through.sql',   // the mark on a deal that fell through, and its undo
  'helper/deals/address-fixes.js', // reads that list
  'supabase/migrations/0056_deal_points.sql',         // where those deals are: a key and a point, nothing else
  'scripts/audit-copy.js',      // the audit's private copy: fills them with made-up deals in a local database, and never reads a real row
  'helper/deals/points.js',     // looks each address up once, and writes only the points
  'helper/deals/import.js',     // the hand-run import: the only writer of the deal sheets
  'helper/deals/closings.js',   // the track record: reads them, writes its own two tables
  'helper/backup.js',
  'helper/supabase.js',         // only the order deal_points is read in (it has no id)
  'assets/js/deals-page.js',              // the track record and the deal sheet on screen (workspace/deals/): its gate comes before every read
  'assets/js/job-page/deal-link.js'       // a listing's "Deal sheet" line: ids and dates only, for the same people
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
check('only the allowed files name the deal tables or their function', readers.filter(f => !ALLOWED.includes(f)).sort(), []);
// the files that must never read it, named so a failure above has a plain reason
for (const f of ['helper/weekly-report.js', 'helper/folder-ai.js', 'helper/usage.js', 'helper/mail/gmail.js', 'tools/cheat-sheet/index.html', 'workspace/match/index.html',
  'workspace/index.html', 'workspace/tv/index.html', 'assets/js/tv.js', 'assets/js/who-sees.js']) {
  check(f + ' exists (a renamed page must not slip out of this list)', fs.existsSync(path.join(ROOT, f)), true);
  check(f + ' never names them', readers.includes(f), false);
}
// every file on the allowed list must exist, or the list is out of date
for (const f of ALLOWED) check(f + ' (allowed) exists', fs.existsSync(path.join(ROOT, f)), true);
check('every allowed file really names them (the list is exactly the readers)', ALLOWED.filter(f => !readers.includes(f)), []);
check('the allowed list holds no file twice', ALLOWED.length, new Set(ALLOWED).size);

if (failures.length) {
  console.log(pass + ' passed, ' + failures.length + ' failed\n');
  failures.forEach(f => console.log('  FAIL ' + f));
  process.exit(1);
}
console.log(pass + ' passed');
