/* ============================================================
   Browser tests for "Add a property/building" (workspace/add-place/, stage 9, Task 4) and the Resell page's link to it.
   Supabase is mocked by request interception (made-up rows; nothing real); the folder_requests table is a list the
   test moves along by hand, as Matt's desktop would. The second half is Start a listing (R6 part 1): the same page
   when the sync_state row 'start-listing' names a market, with the test's own answers for that row and for the
   buildings, houses and listings the form checks against.

     BASE=http://localhost:8090 node scripts/test-add-place.js
   ============================================================ */
'use strict';
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const BASE = process.env.BASE || 'http://localhost:8080';

let pass = 0;
const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}
const json = (r, status, body) => r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
// a listing's page goes by its slug, never its id: every row here has both, so a link built on the wrong one fails
const slugged = rows => (rows || []).map(x => Object.assign({ slug: 'slug-' + x.id }, x));
const NYC = { name: 'Ayuen', initials: 'AG', role: 'ops', market: 'NYC' };

async function open(browser, opts) {
  opts = opts || {};
  const ctx = await browser.newContext(Object.assign(process.env.SHOTS ? { deviceScaleFactor: 2 } : {}, opts.touch ? { viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true } : opts.phone ? { viewport: { width: 375, height: 812 } } : opts.viewport ? { viewport: opts.viewport } : process.env.SHOTW ? { viewport: { width: +process.env.SHOTW, height: 900 } } : {}));
  if (!opts.plain) await ctx.addInitScript(() => { try { localStorage.setItem('gvc.words.raw', '1'); } catch (e) { /* about:blank */ } });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: BASE });
  const page = await ctx.newPage();
  const errors = [], writes = [], reads = [], ids = [], T = { folder_requests: opts.requests || [] };
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(() => localStorage.setItem('gvc.props.session', JSON.stringify({ access_token: 't', refresh_token: 'r', expires_at: Date.now() + 1e8 })));
  await page.addInitScript(() => { window.__jobPollMs = 100; });
  if (opts.switchDown) await page.addInitScript(() => { window.__switchWaitMs = 200; });
  if (opts.slowMs) await page.addInitScript(ms => { window.__jobSlowMs = ms; }, opts.slowMs);
  if (opts.viewas) await page.addInitScript(k => sessionStorage.setItem('gvc.viewas', k), opts.viewas);
  await page.route('**/rest/v1/**', r => {
    const u = new URL(r.request().url()), table = u.pathname.split('/').pop().replace(/_seen$/, ''), m = r.request().method();
    if (m === 'GET') reads.push(table + decodeURIComponent(u.search));
    // Start a listing's own reads (the switch row and what the workspace already knows): the test's answers, nothing real
    if (table === 'sync_state' && /start-listing/.test(u.search) && opts.switchDown) return opts.switchDown === 'slow' ? null : json(r, 500, {});
    if (table === 'sync_state' && /start-listing/.test(u.search)) return json(r, 200, opts.sw ? [{ kind: 'start-listing', ok: opts.sw.ok !== false, detail: opts.sw.detail, checked_at: opts.sw.at || new Date().toISOString() }].concat(opts.pitch ? [{ kind: 'start-pitch', ok: true, detail: opts.pitch, checked_at: new Date().toISOString() }] : []) : []);
    if (table === 'sync_state' && /stage-write/.test(u.search)) return json(r, 200, (opts.back || ['stage-write']).map(k => ({ kind: k, ok: true, detail: 'on+back', checked_at: new Date().toISOString() })));
    if (table === 'buildings' && /select=id,label,market/.test(u.search)) return json(r, 200, opts.buildings || []);
    if (table === 'dev_projects') return json(r, 200, (opts.devs || []).filter(d => !/status=eq\.active/.test(u.search) || (d.status || 'active') === 'active'));
    if (table === 'places' && /select=address,town,market/.test(u.search)) return json(r, 200, opts.places || []);
    if (table === 'properties' && /asana_gid,core/.test(decodeURIComponent(u.search))) return json(r, 200, slugged(opts.props));
    if (table === 'properties' && /select=id,slug,label,drive_folder/.test(u.search)) return json(r, 200, slugged(opts.there));
    if (opts.near && /^(properties|pitches|dev_pipeline|asana_tasks)$/.test(table)) return json(r, 200, (opts.near[table] || []).filter(x => !x.market || q0(u).indexOf('market=eq.' + x.market) !== -1));   // what near-ask.js reads
    if (table === 'members') return json(r, 200, [opts.member || { name: 'Matt Bloomfield', initials: 'MB', role: 'owner', market: null }]);
    if (table === 'folder_requests' && m === 'POST') {
      const body = JSON.parse(r.request().postData() || '{}'), sent = body.id; delete body.id;   // its own number, new each time
      ids.push(sent); writes.push(body);
      if (opts.lost === 'before') return r.abort();   // never arrived
      if (opts.refuse) return json(r, 403, { code: '42501', message: 'new row violates row-level security policy' });
      const open = T.folder_requests.find(x => /waiting|working/.test(x.status) && x.market === body.market && x.address.toLowerCase() === body.address.toLowerCase() && String(x.unit || '') === String(body.unit || ''));
      if (open) return json(r, 409, { code: '23505', message: 'duplicate key' });
      const row = Object.assign({ id: opts.lost ? sent : 'fr' + (T.folder_requests.length + 1), status: 'waiting', asked_at: new Date().toISOString(), asked_name: 'Matt Bloomfield', message: null, result: {} }, body);
      T.folder_requests.unshift(row);
      if (opts.lost) return opts.lost === 500 ? json(r, 500, {}) : r.abort();   // saved, and the answer lost on the way
      return json(r, 201, [row]);
    }
    if (table === 'folder_requests') {
      const id = u.searchParams.get('id');
      return json(r, 200, T.folder_requests.filter(x => !id || 'eq.' + x.id === id));
    }
    return json(r, 200, []);
  });
  await page.route('**/auth/v1/user', r => json(r, 200, { id: 'u1', email: 'matt@example.com' }));
  await page.route('http://localhost:47610/**', r => r.abort());
  await page.goto(BASE + (opts.path || '/workspace/add-place/'), { waitUntil: 'networkidle' });
  await page.waitForTimeout(300);
  return { page, errors, writes, reads, ids, T, ctx };
}
const q0 = u => decodeURIComponent(u.search);
const text = (page, sel) => page.$eval(sel, e => e.textContent.replace(/\s+/g, ' ').trim()).catch(() => null);
const pressed = (page, sel) => page.$eval(sel, e => e.getAttribute('aria-pressed')).catch(() => null);
const visible = (page, sel) => page.$eval(sel, e => !e.hidden && e.getClientRects().length > 0).catch(() => false);

/* Parts: scripts/run-tests.js runs this file as SHARDS copies at once (SHARD=1/4 ... 4/4), each running the sections PART_OF
   gives it; with no SHARD every section runs, in order. A new section takes the next number and a shard here. */
const SHARDS = 4;
const PART_OF = [1, 2, 3, 4, 1, 3, 2];   // folder only · a listing ask, start to finish · the stops, the roles, narrow screens · a home that comes back · a unit typed in the address · a pitch · what may be here already
const SHARD = /^(\d+)\/(\d+)$/.exec(process.env.SHARD || '');
function part(n) {
  if (PART_OF[n] === undefined) throw new Error('section ' + n + ' has no shard in PART_OF');
  return !SHARD || PART_OF[n] === +SHARD[1];
}

(async () => {
  const browser = await chromium.launch();
  let t, p;
  const DAYS = require('../assets/js/asana-fix.js'), SOON = DAYS.nyDay(Date.now() + 4 * 864e5);   // a pitch's day, always a few days ahead: a fixed one would be asked about in time

  if (part(0)) {
  /* ---------- the page loads its words and markets first ---------- */
  t = await open(browser);
  p = t.page;
  check('no page errors', t.errors, []);
  check('words.js and markets.js load before the page\'s own script', await p.evaluate(() => {
    const src = [...document.scripts].filter(s => !/GVC_PANEL\.draw/.test(s.textContent)).map(s => s.getAttribute('src') || 'inline');   // the panel's own line comes first on every page
    const own = src.indexOf('inline'), w = src.findIndex(s => /words\.js$/.test(s)), m = src.findIndex(s => /markets\.js$/.test(s));
    return m >= 0 && w >= 0 && m < w && w < own;
  }), true);
  check('the form is up, the gate is not', [await visible(p, '#form'), await visible(p, '#gate')], [true, false]);
  check('a new page starts with no market chosen and Make the folder off', [await pressed(p, '[data-mkt="NYC"]'), await p.$eval('#apGo', b => [b.disabled, b.textContent.trim()])], ['false', [true, 'Make the folder']]);
  check('the path box asks for a market first', await text(p, '#apPath'), 'Pick a market.');

  /* ---------- the preview for each market ---------- */
  const preview = async (market, type, address, unit, town) => {
    await p.click('[data-mkt="' + market + '"]');
    await p.click('[data-type="' + type + '"]');
    await p.fill('#apAddress', address); await p.fill('#apUnit', unit || '');
    if (town !== undefined && await p.$('#apTown')) await p.fill('#apTown', town);
    return text(p, '#apPath');
  };
  const STARTERS = ', with Photos, Photos/1 Raw and Floorplan inside.';
  check('preview NYC: the building and the unit', await preview('NYC', 'resale', '153 E57', '8F'), 'This makes GVC - New York/Building Information/153 E57/8F' + STARTERS);
  check('preview NYC: no unit is the building', await preview('NYC', 'resale', '153 E57', ''), 'This makes GVC - New York/Building Information/153 E57' + STARTERS);
  check('preview NJ sale: asks for the town, no path yet, Make it off', [await preview('NJ', 'resale', '19 Colts Gait Ln', ''), !!(await p.$('#apTown')), await p.$eval('#apGo', b => b.disabled)],
    ['This market files a sale under its town: type the town.', true, true]);
  check('preview NJ sale: with the town', await preview('NJ', 'resale', '19 Colts Gait Ln', '', 'Colts Neck'), 'This makes GVC - New Jersey/1. Residential Sales/1. Resale/Colts Neck/19 Colts Gait Ln' + STARTERS);
  check('preview NJ rental: no town asked', [await preview('NJ', 'rental', '19 Colts Gait Ln', ''), await p.$('#apTown')], ['This makes GVC - New Jersey/Rentals/19 Colts Gait Ln' + STARTERS, null]);
  check('preview FL rental: lands in Resale', await preview('FL', 'rental', '200 E Boca Raton Rd', 'B'), 'This makes GVC - Florida/Resale/200 E Boca Raton Rd - B' + STARTERS);
  check('preview: an address that does not start with a number says so', await preview('FL', 'resale', 'Boca Raton Rd', ''), 'Start the address with its number, like 153 E57.');
  check('preview: a slash in the address is refused in plain words', (await preview('FL', 'resale', '12/14 Ocean Dr', '')).startsWith('That has a character a folder name can\'t hold'), true);
  await t.ctx.close();
  t = await open(browser, { plain: true });   // the plain words, as the team reads them
  p = t.page;
  await p.click('[data-mkt="NYC"]'); await p.fill('#apAddress', '153 E57');
  check('the page never says helper, DE or a check code', (await p.evaluate(() => document.body.innerText)).match(/\bhelper\b|\bDE\b|\bM\d{1,2}\b/i), null);
  await t.ctx.close();

  /* ---------- the role gate ---------- */
  for (const [role, may] of [['owner', true], ['admin', true], ['ops', true], ['ops', false], ['marketing', false], ['team', false], ['shared', false]]) {
    t = await open(browser, { member: { name: 'Some One', initials: 'SO', role, market: may && role === 'ops' ? 'NYC' : null } });
    // the shell refuses the page (data-page add-place, who-sees.js) for anyone who may not ask: main stays hidden and the refusal stands
    check('role ' + role + (may ? ' sees the form' : ' is refused by the shell, no form'), [await visible(t.page, '#form'), await visible(t.page, '#gate'), await visible(t.page, '.ws-refuse')], may ? [true, false, false] : [false, false, true]);
    await t.ctx.close();
  }
  t = await open(browser, { member: NYC });
  check('a person\'s own market is chosen for them', await pressed(t.page, '[data-mkt="NYC"]'), 'true');
  await t.ctx.close();

  /* ---------- a request: waiting, working, made, with Open folder and Copy Drive link ---------- */
  t = await open(browser);
  p = t.page;
  await p.click('[data-mkt="NYC"]'); await p.fill('#apAddress', '  153   E57 '); await p.fill('#apUnit', '8F');
  await p.click('#apGo');
  await p.waitForSelector('#apState');
  check('the request is the row the shared helper builds (spaces tidied, resale, no property)', t.writes, [{ market: 'NYC', type: 'resale', address: '153 E57', unit: '8F', town: null }]);
  check('waiting reads in plain words, no form, no Open folder', [await text(p, '#apState'), await p.$('#apGo'), await p.$('#apOpen')], ['Waiting to be made: 153 E57 - 8F', null, null]);
  t.T.folder_requests[0].status = 'working';
  await p.waitForFunction(() => /Making the folder/.test(document.getElementById('apState').textContent));
  check('working follows the request', await text(p, '#apState'), 'Making the folder: 153 E57 - 8F');
  Object.assign(t.T.folder_requests[0], { status: 'done', message: 'Made it.', result: { path: 'GVC - New York/Building Information/153 E57/8F', url: 'https://drive.google.com/drive/folders/NEWF' } });
  await p.waitForFunction(() => /^Made/.test(document.getElementById('apState').textContent));
  check('made: Open folder is a Drive link in a new tab, Copy Drive link is there',
    [await p.$eval('#apOpen', a => [a.textContent.trim(), a.getAttribute('href').split('?')[0], a.target, a.rel]), await text(p, '#apCopy')], [['Open folder', 'https://drive.google.com/drive/folders/NEWF', '_blank', 'noopener'], 'Copy Drive link']);
  check('made: the message shows, the link is ready so no "isn\'t ready"', await p.$$eval('[data-note]', e => e.map(x => x.textContent)), ['Made it.']);
  await p.click('#apCopy');
  await p.waitForFunction(() => /Copied/.test(document.getElementById('apCopied').textContent));
  check('Copy Drive link copies the link', await p.evaluate(() => navigator.clipboard.readText()), 'https://drive.google.com/drive/folders/NEWF');
  await p.click('#apAgain');
  check('Add another gives a clean form', [await p.inputValue('#apAddress'), await pressed(p, '[data-mkt="NYC"]')], ['', 'true']);
  await t.ctx.close();

  /* ---------- made, but Drive's link is not ready ---------- */
  t = await open(browser, { requests: [{ id: 'fr9', market: 'FL', type: 'resale', address: '5 Palm Way', unit: null, status: 'waiting', asked_at: new Date().toISOString(), message: null, result: {} }] });
  p = t.page;
  await p.click('[data-mkt="FL"]'); await p.fill('#apAddress', '5 Palm Way');
  await p.click('#apGo');
  await p.waitForSelector('#apState');
  check('asking again for a place already open shows that request, and says so (409)', [await text(p, '#apState'), (await text(p, '#apCopied')), t.writes.length], ['Waiting to be made: 5 Palm Way', 'This folder was already asked for. Here is where it stands.', 1]);
  Object.assign(t.T.folder_requests[0], { status: 'done', result: { path: 'GVC - Florida/Resale/5 Palm Way', url: null, asana: null } });
  await p.waitForFunction(() => /^Made/.test(document.getElementById('apState').textContent));
  check('made with no link yet: the sentence, and neither Open folder nor Copy Drive link', [await p.$$eval('[data-note]', e => e.map(x => x.textContent)), await p.$('#apOpen'), await p.$('#apCopy')], [['The Drive link isn\'t ready yet.'], null, null]);
  await t.ctx.close();

  /* ---------- a failure ---------- */
  t = await open(browser);
  p = t.page;
  await p.click('[data-mkt="NJ"]'); await p.click('[data-type="resale"]'); await p.fill('#apAddress', '19 Colts Gait Ln'); await p.fill('#apTown', 'Colts Neck');
  await p.click('#apGo');
  await p.waitForSelector('#apState');
  Object.assign(t.T.folder_requests[0], { status: 'failed', message: 'There\'s no Colts Neck folder under Resale yet. Make the town folder first.' });
  await p.waitForFunction(() => /^Not made/.test(document.getElementById('apState').textContent));
  check('a failure shows its message, in the bad colour, with Try again and no Open folder', [await p.$$eval('[data-note]', e => e.map(x => x.textContent)), await text(p, '#apAgain'), await p.$('#apOpen')],
    [['There\'s no Colts Neck folder under Resale yet. Make the town folder first.'], 'Try again', null]);
  await p.click('#apAgain');
  check('Try again keeps what was typed', [await p.inputValue('#apAddress'), await p.inputValue('#apTown')], ['19 Colts Gait Ln', 'Colts Neck']);
  await t.ctx.close();

  /* ---------- the database says no ---------- */
  t = await open(browser, { refuse: true });
  p = t.page;
  await p.click('[data-mkt="FL"]'); await p.fill('#apAddress', '5 Palm Way'); await p.click('#apGo');
  await p.waitForFunction(() => document.getElementById('apErr') && document.getElementById('apErr').textContent);
  check('a refusal reads as one plain sentence', await text(p, '#apErr'), 'Only the owner, admins and ops managers can make a folder.');
  await t.ctx.close();

  /* ---------- the Resell page's link ---------- */
  for (const [role, may] of [['owner', true], ['admin', true], ['ops', true], ['ops', false], ['marketing', false], ['team', false], ['shared', false]]) {
    t = await open(browser, { path: '/workspace/jobs/', member: { name: 'Some One', initials: 'SO', role, market: may && role === 'ops' ? 'NYC' : null } });
    check('Resell: ' + role + (may ? ' sees Add a property/building' : ' does not'), await t.page.$eval('#addPlace', a => [!a.hidden && a.getClientRects().length > 0, a.getAttribute('href')]), [may, '../add-place/']);
    await t.ctx.close();
  }
  t = await open(browser, { path: '/workspace/new-dev/' });
  check('New Dev has no such link', await t.page.$('#addPlace'), null);
  await t.ctx.close();

  /* ---------- 375 px ---------- */
  t = await open(browser, { phone: true });
  p = t.page;
  await p.click('[data-mkt="NJ"]'); await p.click('[data-type="resale"]'); await p.fill('#apAddress', '19 Colts Gait Ln');
  check('375 px: no sideways scroll', await p.evaluate(() => document.documentElement.scrollWidth <= 376), true);
  check('375 px: every control is 44 px or more', await p.evaluate(() => [...document.querySelectorAll('#form button, #form input, #form a.b')].filter(e => e.getClientRects().length)
    .map(e => { const r = e.getBoundingClientRect(); return [r.width >= 43.5 && r.height >= 43.5, e.id || e.textContent.trim()]; }).filter(x => !x[0])), []);
  check('375 px: nothing wider than the screen', await p.evaluate(() => { const W = document.documentElement.clientWidth, out = [];
    document.querySelectorAll('body *').forEach(e => { const r = e.getBoundingClientRect(); if (r.width && (r.right > W + 0.5 || r.left < -0.5)) out.push(e.tagName + '.' + e.className); }); return out; }), []);
  await p.screenshot({ path: process.env.SHOTS ? process.env.SHOTS + '/add-place-375.png' : undefined });
  await t.ctx.close();
  t = await open(browser, { path: '/workspace/jobs/', phone: true });
  check('375 px Resell: no sideways scroll, the link is 44 px', [await t.page.evaluate(() => document.documentElement.scrollWidth <= 376), await t.page.$eval('#addTop', a => { const r = a.getBoundingClientRect(); return [r.height >= 43.5, a.getAttribute('aria-label'), new URL(a.href).pathname]; })], [true, [true, 'Add a property/building', '/workspace/add-place/']]);
  await t.ctx.close();

  /* ---------- no em or en dash ---------- */
  t = await open(browser);
  await t.page.click('[data-mkt="NYC"]'); await t.page.fill('#apAddress', '153 E57');
  check('no em or en dash shown on the page', (await t.page.evaluate(() => document.body.innerText)).match(/[\u2013\u2014]/g), null);
  await t.ctx.close();

  }

  /* ==========================================================================================================
     Start a listing (R6 part 1). The switch is the sync_state row 'start-listing'; nothing writes it yet, so every
     answer here is the test's own. Off (no row, or a stale one) the page is the one tested above.
     ========================================================================================================== */
  const mine = (t, re) => t.reads.filter(x => re.test(x));
  const KNOWN = [/^buildings\?select=id,label,market/, /^places\?select=address,town,market/, /^properties\?select=id,slug,label,kind,stage,market,side,asana_gid,core->>address/];
  const YEAR = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric' }).format(new Date());
  const ON_NYC = { detail: 'on:NYC' }, ON_ALL = { detail: 'on:NYC,NJ,FL' };
  const BUILDINGS = [{ id: 'b1', label: '1 Test St', market: 'NYC' }, { id: 'b2', label: '1 Test St', market: 'NYC' }, { id: 'b3', label: '12 Test Ave', market: 'NYC' }, { id: 'b4', label: null, market: 'NYC' }, { id: 'b5', label: '1 Test Blvd', market: 'FL' }];
  const PLACES = [{ address: '1 Test Ln', town: 'Testville', market: 'NJ' }, { address: '1 Test Ln', town: 'Testville', market: 'NJ' }, { address: '1 Test Ct', town: 'Otherton', market: 'NJ' }, { address: '1 Test Way', town: null, market: 'FL' }];
  let dealN = 0;
  const deal = o => Object.assign({ id: 'p' + (++dealN), label: '1 Test St - 4A', kind: 'sale', stage: 'Live', market: 'NYC', side: 'list', asana_gid: '1200000000000001', address: '1 Test St', unit: '4A', city: null }, o);
  const startForm = async (p, o) => {
    o = o || {};
    if (o.market) await p.click('[data-mkt="' + o.market + '"]');
    if (o.type) await p.click('[data-type="' + o.type + '"]');
    await p.selectOption('#apLead', { index: 1 });   // first: an address already here takes the rest of the form away
    await p.fill('#apAddress', o.address === undefined ? '1 Test St' : o.address); if (o.unit !== null) await p.fill('#apUnit', o.unit === undefined ? '4A' : o.unit); else await p.dispatchEvent('#apAddress', 'change');   // null: the unit is in the address, and the form moves it
    if (o.town !== undefined) await p.fill('#apTown', o.town);
    return p.inputValue('#apLead');
  };
  const lines = p => p.$$eval('#apSteps li', e => e.map(x => x.dataset.state + ':' + x.querySelector('.ap-step').textContent));
  const put2 = async (p, a) => { await p.fill('#apAddress', a); await p.dispatchEvent('#apAddress', 'change'); return townIn(p); };
  // the Town box's words, or null where there is no box (inputValue would wait 30 s for one)
  const townIn = p => p.evaluate(() => { const b = document.getElementById('apTown'); return b ? b.value : null; });
  const goState = p => p.$eval('#apGo', b => [b.disabled, b.textContent.trim()]);
  // what a screen reader is told beside each line, and whether those words are kept off the screen without being hidden from it
  const said = p => p.$$eval('#apSteps [data-said]', e => e.map(x => x.textContent));
  const saidUnseen = p => p.$$eval('#apSteps [data-said]', e => e.length === 3 && e.every(x => { const c = getComputedStyle(x), r = x.getBoundingClientRect(); return c.position === 'absolute' && r.width <= 1 && r.height <= 1 && c.display !== 'none' && c.visibility !== 'hidden' && !x.closest('[aria-hidden]'); }));
  const SAID = { done: 'Done', doing: 'In progress', wait: 'Waiting', failed: 'Not made' };
  // a request that fails with nothing to say for itself (the page's own fallback sentence)
  const failSend = async p => { await p.evaluate(() => { window.GVC_FOLDER_ASK.send = () => Promise.reject({}); }); await p.click('#apGo'); await p.waitForFunction(() => document.getElementById('apErr') && document.getElementById('apErr').textContent); return text(p, '#apErr'); };
  const swReads = t => mine(t, /^sync_state\?kind=in\.\(start-listing/).length;

  if (part(1)) {
  /* ---------- switch off: today's page, one small read, nothing else ---------- */
  t = await open(browser);
  p = t.page;
  check('off: the switch is read once, by its kind', mine(t, /^sync_state\?/).filter(x => /start-listing/.test(x)), ['sync_state?kind=in.(start-listing,start-pitch)&select=kind,checked_at,ok,detail']);
  check('off: the buildings, houses and listings are not read', KNOWN.map(re => mine(t, re).length), [0, 0, 0]);
  await p.click('[data-mkt="NYC"]');
  check('off: the title, the lead line, the fields in their order and the button are today\'s', [await text(p, 'h1'), (await text(p, '#apIntro')).slice(0, 44), await p.$$eval('#form .lbl', e => e.map(x => x.textContent)), await goState(p), await p.$('select'), await p.$('#apSug'), await p.$('#apStop'), await p.getAttribute('#form', 'aria-label')],
    ['Add a property/building', 'For a building or property with no listing y', ['Market', 'Sale or rental', 'Address', 'Unit', 'Where it goes'], [true, 'Make the folder'], null, null, null, 'Add a property/building']);
  await p.fill('#apAddress', '1 Test St');
  check('off: the hint under the address is today\'s, the new form\'s own lines are not there, and a request that fails with no reason says today\'s sentence',
    [await p.$$eval('#form .ap-hint', e => e.map(x => x.textContent)), await p.$('#apHow'), await p.$('#apNeed'), await p.getAttribute('#apGo', 'aria-describedby'), await failSend(p)],
    [['Write the address as Asana does. Leave the unit blank for a house or a whole building.'], null, null, null, 'The request didn\'t go through.']);
  check('the page\'s description is true with the switch off or on, and promises no Asana task', await p.$eval('meta[name="description"]', m => m.content), 'Make the Drive folder for a building or property, or start a new listing where that is switched on.');
  await t.ctx.close();
  t = await open(browser, { sw: { detail: 'on:NYC', at: new Date(Date.now() - 16 * 60000).toISOString() }, buildings: BUILDINGS });
  await t.page.click('[data-mkt="NYC"]');
  check('off: a switch gone quiet says new listings are paused in its own market, and nowhere else', [await (async () => { await t.page.click('[data-mkt="NYC"]'); return /^New listings and pitches are paused.*Reload this page in a few minutes.*still ask for only a folder/.test(await text(t.page, '#apPaused')) && !(await t.page.$('#apWhat')); })(), await (async () => { await t.page.click('[data-mkt="NJ"]'); const n = await t.page.$('#apPaused'); await t.page.click('[data-mkt="NYC"]'); return n; })()], [true, null]);
  check('off: a switch row older than 15 minutes reads as off', [await text(t.page, 'h1'), await goState(t.page), KNOWN.map(re => mine(t, re).length)], ['Add a property/building', [true, 'Make the folder'], [0, 0, 0]]);
  await t.ctx.close();
  for (const [name, sw] of [['says off', { detail: 'off' }], ['is not ok', { detail: 'on:NYC', ok: false }], ['names no market the workspace knows', { detail: 'on:CT' }], ['says on with no market', { detail: 'on' }]]) {
    t = await open(browser, { sw });
    await t.page.click('[data-mkt="NYC"]');
    check('off: a switch row that ' + name + ' reads as off', [await text(t.page, 'h1'), (await goState(t.page))[1]], ['Add a property/building', 'Make the folder']);
    await t.ctx.close();
  }

  /* ---------- switch on for New York only: the other markets keep today's fields and button ---------- */
  t = await open(browser, { sw: ON_NYC, buildings: BUILDINGS, places: PLACES });
  p = t.page;
  check('on: no page errors', t.errors, []);
  check('on: the three reads are made once each, ordered and capped at 1,000; houses are asked for only where a market files by house; closed stages are left out',
    KNOWN.map(re => mine(t, re)), [['buildings?select=id,label,market&order=label.asc&limit=1000'], ['places?select=address,town,market&market=in.(NJ,FL)&order=address.asc&limit=1000'],
      ['properties?select=id,slug,label,kind,stage,market,side,asana_gid,core->>address,core->>unit,core->>city,drive_folder,folder_state,dev_project_id,found:match->list,sale_rent:asana->fields->>Sale/Rent&stage=not.in.(Sold,Rented,"Off market",Archived)&order=id.asc&limit=1000']]);
  await p.click('[data-mkt="NJ"]');
  check('on for NYC: New Jersey still gets today\'s page', [await text(p, 'h1'), await p.$$eval('#form .lbl', e => e.map(x => x.textContent)), (await goState(p))[1], await p.$('select')], ['Add a property/building', ['Market', 'Sale or rental', 'Address', 'Unit', 'Town', 'Where it goes'], 'Make the folder', null]);
  await p.fill('#apAddress', '1 Test Ln'); await p.fill('#apTown', 'Testville'); await p.click('#apGo');
  await p.waitForSelector('#apState');
  check('on for NYC: a New Jersey ask is the folder-only row, with no listing asked for, and reads as a folder ask', [t.writes, await text(p, '#apState'), await p.$('#apSteps')], [[{ market: 'NJ', type: 'resale', address: '1 Test Ln', unit: null, town: 'Testville' }], 'Waiting to be made: 1 Test Ln', null]);
  await t.ctx.close();

  t = await open(browser, { sw: ON_NYC, buildings: BUILDINGS, places: PLACES, plain: true, viewport: { width: +process.env.SHOTW || 1280, height: 900 } });
  p = t.page;
  await p.click('[data-mkt="NYC"]');
  check('on: New York gets Start a listing: the title, the lead line, the fields top to bottom, the button off until it can go', [await text(p, 'h1'), (await text(p, '#apIntro')).slice(0, 20), await p.getAttribute('#form', 'aria-label'), await p.$$eval('#form .lbl', e => e.map(x => x.textContent)), await goState(p)],
    ['Add a property/building', 'Starts a new listing', 'Add a property/building', ['Market', 'What to add', 'Sale or rental', 'Address', 'Unit', 'Point person', 'Where it goes'], [true, 'Start the listing']]);
  check('on: under the Address and Unit row come how to write an address, the matches, then what is already here', [await p.$$eval('#form .ap-form > *', e => { const i = e.findIndex(x => x.classList.contains('ap-two')); return e.slice(i + 1, i + 6).map(x => x.id); }), await text(p, '#apHow')],
    [['apUnitAsk', 'apHow', 'apSug', 'apHere', 'apBack'], 'Start with the street number, like 153 E57. Leave Unit blank for a house or a whole building.']);
  check('on: with more than the point person missing, the button gives no reason yet', [await text(p, '#apNeed'), await visible(p, '#apNeed')], ['', false]);
  check('on: the point person list starts unchosen and offers only people of that market or every market, each an agent Asana can name',
    await p.$$eval('#apLead option', (o, mk) => [o[0].value, o[0].textContent, o.length > 2, [...o].slice(1).every(x => { const a = window.GVC_AGENT(x.value); return a && (!a.market || a.market === mk) && Object.values(window.GVC_ROSTER_INITIALS).includes(a.id) && x.textContent === a.name; })], 'NYC'), ['', 'Choose an agent', true, true]);
  /* the list under the address */
  check('on: nothing is suggested before two letters', [await p.$('#apSug button'), await p.evaluate(() => getComputedStyle(document.getElementById('apSug')).display)], [null, 'none']);
  await p.fill('#apAddress', '1 te');
  check('on: buildings the workspace knows in this market that match, a repeat shown once, another market\'s left out', [await text(p, '#apSugL'), await p.$$eval('#apSug button', e => e.map(x => x.textContent))], ['Did you mean', ['1 Test St']]);
  await p.fill('#apAddress', 'test');
  check('on: a match anywhere in the address counts', await p.$$eval('#apSug button', e => e.map(x => x.textContent)), ['1 Test St', '12 Test Ave']);
  await p.click('#apSug button >> nth=1');
  check('on: picking one fills the address as stored, moves on to the unit, and the list goes', [await p.inputValue('#apAddress'), await p.evaluate(() => document.activeElement.id), await p.$('#apSug button')], ['12 Test Ave', 'apUnit', null]);
  await p.fill('#apAddress', '77 New St');
  check('on: an address the workspace has never seen is always allowed', [await p.$('#apSug button'), await text(p, '#apPath')], [null, 'GVC - New York/Building Information/77 New St']);
  check('on: a listing never says "This makes"; it says a year folder is made if the home has one, by the kind chosen', [await text(p, '#apInside'), await (async () => { await p.click('[data-type="rental"]'); const x = await text(p, '#apInside'); await p.click('[data-type="resale"]'); return x; })()],
    ['If there is already a folder for this home, the new one gets its own ' + YEAR + ' listing folder inside it.', 'If there is already a folder for this home, the new one gets its own ' + YEAR + ' rental folder inside it.']);
  /* the button */
  await p.fill('#apUnit', '4A');
  check('on: with only the point person missing the button stays off and says why right under it, and the button is tied to that sentence',
    [(await goState(p))[0], await text(p, '#apNeed'), await visible(p, '#apNeed'), await p.getAttribute('#apGo', 'aria-describedby'), await p.evaluate(() => document.getElementById('apNeed').getBoundingClientRect().top - document.getElementById('apGo').getBoundingClientRect().bottom < 20)],
    [true, 'Choose the point person to start.', true, 'apNeed apMail', true]);
  const lead = await startForm(p, { address: '1 Test' });
  await p.focus('#apLead');
  check('on: an address with no word for its street is asked about, with the suggestion beside it', [(await goState(p))[0], await text(p, '#apSureQ'), await p.$$eval('#apSug button', e => e.map(x => x.textContent))], [true, 'Is 1 Test only the street, with no town or unit in it? If not, correct it above.', ['1 Test St']]);
  await p.click('#apSureYes');
  check('on: with a point person it can go, and a longer stored address is still offered', [(await goState(p))[0], !!lead, await p.$$eval('#apSug button', e => e.map(x => x.textContent))], [false, true, ['1 Test St']]);
  check('on: once a point person is chosen the reason goes', [await text(p, '#apNeed'), await visible(p, '#apNeed')], ['', false]);
  if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + '/r6b-start-listing-form-' + (process.env.SHOTW || 1280) + '.png', fullPage: true });
  await p.fill('#apAddress', '1 Test St');
  await p.click('[data-type="rental"]');
  check('on: a redraw keeps what was typed and chosen', [await p.inputValue('#apAddress'), await p.inputValue('#apUnit'), await p.inputValue('#apLead'), (await goState(p))[0]], ['1 Test St', '4A', lead, false]);
  await p.click('#apGo');
  await p.waitForSelector('#apSteps');
  check('on: the row sent asks for a listing, with its point person and its kind', t.writes, [{ market: 'NYC', type: 'rental', address: '1 Test St', unit: '4A', town: null, start_listing: true, point_person: lead }]);
  /* the three lines */
  const row = t.T.folder_requests[0];
  check('lines: waiting, the first line is under way and says Drive can be slow', [await text(p, '#apState'), await lines(p), await text(p, '#apSteps li .ap-why'), await p.$('#apGo'), await p.$('#apAgain')],
    ['Starting the listing: 1 Test St, 4A', ['doing:Making the folder', 'wait:Make the Asana task', 'wait:Make the listing'], 'Drive can take a few minutes to hand back a new folder\'s link.', null, null]);
  check('lines: the list is what a screen reader hears: it is polite, each line carries its state in words kept off the screen, the dots are hidden from it, and the title is no status of its own',
    [await p.getAttribute('#apSteps', 'aria-live'), await said(p), await saidUnseen(p), await p.$$eval('#apSteps .ap-dot', e => e.length === 3 && e.every(x => x.getAttribute('aria-hidden') === 'true')), await p.getAttribute('#apState', 'role')],
    ['polite', ['In progress', 'Waiting', 'Waiting'], true, true, null]);
  check('lines: the running line\'s dot pulses slowly, and does not under reduced motion', [await p.$eval('#apSteps li[data-state="doing"] .ap-dot', e => getComputedStyle(e).animationName), await (async () => { await p.emulateMedia({ reducedMotion: 'reduce' }); const n = await p.$eval('#apSteps li[data-state="doing"] .ap-dot', e => getComputedStyle(e).animationName); await p.emulateMedia({ reducedMotion: 'no-preference' }); return n; })()], ['ap-pulse', 'none']);
  check('lines: while it runs, the line right under them says the page can be left', [await text(p, '#apLeave'), await p.$eval('#apSteps', e => e.nextElementSibling.firstElementChild.id)], ['You can leave this page. It carries on.', 'apLeave']);
  await p.evaluate(() => { document.getElementById('apSteps').__kept = true; document.querySelector('#apSteps li:nth-child(3)').firstElementChild.__kept = true; });
  const kept = () => p.evaluate(() => [document.getElementById('apSteps').__kept === true, document.querySelector('#apSteps li:nth-child(3)').firstElementChild.__kept === true]);
  const step = async (patch, want) => { Object.assign(row, patch); await p.waitForFunction(w => [...document.querySelectorAll('#apSteps li')].map(x => x.dataset.state).join() === w, want); return lines(p); };
  check('lines: working is the same line', await step({ status: 'working' }, 'doing,wait,wait'), ['doing:Making the folder', 'wait:Make the Asana task', 'wait:Make the listing']);
  check('lines: folder made, the Asana task under way', await step({ step: 'folder' }, 'done,doing,wait'), ['done:Folder made', 'doing:Making the Asana task', 'wait:Make the listing']);
  check('lines: a change is made inside the list that is already there (one drawn again is never announced), a line that did not change is left alone, and the words follow', [await kept(), await said(p), await text(p, '#apLeave')], [[true, true], ['Done', 'In progress', 'Waiting'], 'You can leave this page. It carries on.']);
  if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + '/r6b-start-listing-progress-' + (process.env.SHOTW || 1280) + '.png', fullPage: true });
  Object.assign(row, { step: 'sending' }); await p.waitForTimeout(350);
  check('lines: while the task is being asked for the lines stay as they are', await lines(p), ['done:Folder made', 'doing:Making the Asana task', 'wait:Make the listing']);
  check('lines: task made, the listing under way', await step({ step: 'task', task_gid: '1200000000000009' }, 'done,done,doing'), ['done:Folder made', 'done:Asana task made', 'doing:Making the listing']);
  check('lines: the page never shows the task\'s id or a step\'s inside word', (await p.evaluate(() => document.getElementById('form').innerText)).match(/1200000000000009|sending|task_gid/), null);
  check('lines: all three done, then Open the listing', [await step({ step: 'listing', status: 'done', listing_id: '11111111-2222-3333-4444-555555555555', result: { path: 'GVC - New York/Building Information/1 Test St/4A', url: 'https://drive.google.com/drive/folders/NEWF' } }, 'done,done,done'),
    await text(p, '#apState'), await p.$eval('#apListing', a => [a.textContent.trim(), a.getAttribute('href'), a.target]), await text(p, '#apAgain')],
    [['done:Folder made', 'done:Asana task made', 'done:Listing made'], 'Listing ready: 1 Test St, 4A', ['Open the listing', '../job/?listing=11111111-2222-3333-4444-555555555555', ''], 'Start another']);
  check('lines: at the end it is still the same list, every line says Done, and the line about leaving has gone', [(await kept())[0], await said(p), await p.$('#apLeave')], [true, ['Done', 'Done', 'Done'], null]);
  if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + '/r6b-start-listing-done-' + (process.env.SHOTW || 1280) + '.png', fullPage: true });
  check('lines: done, one quiet line under the three lines says the checklist is in Asana and the team has been emailed', [await text(p, '#apDoneNote'), await p.$eval('#apSteps', e => e.nextElementSibling.firstElementChild.id)], ['The checklist is in Asana and your teammates have been emailed.', 'apDoneNote']);
  await p.click('#apAgain');
  check('lines: Start another gives a clean form, the market kept', [await p.inputValue('#apAddress'), await p.inputValue('#apLead'), await pressed(p, '[data-mkt="NYC"]'), await text(p, 'h1')], ['', '', 'true', 'Add a property/building']);
  await t.ctx.close();

  /* ---------- a line that fails ---------- */
  for (const [at, want] of [[null, ['failed:The folder was not made', 'wait:Make the Asana task', 'wait:Make the listing']], ['task', ['done:Folder made', 'done:Asana task made', 'failed:The listing is not ready']]]) {
    t = await open(browser, { sw: ON_NYC, member: NYC });
    p = t.page;
    const who = await startForm(p);
    await p.click('#apGo'); await p.waitForSelector('#apSteps');
    Object.assign(t.T.folder_requests[0], { status: 'failed', step: at, message: 'Look in Asana for this listing\'s task before trying again. Ask Matt.' });
    await p.waitForFunction(() => document.querySelector('#apSteps li[data-state="failed"]'));
    check('failed at ' + (at || 'the folder') + ': that line says why and what to do, with Try again', [await lines(p), await p.$$eval('#apSteps [data-note]', e => e.map(x => x.textContent)), await text(p, '#apState'), await text(p, '#apAgain'), await p.$('#apListing')],
      [want, ['Look in Asana for this listing\'s task before trying again. Ask Matt.'], 'Not finished: 1 Test St, 4A', 'Try again', null]);
    check('failed at ' + (at || 'the folder') + ': the failed line is told as Not made, in the same list, and the page no longer says it carries on', [await said(p), await p.getAttribute('#apSteps', 'aria-live'), await p.$('#apLeave')], [want.map(w => SAID[w.split(':')[0]]), 'polite', null]);
    await p.click('#apAgain');
    check('failed at ' + (at || 'the folder') + ': Try again keeps what was typed, and asks afresh with a new row', [await p.inputValue('#apAddress'), await p.inputValue('#apUnit'), await p.inputValue('#apLead'), (await goState(p))[0], await (async () => { await p.click('#apGo'); await p.waitForSelector('#apSteps'); return t.writes.length; })(), t.T.folder_requests.length],
      ['1 Test St', '4A', who, false, 2, 2]);
    await t.ctx.close();
  }

  t = await open(browser, { sw: ON_NYC, member: NYC });
  p = t.page;
  await startForm(p); await p.click('#apGo'); await p.waitForSelector('#apSteps');
  Object.assign(t.T.folder_requests[0], { status: 'failed', step: 'folder', message: null });
  await p.waitForFunction(() => document.querySelector('#apSteps li[data-state="failed"]'));
  check('failed with no reason given: the line says where it stopped and what to do', await p.$$eval('#apSteps [data-note]', e => e.map(x => x.textContent)), ['It stopped here. Try again, or ask Matt.']);
  await t.ctx.close();

  /* ---------- a request that stopped at 'sending': the task may have been made, so the page says only what the app said ---------- */
  t = await open(browser, { sw: ON_NYC, member: NYC });
  p = t.page;
  await startForm(p); await p.click('#apGo'); await p.waitForSelector('#apSteps');
  Object.assign(t.T.folder_requests[0], { status: 'failed', step: 'sending', message: 'The Asana task may have been made. Check Asana before trying again.' });
  await p.waitForFunction(() => document.querySelector('#apSteps li[data-state="failed"]'));
  check('failed at sending: its own message alone, and never "The Asana task was not made"', [await p.$$eval('#apSteps [data-note]', e => e.map(x => x.textContent)), (await p.evaluate(() => document.getElementById('form').innerText)).indexOf('was not made'), await lines(p)],
    [['The Asana task may have been made. Check Asana before trying again.'], -1, ['done:Folder made', 'failed:Make the Asana task', 'wait:Make the listing']]);
  check('failed at sending: no button of any kind is drawn (no Try again, no Start another), and it says how to find the task', [await p.$$eval('#form button, #form a.b', e => e.length), await p.$$eval('#apSteps [data-find]', e => e.map(x => x.textContent))],
    [0, ['Open Asana and search for this address. If the task is there, ask Matt to finish the listing.']]);
  check('failed at sending: the message is 15px in ink and the step name is not red', await p.evaluate(() => { const probe = document.body.appendChild(document.createElement('i')); probe.style.color = 'var(--ink)'; const ink = getComputedStyle(probe).color; probe.remove(); const w = document.querySelector('#apSteps li[data-state="failed"] .ap-why'), n = document.querySelector('#apSteps li[data-state="failed"] .ap-step'); return [getComputedStyle(w).fontSize, getComputedStyle(w).color === ink, getComputedStyle(n).color === ink]; }), ['15px', true, true]);
  if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + '/r6b-start-listing-failed-sending-' + (process.env.SHOTW || 1280) + '.png', fullPage: true });
  check('the half-made result a listing ask keeps while it runs is nothing to the page until it is done', await p.evaluate(() => [GVC_FOLDER_ASK.result({ status: 'working', result: { partial: true, path: 'x' } }), GVC_FOLDER_ASK.result({ status: 'failed', result: { partial: true, path: 'x' } }), GVC_FOLDER_ASK.result({ status: 'done', result: { path: 'x' } }), GVC_FOLDER_ASK.notes({ status: 'done', result: { partial: true, path: 'x' } })]),
    [{}, {}, { path: 'x' }, ['The Drive link isn\'t ready yet.']]);
  await t.ctx.close();
  t = await open(browser, { sw: ON_NYC, member: NYC });
  p = t.page;
  await startForm(p);
  check('the lead says Asana makes its usual checklist and tells the people on it, and the page waits nine minutes before the slow words', [await text(p, '#apIntro'), /window\.__jobSlowMs \|\| 540000/.test(fs.readFileSync(path.join(__dirname, '..', 'workspace', 'add-place', 'index.html'), 'utf8'))],
    ['Starts a new listing: its folder, its Asana task, then its page here, ready to fill in. How we name and file', true]);
  check('the email warning is its own line directly above the Start button, in ink, and the lead no longer says it', [await text(p, '#apMail'), await p.evaluate(() => { const m = document.getElementById('apMail'), g = document.getElementById('apGo'); return m.nextElementSibling.firstElementChild === g && getComputedStyle(m).color === getComputedStyle(document.querySelector('.ap-need')).color; }), /usual checklist|tells the people/.test(await text(p, '#apIntro'))],
    ['Asana will email your teammates on the listing\'s checklist. It takes a few minutes.', true, false]);
  await t.ctx.close();
  t = await open(browser, { sw: ON_NYC, member: NYC, requests: [{ id: 'fr9', market: 'NYC', type: 'resale', address: '1 Test St', unit: '4A', status: 'working', start_listing: true, point_person: 'some-agent', step: 'task', task_gid: 'g1', asked_at: new Date().toISOString(), message: null, result: { partial: true, path: 'x', url: 'https://u' } }] });
  p = t.page;
  await startForm(p); await p.click('#apGo'); await p.waitForSelector('#apSteps');
  check('join: Try again meeting a listing whose task is made and is still being finished says so, and shows no folder from the half-made result', [await text(p, '[data-joined]'), await p.$('#apOpen'), await lines(p)],
    ['This listing is still being made. Give it a few minutes.', null, ['done:Folder made', 'done:Asana task made', 'doing:Making the listing']]);
  await t.ctx.close();
  t = await open(browser, { sw: ON_NYC, member: NYC });
  p = t.page;
  await startForm(p); await p.click('#apGo'); await p.waitForSelector('#apSteps');
  Object.assign(t.T.folder_requests[0], { status: 'done', message: 'The listing was not started: starting listings is not on for this market.', result: { path: 'GVC - New York/Building Information/1 Test St/4A', url: 'https://drive.google.com/drive/folders/NEWF', asana: null } });
  await p.waitForFunction(() => /^Folder made/.test(document.getElementById('apState').textContent));
  check('done with no step and a message from the app: the page says that, not the switch\'s words', await p.$$eval('[data-note]', e => e.map(x => x.textContent)), ['The listing was not started: starting listings is not on for this market.']);
  await t.ctx.close();

  /* ---------- slow: nine minutes (shortened here), then the page stops waiting ---------- */
  t = await open(browser, { sw: ON_NYC, member: NYC, slowMs: 500 });
  p = t.page;
  await startForm(p); await p.click('#apGo'); await p.waitForSelector('#apSteps');
  check('slow: nothing is said before the time is up', await p.$('#apSlow'), null);
  await p.waitForSelector('#apSlow');
  check('slow: the sentence (in place of the line about leaving), the lines as they stood, and a way on', [await text(p, '#apSlow'), await p.$('#apLeave'), await lines(p), await text(p, '#apAgain')],
    ['This is taking longer than usual. You can leave; this page shows where it stands when you come back.', null, ['doing:Making the folder', 'wait:Make the Asana task', 'wait:Make the listing'], 'Start another']);
  const before = mine(t, /^folder_requests\?id=/).length;
  await p.waitForTimeout(400);
  check('slow: the page has stopped asking', mine(t, /^folder_requests\?id=/).length, before);
  await t.ctx.close();
  t = await open(browser, { member: NYC, slowMs: 300 });
  p = t.page;
  await p.fill('#apAddress', '1 Test St'); await p.click('#apGo'); await p.waitForSelector('#apState'); await p.waitForTimeout(600);
  t.T.folder_requests[0].status = 'working';
  await p.waitForFunction(() => /Making the folder/.test(document.getElementById('apState').textContent));
  check('slow: a folder-only ask is followed as it always was, with no time limit', [await text(p, '#apState'), await p.$('#apSlow')], ['Making the folder: 1 Test St', null]);
  await t.ctx.close();

  /* ---------- joining an open ask, and a request that ends with no listing ---------- */
  t = await open(browser, { sw: ON_NYC, member: NYC, requests: [{ id: 'fr7', market: 'NYC', type: 'resale', address: '1 Test St', unit: '4A', status: 'working', start_listing: false, asked_at: new Date().toISOString(), message: null, result: {} }] });
  p = t.page;
  await startForm(p); await p.click('#apGo');
  await p.waitForFunction(() => document.getElementById('apErr') && document.getElementById('apErr').textContent);
  const polls = mine(t, /^folder_requests\?id=/).length;
  await p.waitForTimeout(350);
  check('join: a folder already being made for the address is said plainly, the form stays, and nothing is waited for', [await text(p, '#apErr'), await p.$('#apSteps'), await p.$('#apState'), await p.inputValue('#apAddress'), mine(t, /^folder_requests\?id=/).length - polls],
    ['A folder is already being made for this address. Start the listing when it is done.', null, null, '1 Test St', 0]);
  await t.ctx.close();
  t = await open(browser, { sw: ON_NYC, member: NYC, requests: [{ id: 'fr8', market: 'NYC', type: 'resale', address: '1 Test St', unit: '4A', status: 'working', start_listing: true, point_person: 'some-agent', step: 'folder', asked_at: new Date().toISOString(), message: null, result: {} }] });
  p = t.page;
  await startForm(p); await p.click('#apGo'); await p.waitForSelector('#apSteps');
  check('join: a listing already asked for here is shown where it stands, and says so', [await lines(p), await text(p, '[data-joined]')], [['done:Folder made', 'doing:Making the Asana task', 'wait:Make the listing'], 'This listing was already asked for. Here is where it stands.']);
  await t.ctx.close();
  t = await open(browser, { sw: ON_NYC, member: NYC });
  p = t.page;
  await startForm(p); await p.click('#apGo'); await p.waitForSelector('#apSteps');
  Object.assign(t.T.folder_requests[0], { status: 'done', result: { path: 'GVC - New York/Building Information/1 Test St/4A', url: 'https://drive.google.com/drive/folders/NEWF', asana: null } });
  await p.waitForFunction(() => /^Folder made/.test(document.getElementById('apState').textContent));
  check('done with no step: the folder is there and the page says the listing was not started', [await text(p, '#apState'), await p.$$eval('[data-note]', e => e.map(x => x.textContent)), await p.$('#apSteps'), await p.$('#apListing'), await text(p, '#apOpen'), await text(p, '#apAgain')],
    ['Folder made: 1 Test St, 4A', ['The listing was not started: starting listings is switched off just now.'], null, null, 'Open folder', 'Start another']);
  await t.ctx.close();

  }

  if (part(2)) {
  /* ---------- the two stops ---------- */
  const stopFor = async (props, form, sw) => {
    const x = await open(browser, { sw: sw || ON_ALL, props, places: PLACES });
    await startForm(x.page, Object.assign({ market: 'NYC' }, form));
    const out = [await text(x.page, '#apStop'), (await goState(x.page))[0], await x.page.$eval('#apOpenIt', a => [a.textContent, a.getAttribute('href')]).catch(() => null)];
    await x.ctx.close();
    return out;
  };
  const CLEAR = ['', false, null], PITCH = ['This address is already a pitch. 1 Test St - 4A \u00b7 Sale', true, ['Open 1 Test St - 4A', '../job/?listing=slug-pt1']];
  {
    const x = await open(browser, { sw: ON_ALL });
    await startForm(x.page, { market: 'NYC', address: 'Test St' });
    check('stop: an address with no street number is asked for one, once, where the folder is told, and cannot go', [await text(x.page, '#apPath'), await text(x.page, '#apStop'), (await goState(x.page))[0]], ['Start the address with its number, like 153 E57.', '', true]);
    check('stop: and should the folder rule ever take one, the listing still does not start without a number', await x.page.evaluate(() => /if \(!\/\^\\d\/\.test\(a\)\) return \{ text: 'Start the address with its street number/.test([...document.scripts].map(s => s.textContent).join(''))), true);
    await x.ctx.close();
  }
  { const both = { id: 'live1', stage: 'Accepted offer', sale_rent: 'For Rent' }, OPEN = ['Open 1 Test St - 4A', '../job/?listing=slug-live1'];
    check('stop: held here as a sale while its Asana task says For Rent: neither a rental nor a sale starts again', [(await stopFor([deal(both)], { type: 'rental' }))[2], (await stopFor([deal(both)]))[2]], [OPEN, OPEN]);
    check('no stop: a sale whose task says For Sale stops no rental, nor one whose task says nothing', [(await stopFor([deal({ id: 'live1', sale_rent: 'For Sale' })], { type: 'rental' }))[2], (await stopFor([deal({ id: 'live1', sale_rent: null })], { type: 'rental' }))[2]], [null, null]); }
  for (const a of ['1 Test Street', '1 TEST ST.']) check('stop: the home typed as ' + a, (await stopFor([deal({ id: 'live1' })], { address: a }))[2], ['Open 1 Test St - 4A', '../job/?listing=slug-live1']);
  for (const [a, town] of [['10 Highway 35', 'Wall Twp'], ['10 NJ-35', 'Wall'], ['10 Rt. 35', 'Wall Township']]) check('stop: a New Jersey home on Route 35 typed as ' + a + ', ' + town, (await stopFor([deal({ id: 'live1', market: 'NJ', address: '10 Route 35', unit: null, city: 'Wall', label: '10 Route 35' })], { market: 'NJ', address: a, unit: null, town }))[2], ['Open 10 Route 35', '../job/?listing=slug-live1']);
  check('stop: a live listing of that kind at that address and unit: said, linked, and cannot go', await stopFor([deal({ id: 'live1' })]), ['This property already exists. 1 Test St - 4A \u00b7 Sale \u00b7 Live', true, ['Open 1 Test St - 4A', '../job/?listing=slug-live1']]);
  { const unit = o => deal(Object.assign({ id: 'live1', dev_project_id: 'd1', found: [{ code: 'M44', values: { lastSeen: '2026-12-01' } }] }, o)), said = async (o, dev) => { const x = await open(browser, { sw: ON_ALL, props: [unit(o)], places: PLACES, devs: dev === null ? [] : [Object.assign({ id: 'd1', house_listing_id: null, homes: null }, dev)] }); await startForm(x.page, { market: 'NYC' }); const r = (await text(x.page, '#apStop')).split(' \u00b7 ').pop(); await x.ctx.close(); return r; };
    check('stop: a unit Elliman has dropped is never said to be active; one still there, a house of its own, or one whose development can\'t be read, is', [await said({}), await said({ found: [] }), await said({ found: null }), await said({}, { homes: 2 }), await said({}, { house_listing_id: 'live1' }), await said({ dev_project_id: null }), await said({}, null)], ['Not on Elliman', 'Live', 'Live', 'Live', 'Live', 'Live', 'Live']); }
  for (const u of ['Penthouse A', 'PH-A', 'PH A', 'Apt PHA', '#PHA', 'Unit PH A']) check('stop: a penthouse we have, typed as ' + u, (await stopFor([deal({ id: 'live1', unit: 'PHA' })], { unit: u }))[2], ['Open 1 Test St - 4A', '../job/?listing=slug-live1']);
  for (const a of ['1 Test St, Penthouse A', '1 Test St - PH A', '1 Test St #PHA']) check('stop: the same in the address box: ' + a, (await stopFor([deal({ id: 'live1', unit: 'PHA' })], { address: a, unit: null }))[2], ['Open 1 Test St - 4A', '../job/?listing=slug-live1']);
  check('no stop: another penthouse there', (await stopFor([deal({ id: 'live1', unit: 'PHA' })], { unit: 'Penthouse B' }))[2], null);
  check('stop: the address and unit are compared as the sync compares them (spelling, "Apt")', await stopFor([deal({ id: 'live2', address: '1 Test Street', unit: 'Apt 4A', stage: 'In contract' })]).then(r => r[2]), ['Open 1 Test St - 4A', '../job/?listing=slug-live2']);
  check('stop: an older row that keeps its unit in the address line still counts', (await stopFor([deal({ id: 'live3', address: '1 Test St, Apt 4A', unit: null, stage: 'Prep' })]))[1], true);
  check('stop: another unit, the other kind, another market, our own purchase and a closed deal stop nothing',
    [await stopFor([deal({ unit: '5B' })]), await stopFor([deal({ kind: 'rental' })]), await stopFor([deal({ market: 'FL' })]), await stopFor([deal({ side: 'buy' })]), await stopFor([deal({ stage: 'Sold' }), deal({ stage: 'Archived' })])], [CLEAR, CLEAR, CLEAR, CLEAR, CLEAR]);
  check('stop: a rental stops a rental', (await stopFor([deal({ kind: 'rental' })], { type: 'rental' }))[1], true);
  check('stop: a pitch with its own Asana task stops it; a pitch with none does not (the sync turns it into the listing)', [await stopFor([deal({ id: 'pt1', stage: 'Pitch' })]), await stopFor([deal({ stage: 'Pitch', asana_gid: null })])], [PITCH, CLEAR]);
  check('stop: where a market files a sale under its town, another town\'s same address is not said to be here, only asked about, and the same town\'s is',
    [await stopFor([deal({ market: 'NJ', address: '1 Test Ln', unit: null, city: 'Otherton', label: '1 Test Ln' })], { market: 'NJ', address: '1 Test Ln', unit: '', town: 'Testville' }),
      (await stopFor([deal({ market: 'NJ', address: '1 Test Ln', unit: null, city: 'Testville NJ', label: '1 Test Ln' })], { market: 'NJ', address: '1 Test Ln', unit: '', town: 'Testville' }))[1]], [['', true, null], true]);

  {
    const x = await open(browser, { sw: ON_ALL, props: [deal({ id: 'live4' })] });
    await x.page.click('[data-mkt="NYC"]'); await x.page.fill('#apAddress', '1 Test St'); await x.page.fill('#apUnit', '4A');
    check('stop: the answer sits under the Address and Unit row, and while it shows the hint, the matches and everything that starts a listing are gone',
      [(await text(x.page, '#apStop')).slice(0, 29), await x.page.evaluate(() => { const r = s => document.querySelector(s).getBoundingClientRect(); return r('#apHere').top >= r('.ap-two').bottom && ['apHow', 'apSug', 'apRest', 'apBack'].every(i => !document.getElementById(i).getClientRects().length); }), await text(x.page, '#apNeed'), (await goState(x.page))[0]],
      ['This property already exists.', true, '', true]);
    await x.ctx.close();
  }

  /* ---------- houses: the suggestion fills the town too ---------- */
  t = await open(browser, { sw: ON_ALL, places: PLACES, buildings: BUILDINGS });
  p = t.page;
  await p.click('[data-mkt="NJ"]'); await p.fill('#apAddress', '1 test');
  check('houses: New Jersey suggests its houses with their towns, a repeat once, no building and no other market\'s house', await p.$$eval('#apSug button', e => e.map(x => x.textContent)), ['1 Test Ln, Testville', '1 Test Ct, Otherton']);
  await p.click('#apSug button >> nth=0');
  check('houses: picking one fills the address and the town as stored', [await p.inputValue('#apAddress'), await p.inputValue('#apTown'), await text(p, '#apPath')], ['1 Test Ln', 'Testville', 'GVC - New Jersey/1. Residential Sales/1. Resale/Testville/1 Test Ln']);
  await p.click('[data-mkt="FL"]'); await p.fill('#apAddress', '1 test');
  check('houses: Florida suggests its own', await p.$$eval('#apSug button', e => e.map(x => x.textContent)), ['1 Test Way']);
  await t.ctx.close();

  /* ---------- arriving with no market pressed ---------- */
  for (const [who, member, pick] of [['Matt', undefined, true], ['Jonathan', { name: 'Jonathan Conlon', initials: 'JC', role: 'admin' }, true], ['an ops manager with two markets', { name: 'Some One', initials: 'SO', role: 'ops', market: null, markets: ['NJ', 'FL'] }, true], ['an ops manager with one', NYC, false]]) {
    t = await open(browser, { sw: ON_ALL, member });
    p = t.page;
    check('arriving, ' + who + ': the page opens as the new form, with both choices' + (pick ? ' and no market chosen for them' : ', on their own market'),
      [(await goState(p)), await p.$$eval('#apWhat button', e => e.length), (await p.$$('#apMkt [aria-pressed="true"]')).length, await p.$eval('#apLead', s => s.options[0].textContent), await visible(p, '#apMail'), t.errors],
      [[true, 'Start the listing'], 2, pick ? 0 : 1, pick ? 'Choose a market first' : 'Choose an agent', !pick, []]);
    if (pick) {
      await p.fill('#apAddress', '12 Test Ave'); await p.click('#apWhatFolder');
      check('arriving, ' + who + ': Just a folder works before a market is pressed, and what was typed stays', [await goState(p), await p.inputValue('#apAddress')], [[true, 'Make the folder'], '12 Test Ave']);
      await p.click('#apWhatNew'); await p.click('[data-mkt="NJ"]');
      check('arriving, ' + who + ': a market pressed fills the agents and keeps the address', [await p.$eval('#apLead', s => s.options.length > 2), await p.inputValue('#apAddress')], [true, '12 Test Ave']);
    }
    await t.ctx.close();
  }
  t = await open(browser, { sw: ON_NYC });
  check('arriving, with only New York on: the short form until a market is pressed', [await goState(t.page), await t.page.$('#apWhat')], [[true, 'Make the folder'], null]);
  await t.ctx.close();

  /* ---------- just a folder in a state with towns: a listing in another town is not this property ---------- */
  t = await open(browser, { sw: ON_ALL, props: [deal({ id: 'fl1', market: 'FL', address: '12 Elm St', unit: null, city: 'Delray Beach', label: '12 Elm St' })] });
  p = t.page;
  await p.click('[data-mkt="FL"]'); await p.click('#apWhatFolder'); await p.fill('#apAddress', '12 Elm St'); await p.fill('#apTown', 'Delray Beach');
  check('just a folder in Florida: the town is asked, and the same town is already here', [(await text(p, '#apStop')).slice(0, 29), await visible(p, '#apGo')], ['This property already exists.', false]);
  await p.fill('#apTown', 'Boca Raton');
  check('just a folder in Florida: the same street in another town can be added', [await text(p, '#apStop'), await goState(p)], ['', [false, 'Make the folder']]);
  await t.ctx.close();

  /* ---------- who can lead one: everyone on the roster where Asana has no Point Person field ---------- */
  t = await open(browser, { sw: ON_ALL });
  for (const mk of ['NYC', 'NJ', 'FL']) {
    await t.page.click('[data-mkt="' + mk + '"]');
    check('point person, ' + mk + ': ' + (mk === 'NYC' ? 'only the people Asana can name by their initials' : 'everyone on the roster there, initials or not'), await t.page.$$eval('#apLead option', (o, m) => {
      const named = Object.values(window.GVC_ROSTER_INITIALS), want = window.GVC_ROSTER.filter(x => (!x.market || x.market === m) && (m !== 'NYC' || named.includes(x.id))).map(x => x.id);
      return JSON.stringify([...o].slice(1).map(x => x.value)) === JSON.stringify(want);
    }, mk), true);
  }
  await t.ctx.close();

  /* ---------- just a folder, where a listing can be started too ---------- */
  t = await open(browser, { sw: ON_NYC, member: NYC, props: [deal({ id: 'live5' })] });
  p = t.page;
  check('just a folder: New York offers both, a new listing first', await p.$$eval('#apWhat button', e => e.map(x => [x.textContent, x.getAttribute('aria-pressed')])), [['A new listing', 'true'], ['Only a Drive folder', 'false']]);
  await p.click('#apWhat [data-only="1"]'); await p.fill('#apAddress', '12 Test Ave');
  await p.fill('#apAddress', '1 Test St'); await p.fill('#apUnit', '4A');
  check('just a folder: a property that is already here says so here too, and no second folder can be asked for', [(await text(p, '#apStop')).slice(0, 29), await p.getAttribute('#apOpenIt', 'href'), (await goState(p))[0], await visible(p, '#apGo')], ['This property already exists.', '../job/?listing=slug-live5', true, false]);
  await p.focus('#apWhatNew'); await p.keyboard.press('Enter'); await p.focus('#apWhatFolder'); await p.keyboard.press('Enter');
  check('just a folder: the keyboard stays on the button pressed', await p.evaluate(() => document.activeElement.id), 'apWhatFolder');
  await p.fill('#apUnit', ''); await p.fill('#apAddress', '12 Test Ave');
  check('just a folder: the short form, with no point person and no listing promised', [await p.$('#apLead'), await p.$('#apMail'), await goState(p), await text(p, '#apIntro')], [null, null, [false, 'Make the folder'], 'For a building or property with no listing yet. This makes its folder on the shared drive by the filing rule. How we name and file']);
  await p.click('#apGo'); await p.waitForSelector('#apState');
  check('just a folder: the ask starts no listing', t.writes, [{ market: 'NYC', type: 'resale', address: '12 Test Ave', unit: null, town: null }]);
  await t.ctx.close();
  t = await open(browser, { sw: ON_NYC });
  await t.page.click('[data-mkt="NJ"]');
  check('just a folder: where no listing can be started there is no choice to make', await t.page.$('#apWhat'), null);
  await t.ctx.close();

  /* ---------- who gets it: each role, and under View as ---------- */
  for (const [role, may] of [['owner', true], ['ops', true], ['admin', true], ['marketing', false], ['team', false], ['shared', false]]) {
    t = await open(browser, { sw: ON_ALL, member: { name: 'Some One', initials: 'SO', role, market: 'NYC' } });
    check('on, role ' + role + (may ? ': the new form, the switch read once and the three reads' : ': refused by the shell, no form, and no read of the switch or of the three'),
      [await visible(t.page, '#form'), await visible(t.page, '.ws-refuse'), await visible(t.page, 'select#apLead'), swReads(t), KNOWN.map(re => mine(t, re).length)], may ? [true, false, true, 1, [1, 1, 1]] : [false, true, false, 0, [0, 0, 0]]);
    await t.ctx.close();
  }
  t = await open(browser, { sw: ON_ALL, viewas: 'agent-nyc' });
  check('View as an agent: refused as an agent is, and neither the switch nor the three are read', [await visible(t.page, '#form'), await visible(t.page, '.ws-refuse'), swReads(t), KNOWN.map(re => mine(t, re).length)], [false, true, 0, [0, 0, 0]]);
  await t.ctx.close();
  t = await open(browser, { sw: ON_ALL, viewas: 'ops-nyc' });
  check('View as New York\'s ops manager: the new form, on their market', [await text(t.page, 'h1'), await pressed(t.page, '[data-mkt="NYC"]'), (await goState(t.page))[1]], ['Add a property/building', 'true', 'Start the listing']);
  await startForm(t.page);
  check('View as: the whole form can be tried and says it is a preview, and nothing can be asked for', [await t.page.isDisabled('#apGo'), /Preview only/.test(await text(t.page, '#apRest')), t.writes], [true, true, []]);
  await t.ctx.close();

  /* ---------- the database says no; plain words; 390 and 375 px ---------- */
  t = await open(browser, { sw: ON_NYC, member: NYC, refuse: true });
  p = t.page;
  await startForm(p); await p.click('#apGo');
  await p.waitForFunction(() => document.getElementById('apErr') && document.getElementById('apErr').textContent);
  check('on: a refusal reads as one plain sentence, and the form stays', [await text(p, '#apErr'), await p.inputValue('#apAddress')], ['Only the owner, admins and ops managers can make a folder.', '1 Test St']);
  await t.ctx.close();
  t = await open(browser, { sw: ON_NYC, member: NYC });
  p = t.page;
  await startForm(p);
  check('on: a request that fails with no reason says so and what to do, and the form stays', [await failSend(p), await p.inputValue('#apAddress'), await p.$('#apSteps')], ['That didn\'t go through. Try again in a minute.', '1 Test St', null]);
  await t.ctx.close();
  for (const width of [390, 375]) {
    t = await open(browser, { sw: ON_NYC, member: NYC, plain: true, buildings: BUILDINGS, props: [deal({ id: 'live9', address: '12 Test Ave', unit: '4A', label: '12 Test Ave - 4A' })], viewport: { width, height: 1250 } });
    p = t.page;
    await p.fill('#apAddress', '1 Test'); await p.fill('#apUnit', '4A'); await p.selectOption('#apLead', { index: 1 });
    const fits = () => p.evaluate(() => { const W = document.documentElement.clientWidth, out = [];
      document.querySelectorAll('body *').forEach(e => { const r = e.getBoundingClientRect(); if (r.width && (r.right > W + 0.5 || r.left < -0.5)) out.push(e.tagName + '.' + e.className); }); return [document.documentElement.scrollWidth <= W + 1, out]; });
    const taps = () => p.evaluate(() => [...document.querySelectorAll('#form button, #form input, #form select, #form a.b')].filter(e => e.getClientRects().length)
      .map(e => { const r = e.getBoundingClientRect(); return [r.width >= 43.5 && r.height >= 43.5, e.id || e.textContent.trim()]; }).filter(x => !x[0]));
    check(width + ' px, the form with its suggestions: no sideways scroll, nothing wider than the screen, every control 44 px or more', [await fits(), await taps()], [[true, []], []]);
    if (process.env.SHOTS && width === 390) await p.screenshot({ path: process.env.SHOTS + '/start-listing-form-390.png', fullPage: true });
    await p.fill('#apAddress', '12 Test Ave');
    check(width + ' px, with a stop showing: still fits', [await fits(), (await text(p, '#apStop')).slice(0, 29)], [[true, []], 'This property already exists.']);
    check(width + ' px: the form never says helper, DE or a check code, shows no dash, and has no "Loading" on screen', (await p.evaluate(() => document.querySelector('main').innerText)).match(/\bhelper\b|\bDE\b|\bM\d{1,2}\b|[\u2013\u2014]|Loading/i), null);
    await p.fill('#apAddress', '1 Test St'); await p.click('#apGo'); await p.waitForSelector('#apSteps');
    Object.assign(t.T.folder_requests[0], { status: 'failed', step: 'folder', message: 'Asana did not answer. Try again in a few minutes.' });
    await p.waitForFunction(() => document.querySelector('#apSteps li[data-state="failed"]'));
    check(width + ' px, the three lines with one failed: fits, Try again is 44 px', [await fits(), await taps()], [[true, []], []]);
    check(width + ' px: the lines never say helper, DE or a check code, and show no dash', (await p.evaluate(() => document.querySelector('main').innerText)).match(/\bhelper\b|\bDE\b|\bM\d{1,2}\b|[\u2013\u2014]/i), null);
    if (process.env.SHOTS && width === 390) await p.screenshot({ path: process.env.SHOTS + '/start-listing-progress-390.png', fullPage: true });
    await t.ctx.close();
  }

  }

  /* ---------- a home that comes back (R7, D166) ---------- */
  if (part(3)) {
    const HOME = 'GVC - New York/Building Information/1 Test St/4A', LISTED = x => Object.assign({ id: 'L1', label: '1 Test St - 4A', kind: 'sale', stage: 'Prep', market: 'NYC', side: 'list', asana_gid: 'g', address: '1 Test St', unit: '4A', city: null, drive_folder: HOME, folder_state: 'linked', dev_project_id: null, created_at: '2026-12-01T00:00:00Z' }, x || {});
    const at = async (o, form) => { t = await open(browser, Object.assign({ sw: ON_ALL, member: NYC }, o)); p = t.page; await startForm(p, form); await p.waitForTimeout(150); return t; };
    const btn = () => text(p, '#apFreshGo');
    const SURE = [HOME, 'This makes a new, empty ' + YEAR + ' listing folder inside this one and points the listing at it.', 'Nothing is moved or deleted.', 'Photos and pieces already made will leave this page. Open them with Earlier files.'];
    const focus = () => p.evaluate(() => document.activeElement.id), sure = () => p.$$eval('#apSure p', e => e.map(x => x.textContent)), shown = ids => p.evaluate(ids => ids.filter(i => (document.getElementById(i) || { getClientRects: () => [] }).getClientRects().length), ids);
    const REST = ['apLead', 'apPath', 'apMail', 'apGo'];

    /* door A: the listing is already here */
    await at({ props: [LISTED()] });
    check('fresh: under the stop, the button; no inside sentence and no other hint while the stop stands', [await text(p, '#apStop'), await btn(), await text(p, '#apInside'), await text(p, '#apBack')], ['This property already exists. 1 Test St - 4A \u00b7 Sale \u00b7 Prep', 'Start a fresh folder', '', '']);
    check('fresh: nothing from Point person down while the listing is already here; Sale or rental stays', [await shown(REST.concat('apType')), await text(p, '#apFresh .lbl')], [['apType'], null]);
    await p.click('[data-type="rental"]');
    check('fresh: the other kind brings the rest back', await shown(REST), REST);
    await p.click('[data-type="resale"]');
    await p.fill('#apUnit', '9Z'); const other = await shown(REST); await p.fill('#apUnit', '4A');
    check('fresh: so does typing another unit, and typing it back takes it away', [other, await shown(REST)], [REST, []]);
    check('fresh: the two ways on, each with its button and its reason; Open is the main one', [await p.$$eval('.ap-ways > *', e => e.map(x => x.textContent.trim())), await p.$$eval('.ap-ways .b', e => e.map(x => x.classList.contains('primary')))],
      [['Open 1 Test St - 4A', 'To carry on with the listing that is here.', 'Start a fresh folder', 'For a new listing here. The files already there stay where they are.'], [true, false]]);
    if (process.env.SHOTS) for (const w of [1280, 390]) { await p.setViewportSize({ width: w, height: 900 }); await p.screenshot({ path: process.env.SHOTS + '/exists-' + w + '.png', fullPage: true }); }
    await p.setViewportSize({ width: 1280, height: 900 });
    await p.click('#apFreshGo');
    check('fresh: the question names the listing and takes the place of both ways', [await text(p, '#apStop'), await p.$('#apOpenIt')], ['Start a fresh folder for 1 Test St - 4A?', null]);
    check('fresh: the first press only says what will happen, and focus goes to it', [await sure(), await focus(), await p.$$eval('#apFresh button', e => e.map(x => x.textContent)), t.writes.length], [SURE, 'apSure', ['Make the fresh folder', 'Cancel'], 0]);
    await p.click('#apFreshNo');
    check('fresh: Cancel puts the button back, sends nothing', [await btn(), await p.$('#apSure'), t.writes.length], ['Start a fresh folder', null, 0]);
    await p.click('#apFreshGo'); await p.click('#apFreshYes'); await p.waitForSelector('#apState');
    check('fresh: one request, for this listing; the page keeps its title', [t.writes, await text(p, '#apState'), await text(p, 'h1')], [[{ market: 'NYC', type: 'resale', address: '1 Test St', unit: '4A', town: null, property_id: 'L1', fresh_folder: true }], 'Making a fresh folder. You can leave this page; it carries on.', 'Add a property/building']);
    check('fresh: focus is on that line, and the address is under it', [await focus(), await text(p, '#apPlace')], ['apState', '1 Test St - 4A']);
    Object.assign(t.T.folder_requests[0], { status: 'done', result: { path: HOME + '/' + YEAR + ' listing', url: 'https://drive.google.com/drive/folders/F', asana: null } });
    await p.waitForSelector('#apListing');
    check('fresh: made: the path and Open the listing, nothing else to press', [await text(p, '#form .ap-path'), await p.$$eval('#form a.b, #form button', e => e.map(x => [x.textContent.trim(), x.getAttribute('href')])), await text(p, 'h1'), t.errors], [HOME + '/' + YEAR + ' listing', [['Open 1 Test St - 4A', '../job/?listing=slug-L1']], 'Add a property/building', []]);
    check('fresh: made says what to do next; there is no Earlier files here, so it names none', await text(p, '#apState'), 'Fresh folder made. It starts empty: copy the new photos in, then make the pieces again.');
    await t.ctx.close();
    for (const [what, x, form] of [['past Prep', { stage: 'Live' }], ['a pitch stage', { stage: 'Pitch' }], ['not linked', { folder_state: 'unlinked' }], ['broken link', { folder_state: 'broken' }], ['no folder', { drive_folder: null }], ['a development\'s house', { dev_project_id: 'd1' }], ['already on this year\'s', { drive_folder: HOME + '/' + YEAR + ' listing' }], ['linked to the building', { drive_folder: 'GVC - New York/Building Information/1 Test St' }]]) {
      await at({ props: [LISTED(x)] });
      check('fresh: no button when ' + what, await btn(), null);
      await t.ctx.close();
    }
    await at({ props: [LISTED({ drive_folder: HOME + '/' + YEAR + ' Sale' })] });
    check('fresh: a hand-made "' + YEAR + ' Sale" does not hide it', await btn(), 'Start a fresh folder');
    await t.ctx.close();
    // a folder being made for the same address, for another listing: the sentence; for this one: where it stands
    const busyReq = x => [Object.assign({ id: 'fr8', market: 'NYC', type: 'rental', address: '1 Test St', unit: '4A', status: 'waiting', property_id: 'L1', message: null, result: {} }, x)];
    for (const [what, x, joined] of [['a plain folder ask', {}, false], ['a fresh one for this listing', { fresh_folder: true }, true]]) {
      await at({ props: [LISTED()], requests: busyReq(x) });
      await p.click('#apFreshGo'); await p.click('#apFreshYes'); await p.waitForFunction(j => j ? document.getElementById('apState') : (document.getElementById('apFreshErr') || {}).textContent, joined);
      check('fresh: a 409 from ' + what, joined ? await text(p, '#apCopied') : [await text(p, '#apFresh #apFreshErr'), await text(p, '#apErr') === '' && await focus() === 'apFreshErr' && await p.$('#apSure') !== null], joined ? 'This folder was already asked for. Here is where it stands.' : ['Another folder is being made for this address. Try again in a few minutes.', true]);
      await t.ctx.close();
    }
    t = await open(browser, { props: [LISTED()], member: NYC }); p = t.page;
    await p.fill('#apAddress', '1 Test St'); await p.fill('#apUnit', '4A');
    check('fresh: with Start a listing off the page is the folder-only one, with no such button', [await p.$('#apFresh'), await p.$('#apInside'), t.reads.filter(x => /^properties/.test(x) && !/stage=not\.is\.null/.test(x)).length], [null, null, 0]);
    await t.ctx.close();

    /* door B: an earlier listing at the address */
    const NOTE = (kind, apt) => 'This address has an earlier listing. The new one gets its own ' + YEAR + ' ' + kind + ' folder, inside the same ' + (apt ? 'apartment ' : '') + 'folder.', IF = k => 'If there is already a folder for this home, the new one gets its own ' + YEAR + ' ' + k + ' folder inside it.';
    const where = async () => [await text(p, '#apPath'), await text(p, '#apInside')];
    const OLD = x => LISTED(Object.assign({ id: 'O1', stage: 'Sold', created_at: '2019-01-01T00:00:00Z' }, x || {}));
    await at({ there: [OLD({ drive_folder: 'GVC - New York/Building Information/1 East Test/4A/2025 listing' })] });
    check('earlier listing: the path is its home folder, with the sentence', await where(), ['GVC - New York/Building Information/1 East Test/4A', NOTE('listing', true)]);
    check('earlier listing: one read, by the street number, 50 at most', mine(t, /^properties\?select=id,slug,label,drive_folder/), ['properties?select=id,slug,label,drive_folder,folder_state,kind,side,stage,created_at,core->>address,core->>unit,core->>city,dev_project_id,milestones,stage_source,asana_gid,off_why:asana->>offWhy,gone:asana->>gone&market=eq.NYC&core->>address=ilike.1 *&order=created_at.desc&limit=50']);
    await p.fill('#apAddress', '1 Test Street');
    check('earlier listing: typing on makes no second read for the number', [mine(t, /^properties\?select=id,slug,label,drive_folder/).length, (await where())[1]], [1, NOTE('listing', true)]);
    await p.click('#apGo'); await p.waitForSelector('#apSteps');
    Object.assign(t.T.folder_requests[0], { status: 'done', step: 'listing', listing_id: 'N1', result: { path: HOME + '/' + YEAR + ' listing', url: 'https://drive.google.com/drive/folders/F', olderFolder: HOME } });
    await p.waitForSelector('#apListing');
    check('earlier listing: the finished screen has the real path and says the older folder is untouched', [await text(p, '#apMade'), await text(p, '#apOlder')], [HOME + '/' + YEAR + ' listing', 'This address had an older folder. It is untouched, and the new listing has its own folder inside it.']);
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + '/r7-done.png', fullPage: true });
    await t.ctx.close();
    // another apartment's folder says how the building's folder is spelled
    t = await open(browser, { sw: ON_ALL, there: [OLD({ address: '12 West End Avenue', unit: '10E', drive_folder: 'GVC - New York/Building Information/12 WEA/10E/2026 Sale' })] }); p = t.page;
    await p.click('[data-mkt="NYC"]'); await p.fill('#apAddress', '12 West End Avenue'); await p.fill('#apUnit', '3G');
    await p.waitForFunction(() => /12 WEA/.test(document.querySelector('#apPath').textContent), null, { timeout: 5000 }).catch(() => {});
    check('one building, one folder: the path is in the building\'s own folder however the address is typed', await text(p, '#apPath'), 'GVC - New York/Building Information/12 WEA/3G');
    await t.ctx.close();
    for (const [what, x] of [['is not linked', { folder_state: 'unlinked' }], ['is linked to the building', { drive_folder: 'GVC - New York/Building Information/1 Test St' }], ['is another unit', { unit: '4B' }], ['is our own purchase', { side: 'buy' }]]) {
      await at({ there: [OLD(x)] });
      check('earlier listing: one that ' + what + ' gives the rule\'s path', await where(), [HOME, IF('listing')]);
      await t.ctx.close();
    }
    t = await open(browser, { sw: ON_ALL, there: [OLD({ market: 'NJ', address: '12 Elm St', unit: null, city: 'Wall', drive_folder: 'GVC - New Jersey/1. Residential Sales/1. Resale/Wall/12 Elm St' })] }); p = t.page;
    await p.click('[data-mkt="NJ"]'); await p.fill('#apAddress', '12 Elm St'); await p.fill('#apTown', 'Wall'); await p.waitForTimeout(150);
    const njSale = await where(); await p.click('[data-type="rental"]');
    check('earlier listing: a New Jersey house, no unit; a rental after a sale is told the rental path', [njSale, await where()], [['GVC - New Jersey/1. Residential Sales/1. Resale/Wall/12 Elm St', NOTE('listing', false)], ['GVC - New Jersey/Rentals/12 Elm St', IF('rental')]]);
    await t.ctx.close();
    const BACK = 'The earlier listing is off the market. If this is the same listing coming back, bring it back instead. Open 1 Test St - 4A';
    await at({ there: [OLD({ stage: 'Off market' })] });
    check('off market: the hint, with its link; the form can still go', [await text(p, '#apBack'), await p.$eval('#apBack a', a => a.getAttribute('href')), (await goState(p))[0]], [BACK, '../job/?listing=slug-O1', false]);
    await p.click('[data-type="rental"]');
    check('off market: not for the other kind', await text(p, '#apBack'), '');
    await t.ctx.close();
    const LOST = x => OLD(Object.assign({ stage: 'Archived', stage_source: 'Asana', asana_gid: '77', milestones: { pitchedOn: { on: '2019-01-01', planned: false } } }, x));
    await at({ there: [LOST()] });
    check('a pitch we lost: the page says so, with its link, and the form can still go', [await text(p, '#apBack'), await p.$eval('#apBack a', a => a.getAttribute('href')), (await goState(p))[0]], ['We pitched this home before and didn\'t win it. If we have it now, open it and bring the pitch back instead, so its dates stay on one page. Open 1 Test St - 4A', '../job/?listing=slug-O1', false]);
    await t.ctx.close();
    for (const [what, x] of [['added by mistake', { off_why: 'mistake' }], ['whose Asana task is gone', { gone: '2026-01-01' }], ['with no Asana task', { asana_gid: null }], ['archived by hand, which its page doesn\'t bring back', { stage_source: 'Matt' }], ['that was listed after all', { milestones: { pitchedOn: { on: '2019-01-01' }, listedOn: { on: '2019-02-01' } } }]]) {
      await at({ there: [LOST(x)] }); check('a pitch ' + what + ': nothing is said', await text(p, '#apBack'), ''); await t.ctx.close();
    }
    await at({ there: [OLD({ id: 'O2', created_at: '2024-01-01T00:00:00Z' }), OLD({ stage: 'Off market' })] });
    check('off market: not when a newer listing of the kind sold', await text(p, '#apBack'), '');
    await t.ctx.close();
    t = await open(browser, { sw: ON_ALL, there: [OLD({ market: 'NJ', address: '12 Elm St', unit: null, city: null, stage: 'Off market', drive_folder: 'GVC - New Jersey/1. Residential Sales/1. Resale/Wall/12 Elm St' })] }); p = t.page;
    await p.click('[data-mkt="NJ"]'); await p.fill('#apAddress', '12 Elm St'); await p.fill('#apTown', 'Brielle'); await p.waitForTimeout(150);
    check('off market outside New York: it is moved back in Asana; its link is 44 px', [await text(p, '#apBack'), await p.$eval('#apBack a', a => a.getBoundingClientRect().height >= 43.5)], ['The earlier listing is off the market. If this is the same listing coming back, move it back in Asana instead. Open 1 Test St - 4A', true]);
    await t.ctx.close();
    t = await open(browser, { sw: ON_ALL, back: ['stage-write', 'stage-write-nj'], there: [OLD({ market: 'NJ', address: '12 Elm St', unit: null, city: null, stage: 'Off market', drive_folder: 'GVC - New Jersey/1. Residential Sales/1. Resale/Wall/12 Elm St' })] }); p = t.page;
    await p.click('[data-mkt="NJ"]'); await p.fill('#apAddress', '12 Elm St'); await p.fill('#apTown', 'Brielle'); await p.waitForTimeout(150);
    check('off market in New Jersey with its switch on: it is brought back from its own page', /coming back, bring it back instead\./.test(await text(p, '#apBack')), true);
    check('an earlier listing with no town, linked in another town\'s folder, is not promised as the base', (await where())[0], 'GVC - New Jersey/1. Residential Sales/1. Resale/Brielle/12 Elm St');
    await t.ctx.close();
    // New Jersey and Florida (R11): the town, a house's example, what Asana does there
    const form = async (mkt, type) => { await p.click('[data-mkt="' + mkt + '"]'); await p.click('[data-type="' + type + '"]'); return [await text(p, '#apMail'), !!(await p.$('#apTown'))]; };
    t = await open(browser, { sw: ON_ALL }); p = t.page;
    const FL_SAYS = 'Asana adds the Florida team to the task, and they may be emailed. It also adds one step for its picture. It takes a few minutes.';
    check('R11: what Asana does is said for each market and kind, and the town is asked in New Jersey and Florida', [await form('NYC', 'resale'), await form('NYC', 'rental'), await form('NJ', 'resale'), await form('NJ', 'rental'), await form('FL', 'resale'), await form('FL', 'rental')],
      [['Asana will email your teammates on the listing\'s checklist. It takes a few minutes.', false], ['Asana will email your teammates on the listing\'s checklist. It takes a few minutes.', false], ['Asana adds its checklist and may email James, Ayuen, Sydney, Eric, Jonathan, Ilin, Matt and anyone following the task. It takes a few minutes.', true],
        ['Asana may add its checklist and email people. It takes a few minutes.', true], [FL_SAYS, true], [FL_SAYS, true]]);
    await p.fill('#apAddress', '12 Elm St');
    const neither = [await text(p, '#apNeed'), (await goState(p))[0]]; await p.fill('#apTown', 'Red Bank'); const noLead = await text(p, '#apNeed'); await p.fill('#apTown', '');
    check('R11: with the town and the point person both missing, the town is asked for first', [neither, noLead], [['Type the town to start.', true], 'Choose the point person to start.']);
    const lead = await p.$eval('#apLead option:nth-child(2)', o => o.value); await p.selectOption('#apLead', lead);
    const noTown = [await text(p, '#apNeed'), (await goState(p))[0]]; await p.fill('#apTown', 'Red Bank');
    check('R11: the button waits for the town and says so; the unit may stay blank; the folder is the rule\'s, with no town in it; the examples are a house', [noTown, [await text(p, '#apNeed'), (await goState(p))[0]], (await where())[0], await p.getAttribute('#apAddress', 'placeholder'), await p.getAttribute('#apUnit', 'placeholder'), await text(p, '#apHow')],
      [['Type the town to start.', true], ['', false], 'GVC - Florida/Resale/12 Elm St', 'For example 12 Elm St', 'Blank for a house', 'Start with the street number, like 12 Elm St. Leave Unit blank for a house.']);
    for (const w of [1280, 390]) { await p.setViewportSize({ width: w, height: 900 }); if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + '/r11-start-form-fl-' + w + '.png', fullPage: true }); }
    check('R11: 390 px: nothing wider than the screen', await p.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), true);
    await p.click('#apGo'); await p.waitForSelector('#apSteps');
    check('R11: the ask carries the town', t.writes, [{ market: 'FL', type: 'rental', address: '12 Elm St', unit: null, town: 'Red Bank', start_listing: true, point_person: lead }]);
    Object.assign(t.T.folder_requests[0], { status: 'done', step: 'listing', listing_id: 'N1', result: { path: 'GVC - Florida/Resale/12 Elm St', url: 'https://drive.google.com/drive/folders/F', townLeftOut: 'Red Bank' } });
    await p.waitForSelector('#apListing');
    check('R11: a town Asana lacks is said, and Florida is promised no checklist', [await text(p, '#apTownLeft'), await p.$('#apDoneNote')], ['Asana\'s City/Hood list has no Red Bank, so it was left blank. Add it in Asana.', null]);
    for (const w of [1280, 390]) { await p.setViewportSize({ width: w, height: 900 }); if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + '/r11-start-done-fl-' + w + '.png', fullPage: true }); }
    await t.ctx.close();
    t = await open(browser, { sw: ON_ALL, props: [Object.assign(LISTED(), { market: 'FL', label: '12 Elm St', address: '12 Elm St', unit: null, city: 'Wall' })] }); p = t.page;
    await p.click('[data-mkt="FL"]'); await p.fill('#apAddress', '12 Elm St'); await p.fill('#apTown', 'Red Bank'); const away = await text(p, '#apStop'); await p.fill('#apTown', 'Wall');
    check('R11: a listing in another town does not stop this one; the same town does', [away, /already exists/.test(await text(p, '#apStop'))], ['', true]);
    check('R11: a request already open is looked for by town where the town matters', await p.evaluate(async () => {
      const was = GVC_PROPS.call, row = (id, market, town) => ({ id, market, town, address: '12 Elm St', unit: null });
      GVC_PROPS.call = async u => [row('a', 'NJ', 'Wall'), row('b', 'NJ', 'Red Bank')]; const o = m => ({ market: m, address: '12 Elm St', unit: '', town: 'Red Bank' });
      const out = [(await GVC_FOLDER_ASK.find(o('NJ'))).id, (await GVC_FOLDER_ASK.find(o('NYC'))).id]; GVC_PROPS.call = was; return out;
    }), ['b', 'a']);
    await t.ctx.close();
    for (const [market, sw] of [['NJ', ON_ALL], ['NYC', ON_ALL], ['FL', undefined]]) {
      t = await open(browser, { sw, member: { name: 'Some One', initials: 'SO', role: 'ops', market } });
      check('R11: an ops manager sees only their own market: ' + market, await t.page.$$eval('[data-mkt]', e => e.map(x => x.dataset.mkt + x.getAttribute('aria-pressed'))), [market + 'true']);
      await t.ctx.close();
    }
    // 390 px
    await at({ props: [LISTED()], viewport: { width: 390, height: 844 } });
    await p.click('#apFreshGo');
    check('fresh 390 px: nothing wider than the screen, every control 44 px', await p.evaluate(() => { const W = document.documentElement.clientWidth; return [[...document.querySelectorAll('body *')].filter(e => { const r = e.getBoundingClientRect(); return r.width && (r.right > W + 0.5 || r.left < -0.5); }).length, [...document.querySelectorAll('#form button, #form input, #form select, #form a')].filter(e => e.getClientRects().length && e.getBoundingClientRect().height < 43.5).length]; }), [0, 0]);
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + '/r7-form-390.png', fullPage: true });
    await t.ctx.close();
  }

  /* ---------- the unit typed in the address is the same home (2026-12-27) ---------- */
  if (part(4)) {
    const go = async (props, o, x) => { t = await open(browser, Object.assign({ sw: ON_ALL, props, places: PLACES }, x || {})); p = t.page; await startForm(p, Object.assign({ market: 'NYC', unit: '' }, o, { address: '' })); await p.fill('#apAddress', o.address || '1 Test St'); };   // the address last: leaving it moves its unit to the Unit box
    const ways = () => p.$eval('#apOpenIt', a => a.textContent.trim()).catch(() => null);
    const live = o => deal(Object.assign({ id: 'dup' }, o)), got = [];
    for (const address of ['1 Test St #4A', '1 Test St, Apt 4A', '1 Test St - 4A', '1 Test St, Residence 4A', '1 Test St 4A']) { await go([live()], { address }); got.push([(await text(p, '#apStop')).slice(0, 29), (await goState(p))[0], await ways(), await text(p, '#apUnitAsk')]); await t.ctx.close(); }
    check('unit in the address: a listing already here stops it, named and linked, however it was typed', got, Array(5).fill(['This property already exists.', true, 'Open 1 Test St - 4A', '']));
    await go([live({ unit: '18-19E', label: '1 Test St - 18-19E' })], { unit: '18/19E' });
    check('two homes joined, "18/19E": the listing kept as 18-19E is found', [await ways(), (await goState(p))[0]], ['Open 1 Test St - 18-19E', true]);
    await t.ctx.close();

    await go([], { address: '1 Test St #4A' });
    await p.click('h1');
    check('unit in the address: it moves to the Unit box when the address is left, and it can go', [await p.inputValue('#apAddress'), await p.inputValue('#apUnit'), (await goState(p))[0], /1 Test St\/4A$/.test(await text(p, '#apPath'))], ['1 Test St', '4A', false, true]);
    await p.click('#apGo'); await p.waitForSelector('#apSteps');
    check('unit in the address: the ask names the address and the unit apart', [t.writes.length, t.writes[0].address, t.writes[0].unit, t.errors], [1, '1 Test St', '4A', []]);
    await t.ctx.close();

    await go([], { address: '1 Test St 12B' });
    check('a last word that may be a unit is asked about, and nothing starts until it is answered', [await text(p, '#apUnitQ'), await p.$$eval('#apUnitAsk button', e => e.map(x => x.textContent)), (await goState(p))[0], await text(p, '#apNeed')], ['Is 12B the unit?', ['Yes, unit 12B', 'No, it\'s part of the address'], true, 'Settle the unit first.']);
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + '/unit-ask.png' });
    await p.click('#apUnitYes');
    check('...yes: it moves to the Unit box, and it can go', [await p.inputValue('#apAddress'), await p.inputValue('#apUnit'), await text(p, '#apUnitAsk'), (await goState(p))[0]], ['1 Test St', '12B', '', false]);
    await p.fill('#apUnit', ''); await p.fill('#apAddress', '1 Test St 12C'); await p.click('#apUnitNo');
    check('...no: the address stays as typed, and it can go', [await p.inputValue('#apAddress'), await p.inputValue('#apUnit'), await text(p, '#apUnitAsk'), (await goState(p))[0]], ['1 Test St 12C', '', '', false]);
    await p.fill('#apAddress', '1 Test St 12D');
    check('...another address is asked about again', [await text(p, '#apUnitQ'), (await goState(p))[0]], ['Is 12D the unit?', true]);
    const asked = []; for (const a of ['45 A', '5C East', 'Garden', '18/19E']) { await p.fill('#apAddress', '1 Test St ' + a); asked.push([await text(p, '#apUnitQ'), (await goState(p))[0]]); }
    check('...and so are a unit in two words, a side of the floor, the garden and two homes joined', asked, [['Is 45A the unit?', true], ['Is 5C East the unit?', true], ['Is Garden the unit?', true], ['Is 18/19E the unit?', true]]);
    await p.click('#apUnitYes');
    check('...two homes joined go in with a dash, as a folder\'s name needs', [await p.inputValue('#apAddress'), await p.inputValue('#apUnit')], ['1 Test St', '18-19E']);
    await p.fill('#apUnit', ''); await p.fill('#apAddress', '1 Test St #12B'); await p.click('#apUnit'); await p.keyboard.type('12B');
    check('a unit typed in the address, then again in its own box: once, not twice', [await p.inputValue('#apAddress'), await p.inputValue('#apUnit')], ['1 Test St', '12B']);
    await p.fill('#apUnit', '4A'); await p.fill('#apAddress', '1 Test St #9Z');
    check('two different units: both are said, and it cannot go', [await text(p, '#apUnitAsk'), (await goState(p))[0]], ['The address says unit 9Z and the Unit box says 4A. Keep one of them.', true]);
    await t.ctx.close();

    // what must still start
    const NJ = { market: 'NJ', address: '1 Test Ln', town: 'Testville' }, house = o => live(Object.assign({ market: 'NJ', address: '1 Test Ln', unit: null, city: 'Testville', label: '1 Test Ln' }, o)), free = [];
    for (const [props, o] of [[[live({ stage: 'Sold' })], { address: '1 Test St #4A' }], [[live()], { address: '1 Test St #4A', type: 'rental' }], [[house({ address: '1 Test Ln (House 1)' })], Object.assign({}, NJ, { address: '1 Test Ln (House 2)' })], [[house({ city: 'Otherton' })], NJ]]) {
      await go(props, o); await p.click('h1'); free.push([await text(p, '#apStop'), (await goState(p))[0]]); await t.ctx.close();
    }
    check('still started: a home sold before, a rental beside a live sale, the same address in another town, asked about first; House 2 beside House 1 is no copy of it, but Asana could not read its name', free, [['', false], ['', false], ['', true], ['', true]]);
    await go([house({ city: 'Testville Township' })], NJ);
    check('one town by two names is one town', await ways(), 'Open 1 Test Ln');
    await t.ctx.close();

    // the desktop app found it: the listing was made after this page loaded
    const late = [];
    await go(late, { address: '1 Test St', unit: '4A' });
    await p.click('#apGo'); await p.waitForSelector('#apSteps');
    late.push(live()); Object.assign(t.T.folder_requests[0], { status: 'failed', message: 'That listing already exists.' });
    await p.waitForSelector('#apListing', { timeout: 5000 });
    check('refused by the desktop app: the listing already here is named and linked', await p.$eval('#apListing', a => [a.textContent.trim(), a.getAttribute('href')]), ['Open 1 Test St - 4A', '../job/?listing=slug-dup']);
    await t.ctx.close();
  }

  /* ---------- a pitch (0072) ---------- */
  if (part(6)) {
  /* ---------- what may be here already, typed a way the exact check doesn't know (near-home.js) ---------- */
  const row = (id, address, unit, market, more) => Object.assign({ id, slug: 'slug-' + id, label: address + (unit ? ' - ' + unit : ''), stage: 'Live', kind: 'sale', side: 'list', market, dev_project_id: null, address, unit, city: '' }, more);
  const PROPS = [row('n1', '401 East 89th Street', '18/19E', 'NYC'), row('n2', '200 E Boca Raton Rd', 'E', 'FL', { city: 'Boca Raton' }), row('n3', '18 Clay Court', null, 'NJ', { city: 'Red Bank' })], TASKS = [{ gid: '900001', name: 'Smith - 565 WEA 3G', property_id: null, pitch_id: null, ignored: false, side: 'List Side', state: 'New York' }];
  const near = { properties: PROPS, asana_tasks: TASKS }, sw = { detail: 'on:NYC,NJ,FL' };
  const go = async (m, address, unit, town) => { await p.click('[data-mkt="' + m + '"]'); await p.fill('#apAddress', address); await p.fill('#apUnit', unit || ''); if (await p.$('#apTown')) await p.fill('#apTown', town || ''); if (await p.$('#apLead')) await p.selectOption('#apLead', { index: 1 }); await p.click('h1'); await p.waitForTimeout(250); if (await p.$('#apSureYes')) { await p.click('#apSureYes'); await p.waitForTimeout(50); } return [await p.$$eval('.near-ask li b', x => x.map(e => e.textContent)), await p.$eval('#apGo', b => b.disabled)]; };
  t = await open(browser, { near, sw }); p = t.page;
  for (const [what, a, want] of [['18E/19E', ['NYC', '401 E89', '18E/19E'], '401 East 89th Street - 18/19E'], ['18E & 19E', ['NYC', '401 E89', '18E & 19E'], '401 East 89th Street - 18/19E'], ['the unit run into a Florida street', ['FL', '200 E Boca Raton Rd E', '', 'Boca Raton'], '200 E Boca Raton Rd - E'],
    ['a town after the street', ['NJ', '18 Clay Ct Red Bank', '', 'Red Bank'], '18 Clay Court'], ['a task with a name before the address', ['NYC', '565 WEA', '3G'], 'Smith - 565 WEA 3G']]) check('near: ' + what + ' finds it, and nothing starts', await go(...a), [[want], true]);
  check('near: the page says why it waits', await text(p, '#apNeed'), 'Say if it\'s a different home first.');
  check('near: a task opens in Asana, in a tab of its own', await p.$eval('.near-ask li a', a => [a.getAttribute('href'), a.target]), ['https://app.asana.com/0/0/900001', '_blank']);
  check('near: an address with nothing near asks nothing', await go('NYC', '12 Nowhere St', '4B'), [[], false]);
  check('near: the same building, a unit that is clearly another', await go('NYC', '401 E89', '7C'), [[], false]);
  await go('NYC', '401 E89', '18E/19E');
  check('near: the listing found opens its page', await p.$eval('.near-ask li a', a => a.getAttribute('href')), '../job/?listing=slug-n1');
  await p.keyboard.press('Enter'); check('near: Enter starts nothing while it asks', t.writes.length, 0);
  await p.click('#apNearNo');
  check('near: a different one, and it can start; the focus stays on the page', [await p.$('.near-ask') === null, await p.$eval('#apGo', b => b.disabled), await p.evaluate(() => document.activeElement !== document.body)], [true, false, true]);
  await p.fill('#apUnit', '18E'); await p.click('h1'); await p.waitForTimeout(150);
  check('near: another unit typed asks again', [await p.$$eval('.near-ask li', x => x.length), await p.$eval('#apGo', b => b.disabled)], [1, true]);
  await p.fill('#apUnit', '18E/19E'); await p.click('h1'); await p.waitForTimeout(100);
  await p.click('#apGo'); await p.waitForSelector('#apSteps');
  check('near: the answer goes with it', t.writes.map(w => [w.unit, w.different_from]), [['18E-19E', ['listing:n1']]]);
  check('near: no page errors', t.errors, []);
  // the app stopped at something only it can see
  const F = [{ key: 'folder:GVC - New York/Building Information/401 E89/18E Test', sort: 'folder', label: 'GVC - New York/Building Information/401 E89/18E Test', same: true }, { key: 'task:77', sort: 'task', label: 'Test - 401 E89 18E' }];
  const fail = async list => { Object.assign(t.T.folder_requests[0], { status: 'failed', step: null, message: 'This may be here already: it. Nothing was made.', result: { near: list } }); await p.waitForSelector('#apNearNo'); };
  await fail(F);
  check('near: the app\'s own stop is asked about, with both answers for a folder', [await p.$$eval('.near-ask li b', x => x.length), await text(p, '[data-near-same]'), await text(p, '#apNearNo')], [2, 'It’s this home’s: use it', 'No, it’s none of these: start it']);
  await p.click('#apNearNo'); await p.waitForFunction(() => !document.querySelector('#apNearNo'));
  check('near: none of them, and the same request goes again with every answer', [t.writes.length, t.writes[1].different_from, t.writes[1].start_listing, t.writes[1].point_person === t.writes[0].point_person, t.writes[1].same_folder || null], [2, ['listing:n1'].concat(F.map(x => x.key)), true, true, null]);
  await fail(F.slice(0, 1)); await p.click('[data-near-same]'); await p.waitForFunction(() => !document.querySelector('#apNearNo'));
  check('near: this home\'s folder is used, and is not called a different one', [t.writes[2].same_folder, t.writes[2].different_from.indexOf(F[0].key) === -1 || t.writes[2].different_from], [F[0].label, true]);
  await t.ctx.close();
  t = await open(browser, { near, sw, phone: true, touch: true }); p = t.page; await go('NYC', '401 E89', '18E/19E');
  check('near: on a phone nothing is cut off and both can be tapped', await p.evaluate(() => [document.documentElement.scrollWidth <= innerWidth, [...document.querySelectorAll('.near-ask a, .near-ask button')].every(e => e.getBoundingClientRect().height >= 43.5)]), [true, true]);
  if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + '/near-phone.png', fullPage: true });
  await t.ctx.close();
  if (process.env.SHOTS) { t = await open(browser, { near, sw }); p = t.page; await go('NYC', '401 E89', '18E/19E'); await p.screenshot({ path: process.env.SHOTS + '/near-desk.png', fullPage: true }); await t.ctx.close(); }
  }

  if (part(5)) {
    const PON = 'on:NYC,NJ,FL', go = async (o, form) => { t = await open(browser, Object.assign({ sw: ON_ALL, pitch: PON, places: PLACES, member: NYC }, o)); p = t.page; if ((o || {}).member) await p.click('[data-mkt="' + ((form || {}).market || 'NYC') + '"]'); if (await p.$('#apWhatPitch')) await p.click('#apWhatPitch'); };
    const what = pg => pg.$$eval('#apWhat button', b => b.map(x => x.textContent + ':' + x.getAttribute('aria-pressed')));
    const OWNER = { name: 'Matt Bloomfield', initials: 'MB', role: 'owner', market: null };

    t = await open(browser, { sw: ON_ALL, member: NYC });
    check('pitch: with no word from the desktop app about pitches there is no such choice', await what(t.page), ['A new listing:true', 'Only a Drive folder:false']); await t.ctx.close();
    t = await open(browser, { sw: ON_ALL, pitch: 'off', member: NYC });
    check('pitch: nor when it says off', await what(t.page), ['A new listing:true', 'Only a Drive folder:false']); await t.ctx.close();
    await go({ member: OWNER, pitch: 'on:NYC' });
    const inNy = await what(p); await p.click('[data-mkt="NJ"]');
    check('pitch: offered only in the market it is on for; in another market it says so and never turns into a listing by itself', [inNy, await what(p), await goState(p), await text(p, '#apNeed')], [['A new listing:false', 'A pitch:true', 'Only a Drive folder:false'], ['A new listing:false', 'Only a Drive folder:false'], [true, 'Start the listing'], 'A pitch can\'t be added right now. Try again later, or choose A new listing.']);
    await t.ctx.close();

    await go();
    check('pitch: what it asks, top to bottom, with no folder path', [await p.$$eval('#form .lbl', e => e.map(x => x.textContent)), await p.$('#apPath'), await text(p, '#apNoFolder'), await goState(p), (await text(p, '#apIntro')).slice(0, 48)],
      [['Market', 'What to add', 'Sale or rental', 'Address', 'Unit', 'Point person', 'Pitch date'], null, 'No folder is made yet. Make it from the pitch\'s page.', [true, 'Add the pitch'], 'Adds a pitch: its Asana task, then its page here']);
    check('pitch: it says who Asana tells before it is pressed', await text(p, '#apMail'), 'Asana adds teammates to the task, and they may be emailed. No checklist is made. It takes a few minutes.');
    check('pitch: the button says what is missing', [await text(p, '#apNeed'), await (async () => { await p.fill('#apAddress', '1 Test St'); await p.fill('#apUnit', '4A'); return text(p, '#apNeed'); })()], ['Type the street address.', 'Choose the point person to start.']);
    await p.selectOption('#apLead', { index: 1 }); const lead = await p.inputValue('#apLead'); await p.fill('#apPitchOn', SOON);
    if (process.env.SHOTS) for (const w of [1280, 390]) { await p.setViewportSize({ width: w, height: 900 }); await p.screenshot({ path: process.env.SHOTS + '/pitch-form-' + w + '.png', fullPage: true }); }
    await p.setViewportSize({ width: 390, height: 844 });
    check('pitch: 390 px: nothing sideways, every control 44 px', await p.evaluate(() => [document.documentElement.scrollWidth <= document.documentElement.clientWidth, [...document.querySelectorAll('#form button, #form input, #form select')].filter(e => e.getClientRects().length && e.getBoundingClientRect().height < 43.5).map(e => e.id)]), [true, []]);
    await p.setViewportSize({ width: 1280, height: 900 });
    await p.click('[data-type="rental"]'); await p.click('[data-type="resale"]');
    check('pitch: a redraw keeps the date', await p.inputValue('#apPitchOn'), SOON);
    { const FX = require('../assets/js/asana-fix.js'), off = n => FX.nyDay(Date.now() + n * 864e5), btn = () => p.$eval('#apGo', b => b.textContent.trim()), said = () => text(p, '#apDayMsg');
      await p.fill('#apPitchOn', '0027-01-05'); await p.click('#apGo');
      check('pitch: a year that can\'t be right stops it, in place', [await said(), await btn(), t.writes.length, await p.evaluate(() => document.activeElement.id)], ['Check the year: Jan 5, 0027.', 'Add the pitch', 0, 'apPitchOn']);
      const far = off(-364); await p.fill('#apPitchOn', far); const cleared = await said(); await p.dblclick('#apGo');
      check('pitch: a year that may be a slip is asked about, with its year, and a double press is not a yes', [cleared, await said(), await btn(), t.writes.length], ['', 'Is the year right? Pitch date: ' + FX.words(far) + '.', 'Yes, add the pitch', 0]);
      if (process.env.SHOTS) for (const w of [390, 1280]) { await p.setViewportSize({ width: w, height: 900 }); await p.screenshot({ path: process.env.SHOTS + '/pitch-year-' + w + '.png', fullPage: true }); }
      await p.fill('#apPitchOn', SOON);
      check('pitch: another day takes the question away', [await said(), await btn()], ['', 'Add the pitch']);
      const was = [t, p]; await go(); await p.fill('#apAddress', '1 Test St'); await p.fill('#apUnit', '4A'); await p.selectOption('#apLead', { index: 1 }); await p.fill('#apPitchOn', far);
      await p.click('#apGo'); await p.waitForTimeout(700); const none = t.writes.length; await p.click('#apGo'); await p.waitForSelector('#apSteps');
      check('pitch: a yes sends that very day, once', [none, t.writes.map(w => w.pitch_on), await text(p, '#apPitchDay'), t.errors], [0, [far], 'Pitch date: ' + FX.words(far) + '.', []]); await t.ctx.close(); t = was[0]; p = was[1]; }
    /* the answer to Add is lost on the way: looked for before anything is said */
    { const was = [t, p], old = { id: 'old', market: 'NYC', type: 'resale', address: '1 Test St', unit: '4A', town: null, start_listing: true, pitch: true, status: 'failed', message: 'An older one.', asked_at: new Date().toISOString(), asked_name: 'Kim', result: {} };
      await go({ lost: 'before', requests: [old] }); await p.fill('#apAddress', '1 Test St'); await p.fill('#apUnit', '4A'); await p.selectOption('#apLead', { index: 1 }); await p.fill('#apPitchOn', SOON); await p.click('#apGo');
      await p.waitForFunction(() => document.querySelector('#apSteps') || (document.querySelector('#apErr') || {}).textContent, null, { timeout: 9000 });
      check('pitch: another ask for the same home is never shown as the one that got lost', [await text(p, '#apErr'), !!(await p.$('#apSteps'))], ['No answer came back, so it may have been sent. Load the page again to see.', false]); await t.ctx.close(); t = was[0]; p = was[1]; }
    const numbers = [];
    for (const lost of [500, 'after', 'before']) { const was = [t, p]; await go({ lost }); await p.fill('#apAddress', '1 Test St'); await p.fill('#apUnit', '4A'); await p.selectOption('#apLead', { index: 1 }); await p.fill('#apPitchOn', SOON); await p.click('#apGo');
      await p.waitForFunction(() => document.querySelector('#apSteps') || (document.querySelector('#apErr') || {}).textContent, null, { timeout: 9000 });
      numbers.push(...t.ids);
      if (lost === 'before') check('pitch: no answer and no ask to be found: it says it may have been sent, and nothing is asked again by itself', [await text(p, '#apErr'), !!(await p.$('#apSteps')), t.writes.length], ['No answer came back, so it may have been sent. Load the page again to see.', false, 1]);
      else check('pitch: saved but the answer lost (' + lost + '): the ask is found and shown, and asked once', [!!(await p.$('#apSteps')), t.writes.length, t.T.folder_requests.length], [true, 1, 1]);
      await t.ctx.close(); t = was[0]; p = was[1]; }
    check('pitch: every request carries a number of its own', [numbers.length, new Set(numbers).size, numbers.every(x => /^[0-9a-f-]{36}$/.test(x))], [3, 3, true]);
    { const was = [t, p]; await go({ lost: 'before' }); await p.fill('#apAddress', '1 Test St'); await p.fill('#apUnit', '4A'); await p.selectOption('#apLead', { index: 1 }); await p.fill('#apPitchOn', SOON); await t.ctx.setOffline(true); await p.click('#apGo');
      await p.waitForFunction(() => (document.querySelector('#apErr') || {}).textContent, null, { timeout: 9000 });
      check('pitch: pressed while offline: it says so, never that it may have been sent', await text(p, '#apErr'), 'You\'re offline. Connect to the internet, then try again.'); await t.ctx.close(); t = was[0]; p = was[1]; }
    await p.dblclick('#apGo'); await p.waitForSelector('#apSteps');
    check('pitch: one ask, pressed twice: a pitch, its day and its point person', t.writes, [{ market: 'NYC', type: 'resale', address: '1 Test St', unit: '4A', town: null, start_listing: true, point_person: lead, pitch: true, pitch_on: SOON }]);
    const r = t.T.folder_requests[0], at = async x => { Object.assign(r, x); await p.waitForTimeout(250); return [(await text(p, '#apState')).split(':')[0], await lines(p), !!(await p.$('#apListing'))]; };
    check('pitch: two lines, and never "ready" before its page is there', [await at({}), await at({ status: 'working', step: 'sending' }), await at({ step: 'task', task_gid: 'g1' })],
      [['Adding the pitch', ['doing:Making the Asana task', 'wait:Add the pitch'], false], ['Adding the pitch', ['doing:Making the Asana task', 'wait:Add the pitch'], false], ['Adding the pitch', ['done:Asana task made', 'doing:Adding the pitch'], false]]);
    check('pitch: its day is said with its year', await text(p, '#apPitchDay'), 'Pitch date: ' + DAYS.words(SOON) + '.');
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + '/pitch-progress.png', fullPage: true });
    check('pitch: ready, with the way to its page and no folder named', [await at({ status: 'done', step: 'listing', listing_id: 'N1', result: {} }), await p.$eval('#apListing', a => [a.textContent.trim(), a.getAttribute('href')]), await p.$('#form .ap-path'), t.errors],
      [['Pitch ready', ['done:Asana task made', 'done:Pitch added'], true], ['Open the pitch', '../job/?listing=N1'], null, []]);
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + '/pitch-done.png', fullPage: true });
    check('pitch: with nothing left blank there is no note about the point person', await p.$('#apPointLeft'), null);
    await t.ctx.close();

    // Asana took the pitch but not its point person
    await go(); await startForm(p); await p.click('#apGo'); await p.waitForSelector('#apSteps');
    const whoId = t.writes[0].point_person, whoName = await p.evaluate(id => GVC_ROSTER.find(a => a.id === id).name, whoId);
    Object.assign(t.T.folder_requests[0], { status: 'done', step: 'listing', listing_id: 'N1', result: { pointLeftOut: whoId } }); await p.waitForSelector('#apListing');
    check('pitch: Asana didn\'t take the point person: it is added, and says who to add and where', [(await text(p, '#apState')).split(':')[0], await text(p, '#apPointLeft'), await p.$eval('#apListing', a => a.getAttribute('href'))], ['Pitch ready', 'Asana didn\'t take the point person, so it was left blank. Add ' + whoName + ' on the pitch\'s page.', '../job/?listing=N1']);
    if (process.env.SHOTS) for (const w of [1280, 390]) { await p.setViewportSize({ width: w, height: 900 }); await p.screenshot({ path: process.env.SHOTS + '/pitch-no-person-' + w + '.png', fullPage: true }); }
    await t.ctx.close();

    // Asana had a task for the home already: that one is used, and the page never says the typed day is on it
    await go(); await startForm(p); await p.fill('#apPitchOn', SOON); await p.click('#apGo'); await p.waitForSelector('#apSteps');
    Object.assign(t.T.folder_requests[0], { status: 'done', step: 'listing', listing_id: 'N1', result: { usedTask: true } }); await p.waitForSelector('#apListing');
    check('pitch: a task that was there is used: says so and what to check, and not that the day is set', [await text(p, '#apUsed'), await p.$('#apPitchDay')], ['Asana already had a task for this home, so that one was used. Nothing you typed was put on that task: check its agent and its pitch date on its page.', null]);
    await t.ctx.close();

    // no answer from Asana
    await go(); await startForm(p); await p.click('#apGo'); await p.waitForSelector('#apSteps');
    Object.assign(t.T.folder_requests[0], { status: 'failed', step: 'sending', message: 'The Asana task may have been made. Check Asana before trying again.' }); await p.waitForSelector('#apSteps [data-unknown]');
    check('pitch: no answer from Asana: it is not called added or refused', [(await text(p, '#apState')).split(':')[0], await lines(p), await text(p, '[data-find]'), await p.$('#apListing')], ['Not finished', ['failed:Make the Asana task', 'wait:Add the pitch'], 'Open Asana and search for this address. If the task is there, ask Matt to finish the pitch.', null]);
    await t.ctx.close();

    // already here
    const there = [deal({ id: 'pp', stage: 'Pitch' })];
    await go({ props: there }); await startForm(p);
    const asPitch = [await text(p, '#apStop'), await p.$eval('.ap-ways', e => e.textContent.replace(/\s+/g, ' ').trim()), await visible(p, '#apRest')];
    await p.click('#apWhatFolder');
    check('pitch: an address that is already a pitch: said, with the way to it; its folder alone can still be asked for', [asPitch, await text(p, '#apStop'), (await goState(p))[0]],
      [['This address is already a pitch. 1 Test St - 4A \u00b7 Sale', 'Open 1 Test St - 4AWhen it\'s won, say so on its page.', false], '', false]);
    await t.ctx.close();
    const late = [];
    await go({ props: late }); await startForm(p); await p.click('#apGo'); await p.waitForSelector('#apSteps');
    late.push(deal({ id: 'pl', stage: 'Pitch' })); Object.assign(t.T.folder_requests[0], { status: 'failed', message: 'This address is already a pitch.' }); await p.waitForSelector('#apListing', { timeout: 5000 });
    check('pitch: found by the desktop app: named and linked', await p.$eval('#apListing', a => [a.textContent.trim(), a.getAttribute('href')]), ['Open 1 Test St - 4A', '../job/?listing=slug-pl']);
    await t.ctx.close();

    // an ask already open for the address
    const openAsk = x => [Object.assign({ id: 'fr9', market: 'NYC', type: 'resale', address: '1 Test St', unit: '4A', town: null, status: 'working', step: 'task', start_listing: true, message: null, result: {} }, x)];
    check('pitch: a folder is being made there already: add the pitch after', await (async () => { await go({ requests: [{ id: 'fr8', market: 'NYC', type: 'resale', address: '1 Test St', unit: '4A', town: null, status: 'working', start_listing: false, message: null, result: {} }] }); await startForm(p); await p.click('#apGo'); await p.waitForFunction(() => (document.getElementById('apErr') || {}).textContent); const x = await text(p, '#apErr'); await t.ctx.close(); return x; })(), 'A folder is already being made for this address. Add the pitch when it is done.');
    const joined = async (requests, pitch) => { await go({ requests }); if (!pitch) await p.click('#apWhatNew'); await startForm(p); await p.click('#apGo'); await p.waitForFunction(() => document.getElementById('apSteps') || (document.getElementById('apErr') || {}).textContent); const x = [await text(p, '#apErr'), await text(p, '[data-joined]')]; await t.ctx.close(); return x; };
    check('pitch: a second ask joins the first; an ask of the other sort is never shown as this one', [await joined(openAsk({ pitch: true }), true), await joined(openAsk({}), true), await joined(openAsk({ pitch: true }), false)],
      [[null, 'This pitch is still being made. Give it a few minutes.'], ['A new listing is already being started for this address.', null], ['This address is already being added as a pitch. Give it a few minutes.', null]]);

    check('pitch: the rental of a home whose sale is being added is not shown as made: it says which is, and what to do', await joined(openAsk({ pitch: true, type: 'rental' }), true), ['The rental of this home is being added right now. Add the sale when it is done.', null]);

    // a folder ask that meets a pitch: a pitch makes no folder, so it is not called one
    await go({ requests: openAsk({ pitch: true }) }); await p.click('#apWhatFolder'); await p.fill('#apAddress', '1 Test St'); await p.fill('#apUnit', '4A'); await p.click('#apGo'); await p.waitForFunction(() => document.getElementById('apSteps') || (document.getElementById('apErr') || {}).textContent);
    check('pitch: only a folder, while the pitch is being added: it says so, and never that the folder was asked for', [await text(p, '#apErr'), await p.$('#apSteps')], ['This address is already being added as a pitch. Give it a few minutes.', null]);
    await t.ctx.close();

    // units and addresses as people write them, and one Asana would not read
    await go(); await p.selectOption('#apLead', { index: 1 });
    await p.fill('#apAddress', '99 Test Avenue, New York, NY 10024'); await p.fill('#apUnit', 'PH A'); await p.dispatchEvent('#apUnit', 'change');
    check('pitch: a pasted address is tidied in its box and PH A is a unit', [await p.inputValue('#apAddress'), await p.inputValue('#apUnit'), await goState(p)], ['99 Test Avenue', 'PH A', [false, 'Add the pitch']]);
    await p.fill('#apUnit', 'Rear Left');
    check('pitch: a unit Asana would not read is said before the press', [(await goState(p))[0], await text(p, '#apUnitAsk'), await text(p, '#apNeed')], [true, 'Asana wouldn\'t read Rear Left as a unit. Write it like 3G, PHA, 2nd Floor or Townhouse. If it has no other name, ask Matt.', 'Settle the unit first.']);
    await t.ctx.close();

    // a town in the address: New York shows the box only when one came with it; two different towns are asked about
    await go(); await p.selectOption('#apLead', { index: 1 }); const noBox = await p.$('#apTown');
    const put = async a => { await p.fill('#apAddress', a); await p.dispatchEvent('#apAddress', 'change'); return [await p.inputValue('#apAddress'), await townIn(p)]; };
    const first = await put('12 Test Main St, Brooklyn, NY'); await p.fill('#apUnit', '');
    check('pitch: the borough goes when another address takes its place', [first, await put('153 E57, New York, NY')], [['12 Test Main St', 'Brooklyn'], ['153 E57', null]]);
    check('pitch: a neighborhood before its borough is named, and it waits; taken out, it goes on', [await put('12 Test Main St, Apt 4A, Astoria, Queens, NY'), await p.inputValue('#apUnit'), await text(p, '#apUnitAsk'), await text(p, '#apNeed'), (await goState(p))[0], await put('12 Test Main St, Apt 4A, Queens, NY'), await text(p, '#apUnitAsk'), (await goState(p))[0]],
      [['12 Test Main St, Apt 4A, Astoria, Queens, NY', null], '', 'Only the street goes in the address, and Astoria isn\'t part of it. If it\'s the unit, put it in the Unit box. If not, take it out.', 'Settle the address first.', true, ['12 Test Main St', 'Queens'], '', false]);
    await p.fill('#apUnit', ''); await put('99 Test Bedford Ave 3F, Brooklyn, NY'); await p.click('#apUnitNo');
    check('pitch: "No, it\'s part of the address" is pressed once', [await p.inputValue('#apAddress'), await text(p, '#apUnitAsk')], ['99 Test Bedford Ave 3F', '']);
    await p.fill('#apUnit', ''); await put('200 Test Water St, Apt 5, Brooklyn, NY 11201');
    await p.fill('#apTown', 'Williamsburg'); await p.click('h1'); check('pitch: the borough can be changed in its box', [await p.inputValue('#apTown'), (await goState(p))[0]], ['Williamsburg', false]); await p.fill('#apTown', 'Brooklyn');
    check('pitch: a Brooklyn address keeps its borough, in a box that can be seen', [noBox, await p.inputValue('#apAddress'), await p.inputValue('#apUnit'), await townIn(p), await goState(p)], [null, '200 Test Water St', '5', 'Brooklyn', [false, 'Add the pitch']]);
    await p.click('#apGo'); await p.waitForSelector('#apSteps'); check('pitch: ...and it is asked for with it', t.writes.map(w => [w.address, w.unit, w.town]), [['200 Test Water St', '5', 'Brooklyn']]);
    await t.ctx.close();
    await go(); await p.selectOption('#apLead', { index: 1 }); await put('301 W 57th St, 45 A'); await p.click('#apUnitYes');
    check('pitch: a unit after a comma that only may be one: Yes moves it to its box and it can go', [await p.inputValue('#apAddress'), await p.inputValue('#apUnit'), await text(p, '#apUnitAsk'), (await goState(p))[0]], ['301 W 57th St', '45A', '', false]);
    await p.fill('#apUnit', ''); await put('99 W13 - 3G (Rental)'); const rent = [await text(p, '#apUnitAsk'), (await goState(p))[0]]; await p.click('#apRental'); await put('99 W13 - 3G (Rental)');
    check('pitch: a name copied from Asana that says Rental: said, and choosing Rental settles it', rent.concat([await p.inputValue('#apAddress'), await p.inputValue('#apUnit'), await text(p, '#apUnitAsk'), (await goState(p))[0]]), ['The address says Rental. Choose Rental, or take (Rental) out.', true, '99 W13', '3G', '', false]);
    await p.fill('#apUnit', ''); await put('99 W13 (3G)');
    check('pitch: a unit in brackets is not called a house', [await text(p, '#apUnitAsk'), (await goState(p))[0]], ['Only the street goes in the address, and (3G) isn\'t part of it. If it\'s the unit, put it in the Unit box. If not, take it out.', true]);
    await t.ctx.close();
    // a press made straight from the Address box lands, by mouse and by finger, though leaving the box asks something that moves the page
    for (const touch of [false, true]) {
      const how = touch ? 'a tap' : 'a click', hit = async q => { const b = await p.$eval(q, e => { e.scrollIntoView({ block: 'center', behavior: 'instant' }); const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }); if (touch) await p.touchscreen.tap(b[0], b[1]); else { await p.mouse.move(b[0], b[1]); await p.mouse.down(); await p.waitForTimeout(80); await p.mouse.up(); } await p.waitForTimeout(150); };
      const seat = async o => { t = await open(browser, Object.assign({ sw: ON_ALL, pitch: 'on:NYC,NJ,FL', member: NYC, buildings: BUILDINGS, places: PLACES, touch }, o)); p = t.page; if ((o || {}).member) await p.click('[data-mkt="NJ"]'); await p.click('#apWhatPitch'); await p.selectOption('#apLead', { index: 1 }); };
      await seat(); await p.focus('#apAddress'); await p.keyboard.type('1 Test'); await hit('#apSug button');
      check('pitch: ' + how + ' on a suggestion lands the first time', [await p.inputValue('#apAddress'), await text(p, '#apUnitAsk')], ['1 Test St', '']);
      await p.fill('#apAddress', ''); await p.focus('#apAddress'); await p.keyboard.type('1 Test, Apt 12B'); await hit('#apSug button');
      check('pitch: ' + how + ' on a suggestion keeps the unit typed with the street', [await p.inputValue('#apAddress'), await p.inputValue('#apUnit')], ['1 Test St', '12B']);
      await p.fill('#apUnit', '7A'); await p.fill('#apAddress', ''); await p.focus('#apAddress'); await p.keyboard.type('1 Test, Apt 12B'); await hit('h1');
      check('pitch: ...and another unit in the box is asked about, with nothing suggested', [await p.inputValue('#apUnit'), (await goState(p))[0], await text(p, '#apUnitAsk'), await p.$$eval('#apSug button', b => b.length)], ['7A', true, 'The address says unit 12B and the Unit box says 7A. Keep one of them.', 0]); await p.fill('#apUnit', '');
      await p.fill('#apAddress', ''); await p.focus('#apAddress'); await p.keyboard.type('235 Test Amsterdam'); await hit('#apWhatNew');
      check('pitch: ' + how + ' on what to add lands, and the question is there after it', [await p.getAttribute('#apWhatNew', 'aria-pressed'), (await text(p, '#apUnitAsk')).slice(0, 26)], ['true', 'Is 235 Test Amsterdam only']);
      await p.fill('#apAddress', ''); await p.focus('#apAddress'); await p.keyboard.type('235 Test Amsterdam'); await hit('h1');
      check('pitch: ' + how + ' away from the form asks too', (await text(p, '#apUnitAsk')).slice(0, 26), 'Is 235 Test Amsterdam only');
      if (!touch) {
        await p.fill('#apAddress', ''); await p.focus('#apAddress'); await p.keyboard.type('235 Test Columbus'); const w = await p.$eval('#apWhatPitch', e => { const r = e.getBoundingClientRect(); return [r.left + 9, r.top + 9]; });
        await p.mouse.move(w[0], w[1]); await p.mouse.down(); await p.mouse.move(w[0], 2); await p.mouse.up(); await p.waitForTimeout(700);
        check('pitch: a press let go somewhere else is over, and the question comes', (await text(p, '#apUnitAsk')).slice(0, 25), 'Is 235 Test Columbus only');
      }
      check('pitch: ' + how + ': no errors', t.errors, []); await t.ctx.close();
      // a box is reached with what the address held already in it
      await seat(); await p.focus('#apAddress'); await p.keyboard.type('435 Test St Apt 12'); await hit('#apUnit'); await p.keyboard.type('12');
      check('pitch: ' + how + ' into Unit, then the unit typed again: once', [await p.inputValue('#apAddress'), await p.inputValue('#apUnit')], ['435 Test St', '12']);
      // Add pressed straight from the Address box sends what the address says now
      await p.fill('#apUnit', ''); await p.focus('#apUnit'); await p.fill('#apAddress', '99 Test Ave, Brooklyn, NY'); await p.focus('#apPitchOn'); const had = await townIn(p);
      await p.click('#apAddress'); await p.keyboard.press('Control+A'); await p.keyboard.type('435 Test St'); await hit('#apGo'); await p.waitForSelector('#apSteps');
      check('pitch: ' + how + ' on Add straight from the address: the borough of the one before is not sent', [had, t.writes.map(w => [w.address, w.unit, w.town])], ['Brooklyn', [['435 Test St', null, null]]]); await t.ctx.close();
      await seat({ member: { name: 'Matt Bloomfield', initials: 'MB', role: 'owner', market: null } });
      await p.fill('#apAddress', '12 Test Elm St, Rumson, NJ'); await p.focus('#apLead'); const nj = await townIn(p);
      await p.click('#apAddress'); await p.keyboard.press('Control+A'); await p.keyboard.type('45 Test Ocean Ave'); await hit('#apGo');
      check('pitch: ...and in New Jersey, where a sale needs its town, it stops and says so', [nj, await townIn(p), t.writes.length, (await goState(p))[0], !!(await text(p, '#apNeed'))], ['Rumson', '', 0, true, true]);
      // a press on Add while it is off, and on the point person: the question still comes
      await p.fill('#apTown', 'Rumson'); await p.focus('#apAddress'); await p.keyboard.press('Control+A'); await p.keyboard.type('235 Test Amsterdam'); await hit('#apGo');
      const offAdd = (await text(p, '#apUnitAsk')).slice(0, 26); await p.focus('#apAddress'); await p.keyboard.press('Control+A'); await p.keyboard.type('235 Test Columbus'); await hit('#apLead'); await p.keyboard.press('Escape'); await p.waitForTimeout(100);
      check('pitch: ' + how + ' on Add while it is off, or on the point person, brings the question', [offAdd, (await text(p, '#apUnitAsk')).slice(0, 25), t.writes.length], ['Is 235 Test Amsterdam only', 'Is 235 Test Columbus only', 0]); await t.ctx.close();
      await seat({ props: [deal({ id: 'op', stage: 'Pitch' })] }); await p.fill('#apUnit', '4A'); await p.focus('#apAddress'); await p.keyboard.type('1 Test St'); await p.waitForSelector('#apOpenIt');
      await p.route('**/workspace/job/**', r => r.fulfill({ contentType: 'text/html', body: '<h1>the listing</h1>' })); await hit('#apOpenIt'); await p.waitForTimeout(300);
      check('pitch: ' + how + ' on Open lands the first time', /\/job\/\?listing=slug-op$/.test(p.url()), true); await t.ctx.close();
    }
    // what isn't surely a street or a unit is asked about once, and Yes is an answer
    await go(); await p.selectOption('#apLead', { index: 1 });
    const seen = async () => [await text(p, '#apUnitAsk'), (await goState(p))[0]];
    await p.fill('#apAddress', '12 Test Elm St New Tow'); const mid = await seen(); await put('235 Test 55th St New York, NY 10022'); const st1 = await seen(); await p.click('#apSureYes');
    check('pitch: a street with a town run into it is asked about once it is typed, never while typing, and Yes lets it go', [mid, st1, await seen(), await p.inputValue('#apAddress')], [['', true], ['Is 235 Test 55th St New York only the street, with no town or unit in it? If not, correct it above.Yes, that\'s the street', true], ['', false], '235 Test 55th St New York']);
    await put('200 Test Amsterdam'); const am = await seen(); await p.focus('#apAddress'); await p.keyboard.press('End'); await p.keyboard.type('x'); await p.keyboard.press('Backspace'); await p.focus('#apPitchOn');
    check('pitch: a letter typed and taken out again: the question comes back when the box is left', [am[0].slice(0, 21), await seen()], ['Is 200 Test Amsterdam', am]);
    await put('235 Test 55th St, Apt 4A New York, NY 10022'); const un1 = await seen(); await put('235 Test 55th St, Apt 4A, New York, NY 10022');
    check('pitch: a unit with a town run into it is asked about, and correcting it settles it', [un1, await seen(), await p.inputValue('#apAddress'), await p.inputValue('#apUnit')], [['Is 4A New York the whole unit, and nothing else? If not, correct it above.Yes, that\'s the unit', true], ['', false], '235 Test 55th St', '4A']);
    await p.fill('#apUnit', ''); await put('12 Test Elm St, Hoboken, NJ 07030');
    check('pitch: an address in another state is said, and it waits', [await seen(), await text(p, '#apNeed')], [['The address is in New Jersey, and New York is chosen above. Choose New Jersey, or correct the address.', true], 'Settle the address first.']);
    await put('235 Test 55th St \u2013 4A');
    check('pitch: a long dash before the unit reads as any other', [await p.inputValue('#apAddress'), await p.inputValue('#apUnit'), await seen()], ['235 Test 55th St', '4A', ['', false]]);
    await t.ctx.close();
    await go(); await p.click('#apWhatFolder'); const folderPut = async a => { await p.fill('#apAddress', a); await p.dispatchEvent('#apAddress', 'change'); return [await text(p, '#apUnitAsk'), (await goState(p))[0]]; };
    check('only a folder: a unit beside words that have no place is asked about; without a unit it goes on, as before', [await folderPut('99 Test End Ave, Apt 3G, The Test'), await folderPut('99 Test End Ave, The Test')], [['Only the street goes in the address, and The Test isn\'t part of it. If it\'s the unit, put it in the Unit box. If not, take it out.', true], ['', false]]);
    await t.ctx.close();
    await go({ member: { name: 'Matt Bloomfield', initials: 'MB', role: 'owner', market: null } }, { market: 'NJ' }); await p.selectOption('#apLead', { index: 1 });
    const river = [await put2(p, '12 Test Elm St, Rumson, NJ'), await put2(p, '9 Test River Rd')];
    check('pitch: in New Jersey too, a town the address brought goes when another address takes its place', river, ['Rumson', '']);
    await put2(p, '12 Test Elm St (House 2), Rumson, NJ'); check('pitch: one of two houses: why it stops and what to do next are said, and it cannot go', [await text(p, '#apUnitAsk'), (await goState(p))[0]], ['A house can\'t be started by its number from here yet. Ask Matt to add 12 Test Elm St (House 2).', true]);
    { const OWN = { name: 'Matt Bloomfield', initials: 'MB', role: 'owner', market: null }, LOT = { id: 'dv', slug: '12-test-elm', label: '12 Test Elm St', market: 'NJ', homes: 2, address: '12 Test Elm St', town: 'Rumson', house_listing_id: null };
      const H = (u, o) => Object.assign({ id: 'hs' + u, slug: '12-test-elm-house-' + u, label: '12 Test Elm St - House ' + u, market: 'NJ', kind: 'sale', stage: 'Prep', side: 'list', asana_gid: '9', address: '12 Test Elm St', unit: 'House ' + u, city: 'Rumson', dev_project_id: 'dv' }, o || {});
      const was = [t, p], seen = async (o, list) => { await go(Object.assign({ member: OWN }, o), { market: 'NJ' }); const out = [];
        for (const [a, u] of list) { await p.fill('#apUnit', ''); await p.fill('#apTown', ''); await put2(p, a); if (u) await p.fill('#apUnit', u); await p.fill('#apTown', 'Rumson'); await p.dispatchEvent('#apTown', 'change'); const g = await p.$('#apHouseGo') || await p.$('#apOpenIt'); out.push([g && await g.getAttribute('href'), (await goState(p))[0]]); } return out; };
      const TWO = ['../job/?listing=12-test-elm-house-2', true], DEVP = ['../job/?dev=12-test-elm', true];
      check('a house of a lot, however its number is typed: the way to its own page, and no second one is started', await seen({ devs: [LOT], props: [H(1), H(2)] }, [['12 Test Elm St (House 2)'], ['12 Test Elm St - 2'], ['12 Test Elm St, House 2'], ['12 Test Elm St', 'House 2'], ['12 Test Elm St', '2']]), Array(5).fill(TWO));
      if (process.env.SHOTS) for (const w of [1280, 390]) { await p.setViewportSize({ width: w, height: 900 }); await p.screenshot({ path: process.env.SHOTS + '/add-house-' + w + '.png', fullPage: true }); }
      await t.ctx.close();
      check('a house with no listing yet: the way to the development, where its task is made', await seen({ devs: [LOT], props: [H(1)] }, [['12 Test Elm St', '2']]), [DEVP]); await t.ctx.close();
      check('a development that is one house, known by its listing\'s address: its own page', await seen({ devs: [Object.assign({}, LOT, { label: '12 Elm by its short name', address: null, homes: 1, house_listing_id: 'hs1' })], props: [H(1)] }, [['12 Test Elm St (House 1)']]), [DEVP]); await t.ctx.close();
      check('a third house, one that was sold, a building\'s unit 2, or a development that is finished: as it always was', [await seen({ devs: [Object.assign({}, LOT, { status: 'finished' })], props: [] }, [['12 Test Elm St', '2']]), (await t.ctx.close(), await seen({ devs: [LOT], props: [H(1), H(2)] }, [['12 Test Elm St', '3']])), (await t.ctx.close(), await seen({ devs: [LOT], props: [H(1)], there: [H(2, { stage: 'Sold' })] }, [['12 Test Elm St', '2']])), (await t.ctx.close(), await seen({ devs: [Object.assign({}, LOT, { homes: null })], props: [] }, [['12 Test Elm St', '2']]))].map(x => x[0][0]), [null, null, null, null]); await t.ctx.close();
      [t, p] = was; }
    await put2(p, '9 Test River Rd');
    await p.fill('#apTown', 'Fair Haven'); await p.fill('#apAddress', '12 Test Elm St, Rumson, NJ'); await p.dispatchEvent('#apAddress', 'change');
    check('pitch: a town typed for New Jersey is not a New York home\'s', await (async () => { const x = [await p.inputValue('#apTown')]; await p.click('[data-mkt="NYC"]'); x.push(await p.$('#apTown')); await p.click('[data-mkt="NJ"]'); x.push(await p.inputValue('#apTown')); return x; })(), ['Fair Haven', null, 'Fair Haven']);
    check('pitch: two different towns: said, and it waits', [(await goState(p))[0], await text(p, '#apUnitAsk'), await text(p, '#apNeed'), await p.inputValue('#apTown')], [true, 'The address says Rumson and the Town box says Fair Haven. Keep one of them.', 'Settle the town first.', 'Fair Haven']);
    await t.ctx.close();
    await go({ member: { name: 'Matt Bloomfield', initials: 'MB', role: 'owner', market: null }, requests: [{ id: 'fr9', market: 'NJ', type: 'resale', address: '12 Test Elm St', unit: null, town: 'Rumson', status: 'waiting', step: null, start_listing: true, pitch: true, message: null, result: {} }] }, { market: 'NJ' });
    await p.selectOption('#apLead', { index: 1 }); await p.fill('#apTown', 'Fair Haven'); await p.fill('#apAddress', '12 Test Elm St'); await p.click('#apGo'); await p.waitForFunction(() => (document.getElementById('apErr') || {}).textContent);
    check('pitch: the same street in another town is being added: said in those words', await text(p, '#apErr'), 'The same address was just asked for in another town. Try again in a few minutes.');
    await t.ctx.close();

    // the same street and unit, already a pitch or a listing in another town: it asks, and never refuses
    { const OWN = { name: 'Matt Bloomfield', initials: 'MB', role: 'owner', market: null }, at = o => deal(Object.assign({ id: 'ot', label: 'Mx Seller', market: 'NJ', address: '12 Test Elm St', unit: null, city: 'Rumson', stage: 'Pitch' }, o));
      const put3 = async (a, town) => { await p.fill('#apAddress', a); await p.dispatchEvent('#apAddress', 'change'); await p.fill('#apTown', town); await p.dispatchEvent('#apTown', 'change'); return [await text(p, '#apUnitAsk'), (await goState(p))[0]]; };
      await go({ member: OWN, props: [at()] }, { market: 'NJ' }); await p.selectOption('#apLead', { index: 1 });
      const Q = '12 Test Elm St in Rumson is already a pitch. Is yours in Fair Haven a different home? If not, correct the town, or open the one that is here.Yes, a different homeOpen the one in Rumson';
      check('pitch: open in another town: it asks, by the address alone, and waits', [await put3('12 Test Elm Street', 'Fair Haven'), await text(p, '#apNeed'), await p.getAttribute('#apOtherGo', 'href')], [[Q, true], 'Say if it\'s a different home first.', '../job/?listing=slug-ot']);
      if (process.env.SHOTS) for (const w of [1280, 390]) { await p.setViewportSize({ width: w, height: 900 }); await p.screenshot({ path: process.env.SHOTS + '/add-other-town-' + w + '.png', fullPage: true }); }
      await p.click('#apSureYes'); const yes = [await text(p, '#apUnitAsk'), (await goState(p))[0]];
      check('pitch: ...Yes lets it go; another town asks again', [yes, (await put3('12 Test Elm St', 'Middletown'))[1]], [['', false], true]);
      await put3('12 Test Elm St', 'Fair Haven'); if (await p.$('#apSureYes')) await p.click('#apSureYes'); await p.click('#apGo'); await p.waitForSelector('#apSteps');
      check('pitch: ...and it is asked for in the town typed', t.writes.map(w => [w.address, w.town]), [['12 Test Elm St', 'Fair Haven']]); await t.ctx.close();
      await go({ member: OWN, props: [at(), at({ id: 'o2', city: 'Middletown' })] }, { market: 'NJ' }); await p.selectOption('#apLead', { index: 1 });
      await put3('12 Test Elm St', 'Fair Haven'); await p.click('#apSureYes'); const second = await text(p, '#apUnitAsk'); await p.click('#apSureYes');
      check('pitch: in two other towns: each is asked about once, then it goes', [/ in (Rumson|Middletown) is already a pitch/.test(second), await text(p, '#apUnitAsk'), (await goState(p))[0]], [true, '', false]); await t.ctx.close();
      for (const [name, o] of [['an archived one', { stage: 'Archived' }], ['a rental', { kind: 'rental' }], ['another unit', { unit: '2B' }], ['another street', { address: '12 Test Oak St' }], ['a buyer\'s', { side: 'buy', stage: 'In contract' }]]) {
        await go({ member: OWN, props: [at(o)] }, { market: 'NJ' }); await p.selectOption('#apLead', { index: 1 });
        check('pitch: in another town, ' + name + ' asks nothing', await put3('12 Test Elm St', 'Fair Haven'), ['', false]); await t.ctx.close();
      } }

    // one that failed, whose home is here now, is no longer missing: by its task, or by its address
    { const f = x => Object.assign(openAsk({ pitch: true, status: 'failed', message: 'x', asked_at: new Date().toISOString() })[0], x);
      await go({ requests: [f({ id: 'c1', task_gid: '77' }), f({ id: 'c2', unit: '5B' }), f({ id: 'c3', unit: '6C' })], props: [deal({ stage: 'Pitch', asana_gid: '77', address: '9 Other St', unit: '1' }), deal({ stage: 'Pitch', address: '1 Test Street', unit: '5b' })] });
      check('pitch: a failed ask whose page came later is not called missing', await p.$$eval('#apAsked [data-ask]', b => b.map(x => x.dataset.ask)), ['c3']); await t.ctx.close(); }

    // asked for earlier and not there yet: seen again when the page is opened again
    const ago = h => new Date(Date.now() - h * 3600000).toISOString(), was = x => Object.assign(openAsk({ pitch: true, point_person: 'katie-cook', pitch_on: SOON })[0], x);
    await go({ requests: [was({ id: 'a1', asked_at: ago(1), status: 'waiting', step: null }), was({ id: 'a2', asked_at: ago(2), unit: '5B', town: 'Brooklyn', status: 'failed', step: null, message: 'Asana is busy. Nothing was made. Try again in a few minutes.' }),
      was({ id: 'a3', asked_at: ago(3), unit: '6C', status: 'done' }), was({ id: 'a4', asked_at: ago(4), unit: '6C', status: 'failed' }), was({ id: 'a5', asked_at: ago(80), unit: '7D', status: 'failed' }), was({ id: 'a6', asked_at: ago(1), market: 'NJ', unit: '8E' }),
      was({ id: 'a7', asked_at: ago(5), unit: '9F', status: 'failed', message: 'This address is already a pitch.' }), was({ id: 'a8', asked_at: ago(6), unit: '10G', status: 'failed', step: 'sending', message: 'x' }), was({ id: 'a9', asked_at: ago(90), unit: '11H', status: 'waiting' })] });
    check('pitch: one still waiting and one that failed are named; a finished, an old, a since-made, one that was here already and another market\'s are not; one never begun stays however old, as not made', await p.$$eval('#apAsked [data-ask]', b => b.map(x => x.textContent)), ['1 Test St, 4A \u00b7 Pitch, waiting', '1 Test St, 5B \u00b7 Pitch, not finished', '1 Test St, 10G \u00b7 Pitch, not finished', '1 Test St, 11H \u00b7 Pitch, not finished']);
    if (process.env.SHOTS) for (const w of [1280, 390]) { await p.setViewportSize({ width: w, height: 900 }); await p.screenshot({ path: process.env.SHOTS + '/pitch-asked-' + w + '.png', fullPage: true }); }
    await p.setViewportSize({ width: 390, height: 844 });
    check('pitch: 390 px: they fit, 44 px high', await p.evaluate(() => [document.documentElement.scrollWidth <= document.documentElement.clientWidth, [...document.querySelectorAll('#apAsked button')].every(e => e.getBoundingClientRect().height >= 43.5)]), [true, true]);
    await p.click('[data-ask="a2"]'); await p.waitForSelector('#apSteps');
    check('pitch: the failed one says why', /Asana is busy/.test(await text(p, '#apSteps')), true);
    await p.click('#apAgain');
    check('pitch: Try again starts from what was asked for, and it is still named', [await p.inputValue('#apAddress'), await p.inputValue('#apUnit'), await p.inputValue('#apPitchOn'), await pressed(p, '#apWhatPitch'), (await p.$$('#apAsked [data-ask]')).length, t.writes.length], ['1 Test St', '5B', SOON, 'true', 4, 0]);
    check('pitch: ...with its borough, in a box that can be seen', await townIn(p), 'Brooklyn');
    await p.click('[data-ask="a9"]'); await p.waitForSelector('#apSteps'); const offDays = await text(p, '#apSteps'); await p.click('#apAgain');
    check('pitch: one asked for while the computer was off, days ago: it says so, and nothing typed is lost', [/was off for too long after this was asked for\. Nothing was made/.test(offDays), await p.inputValue('#apAddress'), await p.inputValue('#apUnit'), await p.inputValue('#apPitchOn'), t.writes.length], [true, '1 Test St', '11H', SOON, 0]);
    await p.click('#apGo'); await p.waitForFunction(() => (document.getElementById('apErr') || {}).textContent);
    check('pitch: ...asked again before the computer has let the old one go: it says to wait, never that it is on its way', [await text(p, '#apErr'), t.T.folder_requests.length], ['Matt\'s computer is still off, or only just back on. Try again in a few minutes.', 9]);
    await p.click('[data-ask="a2"]'); await p.waitForSelector('#apSteps'); await p.click('#apAgain');
    const sent = t.writes.length;   // the one press above, refused
    for (const [id, what] of [['a1', 'a waiting one'], ['a8', 'one that may have been made']]) {
      await p.click('[data-ask="' + id + '"]'); await p.waitForSelector('#apSteps'); const back = await text(p, '#apAgain'); await p.click('#apAgain');
      check('pitch: ' + what + ' opened from the list has a way back, to what was being typed', [back, await p.inputValue('#apAddress'), await p.inputValue('#apUnit'), await p.inputValue('#apPitchOn'), t.writes.length - sent], ['Back to the form', '1 Test St', '5B', SOON, 0]);
    }
    await p.click('[data-ask="a1"]'); await p.waitForSelector('#apSteps');
    Object.assign(t.T.folder_requests.find(x => x.id === 'a1'), { status: 'done', step: 'listing', listing_id: 'N1' }); await p.waitForSelector('#apListing', { timeout: 5000 }); await p.click('#apAgain');
    check('pitch: the waiting one is followed to its page, then leaves the list', await p.$$eval('#apAsked [data-ask]', b => b.map(x => x.dataset.ask).sort()), ['a2', 'a8', 'a9']);
    await t.ctx.close();

    // the switch can't be read: said, never a page with the choice just missing
    for (const how of ['slow', 'down']) {
      t = await open(browser, { sw: ON_ALL, pitch: PON, member: NYC, switchDown: how }); await t.page.waitForSelector('#apGo');
      check('pitch: the switch is ' + how + ': the page says it could not check', [/^Couldn't check whether a listing or a pitch can be added/.test(await text(t.page, '#apUnsure')), (await goState(t.page))[1]], [true, 'Make the folder']);
      await t.ctx.close();
    }

    // New Jersey: the town
    await go({ member: OWNER }, { market: 'NJ' }); await p.fill('#apAddress', '12 Elm St'); await p.selectOption('#apLead', { index: 1 });
    const no = [(await goState(p))[0], await text(p, '#apNeed')]; await p.fill('#apTown', 'Red Bank');
    check('pitch: New Jersey asks for the town, and nothing holds it after that', [no[0], /town/i.test(no[1]), await goState(p)], [true, true, [false, 'Add the pitch']]);
    await t.ctx.close();
    t = await open(browser, { sw: ON_ALL, pitch: PON, viewas: 'ops-nyc' }); p = t.page; await p.click('#apWhatPitch'); await startForm(p);
    check('pitch: under View as it is drawn and can\'t be sent', [(await goState(p))[0], t.writes.length], [true, 0]);
    await t.ctx.close();
  }

  await browser.close();
  if (failures.length) {
    console.log(pass + ' passed, ' + failures.length + ' failed\n');
    failures.forEach(f => console.log('  FAIL ' + f));
    process.exit(1);
  }
  console.log(pass + ' passed');
})().catch(e => { console.log('  FAIL ' + (e.stack || e)); process.exit(1); });
