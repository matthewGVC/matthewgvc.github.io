/* ============================================================
   Browser tests for the Showsheet in job mode (Slice 4, Tasks 6 and 8):
   /tools/showsheet/?listing=<slug> opens filled from the job, with its
   photos and floorplan read from Drive, and saves back through save_job and
   save_piece_of; Make PDF adds a piece request for the helper (0017) and
   buildPayload() is what the helper's page would print. Supabase, Drive and
   the helper are mocked by request interception (made-up rows and names).

     BASE=http://localhost:8096 node scripts/test-sheet-page.js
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

const rec = (value, source, by) => ({ value, source: source || 'DE', bySource: by || { [source || 'DE']: value } });
function rowsFor(over) {
  over = over || {};
  const T = {
    properties: [
      { id: 'p1', slug: '100-example-st-4a', label: 'x', kind: 'sale', market: 'NYC', stage: 'Live', version: 7, de_listing_id: 'L-9001',
        core: { address: '100 Example St', unit: '4A', neighborhood: 'Testville', propertyType: 'Condo', price: 4500000, beds: 3, baths: 2,
          commonCharges: 2100, taxesMonthly: 1900, agentIds: ['john-gasdaska'],
          buildingFeatures: ['Pre-war', 'Full-time doorman'], interiorFeatures: ['South exposure', 'Wood floors'],
          facts: {
            price: rec(4500000, 'DE'), beds: rec(3, 'DE'), baths: rec(2, 'DE'),
            commonCharges: rec(2200, 'Matt', { DE: 2100, Matt: 2200 }), taxesMonthly: rec(1900, 'DE'),
            buildingFeatures: rec(['Pre-war', 'Full-time doorman'], 'DE'), interiorFeatures: rec(['South exposure', 'Wood floors'], 'DE')
          } },
        de: { listingUrl: 'https://www.elliman.com/new-york-city/100-example-st/4a/9001' },
        drive_folder: 'GVC - New York/Building Information/100 Example St/4A', folder_state: 'linked',
        photo_hero: null, photo_order: [] },
      /* a listing only the library holds (form entries, no Elliman or Asana value): its price, beds and baths stay editable (decision 42) */
      { id: 'p2', slug: '5-library-ln', label: 'y', kind: 'sale', market: 'NYC', stage: 'Prep', version: 3,
        core: { address: '5 Library Ln', unit: '2B', neighborhood: 'Testville', propertyType: 'Condo', price: 1200000, beds: 2, baths: 1, agentIds: ['john-gasdaska'],
          facts: { price: rec(1200000, 'form'), beds: rec(2, 'form'), baths: rec(1, 'form') } },
        folder_state: 'unlinked', photo_hero: null, photo_order: [] },
      { id: 'p9', slug: 'evil', label: 'e', kind: 'sale', market: 'FL', stage: 'Prep', version: 1,
        core: { address: '<img src=x onerror="window.__xss=1">', unit: '"><b>', propertyType: 'Condo',
          facts: { headline: rec('<script>window.__xss=3</script>', 'Matt') } }, folder_state: 'unlinked' }
    ],
    documents: over.documents || [],
    floorplans: []
  };
  return T;
}

const FAKE_DRIVE = `(function () {
  var cfg = window.__FAKE_DRIVE || {};
  var PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='), function (c) { return c.charCodeAt(0); });
  function f(name, day) { return cfg.clock ? { name: name, kind: 'file', size: 1000, modified: '2026-12-' + day + 'T10:00:00.000Z', clock: cfg.clock } : { name: name, kind: 'file', size: 1000, modified: '2026-10-' + day + 'T10:00:00.000Z' }; }
  function d(name, children) { return { name: name, kind: 'directory', children: children }; }
  var plans = cfg.pdfOnly ? [d('v2', [f('Plan v2.pdf', '09'), f('Plan v2.ai', '09')])]
    : cfg.plans === 'standard' ? [d('v2', [f('x v2.jpg', '09')]), d('Unbranded', [f('x v3.svg', '20'), f('x v3.png', '20')]),
        d('Branded', [f('x v3.svg', '20')]), d('Design', [f('cubicasa v9.png', '21')])]
    : cfg.plans === 'old' ? [d('v2', [f('x v2.jpg', '09')])]
    : cfg.plans === 'design' ? [d('Design', [f('cubicasa.png', '21'), f('plan.json', '21')])]
    : [d('v1', [f('Plan v1.jpg', '04')]), d('v2', [f('Plan v2.jpg', '09'), f('Plan v2 unbranded.png', '09')])];
  // an SVG plan arrives with no type, as a file from disk may: the reader must still draw it
  var SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 810 630" width="810" height="630"><rect width="810" height="630" fill="#fff"/><path d="M100 100H700V530H100Z" fill="none" stroke="#0a2240" stroke-width="6"/></svg>';
  var tree = d('4A', [
    f('Exclusive - Jane Client.pdf', '02'),
    d('Marketing', [d('Showsheet', [f('Showsheet - 100 Example St 4A - 2026-10-12.pdf', '12')])]),
    d('Floorplan', plans),
    d('Photos', [d('Edited', [f(cfg.staged ? '01 Virtually Staged.jpg' : '01.jpg', '08'), f('02.jpg', '08'), f('03.jpg', '08'), f('Signed contract Jane Client.jpg', '08')])])
  ]);
  var log = window.__driveLog = { tree: 0, read: [] };
  window.GVC_DRIVE = {
    supported: function () { return true; },
    state: function () { return cfg.stateThrows ? Promise.reject(new Error('Drive went away.')) : Promise.resolve(cfg.state || 'connected'); },
    connect: function () { cfg.state = 'connected'; return Promise.resolve(['GVC - New York']); },
    reconnect: function () { cfg.state = 'connected'; return Promise.resolve(true); },
    list: function () { return Promise.resolve([]); },
    tree: function () { log.tree++; return cfg.slowTree ? new Promise(function () {}) : Promise.resolve(JSON.parse(JSON.stringify(tree))); },
    listJob: function () { return Promise.resolve([]); },
    readJobFile: function (folder, path) {
      log.read.push(path);
      if (path === cfg.slow) return new Promise(function () {});
      var svg = /\.svg$/i.test(path);
      return new Promise(function (res) { setTimeout(function () { res(new File([svg ? SVG : PNG], path.split('/').pop(), { type: svg ? '' : 'image/png' })); }, 30); });
    }
  };
})();`;

async function open(browser, opts) {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  const page = await ctx.newPage();
  const errors = [], saves = [], pieces = [], helper = [], asks = [];
  // dialogs: none is expected any more (the print confirm went with print recording); any seen is kept
  const dialog = { answer: 'accept', seen: [] };
  page.on('pageerror', e => errors.push(e.message));
  page.on('dialog', d => { dialog.seen.push(d.message()); if (dialog.answer === 'dismiss') d.dismiss(); else d.accept(); });
  await page.addInitScript(() => localStorage.setItem('gvc.props.session', JSON.stringify({ access_token: 't', refresh_token: 'r', expires_at: Date.now() + 1e8 })));
  await page.addInitScript(() => localStorage.setItem('gvc.helper.pair', 'PAIR'));
  await page.addInitScript(cfg => { window.__FAKE_DRIVE = cfg; window.__pieceTimeoutMs = cfg.timeoutMs || 300; window.__pieceRetryMs = 30; window.__piecePollMs = 60; window.print = () => { window.__printed = (window.__printed || 0) + 1; }; }, opts.drive || {});
  await page.route('**/assets/js/drive.js', r => r.fulfill({ status: 200, contentType: 'application/javascript', body: FAKE_DRIVE }));
  const T = opts.rows || rowsFor(opts);
  T.piece_requests = T.piece_requests || [];
  await page.route('**/rest/v1/**', r => {
    const u = new URL(r.request().url()), table = u.pathname.split('/').pop().replace(/_seen$/, ''), m = r.request().method();
    const json = (status, body) => r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (table === 'members') return json(200, opts.members || [{ name: 'Matt Bloomfield', initials: 'MB', role: 'owner' }]);
    if (table === 'piece_requests' && m === 'POST') {
      const body = JSON.parse(r.request().postData() || '{}');
      asks.push(body);
      const row = Object.assign({ id: 'req' + asks.length, status: 'waiting', asked_at: new Date().toISOString(), asked_name: 'Matt Bloomfield' }, body);
      T.piece_requests.unshift(row);
      return json(201, [row]);
    }
    if (table === 'save_job') {
      const body = JSON.parse(r.request().postData() || '{}');
      saves.push(body);
      if (opts.conflict) { T.properties.find(x => x.id === body.p_id).version += 1; return json(400, { code: 'P0001', message: 'conflict' }); }
      const row = T.properties.find(x => x.id === body.p_id);
      Object.assign(row, body.p_set, { version: row.version + 1 });
      return json(200, row);
    }
    if (table === 'save_piece_of') {
      const body = JSON.parse(r.request().postData() || '{}');
      pieces.push(body);
      if (opts.pieceFails && pieces.length <= opts.pieceFails) return json(500, { message: 'boom' });
      const doc = Object.assign({ property_id: body.p_id, tool: body.p_tool, version: (body.p_version || 0) + 1, state: body.p_state, outputs: [] },
        body.p_built_from ? { built_from: body.p_built_from, output: body.p_output } : {});
      T.documents = [doc];
      return json(200, doc);
    }
    if (m !== 'GET') return json(201, []);
    const eqs = [...u.searchParams].filter(([, v]) => /^eq\./.test(v)).map(([k, v]) => [k, v.slice(3)]);
    const hit = row => eqs.every(([k, v]) => String(row[k]) === v);
    json(200, (T[table] || []).filter(hit));
  });
  await page.route('**/auth/v1/user', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'u1', email: 'matt@example.com' }) }));
  await page.route('http://localhost:47610/**', r => {
    if (opts.helperDown) return r.abort();
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    const body = JSON.parse(r.request().postData() || '{}'), where = new URL(r.request().url()).pathname;
    helper.push({ path: where, body, pair: r.request().headers()['x-gvc-pair'] });
    const send = (x, status) => r.fulfill({ status: status || 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(x) });
    if (where === '/health') return send({ ok: true, version: 't', paired: true });
    if (where === '/pieces/run') return send({ ok: true });
    send({ ok: false, error: 'The helper has no ' + where + '.' }, 404);
  });
  await page.goto(BASE + (opts.path || '/tools/showsheet/?listing=100-example-st-4a'), { waitUntil: 'networkidle' });
  await page.waitForFunction(() => window.GVC_SHEETMODE && window.GVC_SHEETMODE.ready, null, { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(400);
  return { page, errors, saves, pieces, helper, asks, ctx, T, dialog, printed: () => page.evaluate(() => window.__printed || 0) };
}
const payload = t => t.page.evaluate(() => window.GVC_SHEETMODE.buildPayload());
const text = (page, sel) => page.$eval(sel, e => e.textContent.replace(/\s+/g, ' ').trim()).catch(() => null);
const st = page => page.evaluate(() => window.__test.state);
const typeIn = async (page, field, value) => {
  await page.$eval('[data-field="' + field + '"]', e => { const d = e.closest('details'); if (d) d.open = true; });
  await page.fill('[data-field="' + field + '"]', value);
  await page.waitForTimeout(250);
};

/* Parts: scripts/run-tests.js runs this file as SHARDS copies at once (SHARD=1/n ... n/n), each running the
   sections PART_OF gives it; with no SHARD every section runs, in order. A new section takes the next
   number and a shard in PART_OF. PART_TIMES=1 prints each section's seconds, to rebalance the shards. */
const SHARDS = 2;
const PART_OF = [1, 2, 1, 2, 1, 2, 2];
const SHARD = /^(\d+)\/(\d+)$/.exec(process.env.SHARD || '');
let partAt = 0, partNow = -1;
function part(n) {
  if (process.env.PART_TIMES && partNow >= 0) console.log('  part ' + partNow + ': ' + ((Date.now() - partAt) / 1000).toFixed(1) + 's');
  partAt = Date.now(); partNow = n;
  if (PART_OF[n] === undefined) throw new Error('section ' + n + ' has no shard in PART_OF');
  return !SHARD || PART_OF[n] === +SHARD[1];
}

(async () => {
  const browser = await chromium.launch();
  let t, p, s;

  let savedLists;   // set in one section, read in later ones
  const savePdf = async t => { await t.page.click('#btnSavePdf'); await t.page.waitForTimeout(600); };
  /* ---------- opening a job's sheet (Task 6) ---------- */
  if (part(0)) {
  t = await open(browser, {});
  p = t.page;
  if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT });
  check('job mode: no page errors', t.errors, []);
  check('job mode: the bar names the job', (await text(p, '#jobBar')).includes('Showsheet for 100 Example St · 4A'), true);
  check('job mode: link back to the job page', await p.$eval('#jobBar a[data-back]', a => a.getAttribute('href')), '../../workspace/job/?listing=100-example-st-4a');
  check('job mode: no property bar', await p.$eval('#propBar', e => e.children.length), 0);
  s = await st(p);
  check('job mode: facts on the sheet', [s.address, s.unit, s.price, s.commonCharges, s.ownership, s.market, s.listingUrl, s.agentIds],
    ['100 Example Street', '4A', '$4,500,000', '$2,200', 'condo', 'nyc', 'https://www.elliman.com/new-york-city/100-example-st/4a/9001', ['john-gasdaska']]);
  check('job mode: lists through the reader rules', [s.building.service, s.residence.exposures], ['Full-time doorman', 'South exposure']);
  check('job mode: badges', [await text(p, '[data-jf="price"] .chip'), await text(p, '[data-jf="commonCharges"] .chip')], ['Elliman', 'Team']);
  check('job mode: Matt vs DE warning', (await text(p, '[data-jf="commonCharges"] .jfw')) || '', 'Elliman says $2,100');
  check('job mode: photos from Drive, by name', s.photos.map(x => x.path), ['Photos/Edited/01.jpg', 'Photos/Edited/02.jpg', 'Photos/Edited/03.jpg']);
  check('job mode: front and back', [s.photos[s.heroIndex].path, s.photos[s.secondaryIndex].path], ['Photos/Edited/01.jpg', 'Photos/Edited/02.jpg']);
  check('job mode: photo files are inline images', /^data:image\//.test(s.photos[0].src), true);
  check('job mode: paperwork never read or shown', [(await p.evaluate(() => window.__driveLog.read)).some(x => /Jane Client/.test(x)), (await p.content()).includes('Jane Client')], [false, false]);
  check('job mode: newest branded floorplan', await p.evaluate(() => window.GVC_SHEETMODE.floorplan), { version: 2, render: 'branded', path: 'Floorplan/v2/Plan v2.jpg', modified: '2026-10-09T10:00:00.000Z' });
  check('job mode: the plan is on the sheet', /^data:image\//.test(s.floorplan || ''), true);
  check('job mode: address is read-only', await p.$eval('[data-field="address"]', e => e.readOnly), true);
  check('job mode: agents are the job\'s', (await text(p, '#agentPick')).includes('Change agents on the job page'), true);
  check('job mode: a file there but no record', (await text(p, '#jobBar')).includes('Saved by hand, so the workspace can\'t tell if it\'s still current. Check its facts before you send it.'), true);

  // a fact typed on the sheet saves to the job (S4), with the typo tick
  // decision 42: the facts Elliman holds are the job's: disabled, each with where to change it
  check('job mode: price, beds and baths are locked, each with its line', await p.evaluate(() => ['price', 'beds', 'baths'].map(k => {
    const i = document.querySelector('[data-field="' + k + '"]'), l = i.closest('.field').querySelector('[data-fact-lock]');
    return [i.disabled, l ? l.textContent : null];
  })), [[true, 'Price comes from Elliman. Change it there first; the sheet shows the job\'s value.'], [true, 'Beds comes from Elliman. Change it there first; the sheet shows the job\'s value.'],
    [true, 'Baths comes from Elliman. Change it there first; the sheet shows the job\'s value.']]);
  check('job mode: the facts block says where, per fact; the other facts stay editable', [await text(p, '[data-lock-line="price"]'), await p.evaluate(() => ['commonCharges', 'taxesMonthly'].map(k => document.querySelector('[data-field="' + k + '"]').disabled))],
    ['Read only here: change it in Elliman first.', [false, false]]);
  await typeIn(p, 'commonCharges', '$2,300');
  check('fact edit: says it saves to the job', (await text(p, '[data-jf="commonCharges"]')).includes('yours, saves to the job'), true);
  await p.click('#btnSaveSheet');
  await p.waitForTimeout(600);
  check('Save sheet: one save_job', t.saves.length, 1);
  check('Save sheet: the common charges change', (t.saves[0] || {}).p_changes, [{ field: 'commonCharges', old_value: 2200, new_value: 2300, note: 'on the Showsheet', no_rebuild: false }]);
  check('Save sheet: as Matt\'s value', [(t.saves[0] || {}).p_version, ((t.saves[0] || {}).p_set || {}).core.facts.commonCharges.source], [7, 'Matt']);
  check('Save sheet: then one draft save_piece', [t.pieces.length, (t.pieces[0] || {}).p_built_from, (t.pieces[0] || {}).p_output, (t.pieces[0] || {}).p_version], [1, null, null, null]);
  check('Save sheet: no image data stored, paths kept', [JSON.stringify((t.pieces[0] || {}).p_state).includes('data:'), ((t.pieces[0] || {}).p_state.photos || []).map(x => x.path)],
    [false, ['Photos/Edited/01.jpg', 'Photos/Edited/02.jpg', 'Photos/Edited/03.jpg']]);
  check('Save sheet: the plan record kept', ((t.pieces[0] || {}).p_state || {}).floorplanFrom, { version: 2, render: 'branded', path: 'Floorplan/v2/Plan v2.jpg', modified: '2026-10-09T10:00:00.000Z' });
  check('Save sheet: said so', (await text(p, '#jobMsg')).includes('Saved'), true);
  savedLists = (((t.pieces[0] || {}).p_state) || {}).listsFrom || null;
  check('Save sheet: keeps the lists its wording came from', Object.keys(savedLists || {}).sort(), ['buildingFeatures', 'interiorFeatures']);
  await typeIn(p, 'taxesMonthly', '$2,000');
  await p.check('[data-typo="taxesMonthly"]');
  await p.click('#btnSaveSheet');
  await p.waitForTimeout(600);
  check('Only a typo', ((t.saves[1] || {}).p_changes || []).map(c => [c.field, c.no_rebuild]), [['taxesMonthly', true]]);
  check('second draft uses the saved version', (t.pieces[1] || {}).p_version, 1);
  check('job mode: no page errors after saves', t.errors, []);
  await t.ctx.close();

  // a listing only the library holds: its price, beds and baths are editable and save as form entries, never Matt's
  t = await open(browser, { path: '/tools/showsheet/?listing=5-library-ln' });
  check('library-only: price, beds and baths are editable, no lock line', await t.page.evaluate(() => [['price', 'beds', 'baths'].map(k => document.querySelector('[data-field="' + k + '"]').disabled), !!document.querySelector('[data-fact-lock]')]), [[false, false, false], false]);
  await typeIn(t.page, 'price', '$1.3M');
  await typeIn(t.page, 'beds', '3');
  await t.page.click('#btnSaveSheet');
  await t.page.waitForTimeout(600);
  const lsv = t.saves[0] || {};
  check('library-only: price and beds save to the job as form entries', [(lsv.p_changes || []).map(c => [c.field, c.new_value]), lsv.p_set && [lsv.p_set.core.price, lsv.p_set.core.facts.price.source, lsv.p_set.core.facts.beds.source, 'Matt' in lsv.p_set.core.facts.price.bySource]],
    [[['price', 1300000], ['beds', 3]], [1300000, 'form', 'form', false]]);
  await t.ctx.close();
  // decision 43: admin and ops see the facts locked, never save them from the sheet; marketing and team ask
  for (const role of ['admin', 'ops', 'marketing', 'team']) {
    t = await open(browser, { members: [{ name: 'X', initials: 'X', role }] });
    const adm = role === 'admin' || role === 'ops';
    check('roles: ' + role + ' — the facts are locked with the right line, no Save sheet', [await text(t.page, '[data-facts-locked]'), !!(await t.page.$('#btnSaveSheet')), await t.page.evaluate(() => window.GVC_SHEETMODE.canFacts)],
      [(adm ? 'Change facts on the job page.' : 'Ask Jonathan or your ops manager to change these.') + ' Lists come from the job page.', false, adm]);
    check('roles: ' + role + ' — no Make PDF and no Ask Matt (making is Matt\'s alone)', [!!(await t.page.$('#btnSavePdf')), /Make PDF|Ask Matt/.test(await text(t.page, '#jobBar'))], [false, false]);
    check('roles: ' + role + ' never calls save_job from the sheet', [await t.page.evaluate(() => window.GVC_SHEETMODE.saveSheet()), t.saves.length], [false, 0]);
    await t.ctx.close();
  }

  // a weird value is refused with a sentence, nothing saved
  t = await open(browser, {});
  await typeIn(t.page, 'commonCharges', 'Call for price');
  await t.page.click('#btnSaveSheet');
  await t.page.waitForTimeout(400);
  check('weird figure refused', [await text(t.page, '#jobMsg'), t.saves.length, t.pieces.length], ['Type a number, like 2250000 or $2.25M.', 0, 0]);
  await t.ctx.close();

  // conflict: the job reloads, the sheet keeps its typing
  t = await open(browser, { conflict: true });
  await typeIn(t.page, 'commonCharges', '2100');
  await t.page.click('#btnSaveSheet');
  await t.page.waitForTimeout(600);
  check('conflict: sentence, nothing else saved, typing kept', [await text(t.page, '#jobMsg'), t.pieces.length, (await st(t.page)).commonCharges],
    ['This job changed a moment ago. Reloaded; try again.', 0, '2100']);
  check('conflict: the job was reloaded', await t.page.evaluate(() => window.GVC_SHEETMODE.row.version), 8);
  await t.ctx.close();
  }

  /* ---------- Drive's states on the sheet ---------- */
  if (part(1)) {
  // a photo Drive hasn't downloaded
  t = await open(browser, { drive: { slow: 'Photos/Edited/01.jpg' } });
  await t.page.waitForTimeout(500);
  check('photo times out: said on the panel', (await text(t.page, '#jobPhotoMsg')).includes('Drive hasn\'t downloaded this yet: 01.jpg'), true);
  check('photo times out: facts still filled', (await st(t.page)).price, '$4,500,000');
  await t.ctx.close();

  // Drive not connected here
  t = await open(browser, { drive: { state: 'needs-click' }, helperDown: true });
  check('no Drive: says so with Reconnect', [(await text(t.page, '#jobPhotoMsg')).includes('Drive isn\'t connected in this browser, so its photos can\'t show here'), await text(t.page, '#jobReconnect')], [true, 'Reconnect Drive']);
  check('no Drive: facts filled', (await st(t.page)).price, '$4,500,000');
  await t.page.click('#jobReconnect');
  await t.page.waitForTimeout(800);
  check('Reconnect brings the photos in', (await st(t.page)).photos.length, 3);
  await t.ctx.close();

  // no Drive in this browser at all, no helper here: Connect Drive (the Google sign-in), not Reconnect
  t = await open(browser, { drive: { state: 'not-connected' }, helperDown: true });
  check('not connected: Connect Drive, not Reconnect', await text(t.page, '#jobReconnect'), 'Connect Drive');
  check('not connected: Make PDF still on (the helper reads Drive itself)', [await t.page.$eval('#btnSavePdf', e => e.disabled), await t.page.$('#jobPdfWhy')], [false, null]);
  await t.page.click('#jobReconnect');
  await t.page.waitForTimeout(800);
  check('Connect Drive brings the photos in', (await st(t.page)).photos.length, 3);
  await t.ctx.close();

  // a floorplan folder with only PDF / Illustrator files (S8)
  t = await open(browser, { drive: { pdfOnly: true } });
  check('PDF-only floorplan: says what to do', (await text(t.page, '#jobPlanMsg')), 'No floorplan image in Floorplan\\v2\\ (only PDF). Export a JPG there, or drop one here for this sheet.');
  check('PDF-only floorplan: drop zone shown', await t.page.$eval('#fpDrop', e => getComputedStyle(e).display !== 'none' && !e.closest('[hidden]')), true);
  await t.ctx.close();

  // a plan dropped by hand is recorded as dropped
  t = await open(browser, { drive: { pdfOnly: true } });
  await t.page.evaluate(async () => {
    const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='), c => c.charCodeAt(0));
    await window.__sheet.setFloorplanFile(new File([png], 'mine.png', { type: 'image/png' }));
  });
  await t.page.waitForTimeout(300);
  await t.page.click('#btnSaveSheet');
  await t.page.waitForTimeout(600);
  check('dropped plan: recorded as dropped', ((t.pieces[0] || {}).p_state || {}).floorplanFrom, { dropped: true });
  await t.ctx.close();

  // Save sheet with Drive not connected keeps the crops saved earlier (review I1)
  const CROPS = { property_id: 'p1', tool: 'showsheet', version: 3, state: { photos: [{ path: 'Photos/Edited/01.jpg', fx: 20, fy: 70, name: '01.jpg' }, { path: 'Photos/Edited/02.jpg', fx: 40, fy: 10, name: '02.jpg' }], heroIndex: 0, secondaryIndex: 1 } };
  t = await open(browser, { documents: [CROPS], drive: { state: 'needs-click' }, helperDown: true });
  await t.page.click('#btnSaveSheet');
  await t.page.waitForTimeout(600);
  check('no Drive: Save sheet keeps the saved crops', (((t.pieces[0] || {}).p_state || {}).photos || []).map(x => [x.path, x.fx, x.fy]),
    [['Photos/Edited/01.jpg', 20, 70], ['Photos/Edited/02.jpg', 40, 10]]);
  await t.ctx.close();
  t = await open(browser, { documents: [CROPS], drive: { slow: 'Photos/Edited/02.jpg' } });
  await t.page.waitForTimeout(500);
  await t.page.click('#btnSaveSheet');
  await t.page.waitForTimeout(600);
  check('a photo not downloaded: its crop kept too', (((t.pieces[0] || {}).p_state || {}).photos || []).filter(x => x.path === 'Photos/Edited/02.jpg').map(x => [x.fx, x.fy]), [[40, 10]]);
  await t.ctx.close();

  // Drive failing after the job loaded leaves the bar alone (review I2)
  t = await open(browser, { drive: { stateThrows: true }, helperDown: true });
  check('Drive throws: bar and Save stay', [(await text(t.page, '#jobBar')).includes('Showsheet for 100 Example St'), !!(await t.page.$('#btnSaveSheet'))], [true, true]);
  check('Drive throws: said on the panel', (await text(t.page, '#jobPhotoMsg')).includes('Drive went away.'), true);
  await t.ctx.close();

  // the standalone Showsheet never loads job mode
  t = await open(browser, { path: '/tools/showsheet/' });
  check('standalone: no job mode', [await t.page.evaluate(() => typeof window.GVC_SHEETMODE), await t.page.$eval('#jobBar', e => e.hidden)], ['undefined', true]);
  await t.ctx.close();
  }

  /* ---------- Make PDF: the helper makes it (0017; was Save PDF to Drive, Task 8) ---------- */
  if (part(2)) {
  t = await open(browser, {});
  p = t.page;
  await typeIn(p, 'commonCharges', '2400');
  const pc = await payload(t);
  check('PDF: what the helper\'s page prints has exactly the two photos, inline', [pc.why, (pc.state.photos || []).length, (pc.state.photos || []).every(x => /^data:image\//.test(x.src)), pc.state.heroIndex, pc.state.secondaryIndex, pc.paper],
    [undefined, 2, true, 0, 1, 'a5']);
  check('PDF: the plan travels inline', /^data:image\//.test(pc.state.floorplan || ''), true);
  check('PDF: built_from: the photos and plan it prints, made by the helper', [(pc.builtFrom.photos.front || {}).path, (pc.builtFrom.photos.back || {}).path, (pc.builtFrom.floorplan || {}).path, pc.builtFrom.via, pc.builtFrom.v],
    ['Photos/Edited/01.jpg', 'Photos/Edited/02.jpg', 'Floorplan/v2/Plan v2.jpg', 'helper', 1]);
  check('PDF: what is kept has no pictures', JSON.stringify(pc.storable).includes('data:'), false);
  await savePdf(t);
  check('PDF: the fact edit saved first, then the sheet', [t.saves.length, ((t.saves[0] || {}).p_changes || []).map(c => c.field), t.pieces.length, (t.pieces[0] || {}).p_built_from, (t.pieces[0] || {}).p_table],
    [1, ['commonCharges'], 1, null, 'properties']);
  check('PDF: then one request for the helper, which is told to start; never a PDF from here', [t.asks.map(a => [a.tool, a.property_id]), t.helper.filter(h => h.path === '/pieces/run').length, t.helper.filter(h => h.path === '/piece').length, await t.printed()],
    [[['showsheet', 'p1']], 1, 0, 0]);
  check('PDF: the bar follows it', (await text(p, '#jobBar')).includes('Waiting for Matt\'s computer'), true);
  // the helper finishes
  Object.assign(t.T.documents[0], { built_from: pc.builtFrom, version: 2,
    output: { name: 'Showsheet - 100 Example St 4A - 2026-10-22.pdf', path: 'Marketing/Showsheet/Showsheet - 100 Example St 4A - 2026-10-22.pdf', url: 'https://drive.google.com/file/d/NEW/view', via: 'helper', paper: 'a5', madeAt: new Date().toISOString() } });
  Object.assign(t.T.piece_requests[0], { status: 'done', result: { name: 'Showsheet - 100 Example St 4A - 2026-10-22.pdf' } });
  await p.waitForTimeout(500);
  check('PDF: the bar says made today, with Open and Copy Drive link', [(await text(p, '#jobBar')).includes('Made today'), await p.$eval('#jobBar a[data-open]', a => a.href).catch(() => null), !!(await p.$('#jobBar [data-copy]')),
    (await text(p, '#jobMsg')).startsWith('Made: the PDF is in the ')], [true, 'https://drive.google.com/file/d/NEW/view', true, true]);
  check('PDF: no page errors', t.errors, []);
  await t.ctx.close();

  // conflict before the request: nothing asked, the typing kept
  t = await open(browser, { conflict: true });
  await typeIn(t.page, 'commonCharges', '2100');
  await savePdf(t);
  check('conflict before the PDF', [t.asks.length, t.pieces.length, await text(t.page, '#jobMsg'), (await st(t.page)).commonCharges],
    [0, 0, 'This job changed a moment ago. Reloaded; try again.', '2100']);
  await t.ctx.close();

  // the helper isn't on this computer: the request waits for it; no print, nothing marked made
  t = await open(browser, { helperDown: true });
  await savePdf(t);
  check('helper away: never printed, never marked made', [await t.printed(), t.pieces.filter(x => x.p_output).length, t.asks.length], [0, 0, 1]);
  check('helper away: the bar says it waits for the helper', (await text(t.page, '#jobBar')).includes('Waiting for Matt\'s computer'), true);
  check('helper away: no print, so no "did the print finish" question', t.dialog.seen, []);
  await t.ctx.close();
  // a teammate with a PDF in Drive gets it from the bar
  const withPdf = rowsFor({ documents: [{ property_id: 'p1', tool: 'showsheet', version: 2, state: {}, output: { name: 's.pdf', url: 'https://drive.google.com/file/d/S1/view', via: 'helper', madeAt: '2026-10-22T10:00:00Z' } }] });
  t = await open(browser, { rows: withPdf, members: [{ name: 'Katie Cook', initials: 'KC', role: 'team' }] });
  check('team: Get PDF is the file in Drive', await t.page.$eval('#jobBar a[data-get]', a => a.href).catch(() => null), 'https://drive.google.com/file/d/S1/view');
  await t.ctx.close();

  // made before the listing's fresh folder began (D166): no Get PDF for a teammate or an ops manager, no Open for the owner
  for (const [role, sel] of [['team', '[data-get]'], ['ops', '[data-get]'], ['owner', '[data-open]']]) for (const [at, want] of [['2026-12-01T00:00:00Z', false], ['2026-12-20T00:00:00Z', true]]) {
    const R = rowsFor({ documents: [{ property_id: 'p1', tool: 'showsheet', version: 2, state: {}, output: { name: 's.pdf', url: 'https://drive.google.com/file/d/S1/view', via: 'helper', madeAt: at } }] }), j = R.properties.find(x => x.id === 'p1');
    j.drive_folder += '/2026 listing'; j.scan = Object.assign({}, j.scan, { fresh: { since: '2026-12-10T15:00:00Z', own: true } });
    t = await open(browser, { rows: R, members: [{ name: 'Some One', initials: 'SO', role, market: 'NYC' }] });
    check('fresh folder, ' + role + ': a PDF made ' + (want ? 'since is' : 'before is not') + ' offered', (await t.page.$('#jobBar a' + sel)) !== null, want);
    await t.ctx.close();
  }

  // the helper couldn't: its sentence on the bar
  t = await open(browser, { rows: Object.assign(rowsFor({}), { piece_requests: [{ id: 'f1', property_id: 'p1', tool: 'showsheet', status: 'failed', asked_at: '2026-10-22T10:00:00Z', message: 'The job\'s Drive folder isn\'t on this computer.' }] }) });
  check('helper refusal: shown on the bar', (await text(t.page, '#jobBar')).includes('Matt\'s computer couldn\'t make it: The job\'s Drive folder isn\'t on this computer.'), true);
  await t.ctx.close();

  // a printed photo Drive hasn't downloaded: the helper's page would refuse it with the name
  t = await open(browser, { drive: { slow: 'Photos/Edited/01.jpg' } });
  check('photo not downloaded: the helper\'s page refuses, naming it', /Drive hasn't downloaded 01\.jpg/.test((await payload(t)).why || ''), true);
  await t.ctx.close();
  // a photo the sheet doesn't print never stops it
  t = await open(browser, { drive: { slow: 'Photos/Edited/03.jpg' } });
  check('an unprinted photo not downloaded: still made', (await payload(t)).why, undefined);
  await t.ctx.close();
  }

  /* ---------- Make PDF while Drive reads, no folder, Print, roles ---------- */
  if (part(3)) {
  // Drive still reading the folder: nothing saved yet
  t = await open(browser, { drive: { slowTree: true, timeoutMs: 60000 } });
  check('Drive still reading the folder: Make PDF greyed, the reason beside it', [await t.page.$eval('#btnSavePdf', b => b.disabled), (await text(t.page, '#jobPdfWhy')).includes('still reading')], [true, true]);
  await t.page.evaluate(() => window.GVC_SHEETMODE.savePdf());   // pressed anyway (keyboard, a stale click): refused
  await t.page.waitForTimeout(300);
  check('Drive still reading the folder: refused', [t.asks.length, t.pieces.length, (await text(t.page, '#jobMsg')).includes('still reading')], [0, 0, true]);
  await t.ctx.close();
  // the folder couldn't be read here: the helper reads it itself, so Make PDF still asks
  t = await open(browser, { drive: { slowTree: true } });
  await savePdf(t);
  check('the folder not read here: still asked', [t.asks.length, /Drive didn't answer in time/.test(await text(t.page, '#jobPhotoMsg'))], [1, true]);
  await t.ctx.close();

  // the job changed elsewhere since the sheet opened: the helper lays the job as it is then, so it goes ahead (audit)
  t = await open(browser, {});
  Object.assign(t.T.properties[0].core, { price: 3900000 });
  t.T.properties[0].core.facts.price = rec(3900000, 'Matt');
  t.T.properties[0].version = 9;
  await savePdf(t);
  check('the job changed elsewhere: still asked, nothing refused', [t.asks.length, t.pieces.length], [1, 1]);
  await t.ctx.close();

  // no Drive folder linked: Make PDF greyed out with the reason
  const unlinked = rowsFor({}); delete unlinked.properties[0].drive_folder;
  t = await open(browser, { rows: unlinked });
  check('no folder: Make PDF off, with the reason beside it', [await t.page.$eval('#btnSavePdf', b => b.disabled), (await text(t.page, '#jobPdfWhy')).includes('Link the job\'s Drive folder on the job page first')], [true, true]);
  await t.ctx.close();
  // ready: no reason shown
  t = await open(browser, {});
  check('ready: Make PDF on, no reason', [await t.page.$eval('#btnSavePdf', b => b.disabled), await t.page.$('#jobPdfWhy')], [false, null]);
  check('ready: the button says Make PDF', await text(t.page, '#btnSavePdf'), 'Make PDF');
  // Print is a plain print: no question, nothing recorded, nothing asked of the helper
  await t.page.click('#btnPrint');
  await t.page.waitForTimeout(400);
  check('Print: never asks "did it finish"', t.dialog.seen, []);
  check('Print: nothing recorded, nothing asked', [t.pieces.length, t.asks.length], [0, 0]);
  await t.ctx.close();

  // the team's shared account: making pieces is Matt's alone, so no Make PDF and no Save sheet
  t = await open(browser, { members: [{ name: 'Team (shared)', initials: 'GVC', role: 'shared' }] });
  check('shared: no Make PDF, no Save sheet (making is Matt\'s alone)', [await t.page.$('#btnSavePdf'), await t.page.$('#btnSaveSheet')], [null, null]);
  await t.ctx.close();

  // team role: read-only
  t = await open(browser, { members: [{ name: 'Katie Cook', initials: 'KC', role: 'team' }] });
  check('team: no save buttons', [await t.page.$('#btnSaveSheet'), await t.page.$('#btnSavePdf')], [null, null]);
  check('team: no Make PDF and no Ask Matt (making is Matt\'s alone)', /Make PDF|Ask Matt/.test(await text(t.page, '#jobBar')), false);
  check('team: fields read-only, print stays', [await t.page.$eval('[data-field="price"]', e => e.readOnly || e.disabled), !!(await t.page.$('#btnPrint'))], [true, true]);
  await t.ctx.close();

  // unknown slug
  t = await open(browser, { path: '/tools/showsheet/?listing=no-such-job' });
  check('unknown slug', (await text(t.page, '#jobBar')).includes('No job called "no-such-job"'), true);
  await t.ctx.close();

  // hostile values never run
  t = await open(browser, { path: '/tools/showsheet/?listing=evil' });
  check('hostile job: nothing runs', [await t.page.evaluate(() => window.__xss || 0), t.errors], [0, []]);
  await t.ctx.close();
  }

  /* ---------- Rebuild, drafts and the floorplan ---------- */
  if (part(4)) {
  // a Condop prints its maintenance (Matt, 2026-12-21: 401 E89 - 18/19E printed no monthly cost); a condo with the same fact does not
  const costs = async type => {
    const rows = rowsFor({}), r = rows.properties[0];
    r.core.propertyType = type; delete r.core.commonCharges; delete r.core.taxesMonthly; delete r.core.facts.commonCharges; delete r.core.facts.taxesMonthly;
    r.core.maintenance = 3000; r.core.facts.maintenance = rec(3000, 'DE');
    const x = await open(browser, { rows });
    const got = await x.page.evaluate(() => [[...document.querySelectorAll('.lg-row')].map(e => e.textContent.replace(/\s+/g, ' ').trim()).filter(s => /Maint|Carrying|Charges|Taxes/.test(s)), document.querySelector('[data-field="maintenance"]').closest('.field').style.display !== 'none',
      document.querySelector('[data-field="taxDeductible"]').closest('.field').style.display !== 'none', /taxes are included in the monthly maintenance/.test(document.querySelector('#sheetBack').textContent), (document.querySelector('#sheetBack .b-own') || document.querySelector('.b-own')).textContent.split('·')[0]]);
    const errs = x.errors.slice(); await x.ctx.close(); return [got, errs];
  };
  // what nobody set is left off; what someone set to none says None; no agent is nobody, in the panel's words only
  const bare = async over => {
    const rows = rowsFor({}), r = rows.properties[0];
    r.core.agentIds = []; Object.assign(r.core, over);
    const x = await open(browser, { rows });
    const got = await x.page.evaluate(() => [[...document.querySelectorAll('#sheetBack .lg-row')].map(e => e.textContent.replace(/\s+/g, ' ').trim()).filter(s => /^Assess/.test(s)),
      document.querySelectorAll('#sheetBack .ag-card').length, document.querySelector('#agentPick').textContent, document.querySelector('#agentNone').hidden]);
    await x.page.click('#btnPrint'); const warned = await x.page.$$eval('#warnList li', l => l.map(e => e.textContent));
    await x.ctx.close(); return [got, warned.includes('Listing Word document')];
  };
  check('assessments nobody set, and no agents: left off the sheet, "Pick an agent" in the panel, no Word document asked for', await bare({}), [[[], 0, 'Pick an agent on the job page.', true], false]);
  check('assessments set to none say None', (await bare({ assessments: 'None' }))[0][0], ['AssessmentsNone']);
  check('Condop: the sheet prints Maintenance and the monthly total, and its box shows; it says Condo / Co-op and that taxes are included; no tax-deductible box', await costs('Cond-op'), [[['Maintenance$3,000', 'Est. Monthly Carrying$3,000'], true, false, true, 'CONDO / CO-OP'], []]);
  check('Condo: no Maintenance line and no box', await costs('Condo'), [[[], false, false, false, 'CONDO'], []]);
  // John prints before Katie whoever leads the listing (Matt, 2026-10-30); the others keep the job's order, and the job's own order is untouched
  const order = async ids => {
    const rows = rowsFor({}); rows.properties[0].core.agentIds = ids;
    const x = await open(browser, { rows });
    const got = await x.page.evaluate(() => [[...document.querySelectorAll('#sheetBack .ag-card .an')].map(e => e.textContent), state.agentIds]);
    await x.ctx.close(); return got;
  };
  check('agents: John before Katie on the sheet, the job keeps its lead', await order(['katie-cook', 'jonathan-conlon', 'john-gasdaska']), [['John Gasdaska', 'Katie Cook', 'Jonathan Conlon'], ['katie-cook', 'jonathan-conlon', 'john-gasdaska']]);
  check('agents: any other order is the job\'s', (await order(['jonathan-conlon', 'john-gasdaska']))[0], ['Jonathan Conlon', 'John Gasdaska']);
  // the panel asks for the costs the sheet prints, by the same names, and always for the monthly figure
  const boxes = async (market, type) => {
    const rows = rowsFor({}); rows.properties[0].market = market; rows.properties[0].core.propertyType = type;
    const x = await open(browser, { rows });
    const got = await x.page.$$eval('[data-cost]', e => e.filter(f => f.style.display !== 'none').map(f => f.querySelector('label').textContent));
    await x.ctx.close(); return got;
  };
  check('panel: a New York condo\'s cost boxes', await boxes('NYC', 'Condo'), ['Common Charges (monthly)', 'Real Estate Taxes (monthly)']);
  check('panel: a New Jersey house\'s cost boxes', await boxes('NJ', 'Single Family Home'), ['HOA (monthly)', 'Property Taxes (monthly; prints yearly)']);
  // Rebuild: the banner lists what changed since the last build
  const BF = { v: 1, market: 'NYC', kind: 'sale', ownership: 'condo', facts: { price: 4750000, beds: 3, baths: 2, halfBaths: null, neighborhood: 'Testville', yearBuilt: null, headline: null,
    interiorFeatures: ['South exposure', 'Wood floors'], buildingFeatures: ['Pre-war'], assessments: null, commonCharges: 2200, taxesMonthly: 1900 },
    agents: ['john-gasdaska'], agentsConfirmed: true, listingUrl: 'https://www.elliman.com/new-york-city/100-example-st/4a/9001',
    photos: { front: { path: 'Photos/Edited/01.jpg', modified: '2026-10-08T10:00:00.000Z' }, back: { path: 'Photos/Edited/02.jpg', modified: '2026-10-08T10:00:00.000Z' } },
    floorplan: { version: 2, render: 'branded', path: 'Floorplan/v2/Plan v2.jpg', modified: '2026-10-09T10:00:00.000Z' }, print: { paper: 'a5', bleed: false }, via: 'helper' };
  const DOC = { property_id: 'p1', tool: 'showsheet', version: 4, built_from: BF, built_at: '2026-10-20T10:00:00Z',
    output: { name: 'Showsheet - 100 Example St 4A - 2026-10-20.pdf', path: 'Marketing/Showsheet/Showsheet - 100 Example St 4A - 2026-10-20.pdf', paper: 'a5', madeAt: '2026-10-20T10:00:00Z', via: 'helper' },
    state: { building: { service: 'My own service line', amenities: ['Roof deck'] }, residence: { features: ['Mine'] }, textScale: { residence: 120 } } };
  t = await open(browser, { documents: [DOC], path: '/tools/showsheet/?listing=100-example-st-4a&rebuild=1' });
  p = t.page;
  check('rebuild: stale in the bar', (await text(p, '#jobBar')).includes('Stale: price, building features'), true);
  check('rebuild: banner lists the price', (await text(p, '#jobBanner')).includes('Price $4,750,000 → $4,500,000'), true);
  check('rebuild: the building list changed: wording typed by hand is kept, said so', [(await text(p, '#jobBanner')).includes('Building features changed on the job; your own wording in The Building was kept'), (await st(p)).building.service], [true, 'My own service line']);
  check('rebuild: the sheet\'s own wording kept elsewhere', [(await st(p)).residence.features, (await st(p)).textScale.residence], [['Mine'], 120]);
  await t.ctx.close();

  // the same photos read through Google carry Google's dates: a sheet made from the desktop's dates is not stale for that (69 W9 - 12E)
  const FRESH = JSON.parse(JSON.stringify(DOC));
  Object.assign(FRESH.built_from.facts, { price: 4500000, buildingFeatures: ['Pre-war', 'Full-time doorman'] });
  t = await open(browser, { documents: [FRESH], drive: { clock: 'google' } });
  check('made from the desktop, read through Google: not stale', (await text(t.page, '#jobState')).indexOf('Stale'), -1);
  await t.ctx.close();

  // a figure left off the sheet: saved, still off when it opens again, and leaving the page asks nothing
  t = await open(browser, { documents: [FRESH] });
  p = t.page;
  await p.$eval('[data-field="commonCharges"]', el => { for (let d = el.closest('details'); d; d = d.parentElement && d.parentElement.closest('details')) d.open = true; });
  await p.fill('[data-field="commonCharges"]', '');
  check('typing marks unsaved work', await p.evaluate(() => GVC_UNSAVED.isDirty()), true);
  await p.evaluate(() => GVC_PIECEMODE.saveSheet());
  check('left off: kept with the sheet, the job untouched, nothing unsaved', [t.pieces[0].p_state.leftOut, t.saves.length, await p.evaluate(() => GVC_UNSAVED.isDirty())], [['commonCharges'], 0, false]);
  check('left off: the facts block says so', await p.$$eval('[data-left-out]', e => e.map(x => x.dataset.leftOut)), ['commonCharges']);
  const LEFT = Object.assign({}, FRESH, { state: t.pieces[0].p_state });
  await t.ctx.close();
  t = await open(browser, { documents: [LEFT] });
  check('left off: still off when it opens again', [(await st(t.page)).commonCharges, !!(await st(t.page)).taxesMonthly], ['', true]);
  await t.ctx.close();

  // a photo that may be virtually staged (2026-12-27): asked, never guessed; the words print only once a person says yes, and the answer is kept
  const cap = () => p.$$eval('#sheetFront .vs-cap', e => e.map(x => x.textContent)), ask = () => p.$$eval('#imgList .vs-ask.open', e => e.map(x => x.textContent));
  t = await open(browser, { documents: [FRESH], drive: { staged: true } }); p = t.page;
  const named = await payload(t);
  check('staged: a file name that says it in full is the answer: the words are printed, nothing asked, nothing held up', [await cap(), await ask(), named.why || '', named.state && named.state.photos.filter(x => x.staged === 'yes').length], [['Virtually staged'], [], '', 1]);
  await p.click('#imgList .vs-ask button');   // Change: nobody has said, so it asks
  check('staged: Change asks again', [(await ask()).length, /name says it is virtually staged/.test((await ask())[0])], [1, true]);
  check('staged: the desktop app stops while nobody has answered', /^Is "01 Virtually Staged.jpg" virtually staged\? That has to be answered beside the photo in the Showsheet, then it can be made again\.$/.test((await payload(t)).why || ''), true);
  await p.click('#imgList .vs-ask.open button'); await p.waitForSelector('#sheetFront .vs-cap', { timeout: 3000 }).catch(() => {});   // the sheet is drawn on the next frame
  check('staged: yes: the words are on the photo, and it counts as unsaved work', [await cap(), await ask(), await p.evaluate(() => GVC_UNSAVED.isDirty())], [['Virtually staged'], [], true]);
  if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + '/sheet-staged.png' });
  await p.evaluate(() => GVC_PIECEMODE.saveSheet());
  const STAGED = Object.assign({}, FRESH, { state: t.pieces[0].p_state }); await t.ctx.close();
  t = await open(browser, { documents: [STAGED], drive: { staged: true } }); p = t.page;
  const pay = await payload(t);
  check('staged: still there when it opens again, and in what the desktop app prints', [await cap(), await ask(), pay.why || '', pay.state && pay.state.photos.filter(x => x.staged === 'yes').length], [['Virtually staged'], [], '', 1]);
  check('staged: the words sit inside the photo', await p.$eval('#sheetFront .vs-cap', c => { const a = c.getBoundingClientRect(), b = c.parentElement.getBoundingClientRect(); return a.width > 20 && a.left >= b.left && a.right <= b.right && a.top >= b.top && a.bottom <= b.bottom; }), true);
  await p.click('#imgList .vs-ask button'); await p.click('#imgList .vs-ask.open button:nth-of-type(2)');
  check('staged: no: nothing is printed, and it can be made', [await cap(), (await payload(t)).why || ''], [[], '']);
  await t.ctx.close();

  // the Listing URL typed on the sheet (its QR code and Web ID) is still there after a save (2026-12-27); an untouched one follows the listing
  const typeLink = async v => { await t.page.$eval('[data-field="listingUrl"]', el => { for (let d = el.closest('details'); d; d = d.parentElement && d.parentElement.closest('details')) d.open = true; }); await t.page.fill('[data-field="listingUrl"]', v); await t.page.evaluate(() => GVC_PIECEMODE.saveSheet()); return t.pieces[0].p_state; };
  for (const [name, v] of [['typed', 'https://www.elliman.com/new-york-city/100-example-st/4a/7777'], ['cleared', '']]) {
    t = await open(browser, { documents: [FRESH] });
    const kept = await typeLink(v); await t.ctx.close();
    t = await open(browser, { documents: [Object.assign({}, FRESH, { state: kept })] });
    check('a Listing URL ' + name + ' on the sheet is still ' + name + ' when it opens again', [(await st(t.page)).listingUrl, await t.page.inputValue('[data-field="listingUrl"]')], [v, v]);
    await t.ctx.close();
  }
  t = await open(browser, { documents: [FRESH] });
  await t.page.evaluate(() => GVC_PIECEMODE.saveSheet());
  check('a Listing URL nobody changed is not kept with the sheet: it follows the listing', 'linkTyped' in t.pieces[0].p_state, false);
  await t.ctx.close();

  // the sheet's own fact save, then the request
  t = await open(browser, {});
  await t.page.evaluate(() => { window.__test.state.commonCharges = '$2,400'; });
  await savePdf(t);
  check('own save then PDF: goes through', [t.saves.length, t.asks.length, t.pieces.length], [1, 1, 1]);
  await t.ctx.close();

  // a saved draft (never built) opens with its own wording when the job's lists haven't moved (review I1)
  const DRAFT = { property_id: 'p1', tool: 'showsheet', version: 3, built_from: null,
    state: { building: { amenities: ['Roof deck'] }, residence: { features: ['Mine'] }, listsFrom: savedLists } };
  t = await open(browser, { documents: [DRAFT], path: '/tools/showsheet/?listing=100-example-st-4a' });
  check('draft: its own wording kept on reopen', [(await st(t.page)).building.amenities, (await st(t.page)).residence.features], [['Roof deck'], ['Mine']]);
  await t.ctx.close();

  // the standard Unbranded/ plan replaces a saved hand-made one: the old crop belonged to the old picture
  const CROPPED = { property_id: 'p1', tool: 'showsheet', version: 3, built_from: null,
    state: { floorplanFrom: { version: 2, render: 'branded', path: 'Floorplan/v2/x v2.jpg', modified: '2026-10-09T10:00:00.000Z' },
      floorplanView: { zoom: 1.6, x: 30, y: 70 }, floorplan2View: { zoom: 2, x: 10, y: 90 } } };
  t = await open(browser, { documents: [JSON.parse(JSON.stringify(CROPPED))], drive: { plans: 'standard' } });
  await t.page.waitForTimeout(400);
  check('a new plan: the standard Unbranded SVG is picked', ((await t.page.evaluate(() => window.GVC_SHEETMODE.floorplan)) || {}).path, 'Floorplan/Unbranded/x v3.svg');
  check('a new plan: the SVG is drawn onto the sheet', /^data:image\/jpeg/.test((await st(t.page)).floorplan || ''), true);
  check('a new plan resets the saved floorplan crop', [(await st(t.page)).floorplanView, (await st(t.page)).floorplan2View], [{ zoom: 1, x: 50, y: 50 }, { zoom: 1, x: 50, y: 50 }]);
  check('a new plan: Design files never read', (await t.page.evaluate(() => window.__driveLog.read)).some(x => /Design/.test(x)), false);
  check('a new plan: the sheet draws the plan uncropped', await t.page.$$eval('.fp-wrap', els => els.length > 0 && els.every(e => !e.classList.contains('is-zoomed'))), true);
  await t.page.click('#btnSaveSheet');
  await t.page.waitForTimeout(600);
  const resetSaved = (t.pieces[0] || {}).p_state || {};
  check('a new plan: the next save keeps the reset crop and the new plan', [resetSaved.floorplanView, resetSaved.floorplan2View, (resetSaved.floorplanFrom || {}).path],
    [{ zoom: 1, x: 50, y: 50 }, { zoom: 1, x: 50, y: 50 }, 'Floorplan/Unbranded/x v3.svg']);
  await t.ctx.close();
  // only Design/ files: the plain no-floorplan note, never "No floorplan image in Floorplan\Design\"
  t = await open(browser, { drive: { plans: 'design' } });
  check('only Design/ files: says there is no floorplan yet', await text(t.page, '#jobPlanMsg'), 'No floorplan in the job\'s folder yet. Drop one here for this sheet, or leave it blank.');
  await t.ctx.close();
  t = await open(browser, { documents: [JSON.parse(JSON.stringify(CROPPED))], drive: { plans: 'old' } });
  await t.page.waitForTimeout(400);
  check('the same plan as saved: the crop is kept', [(await st(t.page)).floorplanView, (await st(t.page)).floorplan2View], [{ zoom: 1.6, x: 30, y: 70 }, { zoom: 2, x: 10, y: 90 }]);
  await t.ctx.close();
  }
  /* ---------- the sheet opened on its own, from the property bar: the monthly costs follow the property's type ---------- */
  if (part(5)) {
    p = await browser.newPage();
    const errs = []; p.on('pageerror', e => errs.push(e.message));
    await p.route(/supabase\.co/, r => r.abort());
    await p.goto(BASE + '/tools/showsheet/', { waitUntil: 'load' });
    await p.waitForFunction(() => window.__sheet && window.__sheet.LIBRARY);
    const own = (core, doc) => p.evaluate(async ([core, doc]) => {
      const L = window.__sheet.LIBRARY; L.blank(); L.fromCore(core); L.setDoc(doc);
      await new Promise(r => setTimeout(r, 400));
      const T = e => e.textContent.replace(/\s+/g, ' ').trim();
      return { own: window.__sheet.state.ownership, boxes: [...document.querySelectorAll('[data-cost]')].filter(e => e.style.display !== 'none').map(e => e.dataset.cost),
        rows: [...document.querySelectorAll('.lg-row .lg-lab')].map(T).filter(x => /maint|common|hoa|tax/i.test(x)), foot: [...document.querySelectorAll('.lg-foot')].map(T) };
    }, [core, doc]);
    const C = over => Object.assign({ address: '1 Test St', price: 900000, commonCharges: '500', taxesMonthly: '400' }, over);
    const CONDO = { own: 'condo', boxes: ['commonCharges', 'taxesMonthly'], foot: ['Common charges & taxes; excludes mortgage financing.'] };
    const pick = x => ({ own: x.own, boxes: x.boxes, foot: x.foot });
    let o = await own(C({ state: 'NJ', propertyType: 'Condo' }), null);
    check('on its own: a New Jersey condo with no ownership stored prints common charges, never HOA', [pick(o), o.rows.some(x => /hoa/i.test(x))], [CONDO, false]);
    o = await own(C({ state: 'NJ', propertyType: 'Condo' }), { propertyType: '', market: 'nj' });
    check('on its own: the same with a sheet saved before it kept the type', pick(o), CONDO);
    o = await own(C({ state: 'NJ', propertyType: 'Single family' }), null);
    check('on its own: a New Jersey house says HOA in the row and the note under it', [o.own, o.rows.some(x => /^hoa/i.test(x)), o.foot], ['house', true, ['HOA & taxes; excludes mortgage financing.']]);
    for (const [type, kind] of [['Co-op', 'co-op'], ['Condop', 'condo']]) {
      o = await own(C({ state: 'NY', propertyType: type, maintenance: '1500' }), { propertyType: '' });
      check('on its own: a New York ' + type + ' has its maintenance alone', pick(o), { own: kind, boxes: ['maintenance'], foot: ['Maintenance; excludes mortgage financing.'] });
    }
    o = await own(C({ state: 'NY', propertyType: 'Condo', ownership: 'new-con' }), null);
    check('on its own: an ownership that is stored is kept', o.own, 'new-con');
    check('on its own: no page errors', errs, []);
    await p.close();
  }
  /* ---------- features the sheet has no room for: still made, and its record says how many were left off ---------- */
  if (part(6)) {
    t = await open(browser, {});
    check('cut: a sheet that fits records nothing', 'cut' in (await payload(t)).builtFrom, false);
    await t.page.evaluate(() => { const s = JSON.parse(JSON.stringify(window.__sheet.state)); s.residence.features = Array.from({ length: 120 }, (x, i) => 'Feature number ' + (i + 1)); window.__sheet.state = s; });
    const cut = (await payload(t)).builtFrom.cut || [];
    check('cut: too many features, said with how many', [cut.length, /^\d+ feature lines did not fit and are left off the sheet\.$/.test((cut[0] || {}).what)], [1, true]);
    check('cut: the same number the panel gives', (await text(t.page, '#featNote') || '').split(' ')[0], ((cut[0] || {}).what || '').split(' ')[0]);
    check('cut: no page errors', t.errors, []);
    await t.ctx.close();
  }
  if (process.env.PART_TIMES) console.log('  part ' + partNow + ': ' + ((Date.now() - partAt) / 1000).toFixed(1) + 's');
  await browser.close();

  console.log('\n  ' + pass + ' passed' + (failures.length ? ', ' + failures.length + ' failed' : ''));
  if (failures.length) { console.log('\n  ' + failures.join('\n\n  ') + '\n'); process.exit(1); }
  console.log();
})().catch(e => { console.log('  FAIL ' + (e.stack || e)); process.exit(1); });
