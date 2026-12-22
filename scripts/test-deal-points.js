/* node scripts/test-deal-points.js: where a closed deal is (helper/deals/points.js) and the map's sums (assets/js/track-map.js).
   No request leaves this test: the address services are fakes. The streets are real ones only where the map's own outlines are needed. */
'use strict';
const P = require('../helper/deals/points.js'), M = require('../assets/js/track-map.js'), DATA = require('../assets/js/deal-map-data.js');
let pass = 0, fail = 0;
const check = (name, got, want) => { if (JSON.stringify(got) === JSON.stringify(want)) pass++; else { fail++; console.log('FAIL ' + name + '\n      expected ' + JSON.stringify(want) + '\n      got      ' + JSON.stringify(got)); } };
const deal = (market, address, unit, town, zip, more) => Object.assign({ market, state: 'closed', kind: 'sale', address, unit, town, zip }, more);
const hit = (no, street, borough, zip, lat, lng, bbl) => ({ properties: { housenumber: no, street, borough, postalcode: zip, addendum: { pad: { bbl } } }, geometry: { coordinates: [lng, lat] } });
const census = rows => rows.map(r => r.map(c => '"' + c + '"').join(',')).join('\n');

(async () => {
  /* what is asked */
  const asks = P.wanted([deal('NYC', '12 East 70th Street', '4A', 'New York', '10021'), deal('NYC', '12 E 70th St', '5B', 'New York', '10021'), deal('NYC', '14 East 70th Street', '1', 'New York', '10021'), deal('NYC', '14 East 70th Street', '2', 'New York', '10028'),
    deal('NJ', '7 Sample Way', null, 'Red Bank', '07701'), deal('NYC', '99 Secret Street', '1', 'New York', '10021', { state: 'contract' })]);
  check('one ask an address, however it is spelled; a deal under contract is never asked about; two zips for one address settle nothing', asks.map(a => [a.market, a.town, a.zip]), [['NYC', 'New York', '10021'], ['NYC', 'New York', ''], ['NJ', 'Red Bank', '07701']]);
  check('no unit, name, price or date is in an ask', [...new Set(asks.flatMap(a => Object.keys(a)))].sort(), ['address', 'flat', 'key', 'market', 'mixed', 'town', 'zip']);
  const sent = ['12 East 70th Street Apt 4A', '12 East 70th Street 4A', '12 East 70th Street - 4A', '12 East 70th Street PH', '12 East 70th Street (Jane Sample)', '12 East 70th Street Jane Sample', '12 Broadway 4A', 'Sample House', '929 Park TH', '929 Park Maisonette', '350 E 82 Duplex', '929 Park Rear', '12 Main/4B', '12 Main Street/4B', '929 Park Sample', '176 E71 Sample', '12 Sample Family', '12 Highway 35 Unit 4', '12 Highway 35 Sample'];
  check('an address with anything left over is never sent', sent.filter(P.onlyStreet), []);
  const plain = ['12 East 70th Street', '929 Park', '176 E71', '565 WEA', '401 E 89', '180 Park Row', '27 North Moore', '68-61 Yellowstone', '1 Sutton Place South', '25 Central Park West', '106 CPS', '10 Avenue A', '7 Route 35', '30 Broadway', '6 St Johns Place', '45 Highway 35', '1 Highway 36 East', '45 Rt. 36', '12 Ave. A', '200 Central Park South', '160 Prospect Park West', '1 Gramercy Park', '50 Gramercy Park North', '15 Hudson Yards', '1 Battery Park', '45 Stuyvesant Oval', '1 MacDougal Alley', '8 Sunset Key', '1290 Avenue of the Americas', '12 1/2 Sample Street', '336 W23', '52 Phyllis Ln.'];
  check('...and a plain one is, however the team writes it', plain.filter(a => !P.onlyStreet(a)), []);

  /* New York */
  const ask = { market: 'NYC', address: '12 East 70th Street', town: 'New York', zip: '10021', flat: true };
  const here = hit('12', 'EAST 70 STREET', 'Manhattan', '10021', 40.77, -73.965, '1013840001');
  check('New York: the same number and street is placed, with the service\'s own zip', P.pickNyc(ask, [here]), { status: 'placed', lat: 40.77, lng: -73.965, zip: '10021', boro: 'Manhattan' });
  check('...another number, another street or a point outside the city is not it', [[hit('14', 'EAST 70 STREET', 'Manhattan', '10021', 40.77, -73.96)], [hit('12', 'EAST 71 STREET', 'Manhattan', '10021', 40.77, -73.96)], [hit('12', 'EAST 70 STREET', 'Manhattan', '10021', 42.77, -73.96)], []].map(f => P.pickNyc(ask, f).status), ['none', 'none', 'none', 'none']);
  const a2 = { market: 'NYC', address: '10 Clinton Street', town: 'New York', zip: '', flat: true }, two = [hit('10', 'CLINTON STREET', 'Manhattan', '10002', 40.72, -73.98, '1000000001'), hit('10', 'CLINTON STREET', 'Brooklyn', '11201', 40.69, -73.99, '3000000001')];
  check('an address two boroughs have is not guessed; a zip settles it', [P.pickNyc(a2, two).status, P.pickNyc(Object.assign({}, a2, { zip: '11201' }), two).lat], ['unsure', 40.69]);
  check('...or the one building of the two that is a co-op or condo, when an apartment was sold; a building with no record settles nothing', [P.pickNyc(a2, two, { 1000000001: 'C1', 3000000001: 'D4' }).lat, P.pickNyc(a2, two, { 3000000001: 'D4' }).status, P.pickNyc(a2, two, { 1000000001: 'C6', 3000000001: 'D4' }).status], [40.69, 'unsure', 'unsure']);
  const pair = P.wanted([deal('NYC', '10 Clinton Street', null, 'New York', '11201'), deal('NYC', '10 Clinton Street', '3B', 'New York', '10002')])[0];
  check('one address sold in two boroughs is two buildings: no point, whatever the buildings are', [pair.mixed, P.pickNyc(pair, two).status, P.pickNyc(pair, two, { 1000000001: 'C6', 3000000001: 'B1' }).status], [true, 'unsure', 'unsure']);
  check('a wrong zip in the right borough does not lose the only such address; one from another borough does', [P.pickNyc(Object.assign({}, ask, { zip: '10028' }), [here]).status, P.pickNyc(Object.assign({}, ask, { zip: '11201' }), [here]).status], ['placed', 'none']);

  /* New Jersey and Florida */
  const nj = { market: 'NJ', address: '483 Locust Point Road', town: 'Middletown', zip: '07748' }, found = { how: 'Match', exact: true, street: '483 LOCUST POINT RD', town: 'RUMSON', zip: '07760', lat: 40.39161, lng: -74.02174 };
  check('New Jersey: another town and another zip is not taken as asked', P.pickCensus(nj, found), { status: 'none' });
  check('...asked with neither, it counts when the point is inside the town on record, and brings the right zip', P.pickInTown(nj, found), { status: 'placed', lat: 40.39161, lng: -74.02174, zip: '07760' });
  check('...and not in another town, on a near match, a tie, another street, or with no town on record', [P.pickInTown(Object.assign({}, nj, { town: 'Brick' }), found), P.pickInTown(nj, Object.assign({}, found, { exact: false })), P.pickInTown(nj, Object.assign({}, found, { how: 'Tie' })), P.pickInTown(nj, Object.assign({}, found, { street: '483 LOCUST AVE' })), P.pickInTown(Object.assign({}, nj, { town: '' }), found)].map(x => x.status), Array(5).fill('none'));

  /* a run */
  const calls = [], reply = (body, json) => ({ ok: true, text: async () => body, json: async () => json });
  const fake = async (url, o) => {
    if (/geosearch/.test(url)) { calls.push(['nyc', decodeURIComponent(url)]); return reply('', { features: [here] }); }
    const csv = await o.body.get('addressFile').text(); calls.push(['census', csv]);
    return calls.filter(c => c[0] === 'census').length % 2 ? reply(census([['0', 'x', 'No_Match'], ['1', 'x', 'Match', 'Exact', '7 SAMPLE WAY, RED BANK, NJ, 07701', '-74.06,40.35', '1', 'L']])) : reply(census([['0', 'x', 'Match', 'Exact', '483 LOCUST POINT RD, RUMSON, NJ, 07760', '-74.02174,40.39161', '1', 'R']]));
  };
  const rows = [deal('NYC', '12 East 70th Street', '4A', 'New York', '10021'), deal('NJ', '483 Locust Point Road', null, 'Middletown', '07748'), deal('NJ', '7 Sample Way', null, 'Red Bank', '07701')];
  const db = (stored, fixes) => ({ saved: [], select: async t => (t === 'deal_address_fixes' ? fixes || [] : stored), rpc: async function (n, a) { this.saved.push([n, a]); } });
  let c = db([]), r = await P.topUp({ client: c, rows, max: 25, fetch: fake, gap: 0 });
  check('a run looks up what is new and saves it in one call, with every address a closed deal has', [r, c.saved.length, c.saved[0][0], c.saved[0][1].rows.map(p => [p.status, p.zip]), c.saved[0][1].keys.length], [{ asked: 3, byHand: 0, placed: 3, off: 0, left: 0, failed: null }, 1, 'save_deal_points', [['placed', '10021'], ['placed', '07760'], ['placed', '07701']], 3]);
  check('the unit is never sent', calls.some(x => /4A/i.test(x[1])), false);
  const stored = c.saved[0][1].rows.map(p => ({ key: p.key, status: p.status, live: true })); calls.length = 0;
  c = db(stored); r = await P.topUp({ client: c, rows, max: 25, fetch: fake, gap: 0 });
  check('the next day asks nothing and writes nothing', [calls.length, c.saved.length, r.placed], [0, 0, 3]);
  c = db(stored); await P.topUp({ client: c, rows: rows.slice(0, 2), max: 25, fetch: fake, gap: 0 });
  check('a deal that went away is marked, with nothing asked', [calls.length, c.saved[0][1].rows, c.saved[0][1].keys.length], [0, [], 2]);
  c = db([{ key: stored[0].key, status: 'none', live: true }]); await P.topUp({ client: c, rows: rows.slice(0, 1), max: 25, fetch: fake, gap: 0 });
  const once = calls.length; await P.topUp({ client: c, rows: rows.slice(0, 1), max: 25, again: true, fetch: fake, gap: 0 });
  check('one that could not be placed is not asked about again, unless told to', [once, calls.length], [0, 1]);
  c = db([]); r = await P.topUp({ client: c, rows, max: 1, fetch: fake, gap: 0 });
  check('the cap holds, and the rest is counted', [r.asked, r.left], [1, 2]);
  c = db([]); r = await P.topUp({ client: c, rows, max: 25, fetch: async () => { throw new Error('down'); }, gap: 0 });
  check('a service that is down saves no answer for an address it never answered about', [r.asked, r.left, !!r.failed, (c.saved[0] || [0, { rows: [] }])[1].rows.length], [0, 3, true, 0]);
  c = db([]); r = await P.topUp({ client: c, rows: rows.slice(0, 1), max: 25, fetch: async () => reply('', { geocoding: { errors: ['busy'] } }), gap: 0 });
  check('an error in a polite answer is not "no such address"', [r.asked, r.left, !!r.failed], [0, 1, true]);
  let nth = 0; c = db([]); r = await P.topUp({ client: c, rows: rows.slice(1), max: 25, gap: 0, fetch: async (u, o) => { if (++nth > 1) return { ok: false, status: 500 }; return reply(census([['0', 'x', 'No_Match'], ['1', 'x', 'Match', 'Exact', '7 SAMPLE WAY, RED BANK, NJ, 07701', '-74.06,40.35', '1', 'L']])); } });
  check('when the second question fails, what the first one found is kept and the rest stays open', [r.asked, r.placed, r.left, !!r.failed], [1, 1, 1, true]);
  const runs = async (no, boro) => { const seen = []; const x = await P.find([{ key: 'k', market: 'NYC', address: no + ' West 77th Street', town: 'New York', zip: '', flat: false }], { gap: 0, fetch: async u => { seen.push(u); return reply('', { features: seen.length === 1 ? [] : [hit(no.split('-')[0], 'WEST 77 STREET', boro, '10024', 40.78, -73.97)] }); } }); return x.points[0].status; };
  check('a run of numbers is placed by its first one in Manhattan, and not in Queens, where it is one number', [await runs('6-16', 'Manhattan'), await runs('11-33', 'Queens')], ['placed', 'none']);
  check('what the log says holds no address', /Locust|Sample|70th/.test(P.said(r)), false);

  /* put right by hand: address-fixes.js. The list itself is in the database only; these are made up */
  const FX = require('../helper/deals/address-fixes.js'), LIST = [{ market: 'NYC', was: '12 Exampel Avenue', town: '', address: '12 Example Avenue', zip: '10040', lat: '40.85', lng: '-73.93' }, { market: 'NJ', was: '7 Sample St', town: 'Red Bank', address: '7 Sample Avenue', zip: '07701', lat: 40.35, lng: -74.06 }, { market: 'NJ', was: '1 Made Up Ln', town: 'Edison', address: null, zip: '08837', lat: 40.49, lng: -74.36 }], fx = FX.make(LIST);
  check('a name is spelled right, in its own town only', [fx.right({ market: 'NYC', address: '12 Exampel Ave', town: 'New York' }), fx.right({ market: 'NJ', address: '7 Sample Street', town: 'Red Bank' }), fx.right({ market: 'NJ', address: '7 Sample Street', town: 'Rumson' }), fx.right({ market: 'NJ', address: '1 Made Up Lane', town: 'Edison' })], ['12 Example Avenue', '7 Sample Avenue', '7 Sample Street', '1 Made Up Lane']);
  const mine = [deal('NYC', '12 Example Avenue', '1A', 'New York', null), deal('NJ', '1 Made Up Ln', null, 'Edison', '08837')], never = async () => { throw new Error('asked'); };
  c = db([{ key: M.keyOf(mine[1]), status: 'none', source: 'census', live: true, lat: null, lng: null }], LIST); r = await P.topUp({ client: c, rows: mine, max: 25, fetch: never, gap: 0 });
  check('its point comes from the list with nobody asked, even where a service had given up', [r.asked, r.byHand, r.placed, r.off, r.failed, c.saved[0][1].rows.map(p => [p.status, p.source, p.zip])], [0, 2, 2, 0, null, [['placed', 'checked', '10040'], ['placed', 'checked', '08837']]]);
  c = db(c.saved[0][1].rows.map(p => Object.assign({ live: true }, p, { lat: String(p.lat) })), LIST); await P.topUp({ client: c, rows: mine, max: 25, again: true, fetch: never, gap: 0 });
  check('...once: the next day writes nothing', c.saved.length, 0);
  c = db([{ key: M.keyOf(mine[1]), status: 'placed', source: 'checked', live: true, lat: 40.49, lng: -74.36, zip: '08800' }], LIST); await P.topUp({ client: c, rows: mine.slice(1), max: 25, fetch: never, gap: 0 });
  check('...and a zip put right later is saved', c.saved[0][1].rows.map(p => p.zip), ['08837']);
  check('no address is written in the code', /\d{5}'|\d+ [A-Z][a-z]+ (St|Ave|Avenue|Road|Lane|Ln|Drive|Ct)\b|lat: \d/.test(require('fs').readFileSync(require('path').join(__dirname, '../helper/deals/address-fixes.js'), 'utf8')), false);

  /* the map's sums */
  const pts = [{ key: M.keyOf(rows[0]), lat: 40.77, lng: -73.965 }, { key: M.keyOf(rows[1]), lat: 40.39161, lng: -74.02174 }], ix = M.index(DATA, pts), all = rows.concat(rows[0]);
  check('each deal is in its area', rows.map(x => (M.placeOf(ix, x) || {}).area || null), ['Upper East Side', 'Middletown', null]);
  const t = M.tally(ix, all, 'NYC');
  check('a market\'s sums: deals an area, deals an address, and none lost', [t.areas, t.spots.map(s => s.n), t.off, M.tally(ix, all, 'NJ').off], [{ 'Upper East Side': 2 }, [2], 0, 1]);
  check('a choice keeps its own deals: an area, an address, those not on the map, none', [{ area: 'Upper East Side' }, { spot: pts[1].key }, { off: true }, null].map(k => all.filter(x => M.keeps(ix, k, x)).length), [2, 1, 1, 4]);
  check('a damaged point is no point', Object.keys(M.index(DATA, [{ key: 'NYC|x|', lat: null, lng: null }, { key: 'XX|y|', lat: 1, lng: 1 }]).spots), []);

  console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})().catch(e => { console.log('FAIL ' + (e.stack || e)); process.exit(1); });
