/* ============================================================
   Every page and every link, as each person, on the private copy (scripts/audit-copy.js; stage 11c).

     node scripts/audit-sweep.js --backup <folder> --out <folder> [--photos <folder with files/>] [--who katie,tj] [links|pages|first]

   links   follows every link inside the workspace, as each person, until there are no new ones, and says which land on a
           missing, refused, empty or broken page. Links that leave are listed, not opened.
   pages   each page as each person, desk and phone, folded sections as they come and opened: pictures in tiles, how many buttons,
           links, cards and repeated words it has, sideways scroll, small tap targets, errors, and axe's accessibility checks
           (accessibility problems are for the page in full view, not for third parties).
   first   each page as somebody's very first sign-in, to see whether it draws the same as on the second visit.
   ============================================================ */
'use strict';
const fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const { make } = require('./audit-copy.js');
const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i === -1 ? d : process.argv[i + 1]; };
const out = path.resolve(arg('out')), jobs = ['links', 'pages', 'first'].filter(j => process.argv.includes(j)), all = !jobs.length;
const PEOPLE = arg('who', 'matt,jonathan,sydney,ayuen,james,karl,katie,marli,nicole,tj').split(',');
const AXE = require.resolve('axe-core/axe.min.js');
const BAD = /No job called|isn.t part of your workspace|couldn.t load|isn.t in the record|isn.t in your state|This (listing|development) isn.t (live|active)|No building|not found|doesn.t exist|This tool is Matt|Something went wrong|couldn.t check your sign-in/i;

/* a page is the same page whatever its #part; ids stay, so every listing and building is opened */
const norm = u => { const x = new URL(u); return x.pathname.replace(/index\.html$/, '') + x.search; };
const save = (n, x) => fs.writeFileSync(path.join(out, n), JSON.stringify(x, null, 1));
async function read(page) {
  return page.evaluate(() => {
    const on = e => { const b = e.getBoundingClientRect(), s = getComputedStyle(e); return b.width > 0 && b.height > 0 && s.visibility !== 'hidden' && !e.closest('[hidden],[inert]'); };
    const main = document.querySelector('main') || document.body;
    return { title: document.title, h1: ((document.querySelector('h1') || {}).innerText || '').trim(), text: main.innerText.replace(/\s+/g, ' ').trim(),
      links: [...document.querySelectorAll('a[href]')].map(a => ({ href: a.href, raw: a.getAttribute('href'), text: (a.innerText || a.getAttribute('aria-label') || a.title || '').replace(/\s+/g, ' ').trim().slice(0, 80), seen: on(a) })) };
  });
}
async function links(copy, browser) {
  const report = [];
  for (const who of PEOPLE) {
    const { ctx, page: first, events } = await copy.open(browser, who, 'desk', null, { links: true });
    await ctx.addInitScript(() => { try { localStorage.setItem('gvc.collapse.all', 'open'); } catch (e) { /* none */ } });
    const start = who === 'tj' ? ['/workspace/site/'] : ['/workspace/', '/workspace/jobs/', '/workspace/new-dev/', '/workspace/calendar/', '/workspace/cheat-sheet/', '/workspace/match/', '/workspace/tools/', '/workspace/guide/', '/workspace/platforms/', '/workspace/deals/', '/workspace/add-place/', '/workspace/start-development/', '/', '/tools/'];
    const from = new Map(start.map(u => [u, [{ page: '(typed)', text: '' }]])), queue = start.slice(), outside = new Map(), done = [];
    const tabs = [first, await ctx.newPage(), await ctx.newPage(), await ctx.newPage()]; let busy = 0;
    await Promise.all(tabs.map(async page => {
      for (;;) {
        const u = queue.shift(); if (!u) { if (!busy) return; await new Promise(r => setTimeout(r, 200)); continue; }
        busy++; const errs = []; const h = e => errs.push(e.message.slice(0, 200)); page.on('pageerror', h);
        try {
          const res = await page.goto(copy.base + u, { waitUntil: 'load' }); await copy.settle(page);
          const p = await read(page), bad = BAD.exec(p.text), landed = norm(page.url());
          done.push({ u, landed, status: res && res.status(), bad: bad ? p.text.slice(Math.max(0, bad.index - 80), bad.index + 140) : null, thin: p.text.length < 60 ? p.text : null, errs, from: from.get(u) });
          for (const l of p.links) {
            if (l.href.startsWith(copy.base + '/')) {
              const n = norm(l.href), hash = new URL(l.href).hash;
              if (hash.length > 1 && n === landed && !/=/.test(hash)) { const there = await page.evaluate(i => !!document.getElementById(i) || !!document.getElementsByName(i).length, decodeURIComponent(hash.slice(1))); if (!there) done.push({ u: n + hash, dead: 'no such place on the page', from: [{ page: u, text: l.text }] }); }
              if (!from.has(n)) { from.set(n, []); if (!/\.(pdf|png|jpg|mp4|zip|svg)$/i.test(n)) queue.push(n); else done.push({ u: n, file: true, status: fs.existsSync(path.join(__dirname, '..', decodeURIComponent(n.split('?')[0]))) ? 200 : 404, from: from.get(n) }); }
              if (from.get(n).length < 5) from.get(n).push({ page: u, text: l.text });
            } else { const k = l.href; if (!outside.has(k)) outside.set(k, []); if (outside.get(k).length < 3) outside.get(k).push({ page: u, text: l.text }); }
          }
        } catch (e) { done.push({ u, failed: e.message.split('\n')[0], from: from.get(u) }); }
        page.off('pageerror', h); busy--;
      }
    }));
    const wrong = done.filter(d => d.failed || d.dead || (d.status && d.status >= 400) || d.bad || d.thin != null || (d.errs || []).length);
    const empty = done.filter(d => (d.from || []).some(f => /^(#|)$/.test(f.raw || 'x')));
    const refused = [...new Set(events.filter(e => /refused|copy fault|note/.test(e.kind)).map(e => e.kind + ': ' + e.text))];
    report.push({ who, opened: done.length, wrong, empty, refused, outside: [...outside].map(([href, f]) => ({ href, from: f })), all: done.map(d => d.u) });
    console.log(who + ': ' + done.length + ' opened, ' + wrong.length + ' to look at, ' + outside.size + ' lead outside'); save('links.json', report); await ctx.close();
  }
}
/* the pages to look at: one of each kind, full and thin */
function pagesOf(rows) {
  const p = rows.properties, one = f => { const x = p.filter(f)[0]; return x && x.slug; }, dev = s => (rows.dev_projects.filter(d => d.label === s)[0] || {}).slug;
  const L = s => s && '/workspace/job/?listing=' + s, V = s => s && '/workspace/job/?dev=' + s;
  const b = rows.buildings.slice().sort((a, c) => Object.keys(c.facts || {}).length - Object.keys(a.facts || {}).length);
  const pick = (stage, market) => one(x => x.stage === stage && x.side !== 'buy' && (!market || x.market === market));
  const kept = path.join(out, 'pages-use.json');   // the same listings again, for a before and after: { "job-active": "/workspace/job/?listing=..." }
  return Object.assign({ overview: '/workspace/', resell: '/workspace/jobs/', newdev: '/workspace/new-dev/', calendar: '/workspace/calendar/', errors: '/workspace/match/', tools: '/workspace/tools/', guide: '/workspace/guide/', platforms: '/workspace/platforms/',
    'track-record': '/workspace/deals/', add: '/workspace/add-place/', 'start-dev': '/workspace/start-development/', site: '/workspace/site/', cheat: '/workspace/cheat-sheet/',
    'cheat-full': '/workspace/cheat-sheet/?listing=' + pick('Live', 'NYC'), building: b[0] && '/workspace/building/?id=' + b[0].id, 'building-thin': b.length && '/workspace/building/?id=' + b[b.length - 1].id,
    'job-active': L(pick('Live', 'NYC')), 'job-offer': L(pick('Accepted offer', 'NYC')), 'job-prep': L(pick('Prep', 'NYC')), 'job-contract': L(pick('In contract', 'NYC')), 'job-off': L(pick('Off market', 'NYC')), 'job-sold': L(pick('Sold', 'NYC')),
    'job-nj': L(pick('Live', 'NJ')), 'job-nj-thin': L(pick('Prep', 'NJ')), 'job-nj-house': L(one(x => x.market === 'NJ' && x.stage === 'Live' && x.dev_project_id)), 'job-fl': L(pick('Rented', 'FL') || pick('Sold', 'FL')), 'job-pitch': L(pick('Pitch')),
    'dev-big': V(dev('Casa Avenida')), 'dev-build': V(dev('610 Agnes')), 'dev-thin': V(dev('Belmar')), 'dev-lereve': V(dev('Le Reve')), missing: '/workspace/job/?listing=not-a-listing', tv: '/workspace/tv/?NYC' }, fs.existsSync(kept) ? JSON.parse(fs.readFileSync(kept, 'utf8')) : {});
}
const TOOLS = fs.readdirSync(path.join(__dirname, '..', 'tools'), { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name);
async function pages(copy, browser, rows) {
  const report = [], P = pagesOf(rows), shots = path.join(out, 'pictures'); fs.mkdirSync(shots, { recursive: true });
  const work = [];
  for (const who of PEOPLE) for (const [name, at] of Object.entries(P)) if (at && (who !== 'tj' || name === 'site') && (name !== 'tv')) for (const size of ['desk', 'phone']) work.push({ who, name, at, size });
  for (const size of ['desk', 'phone']) for (const t of TOOLS) work.push({ who: 'matt', name: 'tool-' + t, at: '/tools/' + t + '/', size });
  work.push({ who: 'tv', name: 'tv', at: P.tv, size: 'desk' });
  await Promise.all([1, 2, 3, 4].map(async () => {
    while (work.length) {
      const w = work.shift(); let o;
      try {
        o = await copy.open(browser, w.who, w.size, w.at); const { page, events } = o;
        const seen = await page.evaluate(() => {
          const on = e => { const b = e.getBoundingClientRect(), s = getComputedStyle(e); return b.width > 0 && b.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
          const main = document.querySelector('main') || document.body, q = s => [...main.querySelectorAll(s)].filter(on);
          const words = {}; for (const e of q('*')) if (!e.children.length) { const t = (e.textContent || '').replace(/\s+/g, ' ').trim(); if (t.length > 3 && t.length < 60) words[t] = (words[t] || 0) + 1; }
          const taps = [...document.querySelectorAll('a[href],button,input,select,summary')].filter(on);
          return { h1: (document.querySelector('h1') || {}).innerText || '', buttons: q('button,[role=button],summary').length, links: q('a[href]').length, fields: q('input,select,textarea').length, cards: q('.card').length, words: main.innerText.trim().split(/\s+/).length,
            screens: Math.round(document.documentElement.scrollHeight / innerHeight * 10) / 10, sideways: document.documentElement.scrollWidth - document.documentElement.clientWidth,
            small: taps.filter(e => { const b = e.getBoundingClientRect(); return (b.width < 24 || b.height < 24) && getComputedStyle(e).display !== 'inline'; }).map(e => (e.innerText || e.getAttribute('aria-label') || e.tagName).trim().slice(0, 40)).slice(0, 12),
            noname: taps.filter(e => !(e.innerText || e.getAttribute('aria-label') || e.title || e.placeholder || (e.labels && e.labels.length) || e.querySelector('img[alt]:not([alt=""]),svg title'))).length,
            again: Object.entries(words).filter(x => x[1] >= 3).sort((a, b) => b[1] - a[1]).slice(0, 12), text: main.innerText.slice(0, 200000) };
        });
        const base = [w.name, w.who, w.size].join('_'), box = page.viewportSize(), tall = Math.min(await page.evaluate(() => document.documentElement.scrollHeight), box.height * 9), step = w.size === 'phone' ? 1300 : 1200, tiles = [];
        for (let y = 0, i = 1; y < tall; y += step, i++) { const f = base + '_' + i + '.png'; await page.screenshot({ path: path.join(shots, f), fullPage: true, clip: { x: 0, y, width: box.width, height: Math.min(step, tall - y) } }); tiles.push(f); }
        await page.addScriptTag({ path: AXE });
        const axe = await page.evaluate(() => axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'] }).then(r => r.violations.map(v => ({ id: v.id, impact: v.impact, help: v.help, n: v.nodes.length, where: v.nodes.slice(0, 3).map(x => x.target.join(' ') + ' :: ' + (x.any[0] || x.all[0] || x.none[0] || {}).message) }))));
        report.push(Object.assign(w, { seen: Object.assign({}, seen, { text: undefined }), bad: (BAD.exec(seen.text) || [])[0], axe, tiles, events: [...new Set(events.map(e => e.kind + ': ' + e.text))] }));
        fs.writeFileSync(path.join(shots, base + '.txt'), seen.text);
      } catch (e) { report.push(Object.assign(w, { failed: e.message.split('\n')[0] })); }
      if (o) await o.ctx.close().catch(() => {});
      if (report.length % 40 === 0) { console.log(report.length + ' pages, ' + work.length + ' to go'); save('pages.json', report); }
    }
  }));
  save('pages.json', report); console.log('pages: ' + report.length);
}
async function first(copy, browser, rows) {
  const report = [], P = pagesOf(rows);
  for (const who of ['ayuen', 'katie', 'karl', 'nicole', 'tj']) for (const [name, at] of Object.entries(P)) {
    if (!at || name === 'tv' || (who === 'tj' && name !== 'site')) continue;
    const one = await copy.fresh(), text = async o => { const r = await one.open(browser, who, 'desk', at, o), t = await r.page.evaluate(() => (document.querySelector('main') || document.body).innerText.replace(/\s+/g, ' ').trim()); await r.ctx.close(); return t; };
    const a = await text({ first: true }), b = await text({}); await one.db.close();
    if (Math.abs(a.length - b.length) > 40 || BAD.test(a) !== BAD.test(b)) report.push({ who, name, at, first: a.slice(0, 300), then: b.slice(0, 300) });
  }
  save('first.json', report); console.log('first visits that differ: ' + report.length); for (const r of report) console.log('  ' + r.who + ' ' + r.name + ': ' + r.first.slice(0, 110));
}
(async () => {
  fs.mkdirSync(out, { recursive: true }); const backup = path.resolve(arg('backup')), photos = arg('photos'), rows = {};
  for (const t of ['properties', 'dev_projects', 'buildings']) rows[t] = JSON.parse(fs.readFileSync(path.join(backup, t + '.json'), 'utf8'));
  const copy = await make({ backup, port: +arg('port', 8142), cache: path.join(out, 'copy.bin'), photoDirs: photos ? [path.resolve(photos)] : undefined }), browser = await chromium.launch();
  if (all || jobs.includes('first')) await first(copy, browser, rows);
  if (all || jobs.includes('links')) await links(copy, browser);
  if (all || jobs.includes('pages')) await pages(copy, browser, rows);
  await browser.close(); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
