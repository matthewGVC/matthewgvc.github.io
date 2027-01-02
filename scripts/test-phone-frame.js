/* ============================================================
   Browser test for the phone's frame and its Overview (assets/css/workspace-phone.css, sheet.js, workspace/more/, and the phone parts of
   workspace-shell.js, panel-keep.js, walkthrough.js and workspace/index.html). Supabase is stubbed: no live database is touched.

     - each role's tabs: four at most and More, one row, 44px or more, nothing cut off; a computer has no More and keeps its whole menu
     - More: what the tab bar has no room for and the footer's links, nobody else's; the Errors count is on it; a computer is sent to the Overview
     - Back: on pages that aren't tabs, to the page you came from, else to the tab it belongs to
     - the account menu, the search and a tile's list slide up: Close, Escape, a tap outside and a drag close them, and focus goes back
     - the Overview: number tiles with the card's own counts, photo cards five at a time, who has what for those who see every listing
     - no call, text or email button anywhere on it; no sideways scroll at 320, 375 and 390, nor with text at twice its size
     - Errors asks one question at a time and loses no line of the computer's; the Cheat Sheet's homes have photos; Tools puts the ones that suit a phone first
     - the tour finds every step's place on a phone

     node scripts/run-tests.js test-phone-frame.js
   ============================================================ */
'use strict';

const { chromium } = require('playwright');
const PHOTO = require('../assets/js/photo.js');
const BASE = process.env.BASE || 'http://localhost:8080';

let pass = 0; const failures = [];
function check(name, got, want) {
  const a = JSON.stringify(got), b = JSON.stringify(want);
  if (a === b) pass++; else failures.push('  - ' + name + '\n      expected ' + b + '\n      got      ' + a);
}
const M = (name, initials, role, market, markets) => ({ name, initials, role, market: market || null, markets: markets || null });
const WHO = {
  owner: M('Matt Bloomfield', 'MB', 'owner'), marketing: M('Sydney Test', 'ST', 'marketing'), ops: M('Ayuen Gai', 'AG', 'ops', 'NYC'),
  opsFL: M('Karl Brisard', 'KB', 'ops', 'FL'), agent: M('Katie Cook', 'KC', 'team', 'NYC'), agentFL: M('Nicole Melveney', 'NM', 'team', 'FL'), shared: M('GVC Team', 'GT', 'shared')
};
const FOUR = ['Overview', 'Resell', 'New Dev', 'Calendar', 'More'], LINKS = ['Track record', 'Platforms'];
const TABS = { owner: FOUR, marketing: FOUR, ops: FOUR, opsFL: FOUR, agent: ['Overview', 'Calendar', 'Cheat Sheet', 'More'], agentFL: ['Overview', 'New Dev', 'Calendar', 'More'], shared: ['Overview', 'Calendar', 'More'] };
const UNDER = { owner: ['Errors', 'Cheat Sheet', 'Tools'], marketing: ['Errors', 'Cheat Sheet'], ops: ['Errors', 'Cheat Sheet'], opsFL: ['Errors'], agent: [], agentFL: [], shared: [] };

const day = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
const COVER = 'https://samlsprod.blob.core.windows.net/photos/example.jpg';
const home = (i, o) => Object.assign({ id: 'p' + i, slug: 'home-' + i, label: i + ' Example St - 1A', kind: 'sale', market: 'NYC', stage: 'Live', stage_source: 'Asana', side: 'list', version: 1,
  core: { address: i + ' Example St', unit: '1A', agentIds: ['katie-cook'] }, facts: {}, milestones: {}, match: { list: [], dismissed: {} }, de: { cover: COVER + '?' + i }, dev_project_id: null }, o || {});
const ROWS = () => ({
  properties: [
    home(1, { match: { list: [{ code: 'M34', key: 'M34', text: 'The contract closing has passed.', values: { ccOn: day(-10) }, fixAt: 'Asana', who: [], since: day(-9) }], dismissed: {} } }),
    home(2, { milestones: { boardInterviewOn: { on: day(3), planned: true } } }), home(3), home(4), home(5), home(6), home(7, { de: null }), home(8, { market: 'FL', core: { address: '8 Example St', agentIds: [] } })],
  pitches: [], dev_projects: []
});
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

async function open(browser, o) {
  const ctx = await browser.newContext({ viewport: o.vp || { width: 390, height: 844 }, hasTouch: true }), page = await ctx.newPage(), errors = [], T = o.rows || ROWS(), w = WHO[o.who || 'owner'], photos = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(() => localStorage.setItem('gvc.props.session', JSON.stringify({ access_token: 't', refresh_token: 'r', expires_at: Date.now() + 1e8 })));
  await page.route(u => !u.href.startsWith(BASE), r => r.abort());
  await page.route('**/auth/v1/user', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'u1', email: 'x@example.com' }) }));
  await page.route('**/storage/v1/object/public/covers/**', r => { photos.push(r.request().url()); return o.noPhotos ? r.fulfill({ status: 404, body: '' }) : r.fulfill({ status: 200, contentType: 'image/png', body: PNG }); });
  await page.route('**/rest/v1/**', r => { const t = new URL(r.request().url()).pathname.split('/').pop().replace(/_seen$/, '');
    r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(t === 'members' ? [w] : t === 'claim_member' ? null : T[t] || []) }); });
  const go = p => page.goto(BASE + p, { waitUntil: 'networkidle' });
  await go(o.path || '/workspace/'); await page.waitForSelector('body.who-ready');
  if ((o.path || '/workspace/') === '/workspace/') await page.waitForSelector(o.vp && o.vp.width > 720 ? '#jobs .pj' : '#jobs .hc, #jobs .pj');
  return { page, ctx, errors, go, photos };
}
const shownTabs = p => p.$$eval('.nav a', as => as.filter(a => a.getClientRects().length).map(a => a.title));
const wide = p => p.evaluate(() => document.documentElement.scrollWidth - innerWidth);

(async () => {
  const browser = await chromium.launch(); let t, p;
  try {
    /* ---------- the tabs and More, for each role ---------- */
    for (const who of Object.keys(WHO)) {
      t = await open(browser, { who }); p = t.page;
      check(who + ': the tabs on a phone', await shownTabs(p), TABS[who]);
      check(who + ': one row, 44px or more each way, no name cut off', await p.$$eval('.nav a', as => { const on = as.filter(a => a.getClientRects().length), r = on.map(a => a.getBoundingClientRect());
        return [new Set(r.map(x => Math.round(x.top))).size, r.every(x => x.width >= 44 && x.height >= 44), on.every(a => a.scrollWidth <= a.clientWidth + 1)]; }), [1, true, true]);
      check(who + ': the Errors count is on More only for those who have Errors', await p.$eval('.nav a[data-nav="more"]', a => !!a.dataset.count), UNDER[who].length > 0 && who !== 'opsFL');
      await t.go('/workspace/more/'); await p.waitForSelector('#moreList .mo');
      const names = await p.$$eval('#moreList .mo b', b => b.map(x => x.textContent));
      check(who + ': More starts with what the tabs have no room for', names.slice(0, UNDER[who].length), UNDER[who]);
      check(who + ': More has nothing of Errors, Cheat Sheet or Tools beyond that', names.slice(UNDER[who].length).filter(n => ['Errors', 'Cheat Sheet', 'Tools'].includes(n)), []);
      check(who + ': More has every footer link this person has, and the footer steps aside', await p.evaluate(() => { const f = [...document.querySelectorAll('.foot-links a')].filter(a => !a.hidden).map(a => a.textContent.trim()), m = [...document.querySelectorAll('#moreList .mo b')].map(b => b.textContent.trim());
        return [f.length > 0, f.filter(x => !m.includes(x)), document.querySelector('.foot-links').getClientRects().length]; }), [true, [], 0]);
      check(who + ': More: its tab is lit, no Back, every line 44px or more', [await p.$eval('.nav a[aria-current="page"]', a => a.title), await p.isVisible('#wsBack'), await p.$$eval('.mo', e => e.every(x => x.getBoundingClientRect().height >= 44))], ['More', false, true]);
      check(who + ': no page errors', t.errors, []);
      await t.ctx.close();
    }
    t = await open(browser, { vp: { width: 1440, height: 900 } }); p = t.page;
    check('a computer: the whole menu, no More, no Back', [await shownTabs(p), await p.isVisible('#wsBack')], [['Overview', 'Resell', 'New Dev', 'Calendar', 'Cheat Sheet', 'Errors', 'Tools'], false]);
    check('a computer: a photo at the start of each row, the number where there is none, and no phone cards', await p.evaluate(() => [document.querySelectorAll('#jobs .pj').length, document.querySelectorAll('#jobs .pj .pic').length, document.querySelectorAll('#jobs .pj .pic img').length, document.querySelectorAll('#jobs .hc').length]), [8, 8, 7, 0]);
    check('a computer: the photos asked for are the small copies', t.photos.length > 0 && t.photos.every(u => /-(240|480)\.webp$/.test(u)), true);
    check('a computer: no phone parts on show', await p.$$eval('.ph-only, .sh-dim, #whoHas', e => e.filter(x => x.getClientRects().length).length), 0);
    await t.go('/workspace/more/'); await p.waitForURL(u => !/more/.test(u.pathname));
    check('a computer that opens More is sent to the Overview', new URL(p.url()).pathname, '/workspace/');
    await t.ctx.close();

    /* ---------- Back, and the title in the bar ---------- */
    t = await open(browser, {}); p = t.page;
    check('up and down: a list remembers its rows, not the houses beside one', await p.evaluate(() => {
      const u = document.createElement('ul'); u.setAttribute('data-turn', '');
      u.innerHTML = '<li><a class="rs" href="job/?dev=lot"><b>Lot</b></a><div class="nd-lot"><a href="job/?listing=h2">House 2</a></div></li><li><a class="rs" href="job/?dev=b"><b>B</b></a></li>';
      document.querySelector('main').append(u); const r = u.querySelector('.rs'); r.addEventListener('click', e => e.preventDefault()); r.click(); u.remove();
      const l = JSON.parse(sessionStorage.getItem('gvc.turn')); sessionStorage.removeItem('gvc.turn'); return l;
    }), [['?dev=lot', 'Lot'], ['?dev=b', 'B']]);
    check('Back: none on a tab', await p.isVisible('#wsBack'), false);
    await p.click('.nav a[data-nav="more"]'); await p.waitForSelector('#moreList .mo');
    await p.click('#moreList [data-more="platforms"]'); await p.waitForURL('**/platforms/'); await p.waitForSelector('body.who-ready');
    check('Back: there on a page under More, 44px tall', [await p.isVisible('#wsBack'), (await p.locator('#wsBack').boundingBox()).height >= 44], [true, true]);
    await p.click('#wsBack'); await p.waitForURL('**/more/');
    check('Back: to the page it was opened from', new URL(p.url()).pathname, '/workspace/more/');
    await t.ctx.close();
    t = await open(browser, { path: '/workspace/match/' }); p = t.page;
    await p.waitForSelector('#wsBack:visible'); await p.click('#wsBack'); await p.waitForURL('**/more/');
    check('Back: on a page opened by itself, to the tab it belongs to', new URL(p.url()).pathname, '/workspace/more/');
    await t.ctx.close();
    t = await open(browser, {}); p = t.page;
    const glass = () => p.evaluate(() => [getComputedStyle(document.querySelector('.top'), '::before').opacity, document.querySelector('.top').classList.contains('scrolled')]);
    const at0 = await glass(); await p.evaluate(() => scrollTo(0, 20)); await p.waitForTimeout(450); const at20 = await glass();
    await p.evaluate(() => scrollTo(0, 0)); await p.waitForTimeout(450);
    check('the bar is clear at the top, and solid as soon as the page slides behind it, before the title is in it', [at0, at20, await glass()], [['0', false], ['1', false], ['0', false]]);
    check('and both bars are solid: nothing shows through the tabs or Back', await p.evaluate(() => [getComputedStyle(document.querySelector('.nav')), getComputedStyle(document.querySelector('.top'), '::before')].map(s => [/^rgb\(/.test(s.backgroundColor), s.opacity === '1' || s.content !== 'normal', s.backdropFilter])), [[true, true, 'none'], [true, true, 'none']]);
    await p.evaluate(() => scrollTo(0, 500)); await p.waitForFunction(() => document.querySelector('.top').classList.contains('scrolled'));
    check('the title is in the bar once the big one has gone', [await p.textContent('#wsTitle'), await p.waitForFunction(() => getComputedStyle(document.getElementById('wsTitle')).opacity === '1', null, { timeout: 2000 }).then(() => true, () => false)], ['Overview', true]);

    /* ---------- the panels that slide up ---------- */
    await p.evaluate(() => scrollTo(0, 0));
    for (const [name, opener, panel] of [['account', '#wsMe', '#wsMenu'], ['search', '#wsSearchBtn', '#wsSearchPop']]) {
      const at = () => p.locator(panel).count();
      await p.click(opener); await p.waitForSelector(panel); await p.waitForTimeout(350);
      const box = await p.locator(panel).boundingBox();
      check(name + ': on the screen, edge to edge, with a Close button', [Math.round(box.x), Math.round(box.width), await p.isVisible(panel + ' .sh-x')], [0, 390, true]);
      if (name === 'search') check('search: the outline round the box is whole: 2px clear of the bar above it, which is drawn over it', await p.evaluate(() => { const i = document.querySelector('#wsSearchPop input').getBoundingClientRect(), b = document.querySelector('#wsSearchPop .sh-top').getBoundingClientRect(); return i.top - b.bottom >= 2; }), true);
      await p.click(panel + ' .sh-x'); await p.waitForTimeout(400);
      check(name + ': Close closes it, and focus goes back', [await at(), await p.evaluate(s => document.activeElement === document.querySelector(s), opener)], [0, true]);
      await p.click(opener); await p.waitForSelector(panel);
      check(name + ': the page behind can\'t be reached while it is up, and the focus is in it', await p.evaluate(s => [document.querySelector('main').inert, document.querySelector('.nav').inert, document.querySelector(s).contains(document.activeElement)], panel), [true, true, true]);
      await p.keyboard.press('Escape'); await p.waitForTimeout(400);
      check(name + ': Escape closes it, and the page can be used again', [await at(), await p.$$eval('[inert]', e => e.length)], [0, 0]);
      if (name === 'search') continue;   // it fills the screen: there is no outside
      await p.click(opener); await p.waitForSelector(panel); await p.waitForTimeout(350); await p.mouse.click(195, 30); await p.waitForTimeout(400);
      check(name + ': a tap outside closes it, and focus goes back', [await at(), await p.evaluate(s => document.activeElement === document.querySelector(s), opener)], [0, true]);
    }
    const sheet = () => p.locator('dialog.sheet').count();
    const tile = p.locator('#need [data-tile]').first(), n = parseInt(await tile.innerText(), 10);
    await tile.click(); await p.waitForSelector('dialog.sheet[open]'); await p.waitForTimeout(350);
    check('a tile opens the lines it counts, each 44px or more', [await p.locator('dialog.sheet .ln').count(), await p.$$eval('dialog.sheet .ln', e => e.every(x => x.getBoundingClientRect().height >= 44))], [n, true]);
    let b = await p.locator('dialog.sheet .sh-top').boundingBox();
    await p.mouse.move(195, b.y + 12); await p.mouse.down(); await p.mouse.move(195, b.y + 30, { steps: 4 }); await p.waitForTimeout(120); await p.mouse.move(195, b.y + 14, { steps: 4 }); await p.waitForTimeout(120); await p.mouse.up(); await p.waitForTimeout(400);
    check('a drag taken back leaves it open', await sheet(), 1);
    await p.mouse.move(195, b.y + 12); await p.mouse.down(); await p.mouse.move(195, b.y + 400, { steps: 8 }); await p.mouse.up(); await p.waitForTimeout(450);
    check('a drag down closes it', await sheet(), 0);
    await tile.click(); await p.waitForSelector('dialog.sheet[open]'); await p.waitForTimeout(350); await p.mouse.click(195, 40); await p.waitForTimeout(450);
    check('a tap outside closes it', await sheet(), 0);
    await tile.click(); await p.waitForSelector('dialog.sheet[open]'); await p.keyboard.press('Escape'); await p.waitForTimeout(450);
    check('Escape closes it, and focus goes back to the tile', [await sheet(), await p.evaluate(() => !!document.activeElement.closest('[data-tile]'))], [0, true]);

    await tile.click(); await p.waitForSelector('dialog.sheet[open]'); await p.setViewportSize({ width: 844, height: 390 }); await p.waitForTimeout(250);
    check('turned on its side with a list up: the list closes, and nothing is out of reach', [await sheet(), await p.$$eval('[inert]', e => e.length)], [0, 0]);
    await p.setViewportSize({ width: 390, height: 844 }); await p.click('#wsMe'); await p.waitForSelector('#wsMenu'); await p.setViewportSize({ width: 844, height: 390 }); await p.waitForTimeout(250);
    check('turned with the account menu up: the page can be used', await p.$$eval('[inert]', e => e.length), 0);
    await p.keyboard.press('Escape'); await p.setViewportSize({ width: 390, height: 844 }); await p.waitForTimeout(250);

    /* ---------- the Overview ---------- */
    check('the homes are cards, five to start with; More shows the rest', [await p.locator('#jobs .hc').count(), await p.locator('#jobs .hc.big').count()], [5, 1]);
    check('the first, with a photo, runs the full width', await p.$$eval('#jobs .hc', e => e[0].offsetWidth > e[1].offsetWidth * 1.8), true);
    await p.click('#jobs [data-cards]'); check('and all of them after it', await p.locator('#jobs .hc').count(), 8);
    check('who has what: the owner sees each agent, and the home with none', [await p.isVisible('#whoHas'), /Katie Cook/.test(await p.innerText('#whoHas')), /No agent yet/.test(await p.innerText('#whoHas'))], [true, true, true]);
    check('no call, text or email button on the page', await p.$$eval('main a[href^="tel:"], main a[href^="sms:"], main a[href^="mailto:"]', a => a.length), 0);
    for (const width of [320, 375, 390]) { await p.setViewportSize({ width, height: 844 }); await p.waitForTimeout(150); check(width + ' px: no sideways scroll', await wide(p) <= 0, true); }
    await p.evaluate(() => { document.documentElement.style.fontSize = '200%'; }); await p.waitForTimeout(150);
    check('text at twice its size: no sideways scroll', await wide(p) <= 0, true);
    await p.evaluate(() => { document.documentElement.style.fontSize = ''; });
    await p.setViewportSize({ width: 1280, height: 900 }); await p.waitForFunction(() => !document.querySelector('#jobs .hc'));
    check('made wide, the same page draws the computer\'s rows', await p.locator('#jobs .pj').count(), 8);
    check('no page errors', t.errors, []);
    await t.ctx.close();
    t = await open(browser, { who: 'agent' });
    check('who has what: not for an agent', await t.page.isVisible('#whoHas'), false);
    await t.ctx.close();
    t = await open(browser, { noPhotos: true }); await t.page.waitForTimeout(300);
    check('photos that aren\'t there: no broken picture, the number shows', await t.page.$$eval('#jobs .hc .pic', e => { const v = e.filter(x => x.getBoundingClientRect().top < innerHeight); return [v.length > 0, v.every(x => !x.querySelector('img') && x.querySelector('.pic-n').textContent.trim() !== '')]; }), [true, true]);
    check('the first home without a photo is a card like the others', await t.page.$$eval('#jobs .hc', e => Math.abs(e[0].offsetWidth - e[1].offsetWidth) < 2 && e[0].offsetTop === e[1].offsetTop), true);
    await t.ctx.close();

    /* ---------- the list keeps what a person picked ---------- */
    t = await open(browser, {}); p = t.page;
    const on = () => p.$$eval('#chips button[aria-pressed="true"]', b => b.map(x => x.dataset.f)), turn = async w => { await p.setViewportSize({ width: w, height: 844 }); await p.waitForTimeout(200); };
    check('a phone opens on Active', await on(), ['live']);
    await turn(1000); check('made wide with nothing picked: every listing, as a computer opens', await on(), ['all']);
    await turn(390); await p.click('#chips button[data-f="all"]'); await turn(1000); await turn(390);
    check('turned over and back, the list a person picked stays', await on(), ['all']);
    await t.go('/workspace/'); await p.waitForSelector('#jobs .hc, #jobs .pj');
    await turn(1000); await p.fill('#wsSearch', '3 example'); await p.waitForFunction(() => document.querySelectorAll('#jobs .pj').length === 1); await p.click('#jobs .pj'); await p.waitForURL('**/job/**'); await p.setViewportSize({ width: 390, height: 844 });
    await p.goBack(); await p.waitForSelector('#jobs .hc, #jobs .pj');
    check('Back on a phone to a list searched on its side: the whole list, for the box isn\'t there', await p.locator('#jobs .hc, #jobs .pj').count(), 8);
    await p.selectOption('#mktPick', 'NJ'); await p.waitForSelector('[data-clear]'); await p.click('[data-clear]');
    check('Show everything puts the market back too', [await p.$eval('#mktPick', s => s.value), await p.textContent('#mktNow')], ['', await p.$eval('#mktPick option', o => o.textContent)]);
    await t.ctx.close();
    const LINES = ROWS(); LINES.properties[2].match = { list: [{ code: 'M1', key: 'M1', text: 'No folder.', fixAt: 'Drive', who: [], since: day(-1) }], dismissed: {} };
    LINES.pitches = [{ id: 'q1', slug: 'pitch-1', label: '55 Example St', market: 'NYC', outcome: 'open', pitched_on: day(-5), core: { address: '55 Example St' }, match: { list: [{ code: 'M1', key: 'M1', text: 'No folder.', fixAt: 'Drive', who: [], since: day(-1) }], dismissed: {} } }];
    for (const who of ['owner', 'marketing', 'ops']) {
      t = await open(browser, { who, rows: LINES }); p = t.page;
      check(who + ': the tile counts the lines the badge on More does', [await p.$eval('#mmTotal b', b => b.textContent) === await p.$eval('.nav a[data-nav="more"]', a => a.dataset.count), +(await p.$eval('#mmTotal b', b => b.textContent)) > 0], [true, true]);
      await t.ctx.close();
    }
    t = await open(browser, { who: 'agent', path: '/workspace/job/?listing=home-1' });
    check('Back on a listing opened by itself: an agent\'s Overview, for they have no Resell', await t.page.$eval('#wsBack', a => new URL(a.href).pathname), '/workspace/');
    await t.ctx.close();

    /* ---------- Errors, the Cheat Sheet and Tools ---------- */
    const li = (code, o) => Object.assign({ code, key: code, text: 'What ' + code + ' says.', values: {}, fixAt: 'Asana', who: [], since: day(-9) }, o || {});
    const ER = () => { const R = ROWS(), has = (i, list) => Object.assign(R.properties[i], { asana_gid: 'g' + i, asana: { gid: 'g' + i, name: R.properties[i].label }, match: { list, dismissed: {} } });
      has(0, [li('M34', { values: { ccOn: day(-10) } }), li('M43')]); has(1, [li('M9', { values: { exclusiveExpiresOn: day(-3) } }), li('M30')]); has(2, [li('M34', { values: { ccOn: day(-2) } })]); has(7, [li('M43')]);
      R.sync_state = [{ kind: 'fix-write', checked_at: new Date().toISOString(), ok: true, detail: 'on:NYC,NJ,FL' }]; return R; };
    const linesOf = q => q.$$eval('#groups .mline', e => e.map(x => x.dataset.id + ' ' + x.dataset.key).sort());
    for (const who of ['owner', 'marketing', 'ops', 'opsFL']) {
      t = await open(browser, { who, path: '/workspace/match/', rows: ER(), vp: { width: 1440, height: 900 } }); await t.page.waitForSelector('#groups .mline');
      const all = await linesOf(t.page); await t.ctx.close();
      t = await open(browser, { who, path: '/workspace/match/', rows: ER() }); p = t.page; await p.waitForSelector('.ask');
      check(who + ': Errors on a phone has every line the computer has, each once', await linesOf(p), all);
      check(who + ': Errors: nothing sideways, no page errors', [await wide(p) <= 0, t.errors], [true, []]);
      if (who === 'owner') {
        const at = () => p.evaluate(() => [document.querySelector('.ask .job').textContent, document.querySelector('#askH').textContent]);
        const first = await at(); check('Errors: the first question is about the exclusive, with its two answers', [first, await p.$$eval('.ask .act > .b:not(.quiet)', e => e.filter(x => x.getClientRects().length).map(x => x.textContent.trim()).slice(0, 2))], [['2 Example St - 1A', 'Was the exclusive renewed?'], ['Yes, renewed', 'No, it ended']]);
        await p.click('.ask [data-skip]'); const next = await at();
        check('Errors: Skip goes to the next question and puts the reader on it; the one skipped is in its list', [next[1], await p.evaluate(() => document.activeElement.id), await p.$$eval('.eg[data-q="lM9"] .mline', e => e.length)], ['Did it close?', 'askH', 1]);
        await p.click('.ask [data-ans]');
        check('Errors: Not yet opens the form on the new expected closing, and nothing is saved', [await p.$eval('.ask .fxf', f => f.hidden), await p.$eval('.ask .fxf input[type="radio"]:checked', i => i.value), await p.$eval('.ask [data-heresave]', b => b.disabled)], [false, '1', true]);
        await p.click('.ask [data-hereoff]'); for (let i = 0; i < 8; i++) await p.click('.ask [data-skip]');
        check('Errors: skipping goes round, never to an empty page', (await at()).every(Boolean), true);
        // a form open in a list stays, with what is in it, through Skip and a turn of the phone
        const held = () => p.evaluate(() => { const f = document.querySelector('.fxf:not([hidden])'), i = f && f.querySelector('input[type="date"]'), l = f && f.closest('.mline'); return [l && l.dataset.id + ' ' + l.dataset.key, i && i.value, f && f.querySelector('input[type="radio"]:checked').value]; });
        const row = await p.$eval('.eg .mline[data-key="M34"]', l => { l.closest('.eg').open = true; l.querySelector('[data-here]').click(); return l.dataset.id + ' ' + l.dataset.key; });
        await p.fill('.eg .fxf:not([hidden]) input[type="date"]', day(-1)); const mine = await held();
        await p.click('.ask [data-skip]'); const after = await held(); await p.setViewportSize({ width: 844, height: 390 }); await p.waitForSelector('#list'); const wideNow = await held();
        await p.setViewportSize({ width: 390, height: 844 }); await p.waitForSelector('.ask');
        check('Errors: a form half filled in stays as it was through Skip and the phone being turned', [mine, after, wideNow, await held()], [mine, mine, mine, mine]); check('Errors: and it is that line\'s own', [mine[0], mine[1]], [row, day(-1)]);
        await p.keyboard.press('Escape'); await p.focus('.fxf:not([hidden]) input[type="date"]').catch(() => {}); if (await p.$('.fxf:not([hidden])')) await p.keyboard.press('Escape');
        check('Errors: Escape still closes it', [await p.$$eval('.fxf:not([hidden])', e => e.length), t.errors], [0, []]);
        await p.selectOption('#mktPick', 'FL'); check('Errors: one market at a time', [await linesOf(p), await p.textContent('#mktNow')], [['p8 M43'], 'Florida']);
      }
      await t.ctx.close();
    }
    t = await open(browser, { who: 'agent', path: '/workspace/cheat-sheet/' }); p = t.page; await p.waitForSelector('#csList button');
    check('Cheat Sheet: each home once, New York\'s only, with its photo or its number', await p.$$eval('#csList button', b => [b.length, b.filter(x => x.querySelectorAll('.pic').length === 1).length]), [7, 7]);
    await p.click('#csList button'); await p.waitForSelector('.cs-head h2');
    check('Cheat Sheet: a home open: the page keeps its title for a screen reader, nothing sideways, no page errors', [await p.$eval('h1', h => [h.textContent, getComputedStyle(h).display !== 'none', h.getClientRects().length > 0]), await wide(p) <= 0, t.errors], [['Cheat Sheet', true, true], true, []]);
    await t.ctx.close();
    for (const vp of [{ width: 390, height: 844 }, { width: 1440, height: 900 }]) {
      t = await open(browser, { path: '/workspace/tools/', vp }); p = t.page;
      check('Tools at ' + vp.width + ': every tool once' + (vp.width < 721 ? ', the ones that suit a phone first' : ', and no phone list'), await p.evaluate(() => { const on = [...document.querySelectorAll('.tool')].filter(a => a.getClientRects().length).map(a => a.getAttribute('href')), all = new Set([...document.querySelectorAll('.tools:not(#easy) .tool')].map(a => a.getAttribute('href')));
        return [on.length === all.size && new Set(on).size === all.size, [...document.querySelectorAll('.tl-h')].filter(h => h.getClientRects().length)[0].textContent]; }), [true, vp.width < 721 ? 'Easy on a phone' : 'Listing marketing']);
      if (vp.width > 720) check('Tools on a computer: no gap over the first heading', await p.$eval('.tl-h.first', h => getComputedStyle(h).marginTop), '0px');
      await t.ctx.close();
    }

    /* ---------- the tour ---------- */
    for (const who of ['owner', 'agent', 'opsFL']) {
      t = await open(browser, { who }); p = t.page;
      const W = WHO[who];
      check(who + ': every step of the tour has its place on a phone', await p.evaluate(w => window.GVC_WALK.missing('overview', w), W), []);
      const told = []; await p.evaluate(w => window.GVC_WALK.start('overview', w), W);
      for (let i = 0; i < 20 && await p.locator('.walk').count(); i++) { told.push(await p.textContent('.walk h3')); await p.click('.walk [data-w=next]'); }
      check(who + ': the tour speaks of the Cheat Sheet and Errors only to those who have them', [told.includes('Cheat Sheet'), told.includes('Errors')], [who !== 'opsFL', who !== 'agent']);
      await t.ctx.close();
    }
  } catch (e) { failures.push('  - stopped: ' + e.stack); }
  await browser.close();
  if (failures.length) { console.log(failures.join('\n')); console.log(pass + ' passed, ' + failures.length + ' failed'); process.exit(1); }
  console.log(pass + ' passed');
})();
