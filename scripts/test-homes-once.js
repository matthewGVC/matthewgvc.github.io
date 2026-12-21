/* ============================================================
   A new development home shows once (D169, GVC_WS.HOMES in assets/js/workspace-data.js): one made-up book, walked page by page.

     node scripts/run-tests.js test-homes-once.js

   The book: 304 Union Ln, two homes, both in TJ New Dev (House 1 is the development's own page); 619 Bradley, one home, now a listing;
   405 Old Bridge Rd, House 1 sold and House 2 for sale. Real street names from HOMES, everything else made up; the database is faked.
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
const NOW = Date.now(), iso = n => new Date(NOW + n * 864e5).toISOString(), day = n => iso(n).slice(0, 10);
const line = (code, text) => ({ list: [{ code, key: code + ':drive', text, values: { a: 1 }, since: day(-2), who: [] }], dismissed: {} });
const home = (id, slug, label, dev, stage, unit, over) => Object.assign({ id, slug, label, kind: 'sale', side: 'list', market: 'NJ', stage, stage_source: 'Asana', version: 1, dev_project_id: dev, place_id: null, created_at: iso(-90),
  core: { address: label.split(' (')[0], unit, city: 'Red Bank', agentIds: ['marli'] }, unit, agent_ids: ['marli'], milestones: {}, est: null, documents: [], de: null, de_listing_id: null, asana_gid: id.replace(/\D/g, '') + '77',
  asana: { section: 'TJ New Dev' }, asana_section: 'TJ New Dev', folder_state: 'linked', drive_folder: 'x/' + slug, scan: {}, match: { list: [], dismissed: {} } }, over);
const dev = (id, slug, label, over) => Object.assign({ id, slug, label, market: 'NJ', status: 'active', archived_at: null, version: 1, folder_state: 'linked', drive_folder: 'x/' + slug, house_listing_id: null, facts: { kind: 'sfh', town: 'Red Bank' },
  milestones: { landClosed: { done: true, on: '2026-03-01', source: 'Asana' } }, milestone_hints: [], asana_map: {}, overview: {}, units: null, match: { list: [], dismissed: {} } }, over);
const LISTED = { asana: { section: 'Active' }, asana_section: 'Active' };
const BOOK = () => ({
  dev_projects: [dev('dU', '304-union-ln', '304 Union Ln', { house_listing_id: 'u1' }), dev('dB', '619-bradley', '619 Bradley', { house_listing_id: 'b1', match: line('M12', 'Permits is past due in Asana.') }), dev('dO', '405-old-bridge-rd', '405 Old Bridge Rd')],
  properties: [
    home('u1', '304-union-ln-house-1', '304 Union Ln (House 1)', 'dU', 'Prep', 'House 1', { match: line('M7', 'No Drive link in Asana.') }),
    home('u2', '304-union-ln-house-2', '304 Union Ln (House 2)', 'dU', 'Prep', 'House 2', { match: line('M7', 'No Drive link in Asana.') }),
    home('b1', '619-bradley-ave', '619 Bradley Ave', 'dB', 'Live', null, Object.assign({ match: line('M7', 'No Drive link in Asana.') }, LISTED)),
    home('o1', '405-old-bridge-rd-house-1', '405 Old Bridge Rd (House 1)', 'dO', 'Sold', 'House 1', LISTED),
    home('o2', '405-old-bridge-rd-house-2', '405 Old Bridge Rd (House 2)', 'dO', 'Live', 'House 2', LISTED),
    home('n1', '20-sample-ave', '20 Sample Ave', null, 'Live', '7B', Object.assign({ market: 'NYC', core: { address: '20 Sample Ave', unit: '7B', agentIds: [] }, agent_ids: [] }, { match: line('M7', 'No Drive link in Asana.') }, LISTED))
  ],
  calendar_events: [{ id: 'e1', event_key: 'k1', title: 'Hard hat visit', location: null, starts_at: iso(2), ends_at: null, all_day: false, kind: 'listing_showing', cancelled: false, market: 'NJ', agent_ids: ['marli'], place_id: null, property_id: 'u2', notes_feedback: [], changed_at: iso(-1) }]
});
const WHO = {
  matt: { name: 'Matt Bloomfield', initials: 'MB', role: 'owner' }, marli: { name: 'Marli Silver', initials: 'MS', role: 'team', markets: ['NJ'] }, nyc: { name: 'Karl Example', initials: 'KE', role: 'team', markets: ['NYC'] },
  ayuen: { name: 'Ayuen Gai', initials: 'AG', role: 'ops', markets: ['NYC'] }, james: { name: 'James Example', initials: 'JE', role: 'ops', markets: ['NJ', 'FL'] },
  jonathan: { name: 'Jonathan Example', initials: 'JX', role: 'admin' }, marketing: { name: 'Sydney Example', initials: 'SE', role: 'marketing' }
};

async function open(browser, who, path, o) {
  o = o || {};
  const ctx = await browser.newContext({ viewport: o.phone ? { width: 390, height: 844 } : { width: 1280, height: 900 } }), page = await ctx.newPage(), errs = [], T = o.book || BOOK();
  page.on('pageerror', e => errs.push(String(e)));
  await page.addInitScript(() => { localStorage.setItem('gvc.props.session', JSON.stringify({ access_token: 't', refresh_token: 'r', expires_at: Date.now() + 1e8 })); localStorage.setItem('gvc.tour.off', '1'); });
  await page.route('**/rest/v1/**', r => {
    const u = new URL(r.request().url()), t = u.pathname.split('/').pop();
    const body = (x, s) => r.fulfill({ status: s || 200, contentType: 'application/json', body: JSON.stringify(x) });
    if (t === 'members' || t === 'my_member') return body([Object.assign({ user_id: 'u1', email: 'x@example.com' }, WHO[who])]);
    if (o.fail && o.fail(t, u)) return body({ message: 'down' }, 500);
    let rows = T[t] || [];
    u.searchParams.forEach((v, k) => {
      if (/^(select|order|limit|offset|or)$/.test(k) || !/^\w+$/.test(k)) return;
      const eq = /^eq\.(.*)$/.exec(v), inn = /^in\.\((.*)\)$/.exec(v);
      if (eq) rows = rows.filter(x => String(x[k]) === eq[1]); else if (inn) rows = rows.filter(x => inn[1].split(',').indexOf(String(x[k])) !== -1);
      else if (v === 'is.null') rows = rows.filter(x => x[k] == null); else if (v === 'not.is.null') rows = rows.filter(x => x[k] != null);
    });
    return body(rows);
  });
  await page.route('**/auth/v1/user', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'u1', email: 'x@example.com' }) }));
  await page.goto(BASE + '/workspace/' + path, { waitUntil: 'networkidle' });
  return { ctx, page, errs };
}
const hrefs = (page, sel) => page.$$eval(sel, as => as.map(a => a.getAttribute('href')));
/* which of the book's homes a page's links open: the job's slug, sorted */
const slugsOf = list => [...new Set(list.map(h => (/[?&](?:dev|listing)=([^&#]+)/.exec(h || '') || [])[1]).filter(Boolean))].sort();
async function search(page, q) {
  await page.keyboard.press('Control+k'); await page.waitForSelector('#wsSearchGlobal');
  await page.fill('#wsSearchGlobal', q); await page.waitForTimeout(250); await page.waitForSelector('#wsSearchRes:not([aria-busy])', { state: 'attached' });
  const out = await page.$$eval('#wsSearchRes a', as => as.map(a => [a.querySelector('b').textContent, a.querySelector('small').textContent, a.getAttribute('href').replace(/^.*\?/, '')]));
  await page.keyboard.press('Escape');
  return out;
}

(async () => {
  const browser = await chromium.launch();
  let t;
  try {
    /* ---------- the Overview ---------- */
    t = await open(browser, 'matt', '');
    check('Overview: each home once: the lot, the listed homes by their own pages', (await hrefs(t.page, '#jobs a.pj')).filter(h => /union|bradley|bridge/.test(h)).sort(),
      ['job/?dev=304-union-ln', 'job/?listing=405-old-bridge-rd-house-2', 'job/?listing=619-bradley-ave']);
    check('Overview: no page errors', t.errs, []);
    /* ---------- the search ---------- */
    check('search: the lot, then its other house with a page of its own; the first house is the lot\'s page', await search(t.page, '304 union'), [['304 Union Ln', 'NJ · Development · Land & plans', 'dev=304-union-ln'], ['304 Union Ln (House 2)', 'NJ · Part of 304 Union Ln', 'listing=304-union-ln-house-2']]);
    check('search: "304 Union House 2" finds the second house, and the lot by its homes\' names', (await search(t.page, '304 union house 2')).map(x => x[2]), ['dev=304-union-ln', 'listing=304-union-ln-house-2']);
    check('search: 619 Bradley comes up once, as the listing', (await search(t.page, 'bradley')).map(x => x[2]), ['listing=619-bradley-ave']);
    check('search: a two-house development whose page is its own stays, beside its houses', (await search(t.page, 'old bridge')).map(x => x[2]).sort(), ['dev=405-old-bridge-rd', 'listing=405-old-bridge-rd-house-1', 'listing=405-old-bridge-rd-house-2']);
    await t.ctx.close();
    /* ---------- a showing at a home still under its development ---------- */
    t = await open(browser, 'marli', '');
    check('Coming up: a showing at House 2 keeps that house\'s name and link', await t.page.$$eval('#up a.up-i', as => as.filter(a => /Showing/.test(a.textContent)).map(a => [a.querySelector('.up-n').textContent, a.getAttribute('href')])), [['304 Union Ln (House 2)', 'job/?listing=304-union-ln-house-2']]);
    await t.ctx.close();
    t = await open(browser, 'marli', 'calendar/');
    check('Calendar: that showing is on a job this person may see', await t.page.$$eval('.cal-row', rs => rs.filter(r => /304 Union/.test(r.textContent)).length), 1);
    check('Calendar: no page errors', t.errs, []);
    await t.ctx.close();
    /* ---------- the way between a lot's pages ---------- */
    const sub = async page => (await page.waitForSelector('.hd h1'), page.evaluate(() => [document.querySelector('.hd h1').firstChild.textContent.trim(), [...document.querySelectorAll('.hd .sub .lot')].map(a => [a.textContent, a.getAttribute('href')]), (/(Also here:|Part of)/.exec(document.querySelector('.hd .sub').textContent) || [''])[0]]));
    for (const phone of [false, true]) {
      t = await open(browser, 'matt', 'job/?dev=304-union-ln', { phone });
      check('job page, the lot: titled as House 1, with a link to House 2' + (phone ? ', phone' : ''), await sub(t.page), ['304 Union Ln (House 1)', [['House 2', '?listing=304-union-ln-house-2']], 'Also here:']);
      check('job page: the link is tall enough to tap and nothing scrolls sideways' + (phone ? ', phone' : ''), await t.page.evaluate(() => [document.querySelector('.hd .lot').getBoundingClientRect().height >= 40, document.documentElement.scrollWidth <= innerWidth]), [true, true]);
      if (process.env.SHOTS) await t.page.screenshot({ path: process.env.SHOTS + '/lot-' + (phone ? 'phone' : 'wide') + '.png' });
      await t.ctx.close();
    }
    t = await open(browser, 'matt', 'job/?listing=304-union-ln-house-2');
    check('job page, House 2: part of the lot, with a link back', await sub(t.page), ['304 Union Ln (House 2)', [['304 Union Ln', '?dev=304-union-ln']], 'Part of']);
    check('job page: no page errors', t.errs, []);
    await t.ctx.close();
    t = await open(browser, 'matt', 'job/?dev=405-old-bridge-rd');
    check('job page, a lot with no house listing of its own: it links to both', await sub(t.page), ['405 Old Bridge Rd', [['House 1', '?listing=405-old-bridge-rd-house-1'], ['House 2', '?listing=405-old-bridge-rd-house-2']], 'Also here:']);
    await t.ctx.close();
    t = await open(browser, 'matt', 'job/?dev=619-bradley');
    check('job page, one home: the development\'s title, no such line', await sub(t.page), ['619 Bradley', [], '']);
    await t.ctx.close();
    t = await open(browser, 'matt', 'job/?listing=304-union-ln-house-2', { fail: (n, u) => n === 'dev_projects' && /slug,label$/.test(u.searchParams.get('select')) && u.searchParams.has('id') });
    check('job page: that read failing only leaves the line out', [await sub(t.page), t.errs], [['304 Union Ln (House 2)', [], ''], []]);
    await t.ctx.close();
  } finally {
    await browser.close();
  }
  if (failures.length) { console.error('FAIL ' + failures.length + '\n  ' + failures.join('\n  ')); process.exit(1); }
  console.log('ok ' + pass + ' checks');
})().catch(e => { console.error(e); process.exit(1); });
