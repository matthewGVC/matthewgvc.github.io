/* ============================================================
   BACK PROVE — the proof of the bring-back move on the test listing (R3c, D165; Matt, 2026-12-20: single moves that email people are fine).

   Unlike stage-prove.js (a move into the Graveyard, which is quiet) this proof is NOISY on purpose: it moves the test listing out of the
   Graveyard into In Prep to List, and Asana's own rules then make about twenty subtasks and email the people on them. So the person who runs it
   tells Matt first (what will be moved, who is emailed, that the test task ends with a second checklist). The order is in helper/README.md.

     node helper/back-prove.js     one move, Graveyard to In Prep to List, then reads of the task 5, 15, 30 and 60 seconds after it.

   It works on ONE task and cannot be pointed at another: 1221427282771698 (the test listing) in the NYC Listings project 1209188026968555, and it
   first checks by a read that the task's name starts with "1 Test St", that it is not complete, and that it is in the Graveyard (stage Off market,
   section Graveyard); otherwise it refuses and nothing is written. It takes no task, project or file from the command line.
   Two refusals before Asana is asked anything: (1) while the desktop app answers on 127.0.0.1:47610 (stop it first, the usual routine), and
   (2) while stage-write.json has the second key `back` (the sw.back test; the page's word on+back). It does NOT refuse on `on` alone (sw.on):
   the quiet take-off switch is on in production, and the proof must run with it on and the desktop app stopped. The proof comes before
   the loud moves are switched on, never after.
   It reads no database and holds no Asana address, verb or path of its own: the one write is asana-write.js's writeStage (a section move; no
   status is ever written), every read its stageRecord, and what counts as the section move is asked of the writer too (isSectionMove).

   Every call goes through a counting wrapper. Pass means two things only: (1) the call log is the GET reads and exactly ONE call that is not a read,
   and that one is the section move to In Prep to List; (2) the task shows that one section move and no comment or completion change of ours.
   Everything Asana's rules did (subtasks, who they are assigned to, the status, a follower) is REPORTED for Matt and is never a failure. It
   removes, ticks and writes nothing else, and never writes the switch.

   After the single move request, whatever the answer (success, a refusal, a server error, no answer), it always takes the looks. A server error or no answer is
   reported as "may have landed", and the looks decide. A read that fails is tried once more; a failed baseline ends the proof as "not proven" (nothing
   was written), a failed look ends it as "not proven, do not rerun: look at the task in Asana". A rerun is never automatic: it needs the task put back in
   the Graveyard by hand, and a new decision with Matt told again. A task already in In Prep to List is "nothing to prove".
   Afterwards the test task is left in In Prep to List with a second checklist; deleting the extra subtasks is Matt's call, by hand in Asana.

     prove({ call, home, helperUp, say, sleep }) → { ok, moved, mayHaveLanded, notProven, refused, looks, found, start, calls }
     checkCalls(calls, sectionGid) → { ok, why }   (the pass test on the counting wrapper's log)
     main(argv, deps)   the command line; deps are a test's stand-ins
   ============================================================ */
'use strict';

const AW = require('./asana-write.js');
const MAP = require('../assets/js/asana-map.js');
const MOVES = require('../assets/js/stage-moves.js');

/* the one task this script may ever touch */
const TASK = '1221427282771698';      // the test listing's task (docs/HANDOFF-stage-5.md)
const PROJECT = '1209188026968555';   // NYC Listings
const NAME = '1 Test St';
const MOVE = 'back-prep';             // the table's own values: the section, and the section it must start from
const LOOKS = [5, 15, 30, 60];        // seconds after the move
const USAGE = 'node helper/back-prove.js     the proof: one move, Graveyard to In Prep to List, then four looks';

const sec = rec => MAP.norm(rec.section);
const where = rec => 'status ' + (rec.status || '(none)') + ', section ' + (rec.section || '(none)');

function modeOf(argv) {
  if ((argv || []).length) throw new Error('This proof runs on the test listing only and takes nothing else.\n' + USAGE);
  return 'first';
}

/* the pass test on the counting wrapper's log: exactly one call that is not a read, and it is the section move to the named section */
function checkCalls(calls, sectionGid) {
  const writes = (calls || []).filter(c => c.method !== 'GET');
  if (writes.length !== 1) return { ok: false, why: writes.length ? writes.length + ' calls that are not reads were made; only one was allowed' : 'no section move was made' };
  if (!AW.isSectionMove(writes[0].method, writes[0].path, sectionGid)) return { ok: false, why: 'the one call that is not a read was not the move to In Prep to List' };
  return { ok: true, why: null };
}

/* what changed between two records, in plain lines. Asana's own rules do most of it, so these are reported, never failures. */
function changes(base, now) {
  const out = { newSubtasks: [], newFollowers: [], goneSubtasks: [], ticked: [], completed: now.completed !== base.completed, comments: (now.comments || 0) - (base.comments || 0), stories: now.stories || {} };
  const miss = (a, b) => a.filter(x => !b.some(y => y.gid === x.gid));
  out.newSubtasks = miss(now.subtasks, base.subtasks).map(s => ({ name: s.name, assignee: s.assignee || null }));
  out.newFollowers = miss(now.followers, base.followers).map(f => f.name || f.gid);
  out.goneSubtasks = miss(base.subtasks, now.subtasks).map(s => s.name);
  now.subtasks.forEach(s => { const was = base.subtasks.find(x => x.gid === s.gid); if (was && was.completed !== s.completed) out.ticked.push(s.name); });
  return out;
}

async function prove(o) {
  const say = o.say || console.log, call = o.call, home = o.home;
  const sleep = o.sleep || (ms => new Promise(r => setTimeout(r, ms)));
  if (o.task !== undefined || o.taskGid !== undefined || o.project !== undefined || o.projectGid !== undefined) throw new Error('This proof runs on the test listing only.');
  if (!home) throw new Error('The desktop app\'s home folder is not known.');

  /* the guards, before anything is asked of Asana */
  const sw = AW.readStageSwitch(AW.stageSwitchFile(home));
  if (sw.back) throw new Error('stage-write.json already says back. The proof comes before that word: nothing was done.');
  if (await o.helperUp()) throw new Error('The desktop app is running. Stop it first, so nothing reads the task mid-proof. Nothing was done.');
  if (typeof call !== 'function') throw new Error('The desktop app has no Asana sign-in, so there is nothing to prove with.');

  /* the counting wrapper: it records the method and path of every call that goes through it and writes neither string itself; it keeps the sections
     list the writer's own lookup read, to ask the writer which call is the section move */
  const calls = [];
  let sections = null;
  const counted = async (method, path, body, until, look) => {
    calls.push({ method, path });
    const out = await call(method, path, body, until, look);
    if (method === 'GET' && /sections/.test(path) && Array.isArray(out)) sections = out;
    return out;
  };
  // a read that fails is tried once more
  const read = async () => { try { return await AW.stageRecord(counted, TASK, PROJECT, { who: true }); } catch (e) { return await AW.stageRecord(counted, TASK, PROJECT, { who: true }); } };

  const result = { ok: false, moved: false, mayHaveLanded: false, notProven: false, refused: null, looks: [], found: [], start: null, calls };
  let start;
  try { start = await read(); }
  catch (e) { result.notProven = true; say('Not proven: the first read of the task failed (' + AW.fullReason(e) + '). Nothing was written.'); return result; }
  result.start = start;
  const refuse = why => { result.refused = why + ' Nothing was done.'; throw new Error(result.refused); };
  if (start.name.indexOf(NAME) !== 0) refuse('Task ' + TASK + ' is not the test listing: its name does not start with "' + NAME + '".');
  if (!start.inProject) refuse('The test listing\'s task is not in the NYC Listings project.');
  if (start.completed) refuse('The test listing\'s task is marked complete.');
  if (!start.section) refuse('The test listing\'s task has no section.');
  const target = MOVES.of(MOVE);
  if (sec(start) === MAP.norm(target.section)) refuse('Nothing to prove: the test listing is already in In Prep to List.');
  if (start.stage !== 'Off market' || target.fromSection.indexOf(sec(start)) === -1) refuse('The test listing is in ' + (start.stage || 'no stage') + ', section ' + (start.section || '(none)') + '; the proof moves it out of the Graveyard. Put it back in the Graveyard in Asana by hand first.');

  say('The proof, on "' + start.name + '" (task ' + TASK + '). It will make about twenty new subtasks and Asana will email people.');
  say('It starts at: ' + where(start) + '; ' + start.followers.length + ' follower(s), ' + start.subtasks.length + ' subtask(s), ' + start.comments + ' comment(s), ' + (start.completed ? 'complete' : 'not complete') + '.');

  /* the one move */
  let landed = false;
  try {
    const r = await AW.writeStage(TASK, PROJECT, { section: target.section }, { call: counted, sections: new Map(), fromSection: target.fromSection });
    landed = !!r.wrote.section;
    say('The move: the task went into the In Prep to List section (the status is never written here).');
  } catch (e) {
    if (!e || !e.wrote) { result.refused = 'the move was refused before anything was written: ' + AW.fullReason(e); say('The move was REFUSED. ' + AW.fullReason(e) + '. Nothing was written.'); return result; }
    // the move request was tried: whatever the answer, the looks come next
    const refused4 = e.status >= 400 && e.status < 500;
    result.mayHaveLanded = !refused4;
    result.found.push(refused4 ? 'The move was refused by Asana: ' + AW.fullReason(e) : 'The move may have landed: ' + AW.fullReason(e));
    say(refused4 ? 'The move was refused by Asana (' + AW.fullReason(e) + '). The looks follow anyway.' : 'The move MAY HAVE LANDED (' + AW.fullReason(e) + '). The looks decide.');
  }

  /* four looks, after the move; each is compared with the baseline taken before it */
  let at = 0, last = null;
  for (const s of LOOKS) {
    await sleep((s - at) * 1000); at = s;
    let now;
    try { now = await read(); }
    catch (e) {
      result.notProven = true;
      result.found.push('Not proven, do not rerun: look at the task in Asana.');
      say('Not proven, do not rerun: look at the task in Asana. (The look at ' + s + ' s failed: ' + AW.fullReason(e) + '.)');
      return result;
    }
    last = now;
    const c = changes(start, now);
    result.looks.push(Object.assign({ seconds: s, status: now.status, section: now.section }, c));
    say('At ' + s + ' s the status is ' + (now.status || '(none)') + ' and the section is ' + (now.section || '(none)') + '.');
    say('   ' + c.newSubtasks.length + ' new subtask(s)' + (c.newSubtasks.length ? ': ' + c.newSubtasks.map(x => x.name + ' (' + (x.assignee || 'nobody') + ')').join(', ') : '') + '; ' + c.newFollowers.length + ' new follower(s)' + (c.newFollowers.length ? ': ' + c.newFollowers.join(', ') : '') +
      '; ' + c.comments + ' new comment(s); ' + (c.ticked.length || c.goneSubtasks.length || c.completed ? 'ticked: ' + (c.ticked.join(', ') || 'none') + ', removed: ' + (c.goneSubtasks.join(', ') || 'none') + (c.completed ? ', completion changed' : '') : 'nothing ticked or removed') + '.');
    if (Object.keys(c.stories).length) say('   Stories by kind: ' + Object.keys(c.stories).sort().map(k => k + ' ' + c.stories[k]).join(', ') + '.');
  }

  /* pass: the call log, and the section move (no completion change that we made) */
  const gid = sections && (sections.find(x => x && x.gid && MAP.norm(x.name) === MAP.norm(target.section)) || {}).gid;
  const log = checkCalls(calls, gid);
  result.moved = !!last && sec(last) === MAP.norm(target.section);
  if (!log.ok) result.found.push('The call log failed: ' + log.why + '.');
  if (!result.moved && !result.found.length) result.found.push('The task is not in In Prep to List at the last look.');
  result.ok = log.ok && result.moved && !result.notProven && !(landed === false && !result.mayHaveLanded && result.found.length);
  say('');
  say('The test listing is left in In Prep to List with a second checklist. Deleting the extra subtasks is Matt\'s word, by hand in Asana.');
  if (result.ok) say('The proof passed: ' + calls.filter(c => c.method === 'GET').length + ' reads and one move; Asana\'s own rule set the status to ' + (last.status || '(none)') + '. Look at the task in Asana and Matt\'s inbox. Everything Asana\'s rules did is listed above for Matt.');
  else say('The proof did NOT pass. Leave the switch as it is and tell Matt.\n' + result.found.map(f => '  - ' + f).join('\n'));
  return result;
}

/* the command line: the real desktop app's home, token and port check; deps are a test's stand-ins */
async function main(argv, deps) {
  const d = deps || {};
  modeOf(argv);
  let home = d.home, call = d.call;
  if (!d.call) {
    const cfg = require('./config.js').loadConfig();
    home = home || cfg.home || require('./config.js').home();
    call = require('./notices.js').proof(AW.stageCaller(cfg), cfg, 'a proof by hand', { writes: 1, extra: require('./notices.js').PREP });
  }
  return prove({ call, home, helperUp: d.helperUp || (() => require('./backfill.js').helperAnswering()), say: d.say, sleep: d.sleep });
}

if (require.main === module) main(process.argv.slice(2)).then(r => process.exit(r.ok ? 0 : 1)).catch(e => { console.log(e.message); process.exit(1); });

module.exports = { prove, main, modeOf, checkCalls, changes, TASK, PROJECT, NAME, MOVE, LOOKS };
