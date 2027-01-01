/* ============================================================
   Browser tests for the office board: /workspace/tv/?NYC (the reel: full-screen scenes over a footer that stays).
   Supabase is mocked by request interception: a made-up board in the shape tv_board(p_market) returns
   (nothing real). The board is read through that one rpc only; the test also feeds it keys it must never
   return (a closing price, a seller, a calendar title) and checks they are never drawn. Photos are mocked too
   (https://photos.test/...). Run with the site served:

     python -m http.server 8080 --bind localhost  (from the repo root)
     BASE=http://localhost:8080 node scripts/test-tv.js

   The clock is the test's own (page.clock): it follows the reel by stepping time until #tv[data-at] changes.
   Scenes are measured with reduced motion on (nothing mid-animation); one pass runs with motion on, for errors.
   Pictures of the board are saved only when asked for: SHOTS=<folder> writes tv-reel-<date>-<scene>-<size>.png there.
   The running order itself is tested in Node (test-tv-reel.js).
   ============================================================ */
'use strict';

const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
const BASE = process.env.BASE || 'http://localhost:8080';
const SUPA = (fs.readFileSync(path.join(__dirname, '..', 'assets', 'js', 'supabase-config.js'), 'utf8').match(/url:\s*'(https:[^']+)'/) || [])[1];
const SHOTS = process.env.SHOTS;   // a folder for pictures of the board; none are taken without it
const HERO = fs.readFileSync(path.join(__dirname, '..', 'tools', 'showsheet', 'sample', 'hero.jpg'));
const TINY = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const MIN = 60 * 1000;

let pass = 0;
const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}
const ok = (name, cond, detail) => check(name + (cond ? '' : '  ' + (detail || '')), !!cond, true);

/* ---------------- the made-up boards ---------------- */

const tzDay = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
const plus = (n) => { const d = new Date(tzDay(new Date()) + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

const SECRETS = ['999111', '888222', 'SELLERSECRET', 'NOTESECRET', 'CALTITLE', 'LOCSECRET', 'UNITSECRET', 'BUYSECRET', 'DRIVESECRET'];
const PH = (name) => 'https://photos.test/' + name + '.jpg';

function prop(id, label, stage, extra) {
  extra = extra || {};
  const cut = label.split(' - ');
  return Object.assign({
    id, slug: 's-' + id, label, kind: 'sale', market: 'NYC', stage, side: 'list', dev_project_id: null, place_id: null, asana_gid: '1',
    core: Object.assign({ address: cut[0], unit: cut[1] || '', city: 'New York', neighborhood: 'SoHo', agentIds: ['katie-cook'], price: 1000000, beds: 2, baths: 1 }, extra.core || {}),
    de: extra.de || {}, milestones: extra.milestones || {},
    match: null, scan: null, drive_folder: null, folder_state: null, asana: null, de_listing_id: null
  }, extra.row || {});
}

function board() {
  return {
    properties: [
      prop('p1', '11 Hudson Street - 4A', 'Pitch', { core: { agentIds: ['katie-cook'], price: 777777 } }),
      prop('p2', '22 Bleecker Street - 2', 'Prep', { de: { price: 2100000 } }),
      prop('p3', '33 Greene Street - PH', 'Live', { de: { price: 1250000, status: 'Active', cover: PH('good-3') }, core: { closePrice: 999111 } }),
      prop('p4', '44 Mercer Street - 9C', 'Live', { row: { kind: 'rental' }, de: { price: 6500, cover: PH('good-4') }, core: { agentIds: ['john-gasdaska'] } }),
      // an NJ-style house: a photo, no unit
      prop('p8', '644 Newman Springs Road', 'Live', { de: { price: 1495000, cover: PH('good-8') }, core: { unit: '', neighborhood: '', town: 'Lincroft', city: 'Lincroft' } }),
      prop('p9', '1 Carriage City Plaza at Main and Irving Streets - PH12B', 'Live', { de: { price: 12500000 } }),
      prop('p5', '55 Prince Street - 3F', 'Accepted offer', { de: { price: 1800000 }, milestones: { acceptedOfferOn: { on: plus(-2) } } }),
      prop('p6', '66 Spring Street - 5', 'In contract', {
        de: { price: 3300000 }, core: { closePrice: 999111, contractPrice: 888222, sellerName: 'SELLERSECRET', notes: 'NOTESECRET' },
        milestones: { contractOn: { on: plus(3) }, ccOn: { on: plus(9) }, closedOn: plus(11) }
      }),
      prop('p7', '77 Broome Street - 12', 'In contract', { de: { price: 900000 }, milestones: { ccOn: { on: plus(30) }, contractOn: { on: plus(-5) } } }),
      // never drawn: a development's unit, and our own purchase
      prop('u1', 'UNITSECRET 4B Meridian Way', 'Live', { row: { dev_project_id: 'd1' }, de: { price: 5555555 } }),
      prop('b1', 'BUYSECRET Lane', 'Live', { row: { side: 'buy' } })
    ],
    pitches: [{ id: 'q1', slug: 'q-1', label: '88 Crosby Street', market: 'NYC', outcome: 'open', pitched_on: plus(-4), core: { price: 424242 }, version: null, folder_state: null, drive_folder: null }],
    devProjects: [{ id: 'd1', slug: 'meridian', label: 'The Meridian', market: 'NYC', archived_at: null, status: 'active', size_band: '40 units', milestones: { agreement: { done: true }, construction: { done: true } }, facts: {}, overview: { units: {} }, schedule: 'DRIVESECRET' }],
    events: [
      { starts_at: new Date(Date.now() + 2 * 864e5).toISOString(), all_day: false, place: '33 Greene Street - PH', title: 'CALTITLE', location: 'LOCSECRET', notes: 'NOTESECRET' },
      { starts_at: new Date(Date.now() + 40 * 864e5).toISOString(), all_day: false, place: '99 Far Away Road' }
    ]
  };
}
const STAGE_COUNTS = [2, 1, 4, 1, 2];   // Pitch (the deal and the open pitch), Prep, Live, Accepted offer, In contract

function bigBoard(n) {
  const stages = ['Pitch', 'Prep', 'Live', 'Accepted offer', 'In contract'];
  const b = { properties: [], pitches: [], devProjects: [], events: [] };
  for (let i = 0; i < n; i++) b.properties.push(prop('bp' + i, (100 + i) + ' Testing Avenue Extension ' + String.fromCharCode(65 + (i % 26)) + ' - PH' + i, stages[i % 5], { de: { price: 1000000 + i * 1000 }, milestones: i < 9 ? { contractOn: { on: plus(1 + i) } } : {} }));
  for (let i = 0; i < 9; i++) b.events.push({ starts_at: new Date(Date.now() + (1 + i % 6) * 864e5).toISOString(), all_day: false, place: (200 + i) + ' Showing Place Number ' + i });
  return b;
}

function njBoard() {
  const names = ['1 Carriage City Plaza', '14 Lori Rd', "19 Colt's Gait Ln", '206 3rd Ave', '331 Florence Rd', '37 Nautilus Dr', '40 Chapel Ln', '412 6th Ave', '644 Newman Springs Rd', '758 Navesink River Rd', '8 Hillside Rd', '84 Diane Dr'];
  const stages = ['Pitch', 'Pitch', 'Pitch', 'Pitch', 'Live', 'Pitch', 'Live', 'Pitch', 'In contract', 'Pitch', 'Live', 'Pitch'];
  return {
    properties: names.map((n, i) => prop('n' + i, n, stages[i], { row: { market: 'NJ' }, core: { unit: '', neighborhood: '', town: 'Middletown', city: 'Middletown', price: 900000 + i * 55000 } })),
    pitches: [], events: [],
    devProjects: ['Casa Avenida', 'The Residences at South Street'].map((n, i) => ({ id: 'nd' + i, slug: 'nd' + i, label: n, market: 'NJ', archived_at: null, status: 'active', milestones: {}, facts: {}, overview: { units: {} } }))
  };
}

/* ---------------- the browser ---------------- */

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };

async function newPage(browser, st, opts) {
  opts = opts || {};
  const ctx = await browser.newContext({ viewport: opts.size || { width: 1920, height: 1080 }, deviceScaleFactor: 1, reducedMotion: opts.motion ? 'no-preference' : 'reduce' });
  const page = await ctx.newPage();
  page.errs = [];
  page.on('pageerror', (e) => page.errs.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !(st.quiet && /Failed to load resource|net::ERR/.test(m.text()))) page.errs.push('console: ' + m.text()); });
  if (!opts.signedOut) {
    await page.addInitScript(() => {
      localStorage.setItem('gvc.props.session', JSON.stringify({ access_token: 'stub', refresh_token: 'stub', expires_at: Date.now() + 30 * 864e5 }));   // the tests run the clock on for hours
    });
  }
  st.photos = []; st.callTimes = [];
  await page.route(/^https?:\/\/photos\.test\//, async (route) => {
    const url = route.request().url();
    st.photos.push(url);
    if (/bad/.test(url)) return route.abort('failed');
    if (/never/.test(url)) return;   // never answers
    return route.fulfill({ status: 200, headers: { 'content-type': /tiny/.test(url) ? 'image/png' : 'image/jpeg' }, body: /tiny/.test(url) ? TINY : HERO });
  });
  await page.route(SUPA + '/**', async (route) => {
    const req = route.request(), url = req.url();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    if (/\/rest\/v1\/rpc\/tv_board/.test(url)) {
      st.calls++;
      st.callTimes.push(await page.evaluate(() => Date.now()).catch(() => 0));
      st.lastBody = req.postData();
      if (st.gate) await st.gate;
      if (st.fail) return route.abort('failed');
      // a signed-in account that is not a TV login: PostgREST answers 403 with Postgres's 42501
      if (st.refuse) return route.fulfill({ status: 403, headers: Object.assign({ 'content-type': 'application/json' }, CORS), body: JSON.stringify({ code: '42501', message: 'Not allowed.' }) });
      return route.fulfill({ status: 200, headers: Object.assign({ 'content-type': 'application/json' }, CORS), body: JSON.stringify(st.board) });
    }
    if (/\/auth\/v1\/logout/.test(url)) { st.out = (st.out || 0) + 1; return route.fulfill({ status: 204, headers: CORS }); }
    st.other.push(url);
    return route.fulfill({ status: 404, headers: Object.assign({ 'content-type': 'application/json' }, CORS), body: '{}' });
  });
  await page.clock.install({ time: new Date() });
  return page;
}

const at = (page) => page.getAttribute('#tv', 'data-at');
const kindOf = (page) => page.getAttribute('#tv', 'data-scene');
/* Move the page's clock on, letting the real network and the page's promises keep up. The clock runs every timer on the way, in
   order, whatever the step. A step only sets how soon the page hears an answer: one that arrives during a long step books the
   next read that much late. So take a second at a time where the moment of a read is what is checked, BIG where it is not. */
const BIG = 10000;
async function run(page, ms, step) {
  for (let left = ms; left > 0; left -= step || 1000) { await page.clock.runFor(Math.min(step || 1000, left)); await page.waitForTimeout(15); }
}
/* the same, for a stretch where a read is due every `every` ms: BIG steps between reads, a second at a time from just before one falls due */
async function runReads(page, st, ms, every) {
  const near = Math.min(20000, every / 4);
  for (let left = ms, since = 0; left > 0;) {
    const step = Math.min(left, since < every - near ? Math.min(BIG, every - near - since) : 1000), calls = st.calls;
    await run(page, step, step);
    left -= step; since = st.calls === calls ? since + step : 0;
  }
}
/* the reel is running (the first scene is up) */
async function reelUp(page) {
  for (let i = 0; i < 200 && !(await at(page)); i++) { await page.clock.runFor(100); await page.waitForTimeout(40); }
  if (!(await at(page))) throw new Error('the reel never started');
  await page.waitForTimeout(1200);   // real time, the clock held still: the mocked photos arrive and decode before their 20 seconds can run out
}
/* step time until the next scene is up; false when it has not changed in 70 seconds (a board that holds one scene).
   A step must stay under the shortest scene (a chapter, 8 seconds) so that none goes by unseen. */
async function nextScene(page, step) {
  const was = await at(page);
  step = step || 5000;
  for (let t = 0; t < 70000; t += step) {
    await page.clock.runFor(step); await page.waitForTimeout(12);
    const now = await at(page);
    if (now === was) continue;
    if (+now !== +was + 1) failures.push('a step of the clock went past a whole scene: ' + was + ' to ' + now);
    await page.waitForTimeout(60); return true;
  }
  return false;
}

/* what the scene on screen shows, and whether any of it sticks out, is cut, or is too small */
async function measure(page) {
  return page.evaluate(() => {
    const tv = document.getElementById('tv'), wallEl = document.getElementById('wall'), footEl = document.getElementById('foot');
    const scene = wallEl.lastElementChild, wall = wallEl.getBoundingClientRect(), foot = footEl.getBoundingClientRect(), u = tv.getBoundingClientRect().width / 100;
    const out = { bad: [], kind: tv.getAttribute('data-scene'), text: tv.innerText, scenes: wallEl.children.length, W: window.innerWidth, H: window.innerHeight };
    out.docW = document.documentElement.scrollWidth; out.docH = document.documentElement.scrollHeight;
    out.running = document.getAnimations().filter((a) => a.playState === 'running').length;
    let min = 1e9;
    const walk = document.createTreeWalker(tv, NodeFilter.SHOW_TEXT);
    for (let t = walk.nextNode(); t; t = walk.nextNode()) {
      if (!t.textContent.trim()) continue;
      const el = t.parentElement;
      if (el.closest('.probe') || el.closest('[hidden]')) continue;
      const inScene = scene && scene.contains(el);
      if (!inScene && !footEl.contains(el)) continue;
      const size = parseFloat(getComputedStyle(el).fontSize); min = Math.min(min, size / u);
      // nothing on the board is under 1.5u, but for the footer's "Last updated" line: 1.2u, bold, so it does not compete with the state's name above it (tv.css)
      const floor = el.id === 'stale' ? 1.2 : 1.5;
      if (size < floor * u - .25) out.bad.push('under ' + floor + 'u (' + (size / u).toFixed(2) + 'u): ' + t.textContent.trim().slice(0, 30));
      if (el.closest('.crop')) continue;   // the giant unit glyph is cropped by the frame on purpose
      const box = inScene ? wall : foot, r = document.createRange(); r.selectNodeContents(t);
      // display type is set tighter than its line box: allow for the empty part of the box above and below the ink
      const slack = size > 6 * u ? size * .3 : 1, side = size > 6 * u ? size * .06 : 1;
      for (const q of r.getClientRects()) {
        if (q.width && (q.left < box.left - side || q.right > box.right + side || q.top < box.top - slack || q.bottom > box.bottom + slack)) { out.bad.push('outside the frame: ' + t.textContent.trim().slice(0, 30)); break; }
      }
    }
    out.min = min;
    if (scene) scene.querySelectorAll('[data-fit]').forEach((e) => {
      const size = parseFloat(getComputedStyle(e).fontSize);
      // a fitted name fits, or it has been taken down to its floor and ends in an ellipsis
      if (e.scrollWidth > e.clientWidth + 1 && size > 1.5 * u + .5 && !e.style.fontSize) out.bad.push('a name was not fitted: ' + e.textContent.slice(0, 30));
    });
    if (scene) scene.querySelectorAll('.pc, .drow, .tb, .panel').forEach((e) => { if (e.scrollHeight > e.clientHeight + 2) out.bad.push('cut off: ' + e.className + ' ' + e.textContent.slice(0, 30)); });
    if (footEl.scrollWidth > footEl.clientWidth + 1) out.bad.push('the footer overflows');
    const kids = [].map.call(footEl.querySelectorAll('.left > :not([hidden]), .pipe'), (e) => e.getBoundingClientRect()).filter((r) => r.width);
    kids.sort((a, b) => a.left - b.left).forEach((r, i) => { if (i && r.left < kids[i - 1].right - 1) out.bad.push('the footer overlaps itself'); if (r.left < foot.left - 1 || r.right > foot.right + 1) out.bad.push('the footer sticks out'); });
    if (/undefined|null|NaN/.test(out.text)) out.bad.push('says undefined, null or NaN');
    out.clickable = tv.querySelectorAll('a,button,input,select,textarea,[tabindex]').length;
    out.pipe = [].map.call(document.querySelectorAll('#pipe .seg'), (s) => ({ name: s.firstChild.textContent.trim(), n: +s.querySelector('em').textContent, on: s.classList.contains('on') }));
    out.imgs = scene ? [].map.call(scene.querySelectorAll('img, canvas'), (i) => ({ src: i.src || 'canvas', w: i.naturalWidth || i.width })) : [];
    out.sceneText = scene ? scene.innerText : '';
    return out;
  });
}

const DAY = new Date().toISOString().slice(0, 10);

/* walk one whole pass (overview to overview); returns what each scene was */
async function walk(page, name, each) {
  const seen = [];
  for (let i = 0; i < 90; i++) {
    const m = await measure(page);
    if (i && m.kind === 'overview') break;
    seen.push(m);
    if (each) await each(m, seen.length);
    check(name + ': scene ' + seen.length + ' (' + m.kind + '): nothing sticks out, is cut, or is under 1.5u', m.bad, []);
    check(name + ': scene ' + seen.length + ' (' + m.kind + '): at most two scenes in the wall, nothing clickable, nothing mid-animation', [m.scenes <= 2, m.clickable, m.running], [true, 0, 0]);
    if (!(await nextScene(page))) break;
  }
  return seen;
}

/* Parts: scripts/run-tests.js runs this file as SHARDS copies at once (SHARD=1/n ... n/n), each running the
   sections PART_OF gives it; with no SHARD every section runs, in order. A new section takes the next
   number and a shard in PART_OF. PART_TIMES=1 prints each section's seconds, to rebalance the shards. */
const SHARDS = 7;
/* section:      0   1   2   3   4   5   6   7   8   9  10  11   (seconds, seven shards at once, 2026-12-27; section 9 runs the
                 45  50  13  34  37  13   2  10  10  54   1   0    real animations and keeps one-second steps) */
const PART_OF = [5, 0, 6, 6, 1, 2, 6, 1, 1, 7, 6, 6];
/* 0 above: the section is split by screen size, one shard for each of the three sizes */
const SIZE_OF = { 1: [2, 3, 4] };
const mySize = (n, i) => !SHARD || SIZE_OF[n][i] === +SHARD[1];
const SHARD = /^(\d+)\/(\d+)$/.exec(process.env.SHARD || '');
let partAt = 0, partNow = -1;
function part(n) {
  if (process.env.PART_TIMES && partNow >= 0) console.log('  part ' + partNow + ': ' + ((Date.now() - partAt) / 1000).toFixed(1) + 's');
  partAt = Date.now(); partNow = n;
  if (PART_OF[n] === undefined) throw new Error('section ' + n + ' has no shard in PART_OF');
  if (PART_OF[n] === 0) return !SHARD || SIZE_OF[n].includes(+SHARD[1]);
  return !SHARD || PART_OF[n] === +SHARD[1];
}

(async () => {
  const browser = await chromium.launch();
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
  const fresh = (b) => ({ board: b, calls: 0, other: [], fail: false, quiet: false });
  const sizes = [[1280, 720], [1920, 1080], [3840, 2160]];

  /* ---------- the reel, scene by scene, at three sizes ---------- */
  if (part(0)) {
  for (const [w, h] of sizes) {
    const st = fresh(board());
    const page = await newPage(browser, st, { size: { width: w, height: h } });
    await page.goto(BASE + '/workspace/tv/?NYC');
    await reelUp(page);
    const tag = w + 'x' + h, all = [], shot = {};
    if (w === 1920) ok('the F11 hint on first load', await page.locator('#hint').isVisible() && /F11/.test(await page.locator('#hint').innerText()));
    // two passes: the photos arrive during the first, so the second has every kind of scene
    for (let passNo = 0; passNo < 2; passNo++) {
      const seen = await walk(page, tag + ' pass ' + (passNo + 1), async (m) => {
        const key = m.kind + (m.kind === 'page' ? '-' + (m.pipe.find((s) => s.on) || {}).name : '');
        if (SHOTS && (!shot[key] || (m.kind === 'spotlight' && !shot.spotlightDone))) { shot[key] = true; if (m.kind === 'spotlight') shot.spotlightDone = true; await page.screenshot({ path: path.join(SHOTS, 'tv-reel-' + DAY + '-' + key.toLowerCase().replace(/[^a-z]+/g, '-') + '-' + tag + '.png') }); }
        check(tag + ': the footer counts every stage (' + m.kind + ')', m.pipe.map((s) => s.n), STAGE_COUNTS);
      });
      all.push(...seen);
    }
    const kinds = all.map((m) => m.kind), text = all.map((m) => m.text).join('\n');
    check(tag + ': the page does not scroll', [all[0].docW <= all[0].W, all[0].docH <= all[0].H], [true, true]);
    check(tag + ': no console errors', page.errs, []);
    if (w === 1920) {
      check('a pass opens on the overview, then each stage with deals: its chapter, then its deals (a stage of three or more gets a page of cards first)', [kinds.slice(0, 4), all.filter((m) => m.kind === 'page').map((m) => (m.pipe.find((s) => s.on) || {}).name).filter((n, i, a) => a.indexOf(n) === i)], [['overview', 'chapter', 'poster', 'poster'], ['Active']]);
      check('every kind of scene comes up over two passes', ['overview', 'chapter', 'page', 'spotlight', 'poster', 'devs', 'dates'].filter((k) => kinds.indexOf(k) === -1), []);
      check('the footer names the five stages, in order', all[0].pipe.map((s) => s.name), ['Pitch', 'Prep', 'Active', 'Accepted offer', 'In contract']);
      ok('the footer marks the stage on screen', all.filter((m) => m.kind === 'chapter').every((m) => m.pipe.filter((s) => s.on).length === 1) && all[0].pipe.every((s) => !s.on));
      const spot = all.filter((m) => m.kind === 'spotlight');
      ok('a deal with a good photo gets a photo slide', spot.length >= 2 && spot.every((m) => m.imgs.length === 1 && m.imgs[0].w >= 1200) && all.some((m) => m.kind === 'page' && m.imgs.length === 3 && m.imgs.every((i) => i.w === 640)), JSON.stringify(spot.map((m) => m.imgs)));
      ok('a photo slide shows the name, unit, rooms, agent, neighborhood and asking price', spot.some((m) => /33 Greene Street/.test(m.sceneText) && /PH/.test(m.sceneText) && /2 beds, 1 bath/.test(m.sceneText) && /KATIE COOK/i.test(m.sceneText) && /SOHO/i.test(m.sceneText) && /\$1,250,000/.test(m.sceneText)), spot.map((m) => m.sceneText).join(' | '));
      ok('a house with no unit says its town and never "Unit"', spot.concat(all.filter((m) => m.kind === 'poster')).some((m) => /644 Newman Springs Road/.test(m.sceneText) && /LINCROFT/i.test(m.sceneText) && /TOWN/i.test(m.sceneText) && !/\bUNIT\b/i.test(m.sceneText)));
      ok('a rental shows /mo, says Rent, and its own lead agent', all.some((m) => /44 Mercer Street/.test(m.sceneText) && /\$6,500\/mo/.test(m.sceneText)) && /John Gasdaska/i.test(text) && all.some((m) => (m.kind === 'spotlight' || m.kind === 'poster') && /44 Mercer/.test(m.sceneText) ? /RENT/i.test(m.sceneText) : false), text.slice(0, 200));
      const pitch = all.filter((m) => (m.pipe.find((s) => s.on) || {}).name === 'Pitch' && m.kind !== 'chapter');
      ok('pitches: the pitch-stage deal and the open pitch, and no price on either', pitch.some((m) => /11 Hudson Street/.test(m.sceneText.replace(/\s+/g, ' '))) && pitch.some((m) => /88 Crosby Street/.test(m.sceneText.replace(/\s+/g, ' '))) && pitch.every((m) => !/\$/.test(m.sceneText)) && !/777,777|424,242/.test(text));
      const devs = all.find((m) => m.kind === 'devs'), dates = all.find((m) => m.kind === 'dates');
      ok('the development is one row with its phase in words', /The Meridian/.test(devs.sceneText) && /BUILD/i.test(devs.sceneText), devs.sceneText);
      ok('a development\'s units never appear', !/Meridian Way|4B Meridian/.test(text));
      ok('our own purchase never appears', !/BUYSECRET/.test(text));
      SECRETS.forEach((s) => ok('never drawn: ' + s, text.indexOf(s) === -1));
      ok('no unit price either', !/5,555,555/.test(text));
      ok('plain words: no "DE" and no "helper"', !/\bDE\b/.test(text) && !/helper/i.test(text));
      ok('dates: the open house, place and time only', /33 Greene Street[\s\S]*Open house · \d{1,2}:\d{2} [AP]M/.test(dates.sceneText), dates.sceneText);
      ok('dates: contract signing and contract closing by deal name, and no Closing Date ahead', /Contract signing/.test(dates.sceneText) && /Contract closing/.test(dates.sceneText) && !/\nClosing/.test(dates.sceneText) && /66 Spring Street/.test(dates.sceneText), dates.sceneText);
      ok('dates: nothing past 14 days or already gone', !/Far Away|77 Broome/.test(dates.sceneText), dates.sceneText);
      check('state name in the footer', await page.locator('#state').innerText(), 'NEW YORK');
      const t = await page.locator('#time').innerText();
      const f = (d) => new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' }).format(d);
      const now = new Date(await page.evaluate(() => Date.now()));
      ok('time in the office\'s time zone', t.toUpperCase() === f(now).toUpperCase() || t.toUpperCase() === f(new Date(now - 60000)).toUpperCase(), t);
      check('read through tv_board with the market', JSON.parse(st.lastBody), { p_market: 'NYC' });
      check('nothing else was read', st.other, []);
      check('each photo is fetched once', st.photos.slice().sort(), [PH('good-3'), PH('good-4'), PH('good-8')]);
      await page.reload(); await reelUp(page);
      ok('the F11 hint is gone on the next load', !(await page.locator('#hint').isVisible()));
    }
    await page.context().close();
  }
  }

  /* ---------- 80 deals: pages of nine, names fitted or ended in an ellipsis; and the wall never fills up ---------- */
  if (part(1)) {
  for (const [si, [w, h]] of sizes.entries()) {
    if (!mySize(1, si)) continue;
    const st = fresh(bigBoard(80));
    const page = await newPage(browser, st, { size: { width: w, height: h } });
    await page.goto(BASE + '/workspace/tv/?NYC');
    await reelUp(page);
    const tag = '80 deals at ' + w + 'x' + h;
    const seen = await walk(page, tag);
    check(tag + ': the footer counts 16 in every stage', seen[0].pipe.map((s) => s.n), [16, 16, 16, 16, 16]);
    const pages = seen.filter((m) => m.kind === 'page');
    ok(tag + ': a stage shows two pages of at most nine a pass, and says which', pages.length === 10 && pages.every((m) => /\d+ TO \d+ OF 16/i.test(m.sceneText)), pages.map((m) => m.sceneText.slice(0, 30)).join(' | '));
    ok(tag + ': the dates page says which of how many', seen.some((m) => m.kind === 'dates' && /\d+ TO \d+ OF \d+/i.test(m.sceneText)));
    if (w === 1920) {
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'tv-reel-' + DAY + '-crowded-' + w + 'x' + h + '.png') });
      let most = 0; for (let i = 0; i < 120; i++) { await run(page, MIN, MIN); most = Math.max(most, await page.locator('#wall > *').count()); }
      check(tag + ': over two more hours the wall still holds at most two scenes', most <= 2, true);
    }
    check(tag + ': no console errors', page.errs, []);
    await page.context().close();
  }
  }

  /* ---------- New Jersey's shape (no units, no photos, towns) at the smallest size; the empty board ---------- */
  if (part(2)) {
  {
    const st = fresh(njBoard());
    const page = await newPage(browser, st, { size: { width: 1280, height: 720 } });
    await page.goto(BASE + '/workspace/tv/?nj');
    await reelUp(page);
    const seen = await walk(page, 'NJ');
    check('NJ: asks for its own state, shows its name', [JSON.parse(st.lastBody), await page.locator('#state').innerText()], [{ p_market: 'NJ' }, 'NEW JERSEY']);
    ok('NJ: no photo slides, no "Unit", the town named', seen.every((m) => m.kind !== 'spotlight' && !/\bUNIT\b/i.test(m.sceneText)) && seen.some((m) => /TOWN/i.test(m.sceneText) && /MIDDLETOWN/i.test(m.sceneText)));
    ok('NJ: stages with no deals are skipped', seen.filter((m) => m.kind === 'chapter').length === 3);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'tv-reel-' + DAY + '-nj-1280x720.png') });
    // the connection drops: the reel carries on and the clock gives way to "Last updated", which must fit beside "New Jersey"
    st.fail = true; st.quiet = true;
    await run(page, 10 * MIN + 2000, BIG);
    await page.waitForFunction(() => !document.getElementById('stale').hidden, null, { timeout: 8000 });
    const down = await measure(page);
    ok('NJ, network down: "Last updated 10:42 AM" takes the clock\'s place and the footer still fits', /^Last updated \d{1,2}:\d{2} [AP]M$/.test(await page.locator('#stale').innerText()) && !(await page.locator('#time').isVisible()) && down.bad.length === 0, (await page.locator('#stale').innerText()) + ' ' + down.bad.join('; '));
    /* that check used to pass or fail by the hour the test ran at: "Last updated 11:38 AM" is wider than "Last updated 9:05 AM", and on
       one line with "New Jersey" it ran into the stage counts. So the widest line any time of day can make is found and put up (the page's
       clock is this test's, so nothing repaints it), then every stage is given a two-digit count, and the footer is measured each time. */
    const widest = await page.evaluate(() => {
      const s = document.getElementById('stale'); let best = ['', 0];
      for (let h = 1; h <= 12; h++) for (let m = 0; m < 60; m++) for (const ap of ['AM', 'PM']) {
        s.textContent = 'Last updated ' + h + ':' + String(m).padStart(2, '0') + ' ' + ap;
        const w = s.getBoundingClientRect().width;
        if (w > best[1]) best = [s.textContent, w];
      }
      s.textContent = best[0];
      return best[0];
    });
    const gapTo = () => page.evaluate(() => (document.getElementById('pipe').getBoundingClientRect().left - document.querySelector('#foot .left').getBoundingClientRect().right) / (document.getElementById('tv').getBoundingClientRect().width / 100));
    const wide = await measure(page), wideGap = await gapTo();
    ok('NJ, network down: the widest time of day (' + widest + ') fits, clear of the stage counts', /^Last updated 1[0-2]:\d\d [AP]M$/.test(widest) && wide.bad.length === 0 && wideGap >= 1, widest + ' ' + wide.bad.join('; ') + ' gap ' + wideGap.toFixed(2) + 'u');
    await page.evaluate(() => document.querySelectorAll('#pipe .seg em').forEach((e) => { e.textContent = '88'; }));
    const busy = await measure(page), busyGap = await gapTo();
    ok('NJ, network down: the widest time still fits when every stage holds a two-digit count', busy.bad.length === 0 && busyGap >= 1, busy.bad.join('; ') + ' gap ' + busyGap.toFixed(2) + 'u');
    check('NJ, network down: "Last updated" is set at 1.2u, bold, a step under the state\'s name (1.5u), on its own line below it', await page.evaluate(() => { const u = document.getElementById('tv').getBoundingClientRect().width / 100, s = document.getElementById('stale'), n = document.getElementById('state'), cs = getComputedStyle(s);
      return [(parseFloat(cs.fontSize) / u).toFixed(2), +cs.fontWeight >= 700, (parseFloat(getComputedStyle(n).fontSize) / u).toFixed(2), s.getBoundingClientRect().top >= n.getBoundingClientRect().bottom - 1]; }), ['1.20', true, '1.50', true]);
    check('NJ: no console errors', page.errs, []);
    await page.context().close();
  }
  for (const code of ['FL']) {
    const st = fresh({ properties: [], pitches: [], devProjects: [], events: [] });
    const page = await newPage(browser, st);
    await page.goto(BASE + '/workspace/tv/?' + code);
    await reelUp(page);
    const m = await measure(page), was = await at(page);
    check(code + ': asks for its own state, shows its name', [JSON.parse(st.lastBody), await page.locator('#state').innerText()], [{ p_market: code }, 'FLORIDA']);
    check('an empty board is the overview: five zeros', [m.kind, m.pipe.map((s) => s.n), m.bad], ['overview', [0, 0, 0, 0, 0], []]);
    await run(page, 3 * MIN, BIG);
    check('an empty board holds the overview (it is not wiped in again)', [await kindOf(page), await at(page)], ['overview', was]);
    check('empty: no console errors', page.errs, []);
    await page.context().close();
  }
  }

  /* ---------- photos that fail, never answer, are too small, or are not https ---------- */
  if (part(3)) {
  {
    const b = board();
    b.properties.find((p) => p.id === 'p3').de.cover = PH('bad-3');
    b.properties.find((p) => p.id === 'p4').de.cover = PH('never-4');
    b.properties.find((p) => p.id === 'p8').de.cover = PH('tiny-8');
    b.properties.find((p) => p.id === 'p9').de.cover = 'http://photos.test/plain-9.jpg';
    const st = fresh(b); st.quiet = true;
    const page = await newPage(browser, st);
    await page.goto(BASE + '/workspace/tv/?NYC');
    await reelUp(page);
    const seen = (await walk(page, 'bad photos')).concat(await walk(page, 'bad photos, pass 2'));
    ok('a photo that fails, never answers or is too small leaves a type slide, and the reel never waits', seen.every((m) => m.kind !== 'spotlight' && m.imgs.length === 0) && seen.filter((m) => m.kind === 'poster').length >= 6, seen.map((m) => m.kind).join(','));
    check('a cover that is not https is never requested', st.photos.filter((u) => /plain-9/.test(u)), []);
    check('a failed photo is not asked for again within the hour', st.photos.filter((u) => /bad-3/.test(u)).length, 1);
    await page.context().close();
  }
  }

  /* ---------- reading: every ten minutes, one at a time, never while hidden ---------- */
  if (part(4)) {
  {
    const st = fresh(board());
    const page = await newPage(browser, st);
    await page.goto(BASE + '/workspace/tv/?NYC');
    await reelUp(page);
    await runReads(page, st, 61 * MIN, 10 * MIN);
    const gaps = st.callTimes.slice(1).map((t, i) => t - st.callTimes[i]);
    ok('one read every ten minutes: 6 or 7 in 61 minutes, never closer', (st.calls === 6 || st.calls === 7) && gaps.every((g) => g >= 10 * MIN - 1500), st.calls + ' reads, gaps ' + gaps.map((g) => Math.round(g / 1000)).join(','));
    // hidden: a read that comes due is skipped, and nothing reads until the tab is shown
    await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); });
    const before = st.calls;
    await run(page, 35 * MIN, BIG);
    check('hidden: no read in 35 minutes', st.calls, before);
    await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => false }); for (let i = 0; i < 100; i++) document.dispatchEvent(new Event('visibilitychange')); });
    await run(page, 5000);
    check('shown again: exactly one read, however many times the tab says so', st.calls, before + 1);
    await runReads(page, st, 10 * MIN + 3000, 10 * MIN);
    check('and the ten-minute chain carries on as one', st.calls, before + 2);
    check('reading: no console errors', page.errs, []);
    await page.context().close();
  }
  }

  /* ---------- a refresh with the network down keeps the reel ---------- */
  if (part(5)) {
  {
    const st = fresh(board());
    const page = await newPage(browser, st);
    await page.goto(BASE + '/workspace/tv/?NYC');
    await reelUp(page);
    ok('no "Last updated" line while the connection is good', !(await page.locator('#stale').isVisible()) && await page.locator('#time').isVisible());
    st.fail = true; st.quiet = true;
    await run(page, 10 * MIN + 2000, BIG);
    await page.waitForFunction(() => !document.getElementById('stale').hidden, null, { timeout: 8000 });
    const down = await measure(page), wasAt = await at(page);
    check('network down: the same counts stay, nothing is cut off', [down.pipe.map((s) => s.n), down.bad], [STAGE_COUNTS, []]);
    ok('network down: "Last updated 10:42 AM" style line', /^Last updated \d{1,2}:\d{2} [AP]M$/.test(await page.locator('#stale').innerText()), await page.locator('#stale').innerText());
    check('network down: no sign-in box pops up', await page.locator('dialog.gvc-signin').count(), 0);
    ok('network down: the reel carries on', await nextScene(page) && await at(page) !== wasAt);
    const c0 = st.calls;
    await run(page, 3 * MIN);
    ok('network down: it tries again once a minute, one chain', st.calls - c0 >= 2 && st.calls - c0 <= 3, String(st.calls - c0));
    st.fail = false;
    st.board = Object.assign(board(), { properties: board().properties.filter((p) => p.id !== 'p2') });
    await run(page, MIN + 2000);
    await page.waitForFunction(() => document.getElementById('stale').hidden, null, { timeout: 8000 });
    check('back online: the footer follows the new board at once, the clock is back', [(await measure(page)).pipe.map((s) => s.n), await page.locator('#time').isVisible()], [[2, 0, 4, 1, 2], true]);
    check('network test: no console errors', page.errs, []);
    await page.context().close();
  }
  }

  /* ---------- before the first board: the state, the clock and soft bars, not a blank page ---------- */
  if (part(6)) {
  {
    const st = fresh(board());
    let release; st.gate = new Promise((r) => { release = r; });
    const page = await newPage(browser, st);
    await page.goto(BASE + '/workspace/tv/?NYC');
    await page.waitForSelector('#tv[data-scene="loading"]:not([hidden])');
    await page.waitForFunction(() => document.getElementById('time').textContent.trim() !== '');
    check('loading: the state name and the clock show', [await page.locator('#state').innerText(), /^\d{1,2}:\d{2} [AP]M$/.test(await page.locator('#time').innerText())], ['NEW YORK', true]);
    check('loading: five soft bars stand in for the counts, no numbers or dollar signs, nothing clickable',
      [await page.locator('#wall .skel .col').count(), /\d|\$/.test(await page.locator('#wall').innerText()), await page.locator('#tv a, #tv button, #say button').count()], [5, false, 0]);
    release();
    await reelUp(page);
    check('loading: the reel replaces it', [await page.locator('#wall .skel').count(), await kindOf(page)], [0, 'overview']);
    check('loading: no console errors', page.errs, []);
    await page.context().close();
  }
  }

  /* ---------- signed in, but not as a TV login: say so, no retry loop ---------- */
  if (part(7)) {
  {
    const st = fresh(board()); st.refuse = true; st.quiet = true;
    const page = await newPage(browser, st);
    await page.goto(BASE + '/workspace/tv/?NYC');
    await page.waitForSelector('#say:not([hidden]) button');
    const sayText = (await page.locator('#say').innerText()).replace(/\s+/g, ' ').trim();
    check('refused: says what is wrong, with one Sign in button', [sayText, await page.locator('#say button').count(), await page.locator('#say button').innerText()], ["This sign-in can't show the board. SIGN IN", 1, 'SIGN IN']);
    ok('refused: it is not "Waiting for the connection"', !/Waiting/.test(sayText), sayText);
    check('refused: the board is not shown, nothing else is clickable', [await page.locator('#tv').isVisible(), await page.locator('#tv a, #tv button').count()], [false, 0]);
    const calls = st.calls;
    await run(page, 32 * MIN, BIG);
    check('refused: the retry loop stopped (no more reads in half an hour)', st.calls, calls);
    await page.locator('#say button').click();
    await page.waitForSelector('dialog.gvc-signin[open]');
    check('refused: the Sign in button signs out and asks for the office login', [await page.locator('dialog.gvc-signin').count(), await page.evaluate(() => !!localStorage.getItem('gvc.props.session')), st.out], [1, false, 1]);
    check('refused: no console errors', page.errs, []);
    await page.context().close();
  }
  }

  /* ---------- no connection at the start: one retry chain, never stacked ---------- */
  if (part(8)) {
  {
    const st = fresh(board()); st.fail = true; st.quiet = true;
    const page = await newPage(browser, st);
    await page.goto(BASE + '/workspace/tv/?NYC');
    await page.waitForFunction(() => /Waiting for the connection/.test(document.getElementById('say').innerText));
    const per = [];
    for (let i = 0; i < 4; i++) {
      const before = st.calls;
      await runReads(page, st, i === 0 ? 10 * MIN + 1000 : 31000, 30000);
      per.push(st.calls - before);
    }
    ok('waiting: one read every 30 seconds, one chain (20 in the first ten minutes, then one a wait)', per[0] >= 19 && per[0] <= 21 && per.slice(1).every((n) => n === 1 || n === 2) && per.reduce((x, y) => x + y, 0) >= 22 && per.reduce((x, y) => x + y, 0) <= 24, per.join(','));   // an answer can land just after a window closes and count in the next; a second chain would double them all
    check('waiting: no button while it waits', await page.locator('#say button').count(), 0);
    st.fail = false;
    await run(page, 31000);
    await reelUp(page);
    check('waiting: the board comes up when the connection returns', [await page.locator('#tv').isVisible(), await kindOf(page)], [true, 'overview']);
    check('waiting: no console errors', page.errs, []);
    await page.context().close();
  }
  }

  /* ---------- motion on: one whole pass of the real animations, for errors only ---------- */
  if (part(9)) {
  {
    const st = fresh(board());
    const page = await newPage(browser, st, { motion: true, size: { width: 1280, height: 720 } });
    await page.goto(BASE + '/workspace/tv/?NYC');
    await reelUp(page);
    const kinds = [];
    for (let i = 0; i < 60; i++) { kinds.push(await kindOf(page)); if (!(await nextScene(page, 1000)) || (i && await kindOf(page) === 'overview' && kinds.indexOf('dates') !== -1 && kinds.filter((k) => k === 'overview').length === 2)) break; }
    ok('motion on: two passes run through every kind of scene without an error', ['overview', 'chapter', 'page', 'poster', 'devs', 'dates'].every((k) => kinds.indexOf(k) !== -1) && page.errs.length === 0, kinds.join(',') + ' ' + page.errs.join('; '));
    await page.context().close();
  }
  }

  /* ---------- wrong or missing market: one line ---------- */
  if (part(10)) {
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
  }

  /* ---------- signed out: the sign-in box, once ---------- */
  if (part(11)) {
  {
    const st = fresh(board());
    const page = await newPage(browser, st, { signedOut: true });
    await page.goto(BASE + '/workspace/tv/?NYC');
    await page.waitForSelector('dialog.gvc-signin[open]');
    check('signed out: the sign-in box appears once', await page.locator('dialog.gvc-signin').count(), 1);
    check('signed out: the office login\'s form straight away, no Google', [await page.locator('dialog.gvc-signin input[name=password]').isVisible(), await page.locator('.gvc-signin-google, .gvc-signin-usepw').count()], [true, 0]);
    check('signed out: nothing read yet', st.calls, 0);
    await page.context().close();
  }
  }

  if (process.env.PART_TIMES) console.log('  part ' + partNow + ': ' + ((Date.now() - partAt) / 1000).toFixed(1) + 's');
  await browser.close();
  if (failures.length) {
    console.log(failures.map((f) => '  FAIL ' + f).join('\n'));
    console.log(`\n${pass} passed, ${failures.length} failed`);
    process.exit(1);
  }
  console.log(`test-tv: ${pass} checks passed`);
})().catch((e) => { console.error(e); process.exit(1); });
