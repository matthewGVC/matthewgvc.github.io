/* ============================================================
   STAGE PROVE — the proof that moving a listing into Asana's Graveyard is quiet (R3b, D164; Matt's yes, 2026-12-18 and 2026-12-20).

   The first proof (2026-12-20) found that Asana's own rule ("Section/Status Sync") sets the Listing Status from the section a
   second or two after a move, that moving a task into In Prep to List or Active makes about twenty subtasks and emails people,
   and that moving into the Graveyard made no subtasks and added no followers. So the only move the workspace makes is into
   the Graveyard, and this proof makes that one move ONCE on the TEST listing while a second Asana login watches its inbox.

     node helper/stage-prove.js          one move into the Graveyard, then three more reads of the task, 5, 15 and 30 seconds
                                         after it. It refuses while stage-write.json says on (it comes before the switch),
                                         and refuses a test listing that is already in the Graveyard (put it back in Asana by
                                         hand first, which fires that stage's rules).
     node helper/stage-prove.js again    the same, but a test listing already in the Graveyard is not refused: nothing is
                                         moved and only the three reads are made and reported.

   It works on ONE task and cannot be pointed at another: 1221427282771698 (the test listing) in the NYC Listings
   project 1209188026968555, and it first checks by a read that the task's name starts with "1 Test St". It takes no
   task, project or file from the command line. It refuses while the helper answers on 127.0.0.1:47610 (stop it first,
   the usual routine), reads no database, and holds no Asana address of its own: the one write is asana-write.js's
   writeStage (a section move; no status is ever written), every read its stageRecord.
   Each look reads the task's followers, subtasks (made, gone, ticked), completion and the NUMBER OF COMMENTS (system stories
   such as a section change do not count), compares them with the baseline taken before the move, and REPORTS the status
   Asana's rule set and the section. It does NOT put the task back: moving it back would fire the In Prep rules and make ten
   subtasks. "The test listing stays in Graveyard." It deletes nothing: a follower, subtask or comment a rule added is
   reported for Matt to clear.
   What it proves is LEAVING In Prep to List. Leaving Active is not proven (entering Active to test it would fire its subtask
   rules): the rules named in the proof key on entering a section, so leaving is read as quiet, but that is an inference.
   The risk Matt was told: if a rule does fire, its email or subtask has gone out before this can stop it.
   Afterwards the events read stores the test listing as Off market (closed, off the Overview): a later test that needs it
   live must move it in Asana by hand, which makes the Prep subtasks; a new test task is the better choice.

   Order of a run (helper/README.md): backup; stop the helper; the proof; look at the task in Asana; restart the
   helper and read its log.

     prove({ again, call, home, helperUp, say, sleep }) → { ok, moved, looks, differences, start }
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
const LOOKS = [5, 15, 30];            // seconds after the move
const USAGE = 'node helper/stage-prove.js          the proof: one move into the Graveyard, then three looks\nnode helper/stage-prove.js again    the same, but a task already in the Graveyard is only looked at';

const inGraveyard = rec => MAP.norm(rec.section) === 'graveyard';
const where = rec => 'status ' + (rec.status || '(none)') + ', section ' + (rec.section || '(none)');

/* what changed between two records, in plain lines: followers, subtasks, completion, comments */
function differences(base, now) {
  const out = [];
  if (base.completed !== now.completed) out.push('The task is now ' + (now.completed ? 'marked complete' : 'no longer complete'));
  const diff = (a, b) => a.filter(x => !b.some(y => y.gid === x.gid));
  diff(now.followers, base.followers).forEach(f => out.push('A follower was added: ' + (f.name || f.gid)));
  diff(base.followers, now.followers).forEach(f => out.push('A follower was removed: ' + (f.name || f.gid)));
  diff(now.subtasks, base.subtasks).forEach(s => out.push('A subtask was made: ' + (s.name || s.gid)));
  diff(base.subtasks, now.subtasks).forEach(s => out.push('A subtask is gone: ' + (s.name || s.gid)));
  now.subtasks.forEach(s => { const was = base.subtasks.find(x => x.gid === s.gid); if (was && was.completed !== s.completed) out.push('A subtask was ' + (s.completed ? 'ticked' : 'unticked') + ': ' + (s.name || s.gid)); });
  const c0 = base.comments || 0, c1 = now.comments || 0;
  if (c1 !== c0) out.push(c1 > c0 ? (c1 - c0) + ' comment(s) were added' : (c0 - c1) + ' comment(s) are gone');
  return out;
}

function modeOf(argv) {
  const a = (argv || []).slice();
  if (!a.length) return 'first';
  if (a.length === 1 && a[0] === 'again') return 'again';
  throw new Error('This proof runs on the test listing only and takes nothing else.\n' + USAGE);
}

async function prove(o) {
  const again = o.again === true || o.mode === 'again';
  const say = o.say || console.log, call = o.call, home = o.home;
  const sleep = o.sleep || (ms => new Promise(r => setTimeout(r, ms)));
  if (o.task !== undefined || o.taskGid !== undefined || o.project !== undefined || o.projectGid !== undefined) throw new Error('This proof runs on the test listing only.');
  if (!home) throw new Error('The helper\'s home folder is not known.');

  /* the guards, before anything is asked of Asana */
  const sw = AW.readStageSwitch(AW.stageSwitchFile(home));
  if (sw.on) throw new Error('stage-write.json already says on. The proof comes before the switch: nothing was done.');
  if (await o.helperUp()) throw new Error('The helper is running. Stop it first, so nothing reads the task mid-proof. Nothing was done.');
  if (typeof call !== 'function') throw new Error('The helper has no Asana token, so there is nothing to prove with.');

  const read = () => AW.stageRecord(call, TASK, PROJECT);
  const start = await read();
  if (start.name.indexOf(NAME) !== 0) throw new Error('Task ' + TASK + ' is not the test listing: its name does not start with "' + NAME + '". Nothing was done.');
  if (!start.inProject) throw new Error('The test listing\'s task is not in the NYC Listings project. Nothing was done.');
  if (start.completed) throw new Error('The test listing\'s task is marked complete. Nothing was done.');
  if (!start.section) throw new Error('The test listing\'s task has no section. Nothing was done.');
  const already = inGraveyard(start);
  if (already && !again) throw new Error('Nothing to prove: the test listing is already in the Graveyard. Put it back in Asana by hand first, which fires that stage\'s rules (or run "again" to only look). Nothing was done.');
  if (!already && !MOVES.allowedFrom('lost', start.stage)) throw new Error('The test listing is in ' + (start.stage || 'no stage') + '; the proof moves it from Prep or Live. Put it back in Asana by hand first. Nothing was done.');

  say('The proof, on "' + start.name + '" (task ' + TASK + ')' + (already ? ', which is already in the Graveyard: nothing will be moved' : '') + '.');
  say('It starts at: ' + where(start) + '; ' + start.followers.length + ' follower(s), ' + start.subtasks.length + ' subtask(s), ' + start.comments + ' comment(s), ' + (start.completed ? 'complete' : 'not complete') + '.');

  const found = [], looks = [];
  let moved = false, stopped = null;
  if (!already) {
    try {
      const r = await AW.writeStage(TASK, PROJECT, { section: MOVES.of('lost').section }, { call, sections: new Map(), allowed: s => MOVES.allowedFrom('lost', s) });
      moved = !!r.wrote.section;
      say('The move: the task went into the Graveyard section (the status is never written here).');
    } catch (e) {
      stopped = 'the move failed: ' + AW.fullReason(e);
      found.push('The move failed: ' + AW.fullReason(e));
      say('The move FAILED. ' + AW.fullReason(e) + '.');
    }
  }

  /* three looks, 5, 15 and 30 seconds after the move; each is compared with the baseline taken before it */
  if (!stopped) {
    let at = 0;
    for (const s of LOOKS) {
      await sleep((s - at) * 1000); at = s;
      const now = await read();
      const diffs = differences(start, now);
      looks.push({ seconds: s, status: now.status, section: now.section, differences: diffs });
      say('At ' + s + ' s the status is ' + (now.status || '(none)') + ' and the section is ' + (now.section || '(none)') + '.');
      if (diffs.length) diffs.forEach(d => { found.push('At ' + s + ' s: ' + d); say('   DIFFERENCE: ' + d); });
      else say('   Followers, subtasks, comments and completion unchanged.');
    }
  }

  const ok = !stopped && !found.length;
  say('');
  say('The test listing stays in Graveyard.');
  if (ok) say('The proof was quiet: ' + (already ? 'nothing moved, ' : 'one move, ') + looks.length + ' looks, nothing added or changed. Check the watching inbox, then look at the task in Asana. Asana\'s own rule set the status to ' + (looks[looks.length - 1].status || '(none)') + '.');
  else say('The proof was NOT clean' + (stopped ? ' (' + stopped + ')' : '') + '. Leave the switch as it is and tell Matt.' + (found.length ? '\n' + found.map(f => '  - ' + f).join('\n') : ''));
  return { ok, moved, looks, differences: found, start };
}

/* the command line: the real helper's home, token and port check; deps are a test's stand-ins */
async function main(argv, deps) {
  const d = deps || {};
  const mode = modeOf(argv);
  let home = d.home, call = d.call;
  if (!d.call) {
    const cfg = require('./config.js').loadConfig();
    home = home || cfg.home || require('./config.js').home();
    call = require('./notices.js').proof(AW.stageCaller(cfg), cfg, 'a proof by hand', { writes: 1, extra: require('./notices.js').PREP });
  }
  return prove({ again: mode === 'again', call, home, helperUp: d.helperUp || (() => require('./backfill.js').helperAnswering()), say: d.say, sleep: d.sleep });
}

if (require.main === module) main(process.argv.slice(2)).then(r => process.exit(r.ok ? 0 : 1)).catch(e => { console.log(e.message); process.exit(1); });

module.exports = { prove, main, modeOf, differences, TASK, PROJECT, NAME, LOOKS };
