/* ============================================================
   CALENDAR MATCHING — from an event to a place, and from a place to its deal (stage 10, Task 4).

     candidates(group, places, ctx?) → at most 10 places, narrowed by code
         1. market: the markets of the copies' calendars, else the agents' roster markets, else
            all three (an event only on GVC - Master, or a founder's calendar, has neither).
            ctx = { calendarMarket(name) → 'NYC'|…|null, agentMarket(rosterId) → …|'', agentIds }
            (defaults read helper/calendar/calendars.js's PEOPLE and the roster, when they exist).
         2. street: the place's street and house number appear in a copy's location or title,
            through address-aliases.js ("404 PAS" is 404 Park Avenue South; "401 E 89" is
            401 East 89th Street).
         3. unit: places whose unit the event names come first.
       Claude picks one of these (or none) in classify.js; it never sees the whole place list.
       A place is a `places` row: { id, address, town, label, market, key } (0025).

     marketsFor(group, ctx?)   → the markets step 1 narrows to
     dealOn(place, deals, day) → the deal a showing on `day` belongs to, or null
         Listing deals (side 'list') only while any exists: the one live that day (stage Prep
         through In contract; or Sold/Rented with the day on or before its close), else the place's
         newest listing deal, else (no listing deal at all) its newest deal. A buy-side deal is
         never picked while a listing deal exists. `deals` are `properties` rows.
   ============================================================ */
'use strict';

const ADDR = require('../../assets/js/address-aliases.js');
const MARKETS = require('../../assets/js/markets.js');

const MAX = 10;
const LIVE = ['Prep', 'Live', 'Accepted offer', 'In contract'];
const CLOSED = ['Sold', 'Rented'];

function eventOf(copy) { return (copy && copy.event) || copy || {}; }
/* the team's own spellings, evened out for comparing only: "19 Colts Gait" is 19 Colt's Gait Lane, "347 W BDWY" is
   Broadway, and "929 Park-4C" is 929 Park, unit 4C */
function even(text) {
  return String(text || '').replace(/['\u2019]/g, '').replace(/\b(?:BDWY|BWAY|BWY)\b/gi, 'Broadway').replace(/\b(?!PHS)([A-Za-z]{3,})-(?=\d)/gi, '$1 - ');
}
function titleOf(c) { const e = eventOf(c); return String(e.summary != null ? e.summary : e.title || ''); }
function locationOf(c) { return String(eventOf(c).location || ''); }

/* ---------- market ---------- */

function defaults() {
  const d = { calendarMarket: () => null, agentMarket: () => '' };
  try { const P = require('./calendars.js').PEOPLE || {}; d.calendarMarket = n => (P[n] && P[n].market) || null; } catch (e) { /* not there yet */ }
  try { const R = require('../roster.js').roster(); d.agentMarket = id => { const p = R.find(x => x.id === id); return (p && p.market) || ''; }; } catch (e) { /* no roster */ }
  return d;
}

function marketsFor(group, ctx) {
  const c = Object.assign(defaults(), ctx || {});
  const uniq = xs => xs.filter((x, i) => x && MARKETS.CODES.indexOf(x) !== -1 && xs.indexOf(x) === i);
  const fromCal = uniq((group.copies || []).map(x => c.calendarMarket(x.calendar)));
  if (fromCal.length) return fromCal;
  const fromAgent = uniq((c.agentIds || []).map(id => c.agentMarket(id)));
  if (fromAgent.length) return fromAgent;
  return MARKETS.CODES.slice();
}

/* ---------- the place ---------- */

/* every street-like piece of a text: a run of 2-6 words that starts with a number */
function streetsIn(text) {
  const words = String(text || '').split(/\s+/).map(w => w.replace(/^[^\w]+|[^\w]+$/g, '')).filter(Boolean);
  const out = [];
  for (let i = 0; i < words.length; i++) {
    if (!/^\d/.test(words[i])) continue;
    for (let n = 2; n <= 6 && i + n <= words.length; n++) out.push(words.slice(i, i + n).join(' '));
  }
  return out;
}

function unitOfPlace(p) { return p.key && p.key.split('|').length > 2 ? p.key.split('|')[2] : ''; }

function candidates(group, places, ctx) {
  const markets = marketsFor(group, ctx);
  const texts = [];
  (group.copies || []).forEach(c => { texts.push(even(locationOf(c)), even(titleOf(c))); });
  const streets = [];
  texts.forEach(t => streetsIn(t).forEach(s => streets.push(s)));
  if (!streets.length) return [];
  /* units the event names: after " - " or a comma in the location, or any word of the title */
  const units = new Set();
  texts.forEach(t => {
    const sp = ADDR.splitName(t);
    if (sp.unit) units.add(ADDR.unitKey(sp.unit));
    t.split(/[\s,;:|]+/).forEach(w => { const k = ADDR.unitKey(w); if (k && /\d/.test(k)) units.add(k); });
  });
  const hits = (places || []).filter(p => {
    if (p.market && markets.indexOf(p.market) === -1) return false;
    return streets.some(s => ADDR.sameStreet(even(p.address), s));
  });
  const rank = p => {
    const u = unitOfPlace(p);
    /* the house number and street numbers are not units */
    const street = new Set(ADDR.normalize(p.address).toUpperCase().split(' '));
    const named = Array.from(units).filter(k => !street.has(k));
    if (u && named.indexOf(u) !== -1) return 0;   // the unit the event names
    if (!u) return named.length ? 2 : 0;          // a house, or a place with no unit
    return 1;                                     // another unit in the same building
  };
  return hits.map((p, i) => ({ p, i, r: rank(p) })).sort((a, b) => a.r - b.r || a.i - b.i).slice(0, MAX).map(x => x.p);
}

/* ---------- the deal ---------- */

function dayOf(x) {
  if (x instanceof Date) return x.toISOString().slice(0, 10);
  const m = /^\d{4}-\d\d-\d\d/.exec(String(x || ''));
  return m ? m[0] : '';
}
function closeDay(p) {
  const ms = p.milestones || {};
  const cm = ms.closedOn;
  return dayOf(typeof cm === 'string' ? cm : cm && cm.on) || dayOf((p.core || {}).closeDate);
}
function madeAt(p) { return String(p.created_at || p.createdAt || p.updated_at || ''); }
function newest(xs) { return xs.slice().sort((a, b) => madeAt(b) < madeAt(a) ? -1 : madeAt(b) > madeAt(a) ? 1 : 0)[0] || null; }

/* were we listing it that day? null when the deal doesn't say (closed with no date, off the market) */
function listedOn(deal, day) {
  if (!deal || (deal.side || 'list') === 'buy') return null;
  if (LIVE.indexOf(deal.stage) !== -1) return true;
  const c = CLOSED.indexOf(deal.stage) !== -1 && closeDay(deal), d = dayOf(day);
  return d && c ? d <= c : null;
}

function dealOn(place, deals, day) {
  const id = place && typeof place === 'object' ? place.id : place;
  const mine = (deals || []).filter(d => d.place_id === id || d.placeId === id);
  if (!mine.length) return null;
  const listing = mine.filter(d => (d.side || 'list') !== 'buy');
  if (!listing.length) return newest(mine);
  const d = dayOf(day);
  const live = listing.filter(x => listedOn(x, d));
  return newest(live) || newest(listing);
}

module.exports = { candidates, dealOn, listedOn, marketsFor, streetsIn, MAX };
