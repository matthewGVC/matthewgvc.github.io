/* ============================================================
   TEAM WEBSITE PLAN — which homes gvcrealestateteam.com should show, and what
   that would change. Pure: no network, no files, nothing written.

     wanted(deRows, jobs, now?) → { homes, left, unsure, latest, missing }
        homes: one entry per home the site may show; left: homes that come off
        ([{ title, listing, why }]); unsure: homes nothing is done about.
        A home comes off only because our own records say it is over (closed, off
        market, archived, or gone from Elliman after its exclusive ended), or it
        is another brokerage's (gvc_listed false), or a second copy. Dropping off
        Elliman's page alone never takes one down (the coordinator's rule).
        old: Elliman no longer lists it, so what we hold may be out of date: its
        price and status on the site are left alone. mayAdd: whether a page may be
        made for it if the site has none.
     compare(items, plan) → { add, remove, update, same, prices, swings, rewrites, badges, kept, notAdded }
        items: the site's current homes [{ id, slug, title, badge, location, link, price | priceMark, ... }]
        Matched by Elliman's listing id in the item's link, then by address, so a
        unit Elliman renames keeps its page address, and a new home never gets
        an address another page has. Text the workspace doesn't
        have is never blanked, and a home nothing is known about is kept.
        Elliman's facts are the ones shown: the site prints Elliman's listing, and
        the workspace adds only the type (Elliman's page when it has none), the year
        and the description.
     hold(items, diff, plan, ok?, now?) → '' or why nothing may be written. An empty
        or old read, or a workspace list missing listings, always stops it. (Elliman's
        list coming back short stops nothing: what it lost is kept as it was.) More than MOST
        changes of one kind stop it until ok holds that exact number, e.g.
        { remove: 10 }: a person's yes to that many, and to nothing else.
     report(diff, plan) → plain text, with no price in it

   Only what Elliman shows the public goes to the site: no stage (an accepted
   offer still reads as Active), no client, no note. The report, for us, says
   when a home comes off because it is sold or off the market.
   ============================================================ */
'use strict';

const FACTS = require('../../assets/js/job-facts.js');

const CLOSED = ['Sold', 'Rented', 'Off market', 'Archived'];
const CONTRACT = ['Pending', 'ActiveUnderContract'];
const SHOWN = ['Active', 'ComingSoon'].concat(CONTRACT);
const PLACE = { NY: 'nyc', NJ: 'nj', FL: 'fl' };
/* the site's own names for a type, by the workspace's (job-facts.js reads the many ways one is written) */
const TYPES = { 'Condo': 'Condo', 'Co-op': 'Co-op', 'Condop': 'Co-op', 'Townhouse': 'Townhouse', 'Single family': 'Single-Family Home',
  'House': 'Single-Family Home', 'Home': 'Single-Family Home', 'Commercial': 'Commercial' };
const NO_TYPE = /^(residential|resale|apartment|detached|attached)$/i;   // Asana's words beside a type, which name none
/* ours first. Elliman's page speaks only when ours names no type at all: one the site has no name for (Land, Mixed Use), or two that
   differ, stays unsaid */
function siteType(ours, ellimans) {
  const said = txt(Array.isArray(ours) ? ours.join(', ') : ours).split(',').map(txt).filter(w => w && !NO_TYPE.test(w));
  const names = new Set(said.map(w => TYPES[txt(FACTS.typeOf(w))] || ''));
  return said.length ? (names.size === 1 ? [...names][0] : '') : TYPES[txt(ellimans)] || '';
}
/* more than this many in one run waits for a person: a bad read changes many homes at once, an ordinary day doesn't */
const MOST = { remove: 3, add: 5, prices: 5, swings: 0, rewrites: 5, badges: 5 };
const SWING = 0.3;             // a price moving by more than this share is a swing
const OLD_READ_DAYS = 3;
const ADD_WITHIN_DAYS = 14;    // a listing Elliman dropped longer ago than this never starts a page
const ON_SHOW = ['Live', 'Accepted offer', 'In contract'];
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
    location: txt(raw.city) && txt(raw.state) ? txt(raw.city) + ', ' + txt(raw.state) : '', place: PLACE[txt(raw.state)] || '',
    badge: badge(raw), price: money(raw.price), priceBand: priceBand(raw.price),
    bedrooms: raw.beds == null || raw.beds === '' ? '' : num(raw.beds) ? txt(raw.beds) : 'Studio', bedBand: bedBand(raw.beds),
    bathrooms: !baths && !half ? '' : half ? baths + ' + ' + half + ' Half' : String(baths),
    squareFeet: num(raw.sqft) ? String(num(raw.sqft)) : '',
    type: siteType(core.propertyType, ((job && job.de) || {}).homeType),
    category: built && built >= year - NEW_WITHIN ? 'New Development' : built ? 'Resale' : '',
    description: txt(core.description), link: txt(raw.listingUrl), cover: txt(raw.cover)
  };
}

const HOUR = 36e5, DAY = 24 * HOUR;
const nyDay = d => d.toLocaleDateString('en-CA', { timeZone: 'America/New_York' });

function wanted(deRows, jobs, now) {
  const at = now || new Date();
  const byId = new Map((jobs || []).map(j => [j.id, j]));
  const sales = (deRows || []).filter(d => d.kind === 'sale' && d.feed === 'featured');
  const seenAt = d => Date.parse(d.last_seen) || 0, day = d => nyDay(new Date(seenAt(d)));
  const latest = Math.max(0, ...sales.map(seenAt)), today = nyDay(at);
  const homes = [], left = [], unsure = [], slugs = new Set(), missing = new Set(), shown = new Set();
  /* the newest first, and of two seen together the newer listing */
  sales.sort((a, b) => seenAt(b) - seenAt(a) || Number(b.de_listing_id) - Number(a.de_listing_id));
  for (const d of sales) {
    const deal = byId.get(d.property_id) || null, job = deal && deal.side !== 'buy' ? deal : null, raw = d.raw || {}, h = home(Object.assign({}, d, { raw }), job, at.getFullYear());
    const old = latest - seenAt(d) > 12 * HOUR, ends = job && job.milestones && job.milestones.exclusiveExpiresOn;
    if (d.property_id && !deal) missing.add(d.property_id);
    let off = '', doubt = '';
    if (d.ignored) off = 'a second copy on Elliman, set aside in the workspace';
    else if (d.gvc_listed === false) off = 'another brokerage\'s listing (the team has the buyer)';
    else if (job && CLOSED.indexOf(job.stage) !== -1) off = job.stage.toLowerCase() + ' in the workspace';
    else if (old && ends && ends.on && ends.on < today) off = 'its exclusive ended ' + ends.on + ', and Elliman has dropped it';
    else if (old && job && shown.has(job.id)) off = 'an older Elliman copy of a listing already shown';
    else if (old && !job) doubt = 'gone from Elliman since ' + day(d) + ', and not a listing in the workspace';
    else if (!txt(raw.street) || !h.location) doubt = 'Elliman\'s read has no address for it';
    else if (SHOWN.indexOf(raw.status) === -1) doubt = 'Elliman gives it a status the site doesn\'t show';
    else if (slugs.has(h.slug)) doubt = 'the same address twice on Elliman';
    if (off || doubt) { (off ? left : unsure).push({ title: h.title, listing: h.listing, why: off || doubt }); continue; }
    slugs.add(h.slug); if (job) shown.add(job.id);
    /* a page is made only for a home our records say is ours and on show, with a price and a photo */
    const ours = !!job || d.gvc_listed === true;
    const fresh = !old || (!!job && ON_SHOW.indexOf(job.stage) !== -1 && at - seenAt(d) <= ADD_WITHIN_DAYS * DAY);
    homes.push(Object.assign(h, { old, mayAdd: ours && fresh && !!h.price && !!h.cover, linked: !!job, building: slugOf(raw.street + ' ' + raw.city) }));
  }
  /* a relisted home can come back with its unit spelled another way: until it is linked to its listing, it gets no second page */
  for (const h of homes) if (!h.old && !h.linked && homes.some(o => o.old && o.building === h.building)) h.mayAdd = false;
  /* a sold listing has no row left in Elliman's read: our own record says why it comes off */
  for (const j of jobs || []) {
    const id = txt(j.de_listing_id);
    if (id && j.side !== 'buy' && CLOSED.indexOf(j.stage) !== -1 && !sales.some(d => String(d.de_listing_id) === id)) left.push({ title: j.label, listing: id, why: j.stage.toLowerCase() + ' in the workspace' });
  }
  homes.sort((a, b) => a.title.localeCompare(b.title));
  return { homes, left, unsure, latest: latest ? new Date(latest).toISOString() : '', missing: Array.from(missing) };
}

/* the fields compared, and the words a person reads for each */
const WORDS = { title: 'name', location: 'town', badge: 'status', bedrooms: 'beds', bathrooms: 'baths', squareFeet: 'size',
  type: 'type', category: 'new or resale', description: 'description', link: 'Elliman link' };
const SAYS = Object.assign({ cover: 'a main photo', listed: 'the wrong "Listed" day taken off' }, WORDS);

function compare(items, plan) {
  const left = (items || []).filter(i => i.slug), taken = new Set(), page = new Map(), slugs = new Set(left.map(i => i.slug));
  /* every home finds its page by listing id before any home is matched by address, or two could swap pages */
  for (const same of [(i, h) => idIn(i.link) === h.listing, (i, h) => i.slug === h.slug])
    for (const h of plan.homes) {
      const i = page.has(h) ? null : left.find(x => !taken.has(x.id) && same(x, h));
      if (i) { page.set(h, i); taken.add(i.id); }
    }
  const out = { add: [], remove: [], update: [], same: [], prices: [], swings: [], rewrites: [], badges: [], kept: [], notAdded: [], noType: [] };
  for (const h of plan.homes) {
    const it = page.get(h);
    /* a new home with no year built goes under Resale, or it would show on neither of the site's two lists */
    if (!it && !h.mayAdd) { out.notAdded.push(h.title); continue; }
    if (!h.type && !txt(it && it.type)) out.noType.push(h.title);
    if (!it) { out.add.push(Object.assign({}, h, { category: h.category || 'Resale', slug: slugs.has(h.slug) ? h.slug + '-' + h.listing : h.slug })); continue; }
    const set = {};
    for (const k of Object.keys(WORDS)) {
      if (h[k] === '' && k !== 'badge') continue;           // nothing better to say: leave the site's own
      if (h.old && k === 'badge') continue;
      if (txt(it[k]) !== h[k]) set[k] = { from: txt(it[k]), to: h[k] };
    }
    /* the old update put its own run date under "Listed"; we don't hold the real day, so the line comes off */
    if (it.listed) set.listed = { from: String(it.listed).slice(0, 10), to: '' };
    if (it.noPhoto && h.cover) set.cover = { from: '', to: h.cover };
    const price = !h.old && !!h.price && (it.priceMark || mark(it.price)) !== mark(h.price);
    if (price) out.prices.push(h.title);
    if (price && num(it.price) && Math.abs(num(h.price) / num(it.price) - 1) > SWING) out.swings.push(h.title);
    if (Object.keys(WORDS).some(k => k !== 'badge' && set[k] && set[k].from)) out.rewrites.push(h.title);
    if (set.badge) out.badges.push(h.title);
    if (price || Object.keys(set).length) out.update.push({ id: it.id, slug: it.slug, home: h, set, price });
    else out.same.push(h.title);
  }
  for (const i of left) {
    if (taken.has(i.id)) continue;
    const l = plan.left.find(x => x.listing === idIn(i.link));
    if (l) out.remove.push({ id: i.id, title: i.title, why: l.why });
    else out.kept.push(i.title + ': ' + ((plan.unsure.find(x => x.listing === idIn(i.link)) || {}).why || 'we have no record of it'));
  }
  return out;
}

/* One bad or empty read must never spoil the site, whoever runs it: write() in framer.js asks this again itself. */
const SAID = { remove: 'homes would come off', add: 'homes would be added', prices: 'prices would change',
  swings: 'prices would move by more than ' + SWING * 100 + '%', rewrites: 'homes would have facts or words on the site rewritten', badges: 'homes would change their status label' };
function hold(items, diff, plan, ok, now) {
  const age = ((now || new Date()) - Date.parse(plan.latest)) / DAY;
  if (!plan.homes.length) return 'Elliman\'s list came back empty.';
  if (!(age <= OLD_READ_DAYS && age > -0.1)) return 'Elliman was last read on ' + plan.latest.slice(0, 10) + ', by this computer\'s clock too long ago or not yet.';
  if (plan.missing.length) return 'The workspace\'s list came back without ' + plan.missing.length + ' of its listings.';
  if (!items.filter(i => i.slug).length) return 'The site\'s own list came back empty.';
  for (const k of Object.keys(MOST)) {
    const n = diff[k].length;
    if (n > MOST[k] && !(ok && ok[k] === n)) return n + ' ' + SAID[k] + ' at once; more than ' + MOST[k] + ' needs a person to say yes to that number.';
  }
  return '';
}

function report(diff, plan) {
  const L = [], list = (head, rows) => { L.push('', head + ' (' + rows.length + ')'); rows.forEach(r => L.push('- ' + r)); };
  const say = v => (v === '' ? 'nothing' : v.length > 40 ? 'text' : v);
  L.push('Team website: what the update would change (Elliman read of ' + plan.latest.slice(0, 10) + '; the site would show ' + (diff.add.length + diff.update.length + diff.same.length + diff.kept.length) + ' homes)');
  list('Added', diff.add.map(h => h.title + ', ' + h.location + (h.badge ? ': ' + h.badge : '')));
  list('Removed', diff.remove.map(r => r.title + ': ' + r.why));
  list('Status changed', diff.update.filter(u => u.set.badge).map(u => u.home.title + ': ' + (u.set.badge.from || 'no label') + ' to ' + (u.set.badge.to || 'no label')));
  list('Price changed', diff.prices);
  list('Other details filled in or corrected', diff.update.map(u => {
    const k = Object.keys(u.set).filter(x => x !== 'badge');
    return k.length ? u.home.title + ': ' + k.map(x => SAYS[x] + (u.set[x].from && WORDS[x] ? ' (' + say(u.set[x].from) + ' to ' + say(u.set[x].to) + ')' : '')).join(', ') : '';
  }).filter(Boolean));
  if (diff.kept.length) list('Kept, for a person to look at', diff.kept);
  if (diff.notAdded.length) list('Not on the site, and not added until our records show it is ours and on show', diff.notAdded);
  if (diff.noType.length) list('Without a property type, so the site\'s type filter misses them', diff.noType);
  list('Still without a description', plan.homes.filter(h => !h.description && diff.notAdded.indexOf(h.title) === -1).map(h => h.title));
  return L.join('\n') + '\n';
}

module.exports = { wanted, compare, hold, report, priceBand, mark };
