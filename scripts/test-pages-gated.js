/* ============================================================
   Every workspace page is gated by who-sees (stage 8 review fix: Resell had no data-page, so it was never gated).

     (a) static: every workspace/<page>/index.html and workspace/index.html has a data-page the rules know
         (GVC_SEES.of(owner).pages); workspace/tv/ (its own page, its own login) is exempt; workspace/add-place/ has data-page add-place (owner, admins and ops, who-sees.js)
     (b) browser, real pages (Resell, Tools, Add a property, and Errors for an agent): an agent and the shared sign-in get the refusal line and a
         hidden <main> (Errors too); the owner is let in; ops and an admin let in and marketing refused on Add a property; the deal records for the owner,
         an admin and ops only.
         The other pages are covered by (a) (every page has a data-page the rules know, the owner's list) and by the GATE table
         in test-shell-sees.js (who is let in or refused, on a fixture page).

     BASE=http://localhost:8091 node scripts/test-pages-gated.js
   ============================================================ */
'use strict';

const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const BASE = process.env.BASE || 'http://localhost:8080';
const ROOT = path.join(__dirname, '..');

let pass = 0;
const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}

/* ---------- (a) static ---------- */
const SEES = require('../assets/js/who-sees.js');
const KNOWN = SEES.of({ name: 'Matt Bloomfield', role: 'owner' }).pages;
const EXEMPT = ['tv'];
const files = [path.join('workspace', 'index.html')].concat(
  fs.readdirSync(path.join(ROOT, 'workspace'), { withFileTypes: true })
    .filter(d => d.isDirectory() && EXEMPT.indexOf(d.name) === -1 && fs.existsSync(path.join(ROOT, 'workspace', d.name, 'index.html')))
    .map(d => path.join('workspace', d.name, 'index.html')));
for (const f of files) {
  const html = fs.readFileSync(path.join(ROOT, f), 'utf8');
  const m = /<body\b[^>]*\sdata-page="([^"]*)"/.exec(html);
  check(f + ': has a data-page the who-sees rules know', [!!m, m ? KNOWN.indexOf(m[1]) !== -1 : false], [true, true]);
  // the browser tab says GVC Workspace on every page and no page's script renames it (Jonathan, 2026-12-17)
  check(f + ': the tab reads GVC Workspace', [(/<title>([^<]*)<\/title>/.exec(html) || [])[1], /document\.title\s*=/.test(html)], ['GVC Workspace', false]);
}
check('the pages checked include Resell and the Overview', [files.indexOf(path.join('workspace', 'jobs', 'index.html')) !== -1, files.indexOf(path.join('workspace', 'index.html')) !== -1], [true, true]);

/* ---------- (b) browser ---------- */
const WHO = {
  agent: { name: 'Elyse B. Gutman', initials: 'EG', role: 'team', market: 'NYC' },
  shared: { name: 'GVC Team', initials: 'GT', role: 'shared' },
  ops: { name: 'Ayuen Gai', initials: 'AG', role: 'ops', market: 'NYC' },
  admin: { name: 'Jonathan Conlon', initials: 'JC', role: 'admin', market: 'NYC' },
  owner: { name: 'Matt Bloomfield', initials: 'MB', role: 'owner' },
  marketing: { name: 'Sydney Test', initials: 'ST', role: 'marketing' },
  site: { name: 'TJ Verdiglione', initials: 'TV', role: 'site', market: 'NJ', markets: ['NJ'], site: true }   // 0041: the members read is empty for him, my_member answers
};
const REFUSAL = 'This page isn\'t part of your workspace. If you need it, ask Matt. Go to the Overview';
const ADD = 'This page isn\'t part of your workspace. Matt, admins and the ops managers add properties and pitches. Ask one of them to add yours. Go to the Overview';

async function openPage(browser, who, p) {
  const ctx = await browser.newContext();
  await ctx.route(/mammoth\.browser\.min\.js/, r => r.abort());
  const page = await ctx.newPage();
  await page.addInitScript(() => localStorage.setItem('gvc.props.session', JSON.stringify({ access_token: 't', refresh_token: 'r', expires_at: Date.now() + 1e8 })));
  await page.addInitScript(() => { delete window.showDirectoryPicker; });
  await page.route('**/rest/v1/**', r => {
    const table = new URL(r.request().url()).pathname.split('/').pop().replace(/_seen$/, '');
    const w = WHO[who], mine = w && w.site;
    r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(table === 'members' ? (mine ? [] : [w]) : table === 'my_member' ? (mine ? [w] : []) : table === 'claim_member' ? (mine ? { role: 'site' } : null) : []) });
  });
  await page.route('**/auth/v1/user', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'u1', email: 'x@example.com' }) }));
  await page.route('http://localhost:47610/**', r => r.abort());
  await page.goto(BASE + p, { waitUntil: 'networkidle' });
  await page.waitForTimeout(400);
  return { ctx, page };
}
const state = page => page.evaluate(() => ({
  hidden: document.querySelector('main').hidden,
  refusal: (document.querySelector('.ws-refuse') || {}).innerText ? document.querySelector('.ws-refuse').innerText.replace(/\s+/g, ' ').trim() : null
}));

(async () => {
  const browser = await chromium.launch();
  const PAGES = ['/workspace/jobs/', '/workspace/tools/', '/workspace/add-place/'];
  const REFUSED_PAGES = PAGES.concat(['/workspace/match/']);   // an agent has no Errors page (Jonathan, 2026-12-17)
  for (const who of ['agent', 'shared']) {
    for (const p of REFUSED_PAGES) {
      const t = await openPage(browser, who, p);
      check(who + ' on ' + p + ': refused, main hidden', await state(t.page), { hidden: true, refusal: /add-place/.test(p) ? ADD : REFUSAL });
      await t.ctx.close();
    }
  }
  let t;
  // the site page (0041): a site lead, the owner, admin and ops are let in; an agent, the shared sign-in and marketing are refused
  for (const [who, ok] of [['site', true], ['owner', true], ['admin', true], ['ops', true], ['agent', false], ['shared', false], ['marketing', false]]) {
    t = await openPage(browser, who, '/workspace/site/');
    check(who + ' on /workspace/site/: ' + (ok ? 'allowed' : 'refused, main hidden'), await state(t.page), ok ? { hidden: false, refusal: null } : { hidden: true, refusal: REFUSAL });
    await t.ctx.close();
  }
  // a site lead on any other workspace page is sent to the site page
  for (const p of ['/workspace/'].concat(files.map(f => '/' + f.replace(/\\/g, '/').replace(/index\.html$/, '')).filter(p => p !== '/workspace/' && p !== '/workspace/site/'))) {   // every other page, not just the ones that name a view
    t = await openPage(browser, 'site', p);
    check('a site lead on ' + p + ' ends up on the site page', t.page.url().replace(BASE, ''), '/workspace/site/');
    await t.ctx.close();
  }
  // the building page (R2): every view that has the Cheat Sheet is let in (owner, admin, marketing, ops, a New York agent); the shared sign-in is refused
  for (const [who, ok] of [['owner', true], ['admin', true], ['marketing', true], ['ops', true], ['agent', true], ['shared', false]]) {
    t = await openPage(browser, who, '/workspace/building/');
    check(who + ' on /workspace/building/: ' + (ok ? 'allowed' : 'refused, main hidden'), await state(t.page), ok ? { hidden: false, refusal: null } : { hidden: true, refusal: REFUSAL });
    await t.ctx.close();
  }
  // the track record (R5): everyone on the team is let in (what each is given there is test-deals-page.js's); the shared sign-in is refused
  for (const [who, ok] of [['owner', true], ['admin', true], ['ops', true], ['marketing', true], ['agent', true], ['shared', false]]) {
    // the shared sign-in's refusal on one deal's address is test-deals-page.js's ("who gets in"), which also sees that no deal is asked for
    for (const p of ok ? ['/workspace/deals/', '/workspace/deals/?id=0d0d0000-0000-4000-8000-000000000001'] : ['/workspace/deals/']) {
      t = await openPage(browser, who, p);
      check(who + ' on ' + p + ': ' + (ok ? 'allowed' : 'refused, main hidden'), await state(t.page), ok ? { hidden: false, refusal: null } : { hidden: true, refusal: REFUSAL });
      await t.ctx.close();
    }
  }
  // Start a development (R12): the owner, an admin, and an ops manager with New Jersey or Florida; this New York ops manager, marketing and an agent are refused
  for (const [who, ok] of [['owner', true], ['admin', true], ['ops', false], ['marketing', false], ['agent', false], ['shared', false]]) {
    t = await openPage(browser, who, '/workspace/start-development/');
    check(who + ' on /workspace/start-development/: ' + (ok ? 'allowed' : 'refused, main hidden'), await state(t.page), ok ? { hidden: false, refusal: null } : { hidden: true, refusal: REFUSAL });
    await t.ctx.close();
  }
  // Add a property/building: ops and an admin let in, marketing refused (the same people the database lets ask for a folder)
  t = await openPage(browser, 'ops', '/workspace/add-place/');
  check('ops on /workspace/add-place/: allowed', await state(t.page), { hidden: false, refusal: null });
  await t.ctx.close();
  t = await openPage(browser, 'admin', '/workspace/add-place/');
  check('admin on /workspace/add-place/: allowed', await state(t.page), { hidden: false, refusal: null });
  await t.ctx.close();
  t = await openPage(browser, 'marketing', '/workspace/add-place/');
  check('marketing on /workspace/add-place/: refused, main hidden', await state(t.page), { hidden: true, refusal: ADD });
  await t.ctx.close();
  for (const p of PAGES) {
    t = await openPage(browser, 'owner', p);
    check('owner on ' + p + ': allowed', await state(t.page), { hidden: false, refusal: null });
    await t.ctx.close();
  }
  await browser.close();
  if (failures.length) { console.log(failures.length + ' FAILED, ' + pass + ' passed\n\n' + failures.join('\n\n')); process.exit(1); }
  console.log(pass + ' passed');
})().catch(e => { console.error(e); process.exit(1); });
