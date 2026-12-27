/* node scripts/test-place-store.js: helper/place-store.js, the one place a home's deals share. The syncs, the folder maker,
   the developments and the track record all find or make places through it. An in-memory stand-in for the database; made-up rows. */
'use strict';

const { keyOfCore, findPlace, findOrMakePlace } = require('../helper/place-store.js');

let pass = 0;
const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}

/* ---------- an in-memory database with the helper client's shape ---------- */
function fakeDb(seed) {
  const T = { places: [], buildings: [] };
  Object.keys(seed || {}).forEach(k => { T[k] = seed[k].map(r => Object.assign({ version: 1 }, r)); });
  let n = 0;
  const matches = (row, m) => Object.keys(m || {}).every(k => String(row[k]) === String(m[k]));
  return {
    T,
    select: async (t, m) => T[t].filter(r => matches(r, m)).map(r => JSON.parse(JSON.stringify(r))),
    insert: async (t, rows) => [].concat(rows).map(r => { const x = Object.assign({ id: t + '-' + (++n), version: 1 }, r); T[t].push(x); return JSON.parse(JSON.stringify(x)); }),
    update: async (t, m, patch) => {
      const hits = T[t].filter(r => matches(r, m));
      hits.forEach(r => { Object.assign(r, patch); r.version++; });
      return hits;
    }
  };
}

check('keyOfCore reads a unit left in the address', keyOfCore({ address: '1 Inside St, Residence 2B' }, 'NYC'), 'NYC|1 inside|2B');

(async () => {
  const db = fakeDb(), cache = { places: [], buildings: [] };
  const p1 = await findOrMakePlace(db, cache, { core: { address: '1050 Fifth Avenue', unit: '10C' }, market: 'NYC' });
  const p2 = await findOrMakePlace(db, cache, { core: { address: '1050 Fifth', unit: '2E' }, market: 'NYC' });
  const p3 = await findOrMakePlace(db, cache, { core: { address: '1050 Fifth Ave', unit: '10C' }, market: 'NYC' });
  check('a second call finds the first place', p3.id, p1.id);
  check('two units, two places, one building', [db.T.places.length, db.T.buildings.length, p1.building_id === p2.building_id && !!p1.building_id], [2, 1, true]);
  check('a place is stored with its clean address, key and slug', [p1.address, p1.key, p1.slug, p2.slug], ['1050 Fifth Avenue', 'NYC|1050 5|10C', '1050-fifth-avenue-residence-10c', '1050-fifth-residence-2e']);
  const e1 = await findOrMakePlace(db, cache, { core: { address: '12 Elm St', city: 'Brielle' }, market: 'NJ' });
  const e2 = await findOrMakePlace(db, cache, { core: { address: '12 Elm St', city: 'Manasquan' }, market: 'NJ' });
  check('one address in two towns is two places, slugs kept apart', [e1.id === e2.id, e1.slug, e2.slug, e1.building_id], [false, '12-elm-st', '12-elm-st-2', null]);
  const withDev = await findOrMakePlace(db, cache, { core: { address: '12 Elm St', city: 'Brielle' }, market: 'NJ', devId: 'dev-1' });
  check('a found place without a development takes the one given', [withDev.id, db.T.places.find(p => p.id === e1.id).dev_project_id], [e1.id, 'dev-1']);

  const none = await findOrMakePlace(db, cache, { core: { address: '', city: 'Brielle' }, market: 'NJ' });
  check('a core with no street makes no place', [none, db.T.places.length], [null, 4]);
  const townless = await findOrMakePlace(db, cache, { core: { address: '9 Pine Rd' }, market: 'NJ' });
  const townGiven = await findOrMakePlace(db, cache, { core: { address: '9 Pine Rd', city: 'Brielle' }, market: 'NJ' });
  check("a found place with no town takes the core's", [townGiven.id === townless.id, db.T.places.find(p => p.id === townless.id).town], [true, 'Brielle']);

  /* findPlace: the read-only find the history import's dry run uses */
  {
    const ro = fakeDb(), c = { places: [], buildings: [] };
    const made = await findOrMakePlace(ro, c, { core: { address: '12 Elm St', city: 'Brielle' }, market: 'NJ' });
    const writes = [];
    ['insert', 'update'].forEach(m => { const f = ro[m]; ro[m] = async (...a) => { writes.push(m); return f(...a); }; });
    check('findPlace finds the place by key and town', findPlace(c, { core: { address: '12 Elm Street', city: 'Brielle' }, market: 'NJ' }).id, made.id);
    check('findPlace: the same street in another town is no match', findPlace(c, { core: { address: '12 Elm St', city: 'Manasquan' }, market: 'NJ' }), null);
    check('findPlace: no street, no place', findPlace(c, { core: { address: '' }, market: 'NJ' }), null);
    const before = JSON.stringify(c);
    findPlace(c, { core: { address: '40 Oak Ln', city: 'Brielle' }, market: 'NJ' });
    check('findPlace makes and writes nothing', [JSON.stringify(c), writes], [before, []]);
  }

  if (failures.length) {
    console.log(pass + ' passed, ' + failures.length + ' failed\n');
    failures.forEach(f => console.log('  FAIL ' + f));
    process.exit(1);
  }
  console.log(pass + ' passed');
})().catch(e => { console.log('  FAIL ' + (e.stack || e)); process.exit(1); });
