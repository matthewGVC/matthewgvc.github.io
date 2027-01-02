/* ============================================================
   Tests for the Asana sync's reader, link plan and writer
   (helper/asana/read.js, link.js, apply.js, helper/asana-sync.js), on the
   made-up Asana in helper/fixtures/synthetic/asana/ and an in-memory
   database (never the real Asana or the real Supabase).

   Plain Node:  node scripts/test-asana-sync.js
   ============================================================ */
'use strict';

// never this computer's own helper settings
process.env.GVC_HELPER_HOME = require('fs').mkdtempSync(require('path').join(require('os').tmpdir(), 'gvc-asana-sync-'));
const fs = require('fs'), path = require('path'), os = require('os');
const { createAsana } = require('../helper/asana/client.js');
const { readRun } = require('../helper/asana/read.js');
const { makePlan, writePlanFiles, readPlanFile, matchTask } = require('../helper/asana/link.js');
const { applyRun } = require('../helper/asana/apply.js');
const { replayFetch } = require('../helper/asana/replay.js');
const { syncNow, dryRun } = require('../helper/asana-sync.js');
const { ConflictError } = require('../helper/supabase.js');
const MAP = require('../assets/js/asana-map.js');

let pass = 0;
const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}

/* ---------- an in-memory database with the helper client's shape ---------- */
const TABLES = ['properties', 'asana_writes', 'pitches', 'dev_projects', 'changes', 'sync_runs', 'asana_tasks', 'asana_people', 'de_listings', 'places', 'buildings', 'buy_side_answers'];
function fakeDb(seed) {
  const T = {};
  TABLES.forEach(t => { T[t] = []; });
  Object.keys(seed || {}).forEach(k => { T[k] = seed[k].map(r => Object.assign(k === 'asana_tasks' || k === 'asana_people' ? {} : { version: 1 }, r)); });
  let n = 0;
  // 'totals->>full' reads a JSON field, as PostgREST does
  const field = (row, k) => { const j = /^(\w+)->>(\w+)$/.exec(k); return j ? (row[j[1]] || {})[j[2]] : row[k]; };
  const matches = (row, m) => Object.keys(m || {}).every(k => String(field(row, k)) === String(m[k]));
  const copy = x => JSON.parse(JSON.stringify(x));
  const db = {
    T, conflictOn: null,
    ready: () => true,
    calls: [],
    select: async (t, m, cols, o) => {
      db.calls.push({ t, m, cols, o });
      let rows = T[t].filter(r => matches(r, m));
      if (o && o.order) {
        const [f, dir] = o.order.split('.');
        rows = rows.slice().sort((a, b) => (a[f] < b[f] ? -1 : a[f] > b[f] ? 1 : 0) * (dir === 'desc' ? -1 : 1));
      }
      if (o && o.limit) rows = rows.slice(0, o.limit);
      return rows.map(copy);
    },
    insert: async (t, rows) => [].concat(rows).map(r => {
      const x = Object.assign({ id: t + '-' + (++n) }, TABLES.indexOf(t) < 3 ? { version: 1 } : {}, copy(r)); T[t].push(x); return copy(x);
    }),
    upsert: async (t, rows, key) => {
      // like PostgREST: one batch may not name the same row twice
      const keys = [].concat(rows).map(r => r[key]);
      if (new Set(keys).size !== keys.length) throw new Error('ON CONFLICT DO UPDATE command cannot affect row a second time');
      return db.upsertOne(t, rows, key);
    },
    upsertOne: async (t, rows, key) => [].concat(rows).map(r => {
      const hit = T[t].find(x => x[key] === r[key]);
      if (hit) return copy(Object.assign(hit, copy(r)));
      const x = copy(r); T[t].push(x); return copy(x);
    }),
    update: async (t, m, patch, o) => {
      if (db.conflictOn && m.id === db.conflictOn) throw new ConflictError(t);
      const hits = T[t].filter(r => matches(r, m) && (!o || o.version === undefined || r.version === o.version));
      if (o && o.version !== undefined && !hits.length) throw new ConflictError(t);
      hits.forEach(r => { Object.assign(r, copy(patch)); if (r.version !== undefined) r.version++; });
      return hits.map(copy);
    }
  };
  return db;
}

/* ---------- the made-up Asana, cloned per test so each can change it ---------- */
const FIX = path.join(__dirname, '..', 'helper', 'fixtures', 'synthetic', 'asana');
const NYC = '1209188026968555', NJ = '1209188026968552', DEV = '1210736852899934';
const fx = f => JSON.parse(fs.readFileSync(path.join(FIX, f), 'utf8'));
const cfg = { asanaToken: 'tok-test-secret', asana: require('../helper/config.js').DEFAULTS.asana };
const NOW = new Date('2026-10-20T12:00:00Z');
const LATER = '2026-10-20T13:00:00.000Z';

function setField(raw, name, v) {
  let cf = raw.custom_fields.find(c => c.name === name);
  if (!cf) { cf = { gid: 'f-' + name, name, display_value: null, number_value: null, date_value: null, enum_value: null, multi_enum_values: null }; raw.custom_fields.push(cf); }
  Object.assign(cf, { display_value: null, number_value: null, date_value: null, enum_value: null, multi_enum_values: null }, v);
}
const status = (raw, s, section) => {
  setField(raw, 'Listing Status', { enum_value: { name: s }, display_value: s });
  raw.memberships[0].section.name = section || s;
  raw.modified_at = LATER;
};
function clone(raw, gid, name, extra) {
  const x = JSON.parse(JSON.stringify(raw));
  x.gid = gid; x.name = name;
  return Object.assign(x, extra || {});
}

function world() {
  const tasks = { [NYC]: fx('tasks-' + NYC + '.json').data, [NJ]: fx('tasks-' + NJ + '.json').data };
  const nj = tasks[NJ], ny = tasks[NYC];
  // a pitch: a List-Side Lead with a 🗓️ Pitch date in 2026
  const pitch = clone(nj[0], '9000000000901', '40 Pitch Rd, Exampleton');
  setField(pitch, '🗓️ Pitch', { date_value: { date: '2026-09-10' } });
  nj.push(pitch);
  // a Tenant deal, never a job
  const tenant = clone(ny.find(t => t.gid === '9000000000041'), '9000000000902', '50 Tenant Ave - 1A');
  setField(tenant, 'Deal Side', { enum_value: { name: 'Tenant' }, display_value: 'Tenant' });
  ny.push(tenant);
  // section and status disagree on one task (M14 needs both)
  ny.find(t => t.gid === '9000000000023').memberships[0].section.name = 'Active';
  // the land row has a Closing date (D65)
  setField(nj.find(t => t.gid === '9000000000211'), '🗓️ Closing Date', { date_value: { date: '2026-06-30' } });
  return {
    tasks,
    projects: { [DEV]: { gid: DEV, name: '🚧 30 Lot Rd' } },
    subtasks: { '9000000000041': [
      { gid: 's1', name: 'Create Show Sheet', completed: true, completed_at: '2026-09-20T15:00:00.000Z', due_on: null, assignee: { name: 'Agent B' }, parent: { gid: '9000000000041' }, notes: 'SECRET subtask notes' },
      { gid: 's2', name: 'Order Photos', completed: false, completed_at: null, due_on: '2026-10-30', assignee: null, parent: { gid: '9000000000041' } }] },
    stories: { '9000000000041': fx('stories-sample.json').data }
  };
}
const find = (w, gid) => [].concat(...Object.values(w.tasks)).find(t => t.gid === gid);
const asanaOf = (w, extra) => createAsana(cfg, { fetch: replayFetch(FIX, Object.assign({}, w, extra || {})) });
const read = (w, opts) => readRun(Object.assign({ asana: asanaOf(w), cfg, full: true, since: null }, opts || {}));
async function existingOf(db) {
  return { properties: await db.select('properties'), pitches: await db.select('pitches'), devs: await db.select('dev_projects') };
}
const forbidden = ['SECRET', 'Pat Madeup', 'Past client', '41250', '2175000', 'Contract Price', 'GCI', 'Client said', 'Source of Business',
  '555-01', 'a@example.com', '1990-01-02', '1988-05-06', 'buyer wire', 'tok-test-secret'];
const STARTER = { id: 'starter1', slug: '3-sample-ave-4c', label: '3 Sample Ave 4C', stage: 'Live', kind: 'sale', core: { address: '3 Sample Ave', unit: '4C' } };
const DEVROW = { id: 'dev1', slug: '30-lot-rd', label: '30 Lot Rd', market: 'NJ', milestones: {} };

(async () => {
  /* ================= the first link plan (S5, D54) ================= */
  let db = fakeDb({ properties: [STARTER], dev_projects: [DEVROW] });
  let w = world();
  const run1 = await read(w);
  check('read ok', [run1.ok, run1.full], [true, true]);
  check('read: listing tasks of every listing project', run1.listings.length, 22);
  check('read: each listing knows its market', [run1.listings.find(t => t.gid === '9000000000041').market, run1.listings.find(t => t.gid === '9000000000178').market], ['NYC', 'NJ']);
  check('read: subtasks and history for changed tasks', [run1.listings.find(t => t.gid === '9000000000041').subtasks.length,
    run1.listings.find(t => t.gid === '9000000000041').history.map(h => h.type)], [2, ['section', 'status', 'due', 'complete']]);
  const devRead = run1.devs.find(d => d.project.gid === DEV) || { project: {}, tasks: [] };
  check('read: every configured development project, with its tasks', [run1.devs.length, devRead.project.name, devRead.tasks.length], [4, '🚧 30 Lot Rd', 14]);
  check('read: no linked development, no loose tasks kept', run1.loose, []);
  check('read: no missing kept fields on a clean full read', Array.isArray(run1.missing), true);

  const plan = makePlan(run1, await existingOf(db));
  const row = gid => plan.rows.find(r => r.gid === gid);
  const ticked = gid => (row(gid) || {}).tick;
  check('plan: Prep, Live, Accepted offer, In contract are ticked',
    ['9000000000023', '9000000000041', '9000000000054', '9000000000068', '9000000000178', '9000000000189', '9000000000121', '9000000000142'].map(ticked),
    [true, true, true, true, true, true, true, true]);
  check('plan: Sold and Off market come unticked', ['9000000000079', '9000000000090', '9000000000200', '9000000000100', '9000000000110'].map(ticked), [false, false, false, false, false]);
  check('plan: Buy-Side, Tenant, Leads without a pitch date and the 2025 Graveyard import are absent',
    ['9000000000131', '9000000000902', '9000000000010', '9000000000163', '9000000000221', '9000000000211', '9000000000231', '9000000000152'].map(g => !!row(g)),
    [false, false, false, false, false, false, false, false]);
  check('plan: a 2026 pitch is ticked as a pitch', [row('9000000000901') && row('9000000000901').kind, ticked('9000000000901'), row('9000000000901') && row('9000000000901').stage], ['pitch', true, 'Pitch']);
  check('plan: the starter job at the same address is matched', row('9000000000041').match, { propertyId: 'starter1' });
  check('plan: a row says why', typeof row('9000000000023').why, 'string');
  check('plan: the 🚧 project is matched to its development by name', [row(DEV) && row(DEV).kind, row(DEV) && row(DEV).match, ticked(DEV)], ['dev', { devId: 'dev1' }, true]);

  /* the plan as files: Matt unticks a line in the .md and that wins */
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-plan-'));
  const files = writePlanFiles(plan, outDir, '2026-10-20');
  check('plan files written', [path.basename(files.md), path.basename(files.json)], ['asana-link-plan-2026-10-20.md', 'asana-link-plan-2026-10-20.json']);
  let md = fs.readFileSync(files.md, 'utf8');
  check('plan md has a tick box per row', (md.match(/^- \[[ x]\] /gm) || []).length, plan.rows.length);
  check('plan md holds no secrets', forbidden.some(s => md.includes(s)), false);
  fs.writeFileSync(files.md, md.replace(/^- \[x\] (.*`9000000000121`)/m, '- [ ] $1'));
  const reread = readPlanFile(files.md);
  check('plan read back: the unticked line is unticked, the rest kept', [reread.rows.find(r => r.gid === '9000000000121').tick, reread.rows.find(r => r.gid === '9000000000041').tick, reread.rows.length],
    [false, true, plan.rows.length]);

  /* ================= applying the plan ================= */
  let out = await applyRun({ client: db, run: run1, now: NOW, plan });
  const P = gid => db.T.properties.find(p => p.asana_gid === gid);
  check('apply: run logged ok, kind asana', [db.T.sync_runs.length, db.T.sync_runs[0].kind, db.T.sync_runs[0].ok], [1, 'asana', true]);
  check('apply: ticked listings become jobs (starter linked, not duplicated)', [db.T.properties.length, out.created], [8, 8]);
  check('apply: a linked job saved without a market gets the Asana market', P('9000000000041').market, 'NYC');
  check('apply: the starter job gained its Asana link', [P('9000000000041') && P('9000000000041').id, P('9000000000041').stage, P('9000000000041').stage_source], ['starter1', 'Live', 'Asana']);
  const ao = P('9000000000054') || { core: {} };
  check('apply: a new job from Asana', [ao.stage, ao.stage_source, ao.kind, ao.market, ao.core.address, ao.core.unit], ['Accepted offer', 'Asana', 'sale', 'NYC', '4 Sample Ave', '5D']);
  check('apply: facts at Asana\'s rank', [ao.core.price, ao.core.facts && ao.core.facts.price], [880000, { value: 880000, source: 'Asana', bySource: { Asana: 880000 } }]);
  const facts54 = Object.keys(MAP.factsOf(require('../helper/asana/allow.js').keepTask(find(w, '9000000000054'), NYC))).sort();
  const rows54 = db.T.changes.filter(c => c.property_id === ao.id && c.field && facts54.indexOf(c.field) !== -1);
  check('apply: one changes row per fact value, source Asana', [rows54.map(c => c.field).sort(), rows54.every(c => c.source === 'Asana' && c.run_id === db.T.sync_runs[0].id)], [facts54, true]);
  check('apply: deal dates as milestones (planned flagged)', P('9000000000068').milestones.closedOn, { on: '2026-11-30', planned: true });
  check('apply: a rental is a rental', P('9000000000121').kind, 'rental');
  check('apply: an NJ town lands in the city', [P('9000000000178').core.address, P('9000000000178').core.city], ['21 Test Ln', 'Exampleton']);
  check('apply: Asana\'s State is the State fact at Asana\'s rank', [P('9000000000178').core.state, P('9000000000178').core.facts.state],
    ['NJ', { value: 'NJ', source: 'Asana', bySource: { Asana: 'NJ' } }]);
  const snap = P('9000000000023').asana || {};
  check('apply: the snapshot keeps both the status and the section stage (M14)', [P('9000000000023').stage, snap.status, snap.section, snap.stageFromStatus, snap.stageFromSection], ['Prep', 'In Prep to List', 'Active', 'Prep', 'Live']);
  check('apply: the checklist is in the snapshot, each step with its id', P('9000000000041').asana.checklist,
    [{ block: 'prep', steps: [{ name: 'Create Show Sheet', done: true, doneOn: '2026-09-20', who: 'Agent B', gid: 's1' }, { name: 'Order Photos', done: false, doneOn: null, who: null, whoGid: null, gid: 's2' }] }]);
  check('apply: whoever has a step is kept by account only where the read said (none for Agent B, who came with a name alone; null for nobody)', P('9000000000041').asana.checklist[0].steps.map(s => ['whoGid' in s, s.whoGid]), [[false, undefined], [true, null]]);
  {
    const { snapshotOf } = require('../helper/asana/apply.js'), t = { gid: '9', name: 'x', fields: {}, section: 'Active' };
    const of = more => snapshotOf(Object.assign({}, t, more), { gid: '9', assigneeGid: '5' }, 0);
    check('snapshot: who has the task, by account, null for nobody, and left out when the read did not say (never carried over)', [of({ assigneeGid: '7' }).assigneeGid, of({ assigneeGid: null }).assigneeGid, 'assigneeGid' in of({})], ['7', null, false]);
  }
  check('apply: the pitch is a pitches row', [db.T.pitches.length, db.T.pitches[0] && db.T.pitches[0].asana_gid, db.T.pitches[0] && db.T.pitches[0].outcome, db.T.pitches[0] && db.T.pitches[0].pitched_on, db.T.pitches[0] && db.T.pitches[0].market],
    [1, '9000000000901', 'open', '2026-09-10', 'NJ']);
  const cache = gid => db.T.asana_tasks.find(t => t.gid === gid) || {};
  check('apply: every listing task cached, unticked ones ignored', [cache('9000000000079').ignored, cache('9000000000131').ignored, cache('9000000000041').property_id, cache('9000000000901').pitch_id],
    [true, false, 'starter1', db.T.pitches[0].id]);
  check('apply: the cache keeps the kept history only', cache('9000000000041').history.map(h => h.type), ['section', 'status', 'due', 'complete']);
  check('apply: the dev project linked once', db.T.dev_projects[0].asana_project_gid, DEV);
  check('apply: dev tasks cached with their batch day', [db.T.asana_tasks.filter(t => t.kind === 'dev').length, cache('9000000000240').batch_day, cache('9000000000357').batch_day], [14, true, false]);

  /* ---------- duplicate address: never two jobs, the other one listed ---------- */
  check('duplicate address: one job for 12 Dup Street', db.T.properties.filter(p => /^12 Dup/.test(p.core.address)).length, 1);
  check('duplicate address: the long-name task is unlinked, same address', out.unlinked.filter(u => u.gid === '9000000000152').map(u => u.why), ['same address']);

  /* the run after the plan brings in the off-market listings the plan left unticked by its old default (D88:
     off market within 120 days, set aside by the old rule, never listed); then the same run again changes nothing */
  await applyRun({ client: db, run: await read(world()), now: NOW });
  check('D88 after the plan: the recent off-market rows it left unticked by default become jobs at Off market',
    ['9000000000100', '9000000000110'].map(g => (P(g) || {}).stage), ['Off market', 'Off market']);
  let before = db.T.changes.length;
  await applyRun({ client: db, run: await read(world()), now: NOW });
  check('a second identical full run writes no changes', db.T.changes.length, before);

  /* Postgres hands jsonb back with its keys in its own order (shortest first), not the order the helper wrote them:
     an identical run must still write nothing (egress, 2026-12-14: ~2,300 rewrites a day, each returning the whole row) */
  const reorder = x => Array.isArray(x) ? x.map(reorder) : (x && typeof x === 'object')
    ? Object.keys(x).sort((a, b) => a.length - b.length || (a < b ? -1 : a > b ? 1 : 0)).reverse().reduce((o, k) => { o[k] = reorder(x[k]); return o; }, {}) : x;
  ['properties', 'pitches', 'dev_projects'].forEach(t => db.T[t].forEach(r => Object.keys(r).forEach(k => { if (r[k] && typeof r[k] === 'object') r[k] = reorder(r[k]); })));
  const realUpdate = db.update, patched = [];
  db.update = async (t, m, patch, o) => { if (t !== 'sync_runs') patched.push(t + ':' + Object.keys(patch).join(',')); return realUpdate(t, m, patch, o); };
  await applyRun({ client: db, run: await read(world()), now: NOW });
  db.update = realUpdate;
  check('an identical full run over jsonb in another key order writes no row', patched, []);

  /* ================= incremental run ================= */
  w = world();
  status(find(w, '9000000000041'), 'Accepted Offer/Attorney Review');
  const versions = db.T.properties.map(p => [p.id, p.version]);
  const run2 = await read(w, { full: false, since: '2026-10-20T12:30:00.000Z' });
  check('incremental: only the changed task is read', run2.listings.map(t => t.gid), ['9000000000041']);
  before = db.T.changes.length;
  out = await applyRun({ client: db, run: run2, now: NOW });
  const newRows = db.T.changes.slice(before);
  check('incremental: the stage moved', [P('9000000000041').stage, P('9000000000041').asana.status], ['Accepted offer', 'Accepted Offer/Attorney Review']);
  check('incremental: only that job changed', [newRows.length > 0, newRows.every(c => c.property_id === 'starter1'),
    db.T.properties.filter(p => p.id !== 'starter1').every(p => versions.find(v => v[0] === p.id)[1] === p.version)], [true, true, true]);
  const stageRow = newRows.find(c => c.field === 'stage');
  check('incremental: the stage change logged', [stageRow && stageRow.old_value, stageRow && stageRow.new_value, stageRow && stageRow.source], ['Live', 'Accepted offer', 'Asana']);

  /* an unknown Listing Status stops that task only */
  w = world();
  status(find(w, '9000000000054'), 'Something New', 'Accepted Offer/Attorney Review');
  status(find(w, '9000000000068'), 'Pending', 'Fully Executed/Board Package');
  out = await applyRun({ client: db, run: await read(w, { full: false, since: '2026-10-20T12:30:00.000Z' }), now: NOW });
  check('unknown status: listed, stage kept', [out.errors.some(e => e.what === 'unknown status' && /Something New/.test(e.detail)), P('9000000000054').stage], [true, 'Accepted offer']);
  check('unknown status: the rest of the run goes on', P('9000000000068').stage, 'In contract');

  /* a conflict is logged and skipped, never overwritten */
  w = world();
  status(find(w, '9000000000023'), 'Active');
  db.conflictOn = P('9000000000023').id;
  out = await applyRun({ client: db, run: await read(w, { full: false, since: '2026-10-20T12:30:00.000Z' }), now: NOW });
  db.conflictOn = null;
  check('conflict: skipped and logged', [P('9000000000023').stage, out.errors.some(e => e.what === 'conflict')], ['Prep', true]);

  /* ================= the reason a listing is off the market (R3b, D164): offWhy and offWhyAt ================= */
  {
    const { snapshotOf, WHY_FRESH_MS } = require('../helper/asana/apply.js');
    const T0 = Date.parse('2026-12-18T15:00:00.000Z'), ago = n => new Date(T0 - n * 60000).toISOString();
    const task = section => ({ gid: 'tw', name: '1 Test St', fields: { 'Listing Status': 'Active' }, section });
    const has = x => ['offWhy' in x, 'offWhyAt' in x];
    const withWhy = (at, why) => ({ offWhy: why || 'lost', offWhyAt: at });
    const bare = snapshotOf(task('🟢 Active'), undefined, T0);
    check('offWhy: with no previous snapshot, or one that holds no reason, neither key is there (never null), and an existing row compares equal, so nothing is rewritten',
      [has(bare), has(snapshotOf(task('🟢 Active'), { checklist: [] }, T0)), JSON.stringify(snapshotOf(task('🟢 Active'), bare, T0)) === JSON.stringify(bare), has(snapshotOf(task('🟢 Active'), { offWhy: null, offWhyAt: null }, T0)), has(snapshotOf(task('🟢 Active'), { offWhy: 'lost' }, T0))],
      [[false, false], [false, false], true, [false, false], [false, false]]);
    check('offWhy: carried forward while the section is the Graveyard (the emoji text), empty or absent (a partial read)',
      ['🪦 Graveyard', 'Graveyard', '', null, undefined].map(sec => snapshotOf(task(sec), withWhy(ago(60), 'withdrawn'), T0)).map(x => [x.offWhy, x.offWhyAt]), Array(5).fill(['withdrawn', ago(60)]));
    check('offWhy: carried while under ten minutes old on any section (the move may not have landed yet), dropped from ten minutes on', [WHY_FRESH_MS, ...[0, 3, 9.9, 10, 11, 600].map(m => has(snapshotOf(task('🛠️ In Prep to List'), withWhy(ago(m)), T0)).every(Boolean))], [600000, true, true, true, false, false, false]);
    check('offWhy: dropped on a read of a section that is not the Graveyard once it is old (it was moved back by hand)', [has(snapshotOf(task('🟢 Active'), withWhy(ago(60)), T0)), has(snapshotOf(task('🤝 Accepted Offer/Attorney Review'), withWhy(ago(60)), T0))], [[false, false], [false, false]]);
    check('offWhy: a stored word with no time, or a time that is not one, is not carried on a read that would drop it', [has(snapshotOf(task('🟢 Active'), { offWhy: 'lost', offWhyAt: 'soon' }, T0)), has(snapshotOf(task('🟢 Active'), { offWhy: 'lost', offWhyAt: '' }, T0))], [[false, false], [false, false]]);
    check('offWhy: every other key of the snapshot is as before whether or not it carries a reason', Object.keys(snapshotOf(task('🪦 Graveyard'), withWhy(ago(60)), T0)).filter(k => !/^offWhy/.test(k)), Object.keys(bare));

    /* offFrom (R3c, D165): the stage the listing left, Prep or Live, carried under exactly offWhy's rule */
    const withFrom = (at, from) => Object.assign(withWhy(at), from === undefined ? {} : { offFrom: from });
    check('offFrom: omitted unless set (never null), so an existing row compares equal; carried and dropped by exactly the cases that carry and drop offWhy',
      [snapshotOf(task('🪦 Graveyard'), withWhy(ago(60)), T0).offFrom, 'offFrom' in bare, 'offFrom' in snapshotOf(task('🟢 Active'), { checklist: [] }, T0),
        JSON.stringify(snapshotOf(task('🪦 Graveyard'), withFrom(ago(60), 'Live'), T0)) === JSON.stringify(Object.assign({}, snapshotOf(task('🪦 Graveyard'), withWhy(ago(60)), T0), { offFrom: 'Live' }))],
      [undefined, false, false, true]);
    check('offFrom: carried while the section is the Graveyard (any spelling), empty or absent, and while under ten minutes old on any section; dropped on an old read of any other section',
      [['🪦 Graveyard', 'Graveyard', '', null, undefined].map(sec => snapshotOf(task(sec), withFrom(ago(60), 'Prep'), T0).offFrom), [0, 3, 9.9].map(m => snapshotOf(task('🛠️ In Prep to List'), withFrom(ago(m), 'Live'), T0).offFrom),
        [10, 11, 600].map(m => 'offFrom' in snapshotOf(task('🛠️ In Prep to List'), withFrom(ago(m), 'Live'), T0)), ['offFrom' in snapshotOf(task('🟢 Active'), withFrom(ago(60), 'Live'), T0), 'offFrom' in snapshotOf(task('🤝 Accepted Offer/Attorney Review'), withFrom(ago(60), 'Live'), T0)]],
      [Array(5).fill('Prep'), Array(3).fill('Live'), [false, false, false], [false, false]]);
    check('offFrom: only Prep or Live is kept (any other word, a number or an empty string is dropped); it needs the reason beside it, as offWhy does',
      [['Off market', 'Accepted offer', '', 7, null].map(v => 'offFrom' in snapshotOf(task('🪦 Graveyard'), withFrom(ago(60), v), T0)), 'offFrom' in snapshotOf(task('🪦 Graveyard'), { offFrom: 'Live' }, T0)], [Array(5).fill(false), false]);
    check('offFrom: the snapshot\'s other keys are as before', Object.keys(snapshotOf(task('🪦 Graveyard'), withFrom(ago(60), 'Live'), T0)).filter(k => !/^off/.test(k)), Object.keys(bare));

    /* leftNewDevAt: when a new house's task was first read out of TJ New Dev, whoever moved it */
    { const TJ = '🏗️TJ New Dev', IN = '🛠️ In Prep to List', mk = (section, at, over) => Object.assign({ gid: 'tw', section }, at ? { leftNewDevAt: at } : {}, over || {}), read = (sec, prev, t) => snapshotOf(task(sec), prev, t === undefined ? T0 : t).leftNewDevAt, W = new Date(T0).toISOString(), OLD = ago(5000);
      check('leftNewDevAt: set on the read that finds it gone, and the same on every read after', [read(IN, mk(TJ)), read(IN, mk(IN, OLD)), read('', mk(IN, OLD))], [W, OLD, OLD]);
      check('leftNewDevAt: a read with no section between the two loses nothing, and its mark goes once the section is back', (() => { const b = snapshotOf(task(''), mk(TJ), T0), c = snapshotOf(task(''), b, T0), d = snapshotOf(task(IN), c, T0), e = snapshotOf(task(TJ), c, T0); return [b.wasNewDev, c.wasNewDev, d.leftNewDevAt, d.wasNewDev, e.leftNewDevAt, e.wasNewDev]; })(), [true, true, W, undefined, undefined, undefined]);
      check('leftNewDevAt: dropped once it goes on the market, and never given to one that went there straight', [read('🟢 Active', mk(IN, OLD)), read('🟢 Active', mk(TJ)), read(IN, mk('🟢 Active'))], Array(3).fill(undefined));
      check('leftNewDevAt: none while it is there, for one never there, on a read with no section, or for another task; gone again once it is back', [read(TJ, mk(TJ)), read(IN, mk(IN)), read('', mk(TJ)), read(IN, mk(TJ, null, { gid: 'other' })), read(TJ, mk(IN, OLD)), read(IN, undefined)], Array(6).fill(undefined)); }

    /* relistAt (R11b): the workspace itself sent this listing from Active back to In Prep to be relisted */
    { const mk = (at, over) => Object.assign({ gid: 'tw', relistAt: at }, over || {}), at = (sec, m, over) => snapshotOf(task(sec), mk(ago(m), over), T0).relistAt;
      check('relistAt: kept in In Prep to List (emoji and all) however old, and on a read with no section', ['🛠️ In Prep to List', 'In Prep to List', '', null, undefined].map(s => at(s, 60 * 24 * 40)), Array(5).fill(ago(60 * 24 * 40)));
      check('relistAt: in Active, kept for ten minutes (the move may not have landed yet), then dropped', [at('🟢 Active', 0), at('🟢 Active', 9), at('🟢 Active', 10), at('🟢 Active', 11)], [ago(0), ago(9), undefined, undefined]);
      check('relistAt: anywhere else it is dropped at once, the Graveyard at 2 minutes among them', ['🪦 Graveyard', '🤝 Accepted Offer/Attorney Review', '🏗️TJ New Dev', 'Something new'].map(s => at(s, 2)), Array(4).fill(undefined));
      check('relistAt: dropped for another task, for a stored copy that names none, and when it is no time', [at('In Prep to List', 2, { gid: 'other' }), at('In Prep to List', 2, { gid: undefined }), snapshotOf(task('In Prep to List'), mk('soon'), T0).relistAt, snapshotOf(task('In Prep to List'), mk(true), T0).relistAt], Array(4).fill(undefined));
      check('relistAt: left out unless set, and every other key is as before', ['relistAt' in bare, Object.keys(snapshotOf(task('In Prep to List'), mk(ago(2)), T0)).filter(k => k !== 'relistAt')], [false, Object.keys(bare)]);
      check('relistAt: read after read it is the same row, so nothing is rewritten', (() => { const a = snapshotOf(task('In Prep to List'), mk(ago(60)), T0); return JSON.stringify(snapshotOf(task('In Prep to List'), a, T0)) === JSON.stringify(a); })(), true); }

    /* the sync's own save is checked by version: a copy read before the app wrote the word loses to it, and the next run does it again with the word in hand */
    w = world();
    status(find(w, '9000000000023'), 'Active');
    const row = P('9000000000023'), stored = Object.assign({}, row.asana, withWhy(new Date(NOW.getTime() - 3600000).toISOString(), 'paused'));
    row.asana = stored;
    db.conflictOn = row.id;
    out = await applyRun({ client: db, run: await read(w, { full: false, since: '2026-10-20T12:30:00.000Z' }), now: NOW });
    db.conflictOn = null;
    check('offWhy: a stale-version save conflicts, is logged, and never wipes the stored reason', [out.errors.some(e => e.what === 'conflict'), P('9000000000023').asana.offWhy, P('9000000000023').asana.offWhyAt], [true, 'paused', stored.offWhyAt]);
    { const w2 = world(); status(find(w2, '9000000000023'), 'Active');
      const r2 = P('9000000000023'), kept = Object.assign({}, r2.asana, withFrom(new Date(NOW.getTime() - 3600000).toISOString(), 'Live'));
      r2.asana = kept; db.conflictOn = r2.id;
      const o2 = await applyRun({ client: db, run: await read(w2, { full: false, since: '2026-10-20T12:30:00.000Z' }), now: NOW }); db.conflictOn = null;
      check('offFrom: a stale-version save never wipes it either', [o2.errors.some(e => e.what === 'conflict'), P('9000000000023').asana.offFrom], [true, 'Live']); }
  }

  /* ================= pitches follow Asana (D55) ================= */
  w = world();
  status(find(w, '9000000000901'), 'In Prep to List');
  out = await applyRun({ client: db, run: await read(w, { full: false, since: '2026-10-20T12:30:00.000Z' }), now: NOW });
  const pitch = db.T.pitches[0], won = P('9000000000901') || {};
  check('pitch won: outcome won, listing made and linked', [pitch.outcome, pitch.won_property_id, won.from_pitch_id, won.stage, won.stage_source], ['won', won.id, pitch.id, 'Prep', 'Asana']);
  check('pitch won: logged on the pitch', db.T.changes.some(c => c.pitch_id === pitch.id && c.field === 'outcome' && c.new_value === 'won' && c.source === 'Asana'), true);

  let db2 = fakeDb({ dev_projects: [DEVROW] });
  const w2 = world();
  await applyRun({ client: db2, run: await read(w2), now: NOW, plan: makePlan(await read(w2), await existingOf(db2)) });
  status(find(w2, '9000000000901'), 'Graveyard');
  await applyRun({ client: db2, run: await read(w2, { full: false, since: '2026-10-20T12:30:00.000Z' }), now: NOW });
  check('pitch not won: Graveyard while a pitch', [db2.T.pitches[0].outcome, db2.T.properties.some(p => p.asana_gid === '9000000000901')], ['not won', false]);

  /* the plan was made, then the task moved: its stage now decides pitch or listing */
  const db8 = fakeDb(), w8 = world();
  const plan8 = makePlan(await read(w8), await existingOf(db8));
  status(find(w8, '9000000000901'), 'In Prep to List');   // the ticked pitch is now in prep
  status(find(w8, '9000000000023'), 'Lead', 'Leads');     // a ticked listing went back to a lead
  await applyRun({ client: db8, run: await read(w8), now: NOW, plan: plan8 });
  check('plan made before a move: the pitch became a listing, the lead nothing',
    [db8.T.properties.some(p => p.asana_gid === '9000000000901'), db8.T.pitches.length, db8.T.properties.some(p => p.asana_gid === '9000000000023')], [true, 0, false]);

  /* ================= new tasks after the plan ================= */
  w = world();
  const ny = w.tasks[NYC], base = ny.find(t => t.gid === '9000000000023');
  const fresh = clone(base, '9000000000903', '60 New Pl - 1B', { modified_at: LATER });
  const closed = clone(base, '9000000000904', '61 Done Pl - 2C', { modified_at: LATER });
  status(closed, 'Complete');
  ny.push(fresh, closed);
  out = await applyRun({ client: db, run: await read(w, { full: false, since: '2026-10-20T12:30:00.000Z' }), now: NOW });
  check('new task after plan: In Prep to List becomes a job', [!!P('9000000000903'), P('9000000000903') && P('9000000000903').stage], [true, 'Prep']);
  check('new task after plan: one first seen Complete never does', [!!P('9000000000904'), cache('9000000000904').gid], [false, '9000000000904']);

  /* ================= absence is not deletion ================= */
  w = world();
  w.tasks[NYC] = w.tasks[NYC].filter(t => t.gid !== '9000000000068');
  const goneId = P('9000000000068').id;
  out = await applyRun({ client: db, run: await read(w), now: NOW, asana: asanaOf(w) });
  const gone = db.T.properties.find(p => p.id === goneId);
  check('absence: the job is kept, stage and all', [!!gone, gone.stage], [true, 'In contract']);
  check('absence: Match says the task is gone', ((gone.match || {}).list || []).filter(m => m.code === 'M2').map(m => m.text), ['Its Asana task is gone. Link the task that took its place, or if there is none, ask Matt to archive the listing.']);
  check('match: found is logged (S14)', db.T.changes.filter(c => c.property_id === goneId && c.source === 'match').map(c => c.note).filter(n => /gone/.test(n)), ['Mismatch found: Its Asana task is gone. Link the task that took its place, or if there is none, ask Matt to archive the listing.']);
  check('absence: the change log says why', db.T.changes.filter(c => c.property_id === goneId && c.source === 'Asana' && /gone/.test(c.note)).map(c => c.note), ['Asana task gone (deleted in Asana)']);
  check('match: every staged job has a stored result', db.T.properties.filter(p => p.stage).every(p => p.match && Array.isArray(p.match.list) && typeof p.match.dismissed === 'object'), true);
  check('match: the snapshot keeps the status date for M1', 'statusSince' in gone.asana, true);
  gone.match.dismissed = { M3: { values: { asana: 1, de: 2 }, reason: 'test', at: '2026-10-20' } };
  /* and it comes back */
  out = await applyRun({ client: db, run: await read(world()), now: NOW });
  const back = db.T.properties.find(p => p.id === goneId);
  check('absence: back again, the mismatch clears', ((back.match || {}).list || []).filter(m => m.code === 'M2').length, 0);
  check('match: cleared is logged', db.T.changes.filter(c => c.property_id === goneId && c.source === 'match').map(c => c.note).filter(n => /gone/.test(n)).pop(), 'Mismatch cleared: Its Asana task is gone. Link the task that took its place, or if there is none, ask Matt to archive the listing.');
  check('match: dismissals are kept by the writer', back.match.dismissed.M3 && back.match.dismissed.M3.reason, 'test');
  const nChanges = db.T.changes.length;
  await applyRun({ client: db, run: await read(world()), now: NOW });
  check('match: an unchanged run logs nothing', db.T.changes.length, nChanges);

  /* ================= development hints from the land row (D65) ================= */
  let db3 = fakeDb({ dev_projects: [Object.assign({}, DEVROW, { asana_project_gid: DEV })], asana_tasks: [{ gid: 'marker', project_gid: NYC, kind: 'listing', ignored: true }] });
  { const o = await applyRun({ client: db3, run: await read(world()), now: NOW });   // nobody has said whose it is: no listing, one question, no name
    check('30 Lot Rd: unanswered, the Active Buy Side makes no listing and is asked about by our own street', [db3.T.properties.some(p => p.asana_gid === '9000000000211'), o.unlinked.filter(u => u.gid === '9000000000211').map(u => [u.name, u.why, u.at])], [false, [[null, 'ours or a client', '30 Lot Rd']]]); }
  db3.T.buy_side_answers = [{ task_gid: '9000000000211', ours: true }];
  await applyRun({ client: db3, run: await read(world()), now: NOW });
  const hints = db3.T.dev_projects[0].milestone_hints || [];
  // new developments (2026-12): the hint fills the milestone itself, from Asana, and is no longer a suggestion
  const lc = (db3.T.dev_projects[0].milestones || {}).landClosed || {};
  check('land row: Land closed filled from Asana with its Closing date', [lc.done, lc.on, lc.source, lc.auto, lc.asanaGid, hints.filter(h => h.key === 'landClosed').length], [true, '2026-06-30', 'Asana', true, '9000000000211', 0]);
  check('land row: the purchase\'s task is never named', /the land purchase's closing date/.test(JSON.stringify(lc)) && !/land row/.test(JSON.stringify([db3.T.dev_projects, db3.T.changes])), true);
  check('land row: the fill is logged once, in plain words', db3.T.changes.filter(c => c.dev_project_id === 'dev1' && c.field === 'milestones').map(c => [c.source, /^Land closed: Filled from Asana/.test(c.note)]).filter(x => x[1]).length >= 1, true);
  const nDev = db3.T.changes.length;
  await applyRun({ client: db3, run: await read(world()), now: NOW });
  check('land row: a second run changes nothing', [db3.T.changes.length - nDev, ((db3.T.dev_projects[0].milestones || {}).landClosed || {}).on], [0, '2026-06-30']);
  db3.T.dev_projects[0].milestones.landClosed = { done: false, off: true, by: 'Matt Bloomfield', at: '2026-10-01T00:00:00Z' };
  await applyRun({ client: db3, run: await read(world()), now: NOW });
  check('land row: a milestone Matt turned down stays down', db3.T.dev_projects[0].milestones.landClosed.off, true);
  check('land row: open work stored for the board (none without a schedule)', Array.isArray((db3.T.dev_projects[0].overview || {}).open), true);
  // a version conflict on a development reads the row again and saves once more, instead of skipping the night
  {
    delete db3.T.dev_projects[0].milestones.landClosed;
    const upd = db3.update; let thrown = 0;
    db3.update = async (t, m, patch, o) => { if (t === 'dev_projects' && !thrown) { thrown++; db3.T.dev_projects[0].version = (db3.T.dev_projects[0].version || 0) + 1; throw new ConflictError(t); } return upd(t, m, patch, o); };
    const o2 = await applyRun({ client: db3, run: await read(world()), now: NOW });
    db3.update = upd;
    check('conflict on a development: tried once more and saved', [thrown, ((db3.T.dev_projects[0].milestones || {}).landClosed || {}).on, (o2.errors || []).filter(e => e.what === 'conflict' && e.row === db3.T.dev_projects[0].slug).length], [1, '2026-06-30', 0]);
  }
  // the lot's List Side Lead is a deal at Pitch, and its Active Buy Side our own purchase (a buy deal), on one place
  const lot = gid => db3.T.properties.find(p => p.asana_gid === gid) || {};
  check('30 Lot Rd: the List Side Lead is a Pitch deal, the Active Buy Side a buy deal, on one place',
    [lot('9000000000221').stage, lot('9000000000221').side, lot('9000000000211').stage, lot('9000000000211').side, lot('9000000000211').dev_project_id,
      !!lot('9000000000211').place_id && lot('9000000000211').place_id === lot('9000000000221').place_id, db3.T.places.filter(p => /30 Lot/.test(p.address)).length],
    ['Pitch', 'list', 'Live', 'buy', 'dev1', true, 1]);
  check('land row: the dev\'s next milestone stored', 'next_milestone' in db3.T.dev_projects[0], true);
  check('land row: the dev Match result stored', Array.isArray((db3.T.dev_projects[0].match || {}).list), true);

  /* ================= the development's schedule (D110) ================= */
  const wS = world();
  wS.tasks[DEV] = fx('tasks-' + DEV + '.json').data.map((t, i) => i === 0 ? Object.assign({}, t, { num_subtasks: 2, start_on: '2026-02-01', resource_subtype: 'milestone' }) : t);
  const parentGid = wS.tasks[DEV][0].gid;
  wS.subtasks[parentGid] = [
    { gid: 'w1', name: 'Excavation', completed: true, completed_at: '2026-05-08T12:00:00.000Z', start_on: '2026-05-04', due_on: '2026-05-08', parent: { gid: parentGid }, dependencies: [], assignee: { name: 'Agent A' }, notes: 'SECRET work note' },
    { gid: 'w2', name: 'Framing', completed: false, start_on: '2026-05-11', due_on: '2026-06-15', parent: { gid: parentGid }, dependencies: [{ gid: 'w1' }], num_subtasks: 1 }];
  wS.subtasks.w2 = [{ gid: 'w3', name: 'Framing inspection', completed: false, due_on: '2026-06-16', parent: { gid: 'w2' } }];
  const rS = await read(wS);
  const sched = rS.devs.find(d => d.project.gid === DEV).schedule;
  check('schedule: every task, its work items and theirs', [sched.length, sched.slice(-3).map(x => [x.gid, x.parentGid])], [17, [['w1', parentGid], ['w2', parentGid], ['w3', 'w2']]]);
  check('schedule: dates, milestone and links kept', [sched[0].startOn, sched[0].milestone, sched.find(x => x.gid === 'w2').deps], ['2026-02-01', true, ['w1']]);
  check('schedule: no notes or assignee', /SECRET|Agent A/.test(JSON.stringify(sched)), false);
  const dbS = fakeDb({ dev_projects: [Object.assign({}, DEVROW, { asana_project_gid: DEV, version: 1 })], asana_tasks: [{ gid: 'marker', project_gid: NYC, kind: 'listing', ignored: true }] });
  await applyRun({ client: dbS, run: rS, now: NOW });
  check('schedule: stored on the development', dbS.T.dev_projects[0].schedule.tasks.length, 17);
  const vS = dbS.T.dev_projects[0].version;
  await applyRun({ client: dbS, run: await read(wS), now: NOW });
  check('schedule: an unchanged one is not written again', dbS.T.dev_projects[0].version, vS);
  const rSF = await read(wS, { asana: asanaOf(wS, { failTask: { w2: 500 } }) });
  check('schedule: a work item that fails to read gives none, with a warning',
    [rSF.devs.find(d => d.project.gid === DEV).schedule, rSF.warnings.some(x => /w2/.test(x))], [null, true]);
  await applyRun({ client: dbS, run: rSF, now: NOW });
  check('schedule: the last one is kept', dbS.T.dev_projects[0].schedule.tasks.length, 17);
  {
    // a date changed from the workspace while a read was under way (dev-asks.js stamps overview.askedAt): the older read leaves the dates alone, the next one writes them
    const at = ms => new Date(new Date(NOW).getTime() + ms).toISOString(), ran = async askedAt => {
      const row = dbS.T.dev_projects[0]; row.schedule = { tasks: [{ gid: 'w1', name: 'Newer', dueOn: '2027-03-09', completed: false }] }; row.next_milestone = { name: 'kept' }; row.overview = { open: [{ label: 'kept' }], asanaOpen: ['kept'], askedAt };
      await applyRun({ client: dbS, run: await read(wS), now: NOW }); const r = dbS.T.dev_projects[0];
      return [r.schedule.tasks.length, r.next_milestone.name === 'kept', r.overview.open.map(x => x.label).slice(0, 1), (r.overview.asanaOpen || [])[0] === 'kept', r.overview.askedAt === askedAt]; };
    check('schedule: changed here since the read began: what it read is left out', await ran(at(20000)), [1, true, ['Newer'], true, true]);
    const far = await ran(at(86400000)); check('schedule: a stamp a day ahead, from a PC whose clock was wrong: Asana\'s is written', [far[0], far[1], far[3]], [17, false, false]);
    const then = await ran(at(-60000)); check('schedule: changed before it began: Asana\'s is written', [then[0], then[1], then[3], then[4]], [17, false, false, true]);
  }
  check('land row: the hint is logged on the development', db3.T.changes.some(c => c.dev_project_id === 'dev1' && c.source === 'Asana'), true);
  // a hint Matt turned down on the job page (asana_map.dismissed) stays down
  let db3b = fakeDb({ dev_projects: [Object.assign({}, DEVROW, { asana_project_gid: DEV, asana_map: { dismissed: { landClosed: ['9000000000211'] } } })], asana_tasks: [{ gid: 'marker', project_gid: NYC, kind: 'listing', ignored: true }] });
  await applyRun({ client: db3b, run: await read(world()), now: NOW });
  check('land row: a dismissed hint is not suggested again', (db3b.T.dev_projects[0].milestone_hints || []).some(h => h.key === 'landClosed'), false);

  /* loose tasks: only those naming a linked development are kept (D65) */
  const wl = world();
  wl.tasks['1211384244337827'] = [clone(fx('tasks-1211384244337827.json').data[0], '9000000000950', 'New Renderings for 30 Lot Rd'),
    clone(fx('tasks-1211384244337827.json').data[0], '9000000000951', 'Unrelated social post')];
  const rl = await read(wl, { looseNames: ['30 lot rd'] });
  check('loose: only the matching task is kept', rl.loose.map(l => l.gid), ['9000000000950']);
  check('loose: kept fields only', Object.keys(rl.loose[0]).sort(), ['assignee', 'completedAt', 'dueOn', 'gid', 'name', 'projectGid', 'side']);

  /* ================= stops (plan §8a) ================= */
  let db4 = fakeDb({ properties: [STARTER] });
  out = await syncNow({ cfg, client: db4, fetch: replayFetch(FIX, Object.assign(world(), { status: 401 })), now: NOW });
  check('token refused: only the run row, with the reason', [db4.T.sync_runs.length, db4.T.sync_runs[0].ok, db4.T.sync_runs[0].errors[0].detail], [1, false, 'Asana refused the token']);
  check('token refused: nothing else written', [db4.T.changes.length, db4.T.asana_tasks.length, db4.T.properties[0].version, db4.T.properties[0].stage], [0, 0, 1, 'Live']);

  let db5 = fakeDb({ sync_runs: [{ id: 'r0', kind: 'asana', ok: true, started_at: '2026-10-19T03:00:00.000Z', finished_at: '2026-10-19T03:01:00.000Z', totals: { full: true, open: { NYC: 40, NJ: 8, FL: 0 } } }],
    asana_tasks: [{ gid: 'marker', project_gid: NYC, kind: 'listing', ignored: true }] });
  out = await syncNow({ cfg, client: db5, fetch: replayFetch(FIX, world()), full: true, now: NOW });
  const r5 = db5.T.sync_runs[1] || {};
  check('abort on drop: aborted', [r5.ok, /fewer than half/.test(JSON.stringify(r5.errors))], [false, true]);
  check('abort on drop: nothing written', [db5.T.properties.length, db5.T.asana_tasks.length, db5.T.changes.length], [0, 1, 0]);

  let db6 = fakeDb();
  out = await syncNow({ cfg, client: db6, fetch: replayFetch(FIX, world()), now: NOW });
  check('no plan yet: the run stops and says how to start', [db6.T.sync_runs[0].ok, /link plan/.test(JSON.stringify(db6.T.sync_runs[0].errors)), db6.T.properties.length], [false, true, 0]);
  check('the plain read asks dev_projects only for what the needles need (egress)', db6.calls.filter(c => c.t === 'dev_projects').map(c => c.cols || '*'), ['id,label,asana_project_gid', '*', 'id,label']);   // the second is the write's own read: it needs the whole row

  let refused = null;
  try { await syncNow({ cfg, fixturesDir: FIX }); } catch (e) { refused = e.message; }
  check('made-up Asana never reaches the real database', /made-up/.test(refused || ''), true);
  refused = null;
  try { await syncNow({ cfg: { asana: cfg.asana }, client: fakeDb(), fetch: replayFetch(FIX, world()) }); } catch (e) { refused = e.message; }
  check('no token, nothing runs', /No Asana token/.test(refused || ''), true);

  /* syncNow on the made-up files: the first run reads everything, the next only what changed */
  const db7 = fakeDb({ asana_tasks: [{ gid: 'marker', project_gid: NYC, kind: 'listing', ignored: true }] });
  const seen = [];
  const logFetch = f => async (url, init) => { seen.push(String(url)); return f(url, init); };
  await syncNow({ cfg, client: db7, fetch: logFetch(replayFetch(FIX, world())), now: NOW });
  seen.length = 0;
  await syncNow({ cfg, client: db7, fetch: logFetch(replayFetch(FIX, world())), now: new Date('2026-10-20T12:30:00Z') });
  check('syncNow: the next run asks only for changes since the last good run', seen.filter(u => /\/1\.0\/tasks\?/.test(u)).every(u => /modified_since=2026-10-20T12%3A00/.test(u)), true);
  // a person links a listing to another task (only asana_gid changes): the next plain read asks for that one task, unchanged in Asana or not
  const held = db7.T.properties.find(p => p.asana_gid && p.asana), task = held.asana_gid;
  held.asana = Object.assign({}, held.asana, { gid: '1' });
  seen.length = 0;
  await syncNow({ cfg, client: db7, fetch: logFetch(replayFetch(FIX, world())), now: new Date('2026-10-20T12:40:00Z') });
  check('relinked: that one task is read at once, and its snapshot is the new task\'s', [seen.filter(u => u.indexOf('/tasks/' + task + '?') !== -1).length, held.asana.gid === task || db7.T.properties.find(p => p.id === held.id).asana.gid === task], [1, true]);
  seen.length = 0;
  await syncNow({ cfg, client: db7, fetch: logFetch(replayFetch(FIX, world())), now: new Date('2026-10-20T12:45:00Z') });
  check('relinked: once only', seen.filter(u => u.indexOf('/tasks/' + task + '?') !== -1).length, 0);
  // a link that isn't a task's number is never put in an address
  const badLink = db7.T.properties.find(p => p.id === held.id), good = badLink.asana_gid; badLink.asana_gid = '1/../projects?x=1'; seen.length = 0;
  await syncNow({ cfg, client: db7, fetch: logFetch(replayFetch(FIX, world())), now: new Date('2026-10-20T12:47:00Z') });
  check('relinked: only a number is asked for', seen.filter(u => u.indexOf('projects?x') !== -1).length, 0);
  badLink.asana_gid = good;
  db7.T.sync_runs.length = 2;
  check('syncNow: two runs logged ok', db7.T.sync_runs.map(r => r.ok), [true, true]);
  const both = await Promise.all([1, 2].map(() => syncNow({ cfg, client: db7, fetch: replayFetch(FIX, world()), now: NOW })));
  check('syncNow: two at once run once', both[0] === both[1], true);

  /* ================= People (D71) ================= */
  out = await syncNow({ cfg, client: db, fetch: replayFetch(FIX, world()), kind: 'people', now: NOW });
  check('people: every person kept, fresh', [db.T.asana_people.length, db.T.asana_people.every(p => p.seen_at === NOW.toISOString())], [5, true]);
  check('people: the past member flagged', db.T.asana_people.filter(p => p.past).length, 1);
  check('people: kept keys only', Object.keys(db.T.asana_people[0]).sort(), ['de_bio_url', 'de_profile_url', 'gid', 'name', 'past', 'section', 'seen_at', 'state', 'team', 'title']);
  check('people: run logged as people', db.T.sync_runs[db.T.sync_runs.length - 1].kind, 'people');

  /* ================= nothing outside the allowlist reaches the database ================= */
  const dump = JSON.stringify(db.T) + JSON.stringify(db2.T) + JSON.stringify(db3.T);
  forbidden.forEach(s => check('allowlist: the database never holds ' + s, dump.includes(s), false));

  /* ================= review fixes (round 1) ================= */
  /* ================= a development whose Asana project is deleted, or shut to us (M47) ================= */
  {
    const dev = o => Object.assign({}, DEVROW, { asana_project_gid: DEV, version: 1, status: 'active' }, o), mk = o => fakeDb({ dev_projects: [dev(o)], asana_tasks: [{ gid: 'marker', project_gid: NYC, kind: 'listing', ignored: true }] });
    const at = n => new Date(Date.parse('2026-10-20T12:00:00Z') + n * 1800000), run = (db, code, n, w) => syncNow({ cfg, client: db, fetch: replayFetch(FIX, Object.assign(world(), code ? { fail: { [DEV]: code } } : {}, w)), now: at(n) });
    const codes = db => ((db.T.dev_projects[0].match || {}).list || []).map(m => m.code), D = db => db.T.dev_projects[0];
    const db = mk(); await run(db, 0, 0);
    const before = JSON.parse(JSON.stringify(D(db)));
    check('M47: (the made-up project has open steps and a schedule)', [before.overview.open.length > 0, before.schedule.tasks.length > 0], [true, true]);
    await run(db, 500, 1);
    check('M47: a project that failed to read for any other reason says nothing', [codes(db), D(db).overview.open], [(before.match || { list: [] }).list.map(m => m.code), before.overview.open]);
    await run(db, 404, 2);
    check('M47: one such answer changes nothing but the note of it', [codes(db), D(db).overview.open, D(db).overview.projectLost.project], [(before.match || { list: [] }).list.map(m => m.code), before.overview.open, DEV]);
    await run(db, 404, 3);
    check('M47: a deleted project is the one line, its steps stop counting as late, and the schedule and milestones stay', [codes(db), D(db).match.list[0].fixAt, D(db).overview.open, D(db).schedule, D(db).milestones],
      [['M47'], 'Matt', [], before.schedule, before.milestones]);
    const J = W => W.devJob(Object.assign({ label: 'x', slug: 'x', milestones: {} }, { match: D(db).match, overview: { open: [] }, next_milestone: { key: 'tco', dueOn: '2026-09-01' } }), '2026-10-20'), WD = require('../assets/js/workspace-data.js');
    check('M47: nor does an old milestone', !!(J(WD).next && J(WD).next.overdue), false);
    const logged = () => db.T.changes.filter(c => c.source === 'match' && /M47/.test(c.old_value || c.new_value)).length, n = logged();
    await run(db, 404, 4); check('M47: said once', [n, logged()], [1, 1]);
    const first = D(db).match.list[0].values;
    await run(db, 0, 5); check('M47: read again: the line goes, and the steps are back', [codes(db).includes('M47'), D(db).overview.open, 'projectLost' in D(db).overview], [false, before.overview.open, false]);
    await run(db, 403, 50); await run(db, 403, 51);
    check('M47: a project that won\'t open: its own words, its steps stay, and an answer to the last loss doesn\'t hide it', [codes(db), /can't open/.test(D(db).match.list[0].text), D(db).overview.open, first.on !== D(db).match.list[0].values.on], [['M47'], true, before.overview.open, true]);
    D(db).status = 'dormant'; await run(db, 0, 52); check('M47: no longer a live development: the line goes', codes(db).includes('M47'), false);
    D(db).status = 'active'; await run(db, 404, 53); await run(db, 404, 54); D(db).asana_project_gid = null; await run(db, 404, 55); check('M47: unlinked: the line goes', [codes(db).includes('M47'), 'projectLost' in D(db).overview], [false, false]);
    const e = mk(); await run(e, 404, 0); await run(e, 404, 1); check('M47: there', codes(e), ['M47']); await run(e, 0, 2, { tasks: Object.assign({}, world().tasks, { [DEV]: [] }) }); check('M47: a project that answers with no tasks is there again', codes(e), []);
    const f = mk({ status: 'finished' }); await run(f, 404, 0); await run(f, 404, 1); check('M47: never on a finished development', codes(f), []);
  }
  // 1. Asana unreachable: every listing project failing aborts; one failing is not a good run
  let db9 = fakeDb({ asana_tasks: [{ gid: 'marker', project_gid: NYC, kind: 'listing', ignored: true }] });
  await syncNow({ cfg, client: db9, fetch: replayFetch(FIX, world()), now: NOW });
  const goodStart = db9.T.sync_runs[0].started_at;
  await syncNow({ cfg, client: db9, fetch: async () => { throw new Error('fetch failed'); }, now: new Date('2026-10-20T12:30:00Z') });
  const unreachable = db9.T.sync_runs[1];
  check('unreachable: aborted with a plain reason', [unreachable.ok, /Asana couldn't be reached/.test(JSON.stringify(unreachable.errors))], [false, true]);
  await syncNow({ cfg, client: db9, fetch: replayFetch(FIX, Object.assign(world(), { fail: { [NJ]: 500 } })), full: true, now: new Date('2026-10-20T13:00:00Z') });
  const partial = db9.T.sync_runs[2];
  check('one project failing: the run is not good, the reason is stored', [partial.ok, /NJ listings could not be read/.test(JSON.stringify(partial.errors))], [false, true]);
  const small = await (async () => {   // a small warning first (a task's checklist), then New Jersey's listings fail
    const db = fakeDb({ asana_tasks: [{ gid: 'marker', project_gid: NYC, kind: 'listing', ignored: true }] }), w = world(), W = require('../assets/js/workspace-data.js');
    const r = await syncNow({ cfg, client: db, fetch: replayFetch(FIX, Object.assign(w, { fail: { [NJ]: 500 }, failTask: { '9000000000041': 500 } })), full: true, now: NOW }), e = db.T.sync_runs[0].errors;
    if (!W.runReason) return null;
    return [/^NJ listings/.test(W.runReason(e)), e.filter(x => /^NJ listings/.test(x.detail)).length, e.some(x => x.what === 'warning' && /checklist/.test(x.detail)), /^NJ listings/.test(W.runReason(r.errors))];
  })();
  check('one project failing after a small warning: its reason is the one shown, stored once, and the warning is kept', small, [true, 1, true, true]);
  const seen9 = [];
  await syncNow({ cfg, client: db9, fetch: async (u, i) => { seen9.push(String(u)); return replayFetch(FIX, world())(u, i); }, now: new Date('2026-10-20T13:30:00Z') });
  check('after a bad run, since stays at the last good run', seen9.filter(u => /\/1\.0\/tasks\?/.test(u)).every(u => u.includes('modified_since=' + encodeURIComponent(goodStart))), true);
  const db10 = fakeDb({ asana_tasks: [{ gid: 'marker', project_gid: NYC, kind: 'listing', ignored: true }], sync_runs: [
    { id: 'r1', kind: 'asana', ok: true, started_at: '2026-10-18T03:00:00.000Z', finished_at: 'x', totals: { full: true, open: { NYC: 40, NJ: 8 } } },
    { id: 'r2', kind: 'asana', ok: true, started_at: '2026-10-19T03:00:00.000Z', finished_at: 'x', totals: { full: true, open: { NJ: 8 } } }] });
  await syncNow({ cfg, client: db10, fetch: replayFetch(FIX, world()), full: true, now: NOW });
  check('a market missing from the last full run keeps its earlier open count', /fewer than half the open NYC/.test(JSON.stringify(db10.T.sync_runs[2].errors)), true);
  // C1: the sync reads only the newest runs it needs, newest first, a small limit
  const runReads = db10.calls.filter(c => c.t === 'sync_runs');
  check('C1 sync_runs reads are newest first with a small limit', runReads.length > 0 && runReads.every(c => c.o && c.o.order === 'started_at.desc' && c.o.limit > 0 && c.o.limit <= 20), true);
  check('C1 sync_runs reads ask for good Asana runs only', runReads.every(c => c.m && c.m.kind === 'asana' && c.m.ok === true), true);

  // 1b. an existing job without a State gets Asana's "New Jersey" as NJ on the next sync (tune-up 4)
  {
    const ex = P('9000000000189');
    delete ex.core.state; if (ex.core.facts) delete ex.core.facts.state;
    const had = db.T.changes.length;
    const w4 = world();
    setField(find(w4, '9000000000189'), '📍 State', { enum_value: { name: 'New Jersey' }, display_value: 'New Jersey' });
    await applyRun({ client: db, run: await read(w4), now: NOW });
    const st = db.T.changes.slice(had).filter(c => c.property_id === ex.id && c.field === 'state');
    check('existing job: Asana\'s New Jersey becomes NJ, logged once', [P('9000000000189').core.state, P('9000000000189').core.facts.state.source, st.map(c => [c.old_value, c.new_value, c.source])],
      ['NJ', 'Asana', [[null, 'NJ', 'Asana']]]);
  }

  // 2. a task first seen as a Lead becomes a pitch once it has a pitch date
  w = world();
  const lead = find(w, '9000000000163');
  setField(lead, '🗓️ Pitch', { date_value: { date: '2026-10-15' } });
  lead.modified_at = LATER;
  await applyRun({ client: db, run: await read(w, { full: false, since: '2026-10-20T12:30:00.000Z' }), now: NOW });
  check('a cached Lead later given a pitch date stays one deal at the Pitch stage',
    [db.T.properties.filter(p => p.asana_gid === '9000000000163').map(p => p.stage), db.T.pitches.some(p => p.asana_gid === '9000000000163')], [['Pitch'], false]);
  check('a task first seen closed is remembered as decided', cache('9000000000904').ignored, true);

  // 3. an edit made in a tool (core changed, the facts record not) is Matt's and Asana leaves it
  const tooled = P('9000000000054');
  tooled.core.price = 875000;          // a showsheet save
  await applyRun({ client: db, run: await read(world()), now: NOW });
  check('a tool edit to a read-only fact does not hold over Asana\'s value', [P('9000000000054').core.price, P('9000000000054').core.facts.price.source, P('9000000000054').core.facts.price.bySource.Asana, P('9000000000054').core.facts.price.bySource.form, 'Matt' in P('9000000000054').core.facts.price.bySource],
    [880000, 'Asana', 880000, 875000, false]);
  // 3b. a library-only fact (a doc record, then a tool's bare correction) then Asana's value arrives: Asana shows, no Matt entry anywhere
  {
    const lib = P('9000000000054');
    lib.core.facts.description = { value: 'From the doc.', source: 'doc', bySource: { doc: 'From the doc.' } };
    lib.core.description = 'Corrected in a tool.';
    await applyRun({ client: db, run: await read(world()), now: NOW });
    const w2 = world();
    setField(find(w2, '9000000000054'), 'Listing Copy', { display_value: 'Asana\'s words.', text_value: 'Asana\'s words.' });
    find(w2, '9000000000054').modified_at = LATER;
    await applyRun({ client: db, run: await read(w2), now: NOW });
    const d2 = P('9000000000054').core.facts.description;
    check('then Asana\'s value shows, with no Matt entry anywhere', [d2 && d2.value, d2 && d2.source, d2 && 'Matt' in d2.bySource, d2 && d2.bySource.form], ['Asana\'s words.', 'Asana', false, 'Corrected in a tool.']);
  }
  // 3c. a drifted half baths (a tool wrote 1 over an Asana 0) is a form entry, not Matt
  {
    const hbp = P('9000000000054');
    hbp.core.facts.halfBaths = { value: 0, source: 'Asana', bySource: { Asana: 0 } };
    hbp.core.halfBaths = 1;
    const w3 = world();
    setField(find(w3, '9000000000054'), 'ℹ️ Property Stats', { display_value: '2 beds, 1 bath, 0 half baths', text_value: '2 beds, 1 bath, 0 half baths' });
    find(w3, '9000000000054').modified_at = LATER;
    await applyRun({ client: db, run: await read(w3), now: NOW });
    const h1 = P('9000000000054').core.facts.halfBaths;
    check('a drifted half baths adopts as form, no Matt entry', [h1.source, h1.bySource.form, 'Matt' in h1.bySource], ['Asana', 1, false]);
  }

  // 4. a won pitch links the free job already at its address instead of making a second one
  const db11 = fakeDb({ dev_projects: [DEVROW] });
  const w11 = world();
  await applyRun({ client: db11, run: await read(w11), now: NOW, plan: makePlan(await read(w11), await existingOf(db11)) });
  db11.T.properties.push({ id: 'free40', slug: '40-pitch-rd', version: 1, stage: null, kind: 'sale', core: { address: '40 Pitch Rd', city: 'Exampleton' } });
  status(find(w11, '9000000000901'), 'In Prep to List');
  await applyRun({ client: db11, run: await read(w11, { full: false, since: '2026-10-20T12:30:00.000Z' }), now: NOW });
  const free40 = db11.T.properties.find(p => p.id === 'free40');
  check('won pitch: links the job at its address', [free40.asana_gid, free40.from_pitch_id, free40.stage, db11.T.properties.filter(p => /^40 Pitch/.test(p.core.address)).length, db11.T.pitches[0].won_property_id],
    ['9000000000901', db11.T.pitches[0].id, 'Prep', 1, 'free40']);

  // 5. one task in two projects: one cache row, one upsert batch without repeats
  const w12 = world();
  w12.tasks[NJ].push(JSON.parse(JSON.stringify(find(w12, '9000000000041'))));
  const r12 = await read(w12);
  check('a task in two projects is read once', r12.listings.filter(t => t.gid === '9000000000041').length, 1);
  const db12 = fakeDb({ asana_tasks: [{ gid: 'marker', project_gid: NYC, kind: 'listing', ignored: true }] });
  let threw = null;
  try { await applyRun({ client: db12, run: Object.assign({}, r12, { devs: [{ project: { gid: DEV, name: '🚧 x' }, tasks: [r12.listings.find(t => t.gid === '9000000000041')] }] }), now: NOW }); }
  catch (e) { threw = e.message; }
  check('cache rows are unique per batch, the listing row wins', [threw, db12.T.asana_tasks.filter(t => t.gid === '9000000000041').map(t => t.kind)], [null, ['listing']]);

  // 6. the stored lines: a full read writes every one, a half-hour read only those that changed
  {
    const run = await read(world()), half = Object.assign({}, run, { full: false }), db = fakeDb({ asana_tasks: [{ gid: 'marker', project_gid: NYC, kind: 'listing', ignored: true }] });
    let sent = [];
    const up = db.upsert; db.upsert = async (t, rows, key) => { if (t === 'asana_tasks') sent.push(...rows.map(x => x.gid)); return up(t, rows, key); };
    const go = async (r, at) => { sent = []; await applyRun({ client: db, run: r, now: new Date(Date.parse(NOW) + at * 6e4) }); return sent.slice(); };
    const line = x => { const y = Object.assign({}, x); delete y.last_seen; return y; };
    const all = await go(run, 0);
    await go(run, 30);
    const before = JSON.stringify(db.T.asana_tasks.map(line));
    check('lines: a half-hour read that changed nothing writes none, and leaves them as a full read would', [all.length > 20, await go(half, 60), JSON.stringify(db.T.asana_tasks.map(line)) === before], [true, [], true]);
    const full = await go(run, 90);
    check('lines: a full read writes every line, so the time it was last seen is the full read\'s', [full.length === all.length, db.T.asana_tasks.filter(x => all.indexOf(x.gid) !== -1).every(x => Date.parse(x.last_seen) === Date.parse(NOW) + 90 * 6e4)], [true, true]);
    const one = db.T.asana_tasks.find(x => x.kind === 'dev'); one.name = 'an old name';
    check('lines: one that differs is the only one written', [await go(half, 120), one.name !== 'an old name'], [[one.gid], true]);

    // a listing's task that is also in a 🚧 project, on a half-hour read that met it only there: its line stays a listing's (closings.js reads listing lines only)
    const both = run.listings.find(t => t.gid === '9000000000041');
    await go(Object.assign({}, half, { listings: run.listings.filter(t => t !== both), devs: [{ project: { gid: DEV, name: '🚧 x' }, tasks: [both] }] }), 150);
    check('lines: a listing read only in its development project stays a listing', db.T.asana_tasks.find(x => x.gid === both.gid).kind, 'listing');

    // a social post that is also in a 🚧 project, or whose name says a development (the loose list), keeps its line and the job it is on, on either read (posts.js writes it, and a completed post goes by that job)
    const dev = run.devs.find(d => d.tasks.length), t0 = dev.tasks[0], post = db.T.asana_tasks.find(x => x.gid === t0.gid);
    Object.assign(post, { kind: 'post', property_id: db.T.properties[0].id, dev_project_id: null });
    const kept = () => [post.kind, post.property_id === db.T.properties[0].id];
    await go(half, 180); const onHalf = kept(); await go(run, 210);
    const named = Object.assign({}, run, { devs: [], loose: [{ gid: t0.gid, name: t0.name, projectGid: DEV }] });
    check('lines: so does one read on the loose list, and it isn\'t written', [(await go(Object.assign({}, named, { full: false }), 215)).includes(t0.gid), (await go(named, 218)).includes(t0.gid), kept()], [false, false, ['post', true]]);
    check('lines: a post also read in a development project stays a post, on its job', [onHalf, kept()], [['post', true], ['post', true]]);
    Object.assign(post, { property_id: null });
    check('lines: a post on no job, on the loose list, isn\'t written either', [await go(Object.assign({}, named, { full: false }), 230), post.kind], [[], 'post']);
    await go(half, 240);
    check('lines: one that is on no job any more is the development\'s again', post.kind, 'dev');
  }

  // 7. a 403 only stops the run on a listing project (or whoami); elsewhere it is a warning
  const r13 = await read(world(), { asana: asanaOf(world(), { fail: { [DEV]: 403 } }) });
  check('403 on a development project: a warning', [r13.ok, r13.warnings.some(x => /development project/.test(x))], [true, true]);
  const r14 = await read(world(), { asana: asanaOf(world(), { fail: { [NYC]: 403 } }) });
  check('403 on a listing project: refused', [r14.ok, r14.aborted], [false, 'Asana refused the token']);

  // 8. a task with no memberships still knows the project it was read from
  const w15 = world();
  delete find(w15, '9000000000023').memberships;
  check('no memberships: project gid from the read', (await read(w15)).listings.find(t => t.gid === '9000000000023').projectGid, NYC);

  /* ================= carried fixes from Task 1 ================= */
  // (a) a listing project that fails to read gives no "missing kept fields" verdict
  const half = await read(world(), { asana: asanaOf(world(), { fail: { [NJ]: 500 } }) });
  check('a project error: no missing-field verdict', [half.missing, half.warnings.some(x => /could not be read/.test(x))], [null, true]);
  const dry = await dryRun({ cfg, fetch: replayFetch(FIX, Object.assign(world(), { fail: { [NJ]: 500 } })), outDir: fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-dry-')), date: '2026-10-20' });
  check('dry run: a project error gives no verdict', [dry.missing, /no verdict/.test(fs.readFileSync(dry.reportFile, 'utf8'))], [null, true]);
  // (b) a partial asana object in the user's config keeps the default gids
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-cfg-'));
  fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ pairCode: '123456', asana: { loose: [], listings: { NYC: '42' } } }));
  process.env.GVC_HELPER_HOME = home;
  const merged = require('../helper/config.js').loadConfig();
  check('config: asana merges one level deep, listings too', [merged.asana.loose, merged.asana.listings.NYC, merged.asana.listings.NJ, merged.asana.people],
    [[], '42', '1209188026968552', '1209434796793215']);
  check('config: the pipeline project and its six field gids are there when the saved config names neither', [merged.asana.pipeline, Object.keys(merged.asana.pipelineFields)],
    ['1209197618877705', ['town', 'state', 'units', 'company', 'estListing', 'listing']]);
  fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ pairCode: '123456', asana: { pipelineFields: { town: '9' } } }));
  check('config: a saved pipelineFields missing any of its six keys is re-filled from the defaults', require('../helper/config.js').loadConfig().asana.pipelineFields.town, '1209370730364671');
  const sixOwn = { town: 'a', state: 'b', units: 'c', company: 'd', estListing: 'e', listing: 'f' };
  fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ pairCode: '123456', asana: { pipeline: '77', pipelineFields: sixOwn } }));
  const own = require('../helper/config.js').loadConfig().asana;
  check('config: a complete saved pipelineFields and project are kept', [own.pipeline, own.pipelineFields], ['77', sixOwn]);

  /* ================= final review fixes ================= */
  const MARK = { gid: 'marker', project_gid: NYC, kind: 'listing', ignored: true };
  const planned = async () => {
    const d = fakeDb({ dev_projects: [DEVROW] }), w0 = world();
    await applyRun({ client: d, run: await read(w0), now: NOW, plan: makePlan(await read(w0), await existingOf(d)) });
    return d;
  };
  const PF = (d, gid) => d.T.properties.find(p => p.asana_gid === gid) || {};

  // F1. the nightly full read refreshes every checklist: a subtask tick doesn't move the parent's modified_at
  const dF1 = await planned();
  const wF1 = world();
  wF1.subtasks['9000000000041'][1] = Object.assign({}, wF1.subtasks['9000000000041'][1], { completed: true, completed_at: '2026-10-20T11:00:00.000Z' });
  const rF1 = await read(wF1, { full: true, since: '2026-10-20T12:30:00.000Z' });
  check('F1 full read: an unmodified task still gets its subtasks', (rF1.listings.find(t => t.gid === '9000000000041').subtasks || []).length, 2);
  await applyRun({ client: dF1, run: rF1, now: NOW });
  check('F1 full read: the ticked subtask reaches the checklist', PF(dF1, '9000000000041').asana.checklist[0].steps.map(x => x.done), [true, true]);
  const dF1b = fakeDb({ asana_tasks: [MARK], sync_runs: [{ id: 'r1', kind: 'asana', ok: true, started_at: '2026-10-20T12:30:00.000Z', finished_at: 'x', totals: { full: true, open: {} } }] });
  const seenF1 = [];
  await syncNow({ cfg, client: dF1b, fetch: async (u, i) => { seenF1.push(String(u)); return replayFetch(FIX, world())(u, i); }, full: true, now: NOW });
  check('F1 syncNow --full after a good run: every task detailed, no modified_since',
    [seenF1.some(u => /\/tasks\/9000000000041\/subtasks/.test(u)), seenF1.some(u => /modified_since/.test(u))], [true, false]);

  // F2. a renamed / removed Listing Status never moves a stage by the section alone
  const dF2 = await planned();
  let wF2 = world();
  const t54 = find(wF2, '9000000000054');
  t54.custom_fields = t54.custom_fields.filter(c => c.name !== 'Listing Status');
  t54.memberships[0].section.name = 'Active';
  t54.modified_at = LATER;
  const oF2 = await applyRun({ client: dF2, run: await read(wF2, { full: false, since: '2026-10-20T12:30:00.000Z' }), now: NOW });
  check('F2 no Listing Status field on the task: stage kept, noted', [PF(dF2, '9000000000054').stage, oF2.errors.some(e => e.what === 'no status field')], ['Accepted offer', true]);
  wF2 = world();
  setField(find(wF2, '9000000000023'), 'Listing Status', {});      // present but empty: the section decides (D69)
  find(wF2, '9000000000023').memberships[0].section.name = 'Active';
  find(wF2, '9000000000023').modified_at = LATER;
  await applyRun({ client: dF2, run: await read(wF2, { full: false, since: '2026-10-20T12:30:00.000Z' }), now: NOW });
  check('F2 Listing Status present but empty: the section still moves the stage', PF(dF2, '9000000000023').stage, 'Live');
  wF2 = world();
  status(find(wF2, '9000000000041'), 'In Contract', 'Fully Executed/Board Package');
  const rF2 = await read(wF2);
  rF2.missing = ['Listing Status'];
  await applyRun({ client: dF2, run: rF2, now: NOW });
  check('F2 a run that found Listing Status missing writes no stage', PF(dF2, '9000000000041').stage, 'Live');
  wF2 = world();
  Object.values(wF2.tasks).forEach(list => list.forEach(t => { t.custom_fields = t.custom_fields.filter(c => c.name !== 'Listing Status'); }));
  find(wF2, '9000000000068').memberships[0].section.name = 'Complete';
  const rF2b = await read(wF2);
  await applyRun({ client: dF2, run: rF2b, now: NOW });
  check('F2 the field gone from every task: missing reported, stage kept', [(rF2b.missing || []).indexOf('Listing Status') !== -1, PF(dF2, '9000000000068').stage], [true, 'In contract']);

  // F3. the stored "not linked" list names each task and leaves ignored tasks out
  check('F3 stored unlinked: the ignored Graveyard duplicate is left out', (db.T.sync_runs[0].totals.unlinked || []).some(u => u.gid === '9000000000152'), false);
  check('F3 stored unlinked: always a list on a run that read listings', Array.isArray(db.T.sync_runs[0].totals.unlinked), true);

  // F4. one task's subtasks / history failing is a warning; the run goes on and keeps what it had
  const dF4 = await planned();
  let rF4 = null, threwF4 = null;
  try { rF4 = await read(world(), { asana: asanaOf(world(), { failTask: { '9000000000041': 500 } }) }); } catch (e) { threwF4 = e.message; }
  check('F4 a 5xx on one task: no crash, a warning, the task read without detail',
    [threwF4, rF4 && rF4.ok, rF4 && rF4.warnings.some(x => /9000000000041/.test(x)), rF4 && 'subtasks' in rF4.listings.find(t => t.gid === '9000000000041'), rF4 && rF4.listings.length], [null, true, true, false, 22]);
  if (rF4) {
    await applyRun({ client: dF4, run: rF4, now: NOW });
    check('F4 the checklist known before is kept', PF(dF4, '9000000000041').asana.checklist[0].steps.length, 2);
    check('F4 the run is stored with the warning', dF4.T.sync_runs.slice(-1)[0].errors.some(e => e.what === 'warning' && /9000000000041/.test(e.detail)), true);
  }
  let rF4b = null;
  try { rF4b = await read(world(), { asana: asanaOf(world(), { failTask: { '9000000000041': 404 } }) }); } catch (e) { rF4b = { threw: e.message }; }
  check('F4 a 404 on one task: a warning too', [rF4b.ok, rF4b.threw || null], [true, null]);
  const rF4c = await read(world(), { asana: asanaOf(world(), { failTask: { '9000000000041': 401 } }) });
  check('F4 a 401 on one task still stops the run', [rF4c.ok, rF4c.aborted], [false, 'Asana refused the token']);

  // F6. after the plan, a task with no street number never becomes a job or a pitch by itself
  const dF6 = await planned();
  const wF6 = world(), nyF6 = wF6.tasks[NYC], baseF6 = nyF6.find(t => t.gid === '9000000000023');
  nyF6.push(clone(baseF6, '9000000000905', 'Sample Penthouse', { modified_at: LATER }));
  wF6.tasks[NJ].push(clone(find(wF6, '9000000000901'), '9000000000906', 'Pitch Road Lead', { modified_at: LATER }));
  const oF6 = await applyRun({ client: dF6, run: await read(wF6, { full: false, since: '2026-10-20T12:30:00.000Z' }), now: NOW });
  check('F6 no street number: no job, no pitch', [dF6.T.properties.some(p => p.asana_gid === '9000000000905'), dF6.T.pitches.some(p => p.asana_gid === '9000000000906')], [false, false]);
  check('F6 no street number: the listing is listed as unlinked, with why; the Lead is not', oF6.unlinked.filter(u => /^900000000090[56]$/.test(u.gid)).map(u => [u.gid, u.why]), [['9000000000905', 'no street number']]);
  check('F6 the stored list names it, with its market (for the Match page\'s job picker)', (dF6.T.sync_runs.slice(-1)[0].totals.unlinked || []).find(u => u.gid === '9000000000905'), { gid: '9000000000905', name: 'Sample Penthouse', why: 'no street number', market: 'NYC' });

  // A1. Link by hand (tune-up A): a job Matt linked to the task on the Match page is found by its stored asana_gid,
  // even though the task's name has no address that matches; it is filled in and no longer listed as unlinked
  dF6.T.properties.push({ id: 'p-hand', slug: '52-e4-10fl', version: 1, kind: 'sale', market: 'NYC', stage: 'Live', stage_source: 'Matt', asana_gid: '9000000000905',
    core: { address: '52 E4', unit: '10FL' }, folder_state: 'unlinked' });
  dF6.T.asana_tasks.find(c => c.gid === '9000000000905').property_id = 'p-hand';
  const jobsA1 = dF6.T.properties.length;
  const oA1 = await applyRun({ client: dF6, run: await read(wF6, { full: false, since: '2026-10-20T12:30:00.000Z' }), now: NOW });
  const pA1 = dF6.T.properties.find(p => p.id === 'p-hand');
  check('A1 hand link: the stored asana_gid is used first', [pA1.asana && pA1.asana.gid, pA1.asana && pA1.asana.name, dF6.T.properties.length], ['9000000000905', 'Sample Penthouse', jobsA1]);
  check('A1 hand link: no longer unlinked, the cache row stays on the job', [oA1.unlinked.some(u => u.gid === '9000000000905'),
    (dF6.T.sync_runs.slice(-1)[0].totals.unlinked || []).some(u => u.gid === '9000000000905'), dF6.T.asana_tasks.find(c => c.gid === '9000000000905').property_id], [false, false, 'p-hand']);
  // Ignore on the Match page: a task set aside stays set aside and off the list
  dF6.T.asana_tasks.find(c => c.gid === '9000000000906').ignored = true;
  await applyRun({ client: dF6, run: await read(wF6, { full: false, since: '2026-10-20T12:30:00.000Z' }), now: NOW });
  check('A1 ignore: a task set aside stays ignored and is not listed', [dF6.T.asana_tasks.find(c => c.gid === '9000000000906').ignored,
    (dF6.T.sync_runs.slice(-1)[0].totals.unlinked || []).some(u => u.gid === '9000000000906')], [true, false]);

  // A3. a job (by asana_gid) and an open pitch both hold the task's gid, and the task is at Prep or later:
  // the pitch is won, pointing at that job (logged), instead of staying open
  const dA3 = await planned();
  const jA3 = PF(dA3, '9000000000023');
  dA3.T.pitches.push({ id: 'q-a3', slug: '23-pitch', version: 1, outcome: 'open', asana_gid: '9000000000023', market: 'NYC' });
  const wA3 = world();
  status(find(wA3, '9000000000023'), 'Active');
  await applyRun({ client: dA3, run: await read(wA3, { full: false, since: '2026-10-20T12:30:00.000Z' }), now: NOW });
  const qA3 = dA3.T.pitches.find(p => p.id === 'q-a3');
  check('A3 job and open pitch on one gid: the pitch is won, pointing at the job', [qA3.outcome, qA3.won_property_id], ['won', jA3.id]);
  check('A3 the job is still updated from the task', PF(dA3, '9000000000023').stage, 'Live');
  check('A3 logged on the pitch, source Asana', dA3.T.changes.filter(c => c.pitch_id === 'q-a3' && c.field === 'outcome').map(c => [c.old_value, c.new_value, c.source]), [['open', 'won', 'Asana']]);
  await applyRun({ client: dA3, run: await read(wA3, { full: false, since: '2026-10-20T12:30:00.000Z' }), now: NOW });
  check('A3 the next run leaves the won pitch alone', dA3.T.changes.filter(c => c.pitch_id === 'q-a3' && c.field === 'outcome').length, 1);

  // D3 (deepen 3b). A List-Side task at Prep to In contract that no job links to is reported, even when an
  // incremental run doesn't read it again (404 Park S - 6A: linked by the plan to the sale row, unlinked by hand,
  // then never re-read, so nothing said it had no job)
  const dD3 = await planned();
  const jD3 = PF(dD3, '9000000000054');
  jD3.asana_gid = null;
  dD3.T.asana_tasks.find(c => c.gid === '9000000000054').property_id = null;
  const oD3 = await applyRun({ client: dD3, run: await read(world(), { full: false, since: '2026-10-20T12:30:00.000Z' }), now: NOW });
  check('D3 an unchanged cached task with no job is listed, with why and market', (dD3.T.sync_runs.slice(-1)[0].totals.unlinked || []).filter(u => u.gid === '9000000000054'),
    [{ gid: '9000000000054', name: (dD3.T.asana_tasks.find(c => c.gid === '9000000000054') || {}).name, why: 'no job yet', market: 'NYC' }]);
  check('D3 it is reported, not linked or made (the linking rules are unchanged)', [oD3.created, dD3.T.properties.filter(p => p.asana_gid === '9000000000054').length], [0, 0]);
  check('D3 a job linked to its task, an ignored task, a Sold task: never listed', (dD3.T.sync_runs.slice(-1)[0].totals.unlinked || [])
    .filter(u => ['9000000000041', '9000000000079', '9000000000152'].indexOf(u.gid) !== -1).length, 0);
  check('D3 the Match pass reads de_listings once for M19', dD3.calls.filter(c => c.t === 'de_listings').length >= 1, true);

  // B8. a run that isn't good (partial read) never stores totals.unlinked
  const dB8 = await planned();
  await applyRun({ client: dB8, run: await read(world(), { asana: asanaOf(world(), { fail: { [NJ]: 500 } }) }), now: NOW });
  const srB8 = dB8.T.sync_runs.slice(-1)[0];
  check('B8 a failed run stores no unlinked list', [srB8.ok, 'unlinked' in (srB8.totals || {})], [false, false]);

  // F10. applyRun says what sync_runs.ok says
  check('F10 ok on a good run', oF6.ok, true);
  check('F10 not ok before a plan', (await applyRun({ client: fakeDb(), run: await read(world()), now: NOW })).ok, false);
  check('F10 not ok on a partial read', (await applyRun({ client: await planned(), run: await read(world(), { asana: asanaOf(world(), { fail: { [NJ]: 500 } }) }), now: NOW })).ok, false);

  // F12. --dry-run --record keeps only loose tasks that name a linked development (D65)
  const wF12 = world();
  wF12.tasks['1211384244337827'] = [clone(fx('tasks-1211384244337827.json').data[0], '9000000000960', 'New Renderings for 30 Lot Rd'),
    clone(fx('tasks-1211384244337827.json').data[0], '9000000000961', 'Unrelated social post')];
  const recF12 = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-rec-'));
  const dryF12 = await dryRun({ cfg, fetch: replayFetch(FIX, wF12), record: true, recordDir: recF12, looseNames: ['30 lot rd'], outDir: fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-dry-')), date: '2026-10-20' });
  const looseIdx = cfg.asana.loose.indexOf('1211384244337827') + 1;
  const recFile = path.join(recF12, 'asana-2026-10-20', 'loose-' + looseIdx + '.json');
  check('F12 dry run ok', dryF12.ok, true);
  check('F12 recorded loose tasks: only those naming a linked development', fs.existsSync(recFile) ? JSON.parse(fs.readFileSync(recFile, 'utf8')).map(t => t.gid) : 'no file', ['9000000000960']);
  const dryF12b = await dryRun({ cfg, fetch: replayFetch(FIX, wF12), record: true, recordDir: recF12, client: fakeDb(), outDir: fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-dry-')), date: '2026-10-21' });
  const recFileB = path.join(recF12, 'asana-2026-10-21', 'loose-' + looseIdx + '.json');
  check('F12 no linked development known: no loose task recorded', [dryF12b.ok, fs.existsSync(recFileB) ? JSON.parse(fs.readFileSync(recFileB, 'utf8')).length : 0], [true, 0]);

  // K1. sale vs rental (plan §5): a For Rent task never links to a sale job at the same unit
  const kProps = [{ id: 'p-sale', kind: 'sale', stage: 'Live', core: { address: '404 Park Ave S', unit: '6A', city: 'New York' } }];
  const kTask = (sr, extra) => ({ gid: 'g-k1', name: '404 Park Ave S - 6A', fields: Object.assign({ 'Sale/Rent': sr }, extra || {}) });
  const kMatch = sr => matchTask(kTask(sr), { properties: kProps, pitches: [] }, 'listing');
  check('K1 For Rent task: no match to the sale job (a new listing)', kMatch('For Rent'), {});
  // R11: outside New York one street and number in two towns is two homes, but only when Asana names both: the new task's town, and the row's own (its task's
  // name or City/Hood, in the stored copy). A town only Elliman or a person gave never makes a second listing
  const tTask = (market, town, extra) => Object.assign({ gid: 'g-t', name: '12 Elm St', market, fields: { 'Sale/Rent': 'For Sale', '📍 City/Hood': town } }, extra || {});
  const tRow = x => [Object.assign({ id: 'p-t', kind: 'sale', stage: 'Live', asana_gid: null, core: { address: '12 Elm St', city: 'Wall' }, asana: { name: '12 Elm St', fields: { '📍 City/Hood': 'Wall' } } }, x || {})];
  const tMatch = (t, rows) => matchTask(t, { properties: rows, pitches: [] }, 'listing');
  check('R11 towns: another town is another home in New Jersey and Florida, linked or not', [tMatch(tTask('NJ', 'Red Bank'), tRow()), tMatch(tTask('FL', 'Red Bank'), tRow({ asana_gid: 'x' })), tMatch(tTask('NJ', null, { name: '12 Elm St, Red Bank NJ' }), tRow())], [{}, {}, {}]);
  check('R11 towns: the same town, "Wall Township" for "Wall", or a town missing on one side, is the same home', [tMatch(tTask('NJ', 'Wall'), tRow()), tMatch(tTask('NJ', 'Wall Township'), tRow()), tMatch(tTask('NJ', null), tRow()), tMatch(tTask('NJ', 'Red Bank'), tRow({ asana: { name: '12 Elm St', fields: {} } }))],
    [{ propertyId: 'p-t' }, { propertyId: 'p-t' }, { propertyId: 'p-t' }, { propertyId: 'p-t' }]);
  check('R11 towns: a row Asana gave no town is matched as before, whatever town Elliman or a person gave it: free it is linked, live it is taken', [tMatch(tTask('NJ', 'Red Bank'), tRow({ asana: null })), tMatch(tTask('FL', 'Red Bank'), tRow({ asana_gid: 'x', asana: { name: '12 Elm St', fields: { '📍 City/Hood': null } } }))], [{ propertyId: 'p-t' }, { taken: 'p-t' }]);
  check('R11 towns: the row\'s Asana town counts though the shown one is another\'s, and the one in its task\'s name comes first', [tMatch(tTask('NJ', 'Red Bank'), tRow({ core: { address: '12 Elm St', city: 'Red Bank' } })), tMatch(tTask('NJ', 'Red Bank'), tRow({ asana: { name: '12 Elm St, Red Bank NJ', fields: { '📍 City/Hood': 'Wall' } } }))], [{}, { propertyId: 'p-t' }]);
  check('R11 towns: New York is matched as before, and a task already linked keeps its listing whatever the towns say', [tMatch(tTask('NYC', 'Chelsea'), tRow()), tMatch(tTask('NJ', 'Red Bank'), tRow({ asana_gid: 'g-t' }))], [{ propertyId: 'p-t' }, { propertyId: 'p-t' }]);
  // a new deal takes the old deal's place only when both name a town and it is the same one: the row's Asana town, else the one it shows
  { const at = (market, town, x) => tMatch(tTask(market, town), tRow(Object.assign({ stage: 'Sold', asana_gid: 'x', place_id: 'pl-w', asana: { name: '12 Elm St', fields: {} } }, x || {}))), NEW = { newDeal: null }, OLD = { newDeal: 'pl-w' };
    check('R11 places: sold in Wall with no town in Asana, listed in Red Bank: not that place, in New Jersey and Florida', [at('NJ', 'Red Bank'), at('FL', 'Red Bank')], [NEW, NEW]);
    check('R11 places: the same town takes the place, however it is spelled', [at('NJ', 'Wall Township'), at('NJ', 'Wall', { core: { address: '12 Elm St', city: 'Red Bank' }, asana: { name: '12 Elm St, Wall NJ', fields: {} } })], [OLD, OLD]);
    check('R11 places: a town missing on either side, or on both, takes no place', [at('NJ', null), at('NJ', 'Wall', { core: { address: '12 Elm St' } }), at('NJ', null, { core: { address: '12 Elm St' } })], [NEW, NEW, NEW]);
    check('R11 places: New York asks no town', [at('NYC', 'Chelsea'), at('NYC', null), at('NYC', null, { core: { address: '12 Elm St' } })], [OLD, OLD, OLD]);
    check('R11 places: of two old deals the one in this town gives the place', tMatch(tTask('NJ', 'Red Bank'), tRow({ stage: 'Sold', asana_gid: 'x', place_id: 'pl-w', asana: null }).concat(tRow({ id: 'p-r', asana_gid: 'y', stage: 'Sold', place_id: 'pl-r', asana: null, core: { address: '12 Elm St', city: 'Red Bank' } }))), { newDeal: 'pl-r' }); }
  check('K1 For Sale task: matches the sale job', kMatch('For Sale'), { propertyId: 'p-sale' });
  check('K1 For Sale or Rent: matches either', kMatch('For Sale or Rent'), { propertyId: 'p-sale' });
  check('K1 blank Sale/Rent: matches either', kMatch(null), { propertyId: 'p-sale' });
  check('K1 For Rent matches a rental job', matchTask(kTask('For Rent'), { properties: [Object.assign({}, kProps[0], { kind: 'rental' })], pitches: [] }, 'listing'), { propertyId: 'p-sale' });
  check('K1 Drive Link match also respects the kind', matchTask(kTask('For Rent', { '🛜 Google Drive Link': 'https://drive/x' }),
    { properties: [Object.assign({}, kProps[0], { core: Object.assign({ driveLink: 'https://drive/x' }, kProps[0].core) })], pitches: [] }, 'listing'), {});
  check('K1 a linked sale job does not make a rental task "taken"', matchTask(kTask('For Rent'), { properties: [Object.assign({ asana_gid: 'other' }, kProps[0])], pitches: [] }, 'listing'), {});
  const kRun = { listings: [
    { gid: 'g-ks', name: '404 Park Ave S - 6A', fields: { 'Deal Side': 'List Side', 'Listing Status': 'Active', 'Sale/Rent': 'For Sale' } },
    { gid: 'g-kr', name: '404 Park Ave S - 6A', fields: { 'Deal Side': 'List Side', 'Listing Status': 'Active', 'Sale/Rent': 'For Rent' } }] };
  const kPlan = makePlan(kRun, { properties: kProps, pitches: [], devs: [] }).rows;
  check('K1 plan: the sale links to the sale job, the rental is a new listing, both ticked',
    kPlan.map(r => [r.gid, r.tick, r.match && r.match.propertyId || null]), [['g-ks', true, 'p-sale'], ['g-kr', true, null]]);

  /* ---------- OM. Recently off-market listings become jobs (Matt, 2026-10-22: "off market listings should be on
     there, that's when a lot of the prep occurs"). A List-Side task that went off market from Prep or later within
     the last 120 days becomes a job at 'Off market'; older ones, lost Leads and Buy-Side rows stay out; a task the
     sync set aside under the old rule is looked at again, one Matt set aside stays aside. ---------- */
  const OM_NOW = new Date('2026-10-22T16:00:00Z');
  const omH = (...m) => m.map(x => ({ type: 'status', at: x[0], from: x[1], to: x[2] }));
  const omTask = (gid, name, status, history, extra) => Object.assign({ gid, name, projectGid: NJ, market: 'NJ', section: status, permalink: 'https://app.asana.com/0/' + NJ + '/' + gid,
    assignee: null, completed: false, modifiedAt: history.length ? history[history.length - 1].at : '2026-10-01T15:00:00.000Z',
    fields: Object.assign({ 'Deal Side': 'List Side', 'Listing Status': status, 'Sale/Rent': 'For Sale', '🧑‍💼 Point Person': 'AB', '💵 Current Price': 1250000 }, (extra || {}).fields || {}),
    history }, (({ fields, ...rest }) => rest)(extra || {}));
  const omRun = listings => ({ ok: true, full: true, kind: 'asana', listings, devs: [], loose: [], readProjects: [NJ, NYC] });
  const OM_FIRST = { id: 'run-first', kind: 'asana', started_at: '2026-10-21T14:49:00.000Z', ok: true, totals: { unlinked: [{ gid: 'g-om-listed', name: '7 Listed Ln', why: 'no job yet', market: 'NJ' }] } };
  const omDb = cacheRows => fakeDb({ sync_runs: [OM_FIRST], asana_tasks: [{ gid: 'marker', project_gid: NYC, kind: 'listing', ignored: true }].concat(cacheRows || []) });
  const omApply = (db, listings) => applyRun({ client: db, run: omRun(listings), now: OM_NOW, roster: [], initials: { AB: 'agent-b' } });
  const omJob = (db, gid) => db.T.properties.find(p => p.asana_gid === gid);
  const omCache = (db, gid) => db.T.asana_tasks.find(c => c.gid === gid) || {};

  // OM1. first met off market 10 days ago, from Live: a job at Off market, made like any other candidate
  const dOM1 = omDb();
  const oOM1 = await omApply(dOM1, [omTask('g-om1', '619 Sample Ave, Brielle - 1st', 'Graveyard',
    omH(['2026-06-04T15:00:00.000Z', 'TJ New Dev', 'Active'], ['2026-10-12T15:00:00.000Z', 'Active', 'TOTM'], ['2026-10-12T15:00:02.000Z', 'TOTM', 'Graveyard']))]);
  const jOM1 = omJob(dOM1, 'g-om1');
  check('OM1 a recent off-market listing becomes a job at Off market', [!!jOM1, jOM1 && jOM1.stage, jOM1 && jOM1.stage_source, oOM1.created], [true, 'Off market', 'Asana', 1]);
  check('OM1 made like other candidates: facts, suggested agents, milestones, snapshot, folder unlinked',
    jOM1 && [jOM1.core.price, jOM1.core.facts.price.source, jOM1.core.suggestedAgentIds, jOM1.milestones.offMarketOn, jOM1.milestones.listedOn.on, jOM1.asana.status, jOM1.folder_state, jOM1.market],
    [1250000, 'Asana', ['agent-b'], { on: '2026-10-12', planned: false }, '2026-06-04', 'Graveyard', 'unlinked', 'NJ']);
  check('OM1 logged as found in Asana, stage Off market', dOM1.T.changes.filter(c => jOM1 && c.property_id === jOM1.id && (c.field === 'stage' || !c.field)).map(c => [c.field, c.new_value, c.note]),
    [[null, null, 'Found in Asana'], ['stage', 'Off market', null]]);
  check('OM1 the cache row is the job\'s, not ignored', [omCache(dOM1, 'g-om1').ignored, omCache(dOM1, 'g-om1').property_id === (jOM1 && jOM1.id)], [false, true]);

  // OM2. older than 120 days, a lost Lead, a Buy-Side row: no job, and never listed on the Match page
  const dOM2 = omDb();
  const oOM2 = await omApply(dOM2, [
    omTask('g-om-old', '116 Sample Dr, Howell', 'Graveyard', omH(['2025-09-01T15:00:00.000Z', null, 'Active'], ['2026-05-25T15:00:00.000Z', 'Active', 'Graveyard'])),
    omTask('g-om-lead', '431 Sample St, Beach Haven', 'Graveyard', omH(['2026-01-07T15:00:00.000Z', null, 'Lead'], ['2026-08-10T15:00:00.000Z', 'Lead', 'Graveyard'])),
    omTask('g-om-buy', '12 Buyer Rd, Rumson', 'TOTM', omH(['2026-09-01T15:00:00.000Z', null, 'Active'], ['2026-10-01T15:00:00.000Z', 'Active', 'TOTM']), { fields: { 'Deal Side': 'Buy Side' } })]);
  check('OM2 older than 120 days, a lost Lead, Buy-Side: no job', ['g-om-old', 'g-om-lead', 'g-om-buy'].map(g => !!omJob(dOM2, g)), [false, false, false]);
  check('OM2 none of them is listed as not linked', oOM2.unlinked.filter(u => /^g-om/.test(u.gid)).length, 0);
  check('OM2 an old off-market task is not set aside for good (a later move off market can still bring it in)', omCache(dOM2, 'g-om-old').ignored, false);
  check('OM2 Sold first met is still set aside for good', (await (async () => {
    const d = omDb(); await omApply(d, [omTask('g-om-sold', '9 Sold Ct, Fair Haven', 'Complete', omH(['2026-09-01T15:00:00.000Z', 'Active', 'Complete']))]);
    return [omCache(d, 'g-om-sold').ignored, !!omJob(d, 'g-om-sold')]; })()), [true, false]);
  // the 120 days, both sides of the line
  const dOM2b = omDb();
  await omApply(dOM2b, [omTask('g-om-120', '120 Edge Rd, Rumson', 'TOTM', omH(['2026-01-01T15:00:00.000Z', null, 'Active'], ['2026-06-24T15:00:00.000Z', 'Active', 'TOTM'])),
    omTask('g-om-121', '121 Edge Rd, Rumson', 'TOTM', omH(['2026-01-01T15:00:00.000Z', null, 'Active'], ['2026-06-23T15:00:00.000Z', 'Active', 'TOTM']))]);
  check('OM2 120 days ago still counts; 121 does not', [!!omJob(dOM2b, 'g-om-120'), !!omJob(dOM2b, 'g-om-121')], [true, false]);
  // no history: Asana's modified date stands in
  const dOM2c = omDb();
  await omApply(dOM2c, [omTask('g-om-nh', '5 Quiet Ln, Rumson', 'TOTM', [], { modifiedAt: '2026-09-30T15:00:00.000Z' }),
    omTask('g-om-nh-old', '6 Quiet Ln, Rumson', 'TOTM', [], { modifiedAt: '2026-03-30T15:00:00.000Z' })]);
  check('OM2 no history: modified in the last 120 days counts, older does not', [!!omJob(dOM2c, 'g-om-nh'), !!omJob(dOM2c, 'g-om-nh-old')], [true, false]);
  // no street number: listed for Matt, as other candidates are
  const dOM2d = omDb();
  const oOM2d = await omApply(dOM2d, [omTask('g-om-nonum', 'Sample Farm, Colts Neck', 'TOTM', omH(['2026-09-01T15:00:00.000Z', null, 'Active'], ['2026-10-01T15:00:00.000Z', 'Active', 'TOTM']))]);
  check('OM2 no street number: no job, listed with why', [!!omJob(dOM2d, 'g-om-nonum'), (oOM2d.unlinked.find(u => u.gid === 'g-om-nonum') || {}).why], [false, 'no street number']);

  // an old off-market task at the address of a job linked to another task is not a "same address" line (never a job)
  const dOM2e = omDb();
  dOM2e.T.properties.push({ id: 'p-om2e', slug: '116-sample-dr', version: 1, kind: 'sale', market: 'NJ', stage: 'Live', asana_gid: 'g-other', core: { address: '116 Sample Dr', city: 'Howell' } });
  const oOM2e = await omApply(dOM2e, [omTask('g-om-old2', '116 Sample Dr, Howell', 'Graveyard', omH(['2025-09-01T15:00:00.000Z', null, 'Active'], ['2026-05-25T15:00:00.000Z', 'Active', 'Graveyard']))]);
  check('OM2 an old off-market task at the address of a linked job is not listed', oOM2e.unlinked.some(u => u.gid === 'g-om-old2'), false);

  // OM3. cached as ignored by the old automatic rule (off market before the workspace's first Asana run, never listed
  // on the Match page): brought in now. Matt's own Ignore (the task was listed) stays. A task left out on the plan
  // while it was still on the market, which went off market later, stays out.
  const recentH = omH(['2026-07-15T15:00:00.000Z', null, 'Active'], ['2026-09-22T15:00:00.000Z', 'Active', 'Graveyard']);
  const dOM3 = omDb([
    { gid: 'g-om-auto', project_gid: NJ, kind: 'listing', name: '3 Sample Ln, Port Monmouth', ignored: true, history: recentH },
    { gid: 'g-om-listed', project_gid: NJ, kind: 'listing', name: '7 Listed Ln', ignored: true, history: recentH },
    { gid: 'g-om-plan', project_gid: NJ, kind: 'listing', name: '8 Plan Ln, Rumson', ignored: true }]);
  const laterOff = omH(['2026-07-15T15:00:00.000Z', null, 'Active'], ['2026-10-21T20:00:00.000Z', 'Active', 'TOTM']);
  await omApply(dOM3, [omTask('g-om-auto', '3 Sample Ln, Port Monmouth', 'Graveyard', recentH), omTask('g-om-listed', '7 Listed Ln, Rumson', 'Graveyard', recentH),
    omTask('g-om-plan', '8 Plan Ln, Rumson', 'TOTM', laterOff)]);
  check('OM3 set aside by the old rule: brought in now, no longer ignored', [omJob(dOM3, 'g-om-auto') && omJob(dOM3, 'g-om-auto').stage, omCache(dOM3, 'g-om-auto').ignored], ['Off market', false]);
  check('OM3 set aside on the Match page (it was listed there): stays ignored, no job', [!!omJob(dOM3, 'g-om-listed'), omCache(dOM3, 'g-om-listed').ignored], [false, true]);
  check('OM3 left out on the plan while still on the market: stays ignored, no job', [!!omJob(dOM3, 'g-om-plan'), omCache(dOM3, 'g-om-plan').ignored], [false, true]);
  const omRuns = dOM3.calls.filter(c => c.t === 'sync_runs');
  check('OM3 the earlier runs are read once, only what the rule needs', [omRuns.length, omRuns[0] && omRuns[0].cols], [1, 'started_at,totals']);
  // a run with no ignored off-market task never reads the earlier runs
  check('OM3 no ignored candidate: earlier runs not read', dOM1.calls.filter(c => c.t === 'sync_runs').length, 0);
  // the next run leaves the made job alone (no second job, no new "Found in Asana")
  await omApply(dOM3, [omTask('g-om-auto', '3 Sample Ln, Port Monmouth', 'Graveyard', recentH)]);
  check('OM3 the next run: still one job, found once', [dOM3.T.properties.filter(p => p.asana_gid === 'g-om-auto').length,
    dOM3.T.changes.filter(c => c.note === 'Found in Asana' && c.property_id === (omJob(dOM3, 'g-om-auto') || {}).id).length], [1, 1]);

  // OM4. a job already linked that goes off market keeps its stage moves as before (Off market, logged)
  const dOM4 = omDb();
  await omApply(dOM4, [omTask('g-om4', '44 Moving Rd, Rumson', 'Active', omH(['2026-09-01T15:00:00.000Z', null, 'Active']))]);
  await omApply(dOM4, [omTask('g-om4', '44 Moving Rd, Rumson', 'TOTM', omH(['2026-09-01T15:00:00.000Z', null, 'Active'], ['2026-10-20T15:00:00.000Z', 'Active', 'TOTM']))]);
  check('OM4 a linked job that goes off market moves to Off market', [omJob(dOM4, 'g-om4').stage, dOM4.T.properties.length], ['Off market', 1]);

  /* ---------- PD. Places and deals (stage 1): the sync fills places, every Lead appears at Pitch, and repeat
     listings, a sale beside a rental and our own purchases sit on one place ---------- */
  const { keyOfCore } = require('../helper/place-store.js');
  const pdDb = seed => fakeDb(Object.assign({}, seed || {}, { asana_tasks: [MARK].concat((seed && seed.asana_tasks) || []) }));
  const pdTask = (gid, name, status, extra) => omTask(gid, name, status, [], extra);
  const pdApply = (db, listings, extra) => applyRun({ client: db, run: Object.assign(omRun(listings), extra || {}), now: OM_NOW, roster: [], initials: { AB: 'agent-b' } });
  const pdJob = (d, gid) => omJob(d, gid) || { core: {} };
  const NYCX = { projectGid: NYC, market: 'NYC' };
  const BUY = { fields: { 'Deal Side': 'Buy Side' } };
  const OURS = gid => ({ task_gid: gid, ours: true });   // somebody said on Errors that it is our own purchase
  const RENT = { fields: { 'Sale/Rent': 'For Rent', '💵 Current Price': 9500 } };
  const placeRow = (id, core, market, extra) => Object.assign({ id, slug: id, key: keyOfCore(core, market), address: core.address, town: core.city || null,
    label: core.address, market, building_id: null, dev_project_id: null }, extra);
  const deal = (id, gid, core, extra) => Object.assign({ id, slug: id, kind: 'sale', market: 'NJ', stage: 'Live', stage_source: 'Asana', asana_gid: gid,
    side: 'list', core, folder_state: 'unlinked' }, extra);
  const asanaNotes = (d, id) => d.T.changes.filter(c => c.property_id === id && c.source === 'Asana');

  let dPD = pdDb();
  await pdApply(dPD, [pdTask('g-pd1', '12 Elm St, Brielle', 'Active')]);
  check('PD a new listing gets a place', [dPD.T.places.length, pdJob(dPD, 'g-pd1').place_id === (dPD.T.places[0] || {}).id, pdJob(dPD, 'g-pd1').side,
    (dPD.T.places[0] || {}).address, (dPD.T.places[0] || {}).town], [1, true, 'list', '12 Elm St', 'Brielle']);

  dPD = pdDb();
  await pdApply(dPD, [pdTask('g-pd2a', '401 E89 - 2A', 'Active', NYCX)]);
  await pdApply(dPD, [pdTask('g-pd2b', '401 E89 - 3B', 'Active', NYCX)]);
  check('PD a second unit in a known building shares it', [dPD.T.places.length, dPD.T.buildings.length,
    dPD.T.places.every(p => !!p.building_id && p.building_id === (dPD.T.buildings[0] || {}).id)], [2, 1, true]);

  dPD = pdDb();
  await pdApply(dPD, [pdTask('g-pd3', '331 Florence Rd, Rumson', 'Lead')]);
  check('PD a Lead with no Pitch date appears at the Pitch stage', [dPD.T.properties.map(p => [p.asana_gid, p.stage, p.stage_source, p.side]), dPD.T.pitches.length],
    [[['g-pd3', 'Pitch', 'Asana', 'list']], 0]);

  dPD = pdDb();
  const oPD4 = await pdApply(dPD, [pdTask('g-pd4', 'Spring St, Red Bank', 'Lead')]);
  const oPD4b = await pdApply(dPD, [], { full: false });
  check('PD a Lead with no street number is neither made nor listed, on the first run and on a later run that did not read it',
    [dPD.T.properties.length, oPD4.unlinked.filter(u => u.gid === 'g-pd4').map(u => u.why), oPD4b.unlinked.filter(u => u.gid === 'g-pd4').map(u => u.why),
      (dPD.T.sync_runs.slice(-1)[0].totals.unlinked || []).filter(u => u.gid === 'g-pd4').map(u => [u.why, u.market])],
    [0, [], [], []]);

  dPD = pdDb({ asana_tasks: [{ gid: 'g-pd6', project_gid: NJ, kind: 'listing', name: '6 Oak Ln, Rumson', ignored: true }] });
  await pdApply(dPD, [pdTask('g-pd6', '6 Oak Ln, Rumson', 'Lead')]);
  check('PD a Lead Matt ignored stays ignored', [dPD.T.properties.length, omCache(dPD, 'g-pd6').ignored], [0, true]);

  dPD = pdDb();
  await pdApply(dPD, [pdTask('g-pd7', '7 Oak Ln, Rumson', 'Lead')]);
  const idPD7 = pdJob(dPD, 'g-pd7').id;
  await pdApply(dPD, [pdTask('g-pd7', '7 Oak Ln, Rumson', 'In Prep to List')]);
  check('PD Lead to Prep moves the stage', [dPD.T.properties.length, pdJob(dPD, 'g-pd7').id === idPD7, pdJob(dPD, 'g-pd7').stage], [1, true, 'Prep']);

  dPD = pdDb();
  await pdApply(dPD, [pdTask('g-pd8', "19 Colt's Gait Lane, Holmdel", 'Lead')]);
  const idPD8 = pdJob(dPD, 'g-pd8').id;
  await pdApply(dPD, [pdTask('g-pd8', "19 Colt's Gait Lane, Holmdel", 'Graveyard')]);
  check('PD Lead to Graveyard archives: Pitch lost, never Off market', [pdJob(dPD, 'g-pd8').stage, pdJob(dPD, 'g-pd8').stage_source,
    asanaNotes(dPD, idPD8).filter(c => c.field === 'stage').map(c => [c.old_value, c.new_value, c.note])],
    ['Archived', 'Asana', [[null, 'Pitch', null], ['Pitch', 'Archived', 'Pitch lost']]]);
  await pdApply(dPD, [pdTask('g-pd8', "19 Colt's Gait Lane, Holmdel", 'Graveyard')]);
  check('PD a lost pitch stays archived while Asana keeps it in the Graveyard', pdJob(dPD, 'g-pd8').stage, 'Archived');
  await pdApply(dPD, [pdTask('g-pd8', "19 Colt's Gait Lane, Holmdel", 'In Prep to List')]);
  check('PD a lost pitch that Asana moves to Prep comes back at Prep', [dPD.T.properties.length, pdJob(dPD, 'g-pd8').id === idPD8, pdJob(dPD, 'g-pd8').stage,
    pdJob(dPD, 'g-pd8').stage_source, asanaNotes(dPD, idPD8).filter(c => c.field === 'stage').slice(-1).map(c => [c.old_value, c.new_value, c.note])],
    [1, true, 'Prep', 'Asana', [['Archived', 'Prep', 'Pitch back in Asana']]]);
  await pdApply(dPD, [pdTask('g-pd8', "19 Colt's Gait Lane, Holmdel", 'Lead', { section: 'In Prep to List' })]);
  check('PD a won pitch whose status lags at Lead stays In Prep while its task is in In Prep to List', pdJob(dPD, 'g-pd8').stage, 'Prep');
  { const sel = dPD.select; dPD.select = async (t, ...a) => { if (t === 'changes') throw new Error('away'); return sel.call(dPD, t, ...a); };
    await pdApply(dPD, [pdTask('g-pd8', "19 Colt's Gait Lane, Holmdel", 'Lead', { section: '👋 Leads' })]); dPD.select = sel; const sr = dPD.T.sync_runs[dPD.T.sync_runs.length - 1];
    check('PD back in Leads, and whether it was a pitch can\'t be read: it stays as it was, and the run says so', [pdJob(dPD, 'g-pd8').stage, (sr.errors || []).filter(e => /whether it was a pitch here/.test(e.detail)).length], ['Prep', 1]); }
  await pdApply(dPD, [pdTask('g-pd8', "19 Colt's Gait Lane, Holmdel", 'Lead', { section: '👋 Leads' })]);
  check('PD "We won it" by mistake: back in Leads in Asana, back to a pitch here', [pdJob(dPD, 'g-pd8').stage, asanaNotes(dPD, idPD8).filter(c => c.field === 'stage').slice(-1).map(c => [c.old_value, c.new_value, c.note])], ['Pitch', [['Prep', 'Pitch', 'Back in Leads in Asana']]]);
  await pdApply(dPD, [pdTask('g-pd8', "19 Colt's Gait Lane, Holmdel", 'Graveyard')]);
  await pdApply(dPD, [pdTask('g-pd8', "19 Colt's Gait Lane, Holmdel", 'Lead')]);
  check('PD a lost pitch whose seller comes back: back in Leads in Asana, an open pitch here', [dPD.T.properties.length, pdJob(dPD, 'g-pd8').stage, pdJob(dPD, 'g-pd8').stage_source], [1, 'Pitch', 'Asana']);
  dPD = pdDb();
  await pdApply(dPD, [pdTask('g-pd8m', '18 Oak Ln, Rumson', 'Lead')]);
  { const m = pdJob(dPD, 'g-pd8m'), id = m.id, last = () => asanaNotes(dPD, id).filter(c => c.field === 'stage').slice(-1).map(c => c.note)[0]; m.asana = Object.assign({}, m.asana, { offWhy: 'mistake', offWhyAt: new Date().toISOString() });
    await pdApply(dPD, [pdTask('g-pd8m', '18 Oak Ln, Rumson', 'Graveyard')]);
    const gone = [pdJob(dPD, 'g-pd8m').stage, last(), pdJob(dPD, 'g-pd8m').asana.offWhy];
    await pdApply(dPD, [pdTask('g-pd8n', '18 Oak Ln, Rumson', 'Lead')]);
    check('PD a pitch added by mistake is archived in those words, and the same home added again is a new pitch', [gone, dPD.T.properties.length, pdJob(dPD, 'g-pd8n').stage, pdJob(dPD, 'g-pd8m').stage], [['Archived', 'Added by mistake', 'mistake'], 2, 'Pitch', 'Archived']); }
  // Sale or Rental picked wrong on a pitch, put right in Asana: followed while it is a pitch, never into a home that has a live one of that kind, and never later
  const RENTED = { fields: { 'Sale/Rent': 'For Rent' } };
  dPD = pdDb();
  await pdApply(dPD, [pdTask('g-pdk', '21 Oak Ln, Rumson', 'Lead')]);
  { const was = pdJob(dPD, 'g-pdk').kind;
    await pdApply(dPD, [pdTask('g-pdk', '21 Oak Ln, Rumson', 'Lead', RENTED)]);
    const now = pdJob(dPD, 'g-pdk'), said = asanaNotes(dPD, now.id).filter(c => c.field === 'kind' && c.old_value).map(c => [c.old_value, c.new_value]);
    await pdApply(dPD, [pdTask('g-pdk', '21 Oak Ln, Rumson', 'In Prep to List', RENTED)]);
    await pdApply(dPD, [pdTask('g-pdk', '21 Oak Ln, Rumson', 'In Prep to List')]);
    check('PD a pitch takes its Sale or Rental from Asana, said once, and a listing keeps the one it has', [was, now.kind, said, pdJob(dPD, 'g-pdk').kind, dPD.T.properties.length], ['sale', 'rental', [['sale', 'rental']], 'rental', 1]); }
  dPD = pdDb();
  await pdApply(dPD, [pdTask('g-pdk1', '22 Oak Ln, Rumson', 'Active', RENTED), pdTask('g-pdk2', '22 Oak Ln, Rumson', 'Lead')]);
  await pdApply(dPD, [pdTask('g-pdk1', '22 Oak Ln, Rumson', 'Active', RENTED), pdTask('g-pdk2', '22 Oak Ln, Rumson', 'Lead', RENTED)]);
  check('PD ...but never a second live rental at one home', dPD.T.properties.map(p => [p.stage, p.kind]).sort(), [['Live', 'rental'], ['Pitch', 'sale']]);
  // a pitch's task marked a duplicate (or deleted: the same function): archived, in those words, and back when its task is
  dPD = pdDb();
  await pdApply(dPD, [pdTask('g-pdg', '23 Oak Ln, Rumson', 'Lead'), pdTask('g-pdh', '24 Oak Ln, Rumson', 'Active')]);
  await pdApply(dPD, [pdTask('g-pdg', '[Duplicate] 23 Oak Ln, Rumson', 'Lead'), pdTask('g-pdh', '[Duplicate] 24 Oak Ln, Rumson', 'Active')]);
  { const g = pdJob(dPD, 'g-pdg'), h = pdJob(dPD, 'g-pdh'), PL = require('../assets/js/places.js');
    check('PD a pitch whose task is marked a duplicate leaves the lists, and is not called lost; a listing stays where it was', [g.stage, g.stage_source, !!g.asana.gone, PL.pitchRemoved(g), PL.mistaken(g), h.stage, !!h.asana.gone,
      asanaNotes(dPD, g.id).filter(c => c.field === 'stage').slice(-1).map(c => [c.old_value, c.new_value, c.note])], ['Archived', 'Asana', true, true, false, 'Live', true, [['Pitch', 'Archived', 'Its Asana task is gone']]]);
    await pdApply(dPD, [pdTask('g-pdg', '23 Oak Ln, Rumson', 'Lead')]);
    const back = pdJob(dPD, 'g-pdg');
    check('PD ...and the same pitch is back when its task is', [dPD.T.properties.length, back.stage, !!(back.asana || {}).gone], [2, 'Pitch', false]);
    await pdApply(dPD, [pdTask('g-pdg', '[Duplicate] 23 Oak Ln, Rumson', 'Lead')]); const rent = pdTask('g-pdg', '23 Oak Ln, Rumson', 'Lead'); rent.fields = Object.assign({}, rent.fields, { 'Sale/Rent': 'For Rent' }); await pdApply(dPD, [rent]);
    check('PD ...as a rental, if that is how it comes back', [pdJob(dPD, 'g-pdg').stage, pdJob(dPD, 'g-pdg').kind], ['Pitch', 'rental']); }
  dPD = pdDb({ properties: [deal('p-pd8b', 'g-pd8b', { address: '8 Oak Ln', city: 'Rumson' }, { stage: 'Archived', stage_source: 'Matt' }), deal('p-pd8c', 'g-pd8c', { address: '6 Oak Ln', city: 'Rumson' }, { stage: 'Live', stage_source: 'Asana' })] });
  { const d = pdDb({ properties: [deal('p-pd8p', 'g-pd8p', { address: '4 Oak Ln', city: 'Rumson' }, { stage: 'Prep' })] });
    await pdApply(d, [pdTask('g-pd8p', '4 Oak Ln, Rumson', 'Lead', { section: 'Leads' })]);
    check('PD a listing that was never a pitch here is not made one by a move to Leads', pdJob(d, 'g-pd8p').stage, 'Prep'); }
  await pdApply(dPD, [pdTask('g-pd8b', '8 Oak Ln, Rumson', 'Lead'), pdTask('g-pd8c', '6 Oak Ln, Rumson', 'Lead')]);
  check('PD one Matt archived stays archived in Leads, and a listing on the market is never a pitch', [pdJob(dPD, 'g-pd8b').stage, pdJob(dPD, 'g-pd8c').stage], ['Archived', 'Live']);
  dPD = pdDb({ properties: [deal('p-pd9', 'g-pd9', { address: '9 Oak Ln', city: 'Rumson' }, { stage: 'Archived', stage_source: 'Matt' })] });
  await pdApply(dPD, [pdTask('g-pd9', '9 Oak Ln, Rumson', 'In Prep to List')]);
  check('PD a deal Matt archived stays archived at Prep in Asana', [pdJob(dPD, 'g-pd9').stage, pdJob(dPD, 'g-pd9').stage_source], ['Archived', 'Matt']);

  dPD = pdDb({ pitches: [{ id: 'q-pd10', slug: 'q-pd10', label: '10 Bay Rd', market: 'NJ', outcome: 'won', asana_gid: 'g-pd10', won_property_id: 'p-pd10' }],
    properties: [deal('p-pd10', 'g-pd10', { address: '10 Bay Rd', city: 'Rumson' }, { stage: 'Pitch', from_pitch_id: 'q-pd10' })] });
  await pdApply(dPD, [pdTask('g-pd10', '10 Bay Rd, Rumson', 'Lead', { fields: { '🗓️ Pitch': '2026-10-01' } })]);
  check('PD a won pitch row and its deal are one job', [dPD.T.properties.length, dPD.T.pitches.length, dPD.T.pitches[0].outcome, pdJob(dPD, 'g-pd10').id,
    (pdJob(dPD, 'g-pd10').asana || {}).gid, !!pdJob(dPD, 'g-pd10').place_id], [1, 1, 'won', 'p-pd10', 'g-pd10', true]);

  const PAS = 'GVC - New York/Building Information/404 PAS/6A';
  dPD = pdDb({ properties: [deal('p-pd11', 'g-pd11s', { address: '404 Park Ave S', unit: '6A', beds: 2 }, { market: 'NYC', drive_folder: PAS, folder_state: 'linked' })] });
  await pdApply(dPD, [pdTask('g-pd11s', '404 Park S - 6A', 'Active', NYCX), pdTask('g-pd11r', '404 Park S - 6A', 'Active', Object.assign({}, NYCX, RENT))]);
  const sale11 = pdJob(dPD, 'g-pd11s'), rent11 = pdJob(dPD, 'g-pd11r') || {};
  check('PD sale and rental share a place, and the rental has the sale\'s folder', [dPD.T.properties.length, dPD.T.places.length, !!sale11.place_id && sale11.place_id === rent11.place_id,
    rent11.kind, rent11.drive_folder, rent11.folder_state, (rent11.core || {}).beds], [2, 1, true, 'rental', PAS, 'linked', 2]);
  check('PD an existing row with no place gets one', [sale11.id, sale11.place_id === (dPD.T.places[0] || {}).id, asanaNotes(dPD, 'p-pd11').filter(c => c.field === 'place_id').length], ['p-pd11', true, 1]);

  const ELM = { address: '12 Elm St', city: 'Brielle' };
  const oldFacts = { beds: { value: 4, source: 'DE', bySource: { DE: 4 } }, sqft: { value: 2600, source: 'DE', bySource: { DE: 2600 } } };
  const oldElm = extra => deal('p-pd13', 'g-pd13old', Object.assign({ beds: 4, sqft: 2600, price: 1100000, facts: oldFacts }, ELM),
    Object.assign({ stage: 'Sold', place_id: 'pl-13', drive_folder: 'GVC - New Jersey/Resale/Brielle/12 Elm St', folder_state: 'linked' }, extra));
  dPD = pdDb({ places: [placeRow('pl-13', ELM, 'NJ')], properties: [oldElm()] });
  const oPD13 = await pdApply(dPD, [pdTask('g-pd13', '12 Elm St, Brielle', 'Active')]);
  const new13 = pdJob(dPD, 'g-pd13');
  check('PD a repeat listing after a sale is a second deal on the place', [dPD.T.properties.length, dPD.T.places.length, new13.place_id, oPD13.unlinked.length], [2, 1, 'pl-13', 0]);
  check('PD the repeat listing takes the folder, and none of the closed one\'s facts (D166)', [new13.drive_folder, new13.folder_state, new13.core.beds, new13.core.sqft,
    (new13.core.facts || {}).beds, new13.core.price, ((new13.core.facts || {}).price || {}).source], ['GVC - New Jersey/Resale/Brielle/12 Elm St', 'linked', undefined, undefined, undefined, 1250000, 'Asana']);
  check('PD the old deal is left as it was', [pdJob(dPD, 'g-pd13old').stage, pdJob(dPD, 'g-pd13old').core.price, asanaNotes(dPD, 'p-pd13').length], ['Sold', 1100000, 0]);

  // R11: 12 Elm St sold in Wall, and a listing started at 12 Elm St in Red Bank: its own place, and never Wall's folder
  {
    const WALLF = 'GVC - Florida/Resale/12 Elm St';
    const start = async (o) => {
      const core = Object.assign({ address: '12 Elm St' }, o.shown ? { city: o.shown } : {}), m = o.market || 'NJ';
      const d = pdDb({ places: [placeRow('pl-w', Object.assign({ address: '12 Elm St' }, o.place ? { city: o.place } : {}), m)].concat(o.more || []),
        properties: [deal('p-w', 'g-w', core, { market: m, stage: o.stage || 'Sold', kind: o.kind || 'sale', place_id: 'pl-w', drive_folder: WALLF, folder_state: 'linked', asana: { gid: 'g-w', name: '12 Elm St', fields: { '📍 City/Hood': o.asana || null } } })] });
      await pdApply(d, [pdTask('g-r', '12 Elm St', 'In Prep to List', { market: m, fields: { '📍 City/Hood': o.town === undefined ? 'Red Bank' : o.town } })]);
      const n = pdJob(d, 'g-r'), pl = d.T.places.find(p => p.id === n.place_id) || {};
      return [n.place_id === 'pl-w' ? 'theirs' : pl.town || 'no town', n.drive_folder || null, d.T.places.find(p => p.id === 'pl-w').town];
    };
    check('R11 places: the new home gets a place of its own and no folder, in New Jersey and Florida', [await start({ shown: 'Wall', place: 'Wall' }), await start({ shown: 'Wall', place: 'Wall', market: 'FL' })], [['Red Bank', null, 'Wall'], ['Red Bank', null, 'Wall']]);
    check('R11 places: also when the old place never had its town, whether its listing shows one or none', [await start({ shown: 'Wall' }), await start({})], [['Red Bank', null, null], ['Red Bank', null, null]]);
    check('R11 places: also beside a live listing of the other kind', await start({ shown: 'Wall', place: 'Wall', stage: 'Live', kind: 'rental' }), ['Red Bank', null, 'Wall']);
    check('R11 places: a new task with no town takes neither the place nor the folder', await start({ shown: 'Wall', place: 'Wall', town: null }), ['no town', null, 'Wall']);
    check('R11 places: the same town is the same home: the place and the folder, by the listing\'s town or only the place\'s', [await start({ shown: 'Wall', town: 'Wall Township' }), await start({ place: 'Wall', town: 'Wall' })], [['theirs', WALLF, null], ['theirs', WALLF, 'Wall']]);
    check('R11 places: the town Asana gave the old listing counts before the one it shows', await start({ shown: 'Red Bank', asana: 'Wall', place: 'Red Bank', town: 'Red Bank' }), ['Red Bank', null, 'Red Bank']);
    check('R11 places: the place already made for this home is taken', (await start({ shown: 'Wall', place: 'Wall', more: [placeRow('pl-r', { address: '12 Elm St', city: 'Red Bank' }, 'NJ')] })), ['Red Bank', null, 'Wall']);
    check('R11 places: New York keeps the place and the folder, whatever the neighborhood', await start({ market: 'NYC', shown: 'Wall', place: 'Wall' }), ['theirs', WALLF, 'Wall']);
  }

  dPD = pdDb({ places: [placeRow('pl-13', ELM, 'NJ')], properties: [oldElm(), deal('p-pd14', 'g-pd14old', Object.assign({}, ELM), { stage: 'Off market', place_id: 'pl-13' })] });
  await pdApply(dPD, [pdTask('g-pd14', '12 Elm St, Brielle', 'In Prep to List')]);
  check('PD a third listing after two old deals is a new deal', [dPD.T.properties.length, (pdJob(dPD, 'g-pd14') || {}).place_id, (pdJob(dPD, 'g-pd14') || {}).stage], [3, 'pl-13', 'Prep']);

  dPD = pdDb({ properties: [deal('p-pd15', 'g-pd15a', { address: '15 Elm St', city: 'Brielle' })] });
  const oPD15 = await pdApply(dPD, [pdTask('g-pd15b', '15 Elm St, Brielle', 'Active')]);
  check('PD two live tasks of one kind stay refused', [dPD.T.properties.length, oPD15.unlinked.filter(u => u.gid === 'g-pd15b').map(u => [u.why, u.propertyId])],
    [1, [['same address', 'p-pd15']]]);

  const BROWN = { address: '401 Brown St', city: 'Brielle' };
  const brownDev = extra => Object.assign({ id: 'dev-brown', slug: '401-brown-st', label: '401 Brown St', market: 'NJ', milestones: {} }, extra);
  // the house's own List-Side task sits in the TJ New Dev section, as 401 Brown St's does: that is how the purchase beside it is ours
  dPD = pdDb({ dev_projects: [brownDev({ house_listing_id: 'p-pd16' })], places: [placeRow('pl-16', BROWN, 'NJ', { dev_project_id: 'dev-brown' })],
    properties: [deal('p-pd16', 'g-pd16l', Object.assign({ beds: 5 }, BROWN), { stage: 'Prep', place_id: 'pl-16', dev_project_id: 'dev-brown', drive_folder: 'GVC - New Jersey/New Development/401 Brown St', folder_state: 'linked' })],
    asana_tasks: [{ gid: 'g-pd16l', project_gid: NJ, kind: 'listing', name: '401 Brown St, Brielle', section: 'TJ New Dev', fields: { 'Deal Side': 'List Side' }, property_id: 'p-pd16' }], buy_side_answers: [OURS('g-pd16b')] });
  const oPD16 = await pdApply(dPD, [pdTask('g-pd16b', '401 Brown st, Brielle', 'Active', BUY)], { full: false });
  const buy16 = pdJob(dPD, 'g-pd16b') || { core: {} };
  check('PD our own purchase is a buy deal on the place', [dPD.T.properties.length, buy16.side, buy16.stage, buy16.place_id, buy16.dev_project_id, oPD16.unlinked.length],
    [2, 'buy', 'Live', 'pl-16', 'dev-brown', 0]);
  check('PD a purchase inherits nothing', [buy16.drive_folder || null, buy16.folder_state, buy16.core.beds === undefined], [null, 'unlinked', true]);
  check('PD the list-side deal is untouched, and stays the development\'s house', [asanaNotes(dPD, 'p-pd16').length, pdJob(dPD, 'g-pd16l').stage, dPD.T.dev_projects[0].house_listing_id],
    [0, 'Prep', 'p-pd16']);

  dPD = pdDb({ dev_projects: [brownDev()], buy_side_answers: [OURS('g-pd17b')] });
  const oPD17 = await pdApply(dPD, [pdTask('g-pd17b', '401 Brown st, Brielle', 'Active', BUY), pdTask('g-pd17l', '401 Brown St, Brielle', 'TJ New Dev')]);
  const buy17 = pdJob(dPD, 'g-pd17b') || {}, list17 = pdJob(dPD, 'g-pd17l') || {};
  check('PD a listing arriving after the purchase is created, not refused, and becomes the development\'s house',
    [buy17.side, list17.side, list17.stage, !!buy17.place_id && buy17.place_id === list17.place_id, dPD.T.dev_projects[0].house_listing_id === list17.id, oPD17.unlinked.length],
    ['buy', 'list', 'Prep', true, true, 0]);

  dPD = pdDb({ dev_projects: [brownDev()], places: [placeRow('pl-18', BROWN, 'NJ', { dev_project_id: 'dev-brown' })], buy_side_answers: [OURS('g-pd18')] });
  await pdApply(dPD, [pdTask('g-pd18', '401 Brown St, Brielle', 'Accepted Offer', BUY)]);
  check('PD a purchase never becomes the development\'s house', [(pdJob(dPD, 'g-pd18') || {}).side, (pdJob(dPD, 'g-pd18') || {}).dev_project_id, dPD.T.dev_projects[0].house_listing_id || null],
    ['buy', 'dev-brown', null]);
  check('PD a purchase at a development\'s street is logged as ours, not as joining it', asanaNotes(dPD, pdJob(dPD, 'g-pd18').id).filter(c => c.field === 'dev_project_id').map(c => c.note),
    ['Our own purchase for the development 401 Brown St']);

  dPD = pdDb({ dev_projects: [brownDev()], places: [placeRow('pl-19', BROWN, 'NJ', { dev_project_id: 'dev-brown' })], buy_side_answers: [OURS('g-pd19')] });
  const oPD19 = await pdApply(dPD, [pdTask('g-pd19', '401 Brown St, Brielle', 'Complete', BUY)]);
  check('PD a closed Buy Side task stays out', [dPD.T.properties.length, oPD19.unlinked.length], [0, 0]);

  dPD = pdDb();
  const oPD20 = await pdApply(dPD, [pdTask('g-pd20', '77 Client Rd, Rumson', 'Active', BUY)]);
  check('PD a client\'s buy side stays out', [dPD.T.properties.length, oPD20.unlinked.length], [0, 0]);

  // a client's buy side at one of our developments stays out too (decision 5): a Le Reve unit, and a buyer of our listed house
  dPD = pdDb({ places: [placeRow('pl-26', { address: '200 E Boca Raton Rd', unit: 'D', city: 'Boca Raton' }, 'FL', { dev_project_id: 'dev-lr' })] });
  const oPD26 = await pdApply(dPD, [pdTask('g-pd26', '200 E Boca Raton Rd - D', 'In Contract', BUY)]);
  check('PD a client\'s buy side of a Le Reve unit stays out', [dPD.T.properties.length, oPD26.unlinked.length], [0, 0]);
  dPD = pdDb({ dev_projects: [brownDev({ house_listing_id: 'p-pd27' })], places: [placeRow('pl-27', BROWN, 'NJ', { dev_project_id: 'dev-brown' })],
    properties: [deal('p-pd27', 'g-pd27l', Object.assign({}, BROWN), { stage: 'Live', place_id: 'pl-27', dev_project_id: 'dev-brown' })] });
  const oPD27 = await pdApply(dPD, [pdTask('g-pd27b', '401 Brown St, Brielle', 'In Contract', BUY)]);
  check('PD a buyer of our listed house stays out', [dPD.T.properties.length, oPD27.unlinked.length], [1, 0]);

  // a Lead refused as "same address" stays listed on a later run that did not read it again
  dPD = pdDb({ properties: [deal('p-pd28', 'g-pd28a', { address: '28 Elm St', city: 'Brielle' })] });
  const oPD28 = await pdApply(dPD, [pdTask('g-pd28b', '28 Elm St, Brielle', 'Lead')]);
  const oPD28b = await pdApply(dPD, [], { full: false });
  const why28 = o => o.unlinked.filter(u => u.gid === 'g-pd28b').map(u => [u.why, u.propertyId]);
  check('PD a Lead refused as same address is listed on the next run that did not read it', [dPD.T.properties.length, why28(oPD28), why28(oPD28b)],
    [1, [['same address', 'p-pd28']], [['same address', 'p-pd28']]]);
  dPD.T.asana_tasks.find(r => r.gid === 'g-pd28b').ignored = true;
  check('PD ... unless Matt ignored it', why28(await pdApply(dPD, [], { full: false })), []);

  // a repeat listing takes its folder from the newest earlier deal that has one (a later lost pitch had none); a closed deal's facts are never copied (D166)
  dPD = pdDb({ places: [placeRow('pl-13', ELM, 'NJ')], properties: [oldElm({ created_at: '2020-01-01T00:00:00Z' }),
    deal('p-pd29', 'g-pd29lost', Object.assign({ beds: 5 }, ELM), { stage: 'Archived', place_id: 'pl-13', created_at: '2025-06-01T00:00:00Z', milestones: { pitchedOn: { on: '2025-05-01' } } })] });
  await pdApply(dPD, [pdTask('g-pd29', '12 Elm St, Brielle', 'Active')]);
  const new29 = pdJob(dPD, 'g-pd29');
  check('PD a repeat listing takes the folder of the newest deal that has one, and no fact of a closed one', [new29.drive_folder, new29.folder_state, new29.core.beds,
    asanaNotes(dPD, new29.id).filter(c => c.field === 'drive_folder').map(c => c.new_value)],
    ['GVC - New Jersey/Resale/Brielle/12 Elm St', 'linked', undefined, ['GVC - New Jersey/Resale/Brielle/12 Elm St']]);

  // D166: a listing's own year folder is never shared: the copy takes the newest other row's folder, or none
  {
    const HOME = 'GVC - New Jersey/Rentals/12 Elm St', on = (id, folder, at, extra) => deal(id, 'g-' + id, Object.assign({}, ELM), Object.assign({ stage: 'Sold', place_id: 'pl-13', drive_folder: folder, folder_state: 'linked', created_at: at }, extra));
    const run = async props => { const d = pdDb({ places: [placeRow('pl-13', ELM, 'NJ')], properties: props }); await pdApply(d, [pdTask('g-yf', '12 Elm St, Brielle', 'Active')]); return d; };
    const a = await run([on('y1', HOME, '2020-01-01T00:00:00Z'), on('y2', HOME + '/2025 listing', '2025-01-01T00:00:00Z')]);
    check('PD a repeat listing skips another listing\'s year folder', [pdJob(a, 'g-yf').drive_folder, a.T.properties.find(p => p.id === 'y2').drive_folder], [HOME, HOME + '/2025 listing']);
    const b = await run([on('y3', HOME + '/2025 listing', '2025-01-01T00:00:00Z')]);
    check('PD ... and stays with no folder when that is the only one', [pdJob(b, 'g-yf').drive_folder || null, pdJob(b, 'g-yf').folder_state, asanaNotes(b, pdJob(b, 'g-yf').id).some(c => c.field === 'drive_folder')], [null, 'unlinked', false]);
  }

  // D166: only a live deal's facts are copied, so a sale and its rental still share them and a newer closed one can't hide them
  {
    const REC = { value: 4, source: 'DE', bySource: { DE: 4 } };
    const sale = deal('p-lv', 'g-lv', Object.assign({ beds: 4, facts: { beds: REC } }, ELM), { stage: 'Live', kind: 'sale', place_id: 'pl-13', created_at: '2025-01-01T00:00:00Z' });
    const rented = deal('p-rt', 'g-rt', Object.assign({ beds: 2 }, ELM), { stage: 'Rented', kind: 'rental', place_id: 'pl-13', created_at: '2026-01-01T00:00:00Z' });
    const sold = Object.assign(JSON.parse(JSON.stringify(sale)), { stage: 'Sold' });
    const RENT = { fields: { 'Sale/Rent': 'For Rent' } };
    const go = async (props, extra) => { const d = pdDb({ places: [placeRow('pl-13', ELM, 'NJ')], properties: props }); await pdApply(d, [pdTask('g-fx', '12 Elm St, Brielle', 'Active', extra)]); return d; };
    const live = await go([JSON.parse(JSON.stringify(sale)), rented], RENT);
    check('PD a rental beside a live sale takes the sale\'s facts, not the newer closed rental\'s', [pdJob(live, 'g-fx').kind, pdJob(live, 'g-fx').core.beds, pdJob(live, 'g-fx').core.facts.beds], ['rental', 4, REC]);
    const gone = await go([JSON.parse(JSON.stringify(sold))]), old = gone.T.properties.find(p => p.id === 'p-lv');
    check('PD a home that comes back copies no closed fact, and the old listing is unchanged', [pdJob(gone, 'g-fx').core.beds, asanaNotes(gone, pdJob(gone, 'g-fx').id).some(c => c.note === 'From the earlier deal at this place'), old.core, old.stage],
      [undefined, false, sold.core, 'Sold']);
    const row = pdJob(live, 'g-fx'); await pdApply(live, [pdTask('g-fx', '12 Elm St, Brielle', 'Active', RENT)]);
    check('PD synced again, a listing keeps every fact it had', pdJob(live, 'g-fx').core.facts.beds, REC);
  }

  // a place in a building: the building's facts are read from the building, never copied onto the new deal; a place with no building copies them
  {
    const REC = { value: 'No pets', source: 'Matt', bySource: { Matt: 'No pets' } };
    const UNIT = { address: '401 E89', unit: '2A', beds: 3, petPolicy: 'No pets', facts: { petPolicy: REC } };
    const dB = pdDb({ places: [placeRow('pl-b1', UNIT, 'NYC', { building_id: 'b-1' })], buildings: [{ id: 'b-1', key: 'NYC|401 e89', label: '401 E89', facts: {} }],
      properties: [deal('p-b1', 'g-b1old', UNIT, { market: 'NYC', kind: 'rental', place_id: 'pl-b1', created_at: '2025-06-01T00:00:00Z' })] });
    await pdApply(dB, [pdTask('g-b1', '401 E89 - 2A', 'Active', NYCX)]);
    const nb = pdJob(dB, 'g-b1');
    check('PD a sale beside a live rental in a building copies its place facts but not the building\'s', [nb.place_id, nb.core.beds, nb.core.petPolicy, nb.core.facts && nb.core.facts.petPolicy,
      asanaNotes(dB, nb.id).filter(c => c.note === 'From the earlier deal at this place').map(c => c.field)], ['pl-b1', 3, undefined, undefined, ['beds']]);
    const NJU = { address: '12 Elm St', city: 'Brielle', beds: 3, petPolicy: 'No pets', facts: { petPolicy: REC } };
    const dN = pdDb({ places: [placeRow('pl-n1', NJU, 'NJ')], properties: [deal('p-n1', 'g-n1old', NJU, { kind: 'rental', place_id: 'pl-n1', created_at: '2025-06-01T00:00:00Z' })] });
    await pdApply(dN, [pdTask('g-n1', '12 Elm St, Brielle', 'Active')]);
    const nn = pdJob(dN, 'g-n1');
    check('PD a sale beside a live rental at a place with no building inherits a board rule, and logs it', [nn.core.petPolicy, nn.core.facts && nn.core.facts.petPolicy,
      asanaNotes(dN, nn.id).filter(c => c.note === 'From the earlier deal at this place').map(c => c.field).sort()], ['No pets', REC, ['beds', 'petPolicy']]);
  }

  // M29 skips a job on the house's place: a repeat listing at a single-house development is no "listed twice"
  const OAK = { address: '25 Oak Ln', city: 'Rumson' };
  dPD = pdDb({ dev_projects: [{ id: 'dev-oak', slug: '25-oak-ln', label: '25 Oak Ln', market: 'NJ', milestones: {}, house_listing_id: 'p-pd25' }],
    places: [placeRow('pl-25', OAK, 'NJ', { dev_project_id: 'dev-oak' })],
    properties: [deal('p-pd25', 'g-pd25old', Object.assign({}, OAK), { stage: 'Sold', place_id: 'pl-25', dev_project_id: 'dev-oak' })] });
  await pdApply(dPD, [pdTask('g-pd25', '25 Oak Ln, Rumson', 'Active')]);
  const new25 = pdJob(dPD, 'g-pd25') || {};
  check('PD a repeat listing at a single-house development has no Listed twice line', [new25.place_id, new25.dev_project_id, Array.isArray((new25.match || {}).list),
    ((new25.match || {}).list || []).some(m => m.code === 'M29')], ['pl-25', 'dev-oak', true, false]);

  // run twice, nothing new; two new tasks at one new address share a place in one run
  dPD = pdDb({ dev_projects: [brownDev()], buy_side_answers: [OURS('g-pd22b')] });
  const twice = [pdTask('g-pd22s', '88 New Rd - 1A', 'Active', NYCX), pdTask('g-pd22r', '88 New Rd - 1A', 'Active', Object.assign({}, NYCX, RENT)),
    pdTask('g-pd22p', '90 New Rd, Rumson', 'Lead'), pdTask('g-pd22b', '401 Brown st, Brielle', 'Active', BUY), pdTask('g-pd22l', '401 Brown St, Brielle', 'TJ New Dev')];
  await pdApply(dPD, twice);
  check('PD two new tasks at one new address share a place in one run', [dPD.T.properties.length, dPD.T.places.length,
    pdJob(dPD, 'g-pd22s').place_id === pdJob(dPD, 'g-pd22r').place_id, dPD.T.buildings.length], [5, 3, true, 1]);
  const counts = d => [d.T.places.length, d.T.buildings.length, d.T.properties.length, d.T.changes.length];
  const firstPD = counts(dPD);
  await pdApply(dPD, twice);
  check('PD run twice, nothing new', counts(dPD), firstPD);

  /* ---------- NF. Asana's name is the workspace's name (stage 2): the label follows the task, a renamed unit moves
     the deal's place, a respelling moves nothing ---------- */
  const NYCP = (id, core, extra) => placeRow(id, core, 'NYC', extra);
  const nyDeal = (id, gid, core, extra) => deal(id, gid, core, Object.assign({ market: 'NYC' }, extra));
  const E57 = { address: '200 East 57th Street', unit: '17A' };

  let dNF = pdDb({ places: [NYCP('pl-nf1', E57)], properties: [nyDeal('p-nf1', 'g-nf1', Object.assign({}, E57), { label: '200 East 57th Street, Residence 17A', place_id: 'pl-nf1' })] });
  await pdApply(dNF, [pdTask('g-nf1', '200 E57 - 17A', 'Active', NYCX)]);
  check('NF a linked task\'s name becomes the label', [pdJob(dNF, 'g-nf1').label, asanaNotes(dNF, 'p-nf1').filter(c => c.field === 'label').map(c => [c.old_value, c.new_value])],
    ['200 E57 - 17A', [['200 East 57th Street, Residence 17A', '200 E57 - 17A']]]);
  check('NF a respelling keeps the long address for print', [pdJob(dNF, 'g-nf1').core.address, pdJob(dNF, 'g-nf1').core.unit], ['200 East 57th Street', '17A']);
  check("NF a respelling keeps the deal's place, its key and its address", [pdJob(dNF, 'g-nf1').place_id, dNF.T.places.length, dNF.T.places[0].key, dNF.T.places[0].address],
    ['pl-nf1', 1, keyOfCore(E57, 'NYC'), '200 East 57th Street']);

  dNF = pdDb();
  await pdApply(dNF, [pdTask('g-nf2', '402 E59 - 6A (Rental)', 'Active', NYCX)]);
  check('NF a new deal\'s label is the task name', [pdJob(dNF, 'g-nf2').label, pdJob(dNF, 'g-nf2').slug, pdJob(dNF, 'g-nf2').kind], ['402 E59 - 6A', '402-e59-residence-6a', 'rental']);

  dNF = pdDb({ places: [NYCP('pl-nf3', E57)], properties: [nyDeal('p-nf3', 'g-nf3', Object.assign({}, E57), { label: '200 E57 - 17A', place_id: 'pl-nf3' })] });
  const snapPlaces = () => JSON.stringify(dNF.T.places.map(p => { const x = Object.assign({}, p); delete x.version; return x; }));
  const before3 = snapPlaces();
  await pdApply(dNF, [pdTask('g-nf3', '200 E57 - 17A', 'Active', NYCX)]);   // the stored address is the long form
  check('NF a respelling moves nothing', [snapPlaces() === before3, pdJob(dNF, 'g-nf3').place_id, pdJob(dNF, 'g-nf3').core.unit,
    asanaNotes(dNF, 'p-nf3').filter(c => ['unit', 'address', 'place_id'].indexOf(c.field) !== -1).length], [true, 'pl-nf3', '17A', 0]);

  const H4 = { address: '400 E59', unit: '4H' }, H3 = { address: '400 E59', unit: '3H' };
  dNF = pdDb({ places: [NYCP('pl-nf4', H4)], properties: [nyDeal('p-nf4', 'g-nf4', Object.assign({}, H4), { label: '400 E59 - 4H', place_id: 'pl-nf4' })] });
  const renamed4 = [pdTask('g-nf4', '400 E59 - 3H', 'Active', NYCX)];
  await pdApply(dNF, renamed4);
  const pl4 = dNF.T.places[0] || {};
  check('NF a renamed unit moves the deal\'s place', [dNF.T.places.length, pl4.id, pl4.key, pl4.label, pdJob(dNF, 'g-nf4').place_id, pdJob(dNF, 'g-nf4').core.unit],
    [1, 'pl-nf4', keyOfCore(H3, 'NYC'), '400 E59 - 3H', 'pl-nf4', '3H']);
  check('NF a renamed unit is logged as renamed in Asana', asanaNotes(dNF, 'p-nf4').filter(c => c.field === 'unit').map(c => [c.old_value, c.new_value, c.note]),
    [['4H', '3H', 'Renamed in Asana']]);
  const nf4 = counts(dNF);
  await pdApply(dNF, renamed4);
  check('NF run twice, nothing new', counts(dNF), nf4);

  const ST = { address: '12 Sample St', city: 'Red Bank' };
  dNF = pdDb({ places: [placeRow('pl-nf6', ST, 'NJ')], properties: [deal('p-nf6', 'g-nf6', Object.assign({}, ST), { market: 'NJ', label: '12 Sample St', place_id: 'pl-nf6' })] });
  await pdApply(dNF, [pdTask('g-nf6', '12 Sample Ave', 'Active')]);
  check('NF a street put right from St to Ave reaches the place too, though its key is the same', [dNF.T.places.length, dNF.T.places[0].address, dNF.T.places[0].label, pdJob(dNF, 'g-nf6').core.address, pdJob(dNF, 'g-nf6').place_id],
    [1, '12 Sample Ave', '12 Sample Ave', '12 Sample Ave', 'pl-nf6']);

  dNF = pdDb({ places: [NYCP('pl-nf5a', H4), NYCP('pl-nf5b', H3)],
    properties: [nyDeal('p-nf5old', 'g-nf5old', Object.assign({}, H3), { label: '400 E59 - 3H', stage: 'Sold', place_id: 'pl-nf5b', created_at: '2020-01-01T00:00:00Z' }),
      nyDeal('p-nf5', 'g-nf5', Object.assign({}, H4), { label: '400 E59 - 4H', place_id: 'pl-nf5a', created_at: '2026-06-01T00:00:00Z' })] });
  await pdApply(dNF, [pdTask('g-nf5', '400 E59 - 3H', 'Active', NYCX)]);
  check('NF a rename onto a known place joins it', [pdJob(dNF, 'g-nf5').place_id, dNF.T.places.map(p => p.id), dNF.T.properties.filter(p => p.place_id === 'pl-nf5a').length,
    asanaNotes(dNF, 'p-nf5').filter(c => c.field === 'place_id').map(c => [c.old_value, c.new_value])],
    ['pl-nf5b', ['pl-nf5a', 'pl-nf5b'], 0, [['pl-nf5a', 'pl-nf5b']]]);

  dNF = pdDb({ properties: [nyDeal('p-nf7', 'g-nf7', { address: '400 E59', unit: '4H' }, { label: '400 E59 - 4H' })] });
  await pdApply(dNF, [pdTask('g-nf7', '400 E59 - 3H', 'Active', NYCX)]);
  check('NF a placeless deal renamed to a new unit is placed at the new unit', [dNF.T.places.map(p => p.key), pdJob(dNF, 'g-nf7').place_id === (dNF.T.places[0] || {}).id,
    pdJob(dNF, 'g-nf7').core.unit], [[keyOfCore({ address: '400 E59', unit: '3H' }, 'NYC')], true, '3H']);
  const nf7 = counts(dNF);
  await pdApply(dNF, [pdTask('g-nf7', '400 E59 - 3H', 'Active', NYCX)]);
  check('NF a placeless deal renamed: run twice, nothing new', counts(dNF), nf7);

  const OAK6 = { address: '6 Oak Ln', city: 'Rumson' };
  dNF = pdDb({ places: [placeRow('pl-nf6', OAK6, 'NJ', { label: '6 Oak Ln, Rumson' })],
    properties: [deal('p-nf6old', 'g-nf6old', Object.assign({}, OAK6), { label: '6 Oak Ln, Rumson', stage: 'Sold', place_id: 'pl-nf6', created_at: '2020-01-01T00:00:00Z' }),
      deal('p-nf6', 'g-nf6', Object.assign({}, OAK6), { label: '6 Oak Ln, Rumson', place_id: 'pl-nf6', created_at: '2026-06-01T00:00:00Z' })] });
  await pdApply(dNF, [pdTask('g-nf6old', '6 Oak Lane', 'Complete')]);
  check('NF an older deal\'s new name leaves the place\'s label', [pdJob(dNF, 'g-nf6old').label, dNF.T.places[0].label], ['6 Oak Lane', '6 Oak Ln, Rumson']);
  await pdApply(dNF, [pdTask('g-nf6', '6 Oak Ln', 'Active')]);
  check('NF the place\'s label follows its newest deal', [pdJob(dNF, 'g-nf6').label, dNF.T.places[0].label, pdJob(dNF, 'g-nf6').place_id], ['6 Oak Ln', '6 Oak Ln', 'pl-nf6']);

  // the job page's Units card: a purchase is never one of the development's houses
  require('../assets/js/job-page/units.js');
  check('PD units.houses leaves a purchase out', globalThis.GVC_JP.units.houses([{ slug: 'h', stage: 'Prep', core: BROWN }, { slug: 'b', stage: 'Live', side: 'buy', core: BROWN }])
    .map(u => u.jobUrl), ['../job/?listing=h']);

  /* ---------- R6. A task the desktop app makes for "Start a listing" becomes exactly one listing, in the place the folder step recorded
     (the app makes the place, then the task; the one-task sync then finds the place by the task's name and makes the row). ---------- */
  {
    const { findOrMakePlace } = require('../helper/place-store.js');
    const AWR = require('../helper/asana-write.js');
    const name = AWR.taskNameOf({ address: '1 Test St', unit: '4A', type: 'resale', market: 'NYC' });
    const task = omTask('g-r6', name, 'In Prep to List', [], { projectGid: NYC, market: 'NYC', permalink: 'https://app.asana.com/0/' + NYC + '/g-r6', fields: { '🧑‍💼 Point Person': 'AB' } });
    const dR6 = omDb();
    const cacheR6 = { places: [], buildings: [] };
    const place = await findOrMakePlace(dR6, cacheR6, { core: { address: '1 Test St', unit: '4A', city: null }, market: 'NYC', devId: null });
    const placesBefore = dR6.T.places.length;
    const oR6 = await omApply(dR6, [task]);
    const rows = dR6.T.properties.filter(p => p.asana_gid === 'g-r6');
    check('R6 a made task becomes exactly one listing, a deal on the folder step\'s place (no second place)', [rows.length, oR6.created, rows[0] && rows[0].place_id === place.id, dR6.T.places.length === placesBefore, rows[0] && rows[0].stage, rows[0] && rows[0].side],
      [1, 1, true, true, 'Prep', 'list']);
    const o2 = await omApply(dR6, [task]);
    check('R6 the next run makes no second listing', [dR6.T.properties.filter(p => p.asana_gid === 'g-r6').length, o2.created], [1, 0]);
  }

  /* ---------- R9. A date put right from the workspace: the sync brings it back like any other, and an older read never sticks ---------- */
  {
    const FXS = require('../assets/js/asana-fix.js'), EE = FXS.asanaField('exclusiveExpiresOn'), CCF = FXS.asanaField('ccOn');
    const t9 = f => omTask('g-r9', '9 Sample Rd', 'Active', [], { fields: Object.assign({ [EE]: '2026-12-20', [CCF]: null }, f || {}) });
    const d9 = omDb(); await omApply(d9, [t9()]);
    const held = () => FXS.stored(omJob(d9, 'g-r9')).exclusiveExpiresOn;
    const before = held();
    await omApply(d9, [t9({ [EE]: '2027-06-20' })]); const after = held();
    await omApply(d9, [t9()]); const late = held();   // a read that began before the write lands last
    await omApply(d9, [t9({ [EE]: '2027-06-20' })]);
    check('R9 the saved date comes back; a read begun before it can bring the old one for a moment, and the next read the new', [before, after, late, held(), omJob(d9, 'g-r9').milestones.exclusiveExpiresOn.on], ['2026-12-20', '2027-06-20', '2026-12-20', '2027-06-20', '2027-06-20']);
    const row = omJob(d9, 'g-r9');
    row.asana = Object.assign({}, row.asana, { kept: { dates: { ccOn: '2027-02-02' } } });
    await omApply(d9, [t9({ [EE]: '2027-06-20' })]);
    const still = (omJob(d9, 'g-r9').asana.kept || {}).dates;
    await omApply(d9, [t9({ [EE]: '2027-06-20', [CCF]: '2027-03-01' })]);
    check('R9 a kept date stays a hint until its own field is filled, then goes', [still, omJob(d9, 'g-r9').asana.kept || null, omJob(d9, 'g-r9').milestones.ccOn.on], [{ ccOn: '2027-02-02' }, null, '2027-03-01']);
  }

  // a price saved from the listing's page, the app's half (helper/price-write.js) and then the sync's read of it: one line in the log, whoever writes it
  {
    const PW = require('../helper/price-write.js'), ORI = '💵 Original Price', CURR = '💵 Current Price';
    const at = (cur, ori) => omTask('g-pr', '12 Sample Ln, Rumson', 'Active', omH(['2026-06-04T15:00:00.000Z', 'In Prep to List', 'Active']), { fields: { [CURR]: cur, [ORI]: ori } });
    const both = async (field, from, to, before, after, elliman) => {
      const d = omDb(); await omApply(d, [at(...before)]);
      const p = omJob(d, 'g-pr');
      if (elliman) { const F = require('../assets/js/job-facts.js'); p.de = { price: elliman }; p.core = Object.assign({}, p.core, { facts: F.applyFact(p.core.facts, 'price', 'DE', elliman).facts }); p.core.price = p.core.facts.price.value; }
      const n = d.T.changes.length, w = { id: 'w', status: 'waiting', field: 'price', property_id: p.id, task_gid: 'g-pr', asked_by: 'Sam', asked_at: OM_NOW, value: { field, from, to, stage: field === 'original' ? 'Prep' : 'Live' } };
      if (field === 'original') p.stage = 'Prep';
      const raw = v => ({ gid: 'g-pr', name: '12 Sample Ln, Rumson', completed: false, memberships: [{ project: { gid: NJ }, section: { name: field === 'original' ? 'In Prep to List' : 'Active' } }], custom_fields: [{ gid: 's', name: 'Sale/Rent', type: 'enum', display_value: 'For Sale' }, { gid: 'd', name: 'Deal Side', type: 'enum', display_value: 'List Side' },
        { gid: 'c', name: field === 'original' ? ORI : CURR, type: 'number', number_value: v }].concat(field === 'original' ? [{ gid: 'u', name: CURR, type: 'number', number_value: null }, { gid: 'l', name: 'Listing Status', type: 'enum', display_value: 'In Prep' }] : []) });
      let now = from;
      (d.T.asana_writes = d.T.asana_writes || []).push(w);
      const file = require('path').join(require('fs').mkdtempSync(require('path').join(require('os').tmpdir(), 'gvc-price-sync-')), 'c.json');
      const got = await PW.runPriceRow(Object.assign({}, w), { db: d, call: async (m, u, b) => { if (m === 'PUT') now = b.data.custom_fields.c; return raw(now); }, clock: () => new Date(OM_NOW), sw: { on: true, markets: ['NJ'] }, listings: { NJ }, countFile: file, sent: () => {}, log: () => {} });
      const first = d.T.changes.length;
      await omApply(d, [at(...after)]); await omApply(d, [at(...after)]);
      return { got, app: first - n, sync: d.T.changes.slice(first).filter(c => c.source !== 'match').length, ask: !!omJob(d, 'g-pr').asana.priceAsk, fields: field === 'original' ? d.T.changes.slice(first).map(c => c.field).filter(f => /rice/.test(f)).sort().join() : undefined };
    };
    check('price: Asana\'s own price on the page: the sync\'s line alone, and the note is still there', await both('current', 1250000, 1200000, [1250000, null], [1200000, null]), { got: 'done', app: 0, sync: 1, ask: true });
    check('price: Elliman\'s price on the page: the app\'s line alone', await both('current', 1250000, 1200000, [1250000, null], [1200000, null], 1250000), { got: 'done', app: 1, sync: 0, ask: true });
    check('price: Current filled with what Original already said: the app\'s line alone', await both('current', null, 1300000, [null, 1300000], [1300000, 1300000]), { got: 'done', app: 1, sync: 0, ask: true });
    check('price: an Original Price, on Elliman or not: the sync says it, never the app (off Elliman the page\'s price moves with it)', [await both('original', 1300000, 1350000, [null, 1300000], [null, 1350000]), await both('original', 1300000, 1350000, [null, 1300000], [null, 1350000], 1250000)].map(x => [x.got, x.app, x.fields]), [['done', 0, 'originalPrice,price'], ['done', 0, 'originalPrice']]);
    check('price: the note goes with the task', [snapshotKeeps('g-pr'), snapshotKeeps('other')], [true, false]);
    // whose deal a date is, kept with the date, in each market; a day given here with a stage move is this deal's
    for (const [market, project] of [['NJ', NJ], ['NYC', NYC], ['FL', 'fl-listings']]) {
      const d = omDb(), H = [].concat(omH(['2026-03-01T15:00:00.000Z', 'Active', 'Accepted Offer'], ['2026-04-01T15:00:00.000Z', 'Accepted Offer', 'Active'], ['2026-09-01T15:00:00.000Z', 'Active', 'Accepted Offer']),
        [{ type: 'date', at: '2026-03-01T15:01:00.000Z', key: 'acceptedOfferOn', from: null, to: '2026-03-01' }, { type: 'date', at: '2026-03-01T15:02:00.000Z', key: 'ccOn', from: null, to: '2026-12-15' }]);
      const t = omTask('g-old', '14 Sample Ln, Rumson', 'Accepted Offer', H, { market, projectGid: project, fields: { '🗓️ AO Date': '2026-03-01', '🗓️ CC Date': '2026-12-15' } });
      await omApply(d, [t]); await omApply(d, [t]);
      const p = omJob(d, 'g-old'), marks = () => ['acceptedOfferOn', 'ccOn'].map(k => omJob(d, 'g-old').milestones[k].old), n = d.T.changes.length, before = marks();
      d.T.asana_writes.push({ id: 'w1', field: 'stage', status: 'done', property_id: p.id, task_gid: 'g-old', value: 'offer-in', stage_on: '2026-03-01', done_at: '2026-09-01T15:00:01.000Z' }, { id: 'w2', field: 'stage', status: 'failed', property_id: p.id, task_gid: 'g-old', value: 'signed', stage_on: '2026-03-01', done_at: '2026-09-02T15:00:01.000Z' });
      await omApply(d, [t]);
      check(market + ': an earlier deal\'s dates are marked; the day given with our own move is this deal\'s, and no change is logged for a mark', [before, marks(), d.T.changes.slice(n).filter(c => c.source !== 'match').length], [[true, true], [false, true], 0]);
    }
    function snapshotKeeps(gid) { return 'priceAsk' in require('../helper/asana/apply.js').snapshotOf(at(1, 1), { gid, priceAsk: { field: 'current' } }, Date.parse(OM_NOW)); }
  }

  if (failures.length) {
    console.log(pass + ' passed, ' + failures.length + ' failed\n');
    failures.forEach(f => console.log('  FAIL ' + f));
    process.exit(1);
  }
  console.log(pass + ' passed');
})().catch(e => { console.log('  FAIL ' + (e.stack || e)); process.exit(1); });
