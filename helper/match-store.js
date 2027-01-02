/* ============================================================
   MATCH STORE — keeps each job's Match check result after a sync run
   (spec §5, S14). Used by helper/asana/apply.js and helper/de/apply.js.

     matchUpdate(row, list, nowIso, owner, runId) → { match, changes } | null
         the new `match` ({ list, dismissed }, since carried over) and one
         `changes` row (source 'match') per mismatch found or cleared;
         null when the stored result is already this one
     await storeMatches({ client, rows, now, runId, roster?, initials?, people?, skip?, deListings?, deSeen?, deLinked?, devs?, sources? })
         runs GVC_MATCH.check on every staged listing in `rows` (the run's
         in-memory rows, already updated) and writes `match` where it changed,
         with `rows`' stageless ones as the library (M20) and the de_listings
         rows (M19: `deListings` when the run has them, else read once here),
         the developments (M29: `devs`, else read once here), each given house_place_id: the
         place of its house_listing_id row, so a repeat listing on the house's place is no M29,
         version-checked: a row someone changed meanwhile is skipped, and one
         row failing (a network blip) is noted while the rest are stored.
         deSeen (M1 on a listing sent back to Prep to relist, R11b): a Map of a de_listings id to its last_seen. The Elliman run gives one made from
         every stored row it read, not only the ones in its feeds; with no deListings it is made from the rows read here, so both runs say the same.
         null (deListings given without it, or the read failed): not known, and a line already stored stays.
         deLinked: every stored de_listings row with the deal it belongs to, for unitSeenOf; the Elliman run gives it, its deListings being only what the feeds
         hold now. Not given: deListings.
         sources (M45): the source_findings rows (migration 0061), a short list added to by hand in Supabase, read once here. A failed read: a line
         already stored stays.
         skip: a Set of row ids that already conflicted in this run (left alone).
       → { stored, errors: [{ what: 'conflict' | 'match', detail, row }] }

   Dismissals (match.dismissed) are kept as they are: the pages write them.
   ============================================================ */
'use strict';

const M = require('../assets/js/match-check.js');
const { fits } = require('./asana/house-again.js');
const W = require('../assets/js/workspace-data.js');
const { isDuplicate } = require('./asana/link.js');

function matchUpdate(row, list, now, owner, runId) {
  const r = M.merge(row.match, list, now);
  if (!r.changed) return null;
  const was = new Map(((row.match || {}).list || []).map(m => [m.key || m.code, m]));
  const is = new Map(r.match.list.map(m => [m.key, m]));
  const log = (key, oldV, newV, note) => Object.assign({ at: now, field: 'match', old_value: oldV, new_value: newV, note, source: 'match', run_id: runId || null }, owner);
  const changes = r.found.map(k => log(k, null, k, 'Mismatch found: ' + is.get(k).text))
    .concat(r.cleared.map(k => log(k, k, null, 'Mismatch cleared: ' + was.get(k).text)));
  return { match: r.match, changes };
}

/* a table that could not be read: the checks are told it isn't known (null, never an empty list), and the log says so */
const unread = (what, e) => { console.log('errors: ' + what + ' couldn\'t be read, so what depends on it stays as it was (' + e.message + ')'); return null; };

async function latestPeople(client) {
  let rows;
  try { rows = await client.select('asana_people', null, null, { keep: true }); } catch (e) { return unread('the People list', e); }
  rows = rows || [];
  const latest = rows.reduce((m, r) => (r.seen_at && r.seen_at > m ? r.seen_at : m), '');
  return rows.filter(r => (r.seen_at || '') === latest);
}

/* the developments M29 looks at: live ones only (a possible return or a finished one is no twin, 0036); a failed read leaves M29 as it was, never the run */
async function devRows(client) { return liveDevs(await allDevs(client)); }
const liveDevs = list => (list || []).filter(d => !d.status || d.status === 'active');
/* every development, whatever its status (unitSeenOf: a finished building's units are still its units); null when it can't be read */
async function allDevs(client) {
  try { return (await client.select('dev_projects', null, 'id,slug,label,status,archived_at,house_listing_id,facts,drive_folder', { keep: true })) || []; } catch (e) { return unread('the developments', e); }
}

/* the DE listings M19 looks at, and when each was last seen: null when the read failed (M19 is then left as it was, never the run) */
async function deRows(client) {
  try { return (await client.select('de_listings', null, 'de_listing_id,feed,kind,gvc_listed,property_id,ignored,courtesy,last_seen,raw', { keep: true })) || []; } catch (e) { return unread('the Elliman listings', e); }
}

/* what a check against the sources found wrong in Asana (M45); null when it can't be read, the table not being there yet included */
async function sourceRows(client) {
  try { return (await client.select('source_findings', null, 'property_id,field,asana_field,had,says,fix')) || []; } catch (e) { return unread('what was checked against the papers', e); }
}

/* when Elliman last showed a building's unit (Casa Avenida, Le Rêve), for M44: one relisted there gets a new number linked to the same deal (dev-units.js),
   so it is the newest day of its numbers of the same kind (a rental there says nothing about the sale) in a feed of what is listed now (a past deal's row is
   read each time for ever). With the developments not read, one made from Elliman with no Asana task is taken for a unit. undefined for everything else, a house development's homes included: those go by their own number */
function unitSeenOf(p, deSeen, linked, devs) {
  if (!p.dev_project_id) return undefined;
  const d = devs && devs.find(x => x.id === p.dev_project_id);
  if (devs ? !d || d.house_listing_id || W.homesOf(d) : p.asana_gid || p.stage_source !== 'DE') return undefined;
  if (!deSeen) return null;
  const at = v => Date.parse(v || '') || 0;
  return linked.filter(r => r.property_id === p.id && r.feed !== 'transactions' && (r.kind || 'sale') === (p.kind || 'sale')).map(r => deSeen.get(r.de_listing_id))
    .reduce((b, v) => at(v) > at(b) ? v : b, deSeen.get(p.de_listing_id) || null);
}

async function storeMatches(o) {
  const { client, rows, now, runId } = o;
  const roster = o.roster || require('./roster.js').roster();
  const initials = o.initials || require('./roster.js').rosterInitials();
  const people = o.people || await latestPeople(client);
  const read = o.deListings ? null : await deRows(client);
  const deListings = o.deListings || read || [];
  const deSeen = o.deSeen || (read ? new Map(read.map(d => [d.de_listing_id, d.last_seen])) : null);
  const placeOf = new Map(rows.map(r => [r.id, r.place_id || null]));
  const every = o.devs || await allDevs(client);
  const devs = !every ? null : (o.devs || liveDevs(every)).map(d => { const f = fits(d, rows); return Object.assign({}, d, { house_place_id: (d.house_listing_id && placeOf.get(d.house_listing_id)) || null, house_asks: f.rows.map(x => x.row.id), house_why: f.asks }); });   // a house listed again that the sync didn't move by itself (asana/house-again.js)
  const library = rows.filter(r => !r.stage);
  // the listings whose zip says something about their home's (M43), by place: the ones the zip fill goes by too
  const atPlace = new Map();
  rows.filter(r => r.place_id && r.side !== 'buy' && r.stage !== 'Archived' && !(r.asana && (r.asana.gone || isDuplicate(r.asana.name)))).forEach(r => atPlace.set(r.place_id, (atPlace.get(r.place_id) || []).concat(r)));
  // and our own purchases there, by their Elliman listing alone: a new house still carrying the link of the old one we bought (M7, 401 Brown St)
  const bought = new Map();
  rows.filter(r => r.place_id && r.side === 'buy' && r.de_listing_id).forEach(r => bought.set(r.place_id, (bought.get(r.place_id) || []).concat({ id: r.id, de_listing_id: r.de_listing_id, stage: r.stage })));
  const sources = o.sources || await sourceRows(client);
  const out = { stored: 0, errors: [] };
  for (const p of rows) {
    if (!p.stage || (o.skip && o.skip.has(p.id))) continue;   // library rows aren't jobs
    const u = matchUpdate(p, M.check(p, { roster, initials, people, now, deListings: o.deListings || read, deSeen, unitSeen: unitSeenOf(p, deSeen, o.deLinked || deListings, every), library, devs, sources: sources && sources.filter(s => s.property_id === p.id), homes: (atPlace.get(p.place_id) || []).concat(bought.get(p.place_id) || []).filter(r => r.id !== p.id) }), now, { property_id: p.id }, runId);
    if (!u) continue;
    try {
      const r = await client.update('properties', { id: p.id }, { match: u.match }, { version: p.version });
      Object.assign(p, { match: u.match }, (r && r[0]) || {});
      if (u.changes.length) await client.insert('changes', u.changes);
      out.stored++;
    } catch (e) {
      out.errors.push({ what: e.name === 'ConflictError' ? 'conflict' : 'match', detail: 'Match not stored: ' + e.message, row: p.slug || p.id });
    }
  }
  return out;
}

module.exports = { matchUpdate, storeMatches, devRows };
