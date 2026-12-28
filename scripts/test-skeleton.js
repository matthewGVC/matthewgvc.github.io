/* ============================================================
   The shared skeleton loader (assets/js/skeleton.js, assets/css/skeleton.css).

     BASE=http://localhost:8080 node scripts/test-skeleton.js   (python -m http.server 8080 --bind localhost from the repo)

   Shows placeholders, marks the host busy, says "Loading" once to a screen reader, hides the shapes from it,
   pulses only when motion is allowed, and clears cleanly.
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
    for (const motion of ['no-preference', 'reduce']) {
      const ctx = await browser.newContext({ reducedMotion: motion });
      const page = await ctx.newPage();
      const errs = [];
      page.on('pageerror', e => errs.push(String(e)));
      await page.goto(BASE + '/scripts/fixtures/new-dev-board.html');
      const r = await page.evaluate(() => {
        const h = document.getElementById('skelHost');
        GVC_SKEL.show(h, 'row', 4);
        const bar = h.querySelector('.skel-bar');
        const shown = {
          rows: h.querySelectorAll('.skel-row').length,
          busy: h.getAttribute('aria-busy'),
          hidden: h.querySelector('.skel').getAttribute('aria-hidden'),
          says: h.querySelector('.skel-sr').textContent,
          srVisible: h.querySelector('.skel-sr').getBoundingClientRect().width > 1,
          anim: getComputedStyle(bar).animationName,
          barH: bar.getBoundingClientRect().height
        };
        shown.kinds = ['job', 'table', 'event', 'mline'].map(k => {
          GVC_SKEL.show(h, k, 2);
          const rows = h.querySelectorAll('.skel-' + k), b = rows[0] && rows[0].getBoundingClientRect();
          return [k, rows.length, !!b && b.height >= 40, !!b && rows[0].scrollWidth <= h.clientWidth + 1];
        });
        GVC_SKEL.show(h, 'card', 99);
        shown.capped = h.querySelectorAll('.skel-card').length;
        GVC_SKEL.show(h, 'nonsense');
        shown.fallback = h.querySelectorAll('.skel-row').length;
        GVC_SKEL.done(h);
        shown.after = { busy: h.hasAttribute('aria-busy'), html: h.innerHTML };
        GVC_SKEL.show(null, 'row', 2); GVC_SKEL.done(null);   // no host: no throw
        return shown;
      });
      /* only the pulse differs with motion; the rest of the battery is run once, with motion allowed */
      if (motion === 'no-preference') {
      check(motion + ': four rows', r.rows, 4);
      check(motion + ': host busy', r.busy, 'true');
      check(motion + ': shapes hidden from screen readers', r.hidden, 'true');
      check(motion + ': says Loading once', r.says, 'Loading');
      check(motion + ': the Loading text is visually hidden', r.srVisible, false);
      }
      check(motion + ': pulse only when motion is allowed', r.anim, motion === 'reduce' ? 'none' : 'skel-pulse');
      if (motion === 'no-preference') {
      check(motion + ': bars have height', r.barH > 0, true);
      check(motion + ': each page has a row its own shape (two drawn, a real row\'s height, no sideways spill)', r.kinds,
        [['job', 2, true, true], ['table', 2, true, true], ['event', 2, true, true], ['mline', 2, true, true]]);
      check(motion + ': capped at 12', r.capped, 12);
      check(motion + ': unknown kind draws rows', r.fallback, 3);
      check(motion + ': done clears busy and the shapes', r.after, { busy: false, html: '' });
      }
      check(motion + ': no page errors', errs, []);
      await ctx.close();
    }
  } finally { await browser.close(); }
  if (failures.length) {
    console.log('FAIL ' + failures.length + ' of ' + (pass + failures.length));
    failures.forEach(f => console.log('  ✗ ' + f));
    process.exit(1);
  }
  console.log('ok ' + pass + ' checks (test-skeleton)');
})().catch(e => { console.error(e); process.exit(1); });
