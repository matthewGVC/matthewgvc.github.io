/* helper/mailerlite/newsletter.js: whoever ticks the newsletter box on a Delray site's form joins the Delray newsletter.

   Matt, 2026-12-21: only people who signed up for the emails. So the tick is the only way in: fub.tickedForms() gives the
   forms sent with the box ticked, and nothing else is ever looked at. Plan: docs/superpowers/plans (newsletter-ticks).

     run({ home, now, log, fub, ml, wait })   the daily job (05:20; runner.js, schedule.js `newsletter`)
     status(home, now)                        what the Sunday email should say, or '' when all is well

     node helper/mailerlite/newsletter.js look         what the next run would do: counts only, and it changes nobody
     node helper/mailerlite/newsletter.js add <n>      after a person has looked: adds the n it says are waiting
     node helper/mailerlite/newsletter.js leave <n>    marks the n new forms as not to be added (a flood of fake ones)

   WHAT HAPPENS TO A TICKED FORM, first line that fits:
     unreadable    no address in it. Never tried again, said in that week's Sunday email
     refused       MailerLite won't take the address. Tried again for three days, then left; said in the Sunday email too
     test          example.com and the other reserved test addresses. Left
     stuck         the same address as one sent before that MailerLite has not shown yet. Never sent twice from one form,
                   nor from a second one within 30 days; whoever ticks again after that has asked again
     repeat        the same address as an earlier form in this read. Left
     MailerLite    unsubscribed, bounced, junk or unconfirmed: left alone, always. Already receiving: left
     to add        MailerLite has never heard of them, or knows them from another of our lists only
   At most 10 are added a day. With more, nobody is, and the Sunday email says so.

   FILES in the helper's home (no address, no name in any): newsletter-on.json, the switch, { "on": true }, made by hand;
   newsletter-ticks.json, { "<Follow Up Boss event id>": { s: "sent" | "added" | "left" | "unreadable" | "refused", at: day } }; newsletter-run.json, the day's run;
   newsletter-lock, there while a run or a hand command is working, so two never work at once.
   Someone is written as "sent" before the call that adds them. A clear refusal takes it out; an unclear answer leaves it,
   and "added" is written once MailerLite shows them. If the ticks file is lost or damaged after the first run, nobody is
   added: a person who was since deleted in MailerLite would come back. helper/README.md says what to do then.
   Nothing here logs, stores or prints an address. scripts/test-newsletter.js checks all of it. */
'use strict';
const fs = require('fs');
const path = require('path');
const C = require('../fub/counts.js');
const { DELRAY, KEY_FILE } = require('./client.js');

const LISTS = [DELRAY, '169447831118021824'];              // the two lists the email goes to; people are added to the first only
const LIVE = Date.parse('2026-12-21T22:00:00Z');           // the box went live: nothing before it can be a tick
const WINDOW_MS = 30 * 864e5, KEEP_DAYS = 60, MAX_A_DAY = 10, MAX_LOOKUPS = 25, MAX_BY_HAND = 30;
const FUB_REQUESTS = 21, ML_REQUESTS = 50;                 // 20 pages at most (2 on a normal day) and the reader's one wait; 25 lookups, the add, 10 one by one, 10 to read back
const ONE_BY_ONE_MS = 15 * 1000, LOCK_FILE = 'newsletter-lock', LOCK_MS = 60 * 60 * 1000;   // MailerLite takes five adds a minute
const READ_BACK_MS = 20 * 1000, QUIET_DAYS = 3;
const TICKS_FILE = 'newsletter-ticks.json', RUN_FILE = 'newsletter-run.json', ON_FILE = 'newsletter-on.json';

const homeDir = () => process.env.GVC_HELPER_HOME || path.join(require('os').homedir(), '.gvc-helper');
const nowMs = now => (typeof now === 'function' ? +now() : now !== undefined && now !== null ? +now : Date.now());
const day = ms => C.nyDay(new Date(ms));
const isTest = a => /@(.+\.)?example\.(com|net|org)$|\.(test|example|invalid)$/.test(a);
const receiving = a => a.status === 'active' && a.groups.some(g => LISTS.includes(g));
const settled = a => a.status !== 'none' && (a.status !== 'active' || receiving(a));
const problem = code => Object.assign(new Error('newsletter: ' + code), { code });
const refused = e => !!e && (e.status === 400 || e.status === 422);   // MailerLite won't take this address
const codeOf = e => (e && ['signin', 'busy', 'toomany', 'network', 'file', 'locked'].includes(e.code) ? e.code : 'other');

/* a file of ours: { state: 'none' | 'damaged' | 'ok', data } */
function readFile(home, name, fits) {
  let raw;
  try { raw = fs.readFileSync(path.join(home, name), 'utf8'); } catch (e) { return { state: e.code === 'ENOENT' ? 'none' : 'damaged' }; }
  try { const d = JSON.parse(raw.replace(/^\uFEFF/, '')); if (d && typeof d === 'object' && !Array.isArray(d) && fits(d)) return { state: 'ok', data: d }; } catch (e) { /* damaged */ }
  return { state: 'damaged' };
}
function writeFile(home, name, data) {
  const f = path.join(home, name);
  try { fs.writeFileSync(f + '.tmp', JSON.stringify(data)); fs.renameSync(f + '.tmp', f); } catch (e) { throw problem('file'); }
}
const isDay = d => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d);
const readTicks = home => readFile(home, TICKS_FILE, d => Object.values(d).every(v => v && ['sent', 'added', 'left', 'unreadable', 'refused'].includes(v.s) && isDay(v.at)));
const readRun = home => readFile(home, RUN_FILE, d => isDay(d.day));
const switchedOn = home => { const r = readFile(home, ON_FILE, () => true); return r.state === 'ok' && r.data.on === true; };
const ready = home => { try { return ['fub.json', KEY_FILE].every(f => fs.existsSync(path.join(home, f))); } catch (e) { return false; } };

/* one at a time: the lock is made so that making it fails if it is there; one left by a crash is taken over after an hour */
async function alone(home, work) {
  const f = path.join(home, LOCK_FILE), make = () => fs.closeSync(fs.openSync(f, 'wx'));
  try { make(); }
  catch (e) {
    let old = false;
    try { old = Date.now() - fs.statSync(f).mtimeMs > LOCK_MS; } catch (x) { /* gone already, or not ours to read */ }
    if (!old) throw problem(e.code === 'EEXIST' ? 'locked' : 'file');
    try { fs.unlinkSync(f); make(); } catch (x) { throw problem('locked'); }
  }
  try { return await work(); } finally { try { fs.unlinkSync(f); } catch (e) { /* taken over in an hour */ } }
}

/* the ticks file, or a stop: only before the first run may it be missing */
function ticksOrStop(home, run) {
  const t = readTicks(home);
  if (t.state === 'ok') return t.data;
  if (t.state === 'none' && run.state === 'none') return {};
  throw problem('file');
}

const REFUSED_DAYS = 3;
const firstRefused = t => (t && t.s === 'refused' ? t.at : null);
const isNew = (t, today) => !t || (t.s === 'refused' && C.daysBetween(t.at, today) < REFUSED_DAYS);

/* where every ticked form stands. Asks MailerLite about each address once; changes nothing there, and `ticks` only in memory */
async function weigh({ fub, ml, ticks, now, most }) {
  const today = day(now), forms = (await fub.tickedForms(Math.max(now - WINDOW_MS, LIVE))).slice().reverse();   // oldest first
  const old = Object.keys(ticks).filter(id => ticks[id].at < C.addDays(today, -KEEP_DAYS));
  old.forEach(id => { delete ticks[id]; });
  const n = { fresh: 0, unreadable: 0, refused: 0, unanswered: 0, test: 0, stuck: 0, repeat: 0, unsubscribed: 0, bounced: 0, unconfirmed: 0, receiving: 0 };
  const leave = (f, why) => { ticks[f.id] = { s: why === 'unreadable' || why === 'refused' ? why : 'left', at: firstRefused(ticks[f.id]) || today }; n[why]++; };
  const sent = forms.filter(f => ticks[f.id] && ticks[f.id].s === 'sent' && f.email), fresh = forms.filter(f => isNew(ticks[f.id], today));
  n.fresh = fresh.length;
  n.stuck = Object.values(ticks).filter(t => t.s === 'sent').length;
  const ask = new Set(); fresh.forEach(f => { if (f.email && !isTest(f.email)) ask.add(f.email); });
  const out = { today, n, add: [], over: 0, fresh };
  if (ask.size > most) { out.over = ask.size; return out; }
  for (const f of sent) if (ask.size < most) ask.add(f.email);   // the ones not shown yet, with what is left
  const answers = new Map(); let last = null;
  for (const a of ask) {
    try { answers.set(a, await ml.lookup(a)); }
    catch (e) {   // one odd address never stops the others: a refused one is marked, one MailerLite fails on is asked about tomorrow
      if (refused(e)) answers.set(a, null);
      else if (e.code !== 'other') throw e;
      else { n.unanswered++; last = e; }
    }
  }
  if (n.unanswered > 2 && !answers.size) throw last;   // it answered about nobody: MailerLite is down, not three odd addresses
  sent.forEach(f => { const a = answers.get(f.email); if (a && settled(a)) ticks[f.id] = { s: 'added', at: today }; });
  const waiting = new Set(sent.filter(f => ticks[f.id].s === 'sent').map(f => f.email)), seen = new Set();
  n.stuck = Object.values(ticks).filter(t => t.s === 'sent').length;
  for (const f of fresh) {
    if (!f.email) { leave(f, 'unreadable'); continue; }
    if (isTest(f.email)) { leave(f, 'test'); continue; }
    if (waiting.has(f.email) || seen.has(f.email)) { leave(f, 'repeat'); continue; }   // written down, or it would look new once the first one is past the 30 days
    seen.add(f.email);
    const a = answers.get(f.email);
    if (a === undefined) continue;
    if (!a) leave(f, 'refused');
    else if (receiving(a)) leave(f, 'receiving');
    else if (a.status === 'unsubscribed' || a.status === 'unconfirmed') leave(f, a.status);
    else if (a.status === 'bounced' || a.status === 'junk') leave(f, 'bounced');
    else out.add.push(f);
  }
  return out;
}

/* adds these forms' addresses and says how many MailerLite then shows. `sent` is on disk before the call */
async function add({ home, ml, ticks, forms, today, wait }) {
  const save = () => writeFile(home, TICKS_FILE, ticks), since = {}, before = {};
  forms.forEach(f => { before[f.id] = ticks[f.id]; since[f.id] = firstRefused(ticks[f.id]) || today; ticks[f.id] = { s: 'sent', at: today }; });
  save();
  const back = some => some.forEach(f => { if (before[f.id]) ticks[f.id] = before[f.id]; else delete ticks[f.id]; });
  const give = async some => {
    try { await ml.addToDelray(some.map(f => f.email)); return true; }
    catch (e) {
      if (refused(e)) return false;
      if (e.code === 'toomany' || (e.status >= 400 && e.status < 500)) { back(some); save(); }
      throw Object.assign(problem(codeOf(e)), { status: e.status });
    }
  };
  let taken = forms;
  if (!await give(forms)) {   // one of them is refused: each by itself, so the others still get in. Each is "sent" only for its own call
    taken = [];
    back(forms); save();
    for (const f of forms) {
      await wait(ONE_BY_ONE_MS);
      ticks[f.id] = { s: 'sent', at: today }; save();
      if (await give([f])) taken.push(f);
      else { ticks[f.id] = { s: 'refused', at: since[f.id] }; save(); }
    }
  }
  if (!taken.length) return { shown: 0, refused: forms.length };
  await wait(READ_BACK_MS);
  let shown = 0;
  try { for (const f of taken) if (settled(await ml.lookup(f.email))) { ticks[f.id] = { s: 'added', at: today }; shown++; } }
  finally { writeFile(home, TICKS_FILE, ticks); }
  return { shown, refused: forms.length - taken.length };
}

const makeFub = (o, home) => o.fub || require('../fub/read.js').createFub({ home, perRun: FUB_REQUESTS });
const makeMl = (o, home, perRun) => o.ml || require('./client.js').createMailerLite({ home, perRun });
const waiter = o => o.wait || (ms => new Promise(r => setTimeout(r, ms)));

async function run(o) {
  o = o || {};
  const home = o.home || homeDir();
  if (!switchedOn(home)) return { ok: true, skipped: 'The newsletter sign-ups are not switched on.' };
  try { return await alone(home, () => runAlone(o)); }
  catch (e) { (o.log || (m => console.log(m)))('newsletter: not run (' + codeOf(e) + ').'); return { ok: false, aborted: 'The newsletter sign-ups did not run (' + codeOf(e) + ').' }; }
}
async function runAlone(o) {
  const home = o.home || homeDir(), log = o.log || (m => console.log(m)), now = nowMs(o.now), today = day(now);
  const seen = readRun(home), was = seen.state === 'ok' ? seen.data : {};
  if (was.day === today) return { ok: true, skipped: 'Already run today.' };
  const entry = { day: today, first: isDay(was.first) ? was.first : today, lastGood: isDay(was.lastGood) ? was.lastGood : null, over: 0, stuck: 0, unreadable: 0, problem: 'unfinished' };
  try {
    const ticks = ticksOrStop(home, seen);
    writeFile(home, TICKS_FILE, ticks);   // before the run file: a first run that fails must not look like a lost file tomorrow
    writeFile(home, RUN_FILE, entry);
    if (seen.state === 'damaged') throw problem('file');
    const ml = makeMl(o, home, ML_REQUESTS), w = await weigh({ fub: makeFub(o, home), ml, ticks, now, most: MAX_LOOKUPS });
    entry.over = w.over || (w.add.length > MAX_A_DAY ? w.add.length : 0);
    entry.stuck = w.n.stuck; entry.unanswered = w.n.unanswered;
    writeFile(home, TICKS_FILE, ticks);
    const { shown, refused: no } = w.add.length && !entry.over ? await add({ home, ml, ticks, forms: w.add, today, wait: waiter(o) }) : { shown: 0, refused: 0 }, unseen = entry.over ? 0 : w.add.length - no - shown;
    entry.unreadable = Object.values(ticks).filter(t => (t.s === 'unreadable' || t.s === 'refused') && t.at > C.addDays(today, -7)).length;   // the week's, for the Sunday email
    delete entry.problem; entry.lastGood = today;
    writeFile(home, RUN_FILE, entry);
    log('newsletter: ' + w.n.fresh + ' new with the box ticked, ' + shown + ' added' + (entry.over ? ', ' + entry.over + ' at once, so nobody was added' : '') +
      (no + w.n.refused ? ', ' + (no + w.n.refused) + ' refused by MailerLite' : '') + (w.n.unanswered ? ', ' + w.n.unanswered + ' to ask about again' : '') + (unseen ? ', ' + unseen + ' sent and not shown yet' : '') + (entry.stuck ? ', ' + entry.stuck + ' stuck' : '') + '.');
    return { ok: true, added: shown, over: entry.over, stuck: entry.stuck, unreadable: entry.unreadable };
  } catch (e) {
    entry.problem = codeOf(e);
    try { writeFile(home, RUN_FILE, entry); } catch (x) { /* said below */ }
    log('newsletter: stopped (' + entry.problem + (e && e.status ? ', HTTP ' + e.status : '') + ').');
    return { ok: false, aborted: 'The newsletter sign-ups stopped (' + entry.problem + ').' };
  }
}

/* one line for the Sunday email, or '' */
function status(home, now) {
  if (!home || !switchedOn(home)) return '';
  const r = readRun(home), today = day(nowMs(now)), HEAD = 'Delray newsletter sign-ups: ';
  if (r.state !== 'ok') return HEAD + 'the daily check has not run.';
  const d = r.data, from = isDay(d.lastGood) ? d.lastGood : isDay(d.first) ? d.first : d.day;
  if (C.daysBetween(from, today) >= QUIET_DAYS) return HEAD + 'the daily check has not finished since ' + from + '.';
  const say = [];
  if (d.over > 0) say.push(d.over + ' came at once, so nobody was added until someone looks');
  if (d.stuck > 0) say.push(d.stuck + ' sent to MailerLite and not on the list');
  if (d.unanswered > 0) say.push(d.unanswered + ' MailerLite could not answer about, to be asked again');
  if (d.unreadable > 0) say.push(d.unreadable + ' form' + (d.unreadable === 1 ? '' : 's') + ' had an email address that doesn\'t work');
  return say.length ? HEAD + say.join('; ') + '.' : '';
}

const byHand = (cmd, count, o) => { o = o || {}; const go = () => hand(cmd, count, o); return cmd === 'look' ? go() : alone(o.home || homeDir(), go); };
async function hand(cmd, count, o) {
  const home = o.home || homeDir(), log = o.log || (m => console.log(m)), now = nowMs(o.now), run = readRun(home);
  const ticks = ticksOrStop(home, run), fub = makeFub(o, home), ml = makeMl(o, home);
  if (cmd === 'leave') {
    const fresh = (await fub.tickedForms(Math.max(now - WINDOW_MS, LIVE))).filter(f => isNew(ticks[f.id], day(now)));
    if (fresh.length !== count) { log('There are ' + fresh.length + ' new forms, not ' + count + '. Nothing was done.'); return { done: false }; }
    fresh.forEach(f => { ticks[f.id] = { s: 'left', at: day(now) }; });
    writeFile(home, TICKS_FILE, ticks);
    log(count + ' left out. Nobody was added.'); return { done: true };
  }
  const w = await weigh({ fub, ml, ticks, now, most: MAX_BY_HAND });
  if (cmd === 'look') {
    log('New forms with the box ticked: ' + w.n.fresh);
    if (w.over) log('  too many to ask MailerLite about at once (' + w.over + ')');
    else { log('  to add: ' + w.add.length); Object.keys(w.n).filter(k => k !== 'fresh' && w.n[k]).forEach(k => log('  ' + k + ': ' + w.n[k])); }
    log('Nobody was added.'); return w;
  }
  if (w.over || w.add.length !== count || !count) { log((w.over || w.add.length) + ' are waiting, not ' + count + (w.over ? ' or fewer than ' + (MAX_BY_HAND + 1) : '') + '. Nobody was added.'); return { done: false }; }
  const { shown } = await add({ home, ml, ticks, forms: w.add, today: w.today, wait: waiter(o) });
  log(count + ' sent, ' + shown + ' on the list now.'); return { done: true, shown };
}

if (require.main === module) {
  const cmd = process.argv[2], count = Number(process.argv[3]);
  if (cmd === 'look' || (['add', 'leave'].includes(cmd) && Number.isInteger(count) && count > 0))
    byHand(cmd, count).catch(e => { console.log('Stopped (' + codeOf(e) + (e.status ? ', HTTP ' + e.status : '') + ').'); process.exit(1); });
  else { console.log('Usage: node helper/mailerlite/newsletter.js look | add <number> | leave <number>'); process.exit(1); }
}

module.exports = { run, status, byHand, ready, switchedOn, isOn: home => ready(home) && switchedOn(home), LISTS, LIVE, TICKS_FILE, RUN_FILE, ON_FILE, MAX_A_DAY, MAX_LOOKUPS, ML_REQUESTS };
