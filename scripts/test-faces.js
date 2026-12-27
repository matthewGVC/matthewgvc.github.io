/* ============================================================
   The small headshots the screens show (assets/agents/small, made by scripts/make-faces.py): one for each person on the
   roster, small, and made from the headshot there now. The printed pieces keep the full ones.
   Plain Node:  node scripts/test-faces.js
   ============================================================ */
'use strict';
const fs = require('fs'), path = require('path'), crypto = require('crypto'), vm = require('vm');
const ROOT = path.join(__dirname, '..'), DIR = path.join(ROOT, 'assets/agents');
let failures = 0, count = 0;
function check(name, got, want) {
  count++;
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g !== w) { failures++; console.error('FAIL  ' + name + '\n  got   ' + g + '\n  want  ' + w); }
}
const ctx = { URL, document: { currentScript: { src: 'https://x/assets/js/roster.js' } } };
ctx.window = ctx;
vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'assets/js/roster.js'), 'utf8'), ctx);
const people = ctx.GVC_ROSTER, made = JSON.parse(fs.readFileSync(path.join(DIR, 'small/made-from.json'), 'utf8'));

check('the roster is read', people.length > 10, true);
check('each person has the full headshot and the small one', people.filter(a => a.photo !== 'https://x/assets/agents/' + a.id + '.png' || a.face !== 'https://x/assets/agents/small/' + a.id + '.webp').map(a => a.id), []);
check('every small one is there, and under 20 KB (missing: run python scripts/make-faces.py)',
  people.filter(a => { const f = path.join(DIR, 'small', a.id + '.webp'); return !fs.existsSync(f) || fs.statSync(f).size > 20480; }).map(a => a.id), []);
check('each was made from the headshot there now (old: run python scripts/make-faces.py)',
  people.filter(a => made[a.id] !== crypto.createHash('sha256').update(fs.readFileSync(path.join(DIR, a.id + '.png'))).digest('hex').slice(0, 16)).map(a => a.id), []);

console.log(failures ? failures + ' of ' + count + ' failed' : count + ' passed');
process.exit(failures ? 1 : 0);
