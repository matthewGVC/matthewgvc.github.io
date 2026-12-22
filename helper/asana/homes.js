/* ============================================================
   KNOWN HOMES: the pipeline tasks that are one house of a development the workspace already has (D167).

     const H = knownHomes({ links, devs })
       links   { '<task gid>': { slug, lot } }; default the LINKS of assets/js/dev-pipeline.js. Only an entry with a lot is a home.
       devs    the dev_projects rows
     H.of(gid)            → { slug, lot } | null
     H.rowOf(home, props) → the home's listing: list side, not Archived, unit "House <lot>" or "<lot>", linked to that development
                            (first choice) or on its street
     H.names(home, name, core) → the task's name reads exactly "House <lot>" on the listing's own street, so it may name the listing
     H.lotAt(core)        → the development a listing or task with this address and unit is a house of: "House 2" or "2" on the street of a lot
                            named in the links, not archived; else null (D169: how a second house joins its lot)
     H.devAt(core, props)  → the live house development whose street and number this address is, whatever its unit says ("", "2", "House 2",
                            "Unit 2", "Lot 2", "B"), else null: such a home is started by hand (R11). `core` = { address, city }. Let through only
                            when it and a house of the development (props, the market's listings) both name a town and the towns differ
     H.keyOf(task)        → which lot a task is for, by its gid or by a name that reads as one, else null

   Such a task never makes a listing, whatever its name or Deal Side: "- 1" would read as unit 1 and make a second House 1.
   ============================================================ */
'use strict';

const A = require('../../assets/js/address-aliases.js');
const P = require('../../assets/js/property-library.js');
const DA = require('../../assets/js/dev-addresses.js');
const L = require('./link.js');
const GP = require('../../assets/js/places.js');
const W = require('../../assets/js/workspace-data.js');

const lotOf = unit => String(unit || '').trim().replace(/^house\s+/i, '');

function knownHomes(o) {
  const links = (o && o.links) || require('../../assets/js/dev-pipeline.js').LINKS, devs = (o && o.devs) || [];
  const of = gid => { const x = Object.prototype.hasOwnProperty.call(links, gid) ? links[gid] : null; return x && x.lot ? { slug: x.slug, lot: String(x.lot) } : null; };
  const devOf = slug => devs.find(d => d.slug === slug) || null;
  // the development's addresses, its label, and its slug read as an address
  const onStreet = (slug, street) => !!street && DA.of(slug).concat((devOf(slug) || {}).label || '', slug.replace(/-/g, ' ')).some(s => /^\d/.test(s) && A.sameStreet(L.oneSpelling(s), L.oneSpelling(street)));
  const slugs = Array.from(new Set(Object.keys(links).filter(of).map(g => links[g].slug)));

  function rowOf(home, props) {
    const dev = devOf(home.slug);
    const hits = props.filter(p => p.side !== 'buy' && p.stage !== 'Archived' && lotOf(P.unitOf(p.core || {}).unit) === home.lot);
    return hits.find(p => dev && p.dev_project_id === dev.id) || hits.find(p => onStreet(home.slug, P.unitOf(p.core || {}).address)) || null;
  }
  function names(home, name, core) {
    const a = L.addrOf(name);
    return a.unit.toLowerCase() === 'house ' + home.lot.toLowerCase() && A.sameStreet(a.street, P.unitOf(core || {}).address);
  }
  function lotAt(core) {
    const a = P.unitOf(core || {}), slug = /^(house\s+)?\d+$/i.test(String(a.unit || '').trim()) && slugs.find(s => onStreet(s, a.address)), dev = slug && devOf(slug);
    return dev && !dev.archived_at ? dev : null;
  }
  function devAt(core, props) {
    const street = P.unitOf(core || {}).address, town = (core || {}).city, all = slugs.concat(Object.keys(W.HOMES));
    if (!street) return null;
    return devs.find(d => {
      if (!W.isLiveDev(d) || all.indexOf(d.slug) === -1) return false;
      const homes = (props || []).filter(p => p.side !== 'buy' && (p.dev_project_id === d.id || p.id === d.house_listing_id)).map(p => p.core || p);
      if (!onStreet(d.slug, street) && !homes.some(h => A.sameStreet(L.oneSpelling(P.unitOf(h).address), L.oneSpelling(street)))) return false;
      const towns = homes.map(h => h.city).filter(Boolean);
      return !town || !towns.length || towns.some(t => GP.sameTown(t, town));
    }) || null;
  }
  function keyOf(task) {
    const h = of(task.gid);
    if (h) return h.slug + '#' + h.lot;
    const a = L.addrOf(L.withoutDuplicate(task.name)), slug = a.unit && slugs.find(s => onStreet(s, a.street));
    return slug ? slug + '#' + lotOf(a.unit) : null;
  }
  return { of, rowOf, names, keyOf, lotAt, devAt };
}

module.exports = { knownHomes };
