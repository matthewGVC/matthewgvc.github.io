/* ============================================================
   GVC_FOLDER_REQUEST.homeTyped and readings: one home, however it is typed on Add a property. A unit left in the
   address read as a home we don't have, so a second listing, Asana task and folder were made (2026-12-27).

     node scripts/test-home-typed.js
   ============================================================ */
'use strict';
const FR = require('../assets/js/folder-request.js'), ADDR = require('../assets/js/address-aliases.js');
let pass = 0;
const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}
const T = (address, unit, town) => { const h = FR.homeTyped({ address, unit, town }); return [h.address, h.unit, h.town]; };
const maybe = a => { const m = FR.homeTyped({ address: a }).maybe; return m ? [m.address, m.unit] : null; };

for (const a of ['1 Test St #12B', '1 Test St, #12B', '1 Test St - 12B', '1 Test St Apt 12B', '1 Test St, Apt. 12B', '1 Test St, Unit 12B', '1 Test St, Residence 12B', ' 1  Test St   #12B '])
  check('"' + a + '": the unit comes out of the address', T(a), ['1 Test St', '12B', '']);
check('a floor and a penthouse, as they are written', [T('1 Test St, 10th Floor'), T('1 Test St 10th Floor'), T('1 Test St, PHC'), T('1 Test St, Penthouse B')], [['1 Test St', '10th Floor', ''], ['1 Test St', '10th Floor', ''], ['1 Test St', 'PHC', ''], ['1 Test St', 'Penthouse B', '']]);
check('the town after it goes to the town, and one typed that differs is asked about', [T('12 Elm St, Unit 4, Brick'), FR.homeTyped({ address: '12 Elm St, Unit 4, Brick', town: 'Wall' }).townClash], [['12 Elm St', '4', 'Brick'], 'Brick']);
check('more ways a unit is written, with no comma before it', ['1 Test St Ste 200', '1 Test St Suite 200', '1 Test St PH 2', '1 Test St Penthouse A', '1 Test St Penthouse', '1 Test St 2nd Floor, Brick'].map(a => T(a)),
  [['1 Test St', '200', ''], ['1 Test St', '200', ''], ['1 Test St', 'PH 2', ''], ['1 Test St', 'Penthouse A', ''], ['1 Test St', 'Penthouse', ''], ['1 Test St', '2nd Floor', 'Brick']]);
check('a numbered road is not a unit', ['15300 State Road 7', '1 State Rd 7', '500 County Road 520', '12 County Rd 516', '9 Ste Marie Rd', '10 Penthouse Ln'].map(a => T(a)[0] + '|' + T(a)[1] + '|' + maybe(a)),
  ['15300 State Road 7', '1 State Rd 7', '500 County Road 520', '12 County Rd 516', '9 Ste Marie Rd', '10 Penthouse Ln'].map(a => a + '||null'));
check('a street called Penthouse or Ph is a street', ['1 Old Penthouse Rd', '22 Ocean Ph Ct'].map(a => T(a)[0]), ['1 Old Penthouse Rd', '22 Ocean Ph Ct']);
check('a unit with a dash, or after a direction, is asked about', ['3000 S Ocean Blvd PH-A', '4001 N Ocean Blvd B-505', '15 Union Sq W 7', '120 Broadway 1201', '1 Test Plaza 48'].map(maybe),
  [['3000 S Ocean Blvd', 'PH-A'], ['4001 N Ocean Blvd', 'B-505'], ['15 Union Sq W', '7'], ['120 Broadway', '1201'], ['1 Test Plaza', '48']]);
check('the same unit in both boxes is one unit', T('1 Test St #12B', '12b'), ['1 Test St', '12b', '']);
const two = FR.homeTyped({ address: '1 Test St #12B', unit: '8F' });
check('two different units: said, and nothing is changed', [two.clash, two.address, two.unit], ['12B', '1 Test St #12B', '8F']);
check('left as typed: nothing in them is a unit', ['153 E57', '200 E 57th', '200 E 57', '123 Route 35', '123 Route 35N', '5 Avenue B', '12 Elm St, Brick', '12 Elm St (House 1)', '12 Elm St'].map(a => T(a)[0] + '|' + T(a)[1] + '|' + maybe(a)),
  ['153 E57', '200 E 57th', '200 E 57', '123 Route 35', '123 Route 35N', '5 Avenue B', '12 Elm St, Brick', '12 Elm St (House 1)', '12 Elm St'].map(a => a + '||null'));
check('may be a unit: asked, not decided', ['435 E57 12B', '555 W59 PHC', '10 Test Lane 204'].map(maybe), [['435 E57', '12B'], ['555 W59', 'PHC'], ['10 Test Lane', '204']]);
check('a unit in two words, two homes joined, a side of the floor, the garden: asked, not decided', ['301 W 57th St 45 A', '301 W 57th St, 45 A', '301 W 57th St #45 A', '435 E57 45 A', '1 Test St 5C East', '1 Test St, 5C East', '1 Test St Garden', '1 Test St 18/19E', '435 E57 18-19E'].map(maybe),
  [['301 W 57th St', '45A'], ['301 W 57th St', '45A'], ['301 W 57th St', '45A'], ['435 E57', '45A'], ['1 Test St', '5C East'], ['1 Test St', '5C East'], ['1 Test St', 'Garden'], ['1 Test St', '18/19E'], ['435 E57', '18-19E']]);
check('...after a street named for its side, a letter or its number', ['15 Central Park West 5 C', '1 Central Park South 45 A', '15 Hudson Yards 45 A', '300 Avenue U 3 B', '435 E57 Garden'].map(maybe),
  [['15 Central Park West', '5C'], ['1 Central Park South', '45A'], ['15 Hudson Yards', '45A'], ['300 Avenue U', '3B'], ['435 E57', 'Garden']]);
check('...and a street that only looks like one is left alone', ['200 E 57 N', '200 East 57 N', '12 Ocean Ave N', '1 State Rd 7 N', '123 Route 9 W', '12 Covent Garden', '12 Elm St Garden City', '12 Elm St, Garden City', '12 Old 57th East', '12/14 Elm St', '5 Avenue B'].map(maybe), Array(11).fill(null));
check('...and one home however it is written', ADDR.unitKey('18/19E') === ADDR.unitKey('18-19E') && ADDR.unitKey('45 A') === ADDR.unitKey('45A'), true);
check('...and not when the Unit box is filled', FR.homeTyped({ address: '435 E57 12B', unit: '8F' }).maybe, null);
check('readings: one home, or both it could be', [FR.readings({ address: '1 Test St #4A' }).length, FR.readings({ address: '1 Test St 4A' }).map(h => h.address + '|' + ADDR.unitKey(h.unit))], [1, ['1 Test St 4A|', '1 Test St|4A']]);
const UNITS = ['PH A', 'PH-A', 'PHB', 'Penthouse A', 'Townhouse', 'TH', 'Maisonette', 'Duplex', 'Garden Apt', 'Ground Floor', 'Basement', '10th Floor', 'Residence 6A', 'Apt 3G', '#3G', '3F-G', '(3G)', '3G,', '5C East'];
check('every way a unit is written is one the task\'s name gives back, so none is refused after the press', UNITS.filter(u => { const h = FR.homeTyped({ address: '99 W13', unit: u }); return !FR.readsBack(h) || ADDR.splitName(h.address + ' - ' + h.unit).town; }), []);
check('...and one that is not says so before it', ['Rear Left', 'Carriage'].map(u => FR.readsBack(FR.homeTyped({ address: '99 W13', unit: u }))), [false, false]);
check('...with no unit there is nothing to read back', FR.readsBack(FR.homeTyped({ address: '99 W13' })), true);
check('a pasted address loses its city, state and zip', ['99 West End Avenue, New York, NY 10024', '99 West End Avenue, New York, NY 10024, USA', '99 West End Avenue, New York', '99 West End Avenue, Manhattan NY 10024-1234', '99 West End Avenue,'].map(a => T(a, '3G')),
  Array(5).fill(['99 West End Avenue', '3G', '']));
check('...and keeps the unit in it', ['99 West End Avenue #3G, New York, NY 10024', '99 West End Avenue, 3G, New York, NY', '99 West End Avenue, 3G, New York', '99 West End Avenue, Apt 3G, New York, NY 10024'].map(a => T(a)), Array(4).fill(['99 West End Avenue', '3G', '']));
check('...or asks about it', maybe('99 West End Avenue 3G, New York, NY 10024'), ['99 West End Avenue', '3G']);
check('...and its town goes to the town', [T('12 Elm St, Rumson, NJ 07760'), T('12 Elm St, Red Bank, New Jersey'), T('12 Elm St, Wall, NJ', '', 'Wall Township'), T('200 E Test Rd, Boca Raton, FL 33432', '4')],
  [['12 Elm St', '', 'Rumson'], ['12 Elm St', '', 'Red Bank'], ['12 Elm St', '', 'Wall Township'], ['200 E Test Rd', '4', 'Boca Raton']]);
const twoT = (a, u, t) => { const h = FR.homeTyped({ address: a, unit: u, town: t }); return [h.townClash, h.address, h.town]; };
check('two different towns: said, and nothing is changed', [twoT('12 Elm St, Rumson, NJ', '', 'Fair Haven'), twoT('12 Main St, Hoboken', '2', 'Wall'), twoT('12 Main St, Unit 2, Hoboken, NJ', '', 'Wall'), twoT('200 Water St, Brooklyn, NY', '', 'Queens')],
  [['Rumson', '12 Elm St, Rumson, NJ', 'Fair Haven'], ['Hoboken', '12 Main St, Hoboken', 'Wall'], ['Hoboken', '12 Main St, Unit 2, Hoboken, NJ', 'Wall'], ['Brooklyn', '200 Water St, Brooklyn, NY', 'Queens']]);
check('...and none is said for the same town or none', [twoT('12 Elm St, Rumson, NJ', '', 'rumson')[0], twoT('12 Elm St, Rumson, NJ', '', '')[0], twoT('99 W13, New York, NY', '3G', '')[0]], ['', '', '']);
check('a neighborhood before its borough is the closer name, and never two towns', [T('12 Main St, Astoria, Queens, NY'), T('12 Main St, Apt 4A, Williamsburg, Brooklyn, NY'), T('12 Main St, Williamsburg, Brooklyn, NY', '4A'), T('25 Test Heights, 4A, Brooklyn Heights, Brooklyn, NY 11201'), T('12 Main St, Astoria, Queens, NY', '', 'Queens'), T('12 Main St, Astoria, Queens, NY', '4A', 'Astoria')],
  [['12 Main St', '', 'Astoria'], ['12 Main St', '4A', 'Williamsburg'], ['12 Main St', '4A', 'Williamsburg'], ['25 Test Heights', '4A', 'Brooklyn Heights'], ['12 Main St', '', 'Queens'], ['12 Main St', '4A', 'Astoria']]);
check('...and a box that names neither is asked about', twoT('12 Main St, Apt 4A, Astoria, Queens, NY', '', 'Brooklyn'), ['Astoria', '12 Main St, Apt 4A, Astoria, Queens, NY', 'Brooklyn']);
check('an address whose name would read as another town does not read back', [FR.readsBack({ address: '12 Main St, Oakhurst', unit: '', town: 'Ocean Township' }), FR.readsBack({ address: '12 Main St', unit: '', town: 'Astoria' }), FR.readsBack({ address: '12 Main St, Oakhurst', unit: '', town: '' })], [false, true, true]);
check('a borough that is not Manhattan stays the town', [T('200 Water St, Brooklyn, NY 11201'), T('200 Water St, Apt 5, Brooklyn, NY 11201'), T('200 Test St, the bronx NY'), T('200 Test Ave, Staten Island, NY', '4')], [['200 Water St', '', 'Brooklyn'], ['200 Water St', '5', 'Brooklyn'], ['200 Test St', '', 'Bronx'], ['200 Test Ave', '4', 'Staten Island']]);
check('...and a unit right before the state is the unit, never the town', [T('200 E Test Rd, Unit B, FL 33432'), T('250 East 99th Street, PHB, NY 10029'), T('435 E57, PH, NY'), T('12 Elm St, Garden, NJ', '', 'Wall'), T('99 W13, Penthouse B, NY')].map(x => x.slice(1).join('|')), ['B|', 'PHB|', 'PH|', 'Garden|Wall', 'Penthouse B|']);
check('a town written in the address goes to the town when the unit is in its box, never over another one typed', [T('12 Main St, Hoboken', '2'), T('12 Main St, Hoboken', '2', 'hoboken'), T('12 Main St, Hoboken', '2', 'Wall')], [['12 Main St', '2', 'Hoboken'], ['12 Main St', '2', 'Hoboken'], ['12 Main St, Hoboken', '2', 'Wall']]);
check('a small letter is a unit', [T('12 Main St', 'b'), FR.readsBack(FR.homeTyped({ address: '12 Main St', unit: 'b' }))], [['12 Main St', 'B', ''], true]);
check('...and a comma that is no city is left alone', T('12 Elm St, Brick'), ['12 Elm St, Brick', '', '']);
check('nothing typed', T('', '', ''), ['', '', '']);

failures.forEach(f => console.log('FAIL ' + f));
console.log(pass + ' passed, ' + failures.length + ' failed');
process.exit(failures.length ? 1 : 0);
