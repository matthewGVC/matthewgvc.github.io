/* ============================================================
   Tests for the history import (helper/history-import.js, stage 4, decision 31): the dry run, the
   apply and the undo SQL, against an in-memory fake of the helper's database client, a fake Asana and a
   made-up Drive snapshot (never the real ones). Made-up addresses and tasks only: the repo is public.

   Plain Node:  node scripts/test-history-import.js
   ============================================================ */
'use strict';

// never this computer's own helper settings
process.env.GVC_HELPER_HOME = require('fs').mkdtempSync(require('path').join(require('os').tmpdir(), 'gvc-history-'));
const fs = require('fs'), path = require('path'), os = require('os');
// a real request from this file is a failure
globalThis.fetch = async () => { throw new Error('a real fetch was made'); };
const HI = require('../helper/history-import.js');
const STAMP = require('../helper/backfill.js').stampOf(new Date('2026-12-10T15:00:00Z')).time;
const { applyRun: asanaApply } = require('../helper/asana/apply.js');
const { applyRun: deApply } = require('../helper/de/apply.js');
const MAP = require('../assets/js/asana-map.js');
const W = require('../assets/js/workspace-data.js');
const R = require('../helper/weekly-report.js');

let pass = 0;
const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}

/* ---------- an in-memory database with the helper client's shape ---------- */
const TABLES = ['properties', 'asana_writes', 'pitches', 'dev_projects', 'changes', 'sync_runs', 'asana_tasks', 'asana_people', 'de_listings', 'places', 'buildings', 'buy_side_answers', 'documents', 'piece_requests'];
function fakeDb(seed, o) {
  const T = {};
  TABLES.forEach(t => { T[t] = []; });
  Object.keys(seed || {}).forEach(k => { T[k] = JSON.parse(JSON.stringify(seed[k])); });
  let n = 0;
  const copy = x => JSON.parse(JSON.stringify(x));
  const matches = (row, m) => Object.keys(m || {}).every(k => String(row[k]) === String(m[k]));
  const db = {
    T, writes: [], failOn: null,
    ready: () => true,
    select: async (t, m) => T[t].filter(r => matches(r, m)).map(copy),
    insert: async (t, rows) => {
      if (o && o.readOnly) throw new Error('a read-only run wrote: insert ' + t);
      if (db.failOn === t) throw new Error('insert ' + t + ' failed');
      db.writes.push(['insert', t]);
      return [].concat(rows).map(r => { const x = Object.assign({ id: t + '-' + (++n), version: 1 }, copy(r)); T[t].push(x); return copy(x); });
    },
    upsert: async (t, rows, key) => {
      if (o && o.readOnly) throw new Error('a read-only run wrote: upsert ' + t);
      db.writes.push(['upsert', t]);
      return [].concat(rows).map(r => { const hit = T[t].find(x => x[key] === r[key]); if (hit) return copy(Object.assign(hit, copy(r))); const x = copy(r); T[t].push(x); return copy(x); });
    },
    update: async (t, m, patch, opts) => {
      if (o && o.readOnly) throw new Error('a read-only run wrote: update ' + t);
      db.writes.push(['update', t]);
      const hits = T[t].filter(r => matches(r, m) && (!opts || opts.version === undefined || r.version === opts.version));
      if (opts && opts.version !== undefined && !hits.length) { const e = new Error('conflict'); e.name = 'ConflictError'; throw e; }
      hits.forEach(r => { Object.assign(r, copy(patch)); if (r.version !== undefined) r.version++; });
      return hits.map(copy);
    }
  };
  return db;
}

/* ---------- made-up tasks, as asana_tasks holds them ---------- */
const NYC = 'pNYC', NJ = 'pNJ', FL = 'pFL';
const LISTINGS = { NYC, NJ, FL };
const LS = 'List Side';
function task(gid, name, project, status, extra, o) {
  o = o || {};
  const fields = Object.assign({ 'Deal Side': LS, 'Listing Status': status, 'Sale/Rent': 'Sale' }, extra || {});
  return Object.assign({ gid, project_gid: project, kind: 'listing', section: status, name, fields, history: [], due_on: null, completed_at: null, modified_at: '2026-10-01T00:00:00Z',
    property_id: null, pitch_id: null, ignored: true }, o.row || {});
}
const moved = (at, from, to) => ({ type: 'status', at, from, to });
const STATS = ['🛏️ 3 Bedrooms', '🚿 2 Full Baths'];

const TASKS = [
  task('t1', '12 Elm St, Brielle', NJ, 'Complete', { '💵 Current Price': 950000, '🗓️ Closing Date': '2025-06-15', 'ℹ️ Property Stats': STATS, 'ℹ️ Property Type': ['Single Family Home'] }),
  task('t2', '400 E59 - 3H (Rental)', NYC, 'Complete', { 'Sale/Rent': 'Rent', '💵 Current Price': 8000, '🗓️ Closing Date': '2025-03-01', 'ℹ️ Property Stats': ['🛏️ 2 Bedrooms', '🚿 1 Full Baths'], 'ℹ️ Property Type': ['Condo'] }),
  task('t3', '88 Maple Ave, Manasquan', NJ, 'Graveyard', { 'ℹ️ Property Type': ['Single Family Home'] }, { row: { history: [moved('2025-02-10T15:00:00Z', 'Active', 'Graveyard')] } }),
  task('t4', '5 Pine Rd, Brielle', NJ, 'Active'),
  task('t5', '6 Linked Rd, Brielle', NJ, 'Complete', { '🗓️ Closing Date': '2025-01-01' }, { row: { property_id: 'someone' } }),
  task('t6', '21 Oak Ln, Brielle', NJ, 'Complete', { '🗓️ Closing Date': '2024-09-09' }),
  task('t7', '30 Birch Rd, Wall', NJ, 'Complete', { '🗓️ Closing Date': '2024-01-05' }),
  task('t8', '40 Cedar Ct, Wall', NJ, 'Complete', { '🗓️ Closing Date': '2024-02-02', '💵 Current Price': 700000 }),
  task('t9', '50 Spruce St, Wall', NJ, 'Graveyard', {}, { row: { history: [moved('2025-05-05T15:00:00Z', 'Pitch', 'Graveyard')] } }),
  task('t10', '60 Ash Dr, Wall', NJ, 'Post-Closing', {}, { row: { history: [moved('2024-07-20T14:00:00Z', 'Active', 'Post-Closing')] } }),
  task('t11', '70 Fir Ln, Wall', NJ, 'Graveyard', {}, { row: { history: [moved('2024-11-11T15:00:00Z', 'Active', 'Graveyard')] } }),
  task('t12', '8 Buyer Way, Wall', NJ, 'Complete', { 'Deal Side': 'Buy Side', '🗓️ Closing Date': '2024-05-05' }),
  task('t13', 'BUCHMAN ESTATE', NJ, 'Complete', { '🗓️ Closing Date': '2024-05-05' }),
  task('t14', '9 Lost Ln, Wall', NJ, 'Complete', {}),               // no Closing Date and no history: a question
  task('t15', '10 Nowhere Pl, Palm Beach', 'pXX', 'Complete', { '🗓️ Closing Date': '2024-05-05' }),   // a project that is not a listing project
  task('t16', '77 Taken Rd, Wall', NJ, 'Complete', { '🗓️ Closing Date': '2023-03-03' }),
  task('t17', '90 Twin Ave, Wall', NJ, 'Complete', { '🗓️ Closing Date': '2022-01-01' }),
  task('t18', '90 Twin Ave, Wall', NJ, 'Complete', { '🗓️ Closing Date': '2023-01-01' })
];

const CREATED = { t3: '2026-03-02T09:00:00Z', t11: '2025-04-01T09:00:00Z', t9: '2025-01-01T00:00:00Z' };

const raw = o => Object.assign({ status: 'Sold', street: '12 ELM ST', unit: '', city: 'Brielle', state: 'NJ', zip: '08730', neighborhood: null, price: 935000, closePrice: 905000,
  beds: 3, baths: 2, halfBaths: 0, sqft: 1800, priceChangePercent: null, openHouses: [], listingUrl: 'https://example.com/l/E1', cover: null, propertyLabel: 'Single Family Home' }, o);
const DELISTINGS = [
  { de_listing_id: 'E1', feed: 'transactions', kind: 'sale', property_id: null, raw: raw({}) },
  { de_listing_id: 'E7a', feed: 'transactions', kind: 'sale', property_id: null, raw: raw({ street: '30 BIRCH RD', closePrice: 500000 }) },
  { de_listing_id: 'E7b', feed: 'transactions', kind: 'sale', property_id: null, raw: raw({ street: '30 BIRCH RD', closePrice: 510000 }) },
  { de_listing_id: 'E8', feed: 'featured', kind: 'sale', property_id: null, raw: raw({ status: 'Active', street: '40 CEDAR CT', closePrice: null }) },
  { de_listing_id: 'E77', feed: 'transactions', kind: 'sale', property_id: 'someone-else', raw: raw({ street: '77 TAKEN RD', closePrice: 300000 }) },
  { de_listing_id: 'E90', feed: 'transactions', kind: 'sale', property_id: null, raw: raw({ street: '90 TWIN AVE', closePrice: 310000 }) },
  { de_listing_id: 'E21', feed: 'transactions', kind: 'sale', property_id: 'oak-deal', raw: raw({ street: '21 OAK LN', closePrice: 400000 }) },
  { de_listing_id: 'E88', feed: 'transactions', kind: 'sale', property_id: null, raw: raw({ street: '88 MAPLE AVE', closePrice: 600000 }) }
];

/* what is already in the database: a place with a live deal (12 Elm St), a place with a past deal (21 Oak Ln) */
const PLACES = [
  { id: 'pl-elm', slug: '12-elm-st', key: 'NJ|12 elm|', address: '12 Elm St', town: 'Brielle', label: '12 Elm St', market: 'NJ', building_id: null, dev_project_id: null },
  { id: 'pl-oak', slug: '21-oak-ln', key: 'NJ|21 oak|', address: '21 Oak Ln', town: 'Brielle', label: '21 Oak Ln', market: 'NJ', building_id: null, dev_project_id: null }
];
const PROPS = [
  { id: 'elm-live', slug: '12-elm-st', label: '12 Elm St', kind: 'rental', market: 'NJ', stage: 'Live', side: 'list', place_id: 'pl-elm', asana_gid: 'live1', created_at: '2026-06-01T00:00:00Z',
    core: { address: '12 Elm St', city: 'Brielle' }, milestones: {}, asana: { gid: 'live1', name: '12 Elm St, Brielle', fields: { '📍 City/Hood': 'Brielle' } } },
  { id: 'oak-deal', slug: '21-oak-ln-1', label: '21 Oak Ln', kind: 'sale', market: 'NJ', stage: 'Sold', side: 'list', place_id: 'pl-oak', asana_gid: 'oak1', created_at: '2024-09-09T12:00:00Z', de_listing_id: 'E21',
    core: { address: '21 Oak Ln', city: 'Brielle' }, milestones: { closedOn: { on: '2024-09-09' } }, asana: { gid: 'oak1', name: '21 Oak Ln, Brielle', fields: { '📍 City/Hood': 'Brielle' } } }
];

/* a Drive snapshot: 400 E59 3H at its rule path; 60 Ash Dr only at the top of the resale folder (off the rule) */
const NJR = 'GVC - New Jersey/1. Residential Sales/1. Resale', NYR = 'GVC - New York/Building Information';
const dir = (name, ...kids) => ({ name, dirs: kids.map(k => (typeof k === 'string' ? { name: k, dirs: [] } : k)) });
const SNAP = { at: 'test', roots: { [NYR]: dir(NYR, dir('400 E59', dir('3H', 'Photos'))), [NJR]: dir(NJR, dir('Brielle', dir('12 Elm St')), dir('Wall Township', dir('60 Ash Dr', 'Photos'))) } };

function world(o) {
  o = o || {};
  const db = fakeDb({ asana_tasks: TASKS.concat(o.tasks || []), properties: PROPS.concat(o.props || []), places: PLACES, de_listings: DELISTINGS }, { readOnly: o.readOnly });
  const calls = [];
  const call = async (method, p) => {
    calls.push([method, p]);
    const gid = decodeURIComponent((/^\/tasks\/([^/?]+)/.exec(p) || [])[1] || '');
    if (!(gid in CREATED)) throw new Error('The Asana task is gone');
    return { created_at: CREATED[gid] };
  };
  return { db, calls, deps: { db, call, listings: LISTINGS, snapshot: () => SNAP, roster: [], initials: {} } };
}
const NOW = new Date('2026-12-10T15:00:00Z');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-hi-'));
const names = list => list.map(r => r.name).sort();

(async () => {
  /* ================= the dry run ================= */
  const w = world({ readOnly: true });
  const out = tmp();
  const said = [];
  const dry = await HI.dryRun({ deps: w.deps, out, now: NOW, say: m => said.push(m) });
  const plan = dry.plan;
  check('dry run: writes nothing to the database (every write throws in this fake)', w.db.writes, []);
  check('dry run: Asana is only asked for the created date of each Off market task still in the running (GET)', w.calls.map(c => c[0] + ' ' + c[1]).sort(),
    ['GET /tasks/t11?opt_fields=created_at', 'GET /tasks/t3?opt_fields=created_at']);
  check('dry run: the plan files are in the out folder, dated', [path.basename(dry.md), path.basename(dry.json)], ['history-import-plan-2026-12-10-' + STAMP + '.md', 'history-import-plan-2026-12-10-' + STAMP + '.json']);
  check('dry run: the lines to tick', names(plan.rows), ['12 Elm St, Brielle', '40 Cedar Ct, Wall', '400 E59 - 3H (Rental)', '60 Ash Dr, Wall', '88 Maple Ave, Manasquan']);
  check('dry run: the old Graveyard import is its own list to keep or drop', names(plan.oldRows), ['70 Fir Ln, Wall']);
  const qs = {}; plan.questions.forEach(q => { qs[q.gid] = q.why; });
  check('dry run: the questions, never applied', Object.keys(qs).sort(), ['t13', 't14', 't15', 't16', 't17', 't18', 't6', 't7']);
  check('dry run: a duplicate says so', /^Duplicate: its place already has a sale deal closing 2024-09-09/.test(qs.t6), true);
  check('dry run: an Elliman sale another deal holds is a question', /^Its Elliman sale \(E77\) already belongs to another deal/.test(qs.t16), true);
  check('dry run: one Elliman sale wanted by two past tasks is a question on each', [qs.t17, qs.t18].map(x => /^Two past deals at this address could be this Elliman sale \(E90\)/.test(x)), [true, true]);
  check('dry run: two Elliman candidates are a question', /More than one Elliman sale matches/.test(qs.t7), true);
  check('dry run: a name the rule can\'t read is a question', /^The name can't be read/.test(qs.t13), true);
  check('dry run: no date at all is a question, never today\'s', /^No Closing Date/.test(qs.t14), true);
  check('dry run: a project that is not a listing project is a question', /^No market/.test(qs.t15), true);
  check('dry run: the lost pitch is left out and listed', plan.left.map(l => [l.gid, /^Lost pitch/.test(l.why)]), [['t9', true]]);
  const row = g => plan.rows.concat(plan.oldRows).find(r => r.gid === g);
  check('dry run: an open task, a linked task and a buy side task are not there at all', ['t4', 't5', 't12'].map(g => !!row(g) || !!qs[g]), [false, false, false]);
  check('dry run: a closed sale with an Elliman match: closing, rooms, type, price, the place it joins', [row('t1').closing, row('t1').closingFrom, row('t1').beds, row('t1').baths, row('t1').type,
    row('t1').elliman, row('t1').place.id, row('t1').place.made], ['2025-06-15', 'Closing Date', 3, 2, 'Single Family Home', { id: 'E1', status: 'Sold', closePrice: 905000 }, 'pl-elm', false]);
  check('dry run: a rental in NYC is a rental, with its folder at the rule path and no Elliman match', [row('t2').kind, row('t2').stage, row('t2').market, row('t2').elliman, row('t2').folder, row('t2').place.made],
    ['rental', 'Rented', 'NYC', null, { path: NYR + '/400 E59/3H', how: 'rule' }, true]);
  check('dry run: an Elliman row on the featured feed gives no price', row('t8').elliman, null);
  check('dry run: an off market task: closing is its off-market day, created date read from Asana, market from the project', [row('t3').stage, row('t3').closing, row('t3').closingFrom, row('t3').market, row('t3').createdAt],
    ['Off market', '2025-02-10', 'off-market day', 'NJ', '2025-02-10T12:00:00.000Z']);
  check('dry run: an Off market task takes no Elliman row, even a Sold one at its address', [row('t3').elliman, qs.t3 || null], [null, null]);
  check('dry run: a Sold task with no Closing Date takes the day its history moved it to its closed status', [row('t10').closing, row('t10').closingFrom, row('t10').createdAt], ['2024-07-20', 'closed-status day', '2024-07-20T12:00:00.000Z']);
  check('dry run: a folder off the rule is found by address and says so', row('t10').folder, { path: NJR + '/Wall Township/60 Ash Dr', how: 'address' });
  check('dry run: the Asana name each would get (a name already the rule is no rename)', plan.rows.map(r => [r.gid, r.asanaName && r.asanaName.to]).sort(),
    [['t1', '12 Elm St'], ['t10', '60 Ash Dr'], ['t2', null], ['t3', '88 Maple Ave'], ['t8', '40 Cedar Ct']]);
  const md = fs.readFileSync(dry.md, 'utf8');
  check('dry run: the .md has a tick box per line, all unticked (only Matt ticks)', [(md.match(/^- \[ \] /gm) || []).length, (md.match(/^- \[x\] /gim) || []).length], [plan.rows.length + plan.oldRows.length, 0]);
  check('dry run: the .md says Elliman, never DE', [/\bDE\b/.test(md), /Elliman price \$905,000/.test(md), /found by address, off the rule/.test(md)], [false, true, true]);
  check('dry run: the .md names the two things that follow (rename and folder-follow)', [/may rename a past task/.test(md), /folder-following/.test(md)], [true, true]);
  check('dry run: the .md lists the questions and the left out', [/## Questions: never applied \(8\)/.test(md), /Lost pitch/.test(md)], [true, true]);

  /* ================= apply: refusals ================= */
  const aw = world();
  let err = '';
  await HI.applyPlan({ db: aw.db, plan: null, out: tmp(), now: NOW, helperUp: async () => false, say() {}, listings: LISTINGS }).catch(e => { err = e.message; });
  check('apply: refuses without a plan file', /Say which plan/.test(err), true);
  err = '';
  await HI.applyPlan({ db: aw.db, plan: HI.readPlanFile(dry.json), out: tmp(), now: NOW, helperUp: async () => false, say() {}, listings: LISTINGS }).catch(e => { err = e.message; });
  check('apply: refuses a plan with nothing ticked', /Nothing is ticked/.test(err), true);
  check('apply: and wrote nothing', aw.db.writes, []);
  // tick two lines in the .md as Matt would
  const tick = (file, gids) => {
    let text = fs.readFileSync(file, 'utf8');
    gids.forEach(g => { text = text.replace(new RegExp('^- \\[ \\] (.*`' + g + '`)$', 'm'), '- [x] $1'); });
    fs.writeFileSync(file, text);
  };
  tick(dry.md, ['t1', 't2', 't3', 't10', 't11']);
  const ticked = HI.readPlanFile(dry.md);
  check('plan read back: the ticks as the .md shows them, the rest kept', [ticked.rows.filter(r => r.tick).map(r => r.gid).sort(), ticked.oldRows.map(r => r.tick), ticked.questions.length], [['t1', 't10', 't2', 't3'], [true], 8]);
  const msgs = [];
  err = '';
  await HI.applyPlan({ db: aw.db, plan: ticked, out: tmp(), now: NOW, helperUp: async () => true, say: m => msgs.push(m), listings: LISTINGS }).catch(e => { err = e.message; });
  check('apply: says to back up first, and refuses while the helper is running (the message says both)', [msgs.some(m => /node helper\/backup\.js/.test(m)), /helper is running/.test(err), /backup\.js/.test(err), aw.db.writes], [true, true, true, []]);
  check('apply: the question rows can\'t be ticked in: a tick on a question line has no line to tick', [/^- \[/m.test(md.split('## Questions')[1] || ''), ticked.questions.every(q => !('tick' in q))], [false, true]);

  /* ================= apply ================= */
  const logDir = tmp();
  const done = await HI.applyPlan({ db: aw.db, plan: ticked, out: logDir, now: NOW, helperUp: async () => false, say() {}, listings: LISTINGS, roster: [], initials: {} });
  check('apply: five deals made, none skipped or failed', [done.applied.length, done.skipped, done.failed], [5, [], []]);
  const T = aw.db.T, deal = g => T.properties.find(p => p.asana_gid === g);
  const d1 = deal('t1');
  check('apply: stage as Asana has it, source Asana, side list, linked, on its existing place, history', [d1.stage, d1.stage_source, d1.side, d1.asana_gid, d1.place_id, d1.core.history, d1.kind, d1.market],
    ['Sold', 'Asana', 'list', 't1', 'pl-elm', true, 'sale', 'NJ']);
  check('apply: created_at is the closing date, never today', [d1.created_at, deal('t2').created_at, deal('t3').created_at], ['2025-06-15T12:00:00.000Z', '2025-03-01T12:00:00.000Z', '2025-02-10T12:00:00.000Z']);
  check('apply: label, slug (the address\'s, a clash gets the task suffix) and units', [d1.label, d1.slug, d1.units, deal('t2').slug, deal('t2').units], ['12 Elm St, Brielle', '12-elm-st-t1', [], '400-e59-residence-3h', ['3H']]);
  check('apply: core has the address, the city, the Asana facts with their record and the Asana price', [d1.core.address, d1.core.city, d1.core.beds, d1.core.baths, d1.core.propertyType, d1.core.facts.propertyType, d1.core.facts.beds.bySource],
    ['12 Elm St', 'Brielle', 3, 2, 'Single Family Home', { value: 'Single Family Home', source: 'Asana', bySource: { Asana: 'Single Family Home' } }, { Asana: 3, DE: 3 }]);
  check('apply: the Elliman price and everything the Elliman read would write', [d1.core.closePrice, d1.de_listing_id, d1.de_status, d1.de_stage, d1.core.listingUrl, d1.core.price, d1.core.facts.price.source, d1.de.closePrice, d1.core.zip],
    [905000, 'E1', 'Sold', 'Sold', 'https://example.com/l/E1', 935000, 'DE', 905000, '08730']);
  check('apply: the Elliman row now points at the deal', T.de_listings.find(d => d.de_listing_id === 'E1').property_id, d1.id);
  check('apply: no Elliman match, no price, no Elliman id', [deal('t2').core.closePrice, deal('t2').de_listing_id || null, deal('t3').core.closePrice], [undefined, null, undefined]);
  check('apply: a deal with no Closing Date gets its close day as core.closeDate (off market too); one with a date does not', [deal('t10').core.closeDate, deal('t3').core.closeDate, d1.core.closeDate],
    ['2024-07-20', '2025-02-10', undefined]);
  check('apply: milestones as the Asana sync reads them', [d1.milestones.closedOn, deal('t3').milestones.offMarketOn], [{ on: '2025-06-15', planned: false }, { on: '2025-02-10', planned: false }]);
  check('apply: the Asana snapshot is the sync\'s own', [d1.asana.gid, d1.asana.status, d1.asana.market, d1.asana.projectGid, d1.asana.stageFromStatus], ['t1', 'Complete', 'NJ', NJ, 'Sold']);
  check('apply: a folder at its rule path or found by address is linked (so stage 3 sees an off-rule folder); the rest are not', [deal('t2').drive_folder, deal('t2').folder_state, deal('t10').drive_folder, deal('t10').folder_state, d1.drive_folder || null, d1.folder_state],
    [NYR + '/400 E59/3H', 'linked', NJR + '/Wall Township/60 Ash Dr', 'linked', NJR + '/Brielle/12 Elm St', 'linked']);
  check('apply: no development house, no inherited facts or folder', [d1.dev_project_id, deal('t10').core.agentIds || null], [null, null]);
  check('apply: each task now points at its deal and `ignored` is left as it was', ['t1', 't2', 't3', 't10', 't11'].map(g => [T.asana_tasks.find(t => t.gid === g).property_id === deal(g).id, T.asana_tasks.find(t => t.gid === g).ignored]),
    [[true, true], [true, true], [true, true], [true, true], [true, true]]);
  check('apply: unticked and question tasks are untouched', ['t4', 't6', 't7', 't8', 't13'].map(g => T.asana_tasks.find(t => t.gid === g).property_id), [null, null, null, null, null]);
  check('apply: one change row per deal: field history, source Helper, the note; not a stage row, not field-less', T.changes.map(c => [c.property_id === deal('t1').id || !!c.property_id, c.field, c.source, c.note, c.new_value]).slice(0, 1),
    [[true, 'history', 'Helper', "From Asana's past listings", true]]);
  check('apply: and only history rows were written to changes', [T.changes.length, T.changes.every(c => c.field === 'history' && c.source === 'Helper')], [5, true]);
  check('apply: places: the NYC unit made a place and a building; the others joined or made places', [T.places.length, T.buildings.length, deal('t2').place_id !== null, (T.places.find(p => p.id === deal('t2').place_id) || {}).building_id === T.buildings[0].id], [6, 1, true, true]);
  check('apply: nothing else was written (no sync run, no Drive, no Asana)', [T.sync_runs.length, T.pitches.length, T.dev_projects.length], [0, 0, 0]);

  /* the job reads as an archived past deal */
  const jobsOf = () => W.buildJobs({ properties: T.properties.map(p => Object.assign({ version: 1 }, p)), pitches: [], devProjects: [], changes: T.changes, documents: [] }, '2026-12-10', { archived: true });
  const j1 = jobsOf().find(j => j.id === d1.id), j10 = jobsOf().find(j => j.id === deal('t10').id);
  check('Show archived: the sale has its date, year, rooms, type, Elliman price, no flag', [j1.closed, j1.archivedWhy, j1.closedOn, j1.rooms, j1.propertyType, j1.closePrice, j1.price, j1.flags],
    [true, 'Sold 2025', '2025-06-15', '3 bd · 2 ba', 'Single Family Home', 905000, '$905,000', []]);
  check('Show archived: a Sold deal with no Closing Date shows a date and a year', [j10.closedOn, j10.archivedWhy, j10.price], ['2024-07-20', 'Sold 2024', '']);
  check('the live deal beside a past one is still the place\'s newest', T.properties.filter(p => p.place_id === 'pl-elm').sort((a, b) => b.created_at.localeCompare(a.created_at)).map(p => p.id)[0], 'elm-live');

  /* ================= nothing for a de/apply run straight after the import to change ================= */
  {
    const dbd = fakeDb({ properties: T.properties.filter(p => p.id === d1.id).map(p => Object.assign({ version: 1 }, p)), de_listings: T.de_listings.filter(d => d.de_listing_id === 'E1') });
    const before = JSON.stringify(dbd.T.properties);
    const r = Object.assign({ id: 'E1', feed: 'transactions', kind: 'sale', stage: 'Sold', status: 'Sold' }, raw({}));
    await deApply({ client: dbd, report: { ok: true, totals: {}, rowsRead: {}, live: [] }, rows: [r], now: NOW, courtesy: async () => ({ gvcListed: true, line: '' }), roster: [], initials: {} });
    check('de/apply straight after the import: no change row, no patch for the deal', [dbd.writes.filter(x => x[1] === 'properties'), dbd.T.changes.length, JSON.stringify(dbd.T.properties) === before], [[], 0, true]);
  }

  /* ================= the first Asana sync after the import: no price, fact or agent rows ================= */
  {
    const db = fakeDb({ properties: T.properties.filter(p => ['t1', 't2', 't10'].indexOf(p.asana_gid) !== -1).map(p => Object.assign({ version: 1 }, p)),
      asana_tasks: T.asana_tasks.map(t => Object.assign({}, t)), places: T.places, buildings: T.buildings });
    const live = TASKS.filter(t => ['t1', 't2', 't10'].indexOf(t.gid) !== -1).map(t => ({ gid: t.gid, name: t.name, section: t.section, fields: t.fields, history: t.history,
      projectGid: t.project_gid, market: t.project_gid === NYC ? 'NYC' : 'NJ', completed: false, completedAt: null, dueOn: null, modifiedAt: t.modified_at, assignee: null }));
    const res = await asanaApply({ client: db, run: { ok: true, kind: 'asana', full: false, listings: live, devs: [], loose: [], rowsRead: {}, totals: {} }, now: NOW, roster: [], initials: {} });
    const rows = db.T.changes.filter(c => c.source === 'Asana');
    check('the first Asana sync after the import writes no price, fact, agent, stage or label row', [res.ok, rows.map(c => c.field)], [true, []]);
    check('and links nothing again: still the one deal per task', [db.T.properties.length, db.T.properties.filter(p => p.core.history).length], [3, 3]);
    // the weekly report shows none of it, after the import and after that sync
    const rep = R.build({ properties: db.T.properties.map(p => Object.assign({}, p, { match: { list: [] } })), changes: T.changes.concat(db.T.changes).map(c => Object.assign({ at: '2026-12-09T15:00:00Z' }, c, { at: '2026-12-09T15:00:00Z' })) }, { today: '2026-12-10' });
    check('the weekly report shows none of the past deals', [rep.counts.closed, rep.counts.live, /Elm St|E59|Ash Dr/.test(rep.html), /past listings/.test(rep.html)], [0, 0, false, false]);
  }

  /* ================= apply: a row that changed since the plan is skipped, a failure doesn't stop the rest ================= */
  {
    const w2 = world();
    w2.db.T.asana_tasks.find(t => t.gid === 't2').property_id = 'taken-meanwhile';
    w2.db.T.de_listings.find(d => d.de_listing_id === 'E1').property_id = 'taken-too';
    const res = await HI.applyPlan({ db: w2.db, plan: ticked, out: tmp(), now: NOW, helperUp: async () => false, say() {}, listings: LISTINGS, roster: [], initials: {} });
    check('apply: a task linked since, or an Elliman sale taken since, is skipped with a reason; the others go on', [res.applied.length, res.skipped.map(s => [s.gid, s.why])],
      [3, [['t1', 'Its Elliman sale changed since the plan: make a fresh plan'], ['t2', 'Already linked to a deal']]]);
    const w3 = world();
    w3.db.failOn = 'changes';
    const bad = await HI.applyPlan({ db: w3.db, plan: ticked, out: tmp(), now: NOW, helperUp: async () => false, say() {}, listings: LISTINGS, roster: [], initials: {} });
    check('apply: a failed row is logged and the run goes on', [bad.applied.length, bad.failed.length, bad.failed[0].why], [0, 5, 'insert changes failed']);
  }

  /* ================= ellimanFor: who may take a row ================= */
  {
    const A88 = { street: '88 Maple Ave', unit: '' };
    const inp = (de, props) => ({ de, props: props || [] });
    const mk = (id, status, kind) => ({ de_listing_id: id, feed: 'transactions', kind, property_id: null, raw: raw({ street: '88 MAPLE AVE', status }) });
    check('Elliman: an Off market task gets none, a Sold row at its address untouched', HI.ellimanFor(A88, 'sale', inp([mk('X1', 'Sold', 'sale')]), 'Off market'), { none: true });
    check('Elliman: a Sold task takes a Sold row', (HI.ellimanFor(A88, 'sale', inp([mk('X1', 'Sold', 'sale')]), 'Sold').row || {}).de_listing_id, 'X1');
    check('Elliman: a Rented task takes a Rented row', (HI.ellimanFor(A88, 'rental', inp([mk('X2', 'Rented', 'rental')]), 'Rented').row || {}).de_listing_id, 'X2');
    check('Elliman: a Sold task will not take a Rented row, nor a Rented task a Sold one', [
      HI.ellimanFor(A88, 'sale', inp([mk('X2', 'Rented', 'sale')]), 'Sold'), HI.ellimanFor(A88, 'rental', inp([mk('X1', 'Sold', 'rental')]), 'Rented')], [{ none: true }, { none: true }]);
    const other = { id: 'later', place_id: 'pl-88', kind: 'sale', side: 'list' };
    check('Elliman: a place that already has another deal of this kind makes the row a question', /^Its place already has another sale deal/.test(HI.ellimanFor(A88, 'sale', inp([mk('X1', 'Sold', 'sale')], [other]), 'Sold', 'pl-88').question), true);
    check('Elliman: a different kind, a buy side deal or another place does not', [
      (HI.ellimanFor(A88, 'sale', inp([mk('X1', 'Sold', 'sale')], [Object.assign({}, other, { kind: 'rental' })]), 'Sold', 'pl-88').row || {}).de_listing_id,
      (HI.ellimanFor(A88, 'sale', inp([mk('X1', 'Sold', 'sale')], [Object.assign({}, other, { side: 'buy' })]), 'Sold', 'pl-88').row || {}).de_listing_id,
      (HI.ellimanFor(A88, 'sale', inp([mk('X1', 'Sold', 'sale')], [other]), 'Sold', 'pl-other').row || {}).de_listing_id], ['X1', 'X1', 'X1']);
    // the dry run: an old sale at a place that already has a later resale deal asks instead of taking the later price
    const dw = world({ readOnly: true });
    dw.db.T.properties.push({ id: 'oak-later', slug: '21-oak-ln-2', label: '21 Oak Ln', kind: 'sale', market: 'NJ', stage: 'Live', side: 'list', place_id: 'pl-oak', asana_gid: 'oak2', created_at: '2026-06-01T00:00:00Z',
      core: { address: '21 Oak Ln', city: 'Brielle' }, milestones: {}, asana: { gid: 'oak2', name: '21 Oak Ln, Brielle', fields: {} } });
    const E = HI.buildPlan({ tasks: [task('t30', '21 Oak Ln, Brielle', NJ, 'Complete', { '🗓️ Closing Date': '2020-02-02' })], props: dw.db.T.properties, places: PLACES, buildings: [], created: {}, marketOf: new Map([[NJ, 'NJ']]),
      de: [{ de_listing_id: 'E30', feed: 'transactions', kind: 'sale', property_id: null, raw: raw({ street: '21 OAK LN' }) }], snapshot: null, roster: [], initials: {}, now: NOW });
    check('dry run: an old sale at a place with a later resale deal is a question, not a row', [E.rows.length, E.questions.map(x => /^Its place already has another sale deal/.test(x.why))], [0, [true]]);
  }

  /* ================= apply: what the dry run checked, checked again ================= */
  {
    const quiet = { out: null, now: NOW, helperUp: async () => false, say() {}, listings: LISTINGS, roster: [], initials: {} };
    const line = (gid, extra) => Object.assign({ gid, tick: true, elliman: null, folder: null }, extra || {});
    // a deal of that kind and close day already on the place
    const wd = world({ tasks: [task('t31', '95 Dup Rd, Wall', NJ, 'Complete', { '🗓️ Closing Date': '2021-05-05' }), task('t32', '95 Dup Rd, Wall', NJ, 'Complete', { '🗓️ Closing Date': '2021-05-05' })] });
    const r1 = await HI.applyPlan(Object.assign({}, quiet, { db: wd.db, out: tmp(), plan: { rows: [line('t6'), line('t31'), line('t32')], oldRows: [] } }));
    check('apply: a deal already on the place that closed the same day skips the line', [r1.applied.map(x => x.gid), r1.skipped.filter(x => x.gid === 't6').map(x => [x.gid, /^Duplicate: its place already has a sale deal closing 2024-09-09/.test(x.why)])], [['t31'], [['t6', true]]]);
    check('apply: and so does a deal made earlier in this same run', /^Duplicate: its place already has a sale deal closing 2021-05-05/.test((r1.skipped.find(x => x.gid === 't32') || {}).why), true);
    check('apply: a skipped duplicate made no deal and linked nothing', [wd.db.T.properties.filter(p => p.core && p.core.history).length, wd.db.T.asana_tasks.find(t => t.gid === 't6').property_id, wd.db.T.asana_tasks.find(t => t.gid === 't32').property_id], [1, null, null]);
    // a folder some property already has
    const FOLD = NJR + '/Wall Township/60 Ash Dr';
    const wf = world({ props: [{ id: 'holder', slug: 'held', label: 'Held Deal', kind: 'sale', market: 'NJ', stage: 'Live', side: 'list', place_id: 'pl-x', asana_gid: 'h1', drive_folder: FOLD, created_at: '2026-01-01T00:00:00Z', core: {}, milestones: {}, asana: {} }] });
    const said2 = [];
    const r2 = await HI.applyPlan(Object.assign({}, quiet, { db: wf.db, out: tmp(), say: m => said2.push(m), plan: { rows: [line('t10', { folder: { path: FOLD, how: 'address' } }), line('t2', { folder: { path: NYR + '/400 E59/3H', how: 'rule' } })], oldRows: [] } }));
    const d10 = wf.db.T.properties.find(p => p.asana_gid === 't10'), d2 = wf.db.T.properties.find(p => p.asana_gid === 't2');
    check('apply: a folder another deal already holds is not linked again, but the deal is still made', [r2.applied.length, d10.drive_folder || null, d10.folder_state, d2.drive_folder, d2.folder_state], [2, null, 'unlinked', NYR + '/400 E59/3H', 'linked']);
    const l2 = fs.readFileSync(r2.logFile, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)).filter(l => l.op === 'folder');
    check('apply: and the log and the screen say why', [l2.length, l2[0].gid, /already linked to Held Deal/.test(l2[0].why), said2.some(m => /already linked to Held Deal/.test(m))], [1, 't10', true, true]);
    // an Off market line carrying an Elliman row the plan should never have given it
    const wo = world();
    const r3 = await HI.applyPlan(Object.assign({}, quiet, { db: wo.db, out: tmp(), plan: { rows: [line('t3', { elliman: { id: 'E88', status: 'Sold', closePrice: 600000 } })], oldRows: [] } }));
    check('apply: an Off market line with an Elliman sale is skipped as changed', [r3.applied.length, r3.skipped.map(x => x.why)], [0, ['Its Elliman sale changed since the plan: make a fresh plan']]);
  }

  /* ================= the log and the undo SQL ================= */
  const lines = fs.readFileSync(done.logFile, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l));
  check('the log: dated, a line for every place, building, deal, link and change', [path.basename(done.logFile), lines.filter(l => l.op === 'deal').length, lines.filter(l => l.op === 'place-insert').length,
    lines.filter(l => l.op === 'building-insert').length, lines.filter(l => l.op === 'link-task').length, lines.filter(l => l.op === 'link-elliman').length, lines.filter(l => l.op === 'change').length],
    ['history-import-log-2026-12-10-' + STAMP + '.jsonl', 5, 4, 1, 5, 1, 5]);
  const dealIds = T.properties.filter(p => p.core && p.core.history).map(p => p.id);
  const madePlaces = T.places.filter(p => PLACES.every(x => x.id !== p.id)).map(p => p.id);
  const sql = HI.undoSql(lines, { log: 'x.jsonl', date: '2026-12-10' });
  const inList = (re) => { const m = re.exec(sql); return m ? m[1].split(',').map(s => s.trim().replace(/'/g, '')).sort() : null; };
  check('undo SQL: one transaction', [/^begin;$/m.test(sql), /^commit;$/m.test(sql), (sql.match(/^begin;$/gm) || []).length], [true, true, 1]);
  check('undo SQL: names exactly the made deals, in every statement that needs them', [
    inList(/update public\.asana_tasks set property_id = null where property_id in \(([^)]*)\)/), inList(/update public\.de_listings set property_id = null where property_id in \(([^)]*)\)/),
    inList(/delete from public\.changes where property_id in \(([^)]*)\)/), inList(/delete from public\.properties where id in \(([^)]*)\)/)],
    [dealIds.slice().sort(), [d1.id], dealIds.slice().sort(), dealIds.slice().sort()]);
  check('undo SQL: deletes the places the import made, only while no deal uses them, and its building likewise', [
    inList(/delete from public\.places where id in \(([^)]*)\) and not exists \(select 1 from public\.properties/), inList(/delete from public\.buildings where id in \(([^)]*)\) and not exists \(select 1 from public\.places/)],
    [madePlaces.slice().sort(), [T.buildings[0].id]]);
  check('undo SQL: the order is tasks and deals unlinked, changes, deals, places, buildings', ['asana_tasks', 'de_listings', 'changes', 'properties', 'places', 'buildings'].map(t => sql.indexOf(t === 'asana_tasks' || t === 'de_listings' ? 'update public.' + t : 'delete from public.' + t)),
    [sql.indexOf('update public.asana_tasks'), sql.indexOf('update public.de_listings'), sql.indexOf('delete from public.changes'), sql.indexOf('delete from public.properties'), sql.indexOf('delete from public.places'), sql.indexOf('delete from public.buildings')]);
  check('undo SQL: the made places come after the deals, the buildings last', [sql.indexOf('delete from public.properties') < sql.indexOf('delete from public.places where'), sql.indexOf('delete from public.places where') < sql.indexOf('delete from public.buildings')], [true, true]);
  check('undo SQL: no word the helper\'s own write checks look for, and no unlisted table', [/\b(POST|PUT|PATCH|DELETE)\b/.test(sql), (sql.match(/public\.(\w+)/g) || []).filter((v, i, a) => a.indexOf(v) === i).sort()],
    [false, ['public.asana_tasks', 'public.buildings', 'public.changes', 'public.de_listings', 'public.places', 'public.properties']]);

  // a place the import only found, and filled a blank town or development on, gets its old values back
  const fakeLog = [
    { state: 'done', op: 'deal', id: 'd-1' }, { state: 'done', op: 'deal', id: 'd-2' },
    { state: 'done', op: 'place-update', id: 'pl-9', old: { town: null }, new: { town: "Spring Lake's" } },
    { state: 'done', op: 'place-update', id: 'pl-9', old: { town: "Spring Lake's", dev_project_id: null }, new: { town: 'X', dev_project_id: 'dev-1' } },
    { state: 'done', op: 'place-insert', id: 'pl-new' }, { state: 'done', op: 'place-update', id: 'pl-new', old: { town: null }, new: { town: 'Y' } },
    { state: 'failed', op: 'deal', id: 'never' }];
  const sql2 = HI.undoSql(fakeLog, {});
  check('undo SQL: puts back the fields it set on a found place (the earliest old value), not on one it made, and ignores failed lines', [
    sql2.match(/^update public\.places set .*$/gm), /never/.test(sql2), /pl-new.*town = 'Y'/.test(sql2), /where id in \('d-1', 'd-2'\)/.test(sql2)],
    [["update public.places set town = null, dev_project_id = null where id = 'pl-9';"], false, false, true]);
  let bad = '';
  try { HI.undoSql([{ state: 'done', op: 'deal', id: "x'; drop table properties; --" }], {}); } catch (e) { bad = e.message; }
  check('undo SQL: an id that is not an id is refused', /looks wrong/.test(bad), true);
  try { HI.undoSql([{ state: 'done', op: 'place-insert', id: 'p' }], {}); bad = ''; } catch (e) { bad = e.message; }
  check('undo SQL: a log that made no deals has nothing to undo', /nothing to undo/.test(bad), true);
  /* withElliman: a drifted core value on a read-only fact adopts as form, then Elliman's value shows; no Matt entry; a second run changes nothing */
  {
    const asanaRec = v => ({ value: v, source: 'Asana', bySource: { Asana: v } });
    const core0 = { address: '12 Elm St', price: 900000, beds: 5, baths: 2, facts: { price: asanaRec(880000), beds: asanaRec(3), baths: asanaRec(2) } };
    const d = { de_listing_id: 'E1', feed: 'transactions', kind: 'sale', raw: raw({ price: 935000, beds: 3, baths: 2 }) };
    const c1 = JSON.parse(JSON.stringify(core0));
    HI.withElliman(c1, d);
    check('withElliman: a drifted price and beds end with Elliman\'s values shown, the drift kept as form, no Matt entry',
      [c1.price, c1.beds, c1.facts.price.source, c1.facts.price.bySource.form, c1.facts.beds.bySource.form, JSON.stringify(c1.facts).includes('"Matt"')], [935000, 3, 'DE', 900000, 5, false]);
    const c2 = JSON.parse(JSON.stringify(c1));
    HI.withElliman(c2, d);
    check('withElliman: run twice, nothing changes', c2, c1);
    const zero = JSON.parse(JSON.stringify({ address: '12 Elm St', facts: {} }));
    HI.withElliman(zero, { de_listing_id: 'E1', feed: 'transactions', kind: 'sale', raw: raw({ baths: 0, halfBaths: 0 }) });
    check('withElliman: Elliman baths 0 and half baths 0 store neither', [zero.facts.baths, zero.facts.halfBaths], [undefined, undefined]);
  }

  const dir2 = tmp();
  const wrote = HI.undoSqlCommand({ logFile: done.logFile, out: dir2, now: NOW, say() {} });
  check('undo: the SQL file is dated beside the log, and only that file is written', [path.basename(wrote.file), fs.readdirSync(dir2)], ['history-import-undo-2026-12-10-' + STAMP + '.sql', ['history-import-undo-2026-12-10-' + STAMP + '.sql']]);

  failures.forEach(f => console.log('FAIL ' + f));
  console.log(pass + ' passed, ' + failures.length + ' failed');
  process.exit(failures.length ? 1 : 0);
})().catch(e => { console.log('FAIL (threw) ' + (e && e.stack || e)); process.exit(1); });
