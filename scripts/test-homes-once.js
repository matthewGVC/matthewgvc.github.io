/* ============================================================
   A new development home shows once (D169, GVC_WS.HOMES in assets/js/workspace-data.js): one made-up book, walked page by page.

     node scripts/run-tests.js test-homes-once.js

   The book: 304 Union Ln, two homes, both in TJ New Dev (House 1 is the development's own page); 619 Bradley, one home, now a listing;
   405 Old Bridge Rd, House 1 sold and House 2 for sale. Real street names from HOMES, everything else made up; the database is faked.
   ============================================================ */
'use strict';
require('./pretend-clock.js').pin('2026-12-15T17:00:00Z');   // the words below hold fixed dates, so the day is fixed too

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
  core: { address: label.split(' (')[0], unit, city: 'Red Bank', agentIds: ['marli-silver'] }, unit, agent_ids: ['marli-silver'], milestones: {}, est: null, documents: [], de: null, de_listing_id: null, asana_gid: id.replace(/\D/g, '') + '77',
  asana: { section: '🏗️TJ New Dev' }, asana_section: '🏗️TJ New Dev', folder_state: 'linked', drive_folder: 'x/' + slug, scan: {}, match: { list: [], dismissed: {} } }, over);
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
  calendar_events: [{ id: 'e1', event_key: 'k1', title: 'Hard hat visit', location: null, starts_at: iso(2), ends_at: null, all_day: false, kind: 'listing_showing', cancelled: false, market: 'NJ', agent_ids: ['marli-silver'], place_id: null, property_id: 'u2', notes_feedback: [], changed_at: iso(-1) }]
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
    const u = new URL(r.request().url()), t = u.pathname.split('/').pop().replace(/_seen$/, '');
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
    // a read that doesn't ask for a listing's match doesn't get it
    if (t === 'properties' && !/(^|,)(\*|match)(,|$)/.test(u.searchParams.get('select') || '*')) rows = rows.map(x => { x = Object.assign({}, x); delete x.match; return x; });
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
    check('search: "304 Union House 2" finds the second house first, then the lot by its homes\' names', (await search(t.page, '304 union house 2')).map(x => x[2]), ['listing=304-union-ln-house-2', 'dev=304-union-ln']);
    check('search: 619 Bradley comes up once, as the listing', (await search(t.page, 'bradley')).map(x => x[2]), ['listing=619-bradley-ave']);
    check('search: a two-house development whose page is its own stays, beside its houses', (await search(t.page, 'old bridge')).map(x => x[2]).sort(), ['dev=405-old-bridge-rd', 'listing=405-old-bridge-rd-house-1', 'listing=405-old-bridge-rd-house-2']);
    await t.ctx.close();
    /* ---------- a showing at a home still under its development ---------- */
    t = await open(browser, 'marli', '');
    check('Next two weeks: a showing at House 2 keeps that house\'s name and link', await t.page.$$eval('#up a.ln', as => as.filter(a => /Showing/.test(a.textContent)).map(a => [a.querySelector('b').textContent, a.getAttribute('href')])), [['304 Union Ln (House 2)', 'job/?listing=304-union-ln-house-2']]);
    await t.ctx.close();
    t = await open(browser, 'marli', 'calendar/');
    check('Calendar: that showing is on a job this person may see', await t.page.$$eval('.cal-row', rs => rs.filter(r => /304 Union/.test(r.textContent)).length), 1);
    check('Calendar: no page errors', t.errs, []);
    await t.ctx.close();
    /* ---------- the way between a lot's pages ---------- */
    const sub = async page => (await page.waitForSelector('.hd h1'), page.evaluate(() => [document.querySelector('.hd h1').firstChild.textContent.trim(), [...document.querySelectorAll('.hd .sub .lot')].map(a => [a.textContent, a.getAttribute('href')]), [...document.querySelectorAll('.hd .sub > *')].map(e => e.textContent.replace(/\s+/g, ' ').trim()).join(' | ')]));
    for (const phone of [false, true]) {
      t = await open(browser, 'matt', 'job/?dev=304-union-ln', { phone });
      check('job page, the lot: titled as House 1, with a link to House 2' + (phone ? ', phone' : ''), await sub(t.page), ['304 Union Ln (House 1)', [['House 2', '?listing=304-union-ln-house-2']], '2 houses in Red Bank, New Jersey | ' + (phone ? 'Land & plans | ' : '') + 'Other house: House 2']);
      check('job page: the link is tall enough to tap and nothing scrolls sideways' + (phone ? ', phone' : ''), await t.page.evaluate(() => [document.querySelector('.hd .lot').getBoundingClientRect().height >= 44, document.documentElement.scrollWidth <= innerWidth]), [true, true]);
      if (process.env.SHOTS) await t.page.screenshot({ path: process.env.SHOTS + '/lot-' + (phone ? 'phone' : 'wide') + '.png' });
      await t.ctx.close();
    }
    t = await open(browser, 'matt', 'job/?listing=304-union-ln-house-2');
    check('job page, House 2: the other house, whose page is the lot\'s, and no second link to it', await sub(t.page), ['304 Union Ln (House 2)', [['House 1', '?dev=304-union-ln']], 'Red Bank, New Jersey | Other house: House 1']);
    check('job page: no page errors', t.errs, []);
    await t.ctx.close();
    t = await open(browser, 'matt', 'job/?dev=405-old-bridge-rd');
    check('job page, a lot with no house listing of its own: it links to both', await sub(t.page), ['405 Old Bridge Rd', [['House 1', '?listing=405-old-bridge-rd-house-1'], ['House 2', '?listing=405-old-bridge-rd-house-2']], '2 houses in Red Bank, New Jersey | Houses: House 1, House 2']);
    await t.ctx.close();
    t = await open(browser, 'marli', 'job/?dev=405-old-bridge-rd');
    check('job page, an agent: no way to a closed house', (await sub(t.page))[1], [['House 2', '?listing=405-old-bridge-rd-house-2']]);
    await t.ctx.close();
    t = await open(browser, 'matt', 'job/?listing=405-old-bridge-rd-house-2');
    check('job page, a house on a lot with a page of its own: the other house and the lot, each phrase in one piece', [await sub(t.page), await t.page.$$eval('.hd .sub > *', l => l.map(e => e.textContent.trim()))],
      [['405 Old Bridge Rd (House 2)', [['House 1', '?listing=405-old-bridge-rd-house-1'], ['405 Old Bridge Rd', '?dev=405-old-bridge-rd']], 'Red Bank, New Jersey | Other house: House 1 | Part of 405 Old Bridge Rd'], ['Red Bank, New Jersey', 'Other house: House 1', 'Part of 405 Old Bridge Rd']]);
    if (process.env.SHOTS) { await t.page.setViewportSize({ width: 390, height: 844 }); await t.page.screenshot({ path: process.env.SHOTS + '/house2-phone.png' }); }
    await t.ctx.close();
    t = await open(browser, 'matt', 'job/?dev=619-bradley');
    check('job page, one home that is a listing: the header says Active, then the development\'s phase by name', await t.page.$$eval('.hd h1 .pill', l => l.map(c => c.textContent)), ['Active', 'Development: Land & plans']);
    if (process.env.SHOTS) await t.page.screenshot({ path: process.env.SHOTS + '/bradley.png' });
    check('job page, one home: the development\'s title, no such line', await sub(t.page), ['619 Bradley', [], 'House in Red Bank, New Jersey']);
    await t.ctx.close();
    t = await open(browser, 'matt', 'job/?listing=304-union-ln-house-2', { fail: (n, u) => n === 'dev_projects' && /slug,label,house_listing_id,(drive_folder,)?homes:facts->homes$/.test(u.searchParams.get('select')) && u.searchParams.has('id') });
    const own = BOOK(); own.dev_projects.push(dev('dS', '9-sample-ct', '9 Sample Ct', { facts: { kind: 'sfh', homes: 2, address: '9 Sample Ct', town: 'Rumson' }, homes: 2 }));
    own.properties.push(home('s1', '9-sample-ct-house-1', '9 Sample Ct (House 1)', 'dS', 'Sold', 'House 1', LISTED), home('s2', '9-sample-ct-house-2', '9 Sample Ct (House 2)', 'dS', 'Live', 'House 2', LISTED));
    const t9 = await open(browser, 'matt', 'job/?listing=9-sample-ct-house-2', { book: own });
    check('job page, a lot whose two homes only its own facts name (R12): the same links', await sub(t9.page), ['9 Sample Ct (House 2)', [['House 1', '?listing=9-sample-ct-house-1'], ['9 Sample Ct', '?dev=9-sample-ct']], 'Red Bank, New Jersey | Other house: House 1 | Part of 9 Sample Ct']);
    await t9.ctx.close();
    check('job page: that read failing only leaves the line out', [await sub(t.page), t.errs], [['304 Union Ln (House 2)', [], 'Red Bank, New Jersey'], []]);
    await t.ctx.close();
    /* ---------- the book as each person sees it (the plan's section 4) ---------- */
    const badge = page => page.$eval('.nav a[href$="match/"]', a => a.getAttribute('data-count'));   // the error lines this person can fix, beside Errors in the menu
    const mine = list => list.filter(s => s !== '20-sample-ave'), U = '304-union-ln', B = '619-bradley-ave', O2 = '405-old-bridge-rd-house-2';
    const SEES = {   // the Overview, Resell, New Dev's rows, its foot
      matt: [[U, O2, B], [O2, B], [U], 'Now a listing: 405 Old Bridge Rd (House 2), 619 Bradley Ave'],
      jonathan: [[U, O2, B], [O2, B], [U], 'Now a listing: 405 Old Bridge Rd (House 2), 619 Bradley Ave'],
      marketing: [[U, O2, B], [O2, B], [U], 'Now a listing: 405 Old Bridge Rd (House 2), 619 Bradley Ave'],
      marli: [[U, '405-old-bridge-rd', O2, B], [O2, B], [U, '405-old-bridge-rd'], 'Now a listing: 619 Bradley Ave'],
      ayuen: [[U, O2, B], [], [U], 'Now a listing: 405 Old Bridge Rd (House 2), 619 Bradley Ave'],
      james: [[U, O2, B], [O2, B], [U], 'Now a listing: 405 Old Bridge Rd (House 2), 619 Bradley Ave'],
      nyc: [[], [], [], '']
    };
    for (const who of Object.keys(SEES)) {
      const want = SEES[who];
      t = await open(browser, who, '');
      const links = (await hrefs(t.page, '#jobs a.pj')).filter(h => !/20-sample/.test(h));
      check(who + ', Overview: each home once', [mine(slugsOf(links)), links.length], [want[0], want[0].length]);
      if (who === 'marli') check('marli, Overview: their own lots are theirs, not under everyone else\'s listings', await t.page.$eval('#jobs', e => (/your listings\s+(\d+)/i.exec(e.innerText) || [])[1]), '4');
      if (who === 'ayuen') check('ayuen, Overview: a listed home elsewhere says its state, and is not one that needs them', [await t.page.$eval('#jobs a.pj[href*="619-bradley-ave"]', a => /\bNJ\b/.test(a.textContent)), await t.page.$eval('#mmTotal', e => e.textContent), await badge(t.page)], [true, '1 listing to fix', '1']);
      if (who === 'james') check('james, Overview: a listed home of theirs counts among those that need them; a folded one does not', [await t.page.$eval('#mmTotal', e => e.textContent), await badge(t.page)], ['1 listing to fix', '3']);
      const total = ['matt', 'jonathan', 'marketing'].includes(who) ? parseInt(await badge(t.page), 10) : null;
      if (process.env.SHOTS && (who === 'matt' || who === 'marli')) for (const w of [1280, 390]) { await t.page.setViewportSize({ width: w, height: 900 }); await t.page.waitForTimeout(150); await t.page.screenshot({ path: process.env.SHOTS + '/ov-' + who + '-' + w + '.png', fullPage: true }); }
      check(who + ', Overview: no page errors', t.errs, []);
      await t.ctx.close();
      if (total !== null) {
        t = await open(browser, who, 'match/');
        check(who + ': the Overview\'s count is the lines on the Errors page', [total, await t.page.$$eval('li.mline', l => l.length)], [5, 5]);
        await t.ctx.close();
      }
      t = await open(browser, who, 'jobs/');
      const resell = await t.page.$eval('main', m => !m.querySelector('td.nm a')) ? [] : mine(slugsOf(await hrefs(t.page, 'td.nm a')));
      check(who + ', Resell: the homes that are listings, in their own states', resell, want[1]);
      await t.ctx.close();
      t = await open(browser, who, 'new-dev/');
      const rows = await t.page.$$eval('.nd-row', l => l.map(r => r.dataset.slug).sort());
      check(who + ', New Dev: the rest, and where the listed ones went', [rows, await t.page.$$eval('.nd-listed', l => l.map(p => p.textContent).join())], [want[2], want[3]]);
      // an agent may not list House 1, sold, so 405 Old Bridge Rd stays a development for them (the plan's section 3)
      check(who + ': nothing is on both Resell and New Dev', rows.filter(s => resell.some(r => r.indexOf(s) === 0)), who === 'marli' ? ['405-old-bridge-rd'] : []);
      if (process.env.SHOTS && who === 'matt') { await t.page.screenshot({ path: process.env.SHOTS + '/nd-wide.png' }); await t.page.setViewportSize({ width: 390, height: 900 }); await t.page.screenshot({ path: process.env.SHOTS + '/nd-phone.png', fullPage: true }); }
      check(who + ', New Dev: no page errors', t.errs, []);
      await t.ctx.close();
      if (who === 'marli') { const book = BOOK(); book.properties.find(x => x.id === 'b1').stage = 'Sold'; t = await open(browser, who, '', { book }); check('marli, the search: a house that sold, with nothing left to build, is not offered as a development', (await search(t.page, 'bradley')).map(x => x[2]), []); await t.ctx.close(); }
      check(who + ', the search: 619 Bradley once', await (async () => { t = await open(browser, who, ''); const r = (await search(t.page, 'bradley')).map(x => x[2]); await t.ctx.close(); return r; })(), who === 'nyc' ? [] : ['listing=619-bradley-ave']);
    }
    /* ---------- showings at a lot's second house: a listing of its own ---------- */
    const past = { id: 'e9', event_key: 'k9', title: 'Showing', location: null, starts_at: iso(-3), ends_at: null, all_day: false, kind: 'listing_showing', cancelled: false, market: 'NJ', agent_ids: ['marli-silver'], place_id: null, property_id: 'o2', notes_feedback: [] };
    const early = Object.assign({}, past, { id: 'e8', event_key: 'k8', property_id: 'u2' });   // House 2 still under its development
    const shown = e => Object.assign(BOOK(), { calendar_events: [e || past] });
    t = await open(browser, 'matt', 'job/?listing=405-old-bridge-rd-house-2', { book: shown() });
    await t.page.waitForFunction(() => /Add a showing/.test((document.querySelector('#showingsCard') || {}).textContent || ''), null, { timeout: 8000 }).catch(() => {});
    check('job page, a listed House 2: showings can be written down, and the owner\'s update is there', await t.page.$eval('#showingsCard', c => [/Add a showing/.test(c.textContent), !!c.querySelector('#shwUp')]), [true, true]);
    await t.ctx.close();
    t = await open(browser, 'marli', '', { book: shown() });
    await t.page.waitForFunction(() => /needs? feedback/.test(document.body.innerText), null, { timeout: 8000 }).catch(() => {});
    check('Overview: that showing is on the feedback line', await t.page.evaluate(() => /1 showing needs feedback/i.test(document.body.innerText)), true);
    await t.ctx.close();
    t = await open(browser, 'matt', '', { book: shown(early) });
    await t.page.waitForSelector('#fbWait', { state: 'attached', timeout: 8000 }).catch(() => {});
    check('Overview: a showing at a second house that is not a listing yet counts too, and opens that house', await t.page.$$eval('#fbWait', as => as.map(a => [a.querySelector('b').textContent, a.querySelector('.ln-b').textContent, a.getAttribute('href')])), [['304 Union Ln (House 2)', '1 showing needs feedback', 'job/?listing=304-union-ln-house-2#showingsCard']]);
    await t.ctx.close();
    // each house's line is for its own agents, whoever else is on the lot
    {
      global.GVC_SHOWINGS = global.GVC_SHOWINGS || require('../assets/js/showings.js');
      const W = require('../assets/js/workspace-data.js'), at = id => Object.assign({}, past, { id: 'a' + id, event_key: 'a' + id, property_id: id });
      const seen = async (s1, s2, who, sug) => {   // sug: nobody confirmed, Asana's task names them
        const bk = BOOK(), put = (id, stage, a) => { const p = bk.properties.find(x => x.id === id); p.stage = stage; p.core.agentIds = p.agent_ids = sug ? [] : [a]; if (sug) p.core.suggestedAgentIds = [a]; if (stage !== 'Prep') Object.assign(p, LISTED); };
        put('u1', s1, 'agent-a'); put('u2', s2, 'agent-b');
        const jobs = W.buildJobs({ properties: bk.properties, devProjects: bk.dev_projects }, day(0));
        const r = await LINE.load({ jobs, houses: ['u1', 'b1'], rosterId: who, S: { can: () => false, view: 'agent', markets: ['NJ'] }, call: p => Promise.resolve(/calendar_events/.test(p) ? [at('u1'), at('u2')] : []) });
        return r.map(x => x.id).sort();
      };
      global.window = global; global.GVC_SEES = require('../assets/js/who-sees.js'); require('../assets/js/showings-line.js'); delete global.window;
      const LINE = global.GVC_SHOWINGS_LINE;
      for (const [s1, s2] of [['Prep', 'Prep'], ['Prep', 'Live'], ['Live', 'Prep'], ['Live', 'Live']])
        check('the feedback line, House 1 ' + s1 + ' and House 2 ' + s2 + ': each agent sees their own house only, suggested or confirmed', [await seen(s1, s2, 'agent-a'), await seen(s1, s2, 'agent-b'), await seen(s1, s2, 'agent-a', true), await seen(s1, s2, 'agent-b', true)], [['u1'], ['u2'], ['u1'], ['u2']]);
      // a listing, a building's unit and a development that is one house: the suggested agent's, until somebody is confirmed
      const one = async (agentIds, stage, kind) => {
        const d = { id: 'd9', label: 'Nine', market: 'NJ', status: 'active', facts: {}, milestones: {}, house_listing_id: kind === 'house' ? 'n1' : null };
        const p = { id: 'n1', slug: 'n1', label: '9 Test St', market: 'NJ', kind: 'sale', side: 'list', stage, core: { address: '9 Test St', agentIds, suggestedAgentIds: ['agent-a'] }, milestones: {}, dev_project_id: kind === 'listing' ? null : 'd9' };
        const jobs = W.buildJobs({ properties: [p], devProjects: kind === 'listing' ? [] : [d] }, day(0));
        const r = await LINE.load({ jobs, houses: kind === 'house' ? ['n1'] : [], rosterId: 'agent-a', S: { can: () => false, view: 'agent', markets: ['NJ'] }, call: q => Promise.resolve(/calendar_events/.test(q) ? [at('n1')] : []) });
        return r.map(x => x.id).join();
      };
      for (const kind of ['listing', 'unit', 'house'])
        check('the feedback line, a suggested agent\'s ' + kind + ': counted, and not once somebody else is confirmed', [await one([], 'Live', kind), await one(['agent-b'], 'Live', kind)], ['n1', '']);
    }
    /* ---------- a building's units (Casa Avenida, Le Reve): each on the Overview's list, and nothing else moves ---------- */
    {
      const gone = { list: [{ code: 'M44', key: 'M44', text: 'Last seen on Elliman Dec 4.', values: { lastSeen: '2026-12-04' }, since: '2026-12-04', who: [] }], dismissed: {} };
      const unit = (id, n, stage, over) => home(id, 'beach-' + n.toLowerCase(), '10 Beach Rd - ' + n, 'dC', stage, n, Object.assign({ market: 'FL', core: { address: '10 Beach Rd', unit: n, city: 'Delray Beach', agentIds: [] }, agent_ids: [], asana_gid: null, asana: null, asana_section: null, stage_source: 'DE', de_listing_id: 'e' + id, folder_state: 'unlinked', drive_folder: null }, over));
      const building = () => dev('dC', 'le-reve', 'Le Reve', { market: 'FL', facts: { town: 'Delray Beach' } });
      const UNITS = () => [unit('c1', 'B', 'Live', { match: gone }), unit('c2', 'C', 'In contract'), unit('c3', 'F', 'Live'), unit('c4', 'D', 'In contract', { match: gone }), unit('c5', 'H', 'Off market')];
      const withU = on => { const bk = BOOK(); bk.dev_projects.push(building()); if (on) bk.properties.push(...UNITS()); bk.typed_showings = []; return bk; };
      const rowsOf = page => page.$$eval('#jobs h3.ov-g, #jobs a.pj', es => { const out = {}; let g = ''; es.forEach(e => { if (e.tagName === 'H3') g = e.firstChild.textContent.trim(); else if (/beach-/.test(e.getAttribute('href'))) out[e.getAttribute('href').slice(-1)] = [g, [...e.querySelectorAll('.chip, .pj-w')].map(c => c.textContent).join('|'), /Le Reve/.test(e.querySelector('.pj-m').textContent)]; }); return out; });
      const rest = page => page.evaluate(() => [['#need', '#up', '#since', '#devLate', '#mmTotal'].map(s => (document.querySelector(s) || {}).textContent || ''), [...document.querySelectorAll('#jobs a.pj')].map(a => a.getAttribute('href')).filter(h => !/beach-/.test(h)).sort()]);
      for (const who of ['matt', 'jonathan', 'james', 'marketing']) {
        const was = await open(browser, who, '', { book: withU(false) }), a = await rest(was.page); await was.ctx.close();
        t = await open(browser, who, '', { book: withU(true) });
        check('units, ' + who + ': each has its row under its stage; one Elliman dropped never reads Active', await rowsOf(t.page),
          { f: ['Active', '', true], c: ['In a deal', 'In contract', true], d: ['In a deal', 'In contract|Last seen on Elliman Dec 4', true], b: ['Not on Elliman', 'Last seen on Elliman Dec 4', true] });
        const b = await rest(t.page);
        check('units, ' + who + ': the other rows and the dates are as they were', [b[1], b[0][1], b[0][3]], [a[1], a[0][1], a[0][3]]);
        check('units, ' + who + ': the count to fix is what Errors lists, which always had the units for those who fix any line, and an ops manager\'s has none of them', b[0][4], who === 'james' ? a[0][4] : '4 listings and 2 developments to fix');
        check('units, ' + who + ': no page errors', t.errs, []);
        if (who === 'matt') check('units: the search says Elliman stopped showing one, and that the other is active', (await search(t.page, '10 beach')).filter(x => /[bf]$/.test(x[2])).map(x => [x[2].slice(-1), /Not on Elliman/.test(x[1]), /Active/.test(x[1])]).sort(), [['b', true, false], ['f', false, true]]);
        for (const q of ['Le Reve', 'Le R\u00eave', '10 beach']) { await t.page.fill('#wsSearch', q); await t.page.waitForTimeout(150); check('units, ' + who + ': typing "' + q + '" lists them', Object.keys(await rowsOf(t.page)).sort(), ['b', 'c', 'd', 'f']); }
        await t.ctx.close();
      }
      for (const who of ['ayuen', 'nyc', 'marli']) { t = await open(browser, who, '', { book: withU(true) }); check('units: another state\'s are not on ' + who + '\'s list', Object.keys(await rowsOf(t.page)), []); await t.ctx.close(); }
      for (const who of ['matt', 'james']) {
        t = await open(browser, who, '', { book: withU(true), phone: true });
        const seen = async () => t.page.$$eval('#jobs a', as => as.map(a => a.getAttribute('href')).filter(h => /beach-/.test(h)).map(h => h.slice(-1)).sort());
        const all = await t.page.$('.hc-all'); if (all) await all.click();
        check('units, ' + who + ' on a phone: Active has the one Elliman shows, not the one it dropped', [await seen(), await t.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)], [['f'], true]);
        check('units, ' + who + ' on a phone: Who has what is as it was', await t.page.$$eval('#whoHas a', as => as.filter(a => /beach-/.test(a.getAttribute('href'))).length), 0);
        await t.ctx.close();
      }
      // a unit whose exclusive ended too (M9 in M44's place), and a place where Elliman dropped the sale but still shows the rental, or the other way round
      {
        const ended = { list: [{ code: 'M9', key: 'M9', text: 'Exclusive ended Dec 1.', values: { exclusiveExpiresOn: '2026-12-01', lastSeen: '2026-12-04' }, since: '2026-12-01', who: [] }], dismissed: {} };
        const two = (a, b) => [unit('k1', 'K', 'Live', { place_id: 'plK', match: a ? gone : { list: [], dismissed: {} } }), unit('k2', 'K', 'Live', { slug: 'beach-k2', kind: 'rental', place_id: 'plK', match: b ? gone : { list: [], dismissed: {} } })];
        const view = async (rows, chip) => {
          const bk = withU(false); bk.properties.push(...rows); const r = await open(browser, 'matt', '', { book: bk });
          if (chip) await r.page.click('#chips [data-f="' + chip + '"]');
          const x = await r.page.$$eval('#jobs h3.ov-g, #jobs a.pj', es => { let g = ''; return es.map(e => { if (e.tagName === 'H3') { g = e.firstChild.textContent.trim(); return null; } return /beach-/.test(e.getAttribute('href')) ? [g, e.getAttribute('href').split('=')[1], [...e.querySelectorAll('.chip, .pj-w')].map(c => c.textContent).join('|')] : null; }).filter(Boolean); });
          const date = await r.page.$$eval('#jobs a.pj[href*="beach-"]', es => es.map(e => /Active since/.test(e.textContent))); await r.ctx.close(); return [x, date.some(Boolean)];
        };
        check('units: its exclusive ended too: still not Active', (await view([unit('m1', 'M', 'Live', { match: ended })]))[0], [['Not on Elliman', 'beach-m', 'Last seen on Elliman Dec 4']]);
        check('units: dropped, with a day it was listed: never "Active since"', (await view([unit('m1', 'M', 'Live', { match: gone, milestones: { listedOn: { on: '2026-06-01' } } })]))[1], false);
        for (const chip of ['', 'live']) {
          const G = chip ? '' : 'Active';
          check('units: the sale dropped, the rental still on' + (chip ? ', the Active chip' : ''), (await view(two(true, false), chip))[0], [[G, 'beach-k2', 'Active|Sale \u00b7 Last seen on Elliman Dec 4']]);
          check('units: the rental dropped, the sale still on' + (chip ? ', the Active chip' : ''), (await view(two(false, true), chip))[0], [[G, 'beach-k', 'Active|Rental \u00b7 Last seen on Elliman Dec 4']]);
          check('units: both dropped' + (chip ? ', the Active chip' : ''), (await view(two(true, true), chip))[0], chip ? [] : [['Not on Elliman', 'beach-k', 'Sale \u00b7 Last seen on Elliman Dec 4|Rental \u00b7 Last seen on Elliman Dec 4']]);
        }
        t = await open(browser, 'matt', '', { book: withU(true) }); await t.page.click('#chips [data-f="archived"]');
        check('units: one off the market is in Archived, by its building, and not as sold', await t.page.$$eval('#archived a.pj[href*="beach-"]', as => as.map(a => [a.getAttribute('href').slice(-1), /Le Reve/.test(a.textContent), /sold/i.test(a.textContent)])), [['h', true, false]]); await t.ctx.close();
      }
      // an agent's own calendar showing at a unit says which, and opens it; one at no listing still says so
      for (const phone of [false, true]) {
        const bk = withU(true), at = (id, pid, d) => ({ id, event_key: id, kind: 'listing_showing', starts_at: new Date(Date.now() + d * 864e5).toISOString(), all_day: false, market: 'FL', cancelled: false, property_id: pid, agent_ids: ['marli-silver'], notes_feedback: [] });
        bk.calendar_events = [at('s1', 'c3', 2), at('s2', 'c5', 3), at('s3', null, 4)];
        t = await open(browser, 'marli', '', { book: bk, phone });
        const say = await t.page.$$eval('#up a', as => as.map(a => [a.getAttribute('href').split('=')[1] || '', /10 Beach Rd - [FH]/.test(a.textContent), /Not linked to a listing/.test(a.textContent)]));
        check('units: an agent\'s showing at one names it in Next two weeks' + (phone ? ', on a phone' : ''), say.filter(x => x[0] || x[2]).filter(x => x[2] || /beach-/.test(x[0])), [['beach-f', true, false], ['beach-h', true, false], ['', false, true]]);
        check('units: no page errors with showings at them' + (phone ? ', on a phone' : ''), t.errs, []); await t.ctx.close();
      }
      // the lists that leave units out still do: Resell, and the Sunday email's own sums
      const resell = async on => { const r = await open(browser, 'matt', 'jobs/', { book: withU(on) }), x = (await hrefs(r.page, 'main a')).filter(h => /listing=/.test(h || '')).sort(); await r.ctx.close(); return x; };
      check('units: Resell is as it was', await resell(true), await resell(false));
      const W = require('../assets/js/workspace-data.js'), jobs = bk => W.buildJobs({ properties: bk.properties, devProjects: bk.dev_projects }, day(0));
      check('units: only a building\'s are marked, never a house development\'s homes', jobs(withU(true)).filter(j => j.unitOf).map(j => j.id).sort(), ['c1', 'c2', 'c3', 'c4', 'c5']);
      const TV = require('../assets/js/tv-reel.js'), tv = on => { const bk = withU(on); return TV.model({ properties: bk.properties }, jobs(bk), day(0)).stages.map(s => s.deals.length); };
      check('units: the TV is as it was', tv(true), tv(false));
    }
    /* ---------- the Sunday email: once each ---------- */
    {
      const bk = BOOK(), h = require('../helper/weekly-report.js').build({ properties: bk.properties, devProjects: bk.dev_projects, changes: [], showings: { events: [past, early], typed: [], feedback: [] } }, { today: day(0), nyToday: day(0), now: NOW }).html;
      check('the email: a listed House 2\'s showing is counted, and one not listed yet', [/405 Old Bridge Rd \(House 2\): 1 showing/, /304 Union Ln \(House 2\): 1 showing/].map(r => r.test(h.replace(/<[^>]*>/g, ''))), [true, true]);
    }
    {
      const bk = BOOK(), r = require('../helper/weekly-report.js').build({ properties: bk.properties, devProjects: bk.dev_projects, changes: [] }, { today: day(0), nyToday: day(0) });
      const devs = r.html.split('>New developments<')[1] || '', times = (re) => (devs.match(re) || []).length;
      check('the email: three live listings (the two homes and New York\'s); under New developments only the lot, once; five errors', [r.counts.live, times(/>304 Union Ln</g), times(/>(619 Bradley|405 Old Bridge)/g), r.counts.errors], [3, 1, 0, 5]);
    }
  } finally {
    await browser.close();
  }
  if (failures.length) { console.error('FAIL ' + failures.length + '\n  ' + failures.join('\n  ')); process.exit(1); }
  console.log('ok ' + pass + ' checks');
})().catch(e => { console.error(e); process.exit(1); });
