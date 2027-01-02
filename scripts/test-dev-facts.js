/* ============================================================
   A development's Facts card (assets/js/job-page/dev-facts.js), in the New Dev fixture page.

     BASE=http://localhost:8096 node scripts/test-dev-facts.js   (python -m http.server 8096 --bind localhost from the repo)

   Pure checks of the out-of-date rule, then the card: where each fact came from, the out-of-date note,
   diligence on one line, edit controls for the owner only, a hidden card where the page is slim, saving a
   fact and the status through save_job, a version conflict retried once, and the skeleton while loading.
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

const ROW = {
  id: 'd1', slug: 'casa', label: 'Casa Test', market: 'FL', status: 'active', version: 4,
  facts: { kind: 'multi', homes: 2, pipeline: [{ gid: 'g1', lot: '1' }], units: 8, completion: 'Q4 2027', town: 'Delray Beach', developer: 'Sample Developer', website: 'https://www.example.com/',
    checkedOn: '2026-11-20', sources: { units: { from: 'Fact sheet', url: 'https://docs.google.com/x', on: '2026-11-20' }, town: { from: 'Fact sheet' }, developer: { from: 'Matt', on: '2026-12-01' } } }
};
const HOUSE = { id: 'd3', slug: 'agnes', label: '610 Test Ave', market: 'NJ', status: 'active', version: 2,
  facts: { kind: 'sfh', town: 'Fair Haven', diligence: ['Survey', 'Geotech', 'Environmental'], completion: 'Q1 2026', checkedOn: '2026-12-01' } };

async function open(browser, opts) {
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 900 } });
  const page = await ctx.newPage();
  const errs = [], saves = [];
  page.on('pageerror', e => errs.push(String(e)));
  await page.addInitScript(() => localStorage.setItem('gvc.props.session', JSON.stringify({ access_token: 't', refresh_token: 'r', expires_at: Date.now() + 1e8 })));
  // the last route added answers first: the catch-all goes in before save_job
  await page.route('**/rest/v1/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
  let conflicts = opts.conflicts || 0;
  await page.route('**/rest/v1/rpc/save_job', r => {
    const b = JSON.parse(r.request().postData());
    saves.push(b);
    if (conflicts > 0) { conflicts--; return r.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ code: 'P0001', message: 'conflict' }) }); }
    return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([Object.assign({}, b, { version: b.p_version + 1 })]) });
  });
  const facts = [];
  await page.route('**/rest/v1/rpc/save_dev_fact', r => {
    if (opts.cut) return r.abort();   // no internet: a made-up answer would come back all the same
    const b = JSON.parse(r.request().postData()), m = (opts.factSays || [])[facts.length]; facts.push(b);
    if (m === 'offline') return r.abort();
    if (m === 'silent') return;   // never answered
    return r.fulfill({ status: +m || (m ? 400 : 200), contentType: 'application/json', body: JSON.stringify(m ? { code: 'P0001', message: +m ? 'JWT expired' : m } : { id: b.p_id }) });
  });
  const links = [], asked = [];
  await page.route('**/rest/v1/rpc/link_dev_project', r => {
    if (opts.cut) return r.abort();
    links.push(JSON.parse(r.request().postData()));
    const m = (opts.linkSays || [])[links.length - 1];
    if (m === 'dropped') return r.abort();
    return r.fulfill({ status: m ? 400 : 200, contentType: 'application/json', body: JSON.stringify(m ? { code: 'P0001', message: m } : { id: 'd1' }) });
  });
  await page.goto(BASE + '/scripts/fixtures/new-dev-board.html');
  await page.exposeFunction('__asked', (m, p, b) => { asked.push([m, p, b]); return opts.app === undefined ? { ok: true, name: '🚧 610 Test Ave' } : opts.app; });
  await page.evaluate(() => { window.GVC_SHELL = { helper: (m, p, b) => window.__asked(m, p, b).then(x => { if (x === null) throw new Error('not running'); return x; }) }; });
  await page.evaluate(o => {
    window.__reloads = 0;
    window.__row = o.row;
    GVC_JP.reload = () => { window.__reloads++; window.__row = Object.assign({}, window.__row, o.after || {}, { version: window.__row.version + 1 }); return Promise.resolve(); };
    window.__ctx = { me: o.who, row: o.row, canEdit: o.canEdit, see: o.who ? GVC_SEES.of(o.who, { roster: [] }) : undefined, slim: o.slim, shared: o.shared, loading: o.loading, W: GVC_WS, esc: s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]),
      currentRow: () => window.__row };
    const h = document.getElementById('devFactsHost');
    h.innerHTML = GVC_JP.devFacts.html(window.__ctx);
    GVC_JP.devFacts.wire(h, window.__ctx);
  }, opts);
  return { page, ctx, errs, facts, saves, links, asked };
}
const facts = page => page.evaluate(() => [...document.querySelectorAll('#dfList li')].map(li => [li.dataset.fact, (li.querySelector('.df-v') || {}).innerText || '']));

(async () => {
  const browser = await chromium.launch();
  try {
    /* ---------- the out-of-date rule (pure) ---------- */
    let o = await open(browser, { row: ROW, canEdit: false });
    const p = o.page;
    check('completion ends', await p.evaluate(() => ['Q4 2027', 'Q1 2026', '2027', 'Spring 2027', '2026-06-30', 'soon'].map(GVC_JP.devFacts.completionEnd)),
      ['2027-12-31', '2026-03-31', '2027-12-31', '2027-06-20', '2026-06-30', null]);
    check('stale: completion passed', await p.evaluate(() => GVC_JP.devFacts.stale({ completion: 'Q1 2026', checkedOn: '2026-12-01' }, '2026-12-14')), 'The completion date has passed, so these facts may be out of date.');
    check('stale: checked over 90 days ago', await p.evaluate(() => GVC_JP.devFacts.stale({ completion: 'Q4 2027', checkedOn: '2026-08-01' }, '2026-12-14')), 'Last checked over 90 days ago, so these facts may be out of date.');
    check('stale: fresh', await p.evaluate(() => GVC_JP.devFacts.stale({ completion: 'Q4 2027', checkedOn: '2026-11-20' }, '2026-12-14')), '');

    /* ---------- a reader: values with their sources, no controls ---------- */
    const fl = await facts(p);
    check('reader: only the facts that are set', fl.map(x => x[0]), ['town', 'units', 'completion', 'developer', 'website']);
    check('reader: source per fact', fl.filter(x => x[0] === 'units')[0][1], '8\nFrom the fact sheet, checked Nov 20');
    check('reader: fact sheet with no day takes checkedOn', fl.filter(x => x[0] === 'town')[0][1], 'Delray Beach\nFrom the fact sheet, checked Nov 20');
    check('reader: Matt\'s own', fl.filter(x => x[0] === 'developer')[0][1], 'Sample Developer\nSet by Matt on Dec 1');
    check('reader: website as a short link', await p.evaluate(() => { const a = document.querySelector('[data-fact="website"] a'); return [a.textContent, a.getAttribute('href'), a.target]; }), ['example.com', 'https://www.example.com/', '_blank']);
    check('reader: no controls', await p.evaluate(() => [document.querySelectorAll('[data-edit]').length, !!document.getElementById('dfStatus')]), [0, false]);
    check('reader: status as a chip', await p.evaluate(() => document.querySelector('#devFactsCard .chip').textContent), 'Active');
    check('reader: no out-of-date note when fresh', await p.evaluate(() => !!document.getElementById('dfStale')), false);
    check('no price anywhere', await p.evaluate(() => /\$|price/i.test(document.getElementById('devFactsHost').innerText)), false);
    await o.ctx.close();

    /* ---------- an NJ house: diligence, South Street line, out of date ---------- */
    o = await open(browser, { row: HOUSE, canEdit: false });
    check('house: diligence on one line', await o.page.evaluate(() => document.getElementById('dfDil').innerText.replace(/\s+/g, ' ')), 'Diligence Survey, Geotech, Environmental');
    check('house: from the South Street folders', await o.page.evaluate(() => document.querySelector('#devFactsCard .card-h p').textContent), 'From the South Street folders.');
    check('house: completion passed, note shown', await o.page.evaluate(() => document.getElementById('dfStale').textContent), 'The completion date has passed, so these facts may be out of date.');
    await o.ctx.close();

    /* ---------- an agent (slim) reads it; the shared sign-in has none ---------- */
    o = await open(browser, { row: ROW, canEdit: false, slim: true });
    check('an agent: the facts that are set, the website a link, no source lines, no edits, no status', await o.page.evaluate(() => { const c = document.getElementById('devFactsCard'); return [[...c.querySelectorAll('[data-fact]')].map(x => x.dataset.fact).filter(k => k === 'developer' || k === 'website'), c.querySelector('[data-fact="website"] a').href, c.querySelectorAll('small, button, .chip, .df-dil').length, /Not set/.test(c.textContent)]; }), [['developer', 'website'], 'https://www.example.com/', 0, false]);
    await o.ctx.close();
    o = await open(browser, { row: ROW, canEdit: false, slim: true, shared: true });
    check('the shared sign-in: no card', await o.page.evaluate(() => document.getElementById('devFactsHost').innerHTML), '');
    await o.ctx.close();

    /* ---------- no unit count typed: the one counted from its homes, as the card's own line says ---------- */
    const U = (facts, units, extra) => Object.assign({ row: Object.assign({}, HOUSE, { facts: Object.assign({}, HOUSE.facts, facts), overview: { units } }), canEdit: true }, extra);
    const unitsSay = async opts => { const x = await open(browser, opts), said = ((await facts(x.page)).filter(y => y[0] === 'units')[0] || [])[1]; await x.ctx.close(); return said === undefined ? null : said.replace(/\s+/g, ' '); };
    check('units: counted, a typed one first, none known, and an agent', [await unitsSay(U({ units: null }, { total: 2 })), await unitsSay(U({ units: 3 }, { total: 2 })), await unitsSay(U({ units: null }, { total: 0 })), await unitsSay(U({ units: null }, null, { canEdit: false, slim: true }))],
      ['2 Counted from its homes', '3', 'Not set', null]);

    /* ---------- loading: skeleton ---------- */
    o = await open(browser, { row: null, loading: true });
    check('loading: skeleton lines in the card', await o.page.evaluate(() => [document.querySelectorAll('#devFactsSkel .skel-line').length, document.getElementById('devFactsSkel').getAttribute('aria-busy')]), [5, 'true']);
    await o.ctx.close();

    /* ---------- the owner: every field, edit in place, status ---------- */
    o = await open(browser, { row: ROW, canEdit: true });
    let q = o.page;
    check('owner: every field listed, the empty ones say so', (await facts(q)).map(x => x[0]), ['town', 'units', 'completion', 'developer', 'architect', 'builder', 'interiors', 'size', 'website', 'kind', 'asana']);
    check('owner: Not set', (await facts(q)).filter(x => x[0] === 'architect')[0][1], 'Not set');
    check('owner: status control', await q.evaluate(() => [...document.querySelectorAll('#dfStatus button')].map(b => [b.textContent, b.getAttribute('aria-pressed')])),
      [['Active', 'true'], ['Paused', 'false'], ['Finished', 'false']]);
    await q.click('[data-edit="units"]');
    check('owner: number input for units, focused', await q.evaluate(() => [document.getElementById('dfIn').type, document.activeElement.id, document.getElementById('dfIn').value]), ['number', 'dfIn', '8']);
    await q.fill('#dfIn', '0');
    await q.click('#dfSave');
    check('owner: units must be 1 or more', await q.evaluate(() => document.getElementById('dfMsg').textContent), 'Units is a whole number, 1 or more.');
    check('owner: nothing saved for a bad value', o.saves.length, 0);
    await q.fill('#dfIn', '9');
    await q.click('#dfSave');
    await q.waitForFunction(() => window.__reloads > 0);
    check('save: the one fact, and what was on screen when it was opened', [o.facts, o.saves.length], [[{ p_id: 'd1', p_key: 'units', p_value: 9, p_seen: 8 }], 0]);
    await o.ctx.close();

    o = await open(browser, { row: ROW, canEdit: true });
    q = o.page;
    await q.click('[data-edit="website"]');
    await q.fill('#dfIn', 'javascript:alert(1)');
    await q.click('#dfSave');
    check('owner: website must be https', await q.evaluate(() => document.getElementById('dfMsg').textContent), 'A website starts with https://');
    const held = () => q.evaluate(() => [(document.getElementById('dfIn') || {}).value || null, document.activeElement.id, document.getElementById('dfMsg').textContent]), FIRST = ['javascript:alert(1)', 'dfIn', 'Save or cancel what you are typing first.'];
    await q.click('[data-edit="builder"]'); const one = await held(); await q.click('[data-status="dormant"]'); const two = await held(); await q.click('[data-kind="sfh"]'); const three = await held();
    check('half typed: another Edit, a Status or what it is keeps it, and says why', [one, two, three, o.saves.length], [FIRST, FIRST, FIRST, 0]);
    await q.click('#dfCancel'); check('Cancel: back on that fact\'s Edit', await q.evaluate(() => document.activeElement.dataset.edit || null), 'website');
    await q.click('[data-edit="builder"]'); await q.click('[data-edit="architect"]'); check('only looked at: the next one opens', await q.evaluate(() => [document.querySelectorAll('#dfIn').length, document.getElementById('dfMsg').textContent]), [1, '']); await q.click('#dfCancel');
    await q.click('[data-status="dormant"]');
    await q.waitForFunction(() => window.__reloads > 0);
    check('status: saved with a change row', [o.saves[0].p_set, o.saves[0].p_changes], [{ status: 'dormant' }, [{ field: 'status', old_value: 'active', new_value: 'dormant', note: 'Status: Paused.' }]]);
    await o.ctx.close();

    /* ---------- no completion on the row: Asana's open date, and it says so (D169) ---------- */
    const TCO = Object.assign({}, HOUSE, { milestones: {}, overview: { asanaOpen: { tco: '2027-05-01' } }, facts: { kind: 'sfh', town: 'Fair Haven' } });
    o = await open(browser, { row: TCO, canEdit: true });
    check('completion: Asana\'s open date, From Asana', (await facts(o.page)).filter(x => x[0] === 'completion')[0][1], 'May 1, 2027\nFrom Asana');
    await o.page.click('[data-edit="completion"]');
    check('completion: editing starts empty, never with Asana\'s date typed in', await o.page.inputValue('#dfIn'), '');
    await o.ctx.close();
    o = await open(browser, { row: Object.assign({}, TCO, { overview: { asanaOpen: { tco: '2026-01-05' } } }), canEdit: false });
    check('completion: an Asana date gone by says so too', await o.page.evaluate(() => (document.getElementById('dfStale') || {}).textContent), 'The completion date has passed, so these facts may be out of date.');
    await o.ctx.close();
    o = await open(browser, { row: Object.assign({}, HOUSE, { overview: { asanaOpen: { tco: '2027-05-01' } } }), canEdit: false });
    check('completion: the workspace\'s own stays', (await facts(o.page)).filter(x => x[0] === 'completion')[0][1].split('\n')[0], 'Q1 2026');
    await o.ctx.close();

    /* ---------- the owner alone: a house or a building, and its Asana project (R12) ---------- */
    const said = x => x.page.evaluate(() => document.getElementById('dfMsg').textContent), PLAIN = Object.assign({}, HOUSE, { facts: { town: 'Fair Haven' }, asana_project_gid: null });
    o = await open(browser, { row: PLAIN, canEdit: false });
    check('a reader has neither', await o.page.$$eval('[data-kind], [data-fact="kind"], [data-fact="asana"]', x => x.length), 0); await o.ctx.close();
    o = await open(browser, { row: PLAIN, canEdit: true }); q = o.page;
    check('neither pressed until it is said', await q.$$eval('[data-kind]', x => x.map(b => [b.textContent, b.getAttribute('aria-pressed')])), [['House', 'false'], ['Building', 'false']]);
    await q.click('[data-kind="sfh"]'); await q.waitForFunction(() => window.__reloads > 0);
    check('House is saved with the rest of the facts kept', [o.saves[0].p_set.facts.kind, o.saves[0].p_set.facts.town, o.saves[0].p_set.facts.sources.kind.from, o.saves[0].p_changes], ['sfh', 'Fair Haven', 'Matt', [{ field: 'facts', old_value: null, new_value: 'sfh', note: 'What it is: House.' }]]);
    await o.ctx.close();
    for (const row of [Object.assign({}, HOUSE, { facts: { kind: 'sfh', homes: 2 } }), Object.assign({}, HOUSE, { house_listing_id: 'h1' })]) {
      o = await open(browser, { row, canEdit: true }); await o.page.click('[data-kind="multi"]');
      check('one with a house of its own is never made a building', [await said(o), o.saves.length], ['A house listing belongs to this development, so it stays a house.', 0]); await o.ctx.close();
    }
    o = await open(browser, { row: PLAIN, canEdit: true }); q = o.page;
    check('no project: it says so', await q.$eval('[data-fact="asana"]', e => e.innerText.replace(/\s+/g, ' ')), 'Asana project Not linked Link');
    await q.click('#dfLink');
    const paste = async (page, x) => { await page.fill('#dfUrl', x); await page.click('#dfCheck'); await page.waitForTimeout(60); return page.evaluate(() => document.getElementById('dfMsg').textContent); };
    const BAD = 'Paste the project’s link from Asana. It starts https://app.asana.com/', TASK = 'That is the link to a task. Open the project itself in Asana and copy its link.';
    check('a link that isn\'t a project\'s', [await paste(q, ''), await paste(q, 'https://example.com/0/123456'), await paste(q, 'https://app.asana.com/0/portfolio/123456/list'), await paste(q, 'https://app.asana.com/0/123456/789012'), await paste(q, 'https://app.asana.com/1/9/project/123456/task/789012'), await paste(q, 'https://app.asana.com/0/0/789012/f')],
      [BAD, BAD, BAD, TASK, TASK, TASK]);
    check('and nothing was asked of Asana', o.asked, []);
    if (process.env.SHOTS) await q.screenshot({ path: process.env.SHOTS + '/40-owner-link-box.png', fullPage: true });
    await paste(q, 'https://app.asana.com/1/9/project/123456/list/77');
    check('Asana is asked for that one, and its name is shown first', [o.asked, await q.$eval('[data-fact="asana"]', e => e.innerText.replace(/\s+/g, ' ')), o.links], [[['POST', '/asana/project', { gid: '123456' }]], 'Asana project Asana calls it “610 Test Ave”. Link it Cancel', []]);
    if (process.env.SHOTS) { await q.screenshot({ path: process.env.SHOTS + '/41-owner-link-confirm.png', fullPage: true }); await q.setViewportSize({ width: 390, height: 844 }); await q.screenshot({ path: process.env.SHOTS + '/41-owner-link-confirm-390.png', fullPage: true }); }
    // Enter checks the link; kept down, it goes no further: linking is a press of its own (M6)
    { const h = await open(browser, { row: PLAIN, canEdit: true }); await h.page.click('#dfLink'); await h.page.fill('#dfUrl', 'https://app.asana.com/0/123456/list');
      for (let i = 0; i < 12; i++) { await h.page.keyboard.down('Enter'); await h.page.waitForTimeout(40); }
      await h.page.keyboard.up('Enter'); await h.page.waitForTimeout(150);
      check('a held Enter asks Asana once, shows the name and links nothing', [h.asked.length, !!(await h.page.$('#dfLinkYes')), h.links], [1, true, []]);
      check('the focus is on what Asana calls it, not on the button', await h.page.evaluate(() => [document.activeElement.id, document.activeElement.textContent]), ['dfAsk', 'Asana calls it “610 Test Ave”.']);
      await h.page.keyboard.press('Tab'); await h.page.keyboard.press('Enter'); await h.page.waitForFunction(() => window.__reloads > 0); check('Tab, then Enter, links it', h.links.length, 1); await h.ctx.close(); }
    await q.click('#dfLinkYes'); await q.waitForFunction(() => window.__reloads > 0);
    check('linked at the row\'s version', o.links, [{ p_id: 'd3', p_version: 2, p_gid: '123456' }]); await o.ctx.close();
    for (const [app, want] of [[{ ok: false, why: 'none' }, 'Asana has no project with that link, or doesn’t show it to this account.'], [{ ok: false, why: 'archived' }, 'That project is archived in Asana.'], [{ ok: false, why: 'ours' }, 'That is one of the team’s own lists, not a development’s project.'],
      [{ ok: false, why: 'away' }, 'Asana couldn’t be reached. Try again in a few minutes.'], [null, 'This can only be checked on your own computer, with the desktop app running.'], [{ error: 'no such route' }, 'This can only be checked on your own computer, with the desktop app running.']]) {
      o = await open(browser, { row: PLAIN, canEdit: true, app }); await o.page.click('#dfLink');
      check('checked: ' + want, [await paste(o.page, 'https://app.asana.com/0/123456/list'), await o.page.$('#dfLinkYes'), o.links], [want, null, []]); await o.ctx.close();
    }
    for (const [linkSays, want, tries] of [[['taken: 9 Other St'], 'That project already belongs to 9 Other St.', 1], [['team list'], 'That is one of the team’s own lists, not a development’s project.', 1], [['not allowed'], 'Only the owner can link a project.', 1], [['conflict', 'conflict'], 'This development changed a moment ago. Try again.', 2], [['no function'], 'It couldn’t be linked. Try again in a minute.', 1], [['dropped'], 'No answer came back, so it may have been linked. Load the page again to see.', 1]]) {
      o = await open(browser, { row: PLAIN, canEdit: true, linkSays }); await o.page.click('#dfLink'); await paste(o.page, 'https://app.asana.com/0/123456'); await o.page.click('#dfLinkYes'); await o.page.waitForFunction(() => /\.$/.test(document.getElementById('dfMsg').textContent));
      check('not linked: ' + want, [await said(o), o.links.length], [want, tries]); await o.ctx.close();
    }
    o = await open(browser, { row: Object.assign({}, HOUSE, { asana_project_gid: '55' }), canEdit: true });
    check('one with a project: linked, and it can be put right', await o.page.$eval('[data-fact="asana"]', e => [e.innerText.replace(/\s+/g, ' '), e.querySelector('a').getAttribute('href')]), ['Asana project Linked Change', 'https://app.asana.com/0/55']);
    if (process.env.SHOTS) await o.page.screenshot({ path: process.env.SHOTS + '/42-owner-linked.png', fullPage: true });
    check('no page errors in any of it', o.errs, []); await o.ctx.close();

    /* ---------- an ops manager and an admin: the nine facts, and nothing that is the owner's (0076) ---------- */
    const JAMES = { name: 'James', role: 'ops', markets: ['NJ', 'FL'] }, buttons = x => x.page.evaluate(() => [document.querySelectorAll('[data-edit]').length, document.querySelectorAll('#dfStatus, [data-kind], [data-fact="asana"]').length]);
    for (const [who, row, want] of [[JAMES, ROW, [9, 0]], [{ name: 'Jon', role: 'admin' }, ROW, [9, 0]], [{ name: 'K', role: 'ops', markets: ['FL'] }, HOUSE, [0, 0]], [{ name: 'S', role: 'marketing' }, ROW, [0, 0]], [{ name: 'A', role: 'team', markets: ['FL'] }, ROW, [0, 0]]]) {
      o = await open(browser, { row, canEdit: false, who, slim: who.role === 'team' }); check('who may change them: ' + who.role + ' on ' + row.market, await buttons(o), want); await o.ctx.close();
    }
    o = await open(browser, { row: ROW, canEdit: false, who: JAMES }); q = o.page;
    await q.click('[data-edit="completion"]'); await q.fill('#dfIn', 'Q1 2028'); await q.press('#dfIn', 'Enter'); await q.waitForFunction(() => window.__reloads > 0);
    check('an ops manager moves the completion date', o.facts, [{ p_id: 'd1', p_key: 'completion', p_value: 'Q1 2028', p_seen: 'Q4 2027' }]);
    await o.ctx.close();
    o = await open(browser, { row: ROW, canEdit: false, who: JAMES }); q = o.page;
    await q.click('[data-edit="developer"]'); await q.fill('#dfIn', ''); await q.click('#dfSave'); await q.waitForFunction(() => window.__reloads > 0);
    check('emptied: it is cleared', [o.facts[0].p_value, o.facts[0].p_seen], [null, 'Sample Developer']); await o.ctx.close();
    o = await open(browser, { row: Object.assign({}, ROW, { facts: Object.assign({}, ROW.facts, { sources: { completion: { from: 'Matt', by: 'James Sample', on: '2026-12-31' } } }) }), canEdit: false });
    check('it says who set it', (await facts(o.page)).filter(x => x[0] === 'completion')[0][1].split('\n')[1].replace(/ on .*/, ''), 'Set by James Sample'); await o.ctx.close();

    o = await open(browser, { row: ROW, canEdit: false, who: JAMES, factSays: ['changed'], after: { facts: Object.assign({}, ROW.facts, { completion: 'Q2 2028' }) } }); q = o.page;
    await q.click('[data-edit="completion"]'); await q.fill('#dfIn', 'Q1 2028'); await q.click('#dfSave');
    await q.waitForFunction(() => /It is now/.test(document.getElementById('dfMsg').textContent));
    check('somebody was there first: it says what is there, and keeps what was typed', [await said(o), await q.inputValue('#dfIn'), o.facts.length], ['Someone changed this a moment ago. It is now “Q2 2028”. Save again to use yours.', 'Q1 2028', 1]);
    await q.click('#dfSave'); await q.waitForFunction(() => window.__reloads > 1);
    check('saved again: against what is there now', [o.facts[1].p_value, o.facts[1].p_seen], ['Q1 2028', 'Q2 2028']); await o.ctx.close();
    for (const [say, want] of [['not allowed', 'Only the owner, admins and ops managers in their own markets can change this.'], ['bad value', 'That can’t be saved as it is. Check it and try again.'], ['not this', 'This development isn’t here any more. Load the page again.']]) {
      o = await open(browser, { row: ROW, canEdit: false, who: JAMES, factSays: [say] }); q = o.page; await q.click('[data-edit="town"]'); await q.fill('#dfIn', 'Boca Raton'); await q.click('#dfSave');
      await q.waitForFunction(() => !/^(Saving…)?$/.test(document.getElementById('dfMsg').textContent));
      check('refused (' + say + '): said, typing kept, the button works again', [await said(o), await q.inputValue('#dfIn'), await q.isDisabled('#dfSave')], [want, 'Boca Raton', false]); await o.ctx.close();
    }
    o = await open(browser, { row: ROW, canEdit: false, who: JAMES, factSays: ['offline', 'offline', 'offline', 'offline'] }); q = o.page; await q.click('[data-edit="town"]'); await q.fill('#dfIn', 'Boca Raton'); await q.click('#dfSave');
    await q.waitForFunction(() => !/^(Saving…)?$/.test(document.getElementById('dfMsg').textContent), null, { timeout: 40000 });
    check('no connection: it says so, and what was typed stays', [(await said(o)).length > 10, await q.inputValue('#dfIn')], [true, 'Boca Raton']); await o.ctx.close();

    /* the owner's View as: a fact saves for real, as on every page (stage 11b: written as Matt) */
    o = await open(browser, { row: ROW, canEdit: false, who: Object.assign({ preview: 'ops-nj-fl' }, JAMES) }); q = o.page; await q.click('[data-edit="town"]'); await q.fill('#dfIn', 'Boca Raton'); const off = await q.isDisabled('#dfSave'); await q.click('#dfSave'); await q.waitForFunction(() => window.__reloads > 0, null, { timeout: 8000 }).catch(() => {});
    check('View as: a fact is saved', [off, o.facts.length], [false, 1]); await o.ctx.close();
    /* "4-5" in a number box reads as empty: it was saved as no units at all */
    o = await open(browser, { row: ROW, canEdit: false, who: JAMES }); q = o.page; await q.click('[data-edit="units"]'); await q.click('#dfIn', { clickCount: 3 }); await q.keyboard.type('4-5'); const bad = await q.evaluate(() => [document.getElementById('dfIn').value, document.getElementById('dfIn').validity.badInput]); await q.click('#dfSave'); await q.waitForTimeout(200);
    check('units that are not a number: refused, never saved as none', [bad, await said(o), o.facts.length], [['', true], 'Units is a whole number, 1 or more.', 0]); await o.ctx.close();
    /* buying the land is not for agents */
    o = await open(browser, { row: ROW, canEdit: false }); q = o.page; await q.addScriptTag({ url: '/assets/js/job-page/dev.js' });
    check('the land is off an agent\'s milestones, and on everybody else\'s', await q.evaluate(() => [{ name: 'A', role: 'team', markets: ['NJ', 'FL'] }, { name: 'J', role: 'ops', markets: ['NJ', 'FL'] }].map(w => { const h = document.createElement('div'); h.innerHTML = GVC_JP.dev.html(Object.assign({}, window.__ctx, { see: GVC_SEES.of(w, { roster: [] }), row: Object.assign({}, window.__ctx.row, { milestones: { landClosed: { done: true, on: '2026-02-01', asanaGid: 'g' } } }) })); return [!!h.querySelector('[data-ms="landClosed"]'), !!h.querySelector('[data-ms="groundbreaking"],[data-ms="permits"]')]; })), [[false, true], [true, true]]); await o.ctx.close();

    /* what is typed for a number of units is the number at once, wherever it is said; cleared, the morning's count isn't called one of its homes */
    const TEN = { total: 8, left: 7, seen: 3, contract: 1, sold: 0, offElliman: 5, typed: true }, F = ROW.facts, noUnits = Object.assign({}, F); delete noUnits.units;
    o = await open(browser, { row: ROW, canEdit: false }); q = o.page;
    check('the count by what the facts say now: the same, more, fewer than are gone, cleared, never typed, an office screen\'s short row, none', await q.evaluate(a => a.map(x => { const u = GVC_DEVMS.unitsNow(x); return u && [u.total, u.left, u.offElliman]; }),
      [{ facts: F, overview: { units: TEN } }, { facts: Object.assign({}, F, { units: 9 }), overview: { units: TEN } }, { facts: Object.assign({}, F, { units: 1 }), overview: { units: Object.assign({}, TEN, { sold: 2 }) } }, { facts: noUnits, overview: { units: TEN } },
        { facts: noUnits, overview: { units: Object.assign({}, TEN, { typed: undefined }) } }, { facts: { kind: 'multi' }, overview: { units: TEN } }, { facts: F }]), [[8, 7, 5], [9, 8, 6], [1, 0, 0], null, [8, 7, 5], [8, 7, 5], null]);
    const card = row => q.evaluate(r => { const h = document.createElement('div'); h.innerHTML = GVC_JP.devFacts.html(Object.assign({}, window.__ctx, { row: r })); return h.querySelector('[data-fact="units"]') ? h.querySelector('[data-fact="units"] .df-v').textContent : null; }, row);
    check('cleared: the card has no number for it, and doesn\'t call the old one a count of its homes', await card(Object.assign({}, ROW, { facts: noUnits, overview: { units: TEN } })), null); await o.ctx.close();

    o = await open(browser, { row: ROW, canEdit: false, who: JAMES }); q = o.page;
    await q.click('[data-edit="town"]');
    check('the town says what it is matched by, tied to its box; the others say nothing', [await q.$eval('#dfNote', e => e.textContent), await q.getAttribute('#dfIn', 'aria-describedby')], ['Its homes are matched by street and town, so spell the town the way Elliman and Asana do.', 'dfNote']);
    await q.click('#dfCancel'); await q.click('[data-edit="completion"]');
    check('no note on another', await q.$$eval('#dfNote', l => l.length), 0);
    await q.fill('#dfIn', '2027-02-31'); await q.click('#dfSave');
    check('a day that doesn\'t exist is refused here', [await said(o), o.facts.length], ['That day doesn’t exist. Check it and try again.', 0]);
    for (const s of ['31 February 2027', 'February 31, 2027', 'Sept 31 2027', '2/31/2027']) { await q.fill('#dfIn', s); await q.click('#dfSave'); check('...written another way: ' + s, [await said(o), o.facts.length], ['That day doesn’t exist. Check it and try again.', 0]); }
    check('a day that doesn\'t exist, however it is typed (s8)', await q.evaluate(() => ['2027-2-31', '2027-02-31', '2/31/2027', '2027-2-28'].map(s => GVC_JP.devFacts.noSuchDay(s))), [true, true, true, false]);
    check('a real day, a season or a quarter is fine', await q.evaluate(() => ['28 February 2027', 'March 3rd, 2027', 'Spring 2027', 'Q4 2027', 'December 2027', '12/1/2027', 'Phase 2 2027'].map(s => GVC_JP.devFacts.noSuchDay(s))), Array(7).fill(false));
    await q.fill('#dfIn', '2028-02-29'); await q.click('#dfSave'); await q.waitForFunction(() => window.__reloads > 0);
    check('a real one is saved', o.facts.map(f => f.p_value), ['2028-02-29']); await o.ctx.close();

    // told it changed, and the reload brings the same old row: never quoted as what it is now
    o = await open(browser, { row: ROW, canEdit: false, who: JAMES, factSays: ['changed'] }); q = o.page;
    await q.click('[data-edit="completion"]'); await q.fill('#dfIn', 'Q1 2028'); await q.click('#dfSave'); await q.waitForFunction(() => /changed this/.test(document.getElementById('dfMsg').textContent));
    check('changed, and what it is now couldn\'t be read: it says that', [await said(o), await q.inputValue('#dfIn')], ['Someone changed this a moment ago, and what it is now couldn’t be read. Load the page again before you save.', 'Q1 2028']); await o.ctx.close();

    // no answer at all
    o = await open(browser, { row: ROW, canEdit: false, who: JAMES, factSays: ['silent'] }); q = o.page;
    await q.evaluate(() => { GVC_JP.devFacts.WAIT_MS = 300; });
    await q.click('[data-edit="completion"]'); await q.fill('#dfIn', 'Q1 2028'); await q.click('#dfSave'); await q.waitForFunction(() => /No answer/.test(document.getElementById('dfMsg').textContent));
    check('no answer: it says so, keeps what was typed, and can be pressed again', [await said(o), await q.inputValue('#dfIn'), await q.isDisabled('#dfSave')], ['No answer came back, so it may not have saved. Save again to make sure.', 'Q1 2028', false]);
    await q.click('#dfSave'); await q.waitForFunction(() => window.__reloads > 0);
    check('pressed again: saved', o.facts.length, 2); await o.ctx.close();

    // an answer that is no refusal of ours: never the database's own words
    for (const [says, want] of [[401, 'Not saved: your sign-in had run out. Sign out, sign in again, then try once more.'], [503, 'No answer came back, so it may not have saved. Save again to make sure.'], ['relation "x" does not exist', 'That couldn’t be saved. Try again in a minute.']]) {
      o = await open(browser, { row: ROW, canEdit: false, who: JAMES, factSays: [says] }); q = o.page; await q.click('[data-edit="completion"]'); await q.fill('#dfIn', 'Q1 2028'); await q.click('#dfSave');
      await q.waitForFunction(() => !/^(Saving…)?$/.test(document.getElementById('dfMsg').textContent)); check('a save answered ' + says, [await said(o), await q.inputValue('#dfIn')], [want, 'Q1 2028']); await o.ctx.close();
    }
    // the line dropped as it went: it may have saved. No internet at all: it can't have, and both forms say which
    let set = { row: ROW, canEdit: false, who: JAMES, factSays: ['offline'] }; o = await open(browser, set); q = o.page;
    const saidNow = async re => { await q.waitForFunction(r => new RegExp(r).test((document.getElementById('dfMsg') || {}).textContent), re); return said(o); };
    await q.click('[data-edit="completion"]'); await q.fill('#dfIn', 'Q1 2028'); await q.click('#dfSave');
    check('the line dropped: it may not have saved', await saidNow('No answer'), 'No answer came back, so it may not have saved. Save again to make sure.');
    const OFF = 'You\'re offline. Connect to the internet, then try again.', sentBefore = o.facts.length; set.cut = true; await o.ctx.setOffline(true); await q.click('#dfSave');
    check('no internet: it says so, sends nothing and keeps what was typed', [await saidNow('offline'), o.facts.length - sentBefore, await q.inputValue('#dfIn')], [OFF, 0, 'Q1 2028']);
    set.cut = false; await o.ctx.setOffline(false); await q.click('#dfSave'); await q.waitForFunction(() => window.__reloads > 0); check('back on the internet: saved', o.facts.length - sentBefore, 1); await o.ctx.close();
    set = { row: PLAIN, canEdit: true }; o = await open(browser, set); q = o.page; await q.click('#dfLink'); await paste(q, 'https://app.asana.com/0/123456'); set.cut = true; await o.ctx.setOffline(true); await q.click('#dfLinkYes');
    check('linking with no internet says so, never that it may have been linked', [await saidNow('offline'), o.links.length], [OFF, 0]); await o.ctx.close();

    /* ---------- a conflict: reloads and tries once more on the fresh version ---------- */
    o = await open(browser, { row: ROW, canEdit: true, conflicts: 1 });
    q = o.page;
    await q.click('[data-status="finished"]');
    await q.waitForFunction(() => window.__reloads >= 2);
    check('conflict: two tries, the second on the reloaded version', o.saves.map(s => s.p_version), [4, 5]);
    await o.ctx.close();
    o = await open(browser, { row: ROW, canEdit: true, conflicts: 2 });
    q = o.page;
    await q.click('[data-status="finished"]');
    await q.waitForFunction(() => document.getElementById('dfMsg').textContent.indexOf('changed a moment ago') !== -1);
    check('conflict twice: stops and says so', o.saves.length, 2);
    check('no page errors', o.errs, []);
    await o.ctx.close();
  } finally {
    await browser.close();
  }
  if (failures.length) { console.error('FAIL ' + failures.length + '\n  ' + failures.join('\n  ')); process.exit(1); }
  console.log('ok ' + pass + ' checks');
})().catch(e => { console.error(e); process.exit(1); });
