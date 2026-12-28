/* ============================================================
   COVER COPIES: small copies of the open listings' photos, for the workspace's lists (assets/js/photo.js draws them).

   Runs after a good 7:00 Elliman read (runner.js), never after one that stopped, and never fails it. Each open listing's photo is
   fetched once, from Elliman's own photo hosts only, made 240, 480 and 960 wide in the browser the helper already has (Playwright),
   and put in the `covers` bucket. A photo already copied is not fetched again; a listing that closed, or a photo that was replaced,
   has its copies cleared. Nothing else is ever in that bucket, and nothing outside it is touched.

     keep(client, opts)  → { made, had, cleared, failed, left }

   Caps: PHOTOS a run, BYTES a photo, one try each, 30 seconds to make a photo's copies, and STOP failures in a row end the run. The rest wait for the next day.
   ============================================================ */
'use strict';

const PHOTO = require('../../assets/js/photo.js');

const PHOTOS = 60, BYTES = 5 * 1024 * 1024, STOP = 10;
const OPEN = ['Prep', 'Live', 'Accepted offer', 'In contract'];
const TYPES = /^image\/(jpeg|png|webp)\b/i;

/* the photo's bytes as a data address, or null. Elliman's storage calls its photos application/octet-stream, so the bytes say what it is. */
async function fetchPhoto(url, doFetch) {
  const r = await (doFetch || fetch)(url, { redirect: 'manual', signal: AbortSignal.timeout(20000) });
  if (r.status !== 200 || Number(r.headers.get('content-length') || 0) > BYTES) { if (r.body && r.body.cancel) await r.body.cancel().catch(() => {}); return null; }   // an answer nobody reads would hold its connection open
  const b = Buffer.from(await r.arrayBuffer());
  if (!b.length || b.length > BYTES) return null;
  const type = b[0] === 0xff && b[1] === 0xd8 ? 'image/jpeg' : b.slice(1, 4).toString() === 'PNG' ? 'image/png' : b.slice(8, 12).toString() === 'WEBP' ? 'image/webp' : null;
  return type && TYPES.test(type) ? 'data:' + type + ';base64,' + b.toString('base64') : null;
}

/* one photo at each width, as WebP (never made larger than it is) */
async function shrink(page, data) {
  const out = await page.evaluate(async ({ data, widths, max }) => {
    const img = new Image(); img.src = data; await img.decode();
    return Promise.all(widths.map(async w => {
      const k = Math.min(1, w / img.naturalWidth), c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
      const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(img, 0, 0, c.width, c.height);
      const good = c.toDataURL('image/webp', 0.76);
      return good.length * 3 / 4 < max ? good : c.toDataURL('image/webp', 0.5);   // the bucket takes 300 KB a file
    }));
  }, { data, widths: PHOTO.WIDTHS, max: 290000 });
  return out.map(u => { if (!/^data:image\/webp;base64,/.test(u)) throw new Error('no WebP copy'); return Buffer.from(u.split(',')[1], 'base64'); });
}

/* a photo the browser never finishes with doesn't hold up the desktop app */
function soon(p) { let t; return Promise.race([p, new Promise((_, no) => { t = setTimeout(() => no(new Error('too slow')), 30000); })]).finally(() => clearTimeout(t)); }

async function keep(client, opts) {
  const o = opts || {}, out = { made: 0, had: 0, cleared: 0, failed: 0, left: 0 };
  const covers = new Set();
  for (const stage of OPEN) for (const p of await client.select('properties', { stage }, 'id,de')) {
    if (PHOTO.isElliman(p.de && p.de.cover)) covers.add(p.de.cover);
  }
  const there = new Set(await client.listBucket(PHOTO.BUCKET));
  const files = u => PHOTO.WIDTHS.map(w => PHOTO.file(u, w));
  const want = [...covers].filter(u => files(u).some(f => !there.has(f)));
  out.had = covers.size - want.length;

  let browser = null, page = null, tried = 0, inRow = 0;
  try {
    for (const u of want) {
      if (tried >= PHOTOS || inRow >= STOP) { out.left++; continue; }
      tried++;
      try {
        const data = await fetchPhoto(u, o.fetch);
        if (!data) { out.failed++; inRow++; continue; }
        if (!page && !o.shrink) { browser = await require('playwright').chromium.launch(); page = await browser.newPage(); }
        const made = await (o.shrink || (d => soon(shrink(page, d))))(data), names = files(u);
        for (let i = 0; i < names.length; i++) if (!there.has(names[i])) await client.upload(PHOTO.BUCKET, names[i], made[i], 'image/webp');
        out.made++; inRow = 0;
      } catch (e) { out.failed++; inRow++; }
    }
  } finally { if (browser) await browser.close(); }

  // no open listing has a photo at all: that is a bad read, not a day to clear everything
  if (covers.size) {
    const need = new Set([].concat(...[...covers].map(files)));
    const old = [...there].filter(f => !need.has(f));
    if (old.length) { await client.removeFiles(PHOTO.BUCKET, old); out.cleared = old.length; }
  }
  return out;
}

/* after a good read; says one line when something happened */
async function after(client, read, opts) {
  if (!read || !read.report || read.report.ok === false) return null;
  try {
    const r = await keep(client, opts);
    if (r.made || r.cleared || r.failed || r.left) console.log('small photos: ' + r.made + ' made, ' + r.had + ' already there, ' + r.cleared + ' files cleared, ' + r.failed + ' not made, ' + r.left + ' left for the next run');
    return r;
  } catch (e) { console.error('small photos: ' + e.message); return null; }
}

module.exports = { keep, after, fetchPhoto, shrink, PHOTOS, BYTES, STOP };
