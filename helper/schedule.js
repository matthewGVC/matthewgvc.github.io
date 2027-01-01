/* ============================================================
   SCHEDULE — when the helper runs its jobs (plan §4, spec §2.5).

     due(now, last, opts) → the job names that should run now
       last = { de, scan, backup, asana, asanaFull, people: Date } (latest start of each)
       opts.asana = true adds the three Asana jobs, and asanaWrite each minute
       (the team's edits going to Asana, overhaul step 5), and asanaEvents each
       minute (the one-minute sync, Asana's events feed, helper/asana-events.js);
       without a token the runner leaves them off, so they are never due.
       opts.budget = true adds the hourly budget read (D113); without a
       Google sign-in the runner leaves it off.
       opts.calendar = true adds the calendar read once an hour (helper/calendar/job.js, D143; Matt,
       2026-12-14: "we can even cut it down to once an hour");
       without the Google calendar sign-in the runner leaves it off.
       opts.driveFollow = true adds the Drive-follows-an-Asana-rename job each minute
       (helper/drive-follow.js); the runner leaves it off unless cfg.driveFollowsNames.
       opts.factsBackup = true adds the nightly facts backup (2:45, helper/facts-backup.js);
       it needs no sign-in, so the runner always passes it.
       opts.accounts = true adds the daily read of the team's Asana accounts (3:20, helper/talk-write.js); the runner passes it with the token.
       opts.leads = true adds the daily leads read (5:00, helper/fub/job.js, stage 11d; counts only, it rests until the
       counts are switched on); the runner leaves it off unless fub.json exists in the helper's home.
       opts.pipeline = true adds the daily ND Pipeline read (4:30, helper/pipeline.js, stage R1); the runner passes it
       whenever the helper has its Asana token (and its own account).
       opts.closings = true adds the daily track record (4:45, helper/deals/closings.js, stage R5); it reads what the
       Asana reads stored, so the runner passes it with the Asana token.
       opts.site = true adds the team website's daily update (7:30, after the 7:00 Elliman read; helper/site/job.js); the runner
       leaves it off unless framer.json and site-on.json are in the helper's home.
       opts.weekly = true adds the Sunday email (Sundays 18:00, overhaul step
       3); without the helper's Gmail sign-in the runner leaves it off.
       opts.teamWeekly = true adds the team's weekly emails (stage 13, helper/weekly/team.js): Sundays 18:00 in New York, whatever
       clock the PC is on, for three hours and never later; the runner leaves it off unless team-emails.json says on.

   Each job has a daily time (local clock). A job is due when its last run
   started before the most recent occurrence of that time, so a PC that was
   off at 7:00 catches up as soon as the helper starts, and a job never runs
   twice for the same slot.
   ============================================================ */
'use strict';

const TIMES = { de: [7, 0], scan: [2, 0], backup: [2, 30] };
const ASANA_TIMES = { asanaFull: [3, 0], people: [3, 15] };   // nightly full read, then People
const FACTS_BACKUP_TIMES = { factsBackup: [2, 45] };         // after the 2:30 database copy; only under opts.factsBackup
const LEADS_TIMES = { leads: [5, 0] };                         // after the 3:00 and 3:15 Asana reads; only under opts.leads
const ACCOUNTS_TIMES = { accounts: [3, 20] };                  // after the People read 3:15; only under opts.accounts
const NEWSLETTER_TIMES = { newsletter: [5, 20] };              // after the leads read 5:00; only under opts.newsletter
const PIPELINE_TIMES = { pipeline: [4, 30] };                  // after the 3:00 and 3:15 Asana reads, before leads 5:00; only under opts.pipeline
const CLOSINGS_TIMES = { closings: [4, 45] };                  // after every Asana read, so a PC that was off overnight reads Asana first; only under opts.closings
const SITE_TIMES = { site: [7, 30] };                          // after the Elliman read 7:00; only under opts.site
const ASANA_EVERY_MS = 30 * 60 * 1000;                        // the plain read, all day
const BUDGET_EVERY_MS = 60 * 60 * 1000;                       // the pro-forma sheets, all day
const ASANA_WRITE_EVERY_MS = 55 * 1000;                       // the team's edits to Asana, each minute
const ASANA_EVENTS_EVERY_MS = 55 * 1000;                      // what changed in Asana, each minute
const DRIVE_FOLLOW_EVERY_MS = 55 * 1000;                      // a renamed task's Drive folder, each minute
const CALENDAR_EVERY_MS = 60 * 60 * 1000;                     // the info@ calendars, once an hour
const WEEKLY_TIME = [0, 18, 0];                               // the Sunday email: Sunday 18:00

function lastSlot(now, h, m) {
  const t = new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, m, 0, 0);
  if (t > now) t.setDate(t.getDate() - 1);
  return t;
}

const WEEKLY_OPEN_MS = 24 * 60 * 60 * 1000;

// the most recent Sunday 18:00 at or before now
function lastWeekly(now) {
  const t = new Date(now.getFullYear(), now.getMonth(), now.getDate(), WEEKLY_TIME[1], WEEKLY_TIME[2], 0, 0);
  t.setDate(t.getDate() - ((t.getDay() - WEEKLY_TIME[0] + 7) % 7));
  if (t > now) t.setDate(t.getDate() - 7);
  return t;
}

/* the team's emails: Sunday 18:00 to 21:00 in New York */
const TEAM_WEEKLY = { day: 'Sun', from: 18, to: 21 };
function teamWeeklySlot(now) {   // when this Sunday's slot opened, or null outside it
  const p = {};
  new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', hour: 'numeric', hourCycle: 'h23', minute: 'numeric', second: 'numeric' }).formatToParts(now).forEach(x => { p[x.type] = x.value; });
  if (p.weekday !== TEAM_WEEKLY.day || +p.hour < TEAM_WEEKLY.from || +p.hour >= TEAM_WEEKLY.to) return null;
  return new Date(now.getTime() - (((+p.hour - TEAM_WEEKLY.from) * 60 + +p.minute) * 60 + +p.second) * 1000 - now.getMilliseconds());
}

function due(now, last, opts) {
  const withAsana = !!(opts && opts.asana);
  const slots = Object.assign({}, TIMES, withAsana ? ASANA_TIMES : {}, opts && opts.factsBackup ? FACTS_BACKUP_TIMES : {}, opts && opts.leads ? LEADS_TIMES : {}, opts && opts.pipeline ? PIPELINE_TIMES : {}, opts && opts.closings ? CLOSINGS_TIMES : {}, opts && opts.newsletter ? NEWSLETTER_TIMES : {}, opts && opts.site ? SITE_TIMES : {}, opts && opts.accounts ? ACCOUNTS_TIMES : {});
  const out = Object.keys(slots).filter(k => {
    const slot = lastSlot(now, slots[k][0], slots[k][1]);
    return !(last && last[k]) || new Date(last[k]) < slot;
  });
  if (withAsana && (!(last && last.asana) || now - new Date(last.asana) >= ASANA_EVERY_MS)) out.push('asana');
  // the team's edits to Asana: every minute (a tick is a minute; the slack keeps a slow tick from skipping one)
  if (withAsana && (!(last && last.asanaWrite) || now - new Date(last.asanaWrite) >= ASANA_WRITE_EVERY_MS)) out.push('asanaWrite');
  // what changed in Asana: every minute, the same way
  if (withAsana && (!(last && last.asanaEvents) || now - new Date(last.asanaEvents) >= ASANA_EVENTS_EVERY_MS)) out.push('asanaEvents');
  // the Drive folder following an Asana rename: each minute, only when the runner says so (cfg.driveFollowsNames)
  if (opts && opts.driveFollow && (!(last && last.driveFollow) || now - new Date(last.driveFollow) >= DRIVE_FOLLOW_EVERY_MS)) out.push('driveFollow');
  if (opts && opts.budget && (!(last && last.budget) || now - new Date(last.budget) >= BUDGET_EVERY_MS)) out.push('budget');
  // the calendar read: once an hour
  if (opts && opts.calendar && (!(last && last.calendar) || now - new Date(last.calendar) >= CALENDAR_EVERY_MS)) out.push('calendar');
  // a week's email only on its own Sunday: a PC that was off all Sunday skips it rather than sending it on Wednesday
  if (opts && opts.weekly) {
    const slot = weeklySlot(now);
    if (slot && (!(last && last.weekly) || new Date(last.weekly) < slot)) out.push('weekly');
  }
  if (opts && opts.teamWeekly) {
    const slot = teamWeeklySlot(now);
    if (slot && (!(last && last.teamWeekly) || new Date(last.teamWeekly) < slot)) out.push('teamWeekly');
  }
  return out;
}

/* when Matt's Sunday email was due, or null once its day is over */
function weeklySlot(now) { const slot = lastWeekly(now); return now - slot < WEEKLY_OPEN_MS ? slot : null; }

module.exports = { teamWeeklySlot, weeklySlot, due, TIMES, CALENDAR_EVERY_MS };
