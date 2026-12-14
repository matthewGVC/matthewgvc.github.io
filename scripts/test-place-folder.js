/* the folder the standard wants for a place (assets/js/place-folder.js); made-up names only */
'use strict';
const W = require('../assets/js/place-folder.js');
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

const MK = require('../assets/js/markets.js');
check('folders NYC', MK.folders('NYC'), { resale: 'GVC - New York/Building Information', rental: 'GVC - New York/Building Information', newdev: null });
check('folders NJ', MK.folders('NJ'), { resale: NJ, rental: 'GVC - New Jersey/Rentals', newdev: 'GVC - New Jersey/New Development' });
check('folders FL', MK.folders('FL'), { resale: 'GVC - Florida/Resale', rental: 'GVC - Florida/Resale', newdev: 'GVC - Florida/New Development' });
check('folders unknown', MK.folders('XX'), null);
// stage 9: the two folder-rule flags the folder maker and the scan read instead of testing the market code
check('needsTownFolder: NJ only (placeFolder applies it to resale; an NJ rental has no town)', MK.CODES.map(c => MK.get(c).needsTownFolder), [false, true, false]);
check('buildingFolders: NYC only', MK.CODES.map(c => MK.get(c).buildingFolders), [true, false, false]);
check('every market states both flags as booleans', MK.LIST.every(m => typeof m.needsTownFolder === 'boolean' && typeof m.buildingFolders === 'boolean'), true);
check('the flags agree with placeFolder: NJ resale needs a town, NJ rental does not, NYC puts a unit in its building',
  [W.placeFolder({ market: 'NJ', type: 'resale', name: '5 Main St' }).path, W.placeFolder({ market: 'NJ', type: 'rental', name: '5 Main St (Rental)' }).path, W.placeFolder({ market: 'NYC', type: 'resale', name: '5 Main St - 2A' }).path],
  [null, 'GVC - New Jersey/Rentals/5 Main St', NY + '/5 Main St/2A']);
check('pitches root', MK.PITCHES, 'GVC - Marketing/02 - Assets/Pitches');
check('guideCard', MK.CODES.map(c => MK.get(c).guideCard), ['nyc-unit', 'nj-resale', 'fl-resale']);
check('constants read from folders()', [W.NYC_ROOT, W.NJ_RESALE, W.NJ_RENTALS, W.FL_RESALE], [MK.folders('NYC').resale, MK.folders('NJ').resale, MK.folders('NJ').rental, MK.folders('FL').resale]);
/* the market differences other code asks for (moved out of 'NYC' / 'NJ' tests) */
check('DEFAULT and orDefault', [MK.DEFAULT, MK.orDefault('FL'), MK.orDefault(null), MK.orDefault('XX')], ['NYC', 'FL', 'NYC', 'NYC']);
check('key', [MK.key('NYC'), MK.key('NJ'), MK.key('FL'), MK.key(undefined), MK.key('XX')], ['nyc', 'nj', 'fl', 'nyc', 'nyc']);
check('buildings', MK.CODES.map(c => MK.buildings(c)).concat([MK.buildings(null)]), [true, false, false, false]);
check('nycStreets', MK.CODES.map(c => MK.nycStreets(c)), [true, false, false]);
check('hoodAfterStreet', MK.CODES.map(c => MK.hoodAfterStreet(c)), [true, false, false]);
check('coopMaintenance', MK.CODES.map(c => MK.coopMaintenance(c)), [true, false, false]);
check('listedEmailNoFile', MK.CODES.map(c => MK.listedEmailNoFile(c)).concat([MK.listedEmailNoFile(undefined)]), [true, false, false, false]);
check('devHousesOnResale', MK.CODES.map(c => MK.devHousesOnResale(c)), [false, true, false]);
check('NJ rental needs no town; unknown market', [W.placeFolder({ market: 'NJ', type: 'rental', name: '5 Main St' }).path, W.placeFolder({ market: 'XX', name: '5 Main St' }).why], ['GVC - New Jersey/Rentals/5 Main St', 'No market']);
/* the browser shape: globals, no require */
{
  const vm = require('vm'), fs = require('fs'), path = require('path');
  const ctx = { console }; ctx.window = ctx; vm.createContext(ctx);
  ['markets.js', 'address-aliases.js', 'places.js', 'naming.js', 'place-folder.js'].forEach(f => vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'assets', 'js', f), 'utf8'), ctx, { filename: f }));
  check('browser shape: placeFolder', ctx.GVC_PLACE_FOLDER.placeFolder({ market: 'NYC', type: 'resale', name: '400 E59 - 3H' }), { path: NY + '/400 E59/3H', why: null });
  check('browser shape: folders', ctx.GVC_MARKETS.folders('FL').resale, 'GVC - Florida/Resale');
}

console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
