/* ============================================================
   WHERE A DEAL IS ON THE MAP (the track record, 2026-12-22): one point an address, looked up once and kept.

     find(asks, o)     asks = wanted(rows) → [{ key, market, lat, lng, status, source }]
                       status: 'placed' | 'unsure' (more than one place it could be) | 'none' (no such address found)
     wanted(rows)      deal rows → one ask an address: { key, market, address, town, zip }
     keyOf(row)        what a stored point is found again by: market, street, town; never a unit

   WHERE IT ASKS: New York City's own address service (GeoSearch, City Planning) for New York, with the city's building records (PLUTO)
   where two boroughs have the address, the US Census geocoder for New Jersey
   and Florida. Both are free, need no key and are asked about an address once; the answer is kept in deal_points (migration 0055).
   WHAT IS SENT: a street address, town and zip. Never a unit, a name, a price, a date or who we are.
   NOTHING IS GUESSED: an answer counts only when its house number and street are the ones asked for, in the town or zip on record. Every
   New York sale is written down as "New York", Brooklyn's too, so an address that exists in two boroughs is left off the map unless a zip
   settles it, or an apartment was sold there and only one of the two buildings is a co-op or a condo. The page says how many are not on the map.
   CAPS: MAX_HAND addresses a hand run, MAX_DAY a day in the morning job; one request at a time.

   scripts/test-deal-points.js holds it to this without the network.
   ============================================================ */
'use strict';

const A = require('../../assets/js/address-aliases.js');
const GP = require('../../assets/js/places.js');
const MAP = require('../../assets/js/track-map.js');

const NYC_URL = 'https://geosearch.planninglabs.nyc/v2/search', CENSUS_URL = 'https://geocoding.geo.census.gov/geocoder/locations/addressbatch';
const MAX_HAND = 700, MAX_DAY = 25, GAP = 120, WAIT = 60000;
const STATE = { NYC: 'NY', NJ: 'NJ', FL: 'FL' };
/* nothing outside its own market's box is ever kept */
const BOX = { NYC: [40.48, -74.27, 40.93, -73.68], NJ: [38.85, -75.6, 41.4, -73.85], FL: [24.4, -87.7, 31.1, -79.9] };

const PLUTO_URL = 'https://data.cityofnewyork.us/resource/64uk-42ks.json';
const text = v => String(v === null || v === undefined ? '' : v).replace(/\s+/g, ' ').trim();
const zip5 = v => { const m = /^(\d{5})/.exec(text(v)); return m ? m[1] : ''; };
const { keyOf, townKey, isNewYork } = MAP;
const inBox = (m, lat, lng) => { const b = BOX[m]; return !!b && lat >= b[0] && lat <= b[2] && lng >= b[1] && lng <= b[3]; };
function wanted(rows) {
  const by = new Map();
  (rows || []).forEach(r => {
    const key = keyOf(r);
    if (!key || !STATE[r.market] || (r.state && r.state !== 'closed')) return;   // a deal under contract is never on the map: agents and marketing may not know of it
    const had = by.get(key) || { key, market: r.market, address: text(GP.cleanStreet(r.address)), town: text(r.town), zips: [], flat: false }, z = zip5(r.zip);
    if (z && had.zips.indexOf(z) === -1) had.zips.push(z);
    if (r.kind === 'sale' && text(r.unit)) had.flat = true;   // an apartment was sold here, so the building is a co-op or a condo
    by.set(key, had);
  });
  // the sales of one building don't all have its zip: two different ones settle nothing
  return [...by.values()].map(({ zips, ...a }) => Object.assign(a, { zip: zips.length === 1 ? zips[0] : '' }));
}

/* the street written out in full, for asking: "565 WEA" → "565 west end avenue", "401 E86" → "401 east 86 street" */
function spelled(address) {
  return A.full(address).replace('central park avenue south', 'central park south').replace(/\bun plaza$/, 'united nations plaza').replace(/^(\S+) (north|south)(east|west) /, '$1 $2 $3 ')
    .replace(/^(\S+) (n|s)(e|w) /, (m, no, a, b) => no + ' ' + (a === 'n' ? 'north' : 'south') + ' ' + (b === 'e' ? 'east' : 'west') + ' ').replace(/^(\d+\w* (?:east|west) \d+)$/, '$1 street');
}
/* the same number and street, the type left off one side or not */
const sameStreet = (a, b) => A.sameStreet(spelled(a), spelled(b)) || (A.normalize(spelled(a)).replace(/ way$/, '') === A.normalize(spelled(b)).replace(/ way$/, ''));

/* New York: features → one point, or why not. lots = the city's building records by lot number (PLUTO), once they are asked for:
   an apartment that was sold is in a co-op or a condo, so where one borough's building is that and the others' are not, it is that one */
const SOLD_BY_THE_FLAT = /^(C6|C8|D0|D4|R\w)$/;   // the city's classes for co-ops and condos
function pickNyc(ask, features, lots) {
  const all = (features || []).map(f => ({ p: f.properties || {}, at: (f.geometry || {}).coordinates || [] }))
    .filter(h => h.p.housenumber && h.p.street && sameStreet(h.p.housenumber + ' ' + h.p.street, ask.address) && inBox('NYC', h.at[1], h.at[0]));
  const spots = {};
  all.filter(h => isNewYork(ask.town) || townKey(h.p.borough) === townKey(ask.town)).forEach(h => { const k = text(h.p.borough) + '|' + A.full(h.p.street); (spots[k] = spots[k] || []).push(h); });
  let one = Object.values(spots);
  if (!one.length) return { status: 'none' };
  const put = l => ({ status: 'placed', lat: l[0].at[1], lng: l[0].at[0] });
  if (ask.zip) {
    const there = one.filter(l => l.some(h => zip5(h.p.postalcode) === ask.zip));
    if (there.length === 1) return put(there[0]);
    // a zip that fits none of them is a wrong zip: with one such address in the city, in the zip's own borough, it is still that one
    if (!there.length && !(one.length === 1 && zip5(one[0][0].p.postalcode).slice(0, 2) === ask.zip.slice(0, 2))) return { status: one.length === 1 ? 'none' : 'unsure' };
  }
  if (one.length === 1) return put(one[0]);
  const lot = h => text(((h.p.addendum || {}).pad || {}).bbl);
  if (!lots) return { status: 'unsure', lots: ask.flat ? one.map(l => lot(l[0])).filter(b => /^\d{10}$/.test(b)) : [] };
  const kinds = one.map(l => lots[lot(l[0])] || '');
  if (kinds.some(k => !k)) return { status: 'unsure' };   // a building the city has no record for is not ruled out
  one = one.filter((l, i) => SOLD_BY_THE_FLAT.test(kinds[i]));
  return one.length === 1 ? put(one[0]) : { status: 'unsure' };
}

/* the Census answers a whole file at once: id, asked, Match | No_Match | Tie, Exact | Non_Exact, "1 MAIN ST, TOWN, NJ, 07701", "lng,lat", … */
function readCensus(csv) {
  const out = {};
  String(csv || '').split(/\r?\n/).forEach(line => {
    const c = []; line.replace(/"((?:[^"]|"")*)"(?:,|$)/g, (m, v) => { c.push(v.replace(/""/g, '"')); return m; });
    if (c.length < 3) return;
    const found = (c[4] || '').split(',').map(text), pair = String(c[5] || '');
    out[c[0]] = { how: c[2], street: found[0] || '', town: found[1] || '', zip: zip5(found[3]), lng: Number(pair.split(',')[0]), lat: Number((pair.split(',')[1] === undefined ? c[6] : pair.split(',')[1])) };
  });
  return out;
}
function pickCensus(ask, a) {
  if (!a || !/^(Match|Tie)$/.test(a.how)) return { status: 'none' };
  if (a.how === 'Tie') return { status: 'unsure' };
  const here = (ask.town && townKey(a.town) === townKey(ask.town)) || (ask.zip && a.zip === ask.zip);
  if (!here || !sameStreet(a.street, ask.address) || !inBox(ask.market, a.lat, a.lng)) return { status: 'none' };
  return { status: 'placed', lat: a.lat, lng: a.lng };
}

const round = n => Math.round(n * 1e5) / 1e5;   // about a metre
function kept(ask, got, source) {
  const ok = got.status === 'placed';
  return { key: ask.key, market: ask.market, status: got.status, lat: ok ? round(got.lat) : null, lng: ok ? round(got.lng) : null, source };
}
/* "6-16 West 77th Street" is one building with a run of numbers: its first one is asked for when the whole isn't known */
function firstOfRun(address) { const m = /^(\d+)-(\d+)(\s.+)$/.exec(address); return m && Number(m[2]) > Number(m[1]) && Number(m[1]) % 2 === Number(m[2]) % 2 ? m[1] + m[3] : null; }

/* asks → points. A service that fails ends the run: what was found is kept, and the rest is asked for next time */
async function find(asks, o) {
  const ask = (o && o.fetch) || fetch, gap = o && o.gap !== undefined ? o.gap : GAP, list = asks.slice(0, (o && o.max) || MAX_DAY), out = [];
  const rest = ms => new Promise(r => setTimeout(r, ms)), late = () => (typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(WAIT) : undefined);
  let failed = null;
  const nyc = async a => {
    const r = await ask(NYC_URL + '?size=40&text=' + encodeURIComponent(spelled(a.address)), { signal: late() });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const found = (await r.json()).features, got = pickNyc(a, found);
    if (got.status !== 'unsure' || !(got.lots || []).length) return got;
    await rest(gap);
    const b = await ask(PLUTO_URL + '?$select=bbl,bldgclass&$where=' + encodeURIComponent('bbl in(' + got.lots.join(',') + ')'), { signal: late() });
    if (!b.ok) throw new Error('HTTP ' + b.status);
    const lots = {}; (await b.json()).forEach(x => { lots[String(Math.round(Number(x.bbl)))] = text(x.bldgclass); });
    return pickNyc(a, found, lots);
  };
  try {
    for (const a of list.filter(x => x.market === 'NYC')) {
      let got = await nyc(a);
      const run = got.status === 'none' && firstOfRun(a.address);
      if (run) { await rest(gap); got = await nyc(Object.assign({}, a, { address: run })); }
      out.push(kept(a, got, 'geosearch'));
      await rest(gap);
    }
  } catch (e) { failed = 'New York\'s address service did not answer'; }
  const others = list.filter(x => x.market !== 'NYC');
  if (others.length) try {
    const cell = v => '"' + text(v).replace(/"/g, '') + '"', body = new FormData();
    body.append('benchmark', 'Public_AR_Current');
    body.append('addressFile', new Blob([others.map((a, i) => [i, cell(a.address), cell(a.town), STATE[a.market], a.zip].join(',')).join('\n')], { type: 'text/csv' }), 'a.csv');
    const r = await ask(CENSUS_URL, { method: 'POST', body, signal: late() });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const got = readCensus(await r.text());
    if (!Object.keys(got).length) throw new Error('nothing came back');
    others.forEach((a, i) => { if (got[i]) out.push(kept(a, pickCensus(a, got[i]), 'census')); });
  } catch (e) { failed = (failed ? failed + ', and ' : '') + 'the Census did not answer'; }
  return { points: out, failed };
}

module.exports = { find, wanted, keyOf, spelled, pickNyc, pickCensus, readCensus, firstOfRun, MAX_HAND, MAX_DAY };
