/* node scripts/test-piece-hooks.js: every hook a tool's job-mode.js calls on its page (window.__piece) is one the page offers.
   A missing one shows only when somebody makes that change on a real job, so no page load finds it. */
'use strict';
const fs = require('fs'), path = require('path');
const TOOLS = path.join(__dirname, '..', 'tools');

let pass = 0; const failures = [];
function check(name, got, want) {
  if (JSON.stringify(got) === JSON.stringify(want)) { pass++; return; }
  failures.push(name + '\n      expected ' + JSON.stringify(want) + '\n      got      ' + JSON.stringify(got));
}

/* the names in `window.__piece = { … }`: a getter, a method, name: value, or a name on its own, at the top level only */
function offered(src) {
  const at = src.indexOf('window.__piece = {');
  if (at === -1) return [];
  const end = src.indexOf('\n};', at), body = src.slice(src.indexOf('{', at) + 1, end).replace(/\/\*[\s\S]*?\*\//g, '');
  const top = body.split('\n').filter(l => /^ {2}\S/.test(l)).join('\n');
  return top.replace(/\bget (\w+)\(\)[^\n]*/g, '$1,').match(/(^|[,\n])\s*(\w+)(?=\s*(,|:|\(|$|\n))/g).map(x => x.replace(/[^\w]/g, ''));
}

const seen = [];
for (const tool of fs.readdirSync(TOOLS)) {
  const job = path.join(TOOLS, tool, 'job-mode.js');
  if (!fs.existsSync(job)) continue;
  const src = fs.readFileSync(job, 'utf8').replace(/\r\n/g, '\n');
  const name = (src.match(/\b(\w+) = window\.__piece\b/) || [])[1];
  if (!name) continue;
  const page = ['piece.js', 'index.html'].map(f => path.join(TOOLS, tool, f)).filter(f => fs.existsSync(f)).map(f => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n')).find(s => s.includes('window.__piece = {')) || '';
  const has = offered(page), calls = [...new Set([...src.matchAll(new RegExp('\\b' + name + '\\.(\\w+)', 'g'))].map(m => m[1]))];
  seen.push(tool);
  check(tool + ': calls something (the search is not empty)', calls.length > 2, true);
  check(tool + ': every hook it calls is on the page', calls.filter(c => !has.includes(c)), []);
}
check('the tools a job opens', seen, ['brochure', 'postcard', 'seller-package', 'signage']);

console.log(pass + ' passed' + (failures.length ? ', ' + failures.length + ' failed\n  FAIL ' + failures.join('\n  FAIL ') : ''));
process.exit(failures.length ? 1 : 0);
