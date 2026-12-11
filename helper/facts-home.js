/* ============================================================
   FACTS HOME (stage 5, Task 7; decisions 40-42): today's cheat-sheet facts move up from the deals to
   their buildings, and a hand-typed value on a read-only fact is cleared. Nothing changes until
   --apply is asked for with the plan the dry run wrote.

     node helper/facts-home.js [--out <dir>]
         the DRY RUN (the default): reads the database only. Writes <out>/facts-home-plan-<date>-<time>.md
         (for Matt to read) and .json beside it. Default <out>: the main checkout's exports\\.
     node helper/facts-home.js --apply <plan.json> [--out <dir>]
         BACK UP FIRST (node helper/backup.js) and keep the helper stopped. Re-reads the database and
         refuses if it no longer matches the plan (run the dry run again). Writes
         <out>/facts-home-log-<date>-<time>.jsonl with every old value.
     node helper/facts-home.js --undo <log.jsonl> [--out <dir>]
         helper stopped. Puts back each key the apply changed on a deal, unless the deal has been edited since (said), and removes from each
         building only the facts the apply put there (one the page has changed since stays, and is
         said). Writes <out>/facts-home-undo-<date>-<time>.jsonl.

   MOVES. For each building (a deal's place has a building_id; decided from the row, never the market:
   NJ and FL places have none, so those deals are never touched), each of the 29 GVC_FACTS.BUILDING_FACTS held by exactly one deal, or by
   several deals with the same value, goes to buildings.facts[name]: the deal's own fact record kept,
   with movedFrom (the deal slugs) and movedOn (the date). The identical copies leave the deals
   (core[name] and core.facts[name]), so the building is the one home. Several deals with different
   values: nothing moves for that fact, it is a question and the deals keep theirs (they are then
   overrides). A building that already holds a value: a deal with the same value loses its copy, a
   different one stays as an override. An empty value is ignored. A deal with a fact but no place,
   or a place with no building, is skipped and listed.

   READ-ONLY HAND VALUES. Every Matt entry on one of the seven GVC_FACTS.READONLY facts is cleared (any
   market), with or without an Elliman or Asana value behind it: a leftover Matt entry would outrank a
   form entry and the guard (0028 clause (a)) would forbid changing it. GVC_FACTS.clear edits only
   core.facts, so core[k] is set to the value then shown (GVC_FACTS.shownValue: never Elliman's blank 0);
   when nothing remains to show, core[k] is left as it is ("nothing behind it").

   One changes row per touched deal: field buildingFacts (or readonly-clear when only hand values were
   cleared), source Helper (so the Asana queue ignores it), a note. One building_changes row per fact
   put on or taken off a building. Every edited building also gets version + 1 and updated_at (buildings
   have no stamp trigger), so a page holding the old version meets "conflict" on its next save.
   Written through the helper's own login (role helper, exempt from the 0028 guard, allowed by the
   buildings policies). Nothing is written to Asana or Drive.
   ============================================================ */
'use strict';

const fs = require('fs'), path = require('path');
const F = require('../assets/js/job-facts.js');
const BF = require('./backfill.js');

const NOTE_UNDO = 'Put back by the facts-home undo';
const BACK_UP = 'Back up first (node helper/backup.js) and keep the helper stopped while this runs.';
const nowOf = o => new Date(o && o.now ? (typeof o.now === 'function' ? o.now() : o.now) : Date.now());
const copy = x => JSON.parse(JSON.stringify(x));
/* a stringify that ignores key order: Postgres jsonb hands objects back with their keys reordered */
const canon = x => JSON.stringify(x, (k, v) => v && typeof v === 'object' && !Array.isArray(v) ? Object.keys(v).sort().reduce((o, key) => { o[key] = v[key]; return o; }, {}) : v);
const own = (o, k) => Object.prototype.hasOwnProperty.call(o || {}, k);

/* ---------------- values ---------------- */

function hasVal(v) {
  if (v === null || v === undefined) return false;
  if (typeof v === 'string') return !!v.trim();
  if (Array.isArray(v)) return v.length > 0;
  return true;
}
function sameVal(a, b) { return F.factSame(a, b) || canon(a) === canon(b); }
function valueOfBuildingFact(r) { return r && typeof r === 'object' && !Array.isArray(r) && 'value' in r ? r.value : r; }

/* what a deal holds for one fact: { value, rec } or null (an empty value is nothing) */
function heldOf(core, name) {
  const rec = core.facts && core.facts[name];
  if (rec && typeof rec === 'object' && hasVal(rec.value)) return { value: rec.value, rec };
  if (hasVal(core[name])) return { value: core[name], rec: null };
  return null;
}

/* ---------------- the plan ---------------- */

/* input = { props, places, buildings, now } → the plan (pure: no database, no file) */
function buildPlan(input) {
  const now = nowOf(input), on = BF.stampOf(now).date;
  const placeOf = new Map(input.places.map(p => [String(p.id), p]));
  const bOf = new Map(input.buildings.map(b => [String(b.id), b]));
  const byBuilding = new Map();     // building id → [deal]
  const skipped = [];
  const clears = [];

  input.props.forEach(p => {
    const core = p.core || {};
    // read-only hand values: any deal
    const facts = [];
    F.READONLY.forEach(k => {
      const rec = core.facts && core.facts[k];
      if (!rec || !rec.bySource || !own(rec.bySource, 'Matt')) return;
      const after = clearOne(core, p, k);
      facts.push({ fact: k, was: rec.bySource.Matt, shownAfter: after.shownAfter, nothingBehind: after.nothingBehind });
    });
    if (facts.length) clears.push({ id: p.id, slug: p.slug, label: p.label || p.slug, market: p.market || null, version: p.version, facts });

    // building facts: decided from the row (the deal's place's building), never from the market
    const held = F.BUILDING_FACTS.filter(n => heldOf(core, n));
    if (!held.length) return;
    const place = p.place_id ? placeOf.get(String(p.place_id)) : null;
    if (!place) { skipped.push({ slug: p.slug, reason: 'it has no place', facts: held }); return; }
    if (!place.building_id || !bOf.has(String(place.building_id))) { skipped.push({ slug: p.slug, reason: 'its place has no building', facts: held }); return; }
    const k = String(place.building_id);
    if (!byBuilding.has(k)) byBuilding.set(k, []);
    byBuilding.get(k).push(p);
  });

  const buildings = [];
  byBuilding.forEach((deals, bid) => {
    const b = bOf.get(bid), moves = [], questions = [];
    F.BUILDING_FACTS.forEach(name => {
      const holders = deals.map(d => ({ d, h: heldOf(d.core || {}, name) })).filter(x => x.h);
      if (!holders.length) return;
      const bv = valueOfBuildingFact((b.facts || {})[name]);
      const dealRef = d => ({ id: d.id, slug: d.slug, version: d.version });
      if (hasVal(bv)) {
        const same = holders.filter(x => sameVal(x.h.value, bv));
        if (same.length) moves.push({ fact: name, already: true, record: null, deals: same.map(x => dealRef(x.d)) });
        return;
      }
      const first = holders[0].h.value;
      if (holders.every(x => sameVal(x.h.value, first))) {
        const rec0 = holders[0].h.rec;
        const record = Object.assign(rec0 ? copy(rec0) : { value: copy(first), source: 'legacy', bySource: { legacy: copy(first) } },
          { movedFrom: holders.map(x => x.d.slug).join(', '), movedOn: on });
        moves.push({ fact: name, already: false, record, deals: holders.map(x => dealRef(x.d)) });
      } else {
        questions.push({ fact: name, values: holders.map(x => ({ slug: x.d.slug, value: x.h.value })) });
      }
    });
    if (moves.length || questions.length) buildings.push({ id: b.id, key: b.key, label: b.label || b.key, version: b.version, moves, questions });
  });
  buildings.sort((a, c) => String(a.label).localeCompare(String(c.label)));
  clears.sort((a, c) => String(a.slug).localeCompare(String(c.slug)));
  skipped.sort((a, c) => String(a.slug).localeCompare(String(c.slug)));

  const totals = {
    buildings: buildings.length,
    moveValues: buildings.reduce((n, b) => n + b.moves.filter(m => !m.already).reduce((m2, m) => m2 + m.deals.length, 0), 0),
    moves: buildings.reduce((n, b) => n + b.moves.length, 0),
    questions: buildings.reduce((n, b) => n + b.questions.length, 0),
    skipped: skipped.length,
    clearDeals: clears.length,
    clearValues: clears.reduce((n, c) => n + c.facts.length, 0)
  };
  return { kind: 'facts-home-plan', made: now.toISOString(), on, totals, buildings, skipped, clears };
}

/* what clearing one read-only fact's Matt entry does to a deal's core: the new facts record and the value to show */
function clearOne(core, row, k) {
  const facts = F.clear(core.facts || {}, k);
  const next = Object.assign({}, core, { facts });
  delete next[k];
  const shown = F.shownValue(next, row, k);
  return { facts, shownAfter: shown, nothingBehind: shown === null || shown === undefined };
}

/* one line per thing the plan would do: the apply compares these with a fresh read */
function signature(plan) {
  const lines = [];
  plan.buildings.forEach(b => {
    b.moves.forEach(m => lines.push(['move', b.id, b.version, m.fact, m.already ? 'already' : canon(m.record && m.record.value), m.deals.map(d => d.id + '@' + d.version).sort().join(',')].join('|')));
    b.questions.forEach(q => lines.push(['question', b.id, q.fact, canon(q.values)].join('|')));
  });
  plan.clears.forEach(c => c.facts.forEach(f => lines.push(['clear', c.id, c.version, f.fact, canon(f.was), canon(f.shownAfter), f.nothingBehind].join('|'))));
  return lines.sort();
}

/* ---------------- reading ---------------- */

async function gather(db) {
  return {
    props: await db.select('properties', null, '*'),
    places: await db.select('places', null, '*'),
    buildings: await db.select('buildings', null, '*')
  };
}

/* ---------------- the plan files ---------------- */

const show = v => { const s = typeof v === 'string' ? v : JSON.stringify(v); return s.length > 80 ? s.slice(0, 77) + '...' : s; };

function planReport(plan) {
  const L = [];
  const t = plan.totals;
  L.push('# Facts home: plan ' + plan.on, '',
    'Made ' + plan.made + '. Nothing has been changed: this is the dry run.', '',
    '- ' + t.moveValues + ' cheat-sheet values move up to ' + t.buildings + ' buildings (the copies leave the units; the building is the one home).',
    '- ' + t.questions + ' facts have different values on units of one building: nothing moves, the units keep theirs.',
    '- ' + t.skipped + ' units hold cheat-sheet facts but have no building: skipped.',
    '- ' + t.clearValues + ' hand-typed values on ' + t.clearDeals + ' units are cleared (price, original price, beds, baths, half baths, sq ft and description are read-only now).', '');
  L.push('## Buildings', '');
  if (!plan.buildings.length) L.push('None.', '');
  plan.buildings.forEach(b => {
    L.push('### ' + b.label, '');
    b.moves.forEach(m => L.push('- ' + m.fact + (m.already ? ' (the building already holds it; the unit\'s identical copy leaves)' : ': ' + show(m.record.value)) + ' - from ' + m.deals.map(d => d.slug).join(', ')));
    b.questions.forEach(q => L.push('- QUESTION ' + q.fact + ': ' + q.values.map(v => v.slug + ' has ' + show(v.value)).join('; ') + '. Nothing moves.'));
    L.push('');
  });
  L.push('## Skipped', '');
  if (!plan.skipped.length) L.push('None.', '');
  plan.skipped.forEach(s => L.push('- ' + s.slug + ': ' + s.reason + ' (' + s.facts.join(', ') + ')'));
  if (plan.skipped.length) L.push('');
  L.push('## Hand-typed values to clear', '');
  if (!plan.clears.length) L.push('None.', '');
  plan.clears.forEach(c => c.facts.forEach(f => L.push('- ' + c.slug + ' ' + f.fact + ': hand value ' + show(f.was) + (f.nothingBehind ? ' - nothing behind it (the shown value stays as it is)' : ', then shows ' + show(f.shownAfter)))));
  L.push('');
  return L.join('\n');
}

/* a new file that never overwrites an earlier one */
function writeNew(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, { flag: 'wx' });
  return file;
}
function stampedFile(out, name, ext, s) {
  let file = path.join(out, name + '-' + s.date + '-' + s.time + '.' + ext);
  for (let n = 2; fs.existsSync(file); n++) file = path.join(out, name + '-' + s.date + '-' + s.time + '-' + n + '.' + ext);
  return file;
}

function readPlanFile(file) {
  if (!file || !fs.existsSync(file)) throw new Error("That plan isn't there: " + file);
  if (!/\.json$/i.test(file)) throw new Error('Use the .json beside the plan (facts-home-plan-<date>-<time>.json).');
  const plan = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!plan || plan.kind !== 'facts-home-plan') throw new Error('That is not a facts-home plan.');
  return plan;
}

async function dryRun(o) {
  const out = o.out || BF.MAIN_EXPORTS, now = nowOf(o), s = BF.stampOf(now), say = o.say || console.log;
  const input = await gather(o.db);
  input.now = now;
  const plan = buildPlan(input);
  const base = stampedFile(out, 'facts-home-plan', 'json', s);
  const json = writeNew(base, JSON.stringify(plan, null, 2));
  const md = writeNew(base.replace(/\.json$/, '.md'), planReport(plan));
  const t = plan.totals;
  say(t.moveValues + ' values move to ' + t.buildings + ' buildings, ' + t.questions + ' questions, ' + t.skipped + ' skipped, ' + t.clearValues + ' hand values on ' + t.clearDeals + ' units to clear. ' + md);
  return { plan, md, json };
}

/* ---------------- apply ---------------- */

function fileLog(file, now) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const f = line => fs.appendFileSync(file, JSON.stringify(Object.assign({ at: now.toISOString() }, line)) + '\n');
  f.file = file;
  return f;
}

/* the deal's new core after the moves and clears given; also what each key was, for the undo */
function applyToCore(core, moves, doClear, row) {
  const c = copy(core), keys = {};
  const note = k => { if (!keys[k]) keys[k] = { core: own(core, k) ? { had: true, value: copy(core[k]) } : { had: false }, rec: core.facts && own(core.facts, k) ? { had: true, value: copy(core.facts[k]) } : { had: false } }; };
  moves.forEach(name => {
    note(name);
    delete c[name];
    if (c.facts) delete c.facts[name];
  });
  if (doClear) {
    F.READONLY.forEach(k => {
      const rec = c.facts && c.facts[k];
      if (!rec || !rec.bySource || !own(rec.bySource, 'Matt')) return;
      note(k);
      const r = clearOne(c, row, k);
      c.facts = r.facts;
      if (!r.nothingBehind) c[k] = r.shownAfter;
    });
  }
  Object.keys(keys).forEach(k => {
    keys[k].after = { core: own(c, k) ? { had: true, value: copy(c[k]) } : { had: false }, rec: c.facts && own(c.facts, k) ? { had: true, value: copy(c.facts[k]) } : { had: false } };
  });
  return { core: c, keys };
}

/* o = { db, plan, out, now, say, helperUp } → { applied: { buildings, deals }, failed: [{ slug|key, error }], logFile } */
async function applyPlan(o) {
  const say = o.say || console.log, out = o.out || BF.MAIN_EXPORTS, now = nowOf(o), s = BF.stampOf(now), db = o.db;
  const plan = o.plan;
  if (!plan || plan.kind !== 'facts-home-plan') throw new Error('Say which plan: --apply <the facts-home-plan .json the dry run wrote>.');
  say(BACK_UP);
  if (await (o.helperUp || BF.helperAnswering)()) throw new Error('The helper is running. Stop it first, and back up (node helper/backup.js): nothing should sync or scan mid-change.');
  const input = await gather(db);
  input.now = plan.made;
  const fresh = buildPlan(Object.assign(input, { now: new Date(plan.made) }));
  fresh.on = plan.on;
  const a = signature(plan), b = signature(fresh);
  if (a.length !== b.length || a.some((x, i) => x !== b[i])) throw new Error('The database has changed since the dry run. Run the dry run again, read the new plan, then apply it.');
  const result = { applied: { buildings: 0, deals: 0 }, failed: [], logFile: null };
  if (!plan.buildings.length && !plan.clears.length) { say('Nothing to do.'); return result; }

  const logFile = stampedFile(out, 'facts-home-log', 'jsonl', s);
  const log = fileLog(logFile, now);
  result.logFile = logFile;
  const props = new Map(input.props.map(p => [String(p.id), p]));
  const mine = (plan.buildings || []);
  const movesOf = new Map();       // deal id → { names, building }
  const okBuildings = new Set();

  for (const pb of mine) {
    const live = input.buildings.find(x => String(x.id) === String(pb.id));
    const set = pb.moves.filter(m => !m.already);
    try {
      if (set.length) {
        const facts = Object.assign({}, live.facts || {});
        set.forEach(m => { facts[m.fact] = m.record; });
        await db.update('buildings', { id: live.id }, { facts, version: (live.version || 1) + 1, updated_at: now.toISOString() }, { version: live.version });
        for (const m of set) {
          await db.insert('building_changes', [{ building_id: live.id, at: now.toISOString(), field: m.fact, old_value: null, new_value: m.record,
            note: 'Moved up from ' + m.record.movedFrom, asked_by: 'Helper' }]);
        }
        log({ op: 'building', state: 'done', id: live.id, key: live.key, label: pb.label, set: set.map(m => ({ fact: m.fact, record: m.record })) });
        result.applied.buildings++;
      }
      okBuildings.add(String(pb.id));
    } catch (e) {
      log({ op: 'building', state: 'failed', id: live.id, key: live.key, error: e.message });
      result.failed.push({ building: pb.label, error: e.message });
      continue;
    }
    pb.moves.forEach(m => m.deals.forEach(d => {
      const e = movesOf.get(String(d.id)) || { names: [], building: pb.label };
      e.names.push(m.fact);
      movesOf.set(String(d.id), e);
    }));
  }

  const clearIds = new Set(plan.clears.map(c => String(c.id)));
  const ids = Array.from(new Set(Array.from(movesOf.keys()).concat(Array.from(clearIds))));
  for (const id of ids) {
    const p = props.get(id);
    const mv = movesOf.get(id) || { names: [], building: null };
    const doClear = clearIds.has(id);
    try {
      const r = applyToCore(p.core || {}, mv.names, doClear, p);
      await db.update('properties', { id: p.id }, { core: r.core }, { version: p.version });
      const parts = [];
      if (mv.names.length) parts.push(mv.names.length + (mv.names.length === 1 ? ' fact' : ' facts') + ' now held by ' + mv.building);
      if (doClear) parts.push('hand-typed values on read-only facts cleared');
      await db.insert('changes', [{ property_id: p.id, at: now.toISOString(), field: mv.names.length ? 'buildingFacts' : 'readonly-clear',
        old_value: null, new_value: Object.keys(r.keys), note: parts.join('; '), source: 'Helper' }]);
      log({ op: 'deal', state: 'done', id: p.id, slug: p.slug, keys: r.keys });
      result.applied.deals++;
    } catch (e) {
      log({ op: 'deal', state: 'failed', id: p.id, slug: p.slug, error: e.message });
      result.failed.push({ slug: p.slug, error: e.message });
    }
  }
  say('Applied: ' + result.applied.deals + ' units, ' + result.applied.buildings + ' buildings' + (result.failed.length ? ', ' + result.failed.length + ' FAILED (see the log)' : '') + '. Log: ' + logFile);
  return result;
}

/* ---------------- undo ---------------- */

/* o = { db, logFile, out, now, say, helperUp } → { restored, failed, logFile } */
async function undo(o) {
  const say = o.say || console.log, out = o.out || BF.MAIN_EXPORTS, now = nowOf(o), s = BF.stampOf(now), db = o.db;
  let file = o.logFile;
  if (!file) throw new Error('Say which log: --undo <facts-home-log-….jsonl>.');
  if (!fs.existsSync(file) && fs.existsSync(path.join(out, file))) file = path.join(out, file);
  if (!fs.existsSync(file)) throw new Error("That log isn't there: " + file);
  if (await (o.helperUp || BF.helperAnswering)()) throw new Error('The helper is running. Stop it first: nothing should sync or scan mid-undo.');
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean).map(l => JSON.parse(l)).filter(l => l.state === 'done');
  const logFile = stampedFile(out, 'facts-home-undo', 'jsonl', s);
  const log = fileLog(logFile, now);
  const result = { restored: { deals: 0, buildings: 0 }, failed: [], logFile };

  for (const l of lines.filter(x => x.op === 'deal').reverse()) {
    try {
      const rows = await db.select('properties', { id: l.id }, '*');
      const p = rows[0];
      if (!p) throw new Error('the deal is gone');
      const core = copy(p.core || {});
      const held = (has, v) => { const x = { had: has }; if (has) x.value = v; return canon(x); };
      const restored = [];
      Object.keys(l.keys).forEach(k => {
        const w = l.keys[k];
        if (w.after) {
          const nowCore = held(own(core, k), core[k]), nowRec = held(!!core.facts && own(core.facts, k), core.facts && core.facts[k]);
          if (nowCore !== canon(w.after.core) || nowRec !== canon(w.after.rec)) {
            say('Kept ' + k + ' on ' + (l.slug || p.slug) + ': it was changed after the move, so the undo leaves it.');
            return;
          }
        }
        if (w.core.had) core[k] = copy(w.core.value); else delete core[k];
        if (w.rec.had) { core.facts = core.facts || {}; core.facts[k] = copy(w.rec.value); }
        else if (core.facts) delete core.facts[k];
        restored.push(k);
      });
      if (!restored.length) { log({ op: 'deal', state: 'done', id: p.id, slug: l.slug, keys: [] }); continue; }
      await db.update('properties', { id: p.id }, { core }, { version: p.version });
      await db.insert('changes', [{ property_id: p.id, at: now.toISOString(), field: 'buildingFacts', old_value: null, new_value: restored, note: NOTE_UNDO, source: 'Helper' }]);
      log({ op: 'deal', state: 'done', id: p.id, slug: l.slug, keys: restored });
      result.restored.deals++;
    } catch (e) {
      log({ op: 'deal', state: 'failed', id: l.id, slug: l.slug, error: e.message });
      result.failed.push({ slug: l.slug, error: e.message });
    }
  }

  for (const l of lines.filter(x => x.op === 'building').reverse()) {
    try {
      const rows = await db.select('buildings', { id: l.id }, '*');
      const b = rows[0];
      if (!b) throw new Error('the building is gone');
      const facts = Object.assign({}, b.facts || {});
      const removed = [];
      l.set.forEach(x => {
        if (canon(facts[x.fact]) === canon(x.record)) { delete facts[x.fact]; removed.push(x.fact); }
        else say('Kept ' + x.fact + ' on ' + (l.label || l.key) + ': it was changed after the move, so the undo leaves it.');
      });
      if (removed.length) {
        await db.update('buildings', { id: b.id }, { facts, version: (b.version || 1) + 1, updated_at: now.toISOString() }, { version: b.version });
        for (const f of removed) {
          await db.insert('building_changes', [{ building_id: b.id, at: now.toISOString(), field: f, old_value: null, new_value: null, note: NOTE_UNDO, asked_by: 'Helper' }]);
        }
        result.restored.buildings++;
      }
      log({ op: 'building', state: 'done', id: b.id, key: l.key, removed });
    } catch (e) {
      log({ op: 'building', state: 'failed', id: l.id, key: l.key, error: e.message });
      result.failed.push({ building: l.label || l.key, error: e.message });
    }
  }
  say('Undone: ' + result.restored.deals + ' units, ' + result.restored.buildings + ' buildings' + (result.failed.length ? ', ' + result.failed.length + ' FAILED (see the log)' : '') + '. Log: ' + logFile);
  return result;
}

/* ---------------- the command line ---------------- */

const USAGE = [
  'node helper/facts-home.js [--out <dir>]                        (the dry run: writes the plan, changes nothing)',
  'node helper/facts-home.js --apply <plan.json> [--out <dir>]    (back up and stop the helper first)',
  'node helper/facts-home.js --undo <log.jsonl> [--out <dir>]     (stop the helper first)'
].join('\n');

function realDb() {
  const { loadConfig } = require('./config.js');
  const db = require('./supabase.js').createClient(loadConfig());
  if (!db.ready()) throw new Error('The helper has no database sign-in yet.');
  return db;
}

async function main(argv) {
  const a = argv.slice();
  const arg = k => { const i = a.indexOf(k); return i === -1 ? null : a[i + 1]; };
  const out = arg('--out') || BF.MAIN_EXPORTS;
  if (a.indexOf('--help') !== -1) { console.log(USAGE); return null; }
  if (a.indexOf('--undo') !== -1) {
    const f = arg('--undo');
    if (!f || /^--/.test(f)) throw new Error('Say which log: --undo <facts-home-log-….jsonl>.');
    return undo({ db: realDb(), logFile: f, out });
  }
  if (a.indexOf('--apply') !== -1) {
    const f = arg('--apply');
    if (!f || /^--/.test(f)) throw new Error('Say which plan: --apply <plan.json>.\n' + BACK_UP);
    return applyPlan({ db: realDb(), plan: readPlanFile(f), out });
  }
  return dryRun({ db: realDb(), out });
}

if (require.main === module) {
  main(process.argv.slice(2)).then(r => { if (r && r.failed && r.failed.length) process.exit(1); }, e => { console.log(e.message); process.exit(1); });
}

module.exports = { buildPlan, dryRun, applyPlan, undo, readPlanFile, planReport, signature, gather, BACK_UP, USAGE };
