/* ============================================================
   ZIP FILL — each listing's zip code into its Asana task, once, by hand and quietly (R10).

   A person runs this, one word at a time, after a backup. Nothing in the desktop app calls it, and nothing fills zips by itself afterwards.

     node helper/zip-fill.js plan                     reads only: what would be filled, to exports\zip-fill-plan-<date>-<time>.json and .md
     node helper/zip-fill.js prove                    the check on the test listing (its one task, never another), desktop app stopped
     node helper/zip-fill.js first <state> <group>    that group's first five, one at a time, each looked at for a minute
     node helper/zip-fill.js pass  <state> <group>    only checks: were they clean? Records it. Run once their result is in the handoff
     node helper/zip-fill.js rest  <state> <group>    the others, 20 at a time; refuses without that pass
     node helper/zip-fill.js undo  <log>              only on Matt's word, desktop app stopped: clears what that log filled, where it is still ours
         <state>  NYC, NJ or FL (NYC first)      <group>  open, closed, completed (in that order)
         --matt-saw <task>   with first, rest or undo: Matt has seen what differs on that task; nothing more is ever sent to it
         --inbox-answered    the first run that would ever send a zip refuses without it: Matt's answer about whose inbox to look at is in the handoff

   WHICH ZIP (planZips, pure): 1 Elliman's for this listing (its zip, else the five digits ending its link: one source); 2 a person's
   (core.facts.zip.bySource.Matt); 3 another listing of the same home (place_id) with a zip from 1 or 2; 4 New York only, other units of the
   building with zips from 1 or 2: two different units, or one with Elliman's. 3 and 4 count only when both listings have a town and it is the
   same; New York compares boroughs (BOROUGHS below). Every zip found must agree and fit the state, else a person looks. Never guessed from a town.
   A blank task that once held a zip, by our own records (onceHeld), goes to a person too: somebody may have cleared it.
   "New York" counts as Manhattan only while every Elliman zip on a "New York" listing is 100 to 102.

   THE FIELD is a dropdown in Asana (an enum, "📍 Zip Code"); text would do too, but the same in every listings project, and nothing else. A dropdown takes
   only the zips on its own list, read fresh before every run and again on the task: one that is not there, or is switched off, goes to a person
   ("Add it there first"), is never sent and is no failure. Nothing here ever adds to that list.

   first and rest plan again from a fresh read before they send: only what the plan and that read list alike goes.
   BEFORE EVERY WRITE, on the live task (liveWhy, inside asana-backfill.js's own write): still this listing's task, in its state's listings project,
   not "[Duplicate]", its name still reads as the listing's address, its completion fits its group, the zip's own source still saying it, the Zip a dropdown with that zip on its list (or text) and blank (undo: still ours).
   AFTER IT the whole task is compared (stageRecord `full`, fix-prove.js's `differences`): only the Zip and its own story may differ. Anything else stops the
   run. A new run compares every write not yet checked before it does anything; a difference is let go only when the task's stories show a teammate
   made that edit (a follower, comment, subtask, status or section goes to Matt all the same), or the app's own account did because the workspace asked
   for it (a finished row in asana_writes with the value the task holds). --matt-saw <task> lets go whatever else differs on that one task, a rule's edit
   or one that left no story too: the log keeps what it was, and nothing is ever sent to that task again, not even by undo.
   Asana takes back or rewrites its own story when one account changes a field twice soon. So where this script writes a zip a second time (the proof, and
   undo's clear), its own newest Zip story, known by its number, may be gone or rewritten, and nothing else (fix-prove.js, storyLines). Never on a fill.
   Which stories are new is told by the ids the record took before the write, never by a clock.
   UNDO closes everything planned before it: no group goes on, passed or not, before a new plan. It clears a zip only while the stories show that nobody but
   the app's own account touched it since; anything else is left and named for a person. A group whose zips never landed is closed the same way.
   CAPS: 100 writes a New York day, the proof included, and 100 undone; each counted in the app's home before it is sent, a damaged count stops.

   FILES, all in the main checkout's exports folder (on Matt's PC only):
     zip-fill-log-*.jsonl      one per run: before (the whole record), writing, written, checked, skipped, stopped, first-done, pass, unpass
     zip-fill-prove-*.jsonl, zip-fill-undo-*.jsonl   the same for the proof and for undo
     zip-fill-written.json     THE PERMANENT LIST: every task and zip ever sent, added before the write. A pair on it is never sent again, so a zip
                               a person cleared stays cleared. Missing or damaged once a log shows a write: everything stops. Never delete it

   No comment is ever sent. This file holds no Asana address and no write of its own: asana-backfill.js writes, asana-write.js reads.
   Tests: node scripts/test-zip-fill.js (a made-up Asana and database).
   ============================================================ */
'use strict';

const fs = require('fs'), path = require('path');
const AB = require('./asana-backfill.js');
const AW = require('./asana-write.js');
const NT = require('./notices.js');
const FP = require('./fix-prove.js');
const FX = require('../assets/js/asana-fix.js');
const L = require('./asana/link.js');
const { findField, spaced } = require('./asana/allow.js');
const GP = require('../assets/js/places.js');
const A = require('../assets/js/address-aliases.js');
const F = require('../assets/js/job-facts.js');
const MAP = require('../assets/js/asana-map.js');
const MOVES = require('../assets/js/stage-moves.js');
const R = require('./roster.js');
const { zip5, deZip } = require('../assets/js/match-check.js');

const ZIP = '📍 Zip';
const STATES = ['NYC', 'NJ', 'FL'], GROUPS = ['open', 'closed', 'completed'];
const OPEN = ['Prep', 'Live', 'Accepted offer', 'In contract'], CLOSED = ['Sold', 'Rented', 'Off market'];
const FITS = { NYC: /^(10[0-4]|11[0-6])/, NJ: /^0[78]/, FL: /^3[234]/ };
const PROOF_ZIPS = ['10002', '10003'];   // both on Asana's list; the proof writes the first one the test task does not hold
const KINDS = ['text', 'enum'], kindOf = f => (f && (f.resource_subtype || f.type)) || null;
/* the zips a dropdown can take now: its choices that are switched on. null for a text field, which takes any */
const choicesOf = f => (kindOf(f) === 'enum' ? new Set((f.enum_options || []).filter(o => o && o.enabled !== false).map(o => String(o.name).trim())) : null);
const notListed = zip => 'Asana\'s Zip list has no ' + zip + '. Add it there first, then run plan again';
const FIRST = 5, BLANKS = 2, BATCH = 20, DAILY = 100, GAP = 5, WAIT = 60, LOOKS = FP.LOOKS;
const DAY_MS = 864e5, INBOX = '--inbox-answered';
const USAGE = 'node helper/zip-fill.js plan | prove | first <state> <group> | pass <state> <group> | rest <state> <group> | undo <log>\n'
  + '  <state> NYC, NJ or FL; <group> open, closed or completed; first, rest and undo also take --matt-saw <task>; the very first run wants ' + INBOX;

/* New York towns by borough. A name not here is no town at all: `plan` prints every one it meets, so the list is checked against the real ones */
const BOROUGHS = { manhattan: ['new york', 'manhattan'], brooklyn: ['brooklyn', 'williamsburg', 'greenpoint', 'bushwick'],
  queens: ['queens', 'long island city', 'astoria', 'sunnyside', 'woodside', 'jackson heights', 'forest hills', 'rego park', 'kew gardens', 'flushing', 'ridgewood', 'bayside', 'jamaica'],
  bronx: ['bronx', 'the bronx', 'riverdale'], 'staten island': ['staten island'] };

/* why this run ends: a plain sentence for the person running it */
class Stop extends Error {}

/* ---------------- the rules (pure) ---------------- */

const text = v => (v === null || v === undefined || String(v).trim() === '' ? null : String(v).trim());
const low = v => spaced(v).toLowerCase();
const COLS = 'id,version,asana_gid,dev_project_id,market,side,stage,place_id,label,address:core->address,unit:core->unit,city:core->city,borough:core->borough,zip:core->zip,f_zip:core->facts->zip,'
  + 'de_zip:de->zip,de_url:de->listingUrl,a_gid:asana->gid,a_name:asana->name,a_gone:asana->gone,a_project:asana->projectGid,a_completed:asana->completed,a_section:asana->section,a_fields:asana->fields';
/* a row read with COLS, back in the shape the rest of this file reads; a whole row passes through */
function slim(r) {
  if (!r || r.core !== undefined) return r;
  return { id: r.id, version: r.version, asana_gid: r.asana_gid, dev_project_id: r.dev_project_id, market: r.market, side: r.side, stage: r.stage, place_id: r.place_id, label: r.label,
    core: { address: r.address, unit: r.unit, city: r.city, borough: r.borough, zip: r.zip, facts: r.f_zip ? { zip: r.f_zip } : {} }, de: r.de_zip || r.de_url ? { zip: r.de_zip, listingUrl: r.de_url } : null,
    asana: r.a_gid ? { gid: r.a_gid, name: r.a_name, gone: r.a_gone, projectGid: r.a_project, completed: !!r.a_completed, section: r.a_section, fields: r.a_fields || {} } : null };
}

/* sources 1 and 2: never core.listingUrl (anyone may have typed it), never the shown core.zip */
function ownZips(row) {
  const by = (((row.core || {}).facts || {}).zip || {}).bySource || {};
  return { elliman: deZip(row.de), typed: zip5(by.Matt) };
}
/* a New York listing's borough: { borough, newYork } or null. newYork: it rests on "New York" meaning Manhattan */
function boroughOf(core) {
  const c = core || {}, name = low(c.borough) || low(c.city);
  const b = Object.keys(BOROUGHS).find(k => BOROUGHS[k].indexOf(name) !== -1);
  return b ? { borough: b, newYork: name === 'new york' } : null;
}
/* do both listings have a town, and the same one? → null (no) or { newYork } */
function sameTown(a, b) {
  if (a.market !== b.market) return null;
  if (a.market !== 'NYC') return text((a.core || {}).city) && text((b.core || {}).city) && GP.sameTown(a.core.city, b.core.city) ? { newYork: false } : null;
  const x = boroughOf(a.core), y = boroughOf(b.core);
  return x && y && x.borough === y.borough ? { newYork: x.newYork || y.newYork } : null;
}
/* does the task's name read as this listing's address? As the sync itself matches them (link.js), one spelling of a street with two */
function reads(name, core) {
  const c = core || {};
  return L.sameAddress(name, c) || L.sameAddress(L.oneSpelling(name), Object.assign({}, c, { address: L.oneSpelling(c.address) }));
}

/* tasks our own records show once held a zip, so a blank one may have been cleared by a person: a Set of task ids. Three records, since no one of them
   sees it all: a zip the workspace wrote there (asana_writes), one the sync brought in from Asana (changes, which gets no line when the listing already
   showed that zip), and the listing's own note of what Asana last said (bySource.Asana, which a blank in Asana never clears).
   What a listing took over from the earlier deal at its place is not this task's: apply.js says so in the line's note. */
const TAKEN_OVER = 'From the earlier deal at this place';
function onceHeld(props, writes, changes) {
  const out = new Set(), took = new Set(), log = (changes || []).filter(c => c.field === 'zip' && c.source === 'Asana' && text(c.new_value) !== null);
  (writes || []).forEach(w => {
    const v = w.value, mine = w.field === 'zip' ? [v] : w.field === FX.FIELD && v && v.zip ? [v.zip.from, v.zip.to] : [];
    if ((w.status === 'done' && mine.some(z => text(z) !== null)) || (w.seen && text(w.field === 'zip' ? w.seen.v : w.seen.zip) !== null)) out.add(String(w.task_gid));
  });
  const brought = new Set(log.filter(c => c.note !== TAKEN_OVER).map(c => c.property_id));
  log.filter(c => c.note === TAKEN_OVER).forEach(c => took.add(c.property_id));
  props.forEach(p => {
    const by = (((p.core || {}).facts || {}).zip || {}).bySource || {};
    if (p.asana_gid && (brought.has(p.id) || (text(by.Asana) !== null && !took.has(p.id)))) out.add(String(p.asana_gid));
  });
  return out;
}

/* why a listing's task is no part of this at all, or null */
function leftOut(row, listings) {
  const a = row.asana;
  if (!row.asana_gid) return 'no Asana task';
  if (String(row.asana_gid) === FP.TASK) return 'the test listing';
  if (row.side === 'buy') return 'our own purchase';
  if (!row.stage || row.stage === 'Pitch' || row.stage === 'Archived') return row.stage === 'Archived' ? 'archived' : 'not a listing yet';
  if (OPEN.indexOf(row.stage) === -1 && CLOSED.indexOf(row.stage) === -1) return 'a stage this does not know';
  if (STATES.indexOf(row.market) === -1 || !(listings || {})[row.market]) return 'no state';
  if (!a || String(a.gid || '') !== String(row.asana_gid)) return 'linked to another task since Asana was last read';
  if (a.gone) return 'gone from Asana';
  if (L.isDuplicate(a.name)) return 'marked [Duplicate]';
  if (a.projectGid && String(a.projectGid) !== String(listings[row.market])) return 'not in its state\'s listings project';
  return null;
}
const groupOf = row => (row.asana && row.asana.completed ? 'completed' : OPEN.indexOf(row.stage) !== -1 ? 'open' : 'closed');
const pairOf = (gid, zip) => gid + '|' + zip;

/* everything known about one listing's zip → { zip, source, from } (from: the other listings that stand behind a zip of source 3 or 4) | { why, kind } (a person looks) | null (no source) */
function evidence(row, ctx) {
  const mine = ownZips(row), got = [], seen = [], units = new Map();
  const see = (zip, from) => { if (zip) seen.push({ zip, from }); };
  if (mine.elliman) got.push({ n: 1, zip: mine.elliman });
  if (mine.typed) got.push({ n: 2, zip: mine.typed });
  see(mine.elliman, 'Elliman'); see(mine.typed, 'typed');
  const building = row.market === 'NYC' && row.place_id ? ctx.buildingOf.get(row.place_id) : null, unit = A.unitKey((row.core || {}).unit);
  ctx.sources.forEach(o => {
    if (o.id === row.id || !row.place_id || !o.place_id) return;
    const same = o.place_id === row.place_id, near = !same && building && ctx.buildingOf.get(o.place_id) === building;
    if (!same && !near) return;
    const z = ownZips(o), town = (z.elliman || z.typed) && sameTown(row, o);
    if (!town) return;
    see(z.elliman, (o.label || o.id) + ', Elliman'); see(z.typed, (o.label || o.id) + ', typed');
    if (same) { got.push({ n: 3, zip: z.elliman || z.typed, newYork: town.newYork, from: [o.id] }); return; }
    const key = A.unitKey((o.core || {}).unit);
    if (!key || key === unit) return;   // no unit, or this very unit under another place: not another unit
    const u = units.get(key) || { elliman: false, newYork: false, id: o.id };
    if (z.elliman) u.id = o.id;
    u.zip = z.elliman || z.typed; u.elliman = u.elliman || !!z.elliman; u.newYork = u.newYork || town.newYork;
    units.set(key, u);
  });
  const zips = Array.from(new Set(seen.map(s => s.zip)));
  if (zips.length > 1) return { kind: 'disagree', why: 'The sources disagree: ' + seen.map(s => s.zip + ' (' + s.from + ')').join(', ') };
  const us = Array.from(units.values());
  if (us.length >= 2 || us.some(u => u.elliman)) got.push({ n: 4, zip: us[0].zip, newYork: us.some(u => u.newYork), from: us.some(u => u.elliman) ? [us.find(u => u.elliman).id] : us.slice(0, 2).map(u => u.id) });
  if (!got.length) return null;
  const zip = zips[0], best = got.reduce((a, b) => (b.n < a.n ? b : a));
  if (!FITS[row.market].test(zip)) return { kind: 'state', why: zip + ' is not a zip in ' + row.market };
  if (!ctx.newYorkOk && got.every(g => g.newYork)) return { kind: 'newyork', why: zip + ' rests on "New York" meaning Manhattan, and an Elliman zip in this run says it does not always' };
  return { zip, source: best.n, from: best.from };
}

/* the plan. o: { props, places, listings, sent: Set of pairs ever sent, seen: Set of tasks Matt has seen something on, choices: { state: Set of the zips its dropdown takes, or null }, writes, changes: rows of asana_writes and changes about a zip } */
function planZips(o) {
  const props = (o.props || []).map(slim), sent = o.sent || new Set();
  const out = { fill: [], filled: [], differing: [], person: [], noSource: [], noField: [], left: {}, cities: {}, newYorkBad: [] };
  const held = onceHeld(props, o.writes, o.changes);
  props.filter(p => p.market === 'NYC').forEach(p => {
    const c = text((p.core || {}).city); if (!c) return;
    const b = boroughOf({ city: c }), z = deZip(p.de);
    out.cities[c] = { listings: ((out.cities[c] || {}).listings || 0) + 1, borough: b ? b.borough : null };
    if (low(c) === 'new york' && z && !/^10[0-2]/.test(z)) out.newYorkBad.push({ label: p.label, zip: z });
  });
  const ctx = { newYorkOk: !out.newYorkBad.length, buildingOf: new Map((o.places || []).filter(p => p.building_id).map(p => [p.id, p.building_id])),
    sources: props.filter(p => p.side !== 'buy' && p.stage !== 'Archived' && String(p.asana_gid || '') !== FP.TASK && !(p.asana && (p.asana.gone || L.isDuplicate(p.asana.name)))) };
  props.forEach(p => {
    const no = leftOut(p, o.listings);
    if (no) { out.left[no] = (out.left[no] || 0) + 1; return; }
    const e = { id: p.id, gid: String(p.asana_gid), label: p.label || p.asana.name, state: p.market, group: groupOf(p) };
    const f = p.asana.fields || {}, has = Object.keys(f).find(k => findField([{ name: k }], ZIP));
    if (has === undefined) { out.noField.push(e); return; }
    const now = text(f[has]), ev = evidence(p, ctx);
    if (now !== null) {
      if (ev && ev.zip && zip5(now) !== ev.zip) out.differing.push(Object.assign(e, { asana: now, zip: ev.zip, source: ev.source }));
      else if (o.seen && o.seen.has(e.gid)) out.person.push(Object.assign(e, { kind: 'seen', why: 'Matt has seen something else on this task, so nothing more is sent to it, not even by undo. It holds ' + now }));
      else out.filled.push(e);
      return;
    }
    if (!ev) { out.noSource.push(e); return; }
    if (ev.why) { out.person.push(Object.assign(e, { kind: ev.kind, why: ev.why })); return; }
    if (o.seen && o.seen.has(e.gid)) { out.person.push(Object.assign(e, { kind: 'seen', why: 'Matt has seen something else on this task, so nothing more is sent to it. ' + ev.zip + ' is what it would get' })); return; }
    if (sent.has(pairOf(e.gid, ev.zip))) { out.person.push(Object.assign(e, { kind: 'sent', why: ev.zip + ' was sent before and is not sent again. Blank in the workspace\'s last read of Asana: a person cleared it, or that read is older than the fill' })); return; }
    if (held.has(e.gid)) { out.person.push(Object.assign(e, { kind: 'held', why: 'Our records show a zip on this task before, and it is blank now: a person may have cleared it. ' + ev.zip + ' is what it would get' })); return; }
    if (!reads(p.asana.name, p.core)) { out.person.push(Object.assign(e, { kind: 'address', why: 'The task\'s name does not read as the listing\'s address' })); return; }
    if (o.choices && o.choices[e.state] && !o.choices[e.state].has(ev.zip)) { out.person.push(Object.assign(e, { kind: 'choice', why: notListed(ev.zip) })); return; }
    out.fill.push(Object.assign(e, { zip: ev.zip, source: ev.source, from: ev.from }));
  });
  out.brought = out.fill.filter(e => e.source > 2).length;   // no zip of its own: the sync will bring one in as a changed fact
  return out;
}
const COUNTS = [['fill', 'to fill'], ['filled', 'filled'], ['differing', 'differing'], ['disagree', 'disagreeing'], ['person', 'other for a person'], ['noSource', 'no source'], ['noField', 'no Zip field']];
function countsOf(plan) {
  const list = { disagree: plan.person.filter(e => e.kind === 'disagree'), person: plan.person.filter(e => e.kind !== 'disagree') };
  const out = [];
  STATES.forEach(state => GROUPS.forEach(group => {
    const row = { state, group };
    COUNTS.forEach(c => { row[c[0]] = (list[c[0]] || plan[c[0]]).filter(e => e.state === state && e.group === group).length; });
    out.push(row);
  }));
  return out;
}

/* ---------------- the files ---------------- */

const LOG = /^zip-fill-(log|undo)-.*\.jsonl$/, PROOF = /^zip-fill-prove-.*\.jsonl$/;
const stampOf = at => at.toISOString().slice(0, 19).replace('T', '-').replace(/:/g, '');
function readLogs(dir, re) {
  const all = [];
  (fs.existsSync(dir) ? fs.readdirSync(dir) : []).filter(f => re.test(f)).sort().forEach(file => {
    fs.readFileSync(path.join(dir, file), 'utf8').split('\n').forEach((line, i) => {
      if (!line.trim()) return;
      let x = null; try { x = JSON.parse(line); } catch (e) { /* said below */ }
      if (!x || !x.event || !x.at) throw new Stop('Line ' + (i + 1) + ' of ' + file + ' cannot be read, so what was sent is not known for sure. Nothing was done.');
      all.push(Object.assign({ file }, x));
    });
  });
  return all.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
}
/* every write: { gid, base, name, want, state, group, cmd, file, at, checked, landed, forgot } (want null: undo's clear) */
function writesOf(events) {
  const open = new Map(), by = new Map(), all = [];   // by: the newest of each task, which is the one a check is about
  events.forEach(x => {
    if (x.event === 'before') open.set(x.gid, x);
    else if (x.event === 'writing') { const b = open.get(x.gid) || {}; const w = { gid: x.gid, id: b.id, label: b.label, state: b.state, group: b.group, cmd: b.cmd, file: x.file, base: b.record, at: b.at, name: x.name, want: x.want, ours: x.ours, own: x.own }; by.set(x.gid, w); all.push(w); }
    else if (by.has(x.gid) && x.event === 'checked') Object.assign(by.get(x.gid), { checked: true, landed: x.landed === true });
    else if (by.has(x.gid) && x.event === 'forgot') by.get(x.gid).forgot = true;
  });
  return all;
}
const newestWrites = events => Array.from(new Map(writesOf(events).map(w => [w.gid, w])).values());
const writtenFile = dir => path.join(dir, 'zip-fill-written.json');
function readWritten(dir, events) {
  const file = writtenFile(dir), pairs = events.filter(x => x.event === 'writing' && x.want).map(x => pairOf(x.gid, x.want));
  let list = null;
  try { list = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { if (!e || e.code !== 'ENOENT') throw new Stop('zip-fill-written.json cannot be read. Nothing was done.'); }
  if (!list) { if (pairs.length) throw new Stop('zip-fill-written.json is missing, and the logs show zips were sent. Put it back from a copy; nothing was done.'); return {}; }
  if (typeof list !== 'object' || Array.isArray(list)) throw new Stop('zip-fill-written.json is damaged. Nothing was done.');
  if (pairs.some(p => !list[p])) throw new Stop('zip-fill-written.json lacks a zip the logs show was sent. Nothing was done.');
  return list;
}
function addWritten(dir, list, pair, at) {
  list[pair] = at;
  const tmp = writtenFile(dir) + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(list, null, 1)); fs.renameSync(tmp, writtenFile(dir));
}
function newestPlan(dir, now) {
  const file = (fs.existsSync(dir) ? fs.readdirSync(dir) : []).filter(f => /^zip-fill-plan-.*\.json$/.test(f)).sort().pop();
  if (!file) throw new Stop('There is no plan yet: run plan first.');
  let p; try { p = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')); } catch (e) { throw new Stop(file + ' cannot be read: run plan again.'); }
  const age = now.getTime() - Date.parse(p.madeAt);
  if (!(age >= 0 && age <= DAY_MS)) throw new Stop('The plan is over a day old: run plan again.');
  return p;
}
/* one run at a time: two would share a count and a list */
function lock(dir) {
  const file = path.join(dir, 'zip-fill.lock');
  fs.mkdirSync(dir, { recursive: true });
  try { fs.writeFileSync(file, String(process.pid), { flag: 'wx' }); }
  catch (e) {
    const pid = Number(fs.readFileSync(file, 'utf8')); let alive = true;
    try { if (pid > 0) process.kill(pid, 0); else alive = false; } catch (x) { alive = x.code === 'EPERM'; }
    if (alive) throw new Stop('Another zip run is going. Wait for it to end.');
    fs.writeFileSync(file, String(process.pid));
  }
  return () => { try { fs.unlinkSync(file); } catch (e) { /* gone already */ } };
}

/* ---------------- what differs, and who did it ---------------- */

/* fix-prove.js's lines: which go to Matt, and the story that would explain each */
const CAUSES = [
  { re: /^The name changed/, story: /^name_changed$/ },
  { re: /^The task is now/, story: /^marked_(in)?complete$/ },
  { re: /^The due date changed/, story: /^due_date_changed$/ },
  { re: /^The assignee changed/, story: /^(un)?assigned$/ },
  { re: /^A (new )?project or section\b/, story: /^(section_changed|added_to_project|removed_from_project)$/, matt: true },
  { re: /^A (new )?follower\b/, story: /follower|collaborator/, matt: true },
  { re: /^A (new )?subtask\b/, story: /subtask/, matt: true },
  { re: /^The zip now holds/, field: ZIP },
  { re: /^The field (.+?) changed from /, field: true },
  { re: /^(\d+) new stories of the kind custom_field_changed/, field: 'any' },
  { re: /^(\d+) new of the story kind (\S+)$/, kind: true }
];
const causeOf = line => CAUSES.find(c => c.re.test(line)) || null;
function forMatt(line) {
  const c = causeOf(line), m = c && c.re.exec(line);
  if (!c) return true;   // something nobody foresaw
  if (c.field === true) return !!findField([{ name: m[1] }], 'Listing Status');
  if (c.kind) return /comment|follower|collaborator|subtask|section|project/.test(m[2]);
  return !!c.matt;
}
const isField = s => /custom_field_changed$/.test(s.resource_subtype || ''), named = (s, n) => !!(s.custom_field && findField([s.custom_field], n)), isZip = s => isField(s) && named(s, ZIP);
const byUser = s => !!(s.created_by && s.created_by.gid && s.created_by.resource_type === 'user'), byApp = (s, me) => byUser(s) && String(s.created_by.gid) === String(me);
/* what a row of asana_writes put in the field `name`: { k, v }, or null (another field, a section move, or a date that only had to stay) */
function putBy(row, name) {
  if (row.field === 'stage') return null;
  if (row.field !== FX.FIELD) return row.asana_field && findField([{ name }], row.asana_field) ? { k: row.field, v: row.value } : null;
  const set = row.value || {}, k = Object.keys(set).find(x => FX.asanaField(x) && findField([{ name }], FX.asanaField(x)));
  return k && set[k] && !FX.same(set[k].from, set[k].to) ? { k, v: set[k].to } : null;
}
/* does Asana hold what that row put there? As the writer writes each: agents as their initials, a day, a number, five digits */
function holdsIt(put, now) {
  if (put.k === 'agentIds') return MAP.samePointPerson(now, put.v, R.rosterInitials(), R.roster());
  if (text(now) === null || text(put.v) === null) return text(now) === text(put.v);
  if (put.k === 'zip') return !!zip5(now) && zip5(now) === zip5(put.v);
  if (typeof now === 'number') return parseFloat(String(put.v).replace(/[$,\s]/g, '')) === now;
  if (FX.has(put.k) && FX.TABLE[put.k].date) return String(now).slice(0, 10) === String(put.v).slice(0, 10);
  return spaced(now) === spaced(put.v);
}
/* who made this difference, by the task's own stories since the record was taken. Every story of its kind has to have an answer:
     'mate'  a teammate made it
     'own'   the app's own account did, once, because the workspace asked for it: a finished row of asana_writes for this task (`rows`) put there what
             the task holds now (`now`, its record), or moved it to the section it is in
   → 'mate' if any is, else 'own'; or null: not explained, so only --matt-saw lets it go */
function explained(line, stories, me, rows, now) {
  const c = causeOf(line), m = c && c.re.exec(line);
  if (!c) return null;
  const app = s => byApp(s, me);
  // the script's own write is the first zip story of the app's; when it is the only zip story there is, it is somebody else's edit of a zip that never landed
  const ours = stories.find(s => isZip(s) && app(s)), others = stories.filter(s => s !== ours);
  const pick = list => list.filter(s => (c.field === 'any' ? isField(s) : c.field === ZIP ? isZip(s) : c.field ? isField(s) && named(s, m[1]) : c.kind ? s.resource_subtype === m[2] : c.story.test(s.resource_subtype || '')));
  let hit = pick(others);
  if (c.field === ZIP && !hit.length) hit = pick(stories);
  const need = c.kind ? Number(m[1]) : c.field === 'any' ? Number(m[1]) - 1 : 1;
  if (hit.length < Math.max(1, need)) return null;
  const once = f => others.filter(s => app(s) && f(s)).length < 2;
  const asked = s => {
    if (s.resource_subtype === 'section_changed') return once(x => x.resource_subtype === 'section_changed') && rows.some(q => { const to = q.field === 'stage' && MOVES.of(q.value); return !!to && MAP.norm(to.section) === MAP.norm(now.section); });
    if (!isField(s) || !s.custom_field) return false;
    const name = s.custom_field.name, key = findField(Object.keys(now.fields).map(n => ({ name: n })), name);
    return !!key && once(x => isField(x) && named(x, name)) && rows.some(q => { const put = putBy(q, key.name); return !!put && holdsIt(put, now.fields[key.name]); });
  };
  const who = hit.map(s => (!byUser(s) ? null : !app(s) ? 'mate' : asked(s) ? 'own' : null));
  return who.indexOf(null) !== -1 ? null : who.indexOf('mate') !== -1 ? 'mate' : 'own';
}

/* the tasks where Matt has seen something else (--matt-saw): nothing more is ever sent to them, not even by undo */
const seenIn = events => new Set(events.filter(x => x.event === 'checked' && x.mattSaw).map(x => String(x.gid)));
const NOT_SURE = 'not surely ours', notSure = zip => 'it holds ' + zip + ', but its stories do not show that this script put it there. Left as it is';

/* ---------------- one run ---------------- */

/* d: { call, db, dir, home, listings, helperUp, say, sleep, now, onLog? }   onLog is a test's way to stop the run at any line of the log */
function runOf(d, kind, cmd) {
  const say = d.say || console.log, sleep = d.sleep || (ms => new Promise(r => setTimeout(r, ms))), clock = d.now || (() => new Date());
  const file = path.join(d.dir, 'zip-fill-' + kind + '-' + stampOf(clock()) + '-' + cmd.join('-') + '.jsonl');
  const log = x => { const line = Object.assign({ at: clock().toISOString() }, x); fs.appendFileSync(file, JSON.stringify(line) + '\n'); if (d.onLog) d.onLog(line); };
  const known = kind === 'prove' ? [] : readLogs(d.dir, LOG), written = kind === 'prove' ? {} : readWritten(d.dir, known);
  const countFile = path.join(d.home, kind === 'undo' ? 'zip-fill-undo-count.json' : 'zip-fill-count.json');
  const r = { say, sleep, clock, log, file, known, written, sent: 0 };

  const record = async (gid, project) => {
    // the ids of the stories it already has (`had`), out of the same answer: what is new later is told by them, never by a clock (Asana's is not this PC's)
    let had = [];
    const call = async (m, p) => { const a = await d.call(m, p); if (/\/stories\?/.test(p)) had = (a || []).map(s => String(s.gid)); return a; };
    const ask = async () => { const x = await AW.stageRecord(call, gid, project, { who: true, full: true, list: kind !== 'log' }); return Object.assign(x, { had }); };
    try { return await ask(); } catch (e) { if (e.status === 404) throw e; return ask(); }
  };
  const away = e => new Stop('Asana could not be read (' + AW.fullReason(e) + '). Run it again later: what is not checked yet is checked first.');

  let me = null;
  /* the task's stories that were not there when `had` was read, and the workspace's own finished writes to it since `at` (both ends of that on this PC's clock) */
  async function newSince(gid, had, at) {
    let stories, rows;
    try {
      if (!me) me = (await d.call('GET', '/users/me?opt_fields=name')).gid;
      stories = (await d.call('GET', '/tasks/' + encodeURIComponent(gid) + '/stories?opt_fields=type,resource_subtype,created_by.gid,created_by.resource_type,custom_field.name')) || [];
    } catch (e) { throw away(e); }
    try { rows = (await d.db.select('asana_writes', { task_gid: gid }, 'field,asana_field,value,status,done_at')) || []; } catch (e) { throw new Stop('The database could not be read (' + e.message + '). Nothing was sent.'); }
    return { stories: Array.isArray(had) ? stories.filter(s => s && had.indexOf(String(s.gid)) === -1) : [], rows: rows.filter(q => q.status === 'done' && Date.parse(q.done_at) >= Date.parse(at)) };
  }
  /* undo: is the zip in Asana surely ours? Only the app's own account may have touched it since our write, and the workspace itself must not have asked for one.
     No story of it left (Asana took it back) is no proof of anything: not ours. → the number of its story, or null */
  async function surelyOurs(e) {
    const s = await newSince(e.gid, e.had, e.at), zips = s.stories.filter(isZip);
    return !!me && zips.length > 0 && zips.every(x => byApp(x, me)) && !s.rows.some(q => { const put = putBy(q, ZIP); return !!put && text(put.v) !== null; }) ? String(zips[zips.length - 1].gid) : null;
  }

  function count() {
    const at = clock(), c = AW.readCount(countFile, at);
    if (c.bad) throw new Stop('Today\'s count of changes cannot be read, so nothing more is sent (' + path.basename(countFile) + ').');
    if (c.n >= DAILY) throw new Stop('Today\'s ' + DAILY + ' changes are used up. Run plan again tomorrow, then go on.');
    AW.writeCount(countFile, { day: c.day, n: c.n + 1 });
  }

  /* the live task, right before a write: why not, or null. e: { gid, id, state, zip, group }; how: 'fill' | 'undo' | 'prove' */
  async function liveWhy(task, field, e, how) {
    if (KINDS.indexOf(kindOf(field)) === -1) throw new Stop('Asana\'s ' + field.name + ' on "' + task.name + '" is ' + kindOf(field) + ', neither a dropdown nor text, so it cannot be filled (a number loses New Jersey\'s first zero). Nothing was sent.');
    let row;
    try { row = slim((await d.db.select('properties', { id: e.id }, COLS, { limit: 1 }))[0]); }
    catch (x) { throw new Stop('The database could not be read (' + x.message + '). Nothing was sent.'); }
    if (!row || String(row.asana_gid || '') !== e.gid) return 'The listing is linked to another task now';
    if (!(task.memberships || []).some(m => m && m.project && String(m.project.gid) === String(d.listings[e.state]))) return 'The task is not in its state\'s listings project';
    if (L.isDuplicate(task.name)) return 'The task is marked [Duplicate]';
    if (!reads(task.name, row.core)) return 'The task\'s name does not read as the listing\'s address';
    if (how !== 'fill') return null;
    const no = leftOut(row, d.listings), own = ownZips(row);
    if (no) return 'The listing is ' + no;
    if (row.market !== e.state) return 'The listing is in another state now';
    if (!!task.completed !== (e.group === 'completed')) return task.completed ? 'The task was completed since the plan' : 'The task is open again since the plan';
    // its own source has to say it still, blank is no longer enough; so does every listing the zip was taken from
    if ([own.elliman, own.typed].some(z => z && z !== e.zip) || (e.source === 1 && !own.elliman) || (e.source === 2 && !own.typed)) return 'The listing\'s own zip has changed since the plan';
    for (const id of e.from || []) {
      let o; try { o = slim((await d.db.select('properties', { id }, COLS, { limit: 1 }))[0]); } catch (x) { throw new Stop('The database could not be read (' + x.message + '). Nothing was sent.'); }
      const z = o ? ownZips(o) : {}, says = [z.elliman, z.typed].filter(Boolean);
      if (!says.length || says.some(q => q !== e.zip)) return 'The listing its zip came from says something else now';
    }
    return null;
  }

  /* one write: `want` a zip to fill, or null to clear `ours`. → null when nothing was sent (skipped, and logged), else the write to look at */
  async function send(e, want, how, ours) {
    const project = d.listings[e.state];
    let base, sent = false, res = null, err = null, name = null, missing = false, own;
    const skip = why => { log({ event: 'skipped', gid: e.gid, why }); say('  Skipped ' + e.label + ': ' + why + '.'); return null; };
    const person = why => { log({ event: 'skipped', gid: e.gid, why, person: true }); say('  For a person: "' + e.label + '" (task ' + e.gid + '): ' + why + '.'); return null; };
    if (seenIn(known).has(e.gid)) return person('Matt has seen something else on this task, so nothing more is sent to it');
    try { base = await record(e.gid, project); } catch (x) { if (x.status === 404) return skip('the task is gone'); throw away(x); }
    log({ event: 'before', cmd: cmd[0], gid: e.gid, id: e.id, label: e.label, state: e.state, group: e.group, zip: e.zip, source: e.source, record: base });
    const check = async (task, field) => {
      const why = await liveWhy(task, field, e, how);
      if (why) return why;
      if (how !== 'fill') {   // a box this script wrote before: which story is its own
        const story = how === 'undo' ? await surelyOurs(e) : e.story;
        if (how === 'undo' && !story) return NOT_SURE;
        if (!me) { try { me = await AW.accountOf(d.call); } catch (x) { throw away(x); } }
        own = { me: String(me), story: story || null };
      }
      // before it is counted or put on the permanent list: once somebody adds the choice, this zip can still go
      const list = choicesOf(field);
      if (want !== null && list && !list.has(want)) { missing = true; return notListed(want); }
      name = field.name;
      const pair = pairOf(e.gid, want);
      if (how === 'fill' && written[pair]) return 'This zip was sent before';
      // asked here, before it is counted, listed or logged as sent: a refusal leaves no trace, and the zip can still go another day
      try { await r.tells({ path: '/tasks/' + e.gid, body: {} }, p => d.call('GET', p)); } catch (x) { throw new Stop('"' + e.label + '" was not sent: ' + (x.said || x.message) + '. Nothing more is sent.'); }
      count();
      if (how === 'fill') addWritten(d.dir, written, pair, clock().toISOString());   // before the log and the write: at worst a zip is never sent
      log({ event: 'writing', gid: e.gid, name, old: want === null ? ours : null, want, ours, own });
      sent = true;
      return null;
    };
    const op = { op: 'asana-field', gid: e.gid, field: ZIP, value: want };
    const call = NT.telling(d.call, async () => {});   // check, above, has asked already
    try { res = want === null ? await AB.undoAsana(op, { value: null }, { call, after: { value: ours }, check }) : await AB.applyAsana(op, { call, check }); }
    catch (x) {
      if (sent) err = x;
      else if (x.message === AB.CHANGED) return skip('the zip in Asana is not ours any more');
      else if (x.status === 404) return skip('the task is gone');
      else if (x.status !== undefined || /^Asana (couldn|is busy|was slow)/.test(x.message)) throw away(x);
      else throw x;
    }
    if (!sent) return res.why === NOT_SURE ? person(notSure(ours)) : missing ? person(res.why) : skip(res.why);
    r.sent++;
    log({ event: 'written', gid: e.gid, want, unclear: err ? AW.fullReason(err) : undefined });
    return { gid: e.gid, id: e.id, label: e.label, state: e.state, base, name, want, ours, own, err };
  }

  /* the task now against its record → { found, landed, blank } */
  function compare(w, now) {
    const holds = text(now.fields[w.name]), own = w.own && { me: w.own.me, mine: { [w.name]: w.own.story } }, found = FP.differences(w.base, now, [w.name], own), landed = holds === w.want;
    const untouched = w.want === null ? !!holds && zip5(holds) === zip5(w.ours) : holds === null;
    if (!landed && !untouched) found.push('The zip now holds ' + (holds || 'nothing') + ', not ' + (w.want || 'blank'));
    return { found, landed, now };
  }
  async function look(w) {
    let now;
    try { now = await record(w.gid, d.listings[w.state]); } catch (e) { throw away(e); }
    return compare(w, now);
  }
  function stopOn(w, found) {
    const matt = found.some(forMatt);
    log({ event: 'stopped', gid: w.gid, found, matt });
    return new Stop('STOPPED on "' + w.label + '" (task ' + w.gid + '): ' + found.join('; ') + '.\n' + (matt ? 'This goes to Matt. ' : '')
      + 'Nothing more is sent. A new run goes on only if the task\'s stories show a teammate made that edit' + (matt ? ' and Matt has seen it' : '') + ', or the workspace asked for it. Once Matt has seen it, add --matt-saw ' + w.gid + ': whatever differs there is let go, and nothing more is sent to that task.');
  }
  /* what a finished look means: the log's "checked" → 'landed' or 'blank' */
  function settle(w, l, note, mattSaw) {
    log({ event: 'checked', gid: w.gid, landed: l.landed, person: l.landed ? undefined : true, note, mattSaw: mattSaw || undefined });
    if (l.landed) return 'landed';
    say('  For a person: "' + w.label + '" (task ' + w.gid + ')' + (w.want ? ' is still blank after ' + w.want + ' was sent.' : ' still holds its zip after it was cleared.'));
    return 'blank';
  }
  const refused = w => new Stop('Asana did not take the change on "' + w.label + '" (' + AW.fullReason(w.err) + '). It is on the list for a person. Nothing more is sent.');

  const keptNone = n => new Stop('Asana kept nothing on ' + n + ' tasks in this run. They are on the list for a person, and nothing more is sent: find out why before running it again.');

  /* looks at 5, 15, 30 and 60 seconds */
  async function fourLooks(w) {
    let at = 0, l = null;
    for (const s of LOOKS) {
      await sleep((s - at) * 1000); at = s;
      l = await look(w);
      say('     At ' + s + ' s: ' + (l.found.length ? l.found.join('; ') : l.landed ? 'nothing else differs' : 'not there') + '.');
      if (l.found.length) throw stopOn(w, l.found);
    }
    const how = settle(w, l);
    if (how === 'blank' && w.err) throw refused(w);
    w.last = l.now;
    return how;
  }

  /* before anything else: every write nobody has checked yet. `only`: undo looks at its own clears; and at the task Matt has seen, checked or not, so the
     log says so before anything could be cleared there */
  async function resume(mattSaw, only) {
    const left = newestWrites(known).filter(w => (only ? only(w) : !w.checked));
    for (const w of left) {
      let now;
      try { now = await record(w.gid, d.listings[w.state]); }
      catch (e) { if (e.status !== 404) throw away(e); log({ event: 'checked', gid: w.gid, landed: false, person: true, note: 'the task is gone' }); say('  For a person: "' + w.label + '" (task ' + w.gid + ') is gone from Asana.'); continue; }
      const l = compare(w, now);
      let note;
      const seen = String(mattSaw || '') === w.gid;
      if (seen) { note = 'Matt has seen what differs: ' + (l.found.join('; ') || 'nothing any more'); say('  "' + w.label + '": ' + note + '. Nothing more is sent to this task.'); }
      else if (l.found.length) {
        const s = await newSince(w.gid, w.base && w.base.had, w.at);
        const who = l.found.map(f => (me ? explained(f, s.stories, me, s.rows, l.now) : null));
        if (who.some((x, i) => !x || (x === 'mate' && forMatt(l.found[i])))) throw stopOn(w, l.found);
        note = (who.indexOf('mate') !== -1 ? 'a teammate\'s own edit: ' : 'an edit the workspace asked for: ') + l.found.join('; ');
        say('  "' + w.label + '": ' + note + '.');
      }
      settle(w, l, note, seen);
    }
    if (left.length) known.push.apply(known, readLogs(d.dir, LOG).filter(x => x.file === path.basename(file)));
  }

  /* up to 20 writes, 5 seconds apart, a minute's wait, then all of them read again */
  async function batches(list, write, after) {
    const left = list.slice(), gone = [];
    while (left.length) {
      const out = [];
      let stop = null;
      while (left.length && out.length < BATCH) {
        const e = left.shift();
        if (r.sent) await sleep(GAP * 1000);
        try { const w = await write(e); if (w) { out.push(w); say('  Sent ' + w.label + (w.want ? ': ' + w.want : ': cleared') + '.'); if (w.err) { stop = Object.assign(refused(w), { unclear: true }); break; } } }
        catch (x) { if (!(x instanceof Stop)) throw x; stop = x; break; }
      }
      if (out.length) await sleep(WAIT * 1000);
      let tookNone = false;
      for (const w of out) {
        const l = await look(w);
        if (after) await after(w, l);
        if (l.found.length) { const s = stopOn(w, l.found); if (!stop || !stop.found) stop = Object.assign(s, { found: true }); continue; }
        if (settle(w, l) === 'blank') { if (w.err) tookNone = true; if (w.want) gone.push(w.gid); }
      }
      // an answer that never came but a write that landed is no reason to stop
      if (stop && stop.unclear && !tookNone) stop = null;
      if (stop) throw stop;
      if (gone.length >= BLANKS) throw keptNone(gone.length);
    }
  }
  /* a run sends only what could tell 50 people at most, and takes the whole of it first (notices.js); the rest waits for the next run */
  r.took = 0;
  r.take = async (list, job) => {
    if (!list.length) return list;
    const some = await NT.fit(p => d.call('GET', p), list, { room: NT.LIMIT - r.took });
    if (!some.part.length && some.unread) throw new Stop('The people who follow "' + list[0].label + '" could not be read. Nothing was sent.');
    const got = await NT.chunk(d.db, job, some.counts);
    if (got.tooMany) throw new Stop('That would tell ' + got.tooMany + ' people at once, and the limit is ' + NT.LIMIT + '. Nothing was sent.');
    if (got.away) throw new Stop('How many people have been told in the last hour could not be looked up. Nothing was sent. Try again in a few minutes.');
    if (got.held) throw new Stop('Automatic changes are stopped at ' + NT.LIMIT + ' people in an hour. Matt starts them again on the Errors page. Nothing was sent.');
    r.tells = got.tells; r.took += got.n;
    if (some.left) say('  This run stops after ' + some.part.length + ', so that no more than ' + NT.LIMIT + ' people are told. ' + some.left + ' more wait: run it again in an hour.');
    return some.part;
  };
  return Object.assign(r, { record, send, fourLooks, resume, batches, away, keptNone });
}

/* the Zip field of every listings project: { state: { name, type } }, the zips each takes, and whether they are all one kind this can fill */
async function zipFields(call, listings) {
  const fields = {}, choices = {};
  for (const s of STATES) {
    let f;
    try { f = findField((await AW.readProject(call, listings[s])).fields, ZIP); } catch (e) { throw new Stop('The ' + s + ' listings project could not be read. Nothing was done.'); }
    fields[s] = f ? { name: f.name, type: kindOf(f) } : null;
    choices[s] = choicesOf(f);
  }
  return { fields, choices, ok: STATES.every(s => fields[s] && KINDS.indexOf(fields[s].type) !== -1 && fields[s].type === fields[STATES[0]].type) };
}
const fieldWords = f => STATES.map(s => s + ' ' + (f[s] ? '"' + f[s].name + '", ' + f[s].type : 'none')).join('; ');
async function mustFit(d) {
  const z = await zipFields(d.call, d.listings);
  if (!z.ok) throw new Stop('The Zip field cannot be filled: it has to be a dropdown in every listings project, or text in every one (' + fieldWords(z.fields) + '). Ask Matt. Nothing was sent.');
  return z;
}

/* ---------------- plan ---------------- */

/* planZips on what the database says now: a few columns of the listings, and only the rows about a zip of the two history tables */
async function freshPlan(d, written, events, choices) {
  const get = (table, match, cols) => d.db.select(table, match, cols), W = 'task_gid,field,value,status,seen';
  const props = await get('properties', null, COLS), places = await get('places', null, 'id,building_id');
  const writes = (await get('asana_writes', { field: 'zip' }, W)).concat(await get('asana_writes', { field: FX.FIELD }, W));
  const changes = await get('changes', { field: 'zip', source: 'Asana' }, 'property_id,field,source,new_value,note');
  return planZips({ props, places, listings: d.listings, sent: new Set(Object.keys(written)), seen: seenIn(events), choices, writes, changes });
}

async function plan(d) {
  const say = d.say || console.log, now = (d.now || (() => new Date()))();
  const call = (m, p) => { if (m !== 'GET') throw new Error('plan only reads'); return d.call(m, p); };
  const events = readLogs(d.dir, LOG), written = readWritten(d.dir, events);
  const z = await zipFields(call, d.listings), p = await freshPlan(d, written, events, z.choices), me = await call('GET', '/users/me?opt_fields=name');
  const test = await AW.stageRecord(call, FP.TASK, FP.PROJECT, { who: true, full: true });
  const counts = countsOf(p), unchecked = newestWrites(events).filter(w => !w.checked);
  const out = Object.assign({ madeAt: now.toISOString(), fields: z.fields, fieldsOk: z.ok, account: me && me.name, testFollowers: test.followers.map(f => f.name), counts }, p);
  const lines = ['The zip fill: plan of ' + out.madeAt + '. Nothing was written.', '',
    'Zip field: ' + fieldWords(z.fields) + (!z.ok ? '. NOT A DROPDOWN IN EVERY ONE, NOR TEXT IN EVERY ONE: STOP AND ASK MATT. Nothing can be filled.' : z.fields.NYC.type === 'enum' ? '. A dropdown in all three.' : '. Text in all three.'),
    'The desktop app writes in Asana as: ' + (out.account || '(unknown)') + '.',
    'Following the test task: ' + (out.testFollowers.join(', ') || 'nobody') + '.',
    'Asana does not let a program read a project\'s rules. All three projects\' were read by hand on 2026-12-22 and none starts on Zip; look again at Customize, Automations if anyone has added one since.', '',
    ['state', 'group'].concat(COUNTS.map(c => c[1])).join(' | ')].concat(counts.map(c => [c.state, c.group].concat(COUNTS.map(k => c[k[0]])).join(' | ')), '',
    'No zip of their own, so the workspace will show one as a changed fact: ' + p.brought + '.',
    'Left out: ' + (Object.keys(p.left).map(k => p.left[k] + ' ' + k).join(', ') || 'none') + '.',
    'New York towns met: ' + (Object.keys(p.cities).sort().map(c => c + ' (' + p.cities[c].listings + ', ' + (p.cities[c].borough || 'NOT ON THE LIST') + ')').join('; ') || 'none') + '.',
    '"New York" counts as Manhattan: ' + (p.newYorkBad.length ? 'NO. Elliman has ' + p.newYorkBad.length + ' "New York" listing' + (p.newYorkBad.length === 1 ? '' : 's') + ' with another zip.' : 'yes, every Elliman zip there is 100 to 102.'),
    unchecked.length ? 'Sent before and not checked yet: ' + unchecked.length + '. The next run looks at them first.' : 'Nothing sent before is waiting to be checked.');
  const src = { 1: 'Elliman', 2: 'typed', 3: 'another listing of the home', 4: 'other units of the building' };
  const block = (head, list, words) => ['', '## ' + head + ' (' + list.length + ')', ''].concat(list.map(e => '- ' + e.state + ' ' + e.group + ' | ' + e.label + ' | ' + words(e) + ' | task ' + e.gid));
  const md = lines.concat(block('To fill', p.fill, e => e.zip + ', ' + src[e.source]), block('For a person', p.person, e => e.why), block('Differing: never touched', p.differing, e => 'Asana ' + e.asana + ', ' + src[e.source] + ' ' + e.zip),
    block('No source', p.noSource, () => 'no zip known'), block('No Zip field', p.noField, () => 'the task has no Zip field'), ['', '## Elliman "New York" zips outside 100 to 102 (' + p.newYorkBad.length + ')', ''], p.newYorkBad.map(x => '- ' + x.label + ' | ' + x.zip));
  const base = path.join(d.dir, 'zip-fill-plan-' + stampOf(now));
  fs.mkdirSync(d.dir, { recursive: true });
  fs.writeFileSync(base + '.json', JSON.stringify(out, null, 1)); fs.writeFileSync(base + '.md', md.join('\n') + '\n');
  lines.forEach(l => say(l));
  say('The list: ' + base + '.md');
  return Object.assign(out, { file: base + '.json' });
}

/* ---------------- prove ---------------- */

async function prove(d) {
  const say = d.say || console.log;
  if (d.task !== undefined || d.taskGid !== undefined) throw new Stop('The proof runs on the test listing only.');
  if (await d.helperUp()) throw new Stop('The desktop app is running. Stop it first. Nothing was done.');
  const past = readLogs(d.dir, PROOF), start = past.filter(x => x.event === 'proof-start').pop();
  const open = start && !past.some(x => x.file === start.file && x.event === 'proof-done') ? start : null;
  const z = await mustFit(d);
  const rows = await d.db.select('properties', { asana_gid: FP.TASK }, COLS);
  if (rows.length !== 1) throw new Stop('The workspace has no one listing on the test task. Nothing was done.');
  const r = runOf(d, 'prove', ['prove']), e = { gid: FP.TASK, id: rows[0].id, label: FP.NAME, state: 'NYC', group: 'open' };
  let base; try { base = await r.record(FP.TASK, FP.PROJECT); } catch (x) { throw r.away(x); }
  const field = findField(Object.keys(base.fields).map(name => ({ name })), ZIP);
  const refuse = why => { throw new Stop(why + ' Nothing was done.'); };
  if (!(base.name === FP.NAME || base.name.indexOf(FP.NAME + ' ') === 0)) refuse('Task ' + FP.TASK + ' is not the test listing: its name does not start with "' + FP.NAME + '".');
  if (base.completed) refuse('The test listing\'s task is marked complete.');
  if (!base.inProject) refuse('The test listing\'s task is not in the NYC Listings project.');
  if (!field) refuse('The test listing\'s task has no Zip field.');
  const noted = text(base.fields[field.name]);
  if (open && noted !== open.noted) refuse('The last proof did not finish. The test listing\'s zip was ' + (open.noted || 'blank') + ' before it and is ' + (noted || 'blank') + ' now: put it back by hand in Asana first.');
  // the zip it writes and the one it puts back both have to be there to be chosen
  const takes = v => !z.choices.NYC || z.choices.NYC.has(v), put = PROOF_ZIPS.find(v => v !== noted && takes(v));
  if (noted && !takes(noted)) refuse('The test listing\'s zip, ' + noted + ', is not on Asana\'s Zip list any more, so it could not be put back.');
  if (!put) refuse('Asana\'s Zip list has no ' + PROOF_ZIPS.join(' or ') + ' to prove with.');
  e.zip = put;
  r.log({ event: 'proof-start', noted });
  say('The proof, on "' + base.name + '" (task ' + FP.TASK + '). Its zip is ' + (noted || 'blank') + '. Followers: ' + (base.followers.map(f => f.name).join(', ') || 'nobody') + '.');
  // [what to write, what must be there first]: clear a zip that is there, write the proof's, put back what was there
  const steps = (noted ? [[null, noted]] : []).concat([[put, null], [null, put]], noted ? [[noted, null]] : []);
  r.tells = NT.whole(d.db, 'the zip proof', { writes: 4 });
  let stories = [];   // the Zip stories this proof made that still stand
  try {
    for (const s of steps) {
      e.story = stories[stories.length - 1];
      const w = await r.send(e, s[0], 'prove', s[1]);
      if (!w) throw new Stop('The write was not made.');
      say('  ' + (s[0] ? 'Wrote ' + s[0] : 'Cleared the zip') + '.');
      if (await r.fourLooks(w) !== 'landed') throw new Stop('Asana did not keep the change.');
      stories = FP.ownStory(stories, w.base, w.last, w.name, w.own.me);
    }
  } catch (x) {
    if (x instanceof Stop) throw new Stop(x.message + '\nThe proof did NOT pass. The test listing\'s zip was ' + (noted || 'blank') + ' before it: look at the task, put that back by hand if it differs, and tell Matt.');
    throw x;
  }
  r.log({ event: 'proof-done', noted });
  say('The proof passed: only the Zip and its own story changed, at every look, and the zip is ' + (noted || 'blank') + ' again. Now look at Matt\'s inbox, reading only: this cannot see an email. Log: ' + r.file);
  return { ok: true, noted, steps: steps.length, file: r.file };
}

/* ---------------- first, pass, rest ---------------- */

const inGroup = (x, s, g) => x.state === s && x.group === g;
/* an undo cancels its group's pass and the trial behind it ("unpass"): only what came after the last one counts */
const since = (events, s, g) => events.slice(events.map(x => x.event === 'unpass' && inGroup(x, s, g)).lastIndexOf(true) + 1);
const tried = (events, s, g) => newestWrites(since(events, s, g)).filter(w => inGroup(w, s, g) && w.cmd === 'first' && w.want);
const landedIn = (events, s, g) => tried(events, s, g).filter(w => w.checked && w.landed).length;
const passed = (events, s, g) => since(events, s, g).some(x => x.event === 'pass' && inGroup(x, s, g));
const lastFirst = (events, s, g) => since(events, s, g).filter(x => x.event === 'first-done' && inGroup(x, s, g)).pop() || null;
const todoOf = (p, written, s, g) => p.fill.filter(e => inGroup(e, s, g) && !written[pairOf(e.gid, e.zip)]);

/* the group that has to be behind us first, or null: New York before the others, and in each state open, closed, completed */
function waitsFor(p, events, written, state, group) {
  const before = (state === 'NYC' ? [] : GROUPS.map(g => ['NYC', g])).concat(GROUPS.slice(0, GROUPS.indexOf(group)).map(g => [state, g]));
  return before.find(([s, g]) => {
    if (passed(events, s, g)) return false;
    if (tried(events, s, g).length) return true;   // sent, and not passed: "none of them landed" is not finished
    const done = lastFirst(events, s, g);
    return !(todoOf(p, written, s, g).length === 0 || (done && done.why === 'ran out'));   // nothing there to fill, or every one was skipped
  }) || null;
}

async function start(d, cmd, state, group) {
  const p = newestPlan(d.dir, (d.now || (() => new Date()))());
  if (!p.fieldsOk) throw new Stop('The plan found a Zip field that cannot be filled. Ask Matt, then run plan again. Nothing was sent.');
  // the newest proof has to be one that passed: a failed one cancels those before it
  const proofs = readLogs(d.dir, PROOF), newest = proofs.filter(x => x.event === 'proof-start').pop();
  if (!newest || !proofs.some(x => x.file === newest.file && x.event === 'proof-done')) throw new Stop('The newest proof on the test listing has not passed: run prove first.');
  const z = await mustFit(d);
  const r = runOf(d, 'log', [cmd, state, group]);
  // an undo closes everything planned before it, for every group
  if (r.known.some(x => /^zip-fill-undo-/.test(x.file) && Date.parse(x.at) >= Date.parse(p.madeAt))) throw new Stop('An undo was run after this plan was made: run plan again first. Nothing was sent.');
  let now; try { now = await freshPlan(d, r.written, r.known, z.choices); } catch (e) { throw new Stop('The database could not be read (' + e.message + '). Nothing was sent.'); }
  // only what the plan listed and a fresh one lists alike: a zip corrected, removed or cleared since is not sent
  const alike = (a, b) => ['gid', 'id', 'zip', 'source', 'state', 'group'].every(k => a[k] === b[k]), same = e => now.fill.find(x => alike(x, e));
  const work = () => {
    const list = [];
    todoOf(p, r.written, state, group).forEach(e => {
      const x = same(e);
      if (x) { list.push(x); return; }
      const why = 'It does not come out the same as in the plan any more';
      r.log({ event: 'skipped', gid: e.gid, why }); r.say('  Skipped ' + e.label + ': ' + why + '.');
    });
    return list;
  };
  const later = todoOf(now, r.written, state, group).filter(x => !p.fill.some(e => alike(x, e))).length;
  if (later) r.say(state + ' ' + group + ': ' + later + ' more can be filled than the plan has, or from another source: run plan again to take them in.');
  const w0 = waitsFor(now, r.known, r.written, state, group);
  if (w0) throw new Stop(w0.join(' ') + ' comes first: it has not passed yet.');
  return { now, r, work, later };
}

async function first(d, state, group, o) {
  // whichever group it is: New York's open one may have nothing to fill
  if (!(o && o.inbox) && !Object.keys(readWritten(d.dir, readLogs(d.dir, LOG))).length) throw new Stop('This would send the first zip ever, and waits for Matt\'s answer about whose inbox to look at. Once the answer is in the handoff, add ' + INBOX + '. Nothing was sent.');
  const { r, work, later } = await start(d, 'first', state, group);
  if (passed(r.known, state, group)) throw new Stop(state + ' ' + group + ' has passed already: go on with rest.');
  await r.resume(o && o.mattSaw);
  let landed = landedIn(r.known, state, group), blanks = 0;
  let all = landed >= FIRST ? [] : work(), short = false;
  while (all.length && landed < FIRST && !short) {
    const few = all.slice(0, FIRST - landed + 1), part = await r.take(few, 'the zip fill');   // what it may send and no more, so rest has the hour to itself
    for (const e of part) {
      if (landed >= FIRST) break;
      const w = await r.send(e, e.zip, 'fill');
      if (!w) continue;
      r.say('  Sent ' + e.label + ': ' + e.zip + '.');
      if (await r.fourLooks(w) === 'landed') landed++;
      else if (++blanks >= BLANKS) throw r.keptNone(blanks);
    }
    short = part.length < few.length; all = all.slice(part.length);
  }
  if (landed < FIRST && short) { r.say(state + ' ' + group + ': ' + landed + ' landed so far. Run first again in an hour.'); return { landed, file: r.file }; }
  const none = !landed && (r.sent || tried(r.known, state, group).length);
  r.log({ event: 'first-done', state, group, landed, why: landed >= FIRST ? 'five' : none ? 'none landed' : later ? 'plan again' : 'ran out' });
  if (none) r.say(state + ' ' + group + ': zips were sent and none of them landed, so this group is not finished and the ones after it wait. Tell Matt. The way on: undo ' + tried(readLogs(d.dir, LOG), state, group).pop().file + ' (it clears nothing here and closes the trial), then plan again.');
  else r.say(state + ' ' + group + ': ' + landed + ' landed and clean' + (landed >= FIRST ? '' : later ? ', and only a new plan has more to try: run plan again, then first' : ', and there are no more to try') + '. Look at Matt\'s inbox, reading only, write the result in the handoff, then run pass. Log: ' + r.file);
  return { landed, file: r.file };
}

function pass(d, state, group) {
  const events = readLogs(d.dir, LOG); readWritten(d.dir, events);
  const open = newestWrites(events).filter(w => inGroup(w, state, group) && !w.checked), done = lastFirst(events, state, group), landed = landedIn(events, state, group);
  if (open.length) throw new Stop('Not passed: ' + open.length + ' sent and not checked yet (' + open.map(w => w.label).join(', ') + '). Run first again.');
  if (!done) throw new Stop('Not passed: first has not finished for ' + state + ' ' + group + '.');
  if (!landed) throw new Stop('Not passed: none of ' + state + ' ' + group + ' landed, so nothing is known about it.');
  if (landed < FIRST && done.why !== 'ran out') throw new Stop('Not passed: only ' + landed + ' landed, and there are more to try. Run ' + (done.why === 'plan again' ? 'plan, then first' : 'first') + ' again.');
  const r = runOf(d, 'log', ['pass', state, group]);
  if (!passed(events, state, group)) r.log({ event: 'pass', state, group, landed });
  r.say(state + ' ' + group + ' passed: ' + landed + ' landed, each checked. rest may run.');
  return { landed };
}

async function rest(d, state, group, o) {
  const { r, work } = await start(d, 'rest', state, group);
  if (!passed(r.known, state, group)) throw new Stop(state + ' ' + group + ' has not passed: run first, then pass.');
  await r.resume(o && o.mattSaw);
  const all = work(), part = await r.take(all, 'the zip fill');
  await r.batches(part, e => r.send(e, e.zip, 'fill'));
  if (part.length < all.length) { r.say(state + ' ' + group + ': ' + r.sent + ' sent, each read again. ' + (all.length - part.length) + ' more wait. Log: ' + r.file); return { sent: r.sent, file: r.file }; }
  r.log({ event: 'rest-done', state, group, sent: r.sent });
  r.say(state + ' ' + group + ': ' + r.sent + ' sent, each read again. Log: ' + r.file);
  return { sent: r.sent, file: r.file };
}

/* ---------------- undo ---------------- */

/* the sync never clears a fact when Asana goes blank, so undo takes Asana's value off the listing's zip: the next source shows, or none */
async function forgetZip(d, r, w) {
  for (let i = 0; ; i++) {
    const row = (await d.db.select('properties', { id: w.id }, 'id,version,asana_gid,core', { limit: 1 }))[0], core = row && Object.assign({}, row.core || {});
    const rec = core && (core.facts || {}).zip, has = rec && rec.bySource ? rec.bySource.Asana : undefined;
    if (!row || String(row.asana_gid || '') !== w.gid || text(has) === null || zip5(has) !== zip5(w.ours)) break;   // not brought in yet, or not ours
    core.facts = F.forget(core.facts, 'zip', 'Asana');
    const was = core.zip === undefined ? null : core.zip, next = core.facts.zip ? core.facts.zip.value : null;
    if (next === null) delete core.zip; else core.zip = next;
    try { await d.db.update('properties', { id: row.id }, { core }, { version: row.version }); }
    catch (e) { if (e.name === 'ConflictError' && i < 2) continue; throw new Stop('The zip was cleared in Asana, but the listing "' + w.label + '" could not be saved (' + e.message + '). Run undo again.'); }
    if (was !== next) { try { await d.db.insert('changes', [{ property_id: row.id, field: 'zip', old_value: was, new_value: next, note: 'The zip fill was undone', source: 'Helper' }]); } catch (e) { /* the listing is right: a missing note is no reason to stop */ } }
    break;
  }
  r.log({ event: 'forgot', gid: w.gid });
}

async function undo(d, name, o) {
  const file = path.basename(String(name || ''));
  if (!/^zip-fill-log-.*\.jsonl$/.test(file) || !fs.existsSync(path.join(d.dir, file))) throw new Stop('Name one of the zip-fill-log files in ' + d.dir + '.');
  if (await d.helperUp()) throw new Stop('The desktop app is running. Stop it first. Nothing was done.');
  const mine = writesOf(readLogs(d.dir, LOG)).filter(w => w.file === file && w.want);
  if (!mine.length) throw new Stop('That log sent nothing, so there is nothing to undo.');
  // one checked and not there was never ours: a zip there now is somebody else's. One nobody checked may be ours, so it stays in
  const list = mine.filter(w => !w.checked || w.landed).map(w => ({ gid: w.gid, id: w.id, label: w.label, state: w.state, group: w.group, zip: w.want, had: w.base && w.base.had, at: w.at })), left = mine.length - list.length;
  const r = runOf(d, 'undo', ['undo']), gids = new Set(list.map(e => e.gid));
  // what it can send is taken before the pass is cancelled: a refusal changes nothing
  const gone = new Set(newestWrites(r.known).filter(w => w.want === null && w.landed).map(w => w.gid)), part = await r.take(list.filter(e => !gone.has(e.gid)), 'the zip undo'), mayGo = new Set(part.map(e => e.gid));
  // first of all, so an undo that stops halfway has cancelled the pass too
  new Set(mine.map(w => w.state + ' ' + w.group)).forEach(k => r.log({ event: 'unpass', state: k.split(' ')[0], group: k.split(' ')[1] }));
  // cleared by an earlier undo that stopped before the listing was put right
  const half = () => newestWrites(r.known).filter(w => gids.has(w.gid) && w.want === null && !w.forgot);
  for (const w of half()) {
    let now; try { now = await r.record(w.gid, d.listings[w.state]); } catch (e) { if (e.status === 404) continue; throw r.away(e); }
    if (text(now.fields[w.name]) === null) await forgetZip(d, r, w);
  }
  await r.resume(o && o.mattSaw, w => gids.has(w.gid) && ((w.want === null && !w.checked) || w.gid === String((o && o.mattSaw) || '')));
  const cleared = new Set(newestWrites(r.known).filter(w => w.want === null && w.landed).map(w => w.gid));
  await r.batches(list.filter(e => !cleared.has(e.gid) && mayGo.has(e.gid)), e => r.send(e, null, 'undo', e.zip), async (w, l) => { if (l.landed) await forgetZip(d, r, w); });
  r.log({ event: 'undo-done', of: file, sent: r.sent });
  r.say('Undone: ' + r.sent + ' cleared of ' + list.length + (left ? ', ' + left + ' left alone (it never landed)' : '') + '. The trial is closed: run plan again before anything else, and this group needs a new first and pass if it has more to fill. The permanent list stays, so none is sent again. Log: ' + r.file);
  return { cleared: r.sent, file: r.file };
}

/* ---------------- the command line ---------------- */

function argsOf(argv) {
  const a = (argv || []).slice(), cmd = a.shift(), bad = () => new Stop(USAGE);
  const o = { cmd };
  const i = a.indexOf('--matt-saw');
  if (i !== -1) { if (['first', 'rest', 'undo'].indexOf(cmd) === -1 || !/^\d+$/.test(a[i + 1] || '')) throw bad(); o.mattSaw = a[i + 1]; a.splice(i, 2); }
  const n = a.indexOf(INBOX);
  if (n !== -1) { a.splice(n, 1); if (cmd !== 'first') throw bad(); o.inbox = true; }
  if (cmd === 'plan' || cmd === 'prove') { if (a.length) throw bad(); return o; }
  if (cmd === 'undo') { if (a.length !== 1) throw bad(); o.log = a[0]; return o; }
  if (['first', 'pass', 'rest'].indexOf(cmd) === -1 || a.length !== 2 || STATES.indexOf(a[0]) === -1 || GROUPS.indexOf(a[1]) === -1) throw bad();
  return Object.assign(o, { state: a[0], group: a[1] });
}
function realDeps() {
  const C = require('./config.js'), cfg = C.loadConfig(), db = require('./supabase.js').createClient(cfg);
  if (!db.ready()) throw new Stop('The desktop app has no database sign-in yet.');
  // the main checkout's exports, even from a worktree
  return { call: AB.asanaCaller(cfg), db, dir: C.MAIN_EXPORTS, home: cfg.home, listings: cfg.asana.listings, helperUp: () => require('./backfill.js').helperAnswering(cfg.port) };
}
/* deps: a test's stand-ins */
async function main(argv, deps) {
  const o = argsOf(argv), d = deps || realDeps();
  if (o.cmd === 'plan') return plan(d);
  const unlock = lock(d.dir);
  try {
    if (o.cmd === 'prove') return await prove(d);
    if (o.cmd === 'undo') return await undo(d, o.log, o);
    if (o.cmd === 'pass') return pass(d, o.state, o.group);
    return await (o.cmd === 'first' ? first : rest)(d, o.state, o.group, o);
  } finally { unlock(); }
}

if (require.main === module) main(process.argv.slice(2)).then(() => process.exit(0)).catch(e => { console.log(e instanceof Stop ? e.message : 'It stopped: ' + e.message); process.exit(1); });

module.exports = { main, argsOf, planZips, countsOf, evidence, boroughOf, slim, COLS, holdsIt, explained, forMatt, newestWrites, readLogs, Stop, DAILY, FIRST, BATCH };
