/* ============================================================
   STAGE PROVE — the proof that moving a listing between Asana's stages is quiet (R3, D158; Matt's yes, 2026-12-18).

   Before the workspace may tell Asana that a listing was lost, withdrawn, paused or is back, each of those moves is
   made once on the TEST listing while a second Asana login watches its inbox. A project rule that emails someone or
   makes a subtask shows up here, on a listing nobody works, and that move is then taken out of the table.

     node helper/stage-prove.js          the first proof: to In Prep to List, to Active, paused, withdrawn, lost, back,
                                         then back to where the task started. It never enters Accepted Offer or In
                                         Contract. It refuses while stage-write.json says on (it comes before the switch).
     node helper/stage-prove.js deals    the second proof, only after Matt has said the ops manager was told: it enters Accepted
                                         Offer EXACTLY ONCE (that move is known to make four subtasks for the ops manager and to
                                         email him), takes that as the new baseline, makes "fell through" (to Active),
                                         then puts the task back. It refuses when stage-write.json already says deals,
                                         and when a deals proof has entered before (stage-prove-deals.json in the
                                         helper's home, written just before the one entry: Matt's OK was for once).

   It works on ONE task and cannot be pointed at another: 1221427282771698 (the test listing) in the NYC Listings
   project 1209188026968555, and it first checks by a read that the task's name starts with "1 Test St". It takes no
   task, project or file from the command line.
   Both proofs refuse while the helper answers on 127.0.0.1:47610 (stop it first, the usual routine), read no database,
   and hold no Asana address of their own: every write is asana-write.js's writeStage (the status option, then the
   section), every read its stageRecord.
   After each step the task is read again and its followers, subtasks and completion are compared with the baseline;
   the proof stops at the first difference. Whatever happens after the first step, it always tries to put the task
   back to the status and section it started with (no status at the start: the field is cleared). It deletes nothing:
   a follower or subtask a rule added is reported for Matt to clear.
   The risk Matt was told: if a move does fire a rule, that rule's email or subtask has gone out before this can stop.

   Order of a run (helper/README.md): backup; stop the helper; the proof; look at the task in Asana; restart the
   helper and read its log.

     prove({ mode, call, home, helperUp, say }) → { ok, restored, steps, differences, caused, start, end }
     main(argv, deps)   the command line; deps are a test's stand-ins
   ============================================================ */
'use strict';

const fs = require('fs'), path = require('path');
const AW = require('./asana-write.js');
const MAP = require('../assets/js/asana-map.js');
const MOVES = require('../assets/js/stage-moves.js');

/* the one task this script may ever touch */
const TASK = '1221427282771698';      // the test listing's task (docs/HANDOFF-stage-5.md)
const PROJECT = '1209188026968555';   // NYC Listings
const NAME = '1 Test St';
const ENTERED_FILE = 'stage-prove-deals.json';
const USAGE = 'node helper/stage-prove.js          the first proof\nnode helper/stage-prove.js deals    the second proof (enters Accepted Offer once)';

/* the script's own targets, in asana-map.js's words. The Accepted Offer option and section are not named alike, so
   that one target lists both spellings of the stage table. */
const TO_PREP = { status: 'in prep to list', section: 'in prep to list' };
const TO_ACTIVE = { status: 'active', section: 'active' };
const AO = ['accepted offer/attorney review', 'accepted offer'];
const TO_ACCEPTED = { status: AO, section: AO };

const FIRST = [
  ['To In Prep to List', TO_PREP],
  ['To Active', TO_ACTIVE],
  ['Paused', MOVES.of('paused')],
  ['Withdrawn', MOVES.of('withdrawn')],
  ['Lost', MOVES.of('lost')],
  ['Back', MOVES.of('back')]
];

const isDeal = stage => MOVES.DEAL_STAGES.indexOf(stage) !== -1;
const stageOfWord = w => MAP.STAGES[MAP.norm([].concat(w)[0])] || null;
const landed = (rec, target) => {
  const at = v => [].concat(v).map(MAP.norm);
  const statusOk = target.status === null || target.status === undefined ? !rec.status : at(target.status).indexOf(MAP.norm(rec.status)) !== -1;
  return statusOk && at(target.section).indexOf(MAP.norm(rec.section)) !== -1;
};
const where = rec => 'status ' + (rec.status || '(none)') + ', section ' + (rec.section || '(none)');

/* what changed between two records, in plain lines: followers, subtasks, completion */
function differences(base, now) {
  const out = [];
  if (base.completed !== now.completed) out.push('The task is now ' + (now.completed ? 'marked complete' : 'no longer complete'));
  const diff = (a, b) => a.filter(x => !b.some(y => y.gid === x.gid));
  diff(now.followers, base.followers).forEach(f => out.push('A follower was added: ' + (f.name || f.gid)));
  diff(base.followers, now.followers).forEach(f => out.push('A follower was removed: ' + (f.name || f.gid)));
  diff(now.subtasks, base.subtasks).forEach(s => out.push('A subtask was made: ' + (s.name || s.gid)));
  diff(base.subtasks, now.subtasks).forEach(s => out.push('A subtask is gone: ' + (s.name || s.gid)));
  now.subtasks.forEach(s => { const was = base.subtasks.find(x => x.gid === s.gid); if (was && was.completed !== s.completed) out.push('A subtask was ' + (s.completed ? 'ticked' : 'unticked') + ': ' + (s.name || s.gid)); });
  return out;
}

function modeOf(argv) {
  const a = (argv || []).slice();
  if (!a.length) return 'first';
  if (a.length === 1 && a[0] === 'deals') return 'deals';
  throw new Error('This proof runs on the test listing only and takes nothing else.\n' + USAGE);
}

async function prove(o) {
  const mode = o.mode === 'deals' ? 'deals' : 'first';
  const say = o.say || console.log, call = o.call, home = o.home;
  if (o.task !== undefined || o.taskGid !== undefined || o.project !== undefined || o.projectGid !== undefined) throw new Error('This proof runs on the test listing only.');
  if (!home) throw new Error('The helper\'s home folder is not known.');

  /* the guards, before anything is asked of Asana */
  const sw = AW.readStageSwitch(AW.stageSwitchFile(home));
  if (mode === 'first' && sw.on) throw new Error('stage-write.json already says on. The first proof comes before the switch: nothing was done.');
  if (mode === 'deals' && sw.deals) throw new Error('stage-write.json already says deals. The second proof comes before that: nothing was done.');
  const enteredFile = path.join(home, ENTERED_FILE);
  if (mode === 'deals' && fs.existsSync(enteredFile)) throw new Error('A deals proof has already entered Accepted Offer once (' + ENTERED_FILE + ' in the helper\'s home). Matt\'s OK was for once: nothing was done.');
  if (await o.helperUp()) throw new Error('The helper is running. Stop it first, so nothing reads the task mid-proof. Nothing was done.');
  if (typeof call !== 'function') throw new Error('The helper has no Asana token, so there is nothing to prove with.');

  const read = () => AW.stageRecord(call, TASK, PROJECT);
  const start = await read();
  if (start.name.indexOf(NAME) !== 0) throw new Error('Task ' + TASK + ' is not the test listing: its name does not start with "' + NAME + '". Nothing was done.');
  if (!start.inProject) throw new Error('The test listing\'s task is not in the NYC Listings project. Nothing was done.');
  if (start.completed) throw new Error('The test listing\'s task is marked complete. Nothing was done.');
  if (isDeal(start.stage)) throw new Error('The test listing is already in ' + start.stage + '. Put it back in Asana by hand first. Nothing was done.');
  if (!start.section) throw new Error('The test listing\'s task has no section to go back to. Nothing was done.');

  say('The ' + (mode === 'deals' ? 'second (deals)' : 'first') + ' proof, on "' + start.name + '" (task ' + TASK + ').');
  say('It starts at: ' + where(start) + '; ' + start.followers.length + ' follower(s), ' + start.subtasks.length + ' subtask(s), ' + (start.completed ? 'complete' : 'not complete') + '.');

  const sections = new Map();
  const steps = [], found = [], caused = [];
  let base = start, entered = 0, n = 0, stopped = null;

  /* one move, then a read and the compare; false stops the proof */
  async function step(label, target, opts) {
    n++;
    const enters = isDeal(stageOfWord(target.status)) || isDeal(stageOfWord(target.section));
    if (enters && !(opts && opts.entry === true && mode === 'deals' && entered === 0)) throw new Error('The proof may not enter a deal stage here.');
    if (enters) { fs.writeFileSync(enteredFile, JSON.stringify({ enteredAt: new Date().toISOString(), task: TASK }) + '\n'); entered++; }
    let r;
    try { r = await AW.writeStage(TASK, PROJECT, { status: target.status, section: target.section }, { call, sections }); }
    catch (e) {
      const wrote = e && e.wrote && e.wrote.status ? ' The status had been written.' : '';
      steps.push({ label, ok: false, error: AW.fullReason(e) });
      say(n + '. ' + label + ': FAILED. ' + AW.fullReason(e) + '.' + wrote);
      stopped = label + ' failed'; return false;
    }
    const now = await read();
    const diffs = differences(base, now);
    if (!landed(now, target)) diffs.unshift('The task is not where this step put it (' + where(now) + ')');
    steps.push({ label, ok: !diffs.length, wrote: r.wrote, status: now.status, section: now.section, differences: diffs });
    say(n + '. ' + label + ': ' + (r.wrote.status ? 'status written' : 'status already right') + ', ' + (r.wrote.section ? 'section moved' : 'section already right') + '. Now: ' + where(now) + '.');
    if (opts && opts.entry === true) {
      /* the one entry into Accepted Offer: what it made is expected, listed, and becomes the baseline */
      diffs.filter(d => !/not where this step/.test(d)).forEach(d => { caused.push(d); say('   Entering Accepted Offer did this (expected, left for Matt or the ops manager to clear): ' + d); });
      if (!landed(now, target)) { found.push(diffs[0]); stopped = label + ' did not land'; steps[steps.length - 1].ok = false; return false; }
      steps[steps.length - 1].ok = true;
      base = now; return true;
    }
    if (diffs.length) { diffs.forEach(d => { found.push(label + ': ' + d); say('   DIFFERENCE: ' + d); }); stopped = 'a difference after ' + label; return false; }
    say('   Followers, subtasks and completion unchanged.');
    return true;
  }

  let restored = false, end = null;
  try {
    if (mode === 'first') {
      for (const s of FIRST) if (!(await step(s[0], s[1]))) break;
    } else if (await step('Into Accepted Offer (the one entry)', TO_ACCEPTED, { entry: true })) {
      await step('The deal fell through (to Active)', MOVES.of('fell-through'));
    }
  } catch (e) {
    stopped = AW.fullReason(e); found.push('The proof stopped: ' + stopped);
    say('The proof stopped: ' + stopped + '.');
  } finally {
    /* always: put the task back where it started (no status at the start: the field is cleared) */
    const back = { status: start.status || null, section: start.section };
    try {
      const r = await AW.writeStage(TASK, PROJECT, back, { call, sections });
      end = await read();
      restored = landed(end, back);
      say('Put back: ' + (r.wrote.status ? 'status written' : 'status already right') + ', ' + (r.wrote.section ? 'section moved' : 'section already right') + '. Now: ' + where(end) + '.');
      if (restored && !stopped) {
        const diffs = differences(base, end);
        diffs.forEach(d => { found.push('Putting it back: ' + d); say('   DIFFERENCE: ' + d); });
        if (!diffs.length) say('   Followers, subtasks and completion unchanged.');
      }
    } catch (e) {
      say('Putting the task back FAILED: ' + AW.fullReason(e) + '.');
    }
    if (!restored) say('THE TASK IS NOT BACK WHERE IT STARTED. Before the helper is restarted, set it in Asana by hand to: ' + where(start) + '.');
  }

  const ok = !stopped && !found.length && restored;
  say('');
  if (ok) say(mode === 'deals'
    ? 'The second proof was quiet after the one entry. Check the watching inbox, then look at the task in Asana. The subtasks the entry made are listed above for Matt or the ops manager to clear.'
    : 'The first proof was quiet: ' + steps.length + ' moves and the way back, nothing added or changed. Check the watching inbox, then look at the task in Asana.');
  else say('The proof was NOT clean' + (stopped ? ' (' + stopped + ')' : '') + '. Leave the switch as it is and tell Matt.' + (found.length ? '\n' + found.map(f => '  - ' + f).join('\n') : ''));
  return { ok, restored, steps, differences: found, caused, start, end, entered };
}

/* the command line: the real helper's home, token and port check; deps are a test's stand-ins */
async function main(argv, deps) {
  const d = deps || {};
  const mode = modeOf(argv);
  let home = d.home, call = d.call;
  if (!d.call) {
    const cfg = require('./config.js').loadConfig();
    home = home || cfg.home || require('./config.js').home();
    call = AW.stageCaller(cfg);
  }
  return prove({ mode, call, home, helperUp: d.helperUp || (() => require('./backfill.js').helperAnswering()), say: d.say });
}

if (require.main === module) main(process.argv.slice(2)).then(r => process.exit(r.ok ? 0 : 1)).catch(e => { console.log(e.message); process.exit(1); });

module.exports = { prove, main, modeOf, differences, TASK, PROJECT, NAME, FIRST, ENTERED_FILE };
