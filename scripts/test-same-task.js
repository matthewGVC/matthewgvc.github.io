/* node scripts/test-same-task.js: helper/asana/same-task.js, the check that keeps the half-hour Asana read from writing a line
   again when nothing changed. A difference it misses would never reach the database, so every column is tried. */
'use strict';
const { sameTask } = require('../helper/asana/same-task.js');
let pass = 0; const failures = [];
function check(name, got, want) { if (got === want) pass++; else failures.push(name + ': expected ' + want + ', got ' + got); }

const ROW = { gid: '1', project_gid: 'p', kind: 'listing', section: 'Active', name: '1 Test St - 1A', fields: { tags: ['a', 'b'], price: 1, nested: { on: true, by: 'x' } },
  history: [{ at: '2026-10-01', to: 'Active' }], due_on: '2026-10-02', completed_at: '2026-10-01T15:00:00.000Z', modified_at: '2026-10-03T15:00:00.120Z',
  last_seen: '2026-10-04T00:00:00.000Z', batch_day: false, property_id: 'h', pitch_id: null, dev_project_id: null, ignored: false };
const stored = o => Object.assign({}, ROW, { completed_at: '2026-10-01T15:00:00+00:00', modified_at: '2026-10-03T15:00:00.12+00:00',
  fields: { nested: { by: 'x', on: true }, price: 1, tags: ['a', 'b'] } }, o);

check('the same line as the database gives it back', sameTask(stored(), ROW), true);
check('only the time of the read differs', sameTask(stored({ last_seen: '2020-01-01T00:00:00+00:00' }), ROW), true);
check('no stored line', sameTask(undefined, ROW), false);
for (const [k, v] of [['project_gid', 'q'], ['kind', 'dev'], ['section', null], ['name', '1 Test St - 1B'], ['due_on', null], ['completed_at', null], ['completed_at', '2026-10-01T15:00:01+00:00'],
  ['modified_at', '2026-10-03T15:00:00.121+00:00'], ['batch_day', true], ['property_id', null], ['pitch_id', 'x'], ['dev_project_id', 'x'], ['ignored', true],
  ['history', []], ['history', [{ at: '2026-10-01', to: 'Sold' }]], ['fields', { tags: ['a', 'c'], price: 1, nested: { on: true, by: 'x' } }], ['fields', { tags: ['b', 'a'], price: 1, nested: { on: true, by: 'x' } }],
  ['fields', { tags: ['a', 'b'], price: '1', nested: { on: true, by: 'x' } }], ['fields', { tags: ['a', 'b'], price: 1, nested: { on: false, by: 'x' } }], ['fields', { tags: ['a', 'b'], price: 1 }]])
  check(k + ' stored as ' + JSON.stringify(v), sameTask(stored({ [k]: v }), ROW), false);
for (const k of Object.keys(ROW)) if (k !== 'last_seen') { const s = stored(); delete s[k]; check(k + ' was not read', sameTask(s, ROW), false); }

if (failures.length) { console.log(pass + ' passed, ' + failures.length + ' failed'); failures.forEach(f => console.log('  FAIL ' + f)); process.exit(1); }
console.log(pass + ' passed');
