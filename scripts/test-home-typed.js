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
const X = (address, unit, town) => { const h = FR.homeTyped({ address, unit, town }); return [h.address, h.unit, h.town, h.extra]; };
const maybe = a => { const m = FR.homeTyped({ address: a }).maybe; return m ? [m.address, m.unit] : null; };

for (const a of ['1 Test St #12B', '1 Test St, #12B', '1 Test St - 12B', '1 Test St Apt 12B', '1 Test St, Apt. 12B', '1 Test St, Unit 12B', '1 Test St, Residence 12B', ' 1  Test St   #12B '])
  check('"' + a + '": the unit comes out of the address', T(a), ['1 Test St', '12B', '']);
check('a floor and a penthouse, as they are written', [T('1 Test St, 10th Floor'), T('1 Test St 10th Floor'), T('1 Test St, PHC'), T('1 Test St, Penthouse B')], [['1 Test St', '10th Floor', ''], ['1 Test St', '10th Floor', ''], ['1 Test St', 'PHC', ''], ['1 Test St', 'Penthouse B', '']]);
check('a town with no state after it is never moved by itself, even after a unit: it is named; the same as the box, it is only said twice', [X('12 Elm St, Unit 4, Brick'), X('12 Elm St, Unit 4, Brick', '', 'Wall'), T('12 Elm St, Unit 4, Brick', '', 'Brick'), X('12 Elm St Apt 2, Front')], [['12 Elm St, Unit 4, Brick', '', '', 'Brick'], ['12 Elm St, Unit 4, Brick', '', 'Wall', 'Brick'], ['12 Elm St', '4', 'Brick'], ['12 Elm St Apt 2, Front', '', '', 'Front']]);
check('more ways a unit is written, with no comma before it', ['1 Test St Ste 200', '1 Test St Suite 200', '1 Test St PH 2', '1 Test St Penthouse A', '1 Test St Penthouse', '1 Test St 2nd Floor'].map(a => T(a)),
  [['1 Test St', '200', ''], ['1 Test St', '200', ''], ['1 Test St', 'PH 2', ''], ['1 Test St', 'Penthouse A', ''], ['1 Test St', 'Penthouse', ''], ['1 Test St', '2nd Floor', '']]);
check('a numbered road is not a unit', ['15300 State Road 7', '1 State Rd 7', '500 County Road 520', '12 County Rd 516', '9 Ste Marie Rd', '10 Penthouse Ln'].map(a => T(a)[0] + '|' + T(a)[1] + '|' + maybe(a)),
  ['15300 State Road 7', '1 State Rd 7', '500 County Road 520', '12 County Rd 516', '9 Ste Marie Rd', '10 Penthouse Ln'].map(a => a + '||null'));
check('a street called Penthouse or Ph is a street', ['1 Old Penthouse Rd', '22 Ocean Ph Ct'].map(a => T(a)[0]), ['1 Old Penthouse Rd', '22 Ocean Ph Ct']);
check('a unit with a dash, or after a direction, is asked about', ['3000 S Ocean Blvd PH-A', '4001 N Ocean Blvd B-505', '15 Union Sq W 7', '120 Broadway 1201', '1 Test Plaza 48'].map(maybe),
  [['3000 S Ocean Blvd', 'PH-A'], ['4001 N Ocean Blvd', 'B-505'], ['15 Union Sq W', '7'], ['120 Broadway', '1201'], ['1 Test Plaza', '48']]);
check('the same unit in both boxes is one unit', T('1 Test St #12B', '12b'), ['1 Test St', '12b', '']);
check('a dash with no spaces after a street known by its letters', ['565 WEA-3G', '100 CPW-4A', '40 PAS-12'].map(a => T(a).slice(0, 2).join('|')), ['565 WEA|3G', '100 CPW|4A', '40 PAS|12']);
check('what a paste carries unseen, and emoji, go', [T('\u200E565 W\u200BEA \uD83C\uDFE0 - 3G\u200F').slice(0, 2), T('565 WEA', '3\u00ADG').slice(0, 2), FR.tidy('12 #3 \u00A0St')], [['565 WEA', '3G'], ['565 WEA', '3G'], '12 #3 St']);
check('two homes joined by "&" or "and": both asked about, never the last one alone', ['1 Test St 18 & 19E', '1 Test St 18 and 19E', '435 E57 18&19E', '12 Oak & Elm St', '200 E 57 and 58th'].map(maybe), [['1 Test St', '18 & 19E'], ['1 Test St', '18 and 19E'], ['435 E57', '18&19E'], null, null]);
check('a road\'s number typed with a #', [X('1500 Route #35', '', 'Wall'), T('1500 Route #35 #4'), T('1500 Hwy. # 35'), T('12 Elm St #35')], [['1500 Route 35', '', 'Wall', ''], ['1500 Route 35', '4', ''], ['1500 Hwy. 35', '', ''], ['12 Elm St', '35', '']]);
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
check('...and the same unit at the end of the address and in its box is one unit', [T('435 E57 12B', '12b'), T('435 E57 12B', '8F')], [['435 E57', '12b', ''], ['435 E57 12B', '8F', '']]);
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
check('two different towns: said, and nothing is changed', [twoT('12 Elm St, Rumson, NJ', '', 'Fair Haven'), twoT('12 Main St, Unit 2, Hoboken, NJ', '', 'Wall'), twoT('200 Water St, Brooklyn, NY', '', 'Queens'), twoT('12 Main St, Apt 4A, Astoria, Queens, NY', '', 'Brooklyn')],
  [['Rumson', '12 Elm St, Rumson, NJ', 'Fair Haven'], ['Hoboken', '12 Main St, Unit 2, Hoboken, NJ', 'Wall'], ['Brooklyn', '200 Water St, Brooklyn, NY', 'Queens'], ['Queens', '12 Main St, Apt 4A, Astoria, Queens, NY', 'Brooklyn']]);
check('...and none is said for the same town or none', [twoT('12 Elm St, Rumson, NJ', '', 'rumson')[0], twoT('12 Elm St, Rumson, NJ', '', '')[0], twoT('99 W13, New York, NY', '3G', '')[0]], ['', '', '']);
check('what else follows the street is named, never taken for a town, and nothing is moved or left out', [X('12 Main St, Astoria, Queens, NY'), X('12 Main St, Apt 4A, Williamsburg, Brooklyn, NY'), X('787 Ocean Ave, North Tower', '5B'), X('1200 S Ocean Blvd, North Tower, Boca Raton, FL 33432', '5B'), X('15 Central Park West, The Century', '12F'), X('100 Ocean Ave, Building 2', '4'), X('12 Main St, Hoboken', '2'), X('12 Elm St (House 1), Rumson, NJ')],
  [['12 Main St, Astoria, Queens, NY', '', '', 'Astoria'], ['12 Main St, Apt 4A, Williamsburg, Brooklyn, NY', '', '', 'Williamsburg'], ['787 Ocean Ave, North Tower', '5B', '', 'North Tower'], ['1200 S Ocean Blvd, North Tower, Boca Raton, FL 33432', '5B', '', 'North Tower'], ['15 Central Park West, The Century', '12F', '', 'The Century'], ['100 Ocean Ave, Building 2', '4', '', 'Building 2'], ['12 Main St, Hoboken', '2', '', 'Hoboken'], ['12 Elm St (House 1)', '', 'Rumson', '(House 1)']]);
check('...nor is part of a building, with a state after it or right after a unit', [X('787 Ocean Ave, North Tower, NJ 07030', '5B'), X('787 Ocean Ave, Unit 5B, The Pierre'), X('1 Test Rd, The Villages, FL')], [['787 Ocean Ave, North Tower, NJ 07030', '5B', '', 'North Tower'], ['787 Ocean Ave, Unit 5B, The Pierre', '', '', 'The Pierre'], ['1 Test Rd', '', 'The Villages', '']]);
check('...unless the Town box says the same', [X('12 Main St, Astoria, Queens, NY', '4A', 'Astoria'), X('12 Main St, Hoboken', '2', 'Hoboken')], [['12 Main St', '4A', 'Astoria', ''], ['12 Main St', '2', 'Hoboken', '']]);
check('a state or a zip on its own is never a town', [X('12 Elm St, NJ 07030'), X('12 Elm St, Unit 4, NJ 07030'), X('200 E Test Rd, 5B, FL 33432'), X('12 Elm St, Rumson 07760')], [['12 Elm St', '', '', ''], ['12 Elm St', '4', '', ''], ['200 E Test Rd', '5B', '', ''], ['12 Elm St, Rumson 07760', '', '', 'Rumson']]);
check('more than the town after the street, with the town in its box: named, never dropped', [X('12 Elm St, Brick - Unit 2', '', 'Brick'), X('12 Elm St, Brick, Rear', '', 'Brick'), X('207 Test Ct - Brick - 2', '', 'Brick'), X('619 Test Ave, Brielle - 1st', '', 'Brielle')].map(x => [x[1], x[3]]), [['', 'Brick - Unit 2'], ['', 'Rear'], ['', 'Brick - 2'], ['', 'Brielle - 1st']]);
const M = (address, unit) => { const h = FR.homeTyped({ address, unit }); return [h.extra, h.mixed, h.maybe && h.maybe.unit]; };
check('a unit beside words with no place is asked about for a folder too; without a unit it is not', [M('99 West End Ave, Apt 3G, The Aldyn'), M('99 West End Ave, The Aldyn', '3G'), M('99 West End Ave, The Aldyn')], [['The Aldyn', true, null], ['The Aldyn', true, null], ['The Aldyn', false, null]]);
check('a last word that may be a unit is asked about only when the rest is a street', [M('787 Ocean Ave, North Tower 5B'), M('301 W 57th St, 45 A')], [['North Tower 5B', true, null], ['45 A', false, '45A']]);
check('"NY, NY" is a city and a state, not a town', T('99 West End Avenue, NY, NY 10024', '3G'), ['99 West End Avenue', '3G', '']);
{ // every word typed has its place, comes off as the city, state or zip, or is named
  const words = t => String(t || '').toLowerCase().match(/[a-z0-9]+/g) || [], OFF = /^(?:new|york|ny|nj|fl|manhattan|usa|united|states|jersey|florida|\d{5}|apt|unit|residence)$/, lost = [];
  for (const a of ['12 Main St', '31-10 Test Ave', '15 Central Park West', '99 W13']) for (const b of ['', ', Apt 4A', ' #4A', ', PHB', ' 4A', ', 10th Floor']) for (const c of ['', ', North Tower', ', Astoria', ', Brick - Unit 2', ' - Brick - 2', ', Brick, Rear', ', Building 2']) for (const d of ['', ', New York, NY 10022', ', Brooklyn, NY 11201', ', Rumson, NJ 07760', ' 07760', ', NJ']) for (const u of ['', '4A']) for (const t of ['', 'Brick', 'Rumson']) {
    const h = FR.homeTyped({ address: a + b + c + d, unit: u, town: t }); if (h.clash || h.townClash || h.maybe || h.extra) continue;
    const have = words([h.address, h.unit, h.town].join(' ')); if (words(a + b + c + d).some(w => have.indexOf(w) === -1 && !OFF.test(w))) lost.push([a + b + c + d, u, t]);
  }
  check('no word typed is ever dropped without a word about it', lost.slice(0, 3), []);
}
check('a unit written apart from its letter is one unit', [T('205 Third Ave Apt 12 A'), T('205 Third Ave Unit 4 F'), T('205 Third Ave, Apt 4 F, New York, NY'), T('21 E 61st St Apt PH B')], [['205 Third Ave', '12A', ''], ['205 Third Ave', '4F', ''], ['205 Third Ave', '4F', ''], ['21 E 61st St', 'PHB', '']]);
check('a unit\'s or a state\'s word left in the street is asked about, for a folder too', [M('30 E 85th St Maisonette A'), M('12 Elm St Rumson NJ 07760')], [['Maisonette A', true, null], ['Rumson NJ 07760', true, null]]);
check('...and a street\'s own name is not', [M('12 Phillips St'), M('1 Unity Pl'), M('100 Floral Ave'), M('12 Elm St Garden Apt')], [['', false, null], ['', false, null], ['', false, null], ['', false, 'Garden Apt']]);
check('the Unit box: a unit\'s own word comes off', [T('99 W13', 'Unit A'), T('99 W13', '#c'), T('99 W13', 'Apt 3G'), T('99 W13', 'No. 4')], [['99 W13', 'A', ''], ['99 W13', 'C', ''], ['99 W13', '3G', ''], ['99 W13', '4', '']]);
// what is read must surely be a street and a unit, or the page asks once: so a way of typing nobody thought of is a question, never a wrong home
const U = (address, unit, town) => { const h = FR.homeTyped({ address, unit, town, type: 'resale' }); return h.extra || h.maybe ? 'asked' : FR.unsure(h.address, h.unit); };
check('a city run into the street or the unit, with no comma, is asked about', ['235 E 55th St, Apt 4A New York, NY 10022', '235 E 55th St, #4A NY', '12 Elm St, Unit 2 Red Bank, NJ 07701', '200 E Palmetto Park Rd, Apt 504 Boca Raton 33432', '235 E 55th St New York, NY 10022', '12 Elm St Rumson, NJ 07760', '200 SE 5th Avenue Delray Beach, FL 33483', '235 E 55th St Sutton Place', '12 Elm St Locust Point'].map(a => U(a)), ['unit', 'unit', 'unit', 'unit', 'street', 'street', 'street', 'street', 'street']);
check('...and a unit left in the street', ['12 E 10th St Townhouse', '12 E 10th St TH-1', '235 E 55th St Apt4A', '235 E 55th St 4A 4B', '1 Main'].map(a => U(a)), ['street', 'street', 'street', 'asked', 'street']);
check('streets as the team writes them are not asked about', ['153 E57', '99 W13', '176 E 71', '200 E 57th', '1150 Fifth', '1050 Park', '565 WEA', '40 PAS', '225 CPW', '15 Central Park West', '404 Park Ave South', '15 Hudson Yards', '225 Avenue U', '1 Avenue of the Americas', '555 Broadway', '1 St Marks Pl', '250 Court St', '31-10 30th St', '12 1/2 Elm St', '483 Locust Point Rd', '15300 State Road 7', '123 Route 35 N', '1200 S Ocean Blvd', '801 Bond Way', '12 Elm St.', '200 E Boca Raton Rd', '12/14 Ocean Dr'].filter(a => U(a)), []);
check('nor units', ['3G', 'PHA', 'PH 2', 'PH-2', 'TH1', '12', '1204', 'B', 'B508', '18/19E', '18-19E', '10th Floor', '2nd', 'Penthouse A', 'Townhouse', 'Garden', '5C East', '10FL', 'PH North'].filter(u => U('153 E57', u)), []);
check('a unit run into the town is never the town: it is asked about', ['435 E57, PH New York, NY 10022', '435 E57, B New York, NY', '435 E57, Penthouse New York, NY', '435 E57, PH - New York, NY', '12 Elm St, Garden Rumson, NJ', '12 Elm St, Rear Rumson, NJ 07760', '12 Elm St, Rear, NJ', '435 E57, Front, NY', '435 E57, PH-New York, NY', '200 E Boca Raton Rd, PH Boca Raton, FL 33432'].map(a => X(a)).filter(x => x[2] || !x[3]), []);
check('...and a town that only begins like one is a town', ['Garden City, NY', 'St Augustine, FL', 'N Bergen, NJ', 'W Palm Beach, FL', 'Upper Saddle River, NJ', 'Ho-Ho-Kus, NJ', 'Phillipsburg, NJ', 'Fair Haven, NJ', 'Point Pleasant Beach, NJ', 'Delray Beach, FL', 'Long Island City, NY'].map(t => T('12 Elm St, ' + t)[2]), ['Garden City', 'St Augustine', 'N Bergen', 'W Palm Beach', 'Upper Saddle River', 'Ho-Ho-Kus', 'Phillipsburg', 'Fair Haven', 'Point Pleasant Beach', 'Delray Beach', 'Long Island City']);
check('Yes to a side unit leaves no "Apt" or "#" in the street', ['435 E57 Apt 5C East', '435 E57 # 5C East'].map(address => { const m = FR.homeTyped({ address }).maybe; return m && [m.address, m.unit]; }), [['435 E57', '5C East'], ['435 E57', '5C East']]);
check('more that is not surely a street', ['435 E57 Sutton Place', '7 Broadway Locust Point', '1201 - 435 E57', '435 Central Park West Sutton Place', '435 Central Park West 4A Sutton Place', '435 Fifth Sutton Place', '435 Park 4A Sutton Place', '435 Avenue U Sutton Place', '435 E 7 Sutton Place', '435 E57 Penthouse NY'].map(a => U(a)), ['street', 'street', 'street', 'street', 'street', 'street', 'street', 'street', 'street', 'unit']);
check('...and the same streets on their own are', ['153 E57 St', '153 E57th Street', '7 Broadway', '555 W Broadway', '20 Broadway N', '12 Park Pl', '12 Madison Sq', '1 Sutton Pl', '1 Sutton Pl South', '12 Fifth St'].filter(a => U(a)), []);
check('a dash after a street\'s side', T('200 Park Ave S-PHA'), ['200 Park Ave S', 'PHA', '']);
/* addresses put together from parts we know, with every dash, comma and state between them: whatever passes with no question must come back as exactly
   those parts. This is what finds a way of typing nobody listed */
{
  const A = require('../assets/js/address-aliases.js'), wrong = []; let passed = 0;
  const STREETS = ['E57', 'E 55th St', 'Elm St', 'S Ocean Blvd', 'Central Park West', 'Fifth', 'Park Ave South', 'Avenue U', 'Broadway', 'Route 35', 'Locust Point Rd', 'Grand Concourse', 'Sutton Pl South'];
  const UNITS = [['', ''], ['4A', '4A'], ['Apt 4A', '4A'], ['#4A', '4A'], ['PH', 'PH'], ['PH A', 'PHA'], ['Penthouse', 'PENTHOUSE'], ['B', 'B'], ['10th Floor', '10TH FLOOR'], ['5C East', '5C EAST'], ['Rear', 'REAR'], ['TH-1', 'TH1'], ['Floor 2', null]];
  const TOWNS = [['', ''], ['New York', ''], ['Brooklyn', 'Brooklyn'], ['Red Bank', 'Red Bank'], ['Boca Raton', 'Boca Raton'], ['Sutton Place', 'Sutton Place'], ['North Tower', null]];
  const GAPS = [', ', ' ', ' - ', '-', '\u2014'];
  for (const no of ['435', '31-10']) for (const s of STREETS) for (const [u, key] of UNITS) for (const g1 of u ? GAPS : ['']) for (const [t, town] of TOWNS) for (const g2 of t ? GAPS : ['']) for (const e of ['', ', NY 10022', ' NY', ', NJ 07760', ', FL']) {
    const typed = no + ' ' + s + (u ? g1 + u : '') + (t ? g2 + t : '') + e, h = FR.homeTyped({ address: typed, type: 'resale' });
    if (h.clash || h.townClash || h.maybe || h.extra || !FR.readsBack(h) || FR.unsure(h.address, h.unit)) continue;
    passed++;
    if (h.address !== no + ' ' + s || A.unitKey(h.unit) !== A.unitKey(key) || (h.town !== town && !(t === 'New York' && h.town === t && !/NY/.test(e)))) wrong.push([typed, h.address, h.unit, h.town]);
  }
  check('no address made from known parts passes as anything else', [wrong.slice(0, 5), passed > 5000], [[], true]);
}
check('a dash of any length, with its spaces or without', [T('235 E 55th St \u2013 4A'), T('235 E 55th St\u20144A'), T('235 E 55th St-Apt 4A'), T('235 E 55th St-4A'), T('235 E55-4A'), T('31-10 Test Ave'), T('31\u201310 Test Ave')], [['235 E 55th St', '4A', ''], ['235 E 55th St', '4A', ''], ['235 E 55th St', '4A', ''], ['235 E 55th St', '4A', ''], ['235 E55', '4A', ''], ['31-10 Test Ave', '', ''], ['31-10 Test Ave', '', '']]);
check('the market an address says it is in', ['12 Elm St, Hoboken, NJ 07030', '153 E57, New York, NY', '1 Test Rd, Boca Raton, Florida 33432', '12 Test Ave, Brooklyn', '12 Elm St'].map(address => FR.homeTyped({ address }).state), ['NJ', 'NYC', 'FL', 'NYC', '']);
check('a state with dots is a state', T('12 Elm St, Rumson, N.J.'), ['12 Elm St', '', 'Rumson']);
{ const R = type => { const h = FR.homeTyped({ address: '99 W13 - 3G (Rental)', type }); return [h.address, h.unit, h.extra, h.mixed]; };
  check('"(Rental)", as Asana names one: read when the type is a rental, asked about when it is not', [R('rental'), R('resale')], [['99 W13', '3G', '', false], ['99 W13 - 3G (Rental)', '', '3G (Rental)', true]]); }
check('the words about it: a rental, a unit or a town, and a house is told apart from any other brackets', [FR.extraSay('3G (Rental)'), FR.extraSay('Rumson', true), FR.extraSay('Rear'), FR.isHouse('(House 1)'), FR.isHouse('(3G)')], ['The address says Rental. Choose Rental, or take (Rental) out.', 'Only the street goes in the address, and Rumson isn\'t part of it. If it\'s the unit, put it in the Unit box. If it\'s the town, put it in the Town box. If not, take it out.', 'Asana wouldn\'t read Rear as a unit. If it has no other name, ask Matt.', true, false]);
check('read twice, it reads the same', ['12 Main St, Astoria, Queens, NY', '787 Ocean Ave, North Tower', '12 Elm St, Unit 4, Brick', '12 Elm St, Rumson, NJ', '99 W13 #3G, New York, NY'].filter(a => { const x = X(a), y = X(x[0], x[1], x[2]); return JSON.stringify(x) !== JSON.stringify(y); }), []);
check('an address that holds more than its street does not read back', [FR.readsBack({ address: '12 Main St, Oakhurst', unit: '', town: 'Ocean Township' }), FR.readsBack({ address: '12 Main St (House 1)', unit: '', town: 'Wall' }), FR.readsBack({ address: '12 Main St', unit: '', town: 'Astoria' })], [false, false, true]);
check('a borough that is not Manhattan stays the town', [T('200 Water St, Brooklyn, NY 11201'), T('200 Water St, Apt 5, Brooklyn, NY 11201'), T('200 Test St, the bronx NY'), T('200 Test Ave, Staten Island, NY', '4')], [['200 Water St', '', 'Brooklyn'], ['200 Water St', '5', 'Brooklyn'], ['200 Test St', '', 'Bronx'], ['200 Test Ave', '4', 'Staten Island']]);
check('...and a unit right before the state is the unit, never the town', [T('200 E Test Rd, Unit B, FL 33432'), T('250 East 99th Street, PHB, NY 10029'), T('435 E57, PH, NY'), T('12 Elm St, Garden, NJ', '', 'Wall'), T('99 W13, Penthouse B, NY')].map(x => x.slice(1).join('|')), ['B|', 'PHB|', 'PH|', 'Garden|Wall', 'Penthouse B|']);
check('a small letter is a unit', [T('12 Main St', 'b'), FR.readsBack(FR.homeTyped({ address: '12 Main St', unit: 'b' }))], [['12 Main St', 'B', ''], true]);
check('...and a comma that is no city is left alone', T('12 Elm St, Brick'), ['12 Elm St, Brick', '', '']);
check('nothing typed', T('', '', ''), ['', '', '']);

failures.forEach(f => console.log('FAIL ' + f));
console.log(pass + ' passed, ' + failures.length + ' failed');
process.exit(failures.length ? 1 : 0);
