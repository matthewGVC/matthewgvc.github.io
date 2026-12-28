/* ============================================================
   GOOGLE CALENDAR CLIENT — the helper's read-only door into the info@ calendars.

   Like the budget's Sheets client, it signs in once (`node helper/calendar/sign-in.js`)
   and keeps a refresh token for the calendar.readonly permission in the helper's
   home (%USERPROFILE%\.gvc-helper\google-calendar.json, or googleCalendarFile in
   its config), never in the repo. Google itself refuses any change with that
   permission, and this file adds a second lock (D143): the one function that
   sends a request refuses anything but a read of the Calendar. The only request
   that isn't a read is the token refresh. Tokens are never logged.

     const cal = createCalendar(cfg, { fetch, now? })
     cal.ready()                                       → true once the sign-in file is there
     await cal.calendars()                             → the calendars the account can see
     await cal.events(calendarId, { timeMin, pageToken })   → a full read (repeating events split into single ones)
     await cal.events(calendarId, { syncToken, pageToken }) → only what changed since (cancelled ones included)
                                                       → { items, nextPageToken, nextSyncToken, gone }
     await cal.event(calendarId, eventId)              → one event, or null when Google no longer has it (a 404)

   `gone: true` means Google dropped that sync token (a 410): read in full again.

   Errors are plain sentences: "Google sign-in for the calendar has expired…",
   "Google couldn't be reached", "Google didn't answer in time".
   ============================================================ */
'use strict';

const fs = require('fs'), path = require('path');

const SCOPE = 'https://www.googleapis.com/auth/calendar.readonly';
const API = 'https://www.googleapis.com/calendar/v3/';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';

function calendarFile(cfg) { return cfg.googleCalendarFile || path.join(cfg.home || '', 'google-calendar.json'); }

function createCalendar(cfg, opts) {
  const doFetch = (opts && opts.fetch) || globalThis.fetch;
  const clock = (opts && opts.now) || (() => Date.now());
  let token = null;

  const ready = () => fs.existsSync(calendarFile(cfg));
  const plain = message => new Error(message);

  /* the only function that sends a request */
  async function call(url, init) {
    const method = String((init && init.method) || 'GET').toUpperCase();
    if (url.indexOf('googleapis.com/calendar') !== -1 && method !== 'GET') throw plain('The calendar is read-only here; a change to Google was refused.');
    try { return await doFetch(url, Object.assign({ signal: AbortSignal.timeout(30000) }, init)); }
    catch (e) { throw plain(e && (e.name === 'TimeoutError' || e.name === 'AbortError') ? 'Google didn\'t answer in time' : 'Google couldn\'t be reached'); }
  }

  /* one refresh at a time: the first chunk's parallel fetches share it */
  let signingIn = null;
  function signIn() {
    if (token && token.until > clock() + 60000) return Promise.resolve(token.value);
    if (!signingIn) signingIn = refresh().finally(() => { signingIn = null; });
    return signingIn;
  }
  async function refresh() {
    const a = JSON.parse(fs.readFileSync(calendarFile(cfg), 'utf8'));
    const r = await call(TOKEN_URL, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'refresh_token', client_id: a.client_id, client_secret: a.client_secret, refresh_token: a.refresh_token }).toString() });
    if (!r.ok) throw plain('Google sign-in for the calendar has expired or was removed. Run node helper/calendar/sign-in.js again.');
    const j = await r.json();
    token = { value: j.access_token, until: clock() + (Number(j.expires_in) || 3600) * 1000 };
    return token.value;
  }

  /* a 403 is either no access or too many requests; Google's reason says which */
  async function tooFast(r) {
    try { return (((await r.json()).error || {}).errors || []).some(e => /^(?:user)?rateLimitExceeded$|^quotaExceeded$/i.test(e.reason)); }
    catch (e) { return false; }
  }

  /* a GET; with allowGone a 410, and with allowMissing a 404, comes back as null instead of an error */
  async function get(url, what, allowGone, allowMissing) {
    const r = await call(url, { headers: { authorization: 'Bearer ' + await signIn(), accept: 'application/json' } });
    if (r.ok) return r.json();
    if (r.status === 410 && allowGone) return null;
    if (r.status === 404 && allowMissing) return null;
    if (r.status === 429 || (r.status === 403 && await tooFast(r))) throw plain('Google asked us to slow down. The next run carries on.');
    if (r.status === 403 || r.status === 404) throw plain('The Google account can\'t open ' + what + '. Check that it is still shared with the account that signed in.');
    throw plain('Google answered ' + r.status + ' for ' + what);
  }

  async function calendars() {
    const out = [];
    let page = null;
    do {
      const q = new URLSearchParams({ maxResults: '250' });
      if (page) q.set('pageToken', page);
      const j = await get(API + 'users/me/calendarList?' + q.toString(), 'the calendar list');
      (j.items || []).forEach(c => out.push(c));
      page = j.nextPageToken || null;
    } while (page);
    return out;
  }

  async function events(calendarId, o) {
    o = o || {};
    const q = new URLSearchParams({ singleEvents: 'true', maxResults: '250' });
    if (o.syncToken) { q.set('syncToken', o.syncToken); q.set('showDeleted', 'true'); }
    else if (o.timeMin) q.set('timeMin', o.timeMin);
    if (o.pageToken) q.set('pageToken', o.pageToken);
    const j = await get(API + 'calendars/' + encodeURIComponent(calendarId) + '/events?' + q.toString(), 'that calendar', true);
    if (!j) return { items: [], nextPageToken: null, nextSyncToken: null, gone: true };
    return { items: j.items || [], nextPageToken: j.nextPageToken || null, nextSyncToken: j.nextSyncToken || null, gone: false };
  }

  async function event(calendarId, eventId) {
    // a deleted event answers 404 or 410 ("Resource has been deleted"): both mean it is gone
    return get(API + 'calendars/' + encodeURIComponent(calendarId) + '/events/' + encodeURIComponent(eventId), 'that event', true, true);
  }

  return { ready, calendars, events, event };
}

module.exports = { createCalendar, calendarFile, SCOPE, TOKEN_URL, API };
