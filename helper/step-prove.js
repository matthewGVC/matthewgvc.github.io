/* ============================================================
   STEP PROVE: a finished step ticked in Asana and unticked again, proven on the test listing before `"steps": true` is written (0070).

   A script that writes to Asana by hand, so a person runs it, with the desktop app stopped and after a backup.

     node helper/step-prove.js     about 3 minutes: two writes at most, each looked at

   It works on one task and cannot be pointed at another: a step of 1221427282771698, "1 Test St - 1A". It takes nothing from the command line.
   It picks the first open step there with no steps under it whose person is nobody or the account the app writes with (Matt's), and whom nobody else
   follows, with no other step waiting on it, so nobody but Matt can hear of it. With no such step, or while the desktop app answers on 127.0.0.1:47610, it refuses with nothing written.
     1. record the task and the step
     2. tick it, through the desktop app's own writer (writeStepRow), and look at 5, 15, 30 and 60 seconds
     3. untick it the way Undo does, and look again
   Only that step's tick may differ on the task (its section, status, steps, followers, fields, comments), and on the step only the tick. At the first
   difference it stops, writes nothing more and says how it was left. It can't see an email, and it can't show a rule of a development's own Asana
   project: the first real tick there is watched. The database is never read or written.

     prove({ call, helperUp, countFile, say, sleep, now }) → { ok, stop, found, writes, step }   (stop: 'step 1', 'step 2', 'step 3' or null)
   ============================================================ */
'use strict';

const path = require('path');
const AW = require('./asana-write.js');
const { differences } = require('./fix-prove.js');
const { TASK, PROJECT, NAME } = require('./prep-prove.js');

const LOOKS = [5, 15, 30, 60];     // seconds after a write
const LOOK_AT = '?opt_fields=name,completed,completed_at,completed_by.gid,resource_subtype,num_subtasks,parent.gid,assignee.gid,followers.gid,dependents.gid';
const USAGE = 'node helper/step-prove.js     the proof on the test listing, about 3 minutes';

async function prove(o) {
  const say = o.say || console.log, sleep = o.sleep || (ms => new Promise(r => setTimeout(r, ms))), clock = o.now || (() => new Date());
  if (['task', 'taskGid', 'step', 'project'].some(k => o[k] !== undefined)) throw new Error('This proof runs on the test listing only.');
  if (await o.helperUp()) throw new Error('The desktop app is running. Stop it first, so nothing reads the task mid-proof. Nothing was done.');
  if (typeof o.call !== 'function') throw new Error('The desktop app has no Asana sign-in, so there is nothing to prove with.');

  /* every read passes; a write only when it is the one tick of the one step that is being proven, once */
  const writes = [];
  let may = null;
  const call = async (method, p, body, until, again) => {
    if (method === 'GET') return o.call(method, p, body, until);
    const d = body && body.data, ok = may && AW.isStepTick(method) && p.split('?')[0] === '/tasks/' + may.gid && d && Object.keys(d).length === 1 && d.completed === may.done;
    may = null;
    if (!ok) throw new Error('The proof does not let that write through');
    writes.push(clock().toISOString());
    return o.call(method, p, body, until, again);
  };
  const twice = async f => { try { return await f(); } catch (e) { return f(); } };
  const record = () => twice(() => AW.stageRecord(call, TASK, PROJECT, { who: true, full: true }));
  const lookAt = gid => twice(() => call('GET', '/tasks/' + gid + LOOK_AT));
  const result = { ok: false, stop: null, found: [], writes, step: null };
  const finish = (stop, why) => {
    result.stop = stop; result.found = result.found.concat(why || []);
    say(''); say('The proof STOPPED at ' + stop + '. Nothing more was written. Tell Matt.');
    result.found.forEach(f => say('  - ' + f));
    say(writes.length ? 'The step "' + result.step + '" may still be ticked in Asana: untick it there. Ticking must not be switched on.' : 'Nothing was written. Nothing to do.');
    return result;
  };

  let base, me, step = null;
  try {
    base = await record(); me = await AW.accountOf(call);
    if (!(base.name === NAME || base.name.indexOf(NAME + ' ') === 0) || !base.inProject || base.completed) throw new Error('Task ' + TASK + ' is not the open test listing');
    for (const s of base.subtasks.filter(x => !x.completed && x.name.trim())) {
      const t = await lookAt(s.gid), others = (t.followers || []).concat(t.assignee || []).some(p => String(p.gid) !== me);
      if (!others && !(t.dependents || []).length && !t.num_subtasks && !t.completed && t.resource_subtype !== 'approval' && String((t.parent || {}).gid) === TASK) { step = t; break; }
    }
  } catch (e) { return finish('step 1', AW.fullReason(e)); }
  if (!step) return finish('step 1', 'No open step there is Matt\'s alone, so ticking one could reach somebody else');
  const gid = String(step.gid); result.step = step.name;
  say('The proof, on the step "' + step.name + '" of "' + base.name + '": ' + base.subtasks.length + ' step(s), ' + base.followers.length + ' follower(s), ' + base.comments + ' comment(s).');

  /* the writer's own two reads of the database, answered from here: the test listing as if it were a development with this one step */
  const db = { select: async () => [{ id: 'proof', market: 'NYC', archived_at: null, asana_project_gid: PROJECT, schedule: { tasks: [{ gid, parentGid: TASK }] } }] };
  const people = t => JSON.stringify([t.assignee ? String(t.assignee.gid) : null, (t.followers || []).map(p => String(p.gid)).sort()]);
  let kept = null;
  async function go(words, done) {
    say(words + ', at ' + clock().toISOString().slice(0, 19).replace('T', ' ') + ' UTC.');
    may = { gid, done };
    try {
      const r = await AW.writeStepRow({ id: 'proof', field: 'step', dev_project_id: 'proof', property_id: null, task_gid: gid, asked_at: clock().toISOString(), value: { done }, seen: done ? null : { completedAt: kept } },
        { db, call, at: clock(), clock, sw: { on: true, markets: ['NYC'] }, log: () => {}, countFile: o.countFile });
      if (!r.wrote) throw new Error('Asana had it that way already');
      if (done && !(kept = r.completedAt)) throw new Error('Asana did not say when it was ticked, so it could not be undone');
    } catch (e) { result.found.push('It did not go through, or gave no clear answer: ' + AW.fullReason(e)); return false; } finally { may = null; }
    let at = 0;
    for (const s of LOOKS) {
      await sleep((s - at) * 1000); at = s;
      let now, t;
      try { now = await record(); t = await lookAt(gid); } catch (e) { result.found.push('The look at ' + s + ' s failed twice: ' + AW.fullReason(e)); return false; }
      const want = Object.assign({}, base, { subtasks: base.subtasks.map(x => (x.gid === gid ? Object.assign({}, x, { completed: done }) : x)) });
      const d = differences(want, now, []);
      if (t.completed !== done) d.push('The step is ' + (t.completed ? 'ticked' : 'not ticked'));
      if (done && String((t.completed_by || {}).gid) !== me) d.push('Asana says somebody else ticked it');
      if (people(t) !== people(step)) d.push('The step\'s person or followers changed');
      say('   At ' + s + ' s: ' + (d.length ? d.join('; ') : 'nothing else differs') + '.');
      if (d.length) { result.found = result.found.concat(d); return false; }
    }
    return true;
  }
  if (!await go('2. The step ticked', true)) return finish('step 2');
  if (!await go('3. The step unticked, as Undo does it', false)) return finish('step 3');
  result.ok = true;
  say(''); say('The proof passed: ' + writes.length + ' writes. Only the tick changed, and it is open again.');
  return result;
}

/* the command line; deps are a test's stand-ins */
async function main(argv, deps) {
  if ((argv || []).length) throw new Error('This proof runs on the test listing only and takes nothing else.\n' + USAGE);
  const d = deps || {}, C = d.call ? null : require('./config.js');
  return prove({ call: d.call || require('./notices.js').proof(AW.stageCaller(C.loadConfig()), C.loadConfig(), 'a proof by hand', { writes: 2 }), helperUp: d.helperUp || (() => require('./backfill.js').helperAnswering()),
    countFile: d.countFile || path.join(C.home(), 'step-write-count.json'), say: d.say, sleep: d.sleep, now: d.now });
}

if (require.main === module) main(process.argv.slice(2)).then(r => process.exit(r.ok ? 0 : 1)).catch(e => { console.log(e.message); process.exit(1); });

module.exports = { prove, main, LOOKS };
