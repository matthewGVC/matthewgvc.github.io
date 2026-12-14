/* ============================================================
   The team's edits going to Asana (helper/asana-write.js, migration 0021,
   overhaul step 5).
     node scripts/test-asana-write.js
   ============================================================ */
const fs = require('fs'), path = require('path');
const AW = require('../helper/asana-write.js');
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
function fakeDb(rows) {
  const log = [];
  return { log, rows,
    select: async (t, m) => rows.filter(r => r.status === m.status),
    update: async (t, m, patch) => {
      const hit = rows.filter(r => Object.keys(m).every(k => r[k] === m[k]));
      hit.forEach(r => Object.assign(r, patch)); log.push([m.id, patch.status]); return hit;
    } };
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
    { id: 'w3', status: 'waiting', task_gid: 't1', field: 'price', asana_field: '💵 Current Price', value: 2250000 },
    { id: 'w4', status: 'waiting', task_gid: 't1', field: 'stage', asana_field: 'Listing Status', value: 'Sold' },
    { id: 'w5', status: 'done', task_gid: 't1', field: 'zip', asana_field: '📍 Zip', value: '99999' },
    { id: 'w6', status: 'waiting', task_gid: 't1', field: 'sqft', asana_field: 'ℹ️ INT SF', value: 1800 },
    { id: 'w7', status: 'waiting', task_gid: 't1', field: 'description', asana_field: 'Listing Copy', value: 'Bright' },
    { id: 'w8', status: 'waiting', task_gid: 't1', field: 'originalPrice', asana_field: '💵 Original Price', value: 1 }]);
  const r = await AW.writeWaiting({ db, cfg: { asanaToken: 'tok' }, fetch, roster: ROS.roster, initials: ROS.initials });
  check('one written, the rest failed, the finished one left alone', [r, db.rows.map(x => x.status)], [{ done: 1, failed: 6 }, ['done', 'failed', 'failed', 'failed', 'done', 'failed', 'failed', 'failed']]);
  check('the write: the field on the task, with the token', calls.filter(c => c.method === 'PUT'), [{ method: 'PUT', url: '/tasks/t1', body: { data: { custom_fields: { cf3: '07730' } } }, auth: 'Bearer tok' }]);
  check('the reasons are plain', db.rows.slice(1, 4).map(x => x.error), ['The Asana task is gone', 'The workspace doesn\'t write Asana\'s 💵 Current Price.', 'The workspace doesn\'t write Asana\'s Listing Status.']);
  check('price, sq ft, original price and description are refused', [db.rows[5].error, db.rows[6].error, db.rows[7].error],
    ['The workspace doesn\'t write Asana\'s ℹ️ INT SF.', 'The workspace doesn\'t write Asana\'s Listing Copy.', 'The workspace doesn\'t write Asana\'s 💵 Original Price.']);
  check('a field outside the list never reaches Asana', calls.some(c => /Listing Status|INT SF|Current Price/.test(JSON.stringify(c.body)) && c.method === 'PUT'), false);
  check('no token: nothing is asked', await AW.writeWaiting({ db: fakeDb([{ id: 'x', status: 'waiting' }]), cfg: {}, fetch: () => { throw new Error('asked'); } }), { done: 0, failed: 0 });

  /* the field is found the way the reader finds it: a double space after the icon, or "Zip Code" for "Zip" */
  {
    const odd = { gid: 't1', custom_fields: [{ gid: 'cfz', name: '📍 Zip Code', resource_subtype: 'text' }, { gid: 'cfa', name: 'ℹ️  Acreage', resource_subtype: 'number' }] };
    const xo = runner(() => odd);
    const dOdd = fakeDb([{ id: 'o1', status: 'waiting', task_gid: 't1', field: 'zip', asana_field: '📍 Zip', value: '07730' },
      { id: 'o2', status: 'waiting', task_gid: 't1', field: 'acreage', asana_field: 'ℹ️ Acreage', value: 2 }]);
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
    const one = () => fakeDb([{ id: 'r1', status: 'waiting', task_gid: 't1', field: 'zip', asana_field: '📍 Zip', value: '07730' }]);
    const b1 = busy(2), d1 = one();
    const r1 = await AW.writeWaiting({ db: d1, cfg: { asanaToken: 'tok' }, fetch: b1.fetch, sleep: ms => { waits.push(ms); return Promise.resolve(); } });
    check('429: waited (Retry-After, capped at 30 s) and tried again, the edit done', [r1, d1.rows[0].status, waits, b1.calls.length], [{ done: 1, failed: 0 }, 'done', [4000, 30000], 4]);
    const b2 = busy(99), d2 = one(), waits2 = [];
    const r2 = await AW.writeWaiting({ db: d2, cfg: { asanaToken: 'tok' }, fetch: b2.fetch, sleep: ms => { waits2.push(ms); return Promise.resolve(); } });
    check('429 for ever: three retries, then failed in plain words', [r2, b2.calls.length, waits2, d2.rows[0].error], [{ done: 0, failed: 1 }, 4, [4000, 30000, 2000], 'Asana is busy; try again in a few minutes']);
  }

  /* the status write to 'failed' is tried a second time when it throws, so a row is not left 'working' until a restart */
  {
    const d = fakeDb([{ id: 's1', status: 'waiting', task_gid: 'gone', field: 'zip', asana_field: '📍 Zip', value: '07730' }]);
    const inner = d.update; let failedTries = 0;
    d.update = async (t, m, patch) => { if (patch.status === 'failed' && failedTries++ === 0) throw new Error('database away'); return inner(t, m, patch); };
    const rs = await AW.writeWaiting({ db: d, cfg: { asanaToken: 'tok' }, fetch: runner(() => TASK).fetch });
    check('a failed status write is tried once more', [rs, d.rows[0].status, failedTries], [{ done: 0, failed: 1 }, 'failed', 2]);
  }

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
  check('agents: the field is read first', a.gets.length, 1);
  a = await agentsRun(null, ['karen-conlon']);
  check('agents: an unknown id fails with the plain sentence, no PUT', [a.row.status, a.row.error, a.puts.length], ['failed', 'Karen Conlon has no Asana initials yet. Ask Matt to add them.', 0]);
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

  /* the writer is the only helper file that changes Asana */
  const dir = path.join(__dirname, '..', 'helper');
  const writers = fs.readdirSync(dir).filter(f => f.endsWith('.js')).filter(f => {
    const src = fs.readFileSync(path.join(dir, f), 'utf8');
    return /app\.asana\.com/.test(src) && /\b(PUT|POST|PATCH|DELETE)\b/.test(src);
  });
  check('only asana-write.js writes to Asana', writers, ['asana-write.js']);
  const m28 = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'migrations', '0028_sync_source_of_truth.sql'), 'utf8');
  const fnb = m28.slice(m28.indexOf('function public.asana_field_of')); const fnBody = fnb.slice(0, fnb.indexOf('$$;', fnb.indexOf('$$ ') + 3));
  const inMig = [...fnBody.matchAll(/then '([^']+)'/g)].map(m => m[1]);
  check('the list matches 0028\'s asana_field_of', [AW.FIELDS.slice().sort(), AW.FIELDS.every(f => inMig.includes(f))], [inMig.slice().sort(), true]);
  check('the list has the Point Person and none of the four read-only fields', [AW.FIELDS.includes(PPF), ['💵 Current Price', '💵 Original Price', 'ℹ️ INT SF', 'Listing Copy'].some(f => AW.FIELDS.includes(f))], [true, false]);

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
    let f = fake({}), r = await AW.writeFolderStep(f.call, { taskGid: 't1', url: URL, tick: false });
    check('folder step: a blank Drive Link is filled with the link', [r.wrote, puts(f)[0]], [true, ['/tasks/t1', { data: { custom_fields: { cfD: URL } } }]]);
    check('folder step: tick:false never ticks; the open subtask is reported', [r.ticked, r.stepOpen, puts(f).length, f.calls.some(c => c[1] === '/users/me')], [false, true, 1, false]);
    f = fake({ filled: 'https://old' }); r = await AW.writeFolderStep(f.call, { taskGid: 't1', url: URL, tick: false });
    check('folder step: an already filled Drive Link is left alone', [r.wrote, puts(f).length], [false, 0]);
    f = fake({ subFollowers: [{ gid: 'me' }], parentAssignee: { gid: 'me' } }); r = await AW.writeFolderStep(f.call, { taskGid: 't1', url: URL, tick: true });
    check('folder step: a subtask with only the helper\'s own account on it is ticked (quiet)', [r.ticked, r.stepOpen, puts(f).map(x => x[0])], [true, false, ['/tasks/t1', '/tasks/sub1']]);
    f = fake({ subFollowers: [{ gid: 'someone' }] }); r = await AW.writeFolderStep(f.call, { taskGid: 't1', url: URL, tick: true });
    check('folder step: another follower on the subtask: left open, and says so', [r.ticked, r.stepOpen, /still open/.test(r.notes.join(' ')), puts(f).map(x => x[0])], [false, true, true, ['/tasks/t1']]);
    f = fake({ subAssignee: { gid: 'someone' } }); r = await AW.writeFolderStep(f.call, { taskGid: 't1', url: URL, tick: true });
    check('folder step: another assignee on the subtask: left open', [r.ticked, r.stepOpen], [false, true]);
    f = fake({ parentFollowers: [{ gid: 'someone' }] }); r = await AW.writeFolderStep(f.call, { taskGid: 't1', url: URL, tick: true });
    check('folder step: the subtask is clear but the parent task has another follower: left open, and says so', [r.ticked, r.stepOpen, /still open/.test(r.notes.join(' '))], [false, true, true]);
    f = fake({ noSub: true }); r = await AW.writeFolderStep(f.call, { taskGid: 't1', url: URL, tick: true });
    check('folder step: no such subtask, nothing to tick and no open-step note', [r.ticked, r.stepOpen], [false, false]);
    f = fake({}); r = await AW.writeFolderStep(f.call, { taskGid: 't1', url: null, tick: false });
    check('folder step: no link yet, the field is not written', [r.wrote, puts(f).length], [false, 0]);
    check('folder step: no task gid, nothing is called', [await AW.writeFolderStep(f.call, { url: URL, tick: true }), f.calls.length], [null, 2]);
    check('folder step: no call ever posts a comment (the fake throws on /stories)', [].concat(f.calls).some(c => /stories/.test(c[1])), false);
    check('folderCaller: none without a token', [AW.folderCaller({}), typeof AW.folderCaller({ asanaToken: 't' })], [null, 'function']);
    check('the queue\'s FIELDS list is unchanged (the Drive Link is written outside it on purpose)', AW.FIELDS.includes(DF), false);
  }

  console.log('\n' + pass + ' passed' + (fail ? ', ' + fail + ' failed' : ''));
  process.exit(fail ? 1 : 0);
})();
