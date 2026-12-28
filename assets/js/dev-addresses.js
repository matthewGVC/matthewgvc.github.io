/* ============================================================
   DEVELOPMENT ADDRESSES — the street each development's units are listed at.

   DE lists a development's units one by one (102 SE 5th Ave 2, 102 SE 5th Ave 8 …).
   They are sold through the development, not as Asana listings, so a DE listing at
   one of these streets is that development's unit: the Errors page leaves it out of
   "On DE, not in Asana" (GVC_WS.looseMatch, devStreets).

   Keyed by the development's slug (dev_projects.slug). Street only, as DE writes it;
   the unit and town are ignored (GVC_ADDR.sameStreet). Matt, 2026-10-30.

   A development started from the form (R12) keeps its street in its own facts instead (facts.address, facts.town), so nothing is added here for
   one. Whoever has the dev_projects rows hands them over:
     ofDev(dev)     every street of one: its listed ones, then facts.address (its page's header, and matching a house to it)
     unitsAt(dev)   [{ street, slug, town? }] the ones its units are listed at: a house is sold as its own listing, so facts.address counts for a
                    building only (facts.kind 'multi'), with its town, since the same street may be in two; an archived one has none of its own
     streets(devs)  the list above, then those of the rows given; with no rows, the list above alone
     of(slug)       the list above, for one

   Loads in the browser (window.GVC_DEV_ADDRESSES) and in Node (require).
   ============================================================ */
(function (global, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else global.GVC_DEV_ADDRESSES = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  var BY_SLUG = {
    'casa-avenida': ['102 SE 5th Ave'],
    'le-reve': ['200 E Boca Raton Rd'],
    'opus': ['77 Ridge Rd'],   // 77-85 Ridge Road, North Arlington; Elliman writes "77 Ridge" too, which sameStreet reads as the same
    'westwood': ['298 Westwood Ave']
  };

  var TOWN = { opus: 'North Arlington' };   // a street other towns have too: only a home in this one is the development's

  function listed(slug) { return of(slug).map(function (s) { var x = { street: s, slug: slug }; if (TOWN[slug]) x.town = TOWN[slug]; return x; }); }
  function own(dev) { var f = (dev && dev.facts) || {}; return String(f.address || '').trim(); }
  /* the street in its own facts, as one its units are listed at */
  function ownUnits(dev) {
    var f = (dev && dev.facts) || {}, x = { street: own(dev), slug: dev && dev.slug };
    if (!x.street || f.kind !== 'multi' || dev.archived_at || of(dev.slug).indexOf(x.street) !== -1) return [];
    if (f.town) x.town = f.town;
    return [x];
  }
  function ofDev(dev) { return dev ? of(dev.slug).concat(own(dev) && of(dev.slug).indexOf(own(dev)) === -1 ? [own(dev)] : []) : []; }
  function unitsAt(dev) { return dev ? listed(dev.slug).concat(ownUnits(dev)) : []; }

  /* [{ street, slug, town? }] for GVC_WS.looseMatch */
  function streets(devs) {
    return [].concat.apply([], Object.keys(BY_SLUG).map(listed).concat((devs || []).map(ownUnits)));
  }

  function townOf(slug) { return TOWN[slug] || null; }

  /* a development's streets, for its page's header (overhaul 7a) */
  function of(slug) { return (BY_SLUG[slug] || []).slice(); }

  return { BY_SLUG: BY_SLUG, streets: streets, townOf: townOf, of: of, ofDev: ofDev, unitsAt: unitsAt };
});
