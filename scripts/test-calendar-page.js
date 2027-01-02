/* ============================================================
   Browser tests for the Calendar page (stage 10, Task 7): /workspace/calendar/.
   Supabase and the desktop helper are mocked by request interception (made-up events, agents
   and feedback; nothing real, nothing sent to Google). Run with the site served:

     python -m http.server 8080 --bind localhost  (from the repo root)
     BASE=http://localhost:8080 node scripts/test-calendar-page.js

   Also writes exports/calendar-page-<date>.png (the page with the stub data) when SHOT=1.
   ============================================================ */
'use strict';

const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
const BASE = process.env.BASE || 'http://localhost:8080';

let pass = 0;
const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}

const NOW = Date.now();
const DRAW_LIMIT_MS = 2000;   // 5x or more over what a redraw of 3,000 events measures here
const DAY = 864e5;
const saidDay = at => { const y = x => new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric' }).format(x);   // the year only when it isn't this one
  return new Intl.DateTimeFormat('en-US', Object.assign({ timeZone: 'America/New_York', month: 'short', day: 'numeric' }, y(at) === y(NOW) ? {} : { year: 'numeric' })).format(at); };
const iso = d => new Date(d).toISOString();

/* a wall-clock time in New York, `days` from today, as an ISO string (works in and out of daylight time) */
function et(days, h, m) {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' });
  const [y, mo, d] = f.format(NOW + days * DAY).split('-').map(Number);
  for (const off of [5, 4]) {
    const t = Date.UTC(y, mo - 1, d, h + off, m || 0);
    const hh = +new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', hourCycle: 'h23' }).format(t);
    if (hh === h) return iso(t);
  }
  return iso(Date.UTC(y, mo - 1, d, h + 5, m || 0));
}

function rowsFor() {
  const ev = (key, o) => Object.assign({ id: 'id-' + key, event_key: key, location: null, ends_at: null, all_day: false, kind: 'listing_showing', cancelled: false,
    market: 'NYC', agent_ids: [], place_id: null, property_id: null, notes_feedback: [], changed_at: iso(NOW) }, o);
  return {
    members: [],
    properties: [
      { id: 'p1', slug: '100-example-st-4a', label: '100 Example St 4A', kind: 'sale', market: 'NYC', stage: 'Live', core: { agentIds: ['katie-cook'] } },
      { id: 'p2', slug: '5-shore-rd', label: '5 Shore Rd', kind: 'sale', market: 'NJ', stage: 'Live', core: { agentIds: ['james-huber'] } }
    ],
    pitches: [], dev_projects: [],
    calendar_events: [
      ev('k1', { title: 'KC - Showing - 100 Example St 4A [DE - John]', location: '100 Example, 4A', starts_at: et(1, 14, 30), agent_ids: ['katie-cook'], property_id: 'p1',
        notes_feedback: [{ text: 'Liked the light; wants a second look.', at: iso(NOW - DAY) }] }),
      ev('k2', { title: 'JG - Showing Client: Smith', kind: 'buyer_showing', starts_at: et(1, 11, 0), agent_ids: ['john-gasdaska'] }),
      ev('k3', { title: 'CANCELLED - 5 Shore Rd - Showing', market: 'NJ', starts_at: et(2, 16, 0), agent_ids: ['james-huber'], property_id: 'p2', cancelled: true }),
      ev('k4', { title: 'Open house - 100 Example St', kind: 'open_house', starts_at: et(3, 0, 0), all_day: true, agent_ids: ['katie-cook', 'john-gasdaska'], property_id: 'p1' }),
      ev('k5', { title: 'Photographer at 5 Shore Rd', kind: 'other_work', market: 'NJ', starts_at: et(4, 9, 0) }),
      ev('k6', { title: 'Hostile <img src=x onerror="window.__xss=1"> title', starts_at: et(5, 10, 0), agent_ids: ['katie-cook'] }),
      ev('old10', { title: 'GK: Showing 10 days ago', starts_at: et(-10, 13, 0), agent_ids: ['gary-kasparov'] }),
      ev('old45', { title: 'GK: Showing 45 days ago', starts_at: et(-45, 13, 0), agent_ids: ['gary-kasparov'] })
    ],
    showing_feedback: [
      { id: 'f1', event_key: 'k1', property_id: 'p1', text: 'Buyer wants the floorplan. [DE says helper]', by_initials: 'KC', by_user: 'someone-else', created_at: iso(NOW - 3600e3) },
      { id: 'f2', event_key: 'k2', property_id: null, text: 'My own line', by_initials: 'MB', by_user: 'u1', created_at: iso(NOW - 7200e3) },
      { id: 'g1', event_key: 'gone-1', property_id: null, text: 'Feedback on a removed date [DE - John]', by_initials: 'JG', by_user: 'someone-else', created_at: iso(NOW - 5 * DAY) },
      { id: 'g2', event_key: 'gone-2', property_id: null, text: 'Too old to show', by_initials: 'JG', by_user: 'someone-else', created_at: iso(NOW - 120 * DAY) },
      { id: 'g3', event_key: 'gone-3', property_id: 'p1', text: 'Removed but kept with its deal', by_initials: 'KC', by_user: 'someone-else', created_at: iso(NOW - 4 * DAY) }
    ]
  };
}

/* stage 8: events tied to deals in every state and stage, to check who sees which (titles are the keys, one day apart so they list in order) */
function scopedRows() {
  const rows = rowsFor(), ev = (key, day, o) => Object.assign({ id: 'id-' + key, event_key: key, title: key, location: null, starts_at: et(day, 10, 0), ends_at: null, all_day: false, kind: 'listing_showing',
    cancelled: false, market: 'NYC', agent_ids: [], place_id: null, property_id: null, notes_feedback: [], changed_at: iso(NOW) }, o);
  const prop = (id, o) => Object.assign({ id, slug: id, label: id, kind: 'sale', market: 'NYC', stage: 'Live', core: { agentIds: [] } }, o);
  rows.properties = [
    prop('q1'),                                                               // NYC, live
    prop('q2', { market: 'NJ' }),                                             // NJ, live
    prop('q3', { stage: 'Sold' }),                                            // NYC, sold
    prop('q4', { market: 'FL', dev_project_id: 'dv1' }),                      // a Florida development's unit
    prop('q6', { dev_project_id: 'dv2' }),                                    // a New York development's unit, live
    prop('q7', { stage: null }),                                              // no stage: never built into a job (not on the Overview)
    prop('q8'),                                                               // the house of a one-house development (dv3): folds into dv3's job
    prop('q9', { market: 'FL' })                                              // the house of a Florida one-house development (dv4)
  ];
  rows.dev_projects = [{ id: 'dv3', slug: 'one-house', label: 'One House', market: 'NYC', milestones: {}, folder_state: 'unlinked', house_listing_id: 'q8' }, { id: 'dv4', slug: 'fl-one-house', label: 'FL One House', market: 'FL', milestones: {}, folder_state: 'unlinked', house_listing_id: 'q9' }, { id: 'dv1', slug: 'fl-tower', label: 'FL Tower', market: 'FL', milestones: {}, folder_state: 'unlinked' }, { id: 'dv2', slug: 'ny-tower', label: 'NY Tower', market: 'NYC', milestones: {}, folder_state: 'unlinked' }];
  rows.calendar_events = [
    ev('s1', 1, { property_id: 'q1' }), ev('s2', 2, { property_id: 'q2', market: 'NJ' }), ev('s3', 3, { property_id: 'q3' }), ev('s4', 4, { property_id: 'q4', market: 'FL' }),
    ev('s5', 5, { property_id: 'q6' }), ev('s6', 6, { kind: 'other_work' }), ev('s7', 7, { kind: 'other_work', market: 'NJ' }), ev('s9', 8, { property_id: 'ghost' }),
    ev('s10', 9, { kind: 'other_work', market: 'FL' }), ev('s11', 10, { property_id: 'q7' }), ev('s12', 11, { property_id: 'q8', kind: 'open_house' }), ev('s13', 12, { property_id: 'q9', kind: 'open_house', market: 'FL' })
  ];
  rows.showing_feedback = [
    { id: 'sf1', event_key: 's1', property_id: 'q1', text: 'On a live deal', by_initials: 'KC', by_user: 'x', created_at: iso(NOW - 3600e3) },
    { id: 'sf3', event_key: 's3', property_id: 'q3', text: 'On a sold deal', by_initials: 'KC', by_user: 'x', created_at: iso(NOW - 3600e3) },
    { id: 'sg', event_key: 'gone-s', property_id: null, text: 'On a removed date', by_initials: 'KC', by_user: 'x', created_at: iso(NOW - 5 * DAY) }
  ];
  return rows;
}

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };

async function open(browser, opts) {
  opts = opts || {};
  const ctx = await browser.newContext(opts.phone ? { viewport: { width: 375, height: 812 } } : { viewport: { width: 1280, height: 900 } });
  for (const name of opts.block || []) await ctx.route('**/assets/js/' + name, r => r.abort());   // a script that didn't arrive
  const page = await ctx.newPage();
  const errors = [], adds = [], removes = [], helperCalls = [], T = opts.rows || rowsFor();
  page.on('pageerror', e => errors.push(e.message));
  if (!opts.signedOut) await page.addInitScript(() => localStorage.setItem('gvc.props.session', JSON.stringify({ access_token: 't', refresh_token: 'r', expires_at: Date.now() + 1e8 })));
  await page.addInitScript(() => localStorage.setItem('gvc.collapse.all', 'open'));
  await page.addInitScript(() => { try { localStorage.setItem('gvc.helper.pair', 'abc'); } catch (e) { /* nothing */ } });
  await page.route('**/rest/v1/**', async r => {
    const req = r.request(), u = new URL(req.url()), table = u.pathname.split('/').pop().replace(/_seen$/, ''), m = req.method();
    const json = (body, status) => r.fulfill({ status: status || 200, contentType: 'application/json', body: JSON.stringify(body) });
    if (table === 'members') return json(opts.members || [{ name: 'Matt Bloomfield', initials: 'MB', role: 'owner', market: 'NYC' }]);
    if (table === 'my_roster_id') return json(opts.rosterId === undefined ? null : opts.rosterId);
    if (table === 'add_feedback') {
      const body = JSON.parse(req.postData() || '{}');
      adds.push(body);
      if (opts.addRefused) return json({ code: '42501', message: 'Only the owner, admins, ops managers and the showing\'s agents can add feedback.' }, 400);
      const row = { id: 'new' + adds.length, event_key: body.p_event_key, property_id: null, text: body.p_text, by_initials: 'MB', by_user: 'u1', created_at: iso(Date.now()) };
      T.showing_feedback.push(row);
      return json(row);
    }
    if (m === 'DELETE' && table === 'showing_feedback') {
      const id = u.searchParams.get('id').slice(3);
      removes.push(id);
      T.showing_feedback = T.showing_feedback.filter(x => x.id !== id);
      return r.fulfill({ status: 204, body: '' });
    }
    if (m !== 'GET') return json([], 201);
    const logged = { table, search: u.search, start: Date.now(), done: 0 };
    (T.__log = T.__log || []).push(logged);
    let rows = T[table] || [];
    for (const [k, v] of u.searchParams) {
      if (v === 'is.null') rows = rows.filter(x => x[k] == null);
      else if (v === 'not.is.null') rows = rows.filter(x => x[k] != null);
      else if (/^eq\./.test(v)) rows = rows.filter(x => String(x[k]) === v.slice(3));
      else if (/^gte\./.test(v) && (k === 'starts_at' || k === 'created_at')) rows = rows.filter(x => Date.parse(x[k]) >= Date.parse(v.slice(4)));
      else if (/^lte?\./.test(v) && k === 'starts_at') rows = rows.filter(x => Date.parse(x.starts_at) <= Date.parse(v.replace(/^lte?\./, '')) - (/^lt\./.test(v) ? 1 : 0));
      else if (/^in\./.test(v)) {
        const set = v.slice(3).replace(/^\(|\)$/g, '').split(',').map(s => s.replace(/^"|"$/g, '').replace(/\\"/g, '"'));
        rows = rows.filter(x => set.includes(String(x[k])));
      }
    }
    const ord = u.searchParams.get('order');
    if (ord) {
      const [col, dir] = ord.split(',')[0].split('.');
      rows = rows.slice().sort((a, b) => (a[col] < b[col] ? -1 : a[col] > b[col] ? 1 : 0) * (dir === 'desc' ? -1 : 1));
    }
    const off = +(u.searchParams.get('offset') || 0), lim = u.searchParams.get('limit');
    rows = rows.slice(off, lim ? off + +lim : undefined);
    (T.__asked = T.__asked || []).push([table, ord, lim, off, u.search]);
    // a properties read that asks for only the deal's agents (core->agentIds) gets them as agent_ids and no core, as the database answers
    if (table === 'properties' && /core->agentIds/.test(decodeURIComponent(u.search))) rows = rows.map(x => { const o = Object.assign({}, x, { agent_ids: (x.core || {}).agentIds || null }, /suggested:core/.test(decodeURIComponent(u.search)) ? { suggested: (x.core || {}).suggestedAgentIds || null } : {}); delete o.core; return o; });
    if (table === 'calendar_events' && opts.eventsFail) return r.fulfill({ status: opts.eventsFail, contentType: 'application/json', body: JSON.stringify({ message: 'relation calendar_events does not exist' }) });
    if (table === 'calendar_events' && /starts_at=/.test(u.search)) {
      T.__maxStart = Math.max(T.__maxStart || 0, ...rows.map(x => Date.parse(x.starts_at)));
      if (opts.delayEvents) await new Promise(res => setTimeout(res, opts.delayEvents));
    }
    logged.done = Date.now();
    json(rows);
  });
  await page.route('**/auth/v1/user', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'u1', email: 'matt@example.com' }) }));
  await page.route('http://localhost:47610/**', r => {
    const req = r.request(), p = new URL(req.url()).pathname;
    if (req.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: CORS, body: '' });
    if (p === '/health') return r.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify({ ok: true, paired: opts.paired !== false }) });
    helperCalls.push({ path: p, body: JSON.parse(req.postData() || '{}') });
    if (p === '/calendar/review') {
      if (opts.reviewDenied) return r.fulfill({ status: 403, contentType: 'application/json', headers: CORS, body: JSON.stringify({ error: 'Only the owner sees the calendar review list.' }) });
      return r.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify({ ok: true,
        items: [{ key: 'u-1', title: 'Lunch with <b>Sam</b> [DE]', start: et(2, 12, 0), location: 'Corner cafe', copies: [] }], calendars: ['NYC - Casey'] }) });
    }
    if (opts.answerFails) return r.fulfill({ status: 500, contentType: 'application/json', headers: CORS, body: JSON.stringify({ error: 'The answer could not be saved.' }) });
    r.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify({ ok: true }) });
  });
  if (opts.early) { await page.goto(BASE + '/workspace/calendar/', { waitUntil: 'domcontentloaded' }); return { page, errors, adds, removes, helperCalls, ctx, T }; }   // before the rows answer
  await page.goto(BASE + (opts.path || '/workspace/calendar/'), { waitUntil: 'networkidle' });
  await page.waitForTimeout(300);
  return { page, errors, adds, removes, helperCalls, ctx, T };
}

const text = (page, sel) => page.$eval(sel, e => e.textContent.replace(/\s+/g, ' ').trim()).catch(() => null);
const titles = page => page.$$eval('.cal-row .cal-ttl', els => els.map(e => e.textContent));   // the page's order: showings and open houses, then Meetings, then Earlier
const inDays = page => page.$$eval('#days .cal-ttl', els => els.map(e => e.textContent));
const inMeet = page => page.$$eval('#meetDays .cal-ttl', els => els.map(e => e.textContent));
/* the page draws today to the end of next week (7 to 13 days, by weekday); press "Show two more weeks" until nothing later is left */
const pressLater = async (page, max) => { for (let i = 0; i < (max || 8) && await page.$eval('#later', e => !e.hidden); i++) await page.click('#later'); };
const mk = (key, day, o) => Object.assign({ id: 'id-' + key, event_key: key, title: key, location: null, starts_at: et(day, 10, 0), ends_at: null, all_day: false, kind: 'listing_showing',
  cancelled: false, market: 'NYC', agent_ids: [], place_id: null, property_id: null, notes_feedback: [], changed_at: iso(NOW) }, o);
const rowsWith = events => Object.assign(rowsFor(), { calendar_events: events, showing_feedback: [] });
/* made-up dates for the two parts: showings and open houses, Meetings (with locations of every kind), cancelled dates, and dates later than next week */
function richRows() {
  return rowsWith([
    mk('r1', 1, { title: 'R1 showing', agent_ids: ['katie-cook'], location: '100 Example, 4A' }),
    mk('r2', 1, { title: 'R2 buyer showing', kind: 'buyer_showing', starts_at: et(1, 15, 0), agent_ids: ['john-gasdaska'], location: 'https://us02web.zoom.us/j/12345?pwd=x' }),
    mk('r3', 2, { title: 'R3 open house', kind: 'open_house', agent_ids: ['katie-cook', 'john-gasdaska'] }),
    mk('r4', 5, { title: 'R4 showing', agent_ids: ['karl-brisard'] }),
    mk('m1', 1, { title: 'M1 team call', kind: 'other_work', starts_at: et(1, 9, 0), agent_ids: ['katie-cook'], location: 'https://meet.google.com/abc-defg-hij' }),
    mk('m2', 2, { title: 'M2 photographer', kind: 'other_work', agent_ids: ['john-gasdaska'], location: '<img src=x onerror="window.__xss=2"> lobby' }),
    mk('m3', 3, { title: 'M3 broker call', kind: 'other_work', location: 'javascript:alert(1)' }),
    mk('m4', 4, { title: 'M4 vendor', kind: 'other_work', location: 'https://x.example/"><svg/onload=window.__xss=3>' }),
    mk('c1', 3, { title: 'C1 cancelled showing', cancelled: true, agent_ids: ['james-huber'] }),
    mk('c2', 4, { title: 'C2 cancelled meeting', kind: 'other_work', cancelled: true, agent_ids: ['james-huber'] }),
    mk('c3', -3, { title: 'C3 cancelled earlier', cancelled: true, agent_ids: ['james-huber'] }),
    mk('e1', -3, { title: 'E1 past meeting', kind: 'other_work' }),
    mk('e2', -4, { title: 'E2 past showing' }),
    mk('l1', 14, { title: 'L1 showing in two weeks' }),
    mk('lm', 15, { title: 'LM meeting in two weeks', kind: 'other_work' }),
    mk('l2', 30, { title: 'L2 showing in a month' })
  ]);
}
const OWNER = [{ name: 'Matt Bloomfield', initials: 'MB', role: 'owner', market: 'NYC' }];
const as = (role, extra) => [Object.assign({ name: 'Test ' + role, initials: 'TS', role, market: 'NYC' }, extra || {})];

/* Parts: scripts/run-tests.js runs this file as SHARDS copies at once (SHARD=1/n ... n/n), each running the
   sections PART_OF gives it; with no SHARD every section runs, in order. A new section takes the next
   number and a shard in PART_OF. PART_TIMES=1 prints each section's seconds, to rebalance the shards. */
const SHARDS = 2;
const PART_OF = [2, 2, 2, 2, 2, 2, 1, 1, 1, 2, 2, 2, 2];
const SHARD = /^(\d+)\/(\d+)$/.exec(process.env.SHARD || '');
let partAt = 0, partNow = -1;
function part(n) {
  if (process.env.PART_TIMES && partNow >= 0) console.log('  part ' + partNow + ': ' + ((Date.now() - partAt) / 1000).toFixed(1) + 's');
  partAt = Date.now(); partNow = n;
  if (PART_OF[n] === undefined) throw new Error('section ' + n + ' has no shard in PART_OF');
  return !SHARD || PART_OF[n] === +SHARD[1];
}

(async () => {
  const browser = await chromium.launch();
  let t, p;

  let s;   // set in one section, read in later ones
  /* ---------- the page, as the owner ---------- */
  if (part(0)) {
  // a script that didn't arrive: plain words and a reload link, never a code message or the loading shapes for good (Jonathan, 2026-12-17)
  t = await open(browser, { members: OWNER, block: ['workspace-data.js'] });
  check('a missing script: the calendar says so in plain words with a reload link, no code message, no loading shapes left',
    [await text(t.page, '#couldntLoad'), await t.page.$eval('#reloadBtn', a => a.getAttribute('href')).catch(() => null) !== null, await t.page.$$eval('.skel', e => e.length)],
    ['The calendar couldn\'t loadPart of the page didn\'t arrive. Reload the page', true, 0]);
  await t.ctx.close();
  t = await open(browser, { members: OWNER });
  p = t.page;
  check('the nav: Calendar sits between New Dev and the Cheat Sheet, with its icon, and is current',
    await p.$$eval('.nav a:not(.ph-only)', as => as.map(a => [a.textContent.trim(), a.getAttribute('aria-current'), a.querySelector('i').className])),
    [['Overview', null, 'ph ph-squares-four'], ['Resell', null, 'ph ph-house-line'], ['New Dev', null, 'ph ph-buildings'], ['Calendar', 'page', 'ph ph-calendar-blank'],
      ['Cheat Sheet', null, 'ph ph-clipboard-text'], ['Errors', null, 'ph ph-warning-circle'], ['Tools', null, 'ph ph-wrench']]);
  check('market tabs come from the markets list, and start on the member\'s own market',
    await p.$$eval('#mkt button', bs => bs.map(b => [b.textContent, b.getAttribute('aria-pressed')])), [['All', 'false'], ['NYC', 'true'], ['NJ', 'false'], ['FL', 'false']]);
  check('NYC tab: the NYC dates ahead, soonest first, and no earlier ones',
    await titles(p), ['JG - Showing Client: Smith', 'KC - Showing - 100 Example St 4A [Elliman - John]', 'Open house - 100 Example St', 'Hostile <img src=x onerror="window.__xss=1"> title']);
  check('times are in Eastern, with the zone', await p.$$eval('.cal-time', els => els.map(e => e.textContent)), ['11:00 AM ET', '2:30 PM ET', 'All day', '10:00 AM ET']);
  check('days are headings in the market\'s zone, one per day', await p.$$eval('.cal-day h3', els => els.length), 3);
  check('a title is shown as written, but for DE, which reads Elliman; a row linked to its listing does not repeat the address beside the link',
    [await text(p, '.cal-row[data-key="k1"] .cal-ttl'), await p.$$eval('.cal-row[data-key="k1"] .cal-loc', e => e.length), await p.$$eval('.cal-row[data-key="k1"] a.cal-place', e => e.length)], ['KC - Showing - 100 Example St 4A [Elliman - John]', 0, 1]);
  check('the page\'s own words never say DE or helper (what the team typed is left out)', await p.evaluate(() => {
    const c = document.body.cloneNode(true); c.querySelectorAll('[data-words="raw"]').forEach(e => e.remove());
    return GVC_WORDS.BANNED.filter(b => b.test(c.innerText || c.textContent)).map(String);
  }), []);
  check('a hostile title stays inert text', [await p.evaluate(() => window.__xss || null), await p.$$eval('.cal-row img[src="x"]', e => e.length)], [null, 0]);
  check('the matched place is a link to its job; a buyer-side showing says so and shows its agent',
    [await p.$eval('.cal-row[data-key="k1"] a.cal-place', a => [a.textContent, a.getAttribute('href')]), await text(p, '.cal-row[data-key="k2"] .cal-place'),
      await p.$$eval('.cal-row[data-key="k2"] .face img', i => i.map(x => x.alt))], [['100 Example St 4A', '../job/?listing=100-example-st-4a'], 'Buyer-side', ['John Gasdaska']]);
  check('feedback count per row: the calendar\'s note and the workspace line', await text(p, '.cal-row[data-key="k1"] .cal-n'), '2');
  check('kind words on the rows', await p.$$eval('.cal-row .chip.made', els => els.map(e => e.textContent)), ['Buyer-side showing', 'Showing', 'Open house', 'Showing']);

  // filters
  check('the Type buttons are gone', await p.$$eval('#kind', e => e.length), 0);
  check('NYC: no meetings in view, so Meetings is hidden; nothing later, so there is no Show two more weeks',
    await p.evaluate(() => [document.getElementById('meetBox').hidden, document.getElementById('later').hidden]), [true, true]);
  check('NYC: the lead counts showings and open houses only', await text(p, '#lead'), 'None today, 4 showings and open houses this week.');
  await p.click('#mkt button[data-v=""]');
  check('All tab adds the NJ meeting, which sits in Meetings after the showings and open houses', await titles(p),
    ['JG - Showing Client: Smith', 'KC - Showing - 100 Example St 4A [Elliman - John]', 'Open house - 100 Example St', 'Hostile <img src=x onerror="window.__xss=1"> title', 'Photographer at 5 Shore Rd']);
  check('Meetings holds the NJ meeting, and counts it', [await inMeet(p), await text(p, '#meetN')], [['Photographer at 5 Shore Rd'], '(1)']);
  check('a cancelled date is not drawn at all: no row, no Cancelled chip', [await p.$$eval('.cal-row[data-key="k3"]', e => e.length), await p.$$eval('.chip.stale', e => e.length)], [0, 0]);
  check('the agent list holds only people with a date that stands, by name (a cancelled date\'s agent is left out)', await p.$$eval('#agent option', os => os.map(o => o.textContent)),
    ['All agents', 'John Gasdaska', 'Katie Cook']);
  await p.selectOption('#agent', 'john-gasdaska');
  check('agent filter: only John\'s', await titles(p), ['JG - Showing Client: Smith', 'Open house - 100 Example St']);
  await p.selectOption('#agent', '');
  await p.click('#mkt button[data-v="FL"]');
  check('nothing in a view: the plain empty line', await text(p, '#days'), 'No showings or open houses through next week.');
  check('nothing in a view: Meetings is hidden', await p.$eval('#meetBox', e => e.hidden), true);
  await p.click('#mkt button[data-v="NYC"]');

  // earlier
  check('earlier dates are not drawn until asked for', await p.$$eval('.cal-eh', e => e.length), 0);
  await p.click('#earlier');
  await p.waitForTimeout(300);
  check('"Show the last 30 days": the 10-day-old one, under Earlier, not the 45-day-old', [await text(p, '.cal-eh'), await p.$$eval('#pastDays .cal-ttl', e => e.map(x => x.textContent))],
    ['Earlier', ['GK: Showing 10 days ago']]);
  await p.click('#earlier');
  await p.waitForTimeout(300);
  check('then more: the next 30 days brings the older one', await p.$$eval('#pastDays .cal-ttl', e => e.map(x => x.textContent)), ['GK: Showing 10 days ago', 'GK: Showing 45 days ago']);
  { const year = at => new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric' }).format(at);
    check('an earlier day says its year when it is another one', await p.$$eval('#pastDays .cal-mon', e => e.map(x => (/\d{4}$/.exec(x.textContent) || [''])[0])), [10, 45].map(n => year(NOW - n * DAY)).map(y => (y === year(Date.now()) ? '' : y))); }

  // opening a row: the calendar's note, the workspace line, the add box
  await p.click('.cal-row[data-key="k1"] .cal-t');
  check('a row opens to its feedback, the calendar\'s note marked',
    await p.$$eval('.cal-row[data-key="k1"] .cal-fl li', els => els.map(e => e.textContent.replace(/\s+/g, ' ').trim())),
    ['Liked the light; wants a second look.From the calendar · ' + saidDay(NOW - DAY),
      'Buyer wants the floorplan. [DE says helper]KC · ' + saidDay(NOW - 3600e3) + ' Remove']);
  check('feedback text is as typed, whatever it says', await text(p, '.cal-row[data-key="k1"] .cal-fl li:nth-child(2) .cal-fbt'), 'Buyer wants the floorplan. [DE says helper]');
  check('the owner may remove another person\'s line', await p.$$eval('.cal-row[data-key="k1"] [data-rm]', e => e.length), 1);
  await p.fill('.cal-row[data-key="k1"] [data-fbtext]', 'They put in an offer [DE]');
  await p.click('.cal-row[data-key="k1"] [data-fbadd]');
  await p.waitForTimeout(400);
  check('add feedback calls add_feedback with the event\'s key and the text', t.adds, [{ p_event_key: 'k1', p_text: 'They put in an offer [DE]' }]);
  check('the new line shows at once, as typed, and the row stays open', [await text(p, '.cal-row[data-key="k1"] .cal-fl li:last-child .cal-fbt'), await p.$eval('.cal-row[data-key="k1"] .cal-more', e => !e.hidden),
    await text(p, '.cal-row[data-key="k1"] .cal-n')], ['They put in an offer [DE]', true, '3']);
  await p.click('.cal-row[data-key="k1"] .cal-fl li:last-child [data-rm]');
  await p.waitForTimeout(400);
  check('remove: the writer\'s own line goes (a delete by its id)', [t.removes, await text(p, '.cal-row[data-key="k1"] .cal-n')], [['new1'], '2']);
  await p.fill('.cal-row[data-key="k1"] [data-fbtext]', '   ');
  await p.click('.cal-row[data-key="k1"] [data-fbadd]');
  check('an empty line is not sent', [t.adds.length, await text(p, '.cal-row[data-key="k1"] .cal-msg')], [1, 'Write the feedback first.']);
  await p.click('.cal-row[data-key="k1"] .cal-t');
  check('the row closes again', await p.$eval('.cal-row[data-key="k1"] .cal-more', e => e.hidden), true);

  // the removed section
  check('Removed from the calendar: the last 90 days, never matched, no row any more; raw text',
    [await p.$eval('#removedCard', e => !e.hidden), await p.$$eval('#removedList .cal-fbt', e => e.map(x => x.textContent)), await p.$eval('#removedList .cal-fbt', e => e.getAttribute('data-words') === 'raw' || !!e.closest('[data-words="raw"]'))],
    [true, ['Feedback on a removed date [DE - John]'], true]);
  check('lines past 90 days, and ones kept with their deal, are not in it', await text(p, '#removedCard'), 'Removed from the calendarFeedback on dates that are no longer on the calendar, from the last 90 days. Feedback on a removed date [DE - John]JG · ' + saidDay(NOW - 5 * DAY));

  // Matt's list
  check('owner on a paired computer: the review link counts the events and the new calendars', await text(p, '#reviewBtn'), '2 calendar events to check');
  check('the helper was asked with the page\'s sign-in token, and only it', t.helperCalls, [{ path: '/calendar/review', body: { token: 't' } }]);
  check('accessToken() hands back the session\'s token', await p.evaluate(() => GVC_PROPS.accessToken()), 't');
  await p.click('#reviewBtn');
  check('the list: the title as written (inert), its calendar, and the buttons',
    [await text(p, '#reviewList li:nth-child(1) .cal-ttl'), await p.$$eval('#reviewList [data-rv]', e => e.map(b => b.textContent)), await p.$$eval('#reviewList b', e => e.length)],
    ['Lunch with <b>Sam</b> [Elliman]', ['Work', 'Personal', 'Read', 'Skip'], 0]);
  if (process.env.SHOT) {
    await p.click('.cal-row[data-key="k1"] .cal-t');
    await p.evaluate(() => window.scrollTo(0, 0));
    const dir = path.join(__dirname, '..', 'exports');
    fs.mkdirSync(dir, { recursive: true });
    const f = path.join(dir, 'calendar-page-' + new Date().toISOString().slice(0, 10) + '.png');
    await p.screenshot({ path: f, fullPage: true });
    console.log('screenshot: ' + f);
  }
  await p.click('#reviewList [data-rv="personal"]');
  await p.waitForTimeout(300);
  check('Personal sends the answer with the token', t.helperCalls[1], { path: '/calendar/review/answer', body: { token: 't', key: 'u-1', work: false } });
  check('the count goes down', await text(p, '#reviewBtn'), '1 calendar event to check');
  await p.click('#reviewList [data-rv="read"]');
  await p.waitForTimeout(300);
  check('Read sends the calendar\'s name', t.helperCalls[2], { path: '/calendar/review/answer', body: { token: 't', calendar: 'NYC - Casey', read: true } });
  check('nothing left to check', await text(p, '#reviewList'), 'Nothing left to check.');
  check('no page errors', t.errors, []);
  await t.ctx.close();
  }
  /* ---------- signed out: a sign-in card, and the lead stops saying Loading ---------- */
  if (part(1)) {
  {
    const so = await open(browser, { signedOut: true });
    check('signed out: the card asks to sign in, with a button', [await text(so.page, '#gate b'), await so.page.$$eval('#gateBtn', e => e.length)], ['Sign in to open the Calendar', 1]);
    check('signed out: the lead no longer says Loading', /Loading/.test(await text(so.page, '#lead')), false);
    check('signed out: no page errors', so.errors, []);
    await so.ctx.close();
  }
  }

  /* ---------- long lists: the newest feedback is kept, every page of a window is read ---------- */
  if (part(2)) {
  {
    const big = rowsFor(), base = big.calendar_events[0];
    for (let i = 0; i < 2100; i++) big.showing_feedback.push({ id: 'bulk' + i, event_key: 'k2', property_id: null, text: 'line ' + i, by_initials: 'MB', by_user: 'someone-else', created_at: iso(NOW - 200 * DAY + i * 6e4) });
    big.showing_feedback.push({ id: 'newest', event_key: 'k2', property_id: null, text: 'the newest line', by_initials: 'MB', by_user: 'someone-else', created_at: iso(NOW) });
    for (let i = 0; i < 1100; i++) big.calendar_events.push(Object.assign({}, base, { id: 'far' + i, event_key: 'far' + i, title: 'Far ' + i, property_id: null, notes_feedback: [], starts_at: iso(NOW + DAY + i * 4e6) }));   // 1100 dates inside the first window
    t = await open(browser, { members: OWNER, rows: big });
    p = t.page;
    await p.click('#mkt button[data-v=""]');
    await pressLater(p);   // the 1100 dates run about 51 days ahead
    const asked = big.__asked.filter(a => a[0] === 'calendar_events' && /starts_at=/.test(a[4]) && a[2] === '1000').map(a => a[3]);
    check('a window of more than a page is read a page at a time, offset 0 then 1000, until a short page', [asked[0], asked[1], asked.length], [0, 1000, 2]);
    check('the last event of the second page is drawn too', [await p.$$eval('.cal-row', r => r.length), await p.$$eval('.cal-row[data-key="far1099"]', r => r.length)], [1100 + 5, 1]);
    const fbAsked = big.__asked.filter(a => a[0] === 'showing_feedback' && /event_key=in/.test(a[4]));
    check('feedback is asked for by event key, newest first, 2000 at most, 50 events a request', [fbAsked.length > 1, fbAsked.every(a => a[1] === 'created_at.desc' && a[2] === '2000')], [true, true]);
    await p.click('.cal-row[data-key="k2"] .cal-t');
    const lines = await p.$$eval('.cal-row[data-key="k2"] .cal-fbt', e => e.map(x => x.textContent));
    check('with over 2000 lines the newest is kept, and the list still reads oldest first, newest last', [lines[lines.length - 1], lines.indexOf('line 2099') > -1, lines.indexOf('line 5') === -1], ['the newest line', true, true]);
    await t.ctx.close();
  }
  }

  /* ---------- the page reads only what it shows ---------- */
  if (part(3)) {
  {
    const far = rowsFor(), base = far.calendar_events[0];
    for (let i = 0; i < 5000; i++) far.calendar_events.push(Object.assign({}, base, { id: 'ff' + i, event_key: 'ff' + i, title: 'Far future ' + i, property_id: null, notes_feedback: [], starts_at: iso(NOW + (70 + i % 400) * DAY) }));
    far.calendar_events.push(Object.assign({}, base, { id: 'o100', event_key: 'o100', title: 'GK: Showing 100 days ago', property_id: null, notes_feedback: [], starts_at: et(-100, 13, 0) }));
    t = await open(browser, { members: OWNER, rows: far, delayEvents: 700 });
    p = t.page;
    const evReqs = () => far.__log.filter(x => x.table === 'calendar_events' && /starts_at=/.test(x.search));
    const win = r => { const b = new URLSearchParams(r.search).getAll('starts_at'); return { gte: b.find(x => /^gte\./.test(x)).slice(4), lt: b.find(x => /^lt\./.test(x)).slice(3) }; };
    check('first load: ONE events request, however many rows lie far ahead', evReqs().length, 1);
    const w0 = win(evReqs()[0]);
    check('the window runs from 36 hours ago to 61 days ahead (within 5 minutes)', [Math.abs(Date.parse(w0.gte) - (NOW - 36 * 3600e3)) < 300e3, Math.abs(Date.parse(w0.lt) - (NOW + 61 * DAY)) < 300e3], [true, true]);
    check('no row past the window was ever sent', far.__maxStart <= NOW + 62 * DAY, true);
    await p.click('#mkt button[data-v=""]');
    await pressLater(p, 10);
    check('none of the 5,000 far-future rows is drawn', await p.$$eval('.cal-row', rows => rows.filter(r => /Far future/.test(r.textContent)).length), 0);
    const jobsAt = far.__log.filter(x => x.table === 'properties')[0], devAt = far.__log.filter(x => x.table === 'dev_projects')[0];
    check('the jobs were asked for before the events answered (nothing waits on them)', [jobsAt.start < evReqs()[0].done, devAt.start < evReqs()[0].done], [true, true]);
    check('the jobs read takes no pitches and only the columns scope needs', [far.__log.filter(x => x.table === 'pitches').length, new URLSearchParams(jobsAt.search).get('select')], [0, 'id,slug,label,kind,market,stage,side,dev_project_id,asana_gid,unit:core->>unit,agent_ids:core->agentIds,suggested:core->suggestedAgentIds,asana_section:asana->>section,gone:asana->>gone']);
    // the earlier control: three presses, each asks only for its own slice, then it stops
    for (let i = 0; i < 3; i++) { await p.click('#earlier'); await p.waitForFunction(n => !document.querySelector('#earlier').disabled || document.querySelector('#earlier').hidden, null, i); await p.waitForTimeout(150); }
    const all = evReqs(), ws = all.map(win);
    check('earlier: three presses, three more requests, each one its own 30-day slice joined to the last',
      [all.length, ws[1].lt === ws[0].gte, ws[2].lt === ws[1].gte, ws[3].lt === ws[2].gte, Math.round((Date.parse(ws[1].lt) - Date.parse(ws[1].gte)) / DAY)], [4, true, true, true, 30]);
    check('earlier: the last slice ends about 3 months back (36 hours + 90 days)', Math.abs(Date.parse(ws[3].gte) - (NOW - 36 * 3600e3 - 90 * DAY)) < 300e3, true);
    check('earlier: after 3 months the button is gone and the page says why in plain words',
      [await p.$eval('#earlier', e => e.hidden), await text(p, '#pastDays .cal-none:last-child')], [true, 'That\'s as far back as the calendar goes (3 months).']);
    check('earlier: nothing older than the slices is drawn, and the 45-day-old one is', [await p.$$eval('#pastDays .cal-ttl', e => e.map(x => x.textContent)).then(x => [x.includes('GK: Showing 100 days ago'), x.includes('GK: Showing 45 days ago')])], [[false, true]]);
    check('no page errors', t.errors, []);
    await t.ctx.close();
  }
  }

  /* ---------- drawing 3,000 events is quick ---------- */
  if (part(4)) {
  {
    const many = rowsFor(), base = many.calendar_events[0];
    for (let i = 0; i < 3000; i++) many.calendar_events.push(Object.assign({}, base, { id: 'm' + i, event_key: 'm' + i, title: 'Many ' + i, property_id: i % 3 ? 'p1' : null, agent_ids: i % 2 ? ['katie-cook', 'john-gasdaska'] : ['james-huber'],
      kind: ['listing_showing', 'buyer_showing', 'open_house', 'other_work'][i % 4], notes_feedback: [], starts_at: iso(NOW + DAY + i * 1.5e6) }));
    for (let i = 0; i < 600; i++) many.showing_feedback.push({ id: 'mf' + i, event_key: 'm' + (i * 5), property_id: 'p1', text: 'line ' + i, by_initials: 'KC', by_user: 'x', created_at: iso(NOW - i * 6e4) });
    t = await open(browser, { members: OWNER, rows: many });
    p = t.page;
    await p.click('#mkt button[data-v=""]');
    await pressLater(p);   // the 3,000 dates run about 52 days ahead; the page opens on next week
    // the click runs paint() at once; the words.js watcher and the layout follow, so the time runs until a timer fires after them
    const ms = await p.evaluate(async () => {
      const out = [];
      for (const v of ['katie-cook', 'james-huber', 'john-gasdaska', '']) {
        const t0 = performance.now();
        const sel = document.getElementById('agent'); sel.value = v; sel.dispatchEvent(new Event('change'));
        const sync = performance.now() - t0;
        document.body.offsetHeight;   // layout too
        await new Promise(r => setTimeout(r, 0));
        out.push([sync, performance.now() - t0]);
      }
      return out;
    });
    console.log('  [sync paint, to settled] ms per redraw: ' + JSON.stringify(ms.map(x => x.map(Math.round))));
    check('3,000 events in the window all draw (the cancelled one does not)', await p.$$eval('.cal-row', r => r.length), 3005);
    check('a redraw of 3,000 events, settled, takes well under the limit', Math.max(...ms.map(x => x[1])) < DRAW_LIMIT_MS, true);
    await t.ctx.close();
  }
  }

  /* ---------- the review link: owner only, whatever else is paired ---------- */
  if (part(5)) {
  for (const role of ['admin', 'ops', 'marketing', 'team', 'shared']) {
    t = await open(browser, { members: as(role), rosterId: 'katie-cook' });
    check(role + ': no review link, and the helper is never asked for the list', [await t.page.$eval('#reviewBtn', e => e.hidden), t.helperCalls], [true, []]);
    await t.ctx.close();
  }
  t = await open(browser, { members: OWNER, paired: false });
  check('owner on an unpaired browser: no link', [await t.page.$eval('#reviewBtn', e => e.hidden), t.helperCalls], [true, []]);
  await t.ctx.close();
  t = await open(browser, { members: OWNER, reviewDenied: true });
  check('owner, helper refuses (403): no link', await t.page.$eval('#reviewBtn', e => e.hidden), true);
  await t.ctx.close();
  t = await open(browser, { members: OWNER, answerFails: true });
  await t.page.click('#reviewBtn');
  await t.page.click('#reviewList [data-rv="work"]');
  await t.page.waitForTimeout(300);
  check('a failed answer says so and keeps the item', [await text(t.page, '#reviewMsg'), await t.page.$$eval('#reviewList [data-rv]', e => e.length)], ['The answer could not be saved.', 4]);
  await t.ctx.close();
  }

  /* ---------- who sees which events (stage 8) ---------- */
  if (part(6)) {
  const JAMES = [{ name: 'James Huber', initials: 'JH', role: 'ops', market: 'NJ', markets: ['NJ', 'FL'] }];
  const scoped = async (members, tab) => {
    const x = await open(browser, { members, rows: scopedRows() });
    if (tab !== undefined && await x.page.$('#mkt button[data-v="' + tab + '"]')) await x.page.click('#mkt button[data-v="' + tab + '"]');
    await pressLater(x.page);   // the fixture runs 12 days ahead; the page opens on 7 to 13
    const r = { titles: await titles(x.page), tabs: await x.page.$$eval('#mkt button', bs => bs.map(b => [b.textContent, b.getAttribute('aria-pressed')])), mktHidden: await x.page.$eval('#mkt', e => e.hidden), mktDisplay: await x.page.$eval('#mkt', e => getComputedStyle(e).display),
      removed: await x.page.$eval('#removedCard', e => e.hidden), counts: await x.page.$$eval('.cal-row', rows => rows.map(r => r.getAttribute('data-key') + ':' + (r.querySelector('.cal-n').textContent || '0'))), errors: x.errors, page: x.page, ctx: x.ctx };
    return r;
  };
  s = await scoped(OWNER, '');
  check('owner, All: every state, closed deals too; an event tied to a deal that is not found is hidden', s.titles, ['s1', 's2', 's3', 's4', 's5', 's11', 's12', 's13', 's6', 's7', 's10']);   // showings and open houses, then Meetings (s6, s7, s10)
  check('owner: the market buttons are All, NYC, NJ, FL; the removed-date feedback shows', [s.tabs.map(x => x[0]), s.removed], [['All', 'NYC', 'NJ', 'FL'], false]);
  await s.ctx.close();
  s = await scoped(as('admin'), '');
  check('admin: the same as the owner', s.titles, ['s1', 's2', 's3', 's4', 's5', 's11', 's12', 's13', 's6', 's7', 's10']);
  await s.ctx.close();
  /* admin and marketing open on All, not on the market of their member row; the owner opens on his own */
  for (const role of ['admin', 'marketing']) {
    s = await scoped(as(role));
    check(role + ': opens on All (pressed), every state\'s dates show', [s.tabs, s.titles.length], [[['All', 'true'], ['NYC', 'false'], ['NJ', 'false'], ['FL', 'false']], 11]);
    await s.ctx.close();
  }
  s = await scoped(OWNER);
  check('owner: opens on his own market', [s.tabs.filter(x => x[1] === 'true').map(x => x[0]), s.titles.includes('s2')], [['NYC'], false]);
  await s.ctx.close();
  s = await scoped(as('team'));
  check('agent (NYC): only NYC events on live deals, plus the New York development unit; not the sold deal, not the Florida development\'s unit, no other state',
    s.titles, ['s1', 's5', 's12', 's6']);   // s12: the one-house development's house, in scope as the development; s11 (no stage) hidden
  check('agent: no market buttons (one state), none drawn; no removed-date section; feedback only on events that show', [s.tabs, s.mktHidden + ':' + s.mktDisplay, s.removed, s.counts], [[], 'true:none', true, ['s1:1', 's5:0', 's12:0', 's6:0']]);   // the computed display too: .seg sets display
  await s.ctx.close();
  s = await scoped(as('ops'));
  check('ops (NYC): the state\'s events, the sold deal\'s too; no development unit of another state', s.titles, ['s1', 's3', 's5', 's12', 's6']);
  check('ops (NYC): no market buttons, no removed-date section, the sold deal\'s feedback shows', [s.tabs, s.mktHidden + ':' + s.mktDisplay, s.removed, s.counts], [[], 'true:none', true, ['s1:1', 's3:1', 's5:0', 's12:0', 's6:0']]);
  await s.ctx.close();
  s = await scoped(JAMES);
  check('James (NJ and FL): both states, including the Florida development\'s unit; no NYC', s.titles, ['s2', 's4', 's13', 's7', 's10']);
  check('James: the buttons are Both, NJ, FL and he opens on Both; no removed-date section', [s.tabs, s.removed], [[['Both', 'true'], ['NJ', 'false'], ['FL', 'false']], true]);
  await s.page.click('#mkt button[data-v="FL"]');
  check('James: the FL button shows Florida alone', await titles(s.page), ['s4', 's13', 's10']);
  await s.ctx.close();
  /* a one-house development's house is the development's unit: its open house shows only where the house's own state is the person's (s13: Florida) */
  s = await scoped([{ name: 'Karl Brisard', initials: 'KB', role: 'ops', market: 'FL' }]);
  check('ops (FL): the Florida one-house development\'s open house shows; the New York one\'s does not', [s.titles.includes('s13'), s.titles.includes('s12')], [true, false]);
  await s.ctx.close();
  for (const role of ['team', 'ops']) {
    s = await scoped(as(role));
    check('NYC ' + role + ' does not see the Florida one-house development\'s open house', s.titles.includes('s13'), false);
    await s.ctx.close();
  }
  s = await scoped(as('shared'));
  check('shared sign-in: every state, live deals only (not the sold one)', s.titles, ['s1', 's2', 's4', 's5', 's12', 's13', 's6', 's7', 's10']);
  check('shared: no market buttons; the removed-date feedback shows (every-state view)', [s.tabs, s.mktHidden + ':' + s.mktDisplay, s.removed], [[], 'true:none', false]);
  await s.page.click('.cal-row[data-key="s1"] .cal-t');
  check('shared: an opened row has its feedback but no add box', [await s.page.$$eval('.cal-row[data-key="s1"] .cal-fbt', e => e.map(x => x.textContent)), await s.page.$$eval('[data-fbadd]', e => e.length)], [['On a live deal'], 0]);
  check('no page errors in any view', s.errors, []);
  await s.ctx.close();
  }

  /* ---------- who may add feedback ---------- */
  if (part(7)) {
  const boxes = async (members, rosterId, core, stage) => {
    const x = await open(browser, Object.assign({ members, rosterId }, core ? { rows: Object.assign(rowsFor(), { properties: rowsFor().properties.map(r => r.id === 'p1' ? Object.assign({}, r, { core }, stage ? { stage } : {}) : r) }) } : {}));
    for (const k of ['k1', 'k2', 'k4']) await x.page.click('.cal-row[data-key="' + k + '"] .cal-t').catch(() => {});
    const r = (await x.page.$$eval('.cal-row', rows => rows.filter(row => row.querySelector('[data-fbadd]')).map(row => row.getAttribute('data-key')))).sort();
    const rm = await x.page.$$eval('.cal-row [data-rm]', e => e.length);
    await x.ctx.close();
    return [r, rm];
  };
  check('owner: a box on every opened row', (await boxes(OWNER))[0], ['k1', 'k2', 'k4']);
  check('admin and ops: a box on every opened row', [(await boxes(as('admin')))[0], (await boxes(as('ops')))[0]], [['k1', 'k2', 'k4'], ['k1', 'k2', 'k4']]);
  check('a team member sees the box only on a showing she is an agent on, or whose deal she is on', (await boxes(as('team'), 'katie-cook'))[0], ['k1', 'k4']);
  check('a team member who is not on a showing\'s deal: no box on it', (await boxes(as('team'), 'john-gasdaska'))[0], ['k2', 'k4']);
  const said = (c, who) => boxes(as('team'), who || 'gary-kasparov', c).then(r => r[0]);
  check('an agent Asana names on the deal has the box while nobody is confirmed, and not once someone is; another name, or none, gives nothing',
    [await said({ suggestedAgentIds: ['gary-kasparov'] }), await said({ agentIds: [], suggestedAgentIds: ['gary-kasparov'] }), await said({ agentIds: ['katie-cook'], suggestedAgentIds: ['gary-kasparov'] }), await said({ suggestedAgentIds: ['john-gasdaska'] }), await said({})],
    [['k1', 'k4'], ['k1', 'k4'], [], [], []]);
  const named = { suggestedAgentIds: ['gary-kasparov'] };
  check('...only while the listing is open, and only for an agent', [(await boxes(as('team'), 'gary-kasparov', named, 'Accepted offer'))[0], (await boxes(as('team'), 'gary-kasparov', named, 'Off market'))[0], (await boxes(as('marketing'), 'gary-kasparov', named))[0]], [['k1', 'k4'], [], []]);
  check('a team member with no roster id: no box', (await boxes(as('team'), null))[0], []);
  check('marketing (not on it) and the shared sign-in: no box', [(await boxes(as('marketing'), null))[0], (await boxes(as('shared'), null))[0]], [[], []]);
  t = await open(browser, { members: as('team'), rosterId: 'john-gasdaska' });
  check('an agent with a showing of his own opens on his own', await t.page.$eval('#agent', s => s.value), 'john-gasdaska');
  await t.page.selectOption('#agent', '');
  await t.page.click('.cal-row[data-key="k2"] .cal-t');
  await t.page.click('.cal-row[data-key="k1"] .cal-t');
  check('Remove is the writer\'s own line only: f2 is his (u1), the line on k1 is somebody else\'s',
    [await t.page.$$eval('.cal-row[data-key="k2"] [data-rm]', e => e.length), await t.page.$$eval('.cal-row[data-key="k1"] [data-rm]', e => e.length)], [1, 0]);
  await t.ctx.close();
  t = await open(browser, { members: OWNER, addRefused: true });
  await t.page.click('.cal-row[data-key="k2"] .cal-t');
  await t.page.fill('.cal-row[data-key="k2"] [data-fbtext]', 'x');
  await t.page.click('.cal-row[data-key="k2"] [data-fbadd]');
  await t.page.waitForTimeout(300);
  check('a refused add says why, in plain words', await text(t.page, '.cal-row[data-key="k2"] .cal-msg'), 'Only the owner, admins, ops managers and the showing\'s agents can add feedback.');
  await t.page.fill('.cal-row[data-key="k2"] [data-fbtext]', 'x, again');
  check('a refused add: the reason goes once the words are changed', await text(t.page, '.cal-row[data-key="k2"] .cal-msg'), '');
  await t.ctx.close();
  }

  /* ---------- the page's two parts: showings and open houses, then Meetings ---------- */
  if (part(8)) {
  {
    t = await open(browser, { members: OWNER, rows: richRows() });
    p = t.page;
    check('the board runs in order: its heading, the showings and open houses, Show two more weeks, Meetings, Earlier, how to write a showing',
      await p.$$eval('#calBoard > *', els => els.flatMap(e => e.matches('.cal-end') ? [...e.children].map(x => x.id) : [e.id])), ['shows-h', 'days', 'later', 'meetBox', 'earlierBox', 'howBox']);
    check('the first part\'s heading', await text(p, '#shows-h'), 'Showings and open houses');
    check('the first part holds only showings, buyer-side showings and open houses, day by day', await inDays(p), ['R1 showing', 'R2 buyer showing', 'R3 open house', 'R4 showing']);
    check('rows in the first part keep their kind chip', await p.$$eval('#days .chip.made', els => els.map(e => e.textContent)), ['Showing', 'Buyer-side showing', 'Open house', 'Showing']);
    check('Meetings holds the other work dates, soonest first', await inMeet(p), ['M1 team call', 'M2 photographer', 'M3 broker call', 'M4 vendor']);
    check('Meetings is a details section, closed to begin with, whose summary says Meetings and how many',
      await p.$eval('#meetBox', e => [e.tagName, e.open, e.querySelector(':scope > summary').textContent.replace(/\s+/g, ' ').trim()]), ['DETAILS', false, 'Meetings (4)']);
    check('the count sits in #meetN as (4)', await text(p, '#meetN'), '(4)');
    check('closed Meetings shows no rows', await p.isVisible('#meetDays'), false);
    await p.click('#meetBox > summary');
    check('a click on Meetings opens it and shows the rows', [await p.$eval('#meetBox', e => e.open), await p.isVisible('#meetDays'), await p.isVisible('.cal-row[data-key="m1"]')], [true, true, true]);
    check('rows in Meetings carry no kind chip and no "Other work" label', [await p.$$eval('#meetDays .chip', e => e.length), /other work/i.test(await text(p, '#meetDays'))], [0, false]);
    await p.click('.cal-row[data-key="m1"] .cal-t');
    check('a meeting row opens to its feedback box like any other', [await p.$$eval('.cal-row[data-key="m1"] [data-fbadd]', e => e.length), await p.isVisible('.cal-row[data-key="m1"] .cal-more')], [1, true]);
    await p.click('#meetBox > summary');
    check('a second click closes Meetings again', await p.$eval('#meetBox', e => e.open), false);
    await p.click('#meetBox > summary');

    // cancelled dates
    check('a cancelled date is drawn nowhere: not in the showings, not in Meetings', await p.$$eval('.cal-row[data-key="c1"], .cal-row[data-key="c2"], .chip.stale', e => e.length), 0);
    check('a cancelled date does not count in Meetings', await text(p, '#meetN'), '(4)');
    check('a cancelled date\'s agent is not in the agent list', await p.$$eval('#agent option', os => os.map(o => o.textContent)), ['All agents', 'John Gasdaska', 'Karl Brisard', 'Katie Cook']);
    await p.click('#earlier');
    await p.waitForTimeout(300);
    check('Earlier draws its dates that stand, newest first, and not the cancelled one', await p.$$eval('#pastDays .cal-ttl', e => e.map(x => x.textContent)), ['E1 past meeting', 'E2 past showing']);
    check('after the earlier read, the cancelled date\'s agent is still not in the list', await p.$$eval('#agent option', os => os.map(o => o.textContent)), ['All agents', 'John Gasdaska', 'Karl Brisard', 'Katie Cook']);

    // the agent filter reaches both parts
    await p.selectOption('#agent', 'katie-cook');
    check('agent filter, Katie: her showings and open houses, and her meeting', [await inDays(p), await inMeet(p), await text(p, '#meetN')], [['R1 showing', 'R3 open house'], ['M1 team call'], '(1)']);
    await p.selectOption('#agent', 'john-gasdaska');
    check('agent filter, John: his showings and open houses, and his meeting', [await inDays(p), await inMeet(p), await text(p, '#meetN')], [['R2 buyer showing', 'R3 open house'], ['M2 photographer'], '(1)']);
    await p.selectOption('#agent', 'karl-brisard');
    check('agent filter, Karl (no meetings): Meetings is hidden', [await inDays(p), await p.$eval('#meetBox', e => e.hidden)], [['R4 showing'], true]);
    await p.selectOption('#agent', '');
    check('the filter cleared: Meetings is back, with its count', [await p.$eval('#meetBox', e => e.hidden), await text(p, '#meetN')], [false, '(4)']);

    // locations
    check('a Google Meet link reads Join on Google Meet: a link that opens a new tab, with the address in its title',
      await p.$eval('.cal-row[data-key="m1"] a.cal-loc.cal-join', a => [a.textContent, a.getAttribute('href'), a.getAttribute('target'), a.getAttribute('rel'), a.getAttribute('title')]),
      ['Join on Google Meet', 'https://meet.google.com/abc-defg-hij', '_blank', 'noopener', 'https://meet.google.com/abc-defg-hij']);
    check('a Zoom link on a showing reads Join on Zoom too', await text(p, '.cal-row[data-key="r2"] a.cal-loc.cal-join'), 'Join on Zoom');
    check('a plain address stays a plain span, as typed', await p.$eval('.cal-row[data-key="r1"] .cal-loc', e => [e.tagName, e.getAttribute('data-words'), e.textContent, e.classList.contains('cal-join')]), ['SPAN', 'raw', '100 Example, 4A', false]);
    check('a hostile location with markup stays inert text', [await p.$eval('.cal-row[data-key="m2"] .cal-loc', e => [e.tagName, e.getAttribute('data-words'), e.textContent]),
      await p.$$eval('.cal-row[data-key="m2"] .cal-meta img, .cal-row[data-key="m2"] .cal-what img', e => e.length), await p.evaluate(() => window.__xss || null)], [['SPAN', 'raw', '<img src=x onerror="window.__xss=2"> lobby'], 0, null]);
    check('a javascript: location is plain text, never a link', [await p.$$eval('.cal-row[data-key="m3"] a', e => e.length), await text(p, '.cal-row[data-key="m3"] .cal-loc')], [0, 'javascript:alert(1)']);
    check('a hostile https address is a safe link: its quote and brackets cannot break out of the attribute',
      [await p.$$eval('.cal-row[data-key="m4"] svg, .cal-row[data-key="m4"] img', e => e.length), await p.evaluate(() => window.__xss || null), await p.$eval('.cal-row[data-key="m4"] a.cal-join', a => [a.textContent, /["<>]/.test(a.getAttribute('href')), a.getAttribute('title')])],
      [0, null, ['Open link', false, 'https://x.example/"><svg/onload=window.__xss=3>']]);
    check('a Join link is a link and nothing else in the row changes: no stray anchors in a plain-address row', await p.$$eval('.cal-row[data-key="r1"] a:not(.cal-place)', e => e.length), 0);

    // later than next week
    check('dates later than next week are not drawn, and Show two more weeks is offered', [await titles(p).then(x => x.some(y => /L1|LM|L2/.test(y))), await p.$eval('#later', e => [e.hidden, e.textContent])], [false, [false, 'Show two more weeks, meetings too']]);
    await p.click('#later');
    check('one press adds 14 days: the showing and the meeting two weeks out appear, the one a month out does not, and the button stays',
      [await inDays(p), await inMeet(p), await text(p, '#meetN'), await p.$eval('#later', e => e.hidden)],
      [['R1 showing', 'R2 buyer showing', 'R3 open house', 'R4 showing', 'L1 showing in two weeks'], ['M1 team call', 'M2 photographer', 'M3 broker call', 'M4 vendor', 'LM meeting in two weeks'], '(5)', false]);
    await p.click('#later');
    check('a second press reaches the date a month out, and the button goes', [(await inDays(p)).slice(-1)[0], await p.$eval('#later', e => e.hidden)], ['L2 showing in a month', true]);
    check('no page errors', t.errors, []);
    await t.ctx.close();
  }
  }

  /* ---------- the lead line, the empty lines, "Show two more weeks" ---------- */
  if (part(9)) {
  {
    const lead = async events => { const x = await open(browser, { members: OWNER, rows: rowsWith(events) }); const r = [await text(x.page, '#lead'), await text(x.page, '#days')]; await x.ctx.close(); return r; };
    check('lead: showings and open houses today, and more this week (a meeting, a cancelled date and a date past the week are not counted)', (await lead([
      mk('a1', 0, { starts_at: et(0, 9, 0) }), mk('a2', 0, { kind: 'open_house', starts_at: et(0, 11, 0) }), mk('a3', 1), mk('a4', 2, { kind: 'buyer_showing' }), mk('a5', 6),
      mk('a6', 0, { kind: 'other_work' }), mk('a7', 0, { cancelled: true }), mk('a8', 8)]))[0], '2 showings and open houses today, and 3 more this week.');
    check('lead: one today alone', (await lead([mk('a1', 0)]))[0], '1 showing or open house today.');
    check('lead: one today and one more this week', (await lead([mk('a1', 0), mk('a2', 3)]))[0], '1 showing or open house today, and 1 more this week.');
    check('lead: none today, one this week', (await lead([mk('a1', 3)]))[0], 'None today, 1 showing or open house this week.');
    check('lead: none today, several this week', (await lead([mk('a1', 3), mk('a2', 4, { kind: 'open_house' })]))[0], 'None today, 2 showings and open houses this week.');
    const none = await lead([mk('a1', 0, { kind: 'other_work' }), mk('a2', 1, { cancelled: true }), mk('a3', 14)]);
    check('lead: nothing this week (only a meeting, a cancelled date, and a date past next week): the empty list says it, once', none[0], '');
    check('the empty line when the showings are all past next week', none[1].indexOf('No showings or open houses through next week.') === 0, true);
    let x = await open(browser, { members: OWNER, rows: rowsWith([mk('a1', 14), mk('a2', 15, { kind: 'other_work' })]) });
    check('only later dates: the empty line says through next week, and Show two more weeks is offered', [await text(x.page, '#days'), await x.page.$eval('#later', e => e.hidden)], ['No showings or open houses through next week.', false]);
    check('the button says it adds meetings too', await x.page.$eval('#later', e => e.textContent), 'Show two more weeks, meetings too');
    await x.page.click('#later');
    check('after one press the showing two weeks out is drawn and the button goes', [await inDays(x.page), await inMeet(x.page), await x.page.$eval('#later', e => e.hidden)], [['a1'], ['a2'], true]);
    await x.ctx.close();
    x = await open(browser, { members: OWNER, rows: rowsWith([mk('b1', 15, { kind: 'other_work' })]) });
    await x.page.click('#later');
    check('after one press with still no showings, the empty line names four weeks', [await text(x.page, '#days'), await text(x.page, '#meetN')], ['No showings or open houses in the next 4 weeks.', '(1)']);
    await x.ctx.close();
  }
  }

  /* ---------- a link is named by what it does ---------- */
  if (part(10)) {
  {
    t = await open(browser, { members: OWNER });
    const jl = v => t.page.evaluate(x => GVC_CAL.joinLabel(x), v);
    const lk = (href, label) => ({ href, label });
    check('joinLabel: Google Meet', await jl('https://meet.google.com/abc-defg-hij'), lk('https://meet.google.com/abc-defg-hij', 'Join on Google Meet'));
    check('joinLabel: Zoom, on a company subdomain', await jl('https://us02web.zoom.us/j/12345?pwd=x'), lk('https://us02web.zoom.us/j/12345?pwd=x', 'Join on Zoom'));
    check('joinLabel: Teams', await jl('https://teams.microsoft.com/l/meetup-join/19%3ameeting_abc/0'), lk('https://teams.microsoft.com/l/meetup-join/19%3ameeting_abc/0', 'Join on Teams'));
    check('joinLabel: another https site is Open link', await jl('https://example.com/room/1'), lk('https://example.com/room/1', 'Open link'));
    check('joinLabel: a link wrapped by the mail filter is named by the site inside it',
      await jl('https://protect-us.mimecast.com/s/AbC123?domain=zoom.us'), lk('https://protect-us.mimecast.com/s/AbC123?domain=zoom.us', 'Join on Zoom'));
    check('joinLabel: spaces around the address are ignored', await jl('  https://zoom.us/j/1  '), lk('https://zoom.us/j/1', 'Join on Zoom'));
    check('joinLabel: a wrapped link with no site inside is Open link', (await jl('https://protect-us.mimecast.com/s/AbC123')).label, 'Open link');
    check('joinLabel: a "domain" value on any other site does not rename it', (await jl('https://evil.example/?domain=zoom.us')).label, 'Open link');
    check('joinLabel: a look-alike host is not Zoom or Meet', [(await jl('https://zoom.us.evil.example/j/1')).label, (await jl('https://notzoom.us/j/1')).label, (await jl('https://meet.google.com.evil.example/x')).label], ['Open link', 'Open link', 'Open link']);
    check('joinLabel: http: is not a link', await jl('http://meet.google.com/abc'), null);
    check('joinLabel: javascript: is not a link', await jl('javascript:alert(1)'), null);
    check('joinLabel: text with spaces is not a link', await jl('Zoom: https://zoom.us/j/1 passcode 22'), null);
    check('joinLabel: an address followed by other words is not a link', await jl('https://zoom.us/j/1 passcode 22'), null);
    check('joinLabel: a street address is not a link', await jl('100 Example St, 4A'), null);
    check('joinLabel: empty, null and undefined are not links', [await jl(''), await jl(null), await jl(undefined)], [null, null, null]);
    await t.ctx.close();
  }
  }

  /* ---------- the first read: a skeleton in place of the rows ---------- */
  if (part(11)) {
  {
    t = await open(browser, { members: OWNER, delayEvents: 900, early: true });
    p = t.page;
    await p.waitForSelector('#days .skel', { timeout: 5000 });
    check('while the rows are read: the board shows with a skeleton in the days, marked busy, and the lead is empty',
      await p.evaluate(() => [document.getElementById('board').hidden, document.getElementById('gate').hidden, document.getElementById('days').getAttribute('aria-busy'), document.querySelectorAll('#days .skel .skel-row').length > 0,
        document.querySelectorAll('#days .cal-row').length, document.getElementById('lead').textContent]), [false, true, 'true', true, 0, '']);
    await p.waitForSelector('#days .cal-row', { timeout: 8000 });
    check('then the rows replace the skeleton, which is no longer marked busy, and the lead has its words',
      await p.evaluate(() => [document.querySelectorAll('#days .skel').length, document.getElementById('days').getAttribute('aria-busy'), document.getElementById('lead').textContent.length > 0]), [0, null, true]);
    check('no page errors while it loads', t.errors, []);
    await t.ctx.close();
  }
  }

  /* ---------- gates, phone, the tour ---------- */
  if (part(12)) {
  t = await open(browser, { members: [] });
  check('not on the team list: the plain gate, no board', [await text(t.page, '#gate'), await t.page.$eval('#board', e => e.hidden)], ['Not on the team list' + 'This Google account isn\'t on the GVC team list. Press your name or initials, choose Sign out, then use your GVC account, or ask Matt to add you.', true]);
  await t.ctx.close();
  for (const status of [400, 404, 503]) {
    t = await open(browser, { members: OWNER, eventsFail: status });
    await t.page.waitForSelector('#reloadBtn', { timeout: 15000 }).catch(() => {});   // a passing fault is tried again first
    check('the database says ' + status + ': the calendar says it couldn\'t load, with a reload link, and never the database\'s words',
      [await text(t.page, '#gate'), await t.page.$eval('#reloadBtn', a => a.getAttribute('href')).catch(() => null) !== null, await t.page.$eval('#board', e => e.hidden)],
      ['The calendar couldn\'t loadNothing is lost. If it keeps happening, tell Matt. Reload the page', true, true]);
    await t.ctx.close();
  }
  t = await open(browser, { members: OWNER, rows: Object.assign(rowsFor(), { showing_feedback: [] }) });
  check('no removed feedback: the section is hidden', await t.page.$eval('#removedCard', e => e.hidden), true);
  await t.ctx.close();

  const phoneRows = richRows();
  phoneRows.calendar_events.push(mk('m5', 2, { title: 'M5 ' + 'x'.repeat(90), kind: 'other_work', location: 'y'.repeat(120) }), mk('m6', 2, { title: 'M6 link', kind: 'other_work', location: 'https://us02web.zoom.us/j/' + '1'.repeat(80) + '?pwd=' + 'z'.repeat(80) }));
  phoneRows.calendar_events.push(mk('c9', 1, { title: 'C9 called off', kind: 'listing_showing', cancelled: true }));
  /* 75 and 76 end 20 and 21 days out: past the first two weeks and inside the next two on every day of the week (the grid starts on Sunday) */
  const ends = (id, stage, o) => Object.assign({ id, slug: id, label: id + ' Example St', kind: 'rental', market: 'NYC', stage, de: { cover: 'https://example.com/x.jpg' }, core: { agentIds: ['katie-cook'] }, milestones: { exclusiveExpiresOn: { on: et(3, 12, 0).slice(0, 10), planned: true } } }, o);
  phoneRows.properties = phoneRows.properties.concat([ends('71', 'Live'), ends('72', 'Rented'), ends('73', 'Archived'), ends('74', 'Live', { side: 'buy' }),
    ends('75', 'Live', { core: { agentIds: ['james-huber'] }, milestones: { exclusiveExpiresOn: { on: et(20, 12, 0).slice(0, 10), planned: true } } }),
    ends('76', 'Live', { core: { suggestedAgentIds: ['james-huber'] }, milestones: { exclusiveExpiresOn: { on: et(21, 12, 0).slice(0, 10), planned: true } } })]);
  t = await open(browser, { members: OWNER, phone: true, rows: phoneRows });
  p = t.page;
  check('375 px: two weeks of days from this week\'s Sunday, the past ones can\'t be tapped, and today is marked once', await p.$$eval('#cw button', bs => [bs.length, new Date(bs[0].dataset.day + 'T00:00:00Z').getUTCDay(), bs.filter(b => b.classList.contains('now')).length, bs.slice(0, bs.findIndex(b => b.classList.contains('now'))).every(b => b.disabled)]), [14, 0, 1, true]);
  check('375 px: an exclusive\'s last day is on the list for an open listing, never for a finished one, an archived one or a purchase', await p.$$eval('.cal-row.end .cp > span > b', e => e.map(x => x.textContent)), ['71 Example St']);
  const dated = () => p.$$eval('.cal-row.end', e => e.map(x => [x.querySelector('.cp > span > b').textContent, x.querySelectorAll('.cp img, .cp .face').length > 0]));
  await p.selectOption('#agent', 'katie-cook');
  check('375 px: an agent\'s own listing dates stay when only their work is shown, with their face', [(await dated()).map(x => x[0]), await p.$$eval('.cal-row.end .cp', e => e[0].children.length)], [['71 Example St'], 3]);
  await p.selectOption('#agent', 'james-huber');
  check('375 px: a listing date past the two weeks is one press away', [(await dated()).length, await p.isVisible('#later')], [0, true]);
  await p.click('#later'); check('375 px: and it is there after the press, with one whose agent Asana only suggests, as on the Overview, faces and all', [(await dated()).map(x => x[0]), await p.$$eval('.cal-row.end .cp', e => e.map(x => x.children.length))], [['75 Example St', '76 Example St'], [3, 3]]);
  await p.selectOption('#agent', '');
  check('375 px: a showing called off is not drawn, as on a computer', await p.$$eval('.cal-row[data-key="c9"]', e => e.length), 0);
  if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + '/calendar-375-top.png', fullPage: true });
  check('375 px: how to write a showing is folded away under the list', [await p.isVisible('#howBox > summary'), await p.isVisible('#showHow')], [true, false]);
  await p.click('#howBox > summary');
  { const SN = require('../assets/js/showing-name.js');
    check('how to write a showing: the examples with their Location, then every rule, the same words as "How we name and file"', [await p.$$eval('.cal-how-ex', e => e.map(x => [...x.children].map(c => c.textContent))), await p.$$eval('.cal-how-r li', e => e.map(x => x.textContent))], [SN.EXAMPLES.map(e => [e.name, 'Location: ' + e.where]), SN.RULES]); }
  if (process.env.SHOTS) { await p.locator('#howBox').screenshot({ path: process.env.SHOTS + '/calendar-how-375.png' }); const was = p.viewportSize(); await p.setViewportSize({ width: 1280, height: 900 }); await p.screenshot({ path: process.env.SHOTS + '/calendar-how-1280.png', fullPage: true }); await p.setViewportSize(was); }
  await p.click('#meetBox > summary');
  await p.click('.cal-row[data-key="m5"] [data-tog]');
  check('375 px, Meetings open: no sideways scroll, nothing wider than the screen', await p.evaluate(() => {
    const W = document.documentElement.clientWidth, out = [];
    document.querySelectorAll('body *').forEach(e => { const r = e.getBoundingClientRect(); if (r.width && (r.right > W + 0.5 || r.left < -0.5) && !e.closest('.seg')) out.push(e.tagName + '.' + e.className); });
    return [document.documentElement.scrollWidth <= 376, out];
  }), [true, []]);
  check('375 px: a row is its photo or sign, its name with the kind and time under it, then the faces, none over another', await p.$$eval('.cal-row .cp', rs => rs.filter(r => r.getClientRects().length).map(r => { const x = [...r.children].map(e => e.getBoundingClientRect()); return x.length >= 2 && x.every((b, i) => !i || b.left >= x[i - 1].right - 1); }).reduce((a, b) => [a[0] + 1, a[1] && b], [0, true])).then(r => [r[0] > 3, r[1]]), [true, true]);
  if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + '/calendar-375.png' });
  check('375 px: four tabs and More along the bottom, Calendar current', await p.$$eval('.nav a', as => { const on = as.filter(a => a.getClientRects().length); return [on.map(a => a.title), on.filter(a => a.getAttribute('aria-current') === 'page').map(a => a.title)]; }), [['Overview', 'Resell', 'New Dev', 'Calendar', 'More'], ['Calendar']]);
  check('375 px: Meetings is open, with its rows', [await p.$eval('#meetBox', e => e.open), await p.isVisible('.cal-row[data-key="m6"]')], [true, true]);
  check('375 px: the touch targets are 40 px or more (filters, Meetings, both Show buttons, feedback count, titles and links)',
    await p.$$eval('#agent, #mktPick, #cw button, #meetBox > summary, #later, #earlier, .cal-row .cp, a.cal-loc, a.cal-place', els => els.filter(e => e.getClientRects().length && e.getBoundingClientRect().height < 39.5).map(e => e.id || e.tagName + '.' + e.className)), []);
  check('no em or en dash shown', (await p.evaluate(() => document.body.innerText)).match(/[–—]/g), null);
  await t.ctx.close();

  // a page opened wide, then made narrow, and turned with feedback half typed
  t = await open(browser, { members: OWNER, rows: phoneRows }); p = t.page;
  await p.setViewportSize({ width: 390, height: 844 }); await p.waitForSelector('.cal-row.end');
  check('a page opened wide and made narrow reads the listing dates and photos it left out', await p.$$eval('.cal-row.end .cp > span > b', e => e.map(x => x.textContent)), ['71 Example St']);
  await p.evaluate(() => { document.querySelector('#days .cal-row[data-key] [data-tog]').click(); });
  await p.fill('#days [data-fbtext]', 'half typed'); await p.setViewportSize({ width: 844, height: 390 }); await p.waitForSelector('#days .cal-dh');
  check('the phone turned sideways: the feedback half typed is still there, with the cursor in it', await p.evaluate(() => [document.querySelector('#days [data-fbtext]').value, document.activeElement.hasAttribute('data-fbtext')]), ['half typed', true]);
  await t.ctx.close();

  t = await open(browser, { members: OWNER });
  check('the Overview tour has a calendar step that finds its tab', await t.page.evaluate(() => {
    return new Promise(res => {
      const s = document.createElement('script'); s.src = '../../assets/js/walkthrough.js';
      s.onload = () => { const st = GVC_WALK.STEPS.overview.filter(x => x.id === 'calendar')[0]; res([!!st, st && !!document.querySelector(st.target), GVC_WALK.VERSION]); };
      document.head.appendChild(s);
    });
  }), [true, true, 8]);   // walkthrough.js VERSION (new developments bumped it)
  await t.ctx.close();
  }

  if (process.env.PART_TIMES) console.log('  part ' + partNow + ': ' + ((Date.now() - partAt) / 1000).toFixed(1) + 's');
  await browser.close();
  if (failures.length) {
    console.log(pass + ' passed, ' + failures.length + ' failed\n');
    failures.forEach(f => console.log('  FAIL ' + f));
    process.exit(1);
  }
  console.log(pass + ' passed');
})().catch(e => { console.log('  FAIL ' + (e.stack || e)); process.exit(1); });
