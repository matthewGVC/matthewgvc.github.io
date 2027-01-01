/* ============================================================
   DATES, MONTH FIRST (2027-01-01): a date a person reads is "Dec 12", never "12 Dec", and one function writes them all
   (GVC_WORDS.date in assets/js/words.js). The second half reads the code and fails when a file starts writing its own.
     node scripts/test-date-words.js        (no browser)
   ============================================================ */
'use strict';
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..'), { date, MONTHS } = require('../assets/js/words.js'), W = require('../assets/js/workspace-data.js');
let pass = 0, fail = 0;
const check = (name, got, want) => {
  if (JSON.stringify(got) === JSON.stringify(want)) { pass++; return; }
  fail++; console.log('FAIL ' + name + '\n  expected ' + JSON.stringify(want) + '\n  got      ' + JSON.stringify(got));
};

check('a day', [date('2026-12-12'), date('2026-12-02'), date('2026-12-12T23:30:00Z')], ['Dec 12', 'Dec 2', 'Dec 12']);
check('with its year, its weekday, in full', [date('2026-12-12', { year: true }), date('2026-12-12', { weekday: true }), date('2026-12-12', { weekday: true, year: true }), date('2026-12-12', { weekday: 'long', long: true }), date('2026-05-03', { long: true, year: true })],
  ['Dec 12, 2026', 'Sat, Dec 12', 'Sat, Dec 12, 2026', 'Saturday, December 12', 'May 3, 2026']);
check('a moment is its day on this clock', [date(new Date(2026, 11, 31, 23, 59)), date(new Date(2027, 0, 1, 0, 1), { year: true })], ['Dec 31', 'Jan 1, 2027']);
check('no day, no words', [date(''), date(null), date(undefined), date('soon'), date('2026-13-01'), date('2026-12-00'), date(new Date(NaN))], ['', '', '', '', '', '', '']);
check('twelve months', MONTHS.length, 12);
check('the pages\' own helpers say it that way', [W.fmtDayYear('2019-03-14'), W.fmtDay('2019-03-14'), W.fmtWeekday('2026-12-17')], ['Mar 14, 2019', 'Mar 14, 2019', 'Thu, Dec 17']);

check('a card\'s line says another year\'s year after a comma, never this one\'s', [W.aheadWords('Contract closing', '2027-01-14', '2026-12-20', true), W.aheadWords('Contract closing', '2026-12-24', '2026-12-20', true)], ['Closes Thu, Jan 14, 2027', 'Closes Thu, Dec 24']);

/* nothing else writes a date itself */
const LATER = {   // the two the listings work has open: take each out once it uses GVC_WORDS.date
  'assets/js/asana-fix.js': 1, 'assets/js/job-page/ask-card.js': 1,
  // the Sunday emails, switched off: put right before they're switched on; import.js stores its words in the record's title
  'helper/weekly-report.js': 1, 'helper/weekly/person.js': 1, 'helper/deals/import.js': 1
};
const OWN = [
  [/getU?T?C?Date\(\)\s*\+\s*' '/, 'the day, then a space'],
  [/\+\s*' '\s*\+\s*(?:\w+\.)*MON(?:THS?)?(?:_\w+)?\[/, 'the day before the month'],
  [/\[\s*'Jan(?:uary)?',\s*'Feb/, 'its own list of months'],
  [/toLocaleDateString\(\s*\)|toLocaleDateString\(\s*(?:\[\]|undefined)/, 'a date in whatever order the computer likes'],
  [/(?:fmtDay|fmtWeekday|\bt)\b[^;]*' ' \+ (?:y\b|\w+\.slice\(0, 4\))/, 'a year put after the date with no comma'],
  [/'en-GB'(?![^\n]*hour12: false)/, 'British dates']
];
const found = [];
['assets', 'workspace', 'tools', 'helper'].forEach(function walk(d) {
  fs.readdirSync(path.join(ROOT, d), { withFileTypes: true }).forEach(e => {
    const p = d + '/' + e.name;
    if (e.isDirectory()) { if (!/^(node_modules|vendor)$/.test(e.name)) walk(p); return; }
    if (!/\.(js|html)$/.test(e.name) || /\.min\.js$/.test(e.name) || p === 'assets/js/words.js') return;
    fs.readFileSync(path.join(ROOT, p), 'utf8').split('\n').forEach((l, i) => OWN.forEach(o => { if (o[0].test(l)) found.push([p, i + 1, o[1]]); }));
  });
});
check('no file writes a date its own way (use GVC_WORDS.date)', found.filter(x => !LATER[x[0]]), []);

console.log(pass + ' passed' + (fail ? ', ' + fail + ' failed' : ''));
process.exit(fail ? 1 : 0);
