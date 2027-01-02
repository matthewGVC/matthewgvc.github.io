/* ============================================================
   "How we name and file" (workspace/guide/, assets/js/guide.js): the cards are drawn from the naming rule,
   the folder standard and the place-folder table, so the page can't show what the checks reject.

     node scripts/test-guide.js                                       Node part only
     BASE=http://localhost:8096 node scripts/test-guide.js            plus the browser part (a server is up)
   Made-up session and rows; nothing real is read or written.
   ============================================================ */
'use strict';

const NAME = require('../assets/js/naming.js');
const RULES = require('../assets/js/drive-rules.js');
const PF = require('../assets/js/place-folder.js');
const MK = require('../assets/js/markets.js');
const G = require('../assets/js/guide.js');

let pass = 0;
const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}

const IDS = ['nyc-unit', 'nj-resale', 'fl-resale', 'rental', 'single-build', 'multi-build', 'development', 'showing'];
check('eight cards in order (the seven places, then the showing card)', G.CARDS.map(c => c.id), IDS);
const PLACES = G.CARDS.filter(c => !c.plain);
check('every place card has a title, a place for the name, a layout type and examples',
  PLACES.map(c => !!(c.title && c.asanaWhere && RULES.layout(c.type) && c.examples.length)), PLACES.map(() => true));
check('examples per card', G.CARDS.map(c => c.examples.length), [1, 1, 1, 2, 1, 1, 1, 2]);
check('layout types', PLACES.map(c => c.type), ['resale', 'resale', 'resale', 'rental', 'sfh', 'sfh', 'newdev']);

/* the showing card (stage 10, decision 68): words only, no folders */
const SH = G.CARDS.find(c => c.id === 'showing');
check('showing card: a card of words, no folder layout', [SH.plain, SH.type, SH.title], [true, null, 'Showings on the calendar']);
check('showing card: the title pattern, Location, CANCELED in front, older events left as they are',
  [/initials, " - Showing - ", the other agent's name, and their firm/.test(SH.rules[0]), /Location is our place's name/.test(SH.rules[1]), /CANCELED in front/.test(SH.rules[2]), /^Older events don't need renaming/.test(SH.rules[3])], [true, true, true, true]);
check('showing card: its examples follow the pattern, and the second is the cancelled one', SH.examples.map(e => /^(CANCELED )?[A-Z]{2} - Showing - .+ \(.+\)$/.test(e.name)), [true, true]);
check('showing card: Location is a place name the NYC card writes', SH.examples.map(e => e.where), Array(2).fill(G.CARDS[0].examples[0].name));

/* the guide can't show a name the rule rejects */
PLACES.forEach(c => c.examples.forEach(e => {
  const r = NAME.ruleName(e.name, { market: e.market, cityHood: e.cityHood || '', rental: !!e.rental, devHouse: !!e.devHouse });
  check(c.id + ': "' + e.name + '" passes the naming rule', [r.sure, r.name], [true, e.name]);
}));
const dev = G.CARDS.find(c => c.id === 'development').examples[0];
check('the development card shows its title beside its address', [dev.projectTitle, dev.name], ['Le Reve', '200 E Boca Raton Rd']);
check('"Le Reve" is a title, not a place name', NAME.ruleName('Le Reve', { market: 'FL' }).sure, false);

/* the paths are the table's */
const NY = MK.folders('NYC'), NJ = MK.folders('NJ'), FL = MK.folders('FL');
const byId = id => G.CARDS.find(c => c.id === id);
check('nyc-unit path', byId('nyc-unit').examples[0].path, PF.placeFolder({ market: 'NYC', type: 'resale', name: '400 E59 - 3H' }).path);
check('nyc-unit path value', byId('nyc-unit').examples[0].path, NY.resale + '/400 E59/3H');
check('nj-resale path', byId('nj-resale').examples[0].path, PF.placeFolder({ market: 'NJ', type: 'resale', name: '401 Brown St', town: 'Red Bank' }).path);
check('nj-resale town', byId('nj-resale').examples[0].cityHood, 'Red Bank');
check('fl-resale path', byId('fl-resale').examples[0].path, PF.placeFolder({ market: 'FL', type: 'resale', name: '102 SE 5th Ave - 8' }).path);
check('rental paths', byId('rental').examples.map(e => [e.market, e.name, e.path]), [
  ['NJ', '84 Diane Dr (Rental)', PF.placeFolder({ market: 'NJ', type: 'rental', name: '84 Diane Dr (Rental)' }).path],
  ['NYC', '106 CPS - 8A (Rental)', PF.placeFolder({ market: 'NYC', type: 'rental', name: '106 CPS - 8A (Rental)' }).path]]);
check('single build path', byId('single-build').examples[0].path, 'GVC - New Jersey/New Development/619 Bradley Ave');
check('multi build path', byId('multi-build').examples[0].path, 'GVC - New Jersey/New Development/315 Forman Ave/House 2');
check('development path', byId('development').examples[0].path, FL.newdev + '/3 - Le Reve');
check('development path value', byId('development').examples[0].path, 'GVC - Florida/New Development/3 - Le Reve');
check('roots shown', [NY.resale, NJ.resale, NJ.rental, NJ.newdev, FL.resale, FL.newdev],
  ['GVC - New York/Building Information', 'GVC - New Jersey/1. Residential Sales/1. Resale', 'GVC - New Jersey/Rentals', 'GVC - New Jersey/New Development', 'GVC - Florida/Resale', 'GVC - Florida/New Development']);

/* the trees are the folder standard */
const tree = G.tree('sfh');
check('tree begins with Photos', tree[0], 'Photos');
check('tree has its children indented', tree.slice(1, 3), ['  1 Raw', '  2 Edits']);
check('tree has Architecturals & Site Plan', tree.indexOf('Architecturals & Site Plan') !== -1, true);
check('tree of an unknown type', G.tree('nope'), []);
check('tree length = every folder and child', G.tree('resale').length, RULES.layout('resale').reduce((n, f) => n + 1 + f.children.length, 0));

/* the rule lines */
check('rule lines name the property types (decision 17)', G.PROPERTY_TYPES, ['Co-op', 'Condo', 'Cond-op', 'Townhouse', 'Single Family Home', 'Land', 'Commercial', 'Industrial', 'Mixed Use']);
const all = PLACES.map(c => c.rules.join(' ')).join(' ');
check('rules mention combined units and the starter folders', [/18\/19E/.test(all), /Photos\/1 Raw/.test(all), /Selects/.test(all)], [true, true, true]);
check('no card carries a banned word', /\b(DE|helper)\b/.test(JSON.stringify(G.CARDS)), false);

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
  const errors = [], reads = [];
  page.on('pageerror', e => errors.push(e.message));
  if (o.signedIn !== false) await page.addInitScript(() => localStorage.setItem('gvc.props.session', JSON.stringify({ access_token: 't', refresh_token: 'r', expires_at: Date.now() + 1e8 })));
  await page.addInitScript(() => { delete window.showDirectoryPicker; });
  await page.route('**/rest/v1/**', r => {
    const table = new URL(r.request().url()).pathname.split('/').pop().replace(/_seen$/, '');
    reads.push(table);
    const body = table === 'members' ? [{ name: 'Matt Bloomfield', initials: 'MB', role: o.role || 'owner', market: 'NYC' }] : [];
    r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  });
  await page.route('**/auth/v1/user', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'u1', email: 'matt@example.com' }) }));
  await page.route('http://localhost:47610/**', r => r.abort());
  await page.goto(BASE + (o.path || '/workspace/guide/'), { waitUntil: 'networkidle' });
  await page.waitForTimeout(400);
  return { page, errors, reads, ctx };
}
const visible = (page, sel) => page.isVisible(sel).catch(() => false);

(async () => {
  const browser = await chromium.launch();

  /* signed out: the sign-in box only */
  let t = await open(browser, { signedIn: false });
  check('signed out: gate, no cards, no reads', [await visible(t.page, '#gate'), await t.page.$$eval('.gcard', n => n.length), t.reads, t.errors], [true, 0, [], []]);
  await t.ctx.close();

  /* signed in: eight cards */
  t = await open(browser);
  check('cards render, in order: the other how-tos, the shared rules, then one each', await t.page.$$eval('.gcard', n => n.map(e => e.id)), ['how-tos', 'every-job'].concat(IDS));
  check('the how-tos: a name, where it is kept and what it says, each opening in a new tab', await t.page.$$eval('#how-tos li', n => n.map(e => [e.querySelector('a').textContent, e.querySelector('a').getAttribute('href'), e.querySelector('a').target, e.querySelector('a').rel, e.querySelector('.chip').textContent, e.querySelector('p').textContent.length > 20])),
    G.HOWTOS.map(h => [h.name, h.url, '_blank', 'noopener', h.where, true]));
  const common = await t.page.$$eval('#every-job .grules li', n => n.map(e => e.textContent));
  check('the shared rules are said once, on their own card, and on no place card',
    [common.length, await t.page.$$eval('.gcard:not(#every-job):not(#how-tos) .grules li', (n, c) => n.filter(e => c.indexOf(e.textContent) !== -1).length, common)], [5, 0]);
  check('every place card still has rules of its own', await t.page.$$eval('.gcard:not(#every-job):not(#how-tos)', n => n.filter(e => !e.querySelector('.grules li')).map(e => e.id)), []);
  check('a card with the same folders as an earlier one links to it instead of repeating them',
    await t.page.$$eval('.gsame a', n => n.map(a => { const to = document.querySelector(a.getAttribute('href')); return !!(to && to.querySelector('.gtree') && (to.compareDocumentPosition(a) & Node.DOCUMENT_POSITION_FOLLOWING)); })).then(h => [h.length > 0, h.every(Boolean)]), [true, true]);
  check('no gate, no page errors', [await visible(t.page, '#gate'), t.errors], [false, []]);
  check('no tab is lit: the Guide is not the Errors page', await t.page.$$eval('.nav a[aria-current="page"]', n => n.map(a => a.getAttribute('href'))), []);
  if (process.env.SHOTS) { await t.page.setViewportSize({ width: 1280, height: 900 }); await t.page.screenshot({ path: process.env.SHOTS + '/guide-1280.png' }); await t.page.setViewportSize({ width: 375, height: 812 }); await t.page.screenshot({ path: process.env.SHOTS + '/guide-375.png' }); await t.page.setViewportSize({ width: 1280, height: 720 }); }
  const body = await t.page.$eval('body', e => e.innerText);
  const bad = ['DE', 'helper', 'Helper'].filter(w => new RegExp('\\b' + w + '\\b').test(body));
  check('banned words absent from the page', bad, []);
  check('each place card shows a tree and an example path; the showing card has examples and no tree', await t.page.$$eval('.gcard:not(#every-job):not(#how-tos)', n => n.map(e => !!((e.querySelector('.gtree') || e.querySelector('.gsame')) && e.querySelector('.gpath')))), IDS.map(id => id !== 'showing'));
  check('the showing card draws its two examples with a Location line each', await t.page.$$eval('#showing .gex .gpath', n => n.map(e => e.textContent)), ['Location: 400 E59 - 3H', 'Location: 400 E59 - 3H']);
  check('the footer has the link, first', await t.page.$$eval('.foot-links a', n => n.map(a => a.textContent)[0]), 'How we name and file');
  check('scrolled to the top without a hash', await t.page.evaluate(() => window.scrollY), 0);
  await t.ctx.close();

  /* stage 8: the Guide is for the owner, admin, marketing and ops (Matt: agents and the shared sign-in "shouldn't need to"); anyone else gets the shell's refusal (the page's main stays hidden) */
  for (const role of ['team', 'shared']) {
    t = await open(browser, { role });
    check(role + ': the Guide is refused; its main stays hidden', [await t.page.$eval('main', e => e.hidden), ((await t.page.$eval('.ws-refuse', e => e.textContent).catch(() => '')) || '').startsWith('This page isn\'t part of your workspace.')], [true, true]);
    await t.ctx.close();
  }
  for (const role of ['admin', 'marketing', 'ops']) {
    t = await open(browser, { role });
    check(role + ': opens the Guide, with the how-tos they can open', [await t.page.$$eval('.gcard', n => n.length), await t.page.$$eval('#how-tos li', n => n.length)], [IDS.length + 2, role === 'ops' ? 2 : 3]);
    await t.ctx.close();
  }

  /* a card by its hash: after the cards draw, it scrolls into view and is marked */
  t = await open(browser, { path: '/workspace/guide/#nj-resale' });
  const nj = await t.page.evaluate(() => { const e = document.getElementById('nj-resale'), r = e.getBoundingClientRect(); return { top: r.top, h: innerHeight, mark: e.classList.contains('on'), y: scrollY }; });
  check('#nj-resale scrolls to that card and marks it', [nj.y > 0, nj.top >= 0 && nj.top < nj.h, nj.mark], [true, true, true]);
  await t.ctx.close();

  /* an unknown hash leaves the page at the top */
  t = await open(browser, { path: '/workspace/guide/#no-such-card' });
  check('unknown hash stays at the top, nothing marked', [await t.page.evaluate(() => scrollY), await t.page.$$eval('.gcard.on', n => n.length), t.errors], [0, 0, []]);
  await t.ctx.close();

  /* phone: no sideways scroll */
  t = await open(browser, { viewport: { width: 375, height: 812 } });
  check('375 px: no horizontal scroll', await t.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 0), true);
  await t.ctx.close();

  /* the footer link on the Errors page and the Overview */
  for (const [path, href] of [['/workspace/match/', '/workspace/guide/'], ['/workspace/', '/workspace/guide/']]) {
    t = await open(browser, { path });
    check('footer link on ' + path, await t.page.$eval('.foot-links a', a => new URL(a.href).pathname), href);
    await t.ctx.close();
  }

  await browser.close();
  console.log(pass + ' passed');
  if (failures.length) { console.log(failures.length + ' FAILED:\n  ' + failures.join('\n  ')); process.exit(1); }
})().catch(e => { console.error(e); process.exit(1); });
