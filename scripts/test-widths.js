/* ============================================================
   The workspace's lists at every window width between a phone and a full computer screen.

     BASE=http://localhost:8096 node scripts/test-widths.js   (or: node scripts/run-tests.js test-widths.js)

   Matt, 2026-12-28: in a half-screen window a development's name was squeezed to one letter a line. The other tests
   only looked at a phone and at a full computer. This one opens the pages that hold lists on made-up rows with long names,
   steps and prices, walks the window from 600 to 1,440 pixels (the menu is open from 1,101, small below it), and fails if
   at any width: a word is cut across lines, words stand in a thin column, a row is unusually tall, or the page scrolls sideways.
   ============================================================ */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const { chromium } = require('playwright');

let pass = 0;
const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}

/* the made-up rows, in a folder of their own: walk-roles.js answers the pages from it */
const day = n => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const at = (n, h) => day(n) + 'T' + h + ':00:00Z';
const done = { done: true, on: day(-90), source: 'Asana', auto: true, evidence: 'g' };
const AG = ['jonathan-conlon', 'katie-cook', 'john-gasdaska'];
const LONG = 'Marketing email to the brokerage community and every past buyer - Harbor';
const home = (id, label, o) => Object.assign({ id, slug: id, label, kind: 'sale', market: 'NYC', stage: 'Live', stage_source: 'Asana', status: 'active', schema_version: 1, version: 1, folder_state: 'linked',
  core: { address: label, price: 12675000, agentIds: AG, facts: {}, listingUrl: 'https://www.elliman.com/listing/example/1' }, units: [], extras: {}, scan: { found: {}, pieces: {} }, match: { list: [], dismissed: {} },
  de: { beds: 4, baths: 3, halfBaths: 1, sqft: 1750, price: 12675000, neighborhood: 'Upper East Side and Carnegie Hill', status: 'Active' },
  milestones: { listedOn: { on: day(-170), planned: false }, exclusiveExpiresOn: { on: day(4), planned: false } }, updated_at: at(-1, '12'), created_at: at(-200, '12') }, o);
const dev = (id, label, o) => Object.assign({ id, slug: id, label, market: 'NJ', status: 'active', version: 1, folder_state: 'linked', facts: { kind: 'multi', units: 8, town: 'Point Pleasant Beach' }, milestones: {}, overview: {}, next_milestone: {}, match: { list: [], dismissed: {} } }, o);
const sold = { agreement: done, renders: done, finishes: done, floorplans: done, branding: done, listingAgreement: done, websiteLive: done, showingAssets: done, listedUnits: done };
const FIX = [{ code: 'M12', key: 'M12:1', text: LONG + ' is open in Asana and was due.', values: { task: LONG }, since: day(-2) }];
const ROWS = {
  members: [], changes: [], buildings: [], todos: [], places: [], pitches: [], piece_requests: [], dev_requests: [], folder_requests: [], documents: [], floorplans: [], photos: [], streeteasy: [{ property_id: 'meadowlark', url: 'https://streeteasy.com/building/example/33e' }], de_listings: [], asana_tasks: [], asana_people: [],
  asana_writes: [], building_changes: [], showing_feedback: [], typed_showings: [], dev_budgets: [], dev_pipeline: [], developments: [], lead_days: [], lead_doors: [], lead_state: [], match_claims: [], sync_runs: [],
  sync_state: ['asana', 'de', 'drive'].map(kind => ({ kind, checked_at: new Date().toISOString(), ok: true, detail: '' })),
  properties: [
    home('meadowlark', '1200 Meadowlark Boulevard South - PH 32/33E', { match: { list: FIX, dismissed: {} } }),
    home('thistle', '77 Thistle Ln', { market: 'NJ', stage: 'Prep', core: { address: '77 Thistle Ln', price: 4995000, agentIds: ['marli-silver', 'nicole-melveney'], facts: {} }, milestones: { estListingOn: { on: day(30), planned: true } } }),
    home('harbor-a', 'Harbor Residences - Unit 101 Garden', { market: 'FL', dev_project_id: 'harbor' })
  ],
  dev_projects: [
    dev('harbor', 'Harbor Residences', { market: 'FL', milestones: sold, match: { list: FIX, dismissed: {} }, next_milestone: { key: 'x', name: LONG, dueOn: day(1) },
      overview: { steps: { done: 102, total: 148 }, units: { total: 8, seen: 4, listed: 4, contract: 0, sold: 0, offElliman: 4, left: 8 }, open: [{ label: LONG, on: day(1) }, { label: 'Pick the lobby lights', on: day(-9) }] } }),
    dev('quarry', '4100 Old Quarry Bridge Road', { milestones: { agreement: done, groundbreaking: done }, next_milestone: { key: 'y', name: 'Permit Issuance', dueOn: day(-150) },
      overview: { steps: { done: 50, total: 107 }, open: [{ label: 'Permit Issuance', on: day(-150) }, { label: 'Order the windows', on: day(-20) }] } })
  ],
  calendar_events: [
    { id: 'e1', event_key: 'e1', copies: [], title: 'Open House/Broker Preview with the Team', location: '575 Example Avenue, 5th Floor', starts_at: at(0, '15'), ends_at: at(0, '16'), all_day: false, kind: 'open_house', cancelled: false, market: 'NYC',
      agent_ids: AG.concat('marli-silver', 'nicole-melveney', 'karl-brisard'), place_id: null, property_id: null, notes_feedback: [], read_at: new Date().toISOString() },
    { id: 'e2', event_key: 'e2', copies: [], title: 'Showing at 1200 Meadowlark Boulevard South', location: null, starts_at: at(1, '18'), ends_at: at(1, '19'), all_day: false, kind: 'listing_showing', cancelled: false, market: 'NYC',
      agent_ids: AG, place_id: null, property_id: 'meadowlark', notes_feedback: [], read_at: new Date().toISOString() }
  ]
};
/* TJ's page asks one question, site_board(): walk-roles.js has no answer for it, so this test gives one */
const step = (name, n, o) => Object.assign({ name, section: 'Framing', parent: false, startOn: null, dueOn: day(n), completed: false, completedAt: null, milestone: false }, o);
const SITE = [{ slug: 'quarry', label: '4100 Old Quarry Bridge Road', market: 'NJ', town: 'Point Pleasant Beach', tasks: [
  step('Permit issuance from the borough building department, second submission', -12), step('Order the windows and the exterior doors', 3), step('Footings poured', -5, { completed: true, completedAt: at(-1, '15') })] }];
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-widths-'));
for (const k in ROWS) fs.writeFileSync(path.join(dir, k + '.json'), JSON.stringify(ROWS[k]));
process.env.BACKUP = dir; delete process.env.COVERS;
const R = require('./walk-roles.js');

/* in the page: the text that is squeezed, the tallest row, and a sideways scroll */
function squeezed(MAX) {
  const out = [], main = document.querySelector('main') || document.body, W = document.documentElement.clientWidth;
  const tw = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
  for (let n = tw.nextNode(); n; n = tw.nextNode()) {
    const t = n.nodeValue.replace(/\s+/g, ' ').trim(), el = n.parentElement;
    if (t.length < 4 || /:\/\//.test(t) || el.closest('script,style,select,textarea,svg,.sr,.visually-hidden')) continue;
    if (!el.checkVisibility({ contentVisibilityAuto: true, opacityProperty: true, visibilityProperty: true }) || el.getBoundingClientRect().width <= 2) continue;
    const r = document.createRange(); r.selectNodeContents(n);
    const lines = [];
    [...r.getClientRects()].filter(x => x.width > 0.5 && x.height > 4).forEach(x => {
      const l = lines.find(y => Math.abs(y.top - x.top) < 4);
      if (l) { l.l = Math.min(l.l, x.left); l.r = Math.max(l.r, x.right); } else lines.push({ top: x.top, l: x.left, r: x.right });
    });
    const wide = Math.max(0, ...lines.map(l => l.r - l.l));
    if (lines.length > t.split(/[\s\-\/]+/).length) out.push('cut across lines: ' + t.slice(0, 40));
    else if (lines.length > 3 && wide < 110) out.push('a thin column: ' + t.slice(0, 40));
  }
  main.querySelectorAll('.pj,.ln,.nd-row,.cal-row,.rs,.st-row').forEach(e => { const h = Math.round(e.getBoundingClientRect().height); if (h > MAX) out.push('tall, ' + h + ': ' + e.textContent.replace(/\s+/g, ' ').trim().slice(0, 40)); });
  main.querySelectorAll('.tbl-wrap').forEach(e => { if (e.scrollWidth > e.clientWidth + 1) out.push('a table wider than its card'); });
  // the look audit's faults (2026-12-28), each at every width
  const seen = e => e.checkVisibility() && e.getBoundingClientRect().width > 0, mid = e => { const b = e.getBoundingClientRect(); return b.top + b.height / 2; };
  main.querySelectorAll('.nd-seg > b').forEach(e => { if (seen(e) && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflowX !== 'visible') out.push('a phase cut short: ' + e.textContent); });
  main.querySelectorAll('.kit > div').forEach(col => { const r = [...col.querySelectorAll('.kt-row.ln > .ln-v')].filter(seen).map(e => e.getBoundingClientRect().right); if (r.length && Math.max(...r) - Math.min(...r) > 1.5) out.push('marketing words out of line'); });
  main.querySelectorAll('#unitsCard td.u-wide,#unitsCard td:last-child').forEach(e => { const g = document.createRange(); g.selectNodeContents(e); if (seen(e) && g.getBoundingClientRect().height > 26) out.push('a unit\'s words on two lines'); });
  if (W > 720) {
    const h = main.querySelector('.page-h h1'), g = main.querySelector('.page-h > .seg'), l = main.querySelector('#pipe-h');
    if (h && g && seen(g) && Math.abs(mid(h) - mid(g)) > 8) out.push('the market switch isn\'t level with the title');
    if (l) ['.ov-ctl .search', '.ov-sort'].forEach(q => { const e = main.querySelector(q); if (e && seen(e) && Math.abs(mid(e) - mid(l)) > 12) out.push('the Listings heading and ' + q + ' on different lines'); });
  }
  if (document.documentElement.scrollWidth > W + 1) out.push('scrolls sideways by ' + (document.documentElement.scrollWidth - W));
  return out;
}
const STEP = 20;
async function walk(page, name, max, each) {
  const bad = {};
  let small = null;
  for (let w = 1440; w >= 600; w -= STEP) {
    await page.setViewportSize({ width: w, height: 900 });
    const s = w <= 720;
    await page.waitForTimeout(small !== s ? 700 : 60);   // past the phone's width the page draws itself again
    small = s;
    if (each) await each(w);
    for (const x of await page.evaluate(squeezed, max)) (bad[x.replace(/\d+: /, ': ')] = bad[x.replace(/\d+: /, ': ')] || []).push(w);
  }
  check(name + ': nothing squeezed, cut or tall from 600 to 1,440 pixels', Object.keys(bad).map(k => k + ' at ' + bad[k][bad[k].length - 1] + ' to ' + bad[k][0]), []);
}

(async () => {
  const browser = await chromium.launch();
  const openAll = p => p.evaluate(() => document.querySelectorAll('main details:not(.more)').forEach(d => { d.open = true; }));
  // [who, page, what must be on it, the tallest a row may be, open the folded parts]
  const PAGES = [
    ['owner', '/workspace/', '.pj', 130], ['agent-nyc', '/workspace/', '.pj', 130], ['owner', '/workspace/jobs/', 'main a[href*="meadowlark"]', 130],
    ['owner', '/workspace/new-dev/', '.nd-row', 260], ['owner', '/workspace/match/', '#groups .mline', 220], ['owner', '/workspace/calendar/', '.cal-row', 160, true],
    ['site', '/workspace/site/', '.st-row', 260, true], ['owner', '/workspace/job/?dev=harbor', '#jobName, h1', 260]
  ];
  try {
    for (const [who, url, sel, max, folds] of PAGES) {
      const log = [], { ctx, page } = await R.open(browser, who, 'desk', url, log), name = who + ' ' + url;
      if (who === 'site') {
        await page.route('**/rest/v1/rpc/site_board', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ read_at: new Date().toISOString(), developments: SITE }) }));
        await page.reload({ waitUntil: 'networkidle' });
      }
      check(name + ': the page drew its rows', await page.waitForSelector(sel, { state: 'attached', timeout: 8000 }).then(() => true, () => false), true);
      if (folds) await openAll(page);
      await walk(page, name, max);
      check(name + ': no page errors', log.filter(l => /^page error/.test(l)), []);
      await ctx.close();
    }

    /* the listing page, with the More list opened at each computer width: it stays inside the window */
    const job = await R.open(browser, 'owner', 'desk', '/workspace/job/?listing=meadowlark', []), out = [];
    await walk(job.page, 'a listing\'s page', 260, async w => {
      if (w <= 720) return;
      const r = await job.page.evaluate(async () => {
        const m = document.getElementById('moreMenu'); if (!m) return 'no More button';
        m.open = false; await new Promise(k => setTimeout(k, 20)); m.open = true; await new Promise(k => setTimeout(k, 40));
        const b = m.querySelector('.more-pop').getBoundingClientRect(), W = document.documentElement.clientWidth;
        m.open = false; await new Promise(k => setTimeout(k, 20));
        return b.width > 100 && b.left >= 0 && b.right <= W ? '' : 'from ' + Math.round(b.left) + ' to ' + Math.round(b.right);
      });
      if (r) out.push(w + ': ' + r);
    });
    check('a listing\'s page: the More list opens inside the window at every computer width', out, []);
    await job.ctx.close();

    /* every drop-down opens in the workspace's own look, inside the window, and works by the keys as the browser's own does */
    for (const [url, w, h, sel] of [['/workspace/', 502, 800, '#mktPick'], ['/workspace/', 1200, 800, '#srt'], ['/workspace/jobs/', 502, 800, '#srtPick'], ['/workspace/calendar/', 1200, 480, '#agent'], ['/workspace/match/', 502, 800, '#mktPick']]) {
      const { ctx, page } = await R.open(browser, 'owner', 'desk', url, []);
      await page.setViewportSize({ width: w, height: h });
      await page.waitForTimeout(900);
      const box = await page.locator(sel).boundingBox(), was = await page.$eval(sel, e => e.selectedIndex);
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      await page.waitForTimeout(250);
      const seen = await page.evaluate(s => {
        const e = document.querySelector(s), p = getComputedStyle(e, '::picker(select)'), o = [...e.options].map(x => x.getBoundingClientRect());
        return { open: e.matches(':open'), round: p.borderRadius, tall: Math.min(...o.map(r => r.height)) >= 40, inside: o[0].top >= 0 && o[0].left >= 0 && o[0].right <= innerWidth, font: /Raleway|Nunito|gvc/i.test(getComputedStyle(e.options[0]).fontFamily) };
      }, sel);
      await page.keyboard.press('ArrowDown'); await page.keyboard.press('Escape');
      const shut = await page.$eval(sel, e => [e.matches(':open'), e.selectedIndex]);
      await page.keyboard.press('Space'); await page.waitForTimeout(150); await page.keyboard.press('ArrowDown'); await page.keyboard.press('Enter');
      check(url + ' ' + sel + ' at ' + w + ': the list has the workspace\'s look, Escape leaves the choice alone, the arrow and Enter change it', [seen, shut, await page.$eval(sel, e => [e.matches(':open'), e.selectedIndex])],
        [{ open: true, round: '14px', tall: true, inside: true, font: true }, [false, was], [false, was + 1]]);
      await ctx.close();
    }

    /* a long choice stays on one line in the closed box, and the phone's see-through picker is no wider than its words */
    {
      const { ctx, page } = await R.open(browser, 'owner', 'desk', '/workspace/calendar/', []);
      await page.setViewportSize({ width: 1200, height: 800 });
      await page.waitForTimeout(900);
      const one = await page.evaluate(() => {
        const e = document.querySelector('#agent'); e.style.width = '170px';
        const o = e.options[0]; o.textContent = 'Harbor Residences on the Waterfront at Point Pleasant Beach'; e.selectedIndex = 0;
        return e.scrollHeight <= e.clientHeight + 1;
      });
      check('a long choice stays on one line in a closed drop-down', one, true);
      await page.reload(); await page.setViewportSize({ width: 360, height: 800 }); await page.waitForTimeout(900);
      check('the phone Calendar\'s agent picker is no wider than its words', await page.evaluate(() => {
        const e = document.querySelector('#agent'); return e.offsetWidth <= e.closest('.ov-pick').offsetWidth + 1;
      }), true);
      await ctx.close();
    }

    /* a listing with every button it can have: one row, with Elliman and StreetEasy first in More */
    {
      const { ctx, page } = await R.open(browser, 'owner', 'desk', '/workspace/job/?listing=meadowlark', []), rows = [];
      for (const w of [1440, 1280, 900]) {
        await page.setViewportSize({ width: w, height: 900 }); await page.waitForTimeout(80);
        rows.push(await page.evaluate(() => { const b = [...document.querySelectorAll('.acts > .b,.acts > details > summary')].filter(e => e.offsetWidth), m = document.querySelectorAll('#moreMenu .more-pop > *'); return [new Set(b.map(e => Math.round(e.getBoundingClientRect().top))).size, b.length > 2, m[0].id, m[1].id]; }));
      }
      check('a listing\'s buttons stand on one row, and the first two in More are Elliman and StreetEasy', rows, rows.map(() => [1, true, 'elliman', 'seLink']));
      await ctx.close();
    }

    /* the Cheat Sheet's list: an address is never cut or wrapped, and nothing is drawn under the last row */
    {
      const { ctx, page } = await R.open(browser, 'owner', 'desk', '/workspace/cheat-sheet/', []), bad = [];
      await page.waitForSelector('.cs-list button');
      for (const w of [1440, 1101, 900, 721]) {
        await page.setViewportSize({ width: w, height: 900 }); await page.waitForTimeout(80);
        const r = await page.evaluate(() => { const b = [...document.querySelectorAll('.cs-list button')], last = [...document.querySelectorAll('.cs-list li')].pop();
          return b.filter(e => { const n = e.querySelector('span'), s = e.querySelector('small'); return n.offsetHeight > 26 || n.scrollWidth > n.clientWidth && s.querySelector('i') && s.querySelector('i').offsetWidth > 1 || n.getBoundingClientRect().right > s.getBoundingClientRect().left + 1 || s.getBoundingClientRect().right > e.getBoundingClientRect().right; }).length || (getComputedStyle(last).boxShadow === 'none' ? '' : 'line under the last'); });
        if (r) bad.push(w + ': ' + r);
      }
      check('the Cheat Sheet\'s list keeps each address whole, with no line under the last row', bad, []);
      await ctx.close();
    }

    /* Errors: in half a screen the address stands over its sentences; on a phone More slides up, and what is chosen in it puts it away */
    {
      const { ctx, page } = await R.open(browser, 'owner', 'desk', '/workspace/match/', []), over = [];
      await page.waitForSelector('.mg .mline');
      for (const w of [1440, 1100, 800]) { await page.setViewportSize({ width: w, height: 900 }); await page.waitForTimeout(80);
        over.push(await page.evaluate(() => { const g = document.querySelector('.mg'); return g.querySelector('.who').getBoundingClientRect().bottom <= g.querySelector('.mline').getBoundingClientRect().top + 1; })); }
      check('Errors: the address is beside its sentences on a full screen, over them in half of one', over, [false, true, true]);
      await page.click('.ovf > summary');
      check('Errors: what More offers starts where the words above it do', await page.evaluate(() => { const m = document.querySelector('.ovf[open] .ovf-m'), x = e => { const r = document.createRange(); r.selectNodeContents(e); return Math.round(r.getBoundingClientRect().left); }; const a = x(m.querySelector('.code')); return [...m.querySelectorAll(':scope > .lnk')].map(e => x(e) - a); }).then(l => l.length > 1 && l.every(d => Math.abs(d) <= 1)), true);
      await ctx.close();
      const p = await R.open(browser, 'owner', 'phone', '/workspace/match/', []);
      await p.page.click('.ask .ovf > summary'); await p.page.waitForTimeout(600);
      const up = await p.page.evaluate(() => { const r = document.querySelector('.ovf[open] .ovf-m').getBoundingClientRect(); return [Math.round(r.left), Math.round(innerWidth - r.right), Math.round(innerHeight - r.bottom), !!document.querySelector('.ovf-m .sh-x')]; });
      await p.page.click('.ask .ovf-m [data-dismiss]'); await p.page.waitForTimeout(200);
      check('Errors on a phone: More slides up over the whole width; Dismiss puts it away and asks why', [up, await p.page.evaluate(() => [document.querySelectorAll('.ovf[open],[inert]').length, document.activeElement.classList.contains('reason')])], [[0, 0, 0, true], [0, true]]);
      await p.ctx.close();
    }

    /* two agents by name in a listing's heading: their faces stay round and their names whole */
    {
      const { ctx, page } = await R.open(browser, 'owner', 'desk', '/workspace/job/?listing=thistle', []), bad = [];
      for (const w of [460, 400, 340, 300, 260]) {   // the room beside the photo, from a full window to half a screen
        await page.evaluate(w => { document.querySelector('button.who').parentElement.style.width = w + 'px'; }, w);
        const r = await page.evaluate(() => { const b = document.querySelector('button.who'); return !b ? 'no agents' : [...b.querySelectorAll('img')].filter(e => Math.abs(e.offsetWidth - e.offsetHeight) > 1).length + [...b.querySelectorAll('b,small')].filter(e => e.offsetHeight > 30).length || ''; });
        if (r) bad.push(w + ': ' + r);
      }
      check('two agents in a listing\'s heading keep round faces and whole names', bad, []);
      await ctx.close();
    }

    /* a short window scrolls the menu; it never squashes it */
    {
      const { ctx, page } = await R.open(browser, 'owner', 'desk', '/workspace/', []);
      await page.setViewportSize({ width: 1280, height: 480 });
      await page.waitForTimeout(600);
      check('a short window: the search box keeps its height, and the account button can be scrolled to', await page.evaluate(() => {
        const t = document.querySelector('.top'), me = document.querySelector('#wsMe'); me.scrollIntoView();
        const b = me.getBoundingClientRect(); return [document.querySelector('.search-btn').offsetHeight >= 36, t.scrollHeight > t.clientHeight, b.bottom <= innerHeight + 1];
      }), [true, true, true]);
      await ctx.close();
    }

    /* the phone's one late development: a card of its own, with no line over it and an arrow, as Tasks has */
    const ph = await R.open(browser, 'owner', 'phone', '/workspace/', []);
    check('phone Overview: the late development\'s card has an arrow and no line along its top', await ph.page.evaluate(() => {
      const a = document.querySelector('#devLate > a'); return a && [getComputedStyle(a).borderTopWidth, !!a.querySelector('.ln-go')];
    }), ['0px', true]);
    await ph.ctx.close();
  } finally {
    await browser.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
  console.log(pass + ' passed, ' + failures.length + ' failed');
  failures.forEach(f => console.log('  FAIL ' + f));
  process.exit(failures.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
