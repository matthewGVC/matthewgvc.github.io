/* ============================================================
   ASANA APPLY — writes one Asana run into the database (spec §3.3, plan §8a).

     await applyRun({ client, run, now, plan?, roster?, initials?, helperVersion? })
       client   helper/supabase.js (or a fake with the same shape)
       run      readRun()'s result (helper/asana/read.js)
       plan     the ticked link plan (link.js readPlanFile) on the first link run
     → { runId, ok, changes, created, errors, unlinked: [{ gid, name, why, market, propertyId? }] }
       ok is what sync_runs.ok says: false when the read was partial
       (run.partial), aborted, or stopped (no plan yet); the read's warnings
       are stored in sync_runs.errors as { what: 'warning' }, the one that made it
       partial as { what: 'partial' }: GVC_WS.runReason picks the reason a page shows.
       sync_runs.totals.unlinked ([{ gid, name, why, market }], always there on
       a good run (ok) that read listings, never on a failed one) is what the Match page lists as "Asana task not
       linked"; tasks cached as ignored are left out of it. It also lists, as 'no job yet', every
       List-Side task at Prep to In contract that no job or pitch holds, and a Lead that no job holds for what still
       keeps it out ('same address', 'more than one job at this address'), the cached ones an
       incremental run didn't read again included. A task Matt links
       to a job there (properties.asana_gid, tune-up A) is found by that stored
       gid first on the next run, whatever its name says; one he ignores
       (asana_tasks.ignored) stays ignored.

   What it writes:
   - asana_tasks: every task read (listing, dev, loose), allowlisted fields and
     kept history only, with its link to a listing / pitch / development.
   - places (migration 0025, helper/place-store.js): every deal made is put on its place (found
     by address, or made; two new tasks at one new address in one run share one), and a linked
     row with no place gets one. A new list-side deal on a place that already has one (a repeat
     listing, a rental beside a sale, a listing after our purchase) takes its blank place facts
     from the newest live list-side deal there (GVC_PLACES.inherit, with their records; a closed deal's are
     shown on the job page to accept, never copied: D166), and its folder (drive_folder, folder_state) from the
     newest list-side deal there that has one (a later lost pitch may have none), never another listing's own
     year folder ("2026 listing", drive-rules.js LISTING_FOLDER). Our own purchase is a deal with side 'buy', made only
     once ops or an admin has said the task is ours (buy_side_answers, 0091; MAP.maybeOurs finds the ones to ask about: Buy Side at a
     development's lot or house not yet listed by us, or beside a TJ New Dev listing): it
     inherits nothing, never becomes a development's house and never makes a listing "same
     address"; its joining a development at the same address is logged as our purchase. Any
     other buyer's or tenant's task makes no listing, and a listing linked to one takes nothing from it (theirTask).
   - a linked listing: stage (stage_source 'Asana'; never over Archived; only
     from a task that has the Listing Status field, and never on a run that
     found the field missing from every task: a renamed field must not move
     stages by section alone; back to Pitch only from Prep, for one that was a pitch
     here and whose task is in Leads again). A deal at Pitch that Asana puts off
     market is archived, note "Pitch lost"; a deal archived that way (Archived, stage_source
     'Asana') that Asana moves to Leads, Prep or later comes back, note "Pitch back in Asana"; a
     deal Matt archived stays archived, the
     `asana` snapshot (status, section, the stage each implies, kept fields,
     checklist names and ticks), `milestones` (deal dates, planned flagged),
     facts at Asana's rank through GVC_FACTS (a fact DE or Matt holds stays
     theirs; every key asana-map.js factsOf gives, State as its two-letter
     code included, so an existing job gains it on the next sync), core.suggestedAgentIds, dev_project_id for a TJ New Dev house.
   - the name (stage 2, decision 12): a deal's label is always its task's name as the workspace shows it
     (GVC_NAME.baseName), on create and on every sync (logged, field label); a new deal's slug is still its
     address's, so URLs never change. A rename to a new unit or street moves the deal (helper/name-flow.js:
     Asana's value replaces the team's, note "Renamed in Asana"), and its place (place-store followRename:
     the place itself when the deal is alone there, else the place at the new address); a respelling changes
     the label only. When the deal is its place's newest list-side deal, places.label takes its label.
   - a new listing with no unit at a development's street (its name, or dev-addresses.js) joins
     that development rather than standing beside it (D141); when the development has no house
     yet it is a single-family new development and the house becomes it (house_listing_id): one
     job. A second house there with no unit is left to Matt: the Errors page's M29 asks
     Matt to make the two one job. Once that listing is lost and the house is listed again,
     the development opens the new one (house-again.js).
     Every changed value is one `changes` row, source 'Asana'.
   - which tasks become rows: on the plan run, the ticked rows (unticked ones
     are cached as ignored and never come back by themselves); after that, an
     unlinked List-Side task at Pitch (every Lead, with or without a pitch date: a
     deal at the Pitch stage, never a pitches row) → In contract, and our own
     purchase at Prep → In contract, checked again every run, and only with a
     street number (else it is listed as unlinked, "no street number"; a Lead with none is left out until it has one). Several deals
     at one address: a task is refused as "same address" only while a deal of its
     kind there is live (L.matchTask). A task first met as a
     candidate already Sold / Rented is cached as ignored: that decision is kept
     and it never becomes a job (D54).
     Off market (D88, Matt 2026-10-22: "that's when a lot of the prep occurs"):
     a task that went off market from Prep or later within the last 120 days
     (L.offMarketOf) becomes a job at 'Off market' like any other candidate; an
     older one is left out, never set aside, so a later move off market still
     counts. A task cached as ignored is looked at again under this rule only
     when the old automatic rule set it aside: it went off market before the
     day of the workspace's first Asana run and no stored run ever listed it as
     not linked (so the Match page never offered its Ignore). Matt's Ignore, and
     a plan row he left out while it was still on the market, stay.
   - facts: a value changed in core outside the helper (a builder's save) is
     adopted first as Matt's (GVC_FACTS.adoptEdit), so Asana repeating its old
     value never undoes it.
   - pitches (D55, dormant: new Leads are Pitch deals; a pitches row won by the places
     backfill shares its task's gid with its deal, which is updated like any job): a pitch whose task reaches Prep or later is won and its
     listing made (from_pitch_id); Off market while a pitch → not won. When a
     job already holds the task's gid as well, an open pitch on it is won with
     won_property_id = that job (logged), never left open (tune-up A3).
   - developments (D65): hints from the 🚧 project, the house row, the Buy-Side
     land row and the loose tasks naming it → milestone_hints (confirmed keys
     and hints Matt turned down, asana_map.dismissed, left out), next_milestone (+ family, slips, early ticks),
     and schedule = { tasks } when the read gave one that differs (D110; a failed read keeps the last).
   - a full read that no longer has a listing's task asks Asana about that one task (ask.js, 60 questions a
     run at most, 40 of them listings; o.asana and o.home, and with neither nothing is asked or marked). Only when it is deleted, or in
     no listing project, does the job, which always stays, get `asana.gone` (Match's M2 "Asana task gone") and the task's cached line get set aside
     (ignored, section "Gone from Asana"); totals.asked = { asked, waiting, gone }. All of D167's rules:
     a task named "[Duplicate]" makes nothing and freezes a listing it holds; a pipeline task of a known home (homes.js) makes no
     listing; another task behind a listing keeps the old dates, agents and checklist (keptOf).
   - "House 2" or "2" on the street of a known two-home lot joins that development, a new listing or one already here (homes.lotAt, D169),
     and so does its place; a task with a unit never becomes a development's house listing.
   - match: after the run, GVC_MATCH.check on every staged listing (and each
     linked development, from its 🚧 tasks) is stored in `match` where it
     changed (helper/match-store.js), found / cleared logged as source 'match'.
   - People (run.kind 'people'): asana_people rows upserted, seen_at = now.
   - An events run (run.kind 'events', asana-events.js): the tasks the feed named, written as a plain
     run's are; its sync_runs row is kind 'events' and has no totals.unlinked.
   Never: a job deleted, a folder touched, anything written to Asana.
   A row someone changed meanwhile (version check) is skipped and logged,
   never overwritten. An aborted run writes only its sync_runs row; so does a
   run before any link plan was applied.
   ============================================================ */
'use strict';

const A = require('../../assets/js/address-aliases.js');
const P = require('../../assets/js/property-library.js');
const MAP = require('../../assets/js/asana-map.js');
const F = require('../../assets/js/job-facts.js');
const L = require('./link.js');
const GM = require('../../assets/js/match-check.js');
const DR = require('../../assets/js/drive-rules.js');
const { matchUpdate, storeMatches } = require('../match-store.js');
const { isLiveDev } = require('../../assets/js/workspace-data.js');
const LOST_MS = 15 * 60000;   // M47: a second read at least this long after the first
const { looseNeedles, namesOne } = require('./read.js');
const { askAll } = require('./ask.js');
const { sameTask } = require('./same-task.js');
const { knownHomes } = require('./homes.js');
const { houseAgain } = require('./house-again.js');
const DA = require('../../assets/js/dev-addresses.js');
const GP = require('../../assets/js/places.js');
const { findOrMakePlace, followRename } = require('../place-store.js');
const N = require('../../assets/js/naming.js');
const DEVMS = require('../../assets/js/dev-milestones.js');
const { openOf, stepsOf, lastDoneOf } = require('../dev-overview.js');
const { DEV_LABEL } = require('../../assets/js/workspace-data.js');
const { nameFlow } = require('../name-flow.js');
const AF = require('../../assets/js/address-fix.js');
const MOVES = require('../../assets/js/stage-moves.js');

const ACTIVE = L.ACTIVE;
const WON = ACTIVE.concat(['Sold', 'Rented']);
const CLOSED = ['Sold', 'Rented', 'Off market'];
const DE_KEYS = ['price', 'beds', 'baths', 'halfBaths', 'sqft'];
const MAX_ASKED = 60, MAX_LISTINGS_ASKED = 40;   // questions to Asana about missing tasks, a full read (ask.js)
const GONE_SECTION = 'Gone from Asana';   // the section of a cached line set aside because its task is gone (D167)
const NO_PLAN = 'No link plan applied yet: run node helper/asana-sync.js --plan, tick it, then --apply-plan <file>.';

/* equal as JSON whatever the keys' order: Postgres gives jsonb back with its keys in its own order, so a plain
   stringify called every unchanged row changed and rewrote it each run (egress, 2026-12-14) */
const sorted = x => Array.isArray(x) ? x.map(sorted) : (x && typeof x.toJSON === 'function') ? x.toJSON() : (x && typeof x === 'object')
  ? Object.keys(x).sort().reduce((o, k) => { if (x[k] !== undefined) o[k] = sorted(x[k]); return o; }, {}) : x;
const eq = (a, b) => JSON.stringify(sorted(a === undefined ? null : a)) === JSON.stringify(sorted(b === undefined ? null : b));
const clone = x => (x === undefined || x === null ? x : JSON.parse(JSON.stringify(x)));

// a listing whose task is a buyer's or a tenant's, and a Buy Side task that could be our own purchase (workspace-data.js words them)
const UNREAD = 'What was answered about Buy Side tasks couldn\'t be read, so each was taken for a client\'s and nothing was changed for it';
const NOT_OUR_SIDE = 'not our side', OURS_OR_CLIENT = 'ours or a client';

async function applyRun(o) {
  const { client, run } = o;
  const now = (o.now || new Date()).toISOString();
  // an events run (asana-events.js) is written as a plain one, logged as 'events': never the plain
  // read's starting point, never the Errors page's list (totals.unlinked is on 'asana' runs only)
  const kind = run.kind === 'people' ? 'people' : run.kind === 'events' ? 'events' : 'asana';
  const sr = (await client.insert('sync_runs', { kind, started_at: now, rows_read: run.rowsRead || null, totals: run.totals || null,
    helper_version: o.helperVersion || null }))[0];
  const out = { runId: sr.id, ok: false, changes: 0, created: 0, errors: [], unlinked: [] };
  // a project that failed to read (or a renamed field) is kept with the run, so the overview can say why
  const warned = (run.warnings || []).filter(w => !run.partial || w !== run.partialWhy).map(w => ({ what: 'warning', detail: w }));
  // the stored list leaves out tasks cached as ignored (decided by Matt or first met closed)
  const listed = () => out.unlinked.filter(u => u.why === NOT_OUR_SIDE || !(out.ignored && out.ignored.has(u.gid))).map(u => Object.assign({ gid: u.gid, name: u.name || null, why: u.why, market: u.market || null },
    u.theirs ? { theirs: true } : {}, u.at ? { at: u.at } : {}, u.done ? { done: true } : {}, u.beside ? { beside: true } : {}, u.why === NOT_OUR_SIDE ? { propertyId: u.propertyId } : {}));
  const finish = (ok, errs) => { out.ok = ok; return client.update('sync_runs', { id: sr.id }, {
    finished_at: new Date().toISOString(), ok, changes: out.changes, errors: errs.concat(warned).length ? errs.concat(warned) : null,
    totals: Object.assign({}, run.totals || {}, kind === 'asana' && ok && run.ok && !out.stopped ? { unlinked: listed() } : {}, out.asked ? { asked: out.asked } : {}) }); };

  if (!run.ok) { await finish(false, [{ what: 'aborted', detail: run.aborted }]); return out; }
  try {
    if (kind === 'people') await writePeople(client, run.people || [], now);
    else await writeRun(o, sr, out, now);
  } catch (e) {
    await finish(false, out.errors.concat([{ what: 'failed', detail: e.message }]));
    throw e;
  }
  // a run that missed a listing project isn't a good run: the next one asks from the last good one
  if (run.partial && run.partialWhy) out.errors.push({ what: 'partial', detail: run.partialWhy });
  await finish(!out.stopped && !run.partial, out.errors);
  delete out.ignored;
  return out;
}

async function writePeople(client, people, now) {
  const rows = people.map(p => ({ gid: p.gid, name: p.name, section: p.section, title: p.title, state: p.state, team: p.team || [],
    de_bio_url: p.deBioUrl, de_profile_url: p.deProfileUrl, past: !!p.past, seen_at: now }));
  for (let i = 0; i < rows.length; i += 500) await client.upsert('asana_people', rows.slice(i, i + 500), 'gid', { quiet: true });
}

/* the allowlisted snapshot kept on the job; both stages kept for M14 (D69),
   statusSince (the day Asana's stage last changed to this one) for M1's grace (S8).
   offWhy and offWhyAt (R3b, D164) are the reason a listing is off the market (lost, withdrawn or paused; 'mistake' for a pitch added by mistake), which Asana
   cannot hold: the desktop app writes them just BEFORE it moves the task into the Graveyard (helper/asana-write.js
   keepWhy), and this read only carries them forward. Both keys are left out unless set (never null), so an existing
   row compares equal and nothing is rewritten. They carry while the task's section is the Graveyard, while the section
   is empty or absent (a partial read), and for WHY_FRESH_MS after they were written (the move may not have landed
   yet); on any other read they are dropped. offFrom (R3c, D165) is the stage it left, Prep or Live, written by the same
   write and carried under the same rule (and only while offWhy is). `at` is the time of the read (tests pass their own).
   relistAt (R11b) is when the workspace itself sent the listing from Active back to In Prep to be relisted, written just before the move. It is
   kept, for the same task only, while the task is in In Prep to List (or the section can't be read) and, in Active, for WHY_FRESH_MS (the move
   may not have landed yet); in any other section it goes at once. Left out unless set.
   leftNewDevAt is when a read first found a new house's task gone from TJ New Dev to In Prep to List, whoever moved it, kept while it stays there: the days it has been in Prep count from then
   (stuck.js), since its stage was Prep before and after. Kept for the same task; gone again once the task is anywhere else.
   wasNewDev marks a read with no section straight after TJ New Dev, until one has a section again. Both are left out unless set. */
const WHY_FRESH_MS = 10 * 60000;
function snapshotOf(t, prev, at) {
  const f = t.fields || {}, status = f['Listing Status'] || null;
  const st = s => { const r = MAP.stageOf(s); return r.stage || null; };
  const stage = st(t);
  const out = {
    gid: t.gid, name: t.name, permalink: t.permalink || null, market: t.market || null, projectGid: t.projectGid || null,
    section: t.section || null, status,
    stageFromStatus: status ? st({ fields: { 'Listing Status': status, 'Sale/Rent': f['Sale/Rent'] } }) : null,
    stageFromSection: t.section ? st({ fields: { 'Sale/Rent': f['Sale/Rent'] }, section: t.section }) : null,
    dealSide: f['Deal Side'] || null, pointPerson: f['🧑‍💼 Point Person'] || null, assignee: t.assignee || null,
    completed: !!t.completed, fields: f,
    statusSince: stage ? GM.statusSince(t.history, stage, f['Sale/Rent']) : null,
    checklist: t.subtasks ? MAP.checklistOf(t.subtasks) : ((prev && prev.checklist) || [])
  };
  if ('assigneeGid' in t) out.assigneeGid = t.assigneeGid;   // who has it; left out when the read didn't say
  const why = prev && prev.offWhy, whyAt = prev && prev.offWhyAt;
  if (typeof why === 'string' && why && typeof whyAt === 'string' && whyAt) {
    const sec = t.section ? MAP.norm(t.section) : '';
    const since = (at === undefined ? Date.now() : at) - Date.parse(whyAt);
    if (!sec || sec === 'graveyard' || since < WHY_FRESH_MS) {
      out.offWhy = why; out.offWhyAt = whyAt;
      // offFrom (R3c, D165): the stage the listing left, carried under exactly the same rule, and only Prep or Live
      const from = prev && prev.offFrom;
      if (from === 'Prep' || from === 'Live') out.offFrom = from;
    }
  }
  const relist = prev && prev.gid === t.gid && typeof prev.relistAt === 'string' ? Date.parse(prev.relistAt) : NaN;
  if (Number.isFinite(relist)) {
    const sec = t.section ? MAP.norm(t.section) : '';
    if (!sec || sec === 'in prep to list' || (sec === 'active' && (at === undefined ? Date.now() : at) - relist < WHY_FRESH_MS)) out.relistAt = prev.relistAt;
  }
  if (prev && prev.gid === t.gid && prev.nameAsk) out.nameAsk = prev.nameAsk;   // the "Fix the address" this listing has used: kept while it is the same task, so it is never used twice
  if (prev && prev.gid === t.gid && prev.priceAsk) out.priceAsk = prev.priceAsk;   // the last price saved from the listing's page (price-write.js): the Errors page's M3 and M22 read it
  if (prev && prev.gid === t.gid) {
    const here = s => /TJ New Dev/i.test(String(s || '')), prep = s => /In Prep to List/i.test(String(s || ''));   // once it goes on, to Active say, the day is dropped: relisted later, it is no house being built
    const was = here(prev.section) || prev.wasNewDev === true;   // a read with no section in between must not lose where it came from
    if (was && !t.section) out.wasNewDev = true;
    if (was && prep(t.section)) out.leftNewDevAt = new Date(at === undefined ? Date.now() : at).toISOString();
    else if (typeof prev.leftNewDevAt === 'string' && (!t.section || prep(t.section))) out.leftNewDevAt = prev.leftNewDevAt;
  }
  return out;
}

/* When another task is put behind a listing (a person's Relink changes only asana_gid, so the snapshot still names the old task), the
   old dates, suggested agents and checklist are kept in properties.asana.kept until the new task has its own (D167):
     { dates: { key: 'YYYY-MM-DD' }, agents: [id], checklist: [...] }, each key left out when there is nothing to keep.
   keptOf: what this read starts from. Kept only for the same home (the same address, in the same town where Asana named both, or the same known lot) and the same sale or rental;
   any other relink puts a wrong link right, and the wrong home's values must go. */
function keptOf(p, t, homes) {
  const prev = p.asana || {};
  if (!prev.gid || prev.gid === t.gid) return clone(prev.kept) || {};
  const a = homes.keyOf(prev), b = homes.keyOf(t), was = L.addrOf(L.withoutDuplicate(prev.name));
  const same = a && b ? a === b : L.sameAddress(L.withoutDuplicate(t.name), { address: was.street, unit: was.unit, city: was.town }) &&
    L.townsAgree(Object.assign({}, t, { market: t.market || p.market }), L.asanaTown(p));
  if (!same || !L.kindAgrees(t, p)) return {};
  const kept = {}, dates = {}, ms = p.milestones || {}, agents = (p.core || {}).suggestedAgentIds || [], list = prev.checklist || [];
  Object.keys(ms).forEach(k => { if (ms[k] && ms[k].on) dates[k] = ms[k].on; });
  if (Object.keys(dates).length) kept.dates = dates;
  if (agents.length) kept.agents = agents.slice();
  // another task's steps: without their ids they can't be ticked, or given to somebody, from the listing's page (0099, 0089)
  if (list.length) kept.checklist = list.map(b => Object.assign({}, b, { steps: (b.steps || []).map(s => { const c = Object.assign({}, s); delete c.gid; delete c.whoGid; return c; }) }));
  return kept;
}
/* settleKept: Asana's own value wins and the kept one goes for good. A date is Asana's when its own field is filled (a Listing Date
   worked out from history is not), the agents when Point Person is filled (the assignee is not), the checklist once a step
   is ticked among the subtasks sent in THIS read. The off-market date has no field: kept only while Off market with none from the new task. */
function settleKept(kept, t, stage, ms, now) {
  const filled = MAP.datesOf(t, [], now), today = MAP.localDay(now), dates = Object.assign({}, kept.dates);
  Object.keys(dates).forEach(k => {
    if (filled[k] || (k === 'offMarketOn' && (ms.offMarketOn || stage !== 'Off market'))) delete dates[k];
    else ms[k] = { on: dates[k], planned: dates[k] > today };
  });
  const out = {};
  if (Object.keys(dates).length) out.dates = dates;
  if (kept.agents && !String((t.fields || {})['🧑‍💼 Point Person'] || '').trim()) out.agents = kept.agents;
  if (kept.checklist && !(t.subtasks && MAP.checklistOf(t.subtasks).some(b => b.steps.some(s => s.done)))) out.checklist = kept.checklist;
  return out;
}

async function writeRun(o, sr, out, now) {
  const { client, run } = o;
  // keep: read every half hour, so only what changed is asked for (supabase.js)
  const keep = { keep: true };
  const props = await client.select('properties', null, null, keep);
  const pitches = await client.select('pitches', null, null, keep);
  const devs = await client.select('dev_projects', null, null, keep);
  const cacheRows = await client.select('asana_tasks', null, null, keep);
  if (!o.plan && !cacheRows.length) { out.stopped = true; out.errors.push({ what: 'no plan', detail: NO_PLAN }); return; }

  // one run's places and buildings (place-store.js): a place made here is pushed into it
  // "Fix the address": the newest ask for each task that landed, is being sent, or got no answer, from the last day (address-fix.js). The sync uses one
  // once: its id goes into the listing's stored copy in the same save as the address. A day and ten minutes: one may have waited that long to be sent
  const nameAsks = new Map();
  (await client.select('asana_writes', { field: AF.FIELD }, 'id,property_id,task_gid,status,error,value,asked_at,done_at', { order: 'asked_at.desc', limit: 200,
    where: ['asked_at=gt.' + new Date(Date.parse(now) - AF.DAY_MS - AF.WAIT_MS).toISOString()] }) || []).forEach(w => {
    const sent = w.status === 'done' || w.status === 'working' || (w.status === 'failed' && (w.error === AF.SAY.maybe || w.error === AF.SAY.unsure));
    if (sent && Date.parse(now) - Date.parse(w.done_at || w.asked_at) < AF.DAY_MS && !nameAsks.has(String(w.task_gid))) nameAsks.set(String(w.task_gid), w);
  });
  // a day given with a stage move made here, Asana's own day or not: it is the deal on now, so it is never said to be the last one's (MAP.datesOf, opts.said)
  const dayGiven = new Map();
  (await client.select('asana_writes', { field: 'stage', status: 'done' }, 'property_id,task_gid,value,stage_on,done_at', { order: 'done_at.desc', limit: 300, where: ['stage_on=gte.2026-01-01'] }) || []).forEach(w => {
    const key = (MAP.DATE_FIELDS.find(d => d[1] && d[1] === MOVES.dateField(w.value)) || [])[0], id = w.property_id + ' ' + w.task_gid;
    if (key && w.done_at) { if (!dayGiven.has(id)) dayGiven.set(id, {}); if (!dayGiven.get(id)[key]) dayGiven.get(id)[key] = { on: String(w.stage_on).slice(0, 10), at: w.done_at }; }
  });
  const askOf = (p, t) => { const w = nameAsks.get(String(t.gid)); return w && w.property_id === p.id && w.value && w.value.to === t.name && !(p.asana && p.asana.gid === t.gid && String(p.asana.nameAsk || '') === String(w.id)) ? w : null; };
  // what ops or an admin answered about a Buy Side task: our own purchase (true) or a client's (false). When it can't be read, every one is taken for a client's,
  // nothing it touches is changed or asked about this run, and the log and the run's record say so: an empty answer and a failed read are never the same thing
  let noAnswers = false;
  const answers = new Map((await client.select('buy_side_answers', null, 'task_gid,ours').catch(e => {
    noAnswers = true; console.log('asana: ' + UNREAD + ' (' + e.message + ')'); out.errors.push({ what: 'warning', detail: UNREAD + '.' }); return [];
  }) || []).map(a => [String(a.task_gid), a.ours === true]));
  // a buyer's or a tenant's task behind a listing: its name can be a client's, so the listing takes nothing from it. Our own purchase is the one that may have one
  // with Deal Side emptied nothing says whose it is, so that counts too; a read that came back without the field at all doesn't
  const noSide = t => !!t.fields && 'Deal Side' in t.fields && !String(t.fields['Deal Side'] || '').trim();
  const theirTask = (p, t) => (MAP.isClientSide(t) || noSide(t)) && !(p.side === 'buy' && (MAP.isBuySide(t) || noSide(t)) && ((p.asana || {}).gid === t.gid || answers.get(String(t.gid)) === true));
  const places = { places: await client.select('places', null, null, keep), buildings: await client.select('buildings', null, null, keep) };
  const goneLine = c => !!c.ignored && c.section === GONE_SECTION;
  const readNow = new Set(run.listings.map(t => t.gid));
  cacheRows.forEach(c => { if (goneLine(c) && readNow.has(c.gid)) c.ignored = false; });   // the task is back: its line was set aside by the rule below, not by a person
  // and one posts.js stored as a social post meanwhile starts again as a listing: neither set aside, nor on the job its post's tag named (a line a person ignored never becomes a post)
  cacheRows.forEach(c => { if (c.kind === 'post' && readNow.has(c.gid)) { c.ignored = false; c.property_id = null; c.dev_project_id = null; } });
  const cache = new Map(cacheRows.map(r => [r.gid, r]));
  const planBy = o.plan ? new Map(o.plan.rows.map(r => [r.gid, r])) : null;
  const roster = o.roster || require('../roster.js').roster();
  const initials = o.initials || require('../roster.js').rosterInitials();
  const homes = knownHomes({ links: o.homes, devs });
  const slugs = { properties: new Set(props.map(p => p.slug)), pitches: new Set(pitches.map(p => p.slug)) };
  const entries = [];
  const fresh = new Map(run.listings.map(t => [t.gid, t]));
  let conflicted = new Set();
  // Listing Status renamed or removed: a section alone never moves a stage (plan Review Focus 2).
  // Present but empty still uses the section (D69); absent on the task, or missing from every
  // task on a full read, leaves stages, pitch outcomes and new jobs alone.
  const statusGone = (run.missing || []).indexOf('Listing Status') !== -1;
  const hasStatus = t => !statusGone && !!t.fields && Object.prototype.hasOwnProperty.call(t.fields, 'Listing Status');
  let noStatus = 0;

  const log = (owner, field, oldV, newV, note) => Object.assign({ at: now, field: field || null, old_value: oldV === undefined ? null : oldV,
    new_value: newV === undefined ? null : newV, note: note || null, source: 'Asana', run_id: sr.id }, owner);

  async function save(table, row, patch, changes) {
    if (!Object.keys(patch).length) return true;
    try {
      const r = await client.update(table, { id: row.id }, patch, { version: row.version });
      Object.assign(row, clone(patch), (r && r[0]) || {});
      if (changes.length) await client.insert('changes', changes);
      out.changes += changes.length;
      return true;
    } catch (e) {
      if (e.name !== 'ConflictError') throw e;
      out.errors.push({ what: 'conflict', detail: e.message, row: row.slug || row.id });
      conflicted.add(row.id);
      return false;
    }
  }
  // a pitch is only its task: with that gone it is archived too, never called lost (places.js, pitchRemoved), and a task that comes back brings it back (updateListing)
  const DUPLICATE = 'marked as a duplicate';   // goneWhy, so the page and the database can say which (0094); the next read that finds the task drops both
  const markGone = (p, why) => save('properties', p, Object.assign({ asana: Object.assign({}, p.asana || {}, { gone: now }, why === DUPLICATE ? { goneWhy: 'duplicate' } : {}) }, p.stage === 'Pitch' ? { stage: 'Archived', stage_source: 'Asana' } : {}),
    [log({ property_id: p.id }, null, null, null, 'Asana task gone (' + why + ')')].concat(p.stage === 'Pitch' ? [log({ property_id: p.id }, 'stage', 'Pitch', 'Archived', 'Its Asana task is gone')] : []));
  /* a development: one update; a version conflict reads the row again and builds the patch once more */
  async function saveDev(dev, build) {
    for (let i = 0; i < 2; i++) {
      const { patch, changes } = build(dev);
      if (!Object.keys(patch).length) return true;
      try {
        const r = await client.update('dev_projects', { id: dev.id }, patch, { version: dev.version });
        Object.assign(dev, clone(patch), (r && r[0]) || {});
        if (changes.length) await client.insert('changes', changes);
        out.changes += changes.length;
        return true;
      } catch (e) {
        if (e.name !== 'ConflictError') throw e;
        const fresh = i ? null : ((await client.select('dev_projects', { id: dev.id })) || [])[0];
        if (!fresh) { out.errors.push({ what: 'conflict', detail: e.message, row: dev.slug || dev.id }); conflicted.add(dev.id); return false; }
        Object.keys(dev).forEach(k => { delete dev[k]; });
        Object.assign(dev, fresh);
      }
    }
    return false;
  }
  function slugFor(table, core, gid) {
    let s = P.slugOfCore(core);
    if (slugs[table].has(s)) s = s + '-' + String(gid).slice(-6);
    slugs[table].add(s);
    return s;
  }
  function cacheEntry(t, kind, extra) {
    return Object.assign({ gid: t.gid, project_gid: t.projectGid, kind, section: t.section || null, name: t.name, fields: t.fields || {},
      history: t.history || [], due_on: t.dueOn || null, completed_at: t.completedAt || null, modified_at: t.modifiedAt || null,
      last_seen: now, batch_day: false, property_id: null, pitch_id: null, dev_project_id: null, ignored: false }, extra);
  }

  // a run's record is read by marketing too, and a client's name can be in a buyer's or a tenant's task: only our own side is named in it
  const named = t => MAP.isGvcListing(t) ? t.name : 'Asana task ' + t.gid;

  // a buyer's or tenant's task, by the read or by its stored line: one that is also in a loose project is never a development's loose task, and keeps its line
  const otherSide = gid => { const c = cache.get(gid), t = fresh.get(gid) || (c && c.kind === 'listing' ? c : null); return !!t && !MAP.isGvcListing(t); };

  // the same, or said by the task itself: one that is also in a development's own project is none of its steps, nor is the work under it, and keeps its listing line
  const buyers = t => otherSide(t.gid) || (!!String((t.fields || {})['Deal Side'] || '').trim() && !MAP.isGvcListing(t));

  // more than one development a home could belong to (R12): it joins none, and the run says so, once a task
  const notSure = (t, n) => {
    if (out.errors.some(e => e.what === 'development not sure' && e.gid === t.gid)) return;
    out.errors.push({ what: 'development not sure', gid: t.gid, detail: named(t) + ': ' + n + ' developments are at this address' + (L.asanaTown({ asana: t }) ? '' : ' and Asana names no town for it') + ', so it was joined to neither.' });
  };

  // nor one in another town than the home's: the run names the listing and both towns, once a task
  const awayFrom = (t, town, away) => {
    if (!away || !away.length || out.errors.some(e => e.what === 'development in another town' && e.gid === t.gid)) return;
    if (!MAP.isGvcListing(t)) {   // the town read from its name can be a client's: no town is said
      out.errors.push({ what: 'development in another town', gid: t.gid, detail: named(t) + ': the development at this address is in another town, so it was not joined to it.' });
      return;
    }
    const them = away.map(x => (x.dev.label || x.dev.slug) + ' in ' + x.town).join(' and '), one = away.length === 1;
    out.errors.push({ what: 'development in another town', gid: t.gid, detail: named(t) + ': its town is ' + town + ', and the development' + (one ? '' : 's') + ' at this address ' + (one ? 'is ' : 'are ') + them +
      ', so it was ' + (one ? 'not joined to it.' : 'joined to neither.') });
  };

  /* ---------- developments first: they say which house rows belong where ---------- */
  const devOfListing = {}, devOfLoose = {};
  const allListing = new Map(cacheRows.filter(c => c.kind === 'listing')   // a deleted task's line too: what it filled on its development stays
    .map(c => [c.gid, { gid: c.gid, name: c.name, section: c.section, project_gid: c.project_gid, fields: c.fields || {}, history: c.history || [] }]));
  fresh.forEach((t, g) => allListing.set(g, Object.assign({}, t, { history: t.history || (allListing.get(g) || {}).history || [] })));

  // a duplicate no listing holds is no house or land task of a development
  const siteTasks = Array.from(allListing.values()).filter(t => !L.isDuplicate(t.name) || props.some(p => p.asana_gid === t.gid));

  // nor does one inside a development's own project count, with the work items under it
  const without = (list, drop) => {
    const out = new Set(list.filter(drop).map(t => t.gid));
    for (let n = -1; n !== out.size;) { n = out.size; list.forEach(t => { if (t.parentGid && out.has(t.parentGid)) out.add(t.gid); }); }
    return list.filter(t => !out.has(t.gid));
  };
  const noDuplicates = list => without(list, t => L.isDuplicate(t.name));

  // a client's task in any development's project, with the work under it: it may sit in a loose-task project too, which may not say whose it is.
  // One whose project could not be read this time is known by its stored line, kept without a name
  const nameless = gid => 'Asana task ' + gid, clients = new Set();
  (run.devs || []).forEach(d => { const ours = new Set(without(d.tasks, buyers).map(t => t.gid)); d.tasks.forEach(t => { if (!ours.has(t.gid)) clients.add(t.gid); }); });
  (run.loose || []).forEach(l => { if (l.side && !MAP.isGvcListing({ fields: { 'Deal Side': l.side } })) clients.add(l.gid); });
  const unread = l => { const c = cache.get(l.gid) || {}; return !l.side && c.kind === 'dev' && c.name === nameless(l.gid); };
  const hidden = l => otherSide(l.gid) || clients.has(l.gid) || unread(l);

  for (const d of run.devs || []) {
    let dev = devs.find(x => x.asana_project_gid === d.project.gid);
    const pr = planBy && planBy.get(d.project.gid);
    if (!dev && pr && pr.tick && pr.match && pr.match.devId) {
      const target = devs.find(x => x.id === pr.match.devId && !x.asana_project_gid);
      if (target && await save('dev_projects', target, { asana_project_gid: d.project.gid },
        [log({ dev_project_id: target.id }, 'asana_project_gid', null, d.project.gid, 'Linked to Asana: ' + (d.project.name || d.project.gid))])) dev = target;
    }
    const theirs = new Set(d.tasks.filter(t => clients.has(t.gid)).map(t => t.gid)), notTheirs = list => without(list, t => theirs.has(t.gid) || buyers(t));
    const read = notTheirs(d.tasks).map(t => (t.history ? t : Object.assign({}, t, { history: (cache.get(t.gid) || {}).history || [] })));
    const tasks = noDuplicates(read), steps = d.schedule ? noDuplicates(notTheirs(d.schedule)) : null;
    const batch = MAP.batchDays(tasks);
    read.forEach(t => entries.push(cacheEntry(t, 'dev', { dev_project_id: dev ? dev.id : null,
      batch_day: !!t.completedAt && batch.indexOf(MAP.localDay(t.completedAt)) !== -1 })));
    // a client's task is stored without its name, whatever an earlier read stored of it (its listing line, if it has one, is the listings' to write)
    d.tasks.filter(t => theirs.has(t.gid)).forEach(t => {
      const c = cache.get(t.gid);
      if (!c || c.kind === 'dev' || c.kind === 'loose') entries.push(cacheEntry(Object.assign({}, t, { name: nameless(t.gid), fields: {}, history: [] }), 'dev', { dev_project_id: null }));
    });
    if (!dev) continue;
    const addrs = L.devAddresses(dev, d.project).concat(DA.ofDev(dev).filter(s => s === (dev.facts || {}).address));
    const onIt = siteTasks.filter(t => addrs.some(x => A.sameStreet(t.name, x))).map(t => ({ t, is: homes.ofProject(dev, t, props) }));   // the same street in another town is not this one (R12)
    onIt.forEach(x => { if (x.is.unsure && !x.is.joins && fresh.has(x.t.gid)) notSure(x.t, x.is.n); });
    onIt.forEach(x => { if (!x.is.joins && fresh.has(x.t.gid) && MAP.isGvcListing(x.t)) awayFrom(x.t, L.asanaTown({ asana: x.t }), x.is.away); });
    const atDev = onIt.filter(x => x.is.fills).map(x => x.t);
    const houses = atDev.filter(t => MAP.isGvcListing(t)), lands = atDev.filter(t => !MAP.isGvcListing(t) && answers.get(String(t.gid)) !== false);
    onIt.filter(x => x.is.joins && MAP.isGvcListing(x.t)).forEach(x => { devOfListing[x.t.gid] = dev.id; });
    const needles = looseNeedles([dev, { name: d.project.name }]);
    const loose = (run.loose || []).filter(l => !hidden(l) && namesOne(l.name, needles));
    loose.forEach(l => { devOfLoose[l.gid] = dev.id; });
    if (noAnswers && lands.length) continue;               // a Buy Side task on its street, and nobody can say whose: the development stays as it is
    if (!tasks.length && !theirs.size) continue;        // a project that answers with no tasks is no news: its milestones and schedule stay
    const began = {};
    ['groundbreaking', 'tco'].forEach(k => { const m = (dev.milestones || {})[k]; if (m && (m.off || (m.done && m.source !== 'Asana'))) began[k] = m.off ? null : m.on || null; });
    const res = MAP.devHints({ name: d.project.name || dev.label, family: dev.family }, tasks, { houses, lands, loose, began, dismissed: (dev.asana_map || {}).dismissed }, now);
    // one development's patch, from the row as it stands (built again on the fresh row after a version conflict)
    const build = row => {
      // a hint Matt turned down on the job page stays down (asana_map.dismissed: { key: [gid] })
      const turned = ((row.asana_map || {}).dismissed) || {};
      const raw = res.hints.filter(h => (turned[h.key] || []).indexOf(h.asanaGid) === -1);
      // early batch ticks count once the development is proven on Elliman (sticky), or Matt ticked its listing by hand
      const lu = (row.milestones || {}).listedUnits;
      const proof = !!((row.overview || {}).proofSeen) || !!(lu && lu.done && !lu.off && (lu.source === 'Matt' || !lu.auto));
      const ae = DEVMS.asanaEntries(raw, res.early, proof);
      const passed = new Set(ae.passedGids);
      const early = (res.early || []).filter(e => !passed.has(e.gid));
      const mg = DEVMS.merge(row.milestones || {}, 'Asana', ae.entries);
      const filled = mg.milestones;
      const hints = raw.filter(h => !(filled[h.key] && (filled[h.key].done || filled[h.key].off)));   // a filled or turned-down key is no suggestion
      const next = Object.assign({ key: null, name: null, dueOn: null }, DEVMS.nextOf(tasks, res.mapped, early.map(e => e.gid)) || {},
        { family: res.family, slips: res.slips, early });
      const patch = {}, changes = [];
      if (mg.changed.length) {
        patch.milestones = filled;
        // a changes row only when a key's done, day or source moved (not its evidence)
        mg.changed.filter(c => !(c.was && c.now && c.was.done === c.now.done && c.was.on === c.now.on && c.was.source === c.now.source)).forEach(c => {
          const why = c.now ? (c.now.note ? (/^Asana: /.test(c.now.note) ? c.now.note.replace(/^Asana: /, 'Filled from Asana: ') : 'Filled from Asana: ' + c.now.note) : 'Filled from Asana')
            : 'No longer ticked in Asana';
          changes.push(log({ dev_project_id: row.id }, 'milestones', c.was && theirs.has(c.was.asanaGid) ? { done: c.was.done, on: c.was.on, source: c.was.source } : c.was, c.now, (DEV_LABEL[c.key] ? DEV_LABEL[c.key] + ': ' : '') + why));
        });
      }
      if (!eq(hints, row.milestone_hints || [])) {
        patch.milestone_hints = hints;
        changes.push(log({ dev_project_id: row.id }, 'milestone_hints', (row.milestone_hints || []).length, hints.length,
          hints.length + ' milestone' + (hints.length === 1 ? '' : 's') + ' suggested from Asana'));
      }
      // a step changed from the workspace since this read began (dev-asks.js keepSteps): what was read may be from before it, so the next read says.
      // No read takes an hour: a stamp further ahead than that came from a PC whose clock was wrong, and counts for nothing
      const ahead = Date.parse((row.overview || {}).askedAt) - Date.parse(now), older = ahead >= 0 && ahead < 3600000;
      if (!older && !eq(next, row.next_milestone)) patch.next_milestone = next;
      const schedule = steps && !older ? { tasks: steps } : row.schedule;
      if (schedule !== row.schedule && !eq(schedule, row.schedule)) patch.schedule = schedule;
      // every open work item with a target date, earliest first (the board's next and overdue), the milestones Asana has open, how many steps are done, and the day the last one was finished; only these keys of overview
      const ov = Object.assign({}, row.overview || {}, { open: openOf(schedule), asanaOpen: older ? (row.overview || {}).asanaOpen : DEVMS.openIn(tasks, res.mapped, ae.entries), steps: stepsOf(schedule), lastDone: lastDoneOf(schedule) });
      if (!eq(ov, row.overview || {})) patch.overview = ov;
      const mu = matchUpdate(row, GM.check(Object.assign({}, row, { milestones: filled }), { asana: { tasks, early }, now }), now, { dev_project_id: row.id }, sr.id);
      if (mu) {
        patch.match = mu.match;
        mu.changes.forEach(c => { if (theirs.has(String(c.old_value || c.new_value).split(':').pop())) c.note = 'Mismatch cleared: a task that is no step of this development'; });
        changes.push(...mu.changes);
      }
      return { patch, changes };
    };
    await saveDev(dev, build);
  }
  /* a development whose Asana project is deleted, or shut to us: that is its one Errors line (M47), and a deleted project's steps stop counting as late.
     Asana has to say so at two reads, so one wrong answer wipes nothing: the first is kept in overview.projectLost. The line goes when the project is read
     again, is no longer the one linked, or the development isn't a live one any more; a read that failed any other way says nothing */
  const lost = run.devsLost || {}, answered = new Set((run.devs || []).map(d => d.project.gid));
  for (const dev of devs) {
    const gid = dev.asana_project_gid, live = isLiveDev(dev), why = (gid && live && lost[gid]) || null;
    if (!why && !((dev.overview || {}).projectLost || ((dev.match || {}).list || []).some(m => m.code === 'M47')) || !why && gid && live && !answered.has(gid)) continue;
    await saveDev(dev, row => {
      const was = (row.overview || {}).projectLost, same = was && was.project === gid, patch = {}, ov = Object.assign({}, row.overview || {});
      let list = null;
      if (!why) { delete ov.projectLost; list = ((row.match || {}).list || []).filter(m => m.code !== 'M47'); }
      else {
        if (!same) ov.projectLost = { project: gid, at: now };
        else if (Date.parse(now) - Date.parse(was.at) >= LOST_MS) {
          list = GM.check(row, { asana: { tasks: [] }, lost: { why, project: gid, on: MAP.localDay(was.at) }, now });
          if (why === 'deleted') ov.open = [];
        }
      }
      if (!eq(ov, row.overview || {})) patch.overview = ov;
      const mu = list && matchUpdate(row, list, now, { dev_project_id: row.id }, sr.id);
      if (mu) patch.match = mu.match;
      return { patch, changes: mu ? mu.changes : [] };
    });
  }
  (run.loose || []).filter(l => !clients.has(l.gid) && (otherSide(l.gid) || !hidden(l))).forEach(l => entries.push(cacheEntry(Object.assign({}, l, { fields: {} }), 'loose', { dev_project_id: devOfLoose[l.gid] || null })));
  // one that only a loose-task project shows us: its line is kept without a name, as above
  (run.loose || []).filter(l => clients.has(l.gid)).forEach(l => {
    const c = cache.get(l.gid);
    if (!c || ((c.kind === 'dev' || c.kind === 'loose') && c.name !== nameless(l.gid))) entries.push(cacheEntry(Object.assign({}, l, { name: nameless(l.gid), fields: {} }), 'loose', { dev_project_id: null }));
  });
  const listingTasks = siteTasks;   // MAP.maybeOurs's TJ New Dev listings
  // a deleted task or a duplicate says nothing about who sold a home. Deleted: not in this full read, or not seen since the last one (the deal records' rule, closings.js)
  const lastFull = run.full ? null : ((await client.select('sync_runs', { kind: 'asana', ok: true, 'totals->>full': 'true' }, 'started_at', { order: 'started_at.desc', limit: 1 }).catch(() => [])) || [])[0];   // not known: every line counts
  const inAsana = t => fresh.has(t.gid) || (!run.full && !(lastFull && Date.parse((cache.get(t.gid) || {}).last_seen) < Date.parse(lastFull.started_at)));
  const sellers = siteTasks.filter(t => inAsana(t) && t.section !== GONE_SECTION && !L.isDuplicate(t.name));

  /* ---------- listings ---------- */
  const factsOf = t => { const f = MAP.factsOf(t); delete f.kind; return f; };

  // the place's newest list-side deal (that passes `has`): a new deal there takes its place facts from the newest live
  // one, and its folder from the newest that has one of the home's (never another listing's own year folder): D166
  const newestOn = (placeId, has) => props.filter(p => p.place_id === placeId && p.side !== 'buy' && (!has || has(p)))
    .reduce((m, p) => (!m || String(p.created_at || '') >= String(m.created_at || '') ? p : m), null);

  /* a house joins its lot (D169), and its place with it when the place had no development; the log says both, so both can be undone */
  const joinedNote = (dev, place) => 'Joined the development ' + dev.label + ' (the same address)' + (place && !place.dev_project_id ? '. Its place joined too' : '');
  async function joinPlace(place, dev) {
    if (!place || place.dev_project_id) return;
    await client.update('places', { id: place.id }, { dev_project_id: dev.id });
    place.dev_project_id = dev.id;
  }

  /* opt.side 'buy' (our own purchase); opt.placeId the place matchTask named (a repeat deal) */
  async function createListing(t, stage, pitch, entry, opt) {
    const side = (opt && opt.side) || 'list', buy = side === 'buy';
    const a = L.addrOf(t.name);
    let core = { address: a.street, unit: a.unit || '' };
    // a development at this street: "House 2" is its lot's (D169), a house with no unit there is that development's (D141); never another town's (R12)
    const found = devOfListing[t.gid] ? { dev: null } : homes.at(core, L.asanaTown({ asana: t }), props);
    if (found.unsure) notSure(t, found.n);
    if (!(buy && found.lot)) awayFrom(t, L.asanaTown({ asana: t }), found.away);
    const atDev = buy && found.lot ? null : found.dev, lot = found.lot ? atDev : null;
    let facts = {};
    const f0 = factsOf(t);
    Object.keys(f0).forEach(k => { facts = F.applyFact(facts, k, 'Asana', f0[k]).facts; core[k] = facts[k].value; });
    if (a.town && !core.city && !core.neighborhood) core.city = a.town;
    core.facts = facts;
    const agents = MAP.agentsOf(t, initials, roster);
    if (agents.ids.length) core.suggestedAgentIds = agents.ids;
    const kind = MAP.factsOf(t).kind || 'sale';
    const devId = devOfListing[t.gid] || (atDev && atDev.id) || null;
    const place = (opt && opt.placeId && places.places.find(x => x.id === opt.placeId)) ||
      // a development's house and our own purchase are known by their address; any other new listing takes a place only in its own town (R11)
      await findOrMakePlace(client, places, Object.assign({ core, market: t.market || null, devId: lot ? null : devId }, buy || devId ? {} : { rows: props, town: L.asanaTown({ asana: t }) }));
    // never the facts or the folder of a listing Asana puts in another town, though it sits on this place
    const near = p => L.townsAgree(t, L.asanaTown(p));
    const prev = !buy && place ? newestOn(place.id, p => near(p) && GP.LIVE.indexOf(p.stage) !== -1) : null;
    const folderOf = !buy && place ? newestOn(place.id, p => near(p) && !!p.drive_folder && !DR.LISTING_FOLDER.test(p.drive_folder.split('/').pop())) : null;
    const fill = prev ? GP.inherit(prev.core, core, { building: !!(place && place.building_id) }) : core;
    const inherited = Object.keys(fill).filter(k => k !== 'facts' && !(k in core));
    core = fill;
    const row = { slug: slugFor('properties', core, t.gid), label: N.baseName(t.name) || P.labelOf(core), core, kind, market: t.market || null, stage,
      stage_source: 'Asana', units: core.unit ? [core.unit] : [], asana_gid: t.gid, asana: snapshotOf(t), milestones: MAP.datesOf(t, t.history, now),
      folder_state: 'unlinked', dev_project_id: devId || (buy && place && place.dev_project_id) || null, place_id: place ? place.id : null, side };
    if (folderOf) { row.drive_folder = folderOf.drive_folder; row.folder_state = folderOf.folder_state || 'unlinked'; }
    if (pitch) row.from_pitch_id = pitch.id;
    const made = (await client.insert('properties', row))[0];
    props.push(made);
    entry.property_id = made.id;
    const own = { property_id: made.id };
    const changes = [log(own, null, null, null, pitch ? 'Pitch won in Asana' : 'Found in Asana'), log(own, 'stage', null, stage), log(own, 'kind', null, kind)]
      .concat(Object.keys(f0).map(k => log(own, k, null, core[k])))
      .concat(inherited.map(k => log(own, k, null, core[k], 'From the earlier deal at this place')));
    if (buy) changes.push(log(own, 'side', null, 'buy', 'Our own purchase'));
    if (folderOf) changes.push(log(own, 'drive_folder', null, row.drive_folder, 'The folder of the earlier deal at this place'));
    if (atDev) changes.push(log(own, 'dev_project_id', null, atDev.id, buy ? 'Our own purchase for the development ' + atDev.label : joinedNote(atDev, lot && place)));
    if (lot) await joinPlace(place, lot);
    await client.insert('changes', changes);
    // a single-family new development (no house listing of its own yet) is this house: one job (D141);
    // never our purchase of its land, which doesn't keep a listing from becoming the house either
    // (nor a task with a unit: "House 2" is not the lot, D169)
    if (!buy && atDev && !a.unit && !atDev.house_listing_id && !props.some(p => p.id !== made.id && p.dev_project_id === atDev.id && p.stage !== 'Archived' && p.side !== 'buy')) {
      await save('dev_projects', atDev, { house_listing_id: made.id },
        [log({ dev_project_id: atDev.id }, 'house_listing_id', null, made.id, 'Made one job: this development is the single-family house ' + (made.label || a.street))]);
    }
    out.created++; out.changes += changes.length;
    return made;
  }

  async function createPitch(t, entry) {
    const a = L.addrOf(t.name);
    const core = { address: a.street, unit: a.unit || '' };
    if (a.town) core.city = a.town;
    const agents = MAP.agentsOf(t, initials, roster);
    if (agents.ids.length) core.suggestedAgentIds = agents.ids;
    const on = t.fields['🗓️ Pitch'] ? String(t.fields['🗓️ Pitch']).slice(0, 10) : null;
    const made = (await client.insert('pitches', { slug: slugFor('pitches', core, t.gid), label: P.labelOf(core), market: t.market || null,
      pitched_on: on, core, asana_gid: t.gid, outcome: 'open' }))[0];
    pitches.push(made);
    entry.pitch_id = made.id;
    await client.insert('changes', [log({ pitch_id: made.id }, null, null, null, 'Found in Asana')]);
    out.created++; out.changes++;
  }

  // only a listing that was a pitch here goes back to one, and only once its task is in Leads again (a status can lag behind the section)
  async function wasPitch(p, t) {
    if (t.section && MAP.norm(t.section) !== MAP.norm('Leads')) return false;
    const was = await client.select('changes', { property_id: p.id, field: 'stage' }, 'old_value,new_value', { limit: 200 }).catch(e => {
      const say = 'A listing back in Leads in Asana stays a listing until the nightly read: whether it was a pitch here couldn\'t be read'; console.log('asana: ' + say + ' (' + e.message + ')'); out.errors.push({ what: 'warning', detail: say + '.' }); return [];
    });
    return (was || []).some(c => c.old_value === 'Pitch' || c.new_value === 'Pitch');
  }

  async function updateListing(p, t, stage, link, fromPitch, second) {
    // a read without the Deal Side field: nothing says whose side it is, so a new name waits until it does (one the workspace itself gave it is ours)
    const held = (p.asana || {}).name || p.label;
    if (p.side !== 'buy' && held && t.name !== held && !String((t.fields || {})['Deal Side'] || '').trim() && !askOf(p, t)) t = Object.assign({}, t, { name: held });
    const own = { property_id: p.id };
    let core = clone(p.core) || {};
    const patch = {}, changes = [];
    if (link) { patch.asana_gid = t.gid; changes.push(log(own, 'asana_gid', null, t.gid, fromPitch ? 'Pitch won in Asana' : 'Linked to Asana')); }
    // old library rows were saved without a market; Asana's project says which one it is
    if (!p.market && t.market) { patch.market = t.market; changes.push(log(own, 'market', null, t.market)); }
    if (fromPitch && p.from_pitch_id !== fromPitch.id) { patch.from_pitch_id = fromPitch.id; changes.push(log(own, 'from_pitch_id', p.from_pitch_id || null, fromPitch.id)); }
    // a lost pitch archives, and comes back when Asana takes it up again (decision 27); a deal
    // Matt archived (stage_source 'Matt') stays archived: Asana itself never maps to Archived
    if (p.stage === 'Pitch' && stage === 'Off market') {
      patch.stage = 'Archived'; patch.stage_source = 'Asana';
      changes.push(log(own, 'stage', 'Pitch', 'Archived', snapshotOf(t, p.asana, Date.parse(now)).offWhy === 'mistake' ? 'Added by mistake' : 'Pitch lost'));
    } else if (p.stage === 'Archived' && p.stage_source === 'Asana' && (stage === 'Pitch' || ACTIVE.indexOf(stage) !== -1)) {
      patch.stage = stage;
      changes.push(log(own, 'stage', 'Archived', stage, 'Pitch back in Asana'));
    } else if (stage === 'Pitch' && p.stage === 'Prep' && !link && p.stage_source === 'Asana' && await wasPitch(p, t)) {   // "We won it" was a mistake: back in Leads in Asana, back to a pitch here
      patch.stage = 'Pitch';
      changes.push(log(own, 'stage', 'Prep', 'Pitch', 'Back in Leads in Asana'));
    } else if (stage && stage !== 'Pitch' && p.stage !== 'Archived' && p.stage !== stage) {
      patch.stage = stage; patch.stage_source = 'Asana';
      changes.push(log(own, 'stage', p.stage || null, stage));
    } else if (link && p.stage === stage && p.stage_source !== 'Asana') patch.stage_source = 'Asana';

    // Sale or Rental put right in Asana while it is still a pitch (nothing is made from it yet): followed, unless that home has a live one of that kind
    const kind = (patch.stage || p.stage) === 'Pitch' && stage === 'Pitch' && p.side !== 'buy' ? MAP.factsOf(t).kind : null;
    if (kind && kind !== (p.kind || 'sale') && !props.some(x => x.id !== p.id && x.side !== 'buy' && (x.kind || 'sale') === kind && GP.LIVE.indexOf(x.stage) !== -1 && x.place_id && x.place_id === p.place_id)) {
      patch.kind = kind; changes.push(log(own, 'kind', p.kind || 'sale', kind));
    }

    // facts: values typed before v2 have no record yet; DE's own become DE's, the rest only fill gaps (D79)
    let facts = core.facts || {};
    const f0 = factsOf(t);
    Object.keys(f0).forEach(k => {
      // a value edited in a tool since the last run is Matt's; one with no record yet is legacy
      // (or DE's, for DE's own facts on a DE-linked job) and only fills gaps (D78, D79)
      facts = F.adoptEdit(facts, k, core[k], p.de_listing_id && DE_KEYS.indexOf(k) !== -1 ? 'DE' : 'legacy');
      facts = F.applyFact(facts, k, 'Asana', f0[k]).facts;
      const shown = facts[k].value;
      if (!eq(core[k], shown)) { changes.push(log(own, k, core[k], shown)); core[k] = shown; }
    });
    /* a price emptied in Asana goes here too, so a listing never keeps an old one. Only Asana's own, and only where this same task held one at the last
       read or was given it from the listing's page since (priceAsk): a new task's blank takes nothing away (D167) */
    const last = p.asana || {}, was$ = n => !!Number((last.fields || {})[n]);
    if (last.gid === t.gid) [['price', ['💵 Current Price', '💵 Original Price']], ['originalPrice', ['💵 Original Price']]].forEach(([k, names]) => {
      const said = ((facts[k] || {}).bySource || {}).Asana;
      if (k in f0 || said === undefined || !names.every(n => n in (t.fields || {})) || !(names.some(was$) || (last.priceAsk && Number(last.priceAsk.to) === Number(said)))) return;
      facts = F.takeBack(F.adoptEdit(facts, k, core[k], 'legacy'), k, 'Asana');   // one typed in a tool since is Matt's first, as above, so it stays
      const shown = facts[k] ? facts[k].value : null;
      if (!eq(core[k], shown)) { changes.push(log(own, k, core[k], shown, 'Emptied in Asana')); if (shown === null) delete core[k]; else core[k] = shown; }
    });
    if (Object.keys(facts).length || core.facts) core.facts = facts;
    const a = L.addrOf(t.name);
    if (a.town && !core.city && !core.neighborhood) core.city = a.town;
    // another task behind this listing: what it had stays until the new task has its own (D167)
    const ms = MAP.datesOf(t, t.history, now, { said: dayGiven.get(p.id + ' ' + t.gid) }), old = p.milestones || {};
    const kept = settleKept(keptOf(p, t, homes), t, patch.stage || p.stage, ms, now);
    const agents = kept.agents || MAP.agentsOf(t, initials, roster).ids;
    if (!eq(agents, core.suggestedAgentIds || [])) {
      changes.push(log(own, 'suggestedAgentIds', core.suggestedAgentIds || [], agents));
      if (agents.length) core.suggestedAgentIds = agents; else delete core.suggestedAgentIds;
    }
    // the task's name is the deal's name; a rename to a new unit or street moves the deal, and its place (stage 2)
    // (a pipeline task of a known home names it only when it reads exactly "House <lot>" on the listing's own street, D167)
    const home = homes.of(t.gid);
    const ask = askOf(p, t);
    const nf = home && !homes.names(home, t.name, core) ? { label: p.label, core, changes: [], moved: false } : nameFlow(Object.assign({}, p, { core }), t.name, ask);
    core = nf.core;
    if (ask && nf.changes.some(c => c.field === 'unit' && !c.new) && (p.units || []).length) patch.units = [];   // the posts look there when the address names no unit
    // a client's name can be in a buyer's or a tenant's task, as it was or as it is now: the log says it was renamed, not from what to what
    // (nor the old one of a listing a client's task held until now, or until its side was put right: the snapshot remembers, until the name changes)
    const ours = MAP.isGvcListing(t), wasTheirs = !!(p.asana && p.asana.fields && (!MAP.isGvcListing(p.asana) || p.asana.wasTheirs));
    const said = v => (ours ? v : null), was = v => (ours && !wasTheirs ? v : null);
    nf.changes.forEach(c => changes.push(log(own, c.field, was(c.old), said(c.new), c.note)));
    if (nf.label !== p.label) { patch.label = nf.label; changes.push(log(own, 'label', was(p.label || null), said(nf.label), ours ? undefined : 'Renamed in Asana')); }
    // a row from before places, or one linked by hand: its place, found or made, at the address its name gives now
    if (!p.place_id) {
      const place = await findOrMakePlace(client, places, { core: nf.moved ? core : (p.core || {}), market: p.market || t.market || null, devId: p.dev_project_id || devOfListing[t.gid] || null });
      if (place) { patch.place_id = place.id; changes.push(log(own, 'place_id', null, place.id)); }
    } else if (nf.moved) {
      const placeId = await followRename(client, places, { deal: p, core, market: p.market || t.market || null, devId: p.dev_project_id || null,
        others: props.filter(x => x.place_id === p.place_id && x.id !== p.id) });
      if (placeId && placeId !== p.place_id) { patch.place_id = placeId; changes.push(log(own, 'place_id', p.place_id, placeId)); }
    }
    if (!eq(core, p.core)) patch.core = core;

    // another task's checklist is never carried by the snapshot itself: only `kept` may keep it
    const other = p.asana && p.asana.gid && p.asana.gid !== t.gid;
    const snap = snapshotOf(t, other ? Object.assign({}, p.asana, { checklist: [] }) : p.asana, Date.parse(now));
    if (kept.checklist) snap.checklist = kept.checklist;
    if (Object.keys(kept).length) snap.kept = kept;
    if (ours && wasTheirs && nf.label === p.label) snap.wasTheirs = true;
    if (ask) snap.nameAsk = String(ask.id);
    if (p.asana && p.asana.gone) changes.push(log(own, null, null, null, 'Asana task back'));
    if (!eq(snap, p.asana)) patch.asana = snap;
    if (!eq(ms, old)) {
      patch.milestones = ms;
      Object.keys(Object.assign({}, old, ms)).forEach(k => {
        const a1 = old[k] && old[k].on, b1 = ms[k] && ms[k].on;
        if (a1 !== b1) changes.push(log(own, k, a1 || null, b1 || null));
      });
    }
    if (devOfListing[t.gid] && p.dev_project_id !== devOfListing[t.gid]) {
      patch.dev_project_id = devOfListing[t.gid];
      changes.push(log(own, 'dev_project_id', p.dev_project_id || null, devOfListing[t.gid]));
    }
    // a house of a known lot that belongs to no development yet joins it (D169)
    const town = L.asanaTown({ asana: t }) || core.city;
    const its = p.side !== 'buy' && p.stage !== 'Archived' && !p.dev_project_id && !patch.dev_project_id ? homes.at(core, town, props) : null, lot = its && its.lot ? its.dev : null;
    if (its && its.lot) awayFrom(t, town, its.away);
    const lotPlace = lot && places.places.find(x => x.id === (patch.place_id || p.place_id));
    if (lot) { patch.dev_project_id = lot.id; changes.push(log(own, 'dev_project_id', null, lot.id, joinedNote(lot, lotPlace))); }
    const saved = await save('properties', p, patch, changes);
    // someone saved the listing meanwhile. A person's "Fix the address" can't wait for the next time the task changes: the row is read again, once
    if (!saved && ask && !second) {
      const fresh = ((await client.select('properties', { id: p.id })) || [])[0];
      if (fresh && String(fresh.asana_gid) === String(t.gid)) {   // still this task's listing
        Object.keys(p).forEach(k => { delete p[k]; });
        Object.assign(p, fresh); conflicted = new Set(Array.from(conflicted).filter(id => id !== p.id));
        return updateListing(p, t, stage, link, fromPitch, true);
      }
    }
    if (saved && lot) await joinPlace(lotPlace, lot);
    // the place's name is its newest list-side deal's
    if (saved && 'label' in patch && p.place_id && newestOn(p.place_id) === p) {
      const pl = places.places.find(x => x.id === p.place_id);
      if (!pl || pl.label !== nf.label) {
        await client.update('places', { id: p.place_id }, { label: nf.label });
        if (pl) pl.label = nf.label;
      }
    }
  }

  async function updatePitch(pitch, t, link) {
    const on = t.fields['🗓️ Pitch'] ? String(t.fields['🗓️ Pitch']).slice(0, 10) : null;
    const patch = {}, changes = [];
    if (link) { patch.asana_gid = t.gid; changes.push(log({ pitch_id: pitch.id }, 'asana_gid', null, t.gid, 'Linked to Asana')); }
    if (on && on !== pitch.pitched_on) { patch.pitched_on = on; changes.push(log({ pitch_id: pitch.id }, 'pitched_on', pitch.pitched_on || null, on)); }
    await save('pitches', pitch, patch, changes);
  }

  /* link to an existing row, or make one; never two jobs at one address */
  async function linkOrCreate(t, stage, kind, planMatch, entry) {
    const live = L.matchTask(t, { properties: props, pitches }, kind);
    const m = planMatch && (planMatch.propertyId || planMatch.pitchId) ? planMatch : live;
    if (kind === 'pitch') {
      const target = m.pitchId && pitches.find(x => x.id === m.pitchId && !x.asana_gid);
      if (target) { entry.pitch_id = target.id; return updatePitch(target, t, true); }
      if (m.tie) { out.unlinked.push({ gid: t.gid, name: t.name, why: 'more than one pitch at this address' }); return; }
      return createPitch(t, entry);
    }
    const target = m.propertyId && props.find(x => x.id === m.propertyId && !x.asana_gid);
    if (target) { entry.property_id = target.id; return updateListing(target, t, stage, true); }
    if (live.taken) { out.unlinked.push({ gid: t.gid, name: t.name, why: 'same address', propertyId: live.taken }); return; }
    if (live.tie) { out.unlinked.push({ gid: t.gid, name: t.name, why: 'more than one job at this address' }); return; }
    return createListing(t, stage, null, entry, { placeId: live.newDeal });
  }

  /* D88: was this ignore the old automatic rule's? Only a task that was off market before the day of the
     first Asana run (so it was set aside when first met) and that no stored run ever listed as not linked
     (the Match page's Ignore works on those lines only). The earlier runs are read once, when needed. */
  let earlier = null;
  async function setAsideBySync(t, off) {
    if (!earlier) {
      const rows = await client.select('sync_runs', { kind: 'asana' }, 'started_at,totals', { order: 'started_at.asc' }) || [];
      const listed = new Set();
      rows.forEach(r => ((r.totals || {}).unlinked || []).forEach(u => { if (u && u.gid) listed.add(String(u.gid)); }));
      earlier = { first: rows.length ? MAP.localDay(rows[0].started_at) : null, listed };
    }
    return !earlier.listed.has(String(t.gid)) && !!earlier.first && !!off.on && off.on < earlier.first;
  }

  async function oneTask(t, c, entry) {
    const st = MAP.stageOf(t);
    const prop = props.find(p => p.asana_gid === t.gid);
    const pitch = pitches.find(p => p.asana_gid === t.gid);
    if (prop) entry.property_id = prop.id;
    if (pitch) entry.pitch_id = pitch.id;
    // marked "[Duplicate]" (D167): makes and links to nothing; a listing it holds freezes and is marked gone once
    if (L.isDuplicate(t.name)) {
      if (prop && prop.stage !== 'Archived' && !(prop.asana && prop.asana.gone)) await markGone(prop, DUPLICATE);
      else if (prop && (prop.asana || {}).gone && prop.asana.goneWhy !== 'duplicate') await save('properties', prop, { asana: Object.assign({}, prop.asana, { goneWhy: 'duplicate' }) }, []);   // gone already, for another reason or before the reason was kept
      return;
    }
    // a buyer's or a tenant's task: a listing or a pitch it is behind takes nothing from it, its name above all (the listing is listed below)
    if (prop ? theirTask(prop, t) : pitch && (MAP.isClientSide(t) || noSide(t))) return;
    if (!prop && homes.of(t.gid) && !homes.fresh(t, props)) return;   // a home the workspace knows: never a second listing (listed below)
    if (st.unknown) { out.errors.push({ what: 'unknown status', detail: 'Listing Status not known yet: "' + st.unknown + '"', gid: t.gid }); return; }
    if (!hasStatus(t)) {                                // no Listing Status field: facts and snapshot only
      noStatus++;
      if (prop) return updateListing(prop, t, null, false);
      if (pitch) return updatePitch(pitch, t, false);
      return;
    }
    if (prop) {
      await updateListing(prop, t, st.stage, false);
      // an open pitch on the same task, now at Prep or later: won, and its job is the one already linked (tune-up A3)
      if (pitch && pitch.outcome === 'open' && WON.indexOf(st.stage) !== -1) {
        await save('pitches', pitch, { outcome: 'won', won_property_id: prop.id },
          [log({ pitch_id: pitch.id }, 'outcome', 'open', 'won', 'Asana: ' + (t.fields['Listing Status'] || t.section) + '; the job already linked to this task')]);
      }
      return;
    }
    if (pitch) {
      if (WON.indexOf(st.stage) !== -1 && pitch.outcome !== 'won') {
        // the job may already be there (a starter row at the address): link it, never a second one
        const live = L.matchTask(t, { properties: props, pitches }, 'listing');
        if (live.taken || live.tie) {
          out.unlinked.push({ gid: t.gid, name: t.name, why: live.taken ? 'same address' : 'more than one job at this address', propertyId: live.taken });
          return;
        }
        let made = live.propertyId && props.find(x => x.id === live.propertyId && !x.asana_gid);
        if (made) { entry.property_id = made.id; await updateListing(made, t, st.stage, true, pitch); }
        else made = await createListing(t, st.stage, pitch, entry, { placeId: live.newDeal });
        await save('pitches', pitch, { outcome: 'won', won_property_id: made.id },
          [log({ pitch_id: pitch.id }, 'outcome', pitch.outcome, 'won', 'Asana: ' + (t.fields['Listing Status'] || t.section))]);
      } else if (st.stage === 'Off market' && pitch.outcome === 'open') {
        await save('pitches', pitch, { outcome: 'not won' },
          [log({ pitch_id: pitch.id }, 'outcome', 'open', 'not won', 'Asana: ' + (t.fields['Listing Status'] || t.section))]);
      } else await updatePitch(pitch, t, false);
      return;
    }
    if (planBy && !MAP.isClientSide(t) && !noSide(t)) {
      const pr = planBy.get(t.gid);
      if (!pr) {                                        // not on the plan: cached; closed ones decided for good
        if (MAP.isGvcListing(t) && CLOSED.indexOf(st.stage) !== -1) entry.ignored = true;
        return;
      }
      if (!pr.tick) { entry.ignored = true; return; }   // Matt left it out
      // the task may have moved since the plan was made: its stage now decides pitch or listing
      if (st.stage === 'Pitch') return t.fields['🗓️ Pitch'] ? linkOrCreate(t, 'Pitch', 'pitch', pr.kind === 'pitch' ? pr.match : null, entry) : undefined;
      return linkOrCreate(t, st.stage, 'listing', pr.kind === 'listing' ? pr.match : null, entry);
    }
    // our own purchase, once ops or an admin has said so: a buy deal. The street alone never makes one: a client can be the buyer there
    if (!(c && c.ignored) && answers.get(String(t.gid)) === true && MAP.maybeOurs(t, { places: places.places, tasks: listingTasks, sellers, deals: props })) return createListing(t, st.stage, null, entry, { side: 'buy' });
    if (!MAP.isGvcListing(t)) return;                   // not GVC-listed
    const off = st.stage === 'Off market' ? L.offMarketOf(t, now) : null;
    if (c && c.ignored) {                               // decided (by Matt, or as closed by the old rule)
      if (!(off && off.recent && await setAsideBySync(t, off))) return;
      entry.ignored = false;                            // the old rule's call, looked at again (D88)
    }
    if (st.stage === 'Off market') { if (!off.recent) return; }   // older: left out, not remembered (D88)
    else if (st.stage !== 'Pitch' && ACTIVE.indexOf(st.stage) === -1) { entry.ignored = true; return; }   // first met Sold / Rented: never a job, remembered
    // never guessed from a name with no street number (as on the plan): listed for Matt instead, except a Lead, which often has no address yet
    if (!L.hasNumber(t.name)) { if (st.stage !== 'Pitch') out.unlinked.push({ gid: t.gid, name: t.name, why: 'no street number' }); return; }
    // every Lead is a deal at the Pitch stage, with or without a pitch date (decision 4)
    return linkOrCreate(t, st.stage, 'listing', null, entry);
  }

  for (const t0 of run.listings) {
    const c = cache.get(t0.gid);
    const t = Object.assign({}, t0, { history: t0.history || (c && c.history) || [] });
    const entry = cacheEntry(t, 'listing', { property_id: (c && c.property_id) || null, pitch_id: (c && c.pitch_id) || null, ignored: !!(c && c.ignored) });
    entries.push(entry);
    try { await oneTask(t, c, entry); }
    catch (e) { out.errors.push({ what: 'task', detail: e.message, gid: t.gid }); }
  }

  if (noStatus) out.errors.push({ what: 'no status field', detail: noStatus + ' task' + (noStatus === 1 ? '' : 's') + ' had no Listing Status field' +
    (statusGone ? ' (it is missing from every task: renamed in Asana?)' : '') + ', so no stage was moved from the section alone.' });
  out.ignored = new Set(entries.filter(e => e.ignored).map(e => e.gid));

  /* tasks left unlinked at the address of a job linked to another task */
  entries.filter(e => e.kind === 'listing' && !e.property_id && !e.pitch_id).forEach(e => {
    const t = fresh.get(e.gid);
    if (!t || L.isDuplicate(t.name) || homes.of(e.gid) || !MAP.isGvcListing(t) || out.unlinked.some(u => u.gid === e.gid)) return;
    if (MAP.stageOf(t).stage === 'Off market' && !L.offMarketOf(t, now).recent) return;   // never a job: not Matt's to link (D88)
    const hit = props.find(p => p.asana_gid && p.asana_gid !== e.gid && p.side !== 'buy' && L.sameHome(Object.assign({ market: p.market }, t), p.core, L.asanaTown(p)));
    if (hit) out.unlinked.push({ gid: e.gid, name: t.name, why: 'same address', propertyId: hit.id });
  });
  /* a List-Side task at Prep to In contract that no job or pitch holds: listed as "no job yet" (a Lead
     with no street number is not listed, nor made, until it has one; one with a number, as what
     keeps it out: "same address" while a deal of its kind there is live, L.matchTask), whether
     or not this run read it again (an incremental run skips unchanged tasks, so a task unlinked by hand,
     or one not on the link plan, would otherwise sit unreported; 404 Park S - 6A, 2026-10-21).
     Reported only: nothing is linked or made here. A full read only lists the tasks it read. */
  const listingProjects = o.asanaListings || require('../config.js').DEFAULTS.asana.listings || {};
  const holds = new Set(props.map(p => p.asana_gid).concat(pitches.map(p => p.asana_gid)).filter(Boolean));
  const marketOf = new Map();
  Object.entries(listingProjects).forEach(([m, g]) => marketOf.set(g, m));
  props.forEach(p => { if (p.asana && p.asana.projectGid && p.market) marketOf.set(p.asana.projectGid, p.market); });
  run.listings.forEach(t => { if (t.projectGid && t.market) marketOf.set(t.projectGid, t.market); });
  const known = entries.filter(e => e.kind === 'listing').map(e => ({ e, t: fresh.get(e.gid) || e }))
    .concat(run.full ? [] : cacheRows.filter(c => c.kind === 'listing' && !fresh.has(c.gid)).map(c => ({ e: c, t: c })));
  known.forEach(({ e, t }) => {
    if (e.ignored || holds.has(e.gid) || L.isDuplicate(t.name) || out.unlinked.some(u => u.gid === e.gid)) return;
    const stage = MAP.stageOf(t).stage, home = homes.of(e.gid);
    // could be our own purchase, and nobody has said: asked by our own street there, never by the task's name
    const own = home || noAnswers || answers.has(String(e.gid)) ? null : MAP.maybeOurs(t, { places: places.places, tasks: listingTasks, sellers, deals: props, done: true });   // a finished one too: the track record waits for the answer
    if (own) { out.unlinked.push({ gid: e.gid, name: null, why: OURS_OR_CLIENT, at: own.at, done: stage === 'Sold', beside: !!own.beside, market: t.market || marketOf.get(t.projectGid || t.project_gid) || null }); return; }
    if (home) {                                         // a known home's spare task, whatever its Deal Side: for a person to relink, or ignore
      const row = homes.rowOf(home, props);
      // a buyer's or tenant's task here is said by our own home and its number, never by its own name; nor by the listing's label, which is a task's name too
      const at = devs.find(d => d.slug === home.slug), ours = at && at.label ? at.label + (home.lot ? ' - House ' + home.lot : '') + ' (task ' + e.gid + ')' : null;
      if (CLOSED.indexOf(stage) === -1) out.unlinked.push(Object.assign({ gid: e.gid, name: MAP.isGvcListing(t) ? t.name : ours, home: true, theirs: MAP.isClientSide(t), why: row ? 'same address' : 'no job yet',
        market: t.market || marketOf.get(t.projectGid || t.project_gid) || null }, row ? { propertyId: row.id } : {}));
      return;
    }
    if (!MAP.isGvcListing(t)) return;
    const m = stage === 'Pitch' && L.hasNumber(t.name) ? L.matchTask(Object.assign({}, t, { market: t.market || marketOf.get(t.projectGid || t.project_gid) || null }), { properties: props, pitches }, 'listing') : {};
    const why = ACTIVE.indexOf(stage) !== -1 ? 'no job yet' : stage !== 'Pitch' || !L.hasNumber(t.name) ? null
      : m.taken ? 'same address' : m.tie ? 'more than one job at this address' : 'no job yet';
    if (why) out.unlinked.push(Object.assign({ gid: e.gid, name: t.name, why, market: t.market || marketOf.get(t.projectGid || t.project_gid) || null },
      m.taken ? { propertyId: m.taken } : {}));
  });
  props.filter(p => p.asana_gid && ['Sold', 'Rented', 'Archived'].indexOf(p.stage) === -1 && !(p.asana && p.asana.gone)).forEach(p => {
    const t = fresh.get(p.asana_gid) || cache.get(p.asana_gid);
    if (t && (t.kind || 'listing') === 'listing' && !L.isDuplicate(t.name) && theirTask(p, t)) out.unlinked.push({ gid: p.asana_gid, name: null, why: NOT_OUR_SIDE, propertyId: p.id, market: p.market || null });
  });
  // each unlinked task's market, so the Match page's "Link to a job" offers that market's jobs
  out.unlinked.forEach(u => { const t = fresh.get(u.gid); u.market = (t && t.market) || u.market || null; if (!u.home && !MAP.isGvcListing(t || cache.get(u.gid))) u.name = null; });

  /* ---------- absence is not deletion (plan §8a, D167): a listing whose task did not come back is asked about, and marked
     gone only when Asana says the task is deleted or is in no listing project. Starts from the listings, not the cached
     lines: a line rewritten as 'dev' or 'loose' no longer names its listing.
     The task's own cached line is then set aside (ignored, section "Gone from Asana"), so nothing offers or lists it: every
     reader already skips an ignored line. A line no listing holds is asked about too, and so is one whose listing was marked
     gone before this rule. The read of a task that comes back writes its real line over it. ---------- */
  if (run.full) {
    const inListings = new Set(Object.values(listingProjects).map(String));
    const wasRead = g => (run.readProjects || []).indexOf(g) !== -1;
    const projectOf = p => {
      const c = cache.get(p.asana_gid), snap = p.asana && p.asana.gid === p.asana_gid ? p.asana.projectGid : null;
      return [snap, c && c.project_gid].find(g => g && inListings.has(String(g))) || listingProjects[p.market] || null;
    };
    const missing = props.filter(p => p.asana_gid && p.stage !== 'Archived' && !fresh.has(p.asana_gid) && wasRead(projectOf(p)));
    const lost = missing.filter(p => !(p.asana && p.asana.gone));
    const taken = new Set(entries.filter(e => e.kind !== 'loose' || !otherSide(e.gid)).map(e => e.gid)),   // a buyer's task met only in a loose project keeps its listing line, so it is asked about like any other
       heldBy = new Set(props.map(p => p.asana_gid).filter(Boolean));
    const onOffer = g => { const c = cache.get(g); return !!c && c.kind === 'listing' && !c.ignored && !taken.has(g); };
    const lines = missing.filter(p => p.asana && p.asana.gone).map(p => p.asana_gid)
      .concat(cacheRows.filter(c => !heldBy.has(c.gid) && wasRead(c.project_gid)).map(c => c.gid)).filter(onOffer);
    const asked = await askAll({ asana: o.asana, home: o.home, key: 'listings', now, max: MAX_ASKED,
      lists: [{ gids: lost.map(p => p.asana_gid), max: MAX_LISTINGS_ASKED }, { gids: lines }] });
    // why a task is gone, or null while it is not known to be
    const goneWhy = gid => { const a = asked.of(gid); return a.state === 'deleted' ? 'deleted in Asana'
      : a.state === 'found' && !a.projects.some(g => inListings.has(g)) ? 'moved out of the listings' : null; };
    const setAside = gid => client.update('asana_tasks', { gid }, { ignored: true, section: GONE_SECTION });
    let marked = 0;
    for (const p of lost) {
      const why = goneWhy(p.asana_gid);
      if (!why || !await markGone(p, why)) continue;
      marked++;
      if (onOffer(p.asana_gid)) await setAside(p.asana_gid);
    }
    for (const gid of lines) if (goneWhy(gid)) await setAside(gid);
    out.asked = { asked: asked.asked, waiting: asked.waiting, gone: marked };
  }

  /* ---------- a house lost and listed again: its development opens the new listing ---------- */
  const again = await houseAgain({ client, devs: devs.filter(d => !conflicted.has(d.id)), props, save, log });
  out.errors.push(...again.errors);

  /* ---------- Match, from the rows as they now stand (spec §5) ---------- */
  const ms = await storeMatches({ client, rows: props, now, runId: sr.id, roster, initials, skip: conflicted, devs });
  out.errors.push(...ms.errors);

  /* ---------- the cache: one row per task (a listing row wins over the same task in a 🚧 project),
     in batches with one column list each (PostgREST can't touch a row twice in one batch) ---------- */
  const byGid = new Map();
  entries.forEach(e => { if (!byGid.has(e.gid) || e.kind === 'listing') byGid.set(e.gid, e); });
  // a full read writes every row (deals/closings.js counts a listing task only when that read saw it); the others only what changed
  // and one that met a listing's task only in its 🚧 project, or in a loose one, leaves the listing's line alone (who may read a line goes by its kind and side: 0078). A social post is posts.js's to write, on any
  // read: written here too, it was stored twice each time and a completed post lost the listing it was on. One on no job may still become a 🚧 project's
  const isPost = (c, kind) => !!c && c.kind === 'post' && (kind === 'loose' || !!(c.property_id || c.dev_project_id));
  const rows = Array.from(byGid.values()).filter(r => {
    const c = cache.get(r.gid);
    if (r.kind !== 'listing' && isPost(c, r.kind)) return false;
    if (r.kind === 'loose' && otherSide(r.gid)) return false;
    return run.full || (!sameTask(c, r) && !(c && c.kind === 'listing' && r.kind !== 'listing'));
  });
  for (let i = 0; i < rows.length; i += 500) await client.upsert('asana_tasks', rows.slice(i, i + 500), 'gid', { quiet: true });
}

module.exports = { applyRun, snapshotOf, WHY_FRESH_MS };
