/* ============================================================
   Let a tester use the private copy (scripts/audit-copy.js) one step at a time, seeing only what a person would see:
   a picture of the screen after each step (stage 11c).

     node scripts/audit-tester.js serve --backup <folder> --out <folder> [--photos <folder with files/>]
     node scripts/audit-tester.js new <name of the run> <who> <desk|phone> [--first]   prints the tester's folder

   In the tester's folder:   node w.js look | tap "words" | tap 200 340 | type "text" | key Enter | choose "option" |
                             scroll down | scroll up | back | done
   Every step, its picture, and what the page did behind the scenes (errors, refused reads, saves) go to <out>/<run>/log.json,
   which the tester is not shown. Each run has its own copy of the rows, so nobody sees another tester's saves.
   ============================================================ */
'use strict';
const fs = require('fs'), path = require('path'), http = require('http'), os = require('os');
const PORT = +(process.env.TESTER_PORT || 8141);
const arg = n => { const i = process.argv.indexOf('--' + n); return i === -1 ? null : process.argv[i + 1]; };
const HOME = process.env.TESTERS || path.join(os.homedir(), 'gvc-audit-testers');

const CLIENT = `const http=require('http');const a=process.argv.slice(2);const s=JSON.parse(require('fs').readFileSync(__dirname+'/session.json','utf8'));
const r=http.request({host:'127.0.0.1',port:s.port,path:'/step',method:'POST'},x=>{let t='';x.on('data',d=>t+=d);x.on('end',()=>console.log(t))});r.on('error',e=>console.log('The browser is not answering: '+e.message));r.end(JSON.stringify({run:s.run,step:a}));
`;

async function serve() {
  const { make } = require('./audit-copy.js'), { chromium } = require('playwright');
  const out = path.resolve(arg('out')); fs.mkdirSync(out, { recursive: true });
  const photos = arg('photos'), backup = path.resolve(arg('backup'));
  const copy = await make({ backup, port: +(arg('port') || 8140), cache: path.join(out, 'copy.bin'), photoDirs: photos ? [path.resolve(photos)] : undefined });
  const browser = await chromium.launch(), runs = {};
  const keep = r => fs.writeFileSync(path.join(out, r.run, 'log.json'), JSON.stringify({ run: r.run, who: r.who, size: r.size, started: r.started, steps: r.log, events: r.events }, null, 1));

  async function picture(r) {
    r.n++; const f = String(r.n).padStart(2, '0') + '.png';
    await r.page.screenshot({ path: path.join(r.dir, f) });
    fs.copyFileSync(path.join(r.dir, f), path.join(out, r.run, f));
    return f;
  }
  /* what a finger or mouse can reach by its words, on the screen now */
  async function find(page, words) {
    return page.evaluate(w => {
      const n = s => (s || '').replace(/\s+/g, ' ').trim().toLowerCase(), want = n(w), hits = [];
      for (const e of document.querySelectorAll('a,button,input,select,textarea,summary,label,[role=button],[role=tab],[role=link],[role=option],[role=menuitem],[tabindex],[onclick],[contenteditable=true],td,li,span,div,h1,h2,h3,b,p')) {
        const b = e.getBoundingClientRect(); if (!b.width || !b.height || b.bottom <= 0 || b.right <= 0 || b.top >= innerHeight || b.left >= innerWidth) continue;
        const real = /^(A|BUTTON|INPUT|SELECT|TEXTAREA|SUMMARY|LABEL)$/.test(e.tagName) || e.hasAttribute('role') || e.hasAttribute('tabindex');
        const names = [e.innerText, e.placeholder, e.getAttribute('aria-label'), e.title, e.tagName === 'INPUT' && /button|submit/.test(e.type) ? e.value : '', e.labels && e.labels[0] ? e.labels[0].innerText : ''].map(n);
        const exact = names.some(x => x === want), part = names.some(x => x && x.includes(want)); if (!exact && !part) continue;
        const x = Math.min(Math.max(b.left + b.width / 2, 2), innerWidth - 2), y = Math.min(Math.max(b.top + b.height / 2, 2), innerHeight - 2), top = document.elementFromPoint(x, y);
        if (!top || !(e.contains(top) || top.contains(e))) continue;
        hits.push({ x, y, score: (exact ? 0 : 2) + (real ? 0 : 1), len: (e.innerText || '').length, tag: e.tagName });
      }
      hits.sort((a, b) => a.score - b.score || a.len - b.len);
      return hits.filter(h => h.score === (hits[0] || {}).score).filter((h, i, all) => all.findIndex(o => Math.abs(o.x - h.x) < 12 && Math.abs(o.y - h.y) < 12) === i);
    }, words);
  }
  async function doStep(r, s) {
    const [cmd, ...a] = s, page = r.page; let say = '';
    if (cmd === 'look') { /* the picture is enough */ }
    else if (cmd === 'tap') {
      let x, y;
      if (a.length === 2 && a.every(v => /^\d+(\.\d+)?$/.test(v))) { const k = r.size === 'phone' && (+a[0] > 390 || +a[1] > 844) ? 2 : 1; x = +a[0] / k; y = +a[1] / k; }
      else {
        const hits = await find(page, a.join(' '));
        if (!hits.length) return { say: 'Nothing on the screen says "' + a.join(' ') + '". Scroll, or tap a place by its position (tap 200 340).', missed: true };
        if (hits.length > 1) return { say: hits.length + ' places on the screen say that. Tap one by its position: ' + hits.slice(0, 8).map(h => Math.round(h.x) + ' ' + Math.round(h.y)).join('  |  '), missed: true };
        x = hits[0].x; y = hits[0].y;
      }
      const sel = await page.evaluate(([x, y]) => { const e = document.elementFromPoint(x, y), s = e && e.closest('select'); if (!s) return null; s.setAttribute('data-copy-pick', '1'); document.querySelectorAll('[data-copy-pick]').forEach(o => { if (o !== s) o.removeAttribute('data-copy-pick'); }); return [...s.options].map(o => o.text.trim()); }, [x, y]);
      if (sel) return { say: 'A list opened: ' + sel.join(' | ') + '. Pick one with: node w.js choose "..."' };
      if (r.size === 'phone') await page.touchscreen.tap(x, y); else await page.mouse.click(x, y);
    }
    else if (cmd === 'choose') { const l = page.locator('select[data-copy-pick]'); if (!await l.count()) return { say: 'No list is open. Tap the list first.', missed: true }; await l.selectOption({ label: a.join(' ') }).catch(() => { say = 'That is not in the list.'; }); }
    else if (cmd === 'type') await page.keyboard.type(a.join(' '), { delay: 25 });
    else if (cmd === 'key') await page.keyboard.press(a[0]).catch(() => { say = 'No such key.'; });
    else if (cmd === 'scroll') {
      const dy = (/up/.test(a[0]) ? -1 : 1) * Math.round((r.size === 'phone' ? 844 : 900) * 0.75);
      await page.mouse.move(r.size === 'phone' ? 195 : 860, r.size === 'phone' ? 420 : 480);
      if (r.size === 'phone') await page.evaluate(d => { let e = document.elementFromPoint(195, 420); while (e && e !== document.body && !(e.scrollHeight > e.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(e).overflowY))) e = e.parentElement; (e && e !== document.body ? e : window).scrollBy({ top: d }); }, dy); else await page.mouse.wheel(0, dy);
    }
    else if (cmd === 'back') await page.goBack({ timeout: 8000 }).catch(() => { say = 'There is nothing to go back to.'; });
    else return { say: 'I know: look, tap, type, key, choose, scroll down, scroll up, back.', missed: true };
    await copy.settle(r.page);
    return { say };
  }
  async function step(r, s) {
    const t = Date.now(), before = r.events.length, res = await doStep(r, s);
    // a tab that opened: one of the workspace's own pages becomes the screen; one outside is said and closed
    const pages = r.ctx.pages(), last = pages[pages.length - 1]; let more = '';
    if (last !== r.page) { await last.waitForLoadState('load').catch(() => {}); if (last.url().startsWith(copy.base)) { r.page = last; await copy.settle(last); more = 'It opened in a new tab.'; } else await last.close().catch(() => {}); }
    const here = await r.page.title().catch(() => '');
    if (here === 'Outside') await r.page.goBack().catch(() => {});
    const seen = r.events.slice(before);
    for (const e of seen) {
      if (e.kind === 'outside') more += ' It opened ' + e.text + ' (outside the workspace, so I closed it).';
      if (e.kind === 'download') more += ' It downloaded a file: ' + e.text + '.';
      if (e.kind === 'dialog') more += ' A box said: "' + e.text + '" and was answered OK.';
      if (e.kind === 'print') { const f = 'printed-' + (r.n + 1) + '.pdf'; await r.page.pdf({ path: path.join(r.dir, f), preferCSSPageSize: true, printBackground: true }).then(() => { fs.copyFileSync(path.join(r.dir, f), path.join(out, r.run, f)); more += ' The print window opened. What would print is in ' + f + '.'; }, () => { more += ' The print window opened.'; }); }
    }
    const pic = await picture(r), url = r.page.url().replace(copy.base, '');
    r.log.push({ n: r.n, step: s, say: ((res.say || '') + more).trim(), missed: !!res.missed, url, ms: Date.now() - t, picture: pic }); keep(r);
    return ((res.say || '') + more).trim() + '\nThe screen now: ' + pic + (r.size === 'phone' ? ' (a phone; positions are 390 across, 844 down)' : ' (positions are 1440 across, 900 down)');
  }
  http.createServer((rq, rs) => {
    let t = ''; rq.on('data', d => t += d); rq.on('end', async () => {
      const send = (c, x) => { rs.writeHead(c, { 'content-type': 'text/plain; charset=utf-8' }); rs.end(x); };
      try {
        const j = t ? JSON.parse(t) : {};
        if (rq.url === '/new') {
          if (!/^[\w-]+$/.test(j.run || '')) return send(400, 'A run is named with letters, numbers and dashes only.');
          const dir = path.join(HOME, j.run); fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true }); fs.mkdirSync(path.join(out, j.run), { recursive: true });
          const own = await copy.fresh(), o = await own.open(browser, j.who, j.size, j.at || '/workspace/', { tour: j.first, first: j.first });
          const r = runs[j.run] = Object.assign(o, { own, run: j.run, who: j.who, size: j.size, dir, n: 0, log: [], started: new Date().toISOString() });
          fs.writeFileSync(path.join(dir, 'w.js'), CLIENT); fs.writeFileSync(path.join(dir, 'session.json'), JSON.stringify({ port: PORT, run: j.run }));
          r.log.push({ n: 1, step: ['open'], url: r.page.url().replace(copy.base, ''), picture: await picture(r) }); keep(r);
          return send(200, dir);
        }
        const r = runs[j.run]; if (!r) return send(404, 'This browser was closed.');
        if (rq.url === '/end') { await r.ctx.close(); await r.own.db.close(); delete runs[j.run]; return send(200, 'closed'); }
        if (j.step[0] === 'done') return send(200, 'Write your report.');
        if (r.log.length > 90) return send(200, 'You have taken 90 steps. Stop here and write your report.');
        r.q = (r.q || Promise.resolve()).then(() => step(r, j.step)); r.q.catch(() => {}); send(200, await r.q);
      } catch (e) { send(500, 'That did not work: ' + e.message.split('\n')[0]); }
    });
  }).listen(PORT, '127.0.0.1', () => console.log('testers\' copy ready on ' + PORT + ', rows from ' + path.basename(backup)));
}
function ask(url, j) { return new Promise((ok, no) => { const r = http.request({ host: '127.0.0.1', port: PORT, path: url, method: 'POST' }, x => { let t = ''; x.on('data', d => t += d); x.on('end', () => x.statusCode === 200 ? ok(t) : no(new Error(t))); }); r.on('error', no); r.end(JSON.stringify(j)); }); }
module.exports = { ask };
if (require.main === module) {
  const [cmd, run, who, size] = process.argv.slice(2);
  if (cmd === 'serve') serve().catch(e => { console.error(e); process.exit(1); });
  else if (cmd === 'new') ask('/new', { run, who, size, first: process.argv.includes('--first'), at: arg('at') }).then(console.log, e => { console.error(e.message); process.exit(1); });
  else if (cmd === 'end') ask('/end', { run }).then(console.log, e => { console.error(e.message); process.exit(1); });
}
