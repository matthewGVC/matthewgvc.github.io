/* ============================================================
   The New Dev board (assets/js/new-dev-board.js, assets/css/new-dev.css), in its fixture page.

     BASE=http://localhost:8096 node scripts/test-new-dev-board.js   (python -m http.server 8096 from the repo)

   Fakes the session and the database as the workspace tests do, then checks: the groups and counts, the six
   segments, Selling held open while units are left, a finished development as Done, "Not tracked yet", the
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

const NOW = Date.now();
const dayOff = n => new Date(NOW + n * 864e5).toISOString().slice(0, 10);
const done = on => ({ done: true, on: on || '2026-03-01', source: 'Asana', auto: true, evidence: 'g' });

const DEVS = [
  // Casa-like: Florida, 8 townhomes, 4 on Elliman, an overdue work item; selling while the build is 8 of 25
  { id: 'd1', slug: 'casa', label: 'Casa Test', market: 'FL', status: 'active', version: 1, folder_state: 'linked',
    facts: { kind: 'multi', units: 8, completion: 'Q4 2027', town: 'Delray Beach' },
    milestones: { agreement: done(), renders: done(), finishes: done(), floorplans: done(), branding: done(), listingAgreement: done(),
      websiteLive: done(), showingAssets: done(), listedUnits: done() },
    overview: { units: { total: 8, seen: 4, listed: 4, contract: 0, sold: 0, offElliman: 4, left: 8 }, open: [{ label: 'Pour the slab', on: dayOff(-3) }, { label: 'Frame', on: dayOff(20) }] },
    next_milestone: { construction: { done: 8, total: 25 } }, match: { list: [], dismissed: {} } },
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
  { id: 'd6', slug: 'amalfi', label: 'Amalfi Test', market: 'NJ', status: 'dormant', version: 1, folder_state: 'linked', facts: {}, milestones: {}, overview: {} },
  { id: 'd7', slug: 'westwood', label: 'Westwood Test', market: 'NJ', status: 'active', archived_at: '2026-06-01T00:00:00Z', version: 1, folder_state: 'linked', facts: {}, milestones: {}, overview: {} }
];
const HOUSES = [{ id: 'h1', match: { list: [{ code: 'M3', key: 'M3:h', text: 'Price differs from Elliman.', values: { p: 1 } }, { code: 'M8', key: 'M8:h', text: 'Showsheet missing.', values: { q: 1 } },
  { code: 'M9', key: 'M9:h', text: 'Dismissed line.', values: { z: 1 } }], dismissed: { 'M9:h': { values: { z: 1 } } } } }];

async function open(browser, opts) {
  const ctx = await browser.newContext(opts.phone ? { viewport: { width: 375, height: 800 } } : { viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  const errs = [], reads = [];
  page.on('pageerror', e => errs.push(String(e)));
  await page.addInitScript(() => localStorage.setItem('gvc.props.session', JSON.stringify({ access_token: 't', refresh_token: 'r', expires_at: Date.now() + 1e8 })));
  let release;
  const gate = new Promise(r => { release = r; });
  await page.route('**/rest/v1/**', async r => {
    const u = new URL(r.request().url()), table = u.pathname.split('/').pop();
    reads.push(table + u.search);
    const body = x => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(x) });
    if (table === 'members') return body([opts.member || { name: 'Matt Bloomfield', initials: 'MB', role: 'owner' }]);
    if (table === 'dev_projects') { if (opts.hold) await gate; return body(DEVS); }
    if (table === 'properties') return body(HOUSES);
    // stage 11d: the lead counts' state and places (opts.leads = { state, places, fail }); none unless a test gives them
    if (table === 'lead_state' || table === 'lead_door_names') {
      if (opts.leads && opts.leads.fail) return r.fulfill({ status: 500, contentType: 'application/json', body: '{"message":"down"}' });
      return body(table === 'lead_state' ? (opts.leads && opts.leads.state ? [opts.leads.state] : []) : (opts.leads && opts.leads.places) || []);
    }
    return body([]);
  });
  await page.route('**/auth/v1/user', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'u1', email: 'x@example.com' }) }));
  await page.goto(BASE + '/scripts/fixtures/new-dev-board.html');
  await page.evaluate(() => { window.__nd = GVC_NEWDEV.mount(document.getElementById('ndHost')).then(r => (window.__ndOut = r)); });
  return { page, ctx, errs, reads, release };
}

const rowOf = (page, slug) => page.evaluate(s => {
  const li = document.querySelector('.nd-row[data-slug="' + s + '"]');
  if (!li) return null;
  return {
    group: li.closest('.nd-group').dataset.group,
    segs: [...li.querySelectorAll('.nd-seg')].map(x => x.className.replace('nd-seg ', '')),
    none: !!li.querySelector('.nd-none'),
    step: (li.querySelector('.nd-step') || {}).textContent || null,
    build: (li.querySelector('.nd-build') || {}).textContent || null,
    units: li.querySelector('.nd-units').textContent,
    err: li.querySelector('.nd-err').textContent,
    town: (li.querySelector('.nd-name small') || {}).textContent || null,
    now: li.querySelector('.nd-now').textContent
  };
}, slug);

(async () => {
  const browser = await chromium.launch();
  try {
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

    check('groups: active open, the others folded with counts', await p.evaluate(() => [...document.querySelectorAll('.nd-group')].map(g => [g.dataset.group, g.tagName, g.querySelectorAll('.nd-row').length, g.open === undefined ? null : g.open])),
      [['active', 'SECTION', 4, null], ['dormant', 'DETAILS', 1, false], ['finished', 'DETAILS', 1, false]]);
    check('archived left out', await rowOf(p, 'westwood'), null);
    check('footer counts the shown developments', await p.evaluate(() => document.getElementById('ndFoot').textContent), '6 developments');
    check('order: overdue first, then by next date, then by name', await p.evaluate(() => [...document.querySelectorAll('[data-group="active"] .nd-row')].map(x => x.dataset.slug)), ['casa', 'reve', 'union', 'agnes']);

    const casa = await rowOf(p, 'casa');
    check('Casa: Land, Design, Launch done; Selling current', casa.segs, ['done', 'done', 'done', 'progress cur', 'not', 'not']);
    check('Casa: the next step sits on Selling, overdue', casa.step, 'Pour the slab · ' + new Date(dayOff(-3) + 'T12:00:00').getDate() + ' ' + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][new Date(dayOff(-3) + 'T12:00:00').getMonth()] + ', overdue');
    check('Casa: Build shows the construction count', casa.build, '8 of 25');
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
    check('one house: Errors count takes in its house\'s live lines', agnes.err, '3 errors');

    const union = await rowOf(p, 'union');
    check('no milestones: Not tracked yet, no bars', [union.none, union.segs.length], [true, 0]);
    check('no units: says so', union.units, 'Units not set');

    const south = await rowOf(p, 'south');
    check('308 South: finished, and Done', [south.group, south.segs[5], south.now.split(' · ')[0]], ['finished', 'done', 'Done']);

    check('the Active list is open and visible (a titled card would fold, and this one never does)', await p.evaluate(() => { const g = document.querySelector('.nd-group[data-group="active"]'); return [g.classList.contains('cz-shut'), g.getBoundingClientRect().height > 100]; }), [false, true]);
    check('headline', await p.evaluate(() => document.getElementById('ndHead').textContent),
      'Overdue work at 1 development. 13 units left across 3 developments. Next: Frame at Casa Test, ' + (d => d.getDate() + ' ' + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()])(new Date(dayOff(20) + 'T12:00:00')) + '.');
    check('To link: only active developments ask', await p.evaluate(() => [...document.querySelectorAll('#ndLinkL li')].map(x => x.textContent)), ['Reve TestLink the Drive folder']);
    check('market buttons for the owner', await p.evaluate(() => [...document.querySelectorAll('#ndMkt button')].map(b => b.textContent)), ['All', 'NYC', 'NJ', 'FL']);
    await p.click('#ndMkt button[data-v="FL"]');
    check('FL button narrows the list', await p.evaluate(() => [...document.querySelectorAll('.nd-row')].map(x => x.dataset.slug)), ['casa', 'reve']);
    await p.click('#ndMkt button[data-v=""]');
    await p.fill('#ndQ', 'fair haven');
    check('search by town', await p.evaluate(() => [...document.querySelectorAll('.nd-row')].map(x => x.dataset.slug)), ['agnes']);
    await p.fill('#ndQ', '');
    await p.check('#ndArch');
    check('Show archived brings it back, in its own group', (await rowOf(p, 'westwood') || {}).group, 'archived');
    check('the reads: the columns, then the house by id', o.reads.filter(r => /dev_projects|properties/.test(r)).map(r => r.split('?')[0]), ['dev_projects', 'properties']);
    check('house read is filtered by id', o.reads.some(r => /^properties\?select=id%2Cmatch&id=in\.%28h1%29|^properties\?select=id,match&id=in\.\(h1\)/.test(r)), true);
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
    check('ops: every development listed', await o.page.evaluate(() => document.querySelectorAll('.nd-row').length), 6);
    check('ops: sees Errors on developments', (await rowOf(o.page, 'agnes')).err, '3 errors');
    check('ops: no sync badges', await o.page.evaluate(() => !!document.querySelector('.nd-sync')), false);
    await o.ctx.close();
    o = await open(browser, { member: { name: 'Ops NY', initials: 'ON', role: 'ops', markets: ['NYC'] } });
    await o.page.waitForFunction(() => window.__ndOut);
    check('one-state ops: no market buttons, still every development', await o.page.evaluate(() => [document.getElementById('ndMkt').hidden, document.querySelectorAll('.nd-row').length]), [true, 6]);
    check('one-state ops: no archived toggle hidden for ops', await o.page.evaluate(() => document.getElementById('ndArchL').hidden), false);
    await o.ctx.close();

    /* ---------- an agent: refused the page in phase B; the board lists nothing it shouldn't ---------- */
    o = await open(browser, { member: { name: 'Agent', initials: 'AG', role: 'team', market: 'NJ' } });
    await o.page.waitForFunction(() => window.__ndOut);
    check('agent: no Errors shown', await o.page.evaluate(() => [...document.querySelectorAll('.nd-err')].map(x => x.textContent).join('')), '');
    check('agent: no archived toggle', await o.page.evaluate(() => document.getElementById('ndArchL').hidden), true);
    await o.ctx.close();

    /* ---------- phone ---------- */
    o = await open(browser, { phone: true });
    await o.page.waitForFunction(() => window.__ndOut);
    const ph = await o.page.evaluate(() => {
      const li = document.querySelector('.nd-row[data-slug="casa"]'), seg = li.querySelector('.nd-seg i');
      return {
        dots: [seg.getBoundingClientRect().width, seg.getBoundingClientRect().height],
        labels: getComputedStyle(li.querySelector('.nd-seg b')).display,
        now: getComputedStyle(li.querySelector('.nd-now')).display,
        nowText: li.querySelector('.nd-now').textContent.split(' · ')[0],
        sideways: document.documentElement.scrollWidth > window.innerWidth
      };
    });
    check('phone: six dots', ph.dots, [10, 10]);
    check('phone: phase names hidden, current phase written out', [ph.labels, ph.now, ph.nowText], ['none', 'block', 'Selling']);
    check('phone: no sideways scroll', ph.sideways, false);
    check('no page errors (phone)', o.errs, []);
    await o.ctx.close();
  } finally {
    await browser.close();
  }
  if (failures.length) { console.error('FAIL ' + failures.length + '\n  ' + failures.join('\n  ')); process.exit(1); }
  console.log('ok ' + pass + ' checks');
})().catch(e => { console.error(e); process.exit(1); });
