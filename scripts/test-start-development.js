/* ============================================================
   Browser tests for Start a development (workspace/start-development/, assets/js/dev-ask.js, R12) and its way in on the New Dev
   board. The database is a stand-in (made-up rows); the desktop app is this test, moving an ask along by hand.

   and Make its Asana project on a development's page (assets/js/job-page/dev-project.js, 7b).

     BASE=http://localhost:8090 node scripts/test-start-development.js        (SHOTS=<folder> also saves a picture of each state)
   ============================================================ */
'use strict';
require('./pretend-clock.js').pin('2027-01-01T17:00:00Z');   // the start dates below are fixed ones, so the day is fixed too
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const BASE = process.env.BASE || 'http://localhost:8080', SHOTS = process.env.SHOTS;
const REPO = path.join(__dirname, '..');

let pass = 0;
const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}
const MATT = { name: 'Matt Bloomfield', initials: 'MB', role: 'owner', market: null, markets: null };
const JAMES = { name: 'James Huber', initials: 'JH', role: 'ops', market: 'NJ', markets: ['NJ', 'FL'] };
const KARL = { name: 'Karl', initials: 'KN', role: 'ops', market: 'FL', markets: ['FL'] };
const JON = { name: 'Jonathan Conlon', initials: 'JC', role: 'admin', market: null, markets: null };
const AGENT = { name: 'Marli Silver', initials: 'MS', role: 'team', market: 'NJ', markets: ['NJ'] };
const SYD = { name: 'Sydney Manno', initials: 'SM', role: 'marketing', market: null, markets: null };
const AYUEN = { name: 'Ayuen Gai', initials: 'AG', role: 'ops', market: 'NYC', markets: ['NYC'] };

const DEVS = [
  { id: 'd1', slug: '315-sample-ave', label: '315 Sampel Ave', market: 'NJ', status: 'active', archived_at: null, facts: { kind: 'sfh', town: 'Madeup' } },
  { id: 'd2', slug: '40-old-rd', label: '40 Old Rd', market: 'NJ', status: 'dormant', archived_at: null, facts: { kind: 'sfh', town: 'Madeup' } },
  { id: 'd3', slug: 'the-sample', label: 'The Sample', market: 'FL', status: 'active', archived_at: null, facts: { kind: 'multi', address: '9 Sample Way', town: 'Delray Beach' } }];
const line = (n, name, more) => Object.assign({ asana_gid: '770' + n, name, section: 'Imminent', town: 'Madeup', state: 'NJ', units: 1, dev_project_id: null, lot: null, gone_at: null, touched_at: new Date().toISOString(), read_at: new Date().toISOString() }, more);
const LINES = [line(1, '30 Sample Ln - 1'), line(2, '30 Sample Ln - 2'), line(3, '🚧 50 Sample Ct'), line(4, 'The Towers', { state: 'FL', units: 20, town: 'Delray Beach' }), line(5, '90 Sample Rd', { section: 'Graveyard' })];
const HOMES = [{ id: 'h1', slug: 'h1', label: '60 Sample St', stage: 'Prep', side: 'list', market: 'NJ', version: 1, dev_project_id: null, address: '60 Sample St', unit: null, city: 'Madeup', section: '🏗️TJ New Dev', gone: null },
  { id: 'h2', slug: 'h2', label: '70 Sample St', stage: 'Live', side: 'list', market: 'NJ', version: 1, dev_project_id: null, address: '70 Sample St', unit: null, city: 'Madeup', section: 'Active', gone: null }];
const ago = ms => new Date(Date.now() - ms).toISOString();
const ask = r => Object.assign({ id: 'a1', ask: 'new', market: 'NJ', kind: 'house', name: '12 Sample St', address: '12 Sample St', town: 'Madeup', homes: 1, units: null, start_on: null, confirmed_new: false, pipeline: [], listing_id: null, dev_project_id: null,
  status: 'waiting', step: null, sent_at: null, job_gid: null, project_gid: null, check_asked_at: null, checked_at: null, check_found: null, message: null, asked_at: ago(1000), asked_name: 'James Huber' }, r);

const NOTICES = x => Object.assign({ kind: 'start-dev-notices', ok: true, checked_at: new Date().toISOString(), detail: JSON.stringify({ t: 'x', house: { n: 103, who: [['Sample Person', 61], ['Another Person', 35], ['Third Person', 7]] }, building: null }) }, x);
const warned = p => p.waitForSelector('[data-warn="yes"]');
const yes = async p => { await warned(p); await p.waitForTimeout(750); await p.click('[data-warn="yes"]'); };   // the button doesn't take the second half of a double press

async function open(browser, o) {
  o = o || {};
  const ctx = await browser.newContext({ viewport: o.phone ? { width: 390, height: 844 } : { width: 1280, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1 });
  const page = await ctx.newPage(), t = { page, ctx, errors: [], sent: [], calls: [], reads: [], asks: o.asks || [] };
  page.on('pageerror', e => t.errors.push(e.message));
  await page.addInitScript(() => { localStorage.setItem('gvc.props.session', JSON.stringify({ access_token: 't', refresh_token: 'r', expires_at: Date.now() + 1e8 })); window.__jobPollMs = 80; });
  if (o.viewas) await page.addInitScript(k => sessionStorage.setItem('gvc.viewas', k), o.viewas);
  const json = (r, status, body) => r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
  await page.route('**/rest/v1/**', r => {
    const u = new URL(r.request().url()), table = u.pathname.split('/').pop().replace(/_seen$/, ''), post = r.request().method() === 'POST', q = decodeURIComponent(u.search);
    if (!post) t.reads.push(table + q);
    if (table === 'members') return json(r, 200, [o.who || JAMES]);
    if (table === 'sync_state' && /start-dev-notices/.test(q)) return o.slow ? setTimeout(() => json(r, 200, [NOTICES()]), o.slow) : json(r, 200, o.notices === undefined ? [NOTICES()] : o.notices);
    if (table === 'sync_state' && /start-dev/.test(q)) return json(r, 200, o.sw === null ? [] : [{ kind: 'start-dev', ok: true, detail: o.sw || 'on:NJ,FL', checked_at: o.swAt || new Date().toISOString() }]);
    if (table === 'dev_projects' && o.dev) return json(r, 200, [Object.assign({ id: 'd9', slug: '12-sample-st', label: '12 Sample St', market: 'NJ', status: 'active', version: 3, archived_at: null, asana_project_gid: null, house_listing_id: null, facts: { kind: 'sfh', town: 'Madeup' }, overview: {}, milestones: [], match: [] }, o.dev)]);
    if (table === 'dev_projects') return json(r, 200, /select=slug/.test(q) ? [{ slug: '12-sample-st' }] : DEVS);
    if (table === 'dev_pipeline') return json(r, 200, LINES);
    if (table === 'properties' && o.slowHomes && !/stage=not/.test(q)) return setTimeout(() => json(r, 200, HOMES.filter(h => q.indexOf('ilike.' + h.address.slice(0, 2)) !== -1).concat(o.lateHome || [])).catch(() => {}), o.slowHomes);
    if (table === 'properties') return json(r, 200, HOMES.filter(h => q.indexOf('ilike.' + h.address.slice(0, 2)) !== -1));
    if (table === 'dev_requests' && post) {
      const b = JSON.parse(r.request().postData()); t.sent.push(b);
      if (o.refuse) return json(r, o.refuse[0], { message: o.refuse[1] });
      const a = ask(Object.assign({}, b, { id: 'a' + (t.asks.length + 1) }, b.ask === 'project' ? { kind: null, address: null, town: null } : {})); t.asks.unshift(a); return json(r, 201, [a]);
    }
    if (table === 'dev_requests') { const id = u.searchParams.get('id'), of = u.searchParams.get('dev_project_id'); if (of) return json(r, 200, t.asks.filter(a => 'eq.' + a.dev_project_id === of)); if (u.searchParams.get('status') === 'eq.done') return json(r, 200, t.asks.filter(a => a.status === 'done')); return json(r, 200, id ? t.asks.filter(a => 'eq.' + a.id === id) : t.asks.filter(a => /waiting|working|failed/.test(a.status))); }
    if (/_dev_request$/.test(table)) {
      { const b = JSON.parse(r.request().postData()); t.calls.push([table, b.p_id].concat('p_notices_ok' in b ? [b.p_notices_ok] : [], 'p_different' in b ? [b.p_different] : [])); }
      const a = t.asks[0];
      if (table === 'check_dev_request') a.check_asked_at = new Date().toISOString();
      if (table === 'retry_dev_request') Object.assign(a, { status: 'waiting', step: null, message: null, sent_at: null });
      if (table === 'put_away_dev_request') Object.assign(a, { status: 'cleared' });
      if (table === 'clear_dev_request') Object.assign(a, { status: 'cleared' });
      return json(r, 200, true);
    }
    return json(r, 200, []);
  });
  await page.route('**/auth/v1/user', r => json(r, 200, { id: 'u1', email: 'x@example.com' }));
  await page.route('http://localhost:47610/**', r => r.abort());
  await page.goto(BASE + (o.path || '/workspace/start-development/') + (o.q || ''), { waitUntil: 'load' });   // an ask still going is read again and again, so the network is never idle
  await page.waitForFunction(() => document.querySelector('.ws-refuse') || [...document.querySelectorAll('#dsForm, #dsAsk, #gate')].some(e => !e.hidden && e.innerHTML.trim()) || document.querySelector('.nd-state, .nd .rs') || document.querySelector('#schedCard'), null, { timeout: 15000 });
  await page.waitForTimeout(200);
  return t;
}
const vis = (p, sel) => p.$eval(sel, e => !e.closest('[hidden]') && e.getClientRects().length > 0).catch(() => false);
const text = (p, sel) => p.$eval(sel, e => e.innerText.replace(/\s+/g, ' ').trim()).catch(() => null);
const off = (p, sel) => p.$eval(sel, e => e.disabled).catch(() => null);
const settle = p => p.waitForTimeout(550);   // the small read once typing pauses
const shot = async (t, name) => {
  if (!SHOTS) return;
  for (const [w, h] of [[1280, 900], [390, 844]]) { await t.page.setViewportSize({ width: w, height: h }); await t.page.waitForTimeout(80); await t.page.screenshot({ path: path.join(SHOTS, name + '-' + w + '.png'), fullPage: true }); }
  await t.page.setViewportSize({ width: 1280, height: 900 });
};
/* nothing wider than the page, every control at least 44 px tall on a phone, every button as wide as its column */
const phoneOk = p => p.evaluate(() => {
  const small = [...document.querySelectorAll('main .b, main .inp, main .seg button, main .ds-list a, main .ds-say a')].filter(e => e.getClientRects().length && e.getBoundingClientRect().height < 43.5).map(e => e.id || e.textContent.trim());
  const narrow = [...document.querySelectorAll('main .ds-acts .b, main #dsGo')].filter(e => e.getClientRects().length && e.getBoundingClientRect().width < 280).map(e => e.id || e.textContent.trim());
  return { wide: document.documentElement.scrollWidth > innerWidth, small, narrow };
});
const FINE = { wide: false, small: [], narrow: [] };

(async () => {
  const browser = await chromium.launch();
  let t, p;

  /* ---------- the app stopped at something only it could see (near_found, 0108) ---------- */
  {
    const found = [{ key: 'project:88001', sort: 'project', label: '12 Sampel St' }, { key: 'dev:d1', sort: 'dev', label: '315 Sampel Ave', slug: '315-sample-ave' }];
    t = await open(browser, { asks: [ask({ status: 'failed', step: 'check', message: 'This may be here already: 12 Sampel St, a project in Asana. Nothing was made.', near_found: found })], q: '?ask=a1' });
    await t.page.waitForSelector('.near-ask');
    check('near: each one it stopped at is there to open', await t.page.$$eval('.near-ask li a', x => x.map(a => a.getAttribute('href'))), ['https://app.asana.com/0/88001', '../job/?dev=315-sample-ave']);
    check('near: the button says what pressing it means', await t.page.$$eval('[data-press="retry"]', x => x.map(b => b.innerText)), ['Try again', 'It’s a different one: try again']);
    await shot(t, 'near-stopped');
    await t.page.click('[data-different]'); await t.page.waitForTimeout(200);
    check('near: and the answers go with it', t.calls, [['retry_dev_request', 'a1', found.map(x => x.key)]]);
    await t.ctx.close();
    t = await open(browser, { asks: [ask({ status: 'failed', step: 'check', message: 'x', near_found: found })], q: '?ask=a1' });
    await t.page.click('[data-press="retry"]:not([data-different])'); await t.page.waitForTimeout(200);
    check('near: Try again on its own says nothing about them', t.calls, [['retry_dev_request', 'a1']]);
    await t.ctx.close();
  }

  /* ---------- who ---------- */
  for (const [name, who] of [['an agent', AGENT], ['marketing', SYD]]) {
    t = await open(browser, { who });
    check(name + ' is refused', [await vis(t.page, '#dsForm'), await vis(t.page, '.ws-refuse')], [false, true]);
    await t.ctx.close();
    t = await open(browser, { who, path: '/workspace/new-dev/' });
    check(name + ' has no button on New Dev', [await vis(t.page, '#ndStart').catch(() => false), await t.page.$$eval('.nd-go', x => x.length)], [false, 0]);
    await t.ctx.close();
  }
  t = await open(browser, { who: AYUEN });
  check('a New York ops manager is refused too: New York has none', [await vis(t.page, '#dsForm'), await vis(t.page, '.ws-refuse')], [false, true]);
  await t.ctx.close();
  // the page's own refusal, whatever the frame around it lets through
  t = await open(browser, { who: AGENT });
  check('the page refuses by itself too', await t.page.evaluate(() => { document.querySelector('main').hidden = false; return [document.getElementById('dsForm').hidden, document.getElementById('gate').innerText.replace(/\s+/g, ' ').trim()]; }), [true, 'This page isn’t open to you Starting a development is for the owner, admins and the ops managers in New Jersey and Florida.']);
  await t.ctx.close();

  /* ---------- the way in ---------- */
  t = await open(browser, { path: '/workspace/new-dev/' });
  check('James: the button, and a link on each line without a development', [await t.page.$eval('#ndStart', e => [e.innerText.trim(), e.getAttribute('href')]), await t.page.$$eval('.nd-go', x => x.length)], [['Start a development', '../start-development/'], 4]);
  if (SHOTS) await shot(t, '00-new-dev-board');
  await t.ctx.close();
  t = await open(browser, { path: '/workspace/new-dev/', who: JON, sw: 'on:NJ' });
  check('the link sits under its name, never beside it', await t.page.$$eval('.nd-pl .nd-go', x => x.length > 0 && x.every(a => a.getBoundingClientRect().top >= a.closest('.nd-pl-name').querySelector('span').getBoundingClientRect().bottom - 1)), true);
  check('only where it is switched on', await t.page.$$eval('.nd-go', x => x.map(a => a.getAttribute('href')).sort()), ['../start-development/?line=7701', '../start-development/?line=7702', '../start-development/?line=7703']);
  await t.ctx.close();
  t = await open(browser, { path: '/workspace/new-dev/', swAt: ago(16 * 60000) });
  check('the desktop app quiet: the way to the form stays', await vis(t.page, '#ndStart'), true);
  await t.ctx.close();

  /* ---------- the form ---------- */
  t = await open(browser); p = t.page;
  check('no page errors', t.errors, []);
  check('James: New Jersey, one house, no date', [await text(p, '#dsMarket [aria-pressed="true"]'), await text(p, '#dsKind [aria-pressed="true"]'), await text(p, '#dsStart [aria-pressed="true"]'), await off(p, '#dsGo')], ['New Jersey', 'One house', 'Not yet', true]);
  check('no name or units for a house', [await vis(p, '#dsName'), await vis(p, '#dsUnits')], [false, false]);
  await shot(t, '01-form-empty');
  await p.click('#dsMarket [data-v="FL"]');
  check('Florida starts at a building, with its name and units', [await text(p, '#dsKind [aria-pressed="true"]'), await vis(p, '#dsName'), await vis(p, '#dsUnits')], ['A building', true, true]);
  await p.fill('#dsName', 'Sample House');
  check('a name alone is not enough: the street is asked for', [await off(p, '#dsGo'), await vis(p, '#dsAddress')], [true, true]);
  await p.fill('#dsAddress', '9 Sample Way'); await settle(p);
  check('a building already here under another name is found by its street', await text(p, '#dsSay'), 'This development is already here: The Sample. Open its page');
  await p.fill('#dsAddress', '11 Sample Way'); await p.fill('#dsUnits', '20'); await settle(p);
  check('the town is asked for', [await off(p, '#dsGo'), await text(p, '#dsWhy')], [true, 'Type its town.']);
  await p.fill('#dsTown', 'Delray Beach');
  check('ready, and what it will do', [await off(p, '#dsGo'), await text(p, '#dsPromise')], [false, 'This makes its page and its Drive folder. Its Asana project waits for the construction schedule.']);
  await shot(t, '02-form-building');
  await p.click('#dsStart [data-v="yes"]');
  check('a date asked for and not given', [await off(p, '#dsGo'), await text(p, '#dsWhy')], [true, 'Pick the day construction starts, or choose Not yet.']);
  await p.fill('#dsDate', '2047-03-01');
  check('a date too far off', [await off(p, '#dsGo'), await text(p, '#dsWhy')], [true, 'Pick a start day no more than two years back or five years ahead.']);
  await p.fill('#dsDate', '2026-03-01'); await p.dblclick('#dsGo');
  check('last year\'s year: asked about, and nothing sent', [await text(p, '#dsErr'), await off(p, '#dsGo'), t.sent.length], ['Is the year right? Construction starts: Mar 1, 2026. If it is, press Start the development again.', false, 0]);
  for (const [n, f] of [['its name', () => p.fill('#dsName', 'Another name')], ['its town', () => p.fill('#dsTown', 'Boca Raton')]]) {
    await p.waitForTimeout(1200); await f(); await settle(p); check('the year asked about, then ' + n + ' changed: the question goes', await text(p, '#dsErr'), '');
    await p.click('#dsGo'); check('...and its yes with it: asked again, nothing sent', [/^Is the year right\?/.test(await text(p, '#dsErr')), t.sent.length], [true, 0]);
  }
  await p.fill('#dsDate', '2027-03-01'); check('the question goes as the day is changed', await text(p, '#dsErr'), '');
  check('with a date: the project too, and the email', [await off(p, '#dsGo'), await text(p, '#dsPromise')], [false, 'This makes its page, its Drive folder and its Asana project. You’ll see how many Asana notices that could send before it starts.']);
  await shot(t, '03-form-with-date');
  await p.click('#dsMarket [data-v="NJ"]');
  check('back to New Jersey: a house again', await text(p, '#dsKind [aria-pressed="true"]'), 'One house');
  const type = async (a, town) => { await p.fill('#dsAddress', a); await p.fill('#dsTown', town === undefined ? 'Madeup' : town); await settle(p); return [await text(p, '#dsSay'), await off(p, '#dsGo')]; };
  await p.click('#dsStart [data-v="no"]');
  check('no street number', (await type('Sample St'), await text(p, '#dsWhy')), 'Start the address with its number, like 12 Main St.');
  check('a full stop at the end is fine', (await type('12 Main St.'))[1], false);
  check('one letter out: it asks, and nothing starts until it is answered', [await type('315 Sample Ave'), await text(p, '#dsWhy')], [['This may be here already. Is it the same one? 315 Sampel Ave Development Open No, it’s a different one', true], 'Say if it’s one we have already first.']);
  await p.click('#dsOther'); await settle(p);
  check('a different one: the question goes and it can start', [await text(p, '#dsSay'), await off(p, '#dsGo')], ['', false]);
  check('another address near it is asked about again', (await type('315 Sampl Ave'))[1], true);
  await shot(t, '04-form-near-match');
  check('a possible return', await type('40 Old Road'), ['This development is already here: 40 Old Rd. Matt can set it to Active on its page. Open its page', true]);
  await shot(t, '05-form-already-here');
  check('the same street in another town', await type('40 Old Rd', 'Elsewhere'), ['Is it one of these? If it isn’t, carry on. 40 Old Rd, Madeup', false]);
  check('a house in TJ New Dev', await type('60 Sample St'), ['This house is already in New Jersey’s list. It will become this development’s house.', false]);
  await shot(t, '06-form-house-in-the-list');
  check('one on the market', await type('70 Sample St'), ['This address is already a listing, on the market or under contract. Ask Matt.', true]);
  check('a line in the pipeline at this address: the button waits for an answer', [await type('50 Sample Ct'), await text(p, '#dsWhy')], [['Is it this line in the pipeline? 50 Sample Ct, Madeup No, it’s a new one', true], 'Answer the question about the pipeline first.']);
  await shot(t, '07-form-is-it-this-line');
  await p.click('#dsNew');
  check('a new one: said once, not asked again', [await text(p, '#dsSay'), await off(p, '#dsGo')], ['', false]);
  check('one in Graveyard is asked about, and says so', await type('90 Sample Rd'), ['Is it this line in the pipeline? 90 Sample Rd, Madeup, in Graveyard No, it’s a new one', true]);
  await p.fill('#dsAddress', '30 Sample Ln'); await settle(p);
  await p.click('[data-line="7702"]');
  await p.fill('#dsAddress', '30 Sample Lane');
  check('the same street written another way keeps the line', await text(p, '.ds-from'), 'From the pipeline: 30 Sample Ln - 2 Not this one');
  await p.fill('#dsAddress', '32 Sample Ln'); await settle(p);
  check('another address drops it, without moving the cursor', [await text(p, '.ds-from'), await p.evaluate(() => document.activeElement.id)], [null, 'dsAddress']);
  await p.fill('#dsAddress', '30 Sample Ln'); await settle(p);
  check('and back again: it asks again', await off(p, '#dsGo'), true);
  await p.click('[data-line="7702"]');
  check('a split lot\'s line brings both houses', [await text(p, '.ds-from'), await text(p, '#dsKind [aria-pressed="true"]'), await off(p, '#dsGo')], ['From the pipeline: 30 Sample Ln - 2 Not this one', 'Two houses on one lot', false]);
  await p.click('#dsGo'); await p.waitForSelector('#dsAsk .ds-title');
  check('what was sent', t.sent[0], { ask: 'new', market: 'NJ', kind: 'two', name: '30 Sample Ln', address: '30 Sample Ln', town: 'Madeup', units: null, start_on: null, confirmed_new: false, pipeline: [{ gid: '7701', lot: '1' }, { gid: '7702', lot: '2' }] });
  check('sent once, the form gone, the focus on how it is going, and the link keeps it', [t.sent.length, await vis(p, '#dsForm'), await p.evaluate(() => document.activeElement.className), new URL(p.url()).search], [1, false, 'ds-title', '?ask=a1']);
  check('waiting its turn', await text(p, '#dsAsk'), '30 Sample Ln This starts in about a minute. You can leave this page. Its page Next Its folder Next Its Asana project Waits for the construction schedule');
  t.asks[0].status = 'working'; t.asks[0].step = 'folder'; await p.waitForTimeout(300);
  check('it moves by itself', await p.$$eval('.ds-steps li', x => x.map(e => e.dataset.state)), ['done', 'doing', 'later']);
  Object.assign(t.asks[0], { status: 'done', dev_project_id: 'x' }); await p.waitForTimeout(300);
  check('done, no date, two houses', [await text(p, '#dsAsk'), await p.$eval('#dsAsk a.b', a => a.getAttribute('href'))], ['30 Sample Ln is ready Its Asana project waits. Make it from its page when the schedule is ready. Then make each house’s task in TJ New Dev, from the development’s page. Open its page', '../job/?dev=12-sample-st']);
  check('no page errors after all of it', t.errors, []);
  await t.ctx.close();

  t = await open(browser, { q: '?line=7704', who: KARL });
  check('Karl from a Florida line: one market, a building, its street still to type', [await vis(t.page, '#dsMarket'), await text(t.page, '#dsKind [aria-pressed="true"]'), await t.page.$eval('#dsName', e => e.value), await t.page.$eval('#dsUnits', e => e.value), await t.page.$eval('#dsAddress', e => e.value), await off(t.page, '#dsGo')], [false, 'A building', 'The Towers', '20', '', true]);
  await t.page.fill('#dsAddress', '14 Sample Way');
  check('typing the street of a named line keeps the line', await text(t.page, '.ds-from'), 'From the pipeline: The Towers Not this one');
  await t.page.fill('#dsAddress', '');
  await shot(t, '08-form-from-a-line'); await t.ctx.close();
  t = await open(browser, { q: '?line=7705' }); check('a line in Graveyard says so', await text(t.page, '.ds-from'), 'From the pipeline: 90 Sample Rd, in Graveyard Not this one'); await t.ctx.close();
  t = await open(browser, { q: '?line=7799' }); check('a link to a line that is gone or has started: said, over an empty form', [await text(t.page, '.ds-from'), await t.page.$eval('#dsAddress', e => e.value)], ['That pipeline line can’t be used here. It may have a development already, or have left the pipeline. Look at New Dev before you start it again.', '']); await t.ctx.close();
  t = await open(browser, { q: '?line=7799' }); await t.page.fill('#dsAddress', '30 Sample Ln'); await settle(t.page); await t.page.click('[data-line="7701"]'); const picked = await text(t.page, '.ds-from'); await t.page.click('#dsDrop'); check('...and it is over once another line is picked, also when that one is let go', [/^From the pipeline: 30 Sample Ln/.test(picked), await t.page.$$eval('.ds-from', e => e.length)], [true, 0]); await t.ctx.close();
  t = await open(browser); check('no line asked for: nothing said about one', await t.page.$$eval('.ds-from', e => e.length), 0); await t.ctx.close();
  t = await open(browser, { q: '?line=7701', who: KARL }); check('a line of another market says which', await text(t.page, '.ds-from'), 'That pipeline line is in New Jersey. You can’t start a development there.');
  check('a line of a market that isn\'t Karl\'s fills in nothing', await t.page.$eval('#dsAddress', e => e.value), '');
  await t.ctx.close();
  t = await open(browser, { refuse: [409, 'duplicate key'], asks: [ask({ id: 'z', address: '12 sample st', status: 'working', step: 'check' })] });
  await t.page.fill('#dsAddress', '12 Sample St'); await settle(t.page);
  check('one under way for this address stops the form, with a link to it', await t.page.$eval('#dsSay', e => [e.innerText.replace(/\s+/g, ' ').trim(), e.querySelector('a').getAttribute('href')]), ['This development is already being started: 12 Sample St. See how it is going', '?ask=z']);
  await t.ctx.close();
  t = await open(browser, { refuse: [400, 'not allowed'] });
  await t.page.fill('#dsAddress', '12 Sample St'); await t.page.fill('#dsTown', 'Madeup'); await settle(t.page); await t.page.click('#dsGo'); await t.page.waitForTimeout(200);
  check('refused by the database, in words, and it can be pressed again', [await text(t.page, '#dsErr'), await off(t.page, '#dsGo')], ['Only the owner, admins and ops managers can start a development, each in their own markets.', false]);
  await t.ctx.close();
  {
    // every reason the database has, each with a true sentence of its own
    t = await open(browser);
    const why = await t.page.evaluate(async list => { const out = {}; const was = GVC_PROPS.call; for (const m of list) { GVC_PROPS.call = () => Promise.reject(Object.assign(new Error(m), { status: 400 })); out[m] = await GVC_DEV_ASK.press('retry', 'x').then(() => null, e => e.message); } GVC_PROPS.call = was; return out; },
      ['not finished', 'already has a project', 'not started here', 'may have been made', 'not a live development', 'no such development', 'no such listing', 'no such pipeline line', 'start date out of range', 'another ask is open', 'something else']);
    check('the database\'s reasons, in words', why, {
      'not finished': 'This development isn’t finished being started. Open it under “Not finished yet”, on Start a development, first.',
      'already has a project': 'This development already has an Asana project. Reload the page to see it.',
      'not started here': 'Projects can’t be made yet for developments that were here before.',
      'may have been made': 'An Asana project may already have been made for this development. Open it under “Not finished yet”, on Start a development, and press Check Asana again.',
      'not a live development': 'This development isn’t active any more. Ask Matt.',
      'no such development': 'This development isn’t here any more. Reload the page.',
      'no such listing': 'The house it was going to use isn’t here any more. Reload the page.',
      'no such pipeline line': 'That pipeline line is gone or already has a development. Reload the page.',
      'start date out of range': 'Pick a start day no more than two years back or five years ahead.',
      'another ask is open': 'Another ask for this development isn’t finished. Open it under “Not finished yet”, on Start a development, and finish it or put it away. If it says a project may have been made, ask Matt to clear it.',
      'something else': 'It could not be sent. Try again in a minute.' });
    const lostSay = await t.page.evaluate(async () => { const was = GVC_PROPS.call, out = []; for (const e of [new TypeError('Failed to fetch'), Object.assign(new Error('x'), { status: 502 }), Object.assign(new Error('You were signed out. Sign in again.'), { signIn: true }), Object.assign(new Error('You\'re offline. Connect to the internet, then try again.'), { reach: true, unsent: true }), Object.assign(new Error('x'), { unsent: true }), Object.assign(new Error('JWT expired'), { status: 401 })]) { GVC_PROPS.call = () => Promise.reject(e); out.push(await GVC_DEV_ASK.sendProject({ id: 'x', market: 'NJ', label: 'X' }, '2027-02-01').then(() => null, y => y.message)); } GVC_PROPS.call = was; return out; });
    check('no answer heard is never "not sent"; signed out and offline are', lostSay, ['No answer came back, so it may have been sent. Reload the page to see.', 'No answer came back, so it may have been sent. Reload the page to see.', 'You were signed out. Sign in again.', 'You\'re offline. Connect to the internet, then try again.', 'It could not be sent. Try again in a minute.', 'It wasn’t sent: your sign-in had run out. Sign out, sign in again, then try once more.']);
    await t.ctx.close();
  }

  /* ---------- View as, and the switch ---------- */
  t = await open(browser, { who: MATT, viewas: 'ops-nj-fl' });
  await t.page.fill('#dsAddress', '12 Sample St'); await settle(t.page);
  check('View as: drawn, disabled, Preview only', [await off(t.page, '#dsGo'), /Preview only/.test(await text(t.page, '#dsForm'))], [true, true]);
  await t.page.setViewportSize({ width: 390, height: 844 });
  check('and the bar above it keeps its own small button', [await t.page.$$eval('main .b', x => x.filter(e => !e.closest('.card') && e.getClientRects().length).every(e => e.getBoundingClientRect().width < 150)), await t.page.evaluate(() => document.documentElement.scrollWidth > innerWidth)], [true, false]);
  await shot(t, '09-view-as'); await t.ctx.close();
  const maybe = more => ask(Object.assign({ start_on: '2027-03-01', status: 'failed', step: 'sending', sent_at: ago(5 * 60000), message: 'The Asana project may have been made. Check Asana before trying again.' }, more));
  const stopped = more => ask(Object.assign({ start_on: '2027-03-01', status: 'failed', step: 'folder', message: 'Google Drive isn’t there, so its folder wasn’t made. Try again later.' }, more));
  t = await open(browser, { sw: null, asks: [maybe(), stopped({ id: 'a2', name: '14 Sample St', address: '14 Sample St' })] });
  check('switched off: no form; those not finished are still there', [await vis(t.page, '#dsForm'), await text(t.page, '#gate'), await text(t.page, '#dsList')], [false, 'Switched off Starting developments is switched off right now.', 'Not finished yet 12 Sample St Check Asana 14 Sample St Stopped']);
  await shot(t, '10-switched-off'); await t.ctx.close();

  t = await open(browser, { asks: [stopped(), stopped({ id: 'a2', name: '14 Sample St', address: '14 Sample St' }), maybe({ id: 'a3', name: '16 Sample St', address: '16 Sample St' }), ask({ id: 'b1', status: 'done', asked_at: new Date().toISOString() }), ask({ id: 'b2', status: 'done', address: '16 Sample St', asked_at: new Date().toISOString() })] });
  check('a stopped one goes from the list once a later one for its address is done; one that may have made a project stays', await text(t.page, '#dsList'), 'Not finished yet 14 Sample St Stopped 16 Sample St Check Asana');
  await t.ctx.close();
  t = await open(browser, { swAt: ago(20 * 60000) });
  check('Matt\'s computer is off: no form, and it says so', [await vis(t.page, '#dsForm'), await text(t.page, '#gate')], [false, 'Matt’s computer isn’t running just now A development can be started when it is.']);
  await shot(t, '22-computer-off-form'); await t.ctx.close();
  t = await open(browser, { swAt: ago(20 * 60000), asks: [ask({ start_on: '2027-03-01' })], q: '?ask=a1' });
  check('nor does an ask under way wait for another development', await text(t.page, '#dsAsk'), '12 Sample St Matt’s computer isn’t running just now. This will carry on when it is. You can leave this page. Its page Next Its folder Next Its Asana project Next');
  await shot(t, '23-computer-off-waiting'); await t.ctx.close();
  t = await open(browser, { asks: [ask({ start_on: '2027-03-01' }), ask({ id: 'a2', name: '14 Sample St', address: '14 Sample St', status: 'working', step: 'folder' })], q: '?ask=a1' });
  check('behind another', await text(t.page, '#dsAsk .ds-lead'), 'Waiting for another development to finish.'); await shot(t, '24-behind-another'); await t.ctx.close();

  /* ---------- every state of an ask ---------- */
  const R = (await (async () => { require('module'); return require('../assets/js/dev-start.js').SAY; })());
  const states = [
    ['11-working', ask({ status: 'working', step: 'folder', start_on: '2027-03-01' }), {}, '12 Sample St You can leave this page. Its page Made Its folder Being made Its Asana project Next'],
    ['12-asana-slow', ask({ status: 'working', step: 'making', start_on: '2027-03-01', sent_at: ago(4 * 60000) }), {}, '12 Sample St Asana is still making the project. This can take a while. You can leave this page. Its page Made Its folder Made Its Asana project Being made'],
    ['13-done', ask({ status: 'done', step: 'making', start_on: '2027-03-01', project_gid: '1', dev_project_id: 'x' }), {}, '12 Sample St is ready Add it to Single Family Homes in Asana. Then make the house’s task in TJ New Dev, from the development’s page. Open its page'],
    ['14-done-no-date', ask({ status: 'done', step: 'folder', dev_project_id: 'x' }), {}, '12 Sample St is ready Its Asana project waits. Make it from its page when the schedule is ready. Then make the house’s task in TJ New Dev, from the development’s page. Open its page'],
    ['15-refused', ask({ status: 'failed', step: 'ready', start_on: '2027-03-01', sent_at: ago(60000), message: R.refusedBy[403] }), {}, '12 Sample St Asana refused, so no project was made. Asana doesn’t let this account use the template. Ask Matt. Its page Made Its folder Made Its Asana project Not made Try again Put this away'],
    ['16-stopped', stopped(), {}, '12 Sample St Nothing was sent to Asana. Google Drive isn’t there, so its folder wasn’t made. Try again later. Its page Made Its folder Not made Its Asana project Not made Try again Put this away'],
    ['17-cap', ask({ status: 'failed', step: 'check', start_on: '2027-03-01', message: R.cap }), {}, '12 Sample St Nothing was sent to Asana. Three projects were made today, which is the limit. Try again tomorrow. Its page Not made Its folder Not made Its Asana project Not made Try again Put this away'],
    ['18-may-exist', maybe(), {}, '12 Sample St The Asana project may have been made. Check Asana before trying again. Its page Made Its folder Made Its Asana project May have been made Check Asana again'],
    ['19-couldnt-check', maybe({ check_asked_at: ago(3000), checked_at: ago(2000), message: R.noCheck }), {}, '12 Sample St The Asana project may have been made. Check Asana before trying again. Asana couldn’t be checked just now. Try again in a few minutes. Its page Made Its folder Made Its Asana project May have been made Check Asana again'],
    ['20-none-found', maybe({ check_asked_at: ago(3000), checked_at: ago(2000), check_found: 0, message: R.foundNone }), {}, '12 Sample St No project with this name was found in Asana. Check again an hour after it was started. If it is still not there, Matt can clear this. Its page Made Its folder Made Its Asana project May have been made Check Asana again'],
    ['21-owner-may-clear', maybe({ sent_at: ago(2 * 3600000), check_asked_at: ago(3000), checked_at: ago(2000), check_found: 0, message: R.foundNone }), { who: MATT }, '12 Sample St No project with this name was found in Asana. You can clear this, then make its project from its page. Its page Made Its folder Made Its Asana project May have been made Check Asana again Clear this'],
    ['25-put-away', stopped({ status: 'cleared', dev_project_id: 'x' }), {}, '12 Sample St This was put away. Nothing was sent to Asana. Its page Made Its folder Not made Its Asana project Not made Open its page'],
    ['26-folder-in-the-way', stopped({ step: 'check', message: R.folderFull('GVC - New Jersey/New Development/12 Sample St') }), {}, '12 Sample St Nothing was sent to Asana. ' + R.folderFull('GVC - New Jersey/New Development/12 Sample St') + ' Its page Not made Its folder Not made Its Asana project Not made Try again Put this away']
  ];
  for (const [name, a, o, want] of states) {
    t = await open(browser, Object.assign({ asks: [a], q: '?ask=a1' }, o));
    check(name, [await text(t.page, '#dsAsk'), t.errors], [want, []]);
    await shot(t, name);
    await t.page.setViewportSize({ width: 390, height: 844 });
    check(name + ' on a phone', await phoneOk(t.page), FINE);
    await t.ctx.close();
  }

  /* ---------- the buttons ---------- */
  t = await open(browser, { asks: [maybe()], q: '?ask=a1' }); p = t.page;
  await p.click('[data-press="check"]'); await p.waitForTimeout(150);
  check('Check Asana again: one call, and it says so', [t.calls, /Asana is being checked\./.test(await text(p, '#dsAsk')), await p.$('[data-press]') === null], [[['check_dev_request', 'a1']], true, true]);
  Object.assign(t.asks[0], { status: 'done', project_gid: '9', dev_project_id: 'x', checked_at: new Date(Date.now() + 1000).toISOString() }); await p.waitForTimeout(300);
  check('found: done', await text(p, '.ds-title'), '12 Sample St is ready');
  await t.ctx.close();
  t = await open(browser, { asks: [stopped({ start_on: null })], q: '?ask=a1' }); await t.page.click('[data-press="retry"]'); await t.page.waitForTimeout(150);
  check('Try again: one call, waiting', [t.calls, await t.page.$eval('#dsAsk', e => e.dataset.state)], [[['retry_dev_request', 'a1']], 'waiting']);
  await t.ctx.close();
  // one with a day copies the template again: said again first
  t = await open(browser, { asks: [stopped({ start_on: '2027-03-01' })], q: '?ask=a1' }); await t.page.click('[data-press="retry"]'); await warned(t.page);
  check('Try again with a day: the warning first, nothing pressed', [t.calls, await vis(t.page, '[data-press="retry"]'), /up to about 110 Asana notices/.test(await text(t.page, '.ds-warn'))], [[], false, true]);
  await shot(t, '23-try-again-warning'); await t.page.waitForTimeout(450); await t.page.click('[data-warn="no"]');
  check('Go back: the button is there again with the focus, and nothing pressed', [t.calls, await t.page.evaluate(() => document.activeElement.dataset.press), await t.page.$('.ds-warn') === null], [[], 'retry', true]);
  await t.page.click('[data-press="retry"]'); await yes(t.page); await t.page.waitForTimeout(150); check('its second button: one call, with the mark', t.calls, [['retry_dev_request', 'a1', true]]); await t.ctx.close();

  // an ask for a project only doesn't say what it is until the desktop app has looked: the development does
  t = await open(browser, { dev: {}, asks: [stopped({ ask: 'project', kind: null, dev_project_id: 'd9', start_on: '2027-03-01' })], q: '?ask=a1' }); await t.page.click('[data-press="retry"]'); await warned(t.page);
  check('Try again on a project ask that doesn\'t say its kind: counted from its development', /up to about 110 Asana notices/.test(await text(t.page, '.ds-warn')), true); await t.ctx.close();

  /* ---------- the warning before a start with a day ---------- */
  {
    const fill = async x => { await x.page.fill('#dsAddress', '12 Sample St'); await x.page.fill('#dsTown', 'Madeup'); await x.page.click('#dsStart [data-v="yes"]'); await x.page.fill('#dsDate', '2027-03-01'); await settle(x.page); };
    t = await open(browser); p = t.page; await fill(t); await p.dblclick('#dsGo'); await warned(p);
    check('the first press, even a double one: nothing is sent', [t.sent, await vis(p, '#dsGo')], [[], false]);
    check('how many, who, that it is an estimate, and what each button does', (await p.$eval('.ds-warn', e => e.innerText)).split(/\n+/).map(x => x.trim()).filter(Boolean), ['This could send up to about 110 Asana notices', 'Sample Person', 'up to 61', 'Another Person', 'up to 35', 'Third Person', 'up to 7',
      'Asana copies its template, and may tell people about each task in it. This is an estimate, counted from the last development made from the same template.', 'Some may come as emails too, depending on each person’s Asana settings.', 'Go back', 'Yes, start it']);
    await shot(t, '40-warning');
    check('the focus is on what it says, not on the yes', [await p.evaluate(() => document.activeElement.tagName)], ['H3']);
    
    await t.ctx.close();
    t = await open(browser); p = t.page; await fill(t); await p.click('#dsGo'); await p.evaluate(() => new Promise(go => { const look = () => { const b = document.querySelector('[data-warn="yes"]'); if (b) { b.click(); go(); } else setTimeout(look, 5); }; look(); })); await p.waitForTimeout(150);
    check('a press in the same moment it appears is not a yes', [t.sent.length, await vis(p, '[data-warn="yes"]')], [0, true]);
    await p.keyboard.press('Escape'); check('Escape: back to the button, nothing sent', [t.sent.length, await vis(p, '#dsGo'), await p.evaluate(() => document.activeElement.id)], [0, true, 'dsGo']);
    await p.click('#dsGo'); await warned(p); await p.fill('#dsTown', 'Another town'); check('something changed: the warning goes, and has to be read again', [await p.$('.ds-warn') === null, await vis(p, '#dsGo'), t.sent.length], [true, true, 0]);
    await p.click('#dsGo'); await warned(p); await p.reload({ waitUntil: 'load' }); await p.waitForTimeout(400); check('the page loaded again: nothing sent', [t.sent.length, await p.$('.ds-warn') === null], [0, true]);
    await fill(t); await p.click('#dsGo'); await warned(p); await p.waitForTimeout(750); await p.evaluate(() => { const b = document.querySelector('[data-warn="yes"]'); b.click(); b.click(); }); await p.waitForSelector('#dsAsk .ds-title');
    check('the second button, pressed twice: one ask, with the mark', [t.sent.length, t.sent[0].notices_ok, t.sent[0].start_on], [1, true, '2027-03-01']); await t.ctx.close();
    for (const [n, x] of [['never counted', []], ['over a week old', [NOTICES({ checked_at: ago(8 * 864e5) })]], ['one that can\'t be read', [NOTICES({ detail: 'x' })]], ['the last look failed', [NOTICES({ ok: false })]]]) {
      t = await open(browser, { notices: x }); await fill(t); await t.page.click('#dsGo'); await warned(t.page); const w = await text(t.page, '.ds-warn');
      check('the count ' + n + ': it says so, with no number', [/couldn’t be counted/.test(w), /\d/.test(w)], [true, false]); if (!x.length) await shot(t, '41-warning-not-counted'); await t.ctx.close();
    }
    t = await open(browser); await fill(t); await t.page.click('#dsKind [data-v="building"]'); await t.page.fill('#dsName', 'Sample Court').catch(() => {}); await settle(t.page); await t.page.click('#dsGo'); await warned(t.page);
    check('a building, when only the house template was counted: not the house\'s number', [/couldn’t be counted/.test(await text(t.page, '.ds-warn')), /\d/.test(await text(t.page, '.ds-warn'))], [true, false]); await t.ctx.close();
    t = await open(browser, { slow: 900 }); await fill(t); await t.page.click('#dsGo'); await t.page.waitForTimeout(200);
    check('while it is being counted: it says so, and there is no yes', [/Checking how many/.test(await text(t.page, '.ds-warn')), await t.page.$('[data-warn="yes"]') === null, t.sent.length], [true, true, 0]);
    await t.page.waitForTimeout(350); await t.page.click('[data-warn="no"]'); check('...and there is a way back', [await t.page.$('.ds-warn') === null, await t.page.evaluate(() => document.activeElement.id), t.sent.length], [true, 'dsGo', 0]); await t.ctx.close();
    t = await open(browser); await fill(t); await t.page.click('#dsGo'); await warned(t.page); await t.page.click('h1'); await t.page.keyboard.press('Escape'); check('Escape after a click somewhere else: back too', [await t.page.$('.ds-warn') === null, t.sent.length], [true, 0]); await t.ctx.close();
    t = await open(browser, { slowHomes: 1500 }); await fill(t); await t.page.click('#dsGo'); await warned(t.page); const n = t.reads.filter(x => /^properties/.test(x)).length; await t.page.waitForTimeout(1600);
    check('the listings answer while it is up, and change nothing: it stays', [n > 0, await vis(t.page, '[data-warn="yes"]'), await t.page.evaluate(() => document.activeElement.tagName)], [true, true, 'H3']); await t.ctx.close();
    t = await open(browser, { slowHomes: 1500, lateHome: [Object.assign({}, HOMES[0], { id: 'late', address: '12 Sample St', stage: 'Prep' })] }); await fill(t); await t.page.click('#dsGo'); await warned(t.page); await t.page.waitForTimeout(1600);
    check('...and when they stop it: it goes, and the page says why', [await t.page.$('.ds-warn') === null, (await text(t.page, '#dsSay')).length > 0, t.sent.length], [true, true, 0]); await t.ctx.close();
    t = await open(browser, { phone: true }); await fill(t); await t.page.click('#dsGo'); await warned(t.page); await t.page.waitForTimeout(700);
    if (SHOTS) await t.page.screenshot({ path: path.join(SHOTS, '40-warning-phone-as-seen.png') });
    check('on a phone: nothing wider than it, both buttons a finger\'s size and in view', await t.page.evaluate(() => [document.documentElement.scrollWidth > innerWidth, [...document.querySelectorAll('.ds-warn .b')].every(e => { const b = e.getBoundingClientRect(); return b.height >= 43.5 && b.top >= 0 && b.bottom <= innerHeight - 56; })]), [false, true]); await t.ctx.close();
    t = await open(browser); await t.page.fill('#dsAddress', '12 Sample St'); await t.page.fill('#dsTown', 'Madeup'); await settle(t.page); await t.page.click('#dsGo'); await t.page.waitForSelector('#dsAsk .ds-title');
    check('no day: no Asana project, so no warning and no mark', [t.sent.length, 'notices_ok' in t.sent[0]], [1, false]); await t.ctx.close();
  }
  t = await open(browser, { asks: [stopped()], q: '?ask=a1', sw: 'on:FL' });
  check('no Try again where it is switched off, but it can be put away', await t.page.$$eval('[data-press]', x => x.map(b => b.innerText)), ['Put this away']); await t.ctx.close();
  t = await open(browser, { asks: [stopped()], q: '?ask=a1' }); await t.page.click('[data-press="away"]'); await t.page.waitForTimeout(200);
  check('Put this away: one call, over, and off the list', [t.calls, await t.page.$eval('#dsAsk', e => e.dataset.state), await vis(t.page, '#dsList')], [[['put_away_dev_request', 'a1']], 'cleared', false]);
  await t.ctx.close();
  t = await open(browser, { asks: [stopped()], q: '?ask=a1', who: JON });
  check('someone else\'s: Try again, but not Put this away', await t.page.$$eval('[data-press]', x => x.map(b => b.innerText)), ['Try again']); await t.ctx.close();
  t = await open(browser, { asks: [stopped()], q: '?ask=a1', who: MATT });
  check('the owner may put anyone\'s away', await t.page.$$eval('[data-press]', x => x.map(b => b.innerText)), ['Try again', 'Put this away']); await t.ctx.close();
  t = await open(browser, { asks: [stopped()], q: '?ask=a1', swAt: ago(20 * 60000) });
  check('Matt\'s computer is off: why there is no Try again', [/Matt’s computer isn’t running just now\. Try again when it is\./.test(await text(t.page, '#dsAsk')), await t.page.$('[data-press="retry"]') === null], [true, true]); await t.ctx.close();
  t = await open(browser, { asks: [maybe()], q: '?ask=a1', sw: null });
  check('Check stays when it is switched off', await t.page.$$eval('[data-press]', x => x.map(b => b.innerText)), ['Check Asana again']); await t.ctx.close();
  t = await open(browser, { asks: [maybe()], q: '?ask=a1', who: MATT, viewas: 'ops-nj-fl' });
  check('View as: the button drawn, disabled', [await off(t.page, '[data-press="check"]'), /Preview only/.test(await text(t.page, '#dsAsk'))], [true, true]); await t.ctx.close();
  t = await open(browser, { asks: [stopped()], q: '?ask=a1', who: KARL });
  check('Karl can\'t open a New Jersey one by its link', [await vis(t.page, '#dsAsk'), await vis(t.page, '#dsForm')], [false, true]); await t.ctx.close();

  /* ---------- Make its Asana project, on a development's page (7b) ---------- */
  {
    const DEV = '/workspace/job/', mine = x => Object.assign({ path: DEV, q: '?dev=12-sample-st', dev: {} }, x), made = ask({ id: 'd9', status: 'done', step: 'ready', dev_project_id: 'd9' });
    const proj = r => ask(Object.assign({ id: 'p1', ask: 'project', kind: null, address: null, town: null, dev_project_id: 'd9', start_on: '2027-03-01' }, r));
    const btn = t => vis(t.page, '#dpOpen');
    const look = async o => { const x = await open(browser, mine(o)); const v = await btn(x); await x.ctx.close(); return v; };
    check('started here: offered to the owner, Jonathan and James', [await look({ who: MATT, asks: [made] }), await look({ who: JON, asks: [made] }), await look({ asks: [made] })], [true, true, true]);
    check('never to marketing, an agent, or an ops manager of another market', [await look({ who: SYD, asks: [made] }), await look({ who: AGENT, asks: [made] }), await look({ who: KARL, asks: [made] }), await look({ who: AYUEN, asks: [made] })], [false, false, false, false]);
    check('here before: only when the switch says so', [await look({}), await look({ sw: 'on:NJ+existing' })], [false, true]);
    check('switched off, or on for Florida alone: not offered', [await look({ asks: [made], sw: null }), await look({ asks: [made], sw: 'on:FL' })], [false, false]);
    check('stale: nothing for one that was here before, unless the switch says so, or for an agent', [await look({ swAt: ago(16 * 60000) }), await look({ sw: 'on:NJ+existing', swAt: ago(16 * 60000) }), await look({ who: AGENT, asks: [made], swAt: ago(16 * 60000) }), await look({ asks: [made], sw: 'on:FL', swAt: ago(16 * 60000) })], [false, true, false, false]);
    t = await open(browser, mine({ asks: [made], swAt: ago(16 * 60000) })); check('stale: the button stays, shut, and says why', [await btn(t), await off(t.page, '#dpOpen'), await text(t.page, '#dpAway'), t.errors], [true, true, 'Matt\'s computer hasn\'t checked in, so its Asana project can\'t be made right now. Reload this page in a few minutes.', []]); await shot(t, '30b-development-page-quiet'); await t.ctx.close();
    check('one that has its project, is a possible return, finished or archived: not offered', [await look({ asks: [made], dev: { asana_project_gid: '55' } }), await look({ asks: [made], dev: { status: 'dormant' } }), await look({ asks: [made], dev: { status: 'finished' } }), await look({ asks: [made], dev: { archived_at: ago(1) } })], [false, false, false, false]);
    check('New York: never', await look({ who: MATT, sw: 'on:NJ,FL+existing', dev: { market: 'NYC' } }), false);
    t = await open(browser, mine({ asks: [made] })); p = t.page;
    check('no page errors on the development', t.errors, []);
    check('its line: what it is, then the town and the state, with no dot between them', (await p.$eval('.hd .sub', e => e.textContent)).replace(/\s+/g, ' ').trim(), 'House in Madeup, New Jersey');
    await shot(t, '30-development-page-offered');
    await p.click('#dpOpen');
    check('it asks for the day alone, and says Asana may email', [await p.$$eval('#devProjHost input', x => x.length), await off(p, '#dpGo'), await text(p, '#dpNote')], [1, true, 'This makes its Asana project from the template. You’ll see how many Asana notices that could send before it starts.']);
    await p.fill('#dpDate', '2047-03-01');
    check('a date too far off', [await off(p, '#dpGo'), await text(p, '#dpWhy')], [true, 'Pick a start day no more than two years back or five years ahead.']);
    await p.fill('#dpDate', '2026-03-01'); await p.dblclick('#dpGo');
    check('last year\'s year: asked about, and nothing sent', [await text(p, '#dpErr'), await off(p, '#dpGo'), t.sent.length], ['Is the year right? Construction starts: Mar 1, 2026. If it is, press Make the project again.', false, 0]);
    await p.waitForTimeout(1200); await p.click('#dpNo'); await p.click('#dpOpen'); await p.fill('#dpDate', '2026-03-01'); await p.click('#dpGo');
    check('Cancel, and the same day again: asked again, nothing sent', [/^Is the year right\?/.test(await text(p, '#dpErr')), t.sent.length], [true, 0]);
    await p.fill('#dpDate', '2027-03-01'); check('the question goes as the day is changed', await text(p, '#dpErr'), ''); await shot(t, '31-development-page-the-day');
    // any save, a late photo or Drive connecting draws the whole page again, and a save reads it again: the open form and its day stay
    await p.focus('#dpDate'); await p.evaluate(() => GVC_JP.redraw()); await p.waitForTimeout(200);
    check('the page drawn again: the form, its day and the focus stay', [await p.inputValue('#dpDate').catch(() => null), await off(p, '#dpGo'), await p.evaluate(() => document.activeElement.id)], ['2027-03-01', false, 'dpDate']);
    await p.evaluate(() => GVC_JP.reload()); await p.waitForTimeout(900);
    check('the page read again: the same', [await p.inputValue('#dpDate').catch(() => null), await off(p, '#dpGo')], ['2027-03-01', false]);
    { const wide = p.viewportSize(); await p.setViewportSize({ width: 390, height: 844 }); await p.waitForTimeout(400); const thin = await p.inputValue('#dpDate').catch(() => null); await p.setViewportSize(wide); await p.waitForTimeout(400);
      check('narrowed to a phone\'s width and back: the form and its day stay', [thin, await p.inputValue('#dpDate').catch(() => null)], ['2027-03-01', '2027-03-01']); }
    await p.dblclick('#dpGo'); await warned(p); await shot(t, '42-development-page-warning');
    check('the warning first: nothing sent', [t.sent.length, await vis(p, '#dpGo'), /up to about 110 Asana notices/.test(await text(p, '.ds-warn'))], [0, false, true]);
    await p.evaluate(() => GVC_JP.redraw()); await p.waitForTimeout(200); check('the page drawn again: the warning stays', [await vis(p, '[data-warn="yes"]'), t.sent.length], [true, 0]);
    await p.fill('#dpDate', '2027-03-02'); check('another day: it goes', [await p.$('.ds-warn') === null, await vis(p, '#dpGo')], [true, true]); await p.fill('#dpDate', '2027-03-01'); await p.click('#dpGo'); await warned(p); await p.waitForTimeout(750);
    await p.evaluate(() => { const b = document.querySelector('[data-warn="yes"]'); b.click(); b.click(); GVC_JP.redraw(); }); await p.waitForSelector('#devProjHost[data-ask]');
    await p.evaluate(() => GVC_JP.redraw()); await p.waitForTimeout(200); check('drawn again as it is sent, and after: how it is going, never the button again', [await btn(t), await p.$('#devProjHost[data-ask]') !== null], [false, true]);
    check('one ask, naming the development and the day', t.sent, [{ ask: 'project', market: 'NJ', dev_project_id: 'd9', start_on: '2027-03-01', name: '12 Sample St', notices_ok: true }]);
    check('and how it is going, in its place', [await vis(p, '#dpOpen'), /This starts in about a minute/.test(await text(p, '#devProjHost'))], [false, true]);
    Object.assign(t.asks[0], { status: 'working', step: 'making', sent_at: ago(1000) }); await p.waitForFunction(() => /Being made|You can leave this page/.test(document.getElementById('devProjHost').innerText));
    await shot(t, '32-development-page-being-made');
    Object.assign(t.asks[0], { status: 'done', project_gid: '800' }); await p.waitForFunction(() => /is ready/.test(document.getElementById('devProjHost').innerText));
    check('done: what is left to do in Asana', /Add it to Single Family Homes or Multi-Unit in Asana/.test(await text(p, '#devProjHost')), true);
    await shot(t, '33-development-page-done'); await t.ctx.close();
    t = await open(browser, mine({ asks: [proj({ status: 'failed', step: 'making', sent_at: ago(9e6), job_gid: '1' }), made], who: MATT }));
    check('one that may have been made: no second button, Check Asana again', [await btn(t), await vis(t.page, '#devProjHost [data-press="check"]')], [false, true]);
    await shot(t, '34-development-page-may-exist'); await t.page.click('[data-press="check"]'); await t.page.waitForTimeout(200);
    check('and it presses that', t.calls, [['check_dev_request', 'p1']]); await t.ctx.close();
    t = await open(browser, mine({ asks: [proj({ status: 'failed', step: 'making', message: 'x' }), made], who: MATT })); const before = [await btn(t), await t.page.$('#devProjHost[data-ask]') !== null];
    t.asks[0].status = 'cleared'; await t.page.evaluate(() => GVC_JP.reload()); await t.page.waitForTimeout(900);
    check('a stopped one put away elsewhere: the page read again offers it afresh', [before, await btn(t), t.errors], [[false, true], true, []]); await t.ctx.close();
    t = await open(browser, mine({ asks: [ask({ id: 'd9', status: 'failed', step: 'folder', dev_project_id: 'd9', message: 'x' })] }));
    check('one not finished being started: sent to where it is finished', [await btn(t), await text(t.page, '#devProjHost'), await t.page.$eval('#devProjHost a', a => a.getAttribute('href'))], [false, 'This development isn’t finished being started. See how it is going', '../start-development/?ask=d9']); await t.ctx.close();
    t = await open(browser, mine({ asks: [made], refuse: [400, 'may have been made'] })); await t.page.click('#dpOpen'); await t.page.fill('#dpDate', '2027-03-01'); await t.page.click('#dpGo'); await yes(t.page); await t.page.waitForTimeout(200);
    check('refused by the database: said in words, and nothing lost', [/may already have been made/.test(await text(t.page, '#dpErr')), await t.page.$eval('#dpDate', e => e.value)], [true, '2027-03-01']); await t.ctx.close();
    // somebody else pressed it first, for another day (P2-3): theirs is shown, and the page says whose it is and that this day isn't used
    { t = await open(browser, mine({ asks: [made], refuse: [409, 'duplicate key'] })); await t.page.click('#dpOpen'); await t.page.fill('#dpDate', '2027-03-01'); await t.page.click('#dpGo'); await warned(t.page);
      t.asks.unshift(proj({ status: 'waiting', step: null, start_on: '2027-04-05', asked_name: 'Sam Ops', asked_at: ago(60000) })); await yes(t.page); await t.page.waitForSelector('#devProjHost [data-joined]');
      check('asked for already by someone else: whose, and which day is used', [await text(t.page, '#devProjHost [data-joined]'), await btn(t)], ['Sam Ops already asked for this, with construction starting Apr 5, 2027. That is the day it will use, not Mar 1, 2027. Here is how it is going.', false]);
      await t.page.waitForTimeout(400); check('...and it stays as the card is read again', await vis(t.page, '#devProjHost [data-joined]'), true); await shot(t, '43-development-page-asked-already'); await t.ctx.close(); }
    t = await open(browser, mine({ asks: [proj({ status: 'failed', step: 'ready', message: 'x' }), made] })); await t.page.click('[data-press="retry"]'); await warned(t.page); const first = t.calls.length; await yes(t.page); await t.page.waitForTimeout(200);
    check('Try again here: the warning, then one call with the mark', [first, t.calls], [0, [['retry_dev_request', 'p1', true]]]); await t.ctx.close();
    t = await open(browser, mine({ dev: { slug: 'sample-place', facts: {} }, asks: [made] })); await t.page.click('#dpOpen'); await t.page.fill('#dpDate', '2027-03-01'); await t.page.click('#dpGo'); await warned(t.page);
    check('nothing says if it is a house or a building: no number', [/couldn’t be counted/.test(await text(t.page, '.ds-warn')), /\d/.test(await text(t.page, '.ds-warn'))], [true, false]); await t.ctx.close();
    t = await open(browser, mine({ who: MATT, viewas: 'ops-nj-fl', asks: [made] }));
    check('View as: drawn, disabled, and it says so', [await off(t.page, '#dpOpen'), /Preview only/.test(await text(t.page, '#devProjHost'))], [true, true]); await t.ctx.close();
    t = await open(browser, mine({ phone: true, asks: [made] })); await t.page.click('#dpOpen');
    check('on a phone: nothing wider than it, and a finger can press all of it', await t.page.evaluate(() => [document.documentElement.scrollWidth > innerWidth, [...document.querySelectorAll('#devProjHost .b, #devProjHost .inp')].every(e => e.getBoundingClientRect().height >= 43.5)]), [false, true]); await t.ctx.close();
  }

  /* ---------- a phone, and the words ---------- */
  t = await open(browser, { phone: true }); p = t.page;
  await p.click('#dsMarket [data-v="FL"]'); await p.click('#dsStart [data-v="yes"]'); await p.fill('#dsAddress', '11 Sample Way'); await settle(p);
  check('the form on a phone', await phoneOk(p), FINE);
  await p.click('#dsMarket [data-v="NJ"]'); await p.fill('#dsAddress', '30 Sample Ln'); await settle(p);
  check('and with its question', await phoneOk(p), FINE);
  await t.ctx.close();
  t = await open(browser, { phone: true, path: '/workspace/new-dev/' });
  check('the board on a phone: nothing wider than it, the button and links a finger can press', await t.page.evaluate(() => [document.documentElement.scrollWidth > innerWidth, document.getElementById('addTop').getBoundingClientRect().height >= 43.5]), [false, true]);
  await t.page.click('#ndTabs [data-v="pipe"]');
  check('and each "Start this development" in its pipeline', await t.page.evaluate(() => { const l = [...document.querySelectorAll('.nd-go')]; return [l.length > 0, l.every(e => e.getBoundingClientRect().height >= 43.5)]; }), [true, true]);
  await t.ctx.close();
  const said = JSON.stringify(Object.keys(R).map(k => typeof R[k] === 'function' ? R[k]('X') : R[k])) + fs.readFileSync(path.join(REPO, 'assets/js/dev-start.js'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  check('no "helper", "sync" or "DE" in the sentences', (said.match(/\bhelper\b|\bsync\b|\bDE\b/g) || []), []);

  await browser.close();
  failures.forEach(f => console.log('FAIL  ' + f));
  console.log(pass + ' passed, ' + failures.length + ' failed');
  process.exit(failures.length ? 1 : 0);
})().catch(e => { console.log('FAIL  the test itself stopped: ' + e.stack); process.exit(1); });
