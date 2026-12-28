/* seek.js: what someone types finds the home, however they write the address. Run: node scripts/test-seek.js */
'use strict';
globalThis.GVC_ADDR = require('../assets/js/address-aliases.js');
const K = require('../assets/js/seek.js');
let n = 0, bad = 0;
const check = (name, got, want) => { n++; if (JSON.stringify(got) !== JSON.stringify(want)) { bad++; console.log('  FAIL ' + name + '\n      expected ' + JSON.stringify(want) + '\n      got      ' + JSON.stringify(got)); } };
const hits = (text, typed) => typed.filter(t => !K.match(t, text));
check('a New York apartment, every way it is typed', hits('555 W59 - PHC Lincoln Square', ['555', '555 w59', '555 West 59th', '555 west 59th street', '555 W 59th St', '555 w59 phc', '555 west 59 ph c', 'phc', 'lincoln', '555 we', '555 west 59t', '555 west 59 apt phc', '555 west 59th street unit phc']), []);
check('a New Jersey house', hits("12 O'Brien Ave, Brielle", ['obrien', "o'brien", 'o\u2019brien', '12 obrien avenue', 'brielle', 'brielle 12']), []);
check('a numbered avenue', hits('99 Fifth Ave - 4A', ['99 5th ave', '99 fifth avenue 4a', '99 5 ave', '99 Fifth Ave Apt 4A', '99 5th ave #4a']), []);
check('nothing typed matches everything', K.match('', 'anything'), true);
check('another street of the same name is not it', [K.match('Park Place', '88 Park Ave - 4A'), K.match('12 ocean ave', '12 Ocean Rd, Brielle'), K.match('12 ocean rd', '12 Ocean Rd, Brielle')], [false, false, true]);
check('nothing vanishes while the end of an address is typed', hits('555 W59 - PHC', ['555 west 59th s', '555 west 59th str', '555 west 59th stree', '555 west 59th street ap']).concat(hits('88 Park Ave - 4A', ['88 park av', '88 park aven', '88 park avenue ap']), hits('50 West End Ave', ['50 w e', '50 west e', '50 west end'])), []);
check('a short word starts a word', [K.match('619 bradley st', '619 Bradley Ave - 1st'), K.match('12 ocean st', '12 Ocean Ave West Long Branch'), K.match('12 ocean ave', '12 Ocean Rd Dave Smith'), K.match('200 e boca raton rd c', '200 E Boca Raton Rd - B'), K.match('200 e boca raton rd b', '200 E Boca Raton Rd - B')], [false, false, false, false, true]);
check('another number or street is not it', ['55 w59', '55 west 59', '555 east 59', '555 west 60', 'phd', '556'].filter(t => K.match(t, '555 W59 - PHC')), []);
check('without the street names, the words as typed still match', (() => { const a = globalThis.GVC_ADDR; delete globalThis.GVC_ADDR; const r = [K.match('w59 555', '555 W59 - PHC'), K.match('west 59th', '555 W59 - PHC')]; globalThis.GVC_ADDR = a; return r; })(), [true, false]);
console.log((n - bad) + ' passed, ' + bad + ' failed'); process.exit(bad ? 1 : 0);
