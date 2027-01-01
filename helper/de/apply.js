/* ============================================================
   DE APPLY — writes one DE run into the database (plan §8, D6, D7, D31, D50, D54).

     await applyRun({ client, report, rows, now, courtesy })
       client    helper/supabase.js (or a fake with the same shape)
       report    the dry-run report (de-sync.js): ok/aborted, totals, live[]
       rows      every normalised DE row of the run, each with .stage (DE's own)
       courtesy  async row → { gvcListed, line }: the GVC-listed check (D35),
                 asked once per DE listing, then remembered in de_listings
       photo     optional { gone: async url → true when it no longer opens, page: async row → the page's own photo } (cover.js)
       pageFacts optional async (row, propertyType) → { taxesMonthly, maintenance | commonCharges, lotSize,
                 yearBuilt, mlsId }: DE's public page (page-facts.js), asked only when needsPage says so
     → { runId, changes, created (always 0), errors }

   What it does:
   - a listing linked to a DE id (or an open job at the same address + unit,
     which then gets the DE id: a deal at Prep to In contract first, else one Off market;
     never a Pitch deal or our own purchase, side 'buy'): DE's price, beds, baths, half baths and square
     feet go through GVC_FACTS at DE's rank (D79): DE wins, except that a value
     Matt typed holds while DE's own value hasn't changed since (D78); the
     moment DE's value changes, DE takes over (logged). DE's 0 sq ft or
     0 baths means "not known" (GVC_FACTS.deBlank, Match's M4 rule): it is
     never stored, and a 0 an older run stored is dropped once, logged, so
     the next source's figure shows (0 beds is a studio and is kept). City/state/zip/
     neighbourhood fill only when empty. DE's status goes in `de_stage`; the
     stage itself belongs to Asana and is never moved here (D50, S8). Every
     changed value is one `changes` row, source DE.
   - jobs are never made here (D54): a GVC-looking DE listing with no job is
     kept in de_listings with its courtesy line, the evidence for Match's M2
     ("On DE, not in Asana"). `addNew` / the config's deAddsNew are retired.
   - sold / rented: only by the listing's own DE id, never by address (an old
     sale of the same unit must not close today's listing; nor is a past deal the history import made,
     core.history, ever tied to a listing by address): de_stage, plus
     closePrice and closeDate in core. Transactions that aren't a job are
     remembered and otherwise ignored (D31).
   - the job's `de` snapshot keeps DE's closeDate when the row has one: Match's
     M5 compares it with Asana's Closing. It also keeps DE's zip, neighbourhood
     and property label (Match's M26 compares the zip). DE publishes no listing date, so
     there is none to keep (tune-up B2, checked 2026-10-21).
   - match: after the run, every staged job's Match check is stored in `match`
     where it changed (helper/match-store.js; found / cleared logged as 'match').
   - de_listings.raw is the DE snapshot plus the address (street, unit, city,
     state), so the Match page's "Link to a job" can put the jobs on the same
     street first (tune-up A). A job linked by hand has its de_listing_id
     stored, and that id is what finds it on the next run; `ignored` (Not ours)
     is never written here, so it stays.
   - an aborted run writes nothing but its `sync_runs` row.
   - a row someone else changed meanwhile (version check) is skipped and
     logged, never overwritten.
   It never touches Drive (D7).
   ============================================================ */
'use strict';

const P = require('../../assets/js/property-library.js');
const A = require('../../assets/js/address-aliases.js');
const F = require('../../assets/js/job-facts.js');
const W = require('../../assets/js/workspace-data.js');
const { storeMatches } = require('../match-store.js');
const { moved, needsPage, PAGE_FACTS } = require('./page-facts.js');
const { coverFor, PAGES_A_RUN } = require('./cover.js');

const DE_FACTS = ['price', 'beds', 'baths', 'halfBaths', 'sqft'];
const FILL_FACTS = ['city', 'state', 'zip', 'neighborhood'];
const OPEN = ['Prep', 'Live', 'Accepted offer', 'In contract'];

function snapshot(r) {
  const s = { status: r.status, price: r.price, closePrice: r.closePrice, beds: r.beds, baths: r.baths, halfBaths: r.halfBaths,
    sqft: r.sqft, priceChangePercent: r.priceChangePercent, openHouses: r.openHouses, listingUrl: r.listingUrl, cover: r.cover,
    zip: r.zip || null, neighborhood: r.neighborhood || null, propertyLabel: r.propertyLabel || null };
  if (r.closeAsGiven != null) s.closeAsGiven = r.closeAsGiven;   // a lease's total as Elliman sends it; closePrice is the month's rent (normalize.js)
  if (r.closeDate) s.closeDate = r.closeDate;   // Match's M5 compares it with Asana's Closing (tune-up B2)
  return s;
}
function sameValue(k, a, b) { return a === b || (k === 'halfBaths' && (a == null ? 0 : a) === (b == null ? 0 : b)); }

/* unlinked from this Elliman listing by hand (GVC_MATCH_LINK.untie): the sync never ties the pair again */
const untied = (p, r) => !!(p.core && Array.isArray(p.core.notDe) && p.core.notDe.indexOf(r.id) !== -1);

async function applyRun(o) {
  const { client, report } = o;
  const now = (o.now || new Date()).toISOString();
  const run = (await client.insert('sync_runs', { kind: 'de', started_at: now, rows_read: report.rowsRead || null,
    totals: report.totals || null, helper_version: o.helperVersion || null }))[0];
  const out = { runId: run.id, changes: 0, created: 0, errors: [] };
  const finish = (ok, errs) => client.update('sync_runs', { id: run.id },
    { finished_at: new Date().toISOString(), ok, changes: out.changes, errors: errs && errs.length ? errs : null });

  if (!report.ok) { await finish(false, [{ what: 'aborted', detail: report.aborted }]); return out; }
  try {
    await writeRows(o, run, out, now);
  } catch (e) {
    // the run row is always finished, with the reason
    await finish(false, out.errors.concat([{ what: 'failed', detail: e.message }]));
    throw e;
  }
  await finish(true, out.errors);
  return out;
}

async function writeRows(o, run, out, now) {
  const { client } = o;
  const props = await client.select('properties');
  const known = new Map((await client.select('de_listings')).map(d => [d.de_listing_id, d]));
  const byDe = new Map(props.filter(p => p.de_listing_id).map(p => [p.de_listing_id, p]));
  const cache = [], conflicted = new Set();

  const log = (pid, field, oldV, newV, note) => ({ property_id: pid, at: now, field, old_value: oldV === undefined ? null : oldV,
    new_value: newV === undefined ? null : newV, note: note || null, source: 'DE', run_id: run.id });

  async function write(p, patch, changes) {
    if (!changes.length && !Object.keys(patch).length) return;
    try {
      const r = await client.update('properties', { id: p.id }, patch, { version: p.version });
      Object.assign(p, JSON.parse(JSON.stringify(patch)), (r && r[0]) || {});   // the Match pass reads the row as it now is
      if (changes.length) await client.insert('changes', changes);
      out.changes += changes.length;
    } catch (e) {
      if (e.name !== 'ConflictError') throw e;
      out.errors.push({ what: 'conflict', detail: e.message, property: p.slug });
      conflicted.add(p.id);
    }
  }

  // a photo address that no longer opens is never kept (cover.js)
  const photo = o.photo || null, inFeed = new Set(o.rows.map(r => r.id));
  let pages = 0;
  const pagePhoto = async r => {
    if (pages >= PAGES_A_RUN) return null;
    pages++;
    try { return await photo.page(r); }
    catch (e) { out.errors.push({ what: 'photo', detail: 'DE page not read for its photo: ' + e.message, listing: r.id }); return null; }
  };

  for (const r of o.rows) {
    const cached = known.get(r.id) || {};
    // the cache row also keeps the address (never the job's own snapshot), so the Match page can offer the job it belongs to
    const entry = { de_listing_id: r.id, feed: r.feed, kind: r.kind, last_seen: now,
      raw: Object.assign(snapshot(r), { street: r.street || null, unit: r.unit || null, city: r.city || null, state: r.state || null }) };
    try {
    let p = byDe.get(r.id);

    if (r.feed === 'featured' && !p) {
      // a deal at this address that hasn't been tied to DE yet: a live one, else one off market
      // (never an old sold or archived one, a Pitch deal, our own purchase or an imported past deal: an old
      // sale of the unit must not take today's listing of it, stage 4)
      const here = props.filter(x => !x.de_listing_id && !untied(x, r) && x.kind === r.kind && x.side !== 'buy' && !(x.core && x.core.history) && (() => {
        const u = P.unitOf(x.core); return A.same(u.address, r.street) && A.unitKey(u.unit) === A.unitKey(r.unit);
      })());
      p = here.find(x => OPEN.indexOf(x.stage) !== -1) || here.find(x => x.stage === 'Off market');
    }

    if (p) {
      const core = Object.assign({}, p.core), changes = [], patch = {};
      let facts = core.facts || {};
      DE_FACTS.forEach(k => {
        if (r[k] == null) return;
        if (F.deBlank(k, r[k], r.baths)) {
          // DE doesn't know it: never a fact; a 0 an earlier run stored gives way to the next source
          if (!facts[k] || !facts[k].bySource || !F.deBlank(k, facts[k].bySource.DE, r.baths)) return;
          facts = F.forget(facts, k, 'DE');
          const next = facts[k] ? facts[k].value : null;
          changes.push(log(p.id, k, core[k] === undefined ? null : core[k], next, 'DE\'s 0 means not known, so it is no longer shown'));
          if (next === null) delete core[k]; else core[k] = next;
          return;
        }
        facts = F.adoptEdit(facts, k, core[k]);   // a builder's edit to core is Matt's (D78)
        const wasMatt = facts[k] && facts[k].source === 'Matt';
        facts = F.applyFact(facts, k, 'DE', r[k]).facts;
        const shown = facts[k].value;
        if (sameValue(k, core[k], shown)) return;
        const note = k === 'price' && r.priceChangePercent < 0 ? 'Price reduced ' + Math.abs(r.priceChangePercent).toFixed(1) + '% on DE'
          : wasMatt && facts[k].source === 'DE' ? 'DE\'s own value changed, so it replaces the one Matt typed' : null;
        changes.push(log(p.id, k, core[k], shown, note));
        core[k] = shown;
      });
      // DE's public page carries tax, maintenance / common charges, lot size, year built, MLS id (D47, S20)
      let pageStamp = null;
      if (o.pageFacts && r.feed === 'featured' && needsPage(p, r, new Date(now))) {
        try {
          const got = await o.pageFacts(r, core.propertyType);
          PAGE_FACTS.forEach(k => {
            if (!got || got[k] == null) return;
            facts = F.adoptEdit(facts, k, core[k]);
            const wasMatt = facts[k] && facts[k].source === 'Matt';
            facts = F.applyFact(facts, k, 'DE', got[k]).facts;
            const shown = facts[k].value;
            if (sameValue(k, core[k], shown)) return;
            changes.push(log(p.id, k, core[k], shown, wasMatt && facts[k].source === 'DE' ? "DE's own value changed, so it replaces the one Matt typed" : null));
            core[k] = shown;
          });
          // pageFactsHas: what the page gave this time; a cost it no longer gives stays shown, but isn't Elliman's word any more
          pageStamp = { pageFactsAt: now, pageFactsPrice: r.price == null ? null : r.price, pageFactsHas: PAGE_FACTS.filter(k => got && got[k] != null), homeType: (got && got.homeType) || null };
        } catch (e) {
          out.errors.push({ what: 'page', detail: 'DE page not read: ' + e.message, listing: r.id });
        }
      }
      if (Object.keys(facts).length) core.facts = facts;
      FILL_FACTS.forEach(k => { if (!core[k] && r[k]) core[k] = r[k]; });
      if (r.listingUrl && core.listingUrl !== r.listingUrl) core.listingUrl = r.listingUrl;
      if (r.feed === 'transactions' && r.closePrice != null && core.closePrice !== r.closePrice) {
        changes.push(log(p.id, 'closePrice', core.closePrice, r.closePrice));
        core.closePrice = r.closePrice;
      }
      // a lease's total no month's rent can be read from: one stored as the rent before goes
      if (r.feed === 'transactions' && r.closePrice == null && r.closeAsGiven != null && core.closePrice === r.closeAsGiven) {
        changes.push(log(p.id, 'closePrice', core.closePrice, null));
        delete core.closePrice;
      }
      if (r.feed === 'transactions' && r.closeDate && core.closeDate !== r.closeDate) {
        changes.push(log(p.id, 'closeDate', core.closeDate, r.closeDate));
        core.closeDate = r.closeDate;
      }
      if (JSON.stringify(core) !== JSON.stringify(p.core)) patch.core = core;
      const snap = snapshot(r);
      if (photo) snap.cover = await coverFor(p, r, { gone: photo.gone, pagePhoto, moved: moved(p, r) });
      // the page-read stamp belongs to the job's snapshot, not to DE's feed row: carry it over
      // (never from another listing: a relinked job whose new page couldn't be read is asked again at the next run)
      const stamp = pageStamp || (p.de && p.de.pageFactsAt && !moved(p, r) ? Object.assign({ pageFactsAt: p.de.pageFactsAt, pageFactsPrice: p.de.pageFactsPrice }, p.de.pageFactsHas ? { pageFactsHas: p.de.pageFactsHas } : {}, p.de.homeType !== undefined ? { homeType: p.de.homeType } : {}) : null);
      if (stamp) Object.assign(snap, stamp);
      if (JSON.stringify(snap) !== JSON.stringify(p.de)) { patch.de = snap; patch.de_status = r.status; }
      if (p.de_listing_id !== r.id) patch.de_listing_id = r.id;
      // DE's own stage, kept beside Asana's (D50, S8): DE never moves `stage`
      if (r.stage && p.de_stage !== r.stage) {
        changes.push(log(p.id, 'de_stage', p.de_stage || null, r.stage));
        patch.de_stage = r.stage;
      }
      await write(p, patch, changes);
      entry.property_id = p.id;
    } else if (r.feed === 'featured') {
      // a home offered for both sale and rent is one Asana task, a sale (Ayuen, 2026-12-14): Elliman's rental of
      // a live sale job's unit belongs to that job, so it is neither "on Elliman, not in Asana" nor a second listing
      // (never one marked "Not ours"). The home back as a new sale: the tie moves off its closed one, only onto the one open
      // sale of that unit. A link made by hand is the listing's own de_listing_id, so it is `p` above and never comes here
      if (r.kind === 'rental' && !cached.ignored) {
        const sales = props.filter(x => x.kind === 'sale' && x.side !== 'buy' && !untied(x, r) && (() => {
          const u = P.unitOf(x.core), z = v => String(v || '').slice(0, 5);   // two zips that differ: the same street name in another town
          return !!u.unit && A.same(u.address, r.street) && A.unitKey(u.unit) === A.unitKey(r.unit) && !(z(r.zip) && z(x.core.zip) && z(r.zip) !== z(x.core.zip));
        })());
        const open = sales.filter(x => OPEN.indexOf(x.stage) !== -1), tied = sales.find(x => x.id === cached.property_id);
        if (open.length && (!cached.property_id || (tied && W.isArchived(tied) && open.length === 1))) entry.property_id = open[0].id;
      }
      // no job: never made here (D54); the GVC check is kept as Match's evidence (M2)
      if (cached.gvc_listed === undefined || cached.gvc_listed === null) {
        const c = await o.courtesy(r);
        entry.gvc_listed = !!c.gvcListed; entry.courtesy = c.line || null; entry.checked_at = now;
      }
    }
    } catch (e) {
      // one listing failing (a network blip, a slug clash) is logged; the rest still sync
      out.errors.push({ what: 'listing', detail: e.message, listing: r.id });
    }
    cache.push(entry);
  }

  // a listing that left Elliman's list: its photo goes when the photo host drops it
  if (photo) for (const p of props) {
    if (!p.de || !p.de.cover || inFeed.has(p.de_listing_id) || !(await photo.gone(p.de.cover))) continue;
    try { await write(p, { de: Object.assign({}, p.de, { cover: null }) }, []); }
    catch (e) { out.errors.push({ what: 'photo', detail: e.message, listing: p.de_listing_id }); }
  }

  // Match, from the rows as they now stand (spec §5), with this run's DE listings as they will be cached (M19)
  const deListings = cache.map(e => Object.assign({}, known.get(e.de_listing_id) || {}, e));
  // when Elliman last showed each listing: every stored row, this run's on top, so one that just left the feeds reads as it does in the Asana run
  const deSeen = new Map([...known.values(), ...cache].map(d => [d.de_listing_id, d.last_seen]));
  const ms = await storeMatches({ client, rows: props, now, runId: run.id, roster: o.roster, initials: o.initials, skip: conflicted, deListings, deSeen, deLinked: [...known.values()].concat(deListings) });
  out.errors.push(...ms.errors);

  // PostgREST writes one column list per batch and fills the gaps with null, so
  // entries are sent in groups with the same fields: a cached GVC check is never blanked
  const groups = new Map();
  cache.forEach(e => { const k = Object.keys(e).sort().join(','); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(e); });
  for (const g of groups.values()) {
    for (let i = 0; i < g.length; i += 500) await client.upsert('de_listings', g.slice(i, i + 500), 'de_listing_id', { quiet: true });
  }
}

module.exports = { applyRun, snapshot, DE_FACTS, FILL_FACTS };
