/* ============================================================
   Tests for helper/name-flow.js: an Asana task's name becomes its deal's
   label, and a rename that moves the deal (a new unit, a new street) moves
   its address with it, while a respelling moves nothing (decisions 12, 13, 15).
   Made-up addresses, or the ones the plan names.

   Plain Node:  node scripts/test-name-flow.js
   ============================================================ */
'use strict';

const { nameFlow } = require('../helper/name-flow.js');

let pass = 0;
const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}

let row = { label: '200 E 57, Residence 17A', core: { address: '200 E 57th', unit: '17A' } };
let r = nameFlow(row, '200 E57 - 17A');
check('a respelling changes the label only', [r.label, r.core, r.changes, r.moved], ['200 E57 - 17A', row.core, [], false]);
check('a respelling: the row itself is untouched', row.core, { address: '200 E 57th', unit: '17A' });

r = nameFlow({ core: { address: '435 East 57th Street', unit: '12B' } }, '435 E57 - 12B');
check('the long form stays for print', [r.core.address, r.moved], ['435 East 57th Street', false]);

r = nameFlow({ core: { address: '52 East 4th Street 10th Floor', unit: '10FL' } }, '52 E4 - 10FL');
check('a floor in the address is not a new street', [r.moved, r.changes, r.core.address], [false, [], '52 East 4th Street 10th Floor']);

r = nameFlow({ core: { address: '400 E59', unit: '4H' } }, '400 E59 - 3H');
check('a new unit follows Asana', [r.core.unit, r.core.facts && r.core.facts.unit.source, r.changes, r.moved],
  ['3H', 'Asana', [{ field: 'unit', old: '4H', new: '3H', note: 'Renamed in Asana' }], true]);

r = nameFlow({ core: { address: '225 East 79th Street', unit: 'Penthouse',
  facts: { unit: { value: 'Penthouse', source: 'Matt', bySource: { Matt: 'Penthouse', legacy: 'PHA' } } } } }, '225 E79 - PHA');
check('Asana\'s unit replaces the team\'s', [r.core.unit, r.core.facts.unit.source, 'Matt' in r.core.facts.unit.bySource, r.changes, r.moved],
  ['PHA', 'Asana', false, [{ field: 'unit', old: 'Penthouse', new: 'PHA', note: 'Renamed in Asana' }], true]);

r = nameFlow({ core: { address: '69 West 9th Street, Residence 12E', unit: null } }, '69 W10 - 12E');
check('a unit inside the address survives a new street', [r.core.unit, r.core.address, r.moved], ['12E', '69 W10', true]);
check('a unit inside the address survives a new street: one change, the address', r.changes,
  [{ field: 'address', old: '69 West 9th Street, Residence 12E', new: '69 W10', note: 'Renamed in Asana' }]);

r = nameFlow({ core: { address: '1006 Pheasant Ln', unit: '204' } }, '1006 Pheasant Ln, Wall');
check('no unit in the name clears nothing', [r.core.unit, r.moved, r.changes], ['204', false, []]);

check('name-flow never handles one of the seven read-only facts', ['unit', 'address'].some(n => require('../assets/js/job-facts.js').READONLY.indexOf(n) !== -1), false);

row = { core: { address: '315 Foreman Ave', unit: 'House 1' } };
r = nameFlow(row, '315 Foreman Ave (House 1)');
check('a house keeps its house', [r.core, r.changes, r.moved, r.label], [row.core, [], false, '315 Foreman Ave (House 1)']);

/* "Fix the address": what the person typed is taken, and only the part they changed */
const AF = require('../assets/js/address-fix.js');
const by = (from, address, unit) => ({ id: 'w', value: AF.valueOf({ kind: 'sale', asana: { name: from } }, address, unit) });
const ask = (core, from, address, unit) => { const w = by(from, address, unit); return nameFlow({ core }, w.value.to, w); };
r = ask({ address: '7 Made Up', unit: '2' }, '7 Made Up - 2', '7 Made Up Rd', '2');
check('a street type added', [r.label, r.core.address, r.core.unit, r.changes, r.moved], ['7 Made Up Rd - 2', '7 Made Up Rd', '2', [{ field: 'address', old: '7 Made Up', new: '7 Made Up Rd', note: 'Renamed in Asana' }], true]);
check('the same by hand changes the label only', (x => [x.label, x.core.address, x.moved])(nameFlow({ core: { address: '7 Made Up', unit: '2' } }, '7 Made Up Rd - 2')), ['7 Made Up Rd - 2', '7 Made Up', false]);
r = ask({ address: '435 East 57th Street', unit: '12B' }, '435 E57 - 12B', '435 E57', '12C');
check('only the unit: the long street stays', [r.core.address, r.core.unit, r.changes.map(c => c.field)], ['435 East 57th Street', '12C', ['unit']]);
r = ask({ address: '7 Made Up Rd', unit: '2', facts: { unit: { value: '2', source: 'Asana', bySource: { Asana: '2', Matt: '3' } }, beds: { value: 1, source: 'Matt', bySource: { Matt: 1 } } } }, '7 Made Up Rd - 2', '7 Made Up Rd', '');
check('a unit taken away, its record too', [r.core, r.changes, r.moved], [{ address: '7 Made Up Rd', facts: { beds: { value: 1, source: 'Matt', bySource: { Matt: 1 } } } }, [{ field: 'unit', old: '2', new: null, note: 'Renamed in Asana' }], true]);
r = ask({ address: '69 West 9th Street, Residence 12E', unit: null }, '69 W9 - 12E', '69 W9', '');
check('a unit taken out of the address line', [r.core, r.changes], [{ address: '69 West 9th Street' }, [{ field: 'unit', old: '12E', new: null, note: 'Renamed in Asana' }]]);
r = ask({ address: '69 West 9th Street, Residence 12E', unit: null }, '69 W9 - 12E', '69 W10', '');
check('both at once', [r.core.address, 'unit' in r.core, r.changes.map(c => [c.field, c.new])], ['69 W10', false, [['unit', null], ['address', '69 W10']]]);
r = ask({ address: '7 Made Up Rd' }, '7 Made Up Rd', '7 Made Up Rd', '2b');
check('a unit added', [r.core.unit, r.moved], ['2b', true]);
r = ask({ address: '7 Made Up Rd', unit: '2b' }, '7 Made Up Rd - 2b', '7 Made Up Rd', '2B');
check('its letters put right', r.core.unit, '2B');
for (const line of ['7 Made Up Rd, Residence 12E', '7 Made Up Rd #12E', '7 Made Up Rd Apt 12E', '7 Made Up Rd, Apt. 12E']) for (const unit of ['12E', null]) {
  r = ask({ address: line, unit }, '7 Made Up Rd - 12E', '7 Made Up Rd', '');
  check('taken away, and out of "' + line + '" (' + unit + ')', [r.core, r.changes.map(c => c.field), r.moved], [{ address: '7 Made Up Rd' }, ['unit'], true]);
  r = ask({ address: line, unit }, '7 Made Up Rd - 12E', '7 Made Up Rd', '12F');
  check('changed, and the old one out of "' + line + '" (' + unit + ')', [r.core.address, r.core.unit], ['7 Made Up Rd', '12F']);
}
for (const line of ['7 Made Up Rd #2, Oakton, NJ 08723', '7 Made Up Rd, Residence 2, Oakton, NJ 08723']) for (const unit of ['2', null]) {
  r = ask({ address: line, unit }, '7 Made Up Rd - 2', '7 Made Up Rd', '');
  check('only the unit leaves "' + line + '" (' + unit + ')', [r.core.address, r.core.unit], ['7 Made Up Rd, Oakton, NJ 08723', undefined]);
  r = ask({ address: line, unit }, '7 Made Up Rd - 2', '7 Made Up Rd', '3');
  check('and when it changes (' + line + ', ' + unit + ')', [r.core.address, r.core.unit], ['7 Made Up Rd, Oakton, NJ 08723', '3']);
}
for (const to of ['', '3']) {
  r = ask({ address: '7 Made Up Rd #2', unit: '2', facts: { address: { value: '7 Made Up Rd #2', source: 'Elliman', at: '2026-12-01' } } }, '7 Made Up Rd - 2', '7 Made Up Rd', to);
  check('the address\'s own record, which held the unit, goes too (' + to + ')', [r.core.address, 'address' in r.core.facts], ['7 Made Up Rd', false]);
}
r = ask({ address: '7 Made Up Rd, PHA', unit: null }, '7 Made Up Rd - PHA', '7 Made Up Rd', '');
check('a penthouse taken out of the address line', [r.core, r.changes.length], [{ address: '7 Made Up Rd' }, 1]);
r = nameFlow({ core: { address: '7 Made Up', unit: '2' } }, '7 Made Up Road - 2', by('7 Made Up - 2', '7 Made Up Rd', '2'));
check('renamed by hand since: the ask says nothing', [r.core.address, r.moved], ['7 Made Up', false]);

r = nameFlow({ label: 'Kept', core: { address: '9 Elm St' } }, '');
check('an empty name keeps the label', [r.label, r.moved], ['Kept', false]);

r = nameFlow({ label: 'x', core: { address: '404 PAS', unit: '6A' } }, '404 PAS - 6A (Rental)');
check('a rental\'s label has no (Rental)', r.label, '404 PAS - 6A');

if (failures.length) {
  console.log(pass + ' passed, ' + failures.length + ' failed\n');
  failures.forEach(f => console.log('  FAIL ' + f));
  process.exit(1);
}
console.log(pass + ' passed');
