/* ============================================================
   Tests for helper/follow-write.js: a task the app has just changed in Asana is read again at once, and where the app's
   own writes ask for it (helper/asana-write.js onSent, helper/runner.js). A made-up database and sync; never the real ones.

   Plain Node:  node scripts/test-follow-write.js
   ============================================================ */
'use strict';
process.env.GVC_HELPER_HOME = require('fs').mkdtempSync(require('path').join(require('os').tmpdir(), 'gvc-follow-write-'));
const { createFollow, SETTLE_MS, TRIES, MOST } = require('../helper/follow-write.js');

let pass = 0; const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}
const row = (gid, field) => ({ task_gid: gid, field: field || 'stage' });
/* asana[gid] = the listing's snapshot after each read, the last one repeated */
function make(snaps, o) {
  const x = { reads: [], slept: [], logs: [], n: 0 };
  const db = { select: async (t, m) => { const list = (snaps || {})[m.asana_gid] || [{}]; return [{ id: 'p', asana: list[Math.min(x.reads.filter(r => r.includes(m.asana_gid)).length, list.length) - 1] || list[0] }]; } };
  x.follow = createFollow(Object.assign({ db, sync: async gids => { x.reads.push(Object.keys(gids)); return { ok: true, report: { ok: true } }; }, runAsana: (k, fn) => { x.kind = k; return Promise.resolve().then(fn); },
    sleep: async ms => { x.slept.push(ms); }, log: m => x.logs.push(m) }, o || {}));
  return x;
}
const BOTH = (a, b) => ({ stageFromStatus: a, stageFromSection: b });

(async () => {
  let x = make();
  check('nothing written: nothing is read and nothing waits', [await x.follow.run(), x.reads, x.slept], [{ read: 0, again: 0 }, [], []]);

  x = make({ 1: [BOTH('Off market', 'Off market')] }); x.follow.add(row('1'));
  check('a stage move: waits for Asana\'s own rule, reads that one task in the task slot, and is done', [await x.follow.run(), x.reads, x.slept, x.kind, x.follow.size()], [{ read: 1, again: 0 }, [['1']], [SETTLE_MS], 'task', 0]);
  check('and the next run reads nothing', [await x.follow.run(), x.reads.length], [{ read: 0, again: 0 }, 1]);

  x = make({ 1: [BOTH('Pitch', 'Off market'), BOTH('Off market', 'Off market')] }); x.follow.add(row('1'));
  check('the status has not followed the section yet: it is read again on the next run, with no second wait', [await x.follow.run(), await x.follow.run(), x.reads, x.slept.length, x.follow.size()], [{ read: 1, again: 1 }, { read: 1, again: 0 }, [['1'], ['1']], 1, 0]);

  x = make({ 1: [BOTH('Pitch', 'Off market')] }); x.follow.add(row('1'));
  for (let i = 0; i < TRIES + 3; i++) await x.follow.run();
  check('a status that never follows is let go after five reads', [x.reads.length, x.follow.size()], [TRIES, 0]);

  x = make({ 1: [BOTH('Pitch', 'Prep')] }); x.follow.add(row('1', 'fix'));
  check('a date or a step needs no wait, and is read once whatever the stage says', [await x.follow.run(), x.slept, x.follow.size()], [{ read: 1, again: 0 }, [], 0]);

  x = make(); ['1', '2', '1'].forEach(g => x.follow.add(row(g, 'fix'))); x.follow.add({ task_gid: null, field: 'fix' }); x.follow.add(null);
  check('several in one run: one read, each task once; a row with no task is passed over', [await x.follow.run(), x.reads], [{ read: 2, again: 0 }, [['1', '2']]]);

  x = make(); for (let i = 1; i <= MOST + 3; i++) x.follow.add(row(String(i), 'fix'));
  await x.follow.run(); await x.follow.run();
  check('at most twenty in a read, the rest on the next run', x.reads.map(r => r.length), [MOST, 3]);

  x = make({}, { sync: async () => { throw new Error('Asana couldn\'t be reached'); } }); x.follow.add(row('1'));
  const first = await x.follow.run(); for (let i = 0; i < 8; i++) await x.follow.run();
  check('a read that fails never throws, is tried again, says so once, and is let go after five', [first, x.logs.length, /could not be read back yet: Asana couldn't be reached/.test(x.logs[0]), x.follow.size()], [{ read: 0, again: 1 }, 1, true, 0]);

  x = make({}, { sync: async () => ({ ok: false, report: { ok: false, aborted: 'Asana refused the token' } }) }); x.follow.add(row('1'));
  await x.follow.run();
  check('a read that says it did not finish counts as failed', [x.follow.size(), /refused the token/.test(x.logs[0])], [1, true]);

  x = make({}, { sync: async () => ({ ok: true, report: { ok: true, warnings: ['a task could not be read (1): Asana answered 500 for /tasks/1; it is read again by the next plain or full read'] } }) }); x.follow.add(row('1'));
  check('a run that went through without that task counts as failed too, and is tried again', [await x.follow.run(), x.follow.size(), x.logs.length], [{ read: 0, again: 1 }, 1, 1]);
  {   // the real read, on a made-up Asana that is down for one task
    let down = true; const gets = [];
    const fetch = async u => { gets.push(u); return down ? { ok: false, status: 500, headers: { get: () => null }, json: async () => ({}) } : { ok: false, status: 404, headers: { get: () => null }, json: async () => ({ errors: [] }) }; };
    const { readRun } = require('../helper/asana/read.js'), { createAsana } = require('../helper/asana/client.js'), cfg = { asanaToken: 't', asana: { listings: { NYC: 'NY' } } };
    const f = createFollow({ db: { select: async () => [] }, settleMs: 0, sleep: async () => {}, log: () => {},
      sync: async gids => { const run = await readRun({ asana: createAsana(cfg, { fetch, sleep: async () => {} }), cfg, gids }); return { ok: run.ok, report: { ok: run.ok, warnings: run.warnings } }; } });
    f.add(row('77')); const a = await f.run(); down = false; const b = await f.run();
    check('with the real read: a server error keeps the task for the next run; one deleted in Asana is let go', [a, b, f.size(), gets.length > 1], [{ read: 0, again: 1 }, { read: 1, again: 0 }, 0, true]);
  }
  x = make(); x.follow.add(Object.assign(row('5', 'step'), { dev_project_id: 'd1' }));
  check('a development\'s own step is not read back: it is in no listings project', [x.follow.size()], [0]);

  /* the app's own writer asks for it: a date is sent, then its task is read */
  {
    const home = require('fs').mkdtempSync(require('path').join(require('os').tmpdir(), 'gvc-follow-write-home-'));
    const w = { id: 'w1', property_id: 'p1', task_gid: '77', field: 'lotSize', asana_field: 'ℹ️ Acreage', value: 5, status: 'waiting', asked_at: new Date().toISOString() };
    const T = { asana_writes: [w], properties: [{ id: 'p1', market: 'NYC', asana_gid: '77', asana: {} }] };
    const hit = (r, m) => Object.keys(m || {}).every(k => String(r[k]) === String(m[k]));
    const db = { select: async (t, m) => (T[t] || []).filter(r => hit(r, m)).map(r => Object.assign({}, r)), update: async (t, m, p) => (T[t] || []).filter(r => hit(r, m)).map(r => Object.assign(r, p)), upsert: async () => [], insert: async () => [] };
    const sent = [], task = { gid: '77', memberships: [{ project: { gid: 'NY' } }], custom_fields: [{ gid: 'f1', name: 'ℹ️ Acreage', type: 'number', number_value: null }] };
    let refuse = false;
    const fetch = async (u, q) => { const put = q && q.method === 'PUT', bad = put && refuse; if (put) sent.push(1); const b = JSON.stringify(bad ? { errors: [{ message: 'no' }] } : { data: /\/dependents\?/.test(u) ? [] : task }); return { ok: !bad, status: bad ? 500 : 200, headers: { get: () => null }, json: async () => JSON.parse(b), text: async () => b }; };
    const { asanaJobs } = require('../helper/runner.js'), reads = [];
    const jobs = asanaJobs({ asanaToken: 'tok', home, asana: { listings: { NYC: 'NY' } } }, db, async o => { reads.push([o.kind, Object.keys(o.gids || {})]); return { ok: true, report: { ok: true } }; }, { fetch, settleMs: 0 });
    const r = await jobs.asanaWrite();
    check('the app: a saved fact goes to Asana, then its task is read again by itself', [r, sent.length, reads, w.status], [{ done: 1, failed: 0 }, 1, [['events', ['77']]], 'done']);
    await jobs.asanaWrite();
    check('the app: and once only', reads.length, 1);
    /* stopped at 50 people in an hour (notices.js): a person's save goes on, the app's own tick goes back in the queue and waits */
    {
      const NT = require('../helper/notices.js'), A2 = require('../helper/asana-write.js'); let calls = 0;
      const d2 = Object.assign({}, db, { rpc: async () => { calls++; return { ok: false, stopped: true }; }, select: async (t, m, c, o) => (t === 'notices' ? [{ id: 1, stop: true, cleared_at: null }] : db.select(t, m, c, o)) });
      w.status = 'waiting'; w.asked_by = null; const n = sent.length;
      require('fs').writeFileSync(require('path').join(home, 'fix-write.json'), JSON.stringify({ on: true, markets: ['NYC'], steps: true }));
      T.asana_writes.push({ id: 's1', property_id: 'p1', task_gid: '77', field: 'step', asana_field: 'Create New Folder in Teams Files', value: { done: true }, status: 'waiting', asked_at: new Date(Date.now() - 3 * 86400000).toISOString() });
      task.name = 'Create New Folder in Teams Files'; task.completed = false; task.resource_subtype = 'default_task'; task.num_subtasks = 0; task.parent = { gid: '77' }; task.followers = [{ gid: 'f' }];
      NT.state.held = false;
      const go = () => A2.writeWaiting({ db: d2, cfg: { asanaToken: 'tok', home, asana: { listings: { NYC: 'NY' } } }, fetch });
      await go();
      check('stopped: a person\'s save, with no name on it, still goes', [w.status, sent.length - n], ['done', 1]);
      const step = T.asana_writes[1];
      check('stopped: the app\'s own tick waits as it was, three days old and never failed', [step.status, step.error || null], ['waiting', null]);
      // the same with no answer from the count, a hundred minutes running: it still waits, and none of the day's ticks is used
      NT.state.held = false; w.status = 'done'; d2.rpc = async () => { calls++; throw new Error('404'); };
      const d3 = Object.assign({}, d2, { select: async (t, m, c, o) => (t === 'notices' ? [] : db.select(t, m, c, o)) });
      for (let i = 0; i < 100; i++) await A2.writeWaiting({ db: d3, cfg: { asanaToken: 'tok', home, asana: { listings: { NYC: 'NY' } } }, fetch });
      check('the count out of reach: the tick waits as it was, and the day\'s count is untouched', [step.status, calls >= 100, require('fs').existsSync(require('path').join(home, 'step-write-count.json')), sent.length - n], ['waiting', true, false, 1]);
      T.asana_writes.pop(); NT.state.held = false;
    }
    /* the reading back is never why a write fails */
    const AW = require('../helper/asana-write.js');
    Object.assign(w, { status: 'waiting', value: 6 });
    const r2 = await AW.writeWaiting({ db, cfg: { asanaToken: 'tok', home, asana: { listings: { NYC: 'NY' } } }, fetch, onSent: () => { throw new Error('boom'); } });
    check('the writer: an onSent that throws changes nothing', [r2, w.status], [{ done: 1, failed: 0 }, 'done']);
    const asked = []; refuse = true; Object.assign(w, { status: 'waiting', value: 7 });
    await AW.writeWaiting({ db, cfg: { asanaToken: 'tok', home, asana: { listings: { NYC: 'NY' } } }, fetch, sleep: async () => {}, onSent: q => asked.push(q.task_gid) });
    check('the writer: a write Asana may have taken is read back too', [w.status, asked], ['failed', ['77']]);
  }

  failures.forEach(f => console.log('FAIL  ' + f));
  console.log(failures.length ? failures.length + ' failed, ' + pass + ' passed' : pass + ' passed');
  process.exit(failures.length ? 1 : 0);
})();
