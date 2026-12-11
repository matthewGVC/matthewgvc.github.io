/* ============================================================
   THE HISTORY IMPORT (stage 4, decision 31): the past list-side Asana tasks that never became deals
   come in as archived deals, each with its closing date, beds, baths, type, and Elliman's close price
   where Elliman has one. Nothing is changed until Matt ticks a line of the plan and --apply is asked for.

     node helper/history-import.js [--out <dir>]
         the DRY RUN (the default): reads the database, G:\\Shared drives and, for an Off market task's
         created date only, Asana (read only). Writes nothing but <out>/history-import-plan-<date>-<time>.md
         (Matt ticks it) and .json beside it. Default <out>: the main checkout's exports\\.
     node helper/history-import.js --apply <plan.md|plan.json> [--out <dir>]
         only with a plan that has ticked lines, only while the helper is stopped. BACK UP FIRST:
         node helper/backup.js. Each ticked line becomes a deal; writes <out>/history-import-log-<date>-<time>.jsonl.
     node helper/history-import.js --undo-sql <log> [--out <dir>]
         writes <out>/history-import-undo-<date>-<time>.sql for the owner to run (Supabase SQL editor or MCP,
         on Matt's OK): the helper's login can't delete a deal (changes.property_id is on delete restrict).

   Which tasks: asana_tasks listing tasks that are GVC's (asana-map isGvcListing: List Side, List (Direct),
   Direct, Both Sides, Landlord), linked to nothing, whose stage is Sold, Rented or Off market. Left out, and listed:
   a task that left Pitch for the Graveyard (a lost pitch, never a listing, D55). Shown for Matt to keep or
   drop: the old long-name Graveyard imports (Off market, created before 2026: asana_tasks has no created
   date, so the dry run reads it from Asana, one GET each). Questions, never applied: a name the rule can't
   read, no street, no market, no date at all, a place that already has the same deal (a duplicate), an
   Elliman row that more than one task or deal wants.

   Each deal is its own insert (not apply.js's createListing, which is for new deals): slug, label (the
   task's name), kind, market, milestones, the Asana snapshot, units, core (address, unit, city, agents,
   every Asana fact written with its record, so the first Asana sync finds nothing to change), created_at =
   the closing date (never today's, so a past deal is never its place's newest), place_id, no folder
   copied, no development house, no facts inherited. Stage as Asana has it, stage_source Asana, side list,
   core.history = true (match-check, buildJobs and the name fix read it). A Sold or Rented task with no
   Closing Date gets its close day, the day the history shows the move into its closed status, as
   core.closeDate (so does an Off market one: its off-market day).

   Elliman's price: a de_listings row is used only when it is on the transactions feed, Sold or Rented,
   its street and unit match, its kind agrees, it is the only such row, it has no property_id and no deal
   holds its de_listing_id. Then the deal gets core.closePrice, de_listing_id, the Elliman facts at
   Elliman's rank, the de snapshot, de_status, de_stage, listingUrl and the empty fill facts, exactly as
   de/apply.js would write them (the next Elliman read finds nothing to change), and de_listings.property_id.

   The only change row: field history, source Helper, "From Asana's past listings" (not stage, not field-less:
   the weekly report keeps those). Nothing on Drive is created, moved or renamed; nothing is written to Asana
   and no comment is posted. Two things follow from existing code and are listed for Matt in the plan: the
   Asana name fix (decision 13) may rename a past task to its place's name (the name alone, no comment), and
   Drive-follow, when it is on, renames that deal's linked folder to match.
   ============================================================ */
'use strict';

const fs = require('fs'), path = require('path');
const MAP = require('../assets/js/asana-map.js');
const N = require('../assets/js/naming.js');
const A = require('../assets/js/address-aliases.js');
const P = require('../assets/js/property-library.js');
const F = require('../assets/js/job-facts.js');
const RULES = require('../assets/js/drive-rules.js');
const L = require('./asana/link.js');
const { snapshotOf } = require('./asana/apply.js');
const { findPlace, findOrMakePlace, keyOfCore } = require('./place-store.js');
const { planFixes } = require('./asana-name-fix.js');
const DE = require('./de/apply.js');
const { mapStage } = require('./de/status.js');
const BF = require('./backfill.js');
const W = require('../assets/js/place-folder.js');
const T = require('./backfill/plan-tree.js');
const S = require('./backfill/snapshot.js');

const NOTE = "From Asana's past listings";
const CLOSED = ['Sold', 'Rented', 'Off market'];
const CLOSING_DATE = '🗓️ Closing Date', HOOD = '📍 City/Hood';
const SAFE_ID = /^[A-Za-z0-9_-]+$/;

const dayOf = v => (v ? String(v).slice(0, 10) : null);
const byAt = (a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0);
const clone = x => (x === undefined || x === null ? x : JSON.parse(JSON.stringify(x)));
const stripDeal = p => { const n = T.P.norm(p); return RULES.DEAL_FOLDER.test(T.P.last(n)) ? T.P.parent(n) : n; };
const nowOf = o => new Date(o && o.now ? (typeof o.now === 'function' ? o.now() : o.now) : Date.now());

/* ---------------- one task, read the way the sync reads it ---------------- */

/* an asana_tasks row in the shape asana-map.js and snapshotOf take */
function taskOf(row, marketOf, created) {
  return { gid: String(row.gid), name: row.name, section: row.section || null, fields: row.fields || {}, history: row.history || [],
    projectGid: row.project_gid || null, market: row.market || (marketOf && marketOf.get(String(row.project_gid))) || null,
    completed: !!row.completed_at, completedAt: row.completed_at || null, dueOn: row.due_on || null, modifiedAt: row.modified_at || null,
    createdAt: (created && created[String(row.gid)]) || null };
}

/* the day the history shows a Sold or Rented task moved into its closed status (the first day of its last
   stretch there); null when the history has no such move */
function closedMove(t) {
  const sr = (t.fields || {})['Sale/Rent'];
  const all = (t.history || []).filter(h => (h.type === 'status' || h.type === 'section') && h.at);
  const useStatus = all.some(h => h.type === 'status');
  const list = all.filter(h => h.type === (useStatus ? 'status' : 'section')).sort(byAt);
  let start = null, cur = null;
  list.forEach(h => {
    const probe = useStatus ? { name: t.name, fields: { 'Listing Status': h.to, 'Sale/Rent': sr } } : { name: t.name, section: h.to, fields: { 'Sale/Rent': sr } };
    const st = MAP.stageOf(probe).stage || null;
    if (st === 'Sold' || st === 'Rented') { if (cur !== 'Sold' && cur !== 'Rented') start = h; } else start = null;
    cur = st;
  });
  return start ? MAP.localDay(start.at) : null;
}

/* the closing date: Asana's Closing Date, else the off-market day (an Off market task) or the day the history
   shows the move into its closed status (Sold, Rented); null when none */
function closingOf(t, stage) {
  const field = dayOf((t.fields || {})[CLOSING_DATE]);
  if (field) return { on: field, how: 'Closing Date' };
  if (stage === 'Off market') {
    const m = MAP.offMarketMove(t.history || []);
    return m ? { on: m.on, how: 'off-market day' } : null;
  }
  const on = closedMove(t);
  return on ? { on, how: 'closed-status day' } : null;
}

/* the closing day a stored deal already has */
function closingOfDeal(p) {
  const cm = (p.milestones || {}).closedOn;
  return dayOf(typeof cm === 'string' ? cm : cm && cm.on) || dayOf((p.core || {}).closeDate) || null;
}

const sameCore = (a, b) => { try { return A.same(a.address, b.address) && A.unitKey(a.unit) === A.unitKey(b.unit); } catch (e) { return false; } };

/* ---------------- which tasks ---------------- */

/* the asana_tasks rows to look at, and the lost pitches left out (pure) */
function select(input) {
  const props = input.props || [];
  const held = new Set(props.map(p => p.asana_gid).filter(Boolean).map(String));
  const take = [], left = [];
  (input.tasks || []).forEach(row => {
    if (!row || (row.kind && row.kind !== 'listing') || row.property_id || row.pitch_id || held.has(String(row.gid))) return;
    const t = taskOf(row, input.marketOf, null);
    if (!MAP.isGvcListing(t)) return;
    const stage = MAP.stageOf(t).stage;
    if (CLOSED.indexOf(stage) === -1) return;
    if (stage === 'Off market') {
      const m = MAP.offMarketMove(t.history || []);
      if (m && m.before === 'Pitch') { left.push({ gid: t.gid, name: N.baseName(t.name) || t.name, why: 'Lost pitch: it left the Pitch stage for the Graveyard, so it was never a listing' }); return; }
    }
    take.push(row);
  });
  return { take, left };
}

/* ---------------- Elliman ---------------- */

/* the one Elliman transaction a past task may take the price from: { none } | { row } | { question }.
   Only a Sold or Rented task takes one, and only a row whose status says the same (an Off market task gets none).
   placeId, when the place is known: a place that already has another deal of this kind makes the row a question,
   since the row could as well be that deal's (an old sale must not take a later resale's price). */
function ellimanFor(a, kind, input, stage, placeId) {
  const props = input.props || [];
  const want = stage === 'Sold' ? 'Sold' : stage === 'Rented' ? 'Rented' : null;
  if (!want) return { none: true };
  const hits = (input.de || []).filter(d => d && d.feed === 'transactions' && d.raw && d.raw.status === want
    && (d.kind || (d.raw.status === 'Rented' ? 'rental' : 'sale')) === kind
    && a.street && d.raw.street && A.same(a.street, d.raw.street) && A.unitKey(a.unit) === A.unitKey(d.raw.unit || ''));
  if (!hits.length) return { none: true };
  if (hits.length > 1) return { question: 'More than one Elliman sale matches this address (' + hits.map(h => h.de_listing_id).join(', ') + ')' };
  const d = hits[0];
  if (d.property_id || props.some(p => p.de_listing_id && String(p.de_listing_id) === String(d.de_listing_id))) {
    return { question: 'Its Elliman sale (' + d.de_listing_id + ') already belongs to another deal' };
  }
  if (placeId && props.some(p => p.place_id === placeId && p.side !== 'buy' && p.kind === kind)) {
    return { question: 'Its place already has another ' + kind + ' deal, so the Elliman sale (' + d.de_listing_id + ') could be that one' };
  }
  return { row: d };
}

/* ---------------- the deal itself ---------------- */

/* the Elliman row written onto a core exactly as helper/de/apply.js would (so its next read changes nothing) */
function withElliman(core, d) {
  const r = Object.assign({ id: String(d.de_listing_id), feed: d.feed, kind: d.kind }, d.raw);
  let facts = core.facts || {};
  DE.DE_FACTS.forEach(k => {
    if (r[k] == null || F.deBlank(k, r[k], r.baths)) return;
    facts = F.adoptEdit(facts, k, core[k]);
    facts = F.applyFact(facts, k, 'DE', r[k]).facts;
    core[k] = facts[k].value;
  });
  if (Object.keys(facts).length) core.facts = facts;
  DE.FILL_FACTS.forEach(k => { if (!core[k] && r[k]) core[k] = r[k]; });
  if (r.listingUrl && core.listingUrl !== r.listingUrl) core.listingUrl = r.listingUrl;
  if (r.feed === 'transactions' && r.closePrice != null) core.closePrice = r.closePrice;
  if (r.feed === 'transactions' && r.closeDate && core.closeDate !== r.closeDate) core.closeDate = r.closeDate;
  let stage = null;
  try { stage = mapStage(Object.assign({}, r, { stage: undefined })); } catch (e) { stage = null; }
  return { de: DE.snapshot(r), de_status: r.status, de_stage: stage, de_listing_id: String(d.de_listing_id) };
}

/* o = { task, market, closing, createdAt, elliman (a de_listings row | null), roster, initials, now }
   → the properties row to insert, less slug, place_id and folder */
function dealOf(o) {
  const t = o.task, a = L.addrOf(t.name);
  let core = { address: a.street, unit: a.unit || '' }, facts = {};
  const f0 = MAP.factsOf(t); delete f0.kind;
  Object.keys(f0).forEach(k => { facts = F.applyFact(facts, k, 'Asana', f0[k]).facts; core[k] = facts[k].value; });
  if (a.town && !core.city && !core.neighborhood) core.city = a.town;
  core.facts = facts;
  const agents = MAP.agentsOf(t, o.initials, o.roster);
  if (agents.ids.length) core.suggestedAgentIds = agents.ids;
  if (o.closing && o.closing.how !== 'Closing Date') core.closeDate = o.closing.on;
  const kind = MAP.factsOf(t).kind || 'sale';
  const row = { label: N.baseName(t.name) || P.labelOf(core), kind, market: o.market, stage: MAP.stageOf(t).stage, stage_source: 'Asana',
    units: core.unit ? [core.unit] : [], asana_gid: t.gid, asana: snapshotOf(t), milestones: MAP.datesOf(t, t.history, o.now),
    folder_state: 'unlinked', dev_project_id: null, side: 'list', created_at: o.createdAt,
    match: { list: [], dismissed: {} } };   // a past deal has no Errors lines (match-check skips it), so the Match pass has nothing to store
  if (o.elliman) Object.assign(row, withElliman(core, o.elliman));
  core.history = true;
  row.core = core;
  return row;
}

const createdStamp = day => day + 'T12:00:00.000Z';

/* ---------------- the folder a deal would link ---------------- */

/* read only: the folder at its rule path, else the one the address search found */
function folderFor(o) {
  const snap = o.snapshot;
  if (snap && snap.roots) {
    const type = o.kind === 'rental' ? 'rental' : 'resale';
    let town = null;
    if (o.market === 'NJ' && type === 'resale') {
      const want = String(o.town || '').trim().toLowerCase();
      const node = snap.roots[W.NJ_RESALE];
      const hit = want && node && (node.dirs || []).find(d => !d.file && !d.paperwork && String(d.name).toLowerCase() === want);
      town = hit ? hit.name : null;
    }
    const w = W.placeFolder({ market: o.market, type, name: o.name, town });
    if (w.path) {
      const l = T.look(snap, w.path);
      if (l.state === 'ok') return { path: l.real, how: 'rule' };
    }
  }
  if (o.found) return { path: stripDeal(o.found), how: 'address' };
  return null;
}

/* ---------------- the plan (pure) ---------------- */

/* input = { tasks, props, places, buildings, de, marketOf, created, found, snapshot, roster, initials, now }
   → { rows, oldRows, questions, left }  (rows and oldRows are the lines Matt may tick) */
function buildPlan(input) {
  const now = nowOf(input), props = input.props || [];
  const placeCache = { places: (input.places || []).map(clone), buildings: (input.buildings || []).map(clone) };
  const sel = select(input);
  const entries = [], questions = [], q = (e, why) => { if (!e.why) e.why = why; };

  sel.take.slice().sort((x, y) => String(x.name).localeCompare(String(y.name)) || String(x.gid).localeCompare(String(y.gid))).forEach(row => {
    const t = taskOf(row, input.marketOf, input.created);
    const stage = MAP.stageOf(t).stage, a = L.addrOf(t.name), kind = MAP.factsOf(t).kind || 'sale';
    const e = { gid: t.gid, name: String(t.name).trim(), market: t.market, stage, kind, task: t, addr: a, why: null, old: false };
    const createdKnown = Object.prototype.hasOwnProperty.call(input.created || {}, t.gid);
    if (stage === 'Off market') {
      const c = (input.created || {})[t.gid];
      if (!createdKnown || !c) q(e, "Asana's created date could not be read");
      else if (c < L.IMPORTED_BEFORE) e.old = true;
    }
    if (!a.street || !L.hasNumber(t.name)) q(e, "The name can't be read: no street number");
    if (!t.market) q(e, 'No market: its project is not one of the listing projects');
    e.closing = closingOf(t, stage);
    if (!e.closing) q(e, 'No Closing Date, and its history shows no move into its closed status');
    e.deal = dealOf({ task: t, market: t.market, closing: e.closing, createdAt: e.closing ? createdStamp(e.closing.on) : null, roster: input.roster, initials: input.initials, now });
    e.place = e.deal.core.address && t.market ? findPlace(placeCache, { core: e.deal.core, market: t.market }) : null;
    e.placeKey = e.deal.core.address && t.market ? keyOfCore(e.deal.core, t.market) : null;
    if (!e.placeKey && !e.why) q(e, "The name can't be read: no street");
    entries.push(e);
  });

  // a duplicate: the place already has a deal of this kind closing the same day, or an earlier line of this run does
  const seen = new Map();
  entries.forEach(e => {
    if (e.why || !e.closing) return;
    const there = e.place ? props.filter(p => p.place_id === e.place.id && p.side !== 'buy' && p.kind === e.kind && closingOfDeal(p) === e.closing.on) : [];
    if (there.length) { q(e, 'Duplicate: its place already has a ' + e.kind + ' deal closing ' + e.closing.on + ' (' + (there[0].label || there[0].slug) + ')'); return; }
    const k = [e.place ? e.place.id : e.placeKey, e.kind, e.closing.on].join('|');
    if (seen.has(k)) q(e, 'Duplicate: the same ' + e.kind + ' deal closing ' + e.closing.on + ' as ' + seen.get(k).name);
    else seen.set(k, e);
  });

  // Elliman: one transaction, once
  entries.forEach(e => {
    if (e.why) return;
    const r = ellimanFor(e.addr, e.kind, input, e.stage, e.place ? e.place.id : null);
    if (r.question) q(e, r.question); else if (r.row) e.eRow = r.row;
  });
  const claims = new Map();
  entries.forEach(e => { if (e.eRow) claims.set(e.eRow.de_listing_id, (claims.get(e.eRow.de_listing_id) || []).concat([e])); });
  claims.forEach((list, id) => { if (list.length > 1) list.forEach(e => q(e, 'Two past deals at this address could be this Elliman sale (' + id + ')')); });

  // the Asana name the name fix would give each one: planFixes over today's deals plus these, read only
  const live = entries.filter(e => !e.why);
  const wouldBe = live.map(e => Object.assign({}, e.deal, { id: 'new:' + e.gid, slug: 'new:' + e.gid,
    place_id: e.place ? e.place.id : 'new:' + e.placeKey, core: e.deal.core }));
  const fixes = planFixes(props.concat(wouldBe));
  const fixOf = new Map(fixes.fixes.map(f => [f.gid, f]));
  const leftOf = new Map(fixes.left.map(l => [l.gid, l]));
  live.forEach(e => {
    const l = leftOf.get(e.gid);
    if (l) { q(e, "Its Asana name can't be read by the naming rule (" + l.why + ')'); return; }
    const f = fixOf.get(e.gid);
    e.asanaName = f ? { from: f.from, to: f.to } : null;
  });

  const rows = [], oldRows = [];
  entries.forEach(e => {
    if (e.why) { questions.push({ gid: e.gid, name: e.name, market: e.market, stage: e.stage, why: e.why }); return; }
    const d = e.deal, core = d.core;
    const folder = folderFor({ snapshot: input.snapshot, found: (input.found || {})[e.gid] || null, kind: e.kind, market: e.market,
      name: (e.asanaName && e.asanaName.to) || e.name, town: core.city || (e.addr && e.addr.town) || (e.task.fields || {})[HOOD] });
    const line = { gid: e.gid, name: e.name, market: e.market, stage: e.stage, kind: e.kind, closing: e.closing.on, closingFrom: e.closing.how,
      createdAt: d.created_at, beds: core.beds != null ? core.beds : null, baths: core.baths != null ? core.baths : null, type: core.propertyType || null,
      place: { id: e.place ? e.place.id : null, label: e.place ? (e.place.label || e.place.address) : e.name, made: !e.place },
      folder, elliman: e.eRow ? { id: String(e.eRow.de_listing_id), status: e.eRow.raw.status, closePrice: e.eRow.raw.closePrice != null ? e.eRow.raw.closePrice : null } : null,
      asanaName: e.asanaName || null, old: !!e.old, tick: false };
    (e.old ? oldRows : rows).push(line);
  });
  return { rows, oldRows, questions, left: sel.left };
}

/* ---------------- the plan as files ---------------- */

const money = v => (v == null ? '' : '$' + Number(v).toLocaleString('en-US'));

function lineOf(r) {
  const bits = [r.name, r.stage, r.market, 'closed ' + r.closing + (r.closingFrom === 'Closing Date' ? '' : ' (' + r.closingFrom + ')'),
    r.beds != null ? r.beds + ' bd' : '', r.baths != null ? r.baths + ' ba' : '', r.type || '',
    r.place.made ? 'new place' : 'on the place ' + r.place.label,
    r.folder ? 'folder: ' + r.folder.path + (r.folder.how === 'address' ? ' (found by address, off the rule)' : '') : 'no folder',
    r.elliman ? 'Elliman price ' + (money(r.elliman.closePrice) || 'none') : 'no Elliman match',
    r.asanaName ? 'Asana name: ' + r.asanaName.from + ' → ' + r.asanaName.to : ''].filter(Boolean);
  return '- [' + (r.tick ? 'x' : ' ') + '] ' + bits.join(' · ') + ' `' + r.gid + '`';
}

function planReport(plan, date) {
  const L2 = ['# Past listings: dry run ' + date, '',
    'Nothing was changed. Tick a line to bring that past listing in as an archived deal; leave it unticked to leave it out.',
    'Each ticked line becomes a deal on its place, with its closing date, beds, baths and type, and Elliman\'s price only where Elliman has one.',
    'The number in backticks is the Asana task; leave it as it is. No folder is made, nothing is moved, nothing is written to Asana, and no comment is posted.',
    '', 'Two things happen afterwards by themselves, from code already in place:',
    '- Asana\'s naming rule may rename a past task to its place\'s name (the name only, no comment). Each line shows the name it would get.',
    '- When folder-following is on, a renamed task\'s linked folder is renamed to match.', '',
    plan.rows.length + ' to bring in, ' + plan.oldRows.length + ' old Graveyard imports to keep or drop, ' + plan.questions.length + ' questions, ' + plan.left.length + ' left out.', ''];
  L2.push('## Past listings (' + plan.rows.length + ')', '');
  if (!plan.rows.length) L2.push('None.');
  plan.rows.forEach(r => L2.push(lineOf(r)));
  L2.push('', '## Old Graveyard imports: keep or drop (' + plan.oldRows.length + ')', '',
    'Created before 2026 and now off market. They may be exactly the past listings meant here: tick the ones to keep.', '');
  if (!plan.oldRows.length) L2.push('None.');
  plan.oldRows.forEach(r => L2.push(lineOf(r)));
  L2.push('', '## Questions: never applied (' + plan.questions.length + ')', '');
  if (!plan.questions.length) L2.push('None.');
  plan.questions.forEach(r => L2.push('- ' + [r.name, r.stage, r.market].filter(Boolean).join(' · ') + ': ' + r.why + ' [' + r.gid + ']'));
  L2.push('', '## Left out (' + plan.left.length + ')', '');
  if (!plan.left.length) L2.push('None.');
  plan.left.forEach(r => L2.push('- ' + r.name + ': ' + r.why + ' [' + r.gid + ']'));
  return L2.join('\n') + '\n';
}

function writePlanFiles(plan, dir, stem, date) {
  fs.mkdirSync(dir, { recursive: true });
  const base = path.join(dir, 'history-import-plan-' + stem);
  fs.writeFileSync(base + '.json', JSON.stringify(Object.assign({ date }, plan), null, 2));
  fs.writeFileSync(base + '.md', planReport(plan, date));
  return { md: base + '.md', json: base + '.json' };
}

/* the plan with the ticks as the .md now shows them (Matt ticks the .md; the .json holds the rest) */
function readPlanFile(file) {
  const isMd = /\.md$/i.test(file);
  const plan = JSON.parse(fs.readFileSync(isMd ? file.replace(/\.md$/i, '.json') : file, 'utf8'));
  if (isMd) {
    const ticks = {};
    fs.readFileSync(file, 'utf8').split(/\r?\n/).forEach(line => {
      const m = /^- \[( |x|X)\] .*`([^`]+)`\s*$/.exec(line);
      if (m) ticks[m[2]] = m[1] !== ' ';
    });
    ['rows', 'oldRows'].forEach(k => (plan[k] || []).forEach(r => { if (r.gid in ticks) r.tick = ticks[r.gid]; }));
  }
  return plan;
}

/* ---------------- the dry run ---------------- */

/* deps = { db, call, listings, snapshot: () => snap, foundByAddress?, roster?, initials? } */
async function gather(deps) {
  const db = deps.db;
  const props = await db.select('properties', null, '*');
  const places = await db.select('places', null, '*');
  const buildings = await db.select('buildings', null, '*');
  const tasks = await db.select('asana_tasks', { kind: 'listing' }, '*');
  const de = await db.select('de_listings', null, 'de_listing_id,feed,kind,raw,property_id');
  return { props, places, buildings, tasks, de, marketOf: BF.marketOfProjects(deps.listings, props) };
}

async function dryRun(o) {
  const out = o.out || BF.MAIN_EXPORTS, s = BF.stampOf(o.now), say = o.say || console.log, deps = o.deps;
  const input = await gather(deps);
  input.now = o.now;
  input.roster = deps.roster || require('./roster.js').roster();
  input.initials = deps.initials || require('./roster.js').rosterInitials();
  const sel = select(input);
  // an Off market task's created date, read only (asana_tasks keeps none): the old long-name Graveyard imports
  input.created = {};
  for (const row of sel.take) {
    const t = taskOf(row, input.marketOf, null);
    if (MAP.stageOf(t).stage !== 'Off market') continue;
    try {
      const d = await deps.call('GET', '/tasks/' + encodeURIComponent(t.gid) + '?opt_fields=created_at');
      input.created[t.gid] = (d && d.created_at) || null;
    } catch (e) { input.created[t.gid] = null; }
  }
  input.snapshot = deps.snapshot();
  const taskRows = sel.take.map(r => Object.assign({}, r, { market: input.marketOf.get(String(r.project_gid)) || null }));
  input.found = await (deps.foundByAddress || BF.foundByAddress)(input.snapshot, taskRows, input.marketOf);
  const plan = buildPlan(input);
  const files = writePlanFiles(plan, out, s.date + '-' + s.time, s.date);
  say(plan.rows.length + ' to bring in, ' + plan.oldRows.length + ' old Graveyard imports, ' + plan.questions.length + ' questions, ' + plan.left.length + ' left out. ' + files.md);
  return Object.assign({ plan }, files);
}

/* ---------------- apply ---------------- */

const BACK_UP = 'Back up first (node helper/backup.js) and keep the helper stopped while this runs.';

/* the client the place store writes through, recording every place and building it makes and every
   place field it changes (with the old value), for the undo */
function recording(db, cache, log) {
  return {
    insert: async (table, rows) => {
      const made = await db.insert(table, rows);
      if (table === 'places' || table === 'buildings') made.forEach(r => log({ op: table === 'places' ? 'place-insert' : 'building-insert', state: 'done', id: r.id, key: r.key || null }));
      return made;
    },
    update: async (table, match, patch, opts) => {
      let old = null;
      if (table === 'places') {
        const row = cache.places.find(x => String(x.id) === String(match.id));
        old = {}; Object.keys(patch).forEach(k => { old[k] = row && row[k] !== undefined ? row[k] : null; });
      }
      const r = await db.update(table, match, patch, opts);
      if (old) log({ op: 'place-update', state: 'done', id: match.id, old, new: patch });
      return r;
    }
  };
}

function fileLog(file, now) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const f = line => fs.appendFileSync(file, JSON.stringify(Object.assign({ at: now.toISOString() }, line)) + '\n');
  f.file = file;
  return f;
}

/* o = { db, plan, out, now, say, helperUp, roster, initials } → { applied, skipped, failed, logFile } */
async function applyPlan(o) {
  const say = o.say || console.log, out = o.out || BF.MAIN_EXPORTS, now = nowOf(o), s = BF.stampOf(now);
  const plan = o.plan;
  if (!plan || !Array.isArray(plan.rows)) throw new Error('Say which plan: --apply <plan.md or plan.json> (the file the dry run wrote, with lines ticked).');
  const ticked = plan.rows.concat(plan.oldRows || []).filter(r => r && r.tick);
  if (!ticked.length) throw new Error('Nothing is ticked in that plan. Tick the lines to bring in (in the .md), then run --apply again.');
  say(BACK_UP);
  if (await (o.helperUp || BF.helperAnswering)()) throw new Error('The helper is running. Stop it first, and back up (node helper/backup.js): nothing should sync or scan mid-import.');
  const db = o.db;
  const logFile = path.join(out, 'history-import-log-' + s.date + '-' + s.time + '.jsonl');
  const log = fileLog(logFile, now);
  const props = await db.select('properties', null, '*');
  const tasks = new Map((await db.select('asana_tasks', { kind: 'listing' }, '*')).map(r => [String(r.gid), r]));
  const input = { props, places: await db.select('places', null, '*'), buildings: await db.select('buildings', null, '*'),
    de: await db.select('de_listings', null, 'de_listing_id,feed,kind,raw,property_id') };
  const cache = { places: input.places, buildings: input.buildings };
  const rec = recording(db, cache, log);
  const roster = o.roster || require('./roster.js').roster(), initials = o.initials || require('./roster.js').rosterInitials();
  const marketOf = o.marketOf || BF.marketOfProjects(o.listings, props);
  const slugs = new Set(props.map(p => p.slug));
  const res = { applied: [], skipped: [], failed: [], logFile };

  for (const r of ticked) {
    const skip = why => { log({ op: 'row', state: 'skipped', gid: r.gid, why }); res.skipped.push({ gid: r.gid, why }); };
    try {
      const row = tasks.get(String(r.gid));
      if (!row) { skip('The Asana task is not in the cache any more'); continue; }
      if (row.property_id || row.pitch_id || props.some(p => p.asana_gid && String(p.asana_gid) === String(r.gid))) { skip('Already linked to a deal'); continue; }
      const t = taskOf(row, marketOf, null);
      const stage = MAP.stageOf(t).stage;
      if (CLOSED.indexOf(stage) === -1 || !MAP.isGvcListing(t)) { skip('It is not a closed GVC listing now'); continue; }
      const closing = closingOf(t, stage);
      if (!closing || !t.market || !L.hasNumber(t.name)) { skip('A plan line that has become a question (a date, market or street is missing)'); continue; }
      const kind = MAP.factsOf(t).kind || 'sale';
      const mk = elliman => dealOf({ task: t, market: t.market, closing, createdAt: createdStamp(closing.on), elliman, roster, initials, now });
      let deal = mk(null);
      // what the dry run checked, again now: props holds the deals this run has already made
      const there = deal.core.address ? findPlace(cache, { core: deal.core, market: t.market }) : null;
      const twin = there && props.find(p => p.place_id === there.id && p.side !== 'buy' && p.kind === kind && closingOfDeal(p) === closing.on);
      if (twin) { skip('Duplicate: its place already has a ' + kind + ' deal closing ' + closing.on + ' (' + (twin.label || twin.slug) + ')'); continue; }
      let eRow = null;
      if (r.elliman) {
        const er = ellimanFor(L.addrOf(t.name), kind, input, stage, there ? there.id : null);
        if (!er.row || String(er.row.de_listing_id) !== String(r.elliman.id)) { skip('Its Elliman sale changed since the plan: make a fresh plan'); continue; }
        eRow = er.row;
        deal = mk(eRow);
      }
      const place = await findOrMakePlace(rec, cache, { core: deal.core, market: t.market, devId: null });
      if (!place) { skip('No street, so no place'); continue; }
      let slug = P.slugOfCore(deal.core);
      if (slugs.has(slug)) slug += '-' + String(t.gid).slice(-6);
      slugs.add(slug);
      const insert = Object.assign({ slug, place_id: place.id }, deal);
      if (r.folder && r.folder.path) {
        const norm = x => String(x || '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
        const holder = props.find(p => p.drive_folder && norm(p.drive_folder) === norm(r.folder.path));
        if (holder) {
          const why = 'Its folder is already linked to ' + (holder.label || holder.slug) + ': no folder linked for this deal';
          log({ op: 'folder', state: 'skipped', gid: t.gid, path: r.folder.path, why });
          say('  ' + t.gid + ': ' + why);
        } else { insert.drive_folder = r.folder.path; insert.folder_state = 'linked'; }
      }
      const made = (await db.insert('properties', insert))[0];
      props.push(made);
      log({ op: 'deal', state: 'done', id: made.id, gid: t.gid, slug, place_id: place.id });
      await db.update('asana_tasks', { gid: t.gid }, { property_id: made.id });
      log({ op: 'link-task', state: 'done', gid: t.gid, property_id: made.id });
      if (eRow) {
        await db.update('de_listings', { de_listing_id: eRow.de_listing_id }, { property_id: made.id });
        eRow.property_id = made.id;
        log({ op: 'link-elliman', state: 'done', de_listing_id: eRow.de_listing_id, property_id: made.id });
      }
      await db.insert('changes', [{ property_id: made.id, at: now.toISOString(), field: 'history', old_value: null, new_value: true, note: NOTE, source: 'Helper' }]);
      log({ op: 'change', state: 'done', property_id: made.id });
      res.applied.push({ gid: t.gid, id: made.id });
    } catch (e) {
      log({ op: 'row', state: 'failed', gid: r.gid, why: e.message });
      res.failed.push({ gid: r.gid, why: e.message });
    }
  }
  say(res.applied.length + ' deals made, ' + res.skipped.length + ' skipped, ' + res.failed.length + ' failed. Log: ' + logFile);
  res.skipped.forEach(x => say('  skipped ' + x.gid + ': ' + x.why));
  res.failed.forEach(x => say('  failed ' + x.gid + ': ' + x.why));
  return res;
}

/* ---------------- undo ---------------- */

const lit = v => (v === null || v === undefined ? 'null' : "'" + String(v).replace(/'/g, "''") + "'");
function ids(list) {
  list.forEach(i => { if (!SAFE_ID.test(String(i))) throw new Error('A log id looks wrong: ' + i); });
  return list.map(lit).join(', ');
}

/* the SQL that puts the database back as it was before the import, from that import's log lines (one
   transaction, for the owner to run) */
function undoSql(lines, info) {
  const done = lines.filter(l => l && l.state === 'done');
  const deals = done.filter(l => l.op === 'deal').map(l => String(l.id));
  const dePre = done.filter(l => l.op === 'link-elliman').map(l => String(l.property_id));
  if (!deals.length) throw new Error('That log made no deals: there is nothing to undo.');
  const placesMade = done.filter(l => l.op === 'place-insert').map(l => String(l.id));
  const buildingsMade = done.filter(l => l.op === 'building-insert').map(l => String(l.id));
  const restored = new Map();   // place id -> { field: the value before the import }, the earliest old value of each field
  done.filter(l => l.op === 'place-update' && placesMade.indexOf(String(l.id)) === -1).forEach(l => {
    const m = restored.get(String(l.id)) || {};
    Object.keys(l.old || {}).forEach(k => { if (!(k in m)) m[k] = l.old[k]; });
    restored.set(String(l.id), m);
  });
  const out = ['-- Undo of the past-listings import' + (info && info.log ? ' (log ' + info.log + ')' : '') + (info && info.date ? ', written ' + info.date : '') + '.',
    '-- Run it in the Supabase SQL editor (or its MCP) as the owner, on Matt\'s OK: one transaction. It deletes the ' + deals.length + ' deal(s) the import made,',
    '-- their change rows, the places and buildings it made that no deal still uses, and puts back the place fields it filled in.',
    'begin;',
    'update public.asana_tasks set property_id = null where property_id in (' + ids(deals) + ');'];
  if (dePre.length) out.push('update public.de_listings set property_id = null where property_id in (' + ids(dePre) + ');');
  out.push('delete from public.changes where property_id in (' + ids(deals) + ');',
    'delete from public.properties where id in (' + ids(deals) + ');');
  if (placesMade.length) out.push('delete from public.places where id in (' + ids(placesMade) + ') and not exists (select 1 from public.properties p where p.place_id = places.id);');
  if (buildingsMade.length) out.push('delete from public.buildings where id in (' + ids(buildingsMade) + ') and not exists (select 1 from public.places pl where pl.building_id = buildings.id);');
  restored.forEach((old, id) => {
    const cols = Object.keys(old);
    cols.forEach(k => { if (!/^[a-z_]+$/.test(k)) throw new Error('A log field looks wrong: ' + k); });
    if (cols.length) out.push('update public.places set ' + cols.map(k => k + ' = ' + lit(old[k])).join(', ') + ' where id = ' + lit(id) + ';');
  });
  out.push('commit;');
  return out.join('\n') + '\n';
}

function undoSqlCommand(o) {
  const out = o.out || BF.MAIN_EXPORTS, now = nowOf(o), s = BF.stampOf(now), say = o.say || console.log;
  let logFile = o.logFile;
  if (!logFile) throw new Error('Say which log: --undo-sql <history-import-log-….jsonl>.');
  if (!fs.existsSync(logFile) && fs.existsSync(path.join(out, logFile))) logFile = path.join(out, logFile);
  if (!fs.existsSync(logFile)) throw new Error("That log isn't there: " + logFile);
  const lines = fs.readFileSync(logFile, 'utf8').split(/\r?\n/).filter(Boolean).map(l => JSON.parse(l));
  const sql = undoSql(lines, { log: path.basename(logFile), date: s.date });
  fs.mkdirSync(out, { recursive: true });
  const file = path.join(out, 'history-import-undo-' + s.date + '-' + s.time + '.sql');
  fs.writeFileSync(file, sql);
  say('Wrote ' + file + '. Run it as the owner (Supabase SQL editor), on Matt\'s OK: the helper\'s login can\'t delete a deal.');
  return { file, sql };
}

/* ---------------- the command line ---------------- */

const USAGE = [
  'node helper/history-import.js [--out <dir>]                          (the dry run: writes the plan, changes nothing)',
  'node helper/history-import.js --apply <plan.md|plan.json> [--out <dir>]  (ticked lines only; back up and stop the helper first)',
  'node helper/history-import.js --undo-sql <log> [--out <dir>]          (writes the SQL for the owner to run)'
].join('\n');

function realDeps() {
  const { loadConfig, DEFAULTS } = require('./config.js');
  const cfg = loadConfig();
  const db = require('./supabase.js').createClient(cfg);
  if (!db.ready()) throw new Error('The helper has no database sign-in yet.');
  const listings = (cfg.asana && cfg.asana.listings) || DEFAULTS.asana.listings;
  return { db, listings, call: require('./asana-backfill.js').asanaCaller(cfg), snapshot: () => S.snapshot({}) };
}

async function main(argv) {
  const a = argv.slice();
  const arg = k => { const i = a.indexOf(k); return i === -1 ? null : a[i + 1]; };
  const out = arg('--out') || BF.MAIN_EXPORTS;
  if (a.indexOf('--help') !== -1) { console.log(USAGE); return null; }
  if (a.indexOf('--undo-sql') !== -1) return undoSqlCommand({ logFile: arg('--undo-sql'), out });
  if (a.indexOf('--apply') !== -1) {
    const file = arg('--apply');
    if (!file || /^--/.test(file)) throw new Error('Say which plan: --apply <plan.md or plan.json>.\n' + BACK_UP);
    const d = realDeps();
    return applyPlan({ db: d.db, listings: d.listings, plan: readPlanFile(file), out });
  }
  return dryRun({ deps: realDeps(), out });
}

if (require.main === module) main(process.argv.slice(2)).catch(e => { console.log(e.message); process.exit(1); });

module.exports = { select, buildPlan, dryRun, applyPlan, undoSql, undoSqlCommand, readPlanFile, planReport, writePlanFiles, dealOf, closingOf, closedMove,
  ellimanFor, folderFor, gather, NOTE, BACK_UP, withElliman };
