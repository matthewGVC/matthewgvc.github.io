/* ============================================================
   The Floorplan Converter changes a plan's colours and lettering, never its drawing: every line in the original is still
   there, where it was. The plan here is made up, built the way CubiCasa builds one (parts placed, scaled and coloured by
   the groups around them).
     BASE=http://localhost:8080 node scripts/test-floorplan-converter.js
   ============================================================ */
const { chromium } = require('playwright');
const BASE = process.env.BASE || 'http://localhost:8080';

let pass = 0; const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}

const PLAN = '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600" viewBox="-0.05 -0.04 800 600"><g transform="matrix(0.4756,0,0,0.4756,40,40)"><g>' +
  '<g fill="#777777" stroke="#777777" style="stroke-width: 1"><polygon points="0,0 1400,0 1400,20 0,20"/><polygon points="0,0 20,0 20,900 0,900"/></g>' +
  '<g fill="#000000" stroke="none"><polygon points="0,880 1400,880 1400,900 0,900"/>' +
    '<g fill="#ffffff" stroke="#000000" style="stroke-width: 2; fill-opacity: 1" transform="translate(600,880)"><polygon points="0,0 120,0 120,20 0,20"/><g transform="translate(10,0)"><path d="M0,0 L0,-100 A100,100 0 0 1 100,0" fill="none"/></g></g></g>' +
  '<g fill="#ffffff" stroke="#000000" style="stroke-width: 2; fill-opacity: 1" transform="translate(300,0)"><polygon points="0,0 200,0 200,20 0,20"/><line x1="0" y1="10" x2="200" y2="10"/></g>' +
  '<g fill="#ffffff" stroke="#000000" style="stroke-width: 1; fill-opacity: 1" transform="translate(900,400)"><polygon points="0,0 12,0 12,100 0,100"/><g transform="rotate(20)"><path d="M12,0 L112,0"/></g></g>' +
  '<g fill="#ffffff" stroke="#777777" style="stroke-width: 0.5; fill-opacity: 0" transform="translate(200,500)"><g transform="scale(2)"><rect width="80" height="40"/><circle cx="40" cy="20" r="12"/></g></g>' +
  '<g fill="#ffffff" stroke="#777777" style="stroke-width: 0.5; fill-opacity: 1" transform="translate(1100,150)"><g transform="matrix(0,1,-1,0,60,0)"><rect width="120" height="60"/><path d="M0,0 L120,60 M120,0 L0,60"/></g></g>' +
  '</g></g><g><g transform="translate(200,120)"><text style="font-size: 12px; text-anchor: middle">Bedroom</text></g><g transform="translate(200,136)"><text style="font-size: 12px; text-anchor: middle">12\'1" X 16\'2"</text></g></g></svg>';

(async () => {
  const browser = await chromium.launch(), page = await browser.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(BASE + '/tools/floorplan/');
  await page.waitForFunction(() => !!window.convertFloorplanSVG);

  // the lettering is meant to change, so the two drawings are compared without it: a line with none within 2 pixels in the other is lost, or new
  const r = await page.evaluate(async plan => {
    const W = 1000, H = 750;
    const ink = async svg => {
      const im = new Image(), c = document.createElement('canvas'); c.width = W; c.height = H;
      im.src = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
      await im.decode();
      const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, W, H); x.drawImage(im, 0, 0, W, H);
      const d = x.getImageData(0, 0, W, H).data, on = new Uint8Array(W * H);
      for (let i = 0; i < on.length; i++) on[i] = d[i * 4] + d[i * 4 + 1] + d[i * 4 + 2] < 690 ? 1 : 0;
      return on;
    };
    const away = (a, b) => {
      let n = 0, all = 0;
      for (let y = 2; y < H - 2; y++) for (let x = 2; x < W - 2; x++) if (a[y * W + x]) {
        all++; let near = false;
        for (let j = -2; j <= 2 && !near; j++) for (let k = -2; k <= 2; k++) if (b[(y + j) * W + x + k]) { near = true; break; }
        if (!near) n++;
      }
      return { all, share: n / all };
    };
    const bare = plan.replace(/<text[\s\S]*?<\/text>/g, ''), before = await ink(bare), after = await ink(convertFloorplanSVG(bare));
    const doc = new DOMParser().parseFromString(convertFloorplanSVG(plan), 'image/svg+xml');
    return { lost: away(before, after), extra: away(after, before),
      names: [...doc.querySelectorAll('g')].map(g => g.getAttribute('inkscape:label')).filter(Boolean),
      words: [...doc.querySelectorAll('text')].map(t => t.textContent) };
  }, PLAN);
  check('the plan is drawn at all', r.lost.all > 5000, true);
  check('no line of the original is lost', r.lost.share < 0.01 || r.lost.share, true);
  check('no line is added', r.extra.share < 0.01 || r.extra.share, true);
  check('the groups are named for Illustrator', r.names, ['Walls', 'Walls 2', 'Windows', 'Doors', 'Fixtures', 'Doors 2']);
  check('room names in capitals, sizes with real marks', r.words, ['BEDROOM', '12′1″ x 16′2″']);
  check('a file saved from Illustrator, which has its own XML header, still opens after', await page.evaluate(plan => {
    const out = convertFloorplanSVG('<?xml version="1.0" encoding="UTF-8"?>\n' + plan);
    return [!new DOMParser().parseFromString(out, 'image/svg+xml').querySelector('parsererror'), out.split('<?xml').length - 1];
  }, PLAN), [true, 1]);
  check('CubiCasa\'s greys and black turn navy', await page.evaluate(() => { const o = convertFloorplanSVG('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 90 90"><rect fill="#777777" width="9" height="40"/><path style="fill: #828282" d="M0 0h9v40z"/><path fill="#000000" d="M0 0h9v40z"/></svg>'); return [/#777777|#828282|#000000/i.test(o), (o.match(/#00273a/gi) || []).length >= 3]; }), [false, true]);
  const give = async (name, text) => { await page.setInputFiles('#file', { name, mimeType: 'image/svg+xml', buffer: Buffer.from(text) }); await page.waitForFunction(() => !/^Reading/.test(document.getElementById('status').textContent)); return page.evaluate(() => [document.getElementById('status').classList.contains('err'), document.getElementById('result').classList.contains('show')]); };
  check('an SVG with nothing drawn in it is refused', [await give('empty.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"></svg>'), /no floorplan in that file/.test(await page.textContent('#status'))], [[true, false], true]);
  check('a real plan is taken', await give('plan.svg', PLAN), [false, true]);
  check('the file box has a name', await page.getAttribute('#file', 'aria-label'), 'CubiCasa SVG file');
  check('no page errors', errors, []);

  await browser.close();
  console.log((failures.length ? failures.length + ' FAILED\n  ' + failures.join('\n  ') + '\n' : '') + pass + ' passed');
  process.exit(failures.length ? 1 : 0);
})();
