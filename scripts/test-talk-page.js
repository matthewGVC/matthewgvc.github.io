/* ============================================================
   Who has a listing's Asana task, and a comment on it, on the listing's page (assets/js/job-page/talk-ask.js). Supabase and the desktop app are
   mocked by request interception; made-up rows and names; every ask is captured and nothing real is reached.

     node scripts/run-tests.js test-talk-page.js      SHOTS=<folder> also saves screenshots
   ============================================================ */
'use strict';

const path = require('path');
const { chromium } = require('playwright');
const T = require('../assets/js/talk-fix.js');
const BASE = process.env.BASE || 'http://localhost:8080';

const SHARDS = 2;
const SHARD = process.env.SHARD ? +process.env.SHARD.split('/')[0] : 0;
const PART_OF = { who: 1, forms: 2 };
const part = k => !SHARD || PART_OF[k] === SHARD;

let pass = 0;
const failures = [];
function check(name, got, want) {
  if (JSON.stringify(got) === JSON.stringify(want)) { pass++; return; }
  failures.push(name + '\n      expected ' + JSON.stringify(want) + '\n      got      ' + JSON.stringify(got));
}

const iso = ms => new Date(ms).toISOString(), ago = m => iso(Date.now() - m * 60000);
const PASS = 'x.' + Buffer.from(JSON.stringify({ sub: 'u1' })).toString('base64') + '.x';
const STEPS = () => [{ block: 'prep', steps: [{ gid: '55', name: 'Create Show Sheet', done: false, who: 'Ann Agent', whoGid: '12' }, { gid: '56', name: 'Order the sign', done: false, who: null, whoGid: null },
  { gid: '57', name: 'Approve it', done: false, who: null, whoGid: null, fixed: 'approval' }, { gid: '58', name: 'Book photos', done: true, doneOn: '2027-01-01', who: null, whoGid: null }] }];
const listing = (o, asana) => Object.assign({ id: 'p1', slug: '7-made-up-rd-2', label: '7 Made Up Rd 2', kind: 'sale', market: 'NJ', stage: 'Live', stage_source: 'Asana', version: 1, place_id: null,
  core: { address: '7 Made Up Rd', unit: '2', city: 'Testville', beds: 2, facts: {} }, drive_folder: null, folder_state: 'unlinked', asana_gid: '900',
  asana: Object.assign({ gid: '900', name: '7 Made Up Rd - 2', section: 'Active', assignee: 'James Huber', assigneeGid: '11', fields: { 'Sale/Rent': 'For Sale' }, checklist: STEPS() }, asana) }, o);
const USERS = () => [['11', 'James Huber'], ['12', 'Ann Agent'], ['13', 'Sam Same', 'sam'], ['14', 'Sam Same', 'ssame']].map(u => ({ gid: u[0], name: u[1], short: u[2] || null, seen_at: ago(60) }));
const sw = (kind, o) => Object.assign({ kind, checked_at: iso(Date.now()), ok: true, detail: 'on:NJ' }, o);
const BOTH = o => [sw('assign-write', o), sw('comment-write', o)];
const give = (status, mins, o, v) => Object.assign({ id: 'a0', property_id: 'p1', field: 'assign', asana_field: 'Assignee', task_gid: '900', status, error: null, asked_at: ago(mins), done_at: status === 'done' || status === 'failed' ? ago(mins) : null, value: Object.assign({ from: '11', to: '12' }, v) }, o);
const word = (status, mins, o) => Object.assign({ id: 'c0', property_id: 'p1', field: 'comment', asana_field: 'Comment', task_gid: '900', status, error: null, asked_uid: 'u1', asked_at: ago(mins), done_at: status === 'done' || status === 'failed' ? ago(mins) : null, value: { print: 'x' } }, o);
const rows = o => Object.assign({ properties: [listing()], sync_state: BOTH(), asana_writes: [], asana_users: USERS(), documents: [] }, o);
const OPS = { name: 'Olly Ops', role: 'ops', market: 'NJ', markets: ['NJ', 'FL'] };

async function open(browser, opts) {
  opts = opts || {};
  const ctx = await browser.newContext({ viewport: opts.width === 390 ? { width: 390, height: 844 } : { width: 1280, height: 900 } });
  const page = await ctx.newPage(), errors = [], asks = [], said = [], urls = [], D = opts.rows || rows();
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => said.push(m.text()));
  page.on('request', r => urls.push(decodeURIComponent(r.url())));
  await page.addInitScript(t => {
    localStorage.setItem('gvc.props.session', JSON.stringify({ access_token: t, refresh_token: 'r', expires_at: Date.now() + 1e8 }));
    localStorage.setItem('gvc.collapse.all', 'open');
    localStorage.setItem('gvc.walk.off', '1');
    delete window.showDirectoryPicker;
  }, PASS);
  const still = D.asana_writes.some(w => w.status !== 'failed' || w.seen);   // one there already is asked about slowly, so the page comes to rest
  await page.addInitScript(ms => { window.__talkPollMs = ms; }, opts.poll || (still ? 60000 : 100));
  if (opts.as) await page.addInitScript(k => sessionStorage.setItem('gvc.viewas', k), opts.as);
  await page.route('**/rest/v1/**', async r => {
    const u = new URL(r.request().url()), table = u.pathname.split('/').pop().replace(/_seen$/, ''), m = r.request().method();
    const answer = (status, body) => r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (table === 'members') return answer(200, opts.members || [{ name: 'Owner Sample', initials: 'OS', role: 'owner' }]);
    if (table === 'ask_assign' || table === 'ask_comment') {
      const b = JSON.parse(r.request().postData() || '{}');
      asks.push(Object.assign({ fn: table }, b));
      if (opts.slow) await new Promise(res => setTimeout(res, opts.slow));
      if (D.lost) return D.lost === 500 ? answer(500, { message: 'internal words' }) : r.abort();
      if (D.fail) return answer(400, { code: 'P0001', message: D.fail });
      const o = { id: 'n' + asks.length, asked_at: iso(Date.now()) };
      const row = table === 'ask_assign' ? give('waiting', 0, Object.assign(o, { task_gid: b.p_step || '900' }), { from: b.p_from, to: b.p_to }) : word('waiting', 0, Object.assign(o, { value: { text: b.p_text, print: 'x' } }));
      D.asana_writes.unshift(row);
      return answer(200, row);
    }
    if (m !== 'GET') return answer(201, []);
    if (D.slowReads && /^asana_/.test(table)) await new Promise(res => setTimeout(res, D.slowReads));
    if (D.unread && D.unread.test(table)) return answer(400, { message: 'no such table' });
    const tests = [...u.searchParams].filter(([, v]) => /^(eq|in)\./.test(v)).map(([k, v]) => [k, /^eq/.test(v) ? [v.slice(3)] : v.slice(4, -1).split(',')]);
    return answer(200, (Array.isArray(D[table]) ? D[table] : []).filter(row => tests.every(([k, v]) => v.indexOf(String(row[k])) !== -1)));
  });
  await page.route('**/auth/v1/user', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'u1', email: 'owner@example.com' }) }));
  await page.route('http://localhost:47610/**', r => r.abort());
  await page.goto(BASE + '/workspace/job/?listing=7-made-up-rd-2', { waitUntil: 'networkidle' });
  await page.waitForTimeout(200);
  return { page, errors, asks, said, urls, ctx, D };
}

const txt = (p, sel) => p.$eval(sel, e => e.textContent.replace(/\s+/g, ' ').trim()).catch(() => null);
const has = (p, sel) => p.$$eval(sel, e => e.length);
const focusId = p => p.evaluate(() => document.activeElement && document.activeElement.id);
const wait = (p, ms) => p.waitForTimeout(ms || 250);
const isOpen = (p, k) => p.$eval('#' + k + 'Sheet', d => d.open).catch(() => false);
const ids = (p, k) => p.$$eval('#' + k + 'Say p', l => l.map(e => e.dataset.say).join());
const says = (p, k) => p.$$eval('#' + k + 'Say p', l => l.map(e => e.textContent));
const noSideways = p => p.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth && [...document.querySelectorAll('dialog[open]')].every(d => d.scrollWidth <= d.clientWidth));
const tall = (p, sel) => p.$$eval(sel, l => l.length > 0 && l.every(e => Math.round(e.getBoundingClientRect().height) >= 44));
const shot = async (p, name) => { if (process.env.SHOTS) { await p.$eval('#talkHost', e => e.scrollIntoView({ block: 'center', behavior: 'instant' })); await wait(p, 500); await p.screenshot({ path: path.join(process.env.SHOTS, name + '.png') }); } };

(async () => {
  const browser = await chromium.launch();
  let t, p;

  if (part('who')) {
    /* ---------- who: [its place, each button, shut, the accounts read, sent] ---------- */
    const seen = async o => { const x = await open(browser, o), q = x.page; const got = [await has(q, '#talkHost'), await has(q, '#assignBtn'), await has(q, '#commentBtn'), await has(q, '#talkHost button[disabled]'), x.urls.some(u => /asana_users/.test(u)), x.asks.length, x.errors.join()]; await x.ctx.close(); return got; };
    const YES = [1, 1, 1, 0, true, 0, ''], SHOWN = [1, 1, 1, 2, true, 0, ''], NO = [0, 0, 0, 0, false, 0, ''];
    for (const [who, m, want] of [['the owner', null, YES], ['an admin', { name: 'Ad Min', role: 'admin' }, YES], ['ops in their market', OPS, YES], ['ops of another market', { name: 'Olly Ops', role: 'ops', market: 'NYC', markets: ['NYC'] }, NO], ['marketing', { name: 'Mark Eting', role: 'marketing' }, NO],
      ['an agent', { name: 'Marli Silver', role: 'team', market: 'NJ' }, NO], ['a site lead', { name: 'Site Lead', role: 'site', market: 'NJ' }, NO], ['the shared sign-in', { name: 'Shared', role: 'shared' }, NO]]) check('who: ' + who, await seen(m ? { members: [m] } : {}), want);
    for (const [as, want] of [['admin', SHOWN], ['ops-nj-fl', SHOWN], ['ops-nyc', NO], ['marketing', NO], ['agent-nj', NO], ['site', NO]]) check('View as ' + as, await seen({ as }), want);
    t = await open(browser, { as: 'ops-nj-fl' }); p = t.page;
    check('View as: says so, no form', [(await txt(p, '.tk-row')).match(/Preview only/g).length, await has(p, '#assignSheet, #commentSheet')], [2, 0]);
    await t.ctx.close();

    /* ---------- which listings ---------- */
    for (const [name, row, want] of [['a pitch', listing({ stage: 'Pitch' }), 1], ['our own purchase', listing({ side: 'buy' }), 1], ['sold, its task still open', listing({ stage: 'Sold' }), 1], ['archived', listing({ stage: 'Archived' }), 0], ['task gone', listing({}, { gone: '2027-01-01' }), 0], ['task complete', listing({}, { completed: true }), 0], ['being built', listing({ stage: 'Prep' }, { section: 'TJ New Dev' }), 0]]) {
      t = await open(browser, { rows: rows({ properties: [row] }) });
      check('listing: ' + name, [await has(t.page, '#talkHost'), t.errors], [want, []]);
      await t.ctx.close();
    }

    /* ---------- what it says ---------- */
    const shows = async (o, a) => { const x = await open(browser, { rows: rows(Object.assign({ properties: [listing({}, a)] }, o)) }), q = x.page; const got = [await txt(q, '#whoMain'), await txt(q, '#assignBtn'), await txt(q, '#commentBtn'), await txt(q, '#talkLineHost'), x.errors.join()]; await x.ctx.close(); return got; };
    const ME = 'James Huber has this in Asana.', CH = 'Change who has it', CO = 'Comment in Asana';
    check('says who has it', await shows(), [ME, CH, CO, '', '']);
    check('nobody', await shows({}, { assignee: null, assigneeGid: null }), ['Nobody has this in Asana.', 'Give it to somebody', CO, '', '']);
    check('not known: nothing about it', await shows({}, { assigneeGid: undefined }), [null, null, CO, '', '']);
    check('no accounts yet: nothing about it', await shows({ asana_users: [] }), [null, null, CO, '', '']);
    check('the accounts can\'t be read', await shows({ unread: /asana_users/ }), [null, null, CO, '', '']);
    check('comments off', await shows({ sync_state: [sw('assign-write')] }), [ME, CH, null, '', '']);
    check('assigning off', await shows({ sync_state: [sw('comment-write')] }), [null, null, CO, '', '']);
    check('both off', await shows({ sync_state: BOTH({ detail: 'off' }) }), [null, null, null, '', '']);
    check('another market', await shows({ sync_state: BOTH({ detail: 'on:NYC' }) }), [null, null, null, '', '']);
    check('landed, not read back', await shows({ asana_writes: [give('done', 1)] }), ['Ann Agent has this in Asana.', CH, CO, 'Ann Agent has this in Asana now.', '']);
    check('somebody else had it: that person', (await shows({ asana_writes: [give('failed', 1, { error: T.SAY.newer, seen: { v: '12' } }, { to: null })] }))[0], 'Ann Agent has this in Asana.');
    {
      const t = await open(browser, { rows: Object.assign(rows(), { asana_writes: [give('failed', 1, { error: T.SAY.newer, seen: { v: '12' } })].map(w => { w.value.from = '11'; return w; }) }), poll: 3000 });
      Object.assign(t.D.properties[0].asana, { assignee: 'Ann Agent', assigneeGid: '12' }); t.D.asana_writes = [];   // our own copy has caught up, and the refusal is no longer there to lean on
      await t.page.waitForTimeout(5000);
      check('...and the page reads itself again once our copy has them', [await txt(t.page, '#whoMain'), await txt(t.page, '#assignLine'), t.errors], ['Ann Agent has this in Asana.', null, []]);
      await t.ctx.close();
    }
    check('on its way: our copy still', await shows({ asana_writes: [give('waiting', 1)] }), [ME, CH, CO, 'Giving this to Ann Agent in Asana. This takes about a minute.', '']);
    check('a step\'s', (await shows({ asana_writes: [give('waiting', 1, { task_gid: '56' }, { from: null, to: '11' })] }))[3], 'Giving “Order the sign” to James Huber in Asana. This takes about a minute.');
    check('another task\'s', (await shows({ asana_writes: [give('waiting', 1, { task_gid: '899' }), word('waiting', 1, { task_gid: '899' })] }))[3], '');
    check('a comment of mine', (await shows({ asana_writes: [word('done', 60)] }))[3], 'Your comment is in Asana. Open in Asana');
    check('a comment of somebody else\'s', (await shows({ asana_writes: [word('done', 60, { asked_uid: 'u2' })] }))[3], '');
    check('unclear', (await shows({ asana_writes: [word('failed', 5, { error: T.SAY.maybe })] }))[3], 'Asana may or may not have your comment. Check there before you write it again. Open in Asana');
    t = await open(browser, { rows: rows({ sync_state: BOTH({ checked_at: ago(40) }) }) }); p = t.page;
    check('the desktop app quiet: shut, and why', [await has(p, '#talkHost button[disabled]'), await txt(p, '#talkAway'), await p.$eval('#commentBtn', b => b.getAttribute('aria-describedby')), await has(p, '#assignSheet, #commentSheet')], [2, T.AWAY, 'talkAway', 0]);
    await shot(p, 'talk-away'); await t.ctx.close();
  }

  if (part('forms')) {
    for (const width of [390, 1280]) {
      const W = width + ': ';
      /* ---------- who has it ---------- */
      t = await open(browser, { width, members: [OPS] }); p = t.page;
      check(W + 'closed', [await tall(p, '#assignBtn, #commentBtn'), await noSideways(p)], [true, true]); await shot(p, 'talk-' + width);
      await p.focus('#assignBtn'); await p.keyboard.press('Enter');
      check(W + 'open: on the heading, a sheet on a phone', [await focusId(p), await p.$eval('#assignSheet', d => [d.open, d.matches(':modal')]), await p.$eval('#assignBtn', b => b.getAttribute('aria-expanded')), await p.getByRole('dialog', { name: 'Who has it in Asana' }).count()], ['assignH', [true, width === 390], 'true', 1]);
      check(W + 'starts on who has it; nothing promised yet', [await p.getByLabel('Who', { exact: true }).inputValue(), await p.$$eval('#assign-to option', l => l.map(o => o.textContent)), await ids(p, 'assign')], ['11', ['Ann Agent', 'James Huber (has it now)', 'Sam Same (sam)', 'Sam Same (ssame)', 'Nobody'], '']);
      check(W + 'the steps that can be given', await p.$$eval('#assign-at option', l => l.map(o => o.textContent)), ['This listing', 'Create Show Sheet (Ann Agent)', 'Order the sign (nobody)']);
      await p.click('#assignSave'); check(W + 'nothing changed', [await txt(p, '#assignErr'), t.asks.length], ['Nothing has changed.', 0]);
      await p.selectOption('#assign-to', '12');
      check(W + 'what the press does, before it', await says(p, 'assign'), ['Ann Agent may be told by Asana, and will follow this listing there.', 'Asana takes James Huber off it. Anyone following it still does.', 'Asana shows this as Matt\'s doing.', 'The workspace will no longer suggest James Huber as its agent.']);
      check(W + '44px, no sideways scroll', [await tall(p, '#assign-at, #assign-to, #assignSave, #assignCancel'), await noSideways(p)], [true, true]); await shot(p, 'talk-assign-' + width);
      await p.keyboard.press('Escape');
      check(W + 'Escape: shut, the focus back, nothing sent', [await isOpen(p, 'assign'), await focusId(p), t.asks.length], [false, 'assignBtn', 0]);
      await p.click('#assignBtn'); check(W + 'and it opens as it was', await p.inputValue('#assign-to'), '12');
      await p.click('#assignCancel'); await p.click('#assignBtn'); check(W + 'Cancel starts over', await p.inputValue('#assign-to'), '11');
      await p.selectOption('#assign-to', '12');
      await p.evaluate(() => { document.getElementById('assignSave').click(); document.getElementById('assignForm') && document.getElementById('assignForm').requestSubmit(); });
      await p.waitForSelector('#assignLine[data-state="waiting"]');
      check(W + 'one call, the line, focused', [t.asks, await focusId(p), await isOpen(p, 'assign')], [[{ fn: 'ask_assign', p_property: 'p1', p_step: null, p_from: '11', p_to: '12' }], 'assignLine', false]);
      Object.assign(t.D.asana_writes[0], { status: 'done', done_at: iso(Date.now()) });
      await p.waitForSelector('#assignLine[data-state="done"]');
      check(W + 'landed: laid over our copy', [await txt(p, '#whoMain'), await txt(p, '#assignLine')], ['Ann Agent has this in Asana.', 'Ann Agent has this in Asana now.']);
      await p.click('#assignBtn'); check(W + 'the next one starts from it', await p.inputValue('#assign-to'), '12'); await p.click('#assignCancel');
      t.D.properties[0] = listing({}, { assignee: 'Ann Agent', assigneeGid: '12' });
      await p.waitForFunction(() => !document.getElementById('assignLine') && document.getElementById('whoMain'));
      check(W + 'read back: no line', [await txt(p, '#whoMain'), t.asks.length, t.errors], ['Ann Agent has this in Asana.', 1, []]);

      /* ---------- a comment ---------- */
      await p.click('#commentBtn');
      check(W + 'comment: open', [await p.getByLabel('Your comment').inputValue(), await ids(p, 'comment'), await focusId(p)], ['', 'matt,tell', 'commentH']);
      await p.click('#commentSave'); check(W + 'comment: blank', [await txt(p, '#commentErr'), t.asks.length], ['Write the comment first.', 1]);
      await p.fill('#comment-box', '  Keys are with @Ann\n\nthe super  ');
      check(W + 'comment: what it does', await says(p, 'comment'), ['Asana shows this as Matt\'s comment, with your name at the start.', 'Anyone who follows this listing there may get an email. A comment can\'t be taken back from here.', 'This doesn\'t tag anyone in Asana.']);
      check(W + 'comment: 44px, no sideways scroll', [await tall(p, '#comment-box, #commentSave, #commentCancel'), await noSideways(p)], [true, true]); await shot(p, 'talk-comment-' + width);
      await p.evaluate(() => GVC_JP.redraw()); await wait(p);
      check(W + 'comment: kept through a redraw', [await isOpen(p, 'comment'), await p.inputValue('#comment-box')], [true, '  Keys are with @Ann\n\nthe super  ']);
      await p.evaluate(() => { GVC_JP.reload(); return GVC_JP.reload(); }); await wait(p, 900);
      check(W + 'comment: and two reloads', [await isOpen(p, 'comment'), await p.inputValue('#comment-box')], [true, '  Keys are with @Ann\n\nthe super  ']);
      await p.click('#commentSave'); await p.waitForSelector('#commentLine[data-state="waiting"]');
      check(W + 'comment: one call, trimmed; the line, focused', [t.asks.slice(1), await focusId(p)], [[{ fn: 'ask_comment', p_property: 'p1', p_text: 'Keys are with @Ann\n\nthe super' }], 'commentLine']);
      check(W + 'comment: in no storage, address, title or console', /the super/.test(await p.evaluate(() => JSON.stringify([Object.entries(localStorage), Object.entries(sessionStorage), location.href, document.title, document.cookie])) + t.said.join() + t.urls.join()), false);
      Object.assign(t.D.asana_writes[0], { status: 'done', done_at: iso(Date.now()), value: { print: 'x' } });
      await p.waitForSelector('#commentLine[data-state="done"]');
      await p.click('#commentBtn'); check(W + 'comment: landed, and the box is empty again', [await p.inputValue('#comment-box'), t.errors], ['', []]);
      await t.ctx.close();
    }

    /* ---------- a step; the two forms; somebody outside the list ---------- */
    t = await open(browser); p = t.page;
    await p.click('#assignBtn'); await p.selectOption('#assign-at', '56');
    check('a step: starts on who has it', [await p.inputValue('#assign-to'), await p.$$eval('#assign-to option', l => l.slice(-1)[0].textContent)], ['0', 'Nobody (now)']);
    await p.selectOption('#assign-to', '13');
    check('a step: for Matt', await says(p, 'assign'), ['Sam Same may be told by Asana, and will follow this step there.']);
    await p.click('#commentBtn'); await p.fill('#comment-box', 'half');
    check('one form at a time', [await isOpen(p, 'assign'), await isOpen(p, 'comment')], [false, true]);
    await p.click('#assignBtn'); check('and the other as it was', [await isOpen(p, 'comment'), await p.inputValue('#assign-at'), await p.inputValue('#assign-to')], [false, '56', '13']);
    await p.click('#assignSave'); await p.waitForSelector('#assignLine');
    check('a step: sent by its own id', t.asks, [{ fn: 'ask_assign', p_property: 'p1', p_step: '56', p_from: null, p_to: '13' }]);
    await p.click('#commentBtn'); check('the comment is still there', [await p.inputValue('#comment-box'), t.errors], ['half', []]);
    await t.ctx.close();
    t = await open(browser, { rows: rows({ properties: [listing({}, { assignee: 'Out Sider', assigneeGid: '77', checklist: [] })] }) }); p = t.page;
    await p.click('#assignBtn');
    check('somebody outside the list: shown, not to be picked; no steps, no list of them', [await p.inputValue('#assign-to'), await p.$eval('#assign-to option', o => [o.textContent, o.disabled]), await has(p, '#assign-at')], ['77', ['Out Sider (has it now)', true], 0]);
    await p.selectOption('#assign-to', '0'); await p.click('#assignSave'); await p.waitForSelector('#assignLine');
    check('to nobody', t.asks[0].p_to, null); await t.ctx.close();

    /* ---------- refused, lost, offline ---------- */
    t = await open(browser); p = t.page;
    await p.click('#assignBtn'); await p.selectOption('#assign-to', '12');
    for (const [k, box, v] of [['assign', '#assign-to', '12'], ['comment', '#comment-box', 'hello']]) {
      if (k === 'comment') { await p.click('#commentBtn'); await p.fill(box, v); }
      for (const code of Object.keys(T.SAID).concat('something odd')) { t.D.fail = code; await p.click('#' + k + 'Save'); await wait(p); check(k + ', database: ' + code, [await txt(p, '#' + k + 'Err'), await p.inputValue(box), await p.$eval('#' + k + 'Save', b => b.disabled)], [T.said({ message: code, status: 400 }), v, false]); }
      t.D.fail = null;
      for (const lost of [500, 'dropped']) { t.D.lost = lost; await p.click('#' + k + 'Save'); await wait(p); check(k + ', no answer (' + lost + ')', [await txt(p, '#' + k + 'Err'), await p.inputValue(box)], ['No answer came back, so it may have been sent. Load the page again to see.', v]); }
      t.D.lost = 'dropped';   // the mock answers whatever the network is, so it drops these itself
      const n = t.asks.length; await t.ctx.setOffline(true); await p.click('#' + k + 'Save'); await wait(p); await t.ctx.setOffline(false); t.D.lost = null;
      check(k + ', offline: said so, and tried once (the mock sees the try; the browser has no network to send it on)', [await txt(p, '#' + k + 'Err'), await isOpen(p, k), t.asks.length - n], ['You\'re offline. Connect to the internet, then try again.', true, 1]);
    }
    await p.fill('#comment-box', 'x'.repeat(1001)); const n = t.asks.length; await p.click('#commentSave');
    check('too long: said here, never sent', [await txt(p, '#commentErr'), t.asks.length - n], ['Keep it to 1,000 characters. This is 1,001.', 0]);
    await p.fill('#comment-box', 'see https://app.asana.com/0/profile/1'); await p.click('#commentSave');
    check('a link to a person', [/may tag them/.test(await txt(p, '#commentErr')), t.asks.length - n, t.errors], [true, 0, []]);
    await t.ctx.close();
    t = await open(browser, { slow: 600, rows: rows({ fail: 'just sent' }) }); p = t.page;
    await p.click('#commentBtn'); await p.fill('#comment-box', 'hello'); await p.click('#commentSave'); await p.evaluate(() => GVC_JP.redraw());
    await p.waitForFunction(() => { const e = document.getElementById('commentErr'); return e && e.textContent; });
    check('refused after a redraw: the form comes back with both', [await txt(p, '#commentErr'), await p.inputValue('#comment-box'), t.asks.length], [T.SAID['just sent'], 'hello', 1]); await t.ctx.close();
    t = await open(browser, { slow: 400 }); p = t.page;
    await p.click('#commentBtn'); await p.fill('#comment-box', 'hello'); await p.click('#commentSave'); await p.evaluate(() => { GVC_JP.reload(); });
    await p.waitForSelector('#commentLine[data-state="waiting"]'); check('a send across a reload', [t.asks.length, await isOpen(p, 'comment'), t.errors], [1, false, []]);
    Object.assign(t.D.asana_writes[0], { status: 'failed', done_at: iso(Date.now()), error: T.SAY.cap, value: { print: 'x' } });
    await p.waitForSelector('#commentLine[data-state="failed"]'); await p.click('#commentBtn');
    check('refused by the desktop app: what was typed is there to send again', await p.inputValue('#comment-box'), 'hello'); await t.ctx.close();
    // nobody can tell whether it landed: its words are back, and the form says to look first
    t = await open(browser); p = t.page;
    await p.click('#commentBtn'); await p.fill('#comment-box', 'hello'); await p.click('#commentSave'); await p.waitForFunction(() => !document.getElementById('commentSheet').open);
    Object.assign(t.D.asana_writes[0], { status: 'failed', done_at: iso(Date.now()), error: T.SAY.maybe, value: { print: 'a' } }); await p.waitForSelector('#commentLine[data-state="unsure"]');
    await p.click('#commentBtn'); check('may be there already: the form says so before it is sent again', [await p.inputValue('#comment-box'), await txt(p, '#commentErr'), t.errors], ['hello', T.TWICE, []]); await t.ctx.close();
    // that one put right and sent again: its old words are never offered once more
    t = await open(browser); p = t.page;
    await p.click('#commentBtn'); await p.fill('#comment-box', 'helo'); await p.click('#commentSave'); await p.waitForFunction(() => !document.getElementById('commentSheet').open);
    Object.assign(t.D.asana_writes[0], { status: 'failed', done_at: iso(Date.now()), error: T.SAY.cap, value: { print: 'a' } }); await p.waitForSelector('#commentLine[data-state="failed"]');
    await p.click('#commentBtn'); const offered = await p.inputValue('#comment-box'); await p.fill('#comment-box', 'hello'); await p.click('#commentSave'); await p.waitForFunction(() => !document.getElementById('commentSheet').open);
    Object.assign(t.D.asana_writes[0], { status: 'done', done_at: iso(Date.now()), value: { print: 'b' } }); await p.waitForSelector('#commentLine[data-state="done"]');
    await p.click('#commentBtn'); check('put right and sent: the box is empty next time', [offered, await p.inputValue('#comment-box'), t.errors], ['helo', '', []]); await t.ctx.close();
    // the computer slept while one was on its way: never said to be late, nor offered again, before it has been read
    for (const k of ['comment', 'assign']) for (const sent of [true, false]) {
      t = await open(browser); p = t.page;
      await p.click('#' + k + 'Btn'); if (k === 'comment') await p.fill('#comment-box', 'hello'); else await p.selectOption('#assign-to', '12');
      await p.click('#' + k + 'Save'); await p.waitForSelector('#' + k + 'Line[data-state="waiting"]');
      if (sent) Object.assign(t.D.asana_writes[0], { status: 'done', done_at: iso(Date.now() + 19 * 60000) });
      await p.evaluate(s => {
        const was = Date.now.bind(Date), look = () => { const e = document.querySelector(s), v = e && e.dataset.state; if (v && window.__seen[window.__seen.length - 1] !== v) window.__seen.push(v); };
        window.__seen = []; new MutationObserver(look).observe(document.body, { childList: true, subtree: true, attributes: true }); Date.now = () => was() + 20 * 60000;
      }, '#' + k + 'Line');
      await p.waitForSelector('#' + k + 'Line[data-state="' + (sent ? 'done' : 'old') + '"]');
      check('slept, ' + k + ', ' + (sent ? 'sent meanwhile' : 'never sent'), [(await p.evaluate(() => window.__seen)).filter(x => x !== 'waiting'), t.errors], [[sent ? 'done' : 'old'], []]);
      if (k === 'comment') { await p.click('#commentBtn'); check('slept: the words are offered again only when it never went (' + !sent + ')', await p.inputValue('#comment-box'), sent ? '' : 'hello'); }
      await t.ctx.close();
    }
    // its own button shuts it and opens it again as it was; gone on to another box, a redraw leaves the cursor there; a slow reload never takes it away
    t = await open(browser); p = t.page;
    await p.click('#commentBtn'); await p.fill('#comment-box', 'half a sentence'); await p.click('#commentBtn'); const shutNow = await isOpen(p, 'comment'); await p.click('#commentBtn');
    check('shut by its own button: nothing typed is lost', [shutNow, await p.inputValue('#comment-box')], [false, 'half a sentence']);
    await p.click('#comment-box'); await p.evaluate(() => { const i = document.createElement('input'); i.id = 'zz'; document.getElementById('page').append(i); i.focus(); });
    await p.evaluate(() => GVC_JP.redraw()); await wait(p);
    check('a redraw while typing elsewhere leaves the cursor out of the comment', [await isOpen(p, 'comment'), await p.inputValue('#comment-box'), await focusId(p) === 'comment-box'], [true, 'half a sentence', false]);
    await p.click('#comment-box'); t.D.slowReads = 500;
    await p.evaluate(() => { window.__gone = 0; new MutationObserver(() => { if (document.getElementById('talkHost') && !document.getElementById('comment-box')) window.__gone++; }).observe(document.body, { childList: true, subtree: true }); return GVC_JP.reload(); }); await wait(p, 1200);
    check('a slow reload never takes the form away', [await p.evaluate(() => window.__gone), await p.inputValue('#comment-box'), await focusId(p), t.errors], [0, 'half a sentence', 'comment-box', []]); await t.ctx.close();
    // an earlier one failed, a later one landed: both are said, and the words of the one that failed are there to send again
    t = await open(browser); p = t.page;
    for (const words of ['first words', 'second words']) { await p.click('#commentBtn'); await p.fill('#comment-box', words); await p.click('#commentSave'); await p.waitForFunction(() => !document.getElementById('commentSheet').open); }
    Object.assign(t.D.asana_writes[1], { status: 'failed', done_at: iso(Date.now()), error: T.SAY.wrong, value: { print: 'a' } });
    Object.assign(t.D.asana_writes[0], { status: 'done', done_at: iso(Date.now()), value: { print: 'b' } });
    await p.waitForSelector('#commentLine[data-state="done"]');
    check('two comments: the one that failed is said too', [await txt(p, '#commentLine1'), await p.$eval('#commentLine1', e => e.dataset.state)], ['An earlier comment was not sent: ' + T.SAY.wrong + '.', 'failed']);
    await p.click('#commentBtn'); check('and its words are in the box', [await p.inputValue('#comment-box'), t.errors], ['first words', []]); await t.ctx.close();
    // the person's own change lands while another form is open
    t = await open(browser); p = t.page;
    await p.click('#assignBtn'); await p.selectOption('#assign-to', '12'); await p.click('#assignSave'); await p.waitForSelector('#assignLine');
    await p.click('#assignBtn'); await p.selectOption('#assign-to', '13');
    Object.assign(t.D.asana_writes[0], { status: 'done', done_at: iso(Date.now()) }); await p.waitForSelector('#assignLine[data-state="done"]');
    await p.click('#assignSave'); await wait(p);
    check('landed under an open form: looked at again before it is sent', [await txt(p, '#assignErr'), t.asks.length, (await says(p, 'assign'))[1]], [T.SINCE, 1, 'Asana takes Ann Agent off it. Anyone following it still does.']);
    await p.click('#assignCancel'); check('closed: who has it is up to date, and the focus is back', [await txt(p, '#whoMain'), await focusId(p)], ['Ann Agent has this in Asana.', 'assignBtn']);
    await p.click('#assignBtn'); await p.selectOption('#assign-to', '13'); await p.click('#assignSave'); await wait(p);
    check('and the next one starts from it', [t.asks.length, (t.asks[1] || {}).p_from, t.errors], [2, '12', []]); await t.ctx.close();
    // somebody else changed it while the form was open
    t = await open(browser); p = t.page;
    await p.click('#assignBtn'); await p.selectOption('#assign-to', '12'); t.D.properties[0] = listing({}, { assignee: 'Sam Same', assigneeGid: '13' });
    await p.evaluate(() => GVC_JP.reload()); await wait(p, 700);
    check('changed meanwhile: said, and the form starts from the new one', [await txt(p, '#assignErr'), (await says(p, 'assign'))[1]], [T.SINCE, 'Asana takes Sam Same off it. Anyone following it still does.']);
    await p.emulateMedia({ media: 'print' }); check('not on paper', await p.$eval('#talkHost', e => e.getBoundingClientRect().height), 0);
    check('never "DE", the app\'s own name or a check\'s code', [/\bDE\b|helper|\bM\d+\b/.test(await txt(p, '#talkHost')), t.errors], [false, []]);
    await t.ctx.close();
  }

  await browser.close();
  console.log('\n' + pass + ' passed, ' + failures.length + ' failed');
  failures.forEach(f => console.log('  FAIL ' + f));
  process.exit(failures.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
