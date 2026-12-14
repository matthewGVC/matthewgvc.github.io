/* ============================================================
   Browser tests for "Add a property to Drive" (workspace/add-place/, stage 9, Task 4) and the Resell page's link to it.
   Supabase is mocked by request interception (made-up rows; nothing real); the folder_requests table is a list the
   test moves along by hand, as Matt's desktop would.

     BASE=http://localhost:8090 node scripts/test-add-place.js
   ============================================================ */
'use strict';
const { chromium } = require('playwright');
const BASE = process.env.BASE || 'http://localhost:8080';

let pass = 0;
const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}
const json = (r, status, body) => r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
const NYC = { name: 'Ayuen', initials: 'AG', role: 'ops', market: 'NYC' };

async function open(browser, opts) {
  opts = opts || {};
  const ctx = await browser.newContext(opts.phone ? { viewport: { width: 375, height: 812 } } : {});
  if (!opts.plain) await ctx.addInitScript(() => { try { localStorage.setItem('gvc.words.raw', '1'); } catch (e) { /* about:blank */ } });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: BASE });
  const page = await ctx.newPage();
  const errors = [], writes = [], T = { folder_requests: opts.requests || [] };
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(() => localStorage.setItem('gvc.props.session', JSON.stringify({ access_token: 't', refresh_token: 'r', expires_at: Date.now() + 1e8 })));
  await page.addInitScript(() => { window.__jobPollMs = 100; });
  await page.route('**/rest/v1/**', r => {
    const u = new URL(r.request().url()), table = u.pathname.split('/').pop(), m = r.request().method();
    if (table === 'members') return json(r, 200, [opts.member || { name: 'Matt Bloomfield', initials: 'MB', role: 'owner', market: null }]);
    if (table === 'folder_requests' && m === 'POST') {
      const body = JSON.parse(r.request().postData() || '{}');
      writes.push(body);
      if (opts.refuse) return json(r, 403, { code: '42501', message: 'new row violates row-level security policy' });
      const open = T.folder_requests.find(x => /waiting|working/.test(x.status) && x.market === body.market && x.address.toLowerCase() === body.address.toLowerCase() && String(x.unit || '') === String(body.unit || ''));
      if (open) return json(r, 409, { code: '23505', message: 'duplicate key' });
      const row = Object.assign({ id: 'fr' + (T.folder_requests.length + 1), status: 'waiting', asked_at: new Date().toISOString(), asked_name: 'Matt Bloomfield', message: null, result: {} }, body);
      T.folder_requests.unshift(row);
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
  return { page, errors, writes, T, ctx };
}
const text = (page, sel) => page.$eval(sel, e => e.textContent.replace(/\s+/g, ' ').trim()).catch(() => null);
const pressed = (page, sel) => page.$eval(sel, e => e.getAttribute('aria-pressed')).catch(() => null);
const visible = (page, sel) => page.$eval(sel, e => !e.hidden && e.getClientRects().length > 0).catch(() => false);

(async () => {
  const browser = await chromium.launch();
  let t, p;

  /* ---------- the page loads its words and markets first ---------- */
  t = await open(browser);
  p = t.page;
  check('no page errors', t.errors, []);
  check('words.js and markets.js load before the page\'s own script', await p.evaluate(() => {
    const src = [...document.scripts].map(s => s.getAttribute('src') || 'inline');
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
  for (const [role, may] of [['owner', true], ['ops', true], ['admin', false], ['marketing', false], ['team', false], ['shared', false]]) {
    t = await open(browser, { member: { name: 'Some One', initials: 'SO', role, market: null } });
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
  Object.assign(t.T.folder_requests[0], { status: 'done', message: 'Made it.', result: { path: 'GVC - New York/Building Information/153 E57/8F', url: 'https://drive.google.com/drive/folders/NEWF', asana: { stepOpen: true } } });
  await p.waitForFunction(() => /^Made/.test(document.getElementById('apState').textContent));
  check('made: Open folder is a Drive link in a new tab, Copy Drive link is there',
    [await p.$eval('#apOpen', a => [a.textContent.trim(), a.getAttribute('href').split('?')[0], a.target, a.rel]), await text(p, '#apCopy')], [['Open folder', 'https://drive.google.com/drive/folders/NEWF', '_blank', 'noopener'], 'Copy Drive link']);
  check('made: the message and Asana\'s open step show, the link is ready so no "isn\'t ready"', await p.$$eval('[data-note]', e => e.map(x => x.textContent)), ['Made it.', 'Asana\'s folder step is still open: tick it when you like.']);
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
  check('a refusal reads as one plain sentence', await text(p, '#apErr'), 'Only the owner and ops managers can make a folder.');
  await t.ctx.close();

  /* ---------- the Resell page's link ---------- */
  for (const [role, may] of [['owner', true], ['ops', true], ['admin', false], ['marketing', false], ['team', false], ['shared', false]]) {
    t = await open(browser, { path: '/workspace/jobs/', member: { name: 'Some One', initials: 'SO', role, market: null } });
    check('Resell: ' + role + (may ? ' sees Add a property to Drive' : ' does not'), await t.page.$eval('#addPlace', a => [!a.hidden && a.getClientRects().length > 0, a.getAttribute('href')]), [may, '../add-place/']);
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
  check('375 px Resell: no sideways scroll, the link is 44 px', [await t.page.evaluate(() => document.documentElement.scrollWidth <= 376), await t.page.$eval('#addPlace', a => a.getBoundingClientRect().height >= 43.5)], [true, true]);
  await t.ctx.close();

  /* ---------- no em or en dash ---------- */
  t = await open(browser);
  await t.page.click('[data-mkt="NYC"]'); await t.page.fill('#apAddress', '153 E57');
  check('no em or en dash shown on the page', (await t.page.evaluate(() => document.body.innerText)).match(/[\u2013\u2014]/g), null);
  await t.ctx.close();

  await browser.close();
  if (failures.length) {
    console.log(pass + ' passed, ' + failures.length + ' failed\n');
    failures.forEach(f => console.log('  FAIL ' + f));
    process.exit(1);
  }
  console.log(pass + ' passed');
})().catch(e => { console.log('  FAIL ' + (e.stack || e)); process.exit(1); });
