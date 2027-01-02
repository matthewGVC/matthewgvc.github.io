/* ============================================================
   Start a development, the desktop app's side (helper/dev-make.js, R12) and the rules it shares with the page
   (assets/js/dev-start.js): a made-up database, a made-up Drive in a temp folder and a stand-in Asana that counts what it is sent.
   Every address and number here is made up. Nothing real is reached.

     node scripts/test-dev-make.js
   ============================================================ */
'use strict';
const { filtersOf } = require('../helper/supabase.js');
require('./pretend-clock.js').pin('2027-01-01T17:00:00Z');   // the start dates below are fixed ones, so the day is fixed too

const fs = require('fs'), os = require('os'), path = require('path');

/* a wrapped fs: the maker may only mkdir, and write its one count file */
const forbidden = [], crash = { left: Infinity, dead: false };
const guard = { on: false, file: null };
['renameSync', 'rmSync', 'unlinkSync', 'rmdirSync', 'copyFileSync', 'writeFileSync', 'truncateSync', 'appendFileSync'].forEach(k => {
  const orig = fs[k];
  fs[k] = function () { if (guard.on && !(k === 'writeFileSync' && arguments[0] === guard.file)) forbidden.push(k + ' ' + arguments[0]); return orig.apply(this, arguments); };
});
/* the app stopping: after `left` more things done, everything it touches throws until it is started again */
const gone = () => Object.assign(new Error('the app stopped'), { crashed: true });
function tick() { if (crash.dead) throw gone(); }
function did() { if (--crash.left <= 0) { crash.dead = true; throw gone(); } }
const mk = fs.mkdirSync;
fs.mkdirSync = function () { if (guard.on) tick(); const r = mk.apply(this, arguments); if (guard.on) did(); return r; };

const M = require('../helper/dev-make.js');
const F = require('../assets/js/dev-start.js');

let pass = 0;
const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}

/* the columns each table really has, read out of the migrations */
const COLS = {};
fs.readdirSync(path.join(__dirname, '..', 'supabase', 'migrations')).sort().forEach(f => {
  const sql = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'migrations', f), 'utf8').replace(/--.*$/gm, '');
  for (const m of sql.matchAll(/create table (?:if not exists )?(?:public\.)?(\w+)\s*\(([\s\S]*?)\r?\n\);/gi))
    COLS[m[1]] = m[2].split('\n').map(l => (/^\s*(\w+)\s+\w/.exec(l) || [])[1]).filter(c => c && !/^(primary|unique|check|constraint|foreign|references|or|and)$/i.test(c));
  for (const m of sql.matchAll(/alter table (?:only )?(?:public\.)?(\w+)([\s\S]*?);/gi))
    for (const c of m[2].matchAll(/add column (?:if not exists )?(\w+)/gi)) (COLS[m[1]] = COLS[m[1]] || []).push(c[1]);
});
const known = (table, names) => names.forEach(n => { if (!COLS[table] || COLS[table].indexOf(n) === -1) throw Object.assign(new Error('column ' + table + '.' + n + ' does not exist'), { status: 400 }); });

function fakeDb(D, o) {
  o = o || {};
  const same = (row, m) => Object.keys(m || {}).every(k => String(row[k]) === String(m[k]));
  const copy = x => JSON.parse(JSON.stringify(x));
  const db = {
    writes: [], reads: [],
    async select(table, m, cols, opts) {
      tick(); db.reads.push(table);
      if (o.onSelect) o.onSelect(table);
      const want = !cols || cols === '*' ? null : cols.split(',').map(c => { const x = /^(?:(\w+):)?(\w+)(?:->>?(\w+))?$/.exec(c.trim()); return { as: x[1] || x[3] || x[2], col: x[2], key: x[3] }; });
      known(table, Object.keys(m || {}).concat((want || []).map(w => w.col)));
      let rows = (D[table] || []).filter(r => same(r, m));
      filtersOf((opts && opts.where) || []);   // the real client's own rule
      ((opts && opts.where) || []).forEach(w => {
        const s = /^(\w+)=in\.\((.+)\)$/.exec(w), l = /^(.+)=ilike\.(% )?(\d+ ?)%$/.exec(w), g = /^(\w+)=gt\.(.+)$/.exec(w);
        if (l) rows = rows.filter(r => String((l[1] === 'label' ? r.label : (r.core || {}).address) || '')[l[2] ? 'includes' : 'startsWith']((l[2] ? ' ' : '') + l[3]));
        else if (s) rows = rows.filter(r => s[2].split(',').indexOf(String(r[s[1]])) !== -1);
        else if (/^\w+=is\.null$/.test(w)) rows = rows.filter(r => r[w.split('=')[0]] == null);
        else if (g) rows = rows.filter(r => r[g[1]] && Date.parse(r[g[1]]) > Date.parse(g[2]));
        else throw new Error('a filter the test does not know: ' + w);
      });
      if (opts && opts.order) rows = rows.slice().sort((a, b) => (a.asked_at < b.asked_at ? -1 : 1) * (/desc/.test(opts.order) ? -1 : 1));
      if (opts && opts.limit) rows = rows.slice(0, opts.limit);
      return copy(want ? rows.map(r => { const out = {}; want.forEach(w => { out[w.as] = w.key ? (r[w.col] || {})[w.key] : r[w.col]; }); return out; }) : rows);
    },
    async update(table, m, patch, opts) {
      tick(); known(table, Object.keys(patch).concat(Object.keys(m)));
      if (o.before) o.before(table, m, patch);
      const rows = (D[table] || []).filter(r => same(r, m));
      if (opts && opts.version !== undefined && (!rows[0] || rows[0].version !== opts.version)) throw Object.assign(new Error('conflict'), { name: 'ConflictError' });
      if (table === 'dev_requests') rows.forEach(r => {   // the guard trigger of 0054
        if (['done', 'cleared'].indexOf(r.status) !== -1 && patch.status && patch.status !== r.status) throw new Error('finished');
        if ((r.step === 'sending' || r.step === 'making') && patch.status === 'waiting') throw new Error('may have been made');
      });
      rows.forEach(r => { Object.assign(r, copy(patch)); if (r.version) r.version++; });
      db.writes.push([table, patch]); did();
      if (o.after) o.after(table, m, patch);
      return copy(rows);
    },
    async insert(table, list) {
      tick();
      [].concat(list).forEach(r => {
        known(table, Object.keys(r));
        if (o.beforeInsert) o.beforeInsert(table, r);
        if (table === 'dev_projects' && D[table].some(x => x.slug === r.slug || x.id === r.id)) throw Object.assign(new Error('POST failed (409)'), { status: 409 });
        (D[table] = D[table] || []).push(Object.assign(table === 'changes' ? {} : { version: 1, folder_state: 'unlinked' }, copy(r)));
      });
      db.writes.push([table, list]); did();
      return copy([].concat(list));
    }
  };
  return db;
}

const NJ = 'GVC - New Jersey/New Development', FL = 'GVC - Florida/New Development';
const roots = [];
function drive(list) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-devmake-')); roots.push(root);
  [NJ, FL].concat(list || []).forEach(d => {
    const file = d.startsWith('file:'), abs = path.join(root, ...d.replace('file:', '').split('/'));
    mk(file ? path.dirname(abs) : abs, { recursive: true });
    if (file) fs.writeFileSync(abs, 'x');
  });
  return root;
}
function tree(root, at) {
  const out = [];
  (function walk(d, rel) { if (fs.existsSync(d)) fs.readdirSync(d, { withFileTypes: true }).forEach(e => { const r = rel ? rel + '/' + e.name : e.name; out.push(r); if (e.isDirectory()) walk(path.join(d, e.name), r); }); })(path.join(root, ...(at || NJ).split('/')), '');
  return out.sort();
}

/* a stand-in Asana. a.answer(n) decides what the n-th request gets; every request is counted, with what was really made */
function asana(o) {
  o = o || {};
  const a = {
    sent: [], refused: 0, reads: [], projects: (o.projects || []).slice(), job: null, looks: 0,
    template: Object.assign({ gid: '901', name: '🏠 Sample House Template', team: { gid: '77' }, requested_dates: [{ gid: '1', name: 'Project Start Date' }] }, o.template || {}),
    async get(p, q, opts) {
      tick(); a.reads.push(p);
      if (o.onRead) await o.onRead(p, a);
      if (p === '/project_templates/901') return [a.template];
      if (p === '/project_templates/902') return [{ gid: '902', name: 'Sample Building Template', team: { gid: '77' }, requested_dates: [] }];
      if (p === '/teams/77/projects') { if (opts.maxPages !== 5) throw new Error('no page cap'); if (a.manyPages) throw new Error('Asana sent more than 5 pages'); if (a.down) throw new Error('Asana couldn\'t be reached'); return a.projects; }
      if (/^\/jobs\//.test(p)) {
        a.looks++;
        if (o.jobError) throw Object.assign(new Error('x'), { status: o.jobError });
        const ready = o.never || (a.clock() - a.madeAt < (o.takes || 0)) ? null : o.jobFails ? 'failed' : 'succeeded';
        return [{ gid: '555', status: ready || 'in_progress', new_project: ready === 'succeeded' ? { gid: '8000' } : null }];
      }
      throw new Error('not expected: ' + p);
    },
    async instantiate(gid, data) {
      tick(); a.sent.push([gid, data]);
      const no = o.refuse && o.refuse[a.sent.length - 1];
      if (no) { if (M.REFUSED.indexOf(no) !== -1) a.refused++; throw Object.assign(new Error('no'), no === 'silent' ? {} : { status: no }); }
      a.madeAt = a.clock();
      if (!o.jobFails) a.projects.push({ gid: '8000', name: data.name, created_at: new Date(a.clock() - (o.early || 0)).toISOString() });
      did();
      return o.noGid ? {} : { gid: '555', status: o.takes || o.never ? 'not_started' : o.jobFails ? 'failed' : 'succeeded', new_project: o.takes || o.never || o.jobFails ? null : { gid: '8000' } };
    }
  };
  return a;
}

const ON = { on: true, markets: ['NJ', 'FL'], existing: false, privacy: 'private_to_team', templates: { house: { gid: '901', name: 'Sample House Template' }, building: { gid: '902', name: 'Sample Building Template' } } };
let n = 0;
const uid = () => '00000000-0000-4000-8000-' + String(++n).padStart(12, '0');
const ask = r => Object.assign({ id: uid(), asked_by: 'u1', ask: 'new', market: 'NJ', kind: 'house', name: '12 Sample St', address: '12 Sample St', town: 'Red Bank', homes: 1, units: null, start_on: null, notices_ok: !!(r && r.start_on), confirmed_new: false,
  pipeline: [], listing_id: null, dev_project_id: null, status: 'waiting', step: null, sent_name: null, team_gid: null, job_gid: null, project_gid: null, sent_at: null, check_asked_at: null, checked_at: null, check_found: null,
  cleared_at: null, message: null, asked_name: 'James', asked_at: '2026-12-22T15:00:' + String(n % 60).padStart(2, '0') + 'Z' }, r);
const dev = r => Object.assign({ id: uid(), slug: 's' + n, label: 'Sample', market: 'NJ', status: 'active', archived_at: null, facts: {}, drive_folder: null, folder_state: 'unlinked', asana_project_gid: null, house_listing_id: null, version: 1 }, r);
const home = r => Object.assign({ id: uid(), slug: 'h' + n, label: '12 Sample St', stage: 'Prep', side: 'list', market: 'NJ', version: 1, dev_project_id: null, core: { address: '12 Sample St', city: 'Red Bank' }, asana: { section: '🏗️TJ New Dev' } }, r);
const line = r => Object.assign({ asana_gid: String(4000 + (++n)), name: '🚧 12 Sample St', town: 'Red Bank', state: 'NJ', units: 1, dev_project_id: null, gone_at: null, lot: null }, r);

/* one world: tables, Drive, Asana, a clock that moves when the maker sleeps, and a maker over them */
function world(o) {
  o = o || {};
  const w = { D: Object.assign({ dev_requests: [], dev_projects: [], dev_pipeline: [], properties: [], changes: [], members: [{ user_id: 'u1', name: 'Sam Ops', active: true, role: 'ops', market: 'NJ', markets: ['NJ', 'FL'] }] }, o.D || {}), root: o.root || drive(o.drive), a: o.asana || asana(), now: Date.parse('2026-12-22T15:00:00Z'), logs: [], sleeps: [] };
  w.a.clock = () => w.now;
  w.sw = path.join(w.root, 'start-dev.json'); w.count = path.join(w.root, 'count.json');
  w.set = s => { const was = guard.on; guard.on = false; if (s) fs.writeFileSync(w.sw, JSON.stringify(s)); else fs.rmSync(w.sw, { force: true }); guard.on = was; };
  w.set(o.sw === undefined ? ON : o.sw);
  w.n = () => { try { return JSON.parse(fs.readFileSync(w.count, 'utf8')).n; } catch (e) { return 0; } };
  w.db = fakeDb(w.D, o.db);
  w.maker = () => M.createDevMaker({ db: w.db, driveRoot: w.root, asana: w.a, instantiate: w.a.instantiate, switchFile: w.sw, countFile: w.count, now: () => new Date(w.now),
      sleep: async t => { tick(); w.sleeps.push(t); w.now += t; if (o.onSleep) o.onSleep(w); }, log: x => w.logs.push(x) });
  w.run = async () => {
    const m = w.maker();
    guard.on = true; guard.file = w.count;
    try { await m.runAll(); } finally { guard.on = false; }
    w.now += 1000;
    return w.D.dev_requests[0];
  };
  /* the maker's own timer, played by hand for so many seconds */
  w.timer = async (m, seconds) => { guard.on = true; guard.file = w.count; try { for (let t = 0; t < seconds; t += 15) { await m.look(); w.now += 15000; } } finally { guard.on = false; } };
  /* what retry_dev_request and check_dev_request do in 0054 */
  w.retry = r => { if (r.status !== 'failed' || r.step === 'sending' || r.step === 'making') return false; Object.assign(r, { status: 'waiting', step: null, message: null, sent_name: null, team_gid: null, sent_at: null, job_gid: null, check_asked_at: null, checked_at: null, check_found: null }); return true; };
  w.askCheck = r => { r.check_asked_at = new Date(w.now).toISOString(); };
  return w;
}
const say = r => [r.status, r.step, r.message];
const only = (a, b) => a.sent.length - a.refused;

(async () => {
  /* ---------- whoever asked may have gone since ---------- */
  {
    const may = async (members, r, change) => { const w = world({ D: Object.assign({ dev_requests: [ask(Object.assign({ start_on: '2027-01-04' }, r))] }, members ? { members } : {}), db: change }); const x = await w.run(); return [x.status, x.message, w.D.dev_projects.length, w.a.sent.length]; };
    const M = o => [Object.assign({ user_id: 'u1', name: 'Sam Ops', active: true, role: 'ops', market: 'NJ', markets: ['NJ'] }, o)], NO = ['failed', F.SAY.person, 0, 0];
    check('a start that waited while its person was taken off the team, lost the market or the role, or is nobody: nothing is made', [await may(M({ active: false })), await may(M({ markets: ['FL'], market: 'FL' })), await may(M({ role: 'team' })), await may(null, { asked_by: null })], [NO, NO, NO, NO]);
    check('...an admin, whatever their market: it goes on', (await may(M({ role: 'admin', market: null, markets: null })))[2], 1);
    { const w = world({ D: { dev_requests: [ask({ start_on: '2027-01-04', status: 'waiting', step: 'folder' })], members: M({ active: false }) } }), x = await w.run(); check('...one taken up again keeps how far it got, so its page and folder are not called unmade', [x.status, x.step], ['failed', 'folder']); }
    let n = 0; const late = await may(null, null, { onSelect: t => { if (t === 'members' && ++n === 2) throw new Error('down'); } }); check('...asked again right before Asana: unreadable, so no project is asked for', [late[0], late[1], late[3], n], ['failed', F.SAY.noRecords, 0, 2]);
  }
  /* ---------- nobody was told how many notices it could send (Matt, 2027-01-01) ---------- */
  {
    const go = async r => { const w = world({ D: { dev_requests: [ask(r)] } }), x = await w.run(); return { w, x, made: [w.D.dev_projects.length, tree(w.root).length === tree(world({}).root).length, w.a.sent.length] }; };
    const un = await go({ start_on: '2027-02-01', notices_ok: false });
    check('a start with a day and no second press: no page, no folder, no project, and it says to reload', [un.x.status, un.made, /^The page has to say first how many Asana notices .*Nothing was sent to Asana\. Reload the page, then try again\.$/.test(un.x.message)], ['failed', [0, true, 0], true]);
    check('...the mark missing altogether, or not exactly true: the same', [(await go({ start_on: '2027-02-01', notices_ok: undefined })).made[2], (await go({ start_on: '2027-02-01', notices_ok: 'yes' })).made[2]], [0, 0]);
    un.x.status = 'waiting'; un.x.notices_ok = true; un.x.message = null; await un.w.run(); check('...tried again with the second press: it is made, once', [un.w.D.dev_projects.length, un.w.a.sent.length], [1, 1]);
    check('a start with no day copies nothing, so it needs no mark', (await go({ start_on: null, notices_ok: false })).x.status, 'done');
    const w = world({ D: { dev_projects: [dev({ label: '12 Sample St', facts: { kind: 'sfh', homes: 1 } })], dev_requests: [] } }); w.D.dev_requests.push(ask({ ask: 'project', kind: null, dev_project_id: w.D.dev_projects[0].id, start_on: '2027-02-01', notices_ok: false })); const x = await w.run();
    check('Make its Asana project without it: nothing is asked of Asana', [x.status, /^The page has to say first/.test(x.message), w.a.sent.length], ['failed', true, 0]);
  }
  /* ---------- 3. the rules the page and the app share ---------- */
  {
    const form = f => Object.assign({ market: 'NJ', kind: 'house', address: '12 Sample St', town: 'Red Bank' }, f);
    check('nothing wrong with a house, two houses and a building', [F.problem(form()), F.problem(form({ kind: 'two' })), F.problem(form({ market: 'FL', kind: 'building', name: 'Sample House', units: '12', startOn: '2027-01-04' }))], [null, null, null]);
    check('New York is not offered, nor is an unknown kind', [F.offered(), F.problem(form({ market: 'NYC' })), F.problem(form({ kind: 'shed' }))], [['NJ', 'FL'], 'Pick a market.', 'Say what it is.']);
    check('an address is asked for, a building with a name too', [F.problem(form({ address: '' })), F.problem(form({ kind: 'building', name: 'Sample House', address: ' ' })), F.problem(form({ address: 'Sample St' }))],
      ['Type its street address.', 'Type its street address.', 'Start the address with its number, like 12 Main St.']);
    check('a unit or a house number in the address is refused', F.problem(form({ address: '12 Sample St #4' })), 'Type the street address alone, like 12 Main St.');
    check('a unit straight after the street is refused too, a road\'s number isn\'t', ['12 Sample St 4B', '12 Sample Ave. 7', '12 Sample Street PH2', '12 Route 35', '100 Highway 35', '12 Avenue B', '12 County Rd 520', '12 State Road 7', '12 Co Rd 520', '12 Cty. Rd. 520', '12 Township Road 9'].map(address => F.problem(form({ address })) === null), [false, false, false, true, true, true, true, true, true, true, true]);
    check('12000 homes: too many, never cut to 1200', /up to 5,000/.test(F.problem(form({ kind: 'building', units: '12000' }))), true);
    check('the start\'s two years are counted in New York\'s day, whatever the hour', ['2026-12-22T23:00:00Z', '2026-12-23T01:00:00Z', '2026-12-23T05:30:00Z'].map(now => F.startProblem('2024-12-22', now) === null), [true, true, false]);
    check('a name that can\'t be a folder, units, a day', [!!F.problem(form({ kind: 'building', name: '../Up' })), !!F.problem(form({ kind: 'building', name: 'Offer House' })), !!F.problem(form({ kind: 'building', units: 'ten' })) && F.problem(form({ kind: 'building', units: '5000' })) === null && /up to 5,000/.test(F.problem(form({ kind: 'building', units: '5001' }))), !!F.problem(form({ startOn: '2027-02-30' }))], [true, true, true, true]);
    const NOW = '2026-12-22T15:00:00Z', when = d => F.problem(form({ startOn: d }), NOW);
    check('the town is asked for', [F.problem(form({ town: ' ' })), F.problem(form({ kind: 'building', name: 'Sample House', town: '' }))], ['Type its town.', 'Type its town.']);
    check('a start no more than two years back or five ahead', [when('2024-12-22'), when('2031-12-22'), when('2024-12-21'), when('2031-12-23')], [null, null, F.SAY.startRange, F.SAY.startRange]);
    check('a full stop or a comma at the end of the street is nobody\'s mistake', [F.problem(form({ address: '12 Main St.' })), F.problem(form({ address: '12 Main St. , ' })), F.rowOf(form({ address: '12 Main St.,' })).address, F.rowOf(form({ address: '12 Main St.' })).name, F.problem(form({ kind: 'building', name: 'Sample Co.' })), F.rowOf(form({ kind: 'building', name: 'Sample Co.' })).name], [null, null, '12 Main St', '12 Main St', null, 'Sample Co']);
    check('but a town typed after a comma still is', F.problem(form({ address: '12 Main St, Madeup' })), 'Type the street address alone, like 12 Main St.');
    check('what is usual where', [F.defaultKind('NJ'), F.defaultKind('FL'), F.defaultKind('NYC')], ['house', 'building', null]);
    check('the row for the database', F.rowOf(form({ address: ' 12  Sample St ', units: 9, pipeline: [{ gid: 41 }] })), { ask: 'new', market: 'NJ', kind: 'house', name: '12 Sample St', address: '12 Sample St', town: 'Red Bank', units: null, start_on: null, confirmed_new: false, pipeline: [{ gid: '41' }] });

    const at = (label, more) => dev(Object.assign({ label, facts: { town: 'Red Bank' } }, more));
    const cmp = (f, d) => { const r = F.compare(form(f), [d]); return r.stop ? 'stop' : r.near.length ? 'near' : 'none'; };
    check('spellings: the same street written another way stops', [cmp({}, at('12 Sample Street')), cmp({ address: '12 N Sample Ave' }, at('12 North Sample Avenue')), cmp({ town: '' }, at('12 Sample St.'))], ['stop', 'stop', 'stop']);
    check('a title with more in it than the address asks: a name before it, an emoji, its town with no comma', ['Sample House - 12 Sample St', '🏠 12 Sample Street', '12 Sample St Red Bank', 'Sample House - 12 Sample Ave', 'Sample House - 112 Sample St'].map(t => cmp({}, at(t, { facts: { town: 'Red Bank' } }))), ['near', 'near', 'near', 'none', 'none']);
    check('one letter out, or the same number, asks', [cmp({ address: '315 Foreman Ave' }, at('315 Forman Ave')), cmp({}, at('12 Other Rd')), cmp({}, at('14 Other Rd'))], ['near', 'near', 'none']);
    check('the street of a building known by a name is looked at', cmp({}, at('Sample House', { facts: { address: '12 Sample St', town: 'Red Bank' } })), 'stop');
    check('and one the code\'s own list gives a street', cmp({ market: 'FL', address: '102 SE 5th Avenue', town: '' }, at('Casa Avenida', { slug: 'casa-avenida', market: 'FL' })), 'stop');
    check('a building\'s name, accents and emoji off', cmp({ kind: 'building', name: 'Le Rêve Sample', address: '9 New St' }, at('🏗️ Le Reve Sample')), 'stop');
    check('the same name in another town only asks', cmp({ kind: 'building', name: 'The Sample', address: '9 New St' }, at('The Sample', { facts: { town: 'Brick' } })), 'near');
    check('the same street: another town only asks, another state is another place, a town nobody knows stops',
      [cmp({}, at('12 Sample St', { facts: { town: 'Brick' } })), cmp({}, at('12 Sample St', { market: 'FL', facts: {} })), cmp({}, at('12 Sample St', { facts: {} }))], ['near', 'none', 'stop']);
    check('a possible return, a finished and an archived one', [{ status: 'dormant' }, { status: 'finished' }, { archived_at: '2026-01-01' }].map(x => F.compare(form(), [at('12 Sample St', x)]).stop.say),
      ['This development is already here: 12 Sample St. Matt can set it to Active on its page.', 'This development is already here: 12 Sample St. It is marked Finished. Ask Matt.', 'This development is already here: 12 Sample St. It is archived. Ask Matt.']);

    const L = [line({ asana_gid: '1' }), line({ asana_gid: '2', name: '12 Sampel St' }), line({ asana_gid: '3', dev_project_id: 'x' }), line({ asana_gid: '4', gone_at: 'x' }), line({ asana_gid: '5', state: 'FL' }), line({ asana_gid: '6', town: 'Brick' })];
    const ln = F.lines(form(), L);
    check('pipeline lines: at the address, and only like it; never a taken, gone or other state\'s one', [ln.same.map(l => l.asana_gid), ln.like.map(l => l.asana_gid)], [['1'], ['2', '6']]);
    check('...a line whose title holds the address is asked about', F.lines(form(), ['Sample House - 12 Sample St', '12 Sample Street Red Bank', '🚧 Sample House (12 Sample St)', 'Sample House - 14 Sample St'].map((name, i) => line({ asana_gid: String(i), name }))).like.map(l => l.asana_gid), ['0', '1', '2']);
    const S = [line({ asana_gid: '11', name: '🚧 30 Sample Ln - 1', units: 1 }), line({ asana_gid: '12', name: '30 Sample Ln - 2', units: 1 }), line({ asana_gid: '13', name: '32 Sample Ln - 1', units: 1 })];
    check('a split lot\'s line brings its other one', [F.fromLine(S[1], S), F.fromLine(S[2], S).kind], [{ market: 'NJ', kind: 'two', address: '30 Sample Ln', name: '', town: 'Red Bank', units: '', pipeline: [{ gid: '11', lot: '1' }, { gid: '12', lot: '2' }] }, 'house']);
    check('a named line is a building whose street is still to be typed', F.fromLine(line({ asana_gid: '14', name: 'The Sample', state: 'FL', units: 20, town: 'Delray Beach' }), []), { market: 'FL', kind: 'building', address: '', name: 'The Sample', town: 'Delray Beach', units: 20, pipeline: [{ gid: '14' }] });

    const row = (x) => Object.assign({ id: 'p', stage: 'Prep', side: 'list', market: 'NJ', address: '12 Sample St', city: 'Red Bank', section: '🏗️TJ New Dev' }, x);
    const h = (x, f, own) => { const r = F.houses(form(f), [row(x)], own); return r.stop ? 'stop' : r.house ? 'house' : 'none'; };
    check('a house in TJ New Dev becomes its house, emoji or not', [h({}), h({ section: 'TJ New Dev' })], ['house', 'house']);
    check('on the market or under contract stops; sold long ago or off the market doesn\'t', ['Live', 'Accepted offer', 'In contract', 'Sold', 'Off market'].map(stage => h({ stage })), ['stop', 'stop', 'stop', 'none', 'none']);
    check('in Prep elsewhere, or another development\'s, or two houses with one there: stop', [h({ section: '🏠 In Prep to List' }), h({ dev_project_id: 'q' }), h({}, { kind: 'two' })], ['stop', 'stop', 'stop']);
    check('its own house never stops a retry', [h({ dev_project_id: 'me' }, {}, 'me'), h({ dev_project_id: 'me', stage: 'Live' }, {}, 'me')], ['house', 'none']);
    check('a listing whose name holds the address: a person looks, whatever part of it says so', [h({ address: '12 Sample Street Red Bank' }), h({ address: 'Sample House', label: 'Sample House - 12 Sample St' }), h({ address: '🏠 12 Sample St', stage: 'Live' }), h({ address: '12 Sample Street Red Bank', stage: 'Sold' }), h({ address: '12 Sample Street Brick', city: 'Brick' }), h({ address: '12 Sample Street Red Bank', dev_project_id: 'me' }, {}, 'me')], ['stop', 'stop', 'stop', 'none', 'none', 'none']);
    check('...named in the sentence', F.houses(form(), [row({ label: 'Sample House - 12 Sample St', address: 'Sample House' })]).stop, 'A listing here may be this address already: Sample House - 12 Sample St. Ask Matt.');
    check('where listings are looked for', [F.patterns('12 Sample St'), F.patterns('12-14 Sample St'), F.patterns('Sample St')], [['12 *', '* 12 *'], ['12*'], []]);
    check('another town, another state, a buyer\'s deal, one gone from Asana', [h({ city: 'Brick' }), h({ market: 'FL' }), h({ side: 'buy' }), h({ gone: 'x' })], ['none', 'none', 'none', 'none']);

    const nowT = Date.parse('2026-12-22T15:00:00Z'), sr = (detail, ago, ok) => F.switchOf({ ok: ok !== false, detail, checked_at: new Date(nowT - (ago || 0)).toISOString() }, nowT);
    check('the switch, said and read back', [F.wordOf({ on: true, markets: ['FL', 'NJ', 'NYC'], existing: true }), F.wordOf({ on: true, markets: ['NYC'] }), F.wordOf({ on: false, markets: ['NJ'] })], ['on:NJ,FL+existing', null, null]);
    check('a stale row says Matt\'s computer isn\'t running; a fresh one, or none, doesn\'t', [F.switchOf({ ok: true, detail: 'on:NJ', checked_at: new Date(nowT - 16 * 60000).toISOString() }, nowT).away, F.switchOf({ ok: true, detail: 'off', checked_at: new Date(nowT).toISOString() }, nowT).away, F.switchOf(null).away], [true, false, false]);
    check('fresh, stale, off, odd', [sr('on:NJ'), sr('on:NJ,FL+existing'), sr('on:NJ', 16 * 60000), sr('on:NJ', 0, false), sr('off'), sr('on:NYC'), F.switchOf(null)].map(s => s.markets.join() + (s.existing ? '+' : '')), ['NJ', 'NJ,FL+', '', '', '', '', '']);
  }

  /* ---------- the switch file, the count, short names, project names ---------- */
  {
    const d = drive(), f = path.join(d, 'x.json'), put = x => { fs.writeFileSync(f, typeof x === 'string' ? x : JSON.stringify(x)); return M.readDevSwitch(f); };
    check('off with no file, a damaged one, a string for on, no market, New York only', [M.readDevSwitch(path.join(d, 'none')), put('{'), put({ on: 'true', markets: ['NJ'] }), put({ on: true }), put({ on: true, markets: ['NYC'] })].map(s => s.on), [false, false, false, false, false]);
    check('a template with no name, a wrong privacy', (s => [s.templates, s.privacy])(put(Object.assign({}, ON, { privacy: 'open', templates: { house: { gid: '1' }, building: { gid: 'x', name: 'y' } } }))), [{}, null]);
    const c = x => { fs.writeFileSync(f, x); return M.readCount(f, '2026-12-22'); };
    check('the count: none, today, yesterday, tomorrow, damaged', [M.readCount(path.join(d, 'none'), '2026-12-22'), c('{"day":"2026-12-22","n":2}'), c('{"day":"2026-12-21","n":3}'), c('{"day":"2026-12-23","n":0}'), c('{"day":"2026-12-22","n":-1}'), c('x')], [{ n: 0 }, { n: 2 }, { n: 0 }, { bad: true }, { bad: true }, { bad: true }]);
    check('short names: the street, then the town, then a number', [M.slugsFor('12 Main St', 'Red Bank', []).slice(0, 3), M.slugsFor('12 Main St', 'Red Bank', ['12-main-st'])[0], M.slugsFor('12 Main St', 'Red Bank', ['12-main-st', '12-main-st-red-bank'])[0], M.slugsFor('12 Main St', null, ['12-main-st'])[0]],
      [['12-main-st', '12-main-st-red-bank', '12-main-st-red-bank-2'], '12-main-st-red-bank', '12-main-st-red-bank-2', '12-main-st-2']);
    check('never one the code\'s own lists name', ['304-union-ln', 'casa-avenida', 'le-reve', 'the-lumen'].map(s => M.codeSlugs().indexOf(s) !== -1), [true, true, true, true]);
    check('project names that hold the address', ['12 Sample St', '🏗️ 12 Sample Street - Marketing', 'Elm House (12 Sample St.)', 'Marketing: 12 Sample St, Red Bank', '112 Sample St', '12 Sample Ct', '2027-12 plan'].map(x => M.namesPlace(x, '12 Sample St', '12 Sample St')), [true, true, true, true, false, false, false]);
  }

  /* ---------- 4. the row and the folder ---------- */
  const HOUSE = ['Floorplan', 'Photos', 'Photos/1 Raw'];
  {
    const w = world({ D: { dev_requests: [ask()] } }), r = await w.run(), d = w.D.dev_projects[0];
    check('a house, no date: done, with nothing sent to Asana and nothing read there', [say(r), r.dev_project_id === r.id, w.a.sent.length, w.a.reads.length, w.n()], [['done', 'folder', null], true, 0, 0, 0]);
    const less = f => { const o = Object.assign({}, f); delete o.sources; return o; }, BY = { from: 'Matt', by: 'James', on: '2026-12-22' };
    check('each fact typed on the form says who typed it and when (s7)', d.facts.sources, { kind: BY, address: BY, town: BY });
    check('its row', [d.id === r.id, d.slug, d.label, d.market, d.status, less(d.facts), d.drive_folder, d.folder_state], [true, '12-sample-st', '12 Sample St', 'NJ', 'active', { kind: 'sfh', address: '12 Sample St', town: 'Red Bank', homes: 1 }, NJ + '/12 Sample St', 'linked']);
    check('its folders', tree(w.root), ['12 Sample St'].concat(HOUSE.map(f => '12 Sample St/' + f)));
    check('one line in the change log', w.D.changes.map(c => [c.field, c.source, c.dev_project_id === r.id]), [['drive_folder', 'Helper', true]]);
    const before = JSON.stringify(w.D); await w.run();
    check('a second look changes nothing', JSON.stringify(w.D) === before, true);
  }
  {
    const two = [line({ asana_gid: '21', name: '30 Sample Ln - 1' }), line({ asana_gid: '22', name: '30 Sample Ln - 2' })];
    const w = world({ D: { dev_pipeline: two, dev_requests: [ask({ kind: 'two', homes: 2, name: '30 Sample Ln', address: '30 Sample Ln', pipeline: [{ gid: '21', lot: '1' }, { gid: '22', lot: '2' }] })] } }), r = await w.run();
    check('two houses: one row, two homes, both lines linked with their lots', [r.status, w.D.dev_projects.length, w.D.dev_projects[0].facts.homes, w.D.dev_projects[0].facts.pipeline, two.map(l => [l.dev_project_id === r.id, l.lot])], ['done', 1, 2, [{ gid: '21', lot: '1' }, { gid: '22', lot: '2' }], [[true, '1'], [true, '2']]]);
    check('House 1 and House 2, each with its own', tree(w.root), ['30 Sample Ln'].concat(...['House 1', 'House 2'].map(h => ['30 Sample Ln/' + h].concat(HOUSE.map(f => '30 Sample Ln/' + h + '/' + f)))));
  }
  {
    const w = world({ D: { dev_requests: [ask({ market: 'FL', kind: 'building', homes: null, units: 20, name: 'The Sample', address: '9 Sample Ave', town: 'Delray Beach' })] } }), r = await w.run(), d = w.D.dev_projects[0];
    check('a building with a name: its street kept, eight folders', [r.status, d.slug, (({ sources, ...f }) => [Object.keys(sources), f])(d.facts), d.drive_folder, tree(w.root, FL).length], ['done', 'the-sample', [['kind', 'address', 'town', 'units'], { kind: 'multi', address: '9 Sample Ave', town: 'Delray Beach', units: 20 }], FL + '/The Sample', 9]);
  }
  {
    const slug = async (devs, more, db) => { const w = world({ D: { dev_projects: devs, dev_requests: [ask(more)] }, db }); const r = await w.run(); const d = w.D.dev_projects.find(x => x.id === r.id); return d ? d.slug : r.message; };
    check('the short name is taken by an archived row: the town is added; that too: a number', [
      await slug([dev({ slug: '12-sample-st', label: 'Old one', archived_at: '2026-01-01' })]),
      await slug([dev({ slug: '12-sample-st', label: 'Old one' }), dev({ slug: '12-sample-st-red-bank', label: 'Older one' })])], ['12-sample-st-red-bank', '12-sample-st-red-bank-2']);
    check('one the code\'s list names is never used', await slug([], { market: 'FL', kind: 'building', homes: null, name: 'Westwood', address: '9 Sample Ave', town: 'Delray Beach' }), 'westwood-delray-beach');
    let race = 0;
    check('taken in the same moment: the next is tried', await slug([], {}, { beforeInsert(t, r) { if (t === 'dev_projects' && race++ === 0) throw Object.assign(new Error('409'), { status: 409 }); } }), '12-sample-st-red-bank');
    check('five taken in a row: a stop', await slug([], {}, { beforeInsert(t) { if (t === 'dev_projects') throw Object.assign(new Error('409'), { status: 409 }); } }), F.SAY.slug);
    check('the same street in two towns: a page of its own, its link with its town', await slug([dev({ id: 'dBrick', slug: '12-sample-st', label: '12 Sample St', facts: { town: 'Brick' } })], { different_from: ['dev:dBrick'] }), '12-sample-st-red-bank');
    check('and until the person says it is a different one, it stops and names it', /^This may be here already: 12 Sample St, a development\. Nothing was made\./.test(await slug([dev({ slug: '12-sample-st', label: '12 Sample St', facts: { town: 'Brick' } })])), true);
  }
  {
    const h = home(), w = world({ D: { properties: [h, home({ stage: 'Sold', core: { address: '12 Sample St', city: 'Red Bank' } })], dev_requests: [ask()] } }), r = await w.run();
    const said = (w.D.changes || []).filter(c => c.field === 'house_listing_id');
    check('the history says the link was made, as the Asana read would, and by nobody', said.map(c => [c.dev_project_id === r.id, c.old_value, c.new_value === h.id, c.source, c.asked_by || null, c.user_id || null]), [[true, null, true, 'Asana', null, null]]);
    check('the house in TJ New Dev becomes its house, the one sold before stays as it was', [r.status, h.dev_project_id === r.id, w.D.dev_projects[0].house_listing_id === h.id, r.listing_id === h.id, w.D.properties[1].dev_project_id], ['done', true, true, true, null]);
  }
  {
    const stopOf = async (D, more, drv, sw) => { const w = world({ D: Object.assign({}, D, { dev_requests: [ask(more)] }), drive: drv, sw }); const r = await w.run(); return [r.status, r.step, r.message, w.D.dev_projects.filter(d => d.id === r.id).length, w.a.sent.length]; };
    check('an exact one here stops it', await stopOf({ dev_projects: [dev({ label: '12 Sample Street' })] }), ['failed', 'check', 'This development is already here: 12 Sample Street.', 0, 0]);
    const typo = () => ({ dev_projects: [dev({ id: 'dTypo', label: '12 Sampel St', facts: { town: 'Red Bank' } })] });
    check('so does a near one, by name, until the person has said it is a different one', [(await stopOf(typo())).slice(0, 3), (await stopOf(typo(), { different_from: ['dev:dTypo'] }))[0]], [['failed', 'check', 'This may be here already: 12 Sampel St, a development. Nothing was made. If yours is a different one, say so on the page and start it again.'], 'done']);
    check('on the market stops it', await stopOf({ properties: [home({ stage: 'Live' })] }), ['failed', 'check', 'This address is already a listing, on the market or under contract. Ask Matt.', 0, 0]);
    check('a pipeline line at the address that nobody was asked about', (await stopOf({ dev_pipeline: [line()] }))[2], 'The pipeline already has a line for this address: 12 Sample St. Start it again from the form and pick that line.');
    check('unless the person said it is a new one', (await stopOf({ dev_pipeline: [line()] }, { confirmed_new: true }))[0], 'done');
    check('a picked line that is gone, or taken', [(await stopOf({ dev_pipeline: [] }, { pipeline: [{ gid: '5' }] }))[2], (await stopOf({ dev_pipeline: [line({ asana_gid: '5', dev_project_id: 'x' })] }, { pipeline: [{ gid: '5' }] }))[2]], [F.SAY.lineGone, F.SAY.lineTaken]);
    check('more listings than it will read', (await stopOf({ properties: Array.from({ length: 201 }, () => home({ label: '12 Other Rd', core: { address: '12 Other Rd' } })) }))[2], F.SAY.tooMany);
    check('a folder with a file in it stops, before anything is made', await stopOf({}, {}, ['file:' + NJ + '/12 Sample St/plan.pdf']), ['failed', 'check', F.SAY.folderFull(NJ + '/12 Sample St'), 0, 0]);
    check('so does one with a folder of another shape, or a file deep in a starter', [(await stopOf({}, {}, [NJ + '/12 Sample St/House 1']))[1], (await stopOf({}, {}, ['file:' + NJ + '/12 Sample St/Photos/1 Raw/a.jpg']))[1]], ['check', 'check']);
    check('and one spelled another way', (await stopOf({}, {}, [NJ + '/12 Sample Street']))[2], F.SAY.folderLike(NJ + '/12 Sample Street'));
    const LIKE = [NJ + '/Westwood/12 Sample St', NJ + '/4 - 12 Sample St', NJ + '/6A - 12 Sample Street', NJ + '/Westwood/3 - 12 Sample St'];
    check('one level down, or with a number in front: found, and no second one made', await Promise.all(LIKE.map(async p => { const s = await stopOf({}, {}, [p]); return [s[1], s[2] === F.SAY.folderLike(p), s[3]]; })), LIKE.map(() => ['check', true, 0]));
    check('a named building with a number in front', (await stopOf({}, { kind: 'building', homes: null, name: 'Amalfi Sample' }, [NJ + '/4 - Amalfi Sample']))[2], F.SAY.folderLike(NJ + '/4 - Amalfi Sample'));
    check('other folders with numbers don\'t stop it', (await stopOf({}, {}, [NJ + '/12 - Other House', NJ + '/Westwood/14 Sample St', NJ + '/1. Old/Photos']))[0], 'done');
    check('switched off, or not on there: nothing made', [await stopOf({}, {}, [], null), await stopOf({}, {}, [], Object.assign({}, ON, { markets: ['FL'] }))], [['failed', null, F.SAY.off, 0, 0], ['failed', null, 'Starting developments isn’t on for New Jersey.', 0, 0]]);
    const w = world({ D: { dev_requests: [ask()] } }); fs.rmSync(path.join(w.root, 'GVC - New Jersey'), { recursive: true });
    const r = await w.run(); check('Drive isn\'t there', say(r), ['failed', 'check', F.SAY.noDrive]);
  }
  {
    // no date: neither the cap nor the template matters
    const w = world({ sw: Object.assign({}, ON, { templates: {} }), D: { dev_requests: [ask()] } }); fs.writeFileSync(w.count, JSON.stringify({ day: '2026-12-22', n: 3 }));
    check('no date, with the cap reached and no template', (await w.run()).status, 'done');
  }
  {
    // retries: facts edited since are kept, a missing link is finished, a linked folder with files doesn't stop it, a deleted one does
    const r = ask({ status: 'waiting', pipeline: [{ gid: '31' }] }), d = dev({ id: r.id, slug: 'kept', label: '12 Sample St', facts: { kind: 'sfh', town: 'Red Bank', homes: 1, builder: 'Sample Homes' }, drive_folder: NJ + '/12 Sample St', folder_state: 'linked' });
    r.dev_project_id = r.id;
    const w = world({ D: { dev_requests: [r], dev_projects: [d], dev_pipeline: [line({ asana_gid: '31' })] }, drive: ['file:' + NJ + '/12 Sample St/Photos/a.jpg'] }), f = JSON.stringify(d.facts); await w.run();
    check('a retry: facts and slug kept, the line linked, the full folder left alone', [r.status, JSON.stringify(d.facts) === f, d.slug, w.D.dev_pipeline[0].dev_project_id === r.id, tree(w.root)], ['done', true, 'kept', true, ['12 Sample St', '12 Sample St/Photos', '12 Sample St/Photos/a.jpg']]);
    const g = ask({ status: 'waiting' }); g.dev_project_id = g.id;
    { const d2 = dev({ label: '12 Sample St', market: 'FL', facts: { kind: 'sfh', homes: 1 } }), q = ask({ ask: 'project', kind: null, dev_project_id: d2.id, start_on: '2027-02-01' });
      check('moved to another state since: said as that, never "deleted" (s19)', (await world({ D: { dev_requests: [q], dev_projects: [d2] } }).run()).message, F.SAY.movedState); }
    check('a name that opens with a bracket keeps it; a mark before a name goes (s9)', ['[Duplicate] 12 Sample St', '🏗️ 12 Sample St', '- 12 Sample St'].map(F.bare), ['[Duplicate] 12 Sample St', '12 Sample St', '12 Sample St']);
    check('deleted since: a stop, and not made again', [say(await world({ D: { dev_requests: [g] } }).run())], [['failed', 'check', F.SAY.deleted]]);
  }

  {
    // the house in TJ New Dev brings its own folder
    const own = async (p, drv, D) => { const h = home({ drive_folder: p, folder_state: 'linked' }); const w = world({ D: Object.assign({ properties: [h], dev_requests: [ask()] }, D || {}), drive: drv }); const before = tree(w.root); const r = await w.run(); const d = w.D.dev_projects.find(x => x.id === r.id); return [r.status, r.step, r.message, d ? d.drive_folder : null, JSON.stringify(tree(w.root)) === JSON.stringify(before)]; };
    const at = NJ + '/Westwood/12 Sample St';
    check('its house\'s own folder under New Development is used as it stands, whatever is in it', await own(at, ['file:' + at + '/Photos/a.jpg']), ['done', 'folder', null, at, true]);
    const out = 'GVC - New Jersey/1. Residential Sales/1. Resale/Red Bank/12 Sample St';
    check('one anywhere else stops before anything is made', await own(out, [out]), ['failed', 'check', F.SAY.houseFolder(out), null, true]);
    check('so does New Development itself, or one that is gone from Drive', [(await own(NJ, []))[2], (await own(at, []))[2]], [F.SAY.houseFolder(NJ), F.SAY.houseFolder(at)]);
    check('or one that is another development\'s', (await own(at, [at], { dev_projects: [dev({ label: 'Else', drive_folder: at, folder_state: 'linked' })] }))[2], F.SAY.houseFolder(at));
  }
  {
    // Try again never dead-ends on the pipeline line once its own development is there
    const mk1 = async (l) => { const r = ask({ pipeline: [{ gid: '31' }] }); r.dev_project_id = r.id; const d = dev({ id: r.id, slug: 'kept', label: '12 Sample St', facts: { kind: 'sfh', town: 'Red Bank', homes: 1, pipeline: [{ gid: '31' }] } }); const w = world({ D: { dev_requests: [r], dev_projects: [d], dev_pipeline: l } }); await w.run(); return [r.status, r.message, d.facts.pipeline || null, l.map(x => x.dev_project_id)]; };
    check('its line gone since', await mk1([]), ['done', null, [{ gid: '31' }], []]);
    check('its line another development\'s since: left there, and no longer claimed', await mk1([line({ asana_gid: '31', dev_project_id: 'x' })]), ['done', null, null, ['x']]);
    check('a new line at the address nobody was asked about', (await (async () => { const r = ask(); r.dev_project_id = r.id; const w = world({ D: { dev_requests: [r], dev_projects: [dev({ id: r.id, label: '12 Sample St' })], dev_pipeline: [line()] } }); await w.run(); return r.status; })()), 'done');
  }

  /* ---------- a stop after every single thing it does, then a restart and, where it is offered, a try again ---------- */
  for (const [name, more, lines] of [
    ['a house', {}, []], ['two houses', { kind: 'two', homes: 2, pipeline: [{ gid: '41', lot: '1' }, { gid: '42', lot: '2' }] }, [line({ asana_gid: '41', name: '12 Sample St - 1' }), line({ asana_gid: '42', name: '12 Sample St - 2' })]],
    ['a building', { kind: 'building', homes: null, name: 'The Sample' }, []], ['a house with a date', { start_on: '2027-02-01', pipeline: [{ gid: '43' }] }, [line({ asana_gid: '43' })]],
    ['two houses with a date', { kind: 'two', homes: 2, start_on: '2027-02-01', pipeline: [{ gid: '44', lot: '1' }, { gid: '45', lot: '2' }] }, [line({ asana_gid: '44', name: '12 Sample St - 1' }), line({ asana_gid: '45', name: '12 Sample St - 2' })]],   // one project, one copy of the house template
    ['a slow project', { start_on: '2027-02-01' }, []]]) {
    const bad = []; let stops = 0, unsure = 0;
    for (let k = 1; k < 90; k++) {
      const w = world({ D: { dev_requests: [ask(more)], dev_pipeline: JSON.parse(JSON.stringify(lines)), properties: more.kind ? [] : [home()] }, asana: asana(name === 'a slow project' ? { takes: 4 * 60000 } : {}) });
      const want = await (async () => { const c = world({ D: { dev_requests: [ask(more)], dev_pipeline: JSON.parse(JSON.stringify(lines)) } }); await c.run(); return tree(c.root); })();
      crash.left = k; crash.dead = false;
      await w.run();
      const stopped = crash.dead; crash.left = Infinity; crash.dead = false;
      if (!stopped) break;
      stops++;
      const r = w.D.dev_requests[0];
      let sent = w.a.sent.length;
      for (let i = 0; i < 4 && r.status !== 'done'; i++) { await w.run(); if (r.status === 'failed' && !w.retry(r)) { w.askCheck(r); w.now += 1000; } }
      const ok = r.status === 'done' && w.D.dev_projects.length === 1 && w.a.sent.length === (more.start_on ? 1 : 0) && JSON.stringify(tree(w.root)) === JSON.stringify(want)
        && w.D.dev_projects[0].folder_state === 'linked' && (w.D.dev_projects[0].asana_project_gid || null) === (more.start_on ? '8000' : null) && w.D.dev_pipeline.every(l => l.dev_project_id === r.id) && w.D.properties.every(p => p.dev_project_id === r.id);
      // stopped between saying 'sending' and sending: nobody can tell, so it is never sent; a check finds none and the owner clears it
      if (!ok && more.start_on && w.a.sent.length === 0 && r.status === 'failed' && r.step === 'sending' && r.check_found === 0 && w.D.dev_projects.length === 1) { unsure++; continue; }
      if (!ok) bad.push([k, sent, r.status, r.step, r.message, w.a.sent.length, w.D.dev_projects.length, w.logs.slice(-2)]);
    }
    check(name + ': stopped after each thing it does (' + stops + '), it always ends as one row, one folder, one project at most', bad, []);
    check(name + ': and there were stops to try, one of them where nobody can tell if it was sent', [stops > 8, unsure], [true, more.start_on ? 1 : 0]);
  }

  /* ---------- 5. the project ---------- */
  const dated = more => ask(Object.assign({ start_on: '2027-02-01' }, more));
  const go = async (a, more, o) => { const w = world(Object.assign({ asana: a, D: { dev_requests: [dated(more)] } }, o || {})); w.r = await w.run(); return w; };
  {
    const w = await go(asana());
    check('made at once: one request, linked, counted', [say(w.r), w.r.project_gid, w.D.dev_projects[0].asana_project_gid, w.a.sent, w.n(), w.a.looks], [['done', 'making', null], '8000', '8000', [['901', { name: '12 Sample St', team: '77', privacy_setting: 'private_to_team', is_strict: true, requested_dates: [{ gid: '1', value: '2027-02-01' }] }]], 1, 0]);
    const s = await go(asana({ takes: 5 * 60000 }));
    check('slow: every 5 seconds for 2 minutes, then once a minute', [s.r.status, s.sleeps.filter(x => x === 5000).length, s.sleeps.filter(x => x === 60000).length, s.a.sent.length], ['done', 24, 3, 1]);
    const b = await go(asana(), { market: 'FL', kind: 'building', homes: null, name: 'The Sample', address: '9 Sample Ave' });
    check('a building uses its own template, and no date when it asks for none', b.a.sent, [['902', { name: 'The Sample', team: '77', privacy_setting: 'private_to_team', is_strict: true }]]);
  }
  {   // the one exception to the 50 (helper/notices.js), switched off: refused in words before a row, a folder or a project is made
    const NT = require('../helper/notices.js'); NT.EXCEPT['start a development'] = false;
    const w = await go(asana()); NT.EXCEPT['start a development'] = true;
    check('over 50 with the exception off: nothing made', [w.r.status, /more|tell \d+ people at once, and the limit is 50/.test(w.r.message), w.a.sent.length, w.D.dev_projects.length, w.n()], ['failed', true, 0, 0, 0]);
  }
  {
    const w = await go(asana({ refuse: [403] }));
    check('refused: nothing made, the count handed back, Try again', [say(w.r), w.n(), F.stateOf(w.r).state], [['failed', 'ready', F.SAY.refusedBy[403]], 0, 'refused']);
    w.retry(w.r); await w.run();
    check('tried again: one that Asana didn\'t refuse', [w.r.status, w.a.sent.length, only(w.a), w.n(), w.D.dev_projects.length], ['done', 2, 1, 1, 1]);
    for (const no of [408, 500, 'silent']) {
      const m = await go(asana({ refuse: [no] }));
      check('answer ' + no + ': may exist, never sent again', [say(m.r), m.n(), m.retry(m.r), (await m.run(), m.a.sent.length)], [['failed', 'sending', F.SAY.maybe], 1, false, 1]);
    }
    const g = await go(asana({ noGid: true }));
    check('an answer with no job number', say(g.r), ['failed', 'sending', F.SAY.maybe]);
    g.askCheck(g.r); g.now += 1000; await g.run();
    check('the check finds it by its name and links it', [g.r.status, g.r.project_gid, g.r.check_found, g.a.sent.length], ['done', '8000', 1, 1]);
    let lost = false;
    const u = world({ asana: asana({ refuse: [400] }), D: { dev_requests: [dated()] }, db: { before(t, m, p) { if (t === 'dev_requests' && p.status === 'failed' && !lost) throw new Error('database away'); } } });
    await u.run(); lost = true; await u.run();
    check('refused, but that couldn\'t be saved: it stays "may exist" and the count is not handed back', [say(u.D.dev_requests[0]), u.n(), u.a.sent.length], [['failed', 'sending', F.SAY.maybe], 1, 1]);
  }
  {
    for (const [what, o] of [['a job that failed', { jobFails: true, takes: 1 }], ['a job that can\'t be found', { jobError: 404, takes: 1 }], ['a job that never ends', { never: true }]]) {
      const w = await go(asana(o));
      check(what + ': may exist', [say(w.r), w.r.job_gid, w.a.sent.length, w.a.looks <= 60], [['failed', 'making', F.SAY.maybe], '555', 1, true]);
      if (o.never) {
        check('it gives up after 30 minutes', Math.round((w.now - Date.parse(w.r.sent_at)) / 60000), 30);
        w.askCheck(w.r); w.now += 1000; await w.run();
        check('a check while Asana is still making it can\'t finish, so nobody can clear on it', [w.r.status, w.r.check_found, w.r.message, F.checking(w.r), F.stateOf(w.r, { owner: true }).buttons], ['failed', null, F.SAY.stillMaking, false, ['check']]);
        o.never = false; w.askCheck(w.r); w.now += 1000; await w.run();
        check('it finished after 30 minutes: the next check links it', [w.r.status, w.r.project_gid, w.a.sent.length], ['done', '8000', 1]);
      }
    }
    const r = await go(asana({ takes: 3 * 60000 }), {}, { onSleep(w) { if (!w.cut) { w.cut = true; crash.dead = true; } } });
    crash.dead = false; r.now += 45 * 60000; await r.run();
    check('restarted 45 minutes later: one look, linked', [r.r.status, r.a.looks, r.a.sent.length], ['done', 2, 1]);
  }
  {
    // the check
    const twin = async (name, change) => { const w = await go(asana({ refuse: ['silent'] })); const p = { gid: '8001', name: '12 Sample St', created_at: new Date(Date.parse(w.r.sent_at) + 1000).toISOString() }; change(w, p); w.askCheck(w.r); w.now += 1000; await w.run(); return [w.r.status, w.r.check_found, w.r.message, w.r.project_gid]; };
    check('two of the same name: says so, links neither', await twin('', (w, p) => w.a.projects.push(p, Object.assign({}, p, { gid: '8002' }))), ['failed', 2, '2 projects in Asana have this name. Ask Matt to link the right one to this development, then press Check Asana again.', null]);
    check('made a few minutes "before" it was sent counts; much earlier, or another name, doesn\'t', [
      await twin('', (w, p) => w.a.projects.push(Object.assign(p, { created_at: new Date(Date.parse(w.r.sent_at) - 4 * 60000).toISOString() }))),
      await twin('', (w, p) => w.a.projects.push(Object.assign(p, { created_at: new Date(Date.parse(w.r.sent_at) - 6 * 60000).toISOString() }))),
      await twin('', (w, p) => w.a.projects.push(Object.assign(p, { name: '12 Sample St copy' })))].map(x => x.slice(0, 2)), [['done', 1], ['failed', 0], ['failed', 0]]);
    check('more pages than the cap, or no answer: unfinished, nothing to clear on', [await twin('', w => { w.a.manyPages = true; }), await twin('', w => { w.a.down = true; })].map(x => x.slice(0, 3)), [['failed', null, F.SAY.manyProjects], ['failed', null, F.SAY.noCheck]]);
    check('linked by hand before the check', await twin('', w => { w.D.dev_projects[0].asana_project_gid = '4321'; }), ['done', null, null, '4321']);
    check('another development\'s project is never taken', (await twin('', (w, p) => { w.a.projects.push(p); w.D.dev_projects.push(dev({ asana_project_gid: '8001', label: 'Else' })); })).slice(0, 2), ['failed', 0]);
    const w = await go(asana({ refuse: ['silent'] })); w.set(null); w.now += 61 * 60000; w.askCheck(w.r); w.now += 1000; await w.run();
    check('none found an hour later, with the switch off: the owner may clear, nobody else', [w.r.check_found, F.stateOf(w.r, { owner: true }).buttons, F.stateOf(w.r).buttons], [0, ['check', 'clear'], ['check']]);
    w.askCheck(w.r); w.now += 1000; w.a.down = true; await w.run();
    check('a later check that can\'t finish empties what the first found', [w.r.check_found, F.stateOf(w.r, { owner: true }).buttons], [null, ['check']]);
  }
  {
    const stopped = async (a, o, more) => { const w = await go(a, more, o); return [w.r.status, w.r.step, w.r.message, w.a.sent.length, w.n()]; };
    check('the other town\'s project, linked to its own development, is not in the way', await (async () => {
      const w = world({ D: { dev_projects: [dev({ id: 'dBrick', label: '12 Sample St', facts: { town: 'Brick' }, asana_project_gid: '1' })], dev_requests: [ask({ start_on: '2027-03-01', confirmed_new: true, different_from: ['dev:dBrick'] })] }, a: asana({ projects: [{ gid: '1', name: '12 Sample St' }] }) });
      const r = await w.run(); return [r.status, w.a.sent.length]; })(), ['done', 1]);
    check('a project for the address is there', await stopped(asana({ projects: [{ gid: '1', name: '🏗️ 12 Sample Street - Red Bank' }] })), ['failed', 'ready', F.SAY.projectThere('12 Sample Street - Red Bank'), 0, 0]);
    check('the template wants a due date', await stopped(asana({ template: { requested_dates: [{ gid: '1' }, { gid: '2' }] } })), ['failed', 'check', F.SAY.otherDate, 0, 0]);
    check('the template has another name', await stopped(asana({ template: { name: 'Sample House Template (old)' } })), ['failed', 'check', F.SAY.wrongTemplate, 0, 0]);
    check('no privacy value, no template number', [await stopped(asana(), { sw: Object.assign({}, ON, { privacy: null }) }), await stopped(asana(), { sw: Object.assign({}, ON, { templates: {} }) })].map(x => x[2]), [F.SAY.notReady, F.SAY.notReady]);
    const w = world({ asana: asana(), D: { dev_requests: [dated()] } }); fs.writeFileSync(w.count, JSON.stringify({ day: '2026-12-22', n: 3 })); await w.run();
    check('the cap, before anything is made', [say(w.D.dev_requests[0]), w.D.dev_projects.length], [['failed', 'check', F.SAY.cap], 0]);
    fs.writeFileSync(w.count, 'x'); w.retry(w.D.dev_requests[0]); await w.run();
    check('a damaged count is the cap', [say(w.D.dev_requests[0]), w.a.sent.length], [['failed', 'check', F.SAY.countBad], 0]);
    const four = world({ D: { dev_requests: [1, 2, 3, 4].map(i => dated({ name: i + '0 Sample St', address: i + '0 Sample St' })) } });
    four.a.instantiate = async (g, d) => { four.a.sent.push(d.name); return { gid: '555', status: 'succeeded', new_project: { gid: '900' + four.a.sent.length } }; };
    await four.run();
    check('four at once: worked one at a time, the fourth waits for tomorrow', [four.a.sent, four.D.dev_requests.map(r => r.status), four.D.dev_requests[3].message], [['10 Sample St', '20 Sample St', '30 Sample St'], ['done', 'done', 'done', 'failed'], F.SAY.cap]);
  }
  {
    // two copies of the app at once
    for (const [what, change] of [['another claim', r => { r.started_at = '2026-12-22T15:30:00.000Z'; }], ['another step', r => { r.step = 'folder'; }]]) {
      let w; const a = asana({ onRead(p) { if (/teams/.test(p)) change(w.D.dev_requests[0]); } });
      w = world({ asana: a, D: { dev_requests: [dated()] } }); await w.run();
      check(what + ' has the ask by the time this one would send: nothing sent, the count handed back', [a.sent.length, w.n(), w.D.dev_requests[0].status], [0, 0, 'working']);
    }
    let w, second = null, letOn, first = true, aDone; const bThere = new Promise(r => { letOn = r; }), aOver = new Promise(r => { aDone = r; });
    const a = asana({ async onRead(p) {
      if (!/teams/.test(p)) return;
      if (first) { first = false; w.now += 1000; second = w.maker().runAll(); await bThere; } else { letOn(); await aOver; } } });
    w = world({ asana: a, D: { dev_requests: [dated()] } }); guard.on = true; guard.file = w.count;
    await w.maker().runAll(); aDone(); await second; guard.on = false;
    check('two copies both about to send: one project', [a.sent.length, w.D.dev_requests[0].status, w.D.dev_projects.length, w.n()], [1, 'done', 1, 1]);
  }
  {
    // a save that always fails
    let tries = 0;
    const bad = world({ asana: asana({ takes: 1 }), D: { dev_requests: [dated()] }, db: { before(t, m, p) { if (t === 'dev_projects' && p.asana_project_gid) { tries++; throw new Error('no'); } } } }), m = bad.maker();
    await bad.timer(m, 4 * 3600); const r = bad.D.dev_requests[0], was = tries;
    check('the link that can never be saved: given up after a set number, in words, and sent once', [say(r), tries <= 24, F.stateOf(r).lead], [['failed', 'making', F.SAY.gaveUp], true, [F.SAY.maybe, F.SAY.gaveUp]]);
    check('its job is kept, so a check can still find it', [r.job_gid, bad.a.sent.length], ['555', 1]);
    await bad.timer(m, 3600); check('and it is left alone after that', tries, was);
    let all = 0;
    const none = world({ D: { dev_requests: [ask()] }, db: { before(t) { if (t === 'dev_requests') { all++; throw new Error('no'); } } } }), n2 = none.maker();
    await none.timer(n2, 4 * 3600); const at4 = all; await none.timer(n2, 4 * 3600);
    check('nothing about it can be saved: it still ends', [at4 <= 60, all === at4], [true, true]);
    const one = ask({ asked_at: '2026-12-22T14:00:00Z' }), two = ask({ name: '40 Sample St', address: '40 Sample St', asked_at: '2026-12-22T14:30:00Z' });
    const q = world({ D: { dev_requests: [one, two] }, db: { before(t, x) { if (t === 'dev_requests' && x.id === one.id) throw new Error('no'); } } }); await q.timer(q.maker(), 60);
    check('one that can\'t be saved never holds up the next', two.status, 'done');
    let chk = 0; const c = await go(asana({ refuse: ['silent'] }));
    c.db.update = (orig => async function (t, x, p, y) { if (p.checked_at) { chk++; throw new Error('no'); } return orig.call(c.db, t, x, p, y); })(c.db.update);
    c.askCheck(c.r); c.now += 1000; await c.timer(c.maker(), 8 * 3600);
    check('a check whose answer can\'t be saved ends too', chk <= 60, true);
  }
  {
    // reads while there is nothing to do
    const w = world({ D: { dev_requests: [ask({ status: 'done' }), ask({ status: 'failed', step: 'check' }), ask({ status: 'failed', step: 'sending', check_asked_at: '2026-12-22T10:00:00Z', checked_at: '2026-12-22T10:01:00Z' })] } }), m = w.maker();
    await w.timer(m, 3600);
    check('nothing open: one small read a minute', [w.db.reads.length <= 61, w.db.reads.every(t => t === 'dev_requests')], [true, true]);
    const r = ask({ id: uid(), name: '40 Sample St', address: '40 Sample St' }); w.D.dev_requests.push(r); await w.timer(m, 75);
    check('a new ask is picked up within the minute', r.status, 'done');
    check('the timer looks every 15 seconds', [M.EVERY_MS, M.IDLE_MS], [15000, 60000]);
  }
  {
    // the switch turned off just before each step, and just before the send
    for (const at of ['development', 'folder', 'ready']) {
      let w; const a = asana();
      w = world({ asana: a, D: { dev_requests: [dated()] }, db: { after(t, m, p) { const prev = { development: 'check', folder: 'development', ready: 'folder' }[at]; if (t === 'dev_requests' && p.step === prev) w.set(null); } } });
      await w.run(); const r = w.D.dev_requests[0];
      check('switched off before ' + at, [r.status, r.message, F.mayExist(r), a.sent.length, F.stateOf(r).lead[0]], ['failed', F.SAY.off, false, 0, 'Nothing was sent to Asana.']);
    }
    let w; const a = asana({ onRead(p) { if (/teams/.test(p)) w.set(null); } });
    w = world({ asana: a, D: { dev_requests: [dated()] } }); await w.run();
    check('switched off at the last moment', [say(w.D.dev_requests[0]), a.sent.length, w.n()], [['failed', 'ready', F.SAY.off], 0, 0]);
    let v; const b = asana({ takes: 3 * 60000 });
    v = world({ asana: b, D: { dev_requests: [dated()] }, onSleep() { v.set(null); } }); await v.run();
    check('switched off after the send: still followed and linked', [v.D.dev_requests[0].status, v.D.dev_projects[0].asana_project_gid], ['done', '8000']);
  }
  {
    // Make its Asana project, later
    const later = async (d, more, o) => { const r = dated(Object.assign({ ask: 'project', kind: null, address: null, town: null, homes: null, dev_project_id: d.id, name: d.label }, more)); const w = world(Object.assign({ asana: asana(), drive: ['file:' + NJ + '/12 Sample St/Photos/a.jpg'], D: { dev_requests: [r], dev_projects: [d] } }, o || {})); w.first = JSON.stringify([d.facts, d.drive_folder, d.slug, tree(w.root)]); if (o && o.maker) w.D.dev_requests.push(ask(Object.assign({ id: d.id }, o.maker))); await w.run(); w.r = r; w.last = JSON.stringify([d.facts, d.drive_folder, d.slug, tree(w.root)]); return w; };
    const full = m => dev(Object.assign({ label: '12 Sample St', facts: { kind: 'sfh', homes: 1, town: 'Red Bank', builder: 'x' }, drive_folder: NJ + '/12 Sample St', folder_state: 'linked' }, m));
    const w = await later(full(), {}, { maker: { status: 'done' } });
    check('Make its Asana project: facts and folder untouched', [w.r.status, w.D.dev_projects[0].asana_project_gid, w.a.sent[0][0], w.first === w.last], ['done', '8000', '901', true]);
    check('one that was here before waits for its own switch', [(await later(full())).r.message, (await later(full(), {}, { sw: Object.assign({}, ON, { existing: true }) })).r.status], [F.SAY.notStartedHere, 'done']);
    check('not while the ask that made it is unfinished', (await later(full(), {}, { maker: { status: 'failed', step: 'folder' } })).r.message, F.SAY.other);
    check('a project linked by hand meanwhile: nothing sent', (x => [x.r.status, x.r.project_gid, x.a.sent.length])(await later(full({ asana_project_gid: '4321' }), {}, { maker: { status: 'done' } })), ['done', '4321', 0]);
    check('paused, archived, gone', [(await later(full({ status: 'dormant' }))).r.message, (await later(full({ archived_at: '2026-01-01' }))).r.message], [F.SAY.notLive, F.SAY.notLive]);
    const kinds = async m => { const x = await later(full(m), {}, { sw: Object.assign({}, ON, { existing: true }) }); return x.a.sent[0] ? [x.a.sent[0][0], x.r.kind] : [x.r.step, x.r.message]; };
    check('one with no kind: its homes say a house; the code\'s own list too; a linked house too', [await kinds({ facts: { homes: 1 } }), await kinds({ facts: { homes: 2 } }), await kinds({ facts: {}, slug: '806-riverview-drive' }), await kinds({ facts: {}, house_listing_id: 'h' })], [['901', 'house'], ['901', 'two'], ['901', 'house'], ['901', 'house']]);
    check('one said to be a building; nothing says which: a stop, nothing sent', [await kinds({ facts: { kind: 'multi' } }), await kinds({ facts: {} })], [['902', 'building'], ['check', F.SAY.noKind]]);
    const streets = async (m, project) => (await later(full(m), {}, { asana: asana({ projects: [{ gid: '1', name: project }] }), sw: Object.assign({}, ON, { existing: true }) })).r.message;
    check('a project under any of its streets is found', [await streets({ label: 'Sample Court', facts: { kind: 'multi', address: '9 Sample Ave' } }, '9 Sample Avenue'), await streets({ label: '44 Sample Rd', facts: { kind: 'multi', address: '9 Sample Ave' } }, 'Marketing: 44 Sample Rd'), await streets({ label: 'Sample Casa', slug: 'casa-avenida', facts: { kind: 'multi', address: '9 Sample Ave' } }, '102 SE 5th Ave')],
      ['9 Sample Avenue', 'Marketing: 44 Sample Rd', '102 SE 5th Ave'].map(F.SAY.projectThere));
    const d = full(), old = dated({ ask: 'project', kind: null, address: null, dev_project_id: d.id, name: d.label, status: 'failed', step: 'sending' });
    const r2 = dated({ ask: 'project', kind: null, address: null, dev_project_id: d.id, name: d.label }), z = world({ D: { dev_projects: [full({ id: d.id })], dev_requests: [r2, old, ask({ id: d.id, status: 'done' })] } }); await z.run();
    check('while another ask may have made one', [r2.message, z.a.sent.length], [F.SAY.other, 0]);
  }
  {
    // the development deleted while Asana was making it; another project linked meanwhile
    let w; w = world({ asana: asana({ takes: 60000 }), D: { dev_requests: [dated()] }, onSleep() { w.D.dev_projects = []; } }); await w.run();
    check('deleted while it was being made', [say(w.D.dev_requests[0]), w.D.dev_requests[0].project_gid], [['failed', 'making', F.SAY.foundGone], '8000']);
    let v; v = world({ asana: asana({ takes: 60000 }), D: { dev_requests: [dated()] }, onSleep() { v.D.dev_projects[0].asana_project_gid = '4321'; } }); await v.run();
    check('another linked by hand meanwhile: left alone, and said', [v.D.dev_requests[0].status, v.D.dev_projects[0].asana_project_gid, v.D.dev_requests[0].message], ['done', '4321', F.SAY.otherLinked]);
  }
  {
    // what the page says
    const at = (more, o) => F.stateOf(ask(Object.assign({ status: 'failed', step: 'check', message: 'x' }, more)), o), nowA = Date.parse('2026-12-22T15:00:30Z');
    check('after a stop, what comes later was not made', [at({ start_on: '2027-02-01' }).steps.map(s => s.word), at({ step: 'folder', start_on: '2027-02-01' }).steps.map(s => s.word), at({ step: 'folder' }).steps.map(s => s.word)],
      [['Not made', 'Not made', 'Not made'], ['Made', 'Not made', 'Not made'], ['Made', 'Not made', 'Waits for the construction schedule']]);
    const tried = m => at(Object.assign({ start_on: '2027-02-01', dev_project_id: 'd' }, m)).steps.map(s => s.word);
    check('tried again, the step is back at the checks: what was made already still says so', [tried({ status: 'waiting', step: null }), tried({ status: 'waiting', step: null, made: 2 }), tried({ made: 2 }), tried({ status: 'working', step: 'check', made: 2 }), tried({ made: 0 }), tried({ status: 'waiting', step: null, dev_project_id: null })],
      [['Made', 'Next', 'Next'], ['Made', 'Made', 'Next'], ['Made', 'Made', 'Not made'], ['Made', 'Made', 'Being made'], ['Not made', 'Not made', 'Not made'], ['Next', 'Next', 'Next']]);
    const wait = (o, more) => F.stateOf(ask(Object.assign({ status: 'waiting', asked_at: '2026-12-22T15:00:00Z' }, more)), Object.assign({ now: nowA }, o)).lead[0];
    check('waiting: soon; behind another; Matt\'s computer off', [wait(), wait({ behind: true }), wait({ now: nowA + 5 * 60000 }), wait({ now: nowA + 5 * 60000, since: nowA + 5 * 60000 - 1000 }), wait({ away: true })], ['This starts in about a minute.', 'Waiting for another development to finish.', 'Waiting for another development to finish.', 'This starts in about a minute.', F.SAY.away]);
    check('Matt\'s computer off half way, or while a check waits', [at({ status: 'working', message: null }, { away: true }).lead, at({ step: 'sending', check_asked_at: '2026-12-22T15:00:00Z' }, { away: true }).lead], [[F.SAY.away, 'You can leave this page.'], [F.SAY.maybe, F.SAY.away]]);
    check('who may put one away', [at({}).buttons, at({}, { owner: true }).buttons, at({}, { mine: true }).buttons, at({ step: 'ready', sent_at: '2026-12-22T15:00:00Z' }, { mine: true }).buttons, at({ step: 'sending' }, { mine: true, owner: true }).buttons], [['retry'], ['retry', 'away'], ['retry', 'away'], ['retry', 'away'], ['check']]);
    check('put away: said, with its page when it has one', [at({ status: 'cleared' }).lead, at({ status: 'cleared' }).buttons, at({ status: 'cleared', step: 'folder', dev_project_id: 'x' }).buttons, at({ status: 'cleared', step: 'making' }).lead], [['This was put away. Nothing was sent to Asana.'], [], ['open'], ['No Asana project was made. Make it from its page when the schedule is ready.']]);
    const next = m => at(Object.assign({ status: 'done', project_gid: '1', message: null }, m)).next;
    check('the two next steps start alike', [next({ kind: 'house' }), next({ kind: 'two' }), next({ kind: 'house', market: 'FL' }), next({ kind: 'two', market: 'FL' }), next({ kind: 'building' }), next({ ask: 'project', kind: null })], [['Add it to Single Family Homes in Asana.', 'Then make the house’s task in TJ New Dev, from the development’s page.'], ['Add it to Single Family Homes in Asana.', 'Then make each house’s task in TJ New Dev, from the development’s page.'], ['Add it to Single Family Homes in Asana.'], ['Add it to Single Family Homes in Asana.'], ['Add it to Multi-Unit in Asana.'], ['Add it to Single Family Homes or Multi-Unit in Asana, whichever it is.']]);
    const F1 = ask({ id: 'f1', status: 'failed', step: 'check', asked_at: '2026-12-20T10:00:00Z' }), later1 = { ask: 'new', market: 'NJ', address: '12 Sample Street', town: 'Red Bank', asked_at: '2026-12-21T10:00:00Z' };
    check('a stopped ask is hidden once a later one for its address is done; an earlier one, another town, or one that may have made a project doesn\'t hide', [
      F.stillOpen([F1], [later1]).length, F.stillOpen([F1], [Object.assign({}, later1, { asked_at: '2026-12-19T10:00:00Z' })]).length, F.stillOpen([F1], [Object.assign({}, later1, { town: 'Brick' })]).length, F.stillOpen([Object.assign({}, F1, { step: 'sending' })], [later1]).length], [0, 1, 1, 1]);
    check('and one for a project, once a later one for its development is done', F.stillOpen([Object.assign({}, F1, { ask: 'project', address: null, dev_project_id: 'q' })], [{ ask: 'project', dev_project_id: 'q', asked_at: '2026-12-21T10:00:00Z' }]).length, 0);
  }
  {
    const db = { async select() { throw Object.assign(new Error('x'), { status: 404 }); } }, logs = [];
    await M.createDevMaker({ db, driveRoot: os.tmpdir(), switchFile: 'none', countFile: 'none', log: x => logs.push(x) }).runAll();
    check('quiet while the table isn\'t there', logs, []);
  }

  check('nothing on Drive was ever moved, renamed or deleted, and no file written but the count', forbidden, []);
  roots.forEach(r => { try { fs.rmSync(r, { recursive: true, force: true }); } catch (e) { /* a temp folder */ } });
  failures.forEach(f => console.log('FAIL  ' + f));
  console.log(pass + ' passed, ' + failures.length + ' failed');
  process.exit(failures.length ? 1 : 0);
})().catch(e => { console.log('FAIL  the test itself stopped: ' + e.stack); process.exit(1); });
