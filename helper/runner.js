/* ============================================================
   RUNNER — runs the helper's daily jobs when they're due (schedule.js).

     const r = createRunner({ jobs: { de, scan, backup }, last })
     await r.tick(now)     runs every due job, one at a time
     r.lastRuns()          → { de: { at, ok, error? }, … }  (for /health)
   Asana jobs (asana every 30 min, asanaFull 03:00, people 03:15, asanaWrite and
   asanaEvents each minute) exist only when the config holds a token; the full
   read also counts as the plain one. asanaWrite also runs the Asana name fix
   (asana-name-fix.js) when the config says asanaNameFix: true. A listing's stage rows (R3) are written only while
   stage-write.json in the helper's home says on (asana-write.js's header); at start a stage row left working is failed.
   The driveFollow job (each minute) exists only when the config says driveFollowsNames: true (off by default).
   The budget job (hourly) exists only once Google sign-in is saved (budget/sign-in.js).
   The leads job (once a day at 5:00; stage 11d, helper/fub/job.js) exists only when fub.json is in the helper's home (checked by
   name here, opened only inside fub/read.js); it reads Follow Up Boss for counts only and rests until Matt switches the counts on.
   The pipeline job (once a day at 4:30; stage R1, helper/pipeline.js) exists whenever the config holds a token, with no other switch;
   it reads Jonathan's ND Pipeline project and keeps its own run day in the helper's home (pipeline-run.json).
   The closings job (once a day at 4:45; stage R5, helper/deals/closings.js) exists with the token too: it rebuilds the track record from
   what is already in the database, asks nothing of Asana, and keeps its own run day in the helper's home (closings-run.json).
   The accounts job (once a day at 3:20) keeps the team's Asana accounts while assigning or comments are on (talk-write.js).
   The calendar job (once an hour; stage 10) exists only once
   google-calendar.json exists (calendar/sign-in.js); without the Anthropic key it aborts. It runs inside the tick
   like the others and stops starting new work after 60 seconds, so it holds up the Asana jobs for a minute an hour at most.
     r.start()             ticks every minute, and looks every 15 s for a waiting edit to Asana (poll)
     r.poll(now)           starts the writer at once when asana_writes holds a waiting row and nothing else is running

   A job that fails is still recorded as run for its slot, so a broken job
   waits for its next slot instead of retrying every minute; its error shows
   on /health and, through sync_runs, on the overview.
   startRunner(cfg) wires the real jobs; it does nothing without the helper's
   account.
   ============================================================ */
'use strict';

const path = require('path'), fs = require('fs');
const { due } = require('./schedule.js');
const { runReason } = require('../assets/js/workspace-data.js');

const POLL_EVERY_MS = 15000;   // how often to look for a waiting edit to Asana (decision 39)

function createRunner(o) {
  const last = Object.assign({}, o.last || {});
  const results = {}, off = {};   // off: a job whose own switch is off
  let busy = false, polling = false, timer = null, pollTimer = null;

  // one job, recorded as run for its slot (a failure is recorded, never thrown)
  async function runJob(k, at) {
    const before = results[k], prior = last[k];
    last[k] = at;
    if (k === 'asanaFull') last.asana = at;
    try {
      const r = await o.jobs[k]();
      if (r && r.held) { last[k] = prior; off[k] = !!r.off; if (r.off) delete results[k]; return; }
      delete off[k];   // it waits for Matt to start automatic changes again (notices.js): not run, and not failed
      if (r && r.ok && /^(Already|Not before)/.test(r.skipped || '')) return;   // its day is done or not yet begun: that says nothing new, good or bad
      // a job can finish without throwing yet say it did not finish: an abort (a DE run its checks stopped), or ok
      // false (an Asana read that was partial, a budget read where every sheet failed)
      const notOk = r && (r.ok === false || (r.report && r.report.ok === false));
      const stopped = r && ((r.report && r.report.ok === false && r.report.aborted) || r.aborted)
        || (notOk && ((r.report && r.report.aborted) || r.aborted || runReason(r.errors) || 'The run did not finish cleanly'));
      results[k] = stopped ? { at: last[k].toISOString(), ok: false, error: stopped } : { at: last[k].toISOString(), ok: true };
      if (r && r.warnings && r.warnings.length) results[k].warnings = r.warnings.slice();
    }
    catch (e) { results[k] = { at: last[k].toISOString(), ok: false, error: e.message }; }
    if (results[k].warnings) console.log(new Date().toLocaleString() + ' ' + k + ': ' + results[k].warnings.join('; ').slice(0, 400));
    // one line in the log when a job starts failing and one when it works again, never one a minute
    const failed = !results[k].ok, was = !!(before && !before.ok);
    if (failed !== was) console.log(new Date().toLocaleString() + ' ' + k + (failed ? ' failed: ' + String(results[k].error).replace(/\s+/g, ' ').slice(0, 200) : ' works again'));
    // the website's update can stop for a new reason while an old one stands, and each names what a person has to look at
    else if (k === 'site' && failed && before.error !== results[k].error) console.log(new Date().toLocaleString() + ' site failed: ' + String(results[k].error).replace(/\s+/g, ' ').slice(0, 200));
  }

  /* the 15-second look (stage 5, decision 39): one cheap read for a waiting edit to Asana; if one waits and nothing
     else is running, the writer starts now instead of at the next minute's tick (the tick stays as the backstop).
     Nothing happens without an asanaWrite job (no token) or a pollWaiting check, and a look never overlaps another
     look or a tick: a job already running is waited for, the next look finds the row still waiting. */
  async function poll(now) {
    if (!o.jobs.asanaWrite || !o.pollWaiting || busy || polling) return;
    polling = true;
    try {
      let waiting = false;
      try { waiting = await o.pollWaiting(); } catch (e) { return; }   // a failed read waits for the next look
      if (!waiting || busy) return;
      busy = true;
      try { await runJob('asanaWrite', now || new Date()); } finally { busy = false; }
    } finally { polling = false; }
  }

  async function tick(now) {
    if (busy) return;
    busy = true;
    try {
      const at = now || new Date();
      if (o.onTick) { try { o.onTick(); } catch (e) { /* the usage count never stops the jobs */ } }
      if (o.beat) await o.beat(JSON.parse(JSON.stringify(results)), Object.keys(o.jobs).filter(k => !off[k]));   // heartbeat.js: never throws; a job switched off is nobody's problem
      // a job that was still waiting when its time ran out is never due again, so it is asked here (weekly/wait.js), before the next Sunday's
      // own try starts its note afresh
      for (const k of Object.keys(o.jobs)) {
        const why = o.jobs[k] && o.jobs[k].lapsed && o.jobs[k].lapsed(at);
        if (why) { results[k] = { at: at.toISOString(), ok: false, error: why }; console.log(new Date().toLocaleString() + ' ' + k + ' failed: ' + why); }
      }
      const withAsana = !!(o.jobs.asana || o.jobs.asanaFull || o.jobs.people || o.jobs.asanaWrite || o.jobs.asanaEvents);
      for (const k of due(at, last, { asana: withAsana, budget: !!o.jobs.budget, driveFollow: !!o.jobs.driveFollow, calendar: !!o.jobs.calendar, leads: !!o.jobs.leads, pipeline: !!o.jobs.pipeline, closings: !!o.jobs.closings, newsletter: !!o.jobs.newsletter, site: !!o.jobs.site, weekly: !!o.jobs.weekly, teamWeekly: !!o.jobs.teamWeekly, accounts: !!o.jobs.accounts, factsBackup: true })) {
        if (!o.jobs[k]) continue;
        // the nightly full read already covers the plain read that is due beside it
        if (k === 'asana' && last.asana && last.asana >= at) continue;
        await runJob(k, at);
      }
    } finally { busy = false; }
  }

  return {
    tick,
    poll,
    lastRuns: () => JSON.parse(JSON.stringify(results)),
    usage: () => (o.usage ? o.usage() : null),
    start: () => {
      tick(); timer = setInterval(() => tick(), 60000);
      if (o.pollWaiting && o.look) o.look.add(r => (!r || r.writes ? poll() : null));   // the app's one look (look.js), in place of a timer of its own
      else if (o.pollWaiting) pollTimer = setInterval(() => poll(), o.pollEvery || POLL_EVERY_MS);
      return timer;
    },
    stop: () => { clearInterval(timer); clearInterval(pollTimer); }
  };
}

/* the Asana jobs, only when the config holds a token; all share one in-flight run
   (opts.fetch: a stand-in for Asana, for tests) */
function asanaJobs(cfg, client, syncNow, opts) {
  if (!cfg.asanaToken) return {};
  const sync = syncNow || (o => require('./asana-sync.js').syncNow(o));
  const go = (kind, extra) => () => require('./inflight.js').runAsana(kind, () => sync(Object.assign({ cfg, client }, extra)));
  // the one-minute sync (Asana's events feed): its reads call sync directly, never through runAsana
  // again (a plain read would wait for ever on the events run that asked for it)
  const asanaEvents = () => require('./inflight.js').runAsana('events', async () => {
    const { createAsana } = require('./asana/client.js');
    const home = cfg.home || require('./config.js').home();
    const r = await require('./asana-events.js').checkEvents({ cfg, client, asana: createAsana(cfg, { fetch: opts && opts.fetch }),
      sync: o => sync(Object.assign({ cfg, client }, o)), stateFile: path.join(home, 'asana-events.json') });
    return r.ok ? r : Object.assign({}, r, { aborted: r.detail });
  });
  // the team's edits to Asana (0021): a field write left half-done when the helper stopped is tried again, field by
  // field over the writer's own keys, so a stage row (R3) is never among them: a half-done stage move is failed
  // instead and never run again (the person asks again, and the writer's compare finishes or refuses it)
  let first = true;
  // what the app has just changed in Asana it reads again itself (follow-write.js), in place of waiting for the feed
  const follow = require('./follow-write.js').createFollow({ db: client, sync: gids => sync({ cfg, client, kind: 'events', gids }), settleMs: opts && opts.settleMs });
  const asanaWrite = async () => {
    if (first) {
      first = false;
      const mayHave = rows => (rows || []).forEach(follow.add);   // stopped part-way, so Asana may hold it: read what it says now
      await client.update('asana_writes', { status: 'working', field: 'stage' },
        { status: 'failed', done_at: new Date().toISOString(), error: require('./asana-write.js').STAGE_SAY.restart }).then(mayHave).catch(() => {});
      // a step's tick half-done at the stop may have landed: said so, and never sent again (0070)
      const STEP = require('../assets/js/asana-fix.js').STEP;
      await client.update('asana_writes', { status: 'working', field: STEP.FIELD }, { status: 'failed', done_at: new Date().toISOString(), error: STEP.SAY.maybe }).then(mayHave).catch(() => {});
      for (const k of require('./asana-write.js').WORKSPACE_KEYS) await client.update('asana_writes', { status: 'working', field: k }, { status: 'waiting' }).catch(() => {});
    }
    let r = null, failed = null;
    try { r = await require('./asana-write.js').writeWaiting({ db: client, cfg, fetch: opts && opts.fetch, onSent: follow.add, nothingWaits: opts && opts.look ? () => opts.look.none('writes') : undefined }); } catch (e) { failed = e; }
    // the name fix (off unless asanaNameFix is true): its failure never fails or hides the edits' result
    if (cfg.asanaNameFix === true) {
      let names;
      try { names = await require('./asana-name-fix.js').fixNames({ db: client, cfg, fetch: opts && opts.fetch, onSent: follow.add }); }
      catch (e) { names = { error: e.message }; console.error('name fix: ' + e.message); }
      if (r) r = Object.assign({}, r, { names });
    }
    await follow.run();
    if (failed) throw failed;
    return r;
  };
  return { asana: go('plain', {}), asanaFull: go('full', { full: true }), people: go('people', { kind: 'people' }), asanaWrite, asanaEvents };
}

/* the 15-second look's read: is any edit to Asana waiting? One row at most, and no call to Asana. Only with a token.
   A listing's dates (a fix row, R9) count only while fix-write.json says on, its address (a name row) only while that file says names, a price only while it says prices,
   who has a task (assign) only while it says assign, a comment only while it says comments. A stage row (R3) counts only while the stage switch says on in any market (stage-write.json in the helper's home, read at each
   look): while it is off the read leaves stage rows out, so they never start the writer. */
function asanaWritePoll(cfg, client) {
  if (!cfg.asanaToken) return null;
  const AW = require('./asana-write.js'), NT = require('./notices.js');
  return async () => {
    const sw = AW.readStageSwitch(AW.stageSwitchFile(cfg.home));
    return (await client.select('asana_writes', { status: 'waiting' }, 'id', { limit: 1, where: [AW.queueFilter(sw, AW.readFixSwitch(AW.fixSwitchFile(cfg.home)), AW.readStepSwitch(AW.fixSwitchFile(cfg.home)), require('./address-write.js').readNameSwitch(AW.fixSwitchFile(cfg.home)), require('./address-write.js').readNameSwitch(AW.fixSwitchFile(cfg.home), 'prices'), require('./talk-write.js').readSwitch(AW.fixSwitchFile(cfg.home), 'assign'), require('./talk-write.js').readSwitch(AW.fixSwitchFile(cfg.home), 'comment'))].concat(await NT.holding(client) ? [AW.NT_PEOPLE] : []) })).length > 0;
  };
}

/* the team's Asana accounts for "who has this" (talk-write.js keepAccounts): with the token; the job itself waits while both switches are off */
function accountsJobs(cfg, client, opts) {
  if (!cfg.asanaToken) return {};
  return { accounts: () => require('./talk-write.js').keepAccounts({ db: client, cfg, fetch: opts && opts.fetch }) };
}

/* the budget job, only once the helper holds a Google sign-in (D113) */
function budgetJobs(cfg, client) {
  const { createSheets } = require('./budget/sheets.js');
  const sheets = createSheets(cfg);
  return sheets.ready() ? { budget: () => require('./budget-sync.js').syncNow({ cfg, client, sheets }) } : {};
}

/* the calendar job (stage 10), only once the helper holds the calendar sign-in (D143); it runs once an hour, 60 seconds at most;
   usage is the helper's guard on paid questions (usage.js), opts.fetch a test's stand-in for Google */
function calendarJobs(cfg, client, usage, opts) {
  const { createCalendar } = require('./calendar/google.js');
  const cal = createCalendar(cfg, { fetch: opts && opts.fetch });
  if (!cal.ready()) return {};
  const { makeAsk, DEFAULT_MODEL, SECOND_MODEL, SECOND_TIMEOUT_MS } = require('./calendar/classify.js'), { withBackup } = require('./claude-via.js');
  const first = withBackup(makeAsk(cfg), { model: DEFAULT_MODEL }), second = withBackup(makeAsk(cfg, { model: SECOND_MODEL, timeoutMs: SECOND_TIMEOUT_MS }), { model: SECOND_MODEL });
  const memo = {};   // the stored rows and the places, kept between runs (job.js STORE_MS)
  /* while claude-via.json sends the questions through the PC's Claude Code, the calendar job rests (claude-via.js) */
  const resting = () => require('./claude-via.js').readVia(cfg.home || require('./config.js').home()).cli;
  return { calendar: () => (resting() ? Promise.resolve(null) : require('./calendar/job.js').runCalendar({ cfg, client, cal, ask: first, second, memo, usage })) };
}

/* the leads job (stage 11d): only when fub.json exists, checked by name (the file is opened only inside fub/read.js).
   Its record of runs is in the helper's home (leads-run.json), not sync_runs: while the counts are off it writes nothing,
   so a restart starts the job at once and it finds the state. opts.createFub: a test's stand-in for the reader. */
function leadsReady(cfg) {
  try { return fs.existsSync(path.join(cfg.home || require('./config.js').home(), 'fub.json')); } catch (e) { return false; }
}
function leadsJobs(cfg, client, opts) {
  if (!leadsReady(cfg)) return {};
  const home = cfg.home || require('./config.js').home();
  return { leads: () => require('./fub/job.js').run({ createFub: (opts && opts.createFub) || require('./fub/read.js').createFub, client, home }) };
}

/* the newsletter sign-ups (2026-12-21): only when both key files exist, checked by name; its own switch is newsletter-on.json */
function newsletterJobs(cfg) {
  const home = cfg.home || require('./config.js').home(), N = require('./mailerlite/newsletter.js');
  return N.ready(home) ? { newsletter: () => N.run({ home }) } : {};
}

/* the team website (helper/site/job.js): only with its key file and its own switch; one run a New York day, kept in site-run.json */
function siteJobs(cfg, client, exportsDir) {
  const home = cfg.home || require('./config.js').home(), T = require('./site/job.js');
  return T.ready(home) ? { site: () => T.run({ client, home, keep: T.keeper('daily', exportsDir || require('./config.js').MAIN_EXPORTS, true) }) } : {};
}

/* the pipeline job (stage R1): with the Asana token, like the Asana jobs; opts.fetch is a test's stand-in for Asana */
function pipelineJobs(cfg, client, opts) {
  if (!cfg.asanaToken) return {};
  const home = cfg.home || require('./config.js').home();
  const asana = require('./asana/client.js').createAsana(cfg, { fetch: opts && opts.fetch });
  return { pipeline: () => require('./pipeline.js').run({ client, asana, cfg, home }) };
}

/* the track record (stage R5): built from the tasks the Asana reads stored, so without a token there is nothing to build */
function closingsJobs(cfg, client) {
  if (!cfg.asanaToken) return {};
  const home = cfg.home || require('./config.js').home();
  return { closings: () => require('./deals/closings.js').run({ client, cfg, home }) };
}

/* a renamed Asana task renames its Drive folder in place: only when the config says driveFollowsNames: true;
   with the app's one look (look.js) it reads only when a rename is new, or 9 minutes after its last read: the look speaks for the last 15,
   so none is missed. After a run that did not end well it always reads */
const FOLLOW_REST_MS = 9 * 60 * 1000;
function driveFollowJobs(cfg, client, look, run) {
  if (cfg.driveFollowsNames !== true) return {};
  const go = run || (() => require('./drive-follow.js').run({ cfg, db: client }));
  let at = 0;
  return { driveFollow: async () => {
    if (look && at && Math.abs(Date.now() - at) < FOLLOW_REST_MS && look.none('named')) return { renamed: [], flagged: [] };
    at = 0;
    const r = await go(), now = Date.now();
    if (!(r && r.aborted)) at = now;
    return r;
  } };
}

/* the Sunday email, only once the helper holds its Gmail sign-in (helper/mail/sign-in.js) */
function weeklyJobs(cfg, client) {
  const { createMail } = require('./mail/gmail.js');
  const mail = createMail(cfg);
  const waits = require('./weekly/wait.js').noteIn(require('path').join(cfg.home || require('./config.js').home(), 'weekly-wait.json')), weekly = () => require('./weekly-report.js').sendWeekly({ cfg, client, mail, waits });
  weekly.lapsed = at => require('./weekly/wait.js').lapsed(waits, at, require('./schedule.js').weeklySlot);
  return mail.ready() ? { weekly } : {};
}

/* the team's weekly emails (stage 13): no such job unless team-emails.json in the helper's home says on, and the Gmail sign-in is there */
function teamWeeklyJobs(cfg, client, mailer) {
  const T = require('./weekly/team.js');
  if (!T.setting(T.homeOf(cfg)).on) return {};
  const mail = mailer || require('./mail/gmail.js').createMail(cfg);
  const waits = require('./weekly/wait.js').noteIn(require('path').join(T.homeOf(cfg), 'team-emails-wait.json')), teamWeekly = async () => {
    const r = await T.sendTeam({ cfg, client, mail, waits });
    if (!r.held) console.log('The team\'s weekly emails: ' + r.sent + ' sent, ' + r.quiet + ' with nothing to say, ' + r.failed + ' failed.');
    return r;
  };
  teamWeekly.lapsed = at => require('./weekly/wait.js').lapsed(waits, at, require('./schedule.js').teamWeeklySlot);
  return mail.ready() ? { teamWeekly } : {};
}

/* startup: only the newest run of each kind, and the newest full Asana read (C1) */
const RUN_KINDS = ['de', 'scan', 'asana', 'people', 'budget'];   // the calendar, leads, pipeline and closings jobs aren't in sync_runs: a restart starts them at once
async function readLastRuns(client) {
  const newest = { order: 'started_at.desc', limit: 1 };
  const rows = [];
  for (const kind of RUN_KINDS) rows.push.apply(rows, await client.select('sync_runs', { kind }, 'kind,started_at', newest));
  const full = await client.select('sync_runs', { kind: 'asana', 'totals->>full': 'true' }, 'kind,started_at', newest);
  return rows.concat(full.map(r => Object.assign({}, r, { totals: { full: true } })));
}

/* last-run map from sync_runs rows; the last full read is the asana row with totals.full */
function lastFromRuns(runs) {
  const last = {};
  runs.forEach(r => {
    if (!last[r.kind] || r.started_at > last[r.kind]) last[r.kind] = r.started_at;
    if (r.kind === 'asana' && r.totals && r.totals.full && (!last.asanaFull || r.started_at > last.asanaFull)) last.asanaFull = r.started_at;
  });
  Object.keys(last).forEach(k => { last[k] = new Date(last[k]); });
  return last;
}

/* tonight's backup folder, named for the local date: the schedule runs on the PC's clock, so a catch-up in the evening
   is still that day's folder (the UTC date would be tomorrow's, and the 2:30 run would find it already taken) */
function nightlyDir(exportsDir, now) {
  return path.join(exportsDir, 'supabase-nightly-' + require('./facts-backup.js').dateOf(now || new Date()));
}

/* backups aren't in sync_runs: the newest nightly folder with a manifest is the last run */
function lastBackup(exportsDir) {
  let dirs = [];
  try { dirs = fs.readdirSync(exportsDir).filter(f => /^supabase-nightly-\d{4}-\d{2}-\d{2}$/.test(f)).sort().reverse(); }
  catch (e) { return null; }
  for (const d of dirs) {
    try { return fs.statSync(path.join(exportsDir, d, 'manifest.json')).mtime; } catch (e) { /* unfinished: try the one before */ }
  }
  return null;
}

async function startRunner(cfg, look) {
  const client = require('./supabase.js').createClient(cfg);
  if (!client.ready()) return null;
  let last = {};
  try {
    last = lastFromRuns(await readLastRuns(client));
  } catch (e) { /* table not there yet: everything is due */ }
  { const via = require('./claude-via.js').readVia(cfg.home); if (via.cli) console.log('Questions to Claude go through this PC\'s Claude Code' + (via.until ? ' until ' + via.until : '') + ', ' + via.claudeADay + ' a day at most; the calendar job rests meanwhile.'); }
  /* the guard on paid questions to Claude and the daily usage line (helper/usage.js) */
  const usage = require('./usage.js').createUsage(cfg.home, {
    claudeADay: () => require('./claude-via.js').readVia(cfg.home).claudeADay,
    onNote: what => console.log('usage: ' + what),
    /* one sync_runs row (kind 'usage', not ok) when the questions stop for the day: the Errors page shows it to Matt */
    onStop: why => { const at = new Date().toISOString(); console.log('usage: ' + why); client.insert('sync_runs', { kind: 'usage', started_at: at, finished_at: at, ok: false, errors: [{ detail: why }] }).catch(() => {}); }
  });
  const exportsDir = path.join(__dirname, '..', 'exports');
  const backedUp = lastBackup(exportsDir);
  if (backedUp) last.backup = backedUp;
  const sent = require('./weekly-report.js').lastSent(cfg);
  if (sent) last.weekly = sent;
  const T = require('./weekly/team.js'), teamSent = T.lastSent(T.homeOf(cfg));
  if (teamSent) last.teamWeekly = teamSent;
  const heart = require('./heartbeat.js').createHeartbeat({ home: cfg.home || require('./config.js').home(), client, mail: require('./mail/gmail.js').createMail(cfg) });
  const runner = createRunner({
    last,
    beat: (r, names) => heart.beat(r, names),
    usage: () => usage.status(),
    onTick: () => usage.tick(client.rowsRead(), m => console.log(m)),
    pollWaiting: asanaWritePoll(cfg, client) || undefined,
    look: look || undefined,
    jobs: {
      // then the small copies of the open listings' photos (de/cover-copies.js), which never change how the read itself went
      de: () => require('./de-sync.js').syncNow({ cfg, client }).then(async r => { await require('./de/cover-copies.js').after(client, r); return r; }),
      ...asanaJobs(cfg, client, null, { look }),
      ...accountsJobs(cfg, client),
      ...budgetJobs(cfg, client),
      ...calendarJobs(cfg, client, usage),
      ...leadsJobs(cfg, client),
      ...newsletterJobs(cfg),
      ...siteJobs(cfg, client, exportsDir),
      ...pipelineJobs(cfg, client),
      ...closingsJobs(cfg, client),
      ...weeklyJobs(cfg, client),
      ...teamWeeklyJobs(cfg, client),
      ...driveFollowJobs(cfg, client, look),
      factsBackup: () => require('./facts-backup.js').run({ client, outRoot: path.join(exportsDir, 'facts-backup') }),
      scan: () => require('./scan.js').scanAll({ client, driveRoot: 'G:\\Shared drives', read: require('./notices.js').reader(cfg), links: gid => { const s = require('./folder-make.js').readSwitch(path.join(cfg.home || require('./config.js').home(), 'folder-asana.json')); return s.on || s.only.indexOf(String(gid)) !== -1; }, ask: usage.guard(require('./folder-ai.js').makeAsk(cfg), 'folders') }),
      // the copy off this PC is made only once Matt has run helper/backup-key.js (backup-copy.js)
      backup: () => require('./backup.js').nightly({ client, home: cfg.home, outDir: nightlyDir(exportsDir), copyTo: 'G:\\My Drive\\GVC Workspace Backups' })
    }
  });
  runner.start();
  return runner;
}

module.exports = { accountsJobs, createRunner, startRunner, asanaJobs, asanaWritePoll, calendarJobs, leadsJobs, newsletterJobs, siteJobs, teamWeeklyJobs, driveFollowJobs, leadsReady, pipelineJobs, closingsJobs, nightlyDir, lastFromRuns, readLastRuns, lastBackup };
