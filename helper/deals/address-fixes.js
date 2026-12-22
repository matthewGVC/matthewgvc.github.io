/* ============================================================
   ADDRESSES PUT RIGHT BY HAND (the track record): the few no address service could place, each looked into once and kept in the
   table deal_address_fixes (migration 0057), which only this app reads.

     load(client)        the list, ready to use
     make(rows)          the same from rows in hand → { right(row), pointFor(ask) }
       right(row)        { market, address, town } → the address as it is really spelled, or the one given
       pointFor(ask)     { market, address, town } → { lat, lng, zip }, or null when the address isn't in the list

   Used in two places, so a new sold list or tomorrow morning's rebuild never undoes it:
     closings.js    spells the address right as the sold list, Asana's tasks and the deal sheets are read, before anything is matched
     points.js      takes the point from here and asks nobody
   A list that cannot be read stops the run: yesterday's set stays, rather than one with the old spellings back.

   NO ADDRESS GOES IN THIS FILE. The code is public, and where our closed deals are is not.
   TO ADD ONE: find the address in two sources that don't copy each other (the city's or the state's own records first), then add a row in
   Supabase; helper/README.md has the line. Never a guess: an address with no second source stays off the map, and the page says so.
   ============================================================ */
'use strict';

const { keyOf } = require('../../assets/js/track-map.js');

function make(rows) {
  const by = new Map();
  (rows || []).forEach(f => [f.was, f.address].filter(Boolean).forEach(address => by.set(keyOf({ market: f.market, address, town: f.town }), f)));
  // a New Jersey or Florida task often names no town, and is matched to any: it is spelled right too, or it would count as a second deal
  const street = r => keyOf({ market: r.market, address: r.address, town: '' }), bare = new Map();
  (rows || []).filter(f => f.market !== 'NYC').forEach(f => [f.was, f.address].filter(Boolean).forEach(address => { const k = street({ market: f.market, address }); bare.set(k, bare.has(k) && bare.get(k) !== f ? null : f); }));
  const fixFor = r => by.get(keyOf(r)) || (r.town ? null : bare.get(street(r))) || null;
  return {
    right: r => { const f = fixFor(r); return (f && f.address) || r.address; },
    pointFor: r => { const f = fixFor(r); return f ? { lat: Number(f.lat), lng: Number(f.lng), zip: f.zip } : null; }
  };
}
const load = async client => make(await client.select('deal_address_fixes', {}, 'id,market,was,town,address,zip,lat,lng'));

module.exports = { make, load };
