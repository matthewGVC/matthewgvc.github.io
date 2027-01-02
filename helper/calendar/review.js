/* ============================================================
   NEW CALENDARS (stage 10, Task 6): calendars the helper doesn't know yet, waiting for Matt's Read or Skip.
   On Matt's PC only.

   Events are never listed here. Until 2027-01-02 the events Claude wasn't sure about waited on this list for Matt to
   call them work or personal; he ended that ("We just want showings, nothing else, work v. personal is the wrong
   question here").

     file     <home>\calendar-review.json: { calendars: [names still waiting for Read or Skip] }

     addCalendars(home, names)    the job lists calendars it doesn't know (once per name)
     dropCalendar(home, name)     it was answered, or is known since
     dropEvents(home)             takes out what an older version listed, titles and all
     load(home)

   The two routes (helper/routes.js) are built here:

     createApi({ cfg, db, fetch }) → { list(body), answer(body) }
       POST /calendar/review         { token }
       POST /calendar/review/answer  { token, calendar, read: true|false }

   Pairing alone isn't enough (it is per browser, and doesn't know who is signed in), so both take
   the page's Supabase access token in the body: the helper asks Supabase who it is
   (GET /auth/v1/user) and checks with its own database login that the member is active with role
   'owner'. Anything else is a 403 and gets no list.

   Read adds the calendar to calendar-sync.json's read list, Skip to its skip list.
   ============================================================ */
'use strict';

const fs = require('fs'), path = require('path');
const { loadState, saveState } = require('./read.js');

const FILE = 'calendar-review.json';

function readJson(file, fallback) { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return fallback; } }
function writeJson(file, value) { const tmp = file + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(value, null, 2)); fs.renameSync(tmp, file); }

function load(home) {
  const d = readJson(path.join(home, FILE), null) || {};
  return { calendars: Array.isArray(d.calendars) ? d.calendars : [] };
}
const save = (home, d) => writeJson(path.join(home, FILE), d);

function dropEvents(home) {
  const d = readJson(path.join(home, FILE), null);
  if (d && d.items) save(home, load(home));
}

function addCalendars(home, names) {
  if (!names || !names.length) return;
  const d = load(home);
  let changed = false;
  names.forEach(n => { if (d.calendars.indexOf(n) === -1) { d.calendars.push(n); changed = true; } });
  if (changed) save(home, d);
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
    if (!m || m.active !== true || m.role !== 'owner') throw fail(403, 'Only the owner sees the new calendars.');
    return id;
  }

  return {
    async list(body) {
      await requireOwner(body);
      const d = load(home);
      return { ok: true, calendars: d.calendars };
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
      throw fail(400, 'Say which calendar, and whether to read it.');
    }
  };
}

module.exports = { createApi, addCalendars, dropCalendar, dropEvents, load, FILE };
