/* ============================================================
   Browser test for the property bar's save (assets/js/property-bar.js and
   property-library.js saveCore/create) in the standalone Showsheet, with a
   fake REST layer and made-up sessions per role (stage 5, decisions 42 and 43):

     - owner, admin, ops and shared chain the core write and then the document;
       marketing and team skip the facts write and the create and still save the document;
     - a session whose members read fails (checkFailed, any role) chains the core write and lets the
       database decide; a refusal shows its sentence and saves nothing else;
     - a studio's 0 round-trips and sends no change; agents of an existing listing are never sent;
     - a library-only fact is sent with a form entry; saveCore without GVC_FACTS sends nothing;
     - the three standalone pages load markets.js and job-facts.js before property-library.js.

     BASE=http://127.0.0.1:8094 node scripts/test-property-bar.js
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

const rec = (value, source) => ({ value, source, bySource: { [source]: value } });
const REFUSAL = 'Price, beds, baths, size and the description come from Elliman and Asana and can\'t be changed here.';
function stored(over) {
  return Object.assign({ id: 'p1', slug: '9-example-st-3c', label: '9 Example St, Residence 3C', status: 'active', stage: 'Live', updated_at: '2026-12-01T10:00:00Z', documents: [], photos: [],
    asana_gid: null, dev_project_id: null,
    core: { address: '9 Example St', unit: '3C', price: 1500000, beds: 0, baths: 1, agentIds: ['a1'], neighborhood: 'Testville',
      facts: { price: rec(1500000, 'DE'), beds: rec(0, 'DE'), baths: rec(1, 'DE') } } }, over || {});
}

async function open(browser, o) {
  o = o || {};
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  const page = await ctx.newPage();
  const log = { patches: [], posts: [], docs: [], dialogs: [], errors: [] };
  page.on('pageerror', e => log.errors.push(e.message));
  page.on('dialog', d => { log.dialogs.push(d.message()); d.accept(); });
  await page.addInitScript(() => localStorage.setItem('gvc.props.session', JSON.stringify({ access_token: 't', refresh_token: 'r', expires_at: Date.now() + 1e8 })));
  const row = o.row || stored();
  await page.route('**/auth/v1/user', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'u1', email: 'x@example.com' }) }));
  await page.route('**/rest/v1/**', r => {
    const u = new URL(r.request().url()), table = u.pathname.split('/').pop().replace(/_seen$/, ''), m = r.request().method(), q = u.search;
    const json = (status, body) => r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (table === 'members') return o.membersFail ? json(400, { message: 'members unavailable' }) : json(200, [{ name: 'X', initials: 'X', role: o.role || 'owner' }]);
    if (table === 'documents') { const b = JSON.parse(r.request().postData() || '{}'); if (m === 'POST') log.docs.push(b); return json(m === 'POST' ? 201 : 200, m === 'POST' ? [Object.assign({ saved_at: '2026-12-11T10:00:00Z' }, b)] : []); }
    if (table === 'photos') return json(200, []);
    if (table === 'properties') {
      if (m === 'PATCH') {
        const b = JSON.parse(r.request().postData() || '{}'); log.patches.push(b);
        // the guard: a changed read-only value is refused while an Elliman or Asana value exists; an unchanged one passes
        if (o.refuse && String(b.core.price) !== String(row.core.price)) return json(400, { code: '42501', message: REFUSAL });
        return json(200, [Object.assign({}, row, b)]);
      }
      if (m === 'POST') { const b = JSON.parse(r.request().postData() || '{}'); log.posts.push(b); return json(201, [Object.assign({ id: 'p-new', status: 'active' }, b)]); }
      if (/documents\(tool\)/.test(q)) return json(200, [row]);
      return json(200, [row]);
    }
    json(200, []);
  });
  await page.goto(BASE + (o.path || '/tools/showsheet/'), { waitUntil: 'networkidle' });
  return { page, ctx, log };
}
const note = page => page.$eval('.plib-note', e => e.textContent).catch(() => null);
async function load(t) {
  await t.page.waitForFunction(() => document.querySelectorAll('.plib-pick option').length > 1, null, { timeout: 8000 });
  await t.page.selectOption('.plib-pick', 'p1');
  await t.page.waitForFunction(() => /^Loaded /.test((document.querySelector('.plib-note') || {}).textContent || ''), null, { timeout: 8000 });
}
const save = async t => { await t.page.click('.plib-save'); await t.page.waitForTimeout(700); };

(async () => {
  const browser = await chromium.launch();
  let t;

  /* ---------- the roles of may_edit_facts(): owner, admin, ops chain core then document ---------- */
  for (const role of ['owner', 'admin', 'ops']) {
    t = await open(browser, { role });
    await load(t);
    check(role + ': a studio\'s 0 loads as 0', await t.page.evaluate(() => window.__test.state.beds), 0);
    await save(t);
    const body = t.log.patches[0] || {};
    check(role + ': the core is written, then the document', [t.log.patches.length, t.log.docs.length, /^Saved to /.test(await note(t.page) || '')], [1, 1, true]);
    check(role + ': the studio\'s 0 sends no change; the facts stand', [body.core && body.core.beds, body.core && body.core.price, JSON.stringify(body.core && body.core.facts) === JSON.stringify(stored().core.facts)], [0, 1500000, true]);
    check(role + ': no confirm prompt, no page errors', [t.log.dialogs, t.log.errors], [[], []]);
    await t.ctx.close();
  }

  /* ---------- marketing, team and shared (read-only since stage 8): the facts write is skipped, the document still saves ---------- */
  for (const role of ['marketing', 'team', 'shared']) {
    t = await open(browser, { role });
    await load(t);
    await t.page.evaluate(() => { window.__test.state.maintenance = '$5,000'; window.__test.state.price = '1,400,000'; });
    await save(t);
    check(role + ': no core write, the document saves, no prompt, no refusal', [t.log.patches.length, t.log.docs.length, t.log.dialogs, /^Saved to /.test(await note(t.page) || '')], [0, 1, [], true]);
    await t.ctx.close();
    // no library listing yet: the piece is made and printed, nothing is created and nothing saved
    t = await open(browser, { role, row: stored() });
    await t.page.waitForFunction(() => document.querySelectorAll('.plib-pick option').length > 1);
    await t.page.evaluate(() => { window.__test.state.address = '1 New St'; });
    await save(t);
    check(role + ': a new listing is not created and its document not saved; the bar says who to ask', [t.log.posts.length, t.log.docs.length, await note(t.page)], [0, 0, 'Ask Jonathan or your ops manager to add this listing to the library.']);
    await t.ctx.close();
  }
  // the owner creates it
  t = await open(browser, { role: 'owner' });
  await t.page.waitForFunction(() => document.querySelectorAll('.plib-pick option').length > 1);
  await t.page.evaluate(() => { window.__test.state.address = '1 New St'; window.__test.state.price = '$900,000'; window.__test.state.agentIds = ['a9']; });
  await save(t);
  check('owner: a new listing is created with its price and its agents, then its document saved', [t.log.posts.length, t.log.posts[0] && t.log.posts[0].core.price, t.log.posts[0] && t.log.posts[0].core.agentIds, t.log.docs.length], [1, '$900,000', ['a9'], 1]);
  await t.ctx.close();

  /* ---------- the members read fails: the bar does not guess ---------- */
  t = await open(browser, { role: 'marketing', membersFail: true });
  await load(t);
  await save(t);
  check('checkFailed: the core write is chained, the database decides (accepted: saved)', [t.log.patches.length, t.log.docs.length, /^Saved to /.test(await note(t.page) || '')], [1, 1, true]);
  await t.ctx.close();
  t = await open(browser, { role: 'owner', membersFail: true, refuse: true });
  await load(t);
  await t.page.evaluate(() => { window.__test.state.price = '1,400,000'; });
  await save(t);
  check('checkFailed: refused, the sentence shows, no "Saved to", nothing half-saved', [t.log.patches.length, t.log.docs.length, await note(t.page)], [1, 0, REFUSAL]);
  await t.ctx.close();

  /* ---------- a refusal from the guard (an Elliman value exists) ---------- */
  t = await open(browser, { role: 'owner', refuse: true });
  await load(t);
  await t.page.evaluate(() => { window.__test.state.price = '1,400,000'; });
  await save(t);
  check('guard refusal: said in plain words, "Elliman", never "DE", and nothing else saved', [await note(t.page), /\bDE\b/.test(await note(t.page) || ''), t.log.docs.length], [REFUSAL, false, 0]);
  check('guard refusal: the changed price is what was sent', t.log.patches.map(p => p.core.price), ['1,400,000']);
  await t.ctx.close();
  // an owner save that does not touch the seven still saves when the guard would refuse a change
  t = await open(browser, { role: 'owner', refuse: true });
  await load(t);
  await t.page.evaluate(() => { window.__test.state.maintenance = '$5,000'; });
  await save(t);
  check('a save that does not touch the seven fields still saves', [t.log.patches.length, t.log.docs.length], [1, 1]);
  await t.ctx.close();
  // a price typed as the same value in another spelling is no change
  t = await open(browser, { role: 'owner' });
  await load(t);
  await t.page.evaluate(() => { window.__test.state.price = '1,500,000'; window.__test.state.beds = ''; });
  await save(t);
  check('the same price in another spelling and a studio\'s empty beds leave the stored values standing', [t.log.patches[0].core.price, t.log.patches[0].core.beds], [1500000, 0]);
  await t.ctx.close();

  /* ---------- decision 43: a tool never writes the agents of an existing listing ---------- */
  t = await open(browser, { role: 'owner' });
  await load(t);
  await t.page.evaluate(() => { window.__test.state.agentIds = ['b2', 'b3']; });
  await save(t);
  check('agentIds in the tool are never sent for an existing listing: the stored ones stand', t.log.patches[0].core.agentIds, ['a1']);
  await t.ctx.close();

  /* ---------- a library-only fact is sent with a form entry, never Matt ---------- */
  const lib = stored({ core: { address: '9 Example St', unit: '3C', price: 1500000, beds: 2, baths: 1, facts: { price: rec(1500000, 'form'), beds: rec(2, 'form') } } });
  t = await open(browser, { role: 'owner', row: lib });
  await load(t);
  await t.page.evaluate(() => { window.__test.state.price = '1,450,000'; window.__test.state.beds = '3'; });
  await save(t);
  const lp = (t.log.patches[0] || {}).core || {};
  check('library-only: the change is sent with form entries beside it, no Matt entry', [lp.price, lp.beds, lp.facts && lp.facts.price.source, lp.facts && lp.facts.beds.source, JSON.stringify(lp.facts).includes('"Matt"')], ['1,450,000', '3', 'form', 'form', false]);
  await t.ctx.close();

  /* ---------- saveCore without the facts module sends nothing ---------- */
  t = await open(browser, { role: 'owner' });
  await load(t);
  const out = await t.page.evaluate(async () => {
    delete window.GVC_FACTS;
    try { await GVC_PROPS.saveCore('p1', { price: '1' }); return 'saved'; } catch (e) { return e.message; }
  });
  check('saveCore with no GVC_FACTS rejects with a sentence and sends nothing', [out, t.log.patches.length], ['This page is missing part of the property library, so nothing was saved. Reload the page and try again.', 0]);
  await t.ctx.close();

  /* ---------- the three standalone pages load the facts module in the right order ---------- */
  for (const path of ['/tools/brochure/', '/tools/seller-package/', '/tools/showsheet/']) {
    t = await open(browser, { path });
    const order = await t.page.evaluate(() => [...document.scripts].map(s => (s.src || '').split('/').pop()).filter(Boolean));
    const at = n => order.indexOf(n);
    check(path + ': markets.js, then job-facts.js, then property-library.js', [at('markets.js') > -1, at('markets.js') < at('job-facts.js'), at('job-facts.js') < at('property-library.js')], [true, true, true]);
    check(path + ': GVC_FACTS is there for saveCore', await t.page.evaluate(() => typeof window.GVC_FACTS.factSame), 'function');
    check(path + ': the agents note is on the page', await t.page.$eval('[data-agents-note]', e => e.textContent), 'Agents are changed on the job page. Picking here only changes what this piece prints.');
    await t.ctx.close();
  }
  /* ---------- one status word a row, no status box; found however the street is typed; written out here, stored as it was ---------- */
  const E57 = () => stored({ slug: '999-e57-3c', label: '999 E57, Residence 3C, New York, NY', core: { address: '999 E57', unit: '3C', state: 'NY', city: 'New York', price: 1500000, beds: 0, baths: 1, facts: {} } });
  const hits = (t, q) => t.page.evaluate(q => { const f = document.querySelector('.plib-find'); f.value = q; f.dispatchEvent(new Event('input')); return document.querySelectorAll('.plib-pick option').length - 1; }, q);
  t = await open(browser, { row: E57() });
  await t.page.waitForFunction(() => document.querySelectorAll('.plib-pick option').length > 1);
  check('the row says Active, never Live, and there is no second status box', [await t.page.$eval('.plib-pick option:nth-child(2)', e => / Active$/.test(e.textContent.trim()) && !/Live/.test(e.textContent)), await t.page.$('.plib-status')], [true, null]);
  check('found by "East", "East 57", "E57" and the street written out; not by another street', [await hits(t, 'East'), await hits(t, 'East 57'), await hits(t, 'E57'), await hits(t, '999 East 57th Street'), await hits(t, 'West 57')], [1, 1, 1, 1, 0]);
  await hits(t, '');
  await load(t);
  check('the sheet writes the street out', await t.page.evaluate(() => [window.__test.state.address, window.__test.state.unit]), ['999 East 57th Street', '3C']);
  check('no agent on the listing: none on the sheet, and the panel says to pick one', await t.page.evaluate(() => [window.__test.state.agentIds, document.querySelector('#agentNone').hidden, document.querySelectorAll('#sheetBack .ag-card').length, /Select|Pick an agent/.test(document.querySelector('#sheetBack').textContent)]), [[], false, 0, false]);
  await save(t);
  check('a save asks nothing about the address and keeps the listing\'s own spelling', [t.log.dialogs, t.log.patches.map(p => p.core.address)], [[], ['999 E57']]);
  await t.ctx.close();

  /* ---------- the Brochure: a listing picked here opens as it does from its own page, unless its saved one holds uploaded photos ---------- */
  t = await open(browser, { path: '/tools/brochure/', row: E57() });
  await t.page.waitForFunction(() => document.querySelectorAll('.plib-pick option').length > 1);
  await t.page.selectOption('.plib-pick', 'p1');
  await t.page.waitForURL(/\?listing=999-e57-3c$/, { timeout: 8000 }).catch(() => {});
  check('brochure: the listing\'s own brochure opens', new URL(t.page.url()).search, '?listing=999-e57-3c');
  await t.ctx.close();
  t = await open(browser, { path: '/tools/brochure/', row: Object.assign(E57(), { documents: [{ tool: 'brochure', saved_at: '2026-12-01T10:00:00Z', state: { images: [{ id: 1, name: 'a', url: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=', ar: 1.5, role: 'auto' }] } }] }) });
  await load(t);
  check('brochure: one saved with uploaded photos still loads here', [new URL(t.page.url()).search, await t.page.evaluate(() => [window.__piece.state.images.length, window.__piece.state.address])], ['', [1, '999 East 57th Street, Residence 3C']]);
  await t.ctx.close();

  // job mode loads neither twice
  for (const path of ['/tools/brochure/?listing=x', '/tools/showsheet/?listing=x', '/tools/postcard/?listing=x']) {
    t = await open(browser, { path });
    await t.page.waitForTimeout(1200);
    const n = await t.page.evaluate(() => ['job-facts.js', 'markets.js'].map(f => document.querySelectorAll('script[src$="/' + f + '"]').length));
    check(path + ': job-facts.js and markets.js load once', n, [1, 1]);
    await t.ctx.close();
  }

  await browser.close();
  console.log('\n  ' + pass + ' passed' + (failures.length ? ', ' + failures.length + ' failed' : ''));
  if (failures.length) { console.log('\n  ' + failures.join('\n\n  ') + '\n'); process.exit(1); }
  console.log();
})().catch(e => { console.error(e); process.exit(1); });
