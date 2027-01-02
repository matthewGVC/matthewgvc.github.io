/* ============================================================
   "Fix the address" on a listing's page (assets/js/job-page/address-ask.js). Supabase and the desktop app are mocked by
   request interception; made-up rows and names; every ask_name call is captured and nothing real is reached.

     BASE=http://127.0.0.1:8096 node scripts/test-address-page.js      SHOTS=<folder> also saves screenshots
   ============================================================ */
'use strict';

const path = require('path');
const { chromium } = require('playwright');
const F = require('../assets/js/address-fix.js'), FX = require('../assets/js/asana-fix.js');
const BASE = process.env.BASE || 'http://localhost:8080';

let pass = 0;
const failures = [];
function check(name, got, want) {
  if (JSON.stringify(got) === JSON.stringify(want)) { pass++; return; }
  failures.push(name + '\n      expected ' + JSON.stringify(want) + '\n      got      ' + JSON.stringify(got));
}

const NAME = '7 Made Up Rd - 2', NY = 'GVC - New York/Building Information/';
const iso = ms => new Date(ms).toISOString();
const ago = m => iso(Date.now() - m * 60000);
const listing = (o, asana) => Object.assign({ id: 'p1', slug: '7-made-up-rd-2', label: '7 Made Up Rd 2', kind: 'sale', market: 'NYC', stage: 'Live', stage_source: 'Asana', version: 1, place_id: 'pl1',
  core: { address: '7 Made Up Rd', unit: '2', neighborhood: 'Testville' }, drive_folder: NY + '7 Made Up Rd/2', folder_state: 'linked', asana_gid: '900',
  asana: Object.assign({ gid: '900', name: NAME, permalink: 'https://app.asana.com/0/1/900', fields: {} }, asana) }, o);
const sw = o => Object.assign({ kind: 'name-write', checked_at: iso(Date.now()), ok: true, detail: 'on:NYC' }, o);
const ask = (status, mins, o) => Object.assign({ id: 'w1', property_id: 'p1', field: 'name', asana_field: 'Name', status, error: null, asked_at: ago(mins),
  done_at: status === 'done' || status === 'failed' ? ago(mins) : null, value: { from: NAME, to: '7 Made Up Rd - 3', address: '7 Made Up Rd', unit: '3' } }, o);
const rows = o => Object.assign({ properties: [listing()], sync_state: [sw()], asana_writes: [], documents: [] }, o);
const PAGE = '/workspace/job/?listing=7-made-up-rd-2';

async function open(browser, opts) {
  opts = opts || {};
  const ctx = await browser.newContext({ viewport: opts.width === 390 ? { width: 390, height: 844 } : { width: 1280, height: 900 } });
  const page = await ctx.newPage(), errors = [], asks = [], T = opts.rows || rows();
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(() => {
    localStorage.setItem('gvc.props.session', JSON.stringify({ access_token: 't', refresh_token: 'r', expires_at: Date.now() + 1e8 }));
    localStorage.setItem('gvc.collapse.all', 'open');
    delete window.showDirectoryPicker;
    window.__addressPollMs = 100;
  });
  if (opts.poll) await page.addInitScript(ms => { window.__addressPollMs = ms; }, opts.poll);
  if (opts.as) await page.addInitScript(k => sessionStorage.setItem('gvc.viewas', k), opts.as);
  await page.route('**/rest/v1/**', async r => {
    const u = new URL(r.request().url()), table = u.pathname.split('/').pop().replace(/_seen$/, ''), m = r.request().method();
    const answer = (status, body) => r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (table === 'members') return answer(200, opts.members || [{ name: 'Owner Sample', initials: 'OS', role: 'owner' }]);
    if (table === 'ask_name') {
      const body = JSON.parse(r.request().postData() || '{}');
      asks.push(body);
      if (opts.slow) await new Promise(res => setTimeout(res, opts.slow));
      if (T.fail) return answer(400, { code: 'P0001', message: T.fail });
      const row = ask('waiting', 0, { id: 'w' + asks.length, value: { from: body.p_from, to: body.p_to, address: body.p_address, unit: body.p_unit } });
      T.asana_writes.unshift(row);
      return answer(200, row);
    }
    if (m !== 'GET') return answer(201, []);
    // the form's own read of the other deals on the home
    if (table === 'properties' && u.searchParams.get('select') === 'id' && u.searchParams.get('place_id')) {
      if (opts.placeFail) return answer(400, { message: 'no' });
      if (opts.placeHold) await new Promise(res => setTimeout(res, opts.placeHold));
    }
    const eqs = [...u.searchParams].filter(([, v]) => /^eq\./.test(v)).map(([k, v]) => [k, v.slice(3)]);
    return answer(200, (T[table] || []).filter(row => eqs.every(([k, v]) => String(row[k]) === v)));
  });
  await page.route('**/auth/v1/user', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'u1', email: 'owner@example.com' }) }));
  await page.route('http://localhost:47610/**', r => r.abort());
  await page.goto(BASE + PAGE, { waitUntil: 'networkidle' });
  await page.waitForTimeout(200);
  return { page, errors, asks, ctx, T };
}

const txt = (p, sel) => p.$eval(sel, e => e.textContent.replace(/\s+/g, ' ').trim()).catch(() => null);
const has = (p, sel) => p.$$eval(sel, e => e.length);
const focusId = p => p.evaluate(() => document.activeElement && document.activeElement.id);
const wait = (p, ms) => p.waitForTimeout(ms || 250);
const start = async p => { await p.click('#addrBtn'); await p.waitForFunction(() => { const b = document.getElementById('addrSave'); return b && (!b.disabled || document.getElementById('addrErr').textContent); }); };
const type = async (p, street, unit) => { if (street !== null) await p.fill('#ad-street', street); if (unit !== null && unit !== undefined) await p.fill('#ad-unit', unit); };
const press = async p => { await p.click('#addrSave'); await wait(p); };
const noSideways = p => p.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth && [...document.querySelectorAll('#addrSheet[open]')].every(d => d.scrollWidth <= d.clientWidth));
const heights = (p, sel) => p.$$eval(sel, l => l.map(e => Math.round(e.getBoundingClientRect().height)));
const shot = async (p, name) => { if (process.env.SHOTS) { await p.screenshot({ path: path.join(process.env.SHOTS, name + '.png') }); } };

/* the computer slept twenty minutes: the clock jumps, and every state the line then shows is kept in __seen */
const asleep = (p, sel) => p.evaluate(s => {
  const was = Date.now.bind(Date), look = () => { const e = document.querySelector(s), k = e && e.getAttribute('data-state'); if (k && window.__seen[window.__seen.length - 1] !== k) window.__seen.push(k); };
  window.__seen = []; new MutationObserver(look).observe(document.body, { childList: true, subtree: true, attributes: true }); Date.now = () => was() + 20 * 60000;
}, sel), states = p => p.evaluate(() => window.__seen), LATER = 19 * 60000;

(async () => {
  const browser = await chromium.launch();
  let t, p;

  /* ---------- who sees it ---------- */
  const seen = async (o) => { const x = await open(browser, o); const got = [await has(x.page, '#addrBtn'), x.errors.join()]; if (!o.elsewhere && !(await has(x.page, '#page h1 [data-name]'))) got.push('no listing drawn'); await x.ctx.close(); return got; };
  const YES = [1, ''], NO = [0, ''];
  const one = (o, asana) => ({ rows: rows({ properties: [listing(o, asana)] }) });
  check('who: the owner', await seen({}), YES);
  check('who: an admin', await seen({ members: [{ name: 'Ad Min', role: 'admin' }] }), YES);
  check('who: ops in their market', await seen({ members: [{ name: 'Olly Ops', role: 'ops', market: 'NYC' }] }), YES);
  check('who: ops of another market', await seen({ members: [{ name: 'Olly Ops', role: 'ops', market: 'NJ', markets: ['NJ', 'FL'] }], elsewhere: true }), NO);
  check('who: an agent', await seen({ members: [{ name: 'Katie Cook', role: 'team', market: 'NYC' }] }), NO);
  check('who: a pitch that is a listing', await seen(one({ stage: 'Pitch' })), YES);
  check('switch: no row', await seen({ rows: rows({ sync_state: [] }) }), NO);
  check('switch: off', await seen({ rows: rows({ sync_state: [sw({ detail: 'off' })] }) }), NO);
  check('switch: another market only', await seen({ rows: rows({ sync_state: [sw({ detail: 'on:NJ' })] }) }), NO);
  check('switch: the dates switch is not this one', await seen({ rows: rows({ sync_state: [sw({ kind: 'fix-write' })] }) }), NO);
  check('listing: off the market', await seen(one({ stage: 'Off market' })), NO);
  check('listing: a development\'s home', await seen(one({ dev_project_id: 'd1' })), NO);
  check('listing: our purchase', await seen(one({ side: 'buy' })), NO);
  check('listing: a name that says more', await seen(one({}, { name: '7 Made Up Rd (House 2)' })), NO);
  check('listing: no task', await seen(one({ asana_gid: null })), NO);

  t = await open(browser, { rows: rows({ sync_state: [sw({ checked_at: ago(40) })] }) }); p = t.page;
  check('quiet app: disabled, says why', [await p.$eval('#addrBtn', b => b.disabled), await txt(p, '#addrAway'), await p.$eval('#addrBtn', b => b.getAttribute('aria-describedby')), await has(p, '#addrSheet'), t.errors],
    [true, FX.awaySays('the address'), 'addrAway', 0, []]);
  await t.ctx.close();
  t = await open(browser, { as: 'ops-nyc' }); p = t.page;
  check('View as: disabled, "Preview only", no form', [await p.$eval('#addrBtn', b => b.disabled), await txt(p, '#addrControl'), await has(p, '#addrSheet'), t.asks, t.errors], [true, 'Fix the address Preview only', 0, [], []]);
  await t.ctx.close();
  t = await open(browser, { as: 'agent-nyc' }); check('View as an agent: nothing', await has(t.page, '#addrHost'), 0); await t.ctx.close();

  /* ---------- the form, at both widths, and by keyboard ---------- */
  for (const width of [390, 1280]) {
    const W = width + ': ';
    t = await open(browser, { width, rows: rows({ documents: [{ property_id: 'p1', tool: 'showsheet', version: 1, built_from: {}, built_at: ago(3000), output: {} }] }) }); p = t.page;
    check(W + 'closed: under the name, above the fold, no sideways scroll', [await txt(p, '#addrBtn'), await p.evaluate(() => { const a = document.querySelector('#page h1').getBoundingClientRect(), b = document.getElementById('addrBtn').getBoundingClientRect(); return b.top >= a.bottom - 2 && b.bottom < window.innerHeight; }), await noSideways(p)],
      ['Fix the address', true, true]);
    check(W + 'closed: 44px target', (await heights(p, '#addrBtn'))[0] >= 44, true);
    await shot(p, 'address-closed-' + width);
    await p.focus('#addrBtn'); await p.keyboard.press('Enter');
    await p.waitForFunction(() => !document.getElementById('addrSave').disabled);
    check(W + 'open: focus on the heading; a sheet on a phone, a panel wider', [await focusId(p), await p.$eval('#addrSheet', d => [d.open, d.matches(':modal')]), await p.$eval('#addrBtn', b => b.getAttribute('aria-expanded'))],
      ['addrH', [true, width === 390], 'true']);
    check(W + 'the boxes hold what Asana has, and are labelled', [await p.getByLabel('Street', { exact: true }).inputValue(), await p.getByLabel('Unit', { exact: true }).inputValue(), await p.getByRole('dialog', { name: 'Fix the address' }).count(), await txt(p, '#addrSay'), await txt(p, '#addrErr')],
      ['7 Made Up Rd', '2', 1, '', '']);
    await p.keyboard.press('Tab'); const at1 = await focusId(p); await p.keyboard.press('Tab');
    check(W + 'Tab goes Street, Unit', [at1, await focusId(p)], ['ad-street', 'ad-unit']);
    await type(p, '97 Made Up Rd', '2');
    check(W + 'what the press does', await p.$$eval('#addrSay p', l => l.map(e => e.textContent)), ['Asana\'s name changes from ' + NAME + ' to 97 Made Up Rd - 2.', F.FOLDER.stays, 'Asana may tell the people who follow this task. If we already have a home at that address, nothing is changed and this page says so.', 'Its pieces keep the old address until they are made again.']);
    check(W + '44px targets in the form, no sideways scroll', [(await heights(p, '#ad-street, #ad-unit, #addrSave, #addrCancel')).every(h => h >= 44), await noSideways(p)], [true, true]);
    await shot(p, 'address-open-' + width);
    await type(p, '97 Made Up Rd', 'Rear');
    await wait(p, 1200);
    check(W + 'a refusal, once they stop: nothing promised, the typing kept', [await txt(p, '#addrErr'), await txt(p, '#addrSay'), await p.inputValue('#ad-unit'), await p.$eval('#addrErr', e => e.getAttribute('role'))], [F.NO.unit, '', 'Rear', 'alert']);
    await shot(p, 'address-refusal-' + width);
    await p.keyboard.press('Escape'); await wait(p);
    check(W + 'Escape shuts it and gives the focus back', [await p.$eval('#addrSheet', d => d.open), await focusId(p), await p.$eval('#addrBtn', b => b.getAttribute('aria-expanded'))], [false, 'addrBtn', 'false']);
    await start(p);
    await p.click('#addrCancel'); await wait(p);
    check(W + 'Cancel shuts it; nothing sent', [await p.$eval('#addrSheet', d => d.open), t.asks.length, t.errors], [false, 0, []]);
    await t.ctx.close();
  }

  /* ---------- every refusal the page makes itself ---------- */
  t = await open(browser, {}); p = t.page;
  await start(p);
  await press(p); check('refused: nothing changed (on the press)', await txt(p, '#addrErr'), F.NO.same);
  await p.type('#ad-street', 'x');
  check('no word at the first letter', await txt(p, '#addrErr'), '');
  await type(p, 'Made Up Rd', null); await press(p);
  check('refused: no number', [await txt(p, '#addrErr'), await p.inputValue('#ad-street')], [F.NO.street, 'Made Up Rd']);
  await type(p, '7 Made Up Rd, 2', null); await press(p); check('refused: a unit in the street box', await txt(p, '#addrErr'), F.NO.street);
  await type(p, '7 Made Up Rd', '9 - A'); await press(p); check('refused: a unit that reads back as another', await txt(p, '#addrErr'), F.NO.unit);
  await p.press('#ad-unit', 'Enter'); await wait(p);
  check('refused: Enter says the same and sends nothing', [await txt(p, '#addrErr'), t.asks.length, t.errors], [F.NO.unit, 0, []]);
  await t.ctx.close();

  t = await open(browser, { rows: rows({ properties: [listing(), listing({ id: 'p2', slug: 'other', kind: 'rental', stage: 'Rented', asana_gid: '901' })] }) }); p = t.page;
  await start(p);
  check('refused: another deal on the home, said on opening, Save shut', [await txt(p, '#addrErr'), await p.$eval('#addrSave', b => b.disabled)], [F.NO.shared, true]);
  await type(p, '9 Made Up Rd', null); await p.press('#ad-street', 'Enter'); await wait(p);
  check('refused: and stays so while typing; nothing sent', [await txt(p, '#addrErr'), await p.$eval('#addrSave', b => b.disabled), await txt(p, '#addrSay'), t.asks.length], [F.NO.shared, true, '', 0]);
  await t.ctx.close();

  t = await open(browser, { placeFail: true }); p = t.page;
  await p.click('#addrBtn');
  await p.waitForFunction(() => document.getElementById('addrErr').textContent, null, { timeout: 15000 });
  await type(p, '9 Made Up Rd', null);
  check('other deals unreadable: Save shut, says why', [await txt(p, '#addrErr'), await p.$eval('#addrSave', b => b.disabled), t.asks.length], ['We couldn\'t check for another deal on this home, so this can\'t be saved. Close this and try again.', true, 0]);
  await t.ctx.close();

  t = await open(browser, { placeHold: 1200 }); p = t.page;
  await p.click('#addrBtn');
  check('other deals not read yet: Save shut', await p.$eval('#addrSave', b => b.disabled), true);
  await p.waitForFunction(() => !document.getElementById('addrSave').disabled);
  await t.ctx.close();

  /* ---------- the folder and the tidied spelling ---------- */
  t = await open(browser, {}); p = t.page;
  await start(p);
  await type(p, null, '3');
  check('folder: renamed with it', await txt(p, '#addrFolder'), F.FOLDER.follows);
  check('tidy: nothing to say', await has(p, '#addrTidy'), 0);
  await type(p, '9 Park Ave', null);
  check('tidy: the shorter spelling', await txt(p, '#addrTidy'), 'Asana\'s name will then be shortened to 9 Park - 3, and so will the name on this page.');
  check('pieces: none made, no line; not on Elliman, no line', [await has(p, '#addrPieces'), await has(p, '#addrElliman')], [0, 0]);
  await t.ctx.close();
  t = await open(browser, { rows: rows({ properties: [listing({ drive_folder: null, folder_state: 'unlinked' })] }) }); p = t.page;
  await start(p); await type(p, null, '3');
  check('folder: none, nothing said', [await has(p, '#addrFolder'), await has(p, '#addrChange')], [0, 1]);
  await t.ctx.close();

  t = await open(browser, { rows: rows({ properties: [listing({ de_listing_id: 'e1' })] }) }); p = t.page;
  await start(p); await type(p, null, '3');
  check('on Elliman: its page and the website keep Elliman\'s', await txt(p, '#addrElliman'), 'Elliman\'s page and our website keep the address Elliman has. If that is wrong too, change it on Elliman.');
  await t.ctx.close();

  /* ---------- the press ---------- */
  t = await open(browser, { slow: 500 }); p = t.page;
  await start(p);
  await type(p, ' 7  Made Up Rd ', '3');
  await p.click('#addrSave'); await p.evaluate(() => document.getElementById('addrForm') && document.getElementById('addrForm').requestSubmit());
  await p.waitForSelector('#addrLine[data-state="waiting"]');
  check('press: one call, with exactly these', t.asks, [{ p_id: 'p1', p_from: NAME, p_address: '7 Made Up Rd', p_unit: '3', p_to: '7 Made Up Rd - 3' }]);
  check('press: the line, focused; the form shut; no link while it is on its way', [await txt(p, '#addrLine'), await focusId(p), await has(p, '#addrBtn'), await has(p, '#addrSheet'), await p.$eval('#addrLineHost', e => e.getAttribute('role'))],
    ['The new address is on its way to Asana. This takes about a minute.', 'addrLine', 0, 0, 'status']);
  Object.assign(t.T.asana_writes[0], { status: 'done', done_at: iso(Date.now()) });
  await p.waitForSelector('#addrLine[data-state="done"]');
  check('done: says so, still no link', [await txt(p, '#addrLine'), await has(p, '#addrBtn')], ['Asana has the new address. This page catches up in a minute or two.', 0]);
  t.T.documents.push({ property_id: 'p1', tool: 'showsheet', version: 1, built_from: {}, built_at: ago(3000), output: {} });
  t.T.properties[0] = listing({ label: '7 Made Up Rd 3', core: { address: '7 Made Up Rd', unit: '3' } }, { name: '7 Made Up Rd - 3', nameAsk: 'w1' });
  await p.waitForSelector('#addrBtn');
  await p.waitForSelector('#addrLine[data-state="pieces"]');
  check('read back: the page reads the listing again; the link is back, and the pieces are still to make', [await txt(p, '#page h1 [data-name]'), await txt(p, '#addrLine'), t.asks.length, t.errors],
    ['7 Made Up Rd 3', 'Its pieces keep the old address until they are made again.', 1, []]);
  await start(p);
  check('to go back, the form again: it holds the new name', await p.inputValue('#ad-unit'), '3');
  await t.ctx.close();

  /* ---------- the computer slept while it was on its way ---------- */
  for (const sent of [true, false]) {
    t = await open(browser, { poll: 700, rows: rows({ asana_writes: [ask('waiting', 1)] }) }); p = t.page;
    await p.waitForSelector('#addrLine[data-state="waiting"]');
    if (sent) Object.assign(t.T.asana_writes[0], { status: 'done', done_at: iso(Date.now() + LATER) });
    await asleep(p, '#addrLine'); await p.waitForSelector('#addrLine[data-state="' + (sent ? 'done' : 'old') + '"]');
    check('slept: ' + (sent ? 'sent meanwhile, so never said to be late' : 'never sent, and said only once it was read again'), [(await states(p)).filter(k => k !== 'waiting'), t.errors], [[sent ? 'done' : 'old'], []]);
    await t.ctx.close();
  }

  /* ---------- the database's refusals ---------- */
  t = await open(browser, {}); p = t.page;
  await start(p);
  await type(p, '9 Made Up Rd', '5');
  for (const [code, words] of Object.entries(F.SAID)) {
    t.T.fail = code;
    await press(p);
    check('database: ' + code, [await txt(p, '#addrErr'), await p.inputValue('#ad-street'), await p.inputValue('#ad-unit'), await p.$eval('#addrSheet', d => d.open), await p.$eval('#addrSave', b => b.disabled)], [words, '9 Made Up Rd', '5', true, false]);
  }
  for (const [code, what] of [['busy with the stage', 'stage'], ['busy with the fix', 'dates']]) {
    t.T.fail = code;
    await press(p);
    check('database: ' + code, [await txt(p, '#addrErr'), await p.inputValue('#ad-street')], ['A change to this listing\'s ' + what + ' is on its way to Asana. Try again in a few minutes.', '9 Made Up Rd']);
  }
  t.T.fail = 'something odd';
  await press(p);
  check('database: anything else', await txt(p, '#addrErr'), FX.NOT_SENT);
  check('database: each was one call', [t.asks.length, t.errors], [Object.keys(F.SAID).length + 3, []]);
  await t.ctx.close();

  /* ---------- a redraw, and a reload, keep what was typed ---------- */
  for (const width of [390, 1280]) {
    t = await open(browser, { width }); p = t.page;
    await start(p);
    await type(p, '11 Made Up Rd', '4');
    await p.evaluate(() => GVC_JP.redraw()); await wait(p);
    check(width + ' redraw: open, as typed, Save ready', [await p.$eval('#addrSheet', d => d.open), await p.inputValue('#ad-street'), await p.inputValue('#ad-unit'), await p.$eval('#addrSave', b => b.disabled)], [true, '11 Made Up Rd', '4', false]);
    check(width + ' redraw: still typing in the same box', await focusId(p), 'ad-unit');
    await p.evaluate(() => GVC_JP.reload()); await wait(p, 600);
    check(width + ' reload: the same', [await p.$eval('#addrSheet', d => d.open), await p.inputValue('#ad-street'), await p.inputValue('#ad-unit'), t.errors], [true, '11 Made Up Rd', '4', []]);
    await t.ctx.close();
  }
  t = await open(browser, { rows: rows({ documents: [{ property_id: 'p1', tool: 'showsheet', version: 1, built_from: {}, built_at: null, output: null }] }) }); p = t.page;
  await start(p); await type(p, null, '4');
  check('pieces: a draft never made is no piece', await has(p, '#addrPieces'), 0);
  await p.evaluate(() => { GVC_JP.reload(); return GVC_JP.reload(); }); await wait(p, 900);
  check('two reloads at once: still as typed', [await p.inputValue('#ad-unit').catch(() => null), t.errors], ['4', []]);
  await t.ctx.close();

  // a piece is a finished file: never what it was made with, nor an older version
  for (const [what, file, want] of [['only a picture in its Links folder', { work: true }, 0], ['only a file in its Design folder, with its path', { path: 'Brochure/Design/cover.pdf' }, 0], ['only an older version in Archive', { archived: true }, 0], ['a finished brochure', {}, 1]]) {
    t = await open(browser, { rows: rows({ properties: rows().properties.map(r => r.id === 'p1' ? Object.assign({}, r, { scan: { marks: 1, pieces: { brochure: [Object.assign({ name: 'cover.pdf', modified: '2026-10-01T12:00:00Z' }, file)] } } }) : r) }) }); p = t.page;
    await start(p); await type(p, null, '4');
    check('pieces: ' + what, [await has(p, '#addrPieces'), t.errors], [want, []]);
    await t.ctx.close();
  }

  // someone puts the street right while only the unit is being typed here
  t = await open(browser, {}); p = t.page;
  await start(p); await type(p, null, '4');
  t.T.properties[0] = listing({ label: '8 Made Up Rd 2' }, { name: '8 Made Up Rd - 2' });
  await p.evaluate(() => GVC_JP.reload()); await wait(p, 600);
  check('renamed meanwhile: the box not touched takes the new street, and the form says so', [await p.inputValue('#ad-street'), await p.inputValue('#ad-unit'), await txt(p, '#addrErr')],
    ['8 Made Up Rd', '4', 'Asana\'s name changed to 8 Made Up Rd - 2 while this was open. Check both boxes before you save.']);
  await press(p); check('and the press keeps their street', t.asks.map(a => [a.p_from, a.p_to]), [['8 Made Up Rd - 2', '8 Made Up Rd - 4']]);
  await t.ctx.close();

  t = await open(browser, { slow: 600 }); p = t.page;
  t.T.fail = 'changed';
  await start(p); await type(p, '11 Made Up Rd', '4'); await p.click('#addrSave');
  await p.evaluate(() => GVC_JP.redraw());
  await p.waitForFunction(() => { const e = document.getElementById('addrErr'); return e && e.textContent; });
  check('refused after a redraw: the form comes back with the reason and the typing', [await txt(p, '#addrErr'), await p.inputValue('#ad-street'), t.asks.length, t.errors], [F.SAID.changed, '11 Made Up Rd', 1, []]);
  await t.ctx.close();

  /* ---------- what an earlier ask says ---------- */
  const line = async (w) => { const x = await open(browser, { rows: rows({ asana_writes: [w] }) }); const q = x.page;
    const got = [await q.$eval('#addrLine', e => e.getAttribute('data-state')).catch(() => null), await txt(q, '#addrLine'), await has(q, '#addrBtn'), await has(q, '#addrLine a[href="https://app.asana.com/0/1/900"]'), x.errors.join()]; await x.ctx.close(); return got; };
  check('line: waited too long', await line(ask('waiting', 20)), ['old', 'Matt\'s computer didn\'t pick up the new address in time, so nothing was changed. Try again.', 1, 0, '']);
  check('line: half done, with the way to Asana', await line(ask('working', 20)), ['unsure', 'We can\'t tell if Asana took the new address. Check Asana before trying again.', 1, 1, '']);
  check('line: no answer holds the link back ten minutes', await line(ask('failed', 5, { error: F.SAY.maybe })), ['unsure', 'We can\'t tell if Asana took the new address. Check Asana before trying again.', 0, 1, '']);
  check('line: failed', await line(ask('failed', 5, { error: F.SAY.taken })), ['failed', 'Not changed to 7 Made Up Rd - 3: we already have that address (it may be an old deal or an open request). Ask Matt.', 1, 0, '']);
  check('line: a day old says nothing', (await line(ask('failed', 1500, { error: F.SAY.taken })))[0], null);

  await browser.close();
  console.log('\n' + pass + ' passed, ' + failures.length + ' failed');
  failures.forEach(f => console.log('  FAIL ' + f));
  process.exit(failures.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
