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
  const T = { properties: [], pitches: [], dev_projects: [], changes: [], sync_runs: [], asana_tasks: [], places: [], buildings: [], asana_writes: [], buy_side_answers: [] };
  Object.keys(seed).forEach(k => { T[k] = seed[k].map(r => Object.assign(k === 'asana_tasks' ? {} : { version: 1 }, copy(r))); });
  let n = 0;
  const hit = (r, m) => Object.keys(m || {}).every(k => String(/->>/.test(k) ? (r[k.split('->>')[0]] || {})[k.split('->>')[1]] : r[k]) === String(m[k]));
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
  const stored = ((db.T.sync_runs[db.T.sync_runs.length - 1].totals || {}).unlinked || []).map(u => u.gid);   // what the Errors page lists
  return { out, asked, unlinked: out.unlinked.filter(u => stored.indexOf(u.gid) !== -1).map(u => [u.gid, u.why, u.propertyId || null]) };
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
  {   // a line that is a development's own this run is not touched, and a gone land or house task keeps what it filled
    const dev = { id: 'd1', slug: 'made-up', label: '30 Lot Rd', market: 'NJ', asana_project_gid: DEVP, milestones: {} };
    const land = line('g3', '30 Lot Rd', { ignored: true, section: GONE, fields: { 'Deal Side': 'Buy Side', 'Listing Status': 'Complete', '🗓️ Closing Date': '2026-06-30' } });
    const closed = async l => { const db = fakeDb({ dev_projects: [dev], asana_tasks: [l] }); await go(db, [], {}, { run: { full: false, devs: [{ project: { gid: DEVP, name: '30 Lot Rd' }, tasks: [task('t1', 'Pour slab', { projectGid: DEVP })] }] } });
      return !!(db.T.dev_projects[0].milestones || {}).landClosed; };
    check('a land task marked gone, now or long ago, still fills its development', [await closed(land), await closed(Object.assign({}, land, { ignored: false, section: 'Complete' }))], [true, true]);
    {
      const site = (full, tasks, schedule) => ({ run: { full, devs: [{ project: { gid: DEVP, name: '30 Lot Rd' }, tasks: tasks || [task('t1', 'Pour slab', { projectGid: DEVP })], schedule }] } });
      const house = Object.assign(line('g4', '30 Lot Rd - House 1'), { fields: { 'Deal Side': 'List Side', 'Listing Status': 'In Contract', '🗓️ Exclusive Date': '2026-03-01', '🗓️ Listing Date': '2026-04-01', '🗓️ CS Date': '2026-05-01' } });
      const d = fakeDb({ dev_projects: [dev], asana_tasks: [Object.assign({}, land, { ignored: false, section: 'Complete' }), house] }), at = () => { const m = d.T.dev_projects[0].milestones || {}; return ['landClosed', 'listingAgreement', 'listedUnits', 'contractsSales'].map(k => (m[k] || {}).on || null); };
      const want = ['2026-06-30', '2026-03-01', '2026-04-01', '2026-05-01'];
      await go(d, [], {}, site(false)); const before = at();
      await go(d, [], {}, site(true));
      const night = at(), lines = [C(d, 'g3').section, C(d, 'g4').section];
      await go(d, [], {}, site(false));
      check('land and house tasks deleted tonight: the milestones stay that night and at the next half-hourly read', [before, night, lines, at()], [want, want, [GONE, GONE], want]);

      const open = (gid, name, x) => Object.assign({ gid, name, section: 'Permits', parentGid: null, startOn: null, dueOn: '2026-12-01', completed: false, completedAt: null, milestone: false, deps: [], link: null }, x);
      const tk = (gid, name) => task(gid, name, { projectGid: DEVP, dueOn: '2026-12-01', section: 'Permits' });
      await go(d, [], {}, site(false, [tk('a', 'Land Closed'), tk('b', 'Dig')], [open('a', 'Land Closed'), open('b', 'Dig')]));
      const row = () => { const r = d.T.dev_projects[0]; return JSON.stringify([r.milestones, r.schedule, r.overview, r.next_milestone, r.milestone_hints]); }, was = row();
      check('the schedule is there to lose', d.T.dev_projects[0].schedule.tasks.length, 2);
      await go(d, [], {}, site(true, [], []));
      check('a project that answers with no tasks changes nothing', row(), was);
      await go(d, [], {}, site(false, [tk('a', 'Land Closed')], [open('a', 'Land Closed')]));
      check('one task deleted there leaves the schedule', d.T.dev_projects[0].schedule.tasks.map(t => t.gid), ['a']);
      const clean = row();
      await go(d, [], {}, site(false, [tk('x', '[Duplicate] Land Closed'), tk('a', 'Land Closed')], [open('x', '[DUPLICATE] Land Closed', { dueOn: '2026-11-01' }), open('a', 'Land Closed'),
        open('x1', 'Its own step', { parentGid: 'x' }), open('x2', 'And that one\'s', { parentGid: 'x1' }), open('a1', 'Sign [duplicate]', { parentGid: 'a' })]));
      check('a duplicate, its steps and theirs count for nothing on a schedule', row(), clean);
      await go(d, [], {}, site(true, [tk('x', '[Duplicate] Land Closed')], [open('x', '[Duplicate] Land Closed')]));
      check('only duplicates left is no tasks', row(), clean);
    }
    const db = fakeDb({ dev_projects: [dev], asana_tasks: [line('g3', '30 Lot Rd')] });
    await go(db, [], {}, { run: { devs: [{ project: { gid: DEVP, name: '30 Lot Rd' }, tasks: [task('g3', 'Pour slab', { projectGid: DEVP })] }] } });
    check('a line that became a development\'s own keeps its section', [C(db, 'g3').kind, C(db, 'g3').ignored], ['dev', false]);
  }
  {
    const db = fakeDb({ dev_projects: [{ id: 'd1', slug: '9-sample-rd', label: '9 Sample Rd', market: 'NJ', milestones: {} }], asana_tasks: [line('b1', '9 Sample Rd - Pat Sample', { fields: { 'Deal Side': 'Buy Side' } })] });
    await go(db, [], {}, { run: { full: false, loose: [task('b1', '9 Sample Rd - Pat Sample', { projectGid: 'LOOSE' })] } });
    check('a listing\'s task met only in a loose project keeps its line, its side with it', [C(db, 'b1').kind, C(db, 'b1').fields['Deal Side']], ['listing', 'Buy Side']);
    const done = { projectGid: 'LOOSE', completed: true, completedAt: '2026-12-18T15:00:00Z' };
    for (const [full, side, want] of [[true, 'Buy Side', ['listing', -1]], [false, 'Buy Side', ['listing', -1]], [true, 'Tenant', ['listing', -1]], [true, 'List Side', ['loose', 0]]]) {
      const d = fakeDb({ dev_projects: [{ id: 'd1', slug: '9-sample-rd', label: '9 Sample Rd', market: 'NJ', asana_project_gid: DEVP, milestones: {} }], asana_tasks: [line('b1', 'Renderings 9 Sample Rd - Pat Sample', { fields: { 'Deal Side': side } })] });
      await go(d, [], { b1: [NJ] }, { run: { full, devs: [{ project: { gid: DEVP, name: '9 Sample Rd' }, tasks: [task('s1', 'Pour slab', { projectGid: DEVP })] }], loose: [task('b1', 'Renderings 9 Sample Rd - Pat Sample', done)] } });
      const told = JSON.stringify([d.T.dev_projects, d.T.changes, d.T.sync_runs]).indexOf('Pat Sample');
      if (full && side !== 'List Side') {
        const m = fakeDb({ dev_projects: [], asana_tasks: [line('b1', '9 Sample Rd - Pat Sample', { fields: { 'Deal Side': side } })] }), moved = { run: { full, loose: [task('b1', '9 Sample Rd - Pat Sample', done)] } };
        const r = await go(m, [], { b1: ['LOOSE'] }, moved), c = C(m, 'b1'), again = await go(m, [], { b1: ['LOOSE'] }, moved);
        check('a ' + side + ' deal that moved to a loose project is asked about and set aside, so nothing offers it', [r.asked, c.kind, c.ignored, c.section, again.asked, C(m, 'b1').ignored], [['b1'], 'listing', true, 'Gone from Asana', [], true]);
      }
      check('a loose task that is a ' + side + ' deal' + (full ? ', full read' : ', half-hourly read') + ': its line, and whether a development names it', [C(d, 'b1').kind, told === -1 ? -1 : 0], want);
    }
  }
  // one of our own that left the listings, became a social post on the same run, and came back (the post's line kept what the set-aside line had)
  for (const full of [true, false]) for (const held of [true, false]) {
    const { applyPosts } = require('../helper/asana/posts.js'), other = listing('p9', 'g9', '9 Other Rd');
    const db = fakeDb({ properties: held ? [listing('p1', 'g1', '1 Test St'), other] : [other], asana_tasks: [line('g1', '1 Test St'), line('g9', '9 Other Rd', { property_id: 'p9' })] });
    const post = { gid: 'g1', projectGid: 'SOCIAL', name: '1 Test St', section: 'In Production', tags: ['9 Other Rd'], format: null, stage: null, link: null, dueOn: null, completedAt: null };
    await go(db, [task('g9', '9 Other Rd')], { g1: ['SOCIAL'] }); const aside = [C(db, 'g1').ignored, C(db, 'g1').section];
    await applyPosts({ client: db, posts: [post], now: new Date(NOW) }); const asPost = [C(db, 'g1').kind, C(db, 'g1').property_id];
    await go(db, (full ? [task('g9', '9 Other Rd')] : []).concat([task('g1', '1 Test St')]), {}, { run: { full } });
    const mine = db.T.properties.filter(p => p.asana_gid === 'g1');
    check('set aside, a post, then a listing again: its own line and listing, ' + (held ? 'held' : 'not held') + (full ? ', full read' : ', half-hourly read'),
      [aside, asPost, C(db, 'g1').kind, C(db, 'g1').ignored, mine.length, C(db, 'g1').property_id === (mine[0] || {}).id], [[true, 'Gone from Asana'], ['post', 'p9'], 'listing', false, 1, true]);
  }
  /* ================= 4. "[Duplicate]" in a task's name ================= */
  for (const full of [true, false]) {
    const db = fakeDb({ properties: [listing('p1', 'g1', '1 Test St')], asana_tasks: [line('g1', '1 Test St', { property_id: 'p1' })] }), o = { run: { full } };
    const was = copy(P(db, 'p1')), tasks = [task('g1', '1 Test St [duplicate]', { section: 'Graveyard', fields: { 'Listing Status': 'Graveyard', '📍 Zip': '00001' } }), task('g2', '[Duplicate] 2 Test St'), task('g3', '1 Test St')];
    const r = await go(db, tasks, {}, o), now = copy(P(db, 'p1'));
    const how = full ? ' (full read)' : ' (half-hourly read)';
    check('...and why, for the page' + how, P(db, 'p1').asana.goneWhy, 'duplicate');
    { const g = fakeDb({ properties: [listing('p1', 'g1', '1 Test St')], asana_tasks: [line('g1', '1 Test St', { property_id: 'p1' })] }); P(g, 'p1').asana = Object.assign({}, P(g, 'p1').asana, { gid: 'g1', gone: '2026-12-01T00:00:00Z' }); await go(g, tasks, {}, o);
      check('gone already, and marked since: the reason is kept, with no second line in the log' + how, [P(g, 'p1').asana.goneWhy, notes(g, 'p1').length], ['duplicate', 0]); }
    check('a listing whose task is a duplicate freezes and is marked gone' + how, [isGone(db, 'p1'), notes(db, 'p1'), ['label', 'core', 'stage', 'milestones'].filter(k => JSON.stringify(now[k]) !== JSON.stringify(was[k]))], [true, ['Asana task gone (marked as a duplicate)'], []]);
    check('a duplicate with no listing makes nothing, is not stored as ignored, and is on no list' + how, [db.T.properties.length, C(db, 'g2').ignored, C(db, 'g2').property_id, r.unlinked], [1, false, null, [['g3', 'same address', 'p1']]]);
    await go(db, tasks, {}, o);
    check('marked once' + how, notes(db, 'p1').length, 1);
    await go(db, [task('g1', '1 Test St'), task('g2', '2 Test St'), task('g3', '1 Test St')], {}, o);
    check('the word off: the mark clears, and the other is a listing again' + how, [isGone(db, 'p1'), notes(db, 'p1').pop(), db.T.properties.map(p => p.asana_gid)], [false, 'Asana task back', ['g1', 'g2']]);
  }
  {
    const db = fakeDb({ asana_tasks: [line('g2', '2 Test St [Duplicate]')] });
    check('a cached duplicate is on no list at a read that did not touch it', (await go(db, [], {}, { run: { full: false } })).unlinked, []);
  }

  /* ================= 5. homes the pipeline map already names ================= */
  {
    const homes = { h1: { slug: '7-made-up-rd', lot: '1' }, h2: { slug: '7-made-up-rd', lot: '2' }, nolot: { slug: '8-made-up-rd' } }, o = { opts: { homes } };
    const dev = { id: 'd1', slug: '7-made-up-rd', label: '7 Made Up Rd', market: 'NJ', milestones: {} };
    const row = (x) => listing('p1', 'own', '7 Made Up Rd', 'House 1', Object.assign({ dev_project_id: 'd1' }, x));
    const seed = x => fakeDb({ dev_projects: [dev], properties: x === null ? [] : [row(x)], asana_tasks: [line('z', 'z', { ignored: true })] });
    const own = task('own', '7 Made Up Rd (House 1)');
    for (const [what, t] of [['"- 1"', task('h1', '7 Made Up Rd - 1')], ['blank Deal Side', task('h1', '7 Made Up Rd - 1', { fields: { 'Deal Side': null } })], ['another street', task('h1', '7 Made Up Avenue - 1')],
      ['Tenant side', task('h1', '7 Made Up Rd - 1', { fields: { 'Deal Side': 'Tenant' } })], ['Buy Side', task('h1', '7 Made Up Rd - 1', { fields: { 'Deal Side': 'Buy Side' } })], ['a lead', task('h1', '7 Made Up Rd - 1', { section: 'Leads', fields: { 'Listing Status': 'Lead' } })]]) {
      const db = seed({}), r = await go(db, [own, t], {}, o);
      check('a known home\'s spare task makes no listing and is listed beside its home: ' + what, [db.T.properties.length, r.unlinked], [1, [['h1', 'same address', 'p1']]]);
      const kept = () => db.T.sync_runs[db.T.sync_runs.length - 1].totals.unlinked.map(u => [u.gid, u.name]), ours = /"- 1"|another street|a lead/.test(what) ? t.name : '7 Made Up Rd - House 1 (task h1)';
      check('the run\'s record says a buyer\'s or tenant\'s task by our own home: ' + what, kept(), [['h1', ours]]);
      check('and still is at a half-hourly read: ' + what, (await go(db, [], {}, { run: { full: false }, opts: { homes } })).unlinked, [['h1', 'same address', 'p1']]);
      check('and by our own home then too: ' + what, kept(), [['h1', ours]]);
    }
    { const C = 'Sample Client - 7 Made Up Rd', buy = task('h1', C, { fields: { 'Deal Side': 'Buy Side' } });
      const want = '7 Made Up Rd - House 1 (task h1)';
      for (const [what, db] of [['with its listing', seed({})], ['with a listing whose label has a client in it', seed({ label: '7 Made Up Rd - House 1 (Sample Client)' })], ['with no listing yet', seed(null)]]) {
        const r = await go(db, [buy], {}, o), run = db.T.sync_runs[db.T.sync_runs.length - 1];
        check('a client\'s name in a task of our own home never reaches the run\'s record, ' + what, [run.totals.unlinked.map(u => u.name), JSON.stringify(run).indexOf('Sample Client')], [[want], -1]); }
      // the two development notes: a town read from a buyer's task's name can be a client's
      for (const side of ['Buy Side', 'Tenant', null]) {
        const two = (id, town) => ({ id, slug: '7-made-up-rd', label: '7 Made Up Rd', market: 'NJ', milestones: {}, facts: town ? { town } : {} }), links = { h1: { slug: '7-made-up-rd', lot: '1' }, h2: { slug: '7-made-up-rd', lot: '2' } };
        const said = async (name, devs) => { const db = fakeDb({ dev_projects: devs, properties: [listing('p2', 'b1', '7 Made Up Rd', '2')], asana_tasks: [line('z', 'z', { ignored: true })] });
          await go(db, [task('b1', name, { fields: { 'Deal Side': side } })], {}, { opts: { homes: links } }); return (db.T.sync_runs[db.T.sync_runs.length - 1].errors || []).map(e => [e.what, e.detail]); };
        check('a client\'s name never reaches the "another town" note: ' + side, await said('7 Made Up Rd - 2, Sample Client', [two('d1', 'Rumson')]),
          []);   // its listing takes nothing from that task, so there is no town to say
        const twin = (id, p) => ({ id, slug: '9-twin-rd' + p, label: '9 Twin Rd', market: 'NJ', milestones: {}, asana_project_gid: p ? null : DEVP }), db = fakeDb({ dev_projects: [twin('d1', ''), twin('d2', '-b')], asana_tasks: [line('z', 'z', { ignored: true })] });
        await go(db, [task('b1', '9 Twin Rd (Sample Client)', { fields: { 'Deal Side': side } })], {}, { run: { devs: [{ project: { gid: DEVP, name: '9 Twin Rd' }, tasks: [task('s1', 'Pour slab', { projectGid: DEVP })] }] } });
        check('nor the "not sure" one: ' + side, (db.T.sync_runs[db.T.sync_runs.length - 1].errors || []).map(e => [e.what, e.detail]), [['development not sure', 'Asana task b1: 2 developments are at this address and Asana names no town for it, so it was joined to neither.']]);
      } }
    { const db = seed(null), r = await go(db, [task('h2', '7 Made Up Rd - 2')], {}, o); check('a known home with no listing: none is made, and it says so', [db.T.properties.length, r.unlinked], [0, [['h2', 'no job yet', null]]]); }
    { const db = seed({ dev_project_id: null, core: { address: '7 Made Up Rd', unit: '1' } }), r = await go(db, [task('h1', '7 Made Up Rd - 1')], { own: [NJ] }, o); check('the home\'s listing may be unit "1", found by its street', r.unlinked, [['h1', 'same address', 'p1']]); }
    { const db = seed({ stage: 'Archived' }), r = await go(db, [task('h1', 'x')], {}, o); check('an Archived one is not the home\'s listing', r.unlinked, [['h1', 'no job yet', null]]); }
    { const db = seed({}); db.T.asana_tasks.push(line('h1', 'x', { ignored: true })); const r = await go(db, [own, task('h1', 'x')], {}, o); check('one a person ignored stays off the list', r.unlinked, []); }
    { const db = seed({}); await go(db, [own, task('nolot', '9 Made Up Rd')], {}, o); check('a linked line with no lot is an ordinary task', db.T.properties.length, 2); }
    const named = async name => { const db = seed({ asana_gid: 'h1' }); await go(db, [task('h1', name)], {}, o); const p = P(db, 'p1'); return [p.label, p.core.address, p.core.unit, p.place_id, p.stage]; };
    const kept = ['7 Made Up Rd - House 1', '7 Made Up Rd', 'House 1', 'pl-p1', 'Live'];
    check('relinked to the pipeline\'s task, "- 1" renames nothing', await named('7 Made Up Rd - 1'), kept);
    check('nor does another street', await named('7 Made Up Avenue (House 1)'), kept);
    check('nor another house', await named('7 Made Up Rd (House 2)'), kept);
    check('"House 1" on its own street is used', await named('7 Made Up Road (House 1)'), ['7 Made Up Road (House 1)', '7 Made Up Rd', 'House 1', 'pl-p1', 'Live']);
  }
  /* ================= 6. another task behind the listing (a person relinked it) ================= */
  {
    const sub = (name, done) => ({ gid: 's-' + name, name, completed: !!done, completedAt: done ? '2026-12-01T10:00:00.000Z' : null, dueOn: null, assignee: null });
    const PREP = 'Order Photos', old = [{ block: 'prep', steps: [{ name: PREP, done: true, doneOn: '2026-10-01', who: null }] }];
    const dates = { exclusiveOn: { on: '2026-09-01', planned: false }, listedOn: { on: '2026-10-05', planned: false }, estListingOn: { on: '2026-12-23', planned: true } };
    const relinked = x => fakeDb({ properties: [listing('p1', 'new', '1 Test St', '4A', Object.assign({ milestones: dates, core: { address: '1 Test St', unit: '4A', suggestedAgentIds: ['agent-a'], beds: 2 },
      asana: { gid: 'old', name: '1 Test St - 4A', projectGid: NJ, checklist: old, gone: '2026-12-21T08:00:00.000Z' } }, x))], asana_tasks: [line('new', '1 Test St - 4A')] });
    const seen = db => { const p = P(db, 'p1'); return [Object.keys(p.milestones).sort(), p.core.suggestedAgentIds || [], (p.asana.checklist[0] || { steps: [] }).steps.map(s => s.done), Object.keys(p.asana.kept || {}).sort()]; };
    const ALL = [['estListingOn', 'exclusiveOn', 'listedOn'], ['agent-a'], [true], ['agents', 'checklist', 'dates']], NONE = [[], [], [], []];
    const blank = x => task('new', '1 Test St - 4A', x);
    {
      const d = relinked({ asana: { gid: 'old', name: '1 Test St - 4A', projectGid: NJ, checklist: [{ block: 'prep', steps: [{ name: PREP, done: true, doneOn: null, who: 'A', whoGid: '7', gid: 's9' }] }] } });
      await go(d, [blank({ subtasks: [sub(PREP, false)] })]);
      check('an earlier task\'s steps are kept with neither their id nor whose they are by account', P(d, 'p1').asana.kept.checklist[0].steps.map(s => [s.who, 'gid' in s, 'whoGid' in s]), [['A', false, false]]);
    }

    const db = relinked();
    await go(db, [blank()]);
    check('a blank new task: dates, agents and checklist stay', [seen(db), isGone(db, 'p1'), P(db, 'p1').core.beds], [ALL, false, 2]);
    check('nothing but the mark is logged as changed', db.T.changes.filter(c => c.property_id === 'p1' && c.source === 'Asana').map(c => c.note), ['Asana task back']);
    for (const [i, day] of ['2026-12-22T14:00:00Z', '2026-12-23T08:00:00Z', '2026-12-24T08:00:00Z'].entries()) {
      await go(db, [blank(i === 0 ? { subtasks: undefined } : {})], {}, { now: day, run: { full: i !== 0 } });
      check('later read ' + (i + 1) + ': still there', seen(db), ALL);
    }
    check('a planned date that has passed is planned no more', P(db, 'p1').milestones.estListingOn, { on: '2026-12-23', planned: false });
    const act = { history: [{ type: 'section', at: '2026-12-20T10:00:00.000Z', from: 'In Prep to List', to: 'Active' }], assignee: 'Agent B' };
    await go(db, [blank(act)]);
    check('a Listing Date from history and an agent from the assignee are not Asana\'s own', [P(db, 'p1').milestones.listedOn.on, P(db, 'p1').core.suggestedAgentIds], ['2026-10-05', ['agent-a']]);
    await go(db, [blank({ subtasks: [sub(PREP, false)] })]);
    check('a new checklist with no tick: the old one stays', seen(db), ALL);
    await go(db, [blank({ subtasks: [sub(PREP, true), sub('Create Show Sheet', false)], fields: { '🗓️ Listing Date': '2026-12-20', '🧑‍💼 Point Person': 'AB' } })]);
    check('real values win and the kept ones are dropped', [P(db, 'p1').milestones.listedOn.on, P(db, 'p1').milestones.exclusiveOn.on, P(db, 'p1').core.suggestedAgentIds, P(db, 'p1').asana.checklist[0].steps.map(s => s.done), P(db, 'p1').asana.kept],
      ['2026-12-20', '2026-09-01', ['agent-b'], [true, false], { dates: { exclusiveOn: '2026-09-01', estListingOn: '2026-12-23' } }]);
    await go(db, [blank({ subtasks: [sub(PREP, false)], fields: { '🧑‍💼 Point Person': null, '🗓️ Exclusive Date': '2026-12-01', '🗓️ Est. Listing Date': '2027-01-09' } })]);
    check('dropped for good: a value Asana had and lost does not bring the old one back', [P(db, 'p1').milestones.listedOn, P(db, 'p1').core.suggestedAgentIds, P(db, 'p1').asana.checklist[0].steps.map(s => s.done), P(db, 'p1').asana.kept], [undefined, undefined, [false], undefined]);

    const first = async (t, x) => { const d = relinked(x); await go(d, [t]); return seen(d); };
    check('subtasks that failed to read are judged as nothing: the old checklist stays, and is still kept', await first(blank({ subtasks: undefined })), ALL);
    check('one ticked on the first read wins at once', (await first(blank({ subtasks: [sub(PREP, true)] })))[3], ['agents', 'dates']);
    check('"[Duplicate]" in the old name is the same home', await first(blank(), { asana: { gid: 'old', name: '[Duplicate] 1 Test St - 4A', projectGid: NJ, checklist: old } }), ALL);
    // R11: the same street and unit in another town, in New Jersey and Florida, is another home; only when Asana named both towns
    const inTown = (was, name) => ({ market: 'NJ', asana: { gid: 'old', name: name || '1 Test St - 4A', projectGid: NJ, checklist: old, fields: { '📍 City/Hood': was } } }), to = t => task('new', '1 Test St - 4A', { market: 'NJ', fields: { '📍 City/Hood': t } });
    check('R11: a relink to the same street in another town keeps nothing', [await first(to('Middletown'), inTown('Red Bank')), await first(to('Middletown'), inTown(null, '1 Test St - 4A, Red Bank NJ'))], [NONE, NONE]);
    check('R11: the same town, or one Asana never named, keeps everything; New York asks no town', [await first(to('Wall Township'), inTown('Wall')), await first(to('Middletown'), inTown(null)), await first(task('new', '1 Test St - 4A', { market: 'NYC', fields: { '📍 City/Hood': 'Chelsea' } }), Object.assign(inTown('SoHo'), { market: 'NYC' }))], [ALL, ALL, ALL]);
    // a task made again with another town, on a listing whose town came from Elliman or a person: never a second listing
    { const again = async was => { const d = relinked(Object.assign(inTown(was), { asana_gid: 'old', core: { address: '1 Test St', unit: '4A', city: 'Red Bank' } })); await go(d, [to('Middletown')]); return d.T.properties.length; };
      check('R11: a remade task whose town differs only from a town Asana never gave makes no second listing; two towns Asana named are two homes', [await again(null), await again('Red Bank')], [1, 2]); }
    const other = { asana: { gid: 'old', name: '9 Other St - 1B', projectGid: NJ, checklist: old } };
    check('a relink to another home keeps nothing', await first(blank(), other), NONE);
    check('nor the old checklist when the new one failed to read', await first(blank({ subtasks: undefined }), other), NONE);
    check('a sale relinked to a rental keeps nothing', await first(blank({ fields: { 'Sale/Rent': 'For Rent' } })), NONE);
    check('a rental relinked to a rental keeps', await first(blank({ fields: { 'Sale/Rent': 'For Rent' } }), { kind: 'rental' }), ALL);
    check('a blank Sale/Rent agrees', await first(blank({ fields: { 'Sale/Rent': null } })), ALL);
    check('the same task keeps nothing of its own: Asana\'s blank is a blank', await first(blank(), { asana: { gid: 'new', name: '1 Test St - 4A', projectGid: NJ, checklist: old } }), NONE);

    const off = { milestones: { offMarketOn: { on: '2026-11-01', planned: false } }, stage: 'Off market' }, om = d => (P(d, 'p1').milestones.offMarketOn || {}).on || null;
    const gy = x => blank(Object.assign({ section: 'Graveyard', fields: { 'Listing Status': 'Graveyard' } }, x));
    const d1 = relinked(off); await go(d1, [gy()]);
    const a1 = om(d1); await go(d1, [blank()]); const a2 = om(d1); await go(d1, [gy()]);
    check('the off-market date stays while Off market, and is dropped for good once back on', [a1, a2, om(d1)], ['2026-11-01', null, null]);
    const d2 = relinked(off); await go(d2, [gy({ history: [{ type: 'status', at: '2026-12-10T15:00:00.000Z', from: 'Active', to: 'Graveyard' }] })]);
    check('the new task\'s own off-market date wins', om(d2), '2026-12-10');

    const homes = { h1: { slug: '7-made-up-rd', lot: '1' }, h2: { slug: '7-made-up-rd', lot: '2' } };
    const lot = async (gid, name, oldGid, oldName) => { const d = fakeDb({ dev_projects: [{ id: 'd1', slug: '7-made-up-rd', label: '7 Made Up Rd', market: 'NJ', milestones: {} }], properties: [listing('p1', gid, '7 Made Up Rd', 'House 1', { milestones: dates, asana: { gid: oldGid, name: oldName, projectGid: NJ, checklist: [] } })], asana_tasks: [line('z', 'z', { ignored: true })] });
      await go(d, [task(gid, name)], {}, { opts: { homes } }); return Object.keys(P(d, 'p1').milestones).length; };
    check('the same known lot under another name keeps; another lot does not', [await lot('h1', '7 Made Up Avenue - 1', 'old', '7 Made Up Rd (House 1)'), await lot('own', '7 Made Up Rd (House 1)', 'h1', '7 Made Up Avenue - 1'), await lot('h1', '7 Made Up Rd - 1', 'h2', '7 Made Up Rd - 2')], [3, 3, 0]);
  }
  /* ================= 7. a house joins its lot (D169) ================= */
  {
    const homes = { h1: { slug: '7-made-up-rd', lot: '1' }, h2: { slug: '7-made-up-rd', lot: '2' }, f1: { slug: '315-foreman-ave', lot: '1' }, f2: { slug: '315-foreman-ave', lot: '2' } };
    const devs = () => [{ id: 'd1', slug: '7-made-up-rd', label: '7 Made Up Rd', market: 'NJ', milestones: {}, house_listing_id: 'p1', drive_folder: 'Dev/7 Made Up Rd' },
      { id: 'd2', slug: '315-foreman-ave', label: '315 Foreman Ave', market: 'NJ', milestones: {} }];
    const joined = (db, id) => [P(db, id).dev_project_id || null, db.T.changes.filter(c => c.property_id === id && c.field === 'dev_project_id').map(c => c.note)];
    const book = (o) => fakeDb(Object.assign({ dev_projects: devs(), properties: [listing('p1', 'own1', '7 Made Up Rd', '', { dev_project_id: 'd1' })], places: [{ id: 'pl-p2', key: 'x', address: '7 Made Up Rd', label: 'x', market: 'NJ', dev_project_id: null }], asana_tasks: [line('z', 'z', { ignored: true })] }, o));
    const read = async (db, name, o) => { await go(db, [task('own2', name, o)], {}, { opts: { homes } }); return db; };
    const NOTE = 'Joined the development 7 Made Up Rd (the same address)', TOO = NOTE + '. Its place joined too';

    const row = (unit, o) => [listing('p1', 'own1', '7 Made Up Rd', '', { dev_project_id: 'd1' }), listing('p2', 'own2', '7 Made Up Rd', unit, o)];
    for (const [name, unit] of [['7 Made Up Rd (House 2)', 'House 2'], ['7 Made Up Rd - 2', '2']]) {
      const db = await read(book({ properties: row(unit) }), name);
      check('an existing "' + unit + '" joins its lot, and its place with it', [joined(db, 'p2'), db.T.places[0].dev_project_id, db.T.dev_projects[0].house_listing_id], [['d1', [TOO]], 'd1', 'p1']);
      await read(db, name);
      check('once: the next read says nothing more', joined(db, 'p2')[1].length, 1);
    }
    const kept = book({ properties: row('House 2') }); kept.T.places[0].dev_project_id = 'd1';
    check('a place that is the lot\'s already is not said to join', joined(await read(kept, '7 Made Up Rd (House 2)'), 'p2'), ['d1', [NOTE]]);
    check('an apartment number is no house, nor another street, our own purchase or an Archived row', [
      joined(await read(book({ properties: row('2B') }), '7 Made Up Rd - 2B'), 'p2')[0],
      joined(await read(book({ properties: [listing('p2', 'own2', '9 Made Up Rd', 'House 2')] }), '9 Made Up Rd (House 2)'), 'p2')[0],
      joined(await read(book({ properties: row('House 2', { side: 'buy' }) }), '7 Made Up Rd (House 2)'), 'p2')[0],
      joined(await read(book({ properties: row('House 2', { stage: 'Archived', stage_source: 'Matt' }) }), '7 Made Up Rd (House 2)'), 'p2')[0]], [null, null, null, null]);
    const arch = book({ properties: row('House 2') }); arch.T.dev_projects[0].archived_at = '2026-10-01';
    check('an archived development takes nobody in', joined(await read(arch, '7 Made Up Rd (House 2)'), 'p2')[0], null);

    const fresh = await read(book(), '7 Made Up Rd (House 2)'), made = fresh.T.properties[1];
    check('a new "House 2" is made on its lot', [made.core.unit, joined(fresh, made.id), fresh.T.places.find(x => x.id === made.place_id).dev_project_id], ['House 2', ['d1', [TOO]], 'd1']);
    const none = book({ properties: [] }); none.T.dev_projects[0].house_listing_id = null;
    await read(none, '7 Made Up Rd (House 2)');
    check('a task with a unit never becomes the lot\'s house listing', [none.T.properties[0].dev_project_id, none.T.dev_projects[0].house_listing_id], ['d1', null]);
    const forman = await read(book({ properties: [] }), '315 Forman Ave (House 1)');
    check('Forman is Foreman to this test', forman.T.properties[0].dev_project_id, 'd2');
    const remade = book({ properties: [listing('p5', null, '315 Foreman Ave', 'House 1', { dev_project_id: 'd2' })] }); await read(remade, '315 Forman Ave (House 1)');
    check('a task made again under the other spelling takes its own row, never a second one', remade.T.properties.map(p => [p.id, p.asana_gid]), [['p5', 'own2']]);
    const held = book({ properties: [listing('p5', 'own1', '315 Foreman Ave', 'House 1', { dev_project_id: 'd2' })] });
    check('and while that row still has a live task, it is the same address', require('../helper/asana/link.js').matchTask(task('own2', '315 Forman Ave (House 1)'), { properties: held.T.properties }, 'listing').taken, 'p5');
    check('and only to this test: the shared address files keep them apart', [require('../assets/js/address-aliases.js').sameStreet('315 Forman Ave', '315 Foreman Ave'), require('../assets/js/dev-addresses.js').of('315-foreman-ave').some(s => /forman/i.test(s))], [false, false]);

    const { wantOf } = require('../helper/backfill/check.js'), H1 = db => db.T.properties.find(p => p.id === 'p1');
    const ask = db => JSON.stringify(wantOf(H1(db), null, db.T.dev_projects, []));
    const folder = book({ properties: row('House 2') }), was = ask(folder);
    await read(folder, '7 Made Up Rd (House 2)');
    check('House 1\'s folder answers the same before and after', ask(folder), was);

    const { unitsOf } = require('../helper/dev-overview.js');
    const lots = (slug, facts) => unitsOf({ slug, facts }, { houses: [{ id: 'a', side: 'list', stage: 'Prep' }], deRows: [] }), t = u => [u.total, u.left];
    check('a two-home lot has two units, unless its facts say otherwise; one home counts as before; a building with no number typed has none', [t(lots('304-union-ln', {})), t(lots('304-union-ln', { units: 3 })), t(lots('619-bradley', {})), t(lots('casa-avenida', {}))], [[2, 2], [3, 3], [1, 1], [0, 0]]);
  }
  /* ================= 8. the steps Asana has open (D169) ================= */
  {
    const dev = { id: 'd1', slug: 'made-up', label: '30 Lot Rd', market: 'NJ', asana_project_gid: DEVP, milestones: {} };
    const tk = (gid, name, o) => task(gid, name, Object.assign({ projectGid: DEVP, section: 'Closing' }, o));
    const db = fakeDb({ dev_projects: [dev], asana_tasks: [line('z', 'z', { ignored: true })] });
    await go(db, [], {}, { run: { full: false, devs: [{ project: { gid: DEVP, name: '30 Lot Rd' }, tasks: [tk('a', 'TCO', { dueOn: '2027-03-01' }), tk('b', 'Final TCO', { dueOn: '2027-05-01' }),
      tk('c', 'Land Closed', { completed: true, completedAt: '2026-06-01T15:00:00.000Z', dueOn: '2026-06-01' }), tk('d', 'Land Closed', { dueOn: '2027-01-01' }), tk('e', 'Groundbreaking')], schedule: null }] } });
    const o = (db.T.dev_projects[0].overview || {}).asanaOpen || {};
    check('each open step with its latest date; one also done, left out; one with no date, still open', [o.tco, 'landClosed' in o, o.groundbreaking], ['2027-05-01', false, null]);
  }
  /* ================= 9. a client's own task at our development, or behind a listing ================= */
  {
    const PERSON = 'Sample Client', BUY = { 'Deal Side': 'Buy Side', 'Listing Status': 'Complete' };
    const dev0 = { id: 'd1', slug: 'made-up', label: '30 Lot Rd', market: 'NJ', asana_project_gid: DEVP, milestones: {} };
    const step = (gid, name, o) => { const t = task(gid, name, Object.assign({ projectGid: DEVP, section: 'Closing' }, o)); delete t.fields['Deal Side']; return t; };
    const site = (tasks, schedule, full) => ({ run: { full: !!full, devs: [{ project: { gid: DEVP, name: '30 Lot Rd' }, tasks, schedule: schedule || null }] } });
    const closing = on => Object.assign({}, BUY, { '🗓️ Closing Date': on });
    const landOf = async (lines, dev, tasks) => { const db = fakeDb({ dev_projects: [Object.assign({}, dev0, dev)], asana_tasks: [line('z', 'z', { ignored: true })].concat(lines) });
      await go(db, [], {}, site(tasks || [step('a', 'Dig')])); return ((db.T.dev_projects[0].milestones || {}).landClosed || {}).on || null; };
    const L1 = line('l1', '30 Lot Rd', { fields: closing('2026-02-01') }), late = (name, o) => line('l2', name || '30 Lot Rd', Object.assign({ fields: closing('2026-11-01') }, o));
    check('land: our purchase fills it', await landOf([L1]), '2026-02-01');
    check('land: a client\'s purchase of a home there does not', [await landOf([late('30 Lot Rd - House 1')]), await landOf([late('30 Lot Rd (House 2)')]), await landOf([late('30 Lot Rd - 3B')])], [null, null, null]);
    check('land: a tenant\'s task, or one with no side, does not', [await landOf([late(null, { fields: Object.assign(closing('2026-11-01'), { 'Deal Side': 'Tenant' }) })]), await landOf([late(null, { fields: Object.assign(closing('2026-11-01'), { 'Deal Side': null }) })])], [null, null]);
    check('land: of two, the earliest, whichever is read first', [await landOf([L1, late()]), await landOf([late(), L1])], ['2026-02-01', '2026-02-01']);
    const began = on => ({ milestones: { groundbreaking: { done: true, on, source: 'Matt' } } });
    check('land: closed after the building began is no land; before it, it is', [await landOf([late()], began('2026-05-01')), await landOf([L1], began('2026-05-01')), await landOf([late()], { milestones: { groundbreaking: { done: false, off: true, on: '2026-05-01', source: 'Matt' } } })], [null, '2026-02-01', '2026-11-01']);
    check('land: the building began by its own step in Asana, the same read', await landOf([late()], {}, [step('a', 'TCO', { completed: true, completedAt: '2026-05-01T15:00:00.000Z', dueOn: '2026-05-01' })]), null);
    const early = [step('a', 'TCO', { completed: true, completedAt: '2026-01-10T15:00:00.000Z', dueOn: '2026-01-10' })], tco = (m, x) => Object.assign({ milestones: { tco: m } }, x);
    check('land: a start of work turned down, moved or dismissed by a person is theirs to say, not Asana\'s', [await landOf([L1], {}, early), await landOf([L1], tco({ done: false, off: true, by: 'Matt' }), early), await landOf([L1], tco({ done: true, on: '2026-06-01', source: 'Matt' }), early), await landOf([L1], { asana_map: { dismissed: { tco: ['a'] } } }, early)],
      [null, '2026-02-01', '2026-02-01', '2026-02-01']);
    check('land: a lot is no home', await landOf([line('l1', '30 Lot Rd - Lot 4', { fields: closing('2026-02-01') })]), '2026-02-01');
    const house = built => line('h1', '30 Lot Rd', { fields: { 'Deal Side': 'List Side', 'Listing Status': 'In Contract', '🗓️ CS Date': '2026-09-01' }, history: built ? [{ type: 'section', at: '2026-06-01T15:00:00.000Z', from: 'TJ New Dev', to: 'In Prep to List' }] : [] });
    check('land: closed after the house we built was in contract is its buyer\'s; an old house we sold for the land is not that', [await landOf([house(true), late()]), await landOf([house(false), late()]), await landOf([house(true), L1])], [null, '2026-11-01', '2026-02-01']);

    const theirs = Object.assign({}, step('g9', '30 Lot Rd - House 1 ' + PERSON + ' Closing', { dueOn: '2026-12-24' }));
    const own = step('a', 'TCO', { dueOn: '2027-03-01' });
    const row = (gid, name, parentGid, dueOn) => ({ gid, name, section: 'Closing', parentGid: parentGid || null, startOn: null, dueOn, completed: false, completedAt: null, milestone: false, deps: [], link: null });
    const plan = [row('a', 'TCO', null, '2027-03-01'), row('g9', theirs.name, null, '2026-12-24'), row('g9a', 'Call ' + PERSON, 'g9', '2026-12-23'), row('g9b', PERSON + ' again', 'g9a', '2026-12-23')];
    const inDev = async (lines, t, full, o) => { const db = fakeDb({ dev_projects: [dev0], asana_tasks: [line('z', 'z', { ignored: true })].concat(lines) });
      const s = site([t, own], plan, full); Object.assign(s.run, o); await go(db, [], {}, s); const d = db.T.dev_projects[0];
      return [JSON.stringify([d, db.T.changes, db.T.sync_runs, db.T.asana_tasks.filter(x => x.kind !== 'listing')]).indexOf(PERSON) === -1, (d.schedule || { tasks: [] }).tasks.map(x => x.gid), (d.next_milestone || {}).key, (C(db, 'g9') || {}).kind || null, (C(db, 'a') || {}).kind]; };
    const held = line('g9', '30 Lot Rd - ' + PERSON, { fields: { 'Deal Side': 'Buy Side', 'Listing Status': 'In Contract' } });
    const clean = kind => [true, ['a'], 'tco', kind, 'dev'];
    check('a client\'s task in the development\'s own project is no step of it, nor the work under it, and keeps its listing line', [await inDev([held], theirs, false), await inDev([held], theirs, true, { readProjects: [NYC] })], [clean('listing'), clean('listing')]);
    check('so is one never stored, by the side it says itself: its line is kept without a name', await inDev([], Object.assign({}, theirs, { fields: { 'Deal Side': 'Buy Side' } }), true, { readProjects: [NYC] }), clean('dev'));
    {
      const db = fakeDb({ dev_projects: [dev0], asana_tasks: [line('z', 'z', { ignored: true })] });
      await go(db, [], {}, site([own, Object.assign({}, step('b', 'TCO', { dueOn: '2027-05-01' }), { fields: { 'Deal Side': 'List Side' } })], null, false));
      check('a task of our own side there stays a step', [(C(db, 'b') || {}).kind, ((db.T.dev_projects[0].overview || {}).asanaOpen || {}).tco], ['dev', '2027-05-01']);
    }

    {   // met first with no side said, so stored as a step; then its side is known
      const was = Object.assign({}, dev0, { milestones: { tco: { done: true, on: '2026-12-01', source: 'Asana', auto: true, evidence: 'g9', asanaGid: 'g9', note: 'Asana: 30 Lot Rd, ' + PERSON + ' TCO' } },
        next_milestone: { key: 'tco', name: PERSON + ' TCO', dueOn: '2026-12-24' }, schedule: { tasks: [row('g9', PERSON + ' TCO', null, '2026-12-01')] },
        match: { list: [{ key: 'M12:g9', code: 'M12', text: "'" + PERSON + " walk' was due", values: {}, since: '2026-12-01' }], dismissed: {} } });
      const after = async full => { const db = fakeDb({ dev_projects: [was], asana_tasks: [line('z', 'z', { ignored: true }), line('g9', PERSON + ' TCO', { kind: 'dev', project_gid: DEVP, dev_project_id: 'd1', fields: {} })] });
        const s = site([Object.assign({}, theirs, { fields: { 'Deal Side': 'Buy Side' } })], plan.slice(1), full); s.run.readProjects = [NYC]; await go(db, [], {}, s); const d = db.T.dev_projects[0];
        return [[d.milestones, d.next_milestone, d.schedule, d.overview, (d.match || {}).list, db.T.changes, db.T.asana_tasks].map(x => JSON.stringify(x || null).indexOf(PERSON)), d.schedule.tasks.length, !!(d.milestones || {}).tco, C(db, 'g9').name]; };
      const none = [[-1, -1, -1, -1, -1, -1, -1], 0, false, 'Asana task g9'];
      check('a task found to be a client\'s leaves the development, its stored line and the log without its name, though it was the only step', [await after(false), await after(true)], [none, none]);
    }

    {   // the same task in a loose-task project as well, which carries no side; then its development's project can't be read; then its side is put right
      const bt = task('b1', '30 Lot Rd ' + PERSON + ' renderings', { projectGid: DEVP, fields: { 'Deal Side': 'Buy Side' } }), sub = task('b2', '30 Lot Rd ' + PERSON + ' floor plan', { projectGid: DEVP, parentGid: 'b1' });
      const done = { completed: true, completedAt: '2026-12-02T15:00:00.000Z' }, loose = [bt, sub].map(t => task(t.gid, t.name, Object.assign({ projectGid: 'LOOSE' }, done))), dv = tasks => [{ project: { gid: DEVP, name: '30 Lot Rd' }, tasks }], pour = task('s1', 'Pour slab', { projectGid: DEVP });
      const told = db => [db.T.dev_projects, db.T.changes, db.T.asana_tasks].map(x => JSON.stringify(x).indexOf(PERSON));
      for (const old of [[]].concat(['dev', 'loose'].map(kind => [bt, sub].map(t => line(t.gid, t.name, { kind, project_gid: DEVP, dev_project_id: 'd1', fields: {} }))))) for (const full of [true, false]) {
        const db = fakeDb({ dev_projects: [Object.assign({}, dev0)], asana_tasks: [line('z', 'z', { ignored: true })].concat(old.map(x => Object.assign({}, x))) }), seen = [];
        await go(db, [], {}, { run: { full, devs: dv([bt, sub, pour]), loose } }); seen.push(told(db));
        await go(db, [], {}, { run: { full, devs: [], loose } }); seen.push(told(db));
        check('a client\'s task in a development and a loose project, ' + (old.length ? 'stored before as ' + old[0].kind : 'new') + (full ? ', full read' : ', half-hourly read') + ': its name is nowhere', seen, seen.map(() => [-1, -1, -1]));
        await go(db, [], {}, { run: { full, devs: dv([Object.assign({}, bt, { fields: { 'Deal Side': 'List Side' } }), sub, pour]), loose } });
        check('and once its side is put right it is a step again', [C(db, 'b1').kind, C(db, 'b1').name === bt.name], ['dev', true]);
      }
    }

    {   // only in a loose-task project, and it says its side itself
      const l = side => Object.assign(task('b1', '30 Lot Rd ' + PERSON + ' renderings', { projectGid: 'LOOSE', completed: true, completedAt: '2026-12-02T15:00:00.000Z' }), side ? { side } : {});
      const go3 = async (side, old) => { const db = fakeDb({ dev_projects: [Object.assign({}, dev0)], asana_tasks: [line('z', 'z', { ignored: true })].concat(old) }), run = { devs: [{ project: { gid: DEVP, name: '30 Lot Rd' }, tasks: [task('s1', 'Pour slab', { projectGid: DEVP })] }], loose: [l(side)] };
        for (const full of [true, false, true]) await go(db, [], {}, { run: Object.assign({ full }, run) });
        return [JSON.stringify([db.T.dev_projects, db.T.changes, db.T.asana_tasks]).indexOf(PERSON) === -1, C(db, 'b1').name === 'Asana task b1', C(db, 'b1').dev_project_id]; };
      const was = [line('b1', l().name, { kind: 'loose', project_gid: 'LOOSE', dev_project_id: 'd1', fields: {} })];
      for (const side of ['Buy Side', 'Tenant']) check('a ' + side + ' task in a loose project alone is stored without its name, new or stored before', [await go3(side, []), await go3(side, was)], [[true, true, null], [true, true, null]]);
      for (const side of ['List Side', '']) { const db = fakeDb({ dev_projects: [Object.assign({}, dev0)], asana_tasks: [line('z', 'z', { ignored: true })] });
        for (const s of ['Buy Side', side]) await go(db, [], {}, { run: { full: false, devs: [{ project: { gid: DEVP, name: '30 Lot Rd' }, tasks: [task('s1', 'Pour slab', { projectGid: DEVP })] }], loose: [l(s)] } });
        check('put right (' + (side || 'its side taken off') + '), it is a loose task again', [C(db, 'b1').name, C(db, 'b1').dev_project_id], [l().name, 'd1']); }
      check('one of our side, or with no side, is a loose task as before', [await go3('List Side', []), await go3('', [])], [[false, false, 'd1'], [false, false, 'd1']]);
    }

    const flip = async (between, o) => { const from = '7 Made Up Rd (' + PERSON + ')', p = listing('p1', 'g1', '7 Made Up Rd', '', { label: from, asana: { gid: 'g1', name: from, projectGid: NJ, checklist: [], fields: { 'Deal Side': 'Buy Side' } } });
      const db = fakeDb({ properties: [p], asana_tasks: [line('g1', from, { property_id: 'p1' })] });
      if (between) await go(db, [task('g1', from)], {});
      await go(db, [task('g1', '7 Made Up Rd')], {}); await go(db, [task('g1', '9 Made Up Rd')], {});
      return [JSON.stringify(db.T.changes).indexOf(PERSON) === -1, db.T.changes.filter(x => x.field === 'label').map(x => [x.old_value, x.new_value]), 'wasTheirs' in P(db, 'p1').asana]; };
    const flipped = [true, [[null, '7 Made Up Rd'], ['7 Made Up Rd', '9 Made Up Rd']], false];
    check('a listing whose side is put right, in the same read as its name or before: the old name is not logged, the next rename is in full', [await flip(false), await flip(true)], [flipped, flipped]);

    const renamed = async (side, from, to) => { const p = listing('p1', 'g1', '7 Made Up Rd', '', { label: from, place_id: null });
      const db = fakeDb({ properties: [p], asana_tasks: [line('g1', from, { property_id: 'p1' })] });
      await go(db, [task('g1', to, { fields: { 'Deal Side': side } })], {}); const c = db.T.changes.filter(x => x.property_id === 'p1' && ['label', 'address', 'unit'].indexOf(x.field) !== -1);
      return [JSON.stringify(db.T.changes).indexOf(PERSON) === -1, c.map(x => [x.field, x.old_value, x.new_value, x.note]), P(db, 'p1').label]; };
    check('a listing held by a client\'s task keeps its own name and address, and nothing is logged', [await renamed('Buy Side', '7 Made Up Rd', '7 Made Up Rd (' + PERSON + ')'), await renamed('Tenant', '7 Made Up Rd (' + PERSON + ')', '9 Made Up Rd')],
      [[true, [], '7 Made Up Rd'], [true, [], '7 Made Up Rd (' + PERSON + ')']]);
    check('our own listing\'s rename is logged in full, as before', await renamed('List Side', '7 Made Up Rd', '9 Made Up Rd'), [true, [['address', '7 Made Up Rd', '9 Made Up Rd', 'Renamed in Asana'], ['label', '7 Made Up Rd', '9 Made Up Rd', null]], '9 Made Up Rd']);
  }
  /* ---------- "Fix the address": the ask that renamed the task is used once, with the address (address-fix.js) ---------- */
  {
    const AF = require('../assets/js/address-fix.js'), from = '7 Made Up - 2', NOW_ = Date.now(), ago = m => new Date(NOW_ - m * 60000).toISOString();
    const row = (to, o) => { const [address, unit] = to; return Object.assign({ id: 'w1', property_id: 'p1', task_gid: 'g1', field: 'name', status: 'done', error: null, asked_at: ago(6), done_at: ago(5), value: AF.valueOf({ kind: 'sale', asana: { name: from } }, address, unit) }, o); };
    const world = (asks, o) => fakeDb({ properties: [listing('p1', 'g1', '7 Made Up', '2', Object.assign({ units: ['2'] }, o))], asana_tasks: [line('g1', from, { property_id: 'p1' })], asana_writes: asks,
      places: [{ id: 'pl-p1', slug: 'pl', key: '7 made up|2', address: '7 Made Up', label: from, market: 'NJ' }] });
    const at = { now: new Date(NOW_).toISOString() }, is = db => { const p = P(db, 'p1'); return [p.label, p.core.address, p.core.unit || null, p.units, p.asana.nameAsk || null]; };
    const one = async (db, name, t) => { await go(db, [task('g1', name, t)], {}, at); return is(db); };

    let db = world([row(['7 Made Up Rd', '2'])]);
    check('a street type added from the page reaches the address and the place', [await one(db, '7 Made Up Rd - 2'), db.T.places.map(x => x.address)], [['7 Made Up Rd - 2', '7 Made Up Rd', '2', ['2'], 'w1'], ['7 Made Up Rd']]);
    db = world([row(['7 Made Up', ''])]);
    check('a unit taken away goes from the address, the units and the place; the log says so', [await one(db, '7 Made Up'), db.T.places.map(x => x.key !== '7 made up|2'), db.T.changes.filter(c => c.field === 'unit').map(c => [c.old_value, c.new_value])], [['7 Made Up', '7 Made Up', null, [], 'w1'], [true], [['2', null]]]);
    const n = db.T.changes.length, v = P(db, 'p1').version; await one(db, '7 Made Up');
    check('read again: nothing more, and the ask stays used', [db.T.changes.length - n, P(db, 'p1').version - v, is(db)[4]], [0, 0, 'w1']);
    P(db, 'p1').core.unit = '5'; check('used once: a unit put there since is not taken away again', (await one(db, '7 Made Up'))[2], '5');
    check('still being sent, or no answer: used too', [(await one(world([row(['7 Made Up', ''], { status: 'working', done_at: null })]), '7 Made Up'))[2], (await one(world([row(['7 Made Up', ''], { status: 'failed', error: AF.SAY.maybe })]), '7 Made Up'))[2]], [null, null]);
    check('by hand, refused, waiting, a day old, another listing\'s, or renamed since: today\'s rules, no unit taken away', await Promise.all([[], [row(['7 Made Up', ''], { status: 'failed', error: AF.SAY.taken })], [row(['7 Made Up', ''], { status: 'waiting', done_at: null })],
      [row(['7 Made Up', ''], { done_at: ago(1500) })], [row(['7 Made Up', ''], { property_id: 'p2' })], [row(['7 Made Up Rd', ''])]].map(async a => (x => [x[2], x[4]])(await one(world(a), '7 Made Up')))), Array(6).fill(['2', null]));
    check('the newest ask is the one', (await one(world([row(['7 Made Up', ''], { id: 'w2', asked_at: ago(3), done_at: ago(2) }), row(['7 Made Up Rd', '2'])]), '7 Made Up'))[4], 'w2');
    db = world([row(['7 Made Up', ''])]); await one(db, '7 Made Up'); await one(db, '7 Made Up', { section: 'Graveyard', fields: { 'Listing Status': 'Graveyard' } }); check('kept whatever the section', is(db)[4], 'w1');
    db = world([row(['7 Made Up', ''])]); const up = db.update; let lose = 1;
    db.update = async (t, m, x, o) => { if (t === 'properties' && lose) { lose--; const r = P(db, 'p1'); r.version++; r.core.beds = 3; throw Object.assign(new Error('someone else'), { name: 'ConflictError' }); } return up(t, m, x, o); };
    check('someone saved the listing meanwhile: read again and taken at once, their change kept', [await one(db, '7 Made Up'), P(db, 'p1').core.beds], [['7 Made Up', '7 Made Up', null, [], 'w1'], 3]);
    db = world([row(['7 Made Up', ''])]); const up2 = db.update; lose = 2;
    db.update = async (t, m, x, o) => { if (t === 'properties' && lose) { lose--; throw Object.assign(new Error('someone else'), { name: 'ConflictError' }); } return up2(t, m, x, o); };
    { const d2 = world([row(['7 Made Up', ''])]), u3 = d2.update; let l3 = 1;
      d2.update = async (t, m, x, o) => { if (t === 'properties' && l3) { l3--; P(d2, 'p1').version++; P(d2, 'p1').asana_gid = '999'; throw Object.assign(new Error('relinked'), { name: 'ConflictError' }); } return u3(t, m, x, o); };
      const was = JSON.stringify(P(d2, 'p1').core); await one(d2, '7 Made Up');
      check('pointed at another task meanwhile: the old task writes nothing on it', [P(d2, 'p1').asana_gid, JSON.stringify(P(d2, 'p1').core) === was], ['999', true]); }
    const first = await one(db, '7 Made Up'); check('twice: neither is taken; the next read takes both', [[first[2], first[4]], (x => [x[2], x[4]])(await one(db, '7 Made Up'))], [['2', null], [null, 'w1']]);
  }
  /* ================= a client's name never reaches a listing, a place, the log or the run's record (0091) ================= */
  {
    const NAME = 'Sample Client', has = db => JSON.stringify([db.T.properties, db.T.pitches, db.T.places, db.T.buildings, db.T.dev_projects, db.T.changes, db.T.sync_runs]).indexOf(NAME) !== -1;
    const dev = { id: 'd1', slug: '30-lot-rd', label: '30 Lot Rd', market: 'NJ', milestones: {} }, lot = { id: 'pl-d', slug: 'pl-d', key: 'NJ|30 lot|', address: '30 Lot Rd', town: null, market: 'NJ', dev_project_id: 'd1' };
    const seed = (o) => fakeDb(Object.assign({ dev_projects: [dev], places: [lot], asana_tasks: [line('z', 'z', { ignored: true })], buy_side_answers: [] }, o));
    const buy = (side, status, name) => task('b1', name || '30 Lot Rd (' + NAME + ')', { fields: { 'Deal Side': side, 'Listing Status': status || 'Active' } });
    const half = { run: { full: false } };
    // by its street alone, whatever its side, its stage or how it is read
    for (const side of ['Buy Side', 'Buy (Direct)', 'Tenant', null]) for (const status of ['In Prep to List', 'Active', 'Accepted Offer', 'In Contract', 'Complete', 'Lead']) {
      const db = seed(); for (const o of [{}, half, {}]) await go(db, [buy(side, status)], {}, o);
      check('a street of ours makes no listing: ' + side + ', ' + status, [db.T.properties.length, db.T.places.length, has(db)], [0, 1, false]);
    }
    { const db = seed({ asana_tasks: [line('t1', '44 Made Up Rd', { section: 'TJ New Dev' })], places: [] }); const r = await go(db, [buy('Buy Side', 'Active', '44 Made Up rd (' + NAME + ')')], {}, half);
      check('nor does the street of a TJ New Dev listing: it is asked about, by our street', [db.T.properties.length, has(db), r.out.unlinked.filter(u => u.gid === 'b1').map(u => [u.name, u.why, u.at])], [0, false, [[null, 'ours or a client', '44 Made Up Rd']]]); }
    { const db = seed(), ask = async o => { await go(db, o ? [] : [buy('Buy Side')], {}, o); return db.T.sync_runs[db.T.sync_runs.length - 1].totals.unlinked; };
      const q = [{ gid: 'b1', name: null, why: 'ours or a client', market: 'NJ', at: '30 Lot Rd' }];
      check('the question stays until it is answered, and its record holds no name', [await ask(), await ask(half), has(db)], [q, q, false]);
      db.T.buy_side_answers = [{ task_gid: 'b1', ours: false }];
      check('a client\'s: the question goes, and no listing is made', [await ask(), await ask(half), db.T.properties.length], [[], [], 0]);
      db.T.buy_side_answers = [{ task_gid: 'b1', ours: true }]; await go(db, [buy('Buy Side', 'Active', '30 Lot Rd')], {}, half);
      check('ours: a purchase, at the next read', db.T.properties.map(p => [p.side, p.label, p.asana_gid, p.dev_project_id]), [['buy', '30 Lot Rd', 'b1', 'd1']]);
      await go(db, [task('b1', '30 Lot Rd', { fields: { 'Deal Side': 'Buy Side', 'Listing Status': 'In Contract' } })], {}, half); check('...and it follows Asana from then on', db.T.properties[0].stage, 'In contract'); }
    for (const TJ of [false, true]) {
      const t = () => Object.assign(buy('Buy Side', 'Complete'), TJ ? { history: [{ at: '2026-03-30T12:00:00Z', type: 'section', from: 'TJ New Dev', to: 'In Contract' }] } : {});
      const db = seed(TJ ? { places: [], dev_projects: [] } : {}), q = [{ gid: 'b1', name: null, why: 'ours or a client', market: 'NJ', at: TJ ? undefined : '30 Lot Rd', done: true }], run = async o => { await go(db, [t()], {}, o); return db.T.sync_runs[db.T.sync_runs.length - 1].totals.unlinked; };
      check('a finished purchase ' + (TJ ? 'that was in TJ New Dev' : 'at our address') + ': asked, with no name and no listing', [await run(), await run(half), db.T.properties.length, has(db)], [q, q, 0, false]);
      for (const ours of [true, false]) { db.T.buy_side_answers = [{ task_gid: 'b1', ours }]; check('...answered ' + ours + ': it goes, and still makes no listing', [await run(), await run(half), db.T.properties.length, has(db)], [[], [], 0, false]); }
    }
    for (const [what, more] of [['deleted in Asana', { section: 'Gone from Asana', ignored: true }], ['marked a duplicate', { name: '[Duplicate] 30 Lot Rd', property_id: 'px' }], ['set aside, then deleted: not seen since the last full read', { ignored: true, last_seen: '2026-05-01T10:00:00Z' }]]) {
      const db = seed({ sync_runs: [{ id: 'f', kind: 'asana', ok: true, started_at: '2026-06-01T10:00:00Z', totals: { full: true } }], properties: [listing('px', 's1', '77 Elsewhere St', '', {})], asana_tasks: [line('s1', '30 Lot Rd', Object.assign({ section: 'Active', fields: { 'Deal Side': 'List Side', 'Listing Status': 'Active' } }, more))] });
      await go(db, [buy('Buy Side', 'In Contract')], {}, half);
      check('our own task there is ' + what + ': it says nothing about who sold it, so it is asked', db.T.sync_runs[db.T.sync_runs.length - 1].totals.unlinked.filter(u => u.gid === 'b1').map(u => u.at), ['30 Lot Rd']);
      if (/set aside/.test(what)) { await go(db, [buy('Buy Side', 'In Contract')], {}, { run: { full: true } }); check('...and by a full read without it', db.T.sync_runs[db.T.sync_runs.length - 1].totals.unlinked.filter(u => u.gid === 'b1').length, 1); }
    }
    for (const [side, status] of [['Tenant', 'Active'], ['Buy (Direct)', 'Active'], ['Buy Side', 'Complete']]) { const db = seed({ buy_side_answers: [{ task_gid: 'b1', ours: true }] }); await go(db, [buy(side, status)], {}); check('an answer makes no listing of a ' + side + ' task, ' + status, [db.T.properties.length, has(db)], [0, false]); }
    { const db = seed({ buy_side_answers: [{ task_gid: 'b1', ours: true }] }); await go(db, [buy('Buy Side', 'Active', '99 Elsewhere Rd (' + NAME + ')')], {}); check('...nor of one at no street of ours', [db.T.properties.length, has(db)], [0, false]); }
    { const db = seed(), sel = db.select; db.select = async (t, ...a) => { if (t === 'buy_side_answers') throw new Error('not there yet'); return sel(t, ...a); }; await go(db, [buy('Buy Side')], {}); const sr = db.T.sync_runs[0]; check('the answers can\'t be read: nothing is ours, nobody is asked, and the run says so', [db.T.properties.length, has(db), sr.totals.unlinked, sr.ok, (sr.errors || []).map(e => e.what + ': ' + e.detail)], [0, false, [], true, ['warning: What was answered about Buy Side tasks couldn\'t be read, so each was taken for a client\'s and nothing was changed for it.']]); }
    // and a development keeps what it has: a task on its street nobody can place is not read as its land
    { const site = async bad => { const db = seed({ dev_projects: [Object.assign({}, dev, { asana_project_gid: 'proj1' })] }), sel = db.select, was = JSON.stringify(db.T.dev_projects[0]);
        if (bad) db.select = async (t, ...a) => { if (t === 'buy_side_answers') throw new Error('down'); return sel(t, ...a); };
        await go(db, [buy('Buy Side', 'Complete', '30 Lot Rd')], {}, { run: { full: true, devs: [{ project: { gid: 'proj1', name: '30 Lot Rd' }, tasks: [task('s1', 'Pour slab', { projectGid: 'proj1' })] }] } });
        return JSON.stringify(db.T.dev_projects[0]) === was; };
      check('the answers can\'t be read: the development is as it was; read, it follows Asana', [await site(true), await site(false)], [true, false]); }
    check('our side still makes a listing, as before', await (async () => { const o = []; for (const s of ['List Side', 'List (Direct)', 'Direct', 'Both Sides', 'Landlord']) { const db = seed({ dev_projects: [], places: [] }); await go(db, [task('n1', '5 New Rd', { fields: { 'Deal Side': s } })], {}); o.push(db.T.properties.map(p => p.label).join()); } return o; })(), Array(5).fill('5 New Rd'));

    // behind a listing: linked by hand, or its Deal Side changed since
    for (const side of ['Buy Side', 'Buy (Direct)', 'Tenant']) for (const how of ['its own task', 'another task', 'never read']) {
      const p = listing('p1', how === 'another task' ? 'g0' : 'b1', '9 Made Up Rd', '2'); p.asana_gid = 'b1'; if (how === 'never read') p.asana = null;
      const db = seed({ properties: [p], asana_tasks: [line('z', 'z', { ignored: true }), line('b1', 'Asana', { property_id: 'p1', ignored: true })] }), was = JSON.stringify([P(db, 'p1').label, P(db, 'p1').core, P(db, 'p1').stage, P(db, 'p1').asana]);
      for (const o of [{}, half]) await go(db, [buy(side, 'In Contract')], {}, o);
      const kept = db.T.sync_runs[db.T.sync_runs.length - 1].totals.unlinked;
      check('a listing held by a ' + side + ' task (' + how + ') takes nothing from it, and says so', [JSON.stringify([P(db, 'p1').label, P(db, 'p1').core, P(db, 'p1').stage, P(db, 'p1').asana]) === was, has(db), kept], [true, false, [{ gid: 'b1', name: null, why: 'not our side', market: 'NJ', propertyId: 'p1' }]]);
      await go(db, [task('b1', '9 Made Up Rd - 2', { fields: { 'Listing Status': 'In Contract' } })], {}, half);
      check('...and follows again once its Deal Side is ours', [P(db, 'p1').stage, db.T.sync_runs[db.T.sync_runs.length - 1].totals.unlinked], ['In contract', []]);
    }
    { const p = listing('p1', 'b1', '30 Lot Rd', '', { side: 'buy', stage: 'Sold', asana: { gid: 'b1', name: '30 Lot Rd', projectGid: NJ, checklist: [], fields: { 'Deal Side': 'Buy Side' } } }), db = seed({ properties: [p] });
      await go(db, [buy('Buy Side', 'In Contract', '30 Lot Rd')], {}); const a = P(db, 'p1').stage; await go(db, [buy('Buy Side', 'Complete', '30 Lot Rd')], {});
      check('our own purchase from before the question follows Asana as it did, unasked', [a, P(db, 'p1').stage, db.T.sync_runs[1].totals.unlinked], ['In contract', 'Sold', []]);
      await go(db, [buy('Tenant', 'Active')], {}); check('...but not once its task is a tenant\'s', [P(db, 'p1').label, has(db)], ['30 Lot Rd', false]); }
    { const p = listing('p1', 'b1', '30 Lot Rd', '', { side: 'buy', asana: null }); const held = async (ans) => { const db = seed({ properties: [p], buy_side_answers: ans }); await go(db, [buy('Buy Side', 'In Contract', '30 Lot Rd')], {}); return P(db, 'p1').stage; };
      check('a purchase pointed at another task reads it only once that one is ours', [await held([]), await held([{ task_gid: 'b1', ours: true }])], ['Live', 'In contract']); }
    { const db = seed({ pitches: [{ id: 'q1', slug: 'q1', label: '9 Made Up Rd', market: 'NJ', outcome: 'open', asana_gid: 'b1' }] }); for (const st of ['Lead', 'Active']) await go(db, [buy('Buy Side', st)], {}); check('a pitch held by one takes nothing either', [db.T.pitches[0].label, db.T.properties.length, has(db)], ['9 Made Up Rd', 0, false]); }
    { const db = seed({ properties: [listing('p1', 'b1', '9 Made Up Rd', '2')] }); await go(db, [buy(null, 'In Contract')], {});
      check('Deal Side emptied: it takes nothing, its steps too, and Errors says so', [P(db, 'p1').stage, P(db, 'p1').label, has(db), db.T.sync_runs[0].totals.unlinked.map(u => [u.why, u.name])], ['Live', '9 Made Up Rd - 2', false, [['not our side', null]]]);
      const t = buy(null, 'In Contract'); delete t.fields['Deal Side']; await go(db, [t], {}); check('a read without the Deal Side field at all: the stage follows, a changed name waits', [P(db, 'p1').stage, P(db, 'p1').label, P(db, 'p1').asana.name, has(db)], ['In contract', '9 Made Up Rd - 2', '9 Made Up Rd - 2', false]);
      await go(db, [task('b1', '9 Made Up Rd - 3', { fields: { 'Listing Status': 'In Contract' } })], {}); check('...until it is filled in', P(db, 'p1').label, '9 Made Up Rd - 3'); }

    { const was = async o => { const db = seed({ properties: [listing('p1', 'b1', '9 Made Up Rd', '2', o)] }); await go(db, [buy('Buy Side')], {}); return [P(db, 'p1').label, db.T.sync_runs[0].totals.unlinked.length, has(db)]; };
      check('one sold, rented or archived has nothing to update, so no line; off the market it has one', [await was({ stage: 'Sold' }), await was({ stage: 'Rented' }), await was({ stage: 'Archived', stage_source: 'Matt' }), await was({ stage: 'Off market' })], [0, 0, 0, 1].map(n => ['9 Made Up Rd - 2', n, false])); }
    { const p = listing('p1', 'b1', '30 Lot Rd', '', { side: 'buy', asana: { gid: 'b1', name: '30 Lot Rd', projectGid: NJ, checklist: [], fields: { 'Deal Side': 'Buy Side' } } }), db = seed({ properties: [p] });
      await go(db, [buy(null, 'In Contract', '30 Lot Rd')], {}); check('our own purchase with its Deal Side emptied follows as it did', P(db, 'p1').stage, 'In contract'); }

    // the half-hourly read asks for a task just answered, and for a listing just pointed at another
    { const { relinked } = require('../helper/asana-sync.js'), rows = [{ asana_gid: '5', was: '5' }, { asana_gid: '6', was: '4' }], c = ans => ({ select: async t => (t === 'properties' ? rows : ans()) });
      check('answered ours and not a listing yet: read at the next update', [await relinked(c(async () => [{ task_gid: '5' }, { task_gid: '7' }])), await (async () => { const w = []; return [await relinked(c(async () => { throw new Error('no table'); }), w), w.length]; })()], [['6', '7'], [['6'], 1]]); }
  }
  /* ================= a price emptied in Asana goes here too ================= */
  {
    const CUR = '💵 Current Price', ORI = '💵 Original Price', f = (c, o) => ({ fields: { [CUR]: c, [ORI]: o } });
    const row = (price, by, source, snap, x) => listing('p1', 'g1', '1 Test St', '1A', { core: { address: '1 Test St', unit: '1A', price, facts: { price: { value: price, source, bySource: by } } },
      asana: Object.assign({ gid: 'g1', name: '1 Test St - 1A', projectGid: NJ, checklist: [], fields: snap }, x || {}) });
    const after = async (r, t) => { const db = fakeDb({ properties: [r], asana_tasks: [line('g1', '1 Test St - 1A', { property_id: 'p1' })] }); await go(db, [task('g1', '1 Test St - 1A', t)]);
      const c = P(db, 'p1').core; return [c.price === undefined ? null : c.price, ((c.facts || {}).price || {}).source || null, db.T.changes.filter(x => x.field === 'price').map(x => [x.old_value, x.new_value, x.note])]; };
    const held = { [CUR]: 500, [ORI]: null }, none = { [CUR]: null, [ORI]: null }, gone = [null, null, [[500, null, 'Emptied in Asana']]];
    check('emptied since the last read: no price left, and the log says why', await after(row(500, { Asana: 500 }, 'Asana', held), f(null, null)), gone);
    check('0 is empty too', await after(row(500, { Asana: 500 }, 'Asana', held), f(0, 0)), gone);
    check('set from the listing\'s page and emptied in Asana before any read', await after(row(500, { Asana: 500 }, 'Asana', none, { priceAsk: { field: 'original', to: 500 } }), f(null, null)), gone);
    check('Elliman\'s price shows instead when it has one', await after(row(500, { Asana: 500, DE: 480 }, 'Asana', held), f(null, null)), [480, 'DE', [[500, 480, 'Emptied in Asana']]]);
    { const r = row(500, { Asana: 500 }, 'Asana', held); r.core.price = 470; const g = await after(r, f(null, null)); check('one typed in a tool since the last read is the team\'s: it stays', g[0], 470); }
    check('a document\'s or an earlier tool\'s older price doesn\'t come back', [await after(row(500, { Asana: 500, legacy: 900 }, 'Asana', held), f(null, null)), await after(row(500, { Asana: 500, doc: 800 }, 'Asana', held), f(null, null))], [gone, gone]);
    check('Elliman\'s own, or one the team typed, stays', [await after(row(480, { Asana: 500, DE: 480 }, 'DE', held), f(null, null)), await after(row(470, { Asana: 500, Matt: 470 }, 'Matt', held), f(null, null))], [[480, 'DE', []], [470, 'Matt', []]]);
    check('Current emptied with an Original left: that one shows', (await after(row(500, { Asana: 500 }, 'Asana', { [CUR]: 500, [ORI]: 600 }), f(null, 600))).slice(0, 2), [600, 'Asana']);
    check('never held by this task, a field the read left out, or another task behind the listing: it stays', [await after(row(500, { Asana: 500 }, 'Asana', none), f(null, null)), await after(row(500, { Asana: 500 }, 'Asana', held), {}),
      await after(row(500, { Asana: 500 }, 'Asana', held, { gid: 'g0' }), f(null, null))].map(x => x[0]), [500, 500, 500]);
    const db = fakeDb({ properties: [row(500, { Asana: 500 }, 'Asana', { [CUR]: null, [ORI]: 500 })], asana_tasks: [line('g1', '1 Test St - 1A', { property_id: 'p1' })] }); P(db, 'p1').core.originalPrice = 500; P(db, 'p1').core.facts.originalPrice = { value: 500, source: 'Asana', bySource: { Asana: 500 } };
    for (const i of [1, 2]) await go(db, [task('g1', '1 Test St - 1A', f(null, null))]);
    check('the original price goes with it, once', ['price' in P(db, 'p1').core, 'originalPrice' in P(db, 'p1').core, db.T.changes.filter(x => /rice$/.test(x.field)).length], [false, false, 2]);
  }
  /* NEXT */
  console.log(pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('FAIL (threw) ' + (e && e.stack || e)); process.exit(1); });
