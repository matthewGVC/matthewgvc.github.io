/* May it be one we have already? (assets/js/near-home.js.) Each way of typing an address that got past the exact checks, as the audits of 2027-01-01 and 2027-01-02 found them,
   and what must never be asked about. Nothing is read or written. node scripts/test-near-home.js */
'use strict';
const N = require('../assets/js/near-home.js'), FR = require('../assets/js/folder-request.js'), DS = require('../assets/js/dev-start.js'), GP = require('../assets/js/places.js'), MK = require('../assets/js/markets.js');
let pass = 0; const bad = [];
const check = (name, got, want) => { const g = JSON.stringify(got), w = JSON.stringify(want); if (g === w) pass++; else bad.push(name + '\n      expected ' + w + '\n      got      ' + g); };
const o = (market, more) => Object.assign({ market, state: MK.get(market).name, readings: FR.readings, streetsOf: DS.streetsOf, sameTown: GP.sameTown }, more);
const home = w => typeof w === 'string' ? { address: w } : w;
const P = (market, address, unit, city) => ({ id: 'p1', slug: 'p1', label: address + (unit ? ' - ' + unit : ''), stage: 'Live', side: 'list', market, core: { address, unit, city } });
const T = name => ({ gid: '1', name, property_id: null, pitch_id: null, ignored: false });
/* 'known': the exact check has it; 'asks': this does; 'missed': neither */
const listing = (market, p, w) => N.exact(home(w), p, FR.readings) ? 'known' : N.found(home(w), { props: [p] }, o(market)).length ? 'asks' : 'missed';

/* ---------- a listing we have, typed every way the audits tried: known or asked about, never missed ---------- */
const HAVE = [
  ['NYC', ['565 West End Avenue', '3G'], ['565 WEA - 3G', '565 wea 3g', '565 W End Ave 3G', '565 West End Ave, Apt 3G, New York, NY 10024', '565 West End Avenue Unit 3-G', { address: '565 West End', unit: '3G' }, { address: '565 WestEnd Avenue', unit: '3G' }, { address: '565 West End Avenue Apt 3G', unit: '3G' }, { address: 'Five Sixty Five West End Ave', unit: '3G' }, { address: '565 West End Ave', unit: 'Third Floor G' }]],
  ['NYC', ['401 East 89th Street', '18-19E'], ['401 E89 - 18/19E', '401 East 89th St 18 & 19E', '401 East Eighty-Ninth Street 18-19E', { address: '401 E89', unit: '18E/19E' }, { address: '401 E89', unit: '18E-19E' }, { address: '401 E89', unit: '18E & 19E' }, { address: '401 E89', unit: '18/19 E' }, { address: '401 E89', unit: '18 19E' }, { address: '401 E89', unit: '18E' }, { address: '401 E89', unit: '19E' }]],
  ['NYC', ['435 E57', 'PHA'], ['435 East 57th Street PH A', '435 East 57th Street, Penthouse A', '435 East Fifty-Seventh Street PHA', { address: '435 E57', unit: 'P.H. A' }, { address: '435 East 57', unit: 'Pent House A' }, { address: '435 East 57th', unit: 'A Penthouse' }, { address: '435 East 57th', unit: 'PH/A' }, { address: '435 East 57th', unit: 'PH' }]],
  ['NYC', ['235 East 80th Street', 'TH'], ['235 E80 Townhouse', '235 East 80th Street, Town House', { address: '235 E 80', unit: 'Town-House' }]],
  ['NYC', ['52 East 4th Street', '10FL'], ['52 East Fourth Street 10th Floor', { address: '52 E4', unit: '10' }, { address: '52 E4', unit: 'Floor 10' }, { address: '52 E4', unit: 'Tenth Floor' }]],
  ['NYC', ['1400 Avenue of the Americas', '4A'], ['1400 6th Ave 4A', '1400 Sixth Avenue #4A', '1400 Ave of Americas 4A']],
  ['NYC', ['404 Park Avenue South', '8B'], ['404 PAS 8B', '404 Park Ave So #8B', '404 Park South 8B']],
  ['NJ', ['18 Clay Court', null, 'Red Bank'], ['18 Clay', '18 Clay Court Red Bank', '18 Clay Ct Red Bank NJ 07701', '18 Clay Court, Red Bank 07701', { address: '18 Clay Ct', town: 'Redbank' }, { address: '18 Clay Ct.', town: 'Red Bank', unit: 'House' }, { address: '18 Caly Ct', town: 'Red Bank' }]],
  ['NJ', ['1200 Route 35', null, 'Wall Township'], ['1200 Rt 35', '1200 Highway 35', '1200 NJ-35', '1200 State Route 35', '1200 Route #35', '1200 Route 35 South', '1200 Route 35S', '1200 US Highway 35', '1200 New Jersey 35', '1200 New Jersey Route 35', '1200 NJ State Highway 35', '1200 Hiway 35', '1200 RT35', '1200 Route Thirty Five'].map(address => ({ address, town: 'Wall' }))],
  ['NJ', ['12 Saint James Place', null, 'Atlantic Highlands'], ['12 St James Pl', '12 St. James Place', { address: '12 St James', town: 'Atl Highlands' }]],
  ['NJ', ['7 Mountain Way', null, 'Mount Laurel'], [{ address: '7 Mountain Wy', town: 'Mt Laurel' }, { address: '7 Mtn Way', town: 'Mt. Laurel' }]],
  ['NJ', ['15 Main St', '2', 'Asbury Park'], ['15 Main St Unit 2', '15 Main St #2', '15 Main St - 2', '15 Main St, 2', '15 Main St 2']],
  ['FL', ['200 E Boca Raton Rd', 'E', 'Boca Raton'], ['200 E Boca Raton Rd E', '200 East Boca Raton Road E', '200 E. Boca Raton Rd., Residence E, Boca Raton, FL 33432'].concat(['Residence E', 'Res. E', 'Villa E', 'TH E'].map(unit => ({ address: '200 E Boca Raton Rd', unit })), [{ address: '200 East Boca Raton', unit: 'E' }])],
  ['FL', ['200 E Boca Raton Rd', 'B', 'Boca Raton'], ['200 E Boca Raton Rd B', '200 East Boca Raton Road B']],
  ['FL', ['102 SE 5th Ave', '8', 'Delray Beach'], [{ address: '102 Southeast Fifth Avenue', unit: '8' }, '102 S.E. 5th Ave #8', { address: '102 SE5th Ave', unit: '8' }, { address: '102 SE 5 Av', unit: '08' }, { address: '102 SE 5th Ave', unit: 'Unit No. 8' }]],
  ['FL', ['3000 S Ocean Blvd', '503', 'Highland Beach'], ['3000 S Ocean Blvd Apt 503', { address: '3000 S Ocean', unit: '503' }, { address: '3000 S Ocean Blvd', unit: '5-03' }]],
  ['FL', ['900 A1A', '2', 'Delray Beach'], ['900 N A1A', '900 Route A1A', '900 State Road A1A', '900 A-1-A', '900 Highway A1A'].map(address => ({ address, unit: '2' }))]
];
HAVE.forEach(([m, h, ways]) => ways.forEach(w => check(h[0] + ' ' + (h[1] || '') + ' typed ' + JSON.stringify(w), listing(m, P(m, h[0], h[1], h[2]), w) !== 'missed', true)));

/* ---------- a task made by hand ---------- */
const task = (market, name, w, more) => N.exact(home(w), { address: name }, FR.readings) && /^\d/.test(name) ? 'known' : N.found(home(w), { tasks: [Object.assign(T(name), more)] }, o(market)).length ? 'asks' : 'missed';
const WEA = { address: '565 WEA', unit: '3G' };
['🏠 565 WEA - 3G', 'Smith - 565 WEA 3G', '565 West End Avenue, Apartment 3G, New York, NY', '565 WEA-3G'].forEach(n => check('the task "' + n + '"', task('NYC', n, WEA) !== 'missed', true));
check('the task "401 East 89th St - 18E/19E"', task('NYC', '401 East 89th St - 18E/19E', { address: '401 E89', unit: '18-19E' }), 'asks');
check('the task "18 Clay Ct Red Bank"', task('NJ', '18 Clay Ct Red Bank', { address: '18 Clay Ct', town: 'Red Bank' }), 'asks');
check('the task "1200 New Jersey Route 35"', task('NJ', '1200 New Jersey Route 35', { address: '1200 Route 35', town: 'Wall Township' }) !== 'missed', true);
['12, 14 Oak St', '12+14 Oak St', '12A-14 Oak St', '12-14 Oak St', '12 & 14 Oak St'].forEach(n => ['12 Oak St', '14 Oak St'].forEach(a => check('the task "' + n + '" and ' + a, task('NJ', n, a) !== 'missed', true)));
check('a task of another state, a buyer\'s, one told to be ignored, a [Duplicate] and one that is a listing here are left out', [{ state: 'Florida' }, { side: 'Buy Side' }, { side: 'Tenant' }, { ignored: true }, { name: '[Duplicate] 565 WEA - 3G' }, { property_id: 'x' }, { pitch_id: 'x' }].map(x => task('NYC', '🏠 565 WEA - 3G', WEA, x)), Array(7).fill('missed'));

/* ---------- a development ---------- */
const dev = { id: 'd1', slug: 'd1', label: '12 Sample St', market: 'NJ', status: 'active', facts: { kind: 'sfh', address: '12 Sample St', town: 'Red Bank' } }, asDev = (address, d, more) => N.found({ address, town: 'Red Bank' }, d || { devs: [dev] }, o('NJ', Object.assign({ dev: true }, more))).length;
['12 Sample St Red Bank', '12 Sample St NJ', '12 Sample Street Red Bank NJ', '12 Sample St Lot 2', '12 Sample St House 2', '12 Sampel St', 'Twelve Sample St'].forEach(a => check('the development 12 Sample St, started again as ' + a, asDev(a), 1));
check('its own page isn\'t asked about', asDev('12 Sample St', null, { own: 'd1' }), 0);
check('a pipeline line, and one that has a development already', [asDev('12 Sample St', { lines: [{ asana_gid: '5', name: '12 Sampel Street', state: 'NJ' }] }), asDev('12 Sample St', { lines: [{ asana_gid: '5', name: '12 Sampel Street', state: 'NJ', dev_project_id: 'd' }] })], [1, 0]);

/* ---------- units beside each other in a building's folder ---------- */
[['3G Smith', '3G', true], ['3G - Smith', '3G', true], ['3G (rental 2025)', '3G', true], ['18 19E', '18E/19E', true], ['10FL', '10', true], ['PH', 'PHA', true], ['3G', '3H', false], ['13G', '3G', false], ['PHA', 'PHB', false], ['12B Smith', '2B', false]].forEach(([a, b, w]) => check('the folder "' + a + '" for ' + b, N.unitNear(a, b), w));

/* ---------- quiet ---------- */
[['NYC', ['565 West End Avenue', '3G'], { address: '565 WEA', unit: '4G' }], ['NYC', ['1150 Fifth Avenue', '12B'], { address: '1150 5th Ave', unit: '3A' }], ['NYC', ['200 E57', '4A'], { address: '200 E58', unit: '9C' }], ['NJ', ['12 Oak St', null, 'Rumson'], { address: '12 Elm St', town: 'Rumson' }], ['NJ', ['12 Oak St', null, 'Rumson'], { address: '14 Oak St', town: 'Rumson' }],
  ['FL', ['200 E Boca Raton Rd', 'B', 'Boca Raton'], { address: '200 E Boca Raton Rd', unit: 'C' }], ['NJ', ['304 Union Ln', 'House 1', 'Brielle'], { address: '304 Union Ln', unit: 'House 2' }]].forEach(([m, h, w]) => check('not asked: ' + h.join(' ') + ' and ' + JSON.stringify(w), listing(m, P(m, h[0], h[1], h[2]), w), 'missed'));
check('our own purchase and another state\'s listing are left out', [Object.assign(P('NJ', '18 Clay Court'), { side: 'buy' }), P('FL', '18 Clay Court')].map(p => listing('NJ', p, '18 Clay Ct Red Bank')), ['missed', 'missed']);

/* ---------- the answers ---------- */
const rows = N.found({ address: '18 Clay Ct Red Bank' }, { props: [P('NJ', '18 Clay Court')], tasks: [T('Test - 18 Clay Ct')] }, o('NJ'));
check('an answer settles the one it names, and no other', [rows.length, N.left(rows, ['listing:p1']).map(r => r.key), N.left(rows, rows.map(r => r.key.toUpperCase().replace(/^[A-Z]+/, x => x.toLowerCase()))).length], [2, ['task:1'], 0]);
check('what isn\'t an answer is never kept', N.answers(['listing:a', 'listing:a', 'x:1', 'listing:', null, 5, 'folder:GVC - New York/a']), ['listing:a', 'folder:GVC - New York/a']);
check('what the app says names it and says nothing was made', N.say(rows), 'This may be here already: 18 Clay Court, a listing; Test - 18 Clay Ct, a task in Asana. Nothing was made. If yours is a different one, say so on the page and start it again.');

if (bad.length) { console.log(pass + ' passed, ' + bad.length + ' failed\n'); bad.forEach(b => console.log('  FAIL ' + b)); process.exit(1); }
console.log(pass + ' passed');
