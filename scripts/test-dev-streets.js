/* ============================================================
   A development's own street, town, homes and pipeline tasks, as its facts hold them (R12, task 1b): a development started from the form
   is read the same way as the ones the code names. Made-up addresses, an in-memory database, nothing real.

     node scripts/run-tests.js test-dev-streets.js
   ============================================================ */
'use strict';

process.env.GVC_HELPER_HOME = require('fs').mkdtempSync(require('path').join(require('os').tmpdir(), 'gvc-dev-streets-'));
const { knownHomes } = require('../helper/asana/homes.js');
const { applyRun } = require('../helper/asana/apply.js');
const { syncDevUnits } = require('../helper/dev-units.js');
const DA = require('../assets/js/dev-addresses.js');
const W = require('../assets/js/workspace-data.js');
const M = require('../assets/js/match-check.js');
const A = require('../assets/js/address-aliases.js');
const LINKS = require('../assets/js/dev-pipeline.js').LINKS;

let pass = 0;
const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}
const NOW = '2026-12-21T12:00:00Z', NJ = 'proj-nj';
const TABLES = ['properties', 'asana_writes', 'pitches', 'dev_projects', 'changes', 'sync_runs', 'asana_tasks', 'asana_people', 'de_listings', 'places', 'buildings', 'buy_side_answers'];
const copy = x => JSON.parse(JSON.stringify(x));
function fakeDb(seed) {
  const T = {}; let n = 0;
  TABLES.forEach(t => { T[t] = ((seed || {})[t] || []).map(r => Object.assign({ version: 1 }, copy(r))); });
  const hit = (r, m) => Object.keys(m || {}).every(k => String(r[k]) === String(m[k]));
  return { T, ready: () => true,
    select: async (t, m) => T[t].filter(r => hit(r, m)).map(copy),
    insert: async (t, rows) => [].concat(rows).map(r => { const x = Object.assign({ id: t + '-' + (++n), version: 1 }, copy(r)); T[t].push(x); return copy(x); }),
    upsert: async (t, rows, key) => [].concat(rows).map(r => { const h = T[t].find(x => x[key] === r[key]); if (h) Object.assign(h, copy(r)); else T[t].push(copy(r)); return copy(r); }),
    update: async (t, m, patch) => T[t].filter(r => hit(r, m)).map(r => { Object.assign(r, copy(patch)); r.version++; return copy(r); }) };
}
/* a development as the form makes it; one from before it has no facts.address */
const dev = (id, address, town, o) => Object.assign({ id, slug: id, label: address, market: 'NJ', status: 'active', archived_at: null, house_listing_id: null, asana_project_gid: null, milestones: {}, overview: {}, asana_map: {},
  facts: Object.assign({ kind: 'sfh', address, town }, (o || {}).facts) }, Object.assign({}, o, { facts: undefined }), { facts: Object.assign({ kind: 'sfh', address, town }, (o || {}).facts) });
const old = (id, label, town) => ({ id, slug: id, label, market: 'NJ', status: 'active', archived_at: null, house_listing_id: null, asana_project_gid: null, milestones: {}, overview: {}, asana_map: {}, facts: town ? { kind: 'sfh', town } : { kind: 'sfh' } });
const house = (id, devId, address, unit, city, o) => Object.assign({ id, slug: id, label: address, market: 'NJ', side: 'list', kind: 'sale', stage: 'Prep', stage_source: 'Asana', dev_project_id: devId, asana_gid: 'g-' + id,
  core: { address, unit: unit || '', city }, milestones: {}, asana: { gid: 'g-' + id, name: address + (unit ? ' (' + unit + ')' : '') + (city ? ', ' + city : ''), projectGid: NJ, checklist: [] } }, o);
const task = (gid, name, town, o) => Object.assign({ gid, name, projectGid: NJ, market: 'NJ', section: 'Active', permalink: null, assignee: null, completed: false, modifiedAt: NOW, history: [], subtasks: [],
  fields: Object.assign({ 'Deal Side': 'List Side', 'Listing Status': 'Active', 'Sale/Rent': 'For Sale' }, town ? { '📍 City/Hood': town } : {}) }, o);
async function sync(seed, tasks, o) {
  const db = fakeDb(Object.assign({ asana_tasks: [{ gid: 'z', kind: 'listing', project_gid: NJ, name: 'z', fields: {}, history: [], ignored: true }] }, seed));
  const out = await applyRun(Object.assign({ client: db, run: Object.assign({ ok: true, full: false, kind: 'asana', listings: tasks, devs: [], loose: [], readProjects: [NJ] }, (o || {}).run), now: new Date(NOW), roster: [], initials: {} }));
  const of = gid => db.T.properties.find(p => p.asana_gid === gid) || {};
  return { db, out, devOf: gid => of(gid).dev_project_id || null, notes: out.errors.filter(e => e.what === 'development not sure').map(e => e.detail),
    away: out.errors.filter(e => e.what === 'development in another town').map(e => e.detail) };
}

(async () => {
  /* ---------- the street list ---------- */
  const tower = dev('sample-tower', '40 Sample Blvd', 'Delray Beach', { label: 'Sample Tower', market: 'FL', facts: { kind: 'multi' } });
  check('a development\'s streets: the list in code, and its own', [DA.ofDev({ slug: 'casa-avenida' }), DA.ofDev(tower), DA.ofDev({ slug: 'x' }), DA.ofDev(null)], [['102 SE 5th Ave'], ['40 Sample Blvd'], [], []]);
  check('no development given: the list in code', DA.streets(), [{ street: '102 SE 5th Ave', slug: 'casa-avenida' }, { street: '200 E Boca Raton Rd', slug: 'le-reve' }, { street: '77 Ridge Rd', slug: 'opus', town: 'North Arlington' }, { street: '298 Westwood Ave', slug: 'westwood' }]);
  check('a building\'s own street is one its units are listed at; a house\'s and an archived one\'s are not',
    DA.streets([tower, dev('9-sample-ct', '9 Sample Ct', 'Rumson'), dev('old-tower', '41 Sample Blvd', 'Delray Beach', { facts: { kind: 'multi' }, archived_at: NOW })]).slice(4), [{ street: '40 Sample Blvd', slug: 'sample-tower', town: 'Delray Beach' }]);
  check('today\'s developments, read with their rows: the same list', DA.streets([{ slug: 'casa-avenida', facts: { kind: 'multi', town: 'Delray Beach' } }, { slug: 'le-reve', facts: null }]), DA.streets());

  /* ---------- the homes a development's own facts name ---------- */
  const lotAt = core => { const x = H.at(core); return x.lot ? x.dev : null; };
  const two = dev('9-sample-ct', '9 Sample Ct', 'Rumson', { facts: { homes: 2, pipeline: [{ gid: '901', lot: '1' }, { gid: '902', lot: '2' }] } });
  let H = knownHomes({ devs: [two] });
  check('its pipeline tasks are its lots', [H.of('901'), H.of('902'), H.of('903')], [{ slug: '9-sample-ct', lot: '1' }, { slug: '9-sample-ct', lot: '2' }, null]);
  check('a lot of two homes: "House 2" on its street is one of them', [(lotAt({ address: '9 Sample Ct', unit: 'House 2' }) || {}).id, (lotAt({ address: '9 Sample Court', unit: '2' }) || {}).id, lotAt({ address: '9 Sample Ct', unit: '2B' })], ['9-sample-ct', '9-sample-ct', null]);
  check('and its street is a house development\'s', (H.devAt({ address: '9 Sample Ct', unit: 'Lot 2', city: 'Rumson' }, []) || {}).id, '9-sample-ct');
  check('a name on its street reads as its lot', H.keyOf({ gid: 'x', name: '9 Sample Ct (House 2)' }), '9-sample-ct#2');
  H = knownHomes({ devs: [two, dev('b', '10 Sample Ct', 'Rumson', { facts: { homes: 2, pipeline: [{ gid: '901', lot: '1' }] } })] });
  check('a task two developments name is neither\'s', [H.of('901'), H.of('902')], [null, { slug: '9-sample-ct', lot: '2' }]);
  const coded = Object.keys(LINKS).find(g => LINKS[g].lot);
  H = knownHomes({ devs: [dev('b', '10 Sample Ct', 'Rumson', { facts: { homes: 2, pipeline: [{ gid: coded, lot: '9' }] } })] });
  check('a task the code names keeps the code\'s answer', H.of(coded), { slug: LINKS[coded].slug, lot: String(LINKS[coded].lot) });
  H = knownHomes({ devs: [dev('c', '11 Sample Ct', 'Rumson', { facts: { homes: 1 } })] });
  check('one home: its address is the development\'s, and "House 2" there is no lot', [(H.devAt({ address: '11 Sample Ct', city: 'Rumson' }, []) || {}).id, lotAt({ address: '11 Sample Ct', unit: 'House 2' })], ['c', null]);
  H = knownHomes({ devs: [dev('sample-tower', '40 Sample Blvd', 'Delray Beach', { facts: { kind: 'multi' } })] });
  check('a building is no house development', H.devAt({ address: '40 Sample Blvd', city: 'Delray Beach' }, []), null);

  /* ---------- towns: the same street in two ---------- */
  const inA = dev('a', '12 Sample Ave', 'Rumson', { facts: { homes: 2 } }), inB = dev('b', '12 Sample Ave', 'Fair Haven', { facts: { homes: 2 } });
  H = knownHomes({ devs: [inA, inB] });
  const at = town => { const x = H.at({ address: '12 Sample Ave', unit: 'House 1' }, town, []); return [x.dev ? x.dev.id : null, x.unsure]; };
  check('each town its own, both ways round; no town is not sure; a third town is neither', [at('Rumson'), at('Fair Haven'), at('FAIR HAVEN, NJ'), at(''), at('Little Silver')], [['a', false], ['b', false], ['b', false], [null, true], [null, false]]);
  H = knownHomes({ devs: [old('a', '12 Sample Ave'), inB] });
  check('one whose town nobody knows: the named one first, then the other', ['Fair Haven', 'Rumson', ''].map(t => { const x = H.at({ address: '12 Sample Ave' }, t, []); return [x.dev ? x.dev.id : null, x.unsure]; }), [['b', false], ['a', false], [null, true]]);
  H = knownHomes({ devs: [Object.assign(copy(inA), { archived_at: NOW }), inB] });
  check('an archived one does not count', H.at({ address: '12 Sample Ave' }, '', []).dev.id, 'b');

  for (const flip of [false, true]) {
    const devs = flip ? [inB, inA] : [inA, inB], w = flip ? ' (the other way round)' : '';
    let r = await sync({ dev_projects: devs }, [task('t1', '12 Sample Ave (House 1)', 'Rumson'), task('t2', '12 Sample Ave (House 2)', 'Fair Haven')]);
    check('the sync joins each house to the development in its own town' + w, [r.devOf('t1'), r.devOf('t2'), r.notes], ['a', 'b', []]);
    r = await sync({ dev_projects: devs }, [task('t3', '12 Sample Ave (House 1)')]);
    check('no town on the task, two developments there: made, joined to neither, and the run says so' + w, [r.db.T.properties.length, r.devOf('t3'), r.notes],
      [1, null, ['12 Sample Ave (House 1): 2 developments are at this address and Asana names no town for it, so it was joined to neither.']]);
  }
  let r = await sync({ dev_projects: [inA] }, [task('t1', '12 Sample Ave (House 1)', 'Fair Haven'), task('t2', '12 Sample Ave', 'Little Silver')]);
  const says = (name, town, is) => name + ': its town is ' + town + ', and the development at this address is ' + is + ', so it was not joined to it.';
  check('one development, another town: no join, and the run names the listing and both towns, once each', [r.devOf('t1'), r.devOf('t2'), r.notes, r.away],
    [null, null, [], [says('12 Sample Ave (House 1)', 'Fair Haven', '12 Sample Ave in Rumson'), says('12 Sample Ave', 'Little Silver', '12 Sample Ave in Rumson')]]);
  r = await sync({ dev_projects: [inA, inB] }, [task('t1', '12 Sample Ave (House 1)', 'Little Silver'), task('t2', '12 Sample Ave (House 2)', 'Rumson'), task('t3', '15 Sample Ave', 'Little Silver')]);
  check('two there, a third town: both named; one that joined and one on no development\'s street say nothing', r.away, ['12 Sample Ave (House 1): its town is Little Silver, and the developments at this address are 12 Sample Ave in Rumson and 12 Sample Ave in Fair Haven, so it was joined to neither.']);
  r = await sync({ dev_projects: [two], properties: [house('p1', null, '9 Sample Ct', 'House 2', 'Wall')] }, [task('g-p1', '9 Sample Ct (House 2)', 'Wall')]);
  check('a listing already here, in another town than its lot: said too', [r.devOf('g-p1'), r.away], [null, [says('9 Sample Ct (House 2)', 'Wall', '9 Sample Ct in Rumson')]]);
  r = await sync({ dev_projects: [inA] }, [task('t1', '12 Sample Ave (House 1)')]);
  check('one development, no town: it joins, as before', r.devOf('t1'), 'a');
  const one = dev('c', '14 Sample Ave', 'Rumson', { label: 'The Sample House', facts: { homes: 1 } });
  r = await sync({ dev_projects: [one] }, [task('t1', '14 Sample Ave', 'Rumson')]);
  check('a development with a name of its own is found by its address, and the house becomes its page', [r.devOf('t1'), r.db.T.dev_projects[0].house_listing_id], ['c', r.db.T.properties[0].id]);
  r = await sync({ dev_projects: [two], properties: [house('p1', null, '9 Sample Ct', 'House 2', 'Rumson')] }, [task('g-p1', '9 Sample Ct (House 2)', 'Rumson')]);
  check('a listing already here joins its lot', r.devOf('g-p1'), '9-sample-ct');
  r = await sync({ dev_projects: [two] }, [task('901', '9 Sample Ct - 1', 'Rumson')]);
  check('its pipeline task never makes a listing', r.db.T.properties.length, 0);

  /* ---------- the development's own project: which houses fill its milestones ---------- */
  const proj = (d, name) => ({ project: { gid: 'pr-' + d.id, name: name || d.label }, tasks: [{ gid: 'w-' + d.id, name: 'Pour slab', projectGid: 'pr-' + d.id, fields: {}, history: [], completed: false }] });
  const linked = d => Object.assign(copy(d), { asana_project_gid: 'pr-' + d.id });
  const houseTask = (g, town) => task(g, '12 Sample Ave', town);
  r = await sync({ dev_projects: [linked(inA), linked(inB)] }, [houseTask('t1', 'Rumson'), houseTask('t2', 'Fair Haven')], { run: { devs: [proj(inA), proj(inB)] } });
  check('two projects on one street: each house is its own town\'s', [r.devOf('t1'), r.devOf('t2')], ['a', 'b']);
  r = await sync({ dev_projects: [linked(inA), linked(inB)] }, [houseTask('t1')], { run: { devs: [proj(inA), proj(inB)] } });
  check('no town: neither, said once', [r.devOf('t1'), r.notes.length], [null, 1]);
  r = await sync({ dev_projects: [linked(inA)] }, [houseTask('t1', 'Fair Haven')], { run: { devs: [proj(inA)] } });
  check('a house in another town is not a started development\'s, said once', [r.devOf('t1'), r.away], [null, [says('12 Sample Ave', 'Fair Haven', '12 Sample Ave in Rumson')]]);
  r = await sync({ dev_projects: [linked(inA), linked(inB)], properties: [house('p1', 'b', '12 Sample Ave', '', '')] }, [task('g-p1', '12 Sample Ave')], { run: { devs: [proj(inA), proj(inB)] } });
  check('a house already linked stays where it is, whatever is known of its town', [r.devOf('g-p1'), r.notes], ['b', []]);
  r = await sync({ dev_projects: [linked(one)] }, [task('t1', '14 Sample Ave', 'Rumson')], { run: { devs: [proj(one)] } });
  check('a project with a name of its own finds its house by the development\'s address', r.devOf('t1'), 'c');

  /* ---------- today's developments: nothing changes ---------- */
  const was = Object.assign(old('30-lot-rd', '30 Lot Rd', 'Rumson'), { asana_project_gid: 'pr-30-lot-rd' });
  r = await sync({ dev_projects: [was] }, [task('t1', '30 Lot Rd')], { run: { devs: [proj(was)] } });
  check('today\'s: a house with no town joins', r.devOf('t1'), '30-lot-rd');
  r = await sync({ dev_projects: [was], properties: [house('p1', '30-lot-rd', '30 Lot Rd', '', 'Red Bank')] }, [task('g-p1', '30 Lot Rd', 'Red Bank')], { run: { devs: [proj(was)] } });
  check('today\'s: a house already linked is never let go, even with another town on it', [r.devOf('g-p1'), r.db.T.changes.filter(c => c.field === 'dev_project_id').length, r.away], ['30-lot-rd', 0, []]);
  const landTask = task('t9', '30 Lot Rd', 'Red Bank', { section: 'Complete', fields: { 'Deal Side': 'Buy Side', 'Listing Status': 'Complete', 'Sale/Rent': 'For Sale', '📍 City/Hood': 'Red Bank', '🗓️ Closing Date': '2026-06-30' } });
  r = await sync({ dev_projects: [was] }, [landTask], { run: { devs: [proj(was)] } });
  check('today\'s: the land\'s own task still fills Land closed, whatever its town says, and nothing is said of it', [!!((r.db.T.dev_projects[0].milestones || {}).landClosed || {}).done, r.away], [true, []]);

  /* ---------- Elliman's units at a building started from the form ---------- */
  const unit = (id, street, u, city) => ({ de_listing_id: id, feed: 'featured', kind: 'sale', gvc_listed: true, ignored: false, property_id: null, last_seen: NOW, raw: { street, unit: u, status: 'Active', city, state: 'FL' } });
  let db = fakeDb({ dev_projects: [tower, dev('9-sample-ct', '9 Sample Ct', 'Rumson')], de_listings: [unit('1', '40 SAMPLE BOULEVARD', '3', 'Delray Beach'), unit('2', '40 Sample Blvd', '4', 'Boynton Beach'), unit('3', '9 Sample Ct', '', 'Rumson')] });
  await syncDevUnits(db, { now: new Date(NOW), log: () => {} });
  check('its units become its deals, spelled its way; another town\'s and a house\'s do not', db.T.properties.map(p => [p.core.address, p.core.unit, p.dev_project_id]), [['40 Sample Blvd', '3', 'sample-tower']]);
  global.GVC_DEV_ADDRESSES = DA; global.GVC_ADDR = A; global.GVC_PLACES = require('../assets/js/places.js');
  global.GVC_WS = W; global.window = global;
  require('../assets/js/job-page/units.js');
  const rows = [unit('1', '40 Sample Blvd', '3', 'Delray Beach'), unit('2', '40 Sample Blvd', '4', 'Boynton Beach')], U = global.GVC_JP.units;
  check('its page lists them', [U.of(rows, tower).map(u => u.unit), U.of(rows, 'casa-avenida'), U.of([unit('5', '102 SE 5TH AVE', '2', 'Anywhere')], 'casa-avenida').length], [['3'], [], 1]);
  const loose = devs => W.looseMatch({ deListings: rows, devStreets: DA.streets(devs), sameStreet: A.sameStreet, sameTown: global.GVC_PLACES.sameTown }, M).map(l => l.item.job);
  check('and the Errors page does not flag them; another town\'s it does', [loose([]).length, loose([tower]).length, /4/.test(loose([tower])[0])], [2, 1, true]);

  /* ---------- M29: a listing at a development's own address ---------- */
  const m29 = (city, d) => (M.check(house('p1', null, '14 Sample Ave', '', city, { stage: 'Live' }), { now: new Date(NOW), devs: [d] }) || []).filter(x => x.code === 'M29').length;
  check('the same job twice is seen by the development\'s own address, in its own town', [m29('Rumson', one), m29('', one), m29('Fair Haven', one)], [1, 1, 0]);
  check('today\'s: by its name, whatever the town', m29('Fair Haven', old('z', '14 Sample Ave', 'Rumson')), 1);

  /* ---------- a house's own task put in TJ New Dev from the workspace (helper/dev-asks.js): one listing, joined to its development ---------- */
  {
    const NEW = { section: '🏗️TJ New Dev', fields: { 'Deal Side': 'List Side', 'Listing Status': 'TJ New Dev', 'Sale/Rent': 'For Sale', '📍 City/Hood': 'Rumson' } };
    const at = (gid, name, o) => task(gid, name, null, Object.assign({}, NEW, o));
    const lots = o => dev('9-sample-ct', '9 Sample Ct', 'Rumson', Object.assign({ facts: { homes: 2, pipeline: [{ gid: '901', lot: '1' }, { gid: '902', lot: '2' }] } }, o));
    const made = s => s.db.T.properties.filter(p => !/^h/.test(p.id)).map(p => [p.asana_gid, (p.core || {}).unit, p.dev_project_id, p.stage]);
    let s = await sync({ dev_projects: [lots()] }, [at('901', '9 Sample Ct (House 1)'), at('902', '9 Sample Ct (House 2)')]);
    check('two homes, from their pipeline lines: one listing each', made(s), [['901', 'House 1', '9-sample-ct', 'Prep'], ['902', 'House 2', '9-sample-ct', 'Prep']]);
    const again = await sync({ dev_projects: s.db.T.dev_projects, properties: s.db.T.properties, places: s.db.T.places }, [at('901', '9 Sample Ct (House 1)'), at('902', '9 Sample Ct (House 2)')]);
    check('the next sync makes no more', again.db.T.properties.length, 2);
    s = await sync({ dev_projects: [lots({ facts: { homes: 2 } })] }, [at('77', '9 Sample Ct (House 2)')]); check('two homes, a new task with no line', made(s), [['77', 'House 2', '9-sample-ct', 'Prep']]);
    s = await sync({ dev_projects: [dev('9-sample-ct', '9 Sample Ct', 'Rumson', { facts: { homes: 1 } })] }, [at('78', '9 Sample Ct')]); check('one home', [made(s), s.db.T.dev_projects[0].house_listing_id === s.db.T.properties[0].id], [[['78', '', '9-sample-ct', 'Prep']], true]);
    const none = async (d, t, props) => made(await sync({ dev_projects: [d], properties: props || [] }, [t])).length;
    check('still none: another section, a name that says no house, another street, a home with its listing, the house listing with no unit, an archived development', [
      await none(lots(), at('901', '9 Sample Ct (House 1)', { section: 'Active' })), await none(lots(), at('901', '9 Sample Ct - 1')), await none(lots(), at('901', '10 Sample Ct (House 1)')),
      await none(lots(), at('901', '9 Sample Ct (House 1)'), [house('h1', '9-sample-ct', '9 Sample Ct', 'House 1', 'Rumson')]), await none(lots({ house_listing_id: 'h1' }), at('901', '9 Sample Ct (House 1)'), [house('h1', '9-sample-ct', '9 Sample Ct', '', 'Rumson')]),
      await none(lots({ status: 'finished' }), at('901', '9 Sample Ct (House 1)'))], [0, 0, 0, 0, 0, 0]);
  }

  if (failures.length) {
    console.log(pass + ' passed, ' + failures.length + ' failed\n');
    failures.forEach(f => console.log('  FAIL ' + f));
    process.exit(1);
  }
  console.log(pass + ' passed');
})().catch(e => { console.log('  FAIL ' + (e.stack || e)); process.exit(1); });
