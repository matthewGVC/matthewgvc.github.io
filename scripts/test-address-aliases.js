/* ============================================================
   Tests for assets/js/address-aliases.js — matching DE's address
   spelling ("347 W BROADWAY") to the team's folder names
   ("347 West Broadway", "404 PAS", "565 WEA").

   Plain Node, no install:  node scripts/test-address-aliases.js
   ============================================================ */
'use strict';

const A = require('../assets/js/address-aliases.js');

let pass = 0;
const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}

check('W BROADWAY', A.same('347 W BROADWAY', '347 West Broadway'), true);
check('PLZ is Plaza (DE: "1 Carriage City Plz,")', A.sameStreet('1 Carriage City Plz,', '1 Carriage City Plaza'), true);
/* one address each line, however it is typed: every spelling on a line is the same home, and none is a home on another line */
{ const ONE = [['102 SE 5th Ave', '102 Southeast 5th Avenue', '102 S.E. 5th Ave', '102 S E 5th Ave', '102 South East Fifth Ave', '102 SE5th Ave', '102 South-East 5th Ave.'], ['102 NE 5th Ave', '102 Northeast 5th Avenue'], ['102 SW 5th Ave', '102 Southwest 5th Ave'],
    ['102 NW 5th Ave', '102 North West 5th Ave'], ['102 SE 5th St', '102 Southeast Fifth Street'], ['102 SE 5th Ct'], ['102 E 5th Ave'], ['102 S 5th Ave'], ['102 5th Ave', '102 Fifth Avenue'], ['104 SE 5th Ave'], ['102 SE 6th Ave'], ['12 SE Mizner Blvd', '12 Southeast Mizner Blvd', '12 S.E. Mizner Boulevard'],
    ['12 S East Ave', '12 South East Avenue'], ['12 S E St', '12 South E Street'],
    ['10 Route 35', '10 Rt 35', '10 Rt. 35', '10 Rte 35', '10 Rt35', '10 Highway 35', '10 Hwy 35', '10 State Route 35', '10 State Hwy 35', '10 State Road 35', '10 SR 35', '10 NJ-35', '10 NJ 35', '10 N.J. Route 35', '10 Route #35'],
    ['10 Route 35N', '10 Rt 35 N', '10 Highway 35 North'], ['10 Route 35 South', '10 Rt 35S'], ['10 Route 34'], ['10 Route 350'], ['10 Old Route 35', '10 Old Highway 35'], ['10 County Road 35', '10 County Route 35', '10 CR 35', '10 Co Hwy 35', '10 Co. Rd. 35'], ['10 E 35th St', '10 E35'],
    ['10 S US 1', '10 S US Highway 1', '10 South US-1', '10 S. Route 1'], ['10 N US1', '10 N Route 1'], ['10 US 1', '10 US Highway 1', '10 U.S. Route 1', '10 Hwy 1', '10 US-1'], ['10 A1A', '10 SR A1A', '10 State Road A1A', '10 Highway A1A'], ['5 Mt Vernon Ave', '5 Mt. Vernon Avenue', '5 Mount Vernon Ave'], ['5 Vernon Ave'], ['5 Ft Washington Ave', '5 Fort Washington Ave'], ['5 Washington Ave'],
    ['100 Bway', '100 Broadway', '100 B\'way'], ['100 W Broadway', '100 West Bway'], ['12 Ocean Hwy', '12 Ocean Highway'], ['12 Ocean Ave'], ['12 Oak Terr', '12 Oak Ter', '12 Oak Terrace'], ['12 Oak Pky', '12 Oak Pkwy'], ['12 Pt Rd', '12 Point Rd'], ['12 Port Rd'], ['12 Dr King Blvd', '12 Doctor King Blvd']];
  const wrong = []; ONE.forEach((g, i) => ONE.forEach((h, j) => g.forEach(a => h.forEach(b => { if (A.sameStreet(a, b) !== (i === j)) wrong.push((i === j ? 'missed: ' : 'joined: ') + a + ' = ' + b); }))));
  check('one home however its street is typed, and two homes never one', wrong, []);
  check('...with a unit too, and never another unit', [A.same('102 SE 5th Ave - A', '102 Southeast 5th Avenue, Apt A'), A.same('102 SE 5th Ave - A', '102 Southeast 5th Avenue - B')], [true, false]);
  check('...nor in another town', [A.same('10 Route 35, Wall', '10 Highway 35, Red Bank'), A.same('10 Route 35, Wall', '10 Highway 35, Wall')], [false, true]);
  check('the stored keys keep the short form', [A.normalize('102 SE 5th Ave'), A.normalize('102 Southeast 5th Avenue')], ['102 se 5 avenue', '102 se 5 avenue']);
  check('a state and then an address in a title is not a road', [A.names('Rumson NJ 12 Oak St', '12 Oak St', 'Rumson'), A.names('House - 102 Southeast 5th Ave Delray Beach', '102 SE 5th Ave', 'Delray Beach')], [true, true]);
  check('a road by its number is found in a title', [A.names('Open house 12 US 1', '12 US 1'), A.names('Sold: 12 SR 7', '12 State Road 7'), A.names('Sold: 12 SR 7', '14 SR 7')], [true, true, false]);
  check('a street called Point keeps its name before a unit', ['12 Sandy Pt 2B', '12 Sandy Pt 1', '12 Sandy Pt 07760'].map(t => A.names(t, '12 Sandy Point')), [true, true, true]);
  check('a storage room is no road', [A.unitKey(A.splitName('12 E79 - 6B/SR14').unit), /route/.test(A.normalize('12 E79 - 6B/SR14')), A.names('12 E79 - 6B/SR14', '12 East 79th St'), A.names('12 W Broadway Pt 2', '12 West Broadway')], ['6BSR14', false, true, true]); }
{ const ONE = [['Mount Laurel', 'Mt Laurel', 'Mt. Laurel, NJ', 'Mt. Laurel Twp'], ['Laurel'], ['Spring Lake Heights', 'Spring Lake Hts', 'Spring Lake Hts.'], ['Spring Lake'], ['Sea Girt', 'Seagirt', 'Sea-Girt'], ['Point Pleasant Beach', 'Pt. Pleasant Bch', 'Pt Pleasant Beach'], ['Point Pleasant', 'Pt Pleasant', 'Point Pleasant Boro'],
    ['Wall', 'Wall Township', 'Wall Twp', 'Wall, NJ 07719'], ['West Palm Beach', 'W Palm Beach', 'W. Palm Bch'], ['Palm Beach'], ['Delray Beach', 'Delray', 'Delray Bch, FL'], ['Boca Raton', 'Boca'], ['Boynton Beach'], ['Fort Lauderdale', 'Ft. Lauderdale'], ['Lanoka Harbor', 'Lanoka Hbr'], ['Port St. Lucie', 'Port Saint Lucie'], ['South Amboy', 'S. Amboy'], ['Ocean Grove'], ['Ocean Ridge'], ['Ocean', 'Ocean Township']], wrong = [];
  ONE.forEach((g, i) => ONE.forEach((h, j) => g.forEach(a => h.forEach(b => { if ((A.townKey(a) === A.townKey(b)) !== (i === j)) wrong.push((i === j ? 'missed: ' : 'joined: ') + a + ' = ' + b); }))));
  check('one town however it is typed, and two towns never one', wrong, []);
  check('no town is no town', ['', null, 'NJ', ' , '].map(A.townKey), ['', '', '', '']); }
check('PARK AVE S', A.same('404 PARK AVE S', '404 PAS'), true);
check('W END AVE', A.same('565 W END AVE', '565 WEA'), true);
check('EAST END AVE', A.same('45 EAST END AVE', '45 EEA'), true);
check('Fifth', A.same('1050 5TH AVE', '1050 Fifth Ave'), true);
check('E71', A.same('176 E 71ST ST', '176 E71'), true);
check('W59', A.same('555 W 59TH ST', '555 W59'), true);
check('different street', A.same('176 E 71ST ST', '176 E 72ND ST'), false);
check('different number', A.same('1050 PARK AVE', '1050 FIFTH AVE'), false);
check('St is not Ave', A.same('1 WASHINGTON ST', '1 WASHINGTON AVE'), false);
check('Rd is not Ln', A.same('12 OAK RD', '12 Oak Ln'), false);
check('Park without Ave',A.same('1050 PARK AVE', '1050 Park'), true);
check('a street number spelled out past Tenth', [['999 Eleventh Avenue', '999 11th Ave'], ['999 East Twelfth Street', '999 E12'], ['999 East Fifty-Seventh Street - 3G', '999 E57 - 3G'], ['999 East Fifty Seventh St', '999 E57'], ['999 W Seventy\u2013First St', '999 W71'], ['999 W Twentieth St', '999 W20']].map(x => A.same(x[0], x[1])), [true, true, true, true, true, true]);
check('Avenue of the Americas is Sixth Avenue', [A.same('999 Avenue of the Americas', '999 Sixth Ave'), A.same('999 Ave. of the Americas, 4A', '999 6th Ave - 4A'), A.same('999 Avenue of the Americas', '999 W6')], [true, true, false]);
check('So at the end is South', [A.same('999 Central Park So', '999 CPS'), A.same('999 Park Ave So', '999 PAS')], [true, true]);
check('...and nothing else becomes a number, or another street', [A.normalize('99 Twenty Oaks Ln'), A.same('999 Eleventh Avenue', '999 E11'), A.same('999 East Fifty-Seventh Street', '999 W57'), A.same('999 W Fiftieth St', '999 W15')], ['99 twenty oaks lane', false, false, false]);
check('Fifth without Ave', A.same('1270 FIFTH AVE', '1270 Fifth'), true);
check('Avenue dropped only as a suffix', A.same('929 PARK AVE', '929 WEA'), false);
check('unit 6 Floor', A.unitKey('6 Floor'), '6');
check('unit 6th Floor', A.unitKey('6th Floor'), '6');
check('unit 10th Floor', A.unitKey('10th Floor'), '10');
check('unit 6FL',A.unitKey('6FL'), '6');
check('unit #10', A.unitKey('#10'), '10');
[['PHA', ['PHA', 'pha', 'PH A', 'PH-A', 'PH - A', 'PH \u2013 A', 'Ph. A', '#PHA', '# PH A', 'Apt PHA', 'Unit PH-A', 'Apt. PH A', 'Penthouse A', 'PENTHOUSE-A', 'Penthouse - A', 'Pent House A', 'Apt Penthouse A', 'Residence PHA', 'PHA Rental']],
  ['PH', ['PH', 'Penthouse', 'penthouse', 'Apt PH', '#PH']], ['TH', ['TH', 'Townhouse', 'Town House', 'town-house', 'Unit TH']], ['THB', ['TH-B', 'TH B', 'Townhouse B', 'TH - B']], ['PH2', ['PH2', 'PH 2', 'Penthouse 2']],
  ['4A', ['4A', '4 A', '4-A', '4 - A', '#4A', '# 4 A', 'Apt 4A', 'Apt. 4-A', 'Unit 4A', 'Suite 4A', 'Ste. 4A', 'Apartment 4 A', 'Apt #4A', 'No. 4A', '4a', 'Apt 4A - Lawson']]
].forEach(([want, all]) => check('one unit, however it is written: ' + want, all.map(u => A.unitKey(u)), all.map(() => want)));
check('a dash in the unit: the task\'s name and the unit by itself read alike', ['PH - A', 'TH - 1', '4 - A', 'Penthouse - A', 'PH - A - Lawson', 'PH - Lee', '# PH A', 'Apt PHA', 'Unit B', '#PHA', 'PH \u2013 A'].map(u => A.unitKey(A.splitName('99 W13 - ' + u.replace('\u2013', '-')).unit) === A.unitKey(u)), Array(11).fill(true));
check('and a stored one still matches its own task', A.splitName('99 W13 - PH - A, New York'), { street: '99 W13', unit: 'PH A', town: 'New York', house: '' });
check('a name after the dash is never part of a penthouse\'s letter', ['PH - Lee', 'PH - Li', 'PH A - Lee', '4A - Li'].map(u => A.unitKey(u)), ['PH', 'PH', 'PHA', '4A']);
check('and these stay apart', ['PHB', 'PH', 'TH', 'A', '4', '14A', 'Tower 15'].map(u => A.unitKey(u)), ['PHB', 'PH', 'TH', 'A', '4', '14A', 'TOWER15']);
check('floor folder', A.matchFolder('347 W BROADWAY', '6', [{ name: '6 Floor', path: 'x/6 Floor' }]).path, 'x/6 Floor');
check('normalize',A.normalize('347 W BROADWAY'), '347 west broadway');

const units = [
  { name: '13C', path: 'Building Information/1050 Park Ave/13C' },
  { name: '11B Rental', path: 'Building Information/1050 Park Ave/11B Rental' }
];
check('unit folder', A.matchFolder('1050 PARK AVE', '13C', units).path, 'Building Information/1050 Park Ave/13C');
check('rental-named folder', A.matchFolder('1050 PARK AVE', '11B', units).path, 'Building Information/1050 Park Ave/11B Rental');
check('no unit (house)', A.matchFolder('6 Johnny Dr', '', [{ name: '6 Johnny Dr', path: 'Resale/6 Johnny Dr' }]).path, 'Resale/6 Johnny Dr');
check('no match', A.matchFolder('1 Main St', '2A', units), null);

/* Slice 2: Asana's short task names (D62) */
check('W59 short form', A.same('555 W59', '555 West 59th Street'), true);
check('WEA short form', A.same('565 WEA', '565 West End Avenue'), true);
check('CPS short form', A.same('106 CPS', '106 Central Park South'), true);
check('E86 short form', A.same('170 E86', '170 East 86th Street'), true);
check('Park S short form', A.same('404 Park S', '404 Park Avenue South'), true);
check('SPS short form', A.same('2 SPS', '2 Sutton Place South'), true);
check('PPW short form', A.same('160 PPW', '160 Prospect Park West'), true);
check('NJ town and "- 1st" suffix', A.same('619 Bradley Ave, Brielle - 1st', '619 Bradley Ave'), true);
check('NJ "Ln, Wall"', A.same('1006 Pheasant Ln, Wall', '1006 Pheasant Lane'), true);
check('a unit on one side is another address', A.same('555 W59 - PHC', '555 W 59TH ST'), false);
check('sameStreet ignores the unit', A.sameStreet('555 W59 - PHC', '555 W 59TH ST'), true);
check('long form with Apt: sameStreet', A.sameStreet('250 East 99th Street, Apt. 504', '250 E99'), true);
check('long form with Apt: same unit', A.same('250 East 99th Street, Apt. 504', '250 E99 - 504'), true);
check('other unit refused', A.same('100 Main St - 3C', '100 MAIN ST'), false);
check('different units refused', A.same('100 Main St - 3C', '100 Main St - 2B'), false);
check('unit-less listing never gets a unit folder', A.matchFolder('555 W59', '', [{ name: '555 W59 - PHC' }]), null);
check('two different towns', A.same('12 Ocean Ave, Sea Bright', '12 Ocean Ave, Monmouth Beach'), false);
check('two different " - " towns', A.same('207 Example Ct - Brick', '207 Example Ct - Wall'), false);
check('same town, state suffix', A.same('14 Ridge Rd, Rumson NJ', '14 Ridge Rd, Rumson'), true);
check('sameStreet ignores towns', A.sameStreet('12 Ocean Ave, Sea Bright', '12 Ocean Ave, Monmouth Beach'), true);
check('sameStreet keeps houses apart', A.sameStreet('405 Old Bridge Rd (House 1)', '405 Old Bridge Rd (House 2)'), false);
check('House 1 is not House 2', A.same('405 Old Bridge Rd (House 1)', '405 Old Bridge Rd (House 2)'), false);
check('House 1 is House 1', A.same('405 Old Bridge Rd (House 1)', '405 Old Bridge Road (house 1)'), true);
check('combined units stable', A.unitKey('10BCD'), '10BCD');
check('combined units with slash', A.unitKey('18/19E'), '1819E');
check('split NYC name', A.splitName('555 W59 - PHC'), { street: '555 W59', unit: 'PHC', town: '', house: '' });
check('split NJ name', A.splitName('619 Bradley Ave, Brielle - 1st'), { street: '619 Bradley Ave', unit: '', town: 'Brielle', house: '' });
check('split NJ " - town" name', A.splitName('207 Example Ct - Brick'), { street: '207 Example Ct', unit: '', town: 'Brick', house: '' });
check('a lettered unit reads as a unit (Le Reve B, C, E)', A.splitName('200 E Boca Raton Rd - B'), { street: '200 E Boca Raton Rd', unit: 'B', town: '', house: '' });
check('a town after " - " is still a town', A.splitName('207 McKinley Ct - Brick'), { street: '207 McKinley Ct', unit: '', town: 'Brick', house: '' });
check('split long form', A.splitName('250 East 99th Street, Apt. 504'), { street: '250 East 99th Street', unit: '504', town: '', house: '' });
const at = n => { const s = A.splitName(n); return [s.street, s.unit]; };
check('a unit with no comma: #, Apt and Unit', ['435 E57 #12B', '435 E57 # 12B', '435 E57 Apt 12B', '435 E57 apt. #12B', '435 E57 Unit 12B', '435 E57 Apartment PHC'].map(at),
  [...Array(5).fill(['435 E57', '12B']), ['435 E57', 'PHC']]);
check('a street name is never cut, and a bare unit is not guessed at', ['123 Route 35N', '435 E57 12B', '12 Unit St', '58 Avenue B', '9 Apt Hill Rd', '200 E 57th', '14 Main St 3rd'].map(at),
  ['123 Route 35N', '435 E57 12B', '12 Unit St', '58 Avenue B', '9 Apt Hill Rd', '200 E 57th', '14 Main St 3rd'].map(n => [n, '']));
check('a # after Route is the road\'s number, and after Road or Rd it is a unit', ['1500 Route #35', '12 Mill Rd #4', '500 Ocean Road #12'].map(x => A.splitName(x).unit), ['', '4', '12']);
check('no comma, and still the same home', [A.same('435 E57 #12B', '435 E57 - 12B'), A.same('435 East 57th Street Apt 12B', '435 E57 - 12B'), A.same('435 E57 #12B', '435 E57 - 12C')], [true, true, false]);
check('split house', A.splitName('405 Old Bridge Rd (House 2)'), { street: '405 Old Bridge Rd', unit: '', town: '', house: '2' });
check('split combined unit', A.splitName('401 E89 - 18/19E'), { street: '401 E89', unit: '18/19E', town: '', house: '' });
check('split trims whitespace', A.splitName('  12 Dup Street - 4A\n'), { street: '12 Dup Street', unit: '4A', town: '', house: '' });

check('a bare unit after a comma is the unit', [A.splitName('235 East 80th Street, PHB').unit, A.splitName('148 Jonas Place, 12').unit], ['PHB', '12']);
check('Suite is a unit', A.splitName('58 Southwest 6th Avenue, Suite 4').unit, '4');
check('a town after a comma is still a town', [A.splitName('441 Hartley Rd, Keyport').town, A.splitName('9 Perry St, Rumson 07760').unit], ['Keyport', '']);
check('a unit written as a word is the unit, after a dash or a comma', ['99 W13 - PH A', '99 W13 - PH-A', '99 W13 - Townhouse', '99 W13 - Ground Floor', '99 W13, Penthouse B', '99 W13, Garden Apt'].map(x => A.splitName(x)).map(s => [s.unit, s.town]),
  [['PH A', ''], ['PH-A', ''], ['Townhouse', ''], ['Ground Floor', ''], ['Penthouse B', ''], ['Garden Apt', '']]);
check('...and a town that only starts like one is a town', ['12 Oak St - Garden City', '12 Oak St - Topsfield', '12 Oak St, Lower Township', '12 Oak St - Thea'].map(x => A.splitName(x).town), ['Garden City', 'Topsfield', 'Lower Township', 'Thea']);
check('a town that starts with PH is still a town', A.splitName('12 Oak St, Phillipsburg'), { street: '12 Oak St', unit: '', town: 'Phillipsburg', house: '' });
check('an apostrophe is dropped, straight or curly: Colt\'s is Colts', [A.same('19 Colt\'s Gait Ln', '19 COLTS GAIT LN'), A.same('19 Colt\u2019s Gait Lane', '19 Colts Gait Ln')], [true, true]);
check('it never reads as South', A.normalize('19 Colt\'s Gait Ln'), '19 colts gait lane');
check('Lex is Lexington Avenue', A.same('200 Lex - 9C', '200 Lexington Avenue - 9C'), true);
check('Sq is Square', A.same('1 Gracie Sq', '1 Gracie Square'), true);
check('Cir is Circle', A.same('12 Oak Cir', '12 Oak Circle'), true);
check('Trl is Trail', A.same('5 Pine Trl', '5 Pine Trail'), true);
check('St and Saint are one', [A.same('12 St Marks Pl - 4A', '12 Saint Marks Place - 4A'), A.same('12 Saint Marks Place', '12 Marks Place'), A.same('5 Saint James Pl', '5 Saint Marks Pl')].join(), 'true,false,false');
check('...and the word itself is kept, for a printed street and a stored key', [A.full('Saint'), require('../assets/js/places.js').placeKey ? /saint marks/.test(JSON.stringify(require('../assets/js/places.js').placeKey({ market: 'NYC', address: '1 Saint Marks Place', unit: '2' }) || '')) : true].join(), 'saint,true');
check('a title that holds the address', ['12 Oak St', '🚧 12 Oak Street', 'Oak House - 12 Oak St', 'Oak House (12 Oak St.)', '12 Oak St Red Bank', '12 Oak Red Bank', '12 Oak St - 2', '12 Oak'].map(t => A.names(t, '12 Oak St')).join(), Array(8).fill(true).join());
check('one that doesn\'t', ['112 Oak St', '12 Oak Ave', '12 Oak Hill Rd', '12 Oak Hill', 'Unit 12 Oak Grove', '12 Oak Way', '12 Oak Way, Madeup', '12 Oak Bend Run', '12 Oak Knoll', '12 Oak Hill Manor', '12 Oak Hill Way', '12 N Oak St', 'Oak House', '12 Elm St', '', null].map(t => A.names(t, '12 Oak St')).join() + A.names('12 Oak Hill Rd', '12 Oak') + A.names('Oak House', 'Oak House'), Array(16).fill(false).join() + 'falsefalse');
check('a town after it, with a word a street can end in', ['12 Oak St Short Hills', '12 Oak Short Hills', '12 Oak St Park Ridge', '12 Oak St, Spring Lake Heights', '12 Oak Asbury Park'].map(t => A.names(t, '12 Oak St')).join(), Array(5).fill(true).join());
check('a town that starts with such a word, when it is the town given', [['12 Oak Glen Rock', 'Glen Rock'], ['12 Oak Green Brook', 'Green Brook'], ['12 Oak Cape May Court House', 'Cape May Court House'], ['12 Oak Point Pleasant', 'Point Pleasant'], ['12 Oak Landing', 'Landing'], ['12 Oak Red Bank', 'Red Bank']].map(x => A.names(x[0], '12 Oak St', x[1])).join(), Array(6).fill(true).join());
check('...and with none given, a person is asked', ['12 Oak Glen Rock', '12 Oak Green Brook', '12 Oak Point Pleasant', '12 Oak Park Ridge', '12 Oak Red Bank'].map(t => A.names(t, '12 Oak St')).join(), Array(5).fill(true).join());
check('other streets, whatever the town', ['Cove', 'Point', 'Pointe', 'Trace', 'Landing', 'Isle', 'Island', 'Lake', 'Park', 'Shores', 'Harbor', 'Chase', 'Pass', 'Close', 'Tree', 'Forest', 'Field', 'Vista', 'Bay', 'Key', 'Farm', 'Hammock', 'Mdws', 'Hts', 'Xing', 'Cres', 'Glen', 'Green'].filter(w => A.names('12 Oak ' + w, '12 Oak St', 'Madeup') || A.names('12 Oak St', '12 Oak ' + w, 'Madeup')).join(), '');
check('...with its town, state or unit after it', [['12 Oak Green, Rumson', 'Rumson'], ['12 Oak Glen, Rumson NJ', 'Rumson'], ['12 Oak View Rumson', 'Rumson'], ['12 Oak Green - Lot 2', 'Rumson'], ['12 Oak Glen Unit 4', 'Rumson'], ['12 Oak View - 2', 'Wall'], ['12 Oak Point, Spring Lake', 'Spring Lake'], ['12 Oak Glen NJ', null]].map(x => A.names(x[0], '12 Oak St', x[1])).join(), Array(8).fill(false).join());
check('Saint and St in a town', [A.names('12 Oak Port St Lucie', '12 Oak St', 'Port Saint Lucie'), A.names('12 Oak Port Saint Lucie', '12 Oak St', 'Port St. Lucie')].join(), 'true,true');
check('a run of house numbers holds each of them, and the other way round', [['12-14 Oak St', '12 Oak St'], ['12-14 Oak St', '14 Oak Street'], ['12 - 14 Oak St', '12 Oak St'], ['12–14 Oak St', '12 Oak St'], ['12 & 14 Oak St', '14 Oak St'], ['12/14 Oak St', '12 Oak St'], ['12 and 14 Oak St', '14 Oak St'], ['12-14 Oak St, Rumson', '13 Oak St'], ['112-14 Oak St', '114 Oak St'], ['12 Oak St', '12-14 Oak St'], ['12 Oak St', '12 - 14 Oak St'], ['Oak House - 12-14 Oak St', '12 Oak St']].filter(([t, s]) => !A.names(t, s)).join('; '), '');
check('...and no number outside it, nor a lot, a letter or another street', [['12-14 Oak St', '16 Oak St'], ['12-14 Oak St', '112 Oak St'], ['12-14 Oak Ave', '12 Oak St'], ['12-14 Elm St', '12 Oak St'], ['Lot 2 - 14 Oak St', '12 Oak St'], ['House 2 - 14 Oak St', '4 Oak St'], ['37-12 Oak St', '20 Oak St'], ['12A Oak St', '12 Oak St'], ['1-999 Oak St', '12 Oak St']].filter(([t, s]) => A.names(t, s)).join('; '), '');
check('a lot and then the number is still the number', A.names('Lot 2 - 14 Oak St', '14 Oak St'), true);
check('an address that ends in its town, with no comma', [['12 Oak St', '12 Oak Street Rumson', 'Rumson'], ['12 Oak', '12 Oak Street Rumson NJ', 'Rumson'], ['12-14 Oak St', '12 Oak Street Rumson', 'Rumson'], ['12 Oak St', '12 Oak St Port St Lucie', 'Port Saint Lucie']].map(a => A.names(...a)).join(), 'true,true,true,true');
check('...and another street or number with that town isn\'t it', [['12 Oak Ave', '12 Oak Street Rumson', 'Rumson'], ['14 Oak St', '12 Oak Street Rumson', 'Rumson'], ['12 Oak Hill', '12 Oak Street Rumson', 'Rumson'], ['12 Rumson Rd', '12 Rumson Rd', 'Rumson'], ['12 Oak Rd', '12 Rumson', 'Rumson']].map(a => A.names(...a)).join(), 'false,false,false,true,false');
check('one road and one saint, however they are written', [['123 Highway 35', '123 Route 35'], ['123 Rt. 35', '123 Hwy 35'], ['123 Rte 35 Wall', '123 Highway 35'], ['12 Saint James Pl', '12 St James Place'], ['12 St. James Pl', '12 Saint James Pl']].filter(([t, s]) => !A.names(t, s)).join('; '), '');
check('...and another road\'s number isn\'t it', [A.names('123 Highway 36', '123 Route 35'), A.names('123 Route 35', '123 Route 3'), A.names('12 Saint James Pl', '12 James Pl')].join(), 'false,false,false');
check('the same place, whatever its own street ends in', [A.names('🚧 12 Sample Way', '12 Sample Way'), A.names('12 Sample Way Madeup', '12 Sample Way'), A.names('12 Sample Way', '12 Sample St')].join(), 'true,true,false');
check('Gracie Sq is not Gracie Pl', A.same('1 Gracie Sq', '1 Gracie Pl'), false);

if (failures.length) {
  console.log(pass + ' passed, ' + failures.length + ' failed\n');
  failures.forEach(f => console.log('  FAIL ' + f));
  process.exit(1);
}
console.log(pass + ' passed');
