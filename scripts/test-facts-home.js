/* ============================================================
   Tests for the facts-home tool (helper/facts-home.js, stage 5 Task 7): today's cheat-sheet facts
   move up from the deals to their buildings, and a hand-typed value on a read-only fact is cleared.
   Dry run, apply and undo, against an in-memory fake of the helper's database client. Made-up
   buildings, deals and facts only (the repo is public); never the real database, never the network.

   Plain Node:  node scripts/test-facts-home.js
   ============================================================ */
'use strict';

process.env.GVC_HELPER_HOME = require('fs').mkdtempSync(require('path').join(require('os').tmpdir(), 'gvc-fh-home-'));
const fs = require('fs'), path = require('path'), os = require('os');
globalThis.fetch = async () => { throw new Error('a real fetch was made'); };
const FH = require('../helper/facts-home.js');
const F = require('../assets/js/job-facts.js');
const MAP = require('../assets/js/asana-map.js');
const R = require('../helper/weekly-report.js');
const { TABLES } = require('../helper/backup.js');

let pass = 0;
const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}
const copy = x => JSON.parse(JSON.stringify(x));
const canon = x => JSON.stringify(x, (k, v) => v && typeof v === 'object' && !Array.isArray(v) ? Object.keys(v).sort().reduce((o, key) => { o[key] = v[key]; return o; }, {}) : v);
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-fh-'));

/* ---------- an in-memory database with the helper client's shape ----------
   properties bump their version on every update (the stamp trigger); buildings do not (0025), so the
   tool must set the version itself, as the real table needs. */
/* Postgres jsonb hands an object back with its keys sorted shorter-first, then alphabetically */
const jsonb = x => Array.isArray(x) ? x.map(jsonb) : x && typeof x === 'object'
  ? Object.keys(x).sort((p, q) => p.length - q.length || (p < q ? -1 : 1)).reduce((r, k) => { r[k] = jsonb(x[k]); return r; }, {}) : x;
class ConflictError extends Error { constructor(t) { super('conflict ' + t); this.name = 'ConflictError'; } }
const TBL = ['properties', 'places', 'buildings', 'changes', 'building_changes', 'asana_writes'];
function fakeDb(seed, o) {
  const T = {};
  TBL.forEach(t => { T[t] = []; });
  Object.keys(seed).forEach(k => { T[k] = copy(seed[k]); });
  let n = 0;
  const matches = (row, m) => Object.keys(m || {}).every(k => String(row[k]) === String(m[k]));
  const db = {
    T, writes: [], failUpdate: null,
    ready: () => true,
    select: async (t, m) => T[t].filter(r => matches(r, m)).map(r => o && o.jsonb ? jsonb(r) : copy(r)),
    insert: async (t, rows) => {
      if (o && o.readOnly) throw new Error('a read-only run wrote: insert ' + t);
      db.writes.push(['insert', t]);
      return [].concat(rows).map(r => { const x = Object.assign({ id: t + '-' + (++n) }, copy(r)); T[t].push(x); return copy(x); });
    },
    update: async (t, m, patch, opts) => {
      if (o && o.readOnly) throw new Error('a read-only run wrote: update ' + t);
      if (db.failUpdate && db.failUpdate(t, m)) throw new Error('update ' + t + ' failed');
      db.writes.push(['update', t]);
      const hits = T[t].filter(r => matches(r, m) && (!opts || opts.version === undefined || r.version === opts.version));
      if (opts && opts.version !== undefined && !hits.length) throw new ConflictError(t);
      hits.forEach(r => { Object.assign(r, copy(patch)); if (t === 'properties') r.version++; });
      return hits.map(copy);
    }
  };
  return db;
}

/* ---------- made-up data ---------- */
const rec = (v, src) => ({ value: v, source: src || 'legacy', bySource: { [src || 'legacy']: v } });
const THE_32 = F.BUILDING_FACTS;
let dealN = 0;
function deal(slug, market, placeId, core, extra) {
  return Object.assign({ id: 'd-' + slug, slug, label: slug, market, place_id: placeId, version: 1, stage: 'Live', core: core || {} }, extra || {});
}
const PLACES = [
  { id: 'pl-a1', building_id: 'b-alder', market: 'NYC', key: 'NYC|1 alder|1a' },
  { id: 'pl-a2', building_id: 'b-alder', market: 'NYC', key: 'NYC|1 alder|2b' },
  { id: 'pl-b1', building_id: 'b-birch', market: 'NYC', key: 'NYC|2 birch|3c' },
  { id: 'pl-b2', building_id: 'b-birch', market: 'NYC', key: 'NYC|2 birch|4d' },
  { id: 'pl-c1', building_id: 'b-cedar', market: 'NYC', key: 'NYC|3 cedar|5e' },
  { id: 'pl-c2', building_id: 'b-cedar', market: 'NYC', key: 'NYC|3 cedar|6f' },
  { id: 'pl-nb', building_id: null, market: 'NYC', key: 'NYC|9 loose|1' },
  { id: 'pl-nj', building_id: null, market: 'NJ', key: 'NJ|5 pine|' }
];
const BUILDINGS = [
  { id: 'b-alder', key: 'NYC|1 alder', label: 'Alder House', market: 'NYC', facts: {}, version: 3 },
  { id: 'b-birch', key: 'NYC|2 birch', label: 'Birch Tower', market: 'NYC', facts: {}, version: 1 },
  { id: 'b-cedar', key: 'NYC|3 cedar', label: 'Cedar Court', market: 'NYC', facts: { gifting: { value: 'Allowed' } }, version: 2 },
  { id: 'b-empty', key: 'NYC|8 empty', label: 'Empty Hall', market: 'NYC', facts: {}, version: 1 }
];
const ELL = (v) => ({ value: v, source: 'DE', bySource: { DE: v } });
const withMatt = (matt, other, otherSrc) => {
  const by = {}; if (other !== undefined) by[otherSrc] = other; by.Matt = matt;
  return { value: matt, source: 'Matt', bySource: by };
};

function seed() {
  const props = [
    // Alder: pet policy on one deal only, board interview identical on both (a "move"), notes differ (a question)
    deal('alder-1a', 'NYC', 'pl-a1', { address: '1 Alder', petPolicy: 'Cats only', boardInterview: 'Yes', buildingNotes: 'Front desk', beds: 2,
      facts: { petPolicy: rec('Cats only', 'legacy'), boardInterview: rec('Yes', 'form'), buildingNotes: rec('Front desk', 'form') } }),
    deal('alder-2b', 'NYC', 'pl-a2', { address: '1 Alder', boardInterview: 'Yes ', buildingNotes: 'Doorman', petPolicy: '',
      facts: { boardInterview: rec('Yes', 'form'), buildingNotes: rec('Doorman', 'form') } }),
    // Birch: money-ish facts, the same number as text on one deal; an empty value; sqft hand values
    deal('birch-3c', 'NYC', 'pl-b1', { address: '2 Birch', amenityFee: 125, storage: '', washerDryer: 'In unit', sqft: 900,
      facts: { amenityFee: rec(125, 'form'), washerDryer: rec('In unit', 'form'), sqft: withMatt(900, 880, 'Asana') } }),
    deal('birch-4d', 'NYC', 'pl-b2', { address: '2 Birch', amenityFee: '125', beds: 3, baths: 2, sqft: 1100,
      facts: { amenityFee: rec('125', 'form'), beds: withMatt(3, 2, 'DE'), baths: withMatt(2, 1, 'Asana'), sqft: withMatt(1100, 1000, 'DE') } }),
    // Cedar: the building already holds gifting 'Allowed': a deal with the same value loses its copy, a different one is an override
    deal('cedar-5e', 'NYC', 'pl-c1', { address: '3 Cedar', gifting: 'Allowed', keys: 'Two sets', facts: { gifting: rec('Allowed', 'form'), keys: rec('Two sets', 'form') },
      sqft: 700 }),
    deal('cedar-6f', 'NYC', 'pl-c2', { address: '3 Cedar', gifting: 'Never', facts: { gifting: rec('Never', 'form') } }),
    // no place, and a place with no building (listed, skipped)
    deal('loose-no-place', 'NYC', null, { address: '9 Loose', petPolicy: 'No pets', facts: { petPolicy: rec('No pets', 'form') } }),
    deal('loose-no-bldg', 'NYC', 'pl-nb', { address: '9 Loose', storage: 'Cage 4', facts: { storage: rec('Cage 4', 'form') } }),
    // NJ: holds a cheat-sheet fact, never touched; and a Matt sq ft that DOES clear (read-only is not per market)
    deal('nj-pine', 'NJ', 'pl-nj', { address: '5 Pine', petPolicy: 'Dogs ok', sqft: 2000, facts: { petPolicy: rec('Dogs ok', 'form'), sqft: withMatt(2000, 1900, 'Asana') } }),
    // a Matt sq ft that is the only source: cleared, core left, "nothing behind it"
    deal('lonely', 'NYC', 'pl-a1', { address: '1 Alder', sqft: 640, facts: { sqft: { value: 640, source: 'Matt', bySource: { Matt: 640 } }, price: rec(1000000, 'Asana') } })
  ];
  // an extra deal in Alder that agrees with nothing (no cheat-sheet facts): untouched
  props.push(deal('quiet', 'NYC', 'pl-a2', { address: '1 Alder', beds: 1, facts: { beds: ELL(1) } }));
  // an Elliman DE-0 sq ft with a Matt entry and an Asana entry
  props.push(deal('de-zero', 'NYC', 'pl-b2', { address: '2 Birch', sqft: 777,
    facts: { sqft: { value: 777, source: 'Matt', bySource: { DE: 0, Asana: 760, Matt: 777 } } } }));
  return { properties: props, places: PLACES, buildings: BUILDINGS };
}

const NOW = new Date('2026-12-11T15:00:00Z');
const noHelper = async () => false;
const SEVEN = F.READONLY;

(async () => {
  /* ================= the lists ================= */
  check('there are 32 building facts and 7 read-only facts (the 32 include totalShares, buildingTaxBase and taxYear)', [THE_32.length, SEVEN.length, ['totalShares', 'buildingTaxBase', 'taxYear'].every(n => THE_32.includes(n))], [32, 7, true]);
  check('backup.js copies building_changes too (it comes before buildings in the list)', [TABLES.includes('building_changes'), TABLES.includes('buildings')], [true, true]);

  /* ================= the dry run ================= */
  const db = fakeDb(seed(), { readOnly: true });
  const out = tmp();
  const say = [];
  const dry = await FH.dryRun({ db, out, now: NOW, say: m => say.push(m) });
  const plan = JSON.parse(fs.readFileSync(dry.json, 'utf8'));
  check('dry run: read only (a write would have thrown) and two dated files in the output folder, md and json',
    [fs.readdirSync(out).sort().map(f => f.replace(/\d{6}/, 'HHMMSS'))], [['facts-home-plan-2026-12-11-HHMMSS.json', 'facts-home-plan-2026-12-11-HHMMSS.md']]);
  check('dry run: the plan is the returned plan', plan.buildings.length, dry.plan.buildings.length);
  const bOf = id => plan.buildings.find(b => b.id === id);
  const moveOf = (b, f) => (b.moves || []).find(m => m.fact === f);
  check('dry run: only buildings with something to move or ask appear', plan.buildings.map(b => b.id).sort(), ['b-alder', 'b-birch', 'b-cedar']);

  const alder = bOf('b-alder');
  check('moves: a fact held by one deal moves (its record kept, movedFrom, movedOn)', [moveOf(alder, 'petPolicy').record.value, moveOf(alder, 'petPolicy').record.source, moveOf(alder, 'petPolicy').record.movedFrom, moveOf(alder, 'petPolicy').record.movedOn],
    ['Cats only', 'legacy', 'alder-1a', '2026-12-11']);
  check('moves: an empty value on another deal is ignored (it is not a holder)', moveOf(alder, 'petPolicy').deals.map(d => d.slug), ['alder-1a']);
  check('moves: several deals with the same value (text with a trailing space) move once, both leave', [moveOf(alder, 'boardInterview').record.value, moveOf(alder, 'boardInterview').deals.map(d => d.slug).sort()], ['Yes', ['alder-1a', 'alder-2b']]);
  check('moves: movedFrom names every deal the value came from', moveOf(alder, 'boardInterview').record.movedFrom, 'alder-1a, alder-2b');
  check('questions: several deals with different values: nothing moves for it, listed as a question', [moveOf(alder, 'buildingNotes') || null, alder.questions.map(q => q.fact), alder.questions[0].values.map(v => v.slug + '=' + v.value)],
    [null, ['buildingNotes'], ['alder-1a=Front desk', 'alder-2b=Doorman']]);
  const birch = bOf('b-birch');
  check('moves: 125 and "125" are one value', [moveOf(birch, 'amenityFee').deals.length, moveOf(birch, 'amenityFee').record.value], [2, 125]);
  check('moves: an empty storage value moves nothing', !!moveOf(birch, 'storage'), false);
  const cedar = bOf('b-cedar');
  check('building already holds a value: a deal with the same value loses its copy, a different one stays as an override, nothing is a question',
    [moveOf(cedar, 'gifting').already, moveOf(cedar, 'gifting').deals.map(d => d.slug), cedar.questions], [true, ['cedar-5e'], []]);
  check('moves: keys moves from the one deal that holds it', moveOf(cedar, 'keys').deals.map(d => d.slug), ['cedar-5e']);
  check('skipped: a deal with no place and a deal whose place has no building (an NJ one too: decided from the row) are listed with the reason; a quiet deal is not',
    plan.skipped.map(s => s.slug + ':' + s.reason).sort(), ['loose-no-bldg:its place has no building', 'loose-no-place:it has no place', 'nj-pine:its place has no building']);
  check('no building holding nothing and no deal in it appears', plan.buildings.some(b => b.id === 'b-empty'), false);

  /* read-only hand values */
  const clearOf = slug => (plan.clears || []).find(c => c.slug === slug);
  const keysOf = slug => (clearOf(slug) ? clearOf(slug).facts.map(f => f.fact).sort() : null);
  check('clears: the live-like deal (beds, baths and sq ft by hand) lists all three, with the value now shown', [keysOf('birch-4d'), clearOf('birch-4d').facts.map(f => f.fact + '=' + f.shownAfter).sort()],
    [['baths', 'beds', 'sqft'], ['baths=1', 'beds=2', 'sqft=1000']]);
  check('clears: single sq ft deals are listed (in NJ too: read-only is not per market)', [keysOf('birch-3c'), keysOf('nj-pine'), keysOf('de-zero')], [['sqft'], ['sqft'], ['sqft']]);
  check('clears: a deal whose Elliman sq ft is a blank 0 shows the Asana value after the clear', clearOf('de-zero').facts[0].shownAfter, 760);
  check('clears: a Matt entry that is the only source is listed as "nothing behind it"', [clearOf('lonely').facts[0].nothingBehind, clearOf('birch-3c').facts[0].nothingBehind], [true, false]);
  check('clears: a deal with no Matt entry is not listed', [!!clearOf('alder-1a'), !!clearOf('quiet'), !!clearOf('cedar-5e')], [false, false, false]);
  check('clears: the counts: the live-like case (beds, baths, sq ft on one deal, sq ft on two more) plus two extra cases', [plan.totals.clearDeals, plan.totals.clearValues], [5, 7]);
  const mdText = fs.readFileSync(dry.md, 'utf8');
  check('the md names the buildings, a question, a skipped deal and "nothing behind it"', [/Alder House/.test(mdText), /buildingNotes|Building notes/.test(mdText), /loose-no-place/.test(mdText), /nothing behind it/i.test(mdText), /\bDE\b/.test(mdText)], [true, true, true, true, false]);

  /* ================= apply ================= */
  const before = fakeDb(seed());
  const adb = fakeDb(seed());
  let err = '';
  await FH.applyPlan({ db: adb, plan: null, out: tmp(), now: NOW, helperUp: noHelper, say() {} }).catch(e => { err = e.message; });
  check('apply: refuses without a plan', /Say which plan/.test(err), true);
  const msgs = [];
  err = '';
  await FH.applyPlan({ db: adb, plan, out: tmp(), now: NOW, helperUp: async () => true, say: m => msgs.push(m) }).catch(e => { err = e.message; });
  check('apply: says to back up first and refuses while the helper is running, writing nothing', [msgs.some(m => /node helper\/backup\.js/.test(m)), /helper is running/.test(err), adb.writes], [true, true, []]);
  // the database moved since the dry run: refuse
  const moved = fakeDb(seed());
  moved.T.properties.find(p => p.slug === 'alder-1a').core.petPolicy = 'Changed';
  moved.T.properties.find(p => p.slug === 'alder-1a').core.facts.petPolicy = rec('Changed', 'form');
  err = '';
  await FH.applyPlan({ db: moved, plan, out: tmp(), now: NOW, helperUp: noHelper, say() {} }).catch(e => { err = e.message; });
  check('apply: refuses a plan the database has moved on from (run the dry run again), writing nothing', [/dry run again/i.test(err), moved.writes], [true, []]);

  const logDir = tmp();
  const done = await FH.applyPlan({ db: adb, plan, out: logDir, now: NOW, helperUp: noHelper, say() {} });
  const P = s => adb.T.properties.find(p => p.slug === s), B = id => adb.T.buildings.find(b => b.id === id);
  check('apply: the log is a dated .jsonl in the output folder', [path.basename(done.logFile).replace(/\d{6}/, 'HHMMSS'), fs.readdirSync(logDir)], ['facts-home-log-2026-12-11-HHMMSS.jsonl', [path.basename(done.logFile)]]);
  check('apply: nothing failed', [done.failed, done.applied.deals, done.applied.buildings], [[], 8, 3]);
  check('building holds the fact, its record kept with movedFrom and movedOn', [B('b-alder').facts.petPolicy.value, B('b-alder').facts.petPolicy.source, B('b-alder').facts.petPolicy.movedFrom, B('b-alder').facts.petPolicy.movedOn, B('b-alder').facts.boardInterview.value],
    ['Cats only', 'legacy', 'alder-1a', '2026-12-11', 'Yes']);
  check('the identical copies are gone from the deals (core and core.facts)', [P('alder-1a').core.petPolicy, P('alder-1a').core.facts.petPolicy, P('alder-1a').core.boardInterview, P('alder-2b').core.boardInterview, P('alder-2b').core.facts.boardInterview],
    [undefined, undefined, undefined, undefined, undefined]);
  check('a question fact stays on both deals', [P('alder-1a').core.buildingNotes, P('alder-2b').core.buildingNotes, !!B('b-alder').facts.buildingNotes], ['Front desk', 'Doorman', false]);
  check('an existing building value is untouched; the same-value copy is removed; a different one stays an override', [B('b-cedar').facts.gifting, P('cedar-5e').core.gifting, P('cedar-6f').core.gifting, P('cedar-6f').core.facts.gifting.value],
    [{ value: 'Allowed' }, undefined, 'Never', 'Never']);
  check('other core keys are untouched', [P('alder-1a').core.address, P('alder-1a').core.beds], ['1 Alder', 2]);
  check('NJ is never touched for building facts and the loose deals keep theirs', [P('nj-pine').core.petPolicy, P('loose-no-place').core.petPolicy, P('loose-no-bldg').core.storage], ['Dogs ok', 'No pets', 'Cage 4']);
  check('the showing of a unit now reads the building (shown() inherits it)', F.shown(P('alder-2b').core, { building: B('b-alder') }).find(e => e.name === 'petPolicy').value, 'Cats only');

  // read-only hand values
  check('clear: no Matt entry is left on any of the seven, anywhere', adb.T.properties.some(p => SEVEN.some(k => p.core.facts && p.core.facts[k] && p.core.facts[k].bySource && 'Matt' in p.core.facts[k].bySource)), false);
  check('clear: core[k] is the value shown(), not the stale Matt one (sq ft 900 -> Asana 880; beds 3 -> Elliman 2)', [P('birch-3c').core.sqft, P('birch-4d').core.beds, P('birch-4d').core.baths, P('birch-4d').core.sqft], [880, 2, 1, 1000]);
  check('clear: the record keeps its other entries', [P('birch-4d').core.facts.beds, P('birch-3c').core.facts.sqft], [{ value: 2, source: 'DE', bySource: { DE: 2 } }, { value: 880, source: 'Asana', bySource: { Asana: 880 } }]);
  check('clear: DE 0 sq ft with a Matt and an Asana entry: core.sqft is the Asana value (the Elliman 0 is never shown)', [P('de-zero').core.sqft, P('de-zero').core.facts.sqft.bySource], [760, { DE: 0, Asana: 760 }]);
  check('clear: a Matt entry that is the only source: entry gone, core left as it is, other facts kept', [P('lonely').core.sqft, P('lonely').core.facts.sqft, !!P('lonely').core.facts.price], [640, undefined, true]);
  check('clear: NJ deal cleared too', [P('nj-pine').core.sqft, P('nj-pine').core.facts.sqft.value], [1900, 1900]);

  // the change log
  const ch = adb.T.changes;
  check('one changes row per touched deal, source Helper, field buildingFacts or readonly-clear, a note', [ch.length, ch.every(c => c.source === 'Helper'), ch.every(c => c.field === 'buildingFacts' || c.field === 'readonly-clear'), ch.every(c => c.note)], [8, true, true, true]);
  const cOf = slug => ch.find(c => c.property_id === 'd-' + slug);
  check('the note says how many facts the building holds now', [cOf('alder-1a').note, cOf('alder-1a').field, cOf('cedar-5e').note], ['2 facts now held by Alder House', 'buildingFacts', '2 facts now held by Cedar Court']);
  check('a deal that only had hand values cleared says so', [cOf('nj-pine').field, /read-only|hand/.test(cOf('nj-pine').note)], ['readonly-clear', true]);
  check('building_changes: a row per fact moved, written by the helper', [adb.T.building_changes.length > 0, adb.T.building_changes.every(r => r.asked_by === 'Helper' && r.building_id)], [true, true]);
  check('nothing to Asana: no asana_writes row, and a Helper change never queues one (the queue trigger needs source Matt)', [adb.T.asana_writes.length, ch.some(c => c.source === 'Matt')], [0, false]);
  // the weekly report keeps its own whitelist: these rows never reach it
  const rep = R.build({ properties: adb.T.properties.map(p => Object.assign({}, p, { match: { list: [] } })), changes: ch.map(c => Object.assign({}, c, { at: '2026-12-09T15:00:00Z' })) }, { today: '2026-12-10' });
  check('the Sunday report shows none of these changes', [/facts now held|hand-typed|read-only/i.test(rep.html)], [false]);

  // versions
  check('building version: every edited building went up by one and updated_at changed; an untouched one did not', [B('b-alder').version, B('b-birch').version, B('b-cedar').version, B('b-empty').version, B('b-alder').updated_at], [4, 2, 3, 1, NOW.toISOString()]);
  let stale = '';
  await adb.update('buildings', { id: 'b-alder' }, { facts: {} }, { version: 3 }).catch(e => { stale = e.name; });
  check('a page that held the old building version meets a conflict on its next save', stale, 'ConflictError');

  // twice: nothing
  const again = await FH.dryRun({ db: adb, out: tmp(), now: NOW, say() {} });
  check('running it twice moves nothing the second time (no moves, no clears; the one question is still asked)', [again.plan.buildings.filter(b => b.moves.length).length, again.plan.clears.length, again.plan.totals.questions], [0, 0, 1]);
  const writesBefore = adb.writes.length;
  const second = await FH.applyPlan({ db: adb, plan: again.plan, out: tmp(), now: NOW, helperUp: noHelper, say() {} }).catch(e => e);
  check('applying the empty plan writes nothing', [second.applied && second.applied.deals, adb.writes.length], [0, writesBefore]);

  /* ================= undo ================= */
  const undoDir = tmp();
  err = '';
  await FH.undo({ db: adb, logFile: done.logFile, out: undoDir, now: NOW, helperUp: async () => true, say() {} }).catch(e => { err = e.message; });
  check('undo: refuses while the helper is running', /helper is running/.test(err), true);
  const un = await FH.undo({ db: adb, logFile: done.logFile, out: undoDir, now: NOW, helperUp: noHelper, say() {} });
  check('undo: nothing failed, and its own dated log is written, the apply log untouched', [un.failed, path.basename(un.logFile).replace(/\d{6}/, 'HHMMSS')], [[], 'facts-home-undo-2026-12-11-HHMMSS.jsonl']);
  const sameCore = (slug) => check('undo: ' + slug + ' core is back exactly', canon(P(slug).core), canon(before.T.properties.find(p => p.slug === slug).core));
  before.T.properties.map(p => p.slug).forEach(sameCore);
  check('undo: the buildings hold only what they held (a key the tool set is removed, one it did not is kept)', adb.T.buildings.map(b => b.facts), before.T.buildings.map(b => b.facts));
  check('undo: every building it edited got a new version again', [B('b-alder').version, B('b-birch').version, B('b-cedar').version, B('b-empty').version], [5, 3, 4, 1]);
  check('undo: it also leaves a changes row per deal (put back)', [adb.T.changes.length, adb.T.changes.filter(c => /undo|put back/i.test(c.note)).length], [16, 8]);

  // a building fact edited on the page after apply: undo keeps that edit and says so
  const edb = fakeDb(seed());
  const eplan = (await FH.dryRun({ db: edb, out: tmp(), now: NOW, say() {} })).plan;
  const eapply = await FH.applyPlan({ db: edb, plan: eplan, out: tmp(), now: NOW, helperUp: noHelper, say() {} });
  const eb = edb.T.buildings.find(b => b.id === 'b-alder');
  eb.facts.petPolicy = { value: 'Edited on the page', source: 'Matt', bySource: { Matt: 'Edited on the page' } }; eb.version++;
  const emsg = [];
  const eun = await FH.undo({ db: edb, logFile: eapply.logFile, out: tmp(), now: NOW, helperUp: noHelper, say: m => emsg.push(m) });
  check('undo: a building fact changed since is kept, and said', [edb.T.buildings.find(b => b.id === 'b-alder').facts.petPolicy.value, emsg.some(m => /petPolicy/.test(m)), eun.failed], ['Edited on the page', true, []]);
  check('undo: its other keys on that building still came out', [!!edb.T.buildings.find(b => b.id === 'b-alder').facts.boardInterview, edb.T.properties.find(p => p.slug === 'alder-1a').core.petPolicy], [false, 'Cats only']);

  // a deal that changed after apply: undo puts back only the keys it touched
  const fdb = fakeDb(seed());
  const fplan = (await FH.dryRun({ db: fdb, out: tmp(), now: NOW, say() {} })).plan;
  const fapply = await FH.applyPlan({ db: fdb, plan: fplan, out: tmp(), now: NOW, helperUp: noHelper, say() {} });
  fdb.T.properties.find(p => p.slug === 'alder-1a').core.beds = 4;
  await FH.undo({ db: fdb, logFile: fapply.logFile, out: tmp(), now: NOW, helperUp: noHelper, say() {} });
  check('undo: a later change to another key of a deal survives', [fdb.T.properties.find(p => p.slug === 'alder-1a').core.beds, fdb.T.properties.find(p => p.slug === 'alder-1a').core.petPolicy], [4, 'Cats only']);

  // a failure on one deal does not stop the rest, and is reported
  const gdb = fakeDb(seed());
  const gplan = (await FH.dryRun({ db: gdb, out: tmp(), now: NOW, say() {} })).plan;
  gdb.failUpdate = (t, m) => t === 'properties' && m.id === 'd-birch-3c';
  const gapply = await FH.applyPlan({ db: gdb, plan: gplan, out: tmp(), now: NOW, helperUp: noHelper, say() {} });
  check('apply: a deal that fails is reported and the rest still go through', [gapply.failed.map(f => f.slug), gapply.applied.deals, gdb.T.properties.find(p => p.slug === 'birch-4d').core.facts.beds.source], [['birch-3c'], 7, 'DE']);
  gdb.failUpdate = null;
  const gun = await FH.undo({ db: gdb, logFile: gapply.logFile, out: tmp(), now: NOW, helperUp: noHelper, say() {} });
  check('undo: only what the log says was done is put back', [gun.failed, gdb.T.properties.map(p => canon(p.core)).join() === fakeDb(seed()).T.properties.map(p => canon(p.core)).join()], [[], true]);

  // the real database reorders jsonb keys: undo must still recognise what it wrote
  const jdb = fakeDb(seed(), { jsonb: true });
  const jplan = (await FH.dryRun({ db: jdb, out: tmp(), now: NOW, say() {} })).plan;
  const japply = await FH.applyPlan({ db: jdb, plan: jplan, out: tmp(), now: NOW, helperUp: noHelper, say() {} });
  const jun = await FH.undo({ db: jdb, logFile: japply.logFile, out: tmp(), now: NOW, helperUp: noHelper, say() {} });
  check('undo: buildings come back empty even when the database returns keys reordered', [jun.failed, jdb.T.buildings.map(b => Object.keys(b.facts))], [[], [[], [], ['gifting'], []]]);
  check('undo: deals are back exactly with reordered keys too', before.T.properties.map(p => canon(jdb.T.properties.find(q => q.slug === p.slug).core)), before.T.properties.map(p => canon(p.core)));

  // a deal key edited after the apply stays, and is said; the untouched key still goes back
  const kdb = fakeDb(seed());
  const kplan = (await FH.dryRun({ db: kdb, out: tmp(), now: NOW, say() {} })).plan;
  const kapply = await FH.applyPlan({ db: kdb, plan: kplan, out: tmp(), now: NOW, helperUp: noHelper, say() {} });
  const kd = kdb.T.properties.find(p => p.slug === 'alder-1a');
  kd.core.petPolicy = 'Edited since'; kd.core.facts.petPolicy = { value: 'Edited since', source: 'Matt', bySource: { Matt: 'Edited since' } };
  const kmsg = [];
  const kun = await FH.undo({ db: kdb, logFile: kapply.logFile, out: tmp(), now: NOW, helperUp: noHelper, say: m => kmsg.push(m) });
  const kd2 = kdb.T.properties.find(p => p.slug === 'alder-1a');
  check('undo: a deal key edited since is kept and said; its other moved keys still go back',
    [kd2.core.petPolicy, kmsg.some(m => /petPolicy.*alder-1a|alder-1a.*petPolicy/.test(m)), kd2.core.boardInterview, kun.failed], ['Edited since', true, 'Yes', []]);

  // a building is decided from the row, not the market: a null-market unit in a building moves; one with no building is skipped
  const nseed = seed();
  nseed.properties.push(deal('nomarket-in', null, 'pl-a2', { address: '1 Alder', petPolicy: 'Cats only', facts: { petPolicy: rec('Cats only', 'legacy') } }));
  nseed.properties.push(deal('nomarket-out', null, 'pl-nb', { address: '9 Loose', storage: 'Cage 9', facts: { storage: rec('Cage 9', 'form') } }));
  const nplan = (await FH.dryRun({ db: fakeDb(nseed, { readOnly: true }), out: tmp(), now: NOW, say() {} })).plan;
  const nAlder = nplan.buildings.find(b => b.id === 'b-alder');
  check('null market: a unit with a building is moved up', nAlder.moves.find(m => m.fact === 'petPolicy').deals.map(d => d.slug).sort(), ['alder-1a', 'nomarket-in']);
  check('null market: a unit with no building is listed under skipped', nplan.skipped.some(s => s.slug === 'nomarket-out' && s.reason === 'its place has no building'), true);

  /* ================= decision 40: not editable in Asana ================= */
  const factsOfSrc = MAP.factsOf.toString();
  const quoted = (factsOfSrc.match(/'([A-Za-z]+)'/g) || []).map(s => s.slice(1, -1));
  check('Not Asana: no 32 building fact is read by factsOf', THE_32.filter(f => quoted.indexOf(f) !== -1), []);
  const sql = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'migrations', '0028_sync_source_of_truth.sql'), 'utf8');
  const fn = /function public\.asana_field_of[\s\S]*?\$\$;/.exec(sql)[0];
  const written = (fn.match(/when '([A-Za-z]+)'/g) || []).map(s => s.replace(/when '|'/g, ''));
  check('Not Asana: asana_field_of writes some field, and none of the 32', [written.length > 0, THE_32.filter(f => written.indexOf(f) !== -1)], [true, []]);

  failures.forEach(f => console.log('FAIL ' + f));
  console.log(pass + ' passed, ' + failures.length + ' failed');
  process.exit(failures.length ? 1 : 0);
})().catch(e => { console.log('FAIL (threw) ' + (e && e.stack || e)); process.exit(1); });
