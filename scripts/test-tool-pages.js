/* ============================================================
   The team's figures live in one file every tool reads, and the
   buyer's guide prints no page meant for the agent.
     BASE=http://localhost:8080 node scripts/test-tool-pages.js
   ============================================================ */
const fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const BASE = process.env.BASE || 'http://localhost:8080';
const ROOT = path.join(__dirname, '..');

let pass = 0; const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}

(async () => {
  // a figure typed into a tool again would drift from the one in team-figures.js
  const typed = [];
  (function walk(dir) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const f = path.join(dir, e.name);
      if (e.isDirectory()) walk(f);
      else if (/\.(js|html)$/.test(e.name)) fs.readFileSync(f, 'utf8').split('\n').forEach((l, i) => {
        if (/\$\s?[23](\.\d)?\s?(B\b|\+?\s?billion)|\b[56]0\+? years/i.test(l)) typed.push(path.relative(ROOT, f).replace(/\\/g, '/') + ':' + (i + 1));
      });
    }
  })(path.join(ROOT, 'tools'));
  check('no tool types the team\'s figures itself', typed, []);

  const browser = await chromium.launch();
  const open = async slug => {
    const page = await browser.newPage(), errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(BASE + '/tools/' + slug + '/', { waitUntil: 'networkidle' });
    return { page, errors, text: () => page.evaluate(() => document.body.innerText.replace(/\s+/g, ' ')) };
  };
  for (const slug of ['nyc-pitch', 'seller-package', 'postcard', 'buyer-package']) {
    const t = await open(slug), text = await t.text();
    check(slug + ': the figures are drawn', [/\$3 ?(billion|B\+)/i.test(text), /50\+/.test(text), t.errors], [true, true, []]);
    await t.page.close();
  }

  const t = await open('buyer-package');
  for (const [market, has] of [['nyc', true], ['nj', false]]) {   // New York's packet keeps Don't Forget to Ask (Matt)
    await t.page.click('#regionPick [data-region="' + market + '"]');
    await t.page.waitForTimeout(300);
    check('buyer\'s guide, ' + market + ': Don\'t Forget to Ask ' + (has ? 'stays' : 'is not there'), await t.page.evaluate(() => [document.querySelectorAll('#pages > *').length > 5, !!document.querySelector('.pg[data-key="discovery"]'),
      [...document.querySelectorAll('label')].some(l => l.getClientRects().length && /Forget to Ask/i.test(l.textContent))]), [true, has, has]);
  }
  await browser.close();
  console.log('\n  ' + pass + ' passed' + (failures.length ? ', ' + failures.length + ' failed' : ''));
  if (failures.length) { console.log('\n  ' + failures.join('\n\n  ') + '\n'); process.exit(1); }
  console.log();
})().catch(e => { console.error(e); process.exit(1); });
