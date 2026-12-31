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

  /* the app's own writer asks for it: a date is sent, then its task is read */
  {
    const home = require('fs').mkdtempSync(require('path').join(require('os').tmpdir(), 'gvc-follow-write-home-'));
    const w = { id: 'w1', property_id: 'p1', task_gid: '77', field: 'lotSize', asana_field: 'ℹ️ Acreage', value: 5, status: 'waiting', asked_at: new Date().toISOString() };
    const T = { asana_writes: [w], properties: [{ id: 'p1', market: 'NYC', asana_gid: '77', asana: {} }] };
    const hit = (r, m) => Object.keys(m || {}).every(k => String(r[k]) === String(m[k]));
    const db = { select: async (t, m) => (T[t] || []).filter(r => hit(r, m)).map(r => Object.assign({}, r)), update: async (t, m, p) => (T[t] || []).filter(r => hit(r, m)).map(r => Object.assign(r, p)), upsert: async () => [], insert: async () => [] };
    const sent = [], task = { gid: '77', memberships: [{ project: { gid: 'NY' } }], custom_fields: [{ gid: 'f1', name: 'ℹ️ Acreage', type: 'number', number_value: null }] };
    let refuse = false;
    const fetch = async (u, q) => { const put = q && q.method === 'PUT', bad = put && refuse; if (put) sent.push(1); const b = JSON.stringify(bad ? { errors: [{ message: 'no' }] } : { data: task }); return { ok: !bad, status: bad ? 500 : 200, headers: { get: () => null }, json: async () => JSON.parse(b), text: async () => b }; };
    const { asanaJobs } = require('../helper/runner.js'), reads = [];
    const jobs = asanaJobs({ asanaToken: 'tok', home, asana: { listings: { NYC: 'NY' } } }, db, async o => { reads.push([o.kind, Object.keys(o.gids || {})]); return { ok: true, report: { ok: true } }; }, { fetch, settleMs: 0 });
    const r = await jobs.asanaWrite();
    check('the app: a saved fact goes to Asana, then its task is read again by itself', [r, sent.length, reads, w.status], [{ done: 1, failed: 0 }, 1, [['events', ['77']]], 'done']);
    await jobs.asanaWrite();
    check('the app: and once only', reads.length, 1);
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
