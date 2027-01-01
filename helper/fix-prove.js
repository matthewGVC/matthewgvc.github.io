/* ============================================================
   FIX PROVE — the proof of the dates, the zip and the Elliman link on the test listing (R9, D171).

   A script that writes to Asana by hand, so it is run by a person, only after MATT'S OWN OK FOR THIS PROOF is written in the handoff, with the
   desktop app stopped and after a backup. If a date fires one of Asana's rules, its email has gone before this can stop.

     node helper/fix-prove.js     about 18 minutes: nine steps, each filled, looked at for a minute, put back and looked at again

   It works on ONE task and cannot be pointed at another: 1221427282771698 (the test listing) in the NYC Listings project 1209188026968555. By a
   read it first checks that the task's name starts with "1 Test St - 1A", that it is not complete and that it is in that project. It takes no task,
   project or file from the command line. It refuses before Asana is asked anything while the desktop app answers on 127.0.0.1:47610, and
   while fix-write.json is on: the proof comes before the switch.

   Each write is the desktop app's own (asana-write.js, writeFixRow), so what is proven is what will run: one write of the named fields, checked.
   The database is never read or written: the writer is handed the test listing's own row, made up here. No Asana address, verb or path is in this file.
   The steps (STEPS): the exclusive's two dates, contract closing, offer accepted, contract signed, closed, two dates in one write, the zip, the link.
   A box that began blank and that the writer never clears (the exclusive's dates, the zip, the link) stays filled, and the report names it.

   At 5, 15, 30 and 60 seconds after every write the whole task is read (stageRecord, `full`): name, completion, every custom field, due date, assignee,
   every project and section, followers, each subtask with its tick, assignee and due date, and every story counted by kind. Only the fields written, and one
   "field changed" story for each, may differ. At the first other difference it stops, writes nothing more, deletes nothing, and says what appeared and what
   is left filled. It cannot see inboxes: Ilin's and Matt's are looked at afterwards. A read that fails is tried once more; a look that fails twice ends
   it as "not proven, do not rerun". A rule that acts only on a listing in another stage does not show here.

     prove({ call, home, helperUp, say, sleep, now }) → { ok, notProven, stoppedAt, found, left, steps }
     differences(base, now, names, own) → plain lines: what differs besides the custom fields named (`names`)
     ownStory(stack, from, now, name, me) → the stories of field `name` this script made and that still stand, oldest first

   ASANA FOLDS STORIES: when one account changes a field and soon changes it again, Asana takes its own earlier "field changed" story away (a change back
   leaves none) or rewrites it. So a script that writes a field a second time passes `own` = { me: the app's own account, mine: { field name: the
   number of the newest story of that field this script itself made } }, and stories are then compared one by one, by number (storyLines): that one story
   may be gone or rewritten, and one new one by the app's account may come for each field written. Any other story gone, new or rewritten still stops it.
   Without `own` (a zip fill, which writes a box once) stories are counted by kind and none may be missing.
     main(argv, deps)   the command line; deps are a test's stand-ins
   ============================================================ */
'use strict';

const path = require('path');
const AW = require('./asana-write.js');
const FX = require('../assets/js/asana-fix.js');
const { findField } = require('./asana/allow.js');

/* the one task this script may ever touch */
const TASK = '1221427282771698';      // the test listing's task (docs/HANDOFF-stage-5.md)
const PROJECT = '1209188026968555';   // NYC Listings
const NAME = '1 Test St - 1A';
const LOOKS = [5, 15, 30, 60];        // seconds after each write
/* what each step writes: days from today; two choices, so there is always one the task does not hold already */
const DAYS = { exclusiveOn: [-30, -31], exclusiveExpiresOn: [60, 61], ccOn: [45, 46], acceptedOfferOn: [-10, -11], contractOn: [-5, -6], closedOn: [-1, -2] };
const TEXT = { zip: ['10002', '10003'],   // Asana's Zip is a dropdown: both are on its list
  listingUrl: [FX.LINK + 'gvc-test', FX.LINK + 'gvc-test-2'] };
const STEPS = [['exclusiveOn'], ['exclusiveExpiresOn'], ['ccOn'], ['acceptedOfferOn'], ['contractOn'], ['closedOn'], ['ccOn', 'contractOn'], ['zip'], ['listingUrl']].map(keys => ({ keys }));
const USAGE = 'node helper/fix-prove.js     the proof on the test listing, about 18 minutes';

function modeOf(argv) {
  if ((argv || []).length) throw new Error('This proof runs on the test listing only and takes nothing else.\n' + USAGE);
  return 'first';
}

const show = v => (v === null || v === undefined || v === '' ? 'blank' : typeof v === 'string' ? v : JSON.stringify(v));
const stepWords = s => s.name + ' (' + (s.assignee || 'nobody') + (s.due ? ', due ' + s.due : '') + (s.completed ? ', ticked' : '') + ')';
const isField = s => /custom_field_changed$/.test(s.kind), ofField = (s, name) => isField(s) && !!s.field && !!findField([{ name: s.field }], name);
const goneLine = (n, k) => n + ' fewer of the story kind ' + k;
/* the stories of two records, one by one (records read with `list`). own: the header says */
function storyLines(base, now, names, own) {
  const out = [], was = new Map(base.list.map(s => [s.gid, s])), is = new Map(now.list.map(s => [s.gid, s])), tally = (list, say) => { const n = {}; list.forEach(s => { n[s.kind] = (n[s.kind] || 0) + 1; }); Object.keys(n).forEach(k => out.push(say(n[k], k))); };
  const made = (s, name) => ofField(s, name) && !!own.me && s.by === String(own.me);
  const ours = s => names.some(n => own.mine[n] === s.gid && made(s, n));
  tally(base.list.filter(s => !is.has(s.gid) && !ours(s)), goneLine);
  const fresh = now.list.filter(s => !was.has(s.gid)), left = fresh.filter(isField);
  names.forEach(n => { const i = left.findIndex(s => made(s, n)); if (i !== -1) left.splice(i, 1); });
  tally(fresh.filter(s => !isField(s)), (n, k) => n + ' new of the story kind ' + k);
  if (left.length) out.push(fresh.filter(isField).length + ' new stories of the kind custom_field_changed, for ' + names.length + ' field(s) written');
  // another field's words may be drawn afresh by Asana; the fields written are the ones that fold
  const other = base.list.filter(s => { const t = is.get(s.gid); return t && (t.kind !== s.kind || t.by !== s.by || (t.field || null) !== (s.field || null) || (t.text !== s.text && names.some(n => ofField(s, n)))) && !(ours(s) && ours(t)); });
  tally(other, (n, k) => n + ' rewritten of the story kind ' + k);
  return out;
}
/* after a write that came out clean: which stories of this field are ours and still there. Asana folds into the newest of them */
function ownStory(stack, from, now, name, me) {
  const is = new Set(now.list.map(s => s.gid)), was = new Set(from.list.map(s => s.gid));
  return (stack || []).filter(g => is.has(g)).concat(now.list.filter(s => !was.has(s.gid) && ofField(s, name) && s.by === String(me)).map(s => s.gid));
}
/* everything that differs between two full records, besides the custom fields in `names` and a "field changed" story for each of them */
function differences(base, now, names, own) {
  const out = [], differ = (word, a, b) => { if (JSON.stringify(a) !== JSON.stringify(b)) out.push('The ' + word + ' changed from ' + show(a) + ' to ' + show(b)); };
  differ('name', base.name, now.name);
  if (base.completed !== now.completed) out.push('The task is now ' + (now.completed ? 'complete' : 'not complete'));
  differ('due date', base.due, now.due);
  differ('assignee', base.assignee, now.assignee);
  const list = (word, a, b, words) => {
    b.filter(x => !a.some(y => y.gid === x.gid)).forEach(x => out.push('A new ' + word + ': ' + words(x)));
    a.filter(x => !b.some(y => y.gid === x.gid)).forEach(x => out.push('A ' + word + ' went: ' + words(x)));
    b.forEach(x => { const was = a.find(y => y.gid === x.gid); if (was && JSON.stringify(was) !== JSON.stringify(x)) out.push('A ' + word + ' changed: ' + words(was) + ' to ' + words(x)); });
  };
  list('project or section', base.places, now.places, x => x.project + ', section ' + (x.section || '(none)'));
  list('follower', base.followers, now.followers, x => x.name || x.gid);
  list('subtask', base.subtasks, now.subtasks, stepWords);
  Array.from(new Set(Object.keys(base.fields).concat(Object.keys(now.fields)))).filter(k => names.indexOf(k) === -1).forEach(k => differ('field ' + k, base.fields[k], now.fields[k]));
  if (own && base.list && now.list) return out.concat(storyLines(base, now, names, own));
  let field = 0;
  Array.from(new Set(Object.keys(base.stories).concat(Object.keys(now.stories)))).forEach(k => {
    const n = (now.stories[k] || 0) - (base.stories[k] || 0);
    if (/custom_field_changed$/.test(k) && n >= 0) field += n;
    else if (n) out.push(n > 0 ? n + ' new of the story kind ' + k : goneLine(-n, k));
  });
  if (field > names.length) out.push(field + ' new stories of the kind custom_field_changed, for ' + names.length + ' field(s) written');
  return out;
}

async function prove(o) {
  const say = o.say || console.log, sleep = o.sleep || (ms => new Promise(r => setTimeout(r, ms))), clock = o.now || (() => new Date());
  if (o.task !== undefined || o.taskGid !== undefined || o.project !== undefined || o.projectGid !== undefined) throw new Error('This proof runs on the test listing only.');
  if (!o.home) throw new Error('The desktop app\'s home folder is not known.');

  /* the guards, before anything is asked of Asana */
  if (AW.readFixSwitch(AW.fixSwitchFile(o.home)).on) throw new Error('Changing dates is already switched on (fix-write.json). The proof comes before that: nothing was done.');
  if (await o.helperUp()) throw new Error('The desktop app is running. Stop it first, so nothing reads the task mid-proof. Nothing was done.');
  if (typeof o.call !== 'function') throw new Error('The desktop app has no Asana sign-in, so there is nothing to prove with.');

  const record = () => AW.stageRecord(o.call, TASK, PROJECT, { who: true, full: true, list: true });
  const read = async () => { try { return await record(); } catch (e) { return await record(); } };
  const result = { ok: false, notProven: false, stoppedAt: null, found: [], left: [], steps: [] };
  let base, me = null;
  const mine = {};   // field name → the stories of it this proof made, by number
  try { base = await read(); me = await AW.accountOf(o.call); }
  catch (e) { result.notProven = true; say('Not proven: the first read of the task failed (' + AW.fullReason(e) + '). Nothing was written.'); return result; }
  const refuse = why => { throw new Error(why + ' Nothing was done.'); };
  if (!(base.name === NAME || base.name.indexOf(NAME + ' ') === 0)) refuse('Task ' + TASK + ' is not the test listing: its name does not start with "' + NAME + '".');
  if (base.completed) refuse('The test listing\'s task is marked complete.');
  if (!base.inProject) refuse('The test listing\'s task is not in the NYC Listings project.');
  say('The proof, on "' + base.name + '" (task ' + TASK + '), section ' + (base.section || '(none)') + ', status ' + (base.status || '(none)') + '. It takes about 18 minutes.');

  /* the writer's own path: its row and its listing are made up here, so the database is never asked */
  const db = { select: async table => (table === 'properties' ? [{ id: 'test', market: 'NYC', kind: 'sale', asana_gid: TASK }] : []) };
  const write = value => { const at = clock(); return AW.writeFixRow({ id: 'proof', property_id: 'test', field: FX.FIELD, asana_field: FX.ASANA_FIELD, task_gid: TASK, value, asked_by: 'Proof', asked_at: at.toISOString() },
    { db, call: o.call, at, sw: { on: true, markets: ['NYC'] }, listings: { NYC: PROJECT }, countFile: path.join(o.home, 'fix-prove-count.json') }); };
  // the field as this task spells it ("📍 Zip Code" is the zip too), found the way the writer finds it
  const nameOf = (rec, k) => (findField(Object.keys(rec.fields).map(name => ({ name })), FX.asanaField(k)) || { name: FX.asanaField(k) }).name;
  const held = (rec, k) => { const v = rec.fields[nameOf(rec, k)]; return v === null || v === undefined || v === '' ? null : FX.TABLE[k].date ? String(v).slice(0, 10) : String(v); };
  const today = Date.parse(FX.nyDay(clock().getTime()) + 'T12:00:00Z');
  const pick = (k, now) => (DAYS[k] ? DAYS[k].map(n => new Date(today + n * 864e5).toISOString().slice(0, 10)) : TEXT[k]).find(v => v !== now);
  const words = value => Object.keys(value).map(k => FX.label(k, 'sale') + ' ' + show(value[k].from) + ' to ' + show(value[k].to)).join(' and ');

  /* one write and its four looks. → the last record, or null when the proof is over */
  async function one(from, value) {
    const keys = Object.keys(value), names = keys.map(k => nameOf(from, k)), over = why => { result.stoppedAt = keys; result.found = result.found.concat(why); return null; };
    let bad = null, last = null, at = 0;
    try { await write(value); say('Wrote ' + words(value) + '.'); }
    catch (e) { bad = 'The write of ' + words(value) + ' did not go through: ' + AW.fixReason(e) + ' (' + AW.fullReason(e) + ')'; say(bad + '. The looks follow anyway.'); }
    for (const s of LOOKS) {
      await sleep((s - at) * 1000); at = s;
      try { last = await read(); }
      catch (e) { result.notProven = true; result.last = last || from; result.blind = names; say('The look at ' + s + ' s failed: ' + AW.fullReason(e) + '.'); return over('Not proven, do not rerun: look at the task in Asana'); }
      const own = { me, mine: {} }; names.forEach(n => { own.mine[n] = (mine[n] || []).slice(-1)[0]; });
      const d = differences(from, last, names, own).concat(bad ? [] : keys.filter(k => !FX.same(held(last, k), value[k].to)).map(k => 'The field ' + FX.asanaField(k) + ' holds ' + show(held(last, k)) + ', not ' + show(value[k].to)));
      say('   At ' + s + ' s: ' + (d.length ? d.join('; ') : 'nothing else differs') + '.');
      if (d.length) { result.last = last; return over((bad ? [bad] : []).concat(d)); }
    }
    if (bad) { result.last = last; return over(bad); }
    names.forEach(n => { mine[n] = ownStory(mine[n], from, last, n, me); });
    result.steps.push({ keys, stories: Object.keys(last.stories).filter(k => last.stories[k] !== from.stories[k]) });
    return last;
  }

  let rec = base;
  for (const s of STEPS) {
    const fill = {}, back = {};
    s.keys.forEach(k => { const now = held(rec, k); fill[k] = { from: now, to: pick(k, now) }; if (now !== null || FX.TABLE[k].clear) back[k] = { from: fill[k].to, to: now }; });
    rec = await one(rec, fill);
    if (rec && Object.keys(back).length) rec = await one(rec, back);
    if (!rec) break;
  }

  const end = rec || result.last || null;
  // a look that failed says nothing of the write before it, so its boxes are named too: somebody has to look at them
  if (end) result.left = FX.KEYS.map(k => [k, nameOf(base, k)]).filter(x => (result.blind || []).indexOf(x[1]) !== -1 || !FX.same(held(end, x[0]), held(base, x[0]))).map(x => x[1]);
  delete result.last; delete result.blind;
  result.ok = !!rec && !result.found.length;
  say('');
  if (result.ok) say('The proof passed: nothing but the fields written changed, at any look. Now look at the task in Asana, and at Matt\'s and Ilin\'s inboxes: this can\'t see an email.');
  else say('The proof did NOT pass. Nothing more was written and nothing was deleted. Leave the switch off and tell Matt.' + (result.notProven ? ' Not proven, do not rerun: look at the task in Asana.' : '') + '\n' + result.found.map(f => '  - ' + f).join('\n'));
  if (result.left.length) say('Left different from the start, to put back by hand in Asana: ' + result.left.join(', ') + '.');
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
    call = require('./notices.js').proof(AW.stageCaller(cfg), cfg, 'a proof by hand', { writes: 18 });
  }
  return prove({ call, home, helperUp: d.helperUp || (() => require('./backfill.js').helperAnswering()), say: d.say, sleep: d.sleep, now: d.now });
}

if (require.main === module) main(process.argv.slice(2)).then(r => process.exit(r.ok ? 0 : 1)).catch(e => { console.log(e.message); process.exit(1); });

module.exports = { prove, main, modeOf, differences, ownStory, TASK, PROJECT, NAME, LOOKS, STEPS };
