/* node scripts/test-asana-cleanup.js: Asana's clean-up cannot lose or double a listing (D167, helper/asana/apply.js).
   Every listing, task and id is made up; Asana is the real client on a stand-in network, the database is held in memory. */
'use strict';
const { applyRun } = require('../helper/asana/apply.js');
const { createAsana } = require('../helper/asana/client.js');

let pass = 0, fail = 0;
const check = (name, got, want) => { if (JSON.stringify(got) === JSON.stringify(want)) pass++; else { fail++; console.log('FAIL ' + name + '\n      expected ' + JSON.stringify(want) + '\n      got      ' + JSON.stringify(got)); } };
const copy = x => JSON.parse(JSON.stringify(x));
const NYC = '1209188026968555', NJ = '1209188026968552', PIPE = '1209197618877705', DEVP = '1210736852899934';
const NOW = '2026-12-22T08:00:00.000Z', GONE = 'Gone from Asana';

function fakeDb(seed) {
  const T = { properties: [], pitches: [], dev_projects: [], changes: [], sync_runs: [], asana_tasks: [], places: [], buildings: [] };
  Object.keys(seed).forEach(k => { T[k] = seed[k].map(r => Object.assign(k === 'asana_tasks' ? {} : { version: 1 }, copy(r))); });
  let n = 0;
  const hit = (r, m) => Object.keys(m || {}).every(k => String(r[k]) === String(m[k]));
  return { T, ready: () => true,
    select: async (t, m) => T[t].filter(r => hit(r, m)).map(copy),
    insert: async (t, rows) => [].concat(rows).map(r => { const x = Object.assign({ id: t + '-' + (++n), version: 1 }, copy(r)); T[t].push(x); return copy(x); }),
    upsert: async (t, rows, key) => rows.map(r => { const h = T[t].find(x => x[key] === r[key]); if (h) Object.assign(h, copy(r)); else T[t].push(copy(r)); return copy(r); }),
    update: async (t, m, patch) => T[t].filter(r => hit(r, m)).map(r => { Object.assign(r, copy(patch)); if (r.version) r.version++; return copy(r); }) };
}
/* a task as the reader hands it over; a cached line; a listing linked to a task */
const task = (gid, name, o) => { o = o || {}; return Object.assign({ gid, name, projectGid: NJ, market: 'NJ', section: 'Active', permalink: null, assignee: null, completed: false,
  modifiedAt: '2026-12-20T10:00:00.000Z', history: [], subtasks: [] }, o,
  { fields: Object.assign({ 'Deal Side': 'List Side', 'Listing Status': 'Active', 'Sale/Rent': 'For Sale' }, o.fields || {}) }); };
const line = (gid, name, o) => Object.assign({ gid, project_gid: NJ, kind: 'listing', section: 'Active', name, fields: { 'Deal Side': 'List Side', 'Listing Status': 'Active', 'Sale/Rent': 'For Sale' },
  history: [], modified_at: '2026-12-01T10:00:00Z', property_id: null, pitch_id: null, dev_project_id: null, ignored: false }, o || {});
const listing = (id, gid, address, unit, o) => Object.assign({ id, slug: id, label: address + (unit ? ' - ' + unit : ''), market: 'NJ', side: 'list', kind: 'sale', stage: 'Live', stage_source: 'Asana', asana_gid: gid,
  core: { address, unit: unit || '' }, milestones: {}, place_id: 'pl-' + id, asana: gid ? { gid, name: address + (unit ? ' - ' + unit : ''), projectGid: NJ, checklist: [] } : null }, o || {});
/* one run. table: what Asana says about a task asked for by itself (a status, or the projects it is in; not named = deleted) */
async function go(db, tasks, table, o) {
  o = o || {};
  const asked = [];
  const asana = createAsana({ asanaToken: 't' }, { sleep: async () => {}, fetch: async url => {
    const gid = new URL(url).pathname.split('/').pop(), a = (table || {})[gid]; asked.push(gid);
    const status = a === undefined ? 404 : typeof a === 'number' ? a : 200;
    return { ok: status === 200, status, headers: { get: () => null }, json: async () => ({ data: { gid, memberships: status === 200 ? a.map(p => ({ project: { gid: p } })) : [] } }) };
  } });
  const run = Object.assign({ ok: true, full: true, kind: 'asana', listings: tasks, devs: [], loose: [], readProjects: [NYC, NJ] }, o.run || {});
  const out = await applyRun(Object.assign({ client: db, run, now: new Date(o.now || NOW), roster: [{ id: 'agent-a', name: 'Agent A' }, { id: 'agent-b', name: 'Agent B' }], initials: { AA: 'agent-a', AB: 'agent-b' }, asana }, o.opts || {}));
  return { out, asked, unlinked: ((db.T.sync_runs[db.T.sync_runs.length - 1].totals || {}).unlinked || []).map(u => [u.gid, u.why, u.propertyId || null]) };
}
const P = (db, id) => db.T.properties.find(p => p.id === id), C = (db, gid) => db.T.asana_tasks.find(c => c.gid === gid);
const notes = (db, id) => db.T.changes.filter(c => c.property_id === id && c.source === 'Asana' && /^Asana task/.test(c.note || '')).map(c => c.note);
const isGone = (db, id) => !!((P(db, id).asana || {}).gone);

(async () => {
  /* ================= 2. ask before gone ================= */
  {
    const one = async (answer, o) => {
      o = o || {};
      const db = fakeDb({ properties: [listing('p1', 'g1', '1 Test St', '1A', o.row)], asana_tasks: o.lines || [line('g1', '1 Test St - 1A', { property_id: 'p1' })] });
      const r = await go(db, [], answer === undefined ? {} : { g1: answer }, o);
      return [isGone(db, 'p1'), notes(db, 'p1'), r.asked.length];
    };
    check('deleted: gone, and why', await one(), [true, ['Asana task gone (deleted in Asana)'], 1]);
    check('moved to the pipeline project: gone', await one([PIPE]), [true, ['Asana task gone (moved out of the listings)'], 1]);
    check('moved out of sight (403): gone', await one(403), [true, ['Asana task gone (moved out of the listings)'], 1]);
    check('still in a listing project (a short read): nothing', await one([NJ]), [false, [], 1]);
    check('in the other listing project: nothing', await one([PIPE, NYC]), [false, [], 1]);
    check('no clear answer: nothing', await one(400), [false, [], 1]);
    check('its line rewritten as dev, holding no listing: still asked about', await one(undefined, { lines: [line('g1', '1 Test St - 1A', { kind: 'dev', project_gid: DEVP })] }), [true, ['Asana task gone (deleted in Asana)'], 1]);
    check('its line rewritten as loose', await one(undefined, { lines: [line('g1', 'x', { kind: 'loose', project_gid: null })] }), [true, ['Asana task gone (deleted in Asana)'], 1]);
    check('no snapshot: the line\'s project', await one(undefined, { row: { asana: null } }), [true, ['Asana task gone (deleted in Asana)'], 1]);
    check('no snapshot and no listing line: its market\'s project', await one(undefined, { row: { asana: null }, lines: [line('z', 'z', { ignored: true })] }), [true, ['Asana task gone (deleted in Asana)'], 1]);
    check('its project was not read: not asked', await one(undefined, { run: { readProjects: [NYC] } }), [false, [], 0]);
    check('Archived: not asked', await one(undefined, { row: { stage: 'Archived' } }), [false, [], 0]);
    check('a plain read asks nothing', await one(undefined, { run: { full: false } }), [false, [], 0]);
    check('with no Asana to ask: nothing', await one(undefined, { opts: { asana: null } }), [false, [], 0]);
    const db = fakeDb({ properties: Array.from({ length: 45 }, (_, i) => listing('p' + i, 'g' + i, i + 1 + ' Test St')), asana_tasks: [line('z', 'z', { ignored: true })] });
    const r = await go(db, [], {});
    check('at most 40 listings a night; the run keeps how many wait', [r.asked.length, db.T.properties.filter(p => p.asana.gone).length, db.T.sync_runs[0].totals.asked], [40, 40, { asked: 40, waiting: 5, gone: 40 }]);
    const r2 = await go(db, [task('g0', '1 Test St')], {});
    check('a task that returns clears the mark', [isGone(db, 'p0'), notes(db, 'p0').pop(), r2.asked.length], [false, 'Asana task back', 5]);
  }
  /* ================= 3. the cached lines of tasks that are gone ================= */
  {
    const aside = (db, g) => [C(db, g).ignored, C(db, g).section];
    const db = fakeDb({ properties: [listing('p1', 'g1', '1 Test St'), listing('p2', 'g2', '2 Test St', '', { asana: { gid: 'g2', name: '2 Test St', projectGid: NJ, gone: '2026-12-10T08:00:00.000Z' } }),
      listing('p9', 'g9', '9 Test St', '', { stage: 'Archived' })],
      asana_tasks: [line('g1', '1 Test St', { property_id: 'p1' }), line('g2', '2 Test St', { property_id: 'p2' }), line('g3', '3 Test St'), line('g4', '4 Test St'), line('g5', '5 Test St'),
        line('g6', '6 Test St', { ignored: true, section: 'Leads' }), line('g7', '7 Test St', { project_gid: DEVP }), line('g8', '8 Test St', { kind: 'post' }), line('g9', '9 Test St')] });
    const before = await go(db, [], {}, { run: { full: false } });
    check('before: a deleted task with no listing is on the Errors list', before.unlinked.map(u => u[0]), ['g3', 'g4', 'g5', 'g7']);
    const r = await go(db, [], { g4: [NJ], g5: 403 });
    check('asked: the listing, then the lines on offer', r.asked, ['g1', 'g2', 'g3', 'g4', 'g5']);
    check('a gone listing\'s line is set aside', [isGone(db, 'p1'), aside(db, 'g1')], [true, [true, GONE]]);
    check('a listing marked gone before: only its line is marked', [P(db, 'p2').asana.gone, notes(db, 'p2'), aside(db, 'g2')], ['2026-12-10T08:00:00.000Z', [], [true, GONE]]);
    check('lines with no listing: deleted and moved out are set aside, one still there is not', ['g3', 'g4', 'g5'].map(g => aside(db, g)), [[true, GONE], [false, 'Active'], [true, GONE]]);
    check('a line a person ignored, another project\'s, a post and an Archived listing\'s are left alone', ['g6', 'g7', 'g8', 'g9'].map(g => aside(db, g)), [[true, 'Leads'], [false, 'Active'], [false, 'Active'], [false, 'Active']]);
    check('off the Errors list at the next read', (await go(db, [], {}, { run: { full: false } })).unlinked.map(u => u[0]), ['g4', 'g7']);
    check('not asked about again', (await go(db, [], { g4: [NJ] })).asked, ['g4']);
    const n = db.T.properties.length;
    await go(db, [task('g3', '3 Test St'), task('g1', '1 Test St'), task('g6', '6 Test St')], {}, { run: { full: false } });
    check('back again: the lines are live, the mark clears', [aside(db, 'g3'), aside(db, 'g1'), isGone(db, 'p1')], [[false, 'Active'], [false, 'Active'], false]);
    check('back with no listing: made as any new task is; the one a person ignored is not', db.T.properties.slice(n).map(p => p.asana_gid), ['g3']);
  }
  {
    const db = fakeDb({ properties: [listing('p1', 'g1', '1 Test St')], asana_tasks: [line('g1', '1 Test St', { property_id: 'p1' })].concat(Array.from({ length: 70 }, (_, i) => line('c' + i, i + 10 + ' Test St'))) });
    const r = await go(db, [], {});
    check('60 questions in all', [r.asked.length, r.asked[0], db.T.sync_runs[0].totals.asked], [60, 'g1', { asked: 60, waiting: 11, gone: 1 }]);
  }
  {   // a line that is a development's own this run is not touched, and a gone line is no house of a development
    const dev = { id: 'd1', slug: 'made-up', label: '30 Lot Rd', market: 'NJ', asana_project_gid: DEVP, milestones: {} };
    const land = line('g3', '30 Lot Rd', { ignored: true, section: GONE, fields: { 'Deal Side': 'Buy Side', 'Listing Status': 'Complete', '🗓️ Closing Date': '2026-06-30' } });
    const closed = async l => { const db = fakeDb({ dev_projects: [dev], asana_tasks: [l] }); await go(db, [], {}, { run: { full: false, devs: [{ project: { gid: DEVP, name: '30 Lot Rd' }, tasks: [] }] } });
      return !!(db.T.dev_projects[0].milestones || {}).landClosed; };
    check('a gone land task fills nothing on its development; a living one does', [await closed(land), await closed(Object.assign({}, land, { ignored: false, section: 'Complete' }))], [false, true]);
    const db = fakeDb({ dev_projects: [dev], asana_tasks: [line('g3', '30 Lot Rd')] });
    await go(db, [], {}, { run: { devs: [{ project: { gid: DEVP, name: '30 Lot Rd' }, tasks: [task('g3', 'Pour slab', { projectGid: DEVP })] }] } });
    check('a line that became a development\'s own keeps its section', [C(db, 'g3').kind, C(db, 'g3').ignored], ['dev', false]);
  }
  /* NEXT */
  console.log(pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('FAIL (threw) ' + (e && e.stack || e)); process.exit(1); });
