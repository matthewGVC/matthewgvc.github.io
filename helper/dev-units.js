/* ============================================================
   DEV UNITS — a development's units on Elliman become its deals (decision 72).

     await syncDevUnits(client, { now?, log? }) → { created, moved }
       client  helper/supabase.js (or a fake with the same shape)
       log     where a row it can't read is reported (default console.error)

   Le Reve (200 E Boca Raton Rd, units B, C, E) and Casa Avenida (102 SE 5th Ave, units
   2 and 8) sell their units through the development, so they have no Asana task. Run by
   de-sync.js after every good Elliman read (never an aborted one):
   - a GVC-listed de_listings row that isn't set aside, at a street of a development that
     isn't archived (GVC_DEV_ADDRESSES, and a building's own facts.address in its own town, R12), with no property_id, becomes a deal in that
     development: slug as an Asana-made deal's (the Elliman id's last six on a clashing slug),
     label by the naming rule (GVC_NAME.nameOf: "200 E Boca Raton Rd - B", never " (Rental)", as an
     Asana-linked deal's label), the development's own spelling of the street and its market, stage source 'DE',
     no Asana task, no folder (decision 21), its place (place-store.js), and
     de_listings.property_id set. The next Elliman read fills its price and facts through
     the de_listing_id, as for any job (de/apply.js).
   - such a deal made before the naming rule takes its rule label on its next run (one `changes`
     row, field label, note "Named by the naming rule").
   - when Elliman gives such a unit a new letter or number (Casa Avenida's 8 became A), the deal follows: its unit, its label and its
     place, one `changes` row (field unit). Its slug stays, so old links open. Not while another live row of the deal still says the old
     unit (Elliman's two feeds), nor when another deal of the development already has the new one: that is logged and left alone.
   - such a deal's stage follows Elliman (de/status.js mapStage; Sold and Rented become
     Archived), one `changes` row each move, its note in the workspace's stage words
     ("Elliman shows it In contract", workspace-data.js stageWord), until an Asana task takes it
     over (asana_gid set) or someone else set its stage (stage_source no longer 'DE').
   - Elliman gives one unit different ids on its featured and transactions feeds (a unit that sells
     leaves one and appears on the other), so the rows are grouped by unit first: the same development
     street and unit (A.unitKey) and kind. A unit has one deal, and its stage comes from all its rows
     together: any Sold or Rented row archives it; else its most recently seen row's status; and it
     is gone (Off market) only when every row of the unit is over 30 days unseen. An unlinked row of a
     unit that already has a deal (another row linked to it, or a deal of that development whose core
     street and unit are the unit's) is linked to that deal (de_listings.property_id), never made a
     second deal. properties.de_listing_id stays the id the deal was made with.
   - every de_listings row is read, whatever its last_seen, and two rules end or reopen a unit
     (stage 4, decision 27): a unit Elliman stopped listing (every row's last_seen over 30 days old and
     no row Sold or Rented) moves to Off market, stage source 'DE', note "No longer on
     Elliman", so the Overview hides it; and a unit Elliman shows again (Active after Sold, or
     back on the feed after Off market) follows Elliman back to its stage (Archived or Off market
     to Live), as an Asana-run deal comes back when Asana moves it back.
   - a status mapStage doesn't know is logged for that row, which is left alone; the rest run.
   This is the one exception to D54 ("jobs are never made from Elliman") and D50 ("Elliman
   never moves the stage"): de/apply.js keeps both rules. Nothing here touches Asana or Drive.
   ============================================================ */
'use strict';

const MAP = require('../assets/js/asana-map.js');
/* held by a buyer's or a tenant's task, now or until its name was put right: its old name can be a client's, and is not logged (asana/apply.js) */
const theirs = p => !!(p.asana && p.asana.fields && (!MAP.isGvcListing(p.asana) || p.asana.wasTheirs));

const P = require('../assets/js/property-library.js');
const A = require('../assets/js/address-aliases.js');
const DA = require('../assets/js/dev-addresses.js');
const W = require('../assets/js/workspace-data.js');
const GP = require('../assets/js/places.js');
const N = require('../assets/js/naming.js');
const { mapStage } = require('./de/status.js');
const { findOrMakePlace, followRename } = require('./place-store.js');

const ARCHIVES = { Sold: 'Archived', Rented: 'Archived' };
const GONE_DAYS = 30;

/* the stage a unit holds: Elliman's, except Sold and Rented archive, and a unit Elliman stopped listing
   (last_seen over 30 days before now, and not Sold or Rented) is Off market. No last_seen: not gone */
function stageOf(mapped, lastSeen, now) {
  if (ARCHIVES[mapped]) return ARCHIVES[mapped];
  const seen = lastSeen ? Date.parse(lastSeen) : NaN;
  if (!isNaN(seen) && Date.parse(now) - seen > GONE_DAYS * 86400000) return 'Off market';
  return mapped;
}

/* an Elliman-only unit's name, by the naming rule (it has no Asana task to name it), without " (Rental)"
   as an Asana-linked deal's label; '' with no street */
function ruleLabel(core, market) {
  core = core || {};
  if (!String(core.address || '').trim()) return '';
  return N.nameOf({ street: core.address, unit: core.unit }, market, {});
}

/* the development whose street this is, and that street as the workspace spells it; two that could be it are nobody's */
function devStreet(raw, streets) {
  const hits = streets.filter(x => A.sameStreet(x.street, raw.street) && (!x.town || GP.sameTown(x.town, raw.city)));
  return hits.length && hits.every(h => h.slug === hits[0].slug) ? { slug: hits[0].slug, street: hits[0].street } : null;
}

async function syncDevUnits(client, o) {
  o = o || {};
  const now = (o.now || new Date()).toISOString(), log = o.log || (m => console.error(m));
  const out = { created: 0, moved: 0 };
  const devs = await client.select('dev_projects', null, 'id,slug,label,market,archived_at,facts'), streets = DA.streets(devs);
  const units = (await client.select('de_listings'))
    .map(d => ({ d, at: d.gvc_listed && !d.ignored && d.raw && d.raw.street ? devStreet(d.raw, streets) : null }))
    .filter(u => u.at);
  if (!units.length) return out;   // nothing at a development's street: the other tables aren't read
  const props = await client.select('properties');
  const cache = { places: await client.select('places'), buildings: await client.select('buildings') };
  const slugs = new Set(props.map(p => p.slug));
  const change = (pid, field, oldV, newV, note) => ({ property_id: pid, at: now, field, old_value: oldV === undefined ? null : oldV,
    new_value: newV === undefined ? null : newV, note: note || null, source: 'DE' });

  // one group per unit: Elliman's two feeds give a unit two ids
  const groups = new Map();
  for (const u of units) {
    const key = u.at.slug + '|' + (u.d.kind || 'sale') + '|' + A.unitKey(u.d.raw.unit);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(u);
  }
  const seenAt = d => { const t = d.last_seen ? Date.parse(d.last_seen) : NaN; return isNaN(t) ? Infinity : t; };

  for (const g of groups.values()) {
    try {
      const at = g[0].at, rows = [];
      for (const u of g) {
        try { rows.push({ u, mapped: mapStage(u.d.raw) }); } catch (e) { log('dev units: ' + e.message); }
      }
      if (!rows.length) continue;
      // the row that speaks for the unit: a Sold or Rented one, else the most recently seen
      const rank = (a, b) => seenAt(b.u.d) - seenAt(a.u.d);
      const rep = rows.filter(r => ARCHIVES[r.mapped]).sort(rank)[0] || rows.slice().sort(rank)[0];
      const mapped = rep.mapped, stage = stageOf(mapped, rep.u.d.last_seen, now), gone = stage === 'Off market';
      const dev = devs.find(x => x.slug === at.slug && !x.archived_at);
      const key = A.unitKey(rep.u.d.raw.unit), kind = rep.u.d.kind || 'sale';
      // the unit's deal: one a row is linked to, one made on an earlier run whose last step failed, or a deal of this development at this unit
      let p = null;
      for (const r of rows) { if (r.u.d.property_id) { p = props.find(x => x.id === r.u.d.property_id); if (p) break; } }
      if (!p && rows.some(r => r.u.d.property_id)) continue;   // linked to a deal that isn't here
      if (p && (!p.dev_project_id || p.asana_gid)) continue;
      if (!p && dev) {
        p = props.find(x => rows.some(r => x.de_listing_id === r.u.d.de_listing_id)) ||
          props.find(x => x.dev_project_id === dev.id && (x.kind || 'sale') === kind && x.core && A.sameStreet(x.core.address, at.street) && A.unitKey(x.core.unit) === key) || null;
        if (p && p.asana_gid) continue;
        // unlinked from this listing by hand: never tied again, nor made a second time
        if (p && rows.some(r => ((p.core || {}).notDe || []).indexOf(r.u.d.de_listing_id) !== -1)) continue;
      }
      if (!p) {
        if (!dev) continue;
        const raw = rep.u.d.raw, deId = rep.u.d.de_listing_id;
        const core = { address: at.street, unit: raw.unit || '', city: raw.city || null, state: raw.state || null };
        const place = await findOrMakePlace(client, cache, { core, market: dev.market || null, devId: dev.id });
        let slug = P.slugOfCore(core);
        if (slugs.has(slug)) slug = slug + '-' + String(deId).slice(-6);
        slugs.add(slug);
        p = (await client.insert('properties', { slug, label: ruleLabel(core, dev.market || null) || P.labelOf(core), core, kind, market: dev.market || null, stage,
          stage_source: 'DE', units: core.unit ? [core.unit] : [], asana_gid: null, de_listing_id: deId, folder_state: 'unlinked',
          dev_project_id: dev.id, place_id: place ? place.id : null }))[0];
        props.push(p);
        await client.insert('changes', [change(p.id, null, null, null, 'Found on Elliman: a unit of ' + (dev.label || dev.slug)),
          change(p.id, 'stage', null, stage), change(p.id, 'kind', null, kind)]);
        out.created++;
      } else {
        const patch = {}, ch = [];
        // Elliman gave the unit a new letter: the deal's unit and place follow, then its label below
        const said = String(rep.u.d.raw.unit || '').trim(), old = (p.core || {}).unit;
        if (said && old && !gone && rep.u.d.property_id === p.id && A.unitKey(old) !== key) {
          const still = units.some(u => u.d.property_id === p.id && A.unitKey(u.d.raw.unit) === A.unitKey(old) && seenAt(u.d) >= Date.parse(now) - 3 * 86400000);
          const taken = props.some(x => x.id !== p.id && x.dev_project_id === p.dev_project_id && (x.kind || 'sale') === kind && x.stage !== 'Archived' && A.unitKey((x.core || {}).unit) === key);
          if (taken) log('dev units: Elliman calls ' + p.label + ' unit ' + said + ', which another home here already is.');
          else if (!still) {
            const core = Object.assign({}, p.core, { unit: said });
            patch.core = core; patch.units = [said];
            const pid = await followRename(client, cache, { deal: p, core, market: p.market, devId: p.dev_project_id, others: props.filter(x => x.id !== p.id && x.place_id && x.place_id === p.place_id) });
            if (pid !== (p.place_id || null)) patch.place_id = pid;
            ch.push(change(p.id, 'unit', old, said, 'Elliman\'s name for this home'));
          }
        }
        // a unit made before the naming rule takes its rule name on its next run
        const label = ruleLabel(patch.core || p.core, p.market);
        if (label && label !== p.label) { patch.label = label; ch.push(change(p.id, 'label', theirs(p) ? null : p.label || null, label, 'Named by the naming rule')); }
        const moves = p.stage_source === 'DE' && p.stage !== stage;
        if (moves) { patch.stage = stage; patch.stage_source = 'DE'; ch.push(change(p.id, 'stage', p.stage, stage, gone ? 'No longer on Elliman' : 'Elliman shows it ' + W.stageWord(mapped, p.kind))); }
        if (ch.length) {
          await client.update('properties', { id: p.id }, patch, { version: p.version });
          await client.insert('changes', ch);
          if (moves) out.moved++;
        }
      }
      // every row of the unit points at its one deal
      for (const r of rows) {
        if (!r.u.d.property_id) await client.update('de_listings', { de_listing_id: r.u.d.de_listing_id }, { property_id: p.id });
      }
    } catch (e) {
      log('dev units: ' + e.message);
    }
  }
  return out;
}

module.exports = { syncDevUnits };
