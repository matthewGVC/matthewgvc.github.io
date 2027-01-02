/* BASE=http://localhost:8080 node scripts/test-kept-pages.js: the Overview, Listings and Errors drawn from the lists a tab keeps
   (GVC_PROPS.allListings, latestChanges). After each change a used tab must read exactly like a new one: a save, a listing hidden,
   someone else signing in, View as on and off. Supabase is stood in for; nothing real. */
'use strict';
const { chromium } = require('playwright');
const BASE = process.env.BASE || 'http://localhost:8080';
let pass = 0; const failures = [];
const check = (name, got, want) => { const g = JSON.stringify(got), w = JSON.stringify(want); if (g === w) pass++; else failures.push(name + '\n      expected ' + w.slice(0, 600) + '\n      got      ' + g.slice(0, 600)); };
const jwt = sub => 'h.' + Buffer.from(JSON.stringify({ sub })).toString('base64url') + '.s', ago = d => new Date(Date.now() - d * 864e5).toISOString();
let v = 100; const wrote = r => Object.assign(r, { xmin: String(++v) });

const listing = (n, market, agent) => wrote({ id: 'p' + n, slug: n + '-sample-st', label: n + ' Sample St', kind: 'sale', market, stage: 'Live', stage_source: 'Asana', version: 1, core: { address: n + ' Sample St', agentIds: [agent] },
  de: { status: 'Active', price: 1000000 + n }, folder_state: 'linked', drive_folder: 'x/' + n, asana_gid: 'g' + n, asana: { gid: 'g' + n, permalink: 'https://app.asana.com/0/1/' + n, status: 'Active', section: 'Active', stageFromStatus: 'Live' },
  milestones: { listedOn: { on: ago(20).slice(0, 10), planned: false } }, match: { list: [{ code: 'M7', key: 'M7:drive', text: 'Asana\'s Drive Link is empty', values: { field: 'Drive Link' }, fixAt: 'Asana', who: [], since: '2026-10-13' }], dismissed: {} }, created_at: ago(30) });
const T = { properties: Array.from({ length: 12 }, (_, i) => listing(i + 1, i % 3 ? 'NYC' : 'NJ', i % 2 ? 'katie-cook' : 'marli-silver')) };
T.changes = T.properties.map((p, i) => wrote({ id: 'c' + i, property_id: p.id, pitch_id: null, dev_project_id: null, at: ago(i + 1), field: 'price', old_value: 2000000, new_value: 1000000 + i, note: null, source: 'DE' }));
const PEOPLE = { u1: { name: 'Matt Bloomfield', initials: 'MB', role: 'owner', market: null, markets: null }, u2: { name: 'Katie Cook', initials: 'KC', role: 'team', market: 'NYC', markets: ['NYC'] } };
let hidden = () => false;

async function tab(browser, who) {
  const ctx = await browser.newContext(), page = await ctx.newPage(), asks = [], errors = [], as = { who };
  page.on('pageerror', e => errors.push(e.message));
  const json = (r, body) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  await page.route('**/rest/v1/**', r => {
    const u = new URL(r.request().url()), t = u.pathname.split('/').pop().replace(/_seen$/, ''), q = u.searchParams, me = jwt(as.who);
    if (r.request().headers().authorization !== 'Bearer ' + me) return r.fulfill({ status: 401, contentType: 'application/json', body: '{"message":"no"}' });
    if (t === 'members') return json(r, [PEOPLE[as.who]]);
    if (!T[t]) return json(r, []);
    if (r.request().method() === 'POST') { T[t].push(wrote(Object.assign({ id: 'n' + v, at: new Date().toISOString(), pitch_id: null, dev_project_id: null, old_value: null, new_value: null, note: null }, JSON.parse(r.request().postData())))); return json(r, []); }
    if (r.request().method() === 'PATCH') {
      const row = T[t].find(x => 'eq.' + x.id === q.get('id') && (!q.get('version') || 'eq.' + x.version === q.get('version'))); if (!row) return json(r, []);
      Object.assign(row, JSON.parse(r.request().postData())); if (t === 'properties') row.version++; return json(r, [wrote(row)]);
    }
    const kept = /(^|,)xmin(,|$)/.test(q.get('select') || ''); let rows = T[t].filter(x => !hidden(as.who, x.property_id || x.id));
    if (q.get('field') && q.get('field') !== 'eq.price') rows = [];
    if (/^in\./.test(q.get('id') || '')) { const ids = q.get('id').slice(4, -1).split(','); rows = rows.filter(x => ids.includes(x.id)); }
    if (/at\.desc/.test(q.get('order') || '')) rows = rows.slice().sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
    if (!kept && /at\.desc/.test(q.get('order') || '') && /limit=2000/.test(u.search)) asks.push([t, 'whole', rows.length]);
    if (kept) asks.push([t, q.get('select') === 'id,xmin' ? 'versions' : 'rows', rows.length]);
    return json(r, rows.map(x => (q.get('select') === 'id,xmin' ? { id: x.id, xmin: x.xmin } : kept ? x : Object.assign({}, x, { xmin: undefined }))));
  });
  await page.route('**/auth/v1/**', r => json(r, /\/user$/.test(new URL(r.request().url()).pathname) ? { id: as.who, email: as.who + '@example.com' } : {}));
  await page.route('http://localhost:47610/**', r => r.abort());
  await page.route('http://127.0.0.1:47610/**', r => r.abort());
  const signIn = w => { as.who = w; return page.evaluate(s => localStorage.setItem('gvc.props.session', s), JSON.stringify({ access_token: jwt(w), refresh_token: 'r', expires_at: Date.now() + 1e8 })); };
  await page.route('**/blank.html', r => r.fulfill({ status: 200, contentType: 'text/html', body: '<p>x</p>' }));
  await page.goto(BASE + '/blank.html'); await signIn(who);
  await page.evaluate(() => { try { localStorage.setItem('gvc.tour.off', '1'); } catch (e) { /* none */ } });
  const read = async path => {
    asks.length = 0; await page.goto(BASE + path, { waitUntil: 'networkidle' }); await page.waitForFunction(() => { const b = document.getElementById('board'); return b && !b.hidden && b.innerText.trim(); }, null, { timeout: 10000 });
    let last = '', same = 0; while (same < 3) { const now = await page.evaluate(() => document.getElementById('board').innerText.replace(/\s+/g, ' ')); same = now === last ? same + 1 : 0; last = now; await page.waitForTimeout(80); }
    return last;
  };
  const viewAs = k => page.evaluate(x => { if (x) sessionStorage.setItem('gvc.viewas', x); else sessionStorage.removeItem('gvc.viewas'); }, k);
  return { page, ctx, asks, errors, read, signIn, viewAs };
}

(async () => {
  const browser = await chromium.launch(), used = await tab(browser, 'u1');
  const PAGES = ['/workspace/', '/workspace/jobs/', '/workspace/match/'];
  // the used tab against a brand-new one, page by page
  const like = async (name, who, view) => {
    const f = await tab(browser, who); if (view) await f.viewAs(view);
    for (const p of PAGES) { const got = await used.read(p), want = await f.read(p); check(name + ': ' + p, got, want); }
    check(name + ': no page errors', [used.errors.splice(0), f.errors], [[], []]); await f.ctx.close();
  };
  await used.read(PAGES[0]); check('the first page reads the rows', used.asks.filter(a => a[1] === 'rows').map(a => a[0]).sort(), ['changes', 'properties']);
  for (const p of PAGES) { await used.read(p); check('then versions only: ' + p, used.asks.map(a => a[0] + ' ' + a[1]).sort(), (/match/.test(p) ? [] : ['changes versions']).concat('properties versions')); }
  await like('nothing changed', 'u1');

  const p2 = T.properties[1]; wrote(p2).core.address = '777 Renamed Ave'; p2.label = '777 Renamed Ave'; p2.de.price = 3333333; T.changes.push(wrote({ id: 'cs', property_id: 'p2', pitch_id: null, dev_project_id: null, at: new Date().toISOString(), field: 'price', old_value: 1, new_value: 3333333, note: null, source: 'DE' }));
  const listings = await used.read(PAGES[1]); check('a save shows on the next page at once', [/777 Renamed Ave/.test(listings), /\b2 Sample St/.test(listings)], [true, false]);
  await like('after a save', 'u1');

  // a save made on a page: Dismiss, on Errors; the page reads again, and the line stays dismissed on every page after
  await used.read(PAGES[2]); const line = '.mline[data-key="M7:drive"]', before = await used.page.locator(line).count(), pg = used.page;
  await pg.locator(line).first().evaluate(li => li.querySelector('[data-dismiss]').click()); await pg.locator(line).first().locator('input.reason').fill('Fine as it is'); await pg.locator(line).first().locator('[data-confirm]').click();
  await pg.waitForFunction(() => document.querySelector('#did') && !document.querySelector('#did').hidden, null, { timeout: 10000 });
  const live = () => pg.evaluate(() => Array.from(document.querySelectorAll('.mline[data-key="M7:drive"]')).filter(x => !x.closest('#dismissed')).length);
  const at = await live(); await used.read(PAGES[2]); check('Dismiss on the page: the line goes at once, and is still gone on the next page', [at, await live(), T.properties.filter(p => p.match.dismissed['M7:drive']).length], [before - 1, before - 1, 1]);
  await like('after Dismiss on the page', 'u1');

  hidden = (who, id) => id === 'p3' || (who === 'u2' && Number(id.slice(1)) > 8);
  check('a listing hidden from them is gone, no row changed', /\b3 Sample St/.test(await used.read(PAGES[1])), false);
  await like('after a listing is hidden', 'u1');

  const own = await used.read(PAGES[0]);
  for (const k of ['agent-nyc', 'marketing', 'ops-nj-fl']) { await used.viewAs(k); check('View as ' + k + ' draws something else', (await used.read(PAGES[0])) !== own, true); await like('View as ' + k, 'u1', k); }
  await used.viewAs(null); check('View as off: their own Overview again', (await used.read(PAGES[0])) === own, true); await like('View as off again', 'u1');

  await used.signIn('u2'); await like('someone else signed in on the same tab', 'u2');
  hidden = () => true; check('their access taken away: no listing is left', /Sample St|Renamed/.test(await used.read(PAGES[1])), false);
  await used.page.evaluate(() => GVC_PROPS.signOut()); check('signed out: nothing kept', await used.page.evaluate(() => Object.keys(sessionStorage).filter(k => /^gvc\.kept/.test(k)).length), 0);
  await browser.close();
  console.log(pass + ' passed, ' + failures.length + ' failed'); failures.forEach(f => console.log('FAIL ' + f)); process.exit(failures.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
