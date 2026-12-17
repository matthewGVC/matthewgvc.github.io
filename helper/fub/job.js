/* helper/fub/job.js: the daily leads read and the one catch-up (stage 11d, part 1). Counts only.

   It reads people from Follow Up Boss through read.js (GET only, no names, phones or emails) and stores how many
   people came in on their own, per place leads come from ("door") per New York day, through the database functions of
   migration 0038. Nothing about a person is stored, logged or returned: not an id, a source, a tag or a date.

     run({ createFub, client, home, now })   the daily read, called by the helper at 05:00 (runner.js, schedule.js `leads`)
     catchUp({ createFub, client, now, log, upto })   every person once, saved in one call (by hand)
     confirm({ client, version, log })       switches the counts on, after Matt's checks (by hand)

     node helper/fub/job.js catch-up [--upto <day>]
     node helper/fub/job.js confirm <list version the catch-up printed>

   THE RULES (docs/superpowers/plans/2026-12-17-0715-stage-11d-leads.md, "My calls"):
   - The daily job does nothing unless lead_state is `on`, and while it rests it writes no file. If the last good read is
     more than 25 days back it makes no request and records `gap`: days would fall out uncounted, so the catch-up is run
     again, checked and confirmed like the first.
   - One run a day, at most 40 requests. The day is claimed before the first request (leads-claim-<day>, created so that
     the create fails if it exists) and written to leads-run.json ({ day, n }) before it; the reader is made with a run
     cap of 40. A day with an entry is never started again, finished or not, so the cap holds mid-run, after a failure,
     after a crash and after a restart. A damaged run file counts as already run today, records `file`, and is
     overwritten with today's entry so tomorrow starts clean. If the file or the claim can't be made, no request is made.
   - Newest people first, by offset, 100 a page, until a page's oldest person is older than the first of the 30 days (the
     read day and the 29 before it). It never sends an offset of 2,000 or more (Follow Up Boss refuses it): it stops with
     nothing saved and records `toomany`. It saves only if it saw someone older than that edge, or read everyone Follow Up
     Boss holds (at least the total it reported), and every page ran newest to oldest. An empty or out-of-order page, or
     a cut-off run, saves nothing, so an odd answer can never overwrite good counts with zeros.
   - A failure is recorded as a short code from a fixed list through set_lead_error(): signin (401, 403), busy (429), down
     (5xx), network (no answer), toomany (a cap or the 2,000 limit), file (a damaged run file or one that can't be
     written), gap, other. Never Follow Up Boss's own words. One line goes to the log: the day, the code and the HTTP
     status if there was one.
   - A save made under an old list version is refused by the database (-1): a change to the list while a read was running
     is never counted under the old list. The version is noted before the doors are read.
   - Every day here is a New York day (counts.js), whatever the PC's clock says.

   WHICH WAY THE ORDER RUNS (fact 4, NOT YET PROVEN): SORT below is what `node helper/fub/read.js newest` is run to settle, with
   one request, before the daily read is relied on. If the oldest come first, change SORT to '-created'. A wrong guess is
   safe: a page that runs oldest to newest is refused (`other`) and nothing is saved.

   scripts/test-fub-job.js holds this file to all of the above with a fake reader and a fake database. */
'use strict';

const fs = require('fs');
const path = require('path');
const C = require('./counts.js');

const SORT = 'created';
const FIELDS = 'id,created,createdVia,source,tags';
const PAGE = 100, DAILY_REQUESTS = 40, CATCH_UP_REQUESTS = 80, OFFSET_LIMIT = 2000, MAX_GAP_DAYS = 25, CLAIM_KEEP_DAYS = 7;
const EXPORT_AT = Date.parse('2026-12-15T21:04:00Z');   // when the export of 1,863 people who arrived by themselves was taken
const CODES = ['signin', 'busy', 'down', 'network', 'toomany', 'file', 'gap', 'other'];
const DOOR_COLUMNS = 'id,label,fub_sources,fub_tags,sort,unnamed';
const RUN_FILE = 'leads-run.json', CLAIM = 'leads-claim-';

const nowMs = now => (typeof now === 'function' ? +now() : now !== undefined && now !== null ? +now : Date.now());

/* a failure's fixed code, from the reader's .code and .status, never from a message */
function codeOf(e) {
  if (e && CODES.includes(e.code)) return e.code;
  const s = e && e.status;
  if (s === 401 || s === 403) return 'signin';
  if (s === 429) return 'busy';
  if (s >= 500) return 'down';
  return 'other';
}

async function fail(client, log, day, code, status) {
  log('leads ' + day + ': not saved (' + code + (status ? ', HTTP ' + status : '') + ')');
  try { await client.rpc('set_lead_error', { p_code: code }); }
  catch (e) { log('leads ' + day + ': the code could not be recorded' + (e && e.status ? ' (HTTP ' + e.status + ')' : '')); }
  return { ok: false, aborted: 'Lead counts were not saved (' + code + ').' };
}

/* leads-run.json: none, a day, or damaged (it exists but cannot be read) */
function readRun(file) {
  let raw;
  try { raw = fs.readFileSync(file, 'utf8'); }
  catch (e) { return e.code === 'ENOENT' ? { state: 'none' } : { state: 'damaged' }; }
  try { const d = JSON.parse(raw); if (d && typeof d.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d.day)) return { state: 'ok', day: d.day }; }
  catch (e) { /* damaged */ }
  return { state: 'damaged' };
}
function writeRun(file, day, n) {
  try { fs.writeFileSync(file, JSON.stringify({ day, n })); return true; } catch (e) { return false; }
}
/* the day's claim: created so that it fails if it exists, so a second program starting the same day stops */
function claim(home, day) {
  try { fs.closeSync(fs.openSync(path.join(home, CLAIM + day), 'wx')); return 'made'; }
  catch (e) { return e.code === 'EEXIST' ? 'taken' : 'error'; }
}
function tidyClaims(home, today) {
  const oldest = C.addDays(today, -CLAIM_KEEP_DAYS);
  try {
    fs.readdirSync(home).forEach(f => {
      const m = f.startsWith(CLAIM) && /^(\d{4}-\d{2}-\d{2})$/.exec(f.slice(CLAIM.length));
      if (m && m[1] < oldest) { try { fs.unlinkSync(path.join(home, f)); } catch (e) { /* left for tomorrow */ } }
    });
  } catch (e) { /* nothing to tidy */ }
}

/* the daily read */
async function run(o) {
  const { createFub, client, home } = o, log = o.log || (m => console.log(m));
  const today = C.nyDay(new Date(nowMs(o.now)));
  const state = (await client.select('lead_state', {}, 'status,list_version,read_at'))[0];   // a failed read throws: the runner shows it
  if (!state || state.status !== 'on') return { ok: true, skipped: 'The counts are not switched on.' };
  const readDay = C.nyDay(state.read_at);
  if (readDay && C.daysBetween(readDay, today) > MAX_GAP_DAYS) return fail(client, log, today, 'gap');

  const runFile = path.join(home, RUN_FILE), seen = readRun(runFile);
  if (seen.state === 'damaged') { writeRun(runFile, today, 0); return fail(client, log, today, 'file'); }
  if (seen.state === 'ok' && seen.day === today) return { ok: true, skipped: 'Already read today.' };
  const got = claim(home, today);
  if (got === 'taken') return { ok: true, skipped: 'Another program has today.' };
  if (got === 'error' || !writeRun(runFile, today, 0)) return fail(client, log, today, 'file');
  tidyClaims(home, today);

  const version = state.list_version;   // noted before the doors are read
  let fub;
  try { fub = createFub({ perRun: DAILY_REQUESTS }); }
  catch (e) { return fail(client, log, today, 'other'); }
  const counted = () => writeRun(runFile, today, fub.status().thisRun);

  try {
    let doors;
    try { doors = await client.select('lead_doors', {}, DOOR_COLUMNS); }
    catch (e) { return fail(client, log, today, 'other', e && e.status); }   // our own database failing is not Follow Up Boss being down
    if (!doors.length || !doors.some(d => d.unnamed)) return fail(client, log, today, 'other');
    const first = C.firstOfWindow(today), people = new Map();
    let total = null, prev = Infinity, enough = false, offset = 0;
    for (;;) {
      if (offset >= OFFSET_LIMIT) return fail(client, log, today, 'toomany');
      let page;
      try { page = await fub.get('people', { fields: FIELDS, limit: PAGE, offset, sort: SORT }); }
      catch (e) { counted(); return fail(client, log, today, codeOf(e), e && e.status); }
      counted();
      const rows = page && Array.isArray(page.people) ? page.people : null;
      if (!rows || !rows.length) return fail(client, log, today, 'other');
      if (total === null) { total = Number(page._metadata && page._metadata.total); if (!Number.isFinite(total)) total = Infinity; }
      for (const r of rows) {
        const t = r && r.id !== undefined && r.id !== null ? Date.parse(r.created) : NaN;
        if (!Number.isFinite(t) || t > prev) return fail(client, log, today, 'other');   // not newest to oldest: nothing saved
        prev = t; people.set(r.id, r);
      }
      if (C.nyDay(rows[rows.length - 1].created) < first) { enough = true; break; }   // someone older than the first day
      if (people.size >= total) { enough = true; break; }   // everyone Follow Up Boss holds
      if (rows.length < PAGE) return fail(client, log, today, 'other');   // the list ended short of the total
      offset += PAGE;
    }
    if (!enough) return fail(client, log, today, 'other');
    const days = C.tally([...people.values()].filter(r => C.nyDay(r.created) >= first), doors);
    let n;
    try { n = await client.rpc('store_lead_days', { p: { version, first_day: first, catch_up: false, days } }); }
    catch (e) { return fail(client, log, today, 'other', e && e.status); }
    if (n === -1) { log('leads ' + today + ': the list changed while reading; nothing saved'); return { ok: true, refused: true }; }
    log('leads ' + today + ': saved ' + n + ' rows from ' + fub.status().thisRun + ' requests');
    return { ok: true, saved: n, requests: fub.status().thisRun };
  } catch (e) {
    return fail(client, log, today, codeOf(e), e && e.status);
  }
}

/* the one catch-up: every person once, saved in one call; counts only in what it prints */
async function catchUp(o) {
  const { createFub, client } = o, log = o.log || (m => console.log(m));
  const today = C.nyDay(new Date(nowMs(o.now)));
  const state = (await client.select('lead_state', {}, 'status,list_version,read_at'))[0];
  if (!state) return { saved: false, reason: 'There is no lead state row: has migration 0038 run?' };
  const readDay = C.nyDay(state.read_at), gap = !!readDay && C.daysBetween(readDay, today) > MAX_GAP_DAYS;
  if (state.status === 'on' && !gap) { log('Refused: the counts are on and the last read is recent. A catch-up runs only before the counts are on, or after a gap of more than ' + MAX_GAP_DAYS + ' days.'); return { saved: false, reason: 'on' }; }
  const version = state.list_version;   // noted before the doors are read
  const doors = await client.select('lead_doors', {}, DOOR_COLUMNS);
  if (!doors.some(d => d.unnamed)) { log('Stopped: the built-in "Not named yet" place is missing. Nothing saved.'); return { saved: false, reason: 'no unnamed door' }; }

  const fub = createFub({ perRun: CATCH_UP_REQUESTS }), people = new Map();
  let total = null, next = null, requests = 0;
  try {
    for (;;) {
      const q = { fields: FIELDS, limit: PAGE };
      if (next) q.next = next;
      const page = await fub.get('people', q);
      requests++;
      const rows = page && Array.isArray(page.people) ? page.people : null;
      if (!rows) { log('Stopped: an answer had no people in it. Nothing saved.'); return { saved: false, reason: 'shape', requests }; }
      if (total === null) { total = Number(page._metadata && page._metadata.total); if (!Number.isFinite(total)) { log('Stopped: Follow Up Boss gave no total, so the read cannot be checked. Nothing saved.'); return { saved: false, reason: 'no total', requests }; } }
      rows.forEach(r => { if (r && r.id !== undefined && r.id !== null) people.set(r.id, r); });
      const after = page._metadata && page._metadata.next;
      if (!after) break;
      if (after === next) { log('Stopped: Follow Up Boss repeated its place in the list. Nothing saved.'); return { saved: false, reason: 'loop', requests }; }
      next = after;
    }
  } catch (e) {
    const code = codeOf(e);
    log('Stopped after ' + requests + ' requests (' + code + (e && e.status ? ', HTTP ' + e.status : '') + '). Nothing saved.');
    return { saved: false, reason: code, requests };
  }
  if (people.size < total) {
    log('Stopped: the list ended after ' + people.size + ' different people, but Follow Up Boss reported ' + total + '. Nothing saved.');
    return { saved: false, reason: 'short', requests, people: people.size, total };
  }

  const rows = [...people.values()], first = C.firstOfWindow(today), upto = o.upto || null;
  const via = C.byVia(rows, doors), days = C.tally(rows, doors);
  const order = doors.filter(d => !d.unnamed).sort((a, b) => (a.sort - b.sort) || (a.id < b.id ? -1 : 1)).concat(doors.filter(d => d.unnamed));
  const report = order.map(d => {
    const mine = days.filter(x => x.door_id === d.id), upMine = upto ? mine.filter(x => x.day <= upto) : null;
    const sum = list => list.reduce((s, x) => s + x.n, 0), last = list => (list.length ? list.map(x => x.day).sort().pop() : null);
    return { label: d.label, api: via[d.id].api, import: via[d.id].import, hand: via[d.id].hand,
      total: sum(mine), last30: sum(mine.filter(x => x.day >= first && x.day <= today)), last: last(mine),
      uptoTotal: upMine ? sum(upMine) : undefined, uptoLast: upMine ? last(upMine) : undefined };
  });
  report.forEach(r => {
    log(r.label + ': everyone matched ' + (r.api + r.import + r.hand) + ' (on their own ' + r.api + ', imported ' + r.import + ', by hand ' + r.hand + '); on their own: ' + r.total + ' in all, ' + r.last30 + ' in the last 30 days, last ' + (r.last || 'none') +
      (upto ? '; up to ' + upto + ': ' + r.uptoTotal + ', last ' + (r.uptoLast || 'none') : ''));
  });
  const beforeExport = rows.filter(r => C.isApi(r) && Date.parse(r.created) < EXPORT_AT).length;
  log('On their own and created before 2026-12-15 21:04 UTC: ' + beforeExport);
  log(people.size + ' different people read in ' + requests + ' requests (Follow Up Boss reported ' + total + ').');

  let n;
  try { n = await client.rpc('store_lead_days', { p: { version, catch_up: true, days } }); }
  catch (e) { log('Not saved: the database refused it' + (e && e.status ? ' (HTTP ' + e.status + ')' : '') + '.'); return { saved: false, reason: 'database', requests }; }
  if (n === -1) { log('Not saved: the list changed while the catch-up was reading. Run it again.'); return { saved: false, reason: 'version', requests }; }
  log('Saved ' + n + ' rows. The counts are NOT switched on. List version ' + version + '. After the checks: node helper/fub/job.js confirm ' + version);
  return { saved: true, rows: n, version, requests, people: people.size, total, report, beforeExport };
}

/* switches the counts on: only from saved, under the same list version, from a read made yesterday or today (New York) */
async function confirm(o) {
  const log = o.log || (m => console.log(m));
  const v = Number(o.version);
  if (!Number.isInteger(v) || v < 1) { log('Usage: node helper/fub/job.js confirm <the list version the catch-up printed>'); return { on: false, reason: 'usage' }; }
  const r = await o.client.rpc('confirm_lead_catch_up', { p_version: v });
  if (r === -1) { log('Not switched on: the counts are not saved, the list has changed, or the read is older than yesterday. Run the catch-up again.'); return { on: false, reason: 'refused' }; }
  log('Switched on. The daily read starts at its next run (05:00, or when the helper restarts).');
  return { on: true };
}

module.exports = { run, catchUp, confirm, codeOf, SORT, FIELDS, DAILY_REQUESTS, CATCH_UP_REQUESTS };

if (require.main === module) {
  const { loadConfig } = require('../config.js');
  const cfg = loadConfig(), client = require('../supabase.js').createClient(cfg);
  if (!client.ready()) { console.log('No helper account yet.'); process.exit(1); }
  const cmd = process.argv[2], rest = process.argv.slice(3);
  const done = ok => process.exit(ok ? 0 : 1), stop = e => { console.log('Stopped: ' + e.message); process.exit(1); };
  if (cmd === 'catch-up') {
    const i = rest.indexOf('--upto'), upto = i === -1 ? null : rest[i + 1];
    if (i !== -1 && !/^\d{4}-\d{2}-\d{2}$/.test(String(upto))) { console.log('Usage: node helper/fub/job.js catch-up [--upto YYYY-MM-DD]'); process.exit(1); }
    catchUp({ createFub: require('./read.js').createFub, client, upto }).then(r => done(r.saved), stop);
  } else if (cmd === 'confirm') confirm({ client, version: rest[0] }).then(r => done(r.on), stop);
  else { console.log('Usage: node helper/fub/job.js catch-up [--upto YYYY-MM-DD] | node helper/fub/job.js confirm <list version>'); process.exit(1); }
}
