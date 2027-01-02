/* ============================================================
   "Change the price" and "Contract price" on a listing's page (assets/js/job-page/price-ask.js). Supabase and the desktop app are mocked by
   request interception; made-up rows, names and figures; every ask_price call is captured and nothing real is reached.

     node scripts/run-tests.js test-price-page.js      SHOTS=<folder> also saves screenshots
   ============================================================ */
'use strict';

const path = require('path');
const { chromium } = require('playwright');
const P = require('../assets/js/price-fix.js'), FX = require('../assets/js/asana-fix.js');
const BASE = process.env.BASE || 'http://localhost:8080';

const SHARDS = 3;
const SHARD = process.env.SHARD ? +process.env.SHARD.split('/')[0] : 0;
const PART_OF = { who: 1, forms: 2, states: 3 };
const part = k => !SHARD || PART_OF[k] === SHARD;

let pass = 0;
const failures = [];
function check(name, got, want) {
  if (JSON.stringify(got) === JSON.stringify(want)) { pass++; return; }
  failures.push(name + '\n      expected ' + JSON.stringify(want) + '\n      got      ' + JSON.stringify(got));
}

const CUR = P.ASANA.current, ORI = P.ASANA.original, iso = ms => new Date(ms).toISOString(), ago = m => iso(Date.now() - m * 60000), day = t => FX.words(FX.nyDay(Date.parse(t))).replace(/^(\d+) (\w+) (\d+)$/, '$2 $1, $3');
const fact = (v, source) => ({ price: { value: v, source, bySource: { [source]: v } } });
/* a listing whose price is Asana's; `f`: Asana's fields */
const listing = (o, f, asana) => {
  const fields = Object.assign({ 'Sale/Rent': 'For Sale', [CUR]: 2000000, [ORI]: 2100000 }, f), v = fields[CUR] || fields[ORI] || null;
  return Object.assign({ id: 'p1', slug: '7-made-up-rd-2', label: '7 Made Up Rd 2', kind: 'sale', market: 'NYC', stage: 'Live', stage_source: 'Asana', version: 1, place_id: null,
    core: { address: '7 Made Up Rd', unit: '2', neighborhood: 'Testville', beds: 2, facts: v ? fact(v, 'Asana') : {} }, drive_folder: null, folder_state: 'unlinked', asana_gid: '900',
    asana: Object.assign({ gid: '900', name: '7 Made Up Rd - 2', section: 'Active', permalink: 'https://app.asana.com/0/1/900', fields }, asana) }, o);
};
const elliman = (price, o, f) => listing(Object.assign({ de_listing_id: 'e1', de: { price }, core: { address: '7 Made Up Rd', unit: '2', facts: fact(price, 'DE') } }, o), f);
const rental = (o, f) => listing(Object.assign({ kind: 'rental', core: { address: '7 Made Up Rd', unit: '2', facts: fact(9000, 'Asana') } }, o), Object.assign({ 'Sale/Rent': 'For Rent', [CUR]: 9000, [ORI]: 9500 }, f));
const sw = o => Object.assign({ kind: 'price-write', checked_at: iso(Date.now()), ok: true, detail: 'on:NYC' }, o);
const ask = (status, mins, o, v) => Object.assign({ id: 'w0', property_id: 'p1', field: 'price', asana_field: CUR, status, error: null, seen: null, asked_at: ago(mins), done_at: status === 'done' || status === 'failed' ? ago(mins) : null,
  value: Object.assign({ field: 'current', from: 2000000, to: 1900000, stage: 'Live' }, v) }, o);
const rows = o => Object.assign({ properties: [listing()], sync_state: [sw()], asana_writes: [], documents: [], contract: { last: null, tried: null, older: false } }, o);
const one = (o, f, asana) => ({ rows: rows({ properties: [listing(o, f, asana)] }) });
const PAGE = '/workspace/job/?listing=7-made-up-rd-2';

async function open(browser, opts) {
  opts = opts || {};
  const ctx = await browser.newContext({ viewport: opts.width === 390 ? { width: 390, height: 844 } : { width: 1280, height: 900 } });
  const page = await ctx.newPage(), errors = [], asks = [], contractReads = [], said = [], urls = [], T = opts.rows || rows();
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => said.push(m.text()));
  page.on('request', r => urls.push(r.url()));
  await page.addInitScript(() => {
    localStorage.setItem('gvc.props.session', JSON.stringify({ access_token: 't', refresh_token: 'r', expires_at: Date.now() + 1e8 }));
    localStorage.setItem('gvc.collapse.all', 'open');
    localStorage.setItem('gvc.walk.off', '1');
    delete window.showDirectoryPicker;
  });
  // a change already there when the page opens: asked about slowly, so the page comes to rest
  const still = T.asana_writes.some(w => w.status !== 'failed') || !!T.contract.tried && T.contract.tried.status === 'waiting';
  await page.addInitScript(ms => { window.__pricePollMs = ms; }, opts.poll || (still ? 60000 : 100));
  if (opts.as) await page.addInitScript(k => sessionStorage.setItem('gvc.viewas', k), opts.as);
  await page.route('**/rest/v1/**', async r => {
    const u = new URL(r.request().url()), table = u.pathname.split('/').pop().replace(/_seen$/, ''), m = r.request().method();
    const answer = (status, body) => r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (table === 'members') return answer(200, opts.members || [{ name: 'Owner Sample', initials: 'OS', role: 'owner' }]);
    if (table === 'contract_price') {
      contractReads.push(JSON.parse(r.request().postData() || '{}'));
      if (T.contractDown && T.contractDown-- > 0) return answer(503, { message: 'down' });
      if (T.contractSlow) await new Promise(res => setTimeout(res, T.contractSlow));
      if (T.contractFail) return answer(400, { code: 'PGRST202', message: 'no such function' });
      return answer(200, T.contract);
    }
    if (table === 'ask_price') {
      const b = JSON.parse(r.request().postData() || '{}');
      asks.push(b);
      if (opts.slow) await new Promise(res => setTimeout(res, opts.slow));
      if (T.lost) return T.lost === 500 ? answer(500, { message: 'internal words' }) : r.abort();
      if (T.fail) return answer(400, { code: 'P0001', message: T.fail });
      const kind = b.p_what === 'contract' ? 'contract' : 'price', value = Object.assign({ from: b.p_from, to: b.p_to, stage: T.properties[0].stage }, kind === 'price' ? { field: b.p_what } : {});
      const row = { id: 'w' + asks.length, property_id: 'p1', field: kind, status: 'waiting', error: null, seen: null, asked_at: iso(Date.now()), done_at: null, value };
      if (kind === 'price') T.asana_writes.unshift(row); else T.contract = Object.assign({}, T.contract, { tried: { to: b.p_to, from: b.p_from, status: 'waiting', error: null, seen: null, asked_at: row.asked_at, done_at: null } });
      return answer(200, row);
    }
    if (m !== 'GET') return answer(201, []);
    const eqs = [...u.searchParams].filter(([, v]) => /^eq\./.test(v)).map(([k, v]) => [k, v.slice(3)]);
    return answer(200, (Array.isArray(T[table]) ? T[table] : []).filter(row => eqs.every(([k, v]) => String(row[k]) === v)));
  });
  await page.route('**/auth/v1/user', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'u1', email: 'owner@example.com' }) }));
  await page.route('http://localhost:47610/**', r => r.abort());
  await page.goto(BASE + PAGE, { waitUntil: opts.soon ? 'load' : 'networkidle' });
  await page.waitForTimeout(200);
  return { page, errors, asks, contractReads, said, urls, ctx, T };
}

const txt = (p, sel) => p.$eval(sel, e => e.textContent.replace(/\s+/g, ' ').trim()).catch(() => null);
const has = (p, sel) => p.$$eval(sel, e => e.length);
const focusId = p => p.evaluate(() => document.activeElement && document.activeElement.id);
const wait = (p, ms) => p.waitForTimeout(ms || 250);
const isOpen = (p, k) => p.$eval('#' + k + 'Sheet', d => d.open).catch(() => false);
const says = (p, k) => p.$$eval('#' + k + 'Say p', l => l.map(e => e.textContent));
const sayIds = (p, k) => p.$$eval('#' + k + 'Say p', l => l.map(e => e.dataset.say).join());
const press = async (p, k) => { await p.click('#' + k + 'Save'); await wait(p); };
const noSideways = p => p.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth && [...document.querySelectorAll('dialog[open]')].every(d => d.scrollWidth <= d.clientWidth));
const heights = (p, sel) => p.$$eval(sel, l => l.map(e => Math.round(e.getBoundingClientRect().height)));
const shot = async (p, name, sel) => { if (process.env.SHOTS) { if (sel) await p.$eval(sel, e => e.scrollIntoView({ block: 'center' })); await p.screenshot({ path: path.join(process.env.SHOTS, name + '.png') }); } };
const NONE = 'Contract price: nothing saved from here to show. Asana may already have one.';
const savedText = (n, at) => 'Contract price: ' + n + ', last saved from here by Olly Ops on ' + day(at) + '. Asana isn\'t read back, so check there before you rely on it.';

/* the computer slept twenty minutes: the clock jumps, and every state the line then shows is kept in __seen */
const asleep = (p, sel) => p.evaluate(s => {
  const was = Date.now.bind(Date), look = () => { const e = document.querySelector(s), k = e && e.getAttribute('data-state'); if (k && window.__seen[window.__seen.length - 1] !== k) window.__seen.push(k); };
  window.__seen = []; new MutationObserver(look).observe(document.body, { childList: true, subtree: true, attributes: true }); Date.now = () => was() + 20 * 60000;
}, sel), seen = p => p.evaluate(() => window.__seen), LATER = 19 * 60000;

(async () => {
  const browser = await chromium.launch();
  let t, p;

  if (part('who')) {
    /* ---------- who: [the price's link, its disabled, "Preview only", the contract line, contract_price asked for] ---------- */
    const DEAL = () => rows({ properties: [listing({ stage: 'In contract' })], contract: { last: { to: 1913000, by: 'Olly Ops', at: ago(3000) }, tried: null, older: false } });
    const seen = async o => {
      const x = await open(browser, Object.assign({ rows: DEAL() }, o)), q = x.page;
      const got = [await has(q, '#priceBtn'), await has(q, '#priceBtn[disabled]'), await has(q, '#contractMain'), await has(q, '#contractBtn[disabled]'), x.contractReads.length > 0, (await q.content()).includes('1,913,000'), x.asks.length, x.errors.join()];
      await x.ctx.close(); return got;
    };
    const YES = [1, 0, 1, 0, true, true, 0, ''], SHOWN = [1, 1, 1, 1, true, true, 0, ''], NO = [0, 0, 0, 0, false, false, 0, ''];
    check('who: the owner', await seen({}), YES);
    check('who: an admin', await seen({ members: [{ name: 'Ad Min', role: 'admin' }] }), YES);
    check('who: ops in their market', await seen({ members: [{ name: 'Olly Ops', role: 'ops', market: 'NYC', markets: ['NYC'] }] }), YES);
    check('who: ops of another market', await seen({ members: [{ name: 'Olly Ops', role: 'ops', market: 'NJ', markets: ['NJ', 'FL'] }] }), NO);
    check('who: marketing', await seen({ members: [{ name: 'Mark Eting', role: 'marketing' }] }), NO);
    check('who: an agent', await seen({ members: [{ name: 'Katie Cook', role: 'team', market: 'NYC' }] }), NO);
    check('who: a site lead', await seen({ members: [{ name: 'Site Lead', role: 'site', market: 'NJ' }] }), NO);
    check('who: the shared sign-in', await seen({ members: [{ name: 'Shared', role: 'shared' }] }), NO);
    for (const [as, want] of [['admin', SHOWN], ['ops-nyc', SHOWN], ['ops-nj-fl', NO], ['marketing', NO], ['agent-nyc', NO], ['agent-nj', NO], ['site', NO]]) check('View as ' + as, await seen({ as }), want);
    t = await open(browser, { as: 'ops-nyc', rows: DEAL() }); p = t.page;
    check('View as: "Preview only", no form', [await txt(p, '#priceControl'), (await txt(p, '#contractMain')).endsWith('Change it Preview only'), await has(p, '#priceSheet, #contractSheet')], ['Change the price Preview only', true, 0]);
    await t.ctx.close();
    // an agent still sees the price, and nothing of a change on its way
    t = await open(browser, { members: [{ name: 'Katie Cook', role: 'team', market: 'NYC' }], rows: rows({ asana_writes: [ask('waiting', 1)] }) }); p = t.page;
    check('an agent: the price as Asana has it, no line', [await txt(p, '#price b'), await has(p, '#priceHost, #contractHost')], ['$2,000,000', 0]);
    await t.ctx.close();

    /* ---------- each stage ---------- */
    for (const [stage, link, line] of [['Pitch', 1, 0], ['Prep', 1, 0], ['Live', 1, 0], ['Accepted offer', 1, 1], ['In contract', 1, 1], ['Sold', 0, 1], ['Off market', 0, 0], ['Archived', 0, 0]]) {
      t = await open(browser, one({ stage })); p = t.page;
      check('stage: ' + stage, [await has(p, '#priceBtn'), await has(p, '#contractMain'), t.contractReads.length > 0, await has(p, '#page h1 [data-name]'), t.errors], [link, line, !!line, 1, []]);
      await t.ctx.close();
    }
    t = await open(browser, { rows: rows({ properties: [rental({ stage: 'In contract' })] }) }); p = t.page;
    check('a rental: the link, never a contract price', [await has(p, '#priceBtn'), await has(p, '#contractHost'), t.contractReads.length], [1, 0, 0]);
    await t.ctx.close();
    t = await open(browser, { rows: rows({ properties: [rental({ stage: 'Rented' })], asana_writes: [ask('done', 1, {}, { from: 9000, to: 8500 })] }) }); p = t.page;
    check('Rented: untouched', [await txt(p, '#price b'), await has(p, '#priceHost')], ['$9,000', 0]);
    await t.ctx.close();
    t = await open(browser, { rows: rows({ properties: [listing({ stage: 'Sold', core: { address: '7 Made Up Rd', closePrice: 1950000, facts: fact(2000000, 'Asana') } })], asana_writes: [ask('done', 1)] }) }); p = t.page;
    check('Sold: the closing price is untouched', [await txt(p, '#price'), await has(p, '#priceHost')], ['$1,950,000 asked $2,000,000', 0]);
    await t.ctx.close();

    /* ---------- not offered, with its sentence ---------- */
    const no = async (o, f, a, extra) => { const x = await open(browser, { rows: rows(Object.assign({ properties: [listing(o, f, a)] }, extra)), members: extra && extra.members }); const got = [await has(x.page, '#priceBtn'), await txt(x.page, '#priceNo'), x.errors.join()]; await x.ctx.close(); return got; };
    check('no: Sale/Rent blank', await no({}, { 'Sale/Rent': null }), [0, P.NO.blank, '']);
    check('no: both', await no({}, { 'Sale/Rent': 'For Sale or Rent' }), [0, P.NO.both, '']);
    check('no: down as a rental', await no({}, { 'Sale/Rent': 'For Rent' }), [0, P.NO.rental, '']);
    check('no: being built', await no({ stage: 'Prep', dev_project_id: 'd1' }, {}, { section: '🏗️TJ New Dev' }), [0, P.NO.building, '']);
    check('no: for an agent, no sentence', await no({}, { 'Sale/Rent': null }, {}, { members: [{ name: 'Katie Cook', role: 'team', market: 'NYC' }] }), [0, null, '']);
    check('no: switched off, no sentence', await no({}, { 'Sale/Rent': null }, {}, { sync_state: [] }), [0, null, '']);
    check('no: our purchase, no word', await no({ side: 'buy' }), [0, null, '']);
    check('no: no task, no word', await no({ asana_gid: null }), [0, null, '']);

    /* ---------- the switch ---------- */
    for (const [name, s] of [['no row', []], ['off', [sw({ detail: 'off' })]], ['another market', [sw({ detail: 'on:NJ' })]], ['the dates\' switch', [sw({ kind: 'fix-write' })]]]) {
      const r = DEAL(); r.sync_state = s; r.contract.tried = { to: 1890000, from: 1913000, status: 'failed', error: P.SAY.changed, seen: { v: 1900000 }, asked_at: ago(5), done_at: ago(5) };
      t = await open(browser, { rows: r }); p = t.page;
      check('switch ' + name + ': no link, the contract price still said, no button', [await has(p, '#priceBtn'), await txt(p, '#contractMain'), await has(p, '#contractHost button'), await txt(p, '#contractLine')], [0, savedText('$1,913,000', r.contract.last.at), 0, 'On ' + day(ago(5)) + ', Asana had $1,900,000. Nothing was changed.']);
      await t.ctx.close();
    }
    for (const [name, s, n] of [['off', [], 0], ['on', [sw()], 1], ['on, the app quiet', [sw({ checked_at: ago(40) })], 1]]) {
      const r = DEAL(); r.sync_state = s; r.contract = { last: null, tried: null, older: false };
      t = await open(browser, { rows: r }); check('no contract price saved yet, the switch ' + name, [await has(t.page, '#contractMain'), t.errors], [n, []]); await t.ctx.close();
    }
    { const r = DEAL(); r.sync_state = [sw({ checked_at: ago(40) })]; t = await open(browser, { rows: r }); p = t.page; }
    check('away: disabled, says why; the contract price the same', [await p.$eval('#priceBtn', b => b.disabled), await txt(p, '#priceAway'), await p.$eval('#priceBtn', b => b.getAttribute('aria-describedby')), await has(p, '#priceSheet, #contractSheet'), await has(p, '#contractMain'), await p.$eval('#contractBtn', b => [b.disabled, b.getAttribute('aria-describedby')]), await txt(p, '#contractAway'), t.errors],
      [true, FX.awaySays('the price'), 'priceAway', 0, 1, [true, 'contractAway'], FX.awaySays('the contract price'), []]);
    await t.ctx.close();
    t = await open(browser, { rows: rows({ properties: [listing({ stage: 'In contract' })], contractFail: true }) }); p = t.page;
    check('contract price unreadable: nothing is said of it', [await has(p, '#contractMain'), await txt(p, '#contractHost'), t.errors], [0, '', []]);
    await t.ctx.close();
  }

  if (part('forms')) {
    /* ---------- the price's form, at both widths, and by keyboard ---------- */
    for (const width of [390, 1280]) {
      const W = width + ': ';
      t = await open(browser, { width }); p = t.page;
      check(W + 'closed: beside the price, no sideways scroll', [await txt(p, '#priceBtn'), await p.evaluate(() => { const a = document.querySelector('#price b').getBoundingClientRect(), b = document.getElementById('priceBtn').getBoundingClientRect(); return b.top < a.bottom && b.bottom > a.top && b.left > a.right; }), await noSideways(p), (await heights(p, '#priceBtn'))[0] >= 44], ['Change the price', true, true, true]);
      await shot(p, 'price-link-' + width);
      await p.focus('#priceBtn'); await p.keyboard.press('Enter');
      check(W + 'open: focus on the heading; a sheet on a phone, a panel wider', [await focusId(p), await p.$eval('#priceSheet', d => [d.open, d.matches(':modal')]), await p.$eval('#priceBtn', b => b.getAttribute('aria-expanded')), width === 390 || await p.evaluate(() => document.getElementById('priceSheet').getBoundingClientRect().top >= document.getElementById('priceTop').getBoundingClientRect().bottom)], ['priceH', [true, width === 390], 'true', true]);
      check(W + 'the box holds what Asana has, and is labelled', [await p.getByLabel('Asking price', { exact: true }).inputValue(), await p.getByRole('dialog', { name: 'Change the price' }).count(), await sayIds(p, 'price'), await txt(p, '#priceErr')], ['$2,000,000', 1, 'tell,screen', '']);
      await p.keyboard.press('Tab');
      check(W + 'Tab goes to the box', await focusId(p), 'price-box');
      await p.fill('#price-box', '1.9m');
      check(W + 'the old and the new price, before the press', await says(p, 'price'), ['Asana\'s Current Price goes from $2,000,000 to $1,900,000.', 'Asana may add two steps: the price change email, for Ayuen, and the change in Results, for Jonathan.', 'An office screen that shows this listing shows the new price too.']);
      check(W + '44px in the form, no sideways scroll', [(await heights(p, '#price-box, #priceSave, #priceCancel')).every(h => h >= 44), await noSideways(p)], [true, true]);
      await shot(p, 'price-form-' + width);
      await p.fill('#price-box', '1,900,000.50');
      check(W + 'no word at the first key', await txt(p, '#priceErr'), '');
      await wait(p, 1200);
      check(W + 'a refusal once they stop: nothing promised, the typing kept', [await txt(p, '#priceErr'), await sayIds(p, 'price'), await p.inputValue('#price-box')], ['Leave off the cents.', 'tell,screen', '1,900,000.50']);
      await p.keyboard.press('Escape');
      check(W + 'Escape shuts it and gives the focus back', [await isOpen(p, 'price'), await focusId(p), await p.$eval('#priceBtn', b => b.getAttribute('aria-expanded'))], [false, 'priceBtn', 'false']);
      await p.click('#priceBtn'); await p.click('#priceCancel');
      check(W + 'Cancel too; nothing sent', [await isOpen(p, 'price'), await focusId(p), t.asks.length, t.errors], [false, 'priceBtn', 0, []]);

      // the question, asked once inside the form
      await p.click('#priceBtn'); await p.fill('#price-box', '190000'); await press(p, 'price');
      check(W + 'the question, in the form, before anything goes', [await txt(p, '#priceSureText'), await focusId(p), await p.$eval('#priceForm', f => f.hidden), await p.$eval('#priceSheet', d => d.getAttribute('role')), t.asks.length], ['Is $190,000 right? It was $2,000,000.', 'priceSureText', true, 'alertdialog', 0]);
      check(W + 'the question: 44px, no sideways scroll', [(await heights(p, '#priceYes, #priceBack')).every(h => h >= 44), await noSideways(p)], [true, true]);
      await p.keyboard.press('Escape');
      check(W + 'Escape goes back to the form, as typed', [await isOpen(p, 'price'), await p.$eval('#priceForm', f => f.hidden), await p.inputValue('#price-box'), await focusId(p), await p.$eval('#priceSheet', d => d.getAttribute('role'))], [true, false, '190000', 'priceH', null]);
      await press(p, 'price'); await p.click('#priceBack');
      await p.evaluate(() => { document.getElementById('priceSave').click(); document.getElementById('priceYes').click(); }); await wait(p);
      check(W + 'a double press is never a yes', [t.asks.length, await txt(p, '#priceSureText')], [0, 'Is $190,000 right? It was $2,000,000.']);
      await wait(p, 500); await p.click('#priceYes');
      await p.waitForSelector('#priceLine[data-state="waiting"]');
      check(W + 'Yes sends it, once', t.asks, [{ p_property: 'p1', p_what: 'current', p_from: 2000000, p_to: 190000 }]);
      await t.ctx.close();

      /* ---------- the contract price's form ---------- */
      const at = ago(3000);
      t = await open(browser, { width, rows: rows({ properties: [listing({ stage: 'In contract' })], contract: { last: { to: 1913000, by: 'Olly Ops', at }, tried: null, older: true } }) }); p = t.page;
      check(W + 'contract: the line under the dates', [await txt(p, '#contractMain'), await txt(p, '#contractBtn'), await p.evaluate(() => { const d = document.getElementById('fold-dates').getBoundingClientRect(), c = document.getElementById('contractHost').getBoundingClientRect(); return c.top >= d.bottom - 1; }), await noSideways(p), width === 1280 || (await heights(p, '#contractBtn'))[0] >= 44], [savedText('$1,913,000', at) + ' Change it', 'Change it', true, true, true]);
      await shot(p, 'contract-line-' + width, '#contractMain');
      await p.click('#contractBtn');
      check(W + 'contract: what it holds and says', [await p.getByLabel('Contract price', { exact: true }).inputValue(), await p.getByRole('dialog', { name: 'Change the contract price' }).count(), await focusId(p), await says(p, 'contract')],
        ['$1,913,000', 1, 'contractH', ['Asana may still have a price from before.', P.SEES, 'Asana may tell the people who follow this task.', 'To empty it, use Asana.']]);
      await p.fill('#contract-box', '1,920,000');
      check(W + 'contract: old and new', [(await says(p, 'contract'))[0], (await heights(p, '#contract-box, #contractSave, #contractCancel')).every(h => h >= 44), await noSideways(p)], ['Asana\'s Contract Price goes from $1,913,000 to $1,920,000.', true, true]);
      await shot(p, 'contract-form-' + width, '#contractSheet');
      // what was typed is nowhere but in the page
      const kept = await p.evaluate(() => JSON.stringify([Object.entries(localStorage), Object.entries(sessionStorage), location.href, document.title, document.cookie]));
      const leak = s => /1913000|1,913,000|1920000|1,920,000/.test(s);
      check(W + 'contract: in no storage, address, title or console', [leak(kept), leak(t.said.join()), t.urls.some(leak)], [false, false, false]);
      await p.keyboard.press('Escape');
      check(W + 'contract: Escape gives the focus back', [await isOpen(p, 'contract'), await focusId(p)], [false, 'contractBtn']);
      await p.click('#contractBtn'); await p.fill('#contract-box', '1,920,000'); await p.click('#contractSave');
      await p.waitForSelector('#contractLine[data-state="waiting"]');
      check(W + 'contract: one call; the line, focused; no button while it goes', [t.asks, await txt(p, '#contractLine'), await focusId(p), await has(p, '#contractBtn'), await txt(p, '#contractMain')],
        [[{ p_property: 'p1', p_what: 'contract', p_from: 1913000, p_to: 1920000 }], 'Saving $1,920,000 to Asana. This takes about a minute.', 'contractLine', 0, savedText('$1,913,000', at)]);
      const done = iso(Date.now());
      t.T.contract = { last: { to: 1920000, by: 'Olly Ops', at: done }, tried: null, older: true };
      await p.waitForSelector('#contractLine[data-state="saved"]');
      check(W + 'contract: landed, and said where a screen reader hears it', [await txt(p, '#contractMain'), await focusId(p), await has(p, '#contractBtn'), await txt(p, '#contractLineHost'), await p.$eval('#contractLineHost', e => e.getAttribute('role'))], [savedText('$1,920,000', done) + ' Change it', 'contractLine', 1, 'Saved to Asana.', 'status']);
      await p.emulateMedia({ media: 'print' });
      check(W + 'contract: not on paper', await p.$eval('#contractHost', e => e.getBoundingClientRect().height), 0);
      await p.emulateMedia({ media: 'screen' });
      await p.evaluate(() => GVC_JP.reload()); await wait(p, 600);
      check(W + 'contract: after a save and a reload, still nowhere else', [leak(await p.evaluate(() => JSON.stringify([Object.entries(localStorage), Object.entries(sessionStorage), location.href, document.title]))), leak(t.said.join()), t.urls.some(leak), t.errors], [false, false, false, []]);
      await t.ctx.close();

      /* ---------- a redraw, and a reload, keep what was typed ---------- */
      for (const [k, text] of [['price', '1,850,000'], ['contract', '1,870,000']]) {
        t = await open(browser, { width, rows: rows({ properties: [listing({ stage: 'In contract' })] }) }); p = t.page;
        await p.click('#' + k + 'Btn'); await p.fill('#' + k + '-box', text);
        await p.evaluate(() => GVC_JP.redraw()); await wait(p);
        check(W + k + ' redraw: open, as typed, still in the box', [await isOpen(p, k), await p.inputValue('#' + k + '-box'), await focusId(p), (await sayIds(p, k)).startsWith('change')], [true, text, k + '-box', true]);
        await p.evaluate(() => { GVC_JP.reload(); return GVC_JP.reload(); }); await wait(p, 900);
        check(W + k + ' two reloads: the same', [await isOpen(p, k), await p.inputValue('#' + k + '-box'), t.errors], [true, text, []]);
        await t.ctx.close();
      }
    }

    /* ---------- only one open; the other keeps its typing ---------- */
    t = await open(browser, { rows: rows({ properties: [listing({ stage: 'In contract' })] }) }); p = t.page;
    await p.click('#priceBtn');
    check('in a deal: what this price is', (await says(p, 'price'))[0], 'This is the asking price. The whole team sees it. The agreed price goes under Contract price.');
    await p.fill('#price-box', '1,850,000'); await p.click('#contractBtn');
    check('opening the other shuts this one', [await isOpen(p, 'price'), await isOpen(p, 'contract'), await p.inputValue('#contract-box'), await p.getByRole('dialog', { name: 'Save the contract price' }).count()], [false, true, '', 1]);
    await press(p, 'contract'); check('contract: nothing typed', [await txt(p, '#contractErr'), t.asks.length], ['Type the price.', 0]);
    await p.fill('#contract-box', '1,900,000');
    check('contract: none before', (await says(p, 'contract'))[0], 'Asana\'s Contract Price becomes $1,900,000, if it is blank there now.');
    await p.fill('#contract-box', '190,000'); await press(p, 'contract');
    check('contract: the question, beside the asking price', await txt(p, '#contractSureText'), 'Is $190,000 right? The asking price is $2,000,000.');
    await p.click('#contractBack'); await p.click('#priceBtn');
    check('and back: as it was typed', [await isOpen(p, 'contract'), await p.inputValue('#price-box')], [false, '1,850,000']);
    await p.click('#priceCancel'); await p.click('#priceBtn');
    check('after Cancel it starts again', [await p.inputValue('#price-box'), t.errors], ['$2,000,000', []]);
    await t.ctx.close();

    /* ---------- which field, and where the box starts ---------- */
    const starts = async (row, type) => { const x = await open(browser, { rows: rows({ properties: [row] }) }), q = x.page; const word = await txt(q, '#priceBtn'), none = await txt(q, '#priceNone'); await q.click('#priceBtn'); const at0 = await q.inputValue('#price-box'); await q.fill('#price-box', type); const s = await says(q, 'price'), ids = await sayIds(q, 'price'); await q.click('#priceSave'); await wait(q); const ask0 = x.asks[0] || await txt(q, '#priceSureText'); await x.ctx.close(); return { word, none, at0, s, ids, ask0 }; };
    let g = await starts(listing({}, { [CUR]: null }), '2,050,000');
    check('Active, Current blank: starts from the Original Price', [g.at0, g.s.slice(0, 2), g.ask0], ['$2,100,000', ['Asana\'s Current Price goes from blank to $2,050,000.', 'Asana\'s Current Price is blank. Its Original Price is $2,100,000.'], { p_property: 'p1', p_what: 'current', p_from: null, p_to: 2050000 }]);
    g = await starts(listing({}, { [CUR]: 0 }), '21000000');
    check('Current 0 is not filled in; a slip is asked about', [g.at0, g.ask0], ['$2,100,000', 'Is $21,000,000 right? It was $2,100,000.']);
    g = await starts(listing({ stage: 'Prep' }, { [CUR]: null }), '2,050,000');
    check('Prep, Current blank: the Original Price', [g.at0, g.ids, g.ask0.p_what, g.ask0.p_from], ['$2,100,000', 'change,tell,screen', 'original', 2100000]);
    g = await starts(listing({ stage: 'Prep' }), '1,950,000');
    check('Prep, Current filled: Current', [g.at0, g.ask0.p_what, g.ask0.p_from], ['$2,000,000', 'current', 2000000]);
    g = await starts(listing({ stage: 'Pitch' }, { [CUR]: null, [ORI]: null }), '2,050,000');
    check('no price at all', [g.word, g.none, g.at0, g.s[0], g.ask0.p_what, g.ask0.p_from], ['Set the price', 'Asking price: not set', '', 'Asana\'s Original Price goes from blank to $2,050,000.', 'original', null]);
    g = await starts(elliman(2050000), '1,900,000');
    check('on Elliman: it needs the change too', [g.at0, g.ids, g.s[1]], ['$2,000,000', 'change,elliman,tell', 'Elliman last showed $2,050,000. If it is listed there, change it there too: our website and the pieces follow Elliman. The Overview and the office screens keep Elliman\'s price.']);
    g = await starts(rental({ de_listing_id: 'e1', de: { price: 9100 }, core: { address: '7 Made Up Rd', rent: 9200, facts: fact(9100, 'DE') } }), '8,500');
    check('a typed rent on Elliman', [g.at0, g.s[1]], ['$9,000', 'Elliman last showed $9,100. If it is listed there, change it there too. The Overview and the office screens keep Elliman\'s price.']);

    /* ---------- the press ---------- */
    t = await open(browser, { slow: 500 }); p = t.page;
    await p.click('#priceBtn'); await press(p, 'price');
    check('nothing changed', [await txt(p, '#priceErr'), t.asks.length], ['Nothing has changed.', 0]);
    await p.fill('#price-box', '1,900,000');
    await p.click('#priceSave'); await p.evaluate(() => document.getElementById('priceForm') && document.getElementById('priceForm').requestSubmit());
    await p.waitForSelector('#priceLine[data-state="waiting"]');
    check('press: one call; the line, focused; the new price shows; no link while it goes', [t.asks.length, await txt(p, '#priceLine'), await focusId(p), await txt(p, '#price b'), await has(p, '#priceBtn'), await p.$eval('#priceLineHost', e => e.getAttribute('role'))],
      [1, 'Saving $1,900,000 to Asana. This takes about a minute.', 'priceLine', '$1,900,000', 0, 'status']);
    Object.assign(t.T.asana_writes[0], { status: 'done', done_at: iso(Date.now()) });
    await p.waitForSelector('#priceLine[data-state="done"]');
    check('done, not read back: says so; the next change starts from it', [await txt(p, '#priceLine'), await txt(p, '#price b'), await p.click('#priceBtn').then(() => p.inputValue('#price-box')), await sayIds(p, 'price')], ['Asana has $1,900,000. This page catches up in a minute or two.', '$1,900,000', '$1,900,000', 'tell,typo,screen']);
    t.T.properties[0] = listing({}, { [CUR]: 1900000 });
    await wait(p, 500);
    check('read back with a form open: it is left alone', [await isOpen(p, 'price'), await has(p, '#priceLine')], [true, 1]);
    await p.click('#priceCancel');
    await p.waitForFunction(() => !document.getElementById('priceLine') && document.getElementById('priceBtn'));
    check('read back: no line, the link is back', [await txt(p, '#price b'), t.asks.length, t.errors], ['$1,900,000', 1, []]);
    await t.ctx.close();

    /* ---------- the database's refusals ---------- */
    t = await open(browser, { rows: rows({ properties: [listing({ stage: 'In contract' })] }) }); p = t.page;
    for (const k of ['price', 'contract']) {
      await p.click('#' + k + 'Btn'); await p.fill('#' + k + '-box', '1,900,000');
      for (const code of Object.keys(P.SAID).concat('busy with the stage', 'busy with the name', 'something odd')) {
        t.T.fail = code; await press(p, k);
        check(k + ', database: ' + code, [await txt(p, '#' + k + 'Err'), await p.inputValue('#' + k + '-box'), await isOpen(p, k), await p.$eval('#' + k + 'Save', b => b.disabled)], [P.said({ message: code, status: 400 }), '1,900,000', true, false]);
      }
    }
    check('each was one call', [t.asks.length, t.errors], [2 * (Object.keys(P.SAID).length + 3), []]);
    await t.ctx.close();
    for (const k of ['price', 'contract']) {
      t = await open(browser, { slow: 600, rows: rows({ properties: [listing({ stage: 'In contract' })], fail: 'changed' }) }); p = t.page;
      await p.click('#' + k + 'Btn'); await p.fill('#' + k + '-box', '1,900,000'); await p.click('#' + k + 'Save');
      await p.evaluate(() => GVC_JP.redraw());
      await p.waitForFunction(x => { const e = document.getElementById(x + 'Err'); return e && e.textContent; }, k);
      check(k + ', refused after a redraw: the form comes back with the reason and the typing', [await txt(p, '#' + k + 'Err'), await p.inputValue('#' + k + '-box'), t.asks.length, t.errors], [P.SAID.changed, '1,900,000', 1, []]);
      await t.ctx.close();
    }
    /* ---------- an answer that never came, and no internet ---------- */
    t = await open(browser, { rows: rows({ properties: [listing({ stage: 'In contract' })] }) }); p = t.page;
    for (const k of ['price', 'contract']) {
      await p.click('#' + k + 'Btn'); await p.fill('#' + k + '-box', '1,900,000');
      for (const lost of [500, 'dropped']) { t.T.lost = lost; await press(p, k); check(k + ', no answer (' + lost + '): it may have been sent, and the typing stays', [await txt(p, '#' + k + 'Err'), await p.inputValue('#' + k + '-box')], ['No answer came back, so it may have been sent. Load the page again to see.', '1,900,000']); }
      const n = t.asks.length; await t.ctx.setOffline(true); await press(p, k); await t.ctx.setOffline(false);
      check(k + ', offline: said so, and tried once (the mock sees the try; the browser has no network to send it on)', [await txt(p, '#' + k + 'Err'), t.asks.length - n], ['You\'re offline. Connect to the internet, then try again.', 1]);
    }
    check('no answer: nothing was sent twice by itself', [t.asks.length, t.errors], [6, []]);
    await t.ctx.close();
    /* ---------- a slow or failing answer about the contract price ---------- */
    const kept = { last: { to: 1913000, by: 'Olly Ops', at: ago(3000) }, tried: null, older: false };
    t = await open(browser, { soon: true, rows: rows({ properties: [listing({ stage: 'In contract' })], contract: kept, contractSlow: 7000 }) }); p = t.page;
    await p.waitForSelector('#priceBtn', { timeout: 6000 }).catch(() => {});
    check('contract slow: the asking price doesn\'t wait for it', [await has(p, '#priceBtn'), await has(p, '#contractMain')], [1, 0]);
    await p.waitForSelector('#contractMain', { timeout: 9000 }).catch(() => {});
    check('contract slow: drawn when it comes', [await has(p, '#contractBtn'), t.errors], [1, []]);
    await t.ctx.close();
    t = await open(browser, { rows: rows({ properties: [listing({ stage: 'In contract' })], contract: kept, contractDown: 1 }) }); p = t.page;
    await p.waitForSelector('#contractMain', { timeout: 5000 }).catch(() => {});
    check('contract: asked once more after the database was down', [await has(p, '#contractMain'), t.contractReads.length], [1, 2]);
    t.T.contractFail = true; await p.click('#contractBtn'); await p.fill('#contract-box', '1,870,000'); await p.evaluate(() => GVC_JP.reload()); await wait(p, 600);
    check('contract: unreadable on a reload, what was known and typed stays', [await txt(p, '#contractMain'), await p.inputValue('#contract-box')], [savedText('$1,913,000', kept.last.at) + ' Change it', '1,870,000']);
    await t.ctx.close();
    // the computer slept while one was on its way
    for (const sent of [true, false]) {
      t = await open(browser, { poll: 700, rows: rows({ asana_writes: [ask('waiting', 1)] }) }); p = t.page;
      await p.waitForSelector('#priceLine[data-state="waiting"]');
      if (sent) Object.assign(t.T.asana_writes[0], { status: 'done', done_at: iso(Date.now() + LATER) });
      await asleep(p, '#priceLine'); await p.waitForSelector('#priceLine[data-state="' + (sent ? 'done' : 'old') + '"]');
      check('slept: ' + (sent ? 'sent meanwhile, so never said to be late' : 'never sent, and said only once it was read again'), [(await seen(p)).filter(k => k !== 'waiting'), t.errors], [[sent ? 'done' : 'old'], []]);
      await t.ctx.close();
      t = await open(browser, { poll: 700, rows: rows({ properties: [listing({ stage: 'In contract' })], contract: { last: null, tried: { to: 1890000, from: null, status: 'waiting', error: null, seen: null, asked_at: ago(1), done_at: null }, older: false } }) }); p = t.page;
      await p.waitForSelector('#contractLine[data-state="waiting"]');
      if (sent) t.T.contract = { last: { to: 1890000, by: 'Olly Ops', at: iso(Date.now() + LATER) }, tried: null, older: false };
      await asleep(p, '#contractLine'); await p.waitForSelector('#contractLine[data-state="' + (sent ? 'saved' : 'old') + '"]');
      check('slept, contract: ' + (sent ? 'the same' : 'the same when it never went'), [(await seen(p)).filter(k => k !== 'waiting'), t.errors], [[sent ? 'saved' : 'old'], []]);
      await t.ctx.close();
    }
    // typed, gone on to another box, and the page draws itself again: the cursor never comes back to the price
    t = await open(browser, {}); p = t.page;
    await p.click('#priceBtn'); await p.fill('#price-box', '1,900,000');
    await p.evaluate(() => { const i = document.createElement('input'); i.id = 'zz'; document.getElementById('page').append(i); i.focus(); });
    await p.evaluate(() => GVC_JP.redraw()); await wait(p);
    check('a redraw while typing elsewhere leaves the cursor out of the price', [await isOpen(p, 'price'), await p.inputValue('#price-box'), await focusId(p) === 'price-box'], [true, '1,900,000', false]);
    await t.ctx.close();
    // the page reads the listing again on a slow line: the form never goes away
    t = await open(browser, { slow: 400 }); p = t.page;
    await p.click('#priceBtn'); await p.fill('#price-box', '1,900,000');
    await p.evaluate(() => { window.__gone = 0; const f = () => { if (document.getElementById('priceHost') && !document.getElementById('price-box')) window.__gone++; }; new MutationObserver(f).observe(document.body, { childList: true, subtree: true }); return GVC_JP.reload(); }); await wait(p, 900);
    check('a slow reload never takes the form away', [await p.evaluate(() => window.__gone), await p.inputValue('#price-box'), await focusId(p), t.errors], [0, '1,900,000', 'price-box', []]);
    await t.ctx.close();
    // saved while the page is reading the listing again
    t = await open(browser, { slow: 400 }); p = t.page;
    await p.click('#priceBtn'); await p.fill('#price-box', '1,900,000'); await p.click('#priceSave'); await p.evaluate(() => { GVC_JP.reload(); });
    await p.waitForSelector('#priceLine[data-state="waiting"]');
    check('a save across a reload', [await txt(p, '#price b'), t.asks.length, await isOpen(p, 'price'), t.errors], ['$1,900,000', 1, false, []]);
    await t.ctx.close();
    // Asana's price changed while one was being typed
    t = await open(browser, {}); p = t.page;
    await p.click('#priceBtn'); await p.fill('#price-box', '1,900,000');
    t.T.properties[0] = listing({}, { [CUR]: 1980000 });
    await p.evaluate(() => GVC_JP.reload()); await wait(p, 600);
    check('changed meanwhile: said, and the form names the new one', [await txt(p, '#priceErr'), (await says(p, 'price'))[0]], [P.SINCE.changed, 'Asana\'s Current Price goes from $1,980,000 to $1,900,000.']);
    await t.ctx.close();
  }

  if (part('states')) {
    /* ---------- what an earlier change says: [state, text, the large price, the act, the link] ---------- */
    const line = async (w, row) => { const x = await open(browser, { rows: rows({ asana_writes: [].concat(w), properties: [row || listing()] }) }), q = x.page;
      const got = [await q.$eval('#priceLine', e => e.getAttribute('data-state')).catch(() => null), await txt(q, '#priceLine'), await txt(q, '#price b'), await txt(q, '#priceAct'), await has(q, '#priceBtn'), x.errors.join()]; await x.ctx.close(); return got; };
    check('line: waiting', await line(ask('waiting', 1)), ['waiting', 'Saving $1,900,000 to Asana. This takes about a minute.', '$1,900,000', null, 0, '']);
    check('line: done, not read back', await line(ask('done', 1)), ['done', 'Asana has $1,900,000. This page catches up in a minute or two.', '$1,900,000', null, 1, '']);
    check('line: read back', await line(ask('done', 1), listing({}, { [CUR]: 1900000 })), [null, null, '$1,900,000', null, 1, '']);
    check('line: waited too long, never shown as the price', await line(ask('waiting', 20)), ['old', '$1,900,000 was not sent. Matt\'s computer may have been off. Save it again.', '$2,000,000', null, 1, '']);
    check('line: unclear', await line(ask('failed', 5, { error: P.SAY.maybe })), ['unsure', 'Asana may or may not have $1,900,000. Check there before you try again.', '$2,000,000', null, 1, '']);
    check('line: refused', await line(ask('failed', 5, { error: P.SAY.cap })), ['failed', '$1,900,000 was not saved: that is all the changes for today. Change it in Asana. Nothing changed.', '$2,000,000', null, 1, '']);
    check('line: a day old says nothing', (await line(ask('failed', 1500, { error: P.SAY.cap })))[0], null);
    check('line: one for a task it had before', await line(ask('waiting', 1, { task_gid: '899' })), [null, null, '$2,000,000', null, 1, '']);
    check('line: an older kind of row is no ask', await line(ask('waiting', 1, { value: 1900000 })), [null, null, '$2,000,000', null, 1, '']);
    const newer = ask('failed', 5, { error: P.SAY.changed, seen: { v: 1950000 } });
    check('line: newer in Asana, not read yet: no button', await line(newer), ['newer', 'On ' + day(ago(5)) + ', Asana had $1,950,000. Nothing was changed.', '$2,000,000', null, 1, '']);
    t = await open(browser, { rows: rows({ asana_writes: [newer], properties: [listing({}, { [CUR]: 1950000 })] }) }); p = t.page;
    await p.click('#priceAct');
    check('newer: its button opens the form with that price, and sends nothing', [await isOpen(p, 'price'), await p.inputValue('#price-box'), (await says(p, 'price'))[0], t.asks.length, await p.$eval('#priceAct', b => b.getAttribute('aria-expanded'))], [true, '$1,900,000', 'Asana\'s Current Price goes from $1,950,000 to $1,900,000.', 0, 'true']);
    await p.keyboard.press('Escape'); check('newer: the focus goes back to that button', await focusId(p), 'priceAct');
    await p.click('#priceAct'); await press(p, 'price');
    check('newer: the press is the person\'s', [t.asks, t.errors], [[{ p_property: 'p1', p_what: 'current', p_from: 1950000, p_to: 1900000 }], []]);
    await t.ctx.close();
    t = await open(browser, { as: 'admin', rows: rows({ asana_writes: [newer], properties: [listing({}, { [CUR]: 1950000 })] }) }); p = t.page;
    check('newer, View as: shut', [await p.$eval('#priceAct', b => b.disabled), (await txt(p, '#priceLine')).endsWith('Preview only')], [true, true]);
    await t.ctx.close();

    /* ---------- a price that isn't Asana's stays: [the large price, the line under it, the status line] ---------- */
    const aside = async (row, w, o) => { const x = await open(browser, Object.assign({ rows: rows(Object.assign({ properties: [row], asana_writes: w ? [w] : [] }, o && o.rows)) }, o && o.opts)), q = x.page; const got = [await txt(q, '#price b'), await txt(q, '#priceAside'), await txt(q, '#priceLine'), x.errors.join()]; await x.ctx.close(); return got; };
    const EL = 'Asana has $2,000,000. This page shows the last price from Elliman, $2,050,000.';
    check('Elliman\'s price', await aside(elliman(2050000)), ['$2,050,000', EL, null, '']);
    check('Elliman\'s price, none of the job\'s own', await aside(elliman(2050000, { core: { address: '7 Made Up Rd' } })), ['$2,050,000', EL, null, '']);
    check('Elliman\'s price, the switch off', await aside(elliman(2050000), null, { rows: { sync_state: [] } }), ['$2,050,000', EL, null, '']);
    check('Elliman\'s price, for an agent', await aside(elliman(2050000), null, { opts: { members: [{ name: 'Katie Cook', role: 'team', market: 'NYC' }] } }), ['$2,050,000', null, null, '']);
    check('the two agree', await aside(elliman(2000000)), ['$2,000,000', null, null, '']);
    check('Elliman\'s price, a change on its way', await aside(elliman(2050000), ask('waiting', 1)), ['$2,050,000', EL, 'Saving $1,900,000 to Asana. This takes about a minute.', '']);
    check('Elliman\'s price, a change landed: one line, and no word of catching up', await aside(elliman(2050000), ask('done', 1)), ['$2,050,000', 'Asana has $1,900,000. This page shows the last price from Elliman, $2,050,000.', null, '']);
    check('a typed rent', await aside(rental({ core: { address: '7 Made Up Rd', rent: 9200, facts: fact(9000, 'Asana') } }), ask('waiting', 1, {}, { from: 9000, to: 8500 })), ['$9,200', 'Asana has $9,000. The rent typed here, $9,200, shows first.', 'Saving $8,500 to Asana. This takes about a minute.', '']);
    check('a rent read from Asana\'s price', await aside(rental(), ask('waiting', 1, {}, { from: 9000, to: 8500 })), ['$8,500', null, 'Saving $8,500 to Asana. This takes about a minute.', '']);
    check('a closed deal on Elliman', await aside(elliman(2050000, { stage: 'Sold' })), ['$2,050,000', null, null, '']);
    t = await open(browser, { rows: rows({ properties: [listing({}, { [CUR]: null, [ORI]: null })], asana_writes: [ask('waiting', 1, {}, { from: null })] }) }); p = t.page;
    check('none before, one on its way: it shows', [await txt(p, '#price b'), await has(p, '#priceNone')], ['$1,900,000', 0]);
    await t.ctx.close();

    /* ---------- the contract price's line in each state ---------- */
    const last = { to: 1913000, by: 'Olly Ops', at: ago(3000) }, tried = o => Object.assign({ to: 1890000, from: 1913000, status: 'failed', error: null, seen: null, asked_at: ago(5), done_at: ago(5) }, o);
    const cl = async c => { const x = await open(browser, { rows: rows({ properties: [listing({ stage: 'Accepted offer' })], contract: Object.assign({ last: null, tried: null, older: false }, c) }) }), q = x.page;
      const got = [await txt(q, '#contractMain'), await q.$eval('#contractLine', e => e.getAttribute('data-state')).catch(() => null), await txt(q, '#contractLine'), await txt(q, '#contractAct'), x.errors.join()]; await x.ctx.close(); return got; };
    const SAVED = savedText('$1,913,000', last.at);
    check('contract: nothing', await cl({}), [NONE + ' Save it', null, null, null, '']);
    check('contract: saved', await cl({ last }), [SAVED + ' Change it', null, null, null, '']);
    check('contract: a try on its way never replaces it', await cl({ last, tried: tried({ status: 'waiting', done_at: null }) }), [SAVED, 'waiting', 'Saving $1,890,000 to Asana. This takes about a minute.', null, '']);
    check('contract: waited too long', await cl({ last, tried: tried({ status: 'waiting', asked_at: ago(20), done_at: null }) }), [SAVED + ' Change it', 'old', '$1,890,000 was not sent. Matt\'s computer may have been off. Save it again.', null, '']);
    check('contract: unclear, past a day', await cl({ tried: tried({ error: P.SAY.maybe, asked_at: ago(3000) }) }), [NONE + ' Save it', 'unsure', 'Asana may or may not have $1,890,000. Check there before you try again.', null, '']);
    check('contract: refused', await cl({ last, tried: tried({ error: P.SAY.cap }) }), [SAVED + ' Change it', 'failed', '$1,890,000 was not saved: that is all the changes for today. Change it in Asana. Nothing changed.', null, '']);
    check('contract: newer in Asana', await cl({ last, tried: tried({ error: P.SAY.changed, seen: { v: 1900000 } }) }), [SAVED + ' Change it', 'newer', 'On ' + day(ago(5)) + ', Asana had $1,900,000. Nothing was changed. Change it to $1,890,000', 'Change it to $1,890,000', '']);
    t = await open(browser, { rows: rows({ properties: [listing({ stage: 'Sold' })], contract: { last, tried: tried({ error: P.SAY.changed, seen: { v: null } }), older: false } }) }); p = t.page;
    await p.click('#contractAct');
    check('contract: empty in Asana; its button fills the form and sends nothing', [await p.inputValue('#contract-box'), (await says(p, 'contract'))[0], t.asks.length], ['$1,890,000', 'Asana\'s Contract Price becomes $1,890,000, if it is blank there now.', 0]);
    await press(p, 'contract');
    check('contract: sent from what Asana held, at Sold too', [t.asks, t.errors], [[{ p_property: 'p1', p_what: 'contract', p_from: null, p_to: 1890000 }], []]);
    await t.ctx.close();

    /* ---------- the words ---------- */
    t = await open(browser, { rows: rows({ properties: [elliman(2050000, { stage: 'In contract' })], contract: { last, tried: null, older: true } }) }); p = t.page;
    await p.click('#priceBtn'); await p.fill('#price-box', '1,900,000');
    const words = [await txt(p, '#priceHost'), await txt(p, '#contractHost')]; await p.click('#contractBtn'); words.push(await txt(p, '#contractHost'));
    check('never "DE", the app\'s own name or a check\'s code', /\bDE\b|helper|\bM\d+\b/.test(words.join(' ')), false);
    await t.ctx.close();
  }

  await browser.close();
  console.log('\n' + pass + ' passed, ' + failures.length + ' failed');
  failures.forEach(f => console.log('  FAIL ' + f));
  process.exit(failures.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
