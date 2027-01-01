/* ============================================================
   STATUS PROVE: filling in a blank Listing Status, proven on the test listing before the Errors page's button is let loose (question 15, 0068).

   A script that writes to Asana by hand, so a person runs it, with the desktop app stopped and after a backup.

     node helper/status-prove.js     about 5 minutes: at most four writes, each looked at

   The button gives a task the status of the section it is already in. This asks the one thing the code cannot: does Asana then do anything else, such
   as move the task, build a checklist, add a follower or post a comment? The test listing cannot sit in TJ New Dev (New York has no such section), so
   it is asked in the Graveyard, a section that makes nothing of its own. Where TJ New Dev has a rule of its own, this cannot see it: the first real
   press is watched with stage-look.js.

   It works on ONE task and cannot be pointed at another: 1221427282771698 in the NYC Listings project 1209188026968555. It takes nothing from the
   command line. It refuses, with nothing written, while the desktop app answers on 127.0.0.1:47610, and unless the task is "1 Test St - 1A", in
   In Prep to List, not complete, with its status and its Exclusive Date filled (a blank date would bring a second checklist on the way back).

     1. record the task (nothing written)
     2. the move into the Graveyard (writeStage)
     3. its Listing Status cleared (proofStatus in asana-write.js, which knows this one task)
     4. its Listing Status filled with Graveyard: the write being proven
     5. the move back to In Prep to List
   After each, looks at 5, 15, 30 and 60 seconds: only the step's own change may differ. Each write goes through a gate that passes that one and no
   other. At the first difference it stops, writes nothing more, deletes nothing, and says where the task is and what to do. It cannot see an email.
   The database is never read or written.

     prove({ call, helperUp, say, sleep, now }) → { ok, stop, found, writes }   (stop: a key of STOPS, or null)
   ============================================================ */
'use strict';

const AW = require('./asana-write.js');
const MAP = require('../assets/js/asana-map.js');
const FX = require('../assets/js/asana-fix.js');
const { differences, ownStory } = require('./fix-prove.js');
const { setAside, TASK, PROJECT, NAME } = require('./prep-prove.js');
const { findField } = require('./asana/allow.js');

const PREP = 'In Prep to List', GRAVE = 'Graveyard', STATUS = 'Listing Status';
const LOOKS = [5, 15, 30, 60], LAG = 5;     // seconds after a write; Asana's rule may set the status a little after a move
const SECTION = 'The section in NYC Listings';   // prep-prove.js's name for it, in differences() only
const USAGE = 'node helper/status-prove.js     the proof on the test listing, about 5 minutes';
const BACK = 'In Asana, check that its Exclusive Date is filled, then move it to In Prep to List';
const STOPS = {
  'step 1': 'Nothing was written. Nothing to do.',
  'step 2': 'It is in In Prep to List or the Graveyard. In the Graveyard: ' + BACK + '.',
  'step 3': 'It should be in the Graveyard, its status perhaps blank. ' + BACK + '.',
  'step 4': 'It should be in the Graveyard, its status perhaps blank. ' + BACK + '. The button must not go live.',
  'step 5': 'It is in the Graveyard or In Prep to List. In the Graveyard: ' + BACK + '.'
};
const same = (a, b) => MAP.norm(a) === MAP.norm(b);

async function prove(o) {
  const say = o.say || console.log, sleep = o.sleep || (ms => new Promise(r => setTimeout(r, ms))), clock = o.now || (() => new Date());
  if (['task', 'taskGid', 'project', 'projectGid'].some(k => o[k] !== undefined)) throw new Error('This proof runs on the test listing only.');
  if (await o.helperUp()) throw new Error('The desktop app is running. Stop it first, so nothing reads the task mid-proof. Nothing was done.');
  if (typeof o.call !== 'function') throw new Error('The desktop app has no Asana sign-in, so there is nothing to prove with.');

  /* the gate: every read passes; a write only when its step allows that very one, once */
  const writes = [];
  let may = null, sections = [];
  const call = async (method, p, body, until, again) => {
    if (method !== 'GET') {
      const ok = may && may(method, p, body); may = null;
      if (!ok) throw new Error('The proof does not let that write through');
      writes.push(clock().toISOString());
      return o.call(method, p, body, until, again);
    }
    const out = await o.call(method, p, body, until);
    if (Array.isArray(out) && /\/sections/.test(p)) sections = out;
    return out;
  };
  const record = () => AW.stageRecord(call, TASK, PROJECT, { who: true, full: true, list: true });
  const read = async () => { try { return await record(); } catch (e) { return record(); } };
  const result = { ok: false, stop: null, found: [], writes };
  const finish = (stop, why) => {
    result.stop = stop; result.found = result.found.concat(why || []);
    say(''); say('The proof STOPPED at ' + stop + '. Nothing more was written and nothing was deleted. Tell Matt.');
    result.found.forEach(f => say('  - ' + f));
    say(STOPS[stop]);
    return result;
  };

  let base, me;
  try { base = await read(); me = await AW.accountOf(call); } catch (e) { return finish('step 1', 'The first read of the task failed: ' + AW.fullReason(e)); }
  const refuse = why => { throw new Error(why + ' Nothing was done.'); };
  const named = name => (findField(Object.keys(base.fields).map(n => ({ name: n })), name) || {}).name;
  if (!(base.name === NAME || base.name.indexOf(NAME + ' ') === 0)) refuse('Task ' + TASK + ' is not the test listing: its name does not start with "' + NAME + '".');
  if (!base.inProject) refuse('The test listing\'s task is not in the NYC Listings project.');
  if (base.completed) refuse('The test listing\'s task is marked complete.');
  if (!same(base.section, PREP)) refuse('The test listing is in ' + (base.section || 'no section') + '; the proof starts from In Prep to List.');
  if (!base.status) refuse('The test listing has no Listing Status.');
  if (!base.fields[named(FX.asanaField('exclusiveOn'))]) refuse('The test listing\'s Exclusive Date is blank: moving it back would bring a second checklist.');
  const status = named(STATUS), known = base.list.map(s => s.gid), first = base, mine = {};
  say('The proof, on "' + base.name + '". About 5 minutes.');
  say('1. It starts in ' + base.section + ', status ' + base.status + '; ' + base.subtasks.length + ' subtask(s), ' + base.followers.length + ' follower(s), ' + base.comments + ' comment(s).');

  /* one step: its write, then its looks. want: the section and the status it must hold. → true, or false with result.found filled */
  async function step(words, allow, write, want, names) {
    say(words + ', at ' + clock().toISOString().slice(0, 19).replace('T', ' ') + ' UTC.');
    may = allow;
    try { await write(); } catch (e) { result.found.push('It did not go through, or gave no clear answer: ' + AW.fullReason(e)); may = null;
      // it may have landed all the same: say where the task is now, reading only
      try { const r = await read(); result.found.push('Asana now shows it in ' + (r.section || 'no section') + ', status ' + (r.status || '(none)') + ', ' + r.subtasks.length + ' subtask(s)'); } catch (x) { result.found.push('Where the task is now could not be read'); }
      return false;
    } finally { may = null; }
    let at = 0, rec = null, pair = null;
    for (const s of LOOKS) {
      await sleep((s - at) * 1000); at = s;
      try { rec = await read(); } catch (e) { result.found.push('The look at ' + s + ' s failed twice: ' + AW.fullReason(e)); return false; }
      pair = setAside(base, rec, me, known);
      const own = { me, mine: {} }; names.forEach(n => { own.mine[n] = (mine[n] || []).slice(-1)[0]; });
      const d = differences(pair[0], pair[1], names, own);
      if (!same(rec.section, want.section)) d.push('The section is ' + (rec.section || '(none)'));
      if (s > LAG && !(want.status === null ? !rec.status : same(rec.status, want.status))) d.push('The status is ' + (rec.status || '(none)'));
      say('   At ' + s + ' s: section ' + (rec.section || '(none)') + ', status ' + (rec.status || '(none)') + '; ' + (d.length ? d.join('; ') : 'nothing else differs') + '.');
      if (d.length) { result.found = result.found.concat(d); return false; }
    }
    names.forEach(n => { mine[n] = ownStory(mine[n], pair[0], pair[1], n, me); });
    base = rec;
    return true;
  }
  const into = word => (method, p) => { const s = sections.find(x => x && same(x.name, word)); return !!s && AW.isSectionMove(method, p, s.gid); };
  const oneStatus = blank => (method, p, body) => {
    const f = body && body.data && body.data.custom_fields, v = f && Object.values(f);
    return p.split('?')[0] === '/tasks/' + TASK && !!f && Object.keys(body.data).length === 1 && v.length === 1 && (v[0] === null) === blank;
  };
  const move = (word, from) => async () => {
    const r = await AW.writeStage(TASK, PROJECT, { section: word }, { call, sections: new Map(), fromSection: [from] });
    if (!r.wrote.section) throw new Error('The task was there already');
  };

  if (!await step('2. The move into the Graveyard', into(GRAVE), move(GRAVE, PREP), { section: GRAVE, status: GRAVE }, [status, SECTION])) return finish('step 2');
  if (!await step('3. Its Listing Status cleared', oneStatus(true), () => AW.proofStatus(call, false), { section: GRAVE, status: null }, [status])) return finish('step 3');
  if (!await step('4. Its Listing Status filled in with Graveyard: the write being proven', oneStatus(false), () => AW.proofStatus(call, true), { section: GRAVE, status: GRAVE }, [status])) return finish('step 4');
  // the way back is loud when the date is blank: it is read once more, a moment before
  if (!base.fields[named(FX.asanaField('exclusiveOn'))]) return finish('step 5', 'The Exclusive Date is blank now, so the task was not moved back');
  if (!await step('5. The move back to In Prep to List', into(PREP), move(PREP, GRAVE), { section: PREP, status: PREP }, [status, SECTION])) return finish('step 5');

  result.ok = true;
  say('');
  say('The proof passed: ' + writes.length + ' writes. The status went in and nothing else changed: ' + base.subtasks.length + ' subtask(s) (' + first.subtasks.length + ' before), ' + base.followers.length + ' follower(s), ' + base.comments + ' comment(s).');
  say('The task is back in In Prep to List.');
  return result;
}

/* the command line; deps are a test's stand-ins */
async function main(argv, deps) {
  if ((argv || []).length) throw new Error('This proof runs on the test listing only and takes nothing else.\n' + USAGE);
  const d = deps || {}, cfg = d.call ? null : require('./config.js').loadConfig(), call = d.call || require('./notices.js').proof(AW.stageCaller(cfg), cfg, 'a proof by hand', { writes: 4, extra: require('./notices.js').PREP });
  return prove({ call, helperUp: d.helperUp || (() => require('./backfill.js').helperAnswering()), say: d.say, sleep: d.sleep, now: d.now });
}

if (require.main === module) main(process.argv.slice(2)).then(r => process.exit(r.ok ? 0 : 1)).catch(e => { console.log(e.message); process.exit(1); });

module.exports = { prove, main, STOPS, LOOKS };
