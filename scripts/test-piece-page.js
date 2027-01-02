/* ============================================================
   Browser tests for the Brochure, the Postcards, the Seller pitch and Map
   Studio opened from a job (Slice 5): /tools/<tool>/?listing=<slug> (or
   ?pitch=<slug>) opens filled from the job, reads its photos, floorplans and
   map from Drive (or through the helper), and saves back through save_job and
   save_piece_of; Make PDF adds a piece request for the helper (0017) and
   buildPayload() is what the helper's page would print. Map Studio still
   sends its map to POST /piece. Supabase, Drive and the helper are mocked by
   request interception (made-up rows and names; nothing real).

     BASE=http://localhost:8080 node scripts/test-piece-page.js

   Needs the static server running from the repo root first:
     python -m http.server 8080 --bind localhost
   A full run takes about a minute; give it a timeout of at least 180s.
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
  return {
    properties: [
      { id: 'p1', slug: '100-example-st-4a', label: 'x', kind: 'sale', market: 'NJ', stage: 'Live', version: 7, de_listing_id: 'L-9001',
        core: { address: '100 Example St', unit: '4A', city: 'Testville', state: 'NJ', zip: '07000', neighborhood: 'Testville', propertyType: 'Condo',
          price: 4500000, beds: 3, baths: 2, sqft: 1800, description: 'A made-up home.', agentIds: ['john-gasdaska'],
          interiorFeatures: ['South exposure', 'Wood floors'], buildingFeatures: ['Doorman'],
          comps: [{ address: '14 Example St', price: '4,100,000', sqft: '1,700', bb: '3/2', date: '2026-08' }],
          facts: {
            price: rec(4500000, 'DE'), beds: rec(3, 'DE'), baths: rec(2, 'DE'), sqft: rec(1800, 'DE'),
            city: rec('Testville', 'Asana'), state: rec('NJ', 'Asana'), zip: rec('07000', 'Asana'), description: rec('A made-up home.', 'Asana'),
            interiorFeatures: rec(['South exposure', 'Wood floors'], 'DE'), buildingFeatures: rec(['Doorman'], 'DE')
          } },
        de: { listingUrl: 'https://www.elliman.com/new-jersey/100-example-st/9001' },
        drive_folder: 'GVC - New Jersey/1. Residential Sales/1. Resale/Testville/100 Example St', folder_state: 'linked',
        photo_hero: 'Photos/Edited/02.jpg', photo_order: ['Photos/Edited/01.jpg', 'Photos/Edited/02.jpg', 'Photos/Edited/03.jpg'] },
      /* a listing only the library holds: no Elliman or Asana value, so price, beds and the rest stay editable (decision 42) */
      { id: 'p2', slug: '5-library-ln', label: 'y', kind: 'sale', market: 'NJ', stage: 'Prep', version: 3,
        core: { address: '5 Library Ln', city: 'Testville', state: 'NJ', zip: '07000', neighborhood: 'Testville', propertyType: 'Condo',
          price: 1200000, beds: 2, baths: 2, sqft: 1100, description: 'Only here.', agentIds: ['john-gasdaska'],
          facts: { price: rec(1200000, 'form'), beds: rec(2, 'form'), baths: rec(2, 'form'), sqft: rec(1100, 'form'), description: rec('Only here.', 'form') } },
        drive_folder: 'GVC - New Jersey/1. Residential Sales/1. Resale/Testville/5 Library Ln', folder_state: 'linked',
        photo_hero: 'Photos/Edited/02.jpg', photo_order: ['Photos/Edited/01.jpg', 'Photos/Edited/02.jpg', 'Photos/Edited/03.jpg'] },
      { id: 'p9', slug: 'evil', label: 'e', kind: 'sale', market: 'FL', stage: 'Prep', version: 1,
        core: { address: '<img src=x onerror="window.__xss=1">', unit: '"><b>', propertyType: 'Condo',
          facts: { description: rec('<script>window.__xss=3</script>', 'Matt') } }, folder_state: 'unlinked' }
    ],
    pitches: [
      { id: 'q1', slug: '12-sample-ln-2026-10-01', label: '12 Sample Ln', market: 'NJ', version: 2, outcome: 'open',
        core: { address: '12 Sample Ln', city: 'Testville', state: 'NJ', zip: '07000', suggestedAgentIds: ['john-gasdaska'],
          comps: [{ address: '14 Sample Ln', price: '1,900,000', sqft: '', bb: '4/3', date: '' }], priceMid: 1900000 },
        drive_folder: 'GVC - Marketing/02 - Assets/Pitches/2026-10-01 12 Sample Ln', folder_state: 'linked' }
    ],
    documents: over.documents || []
  };
}

const FAKE_DRIVE = `(function () {
  var cfg = window.__FAKE_DRIVE || {};
  var PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='), function (c) { return c.charCodeAt(0); });
  function f(name, day) { return { name: name, kind: 'file', size: 1000, modified: '2026-10-' + day + 'T10:00:00.000Z' }; }
  function d(name, children) { return { name: name, kind: 'directory', children: children }; }
  var trees = {
    listing: d('100 Example St', [
      f('Exclusive - Jane Client.pdf', '02'),
      d('Marketing', [d('Brochure', [f('Brochure - 100 Example St 4A - 2026-10-12.pdf', '12')])]),
      d('Floorplan', [d('v1', [f('Level 1 v1.jpg', '04')]), d('v2', [f('Level 1 v2.jpg', '09'), f('Level 2 v2.jpg', '09'), f('Level 1 v2 unbranded.png', '09')])]),
      d('Photos', [d('Edited', [f('01.jpg', '08'), f('02.jpg', '08'), f('03.jpg', '08'), f('Signed contract Jane Client.jpg', '08')])])
    ]),
    pitch: d('2026-10-01 12 Sample Ln', [
      f('12 Sample Ln.indd', '01'), f('img.jpg', '01'),
      d('Photos', [f('front.jpg', '03'), f('back.jpg', '03')]),
      d('Marketing', [d('Pitch', [f('Map - 12 Sample Ln - 2026-10-20.png', '20')])])
    ])
  };
  var log = window.__driveLog = { tree: 0, read: [] };
  window.GVC_DRIVE = {
    supported: function () { return true; },
    state: function () { return Promise.resolve(cfg.state || 'connected'); },
    connect: function () { log.connect = (log.connect || 0) + 1; cfg.state = 'connected'; return Promise.resolve(['GVC - New Jersey']); },
    reconnect: function () { log.reconnect = (log.reconnect || 0) + 1; cfg.state = 'connected'; return Promise.resolve(true); },
    list: function () { return Promise.resolve([]); },
    tree: function (folder) { log.tree++; return Promise.resolve(JSON.parse(JSON.stringify(/Pitches/.test(folder) ? trees.pitch : trees.listing))); },
    listJob: function () { return Promise.resolve([]); },
    readJobFile: function (folder, path) {
      log.read.push(path);
      if (path === cfg.slow) return new Promise(function () {});
      return new Promise(function (res) { setTimeout(function () { res(new File([PNG], path.split('/').pop(), { type: 'image/png' })); }, 20); });
    }
  };
})();`;

const PNG_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const HELPER_TREE = { name: '100 Example St', kind: 'directory', looseCount: 1, otherCount: 0, children: [
  { name: 'Floorplan', kind: 'directory', children: [{ name: 'v2', kind: 'directory', children: [
    { name: 'Level 1 v2.jpg', kind: 'file', size: 1000, modified: '2026-10-09T10:00:00.000Z' }, { name: 'Level 2 v2.jpg', kind: 'file', size: 1000, modified: '2026-10-09T10:00:00.000Z' }] }] },
  { name: 'Photos', kind: 'directory', children: [{ name: 'Edited', kind: 'directory', children: [
    { name: '01.jpg', kind: 'file', size: 1000, modified: '2026-10-08T10:00:00.000Z' }, { name: '02.jpg', kind: 'file', size: 1000, modified: '2026-10-08T10:00:00.000Z' },
    { name: '03.jpg', kind: 'file', size: 1000, modified: '2026-10-08T10:00:00.000Z' }] }] }] };

async function open(browser, opts) {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 }, timezoneId: opts.zone });
  const page = await ctx.newPage();
  const errors = [], saves = [], pieces = [], helper = [], asks = [];
  // dialogs: none is expected any more (the print confirm went with print recording); any seen is kept
  const dialog = { answer: 'accept', seen: [] };
  page.on('pageerror', e => errors.push(e.message));
  page.on('dialog', d => { dialog.seen.push(d.message()); if (dialog.answer === 'dismiss') d.dismiss(); else d.accept(); });
  await page.addInitScript(() => localStorage.setItem('gvc.props.session', JSON.stringify({ access_token: 't', refresh_token: 'r', expires_at: Date.now() + 1e8 })));
  await page.addInitScript(() => localStorage.setItem('gvc.helper.pair', 'PAIR'));
  await page.addInitScript(cfg => { window.__FAKE_DRIVE = cfg; window.__pieceTimeoutMs = 300; window.__pieceRetryMs = 30; window.__piecePollMs = 60; window.print = () => { window.__printed = (window.__printed || 0) + 1; }; }, opts.drive || {});
  await page.route('**/assets/js/drive.js', r => r.fulfill({ status: 200, contentType: 'application/javascript', body: FAKE_DRIVE }));
  const T = opts.rows || rowsFor(opts);
  T.piece_requests = T.piece_requests || opts.requests || [];
  await page.route('**/rest/v1/**', r => {
    const u = new URL(r.request().url()), table = u.pathname.split('/').pop().replace(/_seen$/, ''), m = r.request().method();
    const json = (status, body) => r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (table === 'documents' && m === 'GET' && opts.documentsFail) return json(500, { message: 'down' });
    if (table === 'members') return json(200, opts.members || [{ name: 'Matt Bloomfield', initials: 'MB', role: 'owner' }]);
    if (table === 'piece_requests' && m === 'POST') {
      const body = JSON.parse(r.request().postData() || '{}');
      asks.push(body);
      if (opts.askStatus) return json(opts.askStatus, { message: 'refused' });
      const open = T.piece_requests.find(x => x.tool === body.tool && (x.property_id || x.pitch_id) === (body.property_id || body.pitch_id) && /waiting|working/.test(x.status));
      if (open) return json(409, { code: '23505', message: 'duplicate key value violates unique constraint' });
      const row = Object.assign({ id: 'req' + asks.length, status: 'waiting', asked_at: new Date().toISOString(), asked_name: 'Matt Bloomfield', message: null, result: null }, body);
      T.piece_requests.unshift(row);
      return json(201, [row]);
    }
    if (table === 'save_job') {
      const body = JSON.parse(r.request().postData() || '{}');
      saves.push(body);
      const list = T[body.p_table], row = list.find(x => x.id === body.p_id);
      if (opts.notAllowed) return json(400, { code: 'P0001', message: 'not allowed' });
      if (opts.conflict) { row.version += 1; return json(400, { code: 'P0001', message: 'conflict' }); }
      Object.assign(row, body.p_set, { version: row.version + 1 });
      return json(200, row);
    }
    if (table === 'save_piece_of') {
      const body = JSON.parse(r.request().postData() || '{}');
      pieces.push(body);
      if (opts.pieceFails && pieces.length <= opts.pieceFails) return json(500, { message: 'boom' });
      const owner = body.p_table === 'pitches' ? { pitch_id: body.p_id } : { property_id: body.p_id };
      const doc = Object.assign(owner, { tool: body.p_tool, version: (body.p_version || 0) + 1, state: body.p_state, outputs: [] },
        body.p_built_from ? { built_from: body.p_built_from, output: body.p_output } : {});
      T.documents = T.documents.filter(d => !(d.tool === body.p_tool && (d.property_id || d.pitch_id) === body.p_id)).concat([doc]);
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
    helper.push({ path: where, body });
    const name = (opts.prefix || 'Brochure') + ' - 100 Example St 4A - 2026-10-22.pdf';
    const send = (x, status) => r.fulfill({ status: status || 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(x) });
    if (where === '/health') return send({ ok: true, version: 't', paired: !opts.unpaired });
    if (where === '/pieces/run') return send({ ok: true });
    // the helper reading the job's folder for a browser that has no Drive (0017)
    if (where === '/job-tree') return send({ ok: true, tree: HELPER_TREE });
    if (where === '/job-file') return send({ ok: true, name: String(body.file).split('/').pop(), type: 'image/png', modified: '2026-10-08T10:00:00.000Z', data: PNG_B64 });
    const reply = opts.helperReply || { ok: true, path: 'Marketing/Brochure/' + name, name, size: 12345, modified: '2026-10-22T15:00:00.000Z',
      url: 'https://drive.google.com/file/d/NEW/view', pages: 5, archived: null };
    send(reply, opts.helperStatus);
  });
  await page.goto(BASE + opts.path, { waitUntil: 'networkidle' });
  // only job-mode pages (?listing= / ?pitch= on a piece tool) ever set GVC_PIECEMODE;
  // waiting 15s for it on Map Studio or a standalone page made the run take 3+ minutes
  if (/[?&](listing|pitch)=/.test(opts.path) && !/map-studio/.test(opts.path))
    await page.waitForFunction(() => window.GVC_PIECEMODE && window.GVC_PIECEMODE.ready, null, { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(400);
  return { page, errors, saves, pieces, helper, asks, ctx, T, dialog, printed: () => page.evaluate(() => window.__printed || 0) };
}
/* the helper finishes the newest request: the piece's record gets the file, the request is done */
function helperMakes(o, tool, name) {
  const req = o.T.piece_requests.find(x => x.tool === tool) || {};
  const doc = o.T.documents.find(d => d.tool === tool) || {};
  const pay = o.lastPayload || {};
  Object.assign(doc, { built_from: pay.builtFrom || { v: 2, tool, facts: {} }, version: (doc.version || 0) + 1,
    output: { name, path: 'Marketing/' + name, via: 'helper', paper: pay.paper || null, madeAt: new Date().toISOString(), url: 'https://drive.google.com/file/d/NEW/view' } });
  Object.assign(req, { status: 'done', result: { name } });
}
const payload = async o => (o.lastPayload = await o.page.evaluate(() => window.GVC_PIECEMODE.buildPayload()));
const text = (page, sel) => page.$eval(sel, e => e.textContent.replace(/\s+/g, ' ').trim()).catch(() => null);
const pstate = page => page.evaluate(() => JSON.parse(JSON.stringify(window.__piece.state)));
async function typeIn(page, sel, value) {
  await page.$eval(sel, e => { let d = e.closest('details'); while (d) { d.open = true; d = d.parentElement && d.parentElement.closest('details'); } });
  await page.fill(sel, value);
  await page.waitForTimeout(250);
}
const noData = x => !/data:image/.test(JSON.stringify(x));

/* Parts: scripts/run-tests.js runs this file as SHARDS copies at once (SHARD=1/n ... n/n), each running the
   sections PART_OF gives it; with no SHARD every section runs, in order. A new section takes the next
   number and a shard in PART_OF. PART_TIMES=1 prints each section's seconds, to rebalance the shards. */
const SHARDS = 2;
const PART_OF = [1, 2, 2, 2, 2, 2, 1];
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
  const BRO = '/tools/brochure/?listing=100-example-st-4a';

  let o, s;   // set in one section, read in later ones
  const PCL = '/tools/postcard/?listing=100-example-st-4a';
  /* ---------- the Brochure from a job ---------- */
  if (part(0)) {
  o = await open(browser, { path: BRO });
  s = await pstate(o.page);
  check('brochure: the bar names the job', /^Brochure for 100 Example St · 4A/.test(await text(o.page, '#pieceBar .jb-t')), true);
  check('brochure: property bar hidden', await o.page.$eval('#propBar', e => getComputedStyle(e).display), 'none');
  check('brochure: facts on the piece', [s.address, s.city, s.state, s.zip, s.price, s.beds, s.sqft, s.blurb, s.agents],
    ['100 Example St, Residence 4A', 'Testville', 'NJ', '07000', '4500000', '3', '1800', 'A made-up home.', ['john-gasdaska']]);
  check('brochure: features from the job\'s lists', s.features, 'South exposure\nWood floors\nDoorman');
  check('brochure: listing link from DE', s.listingUrl, 'https://www.elliman.com/new-jersey/100-example-st/9001');
  check('brochure: price badge is Elliman\'s, no warning (Matt entries on the seven are gone, Task 7)', [await text(o.page, '[data-jf="price"] .chip'), await o.page.$('[data-jf="price"] .jfw')], ['Elliman', null]);
  // decision 42: the facts Elliman and Asana hold are the job's, shown disabled with where to change them
  check('brochure: price, beds, baths, sq ft and the description are locked, each with its line', await o.page.evaluate(() => ['price', 'beds', 'baths', 'sqft', 'blurb'].map(k => {
    const i = document.querySelector('[data-field="' + k + '"]'), l = i.closest('.field').querySelector('[data-fact-lock]');
    return [i.disabled, l ? l.textContent : null];
  })), [[true, 'Price comes from Elliman. Change it there first; the sheet shows the job\'s value.'], [true, 'Beds comes from Elliman. Change it there first; the sheet shows the job\'s value.'],
    [true, 'Baths comes from Elliman. Change it there first; the sheet shows the job\'s value.'], [true, 'Sq ft comes from Elliman. Change it there first; the sheet shows the job\'s value.'],
    [true, 'Description comes from Asana. Change it there first; the sheet shows the job\'s value.']]);
  check('brochure: the facts block says the same, per fact', [await text(o.page, '[data-lock-line="price"]'), await text(o.page, '[data-lock-line="description"]')],
    ['Read only here: change it in Elliman first.', 'Read only here: change it in Asana.']);
  check('brochure: parking, city and zip stay editable', await o.page.evaluate(() => ['parking', 'city', 'zip'].map(k => document.querySelector('[data-field="' + k + '"]').disabled)), [false, false, false]);
  check('brochure: photos from Drive, hero first, paperwork photo never read', [s.images.length, await o.page.evaluate(() => window.__driveLog.read.filter(p => /contract/i.test(p)).length)], [3, 0]);
  check('brochure: every level of the newest floorplan, branded', [s.floorplans.length, s.floorplans.map(f => f.name)], [2, ['Level 1 v2.jpg', 'Level 2 v2.jpg']]);
  check('brochure: a brochure file found in the folder', await text(o.page, '#pieceState'), 'Saved by hand, so the workspace can\'t tell if it\'s still current. Check its facts before you send it.');
  check('brochure: drop zones hidden in job mode', await o.page.$eval('#imgDrop', e => getComputedStyle(e).display), 'none');
  check('brochure: agents read-only', /Change agents on the job page/.test(await text(o.page, '#rosterPick')), true);

  // Save sheet: a fact typed on the brochure goes to the job (one the job holds no Elliman or Asana value for: parking); the brochure keeps paths, not pictures
  await typeIn(o.page, '[data-field="parking"]', 'Garage');
  check('brochure: an edited fact offers the typo tick', !!(await o.page.$('[data-typo="parking"]')), true);
  await o.page.click('#btnPieceSave');
  await o.page.waitForTimeout(500);
  check('brochure: Save sheet → one save_job', [o.saves.length, o.saves[0] && o.saves[0].p_table, o.saves[0] && o.saves[0].p_changes],
    [1, 'properties', [{ field: 'parking', old_value: null, new_value: 'Garage', note: 'on the Brochure', no_rebuild: false }]]);
  const draft = o.pieces[0] || {};
  check('brochure: then one save_piece_of, a draft', [o.pieces.length, draft.p_table, draft.p_tool, draft.p_built_from, draft.p_output], [1, 'properties', 'brochure', null, null]);
  check('brochure: the draft holds paths, never pictures', [noData(draft.p_state), (draft.p_state.images || []).map(i => i.path)],
    [true, ['Photos/Edited/02.jpg', 'Photos/Edited/01.jpg', 'Photos/Edited/03.jpg']]);
  check('brochure: the draft remembers the lists its wording came from', Object.keys(draft.p_state.listsFrom || {}).sort(), ['buildingFeatures', 'interiorFeatures']);

  // what the helper's page answers for this brochure (0017: it lays the piece the same way)
  const bp = await payload(o);
  check('brochure: what prints has the pictures inline, on its paper', [bp.why, bp.paper, bp.state.images.length, /data:image/.test(JSON.stringify(bp.state))], [undefined, 'letter', 3, true]);
  check('brochure: built_from holds the facts, photos and plans it printed', [bp.builtFrom.v, bp.builtFrom.tool, bp.builtFrom.via, bp.builtFrom.facts.price, bp.builtFrom.photos.map(p => p.path), bp.builtFrom.plans.map(p => [p.path, p.version])],
    [2, 'brochure', 'helper', 4500000, ['Photos/Edited/02.jpg', 'Photos/Edited/01.jpg', 'Photos/Edited/03.jpg'], [['Floorplan/v2/Level 1 v2.jpg', 2], ['Floorplan/v2/Level 2 v2.jpg', 2]]]);
  check('brochure: what is kept holds paths, never pictures', noData(bp.storable), true);

  // Make PDF: saves the sheet, then asks the helper; the browser never draws a PDF
  await o.page.click('#btnPiecePdf');
  await o.page.waitForTimeout(500);
  check('brochure: Make PDF saves, then asks the helper for the brochure', [o.pieces.length, o.pieces[1] && o.pieces[1].p_built_from, o.asks.length, o.asks[0] && o.asks[0].tool, o.asks[0] && o.asks[0].property_id],
    [2, null, 1, 'brochure', 'p1']);
  check('brochure: the helper on this desktop is told to start, never sent a PDF', [o.helper.filter(x => x.path === '/pieces/run').length, o.helper.filter(x => x.path === '/piece').length, await o.printed()], [1, 0, 0]);
  check('brochure: the bar follows the request', /Waiting for Matt's computer/.test(await text(o.page, '#pieceBar')), true);
  helperMakes(o, 'brochure', 'Brochure - 100 Example St 4A - 2026-10-22.pdf');
  await o.page.waitForTimeout(500);
  check('brochure: made today once the helper is done, no file name', [/^Made today/.test(await text(o.page, '#pieceState')), /Made: the PDF is in the /.test(await text(o.page, '#pieceMsg')),
    /Waiting for Matt's computer/.test(await text(o.page, '#pieceBar'))], [true, true, false]);
  check('brochure: no page errors', o.errors, []);
  await o.ctx.close();

  // the helper isn't on this computer: the request still waits for it; nothing printed, nothing recorded
  o = await open(browser, { path: BRO, helperDown: true });
  await o.page.click('#btnPiecePdf');
  await o.page.waitForTimeout(500);
  check('brochure: helper away → asked all the same, no print, no record', [o.asks.length, await o.printed(), o.pieces.filter(x => x.p_output).length, /Matt's computer makes it/.test(await text(o.page, '#pieceMsg'))], [1, 0, 0, true]);
  check('brochure: helper away → no print, so no "did the print finish" question', o.dialog.seen, []);
  check('brochure: the bar says it waits',/Waiting for Matt's computer \(asked .* by Matt Bloomfield\)/.test(await text(o.page, '#pieceBar')), true);
  await o.page.click('#btnPiecePdf');
  await o.page.waitForTimeout(400);
  check('brochure: asking again joins the waiting request', [o.asks.length, o.T.piece_requests.length, /Waiting for Matt's computer/.test(await text(o.page, '#pieceBar'))], [2, 1, true]);
  await o.ctx.close();

  // the helper couldn't: its reason on the bar, nothing recorded, nothing printed
  o = await open(browser, { path: BRO, requests: [{ id: 'old', property_id: 'p1', tool: 'brochure', status: 'failed', asked_at: '2026-10-22T10:00:00Z', message: 'Drive hasn\'t downloaded 01.jpg on Matt\'s desktop yet.' }] });
  check('brochure: a failed request says why', /Matt's computer couldn't make it: Drive hasn't downloaded 01\.jpg/.test(await text(o.page, '#pieceBar')), true);
  check('brochure: and nothing printed', await o.printed(), 0);
  await o.ctx.close();

  // a conflict before the request: nothing asked
  o = await open(browser, { path: BRO, conflict: true });
  await typeIn(o.page, '[data-field="parking"]', 'Garage');
  await o.page.click('#btnPiecePdf');
  await o.page.waitForTimeout(500);
  check('brochure: conflict → nothing asked, said, the typed parking kept', [o.asks.length, /changed a moment ago/.test(await text(o.page, '#pieceMsg')), (await pstate(o.page)).parking], [0, true, 'Garage']);
  await o.ctx.close();

  // a photo Drive hasn't downloaded in this browser: the helper reads Drive itself, so it is still asked
  o = await open(browser, { path: BRO, drive: { slow: 'Photos/Edited/01.jpg' } });
  check('brochure: a slow photo is named', /hasn't downloaded this yet: 01\.jpg/.test(await text(o.page, '#piecePhotoMsg')), true);
  check('brochure: the helper\'s own page would refuse it, naming the photo', /hasn't downloaded 01\.jpg/.test((await payload(o)).why || ''), true);
  await o.page.click('#btnPiecePdf');
  await o.page.waitForTimeout(400);
  check('brochure: Make PDF still asks the helper', o.asks.length, 1);
  await o.ctx.close();

  // no Drive folder linked: Make PDF is greyed out, with the reason
  const unlinked = rowsFor(); delete unlinked.properties[0].drive_folder;
  o = await open(browser, { path: BRO, rows: unlinked });
  check('brochure: no folder → Make PDF off, the reason beside it', [await o.page.$eval('#btnPiecePdf', b => b.disabled), /Link the job's Drive folder on the job page first/.test(await text(o.page, '#piecePdfWhy'))], [true, true]);
  check('brochure: a greyed Make PDF asks nothing', [o.asks.length, o.helper.filter(x => x.path === '/piece').length], [0, 0]);
  await o.ctx.close();

  // Drive never connected in this browser and no helper here: Connect Drive (the Google sign-in)
  o = await open(browser, { path: BRO, helperDown: true, drive: { state: 'not-connected' } });
  check('brochure: never connected → Connect Drive', await text(o.page, '#pieceReconnect'), 'Connect Drive');
  await o.page.click('#pieceReconnect');
  await o.page.waitForTimeout(500);
  check('brochure: Make PDF ready after Connect, no reason', [await o.page.$eval('#btnPiecePdf', e => e.disabled), await o.page.$('#piecePdfWhy')], [false, null]);
  check('brochure: Connect Drive signs in, then the photos come in', [await o.page.evaluate(() => [window.__driveLog.connect || 0, window.__driveLog.reconnect || 0]), (await pstate(o.page)).images.length], [[1, 0], 3]);
  await o.ctx.close();
  o = await open(browser, { path: BRO, helperDown: true, drive: { state: 'needs-click' } });
  await o.page.click('#pieceReconnect');
  await o.page.waitForTimeout(500);
  check('brochure: held once → Reconnect Drive, one click', [await o.page.evaluate(() => [window.__driveLog.connect || 0, window.__driveLog.reconnect || 0]), (await pstate(o.page)).images.length], [[0, 1], 3]);
  await o.ctx.close();

  // Drive not connected but the helper runs here: the photos come through the helper
  o = await open(browser, { path: BRO, drive: { state: 'not-connected' } });
  check('brochure: photos and plans through the helper', [(await pstate(o.page)).images.length, (await pstate(o.page)).floorplans.length, o.helper.filter(x => x.path === '/job-file').length, await o.page.evaluate(() => window.__driveLog.read.length)],
    [3, 2, 5, 0]);
  check('brochure: no Connect button then', await o.page.$('#pieceReconnect'), null);
  await o.ctx.close();

  // a saved brochure reopens with its own roles and ids; a rebuild lists what changed
  const SAVED = { property_id: 'p1', tool: 'brochure', version: 3, state: { images: [{ id: 7, path: 'Photos/Edited/03.jpg', role: 'hero', name: '03.jpg' }], paper: 'half', fpNote: 'Mine' },
    built_from: { v: 2, tool: 'brochure', facts: { price: 4750000 }, agents: ['john-gasdaska'], photos: [], plans: [] }, output: { name: 'old.pdf', via: 'helper', madeAt: '2026-10-01T10:00:00Z', paper: 'half' } };
  o = await open(browser, { path: BRO + '&rebuild=1', documents: [SAVED] });
  s = await pstate(o.page);
  check('brochure: a saved photo keeps its id and role', s.images.filter(i => i.id === 7).map(i => i.role), ['hero']);
  check('brochure: the saved paper and note kept', [s.paper, s.fpNote], ['half', 'Mine']);
  check('brochure: the rebuild banner', /Price \$4,750,000 → \$4,500,000/.test(await text(o.page, '#pieceBanner')), true);
  check('brochure: stale in the bar', /^Stale: /.test(await text(o.page, '#pieceState')), true);
  await o.ctx.close();

  // the team sees it read-only
  o = await open(browser, { path: BRO, members: [{ name: 'Team', initials: 'T', role: 'team' }] });
  check('brochure: team read-only, no Make PDF and no Ask Matt (making is Matt\'s alone)', [!!(await o.page.$('#btnPiecePdf')), /Read only/.test(await text(o.page, '#pieceBar')), /Make PDF|Ask Matt/.test(await text(o.page, '#pieceBar'))], [false, true, false]);
  await o.ctx.close();
  // decision 43: who may change a job's facts (owner, admin, ops); marketing and team read
  const lockedLine = async o2 => (await o2.page.$eval('[data-facts-locked]', e => e.textContent).catch(() => null)) || '';
  o = await open(browser, { path: BRO });
  check('roles: the owner edits and saves', [!!(await o.page.$('#btnPieceSave')), await o.page.$('[data-facts-locked]'), await o.page.evaluate(() => GVC_PIECEMODE.canFacts)], [true, null, true]);
  await o.ctx.close();
  for (const role of ['admin', 'ops']) {
    o = await open(browser, { path: BRO, members: [{ name: 'A', initials: 'A', role }] });
    check('roles: ' + role + ' sees the facts locked with "Change facts on the job page", no Save sheet', [/^Change facts on the job page\./.test(await lockedLine(o)), !!(await o.page.$('#btnPieceSave')), await o.page.evaluate(() => GVC_PIECEMODE.canFacts)], [true, false, true]);
    check('roles: ' + role + ' never calls save_job from the piece', [await o.page.evaluate(() => GVC_PIECEMODE.saveSheet()), o.saves.length], [false, 0]);
    await o.ctx.close();
  }
  for (const role of ['marketing', 'team']) {
    o = await open(browser, { path: BRO, members: [{ name: 'M', initials: 'M', role }] });
    check('roles: ' + role + ' sees it locked with "Ask Jonathan or your ops manager to change these"', [/^Ask Jonathan or your ops manager to change these\./.test(await lockedLine(o)), !!(await o.page.$('#btnPieceSave')), await o.page.evaluate(() => GVC_PIECEMODE.canFacts)], [true, false, false]);
    check('roles: ' + role + ' — no Make PDF and no Ask Matt (making is Matt\'s alone)', [!!(await o.page.$('#btnPiecePdf')), /Make PDF|Ask Matt/.test(await text(o.page, '#pieceBar'))], [false, false]);
    check('roles: ' + role + ' never calls save_job from the piece', [await o.page.evaluate(() => GVC_PIECEMODE.saveSheet()), o.saves.length], [false, 0]);
    await o.ctx.close();
  }
  // a refusal from save_job reads in the plain words, never "owner account"
  o = await open(browser, { path: BRO, notAllowed: true });
  await typeIn(o.page, '[data-field="parking"]', 'Garage');
  await o.page.click('#btnPieceSave');
  await o.page.waitForTimeout(500);
  check('roles: "not allowed" says who may change the job\'s details', [await text(o.page, '#pieceMsg'), o.pieces.length], ['Only the owner, admins and ops managers can change this job\'s details.', 0]);
  await o.ctx.close();
  // a listing only the library holds: its price and beds are editable (the money and count kinds), the facts save as form entries
  o = await open(browser, { path: '/tools/brochure/?listing=5-library-ln' });
  check('library-only: price, beds, baths, sq ft and the description are editable, no lock line', await o.page.evaluate(() => [['price', 'beds', 'baths', 'sqft', 'blurb'].map(k => document.querySelector('[data-field="' + k + '"]').disabled), !!document.querySelector('[data-fact-lock]'), !!document.querySelector('[data-lock-line]')]), [[false, false, false, false, false], false, false]);
  check('library-only: the chip says Form', await text(o.page, '[data-jf="price"] .chip'), 'Form');
  await typeIn(o.page, '[data-field="price"]', '1,150,000');
  await typeIn(o.page, '[data-field="beds"]', '3');
  await o.page.click('#btnPieceSave');
  await o.page.waitForTimeout(500);
  const lsv = o.saves[0] || {};
  check('library-only: the edits go to the job, as form entries, never Matt', [(lsv.p_changes || []).map(c => [c.field, c.new_value]), lsv.p_set && [lsv.p_set.core.price, lsv.p_set.core.beds, lsv.p_set.core.facts.price.source, lsv.p_set.core.facts.beds.source, 'Matt' in lsv.p_set.core.facts.price.bySource]],
    [[['price', 1150000], ['beds', 3]], [1150000, 3, 'form', 'form', false]]);
  await o.ctx.close();
  // a rental brochure: the price key is the job's rent, editable, never locked
  const rentRows = rowsFor(); Object.assign(rentRows.properties[0], { kind: 'rental' }); rentRows.properties[0].core.rent = 9500; rentRows.properties[0].core.facts.rent = rec(9500, 'Matt');
  o = await open(browser, { path: BRO, rows: rentRows });
  check('rental brochure: the price input is the editable rent', await o.page.evaluate(() => [document.querySelector('[data-field="price"]').disabled, !!document.querySelector('[data-field="price"]').closest('.field').querySelector('[data-fact-lock]'), window.__piece.state.price]), [false, false, '9500']);
  await typeIn(o.page, '[data-field="price"]', '9,800');
  await o.page.click('#btnPieceSave');
  await o.page.waitForTimeout(500);
  check('rental brochure: a changed price is an edit to rent', ((o.saves[0] || {}).p_changes || []).map(c => [c.field, c.new_value]), [['rent', 9800]]);
  await o.ctx.close();
  // a longer Features list makes its own room (fit.js): two columns, then a shallower banner photo; past that the warning says so
  const room = async n => {
    const rows = rowsFor(), c = rows.properties[0].core;
    c.interiorFeatures = Array.from({ length: n - 1 }, (_, i) => 'Feature number ' + (i + 1)); c.facts.interiorFeatures = rec(c.interiorFeatures, 'DE');
    const t = await open(browser, { path: BRO, rows });
    const got = await t.page.evaluate(() => { const i = document.querySelector('.info'), f = i.querySelector('.info-feats'), foot = i.querySelector('.info-qr').getBoundingClientRect(), pg = i.closest('.page').getBoundingClientRect();
      return [f.children.length, f.classList.contains('two'), f.scrollHeight <= f.clientHeight + 1, document.querySelector('#warnFeats').hidden, foot.bottom < pg.bottom]; });
    await t.ctx.close(); return got;
  };
  check('brochure: three features with a price and a QR all print', await room(3), [3, true, true, true, true]);
  check('brochure: fourteen features all print', await room(14), [14, true, true, true, true]);
  check('brochure: a list no page could hold still says so', (await room(40)).slice(0, 4), [40, true, false, false]);
  // photos but none on the banner: the page prints from its text, so the columns and the type are the printed page's, and the empty banner makes room on screen
  const bare = async (n, blurb) => {
    const rows = rowsFor(), c = rows.properties[0].core;
    c.interiorFeatures = Array.from({ length: n - 1 }, (_, i) => 'Feature number ' + (i + 1)); c.facts.interiorFeatures = rec(c.interiorFeatures, 'DE');
    c.description = (typeof blurb === 'string' ? blurb : 'A made-up home. '.repeat(blurb)).trim(); c.facts.description = rec(c.description, 'Asana');   // the listing's own words win over the saved ones
    rows.documents = [{ property_id: 'p1', tool: 'brochure', version: 2, state: { images: ['01', '02', '03'].map((n, i) => ({ id: i + 1, path: 'Photos/Edited/' + n + '.jpg', role: i ? 'gallery' : 'hero', name: n + '.jpg' })) } }];
    const t = await open(browser, { path: BRO, rows }), look = () => t.page.evaluate(() => { const i = document.querySelector('.info'), f = i.querySelector('.info-feats'), b = i.querySelector('.info-blurb');
      return { words: b.textContent.length, top: i.className, two: f.classList.contains('two'), pt: b.style.fontSize, fits: [f, b].every(e => e.scrollHeight <= e.clientHeight + 1), warn: !document.querySelector('#warnFeats').hidden || !document.querySelector('#warnBlurb').hidden, h: i.querySelector('.info-tr').offsetHeight }; });
    const screen = await look(); await t.page.emulateMedia({ media: 'print' }); const print = await look(); await t.ctx.close(); return { screen, print };
  };
  const few = await bare(12, 60), many = await bare(3, 2);
  const wide = await bare(3, 'https://example.com/' + 'a'.repeat(160));
  check('brochure, no banner photo: an address too wide for its column still says it is clipped', wide.screen.warn, true);
  check('brochure, no banner photo: the long blurb is really on the page', few.screen.words > 900, true);
  check('brochure, no banner photo: twelve features and a long blurb print in one column at full size, and the screen shows the same', [few.screen, few.print].map(x => [x.top, x.two, x.pt, x.fits, x.warn]), Array(2).fill(['info no-top', false, '10.5pt', true, false]));
  check('...the empty banner stays on screen to drop a photo on, shallower, and never prints', [few.screen.h > 0 && few.screen.h < many.screen.h, few.print.h], [true, 0]);
  // the team's shared account uses the pieces, it doesn't make them (0019, Matt 11-02)
  o = await open(browser, { path: BRO, members: [{ name: 'Team (shared)', initials: 'GVC', role: 'shared' }] });
  check('brochure: the shared account is read only, no Make PDF', [!!(await o.page.$('#btnPiecePdf')), !!(await o.page.$('#btnPieceSave')), /Read only/.test(await text(o.page, '#pieceBar'))], [false, false, true]);
  await o.ctx.close();

  // an unknown job, a hostile job, and the standalone tool
  o = await open(browser, { path: '/tools/brochure/?listing=nope' });
  check('brochure: unknown job', /No job called "nope"/.test(await text(o.page, '#pieceBar')), true);
  await o.ctx.close();
  o = await open(browser, { path: '/tools/brochure/?listing=evil' });
  await o.page.waitForTimeout(300);
  check('brochure: hostile job text never runs', await o.page.evaluate(() => window.__xss || 0), 0);
  await o.ctx.close();
  o = await open(browser, { path: '/tools/brochure/?pitch=12-sample-ln-2026-10-01' });
  check('brochure: not made from a pitch', /isn't made from a pitch/.test(await text(o.page, '#pieceBar')), true);
  await o.ctx.close();
  o = await open(browser, { path: '/tools/brochure/' });
  check('brochure: standalone has no job mode', await o.page.evaluate(() => [!!window.GVC_PIECEMODE, !!document.getElementById('pieceBar')]), [false, false]);
  await o.ctx.close();

  // review fixes: saved ids never handed to another photo; saved plan labels survive a Save sheet before Drive is in
  const SAVED2 = { property_id: 'p1', tool: 'brochure', version: 4, state: {
    images: [{ id: 1, path: 'Photos/Edited/03.jpg', role: 'info-top', name: '03.jpg' }, { id: 2, path: 'Photos/Edited/01.jpg', role: 'exclude', name: '01.jpg' }],
    floorplans: [{ id: 5, path: 'Floorplan/v2/Level 2 v2.jpg', label: 'Upper floor', zoom: 1.4, tx: 3, ty: 0 }],
    gallery: [{ rows: [{ cells: [{ id: 1 }] }] }] } };
  // the day it was made is New York's, wherever the device is: a minute into New York's today, and the minute before it
  { const MK = require('../assets/js/markets.js'), today = MK.nyDay(), noon = Date.parse(today + 'T12:00:00Z'); let at = noon - 12 * 36e5; while (MK.nyDay(at) !== today) at += 36e5;
    const said = [];
    for (const zone of ['Pacific/Midway', 'Pacific/Kiritimati']) for (const made of [at + 6e4, at - 6e4]) {
      const iso = new Date(made).toISOString(); o = await open(browser, { path: BRO, zone, documents: [Object.assign({}, SAVED2, { built_at: iso, built_from: { v: 2, tool: 'brochure', facts: { price: 4750000 }, agents: ['john-gasdaska'], photos: [], plans: [] }, output: { name: 'Brochure.pdf', url: 'https://drive.google.com/file/d/BR/view', madeAt: iso, via: 'helper' } })] });
      const line = await text(o.page, '#pieceState'); said.push(/Made today/.test(line) || (/Made [A-Z][a-z]{2} (\d+)/.exec(line) || [0, line])[1]); await o.ctx.close();
    }
    const before = String(+MK.nyDay(at - 6e4).slice(8)); check('made today: New York\'s day, on a device far from it', said, [true, before, true, before]); }
  o = await open(browser, { path: BRO, documents: [SAVED2] });
  s = await pstate(o.page);
  const byName = n => s.images.filter(i => i.name === n)[0] || {};
  check('brochure: a new hero never takes a saved photo\'s id', [byName('03.jpg').id, byName('03.jpg').role, byName('01.jpg').id, byName('01.jpg').role, byName('02.jpg').id !== 1 && byName('02.jpg').id !== 2],
    [1, 'info-top', 2, 'exclude', true]);
  check('brochure: ids are all different', new Set(s.images.map(i => i.id).concat(s.floorplans.map(f => f.id))).size, s.images.length + s.floorplans.length);
  check('brochure: a saved plan keeps its label and crop', s.floorplans.filter(f => f.name === 'Level 2 v2.jpg').map(f => [f.id, f.label, f.zoom, f.tx]), [[5, 'Upper floor', 1.4, 3]]);
  await o.ctx.close();
  o = await open(browser, { path: BRO, documents: [SAVED2], drive: { slow: 'Floorplan/v2/Level 1 v2.jpg' } });
  await o.page.click('#btnPieceSave');
  await o.page.waitForTimeout(400);
  check('brochure: a plan Drive did not bring in keeps its saved label in the draft', ((o.pieces[0] || {}).p_state || {}).floorplans.map(f => [f.id, f.label]).sort(), [[5, 'Upper floor']]);
  await o.ctx.close();
  o = await open(browser, { path: BRO, documents: [SAVED2], drive: { state: 'prompt' }, helperDown: true });
  await o.page.click('#btnPieceSave');
  await o.page.waitForTimeout(400);
  const kept = (o.pieces[0] || {}).p_state || {};
  check('brochure: with Drive not connected, a draft keeps the saved photos and plans', [(kept.images || []).map(i => i.id), (kept.floorplans || []).map(f => [f.id, f.label])], [[1, 2], [[5, 'Upper floor']]]);
  await o.ctx.close();
  o = await open(browser, { path: BRO, members: [{ name: 'Team', initials: 'T', role: 'team' }] });
  check('brochure: team read-only covers the rows Drive filled in', await o.page.evaluate(() => [...document.querySelectorAll('#editor .fp-label, #editor input[type=range]')].every(e => e.readOnly || e.disabled)), true);
  await o.ctx.close();
  o = await open(browser, { path: '/tools/brochure/?pitch=12-sample-ln-2026-10-01' });
  check('brochure: a pitch address never shows the property bar or reads saved work', await o.page.$eval('#propBar', e => getComputedStyle(e).display), 'none');
  await o.ctx.close();
  }

  /* ---------- the Postcards from a job ---------- */
  if (part(1)) {
  o = await open(browser, { path: PCL, prefix: 'Just Listed Postcard' });
  await o.page.evaluate(() => localStorage.setItem('gvc.postcard.state', JSON.stringify({ headline: 'From this browser' })));
  s = await pstate(o.page);
  check('postcard listed: the bar', /^Just Listed postcard for 100 Example St · 4A/.test(await text(o.page, '#pieceBar .jb-t')), true);
  check('postcard listed: from the job', [s.kind, s.address, s.unit, s.town, s.price, s.agents, s.headline], ['sale', '100 Example St', '4A', 'Testville', '4500000', ['john-gasdaska'], '']);
  check('postcard: two photos, hero first', [s.photos.length, o.T && (await o.page.evaluate(() => window.__driveLog.read.slice(0, 2)))], [2, ['Photos/Edited/02.jpg', 'Photos/Edited/01.jpg']]);
  check('postcard: kind and address are the job\'s', await o.page.evaluate(() => [document.querySelector('#kindPick button').disabled, document.querySelector('#fAddress').readOnly]), [true, true]);
  check('postcard: the price is Elliman\'s: disabled, with its line', await o.page.evaluate(() => [document.querySelector('#fPrice').disabled, (document.querySelector('#fPrice').closest('.field').querySelector('[data-fact-lock]') || {}).textContent]),
    [true, 'Price comes from Elliman. Change it there first; the sheet shows the job\'s value.']);
  await typeIn(o.page, '#fHeadline', 'Open Sunday');
  await o.page.click('#btnPieceSave');
  await o.page.waitForTimeout(500);
  check('postcard: its own words save; nothing goes to the job', o.saves.length, 0);
  check('postcard: its own words kept with the card, photos by path', [o.pieces[0] && o.pieces[0].p_tool, o.pieces[0] && o.pieces[0].p_state.headline, noData(o.pieces[0] && o.pieces[0].p_state),
    (o.pieces[0] && o.pieces[0].p_state.photos || []).map(p => p.path)], ['postcard-listed', 'Open Sunday', true, ['Photos/Edited/02.jpg', 'Photos/Edited/01.jpg']]);
  check('postcard: this browser\'s saved card untouched', await o.page.evaluate(() => localStorage.getItem('gvc.postcard.state')), JSON.stringify({ headline: 'From this browser' }));
  const pcp = await payload(o);
  check('postcard: what prints is the listed card with two inline photos', [pcp.state.photos.length, /data:image/.test(JSON.stringify(pcp.state))], [2, true]);
  check('postcard: built_from', [pcp.builtFrom.tool, pcp.builtFrom.photos.length, pcp.builtFrom.facts.price], ['postcard-listed', 2, 4500000]);
  await o.page.click('#btnPiecePdf');
  await o.page.waitForTimeout(500);
  check('postcard: Make PDF asks for the listed card', o.asks.map(a => [a.tool, a.property_id]), [['postcard-listed', 'p1']]);
  check('postcard: no page errors', o.errors, []);
  await o.ctx.close();

  // a listing only the library holds: its price is editable and saves to the job as a form entry, never Matt's
  o = await open(browser, { path: '/tools/postcard/?listing=5-library-ln', prefix: 'Just Listed Postcard' });
  check('postcard on a library-only listing: price editable, no lock line', await o.page.evaluate(() => [document.querySelector('#fPrice').disabled, !!document.querySelector('[data-fact-lock]')]), [false, false]);
  await typeIn(o.page, '#fPrice', '1,150,000');
  await o.page.click('#btnPieceSave');
  await o.page.waitForTimeout(500);
  const ls = (o.saves[0] || {});
  check('postcard on a library-only listing: the price goes to the job, logged on the Postcard', (ls.p_changes || []).map(c => [c.field, c.new_value, c.note]), [['price', 1150000, 'on the Postcard']]);
  check('postcard on a library-only listing: a form entry, core the edit, never Matt', [ls.p_set.core.price, ls.p_set.core.facts.price.source, 'Matt' in ls.p_set.core.facts.price.bySource], [1150000, 'form', false]);
  await o.ctx.close();

  // Just Sold: DE's closing price when it has one; no price goes back to the job
  const soldRows = rowsFor(); soldRows.properties[0].core.closePrice = 4300000; soldRows.properties[0].stage = 'Sold';
  o = await open(browser, { path: PCL + '&card=sold', rows: soldRows, prefix: 'Just Sold Postcard' });
  s = await pstate(o.page);
  check('postcard sold: the closing price', [s.kind, s.price, /^Just Sold postcard/.test(await text(o.page, '#pieceBar .jb-t'))], ['sold', '4300000', true]);
  await o.page.click('#btnPieceSave');
  await o.page.waitForTimeout(400);
  check('postcard sold: its own record, nothing saved to the job', [o.pieces[0] && o.pieces[0].p_tool, o.saves.length], ['postcard-sold', 0]);
  await o.ctx.close();
  o = await open(browser, { path: PCL + '&card=sold', prefix: 'Just Sold Postcard' });
  check('postcard sold before DE has a closing price: said', /no closing price/.test(await text(o.page, '#pieceBar')), true);
  await o.ctx.close();
  // a saved card's crops come back for the same photo
  o = await open(browser, { path: PCL, documents: [{ property_id: 'p1', tool: 'postcard-listed', version: 2, state: { headline: 'Kept', photos: [{ path: 'Photos/Edited/01.jpg', x: 10, y: 90 }] } }] });
  s = await pstate(o.page);
  check('postcard: saved words and crops come back', [s.headline, s.photos[1] && [s.photos[1].x, s.photos[1].y]], ['Kept', [10, 90]]);
  await o.ctx.close();
  o = await open(browser, { path: '/tools/postcard/' });
  check('postcard: standalone has no job mode', await o.page.evaluate(() => !!window.GVC_PIECEMODE), false);
  await o.ctx.close();
  }

  /* ---------- the Seller pitch from a listing and from a pitch ---------- */
  if (part(2)) {
  o = await open(browser, { path: '/tools/seller-package/?listing=100-example-st-4a', prefix: 'Seller Package' });
  s = await pstate(o.page);
  check('seller on a listing: the bar', /^Seller Package for 100 Example St · 4A/.test(await text(o.page, '#pieceBar .jb-t')), true);
  check('seller on a listing: subject facts, comps, market', [s.address, s.beds, s.sqft, s.city, s.comps.length, s.comps[0].address, s.market, s.agents],
    ['100 Example St, Residence 4A', '3', '1800', 'Testville', 1, '14 Example St', 'nj', ['john-gasdaska']]);
  check('seller on a listing: photos from the picks', s.photos.length, 3);
  check('seller: Make the map opens Map Studio for this job', await o.page.$eval('#makeMap', a => a.getAttribute('href')), '../map-studio/?listing=100-example-st-4a');
  check('seller: no label in the facts list runs into its value', await o.page.$$eval('.jf .jl', e => e.filter(l => { const r = document.createRange(), v = l.parentElement.querySelector('.jv'); r.selectNodeContents(l); const a = r.getBoundingClientRect(), b = v.getBoundingClientRect(); return b.left - a.right < 6 && b.top < a.bottom - 2; }).map(l => l.textContent)), []);
  await typeIn(o.page, '[data-f="priceMid"]', '4,350,000');
  await o.page.click('#btnPieceSave');
  await o.page.waitForTimeout(500);
  check('seller on a listing: the price band saves to the job', o.saves.map(x => [x.p_table, x.p_changes.map(c => [c.field, c.new_value, c.note])]),
    [['properties', [['priceMid', 4350000, 'on the Seller Package']]]]);
  check('seller on a listing: the draft is on the listing, paths only', [o.pieces[0] && o.pieces[0].p_table, o.pieces[0] && o.pieces[0].p_tool, noData(o.pieces[0] && o.pieces[0].p_state)], ['properties', 'seller', true]);
  check('seller: no page errors', o.errors, []);
  await o.ctx.close();

  const PITCH = '/tools/seller-package/?pitch=12-sample-ln-2026-10-01';
  const mapDoc = { pitch_id: 'q1', tool: 'pitch-map', version: 1, state: {}, built_from: { v: 2, tool: 'pitch-map', facts: {} },
    output: { path: 'Marketing/Pitch/Map - 12 Sample Ln - 2026-10-20.png', name: 'Map - 12 Sample Ln - 2026-10-20.png', via: 'helper', modified: '2026-10-20T10:00:00.000Z' } };
  o = await open(browser, { path: PITCH, documents: [mapDoc], prefix: 'Seller Package',
    helperReply: { ok: true, path: 'Marketing/Pitch/Seller Package - 12 Sample Ln - 2026-10-22.pdf', name: 'Seller Package - 12 Sample Ln - 2026-10-22.pdf', size: 1, modified: '2026-10-22T15:00:00.000Z', url: null, pages: 12, archived: null } });
  s = await pstate(o.page);
  check('seller on a pitch: the bar points at the pitch page', [/^Seller Package for 12 Sample Ln/.test(await text(o.page, '#pieceBar .jb-t')), await o.page.$eval('#pieceBar [data-back]', a => a.getAttribute('href'))],
    [true, '../../workspace/job/?pitch=12-sample-ln-2026-10-01']);
  check('seller on a pitch: facts from the pitch, Asana\'s agents flagged', [s.address, s.priceMid, s.comps.length, /Agents not confirmed on the pitch/.test(await text(o.page, '#pieceBar'))], ['12 Sample Ln', '1900000', 1, true]);
  check('seller on a pitch: photos from its Photos folder only, never loose files', [s.photos.map(p => p.name), await o.page.evaluate(() => window.__driveLog.read.indexOf('img.jpg'))], [['back.jpg', 'front.jpg'], -1]);
  check('seller on a pitch: the map from the map record\'s file', [!!s.map, s.map && s.map.name], [true, 'Map - 12 Sample Ln - 2026-10-20.png']);
  await typeIn(o.page, '[data-f="beds"]', '4');
  await o.page.click('#btnPiecePdf');
  await o.page.waitForTimeout(800);
  check('seller on a pitch: a fact saves to the pitch', o.saves.map(x => [x.p_table, x.p_id, x.p_changes.map(c => c.field)]), [['pitches', 'q1', ['beds']]]);
  check('seller on a pitch: the helper is asked with the pitch', o.asks.map(a => [a.pitch_id, a.property_id, a.tool]), [['q1', undefined, 'seller']]);
  const pb = await payload(o);
  check('seller on a pitch: built from the pitch with the map it prints', [pb.builtFrom.map && pb.builtFrom.map.path, pb.builtFrom.photos.length, !!pb.state.map],
    ['Marketing/Pitch/Map - 12 Sample Ln - 2026-10-20.png', 2, true]);
  check('seller on a pitch: no page errors', o.errors, []);
  await o.ctx.close();
  // the monthly costs on the deck: the ones this home has, named and timed as the Showsheet does (Matt, 2026-12-21)
  const deckCosts = async (market, propertyType) => {
    const rows = rowsFor(), r = rows.properties[0], c = r.core;
    r.market = market; c.propertyType = propertyType;
    [['maintenance', 3000], ['commonCharges', 900], ['taxesMonthly', 1200]].forEach(([k, n]) => { c[k] = n; if (c.facts) c.facts[k] = { value: n, source: 'DE', bySource: { DE: n } }; });
    const x = await open(browser, { path: '/tools/seller-package/?listing=100-example-st-4a', rows });
    const got = await x.page.evaluate(() => [[...document.querySelectorAll('.spec')].map(e => e.textContent.trim()).filter(t => /Maint|charges|taxes|HOA/i.test(t)),
      [...document.querySelectorAll('[data-cost]')].filter(e => !e.hidden && getComputedStyle(e).display !== 'none').map(e => e.querySelector('label').textContent)]);
    const errs = x.errors.slice(); await x.ctx.close(); return got.concat([errs]);
  };
  check('seller deck: a New York co-op prints its maintenance', await deckCosts('NYC', 'Co-op'), [['Maintenance$3,000 / mo'], ['Maintenance / mo'], []]);
  check('seller deck: a Condop the same', await deckCosts('NYC', 'Cond-op'), [['Maintenance$3,000 / mo'], ['Maintenance / mo'], []]);
  check('seller deck: a New York condo, both by the month', await deckCosts('NYC', 'Condo'), [['Common charges$900 / mo', 'Real estate taxes$1,200 / mo'], ['Common charges / mo', 'Real estate taxes / mo'], []]);
  check('seller deck: a New Jersey house, its taxes by the year', await deckCosts('NJ', 'Single Family Home'), [['Property taxes$14,400 / yr', 'HOA$900 / mo'], ['HOA / mo', 'Property taxes / mo (prints yearly)'], []]);
  // Florida: the New Jersey wording, said
  const flRows = rowsFor(); flRows.properties[0].market = 'FL';
  o = await open(browser, { path: '/tools/seller-package/?listing=100-example-st-4a', rows: flRows });
  check('seller in Florida: New Jersey wording, said', [(await pstate(o.page)).market, /Florida has no wording of its own/.test(await text(o.page, '#pieceBar'))], ['fl', true]);
  await o.ctx.close();
  o = await open(browser, { path: BRO, documentsFail: true });
  check('brochure: records that can\'t be read say so, never "Saved by hand"', await text(o.page, '#pieceState'), 'Its record couldn\'t be read');
  await o.ctx.close();

  o = await open(browser, { path: '/tools/seller-package/' });
  check('seller: standalone has no job mode', await o.page.evaluate(() => !!window.GVC_PIECEMODE), false);
  const deckOf = () => o.page.evaluate(() => { const t = k => document.querySelector('.pg[data-key="' + k + '"]').textContent; return {
    on: [...document.querySelectorAll('#marketPick .on, #marketPick [aria-pressed="true"]')].map(b => b.dataset.market)[0], plan: /StreetEasy/.test(t('plan')) ? 'nyc' : /MLS syndication/.test(t('plan')) ? 'nj' : '',
    films: document.querySelectorAll('.vid').length, foot: document.querySelector('#pages').textContent.match(/(Florida|New York|New Jersey) \u00b7 /) && RegExp.$1, shore: !!document.querySelector('#pages img[src*="img/nj/stock"], #pages img[src*="marli-drone"]') }; });
  await o.page.evaluate(() => { document.querySelector('#marketPick [data-market="fl"]').click(); });
  await o.page.waitForTimeout(400);
  check('seller: the Florida button: New Jersey\'s wording, no films, Florida first, no New Jersey photo', await deckOf(), { on: 'fl', plan: 'nj', films: 0, foot: 'Florida', shore: false });
  const hasVideos = () => o.page.evaluate(() => !!document.querySelector('.pg[data-key="videos"]'));
  check('seller: with no film the Videos page is left out; ticking one brings it back', [await hasVideos(), await o.page.evaluate(() => { const s = window.__piece.state; s.videos = ['none']; const b = document.querySelector('#vidPickNj input'); b.click(); return new Promise(r => setTimeout(() => r(!!document.querySelector('.pg[data-key="videos"]')), 400)); })], [false, true]);
  await o.page.evaluate(() => { window.__piece.state.videos = null; });
  check('seller: the panel says there are no Florida films', /no Florida films yet/.test(await o.page.$eval('#vidMode', e => e.textContent)), true);
  await o.page.evaluate(() => { document.querySelector('#marketPick [data-market="nyc"]').click(); const s = document.querySelector('[data-f="state"]'); s.value = 'FL'; s.dispatchEvent(new Event('input', { bubbles: true })); });
  await o.page.waitForTimeout(400);
  check('seller: typing FL lands on Florida, never New York\'s wording', [(await deckOf()).on, (await deckOf()).plan], ['fl', 'nj']);
  check('seller: a deck saved before the button: Florida by its State or its agent; the others as they were', await o.page.evaluate(() => [{ market: 'nj', state: 'FL' }, { market: 'nyc', version: 'nicole-melveney' }, { market: 'nj', state: 'NJ' }, { market: 'nyc', state: 'NY' }, { market: 'xx' }]
    .map(s => window.__piece.sanitize(s).market)), ['fl', 'fl', 'nj', 'nyc', 'nyc']);
  const pickFor = (st, version) => o.page.evaluate(([st, version]) => { const s = document.querySelector('[data-f="state"]'); s.value = st; s.dispatchEvent(new Event('input', { bubbles: true }));
    const v = document.getElementById('versionPick'); v.value = version; v.dispatchEvent(new Event('change')); return window.__piece.state.market; }, [st, version]);
  check('seller: a Florida agent leaves a New York or New Jersey home alone, and moves a deck with no State', [await pickFor('NY', 'nicole-melveney'), await pickFor('NJ', 'nicole-melveney'), await pickFor('', 'nicole-melveney')], ['nyc', 'nj', 'fl']);
  check('seller: opening an old saved deck of a Florida home gives Florida', await o.page.evaluate(() => { const s = document.querySelector('[data-f="state"]'); s.value = 'FL'; s.dispatchEvent(new Event('input', { bubbles: true }));
    window.__piece.LIBRARY.setDoc({ market: 'nj' }); return window.__piece.state.market; }), 'fl');
  check('seller: a Florida deck never says every New Jersey listing', /every New Jersey listing/.test(await o.page.$eval('#pages', e => e.textContent)), false);
  await o.ctx.close();
  }

  /* ---------- Map Studio for a pitch ---------- */
  if (part(3)) {
  const mapPage = async (opts) => {
    const x = await open(browser, Object.assign({ path: '/tools/map-studio/?pitch=12-sample-ln-2026-10-01',
      helperReply: { ok: true, path: 'Marketing/Pitch/Map - 12 Sample Ln - 2026-10-22.png', name: 'Map - 12 Sample Ln - 2026-10-22.png', size: 48, modified: '2026-10-22T15:00:00.000Z', url: null, archived: null } }, opts));
    x.geo = [];
    await x.page.route('https://api.mapbox.com/**', r => { x.geo.push(r.request().url()); r.fulfill({ status: 200, contentType: 'application/json', body: '{"features":[]}' }); });
    await x.page.waitForFunction(() => window.GVC_MAPJOB && window.GVC_MAPJOB.ready, null, { timeout: 15000 }).catch(() => {});
    return x;
  };
  o = await mapPage({});
  check('map: the bar names the pitch', /^Map for 12 Sample Ln/.test(await text(o.page, '#mapJobBar')), true);
  check('map: the subject and comps listed, read-only', await o.page.$eval('#addresses', t => [t.value, t.readOnly]), ['12 Sample Ln\n14 Sample Ln', true]);
  check('map: the owner saves to the pitch', await text(o.page, '#export'), 'Save map to the pitch');
  await o.page.fill('#token', 'pk.test');
  await o.page.$eval('#token', t => t.dispatchEvent(new Event('change')));
  await o.page.evaluate(() => window.__mapStudio.build());
  await o.page.waitForTimeout(600);
  check('map: looked for in the pitch\'s town, near Monmouth County', [o.geo.length, /q=12%20Sample%20Ln%2C%20Testville%2C%20NJ/.test(o.geo[0] || ''), /proximity=-74\.064,40\.347/.test(o.geo[0] || '')], [2, true, true]);
  check('map: the token remembered on this computer', await o.page.evaluate(() => localStorage.getItem('gvc.mapStudio.token')), 'pk.test');
  // the finished picture goes to the helper, then onto the pitch's record
  await o.page.evaluate(() => { const c = document.createElement('canvas'); c.width = 4; c.height = 4; window.__downloads = 0; return window.__mapExport(c, () => { window.__downloads++; }); });
  await o.page.waitForTimeout(300);
  const mh = o.helper[0] || { body: {} };
  check('map: Save map sends a PNG for the pitch', [mh.body.tool, mh.body.pitchId, /^data:image\/png;base64,/.test(mh.body.image || '')], ['pitch-map', 'q1', true]);
  const mp = o.pieces[0] || {};
  check('map: recorded on the pitch with the addresses mapped', [mp.p_table, mp.p_tool, mp.p_built_from && mp.p_built_from.facts.mapAddresses, mp.p_output && mp.p_output.name],
    ['pitches', 'pitch-map', ['12 Sample Ln', '14 Sample Ln'], 'Map - 12 Sample Ln - 2026-10-22.png']);
  check('map: said, nothing downloaded', [/Saved to Drive: Map - 12 Sample Ln/.test(await text(o.page, '#mapJobMsg')), await o.page.evaluate(() => window.__downloads)], [true, 0]);
  check('map: no page errors', o.errors.filter(e => !/mapbox/i.test(e)), []);
  await o.ctx.close();
  o = await mapPage({ helperDown: true });
  await o.page.evaluate(() => { const c = document.createElement('canvas'); window.__downloads = 0; return window.__mapExport(c, () => { window.__downloads++; }); });
  await o.page.waitForTimeout(300);
  check('map: helper down → downloaded as today, said, nothing recorded', [await o.page.evaluate(() => window.__downloads), /downloaded/.test(await text(o.page, '#mapJobMsg')), o.pieces.length], [1, true, 0]);
  await o.ctx.close();
  o = await mapPage({ members: [{ name: 'Team', initials: 'T', role: 'team' }] });
  await o.page.evaluate(() => { const c = document.createElement('canvas'); window.__downloads = 0; return window.__mapExport(c, () => { window.__downloads++; }); });
  check('map: a teammate exports as today, nothing saved', [await text(o.page, '#export'), await o.page.evaluate(() => window.__downloads), o.helper.length], ['⬇ Export static image (PNG)', 1, 0]);
  await o.ctx.close();
  o = await mapPage({ path: '/tools/map-studio/' });
  await o.page.evaluate(() => localStorage.setItem('gvc.mapStudio.token', 'pk.remembered'));
  await o.page.reload({ waitUntil: 'networkidle' });
  check('map: standalone untouched (no bar, no remembered token, Manhattan)', await o.page.evaluate(() => [!!document.getElementById('mapJobBar'), document.getElementById('token').value, typeof window.__mapRecords]),
    [false, '', 'undefined']);
  await o.ctx.close();

  /* review fixes (Tasks 9-12) */
  o = await open(browser, { path: PCL, prefix: 'Just Listed Postcard' });
  await o.page.evaluate(() => { const s = JSON.parse(JSON.stringify(window.__piece.state)); s.photos.reverse(); s.photos[0].x = 11; window.__piece.set(s); });
  await o.page.click('#btnPiecePdf');
  await o.page.waitForTimeout(700);
  const mm = await payload(o);
  check('postcard: Make main records the photos in their new order, crops on the right file', [mm.builtFrom.photos.map(p => p.path),
    ((o.pieces[0] || {}).p_state || {}).photos && o.pieces[0].p_state.photos.map(p => [p.path, p.x])],
    [['Photos/Edited/01.jpg', 'Photos/Edited/02.jpg'], [['Photos/Edited/01.jpg', 11], ['Photos/Edited/02.jpg', 50]]]);
  await o.ctx.close();
  o = await open(browser, { path: '/tools/seller-package/?listing=100-example-st-4a', prefix: 'Seller Package' });
  await o.page.evaluate(() => { const s = JSON.parse(JSON.stringify(window.__piece.state)); s.photos[2].role = 'exclude'; window.__piece.set(s); });
  check('seller: an unused photo is recorded, flagged', (await payload(o)).builtFrom.photos.map(p => !!p.excluded), [false, false, true]);
  await o.ctx.close();
  const commaRows = rowsFor(); commaRows.pitches[0].core.comps = [{ address: '7 Elm St, Red Bank' }];
  o = await mapPage({ rows: commaRows });
  check('map: a comp with its town looks there, not as a unit', await o.page.evaluate(() => window.__mapRecords().map(r => [r.number, r.street, r.unit, r.place])),
    [['12', 'Sample Ln', '', 'Testville, NJ'], ['7', 'Elm St', '', 'Red Bank, NJ']]);
  await o.ctx.close();
  }

  /* ---------- Slice 6: the For Sale sign from a job ---------- */
  if (part(4)) {
  const SGP = '/tools/signage/?listing=100-example-st-4a';
  o = await open(browser, { path: SGP, prefix: 'For Sale Sign',
    helperReply: { ok: true, path: 'Marketing/Signage/For Sale Sign - 100 Example St 4A - 2026-10-22.pdf', name: 'For Sale Sign - 100 Example St 4A - 2026-10-22.pdf', size: 9, modified: '2026-10-22T15:00:00.000Z', url: null, pages: 1, archived: null } });
  s = await pstate(o.page);
  check('sign from a job: the bar', /^For Sale sign for 100 Example St · 4A/.test(await text(o.page, '#pieceBar .jb-t')), true);
  check('sign from a job: For Sale, the job\'s agents, the DE link, NJ', [s.kind, s.agents, s.qrUrl, s.market], ['for-sale', ['john-gasdaska'], 'https://www.elliman.com/new-jersey/100-example-st/9001', 'nj']);
  check('sign from a job: kind, market and QR are the job\'s', await o.page.evaluate(() => [document.querySelector('#kindPick button').disabled, document.querySelector('#fQr').readOnly]), [true, true]);
  const says = await text(o.page, '#pieceFacts');
  check('sign from a job: the panel says where its words come from, and nothing of facts or photos', [/The agents, the QR link and the office number come from this listing\./.test(says), /photo|a fact in the sections|Lists come/i.test(says)], [true, false]);
  check('sign from a job: no photos read', await o.page.evaluate(() => window.__driveLog.read.length), 0);
  await o.page.click('#btnPiecePdf');
  await o.page.waitForTimeout(700);
  check('sign: Make PDF asks for the sign', o.asks.map(a => [a.tool, a.property_id]), [['signage', 'p1']]);
  const sp = await payload(o);
  check('sign: what prints, and built_from with the agents and link', [sp.state.kind, sp.builtFrom.tool, sp.builtFrom.agents, sp.builtFrom.listingUrl],
    ['for-sale', 'signage', ['john-gasdaska'], 'https://www.elliman.com/new-jersey/100-example-st/9001']);
  check('sign: no page errors', o.errors, []);
  await o.ctx.close();
  o = await open(browser, { path: '/tools/signage/' });
  check('sign: standalone has no job mode', await o.page.evaluate(() => !!window.GVC_PIECEMODE), false);
  await o.ctx.close();
  }

  /* ---------- a photo that may be virtually staged: asked, answered, kept ---------- */
  if (part(5)) {
  const STAGED = 'Photos/4 Virtual Staged/den.jpg';
  const shots = async pg => pg.evaluate(() => [...document.querySelectorAll('#imgList .img-row, #photoList .ph-row')].map(r => { const a = r.querySelector('.vs-ask'); return [r.querySelector('.img-name, i').textContent, a.classList.contains('open'), a.textContent]; }));
  const answer = async (pg, name, words) => { await pg.evaluate(([n, w]) => { const r = [...document.querySelectorAll('#imgList .img-row, #photoList .ph-row')].find(x => x.querySelector('.img-name, i').textContent === n); [...r.querySelectorAll('.vs-ask button')].find(b => b.textContent === w).click(); }, [name, words]); await pg.waitForTimeout(300); };
  for (const [tool, path, key, frame] of [['brochure', BRO, 'images', '.cv'], ['seller', '/tools/seller-package/?listing=100-example-st-4a', 'photos', '.fcv-ph'], ['postcard-listed', '/tools/postcard/?listing=100-example-st-4a', 'photos', '.pc-photos']]) {
    const rows = rowsFor(); Object.assign(rows.properties[0], { photo_hero: STAGED, photo_order: [STAGED, 'Photos/Edited/01.jpg'] });
    const words = pg => pg.$$eval(frame + ' .vs-cap', x => x.map(c => c.textContent));
    const kept = (list, name) => (list.find(p => p.name === name) || {}).staged;
    o = await open(browser, { path, rows, prefix: tool });
    check(tool + ': a photo from a staged folder is asked about, a plain one only offered', await shots(o.page),
      [['den.jpg', true, 'This photo is in a folder of staged photos. Is it virtually staged?Yes, stagedNo'], ['01.jpg', false, 'Mark as virtually staged']]);
    check(tool + ': unanswered prints no words, and the desktop app stops and says which photo', [await words(o.page), /^Is "den\.jpg" virtually staged\?/.test((await payload(o)).why || '')], [[], true]);
    await answer(o.page, 'den.jpg', 'Yes, staged');
    check(tool + ': answered yes, the page says so at once', [await words(o.page), (await shots(o.page))[0].slice(1)], [['Virtually staged'], [false, 'Prints \u201cVirtually staged\u201d on this photo.Change']]);
    await o.page.click('#btnPieceSave'); await o.page.waitForTimeout(500);
    check(tool + ': the answer is saved with the piece', kept(o.pieces[0].p_state[key], 'den.jpg'), 'yes');
    const docs = o.T.documents; await o.ctx.close();

    const again = Object.assign(rowsFor(), { documents: docs }); Object.assign(again.properties[0], { photo_hero: STAGED, photo_order: [STAGED, 'Photos/Edited/01.jpg'] });
    o = await open(browser, { path, rows: again, prefix: tool });
    check(tool + ': reopened, the photo still says so', [await words(o.page), (await shots(o.page))[0][1]], [['Virtually staged'], false]);
    const pay = await payload(o);
    check(tool + ': the desktop app is given the answer', [pay.why, kept(pay.state[key], 'den.jpg')], [undefined, 'yes']);
    const pr = await o.ctx.newPage();
    await pr.goto(BASE + path.replace(/\?.*/, '?draw=1'), { waitUntil: 'networkidle' });
    await pr.evaluate(s => window.__render(s), pay.state);
    check(tool + ': and its print says so', await words(pr), ['Virtually staged']);
    await pr.close();
    await answer(o.page, 'den.jpg', 'Change');
    check(tool + ': Change asks again', (await shots(o.page))[0][1], true);
    await answer(o.page, 'den.jpg', 'No');
    await o.page.click('#btnPieceSave'); await o.page.waitForTimeout(500);
    const no = await payload(o);
    check(tool + ': "No" prints no words, is saved, and holds nothing up', [await words(o.page), kept(o.pieces[0].p_state[key], 'den.jpg'), no.why, kept(no.state[key], 'den.jpg')], [[], 'no', undefined, 'no']);
    check(tool + ': no page errors', o.errors, []);
    await o.ctx.close();

    // a file name that says it in full is the answer: labelled with nobody asked; a saved No still wins
    const NAMED = 'Photos/Edited/den-virtually-staged.jpg', named = Object.assign(rowsFor()); Object.assign(named.properties[0], { photo_hero: NAMED, photo_order: [NAMED, 'Photos/Edited/01.jpg'] });
    o = await open(browser, { path, rows: named, prefix: tool });
    const np = await payload(o);
    check(tool + ': a photo named "virtually staged" is labelled and holds nothing up', [await words(o.page), (await shots(o.page))[0][1], np.why, kept(np.state[key], 'den-virtually-staged.jpg')], [['Virtually staged'], false, undefined, 'yes']);
    await answer(o.page, 'den-virtually-staged.jpg', 'Change'); await answer(o.page, 'den-virtually-staged.jpg', 'No');
    await o.page.click('#btnPieceSave'); await o.page.waitForTimeout(500);
    const docsNo = o.T.documents; await o.ctx.close();
    const againNo = Object.assign(rowsFor(), { documents: docsNo }); Object.assign(againNo.properties[0], { photo_hero: NAMED, photo_order: [NAMED, 'Photos/Edited/01.jpg'] });
    o = await open(browser, { path, rows: againNo, prefix: tool });
    const nn = await payload(o);
    check(tool + ': a No saved for a photo named that way stays No', [await words(o.page), nn.why, kept(nn.state[key], 'den-virtually-staged.jpg')], [[], undefined, 'no']);
    await o.ctx.close();
  }
  }

  /* ---------- text with no room on the piece: the PDF is still made, and its record says what is cut off ---------- */
  if (part(6)) {
  const LONG = 'A long sentence that goes on about the home. '.repeat(60), put = (pg, x) => pg.evaluate(v => { window.__piece.set(Object.assign({}, JSON.parse(JSON.stringify(window.__piece.state)), v)); }, x);
  const whats = pay => ((pay.builtFrom || {}).cut || []).map(c => c.what);
  o = await open(browser, { path: BRO });
  const s0 = await pstate(o.page);
  let pay = await payload(o);
  check('cut: a brochure that fits records nothing', [pay.why, 'cut' in pay.builtFrom], [undefined, false]);
  await put(o.page, { features: Array.from({ length: 70 }, (x, i) => 'Feature number ' + (i + 1)).join('\n'), blurb: LONG + LONG, address: 'A Very Long Address Name Indeed '.repeat(8) });
  pay = await payload(o);
  check('cut: a brochure too full is still made, and says all three', [!!pay.state, whats(pay)], [true, ['The address on the cover runs too high, so the top of it may be hard to read.',
    'The end of the description is cut off on The Property page.', 'The last features are cut off on The Property page.']]);
  check('cut: the same three the page itself warns of', await o.page.$$eval('#warnAddr, #warnBlurb, #warnFeats', e => e.map(x => x.hidden)), [false, false, false]);
  await put(o.page, { blurb: s0.blurb, address: s0.address });   // the job's own facts back: only the features are the sheet's to save
  await o.page.click('#btnPiecePdf'); await o.page.waitForTimeout(300);
  helperMakes(o, 'brochure', 'Brochure.pdf');
  await o.page.waitForTimeout(500);
  check('cut: the bar says so once it is made', [await text(o.page, '#pieceMsg'), /^Check this PDF before you send it\. The address .* Then make it again\.$/.test(await text(o.page, '#pieceBar [data-cut]'))],
    ['Made, but not all of it fits: see above.', true]);
  check('cut: brochure, no page errors', o.errors, []);
  await o.ctx.close();

  o = await open(browser, { path: PCL });
  check('cut: a postcard that fits records nothing', 'cut' in (await payload(o)).builtFrom, false);
  await put(o.page, { message: LONG });
  check('cut: a postcard\'s long message', whats(await payload(o)).map(w => /the end( of the message)? is cut off\.$/.test(w)), [true]);
  await o.ctx.close();

  o = await open(browser, { path: '/tools/seller-package/?listing=100-example-st-4a' });
  check('cut: a seller package that fits records nothing', 'cut' in (await payload(o)).builtFrom, false);
  await put(o.page, { comps: Array.from({ length: 40 }, () => ({ address: '14 Example St', price: '4,100,000', sqft: '1,700', bb: '3/2', date: '2026-08' })) });
  check('cut: a seller package with too many comps', (await payload(o)).builtFrom.cut, [{ what: 'Comparable sales run past the page.', fix: 'Remove one, or shorten the longest address.' }]);
  await o.ctx.close();
  }

  if (process.env.PART_TIMES) console.log('  part ' + partNow + ': ' + ((Date.now() - partAt) / 1000).toFixed(1) + 's');
  await browser.close();
  console.log('\n  ' + pass + ' passed' + (failures.length ? ', ' + failures.length + ' failed' : ''));
  if (failures.length) { console.log('\n  ' + failures.join('\n\n  ') + '\n'); process.exit(1); }
  console.log();
})().catch(e => { console.log('  FAIL ' + (e.stack || e)); process.exit(1); });
