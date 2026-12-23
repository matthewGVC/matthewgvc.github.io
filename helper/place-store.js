/* ============================================================
   PLACE STORE — finds the place a deal is on, or makes it (migration 0025).

     const cache = { places: await client.select('places'), buildings: await client.select('buildings') };
     keyOfCore(core, 'NYC')                         → 'NYC|401 east 89|1819E'
     findPlace(cache, { core, market })             → the place row if the cache has it, else null; writes nothing
     await findOrMakePlace(client, cache, { core, market, devId })
       → the place row (with its id), inserted when there was none; null with no street
         with `rows` (the market's listings) and outside New York, a place is reused only when it is surely this
         home's: placeOfTown. The sync's new listings and a started listing ask it that way (R11)
     placeOfTown(cache, { core, market, town, rows })
       → the place at this address whose town is `town`, else null: the towns Asana gave its listings decide, or with none
         the towns they show and the place's own. All must agree, and a blank on either side is a no: a second place for one home is
         seen and put right, but another home's place brings its folder and facts along
     await followRename(client, cache, { deal, core, market, devId, others })
       → the place id for a deal whose address just changed (its Asana task renamed): its own place,
         updated, when it is alone there and no place has the new address; else the place at the new
         address, found or made. Never a merge, never a delete.

   `cache` is one run's two lists, read at its start; a place or building made here is pushed
   into it, so a second call in the same run finds it (two new tasks at one new address share
   one place, and a second unit in a known NYC building reuses the building: buildings.key is
   unique). A place is found by its key, then confirmed by GVC_PLACES.samePlace ("12 Elm St" in
   Brielle and in Manasquan are two places). Its address is the clean street, its label the
   job's own label today, its slug the property slug ("-2", "-3" on a clash). For NYC the
   building is found by buildingKey, and building_id is set either way. devId, when given,
   goes on a new place, or on a found one that has none; a found place whose dev_project_id
   differs from devId is left as it is. A found place with no town takes the core's city. A core with no street makes no place: it returns null, and the caller treats
   the deal as a question (a junk place with an empty key would match every later streetless deal).

   Used by the one-time backfill (places-backfill.js) and by the sync.
   Writes through the helper's Supabase client (supabase.js); only the helper may write places.
   ============================================================ */
'use strict';

const GP = require('../assets/js/places.js');
const P = require('../assets/js/property-library.js');
const MK = require('../assets/js/markets.js');
const L = require('./asana/link.js');

function keyOfCore(core, market) { return GP.placeKey(P.unitOf(core), market); }

function freeSlug(cache, base) {
  const taken = new Set(cache.places.map(p => p.slug));
  if (!taken.has(base)) return base;
  let n = 2;
  while (taken.has(base + '-' + n)) n++;
  return base + '-' + n;
}

/* the NYC building at this street, found or made; null outside NYC */
async function buildingFor(client, cache, split, market, address) {
  const bKey = GP.buildingKey(split, market);
  if (!bKey) return null;
  let building = cache.buildings.find(b => b.key === bKey);
  if (!building) {
    building = (await client.insert('buildings', { key: bKey, label: address, market }))[0];
    cache.buildings.push(building);
  }
  return building;
}

/* the place a core is on, found in the cache and nothing else: never made, never written (the history import's
   dry run reads places through this). null with no street, or when there is no such place. */
function findPlace(cache, { core, market }) {
  const split = P.unitOf(core), key = GP.placeKey(split, market);
  if (!key) return null;
  const address = GP.cleanStreet(split.address), town = (core && core.city) || null;
  return cache.places.find(p => p.key === key && GP.samePlace(p, { address, town })) || null;
}

function placeOfTown(cache, { core, market, town, rows }) {
  const split = P.unitOf(core), key = GP.placeKey(split, market);
  if (!key) return null;
  const address = GP.cleanStreet(split.address);
  return cache.places.find(p => {
    if (p.key !== key || !GP.samePlace({ address: p.address }, { address })) return false;
    const deals = (rows || []).filter(r => r.place_id === p.id), given = deals.map(L.asanaTown).filter(Boolean);
    const towns = given.length ? given : deals.map(L.rowTown).concat(p.town).filter(Boolean);
    return towns.length > 0 && towns.every(t => L.oneTown(t, town));
  }) || null;
}

async function findOrMakePlace(client, cache, { core, market, devId, rows, town: named }) {
  const split = P.unitOf(core), key = GP.placeKey(split, market);
  if (!key) return null;
  const address = GP.cleanStreet(split.address), town = named || (core && core.city) || null;
  const found = rows && MK.townMatters(market) ? placeOfTown(cache, { core, market, town, rows }) : findPlace(cache, { core, market });
  if (found) {
    if (!found.town && town) {
      await client.update('places', { id: found.id }, { town });
      found.town = town;
    }
    if (devId && !found.dev_project_id) {
      await client.update('places', { id: found.id }, { dev_project_id: devId });
      found.dev_project_id = devId;
    }
    return found;
  }

  const building = await buildingFor(client, cache, split, market, address);
  const place = (await client.insert('places', {
    slug: freeSlug(cache, P.slugOfCore(core)), key, address, town, label: P.labelOf(core), market,
    building_id: building ? building.id : null, dev_project_id: devId || null
  }))[0];
  cache.places.push(place);
  return place;
}

/* a deal whose address just changed (its Asana task renamed: helper/name-flow.js). Alone on its
   place, with no place in the run's cache at the new address, the place itself follows; otherwise
   the deal moves to the place at its new address, found or made. Places are never merged or deleted:
   a place a deal moved off stays, empty (stage 4 archives places). */
async function followRename(client, cache, { deal, core, market, devId, others }) {
  const split = P.unitOf(core), key = GP.placeKey(split, market);
  if (!key) return deal.place_id || null;
  const address = GP.cleanStreet(split.address), town = (core && core.city) || null;
  const own = cache.places.find(p => p.id === deal.place_id);
  const known = cache.places.find(p => p.id !== deal.place_id && p.key === key && GP.samePlace(p, { address, town }));
  if (own && !(others || []).length && !known) {
    const patch = { key, address, label: P.labelOf(core) };
    if (own.key === key && own.address === address && own.label === patch.label) return own.id;   // the key leaves out the street's ending, so St to Avenue still has to reach the place
    const building = await buildingFor(client, cache, split, market, address);
    if (building) patch.building_id = building.id;
    await client.update('places', { id: own.id }, patch);
    Object.assign(own, patch);
    return own.id;
  }
  const place = await findOrMakePlace(client, cache, { core, market, devId });
  return place ? place.id : deal.place_id || null;
}

module.exports = { keyOfCore, findPlace, placeOfTown, findOrMakePlace, followRename };
