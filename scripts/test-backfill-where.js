/* the folder the standard wants for a place (helper/backfill/where.js); made-up names only */
'use strict';
const W = require('../helper/backfill/where.js');
let pass = 0, fail = 0;
function check(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  ok ? pass++ : (fail++, console.log('FAIL ' + name + '\n  expected ' + JSON.stringify(want) + '\n  got      ' + JSON.stringify(got)));
}
const NY = 'GVC - New York/Building Information', NJ = 'GVC - New Jersey/1. Residential Sales/1. Resale';

check('an NYC unit', W.placeFolder({ market: 'NYC', type: 'resale', name: '400 E59 - 3H' }), { path: NY + '/400 E59/3H', why: null });
check('an NYC rental unit', W.placeFolder({ market: 'NYC', type: 'rental', name: '400 E59 - 3H (Rental)' }), { path: NY + '/400 E59/3H', why: null });
check('a combined unit', W.placeFolder({ market: 'NYC', type: 'resale', name: '401 E89 - 18/19E' }), { path: NY + '/401 E89/18 19E', why: null });
check('an NYC townhouse with no unit', W.placeFolder({ market: 'NYC', type: 'resale', name: '336 W23' }), { path: NY + '/336 W23', why: null });
check('an NJ resale', W.placeFolder({ market: 'NJ', type: 'resale', name: '12 Elm Rd', town: 'Colts Neck' }), { path: NJ + '/Colts Neck/12 Elm Rd', why: null });
check('an NJ resale with no town', W.placeFolder({ market: 'NJ', type: 'resale', name: '12 Elm Rd', town: '' }), { path: null, why: 'No town in City/Hood' });
check('an NJ rental', W.placeFolder({ market: 'NJ', type: 'rental', name: '84 Diane Dr (Rental)' }), { path: 'GVC - New Jersey/Rentals/84 Diane Dr', why: null });
check('an FL resale', W.placeFolder({ market: 'FL', type: 'resale', name: '200 E Boca Raton Rd - B' }), { path: 'GVC - Florida/Resale/200 E Boca Raton Rd - B', why: null });
check('a single-house build', W.placeFolder({ market: 'NJ', type: 'build', name: '610 Test Ave', devFolder: 'GVC - New Jersey/New Development/610 Test Ave' }),
  { path: 'GVC - New Jersey/New Development/610 Test Ave', why: null });
check('a multi-house build', W.placeFolder({ market: 'NJ', type: 'build', name: '315 Test Ave (House 2)', devFolder: 'GVC - New Jersey/New Development/Test Farms', house: '2' }),
  { path: 'GVC - New Jersey/New Development/Test Farms/House 2', why: null });
check('a name that cannot be read', W.placeFolder({ market: 'NYC', type: 'resale', name: 'Penthouse at the park' }), { path: null, why: "The name can't be read" });
check('a development unit has no folder', W.placeFolder({ market: 'FL', type: 'newdev', name: '100 Test Dr - B' }).path, null);
check('buildingFolder', W.buildingFolder('400 E59 - 3H'), '400 E59');
check('unitFolder', W.unitFolder('401 E89 - 18/19E'), '18 19E');
check('unitFolder with none', W.unitFolder('336 W23'), null);

console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
