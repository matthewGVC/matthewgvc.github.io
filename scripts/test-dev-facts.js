/* ============================================================
   A development's Facts card (assets/js/job-page/dev-facts.js), in the New Dev fixture page.

     BASE=http://localhost:8096 node scripts/test-dev-facts.js   (python -m http.server 8096 from the repo)

   Pure checks of the out-of-date rule, then the card: where each fact came from, the out-of-date note,
   diligence on one line, edit controls for the owner only, a hidden card where the page is slim, saving a
   fact and the status through save_job, a version conflict retried once, and the skeleton while loading.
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
  await page.goto(BASE + '/scripts/fixtures/new-dev-board.html');
  await page.evaluate(o => {
    window.__reloads = 0;
    window.__row = o.row;
    GVC_JP.reload = () => { window.__reloads++; window.__row = Object.assign({}, window.__row, { version: window.__row.version + 1 }); return Promise.resolve(); };
    window.__ctx = { row: o.row, canEdit: o.canEdit, slim: o.slim, loading: o.loading, W: GVC_WS, esc: s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]),
      currentRow: () => window.__row };
    const h = document.getElementById('devFactsHost');
    h.innerHTML = GVC_JP.devFacts.html(window.__ctx);
    GVC_JP.devFacts.wire(h, window.__ctx);
  }, opts);
  return { page, ctx, errs, saves };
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
    check('reader: source per fact', fl.filter(x => x[0] === 'units')[0][1], '8\nFrom the fact sheet, checked 20 Nov');
    check('reader: fact sheet with no day takes checkedOn', fl.filter(x => x[0] === 'town')[0][1], 'Delray Beach\nFrom the fact sheet, checked 20 Nov');
    check('reader: Matt\'s own', fl.filter(x => x[0] === 'developer')[0][1], 'Sample Developer\nSet by Matt on 1 Dec');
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

    /* ---------- slim: hidden ---------- */
    o = await open(browser, { row: ROW, canEdit: false, slim: true });
    check('slim: no card', await o.page.evaluate(() => document.getElementById('devFactsHost').innerHTML), '');
    await o.ctx.close();

    /* ---------- loading: skeleton ---------- */
    o = await open(browser, { row: null, loading: true });
    check('loading: skeleton lines in the card', await o.page.evaluate(() => [document.querySelectorAll('#devFactsSkel .skel-line').length, document.getElementById('devFactsSkel').getAttribute('aria-busy')]), [5, 'true']);
    await o.ctx.close();

    /* ---------- the owner: every field, edit in place, status ---------- */
    o = await open(browser, { row: ROW, canEdit: true });
    let q = o.page;
    check('owner: every field listed, the empty ones say so', (await facts(q)).map(x => x[0]), ['town', 'units', 'completion', 'developer', 'architect', 'builder', 'interiors', 'size', 'website']);
    check('owner: Not set', (await facts(q)).filter(x => x[0] === 'architect')[0][1], 'Not set');
    check('owner: status control', await q.evaluate(() => [...document.querySelectorAll('#dfStatus button')].map(b => [b.textContent, b.getAttribute('aria-pressed')])),
      [['Active', 'true'], ['Possible return', 'false'], ['Finished', 'false']]);
    await q.click('[data-edit="units"]');
    check('owner: number input for units, focused', await q.evaluate(() => [document.getElementById('dfIn').type, document.activeElement.id, document.getElementById('dfIn').value]), ['number', 'dfIn', '8']);
    await q.fill('#dfIn', '0');
    await q.click('#dfSave');
    check('owner: units must be 1 or more', await q.evaluate(() => document.getElementById('dfMsg').textContent), 'Units is a whole number, 1 or more.');
    check('owner: nothing saved for a bad value', o.saves.length, 0);
    await q.fill('#dfIn', '9');
    await q.click('#dfSave');
    await q.waitForFunction(() => window.__reloads > 0);
    const s1 = o.saves[0];
    check('save: dev_projects, at the row version', [s1.p_table, s1.p_id, s1.p_version], ['dev_projects', 'd1', 4]);
    check('save: the whole facts back, units changed, source Matt', [s1.p_set.facts.units, s1.p_set.facts.sources.units.from, s1.p_set.facts.town, s1.p_set.facts.sources.town.from], [9, 'Matt', 'Delray Beach', 'Fact sheet']);
    check('save: the number of homes and the pipeline lines stay as they were (R12)', [s1.p_set.facts.homes, s1.p_set.facts.pipeline], [2, [{ gid: 'g1', lot: '1' }]]);
    check('save: one change row', s1.p_changes, [{ field: 'facts', old_value: 8, new_value: 9, note: 'Units set by hand.' }]);
    await o.ctx.close();

    o = await open(browser, { row: ROW, canEdit: true });
    q = o.page;
    await q.click('[data-edit="website"]');
    await q.fill('#dfIn', 'javascript:alert(1)');
    await q.click('#dfSave');
    check('owner: website must be https', await q.evaluate(() => document.getElementById('dfMsg').textContent), 'A website starts with https://');
    await q.click('#dfCancel');
    await q.click('[data-status="dormant"]');
    await q.waitForFunction(() => window.__reloads > 0);
    check('status: saved with a change row', [o.saves[0].p_set, o.saves[0].p_changes], [{ status: 'dormant' }, [{ field: 'status', old_value: 'active', new_value: 'dormant', note: 'Status: Possible return.' }]]);
    await o.ctx.close();

    /* ---------- no completion on the row: Asana's open date, and it says so (D169) ---------- */
    const TCO = Object.assign({}, HOUSE, { milestones: {}, overview: { asanaOpen: { tco: '2027-05-01' } }, facts: { kind: 'sfh', town: 'Fair Haven' } });
    o = await open(browser, { row: TCO, canEdit: true });
    check('completion: Asana\'s open date, From Asana', (await facts(o.page)).filter(x => x[0] === 'completion')[0][1], '1 May 2027\nFrom Asana');
    await o.page.click('[data-edit="completion"]');
    check('completion: editing starts empty, never with Asana\'s date typed in', await o.page.inputValue('#dfIn'), '');
    await o.ctx.close();
    o = await open(browser, { row: Object.assign({}, TCO, { overview: { asanaOpen: { tco: '2026-01-05' } } }), canEdit: false });
    check('completion: an Asana date gone by says so too', await o.page.evaluate(() => (document.getElementById('dfStale') || {}).textContent), 'The completion date has passed, so these facts may be out of date.');
    await o.ctx.close();
    o = await open(browser, { row: Object.assign({}, HOUSE, { overview: { asanaOpen: { tco: '2027-05-01' } } }), canEdit: false });
    check('completion: the workspace\'s own stays', (await facts(o.page)).filter(x => x[0] === 'completion')[0][1].split('\n')[0], 'Q1 2026');
    await o.ctx.close();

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
