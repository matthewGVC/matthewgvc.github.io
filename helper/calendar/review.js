/* ============================================================
   MATT'S REVIEW LIST (stage 10, Task 6): the calendar events Claude wasn't sure about, and
   calendars the helper doesn't know yet. On Matt's PC only.

   An unsure event may be personal, and personal titles never reach the database, so the list
   lives in <home>\calendar-review.json (title, time, location and each copy's reference:
   calendar name and event id; no notes, no guests) and is read through the helper by the
   owner alone. calendar-seen.json stays title-free.

     file     { items: [{ key, title, start, end, location, copies: [{ calendar, eventId }] }],
                calendars: [names still waiting for Read or Skip] }

     addUnsure(home, group)       the job puts an unsure group on the list (once per key)
     addCalendars(home, names)    the job lists calendars it doesn't know (once per name)
     drop(home, key)              the group was judged since: off the list
     load(home) / list(home)

   The two routes (helper/routes.js) are built here:

     createApi({ cfg, db, fetch }) → { list(body), answer(body) }
       POST /calendar/review         { token }
       POST /calendar/review/answer  { token, key, work: true|false }  or  { token, calendar, read: true|false }

   Pairing alone isn't enough (it is per browser, and doesn't know who is signed in), so both take
   the page's Supabase access token in the body: the helper asks Supabase who it is
   (GET /auth/v1/user) and checks with its own database login that the member is active with role
   'owner'. Anything else is a 403 and gets no list.

   Answers: Work puts the group's copies back in calendar-pending.json and fixes the verdict as work in
   calendar-seen.json (the next run fetches and stores it; Claude still picks its kind and place);
   Personal fixes it as personal and the title is gone from this file; Read adds the calendar to
   calendar-sync.json's read list, Skip to its skip list.
   ============================================================ */
'use strict';

const fs = require('fs'), path = require('path');
const { loadState, saveState, loadPending, savePending } = require('./read.js');
const { createSeen, shownAs } = require('./classify.js');

const FILE = 'calendar-review.json';

function readJson(file, fallback) { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return fallback; } }
function writeJson(file, value) { const tmp = file + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(value, null, 2)); fs.renameSync(tmp, file); }

function load(home) {
  const d = readJson(path.join(home, FILE), null) || {};
  return { items: Array.isArray(d.items) ? d.items : [], calendars: Array.isArray(d.calendars) ? d.calendars : [] };
}
const save = (home, d) => writeJson(path.join(home, FILE), d);

function eventOf(c) { return (c && c.event) || c || {}; }
const when = x => (x && (x.dateTime || x.date)) || '';

/* fromPage: an event taken off the page (scripts/calendar-second-look.js). Its title and place are the page's tidied ones, not
   Google's, so his answer isn't held to those words (classify.js answerFor) */
function addUnsure(home, group, fromPage) {
  const d = load(home);
  const copies = (group.copies || []).map(c => ({ calendar: c.calendar, eventId: eventOf(c).id }));
  const first = eventOf(group.copies[0]);
  const shown = shownAs(group);
  const item = { key: group.key, title: shown.title, start: when(first.start), end: when(first.end),
    location: shown.location, copies, ...(fromPage ? { fromPage: true } : {}) };
  const i = d.items.findIndex(x => x.key === group.key);
  if (i === -1) d.items.push(item); else d.items[i] = item;
  save(home, d);
}

function addCalendars(home, names) {
  if (!names || !names.length) return;
  const d = load(home);
  let changed = false;
  names.forEach(n => { if (d.calendars.indexOf(n) === -1) { d.calendars.push(n); changed = true; } });
  if (changed) save(home, d);
}

function drop(home, key) {
  const d = load(home);
  const n = d.items.length;
  d.items = d.items.filter(x => x.key !== key);
  if (d.items.length !== n) save(home, d);
}

/* a calendar that was answered, or has since become known, leaves the list */
function dropCalendar(home, name) {
  const d = load(home);
  if (d.calendars.indexOf(name) === -1) return;
  d.calendars = d.calendars.filter(n => n !== name);
  save(home, d);
}

function fail(status, msg) { return Object.assign(new Error(msg), { status }); }

function createApi(o) {
  const cfg = o.cfg, home = cfg.home;
  const doFetch = o.fetch || globalThis.fetch;
  const base = String(cfg.supabaseUrl || '').replace(/\/$/, '');

  /* who is this token, and is that person the active owner? Anything else: 403. */
  async function requireOwner(body) {
    const token = body && typeof body.token === 'string' ? body.token : '';
    if (!token) throw fail(403, 'Sign in to the workspace as the owner to see this list.');
    let id = null;
    try {
      const r = await doFetch(base + '/auth/v1/user', { method: 'GET', headers: { apikey: cfg.publishableKey, authorization: 'Bearer ' + token } });
      if (r.ok) { const u = await r.json(); id = u && u.id; }
    } catch (e) { /* unreachable: refused below */ }
    if (!id) throw fail(403, 'Sign in to the workspace as the owner to see this list.');
    let rows = [];
    try { rows = await o.db.select('members', { user_id: id }, 'user_id,role,active', { limit: 1 }); } catch (e) { throw fail(403, 'The owner check could not be made.'); }
    const m = rows && rows[0];
    if (!m || m.active !== true || m.role !== 'owner') throw fail(403, 'Only the owner sees the calendar review list.');
    return id;
  }

  return {
    async list(body) {
      await requireOwner(body);
      const d = load(home);
      return { ok: true, items: d.items, calendars: d.calendars };
    },

    async answer(body) {
      await requireOwner(body);
      const d = load(home);
      if (typeof body.calendar === 'string' && typeof body.read === 'boolean') {
        const name = body.calendar;
        if (d.calendars.indexOf(name) === -1) throw fail(404, 'That calendar isn\'t waiting for an answer.');
        const st = loadState(home);
        const into = body.read ? st.read : st.skip, other = body.read ? st.skip : st.read;
        if (into.indexOf(name) === -1) into.push(name);
        const i = other.indexOf(name); if (i !== -1) other.splice(i, 1);
        saveState(home, st);
        dropCalendar(home, name);
        return { ok: true };
      }
      if (typeof body.key === 'string' && typeof body.work === 'boolean') {
        const item = d.items.find(x => x.key === body.key);
        if (!item) throw fail(404, 'That event isn\'t waiting for an answer.');
        const seen = createSeen(cfg);
        seen.answer(item.key, body.work ? 'work' : 'personal', item.fromPage ? null : item);
        seen.save();
        if (body.work) {
          /* back in the queue: the next run fetches the copies again and stores them */
          const pending = loadPending(home);
          item.copies.forEach(c => {
            if (!pending.some(p => p.calendar === c.calendar && p.eventId === c.eventId && !p.removed)) pending.push({ calendar: c.calendar, eventId: c.eventId, updated: null, start: item.start || null });
          });
          savePending(home, pending);
        }
        drop(home, item.key);   // the title leaves this file either way: Personal keeps only the verdict
        return { ok: true };
      }
      throw fail(400, 'Say which event or calendar, and the answer.');
    }
  };
}

module.exports = { createApi, addUnsure, addCalendars, drop, dropCalendar, load, FILE };
