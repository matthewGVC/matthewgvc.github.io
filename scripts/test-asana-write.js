/* ============================================================
   The team's edits going to Asana (helper/asana-write.js, migration 0021,
   overhaul step 5).
     node scripts/test-asana-write.js
   ============================================================ */
const fs = require('fs'), path = require('path'), os = require('os');
// the helper's home for this test is a folder of its own: the stage switch file is only ever read from (or made in) here
const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-asana-write-'));
process.env.GVC_HELPER_HOME = HOME;
const AW = require('../helper/asana-write.js');
// who a write could tell is counted first (helper/notices.js, tested in test-notices.js): here every task is followed by nobody (FOLLOW, for the moves' own count), and that read isn't listed
let FOLLOW = 0;
const nobody = f => async (u, i) => (i && i.method === 'GET' && /\?opt_fields=followers\.gid$/.test(u) ? { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ data: { followers: Array.from({ length: FOLLOW }, (_, n) => ({ gid: 'f' + n })) } }) } : f(u, i));
const write0 = AW.writeWaiting, call0 = AW.asanaCall;
AW.writeWaiting = o => write0(o && o.fetch ? Object.assign({}, o, { fetch: nobody(o.fetch) }) : o);
AW.asanaCall = o => call0(Object.assign({ tells: async () => {} }, o, { fetch: nobody(o.fetch) }));
const MOVES = require('../assets/js/stage-moves.js');
const FRQ = require('../assets/js/folder-request.js');
let pass = 0, fail = 0;
function check(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  ok ? pass++ : fail++;
  if (!ok) console.log('  FAIL ' + name + '\n      expected ' + JSON.stringify(want) + '\n      got      ' + JSON.stringify(got));
}
const err = f => { try { f(); return null; } catch (e) { return e.message; } };

/* values, by the Asana field's type */
const num = { gid: 'f1', name: '💵 Current Price', resource_subtype: 'number' };
check('a price goes as a number', [AW.valueFor(num, 2250000), AW.valueFor(num, '$2,250,000')], [2250000, 2250000]);
check('words in a number field are refused plainly', err(() => AW.valueFor(num, 'call us')), 'Asana\'s 💵 Current Price takes a number, not "call us".');
check('text goes as text; a list as lines', [AW.valueFor({ name: 'Listing Copy', resource_subtype: 'text' }, 'Bright'), AW.valueFor({ name: 'x', resource_subtype: 'text' }, ['a', 'b'])], ['Bright', 'a\nb']);
const en = { name: '📍 County', resource_subtype: 'enum', enum_options: [{ gid: 'o1', name: 'Monmouth', enabled: true }, { gid: 'o2', name: 'Ocean', enabled: false }] };
check('a choice goes as its option', AW.valueFor(en, ' monmouth '), 'o1');
check('a choice Asana lacks (or has switched off) is refused', [err(() => AW.valueFor(en, 'Bergen')), err(() => AW.valueFor(en, 'Ocean'))],
  ['Asana\'s 📍 County has no choice "Bergen".', 'Asana\'s 📍 County has no choice "Ocean".']);
const me = { name: 'ℹ️ Property Type', resource_subtype: 'multi_enum', enum_options: [{ gid: 'm1', name: 'Condo', enabled: true }, { gid: 'm2', name: 'Residential', enabled: true }, { gid: 'm3', name: 'Old', enabled: false }] };
check('a multi_enum takes one name as a list of one option', AW.valueFor(me, 'Condo'), ['m1']);
check('a multi_enum takes a list of names', AW.valueFor(me, ['Residential', ' condo ']), ['m2', 'm1']);
check('a multi_enum name Asana lacks (or switched off) is refused', [err(() => AW.valueFor(me, ['Condo', 'Land'])), err(() => AW.valueFor(me, 'Old'))],
  ["Asana's ℹ️ Property Type has no choice \"Land\".", "Asana's ℹ️ Property Type has no choice \"Old\"."]);
check('an empty multi_enum list is no value', err(() => AW.valueFor(me, [])), 'There is no value to write.');
check('no value: nothing to write', err(() => AW.valueFor(num, null)), 'There is no value to write.');

/* the run: take each waiting row, set the field, mark it */
/* the queue's rows, the properties a stage row looks up, and what was said to sync_state; a read's in.(…) filter is honoured */
function fakeDb(rows, props) {
  const log = [], said = [], fixSaid = [], forwardSaid = [], reads = [], propLog = [];
  const T = { asana_writes: rows, properties: props || [] };
  const conflict = () => Object.assign(new Error('the row changed'), { name: 'ConflictError' });
  const ins = where => (where || []).map(w => { const m = /^([a-z_]+)=in\.\(([^)]*)\)$/.exec(w); if (!m) throw new Error('not a filter: ' + w); return [m[1], m[2].split(',')]; });
  const db = { log, rows, said, fixSaid, forwardSaid, reads, propLog, props: T.properties, conflicts: 0, failProps: false,
    members: [{ active: true, role: 'owner' }],   // whoever asked, whatever their name; a test of who may ask puts its own here
    select: async (t, m, cols, o) => {
      if (t === 'members') { if (!db.members) throw new Error('away'); return db.members.filter(x => x.active === m.active && (!x.name || x.name === m.name)); }
      reads.push([t, m, (o && o.where) || null]);
      const only = ins(o && o.where);
      const out = (T[t] || []).filter(r => Object.keys(m).every(k => r[k] === m[k]) && only.every(i => i[1].includes(r[i[0]])));
      return o && o.limit ? out.slice(0, o.limit) : out;
    },
    update: async (t, m, patch, o) => {
      const hit = (T[t] || []).filter(r => Object.keys(m).every(k => r[k] === m[k]));
      if (t === 'properties') {   // a version-checked update, like helper/supabase.js: a stale version, or a row that changed, is a ConflictError
        if (db.failProps) throw new Error('database away');
        if (db.conflicts > 0) { db.conflicts--; hit.forEach(r => { r.version = (r.version || 1) + 1; }); throw conflict(); }
        const ok = hit.filter(r => !o || o.version === undefined || r.version === o.version);
        if (o && o.version !== undefined && !ok.length) throw conflict();
        ok.forEach(r => { Object.assign(r, patch); r.version = (r.version || 1) + 1; }); propLog.push([m.id, Object.keys(patch)]); return ok;
      }
      hit.forEach(r => Object.assign(r, patch)); log.push([m.id, patch.status]); return hit;
    },
    upsert: async (t, r, key) => { (r[0].kind === 'fix-write' ? fixSaid : r[0].kind === 'stage-forward' ? forwardSaid : said).push([t, r, key]); return r; } };   // the dates switch's word (R9) and the forward moves' are said on every run: kept apart from the others
  return db;
}
const PPF = '🧑‍💼 Point Person';
const TASK = { gid: 't1', custom_fields: [{ gid: 'cf1', name: '💵 Current Price', resource_subtype: 'number' }, { gid: 'cf2', name: 'Listing Copy', resource_subtype: 'text' },
  { gid: 'cf3', name: '📍 Zip', resource_subtype: 'text' }, { gid: 'cf4', name: PPF, resource_subtype: 'text', text_value: null }] };
const roster = require('../helper/roster.js');
const ROS = { roster: roster.roster(), initials: roster.rosterInitials() };
function runner(taskFor) {
  const calls = [];
  const fetch = async (url, init) => {
    const c = { method: init.method, url: url.replace('https://app.asana.com/api/1.0', ''), body: init.body ? JSON.parse(init.body) : null, auth: init.headers.authorization };
    calls.push(c);
    if (/\/tasks\/gone/.test(url)) return { ok: false, status: 404 };
    return { ok: true, status: 200, json: async () => ({ data: init.method === 'GET' ? taskFor(url) : {} }) };
  };
  return { calls, fetch };
}
const withPP = text => ({ gid: 't1', custom_fields: TASK.custom_fields.map(f => f.name === PPF ? Object.assign({}, f, { text_value: text }) : f) });
(async () => {
  const { calls, fetch } = runner(() => TASK);
  const db = fakeDb([
    { id: 'w1', status: 'waiting', task_gid: 't1', field: 'zip', asana_field: '📍 Zip', value: '07730' },
    { id: 'w2', status: 'waiting', task_gid: 'gone', field: 'zip', asana_field: '📍 Zip', value: '07731' },
    // (the queue now reads only rows whose `field` is one of the writer's own keys, so these carry one; what is refused
    // here is the Asana field, as before)
    { id: 'w3', status: 'waiting', task_gid: 't1', field: 'zip', asana_field: '💵 Current Price', value: 2250000 },
    { id: 'w4', status: 'waiting', task_gid: 't1', field: 'zip', asana_field: 'Listing Status', value: 'Sold' },
    { id: 'w5', status: 'done', task_gid: 't1', field: 'zip', asana_field: '📍 Zip', value: '99999' },
    { id: 'w6', status: 'waiting', task_gid: 't1', field: 'lotSize', asana_field: 'ℹ️ INT SF', value: 1800 },
    { id: 'w7', status: 'waiting', task_gid: 't1', field: 'county', asana_field: 'Listing Copy', value: 'Bright' },
    { id: 'w8', status: 'waiting', task_gid: 't1', field: 'mapsUrl', asana_field: '💵 Original Price', value: 1 }]);
  const r = await AW.writeWaiting({ db, cfg: { asanaToken: 'tok' }, fetch, roster: ROS.roster, initials: ROS.initials });
  check('one written, the rest failed, the finished one left alone', [r, db.rows.map(x => x.status)], [{ done: 1, failed: 6 }, ['done', 'failed', 'failed', 'failed', 'done', 'failed', 'failed', 'failed']]);
  check('the write: the field on the task, with the token', calls.filter(c => c.method === 'PUT'), [{ method: 'PUT', url: '/tasks/t1', body: { data: { custom_fields: { cf3: '07730' } } }, auth: 'Bearer tok' }]);
  check('the reasons are plain', db.rows.slice(1, 4).map(x => x.error), ['the Asana task is gone', 'something went wrong. Tell Matt', 'something went wrong. Tell Matt']);
  check('price, sq ft, original price and description are refused', [db.rows[5].error, db.rows[6].error, db.rows[7].error],
    Array(3).fill('something went wrong. Tell Matt'));
  check('a field outside the list never reaches Asana', calls.some(c => /Listing Status|INT SF|Current Price/.test(JSON.stringify(c.body)) && c.method === 'PUT'), false);
  check('no token: nothing is asked', await AW.writeWaiting({ db: fakeDb([{ id: 'x', status: 'waiting' }]), cfg: {}, fetch: () => { throw new Error('asked'); } }), { done: 0, failed: 0 });

  /* a full batch may have cut one press in two: the rest of it is looked up before its notices are counted. Not read, it waits, and nothing reaches Asana */
  {
    const full = () => fakeDb(Array.from({ length: 20 }, (_, i) => ({ id: 'b' + i, status: 'waiting', task_gid: 't1', field: 'zip', asana_field: '📍 Zip', value: '07730' })));
    const play = async bad => { const x = runner(() => TASK), d = full(), sel = d.select; d.select = async (t, m, cols, o) => { if (bad && t === 'asana_writes' && m.task_gid === 't1') throw new Error('away'); return sel(t, m, cols, o); };
      const r = await AW.writeWaiting({ db: d, cfg: { asanaToken: 'tok' }, fetch: x.fetch, roster: ROS.roster, initials: ROS.initials }); return [r.done + r.failed > 0, d.rows.filter(w => w.status === 'waiting').length, x.calls.some(c => c.method === 'PUT')]; };
    check('the rest of a press can\'t be read: it waits; read, it goes', [await play(true), (await play(false)).slice(0, 1).concat((await play(false))[2])], [[false, 20, false], [true, true]]);
  }

  /* the field is found the way the reader finds it: a double space after the icon, or "Zip Code" for "Zip" */
  {
    const odd = { gid: 't1', custom_fields: [{ gid: 'cfz', name: '📍 Zip Code', resource_subtype: 'text' }, { gid: 'cfa', name: 'ℹ️  Acreage', resource_subtype: 'number' }] };
    const xo = runner(() => odd);
    const dOdd = fakeDb([{ id: 'o1', status: 'waiting', task_gid: 't1', field: 'zip', asana_field: '📍 Zip', value: '07730' },
      { id: 'o2', status: 'waiting', task_gid: 't1', field: 'lotSize', asana_field: 'ℹ️ Acreage', value: 2 }]);
    const ro = await AW.writeWaiting({ db: dOdd, cfg: { asanaToken: 'tok' }, fetch: xo.fetch });
    check('a field spelled "Zip Code" or with a double space is found and written', [ro, xo.calls.filter(c => c.method === 'PUT').map(c => c.body.data.custom_fields)],
      [{ done: 2, failed: 0 }, [{ cfz: '07730' }, { cfa: 2 }]]);
  }

  /* a rate-limit answer (429) is waited out and tried again, up to three times, never a failed edit */
  {
    const waits = [];
    const busy = n => {   // the first n answers are 429
      const calls = []; let seen = 0;
      const f = async (url, init) => {
        calls.push(init.method + ' ' + url.replace('https://app.asana.com/api/1.0', ''));
        if (seen++ < n) return { ok: false, status: 429, headers: { get: k => ({ 'retry-after': seen === 1 ? '4' : seen === 2 ? '90' : null })[k.toLowerCase()] } };
        return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ data: init.method === 'GET' ? TASK : {} }) };
      };
      return { calls, fetch: f };
    };
    const saidBy = (name, v) => { try { return AW.valueFor({ gid: 'c', name, resource_subtype: 'enum', enum_options: [{ gid: 'o1', name: '07730', enabled: true }, { gid: 'o2', name: '07788', enabled: false }] }, v); } catch (e) { return AW.fixReason(e); } };
    check('a zip Asana\'s dropdown has not got, or has switched off, says so in its own words; another field keeps its own', [saidBy('📍 Zip Code', '07730'), saidBy('📍 Zip Code', '07731'), saidBy('📍 Zip', '07788'), saidBy('📍 City/Hood', 'Oakton')], ['o1', 'Asana\'s list of zips does not have this one. Ask Matt to add it there, then choose it on the Asana task', 'Asana\'s list of zips does not have this one. Ask Matt to add it there, then choose it on the Asana task', 'Asana has no such choice. Tell Matt']);
    const one = () => fakeDb([{ id: 'r1', status: 'waiting', task_gid: 't1', field: 'zip', asana_field: '📍 Zip', value: '07730' }]);
    const b1 = busy(2), d1 = one();
    const r1 = await AW.writeWaiting({ db: d1, cfg: { asanaToken: 'tok' }, fetch: b1.fetch, sleep: ms => { waits.push(ms); return Promise.resolve(); } });
    check('429: waited (Retry-After, capped at 30 s) and tried again, the edit done', [r1, d1.rows[0].status, waits, b1.calls.length], [{ done: 1, failed: 0 }, 'done', [4000, 30000], 5]);
    const b2 = busy(99), d2 = one(), waits2 = [];
    const r2 = await AW.writeWaiting({ db: d2, cfg: { asanaToken: 'tok' }, fetch: b2.fetch, sleep: ms => { waits2.push(ms); return Promise.resolve(); } });
    check('429 for ever: three retries, then failed in plain words', [r2, b2.calls.length, waits2, d2.rows[0].error], [{ done: 0, failed: 1 }, 4, [4000, 30000, 2000], 'Asana is busy. Try again in a few minutes']);
  }

  /* asanaCall's errors carry `status` when Asana answered (the listing's creator tells a refusal from "nobody knows" by it); their messages are as they were */
  {
    const say = (status, o) => AW.asanaCall(Object.assign({ token: 'tok', sleep: async () => {}, fetch: async () => (status === 'down' ? Promise.reject(new Error('net')) : { ok: status < 400, status, headers: { get: () => null }, json: async () => ({ data: { ok: 1 } }) }) }, o || {}))('GET', '/x')
      .then(v => ['ok', v], e => [e.message, e.status === undefined ? 'none' : e.status, !!e.slow]);
    check('asanaCall: each error carries the answer\'s status, and an unreachable Asana carries none',
      [await say(200), await say(401), await say(403), await say(404), await say(400), await say(422), await say(500), await say(502), await say(429), await say('down')],
      [['ok', { ok: 1 }], ['Asana refused the helper\'s token for this task', 401, false], ['Asana refused the helper\'s token for this task', 403, false], ['The Asana task is gone', 404, false], ['Asana answered 400', 400, false],
        ['Asana answered 422', 422, false], ['Asana answered 500', 500, false], ['Asana answered 502', 502, false], ['Asana is busy; try again in a few minutes', 429, false], ['Asana couldn\'t be reached', 'none', false]]);
    // tries and maxWait: the creator's caller asks twice and waits at most 10 s, so one call is at most 70 s
    const seen = []; let n = 0;
    const two = AW.asanaCall({ token: 'tok', tries: 2, maxWait: 10, sleep: async ms => { seen.push(ms); }, fetch: async () => { n++; return { ok: false, status: 429, headers: { get: () => '90' } }; } });
    const e2 = await two('GET', '/x').catch(e => e);
    check('asanaCall: tries 2 and maxWait 10: two asks, one wait of ten seconds, then busy with status 429', [n, seen, e2.status], [2, [10000], 429]);
    // a budget (the `until` time): a wait longer than what is left, or a call that starts after it, is "slow" and sends nothing more
    let t = 1000, asked = 0;
    const budget = AW.asanaCall({ token: 'tok', clock: () => t, sleep: async ms => { t += ms; }, fetch: async () => { asked++; return { ok: false, status: 429, headers: { get: () => '5' } }; } });
    const e3 = await budget('GET', '/x', undefined, 1000 + 3000).catch(e => e), e4 = await budget('GET', '/x', undefined, 500).catch(e => e);
    check('asanaCall: a 429 wait longer than the budget left stops it as slow, and a call past the budget sends nothing', [e3.slow, e3.status === undefined, asked, e4.slow, asked], [true, true, 1, true, 1]);
  }

  /* the status write to 'failed' is tried a second time when it throws, so a row is not left 'working' until a restart */
  {
    const d = fakeDb([{ id: 's1', status: 'waiting', task_gid: 'gone', field: 'zip', asana_field: '📍 Zip', value: '07730' }]);
    const inner = d.update; let failedTries = 0;
    d.update = async (t, m, patch) => { if (patch.status === 'failed' && failedTries++ === 0) throw new Error('database away'); return inner(t, m, patch); };
    const rs = await AW.writeWaiting({ db: d, cfg: { asanaToken: 'tok' }, fetch: runner(() => TASK).fetch });
    check('a failed status write is tried once more', [rs, d.rows[0].status, failedTries], [{ done: 0, failed: 1 }, 'failed', 2]);
  }

  /* THE LAST LOOK: after the count of who it could tell, right before the write, and again before each new try */
  { const log = []; let busy = 2, stopAt = 99, looks = 0;
    const mk = () => AW.asanaCall({ token: 'tok', sleep: async () => { log.push('wait'); }, tells: async () => { log.push('count'); }, fetch: async () => { log.push('send'); return busy-- > 0 ? { ok: false, status: 429, headers: { get: () => null } } : { ok: true, status: 200, json: async () => ({ data: 'x' }) }; } });
    const look = async () => { log.push('look'); if (++looks === stopAt) throw new Error('moved'); return looks > stopAt; };
    const r = await AW.lastLook(mk(), 'PUT', '/tasks/1', {}, look);
    check('lastLook: count, look, send; busy: wait, look, send', [r, log.join(' ')], [{ data: 'x' }, 'count look send wait look send wait look send']);
    log.length = 0; looks = 0; busy = 1; stopAt = 2; let e = null; try { await AW.lastLook(mk(), 'PUT', '/tasks/1', {}, look); } catch (x) { e = x; }
    check('lastLook: a look that throws in the wait stops it, and says nothing was sent', [e && e.message, e && e.notSent, log.join(' ')], ['moved', true, 'count look send wait look']);
    log.length = 0; busy = 0; check('lastLook: there already: nothing is sent', [await AW.lastLook(mk(), 'PUT', '/tasks/1', {}, async () => true), log], [{ there: true }, ['count']]); }
  /* one of the older fields, filled by a teammate between the read and the write */
  { for (const [what, at, busy] of [['just before it', 2, 0], ['while Asana was busy', 3, 1]]) {
      let gets = 0, left = busy; const t = JSON.parse(JSON.stringify(TASK)), sent = [], f = t.custom_fields.find(x => /Zip/.test(x.name));
      const d = fakeDb([{ id: 'z9', status: 'waiting', task_gid: 't1', field: 'zip', asana_field: '📍 Zip', value: '07730' }]);
      await AW.writeWaiting({ db: d, cfg: { asanaToken: 'tok' }, sleep: async () => {}, log: () => {}, fetch: async (url, init) => {
        if (/opt_fields=followers\.gid/.test(url)) return { ok: true, status: 200, json: async () => ({ data: { followers: [] } }) };
        if (init.method === 'PUT') { sent.push('PUT'); if (left-- > 0) return { ok: false, status: 429, headers: { get: () => null } }; return { ok: true, status: 200, json: async () => ({ data: {} }) }; }
        if (++gets === at) { f.enum_value = { name: '07701' }; f.display_value = '07701'; f.text_value = '07701'; }
        return { ok: true, status: 200, json: async () => ({ data: t }) }; } });
      check('a field a teammate filled ' + what + ' is not written over', [d.rows[0].status, d.rows[0].error, sent.length], ['failed', 'Asana has something newer', busy]); } }

  /* the writer asks for the field's text, or it could never see the Point Person */
  check('the read asks for text_value', calls.filter(c => c.method === 'GET').every(c => /custom_fields\.text_value/.test(c.url) && /custom_fields\.display_value/.test(c.url)), true);

  /* agents: the Point Person */
  async function agentsRun(current, ids, extra) {
    const x = runner(() => withPP(current));
    const d = fakeDb([Object.assign({ id: 'a1', status: 'waiting', task_gid: 't1', field: 'agentIds', asana_field: PPF, value: ids }, extra || {})]);
    const res = await AW.writeWaiting({ db: d, cfg: { asanaToken: 'tok' }, fetch: x.fetch, roster: ROS.roster, initials: ROS.initials });
    return { res, row: d.rows[0], puts: x.calls.filter(c => c.method === 'PUT'), gets: x.calls.filter(c => c.method === 'GET') };
  }
  const put = v => [{ method: 'PUT', url: '/tasks/t1', body: { data: { custom_fields: { cf4: v } } }, auth: 'Bearer tok' }];
  let a = await agentsRun(null, ['john-gasdaska', 'katie-cook']);
  check('agents: a waiting row sets the Point Person to the initials', [a.res, a.puts], [{ done: 1, failed: 0 }, put('JG/KC')]);
  check('agents: the field is read first, and once more right before the write', a.gets.length, 2);
  a = await agentsRun(null, ['karen-conlon']);
  check('agents: an unknown id fails with the plain sentence, no PUT', [a.row.status, a.row.error, a.puts.length], ['failed', 'an agent has no initials in Asana yet. Tell Matt', 0]);
  a = await agentsRun('JG/KC', ['john-gasdaska', 'katie-cook']);
  check('agents: already the same set and lead: done without a PUT', [a.row.status, a.puts.length], ['done', 0]);
  a = await agentsRun('JG/TJ/KC', ['john-gasdaska', 'katie-cook', 'tj-verdiglione']);
  check('agents: only the tail differs: done without a PUT', [a.row.status, a.puts.length], ['done', 0]);
  a = await agentsRun('KC/JG', ['john-gasdaska', 'katie-cook']);
  check('agents: a lead change with the same people is written', [a.row.status, a.puts], ['done', put('JG/KC')]);
  a = await agentsRun('JG/JW', ['john-gasdaska']);
  check('agents: a departed person is dropped', a.puts, put('JG'));
  a = await agentsRun('KC/CB', ['katie-cook']);
  check('agents: an initial the roster cannot place is kept (an identical rewrite)', a.puts, put('KC/CB'));
  a = await agentsRun('JG/JW/CB', ['katie-cook']);
  check('agents: the keep-and-drop rule reads the field text', a.puts, put('KC/CB'));
  a = await agentsRun('', ['katie-cook']);
  check('agents: a field never filled gets the roster initials alone', a.puts, put('KC'));
  a = await agentsRun(null, ['katie-cook']);
  check('agents: no text at all, the same', a.puts, put('KC'));
  const x2 = runner(() => ({ gid: 't1', custom_fields: [{ gid: 'cf4', name: PPF, resource_subtype: 'text', display_value: 'JG/JW/CB' }] }));
  const d2 = fakeDb([{ id: 'a2', status: 'waiting', task_gid: 't1', field: 'agentIds', asana_field: PPF, value: ['katie-cook'] }]);
  await AW.writeWaiting({ db: d2, cfg: { asanaToken: 'tok' }, fetch: x2.fetch, roster: ROS.roster, initials: ROS.initials });
  check('agents: display_value stands in when text_value is absent', x2.calls.filter(c => c.method === 'PUT').map(c => c.body.data.custom_fields.cf4), ['KC/CB']);
  // the writer loads the roster itself when the caller gives none
  const x3 = runner(() => withPP(null));
  const d3 = fakeDb([{ id: 'a3', status: 'waiting', task_gid: 't1', field: 'agentIds', asana_field: PPF, value: ['john-gasdaska'] }]);
  await AW.writeWaiting({ db: d3, cfg: { asanaToken: 'tok' }, fetch: x3.fetch });
  check('agents: the roster loads by itself', x3.calls.filter(c => c.method === 'PUT').length, 1);

  const m28 = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'migrations', '0028_sync_source_of_truth.sql'), 'utf8');
  const fnb = m28.slice(m28.indexOf('function public.asana_field_of')); const fnBody = fnb.slice(0, fnb.indexOf('$$;', fnb.indexOf('$$ ') + 3));
  const inMig = [...fnBody.matchAll(/then '([^']+)'/g)].map(m => m[1]);
  check('the list matches 0028\'s asana_field_of', [AW.FIELDS.slice().sort(), AW.FIELDS.every(f => inMig.includes(f))], [inMig.slice().sort(), true]);
  check('the list has the Point Person and none of the four read-only fields', [AW.FIELDS.includes(PPF), ['💵 Current Price', '💵 Original Price', 'ℹ️ INT SF', 'Listing Copy'].some(f => AW.FIELDS.includes(f))], [true, false]);

  /* ---------- R3: a listing's stage (writeStage, the queue's stage branch, the switch) ---------- */
  {
    const BASE = 'https://app.asana.com/api/1.0';
    const NOW = '2026-12-18T15:00:00.000Z', FRESH = '2026-12-18T14:58:00.000Z', OLD = '2026-12-18T14:49:00.000Z';
    const OPTS = [['o-prep', 'In Prep to List'], ['o-act', '🟢 Active'], ['o-totm', 'TOTM'], ['o-rem', 'Listing Removed'], ['o-grave', '🪦 Graveyard'], ['o-ao', 'Accepted Offer'], ['o-old', 'Coming Soon', false]];
    const SECS = [['s-leads', '👋 Leads'], ['s-prep', '🛠️ In Prep to List'], ['s-act', '🟢 Active'], ['s-ao', '🤝 Accepted Offer/Attorney Review'], ['s-ic', '📝 In Contract'], ['s-grave', '🪦 Graveyard'], ['s-post', '💰 Post-Closing'], ['s-done', '✅ Complete']];
    /* a made-up Asana holding one task, t9, in project P1; every request is recorded, and anything but the
       calls writeStage may make throws (a PUT, a status write, among them) */
    const stageAsana = o => {
      o = o || {};
      const calls = [], bodies = [], st = { status: o.status === undefined ? '🟢 Active' : o.status, section: o.section || '🟢 Active' };
      const task = () => ({ gid: 't9', name: o.nameOf ? o.nameOf(calls) : o.name || '1 Test St - 1A', completed: !!o.completed,
        memberships: o.noMember ? [{ project: { gid: 'OTHER' }, section: { gid: 's-x', name: '🟢 Active' } }] : [{ project: { gid: 'OTHER' }, section: { gid: 's-y', name: '🪦 Graveyard' } }, { project: { gid: 'P1' }, section: { gid: (SECS.find(s => s[1] === st.section) || [])[0], name: st.section } }],
        custom_fields: o.noField ? [] : [{ gid: 'cfS', name: 'Listing Status', resource_subtype: 'enum', enum_value: st.status ? { gid: 'x', name: st.status } : null,
          enum_options: (o.options || OPTS).map(x => ({ gid: x[0], name: x[1], enabled: x[2] !== false })) }].concat(Object.keys(o.dates || {}).map(n => ({ gid: 'd-' + n, name: n, resource_subtype: o.asText ? 'text' : 'date', date_value: o.dates[n] ? { date: o.dates[n] } : null }))) });
      const fetch = async (url, init) => {
        const p = url.replace(BASE, ''), bare = p.split('?')[0], body = init.body ? JSON.parse(init.body) : null;
        calls.push(init.method + ' ' + bare); if (body) bodies.push(body);
        const ok = data => ({ ok: true, status: 200, headers: { get: () => null }, json: async () => ({ data }) });
        if (init.method === 'GET' && bare === '/tasks/t9') return ok(task());
        if (init.method === 'GET' && bare === '/projects/P1/sections') return ok((o.sections || SECS).map(s => ({ gid: s[0], name: s[1] })));
        if (init.method === 'GET' && bare === '/tasks/t9/subtasks') return ok(o.subtasks || []);
        if (init.method === 'GET' && bare === '/tasks/t9/stories') return ok(o.stories || []);
        if (init.method === 'PUT' && bare === '/tasks/t9' && o.dates) {   // a forward move's date, one field and nothing else
          const cf = body.data.custom_fields, k = Object.keys(cf);
          if (Object.keys(body.data).length !== 1 || k.length !== 1 || !(k[0].slice(2) in o.dates)) throw new Error('the write carried something besides the date');
          if (o.busyPut) { const f = o.busyPut; o.busyPut = null; f(o); return { ok: false, status: 429, headers: { get: () => '1' } }; }
          if (o.failPut) return { ok: false, status: o.failPut };
          if (!o.dropPut) o.dates[k[0].slice(2)] = cf[k[0]].date;
          if (o.onPut) o.onPut(st, o);
          return o.lostPut ? { ok: false, status: 500 } : ok(task());
        }
        if (init.method === 'GET' && /^\/sections\/s-(?:leads|prep)\/tasks$/.test(bare) && 'open' in o) { if (o.open === null) return { ok: false, status: 500, headers: { get: () => null } }; return ok(bare.indexOf('s-leads') !== -1 ? o.open : []); }
        const add = /^\/sections\/([^/]+)\/addTask$/.exec(bare);
        if (init.method === 'POST' && add) {
          if (JSON.stringify(body) !== JSON.stringify({ data: { task: 't9' } })) throw new Error('addTask carried something besides the task');
          if (o.failAdd) return { ok: false, status: o.failAdd };
          st.section = (SECS.find(s => s[0] === add[1]) || [])[1]; return ok({});
        }
        throw new Error('a call writeStage may not make: ' + init.method + ' ' + bare);
      };
      return { calls, bodies, st, fetch, call: AW.asanaCall({ token: 'tok', fetch, sleep: () => Promise.resolve() }) };
    };
    const writes = a => a.calls.filter(c => !/^GET /.test(c));
    const home = json => { const d = fs.mkdtempSync(path.join(HOME, 'sw-')); if (json !== undefined) fs.writeFileSync(path.join(d, 'stage-write.json'), json); return d; };
    const PROP = { id: 'p9', version: 3, stage: 'Live', asana_gid: 't9', asana: { projectGid: 'P1', status: 'Active', permalink: 'https://app.asana.com/0/1/2' } };
    const NYCFG = { asanaToken: 'tok', asana: { listings: { NYC: 'P1' } } };   // a listing with no market is New York's, and its project here is P1
    const props = () => [{ ...PROP, asana: { ...PROP.asana } }];
    const stageRow = (move, extra) => Object.assign({ id: 'sr1', status: 'waiting', property_id: 'p9', change_id: null, task_gid: 't9', field: 'stage', asana_field: 'Listing Status', value: move, asked_by: 'Avery Sample', asked_at: FRESH }, extra || {});
    const run = async (a, rows, json, extra) => {
      const d = fakeDb(rows, props()), logged = [];
      const res = await AW.writeWaiting(Object.assign({ db: d, cfg: NYCFG, fetch: a.fetch, home: home(json), now: NOW, sections: new Map(), stageState: { at: 0 }, sleep: () => Promise.resolve(), log: m => logged.push(m) }, extra || {}));
      return { res, d, row: d.rows[0], logged };
    };
    const SAY = AW.STAGE_SAY;
    { const asks = async (o, rows, json) => { const got = []; await run(stageAsana(o || {}), rows || [stageRow('lost')], json || '{"on":true}', { onSent: q => got.push([q.task_gid, q.field]) }); return got; };
      check('read back (follow-write.js): a stage move that landed, or may have, and one a person made first; never one refused before Asana was asked', [await asks(), await asks({ failAdd: 500 }), await asks({ status: '🔴 In Contract', section: '🔴 In Contract' }), await asks({}, [stageRow('lost', { task_gid: 'other' })])],
        [[['t9', 'stage']], [['t9', 'stage']], [['t9', 'stage']], []]); }
    { const d = fakeDb([stageRow('lost')], props()), x = stageAsana({}); d.members = [{ name: 'Avery Sample', active: false, role: 'owner' }];
      await AW.writeWaiting({ db: d, cfg: NYCFG, fetch: x.fetch, home: home('{"on":true}'), now: NOW, sections: new Map(), stageState: { at: 0 }, sleep: () => Promise.resolve(), log: () => {} });
      check('who asked: a move asked for by someone since taken off the team is never sent', [d.rows[0].status, d.rows[0].error, x.calls], ['failed', 'whoever asked can\'t change this listing now', []]); }
    const ON = '{"on":true}', STRAY = '{"on":true,"deals":true}';

    /* writeStage by itself: a section move, never a status */
    let a = stageAsana({});
    let w = await AW.writeStage('t9', 'P1', MOVES.of('lost'), { call: a.call, sections: new Map() });
    check('writeStage: four calls and nothing else, in order (no status write)', a.calls, ['GET /tasks/t9', 'GET /projects/P1/sections', 'GET /tasks/t9', 'POST /sections/s-grave/addTask']);
    check('writeStage: the task into the section, and the Listing Status left exactly as it was', [a.bodies, a.st, w], [[{ data: { task: 't9' } }],
      { status: '🟢 Active', section: '🪦 Graveyard' }, { before: { status: '🟢 Active', section: '🟢 Active', stage: 'Live' }, wrote: { section: true } }]);
    for (const m of ['withdrawn', 'paused']) {
      a = stageAsana({ status: '🛠️ nothing', section: '🛠️ In Prep to List' });
      await AW.writeStage('t9', 'P1', MOVES.of(m), { call: a.call, sections: new Map() });
      check('writeStage: ' + m + ' is the same move (the section is the task\'s place in THIS project), and no write names a status', [a.st.section, writes(a)], ['🪦 Graveyard', ['POST /sections/s-grave/addTask']]);
    }
    { const cache = new Map(); a = stageAsana({});
      await AW.writeStage('t9', 'P1', MOVES.of('lost'), { call: a.call, sections: cache });
      await AW.writeStage('t9', 'P1', MOVES.of('paused'), { call: a.call, sections: cache });
      check('writeStage: a project\'s sections are read once per run', a.calls.filter(c => c === 'GET /projects/P1/sections').length, 1); }
    const refuses = async (o, target, opts) => { const x = stageAsana(o); let said = null; try { await AW.writeStage('t9', 'P1', target || MOVES.of('lost'), Object.assign({ call: x.call, sections: new Map() }, opts || {})); } catch (e) { said = e.message; } return [said, writes(x)]; };
    check('writeStage: a completed task is refused before any write', await refuses({ completed: true }), ['The Asana task is marked complete', []]);
    { const DUP = 'The Asana task is marked as a duplicate', D = '1 Test St - 1A [Duplicate]';
      check('writeStage: a task marked [Duplicate] is refused before any write, however it is typed, and when it is in the section already', [await refuses({ name: D }), await refuses({ name: '[ duplicate ] 1 Test St - 1A' }), await refuses({ name: D, section: '🪦 Graveyard' })], [[DUP, []], [DUP, []], [DUP, []]]);
      check('writeStage: marked between the first look and the move: nothing is sent', await refuses({ nameOf: calls => (calls.filter(c => c === 'GET /tasks/t9').length > 1 ? D : '1 Test St - 1A') }), [DUP, []]);
      for (const m of ['lost', 'won', 'back-active']) { const x = stageAsana(Object.assign({ name: D }, m === 'won' ? { status: 'Leads', section: '📞 Leads' } : m === 'lost' ? {} : { status: null, section: '🪦 Graveyard' })), P = props(); if (m === 'won') P[0].stage = 'Pitch'; else if (m !== 'lost') P[0].stage = 'Off market';
        const d = fakeDb([stageRow(m)], P); await AW.writeWaiting({ db: d, cfg: NYCFG, fetch: x.fetch, home: home('{"on":true,"back":true}'), now: NOW, sections: new Map(), stageState: { at: 0 }, sleep: () => Promise.resolve(), log: () => {} });
        check('a move on a task marked [Duplicate], ' + m + ': failed in plain words, nothing sent', [d.rows[0].status, d.rows[0].error, writes(x)], ['failed', 'the Asana task is marked as a duplicate. Tell Matt', []]); } }
    check('writeStage: a task not in that project is refused before any write', await refuses({ noMember: true }), ['The Asana task is not in its listings project', []]);
    check('writeStage: a task with no Listing Status field is still moved (the status is never written, so it does not matter)', await (async () => { const x = stageAsana({ noField: true, section: '🛠️ In Prep to List' }); await AW.writeStage('t9', 'P1', MOVES.of('lost'), { call: x.call, sections: new Map() }); return [writes(x), x.st.section]; })(), [['POST /sections/s-grave/addTask'], '🪦 Graveyard']);
    check('writeStage: a missing section is refused before any write', await refuses({ sections: SECS.filter(s => s[0] !== 's-grave') }), ['Asana\'s project has no section called graveyard', []]);
    check('writeStage: no target section, nothing is asked; a status in the target is ignored', [await refuses({}, { status: 'active' }), await refuses({}, { status: 'totm', section: 'graveyard' })], [['There is no section to move the task to', []], [null, ['POST /sections/s-grave/addTask']]]);
    const lostFrom = s => MOVES.allowedFrom('lost', s);
    check('writeStage: a stage the move is not allowed from (a deal stage, Off market by status, Leads) is refused before any write',
      [await refuses({ status: 'Accepted Offer', section: '🤝 Accepted Offer/Attorney Review' }, null, { allowed: lostFrom }), await refuses({ status: '🪦 Graveyard', section: '🟢 Active' }, null, { allowed: lostFrom }), await refuses({ status: null, section: '👋 Leads' }, null, { allowed: lostFrom })],
      Array(3).fill(['Asana already shows a different status', []]));
    a = stageAsana({ status: '🪦 Graveyard', section: '🪦 Graveyard' });
    w = await AW.writeStage('t9', 'P1', MOVES.of('paused'), { call: a.call, sections: new Map(), allowed: () => false });
    check('writeStage: already in the section: one read, nothing written, and the stage test is never asked (a retry after Asana\'s rule set the status goes through quietly)', [a.calls, w.wrote], [['GET /tasks/t9'], { section: false }]);
    a = stageAsana({ status: '🪦 Graveyard', section: '🟢 Active' });
    w = await AW.writeStage('t9', 'P1', MOVES.of('lost'), { call: a.call, sections: new Map() });
    check('writeStage: with no compare given (the proof on the test listing) the section move is made, and the status is not touched', [writes(a), w.wrote, a.st.status], [['POST /sections/s-grave/addTask'], { section: true }, '🪦 Graveyard']);
    a = stageAsana({ failAdd: 500 });
    { let e = null; try { await AW.writeStage('t9', 'P1', MOVES.of('lost'), { call: a.call, sections: new Map() }); } catch (x) { e = x; }
      check('writeStage: a failed section move is just a failed move: no half-done state, no retry', [e && e.message, e && e.said, e && e.wrote, writes(a), a.st], ['Asana answered 500', undefined, { section: false }, ['POST /sections/s-grave/addTask'], { status: '🟢 Active', section: '🟢 Active' }]); }
    a = stageAsana({});
    const rec = await AW.stageRecord(async (m, p) => { if (m !== 'GET') throw new Error('stageRecord wrote'); return /subtasks/.test(p) ? [{ gid: '2', name: 'b', completed: false }, { gid: '1', name: 'a', completed: true }]
      : /stories/.test(p) ? [{ type: 'comment' }, { type: 'system' }, { type: 'comment' }, { type: 'system' }] : Object.assign(await a.call(m, p), { followers: [{ gid: 'f2', name: 'B' }, { gid: 'f1', name: 'A' }] }); }, 't9', 'P1');
    check('stageRecord: reads only, and gives what the proof compares (comments counted from the one response, system stories not counted)', rec, { name: '1 Test St - 1A', completed: false, inProject: true, status: '🟢 Active', section: '🟢 Active', stage: 'Live',
      followers: [{ gid: 'f1', name: 'A' }, { gid: 'f2', name: 'B' }], subtasks: [{ gid: '1', name: 'a', completed: true }, { gid: '2', name: 'b', completed: false }], comments: 2 });

    { // stageRecord(call, gid, project, { who: true }): subtasks asked for their assignee, stories for their subtype; the default record is unchanged
      const mk = () => { const asked = [];
        const call = async (m, p) => { asked.push(m + ' ' + p.replace(/^\/tasks\/t9/, '').replace(/^.*\?opt_fields=/, p.indexOf('?') === -1 ? '' : '?'));
          if (/subtasks/.test(p)) return [{ gid: '2', name: 'b', completed: false, assignee: { name: 'Pat' } }, { gid: '1', name: 'a', completed: true, assignee: null }];
          if (/stories/.test(p)) return [{ type: 'comment', resource_subtype: 'comment_added' }, { type: 'system', resource_subtype: 'section_changed' }, { type: 'system', resource_subtype: 'section_changed' }];
          return Object.assign(await stageAsana({}).call(m, p), { followers: [] }); };
        return { asked, call }; };
      const p1 = mk(), plain = await AW.stageRecord(p1.call, 't9', 'P1'), p2 = mk(), who = await AW.stageRecord(p2.call, 't9', 'P1', { who: true });
      check('stageRecord: with no option the subtasks and stories are asked for as before, and the record has no assignee and no story count',
        [p1.asked.slice(1), plain.subtasks.some(s => 'assignee' in s), 'stories' in plain], [['GET ?name,completed', 'GET ?type'], false, false]);
      check('stageRecord: with { who: true } subtasks are asked for name,completed,assignee.name and stories for type,resource_subtype; the record gains assignee on each subtask and a story count by subtype',
        [p2.asked.slice(1), who.subtasks.map(s => s.assignee), who.stories, who.comments], [['GET ?name,completed,assignee.name', 'GET ?type,resource_subtype'], [null, 'Pat'], { comment_added: 1, section_changed: 2 }, 1]);
      check('stageRecord: only GETs, with or without the option', p1.asked.concat(p2.asked).every(x => /^GET /.test(x)), true); }

    /* keepWhy: the reason, kept in the listing's own asana before the move; never throws */
    { const at = new Date('2026-12-18T15:00:00.000Z'), logged = [];
      let d = fakeDb([], props());
      check('keepWhy: stores offWhy, offWhyAt and (from the sixth argument) offFrom beside what asana already holds, by version, and reports true', [await AW.keepWhy(d, d.props[0], 'withdrawn', at, m => logged.push(m), 'Live'), d.props[0].asana, d.props[0].version, d.propLog],
        [true, { projectGid: 'P1', status: 'Active', permalink: 'https://app.asana.com/0/1/2', offWhy: 'withdrawn', offWhyAt: '2026-12-18T15:00:00.000Z', offFrom: 'Live' }, 4, [['p9', ['asana']]]]);
      d = fakeDb([], props());
      check('keepWhy: offFrom is stored for Prep, and never for any other stage (Off market through the retry door, a deal stage, none)', [await AW.keepWhy(d, d.props[0], 'lost', at, () => {}, 'Prep'), d.props[0].asana.offFrom,
        (await AW.keepWhy(d, d.props[0], 'paused', at, () => {}, 'Off market'), d.props[0].asana.offFrom), (await AW.keepWhy(d, d.props[0], 'lost', at, () => {}, 'In contract'), d.props[0].asana.offFrom), (await AW.keepWhy(d, d.props[0], 'lost', at, () => {}), d.props[0].asana.offFrom)], [true, 'Prep', 'Prep', 'Prep', 'Prep']);
      d = fakeDb([], props());
      check('keepWhy: with no stage given offFrom is simply not there', [await AW.keepWhy(d, d.props[0], 'lost', at, () => {}, 'Off market'), 'offFrom' in d.props[0].asana], [true, false]);
      d = fakeDb([], props());
      const stale = d.props[0]; d.props[0].asana.fromAnotherWriter = 'kept';
      check('keepWhy: it re-reads the row first, so a field another writer added since the page read it survives', [await AW.keepWhy(d, { id: 'p9', version: 1, asana: { projectGid: 'P1' } }, 'lost', at), stale.asana.fromAnotherWriter, stale.asana.offWhy], [true, 'kept', 'lost']);
      d = fakeDb([], props()); d.conflicts = 2;
      check('keepWhy: two conflicts, then it stores (three tries in all), re-reading each time', [await AW.keepWhy(d, d.props[0], 'paused', at), d.props[0].asana.offWhy, d.propLog.length], [true, 'paused', 1]);
      d = fakeDb([], props()); d.conflicts = 3;
      check('keepWhy: three conflicts: false, nothing stored, the reason goes to the log, nothing thrown', [await AW.keepWhy(d, d.props[0], 'lost', at, m => logged.push(m)), d.props[0].asana.offWhy, logged.length], [false, undefined, 1]);
      d = fakeDb([], props()); d.failProps = true;
      check('keepWhy: a database error other than a conflict is not retried: false', [await AW.keepWhy(d, d.props[0], 'lost', at, () => {}), d.props[0].asana.offWhy], [false, undefined]);
      d = fakeDb([], []);
      check('keepWhy: a listing that is not there: false', await AW.keepWhy(d, { id: 'nobody' }, 'lost', at, () => {}), false);
      d = fakeDb([], props()); d.select = async () => { throw new Error('away'); };
      check('keepWhy: a read that throws is false too, never thrown', await AW.keepWhy(d, { id: 'p9' }, 'lost', at, () => {}), false); }

    /* the switch file, read strictly */
    const sw = json => AW.readStageSwitch(AW.stageSwitchFile(home(json)));
    check('switch: a missing file is off', sw(undefined), { on: false, back: false });
    const BAD = ['', 'true', 'null', '"on"', '1', '[{"on":true}]', '{"on":"true"}', '{"on":1}', '{"on":"yes"}', '{"On":true}', '{"on":true,}', '{on:true}', '{"deals":true}', '{"on":false,"deals":true}', '{"on":null}', '{"stage":{"on":true}}'];
    check('switch: each malformed file is off', BAD.map(sw).filter(x => x.on), []);
    check('switch: a malformed or missing file says neither word', BAD.map(sw).concat([sw(undefined)]).filter(x => x.back), []);
    check('switch: on is exactly true; every other key, a stray "deals" among them, is ignored, and `back` is false unless it is set', [sw(ON), sw(STRAY), sw('{"on":true,"deals":"true"}'), sw('{"on":true,"note":"x"}')], Array(4).fill({ on: true, back: false }));
    check('switch: back is true only with on true and the key exactly true; anything else (a string, 1, null, false, absent) leaves it false', [sw('{"on":true,"back":true}'), sw('{"on":true,"back":"true"}'), sw('{"on":true,"back":1}'), sw('{"on":true,"back":null}'), sw('{"on":true,"back":false}'), sw('{"on":false,"back":true}'), sw('{"back":true}'), sw('{"on":"true","back":true}')],
      [{ on: true, back: true }, { on: true, back: false }, { on: true, back: false }, { on: true, back: false }, { on: true, back: false }, { on: false, back: false }, { on: false, back: false }, { on: false, back: false }]);
    check('switch: its word for the page is off, on or on+back', [AW.stageWord(sw('{"on":true,"back":true}')), AW.stageWord(sw('{"on":true,"back":"true"}')), AW.stageWord(sw('{"on":true,"back":false}')), AW.stageWord(sw('{"on":false,"back":true}')), AW.stageWord(sw('{"back":true}')), AW.stageWord(sw('{oops')), AW.stageWord({ on: true, back: true })], ['on+back', 'on', 'on', 'off', 'off', 'off', 'on+back']);
    check('switch: its word for the page is on or off, and "on+deals" opens nothing', [AW.stageWord(sw(ON)), AW.stageWord(sw(STRAY)), AW.stageWord(sw('{"on":1}')), AW.stageWord(null), AW.stageWord({ deals: true })].concat([MOVES.isOn('off'), MOVES.isOn('on+deals'), MOVES.ON]), ['on', 'on', 'off', 'off', 'off', false, false, ['on', 'on+back']]);
    check('switch: the default file is stage-write.json in the helper\'s home (this test\'s own folder), never config.json', AW.stageSwitchFile(), path.join(HOME, 'stage-write.json'));
    const awSrc = fs.readFileSync(path.join(__dirname, '..', 'helper', 'asana-write.js'), 'utf8');
    check('switch: the writer never makes the file, and reads no config.json', [/appendFileSync|mkdirSync/.test(awSrc), (awSrc.match(/writeFileSync/g) || []).length, /config\.json'/.test(awSrc)], [false, 1, false]);   // the only file it writes is the daily count's (one function: one more, or one given back)

    /* the queue: off, a missing file and each malformed file mean no call and no claim */
    const offs = [undefined].concat(BAD), offOut = [];
    for (const json of offs) { const x = stageAsana({}), r = await run(x, [stageRow('lost')], json); offOut.push([r.res, r.row.status, x.calls.length, r.d.log.length]); }
    check('queue: off, a missing file and each malformed file: no call to Asana and no claim', offOut.filter(x => JSON.stringify(x) !== JSON.stringify([{ done: 0, failed: 0 }, 'waiting', 0, 0])), []);
    a = stageAsana({});
    let r = await run(a, [stageRow('lost'), { id: 'z1', status: 'waiting', task_gid: 't1', field: 'made-up', asana_field: '📍 Zip', value: '1' }], undefined);
    check('queue: off: the read asks only for the workspace\'s field keys; a row of any other field is never claimed', [r.d.reads.filter(x => x[0] === 'asana_writes' && x[1].status === 'waiting' && !x[1].field).map(x => x[2]), r.d.rows.map(x => x.status)],
      [[['field=in.(agentIds,lotSize,zip,county,mapsUrl,listingUrl)']], ['waiting', 'waiting']]);
    r = await run(stageAsana({}), [stageRow('lost')], ON);
    check('queue: on: the read adds stage', r.d.reads.filter(x => x[0] === 'asana_writes' && x[1].status === 'waiting' && !x[1].field).map(x => x[2]), [['field=in.(agentIds,lotSize,zip,county,mapsUrl,listingUrl,stage)']]);
    { const fnKeys = [...fnBody.matchAll(/when '([^']+)'\s+then/g)].map(m => m[1]);
      check('queue: the field keys are 0028\'s asana_field_of keys, and stage is not one of them', [AW.WORKSPACE_KEYS.slice().sort(), fnKeys.length, AW.WORKSPACE_KEYS.includes('stage')], [fnKeys.slice().sort(), 6, false]);
      check('queue: the filter is one helper/supabase.js takes', /^[a-z_][a-z0-9_]*=in\.\(([A-Za-z0-9_-]+(?:,[A-Za-z0-9_-]+)*)\)$/.test(AW.queueFilter({ on: true })), true); }

    /* the queue, on */
    a = stageAsana({}); r = await run(a, [stageRow('lost')], ON);
    check('queue: on, a lost row: the property is read for its project, the reason is stored, the section move is made (four calls, no status), the row is done',
      [r.res, r.row.status, r.row.error, a.calls, a.st, r.d.reads.filter(x => x[0] === 'properties').map(x => x[1]).slice(0, 1), r.d.props[0].asana.offWhy, r.d.props[0].asana.offWhyAt, r.d.propLog],
      [{ done: 1, failed: 0 }, 'done', null, ['GET /tasks/t9', 'GET /projects/P1/sections', 'GET /tasks/t9', 'POST /sections/s-grave/addTask'], { status: '🟢 Active', section: '🪦 Graveyard' }, [{ id: 'p9' }], 'lost', NOW, [['p9', ['asana']]]]);
    for (const m of ['withdrawn', 'paused']) { const x = stageAsana({}), y = await run(x, [stageRow(m)], ON); check('queue: ' + m + ' stores its own word and makes the same move', [y.row.status, y.d.props[0].asana.offWhy, writes(x)], ['done', m, ['POST /sections/s-grave/addTask']]); }
    check('queue: the reason is stored FIRST, then Asana is moved, then the row is marked done, and nothing else follows (no sync is asked for)', await (async () => {
      const order = [], x = stageAsana({}), d = fakeDb([stageRow('lost')], props()), upd = d.update;
      d.update = async (t, m, patch, o) => { const out = await upd(t, m, patch, o); order.push(t === 'properties' ? 'reason' : t + ':' + patch.status); return out; };
      const f = async (url, init) => { order.push(init.method); return x.fetch(url, init); };
      await AW.writeWaiting({ db: d, cfg: NYCFG, fetch: f, home: home(ON), now: NOW, sections: new Map(), stageState: { at: 0 }, log: () => {} });
      return order; })(), ['asana_writes:working', 'reason', 'GET', 'GET', 'GET', 'POST', 'asana_writes:done']);
    check('queue: the writer never asks for a sync: the stage code does not name the sync\'s own function', /oneTask|applyRun|asana\/sync|asana\/events/.test(fs.readFileSync(path.join(__dirname, '..', 'helper', 'asana-write.js'), 'utf8')), false);
    const fails = async (o, row, json, extra) => { const x = stageAsana(o), y = await run(x, [row || stageRow('lost')], json || ON, extra); return [y.res, y.row.status, y.row.error, writes(x)]; };
    const FAILED = { done: 0, failed: 1 };
    check('queue: a completed task fails without a write', await fails({ completed: true }), [FAILED, 'failed', 'the Asana task is marked complete', []]);
    check('queue: a task not in the project fails without a write', await fails({ noMember: true }), [FAILED, 'failed', 'this listing\'s Asana link has changed. Tell Matt', []]);
    const AO = { status: 'Accepted Offer', section: '🤝 Accepted Offer/Attorney Review' };
    check('queue: a changed stage (a deal stage, Leads, a closed deal\'s section, Off market by status) fails without a write, whatever word is asked',
      [await fails(AO), await fails(AO, stageRow('withdrawn')), await fails(AO, stageRow('paused'), STRAY), await fails({ status: null, section: '👋 Leads' }), await fails({ status: 'TOTM', section: 'Post-Closing' }, stageRow('paused')), await fails({ status: '🪦 Graveyard', section: '🟢 Active' })],
      Array(6).fill([FAILED, 'failed', 'Asana already shows a different status', []]));
    check('queue: back and fell-through are not moves any more: a leftover row for either fails without a call', [await fails({}, stageRow('back')), await fails({}, stageRow('fell-through'), STRAY)], Array(2).fill([FAILED, 'failed', 'this listing\'s Asana link has changed. Tell Matt', []]));
    check('queue: a missing section: the row says only that Asana doesn\'t have that section set up, and the missing word goes to the log, not the row',
      await (async () => { const x = stageAsana({ sections: SECS.filter(s => s[0] !== 's-grave') }), y = await run(x, [stageRow('lost')], ON); return [y.row.status, y.row.error, writes(x), y.logged]; })(),
      ['failed', 'Asana doesn\'t have that section set up. Tell Matt', [], ['A stage change failed (Asana doesn\'t have that section set up. Tell Matt): Asana\'s project has no section called graveyard']]);
    check('queue: a task with no Listing Status field is moved like any other (the status is never written)', await (async () => { const x = stageAsana({ noField: true, status: null, section: '🛠️ In Prep to List' }), y = await run(x, [stageRow('lost')], ON); return [y.row.status, writes(x)]; })(), ['done', ['POST /sections/s-grave/addTask']]);
    check('queue: an old row fails without a call (the switch on)', await (async () => { const x = stageAsana({}), y = await run(x, [stageRow('lost', { asked_at: OLD })], ON); return [y.res, y.row.status, y.row.error, x.calls]; })(), [FAILED, 'failed', 'took too long', []]);
    check('queue: an old row fails the same with the switch off', await (async () => { const x = stageAsana({}), y = await run(x, [stageRow('lost', { asked_at: OLD })], undefined); return [y.res, y.row.status, y.row.error, x.calls]; })(), [FAILED, 'failed', 'took too long', []]);
    check('queue: an old working row is failed too, saying to check Asana (it may have been stopped part-way, so the page will not say "Nothing changed"); a young one is left', await (async () => { const y = await run(stageAsana({}), [stageRow('lost', { asked_at: OLD, status: 'working' }), stageRow('lost', { id: 'sr2', status: 'working' })], ON); return y.d.rows.map(x => [x.status, x.error || null]); })(), [['failed', 'took too long. Check Asana'], ['working', null]]);
    check('queue: a row with no time on it is never written', await fails({}, stageRow('lost', { asked_at: null })), [FAILED, 'failed', 'took too long', []]);
    check('queue: with nothing waiting or half-done, one small read is all it asks of the edits', (await run(stageAsana({}), [], undefined)).d.reads.filter(x => x[0] === 'asana_writes'), [['asana_writes', {}, ['status=in.(waiting,working)']]]);
    check('queue: the old-row read is two small reads by equality', (await run(stageAsana({}), [stageRow('lost', { status: 'working' })], undefined)).d.reads.filter(x => x[1].field === 'stage'), [['asana_writes', { field: 'stage', status: 'waiting' }, null], ['asana_writes', { field: 'stage', status: 'working' }, null]]);
    check('queue: a failed section move (a server error: it may have landed): the row fails "Asana did not answer. Check Asana", nothing else was written, and the reason already stored is left for the next read to drop',
      await (async () => { const x = stageAsana({ failAdd: 500 }), y = await run(x, [stageRow('lost')], ON); return [y.res, y.row.status, y.row.error, writes(x), x.st, y.d.props[0].asana.offWhy]; })(),
      [FAILED, 'failed', 'Asana did not answer. Check Asana', ['POST /sections/s-grave/addTask'], { status: '🟢 Active', section: '🟢 Active' }, 'lost']);
    check('queue: the reason could not be saved: the row fails "the reason could not be saved. Try again", Asana is never called, the Listing Status and the section stay, and the full reason is logged',
      await (async () => { const x = stageAsana({}), d = fakeDb([stageRow('lost')], props()), logged = []; d.failProps = true;
        const res = await AW.writeWaiting({ db: d, cfg: NYCFG, fetch: x.fetch, home: home(ON), now: NOW, sections: new Map(), stageState: { at: 0 }, log: m => logged.push(m) });
        return [res, d.rows[0].status, d.rows[0].error, x.calls, d.props[0].asana.offWhy, logged.length]; })(),
      [FAILED, 'failed', 'the reason could not be saved. Try again', [], undefined, 2]);
    check('queue: three version conflicts in a row fail the row the same way, with no Asana call; two conflicts then a store go through',
      await (async () => { const out = []; for (const n of [3, 2]) { const x = stageAsana({}), d = fakeDb([stageRow('lost')], props()); d.conflicts = n;
        await AW.writeWaiting({ db: d, cfg: NYCFG, fetch: x.fetch, home: home(ON), now: NOW, sections: new Map(), stageState: { at: 0 }, log: () => {} });
        out.push([d.rows[0].status, d.rows[0].error, x.calls.length]); } return out; })(),
      [['failed', 'the reason could not be saved. Try again', 0], ['done', null, 4]]);
    { const page = fs.readFileSync(path.join(__dirname, '..', 'assets', 'js', 'job-page', 'stage-ask.js'), 'utf8');
      check('queue: the two reasons the job page reads for itself are spelled there as they are stored here (the reason that could not be saved; a reason ending "Check Asana")',
        [SAY.keep, page.includes('var KEEP = \'' + SAY.keep + '\''), [SAY.restart, SAY.oldWorking].every(s => / Check Asana$/.test(s)), /var UNSURE = \/ Check Asana\$\/;/.test(page),
          Object.keys(SAY).filter(k => k !== 'restart' && k !== 'oldWorking' && k !== 'awayMaybe' && k !== 'dateMaybe' && k !== 'dateAway' && / Check Asana$/.test(SAY[k])), 'partly' in SAY], ['the reason could not be saved. Try again', true, true, true, [], false]);
      check('queue: the page reads a reason ending "Check Asana" as nobody knowing what was written; awayMaybe is one of them (and the other new keys are not)', [[SAY.restart, SAY.oldWorking, SAY.awayMaybe].every(s => / Check Asana$/.test(s)), ['dark', 'moved', 'notGrave'].filter(k => / Check Asana$/.test(SAY[k]))], [true, []]); }
    check('queue: asked again after Asana\'s own rule has set the status (the task already sits in the Graveyard section): done with one read, the word stored again, nothing sent',
      await (async () => { const x = stageAsana({ status: '🪦 Graveyard', section: '🪦 Graveyard' }), y = await run(x, [stageRow('paused')], ON); return [y.res, y.row.status, x.calls, y.d.props[0].asana.offWhy]; })(), [{ done: 1, failed: 0 }, 'done', ['GET /tasks/t9'], 'paused']);
    check('queue: already there with another word: done with nothing written, the new word stored', await (async () => { const x = stageAsana({ status: 'Listing Removed', section: '🪦 Graveyard' }), y = await run(x, [stageRow('withdrawn')], ON); return [y.res, y.row.status, x.calls, y.d.props[0].asana.offWhy]; })(), [{ done: 1, failed: 0 }, 'done', ['GET /tasks/t9'], 'withdrawn']);
    check('queue: a failed ask stores no word for a move that never got to its row (an old row, a refused task): the listing is untouched',
      await (async () => { const out = []; for (const [o, row] of [[{}, stageRow('lost', { asked_at: OLD })], [{}, stageRow('Sold')], [{}, stageRow('lost', { task_gid: 't8' })]]) { const x = stageAsana(o), y = await run(x, [row], ON); out.push(y.d.propLog.length); } return out; })(), [0, 0, 0]);
    check('queue: a move word the table lacks, another Asana field, a property that is gone, another task, no project: each fails without a call',
      [await fails({}, stageRow('Sold')), await fails({}, stageRow(['lost'])), await fails({}, stageRow('lost', { asana_field: '📍 Zip' })), await fails({}, stageRow('lost', { property_id: 'nobody' })), await fails({}, stageRow('lost', { task_gid: 't8' })),
        await (async () => { const x = stageAsana({}), d = fakeDb([stageRow('lost')], [{ id: 'p9', asana_gid: 't9', asana: {} }]); await AW.writeWaiting({ db: d, cfg: NYCFG, fetch: x.fetch, home: home(ON), now: NOW, stageState: { at: 0 } }); return [d.rows[0].error, x.calls.length]; })()].map(x => x.length === 4 ? [x[2], x[3].length] : x),
      Array(6).fill(['this listing\'s Asana link has changed. Tell Matt', 0]));
    /* the deal stages are no longer reached from here */
    check('queue: a listing Asana shows in Accepted Offer is not moved, with the file saying on or (a stray key) on with deals', [await fails(AO, stageRow('lost')), await fails(AO, stageRow('lost'), STRAY)].map(x => [x[1], x[2], x[3].length]), Array(2).fill(['failed', 'Asana already shows a different status', 0]));
    /* switched off between the read and the row: not claimed */
    { const x = stageAsana({}), d = fakeDb([stageRow('lost')], props()), h = home(ON), inner = d.select;
      d.select = async (t, m, c, o) => { const out = await inner(t, m, c, o); if (t === 'asana_writes' && !m.field) fs.writeFileSync(path.join(h, 'stage-write.json'), '{"on":false}'); return out; };
      const res = await AW.writeWaiting({ db: d, cfg: NYCFG, fetch: x.fetch, home: h, now: NOW, stageState: { at: 0 } });
      check('queue: switched off mid-run: the row is not claimed and Asana is not called', [res, d.rows[0].status, x.calls.length, d.log.length], [{ done: 0, failed: 0 }, 'waiting', 0, 0]); }
    /* a stage row never blocks or changes a field edit beside it */
    { const calls = [], x = stageAsana({});
      const both = async (url, init) => (/\/tasks\/t1/.test(url) ? (calls.push(init.method), { ok: true, status: 200, json: async () => ({ data: init.method === 'GET' ? TASK : {} }) }) : x.fetch(url, init));
      const d = fakeDb([stageRow('lost'), { id: 'z2', status: 'waiting', task_gid: 't1', field: 'zip', asana_field: '📍 Zip', value: '07730' }], props());
      const res = await AW.writeWaiting({ db: d, cfg: NYCFG, fetch: both, home: home(undefined), now: NOW, stageState: { at: 0 } });
      check('queue: off, a field edit beside a stage row is written as ever and the stage row is left', [res, d.rows.map(y => y.status), calls, x.calls.length], [{ done: 1, failed: 0 }, ['waiting', 'done'], ['GET', 'GET', 'PUT'], 0]); }

    /* ---------- R3c: bring it back, and the deal that fell through: loud moves, behind the switch's second word ---------- */
    const BACK = '{"on":true,"back":true}';
    const GRAVE = { status: '🪦 Graveyard', section: '🪦 Graveyard' };
    const DEAL = { status: 'Accepted Offer', section: '🤝 Accepted Offer/Attorney Review' };
    const WHYPROP = () => [{ ...PROP, stage: 'Off market', asana: { ...PROP.asana, offWhy: 'lost', offWhyAt: '2026-12-18T14:00:00.000Z', offFrom: 'Live', other: 'kept' } }];
    const runP = async (a, rows, json, propsOf, extra) => {
      const d = fakeDb(rows, propsOf || props()), logged = [];
      const res = await AW.writeWaiting(Object.assign({ db: d, cfg: NYCFG, fetch: a.fetch, home: home(json), now: NOW, sections: new Map(), stageState: { at: 0 }, sleep: () => Promise.resolve(), log: m => logged.push(m) }, extra || {}));
      return { res, d, row: d.rows[0], logged };
    };
    const propReads = d => d.reads.filter(x => x[0] === 'properties').length;

    // the section move helpers: the one address lives in asana-write.js
    check('isSectionMove: true for the POST to the named section\'s addTask path only; false for a GET, a PUT, a POST to another section or another path',
      [AW.isSectionMove('POST', AW.sectionAddPath('s-act'), 's-act'), AW.isSectionMove('GET', AW.sectionAddPath('s-act'), 's-act'), AW.isSectionMove('PUT', AW.sectionAddPath('s-act'), 's-act'),
        AW.isSectionMove('POST', AW.sectionAddPath('s-grave'), 's-act'), AW.isSectionMove('POST', '/tasks/t9', 's-act'), AW.isSectionMove('POST', AW.sectionAddPath('s-act'), undefined)], [true, false, false, false, false, false]);

    // writeStage by itself, with fromSection and no allowed (a bring-back)
    a = stageAsana(Object.assign({}, GRAVE));
    w = await AW.writeStage('t9', 'P1', { section: 'in prep to list' }, { call: a.call, sections: new Map(), fromSection: ['graveyard'] });
    check('writeStage with fromSection: a task in the Graveyard moves with one POST to the target section, and the status is not written', [a.calls, w.wrote, a.st.status, a.st.section], [['GET /tasks/t9', 'GET /projects/P1/sections', 'GET /tasks/t9', 'POST /sections/s-prep/addTask'], { section: true }, '🪦 Graveyard', '🛠️ In Prep to List']);
    a = stageAsana({ status: '🟢 Active', section: '🪦 Graveyard' });
    w = await AW.writeStage('t9', 'P1', { section: 'in prep to list' }, { call: a.call, sections: new Map(), fromSection: ['graveyard'] });
    check('writeStage with fromSection: a task in the Graveyard whose status word still reads Active (it lags) proceeds: the section is the test', [writes(a), w.before.stage], [['POST /sections/s-prep/addTask'], 'Live']);
    a = stageAsana({ status: '🛠️ nothing', section: '🛠️ In Prep to List' });
    w = await AW.writeStage('t9', 'P1', { section: 'in prep to list' }, { call: a.call, sections: new Map(), fromSection: ['graveyard'] });
    check('writeStage with fromSection: a task already in the target section is a success with nothing written, and that return comes first', [a.calls, w.wrote], [['GET /tasks/t9'], { section: false }]);
    check('writeStage with fromSection: a task in any other section is refused notGrave before any write', [await refuses({ section: '🟢 Active' }, { section: 'in prep to list' }, { fromSection: ['graveyard'] }), await refuses({ status: 'Accepted Offer', section: '📝 In Contract' }, { section: 'in prep to list' }, { fromSection: ['graveyard'] })],
      Array(2).fill(['The Asana task is not in the Graveyard section any more', []]));
    check('writeStage: a completed task or one outside the project is still refused first, before fromSection is asked', [await refuses({ completed: true }, { section: 'active' }, { fromSection: ['graveyard'] }), await refuses({ noMember: true }, { section: 'active' }, { fromSection: ['graveyard'] })],
      [['The Asana task is marked complete', []], ['The Asana task is not in its listings project', []]]);
    check('the deal move (allowed, no fromSection): a task already in Active is a success with nothing written; Accepted offer and In contract proceed; a task Asana already shows as Active by status (but in a deal section) is refused "changed"',
      [await (async () => { const x = stageAsana({ status: '🟢 Active', section: '🟢 Active' }); const r2 = await AW.writeStage('t9', 'P1', { section: 'active' }, { call: x.call, sections: new Map(), allowed: s => MOVES.allowedFrom('deal-fell-through', s) }); return [x.calls.length, r2.wrote]; })(),
        await (async () => { const x = stageAsana(DEAL); await AW.writeStage('t9', 'P1', { section: 'active' }, { call: x.call, sections: new Map(), allowed: s => MOVES.allowedFrom('deal-fell-through', s) }); return writes(x); })(),
        await (async () => { const x = stageAsana({ status: 'Accepted Offer', section: '📝 In Contract' }); await AW.writeStage('t9', 'P1', { section: 'active' }, { call: x.call, sections: new Map(), allowed: s => MOVES.allowedFrom('deal-fell-through', s) }); return writes(x); })(),
        await refuses({ status: '🟢 Active', section: '🤝 Accepted Offer/Attorney Review' }, { section: 'active' }, { allowed: s => MOVES.allowedFrom('deal-fell-through', s) })],
      [[1, { section: false }], ['POST /sections/s-act/addTask'], ['POST /sections/s-act/addTask'], ['Asana already shows a different status', []]]);

    // the queue, with the second word
    a = stageAsana(Object.assign({}, GRAVE)); r = await run(a, [stageRow('back-active')], ON);
    check('a bring-back with the switch at "on" (no back word): the row is failed "switched off", never left waiting; not one call to Asana, and nothing stored', [r.res, r.row.status, r.row.error, a.calls, r.d.propLog], [FAILED, 'failed', SAY.dark, [], []]);
    a = stageAsana(Object.assign({}, GRAVE)); r = await run(a, [stageRow('back-prep')], '{"on":true,"back":"true"}');
    check('a bring-back with back as a string is the same: failed "switched off", no call', [r.row.status, r.row.error, a.calls], ['failed', SAY.dark, []]);
    /* a listing moved forward, with its date (0075) */
    { const D = MOVES.MOVE_DATES, DAY = '2026-12-17', AT = { 'go-active': ['Prep', '🛠️ In Prep to List', 's-act'], 'offer-in': ['Live', '🟢 Active', 's-ao'], signed: ['Accepted offer', '🤝 Accepted Offer/Attorney Review', 's-ic'], 'closed-open': ['In contract', '📝 In Contract', 's-post'], 'closed-done': ['In contract', '📝 In Contract', 's-done'], finished: ['Sold', '💰 Post-Closing', 's-done'] };
      const go = async (move, o, row, json, extra) => { const F = MOVES.dateField(move), x = stageAsana(Object.assign({ status: null, section: AT[move][1], dates: F ? { [F]: null } : {} }, o || {})), h = home(json || BACK), logged = [], back = [], d = fakeDb([stageRow(move, Object.assign(F ? { stage_on: DAY, stage_from: null } : {}, row || {}))], [{ ...PROP, stage: AT[move][0], asana: { ...PROP.asana } }]);
        if (extra && extra.count !== undefined) fs.writeFileSync(path.join(h, 'fix-write-count.json'), extra.count);
        await AW.writeWaiting({ db: d, cfg: NYCFG, fetch: x.fetch, home: h, now: NOW, sections: new Map(), stageState: { at: 0 }, sleep: () => Promise.resolve(), log: m => logged.push(m), onSent: q => back.push(q.field) });
        return { back, is: [d.rows[0].status, d.rows[0].error || null, writes(x), x.st.section], seen: d.rows[0].seen, date: F && x.bodies.length && x.bodies[0].data.custom_fields, props: d.propLog, calls: x.calls, h }; };
      for (const [m, status] of [['go-active', '🟢 Active'], ['offer-in', '📝 In Contract'], ['signed', '🟢 Active'], ['closed-done', 'Accepted Offer'], ['finished', '📝 In Contract']])
        check('forward ' + m + ': section and status disagree in Asana (' + status + '): nothing is sent, not the date either', (await go(m, { status })).is, ['failed', SAY.split, [], AT[m][1]]);
      check('forward: a status that says the same, or one nobody here knows, stops nothing', [(await go('signed', { status: 'Accepted Offer' })).is[0], (await go('go-active', { status: '🛠️ nothing' })).is[0]], ['done', 'done']);
      const PUT = 'PUT /tasks/t9', to = m => 'POST /sections/' + AT[m][2] + '/addTask', name = m => SECS.find(s => s[0] === AT[m][2])[1];
      for (const m of Object.keys(AT)) { const g = await go(m), F = MOVES.dateField(m);
        check('forward ' + m + ': its date first, then the one move; nothing else is written or stored', [g.is, g.date || null, g.props], [['done', null, F ? [PUT, to(m)] : [to(m)], name(m)], F ? { ['d-' + F]: { date: DAY } } : null, []]);
        check('forward ' + m + ': "on" alone, and "forward": false, are both switched off with no call', [(await go(m, null, null, ON)).is.slice(0, 3), (await go(m, null, null, '{"on":true,"back":true,"forward":false}')).is.slice(0, 3)], Array(2).fill(['failed', SAY.dark, []]));
        check('forward ' + m + ': a task marked complete, or one a teammate moved elsewhere, is left alone', [(await go(m, { completed: true })).is.slice(0, 3), (await go(m, { section: '🪦 Graveyard' })).is.slice(0, 3)], [['failed', SAY.complete, []], ['failed', SAY.moved, []]]); }
      // in the second before its date is sent: the third look at the task is the one right before that write
      for (const [what, ch, why] of [['marked [Duplicate]', x => { x.name = '1 Test St - 1A [Duplicate]'; }, SAY.duplicate], ['moved to the Graveyard', x => { x.memberships.forEach(m => { m.section = { gid: 's-grave', name: '🪦 Graveyard' }; }); }, SAY.moved], ['finished', x => { x.completed = true; }, SAY.complete]]) {
        const x = stageAsana({ status: null, section: AT.signed[1], dates: { [D.contractOn]: null } }); let gets = 0;
        const f = async (url, init) => { const r = await x.fetch(url, init); if (init.method !== 'GET' || !/\/tasks\/t9\?/.test(url) || /followers/.test(url) || ++gets < 2) return r; const j = await r.json(); ch(j.data); return { ok: true, status: 200, json: async () => j }; };
        const d = fakeDb([stageRow('signed', { stage_on: DAY, stage_from: null })], [{ ...PROP, stage: AT.signed[0], asana: { ...PROP.asana } }]);
        await AW.writeWaiting({ db: d, cfg: NYCFG, fetch: f, home: home(BACK), now: NOW, sections: new Map(), stageState: { at: 0 }, sleep: () => Promise.resolve(), log: () => {} });
        check('forward: ' + what + ' in the second before its date is sent: no date, no move', [d.rows[0].status, d.rows[0].error, writes(x)], ['failed', why, []]); }
      check('forward: the reads: the task, the sections, the date, the task again, the move', (await go('signed')).calls, ['GET /tasks/t9', 'GET /projects/P1/sections', 'GET /tasks/t9', PUT, 'GET /tasks/t9', to('signed')]);
      const CS = D.contractOn, dates = v => ({ dates: { [CS]: v } });
      check('forward: Asana has the date already: only the move', (await go('signed', dates(DAY))).is, ['done', null, [to('signed')], name('signed')]);
      check('forward: the date the person saw is replaced; any other date stops it, and Asana\'s is kept for the page', [(await go('signed', dates('2026-12-01'), { stage_from: '2026-12-01' })).is[0], (await go('signed', dates('2026-12-05'), { stage_from: '2026-12-01' })).is, (await go('signed', dates('2026-12-05'))).seen], ['done', ['failed', SAY.dateNewer, [], AT.signed[1]], { contractOn: '2026-12-05' }]);
      check('forward: there already without its date: the date is still written; with it, nothing is', [(await go('signed', { section: name('signed') })).is, (await go('signed', Object.assign({ section: name('signed') }, dates(DAY)))).is], [['done', null, [PUT], name('signed')], ['done', null, [], name('signed')]]);
      check('forward: no such date on the task, or not a date: refused before anything is written', [(await go('signed', { dates: {} })).is, (await go('signed', { asText: true })).is].map(x => x.slice(0, 3)), Array(2).fill(['failed', SAY.dateNoField, []]));
      check('forward: a market with no AO Date: the row has no day, and only the move is made', (await go('offer-in', { dates: {} }, { stage_on: null })).is, ['done', null, [to('offer-in')], name('offer-in')]);
      check('forward: a day to come, or not a day, is never sent', [(await go('signed', null, { stage_on: '2026-12-19' })).is, (await go('signed', null, { stage_on: '2026-02-31' })).is].map(x => x.slice(0, 3)), Array(2).fill(['failed', SAY.wrong, []]));
      check('forward: the date refused, not saved, or unanswered: the task is not moved', [(await go('signed', { failPut: 400 })).is, (await go('signed', { dropPut: true })).is, (await go('signed', { lostPut: true, dropPut: true })).is].map(x => [x[0], x[1], x[2].includes(to('signed'))]), [['failed', SAY.no, false], ['failed', SAY.no, false], ['failed', SAY.dateMaybe, false]]);
      check('forward: the date\'s answer lost but the date there: the move goes on', (await go('signed', { lostPut: true })).is[0], 'done');
      check('forward: the date saved and the move refused is said as that; a move with no answer says check Asana', [(await go('signed', { failAdd: 400 })).is.slice(0, 2), (await go('signed', { failAdd: 500 })).is.slice(0, 2)], [['failed', SAY.dateOnly], ['failed', SAY.dateAway]]);
      check('forward: with no date to save, a move with no answer says check Asana alone', (await go('signed', Object.assign({ failAdd: 500 }, dates(DAY)))).is.slice(0, 2), ['failed', SAY.awayMaybe]);
      check('forward: Asana busy as the date is sent: looked at again first; a teammate\'s date in that wait stops it, the same date is left alone', [(await go('signed', { busyPut: () => {} })).is, (await go('signed', { busyPut: o => { o.dates[CS] = '2026-12-05'; } })), (await go('signed', { busyPut: o => { o.dates[CS] = DAY; } })).is].map(r => r.is ? [r.is, r.seen] : r),
        [['done', null, [PUT, PUT, to('signed')], name('signed')], [['failed', SAY.dateNewer, [PUT], AT.signed[1]], { contractOn: '2026-12-05' }], ['done', null, [PUT, to('signed')], name('signed')]]);
      { const page = fs.readFileSync(path.join(__dirname, '..', 'assets', 'js', 'job-page', 'stage-ask.js'), 'utf8'); check('forward: the page knows the desktop app\'s words for a saved date', [SAY.dateOnly, SAY.dateAway, SAY.dateNewer, SAY.dateMaybe].filter(s => !page.includes('\'' + s + '\'')), []); }
      check('forward: a teammate moves the task while the date is being saved: their move stands', (await go('signed', { onPut: st => { st.section = '🪦 Graveyard'; } })).is, ['failed', SAY.dateOnly, [PUT], '🪦 Graveyard']);
      check('forward: the task is read again after the move, and after any stop that may have left Asana different from our page', await Promise.all([['signed'], ['signed', { failAdd: 400 }], ['signed', { failAdd: 500 }], ['signed', dates('2026-12-05')], ['signed', { section: '🪦 Graveyard' }]].map(async a => (await go(a[0], a[1])).back.length)), [1, 1, 1, 1, 1]);
      check('forward: and not when nothing was sent and nothing had moved', [(await go('signed', null, null, ON)).back, (await go('signed', { completed: true })).back], [[], []]);
      check('forward: a second try finds the date there and writes only the move', (await go('signed', dates(DAY), { stage_from: null })).is[2], [to('signed')]);
      const today = JSON.stringify({ day: '2026-12-18', n: 60 }), used = await go('signed', null, null, null, { count: today }), one = await go('signed', null, null, null, { count: JSON.stringify({ day: '2026-12-18', n: 7 }) });
      check('forward: it counts in the day\'s 60 with the other dates; used up or unreadable, nothing is sent', [used.is.slice(0, 3), (await go('signed', null, null, null, { count: '{oops' })).is.slice(0, 3), JSON.parse(fs.readFileSync(path.join(one.h, 'fix-write-count.json'), 'utf8')).n], [['failed', SAY.dateCap, []], ['failed', SAY.dateCount, []], 8]);
      check('forward: a buyer\'s deal and an old row, with no call', [await (async () => { const x = stageAsana({}), d = fakeDb([stageRow('offer-in', { stage_on: DAY })], [{ ...PROP, side: 'buy' }]); await AW.writeWaiting({ db: d, cfg: NYCFG, fetch: x.fetch, home: home(BACK), now: NOW, stageState: { at: 0 }, log: () => {} }); return [d.rows[0].error, x.calls]; })(), (await go('offer-in', null, { asked_at: OLD })).is.slice(1, 3)], [[SAY.buy, []], [SAY.old, []]]);
      check('forward: its word: the markets on with their second word; off when the file says so', ['{"on":true,"back":true}', ON, '{"on":true,"back":true,"markets":{"NJ":{"on":true,"back":true},"FL":{"on":true}}}', '{"on":true,"back":true,"forward":false}', '{"on":true,"back":true,"forward":"no"}', undefined].map(j => AW.forwardWord(AW.readStageSwitch(AW.stageSwitchFile(home(j))))), ['on:NYC', 'off', 'on:NYC,NJ', 'off', 'off', 'off']);
      { const d = fakeDb([], []), s = { at: 0 }, at = m => new Date(Date.parse(NOW) + m * 1000); const sw = { on: true, back: true };
        await AW.sayForwardSwitch(d, sw, at(0), s); await AW.sayForwardSwitch(d, sw, at(20), s); await AW.sayForwardSwitch(d, { on: false }, at(70), s);
        check('forward: its row, said once a minute', d.forwardSaid.map(x => [x[1][0].kind, x[1][0].detail]), [['stage-forward', 'on:NYC'], ['stage-forward', 'off']]); }
    }
    /* moved by a teammate between the read and the move, or while Asana was busy; and a status left behind in another section */
    { const GR = '🪦 Graveyard', AC = '🟢 Active', IC = '🔵 In Contract';
      const mid = async (move, st, at, to, busy) => { const x = stageAsana(st); let gets = 0, left = busy || 0; const posts = [], f = async (url, init) => {
          if (/opt_fields=followers/.test(url)) return { ok: true, status: 200, json: async () => ({ data: { followers: [] } }) };
          if (init.method === 'GET' && /\/tasks\/t9\?/.test(url) && ++gets === at) x.st.section = to;
          if (init.method === 'POST') { posts.push(1); if (left-- > 0) return { ok: false, status: 429, headers: { get: () => null } }; }
          return x.fetch(url, init); }, q = await run({ fetch: f, calls: x.calls }, [stageRow(move)], BACK);
        return [q.row.status, q.row.error || null, posts.length, x.st.section]; };
      for (const [move, st, to, why] of [['lost', { status: 'Active', section: AC }, IC, SAY.changed], ['back-active', { status: 'Graveyard', section: GR }, '🟡  In Prep to List', SAY.notGrave], ['deal-fell-through', DEAL, IC.replace('In Contract', 'Complete'), SAY.moved]]) {
        check('stage ' + move + ': moved just before: left where the teammate put it', await mid(move, st, 2, to), ['failed', why, 0, to]);
        check('stage ' + move + ': moved while Asana was busy: not sent again', await mid(move, st, 3, to, 1), ['failed', why, 1, to]); }
      check('stage lost: in the Graveyard already by then: done, nothing sent', await mid('lost', { status: 'Active', section: AC }, 2, GR), ['done', null, 0, GR]);
      const stale = async (move, st) => { const x = stageAsana(st), q = await run(x, [stageRow(move)], BACK); return [q.row.status, q.row.error || null, writes(x)]; };
      check('stage: a status left at Active in Complete, Post-Closing or a section nobody knows is no live listing', [await stale('lost', { status: 'Active', section: '🟢 Complete' }), await stale('paused', { status: 'Active', section: '🟣 Post-Closing' }), await stale('withdrawn', { status: 'Active', section: 'Old ones' })], Array(3).fill(['failed', SAY.changed, []]));
      check('stage: a deal in Active whose status still says In Contract is not said to be done', await stale('deal-fell-through', { status: 'In Contract', section: AC }), ['failed', SAY.split, []]);
      check('stage: nor is a deal whose task is in the Graveyard', await stale('deal-fell-through', { status: 'In Contract', section: GR }), ['failed', SAY.moved, []]); }
    /* how a pitch went (0072) */
    { const LEAD = { status: 'Lead', section: '👋 Leads' }, pit = () => [{ ...PROP, stage: 'Pitch', asana: { ...PROP.asana, status: 'Lead' } }], end = async (move, st, json) => { const x = stageAsana(Object.assign({}, st)), q = await runP(x, [stageRow(move)], json || BACK, pit()); return [q.row.status, q.row.error || null, writes(x), q.d.propLog]; };
      check('pitch: won goes from Leads to In Prep to List and lost to the Graveyard: one move each, and nothing stored', [await end('won', LEAD), await end('pitch-lost', LEAD), await end('pitch-lost', LEAD, ON)],
        [['done', null, ['POST /sections/s-prep/addTask'], []], ['done', null, ['POST /sections/s-grave/addTask'], []], ['done', null, ['POST /sections/s-grave/addTask'], []]]);
      check('pitch: won needs the second word', await end('won', LEAD, ON), ['failed', SAY.dark, [], []]);
      const gone = [await end('won', { section: '🟢 Active' }), await end('pitch-lost', { section: '🛠️ In Prep to List' })];
      check('pitch: moved in Asana meanwhile: said so, and nothing is sent', gone, Array(2).fill(['failed', SAY.moved, [], []]));
      check('pitch: already where it was going: done, nothing sent', [await end('won', { section: '🛠️ In Prep to List' }), await end('pitch-lost', GRAVE)], Array(2).fill(['done', null, [], []]));
      check('pitch: a task marked complete is refused', (await end('won', Object.assign({ completed: true }, LEAD)))[2], []);
      /* added by mistake, and the way back from either (0074) */
      const full = async (move, st, json, props) => { const x = stageAsana(Object.assign(move === 'pitch-back' ? { open: [] } : {}, st)), q = await runP(x, [stageRow(move)], json || BACK, props); return [q.row.status, q.row.error || null, writes(x), ((props[0].asana || {}).offWhy) || null]; };
      const mist = (o, a) => [{ ...PROP, stage: 'Pitch', core: { address: '1 Test St', unit: '4A' }, ...(o || {}), asana: { ...PROP.asana, status: 'Lead', ...(a || {}) } }], W = { offWhy: 'mistake', offWhyAt: '2026-12-31T00:00:00.000Z' };
      check('pitch by mistake: to the Graveyard with the first word alone, and the word is kept', await full('pitch-mistake', LEAD, ON, mist()), ['done', null, ['POST /sections/s-grave/addTask'], 'mistake']);
      check('pitch by mistake: moved in Asana meanwhile: refused, nothing sent, and the word is taken off again', await full('pitch-mistake', { section: '🟢 Active' }, BACK, mist()), ['failed', SAY.moved, [], null]);
      check('pitch lost: a word left from before goes first, so it never reads as a mistake', await full('pitch-lost', LEAD, BACK, mist({}, W)), ['done', null, ['POST /sections/s-grave/addTask'], null]);
      check('pitch back: from the Graveyard to Leads, and the word goes', await full('pitch-back', GRAVE, BACK, mist({ stage: 'Archived' }, W)), ['done', null, ['POST /sections/s-leads/addTask'], null]);
      check('pitch back: needs the second word, and a task still in the Graveyard', [await full('pitch-back', GRAVE, ON, mist({ stage: 'Archived' }, W)), await full('pitch-back', { section: '🟢 Active' }, BACK, mist({ stage: 'Archived' }, W))], [['failed', SAY.dark, [], 'mistake'], ['failed', SAY.notGrave, [], 'mistake']]);
      const task = (gid, name) => ({ gid, name, completed: false, custom_fields: [{ name: 'Deal Side', display_value: 'List Side' }, { name: 'Sale/Rent', display_value: 'For Sale' }] }), again = open => full('pitch-back', Object.assign({ open }, GRAVE), BACK, mist({ stage: 'Archived' }, W));
      check('pitch back: the same home added again a moment ago has a task in Leads and no page yet: refused; another home there is no matter; and when Asana can\'t say, nothing is sent', [await again([task('t10', '1 Test St - 4A')]), (await again([task('t11', '1 Test St - 5B')]))[0], await again(null)], [['failed', SAY.again, [], 'mistake'], 'done', ['failed', SAY.unsure, [], 'mistake']]);
      { const prior = (value, minutes) => stageRow(value, { id: 'sr0', status: 'done', done_at: new Date(Date.parse(FRESH) - minutes * 60000).toISOString() });
        const after = async (move, st, was) => { const x = stageAsana(Object.assign({}, st)), q = await runP(x, [stageRow(move), prior(was, 12)], BACK, mist()); return [q.row.status, q.row.error || null, writes(x)]; };
        check('pitch: another answer was done and not read back: a second one is not called done because the task is already gone; back in Leads, it goes', [await after('pitch-mistake', GRAVE, 'pitch-lost'), await after('won', { section: '🛠️ In Prep to List' }, 'pitch-lost'), await after('pitch-mistake', LEAD, 'pitch-lost')],
          [['failed', SAY.moved, []], ['failed', SAY.moved, []], ['done', null, ['POST /sections/s-grave/addTask']]]); }
      const two = (kind, stage) => mist({ stage: 'Archived', place_id: 'pl1' }, W).concat([{ id: 'other', place_id: 'pl1', side: 'list', kind, stage }]);
      check('pitch back: refused while its home is live again; a rental there, or one that ended, is no matter', [await full('pitch-back', GRAVE, BACK, two('sale', 'Pitch')), (await full('pitch-back', GRAVE, BACK, two('rental', 'Live')))[0], (await full('pitch-back', GRAVE, BACK, two('sale', 'Sold')))[0]], [['failed', SAY.again, [], 'mistake'], 'done', 'done']); }
    a = stageAsana(DEAL); r = await run(a, [stageRow('deal-fell-through')], ON);
    check('the deal move with the switch at "on": failed "switched off", no call', [r.row.status, r.row.error, a.calls], ['failed', SAY.dark, []]);
    { const order = [], x = stageAsana(Object.assign({}, GRAVE)), d = fakeDb([stageRow('back-active')], WHYPROP()), upd = d.update;
      d.update = async (tb, m, patch, o) => { const out = await upd(tb, m, patch, o); order.push(tb === 'properties' ? 'clear' : tb + ':' + patch.status); return out; };
      const f = async (url, init) => { order.push(init.method); return x.fetch(url, init); };
      const res = await AW.writeWaiting({ db: d, cfg: NYCFG, fetch: f, home: home(BACK), now: NOW, sections: new Map(), stageState: { at: 0 }, log: () => {} });
      check('a bring-back with the second word: the move first, then the reason words are cleared, then the row is done: four calls, no status written, no sync asked for',
        [res, order, x.calls, x.st, d.props[0].asana, d.rows[0].status, d.rows[0].error], [{ done: 1, failed: 0 }, ['asana_writes:working', 'GET', 'GET', 'GET', 'POST', 'clear', 'asana_writes:done'], ['GET /tasks/t9', 'GET /projects/P1/sections', 'GET /tasks/t9', 'POST /sections/s-act/addTask'],
          { status: '🪦 Graveyard', section: '🟢 Active' }, { projectGid: 'P1', status: 'Active', permalink: 'https://app.asana.com/0/1/2', other: 'kept' }, 'done', null]); }
    a = stageAsana(Object.assign({}, GRAVE)); r = await runP(a, [stageRow('back-prep')], BACK, props());
    check('a bring-back with no offWhy, offWhyAt or offFrom stored: the properties are read once (the row\'s own read) and never updated', [r.row.status, a.calls.slice(-1), propReads(r.d), r.d.propLog], ['done', ['POST /sections/s-prep/addTask'], 1, []]);
    a = stageAsana(Object.assign({}, GRAVE)); r = await runP(a, [stageRow('back-prep')], BACK, WHYPROP());
    check('a bring-back with a reason stored: one read for the row and one to clear, one update', [propReads(r.d), r.d.propLog, 'offWhy' in r.d.props[0].asana, 'offFrom' in r.d.props[0].asana], [2, [['p9', ['asana']]], false, false]);
    a = stageAsana(DEAL); r = await runP(a, [stageRow('deal-fell-through')], BACK, WHYPROP());
    check('the deal move: one section move, exactly one read of properties (the row\'s own) and no update at all; the stored words are left', [r.row.status, a.calls, propReads(r.d), r.d.propLog, r.d.props[0].asana.offWhy], ['done', ['GET /tasks/t9', 'GET /projects/P1/sections', 'GET /tasks/t9', 'POST /sections/s-act/addTask'], 1, [], 'lost']);
    a = stageAsana(Object.assign({}, GRAVE)); { const d = fakeDb([stageRow('back-active')], WHYPROP()); d.failProps = true; const logged = [];
      const res = await AW.writeWaiting({ db: d, cfg: NYCFG, fetch: a.fetch, home: home(BACK), now: NOW, sections: new Map(), stageState: { at: 0 }, log: m => logged.push(m) });
      check('a failed clear after the move: the row is still done (the move landed), the failure is logged once, nothing is retried', [res, d.rows[0].status, logged.length, writes(a)], [{ done: 1, failed: 0 }, 'done', 1, ['POST /sections/s-act/addTask']]); }
    a = stageAsana({ failAdd: 500, status: '🪦 Graveyard', section: '🪦 Graveyard' }); r = await runP(a, [stageRow('back-active')], BACK, WHYPROP());
    check('a failed move leaves the stored reason exactly as it was, and the row says to check Asana', [r.row.status, r.row.error, r.d.props[0].asana.offWhy, r.d.props[0].asana.offFrom, r.d.propLog], ['failed', SAY.awayMaybe, 'lost', 'Live', []]);
    a = stageAsana({ section: '🟢 Active' }); r = await runP(a, [stageRow('back-prep')], BACK, WHYPROP());
    check('a bring-back for a task no longer in the Graveyard: failed "not in the Graveyard any more", nothing written, the stored words kept', [r.row.status, r.row.error, writes(a), r.d.props[0].asana.offWhy], ['failed', SAY.notGrave, [], 'lost']);
    a = stageAsana({ status: '🛠️ nothing', section: '🛠️ In Prep to List' }); r = await runP(a, [stageRow('back-prep')], BACK, WHYPROP());
    check('a bring-back for a task already in the target section: nothing written, the row done, and the old words are cleared', [r.row.status, a.calls, 'offWhy' in r.d.props[0].asana], ['done', ['GET /tasks/t9'], false]);
    a = stageAsana({ status: '🟢 Active', section: '🤝 Accepted Offer/Attorney Review' }); r = await runP(a, [stageRow('deal-fell-through')], BACK);
    check('the deal move when Asana\'s stage has already changed: failed "it has already been moved in Asana", nothing written; a take-off in the same case keeps "changed"', [r.row.status, r.row.error, writes(a), (await fails({ status: 'Accepted Offer', section: '🤝 Accepted Offer/Attorney Review' }))[2]],
      ['failed', SAY.moved, [], SAY.changed]);
    a = stageAsana({ status: '🟢 Active', section: '🟢 Active' }); r = await runP(a, [stageRow('deal-fell-through')], BACK);
    check('the deal move for a task already in Active: done with nothing written', [r.row.status, a.calls], ['done', ['GET /tasks/t9']]);
    check('moved belongs to the deal move and notGrave to the bring-backs: a bring-back never stores moved or changed, a take-off never stores notGrave',
      [(await runP(stageAsana({ status: 'Accepted Offer', section: '🤝 Accepted Offer/Attorney Review' }), [stageRow('back-active')], BACK)).row.error, (await runP(stageAsana({ section: '🟢 Active' }), [stageRow('back-prep')], BACK)).row.error, (await runP(stageAsana({ status: 'Accepted Offer', section: '🤝 Accepted Offer/Attorney Review' }), [stageRow('lost')], BACK)).row.error],
      [SAY.notGrave, SAY.notGrave, SAY.changed]);

    // a write that may have landed: no answer, a server error, a body that will not parse (any move); a 4xx keeps its own words; a read before the write keeps its own
    const netFail = (o, bad) => { const x = stageAsana(o), inner = x.fetch; x.posts = 0; x.fetch = async (url, init) => (init.method === 'POST' ? (x.posts++, bad(url, init)) : inner(url, init)); x.call = AW.asanaCall({ token: 'tok', fetch: x.fetch, sleep: () => Promise.resolve() }); return x; };
    for (const [move, o] of [['lost', {}], ['back-active', GRAVE], ['back-prep', GRAVE], ['deal-fell-through', DEAL]]) {
      const got = [];
      for (const bad of [() => { throw new Error('socket'); }, () => ({ ok: false, status: 503 }), () => ({ ok: true, status: 200, json: async () => { throw new SyntaxError('bad json'); } })]) {
        const x = netFail(o, bad), y = await runP(x, [stageRow(move)], BACK); got.push([y.row.status, y.row.error, x.posts]);
      }
      check('a POST that may have landed (no answer, 503, a body that will not parse) is stored "Check Asana" for ' + move, got, Array(3).fill(['failed', SAY.awayMaybe, 1]));
      const f403 = netFail(o, () => ({ ok: false, status: 403 })), f404 = netFail(o, () => ({ ok: false, status: 404 })), f400 = netFail(o, () => ({ ok: false, status: 400 }));
      check('a 4xx answer to the POST keeps its own words for ' + move + ' (refused, gone, did not accept)', [(await runP(f403, [stageRow(move)], BACK)).row.error, (await runP(f404, [stageRow(move)], BACK)).row.error, (await runP(f400, [stageRow(move)], BACK)).row.error], [SAY.refused, SAY.gone, SAY.no]);
    }
    { const x = stageAsana({}), inner = x.fetch; x.fetch = async (url, init) => { if (init.method === 'GET') throw new Error('socket'); return inner(url, init); }; x.call = AW.asanaCall({ token: 'tok', fetch: x.fetch, sleep: () => Promise.resolve() });
      const y = await runP(x, [stageRow('lost')], BACK);
      check('a read before the write that cannot reach Asana keeps "couldn\'t be reached" (nothing was written)', [y.row.error, x.calls.filter(c => /^POST/.test(c)).length], [SAY.away, 0]); }

    // the move landed and then the row's own done update failed: "Check Asana", never a plain failure
    { const x = stageAsana(Object.assign({}, GRAVE)), d = fakeDb([stageRow('back-active')], WHYPROP()), upd = d.update;
      d.update = async (tb, m, patch, o) => { if (tb === 'asana_writes' && patch.status === 'done') throw new Error('database away'); return upd(tb, m, patch, o); };
      const res = await AW.writeWaiting({ db: d, cfg: NYCFG, fetch: x.fetch, home: home(BACK), now: NOW, sections: new Map(), stageState: { at: 0 }, log: () => {} });
      check('a bring-back whose done update then fails: the row is failed "Check Asana" (not "something went wrong"), with exactly one POST', [res, d.rows[0].status, d.rows[0].error, writes(x).length], [FAILED, 'failed', SAY.awayMaybe, 1]);
      const x2 = stageAsana({ section: '🟢 Active' }), d2 = fakeDb([stageRow('back-active', { id: 'sr2' })], WHYPROP());
      const res2 = await AW.writeWaiting({ db: d2, cfg: NYCFG, fetch: x2.fetch, home: home(BACK), now: NOW, sections: new Map(), stageState: { at: 0 }, log: () => {} });
      check('a Try again after that (a new row; the task is now in the target section) is a quiet success: nothing sent', [res2, d2.rows[0].status, writes(x2)], [{ done: 1, failed: 0 }, 'done', []]);
      const x3 = stageAsana({ status: '🛠️ nothing', section: '🛠️ In Prep to List' }), d3 = fakeDb([stageRow('back-prep')], props()), upd3 = d3.update;
      d3.update = async (tb, m, patch, o) => { if (tb === 'asana_writes' && patch.status === 'done') throw new Error('database away'); return upd3(tb, m, patch, o); };
      await AW.writeWaiting({ db: d3, cfg: NYCFG, fetch: x3.fetch, home: home(BACK), now: NOW, sections: new Map(), stageState: { at: 0 }, log: () => {} });
      check('the same throw for a task already in the target section (nothing written by us) stays "something went wrong"', [d3.rows[0].status, d3.rows[0].error, writes(x3)], ['failed', SAY.wrong, []]);
      const x4 = stageAsana({}), d4 = fakeDb([stageRow('lost')], props()), upd4 = d4.update;
      d4.update = async (tb, m, patch, o) => { if (tb === 'asana_writes' && patch.status === 'done') throw new Error('database away'); return upd4(tb, m, patch, o); };
      await AW.writeWaiting({ db: d4, cfg: NYCFG, fetch: x4.fetch, home: home(ON), now: NOW, sections: new Map(), stageState: { at: 0 }, log: () => {} });
      check('a take-off whose done update fails after the POST is "Check Asana" too (an R3b behaviour changed on purpose)', [d4.rows[0].error, writes(x4).length], [SAY.awayMaybe, 1]); }

    // the take-off now also keeps the stage it left
    a = stageAsana({}); r = await run(a, [stageRow('lost')], ON);
    check('queue: a take-off stores offFrom beside the reason, in the same one write', [r.d.props[0].asana.offFrom, r.d.propLog], ['Live', [['p9', ['asana']]]]);
    a = stageAsana({}); r = await runP(a, [stageRow('lost')], ON, [{ ...PROP, stage: 'Off market', asana: { ...PROP.asana, offFrom: 'Prep' } }]);
    check('queue: a take-off through the retry door (stored stage already Off market) leaves offFrom as it was', r.d.props[0].asana.offFrom, 'Prep');
    // keepWhy is called with the stage as its sixth argument
    { const seen = []; a = stageAsana({}); await run(a, [stageRow('paused')], ON, { keepWhy: async (db, p, word, at, log, stage) => { seen.push([word, stage]); return true; } });
      check('queue: the keepWhy the writer calls takes the stored stage as its sixth argument', seen, [['paused', 'Live']]); }
    // clearWhy
    { let d = fakeDb([], WHYPROP());
      check('clearWhy: removes offWhy, offWhyAt and offFrom, keeps a field another writer added, and reports true', [await AW.clearWhy(d, d.props[0], () => {}), d.props[0].asana], [true, { projectGid: 'P1', status: 'Active', permalink: 'https://app.asana.com/0/1/2', other: 'kept' }]);
      d = fakeDb([], WHYPROP()); d.conflicts = 2;
      check('clearWhy: two conflicts then it stores (re-reads each time)', [await AW.clearWhy(d, d.props[0], () => {}), 'offWhy' in d.props[0].asana], [true, false]);
      d = fakeDb([], WHYPROP()); d.conflicts = 3; const logged = [];
      check('clearWhy: three conflicts: false, nothing cleared, one line in the log, nothing thrown', [await AW.clearWhy(d, d.props[0], m => logged.push(m)), d.props[0].asana.offWhy, logged.length], [false, 'lost', 1]);
      d = fakeDb([], WHYPROP()); d.select = async () => { throw new Error('away'); };
      check('clearWhy: a read that throws is false, never thrown', await AW.clearWhy(d, { id: 'p9' }, () => {}), false); }
    check('STAGE_SAY: the four new reasons are there, in the page\'s shape (lower case or "Asana", no full stop at the end, no code)', [SAY.awayMaybe, SAY.dark, SAY.moved, SAY.notGrave], ['Asana did not answer. Check Asana', 'that change is switched off right now. Change it in Asana', 'it has already been moved in Asana', 'it is not in Asana\'s Graveyard any more']);
    check('the one-writer pin still holds and no stage move makes a PUT or more than four calls', await (async () => { const out = []; for (const [m, o] of [['lost', {}], ['back-active', GRAVE], ['back-prep', GRAVE], ['deal-fell-through', DEAL]]) { const x = stageAsana(o); await run(x, [stageRow(m)], BACK); out.push([x.calls.length <= 4, x.calls.some(c => /^PUT /.test(c))]); } return out; })(), Array(4).fill([true, false]));

    /* ---------- R11: each market its own switch, and four refusals outside New York ---------- */
    {
      const F = (ny, nj, fl, more) => JSON.stringify(Object.assign({}, ny || {}, nj || fl ? { markets: Object.assign({}, nj ? { NJ: nj } : {}, fl ? { FL: fl } : {}) } : {}, more || {}));
      const T1 = { on: true }, T2 = { on: true, back: true };
      check('markets: a file with none gives New York\'s two words and nothing else', [sw('{"on":true,"back":true}'), sw('{"on":true,"markets":null}'), sw('{"on":true,"markets":["NJ"]}'), sw('{"on":true,"markets":{}}'), sw('{"on":true,"markets":{"CT":{"on":true},"NYC":{"on":true}}}')],
        [{ on: true, back: true }].concat(Array(4).fill({ on: true, back: false })));
      check('markets: each is read as strictly as New York: exactly true, and back only with on', [sw(F(null, { on: 'true' })), sw(F(null, { on: 1, back: true })), sw(F(null, { on: true, back: 'true' })), sw(F(null, { back: true })), sw(F(null, T2, T1))].map(x => x.markets),
        [{ NJ: { on: false, back: false } }, { NJ: { on: false, back: false } }, { NJ: { on: true, back: false } }, { NJ: { on: false, back: false } }, { NJ: { on: true, back: true }, FL: { on: true, back: false } }]);
      check('markets: New Jersey may be on while New York is off, and a value that is no object is off', [sw(F(null, T1)).on, AW.stageFor(sw(F(null, T1)), 'NJ'), AW.stageFor(sw(F(null, T1)), 'NYC'), AW.stageFor(sw(F(null, T1)), 'FL'), AW.stageFor(sw('{"markets":{"NJ":true}}'), 'NJ'), AW.stageFor(sw('{"markets":{"NJ":{"on":true}'), 'NJ'), AW.stageFor(null, 'NJ')],
        [false, { on: true, back: false }].concat(Array(5).fill({ on: false, back: false })));
      check('pipeline: released by exactly true, and by nothing else', [sw('{"pipeline":true}').pipeline, sw('{"pipeline":"true"}').pipeline, 'pipeline' in sw(ON), sw('{"pipeline":true}').on], [true, false, false, false]);
      check('queue: who has a task and a comment are each read only while their own switch is on', [[{ on: true }, null], [null, { on: true }], [null, null], [{ on: false }, { on: false }]].map(([a, c]) => { const q = AW.queueFilter(null, null, null, null, null, a, c); return [/assign/.test(q), /comment/.test(q)]; }), [[true, false], [false, true], [false, false], [false, false]]);
      check('queue: neither is a workspace key, so a restart never puts one back to waiting', AW.WORKSPACE_KEYS.filter(k => /assign|comment/.test(k)), []);
      check('queue: stage rows are read when any market is on', [ON, F(null, T1), F(null, null, T1), F(null, { on: false }), '{"pipeline":true}', undefined].map(j => /,stage\)$/.test(AW.queueFilter(sw(j)))), [true, true, true, false, false, false]);
      { // the 15-second look reads the same file: with New Jersey the only one on it finds a row
        const { asanaWritePoll } = require('../helper/runner.js');
        const look = async json => { let hit = null; await asanaWritePoll({ asanaToken: 'x', home: home(json) }, { select: async (t, m, c, o) => { hit = /,stage\)$/.test(o.where[0]); return []; } })(); return hit; };
        check('the 15-second look counts stage rows when any market is on: New York off and New Jersey on among them', [await look(ON), await look(F(null, T1)), await look(F(null, { on: false })), await look(undefined)], [true, true, false, false]);
      }

      /* the words for the pages */
      const words = async (files, state) => { const d = fakeDb([], props()); let i = 0; for (const f of files) await AW.writeWaiting({ db: d, cfg: NYCFG, fetch: stageAsana({}).fetch, home: home(f), now: new Date(Date.parse(NOW) + 61000 * i++).toISOString(), stageState: state || (state = { at: 0 }) }); return d.said.map(s => s[1].map(r => r.kind + ' ' + r.detail)); };
      check('said: today\'s file says today\'s one row', await words([ON, '{"on":true,"back":true}', undefined]), [['stage-write on'], ['stage-write on+back'], ['stage-write off']]);
      check('said: each market the file names in a row of its own, in one save; one taken out is said to be off, once', await words([F(T2, T1, { on: false }), F(T2), F(T2)]), [['stage-write on+back', 'stage-write-nj on', 'stage-write-fl off'], ['stage-write on+back', 'stage-write-nj off'], ['stage-write on+back']]);
      check('said: the pipeline\'s release, and its end', await words([F(ON && T1, T1, null, { pipeline: true }), F(T1, T1)]), [['stage-write on', 'stage-write-nj on', 'stage-write-pipeline on'], ['stage-write on', 'stage-write-nj on', 'stage-write-pipeline off']]);
      { const d = fakeDb([], props()), st = { at: 0 }, go = f => AW.writeWaiting({ db: d, cfg: NYCFG, fetch: stageAsana({}).fetch, home: home(f), now: NOW, stageState: st }); await go(F(T1, T1)); await go(F(T1, T1));
        check('said: at most once a minute, all of them together', d.said.length, 1); }

      /* rows of more than one market */
      const CFG = { asanaToken: 'tok', asana: { listings: { NYC: 'PNY', NJ: 'P1', FL: 'PFL' } } };
      const NJP = over => Object.assign({ ...PROP, market: 'NJ', dev_project_id: null, asana: { ...PROP.asana, section: '🟢 Active' } }, over || {});
      const go = async (a, rows, json, ps, extra) => { const d = Object.assign(fakeDb(rows, ps || [NJP()]), {}); const inner = d.select; const T = (extra && extra.tables) || {};
        d.select = async (t, m, c, o) => (t === 'dev_pipeline' || t === 'dev_projects' ? (T[t] || []).filter(r => Object.keys(m).every(k => r[k] === m[k])) : inner(t, m, c, o));
        const logged = []; const res = await AW.writeWaiting({ db: d, cfg: (extra && extra.cfg) || CFG, fetch: a.fetch, home: home(json), now: (extra && extra.now) || NOW, sections: new Map(), stageState: { at: 0 }, sleep: () => Promise.resolve(), log: m => logged.push(m) });
        return { res, d, rows: d.rows.map(r => [r.status, r.error || null]), calls: a.calls, posts: writes(a), why: d.props[0].asana.offWhy, logged }; };
      const NYP = { ...PROP, id: 'pny', market: 'NYC', asana_gid: 't7', asana: { projectGid: 'PNY' } }, nyRow = o => stageRow('lost', Object.assign({ id: 'ny', property_id: 'pny', task_gid: 't7' }, o));
      let x = await go(stageAsana({}), [nyRow(), stageRow('lost')], F(null, T1), [NJP(), NYP]);
      check('New York off, New Jersey on: New Jersey\'s row is moved, New York\'s is left waiting', [x.rows, x.posts, x.why], [[['waiting', null], ['done', null]], ['POST /sections/s-grave/addTask'], 'lost']);
      x = await go(stageAsana({}), [nyRow({ asked_at: OLD })], F(null, T1), [NJP(), NYP]);
      check('and New York\'s fails after ten minutes, as it does today', x.rows, [['failed', SAY.old]]);
      for (const [nm, json] of [['taken out of the file', undefined], ['set to off', F(null, { on: false })], ['off while New York is on', ON], ['off while Florida is on', F(null, null, T1)], ['a damaged file', '{oops']]) {
        x = await go(stageAsana({}), [stageRow('lost'), nyRow()], json, [NJP(), NYP].concat([]));
        check('New Jersey ' + nm + ': its waiting row fails on that run, with no call for it and no reason kept', [x.rows[0], x.calls.filter(c => /t9|P1/.test(c)), x.why], [['failed', SAY.dark], [], undefined]);
        if (json !== ON) check('   and New York\'s is not touched', x.rows[1], ['waiting', null]);
      }
      x = await go(stageAsana(GRAVE), [stageRow('back-active')], F(T2, T1), [NJP({ stage: 'Off market' })]);
      check('a loud move needs its own market\'s back: New York\'s does not lend it', [x.rows, x.posts], [[['failed', SAY.dark]], []]);
      x = await go(stageAsana(GRAVE), [stageRow('back-active')], F(null, T2), [NJP({ stage: 'Off market' })]);
      check('and with it, the move is made with New York off', [x.rows, x.posts], [[['done', null]], ['POST /sections/s-act/addTask']]);

      /* the refusals: nothing sent, nothing kept */
      const LIVE = F(T2, T2), none = r => [r.rows, r.calls, r.why];
      x = await go(stageAsana({}), [stageRow('lost')], LIVE, [NJP({ asana: { ...PROP.asana, projectGid: 'PNY' } })]);
      check('a listing in another project than its market\'s: refused in plain words, Asana never called', none(x), [[['failed', 'this listing is in a different Asana project from its market\'s. Tell Matt']], [], undefined]);
      for (const [m, p] of [['New Jersey', NJP({ side: 'buy' })], ['New York', { ...PROP, market: 'NYC', side: 'buy' }]]) for (const mv of ['lost', 'deal-fell-through']) {
        x = await go(stageAsana({}), [stageRow(mv)], LIVE, [Object.assign(p, mv === 'lost' ? {} : { stage: 'In contract' })]);
        check('a buyer\'s deal is never moved, whatever was asked: ' + m + ', ' + mv, none(x), [[['failed', 'this is a buyer\'s deal, so it can\'t be moved from here']], [], undefined]);
      }
      check('the listing\'s side is in the read', /'id,version,stage,side,/.test(fs.readFileSync(path.join(__dirname, '..', 'helper', 'asana-write.js'), 'utf8')), true);
      x = await go(stageAsana({}), [stageRow('lost')], LIVE, [NJP({ stage: 'Prep', asana: { ...PROP.asana, section: '🏗️TJ New Dev' } })]);
      check('a house still being built, by its stored section', none(x), [[['failed', 'this house is still being built, so it can\'t be moved that way yet']], [], undefined]);
      x = await go(stageAsana({}), [stageRow('lost')], LIVE, [NJP({ stage: 'Prep', dev_project_id: 'd1', asana: { ...PROP.asana, section: undefined } })]);
      check('and by its development, with no section stored', none(x), [[['failed', SAY.built]], [], undefined]);
      x = await go(stageAsana({}), [stageRow('lost')], LIVE, [NJP({ stage: 'Prep', asana: { ...PROP.asana, section: undefined } })], { tables: { dev_projects: [{ id: 'd1', house_listing_id: 'p9' }] } });
      check('and when only the development names the house', none(x), [[['failed', SAY.built]], [], undefined]);
      x = await go(stageAsana({ section: '🛠️ In Prep to List', status: 'In Prep to List' }), [stageRow('lost')], LIVE, [NJP({ stage: 'Prep', asana: { ...PROP.asana, section: undefined } })]);
      check('a listing at In Prep with no section and no development is moved', [x.rows, x.posts.length], [[['done', null]], 1]);
      x = await go(stageAsana({ section: '🏗️TJ New Dev', status: null }), [stageRow('lost')], LIVE);
      check('a task moved to TJ New Dev a minute ago is caught by its live section: one read and no move', [x.rows, x.calls], [[['failed', SAY.built]], ['GET /tasks/t9']]);
      /* a new house's own two moves (0079) */
      {
        const TJ = '🏗️TJ New Dev', IN = '🛠️ In Prep to List', S2 = SECS.concat([['s-tj', TJ]]), H = over => NJP(Object.assign({ stage: 'Prep', dev_project_id: 'd1', asana: { ...PROP.asana, section: TJ } }, over || {})), at = (section, o) => stageAsana(Object.assign({ section, status: null, sections: S2 }, o || {}));
        const PIPED = { tables: { dev_pipeline: [{ id: 1, asana_gid: 't9', gone_at: null }] } }, REL = F(T2, T2, null, { pipeline: true });
        x = await go(at(TJ), [stageRow('ready-to-list')], REL, [H()], PIPED);
        check('a new house goes to In Prep to List with one write, into the listings project\'s own section: nothing is sent about the pipeline, its name or a date', [x.rows, x.posts, x.why], [[['done', null]], ['POST /sections/s-prep/addTask'], undefined]);
        x = await go(at(IN), [stageRow('still-building')], REL, [H({ asana: { ...PROP.asana, section: IN } })], PIPED);
        check('and back to TJ New Dev the same way', [x.rows, x.posts], [[['done', null]], ['POST /sections/s-tj/addTask']]);
        x = await go(at(IN), [stageRow('ready-to-list')], LIVE, [H()]);
        check('asked again when Asana has it there already: done, nothing sent', [x.rows, x.posts], [[['done', null]], []]);
        /* the 50 stop counts what In Prep to List's checklist was seen to tell (38: notices.js) on top of the task's own followers */
        const most = async (n, mv, sec, p) => { FOLLOW = n; try { const r = await go(at(sec), [stageRow(mv)], LIVE, [p]); return [r.rows[0][0], r.posts.length, /limit is 50/.test(r.rows[0][1] || '')]; } finally { FOLLOW = 0; } };
        check('a house followed by 12 may go to In Prep to List, by 13 is refused with nothing sent', [await most(12, 'ready-to-list', TJ, H()), await most(13, 'ready-to-list', TJ, H())], [['done', 1, false], ['failed', 0, true]]);
        check('the same for a listing back from the Graveyard; into the Graveyard no checklist is counted', [await most(13, 'back-prep', '🪦 Graveyard', NJP({ stage: 'Off market' })), await most(50, 'lost', '🟢 Active', NJP())], [['failed', 0, true], ['done', 1, false]]);
        check('a move with a shorter checklist still counts 20', [await most(30, 'still-building', IN, H({ asana: { ...PROP.asana, section: IN } })), await most(31, 'still-building', IN, H({ asana: { ...PROP.asana, section: IN } }))], [['done', 1, false], ['failed', 0, true]]);
        x = await go(at('🟢 Active'), [stageRow('ready-to-list')], LIVE, [H()]);
        check('a task somebody has moved on is never pulled back', [x.rows, x.posts], [[['failed', SAY.moved]], []]);
        x = await go(at(TJ), [stageRow('ready-to-list')], LIVE, [H({ dev_project_id: null })], { tables: { dev_projects: [{ id: 'd1', house_listing_id: 'p9' }] } });
        check('a house only its development names is moved too', x.posts, ['POST /sections/s-prep/addTask']);
        for (const [nm, p, j] of [['a listing of no development', H({ dev_project_id: null }), LIVE], ['one past In Prep', H({ stage: 'Live' }), LIVE], ['a Florida one', H({ market: 'FL' }), F(T2, null, T2)]]) { x = await go(at(TJ), [stageRow('ready-to-list')], j, [p]); check('refused, Asana never asked to move it: ' + nm, [x.rows[0][0], x.posts], ['failed', []]); }
        x = await go(at(TJ), [stageRow('ready-to-list')], LIVE, [H()], PIPED);
        check('held while ND Pipeline is not released', none(x), [[['failed', SAY.pipeline]], [], undefined]);
        x = await go(at(TJ), [stageRow('ready-to-list')], F(T2, T1), [H()]);
        check('and while New Jersey is not on+back', [x.rows, x.posts], [[['failed', SAY.dark]], []]);
        x = await go(at(TJ), [stageRow('lost')], LIVE, [H()]);
        check('every other move is still refused it', none(x), [[['failed', SAY.built]], [], undefined]);
      }
      const PIPE = { tables: { dev_pipeline: [{ id: 1, asana_gid: 't9', gone_at: null }] } };
      x = await go(stageAsana({}), [stageRow('lost')], LIVE, undefined, PIPE);
      check('a task on the new development pipeline too: refused, nothing sent', none(x), [[['failed', 'this listing is on the new development pipeline too. Move it in Asana']], [], undefined]);
      x = await go(stageAsana({}), [stageRow('lost')], F(T2, T2, null, { pipeline: true }), undefined, PIPE);
      check('let through once released, moving it in the listings project\'s own section only (it is in another project too)', [x.rows, x.posts], [[['done', null]], ['POST /sections/s-grave/addTask']]);
      x = await go(stageAsana({}), [stageRow('lost')], F(T2, T2, null, { pipeline: 'true' }), undefined, PIPE);
      check('and refused again when the word is taken out or is not exactly true', x.rows, [['failed', SAY.pipeline]]);
      x = await go(stageAsana({}), [stageRow('lost')], LIVE, undefined, { tables: { dev_pipeline: [{ id: 1, asana_gid: 't9', gone_at: NOW }] } });
      check('a line that has left the pipeline holds nothing', x.rows, [['done', null]]);
      // New York is asked about its project and none of the other three
      const NYNOW = { ...PROP, market: 'NYC', dev_project_id: 'd1', asana: { ...PROP.asana, section: '🏗️TJ New Dev' } };
      x = await go(stageAsana({ section: '🏗️TJ New Dev', status: 'Active' }), [stageRow('lost')], ON, [NYNOW], PIPE);
      check('a New York listing whose task sits in New Jersey\'s project: refused, Asana never called, nothing kept', none(x), [[['failed', SAY.project]], [], undefined]);
      x = await go(stageAsana({ section: '🏗️TJ New Dev', status: 'Active' }), [stageRow('lost')], ON, [NYNOW], Object.assign({ cfg: NYCFG }, PIPE));
      check('New York, in its own project, is asked nothing more (being built and the pipeline are New Jersey\'s and Florida\'s): moved as it is today', [x.rows, x.calls], [[['done', null]], ['GET /tasks/t9', 'GET /projects/P1/sections', 'GET /tasks/t9', 'POST /sections/s-grave/addTask']]);

      /* the project test, for every kind of move and every market */
      const KINDS = [['lost', 'Live', {}, 's-grave'], ['back-active', 'Off market', GRAVE, 's-act'], ['deal-fell-through', 'Accepted offer', DEAL, 's-act']];
      for (const m of ['NYC', 'NJ', 'FL', null]) for (const [mv, stage, asana, sec] of KINDS) {
        const mine = { asanaToken: 'tok', asana: { listings: Object.assign({ NYC: 'PNY', NJ: 'PNJ', FL: 'PFL' }, { [m || 'NYC']: 'P1' }) } };
        const other = { asanaToken: 'tok', asana: { listings: Object.assign({ NYC: 'PNY', NJ: 'PNJ', FL: 'PFL' }, { [m === 'NJ' ? 'FL' : 'NJ']: 'P1' }) } };
        const row = () => [NJP({ market: m, stage })];
        x = await go(stageAsana(asana), [stageRow(mv)], F(T2, T2, T2), row(), { cfg: mine });
        check('project: ' + mv + ' in ' + (m || 'no market') + ', in its own project: moved', [x.rows, x.posts], [[['done', null]], ['POST /sections/' + sec + '/addTask']]);
        x = await go(stageAsana(asana), [stageRow(mv)], F(T2, T2, T2), row(), { cfg: other });
        check('project: ' + mv + ' in ' + (m || 'no market') + ', in another market\'s project: refused, no call, nothing kept', [none(x), x.d.propLog], [[[['failed', SAY.project]], [], undefined], []]);
      }
      for (const [nm, asana] of [['no New York project', { listings: { NJ: 'PNJ' } }], ['no projects at all', {}]]) {
        x = await go(stageAsana({}), [stageRow('lost')], ON, [NJP({ market: 'NYC' })], { cfg: { asanaToken: 'tok', asana } });
        check('project: a setup with ' + nm + ' moves nothing', none(x), [[['failed', SAY.project]], [], undefined]);
      }
    }

    /* ---------- R11b: an Active listing back to In Prep to List, to be relisted ---------- */
    {
      const DATE = '🗓️ Exclusive Date', PJ = { NYC: 'PNY', NJ: 'PNJ', FL: 'PFL' };
      const file = (markets, more) => JSON.stringify(Object.assign({ on: true, markets: { NJ: { on: true }, FL: { on: true } }, prep: markets }, more || {}));
      // the task's date fields come only when the read asks for them, as Asana does; o.date undefined: the field is not on the task
      const prepAsana = o => {
        o = o || {}; const a = stageAsana(o), inner = a.fetch, asked = [], log = o.log || [];
        const fetch = async (url, init) => {
          asked.push(decodeURIComponent(url.split('?')[1] || '')); log.push(init.method); if (o.down) throw new Error('network');
          if (o.busy > 0 && init.method === 'POST') { o.busy--; a.calls.push('429'); if (o.onBusy) o.onBusy(a, o); return { ok: false, status: 429, headers: { get: () => null } }; }
          if (o.noAnswer && init.method === 'POST') { a.calls.push('POST ' + url.replace(BASE, '')); throw new Error('network'); }
          const r = await inner(url, init);
          if (init.method !== 'GET' || !/\/tasks\/t9\?/.test(url) || !/custom_fields\.date_value/.test(url)) return r;
          const j = await r.json();
          if (o.date !== undefined) j.data.custom_fields.push({ gid: 'cfD', name: o.dateName || DATE, type: 'date', resource_subtype: 'date', date_value: o.date ? { date: o.date } : null, display_value: o.date || null });
          if (o.type) j.data.custom_fields.push({ gid: 'cfT', name: 'ℹ️ Property Type', resource_subtype: 'multi_enum', multi_enum_values: [{ name: o.type }] });
          return Object.assign({}, r, { json: async () => j });
        };
        return Object.assign(a, { fetch, asked, log, call: AW.asanaCall({ token: 'tok', fetch, sleep: () => Promise.resolve() }) });
      };
      const LP = (m, over) => Object.assign({ ...PROP, market: m, kind: 'sale', side: 'list', dev_project_id: null, asana: { ...PROP.asana, section: '🟢 Active', fields: { [DATE]: '2026-06-01' } } }, over || {});
      const back = async (m, o, over, x) => {
        x = x || {}; const a = prepAsana(o), d = fakeDb(x.rows || [stageRow('to-prep')], [LP(m, over)]), inner = d.select, upd = d.update, logged = [];
        if (x.conflicts) d.conflicts = x.conflicts;
        d.select = async (t, mm, c, oo) => (t === 'dev_pipeline' || t === 'dev_projects' ? ((x.tables || {})[t] || []).filter(r => Object.keys(mm).every(k => r[k] === mm[k])) : inner(t, mm, c, oo));
        d.update = async (t, mm, patch, oo) => { const out = await upd(t, mm, patch, oo); if (t === 'properties') { a.log.push('relistAt' in patch.asana ? 'marker' : 'no marker'); if (x.atMarker && 'relistAt' in patch.asana) x.atMarker(a, o); } return out; };
        const h = home(x.json === undefined ? file(['NYC', 'NJ', 'FL']) : x.json);
        const res = await AW.writeWaiting({ db: d, cfg: { asanaToken: 'tok', asana: { listings: Object.assign({}, PJ, { [x.project || m || 'NYC']: 'P1' }, x.project ? { [m]: 'PX' } : {}) } }, fetch: a.fetch, home: h, now: NOW, sections: new Map(), stageState: { at: 0 }, sleep: () => Promise.resolve(), log: q => logged.push(q) });
        return { res, a, d, st: [d.rows[0].status, d.rows[0].error || null], posts: writes(a), mark: d.props[0].asana.relistAt, stored: d.propLog.length, logged };
      };
      const DAY = '2026-06-01', TO_PREP = ['POST /sections/s-prep/addTask'];

      /* the move */
      for (const m of ['NYC', 'NJ', 'FL']) { const r = await back(m, { date: DAY });
        check('to-prep in ' + m + ', the date filled: one move, into In Prep to List, and the marker stored', [r.st, r.posts, r.mark, r.a.st.section], [['done', null], TO_PREP, new Date(NOW).toISOString(), '🛠️ In Prep to List']); }
      { const r = await back('NYC', { date: DAY });
        check('to-prep: the marker is stored after every test, and the task is read once more just before the one move', r.a.log, ['GET', 'GET', 'marker', 'GET', 'POST']);
        check('to-prep: no reason words are left on the listing', ['offWhy', 'offWhyAt', 'offFrom'].filter(k => k in r.d.props[0].asana), []);
        check('to-prep: the one read of the task asks for its date as well, and only this move\'s does', [/custom_fields\.date_value/.test(r.a.asked[0]), await (async () => { const out = []; for (const [mv, st] of [['lost', {}], ['back-active', GRAVE], ['deal-fell-through', DEAL]]) { const a = prepAsana(Object.assign({ date: DAY }, st)); await AW.writeStage('t9', 'P1', MOVES.of(mv), { call: a.call, sections: new Map() }); out.push(a.asked[0]); } return new Set(out).size === 1 && !/date_value|display_value/.test(out[0]); })()], [true, true]); }
      check('to-prep: Florida asks for no date', [(await back('FL', { date: null })).st, (await back('FL', {})).posts], [['done', null], TO_PREP]);
      check('to-prep: a New Development with its date filled goes', (await back('NYC', { date: DAY, type: '🏗️ New Development' })).posts, TO_PREP);
      check('to-prep: the date\'s name spelled with a double space is the same field', [(await back('NYC', { date: DAY, dateName: '🗓️  Exclusive Date' })).posts, (await back('NYC', { date: null, dateName: '🗓️  Exclusive Date' })).st[1]], [TO_PREP, SAY.noDate]);
      check('to-prep: the task as it is now decides, not the stored copy: stored filled and blank in Asana stops; stored blank and filled in Asana goes',
        [(await back('NYC', { date: null })).st, (await back('NYC', { date: DAY }, { asana: { ...PROP.asana, section: '🟢 Active', fields: { [DATE]: null } } })).st], [['failed', SAY.noDate], ['done', null]]);

      /* every refusal: no move, nothing stored */
      const no = async (m, o, over, x) => { const r = await back(m, o, over, x); return [r.st[0], r.st[1], r.posts.length, r.stored, r.mark === undefined]; };
      const REF = s => ['failed', s, 0, 0, true];
      const LIVE = [
        ['the date blank, New York', 'NYC', { date: null }, SAY.noDate], ['the date blank, New Jersey', 'NJ', { date: null }, SAY.noDate],
        ['the date blank on a New Development', 'NYC', { date: null, type: '🏗️ New Development' }, SAY.noDate], ['the same in New Jersey', 'NJ', { date: null, type: '🏗️ New Development' }, SAY.noDate],
        ['no such field on the task', 'NYC', {}, SAY.noDateField],
        ['the section is the Graveyard while the status still says Active (a status lags)', 'NYC', { date: DAY, section: '🪦 Graveyard' }, SAY.moved],
        ['the status says Accepted Offer while the section is Active', 'NYC', { date: DAY, status: 'Accepted Offer' }, SAY.moved],
        ['another section', 'NYC', { date: DAY, status: 'Accepted Offer', section: '🤝 Accepted Offer/Attorney Review' }, SAY.moved],
        ['a completed task', 'NYC', { date: DAY, completed: true }, SAY.complete], ['a task that has left the project', 'NYC', { date: DAY, noMember: true }, SAY.link],
        ['a house whose task is in TJ New Dev now', 'NJ', { date: DAY, section: '🏗️TJ New Dev', status: null }, SAY.built],
        ['no In Prep section in the project', 'NYC', { date: DAY, sections: SECS.filter(s => s[0] !== 's-prep') }, SAY.setup]
      ];
      for (const [nm, m, o, say] of LIVE) {
        check('to-prep refused: ' + nm, await no(m, o), REF(say));
        const a = prepAsana(o); let said = null, before = 0;
        try { await AW.writeStage('t9', 'P1', MOVES.of('to-prep'), Object.assign({ call: a.call, sections: new Map(), before: async () => { before++; } }, AW.prepOptions(m, 'sale', 'list'))); } catch (e) { said = AW.plainReason(e); }
        check('   and in the same words through writeStage with prepOptions (the proof\'s way)', [said, writes(a).length, before], [say, 0, 0]);
      }
      check('to-prep refused: a buy side, with Asana never called', [await no('NYC', { date: DAY }, { side: 'buy' }), (await back('NYC', { date: DAY }, { side: 'buy' })).a.calls], [REF(SAY.buy), []]);
      check('to-prep refused: another market\'s project, each way, with Asana never called', [await no('NYC', { date: DAY }, {}, { project: 'NJ' }), await no('NJ', { date: DAY }, {}, { project: 'NYC' }), (await back('NYC', { date: DAY }, {}, { project: 'NJ' })).a.calls], [REF(SAY.project), REF(SAY.project), []]);
      check('to-prep refused: on the new development pipeline (New Jersey); New York is not asked', [await no('NJ', { date: DAY }, {}, { tables: { dev_pipeline: [{ id: 1, asana_gid: 't9', gone_at: null }] } }), (await back('NYC', { date: DAY }, {}, { tables: { dev_pipeline: [{ id: 1, asana_gid: 't9', gone_at: null }] } })).st], [REF(SAY.pipeline), ['done', null]]);
      check('to-prep refused: its own switch off, missing, or naming another market', [await no('NYC', { date: DAY }, {}, { json: '{"on":true}' }), await no('NYC', { date: DAY }, {}, { json: '{"on":true,"back":true}' }), await no('NYC', { date: DAY }, {}, { json: file(['NJ']) }), await no('NYC', { date: DAY }, {}, { json: file(true) }), await no('NJ', { date: DAY }, {}, { json: file(['NYC']) })], Array(5).fill(REF(SAY.dark)));
      check('to-prep refused: New Jersey off while the prep list names it', await no('NJ', { date: DAY }, {}, { json: '{"on":true,"prep":["NYC","NJ"]}' }), REF(SAY.dark));
      { // switched off between the read of the queue and this row: the switch is read again just before it is taken
        const a = prepAsana({ date: DAY }), d = fakeDb([stageRow('to-prep')], [LP('NYC')]), h = home(file(['NYC'])), inner = d.select;
        d.select = async (t, m, c, o) => { const out = await inner(t, m, c, o); if (t === 'asana_writes' && !m.field) fs.writeFileSync(path.join(h, 'stage-write.json'), '{"on":true}'); return out; };
        await AW.writeWaiting({ db: d, cfg: { asanaToken: 'tok', asana: { listings: { NYC: 'P1' } } }, fetch: a.fetch, home: h, now: NOW, sections: new Map(), stageState: { at: 0 }, log: () => {} });
        check('to-prep: taken out of the switch between the ask and the move: refused, nothing sent or stored', [d.rows[0].status, d.rows[0].error, a.calls, d.propLog.length], ['failed', SAY.dark, [], 0]); }
      { const r = await back('NYC', { date: DAY }, {}, { rows: [stageRow('to-prep', { asked_at: OLD })] }); check('to-prep: one over ten minutes old is never sent', [r.st, r.a.calls, r.stored], [['failed', SAY.old], [], 0]); }
      { const r = await back('NYC', { status: '🛠️ nothing', section: '🛠️ In Prep to List' }); check('to-prep: already in In Prep to List: done, nothing sent, no marker', [r.st, r.a.calls, r.stored], [['done', null], ['GET /tasks/t9'], 0]); }

      /* the marker around the move */
      { const r = await back('NYC', { date: DAY, failAdd: 400 }); check('to-prep: plainly refused by Asana: the marker is taken out again', [r.st[0], / Check Asana$/.test(r.st[1]), r.a.log, 'relistAt' in r.d.props[0].asana], ['failed', false, ['GET', 'GET', 'marker', 'GET', 'POST', 'no marker'], false]); }
      for (const [nm, o] of [['a server error', { date: DAY, failAdd: 500 }], ['no answer', { date: DAY, noAnswer: true }]]) { const r = await back('NYC', o); check('to-prep: ' + nm + ': it may have landed, and the marker stays', [r.st, !!r.mark], [['failed', SAY.awayMaybe], true]); }
      { const r = await back('NYC', { date: DAY }, {}, { conflicts: 3 }); check('to-prep: a marker that could not be stored is logged, and the move is still made', [r.st, r.posts, r.mark, r.logged.length], [['done', null], TO_PREP, undefined, 1]);
        const q = await back('NYC', { date: DAY }, {}, { conflicts: 2 }); check('to-prep: two conflicts, then it is stored', [q.posts, !!q.mark], [TO_PREP, true]); }
      /* the last read: the task as it is just before the move, and before a move sent again after a 429 */
      const LATE = [
        ['the date cleared', (a, o) => { o.date = null; }, SAY.noDate], ['moved to another section', a => { a.st.section = '🪦 Graveyard'; }, SAY.moved],
        ['its status moved on', a => { a.st.status = 'Accepted Offer'; }, SAY.moved], ['ticked complete', (a, o) => { o.completed = true; }, SAY.complete], ['Asana can\'t be reached', (a, o) => { o.down = true; }, 'Asana couldn\'t be reached']
      ];
      for (const [nm, change, say] of LATE) {
        const r = await back('NYC', { date: DAY }, {}, { atMarker: change });
        check('to-prep: while the marker was being stored, ' + nm + ': nothing is sent, and the marker is taken out', [r.st, r.posts, r.mark, r.a.log], [['failed', say], [], undefined, ['GET', 'GET', 'marker', 'GET', 'no marker']]);
        const q = await back('NYC', { date: DAY, busy: 1, onBusy: change });
        check('to-prep: Asana was busy, and by then ' + nm + ': it is not sent again, and the marker is taken out', [q.st, q.posts, q.mark, q.a.log], [['failed', say], ['429'], undefined, ['GET', 'GET', 'marker', 'GET', 'POST', 'GET', 'no marker']]);
      }
      { const there = a => { a.st.section = '🛠️ In Prep to List'; }, r = await back('NYC', { date: DAY }, {}, { atMarker: there }), q = await back('NYC', { date: DAY, busy: 1, onBusy: there });
        check('to-prep: a person moved it there in that moment: done, nothing sent, no marker', [r.st, r.posts, r.mark, q.st, q.posts, q.mark], [['done', null], [], undefined, ['done', null], ['429'], undefined]); }
      { const r = await back('NYC', { date: DAY, busy: 2 }); check('to-prep: busy twice, nothing changed: a fresh read before each, then moved', [r.st, r.a.log, !!r.mark], [['done', null], ['GET', 'GET', 'marker', 'GET', 'POST', 'GET', 'POST', 'GET', 'POST'], true]);
        const z = await back('NYC', { date: DAY, busy: 9 }); check('to-prep: busy for good: failed as busy, the marker taken out', [z.st, z.mark, z.a.log.filter(l => l === 'POST').length], [['failed', SAY.busy], undefined, 4]);
        const y = await back('NYC', { date: DAY, busy: 1, noAnswer: true }); check('to-prep: busy, then no answer: it may have landed, and the marker stays', [y.st, !!y.mark], [['failed', SAY.awayMaybe], true]); }
      for (const [mv, st] of [['lost', {}], ['back-active', GRAVE], ['deal-fell-through', DEAL]]) {
        const a = prepAsana(Object.assign({ busy: 1 }, st)); await AW.writeStage('t9', 'P1', MOVES.of(mv), { call: a.call, sections: new Map() });
        check('the moves that were here before (' + mv + '): the task is read again before each try', a.log, ['GET', 'GET', 'GET', 'POST', 'GET', 'POST']);
      }
      check('prepOptions: what it gives writeStage, and nothing stored by it', ['NYC', 'NJ', 'FL'].map(m => { const p = AW.prepOptions(m, 'sale', 'list'); return [Object.keys(p).sort(), p.fromSection, p.notBuilt, p.moved, p.allowed('Live'), p.allowed('Prep')]; }),
        ['NYC', 'NJ', 'FL'].map(m => [['allowed', 'fromSection', 'moved'].concat(m === 'NYC' ? [] : ['notBuilt'], ['ready']), ['active'], m === 'NYC' ? undefined : m, true, true, false]).map(x => [x[0], x[1], x[2], x[3], x[4], x[5]]));

      /* the switch file and its row */
      const read = j => AW.readStageSwitch(AW.stageSwitchFile(home(j)));
      check('switch: no prep key, no prep in the answer', ['{"on":true}', '{"on":true,"back":true,"markets":{"NJ":{"on":true}}}', undefined, '{oops'].map(j => 'prep' in read(j)), [false, false, false, false]);
      check('switch: prep is a list of known markets, and anything else is an empty one', [read('{"on":true,"prep":["FL","NYC","CT",7]}').prep, read('{"on":true,"prep":true}').prep, read('{"on":true,"prep":"NYC"}').prep, read('{"on":true,"prep":{"NYC":true}}').prep, read('{"on":true,"prep":[]}').prep], [['NYC', 'FL'], [], [], [], []]);
      const said = async files => { const d = fakeDb([], props()), state = { at: 0 }; let i = 0; for (const f of files) await AW.writeWaiting({ db: d, cfg: NYCFG, fetch: stageAsana({}).fetch, home: home(f), now: new Date(Date.parse(NOW) + 61000 * i++).toISOString(), stageState: state }); return d.said.map(s => s[1].map(r => r.kind + ' ' + r.detail)); };
      check('said: with no prep key, the same rows as before', await said(['{"on":true,"back":true}', '{"on":true}']), [['stage-write on+back'], ['stage-write on']]);
      check('said: the markets it is on in, only the ones that are on themselves; the key gone, it says off once', await said([file(['NYC', 'NJ', 'FL'], { markets: { NJ: { on: true }, FL: { on: false } } }), '{"on":true}', '{"on":true}']),
        [['stage-write on', 'stage-write-nj on', 'stage-write-fl off', 'stage-write-prep on:NYC,NJ'], ['stage-write on', 'stage-write-nj off', 'stage-write-prep off'], ['stage-write on']]);
      check('said: off while New York itself is off', await said(['{"on":false,"prep":["NYC"]}']), [['stage-write off', 'stage-write-prep off']]);
      { const d = fakeDb([], props()); await AW.writeWaiting({ db: d, cfg: NYCFG, fetch: stageAsana({}).fetch, home: home(file(['NYC'])), now: NOW, stageState: { at: 0 } }); const row = d.said[0][1].find(r => r.kind === MOVES.PREP_KIND);
        check('said: and the page reads that word as on', [MOVES.prepOn(row, 'NYC', NOW), MOVES.prepOn(row, 'NJ', NOW)], [true, false]); }
    }

    /* every reason a person can be shown: one of STAGE_SAY, reading on after "Asana could not be updated: " */
    check('reasons: the shared request\'s words are made plain for the page, and anything unknown is never shown as it came',
      ['Asana refused the helper\'s token for this task', 'Asana answered 500', 'Asana couldn\'t be reached', 'The Asana task is gone', 'Asana is busy; try again in a few minutes', 'Ends in a stop. ', 'fetch failed: ECONNRESET at helper/asana-write.js:1', ''].map(m => AW.plainReason(new Error(m))),
      ['Asana refused the change. Tell Matt', 'Asana couldn\'t be reached', 'Asana couldn\'t be reached', 'the Asana task is gone', 'Asana is busy. Try again in a few minutes', 'something went wrong. Tell Matt', 'something went wrong. Tell Matt', 'something went wrong. Tell Matt']);
    check('reasons: a `said` that is not one of the list is not trusted; one that is, is kept', [AW.plainReason(Object.assign(new Error('x'), { said: 'The helper broke.' })), AW.plainReason(Object.assign(new Error('x'), { said: 'partly updated' })), AW.plainReason(Object.assign(new Error('x'), { said: SAY.keep }))], ['something went wrong. Tell Matt', 'something went wrong. Tell Matt', 'the reason could not be saved. Try again']);
    check('reasons: the full reason (the log\'s and the proof\'s) keeps the detail, without "helper" or a full stop', ['Asana refused the helper\'s token for this task', 'Asana answered 500', 'Asana\'s project has no section called graveyard', 'Ends in a stop. '].map(m => AW.fullReason(new Error(m))),
      ['Asana refused the desktop app\'s sign-in for this task', 'Asana did not accept the change', 'Asana\'s project has no section called graveyard', 'Ends in a stop']);
    check('reasons: each one reads on after the colon: it starts lower-case or with "Asana", has no full stop at the end, and shows no word of the workspace\'s insides, no code and no number',
      Object.keys(SAY).filter(k => !/^(?:[a-z]|Asana\b)/.test(SAY[k]) || /[.!?;:\s]$/.test(SAY[k]) || /helper|workspace|field|project|option|choice|token|sign-in|gid|row|queue|\d/i.test(SAY[k].replace('Asana project', ''))), []);   // Asana's own word for it, in the one reason that needs it
    check('reasons: the words Matt asked for', [SAY.changed, SAY.setup, SAY.link, SAY.old, SAY.complete, SAY.restart],
      ['Asana already shows a different status', 'Asana doesn\'t have that section set up. Tell Matt', 'this listing\'s Asana link has changed. Tell Matt', 'took too long', 'the Asana task is marked complete', 'the desktop app restarted mid-change. Check Asana']);
    check('reasons: a refused sign-in on a stage row is stored in those words, and a server error on the move says to check Asana', [(await fails({ failAdd: 500 }))[2], await (async () => { const d = fakeDb([stageRow('lost')], props()); await AW.writeWaiting({ db: d, cfg: NYCFG, fetch: async () => ({ ok: false, status: 403 }), home: home(ON), now: NOW, stageState: { at: 0 }, log: () => {} }); return d.rows[0].error; })()],
      ['Asana did not answer. Check Asana', 'Asana refused the change. Tell Matt']);
    { const stageCode = awSrc.slice(awSrc.indexOf('/* ---------- a listing\'s stage'), awSrc.indexOf('async function writeWaiting'));
      const said = [...stageCode.matchAll(/(?:new Error|stop)\(('(?:[^'\\]|\\.)*')/g)].map(m => m[1].slice(1, -1).replace(/\\'/g, "'"));
      check('reasons: no full reason written in the stage code ends in a full stop, says helper or shows a number', [said.length > 10, said.filter(s => /[.!]\s*$|helper|\d/i.test(s))], [true, []]);
      check('reasons: every refusal in the stage code that a row can store names one of the list (no row reason is written out by hand)', [(stageCode.match(/\bstop\(/g) || []).length > 10, [...stageCode.matchAll(/\bstop\((?:'(?:[^'\\]|\\.)*'|[^,()]+|[^)]*?\)\[0\]), ([^)]+)\)/g)].map(m => m[1]).filter(s => !/^STAGE_SAY\.[a-z]+$/i.test(s) && s !== 'said')], [true, []]); }

    /* the switch's word in sync_state: one row, at most once a minute */
    { const st = { at: 0 }, d = fakeDb([], props()), h = home(ON), go = now => AW.writeWaiting({ db: d, cfg: { asanaToken: 'tok' }, fetch: stageAsana({}).fetch, home: h, now, stageState: st });
      await go('2026-12-18T15:00:00.000Z'); await go('2026-12-18T15:00:15.000Z'); await go('2026-12-18T15:00:59.000Z');
      check('sync_state: said once in a minute, on the kind key, ok true, the word on', d.said, [['sync_state', [{ kind: 'stage-write', checked_at: '2026-12-18T15:00:00.000Z', ok: true, detail: 'on' }], 'kind']]);
      fs.writeFileSync(path.join(h, 'stage-write.json'), STRAY); await go('2026-12-18T15:01:00.000Z'); await go('2026-12-18T15:05:00.000Z');
      fs.unlinkSync(path.join(h, 'stage-write.json')); await go('2026-12-18T15:06:01.000Z');
      check('sync_state: the word follows the file: a stray deals key still says on (the same word every few minutes), then off', d.said.filter(x => x[1][0].kind !== 'start-pitch').slice(1).map(x => [x[1][0].detail, x[1][0].ok, x[1][0].checked_at]), [['on', true, '2026-12-18T15:05:00.000Z'], ['off', true, '2026-12-18T15:06:01.000Z']]);
      fs.writeFileSync(path.join(h, 'stage-write.json'), '{"on":true,"back":true}'); await go('2026-12-18T15:07:01.000Z');
      check('sync_state: a file that says back is said as on+back, and that word is one the page knows', [d.said[d.said.length - 1][1][0].detail, MOVES.isOn('on+back'), MOVES.isOn('on+back', 'back-active')], ['on+back', true, true]);
      check('sync_state: every word said is one the page and ask_stage know, or off (the start-listing row has its own words, held below)', d.said.filter(x => x[1][0].kind !== FRQ.START_KIND).map(x => x[1][0].detail).every(x => x === 'off' || MOVES.isOn(x)), true);
      const none = fakeDb([], []); await AW.writeWaiting({ db: none, cfg: {}, fetch: () => { throw new Error('asked'); }, home: h, stageState: { at: 0 } });
      check('sync_state: with no Asana sign-in nothing is said, so the door stays shut', none.said, []);
      const bad = fakeDb([], []); bad.upsert = async () => { throw new Error('database away'); }; const st2 = { at: 0 };
      const rb = await AW.writeWaiting({ db: bad, cfg: { asanaToken: 'tok' }, fetch: stageAsana({}).fetch, home: h, now: NOW, stageState: st2 });
      check('sync_state: a failed write never stops the run, and is tried again next time', [rb, st2.at], [{ done: 0, failed: 0 }, 0]); }

    /* start a listing's switch (R6 part 1): read strictly, said only while on, and called by nothing yet */
    { const sHome = json => { const d = fs.mkdtempSync(path.join(HOME, 'sl-')); if (json !== undefined) fs.writeFileSync(path.join(d, 'start-listing.json'), json); return d; };
      const rd = json => AW.readStartSwitch(AW.startSwitchFile(sHome(json))), OFF = { on: false, markets: [] };
      check('start switch: the file is start-listing.json in the desktop app\'s own folder', path.basename(AW.startSwitchFile(HOME)), 'start-listing.json');
      check('start switch: no file, a broken file, on without markets, a market nobody knows, "true" as text: all off',
        [rd(undefined), rd('{oops'), rd('{"on":true}'), rd('{"on":true,"markets":[]}'), rd('{"on":true,"markets":["CT"]}'), rd('{"on":"true","markets":["NYC"]}'), rd('{"on":true,"markets":"NYC"}'), rd('[]'), rd('{"on":false,"markets":["NYC"]}')], Array(9).fill(OFF));
      check('start switch: on names its markets, known ones only, in the markets\' own order', [rd('{"on":true,"markets":["NYC"]}'), rd('{"on":true,"markets":["FL","NYC","CT",7,"NYC"]}')], [{ on: true, markets: ['NYC'] }, { on: true, markets: ['NYC', 'FL'] }]);
      check('start switch: the word is on: and the markets, and there is no word for off', [AW.startWord({ on: true, markets: ['NYC'] }), AW.startWord({ on: true, markets: ['NYC', 'NJ'] }), AW.startWord({ on: false, markets: ['NYC'] }), AW.startWord(null)], ['on:NYC', 'on:NYC,NJ', null, null]);
      const T0 = new Date('2026-12-18T15:00:00.000Z'), at = s => new Date(T0.getTime() + s * 1000);
      const d = fakeDb([], []), st = { at: 0 }, on = rd('{"on":true,"markets":["NYC","NJ"]}');
      const wrote = [await AW.sayStartSwitch(d, on, at(0), st), await AW.sayStartSwitch(d, on, at(30), st), await AW.sayStartSwitch(d, on, at(179), st), await AW.sayStartSwitch(d, on, at(180), st), await AW.sayStartSwitch(d, rd('{"on":true,"markets":["NYC"]}'), at(210), st), await AW.sayStartSwitch(d, rd('{"on":true,"markets":["NYC"]}'), at(240), st)];
      check('start switch: the same word every three minutes, a new one within the minute, on its own memory, one row on the kind key', [wrote, d.said.slice(0, 2), d.said[2][1][0].detail], [[true, false, false, true, false, true],
        [['sync_state', [{ kind: 'start-listing', checked_at: '2026-12-18T15:00:00.000Z', ok: true, detail: 'on:NYC,NJ' }], 'kind'], ['sync_state', [{ kind: 'start-listing', checked_at: '2026-12-18T15:03:00.000Z', ok: true, detail: 'on:NYC,NJ' }], 'kind']], 'on:NYC']);
      check('start switch: the page reads that row as those markets while it is fresh, and as none once it is 15 minutes old',
        [FRQ.startMarkets(d.said[0][1][0], at(60)), FRQ.startMarkets(d.said[0][1][0], at(15 * 60)), FRQ.startMarkets({ kind: 'start-listing', ok: true, detail: 'on', checked_at: T0.toISOString() }, T0), FRQ.startMarkets({ kind: 'start-listing', ok: false, detail: 'on:NYC', checked_at: T0.toISOString() }, T0)], [['NYC', 'NJ'], [], [], []]);
      const none = fakeDb([], []), stOff = { at: 0 };
      check('start switch: no file means no write, not even "off", and no memory of one', [await AW.sayStartSwitch(none, rd(undefined), at(0), stOff), await AW.sayStartSwitch(none, rd('{"on":false,"markets":["NYC"]}'), at(120), stOff), none.said, stOff.at], [false, false, [], 0]);
      const bad = fakeDb([], []); bad.upsert = async () => { throw new Error('database away'); }; const stBad = { at: 0 };
      check('start switch: a failed write is not thrown and is tried again next time', [await AW.sayStartSwitch(bad, on, at(0), stBad), stBad.at], [false, 0]);
      // a pitch's own word (0072): the same markets, 'off' when the file holds pitches back or the switch is off
      { const dp = fakeDb([], []), sp = { at: 0 }, hold = rd('{"on":true,"markets":["NYC","NJ"],"pitch":false}');
        const w3 = [await AW.sayPitchSwitch(dp, on, at(0), sp), await AW.sayPitchSwitch(dp, on, at(100), sp), await AW.sayPitchSwitch(dp, hold, at(120), sp), await AW.sayPitchSwitch(dp, rd(undefined), at(400), sp)];
        check('pitch switch: on wherever listings start, held back by "pitch": false, and off is said out loud', [w3, dp.said.map(x => x[1][0].kind + ' ' + x[1][0].detail), AW.pitchOn(on), AW.pitchOn(hold), AW.pitchOn(rd(undefined)), hold.on], [[true, false, true, true], ['start-pitch on:NYC,NJ', 'start-pitch off', 'start-pitch off'], true, false, false, true]);
        check('pitch switch: the page reads that word as the same markets', FRQ.startMarkets(dp.said[0][1][0], at(60)), ['NYC', 'NJ']); }
      // the run says the start-listing switch beside the stage one, once a minute, only with a sign-in, and nothing at all while the file is off
      const hOn = sHome('{"on":true,"markets":["NYC","NJ","FL"]}');
      const run = fakeDb([], props()); await AW.writeWaiting({ db: run, cfg: { asanaToken: 'tok' }, fetch: stageAsana({}).fetch, home: hOn, now: NOW, stageState: { at: 0 } });
      const noTok = fakeDb([], []); await AW.writeWaiting({ db: noTok, cfg: {}, fetch: () => { throw new Error('asked'); }, home: hOn, stageState: { at: 0 } });
      check('start switch: with the file on, a run says it (one start-listing row and one for a pitch, beside the stage one); with no Asana sign-in it writes nothing at all', [run.said.map(x => x[1][0].kind + ':' + x[1][0].detail), noTok.said], [['stage-write:off', 'start-listing:on:NYC,NJ,FL', 'start-pitch:on:NYC,NJ,FL'], []]);
      const body = awSrc.slice(awSrc.indexOf("'use strict'")), wbody = body.slice(body.indexOf('async function writeWaiting'), body.indexOf('module.exports'));
      check('start switch: sayStartSwitch is written once and called once, inside writeWaiting, after the check for a sign-in and after the stage switch\'s word',
        [(body.match(/sayStartSwitch\(/g) || []).length, /function sayStartSwitch\(/.test(body), (wbody.match(/sayStartSwitch\(/g) || []).length, wbody.indexOf('if (!token)') < wbody.indexOf('sayStartSwitch(') && wbody.indexOf('sayStageSwitch(') < wbody.indexOf('sayStartSwitch(')], [2, true, 1, true]);
      // a file that is off or missing says nothing, and the run goes on; the writer's one memory is its own (never the stage switch's)
      const offRun = fakeDb([], props()); await AW.writeWaiting({ db: offRun, cfg: { asanaToken: 'tok' }, fetch: stageAsana({}).fetch, home: sHome('{"on":false,"markets":["NYC"]}'), now: NOW, stageState: { at: 0 }, startState: { at: 0 } });
      const noFile = fakeDb([], props()); await AW.writeWaiting({ db: noFile, cfg: { asanaToken: 'tok' }, fetch: stageAsana({}).fetch, home: sHome(undefined), now: NOW, stageState: { at: 0 }, startState: { at: 0 } });
      check('start switch: with the file off or missing a run writes no start-listing row, not even off', [offRun.said.map(x => x[1][0].kind), noFile.said.map(x => x[1][0].kind)], [['stage-write'], ['stage-write']]); }

    /* the runner: the 15-second look, and a restart */
    { const { asanaJobs, asanaWritePoll } = require('../helper/runner.js');
      const look = async (json, rows) => { const d = fakeDb(rows, []); const got = await asanaWritePoll({ asanaToken: 'tok', home: home(json) }, d)(); return [got, d.reads]; };
      check('poll: off, a waiting stage row alone does not start the writer', await look(undefined, [stageRow('lost')]), [false, [['asana_writes', { status: 'waiting' }, ['field=in.(agentIds,lotSize,zip,county,mapsUrl,listingUrl)']]]]);
      check('poll: off, a waiting field edit still does', (await look('{"on":"true"}', [stageRow('lost'), { id: 'z', status: 'waiting', field: 'zip' }]))[0], true);
      check('poll: on, a waiting stage row starts the writer', await look(ON, [stageRow('lost')]), [true, [['asana_writes', { status: 'waiting' }, ['field=in.(agentIds,lotSize,zip,county,mapsUrl,listingUrl,stage)']]]]);
      const x = stageAsana({}), h = home(ON);
      const d = fakeDb([stageRow('lost', { status: 'working' }), { id: 'z3', status: 'working', task_gid: 't1', field: 'zip', asana_field: '📍 Zip', value: '07730', asked_at: FRESH }], props());
      const fetchBoth = async (url, init) => (/\/tasks\/t1/.test(url) ? { ok: true, status: 200, json: async () => ({ data: init.method === 'GET' ? TASK : {} }) } : x.fetch(url, init));
      const job = asanaJobs({ asanaToken: 'tok', home: h }, d, null, { fetch: fetchBoth }).asanaWrite;
      const first = await job();
      check('restart: a working stage row is failed, not queued again, and Asana is never called for it', [d.rows[0].status, d.rows[0].error, x.calls.length], ['failed', 'the desktop app restarted mid-change. Check Asana', 0]);
      check('restart: a working field edit is queued again and written, as before', [d.rows[1].status, first.done], ['done', 1]);
      d.rows.push(stageRow('paused', { id: 'sr3', status: 'working', asked_at: new Date().toISOString() }));
      await job();
      check('restart: only the first run does it (a row working later is left to the 10-minute rule)', d.rows[2].status, 'working');
      { const reads = [], d2 = fakeDb([stageRow('lost', { status: 'working' })], props()), x2 = stageAsana({});
        const again = asanaJobs({ asanaToken: 'tok', home: home(ON) }, d2, async o => { reads.push(Object.keys(o.gids || {})); return { ok: true, report: { ok: true } }; }, { fetch: x2.fetch, settleMs: 0 }).asanaWrite;
        await again(); check('restart: the task of a move stopped part-way is read again, since Asana may hold it', [d2.rows[0].status, x2.calls.length, reads[0]], ['failed', 0, ['t9']]); }
      const rSrc = fs.readFileSync(path.join(__dirname, '..', 'helper', 'runner.js'), 'utf8');
      check('restart: the runner no longer sets every working row back to waiting', /update\('asana_writes', \{ status: 'working' \}, \{ status: 'waiting' \}\)/.test(rSrc), false); }
  }

  /* ---------- R9: a listing's dates, zip and Elliman link (the fix rows) ---------- */
  {
    const FX = require('../assets/js/asana-fix.js'), S = FX.SAY, BASE = 'https://app.asana.com/api/1.0';
    const AT = '2026-12-21T15:00:00.000Z', ago = m => new Date(Date.parse(AT) - m * 60000).toISOString();
    const LISTINGS = { NYC: 'P-NY', NJ: 'P-NJ', FL: 'P-FL' };
    const NAMES = Object.fromEntries(FX.KEYS.map(k => [k, FX.asanaField(k)]));
    /* a made-up Asana holding one task: every call is recorded, and any but a read or a write of its custom fields throws */
    const fake = o => {
      o = Object.assign({ name: '1 Sample St - 1A', project: 'P-NY', held: {} }, o || {});
      const st = Object.assign({ pitchedOn: null, estListingOn: null, boardPackageOn: null, boardInterviewOn: null, boardApprovedOn: null, exclusiveOn: '2026-01-05', exclusiveExpiresOn: '2026-12-20', listedOn: null, acceptedOfferOn: null, contractOn: null, ccOn: null, closedOn: null, zip: '10012', listingUrl: null, listingStatus: null }, o.held), calls = [], bodies = [];
      let gets = 0, puts = 0;
      const cf = k => { if (k === 'listingStatus') return { gid: 'g-listingStatus', name: NAMES[k], resource_subtype: 'enum', enum_options: (o.options || ['TJ New Dev', 'In Prep to List', 'Active']).map(n => ({ gid: 'opt-' + n, name: n, enabled: true })), enum_value: st[k] ? { name: st[k] } : null, display_value: st[k] };
        const v = st[k], date = !!FX.TABLE[k].date && !(o.notDate === k); return Object.assign({ gid: 'g-' + k, name: NAMES[k], resource_subtype: date ? 'date' : k === 'zip' && o.zipNumber ? 'number' : 'text', display_value: v === null ? null : String(v) },
        date ? { date_value: v === null ? null : { date: v, date_time: null } } : {}, k === 'zip' && o.zipNumber ? { number_value: v } : {}); };
      const task = () => ({ gid: 't7', name: o.name, completed: !!o.completed, memberships: [{ project: { gid: o.also || 'OTHER' } }, { project: { gid: o.project }, section: o.section ? { name: o.section } : undefined }], custom_fields: FX.KEYS.filter(k => k !== o.missing).map(cf) });
      const ans = (status, data) => ({ ok: status < 400, status, headers: { get: () => '1' }, json: async () => ({ data }) });
      const fetch = async (url, init) => {
        const bare = url.replace(BASE, '').split('?')[0], body = init.body ? JSON.parse(init.body) : null;
        calls.push(init.method); if (body) bodies.push(body);
        if (bare !== '/tasks/t7') throw new Error('a call it may not make: ' + init.method + ' ' + bare);
        if (init.method === 'GET') { gets++; if (o.onGet) o.onGet(gets, st); const f = o.failGet && o.failGet(gets); if (f === 'down') throw new Error('net'); if (f) return ans(f); return ans(200, task()); }
        if (init.method !== 'PUT' || JSON.stringify(Object.keys(body.data)) !== '["custom_fields"]') throw new Error('a write it may not make: ' + init.method + ' ' + JSON.stringify(body));
        puts++;
        const f = o.failPut && o.failPut(puts), land = !o.noLand && !(f >= 400 && f < 500);
        if (land) for (const g of Object.keys(body.data.custom_fields)) { const v = body.data.custom_fields[g]; st[g.slice(2)] = v && v.date ? v.date : /^opt-/.test(v) ? v.slice(4) : v; }
        if (o.onPut) o.onPut();
        if (f === 'down') throw new Error('net');
        if (f) return ans(f);
        return ans(200, o.emptyPut ? {} : task());
      };
      return { calls, bodies, st, fetch };
    };
    const home = (json, count) => { const d = fs.mkdtempSync(path.join(HOME, 'fx-')); if (json) fs.writeFileSync(path.join(d, 'fix-write.json'), json); if (count) fs.writeFileSync(path.join(d, 'fix-write-count.json'), count); return d; };
    const ON = '{"on":true,"markets":["NYC"]}';
    const P7 = o => Object.assign({ id: 'p7', market: 'NYC', kind: 'sale', asana_gid: 't7' }, o || {});
    const END = (from, to) => ({ exclusiveExpiresOn: { from, to } });
    const fr = (value, o) => Object.assign({ id: 'f1', status: 'waiting', property_id: 'p7', task_gid: 't7', field: 'fix', asana_field: 'Dates and links', value, asked_by: 'Avery Sample', asked_at: ago(1), seen: null }, o || {});
    const mkDb = (rows, prop) => { const d = fakeDb(rows, [prop || P7()]); d.notes = []; d.insert = async (t, r) => { if (t !== 'changes') throw new Error('an insert it may not make'); d.notes.push(...r); return r; }; return d; };
    const go = async (a, rows, x) => {
      x = x || {}; const d = x.db || mkDb(rows, x.prop), logged = [], h = x.home || home(x.json === undefined ? ON : x.json, x.count);
      const res = await AW.writeWaiting({ db: d, cfg: { asanaToken: 'tok', asana: { listings: LISTINGS } }, fetch: a.fetch, home: h, now: x.at || AT, sleep: () => Promise.resolve(), onSent: x.onSent, stageState: { at: 0 }, fixState: x.state || { at: 0 }, fixLooked: x.looked || new Set(), log: m => logged.push(m) });
      return { res, d, row: d.rows[0], logged, h, calls: a.calls.join(' ') };
    };
    const brief = r => [r.row.status, r.row.error || null, r.calls];
    const NEW = '2027-06-20', FIX1 = () => fr(END('2026-12-20', NEW));

    // a teammate's change between the read and the write (after the followers are counted), or while Asana is busy
    { const mid = async (at, v, busy) => { const x = fake({ onGet: (n, st) => { if (n === at) st.exclusiveExpiresOn = v; }, failPut: n => (n <= (busy || 0) ? 429 : null) }), q = await go(x, [FIX1()]); return [q.row.status, q.row.error || null, q.calls, x.st.exclusiveExpiresOn, q.row.seen]; };
      check('a date changed just before the write is left, and the row says what Asana has', await mid(2, '2027-01-31'), ['failed', S.changed, 'GET GET', '2027-01-31', { exclusiveExpiresOn: '2027-01-31' }]);
      check('...and one changed while Asana was busy', await mid(3, '2027-01-31', 1), ['failed', S.changed, 'GET GET PUT GET', '2027-01-31', { exclusiveExpiresOn: '2027-01-31' }]);
      check('...and the same date put there by hand meanwhile: done, nothing sent', await mid(2, NEW), ['done', null, 'GET GET', NEW, null]); }

    // the switch
    const rd = j => AW.readFixSwitch(AW.fixSwitchFile(home(j)));
    check('fix switch: strict: no file, broken, no markets, on as text, an unknown market: all off', [rd(), rd('{oops'), rd('{"on":true}'), rd('{"on":"true","markets":["NYC"]}'), rd('{"on":true,"markets":["CT"]}')].map(s => s.on), Array(5).fill(false));
    check('fix switch: on names its markets', rd(ON), { on: true, markets: ['NYC'] });
    { const st = { at: 0 }, d = mkDb([]), h = home(ON), say = at => go(fake(), [], { db: d, home: h, at, state: st });
      await say(AT); await say(ago(-0.5)); fs.unlinkSync(path.join(h, 'fix-write.json')); await say(ago(-1.1));
      check('fix switch: its word is said once a minute: on:NYC, then off', d.fixSaid.map(s => s[1][0].detail), ['on:NYC', 'off']); }
    let a = fake(), r = await go(a, [FIX1()], { json: null });
    check('off: a waiting row is not touched and Asana is not asked', brief(r), ['waiting', null, '']);

    // the compare
    a = fake(); r = await go(a, [fr(END('2026-12-20', '0027-06-20'))]);
    check('a year that can\'t be right is never sent, whatever asked for it', [brief(r), a.bodies, a.st.exclusiveExpiresOn], [['failed', S.year, 'GET'], [], '2026-12-20']);
    a = fake(); r = await go(a, [FIX1()]);
    check('as seen: one read, one write of that field alone, done', [brief(r), a.bodies, a.st.exclusiveExpiresOn], [['done', null, 'GET GET PUT'], [{ data: { custom_fields: { 'g-exclusiveExpiresOn': { date: NEW } } } }], NEW]);
    check('...with one note in the listing\'s log, in the person\'s name, that names no field', r.d.notes, [{ property_id: 'p7', field: null, note: FX.note(END('2026-12-20', NEW), 'sale'), asked_by: 'Avery Sample', source: 'Helper' }]);
    a = fake({ held: { exclusiveExpiresOn: NEW } }); r = await go(a, [FIX1()]);
    check('already there: done, nothing written, no note', [brief(r), r.d.notes], [['done', null, 'GET'], []]);
    a = fake({ held: { exclusiveExpiresOn: '2027-03-14' } }); r = await go(a, [FIX1()]);
    check('newer in Asana: nothing written, and the row says what Asana holds', [brief(r), r.row.seen, a.st.exclusiveExpiresOn], [['failed', S.changed, 'GET'], { exclusiveExpiresOn: '2027-03-14' }, '2027-03-14']);
    a = fake({ held: { exclusiveExpiresOn: null } }); r = await go(a, [FIX1()]);
    check('cleared in Asana since: refused too, null for blank', [r.row.error, r.row.seen], [S.changed, { exclusiveExpiresOn: null }]);
    a = fake({ held: { ccOn: '2027-01-01' } });
    r = await go(a, [fr(Object.assign(END('2026-12-20', NEW), { ccOn: { from: null, to: '2027-02-02' }, contractOn: { from: null, to: '2026-12-01' } }))]);
    check('one of three newer: none is written', [brief(r), r.row.seen, a.bodies], [['failed', S.changed, 'GET'], { ccOn: '2027-01-01' }, []]);
    a = fake({ held: { ccOn: '2027-02-02' } });
    r = await go(a, [fr(Object.assign(END('2026-12-20', NEW), { ccOn: { from: null, to: '2027-02-02' } }))]);
    check('one of two already there: only the other is written', [r.row.status, a.bodies[0].data.custom_fields], ['done', { 'g-exclusiveExpiresOn': { date: NEW } }]);
    // the pitch, est. listing and board dates (0085): dates like the rest, set or cleared
    { const Q = ['pitchedOn', 'estListingOn', 'boardPackageOn', 'boardInterviewOn', 'boardApprovedOn'], SET = Object.fromEntries(Q.map((k, i) => [k, { from: null, to: '2026-12-0' + (i + 1) }]));
      let b = fake(), s = await go(b, [fr(SET)]);
      check('the five quiet dates: one write, each to its own field', [s.row.status, b.bodies.map(x => x.data.custom_fields)], ['done', [Object.fromEntries(Q.map((k, i) => ['g-' + k, { date: '2026-12-0' + (i + 1) }]))]]);
      check('...with one note in their names', s.d.notes.map(n => n.note), [FX.note(SET, 'sale')]);
      const held = Object.fromEntries(Q.map(k => [k, '2026-12-01']));
      b = fake({ held }); s = await go(b, [fr(Object.fromEntries(Q.map(k => [k, { from: '2026-12-01', to: null }])))]);
      check('...and each is cleared', [s.row.status, s.row.error || null, b.bodies.map(x => x.data.custom_fields)], ['done', null, [Object.fromEntries(Q.map(k => ['g-' + k, null]))]]);
      const lost = []; for (const k of Q) { const x = fake({ missing: k }), y = await go(x, [fr({ [k]: { from: null, to: '2026-12-01' } })]); lost.push([y.row.error, x.bodies.length]); }
      check('...a task without the field: refused, nothing written', lost, Array(5).fill([S.field, 0])); }
    // the Listed date (0086): loud, so Asana's Just Listed steps are counted under the 50 stop on top of the task's followers
    { const L = (from, to) => ({ listedOn: { from, to } }), NEWDEV = { fields: { 'ℹ️ Property Type': ['🏗️ New Development'] } };
      const most = async (followers, market, asana, value) => {
        const x = fake({ project: LISTINGS[market], held: { listedOn: '2026-12-01' } }); FOLLOW = followers;
        try { const y = await go(x, [fr(value || L('2026-12-01', '2026-12-10'))], { json: '{"on":true,"markets":["NYC","NJ","FL"]}', prop: P7({ market, asana: asana || { fields: {} } }) }); return [y.row.status, y.row.error || null, x.bodies.length]; }
        finally { FOLLOW = 0; }
      };
      const OK = ['done', null, 1], over = n => ['failed', 'that would tell ' + n + ' people at once, and the limit is 50', 0];
      check('Listed in New York counts 1 step: 49 followers make 50, which goes; 50 are refused with nothing sent', [await most(49, 'NYC'), await most(50, 'NYC')], [OK, over(51)]);
      check('...New Jersey counts 2', [await most(48, 'NJ'), await most(49, 'NJ')], [OK, over(51)]);
      check('...Florida 2 as well, for what it adds isn\'t known', [await most(48, 'FL'), await most(49, 'FL')], [OK, over(51)]);
      check('...nor a New York new development', [await most(50, 'NYC', NEWDEV), await most(51, 'NYC', NEWDEV)], [OK, over(51)]);
      check('...and no steps are counted for another date, or for a Listed date that is not changed', [await most(50, 'NJ', null, END('2026-12-20', NEW)), await most(50, 'NJ', null, Object.assign(END('2026-12-20', NEW), L('2026-12-01', '2026-12-01')))], [OK, OK]);
      check('...the page says it in the words the other writes use', FX.failedText(over(51)[1]), 'Asana could not be updated: that would tell 51 people at once, and the limit is 50.');
      const x = fake({ held: { listedOn: '2026-12-01' } }), y = await go(x, [fr(L('2026-12-01', '2027-03-01'))]);
      check('a Listed date may be a day ahead: written to Listing Date, alone, with its note', [y.row.status, x.bodies.map(b => b.data.custom_fields), y.d.notes.map(n => n.note)], ['done', [{ 'g-listedOn': { date: '2027-03-01' } }], ['Listed changed from Dec 1, 2026 to Mar 1, 2027, in Asana']]);
      const z = fake({ held: { listedOn: '2026-12-01' } }), q = await go(z, [fr(L('2026-12-01', null))]);
      check('a Listed date is never cleared, whatever a row says', [q.row.status, z.bodies], ['failed', []]);
      const d = mkDb([fr(L(null, '2026-12-10'))]), sel = d.select; d.select = async (t, m, c, o) => { if (t === 'properties') throw new Error('database away'); return sel(t, m, c, o); };
      const a1 = fake(); await go(a1, null, { db: d });
      check('a listing that can\'t be read to count: the row waits, and nothing is sent', [d.rows[0].status, a1.bodies], ['waiting', []]);
    }
    // a blank Listing Status (0068): only TJ New Dev, only in that section, only alone, only into a blank
    { const HOME = P7({ market: 'NJ', stage: 'Prep', dev_project_id: 'd1', asana: { section: '🏗️TJ New Dev' } }), NJ = '{"on":true,"markets":["NJ"]}', S1 = { listingStatus: { from: null, to: 'TJ New Dev' } }, TJ = '🏗️TJ New Dev';
      const tryIt = async (o, value) => { const x = fake(Object.assign({ project: 'P-NJ', section: TJ }, o)); const y = await go(x, [fr(value || S1)], { json: NJ, prop: HOME }); return [y.row.status, y.row.error || null, y.calls, x.bodies.map(b => b.data.custom_fields), y.d.notes.map(n => n.note)]; };
      check('a blank status: one read, one write of it alone, on a home still under its development', await tryIt(), ['done', null, 'GET GET PUT', [{ 'g-listingStatus': 'opt-TJ New Dev' }], ['Listing Status set to TJ New Dev, in Asana']]);
      check('...moved to another section meanwhile, or in none: nothing is written', [await tryIt({ section: '🟡  In Prep to List' }), await tryIt({ section: null })], Array(2).fill(['failed', S.fit, 'GET', [], []]));
      check('...a section only named like it, a finished task, or one in another state\'s listings too: nothing is written', [await tryIt({ section: 'TJ New Dev Sold' }), await tryIt({ completed: true }), await tryIt({ also: 'P-NY' })], Array(3).fill(['failed', S.fit, 'GET', [], []]));
      check('...given a status meanwhile: nothing is written; that very one: done', [await tryIt({ held: { listingStatus: 'Active' } }), await tryIt({ held: { listingStatus: 'TJ New Dev' } })], [['failed', S.changed, 'GET', [], []], ['done', null, 'GET', [], []]]);
      check('...a row naming another status, replacing one, or with a date beside it: nothing is written', [await tryIt({}, { listingStatus: { from: null, to: 'In Prep to List' } }), await tryIt({ held: { listingStatus: 'Active' } }, { listingStatus: { from: 'Active', to: 'TJ New Dev' } }), await tryIt({}, Object.assign({ ccOn: { from: null, to: '2027-01-01' } }, S1))], Array(3).fill(['failed', S.fit, 'GET', [], []]));
      check('...an Asana with no such choice: nothing is written', (await tryIt({ options: ['Active'] })).slice(0, 4), ['failed', S.choice, 'GET', []]);
      check('...any other change to such a home is still refused before Asana is asked', (await tryIt({}, { ccOn: { from: null, to: '2027-01-01' } })).slice(0, 3), ['failed', S.fit, '']); }
    // a date the button said would stay (from and to alike): checked, never written
    const KEEP = { closedOn: { from: '2027-03-03', to: null }, ccOn: { from: '2027-02-15', to: '2027-02-15' } };
    a = fake({ held: { closedOn: '2027-03-03', ccOn: '2027-02-15' } }); r = await go(a, [fr(KEEP)]);
    check('Closed cleared while Contract closing still holds its date: one write, of Closed only', [r.row.status, r.row.error || null, a.bodies.map(b => Object.keys(b.data ? b.data.custom_fields : b).length), a.st.closedOn, a.st.ccOn], ['done', null, [1], null, '2027-02-15']);
    a = fake({ held: { closedOn: '2027-03-03', ccOn: null } }); r = await go(a, [fr(KEEP)]);
    check('Contract closing cleared in Asana meanwhile: refused, and Closed keeps its date', [r.row.status, r.row.error, r.row.seen, a.bodies.length, a.st.closedOn], ['failed', S.changed, { ccOn: null }, 0, '2027-03-03']);
    a = fake({ held: { closedOn: '2027-03-03', ccOn: '2027-04-04' } }); r = await go(a, [fr(KEEP), fr({ ccOn: { from: '2027-02-15', to: '2027-04-04' } }, { id: 'old', status: 'done', done_at: ago(5) })]);
    check('...moved there, even by the same person: refused, never written back', [r.row.status, r.row.error, a.bodies.length, a.st.ccOn], ['failed', S.changed, 0, '2027-04-04']);
    a = fake({ held: { closedOn: '2027-03-03' } }); r = await go(a, [fr({ closedOn: { from: '2027-03-03', to: null }, ccOn: { from: null, to: '2027-03-03' } })]);
    check('a date cleared and another filled, in one write', [brief(r), a.st.closedOn, a.st.ccOn], [['done', null, 'GET GET PUT'], null, '2027-03-03']);
    check('...with nothing in the write but those two', a.bodies.map(b => [Object.keys(b.data.custom_fields).sort(), b.data.custom_fields['g-closedOn']]), [[['g-ccOn', 'g-closedOn'], null]]);
    a = fake(); r = await go(a, [fr(END('2026-12-20', null))]);
    check('the exclusive\'s end is never cleared, whatever a row says', [r.row.status, a.bodies], ['failed', []]);
    a = fake({ zipNumber: true, held: { zip: 7760 } }); r = await go(a, [fr({ zip: { from: '7760', to: '07761' }, listingUrl: { from: null, to: 'https://www.elliman.com/a' } })]);
    check('the zip goes by its field\'s type, the link as text', [r.row.status, a.st.zip, a.st.listingUrl], ['done', 7761, 'https://www.elliman.com/a']);
    a = fake({ zipNumber: true, held: { zip: 7760 } }); r = await go(a, [fr({ zip: { from: null, to: '07760' } })]);
    check('a number zip of 7760 is 07760: already there', brief(r), ['done', null, 'GET']);

    // only what the person saw is ever written over: their own newer save, from here, from Facts or from another tab, is as safe as anyone's
    const mine = (to, min) => fr(END('2026-12-20', to), { id: 'old', status: 'done', done_at: ago(min) });
    const again = async (from, prev) => { const x = fake({ held: { exclusiveExpiresOn: NEW } }), y = await go(x, [fr(END(from, '2027-08-01')), prev]); return [y.row.status, y.row.error || null, x.bodies.length]; };
    check('a second edit from what the first one saved is written; one from the older date is refused, their own save or not', [await again(NEW, mine(NEW, 1)), await again('2026-12-20', mine(NEW, 1))], [['done', null, 1], ['failed', S.changed, 0]]);
    const factRow = { id: 'old', status: 'done', property_id: 'p7', field: 'zip', value: '10003', asked_by: 'Avery Sample', done_at: ago(1) };
    a = fake({ held: { zip: '10003' } }); r = await go(a, [fr({ zip: { from: '10001', to: '10002' } }), factRow]);
    check('a zip asked for over 10001 never replaces the 10003 the same person has saved in Facts since', [r.row.status, r.row.error, r.row.seen, a.bodies.length, a.st.zip], ['failed', S.changed, { zip: '10003' }, 0, '10003']);
    a = fake({ held: { ccOn: '2027-02-15' } }); r = await go(a, [fr({ ccOn: { from: null, to: '2027-04-04' } }), fr({ closedOn: { from: '2027-03-03', to: null }, ccOn: { from: '2027-02-15', to: '2027-02-15' } }, { id: 'old', status: 'done', done_at: ago(1) })]);
    check('a date that only had to stay is not the person\'s own save of it', [r.row.status, r.row.seen, a.bodies.length], ['failed', { ccOn: '2027-02-15' }, 0]);

    // the listing may have changed since it was asked
    const since = async prop => { const x = fake(), y = await go(x, [FIX1()], { prop: P7(prop) }); return [y.row.status, y.row.error || null, x.calls.length]; };
    check('archived since, or a home still under its development: refused before Asana is asked; a development\'s home from In Prep to List on is written',
      [await since({ stage: 'Archived' }), await since({ stage: 'Prep', dev_project_id: 'd1', asana: { section: '🏗️TJ New Dev' } }), await since({ stage: 'Prep', dev_project_id: 'd1', asana: {} }), await since({ stage: 'Prep', dev_project_id: 'd1', asana: { section: '🟡  In Prep to List' } })],
      [['failed', S.fit, 0], ['failed', S.fit, 0], ['failed', S.fit, 0], ['done', null, 3]]);

    // no clear answer
    a = fake({ failPut: () => 'down' }); r = await go(a, [FIX1()]);
    check('no answer to the write, but it landed: read once more, done, one note', [brief(r), r.d.notes.length], [['done', null, 'GET GET PUT GET'], 1]);
    a = fake({ failPut: () => 500, noLand: true }); r = await go(a, [FIX1()]);
    check('a server error and it is not there yet: Check Asana, as it may still land', [brief(r), r.d.notes], [['failed', S.maybe, 'GET GET PUT GET'], []]);
    a = fake({ failPut: () => 'down', noLand: true }); r = await go(a, [FIX1()]);
    check('no answer and it is not there yet: the same', [brief(r), r.d.notes], [['failed', S.maybe, 'GET GET PUT GET'], []]);
    a = fake({ failPut: () => 'down', failGet: n => (n > 2 ? 'down' : null) }); r = await go(a, [FIX1()]);
    check('no answer twice: Check Asana', brief(r), ['failed', S.maybe, 'GET GET PUT GET']);
    a = fake({ emptyPut: true }); r = await go(a, [FIX1()]);
    check('an answer without the fields is read once more', brief(r), ['done', null, 'GET GET PUT GET']);
    a = fake({ noLand: true }); r = await go(a, [FIX1()]);
    check('an answer that still shows the old date: read once more, "did not save it"', brief(r), ['failed', S.unsaved, 'GET GET PUT GET']);
    a = fake({ failPut: () => 429, noLand: true }); r = await go(a, [FIX1()]);
    check('busy: two tries, then "busy"', brief(r), ['failed', S.busy, 'GET GET PUT GET PUT']);
    a = fake({ failGet: () => 404 }); r = await go(a, [FIX1()]);
    check('gone, refused, did not accept, away: each in its own words, nothing written', [brief(r), brief(await go(fake({ failGet: () => 403 }), [FIX1()])), brief(await go(fake({ failPut: () => 400, noLand: true }), [FIX1()])), brief(await go(fake({ failGet: () => 'down' }), [FIX1()]))],
      [['failed', S.gone, 'GET'], ['failed', S.refused, 'GET'], ['failed', S.no, 'GET GET PUT'], ['failed', S.away, 'GET']]);

    // the task and the listing
    const no = async (o, x, row) => { const y = fake(o), z = await go(y, [row || FIX1()], x); return [z.row.status, z.row.error, y.bodies.length]; };
    check('relinked, another market\'s project, "[Duplicate]", no such field, a field that is not a date, the market not on, a stranger\'s key: refused, nothing written',
      [await no({}, { prop: P7({ asana_gid: 't8' }) }), await no({ project: 'P-NJ' }), await no({ name: '1 Sample St [Duplicate]' }), await no({ missing: 'exclusiveExpiresOn' }), await no({ notDate: 'exclusiveExpiresOn' }), await no({}, { prop: P7({ market: 'NJ' }) }), await no({}, {}, fr({ price: { from: null, to: NEW } }))],
      [['failed', S.link, 0], ['failed', S.link, 0], ['failed', S.duplicate, 0], ['failed', S.field, 0], ['failed', S.field, 0], ['failed', S.dark, 0], ['failed', S.wrong, 0]]);
    { const h = home(ON), x = fake({ onPut: () => fs.unlinkSync(path.join(h, 'fix-write.json')) }), y = await go(x, [FIX1(), fr({ ccOn: { from: null, to: '2027-02-02' } }, { id: 'f2' })], { home: h });
      check('switched off between two rows: the second is left waiting', y.d.rows.map(q => q.status), ['done', 'waiting']); }

    // age and count
    const oldRow = () => fr(END('2026-12-20', NEW), { asked_at: ago(11) });
    check('eleven minutes old: failed, nothing sent, with the switch on and off', [brief(await go(fake(), [oldRow()])), brief(await go(fake(), [oldRow()], { json: null }))], [['failed', S.old, ''], ['failed', S.old, '']]);
    const day = '2026-12-21';
    r = await go(fake(), [FIX1()], { count: JSON.stringify({ day, n: 59 }) });
    check('the sixtieth write goes, and is counted', [r.row.status, JSON.parse(fs.readFileSync(path.join(r.h, 'fix-write-count.json'), 'utf8'))], ['done', { day, n: 60 }]);
    check('the sixty-first does not; a damaged count is the cap reached; yesterday\'s count starts again', [brief(await go(fake(), [FIX1()], { count: JSON.stringify({ day, n: 60 }) })), brief(await go(fake(), [FIX1()], { count: '{oops' })), (await go(fake(), [FIX1()], { count: '{"day":"2026-12-20","n":60}' })).row.status],
      [['failed', S.cap, 'GET'], ['failed', S.count, 'GET'], 'done']);
    { const h = home(ON); let n = null; const x = fake({ onPut: () => { n = JSON.parse(fs.readFileSync(path.join(h, 'fix-write-count.json'), 'utf8')).n; } }); await go(x, [FIX1()], { home: h });
      check('counted before the write is sent', n, 1); }

    { const got = [], onSent = q => got.push(q.id); await go(fake(), [FIX1()], { onSent }); await go(fake({ held: { exclusiveExpiresOn: '2027-09-09' } }), [fr(END('2026-12-20', NEW), { id: 'f2' })], { onSent });
      await go(fake({ held: { exclusiveExpiresOn: NEW } }), [fr(END('2026-12-20', NEW), { id: 'f3', status: 'working' })], { onSent });
      check('read back: a date that landed, one Asana holds something newer for, and one found there after a stop', got, ['f1', 'f2', 'f3']); }
    // the app stopped part-way
    { const looked = new Set(), x = fake({ held: { exclusiveExpiresOn: NEW } }), d = mkDb([fr(END('2026-12-20', NEW), { status: 'working' })]);
      await go(x, null, { db: d, looked }); await go(x, null, { db: d, looked });
      check('stopped after it landed: the first run marks it done, one note, no second write', [d.rows[0].status, d.notes.length, x.calls], ['done', 1, ['GET']]); }
    { const looked = new Set(), x = fake(), d = mkDb([fr(END('2026-12-20', NEW), { status: 'working' })]), seen = [];
      for (const m of [0, -1, -5, -9.5, -10]) { await go(x, null, { db: d, looked, at: ago(m) }); seen.push(d.rows[0].status + ' ' + x.calls.length); }
      check('stopped before it landed: asked about once at the start and once at ten minutes, never written again, then "Check Asana"', [seen, d.rows[0].error, d.notes], [['working 1', 'working 1', 'working 1', 'failed 2', 'failed 2'], S.unsure, []]); }
    { const d = mkDb([FIX1()]), up = d.update; let n = 0; d.update = async (t, m, p, o) => { if (p.status === 'done' && n++ === 0) throw new Error('database away'); return up(t, m, p, o); };
      const x = fake(), looked = new Set(); await go(x, null, { db: d, looked }); const mid = d.rows[0].status; await go(x, null, { db: d, looked });
      check('Asana has it but our row could not be marked: it is not called failed, and the next run marks it done', [mid, d.rows[0].status, x.bodies.length, d.notes.length], ['working', 'done', 1, 1]); }

    /* ---------- who asked: on the team, in that market, when it is sent and not only when it was pressed ---------- */
    {
      const ME = { name: 'Avery Sample', active: true, role: 'ops', market: 'NYC', markets: ['NYC'] }, ask = async (m, row) => {
        const x = fake(), d = mkDb([Object.assign(FIX1(), { asked_by: 'Avery Sample' }, row)]); d.members = m; await go(x, null, { db: d }); return [d.rows[0].status, d.rows[0].error || null, x.calls.length > 0]; };
      const NO = ['failed', FX.SAY.person, false], OK = ['done', null, true], who = o => [Object.assign({}, ME, o)];
      check('who asked: a date goes only while that person may still change this listing', [await ask(who()), await ask(who({ active: false })), await ask([]), await ask(who({ role: 'agent' })), await ask(who({ markets: ['NJ', 'FL'] })), await ask(who({ markets: [] })), await ask(who({ role: 'admin', market: null, markets: null })), await ask(who({ name: 'Someone Else' }))],
        [OK, NO, NO, NO, NO, OK, OK, NO]);
      check('who asked: the team can\'t be read: nothing is sent, and it waits for the next run', await ask(null), ['waiting', null, false]);
      check('who asked: the older fields ask the same, before anything of Asana\'s is read', await ask([], { field: 'zip', asana_field: '📍 Zip', value: '10003' }), NO);
      check('who asked: Facts and the agents card say why, and the 50 stop\'s own words too', [FX.failedText(FX.SAY.person), FX.failedText('that would tell 61 people at once, and the limit is 50'), FX.failedText('that would tell everyone')],
        ['Asana could not be updated: whoever asked can\'t change this listing now.', 'Asana could not be updated: that would tell 61 people at once, and the limit is 50.', 'Asana could not be updated: something went wrong. Tell Matt.']);
    }

    /* ---------- the six older fields: the same compare, by `seen` (0051), and the same fixed reasons ---------- */
    const CF = (name, type, v) => ({ gid: 'cf', name, resource_subtype: type, text_value: type === 'text' ? v : null, number_value: type === 'number' ? v : null, display_value: v === null ? null : String(v) });
    const six = async (field, cf, value, seen, o) => {
      o = o || {}; const puts = [], logged = [], F6 = { zip: '📍 Zip', lotSize: 'ℹ️ Acreage', agentIds: PPF };
      const d = mkDb([Object.assign({ id: 's1', status: 'waiting', property_id: 'p7', task_gid: 't7', field, asana_field: F6[field], value, asked_by: 'Avery Sample', asked_at: ago(600) }, seen === undefined ? {} : { seen })].concat(o.prev || []), P7(Object.assign('market' in o ? { market: o.market } : {}, o.prop)));
      const fetch = async (url, init) => { if (o.asked) o.asked.push(init.method); if (init.method === 'PUT') { puts.push(Object.values(JSON.parse(init.body).data.custom_fields)[0]); if (o.put === 'down') throw new Error('net'); if (o.put) return { ok: false, status: o.put }; } else if (o.get) return { ok: false, status: o.get }; return { ok: true, status: 200, json: async () => ({ data: { name: o.name, gid: 't7', memberships: (o.projects || []).map(g => ({ project: { gid: g } })), custom_fields: cf ? [cf] : [] } }) }; };
      await AW.writeWaiting({ db: d, cfg: { asanaToken: 'tok' }, fetch, home: home(null), now: AT, sleep: async () => {}, stageState: { at: 0 }, fixState: { at: 0 }, fixLooked: new Set(), log: m => logged.push(m), roster: ROS.roster, initials: ROS.initials });
      return [d.rows[0].status, d.rows[0].error || null, puts].concat(o.log ? [logged] : []);
    };
    const Z = v => CF('📍 Zip', 'text', v), ZN = v => CF('📍 Zip', 'number', v), PP = v => CF(PPF, 'text', v);
    check('six: nothing goes to a task marked [Duplicate]: a zip, the acreage, the agents', [await six('zip', Z(null), '10013', { v: null }, { name: '1 Sample St [Duplicate]' }), await six('lotSize', CF('ℹ️ Acreage', 'number', null), 2, { v: null }, { name: '1 Sample St [Duplicate]' }), await six('agentIds', PP(null), ['karen-conlon'], { v: null }, { name: '1 Sample St [Duplicate]' })], [1, 2, 3].map(() => ['failed', S.duplicate, []]));
    check('six: a zip changed in Asana after the edit is left alone', await six('zip', Z('10021'), '10013', { v: '10012' }), ['failed', S.changed, []]);
    check('six: a zip cleared in Asana after the edit is left alone', await six('zip', Z(null), '10013', { v: '10012' }), ['failed', S.changed, []]);
    check('six: a Point Person changed in Asana after the edit is left alone', await six('agentIds', PP('KC'), ['john-gasdaska', 'katie-cook'], { v: 'JG' }), ['failed', S.changed, []]);
    { const got = [], asked = [];
      for (const market of ['NJ', 'FL']) got.push(await six('agentIds', null, ['john-gasdaska'], { v: null }, { market, asked, log: true }));
      check('six: the agents of a New Jersey or Florida listing are done quietly: Asana is never called and nothing is logged', [got, asked], [Array(2).fill(['done', null, [], []]), []]);
      check('six: a listing with no market is asked about as before', (await six('agentIds', null, ['john-gasdaska'], undefined, { market: null, asked })).slice(0, 2).concat(asked), ['failed', S.field, 'GET']); }
    check('six: compared by the field\'s type: 0.5 is "0.50", 7760 is "07760"', [await six('lotSize', CF('ℹ️ Acreage', 'number', 0.5), 2, { v: '0.50' }), await six('zip', ZN(7760), '07761', { v: '07760' }), await six('zip', ZN(7760), '07760', { v: '10012' })], [['done', null, [2]], ['done', null, [7761]], ['done', null, []]]);
    check('six: as last seen, a blank still blank, and an old row with no `seen`: written', [await six('zip', Z('10012'), '10013', { v: '10012' }), await six('zip', Z(null), '10013', { v: null }), await six('zip', Z('10021'), '10013'), await six('zip', Z('10021'), '10013', null)], Array(4).fill(['done', null, ['10013']]));
    const prev = (value, min, by, field) => [{ id: 's0', status: 'done', property_id: 'p7', field: field || 'zip', value, asked_by: by || 'Avery Sample', done_at: ago(min) }];
    check('six: the same person\'s own save of the last hour is what they saw; another\'s, or an older one, is not', [await six('zip', Z('10013'), '10014', { v: '10012' }, { prev: prev('10013', 5) }), await six('zip', Z('10013'), '10014', { v: '10012' }, { prev: prev('10013', 5, 'Blake Sample') }), await six('zip', Z('10013'), '10014', { v: '10012' }, { prev: prev('10013', 61) })],
      [['done', null, ['10014']], ['failed', S.changed, []], ['failed', S.changed, []]]);
    check('six: their own zip from the Errors page within the hour counts too; a fix that did not touch the zip, or someone else\'s, does not',
      [await six('zip', Z('10013'), '10014', { v: '10012' }, { prev: prev({ zip: { from: '10012', to: '10013' } }, 5, null, 'fix') }), await six('zip', Z('10013'), '10014', { v: '10012' }, { prev: prev({ ccOn: { from: null, to: '2027-01-01' } }, 5, null, 'fix') }), await six('zip', Z('10013'), '10014', { v: '10012' }, { prev: prev({ zip: { from: '10012', to: '10013' } }, 5, 'Blake Sample', 'fix') })],
      [['done', null, ['10014']], ['failed', S.changed, []], ['failed', S.changed, []]]);
    // which project the task is in, for every market the sync reads listings from
    const SYNCED = require('../helper/config.js').DEFAULTS.asana.listings, MARKETS = Object.keys(SYNCED), at6 = (market, projects) => six('zip', Z(null), '10013', undefined, { market, projects });
    const OK6 = ['done', null, ['10013']], NO6 = ['failed', S.link, []];
    for (const m of MARKETS) {
      check('six: ' + m + ': in its own project, alone or with another market\'s or a private one, in none, or in one that isn\'t a listings project: written', [await at6(m, [SYNCED[m]]), await at6(m, MARKETS.map(k => SYNCED[k])), await at6(m, ['PRIVATE', SYNCED[m]]), await at6(m, []), await at6(m, ['PRIVATE'])], Array(5).fill(OK6));
      check('six: ' + m + ': only in another market\'s project: refused, nothing written', await Promise.all(MARKETS.filter(k => k !== m).map(k => at6(m, [SYNCED[k]]))), MARKETS.filter(k => k !== m).map(() => NO6));
    }
    check('six: relinked to another task since the edit, or unlinked: refused, and Asana is not written', [await six('zip', Z(null), '10013', undefined, { prop: { asana_gid: 't8' } }), await six('zip', Z(null), '10013', undefined, { prop: { asana_gid: null } }), await six('agentIds', PP('JG'), ['katie-cook'], undefined, { prop: { asana_gid: 't8' } })], [NO6, NO6, NO6]);
    check('six: a fact edited on an archived listing still goes, as it always has', await six('zip', Z(null), '10013', undefined, { prop: { stage: 'Archived' } }), OK6);
    check('six: a listing with no market, or one the sync has no project for, is written as before', [await at6(null, [SYNCED.NJ]), await at6('CT', [SYNCED.NJ])], [OK6, OK6]);
    check('six: agents as people: the text last seen in another shape is the same; already the same people is done; their own last save counts',
      [await six('agentIds', PP('JG / KC'), ['katie-cook'], { v: 'JG/KC' }), await six('agentIds', PP('JG/KC'), ['john-gasdaska', 'katie-cook'], { v: 'JG' }), await six('agentIds', PP('JG/KC'), ['katie-cook'], { v: 'JG' }, { prev: prev(['john-gasdaska', 'katie-cook'], 5, null, 'agentIds') })],
      [['done', null, ['KC']], ['done', null, []], ['done', null, ['KC']]]);
    check('six: every reason stored is one of the fixed sentences', [await six('zip', Z(null), '1', undefined, { get: 500 }), await six('zip', Z(null), '1', undefined, { put: 500 }), await six('zip', Z(null), '1', undefined, { put: 'down' }), await six('zip', Z(null), '1', undefined, { put: 400 }), await six('zip', Z(null), '1', undefined, { get: 404 }), await six('zip', Z(null), '1', undefined, { get: 403 }),
      await six('zip', null, '1'), await six('lotSize', CF('ℹ️ Acreage', 'number', null), 'about two'), await six('agentIds', PP(null), ['karen-conlon'])].map(x => x[1]), [S.away, S.maybe, S.maybe, S.no, S.gone, S.refused, S.field, S.number, S.initials]);
    check('six: the full reason goes to the log', (await six('lotSize', CF('ℹ️ Acreage', 'number', null), 'about two', undefined, { log: true }))[3], ['An edit to Asana failed (' + S.number + '): Asana\'s ℹ️ Acreage takes a number, not "about two"']);

    // the runner
    { const { asanaWritePoll } = require('../helper/runner.js'), look = async json => { const d = mkDb([FIX1()]); return asanaWritePoll({ asanaToken: 'tok', home: home(json) }, d)(); };
      check('the 15-second look sees a waiting fix row only while the switch is on', [await look(null), await look(ON)], [false, true]);
      check('a half-done fix row is not among the ones the runner puts back to waiting', AW.WORKSPACE_KEYS.indexOf('fix'), -1); }
  }

  /* ---------- a finished step ticked, and its tick taken back (0070) ---------- */
  {
    const S = require('../assets/js/asana-fix.js').STEP.SAY, T0 = '2026-12-28T17:00:00.000Z', FOLD = 'Create New Folder in Teams Files';
    let k = 0;
    // one row through the whole run. o: { task, subs, row, dev, prop, sw, put(world) → an answer, or throws, count, twice }
    const go = async o => {
      o = o || {}; k++;
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-step-')), folder = !!o.prop, clock = { t: Date.parse(T0) };
      fs.writeFileSync(path.join(dir, 'fix-write.json'), JSON.stringify(o.sw || { on: true, markets: ['NYC', 'NJ', 'FL'], steps: true })); if (o.count !== undefined) fs.writeFileSync(path.join(dir, 'step-write-count.json'), o.count);
      const row = Object.assign({ id: 's' + k, property_id: folder ? 'p1' : null, dev_project_id: folder ? null : 'd1', task_gid: '55', field: 'step', asana_field: 'Pour the slab', value: { done: true }, seen: null, asked_by: 'Matt', status: 'waiting', asked_at: '2026-12-28T16:59:50Z' }, o.row);
      const world = Object.assign({ gid: '55', name: folder ? FOLD : 'Pour the slab', completed: false, completed_at: null, completed_by: null, resource_subtype: 'default_task', num_subtasks: 0, parent: folder ? { gid: '900' } : null, memberships: folder ? [] : [{ project: { gid: '700' } }] }, o.task);
      const db = fakeDb([row], [Object.assign({ id: 'p1', market: 'NYC', asana_gid: '900' }, o.prop)]), sel = db.select, words = [], calls = [], team = o.members && (db.members = o.members), up = db.upsert;
      db.upsert = async (t, r, key) => { if (r[0].kind === 'step-write') { words.push(r[0].detail); return r; } return up(t, r, key); };
      db.rpc = async (f, a) => { asked.push(a.p_n); return { ok: true }; }; const asked = [];
      db.select = async (t, m, c, x) => (t === 'dev_projects' ? (o.dev === null ? [] : [Object.assign({ id: 'd1', market: 'NJ', archived_at: null, asana_project_gid: '700', schedule: { tasks: [{ gid: '55', parentGid: null }, { gid: '56', parentGid: '50' }] } }, o.dev)]) : sel(t, m, c, x));
      const land = done => Object.assign(world, { completed: done, completed_at: done ? new Date(clock.t + 400).toISOString() : null, completed_by: done ? { gid: 'me' } : null });
      const kept = [], update = db.update;
      db.update = async (t, m, p, v) => { if (t !== 'dev_projects') return update(t, m, p, v); if (o.keep) o.keep(kept.length); kept.push([p, v]); return [p]; };
      const fetch = async (url, init) => {
        const u = url.replace('https://app.asana.com/api/1.0', ''), body = init.body ? JSON.parse(init.body) : null; calls.push([init.method, u.split('?')[0], body]);
        const res = (data, status) => ({ ok: !status || status < 400, status: status || 200, headers: { get: () => null }, json: async () => ({ data }) });
        if (u === '/users/me' || u.startsWith('/users/me?')) return res({ gid: 'me' });
        if (/\/subtasks\?/.test(u)) return res(o.subs || []);
        if (/\/dependents\?/.test(u)) return o.after === null ? res(null, 400) : res(o.after || []);
        if (init.method !== 'GET') { if (o.put) return o.put({ world, land, res, clock }); land(body.data.completed); return res(JSON.parse(JSON.stringify(world))); }
        if (o.onRead && !/followers/.test(u)) o.onRead(world);
        if (o.gone) return res(null, 404);
        if (o.deaf && calls.some(c => c[0] === 'PUT')) throw new Error('no answer');
        return res(JSON.parse(JSON.stringify(world)));
      };
      const run = () => AW.writeWaiting({ db, cfg: { asanaToken: 't' }, fetch, sleep: async () => {}, home: dir, now: () => clock.t, stageState: { at: 0 }, stepState: { at: 0 }, fixState: { at: 0 }, log: () => {}, onSent: q => back.push(q.task_gid) });
      const back = [], out = await run(); if (o.twice) await run();
      return { row, world, calls, words, out, back, asked, kept, prop: db.rows && db.rows.properties && db.rows.properties[0], writes: calls.filter(c => c[0] === 'PUT').map(c => [c[1], c[2]]), n: (() => { try { return JSON.parse(fs.readFileSync(path.join(dir, 'step-write-count.json'), 'utf8')).n; } catch (e) { return null; } })() };
    };
    const said = r => [r.row.status, r.row.error, r.writes.length];
    let r = await go({ twice: true });
    check('step: a development\'s step is ticked: one write of `completed` and nothing else, once', [r.row.status, r.writes, r.n, r.row.seen], ['done', [['/tasks/55', { data: { completed: true } }]], 1, { completedAt: '2026-12-28T17:00:00.400Z' }]);
    check('step: the switch\'s word says its markets', r.words[0], 'on:NYC,NJ,FL');
    check('step: a tick is read back once, and so is one with no answer', [r.back, (await go({ put: () => { throw new Error('no answer'); } })).back], [['55'], ['55']]);
    r = await go({ prop: {} }); check('step: a listing\'s folder step', [r.row.status, r.writes.length], ['done', 1]);
    r = await go({ row: { task_gid: '56' }, task: { gid: '56', parent: { gid: '50' }, memberships: [] } }); check('step: one inside a phase, under the phase the schedule names', said(r), ['done', null, 1]);
    r = await go({ task: { completed: true, completed_at: 'x' } }); check('step: ticked already: done, nothing sent, nothing to take back', [said(r), r.row.seen, r.n], [['done', null, 0], null, null]);
    r = await go({ task: { num_subtasks: 2 }, subs: [{ completed: true }, { completed: true }] }); check('step: its smaller steps all done', said(r), ['done', null, 1]);

    const NO = [['a smaller step open', { task: { num_subtasks: 2 }, subs: [{ completed: true }, { completed: false }] }, S.open], ['its smaller steps not all read', { task: { num_subtasks: 2 }, subs: [{ completed: true }] }, S.open], ['an approval', { task: { resource_subtype: 'approval' } }, S.approval],
      ['moved out of the development\'s project', { task: { memberships: [{ project: { gid: '701' } }] } }, S.wrong], ['now under another step', { task: { parent: { gid: '50' } } }, S.wrong], ['under another phase', { row: { task_gid: '56' }, task: { gid: '56', parent: { gid: '51' } } }, S.wrong],
      ['not in the schedule', { row: { task_gid: '57' } }, S.wrong], ['an archived development', { dev: { archived_at: 'x' } }, S.wrong], ['no such development', { dev: null }, S.wrong], ['a step of another listing', { prop: { asana_gid: '901' } }, S.wrong], ['another step of the listing, that nobody asked for', { prop: {}, row: { asked_by: null } , task: { name: 'Take photos', followers: [] } }, S.wrong], ['a listing\'s step that is in a project too', { prop: {}, task: { name: 'Take photos', memberships: [{ project: { gid: '701' } }] } }, S.wrong],
      ['a listing\'s step put in a project just before', { prop: {}, task: { name: 'Take photos' }, onRead: w => { w.memberships = [{ project: { gid: '701' } }]; } }, S.wrong],
      ['the app\'s own folder tick, with a smaller step open', { prop: {}, row: { asked_by: null }, task: { num_subtasks: 2, followers: [] }, subs: [{ completed: true }, { completed: false }] }, S.open],
      ['both a listing and a development', { row: { property_id: 'p1' } }, S.wrong], ['no yes or no', { row: { value: { done: 'yes' } } }, S.wrong], ['a market the switch leaves out', { sw: { on: true, markets: ['NYC'], steps: true } }, S.dark], ['deleted in Asana', { gone: true }, S.gone],
      ['over ten minutes old', { row: { asked_at: '2026-12-28T16:49:00Z' } }, S.old], ['half-done for ten minutes', { row: { status: 'working', asked_at: '2026-12-28T16:49:00Z' } }, S.maybe], ['the day\'s two hundred are used', { count: '{"day":"2026-12-28","n":200}' }, S.cap], ['a damaged count', { count: 'oops' }, S.count]];
    for (const [what, o, why] of NO) check('step refused, nothing sent: ' + what, said(await go(o)), ['failed', why, 0]);
    { const up = [], put = [], d = { upsert: async (t, r) => { put.push(r[0].detail); }, update: async (t, m, p) => { up.push([t, m.kind, p.detail]); return []; } }, st = { at: 0 }, OFF = { on: false, markets: [] }, ONN = { on: true, markets: ['NJ'] }, at = m => new Date(Date.UTC(2026, 11, 28, 15, m));
      await AW.sayStepSwitch(d, OFF, at(0), st); await AW.sayStepSwitch(d, OFF, at(9), st); await AW.sayStepSwitch(d, ONN, at(18), st); await AW.sayStepSwitch(d, OFF, at(27), st);
      check('step: off is said once, only over a row that is there (an "on" from before a restart); on makes the row', [up, put], [[['sync_state', 'step-write', 'off'], ['sync_state', 'step-write', 'off']], ['on:NJ']]); }
    for (const sw of [{ on: true, markets: ['NJ'] }, { on: true, markets: ['NJ'], steps: 'true' }, { on: false, markets: ['NJ'], steps: true }]) { r = await go({ sw }); check('step: switched off: left waiting, Asana not asked ' + JSON.stringify(sw), [r.row.status, r.calls.length, r.words], ['waiting', 0, []]); }
    r = await go({ row: { status: 'working' } }); check('step: a half-done row is never sent again', [r.row.status, r.calls.length], ['working', 0]);

    { const R = [], row = { asked_by: 'Avery Sample' }; for (const markets of [['NJ'], ['NYC']]) { let sent = 0; const x = await go({ row, members: [{ name: 'Avery Sample', active: true, role: 'ops', markets }], put: q => { sent++; q.land(true); return q.res(JSON.parse(JSON.stringify(q.world))); } }); R.push([x.row.status, x.row.error || null, sent]); }
      check('who asked: a development\'s step is asked about in the development\'s market', R, [['done', null, 1], ['failed', require('../assets/js/asana-fix.js').SAY.person, 0]]); }
    { const at = async (n, busy) => { let gets = 0, left = busy, sent = 0; const x = await go({ subs: [], onRead: w => { if (++gets === n) Object.assign(w, { completed: true, completed_at: '2026-12-28T17:00:00.000Z', completed_by: { gid: 'james' } }); }, put: q => { sent++; if (left-- > 0) return q.res(null, 429); q.land(true); return q.res(JSON.parse(JSON.stringify(q.world))); } }); return [x.row.status, sent, x.row.seen, x.world.completed_by.gid]; };
      check('step: ticked by hand just before, or while Asana was busy: theirs stays, and it is not ours to take back', [await at(2, 0), await at(3, 1)], [['done', 0, null, 'james'], ['done', 1, null, 'james']]); }

    let drops = 3;
    // our own copy follows at once, on a paused or finished development too: its project is seldom read, so nothing else may put it right (P2-1)
    {
      const slab = o => Object.assign({ gid: '55', parentGid: null, name: 'Pour the slab', completed: false, completedAt: null, dueOn: '2026-12-20' }, o), frame = { gid: '57', parentGid: null, name: 'Framing', completed: false, completedAt: null, dueOn: '2027-01-10' };
      const dev = (o, s) => ({ status: 'dormant', version: 7, schedule: { tasks: [slab(s), frame], more: 1 }, overview: Object.assign({ units: 3 }, o) }), of = x => x.kept.map(([p, v]) => [p.schedule.tasks.map(t => [t.gid, t.completed, t.completedAt]), p.schedule.more, p.overview.units, p.overview.open.map(s => s.label), p.overview.steps, p.overview.lastDone, v]);
      const ON = [[['55', true, '2026-12-28T17:00:00.400Z'], ['57', false, null]], 1, 3, ['Framing'], { done: 1, total: 2 }, '2026-12-28', { version: 7 }];
      for (const status of ['active', 'dormant', 'finished']) { r = await go({ dev: Object.assign(dev(), { status }) }); check('our copy: a tick is on it at once, with what is counted from it (' + status + ')', [said(r), of(r)], [['done', null, 1], [ON]]); }
      check('our copy: it says when, so a read that began before it leaves it alone', Math.abs(Date.now() - Date.parse(r.kept[0][0].overview.askedAt)) < 60000, true);
      r = await go({ dev: dev(), task: { completed: true, completed_at: '2026-12-28T15:00:00.000Z' } }); check('our copy: done in Asana already, and our copy still said open: it is put right', [said(r), of(r)[0][0]], [['done', null, 0], [['55', true, null], ['57', false, null]]]);
      r = await go({ dev: dev({}, { completed: true, completedAt: '2026-12-28T16:00:00.000Z' }), row: { value: { done: false }, seen: { completedAt: '2026-12-28T16:00:00.000Z' } }, task: { completed: true, completed_at: '2026-12-28T16:00:00.000Z', completed_by: { gid: 'me' } } });
      check('our copy: an Undo opens it again there too', [said(r), of(r)[0][0], of(r)[0][4]], [['done', null, 1], [['55', false, null], ['57', false, null]], { done: 0, total: 2 }]);
      r = await go({ dev: dev(), keep: n => { if (drops-- > 0) throw new Error('cut off'); } }); check('our copy: three saves cut off, the fourth goes', [said(r), r.kept.length], [['done', null, 1], 1]);
      const clash = () => Object.assign(new Error('changed'), { name: 'ConflictError' });
      r = await go({ dev: dev(), keep: (() => { let n = 0; return () => { if (!n++) throw clash(); }; })() }); check('our copy: someone saved at the same moment: read again and put on theirs', [said(r), r.kept.length], [['done', null, 1], 1]);
      for (const [what, keep] of [['every time', () => { throw clash(); }], ['the database down', () => { throw new Error('down'); }]]) { r = await go({ dev: dev(), keep }); check('our copy: not kept (' + what + '): the tick is done all the same', [said(r), r.kept.length], [['done', null, 1], 0]); }
      for (const [what, put] of [['refused', ({ res }) => res(null, 403)], ['lost', ({ res }) => res(null, 500)]]) { r = await go({ dev: dev(), put }); check('our copy: a tick ' + what + ' changes nothing here', [r.row.status, r.kept.length], ['failed', 0]); }
      r = await go({ prop: {} }); check('our copy: a listing\'s folder step touches no development', r.kept.length, 0);
    }

    const undo = { row: { value: { done: false }, seen: { completedAt: '2026-12-28T16:00:00.000Z' } } }, mine = { completed: true, completed_at: '2026-12-28T16:00:00.000Z', completed_by: { gid: 'me' } };
    r = await go(Object.assign({ task: mine }, undo)); check('undo: the app\'s own tick comes off', [said(r), r.writes[0][1], r.world.completed], [['done', null, 1], { data: { completed: false } }, false]);
    r = await go(Object.assign({ task: Object.assign({}, mine, { completed_at: '2026-12-28T16:30:00.000Z' }) }, undo)); check('undo: unticked and ticked again by hand since: left', said(r), ['failed', S.hand, 0]);
    r = await go(Object.assign({ task: Object.assign({}, mine, { completed_by: { gid: 'james' } }) }, undo)); check('undo: ticked by somebody else: left', said(r), ['failed', S.hand, 0]);
    r = await go({ task: mine, row: { value: { done: false } } }); check('undo: with nothing kept to know the tick by: left', said(r), ['failed', S.hand, 0]);
    r = await go(undo); check('undo: off already: done, nothing sent', said(r), ['done', null, 0]);

    r = await go({ put: ({ land }) => { land(true); throw new Error('cut off'); } }); check('no answer, but it is there: done, and the tick is known as ours', [said(r), r.row.seen], [['done', null, 1], { completedAt: '2026-12-28T17:00:00.400Z' }]);
    r = await go({ put: ({ world, res }) => { Object.assign(world, { completed: true, completed_at: '2026-12-28T16:59:30.000Z' }); return res(null, 500); } }); check('no clear answer, and ticked at another moment: done, with no Undo', [said(r), r.row.seen], [['done', null, 1], null]);
    r = await go({ put: ({ res }) => res(null, 500) }); check('the answer lost and it is not there yet: it may have gone through, so look first', said(r), ['failed', S.maybe, 1]);
    r = await go({ put: ({ world, res }) => res(JSON.parse(JSON.stringify(world))) }); check('an answer that shows it still open: not saved', said(r), ['failed', S.unsaved, 1]);
    { const day = n => JSON.stringify({ day: '2026-12-28', n });
      check('the day\'s count: kept for a tick and for a lost answer, given back when nothing was written, not touched when it was done already', [(await go({ count: day(7) })).n, (await go({ count: day(7), put: () => { throw new Error('cut off'); } })).n, (await go({ count: day(7), put: ({ res }) => res(null, 403) })).n, (await go({ count: day(7), task: { completed: true, completed_at: 'x' } })).n], [8, 8, 7, 7]); }
    { const two = [{ followers: [{ gid: '1' }, { gid: '2' }] }, { followers: [{ gid: '3' }] }], many = n => [{ followers: Array.from({ length: n }, (_, i) => ({ gid: String(i) })) }], own = { prop: {}, row: { asked_by: null }, task: { followers: [{ gid: '9' }] } };
      r = await go(Object.assign({ after: two }, own)); check('the app\'s own tick: the people on the steps waiting on it count toward the hour', [said(r), r.asked], [['done', null, 1], [3]]);
      r = await go(Object.assign({ after: null }, own)); check('...and when they can\'t be read, it waits', [r.row.status, r.writes.length], ['waiting', 0]);
      r = await go({ prop: {}, task: { name: 'Take photos', followers: [{ gid: '9' }] }, after: null }); check('...a person\'s press still goes', said(r), ['done', null, 1]);
      r = await go({ prop: {}, task: { name: 'Take photos', followers: [{ gid: '9' }] }, after: many(51), count: '{"day":"2026-12-28","n":7}' }); check('a press that could tell 51: refused before anything is sent, and the day has it back', [r.row.status, r.writes.length, r.n], ['failed', 0, 7]); }
    // a step of the listing's own checklist, that a person asked for (0099)
    r = await go({ prop: {}, task: { name: 'Take photos' } }); check('a listing\'s step: ticked, one write of `completed`', [said(r), r.writes], [['done', null, 1], [['/tasks/55', { data: { completed: true } }]]]);
    r = await go({ prop: {}, task: { name: 'Activate Listing', num_subtasks: 2 }, subs: [{ completed: true }, { completed: false }] }); check('a listing\'s step with a smaller one open: ticked, the page said so first', said(r), ['done', null, 1]);
    r = await go({ prop: {}, task: { name: 'Take photos', parent: { gid: '900', name: '1 Test St - 1A [Duplicate]' } } }); check('a listing\'s step a person asked for, its task marked [Duplicate]: left', said(r), ['failed', S.duplicate, 0]);
    r = await go({ prop: {}, task: { name: 'Take photos', parent: { gid: '901' } } }); check('a listing\'s step that is under another task now: refused', said(r), ['failed', S.wrong, 0]);
    r = await go({ prop: {}, task: { parent: { gid: '900', name: '1 Test St - 1A [Duplicate]' } } }); check('the folder step of a listing whose task is marked [Duplicate]: left', said(r), ['failed', S.duplicate, 0]);
    r = await go({ deaf: true, put: () => { throw new Error('cut off'); } }); check('no answer at all: Check Asana', said(r), ['failed', S.maybe, 1]);
    r = await go({ put: ({ res }) => res(null, 403) }); check('refused outright', said(r), ['failed', S.refused, 1]);
    check('every reason starts small, ends without a full stop and names nothing of the insides', Object.values(S).filter(s => !/^([a-z]|Asana)/.test(s) || /\.$/.test(s) || /helper|\bDE\b|\brow\b|task gid/i.test(s)), []);

    // the folder step looked for (it only reads)
    const L = id => 'https://drive.google.com/drive/folders/' + id, look = async (subs, link) => { const seen = []; const a = await AW.findFolderStep(async (m, p) => { seen.push(m); return /subtasks/.test(p) ? subs : { custom_fields: [{ gid: 'f', name: '🛜 Google Drive Link', text_value: link }] }; }, { taskGid: '900', url: L('new1234567890') }); return [Object.keys(a)[0], a.step || null, seen.every(m => m === 'GET')]; };
    const st = (gid, done) => ({ gid, name: FOLD, completed: !!done }), LINK = L('new1234567890') + '?usp=sharing';
    check('folder step looked for: there', await look([{ gid: '1', name: 'Take photos' }, st('77')], LINK), ['step', { gid: '77', name: FOLD }, true]);
    check('...not there yet, done already, two of them, another folder\'s link, a blank link', [await look([{ gid: '1', name: 'Take photos' }], LINK), await look([st('77', true)], LINK), await look([st('77'), st('78')], LINK), await look([st('77')], L('old1234567890')), await look([st('77')], null)].map(x => x[0]), ['wait', 'no', 'no', 'no', 'no']);
  }

  /* ---------- stage 9: the folder step (writeFolderStep), with a fake call that fails on any comment ---------- */
  {
    const DF = '🛜 Google Drive Link', URL = 'https://drive.google.com/drive/folders/abc1234567890';
    const fake = o => {
      const calls = [];
      const call = async (method, p, body) => {
        calls.push([method, p.split('?')[0], body]);
        if (/\/stories/.test(p)) throw new Error('a comment was attempted');
        if (method === 'GET' && p === '/users/me') return { gid: 'me' };
        if (method === 'GET' && /\/subtasks/.test(p)) return o.noSub ? [] : [{ gid: 'sub1', name: 'Create New Folder in Teams Files', completed: !!o.subDone, assignee: o.subAssignee || null, followers: o.subFollowers || [] }];
        if (method === 'GET' && p.indexOf('/tasks/sub1') === 0) return { gid: 'sub1', assignee: o.subAssignee || null, followers: o.subFollowers || [] };
        if (method === 'GET') return { gid: 't1', assignee: o.parentAssignee || null, followers: o.parentFollowers || [], custom_fields: [{ gid: 'cfD', name: DF, resource_subtype: 'text', text_value: o.filled || '' }] };
        return {};
      };
      return { call, calls };
    };
    const puts = f => f.calls.filter(c => c[0] === 'PUT').map(c => [c[1], c[2]]);
    let f = fake({}), r = await AW.writeFolderStep(f.call, { taskGid: 't1', url: URL });
    check('folder step: a blank Drive Link is filled with the link', [r.wrote, puts(f)[0]], [true, ['/tasks/t1', { data: { custom_fields: { cfD: URL } } }]]);
    f = fake({ filled: 'https://old' }); r = await AW.writeFolderStep(f.call, { taskGid: 't1', url: URL });
    check('folder step: an already filled Drive Link is left alone', [r.wrote, puts(f).length], [false, 0]);
    { const named = (n, later) => { let gets = 0; const x = fake({}); return { f: x, call: async (m, p, b, u, again) => { const a = await x.call(m, p, b); if (m === 'GET') return Object.assign(a, { name: ++gets > 1 && later ? later : n }); if (again) await again(); return a; } }; };
      const a = named('1 Test St - 1A [Duplicate]'), q = await AW.writeFolderStep(a.call, { taskGid: 't1', url: URL });
      check('folder step: a task marked [Duplicate] keeps its Drive Link as it is', [q.wrote, puts(a.f).length, q.notes], [false, 0, ['The Asana task is marked as a duplicate, so its Drive Link was left as it is.']]);
      const b = named('1 Test St - 1A', '1 Test St - 1A [Duplicate]'); let n = 0; const z = await AW.writeFolderStep(async (m, p, bd, u, again) => { if (m === 'PUT') { await again(); n++; return {}; } return b.call(m, p, bd); }, { taskGid: 't1', url: URL });
      check('folder step: marked just before the link is sent: not sent, and it says why', [z.wrote, n, z.notes], [false, 0, ['The Asana task is marked as a duplicate, so its Drive Link was left as it is.']]); }
    // a fresh folder (D166): the field that holds the old folder's id is written over; any other value is left
    const OLD = 'https://drive.google.com/drive/folders/old1234567890';
    for (const [what, filled, replaces, wrote] of [['blank', '', OLD, true], ['the old folder', OLD, OLD, true], ['the old folder, another shape of link', 'https://drive.google.com/open?id=old1234567890', OLD, true], ['a longer id that starts the same', OLD + 'x', OLD, false], ['another folder', 'https://drive.google.com/drive/folders/zzz1234567890', OLD, false], ['words', 'see Teams', 'not a link', false]]) {
      f = fake({ filled }); r = await AW.writeFolderStep(f.call, { taskGid: 't1', url: URL, replaces });
      check('folder step, replaces: the field holds ' + what, [r.wrote, puts(f).length], [wrote, wrote ? 1 : 0]);
    }
    { const o = {}, x = fake(o), q = await AW.writeFolderStep(async (m, p, b, u, again) => { if (m === 'PUT') { o.filled = 'https://theirs'; await again(); } return x.call(m, p, b); }, { taskGid: 't1', url: URL });
      check('folder step: a link a teammate put in just before the write stays', [q.wrote, q.notes, x.calls.filter(c => c[0] === 'PUT').length], [false, ['Asana\'s Drive Link was filled meanwhile; left as it is.'], 0]); }
    f = fake({}); r = await AW.writeFolderStep(f.call, { taskGid: 't1', url: null });
    check('folder step: no link yet, the field is not written', [r.wrote, puts(f).length], [false, 0]);
    check('folder step: no task gid, nothing is called', [await AW.writeFolderStep(f.call, { url: URL }), f.calls.length], [null, 1]);
    check('folder step: no call ever posts a comment (the fake throws on /stories)', [].concat(f.calls).some(c => /stories/.test(c[1])), false);
    check('folderCaller: none without a token', [AW.folderCaller({}), typeof AW.folderCaller({ asanaToken: 't' })], [null, 'function']);
    check('the queue\'s FIELDS list is unchanged (the Drive Link is written outside it on purpose)', AW.FIELDS.includes(DF), false);
  }

  /* ---------- a new listing's Asana task (R6 part 2): the creator, against a faked Asana ---------- */
  {
    const MAPJ = require('../assets/js/asana-map.js');
    const PRJ = 'PRJ-1', person = ROS.initials.JG, INITIALS = MAPJ.pointPersonOf([person], ROS.initials, ROS.roster, '');
    const opts = (id, names) => names.map((n, i) => ({ gid: id + i, name: n, enabled: true }));
    const FIELDS = () => [
      { gid: 'fS', name: 'Listing Status', resource_subtype: 'enum', enum_options: opts('s', ['Active', 'In Prep to List', 'Sold']) },
      { gid: 'fD', name: 'Deal Side', resource_subtype: 'enum', enum_options: opts('d', ['List Side', 'Direct', 'Buy Side', 'Landlord', 'Tenant']) },
      { gid: 'fR', name: 'Sale/Rent', resource_subtype: 'enum', enum_options: opts('r', ['For Sale', 'For Rent', 'For Sale or Rent', 'Other']) },
      { gid: 'fT', name: '📍 State', resource_subtype: 'enum', enum_options: opts('t', ['New York', 'New Jersey', 'Florida', 'Colorado', 'Multiple']) },
      { gid: 'fC', name: '📍 City/Hood', resource_subtype: 'enum', enum_options: opts('c', ['Red Bank', 'Midtown']) },
      { gid: 'fL', name: '🛜 Google Drive Link', resource_subtype: 'text' },
      { gid: 'fP', name: PPF, resource_subtype: 'text' }];
    const SECTIONS = [{ gid: 'sec0', name: 'Active' }, { gid: 'secL', name: 'Leads' }, { gid: 'sec1', name: '🟡  In Prep to List' }];
    const REQ = (x) => Object.assign({ id: 'q1', market: 'NYC', type: 'resale', address: '1 Test St', unit: '4A', town: null, point_person: person, asked_at: '2026-12-20T15:00:00Z' }, x || {});
    /* a made-up Asana: the project's fields and sections, a post that makes task g-new, and a failure to ask for */
    const asana = o => {
      o = o || {}; const calls = [], fields = o.fields || FIELDS();
      const call = async (method, p, body, until) => {
        calls.push([method, p.replace(/\?.*/, ''), body || null, until]);
        if (o.onCall) await o.onCall(method, p);
        if (until !== undefined && Date.now() > until) throw Object.assign(new Error('Asana was slow'), { slow: true });   // as asanaCall does
        if (/custom_field_settings/.test(p)) { if (o.failSettings) throw o.failSettings; return fields.map(f => ({ custom_field: f })); }
        if (/\/sections/.test(p)) return o.sections || SECTIONS;
        if (method === 'POST') { if (o.failPost) throw o.failPost; return o.postData === undefined ? { gid: 'g-new' } : o.postData; }
        return {};
      };
      return { call, calls, posts: () => calls.filter(c => c[0] === 'POST') };
    };
    const countFile = () => path.join(fs.mkdtempSync(path.join(HOME, 'cnt-')), 'start-listing-count.json');
    const hooks = (steps, extra) => Object.assign({ onSending: async () => { steps.push('sending'); }, onCreated: async g => { steps.push('created ' + g); }, onReset: async () => { steps.push('reset'); }, log: () => {} }, extra || {});
    const go = (a, o) => AW.createListingTask(a.call, Object.assign({ req: REQ(), project: PRJ, countFile: countFile(), dailyCap: 10, initials: ROS.initials, roster: ROS.roster }, o)).then(v => ['ok', v], e => ['stop', e.message]);
    const todayCount = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')).n; } catch (e) { return 0; } };

    check('creator: the point person here is initials text', INITIALS, 'JG');
    const steps = [], a1 = asana(), cf1 = countFile();
    const r1 = await go(a1, hooks(steps, { countFile: cf1 }));
    check('creator: one task is made; the step goes to sending before it and the task is saved after', [r1, steps], [['ok', { gid: 'g-new', sentLink: false }], ['sending', 'created g-new']]);
    check('creator: the two project reads, Leads and In Prep to List looked at, then one post, and nothing else', a1.calls.map(c => c[0] + ' ' + c[1]), ['GET /projects/PRJ-1/custom_field_settings', 'GET /projects/PRJ-1/sections', 'GET /sections/secL/tasks', 'GET /sections/sec1/tasks', 'POST /tasks']);
    check('creator: the post names the task as the folder is named, puts it in the project\'s In Prep to List section with that status, and sends only the sale fields',
      a1.posts()[0][2], { data: { name: '1 Test St - 4A', projects: ['PRJ-1'], memberships: [{ project: 'PRJ-1', section: 'sec1' }], custom_fields: { fS: 's1', fD: 'd0', fR: 'r0', fT: 't0', fP: 'JG' } } });
    check('creator: no assignee, follower, note, comment or subtask is ever sent', /assignee|followers|notes|html_notes|subtasks|stories/.test(JSON.stringify(a1.posts()[0][2])), false);
    check('creator: the count is added before the post (the post sees it already added) and is one for one task', [todayCount(cf1)], [1]);
    let seenAtPost = null; const cf2 = countFile();
    await go(asana({ onCall: async (m) => { if (m === 'POST') seenAtPost = todayCount(cf2); } }), hooks([], { countFile: cf2 }));
    check('creator: the count file already says one when the post is made', seenAtPost, 1);
    const rental = asana(); await go(rental, hooks([], { req: REQ({ type: 'rental', unit: '', town: 'Red Bank', market: 'NJ' }) }));
    check('creator: a rental is "(Rental)", Landlord and For Rent; the market\'s full name is the State; a town Asana has is the City/Hood',
      rental.posts()[0][2].data, { name: '1 Test St (Rental)', projects: ['PRJ-1'], memberships: [{ project: 'PRJ-1', section: 'sec1' }], custom_fields: { fS: 's1', fD: 'd3', fR: 'r1', fT: 't1', fC: 'c0' } });
    const odd = asana(); await go(odd, hooks([], { req: REQ({ town: 'Nowhere' }) }));
    check('creator: a town Asana has no choice for is left out (never created)', Object.keys(odd.posts()[0][2].data.custom_fields).indexOf('fC'), -1);
    const njOdd = asana(), nj = await go(njOdd, hooks([], { req: REQ({ market: 'NJ', unit: '', town: 'Nowhere' }) }));
    check('creator: in New Jersey and Florida the answer names a town Asana has no choice for', [nj[1].townLeftOut, rental.posts().length, 'fC' in njOdd.posts()[0][2].data.custom_fields], ['Nowhere', 1, false]);
    const noPP = asana({ fields: FIELDS().filter(f => f.name !== PPF) }), np = await go(noPP, hooks([]));
    check('creator: New York with no Point Person field: one task, made without it, and it says who was left out', [np, noPP.posts().length, 'fP' in noPP.posts()[0][2].data.custom_fields], [['ok', { gid: 'g-new', sentLink: false, pointLeftOut: person }], 1, false]);
    // New Jersey's and Florida's projects have no such field: the task is made without it, by nobody else's name (no assignee), and the person must still be ours
    for (const m of ['NJ', 'FL']) {
      const a = asana({ fields: FIELDS().filter(f => f.name !== PPF) }), r = await go(a, hooks([], { req: REQ({ market: m, unit: '', town: 'Red Bank' }) })), sent = (a.posts()[0] || [])[2];
      check('creator: ' + m + ' has no Point Person field: the task is made without it, and with no assignee', [r[0], a.posts().length, sent && Object.keys(sent.data.custom_fields), /assignee/.test(JSON.stringify(sent))], ['ok', 1, ['fS', 'fD', 'fR', 'fT', 'fC'], false]);
      const b = asana({ fields: FIELDS().filter(f => f.name !== PPF) }), no = await go(b, hooks([], { req: REQ({ market: m, unit: '', town: 'Red Bank', point_person: 'not-on-the-roster' }) }));
      check('creator: ' + m + ': a point person who is not on the roster still stops it, with nothing posted', [no, b.posts().length], [['stop', 'The point person is not on the roster. Nothing was made.'], 0]);
      const c = asana({ fields: FIELDS().filter(f => f.name !== PPF && f.name !== 'Deal Side') }), gap = await go(c, hooks([], { req: REQ({ market: m, unit: '', town: 'Red Bank' }) }));
      check('creator: ' + m + ': any other missing field still stops it', [gap, c.posts().length], [['stop', 'The Asana listings project has no Deal Side field. Nothing was made. Ask Matt.'], 0]);
    }
    const withLink = asana(); const rl = await go(withLink, hooks([], { driveLink: 'https://drive.example/f/1' }));
    check('creator: the Drive link goes in the create call only when it is handed in, and then says so', [withLink.posts()[0][2].data.custom_fields.fL, rl[1].sentLink, a1.posts()[0][2].data.custom_fields.fL], ['https://drive.example/f/1', true, undefined]);
    // the name must read as the address by the sync's own rule
    const bad = asana(); const rb = await go(bad, hooks([], { req: REQ({ address: 'Test St' }) }));
    check('creator: a name that does not read as an address with a street number sends nothing', [rb, bad.posts().length], [['stop', AW.START_SAY.nameBad], 0]);

    // each field's choice is found by exact name: none, two or a disabled one fails naming the field, nothing is guessed
    const without = n => FIELDS().filter(f => f.name !== n), twice = () => { const f = FIELDS(); f[3].enum_options.push({ gid: 'dup', name: 'new york', enabled: true }); return f; };
    const off = () => { const f = FIELDS(); f[0].enum_options[1].enabled = false; return f; }, noOpt = () => { const f = FIELDS(); f[1].enum_options = f[1].enum_options.filter(o => o.name !== 'List Side'); return f; };
    const notText = () => { const f = FIELDS(); f[6].resource_subtype = 'enum'; return f; };
    const fails = async (fields, name) => { const a = asana({ fields }); const r = await go(a, hooks([])); return [r[0], r[0] === 'stop' && r[1].indexOf(name) !== -1 && /Nothing was made/.test(r[1]), a.posts().length]; };
    check('creator: a missing field, a choice Asana has twice, switched off or not at all: each fails naming the field, nothing is posted',
      [await fails(without('Deal Side'), 'Deal Side'), await fails(twice(), '📍 State'), await fails(off(), 'Listing Status'), await fails(noOpt(), 'Deal Side')],
      [['stop', true, 0], ['stop', true, 0], ['stop', true, 0], ['stop', true, 0]]);
    const nt = asana({ fields: notText() }), rnt = await go(nt, hooks([]));
    check('creator: a point person field that is no longer text is left out, not guessed at', [rnt[1].pointLeftOut, nt.posts().length, 'fP' in nt.posts()[0][2].data.custom_fields], [person, 1, false]);
    const oneSec = await go(asana({ sections: [{ gid: 'x', name: 'Active' }] }), hooks([])), twoSec = await go(asana({ sections: SECTIONS.concat([{ gid: 'y', name: 'in prep to list' }]) }), hooks([]));
    check('creator: a missing section, or two of it, fails and posts nothing', [oneSec, twoSec[0]], [['stop', 'The Asana listings project has no single "In Prep to List" section. Nothing was made. Ask Matt.'], 'stop']);
    const nobody = await go(asana(), hooks([], { req: REQ({ point_person: 'not-on-the-roster' }) }));
    check('creator: a point person the roster cannot place fails and posts nothing', nobody[0], 'stop');

    // failures: a refusal puts the request back and gives the count back; anything else keeps sending and never posts again
    const S = AW.START_SAY, st4 = e => Object.assign(new Error('Asana answered ' + e), { status: e });
    for (const [what, err, resets, say] of [['a 400', st4(400), true, S.refused], ['a 403', st4(403), true, S.refused], ['a 429', Object.assign(new Error('busy'), { status: 429 }), true, S.busy],
      ['a 408', st4(408), false, S.maybe], ['a 418', st4(418), false, S.maybe], ['a 409', st4(409), true, S.refused], ['a 422', st4(422), true, S.refused],
      ['a 500 (it carries a status)', st4(500), false, S.maybe], ['a 503', st4(503), false, S.maybe], ['no answer (no status)', new Error('Asana couldn\'t be reached'), false, S.maybe], ['a slow call', Object.assign(new Error('Asana was slow'), { slow: true }), false, S.maybe]]) {
      const sp = [], a = asana({ failPost: err }), cf = countFile(), r = await go(a, hooks(sp, { countFile: cf }));
      check('creator: ' + what + ': ' + (resets ? 'the request goes back to no step and the count is given back' : 'it stays at sending, the count stays, and it is never run again'),
        [r, sp, todayCount(cf), a.posts().length], [['stop', say], resets ? ['sending', 'reset'] : ['sending'], resets ? 0 : 1, /40[03]/.test(what) ? 2 : 1]);   // a 400 or 403 is asked once more without the Point Person, then stops
    }
    // the same home's task made by hand after the first look: right before the post, while Asana was busy, or before the second post without its person
    for (const [what, at, refuse, sends] of [['right before the post', 2, [], 0], ['while Asana was busy', 3, [429], 1], ['before the post without the point person', 3, [400], 1]]) {
      let looks = 0, n = 0; const sp = [], cf = countFile(), task = { gid: 'hand', name: '1 Test St - 4A', completed: false, custom_fields: [{ name: 'Deal Side', display_value: 'List Side' }, { name: 'Sale/Rent', display_value: 'For Sale' }] };
      const ans = (data, status) => ({ ok: !status, status: status || 200, headers: { get: () => null }, json: async () => ({ data }) });
      const call = AW.asanaCall({ token: 'tok', tries: 2, sleep: async () => {}, fetch: async (url, init) => {
        if (/custom_field_settings/.test(url)) return ans(FIELDS().map(f => ({ custom_field: f })));
        if (/\/projects\/[^/]+\/sections/.test(url)) return ans(SECTIONS);
        if (/\/sections\/secL\/tasks/.test(url)) return ans([]);
        if (/\/sections\/sec1\/tasks/.test(url)) return ans(++looks >= at ? [task] : []);
        if (init.method === 'POST') { const no = refuse[n++]; return no ? ans(null, no) : ans({ gid: 'g-new' }); }
        throw new Error('a call it may not make: ' + url); } });
      check('creator: made by hand ' + what + ': no second task, the count given back, and the step put back', [await go({ call }, hooks(sp, { countFile: cf })), n, sp, todayCount(cf)], [['stop', S.justMade], sends, ['sending', 'reset'], 0]); }
    for (const left of ['Leads', 'In Prep to List']) { const a = asana({ sections: [{ gid: 'x', name: left === 'Leads' ? 'Leads' : 'In Prep to List' }] }); check('creator: with only ' + left + ' to look in, nothing is sent', [(await go(a, hooks([])))[0], a.posts().length], ['stop', 0]); }
    { const a = asana({ sections: [{ gid: 'sec1', name: 'In Prep to List' }, { gid: 'secX', name: 'New leads' }] }); check('creator: Leads renamed in Asana: said, and nothing is sent', [await go(a, hooks([])), a.posts().length], [['stop', S.noSection], 0]); }
    // Asana refuses the Point Person alone (2027's first real pitch must not fail over one field): the task is made without it, once
    for (const status of [400, 403]) for (const pitch of [false, true]) {
      const F = pitch ? FIELDS().map(f => (f.gid === 'fS' ? Object.assign({}, f, { enum_options: opts('s', ['Active', 'In Prep to List', 'Sold', 'Lead']) }) : f)) : FIELDS(), made = [], sp = [], cf = countFile();
      const a = asana({ fields: F, sections: SECTIONS }), call = async (m, p, body, until) => { const r = await a.call(m, p, body, until); if (m === 'POST') { if ('fP' in body.data.custom_fields) throw st4(status); made.push(body.data); } return r; };
      const told = [], r = await go({ call }, hooks(sp, { countFile: cf, req: REQ({ pitch }), onCreated: async (g, x) => { sp.push('created ' + g); told.push(x); } })), first = a.posts()[0][2].data, rest = Object.assign({}, first.custom_fields); delete rest.fP;
      check('creator: a ' + status + ' for the Point Person, ' + (pitch ? 'a pitch' : 'a listing') + ': one task, everything else the same, counted once, and the person left out is named and saved',
        [r, made.length, made[0], a.posts().length, sp, told, todayCount(cf)], [['ok', { gid: 'g-new', sentLink: false, pointLeftOut: person }], 1, Object.assign({}, first, { custom_fields: rest }), 2, ['sending', 'created g-new'], [{ pointLeftOut: person }], 1]);
    }
    // the second ask gets no answer: the task may be there, so it stays at sending like any other
    { let n = 0; const sp = [], a = asana(), call = async (m, p, body, until) => { if (m === 'POST') { n++; throw n === 1 ? st4(400) : st4(503); } return a.call(m, p, body, until); }, cf = countFile();
      check('creator: refused, then no answer without the Point Person: may have been made, and never sent a third time', [await go({ call }, hooks(sp, { countFile: cf })), n, sp, todayCount(cf)], [['stop', S.maybe], 2, ['sending'], 1]); }
    const notSaved = [], aN = asana(), rN = await go(aN, hooks(notSaved, { onCreated: async () => { throw new Error('database away'); } }));
    check('creator: the task made but not saved on its request: it says it may have been made, never resets, and never posts again', [rN, notSaved, aN.posts().length], [['stop', S.maybe], ['sending'], 1]);
    const noGid = await go(asana({ postData: {} }), hooks([]));
    check('creator: an answer with no task id is "may have been made"', noGid, ['stop', S.maybe]);
    for (const [what, e, say] of [['404 on a project read', st4(404), S.noProject], ['a slow read', Object.assign(new Error('x'), { slow: true }), S.slow], ['an unreachable read', new Error('Asana couldn\'t be reached'), S.away]]) {
      const sp = [], a = asana({ failSettings: e }), cf = countFile(), r = await go(a, hooks(sp, { countFile: cf }));
      check('creator: ' + what + ' says so in its own words and makes nothing (no step, no count, no post)', [r, sp, todayCount(cf), a.posts().length], [['stop', say], [], 0, 0]);
    }
    const noProj = await go(asana(), hooks([], { project: null }));
    check('creator: no project for the market makes nothing', noProj[0], 'stop');
    // the daily cap
    const cfc = countFile(); fs.writeFileSync(cfc, JSON.stringify({ day: require('../helper/fub/counts.js').nyDay(new Date()), n: 10 }));
    const aC = asana(), rC = await go(aC, hooks([], { countFile: cfc }));
    check('creator: at the daily cap of ten nothing is sent', [rC, aC.posts().length, todayCount(cfc)], [['stop', 'Ten listings and pitches were started today. Ask Matt.'], 0, 10]);
    // a count file that is there but cannot be read counts as the cap reached; a missing one is zero
    const cfd = countFile(); fs.writeFileSync(cfd, '{not json');
    const aD = asana(), rD = await go(aD, hooks([], { countFile: cfd }));
    check('creator: a damaged count file fails closed in plain words, and nothing is sent', [rD, aD.posts().length, fs.readFileSync(cfd, 'utf8')], [['stop', AW.START_SAY.countBad], 0, '{not json']);
    const cfu = countFile(); fs.mkdirSync(cfu); const aU = asana(), rU = await go(aU, hooks([], { countFile: cfu }));
    check('creator: a count file that cannot be read at all (it is a folder) fails closed too', [rU, aU.posts().length], [['stop', AW.START_SAY.countBad], 0]);
    const cfm = countFile(), aM = asana(), rM = await go(aM, hooks([], { countFile: cfm }));
    check('creator: a missing count file is zero: one post and a count of one', [rM[0], aM.posts().length, todayCount(cfm)], ['ok', 1, 1]);
    const cf1b = countFile(); fs.writeFileSync(cf1b, JSON.stringify({ day: '2020-01-01', n: 10 }));
    check('creator: yesterday\'s count is a new day', (await go(asana(), hooks([], { countFile: cf1b })))[0], 'ok');
    const cfp = countFile(), p1 = await go(asana(), hooks([], { countFile: cfp, dailyCap: 1 })), p2 = await go(asana(), hooks([], { countFile: cfp, dailyCap: 1 }));
    check('creator: a cap of one (the proof\'s) lets one through and stops the second', [p1[0], p2], ['ok', ['stop', 'A listing was already started today. Ask Matt.']]);
    /* a pitch (0072): one task in Leads, with its day when it is known */
    {
      const F = () => FIELDS().map(f => f.gid === 'fS' ? Object.assign({}, f, { enum_options: opts('s', ['Active', 'In Prep to List', 'Sold', 'Lead']) }) : f).concat([{ gid: 'fY', name: '🗓️ Pitch', resource_subtype: 'date' }]);
      const SX = [{ gid: 'secL', name: '👋 Leads' }].concat(SECTIONS.filter(x => x.gid !== 'secL')), world = o => asana(Object.assign({ fields: F(), sections: SX }, o)), PIT = x => REQ(Object.assign({ pitch: true, pitch_on: '2027-01-05' }, x));
      const a = world(), r = await go(a, hooks([], { req: PIT() }));
      check('pitch: New York: the task is in Leads, Lead, with its day and its point person, and nothing else', [r, a.posts()[0][2]], [['ok', { gid: 'g-new', sentLink: false }],
        { data: { name: '1 Test St - 4A', projects: ['PRJ-1'], memberships: [{ project: 'PRJ-1', section: 'secL' }], custom_fields: { fS: 's3', fY: { date: '2027-01-05' }, fD: 'd0', fR: 'r0', fT: 't0', fP: 'JG' } } }]);
      check('pitch: it looks in Leads and In Prep to List, then posts once', a.calls.map(c => c[0] + ' ' + c[1]).slice(2), ['GET /sections/secL/tasks', 'GET /sections/sec1/tasks', 'POST /tasks']);
      for (const d of ['0027-01-05', '2206-01-05']) { const w = world(), r0 = await go(w, hooks([], { req: PIT({ pitch_on: d }) })); check('pitch: a year that can\'t be right (' + d + ') makes no task', [r0, w.posts().length], [['stop', AW.START_SAY.year], 0]); }
      const noDay = world(); await go(noDay, hooks([], { req: PIT({ pitch_on: null, type: 'rental' }) }));
      check('pitch: with no day the field is left alone; a rental is Landlord, For Rent', noDay.posts()[0][2].data.custom_fields, { fS: 's3', fD: 'd3', fR: 'r1', fT: 't0', fP: 'JG' });
      for (const [m, st] of [['NJ', 't1'], ['FL', 't2']]) {
        const w = world({ fields: F().filter(f => f.name !== PPF) }); await go(w, hooks([], { req: PIT({ market: m, unit: '', town: 'Red Bank' }) }));
        check('pitch: ' + m + ': its State and town, with no Point Person field and no assignee', w.posts()[0][2].data, { name: '1 Test St', projects: ['PRJ-1'], memberships: [{ project: 'PRJ-1', section: 'secL' }], custom_fields: { fS: 's3', fY: { date: '2027-01-05' }, fD: 'd0', fR: 'r0', fT: st, fC: 'c0' } });
      }
      const stops = [];
      for (const o of [{ sections: SECTIONS.filter(x => x.gid !== 'secL') }, { sections: SX.concat([{ gid: 'secL2', name: 'Leads' }]) }, { fields: F().map(f => f.gid === 'fS' ? Object.assign({}, f, { enum_options: f.enum_options.map(x => x.name === 'Lead' ? Object.assign({}, x, { enabled: false }) : x) }) : f) }, { fields: F().filter(f => f.gid !== 'fY') }, { fields: F().map(f => f.gid === 'fY' ? Object.assign({}, f, { resource_subtype: 'text' }) : f) }]) {
        const w = world(o), x = await go(w, hooks([], { req: PIT() })); stops.push([x[0], /Nothing was made/.test(x[1]), w.posts().length]);
      }
      check('pitch: no Leads section, two of them, Lead switched off, no Pitch field, or one that is no date: it stops, and nothing is made', stops, Array(5).fill(['stop', true, 0]));
    }
    // the live look knows two towns apart, and never calls a task with no Deal Side a pitch
    {
      const cf = (side, sr, town) => [{ name: 'Deal Side', display_value: side }, { name: 'Sale/Rent', display_value: sr }, { name: '📍 City/Hood', display_value: town }], F = () => FIELDS().map(f => f.gid === 'fS' ? Object.assign({}, f, { enum_options: opts('s', ['Active', 'In Prep to List', 'Sold', 'Lead']) }) : f);
      const look = async (sec, tasks, x) => { const a = asana({ fields: F().filter(f => (x || {}).market === undefined || f.name !== PPF), sections: [{ gid: 'secL', name: 'Leads' }, { gid: 'sec1', name: 'In Prep to List' }] });
        const call = async (m, p, b, u) => { const r = await a.call(m, p, b, u); return /^\/sections\/[^/]+\/tasks/.test(p) ? (p.indexOf(sec) !== -1 ? tasks : []) : r; };
        const r = await go({ call }, hooks([], { req: REQ(x) })); return [r[0] === 'ok' ? r[1].gid : r[1], a.posts().length]; };
      const elm = town => [{ gid: 'e1', name: '12 Elm St', completed: false, custom_fields: cf('List Side', 'For Sale', town) }], NJ = p => ({ market: 'NJ', address: '12 Elm St', unit: '', town: 'Red Bank', pitch: p });
      check('creator: the same street in another town is another home, in either section, for a pitch or a listing', [await look('sec1', elm('Wall'), NJ(false)), await look('secL', elm('Wall'), NJ(true)), await look('secL', elm('Wall'), NJ(false)), await look('sec1', elm('Wall'), NJ(true))], Array(4).fill(['g-new', 1]));
      check('creator: in the same town, or with Asana\'s town blank, it is still found', [await look('sec1', elm('Red Bank'), NJ(false)), await look('secL', elm('Red Bank'), NJ(false)), (await look('sec1', elm(null), NJ(false)))[1]], [['e1', 0], [S.pitch, 0], 0]);
      check('creator: a lead with no Deal Side is said to be unclear, not called a pitch', await look('secL', [{ gid: 'b1', name: '1 Test St - 4A', completed: false, custom_fields: cf(null, null, null) }]), [S.unclear, 0]);
    }
    // budgets
    const aSlow = asana({ onCall: () => new Promise(r => setTimeout(r, 30)) });
    const rS = await go(aSlow, hooks([], { budgetMs: 1 }));
    check('creator: past its budget a project read is "Asana was slow" and nothing is sent', [rS[0] === 'stop' ? rS[1] : rS, aSlow.posts().length], [S.slow, 0]);
    check('creator: each project read is given the budget\'s end, so a wait never outlasts it', typeof aSlow.calls[0][3], 'number');
    check('creator: the caller is the two-ask one, none without a token', [AW.creatorCaller({}), typeof AW.creatorCaller({ asanaToken: 't' })], [null, 'function']);
    check('creator: every sentence it can show is plain: no helper, no code, no DE, no gid', Object.keys(S).filter(k => /helper|\bDE\b|gid|\bM\d+\b/i.test(S[k])), []);
    // the pattern for a read: the number, a space, % for digits only; the leading digits then % when hyphenated or lettered
    check('creator: the address pattern keeps 1 from reaching 10 or 100, and takes a hyphenated or lettered number whole', ['1 Test St', '12 Main St', '37-10 Test St', '12A Test St', 'Test St', '  7   Test St'].map(AW.addressPattern), ['1 %', '12 %', '37%', '12%', null, '7 %']);
    check('creator: one task per run: the creator makes the post once and nothing in it can post again (its one retry, without the Point Person, is counted above)', (fs.readFileSync(path.join(__dirname, '..', 'helper', 'asana-write.js'), 'utf8').match(/call(?:\(|, )'POST', '\/tasks'/g) || []).length, 1);
  }

  console.log('\n' + pass + ' passed' + (fail ? ', ' + fail + ' failed' : ''));
  process.exit(fail ? 1 : 0);
})();
