/* ============================================================
   Press every button on every page, as each person, on the private copy (scripts/audit-copy.js).

     node scripts/audit-press.js --backup <folder> --out <folder> [--port 48102] [--who matt,ayuen] [--size desk,phone] [--page errors,job] [--tools] [--dark]

   Each kind of button is pressed on a page freshly opened (at most two alike), and the script says which ones:
     - did nothing anyone could see (no change on the page, no save, no new tab, download, print or question)
     - broke something: an error, a refused save, or a broken word on the page ("undefined", "NaN", "[object")
     - couldn't be pressed, because something lies over them
     - opened a box that Escape doesn't close, or that is wider than the screen
   A save lands in a copy of the rows that is thrown away. --dark draws the pages as a phone set to dark mode asks for them.
   <out>/press.json holds every press; <out>/press-pictures/ a picture of each one listed.
   ============================================================ */
'use strict';
const fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const { make } = require('./audit-copy.js');
const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i === -1 ? d : process.argv[i + 1]; };
const out = path.resolve(arg('out')), backup = path.resolve(arg('backup')), only = arg('page', '').split(',').filter(Boolean);
const PEOPLE = arg('who', 'matt,ayuen,james,katie,nicole,sydney,jonathan,tj').split(','), SIZE = arg('size', 'desk,phone').split(','), DARK = process.argv.includes('--dark');
const BROKEN = /\bundefined\b|\bNaN\b|\[object |Invalid Date|\bnull\b/;
const PRESS = 'button,summary,[role=button],[role=tab],[role=menuitem],[role=option],[role=switch],input[type=checkbox],input[type=radio],a[href="#"],a:not([href])';

function pagesOf() {
  const read = t => JSON.parse(fs.readFileSync(path.join(backup, t + '.json'), 'utf8')), p = read('properties'), d = read('dev_projects'), b = read('buildings');
  const one = f => (p.filter(f)[0] || {}).slug, L = s => s && '/workspace/job/?listing=' + s, V = n => { const x = d.filter(r => r.label === n)[0]; return x && '/workspace/job/?dev=' + x.slug; };
  const at = (stage, market) => L(one(x => x.stage === stage && x.market === market && x.side !== 'buy'));
  const full = b.slice().sort((x, y) => Object.keys(y.facts || {}).length - Object.keys(x.facts || {}).length)[0];
  return { overview: '/workspace/', resell: '/workspace/jobs/', newdev: '/workspace/new-dev/', calendar: '/workspace/calendar/', errors: '/workspace/match/', tools: '/workspace/tools/', guide: '/workspace/guide/', platforms: '/workspace/platforms/',
    'track-record': '/workspace/deals/', add: '/workspace/add-place/', 'start-dev': '/workspace/start-development/', site: '/workspace/site/', cheat: '/workspace/cheat-sheet/', 'cheat-full': '/workspace/cheat-sheet/?listing=' + one(x => x.stage === 'Live' && x.market === 'NYC'),
    building: full && '/workspace/building/?id=' + full.id, 'job-test': L(one(x => /^1 Test St/.test(x.label))), 'job-active': at('Live', 'NYC'), 'job-prep': at('Prep', 'NYC'), 'job-contract': at('In contract', 'NYC'), 'job-sold': at('Sold', 'NYC'), 'job-off': at('Off market', 'NYC'),
    'job-nj': at('Live', 'NJ'), 'job-nj-prep': at('Prep', 'NJ'), 'job-fl': at('Rented', 'FL') || at('Sold', 'FL'), 'job-pitch': L(one(x => x.stage === 'Pitch')), 'dev-big': V('Casa Avenida'), 'dev-build': V('610 Agnes'), 'dev-thin': V('Belmar'),
    // the tools as a listing opens them, where they have buttons and hooks of their own
    ...Object.fromEntries(['brochure', 'postcard', 'seller-package', 'showsheet'].map(t => ['piece-' + t, '/tools/' + t + '/?listing=' + one(x => x.stage === 'Live' && x.market === 'NYC')])),
    missing: '/workspace/job/?listing=not-a-listing', rules: '/listing-rules/', notfound: '/no-such-page' };
}
const TOOLS = fs.readdirSync(path.join(__dirname, '..', 'tools'), { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name);

/* the buttons on the page now, one or two of each kind, and a way back to each */
const list = page => page.evaluate(sel => {
  const on = e => { const b = e.getBoundingClientRect(), s = getComputedStyle(e); return b.width > 0 && b.height > 0 && s.visibility !== 'hidden' && !e.closest('[inert]') && e.checkVisibility(); }, seen = {}, res = [];   // checkVisibility: a shut section's buttons have a size too, and are pressed once it is opened
  [...document.querySelectorAll(sel)].forEach((e, i) => {
    if (!on(e)) return;
    const words = (e.innerText || e.getAttribute('aria-label') || e.title || (e.labels && e.labels[0] && e.labels[0].innerText) || '').replace(/\s+/g, ' ').trim().slice(0, 70);
    const kind = e.tagName + '.' + [...e.classList].sort().join('.') + '|' + (e.id || '') + '|' + Object.keys(e.dataset).sort().join(',') + '|' + (e.classList.length || e.dataset ? words.replace(/\d+/g, '#').slice(0, 24) : words);
    seen[kind] = (seen[kind] || 0) + 1; if (seen[kind] > 2) return;
    res.push({ i, words, tag: e.tagName.toLowerCase(), cls: e.className && String(e.className).slice(0, 60), id: e.id, off: !!e.disabled || e.getAttribute('aria-disabled') === 'true', current: /page|true/.test(e.getAttribute('aria-current') || '') || e.getAttribute('aria-selected') === 'true' || e.getAttribute('aria-pressed') === 'true' || (e.type === 'radio' && e.checked) });
  });
  return res;
}, PRESS);

/* the same button on another page of the same family (every listing's page, say) is pressed once a person and size */
const family = n => /^(job|dev)-/.test(n) ? 'job' : /^cheat/.test(n) ? 'cheat' : n;
const mark = (w, b) => [w.who, w.size, b.id === 'wsMe' || /Search addresses|Sign out|Show me around|View as/i.test(b.words + (b.way || []).map(x => x.words || x).join()) ? 'every page' : family(w.page || w.name), kindOf(b), (b.way || []).map(x => String(x.words || x).replace(/\d+/g, '#')).join('>')].join('|');
const kindOf = b => [b.tag, b.cls, b.id, b.words.replace(/\d+/g, '#').slice(0, 24)].join('|');
/* where that button is now: a page that draws in another order must not have a different one pressed */
const where = async (page, b) => { const x = (await list(page).catch(() => [])).filter(y => kindOf(y) === kindOf(b))[0]; return x ? x.i : b.i; };
(async () => {
  fs.mkdirSync(path.join(out, 'press-pictures'), { recursive: true });
  const copy = await make({ backup, port: +arg('port', 48102), cache: path.join(out, 'copy.bin') }), browser = await chromium.launch(), P = pagesOf(), work = [], report = [];
  for (const who of PEOPLE) for (const size of SIZE) for (const [name, at] of Object.entries(P)) if (at && (!only.length || only.includes(name)) && (who !== 'tj' || /site|job-nj|dev-build/.test(name))) work.push({ who, size, name, at });
  // pages an earlier run finished are kept and not done again (--after a.json,b.json)
  const before = arg('after', '').split(',').filter(Boolean).flatMap(f => JSON.parse(fs.readFileSync(f, 'utf8'))), pressed = new Set();
  for (const r of before) if (r.result && r.result !== 'way in was gone') pressed.add(mark(r, r));
  if (process.argv.includes('--tools')) for (const size of SIZE) for (const t of TOOLS) if (!only.length || only.includes('tool-' + t)) work.push({ who: 'matt', size, name: 'tool-' + t, at: '/tools/' + t + '/' });
  const keep = () => fs.writeFileSync(path.join(out, 'press.json'), JSON.stringify(report, null, 1)), total = work.length; let n = 0, shot = 0;
  await Promise.all(Array.from({ length: +arg('at-once', 5) }, async () => {
    while (work.length) {
      const w = work.shift(), mine = await copy.fresh(); let o = null;
      const open = async () => { if (o) await o.ctx.close().catch(() => {}); o = await mine.open(browser, w.who, w.size, null); if (DARK) await o.page.emulateMedia({ colorScheme: 'dark' }); await mine.goto(o.page, w.at); };
      try {
        await open(); const todo = await list(o.page), start = o.page.url(); let clean = true;
        report.push({ who: w.who, size: w.size, page: w.name, at: w.at, buttons: todo.length, opened: [...new Set(o.events.map(e => e.kind + ': ' + e.text))], words: BROKEN.test(await o.page.evaluate(() => document.body.innerText)) || undefined });
        const known = new Set(todo.map(kindOf)); for (const b of todo) b.way = [];
        while (todo.length) {
          const b = todo.shift(), m = mark(w, b); if (pressed.has(m)) continue; pressed.add(m);
          const r = Object.assign({ who: w.who, size: w.size, page: w.name, at: w.at }, b, { way: b.way.length ? b.way.map(x => x.words) : undefined }); delete r.i; report.push(r);
          if (b.off) { r.result = 'off'; continue; }
          if (!clean || b.way.length) await open(); clean = false;
          let lost = false; for (const x of b.way) { await o.page.locator(PRESS).nth(await where(o.page, x)).click({ timeout: 2500 }).catch(() => { lost = true; }); await o.page.waitForTimeout(600); }
          if (lost) { r.result = 'way in was gone'; continue; }
          const page = o.page, from = o.events.length, tabs = o.ctx.pages().length;
          const el = page.locator(PRESS).nth(await where(page, b));
          await page.evaluate(() => { window.__n = 0; new MutationObserver(l => { window.__n += l.length; }).observe(document, { subtree: true, childList: true, attributes: true, characterData: true }); window.__y = scrollY; }).catch(() => {});
          const checked = /checkbox|radio/.test(await el.getAttribute('type').catch(() => '') || '');
          try { await el.click({ timeout: 2500 }); } catch (e) { r.result = 'could not be pressed'; r.why = e.message.split('\n').filter(l => /intercepts|not visible|outside|not stable|detached/.test(l))[0] || e.message.split('\n')[0]; await page.screenshot({ path: path.join(out, 'press-pictures', ++shot + '.png') }).catch(() => {}); r.picture = shot; continue; }
          await page.waitForTimeout(700); await page.waitForLoadState('networkidle', { timeout: 4000 }).catch(() => {});
          if (page.url().split('#')[0] === start.split('#')[0] && b.way.length < 2) {   // what this press brought up is pressed too, inside the box or menu it opened
            const now = await list(page).catch(() => []);
            for (const x of now) { const k = kindOf(x); if (!known.has(k) && !x.off) { known.add(k); todo.push(Object.assign(x, { way: b.way.concat([{ i: b.i, words: b.words, tag: b.tag, cls: b.cls, id: b.id }]) })); } }
          }
          const s = await page.evaluate(() => { const d = document.querySelector('dialog[open],[role=dialog]:not([hidden])'), b = d && d.getBoundingClientRect(); return { n: window.__n, moved: scrollY !== window.__y, focus: document.activeElement && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName), text: document.body.innerText, box: b && b.width ? { wide: b.right > innerWidth + 1 || b.left < -1, tall: b.height > innerHeight + 1 && getComputedStyle(d).overflowY === 'visible' } : null, side: document.documentElement.scrollWidth - document.documentElement.clientWidth }; }).catch(() => null);
          const ev = o.events.slice(from).map(e => e.kind + ': ' + e.text), bad = ev.filter(e => /^(page error|refused|copy fault|console)/.test(e)), went = page.url() !== start, more = o.ctx.pages().length > tabs;
          r.did = ev.filter(e => !bad.includes(e)); if (went) r.went = page.url().replace(mine.base, '');
          const seen = went || more || ev.length || checked || (s && (s.n || s.moved || s.focus));
          const wrong = []; if (bad.length) wrong.push(...bad); if (!seen && !b.current) wrong.push('did nothing');
          const word = s && BROKEN.exec(s.text); if (word) wrong.push('broken word: ' + s.text.slice(Math.max(0, word.index - 50), word.index + 40).replace(/\s+/g, ' '));
          if (s && s.side > 2) wrong.push('page is ' + s.side + 'px too wide after');
          if (s && s.box && (s.box.wide || s.box.tall)) wrong.push('the box runs off the screen');
          if (wrong.length) { await page.screenshot({ path: path.join(out, 'press-pictures', ++shot + '.png') }).catch(() => {}); r.picture = shot; }
          if (s && s.box && !went) { await page.keyboard.press('Escape'); await page.waitForTimeout(300); if (await page.evaluate(() => !!document.querySelector('dialog[open]')).catch(() => false)) wrong.push('Escape does not close the box'); r.box = true; }
          r.result = wrong.length ? 'look' : 'ok'; if (wrong.length) r.wrong = wrong;
          if (!seen && !wrong.length) clean = true;
        }
      } catch (e) { report.push({ who: w.who, size: w.size, page: w.name, at: w.at, failed: e.message.split('\n')[0] }); }
      if (o) await o.ctx.close().catch(() => {}); await mine.db.close().catch(() => {});
      if (++n % 10 === 0) { keep(); console.log(n + ' of ' + total + ' pages'); }
    }
  }));
  keep(); const look = report.filter(r => r.failed || r.wrong || /could not/.test(r.result || ''));
  console.log(report.filter(r => r.result).length + ' presses, ' + look.length + ' to look at'); await browser.close(); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
