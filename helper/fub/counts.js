/* helper/fub/counts.js: turns Follow Up Boss people into lead counts (stage 11d). Pure: no network, no files, no clock.

   A "door" is one place leads come from, a row of lead_doors: { id, label, fub_sources, fub_tags, sort, unnamed }.
   The one built-in door (unnamed: true, "Not named yet") takes everyone who matches no other.

     matchDoor(row, doors)  → the id of the door a person belongs to. A tag match beats a source match; among doors that
                              match the same way, the one listed first wins (by sort, then id). Case and outer spaces are
                              ignored. A person always gets exactly one door.
     tally(rows, doors)     → [{ door_id, day, n }]: only people who arrived by themselves (createdVia API), by door and by
                              New York day, each person once by id, leaving out contact lists loaded by API
                              (CONTACT_LISTS). No name, id, source or tag leaves this file.
     byVia(rows, doors)     → { <door id>: { api, import, hand } }: how every matched person arrived (for the catch-up's
                              check that a door's people mostly arrived by themselves). "Manually" and anything that is
                              neither API nor Import count as by hand.
     nyDay(created)         → the New York calendar day ('2026-12-14') of an instant, whatever the PC's zone is.
     firstOfWindow(day)     → the first of the 30 days ending on `day` (the day and the 29 before it).

   What the rows may carry is decided in read.js (PEOPLE_FIELDS: no names, phones or emails). */
'use strict';

const WINDOW_DAYS = 30;
const ZONE = 'America/New_York';
const FORMAT = new Intl.DateTimeFormat('en-CA', { timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });

function nyDay(created) {
  const t = created instanceof Date ? created.getTime() : Date.parse(created);
  if (!Number.isFinite(t)) return null;
  const p = {};
  FORMAT.formatToParts(new Date(t)).forEach(x => { p[x.type] = x.value; });
  return p.year + '-' + p.month + '-' + p.day;
}

/* calendar-day arithmetic on 'YYYY-MM-DD' (no zone involved) */
const addDays = (day, n) => { const d = new Date(day + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const daysBetween = (from, to) => Math.round((Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / 86400000);
const firstOfWindow = day => addDays(day, -(WINDOW_DAYS - 1));

const norm = s => String(s == null ? '' : s).trim().toLowerCase();
const listed = doors => (doors || []).filter(d => !d.unnamed).slice().sort((a, b) => (a.sort - b.sort) || (String(a.id) < String(b.id) ? -1 : String(a.id) > String(b.id) ? 1 : 0));

function matchDoor(row, doors) {
  const order = listed(doors), un = (doors || []).find(d => d.unnamed);
  if (!un) throw new Error('The list of places has no built-in "Not named yet" place.');
  const tags = (Array.isArray(row && row.tags) ? row.tags : []).map(norm).filter(Boolean), source = norm(row && row.source);
  const byTag = order.find(d => (d.fub_tags || []).some(t => tags.includes(norm(t)) && norm(t)));
  if (byTag) return byTag.id;
  const bySource = source && order.find(d => (d.fub_sources || []).some(s => norm(s) === source));
  return bySource ? bySource.id : un.id;
}

/* A person's own contacts, loaded through the API (Marli's, 2026-12-17), are not leads. Only someone no named place
   claims is skipped, and only in tally: byVia still accounts for everyone. */
const CONTACT_LISTS = ['soi', 'referral'];

const isApi = row => norm(row && row.createdVia) === 'api';

function tally(rows, doors) {
  const seen = new Set(), counts = new Map(), un = (doors || []).find(d => d.unnamed);
  (rows || []).forEach(r => {
    if (!r || r.id === undefined || r.id === null || seen.has(r.id)) return;
    seen.add(r.id);
    const day = nyDay(r.created);
    if (!day || !isApi(r)) return;
    const door = matchDoor(r, doors);
    if (door === un.id && CONTACT_LISTS.includes(norm(r.source))) return;
    const k = door + '|' + day;
    counts.set(k, (counts.get(k) || 0) + 1);
  });
  return [...counts].map(([k, n]) => { const [door_id, day] = k.split('|'); return { door_id, day, n }; })
    .sort((a, b) => (a.door_id < b.door_id ? -1 : a.door_id > b.door_id ? 1 : a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
}

function byVia(rows, doors) {
  const seen = new Set(), out = {};
  (doors || []).forEach(d => { out[d.id] = { api: 0, import: 0, hand: 0 }; });
  (rows || []).forEach(r => {
    if (!r || r.id === undefined || r.id === null || seen.has(r.id)) return;
    seen.add(r.id);
    const via = norm(r.createdVia), k = via === 'api' ? 'api' : via === 'import' ? 'import' : 'hand';
    out[matchDoor(r, doors)][k]++;
  });
  return out;
}

module.exports = { matchDoor, tally, byVia, nyDay, addDays, daysBetween, firstOfWindow, isApi, WINDOW_DAYS, ZONE };
