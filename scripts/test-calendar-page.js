/* ============================================================
   Browser tests for the Calendar page (stage 10, Task 7): /workspace/calendar/.
   Supabase and the desktop helper are mocked by request interception (made-up events, agents
   and feedback; nothing real, nothing sent to Google). Run with the site served:

     python -m http.server 8080          (from the repo root)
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
  const page = await ctx.newPage();
  const errors = [], adds = [], removes = [], helperCalls = [], T = opts.rows || rowsFor();
  page.on('pageerror', e => errors.push(e.message));
  if (!opts.signedOut) await page.addInitScript(() => localStorage.setItem('gvc.props.session', JSON.stringify({ access_token: 't', refresh_token: 'r', expires_at: Date.now() + 1e8 })));
  await page.addInitScript(() => localStorage.setItem('gvc.collapse.all', 'open'));
  await page.addInitScript(() => { try { localStorage.setItem('gvc.helper.pair', 'abc'); } catch (e) { /* nothing */ } });
  await page.route('**/rest/v1/**', async r => {
    const req = r.request(), u = new URL(req.url()), table = u.pathname.split('/').pop(), m = req.method();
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
    if (table === 'properties' && /core->agentIds/.test(u.search)) rows = rows.map(x => { const o = Object.assign({}, x, { agent_ids: (x.core || {}).agentIds || null }); delete o.core; return o; });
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
  await page.goto(BASE + (opts.path || '/workspace/calendar/'), { waitUntil: 'networkidle' });
  await page.waitForTimeout(300);
  return { page, errors, adds, removes, helperCalls, ctx, T };
}

const text = (page, sel) => page.$eval(sel, e => e.textContent.replace(/\s+/g, ' ').trim()).catch(() => null);
const titles = page => page.$$eval('.cal-row .cal-ttl', els => els.map(e => e.textContent));
const OWNER = [{ name: 'Matt Bloomfield', initials: 'MB', role: 'owner', market: 'NYC' }];
const as = (role, extra) => [Object.assign({ name: 'Test ' + role, initials: 'TS', role, market: 'NYC' }, extra || {})];

(async () => {
  const browser = await chromium.launch();
  let t, p;

  /* ---------- the page, as the owner ---------- */
  t = await open(browser, { members: OWNER });
  p = t.page;
  check('the nav: Calendar sits between New Dev and the Cheat Sheet, with its icon, and is current',
    await p.$$eval('.nav a', as => as.map(a => [a.textContent.trim(), a.getAttribute('aria-current'), a.querySelector('i').className])),
    [['Overview', null, 'ph ph-squares-four'], ['Resell', null, 'ph ph-house-line'], ['New Dev', null, 'ph ph-buildings'], ['Calendar', 'page', 'ph ph-calendar-blank'],
      ['Cheat Sheet', null, 'ph ph-clipboard-text'], ['Errors', null, 'ph ph-warning-circle'], ['Tools', null, 'ph ph-wrench']]);
  check('market tabs come from the markets list, and start on the member\'s own market',
    await p.$$eval('#mkt button', bs => bs.map(b => [b.textContent, b.getAttribute('aria-pressed')])), [['All', 'false'], ['NYC', 'true'], ['NJ', 'false'], ['FL', 'false']]);
  check('NYC tab: the NYC dates ahead, soonest first, and no earlier ones',
    await titles(p), ['JG - Showing Client: Smith', 'KC - Showing - 100 Example St 4A [DE - John]', 'Open house - 100 Example St', 'Hostile <img src=x onerror="window.__xss=1"> title']);
  check('times are in Eastern, with the zone', await p.$$eval('.cal-time', els => els.map(e => e.textContent)), ['11:00 AM ET', '2:30 PM ET', 'All day', '10:00 AM ET']);
  check('days are headings in the market\'s zone, one per day', await p.$$eval('.cal-day h3', els => els.length), 3);
  check('a title is shown exactly as written, [DE - John] and all; a stored line the same',
    [await text(p, '.cal-row[data-key="k1"] .cal-ttl'), await text(p, '.cal-row[data-key="k1"] .cal-loc')], ['KC - Showing - 100 Example St 4A [DE - John]', '100 Example, 4A']);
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
  await p.click('#mkt button[data-v=""]');
  check('All tab adds the NJ dates (cancelled one struck through and named)', await titles(p).then(x => x.length), 6);
  check('cancelled: the row says so and the title is struck through',
    [await text(p, '.cal-row[data-key="k3"] .chip.stale'), await p.$eval('.cal-row[data-key="k3"] .cal-ttl', e => getComputedStyle(e).textDecorationLine)], ['Cancelled', 'line-through']);
  await p.click('.cal-row[data-key="k3"] .cal-t');
  check('cancelled: no add-feedback box, even for the owner', await p.$$eval('.cal-row[data-key="k3"] [data-fbadd]', e => e.length), 0);
  await p.selectOption('#agent', 'james-huber');
  check('agent filter: only James\'s', await titles(p), ['CANCELLED - 5 Shore Rd - Showing']);
  check('the agent list holds only people with events, by name', await p.$$eval('#agent option', os => os.map(o => o.textContent)),
    ['All agents', 'James Huber', 'John Gasdaska', 'Katie Cook']);
  await p.selectOption('#agent', '');
  await p.click('#kind button[data-v="open"]');
  check('kind filter: open houses', await titles(p), ['Open house - 100 Example St']);
  await p.click('#kind button[data-v="other"]');
  check('kind filter: other work', await titles(p), ['Photographer at 5 Shore Rd']);
  await p.click('#kind button[data-v="showing"]');
  check('kind filter: showings include buyer-side ones', (await titles(p)).length, 4);
  await p.click('#kind button[data-v=""]');
  await p.click('#mkt button[data-v="FL"]');
  check('nothing in a view: the plain empty line', await text(p, '#days'), 'No dates in this view.');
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

  // opening a row: the calendar's note, the workspace line, the add box
  await p.click('.cal-row[data-key="k1"] .cal-t');
  check('a row opens to its feedback, the calendar\'s note marked',
    await p.$$eval('.cal-row[data-key="k1"] .cal-fl li', els => els.map(e => e.textContent.replace(/\s+/g, ' ').trim())),
    ['Liked the light; wants a second look.From the calendar · ' + new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric' }).format(NOW - DAY),
      'Buyer wants the floorplan. [DE says helper]KC · ' + new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric' }).format(NOW - 3600e3) + ' Remove']);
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
  check('lines past 90 days, and ones kept with their deal, are not in it', await text(p, '#removedCard'), 'Removed from the calendarFeedback on dates that are no longer on the calendar, from the last 90 days. Feedback on a removed date [DE - John]JG · ' + new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric' }).format(NOW - 5 * DAY));

  // Matt's list
  check('owner on a paired computer: the review link counts the events and the new calendars', await text(p, '#reviewBtn'), '2 calendar events to check');
  check('the helper was asked with the page\'s sign-in token, and only it', t.helperCalls, [{ path: '/calendar/review', body: { token: 't' } }]);
  check('accessToken() hands back the session\'s token', await p.evaluate(() => GVC_PROPS.accessToken()), 't');
  await p.click('#reviewBtn');
  check('the list: the title as written (inert), its calendar, and the buttons',
    [await text(p, '#reviewList li:nth-child(1) .cal-ttl'), await p.$$eval('#reviewList [data-rv]', e => e.map(b => b.textContent)), await p.$$eval('#reviewList b', e => e.length)],
    ['Lunch with <b>Sam</b> [DE]', ['Work', 'Personal', 'Read', 'Skip'], 0]);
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
  /* ---------- signed out: a sign-in card, and the lead stops saying Loading ---------- */
  {
    const so = await open(browser, { signedOut: true });
    check('signed out: the card asks to sign in, with a button', [await text(so.page, '#gate b'), await so.page.$$eval('#gateBtn', e => e.length)], ['Sign in to open the Calendar', 1]);
    check('signed out: the lead no longer says Loading', /Loading/.test(await text(so.page, '#lead')), false);
    check('signed out: no page errors', so.errors, []);
    await so.ctx.close();
  }

  /* ---------- long lists: the newest feedback is kept, every page of a window is read ---------- */
  {
    const big = rowsFor(), base = big.calendar_events[0];
    for (let i = 0; i < 2100; i++) big.showing_feedback.push({ id: 'bulk' + i, event_key: 'k2', property_id: null, text: 'line ' + i, by_initials: 'MB', by_user: 'someone-else', created_at: iso(NOW - 200 * DAY + i * 6e4) });
    big.showing_feedback.push({ id: 'newest', event_key: 'k2', property_id: null, text: 'the newest line', by_initials: 'MB', by_user: 'someone-else', created_at: iso(NOW) });
    for (let i = 0; i < 1100; i++) big.calendar_events.push(Object.assign({}, base, { id: 'far' + i, event_key: 'far' + i, title: 'Far ' + i, property_id: null, notes_feedback: [], starts_at: iso(NOW + DAY + i * 4e6) }));   // 1100 dates inside the first window
    t = await open(browser, { members: OWNER, rows: big });
    p = t.page;
    await p.click('#mkt button[data-v=""]');
    const asked = big.__asked.filter(a => a[0] === 'calendar_events' && /starts_at=/.test(a[4]) && a[2] === '1000').map(a => a[3]);
    check('a window of more than a page is read a page at a time, offset 0 then 1000, until a short page', [asked[0], asked[1], asked.length], [0, 1000, 2]);
    check('the last event of the second page is drawn too', [await p.$$eval('.cal-row', r => r.length), await p.$$eval('.cal-row[data-key="far1099"]', r => r.length)], [1100 + 6 - 0, 1]);
    const fbAsked = big.__asked.filter(a => a[0] === 'showing_feedback' && /event_key=in/.test(a[4]));
    check('feedback is asked for by event key, newest first, 2000 at most, 50 events a request', [fbAsked.length > 1, fbAsked.every(a => a[1] === 'created_at.desc' && a[2] === '2000')], [true, true]);
    await p.click('.cal-row[data-key="k2"] .cal-t');
    const lines = await p.$$eval('.cal-row[data-key="k2"] .cal-fbt', e => e.map(x => x.textContent));
    check('with over 2000 lines the newest is kept, and the list still reads oldest first, newest last', [lines[lines.length - 1], lines.indexOf('line 2099') > -1, lines.indexOf('line 5') === -1], ['the newest line', true, true]);
    await t.ctx.close();
  }

  /* ---------- the page reads only what it shows ---------- */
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
    check('none of the 5,000 far-future rows is drawn', await p.$$eval('.cal-row', rows => rows.filter(r => /Far future/.test(r.textContent)).length), 0);
    const jobsAt = far.__log.filter(x => x.table === 'properties')[0], devAt = far.__log.filter(x => x.table === 'dev_projects')[0];
    check('the jobs were asked for before the events answered (nothing waits on them)', [jobsAt.start < evReqs()[0].done, devAt.start < evReqs()[0].done], [true, true]);
    check('the jobs read takes no pitches and only the columns scope needs', [far.__log.filter(x => x.table === 'pitches').length, /select=id,slug,label,kind,market,stage,dev_project_id,agent_ids:core->agentIds/.test(decodeURIComponent(jobsAt.search))], [0, true]);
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

  /* ---------- drawing 3,000 events is quick ---------- */
  {
    const many = rowsFor(), base = many.calendar_events[0];
    for (let i = 0; i < 3000; i++) many.calendar_events.push(Object.assign({}, base, { id: 'm' + i, event_key: 'm' + i, title: 'Many ' + i, property_id: i % 3 ? 'p1' : null, agent_ids: i % 2 ? ['katie-cook', 'john-gasdaska'] : ['james-huber'],
      kind: ['listing_showing', 'buyer_showing', 'open_house', 'other_work'][i % 4], notes_feedback: [], starts_at: iso(NOW + DAY + i * 1.5e6) }));
    for (let i = 0; i < 600; i++) many.showing_feedback.push({ id: 'mf' + i, event_key: 'm' + (i * 5), property_id: 'p1', text: 'line ' + i, by_initials: 'KC', by_user: 'x', created_at: iso(NOW - i * 6e4) });
    t = await open(browser, { members: OWNER, rows: many });
    p = t.page;
    await p.click('#mkt button[data-v=""]');
    // the click runs paint() at once; the words.js watcher and the layout follow, so the time runs until a timer fires after them
    const ms = await p.evaluate(async () => {
      const out = [];
      for (const v of ['showing', 'open', 'other', '']) {
        const t0 = performance.now();
        document.querySelector('#kind button[data-v="' + v + '"]').click();
        const sync = performance.now() - t0;
        document.body.offsetHeight;   // layout too
        await new Promise(r => setTimeout(r, 0));
        out.push([sync, performance.now() - t0]);
      }
      return out;
    });
    console.log('  [sync paint, to settled] ms per redraw: ' + JSON.stringify(ms.map(x => x.map(Math.round))));
    check('3,000 events in the window all draw', await p.$$eval('.cal-row', r => r.length), 3006);
    check('a redraw of 3,000 events, settled, takes well under the limit', Math.max(...ms.map(x => x[1])) < DRAW_LIMIT_MS, true);
    await t.ctx.close();
  }

  /* ---------- the review link: owner only, whatever else is paired ---------- */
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

  /* ---------- who sees which events (stage 8) ---------- */
  const JAMES = [{ name: 'James Huber', initials: 'JH', role: 'ops', market: 'NJ', markets: ['NJ', 'FL'] }];
  const scoped = async (members, tab) => {
    const x = await open(browser, { members, rows: scopedRows() });
    if (tab !== undefined && await x.page.$('#mkt button[data-v="' + tab + '"]')) await x.page.click('#mkt button[data-v="' + tab + '"]');
    const r = { titles: await titles(x.page), tabs: await x.page.$$eval('#mkt button', bs => bs.map(b => [b.textContent, b.getAttribute('aria-pressed')])), mktHidden: await x.page.$eval('#mkt', e => e.hidden), mktDisplay: await x.page.$eval('#mkt', e => getComputedStyle(e).display),
      removed: await x.page.$eval('#removedCard', e => e.hidden), counts: await x.page.$$eval('.cal-row', rows => rows.map(r => r.getAttribute('data-key') + ':' + (r.querySelector('.cal-n').textContent || '0'))), errors: x.errors, page: x.page, ctx: x.ctx };
    return r;
  };
  let s = await scoped(OWNER, '');
  check('owner, All: every state, closed deals too; an event tied to a deal that is not found is hidden', s.titles, ['s1', 's2', 's3', 's4', 's5', 's6', 's7', 's10', 's11', 's12', 's13']);
  check('owner: the market buttons are All, NYC, NJ, FL; the removed-date feedback shows', [s.tabs.map(x => x[0]), s.removed], [['All', 'NYC', 'NJ', 'FL'], false]);
  await s.ctx.close();
  s = await scoped(as('admin'), '');
  check('admin: the same as the owner', s.titles, ['s1', 's2', 's3', 's4', 's5', 's6', 's7', 's10', 's11', 's12', 's13']);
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
    s.titles, ['s1', 's5', 's6', 's12']);   // s12: the one-house development's house, in scope as the development; s11 (no stage) hidden
  check('agent: no market buttons (one state), none drawn; no removed-date section; feedback only on events that show', [s.tabs, s.mktHidden + ':' + s.mktDisplay, s.removed, s.counts], [[], 'true:none', true, ['s1:1', 's5:0', 's6:0', 's12:0']]);   // the computed display too: .seg sets display
  await s.ctx.close();
  s = await scoped(as('ops'));
  check('ops (NYC): the state\'s events, the sold deal\'s too; no development unit of another state', s.titles, ['s1', 's3', 's5', 's6', 's12']);
  check('ops (NYC): no market buttons, no removed-date section, the sold deal\'s feedback shows', [s.tabs, s.mktHidden + ':' + s.mktDisplay, s.removed, s.counts], [[], 'true:none', true, ['s1:1', 's3:1', 's5:0', 's6:0', 's12:0']]);
  await s.ctx.close();
  s = await scoped(JAMES);
  check('James (NJ and FL): both states, including the Florida development\'s unit; no NYC', s.titles, ['s2', 's4', 's7', 's10', 's13']);
  check('James: the buttons are Both, NJ, FL and he opens on Both; no removed-date section', [s.tabs, s.removed], [[['Both', 'true'], ['NJ', 'false'], ['FL', 'false']], true]);
  await s.page.click('#mkt button[data-v="FL"]');
  check('James: the FL button shows Florida alone', await titles(s.page), ['s4', 's10', 's13']);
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
  check('shared sign-in: every state, live deals only (not the sold one)', s.titles, ['s1', 's2', 's4', 's5', 's6', 's7', 's10', 's12', 's13']);
  check('shared: no market buttons; the removed-date feedback shows (every-state view)', [s.tabs, s.mktHidden + ':' + s.mktDisplay, s.removed], [[], 'true:none', false]);
  await s.page.click('.cal-row[data-key="s1"] .cal-t');
  check('shared: an opened row has its feedback but no add box', [await s.page.$$eval('.cal-row[data-key="s1"] .cal-fbt', e => e.map(x => x.textContent)), await s.page.$$eval('[data-fbadd]', e => e.length)], [['On a live deal'], 0]);
  check('no page errors in any view', s.errors, []);
  await s.ctx.close();

  /* ---------- who may add feedback ---------- */
  const boxes = async (members, rosterId) => {
    const x = await open(browser, { members, rosterId });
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
  check('a team member with no roster id: no box', (await boxes(as('team'), null))[0], []);
  check('marketing (not on it) and the shared sign-in: no box', [(await boxes(as('marketing'), null))[0], (await boxes(as('shared'), null))[0]], [[], []]);
  t = await open(browser, { members: as('team'), rosterId: 'john-gasdaska' });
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
  await t.ctx.close();

  /* ---------- gates, phone, the tour ---------- */
  t = await open(browser, { members: [] });
  check('not on the team list: the plain gate, no board', [await text(t.page, '#gate'), await t.page.$eval('#board', e => e.hidden)], ['Not on the team list' + 'Your account isn\'t on the GVC team list yet. Ask Matt to add you.', true]);
  await t.ctx.close();
  t = await open(browser, { members: OWNER, rows: Object.assign(rowsFor(), { showing_feedback: [] }) });
  check('no removed feedback: the section is hidden', await t.page.$eval('#removedCard', e => e.hidden), true);
  await t.ctx.close();

  t = await open(browser, { members: OWNER, phone: true });
  p = t.page;
  check('375 px: no sideways scroll, nothing wider than the screen', await p.evaluate(() => {
    const W = document.documentElement.clientWidth, out = [];
    document.querySelectorAll('body *').forEach(e => { const r = e.getBoundingClientRect(); if (r.width && (r.right > W + 0.5 || r.left < -0.5) && !e.closest('.seg')) out.push(e.tagName + '.' + e.className); });
    return [document.documentElement.scrollWidth <= 376, out];
  }), [true, []]);
  check('375 px: seven tabs along the bottom, Calendar current', await p.$$eval('.nav a', as => [as.length, as.filter(a => a.getAttribute('aria-current') === 'page').map(a => a.textContent.trim())]), [7, ['Calendar']]);
  check('375 px: the touch targets are 40 px or more (filters, feedback count)', await p.$$eval('#agent, #kind button, #mkt button, .cal-n', els => els.every(e => e.getBoundingClientRect().height >= 39.5)), true);
  check('no em or en dash shown', (await p.evaluate(() => document.body.innerText)).match(/[–—]/g), null);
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

  await browser.close();
  if (failures.length) {
    console.log(pass + ' passed, ' + failures.length + ' failed\n');
    failures.forEach(f => console.log('  FAIL ' + f));
    process.exit(1);
  }
  console.log(pass + ' passed');
})().catch(e => { console.log('  FAIL ' + (e.stack || e)); process.exit(1); });
