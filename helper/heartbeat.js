/* ============================================================
   HEARTBEAT: Matt finds out when something stops (2026-12-27).

   Two halves, because a PC that is off can't say so itself:
     - this file, on the PC: every ten minutes it leaves one row in sync_state (kind 'heartbeat'), and it emails Matt when a job
       keeps failing, and when the app is back after a long silence;
     - .github/workflows/watch.yml, on GitHub: it asks the database once an hour whether that row is fresh (helper_pulse(),
       which answers 'ok' or 'quiet' and nothing else) and fails once when it isn't, which makes GitHub email Matt.
     Each watches the other: once a day this file asks GitHub whether that hourly check is still switched on (GitHub switches one off
     after 60 days without a change to the repo), and a "no" is told like any failing job.
   The beat comes from the runner's own tick, so an app that is running but stuck in one job goes quiet too.

     createHeartbeat({ home, client, mail, now?, log? }) → { beat(results), names }
       beat(results)  call at the start of every tick with runner.lastRuns(); never throws.
     decide(state, results, now) → { state, email }   pure: what to remember, and the email to send now, or null

   Once per problem, and once when it is over. A job that runs once a day is told about at its first failure; one that runs all day
   only after two hours of nothing but failures (Asana and Google both have bad minutes). Emails go to Matt alone (gmail.js SENDER),
   never to weeklyTo, which may one day hold the team. They name the job and when, never what was in it.
   Its memory is heartbeat.json in the helper's home: { beat, failing: { job: { since, told } }, unsent: [emails] }. When an email can't go (the Gmail
   sign-in has lapsed), the row says 'unsent' and helper_pulse() answers 'quiet', so GitHub tells him.
   ============================================================ */
'use strict';
const fs = require('fs'), path = require('path');

const FILE = 'heartbeat.json', KIND = 'heartbeat';
const BEAT_MS = 10 * 60 * 1000;
const QUIET_MS = 2 * 60 * 60 * 1000;        // the same two hours helper_pulse() waits (0060)
const REPEAT_WAIT_MS = 2 * 60 * 60 * 1000;
const WATCH_URL = 'https://api.github.com/repos/matthewGVC/matthewgvc.github.io/actions/workflows/watch.yml', WATCH_MS = 24 * 60 * 60 * 1000;

/* what each job does, in the team's words; daily ones are told about at once */
const JOBS = {
  backup: ['the nightly backup', true], backupPart: ['part of the nightly backup (the rest was saved)', true], factsBackup: ['the nightly backup of the listings\' facts', true], de: ['the daily Elliman read', true],
  scan: ['the nightly look through the Drive folders', true], asanaFull: ['the nightly full Asana read', true], people: ['the nightly read of the team\'s contacts in Asana', true],
  leads: ['the daily lead counts', true], newsletter: ['the Delray newsletter sign-ups', true], pipeline: ['the daily new development pipeline read', true],
  closings: ['the daily track record', true], weekly: ['your Sunday email', true], teamWeekly: ['the team\'s Sunday emails', true],
  asana: ['reading Asana', false], asanaEvents: ['following changes in Asana', false], asanaWrite: ['sending the team\'s changes to Asana', false],
  watch: ['GitHub\'s hourly check that this PC is running (it has been switched off)', true],
  budget: ['reading the budget sheets', false], calendar: ['reading the calendar', false], driveFollow: ['renaming Drive folders after Asana', false]
};
const nameOf = k => (JOBS[k] || [k])[0];
const when = ms => new Date(ms).toLocaleString('en-US', { weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' });
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

function decide(state, results, now) {
  const was = state && typeof state === 'object' ? state : {};
  const failing = Object.assign({}, was.failing), broke = [], back = [], away = was.beat && now - was.beat >= QUIET_MS ? was.beat : null;
  const all = Object.assign({}, results);   // a backup that finished with something to say is a problem of its own (backup.js warnings)
  if (all.backup && all.backup.ok) all.backupPart = { at: all.backup.at, ok: !all.backup.warnings };
  Object.keys(all).forEach(k => {
    const r = all[k];
    if (r.ok === false) {
      const f = failing[k] = Object.assign({}, failing[k] || { since: Date.parse(r.at) || now, told: false });
      const daily = JOBS[k] ? JOBS[k][1] : true;
      if (!f.told && (daily || now - f.since >= REPEAT_WAIT_MS)) { f.told = true; broke.push([k, f.since]); }
    } else if (r.ok === true && failing[k]) {
      if (failing[k].told) back.push(k);
      delete failing[k];
    }
  });
  const next = { beat: now, failing };
  if (!broke.length && !back.length && !away) return { state: next, email: null };
  const lines = [];
  if (away) lines.push('The workspace\'s desktop app is running again. It was off, or stuck, from ' + when(away) + ' to ' + when(now) + '. Anything it missed is being caught up now.');
  broke.forEach(([k, at]) => lines.push('Not working: ' + nameOf(k) + '. It last failed on ' + when(at) + '.'));
  back.forEach(k => lines.push('Working again: ' + nameOf(k) + '. There\'s nothing to do.'));
  const subject = broke.length ? 'Workspace: ' + nameOf(broke[0][0]) + (broke.length > 1 ? ' and ' + (broke.length - 1) + ' more' : '') + (broke.length > 1 ? ' aren\'t working' : ' isn\'t working')
    : away ? 'Workspace: the desktop app is running again' : 'Workspace: ' + nameOf(back[0]) + (back.length > 1 ? ' and ' + (back.length - 1) + ' more are' : ' is') + ' working again';
  if (broke.length) lines.push('To fix it, open Claude Code in the GVC Workspace folder and say: "The workspace emailed me that something isn\'t working. Please check the helper\'s log and fix it." You won\'t get another email about this until it works again.');
  return { state: next, email: { subject, html: lines.map(l => '<p style="font:16px/1.5 Georgia,serif;color:#00273A;margin:0 0 14px">' + esc(l) + '</p>').join('') } };
}

function createHeartbeat(o) {
  const file = path.join(o.home, FILE), clock = o.now || (() => Date.now()), log = o.log || (m => console.log(m));
  const to = require('./mail/gmail.js').SENDER;
  const get = o.fetch || globalThis.fetch;
  let state = null, sent = 0, asked = 0, watch = null, busy = false, retry = 0;
  const read = () => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return {}; } };
  const write = s => { const tmp = file + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(s)); fs.renameSync(tmp, file); };

  /* GitHub's own word on its hourly check; no clear answer (offline, not there yet) says nothing either way */
  async function askWatch(now) {
    if (now - asked < WATCH_MS) return;
    asked = now;
    try {
      const j = await (await get(WATCH_URL, { headers: { 'user-agent': 'workspace-helper' }, signal: AbortSignal.timeout(10000) })).json();
      if (j && typeof j.state === 'string') watch = { at: new Date(now).toISOString(), ok: j.state === 'active' };
    } catch (e) { /* tomorrow */ }
  }

  async function beat(results) {
    if (busy) return;
    busy = true;
    try {
      const now = clock();
      if (!state) state = read();
      await askWatch(now);
      const d = decide(state, watch ? Object.assign({ watch }, results) : results, now), unsent = (state.unsent || []).concat(d.email ? [d.email] : []);
      // what isn't sent yet is remembered through a restart, and tried again every ten minutes
      state = Object.assign(d.state, unsent.length ? { unsent } : {});
      if (d.email) write(state);
      if (unsent.length && now >= retry) {
        try {
          if (!o.mail || !o.mail.ready()) throw new Error('no Gmail sign-in');
          await o.mail.send({ to, subject: unsent[unsent.length - 1].subject, html: unsent.map(m => m.html).join('') });
          log('heartbeat: emailed Matt: ' + unsent.map(m => m.subject).join('; '));
          delete state.unsent; write(state); retry = 0;
        } catch (e) { retry = now + BEAT_MS; log('heartbeat: the email to Matt didn\'t go (' + e.message + '); trying again in ten minutes'); }
      }
      if (now - sent >= BEAT_MS) {
        write(state);
        const bad = Object.keys(state.failing);
        // 'unsent': GitHub's watch tells Matt instead (helper_pulse)
        await o.client.upsert('sync_state', [{ kind: KIND, checked_at: new Date(now).toISOString(), ok: !bad.length && !state.unsent, detail: state.unsent ? 'unsent' : bad.length ? 'failing: ' + bad.join(', ') : 'running' }], 'kind');
        sent = now;
      }
    } catch (e) { log('heartbeat: ' + e.message); } finally { busy = false; }
  }
  return { beat };
}

module.exports = { createHeartbeat, decide, nameOf, FILE, KIND, BEAT_MS, QUIET_MS };
