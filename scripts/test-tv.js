/* ============================================================
   Browser tests for the office board (stage 8, Task 9): /workspace/tv/?NYC.
   Supabase is mocked by request interception: a made-up board in the shape tv_board(p_market) returns
   (nothing real). The board is read through that one rpc only; the test also feeds it keys it must never
   return (a closing price, a seller, a calendar title) and checks they are never drawn. Run with the site served:

     python -m http.server 8080          (from the repo root)
     BASE=http://localhost:8080 node scripts/test-tv.js

   Writes exports/stage8-tv-<size>.png at 1280x720, 1920x1080 and 3840x2160 when SHOT=1 (the default here).
   ============================================================ */
'use strict';

const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
const BASE = process.env.BASE || 'http://localhost:8080';
const SUPA = (fs.readFileSync(path.join(__dirname, '..', 'assets', 'js', 'supabase-config.js'), 'utf8').match(/url:\s*'(https:[^']+)'/) || [])[1];
const OUT = path.join(__dirname, '..', 'exports');

let pass = 0;
const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}
const ok = (name, cond, detail) => check(name + (cond ? '' : '  ' + (detail || '')), !!cond, true);

/* ---------------- the made-up board ---------------- */

const tzDay = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
const plus = (n) => { const d = new Date(tzDay(new Date()) + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

const SECRETS = ['999111', '888222', 'SELLERSECRET', 'NOTESECRET', 'CALTITLE', 'LOCSECRET', 'UNITSECRET', 'BUYSECRET', 'DRIVESECRET'];

function prop(id, street, stage, extra) {
  extra = extra || {};
  return Object.assign({
    id, slug: 's-' + id, label: street, kind: 'sale', market: 'NYC', stage, side: 'list', dev_project_id: null, place_id: null, asana_gid: null,
    core: Object.assign({ address: street, unit: '', city: 'New York', agentIds: ['katie-cook'], price: 1000000, beds: 2, baths: 1 }, extra.core || {}),
    de: extra.de || {}, milestones: extra.milestones || {},
    match: null, scan: null, drive_folder: null, folder_state: null, asana: null, de_listing_id: null
  }, extra.row || {});
}

function board() {
  return {
    properties: [
      prop('p1', '11 Hudson Street', 'Pitch', { core: { agentIds: ['katie-cook'], price: 777777 } }),
      prop('p2', '22 Bleecker Street', 'Prep', { de: { price: 2100000 } }),
      prop('p3', '33 Greene Street', 'Live', { de: { price: 1250000, status: 'Active' }, core: { closePrice: 999111 } }),
      prop('p4', '44 Mercer Street', 'Live', { row: { kind: 'rental' }, de: { price: 6500 }, core: { agentIds: ['john-gasdaska'] } }),
      prop('p5', '55 Prince Street', 'Accepted offer', { de: { price: 1800000 }, milestones: { acceptedOfferOn: { on: plus(-2) } } }),
      prop('p6', '66 Spring Street', 'In contract', {
        de: { price: 3300000 }, core: { closePrice: 999111, contractPrice: 888222, sellerName: 'SELLERSECRET', notes: 'NOTESECRET' },
        milestones: { contractOn: { on: plus(3) }, ccOn: { on: plus(9) }, closedOn: plus(11) }
      }),
      prop('p7', '77 Broome Street', 'In contract', { de: { price: 900000 }, milestones: { ccOn: { on: plus(30) }, contractOn: { on: plus(-5) } } }),
      // never drawn: a development's unit, and our own purchase
      prop('u1', 'UNITSECRET 4B Meridian Way', 'Live', { row: { dev_project_id: 'd1' }, de: { price: 5555555 } }),
      prop('b1', 'BUYSECRET Lane', 'Live', { row: { side: 'buy' } })
    ],
    pitches: [{ id: 'q1', slug: 'q-1', label: '88 Crosby Street', market: 'NYC', outcome: 'open', pitched_on: plus(-4), core: { price: 424242 }, version: null, folder_state: null, drive_folder: null }],
    devProjects: [{ id: 'd1', slug: 'meridian', label: 'The Meridian', market: 'NYC', archived_at: null, size_band: '40 units', milestones: { agreement: { done: true }, construction: { done: true } }, schedule: 'DRIVESECRET' }],
    events: [
      { starts_at: new Date(Date.now() + 2 * 864e5).toISOString(), all_day: false, place: '33 Greene Street', title: 'CALTITLE', location: 'LOCSECRET', notes: 'NOTESECRET' },
      { starts_at: new Date(Date.now() + 40 * 864e5).toISOString(), all_day: false, place: '99 Far Away Road' }
    ]
  };
}

function bigBoard(n) {
  const stages = ['Pitch', 'Prep', 'Live', 'Accepted offer', 'In contract'];
  const b = { properties: [], pitches: [], devProjects: [], events: [] };
  for (let i = 0; i < n; i++) {
    const st = stages[i % 5];
    b.properties.push(prop('bp' + i, (100 + i) + ' Testing Avenue ' + String.fromCharCode(65 + (i % 26)), st, { de: { price: 1000000 + i * 1000 } }));
  }
  for (let i = 0; i < 9; i++) b.events.push({ starts_at: new Date(Date.now() + (1 + i % 6) * 864e5).toISOString(), all_day: false, place: (200 + i) + ' Showing Place Number ' + i });
  return b;
}

/* ---------------- the browser ---------------- */

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };

async function newPage(browser, st, opts) {
  opts = opts || {};
  const ctx = await browser.newContext({ viewport: opts.size || { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.errs = [];
  page.on('pageerror', (e) => page.errs.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !(st.quiet && /Failed to load resource|net::ERR/.test(m.text()))) page.errs.push('console: ' + m.text()); });
  if (!opts.signedOut) {
    await page.addInitScript(() => {
      localStorage.setItem('gvc.props.session', JSON.stringify({ access_token: 'stub', refresh_token: 'stub', expires_at: Date.now() + 36e5 }));
    });
  }
  await page.route(SUPA + '/**', async (route) => {
    const req = route.request(), url = req.url();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    if (/\/rest\/v1\/rpc\/tv_board/.test(url)) {
      st.calls++;
      st.lastBody = req.postData();
      if (st.gate) await st.gate;
      if (st.fail) return route.abort('failed');
      // a signed-in account that is not a TV login: PostgREST answers 403 with Postgres's 42501
      if (st.refuse) return route.fulfill({ status: 403, headers: Object.assign({ 'content-type': 'application/json' }, CORS), body: JSON.stringify({ code: '42501', message: 'Not allowed.' }) });
      return route.fulfill({ status: 200, headers: Object.assign({ 'content-type': 'application/json' }, CORS), body: JSON.stringify(st.board) });
    }
    st.other.push(url);
    return route.fulfill({ status: 404, headers: Object.assign({ 'content-type': 'application/json' }, CORS), body: '{}' });
  });
  return page;
}

async function boardUp(page) { await page.waitForSelector('#tv:not([hidden]) .col', { timeout: 15000 }); await page.waitForTimeout(300); }

/* what the screen shows, and whether any of it overflows or is cut off */
async function measure(page) {
  return page.evaluate(() => {
    const W = window.innerWidth, H = window.innerHeight, out = { text: document.body.innerText, bad: [] };
    const root = document.getElementById('tv');
    out.docW = document.documentElement.scrollWidth; out.docH = document.documentElement.scrollHeight; out.W = W; out.H = H;
    root.querySelectorAll('*').forEach((el) => {
      if (!el.offsetParent && getComputedStyle(el).position !== 'fixed') return;
      const r = el.getBoundingClientRect();
      if (!r.width && !r.height) return;
      if (r.left < -1 || r.right > W + 1 || r.top < -1 || r.bottom > H + 1) out.bad.push('outside screen: ' + el.className + ' ' + (el.textContent || '').slice(0, 30));
    });
    document.querySelectorAll('.cards, .slist').forEach((el) => { if (el.scrollHeight > el.clientHeight + 1) out.bad.push('cut off: ' + el.className + ' ' + el.scrollHeight + '>' + el.clientHeight); });
    document.querySelectorAll('.card').forEach((el) => { if (!el.hidden && el.scrollWidth > el.clientWidth + 1) out.bad.push('card too wide: ' + el.textContent.slice(0, 30)); });
    document.querySelectorAll('.ev').forEach((el) => { if (!el.hidden && el.scrollWidth > el.clientWidth + 1) out.bad.push('date too wide: ' + el.textContent.slice(0, 30)); });
    out.cols = [...document.querySelectorAll('.col')].map((c) => ({
      title: c.querySelector('h2').textContent, count: +c.querySelector('.ch b').textContent,
      shown: [...c.querySelectorAll('.card')].filter((k) => !k.hidden).length, all: c.querySelectorAll('.card').length,
      more: (c.querySelector('.more') || {}).hidden === false ? c.querySelector('.more').textContent : '', names: [...c.querySelectorAll('.card .cn')].map((n) => n.textContent)
    }));
    out.s = +getComputedStyle(root).getPropertyValue('--s');
    out.strip = [...document.querySelectorAll('.ev')].filter((e) => !e.hidden).map((e) => e.textContent);
    out.smore = (document.querySelector('.smore') || {}).hidden === false ? document.querySelector('.smore').textContent : '';
    out.clickable = root.querySelectorAll('a,button,input,select,textarea,[tabindex]').length;
    return out;
  });
}

(async () => {
  const browser = await chromium.launch();
  fs.mkdirSync(OUT, { recursive: true });
  const fresh = (b) => ({ board: b, calls: 0, other: [], fail: false, quiet: false });

  /* ---- the board, at three sizes ---- */
  const sizes = [[1280, 720], [1920, 1080], [3840, 2160]];
  for (const [w, h] of sizes) {
    const st = fresh(board());
    const page = await newPage(browser, st, { size: { width: w, height: h } });
    await page.goto(BASE + '/workspace/tv/?NYC');
    await boardUp(page);
    const m = await measure(page);
    const tag = w + 'x' + h;
    if (w === 1920) {
      const byTitle = Object.fromEntries(m.cols.map((c) => [c.title, c]));
      check('columns, in order', m.cols.map((c) => c.title), ['Pitch', 'Prep', 'Live', 'Accepted offer', 'In contract', 'Developments']);
      check('cards per column', m.cols.map((c) => c.shown), [2, 1, 2, 1, 2, 1]);
      check('pitches: the pitch-stage deal and the open pitch', byTitle.Pitch.names.sort(), ['11 Hudson Street', '88 Crosby Street']);
      ok('a deal card shows its name, lead agent and asking price', /33 Greene Street\s*\n?\s*Katie Cook\s*\n?\s*\$1,250,000/.test(m.text.replace(/\s+/g, ' ').replace(/Greene Street /, 'Greene Street\n')) || (/33 Greene Street/.test(m.text) && /Katie Cook/.test(m.text) && /\$1,250,000/.test(m.text)), m.text);
      ok('Prep shows its asking price', /\$2,100,000/.test(m.text));
      ok('a rental shows /mo and its own lead agent', /\$6,500\/mo/.test(m.text) && /John Gasdaska/.test(m.text), m.text);
      ok('a pitch shows no price', !/777,777|424,242/.test(m.text) && !/\$/.test((await page.locator('.s-pitch').innerText())));
      check('a development is one row', byTitle['Developments'].names, ['The Meridian']);
      // its phase (dev-milestones.js): Land & plans is done (agreement; a multi-unit development needs no land row), Design is next
      ok('the development shows its phase in words', /Design/.test(await page.locator('.s-dev').innerText()));
      ok('a development\'s units never appear', !/Meridian Way|4B/.test(m.text));
      ok('our own purchase never appears', !/BUYSECRET/.test(m.text));
      SECRETS.forEach((s) => ok('never drawn: ' + s, m.text.indexOf(s) === -1));
      ok('no unit price either', !/5,555,555/.test(m.text));
      ok('plain words: no "DE" and no "helper"', !/\bDE\b/.test(m.text) && !/helper/i.test(m.text));
      ok('big state name', /^New York$/m.test(m.text), m.text.slice(0, 60));
      const t = await page.locator('#time').innerText();
      const f = (d) => new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' }).format(d);
      ok('time in the office\'s time zone', t === f(new Date()) || t === f(new Date(Date.now() - 60000)), t);
      const strip = m.strip.join(' | ');
      ok('dates: the open house, place and time only', /Greene Street/.test(strip) && /Open house · \d{1,2}:\d{2} [AP]M/.test(strip), strip);
      ok('dates: contract signing, contract closing and closing, by deal name', /66 Spring Street[^|]*Contract signing/.test(strip) && /66 Spring Street[^|]*Contract closing/.test(strip) && /66 Spring Street[^|]*Closing$/m.test(m.strip.filter((s) => /Closing/.test(s) && !/Contract closing/.test(s)).join('\n')), strip);
      ok('dates: nothing past 14 days or already gone', !/Far Away|77 Broome/.test(strip), strip);
      check('dates: chips say the day', /^(Today|Tomorrow|[A-Z][a-z]{2} \d{1,2})/.test(m.strip[0]), true);
      check('nothing clickable once running', m.clickable, 0);
      ok('the F11 hint on first load', await page.locator('#hint').isVisible() && /F11/.test(await page.locator('#hint').innerText()));
      check('read through tv_board with the market', JSON.parse(st.lastBody), { p_market: 'NYC' });
      check('nothing else was read', st.other, []);
      await page.reload(); await boardUp(page);
      ok('the F11 hint is gone on the next load', !(await page.locator('#hint').isVisible()));
    }
    check(tag + ': nothing overflows or is cut off', m.bad, []);
    check(tag + ': the page does not scroll', [m.docW <= m.W, m.docH <= m.H], [true, true]);
    check(tag + ': no console errors', page.errs, []);
    await page.reload(); await boardUp(page);
    await page.screenshot({ path: path.join(OUT, 'stage8-tv-' + tag + '.png') });
    if (w === 1920) await page.screenshot({ path: path.join(OUT, 'stage8-review-after-tv-normal.png') });
    await page.context().close();
  }

  /* ---- 80 deals: shrink the type, then "and N more" ---- */
  for (const [w, h] of sizes) {
    const st = fresh(bigBoard(80));
    const page = await newPage(browser, st, { size: { width: w, height: h } });
    await page.goto(BASE + '/workspace/tv/?NYC');
    await boardUp(page);
    const m = await measure(page);
    const tag = '80 deals at ' + w + 'x' + h;
    check(tag + ': nothing overflows or is cut off', m.bad, []);
    check(tag + ': every column counts its 16', m.cols.map((c) => c.count), [16, 16, 16, 16, 16]);
    ok(tag + ': type shrank before anything was dropped', m.s <= 0.92 || m.cols.every((c) => !c.more), 's=' + m.s);
    m.cols.forEach((c) => {
      if (c.more) check(tag + ': "and N more" matches the cards left out (' + c.title + ')', c.more, 'and ' + (c.all - c.shown) + ' more');
      else check(tag + ': (' + c.title + ') all shown', c.shown, 16);
    });
    if (w === 1920) {
      const sz = await page.evaluate(() => {
        const px = (sel) => Math.min(...[...document.querySelectorAll(sel)].filter((e) => !e.closest('.card').hidden).map((e) => parseFloat(getComputedStyle(e).fontSize)));
        return { cn: px('.cn'), cm: px('.cm, .cm b') };
      });
      ok(tag + ': the type floor is held (not shrunk below 0.8)', m.s >= 0.8, 's=' + m.s);
      ok(tag + ': smallest address text is at least 18px', sz.cn >= 18, JSON.stringify(sz));
      ok(tag + ': smallest agent and price text is at least 14px', sz.cm >= 14, JSON.stringify(sz));
      await page.screenshot({ path: path.join(OUT, 'stage8-review-after-tv-crowded.png') });
      console.log('80 deals at 1920x1080: s=' + m.s + ' address ' + sz.cn.toFixed(1) + 'px, agent/price ' + sz.cm.toFixed(1) + 'px');
    }
    if (w === 1280) {
      ok(tag + ': smallest screen shrank to the floor and says "and N more"', m.s < 1 && m.cols.some((c) => /^and \d+ more$/.test(c.more)), JSON.stringify(m.cols.map((c) => c.more)) + ' s=' + m.s);
    }
    ok(tag + ': the dates strip fits and says "and N more" when it is cut', m.smore === '' || /^and \d+ more$/.test(m.smore), m.smore);
    check(tag + ': no console errors', page.errs, []);
    await page.context().close();
  }

  /* ---- a refresh with the network down keeps the board ---- */
  {
    const st = fresh(board());
    const page = await newPage(browser, st);
    await page.clock.install({ time: new Date() });
    await page.goto(BASE + '/workspace/tv/?NYC');
    await boardUp(page);
    const before = (await measure(page)).cols.map((c) => c.names);
    ok('no "Last updated" line while the connection is good', !(await page.locator('#stale').isVisible()));
    st.fail = true; st.quiet = true;
    await page.clock.fastForward(5 * 60 * 1000 + 2000);
    await page.waitForFunction(() => !document.getElementById('stale').hidden, null, { timeout: 8000 });
    const after = await measure(page);
    check('network down: the same board stays', after.cols.map((c) => c.names), before);
    ok('network down: "Last updated 10:42 AM" style line', /^Last updated \d{1,2}:\d{2} [AP]M$/.test(await page.locator('#stale').innerText()), await page.locator('#stale').innerText());
    ok('network down: nothing is cut off', after.bad.length === 0, after.bad.join('; '));
    check('network down: no sign-in box pops up', await page.locator('dialog.gvc-signin').count(), 0);
    st.fail = false;
    st.board = Object.assign(board(), { properties: board().properties.filter((p) => p.id !== 'p2') });
    await page.clock.fastForward(5 * 60 * 1000 + 2000);
    await page.waitForFunction(() => document.getElementById('stale').hidden, null, { timeout: 8000 });
    const back = await measure(page);
    check('back online: the new board is drawn without the line', back.cols.map((c) => c.shown), [2, 0, 2, 1, 2, 1]);
    check('network test: no console errors', page.errs, []);
    await page.context().close();
  }

  /* ---- the type is fitted again when a web font arrives late ---- */
  {
    const st = fresh(bigBoard(80));
    const page = await newPage(browser, st, { size: { width: 1280, height: 720 } });
    await page.goto(BASE + '/workspace/tv/?NYC');
    await boardUp(page);
    const fitted = await measure(page);
    ok('late fonts: the crowded board fits to begin with', fitted.bad.length === 0 && fitted.s < 1, fitted.bad.join('; ') + ' s=' + fitted.s);
    // as if the first fit had run on the fallback font: the sizes back at 100% and every card shown again
    await page.evaluate(() => {
      document.getElementById('tv').style.setProperty('--s', '1');
      document.querySelectorAll('.card').forEach((k) => { k.hidden = false; });
      document.querySelectorAll('.more').forEach((m) => { m.hidden = true; });
    });
    const broken = await measure(page);
    ok('late fonts: (set-up) the board is cut off until it is fitted again', broken.bad.length > 0, 'nothing was cut off');
    await page.evaluate(() => document.fonts.dispatchEvent(new Event('loadingdone')));
    await page.waitForTimeout(200);
    const refit = await measure(page);
    check('late fonts: a late font load fits the board again', [refit.bad, refit.s < 1], [[], true]);
    check('late fonts: no console errors', page.errs, []);
    await page.context().close();
  }

  /* ---- before the first board: the state and the clock, not a blank page ---- */
  {
    const st = fresh(board());
    let release; st.gate = new Promise((r) => { release = r; });
    const page = await newPage(browser, st);
    await page.goto(BASE + '/workspace/tv/?NYC');
    await page.waitForSelector('#tv.quiet:not([hidden])');
    await page.waitForFunction(() => document.getElementById('time').textContent.trim() !== '');
    check('quiet: the state name and the clock show', [await page.locator('#state').innerText(), /^\d{1,2}:\d{2} [AP]M$/.test(await page.locator('#time').innerText())], ['New York', true]);
    check('quiet: no board and no dates strip are drawn, nothing is clickable', [await page.locator('#board').isVisible(), await page.locator('#strip').isVisible(), await page.locator('#tv a, #tv button, #say button').count()], [false, false, 0]);
    release();
    await boardUp(page);
    check('quiet: the board replaces it', [await page.locator('#tv.quiet').count(), await page.locator('#board').isVisible()], [0, true]);
    check('quiet: no console errors', page.errs, []);
    await page.context().close();
  }

  /* ---- signed in, but not as a TV login: say so, no retry loop ---- */
  {
    const st = fresh(board()); st.refuse = true; st.quiet = true;
    const page = await newPage(browser, st);
    await page.clock.install({ time: new Date() });
    await page.goto(BASE + '/workspace/tv/?NYC');
    await page.waitForSelector('#say:not([hidden]) button');
    const sayText = (await page.locator('#say').innerText()).replace(/\s+/g, ' ').trim();
    check('refused: says what is wrong, with one Sign in button', [sayText, await page.locator('#say button').count(), await page.locator('#say button').innerText()], ["This sign-in can't show the board. SIGN IN", 1, 'SIGN IN']);
    ok('refused: it is not "Waiting for the connection"', !/Waiting/.test(sayText), sayText);
    check('refused: the board is not shown, nothing else is clickable', [await page.locator('#tv').isVisible(), await page.locator('#tv a, #tv button').count()], [false, 0]);
    const calls = st.calls;
    for (let i = 0; i < 3; i++) { await page.clock.fastForward(5 * 60 * 1000 + 31000); await page.waitForTimeout(250); }
    check('refused: the retry loop stopped (no more reads in 15 minutes)', st.calls, calls);
    await page.locator('#say button').click();
    await page.waitForSelector('dialog.gvc-signin[open]');
    check('refused: the Sign in button signs out and asks for the office login', [await page.locator('dialog.gvc-signin').count(), await page.evaluate(() => !!localStorage.getItem('gvc.props.session'))], [1, false]);
    check('refused: no console errors', page.errs, []);
    await page.context().close();
  }

  /* ---- no connection at the start: one retry chain, never stacked ---- */
  {
    const st = fresh(board()); st.fail = true; st.quiet = true;
    const page = await newPage(browser, st);
    await page.clock.install({ time: new Date() });
    await page.goto(BASE + '/workspace/tv/?NYC');
    await page.waitForFunction(() => /Waiting for the connection/.test(document.getElementById('say').innerText));
    const per = [];
    for (let i = 0; i < 4; i++) {
      const before = st.calls;
      await page.clock.fastForward(i === 0 ? 5 * 60 * 1000 + 1000 : 31000);
      await page.waitForTimeout(300);
      per.push(st.calls - before);
    }
    check('waiting: each wait brings exactly one read (no second retry chain after five minutes)', per, [1, 1, 1, 1]);
    check('waiting: no button while it waits', await page.locator('#say button').count(), 0);
    st.fail = false;
    await page.clock.fastForward(31000);
    await boardUp(page);
    check('waiting: the board comes up when the connection returns', await page.locator('#tv').isVisible(), true);
    check('waiting: no console errors', page.errs, []);
    await page.context().close();
  }

  /* ---- wrong or missing market: one line ---- */
  for (const q of ['', '?', '?XX', '?market=ZZ']) {
    const st = fresh(board());
    const page = await newPage(browser, st);
    await page.goto(BASE + '/workspace/tv/' + q);
    await page.waitForSelector('#say:not([hidden])');
    check('link "' + q + '": the one-liner', (await page.locator('#say').innerText()).trim(), 'Add ?NYC, ?NJ or ?FL to the link');
    check('link "' + q + '": nothing read, no board', [st.calls, await page.locator('#tv').isVisible()], [0, false]);
    check('link "' + q + '": no console errors', page.errs, []);
    await page.context().close();
  }
  for (const code of ['NJ', 'FL']) {
    const st = fresh(board());
    const page = await newPage(browser, st);
    await page.goto(BASE + '/workspace/tv/?' + code.toLowerCase());
    await boardUp(page);
    check(code + ': asks for its own state', JSON.parse(st.lastBody), { p_market: code });
    check(code + ': its state name', (await page.locator('#state').innerText()), code === 'NJ' ? 'New Jersey' : 'Florida');
    await page.context().close();
  }

  /* ---- signed out: the sign-in box, once ---- */
  {
    const st = fresh(board());
    const page = await newPage(browser, st, { signedOut: true });
    await page.goto(BASE + '/workspace/tv/?NYC');
    await page.waitForSelector('dialog.gvc-signin[open]');
    check('signed out: the sign-in box appears once', await page.locator('dialog.gvc-signin').count(), 1);
    check('signed out: nothing read yet', st.calls, 0);
    await page.context().close();
  }

  await browser.close();
  if (failures.length) {
    console.log(failures.map((f) => '  FAIL ' + f).join('\n'));
    console.log(`\n${pass} passed, ${failures.length} failed`);
    process.exit(1);
  }
  console.log(`test-tv: ${pass} checks passed`);
})().catch((e) => { console.error(e); process.exit(1); });
