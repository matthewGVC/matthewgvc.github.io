/* ============================================================
   HEARTBEAT: Matt finds out when something stops (2026-12-27).

   Two halves, because a PC that is off can't say so itself:
     - this file, on the PC: every ten minutes it leaves one row in sync_state (kind 'heartbeat'; the database stamps the time), and it emails Matt when a job
       keeps failing, and when the app is back after a long silence;
     - .github/workflows/watch.yml, on GitHub: it asks the database whether that row is fresh (helper_pulse(), which answers
       'ok', 'quiet' or 'mail' and nothing else) and opens one issue assigned to him when it isn't, which makes GitHub email Matt. The
       database starts it when the answer changes (0063); GitHub's own timetable, which it often skips, stays as a second chance.
     Each watches the other: once a day this file asks GitHub whether that check is still switched on (GitHub switches one off
     after 60 days without a change to the repo) and the database whether its clock runs and its GitHub token works (watch_clock()),
     and that nobody signed in can reach the add-on the clock calls GitHub with.
     A "no" is told like any failing job, and the log has the word it gave.
   The beat comes from the runner's own tick, so an app that is running but stuck in one job goes quiet too.

     createHeartbeat({ home, client, mail, now?, log?, fetch?, wait? }) → { beat(results, names) }
       beat(results, names)  call at the start of every tick with what each job last did and the jobs there are; never throws, and
                             never holds the jobs up for long (WAIT_MS on each call).
     decide(state, results, now, names) → { state, broke, back }   pure: what to remember, and what to tell now

   Once per problem, and once when it is over. A job that runs once a day is told about at its first failure and is over after two
   good runs (a Sunday email after one: the next is a week away), so one that fails every other night is one email; one that runs all day is told after two hours of nothing but failures
   (Asana and Google both have bad minutes) and is over after two good hours. Emails go to Matt alone (gmail.js SENDER), never to
   weeklyTo, which may one day hold the team. They name the job and when, never what was in it, except the team website's update (site):
   that one waits for a person, so its email says what is waiting (public pages and listings only) and how to say yes, and a new reason is a new email.
   Its memory is heartbeat.json in the helper's home: { tick, wrote, failing: { job: { since, told, good, goodAt, why } }, unsent: [emails] }.
   When an email can't go (the Gmail sign-in has lapsed) the row says 'unsent', helper_pulse() answers 'mail', and GitHub tells him that.
   ============================================================ */
'use strict';
const fs = require('fs'), path = require('path');
const NT = require('./notices.js');

const FILE = 'heartbeat.json', KIND = 'heartbeat';
const BEAT_MS = 10 * 60 * 1000, WAIT_MS = 20 * 1000;
const QUIET_MS = 2 * 60 * 60 * 1000;        // the same two hours helper_pulse() waits (0060)
const REPEAT_WAIT_MS = 2 * 60 * 60 * 1000;
const WATCH_URL = 'https://api.github.com/repos/matthewGVC/matthewgvc.github.io/actions/workflows/watch.yml', WATCH_MS = 24 * 60 * 60 * 1000;

/* what each job does, in the team's words; daily ones are told about at once */
const JOBS = {
  backup: ['the nightly backup', true], backupPart: ['part of the nightly backup (the rest was saved)', true], factsBackup: ['the nightly backup of the listings\' facts', true], de: ['the daily Elliman read', true],
  scan: ['the nightly look through the Drive folders', true], asanaFull: ['the nightly full Asana read', true], people: ['the nightly read of the team\'s contacts in Asana', true],
  leads: ['the daily lead counts', true], newsletter: ['the Delray newsletter sign-ups', true], pipeline: ['the daily new development pipeline read', true],
  site: ['the daily update of the team website', true], closings: ['the daily track record', true], weekly: ['your Sunday email', true], teamWeekly: ['the team\'s Sunday emails', true],
  asana: ['reading Asana', false], asanaEvents: ['following changes in Asana', false], asanaWrite: ['sending the team\'s changes to Asana', false],
  accounts: ['reading the team\'s Asana accounts', true],
  watch: ['GitHub\'s hourly check that this PC is running (it has been switched off)', true],
  door: ['a lock on the database (Supabase\'s API settings or a new function may let signed-in people use its web caller)', true],
  watchClock: ['the outside check that emails you when this PC is off (it may need a new GitHub token)', true],
  budget: ['reading the budget sheets', false], calendar: ['reading the calendar', false], driveFollow: ['renaming Drive folders after Asana', false]
};
const nameOf = k => (JOBS[k] || [k])[0];
const when = ms => new Date(ms).toLocaleString('en-US', { weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' });
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

function decide(state, results, now, names) {
  const was = state && typeof state === 'object' ? state : {}, failing = {}, broke = [], back = [];
  const away = !was.tick || now < was.tick || now - was.tick >= QUIET_MS;   // off, or the clock moved: a failure nobody was told about starts its two hours again
  Object.keys(was.failing || {}).forEach(k => {
    const own = k === 'watch' || k === 'watchClock' || k === 'door' || k === 'backupPart';
    if ((away && !was.failing[k].told) || (names && !own && names.indexOf(k) === -1)) return;   // a job switched off since is nobody's problem
    failing[k] = Object.assign({}, was.failing[k]);
  });
  const all = Object.assign({}, results);   // a backup that finished with something to say is a problem of its own (backup.js warnings)
  if (all.backup && all.backup.ok) all.backupPart = { at: all.backup.at, ok: !all.backup.warnings };
  Object.keys(all).forEach(k => {
    const r = all[k], f = failing[k], daily = JOBS[k] ? JOBS[k][1] : true;
    if (r.ok === false) {
      const g = failing[k] = f || { since: Math.min(now, Date.parse(r.at) || now), told: false };
      g.good = 0; delete g.goodAt; delete g.goodSince;
      if (k === 'site') {   // each reason names what a person has to look at, so a new one is told as well
        const why = String(r.error || '');
        if (!g.told || g.why !== why) { g.told = true; g.why = why; broke.push([k, Date.parse(r.at) || now, why]); }
      } else if (!g.told && (daily || now - g.since >= REPEAT_WAIT_MS)) { g.told = true; broke.push([k, g.since]); }
    } else if (r.ok === true && f) {
      if (!f.told) { delete failing[k]; return; }
      if (f.goodAt !== r.at) { f.goodAt = r.at; f.good = (f.good || 0) + 1; }
      if (!f.goodSince || f.goodSince > now) f.goodSince = now;
      if (/^(weekly|teamWeekly)$/.test(k) ? f.good >= 1 : daily ? f.good >= 2 : now - f.goodSince >= REPEAT_WAIT_MS) { back.push(k); delete failing[k]; }
    }
  });
  return { state: Object.assign({}, was, { tick: now, failing }), broke, back };
}

/* the words: away = [from, to] when the app is back after a silence */
function email(broke, back, away) {
  const lines = [];
  if (away) lines.push('The workspace\'s desktop app is running again. It was off, offline or stuck from ' + when(away[0]) + ' to ' + when(away[1]) + '. Anything it missed is being caught up now.');
  const web = broke.find(b => b[0] === 'site'), rest = broke.filter(b => b !== web);
  if (web) {
    lines.push('The daily update of the team website stopped on ' + when(web[1]) + '. ' + web[2].replace(/ \(code [0-9a-f]{8}\)|(?<=address doesn't) \(\w+\)/g, ''));
    lines.push('To see it and say yes or no, open Claude Code in the GVC Workspace folder and say: "The team website\'s daily update stopped. Show me what is waiting, and publish it only if I say yes." If someone is still working on it, wait until they\'re done. The update tries again each morning, and you\'ll get another email only if the reason changes.');
  }
  rest.forEach(([k, at]) => lines.push('Not working: ' + nameOf(k) + '. It last failed on ' + when(at) + '.'));
  back.forEach(k => lines.push('Working again: ' + nameOf(k) + '. There\'s nothing to do.'));
  const subject = broke.length ? 'Workspace: ' + nameOf(broke[0][0]) + (broke.length > 1 ? ' and ' + (broke.length - 1) + ' more' : '') + (broke.length > 1 ? ' aren\'t working' : ' isn\'t working')
    : away ? 'Workspace: the desktop app is running again' : 'Workspace: ' + nameOf(back[0]) + (back.length > 1 ? ' and ' + (back.length - 1) + ' more are' : ' is') + ' working again';
  if (rest.length) lines.push('To fix it, open Claude Code in the GVC Workspace folder and say: "The workspace emailed me that something isn\'t working. Please check the helper\'s log and fix it." You won\'t get another email about this until it works again.');
  return { subject, html: lines.map(l => '<p style="font:16px/1.5 Georgia,serif;color:#00273A;margin:0 0 14px">' + esc(l) + '</p>').join('') };
}

function stopEmail(s) {
  const lines = ['The workspace has stopped making automatic changes. They could have told more than ' + NT.LIMIT + ' people in an hour, and that is your limit. The one that stopped it: ' + s.job + '.',
    'What people do themselves in the workspace still goes through. What is waiting is kept, except a Sunday email: one that waits too long isn\'t sent.',
    'To start them again, open the Errors page and press Start them again: https://matthewgvc.github.io/workspace/match/'];
  return { subject: 'Workspace: automatic changes have stopped', html: lines.map(l => '<p style="font:16px/1.5 Georgia,serif;color:#00273A;margin:0 0 14px">' + esc(l) + '</p>').join('') };
}

function createHeartbeat(o) {
  const file = path.join(o.home, FILE), clock = o.now || (() => Date.now()), log = o.log || (m => console.log(m));
  const to = require('./mail/gmail.js').SENDER;
  const get = o.fetch || globalThis.fetch;
  let state = null, sent = 0, asked = 0, watch = {}, busy = false, tried = 0;
  const read = () => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return {}; } };
  const write = s => { const tmp = file + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(s)); fs.renameSync(tmp, file); };

  const soon = p => { let t; return Promise.race([p, new Promise((y, n) => { t = setTimeout(() => n(new Error('no answer in time')), o.wait || WAIT_MS); })]).finally(() => clearTimeout(t)); };

  /* GitHub's own word on its check, and the database's on its clock; no clear answer (offline, not there yet, switched off on purpose) says nothing either way */
  async function askWatch(now) {
    if (asked && Math.abs(now - asked) < WATCH_MS) return;
    asked = now;
    const at = new Date(now).toISOString();
    try {
      const j = await (await get(WATCH_URL, { headers: { 'user-agent': 'workspace-helper' }, signal: AbortSignal.timeout(10000) })).json();
      if (j && typeof j.state === 'string') watch.watch = { at, ok: j.state === 'active' };
    } catch (e) { /* tomorrow */ }
    let w = null, shut = null;
    try { shut = await soon(o.client.schemaShut('extensions')); } catch (e) { /* tomorrow */ }
    try {
      w = await soon(o.client.rpc('watch_clock'));
      if (w === 'off' || w === 'waiting') { delete watch.watchClock; if (state.failing) delete state.failing.watchClock; }   // on purpose, or no token yet in its first week: nothing to tell
      else if (typeof w === 'string' && w !== 'open') watch.watchClock = { at, ok: w === 'ok' };
      if (typeof w === 'string' && w !== 'ok') log('heartbeat: the outside check\'s clock says: ' + w);
    } catch (e) { /* tomorrow */ }
    if (w === 'open' || shut === false) watch.door = { at, ok: false };
    else if (typeof w === 'string' && shut === true) watch.door = { at, ok: true };
  }

  async function beat(results, names) {
    if (busy) return;
    busy = true;
    try {
      const now = clock();
      if (!state) state = read();
      await askWatch(now);
      const d = decide(state, Object.assign({}, watch, results), now, names);
      state = d.state;
      const tell = m => { state.unsent = (state.unsent || []).concat(m).slice(-20); };
      if (d.broke.length || d.back.length) { tell(email(d.broke, d.back)); write(state); }
      if (!sent || Math.abs(now - sent) >= BEAT_MS) {
        sent = now;
        const bad = Object.keys(state.failing).filter(k => state.failing[k].told);
        try {
          await soon(o.client.upsert('sync_state', [{ kind: KIND, checked_at: new Date(now).toISOString(), ok: !bad.length && !state.stuck, detail: state.stuck ? 'unsent' : bad.length ? 'failing: ' + bad.join(', ') : 'running' }], 'kind'));
          if (state.wrote && now - state.wrote >= QUIET_MS) tell(email([], [], [state.wrote, now]));   // GitHub has told him it went quiet
          state.wrote = now;
        } catch (e) { log('heartbeat: ' + e.message); }
        // automatic changes stopped at 50 people in an hour (notices.js), by the app or by a script: Matt hears of each stop once
        try {
          const s = await soon(NT.openStop(o.client));
          if (s && !s.told_at) { if (state.stop !== s.id) { state.stop = s.id; tell(stopEmail(s)); write(state); } await soon(o.client.rpc('told_stop', { p_id: s.id })); }
        } catch (e) { if (e.status !== 404) log('heartbeat: ' + e.message); }   // 404: 0077 isn't there yet
        write(state);
      }
      // what isn't sent is remembered through a restart and tried again every ten minutes; the row says so meanwhile
      if (state.unsent && (!tried || Math.abs(now - tried) >= BEAT_MS)) {
        tried = now;
        try {
          if (!o.mail || !o.mail.ready()) throw new Error('no Gmail sign-in');
          const q = state.unsent;
          await soon(o.mail.send({ to, subject: q[q.length - 1].subject, html: q.map(m => m.html).join('') }));
          log('heartbeat: emailed Matt: ' + q.map(m => m.subject).join('; '));
          delete state.unsent; delete state.stuck; tried = 0;
        } catch (e) { if (!state.stuck) log('heartbeat: the email to Matt didn\'t go (' + e.message + '); trying again every ten minutes'); state.stuck = true; }
        write(state);
      }
    } catch (e) { log('heartbeat: ' + e.message); } finally { busy = false; }
  }
  return { beat };
}

module.exports = { createHeartbeat, decide, nameOf, FILE, KIND, BEAT_MS, QUIET_MS };
