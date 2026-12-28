/* ============================================================
   Browser tests for what the Seller Package and the Brochure print: nothing runs over the footer or off the
   page, no page is left empty, and a photo a person marked as virtually staged says so in full. Drawn the way
   the desktop app draws them (?draw=1 and window.__render). Made-up homes and pictures.

     BASE=http://localhost:8080 node scripts/test-piece-print.js
     SHOTS=<folder> keeps a picture of each page it looks at
   ============================================================ */
'use strict';

const { chromium } = require('playwright');
const path = require('path');
const BASE = process.env.BASE || 'http://localhost:8080', SHOTS = process.env.SHOTS || '';

let pass = 0;
const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}

/* a made-up room with a staging company's label along its foot, at the left or the right */
const picture = (page, w, h, side) => page.evaluate(([w, h, side]) => {
  const c = document.createElement('canvas'), x = c.getContext('2d'); c.width = w; c.height = h;
  const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#d9d2c6'); g.addColorStop(1, '#8d7f6c'); x.fillStyle = g; x.fillRect(0, 0, w, h);
  x.fillStyle = '#5c7382'; x.fillRect(w * .15, h * .5, w * .5, h * .3);
  if (side) { x.fillStyle = '#000'; const lw = w * .3; x.fillRect(side === 'left' ? 20 : w - lw - 20, h * .91, lw, h * .06); x.fillStyle = '#fff'; x.font = 'bold ' + Math.round(h * .035) + 'px sans-serif'; x.fillText('VIRTUALLY STAGED', side === 'left' ? 34 : w - lw - 6, h * .952); }
  return c.toDataURL('image/jpeg', .8);
}, [w, h, side || '']);

(async () => {
  const browser = await chromium.launch();
  const open = async tool => {
    const page = await (await browser.newContext({ viewport: { width: 1500, height: 1200 } })).newPage();
    page.errors = []; page.on('pageerror', e => page.errors.push(e.message));
    await page.goto(BASE + '/tools/' + tool + '/?draw=1', { waitUntil: 'networkidle' });
    return page;
  };
  const draw = async (page, state, look) => {
    await page.evaluate(g => document.body.classList.toggle('look-guide', g), look === 'guide');
    await page.evaluate(s => window.__render(s), state);
  };
  const shot = async (el, name) => { if (SHOTS && el) await el.screenshot({ path: path.join(SHOTS, name + '.png') }); };
  const keyed = (page, k) => page.$('.pg[data-key="' + k + '"], [data-key="' + k + '"] .pg');

  /* ---------- the Seller Package ---------- */
  let page = await open('seller-package');
  const home = m => ({ address: '1 Example St', city: 'Testville', state: m.toUpperCase(), zip: '00000', beds: '3', baths: '2', blurb: 'A made-up home.', market: m });
  for (const m of ['nyc', 'nj', 'fl']) for (const look of ['classic', 'guide']) for (const agents of [['john-gasdaska'], ['john-gasdaska', 'karl-brisard'], ['marli-silver']]) {
    const marli = agents[0] === 'marli-silver', name = [m, look, marli ? 'marli' : agents.length + 'agent'].join('-');
    await draw(page, Object.assign(home(m), { agents, version: marli ? 'marli-silver' : '' }), look);
    // measured on the page's own scale: the legal text ends above the footer, and everything is on the page
    const close = await page.evaluate(() => {
      const ag = document.querySelector('.ag'), pg = ag.closest('.pg'), k = pg.getBoundingClientRect().height / pg.offsetHeight;
      const b = s => pg.querySelector(s).getBoundingClientRect(), foot = Math.min(b('.pg-foot .site').top, b('.pg-foot .pg-mono').top);
      return { gap: Math.round((foot - b('.legal').bottom) / k), on: b('.legal').bottom <= pg.getBoundingClientRect().bottom, over: ag.scrollHeight - ag.clientHeight };
    });
    check(name + ': the closing page\'s legal text ends above the footer', [close.gap >= 6, close.on, close.over <= 1], [true, true, true]);
    if (process.env.SHOW) console.log(name, JSON.stringify(close));
    await shot(await page.evaluateHandle(() => document.querySelector('.ag').closest('.pg')).then(h => h.asElement()), 'seller-close-' + name);
    const about = await page.evaluate(() => { const d = document.querySelector('.duo'), pg = d.closest('.pg'), b = pg.querySelector('.pg-body');
      return [b.scrollHeight - b.clientHeight, pg.scrollHeight - pg.clientHeight, [...document.querySelectorAll('.warn-item')].map(x => x.textContent).filter(t => /Page 2/.test(t))]; });
    check(name + ': page 2 fits, and no warning says otherwise', [about[0] <= 1, about[1] <= 1, about[2]], [true, true, []]);
    if (process.env.SHOW) console.log(name, 'about', JSON.stringify(about));
    await shot(await page.evaluateHandle(() => document.querySelector('.duo').closest('.pg')).then(h => h.asElement()), 'seller-about-' + name);
  }
  // Our Team: every agent's picture reaches the name band, whoever is picked
  const ids = await page.evaluate(() => GVC_ROSTER.map(a => a.id)), floats = [];   // eslint-disable-line no-undef
  for (const id of ids) {
    await draw(page, Object.assign(home('fl'), { agents: [id] }));
    const gap = await page.evaluate(async () => {
      const im = document.querySelector('.duo.cut .people img'); await im.decode();
      const c = document.createElement('canvas'), h = c.height = im.naturalHeight, w = c.width = im.naturalWidth, x = c.getContext('2d'); x.drawImage(im, 0, 0);
      const d = x.getImageData(0, 0, w, h).data; let last = h - 1;
      for (; last > 0; last--) { let n = 0; for (let i = 0; i < w; i++) if (d[(last * w + i) * 4 + 3] > 200) n++; if (n > w / 5) break; }
      const b = im.getBoundingClientRect();
      return document.querySelector('.duo.cut .cap').getBoundingClientRect().top - (b.top + b.height * (last + 1) / h);
    });
    if (gap > 1) floats.push(id + ' ' + Math.round(gap));
  }
  check('Our Team: nobody floats above the name band', [ids.length > 10, floats], [true, []]);
  const titles = () => page.evaluate(() => pageList().map(p => p.key));   // eslint-disable-line no-undef
  await draw(page, Object.assign(home('nyc'), { agents: ['john-gasdaska'], reviews: [] }));
  const none = await titles();
  check('seller: every testimonial unticked → no Testimonials page', [none.includes('reviews'), await page.$$eval('.pg, .fcv', x => x.length) >= none.length - 1], [false, true]);
  await draw(page, Object.assign(home('nyc'), { agents: ['john-gasdaska'] }));
  check('seller: the usual testimonials keep their page', (await titles()).includes('reviews'), true);

  const caps = p => p.evaluate(() => [...document.querySelectorAll('.vs-cap')].map(c => {
    const r = c.getBoundingClientRect(), f = c.parentElement.getBoundingClientRect(), top = document.elementsFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return [c.textContent, r.left >= f.left && r.right <= f.right && r.top >= f.top && r.bottom <= f.bottom, c.scrollWidth <= c.clientWidth];
  }));
  const ROLES = ['cover', 'hero', 'strategy', 'video1'];
  const photos = async (p, staged) => Promise.all(ROLES.map(async (role, i) => ({ id: i + 1, name: i + '.jpg', role, staged, url: await picture(p, 1500, 1000 + i, i % 2 ? 'left' : 'right') })));
  const full = Object.assign(home('nyc'), { agents: ['john-gasdaska'] }), ok = ['Virtually staged', true, true];
  await draw(page, Object.assign({}, full, { photos: await photos(page, 'yes') }));
  check('seller: a staged photo says so on the cover, the property, the strategy page and a film', await caps(page), [ok, ok, ok, ok]);
  for (const [i, h] of (await page.$$('.vs-cap')).entries()) await shot((await h.evaluateHandle(e => e.closest('.fcv') || e.closest('.pg'))).asElement(), 'seller-staged-' + ROLES[i]);
  for (const said of ['no', '', 'maybe']) { await draw(page, Object.assign({}, full, { photos: await photos(page, said) })); check('seller: a photo answered "' + said + '" prints no words', [await caps(page), await page.$$eval('.vs-img', x => x.length)], [[], 0]); }
  check('seller: no page errors', page.errors, []);

  /* ---------- the Brochure ---------- */
  page = await open('brochure');
  const bro = async (paper, staged) => {
    const images = await Promise.all(['hero', 'info-top', 'gallery', 'gallery', 'gallery'].map(async (role, i) => ({ id: i + 1, name: i + '.jpg', role, staged: i === 4 ? '' : staged, ar: 1.5, url: await picture(page, 1500, 1000 + i, i % 2 ? 'left' : 'right') })));
    return { address: '1 Example St, Residence 2A', city: 'Testville', state: 'NY', zip: '00000', price: '1000000', beds: '3', baths: '2', blurb: 'A made-up home.', agents: ['john-gasdaska'], images, paper,
      gallery: [{ rows: [{ cells: [{ id: 3, label: 'Living room with a long caption beside it' }, { id: 4, label: 'Kitchen' }] }, { cells: [{ id: 5, label: 'Bath' }] }] }] };
  };
  for (const paper of ['letter', 'half']) {
    await draw(page, await bro(paper, 'yes'));
    check('brochure, ' + paper + ': staged photos say so on the cover, the banner and the gallery, the plain one doesn\'t', (await caps(page)).sort(), [ok, ok, ok, ok]);
    const clear = await page.evaluate(() => { const c = document.querySelector('.cv .vs-cap').getBoundingClientRect(); return [c.bottom <= document.querySelector('.cv-bar').getBoundingClientRect().top, c.top >= document.querySelector('.cv-head').getBoundingClientRect().bottom]; });
    check('brochure, ' + paper + ': on the cover the words are clear of the address and the bar', clear, [true, true]);
    for (const sel of ['.cv', '.gal', '.info']) await shot(await page.$(sel), 'brochure-staged-' + paper + '-' + sel.slice(1));
  }
  for (const said of ['no', '']) { await draw(page, await bro('letter', said)); check('brochure: photos answered "' + said + '" print no words', [await caps(page), await page.$$eval('.vs-img', x => x.length)], [[], 0]); }

  /* the cover's numbers: one alone stands bare, two are told apart, the monogram stays in the middle */
  const NUM = { both: ['(212) 555-0101', '(917) 555-0102'], phone: ['(212) 555-0101', ''], mobile: ['', '(917) 555-0102'], neither: ['', ''] };
  for (const k of Object.keys(NUM)) {
    await page.evaluate(([o, m]) => { const a = window.GVC_ROSTER.filter(x => x.id === 'john-gasdaska')[0]; a.phone = o; a.mobile = m; }, NUM[k]);
    await draw(page, await bro('letter', ''));
    const c = await page.evaluate(() => { const b = document.querySelector('.cv-bar').getBoundingClientRect(), m = document.querySelector('.cb-mono').getBoundingClientRect();
      return { t: document.querySelector('.cv-bar .cb-side.l .cb-ct').textContent.replace(/\s+/g, ' '), off: Math.abs((m.left + m.right) / 2 - (b.left + b.right) / 2) }; });
    const has = [/o:/.test(c.t), /m:/.test(c.t), c.t.includes('555-0101'), c.t.includes('555-0102')];
    check('brochure cover, ' + k + ': the numbers', has, { both: [true, true, true, true], phone: [false, false, true, false], mobile: [false, false, false, true], neither: [false, false, false, false] }[k]);
    check('brochure cover, ' + k + ': the monogram is centred', c.off < 1, true);
    await shot(await page.$('.cv'), 'brochure-cover-numbers-' + k);
  }
  check('brochure: no page errors', page.errors, []);

  await browser.close();
  console.log('\n  ' + pass + ' passed' + (failures.length ? ', ' + failures.length + ' failed\n\n  ' + failures.join('\n\n  ') : '') + '\n');
  process.exit(failures.length ? 1 : 0);
})().catch(e => { console.log('  FAIL ' + (e.stack || e)); process.exit(1); });
