/* ============================================================
   The team's plain words (assets/js/words.js, overhaul step 2).
     node scripts/test-words.js
   ============================================================ */
const W = require('../assets/js/words.js');
const MK = require('../assets/js/markets.js');
let pass = 0, fail = 0;
function check(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  ok ? pass++ : fail++;
  if (!ok) console.log('  FAIL ' + name + '\n      expected ' + JSON.stringify(want) + '\n      got      ' + JSON.stringify(got));
}
check('DE says', W.plain('Asana says $2.1M; DE says $2.25M.'), 'Asana says $2.1M; Elliman says $2.25M.');
check('DE id and status', W.plain('DE STATUS · DE id 31794304'), 'ELLIMAN STATUS · Elliman listing ID 31794304');
check('a word with DE inside is left alone', W.plain('DEPOSIT, IDEA'), 'DEPOSIT, IDEA');
check('the helper', W.plain('Sync now works only on the PC that runs the helper.'), 'Sync now works only on Matt\'s computer.');
check('a and an', W.plain('Not matched to a DE listing. A DE row.'), 'Not matched to an Elliman listing. An Elliman row.');
check('the emoji', W.plain('from the 🚧 Asana project'), 'from the Asana project');
check('plain twice is the same', W.plain(W.plain('DE says')), 'Elliman says');
check('a check by name', [W.check('M3'), W.check('M28'), W.check('roster')], ['Price', 'Closed, task open', 'roster']);
check('M33 and M34 have short names', [W.check('M33'), W.check('M34')], ['Closing date ahead', 'Contract closing passed']);
check('M30 has a short name', W.check('M30'), 'Name rule');
check('M31 and M32 have short names', [W.check('M31'), W.check('M32')], ['Property Type', 'Folder name']);
check('every check has a name', Array.from({ length: 32 }, (_, i) => 'M' + (i + 1)).filter(c => !W.CHECK[c]), []);
check('M25 is retired but keeps its name for stored lines', W.check('M25'), 'Not on Elliman');
check('a refusal for the person\'s role has one plain sentence', [W.REFUSED, W.refused({ message: 'not allowed' }), W.refused(new Error('Only the owner, admins and ops managers can change a listing\'s details.')),
  W.refused({ message: 'new row violates row-level security policy', status: 403 }), W.refused({ message: 'conflict' }), W.refused(null)],
  ['Only the owner, admins and ops managers can change this.', true, true, true, false, false]);
check('refused(): a text that merely contains 403 is not a refusal; a 403 status, code 42501 and "permission denied" are',
  [W.refused({ message: 'Listing 4031 not found' }), W.refused('error 403 in the feed'), W.refused({ message: 'Listing 4031 not found', status: 500 }), W.refused({ message: 'x', status: 403 }), W.refused({ message: 'x', code: '42501' }), W.refused(new Error('permission denied for table properties'))],
  [false, false, false, true, true, true]);
check('the plain refusal never says DE or helper', W.BANNED.some(b => b.test(W.REFUSED)), false);
check('Elliman words the job page writes need no swap', ['Change it in Elliman first', 'Typed here until Elliman or Asana has it', 'Building: Pets set to No'].map(t => W.plain(t) === t), [true, true, true]);
check('the fact badge DE reads as Elliman', W.plain('DE says $2,250,000'), 'Elliman says $2,250,000');
check('markets', [MK.CODES, MK.byState('ny').code, MK.signage('NYC'), MK.signage('NJ'), MK.houses('FL'), MK.deck('FL'), MK.name('NJ'), MK.get('XX')],
  [['NYC', 'NJ', 'FL'], 'NYC', false, true, true, 'nj', 'New Jersey', null]);
check('StreetEasy links: New York City only', [MK.hasStreetEasy('NYC'), MK.hasStreetEasy('NJ'), MK.hasStreetEasy('FL'), MK.hasStreetEasy('XX'), MK.hasStreetEasy()], [true, false, false, false, false]);
console.log('\n' + pass + ' passed' + (fail ? ', ' + fail + ' failed' : ''));
process.exit(fail ? 1 : 0);
