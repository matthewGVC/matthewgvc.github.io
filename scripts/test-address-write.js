/* ============================================================
   "Fix the address", the desktop app's half (helper/address-write.js): one row, one Asana task renamed once, or one sentence why not.
   Made-up addresses, an in-memory database and a fake Asana: nothing here reaches anything real.
     node scripts/test-address-write.js
   ============================================================ */
'use strict';
const fs = require('fs'), path = require('path'), os = require('os');
const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-address-write-'));
process.env.GVC_HELPER_HOME = HOME;
globalThis.fetch = async () => { throw new Error('a real fetch was made'); };
const AW = require('../helper/asana-write.js');
const AD = require('../helper/address-write.js');
const AF = require('../assets/js/address-fix.js');
const NF = require('../helper/asana-name-fix.js');
const { asanaWritePoll } = require('../helper/runner.js');
const S = AF.SAY;

let pass = 0, fail = 0;
function check(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  ok ? pass++ : fail++;
  if (!ok) console.log('  FAIL ' + name + '\n      expected ' + JSON.stringify(want) + '\n      got      ' + JSON.stringify(got));
}
const copy = x => JSON.parse(JSON.stringify(x));
const NOW = new Date('2027-03-10T17:00:00Z');
const ago = min => new Date(NOW.getTime() - min * 60000).toISOString();
const PROJECT = { NYC: 'P1', NJ: 'P2', FL: 'P3' };
const CFG = { asanaToken: 'tok', asana: { listings: PROJECT } };

function fakeDb(T) {
  const db = { T, said: [], failUpdate: null };
  const where = (rows, w) => (w || []).reduce((r, f) => { const m = /^([a-z_]+)=in\.\(([^)]*)\)$/.exec(f); if (!m) throw new Error('not a filter: ' + f); return r.filter(x => m[2].split(',').includes(x[m[1]])); }, rows);
  const match = (r, m) => Object.keys(m || {}).every(k => r[k] === m[k]);
  Object.assign(db, {
    select: async (t, m, cols, o) => {
      let r = where((T[t] || []).filter(x => match(x, m)), o && o.where);
      if (o && o.order) { const [k, d] = o.order.split('.'); r = r.slice().sort((a, b) => String(a[k]).localeCompare(String(b[k])) * (d === 'desc' ? -1 : 1)); }
      return copy(o && o.limit ? r.slice(0, o.limit) : r);
    },
    update: async (t, m, patch) => { if (db.failUpdate && db.failUpdate(t, patch)) throw new Error('database away'); const hit = (T[t] || []).filter(x => match(x, m)); hit.forEach(x => Object.assign(x, copy(patch))); return copy(hit); },
    insert: async (t, rows) => { (T[t] = T[t] || []).push(...copy([].concat(rows))); return rows; },
    upsert: async (t, rows) => { if (rows[0].kind === AF.KIND) db.said.push(rows[0].detail); return rows; },
    rpc: async () => ({ ok: true })
  });
  return db;
}

/* Asana: tasks by gid, each in one project; `put` says what a write does */
function fakeAsana(tasks, o) {
  const a = { tasks, calls: [], puts: [] };
  const ok = (data, more) => ({ ok: true, status: 200, headers: { get: () => null }, json: async () => Object.assign({ data }, more || {}) });
  const no = status => ({ ok: false, status, headers: { get: () => '1' } });
  a.fetch = async (url, init) => {
    const p = String(url).replace('https://app.asana.com/api/1.0', ''), method = init.method;
    let m;
    if (/\?opt_fields=followers\.gid$/.test(p)) return ok({ followers: Array.from({ length: o.followers || 0 }, (_, i) => ({ gid: 'f' + i })) });
    a.calls.push(method + ' ' + p.split('?')[0]);
    if ((m = /^\/projects\/([^/]+)\/tasks\?limit=100&opt_fields=[^&]+(?:&offset=(\d+))?$/.exec(p))) {
      if (o.listDown) throw new Error('network');
      if (o.onList) o.onList(a);
      const all = Object.keys(a.tasks).map(g => a.tasks[g]).filter(t => t.memberships.some(x => x.project.gid === m[1])), at = +(m[2] || 0);
      if (o.endless) return ok([], { next_page: { offset: '1' } });
      return ok(copy(all.slice(at, at + 100)), { next_page: all.length > at + 100 ? { offset: String(at + 100) } : null });
    }
    const gid = decodeURIComponent((/^\/tasks\/([^/?]+)/.exec(p) || [])[1] || ''), t = a.tasks[gid];
    if (!t) return no(404);
    if (method === 'GET') { if (o.getFails && o.getFails(a)) throw new Error('network'); return ok(copy(t)); }
    const body = JSON.parse(init.body);
    a.puts.push([p.split('?')[0], body.data]);
    const how = o.put ? o.put(a, t, body.data) : null;
    if (how === 'network') throw new Error('network');
    if (typeof how === 'number') return no(how);
    if (how !== 'nothing') t.name = body.data.name;
    return ok(how === 'nothing' ? {} : copy(t));
  };
  return a;
}

const CITY = '📍 City/Hood';
function task(gid, name, market, o) {
  o = o || {};
  const fields = Object.assign({ 'Deal Side': 'List Side', 'Sale/Rent': /\(Rental\)/.test(name) ? 'For Rent' : 'For Sale', [CITY]: null }, o.fields || {});
  return { gid, name, completed: !!o.completed, memberships: [{ project: { gid: o.project || PROJECT[market] }, section: { name: o.section || 'Active' } }],
    custom_fields: Object.keys(fields).map(n => ({ name: n, display_value: fields[n] })) };
}
let n = 0;
function home(o) {
  const id = o.id || 'p' + (++n), gid = o.gid === undefined ? String(1000 + (++n)) : o.gid, name = o.name;
  return Object.assign({ id, market: 'NYC', kind: 'sale', side: 'list', stage: 'Active', dev_project_id: null, place_id: null, asana_gid: gid, label: name, address: null, unit: null, city: null,
    asana: { gid, name, fields: {} } }, o);
}

/* one ask on one listing, run once. o: { market, kind, from, address, unit, p, row, live, tasks, props, T, put, followers, sw, count, listDown, endless, getFails, failUpdate, db } */
async function go(o) {
  o = o || {};
  const market = o.market || 'NYC', kind = o.kind || 'sale';
  const from = o.from || '9 Made Up Rd - 2' + (kind === 'rental' ? ' (Rental)' : '');
  const address = o.address === undefined ? '7 Made Up Rd' : o.address, unit = o.unit === undefined ? '2' : o.unit;
  const to = o.to === undefined ? AF.nameFrom({ address, unit, kind }) : o.to;
  const p = home(Object.assign({ id: 'me', gid: '500', name: from, market, kind, address: AF.partsOf(from).street, unit: AF.partsOf(from).unit }, o.p || {}));
  const row = Object.assign({ id: 'w1', property_id: 'me', task_gid: '500', field: 'name', asana_field: 'Name', value: { from, to, address, unit }, status: 'waiting', asked_by: 'Sam', asked_at: ago(1) }, o.row || {});
  const T = Object.assign({ properties: [p].concat(o.props || []), asana_writes: [row], changes: [], pitches: [], folder_requests: [], dev_projects: [], dev_pipeline: [], notices: [], sync_state: [], members: ['Sam', 'Kim'].map(name => ({ user_id: name, name, role: 'owner', active: true })) }, o.T || {});
  const tasks = {};
  [task('500', o.live === undefined ? from : o.live, market, o.liveTask)].concat(o.tasks || []).forEach(t => { tasks[t.gid] = t; });
  const db = fakeDb(T), a = fakeAsana(tasks, o), logs = [], sent = [];
  db.failUpdate = o.failUpdate || null;
  const dir = fs.mkdtempSync(path.join(HOME, 'h-'));
  if (o.sw !== null) fs.writeFileSync(path.join(dir, 'fix-write.json'), JSON.stringify(o.sw || { on: true, markets: ['NYC', 'NJ', 'FL'], names: true }));
  if (o.count !== undefined) fs.writeFileSync(path.join(dir, 'name-write-count.json'), o.count);
  const run = () => AW.writeWaiting({ db, cfg: CFG, fetch: a.fetch, home: dir, now: NOW, sleep: async () => {}, log: m => logs.push(m), onSent: w => sent.push(w.id), nameState: { at: 0 }, fixLooked: o.looked || new Set() });
  const result = await run();
  return { result, row: T.asana_writes[0], T, a, db, logs, sent, dir, run, is: [T.asana_writes[0].status, T.asana_writes[0].error || null, a.puts.length] };
}
const AFX = require('../assets/js/address-fix.js');
const refused = async (name, said, o) => { const r = await go(o), e = String(r.is[1]); if (said === S.taken && / on .+ \(.+\)\. Ask Matt$/.test(e) && AFX.isSaid(e)) said = e; check(name, [r.is, r.T.changes.length], [['failed', said, 0], 0]); return r; };
const passes = async (name, o) => { const r = await go(o); check(name, [r.is, r.T.changes.length], [['done', null, 1], 1]); return r; };

(async () => {
  /* ---------- the rename itself ---------- */
  {
    const r = await passes('NYC sale: done', {});
    check('one PUT of the name and nothing else, on the one task', r.a.puts, [['/tasks/500', { name: '7 Made Up Rd - 2' }]]);
    check('the note: plain, in the person\'s name, and neither name in it', r.T.changes, [{ property_id: 'me', field: null, note: 'Address changed in Asana', asked_by: 'Sam', source: 'Helper' }]);
    check('the row, the run, the count and the read back', [r.result, r.sent, JSON.parse(fs.readFileSync(path.join(r.dir, 'name-write-count.json'), 'utf8')), r.row.done_at], [{ done: 1, failed: 0 }, ['w1'], { day: '2027-03-10', n: 1 }, NOW.toISOString()]);
    check('the switch\'s word', r.db.said, ['on:NYC,NJ,FL']);
    check('no name reaches the log', /Made Up/.test(r.logs.join()), false);
  }
  await passes('NYC rental', { kind: 'rental' });
  await passes('NJ sale', { market: 'NJ', p: { city: 'Oakton' }, from: '9 Made Up Rd', unit: '' });
  await passes('NJ rental', { market: 'NJ', kind: 'rental', p: { city: 'Oakton' } });
  await passes('FL sale', { market: 'FL', p: { city: 'Boca Raton' } });
  await passes('FL rental', { market: 'FL', kind: 'rental' });
  await passes('a unit added', { from: '7 Made Up Rd', unit: '4B' });
  await passes('a unit taken away', { from: '7 Made Up Rd - 4B', unit: '' });
  await passes('the same home respelled: it does not find itself, here or in Asana', { from: '7 Made Up', address: '7 Made Up Rd', unit: '', p: { place_id: 'pl1' } });

  /* ---------- before Asana is asked ---------- */
  {
    const r = await refused('over ten minutes old', S.old, { row: { asked_at: ago(11) } });
    check('too old: Asana is not asked', r.a.calls, []);
    await refused('over ten minutes old is refused by the row\'s own check too', S.old, { row: { asked_at: 'nonsense' } });
    await refused('linked to another task now', S.link, { p: { asana_gid: '501', asana: { gid: '501', name: '9 Made Up Rd - 2' } } });
    await refused('no such listing', S.link, { row: { property_id: 'nobody' } });
    await refused('a value that is not an ask\'s', S.wrong, { row: { value: { from: '9 Made Up Rd - 2', to: '7 Made Up Rd - 2' } } });
    for (const [name, p] of [['off market', { stage: 'Off market' }], ['archived', { stage: 'Archived' }], ['our purchase', { side: 'buy' }], ['a development\'s home', { dev_project_id: 'd1' }],
      ['a task that is gone', { asana: { gid: '500', name: '9 Made Up Rd - 2', gone: true } }], ['no stored task', { asana: null }]]) await refused('not fit: ' + name, S.fit, { p });
    await refused('not fit: the name says more than street and unit', S.fit, { from: '9 Made Up Rd - 2 (House 2)' });
    await refused('one house being built', S.fit, { T: { dev_projects: [{ id: 'd9', slug: 'x', house_listing_id: 'me', facts: {} }] } });
    await refused('on the ND Pipeline', S.fit, { T: { dev_pipeline: [{ asana_gid: '500', gone_at: null }] } });
    await passes('a pipeline line that is gone does not hold it', { T: { dev_pipeline: [{ asana_gid: '500', gone_at: ago(900) }] } });
    const off = await refused('switched off for its market', S.dark, { sw: { on: true, markets: ['NJ'], names: true } });
    check('switched off for its market: Asana is not asked', off.a.calls, []);
    await refused('the name is not the one its parts build', S.wrong, { to: '8 Made Up Rd - 2' });
    await refused('a rental\'s name without (Rental)', S.wrong, { kind: 'rental', to: '7 Made Up Rd - 2' });
    await refused('a unit that can\'t be read back', S.wrong, { unit: 'A - 9' });
    await refused('nothing changed', S.wrong, { from: '7 Made Up Rd - 2' });
    await refused('the same parts, said another way', S.wrong, { from: '7 Made Up Rd #2' });
    await refused('a street with no number', S.wrong, { address: 'Made Up Rd' });
    await refused('another deal on the home, sold long ago', S.shared, { p: { place_id: 'pl1' }, props: [home({ name: '9 Made Up Rd - 2', place_id: 'pl1', stage: 'Sold', kind: 'rental' })] });
    await passes('a deal on another home is not that', { p: { place_id: 'pl1' }, props: [home({ name: '30 Other St', address: '30 Other St', place_id: 'pl2' })] });
  }

  {
    // the queue fails old rows first; the row's own age is still looked at, for a run whose sweep did not get to it
    const said = await AD.writeNameRow({ asked_at: ago(11), value: {} }, { at: NOW, db: fakeDb({}) }).then(() => null, e => e.said);
    check('the row\'s own age, asked again as it is written', said, S.old);
  }

  /* ---------- the task as Asana has it now ---------- */
  await refused('in another project', S.link, { liveTask: { project: 'P9' } });
  await refused('completed', S.fit, { liveTask: { completed: true } });
  await refused('in TJ New Dev', S.fit, { liveTask: { section: '🏗️TJ New Dev' } });
  await refused('marked a duplicate', S.duplicate, { live: '9 Made Up Rd - 2 [Duplicate]' });
  await refused('whoever asked has left the team', 'whoever asked can\'t change this listing now', { T: { members: [] } });
  await refused('renamed by someone since', S.renamed, { live: '9 Made Up Road - 2' });
  await refused('a stray space is a rename too', S.renamed, { live: '9 Made Up Rd - 2 ' });
  {
    const r = await go({ live: '7 Made Up Rd - 2' });
    check('already the new name: done, nothing written, no note', [r.is, r.T.changes.length, fs.existsSync(path.join(r.dir, 'name-write-count.json'))], [['done', null, 0], 0, false]);
    const t = await go({ liveTask: { project: 'P9' }, live: '7 Made Up Rd - 2' });
    check('already the new name but not this market\'s task: refused', t.is, ['failed', S.link, 0]);
    const gone = await go({ p: { asana_gid: '777', asana: { gid: '777', name: '9 Made Up Rd - 2' } }, row: { task_gid: '777' } });
    check('the task is gone in Asana', gone.is, ['failed', S.gone, 0]);
  }

  /* ---------- a development's street ---------- */
  const dev = (o) => Object.assign({ id: 'd1', slug: 'made-up', label: 'Made Up House', market: 'NYC', archived_at: null, house_listing_id: null, facts: {} }, o);
  await refused('the street in a development\'s facts', S.dev, { T: { dev_projects: [dev({ facts: { address: '7 Made Up Road' } })] } });
  await refused('a development named by its street', S.dev, { T: { dev_projects: [dev({ label: '7 Made Up Rd' })] } });
  await refused('a listed development street (dev-addresses.js), with no row of its own', S.dev, { market: 'FL', address: '102 SE 5th Ave' });
  await refused('a house development\'s street', S.dev, { market: 'NJ', p: { city: 'Oakton' }, T: { dev_projects: [dev({ market: 'NJ', facts: { homes: 2, address: '7 Made Up Rd', town: 'Oakton' } })] } });
  await refused('the street of a house of one', S.dev, { market: 'NJ', p: { city: 'Oakton' }, T: { dev_projects: [dev({ market: 'NJ', facts: { homes: 2 } })] },
    props: [home({ name: '7 Made Up Rd - House 1', market: 'NJ', address: '7 Made Up Rd', unit: 'House 1', city: 'Oakton', dev_project_id: 'd1', stage: 'Prep' })] });
  await passes('an archived development no longer holds its street', { T: { dev_projects: [dev({ archived_at: ago(9000), facts: { address: '7 Made Up Rd' } })] } });
  await passes('the same street in another town', { market: 'NJ', p: { city: 'Oakton' }, T: { dev_projects: [dev({ market: 'NJ', facts: { address: '7 Made Up Rd', town: 'Elmville' } })] } });
  await passes('the same street in another market', { market: 'NJ', p: { city: 'Oakton' }, T: { dev_projects: [dev({ facts: { address: '7 Made Up Rd' } })] } });

  /* ---------- a home we have already ---------- */
  const other = o => home(Object.assign({ name: '7 Made Up Rd - 2', address: '7 Made Up Rd', unit: '2' }, o));
  for (const [name, o] of [['a live listing', {}], ['a sold one', { stage: 'Sold' }], ['an archived one', { stage: 'Archived' }], ['one off the market', { stage: 'Off market' }], ['a pitch', { stage: 'Pitch' }],
    ['a rental, for a sale', { kind: 'rental' }], ['our purchase there', { side: 'buy' }], ['spelled another way', { address: '7 Made Up Road', unit: 'Apt 2' }],
    ['the unit not marked', { address: '7 Made Up Rd 2', unit: null, name: 'x', asana: null }], ['no address, only its label', { address: null, unit: null, asana: null }],
    ['only Asana\'s name says it', { address: '1 Elsewhere St', unit: null, label: 'x' }]]) await refused('already a home: ' + name, S.taken, { props: [other(o)] });
  await refused('already a home: a sale, for a rental', S.taken, { kind: 'rental', props: [other({})] });
  await refused('already a home: a pitch of the old kind', S.taken, { T: { pitches: [{ id: 'q1', market: 'NYC', label: 'x', address: '7 Made Up Rd', unit: '2' }] } });
  for (const [o, at] of [[{ stage: 'Live' }, '7 Made Up Rd - 2 (an Active listing)'], [{ stage: 'Pitch' }, '7 Made Up Rd - 2 (a pitch)'], [{ stage: 'Sold' }, '7 Made Up Rd - 2 (an old deal)'], [{ side: 'buy', stage: 'In contract' }, '7 Made Up Rd - 2 (our own purchase)']])
    check('which one has it, never by a name: ' + at, (await go({ props: [other(Object.assign({ label: 'Mx Seller' }, o))] })).is[1], 'we already have that address, on ' + at + '. Ask Matt');
  check('a made-up reason is not one of ours', [AFX.isSaid('we already have that address, x'), AFX.isSaid('x'), AFX.isSaid(S.many)], [false, false, true]);
  await passes('another unit is another home', { props: [other({ name: '7 Made Up Rd - 3', unit: '3' })] });
  for (const market of ['NYC', 'NJ']) await refused('already a home: an old row that names no market (' + market + ')', S.taken, { market, p: { city: 'Oakton' }, props: [other({ market: null, city: 'Oakton' })] });
  for (const [typed, there] of [['PHA', 'Penthouse A'], ['PH', 'Penthouse'], ['TH', 'Townhouse'], ['Penthouse A', 'PHA']]) {
    await refused('a ' + there + ' here, ' + typed + ' typed', S.taken, { unit: typed, props: [other({ unit: there, name: '7 Made Up Rd - ' + there })] });
    await refused('a ' + there + ' in Asana only, ' + typed + ' typed', S.inAsana, { unit: typed, tasks: [task('77', '7 Made Up Rd - ' + there, 'NYC')] });
  }
  await passes('another penthouse is another home', { unit: 'PHB', props: [other({ unit: 'Penthouse A', name: '7 Made Up Rd - Penthouse A' })] });
  const won = o => ({ T: { pitches: [Object.assign({ id: 'q1', market: 'NYC', label: '7 Made Up - 2', address: '7 Made Up', unit: '2' }, o)] }, from: '7 Made Up - 2' });
  await passes('the pitch it was won from is its own', won({ won_property_id: 'me' }));
  await passes('so is one held by the same task', won({ asana_gid: '500' }));
  await refused('another listing\'s pitch is not', S.taken, won({ won_property_id: 'p9', asana_gid: '9' }));
  {
    const r = await go({ onList: a => { a.tasks['500'].name = '11 Made Up Rd - 2'; } });
    check('renamed by hand while we were looking: never written over', [r.is, r.a.tasks['500'].name, r.T.changes.length], [['failed', S.renamed, 0], '11 Made Up Rd - 2', 0]);
  }
  await passes('another market\'s', { props: [other({ market: 'NJ' })] });
  await passes('another town\'s (NJ)', { market: 'NJ', p: { city: 'Oakton' }, props: [other({ market: 'NJ', city: 'Elmville' })] });
  await refused('the same town (NJ)', S.taken, { market: 'NJ', p: { city: 'Oakton' }, props: [other({ market: 'NJ', city: 'Oakton Township' })] });
  await refused('the town is Asana\'s City/Hood when it gives one', S.taken, { market: 'NJ', p: { city: 'Elmville' }, liveTask: { fields: { [CITY]: 'Oakton' } }, props: [other({ market: 'NJ', city: 'Oakton' })] });
  for (const status of ['waiting', 'working']) await refused('an open request (' + status + ')', S.taken, { T: { folder_requests: [{ id: 'r', market: 'NYC', address: '7 Made Up Road', unit: '2', town: null, type: 'rental', status }] } });
  for (const [who, property_id] of [['another listing', 'other'], ['nobody\'s yet', null]]) await refused('an open folder request of ' + who, S.taken, { T: { folder_requests: [{ id: 'r', property_id, market: 'NYC', address: '7 Made Up Rd', unit: '2', town: null, type: 'folder', status: 'waiting' }] } });
  await passes('this listing\'s own folder request doesn\'t stop it', { T: { folder_requests: [{ id: 'r', property_id: 'me', market: 'NYC', address: '7 Made Up Rd', unit: '2', town: null, type: 'folder', status: 'waiting' }] } });
  await passes('a finished request is not open', { T: { folder_requests: [{ id: 'r', market: 'NYC', address: '7 Made Up Rd', unit: '2', town: null, type: 'resale', status: 'done' }] } });
  await refused('requests at their cap: too much to be sure', S.many, { T: { folder_requests: Array.from({ length: 200 }, (_, i) => ({ id: 'r' + i, market: 'NYC', address: (i + 20) + ' Other St', status: 'waiting' })) } });
  await refused('listings at their cap', S.many, { props: Array.from({ length: 4999 }, (_, i) => ({ id: 'z' + i, market: 'NYC', address: (i + 20) + ' Other St', stage: 'Sold' })) });
  await refused('developments at their cap', S.many, { T: { dev_projects: Array.from({ length: 200 }, (_, i) => dev({ id: 'd' + i, slug: 's' + i })) } });

  /* ---------- Asana itself ---------- */
  const many = (k, o) => Array.from({ length: k }, (_, i) => task('o' + i, (i + 20) + ' Other St', (o && o.market) || 'NYC'));
  for (const [name, o] of [['a live one', {}], ['a finished one in the Graveyard', { completed: true, section: 'Graveyard' }], ['a sold one', { section: 'Sold' }], ['a rental', { fields: { 'Sale/Rent': 'For Rent' } }]])
    await refused('Asana has it: ' + name, S.inAsana, { tasks: [task('t600', '7 Made Up Rd - 2', 'NYC', o)] });
  {
    const r = await refused('Asana has it past the first hundred', S.inAsana, { tasks: many(150).concat(task('t600', '7 Made Up Road - 2', 'NYC')) });
    check('read page by page', r.a.calls.filter(c => c === 'GET /projects/P1/tasks').length, 2);
    await passes('a long project is read through, not refused', { tasks: many(250) });
  }
  await refused('a task with no Deal Side there', S.unclear, { tasks: [task('t600', '7 Made Up Rd - 2', 'NYC', { fields: { 'Deal Side': null } })] });
  await refused('a task with no Sale/Rent', S.unclear, { tasks: [task('t600', '7 Made Up Rd - 2', 'NYC', { fields: { 'Sale/Rent': null } })] });
  await refused('a buyer\'s task there', S.unclear, { tasks: [task('t600', '7 Made Up Rd - 2', 'NYC', { fields: { 'Deal Side': 'Buy Side' } })] });
  await refused('its unit unmarked', S.unclear, { tasks: [task('t600', '7 Made Up Rd 2', 'NYC')] });
  await refused('a surer one on a later page wins over an unsure one', S.inAsana, { tasks: [task('t601', '7 Made Up Rd 2', 'NYC')].concat(many(120), task('t600', '7 Made Up Rd - 2', 'NYC')) });
  await passes('a [Duplicate] is passed by', { tasks: [task('t600', '7 Made Up Rd - 2, [Duplicate]', 'NYC')] });
  await passes('another unit in Asana', { tasks: [task('t600', '7 Made Up Rd - 3', 'NYC')] });
  await passes('another town in Asana (NJ)', { market: 'NJ', p: { city: 'Oakton' }, tasks: [task('t600', '7 Made Up Rd - 2', 'NJ', { fields: { [CITY]: 'Elmville' } })] });
  await passes('another market\'s project is not read', { tasks: [task('t600', '7 Made Up Rd - 2', 'NJ')] });
  await refused('more pages than the cap', S.many, { endless: true });
  {
    const r = await refused('Asana can\'t be read', S.away, { listDown: true });
    check('the log says so', r.logs.length, 0);
  }

  /* ---------- the day, the people, the write ---------- */
  await refused('the day\'s thirty are used', S.cap, { count: '{"day":"2027-03-10","n":30}' });
  await passes('the thirtieth goes; yesterday\'s count is not today\'s', { count: '{"day":"2027-03-10","n":29}' });
  await passes('a new day', { count: '{"day":"2027-03-09","n":30}' });
  await refused('a damaged count', S.count, { count: '{oops' });
  await refused('over fifty people would be told', 'that would tell 51 people at once, and the limit is 50', { followers: 51 });
  await passes('fifty is allowed', { followers: 50 });
  {
    const landed = (how) => ({ put: (a, t, d) => { t.name = d.name; return how; } });
    for (const [name, how] of [['no answer', 'network'], ['a server error', 500]]) await passes(name + ', but it landed', landed(how));
    let r = await go({ put: () => 500 });
    check('a server error and it is not there yet: it may still land, so never "did not save it"', r.is, ['failed', S.maybe, 1]);
    r = await go({ put: () => 'network' });
    check('no answer and it is not there yet: the same', r.is, ['failed', S.maybe, 1]);
    r = await go({ put: () => 'nothing' });
    check('an answer that says nothing is looked at again', r.is, ['failed', S.unsaved, 1]);
    r = await go({ put: () => 500, getFails: a => a.puts.length > 0 });
    check('no answer, and the read back fails too', [r.is, r.T.changes.length], [['failed', S.maybe, 1], 0]);
    r = await go({ put: (a, t) => { t.name = 'Something else'; return 500; } });
    check('something else is there afterwards', r.is, ['failed', S.maybe, 1]);
    r = await go({ put: () => 400 });
    check('refused by Asana: said so, not read back', [r.is, r.a.calls.filter(c => c === 'GET /tasks/500').length], [['failed', S.no, 1], 2]);
    r = await go({ put: (a, t) => { t.name = '11 Made Up Rd - 2'; return 429; } });
    check('busy, and renamed by hand during the wait: not written over', [r.is, r.a.tasks['500'].name], [['failed', S.renamed, 1], '11 Made Up Rd - 2']);
    r = await go({ put: a => (a.puts.length === 1 ? 429 : null) });
    check('busy once: sent again, and done', r.is, ['done', null, 2]);
    r = await go({ failUpdate: (t, patch) => t === 'asana_writes' && patch.status === 'done' });
    check('written, but the row can\'t be marked: left half-done, never sent again', [r.is, r.result], [['working', null, 1], { done: 0, failed: 1 }]);
    r.db.failUpdate = null;
    await r.run();
    check('and the next run finds it there', [r.row.status, r.a.puts.length, r.T.changes.length], ['done', 1, 1]);
  }

  /* ---------- left half-done by a restart, and old rows ---------- */
  {
    let r = await go({ row: { status: 'working' }, live: '7 Made Up Rd - 2' });
    check('half-done and there: done, noted once, never sent', [r.is, r.T.changes.length, r.sent], [['done', null, 0], 1, ['w1']]);
    const looked = new Set();
    r = await go({ row: { status: 'working' }, looked });
    await r.run(); await r.run();
    check('half-done, not there yet: asked once, left as it is', [r.is, r.a.calls.length], [['working', null, 0], 1]);
    r = await go({ row: { status: 'working', asked_at: ago(11) } });
    check('half-done for ten minutes and not there: nobody knows', r.is, ['failed', S.unsure, 0]);
    r = await go({ row: { status: 'working', asked_at: ago(11) }, live: '7 Made Up Rd - 2', sw: null });
    check('half-done is looked at with the switch off too', r.is, ['done', null, 0]);
    r = await go({ row: { asked_at: ago(11) }, sw: null });
    check('an old waiting row is failed with the switch off, and nothing is asked of Asana', [r.is, r.a.calls], [['failed', S.old, 0], []]);
  }

  /* ---------- the switch ---------- */
  for (const [name, sw] of [['no file', null], ['no names', { on: true, markets: ['NYC'] }], ['names as a word', { on: true, markets: ['NYC'], names: 'true' }], ['on is not true', { on: false, markets: ['NYC'], names: true }]]) {
    const r = await go({ sw });
    check('off (' + name + '): the row waits, Asana is not asked, and no row is made', [r.is, r.a.calls, r.db.said], [['waiting', null, 0], [], []]);
  }
  check('the queue takes name rows only while on', [/,name\)$/.test(AW.queueFilter(null, null, null, { on: true })), /name/.test(AW.queueFilter(null, null, null, { on: false }))], [true, false]);
  {
    const look = async sw => {
      const dir = fs.mkdtempSync(path.join(HOME, 'l-'));
      if (sw) fs.writeFileSync(path.join(dir, 'fix-write.json'), JSON.stringify(sw));
      return asanaWritePoll({ asanaToken: 'tok', home: dir }, fakeDb({ asana_writes: [{ id: 'w', status: 'waiting', field: 'name' }], notices: [] }))();
    };
    check('the fifteen-second look starts the writer for one only while on', [await look({ on: true, markets: ['NYC'], names: true }), await look({ on: true, markets: ['NYC'] })], [true, false]);
    const state = { at: 0 }, updates = [], db = { upsert: async () => {}, update: async (t, m, p) => updates.push([m.kind, p.detail]) };
    await AD.sayNameSwitch(db, { on: false, markets: [] }, NOW, state);
    await AD.sayNameSwitch(db, { on: false, markets: [] }, new Date(NOW.getTime() + 600000), state);
    check('off is said once, over a row that is there', updates, [['name-write', 'off']]);
  }

  /* ---------- two in one run ---------- */
  {
    const second = { id: 'w2', property_id: 'two', task_gid: '700', field: 'name', value: { from: '11 Made Up Rd', to: '7 Made Up Rd - 2', address: '7 Made Up Rd', unit: '2' }, status: 'waiting', asked_by: 'Kim', asked_at: ago(0.5) };
    const first = { id: 'w1', property_id: 'me', task_gid: '500', field: 'name', value: { from: '9 Made Up Rd - 2', to: '7 Made Up Rd - 2', address: '7 Made Up Rd', unit: '2' }, status: 'waiting', asked_by: 'Sam', asked_at: ago(1) };
    const two = extra => ({ T: { asana_writes: [copy(first), Object.assign(copy(second), extra)] }, props: [home({ id: 'two', gid: '700', name: '11 Made Up Rd', address: '11 Made Up Rd' })], tasks: [task('700', '11 Made Up Rd', 'NYC')] });
    let r = await go(two({}));
    check('two asking for the same address: the first goes, the second finds it taken', [r.T.asana_writes.map(w => [w.status, w.error || null]), r.a.puts.length], [[['done', null], ['failed', S.inAsana]], 1]);
    r = await go(two({ value: { from: '11 Made Up Rd', to: '13 Made Up Rd', address: '13 Made Up Rd', unit: '' } }));
    check('two different: both go, and both are counted', [r.T.asana_writes.map(w => w.status), r.a.puts.length, JSON.parse(fs.readFileSync(path.join(r.dir, 'name-write-count.json'), 'utf8')).n], [['done', 'done'], 2, 2]);
  }

  /* ---------- the name fix leaves it alone ---------- */
  {
    const prop = { id: 'me', asana_gid: '500', market: 'NJ', kind: 'sale', side: 'list', stage: 'Active', created_at: ago(9000), core: {}, asana: { name: '512 Laurel Road', fields: {} } };
    const fix = async rows => {
      const db = fakeDb({ properties: [prop], asana_writes: rows, changes: [] }), a = fakeAsana({ 500: task('500', '512 Laurel Road', 'NYC') }, {});
      let reads = 0; const sel = db.select;
      db.select = (t, ...x) => { if (t === 'asana_writes') reads++; return sel(t, ...x); };
      NF.wake();
      const out = await NF.fixNames({ db, cfg: { asanaNameFix: true, asanaToken: 'tok' }, fetch: a.fetch, now: NOW });
      return [out.done, a.calls.length > 0, reads];
    };
    const w = o => Object.assign({ task_gid: '500', field: 'name', status: 'waiting', asked_at: ago(1), done_at: null }, o);
    check('with no ask it renames', await fix([]), [1, true, 1]);
    for (const [name, o] of [['waiting', {}], ['being sent', { status: 'working' }], ['done a moment ago', { status: 'done', asked_at: ago(30), done_at: ago(9) }]])
      check('name fix: left alone while ' + name, await fix([w(o)]), [0, false, 1]);
    for (const [name, o] of [['a dead waiting row', { asked_at: ago(11) }], ['done over ten minutes ago', { status: 'done', done_at: ago(11) }], ['a failed one', { status: 'failed', done_at: ago(1) }], ['another task\'s', { task_gid: '501' }]])
      check('name fix: not held by ' + name, await fix([w(o)]), [1, true, 1]);
    const db = fakeDb({ properties: [prop], asana_writes: [w({})], changes: [] }), a = fakeAsana({ 500: task('500', '512 Laurel Road', 'NYC') }, {}), cfg = { asanaNameFix: true, asanaToken: 'tok' };
    NF.wake();
    await NF.fixNames({ db, cfg, fetch: a.fetch, now: NOW });
    const later = await NF.fixNames({ db, cfg, fetch: a.fetch, now: new Date(NOW.getTime() + 11 * 60000) });
    check('name fix: a held task does not put the run to rest', later.done, 1);
  }

  fs.rmSync(HOME, { recursive: true, force: true });
  console.log(pass + ' passed, ' + fail + ' failed');
  process.exitCode = fail ? 1 : 0;
})().catch(e => { console.log(e); process.exitCode = 1; });
