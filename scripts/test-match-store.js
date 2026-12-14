/* ============================================================
   Tests for helper/match-store.js devRows: the developments M29 (Listed twice) looks at
   (new developments, 2026-12). A fake database; never touches the real one.

   Plain Node:  node scripts/test-match-store.js
   ============================================================ */
'use strict';

const { devRows } = require('../helper/match-store.js');

let pass = 0;
const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}

(async () => {
  const asked = [];
  const ROWS = [{ id: 'a', status: 'active' }, { id: 'b', status: 'dormant' }, { id: 'c', status: 'finished' }, { id: 'd' }];
  const db = { select: async (t, m, cols) => { asked.push([t, cols]); return ROWS; } };
  const got = await devRows(db);
  check('devRows: reads status with the columns M29 needs', asked, [['dev_projects', 'id,slug,label,status,archived_at,house_listing_id']]);
  check('devRows: live developments only (a row before 0036 has no status and counts as active)', got.map(r => r.id), ['a', 'd']);
  check('devRows: a failed read leaves M29 out, never the run', await devRows({ select: async () => { throw new Error('down'); } }), []);
  console.log(pass + ' passed' + (failures.length ? ', ' + failures.length + ' failed' : ''));
  failures.forEach(f => console.log('\n  FAIL ' + f));
  process.exit(failures.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
