/* ============================================================
   THE TRACK RECORD (stage R5, second half): every closed deal in one set, built from three places.

     1. the team's sold list ("All Sold", imported by hand into deal_sold_list): sales in all three markets
     2. Asana's listing tasks (asana_tasks): what closed since, both sides, sales and rentals; and buy-side deals
        under contract
     3. the deal sheets (deal_records, New York): a sale's side, agents, and a price or date the others lack
        (never one whose deal fell through, 0065: the next sale of that home is not it)
     4. New Jersey sales by TJ, Marli and James since July 2024 that none of those has, from the MLS (mls-sales.js, 0067)

     node helper/deals/closings.js --list "<workbook>"            a dry run: what the set would be, in counts
     node helper/deals/closings.js --list "<workbook>" --apply    replaces the sold list, then the set
     node helper/deals/closings.js now                            the daily job, by hand
         --force   goes with --apply or now: lets a set through that really did get more than 20 rows shorter

   build(inputs) is pure and does all the deciding. The whole set is built again every time and nothing is remembered
   from the last run, so the same inputs give the same rows whatever order they come in, and a mistake is fixed where
   it is: in Asana, or in the sold list.

   THE RULES
   - When unsure, hold it: a missing deal is a line in a report, a doubled one is a wrong total in front of a client.
     A held task is counted by reason in the log and named by its gid in a hand run. It is never guessed at.
   - A task's name is taken only when every word of it is accounted for (readName): a surname or a note after a dash
     never becomes a town, a unit or an address.
   - A home sold and then put back on the market on its old task keeps its old sale (MAP.soldBefore): its closing date is the one the workspace
     logged, or the field's while it still holds the old one, and its agents are the ones it had then. With no date known it is held.
   - Asana's own price is never used: it is usually the asking price.
   - A buyer's or tenant's deal under contract takes its stage, dates and agents from its own tasks, never the listing's agents; an agent
     reads it only through client_deals() (0083), and a choice made in the workspace is laid over it there, never written here.
   - No name of a client, no address and no price is ever printed or logged. Gids and sheet row numbers are.
   - Written only through replace_deal_sold_list and replace_deal_closings (migration 0048), whole sets at a time.
   - The daily job (04:45) costs nothing: no Claude, Google or Asana call (the map's two address services are free). One run a New York day, kept in
     <home>\closings-run.json and written before the first read. It stops, writing nothing, when a read passes 3,000
     rows, when the sold list is empty, or when Asana was last read in full more than 3 days ago.

   - The same sale typed twice in the sold list (every column the same) counts once: `twice` in the report names the rows.
   - An address no service could place is put right in deal_address_fixes (address-fixes.js), spelling and spot, never in the set itself or the team's sheet.
   - Asana's City/Hood decides nothing about which deals are one, unless the sold list has that town; a row with no other town shows it.
   - A zip is the address service's where the address was placed (deal_points): the sold list's own has slips in it.
   - After the set is saved, the morning job looks up at most 25 new addresses for the map (points.js; free).

   scripts/test-closings.js holds this file to all of it.
   ============================================================ */
'use strict';

const fs = require('fs'), path = require('path');
const A = require('../../assets/js/address-aliases.js');
const FIX = require('./address-fixes.js');
const GP = require('../../assets/js/places.js');
const MAP = require('../../assets/js/asana-map.js');
const G = require('./guard.js');
const C = require('../fub/counts.js');
const { addrOf, saleRentOf, isDuplicate, withoutDuplicate } = require('../asana/link.js');
const { findPlace } = require('../place-store.js');
const { keyOf } = require('../../assets/js/track-map.js');
const MLS = require('./mls-sales.js');

const BESIDE = 14, NEAR = 60, AFTER_CONTRACT = 270, SHEET_YEAR = 366;   // days
const OURS = 'our own purchase', ASK = 'our own purchase or a client\'s, not said yet';
const MAX_ROWS = 3000, STALE_DAYS = 3, RUN_FILE = 'closings-run.json', AT = [4, 45];
const SIDES = { 'list side': 'list', 'list (direct)': 'list', 'landlord': 'list', 'buy side': 'buy', 'buy (direct)': 'buy', 'tenant': 'buy', 'direct': 'both', 'both sides': 'both' };
const MARKET_OF_STATE = { NY: 'NYC', NJ: 'NJ', FL: 'FL' };

/* ---------------- small things ---------------- */
const blank = v => v === null || v === undefined || String(v).trim() === '';
const str = v => (blank(v) ? null : String(v).replace(/\s+/g, ' ').trim());
const day = v => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null);
/* a day the calendar has: 2027-02-30 is none (the database would refuse the whole set for it) */
const realDay = v => { const d = day(v), at = d ? Date.parse(d + 'T00:00:00Z') : NaN; return !isNaN(at) && new Date(at).toISOString().slice(0, 10) === d ? d : null; };
const daysFrom = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);   // b − a
const dayIn = v => day(v && typeof v === 'object' ? v.on : v);   // a logged date, plain or { on }
const near = (a, b) => Math.abs(daysFrom(a, b)) <= NEAR;
const byGid = (a, b) => a.length - b.length || (a < b ? -1 : a > b ? 1 : 0);
const norm = s => String(s || '').replace(/[^\p{L}\p{N}\s/&-]/gu, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
const shapesOk = (...vals) => vals.every(v => blank(v) || !G.SHAPES.some(re => re.test(String(v))));
const zipOf = v => { const m = /^\s*(\d{5}(?:-\d{4})?)\s*$/.exec(String(v === null || v === undefined ? '' : v)); return m ? m[1] : null; };
const words = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean);

/* ---------------- reading a task's name ---------------- */
const TYPE = /^(street|st|avenue|ave|av|road|rd|lane|ln|place|pl|drive|dr|court|ct|boulevard|blvd|way|terrace|ter|circle|cir|parkway|pkwy|square|sq|plaza|plz|highway|hwy|trail|trl|broadway|bowery)$/;
const COMPASS = /^(n|s|e|w|north|south|east|west|ne|nw|se|sw)$/;
const UNIT_WORD = /^(unit|apt|apartment|suite|ph|penthouse|floor|house)$/;
const NYC_TOWN = /^(new york|new york city|nyc|manhattan|brooklyn|queens|bronx|the bronx|staten island)$/;
const ONE = '(?:[a-z]{0,2}\\d{1,5}[a-z]{0,2}|[a-z]|\\d{1,3}-\\d{1,3}|\\d{1,2}(?:st|nd|rd|th))';
const UNIT = new RegExp('^(?:(?:unit|apt\\.?|apartment|#)\\s*)?(?:' + ONE + '(?:\\s*[&/]\\s*' + ONE + ')?|(?:ph|penthouse|th)[\\s-]*(?:' + ONE + ')?|garden|(?:house|floor|fl)\\s*\\d{1,2}|\\d{1,2}(?:st|nd|rd|th)?\\s+(?:floor|fl))$', 'i');

/* a town is only "the same" when both sides name one: GVC_PLACES.sameTown says yes when either is blank */
const named = t => !GP.sameTown(t, '\u0001');
const oneTown = (a, b) => named(a) && named(b) && GP.sameTown(a, b);

function streetOk(street, listed) {
  if (listed && listed.has(A.normalize(street))) return true;   // the team's own list has this street, whatever its shape
  const w = street.toLowerCase().replace(/[.,]/g, ' ').trim().split(/\s+/);
  let last = -1;
  for (let i = 1; i < w.length; i++) if (TYPE.test(w[i])) last = i;
  if (last > 0 && w.slice(last + 1).every(x => COMPASS.test(x))) return true;
  const rest = w.slice(1).filter(x => !COMPASS.test(x));
  if (rest.length === 1) return true;                            // "401 E 89", "176 E71"
  const s = w.join(' ');
  return /\spark (n|s|e|w|north|south|east|west)$/.test(s) || /\s(avenue|ave) [a-z]$/.test(s) || /\s(route|rte|rt|highway|hwy) \d+$/.test(s);
}

/* name → { street, unit, town, zip } or { why }. ctx = { market, cityHood, streets: Set, towns: [] } (the sold list's, in
   that market). Every word of the name has to land in the street, the unit or the town. */
function readName(name, ctx) {
  let s = String(name || '').replace(/\s+/g, ' ').trim();
  s = s.replace(/[\s,-]*(?:\(\s*rental\s*\)|\brental)\s*$/i, '');
  let zip = null;
  const z = /^(.*(?:,|\b(?:NJ|NY|FL|New Jersey|New York|Florida))\s*.*?)[\s,]+(\d{5}(?:-\d{4})?)$/i.exec(s);
  if (z && !/(?:unit|apt\.?|apartment|#|-)$/i.test(z[1].trim())) { zip = z[2]; s = z[1].trim(); }
  if (!/\d(?:st|nd|rd|th)?\s+FL$/i.test(s)) s = s.replace(/[\s,]+(?:NJ|NY|FL|New Jersey|Florida)\.?$/i, '');
  s = s.replace(/([a-z0-9.])\s+((?:unit|apt\.?|apartment|suite|#)\s*[\w-]+)$/i, '$1, $2');   // "4 Example Blvd Unit 12", no comma
  const a = addrOf(s);
  if (!/^\d[\dA-Za-z/-]*\s+\S/.test(a.street)) return { why: 'no street number' };
  if (!streetOk(a.street, ctx.streets)) return { why: 'words in the street that are not the street' };
  let town = str(a.town);
  if (town && ctx.market === 'NYC') {
    if (!NYC_TOWN.test(town.toLowerCase())) return { why: 'a town that is not known' };
  } else if (town && !(ctx.towns || []).some(t => oneTown(t, town)) && !oneTown(ctx.cityHood, town)) return { why: 'a town that is not known' };
  const have = words(a.street).concat(words(a.unit), words(a.town));
  const over = words(s).filter(w => { const i = have.indexOf(w); if (i === -1) return true; have.splice(i, 1); return false; });
  if (over.some(w => !(a.unit && UNIT_WORD.test(w)))) return { why: 'words left over in the name' };
  if (a.unit && !UNIT.test(a.unit.trim())) return { why: 'a unit that is more than a unit' };
  if (!shapesOk(a.street, a.unit, town, s)) return { why: 'a number shaped like a private one' };
  return { street: a.street, unit: str(a.unit), town: ctx.market === 'NYC' ? null : town, zip };
}

/* ---------------- one place, and two that look like one ---------------- */
/* a unit as it is compared (unitKey), and House 1 is 1, 1st is 1 */
function unitOf(u) {
  return A.unitKey(String(u || '').replace(/^\s*house\s+(?=[a-z0-9]+\s*$)/i, '').replace(/^\s*(\d+)(?:st|nd|rd|th)\s*$/i, '$1'));
}
function spot(market, address, unit, town) {
  const u = unitOf(unit);
  return { market, address, unit: u, parts: String(unit || '').split(/[/&]/).map(unitOf).filter(Boolean), town: market === 'NYC' ? null : town || null, key: GP.placeKey({ address, unit: u }, market) };
}
const samePlace = (a, b) => a.market === b.market && a.key === b.key && !!a.key && GP.samePlace(a, b);

function within2(a, b) {   // spelled within two letters of each other
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 2) return false;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length] <= 2;
}
const PLAIN_TYPE = /^(street|avenue|road|lane|place|drive|court|boulevard|way|terrace|circle|parkway|square|plaza|highway|hwy|trail)$/;
function streetWords(address) {
  const w = A.full(GP.cleanStreet(address)).split(' '), core = w.slice(1).filter(x => !COMPASS.test(x) && !PLAIN_TYPE.test(x));
  return { no: w[0], words: core.length ? core : w.slice(1) };
}
function lookAlike(a, b) {   // a, b: { spot, kind, on }
  if (a.spot.market !== b.spot.market || a.kind !== b.kind || samePlace(a.spot, b.spot)) return false;
  if (a.on && b.on && !near(a.on, b.on)) return false;
  // two homes in one building are two deals; "6B/SR14" and "6B" are one home and its storage room
  if (a.spot.unit && b.spot.unit && a.spot.unit !== b.spot.unit && !a.spot.parts.some(x => b.spot.parts.indexOf(x) !== -1)) return false;
  const x = streetWords(a.spot.address), y = streetWords(b.spot.address);
  return x.no === y.no && x.words.some(p => y.words.some(q => p === q || (!/\d/.test(p + q) && within2(p, q))));
}

/* ---------------- the sold list ---------------- */
/* the tab's lines as sold-list.py gives them → { lines, dropped: [{ row, why }] } */
function linesOf(raw) {
  const lines = [], dropped = [];
  (raw || []).forEach(r => {
    const market = MARKET_OF_STATE[String(r.state || '').trim().toUpperCase()], no = str(r.no), street = str(r.street), price = Number(r.price), on = day(r.closed);
    const address = no && street ? no + ' ' + street : null, unit = str(r.unit), town = str(r.city);
    const why = !market ? 'a State other than NY, NJ or FL' : !no || !/^\d/.test(no) ? 'no house number' : !street ? 'no street' : blank(r.price) || !(price > 0) ? 'no price' : !on ? 'no date'
      : !shapesOk(address, unit, town) ? 'a number shaped like a private one' : null;
    if (why) dropped.push({ row: r.row, why });
    else lines.push({ market, address, unit, town, zip: zipOf(r.zip), price, closed_on: on, row: r.row });
  });
  return { lines, dropped };
}

/* one sale typed twice: every column the same, and the line says which home it was (a New York line with no unit could be two
   apartments in one building) → { once, twice: [[row, row]] } */
function onceEach(list) {
  const seen = new Map(), once = [], twice = [];
  list.forEach(l => {
    const k = l.market === 'NYC' && blank(l.unit) ? null : JSON.stringify([l.market, norm(l.address), norm(l.unit), norm(l.town), zipOf(l.zip), Number(l.price), day(l.closed_on)]);
    if (k && seen.has(k)) { twice.push([seen.get(k).row || null, l.row || null]); return; }
    if (k) seen.set(k, l);
    once.push(l);
  });
  return { once, twice };
}

/* ---------------- the whole set ---------------- */
/* inputs: { points, fixes, list, tasks, properties, places, buildings, records, people, lastFull, today, listings, roster, initials }
   → { rows, counts, held: [{ gid, why, with }], groups: [[gid]], gaps: [gid], closePairs: [[row, row]], twice: [[row, row]] } */
function build(o) {
  const held = [], hold = (t, why, w) => { held.push({ gid: t.gid, why, with: (w || []).slice().sort() }); };
  const marketOf = {}; Object.keys(o.listings).forEach(m => { marketOf[o.listings[m]] = m; });
  const props = new Map((o.properties || []).map(p => [p.id, p]));
  const fix = o.fixes || FIX.make([]);
  const counts = { list: (o.list || []).length, notSeen: 0, duplicates: 0 };

  /* step 1: the list. Its lines never join each other */
  const { once, twice } = onceEach((o.list || []).map(l => Object.assign({}, l, { address: fix.right(l), typed: l.address })));   // spelled right before anything is matched
  counts.twice = twice.length;
  const lines = once.map(l => ({ line: l, kind: 'sale', on: day(l.closed_on), spot: spot(l.market, l.address, l.unit, l.town), tasks: [] }));
  const lastDay = lines.reduce((d, r) => (r.on > d ? r.on : d), '');
  const about = {};
  ['NYC', 'NJ', 'FL'].forEach(m => { const own = lines.filter(r => r.spot.market === m); about[m] = { market: m, streets: new Set(own.map(r => A.normalize(r.line.address))), towns: own.map(r => r.line.town).filter(Boolean) }; });

  /* our own purchases: a buy-side sale on one of our developments' lots, or beside a TJ New Dev task */
  const lots = [];
  (o.places || []).forEach(p => { if (p.dev_project_id && /\|(HOUSE\d+)?$/.test(p.key || '')) lots.push({ market: p.market, street: p.address, town: p.town }); });
  (o.tasks || []).forEach(t => {
    if (norm(t.section) !== 'tj new dev' && !(t.history || []).some(h => norm(h.from) === 'tj new dev' || norm(h.to) === 'tj new dev')) return;
    const a = addrOf(t.name); lots.push({ market: marketOf[t.project_gid], street: a.street, town: a.town });
  });
  // our side's own tasks, as the last full read saw them: a buyer's deal beside one of them is a client's (MAP.boughtFromUs)
  const sellers = (o.tasks || []).filter(t => marketOf[t.project_gid] && !isDuplicate(t.name) && o.lastFull && Date.parse(t.last_seen) >= Date.parse(o.lastFull));
  /* why a purchase stays out of the record: ours because the workspace or a person says so, or at an address of ours and nobody has said; '' for a client's */
  const ours = (t, task) => {
    const p = props.get(t.gone_id), said = (o.answers || []).find(a => String(a.task_gid) === String(t.gid));
    if (said) return said.ours === true ? OURS : '';   // ops or an admin answered (0091)
    if (p && p.side === 'buy') return OURS;
    if (!lots.some(l => l.market === t.spot.market && l.street && A.sameStreet(t.spot.address, l.street) && GP.sameTown(t.spot.town, l.town))) return '';
    return task && MAP.boughtFromUs(task, sellers.filter(x => x.project_gid === task.project_gid)) ? '' : ASK;
  };

  /* the addresses a home had before they were corrected, by its log (oldest change first): the sold list may still have the old one */
  const before0 = (log, now, market, street, unit, town) => {
    const old = [];
    for (let i = log.length - 1, ad = street, un = unit; i >= 0; i--) {
      const c = log[i]; if (c.field !== 'address' && c.field !== 'unit') continue;
      if (c.field === 'address') ad = str(c.old_value) || ad; else un = str(c.old_value);
      const s = spot(market, fix.right({ market, address: ad, town }), un, town);
      if (!samePlace(s, now) && !old.some(x => samePlace(x, s))) old.push(s);
    }
    return old;
  };
  const logOf = t => !t.property_id ? [] : (o.changes || []).filter(c => c.property_id === t.property_id).sort((x, y) => (x.at < y.at ? -1 : x.at > y.at ? 1 : 0));
  const placeOf = (t, market) => {   // the name's address, with the town it gives, else City/Hood when the sold list knows it; never one for New York
    const f = t.fields || {}, a = readName(t.name, Object.assign({ cityHood: f['📍 City/Hood'] }, about[market])), hood = str(f['📍 City/Hood']);
    return { a, hood, town: market === 'NYC' ? null : a.town || (hood && about[market].towns.some(x => oneTown(x, hood)) ? hood : null) };
  };
  const isRental = t => /^(tenant|landlord)$/i.test(String((t.fields || {})['Deal Side']).trim()) || MAP.stageOf(t).stage === 'Rented' || saleRentOf(t) === 'rental';
  /* the days a task was done, by Asana's own history (each move to Complete or Closed) */
  const soldWord = h => (h.type === 'status' && MAP.stageOf({ section: null, fields: { 'Listing Status': h.to } }).stage) || (h.type === 'section' && MAP.stageOf({ section: h.to, fields: {} }).stage) || null;
  const entered = (t, stages) => (t.history || []).filter(h => h.at && stages.includes(soldWord(h))).map(h => C.nyDay(new Date(h.at))).sort();
  /* every purchase the workspace or a person says is ours, when its task was since removed, marked [Duplicate] or moved to TJ New Dev too: what they said stays true.
     `on` is the day it was finished: its Closing Date, else the day Asana says it moved to Complete. One still under way, or that fell through, has
     none, and neither has one whose two days disagree (a year typed wrong) or that moved to Complete at two different times */
  const mine = [], sold = [];   // sold: every other sale of ours there, which is never our purchase: { spots, the days it was done, the day it first went under contract }
  let unsure = 0;   // answered "It's ours", and no sale can be told to be it
  (o.tasks || []).forEach(t => {
    const market = marketOf[t.project_gid], f = t.fields || {}, side = SIDES[String(f['Deal Side'] || '').trim().toLowerCase()] || 'list';   // no side said: it could be a sale of ours
    if (!market || (t.kind && t.kind !== 'listing') || isRental(t)) return;
    const { a, town } = placeOf(Object.assign({}, t, { name: withoutDuplicate(t.name) }), market), stage = MAP.stageOf(t).stage, closing = day(f['🗓️ Closing Date']), moved = entered(t, ['Sold']);
    const lost = a.why ? spot(market, addrOf(withoutDuplicate(t.name)).street || '', null, null) : null;   // a name that can't be read: its street still counts
    const street = lost ? null : fix.right({ market, address: a.street, town }), here = lost || spot(market, street, a.unit, town), spots = [here].concat(lost ? [] : before0(logOf(t), here, market, a.street, a.unit, town));
    if (side !== 'buy') {
      const days = (closing ? [closing] : []).concat(moved), from = entered(t, ['Accepted offer', 'In contract', 'Sold'])[0] || null;
      if (days.length || from || ['Accepted offer', 'In contract', 'Sold'].includes(stage)) sold.push({ spots, days, from });
      return;
    }
    if (ours({ gid: t.gid, spot: here, gone_id: t.property_id || null }, t) !== OURS) return;
    const says = norm(f['Listing Status']), done = norm(t.section) === 'tj new dev' ? !says || says === 'tj new dev' || soldWord({ type: 'status', to: f['Listing Status'] }) === 'Sold' : stage === 'Sold';
    const end = moved.length && near(moved[0], moved[moved.length - 1]) ? moved[moved.length - 1] : null, past = closing && closing <= o.today ? closing : null;
    const on = !done || lost || (market !== 'NYC' && !town) ? null : past && end && daysFrom(end, past) > NEAR ? null : past || end;
    mine.push({ spots, on });
  });

  /* step 0: which tasks count, and what each one says */
  const closed = [], contract = [];
  (o.tasks || []).slice().sort((a, b) => byGid(a.gid, b.gid)).forEach(t => {
    const market = marketOf[t.project_gid], stage = MAP.stageOf(t).stage, f = t.fields || {}, side = SIDES[String(f['Deal Side'] || '').trim().toLowerCase()];
    if (!market || (t.kind && t.kind !== 'listing')) return;
    const done = stage === 'Sold' || stage === 'Rented', open = stage === 'Accepted offer' || stage === 'In contract';
    const log = logOf(t), closings = log.filter(c => c.field === 'closedOn');
    const held0 = day((t.fields || {})['🗓️ Closing Date']), known = closings.reduce((l, c) => l.concat(dayIn(c.old_value), dayIn(c.new_value)), [held0]).filter(Boolean);
    const before = MAP.soldBefore(t.history).filter(b => !b.slip || known.some(d => d > b.to));
    if (!done && !(open && side === 'buy') && !before.length) return;
    if (!o.lastFull || Date.parse(t.last_seen) < Date.parse(o.lastFull)) { counts.notSeen++; return; }
    if (isDuplicate(t.name)) { counts.duplicates++; return; }   // someone marked it [Duplicate] on purpose: listed nowhere (D167)
    if (!side) return hold(t, 'no Deal Side the record knows');
    const { a, hood, town } = placeOf(t, market);
    if (a.why) return hold(t, a.why);
    const rental = isRental(t);
    const street = fix.right({ market, address: a.street, town });
    const it = { gid: t.gid, side, hood: market !== 'NYC' && hood && /^[a-z][a-z .'-]{1,40}$/i.test(hood) ? hood : null, kind: rental ? 'rental' : 'sale', on: day(f['🗓️ Closing Date']), signed: day(f['🗓️ CS Date']) || day(f['🗓️ AO Date']),
      address: street, typed: a.street, unit: a.unit, town, zip: a.zip || zipOf(f['📍 Zip']), gone_id: t.property_id || null, agents: MAP.agentsOf(t, o.initials, o.roster).ids, spot: spot(market, street, a.unit, town) };
    it.old = before0(log, it.spot, market, a.street, a.unit, town);
    const own = side === 'buy' && it.kind === 'sale' && ours(it, t);   // a tenant's lease is never a purchase
    if (own) return hold(t, own);
    /* the sales before this one, on the same task */
    before.forEach((b, i) => {
      // the closing date as it stood when the home came back: a corrected one, never the slip it replaced, nor a day long after it was marked sold
      // (the next deal's plan); cleared a little sooner, the last it had
      const after = i ? before[i - 1].to : '', fits = d => d && d > after && d <= b.to && (!b.marked || daysFrom(b.marked, d) <= NEAR), n = closings.findIndex(c => day(c.at) >= b.to), then = n === -1 ? closings : closings.slice(0, n);
      const on = [n === -1 ? it.on : dayIn(closings[n].old_value)].concat(then.slice().reverse().reduce((l, c) => l.concat(dayIn(c.new_value), dayIn(c.old_value)), [])).find(fits);
      if (!on) return hold(t, 'sold before on the same task, and no closing date is known');
      // its agents and its kind as they were then: the first change since says what it was (Asana's Point Person is logged as suggestedAgentIds)
      const settled = b.marked && daysFrom(b.marked, b.to) > NEAR ? NEAR : null, since = x => (settled === null ? day(x.at) >= b.to : daysFrom(b.marked, day(x.at)) > settled);   // a fix just after the sale is its own
      const was = (k, ok) => { const c = log.find(x => x.field === k && since(x) && ok(x.old_value)); return c ? c.old_value : null; }, agents = was('suggestedAgentIds', Array.isArray) || was('agentIds', Array.isArray), real = v => v === 'sale' || v === 'rental', now = (props.get(t.property_id) || {}).kind, kind = was('kind', real) || (real(now) ? now : null);   // past Pitch the workspace's own kind never follows the task's name
      closed.push(Object.assign({}, it, { on, signed: null }, agents ? { agents } : {}, kind ? { kind } : {}));
    });
    const last = before.length ? before[before.length - 1].to : null;   // the old sale's dates, left on the task
    if (last && it.on && it.on <= last) it.on = null;
    if (last && it.signed && it.signed <= last) it.signed = null;
    if (!done && !(open && side === 'buy')) return;
    if (!done) {
      const whose = MAP.agentsOf(t, o.initials, o.roster), names = whose.ids.concat(whose.ask.map(x => '?' + x.toUpperCase()), whose.others.map(x => '?' + x.initials.toUpperCase())).sort();
      Object.assign(it, { was: it.kind, kind: it.kind + '|' + names.join(), stage, at: t.modified_at || '', offer_on: realDay(f['🗓️ AO Date']), signed_on: realDay(f['🗓️ CS Date']), closing_on: realDay(f['🗓️ Closing Date']) });
      if (t.completed_at) return hold(t, 'under contract but ticked complete'); contract.push(it); return;
    }
    if (it.on && it.on > o.today) return hold(t, 'a closing date still to come');
    closed.push(it);
  });
  const inOrder = (a, b) => (a.on || '').localeCompare(b.on || '') || byGid(a.gid, b.gid);
  const all = r => [r.spot].concat(r.tasks.map(t => t.spot));
  const fits = (it, r) => { const n = all(r).filter(s => samePlace(s, it.spot)).length; return n === all(r).length ? 'yes' : n ? 'part' : 'no'; };

  /* items → rows of one place each. Those that name a town first; one with no town joins only when a single row fits */
  function group(items, spanOk) {
    const rows = [], span = (r, it) => !spanOk || spanOk(r.tasks.concat([it]));
    const put = (list, first) => list.sort(inOrder).forEach(it => {
      const open = rows.filter(r => r.kind === it.kind && span(r, it)), yes = open.filter(r => fits(it, r) === 'yes'), part = open.filter(r => fits(it, r) === 'part');
      if (part.length || yes.length > 1) hold(it, 'could be more than one deal', part.concat(yes).map(r => r.tasks[0].gid));
      else if (yes.length) yes[0].tasks.push(it);
      else if (first) rows.push({ kind: it.kind, spot: it.spot, tasks: [it] });
      else late.push(it);
    });
    const late = [];
    put(items.filter(it => it.spot.town), true);
    put(items.filter(it => !it.spot.town), false);
    put(late.slice(), true);
    return rows;
  }

  /* step 2: closed tasks with a date */
  const free = [], moved = [];
  // the sold list's line at an address this task had before, unless another task is that home's own sale (one with no date yet counts). The buyer's and the
  // seller's task of one sale close together: when only one of them was put right, the other is this same sale, so it is no reason to count two
  const oneSale = (x, t) => x.side !== t.side && (!x.on || !t.on || Math.abs(daysFrom(x.on, t.on)) <= 7);
  const atOld = (r, t) => t.old.some(s => samePlace(r.spot, s)) && !closed.some(x => x !== t && x.kind === 'sale' && !oneSale(x, t) && samePlace(x.spot, r.spot) && (!x.on || near(x.on, r.on)));
  closed.filter(t => t.on).sort(inOrder).forEach(t => {
    if (t.kind === 'sale') {
      const hit = lines.filter(r => samePlace(r.spot, t.spot) && near(r.on, t.on));
      if (hit.length === 1) { hit[0].tasks.push(t); return; }
      if (hit.length) return hold(t, 'two lines of the sold list fit it');
      if (lines.some(r => lookAlike(r, t))) return hold(t, 'the sold list has one much like it');
      if (t.old.length) { moved.push(t); return; }   // judged once every line has its own task
      if (t.on <= lastDay && lines.some(r => samePlace(r.spot, t.spot))) return hold(t, 'the sold list has this home on another date');
    }
    free.push(t);
  });
  moved.forEach(t => { if (lines.some(r => near(r.on, t.on) && atOld(r, t))) hold(t, 'the sold list has it at the address it had before');
    else if (t.on <= lastDay && lines.some(r => samePlace(r.spot, t.spot))) hold(t, 'the sold list has this home on another date'); else free.push(t); });
  const dated = group(free, ts => { const d = ts.map(t => t.on).sort(); return daysFrom(d[0], d[d.length - 1]) <= NEAR; });
  dated.forEach(r => { r.on = r.tasks.map(t => t.on).sort()[0]; });

  /* step 3: closed tasks with no date, all judged against the rows as they stand now */
  const undated = closed.filter(t => !t.on), known = lines.concat(dated), alone = [], joins = [];
  undated.forEach(t => {
    const at = known.filter(r => r.kind === t.kind && fits(t, r) !== 'no'), follows = r => { const n = daysFrom(t.signed, r.on); return n >= 0 && n <= AFTER_CONTRACT; };
    const hit = t.signed ? at.filter(follows) : [];
    if (hit.length === 1 && fits(t, hit[0]) === 'yes') { joins.push([hit[0], t]); return; }
    if (at.length) return hold(t, 'no closing date, and the home has another deal', at.reduce((l, r) => l.concat(r.tasks.map(x => x.gid)), []));
    const twins = undated.filter(x => x !== t && x.kind === t.kind && samePlace(x.spot, t.spot));
    if (twins.length) return hold(t, 'no closing date, and another task like it', twins.map(x => x.gid));
    if (t.kind === 'sale' && lines.some(r => lookAlike(r, t) && (!t.signed || follows(r)))) return hold(t, 'no closing date, and the sold list has one much like it');
    if (t.kind === 'sale' && lines.some(r => (!t.signed || follows(r)) && atOld(r, t))) return hold(t, 'the sold list has it at the address it had before');
    alone.push({ kind: t.kind, spot: t.spot, on: null, tasks: [t] });
  });
  joins.forEach(j => j[0].tasks.push(j[1]));
  /* a line or a row that took two tasks which disagree on the town keeps neither guess: both are held */
  known.forEach(r => {
    const odd = r.tasks.filter(t => r.tasks.some(x => x !== t && !samePlace(x.spot, t.spot)));
    if (!odd.length) return;
    odd.forEach(t => hold(t, 'could be more than one deal', odd.filter(x => x !== t).map(x => x.gid)));
    r.tasks = r.tasks.filter(t => odd.indexOf(t) === -1);
  });

  /* rows made from tasks alone: of two that look like one deal spelled two ways, one stays */
  const first = r => r.tasks.map(t => t.gid).sort(byGid)[0], kept = [];
  dated.concat(alone).filter(r => r.tasks.length)
    .sort((a, b) => (b.spot.unit ? 1 : 0) - (a.spot.unit ? 1 : 0) || (b.on ? 1 : 0) - (a.on ? 1 : 0) || byGid(first(a), first(b)))
    .forEach(r => {
      const twin = kept.find(k => lookAlike(k, r));
      if (twin) r.tasks.forEach(t => hold(t, 'much like another deal', [first(twin)]));
      else kept.push(r);
    });

  /* step 4: buy-side deals under contract; they never touch the closed ones. One row for a place, a kind and the people Asana names (`kind` holds
     both here, initials we don't know included), so nobody is ever given another agent's deal */
  const underway = group(contract, null);

  /* step 5: the deal sheets, for closed New York sales */
  const rows = lines.concat(kept), sales = rows.filter(r => r.kind === 'sale' && r.spot.market === 'NYC');
  const sheets = (o.records || []).filter(d => !d.gone_at && !d.fell_at && !blank(d.address)).map(d => ({ d, spot: spot('NYC', fix.right({ market: 'NYC', address: d.address }), d.unit, null), price: d.sale_price === null || d.sale_price === undefined ? null : Number(d.sale_price), on: day(d.closing_date) }));
  const pairs = [];
  sheets.forEach(s => {
    const here = sales.filter(r => samePlace(r.spot, s.spot)), alsoSheets = sheets.filter(x => samePlace(x.spot, s.spot)).length;
    here.forEach(r => {
      const price = r.line ? Number(r.line.price) : null, gap = r.on && s.on ? Math.abs(daysFrom(r.on, s.on)) : null;
      let by = null;
      if (price !== null && s.price !== null) { if (Math.round(price) === Math.round(s.price) && (gap === null || gap <= SHEET_YEAR)) by = 0; }
      else if (gap !== null) { if (gap <= NEAR) by = 1; }
      else if (here.length === 1 && alsoSheets === 1) by = 2;
      if (by !== null) pairs.push({ s, r, rank: [by, gap === null ? 1e9 : gap, s.d.source === 'nyc-closed' ? 0 : 1] });
    });
  });
  const cmp = (a, b) => a.rank[0] - b.rank[0] || a.rank[1] - b.rank[1] || a.rank[2] - b.rank[2];
  const best = list => { const l = list.slice().sort(cmp); return l.length === 1 || (l.length > 1 && cmp(l[0], l[1]) < 0) ? l[0] : null; };
  for (let left = pairs, took = true; took;) {
    const now = left.filter(p => best(left.filter(q => q.s === p.s)) === p && best(left.filter(q => q.r === p.r)) === p);
    now.forEach(p => { p.r.sheet = p.s; });
    took = now.length > 0;
    left = left.filter(p => !now.some(q => q.s === p.s || q.r === p.r));
  }

  /* what each field takes */
  const people = new Map();
  (o.people || []).filter(p => p.ours !== false).forEach(p => { if (!people.has(p.deal_id)) people.set(p.deal_id, []); people.get(p.deal_id).push(p.name); });
  const rosterIds = new Set((o.roster || []).map(p => p.id));
  const byName = (o.roster || []).map(p => { const w = words(p.name); return { id: p.id, first: w[0], last: w[w.length - 1] }; });
  const idsOf = names => { const out = []; names.forEach(n => String(n || '').split(/\/|,|&|\band\b/i).forEach(s => { const w = words(s), m = w.length > 1 && byName.find(p => p.first === w[0] && w.indexOf(p.last) > 0); if (m && out.indexOf(m.id) === -1) out.push(m.id); })); return out; };
  const zipAt = new Map((o.points || []).filter(p => p.zip).map(p => [p.key, p.zip]));
  const cache = { places: o.places || [], buildings: o.buildings || [] };
  function finish(r, state) {
    const ts = r.tasks.slice().sort((a, b) => byGid(a.gid, b.gid)), l = r.line || {}, t0 = ts[0] || {}, market = r.spot.market, closedRow = state === 'closed', d = r.sheet && r.sheet.d;
    const pick = k => { const t = ts.find(x => !blank(x[k])); return t ? t[k] : null; };
    const row = { market, state, kind: closedRow ? r.kind : t0.was, address: l.address || t0.address, unit: r.line ? l.unit || null : pick('unit'), town: str(l.town) || (market === 'NYC' ? null : pick('town')), zip: l.zip || pick('zip') };
    const matched = row.town;   // what the deals and places were matched by; Asana's City/Hood is only shown
    if (closedRow) { if (!row.town && market !== 'NYC') row.town = pick('hood'); }
    else if (row.town && !about[market].towns.some(x => oneTown(x, row.town))) row.town = null;   // a client's deal shows a town only when the sold list has it
    row.zip = zipAt.get(keyOf(row)) || row.zip;
    const sides = new Set(ts.map(t => t.side));
    row.side = sides.size > 1 ? 'both' : sides.size ? [...sides][0] : (d && d.side) || null;
    row.closed_on = closedRow ? r.on || (r.sheet && r.sheet.on && r.sheet.on <= o.today ? r.sheet.on : null) : null;   // a closed deal never shows a day still to come
    row.property_id = pick('gone_id');
    if (row.property_id && o.properties && !props.has(row.property_id)) row.property_id = null;
    const p = props.get(row.property_id) || {};
    row.price = null; row.price_from = null;
    const soldOn = day(p.closeDate), soldAt = Number(p.closePrice);
    if (closedRow && r.line) { row.price = Number(l.price); row.price_from = 'list'; }
    else if (closedRow && row.kind === 'sale' && r.sheet && r.sheet.price > 0) { row.price = r.sheet.price; row.price_from = 'sheet'; }
    // Elliman's close price, for a sale only (on a lease it may be a month's rent)
    else if (closedRow && row.kind === 'sale' && soldAt > 0 && soldOn && row.closed_on && near(soldOn, row.closed_on)) { row.price = soldAt; row.price_from = 'elliman'; }
    const fromSheet = d ? idsOf(people.get(d.id) || []) : [], fromTasks = ts.reduce((x, t) => x.concat(t.agents.filter(i => x.indexOf(i) === -1)), []);
    row.agents = (fromSheet.length ? fromSheet : fromTasks.length || !closedRow ? fromTasks : p.agentIds || []).filter(i => rosterIds.has(i));
    row.agents_from = null;   // 'mls' when nobody had recorded one and the name came from there (step 6)
    // the workspace may still have the home under the spelling that was put right
    const spelt = [row.address, l.typed || t0.typed].filter((x, i, all) => x && all.indexOf(x) === i), firstOf = f => spelt.reduce((got, x) => got || f(x), null);
    const place = firstOf(x => findPlace(cache, { core: { address: x, unit: row.unit || '', city: matched }, market }));
    const b = firstOf(x => { const key = GP.buildingKey({ address: x }, market); return key && cache.buildings.find(y => y.key === key); });
    row.place_id = place ? place.id : null;
    row.building_id = (place && place.building_id) || (b ? b.id : null);
    row.deal_id = d ? d.id : null;
    row.from_list = !!r.line;
    row.asana_gids = ts.map(t => t.gid).filter((g, i, all) => all.indexOf(g) === i);
    if (!closedRow) {   // the stage and days are those of the task changed last, and it comes first. The address stays the oldest's: a choice made in the workspace is held to it
      const last = ts.slice().sort((a, b) => (b.at < a.at ? -1 : b.at > a.at ? 1 : 0) || byGid(a.gid, b.gid));
      row.asana_gids = last.map(t => t.gid);
      ['stage', 'offer_on', 'signed_on', 'closing_on'].forEach(k => { row[k] = last[0][k]; });
    }
    return row;
  }
  const out = rows.map(r => finish(r, 'closed')).concat(underway.map(r => finish(r, 'contract')));
  /* step 6: the New Jersey sales neither the list nor Asana has (mls-sales.js) */
  const at = r => spot(r.market, r.address, r.unit, r.town), likeOf = r => ({ spot: at(r), kind: r.kind, on: null });
  const more = MLS.add({ rows: out, history: o.history, elliman: o.elliman, idsOf, ours: r => ours({ spot: at(r), gone_id: null }), same: (a, b) => samePlace(at(a), at(b)), alike: (a, b) => lookAlike(likeOf(a), likeOf(b)),
    placeOf: r => { const p = findPlace(cache, { core: { address: r.address, unit: r.unit || '', city: r.town }, market: r.market }); return p ? p.id : null; } });
  out.push(...more.rows);
  /* our own purchases the record has as well: the row stays and is counted, marked so that an agent isn't given it (team_track_record). A client's sale must never be:
     a row is marked only when it is the one sale within BESIDE days of the day the purchase was finished, at the address the task has now, no task of ours is on it, and it can't be
     a sale of ours there, which is the house, sold on. The same purchase on two tasks marks one row. What can't be told is left unmarked and counted in the log */
  const homes = [];
  mine.forEach(m => {   // the tasks for one home together, in whatever order they come
    const with0 = homes.filter(h => h.some(x => x.spots.some(a => m.spots.some(b => samePlace(a, b)))));
    with0.forEach(h => homes.splice(homes.indexOf(h), 1)); homes.push([m].concat(...with0));
  });
  homes.forEach(h => {
    const all = [].concat(...h.map(m => m.spots)), gap = (r, d) => Math.abs(daysFrom(r.closed_on, d));
    const beside = out.filter(r => r.state === 'closed' && r.kind === 'sale' && r.closed_on && all.some(s => s.market === r.market && A.sameStreet(r.address, s.address)));   // another unit or town, or a seller's side, too: only ever counted
    const sale = (r, on) => sold.some(x => x.spots.some(s => s.market === r.market && A.sameStreet(s.address, r.address) && (!s.unit || !r.unit || samePlace(s, at(r))))
      && (!x.from || r.closed_on >= x.from || x.days.some(d => gap(r, d) <= gap(r, on))));   // with no such day in Asana's history it can't be ruled out, whatever date was typed
    const picks = new Set();
    h.filter(m => m.on).forEach(m => {
      beside.filter(r => (!r.side || r.side === 'buy') && !r.asana_gids.length && (r.market === 'NYC' || r.town) && samePlace(at(r), m.spots[0]) && gap(r, m.on) <= BESIDE && !sale(r, m.on)).forEach(r => picks.add(r));
    });
    if (picks.size === 1) picks.forEach(r => { r.our_purchase = true; });
    else if (beside.length) unsure++;
  });
  counts.oursUnsure = unsure;
  counts.mls = more.rows.length; counts.mlsLeft = more.left.length;
  const mark = r => [r.market, r.state, r.closed_on || '9999', r.address, r.unit || '', r.kind, String(r.price), r.asana_gids.join()].join('|');
  out.sort((a, b) => (mark(a) < mark(b) ? -1 : mark(a) > mark(b) ? 1 : 0));

  const groups = lines.concat(kept, underway).filter(r => r.tasks.length > 1).map(r => r.tasks.map(t => t.gid).sort(byGid)).sort((a, b) => byGid(a[0], b[0]));
  const closePairs = [];
  lines.forEach((a, i) => lines.slice(i + 1).forEach(b => { if (samePlace(a.spot, b.spot) && near(a.on, b.on)) closePairs.push([a.line.row || null, b.line.row || null].sort((x, y) => x - y)); }));
  held.sort((a, b) => byGid(a.gid, b.gid));
  const why = {}; held.map(h => h.why).sort().forEach(w => { why[w] = (why[w] || 0) + 1; });
  const n = f => out.filter(f).length, closedRows = r => r.state === 'closed';
  Object.assign(counts, { rows: out.length, sales: n(r => closedRows(r) && r.kind === 'sale'), rentals: n(r => closedRows(r) && r.kind === 'rental'), contract: n(r => r.state === 'contract'),
    byMarket: { NYC: n(r => r.market === 'NYC'), NJ: n(r => r.market === 'NJ'), FL: n(r => r.market === 'FL') }, bySide: { list: n(r => r.side === 'list'), buy: n(r => r.side === 'buy'), both: n(r => r.side === 'both'), none: n(r => !r.side) },
    joined: lines.reduce((s, r) => s + r.tasks.length, 0), tasksAlone: kept.length, sheets: n(r => r.deal_id), noPrice: n(r => closedRows(r) && r.kind === 'sale' && r.price === null), noAgent: n(r => !r.agents.length), noDate: n(r => closedRows(r) && !r.closed_on),
    held: held.length, why });
  return { rows: out, counts, mlsLeft: more.left, held, groups, closePairs, twice, gaps: kept.filter(r => r.kind === 'sale' && r.on && r.on <= lastDay).reduce((l, r) => l.concat(r.tasks.map(t => t.gid)), []).sort(byGid) };
}

/* ---------------- running it ---------------- */
const plain = m => Object.assign(new Error(m), { plain: true });   // a fixed sentence written here: the only kind of error ever printed
const nyClock = at => { const p = new Intl.DateTimeFormat('en-GB', { timeZone: C.ZONE, hour: '2-digit', minute: '2-digit', hour12: false }).format(at).split(':'); return (+p[0] % 24) * 60 + +p[1]; };

async function read(client, table, match, cols, opts) {
  const rows = await client.select(table, match, cols, opts);
  if (rows.length > MAX_ROWS) throw plain(table + ' has more than ' + MAX_ROWS + ' rows');
  return rows;
}

/* what changed on the homes sold and back on one task, and on no others: few, whatever the log grows to */
async function logged(client, tasks) {
  const back = tasks.filter(t => t.property_id && MAP.soldBefore(t.history).length).map(t => t.property_id), out = [], cols = 'property_id,field,old_value,new_value,at';
  for (let i = 0; i < back.length; i += 50) out.push(...await read(client, 'changes', null, cols, { where: ['property_id=in.(' + back.slice(i, i + 50).join(',') + ')'] }));
  // the rest: only a corrected address or unit
  const rest = tasks.filter(t => t.property_id && back.indexOf(t.property_id) === -1 && (['Sold', 'Rented'].indexOf(MAP.stageOf(t).stage) !== -1 || SIDES[String((t.fields || {})['Deal Side'] || '').trim().toLowerCase()] === 'buy')).map(t => t.property_id);
  for (let i = 0; i < rest.length; i += 50) out.push(...await read(client, 'changes', null, cols, { where: ['property_id=in.(' + rest.slice(i, i + 50).join(',') + ')', 'field=in.(address,unit)'] }));
  return out;
}
/* everything build() needs. lines: the sold list in memory (a hand run), else read from the database */
async function gather(o) {
  const { client, cfg } = o, at = o.at;
  const full = (await client.select('sync_runs', { kind: 'asana', ok: true, 'totals->>full': 'true' }, 'started_at', { order: 'started_at.desc', limit: 1 }))[0];
  if (!full) throw plain('Asana has not been read in full yet');
  if (at - Date.parse(full.started_at) > STALE_DAYS * 86400000) throw plain('Asana was last read in full more than ' + STALE_DAYS + ' days ago');
  const list = o.lines || await read(client, 'deal_sold_list', {}, 'market,address,unit,town,zip,price,closed_on');
  if (!list.length) throw plain('the sold list has not been imported yet');
  const R = require('../roster.js');
  // without either source the sales only the MLS has would drop off the record, too few to trip the 20-row guard
  const history = MLS.history(), elliman = await read(client, 'de_listings', MLS.MATCH, MLS.COLS);
  if (!(history || []).length || !elliman.length) throw plain('the New Jersey sales from the MLS could not be read');
  // the map's zips only put a slip right: without them the set is still built
  const points = await client.select('deal_points', {}, 'key,zip').catch(() => []);
  const tasks = await read(client, 'asana_tasks', { kind: 'listing' }, 'gid,kind,name,section,project_gid,property_id,fields,history,last_seen,completed_at,modified_at');
  return {
    points: points || [], fixes: await FIX.load(client), list, lastFull: full.started_at, today: C.nyDay(at), listings: cfg.asana.listings, roster: o.roster || R.roster(), initials: o.initials || R.rosterInitials(),
    tasks,
    properties: await read(client, 'properties', {}, 'id,side,kind,core->closePrice,core->closeDate,core->agentIds'),
    places: await read(client, 'places', {}, 'id,key,address,town,market,building_id,dev_project_id'),
    answers: await read(client, 'buy_side_answers', {}, 'task_gid,ours').catch(() => { throw plain('what was answered about Buy Side tasks could not be read'); }),   // never taken as no answers: the record as it was stays
    changes: await logged(client, tasks),
    buildings: await read(client, 'buildings', {}, 'id,key,market'),
    records: await read(client, 'deal_records', {}, 'id,source,address,unit,side,sale_price,closing_date,gone_at,fell_at'),
    people: await read(client, 'deal_parties', { ours: true }, 'id,deal_id,name,ours'),
    history, elliman
  };
}

const WHY_LINE = why => Object.keys(why).map(k => why[k] + ' ' + k).join('; ');
const oneLine = c => c.rows + ' deals (' + c.sales + ' sales, ' + c.rentals + ' rentals, ' + c.contract + ' under contract), ' + c.held + ' held' + (c.held ? ': ' + WHY_LINE(c.why) : '') + (c.notSeen ? '; ' + c.notSeen + ' no longer in Asana' : '') + (c.duplicates ? '; ' + c.duplicates + ' marked [Duplicate]' : '') + (c.twice ? '; ' + c.twice + ' typed twice in the sold list, counted once' : '') + (c.oursUnsure ? '; ' + c.oursUnsure + ' of our own purchases at an address with a sale it could not be matched to' : '') + '; ' + c.mls + ' from the MLS';
/* an error in words that can be logged: the database's own message may quote a row, so only its two counts are ever taken from it */
function whyOf(e) {
  if (e && e.plain) return e.message;
  if (!e || !e.status) return 'the database could not be reached, or something failed before it was asked';
  const m = /shorter by more than \d+ rows \((\d+) now, (\d+) given\)/.exec(String(e.message || ''));
  return m ? shorterBy(m[1], m[2]) : 'the database refused it, HTTP ' + e.status;
}
const shorterBy = (had, n) => 'the new set is more than 20 rows shorter: ' + had + ' now, ' + n + ' given; --force lets it through';

/* the daily job. force: a hand run (`now`), which ignores the run file and the clock; shorter: lets a much shorter set through */
async function run(o) {
  const { client, home } = o, log = o.log || (m => console.log(m)), at = new Date(typeof o.now === 'function' ? +o.now() : o.now === undefined ? Date.now() : +o.now), today = C.nyDay(at);
  const stop = why => { log('track record ' + today + ': not built (' + why + ')'); return { ok: false, aborted: 'The track record was not built (' + why + ').' }; };
  const file = path.join(home, RUN_FILE);
  if (!o.force) {
    if (nyClock(at) < AT[0] * 60 + AT[1]) return { ok: true, skipped: 'Not before 4:45.' };
    let seen = null;
    try { seen = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') seen = { damaged: true }; }
    if (seen && !(seen.damaged) && !/^\d{4}-\d{2}-\d{2}$/.test(seen.day || '')) seen = { damaged: true };
    if (seen && seen.day === today) return { ok: true, skipped: 'Already built today.' };
    if (seen && seen.damaged) { try { fs.writeFileSync(file, JSON.stringify({ day: today })); } catch (e) { /* said below */ } return stop('its run file was damaged; it starts fresh tomorrow'); }
  }
  // a hand run in the small hours leaves the morning's run its turn: that one comes after the night's Asana read
  if (nyClock(at) >= AT[0] * 60 + AT[1]) try { fs.writeFileSync(file, JSON.stringify({ day: today })); } catch (e) { return stop('its run file could not be written'); }
  try {
    const b = build(await gather(Object.assign({}, o, { at: +at })));
    await client.rpc('replace_deal_closings', { rows: b.rows, force: !!o.shorter });
    log('track record ' + today + ': ' + oneLine(b.counts));
    // the map comes after, and never undoes the set: what could not be asked today is asked tomorrow
    try { const P = require('./points.js'); log('track record ' + P.said(await (o.lookUp || P.topUp)({ client, rows: b.rows, max: P.MAX_DAY }))); } catch (e) { log('track record map: not looked up (' + whyOf(e) + ')'); }
    return { ok: true, saved: b.rows.length, counts: b.counts, held: b.held };
  } catch (e) { return stop(whyOf(e)); }
}

/* the import: a dry run unless apply */
async function importList(o) {
  const at = o.at || Date.now(), { lines, dropped } = linesOf(o.raw);
  if (!lines.length) throw plain('no line of the tab could be read');
  if (o.apply && !freshBackup(o.exportsDir, at)) throw plain('no backup from the last hour holds the two track record tables: run node helper/backup.js --out exports/supabase-backup-<date>-<time> first');
  const b = build(await gather(Object.assign({}, o, { at, lines })));
  if (o.apply) {
    // both sets are measured before either is written, so a refusal never leaves a new list beside an old set
    if (!o.shorter) for (const [table, n] of [['deal_sold_list', lines.length], ['deal_closings', b.rows.length]]) {
      const had = await o.client.count(table);
      if (n < had - 20) throw plain(shorterBy(had, n));
    }
    await o.client.rpc('replace_deal_sold_list', { rows: lines.map(({ row, ...l }) => l), force: !!o.shorter });
    await o.client.rpc('replace_deal_closings', { rows: b.rows, force: !!o.shorter });
  }
  return Object.assign(b, { dropped, applied: !!o.apply });
}

function freshBackup(exportsDir, now) {
  let dirs = [];
  try { dirs = fs.readdirSync(exportsDir).filter(d => /^supabase-backup-/.test(d)); } catch (e) { return false; }
  return dirs.some(d => {
    try {
      const m = JSON.parse(fs.readFileSync(path.join(exportsDir, d, 'manifest.json'), 'utf8')), age = now - Date.parse(m.takenAt);
      return age >= 0 && age <= 3600000 && typeof m.tables.deal_sold_list === 'number' && typeof m.tables.deal_closings === 'number';
    } catch (e) { return false; }
  });
}

/* what a hand run prints: counts, gids and sheet row numbers, never an address, a name or a price */
function report(b) {
  const c = b.counts, m = c.byMarket, s = c.bySide;
  return [
    b.applied === undefined ? 'TRACK RECORD' : b.applied ? 'TRACK RECORD: applied' : 'TRACK RECORD: dry run, nothing written',
    'sold list lines ' + c.list + (b.dropped ? ', dropped ' + b.dropped.length + b.dropped.map(d => '\n  row ' + d.row + ': ' + d.why).join('') : ''),
    oneLine(c),
    'New York ' + m.NYC + ', New Jersey ' + m.NJ + ', Florida ' + m.FL + '; list side ' + s.list + ', buy side ' + s.buy + ', both ' + s.both + ', not recorded ' + s.none,
    'tasks joined to a line ' + c.joined + ', deals from Asana alone ' + c.tasksAlone + ', with a deal sheet ' + c.sheets,
    'sales with no price ' + c.noPrice + ', no agent ' + c.noAgent + ', no closing date ' + c.noDate,
    b.held.length ? 'held (fix the name, date or Deal Side in Asana):' + b.held.map(h => '\n  ' + h.gid + ': ' + h.why + (h.with.length ? ' (with ' + h.with.join(', ') + ')' : '')).join('') : null,
    b.gaps.length ? 'sales the sold list should have and does not (a gap in it, or a unit spelled another way):\n  ' + b.gaps.join('\n  ') : null,
    b.groups.length ? 'tasks read as one deal:\n  ' + b.groups.map(g => g.join(' + ')).join('\n  ') : null,
    b.twice.length ? 'the same sale typed twice in the list (counted once): ' + b.twice.map(p => 'rows ' + p.join(' and ')).join('; ') : null,
    b.closePairs.length ? 'lines of the list at one home within 60 days (both are counted): ' + b.closePairs.map(p => 'rows ' + p.join(' and ')).join('; ') : null
  ].filter(Boolean);
}

/* the workbook, through sold-list.py: the "All Sold" tab only, read-only, as UTF-8 JSON */
function readWorkbook(file, python) {
  const r = require('child_process').spawnSync(python || 'python', ['-I', path.join(__dirname, 'sold-list.py'), file], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, windowsHide: true });
  if (r.error || r.status !== 0) throw plain('the workbook could not be read' + (r.status === 3 ? ': its "All Sold" tab or its headings are not the ones expected' : r.status === 4 ? ': Python has no openpyxl (pip install openpyxl)' : ''));
  return JSON.parse(r.stdout);
}

module.exports = { onceEach, build, linesOf, readName, run, importList, readWorkbook, report, freshBackup, lookAlike, MAX_ROWS, RUN_FILE };

if (require.main === module) {
  const a = process.argv.slice(2), i = a.indexOf('--list'), file = i !== -1 ? a[i + 1] : null, shorter = a.includes('--force');
  const stop = m => { console.log(m); process.exit(1); };
  if (a[0] !== 'now' && !(file && !/^--/.test(file))) stop('Usage: node helper/deals/closings.js --list "<workbook>" [--apply] [--force]\n       node helper/deals/closings.js now [--force]');
  let cfg, client;
  try { cfg = require('../config.js').loadConfig(); client = require('../supabase.js').createClient(cfg); } catch (e) { stop('The helper\'s settings could not be read.'); }
  if (!client.ready()) stop('No helper account yet, so the database cannot be reached.');
  const exportsDir = path.join(__dirname, '..', '..', 'exports');
  (async () => {
    if (a[0] === 'now') { const r = await run({ client, cfg, home: cfg.home, force: true, shorter }); (r.held || []).forEach(h => console.log('  held ' + h.gid + ': ' + h.why)); return r.ok ? 0 : 1; }
    const apply = a.includes('--apply'), b = await importList({ client, cfg, raw: readWorkbook(file), apply, shorter, exportsDir });
    report(b).forEach(l => console.log(l));
    if (apply) {
      const out = path.join(exportsDir, 'track-record-' + new Date().toISOString().replace(/[:T]/g, '-').slice(0, 16) + '.json');
      fs.writeFileSync(out, JSON.stringify({ at: new Date().toISOString(), counts: b.counts, held: b.held, dropped: b.dropped, groups: b.groups, gaps: b.gaps, closePairs: b.closePairs, twice: b.twice }, null, 2));
      console.log('counts saved to ' + out);
    }
    return 0;
  })().then(code => process.exit(code), e => stop('TRACK RECORD FAILED: ' + whyOf(e)));
}
