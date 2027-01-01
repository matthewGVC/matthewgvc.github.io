/* ============================================================
   ASANA EVENTS — the one-minute sync (stage 2). Each minute the helper asks
   Asana's events feed what changed in each listing project since the last
   check, and reads just those tasks again. It only asks (GET); nothing here
   writes to Asana.

     await checkEvents({ cfg, client, asana, sync, stateFile, now? })
       cfg        the helper config (cfg.asana.listings: { market: projectGid })
       client     helper/supabase.js: reads asana_tasks' links, upserts sync_state
       asana      createAsana(...) (GET only; events() and get())
       sync       asana-sync.js syncNow itself, never through runAsana again
                  (runner.js asanaEvents: a plain read would wait on this run for ever)
       stateFile  <helper home>/asana-events.json, { [projectGid]: token, failures?, firstFailedAt?, lastFailedAt?,
                  plainWaiting?, lastPlainAt? }
                  after 3 failed checks in a row, at most one check in 10 minutes until one succeeds
                  (a skipped minute returns { skipped: true } and writes nothing)
     → { ok, gids, gap, detail }

   For each listing project it reads the feed from the saved token until Asana
   says there's no more, collecting the tasks named: a 'task' event's own gid, or
   a 'story' (a comment, a field change) whose parent is a task. A task cached as
   ignored (asana_tasks.ignored) with no deal is dropped: no read for it (one linked to a deal is read). A gid no deal is
   linked to (asana_tasks.property_id, read once; a pitch alone doesn't count:
   the dormant pitch-won path would make a deal with no development) is looked
   up for its parent (up to three levels), so a ticked subtask counts as its
   listing; a 404 there (a deleted task or checklist item) drops the gid, neither
   a failure nor a gap, and any other failure of that lookup but a refused token
   (a 403, a 500) makes it a gap, so one bad task never holds up the feed.

   A gid already in asana_tasks (any kind) with no property_id, no pitch_id and not ignored is
   known (a task linked only by a pitch keeps the at-once plain read above): no parent lookup
   (it's a top task the plain read already met); a subtask whose parent climb reaches a known task waits too, and it no longer makes the check a gap. It sets
   plainWaiting (the time the first one was seen) instead. A gid not in asana_tasks goes through
   the parent lookup as before and, if still not linked, is a gap (a new Lead or listing appears
   within a minute). The plain read runs when the check is a gap, or when plainWaiting is set and
   lastPlainAt is missing or at least PLAIN_EVERY (15 minutes) old, which also fires on a minute
   with no events at all. After a successful plain read plainWaiting is cleared and lastPlainAt
   set. A deferred read shows in detail as '... (N waiting for the 15-minute read)'.

   An events run only updates deals it already has: it carries no development
   projects, so a new house couldn't join its development. So a gid still not
   linked (a new Lead, a new listing), a project with no token yet, or a token
   Asana says is too old (412, about a day) makes the check a gap: the ordinary
   plain read (since the last good run) runs instead, then an events run for the
   linked tasks the same pass collected (a subtask tick or a comment doesn't move
   modified_at, so the plain read would miss them). Checklist ticks and comments
   made while a token was dead wait for the 3:00 full read, as before.

   The feed is not trusted alone (2026-12-31): the app's saved place in New York's feed answered "nothing" to changes a
   place opened that minute did report, with no 412, and Asana's own guide says events can be missed and to look as well.
   So each check also asks each project which tasks were modified since the last one it saw (one small GET a project), and
   reads those too. saved.looked { project: the newest modified_at seen }; saved.unheard { project: { gid: since } } holds
   what the feed has not named yet (saved.named: what it named in the last ten minutes, as the look can show a change a
   check later). Beside a plain read only what the feed named is read again: the plain read has every modified task. One unheard for QUIET_AFTER means the feed has stopped (acted on once an hour at most, so a feed that keeps stopping never loops): a new place is opened, a plain
   read catches up, and the log and sync_state's detail say so (for an hour). A place that has heard nothing for REOPEN_AFTER
   is swapped for a fresh one before it can go stale (the new one is opened first and the old one is read for ten more
   minutes, saved.old, so a tick still on its way to it isn't lost); saved.heard { project: the last event or opening }. What only the feed can tell, a checklist tick or a
   comment (they don't move modified_at), made while it was stopped waits for the 3:00 full read.

   Tokens are saved only after every read the check asked for succeeded. A run
   failed when sync throws, or returns ok false or report.ok false (a stopped or
   partial read returns rather than throws): no token is saved, and sync_state
   says why. Every check upserts sync_state { kind: 'asana-events', checked_at,
   ok, detail } ('3 tasks changed', 'caught up from the last full read', or the
   error), which the header reads.
   ============================================================ */
'use strict';

const fs = require('fs'), path = require('path');
const { stopFor } = require('./asana/read.js');

const KIND = 'asana-events';
const MAX_PAGES = 50;          // 5,000 events in one check: read the rest as a gap
const GAP = 'caught up from the last full read';
const SLOW_AFTER = 3;           // failed checks in a row before the back-off
const SLOW_EVERY = 10 * 60000;  // then at most one check in 10 minutes
const PLAIN_EVERY = 15 * 60000; // a plain read for edits to known tasks with no deal waits this long

const QUIET_AFTER = 5 * 60000;  // a change the feed hasn't named by now: Asana says a minute on average
const REOPEN_AFTER = 60 * 60000;
const SAY_FOR = 60 * 60000;
const KEEP_OLD = 10 * 60000;    // a place just left is still read this long: what was on its way to it is a tick or a comment nothing else can tell
const AGAIN = 5;                // a task Asana wouldn't give is asked for on this many more checks
const few = (n, one, many) => (n || 0) + ' ' + (n === 1 ? one : many || one + 's');
const dayLine = d => 'Asana\'s change feed on ' + d.on + ' (UTC): ' + few(d.checks, 'check') + ', started again ' + few(d.restarts, 'time') + ', ' + few(d.plains, 'catch-up read') + '; '
  + few(d.named, 'changed task') + ' the feed named, ' + (d.own || 0) + ' found only by looking, ' + (d.again || 0) + ' asked for again';
const UNHEARD_FOR = 15 * 60000; // one change the feed missed is let go; a feed that has really stopped goes on making new ones
const NAMED_FOR = 10 * 60000;   // the look can show a change a check after the feed named it

function readTokens(file) {
  try { const j = JSON.parse(fs.readFileSync(file, 'utf8')); return j && typeof j === 'object' && !Array.isArray(j) ? j : {}; }
  catch (e) { return {}; }
}
function saveTokens(file, tokens) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(tokens, null, 2));
  fs.renameSync(tmp, file);
}

/* the task an event is about, or null */
function taskOf(e) {
  const r = (e && e.resource) || {};
  if (r.resource_type === 'task' && r.gid) return String(r.gid);
  if (r.resource_type === 'story' && e.parent && e.parent.resource_type === 'task' && e.parent.gid) return String(e.parent.gid);
  return null;
}

const { runReason } = require('../assets/js/workspace-data.js');

/* why a sync's answer is a failed run, or null when it's good */
function failure(r) {
  if (!r || (r.ok !== false && !(r.report && r.report.ok === false))) return null;
  const rep = r.report || {};
  return rep.aborted || runReason(r.errors) || (rep.warnings && rep.warnings[0]) || 'the read didn\'t finish';
}

async function checkEvents(o) {
  const { cfg, client, asana, sync, stateFile } = o;
  const now = o.now || new Date();
  const listings = (cfg && cfg.asana && cfg.asana.listings) || {};
  const saved = readTokens(stateFile), next = Object.assign({}, saved);
  const out = { ok: true, gids: {}, gap: false, detail: '' };
  const log = o.log || (m => console.log(now.toISOString() + ' ' + m));
  ['looked', 'unheard', 'heard', 'restarted', 'named', 'old'].forEach(k => { next[k] = Object.assign({}, saved[k]); });
  const at = now.toISOString(), since = t => now.getTime() - Date.parse(t);
  const leave = (project, sync) => { next.old[project] = (next.old[project] || []).concat({ sync, since: at }); };   // a place just left, read a while longer
  const restarted = [], byFeed = new Set();
  let deferred = 0, waitingSince = saved.plainWaiting || null;
  const failures = Number(saved.failures) || 0;
  const lastTry = Date.parse(saved.lastFailedAt);
  if (failures >= SLOW_AFTER && lastTry && now.getTime() - lastTry < SLOW_EVERY) {
    return { ok: false, skipped: true, gids: {}, gap: false, detail: 'waiting: the last ' + failures + ' checks failed' };
  }

  try {
    /* what changed, per listing project */
    const found = new Map();                                   // gid → market
    const onlyLooked = new Set();                              // found by the look below, not named by the feed
    for (const market of Object.keys(listings)) {
      const project = listings[market];
      let token = saved[project] || null, expired = false;
      const named = new Set();
      const fresh = token && !(since(next.heard[project]) < REOPEN_AFTER) ? (await asana.events(project, null)).sync : null;
      for (let pages = 0; ; pages++) {
        if (pages >= MAX_PAGES) { out.gap = true; break; }
        const r = await asana.events(project, token);
        if (r.expired) { out.gap = true; next[project] = r.sync; next.heard[project] = at; expired = true; break; }
        if (r.events.length) next.heard[project] = at;
        r.events.forEach(e => { const g = taskOf(e); if (g) named.add(g); if (g && !found.has(g)) found.set(g, market); });
        token = r.sync;
        next[project] = r.sync;
        if (!r.more) {
          if (fresh) { leave(project, r.sync); next[project] = fresh; next.heard[project] = at; }
          break;
        }
      }
      /* the places left a few minutes ago, for what was still on its way to them */
      const left = (saved.old && saved.old[project]) || [], still = [];
      for (const old of left) {
        let sync = old.sync, page = null;
        try {
          for (let pages = 0; pages < MAX_PAGES && !(page && !page.more); pages++) {
            page = await asana.events(project, sync);
            if (page.expired) break;
            page.events.forEach(e => { const g = taskOf(e); if (g) named.add(g); if (g && !found.has(g)) found.set(g, market); });
            sync = page.sync;
          }
        } catch (e) { if (stopFor(e)) throw e; page = null; }     // an extra: it never fails the check the place in use passed
        if (!(page && page.expired) && since(old.since) < KEEP_OLD) still.push({ sync, since: old.since });
      }
      next.old[project] = still.concat((next.old[project] || []).slice(left.length));

      /* and what the project itself says was modified, whether or not the feed named it */
      const looked = saved.looked && saved.looked[project];
      const start = looked || new Date(now.getTime() - 10 * 60000).toISOString();   // the first look: a little back, as this PC's clock may run ahead of Asana's
      const rows = (await asana.get('/tasks', { project, modified_since: start, opt_fields: 'modified_at' }))
        .filter(t => t && t.gid && t.modified_at && (!looked || Date.parse(t.modified_at) > Date.parse(looked)));
      next.looked[project] = rows.reduce((m, t) => (Date.parse(t.modified_at) > Date.parse(m) ? t.modified_at : m), start);
      const unheard = expired ? {} : Object.assign({}, next.unheard[project]);
      const lately = {};                                       // what the feed named in the last few minutes
      Object.keys(next.named[project] || {}).forEach(g => { if (since(next.named[project][g]) < NAMED_FOR) lately[g] = next.named[project][g]; });
      named.forEach(g => { delete unheard[g]; lately[g] = at; });
      Object.keys(unheard).forEach(g => { if (since(unheard[g]) >= UNHEARD_FOR) delete unheard[g]; });
      next.named[project] = lately;
      rows.forEach(t => {
        const g = String(t.gid);
        if (!found.has(g)) { found.set(g, market); onlyLooked.add(g); }
        if (looked && !expired && !lately[g] && !unheard[g]) unheard[g] = at;
      });
      if (Object.keys(unheard).some(g => since(unheard[g]) >= QUIET_AFTER) && !(since(next.restarted[project]) < SAY_FOR)) {   // once an hour at most: the changes themselves are read either way
        leave(project, next[project]);
        next[project] = (await asana.events(project, null)).sync;
        next.heard[project] = next.restarted[project] = at;
        next.unheard[project] = {};
        out.gap = true;
        restarted.push(market);
      } else next.unheard[project] = unheard;
    }

    /* which of them a deal already has; a subtask counts as its listing */
    if (found.size) {
      const links = await client.select('asana_tasks', null, 'gid,property_id,pitch_id,ignored');
      // a task linked to a deal always counts, even when it was once cached as ignored (a closed task first
      // met that way, later linked by hand): only an ignored task with no deal is dropped
      const linked = new Set((links || []).filter(c => c.property_id).map(c => String(c.gid)));
      const ignored = new Set((links || []).filter(c => c.ignored && !c.property_id).map(c => String(c.gid)));
      const known = new Set((links || []).filter(c => !c.property_id && !c.pitch_id && !c.ignored).map(c => String(c.gid)));
      for (const [gid, market] of found) {
        if (known.has(gid)) { deferred++; waitingSince = waitingSince || now.toISOString(); continue; }   // read in 15 minutes
        let g = gid;
        for (let depth = 0; g && !linked.has(g) && !ignored.has(g) && !known.has(g) && depth < 3; depth++) {
          let row;
          try { row = (await asana.get('/tasks/' + g, { opt_fields: 'parent.gid', limit: null }))[0] || {}; }
          catch (e) {
            if (e && e.status === 404) { g = null; break; }
            if (stopFor(e)) throw e;
            g = ''; break;                                     // can't tell: the plain read covers it
          }
          g = row.parent && row.parent.gid ? String(row.parent.gid) : '';
          if (!g) break;
        }
        if (g === null || ignored.has(g)) continue;            // gone from Asana, or set aside: nothing to read
        if (g && known.has(g)) { deferred++; waitingSince = waitingSince || now.toISOString(); continue; }   // a subtask of a known no-deal task waits too
        if (g && linked.has(g)) { if (!onlyLooked.has(gid)) byFeed.add(g); out.gids[g] = out.gids[g] || market; }
        else out.gap = true;                                    // no deal yet: the plain read makes it
      }
    }

    /* read them */
    const run = async opts => { const res = await sync(opts), why = failure(res); if (why) throw new Error(why); return res; };
    const lastPlain = Date.parse(saved.lastPlainAt);
    const plain = out.gap || (!!waitingSince && (!lastPlain || now.getTime() - lastPlain >= PLAIN_EVERY));
    // the plain read has every modified task: read again after it only what the feed named (a tick, a comment)
    const own = Object.keys(out.gids).filter(g => !byFeed.has(g)).length;      // found only by looking
    if (plain) Object.keys(out.gids).forEach(g => { if (!byFeed.has(g)) delete out.gids[g]; });
    const n = Object.keys(out.gids).length;
    if (plain) await run({ kind: 'plain' });
    // a task Asana wouldn't give is only a warning to the read: the same tasks are asked for again on the next checks
    const again = saved.again || {}, gids = Object.assign({}, out.gids);          // gid → { market, tries }
    Object.keys(again).forEach(g => { gids[g] = gids[g] || again[g].market; });
    next.again = {};
    if (Object.keys(gids).length) {
      const res = await run({ kind: 'events', gids });
      const unread = ((res && res.report && res.report.warnings) || []).map(String).filter(x => /could not be read/.test(x));
      const told = Object.keys(gids).filter(g => unread.some(x => x.indexOf('(' + g + ')') !== -1));
      // a warning can name the listing a step belongs to and not the step: then all of them are asked for again
      const which = !unread.length ? [] : told.length >= unread.length ? told : Object.keys(gids);
      which.forEach(g => { const tries = again[g] ? again[g].tries : 0; if (tries < AGAIN) next.again[g] = { market: gids[g], tries: tries + 1 }; });
    }
    delete next.failures; delete next.firstFailedAt; delete next.lastFailedAt;
    if (plain) { delete next.plainWaiting; next.lastPlainAt = now.toISOString(); }
    else if (waitingSince) next.plainWaiting = waitingSince;
    /* the day's count, in the log once the day is over: how often a feed was started again, and what was read beyond what the feed named */
    const day = at.slice(0, 10), was = saved.day && saved.day.on ? saved.day : null, c = was && was.on === day ? was : { on: day };
    const plus = (k, by) => { c[k] = (c[k] || 0) + by; };
    plus('checks', 1); plus('restarts', restarted.length); plus('plains', plain ? 1 : 0); plus('named', byFeed.size); plus('own', own); plus('again', Object.keys(again).length);
    next.day = c;
    saveTokens(stateFile, next);
    if (was && was.on !== day) log(dayLine(was));
    out.detail = plain ? GAP : n + (n === 1 ? ' task changed' : ' tasks changed') + (deferred ? ' (' + deferred + ' waiting for the 15-minute read)' : '');
    if (restarted.length) log('Asana\'s change feed had stopped for ' + restarted.join(' and ') + '; it was started again');
    const lately = Object.keys(listings).filter(m => since(next.restarted[listings[m]]) < SAY_FOR);
    if (lately.length) out.detail += '; Asana\'s change feed had stopped for ' + lately.join(' and ') + ' and was started again';
  } catch (e) {
    out.ok = false;
    out.detail = (e && e.message) || String(e);
  }

  /* a check that fails the same way every time shouldn't re-read the same window each minute */
  if (!out.ok) {
    try {
      saveTokens(stateFile, Object.assign({}, saved, waitingSince ? { plainWaiting: waitingSince } : {}, { failures: failures + 1,
        firstFailedAt: failures ? saved.firstFailedAt || now.toISOString() : now.toISOString(), lastFailedAt: now.toISOString() }));
    } catch (e) { out.stateError = e.message; }
  }

  try { await client.upsert('sync_state', [{ kind: KIND, checked_at: now.toISOString(), ok: out.ok, detail: out.detail }], 'kind', { quiet: true }); }
  catch (e) { out.stateError = e.message; }
  return out;
}

module.exports = { checkEvents, taskOf, PLAIN_EVERY, QUIET_AFTER, REOPEN_AFTER };
