/* ============================================================
   THE CALENDAR READ (stage 10, Task 3): what changed in the info@ calendars.

   Reads only. The Google client is handed in (google.js's createCalendar), so
   this file never talks to Google itself and holds no way to change a calendar.

     const r = await readChanges({ cal, state, now? })
       state   { sync: { <calendar name>: <sync token> }, read: [names Matt said Read to], skip: [names he said Skip to] }
       r       { changed: [{ calendar, event }], removed: [{ calendar, eventId }],
                 state,                      the new state (sync tokens moved on)
                 unknown: [names],           calendars the list doesn't know yet: listed, not read
                 full: { <name>: [event ids] }   calendars read in full this time, with the ids returned,
                                             because a full read lists no removals: the job treats a
                                             stored copy on that calendar the read didn't return as removed }

   An event whose eventType is anything but default or fromGmail (workingLocation, outOfOffice, focusTime,
   birthday) is never queued; a missing eventType counts as default.

   Which calendars: those in calendars.js PEOPLE, or on state.read; never one on
   SKIP, on state.skip, or of Google's holiday/birthday kinds. An unknown one is only listed.

   How: an incremental read from the stored sync token; else a full read from 3 months
   back (BACK; Matt, 2026-12-14: "Only the last 3 months") with timeMin and no timeMax, so the
   token stays valid. A 410 drops the token and reads in full again. If a full read's last page
   has no sync token, it is read again without timeMin and older events are dropped here.
   Events that started more than 3 months ago are never queued, and dropOld() takes out of the
   queue any that were queued under the old 12-month rule. Rows already stored stay.

   Nothing is lost between runs: saveRead() appends what was read to a local queue
   (calendar-pending.json: references only: calendar, event id, Google's `updated`, and the
   event's start time, which is not sensitive; no title, notes or location) and saves the new
   sync tokens (calendar-sync.json), the queue first, so a crash between them only re-reads.
   The job works through the queue, fetching each event again when it reaches it.

   The queue is worked nearest-first (orderPending): removals, then events from 2 days ago to 21 days
   ahead (earliest first), then the rest of the next 60 days (earliest first), then the past (newest first).
   An event that starts more than 60 days ahead (AHEAD) is held back: its reference stays in the queue,
   but it is not worked, counted as waiting or stored until its start comes inside 60 days. Google lists a
   repeating meeting's dates for years ahead (to 2034 and beyond), and each one would otherwise cost a Claude
   call and a stored row.
   Refs with the same start sit together, so copies of one showing on different calendars are judged
   in the same run. A ref saved before start times were kept has no `start` key: dropUnstarted() drops
   those (never a removal), clears the sync tokens so the next read is a full one, and says how many.

     loadState(home) / saveState(home, state)       calendar-sync.json
     loadPending(home) / savePending(home, items)   calendar-pending.json
     saveRead(home, r)                              queue + state
     orderPending(refs, now)                        a copy of the queue's workable part, nearest-first
     workable(refs, now) / heldBack(ref, now)       the refs to work now / is this one more than 60 days ahead
     dropUnstarted(home)                            → how many old refs it dropped (0 when none)
     dropOld(home, now)                             → how many refs older than 3 months it took out of the queue
     readFull(cal, calendarId, { now })             one calendar in full → { items, token } (the dry read uses it)
   ============================================================ */
'use strict';

const fs = require('fs'), path = require('path');
const { known, skipped, calendarName } = require('./calendars.js');
const { cleanTitle } = require('./copies.js');

const YEAR = 365 * 24 * 3600 * 1000;
const BACK = 92 * 24 * 3600 * 1000;   // how far back events are read and judged: 3 months
const SYNC_FILE = 'calendar-sync.json', PENDING_FILE = 'calendar-pending.json';

const endOf = e => Date.parse((e.end && (e.end.dateTime || e.end.date)) || (e.start && (e.start.dateTime || e.start.date)) || '');
const tooOld = (e, cutoff) => { const t = endOf(e); return Number.isFinite(t) && t < cutoff; };

/* Google's eventType (Calendar API v3): default, fromGmail, birthday, focusTime, outOfOffice, workingLocation.
   Only default and fromGmail (and a missing one, which is default) are events; the others are Google's own
   status blocks ("Home", "Elliman NJ (Office)", out of office, focus time) and are never queued. */
const REAL_TYPES = ['default', 'fromGmail'];
const isRealEvent = e => !e.eventType || REAL_TYPES.indexOf(e.eventType) !== -1;
/* The sync between calendars copies those status blocks as ordinary events ("Elliman NJ (Office)", every day), and
   people block time with a title that says nothing ("KC - Busy", "[Placeholder Item]"). Neither is an event anyone can use:
   they are not queued, so they cost no question, never reach Matt's list and never reach the page. */
const STATUS_TITLE = /^(?:[A-Z]{2,3}\s*[-:\u2013]\s*)?(?:elliman \w+ \(office\)|home|busy|hold|test|\[?placeholder(?: item)?\]?)$/i;
/* one person's own coaching ("A and B Coaching Call") is theirs, not the team's; a team session stays */
const OWN_COACHING = /\bcoaching\s+(?:call|session|zoom|meeting)\b/i;
const saysNothing = e => { const t = cleanTitle(e.summary || '').replace(/\s+/g, ' ').trim(); return STATUS_TITLE.test(t) || (OWN_COACHING.test(t) && !/\b(?:team|group|gvc|agents?)\b/i.test(t)); };

function emptyState() { return { sync: {}, read: [], skip: [] }; }
function cleanState(s) {
  s = s || {};
  const out = { sync: Object.assign({}, s.sync), read: (s.read || []).slice(), skip: (s.skip || []).slice() };
  if (s.tidied) out.tidied = s.tidied;   // the one-time tidy of stored rows has run (job.js); kept through every save
  return out;
}

/* every page of a full read from timeMin; the token is the last page's */
async function readPages(cal, calendarId, timeMin) {
  const items = [];
  let page = null, token = null;
  do {
    const o = { pageToken: page || undefined };
    if (timeMin) o.timeMin = timeMin;
    const r = await cal.events(calendarId, o);
    r.items.forEach(e => items.push(e));
    page = r.nextPageToken;
    token = r.nextSyncToken || token;
  } while (page);
  return { items, token };
}

async function readFull(cal, calendarId, o) {
  const now = (o && o.now) || Date.now();
  const cutoff = now - BACK;
  let r = await readPages(cal, calendarId, new Date(cutoff).toISOString());
  if (!r.token) r = await readPages(cal, calendarId, null);
  return { items: r.items.filter(e => !tooOld(e, cutoff)), token: r.token };
}

async function readIncremental(cal, calendarId, syncToken) {
  const items = [];
  let page = null, token = null;
  do {
    const r = await cal.events(calendarId, { syncToken, pageToken: page || undefined });
    if (r.gone) return { gone: true };
    r.items.forEach(e => items.push(e));
    page = r.nextPageToken;
    token = r.nextSyncToken || token;
  } while (page);
  return { items, token };
}

async function readChanges(o) {
  const cal = o.cal, now = o.now || Date.now(), cutoff = now - BACK;
  const state = cleanState(o.state);
  const out = { changed: [], removed: [], state, unknown: [], full: {} };
  const list = await cal.calendars();
  const done = {};

  for (const entry of list) {
    const name = calendarName(entry);
    if (!name || done[name] || skipped(entry) || state.skip.indexOf(name) !== -1) continue;
    done[name] = true;
    if (!known(name) && state.read.indexOf(name) === -1) { out.unknown.push(name); continue; }

    let result = null, full = false;
    if (state.sync[name]) {
      const inc = await readIncremental(cal, entry.id, state.sync[name]);
      if (inc.gone) delete state.sync[name]; else result = inc;
    }
    if (!result) { result = await readFull(cal, entry.id, { now }); full = true; }

    const latest = {};
    result.items.forEach(e => { latest[e.id] = e; });
    Object.keys(latest).forEach(id => {
      const e = latest[id];
      if (e.status === 'cancelled') out.removed.push({ calendar: name, eventId: id });
      else if (saysNothing(e)) { if (!full) out.removed.push({ calendar: name, eventId: id }); }   // retitled to one of these: its row goes
      else if (isRealEvent(e) && !tooOld(e, cutoff)) out.changed.push({ calendar: name, event: e });
    });
    if (full) out.full[name] = Object.keys(latest).filter(id => latest[id].status !== 'cancelled' && !saysNothing(latest[id]) && isRealEvent(latest[id]) && !tooOld(latest[id], cutoff));
    if (result.token) state.sync[name] = result.token;
  }
  return out;
}

/* ---------- the helper's home: sync state and the local queue ---------- */

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return fallback; }
}
function writeJson(file, value) {
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2));
  fs.renameSync(tmp, file);
}

const loadState = home => cleanState(readJson(path.join(home, SYNC_FILE), emptyState()));
const saveState = (home, state) => writeJson(path.join(home, SYNC_FILE), cleanState(state));
const loadPending = home => { const p = readJson(path.join(home, PENDING_FILE), []); return Array.isArray(p) ? p : []; };
const savePending = (home, items) => writeJson(path.join(home, PENDING_FILE), items);

const NEAR_BACK = 2 * 24 * 3600 * 1000, NEAR_AHEAD = 21 * 24 * 3600 * 1000;
const startOf = e => (e && e.start && (e.start.dateTime || e.start.date)) || null;

/* more than 60 days ahead: held in the queue, not worked yet (a removal is never held back) */
const AHEAD = 60 * 24 * 3600 * 1000;   // how far ahead events are worked and stored: 60 days
function heldBack(ref, now) {
  if (!ref || ref.removed) return false;
  const v = Date.parse(ref.start);
  return Number.isFinite(v) && v > (now || Date.now()) + AHEAD;
}
function workable(refs, now) { now = now || Date.now(); return (refs || []).filter(r => !heldBack(r, now)); }

/* nearest-first: removals (as they came), then 2 days ago .. 21 days ahead (earliest first), then the rest of
   the next 60 days (earliest first), then the past (newest first). Refs held back (heldBack) are left out.
   The sort is stable, and refs with the same start are always neighbours. */
function orderPending(refs, now) {
  now = now || Date.now();
  const t = r => { const v = Date.parse(r.start); return Number.isFinite(v) ? v : 0; };
  const band = r => { const v = t(r); return v >= now - NEAR_BACK && v <= now + NEAR_AHEAD ? 0 : v > now + NEAR_AHEAD ? 1 : 2; };
  const gone = refs.filter(r => r.removed), rest = refs.filter(r => !r.removed && !heldBack(r, now));
  const keyed = rest.map((r, i) => ({ r, i, b: band(r), t: t(r) }));
  keyed.sort((x, y) => x.b - y.b || (x.b === 2 ? y.t - x.t : x.t - y.t) || x.i - y.i);
  return gone.concat(keyed.map(k => k.r));
}

/* refs whose event started more than 3 months ago leave the queue unjudged (removals stay) → how many left */
function dropOld(home, now) {
  now = now || Date.now();
  const p = loadPending(home);
  const keep = p.filter(x => { if (x.removed) return true; const v = Date.parse(x.start); return !Number.isFinite(v) || v >= now - BACK; });
  if (keep.length !== p.length) savePending(home, keep);
  return p.length - keep.length;
}

/* refs saved before start times were kept: dropped, with the sync tokens, so the next read is a full one that
   re-queues everything with its start. Removals stay. State is cleared first, so a crash between the two
   writes only does this again. */
function dropUnstarted(home) {
  const p = loadPending(home);
  const old = p.filter(x => !x.removed && !('start' in x));
  if (!old.length) return 0;
  const s = loadState(home); s.sync = {}; saveState(home, s);
  savePending(home, p.filter(x => x.removed || 'start' in x));
  return old.length;
}

/* references only: calendar name, event id, Google's `updated`, the start, or a removal */
function refsOf(r) {
  const out = [];
  r.changed.forEach(c => out.push({ calendar: c.calendar, eventId: c.event.id, updated: c.event.updated || null, start: startOf(c.event) }));
  r.removed.forEach(x => out.push({ calendar: x.calendar, eventId: x.eventId, removed: true }));
  return out;
}

function saveRead(home, r) {
  const merged = loadPending(home);
  const at = new Map();
  merged.forEach((m, i) => at.set(m.calendar + '/' + m.eventId, i));
  refsOf(r).forEach(ref => {
    const k = ref.calendar + '/' + ref.eventId, i = at.get(k);
    if (i === undefined) { at.set(k, merged.length); merged.push(ref); } else merged[i] = ref;
  });
  savePending(home, merged);
  saveState(home, r.state);
  return merged;
}

module.exports = { saysNothing, readChanges, readFull, saveRead, loadState, saveState, loadPending, savePending, orderPending, workable, heldBack, dropUnstarted, dropOld, SYNC_FILE, PENDING_FILE, YEAR, AHEAD, BACK };
