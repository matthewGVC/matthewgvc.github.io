/* ============================================================
   Tests for the helper's Supabase client (helper/supabase.js) and the
   backup (helper/backup.js), against a fake Supabase held in memory —
   the real project is never touched.

   Plain Node:  node scripts/test-helper-db.js
   ============================================================ */
'use strict';

const fs = require('fs'), os = require('os'), path = require('path');
process.env.GVC_HELPER_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-db-'));
const { createClient } = require('../helper/supabase.js');
const { backup, TABLES } = require('../helper/backup.js');

let pass = 0;
const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}
async function throwsName(fn) { try { await fn(); return null; } catch (e) { return e.name; } }

/* ---------- a fake Supabase: tables in memory, PostgREST-ish filters ---------- */
function fakeSupabase(tables, files) {
  const log = [];
  let tokens = 0;
  const res = (status, body, headers) => Promise.resolve({
    ok: status < 400, status, headers: { get: k => (headers || {})[k.toLowerCase()] || null },
    json: () => Promise.resolve(body), text: () => Promise.resolve(body == null ? '' : JSON.stringify(body)),
    arrayBuffer: () => Promise.resolve(Buffer.from(String(body)))
  });
  const fetch = (url, opts) => {
    opts = opts || {};
    const u = new URL(url), method = opts.method || 'GET', h = opts.headers || {};
    log.push(method + ' ' + u.pathname + u.search);
    if (u.pathname === '/auth/v1/token') {
      const b = JSON.parse(opts.body);
      if (b.password !== 'helper-pw' && !b.refresh_token) return res(400, { error_description: 'Invalid login credentials' });
      tokens++; return res(200, { access_token: 'tok' + tokens, refresh_token: 'r', expires_in: 3600 });
    }
    if (!/^Bearer tok/.test(h.authorization || '')) return res(401, { message: 'no session' });
    const m = /^\/rest\/v1\/(\w+)$/.exec(u.pathname);
    if (m) {
      const t = tables[m[1]];
      if (!t) return res(404, { message: 'relation "public.' + m[1] + '" does not exist' });
      const filters = [...u.searchParams].filter(([k]) => !['select', 'on_conflict', 'order', 'limit', 'offset'].includes(k));
      const match = row => filters.every(([k, v]) => String(row[k]) === v.replace(/^eq\./, ''));
      if (method === 'HEAD') return res(200, null, { 'content-range': '0-' + (t.length - 1) + '/' + t.length });
      if (method === 'GET') {
        const off = +(u.searchParams.get('offset') || 0), lim = +(u.searchParams.get('limit') || 1000);
        return res(200, t.filter(match).slice(off, off + lim));
      }
      if (method === 'POST') { const rows = [].concat(JSON.parse(opts.body)); rows.forEach(r => t.push(Object.assign({ version: 1 }, r))); return res(201, rows); }
      if (method === 'PATCH') {
        const patch = JSON.parse(opts.body), hit = t.filter(match);
        hit.forEach(r => { Object.assign(r, patch); r.version = (r.version || 1) + 1; });
        return res(200, hit);
      }
    }
    const list = /^\/storage\/v1\/object\/list\/([\w-]+)$/.exec(u.pathname);
    if (list) {
      const prefix = JSON.parse(opts.body).prefix || '';
      const names = Object.keys(files).filter(f => f.startsWith(prefix ? prefix + '/' : ''));
      const level = new Map();
      names.forEach(f => { const rest = f.slice(prefix ? prefix.length + 1 : 0); const first = rest.split('/')[0]; level.set(first, rest.includes('/') ? null : { id: first }); });
      return res(200, [...level].map(([name, meta]) => ({ name, id: meta ? meta.id : null })));
    }
    const dl = /^\/storage\/v1\/object\/([\w-]+)\/(.+)$/.exec(u.pathname);
    if (dl && method === 'GET') return res(200, files[decodeURIComponent(dl[2])]);
    return res(404, {});
  };
  return { fetch, log };
}

const CFG = { supabaseUrl: 'https://example.supabase.co', publishableKey: 'pk', helperEmail: 'helper@example.com', helperPassword: 'helper-pw' };

(async () => {
  /* ---------- config: project address from the site's own file ---------- */
  const lc = require('../helper/config.js').loadConfig();
  check('project from supabase-config.js', [lc.supabaseUrl, /^sb_publishable_/.test(lc.publishableKey || '')], ['https://hoszxrrlfhzbbrzenqvp.supabase.co', true]);
  check('no account by default', [lc.helperEmail || null, lc.helperPassword || null], [null, null]);

  /* ---------- client ---------- */
  const T = { properties: [{ id: 'p1', slug: 'a', version: 1 }, { id: 'p2', slug: 'b', version: 3 }], todos: [{ id: 't1' }] };
  const F = { 'p1/one.jpg': 'JPEG-1', 'p1/two.jpg': 'JPEG-2', 'developments/x/r.png': 'PNG' };
  let fake = fakeSupabase(T, F);
  let c = createClient(CFG, { fetch: fake.fetch });
  check('ready with an account', c.ready(), true);
  check('not ready without one', createClient({ supabaseUrl: 'x', publishableKey: 'k' }, { fetch: fake.fetch }).ready(), false);
  check('select', (await c.select('properties')).map(r => r.slug), ['a', 'b']);
  check('signs in once', fake.log.filter(l => /token/.test(l)).length, 1);
  check('paged reads are ordered (no skipped rows)', fake.log.filter(l => /^GET \/rest\/v1\/properties/.test(l)).every(l => /[?&]order=/.test(l)), true);
  T.asana_tasks = [{ gid: 'g1' }]; T.asana_people = [{ gid: 'u1' }];
  await c.select('asana_tasks'); await c.select('asana_people');
  check('Asana tables are read in gid order (they have no id)', fake.log.filter(l => /^GET \/rest\/v1\/asana_/.test(l)).every(l => /[?&]order=gid/.test(l)), true);
  T.dev_budgets = [{ dev_project_id: 'd1' }];
  await c.select('dev_budgets');
  T.job_video = [{ property_id: 'p1' }]; await c.select('job_video'); check('a video\'s line is read in listing order (it has no id)', /[?&]order=property_id/.test(fake.log.filter(l => /^GET \/rest\/v1\/job_video/.test(l)).pop()), true);
  check('budgets are read in development order (they have no id)', /[?&]order=dev_project_id/.test(fake.log.filter(l => /^GET \/rest\/v1\/dev_budgets/.test(l)).pop()), true);
  T.streeteasy = [{ property_id: 'p1', url: 'https://streeteasy.com/building/x/1a' }];
  await c.select('streeteasy');
  check('StreetEasy links are read in job order (they have no id)', /[?&]order=property_id/.test(fake.log.filter(l => /^GET \/rest\/v1\/streeteasy/.test(l)).pop()), true);
  T.lead_days = [{ door_id: 'd1', day: '2026-12-01', n: 2 }];
  await c.select('lead_days');
  check('lead days are read in door and day order (they have no id)', /[?&]order=door_id(,|%2C)day(&|$)/.test(fake.log.filter(l => /^GET \/rest\/v1\/lead_days/.test(l)).pop()), true);
  T.deal_sellers = [{ property_id: 'p1', sellers: 'Pat Example' }]; T.deal_seller_changes = [{ id: 'c1', property_id: 'p1' }];
  await c.select('deal_sellers'); await c.select('deal_seller_changes');
  check('the seller table is read in property_id order (it has no id)', /[?&]order=property_id(&|$)/.test(fake.log.filter(l => /^GET \/rest\/v1\/deal_sellers/.test(l)).pop()), true);
  T.deal_points = [{ key: 'NYC|x|', zip: null }]; await c.select('deal_points', {}, 'key,zip');
  check('the map\'s points are read in key order (they have no id)', /[?&]order=key(&|$)/.test(fake.log.filter(l => /^GET \/rest\/v1\/deal_points/.test(l)).pop()), true);
  check('its log has an id and is read in id order', /[?&]order=id(&|$)/.test(fake.log.filter(l => /^GET \/rest\/v1\/deal_seller_changes/.test(l)).pop()), true);
  check('filtered select',(await c.select('properties', { slug: 'b' })).map(r => r.id), ['p2']);
  /* C1: order and limit read just the newest rows, in one request */
  T.sync_runs = [1, 2, 3].map(i => ({ id: 'r' + i, kind: 'de', started_at: '2026-10-1' + i, totals: { full: i === 2 } }));
  fake.log.length = 0;
  const newest = await c.select('sync_runs', { kind: 'de' }, 'kind,started_at', { order: 'started_at.desc', limit: 2 }).catch(e => e.message);
  const runGets = fake.log.filter(l => /^GET \/rest\/v1\/sync_runs/.test(l)).map(decodeURIComponent);
  check('order and limit: one request, at most the limit back', [runGets.length, Array.isArray(newest) && newest.length], [1, 2]);
  check('order and limit: asks newest first (key as tie-break), limit 2, no paging', runGets.map(l => [/[?&]order=started_at\.desc,id(&|$)/.test(l), /[?&]limit=2(&|$)/.test(l), /offset=/.test(l)]), [[true, true, false]]);
  check('order and limit: only the columns asked for', runGets.map(l => /[?&]select=kind,started_at(&|$)/.test(l)), [true]);
  fake.log.length = 0;
  await c.select('sync_runs', { kind: 'asana', 'totals->>full': 'true' }, 'kind,started_at', { order: 'started_at.desc', limit: 1 });
  check('a JSON field filter goes through as PostgREST\'s ->> (eq)', fake.log.map(decodeURIComponent).some(l => /[?&]totals->>full=eq\.true(&|$)/.test(l)), true);
  fake.log.length = 0;
  await c.select('properties', {}, 'id', { order: 'slug.desc' });
  check('order without a limit still pages, key as tie-break', fake.log.filter(l => /^GET /.test(l)).map(decodeURIComponent).every(l => /order=slug\.desc,id&/.test(l) && /limit=1000/.test(l) && /offset=0/.test(l)), true);
  check('count', await c.count('properties'), 2);
  await c.insert('todos', { id: 't2', body: 'x' });
  check('insert', T.todos.length, 2);
  const up = await c.update('properties', { id: 'p2' }, { stage: 'Live' }, { version: 3 });
  check('update with the right version', [up.length, T.properties[1].stage, T.properties[1].version], [1, 'Live', 4]);
  check('stale version is a conflict', await throwsName(() => c.update('properties', { id: 'p2' }, { stage: 'Sold' }, { version: 3 })), 'ConflictError');
  check('conflict leaves the row alone', T.properties[1].stage, 'Live');
  check('missing table is null, not an error', await c.select('pitches').catch(e => e.status), 404);
  {
    const answer = (status, code) => createClient(CFG, { fetch: async (u, o) => /\/auth\//.test(u) ? { ok: true, status: 200, json: async () => ({ access_token: 't', refresh_token: 'r', expires_in: 3600 }) }
      : { ok: status < 300, status: o.headers['accept-profile'] === 'extensions' ? status : 500, json: async () => ({ message: 'x', code }) } }).schemaShut('extensions').catch(() => 'no answer');
    check('is a schema shut to the API: refused by name is yes; a missing table, no right to one, or an answer is no; trouble is neither',
      [await answer(406, 'PGRST106'), await answer(404, 'PGRST205'), await answer(403, '42501'), await answer(200), await answer(503, 'PGRST002'), await answer(403), await answer(404)], [true, false, false, false, 'no answer', 'no answer', 'no answer']);
  }
  const bad = createClient(Object.assign({}, CFG, { helperPassword: 'nope' }), { fetch: fakeSupabase(T, F).fetch });
  let msg = null; try { await bad.select('properties'); } catch (e) { msg = e.message; }
  check('wrong password explained', /helper account/.test(msg || ''), true);

  /* ---------- backup ---------- */
  check('backup covers every workspace table, the Asana cache and People too', ['properties', 'pitches', 'dev_projects', 'dev_budgets', 'changes', 'sync_runs', 'de_listings', 'asana_tasks', 'asana_people', 'streeteasy'].every(t => TABLES.indexOf(t) !== -1), true);
  check('backup covers the pipeline list (stage R1)', TABLES.indexOf('dev_pipeline') !== -1, true);
  check('backup covers the track record and the sold list behind it (stage R5)', ['deal_sold_list', 'deal_closings', 'deal_points', 'deal_address_fixes'].every(t => TABLES.indexOf(t) !== -1), true);
  check('backup covers the lead tables (stage 11d: doors, days, state)', ['lead_doors', 'lead_days', 'lead_state'].every(t => TABLES.indexOf(t) !== -1), true);
  check('backup covers the seller table and its log (stage 7, Matt\'s PC only)', ['deal_sellers', 'deal_seller_changes'].every(t => TABLES.indexOf(t) !== -1), true);
  {
    const o2 = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-bk-')), 'sellers');
    const m2 = await backup({ client: createClient(CFG, { fetch: fakeSupabase(T, F).fetch }), outDir: o2, tables: ['deal_sellers', 'deal_seller_changes'] });
    check('a backup of the seller tables copies their rows', [m2.tables, JSON.parse(fs.readFileSync(path.join(o2, 'deal_sellers.json'), 'utf8'))[0].sellers], [{ deal_sellers: 1, deal_seller_changes: 1 }, 'Pat Example']);
    const m3 = await backup({ client: createClient(CFG, { fetch: fakeSupabase({ properties: [] }, F).fetch }), outDir: path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-bk-')), 'before'), tables: ['deal_sellers'] });
    check('before migration 0031 the seller table is noted as not created yet, not an error', m3.tables, { deal_sellers: 'not created yet' });
  }
  const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-bk-')), 'supabase-backup-2026-10-19');
  fake = fakeSupabase(T, F);
  c = createClient(CFG, { fetch: fake.fetch });
  const man = await backup({ client: c, outDir: out, tables: ['properties', 'todos', 'pitches'], bucket: 'property-photos' });
  check('manifest tables', man.tables, { properties: 2, todos: 2, pitches: 'not created yet' });
  check('manifest files', man.bucket, { name: 'property-photos', files: 3 });
  check('table file', JSON.parse(fs.readFileSync(path.join(out, 'properties.json'), 'utf8')).length, 2);
  check('bucket file', fs.readFileSync(path.join(out, 'files', 'p1', 'two.jpg'), 'utf8'), 'JPEG-2');
  check('nested bucket file', fs.existsSync(path.join(out, 'files', 'developments', 'x', 'r.png')), true);
  check('restore notes', fs.existsSync(path.join(out, 'README.txt')), true);
  check('never overwrites a backup', await throwsName(() => backup({ client: c, outDir: out, tables: ['todos'] })), 'Error');

  /* a bucket file whose name climbs out of the folder is skipped and listed, never written */
  const evilOut = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-bk-')), 'b');
  const evil = fakeSupabase({ todos: [] }, { 'ok/a.jpg': 'A', '../../escape.txt': 'X', 'x/../../y.txt': 'Y', 'c:/z.txt': 'Z' });
  const m2 = await backup({ client: createClient(CFG, { fetch: evil.fetch }), outDir: evilOut, tables: ['todos'], bucket: 'property-photos' });
  check('unsafe names skipped', [m2.bucket.files, m2.bucket.skipped.length], [1, 3]);
  check('nothing written outside', fs.existsSync(path.join(path.dirname(evilOut), 'escape.txt')) || fs.existsSync(path.join(evilOut, 'y.txt')), false);

  /* a count that disagrees with the rows read fails loudly */
  const wrong = fakeSupabase({ todos: [{ id: 1 }] }, {});
  const orig = wrong.fetch;
  const lying = (url, opts) => (opts && opts.method === 'HEAD')
    ? Promise.resolve({ ok: true, status: 200, headers: { get: () => '0-4/5' }, text: () => Promise.resolve('') }) : orig(url, opts);
  const c2 = createClient(CFG, { fetch: lying });
  check('count mismatch fails', await throwsName(() => backup({ client: c2, outDir: out + '-2', tables: ['todos'] })), 'Error');

  /* documents are read in (property_id, pitch_id, tool) order (the fallback for the time before migration 0010 is gone) */
  {
    const fk = fakeSupabase({ documents: [{ property_id: 'p1', tool: 'showsheet' }], sync_state: [{ kind: 'events' }] });
    const c4 = createClient(CFG, { fetch: fk.fetch });
    await c4.select('documents', { property_id: 'p1' }, 'tool');
    check('documents after 0010: ordered with pitch_id', /order=property_id%2Cpitch_id%2Ctool|order=property_id,pitch_id,tool/.test(fk.log.filter(l => /documents/.test(l)).pop()), true);
    await c4.select('sync_state');
    check('sync_state is read in its own key order (kind)', /\/sync_state\?.*order=kind/.test(fk.log.filter(l => /sync_state/.test(l)).pop()), true);
    const c5 = createClient(CFG, { fetch: (url, opts) => /\/rest\/v1\/documents/.test(url)
      ? Promise.resolve({ ok: false, status: 400, headers: { get: () => null }, json: () => Promise.resolve({ message: 'column documents.pitch_id does not exist' }), text: () => Promise.resolve('') }) : fk.fetch(url, opts) });
    check('a 400 on documents is an error now (no fallback)', await throwsName(() => c5.select('documents')), 'Error');
    const other = (url, opts) => /\/rest\/v1\/todos/.test(url)
      ? Promise.resolve({ ok: false, status: 400, headers: { get: () => null }, json: () => Promise.resolve({ message: 'bad' }), text: () => Promise.resolve('') }) : fk.fetch(url, opts);
    check('another table\'s 400 is still an error', await throwsName(() => createClient(CFG, { fetch: other }).select('todos')), 'Error');
  }

  /* opts.where: comparisons beside the equals match, for a read and for a delete (the calendar's 12-month clear-out) */
  {
    const fk = fakeSupabase({ calendar_events: [] });
    const c6 = createClient(CFG, { fetch: fk.fetch });
    const W = { where: ['starts_at=gt.2027-12-13T00:00:00.000Z'] };
    await c6.select('calendar_events', {}, 'event_key', W);
    check('where: the read carries the comparison', /\/calendar_events\?starts_at=gt\.2027-12-13T00%3A00%3A00\.000Z&select=event_key/.test(fk.log.filter(l => /calendar_events/.test(l)).pop()), true);
    await c6.remove('calendar_events', {}, W).catch(() => {});
    check('where: a delete with only a comparison is sent, with that comparison', /DELETE.*\/calendar_events\?starts_at=gt\./.test(fk.log.filter(l => /calendar_events/.test(l)).pop()), true);
    check('where: a delete with no match and no comparison is still refused', await throwsName(() => c6.remove('calendar_events', {}, { where: [] })), 'Error');
    check('where: anything but a plain comparison is refused', [await throwsName(() => c6.select('calendar_events', {}, '*', { where: ['or=(a.eq.1)'] })), await throwsName(() => c6.remove('calendar_events', {}, { where: ['starts_at=neq.x'] }))], ['Error', 'Error']);
  }

  /* the pattern search (R6): `<target>=ilike.<digits>[ ]%`, on a plain column or on core->>address, and nothing wider */
  {
    const fk = fakeSupabase({ properties: [], asana_tasks: [], buy_side_answers: [] });
    const c7 = createClient(CFG, { fetch: fk.fetch });
    const last = t => fk.log.filter(l => l.indexOf('/' + t + '?') !== -1).pop();
    await c7.select('properties', { market: 'NYC' }, 'id', { where: ['core->>address=ilike.12 %'], limit: 200 });
    check('ilike: the street number, one space and % is sent on core->>address, % as *', /\/properties\?market=eq\.NYC&core-%3E%3Eaddress=ilike\.12%20\*&select=id/.test(last('properties')), true);
    await c7.select('asana_tasks', {}, 'gid', { where: ['name=ilike.37%'], limit: 200 });
    check('ilike: a plain column and the leading digits then % are sent', /\/asana_tasks\?name=ilike\.37\*&select=gid/.test(last('asana_tasks')), true);
    const bad = w => throwsName(() => c7.select('asana_tasks', {}, '*', { where: [w] }));
    await c7.select('properties', { market: 'NJ' }, 'id', { where: ['label=ilike.% 12 %'], limit: 200 });
    await c7.select('buy_side_answers', null, 'task_gid,ours');
    check('the answers about Buy Side tasks are read by their own key: they have no id', /order=task_gid(&|$)/.test(last('buy_side_answers')), true);
    check('ilike: the number between spaces, after a name or an emoji', /\/properties\?market=eq\.NJ&label=ilike\.\*%2012%20\*&select=id/.test(last('properties')), true);
    await c7.select('asana_tasks', {}, 'gid', { where: ['property_id=is.null'] });
    check('is.null: nothing in that column, and no other word', [/\/asana_tasks\?property_id=is\.null&select=gid/.test(last('asana_tasks')), await bad('property_id=is.true'), await bad('property_id=is.null&x=eq.1')], [true, 'Error', 'Error']);
    check('...and nothing looser', [await bad('name=ilike.% 12%'), await bad('name=ilike.%12 %'), await bad('name=ilike.% a %'), await bad('name=ilike.%  %'), await bad('name=ilike.% 12 %x')], Array(5).fill('Error'));
    check('ilike: a value with a second space, two %, a letter, a % in the middle or no % is refused',
      [await bad('name=ilike.12 3 %'), await bad('name=ilike.1%%'), await bad('name=ilike.a%'), await bad('name=ilike.1%2'), await bad('name=ilike.12'), await bad('name=ilike.%'), await bad('name=ilike.12  %')], ['Error', 'Error', 'Error', 'Error', 'Error', 'Error', 'Error']);
    check('ilike: a third target (another json path, or a column with anything after it) is refused',
      [await bad('core->>city=ilike.12%'), await bad('core->>address;x=ilike.12%'), await bad('name;drop=ilike.12%'), await bad('Name=ilike.12%')], ['Error', 'Error', 'Error', 'Error']);
  }

  /* every table the migrations create is in the backup, or named here as one the helper cannot read (its policies allow only a person) */
  {
    const EXCLUDE = ['invites', 'google_tokens', 'screen_logins'];   // owner-only or server-only: the helper's account cannot select them
    const dir = path.join(__dirname, '..', 'supabase', 'migrations'), made = new Set();
    fs.readdirSync(dir).filter(f => f.endsWith('.sql')).forEach(f => {
      for (const m of fs.readFileSync(path.join(dir, f), 'utf8').matchAll(/create table(?: if not exists)?\s+public\.([a-z_0-9]+)/gi)) made.add(m[1].toLowerCase());
    });
    const missing = [...made].filter(t => TABLES.indexOf(t) === -1 && EXCLUDE.indexOf(t) === -1);
    check('every table the migrations create is in the backup or on the exclude list', missing, []);
    check('the exclude list names only tables that exist, none of them backed up', [EXCLUDE.filter(t => !made.has(t)), EXCLUDE.filter(t => TABLES.indexOf(t) !== -1)], [[], []]);
    check('the backup now holds match_claims, piece_requests, asana_writes and sync_state', ['match_claims', 'piece_requests', 'asana_writes', 'sync_state'].every(t => TABLES.indexOf(t) !== -1), true);
  }

  if (failures.length) {
    console.log(pass + ' passed, ' + failures.length + ' failed\n');
    failures.forEach(f => console.log('  FAIL ' + f));
    process.exit(1);
  }
  console.log(pass + ' passed');
})().catch(e => { console.log('  FAIL ' + (e.stack || e)); process.exit(1); });
