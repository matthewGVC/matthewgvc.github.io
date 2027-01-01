/* node scripts/test-year-first.js: which days a development's form asks "Is the year right?" about (yearFirst in assets/js/dev-start.js), around New Year and mid-year. */
'use strict';
global.GVC_ASANA_FIX = require('../assets/js/asana-fix.js');
const F = require('../assets/js/dev-start.js');
let pass = 0; const failures = [];
const check = (n, got, want) => { if (JSON.stringify(got) === JSON.stringify(want)) pass++; else failures.push(n + '\n      expected ' + JSON.stringify(want) + '\n      got      ' + JSON.stringify(got)); };
const asks = (d, today, kind) => !!F.yearFirst({}, kind || 'devStep', [['Due', d]], today, 'Save');
check('New Year\'s Day: last year\'s year on a day still to come is asked about', ['2026-01-20', '2026-06-01', '2026-08-01', '2026-09-15', '2026-10-30'].map(d => asks(d, '2027-01-01')), [true, true, true, true, true]);
check('...for the day construction starts too', asks('2026-08-01', '2027-01-01', 'devStart'), true);
check('...and a day just gone by isn\'t', ['2026-12-31', '2026-12-15', '2026-11-03'].map(d => asks(d, '2027-01-01')), [false, false, false]);
check('days to come aren\'t, up to a year and a half', ['2027-01-02', '2027-12-31', '2028-06-01'].map(d => asks(d, '2027-01-01')), [false, false, false]);
check('mid-year: this year\'s own past days aren\'t, last year\'s are', ['2027-04-01', '2027-01-15', '2026-12-20'].map(d => asks(d, '2027-06-15')), [false, false, true]);
check('a cleared day is no question', asks(null, '2027-01-01'), false);
if (failures.length) { console.log(failures.length + ' FAILED:\n  - ' + failures.join('\n  - ')); process.exit(1); }
console.log('All ' + pass + ' checks passed.');
