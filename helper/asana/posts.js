/* ============================================================
   ASANA POSTS — the 💬 Social Media project's posts, counted per job (Matt's notes, 10-22).

     await readPosts(asana, gid)        → keepPost rows (allow.js), routines left out
     jobFor(tag, props)                 → the job a "🏡2026 Properties" tag names, or null
     devFor(tag, devs)                  → the development a tag names ("Le Reve", "Opus 77
                                          Ridge Road"), or null; a job's own match comes first
     await applyPosts({ client, posts, now })
       → { linked, unlinked: [tag], rows }

   A post's tag is free text ("555 W 59th PHC", "1050 fifth 2E", "40 chapel lane"). It
   names a job when its street matches the job's address (the tag itself, the tag less
   its last word, or less a trailing "6th Floor"); with more than one job on that street
   the tag must also carry the job's unit ("PHC", "#204", "18/19"). Only jobs with a
   stage are looked at, never our own purchase (side 'buy'). Several deals on one place
   (a sale and a rental, a repeat listing) are one job here: the post goes to the
   place's lead deal (GVC_PLACES.lead: a live one, a sale before a rental, the newest).
   A tag naming no job but a development (its name as whole words
   in the tag) goes to the development; one naming neither is cached unlinked.

   Every post is cached in asana_tasks as kind 'post' (only read here; D77 was lifted 2026-11-03 and edits go through asana-write.js): name, section,
   due_on, completed_at and { tags, format, stage, link } in fields. A post that has left
   the project keeps its row but loses its job, so it stops being counted.
   A task that is a listing project's too is no post here: its listing line stays as it is.
   Writes nothing to Asana; touches no job row.
   ============================================================ */
'use strict';

const allow = require('./allow.js');
const { sameTask } = require('./same-task.js');
const A = require('../../assets/js/address-aliases.js');
const GP = require('../../assets/js/places.js');
const MAP = require('../../assets/js/asana-map.js');

const ROUTINES = /tasks?\s*&\s*routines/i;

async function readPosts(asana, gid) {
  const raw = await asana.get('/projects/' + gid + '/tasks', { opt_fields: allow.POST_FIELDS });
  return raw.map(r => allow.keepPost(r, gid)).filter(p => !ROUTINES.test(p.section || ''));
}

const squash = s => String(s || '').toLowerCase().replace(/[#\s]/g, '');

/* [{ street, unit }]: the tag as written (a unit after " - "), less its last word
   (the unit), less a trailing "6th Floor" */
function streetForms(tag) {
  const head = String(tag || '').replace(/,.*/, '').trim(), words = head.split(/\s+/).filter(Boolean);
  const forms = [{ street: head, unit: (A.splitName(head) || {}).unit || '' }];
  if (words.length > 2) forms.push({ street: words.slice(0, -1).join(' '), unit: words[words.length - 1] });
  if (words.length > 3 && /^floor$/i.test(words[words.length - 1])) forms.push({ street: words.slice(0, -2).join(' '), unit: words.slice(-2).join(' ') });
  return forms;
}

function sameStreet(addr, street) {
  try { return !!addr && A.sameStreet(addr, street); } catch (e) { return false; }
}

/* one unit, however written: "PHC" = "phc" = "Penthouse C", "6th Floor" = "6", "#204" = "204", and a
   tag may leave off the line letter ("18/19" for "18/19E") */
const unitKey = u => squash(u).replace(/^(unit|apt|residence)/, '').replace(/^penthouse/, 'ph').replace(/^townhouse/, 'th').replace(/(\d)(st|nd|rd|th)?(floor|fl)$/, '$1');
function unitsAgree(a, b) {
  const x = unitKey(a), y = unitKey(b);
  if (!x || !y) return false;
  if (x === y) return true;
  const stem = s => s.replace(/[a-z]+$/, '');
  return /\d/.test(x) && (stem(y) === x || stem(x) === y);
}

/* a job on the tag's street whose unit the tag doesn't contradict: a tag naming a unit
   ("1050 Fifth - 10C") never lands on another unit of that building (1050 Fifth 2E) */
function jobFor(tag, props) {
  const forms = streetForms(tag);
  const unitOf = p => (p.core || {}).unit || (p.units || [])[0] || '';
  const fits = (p, f) => sameStreet((p.core || {}).address || p.label, f.street) && (!f.unit || !unitOf(p) || unitsAgree(f.unit, unitOf(p)));
  const here = (props || []).filter(p => p.stage && p.side !== 'buy' && forms.some(f => fits(p, f)));
  const byUnit = here.filter(p => forms.some(f => f.unit && fits(p, f) && unitOf(p)));
  return onePlace(here) || onePlace(byUnit);
}

/* one deal, or several on one place: that place's lead deal */
function onePlace(deals) {
  if (deals.length === 1) return deals[0];
  const place = deals.length && deals[0].place_id;
  if (!place || !deals.every(p => p.place_id === place)) return null;
  return GP.lead(deals.map(p => ({ row: p, kind: p.kind, stage: p.stage, createdAt: p.created_at }))).row;
}

const words = s => ' ' + String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() + ' ';
function devFor(tag, devs) {
  const hits = (devs || []).filter(d => d.label && words(tag).indexOf(words(d.label)) !== -1);
  return hits.length === 1 ? hits[0] : null;
}

/* A completed post keeps the listing it is on while that listing exists; one on none goes only to a listing that was here
   before it was completed, so an old post never moves to a home's next listing (D166). An open post goes to the lead deal. */
async function applyPosts(o) {
  const { client, posts } = o;
  const now = (o.now || new Date()).toISOString();
  const props = await client.select('properties', {}, 'id,label,stage,units,core,side,kind,place_id,created_at', { keep: true });
  const devs = await client.select('dev_projects', {}, 'id,label');
  const cached = await client.select('asana_tasks', { kind: 'post' }, 'gid,project_gid,kind,section,name,fields,due_on,completed_at,property_id,dev_project_id', { keep: true });
  const had = new Map(cached.filter(c => c.property_id).map(c => [c.gid, props.find(p => p.id === c.property_id)]));
  // a listing project's task that is also in this project keeps its listing line, and its Deal Side with it: a buyer's or tenant's task can carry a client's name
  // (one of our own side's that left the listing projects, set aside by apply.js, is a post like any other)
  const deals = new Set((await client.select('asana_tasks', { kind: 'listing' }, 'gid,kind,section,fields', { keep: true }))
    .filter(c => c.kind === 'listing' && !(c.section === 'Gone from Asana' && MAP.isGvcListing(c))).map(c => c.gid));
  // nor is a buyer's or tenant's task a post when no listing line says so but the task does: a line an earlier read stored for it loses its name
  const clients = new Set(posts.filter(p => p.side && !MAP.isGvcListing({ fields: { 'Deal Side': p.side } })).map(p => p.gid));
  const unlinked = new Set();
  const rows = posts.filter(p => !deals.has(p.gid) && !clients.has(p.gid)).map(p => {
    let job = (p.completedAt && had.get(p.gid)) || null, dev = null;
    const open = p.completedAt && !job ? props.filter(x => !x.created_at || Date.parse(x.created_at) < Date.parse(p.completedAt)) : props;
    if (!job) for (const tag of p.tags) { job = jobFor(tag, open); if (job) break; }
    if (!job) for (const tag of p.tags) { dev = devFor(tag, devs); if (dev) break; }
    if (!job && !dev) p.tags.forEach(t => unlinked.add(t));
    return { gid: p.gid, project_gid: p.projectGid, kind: 'post', section: p.section, name: p.name,
      fields: { tags: p.tags, format: p.format, stage: p.stage, link: p.link },
      due_on: p.dueOn, completed_at: p.completedAt, last_seen: now, property_id: job ? job.id : null, dev_project_id: dev ? dev.id : null };
  });
  const seen = new Set(rows.map(r => r.gid));
  const hushed = cached.filter(c => clients.has(c.gid) && c.name !== 'Asana task ' + c.gid)
    .map(c => ({ gid: c.gid, project_gid: c.project_gid, kind: 'post', name: 'Asana task ' + c.gid, fields: {}, property_id: null, dev_project_id: null }));
  const gone = cached.filter(c => !seen.has(c.gid) && !clients.has(c.gid) && (c.property_id || c.dev_project_id))
    .map(c => ({ gid: c.gid, project_gid: c.project_gid, kind: 'post', property_id: null, dev_project_id: null }));
  const line = new Map(cached.map(c => [c.gid, c])), changed = rows.filter(r => !sameTask(line.get(r.gid), r));   // each post was written again every half hour
  // three writes: one upsert must send the same columns on every row
  for (const set of [changed, gone, hushed]) {
    for (let i = 0; i < set.length; i += 500) await client.upsert('asana_tasks', set.slice(i, i + 500), 'gid', { quiet: true });
  }
  return { linked: rows.filter(r => r.property_id || r.dev_project_id).length, unlinked: [...unlinked].sort(), rows };
}

module.exports = { readPosts, jobFor, devFor, applyPosts };
