/* ============================================================
   "Platforms we use" (workspace/platforms/, assets/js/platforms.js): every app and site the team works in.

     node scripts/test-platforms.js                                   Node part only
     BASE=http://localhost:8096 node scripts/test-platforms.js        plus the browser part (a server is up)
   Made-up session and rows; nothing real is read or written, and the page loads no outside site.
   ============================================================ */
'use strict';

const fs = require('fs'), path = require('path');
const PL = require('../assets/js/platforms.js');
const ROOT = path.join(__dirname, '..');

let pass = 0;
const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}

const ids = PL.LIST.map(x => x.id), groups = PL.GROUPS.map(g => g[0]);
check('ids are unique', ids.length, new Set(ids).size);
check('every platform sits in a known group', PL.LIST.filter(x => groups.indexOf(x.group) === -1).map(x => x.id), []);
check('every group has at least one platform', groups.filter(g => !PL.inGroup(g).length), []);
check('a fully comprehensive list: at least 80 platforms', PL.LIST.length >= 80, true);
check('every platform says what it is for', PL.LIST.filter(x => !x.name || !x.what).map(x => x.id), []);
check('everything in use says who uses it', PL.LIST.filter(x => x.group !== 'old' && !x.who).map(x => x.id), []);
check('fub is one of the four words', PL.LIST.filter(x => ['', 'yes', 'past', 'in'].indexOf(x.fub) === -1).map(x => x.id), []);
check('links are https', PL.LIST.filter(x => x.url && !/^https:\/\//.test(x.url)).map(x => x.id), []);
check('every logo named is a file in assets/logos/platforms', PL.LIST.filter(x => x.logo && !fs.existsSync(path.join(ROOT, 'assets', 'logos', 'platforms', x.logo + '.png'))).map(x => x.id), []);
const files = fs.readdirSync(path.join(ROOT, 'assets', 'logos', 'platforms')).map(f => f.replace(/\.png$/, ''));
const used = new Set(PL.LIST.map(x => x.logo).filter(Boolean));
check('no logo file sits unused', files.filter(f => !used.has(f)), []);
check('an unconfirmed platform says so in its note', PL.LIST.filter(x => !x.seen && !/^Not confirmed/.test(x.more)).map(x => x.id), []);
check('used to feed Follow Up Boss (Realtor.com never did: its lead flow holds no people)', PL.LIST.filter(x => x.fub === 'past').map(x => x.id).sort(), ['apartments', 'flodesk', 'homes', 'jotform', 'mailerlite', 'mojo', 'redx', 'streeteasy', 'zillow']);
check('the four feeding Follow Up Boss today, plus Le Reve reconnected', PL.LIST.filter(x => x.fub === 'yes').map(x => x.id).sort(), ['casa-site', 'edge-site', 'lereve-site', 'meta-ads', 'spacio']);
const text = JSON.stringify(PL.LIST);
check('no banned word (Elliman, not DE; no helper)', /\b(DE|helper|Helper)\b/.test(text), false);
check('no price, key, password or email address', /\$\s?\d|\bapi key\b|password:|[a-z0-9._-]+@[a-z0-9-]+\.(com|io)/i.test(text), false);
check('search: every word must match', [PL.matches(PL.LIST.find(x => x.id === 'fub'), 'lead desk'), PL.matches(PL.LIST.find(x => x.id === 'fub'), 'lead zebra'), PL.matches(PL.LIST[0], '')], [true, false, true]);

if (!process.env.BASE) {
  console.log(pass + ' passed (Node part only; set BASE for the browser part)');
  if (failures.length) { console.log(failures.length + ' FAILED:\n  ' + failures.join('\n  ')); process.exit(1); }
  process.exit(0);
}

/* ---------------- the browser part ---------------- */
const { chromium } = require('playwright');
const BASE = process.env.BASE;

async function open(browser, o) {
  o = o || {};
  const ctx = await browser.newContext(o.viewport ? { viewport: o.viewport } : {});
  const page = await ctx.newPage();
  const errors = [], outside = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('request', r => { const u = new URL(r.url()); if (!/^(localhost|127\.0\.0\.1)$/.test(u.hostname) && !/supabase/.test(u.hostname)) outside.push(u.hostname); });
  if (o.signedIn !== false) await page.addInitScript(() => localStorage.setItem('gvc.props.session', JSON.stringify({ access_token: 't', refresh_token: 'r', expires_at: Date.now() + 1e8 })));
  await page.addInitScript(() => { delete window.showDirectoryPicker; });
  await page.route('**/rest/v1/**', r => {
    const table = new URL(r.request().url()).pathname.split('/').pop().replace(/_seen$/, '');
    const body = table === 'members' ? [{ name: 'Matt Bloomfield', initials: 'MB', role: o.role || 'owner', market: 'NYC' }] : [];
    r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  });
  await page.route('**/auth/v1/user', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'u1', email: 'matt@example.com' }) }));
  await page.route('http://localhost:47610/**', r => r.abort());
  await page.goto(BASE + (o.path || '/workspace/platforms/'), { waitUntil: 'networkidle' });
  await page.waitForTimeout(400);
  return { page, errors, outside, ctx };
}
const visible = (page, sel) => page.isVisible(sel).catch(() => false);
const shownIds = page => page.$$eval('.pl', n => n.filter(e => e.offsetParent !== null).map(e => e.dataset.id));

(async () => {
  const browser = await chromium.launch();

  let t = await open(browser, { signedIn: false });
  check('signed out: the sign-in box, no list', [await visible(t.page, '#gate'), await visible(t.page, '#list'), t.errors], [true, false, []]);
  await t.ctx.close();

  t = await open(browser);
  const p = t.page;
  check('signed in: every platform drawn, in its group', await p.$$eval('.pl-group', n => n.map(g => [g.id, g.querySelectorAll('.pl').length])), PL.GROUPS.map(g => ['g-' + g[0], PL.inGroup(g[0]).length]));
  check('no page errors, nothing loaded from another site', [t.errors, t.outside], [[], []]);
  check('every logo loaded (none fell back to a letter)', await p.$$eval('.pl-logo img', n => n.filter(i => !i.complete || !i.naturalWidth).length), 0);
  check('closed at first; a click opens the details and the link', await p.$$eval('details.pl[open]', n => n.length), 0);
  await p.click('.pl[data-id="fub"] summary');
  check('Follow Up Boss opens with who uses it and its link in a new tab',
    await p.$eval('.pl[data-id="fub"]', e => [e.open, e.querySelector('dd').textContent.includes('Karl'), e.querySelector('.pl-go').getAttribute('href'), e.querySelector('.pl-go').target, e.querySelector('.pl-go').rel]),
    [true, true, 'https://app.followupboss.com/', '_blank', 'noopener']);
  await p.fill('#q', 'open house');
  check('search narrows the list to what matches', await shownIds(p), PL.LIST.filter(x => PL.matches(x, 'open house')).map(x => x.id));
  await p.fill('#q', 'zzzz');
  check('no match: one line says so', await visible(p, '#none'), true);
  await p.fill('#q', '');
  await p.click('.pl-filter [data-f="fub"]');
  check('Feeds Follow Up Boss filter', await shownIds(p), PL.LIST.filter(x => x.fub === 'yes').map(x => x.id));
  await p.click('.pl-filter [data-f="likely"]');
  check('Not confirmed filter', await shownIds(p), PL.LIST.filter(x => !x.seen).map(x => x.id));
  check('the group index follows the filter', await p.$$eval('.pl-index a', n => n.filter(a => !a.hidden).map(a => a.dataset.g)), PL.GROUPS.map(g => g[0]).filter(g => PL.inGroup(g).some(x => !x.seen)));
  await p.click('.pl-filter [data-f="all"]');
  const body = await p.$eval('body', e => e.innerText);
  check('banned words absent from the page', ['DE', 'helper', 'Helper'].filter(w => new RegExp('\\b' + w + '\\b').test(body)), []);
  check('no tab is lit', await p.$$eval('.nav a[aria-current="page"]', n => n.length), 0);
  await t.ctx.close();

  /* the search at the top works here and on Builds, as on every page (both pages once left out places.js, so every search failed) */
  for (const at of ['/workspace/platforms/', '/workspace/site/']) {
    t = await open(browser, { path: at });
    await t.page.click('#wsSearchBtn'); await t.page.fill('#wsSearchPop input', 'zzzz'); await t.page.waitForTimeout(600);
    check(at + ': the search answers', [/couldn.t load/i.test(await t.page.$eval('#wsSearchPop', e => e.textContent)), /No job|Nothing matches/.test(await t.page.$eval('#wsSearchPop', e => e.textContent)), t.errors], [false, true, []]);
    await t.ctx.close();
  }

  /* every person on the team may open it; the shared sign-in gets the shell's refusal */
  for (const role of ['admin', 'marketing', 'ops', 'team']) {
    t = await open(browser, { role });
    check(role + ': opens the page', [await t.page.$$eval('.pl', n => n.length), await t.page.$eval('main', e => e.hidden)], [PL.LIST.length, false]);
    await t.ctx.close();
  }
  t = await open(browser, { role: 'shared' });
  check('shared sign-in: refused, main hidden', await t.page.$eval('main', e => e.hidden), true);
  await t.ctx.close();

  /* phone */
  t = await open(browser, { viewport: { width: 375, height: 812 } });
  check('375 px: no horizontal scroll', await t.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await t.page.click('.pl[data-id="asana"] summary');
  check('375 px: an opened platform stays inside the screen', await t.page.$eval('.pl[data-id="asana"]', e => e.getBoundingClientRect().right <= innerWidth), true);
  await t.ctx.close();

  /* the footer link, from the Overview */
  t = await open(browser, { path: '/workspace/' });
  check('the Overview footer links to the page', await t.page.$$eval('.foot-links a[data-foot="platforms"]', n => n.map(a => [a.textContent, new URL(a.href).pathname, a.hidden])), [['Platforms we use', '/workspace/platforms/', false]]);
  await t.ctx.close();

  await browser.close();
  console.log(pass + ' passed');
  if (failures.length) { console.log(failures.length + ' FAILED:\n  ' + failures.join('\n  ')); process.exit(1); }
})().catch(e => { console.error(e); process.exit(1); });
