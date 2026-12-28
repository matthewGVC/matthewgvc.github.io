/* ============================================================
   TEAM WEBSITE PLAN — which homes gvcrealestateteam.com should show, and what
   that would change. Pure: no network, no files, nothing written.

     wanted(deRows, jobs) → { homes, left }
        homes: one entry per home the site should show; left: [{ title, why }]
        A home shows when it is a sale Elliman has given us, isn't ignored, isn't
        another brokerage's (gvc_listed false: the team has the buyer) and our own
        records don't say it is over: closed, off market, archived, or gone from
        Elliman after its exclusive ended. Dropping off Elliman's page alone never
        takes a home down (the coordinator's rule, 2026-12-28).
     (a home with noPhoto set gets Elliman's main photo)
     compare(items, plan) → { add, remove, update, same, prices, kept }
        items: the site's current homes [{ id, slug, title, badge, location, link, price | priceMark, ... }]
        Matched by Elliman's listing id in the item's link, then by address, so a
        unit Elliman renames keeps its page address. Text the workspace doesn't
        have is never blanked, and a home nothing is known about is kept (kept).
     hold(items, diff, plan, now?) → '' or why nothing may be written: an empty or
        old read, a listing missing from the workspace's list, or more than
        MOST_REMOVED homes coming off at once
     report(diff, plan) → plain text, with no price in it

   Only what Elliman shows the public leaves here: no stage name (an accepted
   offer still reads as Active), no client, no note.
   ============================================================ */
'use strict';

const CLOSED = ['Sold', 'Rented', 'Off market', 'Archived'];
const CONTRACT = ['Pending', 'ActiveUnderContract'];
const SHOWN = ['Active', 'ComingSoon'].concat(CONTRACT);
const PLACE = { NY: 'nyc', NJ: 'nj', FL: 'fl' };
const TYPES = { 'condo': 'Condo', 'co-op': 'Co-op', 'condop': 'Co-op', 'townhouse': 'Townhouse', 'house': 'Single-Family Home',
  'single-family home': 'Single-Family Home', 'single family': 'Single-Family Home', 'commercial': 'Commercial' };
const MOST_REMOVED = 3;        // more than this coming off in one run waits for a person
const OLD_READ_DAYS = 3;
const NEW_WITHIN = 2;          // built this many years ago or less reads as New Development, as the old update had it

const txt = v => (v == null ? '' : String(v).trim());
const num = v => { const n = Number(txt(v).replace(/[^0-9.]/g, '')); return isFinite(n) ? n : 0; };

function street(s) {
  return txt(s).split(/\s+/).map(w => {
    const l = w.toLowerCase();
    if (/^\d+(st|nd|rd|th)$/.test(l)) return l;
    if (/^(n|s|e|w|ne|nw|se|sw)$/.test(l) || /^ph[a-z]?$/.test(l) || /\d/.test(w)) return w.toUpperCase();
    return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
  }).join(' ');
}
const slugOf = s => txt(s).toLowerCase().replace(/'/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const idIn = url => { const m = /\/(\d{6,})\/?(?:[?#].*)?$/.exec(txt(url)); return m ? m[1] : ''; };
const money = v => (num(v) ? '$' + Math.round(num(v)).toLocaleString('en-US') : '');

/* a price as a fingerprint, so a saved copy of the site can be compared without holding one */
function mark(price) {
  let x = 2166136261;
  for (const c of txt(price).replace(/\D/g, '')) { x ^= c.charCodeAt(0); x = Math.imul(x, 16777619) >>> 0; }
  return x.toString(16);
}

/* the site's own filter options: the names must match Framer's exactly */
function priceBand(v) {
  const n = num(v);
  return n <= 0 ? 'Not specified' : n <= 1e6 ? 'Up to $1M' : n <= 3e6 ? '$1M – $3M' : n <= 5e6 ? '$3M – $5M' : '$5M+';
}
function bedBand(v) {
  if (txt(v) === '' || !isFinite(Number(v))) return 'Not specified';
  const n = Math.round(Number(v));
  return n <= 0 ? 'Studio' : n >= 5 ? '5+' : String(n);
}

function badge(raw) {
  if (CONTRACT.indexOf(raw.status) !== -1) return 'Contract Signed';
  if ((raw.openHouses || []).length) return 'Open House';
  return Number(raw.priceChangePercent) < 0 ? 'Price Reduced' : '';
}

function home(d, job, year) {
  const raw = d.raw, core = (job && job.core) || {};
  const title = [street(raw.street), street(raw.unit)].filter(Boolean).join(' ');
  const baths = num(raw.baths), half = num(raw.halfBaths);
  const built = num(core.yearBuilt);
  return {
    listing: String(d.de_listing_id), title, slug: slugOf(title + ' ' + txt(raw.city)),
    location: txt(raw.city) + ', ' + txt(raw.state), place: PLACE[txt(raw.state)] || '',
    badge: badge(raw), price: money(raw.price), priceBand: priceBand(raw.price),
    bedrooms: raw.beds == null || raw.beds === '' ? '' : num(raw.beds) ? txt(raw.beds) : 'Studio', bedBand: bedBand(raw.beds),
    bathrooms: !baths && !half ? '' : half ? baths + ' + ' + half + ' Half' : String(baths),
    squareFeet: num(raw.sqft) ? String(num(raw.sqft)) : '',
    type: TYPES[txt(core.propertyType).toLowerCase()] || '',
    category: built && built >= year - NEW_WITHIN ? 'New Development' : built ? 'Resale' : '',
    description: txt(core.description), link: txt(raw.listingUrl), cover: txt(raw.cover)
  };
}

function wanted(deRows, jobs, now) {
  const year = (now || new Date()).getFullYear();
  const byId = new Map((jobs || []).map(j => [j.id, j]));
  const sales = (deRows || []).filter(d => d.kind === 'sale' && d.feed === 'featured' && d.raw);
  const day = d => txt(d.last_seen).slice(0, 10);
  const latest = sales.map(day).sort().pop() || '';
  const today = (now || new Date()).toISOString().slice(0, 10);
  const homes = [], left = [], seen = new Set(), missing = new Set(), shown = new Map();
  const current = new Set(sales.filter(d => day(d) === latest).map(d => d.property_id).filter(Boolean));
  sales.sort((a, b) => day(b).localeCompare(day(a)));
  for (const d of sales) {
    const job = byId.get(d.property_id) || null, h = home(d, job, year);
    const gone = day(d) !== latest, ends = job && job.milestones && job.milestones.exclusiveExpiresOn;
    if (d.property_id && !job) missing.add(d.property_id);
    let why = '';
    if (d.ignored) why = 'a second copy on Elliman, set aside in the workspace';
    else if (d.gvc_listed === false) why = 'another brokerage\'s listing (the team has the buyer)';
    else if (job && CLOSED.indexOf(job.stage) !== -1) why = job.stage.toLowerCase() + ' in the workspace';
    else if (gone && ends && ends.on && ends.on < today) why = 'its exclusive ended ' + ends.on + ', and Elliman has dropped it';
    else if (gone && !job) why = 'gone from Elliman since ' + day(d) + ', and not a listing in the workspace';
    else if (gone && (current.has(d.property_id) || day(d) < shown.get(d.property_id))) why = 'an older Elliman copy of a listing already shown';
    else if (SHOWN.indexOf(d.raw.status) === -1) why = 'Elliman gives it a status the site doesn\'t show';
    else if (seen.has(h.slug)) why = 'the same address twice on Elliman';
    if (why) { left.push({ title: h.title, listing: h.listing, why }); continue; }
    seen.add(h.slug); homes.push(h); if (job && !shown.has(job.id)) shown.set(job.id, day(d));
  }
  /* a sold listing has no row left in Elliman's read: our own record says why it comes off */
  for (const j of jobs || []) {
    const id = txt(j.de_listing_id);
    if (id && CLOSED.indexOf(j.stage) !== -1 && !sales.some(d => String(d.de_listing_id) === id)) left.push({ title: j.label, listing: id, why: j.stage.toLowerCase() + ' in the workspace' });
  }
  homes.sort((a, b) => a.title.localeCompare(b.title));
  return { homes, left, latest, missing: Array.from(missing) };
}

/* the fields compared, and the words a person reads for each */
const WORDS = { title: 'name', location: 'town', badge: 'status', bedrooms: 'beds', bathrooms: 'baths', squareFeet: 'size',
  type: 'type', category: 'new or resale', description: 'description', link: 'Elliman link' };
const SAYS = Object.assign({ cover: 'a main photo', listed: 'the wrong "Listed" day taken off' }, WORDS);

function compare(items, plan) {
  const left = (items || []).filter(i => i.slug), taken = new Set();
  const find = h => left.find(i => !taken.has(i.id) && idIn(i.link) === h.listing) || left.find(i => !taken.has(i.id) && i.slug === h.slug);
  const out = { add: [], remove: [], update: [], same: [], prices: [], kept: [] };
  for (const h of plan.homes) {
    const it = find(h);
    /* a new home with no year built goes under Resale, or it would show on neither of the site's two lists */
    if (!it) { out.add.push(Object.assign({}, h, { category: h.category || 'Resale' })); continue; }
    taken.add(it.id);
    const set = {};
    for (const k of Object.keys(WORDS)) {
      if (h[k] === '' && k !== 'badge') continue;           // nothing better to say: leave the site's own
      if (txt(it[k]) !== h[k]) set[k] = { from: txt(it[k]), to: h[k] };
    }
    /* the old update put its own run date under "Listed"; we don't hold the real day, so the line comes off */
    if (it.listed) set.listed = { from: String(it.listed).slice(0, 10), to: '' };
    if (it.noPhoto && h.cover) set.cover = { from: '', to: h.cover };
    const price = !!h.price && (it.priceMark || mark(it.price)) !== mark(h.price);
    if (price) out.prices.push(h.title);
    if (price || Object.keys(set).length) out.update.push({ id: it.id, slug: it.slug, home: h, set, price });
    else out.same.push(h.title);
  }
  for (const i of left) {
    if (taken.has(i.id)) continue;
    const l = plan.left.find(x => x.listing === idIn(i.link));
    if (l) out.remove.push({ id: i.id, title: i.title, why: l.why });
    else out.kept.push(i.title);
  }
  return out;
}

/* One bad or empty read must never take pages down, whoever runs it: write() in framer.js asks this again itself. */
function hold(items, diff, plan, now) {
  const age = (Date.parse((now || new Date()).toISOString().slice(0, 10)) - Date.parse(plan.latest || 0)) / 864e5;
  if (!plan.homes.length) return 'Elliman\'s list came back empty.';
  if (!(age <= OLD_READ_DAYS)) return 'Elliman was last read on ' + plan.latest + '.';
  if (plan.missing.length) return 'The workspace\'s list came back without ' + plan.missing.length + ' of its listings.';
  if (!items.filter(i => i.slug).length) return 'The site\'s own list came back empty.';
  if (diff.remove.length > MOST_REMOVED) return diff.remove.length + ' homes would come off at once; more than ' + MOST_REMOVED + ' needs a person to say yes to that number.';
  return '';
}

function report(diff, plan) {
  const L = [], list = (head, rows) => { L.push('', head + ' (' + rows.length + ')'); rows.forEach(r => L.push('- ' + r)); };
  const say = v => (v === '' ? 'nothing' : v.length > 40 ? 'text' : v);
  L.push('Team website: what the update would change (Elliman read of ' + plan.latest + '; the site would show ' + plan.homes.length + ' homes)');
  list('Added', diff.add.map(h => h.title + ', ' + h.location + (h.badge ? ': ' + h.badge : '')));
  list('Removed', diff.remove.map(r => r.title + ': ' + r.why));
  list('Status changed', diff.update.filter(u => u.set.badge).map(u => u.home.title + ': ' + (u.set.badge.from || 'no label') + ' to ' + (u.set.badge.to || 'no label')));
  list('Price changed', diff.prices);
  list('Other details filled in or corrected', diff.update.map(u => {
    const k = Object.keys(u.set).filter(x => x !== 'badge');
    return k.length ? u.home.title + ': ' + k.map(x => SAYS[x] + (u.set[x].from && WORDS[x] ? ' (' + say(u.set[x].from) + ' to ' + say(u.set[x].to) + ')' : '')).join(', ') : '';
  }).filter(Boolean));
  if (diff.kept.length) list('Kept, though we have no record of them', diff.kept);
  list('Still without a description', plan.homes.filter(h => !h.description).map(h => h.title));
  return L.join('\n') + '\n';
}

module.exports = { wanted, compare, hold, report, badge, priceBand, mark, MOST_REMOVED };
