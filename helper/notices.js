/* helper/notices.js: NEVER MORE THAN 50 EMAILS OR NOTICES AT ONCE (Matt, 2026-12-31; database part 0077).

   Every write to Asana (asana-write.js asanaCall) and every email to anyone but Matt (mail/gmail.js) asks a `tells` first, and is refused when it has none.
   A `tells` is (request, read) → resolves when it may go, or throws with `notSent: true`: nothing has been sent, so nobody reads it as "it may have landed".

     press(what, { times, extra })   a person's own press. Never waits for the hour. The first write counts the whole press, people x times + extra, and one
                                     that could tell more than 50 is refused in words the page shows. A write beyond `times` is counted on top
     app(db, job, { times, extra })  the app's own work: taken from the hour before each write, or before the first of `times`. Refused or unanswered:
                                     `held: true`, and the work waits
     proof(call, cfg, job, { writes, extra })   a *-prove.js file: its whole run, put-backs too, taken before its first write, so a run that won't fit
                                     is refused before anything is changed. whole(db, job, o) is its `tells` alone
     fit(read, items, { times, extra, room })   the first items that together could tell 50 at most (or `room`, what a run has left of it) → { part, counts, left, unread } (items: [{ gid }])
     chunk(db, job, counts, own)     a script's next part, or several of the app's tasks: { gid: people x writes } is taken whole, once → { n, tells },
                                     { held: true }, or { tooMany: n } when it is over 50 by itself: nothing is asked then, so the app's own work
                                     goes on. With `own` it is the app's own work, and too many is a stop like any other
     people(read, gid)               a task's followers, tried twice; 0 when the task is gone; null when it can't be read
     holding(db)                     true while the app's own work is stopped, looked at once a minute

   How many: the task's followers, the most a change could tell. Nobody has proved which changes make Asana tell a follower. A project's: its members.
   A date moved on a step adds the followers of the steps waiting on it. STEPS, PREP or NEW is added where Asana's own rules make a checklist for others.
   EXCEPT is the one exception, a development's template, copied in one press and with no number to stop it (the page counts it for the person first):
   change it here and nowhere else.
   Presses and emails go to the app's log, never to the database, and no name is ever written down. */
'use strict';

const LIMIT = 50;
const STEPS = 20;                                   // a deal's checklist: 14 steps at most were seen (New York, In Contract), one person each, nothing under them
const PREP = 38;                                    // In Prep to List, the most it was seen to tell (New York, 2026-12-11): 20 steps with one person each, 5 more people on the
                                                    // photo step, and 13 smaller steps under four of them. New Jersey's was 34 (16, 5 and 13; 2026-10-19)
const NEW = PREP + 7;                               // a new task: the same, and the 7 people its state's own rule or the form puts on it
const EXCEPT = { 'start a development': true };     // false: that press is refused like any other over the limit
const LOOK_MS = 60000;

const log = m => console.log(new Date().toISOString() + ' notices: ' + m);
const refuse = (said, more) => Object.assign(new Error(said), { said, notSent: true }, more || {});
// `said` is the short form a row keeps ("Asana could not be updated: " goes before it); the message is the whole sentence
const tooMany = n => Object.assign(new Error('That would tell ' + n + ' people at once, and the limit is ' + LIMIT + '. Nothing was sent.'), { said: 'that would tell ' + n + ' people at once, and the limit is ' + LIMIT, notSent: true });
const HELD = () => refuse('Automatic changes are waiting: more than ' + LIMIT + ' people could have been told in an hour', { held: true });
const NOBODY = () => refuse('Nobody said who is asking for this, so nothing was sent');

async function twice(read, path) {
  for (let i = 0; ; i++) {
    try { return await read(path); } catch (e) { if (e && e.status === 404) return null; if (i) throw e; }
  }
}
async function people(read, gid) {
  try {
    const t = await twice(read, '/tasks/' + encodeURIComponent(gid) + '?opt_fields=followers.gid');
    return t === null ? 0 : t && Array.isArray(t.followers) ? t.followers.length : null;
  } catch (e) { return null; }
}

/* who a request could tell: { gid?, n } with n null when it can't be read; throws for a kind of write it doesn't know */
async function told(req, read) {
  if (typeof req.emails === 'number') return { gid: 'emails', n: req.emails };
  const path = String(req.path).split('?')[0], data = (req.body && req.body.data) || {};
  let m;
  if (path === '/tasks') return { gid: 'new', n: 0 };
  if ((m = /^\/sections\/[^/]+\/addTask$/.exec(path)) && data.task) return { gid: String(data.task), n: await people(read, data.task) };
  if ((m = /^\/projects\/([^/]+)$/.exec(path))) {
    try { const p = await twice(read, '/projects/' + m[1] + '?opt_fields=members.gid'); return { gid: m[1], n: p === null ? 0 : p && Array.isArray(p.members) ? p.members.length : null }; }
    catch (e) { return { gid: m[1], n: null }; }
  }
  if ((m = /^\/tasks\/([^/]+)(\/(stories|addProject))?$/.exec(path))) {
    const gid = decodeURIComponent(m[1]);
    let n = await people(read, gid);
    const own = n;
    if (n !== null && !m[2] && ('due_on' in data || 'start_on' in data || 'completed' in data)) {   // Asana may move the steps that wait on it with it, or tell them it is done
      try { const w = (await twice(read, '/tasks/' + m[1] + '/dependents?limit=100&opt_fields=followers.gid')) || []; n += w.reduce((s, t) => s + ((t && t.followers) || []).length, 0); }
      catch (e) { n = null; }
    }
    return n === null && own ? { gid, n, least: own } : { gid, n };   // least: the ones that could be read, which still count
  }
  throw refuse('The app doesn\'t know who that change could tell, so nothing was sent');
}

/* why a template may not be copied now, or null */
const UNWARNED = 'The page has to say first how many Asana notices this could send. Nothing was sent to Asana. Reload the page, then try again.';
const refusedPress = (what, agreed) => (!EXCEPT[what] ? tooMany('more than ' + LIMIT) : agreed === true ? null : refuse(UNWARNED));   // agreed: the second button's mark, notices_ok on the ask (Matt, 2027-01-01)

function press(what, o) {
  const times = (o && o.times) || 1, extra = (o && o.extra) || 0;
  let left = 0, sum = 0;
  return async (req, read) => {
    if (/^\/project_templates\/\d+\/instantiateProject/.test(String(req.path))) {
      if (!Object.prototype.hasOwnProperty.call(EXCEPT, what)) throw NOBODY();
      if (refusedPress(what, true)) throw refusedPress(what, true);   // whether the person was warned is asked before this (dev-make.js)
      log('a press, ' + what + ': copies a template, over ' + LIMIT + ' (the one exception)');   // whole or not at all: however big the template grows, nothing here stops it
      return;
    }
    if (left > 0) { left--; return; }
    const t = await told(req, read), n = (t.n || t.least || 0) * (sum ? 1 : times) + (sum ? 0 : extra);
    if (sum + n > LIMIT) { log('a press, ' + what + ': refused, up to ' + (sum + n)); throw tooMany(sum + n); }
    if (!sum) left = times - 1;
    sum += n;
    log('a press, ' + what + ': up to ' + sum + (t.n === null ? ' (its followers couldn\'t be read)' : ''));
  };
}

const state = { held: false, looked: 0 };
/* asked before the app's own work is sent → true, or false when it waits. No answer from the database counts as waiting */
async function take(db, job, n) {
  let r = null;
  try { r = await db.rpc('take_notices', { p_job: job, p_n: n }); } catch (e) { log(job + ' waits: the count could not be reached (' + e.message + ')'); }
  if (r && r.ok === true) { if (n) log(job + ': up to ' + n); return true; }
  if (r && !state.held) log('STOPPED at ' + job + ', which could tell ' + n + ' more: over ' + LIMIT + ' in an hour. Automatic changes wait until Matt starts them again on the Errors page');
  if (r) { state.held = true; state.looked = Date.now(); }
  return false;
}
/* the newest stop nobody has cleared, or null */
async function openStop(db) {
  const s = ((await db.select('notices', { stop: true }, 'id,at,job,n,told_at,cleared_at', { order: 'id.desc', limit: 1 })) || [])[0];
  return s && !s.cleared_at ? s : null;
}
async function holding(db, now) {
  const t = now || Date.now();
  if (state.looked && (!state.held || Math.abs(t - state.looked) < LOOK_MS)) return state.held;   // the first time after a start it always looks
  state.looked = t;
  try { state.held = !!(await openStop(db)); if (!state.held) log('started again'); } catch (e) { /* it stays as it was */ }
  return state.held;
}

function app(db, job, o) {
  const times = (o && o.times) || 1, extra = (o && o.extra) || 0;
  let left = 0, last = null;
  return async (req, read) => {
    const on = (/^\/[a-z]+\/([^/?]+)/.exec(String(req.path)) || [])[1];
    if (left > 0 && on === last) { left--; return; }   // what one task's first write has left over never pays for another's
    const t = await told(req, read);
    if (t.n === null) { log(job + ' waits: the followers could not be read'); throw HELD(); }
    if (!(await take(db, job, t.n * times + extra))) throw HELD();
    left = times - 1; last = on;
  };
}
function whole(db, job, o) {
  let got = null;
  return async (req, read) => {
    if (!got) {
      const t = await told(req, read);
      if (t.n === null) throw refuse('The followers could not be read, so nothing was sent');
      const r = await chunk(db, job, { all: t.n * o.writes + (o.extra || 0) });
      if (r.tooMany) throw tooMany(r.tooMany);
      if (r.held) throw HELD();
      got = { left: o.writes };
    }
    if (got.left-- <= 0) throw refuse('More was asked for than this proof has counted, so that one wasn\'t sent');
  };
}
const proof = (call, cfg, job, o) => telling(call, whole(require('./supabase.js').createClient(cfg), job, o));

async function fit(read, items, o) {
  const times = (o && o.times) || 1, extra = (o && o.extra) || 0, room = o && o.room !== undefined ? o.room : LIMIT, counts = {}, part = [];
  let sum = 0;
  for (const x of items) {
    const n = await people(read, x.gid);
    if (n === null) return { part, counts, left: items.length - part.length, unread: true };
    const more = n * times + extra;
    if ((part.length || room < LIMIT) && sum + more > room) break;
    counts[x.gid] = (counts[x.gid] || 0) + more; sum += more; part.push(x);
  }
  return { part, counts, left: items.length - part.length, unread: false };
}

async function chunk(db, job, counts, own) {
  const left = Object.assign({}, counts), n = Object.keys(left).reduce((s, k) => s + left[k], 0);
  if (!Number.isInteger(n) || n < 0) return { held: true };
  if (n > LIMIT && !own) { log(job + ': refused, up to ' + n + ' in one go'); return { tooMany: n }; }
  if (!(await take(db, job, n))) return state.held ? { held: true } : { held: true, away: true };   // away: the count couldn't be reached, which is no stop of Matt's
  return { n, tells: async (req, read) => {
    const t = await told(req, read);
    if (!(t.gid in left)) throw refuse('That one wasn\'t counted, so nothing was sent');
    if (t.n === null || t.n > left[t.gid]) throw refuse('More people could be told than were counted, so nothing was sent');
    left[t.gid] -= t.n;
  } };
}

/* a read of Asana for a job that has none of its own, or null with no token */
const reader = cfg => { const call = require('./asana-write.js').folderCaller(cfg); return call && (p => call('GET', p)); };

/* the same call with a `tells`; a test's plain function goes as it is */
const telling = (call, t) => (call && typeof call.telling === 'function' ? call.telling(t) : call);

module.exports = { LIMIT, STEPS, PREP, NEW, EXCEPT, press, refusedPress, app, proof, whole, fit, chunk, people, told, reader, take, holding, openStop, telling, NOBODY, state };
