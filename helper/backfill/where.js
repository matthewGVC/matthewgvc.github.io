/* ============================================================
   BACKFILL WHERE: the folder the standard wants for a place (stage 3, globals' folder table).

   Pure: no drive, no database. Paths are relative to G:\Shared drives, "/"-separated.

     placeFolder({ market, type, name, town, devFolder, house }) -> { path, why }
       market     'NYC' | 'NJ' | 'FL'
       type       'resale' | 'rental' | 'build' | 'newdev'
       name       the place's name as the rule writes it ("400 E59 - 3H", "84 Diane Dr (Rental)")
       town       NJ resale: the town FOLDER's name (the planner picks the existing one)
       devFolder  a build: its development's folder; house: 'N' of "(House N)" for a multi-house build
       path is null with a plain why when the folder can't be told:
         "The name can't be read", "No town in City/Hood", "No development folder",
         "A unit of a development has no folder of its own" (newdev: units have no folders)
     buildingFolder(name) -> '400 E59' (folderNameOf the street part), or null
     unitFolder(name)     -> '18 19E' (the unit, "/" as a space), or null when there is none

   The table (globals): NYC <NY>/Building Information/<building>/<unit> (no unit: the building);
   NJ resale <NJ>/1. Residential Sales/1. Resale/<Town>/<name>; NJ rental <NJ>/Rentals/<name>;
   FL <FL>/Resale/<name>; a single-house build is its development's folder; a multi-house
   build's house is <dev folder>/House N.
   ============================================================ */
'use strict';

const N = require('../../assets/js/naming.js');
const A = require('../../assets/js/address-aliases.js');

const NYC_ROOT = 'GVC - New York/Building Information';
const NJ_RESALE = 'GVC - New Jersey/1. Residential Sales/1. Resale';
const NJ_RENTALS = 'GVC - New Jersey/Rentals';
const FL_RESALE = 'GVC - Florida/Resale';

const tidy = s => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
/* a place's name starts with a house number and a street */
const readable = street => /^\d+[A-Z]?(-\d+)?\s+\S/i.test(tidy(street));

function partsOf(name) {
  const s = A.splitName(N.baseName(name));
  return readable(s.street) ? s : null;
}

function buildingFolder(name) {
  const s = partsOf(name);
  return s ? N.folderNameOf(s.street) : null;
}

function unitFolder(name) {
  const s = partsOf(name);
  return s && tidy(s.unit) ? tidy(s.unit).replace(/\//g, ' ').replace(/\s+/g, ' ') : null;
}

function placeFolder(o) {
  o = o || {};
  const no = why => ({ path: null, why });
  const type = String(o.type || 'resale').toLowerCase();
  if (type === 'newdev') return no('A unit of a development has no folder of its own');
  if (type === 'build') {
    const dev = tidy(o.devFolder).replace(/\\/g, '/').replace(/\/+$/, '');
    if (!dev) return no('No development folder');
    return { path: o.house ? dev + '/House ' + tidy(o.house) : dev, why: null };
  }
  if (!partsOf(o.name)) return no("The name can't be read");
  if (o.market === 'NYC') {
    const b = buildingFolder(o.name), u = unitFolder(o.name);
    return { path: NYC_ROOT + '/' + b + (u ? '/' + u : ''), why: null };
  }
  const own = N.folderNameOf(o.name);
  if (o.market === 'NJ') {
    if (type === 'rental') return { path: NJ_RENTALS + '/' + own, why: null };
    if (!tidy(o.town)) return no('No town in City/Hood');
    return { path: NJ_RESALE + '/' + tidy(o.town) + '/' + own, why: null };
  }
  if (o.market === 'FL') return { path: FL_RESALE + '/' + own, why: null };
  return no('No market');
}

module.exports = { placeFolder, buildingFolder, unitFolder, NYC_ROOT, NJ_RESALE, NJ_RENTALS, FL_RESALE };
