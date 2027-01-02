/* ============================================================
   A house lost and listed again: its development opens the new listing by itself only when that is certain, and the new listing's page and
   Errors ask when it isn't (helper/asana/house-again.js, M29 in assets/js/match-check.js). Made-up addresses, an in-memory database, nothing real.

     node scripts/run-tests.js test-house-again.js
   ============================================================ */
'use strict';

process.env.GVC_HELPER_HOME = require('fs').mkdtempSync(require('path').join(require('os').tmpdir(), 'gvc-house-again-'));
const { applyRun } = require('../helper/asana/apply.js');
const { fits } = require('../helper/asana/house-again.js');
const M = require('../assets/js/match-check.js');

let pass = 0;
const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}
const NOW = '2026-12-21T12:00:00Z', NJ = 'proj-nj', copy = x => JSON.parse(JSON.stringify(x));
const TABLES = ['properties', 'asana_writes', 'pitches', 'dev_projects', 'changes', 'sync_runs', 'asana_tasks', 'asana_people', 'de_listings', 'places', 'buildings', 'buy_side_answers', 'source_findings', 'members'];
const MEMBERS = [{ user_id: 'app', role: 'helper' }, { user_id: 'u1', role: 'owner' }, { user_id: 'u2', role: 'ops' }];
function fakeDb(seed, o) {
  const T = {}; let n = 0;
  TABLES.forEach(t => { T[t] = (seed[t] || []).map(r => Object.assign({ version: 1 }, copy(r))); });
  const hit = (r, m) => Object.keys(m || {}).every(k => String(r[k]) === String(m[k]));
  return { T, ready: () => true,
    select: async (t, m) => { if (o && o.noLog && t === 'changes' && m && m.field === 'house_listing_id') throw new Error('down'); return T[t].filter(r => hit(r, m)).map(copy); },
    insert: async (t, rows) => [].concat(rows).map(r => { const x = Object.assign({ id: t + '-' + (++n), version: 1 }, t === 'changes' ? { user_id: 'app' } : {}, copy(r)); T[t].push(x); return copy(x); }),   // the database stamps each line with who is signed in
    upsert: async (t, rows, key) => [].concat(rows).map(r => { const h = T[t].find(x => x[key] === r[key]); if (h) Object.assign(h, copy(r)); else T[t].push(copy(r)); return copy(r); }),
    update: async (t, m, patch) => { if (o && o.clash && t === 'dev_projects' && patch.house_listing_id) throw Object.assign(new Error('changed'), { name: 'ConflictError' }); return T[t].filter(r => hit(r, m)).map(r => { Object.assign(r, copy(patch)); r.version++; return copy(r); }); } };
}
const dev = o => Object.assign({ id: 'd1', slug: '9-sample-ct', label: '9 Sample Ct', market: 'NJ', status: 'active', archived_at: null, house_listing_id: 'h1', asana_project_gid: null, milestones: {}, overview: {}, asana_map: {},
  facts: { kind: 'sfh', address: '9 Sample Ct', town: 'Rumson', homes: 1 } }, o);
const house = (id, o) => Object.assign({ id, slug: id, label: '9 Sample Ct, Rumson', market: 'NJ', side: 'list', kind: 'sale', stage: 'Off market', stage_source: 'Asana', dev_project_id: 'd1', asana_gid: 'g-' + id,
  core: { address: '9 Sample Ct', unit: '', city: 'Rumson' }, milestones: {}, asana: { gid: 'g-' + id, name: '9 Sample Ct, Rumson', projectGid: NJ, checklist: [] } }, o);
const task = (gid, name, o) => Object.assign({ gid, name, projectGid: NJ, market: 'NJ', section: (o || {}).section || 'Active', permalink: null, assignee: null, completed: false, modifiedAt: NOW, history: [], subtasks: [],
  fields: Object.assign({ 'Deal Side': 'List Side', 'Listing Status': 'Active', 'Sale/Rent': 'For Sale', '📍 City/Hood': 'Rumson' }, (o || {}).fields) });
const link = o => Object.assign({ id: 'c1', dev_project_id: 'd1', field: 'house_listing_id', old_value: null, new_value: 'h1', source: 'Asana', asked_by: null, user_id: 'app', at: '2026-11-01T00:00:00Z' }, o);
async function sync(seed, tasks, o) {
  const db = fakeDb(Object.assign({ asana_tasks: [{ gid: 'z', kind: 'listing', project_gid: NJ, name: 'z', fields: {}, history: [], ignored: true }], members: MEMBERS }, seed), o);
  const run = list => applyRun({ client: db, run: { ok: true, full: false, kind: 'asana', listings: list || tasks, devs: [], loose: [], readProjects: [NJ] }, now: new Date(NOW), roster: [], initials: {} });
  const out = await run(), by = gid => db.T.properties.find(p => p.asana_gid === gid) || {};
  return { db, out, run, by, house: () => db.T.dev_projects[0].house_listing_id, asks: gid => ((by(gid).match || {}).list || []).filter(m => m.code === 'M29').map(m => m.text),
    logged: () => db.T.changes.filter(c => c.field === 'house_listing_id' && c.id !== 'c1' && c.id !== 'c2').map(c => [c.old_value, c.new_value, c.note, c.source]) };
}
const NEW = [task('g-new', '9 Sample Ct, Rumson')];
const ONE = 'The development 9 Sample Ct still opens this house\'s earlier listing, which is off the market, archived or gone from Asana. If this is the same house, ask Matt to have it open this one.';
const TWO = 'The development 9 Sample Ct still opens this house\'s earlier listing, which is off the market, archived or gone from Asana. 2 newer listings could take its place. Tell Matt which one it should open.';

(async () => {
  let r = await sync({ dev_projects: [dev()], properties: [house('h1')], changes: [link()] }, NEW);
  const id = r.by('g-new').id;
  check('off the market, then listed again: the development opens the new one, and says why in the log', [!!id, r.house() === id, r.logged(), r.asks('g-new'), r.by('g-h1').stage],
    [true, true, [['h1', id, 'The house is listed again: its earlier listing is off the market', 'Asana']], [], 'Off market']);
  await r.run();
  check('read again: nothing new', [r.house() === id, r.logged().length, r.asks('g-new')], [true, 1, []]);
  // and the link it moved is its own, so the next time round it moves again
  Object.assign(r.db.T.properties.find(p => p.id === id), { stage: 'Archived' });
  r.db.T.properties.push(house('h3', { stage: 'Prep', version: 1 })); await r.run([]);
  check('lost a second time: it moves on again', [r.house(), r.logged().length], ['h3', 2]);

  r = await sync({ dev_projects: [dev()], properties: [house('h1', { stage: 'Archived' })], changes: [link()] }, NEW);
  check('archived, then listed again: the same', [r.house() === r.by('g-new').id, r.logged().map(x => x[2])], [true, ['The house is listed again: its earlier listing is archived']]);

  r = await sync({ dev_projects: [dev()], properties: [house('h1')], changes: [link({ user_id: null })] }, NEW);
  check('a line from before accounts were kept: the sync\'s own too', r.house() === r.by('g-new').id, true);

  for (const back of [false, true]) {
    const two = [link({ new_value: 'h0' }), link({ id: 'c2', old_value: 'h0' })]; if (back) two.reverse();
    r = await sync({ dev_projects: [dev()], properties: [house('h1')], changes: two }, NEW);
    check('two lines of one read share its time: the one that names the link that stands counts, ' + (back ? 'last' : 'first') + ' written first', r.house() === r.by('g-new').id, true);
  }

  for (const [name, log] of [['chosen by Matt', [link({ source: 'Matt', asked_by: 'Matt' })]], ['saved by a person on the site', [link({ source: 'Workspace', user_id: 'u1' })]], ['a person asked for through the sync', [link({ asked_by: 'Matt' })]], ['saved under a person\'s sign-in', [link({ user_id: 'u1' })]], ['saved under an ops manager\'s', [link({ user_id: 'u2' })]], ['saved under an account that isn\'t there any more', [link({ user_id: 'gone' })]], ['whose maker isn\'t on record', []],
    ['the sync\'s once, then a person\'s', [link({ new_value: 'h0' }), link({ id: 'c2', source: 'Matt', at: '2026-11-05T00:00:00Z' })]], ['not the one the log last says', [link({ new_value: 'h0' })]]]) {
    r = await sync({ dev_projects: [dev()], properties: [house('h1')], changes: log }, NEW);
    check('a link ' + name + ' stays, and Errors asks', [r.house(), r.logged(), r.asks('g-new')], ['h1', [], [ONE]]);
  }
  r = await sync({ dev_projects: [dev()], properties: [house('h1')], changes: [link()] }, NEW, { noLog: true });
  check('who made the link can\'t be read: it stays, asks, and the run says so', [r.house(), r.asks('g-new'), r.out.errors.filter(e => /listed again/.test(e.detail)).map(e => e.what)], ['h1', [ONE], ['warning']]);

  r = await sync({ dev_projects: [dev()], properties: [house('h1'), house('h2', { stage: 'Prep' }), house('h3', { stage: 'Live' })], changes: [link()] }, []);
  check('two could be it: neither is taken, and both ask', [r.house(), r.logged(), r.asks('g-h2'), r.asks('g-h3')], ['h1', [], [TWO], [TWO]]);

  r = await sync({ dev_projects: [dev()], properties: [house('h1'), house('h2', { stage: 'Live', dev_project_id: null })], changes: [link()] }, []);
  check('only one could be it, and the development hasn\'t joined it: it stays, and asks', [r.house(), r.logged(), r.asks('g-h2')], ['h1', [], [ONE]]);

  const BOTH = 'This may be a second open listing of one house: the development 9 Sample Ct opens the other. Tell Matt which one it should open, and whether both are needed.';
  for (const stage of ['Prep', 'Live', 'In contract', 'Sold', 'Rented']) {
    r = await sync({ dev_projects: [dev()], properties: [house('h1', { stage }), house('h2', { stage: 'Live' })], changes: [link()] }, []);
    check('the earlier listing is ' + stage + ': it stays, and two open at once is asked about', [r.house(), r.logged(), r.asks('g-h2').filter(x => !/shows twice/.test(x)), r.asks('g-h1')], ['h1', [], /Sold|Rented/.test(stage) ? [] : [BOTH], []]);
  }

  // a pitch is not a listing yet
  r = await sync({ dev_projects: [dev()], properties: [house('h1')], changes: [link()] }, [task('g-lead', '9 Sample Ct, Rumson', { section: 'Leads', fields: { 'Listing Status': '' } })]);
  check('pitched again: the development stays as it is, and nothing is asked', [r.by('g-lead').stage, r.house(), r.logged(), r.asks('g-lead')], ['Pitch', 'h1', [], []]);

  // the old listing back on the market after the move
  r = await sync({ dev_projects: [dev()], properties: [house('h1')], changes: [link()] }, NEW); const moved = r.by('g-new').id;
  await r.run([task('g-h1', '9 Sample Ct, Rumson')]);
  check('the earlier listing comes back: the link stays where it is, and the earlier one asks', [r.by('g-h1').stage, r.house() === moved, r.asks('g-h1')], ['Live', true, [BOTH]]);

  // the one it opens turns out to be a duplicate, or its task is deleted
  for (const gone of [{ gone: NOW }, { name: '[Duplicate] 9 Sample Ct, Rumson' }]) {
    r = await sync({ dev_projects: [dev()], properties: [house('h1', { stage: 'Live', asana: Object.assign({ gid: 'g-h1', name: '9 Sample Ct, Rumson', projectGid: NJ, checklist: [] }, gone) }), house('h2', { stage: 'Live' })], changes: [link()] }, []);
    check('the one it opens is ' + Object.keys(gone)[0] + ' in Asana: it moves to the real one', [r.house(), r.logged().map(x => x[2])], ['h2', ['The house is listed again: its earlier listing is gone from Asana']]);
  }

  // another save on the development gets in first
  r = await sync({ dev_projects: [dev()], properties: [house('h1'), house('h2', { stage: 'Live' })], changes: [link()] }, [], { clash: true });
  check('another save gets in first: it stays, and asks until the next read', [r.house(), r.logged(), r.asks('g-h2'), r.out.errors.map(e => e.what)], ['h1', [], [ONE], ['conflict']]);

  // two homes on the lot, and the house listing carries no number
  r = await sync({ dev_projects: [dev({ facts: { kind: 'sfh', homes: 2, address: '9 Sample Ct', town: 'Rumson' } })], properties: [house('h1')], changes: [link()] }, [task('g-one', '9 Sample Ct - House 1, Rumson')]);
  check('"House 1" takes the place of one with no number, and the earlier listing isn\'t called a second one', [r.house() === r.by('g-one').id, r.asks('g-h1'), r.asks('g-one')], [true, [], []]);

  /* ---------- what could be the same house ---------- */
  const f = (d, o, was) => fits(d, [house('h1', was), house('h2', Object.assign({ stage: 'Live' }, o))]).rows.map(x => [x.row.id, x.sure]);
  const core = (address, unit, city) => ({ core: { address, unit, city }, asana: { gid: 'g-h2', name: address, projectGid: NJ } });
  check('the same house, the street spelled another way', f(dev(), core('9 Sample Court', '', 'Rumson')), [['h2', true]]);
  check('another street, unit, town, kind or side is not', [core('11 Sample Ct', '', 'Rumson'), core('9 Sample Ct', 'B', 'Rumson'), core('9 Sample Ct', '', 'Brielle'), { kind: 'rental' }, { side: 'buy' }].map(o => f(dev(), o)), [[], [], [], [], []]);
  check('nor one that is over, whose task is gone or a duplicate, or another development\'s', [{ stage: 'Pitch' }, { stage: 'Sold' }, { stage: 'Off market' }, { stage: 'Archived' }, { asana: { name: 'x', gone: NOW } }, { asana: { name: '[Duplicate] 9 Sample Ct' } }, { dev_project_id: 'd2' }].map(o => f(dev(), o)), [[], [], [], [], [], [], []]);
  check('one the development hasn\'t joined is asked about, never taken', f(dev(), { dev_project_id: null }), [['h2', false]]);
  check('a finished or archived development, or one with no house listing, is left alone', [{ status: 'finished' }, { archived_at: NOW }, { house_listing_id: null }].map(o => f(dev(o), {})), [[], [], []]);
  check('a sold house whose task is gone is still sold: left alone', f(dev(), {}, { stage: 'Sold', asana: { name: '9 Sample Ct', gone: NOW } }), []);
  const two = { facts: { kind: 'sfh', address: '9 Sample Ct', town: 'Rumson', homes: 2 } }, h = u => core('9 Sample Ct', u, 'Rumson');
  check('two homes on the lot: House 1 for House 1, never House 2, and no number is a question', [f(dev(two), h('House 1'), h('House 1')), f(dev(two), h('1'), h('House 1')), f(dev(two), h('House 2'), h('House 1')), f(dev(two), h(''), h(''))],
    [[['h2', true]], [['h2', true]], [], [['h2', false]]]);
  check('two homes, and the house listing has no number: it is house 1, so "House 1" is it, and "House 2" is not', [f(dev(two), h('House 1'), h('')), f(dev(two), h('House 2'), h(''))], [[['h2', true]], []]);
  check('two homes, and the new one has no number: a question', f(dev(two), h(''), h('House 1')), [['h2', false]]);
  check('one home: "House 1" and no number are one house', [f(dev(), h('House 1'), h('')), f(dev(), h(''), h('House 1'))], [[['h2', true]], [['h2', true]]]);
  const plain = { slug: 'from-before', facts: { kind: 'sfh' } };
  check('a development that doesn\'t say how many homes it has: no number on both is it, "House 1" is a question', [f(dev(plain), h(''), h('')), f(dev(plain), h('House 1'), h(''))], [[['h2', true]], [['h2', false]]]);
  check('the earlier listing names no town: the development\'s own town is asked', [f(dev(), core('9 Sample Ct', '', 'Brielle'), { core: { address: '9 Sample Ct', unit: '' }, asana: { name: '9 Sample Ct' } }), f(dev(), core('9 Sample Ct', '', 'Rumson'), { core: { address: '9 Sample Ct', unit: '' }, asana: { name: '9 Sample Ct' } })], [[], [['h2', true]]]);

  /* ---------- the line itself ---------- */
  const line = (p, d) => (M.check(p, { now: new Date(NOW), devs: [Object.assign(dev(), d)] }) || []).filter(x => x.code === 'M29');
  const asked = line(house('h2', { stage: 'Live' }), { house_asks: ['h2'], house_why: 'lost' });
  check('asked once, with what it was asked about, so an answer given for one listing comes back for the next', asked.map(x => [x.key, x.fixAt, x.values]), [['M29:d1', 'Matt', { dev: 'd1', label: '9 Sample Ct', again: 'h1', of: 1, why: 'lost' }]]);
  check('an archived listing isn\'t asked about', line(house('h2', { stage: 'Archived' }), { house_asks: ['h2'] }), []);

  if (failures.length) {
    console.log(pass + ' passed, ' + failures.length + ' failed\n');
    failures.forEach(x => console.log('  FAIL ' + x));
    process.exit(1);
  }
  console.log(pass + ' passed');
})().catch(e => { console.log('  FAIL ' + (e.stack || e)); process.exit(1); });
