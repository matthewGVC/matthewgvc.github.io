/* ============================================================
   THE PICTURES IN THE WEEKLY EMAILS (stage 13): each home's photo, cut to the two sizes an email uses and carried inside the email, so
   it shows without asking and never depends on another site.

     load(properties, { driveRoot, fetch? }) → Map: a property's id → { wide, thumb } (JPEG buffers), and 'logo' → { mark } (PNG)
       A home on the market or in a deal, or in Prep with a photo: Elliman's cover, or when that no longer opens the photo our team picked
       (photo_hero, then photo_order) in its Drive folder, read only. A home without either is simply not in the map.
     inline(html, images)     → the same page with its pictures written in, for a preview opened as a file

   It never throws and never holds an email up for long: no browser, no drive or no network means an email with fewer pictures, or none.
   ============================================================ */
'use strict';
const fs = require('fs'), path = require('path');

const WIDE = [1088, 726], THUMB = [210, 140];   // twice the size they are shown at; three by two, as photos are taken, so nothing at an edge is cut ("Virtually staged")
const STAGES = ['Live', 'Accepted offer', 'In contract', 'Prep'], MOST = 60, BIGGEST = 40e6, ONE = 20000, ALL = 90000;
const MARK = path.join(__dirname, '..', '..', 'assets', 'logos', 'email-mark.png');

const within = (p, ms) => { let t; return Promise.race([p, new Promise((_, no) => { t = setTimeout(() => no(new Error('too slow')), ms); })]).finally(() => clearTimeout(t)); };
const isPicture = b => b && b.length > 1000 && b.length < BIGGEST && ((b[0] === 0xff && b[1] === 0xd8) || (b[0] === 0x89 && b[1] === 0x50));

async function cover(p, doFetch) {
  const url = (p.de || {}).cover;
  if (typeof url !== 'string' || !/^https:\/\/[^\s"'<>]+$/.test(url)) return null;
  const r = await doFetch(url, { signal: AbortSignal.timeout(ONE) });
  if (!r.ok) return null;
  const b = Buffer.from(await r.arrayBuffer());
  return isPicture(b) ? b : null;
}

/* a picked photo, from inside the home's own folder only */
async function picked(p, driveRoot) {
  if (!driveRoot || !p.drive_folder) return null;
  const root = path.resolve(driveRoot), home = path.resolve(root, String(p.drive_folder));
  if (home.indexOf(root + path.sep) !== 0) return null;
  for (const f of [p.photo_hero].concat(p.photo_order || []).filter(Boolean).slice(0, 3)) {
    const at = path.resolve(home, String(f));
    if (at.indexOf(home + path.sep) !== 0 || !/\.(jpe?g|png)$/i.test(at)) continue;
    try { const b = await within(fs.promises.readFile(at), ONE); if (isPicture(b)) return b; } catch (e) { /* moved or offline: the next one */ }
  }
  return null;
}

/* cut to size in the hidden browser the PDFs use; nothing it is given can reach out */
async function cut(list, map) {
  require('../config.js');   // points Playwright at the helper's own browser
  const browser = await require('playwright').chromium.launch();
  try {
    const page = await browser.newPage();
    await page.route('**/*', r => r.abort());
    for (const x of list) {
      try {
        const got = await within(page.evaluate(async a => {
          const raw = Uint8Array.from(atob(a.data), c => c.charCodeAt(0)), pic = await createImageBitmap(new Blob([raw]));
          return a.sizes.map(([w, h]) => {
            const c = document.createElement('canvas'), g = c.getContext('2d'), k = Math.max(w / pic.width, h / pic.height);
            c.width = w; c.height = h; g.imageSmoothingQuality = 'high'; g.fillStyle = '#fff'; g.fillRect(0, 0, w, h);
            g.drawImage(pic, (w - pic.width * k) / 2, (h - pic.height * k) / 2, pic.width * k, pic.height * k);
            return c.toDataURL('image/jpeg', 0.8).split(',')[1];
          });
        }, { data: x.data.toString('base64'), sizes: [WIDE, THUMB] }), ONE);
        map.set(x.id, { wide: Buffer.from(got[0], 'base64'), thumb: Buffer.from(got[1], 'base64') });
      } catch (e) { /* a file that isn't a picture after all */ }
    }
  } finally { await browser.close(); }
}

async function load(properties, o) {
  const map = new Map(), doFetch = (o && o.fetch) || globalThis.fetch;
  try { map.set('logo', { mark: fs.readFileSync(MARK) }); } catch (e) { /* the name alone, then */ }
  try {
    const want = (properties || []).filter(p => p && STAGES.includes(p.stage) && ((p.de || {}).cover || p.photo_hero || (p.photo_order || []).length)).slice(0, MOST);
    const found = [];   // each kept as it arrives, so a slow one costs only itself
    await within(Promise.all(want.map(async p => {
      const data = await cover(p, doFetch).catch(() => null) || await picked(p, o && o.driveRoot).catch(() => null);
      if (data) found.push({ id: p.id, data });
    })), ALL).catch(() => null);
    if (found.length) await within(cut(found.slice(), map), ALL);
  } catch (e) { /* fewer pictures, never no email */ }
  return new Map(map);
}

const inline = (html, images) => (images || []).reduce((h, i) => h.split('cid:' + i.cid).join('data:' + i.type + ';base64,' + i.data.toString('base64')), html);

module.exports = { load, inline, WIDE, THUMB };
