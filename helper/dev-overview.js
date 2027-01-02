/* ============================================================
   DEV OVERVIEW — a development's units on Elliman and its open work, worked out for
   dev_projects.overview (new-dev plan, A3). Pure: it reads nothing; the caller hands it rows
   already read (B3 does the reads, filtered by id).

     unitsOf(dev, { deRows, houses, changes, now })
         → { total, seen, listed, contract, sold, offElliman, left, listedOn, contractOn, approx: true, typed?, own? } (typed: the total is facts.units;
           own: { listed, contract, sold }, new houses Elliman doesn't show, by their own stage. Never in the other counts, which are Elliman's;
           GVC_DEVMS.unitsNow adds them; open: { sale, rent }, only on a building with no typed number, whose total is 0: how many homes it has isn't known,
           so a page says what is for sale and never "of" anything; rental: { rent }, on a building whose every listing here is a rental: how many are for
           rent now. The homes with no listing may be rented, so a page says "49 homes, 2 for rent" and never that any are left: GVC_DEVMS.rentWord)
           dev      the dev_projects row (facts.units, when set, is the total)
           houses   properties where dev_project_id = dev.id: { id, side, stage, de_listing_id, kind, unit }
           deRows   de_listings linked to those deals: { de_listing_id, kind, property_id, first_seen,
                    last_seen, gvc_listed, ignored, status, unit, street }
           changes  changes rows for those deals, field 'stage': { property_id, old_value, new_value, source, at }
         Rules (the plan's Definitions):
           - only sale-kind, GVC-listed, not ignored rows linked to a deal that isn't side 'buy'
           - one unit per unit key (address-aliases unitKey), as dev-units.js groups them
           - a unit is gone when every row is over 30 days unseen and none is Sold (dev-units.js
             stageOf); a gone unit isn't seen on Elliman, so it counts as left
           - total = facts.units, else the homes a house development is known to have (workspace-data.js homesOf). Houses with neither: each different
             home once, listed here or on Elliman, a sold one too. A building with neither: 0, not known
           - left = total − contract − sold (never below 0)
           - listedOn = the earliest change moving a unit's deal to Live; contractOn = the earliest
             Elliman change to In contract or Archived. Only a move from another stage counts: a deal's
             first stage, and first_seen, are the day we first read the unit, so they are never a day here
     openOf(schedule, now)
         → [{ label, on, section? }] every open work item with a target date, earliest first, at most 300 (every late one counts)
     stepsOf(schedule)
         → { done, total } over every work item, the count the development's own page shows; null with no schedule
     lastDoneOf(schedule)
         → the day the newest finished step was ticked, or null (stuck.js: a development that hasn't moved)
   ============================================================ */
'use strict';

const A = require('../assets/js/address-aliases.js');
const B = require('../assets/js/dev-build.js');
const W = require('../assets/js/workspace-data.js');
const SEES = require('../assets/js/who-sees.js');
const { mapStage } = require('./de/status.js');

const GONE_DAYS = 30, OPEN_MAX = 300;
const day = s => (s ? String(s).slice(0, 10) : null);
const earliest = list => list.filter(Boolean).sort()[0] || null;
/* changes.new_value is jsonb: a bare string, or a string inside JSON */
function valueOf(v) {
  if (v == null) return '';
  if (typeof v === 'string') { try { const p = JSON.parse(v); return typeof p === 'string' ? p : v; } catch (e) { return v; } }
  return String(v);
}

function unitsOf(dev, o) {
  o = o || {};
  const now = Date.parse(o.now || new Date().toISOString());
  const houses = o.houses || [], changes = o.changes || [];
  const moved = c => valueOf(c.old_value) !== '';   // it had a stage before: a real move, not a first reading
  const deals = new Map(houses.map(h => [h.id, h]));
  const sell = id => { const h = deals.get(id); return !!h && h.side !== 'buy'; };

  // the units: sale rows we listed, grouped by unit. A row linked to our own listing before its Elliman page was ever checked has no
  // answer in gvc_listed (null), and it is ours; only a plain no (false) is another broker's
  const groups = new Map();
  for (const d of o.deRows || []) {
    if (!d || d.gvc_listed === false || d.ignored || (d.kind || 'sale') !== 'sale' || !sell(d.property_id)) continue;
    let mapped;
    try { mapped = mapStage({ status: d.status }); } catch (e) { continue; }   // a status Elliman added: left alone
    const key = A.unitKey(d.unit);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ d, mapped });
  }
  const seenAt = d => { const t = d.last_seen ? Date.parse(d.last_seen) : NaN; return isNaN(t) ? Infinity : t; };
  let seen = 0, listed = 0, contract = 0, sold = 0;
  const listDays = [], unitDeals = new Set(), shown = new Set(), units = [], onSale = [];
  for (const rows of groups.values()) {
    const soldRow = rows.find(r => r.mapped === 'Sold');
    const rep = soldRow || rows.slice().sort((a, b) => seenAt(b.d) - seenAt(a.d))[0];
    const last = seenAt(rep.d);
    const gone = !soldRow && last !== Infinity && now - last > GONE_DAYS * 86400000;
    rows.forEach(r => unitDeals.add(r.d.property_id));
    if (gone) continue;
    rows.forEach(r => shown.add(r.d.property_id));
    seen++; units.push(rep.d.unit);
    if (rep.mapped === 'Sold') sold++;
    else if (rep.mapped === 'In contract') contract++;
    else if (rep.mapped === 'Live') { listed++; onSale.push(rep.d.unit); }
    // the day this unit went on Elliman: its deal's move to Live
    const ids = new Set(rows.map(r => r.d.property_id));
    listDays.push(earliest(changes.filter(c => ids.has(c.property_id) && moved(c) && valueOf(c.new_value) === 'Live').map(c => day(c.at))));
  }

  const facts = (dev && dev.facts) || {};
  // a new house Elliman doesn't show speaks by its own stage; where a unit has two deals, the open one does (a resale after a sale)
  const own = { listed: 0, contract: 0, sold: 0 }, byUnit = new Map(), linked = new Set((o.deRows || []).map(d => d && d.property_id));
  const houseKey = u => A.unitKey(String(u == null ? '' : u).replace(/^\s*(?:(?:house|home|lot|unit)\b)?[\s#.]*(?=\d)/i, ''));   // "House 1" and "1" are one house
  if (facts.kind === 'sfh') houses.filter(h => h.side === 'list' && h.kind !== 'rental').forEach(h => { const k = houseKey(h.unit); byUnit.set(k, (byUnit.get(k) || []).concat(h)); });
  for (const hs of byUnit.values()) {
    if (hs.some(h => shown.has(h.id))) continue;
    const is = s => hs.some(h => h.stage === s);
    if (hs.some(h => ['Sold', 'Archived', 'Off market', 'In contract', 'Live'].indexOf(h.stage) === -1)) continue;   // one being got ready again
    if (is('In contract')) own.contract++; else if (is('Live')) { if (hs.some(h => h.stage === 'Live' && !linked.has(h.id))) own.listed++; } else if (is('Sold')) own.sold++;
  }
  const typed = Number.isInteger(+facts.units) && +facts.units > 0, homes = W.homesOf(dev), unknown = !typed && !homes && facts.kind !== 'sfh';
  // never the number of listings: a home for sale and for rent has two, and a sold one's may be archived
  const each = list => new Set(list.map(houseKey)).size, onHere = houses.filter(h => h.side === 'list' && h.stage !== 'Archived' && h.stage !== 'Off market');
  const total = typed ? +facts.units : homes || (unknown ? 0 : each(onHere.map(h => h.unit).concat(units)));
  const live = k => onHere.filter(h => h.stage === 'Live' && (h.kind === 'rental') === k && (k || !unitDeals.has(h.id))).map(h => h.unit);
  const open = unknown ? { sale: each(live(false).concat(onSale)), rent: each(live(true)) } : null;
  const ours = houses.filter(h => h.side === 'list'), rental = facts.kind !== 'sfh' && !homes && !groups.size && ours.length && ours.every(h => h.kind === 'rental') ? { rent: each(live(true)) } : null;
  const contractOn = earliest(changes.filter(c => unitDeals.has(c.property_id) && c.source === 'DE' && moved(c) &&
    ['In contract', 'Archived'].includes(valueOf(c.new_value))).map(c => day(c.at)));
  return Object.assign({
    total, seen, listed, contract, sold,
    offElliman: Math.max(0, total - seen),
    left: Math.max(0, total - contract - sold),
    listedOn: earliest(listDays), contractOn, approx: true
  }, typed ? { typed: true } : {}, open ? { open } : {}, rental ? { rental } : {}, own.listed + own.contract + own.sold ? { own } : {});
}

function openOf(schedule) {
  const shown = new Set(SEES.withoutLand((schedule && schedule.tasks) || []).map(t => t && t.gid));   // a step under one an agent isn't shown goes with it
  return B.workItems(schedule)
    .filter(t => !t.completed && t.dueOn)
    .sort((a, b) => (a.dueOn < b.dueOn ? -1 : a.dueOn > b.dueOn ? 1 : 0))
    .slice(0, OPEN_MAX)
    .map(t => Object.assign({ label: t.name, on: day(t.dueOn) }, t.section ? { section: t.section } : {}, shown.has(t.gid) ? {} : { land: true }));   // its section: who-sees.js hides the land steps from an agent by it
}

function stepsOf(schedule) {
  const items = B.workItems(schedule);
  return items.length ? { done: items.filter(t => t.completed).length, total: items.length } : null;
}

function lastDoneOf(schedule) {
  return ((schedule || {}).tasks || []).filter(t => t && t.completed && t.completedAt).map(t => day(t.completedAt)).sort().pop() || null;
}

module.exports = { unitsOf, openOf, stepsOf, lastDoneOf, GONE_DAYS, OPEN_MAX };
