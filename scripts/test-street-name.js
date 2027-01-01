/* ============================================================
   Tests for assets/js/street-name.js: a New York street written out for a printed piece, and a street
   found however it is typed. Made-up addresses only.

     node scripts/test-street-name.js
   ============================================================ */
'use strict';
const S = require('../assets/js/street-name.js');

let pass = 0;
const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}

/* ---------- written out in New York ---------- */
[
  ['999 E57', '999 East 57th Street'], ['999 E 57', '999 East 57th Street'], ['999 E 57th', '999 East 57th Street'], ['999 e57', '999 East 57th Street'],
  ['13 W13', '13 West 13th Street'], ['999 E43rd Street', '999 East 43rd Street'], ['999 W99th Street', '999 West 99th Street'],
  ['999 E61', '999 East 61st Street'], ['999 W22', '999 West 22nd Street'], ['999 E53', '999 East 53rd Street'], ['999 E111', '999 East 111th Street'],
  ['999 East 57 St', '999 East 57th Street'], ['999 East 89th St.', '999 East 89th Street'],
  ['999 WEA', '999 West End Avenue'], ['999 CPS', '999 Central Park South'], ['999 RSD', '999 Riverside Drive'],
  ['9999 Park Ave', '9999 Park Avenue'], ['999 Park Ave South', '999 Park Avenue South'], ['999 Park Ave. S', '999 Park Avenue South'], ['999 W Broadway', '999 West Broadway'],
  ['9999 Fifth', '9999 Fifth Avenue'], ['9999 5th', '9999 5th Avenue'], ['9999 Fifth Ave', '9999 Fifth Avenue'],
  ['9 Example St', '9 Example Street'], ['9 St Example Pl', '9 St Example Place'], ['9 Avenue S', '9 Avenue S'],
  ['999 E57, Apt. 4E', '999 East 57th Street, Apt. 4E'], ['999 E57 - PHC', '999 East 57th Street - PHC'],
].forEach(([a, w]) => check('out: ' + a, S.out(a, 'NYC'), w));

/* ---------- what is already written out, or isn't a street, stays ---------- */
['999 East 57th Street', '9999 Fifth Avenue', '9999 Fifth Avenue, Apt. 2E', '6-16 West 99th Street', '999 East 4th Street 10th Floor', '999 Broadway', '9999 Pheasant Lane #204', 'EXAMPLE ESTATE', '999 West Broadway', '']
  .forEach(a => check('stays: ' + a, S.out(a, 'NYC'), a));
['12 Saint Nicholas Avenue', '1 Saint Marks Place'].forEach(a => check('Saint stays Saint: ' + a, S.out(a, 'NYC'), a));
check('nothing given', [S.out(null, 'NYC'), S.out(undefined)], ['', '']);
check('New Jersey and Florida are never changed', [S.out('9 Example Ave', 'NJ'), S.out('999 E Example Rd', 'FL')], ['9 Example Ave', '999 E Example Rd']);
check('isNY: the state says so, else a borough', [{ state: 'NY' }, { state: 'NJ', borough: 'x' }, { borough: 'Manhattan' }, {}, { zip: '07000' }].map(S.isNY), [true, false, true, false, false]);

check('a name with a mark in it stays as typed, and Dr before a name is not Drive', ['99 St. Mark\'s Place', '99 St Luke\'s Pl', '9 N.Y. Plaza', '9 Dr. Example Blvd'].map(a => S.out(a, 'NYC')), ['99 St. Mark\'s Place', '99 St Luke\'s Place', '9 N.Y. Plaza', '9 Dr. Example Boulevard']);

/* ---------- found however it is typed ---------- */
const L = '999 E57, 4A, New York, NY';
['East', 'east 5', 'East 57', 'E57', 'e 57', '999 East 57th Street', '57th', '57th st', '4a', 'new york', ''].forEach(q => check('finds: ' + q, S.finds(L, q), true));
['West 57', 'East 75', 'Park', 'fifth'].forEach(q => check('does not find: ' + q, S.finds(L, q), false));
check('a street written out is found by its short form', [S.finds('999 East 57th Street, 4A', 'E57'), S.finds('9999 Fifth Avenue', '5th ave'), S.finds('999 West End Avenue', 'WEA'), S.finds('9 Example Avenue, Testville, NJ', 'example ave')], [true, true, true, true]);
check('a short name is found written out', [S.finds('999 WEA', 'West End'), S.finds('999 PAS', 'park avenue s')], [true, true]);

console.log('\n  ' + pass + ' passed' + (failures.length ? ', ' + failures.length + ' failed' : ''));
if (failures.length) { console.log('\n  ' + failures.join('\n\n  ') + '\n'); process.exit(1); }
console.log();
