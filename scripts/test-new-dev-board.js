/* ============================================================
   The New Dev board (assets/js/new-dev-board.js, assets/css/new-dev.css), in its fixture page.

     BASE=http://localhost:8096 node scripts/test-new-dev-board.js   (python -m http.server 8096 --bind localhost from the repo)

   Fakes the session and the database as the workspace tests do, then checks: the state groups and their counts, the lines
   from Jonathan's pipeline (stage R1: made-up names only; lighter rows, section word, freshness, windows, the stalled and failed
   reads, never a gone line), an NJ or FL agent's own state, the six segments, Selling held open while units are left, a finished development as Done, "Not tracked yet", the
   headline, a one-house development's Errors count with its house's lines, ops seeing every state's
   developments, the phone layout, the skeleton before the data, and no "DE" or "helper" on the page.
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

const MK = require('../assets/js/markets.js');
const NOW = Date.now();
const dayOff = n => new Date(NOW + n * 864e5).toISOString().slice(0, 10);
const said = s => { const d = new Date(s + 'T12:00:00'); return ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()] + ' ' + d.getDate() + (d.getFullYear() !== new Date(NOW).getFullYear() ? ', ' + d.getFullYear() : ''); };   // another year is said
const done = on => ({ done: true, on: on || '2026-03-01', source: 'Asana', auto: true, evidence: 'g' });

const DEVS = [
  // Casa-like: Florida, 8 townhomes, 4 on Elliman, an overdue work item; selling while the build is 8 of 25
  { id: 'd1', slug: 'casa', label: 'Casa Test', market: 'FL', status: 'active', version: 1, folder_state: 'linked',
    facts: { kind: 'multi', units: 8, completion: 'Q4 2027', town: 'Delray Beach' },
    milestones: { agreement: done(), renders: done(), finishes: done(), floorplans: done(), branding: done(), listingAgreement: done(),
      websiteLive: done(), showingAssets: done(), listedUnits: done() },
    overview: { steps: { done: 8, total: 25 }, units: { total: 8, seen: 4, listed: 4, contract: 0, sold: 0, offElliman: 4, left: 8 }, open: [{ label: 'Pour the slab', on: dayOff(-3) }, { label: 'Frame', on: dayOff(20) }] },
    next_milestone: {}, match: { list: [], dismissed: {} } },
  // Le Reve-like: every Selling milestone ticked but 4 of 5 still left: Selling stays open
  { id: 'd2', slug: 'reve', label: 'Reve Test', market: 'FL', status: 'active', version: 1, folder_state: 'unlinked',
    facts: { kind: 'multi', units: 5, town: 'Miami Beach' },
    milestones: { agreement: done(), renders: done(), finishes: done(), floorplans: done(), branding: done(), listingAgreement: done(),
      websiteLive: done(), showingAssets: done(), listedUnits: done(), contractsSales: done(), groundbreaking: done() },
    overview: { units: { total: 5, seen: 3, listed: 2, contract: 1, sold: 0, offElliman: 2, left: 4 } },
    next_milestone: { key: 'tco', dueOn: dayOff(30) }, match: { list: [], dismissed: {} } },
  // a one-house NJ development: land phase in progress, its house carries two live lines (one dismissed)
  { id: 'd3', slug: 'agnes', label: '610 Test Ave', market: 'NJ', status: 'active', version: 1, folder_state: 'linked', house_listing_id: 'h1',
    facts: { kind: 'sfh', town: 'Fair Haven', completion: 'Q1 2026' },
    milestones: { landClosed: done(), architecturals: done(), permits: { done: false, inProgress: true, seen: '2026-11-01', source: 'SSDG', auto: true, evidence: 'ssdg:x' } },
    overview: { units: { total: 1, seen: 1, listed: 1, contract: 0, sold: 0, offElliman: 0, left: 1 } },
    match: { list: [{ code: 'M12', key: 'M12:a', text: 'Permits is past due in Asana.', values: { a: 1 } }], dismissed: {} } },
  { id: 'd4', slug: 'union', label: '304 Test St', market: 'NJ', status: 'active', version: 1, folder_state: 'linked', facts: { kind: 'sfh' }, milestones: {}, overview: {} },
  { id: 'd5', slug: 'south', label: '308 Test St', market: 'NJ', status: 'finished', version: 1, folder_state: 'unlinked', facts: { kind: 'sfh' },
    milestones: { landClosed: done(), closedOut: done('2026-08-01') }, overview: {} },
  { id: 'd6', slug: 'amalfi', label: 'Amalfi Test', market: 'NJ', status: 'dormant', version: 1, folder_state: 'linked', facts: {}, milestones: {}, overview: { open: [{ on: dayOff(-20), label: 'Permits' }, { on: dayOff(-10), label: 'Plans' }] } },
  { id: 'd7', slug: 'westwood', label: 'Westwood Test', market: 'NJ', status: 'active', archived_at: '2026-06-01T00:00:00Z', version: 1, folder_state: 'linked', facts: {}, milestones: {}, overview: {} }
];
const mon = d => ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][+d.slice(5, 7) - 1] + ' ' + d.slice(0, 4);
const ISO = n => new Date(NOW + n * 864e5).toISOString();
// the pipeline's lines: made-up names (the repo is public). Linked ones carry a development's id; the gids are never drawn
const pl = (n, over) => Object.assign({ asana_gid: '99900000000000' + n, name: 'Pipeline Line ' + n, section: 'Imminent', town: null, state: 'NJ', units: null, window_start: null, window_end: null,
  est_listing: null, listing_date: null, done: false, touched_at: ISO(-10), read_at: ISO(-0.2), dev_project_id: null, lot: null, gone_at: null }, over || {});
const PIPE = [
  pl('01', { name: 'Pipeline Alpha', town: 'Madeup Town', units: 6, window_start: dayOff(40), window_end: dayOff(90) }),
  pl('02', { name: 'Pipeline Bravo', section: 'DD/Approvals', state: 'FL', units: 1, window_start: dayOff(-60), window_end: dayOff(-40), touched_at: ISO(-150) }),
  pl('03', { name: 'Pipeline Charlie', section: 'Pause', touched_at: ISO(-200) }),
  pl('04', { name: 'Pipeline Delta One', dev_project_id: 'd3', lot: '1', window_start: dayOff(50), window_end: dayOff(50) }),
  pl('05', { name: 'Pipeline Delta Two', dev_project_id: 'd3', lot: '2' }),
  pl('06', { name: 'Pipeline Echo', dev_project_id: 'd6', touched_at: ISO(-120) }),
  pl('07', { name: 'Pipeline Gone', gone_at: ISO(-1) }),
  pl('08', { name: 'Pipeline Closed', section: 'Closed' }),
  pl('09', { name: 'Pipeline Nowhere', state: null }),
  pl('10', { name: 'Pipeline Foxtrot', state: 'NYC', units: 12 }),
  pl('11', { name: 'Pipeline Golf', state: 'FL', section: 'Active', dev_project_id: 'd1', window_start: dayOff(30), window_end: dayOff(60) })
];
const HOUSES = [{ id: 'h1', slug: 'agnes-house', label: '610 Test Ave', kind: 'sale', side: 'list', market: 'NJ', stage: 'Prep', dev_project_id: 'd3', match: { list: [{ code: 'M3', key: 'M3:h', text: 'Price differs from Elliman.', values: { p: 1 } }, { code: 'M8', key: 'M8:h', text: 'Showsheet missing.', values: { q: 1 } },
  { code: 'M9', key: 'M9:h', text: 'Dismissed line.', values: { z: 1 } }], dismissed: { 'M9:h': { values: { z: 1 } } } } }];

async function open(browser, opts) {
  const ctx = await browser.newContext(opts.phone ? { viewport: { width: 390, height: 800 } } : { viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  const errs = [], reads = [];
  page.on('pageerror', e => errs.push(String(e)));
  await page.addInitScript(() => localStorage.setItem('gvc.props.session', JSON.stringify({ access_token: 't', refresh_token: 'r', expires_at: Date.now() + 1e8 })));
  let release;
  const gate = new Promise(r => { release = r; });
  await page.route('**/rest/v1/**', async r => {
    const u = new URL(r.request().url()), table = u.pathname.split('/').pop().replace(/_seen$/, '');
    reads.push(table + u.search);
    const body = x => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(x) });
    if (table === 'members') return body([opts.member || { name: 'Matt Bloomfield', initials: 'MB', role: 'owner' }]);
    if (table === 'dev_projects') { if (opts.hold) await gate; if (opts.devsFail) return r.fulfill({ status: opts.devsFail, contentType: 'application/json', body: '{"message":"relation x does not exist"}' }); return body(opts.devs || DEVS); }
    if (table === 'dev_pipeline') return opts.pipeFail ? r.fulfill({ status: 500, contentType: 'application/json', body: '{"message":"down"}' }) : body(opts.pipeline || []);
    if (table === 'properties') return opts.homesFail ? r.fulfill({ status: 500, contentType: 'application/json', body: '{"message":"down"}' }) : body(opts.houses || HOUSES);
    // stage 11d: the lead counts' state and places (opts.leads = { state, places, fail }); none unless a test gives them
    if (table === 'lead_state' || table === 'lead_door_names') {
      if (opts.leads && opts.leads.fail) return r.fulfill({ status: 500, contentType: 'application/json', body: '{"message":"down"}' });
      return body(table === 'lead_state' ? (opts.leads && opts.leads.state ? [opts.leads.state] : []) : (opts.leads && opts.leads.places) || []);
    }
    return body([]);
  });
  await page.route('**/storage/v1/object/public/covers/**', r => r.fulfill({ status: 200, contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="4" height="3"/>' }));
  await page.route('**/auth/v1/user', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'u1', email: 'x@example.com' }) }));
  await page.goto(BASE + '/scripts/fixtures/new-dev-board.html' + (opts.hash || ''));
  await page.evaluate(() => { window.__nd = GVC_NEWDEV.mount(document.getElementById('ndHost')).then(r => (window.__ndOut = r)); });
  return { page, ctx, errs, reads, release };
}

const rowOf = (page, slug) => page.evaluate(s => {
  const li = document.querySelector('.nd-row[data-slug="' + s + '"]');
  if (!li) return null;
  return {
    group: li.closest('.nd-group').dataset.group,
    state: li.closest('.nd-state').dataset.state,
    segs: [...li.querySelectorAll('.nd-seg')].map(x => x.className.replace('nd-seg ', '')),
    none: !!li.querySelector('.nd-none'),
    step: (li.querySelector('.nd-step') || {}).textContent || null,
    build: (li.querySelector('.nd-build') || {}).textContent || null,
    units: li.querySelector('.nd-units').textContent,
    err: li.querySelector('.nd-err').textContent,
    town: (li.querySelector('.nd-name small') || {}).textContent || null
  };
}, slug);

(async () => {
  const browser = await chromium.launch();
  try {
    /* ---------- steps with no phase to sit under: never "no steps", and a late one is never hidden ---------- */
    {
      const late = { open: [{ label: 'Punch list', on: dayOff(-5) }, { label: 'Final clean', on: dayOff(9) }], steps: { done: 3, total: 9 } }, D0 = { market: 'NJ', status: 'active', version: 1, folder_state: 'linked', match: { list: [], dismissed: {} } };
      const devs = [Object.assign({ id: 'z1', slug: 'bare', label: '1 Bare St', facts: { kind: 'sfh' }, milestones: {}, overview: late }, D0), Object.assign({ id: 'z2', slug: 'built', label: '2 Built St', facts: { kind: 'sfh' }, milestones: { landClosed: done(), groundbreaking: done(), tco: done() }, overview: late }, D0),
        Object.assign({ id: 'z3', slug: 'none', label: '3 None St', facts: { kind: 'sfh' }, milestones: {}, overview: {} }, D0)];
      let z = await open(browser, { devs, houses: [] }); await z.page.waitForFunction(() => window.__ndOut);
      const at = s => z.page.evaluate(x => { const li = document.querySelector('.nd-row[data-slug="' + x + '"]'); return [[...li.querySelectorAll('.nd-step')].map(e => e.textContent.indexOf('Punch list') === 0 && /overdue/.test(e.textContent)), /No phase set yet/.test(li.textContent), /3 of 9 steps done/.test(li.textContent)]; }, s);
      check('no phase started, steps entered: the late one shows, once', await at('bare'), [[true], false, true]);
      check('the certificate is in and a step is late: it shows, once', await at('built'), [[true], false, true]);
      check('no steps at all: says so', await at('none'), [[], true, false]);
      if (process.env.SHOTS) await z.page.screenshot({ path: require('path').join(process.env.SHOTS, 'board-steps.png'), fullPage: true }); check('no page errors', z.errs, []); await z.ctx.close();
      z = await open(browser, { devs, houses: [], phone: true }); await z.page.waitForFunction(() => window.__ndOut);
      check('a phone says a step is overdue in words', await z.page.evaluate(() => [...document.querySelectorAll('.pj-d.late')].every(e => /^Punch list, overdue since /.test(e.textContent)) && document.querySelectorAll('.pj-d.late').length), 2);
      if (process.env.SHOTS) await z.page.screenshot({ path: require('path').join(process.env.SHOTS, 'board-steps-phone.png'), fullPage: true }); await z.ctx.close();
    }
    /* ---------- the owner, skeleton first ---------- */
    let o = await open(browser, { hold: true });
    await o.page.waitForSelector('#ndList .skel');
    check('skeleton: shown while the data is out', await o.page.evaluate(() => document.getElementById('ndList').getAttribute('aria-busy')), 'true');
    check('skeleton: six board-shaped rows in a card, the headline held, each row as tall as a real one', await o.page.evaluate(() => [document.querySelectorAll('#ndList .skel.card .skel-dev').length, document.querySelectorAll('#ndList .skel-dev:first-child .skel-life .skel-bar').length, !!document.querySelector('#ndHead .skel-head'), document.querySelector('#ndList .skel-dev').getBoundingClientRect().height >= 100]), [6, 6, true, true]);
    o.release();
    await o.page.waitForFunction(() => window.__ndOut);
    check('skeleton: gone with the data', await o.page.evaluate(() => [document.getElementById('ndList').hasAttribute('aria-busy'), !!document.querySelector('#ndList .skel')]), [false, false]);
    const p = o.page;
    check('a completion that has gone by says passed; one still ahead does not', await p.evaluate(() => [...document.querySelectorAll('.nd-row')].filter(r => r.querySelector('.nd-past')).map(r => r.querySelector('.nd-name').textContent.trim().split('\n')[0])), await p.evaluate(() => [...document.querySelectorAll('.nd-row')].filter(r => /Q1 2026/.test(r.textContent)).map(r => r.querySelector('.nd-name').textContent.trim().split('\n')[0])));
    check('the passed tag is on the 610 row only', await p.evaluate(() => document.querySelectorAll('.nd-past').length), 1);

    const states = pg => pg.evaluate(() => [...document.querySelectorAll('.nd-state')].map(st => [st.dataset.state, [...st.querySelectorAll('.nd-group')].map(g => [g.dataset.group, g.tagName, g.querySelectorAll('.nd-row, .nd-pl').length, g.open === undefined ? null : g.open])]));
    check('states: New Jersey then Florida (no line in New York, none without a state, so neither shows); in each, under way open and the rest folded with counts', await states(p),
      [['NJ', [['active', 'SECTION', 2, null], ['paused', 'DETAILS', 1, false], ['finished', 'DETAILS', 1, false]]], ['FL', [['active', 'SECTION', 2, null]]]]);
    check('state headings: the market\'s own name and its count, no pipeline words with nothing in the pipeline', await p.evaluate(() => [...document.querySelectorAll('.nd-sh')].map(h => [h.querySelector('h2').textContent, h.querySelector('.nd-sc').textContent])), [['New Jersey', '2 under way'], ['Florida', '2 under way']]);
    check('no pipeline rows yet (before the first read): no pipeline group, no note, no error line', await p.evaluate(() => [document.querySelectorAll('.nd-pl, .nd-pipe, .nd-stall, .nd-feed').length]), [0]);
    check('archived left out', await rowOf(p, 'westwood'), null);
    check('footer counts the shown developments', await p.evaluate(() => document.getElementById('ndFoot').textContent), '6 developments');
    check('order: in each state, overdue first, then by next date, then by name', await p.evaluate(() => [...document.querySelectorAll('.nd-state')].map(st => [...st.querySelectorAll('[data-group="active"] .nd-row')].map(x => x.dataset.slug))), [['union', 'agnes'], ['casa', 'reve']]);

    const casa = await rowOf(p, 'casa');
    check('Casa: Land, Design, Launch done; Selling current', casa.segs, ['done', 'done', 'done', 'progress cur', 'not', 'not']);
    check('Casa: the next step sits on Selling, overdue', casa.step, 'Pour the slab · ' + said(dayOff(-3)) + ', overdue');
    check('Casa: Build shows the steps done, as its page counts them', casa.build, '8 of 25 steps done');
    check('Casa: units left', casa.units, '8 of 8 left');
    check('Casa: town and state', casa.town, 'Delray Beach, FL');
    check('Casa: overdue step marked', await p.evaluate(() => document.querySelector('[data-slug="casa"] .nd-step').classList.contains('over')), true);

    const reve = await rowOf(p, 'reve');
    check('Reve: Selling held open while 4 of 5 are left', reve.segs, ['done', 'done', 'done', 'progress cur', 'progress', 'not']);
    check('Reve: next from the milestone when there is no schedule', reve.step && reve.step.split(' · ')[0], 'TCO / CO');
    check('Reve: units', reve.units, '4 of 5 left');

    const agnes = await rowOf(p, 'agnes');
    check('one house: Land & plans in progress', agnes.segs[0], 'progress cur');
    check('one house: the house\'s word', agnes.units, 'For sale');
    check('one house: Errors count takes in its house\'s live lines', agnes.err, '3 to fix');

    const union = await rowOf(p, 'union');
    check('no milestones: Not tracked yet, no bars', [union.none, union.segs.length], [true, 0]);
    check('no units: says so', union.units, 'Units not set');

    const south = await rowOf(p, 'south');
    check('paused or finished: nothing is called late', await p.evaluate(() => [...document.querySelectorAll('[data-group="paused"] .nd-row, [data-group="finished"] .nd-row')].filter(r => /overdue|steps late/.test(r.textContent)).map(r => r.dataset.slug)), []);
    check('308 South: finished (in its state, folded), and Done', [south.state, south.group, south.segs[5]], ['NJ', 'finished', 'done']);

    check('each state\'s under-way list is open and visible (a titled card would fold, and these never do)', await p.evaluate(() => [...document.querySelectorAll('.nd-group[data-group="active"]')].map(g => [g.classList.contains('cz-shut'), g.getBoundingClientRect().height > 100])), [[false, true], [false, true]]);
    check('headline', await p.evaluate(() => document.getElementById('ndHead').textContent),
      'Overdue work at 1 development. 13 units left across 3 developments. Next: Frame at Casa Test, ' + said(dayOff(20)) + '.');
    check('To link: only active developments ask', await p.evaluate(() => [document.querySelector('#ndLink h3').textContent, ...[...document.querySelectorAll('#ndLinkL li')].map(x => x.textContent)]), ['Links to add 1', 'Reve TestLink the Drive folder']);
    check('market buttons for the owner', await p.evaluate(() => [...document.querySelectorAll('#ndMkt button')].map(b => b.textContent)), ['All', 'NYC', 'NJ', 'FL']);
    await p.click('#ndMkt button[data-v="FL"]');
    check('FL button narrows the list, and to one state', await p.evaluate(() => [[...document.querySelectorAll('.nd-row')].map(x => x.dataset.slug), [...document.querySelectorAll('.nd-state')].map(x => x.dataset.state)]), [['casa', 'reve'], ['FL']]);
    await p.click('#ndMkt button[data-v=""]');
    await p.fill('#ndQ', 'fair haven');
    check('search by town', await p.evaluate(() => [...document.querySelectorAll('.nd-row')].map(x => x.dataset.slug)), ['agnes']);
    await p.fill('#ndQ', '');
    await p.check('#ndArch');
    check('Show archived brings it back, in its own group, in its state', [(await rowOf(p, 'westwood') || {}).group, (await rowOf(p, 'westwood') || {}).state], ['archived', 'NJ']);
    check('the reads: the developments, the pipeline, then the house by id and the homes\' photos', (l => l.slice(0, 2).sort().concat(l.slice(2)))(o.reads.filter(r => /dev_projects|dev_pipeline|properties/.test(r)).map(r => r.split('?')[0])), ['dev_pipeline', 'dev_projects', 'properties', 'properties']);   // the first two go out together, in either order
    check('the pipeline read asks for the live lines only, in gid order, at most 300', (q => [q.get('gone_at'), q.get('order'), q.get('limit')])(new URLSearchParams(o.reads.find(r => /^dev_pipeline/.test(r)).slice('dev_pipeline'.length))), ['is.null', 'asana_gid', '300']);
    const text = await p.evaluate(() => document.body.innerText);
    check('no "DE" or "helper" shown', /\bDE\b|helper/i.test(text), false);
    check('no page errors (owner)', o.errs, []);
    check('owner errors count returned', await p.evaluate(() => window.__ndOut.errors), 3);
    await o.ctx.close();

    /* ---------- leads (stage 11d): one more sentence after the headline, for the owner, admins and marketing ---------- */
    const head = pg => pg.evaluate(() => document.getElementById('ndHead').textContent);
    const ON = { status: 'on', list_version: 1, ever_on: true, read_at: new Date(NOW).toISOString(), error: null };
    const place = (id, dev, extra) => Object.assign({ id, label: id + ' place', market: 'FL', dev_project_id: dev, fub_list_url: '', paused: false, unnamed: false,
      last_lead_day: dayOff(-1), lead_days_ever: 12, usual_gap_days: 2 }, extra || {});
    const quiet = (id, dev) => place(id, dev, { last_lead_day: dayOff(-20) });
    const withLeads = async (leads, member, then) => {
      const x = await open(browser, { leads, member });
      await x.page.waitForFunction(() => window.__ndOut);
      try { await then(x); } finally { await x.ctx.close(); }
    };
    let base = null;
    await withLeads(null, null, async x => { base = await head(x.page); check('leads: nothing read, nothing added', base.includes('Leads'), false); });
    await withLeads({ state: ON, places: [quiet('k1', 'd1'), place('k2', 'd2')] }, null, async x => {
      const h = await head(x.page);
      check('leads: one development with a place gone quiet, after the headline, which is whole', [h.startsWith('Overdue work at 1 development. 13 units left across 3 developments. Next: '), h.endsWith(' Leads have gone quiet at Casa Test.'), h.replace(' Leads have gone quiet at Casa Test.', '') === base], [true, true, true]);
      check('leads: no page errors', x.errs, []);
    });
    await withLeads({ state: ON, places: [quiet('k1', 'd1'), quiet('k2', 'd2'), quiet('k3', 'd3'), quiet('k4', 'd3')] }, null, async x => {
      check('leads: three developments, named by their names, each once', (await head(x.page)).endsWith(' Leads have gone quiet at 3 developments: 610 Test Ave, Casa Test and Reve Test.'), true);
      await x.page.click('#ndMkt button[data-v="FL"]');
      check('leads: the sentence follows the market filter, as the headline does', (await head(x.page)).endsWith(' Leads have gone quiet at 2 developments: Casa Test and Reve Test.'), true);
      await x.page.click('#ndMkt button[data-v="NJ"]');
      check('leads: one development under the NJ filter', (await head(x.page)).endsWith(' Leads have gone quiet at 610 Test Ave.'), true);
    });
    await withLeads({ state: ON, places: [quiet('k5', 'd5'), quiet('k6', 'd6'), quiet('k7', 'd7'), place('k8', 'd1', { paused: true, last_lead_day: dayOff(-20) }), place('k9', null, { unnamed: true, last_lead_day: dayOff(-30) })] }, null, async x => {
      check('leads: a finished, a dormant and an archived development, a paused place and "Not named yet" are never named', await head(x.page), base);
    });
    await withLeads({ state: ON, places: [quiet('k7', 'd7')] }, null, async x => {
      check('leads: an archived development with a quiet place is never named: no sentence', await head(x.page), base);
    });
    await withLeads({ state: Object.assign({}, ON, { read_at: new Date(NOW - 3 * 864e5).toISOString() }), places: [quiet('k1', 'd1')] }, null, async x => {
      check('leads: a read more than a day old says the counts aren\'t available, and names no development', (await head(x.page)).endsWith(base + ' Lead counts aren\'t available right now.'), true);
    });
    await withLeads({ state: Object.assign({}, ON, { status: 'changed' }), places: [quiet('k1', 'd1')] }, null, async x => {
      check('leads: counts that were on and are off say the counts aren\'t available', (await head(x.page)).endsWith(base + ' Lead counts aren\'t available right now.'), true);
    });
    await withLeads({ state: Object.assign({}, ON, { status: 'new', ever_on: false }), places: [quiet('k1', 'd1')] }, null, async x => {
      check('leads: before the counts were ever on, nothing', await head(x.page), base);
    });
    await withLeads({ fail: true }, null, async x => {
      check('leads: a failed read adds nothing, and the board still draws', [await head(x.page), await x.page.$$eval('.nd-row', r => r.length), x.errs], [base, 6, []]);
    });
    await withLeads({ state: ON, places: [] }, null, async x => {
      check('leads: no places at all (an empty list) adds nothing', await head(x.page), base);
    });
    for (const [who, member] of [['admin', { name: 'Admin Person', initials: 'AP', role: 'admin' }], ['marketing', { name: 'Mark Eting', initials: 'ME', role: 'marketing' }]]) {
      await withLeads({ state: ON, places: [quiet('k1', 'd1')] }, member, async x => {
        check('leads: ' + who + ' reads the sentence', (await head(x.page)).endsWith(' Leads have gone quiet at Casa Test.'), true);
      });
    }
    for (const [who, member] of [['ops', { name: 'Ops Person', initials: 'OP', role: 'ops', markets: ['NJ', 'FL'] }], ['agent', { name: 'Agent', initials: 'AG', role: 'team', market: 'NJ' }], ['shared', { name: 'Team (shared)', initials: 'GVC', role: 'shared' }]]) {
      await withLeads({ state: ON, places: [quiet('k1', 'd1')] }, member, async x => {
        check('leads: ' + who + ' gets no sentence and makes no lead request', [(await head(x.page)).includes('Leads have gone'), x.reads.filter(r => /^lead_/.test(r)).length], [false, 0]);
      });
    }
    await withLeads({ state: ON, places: [quiet('k1', 'd1')] }, null, async x => {
      const text = await x.page.evaluate(() => document.body.innerText);
      check('leads: no "door", "source" or "helper" on the page', /\bdoor\b|\bsource\b|helper/i.test(text), false);
    });

    /* ---------- an ops manager for NJ and FL: every state's developments, their own buttons ---------- */
    o = await open(browser, { member: { name: 'Ops Person', initials: 'OP', role: 'ops', markets: ['NJ', 'FL'] } });
    await o.page.waitForFunction(() => window.__ndOut);
    check('ops: market buttons for their states', await o.page.evaluate(() => [...document.querySelectorAll('#ndMkt button')].map(b => b.textContent)), ['Both', 'NJ', 'FL']);
    check('ops: every development listed, in every state', await o.page.evaluate(() => [document.querySelectorAll('.nd-row').length, [...document.querySelectorAll('.nd-state')].map(x => x.dataset.state)]), [6, ['NJ', 'FL']]);
    check('ops: sees Errors on developments', (await rowOf(o.page, 'agnes')).err, '3 to fix');
    check('ops: no sync badges', await o.page.evaluate(() => !!document.querySelector('.nd-sync')), false);
    await o.ctx.close();
    o = await open(browser, { member: { name: 'Ops NY', initials: 'ON', role: 'ops', markets: ['NYC'] } });
    await o.page.waitForFunction(() => window.__ndOut);
    check('one-state ops: no market buttons, still every development in every state', await o.page.evaluate(() => [document.getElementById('ndMkt').hidden, document.querySelectorAll('.nd-row').length, [...document.querySelectorAll('.nd-state')].map(x => x.dataset.state)]), [true, 6, ['NJ', 'FL']]);
    check('one-state ops: no archived toggle hidden for ops', await o.page.evaluate(() => document.getElementById('ndArchL').hidden), false);
    await o.ctx.close();

    /* ---------- pipeline lines (stage R1): the owner, then the stalled and failed reads ---------- */
    o = await open(browser, { pipeline: PIPE });
    await o.page.waitForFunction(() => window.__ndOut);
    let p2 = o.page;
    check('pipeline: states in order, New Jersey, Florida, New York, then No state yet', await p2.evaluate(() => [...document.querySelectorAll('.nd-state')].map(x => x.dataset.state)), ['NJ', 'FL', 'NYC', '']);
    check('pipeline: each heading carries its own count of what is drawn under it', await p2.evaluate(() => [...document.querySelectorAll('.nd-sh')].map(h => h.textContent)),
      ['New Jersey2 under way, 1 in the pipeline', 'Florida2 under way, 1 in the pipeline', 'New York1 in the pipeline', 'No state yet1 in the pipeline']);
    check('pipeline: In the pipeline holds only the lines with no workspace development, by target window; a gone line and a Closed one are not drawn', await p2.evaluate(() => [...document.querySelectorAll('.nd-pipe')].map(g => [g.closest('.nd-state').dataset.state, [...g.querySelectorAll('.nd-pl')].map(x => x.querySelector('.nd-pl-name span').textContent)])),
      [['NJ', ['Pipeline Alpha']], ['FL', ['Pipeline Bravo']], ['NYC', ['Pipeline Foxtrot']], ['', ['Pipeline Nowhere']]]);
    check('pipeline: the group is titled and open', await p2.evaluate(() => { const g = document.querySelector('.nd-pipe'); return [g.querySelector('.nd-sub').textContent.replace(/\s+/g, ' ').trim(), g.tagName, g.classList.contains('cz-shut')]; }), ['In the pipeline 1', 'SECTION', false]);
    const alpha = await p2.evaluate(() => { const li = document.querySelector('.nd-pl'); return { text: li.innerText.replace(/\s+/g, ' ').trim(), links: li.querySelectorAll('a').length, line: !!li.querySelector('.nd-line'), h: li.getBoundingClientRect().height, rowH: document.querySelector('.nd-row[data-slug="casa"]').getBoundingClientRect().height }; });
    check('pipeline-only line: name, town and homes, the pipeline\'s section word, the target; touched lately, so nothing about its age', alpha.text, 'Pipeline Alpha Madeup Town · 6 homes Imminent aiming ' + (x => { const y = mon(dayOff(90)); return x === y ? x : x.slice(4) === y.slice(4) ? x.slice(0, 3) + ' to ' + y : x + ' to ' + y; })(mon(dayOff(40))));
    check('pipeline-only line: no job page link, no lifeline, a lighter and shorter row than a development', [alpha.links, alpha.line, alpha.h < alpha.rowH * 0.75], [0, false, true]);
    check('pipeline-only line: fresh, so no "Not confirmed"', await p2.evaluate(() => /Not confirmed/.test(document.querySelector('.nd-pl').textContent)), false);
    const bravo = await p2.evaluate(() => { const li = document.querySelector('[data-state="FL"] .nd-pl'); return { text: li.innerText.replace(/\s+/g, ' ').trim(), stale: li.querySelector('.nd-fresh').classList.contains('stale') }; });
    check('stale pipeline-only line: Not confirmed, its month, a passed target says so, the word is muted', [bravo.text, bravo.stale], ['Pipeline Bravo 1 home DD/Approvals Target passed Not updated since ' + mon(dayOff(-150)) + ' Not confirmed', true]);
    check('pipeline: a gone line and a Closed line are in no group; Charlie (Pause) sits under Paused with the development paused', await p2.evaluate(() => [document.body.textContent.indexOf('Pipeline Gone'), document.body.textContent.indexOf('Pipeline Closed'), [...document.querySelectorAll('[data-state="NJ"] [data-group="paused"] > ul > li')].map(li => li.className + ':' + (li.dataset.slug || li.dataset.line.slice(-2)))]), [-1, -1, ['nd-row:amalfi', 'nd-pl:03']]);
    const agn = await p2.evaluate(() => { const li = document.querySelector('.nd-row[data-slug="agnes"]'); return { feed: li.querySelector('.nd-feed').textContent.replace(/\s+/g, ' ').trim(), units: (li.querySelector('.nd-units small') || {}).textContent || null, lot: li.querySelector('.nd-lot').textContent }; });
    check('a development with two pipeline lines keeps its row and gains the section word, the target and its two houses', [agn.feed.replace(/ · /g, ' '), agn.units, agn.lot], ['Imminent aiming ' + mon(dayOff(50)), null, 'House 1·House 2']);
    check('one row per development: two lines make no second row, and no invented one', await p2.evaluate(() => document.querySelectorAll('.nd-row[data-slug="agnes"]').length), 1);
    const casa2 = await p2.evaluate(() => document.querySelectorAll('.nd-row[data-slug="casa"] .nd-feed').length);
    check('a development with a next step shows no target of its own; the line\'s word Active would only repeat Under way, and a month alone would read as the building\'s date: nothing', casa2, 0);
    const amalfi = await p2.evaluate(() => { const li = document.querySelector('.nd-row[data-slug="amalfi"]'); return [li.closest('.nd-group').dataset.group, li.querySelector('.nd-feed').textContent.replace(/\s+/g, ' ').trim().replace(/ · /g, ' ')]; });
    check('a development the workspace has paused is under Paused and no other word is beside it (the pipeline calls it Imminent), with its line\'s age', amalfi, ['paused', 'Not updated since ' + mon(dayOff(-120))]);
    check('the pipeline\'s words are said once, at the top; a line keeps them on hover', await p2.evaluate(() => [(document.body.innerText.match(/pipeline list/gi) || []).length, document.querySelector('.nd-pl .nd-from').title]), [1, 'Pipeline list: Imminent']);
    const dsn = await p2.evaluate(() => {
      const lines = Object.fromEntries([...document.querySelectorAll('.nd-pl')].map(li => [li.dataset.line.slice(-2), li.textContent.replace(/\s+/g, ' ').trim()]));
      const from = document.querySelector('.nd-pl .nd-from'), pipe = document.querySelector('.nd-pipe'), nm = document.querySelector('.nd-pl-name span'), sub = pipe.querySelector('.nd-sub'), sum = document.querySelector('details.nd-group > summary');
      const cs = (e, k) => getComputedStyle(e)[k];
      return { lines, chip: [cs(from, 'boxShadow'), cs(from, 'borderRadius')], pipe: [cs(pipe, 'borderTopStyle'), cs(pipe, 'borderTopWidth'), cs(pipe, 'borderTopColor') === cs(document.querySelector('.nd-sh'), 'borderBottomColor')], name: [cs(nm, 'fontWeight'), cs(nm, 'color') === cs(document.querySelector('.nd-pl-name small'), 'color')], sub: [cs(sub, 'textTransform'), cs(sub, 'fontWeight') === cs(sum, 'fontWeight'), cs(sub, 'fontSize') === cs(sum, 'fontSize')] };
    });
    check('pipeline word: Pause is left out under Paused, where it only repeats the group; a line with no target says so', [/Pause/.test(dsn.lines['03']), /No target given/.test(dsn.lines['03']), /No target given/.test(dsn.lines['10'])], [false, true, true]);
    check('pipeline word: plain muted text, not a chip', dsn.chip, ['none', '0px']);
    check('pipeline-only rows are lighter: a dashed 1px outline in the line colour, the name secondary at weight 400, the heading in sentence case like Paused', [dsn.pipe, dsn.name, dsn.sub], [['dashed', '1px', true], ['400', true], ['none', true, true]]);
    check('"No target given" is muted like "Target passed"', await p2.evaluate(() => [...document.querySelectorAll('.nd-win')].filter(e => /No target given|Target passed/.test(e.textContent)).every(e => e.classList.contains('passed'))), true);
    check('pipeline: a development row keeps its lifeline and its job link', await p2.evaluate(() => [document.querySelectorAll('.nd-row .nd-line, .nd-row .nd-none').length, [...document.querySelectorAll('.nd-row .nd-name a')].every(a => /^\.\.\/job\/\?dev=/.test(a.getAttribute('href')))]), [6, true]);
    const txt = await p2.evaluate(() => document.body.innerText);
    check('pipeline: no gid, no "Asana project", no "DE" or "helper", no check code on the page', /99900000|Asana project|\bDE\b|helper|\bM\d{1,2}\b/.test(txt), false);
    check('pipeline: no stalled note, no failure note when the read is fresh', await p2.evaluate(() => document.querySelectorAll('.nd-stall:not(.nd-fed)').length), 0);
    check('pipeline: search finds a line by name and town', (await (async () => { await p2.fill('#ndQ', 'madeup town'); return p2.evaluate(() => [...document.querySelectorAll('.nd-pl, .nd-row')].map(x => (x.dataset.line || x.dataset.slug).slice(-2))); })()), ['01']);
    await p2.fill('#ndQ', '');
    await p2.click('#ndMkt button[data-v="FL"]');
    check('pipeline: the FL button narrows the lines too', await p2.evaluate(() => [...document.querySelectorAll('.nd-state')].map(x => x.dataset.state)), ['FL']);
    await p2.click('#ndMkt button[data-v=""]');
    await p2.check('#ndArch');
    check('pipeline: Show archived brings the Closed line back, greyed, in its own group', await p2.evaluate(() => [...document.querySelectorAll('[data-state="NJ"] [data-group="archived"] .nd-pl-name span')].map(x => x.textContent)), ['Pipeline Closed']);
    /* 1100px and below: the pipeline's words sit on one line of their own under the name and town */
    for (const w of [1100, 900]) {
      await p2.setViewportSize({ width: w, height: 900 });
      const fd = await p2.evaluate(() => {
        const li = document.querySelector('.nd-row[data-slug="agnes"]'), nm = li.querySelector('.nd-name'), town = nm.querySelector('small'), feed = li.querySelector('.nd-feed'), kids = [...feed.children].filter(c => !c.classList.contains('sr'));
        const t = e => Math.round(e.getBoundingClientRect().top), b = e => e.getBoundingClientRect().bottom, life = li.querySelector('.nd-life');
        return { under: t(feed) >= b(town) - 1, oneLine: new Set(kids.map(t)).size, fullWidth: feed.getBoundingClientRect().width > nm.getBoundingClientRect().width * 0.9, lifeBelow: life.getBoundingClientRect().top >= b(nm) - 1, sideways: document.documentElement.scrollWidth > window.innerWidth };
      });
      check(w + 'px: the pipeline feed sits on one line under the name and town, the lifeline below them, no sideways scroll', fd, { under: true, oneLine: 1, fullWidth: true, lifeBelow: true, sideways: false });
    }
    await p2.setViewportSize({ width: 1280, height: 900 });
    check('pipeline: no page errors', o.errs, []);
    if (process.env.SHOTS) { await p2.uncheck('#ndArch'); await p2.evaluate(() => document.querySelectorAll('details.nd-group').forEach(d => { d.open = true; })); await p2.screenshot({ path: process.env.SHOTS + '/new-dev-board-desktop.png', fullPage: true }); }
    await o.ctx.close();

    o = await open(browser, { pipeline: PIPE.map(r => Object.assign({}, r, { read_at: ISO(-3) })) });
    await o.page.waitForFunction(() => window.__ndOut);
    check('stalled read (newest read over two days old): one muted line with the date, and no line says how fresh it is', await o.page.evaluate(() => [[...document.querySelectorAll('.nd-stall:not(.nd-fed)')].map(x => x.textContent), document.querySelectorAll('.nd-fresh').length, document.querySelectorAll('.nd-pl').length]),
      [['The pipeline list hasn\'t been read since ' + (d => ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][+d.slice(5, 7) - 1] + ' ' + +d.slice(8, 10))(MK.nyDay(Date.parse(ISO(-3))))], 0, 5]);
    await o.ctx.close();
    o = await open(browser, { pipeFail: true });
    await o.page.waitForFunction(() => window.__ndOut);
    check('a failed pipeline read: the developments still draw, with one muted line and no error page', await o.page.evaluate(() => [document.querySelectorAll('.nd-row').length, [...document.querySelectorAll('.nd-stall')].map(x => x.textContent), !!document.querySelector('#couldntLoad')]), [6, ['The pipeline list couldn\'t be read'], false]);
    check('a failed pipeline read: no page errors', o.errs, []);
    await o.ctx.close();
    for (const status of [404, 500]) {
      o = await open(browser, { devsFail: status });
      await o.page.waitForSelector('#ndList [data-reload]', { timeout: 15000 }).catch(() => {});
      check('the developments\' read refused (' + status + '): plain words and a reload, never the database\'s own', await o.page.evaluate(() => [document.getElementById('ndList').textContent, !!document.querySelector('#ndList button[data-reload]')]),
        ['The developments couldn\'t loadNothing is lost. Try again in a moment; if it keeps happening, tell Matt.Reload the page', true]);
      await o.ctx.close();
    }

    /* ---------- a rental building, and a name with its accent ---------- */
    for (const phone of [false, true]) {
      const rent = { id: 'd8', slug: 'rents', label: 'Rent Test', market: 'NJ', status: 'active', version: 1, folder_state: 'linked', facts: { kind: 'multi', units: 49 }, milestones: {}, overview: { units: { total: 49, typed: true, seen: 0, listed: 0, contract: 0, sold: 0, offElliman: 49, left: 49, rental: { rent: 2 } } }, match: { list: [], dismissed: {} } };
      const r = await open(browser, { phone, houses: [], devs: [DEVS[0], Object.assign({}, DEVS[1], { label: 'Le Reve' }), rent], pipeline: [pl('31', { name: 'Le Reve', state: 'FL' })] });
      await r.page.waitForFunction(() => window.__ndOut);
      const said = await r.page.evaluate(() => [document.getElementById('ndHost').textContent, document.getElementById('ndHead').textContent]);
      check('rental building' + (phone ? ', phone' : '') + ': its homes and how many are for rent, never "of 49 left", and none of them in the units left', [said[0].includes('49 homes, 2 for rent'), /of 49|49 left/.test(said.join(' ')), /12 units left across 2 developments, 2 for rent at Rent Test\./.test(said[1])], [true, false, true]);
      check('Le Rêve' + (phone ? ', phone' : '') + ': the accent on its row and on its pipeline line, and the plain spelling nowhere', [(said[0].match(/Le Rêve/g) || []).length >= 2, said.join(' ').includes('Le Reve')], [true, false]);
      if (!phone) await r.page.fill('#ndQ', 'le reve');   // a phone's New Dev has no search box of its own
      if (!phone) check('Le Rêve: typed without the accent, it is found', await r.page.evaluate(() => [...document.querySelectorAll('.nd-row')].filter(x => x.getClientRects().length).map(x => x.dataset.slug)), ['reve']);
      check('no page error', r.errs, []);
      await r.ctx.close();
    }

    {
      const full = { id: 'd8', slug: 'rents', label: 'Rent Test', market: 'NJ', status: 'active', version: 1, folder_state: 'linked', facts: { kind: 'multi', units: 49 }, milestones: {}, overview: { units: { total: 49, typed: true, seen: 0, listed: 0, contract: 0, sold: 0, offElliman: 49, left: 49, rental: { rent: 0 } } }, match: { list: [], dismissed: {} } };
      const r = await open(browser, { houses: [], devs: [full], pipeline: [] });
      await r.page.waitForFunction(() => window.__ndOut);
      check('a rental building with every home rented: its homes, never that its units aren\'t set', await r.page.evaluate(() => { const t = document.getElementById('ndHead').textContent; return [/49 homes at Rent Test/.test(t), /not set/.test(t)]; }), [true, false]);
      await r.ctx.close();
    }

    /* ---------- a development with no town or number of homes of its own takes its pipeline line's; houses not listed yet are not units left ---------- */
    {
      const D = JSON.parse(JSON.stringify(DEVS.filter(d => d.id === 'd3' || d.id === 'd6')));
      D.forEach(d => { d.facts = {}; d.overview = {}; d.facts = d.id === 'd3' ? { kind: 'multi' } : {}; });
      o = await open(browser, { devs: D, houses: [], pipeline: [pl('21', { dev_project_id: 'd3', town: 'Linetown', units: 1 }), pl('22', { dev_project_id: 'd3', town: 'Linetown', units: 1 }), pl('23', { dev_project_id: 'd6', town: null, units: null })] });
      await o.page.waitForFunction(() => window.__ndOut);
      check('no town or homes of its own: its pipeline lines\' say them; with neither, "Units not set"', [await rowOf(o.page, 'agnes'), await rowOf(o.page, 'amalfi')].map(r => [r.town, r.units]), [['Linetown, NJ', '2 homes'], ['NJ', 'Units not set']]);
      check('... and the search finds it by that town', await (async () => { await o.page.fill('#ndQ', 'linetown'); return o.page.evaluate(() => [...document.querySelectorAll('.nd-row')].map(x => x.dataset.slug)); })(), ['agnes']);
      check('... no page errors', o.errs, []);
      await o.ctx.close();
    }

    /* ---------- an NJ or FL agent: their own state's lines only, no owner controls ---------- */
    o = await open(browser, { member: { name: 'Agent', initials: 'AG', role: 'team', market: 'NJ' }, pipeline: PIPE });
    await o.page.waitForFunction(() => window.__ndOut);
    check('agent (NJ): their own state alone, with no state heading', await o.page.evaluate(() => [[...document.querySelectorAll('.nd-state')].map(x => x.dataset.state), document.querySelectorAll('.nd-sh').length]), [['NJ'], 0]);
    check('agent (NJ): a development they may not open (paused, finished) is a name with no link; one under way is a link', await o.page.evaluate(() => [...document.querySelectorAll('.nd-row')].map(li => li.dataset.slug + (li.querySelector('.nd-name a') ? ' link' : li.querySelector('.nd-name b') ? ' name' : '')).sort()), ['agnes link', 'amalfi name', 'south name', 'union link']);
    check('agent (NJ): under way, In the pipeline, and Paused and Finished folded; no archived', await states(o.page), [['NJ', [['active', 'SECTION', 2, null], ['pipeline', 'SECTION', 1, null], ['paused', 'DETAILS', 2, false], ['finished', 'DETAILS', 1, false]]]]);
    check('agent (NJ): the NJ developments and lines, none of another state\'s', await o.page.evaluate(() => [[...document.querySelectorAll('.nd-row')].map(x => x.dataset.slug).sort(), [...document.querySelectorAll('.nd-pl')].map(x => x.dataset.line.slice(-2)).sort()]), [['agnes', 'amalfi', 'south', 'union'], ['01', '03']]);
    check('agent: no Errors, no archived toggle, no lead sentence, no To link, no sync badges', await o.page.evaluate(() => [[...document.querySelectorAll('.nd-err')].map(x => x.textContent).join(''), document.getElementById('ndArchL').hidden, document.getElementById('ndHead').textContent.includes('Leads'), document.getElementById('ndLink').hidden, !!document.querySelector('.nd-sync')]), ['', true, false, true, false]);
    check('agent (NJ): the headline says only the homes left and across how many developments, no overdue clause and no next step', await o.page.evaluate(() => document.getElementById('ndHead').textContent), '1 unit left across 1 development.');
    check('agent: the market buttons only if more than one state', await o.page.evaluate(() => document.getElementById('ndMkt').hidden), true);
    check('agent: no page errors', o.errs, []);
    await o.ctx.close();
    o = await open(browser, { member: { name: 'Agent', initials: 'AG', role: 'team', market: 'FL' }, pipeline: PIPE });
    await o.page.waitForFunction(() => window.__ndOut);
    check('agent (FL): Florida alone', await o.page.evaluate(() => [[...document.querySelectorAll('.nd-state')].map(x => x.dataset.state), [...document.querySelectorAll('.nd-row')].map(x => x.dataset.slug), [...document.querySelectorAll('.nd-pl')].map(x => x.dataset.line.slice(-2))]), [['FL'], ['casa', 'reve'], ['02']]);
    check('agent (FL): the headline is only the homes left', await o.page.evaluate(() => document.getElementById('ndHead').textContent), '12 units left across 2 developments.');
    await o.ctx.close();
    o = await open(browser, { member: { name: 'Agent', initials: 'AG', role: 'team', markets: ['NJ', 'FL'] }, pipeline: PIPE });
    await o.page.waitForFunction(() => window.__ndOut);
    check('agent in both: both states, each with its heading, the market buttons only for the two', await o.page.evaluate(() => [[...document.querySelectorAll('.nd-sh h2')].map(x => x.textContent), [...document.querySelectorAll('#ndMkt button')].map(b => b.textContent)]), [['New Jersey', 'Florida'], ['Both', 'NJ', 'FL']]);
    await o.ctx.close();
    o = await open(browser, { member: { name: 'Agent', initials: 'AG', role: 'team', market: 'NJ' } });
    await o.page.waitForFunction(() => window.__ndOut);
    check('agent: no errors, nothing drawn it shouldn\'t, with no pipeline rows yet', [await o.page.evaluate(() => [...document.querySelectorAll('.nd-err')].map(x => x.textContent).join('')), await o.page.evaluate(() => document.getElementById('ndArchL').hidden), o.errs], ['', true, []]);
    await o.ctx.close();

    /* ---------- photos ---------- */
    const COVER = 'https://www.elliman.com/x.jpg';
    o = await open(browser, { houses: HOUSES.concat([{ id: 'p1', slug: 'casa-a', stage: 'In contract', dev_project_id: 'd1', cover: COVER + '?1' }, { id: 'p2', slug: 'casa-b', stage: 'Live', dev_project_id: 'd1', cover: COVER + '?2' }]) });
    await o.page.waitForFunction(() => window.__ndOut);
    check('photos: every row has a picture or a tile; a development shows the photo of a home that is for sale before one in contract', await o.page.evaluate(c => { const im = [...document.querySelectorAll('.nd-row .pic img')]; return [[...document.querySelectorAll('.nd-row')].every(r => !!r.querySelector(':scope > .pic')), im.map(x => x.closest('.nd-row').dataset.slug), im[0].getAttribute('src').endsWith(GVC_PHOTO.file(c, 240))]; }, COVER + '?2'), [true, ['casa'], true]);
    await o.ctx.close();

    /* ---------- phone ---------- */
    o = await open(browser, { phone: true, pipeline: PIPE });
    await o.page.waitForFunction(() => window.__ndOut);
    const list = page => page.evaluate(() => {
      const vis = e => !!e && e.getClientRects().length > 0, rows = [...document.querySelectorAll('.nd .rs')];
      return {
        tabs: [...document.querySelectorAll('#ndTabs button')].map(b => b.textContent + (b.getAttribute('aria-pressed') === 'true' ? '*' : '')),
        slugs: [...document.querySelectorAll('.nd .rss > li')].map(x => x.dataset.slug), lines: [...document.querySelectorAll('.nd-lns .nd-ln')].map(x => x.dataset.line.slice(-2)),
        folds: [...document.querySelectorAll('.nd-fold > summary')].map(x => x.textContent), hidden: ['#ndHead', '#ndQ', '#ndMkt', '#ndArch'].map(s => vis(document.querySelector(s))),
        pics: rows.every(r => r.querySelector('.pic')), wide: document.documentElement.scrollWidth > innerWidth,
        late: [...document.querySelectorAll('.nd .pj-d.late')].map(x => x.textContent)
      };
    });
    const ph = await list(o.page), units = await o.page.evaluate(() => document.querySelector('.nd [data-slug="casa"] .rs-b').textContent);
    check('phone: one list at a time, Under way first, the rest folded at the foot', [ph.tabs[0].replace(/ \d+\*$/, '*'), ph.tabs[1].replace(/ \d+$/, ''), ph.folds.map(x => x.replace(/ \d+$/, ''))], ['Under way*', 'Pipeline', ['Paused', 'Finished', 'Archived']]);
    check('phone: the count on the chip is the rows drawn', +ph.tabs[0].match(/\d+/)[0], ph.slugs.length);
    check('phone: the headline, the board\'s own search and filters step aside', ph.hidden, [false, false, false, false]);
    check('phone: every row has its photo or its tile, its phase and what is left', [ph.pics, /selling/.test(units), /left/.test(units)], [true, true, true]);
    check('phone: a row says its completion, and the pipeline\'s own word for it', [/Completion Q4 2027/.test(units), await o.page.evaluate(() => [...document.querySelectorAll('.nd .rs small')].some(x => /date has passed/.test(x.textContent)) || !document.querySelector('.nd [data-slug="fair"]')), await o.page.evaluate(() => { const w = [...document.querySelectorAll('.nd .rss .rs small')].map(x => x.textContent); return w.some(x => x === 'Active') ; })], [true, true, false]);
    check('phone: late first, said in words', [ph.late.length > 0, ph.late.every(x => /, overdue since [A-Z][a-z]{2} \d+/.test(x)), await o.page.evaluate(() => !!document.querySelector('.nd .rss > li:first-child .pj-d.late'))], [true, true, true]);
    if (process.env.SHOTS) await o.page.screenshot({ path: process.env.SHOTS + '/new-dev-board-phone.png', fullPage: true });
    check('phone: no sideways scroll', ph.wide, false);
    await o.page.click('#ndTabs button[data-v="pipe"]');
    const pp = await list(o.page);
    check('phone: Pipeline is the unlinked lines alone, never a gone one', [pp.slugs, pp.lines.slice().sort(), +pp.tabs[1].match(/\d+/)[0]], [[], ['01', '02', '09', '10'], 4]);
    check('phone: a pipeline line says its section, and its date in words', await o.page.evaluate(() => { const l = document.querySelector('.nd-ln[data-line$="02"]'); return [/DD\/Approvals/.test(l.textContent), l.querySelector('em').textContent]; }), [true, 'Target passed']);
    check('phone: the chip pressed keeps the focus', await o.page.evaluate(() => document.activeElement.dataset.v), 'pipe');
    await o.page.selectOption('#ndPick', 'FL');
    check('phone: one market at a time', [(await list(o.page)).lines, await o.page.evaluate(() => document.getElementById('ndNow').textContent)], [['02'], 'Florida']);
    await o.page.setViewportSize({ width: 1280, height: 900 });
    await o.page.waitForSelector('.nd-row');
    for (const w of [721, 900, 1100, 1101, 1201, 1279, 1280, 1311, 1312, 1440]) {
      await o.page.setViewportSize({ width: w, height: 900 });
      check('a computer ' + w + ' wide: no row runs past its card', await o.page.evaluate(() => [...document.querySelectorAll('.nd-row')].filter(r => r.scrollWidth > r.clientWidth + 1).length), 0);
    }
    await o.page.setViewportSize({ width: 1280, height: 900 });
    check('wider again: the board comes back with the market kept', await o.page.evaluate(() => [document.querySelectorAll('.nd-row').length > 0, document.querySelectorAll('.rs').length, document.querySelector('#ndMkt [aria-pressed="true"]').textContent]), [true, 0, 'FL']);
    check('no page errors (phone)', o.errs, []);
    await o.ctx.close();
    /* ---------- a home shows once (D169): folded in TJ New Dev, taken out once every home is a listing ---------- */
    {
      const dv = (id, slug, label, over) => Object.assign({ id, slug, label, market: 'NJ', status: 'active', version: 1, folder_state: 'linked', facts: { kind: 'sfh' }, milestones: { landClosed: done() }, overview: {}, match: { list: [], dismissed: {} } }, over);
      const hm = (id, dev, unit, stage, over) => Object.assign({ id, slug: id, label: id + ' name', kind: 'sale', side: 'list', market: 'NJ', stage, dev_project_id: dev, unit, asana_gid: '5' + id.replace(/\D/g, ''), asana_section: '🏗️TJ New Dev', agent_ids: null, est: null, match: { list: [], dismissed: {} } }, over);
      const err = { list: [{ code: 'M6', key: 'M6', text: 'No folder.', values: {} }], dismissed: {} };
      const homesDevs = [dv('u', '304-union-ln', '304 Union Ln', { house_listing_id: 'u1' }), dv('b', '619-bradley', '619 Bradley', { house_listing_id: 'b1' }), dv('o', '405-old-bridge-rd', '405 Old Bridge Rd'), dv('n', '610-agnes', '610 Agnes')];
      const houses = [hm('u1', 'u', null, 'Prep', { match: err, est: { on: dayOff(-40) } }), hm('u2', 'u', 'House 2', 'Prep', { match: err, est: { on: dayOff(45) } }), hm('b1', 'b', null, 'Live', { label: '619 Bradley Ave', match: err }),
        hm('o1', 'o', '1', 'Sold'), hm('o2', 'o', 'House 2', 'Live'), hm('n1', 'n', null, 'Prep', { est: { on: dayOff(45) } })];
      const pipeline = [pl('21', { dev_project_id: 'u', lot: '1', window_start: dayOff(-90), window_end: dayOff(-60) }), pl('22', { dev_project_id: 'b', name: 'Pipeline Brad' }), pl('23', { name: 'Pipeline Zulu' }), pl('24', { name: 'Pipeline Shut', section: 'Pause' })];
      const listedOf = page => page.evaluate(() => [...document.querySelectorAll('.nd-listed')].map(p => [p.textContent.replace(/\s+/g, ' ').trim(), [...p.querySelectorAll('a')].map(a => a.getAttribute('href'))]));
      const slugs = page => page.evaluate(() => [...document.querySelectorAll('.nd-row')].map(r => r.dataset.slug));
      const at = async x => { const o = await open(browser, Object.assign({ devs: homesDevs, houses, pipeline }, x)); await o.page.waitForFunction(() => window.__ndOut); return o; };
      let h = await at({});
      check('homes: a development whose homes are all listings is not drawn; the others are', (await slugs(h.page)).sort(), ['304-union-ln', '610-agnes']);
      check('homes: it is named after its state\'s rows, each by the home still to sell', await listedOf(h.page), [['Now a listing: 619 Bradley Ave, o2 name', ['../job/?listing=b1', '../job/?listing=o2']]]);
      check('homes: it is in no count, and its pipeline line is not drawn', await h.page.evaluate(() => [document.querySelector('.nd-sc').textContent, document.getElementById('ndFoot').textContent, /Pipeline Brad/.test(document.body.textContent)]), ['2 under way, 1 in the pipeline', '2 developments', false]);
      check('homes: Errors count the folded homes\' lines only', (await rowOf(h.page, '304-union-ln')).err, '2 to fix');
      check('homes: a passed target gives way to a folded home\'s date ahead, with a pipeline line or none', await h.page.evaluate(() => ['304-union-ln', '610-agnes'].map(s => (document.querySelector('.nd-row[data-slug="' + s + '"] .nd-win') || {}).textContent)), ['aiming ' + mon(dayOff(45)), 'aiming ' + mon(dayOff(45))]);
      check('homes: which pipeline lines are a listing\'s own task is one read, of the task number only', h.reads.map(decodeURIComponent).filter(r => /^properties/.test(r) && /asana_gid=in/.test(r)).map(r => /^properties\?select=asana_gid&asana_gid=in\.\([\w,]+\)$/.test(r)), [true]);
      check('homes: one read for the homes, of the developments named in HOMES and their house listings', h.reads.filter(r => /^properties/.test(r) && !/cover:|select=asana_gid&/.test(decodeURIComponent(r))).map(r => [/or=\(dev_project_id\.in\.\(u,b,o,n\),id\.in\.\(u1,b1\)\)/.test(decodeURIComponent(r)), /asana_section/.test(decodeURIComponent(r)), /core,|price/.test(r)]), [[true, true, false]]);
      check('homes: a two-house lot names its houses, each a link, big enough to tap; the count is not said twice', await h.page.evaluate(() => { const u = document.querySelector('.nd-row[data-slug="304-union-ln"] .nd-units'); return [[...u.querySelectorAll('a')].map(a => [a.textContent, a.getAttribute('href')]), [...u.querySelectorAll('a')].every(a => a.getBoundingClientRect().height >= 44), /homes/.test(u.textContent)]; }),
        [[['House 1', '../job/?dev=304-union-ln'], ['House 2', '../job/?listing=u2']], true, false]);
      check('homes: "Now a listing" follows the developments under way, before the pipeline, at 14px', await h.page.evaluate(() => [[...document.querySelector('.nd-state').children].map(e => e.dataset.group || e.className), getComputedStyle(document.querySelector('.nd-listed')).fontSize]), [['nd-sh', 'active', 'nd-listed', 'pipeline', 'paused'], '14px']);
      check('homes: no page errors', h.errs, []);
      await h.page.fill('#ndQ', 'bradley'); 
      check('homes: the search finds the listed one too', [await slugs(h.page), (await listedOf(h.page)).map(x => x[0])], [[], ['Now a listing: 619 Bradley Ave']]);
      await h.ctx.close();
      h = await at({ houses: houses.map(x => x.id === 'b1' || x.id === 'o2' ? Object.assign({}, x, { stage: 'Sold' }) : x) });
      check('homes: every home sold reads Sold', (await listedOf(h.page)).map(x => x[0]), ['Sold: 405 Old Bridge Rd, 619 Bradley Ave']);
      await h.ctx.close();
      h = await at({ member: { name: 'Marli Silver', initials: 'MS', role: 'team', markets: ['NJ'] } });
      check('homes: an agent, who lists no sold home, keeps that development; a listed one still moves', [(await slugs(h.page)).sort(), (await listedOf(h.page)).map(x => x[0])], [['304-union-ln', '405-old-bridge-rd', '610-agnes'], ['Now a listing: 619 Bradley Ave']]);
      await h.ctx.close();
      h = await at({ member: { name: 'Marli Silver', initials: 'MS', role: 'team', markets: ['NJ'] }, houses: houses.map(x => x.id === 'b1' || x.id === 'o2' ? Object.assign({}, x, { stage: 'Sold' }) : x) });
      check('homes: an agent, once every home is sold: it is off their board, not drawn as still being built', [(await slugs(h.page)).sort(), (await listedOf(h.page)).map(x => x[0]), h.errs], [['304-union-ln', '610-agnes'], [], []]);
      await h.ctx.close();
      h = await at({ member: { name: 'Ayuen Gai', initials: 'AG', role: 'ops', markets: ['NYC'] } });
      check('homes: an ops manager elsewhere sees the same as the owner', [(await slugs(h.page)).sort(), (await listedOf(h.page)).length], [['304-union-ln', '610-agnes'], 1]);
      await h.ctx.close();
      h = await at({ homesFail: true });
      check('homes: their read failing takes no development out, and the page says so (P2-11)', [(await slugs(h.page)).length, await listedOf(h.page), await h.page.$eval('#ndHost .nd-stall', e => e.textContent), h.errs], [4, [], 'The listings couldn\'t be read, so some homes and their links may be missing', []]);
      await h.ctx.close();
      /* a link to one pipeline line */
      const here = page => page.evaluate(() => { const a = document.activeElement, r = a.getBoundingClientRect(); return [a.id.slice(-2), r.top >= 0 && r.bottom <= innerHeight, !a.closest('details') || a.closest('details').open]; });
      for (const [n, phone] of [['23', false], ['24', false], ['23', true]]) {
        h = await at({ hash: '#line-99900000000000' + n, phone });
        check('a link to a pipeline line opens its group, scrolls to it and focuses it (' + n + (phone ? ', phone' : '') + ')', await here(h.page), [n, true, true]);
        if (phone && process.env.SHOTS) await h.page.screenshot({ path: process.env.SHOTS + '/new-dev-listed-phone.png', fullPage: true });
        if (phone) { await h.page.click('#ndTabs [data-v="under"]'); await h.page.waitForSelector('.nd .rss'); }
        if (phone) check('homes: a two-home lot\'s houses open from the phone\'s list, beside the row and not inside its link', await h.page.evaluate(() => { const l = [...document.querySelectorAll('.nd .rss li > .nd-lot a')]; return [l.length > 0, l.filter(a => !/job\/\?(listing|dev)=./.test(a.getAttribute('href')) || a.getBoundingClientRect().height < 43.5).map(a => a.outerHTML + a.getBoundingClientRect().height), document.querySelectorAll('.nd .rs .nd-lot').length]; }), [true, [], 0]);
        if (phone) check('homes: nothing scrolls sideways on a phone, and the foot link is tall enough to tap', await h.page.evaluate(() => [document.documentElement.scrollWidth <= innerWidth, [...document.querySelectorAll('.nd-listed a')].every(a => a.getBoundingClientRect().height >= 44)]), [true, true]);
        await h.ctx.close();
      }
      h = await at({});
      await h.page.fill('#ndQ', 'union');
      await h.page.evaluate(() => { location.hash = '#line-9990000000000024'; });
      await h.page.waitForTimeout(100);
      check('the same link pressed on the board itself: the search that hid the line is cleared', [await here(h.page), await h.page.inputValue('#ndQ')], [['24', true, true], '']);
      await h.ctx.close();
    }

  } finally {
    await browser.close();
  }
  if (failures.length) { console.error('FAIL ' + failures.length + '\n  ' + failures.join('\n  ')); process.exit(1); }
  console.log('ok ' + pass + ' checks');
})().catch(e => { console.error(e); process.exit(1); });
