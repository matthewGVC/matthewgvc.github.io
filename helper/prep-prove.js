/* ============================================================
   PREP PROVE — the proof of "We're getting it ready to relist" on the test listing (R11b): Active back to In Prep to List, quietly.

   A script that writes to Asana by hand, so it is run by a person, only after MATT'S OWN OK FOR THIS PROOF, with the desktop app stopped and after a
   backup. That OK has to cover putting the task back by hand if it stops half-way (STOPS, below). If Asana's rule does not act as read, the test
   task gets another twenty subtasks and the people on them are emailed before this can stop.

     node helper/prep-prove.js     about 14 minutes: at most three writes, each looked at

   It works on ONE task and cannot be pointed at another: 1221427282771698 (the test listing) in the NYC Listings project 1209188026968555. It takes
   no task, project or file from the command line. It refuses, with nothing written, while the desktop app answers on 127.0.0.1:47610, when
   stage-write.json already has "prep" or fix-write.json is on (the proof comes before both), and when the task's name, project, completion or section
   is not what it expects: "1 Test St - 1A", in In Prep to List, not complete.

     1. record the task (nothing written)
     2. the move into Active, from In Prep to List only; looks at 5, 15, 30 and 60 seconds and 5 minutes
     3. the new move with the date blank: it must be refused in the app's own words, and no write is let through (skipped when the date is filled)
     4. today's date into its Exclusive Date, through the app's own writer (writeFixRow, on a made-up row); looks at 5 to 60 seconds (skipped when filled)
     5. the new move, as the app makes it: writeStage with prepOptions('NYC', 'sale', 'list')
     6. looks at 5, 15, 30 and 60 seconds and 5 minutes, each against step 4's last look: no new subtask, follower, comment or anything else
   7, the inboxes, is done by a person afterwards: this cannot see an email. It prints the time of every write for that.

   Each write goes through a gate that knows what the step may write (one section move into the section named, or the one date) and passes nothing else;
   three writes in all. It never writes a Listing Date or a price, never touches a subtask and deletes nothing. The database is never
   read or written, so the listing's own marker (relistAt) is not proven here. At the first difference it stops, writes nothing more and
   says where the task is and what to do. The one rule: NEVER MOVE THE TASK TO IN PREP TO LIST WHILE ITS EXCLUSIVE DATE IS BLANK.

     prove({ call, home, helperUp, say, sleep, now }) → { ok, stop, found, blankProven, mayHaveLanded, newSubtasks, writes, last }   (stop: a key of STOPS, or null)
     setAside(base, now, me, known) → [base, now] made ready for fix-prove.js's differences(): this project's section taken out of `places`, and the two
       stories of a move (this account's section change; the rule's status change, whoever Asana says it is from) written as changes of two fields of ours,
       so the one rule about the stories Asana takes back (fix-prove.js, storyLines) covers them and nothing else. known: the numbers of step 1's stories
     main(argv, deps)   the command line; deps are a test's stand-ins
   ============================================================ */
'use strict';

const path = require('path');
const AW = require('./asana-write.js');
const MAP = require('../assets/js/asana-map.js');
const MOVES = require('../assets/js/stage-moves.js');
const FX = require('../assets/js/asana-fix.js');
const { differences, ownStory } = require('./fix-prove.js');
const { findField } = require('./asana/allow.js');

/* the one task this script may ever touch */
const TASK = '1221427282771698';      // the test listing's task (docs/HANDOFF-stage-5.md)
const PROJECT = '1209188026968555';   // NYC Listings
const NAME = '1 Test St - 1A';
const PREP = MOVES.of('to-prep').section, ACTIVE = MOVES.of('back-active').section;   // the two sections, as the move table names them
const STATUS = 'Listing Status';
const LOOKS = [5, 15, 30, 60], LONG = LOOKS.concat([300]);   // seconds after a write
const SECTION = 'The section in NYC Listings';   // a name for differences() only: no such field
const STATUS_LAG = 5;                 // Asana's rule sets the status a second or two after the move: at the first look it may still be the old one
const MOST = 3;                       // writes in all
const USAGE = 'node helper/prep-prove.js     the proof on the test listing, about 14 minutes';

/* where a stop leaves the task, and what to do */
const BACK = 'Put it back (below)';
const STOPS = {
  'step 1': { where: 'In Prep to List', date: 'as it was', todo: 'Nothing' },
  'step 2, refused': { where: 'In Prep to List', date: 'as it was', todo: 'Nothing' },
  'step 2, no clear answer': { where: 'either section', date: 'as it was', todo: 'In In Prep to List: nothing. In Active: ' + BACK },
  'step 2, a look': { where: 'Active', date: 'as it was, so probably blank', todo: BACK },
  'step 3': { where: 'Active (no write was let through)', date: 'blank', todo: BACK + '. The code is wrong: this waits' },
  'step 4, refused': { where: 'Active', date: 'blank', todo: BACK },
  'step 4, no clear answer': { where: 'Active', date: 'either', todo: 'Read it, then: ' + BACK },
  'step 4, a look': { where: 'Active', date: 'filled', todo: 'Leave the date. Wait until nothing new has appeared for five minutes, then: ' + BACK },
  'step 5, refused': { where: 'Active', date: 'filled', todo: BACK + ', once the reason is understood' },
  'step 5, no clear answer': { where: 'either section', date: 'filled', todo: 'In In Prep to List: nothing. In Active: ' + BACK },
  'step 6, a look': { where: 'In Prep to List', date: 'filled', todo: 'Nothing to move. This waits' }
};
const RULE = 'Read the task in Asana first: its section and its date. Never move it to In Prep to List while its Exclusive Date is blank.';
const PUT_BACK = 'Put it back, by hand in Asana: (1) if the date is blank, fill in today\'s; (2) wait a minute and read the task again, to see that the date is there; (3) only then move it to In Prep to List; (4) look again after five minutes. ' +
  'If the date can\'t be filled, leave the task in Active and tell Matt. New subtasks are deleted only on Matt\'s word. Don\'t run this proof again without his OK.';

function modeOf(argv) {
  if ((argv || []).length) throw new Error('This proof runs on the test listing only and takes nothing else.\n' + USAGE);
  return 'first';
}

const copy = x => JSON.parse(JSON.stringify(x));
/* the header says */
function setAside(base, now, me, known) {
  const out = [copy(base), copy(now)];
  out.forEach(r => { r.places = r.places.map(p => (p.gid.indexOf(PROJECT + '/') === 0 ? { gid: PROJECT, project: p.project, section: null } : p)); });
  out.forEach(r => { r.list = r.list.map(s => (s.kind === 'section_changed' && s.by === me ? Object.assign(s, { kind: 'section_custom_field_changed', field: SECTION })
    : s.field && known.indexOf(s.gid) === -1 && findField([{ name: s.field }], STATUS) ? Object.assign(s, { by: me }) : s)); });
  return out;
}

async function prove(o) {
  const say = o.say || console.log, sleep = o.sleep || (ms => new Promise(r => setTimeout(r, ms))), clock = o.now || (() => new Date());
  if (o.task !== undefined || o.taskGid !== undefined || o.project !== undefined || o.projectGid !== undefined) throw new Error('This proof runs on the test listing only.');
  if (!o.home) throw new Error('The desktop app\'s home folder is not known.');

  /* the guards, before anything is asked of Asana */
  if ('prep' in AW.readStageSwitch(AW.stageSwitchFile(o.home))) throw new Error('stage-write.json already says prep. The proof comes before that word: nothing was done.');
  if (AW.readFixSwitch(AW.fixSwitchFile(o.home)).on) throw new Error('Changing dates is switched on (fix-write.json). The proof runs with it off: nothing was done.');
  if (await o.helperUp()) throw new Error('The desktop app is running. Stop it first, so nothing reads the task mid-proof. Nothing was done.');
  if (typeof o.call !== 'function') throw new Error('The desktop app has no Asana sign-in, so there is nothing to prove with.');

  /* the gate: every read passes; a write passes only when the step it belongs to allows that very one, once, and never a fourth */
  const writes = [];
  let may = null, tried = 0, sections = null;
  const call = async (method, p, body, until, again) => {
    if (method !== 'GET') {
      tried++;
      const ok = may && writes.length < MOST && may(method, p, body);
      may = null;
      if (!ok) throw new Error('The proof does not let that write through');
      writes.push({ method, at: clock().toISOString() });
      return o.call(method, p, body, until, again);
    }
    const out = await o.call(method, p, body, until);
    if (Array.isArray(out) && /sections/.test(p)) sections = out;
    return out;
  };
  const moveInto = word => (method, p) => { const s = (sections || []).find(x => x && MAP.norm(x.name) === MAP.norm(word)); return !!s && AW.isSectionMove(method, p, s.gid); };
  const oneDate = gid => (method, p, body) => { const f = body && body.data && body.data.custom_fields; return !!f && Object.keys(body.data).length === 1 && Object.keys(f).join() === String(gid); };

  const result = { ok: false, stop: null, found: [], blankProven: false, mayHaveLanded: false, newSubtasks: [], writes, last: null };
  const record = () => AW.stageRecord(call, TASK, PROJECT, { who: true, full: true, list: true });
  const read = async () => { try { return await record(); } catch (e) { return await record(); } };
  const time = () => clock().toISOString().slice(0, 19).replace('T', ' ') + ' UTC';
  const nameOf = rec => (findField(Object.keys(rec.fields).map(name => ({ name })), FX.asanaField('exclusiveOn')) || {}).name;
  const dateOf = rec => { const v = rec.fields[nameOf(rec)]; return v ? String(v).slice(0, 10) : null; };
  let start = null, me = null;
  const mine = {};   // the first move's own stories, by number, once its looks came out clean
  const finish = (stop, why) => {
    result.stop = stop; result.found = result.found.concat(why || []);
    if (start && result.last) result.newSubtasks = result.last.subtasks.filter(s => !start.subtasks.some(x => x.gid === s.gid)).map(s => ({ name: s.name, assignee: s.assignee }));
    if (!stop) { result.ok = true; return result; }
    const row = STOPS[stop];
    say('');
    say('The proof STOPPED at ' + stop + '. Nothing more was written and nothing was deleted. Leave the switch off and tell Matt.');
    result.found.forEach(f => say('  - ' + f));
    say('Where the task should be: ' + row.where + '. Its Exclusive Date: ' + row.date + '. What to do: ' + row.todo + '.');
    if (result.newSubtasks.length) say('New subtasks: ' + result.newSubtasks.map(s => s.name + ' (' + (s.assignee || 'nobody') + ')').join(', ') + '.');
    if (writes.length) say(RULE);
    if (row.todo.indexOf(BACK) !== -1) say(PUT_BACK);
    return result;
  };

  /* step 1 */
  try { start = await read(); me = await AW.accountOf(call); }
  catch (e) { return finish('step 1', 'The first read of the task failed: ' + AW.fullReason(e)); }
  result.last = start;
  const refuse = why => { throw new Error(why + ' Nothing was done.'); };
  if (!(start.name === NAME || start.name.indexOf(NAME + ' ') === 0)) refuse('Task ' + TASK + ' is not the test listing: its name does not start with "' + NAME + '".');
  if (!start.inProject) refuse('The test listing\'s task is not in the NYC Listings project.');
  if (start.completed) refuse('The test listing\'s task is marked complete.');
  if (MAP.norm(start.section) !== MAP.norm(PREP)) refuse('The test listing is in ' + (start.section || 'no section') + '; the proof starts from In Prep to List.');
  const filled = dateOf(start) !== null, known = start.list.map(s => s.gid);
  const statusName = (findField(Object.keys(start.fields).map(name => ({ name })), STATUS) || { name: STATUS }).name, ours = [statusName, SECTION];
  const isIn = word => MAP.norm(result.last.section) === MAP.norm(word);   // where the task was when it was last read
  say('The proof, on "' + start.name + '" (task ' + TASK + '). It takes about 14 minutes.');
  say('1. It starts in ' + start.section + ', status ' + (start.status || '(none)') + ', Exclusive Date ' + (dateOf(start) || 'blank') + '; ' + start.subtasks.length + ' subtask(s), ' + start.followers.length + ' follower(s), ' + start.comments + ' comment(s).');

  /* the looks after a write. moved: the section it should be in now, when the write was a move. → the last record, or null with result.found filled */
  async function looks(base, seconds, moved, more) {
    let at = 0, rec = null;
    for (const s of seconds) {
      await sleep((s - at) * 1000); at = s;
      try { rec = await read(); }
      catch (e) { result.found.push('The look at ' + s + ' s failed twice: ' + AW.fullReason(e)); say('   At ' + s + ' s the look failed twice.'); return null; }
      result.last = rec;
      const pair = moved ? setAside(base, rec, me, known) : [base, rec], own = { me, mine: {} }; ours.forEach(n => { own.mine[n] = (mine[n] || []).slice(-1)[0]; });
      const d = (moved ? differences(pair[0], pair[1], ours, own) : differences(base, rec, [nameOf(base)])).concat(more ? more(rec) : []);
      if (moved) {
        if (MAP.norm(rec.section) !== MAP.norm(moved)) d.push('The section is ' + (rec.section || '(none)'));
        if (MAP.norm(rec.status) !== MAP.norm(moved) && s > STATUS_LAG) d.push('The status is ' + (rec.status || '(none)'));
      }
      say('   At ' + s + ' s: status ' + (rec.status || '(none)') + ', section ' + (rec.section || '(none)') + '; ' + (d.length ? d.join('; ') : 'nothing else differs') + '.');
      if (d.length) { result.found = result.found.concat(d); return null; }
    }
    return rec;
  }
  /* one section move. → 'done', 'refused' or 'unclear' */
  async function move(word, opts) {
    may = moveInto(word);
    const n = writes.length;
    try {
      const r = await AW.writeStage(TASK, PROJECT, { section: word }, Object.assign({ call, sections: new Map() }, opts));
      if (r.wrote.section) return 'done';
      result.found.push('The task was there already, so nothing was sent'); return 'refused';
    } catch (e) {
      result.found.push('The move did not go through: ' + AW.fullReason(e));
      return writes.length === n || (e.status >= 400 && e.status < 500) ? 'refused' : 'unclear';
    } finally { may = null; }
  }

  /* step 2 */
  say('2. The move into Active, at ' + time() + '.');
  let did = await move(ACTIVE, { fromSection: [PREP] });
  if (did !== 'done') return finish('step 2, ' + (did === 'refused' ? 'refused' : 'no clear answer'));
  const active = await looks(start, LONG, ACTIVE);
  if (!active) return finish(isIn(ACTIVE) ? 'step 2, a look' : 'step 2, no clear answer');
  { const pair = setAside(start, active, me, known); ours.forEach(n => { mine[n] = ownStory([], pair[0], pair[1], n, me); }); }
  let base = active;

  const opts = () => AW.prepOptions('NYC', 'sale', 'list');   // what the desktop app itself gives the writer
  /* step 3 */
  if (filled) say('3. Skipped: the Exclusive Date was filled in already. The blank date stop was NOT proven on the real task; it rests on the tests alone.');
  else {
    say('3. The new move with the date blank, at ' + time() + '. It must be refused.');
    const n = tried;
    let said = null;
    may = null;
    try { await AW.writeStage(TASK, PROJECT, { section: PREP }, Object.assign({ call, sections: new Map() }, opts())); } catch (e) { said = AW.plainReason(e); }
    if (tried !== n) return finish('step 3', 'It was not refused: a write was tried, and was not let through');
    if (said !== AW.STAGE_SAY.noDate) return finish('step 3', said ? 'It was refused with other words: ' + said : 'It was not refused');
    result.blankProven = true;
    say('   Refused: ' + said + '.');
  }

  /* step 4 */
  if (filled) say('4. Skipped: the Exclusive Date holds ' + dateOf(start) + '.');
  else {
    const at = clock(), day = FX.nyDay(at.getTime());
    say('4. Its Exclusive Date, ' + day + ', at ' + time() + '.');
    // the writer's own path: its row and its listing are made up here, so the database is never asked
    const db = { select: async table => (table === 'properties' ? [{ id: 'test', market: 'NYC', kind: 'sale', asana_gid: TASK }] : []) };
    const n = writes.length;
    let gid = null;
    const seeing = async (method, p, body, until) => {   // the field's own id comes from the read the writer makes
      const out = await call(method, p, body, until);
      if (method === 'GET' && out && out.custom_fields) { const f = findField(out.custom_fields, FX.asanaField('exclusiveOn')); if (f && gid === null) { gid = f.gid; may = oneDate(gid); } }
      return out;
    };
    try {
      await AW.writeFixRow({ id: 'proof', property_id: 'test', field: FX.FIELD, asana_field: FX.ASANA_FIELD, task_gid: TASK, value: { exclusiveOn: { from: null, to: day } }, asked_by: 'Proof', asked_at: at.toISOString() },
        { db, call: seeing, at, sw: { on: true, markets: ['NYC'] }, listings: { NYC: PROJECT }, countFile: path.join(o.home, 'prep-prove-count.json') });
    } catch (e) {
      const said = AW.fixReason(e), unclear = writes.length !== n && said === FX.SAY.maybe;
      return finish('step 4, ' + (unclear ? 'no clear answer' : 'refused'), 'The date did not go in: ' + said + ' (' + AW.fullReason(e) + ')');
    } finally { may = null; }
    base = await looks(active, LOOKS, null, rec => (dateOf(rec) === day ? [] : ['The Exclusive Date holds ' + (dateOf(rec) || 'nothing') + ', not ' + day]));
    if (!base) return finish('step 4, a look');
  }

  /* steps 5 and 6 */
  say('5. The new move, back to In Prep to List, at ' + time() + '.');
  did = await move(PREP, opts());
  if (did === 'refused') return finish('step 5, refused');
  if (did === 'unclear') { result.mayHaveLanded = true; say('   It may have landed: ' + result.found.pop() + '. The looks decide.'); }
  const end = await looks(base, LONG, PREP);
  if (!end) return finish(isIn(PREP) ? 'step 6, a look' : 'step 5, no clear answer');   // it names In Prep to List only when that is what was read last
  finish(null);
  say('');
  say('The proof passed as far as it can see: ' + writes.length + ' writes, and after the move back no new subtask, follower or comment, at any look.');
  if (!result.blankProven) say('The blank date stop was not proven on the real task.');
  say('7. Now the inboxes, by the times above: Matt\'s email, and the Asana inboxes of the people on the task. Any email from Asana means "Nobody is emailed" is not said, and Matt is told before anything is switched on.');
  say('The task is left in In Prep to List with its Exclusive Date filled. Leave the date there.');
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
    call = require('./notices.js').proof(AW.stageCaller(cfg), cfg, 'a proof by hand', { writes: 3, extra: require('./notices.js').PREP });
  }
  return prove({ call, home, helperUp: d.helperUp || (() => require('./backfill.js').helperAnswering()), say: d.say, sleep: d.sleep, now: d.now });
}

if (require.main === module) main(process.argv.slice(2)).then(r => process.exit(r.ok ? 0 : 1)).catch(e => { console.log(e.message); process.exit(1); });

module.exports = { prove, main, modeOf, setAside, TASK, PROJECT, NAME, LOOKS, LONG, STOPS, RULE, PUT_BACK };
