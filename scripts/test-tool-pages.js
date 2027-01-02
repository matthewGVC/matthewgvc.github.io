/* ============================================================
   The team's figures live in one file every tool reads, the
   buyer's guide prints no page meant for the agent, and the small
   tools (postcard, sign, New York pitch, agent sheets, calculator,
   watermark, Map Studio, To-do) say what is wrong and lose nothing typed.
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
        if (/\$\s?[23](\.\d)?\s?(B\b|\+?\s?billion)|\b(20\+|[56]0\+?) years/i.test(l)) typed.push(path.relative(ROOT, f).replace(/\\/g, '/') + ':' + (i + 1));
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
  // the draft Buyer Cheat Sheet is New York's, and prints only when somebody ticks it
  const a = await open('agent-info'), sheet = () => a.page.evaluate(() => [/Not for use/i.test(document.getElementById('pages').textContent), [...document.querySelectorAll('#pagePick label')].some(l => /Buyer Cheat Sheet/.test(l.textContent)), document.querySelectorAll('#pages .pg').length, document.getElementById('pagesHint').textContent]);
  check('agent sheets, New Jersey: no draft page and no box for it', await sheet(), [false, false, 2, '2 of 2 on']);
  await a.page.click('#regionPick [data-region="nyc"]'); await a.page.waitForTimeout(300);
  check('agent sheets, New York: the draft is offered, off', await sheet(), [false, true, 2, '2 of 3 on']);
  await a.page.click('#pagePick label:has-text("Buyer Cheat Sheet")'); await a.page.waitForTimeout(300);
  check('agent sheets, New York: ticked, it is drawn', await sheet(), [true, true, 3, '3 of 3 on']);
  await a.page.click('#regionPick [data-region="fl"]'); await a.page.waitForTimeout(300);
  check('agent sheets, Florida: it goes again', [await sheet(), a.errors], [[false, false, 2, '2 of 2 on'], []]);

  // the last page left on can't be switched off, whichever state is picked next
  const boxes = () => a.page.$$eval('#pagePick input', e => e.map(b => [b.checked, b.disabled]));
  await a.page.click('#pagePick label:nth-child(1)'); await a.page.click('#pagePick label:nth-child(2)', { force: true });
  check('agent sheets: the last page on stays on', [await boxes(), (await sheet())[2], a.errors], [[[false, false], [true, true]], 1, []]);
  await a.page.click('#regionPick [data-region="nyc"]'); await a.page.click('#pagePick label:nth-child(2)');   // only New York's draft is left on
  await a.page.click('#regionPick [data-region="nj"]'); await a.page.waitForTimeout(200);
  check('agent sheets: a state without the only page picked still draws one', [(await sheet())[2], a.errors], [1, []]);
  await a.page.close();

  /* ---------- postcard ---------- */
  const PIC = path.join(ROOT, 'tools/showsheet/sample/hero.jpg'), LONG = Array(60).fill('A long line about the home.').join(' ');
  {
    const c = await open('postcard'), p = c.page, warn = s => p.$eval(s, e => e.hidden ? '' : e.textContent), wait = () => p.waitForTimeout(250);
    const inside = () => p.evaluate(() => { const card = document.querySelector('.pc-back').getBoundingClientRect(); return ['.pc-legal', '.pc-foot'].every(s => document.querySelector('.pc-back ' + s).getBoundingClientRect().bottom <= card.bottom); });
    check('postcard: a warning is in view, not in a closed section', [await p.$eval('#warnSec', e => e.open), /drop one into Photos/.test(await warn('#warnGeneral'))], [true, true]);
    await p.fill('#fMessage', 'Short.'); await wait();
    check('postcard: a message that fits is not warned about', await warn('#warnMessage'), '');
    await p.fill('#fMessage', LONG); await wait();
    check('postcard, on the front: a message too long is said under the message', /too long for the card/.test(await warn('#warnMessage')), true);
    await p.click('#layoutPick [data-layout="band"]'); await p.click('#rosterPick button >> nth=0'); await wait();
    check('postcard, on the back: the same, and the disclaimer and logos stay on the card', [/^The back has more than fits/.test(await warn('#warnMessage')), /The back has more than fits/.test(await warn('#warnGeneral')), await inside()], [true, true, true]);
    await p.setInputFiles('#photoFile', [PIC, PIC, PIC]); await p.waitForFunction(() => document.querySelectorAll('.ph-row').length === 2);
    check('postcard: a third photo is said, not dropped in silence', await warn('#warnPhotos'), 'The card holds two photos, so one was left out. Remove one to add another.');
    await p.click('.ph-row [data-act="del"]');
    check('postcard: that line goes when a photo is removed', [await warn('#warnPhotos'), c.errors], ['', []]);
    await p.close();
  }

  /* ---------- sign ---------- */
  {
    const s = await open('signage'), p = s.page, qr = async v => { await p.fill('#fQr', v); await p.waitForTimeout(150); return p.$eval('.sg-qr', e => e.innerHTML); };
    const team = await qr(''), full = await qr('https://www.example.com/home');
    check('sign: an address typed without https:// is the one the QR prints', [await qr('www.example.com/home') === full, full === team], [true, false]);
    check('sign: nothing wrong with the link, so the warnings stay shut', await p.$eval('#warnSec', e => e.open), false);
    check('sign: a phone number is no address', await qr('732.555.0100') === team, true);
    const sam = await qr('ask Sam'), typing = await p.$eval('#warnSec', e => e.open); await p.$eval('#fQr', e => e.blur()); await p.waitForTimeout(150);
    check('sign: nothing opens while the link is being typed', typing, false);
    check('sign: words that are no address print the team\'s site and say so, in view', [sam === team, await p.$eval('#warnSec', e => e.open), /isn't a web address/.test(await p.textContent('#warnGeneral')), s.errors], [true, true, true, []]);
    await p.close();
  }

  /* ---------- New York pitch ---------- */
  {
    const n = await open('nyc-pitch'), p = n.page, dirty = () => p.evaluate(() => GVC_UNSAVED.isDirty());
    check('pitch: opened and left alone, nothing to lose', await dirty(), false);
    check('pitch: the testimonials page gives the team\'s years as everywhere else', /throughout our 50\+ years of combined experience in real estate/.test(await p.textContent('#pages')), true);
    await p.evaluate(() => document.querySelectorAll('details').forEach(d => { d.open = true; }));
    await p.click('#rosterPick button >> nth=0'); await p.waitForTimeout(200);
    check('pitch: an agent picked is work to lose', await dirty(), true);
    const state = () => p.evaluate(() => { const b = [...document.querySelectorAll('#revPick input')]; return [b.filter(x => x.checked).length, b.filter(x => !x.checked && !x.disabled).length > 0, document.querySelectorAll('#pages .quote').length]; });
    check('pitch: with three testimonials ticked a fourth can\'t be', await state(), [3, false, 3]);
    await p.click('#revPick input:checked'); await p.waitForTimeout(200);
    check('pitch: one unticked, another can be', await state(), [2, true, 2]);
    await p.click('#revPick input:not(:checked) >> nth=1'); await p.waitForTimeout(200);
    check('pitch: the ones ticked are the ones printed', [await state(), n.errors], [[3, false, 3], []]);
    await p.evaluate(() => { state.map = { url: 'x" onerror="window.__x=1' }; redraw(); });
    check('pitch: a picture\'s address is only ever an address', await p.evaluate(() => document.querySelector('.map-wrap img').hasAttribute('onerror')), false);
    await p.close();
  }

  /* ---------- calculator ---------- */
  {
    const c = await open('calculator'), p = c.page;
    const sum = async list => {
      await p.click('#clearBtn');
      for (let i = 0; i < list.length; i++) { await p.locator('.row input.feet').nth(i).fill(list[i][0]); await p.locator('.row input.inches').nth(i).fill(list[i][1]); }
      return [await p.textContent('#total'), await p.isVisible('#unread')];
    };
    check('calculator: 5\'6 in the Feet box is five foot six', await sum([['5\'6', '']]), ['5\' 6"', false]);
    check('calculator: a phone\'s curly marks, words, a plan\'s dash and a fraction', await sum([['5\u20196\u201d', ''], ['2 ft 3 in', ''], ['1\'-0"', ''], ['', '6 1/2']]), ['9\' 3.5"', false]);
    check('calculator: never 0\' 12"', await sum([['', '11.7'], ['', '0.2'], ['', '0.1']]), ['1\' 0"', false]);
    check('calculator: what it can\'t read is said, not counted in silence', await sum([['5', ''], ['about 6', '']]), ['5\' 0"', true]);
    check('calculator: no page errors', c.errors, []);
    await p.close();
  }

  /* ---------- watermark ---------- */
  {
    const w = await open('watermark'), p = w.page, dirty = () => p.evaluate(() => GVC_UNSAVED.isDirty());
    await p.click('#corner-seg button:not(.active)'); await p.$eval('#scale, input[type=range]', e => { e.value = 120; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); });
    check('watermark: with no photo there is nothing to lose', await dirty(), false);
    await p.setInputFiles('input[type=file]:not([webkitdirectory])', PIC); await p.waitForTimeout(400);
    check('watermark: with a photo there is', [await dirty(), w.errors], [true, []]);
    await p.close();
  }

  /* ---------- Map Studio ---------- */
  {
    const m = await open('map-studio'), p = m.page;
    const drawn = await p.evaluate(() => {
      const bad = '<img src=x onerror="window.__x=1">';
      buildings = [{ ok: true, number: '1', street: bad, units: [bad], idx: 1 }, { ok: false, number: '2', street: bad, units: [], idx: 2 }];
      renderLegend();
      return [document.querySelectorAll('#legendList img').length, (document.getElementById('legendList').textContent.match(/<img/g) || []).length];
    });
    check('Map Studio: an address in the list is only ever words', drawn, [0, 3]);
    const read = t => p.evaluate(x => dedupe(parseAddresses(x)).map(b => [b.number, b.street, b.units.join('/'), b.place || b.city]), t);
    check('Map Studio: a list with one home a line, as the Track record copies it', await read('10 Example Place, 13A\n999 East 57th Street, 4A\n999 East 57th Street, PHM\n7 Sample Square\n12 Elm St, 3, Red Bank, NJ\n12 Elm St, Rumson, NJ\n9 Palm Way, FL'),
      [['10', 'Example Place', '13A', 'New York'], ['999', 'East 57th Street', '4A/PHM', 'New York'], ['7', 'Sample Square', '', 'New York'], ['12', 'Elm St', '3', 'Red Bank, NJ'], ['12', 'Elm St', '', 'Rumson, NJ'], ['9', 'Palm Way', '', 'FL']]);
    check('...a number in words, a unit with no town, and one that reads oddly never swallow the ones after', await read('10 Example Place, PHM\nOne Example Square, 2A\n20 Example Avenue, 3B\n9 Palm Way, Unit PH 21C, FL'), [['10', 'Example Place', 'PHM', 'New York'], ['One', 'Example Square', '2A', 'New York'], ['20', 'Example Avenue', '3B', 'New York'], ['9', 'Palm Way', 'PH 21C', 'FL']]);
    check('...one building is one pin however long its city is written', await p.evaluate(() => dedupe([{ number: '1', street: 'Example St', place: 'New York, NY', unit: '' }, { number: '1', street: 'Example St', place: 'New York, NY 10022', unit: '2' }]).length), 1);
    check('...and the four-line way still reads as it did', await read('1050\nFifth Avenue\n15C\nNew York\n\n345\nEast 81st Street\n15G\nNew York, NY'), [['1050', 'Fifth Avenue', '15C', 'New York'], ['345', 'East 81st Street', '15G', 'New York, NY']]);
    await p.route('**/api.mapbox.com/search/**', r => r.abort('internetdisconnected'));
    await p.evaluate(() => { document.getElementById('token').value = 'pk.x'; window.__mapRecords = () => [{ number: '1', street: 'Example St', unit: '', city: '' }]; document.getElementById('addresses').value = 'x'; return build(); });
    check('Map Studio: no connection is said plainly', await p.textContent('#status'), 'Couldn\u2019t reach the map service. Check your connection, then try again.');
    await p.close();
  }

  /* ---------- To-do ---------- */
  {
    const ctx = await browser.newContext(), p = await ctx.newPage(), errors = [];
    p.on('pageerror', e => errors.push(e.message));
    let down = false, hold = null, n = 1;
    await p.addInitScript(() => localStorage.setItem('gvc.props.session', JSON.stringify({ access_token: 'AT', refresh_token: 'RT', expires_at: Date.now() + 3600000 })));
    await p.route('**/*.supabase.co/**', async r => {
      const u = r.request().url(), how = r.request().method(), json = b => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });
      if (u.includes('/auth/v1/user')) return json({ id: 'u1', email: 'a@example.com' });
      if (u.includes('/members')) return json([{ name: 'Matt', initials: 'M', role: 'owner' }]);
      if (!u.includes('/todos')) return json([]);
      if (hold) await hold;
      if (how !== 'GET' && down) return r.abort('internetdisconnected');
      if (how === 'GET') return json([{ id: 't1', section: 'Work', body: 'First', position: 1, done: false }]);
      return json(how === 'POST' ? [Object.assign({ id: 'n' + n++, done: false }, JSON.parse(r.request().postData()))] : []);
    });
    let release; hold = new Promise(ok => { release = ok; });
    await p.goto(BASE + '/tools/todo/'); await p.waitForTimeout(500);
    check('to-do: waiting shows the site\'s placeholder, not a word', [await p.$$eval('#sections .skel', e => e.length), await p.textContent('#status')], [1, '']);
    release(); hold = null; await p.waitForSelector('.todo-item');
    const box = '.todo-add input', items = () => p.$$eval('.todo-item .body', e => e.map(x => x.textContent)), status = () => p.textContent('#status');
    hold = new Promise(ok => { release = ok; });
    await p.fill(box, 'Second'); await p.press(box, 'Enter'); await p.keyboard.type('Thi');
    release(); hold = null; await p.waitForFunction(() => document.querySelectorAll('.todo-item').length === 2);
    await p.keyboard.type('rd');
    check('to-do: the next item typed while one saves is kept, and so is the place', [await items(), await p.inputValue(box)], [['First', 'Second'], 'Third']);
    down = true;
    await p.press(box, 'Enter'); await p.waitForFunction(() => document.getElementById('status').textContent);
    check('to-do: an item that didn\'t save stays on the page with Try again, and is said', [await items(), await p.$$eval('.todo-item.unsaved .btn', e => e.length), /^"Third" didn't save\. /.test(await status()), /failed to fetch/i.test(await status())], [['First', 'Second', 'Third'], 1, true, false]);
    await p.click('.todo-item input'); await p.waitForFunction(() => /tick/.test(document.getElementById('status').textContent));
    check('to-do: a tick that didn\'t save goes back, and the line stays', [await p.isChecked('.todo-item input'), await p.waitForTimeout(400).then(status).then(t => /tick didn't save/.test(t))], [false, true]);
    down = false;
    p.once('dialog', d => d.accept('Its first item'));
    await p.fill('#newSecInput', 'Errands'); await p.press('#newSecInput', 'Enter');
    await p.waitForFunction(() => document.querySelectorAll('.todo-sec').length === 2, null, { timeout: 3000 }).catch(() => {});
    check('to-do: Enter in the new section\'s name adds it', [await p.$$eval('.todo-sec h2', e => e.map(x => x.textContent)), await status(), errors], [['Work', 'Errands'], '', []]);
    check('to-do: a save that worked leaves the one that didn\'t', await p.$$eval('.todo-item.unsaved .body', e => e.map(x => x.textContent)), ['Third']);
    down = true; await p.click('.todo-item.unsaved .btn'); await p.waitForFunction(() => /didn't save/.test(document.getElementById('status').textContent), null, { timeout: 3000 }).catch(() => {});
    check('to-do: Try again that fails too leaves the one line, ready to try once more', await p.$$eval('.todo-item.unsaved .btn', e => e.map(b => [b.textContent, b.disabled])), [['Not saved. Try again', false]]);
    down = false;
    await p.click('.todo-item.unsaved .btn'); await p.waitForFunction(() => !document.querySelector('.todo-item.unsaved'), null, { timeout: 3000 }).catch(() => {});
    check('to-do: Try again saves it, once', (await items()).filter(t => t === 'Third').length + ' ' + await p.$$eval('.todo-item.unsaved', e => e.length), '1 0');
    await ctx.close();
  }

  await browser.close();
  console.log('\n  ' + pass + ' passed' + (failures.length ? ', ' + failures.length + ' failed' : ''));
  if (failures.length) { console.log('\n  ' + failures.join('\n\n  ') + '\n'); process.exit(1); }
  console.log();
})().catch(e => { console.error(e); process.exit(1); });
