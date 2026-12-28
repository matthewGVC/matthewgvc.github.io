/* ============================================================
   Cutting a floorplan's title band off (assets/js/images.js floorplanHeaderY), on plans drawn here.

     BASE=http://localhost:8080 node scripts/test-plan-header.js   (python -m http.server 8080 --bind localhost from the repo)

   A band that fades to white turns light part way through its own title: the whole line comes off, never half of it. A plan
   whose drawing starts up in the fade keeps every row it kept before, and a sharp band or no band is cut as it always was.
   ============================================================ */
'use strict';

const { chromium } = require('playwright');
const BASE = process.env.BASE || 'http://localhost:8080';

let pass = 0;
const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}

(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const errs = [];
    page.on('pageerror', e => errs.push(String(e)));
    await page.goto(BASE + '/scripts/fixtures/new-dev-board.html');
    await page.addScriptTag({ url: BASE + '/assets/js/images.js' });
    const r = await page.evaluate(async () => {
      const W = 1000, H = 770;
      /* paint draws on the page; the answer is the row the crop starts at */
      const cropOf = async paint => {
        const c = document.createElement('canvas'); c.width = W; c.height = H;
        const x = c.getContext('2d');
        x.fillStyle = '#fff'; x.fillRect(0, 0, W, H);
        paint(x);
        const img = new Image();
        await new Promise((ok, no) => { img.onload = ok; img.onerror = no; img.src = c.toDataURL('image/png'); });
        return GVC_IMAGES.floorplanHeaderY(img);
      };
      const fade = x => { const g = x.createLinearGradient(0, 0, 0, 140); g.addColorStop(0, '#0a9cc4'); g.addColorStop(1, '#fff'); x.fillStyle = g; x.fillRect(0, 0, W, 140); };
      // a line of lettering: short upright strokes, top to bottom
      const words = (x, top, bottom, color) => { x.fillStyle = color; for (let i = 33; i < 273; i += 8) x.fillRect(i, top, 3, bottom - top); };   // between the pixels the first cut samples (every 8th)
      const walls = (x, top) => { x.fillStyle = '#00273a'; x.fillRect(250, top, 6, 500); x.fillRect(740, top, 6, 500); };
      const out = { plain: await cropOf(fade) };
      const y = out.plain;
      out.dark = await cropOf(x => { fade(x); words(x, y - 6, y + 9, '#00273a'); walls(x, 160); });
      out.white = await cropOf(x => { fade(x); words(x, y - 6, y + 9, '#fff'); walls(x, 160); });
      out.above = await cropOf(x => { fade(x); words(x, y - 20, y - 4, '#00273a'); walls(x, 160); });
      out.drawing = await cropOf(x => { fade(x); walls(x, y - 4); });
      // a room's name in the fade, away from the page's margin, and one at the margin that starts at the cut
      const label = (x, left, top, bottom) => { x.fillStyle = '#00273a'; for (let i = left; i < left + 90; i += 8) x.fillRect(i, top, 3, bottom - top); };
      out.room = await cropOf(x => { fade(x); label(x, 425, y - 3, y + 9); walls(x, 160); });
      out.roomAt = await cropOf(x => { fade(x); label(x, 425, y, y + 12); walls(x, 160); });
      out.edgeAt = await cropOf(x => { fade(x); label(x, 33, y, y + 12); walls(x, 160); });
      // the logo in the right corner, ending a little lower than the title
      out.logo = await cropOf(x => { fade(x); words(x, y - 6, y + 9, '#00273a'); label(x, 905, y - 30, y + 14); walls(x, 160); });
      // a room's name right under the title's line, and one beside it
      out.under = await cropOf(x => { fade(x); words(x, y - 6, y + 9, '#00273a'); label(x, 425, y + 11, y + 23); walls(x, 160); });
      out.beside = await cropOf(x => { fade(x); words(x, y - 6, y + 9, '#00273a'); label(x, 425, y + 5, y + 23); walls(x, 160); });
      out.below = await cropOf(x => { fade(x); walls(x, y + 6); });
      out.sharp = await cropOf(x => { x.fillStyle = '#00273a'; x.fillRect(0, 0, W, 100); walls(x, 130); });
      out.none = await cropOf(x => walls(x, 60));
      return out;
    });
    const y = r.plain;
    check('a fading band alone is cut where it turns light', y > 20 && y < 140, true);
    check('a dark line the cut ran through comes off whole', r.dark, y + 9);
    check('so does a white one', r.white, y + 9);
    check('the logo in the right corner goes with the title', r.logo, y + 14);
    check('a title that ends above the cut changes nothing', r.above, y);
    check('a drawing that starts above the cut is not cut further', r.drawing, y);
    check('a room\'s name in the fade is never cut further', [r.room, r.roomAt, r.edgeAt, r.under, r.beside], [y, y, y, y, y]);
    check('nor one that starts just below it', r.below, y);
    check('a sharp band is cut at its edge', r.sharp >= 100 && r.sharp <= 102, true);
    check('no band, no cut', r.none, 0);
    check('no page errors', errs, []);
  } finally { await browser.close(); }
  if (failures.length) {
    console.log('FAIL ' + failures.length + ' of ' + (pass + failures.length));
    failures.forEach(f => console.log('  ✗ ' + f));
    process.exit(1);
  }
  console.log('ok ' + pass + ' checks (test-plan-header)');
})().catch(e => { console.error(e); process.exit(1); });
