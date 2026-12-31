/* ============================================================
   PLACE FOLDER: the folder the standard wants for a place (stage 3, globals' folder table; moved here in
   stage 6 so the "How we name and file" page can use it in the browser).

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
     sameBuilding(names, name) -> the building folders in `names` that are this name's building under another
                             spelling ("565 WEA" for "565 West End Avenue - 3G"); more than one: ask, never guess
     buildingAmong(names, name) -> the one of them that is surely it, or null
     unitFolder(name)     -> '18 19E' (the unit, "/" as a space), or null when there is none

   The table (globals): NYC <NY>/Building Information/<building>/<unit> (no unit: the building);
   NJ resale <NJ>/1. Residential Sales/1. Resale/<Town>/<name>; NJ rental <NJ>/Rentals/<name>;
   FL <FL>/Resale/<name>; a single-house build is its development's folder; a multi-house
   build's house is <dev folder>/House N. The roots are markets.js's folders().

   Loads in the browser (window.GVC_PLACE_FOLDER) and in Node (require).
   ============================================================ */
(function (global, factory) {
  'use strict';
  var api = factory(global);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else global.GVC_PLACE_FOLDER = api;
})(typeof window !== 'undefined' ? window : globalThis, function (global) {
'use strict';

const inNode = typeof module === 'object' && module.exports && typeof require === 'function';
const N = inNode ? require('./naming.js') : global.GVC_NAME;
const A = inNode ? require('./address-aliases.js') : global.GVC_ADDR;
const MK = inNode ? require('./markets.js') : global.GVC_MARKETS;

const NYC_ROOT = MK.folders('NYC').resale;
const NJ_RESALE = MK.folders('NJ').resale;
const NJ_RENTALS = MK.folders('NJ').rental;
const FL_RESALE = MK.folders('FL').resale;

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

/* A building's folder may be spelled another way than the address typed. The whole folder name has to be the street: one that also
   names a unit, a town or a second address is another folder. Where only one side says its street type, it has to be the one the
   team leaves off: Avenue on an avenue's name ("1050 Park", "59 Fourth", "220 Madison"), Street on any other ("200 E57", "77 Fulton"). */
const AVENUE_NAME = /^\S+ (\d{1,2}|park|madison|lexington|columbus|amsterdam|york|west end|east end)$/;
// RSB is written out here and not in address-aliases.js: a building's key drops the street type, so there it would share Riverside Drive's
const longStreet = s => A.full(tidy(s).replace(/\bRSB\b/i, 'Riverside Boulevard'));
function sameBuilding(names, name) {
  const s = partsOf(name);
  if (!s) return [];
  const want = longStreet(s.street);
  return (names || []).filter(n => {
    const x = A.splitName(n);
    if (x.unit || x.town || x.house) return false;
    const have = longStreet(x.street), short = have.length < want.length ? have : want, long = short === have ? want : have;
    return long === short || long === short + (AVENUE_NAME.test(short) ? ' avenue' : ' street');
  });
}
/* the one folder that is surely the building's, or null: none, several, or one with a note in brackets ("565 WEA (old)") */
function buildingAmong(names, name) {
  const same = sameBuilding(names, name);
  return same.length === 1 && !/[()]/.test(same[0]) ? same[0] : null;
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
  const m = MK.get(o.market), roots = MK.folders(o.market);
  if (!m) return no('No market');
  if (m.buildingFolders) {   // a building folder holds each unit's folder (rental and sale alike)
    const b = buildingFolder(o.name), u = unitFolder(o.name);
    return { path: roots.resale + '/' + b + (u ? '/' + u : ''), why: null };
  }
  const own = N.folderNameOf(o.name);
  if (type === 'rental') return { path: roots.rental + '/' + own, why: null };
  if (m.needsTownFolder) {   // a resale is filed under its town's folder
    if (!tidy(o.town)) return no('No town in City/Hood');
    return { path: roots.resale + '/' + tidy(o.town) + '/' + own, why: null };
  }
  return { path: roots.resale + '/' + own, why: null };
}

return { placeFolder, sameBuilding, buildingAmong, buildingFolder, unitFolder, NYC_ROOT, NJ_RESALE, NJ_RENTALS, FL_RESALE };
});
