/* ============================================================
   Browser tests for the /workspace/ pages, with Supabase and the desktop
   helper mocked by request interception (made-up rows; nothing real).

     BASE=http://localhost:8080 node scripts/test-workspace.js
   ============================================================ */
'use strict';
require('./pretend-clock.js').pin('2026-12-15T17:00:00Z');   // the words below hold fixed dates, so the day is fixed too

const { chromium } = require('playwright');
const SJ = require('../assets/js/sheet-job.js');
const WHO_SEES = require('../assets/js/who-sees.js');
const BASE = process.env.BASE || 'http://localhost:8080';

let pass = 0;
const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}

const iso = d => new Date(d).toISOString();
const NOW = Date.now();
function rowsFor(over) {
  const T = {
    properties: [
      { id: 'p1', slug: '100-example-st-residence-4a', label: '100 Example St 4A', kind: 'sale', market: 'NYC', stage: 'In contract', stage_source: 'DE', version: 3,
        core: { address: '100 EXAMPLE ST', unit: '4A', neighborhood: 'Testville' }, de: { status: 'ActiveUnderContract', price: 4500000, beds: 4, baths: 4 },
        de_listing_id: '9001', drive_folder: 'GVC - New York/Building Information/100 Example St/4A', folder_state: 'linked',
        scan: { weeks: { [iso(NOW - 20 * 864e5).slice(0, 10)]: 12 }, found: { floorplan: iso(NOW - 30 * 864e5).slice(0, 10) } },
        asana_gid: '1201', asana: { gid: '1201', permalink: 'https://app.asana.com/0/1/1201', status: 'In Contract', section: 'In Contract', stageFromStatus: 'In contract',
          checklist: [{ block: 'prep', steps: [{ name: 'Create Show Sheet', done: true, doneOn: iso(NOW - 30 * 864e5).slice(0, 10) }, { name: 'Brand floor plan', done: false }] },
            { block: 'contract', steps: [{ name: 'Deal sheet', done: false }] }] },
        milestones: { listedOn: { on: iso(NOW - 40 * 864e5).slice(0, 10), planned: false }, closedOn: { on: iso(NOW + 30 * 864e5).slice(0, 10), planned: true } },
        match: { list: [
          { code: 'M3', key: 'M3', text: 'Asana says $4,750,000; DE says $4,500,000.', values: { asana: 4750000, de: 4500000 }, fixAt: 'Asana', who: ['Elyse Gutman'], since: '2026-10-13' },
          { code: 'M7', key: 'M7:drive', text: 'Asana\'s Drive Link is empty; paste https://drive.google.com/drive/folders/abc', values: { field: 'Drive Link', paste: 'https://drive.google.com/drive/folders/abc' }, fixAt: 'Asana', who: [], since: '2026-10-14' },
          { code: 'M5', key: 'M5:closedOn', text: 'Asana and DE differ on the closing date.', values: { asana: 'a', de: 'b' }, fixAt: 'DE', who: ['Elyse Gutman'], since: '2026-10-15' }], dismissed: {} } },
      { id: 'p2', slug: '20-sample-ave-7b', label: 'y', kind: 'rental', market: 'NYC', stage: 'Live', stage_source: 'DE', version: 1,
        core: { address: '20 Sample Ave', unit: '7B', price: 5000 }, de_listing_id: '9002', folder_state: 'unlinked' },
      { id: 'p3', slug: '12-sample-lane', label: 'z', kind: 'sale', market: 'NJ', stage: 'Live', stage_source: 'seed', version: 1,
        core: { address: '12 Sample Lane' }, folder_state: 'broken', drive_folder: 'GVC - New Jersey/x' },
      { id: 'p4', slug: 'evil', label: 'e', kind: 'sale', market: 'FL', stage: 'Prep', stage_source: 'seed', version: 1,
        core: { address: '<img src=x onerror="window.__xss=1">' }, folder_state: 'linked', drive_folder: 'q' }
    ],
    pitches: [{ id: 'q1', slug: '90-pitch-st-11b-2026-08-04', label: '90 Pitch St 11B', market: 'NYC', pitched_on: '2026-08-04', outcome: 'open', folder_state: 'linked', drive_folder: 'z' }],
    dev_projects: [{ id: 'd1', slug: '619-example-ave', label: '619 Example Ave', market: 'NJ', milestones: { agreement: { done: true, on: '2026-01-10' } }, folder_state: 'linked', drive_folder: 'v', version: 2,
      asana_project_gid: '1300', asana_map: {},
      milestone_hints: [{ key: 'renders', date: '2026-05-21', approx: false, rule: 'tick', source: 'Asana: Renders delivered', asanaGid: '777' },
        { key: 'finishes', date: '2026-06-02', approx: true, rule: 'late', source: 'Asana: Finishes selected', asanaGid: '778' }],
      next_milestone: { key: 'permits', name: 'Permits filed', dueOn: iso(NOW + 12 * 864e5).slice(0, 10), slips: { g1: { count: 2, days: 9 } }, early: [] }, overview: { steps: { done: 3, total: 12 } },
      match: { list: [{ code: 'M12', key: 'M12:g7', text: 'Permits is 20 days past due in Asana.', values: { due: '2026-09-30' }, fixAt: 'Asana', who: ['Pat Builder'], since: '2026-10-14' }], dismissed: {} } }],
    changes: [
      { id: 'c1', property_id: 'p1', at: iso(NOW - 40 * 864e5), field: 'stage', old_value: 'Prep', new_value: 'Live', source: 'DE' },
      { id: 'c2', property_id: 'p1', at: iso(NOW - 5 * 864e5), field: 'stage', old_value: 'Live', new_value: 'In contract', source: 'DE' },
      { id: 'c3', property_id: 'p1', at: iso(NOW - 2 * 864e5), field: 'price', old_value: 4750000, new_value: 4500000, source: 'DE' }
    ],
    sync_runs: [{ kind: 'de', started_at: iso(NOW - 3 * 3600e3), ok: true }, { kind: 'asana', started_at: iso(NOW - 3600e3), ok: true }],
    sync_state: [{ kind: 'asana-events', checked_at: iso(Date.now() - 60e3), ok: true, detail: null }],   // read when the page opens: a slow run reached 'Synced 2 min ago' by the Resell check
    asana_people: [{ gid: 'a1', name: 'Eve Newcomer', section: 'Partners', title: 'Licensed Salesperson', past: false, seen_at: iso(NOW - 3600e3) },
      { gid: 'a0', name: 'Old Person', section: 'Partners', title: 'Licensed Salesperson', past: false, seen_at: iso(NOW - 9 * 864e5) }],
    // 💬 Social Media posts (0012): two posted, one coming, one that didn't post, one with an unsafe link
    asana_tasks: [
      { gid: 's1', kind: 'post', property_id: 'p1', name: 'Carousel: the kitchen', due_on: '2026-10-01', completed_at: '2026-10-01T15:00:00Z', fields: { format: 'Carousel', stage: 'Completed', link: 'https://www.instagram.com/p/abc/' } },
      { gid: 's2', kind: 'post', property_id: 'p1', name: 'Reel <b>tour</b>', due_on: '2026-10-08', completed_at: '2026-10-08T15:00:00Z', fields: { format: 'Reel', link: 'javascript:alert(1)' } },
      { gid: 's3', kind: 'post', property_id: 'p1', name: 'Just sold story', due_on: '2026-11-02', completed_at: null, fields: { format: 'Story', stage: 'Production' } },
      { gid: 's4', kind: 'post', property_id: 'p1', name: 'Dropped idea', due_on: '2026-09-01', completed_at: null, fields: { stage: 'Did Not Post' } },
      { gid: 's5', kind: 'post', property_id: null, dev_project_id: 'd1', name: 'Construction update reel', due_on: '2026-10-10', completed_at: '2026-10-10T15:00:00Z', fields: { format: 'Reel' } }
    ],
    todos: [{ id: 't1', section: 'Up next', body: 'Florida office signage', done: false, position: 1 },
      { id: 't2', section: 'Waiting on other people', body: 'Real headshot for an agent\nOnly a small temporary photo', done: false, position: 2 }]
  };
  return Object.assign(T, over || {});
}

async function open(browser, opts) {
  const ctx = await browser.newContext(Object.assign({}, opts.viewport && { viewport: opts.viewport }, opts.timezone && { timezoneId: opts.timezone }));
  await ctx.route(/mammoth\.browser\.min\.js/, r => r.abort());   // the job page's Word reader: tests never use the network
  for (const name of opts.block || []) await ctx.route('**/assets/js/' + name, r => r.abort());   // a script that didn't arrive
  const page = await ctx.newPage();
  const errors = [], writes = [], reads = [], urls = [], warns = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'warning') warns.push(m.text()); });
  if (opts.signedIn !== false) {
    await page.addInitScript(() => localStorage.setItem('gvc.props.session', JSON.stringify({ access_token: 't', refresh_token: 'r', expires_at: Date.now() + 1e8 })));
    if (!opts.folded) await page.addInitScript(() => localStorage.setItem('gvc.collapse.all', 'open'));   // every card open: these tests read inside them (opts.folded: a first visit, cards as they start)
  }
  if (!opts.drive) await page.addInitScript(() => { delete window.showDirectoryPicker; });
  for (const code of opts.init || []) await page.addInitScript(code);   // a script run before the page's own, to break one of its parts on purpose
  const T = opts.rows || rowsFor();
  await page.route('**/rest/v1/**', async r => {
    const u = new URL(r.request().url()), table = u.pathname.split('/').pop().replace(/_seen$/, ''), m = r.request().method();
    if (opts.slow && table === opts.slow && m === 'GET') await new Promise(res => setTimeout(res, 1500));   // a slow read, so a test can look at the page while it waits
    reads.push(m + ' ' + table);
    urls.push(m + ' ' + decodeURIComponent(u.pathname + u.search));
    if (table === 'members' && opts.membersFail) return r.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ message: 'could not read' }) });
    if (table === 'members') return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(opts.members || [{ name: 'Matt Bloomfield', initials: 'MB', role: 'owner' }]) });
    // the Overview's newest-2000 changes read, when a test wants it to be a short window (older stage moves come by the field=eq.stage read)
    if (m === 'GET' && table === 'changes' && opts.windowChanges && u.searchParams.get('limit') === '2000') return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(opts.windowChanges) });
    const eqs = [...u.searchParams].filter(([, v]) => /^eq\./.test(v)).map(([k, v]) => [k, v.slice(3)]);
    const hit = row => eqs.every(([k, v]) => String(row[k]) === v);
    if (m === 'PATCH') {
      writes.push(m + ' ' + table + ' ' + u.search + ' ' + (r.request().postData() || ''));
      if (opts.refusePatch && table === 'properties') return r.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ code: '42501', message: 'Only the owner, admins and ops managers can change a listing\'s details.' }) });
      const rows = opts.conflict ? [] : (T[table] || []).filter(hit);
      if (opts.slowPatch) return new Promise(res => setTimeout(res, 800)).then(() => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(rows) }));
      return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(rows) });
    }
    if (m === 'POST' && table === 'changes' && opts.changeFails) { writes.push('POST changes (refused)'); return r.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ message: 'connection lost' }) }); }
    if (m === 'POST' && table === 'link_showing' && opts.refuseRpc) { writes.push('POST link_showing (refused)'); return r.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ code: '42501', message: 'permission denied for function link_showing' }) }); }
    // stage 11d: the lead counts' read function is a read, not a write; a test can make it fail (opts.leadDoorsFail)
    if (m === 'POST' && table === 'lead_door_names') {
      if (opts.leadDoorsFail) return r.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ message: 'boom' }) });
      return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(T.lead_door_names || []) });
    }
    if (m === 'POST' && table === 'save_lead_door' && opts.leadSaveFail) { writes.push('POST save_lead_door (failed)'); return r.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ message: opts.leadSaveFail }) }); }
    if (m === 'POST' && table === 'match_claims' && opts.refuseClaims) { writes.push('POST match_claims (refused)'); return r.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ code: '42501', message: 'new row violates row-level security policy for table "match_claims"' }) }); }
    if (table === 'ask_fix') {   // R9 (0051): "Fix it here"; the answer is the row it added
      writes.push('POST ask_fix ' + r.request().postData());
      if (opts.refuseFix) return r.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ code: 'P0001', message: opts.refuseFix }) });
      const b = JSON.parse(r.request().postData()), row = { id: 'fw' + writes.length, property_id: b.p_id, field: 'fix', asana_field: 'Dates and links', value: b.p_set, status: 'waiting', error: null, seen: null, asked_at: new Date().toISOString(), done_at: null };
      (T.asana_writes = T.asana_writes || []).unshift(row);
      return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(row) });
    }
    if (m !== 'GET') { writes.push(m + ' ' + table + ' ' + (r.request().postData() || '').replace(/,"id":"[0-9a-f-]{36}"(?=}$)/, '')); return r.fulfill({ status: 201, contentType: 'application/json', body: '[]' }); }
    if (opts.missing && opts.missing.indexOf(table) !== -1) return r.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ message: 'relation "public.' + table + '" does not exist' }) });
    const sts = table === 'piece_asks' && /^in\.\((.*)\)$/.exec(u.searchParams.get('status') || '');   // the open ones and the ended ones are read apart
    if (sts) return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify((T[table] || []).filter(x => hit(x) && sts[1].split(',').includes(x.status))) });
    if (eqs.length) return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify((T[table] || []).filter(hit)) });
    r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(T[table] || []) });
  });
  await page.route('**/auth/v1/user', r => opts.authDown === 'drop' ? r.abort() : opts.authDown ? r.fulfill({ status: 503, contentType: 'text/html', body: '<h1>Service unavailable</h1>' }) : r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'u1', email: 'matt@example.com' }) }));
  const helperCalls = [];
  await page.route('http://localhost:47610/**', r => {
    helperCalls.push(r.request().method() + ' ' + new URL(r.request().url()).pathname);
    if (opts.helper === false) return r.abort();
    const body = new URL(r.request().url()).pathname === '/sync' && opts.syncResult ? opts.syncResult : { ok: true, version: '0.1.0', paired: true };
    return r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
  });
  await page.goto(BASE + (opts.path || '/workspace/'), { waitUntil: opts.early ? 'commit' : 'networkidle' });
  if (!opts.early) await page.waitForTimeout(300);
  return { page, errors, writes, reads, urls, warns, helperCalls, ctx };
}
// the Overview's rows: one `a.pj` per job, its name in a <b>; the group headings are h3.ov-g with their count
const ovNames = (page, within) => page.$$eval((within || '#jobs') + ' .pj .pj-n b', els => els.map(e => e.textContent.trim()));
const ovGroups = page => page.$$eval('#jobs h3.ov-g', els => els.map(e => [e.dataset.g, e.querySelector('span').textContent.trim()]));
const badge = page => page.$eval('.nav a[data-nav="match"]', a => a.getAttribute('data-count')).catch(() => null);   // the error lines this person sees, beside Errors in the menu
const chipOf = page => page.$$eval('#chips button', els => els.map(e => e.textContent));
const text = (page, sel) => page.$eval(sel, e => e.textContent.replace(/\s+/g, ' ').trim()).catch(() => null);
// a line's further actions sit behind its three dots (the Errors page): open them, then press
const tapMenu = (page, sel) => page.$eval(sel, b => { for (let d = b.closest('details'); d; d = d.parentElement.closest('details')) d.open = true; }).then(() => page.click(sel));
const visible = (page, sel) => page.isVisible(sel).catch(() => false);

/* Parts: scripts/run-tests.js runs this file as SHARDS copies at once (SHARD=1/n ... n/n), each running the
   sections PART_OF gives it; with no SHARD every section runs, in order. A new section takes the next
   number and a shard in PART_OF. PART_TIMES=1 prints each section's seconds, to rebalance the shards. */
const SHARDS = 4;
const PART_OF = [3, 3, 2, 2, 4, 4, 3, 1, 4, 4, 4, 1, 4, 3, 2, 1, 2, 3, 3, 1, 3, 1, 1];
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
  // the pages' text as the code writes it; words.js's swaps have their own test (test-words.js)
  const newContext0 = browser.newContext.bind(browser);
  browser.newContext = async o => { const c = await newContext0(o); await c.addInitScript(() => { try { localStorage.setItem('gvc.words.raw', '1'); } catch (e) { /* about:blank */ } }); return c; };

  let t;
  let mp, jp;   // set in one section, read in later ones
  const handRows = over => {
    const R = rowsFor(Object.assign({
      de_listings: [{ de_listing_id: '9201', kind: 'sale', gvc_listed: true, property_id: null, ignored: false, courtesy: 'Douglas Elliman: Test Agent', raw: { street: '1006 PHEASANT LN', unit: '204', state: 'NJ' }, checked_at: iso(NOW - 864e5) },
        { de_listing_id: '9202', kind: 'rental', gvc_listed: true, property_id: null, ignored: false, raw: { street: '12 SAMPLE LN', state: 'NJ' }, checked_at: iso(NOW - 864e5) }],
      sync_runs: [{ kind: 'asana', started_at: iso(NOW - 3600e3), ok: true, totals: { unlinked: [{ gid: '1600', name: '52 E4 - 10', why: 'same address', market: 'NYC' }] } }],
      asana_tasks: [{ gid: '1600', ignored: false, property_id: null }] }, over));
    R.properties.push({ id: 'pw', slug: '1006-pheasant-ln-wall', label: 'w', kind: 'sale', market: 'NJ', stage: 'Live', stage_source: 'Asana', version: 2, core: { address: '1006 Pheasant Ln, Wall' }, folder_state: 'linked', drive_folder: 'w' },
      { id: 'pe', slug: '52-e4-10fl', label: 'e4', kind: 'sale', market: 'NYC', stage: 'Live', stage_source: 'Asana', version: 5, core: { address: '52 E4', unit: '10FL' }, folder_state: 'linked', drive_folder: 'e' });
    return R;
  };
  const pickerList = pg => pg.$$eval('dialog.gvc-mlink #mlList > *', els => els.map(e => e.tagName === 'P' ? '# ' + e.textContent.trim() : e.querySelector('span').textContent.trim()));
  /* ---------- the board, signed out and signed in ---------- */
  if (part(0)) {
  /* a script that didn't arrive (Jonathan, 2026-12-17, 69 W9 - 12E): each page says so in plain words with a reload link, never a code message and never
     the loading shapes for good; with the shell itself missing, the page's own inline line says the same */
  const SAID = (title) => title + ' couldn\'t loadPart of the page didn\'t arrive. Reload the page';
  for (const [title, path, script] of [['The overview', '/workspace/', 'workspace-data.js'], ['The listings', '/workspace/jobs/', 'workspace-data.js'], ['The Errors page', '/workspace/match/', 'match-check.js'],
    ['The developments', '/workspace/new-dev/', 'new-dev-board.js'], ['The overview', '/workspace/', 'workspace-shell.js'], ['The listings', '/workspace/jobs/', 'workspace-shell.js']]) {
    t = await open(browser, { path, block: [script] });
    const said = await text(t.page, '#couldntLoad');
    check(title + ' (' + path + ') with ' + script + ' missing: plain words and a reload link, no code message, no loading shapes left',
      [said, /undefined|Cannot read|is not defined|TypeError/.test(said || ''), await t.page.$eval('#reloadBtn', a => a.getAttribute('href')).catch(() => null) !== null, await t.page.$$eval('.skel', e => e.length)],
      [SAID(title), false, true, 0]);
    await t.ctx.close();
  }
  /* signed out: sign-in only, nothing else */
  t = await open(browser, { signedIn: false });
  check('signed out: gate shown', [await visible(t.page, '#gate'), await visible(t.page, '#board')], [true, false]);
  check('signed out: no search to press, and the account button says Sign in', [await visible(t.page, '#wsSearchBtn'), await t.page.$eval('#wsMe', b => [b.dataset.name, b.getAttribute('aria-label')])], [false, ['Sign in', 'Sign in']]);
  check('signed out: footer says why there is no sync status', await t.page.$eval('#wsFootSync', e => e.title), 'Sign in to see the DE sync');
  await t.page.click('#gateBtn');
  check('signed out: sign-in dialog', await visible(t.page, 'dialog.gvc-signin'), true);
  await t.ctx.close();

  /* the board */
  t = await open(browser, {});
  const p = t.page;
  check('no page errors', t.errors, []);
  check('job rows', await p.$$eval('#jobs a.pj', els => els.length), 6);
  check('readable name', (await ovNames(p)).includes('100 Example St 4A'), true);
  check('job links per job', await p.$eval('a.pj[href*="100-example"]', a => a.getAttribute('href')), 'job/?listing=100-example-st-residence-4a');
  check('hostile text shown as text', [await p.evaluate(() => window.__xss || null), (await ovNames(p)).some(s => s.includes('<img'))], [null, true]);
  /* the recent-changes card was removed from the overview on purpose (9eeabfc) */
  check('tasks: flags and own items', [(await text(p, '#tlist')).includes('20 Sample Ave 7B: Link the Drive folder'), (await text(p, '#tlist')).includes('Florida office signage')], [true, true]);
  check('no won-or-lost task', /won or lost/i.test(await text(p, '#tlist')), false);

  /* Slice 4 (S21): the overview row's small "stale" mark */
  {
    const RS = rowsFor();
    const row = RS.properties.find(x => x.id === 'p1');
    const was = SJ.builtFrom({}, row, {});
    was.facts.price = 3900000;
    RS.documents = [{ property_id: 'p1', tool: 'showsheet', built_from: was, output: { name: 'a.pdf' } },
      { property_id: 'p2', tool: 'showsheet', built_from: SJ.builtFrom({}, RS.properties.find(x => x.id === 'p2'), {}), output: { name: 'b.pdf' } }];
    let ts = await open(browser, { rows: RS });
    check('overview stale: one documents read, the record columns only', ts.reads.filter(x => / documents$/.test(x)).length, 1);
    check('overview stale: the stale job has the mark', await ts.page.$$eval('a.pj', els => els.filter(a => a.querySelector('.stalemark')).map(a => [a.getAttribute('href'), a.querySelector('.stalemark').textContent.trim(), a.querySelector('.stalemark').getAttribute('title')])),
      [['job/?listing=100-example-st-residence-4a', 'Marketing out of date', 'Showsheet out of date: price']]);
    check('overview stale: no page errors', ts.errors, []);
    await ts.ctx.close();
    ts = await open(browser, { rows: RS, missing: ['documents'] });
    check('overview stale: documents not readable yet (0009 not run): the board still loads, no marks', [await visible(ts.page, '#board'), await ts.page.$$eval('.stalemark', e => e.length), ts.errors], [true, 0, []]);
    await ts.ctx.close();
  }
  {
    // the To-do page is Matt's own: the team sign-in sees a note, and the list is never read
    const tt = await open(browser, { path: '/tools/todo/', members: [{ name: 'Team (shared)', initials: 'GVC', role: 'shared' }] });
    check('to-do page, team sign-in: no list, a plain note, nothing read', [((await text(tt.page, '#sections')) || '').includes('Florida office signage'),
      ((await text(tt.page, '#status')) || '').includes('only for Matt'), tt.reads.includes('GET todos')], [false, true, false]);
    await tt.ctx.close();
    const to = await open(browser, { path: '/tools/todo/' });
    check('to-do page, owner: the list shows', ((await text(to.page, '#sections')) || '').includes('Florida office signage'), true);
    await to.ctx.close();
  }
  {
    const tt = await open(browser, { members: [{ name: 'Team (shared)', initials: 'GVC', role: 'shared' }] });
    // stage 8 (11b): the shared sign-in's Overview is the jobs list and Coming up: no Tasks, every state's live deals, each row marked with its state
    check('team sign-in: no Tasks card, no personal tasks, nothing of Matt\'s read', [await tt.page.$eval('#tasks', e => e.hidden), await visible(tt.page, '#waitBox'), await tt.page.$eval('#addTask', e => e.closest('#tasks').hidden),
      ((await text(tt.page, '#tlist')) || '').includes('Florida office signage'), tt.reads.includes('GET todos')], [true, false, true, false, false]);
    check('team sign-in: the cards and the listings only (no Tasks or market buttons, no Archived or Only mine chip)', [await tt.page.evaluate(() => ['tasks', 'mkt'].filter(id => !document.getElementById(id).hidden)), await chipOf(tt.page)], [[], ['All 6', 'Prep', 'Active', 'In a deal', 'Developments', 'Pitches']]);
    check('team sign-in: Needs you and Next two weeks are drawn', [await visible(tt.page, '#needCard'), await visible(tt.page, '#upCard')], [true, true]);
    check('team sign-in: nothing the rebuilt Overview dropped is on the page (stat tiles, list/timeline switch, type and stage filters, chart, sync cards)', await tt.page.evaluate(() => ['stats', 'view', 'typ', 'stg', 'chartWrap', 'chart', 'range', 'asCard', 'deCard', 'deBtn', 'side', 'lead', 'mmNames', 'waitCard', 'arch', 'mine'].filter(id => document.getElementById(id))), []);
    check('team sign-in: search and the sort stay', [await visible(tt.page, '#wsSearch'), await visible(tt.page, '#srt')], [true, true]);
    check('team sign-in: every state\'s live deals (no Prep-less FL pitch is hidden, the development shows), each row marked with its state', await tt.page.$$eval('#jobs .pj', els => els.map(e => e.querySelector('.pj-n b').textContent.trim() + ' | ' + e.querySelector('.pj-m').textContent.split(', ')[0]).sort()),
      ['100 Example St 4A | NYC', '12 Sample Lane | NJ', '20 Sample Ave 7B | NYC', '619 Example Ave | NJ', '<img src=x onerror="window.__xss=1"> | FL', '90 Pitch St 11B | NYC'].sort());
    check('team sign-in: no sync ticks, no error count, no "No folder" or other warn words on a row, no error link in the header', [await tt.page.$$eval('.pj-sync', e => e.length), await tt.page.$$eval('.pj .pj-e', e => e.length), await tt.page.$$eval('.pj .pj-w', e => e.length), await tt.page.$('#mmTotal')], [0, 0, 0, null]);
    check('team sign-in: no "Last 7 days" (the default rows hold a stage move and a price change the owner is told about)', await tt.page.$('#since'), null);
    check('team sign-in: the side panel is Overview and Calendar', await tt.page.$$eval('.nav a:not(.ph-only)', els => els.map(e => e.textContent)), ['Overview', 'Calendar']);
    await tt.ctx.close();
  }
  check('waiting on others', (await text(p, '#wait')).includes('Real headshot for an agent'), true);
  check('no Google Drive: the header pill offers Connect Drive, no banner (overhaul 2)', [await visible(p, '.banner'), await text(p, '#wsDrive')], [false, 'Connect Drive']);
  check('avatar initials', await text(p, '#wsMe'), 'MB');
  check('nav: Overview, Resell, New Dev, Calendar, Cheat Sheet, Errors, Tools', await p.$$eval('.nav a:not(.ph-only)', els => els.map(e => e.textContent)), ['Overview', 'Resell', 'New Dev', 'Calendar', 'Cheat Sheet', 'Errors', 'Tools']);
  check('footer: links to the rest of the site', await p.$$eval('.foot .foot-links a', els => els.map(e => [e.textContent, e.getAttribute('href')])),
    [['How we name and file', './guide/'], ['Listing rules', './../listing-rules/'], ['Platforms we use', './platforms/'], ['Track record', './deals/'], ['Tasks', './#tasks'], ['Ask Matt', 'mailto:matthew@gvcrealestateteam.com']]);
  check('the header says Synced N min ago (Overview)', [await text(p, '#wsFootAsana'), await p.$eval('#wsFootAsana', e => e.title), await p.$eval('#wsFootAsana', e => e.className)], ['Synced 1 min ago', 'Synced 1 min ago', 'pill-ok']);
  check('mismatch count on the row', (await text(p, 'a.pj[href*="100-example"] .pj-e')).includes('3 to fix'), true);
  check('Needs you ends on what there is to fix, a link to Errors; the count of errors is beside Errors in the menu', [await text(p, '#mmTotal'), await p.$eval('#mmTotal', a => a.getAttribute('href')), await badge(p)], ['1 listing and 1 development to fix', 'match/', '4']);
  // the Asana suggestions card was retired (11-04), so the row no longer sends anyone to review them
  check('development row: its next step as the one key date, how many are built, no suggestions line', [(await text(p, 'a.pj[href*="619"] .pj-d')).startsWith('Next: Permits'), !(await text(p, 'a.pj[href*="619"]')).includes('re-dated'),
    (await text(p, 'a.pj[href*="619"] .pj-m')).includes('3 of 12 steps done'), (await text(p, 'a.pj[href*="619"]')).includes('suggested from Asana')], [true, true, true, false]);

  /* filters */
  await p.click('#mkt button[data-v="NJ"]');
  check('market filter', await p.$$eval('#jobs .pj', els => els.length), 2);
  await p.click('#mkt button[data-v=""]'); await p.fill('#wsSearch', 'sample');
  check('search', await p.$$eval('#jobs .pj', els => els.length), 2);
  await p.fill('#wsSearch', '');
  /* the header search: its own dropdown, on every page */
  await p.click('#wsSearchBtn');
  await p.fill('#wsSearchGlobal', 'sample');
  await p.waitForSelector('#wsSearchRes a');
  check('header search: opens its own box and finds jobs by address', [await visible(p, '#wsSearchPop'), await p.$$eval('#wsSearchRes a', els => els.map(e => e.getAttribute('href')))],
    [true, ['./job/?listing=20-sample-ave-7b', './job/?listing=12-sample-lane']]);
  await p.fill('#wsSearchGlobal', '619');
  await p.waitForFunction(() => document.querySelectorAll('#wsSearchRes a').length === 1);
  check('header search: finds a development', await p.$$eval('#wsSearchRes a', els => els.map(e => e.getAttribute('href'))), ['./job/?dev=619-example-ave']);
  await p.fill('#wsSearchGlobal', '619 example avenue');
  check('header search: finds it however the street is written', await p.waitForFunction(() => /619-example-ave/.test((document.querySelector('#wsSearchRes a') || { href: '' }).href), null, { timeout: 5000 }).then(() => true, () => false), true);
  await p.fill('#wsSearchGlobal', 'zzzzz');
  await p.waitForFunction(() => !document.querySelector('#wsSearchRes a, #wsSearchRes .skel'));   // the answer, not the loading shapes before it
  check('header search: says so when nothing matches, and what to try', await text(p, '#wsSearchRes'), 'Nothing matches that. Try just the street or the town.');
  {
    // one street name in two towns: each says its town; the one place on its street doesn't
    const at = (id, address, city) => Object.assign({}, rowsFor().properties[0], { id, address_key: id, label: address, market: 'NJ', de_listing_id: null, house: null, core: { address, city } });
    const two = await open(browser, { rows: rowsFor({ properties: [at('s1', '44 Twin St', 'Rumson'), at('s2', '44 Twin Street', 'Red Bank'), at('s3', '45 Lone St', 'Rumson')], pitches: [], dev_projects: [] }) });
    const find = async (q, n) => { await two.page.click('#wsSearchBtn'); await two.page.fill('#wsSearchGlobal', q); await two.page.waitForFunction(k => document.querySelectorAll('#wsSearchRes a').length === k, n); return two.page.$$eval('#wsSearchRes a small', l => l.map(e => e.textContent.split(' · ')[0]).sort()); };
    check('header search: two places with one street name say their towns', await find('44 twin', 2), ['Red Bank', 'Rumson']);
    await two.page.fill('#wsSearchGlobal', '');
    check('header search: a place on its own doesn\'t', (await two.page.fill('#wsSearchGlobal', '45 lone'), await two.page.waitForFunction(() => /45 Lone/.test((document.querySelector('#wsSearchRes a') || {}).textContent)), await two.page.$eval('#wsSearchRes a small', e => e.textContent.split(' · ')[0])), 'NJ');
    await two.ctx.close();
  }
  await p.keyboard.press('Escape');
  check('header search: Escape closes it', await p.$('#wsSearchPop'), null);
  /* a failed read is not an empty list: the reads fail, then the next search asks again and finds the job.
     The reads fail until the test says so, not just the first: on a busy computer the read the box starts on opening has
     already failed, and typing asks again, before the test looks (it timed out under --all, 2026-12-17) */
  {
    const ts = await open(browser, {});
    let failing = true, okReads = 0;
    await ts.page.route(/\/rest\/v1\/properties\?select=id,slug,label,kind,market,stage,core,dev_project_id/, r => failing ? r.fulfill({ status: 403, contentType: 'application/json', body: '{"message":"boom"}' }) : (okReads++, r.fallback()));
    await ts.page.click('#wsSearchBtn');
    await ts.page.fill('#wsSearchGlobal', 'sample');
    await ts.page.waitForFunction(() => /couldn't load/.test((document.getElementById('wsSearchRes') || {}).textContent || ''));
    check('header search: a failed read says so, not "Nothing matches that"', await text(ts.page, '#wsSearchRes'), 'The search couldn\'t load. Try again.');
    failing = false;
    await ts.page.fill('#wsSearchGlobal', 'sample ave');
    await ts.page.waitForSelector('#wsSearchRes a');
    check('header search: the failure was not kept, the next search finds the job', [okReads, await ts.page.$$eval('#wsSearchRes a', els => els.map(e => e.getAttribute('href')))], [1, ['./job/?listing=20-sample-ave-7b']]);
    await ts.ctx.close();
  }
  /* "Only my jobs" is the same test as the own-first sort (GVC_SEES isMine): a listing Asana only suggests me for is mine too */
  {
    const RM = rowsFor(); RM.properties[0].core.suggestedAgentIds = ['katie-cook']; RM.properties[1].core.agentIds = ['katie-cook'];
    const tm = await open(browser, { rows: RM, members: [{ name: 'Katie Cook', initials: 'KC', role: 'admin' }] });
    const before = await tm.page.$$eval('#jobs .pj', els => els.length);
    await tm.page.click('[data-f="mine"]');
    const mine = await tm.page.$$eval('#jobs .pj', els => els.map(e => e.getAttribute('href')));
    check('only my jobs: agent and Asana-suggested listings both count', [before > mine.length, mine.sort()], [true, [RM.properties[0], RM.properties[1]].map(r => 'job/?listing=' + r.slug).sort()]);
    await tm.ctx.close();
  }
  await p.evaluate(() => { window.__marker = 1; });
  await Promise.all([p.waitForNavigation({ waitUntil: 'networkidle' }), p.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })))]);
  check('a page restored from history reloads itself', await p.evaluate(() => window.__marker), undefined);
  { // Back from a listing: where the person was, once the list is drawn again; a fresh visit starts at the top
    const t = await open(browser, { rows: rowsFor() }), q = t.page; await q.setViewportSize({ width: 1000, height: 320 });
    const y = await q.evaluate(() => { scrollTo({ top: 260, behavior: 'instant' }); return Math.round(scrollY); });
    const home = q.url(); await q.goto(home.replace(/workspace\/.*$/, 'workspace/platforms/')); await q.goBack({ waitUntil: 'networkidle' });
    await q.waitForFunction(v => Math.abs(scrollY - v) < 3, y, { timeout: 9000 }).catch(() => {});
    check('Back puts the page where it was', [y > 200, Math.abs(await q.evaluate(() => scrollY) - y) < 3], [true, true]);
    await q.goto(home.replace(/workspace\/.*$/, 'workspace/platforms/')); await q.goto(home); await q.waitForTimeout(700);
    check('a fresh visit starts at the top', await q.evaluate(() => scrollY), 0);
    await t.ctx.close(); }

  /* tasks write to todos */
  await p.click('#tasks > summary');
  await p.fill('#newTask', 'Call the printer');
  await p.click('#addBtn');
  await p.waitForTimeout(300);
  check('add task posts', t.writes.some(w => /^POST todos .*Call the printer/.test(w)), true);
  await p.click('#tlist [data-done="t1"]');
  await p.waitForTimeout(300);
  check('tick task patches', t.writes.some(w => /^PATCH todos .*"done":true/.test(w)), true);
  await t.ctx.close();

  /* sync status: the side panel's pills. The Overview's own sync cards went in 11b; a late or failed run says why in its row */
  const pillOf = (pg, id) => pg.$eval(id, e => [e.className, e.textContent.trim(), e.title, (e.parentNode.querySelector('.sync-why') || { textContent: null }).textContent]);
  t = await open(browser, { rows: rowsFor({ sync_runs: [{ kind: 'de', started_at: iso(NOW - 40 * 3600e3), ok: true }] }) });
  const pDe = await pillOf(t.page, '#wsFootSync');
  check('36 h: the DE pill is amber and its hover asks "Is the PC on?"', [pDe[0], pDe[1], pDe[2].includes('Is the PC on?')], ['pill-ok warn', 'DE sync late', true]);
  await t.ctx.close();
  t = await open(browser, { rows: rowsFor({ sync_runs: [{ kind: 'de', started_at: iso(NOW - 3600e3), ok: false, errors: [{ what: 'aborted', detail: 'DE showed 9 live listings against 44 last time, so nothing was changed.' }] }] }) });
  const pFail = await pillOf(t.page, '#wsFootSync');
  check('failed: the DE pill is red and the reason is a line in its sync row', [pFail[0], pFail[1], (pFail[3] || '').includes('9 live listings')], ['pill-ok warn', 'DE sync failed', true]);
  await t.ctx.close();
  t = await open(browser, { rows: rowsFor({ sync_runs: [] }) });
  const pNever = await pillOf(t.page, '#wsFootSync');
  check('never synced', [pNever[0], pNever[1], pNever[2], pNever[3]], ['pill-ok off', 'DE not synced', 'DE hasn\'t synced yet', null]);
  await t.ctx.close();
  t = await open(browser, {});
  check('a healthy sync has no reason line', [(await pillOf(t.page, '#wsFootSync'))[3], (await pillOf(t.page, '#wsFootAsana'))[3]], [null, null]);
  // the phone's one-word summary: Drive never connected in this browser is not a failed sync
  check('healthy syncs and no Google Drive: the phone\'s sync button says Synced, in no alarm', await t.page.evaluate(() => [document.querySelector('.sync-mini-l').textContent, document.querySelector('#wsSyncMini .dot').className]), ['Synced', 'dot ok']);
  // the owner's page asks only what the side panel needs (DE run, Asana run, the events check) and whether questions to Claude were stopped, one row each
  const syncUrls = t.urls.filter(u => /sync_runs|sync_state/.test(u));
  check('the owner\'s Overview reads one DE run, one Asana run, one events check and one stop of the questions to Claude, each limited to one row', [syncUrls.length, syncUrls.every(u => /limit=1$/.test(u)), syncUrls.filter(u => /sync_state/.test(u)).length], [4, true, 1]);
  await t.ctx.close();

  t = await open(browser, { rows: rowsFor({ sync_state: [{ kind: 'asana-events', checked_at: iso(NOW - 11 * 60e3), ok: true, detail: null }], sync_runs: [{ kind: 'de', started_at: iso(NOW - 3600e3), ok: true }, { kind: 'asana', started_at: iso(NOW - 6 * 3600e3), ok: true }] }) });
  const pLate = await pillOf(t.page, '#wsFootAsana');
  check('the Asana pill goes amber after 10 minutes without a check, and says why in its row', [pLate[0], pLate[1].startsWith('Synced'), pLate[3]], ['pill-ok warn', true, 'Nothing has checked Asana for over 10 minutes. Is the PC on?']);
  await t.ctx.close();
  t = await open(browser, { rows: rowsFor({ sync_state: [{ kind: 'asana-events', checked_at: iso(NOW - 20 * 60e3), ok: true, detail: null }], sync_runs: [{ kind: 'de', started_at: iso(NOW - 3600e3), ok: true }, { kind: 'asana', started_at: iso(NOW - 600e3), ok: false, errors: [{ what: 'token', detail: 'Asana refused the token' }] }] }) });
  const pRef = await pillOf(t.page, '#wsFootAsana');
  check('Asana refused: red with the reason in its row', [pRef[0], pRef[3]], ['pill-ok warn', 'Asana refused the token']);
  await t.ctx.close();
  t = await open(browser, { rows: rowsFor({ sync_state: [{ kind: 'asana-events', checked_at: iso(Date.now() - 3 * 60e3), ok: true, detail: null }], sync_runs: [{ kind: 'de', started_at: iso(NOW - 3600e3), ok: true }, { kind: 'asana', started_at: iso(NOW - 60e3), ok: false, errors: [{ what: 'token', detail: 'Asana refused the token' }] }] }) });
  const pRef2 = await pillOf(t.page, '#wsFootAsana');
  check('Asana refused (newest attempt): red with the reason, the pill still says when it last synced', [pRef2[0], pRef2[3], pRef2[1]], ['pill-ok warn', 'Asana refused the token', 'Synced 3 min ago']);
  await t.ctx.close();
  t = await open(browser, { rows: rowsFor({ sync_state: [{ kind: 'asana-events', checked_at: iso(NOW - 60e3), ok: false, detail: 'Asana could not be reached' }] }) });
  const pEv = await pillOf(t.page, '#wsFootAsana');
  check('events check failed: the reason in its row, pill red', [pEv[3], pEv[0]], ['Asana could not be reached', 'pill-ok warn']);
  await t.ctx.close();
  t = await open(browser, { rows: rowsFor({ sync_state: [] }) });
  check('no sync_state rows: the old pill', [await text(t.page, '#wsFootAsana'), (await t.page.$eval('#wsFootAsana', e => e.title)).startsWith('Asana last synced')], ['Asana synced', true]);
  await t.ctx.close();
  t = await open(browser, { rows: rowsFor(), missing: ['sync_state'] });
  check('no sync_state table: the old pill', [await text(t.page, '#wsFootAsana'), (await t.page.$eval('#wsFootAsana', e => e.title)).startsWith('Asana last synced'), t.errors], ['Asana synced', true, []]);
  await t.ctx.close();
  t = await open(browser, { drive: true, syncResult: { ok: false, asana: { ok: false, error: 'No Asana token yet. Add asanaToken to the helper config.' }, de: { ok: true, changes: 2, created: 0, skipped: 0, aborted: null } } });
  let asked = null, answer = false;
  t.page.on('dialog', d => { asked = d.message(); return answer ? d.accept() : d.dismiss(); });
  await t.page.click('#wsSync');
  await t.page.waitForTimeout(300);
  check('Sync asks first; No runs nothing', [asked, t.helperCalls.includes('POST /sync')], ['This takes approx. 5 minutes, are you sure?', false]);
  answer = true;
  await t.page.click('#wsSync');
  await t.page.waitForTimeout(400);
  const st = await t.page.$eval('#wsSync', b => b.title);
  check('Sync now runs both through /sync', [t.helperCalls.includes('POST /sync'), t.helperCalls.includes('POST /de/sync')], [true, false]);
  check('Sync now reads each part', [st.includes('Asana didn\'t sync: No Asana token yet'), st.includes('DE: 2 changes'), /new job/.test(st)], [true, true, false]);
  await t.ctx.close();
  /* only the owner's page asks the PC's own app (the Sync button is the owner's alone): an admin's or an agent's browser never gets its
     "access other apps and services on this device" prompt (Jonathan's walkthrough, 2026-12-17) */
  {
    const asOwner = await open(browser, { drive: true });
    const asAdmin = await open(browser, { drive: true, members: [{ name: 'Jonathan Conlon', initials: 'JC', role: 'admin' }] });
    const asAgent = await open(browser, { drive: true, members: [{ name: 'Katie Cook', initials: 'KC', role: 'team', market: 'NYC', markets: ['NYC'] }] });
    check('only the owner\'s page asks the PC\'s own app', [asOwner.helperCalls.includes('GET /health'), asAdmin.helperCalls, asAgent.helperCalls], [true, [], []]);
    await asOwner.ctx.close(); await asAdmin.ctx.close(); await asAgent.ctx.close();
  }

  /* helper off: Sync greyed with the reason */
  t = await open(browser, { helper: false });
  check('helper off', [await t.page.$eval('#wsSync', b => b.disabled), (await t.page.$eval('#wsSync', b => b.title)).includes('only on the PC that runs the helper')], [true, true]);
  await t.ctx.close();

  /* before the migrations; and an empty database */
  t = await open(browser, { missing: ['pitches'] });
  check('the database refuses a read: plain message, a way on, no migration numbers', [/^The overview couldn't load.*Reload the page$/s.test(await text(t.page, '#gate')), /migration|\b000\d\b/i.test(await text(t.page, '#gate'))], [true, false]);
  await t.ctx.close();
  t = await open(browser, { rows: rowsFor({ properties: [], pitches: [], dev_projects: [], changes: [], todos: [] }) });
  check('empty database', [(await text(t.page, '#jobs')).includes('Listings show here once the first one is read in.'), await p.evaluate(() => 1).catch(() => 1), t.errors], [true, 1, []]);
  check('empty: no NaN anywhere on the board', (await text(t.page, '#board')).includes('NaN'), false);
  // the account menu works from the keyboard
  await t.page.click('#wsMe');
  const opened = [await visible(t.page, '#wsMenu'), await t.page.$eval('#wsMe', b => b.getAttribute('aria-expanded'))];
  await t.page.keyboard.press('Escape');
  check('account menu: opens, Escape closes', [opened, await visible(t.page, '#wsMenu'), await t.page.$eval('#wsMe', b => b.getAttribute('aria-expanded'))], [[true, 'true'], false, 'false']);
  await t.page.click('#wsMe'); await t.page.mouse.click(5, 400);
  check('account menu: a click elsewhere closes it', await visible(t.page, '#wsMenu'), false);
  await t.ctx.close();

  /* phone width */
  const phone = await browser.newContext({ viewport: { width: 375, height: 812 } });
  const pp = await phone.newPage();
  await pp.addInitScript(() => localStorage.setItem('gvc.props.session', JSON.stringify({ access_token: 't', refresh_token: 'r', expires_at: Date.now() + 1e8 })));
  await pp.addInitScript(() => localStorage.setItem('gvc.collapse.all', 'open'));   // every card open: these tests read inside them
  const T0 = rowsFor({ members: [{ name: 'Matt Bloomfield', initials: 'MB', role: 'owner' }] });
  await pp.route('**/rest/v1/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(T0[new URL(r.request().url()).pathname.split('/').pop().replace(/_seen$/, '')] || []) }));
  await pp.route('**/auth/v1/user', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"id":"u1","email":"m@x"}' }));
  await pp.goto(BASE + '/workspace/', { waitUntil: 'networkidle' });
  check('phone: no sideways scroll', await pp.evaluate(() => document.documentElement.scrollWidth <= 376), true);
  await pp.goto(BASE + '/workspace/jobs/', { waitUntil: 'networkidle' });
  check('phone: jobs boxes stack', await pp.evaluate(() => { const g = document.getElementById('n2').closest('.grid3'); return getComputedStyle(g).gridTemplateColumns.split(' ').length; }), 1);
  await phone.close();
  }

  /* ---------- the jobs list ---------- */
  if (part(1)) {
  t = await open(browser, { path: '/workspace/jobs/' });
  check('jobs: rows (Resell: no developments)', await t.page.$$eval('#rows tr', els => els.length), 5);
  check('jobs: link to the job page', await t.page.$eval('#rows a[href*="100-example"]', a => a.getAttribute('href')), '../job/?listing=100-example-st-residence-4a');
  check('jobs: DE status in words', (await text(t.page, '#rows')).includes('Contract signed'), true);
  check('the header says Synced N min ago (Resell)', await text(t.page, '#wsFootAsana'), 'Synced 1 min ago');
  const firstName = () => t.page.$eval('#rows tr:first-child td.nm a', a => a.textContent);
  const sortState = () => t.page.$$eval('thead th[aria-sort]', ths => ths.map(th => th.querySelector('button').dataset.sort + ':' + th.getAttribute('aria-sort')));
  check('jobs: every column has a sort button', await t.page.$$eval('thead th button[data-sort]', bs => bs.length), 8);
  check('jobs: Posts column: posted, then coming', [await text(t.page, '#rows tr:has(a[href*="100-example"]) td.posts'), await text(t.page, '#rows tr:has(a[href*="20-sample"]) td.posts')], ['21 coming', '0']);
  await t.page.click('thead th button[data-sort="posts"]');
  const postCells = await t.page.$$eval('#rows td.posts', e => e.map(x => parseInt((x.firstChild || x).textContent, 10) || 0));
  check('jobs: Posts sorts the noughts first, then up', [postCells.length > 1, postCells], [true, postCells.slice().sort((a, b) => a - b)]);
  await t.page.click('thead th button[data-sort="de"]');
  check('jobs: the footer keeps a name\'s capitals', await text(t.page, '#sortedBy'), 'Sorted by DE status');
  await t.page.click('thead th button[data-sort="price"]');
  const hi = await firstName();
  check('jobs: price sorts high to low first, arrow shown', [await sortState(), (await text(t.page, 'thead th[aria-sort] button')).includes('↓')], [['price:descending'], true]);
  await t.page.click('thead th button[data-sort="price"]');
  check('jobs: a second click flips it', [await sortState(), (await firstName()) !== hi], [['price:ascending'], true]);
  await t.page.click('thead th button[data-sort="name"]');
  const names = await t.page.$$eval('#rows tr td.nm a', as => as.map(a => a.textContent));
  check('jobs: name sorts A to Z', names, names.slice().sort((a, b) => a.localeCompare(b)));
  await t.page.click('#typ button[data-v="pitch"]');
  check('jobs: type filter', await t.page.$$eval('#rows tr', els => els.length), 1);
  check('jobs: to link box', (await text(t.page, '#n2')).includes('20 Sample Ave 7B'), true);
  await t.page.focus('#typ button[data-v="listing"]'); await t.page.keyboard.press('Enter');
  check('jobs: keyboard focus stays on the Type button', await t.page.evaluate(() => [document.activeElement.dataset.v, document.activeElement.getAttribute('aria-pressed'), document.querySelector('#typ button[data-v="pitch"]').getAttribute('aria-pressed')]), ['listing', 'true', 'false']);
  check('jobs: no page errors', t.errors, []);
  await t.ctx.close();
  }

  /* ---------- the Match page ---------- */
  if (part(2)) {
  /* the owner's one line when the desktop app's questions to Claude were stopped for the day (helper/usage.js) */
  {
    const stop = { kind: 'usage', started_at: iso(NOW - 2 * 3600e3), ok: false, errors: [{ detail: 'today\'s limit of 300 questions to Claude is used; the rest wait for tomorrow' }] };
    const signedOut = { kind: 'usage', started_at: iso(NOW - 2 * 3600e3), ok: false, errors: [{ detail: 'Claude turned the question down (401: Failed to authenticate: this login reached its time limit); nothing asks again until tomorrow' }] };
    const note = async o => { const x = await open(browser, Object.assign({ path: '/workspace/match/' }, o)); await x.page.waitForTimeout(300); const v = await x.page.evaluate(() => { const e = document.getElementById('usageNote'); return e.hidden ? null : e.textContent; }); await x.page.context().close().catch(() => {}); return v; };
    check('match: the owner sees one line when the questions to Claude stopped in the last day', /paused: today's limit of 300 questions to Claude is used.*Nothing is lost/.test(await note({ rows: rowsFor({ sync_runs: [stop] }) }) || ''), true);
    check('match: a sign-out on the PC says so, and what to run', /signed out on Matt's PC.*claude auth login/.test(await note({ rows: rowsFor({ sync_runs: [signedOut] }) }) || ''), true);
    check('Overview: the owner sees the sign-out, not the daily limit; nobody else sees either', [
      /signed out on Matt's PC/.test(await note({ path: '/workspace/', rows: rowsFor({ sync_runs: [signedOut] }) }) || ''),
      await note({ path: '/workspace/', rows: rowsFor({ sync_runs: [stop] }) }),
      await note({ path: '/workspace/', rows: rowsFor({ sync_runs: [signedOut] }), members: [{ name: 'Katie Cook', initials: 'KC', role: 'admin' }] })], [true, null, null]);
    {   // automatic changes stopped at 50 people in an hour (0077)
      const rows = () => rowsFor({ notices: [{ id: 7, at: iso(NOW - 3600e3), job: 'the name fix', n: 9, stop: true, cleared_at: null }] });
      const at = o => open(browser, Object.assign({ path: '/workspace/match/' }, o)), say = x => x.page.evaluate(() => { const e = document.getElementById('stopNote'); return e.hidden ? null : e.textContent; });
      const a = await at({ rows: rows() }); await a.page.waitForTimeout(300);
      check('match: the owner sees that automatic changes stopped, which one did it, and the button', /have stopped.*more than 50 people.*stopped it: the name fix.*Start them again/.test(await say(a) || ''), true);
      const asked = []; await a.page.route('**/rpc/clear_stop', r => { asked.push(r.request().postData()); r.fulfill({ status: 200, contentType: 'application/json', body: 'true' }); });
      await a.page.click('#stopNote button'); await a.page.waitForTimeout(200);
      check('match: the button clears that one stop and says so', [asked, await say(a)], [['{"p_id":7}'], 'Automatic changes will start again within a minute.']);
      const b = await at({ rows: rows(), members: [{ name: 'Katie Cook', initials: 'KC', role: 'admin' }] }); await b.page.waitForTimeout(300); const c = await at({}); await c.page.waitForTimeout(300);
      check('match: nobody else sees it, and nothing shows with no stop', [await say(b), await say(c)], [null, null]);
      for (const x of [a, b, c]) await x.page.context().close().catch(() => {});
    }
    check('match: no line with no stop, with an old one, or for anyone but the owner', [
      await note({}),
      await note({ rows: rowsFor({ sync_runs: [Object.assign({}, stop, { started_at: iso(NOW - 30 * 3600e3) })] }) }),
      await note({ rows: rowsFor({ sync_runs: [stop] }), members: [{ name: 'Katie Cook', initials: 'KC', role: 'admin' }] })], [null, null, null]);
  }
  t = await open(browser, { path: '/workspace/match/' });
  mp = t.page;
  check('match: no page errors', t.errors, []);
  const propsRead = (t.urls.find(x => /^GET \/rest\/v1\/properties\?select=/.test(x) && !/de_listing_id=eq/.test(x)) || '');
  const propCols = (/select=([^&]*)/.exec(propsRead) || [])[1] ? /select=([^&]*)/.exec(propsRead)[1].split(',') : [];
  check('match: the properties read has the columns the page\'s buildJobs reads (dev_project_id, place_id, scan, created_at)', ['dev_project_id', 'place_id', 'scan', 'created_at'].filter(c => propCols.indexOf(c) === -1), []);
  check('match: one card per property, the roster last', await mp.$$eval('.mg', els => els.map(e => e.dataset.kind)).then(k => [k[0], k[k.length - 1], k.filter(x => x === 'job').length > 0]), ['job', 'roster', true]);
  const card100 = await mp.$$eval('.mg[data-kind="job"]', gs => gs.filter(g => g.querySelector('h3').textContent.includes('100 Example St 4A')).map(g => ({ lines: g.querySelectorAll('.mline').length, text: g.textContent })))
    .then(x => x[0] || { lines: 0, text: '' });
  check('match: its lines say where to fix each and who Asana names', [card100.lines, card100.text.includes('Fix in Asana'), /[Ff]ix on DE/.test(card100.text), card100.text.includes('Elyse Gutman')], [3, true, true, true]);
  check('match: Open in Asana on each line', await mp.$eval('.mg[data-kind="job"] .mline a.asana', a => [a.getAttribute('href'), a.target]), ['https://app.asana.com/0/1/1201', '_blank']);
  check('match: the codes explained in the key card under the cards (opened here), not a side column', [await visible(mp, 'section#key'), (await mp.$$eval('#keyList li', l => l.length)) > 3, await mp.$$eval('.mx, aside#key', e => e.length)], [true, true, 0]);
  check('match: M7 offers the link to paste', await mp.$$eval('.mline button[data-copy]', els => els.map(e => e.dataset.copy)), ['https://drive.google.com/drive/folders/abc']);
  check('match: roster drift uses the latest People read only', [(await text(mp, '.mg[data-kind="roster"]')).includes('Eve Newcomer is in Asana'), (await text(mp, '.mg[data-kind="roster"]')).includes('Old Person')], [true, false]);
  check('match: total in the header, the overview count', (await text(mp, '#lead')).startsWith('4 errors in all'), true);
  check('match: footer links resolve from a sub-page', await mp.$$eval('.foot .foot-links a', els => els.map(e => e.href.replace(location.origin, ''))),
    ['/workspace/guide/', '/listing-rules/', '/workspace/platforms/', '/workspace/deals/', '/workspace/#tasks', 'mailto:matthew@gvcrealestateteam.com']);
  // the side panel is the same on every page: the Drive row shows its state, but no read-only banner here
  check('match: the Drive row as on every page, no read-only banner', [await visible(mp, '#wsDrive'), await visible(mp, '.banner')], [true, false]);
  check('match: the nav count, from the page', await mp.$eval('.nav a[data-nav="match"]', a => a.getAttribute('data-count')), '4');
  await tapMenu(mp, '.mline[data-key="M3"] [data-dismiss]');
  check('dismiss: asks for a reason', await visible(mp, '.mline[data-key="M3"] input.reason'), true);
  await mp.click('.mline[data-key="M3"] [data-confirm]');
  check('dismiss: refused without a reason', [(await text(mp, '.mline[data-key="M3"] .msg')).includes('reason'), t.writes.length], [true, 0]);
  await mp.fill('.mline[data-key="M3"] input.reason', 'Agent says Asana is right; DE updates Monday');
  await mp.click('.mline[data-key="M3"] [data-confirm]');
  await mp.waitForTimeout(400);
  const mpatch = t.writes.find(w => /^PATCH properties/.test(w)) || '';
  const mbody = JSON.parse(mpatch.slice(mpatch.indexOf('{')) || '{}');
  const dm = ((mbody.match || {}).dismissed || {}).M3 || {};
  check('dismiss: version-checked update', [/id=eq\.p1/.test(mpatch), /version=eq\.3/.test(mpatch)], [true, true]);
  check('dismiss: match.dismissed by key, with the values, reason and who', [dm.values, dm.reason, dm.by, !!dm.at, (mbody.match.list || []).length], [{ asana: 4750000, de: 4500000 }, 'Agent says Asana is right; DE updates Monday', 'Matt Bloomfield', true, 3]);
  check('dismiss: a changes row, source match', t.writes.some(w => /^POST changes .*"property_id":"p1".*"field":"match".*"source":"match"/.test(w) && /Agent says Asana is right/.test(w)), true);
  await t.ctx.close();
  t = await open(browser, { path: '/workspace/match/', conflict: true });
  await tapMenu(t.page, '.mline[data-key="M3"] [data-dismiss]');
  await t.page.fill('.mline[data-key="M3"] input.reason', 'x');
  await t.page.click('.mline[data-key="M3"] [data-confirm]');
  await t.page.waitForTimeout(400);
  check('dismiss: conflict refused, nothing logged', [(await text(t.page, '.mline[data-key="M3"] .msg')).includes('Someone changed'), t.writes.some(w => /^POST changes/.test(w))], [true, false]);
  await t.ctx.close();
  /* "12 to fix" on an Overview row: all of it inside its own column, clear of the name, the faces and the arrow, on a phone and a computer */
  for (const width of [390, 768, 1280]) {
    const R = rowsFor(), m = R.properties.find(x => x.id === 'p1').match;
    m.dismissed = {}; m.list = Array.from({ length: 12 }, (_, i) => Object.assign({}, m.list[0], { key: 'M3:made-up-' + i }));
    t = await open(browser, { path: '/workspace/', rows: R, viewport: { width, height: 900 } });
    const at = 'a:is(.pj,.hc)[href*="100-example"]';   // a card on a phone
    if (width === 390) await t.page.click('#chips [data-f="all"]');   // a phone opens on Active, and this one is in contract
    await t.page.waitForSelector(at + ' .pj-e');
    check('overview at ' + width + ' px: a two-digit count fits', await t.page.$eval(at, a => {
      const box = e => e.getBoundingClientRect(), e = a.querySelector('.pj-e'), r = document.createRange(); r.selectNodeContents(e);
      const w = box(r), row = box(a), hits = [...a.querySelectorAll('.pj-n b, .pj-n .chip, .hc-n b, .hc-n .chip, .pj-m, .pj-d, .faces > *, .ph-caret-right')].filter(o => { const b = box(o); return b.width && b.left < w.right - 0.5 && b.right > w.left + 0.5 && b.top < w.bottom - 0.5 && b.bottom > w.top + 0.5; }).map(o => o.className || o.tagName);
      return [e.textContent.trim(), hits, w.right <= row.right + 0.5, e.scrollWidth <= e.clientWidth + 1];
    }), ['12 to fix', [], true, true]);
    await t.ctx.close();
  }

  /* a reason half typed on one line stays when another line is acted on, and Escape shuts it */
  t = await open(browser, { path: '/workspace/match/' });
  await tapMenu(t.page, '.mline[data-key="M3"] [data-dismiss]'); await t.page.fill('.mline[data-key="M3"] input.reason', 'half a reas');
  const reasonBox = () => t.page.$eval('.mline[data-key="M3"]', li => [li.querySelector('.dz').hidden, li.querySelector('input.reason').value]);
  await t.page.evaluate(() => { document.querySelector('#groups .mline[data-key="M3"]').dataset.old = '1'; });
  await tapMenu(t.page, '.mline:not([data-key="M3"]) [data-claim]'); await t.page.waitForFunction(() => !document.querySelector('#groups .mline[data-old]') && document.querySelector('#groups .mline[data-key="M3"]'));
  check('dismiss: a half-typed reason stays when another line is acted on', await reasonBox(), [false, 'half a reas']);
  await t.page.focus('.mline[data-key="M3"] input.reason'); await t.page.keyboard.press('Escape');
  check('dismiss: Escape shuts the reason box and goes back to More', [(await reasonBox())[0], await t.page.evaluate(() => document.activeElement.closest('.mline').dataset.key + ' ' + document.activeElement.tagName)], [true, 'M3 SUMMARY']);
  await t.ctx.close();
  // one state's manager never sees the state buttons, not even while the page loads
  t = await open(browser, { path: '/workspace/match/', slow: 'properties', members: [{ name: 'Olly Example', initials: 'OE', role: 'ops', market: 'NYC', markets: ['NYC'] }] });
  check('errors: no state buttons while it loads', await visible(t.page, '#mkt'), false);
  await t.ctx.close();

  /* a dismissed line, and the way back: Undo straight after, and Dismissed further down (made-up data; the page reads the row again first) */
  {
    const HID = { values: { asana: 4750000, de: 4500000 }, reason: 'Checked with the agent', by: 'Pat Example', at: '2026-12-01T12:00:00Z' };
    const withHid = (more, list) => { const R = rowsFor(), p = R.properties.find(x => x.id === 'p1'); p.match = JSON.parse(JSON.stringify(p.match)); p.match.dismissed = Object.assign({ M3: HID }, more || {}); if (list) p.match.list = list(p.match.list); return R; };
    const back = '#dismissed .mline[data-key="M3"] [data-back]', did = p => text(p, '#didT');
    const patchOf = x => { const w = x.writes.filter(y => /^PATCH/.test(y)).pop() || ''; return [w, JSON.parse(w.slice(w.indexOf('{')) || '{}')]; };
    let R = withHid({ M9: { values: null, reason: 'an old one', by: 'Pat Example', at: '2026-11-01T12:00:00Z' } });
    t = await open(browser, { path: '/workspace/match/', rows: R });
    check('dismissed: its own list, with why, who and when; not among the errors; one that is fixed since is not listed', [await t.page.$$eval('#groups .mline[data-key="M3"]', e => e.length), await t.page.$$eval('#dismissed .mline', e => e.length), /Pat Example, Dec 1.*: Checked with the agent/.test(await text(t.page, '#dismissed .why'))], [0, 1, true]);
    await t.page.focus(back); await t.page.keyboard.press('Enter'); await t.page.waitForSelector('#did:not([hidden])');
    let [w, b] = patchOf(t);
    check('dismissed: Bring back (by keyboard) takes out that one entry alone, version-checked, and logs it', [/id=eq\.p1/.test(w) && /version=eq\.3/.test(w), Object.keys(b), Object.keys(b.match.dismissed), b.match.list.length, t.writes.some(x => /^POST changes .*"new_value":"M3".*Brought back.*"source":"match"/.test(x)), await did(t.page), await visible(t.page, '#didUndo')], [true, ['match'], ['M9'], 3, true, 'Back on the list.', false]);
    await t.ctx.close();

    // Undo works each time, not only the first; and a Bring back that fails never offers Undo for another line
    R = rowsFor(); t = await open(browser, { path: '/workspace/match/', rows: R });
    const p1 = R.properties.find(x => x.id === 'p1');
    t.page.on('request', r => { if (r.method() === 'PATCH') p1.match.dismissed = JSON.parse(r.postData()).match.dismissed; });   // the row holds what was saved, as the database does
    for (const turn of ['first', 'second']) {
      await tapMenu(t.page, '.mline[data-key="M3"] [data-dismiss]'); await t.page.fill('.mline[data-key="M3"] input.reason', turn);
      await t.page.keyboard.press('Enter'); await t.page.waitForSelector('#didUndo:not([hidden])');
      check('undo: can be pressed, the ' + turn + ' time', await t.page.evaluate(() => [document.getElementById('didUndo').disabled, document.activeElement.id]), [false, 'didUndo']);
      const sent = t.writes.length; await t.page.keyboard.press('Enter'); await t.page.waitForFunction(() => document.getElementById('didT').textContent === 'Back on the list.');
      check('undo: saves, the ' + turn + ' time', t.writes.length - sent, 2);
      await t.page.evaluate(() => document.getElementById('didOk').click());
    }
    await t.ctx.close();
    R = withHid();
    t = await open(browser, { path: '/workspace/match/', rows: R, refusePatch: true });
    await t.page.click(back); await t.page.waitForSelector('#did:not([hidden])');
    check('dismissed: a save the database refuses says so, offers no Undo, and can be tried again', [/^Couldn.t bring it back/.test(await did(t.page)), await visible(t.page, '#didUndo'), await t.page.$eval(back, b => b.disabled)], [true, false, false]);
    await t.ctx.close();

    // the row changed between opening the page and pressing it: what the other person did stays
    R = withHid(); t = await open(browser, { path: '/workspace/match/', rows: R });
    { const p = R.properties.find(x => x.id === 'p1'); p.version = 9; p.match.dismissed['M5:closedOn'] = { values: { asana: 'a', de: 'b' }, reason: 'theirs', by: 'Pat Example', at: '2026-12-02T12:00:00Z' }; }
    await t.page.click(back); await t.page.waitForSelector('#did:not([hidden])'); [w, b] = patchOf(t);
    check('dismissed: someone else changed the row before: their entry is kept', [/version=eq\.9/.test(w), Object.keys(b.match.dismissed)], [true, ['M5:closedOn']]);
    await t.ctx.close();
    t = await open(browser, { path: '/workspace/match/', rows: withHid(), conflict: true });
    await t.page.click(back); await t.page.waitForSelector('#did:not([hidden])');
    check('dismissed: someone changes it at the same moment: nothing overwritten or logged, and it says so', [/^Someone changed this listing meanwhile/.test(await did(t.page)), t.writes.some(x => /^POST changes/.test(x)), await visible(t.page, back)], [true, false, true]);
    await t.ctx.close();
    // fixed since the page was opened
    R = withHid(); t = await open(browser, { path: '/workspace/match/', rows: R });
    { const p = R.properties.find(x => x.id === 'p1'); p.match.list = p.match.list.filter(m => m.key !== 'M3'); }
    await t.page.click(back); await t.page.waitForSelector('#did:not([hidden])');
    check('dismissed: fixed since: says so, and it is not an open error', [/^This one is already fixed/.test(await did(t.page)), await t.page.$$eval('.mline[data-key="M3"]', e => e.length)], [true, 0]);
    await t.ctx.close();

    // Undo straight after Dismiss: on a phone too, still there ten seconds later
    R = rowsFor(); t = await open(browser, { path: '/workspace/match/', rows: R, viewport: { width: 390, height: 844 } });
    await tapMenu(t.page, '.mline[data-key="M3"] [data-dismiss]'); await t.page.fill('.mline[data-key="M3"] input.reason', 'by mistake');
    R.properties.find(x => x.id === 'p1').match.dismissed = { M3: Object.assign({}, HID, { reason: 'by mistake' }) };   // as the database has it once saved
    await t.page.keyboard.press('Enter'); await t.page.waitForSelector('#didUndo:not([hidden])');
    check('undo: the button is there after Dismiss, focused, a full tap, inside the screen and above the tabs', await t.page.evaluate(() => { const r = document.getElementById('didUndo').getBoundingClientRect(), n = document.querySelector('.nav').getBoundingClientRect(); return [document.activeElement.id, r.height >= 44, r.right <= innerWidth && r.bottom <= n.top]; }), ['didUndo', true, true]);
    await t.page.waitForTimeout(10000);
    check('undo: still there ten seconds later', await visible(t.page, '#didUndo'), true);
    await t.page.keyboard.press('Enter'); await t.page.waitForFunction(() => document.getElementById('didT').textContent === 'Back on the list.');
    [w, b] = patchOf(t);
    check('undo: takes the dismissal out again', [Object.keys(b.match.dismissed), t.errors], [[], []]);
    await t.ctx.close();

    // an ops manager: their own states' lines only, as in the list above
    for (const [mk, n] of [['NYC', 1], ['NJ', 0]]) {
      t = await open(browser, { path: '/workspace/match/', rows: withHid(), members: [{ name: 'Olly Example', initials: 'OE', role: 'ops', market: mk, markets: [mk] }] });
      check('dismissed, ops ' + mk + ': ' + (n ? 'sees the New York line' : 'does not see a New York line'), await t.page.$$eval('#dismissed .mline', e => e.length), n);
      await t.ctx.close();
    }
    // Dismissed covers exactly the lines each person sees on the list, another state's developments included (Matt, 2026-12-14: "yes ops should see errors for other states devs")
    const keysIn = (p, box) => p.$$eval(box + ' .mline[data-id]:not([data-id=""])', e => e.map(li => li.dataset.table + ' ' + li.dataset.id + ' ' + li.dataset.key).sort());
    const elsewhere = hide => { const R = rowsFor(); R.dev_projects.forEach(d => { d.market = 'NJ'; }); if (hide) R.properties.concat(R.dev_projects).forEach(x => { const m = x.match; if (m) m.dismissed = Object.fromEntries((m.list || []).map(l => [l.key, { values: l.values, reason: 'made up', by: 'Pat Example', at: '2026-12-01T12:00:00Z' }])); }); return R; };
    for (const [role, mks] of [['owner', null], ['admin', null], ['marketing', null], ['ops', ['NYC']], ['ops', ['NJ', 'FL']]]) {
      const who = [{ name: 'Olly Example', initials: 'OE', role, market: mks && mks[0], markets: mks }];
      t = await open(browser, { path: '/workspace/match/', rows: elsewhere(false), members: who }); const open1 = await keysIn(t.page, '#groups'); await t.ctx.close();
      t = await open(browser, { path: '/workspace/match/', rows: elsewhere(true), members: who }); const shut1 = await keysIn(t.page, '#dismissed'), left1 = await keysIn(t.page, '#groups'); await t.ctx.close();
      check('dismissed, ' + role + (mks ? ' ' + mks.join(' and ') : '') + ': the same lines as the list, a New Jersey development\'s too', [shut1, left1, open1.some(k => /^dev_projects /.test(k))], [open1, [], true]);
    }
    // the desktop app's next read: a dismissal is kept, one that was undone stays undone
    const MC = require('../assets/js/match-check.js'), L3 = withHid().properties.find(x => x.id === 'p1').match;
    const kept = MC.merge(L3, L3.list, '2026-12-27T12:00:00Z').match, gone = MC.merge({ list: L3.list, dismissed: {} }, L3.list, '2026-12-27T12:00:00Z').match;
    check('the desktop app\'s next read keeps a dismissal, and leaves an undone one undone', [Object.keys(kept.dismissed), MC.applyDismissed(kept.list, kept.dismissed).length, Object.keys(gone.dismissed), MC.applyDismissed(gone.list, gone.dismissed).length], [['M3'], 2, [], 3]);
  }
  /* dismiss when the sign-in can't be read: refused in plain words, never credited to Matt */
  for (const [label, fail] of [['whoAmI fails', () => Promise.reject(new Error('net'))], ['whoAmI says checkFailed', () => Promise.resolve({ checkFailed: true })], ['whoAmI has no name', () => Promise.resolve({ role: 'owner' })]]) {
    t = await open(browser, { path: '/workspace/match/' });
    await t.page.evaluate(src => { window.GVC_PROPS.whoAmI = new Function('return (' + src + ')')(); }, fail.toString());
    await tapMenu(t.page, '.mline[data-key="M3"] [data-dismiss]');
    await t.page.fill('.mline[data-key="M3"] input.reason', 'a reason');
    await t.page.click('.mline[data-key="M3"] [data-confirm]');
    await t.page.waitForTimeout(400);
    check('dismiss: ' + label + ': refused in plain words, nothing written, never Matt', [await text(t.page, '.mline[data-key="M3"] .msg'), t.writes.length, t.writes.some(w => /Matt/.test(w))], ['We couldn\'t check your sign-in. Reload the page.', 0, false]);
    await t.ctx.close();
  }
  /* the Errors page before its tables exist: plain words, the technical detail only in the console */
  t = await open(browser, { path: '/workspace/match/', missing: ['properties'] });
  check('match: a refused read says it plainly with a way on, no migration number on the page', [/^The Errors page couldn't load.*Reload the page$/s.test(await text(t.page, '#gate')), /migration|\b000\d\b/i.test(await text(t.page, '#gate'))], [true, false]);
  check('match: the technical detail goes to the console', t.warns.some(w => /migration/i.test(w)), true);
  await t.ctx.close();
  // the button really reloads: the second read works, and the page draws
  t = await open(browser, { path: '/workspace/jobs/', missing: ['properties'] });
  check('resell: a refused read offers a reload', /^The listings couldn't load.*Reload the page$/s.test(await text(t.page, '#gate')), true);
  await Promise.all([t.page.waitForNavigation(), t.page.click('#gateBtn')]);
  check('resell: Reload the page reloads this page', new URL(t.page.url()).pathname, '/workspace/jobs/');
  await t.ctx.close();
  /* lines with no job: GVC-listed on DE with no job, and tasks the last Asana sync couldn't link */
  t = await open(browser, { path: '/workspace/match/', rows: rowsFor({
    de_listings: [{ de_listing_id: '9101', gvc_listed: true, property_id: null, ignored: false, courtesy: 'Douglas Elliman: Test Agent', raw: { listingUrl: 'https://www.elliman.com/x/9101' }, checked_at: iso(NOW - 864e5) },
      { de_listing_id: '9103', gvc_listed: true, property_id: null, ignored: true }],
    sync_runs: [{ kind: 'asana', started_at: iso(NOW - 7200e3), ok: true, totals: { unlinked: [{ gid: '1499', name: '6 Old Pl', why: 'same address' }] } },
      { kind: 'asana', started_at: iso(NOW - 3600e3), ok: true, totals: { unlinked: [{ gid: '1500', name: '7 Lone Pl', why: 'no street number' }, { gid: '1501', name: '8 Ignored Pl', why: 'same address' }] } }],
    asana_tasks: [{ gid: '1501', ignored: true }] }) });
  mp = t.page;
  const asanaGroup = (await text(mp, '.mg[data-kind="loose"]')) || '';
  check('match: DE-only listing shows under Not linked to a job', [asanaGroup.includes('DE listing 9101'), asanaGroup.includes('On DE, not in Asana.'), asanaGroup.includes('9103')], [true, true, false]);
  check('match: Open on DE link', await mp.$eval('.mline[data-key="M2:de:9101"] a.de', a => a.getAttribute('href')).catch(() => null), 'https://www.elliman.com/x/9101');
  check('match: unlinked tasks from the latest run, ignored left out', [asanaGroup.includes('7 Lone Pl'), asanaGroup.includes('Asana task not linked'), asanaGroup.includes('8 Ignored Pl'), asanaGroup.includes('6 Old Pl')], [true, true, false, false]);
  check('match: they count apart, in a card of their own', [await text(mp, '#lead'), await mp.$eval('.mg[data-kind="loose"]', m => m.closest('.card').querySelector('.n').textContent)], ['4 errors in all', '2']);
  check('match: no page errors with loose lines', t.errors, []);
  await t.ctx.close();
  /* Link by hand (tune-up A): a loose line can be linked to a job, or set aside */
  t = await open(browser, { path: '/workspace/match/', rows: handRows() });
  mp = t.page;
  check('hand link: no page errors', t.errors, []);
  check('hand link: DE line offers Link to a job and Not ours', await mp.$$eval('.mline[data-key="M2:de:9201"] button[data-link], .mline[data-key="M2:de:9201"] button[data-aside]', els => els.map(e => e.textContent.trim())), ['Link to a listing', 'Not ours']);
  check('hand link: Asana line offers Link to a job and Ignore', await mp.$$eval('.mline[data-key="link:1600"] button[data-link], .mline[data-key="link:1600"] button[data-aside]', els => els.map(e => e.textContent.trim())), ['Link to a listing', 'Ignore']);
  check('hand link: a job\'s own mismatch has neither', await mp.$$eval('.mline[data-key="M3"] button[data-link], .mline[data-key="M3"] button[data-aside]', els => els.length), 0);
  check('hand link: the DE line shows its address', ((await text(mp, '.mline[data-key="M2:de:9201"]')) || '').includes('1006 Pheasant Ln 204 · DE listing 9201'), true);
  await mp.click('.mline[data-key="M2:de:9201"] button[data-link]').catch(() => {});
  check('picker: opens', await visible(mp, 'dialog.gvc-mlink'), true);
  check('picker: same street first, then the market\'s other jobs; no other market', await pickerList(mp).catch(() => null),
    ['# Same street', '1006 Pheasant Ln Wall', '# Other listings in NJ', '12 Sample Lane']);
  await mp.fill('#mlSearch', 'sample').catch(() => {});
  check('picker: search', await mp.$$eval('dialog.gvc-mlink #mlList button span:first-child', els => els.map(e => e.textContent.trim())), ['12 Sample Lane']);
  await mp.click('#mlCancel').catch(() => {});
  check('picker: Cancel closes, nothing written', [await visible(mp, 'dialog.gvc-mlink'), t.writes], [false, []]);
  await mp.click('.mline[data-key="M2:de:9201"] button[data-link]').catch(() => {});
  const readsBefore = t.reads.length;
  await mp.click('dialog.gvc-mlink button[data-id="pw"]').catch(() => {});
  await mp.waitForTimeout(500);
  check('link DE: the job gets the DE id, versioned', t.writes.filter(w => /^PATCH properties/.test(w)), ['PATCH properties ?id=eq.pw&version=eq.2 {"de_listing_id":"9201"}']);
  check('link DE: the DE listing gets the job', t.writes.filter(w => /^PATCH de_listings/.test(w)), ['PATCH de_listings ?de_listing_id=eq.9201 {"property_id":"pw"}']);
  check('link DE: one change row, Linked to DE by hand, source Matt', t.writes.filter(w => /^POST changes/.test(w)).map(w => JSON.parse(w.slice(w.indexOf('{')))),
    [{ property_id: 'pw', field: 'de_listing_id', old_value: null, new_value: '9201', note: 'Linked to DE by hand', source: 'Matt' }]);
  check('link DE: the picker closes and the page reloads', [await visible(mp, 'dialog.gvc-mlink'), t.reads.length > readsBefore, t.errors], [false, true, []]);
  await t.ctx.close();

  t = await open(browser, { path: '/workspace/match/', rows: handRows() });
  mp = t.page;
  await mp.click('.mline[data-key="M2:de:9202"] button[data-link]').catch(() => {});
  await mp.click('dialog.gvc-mlink button[data-id="p3"]').catch(() => {});
  await mp.waitForTimeout(300);
  check('link DE: a rental DE listing and a sale job: refused in plain words, nothing written', [await text(mp, '#mlMsg'), t.writes],
    ['This DE listing is a rental and yours is a sale, so they can\'t be linked.', []]);
  await mp.click('#mlCancel').catch(() => {});
  await mp.click('.mline[data-key="link:1600"] button[data-link]').catch(() => {});
  check('link Asana: the job on the same street, in the task\'s market', await pickerList(mp).then(x => x.slice(0, 3)).catch(() => null),
    ['# Same street', '52 E4 10FL', '# Other listings in NYC']);
  await mp.click('dialog.gvc-mlink button[data-id="pe"]').catch(() => {});
  await mp.waitForTimeout(500);
  check('link Asana: the job gets the gid, the task gets the job, one change row', [t.writes.filter(w => /^PATCH/.test(w)),
    t.writes.filter(w => /^POST changes/.test(w)).map(w => JSON.parse(w.slice(w.indexOf('{'))))],
    [['PATCH properties ?id=eq.pe&version=eq.5 {"asana_gid":"1600"}', 'PATCH asana_tasks ?gid=eq.1600 {"property_id":"pe"}'],
      [{ property_id: 'pe', field: 'asana_gid', old_value: null, new_value: '1600', note: 'Linked to Asana by hand', source: 'Matt' }]]);
  await t.ctx.close();

  t = await open(browser, { path: '/workspace/match/', rows: handRows() });
  mp = t.page;
  await tapMenu(mp, '.mline[data-key="M2:de:9201"] button[data-aside]').catch(() => {});
  await tapMenu(mp, '.mline[data-key="M2:de:9201"] button[data-aside]').catch(() => {});   // the first click asks (overhaul 1a)
  await mp.waitForTimeout(400);
  await tapMenu(mp, '.mline[data-key="link:1600"] button[data-aside]').catch(() => {});
  await tapMenu(mp, '.mline[data-key="link:1600"] button[data-aside]').catch(() => {});   // the first click asks (overhaul 1a)
  await mp.waitForTimeout(400);
  check('not ours / ignore: ignored = true, no change row without an owner', t.writes,
    ['PATCH de_listings ?de_listing_id=eq.9201 {"ignored":true}', 'PATCH asana_tasks ?gid=eq.1600 {"ignored":true}']);
  check('not ours / ignore: no page errors', t.errors, []);
  await t.ctx.close();

  t = await open(browser, { path: '/workspace/match/', rows: handRows(), conflict: true });
  mp = t.page;
  await mp.click('.mline[data-key="M2:de:9201"] button[data-link]').catch(() => {});
  await mp.click('dialog.gvc-mlink button[data-id="pw"]').catch(() => {});
  await mp.waitForTimeout(400);
  check('link: a version conflict says so and writes nothing more', [(await text(mp, '#mlMsg')), t.writes.filter(w => !/^PATCH properties/.test(w))],
    ['Someone changed this listing meanwhile. Reload the page and link it again.', []]);
  await t.ctx.close();

  /* decision 43, by role: Link to a job is the owner's, admins' and ops managers' (canLink); Mark fixed, Undo and Unclaim keep their roles (canFix);
     Not ours and Ignore are drawn for everyone */
  // stage 8: ops (given NYC) see only the NYC loose line (old: every loose line, with a market-less ops and team member); an agent sees no loose line at all (old: Not ours and Ignore)
  for (const [role, link, fix, aside] of [['owner', true, true, ['Not ours', 'Ignore']], ['admin', true, true, ['Not ours', 'Ignore']], ['ops', true, true, ['Ignore']], ['marketing', false, true, ['Not ours', 'Ignore']], ['team', false, false, []]]) {   // R3: the New York ops manager fixes the claimed line, which is on a New York listing
    t = await open(browser, { path: '/workspace/match/', rows: handRows({ match_claims: [
      { owner_table: 'properties', owner_id: 'p1', key: 'M3', claimed_name: 'Matt Bloomfield', claimed_at: iso(NOW - 864e5) }] }), members: [{ name: 'Someone', initials: 'S', role, market: 'NYC' }] });
    check('errors, ' + role + ': Link to a job ' + (link ? 'shown' : 'not shown') + ', Mark fixed ' + (fix ? 'shown' : 'not shown') + ', ' + (aside.length ? aside.join(' and ') : 'no loose line'),
      [await t.page.$$eval('button[data-link]', e => e.length > 0), await t.page.$$eval('button[data-fix]', e => e.length > 0),
        await t.page.$$eval('.mline[data-key="M2:de:9201"] button[data-aside], .mline[data-key="link:1600"] button[data-aside]', els => els.map(e => e.textContent.trim()))],
      [link, fix, aside]);
    await t.ctx.close();
  }
  /* a listing whose Asana task was deleted: the button links its new task, never opens the deleted one */
  const goneRows = handRows({ asana_tasks: [{ gid: '1700', kind: 'listing', side: 'List Side', name: 'The new task', section: 'Active', ignored: false, property_id: null }] });
  { const p = goneRows.properties.find(x => x.id === 'p1'); p.asana_gid = '99'; p.asana = Object.assign({}, p.asana, { gid: '99', gone: iso(NOW - 864e5) });
    p.match = { list: [{ code: 'M2', key: 'M2', text: 'Asana task gone.', fixAt: 'Asana', who: [], values: { asanaGid: '99' } }], dismissed: {} }; }
  t = await open(browser, { path: '/workspace/match/', rows: goneRows });
  mp = t.page;
  const goneLine = () => mp.$eval('.mline[data-key="M2"][data-id="p1"]', e => [[...e.querySelectorAll('.act > *:not(details)')].map(x => x.textContent), e.querySelectorAll('a.fix, a.asana').length, (e.querySelector('.st') || { textContent: '' }).textContent]);
  check('gone task: Link its new task, and no link to the deleted one', await goneLine(), [['Link its new task'], 0, '']);
  await mp.click('.mline[data-key="M2"][data-id="p1"] button[data-relink]');
  await mp.click('dialog.gvc-mlink button:has-text("The new task")');
  await mp.waitForFunction(() => !document.querySelector('dialog.gvc-mlink')).catch(() => {});
  check('gone task: the listing takes the new task', [t.writes.some(w => /^PATCH properties/.test(w) && /1700/.test(w)), t.errors], [true, []]);
  await t.ctx.close();
  goneRows.properties.find(x => x.id === 'p1').asana_gid = '1700';
  t = await open(browser, { path: '/workspace/match/', rows: goneRows });
  mp = t.page;
  check('gone task: once linked it waits for the sync, with nothing left to press', await goneLine(), [[], 0, 'Linked. This line goes at the next sync']);
  await t.ctx.close();
  t = await open(browser, { path: '/workspace/match/', rows: handRows(), refusePatch: true });
  mp = t.page;
  await mp.click('.mline[data-key="M2:de:9201"] button[data-link]').catch(() => {});
  await mp.click('dialog.gvc-mlink button[data-id="pw"]').catch(() => {});
  await mp.waitForTimeout(400);
  check('link: a refusal for the role says it in plain words, never the database\'s sentence; nothing half-saved', [await text(mp, '#mlMsg'), t.writes.filter(w => !/^PATCH properties/.test(w))],
    ['Only the owner, admins and ops managers can change this.', []]);
  await t.ctx.close();

  const linkedRows = handRows();
  linkedRows.properties.find(p => p.id === 'pe').asana_gid = '1600';
  t = await open(browser, { path: '/workspace/match/', rows: linkedRows });
  check('link Asana: a task linked by hand since the last run is off the list', await t.page.$$eval('.mline[data-key="link:1600"]', els => els.length), 0);
  await t.ctx.close();

  /* a line naming two people shows once, under its property (Matt, 10-29: no repeats by person) */
  const R6 = rowsFor();
  const m6 = (stage, who) => ({ list: [{ code: 'M6', key: 'M6', text: 'No Drive folder is linked, and the job is ' + stage + '.', values: { folder: null, stage }, fixAt: 'Drive', who, since: '2026-10-14' }], dismissed: {} });
  R6.properties[1].match = m6('Live', ['Elyse Gutman']);
  R6.properties[2].match = m6('Live', ['Pat Builder', 'Elyse Gutman']);
  t = await open(browser, { path: '/workspace/match/', rows: R6 });
  mp = t.page;
  check('match M6: no page errors', t.errors, []);
  check('match M6: each line once, however many people it names', await mp.$$eval('.mline[data-key="M6"]', els => els.length), 2);
  check('match M6: the header total counts them', (await text(mp, '#lead')).startsWith('6 errors in all'), true);
  await t.ctx.close();
  t = await open(browser, { path: '/workspace/match/', rows: rowsFor({ properties: [], dev_projects: [], asana_people: [] }) });
  check('match: nothing to fix', (await text(t.page, '#groups')).includes('Nothing to fix'), true);
  await t.ctx.close();

  /* deepen: M18 (folder found on Drive) and M19 (probably the same listing) are the workspace's to fix;
     the DE line M19 names says which job, and keeps Link to a job / Not ours */
  const RD = rowsFor({ de_listings: [{ de_listing_id: '9301', kind: 'rental', gvc_listed: true, property_id: null, ignored: false, raw: { street: '20 SAMPLE AVE', unit: '7C', state: 'NY' }, checked_at: iso(NOW - 864e5) }] });
  RD.properties[1].match = { list: [
    { code: 'M18', key: 'M18', text: 'A folder for this job is on Drive at GVC - New York/Building Information/20 Sample Ave/7B; link it.', values: { candidate: 'GVC - New York/Building Information/20 Sample Ave/7B', stage: 'Live' }, fixAt: 'Matt', who: ['Elyse Gutman'], since: '2026-10-20' },
    { code: 'M19', key: 'M19:9301', text: 'DE has 20 Sample Ave 7C (rental, Active) with no job; this job is 7B. Probably the same listing: check the unit in Asana, or link the DE listing to this job.',
      values: { deListingId: '9301', deUnit: '7C', deKind: 'rental', unit: '7B', kind: 'rental' }, fixAt: 'Matt', who: ['Elyse Gutman'], since: '2026-10-20' }], dismissed: {} };
  t = await open(browser, { path: '/workspace/match/', rows: RD });
  mp = t.page;
  check('deepen: no page errors', t.errors, []);
  check('deepen: M18 and M19 say to fix them in the workspace', await mp.$$eval('.mline[data-key="M18"] .fix, .mline[data-key="M19:9301"] .fix', els => els.map(e => e.textContent)),
    ['Open its page', 'Open its page']);
  const deLine = (await text(mp, '.mline[data-key="M2:de:9301"]')) || '';
  check('deepen: the DE line names the job M19 points at, and keeps its buttons', [deLine.includes('Probably the same listing as 20 Sample Ave 7B'),
    await mp.$$eval('.mline[data-key="M2:de:9301"] button[data-link], .mline[data-key="M2:de:9301"] button[data-aside]', els => els.length)], [true, 2]);
  await t.ctx.close();

  /* stage 6 (decisions 37-38): naming, folder and date lines go to Matt, say where they are fixed, and link to the guide */
  const RM = rowsFor();
  RM.properties[0].match = { list: [
    { code: 'M30', key: 'M30', text: 'Asana\'s name "100 Example" doesn\'t follow the naming rule (the street has no street type at the end). Matt fixes it in Asana.', values: { name: '100 Example' }, fixAt: 'Asana', who: ['Matt'], toMatt: true, help: 'nyc-unit', since: '2026-10-20' },
    { code: 'M32', key: 'M32:p1', text: 'The folder should be GVC - New York/Building Information/100 Example St/4A.', values: { want: 'x' }, fixAt: 'Drive', who: ['Matt'], toMatt: true, help: 'nyc-unit', since: '2026-10-20' }], dismissed: {} };
  t = await open(browser, { path: '/workspace/match/', rows: RM });
  mp = t.page;
  check('guide lines: no page errors', t.errors, []);
  check('guide lines: M30 reads Fix in Asana, names Matt, and links to its card', [(await text(mp, '.mline[data-key="M30"] a.fix')).trim(), (await text(mp, '.mline[data-key="M30"] .ovf-m .names')).includes('Matt'),
    await mp.$eval('.mline[data-key="M30"] a[href*="guide/"]', a => [a.textContent, a.getAttribute('href'), a.target])], ['Fix in Asana ↗', true, ['How we name and file', '../guide/#nyc-unit', '']]);
  check('guide lines: M32 reads To fix on Drive', (await text(mp, '.mline[data-key="M32:p1"] .fix')).trim(), 'To fix on Drive');
  check('guide lines: none of M30, M31, M32 reads Fix in the workspace', (await text(mp, '.mg')).includes('Fix in the workspace'), false);
  check('guide lines: the card header never says Asana names Matt', (await text(mp, '.mg[data-kind="job"] .who')).includes('Asana names'), false);
  await t.ctx.close();

  const sphone = await browser.newContext({ viewport: { width: 375, height: 812 } });
  await sphone.route(/mammoth\.browser\.min\.js/, r => r.abort());
  const spp = await sphone.newPage();
  await spp.addInitScript(() => localStorage.setItem('gvc.props.session', JSON.stringify({ access_token: 't', refresh_token: 'r', expires_at: Date.now() + 1e8 })));
  await spp.addInitScript(() => localStorage.setItem('gvc.collapse.all', 'open'));   // every card open: these tests read inside them
  const T1 = rowsFor({ members: [{ name: 'Matt Bloomfield', initials: 'MB', role: 'owner' }] });
  await spp.route('**/rest/v1/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(T1[new URL(r.request().url()).pathname.split('/').pop().replace(/_seen$/, '')] || []) }));
  await spp.route('**/auth/v1/user', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"id":"u1","email":"m@x"}' }));
  await spp.goto(BASE + '/workspace/jobs/', { waitUntil: 'networkidle' });
  {
    /* Beta beside the name (Matt, 2026-12-17): on a phone on the More page (test-phone-frame.js), on a wide screen beside "GVC Workspace", hidden on the narrow rail */
    const beta = () => spp.evaluate(() => { const b = document.querySelector('.brand .beta'); if (!b) return null; const r = b.getBoundingClientRect(), side = document.querySelector('.top').getBoundingClientRect();
      return [b.textContent, getComputedStyle(b).textTransform, r.width > 0, r.right <= side.right + 1]; });
    await spp.setViewportSize({ width: 1440, height: 900 });
    check('Beta: on a wide screen, shown inside the side panel', await beta(), ['Beta', 'none', true, true]);
    await spp.setViewportSize({ width: 900, height: 900 });
    check('Beta: hidden on the narrow rail with the name', await spp.$eval('.brand .beta', b => b.getBoundingClientRect().width), 0);
    await spp.setViewportSize({ width: 375, height: 812 });
  }
  /* read in one step, inside the page: $$eval takes hold of the rows first, and the redraw for the new width can replace them before they are measured */
  const rowsAre = await spp.evaluate(() => { const e = [...document.querySelectorAll('#list .rs')]; return e.length > 0 && e.every(x => getComputedStyle(x).display === 'grid') ? true : [e.length, innerWidth].join(' '); });
  check('Resell: phone, rows as cards with no sideways scroll', [rowsAre, await spp.evaluate(() => document.documentElement.scrollWidth <= 376),
    await spp.isVisible('.tbl')], [true, true, false]);
  check('phone: four tabs and More sit in one row, none cut off, each 44px or more', await spp.$$eval('.nav a', as => { const on = as.filter(a => a.getClientRects().length), r = on.map(a => a.getBoundingClientRect());
    return [on.map(a => a.title), new Set(r.map(x => Math.round(x.top))).size, on.every(a => a.scrollWidth <= a.clientWidth + 1), r.every(x => x.width >= 44 && x.height >= 44)]; }), [['Overview', 'Resell', 'New Dev', 'Calendar', 'More'], 1, true, true]);
  await spp.setViewportSize({ width: 375, height: 812 });
  await spp.goto(BASE + '/workspace/match/', { waitUntil: 'networkidle' });
  check('match: phone, no sideways scroll', await spp.evaluate(() => document.documentElement.scrollWidth <= 376), true);
  /* the job page at 375 px: every stage in view, the M7 paste link wraps inside its card */
  T1.properties[0].asana.status = 'In Contract';
  T1.properties[0].match.list[1].text = 'Asana\'s Drive Link is empty; paste https://drive.google.com/drive/folders/abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG';
  await spp.goto(BASE + '/workspace/job/?listing=100-example-st-residence-4a', { waitUntil: 'networkidle' });
  await spp.waitForTimeout(300);
  check('job: phone, no element wider than the viewport (the contents of a closed More menu are not drawn, so they are not measured)', await spp.evaluate(() => {
    const W = document.documentElement.clientWidth, out = [];
    document.querySelectorAll('body *').forEach(e => { const r = e.getBoundingClientRect(); const hidden = [...document.querySelectorAll('details:not([open])')].some(d => d.contains(e) && !d.querySelector(':scope > summary').contains(e)); if (!hidden && r.width && (r.right > W + 0.5 || r.left < -0.5)) out.push(e.tagName + '.' + e.className); });
    return out;
  }), []);
  check('job: phone, all six stages in view', await spp.$$eval('.step', els => els.map(e => { const r = e.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; })), [true, true, true, true, true, true]);
  check('job: phone, no sideways scroll', await spp.evaluate(() => document.documentElement.scrollWidth <= 376), true);
  await spp.click('#moreMenu > summary');
  check('job: phone, the open More menu stays on the screen (no sideways scroll, its box inside 375 px)', await spp.evaluate(() => { const r = document.querySelector('#moreMenu .more-pop').getBoundingClientRect(); return [document.documentElement.scrollWidth <= 376, r.left >= 0, r.right <= 375.5]; }), [true, true, true]);
  await spp.keyboard.press('Escape');
  await sphone.close();

  /* no em or en dashes in visible text on any /workspace/ page */
  for (const path of ['/workspace/', '/workspace/jobs/', '/workspace/match/', '/workspace/job/?listing=20-sample-ave-7b', '/workspace/job/?listing=100-example-st-residence-4a', '/workspace/job/?pitch=90-pitch-st-11b-2026-08-04']) {
    t = await open(browser, { path });
    check('no em or en dash shown: ' + path, (await t.page.evaluate(() => document.body.innerText)).match(/[\u2013\u2014]/g), null);
    await t.ctx.close();
  }

  /* signed out: the sign-in box only, nothing asked of the database */
  for (const path of ['/workspace/match/', '/workspace/jobs/', '/workspace/new-dev/']) {
    t = await open(browser, { signedIn: false, path });
    check('signed out ' + path + ': sign-in box only', [await visible(t.page, '#gate'), await visible(t.page, '#board'), (await text(t.page, '#gate')).includes('Sign in')], [true, false, true]);
    check('signed out ' + path + ': no REST calls', t.reads, []);
    await t.ctx.close();
  }
  }

  /* ---------- Showings we couldn't match (stage 10, Task 9, code M40) ---------- */
  if (part(3)) {
  const SHOWS = [
    { id: 'e1', location: 'DE office 3A', market: 'NYC', starts_at: '2026-12-15T19:30:00Z', all_day: false, agent_ids: ['elyse-gutman'], title: 'SECRET BUYER NAME - Showing' },
    { id: 'e2', location: null, market: null, starts_at: '2026-12-16T15:00:00Z', all_day: false, agent_ids: [], title: 'SECRET BUYER NAME 2' },
    { id: 'e3', location: '12 Sample Lane', market: 'NJ', starts_at: '2026-12-17T21:00:00Z', all_day: false, agent_ids: [], title: 'SECRET BUYER NAME 3' }
  ];
  const showRows = (over) => {
    const R = rowsFor(Object.assign({ calendar_events: SHOWS }, over || {}));
    R.properties.push({ id: 'pbuy', slug: 'buy-side-deal', label: 'Buy Side Deal', kind: 'sale', market: 'NYC', side: 'buy', stage: 'Live', stage_source: 'Asana', version: 1, core: { address: '9 Buyer Row' }, folder_state: 'linked', drive_folder: 'b' });
    return R;
  };
  const shownLines = pg => pg.$$eval('#showings .mline', els => els.map(e => e.textContent.replace(/\s+/g, ' ').trim()));
  t = await open(browser, { path: '/workspace/match/', rows: showRows() });
  mp = t.page;
  check('showings: no page errors', t.errors, []);
  check('showings: the section is drawn beside the job errors, with its count and code', [await visible(mp, '#showings'), await text(mp, '#showings .card-h h2'), await text(mp, '#showings .card-h .n'),
    await mp.$$eval('#showings .mline .code', els => els.map(e => e.title.slice(0, 3)))], [true, 'Showings we couldn\'t match', '3', ['M40', 'M40', 'M40']]);
  { const was = mp.viewportSize(); await mp.setViewportSize({ width: 390, height: 800 });
    check('match: on a phone, a showing with several agents wraps and the page never scrolls sideways', await mp.evaluate(() => { const c = document.querySelector('#showings .mline .code'), t = c.textContent; c.textContent = t + ', Sample Longname, Another Longname'; const D = document.documentElement, r = D.scrollWidth <= D.clientWidth + 1; c.textContent = t; return r; }), true);
    await mp.setViewportSize(was); await mp.waitForSelector('#groups #list'); }   // the page is drawn again for a computer a moment after the width changes
  check('showings: the section links to the showing card on How we name and file', await mp.$eval('#showings .card-h a.link', a => [a.textContent, a.getAttribute('href')]), ['How we write showings on the calendar', '../guide/#showing']);
  const sl = await shownLines(mp);
  check('showings: place as written, day and time in ET, the calendar\'s agent', [sl[0].includes('DE office 3A'), sl[0].includes('Tuesday, December 15, 2:30 PM ET'), sl[0].includes('Elyse'), sl[0].includes('Link to a listing')], [true, true, true, true]);
  check('showings: no location says so; another day\'s time', [sl[1].includes('No location'), sl[1].includes('Wednesday, December 16, 10:00 AM ET')], [true, true]);
  check('showings: never the title, not on the page and not even asked for; a cancelled showing is left out by the query', [(await mp.evaluate(() => document.body.innerText)).includes('SECRET BUYER'),
    await mp.evaluate(() => performance.getEntriesByType('resource').map(r => r.name).filter(n => /calendar_events/.test(n)).map(n => decodeURIComponent(n)))
      .then(u => [u.length, /title/.test(u[0] || ''), /property_id=is\.null/.test(u[0] || ''), /cancelled=is\.false/.test(u[0] || ''), /kind=in\.\(listing_showing,open_house\)/.test(u[0] || ''), /starts_at=gte\.\d{4}-/.test(u[0] || '')])], [false, [1, false, true, true, true, true]]);
  check('showings: neither the lead line nor the Errors badge counts them: it stays jobs only', [(await text(mp, '#lead')).startsWith('4 errors in all'), (await text(mp, '#lead')).includes('showing'),
    await mp.$eval('.nav a[data-nav="match"]', a => a.getAttribute('data-count'))], [true, false, '4']);
  await mp.click('#mkt button[data-v="NJ"]');
  check('showings: NJ shows its own only', [(await shownLines(mp)).length, (await shownLines(mp))[0].includes('12 Sample Lane'), (await text(mp, '#showings .n'))], [1, true, '1']);
  await mp.click('#mkt button[data-v="NYC"]');
  check('showings: NYC leaves out the one with no market', [(await shownLines(mp)).length, (await shownLines(mp))[0].includes('DE office 3A')], [1, true]);
  await mp.click('#mkt button[data-v="FL"]');
  check('showings: a market with none draws no section and no lead part', [await mp.$$eval('#showings', e => e.length), (await text(mp, '#lead')).includes('showing')], [0, false]);
  await mp.click('#mkt button[data-v=""]');
  check('showings: All shows all, the one with no market too', (await shownLines(mp)).length, 3);
  await t.ctx.close();

  /* no job has an error: the section and its lead part are still drawn */
  t = await open(browser, { path: '/workspace/match/', rows: showRows({ properties: [], dev_projects: [], asana_people: [] }) });
  check('showings: no errors on jobs, the section still shows', [await visible(t.page, '#showings'), (await text(t.page, '#lead')), (await text(t.page, '#groups')), t.errors],
    [true, 'Nothing to fix on our listings', 'Nothing to fix on our listings', []]);
  await t.ctx.close();
  t = await open(browser, { path: '/workspace/match/', rows: showRows({ properties: [], dev_projects: [], asana_people: [], calendar_events: [] }) });
  check('showings: none at all, nothing drawn and "Nothing to fix" as before', [await t.page.$$eval('#showings', e => e.length), (await text(t.page, '#groups')), (await text(t.page, '#lead'))], [0, 'Nothing to fix', 'Nothing to fix on our listings']);
  await t.ctx.close();
  t = await open(browser, { path: '/workspace/match/', rows: showRows(), missing: ['calendar_events'] });
  check('showings: before migration 0032 the page loads without the section', [await t.page.$$eval('#showings', e => e.length), (await text(t.page, '#lead')).startsWith('4 errors in all'), t.errors], [0, true, []]);
  await t.ctx.close();

  /* who gets the button: the owner, admins and ops managers (the database says the same) */
  // stage 8: ops see their own state's showings only (NYC: the one), an agent no section at all (old: a market-less ops and team member saw all 3)
  // owner, NYC ops and an agent are checked in the whoErr loop below (same page, same members); only the roles it doesn't open are here
  for (const [role, market, button, lines] of [['admin', null, true, 3], ['marketing', null, false, 3]]) {
    t = await open(browser, { path: '/workspace/match/', rows: showRows(), members: [{ name: 'Someone', initials: 'S', role, market }] });
    check('showings, ' + role + ': Link to a listing ' + (button ? 'shown' : 'not shown') + ', ' + (lines ? lines + ' line(s) show' : 'no section'), [await t.page.$$eval('#showings button[data-showlink]', e => e.length), (await shownLines(t.page)).length], [button ? lines : 0, lines]);
    await t.ctx.close();
  }

  /* who sees which Errors lines (stage 8): ops their states, an agent only the jobs they are on, the shared sign-in nothing */
  const whoErr = async (member) => {
    const R = handRows({ calendar_events: SHOWS }); R.properties[0].core.agentIds = ['elyse-gutman'];
    for (const id of ['p3', 'p4']) R.properties.find(x => x.id === id).match = { list: [{ code: 'M7', key: 'M7:drive', text: 'Asana\'s Drive Link is empty.', values: { field: 'Drive Link' }, fixAt: 'Asana', who: [], since: '2026-10-14' }], dismissed: {} };
    const x = await open(browser, { path: '/workspace/match/', rows: R, members: [member] });
    const o = await x.page.evaluate(() => ({
      jobs: [...document.querySelectorAll('#groups section[data-kind="job"] h3')].map(h => h.textContent.trim()).sort(),
      kinds: [...document.querySelectorAll('#groups section')].map(s => s.dataset.kind),
      loose: [...document.querySelectorAll('#groups section[data-kind="loose"] .mline')].map(l => l.dataset.key),
      roster: document.querySelectorAll('#groups section[data-kind="roster"]').length,
      showings: [...document.querySelectorAll('#showings .mline')].map(l => l.dataset.show),
      links: document.querySelectorAll('#showings button[data-showlink]').length,
      mkt: [document.getElementById('mkt').hidden, getComputedStyle(document.getElementById('mkt')).display, [...document.querySelectorAll('#mkt button')].filter(b => !b.hidden && getComputedStyle(b).display !== 'none').map(b => b.textContent)],
      refused: !!document.querySelector('.ws-refuse'), lead: document.getElementById('lead').textContent, count: (document.querySelector('.nav a[data-nav="match"]') || { getAttribute: () => null }).getAttribute('data-count') }));
    o.errors = x.errors; await x.ctx.close(); return o;
  };
  let we = await whoErr({ name: 'Matt Bloomfield', initials: 'MB', role: 'owner' });
  check('errors, owner: every state, loose, roster and all showings; four market buttons; Link to a listing shown', [we.jobs, we.loose, we.roster, we.showings, we.mkt, we.errors, we.links], [['100 Example St 4A', '12 Sample Lane', '619 Example Ave', '<img src=x onerror="window.__xss=1">'], ['M2:de:9201', 'M2:de:9202', 'link:1600'], 1, ['e1', 'e2', 'e3'], [false, 'flex', ['All', 'NYC', 'NJ', 'FL']], [], 3]);
  we = await whoErr({ name: 'Ayuen', initials: 'AY', role: 'ops', market: 'NYC' });
  check('errors, Ayuen (NYC ops): NYC lines plus every state\'s development (the NJ one), no other NJ or FL job, only the NYC loose line, no roster drift, one showing with its Link button, no market buttons', [we.jobs, we.loose, we.roster, we.showings, we.mkt[0], we.errors, we.links], [['100 Example St 4A', '619 Example Ave'], ['link:1600'], 0, ['e1'], true, [], 1]);
  we = await whoErr({ name: 'James', initials: 'JA', role: 'ops', market: 'NJ', markets: ['NJ', 'FL'] });
  check('errors, James (NJ and FL ops): NJ and FL, never NYC; no roster drift; "Both", NJ, FL', [we.jobs, we.loose, we.roster, we.showings, we.mkt, we.errors], [['12 Sample Lane', '619 Example Ave', '<img src=x onerror="window.__xss=1">'], ['M2:de:9201', 'M2:de:9202'], 0, ['e3'], [false, 'flex', ['Both', 'NJ', 'FL']], []]);
  we = await whoErr({ name: 'Elyse B. Gutman', initials: 'EG', role: 'team', market: 'NYC' });
  check('errors, an agent: the page is refused (they have no Errors page): no lines, no sections, no count in the side panel', [we.refused, we.jobs, we.kinds, we.loose, we.showings, we.count], [true, [], [], [], [], null]);
  we = await whoErr({ name: 'Katie Cook', initials: 'KC', role: 'team', market: 'NYC' });
  check('errors, an agent on no listed job: refused too, nothing drawn', [we.refused, we.jobs, we.kinds, we.showings, we.count], [true, [], [], [], null]);

  /* the picker: this market's listing deals only; the pick calls link_showing */
  t = await open(browser, { path: '/workspace/match/', rows: showRows() });
  mp = t.page;
  await mp.click('#showings .mline[data-show="e1"] button[data-showlink]');
  check('showings picker: titled, says which showing, lists the market\'s listing deals only (no buy-side, no other market)', [await text(mp, 'dialog.gvc-mlink h2'), (await text(mp, '#mlWhat')).startsWith('DE office 3A · Tuesday, December 15 · 2:30 PM ET'), await pickerList(mp)],
    ['Link to a listing', true, ['# Listings in NYC', '100 Example St 4A', '20 Sample Ave 7B']]);
  await mp.fill('#mlSearch', 'sample');
  check('showings picker: search', await mp.$$eval('dialog.gvc-mlink #mlList button span:first-child', els => els.map(e => e.textContent.trim())), ['20 Sample Ave 7B']);
  await mp.fill('#mlSearch', '');
  await mp.click('#mlCancel');
  check('showings picker: Cancel writes nothing', [await visible(mp, 'dialog.gvc-mlink'), t.writes], [false, []]);
  await mp.click('#showings .mline[data-show="e2"] button[data-showlink]');
  check('showings picker: a showing with no market is offered every market\'s listing deals', (await pickerList(mp)).filter(x => x[0] !== '#'), ['100 Example St 4A', '12 Sample Lane', '20 Sample Ave 7B', '<img src=x onerror="window.__xss=1">']);
  await mp.click('#mlCancel');
  await mp.click('#showings .mline[data-show="e1"] button[data-showlink]');
  const readsShow = t.reads.length;
  await mp.click('dialog.gvc-mlink button[data-id="p2"]');
  await mp.waitForTimeout(500);
  check('showings picker: a pick calls link_showing with the event and the deal', t.writes, ['POST link_showing {"p_event":"e1","p_property":"p2"}']);
  check('showings picker: closes and the page reloads', [await visible(mp, 'dialog.gvc-mlink'), t.reads.length > readsShow, t.errors], [false, true, []]);
  await t.ctx.close();

  t = await open(browser, { path: '/workspace/match/', rows: showRows(), refuseRpc: true });
  mp = t.page;
  await mp.click('#showings .mline[data-show="e1"] button[data-showlink]');
  await mp.click('dialog.gvc-mlink button[data-id="p2"]');
  await mp.waitForTimeout(400);
  check('showings picker: a refusal says the one plain sentence and stays open', [await visible(mp, 'dialog.gvc-mlink'), await text(mp, '#mlMsg')], [true, 'Only the owner, admins and ops managers can change this.']);
  await t.ctx.close();

  /* what the team typed stays as written ("DE"); the page's own words still pass words.js */
  t = await open(browser, { path: '/workspace/match/', rows: showRows() });
  mp = t.page;
  await mp.addInitScript(() => localStorage.removeItem('gvc.words.raw'));   // the context sets it on every load; this runs after it, so words.js tidies for real
  await mp.reload({ waitUntil: 'networkidle' });
  await mp.waitForTimeout(300);
  await mp.click('#showings .mline[data-show="e1"] button[data-showlink]');
  check('showings words: the location stays "DE office 3A", also in the picker; nothing else on the page says DE or helper', [await text(mp, '#showings .mline[data-show="e1"] b'), (await text(mp, '#mlWhat')).startsWith('DE office 3A'),
    await mp.evaluate(() => { const c = document.body.cloneNode(true); c.querySelectorAll('[data-words="raw"], script, style').forEach(e => e.remove()); return (c.textContent.match(/.{0,30}(\bDE\b|\bhelper\b).{0,30}/i) || [''])[0]; })], ['DE office 3A', true, '']);
  await t.ctx.close();
  }

  /* ---------- one job ---------- */
  if (part(4)) {
  const R = rowsFor();
  R.properties[0].core.listingUrl = 'https://www.elliman.com/listing/x/9001';
  R.properties[0].core.agentIds = ['elyse-gutman'];
  R.properties[2].core.listingUrl = 'javascript:alert(1)';
  t = await open(browser, { rows: R, path: '/workspace/job/?listing=100-example-st-residence-4a' });
  jp = t.page;
  check('job: its own name', (await text(jp, 'h1')).startsWith('100 Example St 4A'), true);
  check('job: facts from DE', (await text(jp, '#price')).includes('$4,500,000'), true);
  check('job: agent from the roster', (await text(jp, '#agentsCard')).includes('Elyse B. Gutman'), true);   // Slice 3: the Agents tile moved into the Agents card
  check('job: current stage', [(await text(jp, '.step.cur')).split(',')[0], /^In contract since [A-Z][a-z]{2} \d/.test(await text(jp, '#stagesCard h2'))], ['In contract', true]);
  check('job: DE status in words', (await text(jp, '#factsHost')).includes('Contract signed'), true);
  check('job: skipped stages said as passed', await jp.$$eval('.step.skip', els => els.map(e => e.querySelector('.sr').textContent).filter(x => /, passed$/.test(x)).map(x => x.split(',')[0])), ['Prep', 'Accepted offer']);
  check('job: the first stage, with no day known, reads as done', await jp.$eval('.step .sr', e => e.textContent), 'Pitch, done');
  check('job: social posts counted, Did Not Post left out', await text(jp, '#postsCount'), '2 posted, 1 coming');
  check('job: posts newest first, coming above posted', await jp.$$eval('#postsCard .pn', els => els.map(e => e.textContent)), ['Just sold story', 'Reel <b>tour</b>', 'Carousel: the kitchen']);
  check('job: a post links only over https', await jp.$$eval('#postsCard .pn a', as => as.map(a => a.getAttribute('href'))), ['https://www.instagram.com/p/abc/']);
  check('job: DE pill, the time on hover', [await text(jp, '#wsFootSync'), (await jp.$eval('#wsFootSync', e => e.title)).startsWith('DE synced ')], ['DE synced', true]);
  check('job: change log', await jp.$$eval('#changeLog li', els => els.length), 3);
  /* the Asana card (read-only) */
  check('job: Asana card stage', (await text(jp, '#asanaCard')).includes('In contract'), true);
  check('job: More opens the task in Asana', await jp.$eval('#moreMenu a[href="https://app.asana.com/0/1/1201"]', a => [a.textContent.trim(), a.target]).catch(() => null), ['Open in Asana', '_blank']);
  check('job: checklist by block', await jp.$$eval('#asanaCard .ck-block h3', els => els.map(e => e.textContent.trim())), ['Prep', 'Contract']);
  check('job: checklist ticks', await jp.$$eval('#asanaCard .ck-block li.done', els => els.map(e => e.textContent.trim().split(' ')[0])), ['Create']);
  check('job: All dates in the stages card lists each deal date with its year, a date ahead marked', [await jp.getAttribute('#allDates', 'aria-expanded'), await jp.$$eval('#stagesCard #dealDates li', els => els.map(e => [e.querySelector('.k').textContent, /\d{4}$/.test(e.querySelector('.v').textContent), e.classList.contains('ahead')]))],
    ['true', [['Listed', true, false], ['Closed (date ahead)', true, true]]]);
  check('job: the Asana card no longer lists dates, and the stages card sits directly under the header', [await jp.$$eval('#asanaCard .dmk, #asanaCard .dates', els => els.length), await jp.evaluate(() => { const c = document.getElementById('stagesCard'); const h = document.querySelector('.hd').getBoundingClientRect(), s = c.getBoundingClientRect(); return s.top >= h.bottom - 1 && ![...document.querySelectorAll('.jp .card')].some(e => e !== c && e.getClientRects().length && e.getBoundingClientRect().top < s.top && e.id !== 'agentsCard'); })], [0, true]);
  check('job: its mismatches', await jp.$$eval('#asanaCard .mm li', els => els.length), 3);
  check('job: DE listing link', await jp.$eval('a.b[href^="https://www.elliman.com"]', a => a.target), '_blank');
  check('job: the folder is named in plain words, never by its G:\\ path', [await text(jp, '#folderCard [data-folder-name]'), (await text(jp, '#folderCard')).includes('G:\\')], ['100 Example St, 4A', false]);
  // Open folder: the folder on drive.google.com in a new tab (Matt, 10-30); File Explorer only without a Drive link
  const helperJson = (body, status) => r => r.fulfill({ status: status || 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body });
  await t.ctx.route('https://drive.google.com/**', r => r.fulfill({ status: 200, contentType: 'text/html', body: '<title>Drive</title>' }));
  await jp.route('http://localhost:47610/drive-link', helperJson('{"url":"https://drive.google.com/drive/folders/FOLDER4A"}'));
  await jp.route('http://localhost:47610/open-folder', helperJson('{"ok":true}'));
  const [tab] = await Promise.all([jp.waitForEvent('popup'), jp.click('#open')]);
  await tab.waitForURL('https://drive.google.com/**').catch(() => {});
  check('job: Open folder opens the Drive folder in a new tab', [tab.url(), await text(jp, '#actMsg')], ['https://drive.google.com/drive/folders/FOLDER4A', 'Opened the folder on Google Drive.']);
  await tab.close();
  await jp.unroute('http://localhost:47610/drive-link');
  await jp.route('http://localhost:47610/drive-link', helperJson('{"error":"No Drive id beside this item"}', 404));
  await jp.click('#open');
  await jp.waitForTimeout(300);
  check('job: no Drive link known → File Explorer', await text(jp, '#actMsg'), 'No Drive link known for it yet, so it opened in File Explorer.');
  check('job: no page errors', t.errors, []);
  await t.ctx.close();

  t = await open(browser, { rows: R, path: '/workspace/job/?listing=12-sample-lane' });
  check('job: unsafe link never rendered', await t.page.$$eval('a[href^="javascript"]', els => els.length), 0);
  check('job: broken folder flagged', [(await text(t.page, '#link')).includes('Relink'), await t.page.$eval('#link', b => b.classList.contains('ok')), (await text(t.page, '#nowLine')).includes('moved or renamed')], [true, false, true]);
  await t.ctx.close();

  t = await open(browser, { path: '/workspace/job/?listing=nobody-lives-here' });
  check('job: unknown address', (await text(t.page, '#page')).includes('Nothing here called "nobody-lives-here"'), true);
  await t.ctx.close();
  t = await open(browser, { path: '/workspace/job/?listing=nobody-lives-here', members: [{ name: 'Katie Cook', initials: 'KC', role: 'team', market: 'NYC', markets: ['NYC'] }] });
  check('job: an agent, whom the database gives only live listings in their state, is told that', (await text(t.page, '#outOfScope')).includes('no active listing in your state at this address'), true);
  await t.ctx.close();
  // a link that carries a row's id instead of its slug opens the same page, and the address becomes the slug (2026-12-22: Start a listing's links said "No job called")
  {
    const UID = 'e2240ecb-3150-44a1-a570-d8ab7d93dbf8', byId = JSON.parse(JSON.stringify(R));
    byId.properties.filter(x => x.slug === '12-sample-lane')[0].id = UID;
    t = await open(browser, { rows: byId, path: '/workspace/job/?listing=' + UID + '#factsHost' });
    check('job: a link by id opens the listing, under its own address', [(await text(t.page, 'h1')).startsWith('12 Sample L'), await t.page.evaluate(() => location.search + location.hash), t.errors], [true, '?listing=12-sample-lane#factsHost', []]);
    await t.ctx.close();
    t = await open(browser, { rows: R, path: '/workspace/job/?listing=' + UID });
    check('job: an id nothing has still says so', (await text(t.page, '#page')).includes('Nothing here called'), true);
    await t.ctx.close();
  }
  t = await open(browser, { path: '/workspace/job/?pitch=90-pitch-st-11b-2026-08-04' });
  check('pitch page', [(await text(t.page, 'h1')).startsWith('90 Pitch St 11B'), (await text(t.page, '#pitchCard')).includes('Open')], [true, true]);
  await t.ctx.close();
  t = await open(browser, { path: '/workspace/job/?dev=619-example-ave' });
  check('development page: D66\'s 18 milestones', await t.page.$$eval('#msList li', els => els.length), 18);
  check('development page: its social posts', [await text(t.page, '#postsCount'), await t.page.$$eval('#postsCard .pn', els => els.map(e => e.textContent))], ['1 posted', ['Construction update reel']]);
  check('development page: next milestone and slips', [(await text(t.page, '#ovCard')).includes('Permits / zoning'), !(await text(t.page, '#ovCard')).includes('Milestones re-dated')], [true, true]);
  await t.ctx.close();
  }

  /* ---------- linking a folder ---------- */
  if (part(5)) {
  const FAKE = `window.__fakeDrive = {
    state: async () => 'connected',
    list: async p => ({ 'GVC - New York/Building Information': [{ name: '20 Sample Ave', kind: 'directory' }, { name: '21 Other St', kind: 'directory' }],
      'GVC - New York/Building Information/20 Sample Ave': [{ name: '7B', kind: 'directory' }, { name: '8C', kind: 'directory' }] })[p] || [],
    pathOfLink: async u => u.includes('folders/good') ? 'GVC - New York/Building Information/20 Sample Ave/8C' : Promise.reject(new Error('Not a Drive link')) };`;
  t = await open(browser, { path: '/workspace/job/?listing=20-sample-ave-7b' });
  jp = t.page;
  await jp.click('#link');
  check('link: needs Drive here', [(await text(jp, 'dialog.gvc-link')).includes('Connect Drive'), await jp.$eval('#lkUse', b => b.disabled)], [true, true]);
  await jp.click('#lkCancel');
  await jp.evaluate(FAKE + 'window.GVC_DRIVE = window.__fakeDrive;');
  await jp.click('#link');
  await jp.waitForSelector('dialog.gvc-link button[data-i]');
  check('link: suggestion for the unit first', await jp.$eval('dialog.gvc-link button[data-i="0"]', b => b.textContent), 'GVC - New York/Building Information/20 Sample Ave/7B');
  await jp.click('dialog.gvc-link button[data-i="0"]');
  await jp.waitForTimeout(400);
  const patch = t.writes.find(w => /^PATCH properties/.test(w)) || '';
  check('link: saved with the version check', [/id=eq\.p2/.test(patch), /version=eq\.1/.test(patch), /"folder_state":"linked"/.test(patch)], [true, true, true]);
  check('link: logged in the change log', t.writes.some(w => /^POST changes .*"field":"drive_folder".*"source":"Matt"/.test(w)), true);
  check('link: dialog closed', await visible(jp, 'dialog.gvc-link'), false);
  await t.ctx.close();

  t = await open(browser, { path: '/workspace/job/?listing=20-sample-ave-7b' });
  await t.page.evaluate(FAKE + 'window.GVC_DRIVE = window.__fakeDrive;');
  await t.page.click('#link');
  await t.page.waitForSelector('dialog.gvc-link button[data-i]');
  await t.page.fill('#lkUrl', 'https://example.com/not-drive');
  await t.page.click('#lkUse');
  await t.page.waitForTimeout(200);
  check('link: a pasted link that isn\'t Drive says so', [await text(t.page, '#lkMsg'), t.writes.some(w => /^PATCH properties/.test(w))], ['Not a Drive link', false]);
  await t.page.fill('#lkUrl', 'https://drive.google.com/drive/folders/good123');
  await t.page.click('#lkUse');
  await t.page.waitForTimeout(400);
  check('link: a pasted Drive folder link saves its path', /"drive_folder":"GVC - New York\/Building Information\/20 Sample Ave\/8C"/.test(t.writes.find(w => /^PATCH properties/.test(w)) || ''), true);
  await t.ctx.close();

  t = await open(browser, { path: '/workspace/job/?listing=20-sample-ave-7b', conflict: true });
  await t.page.evaluate(FAKE + 'window.GVC_DRIVE = window.__fakeDrive;');
  await t.page.click('#link');
  await t.page.waitForSelector('dialog.gvc-link button[data-i]');
  await t.page.click('dialog.gvc-link button[data-i="0"]');
  await t.page.waitForTimeout(400);
  check('link: conflict refused, not overwritten', [(await text(t.page, '#lkMsg')).includes('Someone else changed this'), t.writes.some(w => /^POST changes/.test(w))], [true, false]);
  await t.ctx.close();

  // while a link is saving, Cancel and Escape wait for it
  t = await open(browser, { path: '/workspace/job/?listing=20-sample-ave-7b', slowPatch: true });
  await t.page.evaluate(FAKE + 'window.GVC_DRIVE = window.__fakeDrive;');
  await t.page.click('#link');
  await t.page.waitForSelector('dialog.gvc-link button[data-i]');
  await t.page.click('dialog.gvc-link button[data-i="0"]');
  const midSave = await t.page.$eval('#lkCancel', b => b.disabled);
  await t.page.keyboard.press('Escape');
  check('link: Cancel and Escape wait while saving', [midSave, await visible(t.page, 'dialog.gvc-link')], [true, true]);
  await t.page.waitForTimeout(1200);
  check('link: closes once saved', await visible(t.page, 'dialog.gvc-link'), false);
  await t.ctx.close();

  // the folder saves but the change log doesn't: say so, don't invite a retry that can only conflict
  t = await open(browser, { path: '/workspace/job/?listing=20-sample-ave-7b', changeFails: true });
  await t.page.evaluate(FAKE + 'window.GVC_DRIVE = window.__fakeDrive;');
  await t.page.click('#link');
  await t.page.waitForSelector('dialog.gvc-link button[data-i]');
  await t.page.dblclick('dialog.gvc-link button[data-i="0"]');
  await t.page.waitForTimeout(400);
  check('link: one save for a double click', t.writes.filter(w => /^PATCH properties/.test(w)).length, 1);
  const half = await text(t.page, '#lkMsg');
  check('link: half-saved says Linked, with the reason', [/^Linked/.test(half), /change log/.test(half), /Someone changed/.test(half)], [true, true, false]);
  check('link: half-saved offers Close, not another link', [await text(t.page, '#lkCancel'), await t.page.$eval('#lkUse', b => b.disabled)], ['Close', true]);
  await t.page.click('#lkCancel');
  await t.page.waitForTimeout(300);
  check('link: Close after a half save reloads the job', [await visible(t.page, 'dialog.gvc-link'), t.errors], [false, []]);
  await t.ctx.close();
  }

  /* ---------- tune-up B ---------- */
  if (part(6)) {
  // B5: signed in, but not on the team list: say so, never an empty "all clear"
  for (const [name, path] of [['overview', '/workspace/'], ['match', '/workspace/match/'], ['resell', '/workspace/jobs/'], ['new dev', '/workspace/new-dev/']]) {
    t = await open(browser, { path, members: [] });
    check('B5 ' + name + ': not on the team list says so', [await visible(t.page, '#gate'), await visible(t.page, '#board'),
      ((await text(t.page, '#gate')) || '').includes('This Google account isn\'t on the GVC team list. Press your name or initials, choose Sign out, then use your GVC account, or ask Matt to add you.'), t.errors], [true, false, true, []]);
    await t.ctx.close();
    // B5-fix: the team list couldn't be read: say that, never "not on the team list"
    t = await open(browser, { path, membersFail: true });
    const g = (await text(t.page, '#gate')) || '';
    check('B5-fix ' + name + ': a failed team-list read says it couldn\'t check', [await visible(t.page, '#gate'), await visible(t.page, '#board'),
      g.includes('Couldn\'t check your account just now. Reload the page to try again.'), g.includes('team list'), /[\u2013\u2014]/.test(g), t.errors], [true, false, true, false, false, []]);
    await t.ctx.close();
  }
  // B6: the Asana card's chip follows the stage it shows (Asana's), not the job's
  const R6b = rowsFor();
  Object.assign(R6b.properties[0].asana, { stageFromStatus: 'Live', status: 'Active' });
  t = await open(browser, { rows: R6b, path: '/workspace/job/?listing=100-example-st-residence-4a' });
  check('B6 Asana card: chip colour follows the stage it shows', await t.page.$eval('#asanaCard .chip', c => [c.textContent.trim(), c.className]).catch(() => null), ['Live', 'chip live']);
  await t.ctx.close();
  // B7: an Archived job's stored mismatches stay off the Match page (as off the overview's total)
  const R7 = rowsFor();
  R7.properties.push({ id: 'pa', slug: '9-gone-st', label: 'a', kind: 'sale', market: 'NYC', stage: 'Archived', stage_source: 'Asana', version: 1, core: { address: '9 Gone St' },
    folder_state: 'linked', drive_folder: 'g', match: { list: [{ code: 'M3', key: 'M3', text: 'Asana says $1; DE says $2.', values: {}, fixAt: 'Asana', who: ['Elyse Gutman'], since: '2026-10-01' }], dismissed: {} } });
  t = await open(browser, { path: '/workspace/match/', rows: R7 });
  check('B7 match: Archived jobs left out', [((await text(t.page, '#groups')) || '').includes('9 Gone St'), (await text(t.page, '#lead')).startsWith('4 errors')], [false, true]);
  await t.ctx.close();
  // B8: the "not linked" list comes from the newest ok Asana run only
  t = await open(browser, { path: '/workspace/match/', rows: rowsFor({ sync_runs: [
    { kind: 'asana', started_at: iso(NOW - 7200e3), ok: true, totals: { unlinked: [{ gid: '1700', name: '70 Good Run Pl', why: 'same address' }] } },
    { kind: 'asana', started_at: iso(NOW - 3600e3), ok: false, totals: { unlinked: [{ gid: '1701', name: '71 Failed Run Pl', why: 'same address' }] } }] }) });
  const g8 = (await text(t.page, '#groups')) || '';
  // asked of the database directly, so a long Asana outage (many failed runs) can't push the good run out of reach
  const runAsk = await t.page.evaluate(() => performance.getEntriesByType('resource').map(e => e.name).filter(u => /sync_runs\?select=[^&]*totals.*kind=eq\.asana/.test(u)));
  check('match: the key lists every code, in a card under the cards', [await t.page.$$eval('#keyList li', li => li.length), await t.page.$eval('#key', d => d.tagName)], [41, 'SECTION']);   // M33, M34 (stage 6), M35 (stage 9), M40 (stage 10), M43 (R10) and M44 are in the key too
  check('match: a line\'s code says what it means on hover', await t.page.$$eval('#groups .mline .code[title]', els => els.length > 0), true);
  check('B8 match: only the newest ok run is asked for', [runAsk.length > 0, runAsk.every(u => /ok=is\.true/.test(u) && /limit=1(&|$)/.test(u))], [true, true]);
  check('B8 match: unlinked from the newest ok run, never a failed one', [g8.includes('70 Good Run Pl'), g8.includes('71 Failed Run Pl')], [true, false]);
  await t.ctx.close();
  // stage 9: M35 "Folder would go here", its request overlay, and Make it for the owner, admins and ops managers only
  {
    const m35Rows = (reqs, CERTAIN) => {
      const R = rowsFor({ folder_requests: reqs });
      R.properties.find(x => x.id === 'p2').match = { list: [{ code: 'M35', key: 'M35', text: 'No Drive folder is linked. One would go at GVC - New York/Building Information/20 Sample Ave/7B. ' + (CERTAIN ? 'It is being made for you.' : 'Check the place, then press Make its folder.'),
        values: { path: 'GVC - New York/Building Information/20 Sample Ave/7B', type: 'rental', address: '20 Sample Ave', unit: '7B', town: null, why: null, certain: CERTAIN, stage: 'Live' }, fixAt: 'Drive', who: [], since: null }], dismissed: {} };
      return R;
    };
    const line35 = page => page.$eval('#groups .mline[data-key="M35"]', li => ({ text: li.textContent.replace(/\s+/g, ' '), make: !!li.querySelector('[data-make]'), chips: [...li.querySelectorAll('.claim')].map(c => c.textContent.trim()), msg: li.querySelector('.msg').textContent, note: li.querySelector('.mnote').textContent, noteRole: li.querySelector('.mnote').getAttribute('role'), msgRole: li.querySelector('.msg').getAttribute('role') })).catch(() => null);
    let tf = await open(browser, { path: '/workspace/match/', rows: m35Rows([]) });
    let l35 = await line35(tf.page);
    check('M35: the line shows with Make it for the owner', [!!l35, l35 && l35.make, l35 && /Sample Ave\/7B/.test(l35.text), l35 && /New folder/.test(l35.text)], [true, true, true, true]);
    check('M35: one folder_requests read, the newest first, nothing else asked of it', [tf.reads.filter(x => x === 'GET folder_requests').length, tf.errors], [1, []]);
    await tf.page.click('#groups [data-make]');
    await tf.page.waitForTimeout(500);
    const post = tf.writes.filter(w => /^POST folder_requests /.test(w));
    check('M35: Make it queues one request for this job, with the line\'s place', post.map(w => JSON.parse(w.replace(/^POST folder_requests /, ''))), [{ market: 'NYC', type: 'rental', address: '20 Sample Ave', unit: '7B', town: null, property_id: 'p2' }]);
    await tf.ctx.close();
    for (const [status, extra, want] of [
      ['waiting', {}, { chip: 'Waiting to be made', make: false }],
      ['working', {}, { chip: 'Making the folder', make: false }],
      ['done', { result: { path: 'x', url: null } }, { chip: 'Made', make: false, msg: ['The Drive link isn\'t ready yet.'] }],
      ['failed', { message: 'There\'s already a folder here: GVC - New York/x. Nothing was made.' }, { chip: 'Not made', make: true, msg: ['There\'s already a folder here'] }]]) {
      tf = await open(browser, { path: '/workspace/match/', rows: m35Rows([{ id: 'f0', property_id: 'p2', status: 'done', asked_at: iso(NOW - 9e6), message: 'old' }, Object.assign({ id: 'f1', property_id: 'p2', status, asked_at: iso(NOW - 1e6) }, extra)]) });
      l35 = await line35(tf.page);
      check('M35 overlay ' + status + ': the newest request decides', [l35 && l35.chips[0], l35 && l35.make, l35 && /\bold\b/.test(l35.msg)], [want.chip, want.make, false]);
      check('M35 overlay ' + status + ': the notes', want.msg ? want.msg.every(m => l35.msg.includes(m) || l35.text.includes(m)) : true, true);
      // an info note (done) goes in the neutral status line; only a real failure is the red alert
      check('M35 overlay ' + status + ': info is a status note, only a failure is an alert', [status === 'done' ? l35.note.includes('The Drive link isn\'t ready yet.') : l35.note === '', status === 'done' ? !l35.msg.includes('Drive link') : true, status === 'failed' ? l35.msg.includes('already a folder') : !l35.msg, l35.noteRole], [true, true, true, 'status']);
      await tf.ctx.close();
      // a certain line says "It is being made for you." only while a request is waiting or working (or none yet), never after it failed or was made
      tf = await open(browser, { path: '/workspace/match/', rows: m35Rows([Object.assign({ id: 'f1', property_id: 'p2', status, asked_at: iso(NOW - 1e6) }, extra)], true) });
      l35 = await line35(tf.page);
      check('M35 certain, request ' + status + ': "being made for you" only while it is true', /being made for you/.test(l35.text), status === 'waiting' || status === 'working');
      await tf.ctx.close();
    }
    for (const [what, reqs, want] of [['one of its own that ran out of time', [{ id: 'f1', property_id: 'p2', status: 'waiting', asked_at: iso(NOW - 3 * 864e5) }], /computer is still off, or only just back on/], ['the other listing\'s at this home', [], /Another folder is being made for this address/],
      ['the other listing\'s, which ran out of time', [{ id: 'f9', property_id: 'p9', market: 'NYC', address: '20 Sample Ave', unit: '7B', town: null, status: 'waiting', asked_at: iso(NOW - 3 * 864e5) }], /computer is still off, or only just back on/]]) {
      tf = await open(browser, { path: '/workspace/match/', rows: m35Rows(reqs) });
      await tf.page.route(/folder_requests/, r => r.request().method() === 'POST' ? r.fulfill({ status: 409, contentType: 'application/json', body: '{"code":"23505","message":"duplicate key"}' }) : r.fallback());
      await tf.page.click('#groups [data-make]'); await tf.page.waitForTimeout(600);
      l35 = await line35(tf.page);
      check('M35: refused for ' + what + ': it says why, and can be pressed again', [want.test(l35.msg), l35.make], [true, true]);
      await tf.ctx.close();
    }
    for (const [role, may] of [['marketing', false], ['admin', true]]) {
      tf = await open(browser, { path: '/workspace/match/', rows: m35Rows([]), members: [{ name: 'Someone', initials: 'SO', role }] });
      check('M35: ' + (may ? '' : 'no ') + 'Make it for ' + role, [!!(await line35(tf.page)), (await line35(tf.page) || {}).make], [true, may]);
      await tf.ctx.close();
    }
    // stage 8: an agent not on the job sees no M35 line at all (old: the line, without Make it)
    tf = await open(browser, { path: '/workspace/match/', rows: m35Rows([]), members: [{ name: 'Someone', initials: 'SO', role: 'team', market: 'NYC' }] });
    check('M35: an agent not on the job sees no line', await line35(tf.page), null);
    await tf.ctx.close();
    tf = await open(browser, { path: '/workspace/match/', rows: m35Rows([]), members: [{ name: 'Ops Person', initials: 'OP', role: 'ops', market: 'NYC' }] });
    check('M35: Make it for ops', (await line35(tf.page) || {}).make, true);
    await tf.ctx.close();
    // before migration 0033 the page still loads, the line shows, and there is no button to press
    tf = await open(browser, { path: '/workspace/match/', rows: m35Rows([]), missing: ['folder_requests'] });
    l35 = await line35(tf.page);
    check('M35: no folder_requests table yet: the page and the line still show, no Make it', [await visible(tf.page, '#board'), !!l35, l35 && l35.make, tf.errors], [true, true, false, []]);
    await tf.ctx.close();
  }
  // A1: a DE listing whose id a job already holds is left out (a half-saved hand link)
  const rA1 = handRows();
  rA1.properties.find(p => p.id === 'pw').de_listing_id = '9201';
  t = await open(browser, { path: '/workspace/match/', rows: rA1 });
  check('A1 match: a DE line a job already holds is gone', [await t.page.$$eval('.mline[data-key="M2:de:9201"]', els => els.length), await t.page.$$eval('.mline[data-key="M2:de:9202"]', els => els.length)], [0, 1]);
  await t.ctx.close();
  // A2: Ignore where only the log fails: the page reloads, then says so
  t = await open(browser, { path: '/workspace/match/', rows: handRows({ asana_tasks: [{ gid: '1600', ignored: false, property_id: null, pitch_id: 'q1' }] }), changeFails: true });
  const readsA2 = t.reads.length;
  await tapMenu(t.page, '.mline[data-key="link:1600"] button[data-aside]').catch(() => {});
  await tapMenu(t.page, '.mline[data-key="link:1600"] button[data-aside]').catch(() => {});   // the first click asks (overhaul 1a)
  await t.page.waitForTimeout(500);
  check('A2 ignore, log failed: reloaded, then the message', [t.reads.length > readsA2, ((await text(t.page, '#lead')) || '').startsWith('Set aside, but the change log didn\'t save'), t.errors], [true, true, []]);
  await t.ctx.close();

  // D88: an off-market listing on the overview, the Jobs list and its job page
  const ROM = rowsFor();
  ROM.properties.push({ id: 'pom', slug: '619-sample-ave-brielle', label: '619 Sample Ave', kind: 'sale', market: 'NJ', stage: 'Off market', stage_source: 'Asana', version: 1,
    core: { address: '619 Sample Ave', city: 'Brielle', price: 1250000 }, folder_state: 'linked', drive_folder: 'GVC - New Jersey/619 Sample Ave',
    asana_gid: '1301', asana: { gid: '1301', permalink: 'https://app.asana.com/0/1/1301', status: 'Graveyard', section: 'Graveyard', stageFromStatus: 'Off market', stageFromSection: 'Off market', checklist: [] },
    milestones: { listedOn: { on: iso(NOW - 120 * 864e5).slice(0, 10), planned: false }, offMarketOn: { on: iso(NOW - 10 * 864e5).slice(0, 10), planned: false } }, match: { list: [], dismissed: {} } });
  t = await open(browser, { rows: ROM });
  check('D88 overview: the off-market job is off the board (it is under Archived since stage 4)', (await text(t.page, '#jobs')).includes('619 Sample Ave'), false);
  await t.page.click('[data-f="archived"]');
  check('archived: the sort offers newest first, name and price, never a next date', await t.page.$$eval('#srt option', o => o.filter(x => !x.hidden).map(x => x.textContent)), ['Newest first', 'Name, A to Z', 'Price, high to low']);
  const omCard = await t.page.$$eval('#archived .pj', els => { const e = els.find(x => x.textContent.includes('619 Sample Ave')); return e ? [e.querySelector('.chip').className, e.querySelector('.chip').textContent, e.querySelector('.pj-m').textContent] : null; });
  check('D88 overview: under Archived the off-market job reads Off market with its own chip', omCard && [omCard[0], omCard[1], omCard[2]], ['chip off', 'Off market', 'NJ']);
  check('D88 overview: Archived takes the live list\'s place, and its chip says how many', [await t.page.$$eval('#jobs .pj', e => e.length), await t.page.$eval('#chips [aria-pressed="true"]', e => e.textContent)], [0, 'Archived 1']);
  await t.page.click('[data-f="all"]');
  check('D88 overview: back on All, the Active group still counts only Active jobs', [(await ovGroups(t.page)).filter(g => g[0] === 'live'), await t.page.$$eval('#archived .pj', e => e.length)], [[['live', '2']], 0]);
  check('D88 overview: no page errors', t.errors, []);
  await t.ctx.close();
  // overview Jobs card: stage filter and sort (Matt, 2026-10-26)
  t = await open(browser, { rows: ROM });
  check('overview jobs: the sort offers By stage (the default), Next date first, Name and Price', [await t.page.$$eval('#srt option', o => o.map(x => x.value)), await t.page.$eval('#srt', s => s.value)], [['stage', 'date', 'name', 'price'], 'stage']);
  check('overview jobs: the stage list and type buttons are gone (the groups are the stages)', [await t.page.$('#stg'), await t.page.$('#typ')], [null, null]);
  await t.page.selectOption('#srt', 'name');
  const ovByName = await ovNames(t.page);
  check('overview jobs: Name sorts A to Z, one flat list with no group headings', [ovByName, ovByName.slice().sort((x, y) => x.localeCompare(y)), (await ovGroups(t.page)).length], [ovByName, ovByName.slice().sort((x, y) => x.localeCompare(y)), 0]);
  await t.page.selectOption('#srt', 'price');
  check('overview jobs: Price sorts high to low, the one with no price last, no group headings', [(await ovNames(t.page))[0], (await ovGroups(t.page)).length, (await ovNames(t.page)).length], ['100 Example St 4A', 0, 6]);
  await t.page.selectOption('#srt', 'date');
  check('overview jobs: Next date first is one flat list too', [(await ovGroups(t.page)).length, (await ovNames(t.page)).length], [0, 6]);
  await t.page.selectOption('#srt', 'stage');
  check('overview jobs: By stage brings the headings back, in the order a deal moves (Prep, Active, In a deal, Developments, Pitches)', (await ovGroups(t.page)).map(g => g[0]), ['prep', 'live', 'contract', 'dev', 'pitch']);
  check('overview jobs: no page errors', t.errors, []);
  await t.ctx.close();
  t = await open(browser, { rows: ROM, path: '/workspace/jobs/' });
  await t.page.click('#typ [data-v="listing"]').catch(() => {});
  check('D88 jobs list (stage 4): an Off market deal is not a live row, with or without the Listings filter',
    [((await text(t.page, '#rows')) || '').includes('619 Sample Ave'), t.errors], [false, []]);
  check('stage 4: a closed deal brings no "Match to a DE listing" or folder line to the Listings page',
    ((await text(t.page, '#n2')) || '').includes('619 Sample Ave'), false);
  await t.ctx.close();
  t = await open(browser, { rows: ROM, path: '/workspace/job/?listing=619-sample-ave-brielle' });
  await t.page.waitForSelector('.bars .step', { timeout: 5000 }).catch(() => {});
  check('D88 job page: the stage track is the stages it reached, then Off market with why (R3: Asana\'s status is Graveyard, so "lost"), current',
    await t.page.$$eval('.bars .step', els => els.map(e => e.querySelector('.sr').textContent.split(/, (?:now|passed|done|not yet)/)[0].replace(/ [A-Z][a-z]{2} \d+(, \d{4})?$/, '').trim() + (e.classList.contains('cur') ? '*' : ''))).catch(() => null),
    ['Pitch', 'Prep', 'Live', 'Off market · lost*']);
  check('R3 job page: the chip beside the name says why too', await t.page.$eval('.hd h1 .pill', c => c.textContent.trim()).catch(() => null), 'Off market · lost');
  check('D88 job page: the Asana card shows Off market', await t.page.$eval('#asanaCard .chip', c => [c.textContent.trim(), c.className]).catch(() => null), ['Off market', 'chip off']);
  check('D88 job page: no page errors', t.errors, []);
  await t.ctx.close();
  }

  /* ---------- tune-ups 2 (Matt's notes, 10-23) ---------- */
  if (part(7)) {
  // the mocks serve whole rows whatever a page selects, so check the selects themselves: the Resell
  // list must read every column the overview's jobs are built from (the live list showed no Asana link)
  const selectOf = f => (require('fs').readFileSync(require('path').join(__dirname, '..', f), 'utf8').match(/rest\('\/properties\?select=([^&']+)/) || [])[1] || '';
  check('Resell reads the same property columns as the overview', selectOf('assets/js/ws-jobs.js').split(',').sort(), selectOf('workspace/index.html').split(',').sort());
  // the tabs: Overview | Resell | New Dev | Calendar | Cheat Sheet | Errors | Tools
  t = await open(browser, { path: '/workspace/jobs/' });
  check('tabs: the seven names', await t.page.$$eval('.nav a:not(.ph-only)', as => as.map(a => [a.textContent.trim(), a.getAttribute('href'), a.getAttribute('aria-current')])),
    [['Overview', '../', null], ['Resell', '../jobs/', 'page'], ['New Dev', '../new-dev/', null], ['Calendar', '../calendar/', null], ['Cheat Sheet', '../cheat-sheet/', null], ['Errors', '../match/', null], ['Tools', '../tools/', null]]);
  check('Resell: listings, rentals and pitches, no developments', await t.page.$$eval('#rows .nm a', as => as.map(a => a.textContent.trim()).sort()),
    ['100 Example St 4A', '12 Sample Lane', '20 Sample Ave 7B', '90 Pitch St 11B', '<img src=x onerror="window.__xss=1">'].sort());
  check('Resell: no sync ticks on a row (100 Example St, the In contract row, has every link and no warn line)', [await t.page.$$eval('#rows .sb, #rows .pj-sync', e => e.length), await t.page.$$eval('#rows tr', rs => rs.filter(r => r.querySelector('.nm a').textContent === '100 Example St 4A').map(r => r.querySelectorAll('.nm-w').length))], [0, [0]]);
  check('Resell: no page errors', t.errors, []);
  await t.ctx.close();
  t = await open(browser, { path: '/workspace/new-dev/' });
  await t.page.waitForSelector('.nd-row');
  check('New Dev: the board, developments only', await t.page.$$eval('.nd-row .nd-name a', as => as.map(a => a.textContent.trim())), ['619 Example Ave']);
  check('New Dev: the six phases, the headline and the footer', [await t.page.$$eval('.nd-row .nd-seg b', bs => bs.map(b => b.textContent)), await t.page.$eval('#ndHead', e => e.textContent.length > 0), await t.page.$eval('#ndFoot', e => e.textContent)],
    [['Land & plans', 'Design', 'Launch', 'Selling', 'Build', 'Done'], true, '1 development']);
  check('New Dev: its Errors line counted', await t.page.$eval('.nd-row .nd-err', e => e.textContent), '1 to fix');
  check('New Dev: the page never swaps its own count in beside Errors (the shell keeps the whole workspace\'s)', await t.page.$eval('.nav a[data-nav="match"]', a => a.getAttribute('data-count')), null);
  check('New Dev: the tab is current', await t.page.$eval('.nav a[aria-current="page"]', a => a.textContent.trim()), 'New Dev');
  check('New Dev: no page errors', t.errors, []);
  await t.ctx.close();

  // the badges on the overview: a broken folder is a cross, a Prep job has no DE yet
  t = await open(browser, {});
  // a missing or broken link is two or three words among the row's facts, only for people who see that job's errors
  const warnOf = name => t.page.$$eval('#jobs .pj', (els, n) => { const e = els.find(x => x.querySelector('.pj-n b').textContent.trim() === n); const w = e && e.querySelector('.pj-w'); return w ? [[...w.childNodes].filter(c => c.nodeType === 3).map(c => c.textContent).join(''), w.title] : null; }, name);
  check('overview warn words: 12 Sample Lane (its folder moved)', await warnOf('12 Sample Lane'), ['Folder moved', 'The linked folder moved or was renamed. Relink it.']);
  check('overview warn words: 20 Sample Ave 7B (no folder linked)', await warnOf('20 Sample Ave 7B'), ['No folder', 'No Drive folder linked yet.']);
  check('overview warn words: a job with its folder linked and Elliman matched has none', await warnOf('100 Example St 4A'), null);
  // the team's plain words (overhaul 2): with words.js on, nothing banned shows, in the text or the hovers
  check('plain words: nothing banned on the overview', await t.page.evaluate(() => {
    localStorage.removeItem('gvc.words.raw'); GVC_WORDS.tidy(document.body);
    const seen = [document.body.innerText].concat([...document.querySelectorAll('[title]')].map(e => e.title)).join('\n');
    return [GVC_WORDS.BANNED.filter(b => b.test(seen)).map(String), /The linked folder moved or was renamed/.test(seen)];
  }), [[], true]);
  await t.ctx.close();

  // folding: Tasks starts closed on the Overview; a job page's cards
  {
    const ctx = await browser.newContext(), pg = await ctx.newPage();
    await ctx.route(/mammoth\.browser\.min\.js/, r => r.abort());
    await pg.addInitScript(() => { localStorage.setItem('gvc.props.session', JSON.stringify({ access_token: 't', refresh_token: 'r', expires_at: Date.now() + 1e8 })); delete window.showDirectoryPicker; });
    const T = rowsFor();
    await pg.route('**/rest/v1/**', r => { const tb = new URL(r.request().url()).pathname.split('/').pop().replace(/_seen$/, '');
      r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(tb === 'members' ? [{ name: 'Matt Bloomfield', initials: 'MB', role: 'owner' }] : T[tb] || []) }); });
    await pg.route('**/auth/v1/user', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'u1', email: 'matt@example.com' }) }));
    await pg.route('http://localhost:47610/**', r => r.abort());
    await pg.goto(BASE + '/workspace/', { waitUntil: 'networkidle' });
    await pg.waitForTimeout(300);
    check('fold: Tasks starts closed on the Overview, with its count, and no card there folds', [await pg.$eval('#tasks', d => d.open), await visible(pg, '#newTask'), /^Tasks ?\d+ open$/.test(await text(pg, '#tasks > summary')), await pg.$$eval('.cz-btn, .cz-shut', e => e.length)], [false, false, true, 0]);
    await pg.focus('#tasks > summary'); await pg.keyboard.press('Enter');
    check('fold: Tasks opens from the keyboard: his own to-dos and the box to add one; what waits on others is closed inside it', [await visible(pg, '#newTask'), (await text(pg, '#tlist')).includes('Florida office signage'), await pg.$eval('#waitBox', d => [d.hidden, d.open])], [true, true, [false, false]]);
    await pg.click('.foot-links a[href$="#tasks"]'); await pg.reload({ waitUntil: 'networkidle' }); await pg.waitForTimeout(300);
    check('fold: the footer\'s Tasks link opens it, on arriving too', [new URL(pg.url()).hash, await pg.$eval('#tasks', d => d.open)], ['#tasks', true]);
    await pg.goto(BASE + '/workspace/job/?listing=100-example-st-residence-4a', { waitUntil: 'networkidle' });
    await pg.waitForTimeout(500);
    check('fold: a job page folds the change log; the stages and the header are no folding cards', await pg.$$eval('.card.cz-head, .card', cs => cs.filter(c => c.querySelector(':scope > .cz-head')).map(c => (c.querySelector('h2') || {}).textContent + ':' + (c.classList.contains('cz-shut') ? 'shut' : 'open'))
      .filter(x => /^(Stages|Notes and changes|Agents):/.test(x))), ['Notes and changes:shut']);
    await ctx.close();
  }

  // Errors: claim, mark fixed, still wrong; only owner, admin or marketing may
  const CL = (over) => rowsFor(Object.assign({ match_claims: [
    { owner_table: 'properties', owner_id: 'p1', key: 'M3', claimed_name: 'Matt Bloomfield', claimed_at: iso(NOW - 864e5) },
    { owner_table: 'properties', owner_id: 'p1', key: 'M7:drive', claimed_name: 'Matt Bloomfield', claimed_at: iso(NOW - 864e5), fixed_name: 'Matt Bloomfield', fixed_at: iso(NOW - 600e3) },
    { owner_table: 'properties', owner_id: 'p1', key: 'M5:closedOn', fixed_name: 'Matt Bloomfield', fixed_at: iso(NOW - 2 * 3600e3) }] }, over || {}));
  t = await open(browser, { path: '/workspace/match/', rows: CL() });
  const lineOf = key => t.page.$eval('.mline[data-key="' + key + '"]', li => [li.classList.contains('waiting'), (li.querySelector('.claim') || {}).textContent || null,
    [...li.querySelectorAll('.st button, .ovf-m button')].map(b => b.textContent)]).catch(() => null);
  check('errors: claimed', await lineOf('M3'), [false, 'Matt Bloomfield is on it', ['Dismiss', 'Mark fixed', 'Unclaim']]);
  const m7 = await lineOf('M7:drive');
  check('errors: fixed since the last sync waits, with Undo', [m7[0], /^Fixed by Matt Bloomfield .+ · waiting for the next sync$/.test(m7[1]), m7[2]], [true, true, ['Dismiss', 'Undo']]);
  check('errors: fixed before a later sync that still finds it', await lineOf('M5:closedOn'), [false, 'Still wrong after Matt Bloomfield marked it fixed ' + await t.page.evaluate(d => window.GVC_WS.fmtDay(d), iso(NOW - 2 * 3600e3)), ['Dismiss', 'Mark fixed']]);
  check('errors: an unclaimed line offers I\'m on it', (await lineOf('M12:g7'))[2], ["I'm on it", 'Dismiss']);
  await tapMenu(t.page, '.mline[data-key="M12:g7"] [data-claim]');
  await t.page.waitForTimeout(400);
  const cw = t.writes.filter(w => /POST match_claims/.test(w));
  check('errors: I\'m on it writes one claim row', cw.length === 1 && /"owner_table":"dev_projects","owner_id":"d1","key":"M12:g7","claimed_at"/.test(cw[0]), true);
  check('errors: no page errors', t.errors, []);
  await t.ctx.close();
  t = await open(browser, { path: '/workspace/match/', rows: CL(), members: [{ name: 'Team (shared)', initials: 'GVC', role: 'shared' }] });
  // stage 8: the shared sign-in has no Errors page (old: it saw who is on it, with a Dismiss button)
  check('errors: the shared login is refused the page, no lines drawn', [await visible(t.page, '#board'), await t.page.$$eval('.mline', e => e.length), await text(t.page, '.ws-refuse')], [false, 0, 'This page isn\'t part of your workspace.If you need it, ask Matt.Go to the Overview']);
  await t.ctx.close();
  t = await open(browser, { path: '/workspace/match/', rows: CL(), members: [{ name: 'Sydney', initials: 'S', role: 'marketing' }] });
  check('errors: the marketing team may claim', (await lineOf('M12:g7'))[2], ["I'm on it", 'Dismiss']);
  await t.ctx.close();
  // R3 (migration 0043): an ops manager claims and fixes the lines of listings in their own markets, never a development's own line
  for (const [mk, mks] of [['NYC', ['NYC']], ['NJ', ['NJ', 'FL']]]) {
    const R3 = CL();
    t = await open(browser, { path: '/workspace/match/', rows: R3, members: [{ name: 'Ops Sample', initials: 'OS', role: 'ops', market: mk, markets: mks }] });
    const seen = await t.page.$$eval('.mline', (ls, a) => ls.map(li => [li.dataset.table || 'properties', li.dataset.id, [...li.querySelectorAll('[data-claim],[data-fix],[data-unclaim],[data-unfix]')].length > 0]), null);
    const mkOf = id => (R3.properties.find(x => x.id === id) || {}).market;
    check('errors, ops ' + mk + ': every line on a listing in their markets has its claim button, and no other line has one',
      [seen.filter(s => s[1]).length > 0, seen.filter(s => s[1] && s[2] !== (s[0] === 'properties' && mks.includes(mkOf(s[1])))).map(s => s.join(' '))], [true, []]);
    if (mk === 'NYC') check('errors, ops NYC: the claimed New York line offers Mark fixed and Unclaim, the fixed one Undo', [(await lineOf('M3'))[2], (await lineOf('M7:drive'))[2].includes('Undo')], [['Dismiss', 'Mark fixed', 'Unclaim'], true]);
    if (mk === 'NJ') check('errors, ops NJ and FL: a development\'s own line is drawn with no claim button', seen.filter(s => s[0] === 'dev_projects').map(s => s[2]).concat(seen.some(s => s[0] === 'dev_projects')), [false, true].slice(seen.some(s => s[0] === 'dev_projects') ? 0 : 1));
    await t.ctx.close();
  }
  t = await open(browser, { path: '/workspace/match/', rows: CL(), members: [{ name: 'Ops Sample', initials: 'OS', role: 'ops', market: 'NYC', markets: ['NYC'] }], refuseClaims: true });
  await tapMenu(t.page, '.mline[data-key="M3"] [data-fix]');
  await t.page.waitForTimeout(400);
  check('errors, ops: a refusal from the database says whose it is in plain words', await t.page.$eval('.mline[data-key="M3"] .msg', m => m.textContent), 'You can do this on listings in your own market. The marketing team and admins do the rest.');
  await t.ctx.close();
  t = await open(browser, { path: '/workspace/match/', rows: rowsFor(), missing: ['match_claims'] });
  check('errors: before 0011, no claim buttons and nothing breaks', [(await lineOf('M3'))[2], t.errors], [['Dismiss'], []]);
  await t.ctx.close();

  /* Drive links open in the signed-in person's own Google account, not the browser's first one (Matt, 11-04) */
  {
    const DRIVE = 'https://drive.google.com/file/d/abc/view';
    const asWho = async (email, members) => {
      const x = await open(browser, { members });
      await x.page.route('**/auth/v1/user', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'u1', email }) }));
      await x.page.reload({ waitUntil: 'networkidle' });
      await x.page.evaluate(() => GVC_PROPS.whoAmI());
      return x;
    };
    t = await asWho('katie@gvcrealestateteam.com', [{ name: 'Katie Cook', initials: 'KC', role: 'team', market: 'NYC' }]);
    check('drive links: a teammate opens them as themselves', await t.page.evaluate(u => GVC_PROPS.asMe(u), DRIVE), DRIVE + '?authuser=katie%40gvcrealestateteam.com');
    check('drive links: a Docs sheet too, keeping its own address', await t.page.evaluate(() => GVC_PROPS.asMe('https://docs.google.com/spreadsheets/d/s/edit')), 'https://docs.google.com/spreadsheets/d/s/edit?authuser=katie%40gvcrealestateteam.com');
    check('drive links: anything else is left alone', await t.page.evaluate(() => [GVC_PROPS.asMe('https://www.elliman.com/x'), GVC_PROPS.asMe('blob:x'), GVC_PROPS.asMe('')]), ['https://www.elliman.com/x', 'blob:x', '']);
    check('drive links: a plain link on the page gets it at the click', await t.page.evaluate(u => {
      const a = document.createElement('a'); a.href = u; a.textContent = 'Open'; document.body.appendChild(a);
      a.addEventListener('click', e => e.preventDefault()); a.click(); return a.href;
    }, DRIVE), DRIVE + '?authuser=katie%40gvcrealestateteam.com');
    await t.ctx.close();
    t = await asWho('team@gvcrealestateteam.com', [{ name: 'GVC Team', initials: 'GT', role: 'shared', market: null }]);
    check('drive links: the shared account leaves them plain', await t.page.evaluate(u => GVC_PROPS.asMe(u), DRIVE), DRIVE);
    await t.ctx.close();
    t = await asWho('someone@example.com', [{ name: 'Someone', initials: 'S', role: 'team', market: 'NYC' }]);
    check('drive links: an address outside the team leaves them plain', await t.page.evaluate(u => GVC_PROPS.asMe(u), DRIVE), DRIVE);
    await t.ctx.close();
  }

  /* places and deals: one row per place, a Lead at Pitch, our own purchases off the lists */
  {
    const deal = (id, over) => Object.assign({ id, slug: id, label: id, kind: 'sale', market: 'NYC', stage: 'Live', stage_source: 'Asana', version: 1,
      folder_state: 'linked', drive_folder: 'f/' + id, side: 'list', created_at: '2026-01-01T12:00:00Z' }, over);
    const PL = () => rowsFor({ properties: rowsFor().properties.concat([
      deal('404-sale', { place_id: 'pl404', stage: 'In contract', de_listing_id: '9404', core: { address: '404 Place Ave', unit: '5C', agentIds: ['elyse-gutman'] }, created_at: '2026-03-01T12:00:00Z' }),
      deal('404-rental', { place_id: 'pl404', kind: 'rental', de_listing_id: '9405', core: { address: '404 Place Ave', unit: '5C', agentIds: ['katie-cook'] }, created_at: '2026-09-01T12:00:00Z',
        scan: { weeks: { [iso(NOW - 60 * 864e5).slice(0, 10)]: 7 } }, match: { list: [{ code: 'M3', key: 'M3', text: 'x' }, { code: 'M4', key: 'M4', text: 'y' }], dismissed: {} } }),
      deal('404-2019', { place_id: 'pl404', stage: 'Archived', stage_source: 'Matt', core: { address: '404 Place Ave', unit: '5C' }, created_at: '2019-05-01T12:00:00Z' }),
      deal('90-lead', { created_at: iso(NOW - 864e5), place_id: 'pl90', stage: 'Pitch', market: 'NJ', folder_state: 'unlinked', drive_folder: null, core: { address: '90 Lead St' } }),
      deal('806-buy', { place_id: 'plb', side: 'buy', stage: 'Off market', market: 'NJ', folder_state: 'unlinked', drive_folder: null, core: { address: '806 Buy Dr' } }),
      deal('77-old', { place_id: 'pl77', stage: 'Archived', market: 'NJ', core: { address: '77 Gone Rd' }, created_at: '2019-01-01T12:00:00Z' }),
      deal('77-new', { place_id: 'pl77', stage: 'Archived', market: 'NJ', core: { address: '77 Gone Rd' }, created_at: '2023-01-01T12:00:00Z' })]) });
    const rowsNamed = (page, name) => page.$$eval('.pj', (els, n) => els.filter(e => e.querySelector('.pj-n b').textContent.trim() === n).map(e => ({
      href: e.getAttribute('href'), chips: [...e.querySelectorAll('.pj-n .chip:not(.stale)')].map(c => c.textContent), sub: e.querySelector('.pj-m').textContent,
      note: (e.querySelector('.pj-d').firstChild || { textContent: '' }).textContent.trim(), right: (e.querySelector('.pj-e') || { textContent: '' }).textContent.trim() })), name);
    t = await open(browser, { rows: PL() });
    const r404 = await rowsNamed(t.page, '404 Place Ave 5C');
    check('one row for a sale and a rental, with both chips', [r404.length, r404[0] && r404[0].chips], [1, ['In contract', 'Rental · Live']]);
    check('the row opens the sale', r404[0] && r404[0].href, 'job/?listing=404-sale');
    check('the row\'s errors count every live deal on it', r404[0] && r404[0].right, '2 to fix');
    check('no group heading for a stage that only a purchase has (Off market is under Archived)', (await ovGroups(t.page)).map(g => g[0]).includes('other'), false);
    check('a Lead with no pitch date reads Lead in the date column', (await rowsNamed(t.page, '90 Lead St')).map(r => [r.chips, r.note, r.href]),
      [[[], 'Lead', 'job/?listing=90-lead']]);
    check('a purchase is no row', [(await rowsNamed(t.page, '806 Buy Dr')).length, (await rowsNamed(t.page, '404 Place Ave 5C')).length], [0, 1]);
    check('a purchase is no task either', await t.page.$$eval('#tlist a', els => els.filter(a => /806/.test(a.textContent)).length), 0);
    check('all archived: hidden', (await rowsNamed(t.page, '77 Gone Rd')).length, 0);
    await t.page.click('[data-f="archived"]');
    check('all archived: with Archived each past deal is its own row, newest first', (await rowsNamed(t.page, '77 Gone Rd')).map(r => r.href), ['job/?listing=77-new', 'job/?listing=77-old']);
    check('places: no page errors', t.errors, []);
    await t.ctx.close();

    t = await open(browser, { rows: PL(), members: [{ name: 'Katie Cook', initials: 'KC', role: 'team', market: 'NYC' }] });
    const mineRow = await rowsNamed(t.page, '404 Place Ave 5C');
    // stage 8: an agent has no "Only my jobs" box; their own jobs sort first, and the place stays on one row when only the rental is theirs
    check('an agent\'s place keeps one row when my deal is the rental, and shows no error count', [!(await chipOf(t.page)).includes('Only mine'), mineRow.length, mineRow[0] && mineRow[0].chips, mineRow[0] && mineRow[0].right], [true, 1, ['In contract', 'Rental · Live'], '']);
    check('an agent\'s Overview opens on "Your deals" with their own place, which is not repeated in a group below, and no thin rule', await t.page.evaluate(() => [document.querySelector('#jobs > :first-child').dataset.g, document.querySelector('#jobs > :first-child').textContent.replace(/\s+/g, ' ').trim(),
      document.querySelector('#jobs > h3 + .pipe > :first-child').getAttribute('href'), [...document.querySelectorAll('#jobs .pj')].filter(a => /404 Place/.test(a.textContent)).length, document.querySelectorAll('#jobs .own-end').length]),
      ['own', 'Your listings 1', 'job/?listing=404-sale', 1, 0]);
    check('an agent: the place\'s sold past deal and other states\' deals are not listed or counted', [/past deal/.test(mineRow[0] ? mineRow[0].sub : ''), (await rowsNamed(t.page, '90 Lead St')).length, (await rowsNamed(t.page, '12 Sample Lane')).length], [false, 0, 0]);
    await t.ctx.close();

    t = await open(browser, { rows: PL(), path: '/workspace/jobs/' });
    const resell = await t.page.$$eval('#rows tr', trs => trs.map(tr => [tr.querySelector('.nm a').textContent, tr.querySelector('.nm a').getAttribute('href'),
      [...tr.querySelectorAll('.stg .chip')].map(c => c.textContent), tr.querySelector('.nm > small').textContent]));
    const r4 = resell.filter(r => r[0] === '404 Place Ave 5C');
    check('resell: one row for the place, opening the sale, both chips, the past deal', r4.map(r => [r[1], r[2], /1 past deal/.test(r[3])]),
      [['../job/?listing=404-sale', ['In contract', 'Rental · Live'], true]]);
    check('resell: no purchase, the Lead in the pitches list', [resell.some(r => r[0] === '806 Buy Dr'), await t.page.$$eval('#n3 a', els => els.map(a => a.textContent).includes('90 Lead St'))], [false, true]);
    check('resell: places, no page errors', t.errors, []);
    await t.ctx.close();
  }

  /* stage 4: a closed deal (Sold, Rented, Off market) is off the Overview and under Archived, one row per deal */
  {
    const deal = (id, over) => Object.assign({ id, slug: id, label: id, kind: 'sale', market: 'NYC', stage: 'Live', stage_source: 'Asana', version: 1,
      folder_state: 'linked', drive_folder: 'f/' + id, side: 'list', created_at: '2026-01-01T12:00:00Z' }, over);
    const base = rowsFor();
    const archRows = page => page.$$eval('#archived .pj', els => els.map(e => ({ name: e.querySelector('.pj-n b').textContent.trim(), why: e.querySelector('.pj-n .chip').textContent,
      sub: e.querySelector('.pj-m').textContent, right: e.querySelector('.pj-d').textContent.trim(), href: e.getAttribute('href') })));
    // one Sold deal with a folder to link and one error: off the board and the live counts, its error still in the header total
    const sold = deal('31-past', { place_id: 'plS', stage: 'Sold', folder_state: 'unlinked', drive_folder: null, de_listing_id: '9500', de: { price: 2500000 },
      core: { address: '31 Past Ct', unit: '2A', beds: 3, baths: 2, propertyType: 'Condo', closePrice: 2100000, price: 2450000 },
      milestones: { closedOn: { on: '2025-03-04', planned: false } }, match: { list: [{ code: 'M3', key: 'M3', text: 'x' }], dismissed: {} } });
    t = await open(browser, { rows: rowsFor({ properties: base.properties.concat([sold]) }) });
    const LIVE_GROUPS = [['prep', '1'], ['live', '2'], ['contract', '1'], ['dev', '1'], ['pitch', '1']];
    check('a Sold deal: no row, and the group counts (Prep, Active, In a deal, Developments, Pitches) are as without it', [await ovGroups(t.page),
      await t.page.$$eval('#jobs .pj', els => els.length), (await text(t.page, '#jobs')).includes('31 Past Ct')], [LIVE_GROUPS, 6, false]);
    check('a Sold deal: its error still counts beside Errors (4 errors and its 1), and it is one of the listings to fix', [await badge(t.page), await text(t.page, '#mmTotal')], ['5', '2 listings and 1 development to fix']);
    check('a Sold deal: Archived is not picked, so no archived list', await text(t.page, '#archived'), '');
    await t.page.click('[data-f="archived"]');
    const ar = await archRows(t.page);
    check('a Sold deal: under Archived, one row with Sold 2025, closing date, beds, baths, type, Elliman\'s price and its own page',
      ar, [{ name: '31 Past Ct 2A', why: 'Sold 2025', sub: 'NYC, 3 bed, 2 bath, Condo, $2,100,000', right: 'Closed Mar 4, 2025', href: 'job/?listing=31-past' }]);
    check('a Sold deal: Asana\'s price is never shown', (await text(t.page, '#archived')).includes('2,450,000'), false);
        await t.page.click('[data-f="all"]');
    check('back on All: the live list as it was, the archived one gone, the count of errors unmoved', [await text(t.page, '#archived'), await ovGroups(t.page), await badge(t.page)], ['', LIVE_GROUPS, '5']);
    check('a Sold deal: its Link-the-folder and Elliman-match lines are not on the to-do list (the Errors page keeps them)', (await text(t.page, '#tlist')).includes('31 Past Ct'), false);
    check('stage 4: no page errors', t.errors, []);
    await t.ctx.close();
    // decision 28: open marketing work on an archived deal stays on the to-do list
    // local days, as the page counts them (a UTC day is a day ahead each evening in New York)
    const dayAgo = n => { const d = new Date(NOW); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - n); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
    const tdl = await (async () => {
      const mk = (id, closedAgo, over) => deal(id, Object.assign({ place_id: 'pl' + id, stage: 'Sold', core: { address: id.toUpperCase() + ' Todo Rd' }, milestones: { closedOn: { on: dayAgo(closedAgo), planned: false } } }, over));
      const rows = rowsFor({ properties: base.properties.concat([mk('t1', 20), mk('t2', 91), mk('t3', 30, { kind: 'rental', stage: 'Rented' }), mk('t4', 400)]),
        piece_requests: [{ property_id: 't4', tool: 'brochure', status: 'working' }, { property_id: 't2', tool: 'showsheet', status: 'done' }] });
      const tt = await open(browser, { rows });
      const lines = await tt.page.$$eval('#tlist .todo-i', els => els.map(e => e.textContent.replace(/\s+/g, ' ').trim()));
      const errs = tt.errors; await tt.ctx.close();
      return { lines, errs };
    })();
    const has = s => tdl.lines.filter(l => l.includes(s)).map(l => l.replace(/(Flagged by the workspace|NYC)/g, '').trim());
    check('to-do: a sale closed 20 days ago with no Just Sold postcard', has('T1 Todo Rd'), ['T1 Todo Rd: Just Sold postcard not made']);
    check('to-do: closed 91 days ago, a finished request: no line', has('T2 Todo Rd'), []);
    check('to-do: a rental closed has no Just Sold line', has('T3 Todo Rd'), []);
    check('to-do: a piece still being made on an old deal', has('T4 Todo Rd'), ['T4 Todo Rd: Brochure being made']);
    check('to-do: no page errors', tdl.errs, []);
    // the reads: one more for the stage moves, kept to the stages it needs
    t = await open(browser, { rows: rowsFor() });
    check('the Overview reads the stage moves, and the newest price changes and notes, beside the change window', t.reads.filter(x => x === 'GET changes').length, 3);
    await t.ctx.close();
    // a closing year older than the 2000-row change window comes from the stage-move read
    const old = deal('5-window', { place_id: 'plW', stage: 'Sold', core: { address: '5 Window Rd' } });
    const oldMoves = [{ id: 'm1', property_id: '5-window', at: '2019-04-04T15:00:00Z', field: 'stage', old_value: 'In contract', new_value: 'Sold' }, { id: 'm2', property_id: '5-window', at: '2018-01-04T15:00:00Z', field: 'stage', old_value: 'Prep', new_value: 'Live' }];
    t = await open(browser, { rows: rowsFor({ properties: base.properties.concat([old]), changes: base.changes.concat(oldMoves) }), windowChanges: base.changes });
    await t.page.click('[data-f="archived"]');
    check('a stage move older than the change window still gives the year', (await archRows(t.page)).map(r => [r.name, r.why]), [['5 Window Rd', 'Sold 2019']]);
    await t.ctx.close();
    // the stage-move read failing never blanks the board
    t = await open(browser, { rows: rowsFor({ properties: base.properties.concat([old]) }), windowChanges: base.changes });
    await t.page.route('**/rest/v1/changes?field=eq.stage*', r => r.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ message: 'bad' }) }));
    await t.page.reload({ waitUntil: 'networkidle' });
    await t.page.waitForTimeout(300);
    await t.page.click('[data-f="archived"]');
    check('a failed stage-move read: the board loads, the deal shows without a year', [await visible(t.page, '#board'), (await archRows(t.page)).map(r => r.why)], [true, ['Sold']]);
    await t.ctx.close();
    // lost pitch, hand archive, Elliman-only sale, a place with a live and a sold deal, a place with two past deals, all-archived places
    const mixed = rowsFor({ properties: base.properties.concat([
      deal('12-lost', { place_id: 'plL', stage: 'Archived', stage_source: 'Matt', core: { address: '12 Lost Ln' }, created_at: '2025-02-01T12:00:00Z', milestones: { pitchedOn: { on: '2025-01-05', planned: false } } }),
      deal('13-hand', { place_id: 'plH', stage: 'Archived', stage_source: 'Matt', core: { address: '13 Hand Ln' }, created_at: '2025-06-01T12:00:00Z', milestones: { listedOn: { on: '2025-01-05', planned: false } } }),
      deal('8-live', { place_id: 'plM', stage: 'Live', core: { address: '8 Mixed Way' }, created_at: '2026-05-01T12:00:00Z' }),
      deal('8-sold', { place_id: 'plM', stage: 'Sold', core: { address: '8 Mixed Way', closePrice: 900000 }, created_at: '2020-05-01T12:00:00Z', milestones: { closedOn: { on: '2021-06-01', planned: false } } }),
      deal('14-rent', { place_id: 'plT', stage: 'Rented', kind: 'rental', core: { address: '14 Two Pl', closePrice: 4800 }, created_at: '2022-01-01T12:00:00Z', milestones: { closedOn: { on: '2022-02-02', planned: false } } }),
      deal('14-off', { place_id: 'plT', stage: 'Off market', core: { address: '14 Two Pl' }, created_at: '2023-01-01T12:00:00Z' })]) });
    t = await open(browser, { rows: mixed });
    const live = await t.page.$$eval('#jobs .pj', els => els.map(e => ({ name: e.querySelector('.pj-n b').textContent.trim(), sub: e.querySelector('.pj-m').textContent })));
    check('a place with a live and a sold deal keeps its one live row', live.filter(r => r.name === '8 Mixed Way').length, 1);
    check('a place whose deals are all closed or archived has no live row', live.filter(r => /14 Two Pl|12 Lost Ln|13 Hand Ln/.test(r.name)).length, 0);
    await t.page.click('[data-f="archived"]');
    check('Archived: one row per archived deal, newest first, each with its why', (await archRows(t.page)).map(r => [r.name, r.why]),
      [['13 Hand Ln', 'Archived by hand'], ['12 Lost Ln', 'Pitch lost'], ['14 Two Pl', 'Off market'], ['14 Two Pl', 'Rented 2022'], ['8 Mixed Way', 'Sold 2021']]);
    check('Archived: a rental shows its closing price per month', (await archRows(t.page)).filter(r => r.why === 'Rented 2022').map(r => r.sub), ['NYC, Rental, $4,800/mo']);
    await t.page.selectOption('#srt', 'price');
    check('Archived: Price sorts high to low, the ones with none last, newest first', (await archRows(t.page)).map(r => r.why), ['Sold 2021', 'Rented 2022', 'Archived by hand', 'Pitch lost', 'Off market']);
    check('stage 4 mixed: no page errors', t.errors, []);
    await t.ctx.close();
  }

  /* stage 8: Resell and New Dev are scoped for ops, the sync badges and New Dev's Linked column are Matt's alone */
  {
    const rowNames = async pg => (await pg.$$eval('#rows tr .nm a', els => els.map(a => a.textContent.trim()))).sort();
    let tr = await open(browser, { path: '/workspace/jobs/', members: [{ name: 'Karl Brisard', initials: 'KB', role: 'ops', market: 'FL' }] });
    check('Resell, ops in Florida: Florida\'s jobs only, no market buttons, no sync badges', [await rowNames(tr.page), await tr.page.$eval('#mkt', e => e.hidden), await tr.page.$$eval('.pj-sync', e => e.length)], [['<img src=x onerror="window.__xss=1">'], true, 0]);
    check('Resell, ops in Florida: no Errors count: the only line is the NJ development\'s own, which is Jonathan\'s', await tr.page.$eval('.nav a[data-nav="match"]', a => a.getAttribute('data-count')), null);
    await tr.ctx.close();
    tr = await open(browser, { path: '/workspace/jobs/', members: [{ name: 'James Fitzgerald', initials: 'JF', role: 'ops', market: 'NJ', markets: ['NJ', 'FL'] }] });
    check('Resell, James: NJ and FL, Both · NJ · FL', [await rowNames(tr.page), await tr.page.$$eval('#mkt button', b => b.map(x => x.textContent))], [['12 Sample Lane', '<img src=x onerror="window.__xss=1">'].sort(), ['Both', 'NJ', 'FL']]);
    await tr.ctx.close();
    const devNames = async pg => { await pg.waitForSelector('.nd-row'); return pg.$$eval('.nd-row .nd-name a', els => els.map(a => a.textContent.trim()).sort()); };
    tr = await open(browser, { path: '/workspace/new-dev/', members: [{ name: 'Karl Brisard', initials: 'KB', role: 'ops', market: 'FL' }] });
    check('New Dev, ops in Florida: every state\'s developments (the exception), no sync badges, no market buttons', [await devNames(tr.page), await tr.page.$$eval('.nd-sync', e => e.length), await tr.page.$eval('#ndMkt', e => e.hidden)], [['619 Example Ave'], 0, true]);
    await tr.ctx.close();
    tr = await open(browser, { path: '/workspace/new-dev/', members: [{ name: 'Ada Min', initials: 'AM', role: 'admin' }] });
    check('New Dev, admin: every development, no sync badges', [await devNames(tr.page), await tr.page.$$eval('.nd-sync', e => e.length)], [['619 Example Ave'], 0]);
    await tr.ctx.close();
    tr = await open(browser, { path: '/workspace/new-dev/' });
    check('New Dev, owner: sync badges per development, with All · NYC · NJ · FL', [(await devNames(tr.page)).length, await tr.page.$$eval('.nd-sync', e => e.length), await tr.page.$$eval('#ndMkt button', b => b.map(x => x.textContent))], [1, 1, ['All', 'NYC', 'NJ', 'FL']]);
    await tr.ctx.close();
    tr = await open(browser, { path: '/workspace/jobs/', members: [{ name: 'Ada Min', initials: 'AM', role: 'admin' }] });
    check('Resell, admin: every state\'s jobs, no sync badges', [(await rowNames(tr.page)).length, await tr.page.$$eval('.pj-sync', e => e.length)], [5, 0]);
    await tr.ctx.close();
    for (const w of [390, 1280]) {
      tr = await open(browser, { path: '/workspace/jobs/', viewport: { width: w, height: 844 } });
      if (w === 390) check('Resell at 390: every row says where it is; no sideways scroll', await tr.page.evaluate(() => { const r = [...document.querySelectorAll('#list .rs small')]; return [r.length > 0 && r.every(x => x.textContent.trim()), document.documentElement.scrollWidth <= innerWidth + 1]; }), [true, true]);
      else check('Resell at ' + w + ': every row says its market; no sideways scroll', await tr.page.evaluate(() => [[...document.querySelectorAll('#rows tr')].every(r => { const c = r.querySelector('[data-label="Market"]'); return c && c.getClientRects().length && /NYC|NJ|FL/.test(c.textContent); }), document.documentElement.scrollWidth <= innerWidth + 1]), [true, true]);
      if (process.env.SHOTS) await tr.page.screenshot({ path: process.env.SHOTS + '/resell-m-' + w + '.png' });
      await tr.ctx.close();
    }
    // the to-do page and the other tools on components.css: a hidden button is hidden, though .btn has a display of its own
    tr = await open(browser, { path: '/workspace/jobs/' });
    const hb = await tr.page.context().newPage();
    await hb.goto(BASE + '/404.html');
    check('a hidden button is not drawn on a page styled by components.css', await hb.evaluate(() => { const b = document.createElement('button'); b.className = 'btn'; document.body.append(b); const a = getComputedStyle(b).display; b.hidden = true; return [a !== 'none', getComputedStyle(b).display, [...document.styleSheets].some(x => /components\.css/.test(x.href || ''))]; }), [true, 'none', true]);
    await tr.ctx.close();
    // Errors, an ops manager: their listings' lines first, a development's after, however many it has; the owner keeps the most lines first
    const LN = (code, key) => ({ code, key: key || code, text: 'A line for ' + (key || code) + '.', values: {}, fixAt: 'Asana', who: [], since: '2026-10-14' });
    const EO = () => { const R = rowsFor(); R.dev_projects[0].match = { list: [LN('M12', 'M12:a'), LN('M12', 'M12:b'), LN('M12', 'M12:c'), LN('M12', 'M12:d')], dismissed: {} };
      R.properties.forEach(x => { x.match = { list: x.market === 'NJ' ? [LN('M3')] : [], dismissed: {} }; }); return R; };
    const firstIds = async members => { const x = await open(browser, { path: '/workspace/match/', rows: EO(), members }); const v = await x.page.$$eval('#groups .mline', e => e.map(l => l.dataset.id === 'd1' ? 'development' : 'listing').filter((k, i, a) => k !== a[i - 1])); await x.ctx.close(); return v; };
    check('Errors: an ops manager\'s listings come before a development\'s lines, and so do the owner\'s', [await firstIds([{ name: 'James Fitzgerald', initials: 'JF', role: 'ops', market: 'NJ', markets: ['NJ', 'FL'] }]), (await firstIds([{ name: 'Matt Bloomfield', initials: 'MB', role: 'owner' }]))[0]], [['listing', 'development'], 'listing']);
    tr = await open(browser, { path: '/workspace/jobs/' });
    check('Resell, owner: no ticks, a one-line warn only under a job with a missing or broken link', [await tr.page.$$eval('.pj-sync, .sb', e => e.length), (await tr.page.$$eval('#rows .nm-w', e => e.length)) > 0], [0, true]);
    await tr.ctx.close();
  }

  /* overhaul 8: each person's home, and the first-day tour */
  {
    const RH = rowsFor(); RH.properties[0].core.agentIds = ['katie-cook'];
    t = await open(browser, { rows: RH, members: [{ name: 'Katie Cook', initials: 'KC', role: 'team', market: 'NYC' }] });
    const agentRows = await ovNames(t.page);
    check('agent home: no market buttons, the state in the title, no "Only mine" and no Archived', [await t.page.$eval('#mkt', e => e.hidden), await t.page.$eval('h1', e => e.textContent), await t.page.title(), (await chipOf(t.page)).some(x => /mine|Archived/i.test(x))],
      [true, 'Overview, New York', 'GVC Workspace', false]);
    // the hidden attribute must hide whatever display the part's own CSS sets (.seg, .ln ...): the computed style, not only the attribute
    check('agent home: every part left out is really not drawn (computed display none)', await t.page.evaluate(() => ['mkt', 'tasks'].filter(id => { const e = document.getElementById(id); return !e || !e.hidden || getComputedStyle(e).display !== 'none'; })), []);
    check('agent home: the sync parts and Sync now are hidden and not drawn; the main area is drawn', await t.page.evaluate(() => [...['wsSyncMini', 'wsSyncBox', 'wsSync'].map(id => document.getElementById(id)), ...document.querySelectorAll('.sync-row')].filter(e => getComputedStyle(e).display !== 'none').length + ':' + getComputedStyle(document.querySelector('main')).display), '0:block');
    check('agent home: their own job first, then the NYC live deals, and no development (D155)', [agentRows[0], agentRows.slice(1).sort()], ['100 Example St 4A', ['20 Sample Ave 7B', '90 Pitch St 11B']]);
    check('agent home: the cards and the listings only (no Tasks, no thin rule)', [await t.page.$$eval('#jobs .own-end', e => e.length), await t.page.evaluate(() => ['mkt', 'tasks'].filter(id => !document.getElementById(id).hidden)), await visible(t.page, '#upCard'), await t.page.evaluate(() => ['stats', 'view', 'typ', 'stg', 'chartWrap', 'asCard', 'deCard'].filter(id => document.getElementById(id)))], [0, [], true, []]);
    check('agent home: nothing to fix and no error count (they have no Errors page); their own deals are counted', [await text(t.page, '#mmTotal'), await badge(t.page), await text(t.page, '#jobs h3.ov-g')], [null, null, 'Your listings 1']);
    await t.ctx.close();
    {
      // another state's development is not on a New York agent's list (D155), nor are its units
      const RU = rowsFor(); RU.properties.push({ id: 'pu1', slug: '619-unit-2a', label: '619 Unit 2A', kind: 'sale', market: 'NJ', stage: 'Live', stage_source: 'seed', version: 1, dev_project_id: 'd1', core: { address: '619 Example Ave', unit: '2A' }, folder_state: 'linked', drive_folder: 'u' });
      const tu = await open(browser, { rows: RU, members: [{ name: 'Katie Cook', initials: 'KC', role: 'team', market: 'NYC' }] });
      const names = await ovNames(tu.page);
      check('an NYC agent sees neither the NJ development nor its units', [names.length > 0, names.includes('619 Example Ave'), names.some(n => /619 Unit|2A/.test(n))], [true, false, false]);
      await tu.page.fill('#wsSearch', '2A');
      check('an NYC agent searching a unit of another state\'s development finds nothing', await ovNames(tu.page), []);
      await tu.ctx.close();
      for (const [nm, ini, m, has] of [['Marli Silver', 'MS', 'NJ', true], ['Nicole Melveney', 'NM', 'FL', false]]) {
        const ta = await open(browser, { rows: rowsFor(), members: [{ name: nm, initials: ini, role: 'team', market: m }] });
        check('an agent in ' + m + (has ? ' sees' : ' does not see') + ' the NJ development', (await ovNames(ta.page)).includes('619 Example Ave'), has);
        await ta.ctx.close();
      }
    }
    t = await open(browser, { rows: RH, members: [{ name: 'Katie Cook', initials: 'KC', role: 'team', market: 'NYC' }] });
    check('tour: every step of the Overview tour is on the page', await t.page.evaluate(() => GVC_WALK.missing('overview', { role: 'team' })), []);
    check('tour: not by itself under a test browser', await t.page.$('.walk'), null);
    await t.page.evaluate(() => GVC_WALK.start('overview', { role: 'team' }));
    check('tour: numbered, with a pointer (an agent\'s Overview tour opens on Needs you)', [await t.page.$eval('.walk-of', e => e.textContent), await t.page.$eval('.walk-n', e => e.textContent), await t.page.$eval('.walk h3', e => e.textContent)],
      ['Step 1 of 7', '1', 'Needs you']);
    await t.page.click('.walk [data-w=next]');
    check('tour: then Next two weeks', await t.page.$eval('.walk h3', e => e.textContent), 'Next two weeks');
    await t.page.click('.walk [data-w=next]');
    check('tour: Next moves on, to the agent\'s own deals', [await t.page.$eval('.walk-of', e => e.textContent), await t.page.$eval('.walk h3', e => e.textContent)], ['Step 3 of 7', 'Your listings first']);
    check('tour: the Overview\'s steps, in order (Needs you, then Next two weeks, after the market buttons)', await t.page.evaluate(() => GVC_WALK.STEPS.overview.map(x => x.id)),
      ['find', 'findNear', 'market', 'toMake', 'needs', 'coming', 'ownFirst', 'jobs', 'search', 'searchOwn', 'newDev', 'cheat', 'calendar', 'calendarRead', 'errors', 'account']);
    check('tour: only the people with New Dev are told about homes coming to market nearby', await t.page.evaluate(() => ['NYC', 'NJ', 'FL'].map(m => GVC_WALK.steps('overview', { name: 'X', role: 'team', market: m }).map(s => s.id).filter(id => /^find/.test(id)))), [['find'], ['findNear'], ['findNear']]);
    check('tour: both steps point at their cards, which are on the page', await t.page.evaluate(() => ['needs', 'coming'].map(id => GVC_WALK.STEPS.overview.filter(x => x.id === id)[0].target).map(q => [q, !!document.querySelector(q)])), [['#needCard', true], ['#upCard', true]]);
    await t.page.click('.walk [data-w=skip]');
    check('tour: Skip closes it and it stays seen', [await t.page.$('.walk'), await t.page.evaluate(() => localStorage.getItem('gvc.walk.overview'))], [null, String(await t.page.evaluate(() => GVC_WALK.VERSION))]);
    // Matt, 2026-12-14: a skipped tour kept coming back. Skip turns every page's tour off, and an older seen mark still counts after a VERSION bump
    check('tour: after Skip no page offers its tour again (this page, another page, even with the page\'s own mark gone)', await t.page.evaluate(() => {
      Object.defineProperty(navigator, 'webdriver', { get: () => false, configurable: true });
      const a = GVC_WALK.offer('overview', { role: 'team' }); localStorage.removeItem('gvc.walk.overview');
      return [a, GVC_WALK.offer('overview', { role: 'team' }), GVC_WALK.offer('cheat', { role: 'team' }), localStorage.getItem('gvc.walk.off')];
    }), [false, false, false, '1']);
    check('tour: a mark from an older version still counts as seen', await t.page.evaluate(() => {
      localStorage.removeItem('gvc.walk.off'); localStorage.setItem('gvc.walk.overview', '1');
      const r = GVC_WALK.offer('overview', { role: 'team' }); localStorage.setItem('gvc.walk.overview', String(GVC_WALK.VERSION)); return r;
    }), false);
    await t.page.click('#wsMe');
    check('tour: Show me around is in the account menu', await t.page.$$eval('#wsMenu button:not(.sh-x)', b => b.map(x => x.textContent)), ['Show me around', 'Connect Drive', 'Sign out']);   // stage 8 (call 4): for everyone but Matt the Drive button lives in the account menu
    await t.page.click('#wsMenu button:not(.sh-x)');
    check('tour: …and starts it again', !!(await t.page.$('.walk')), true);
    // offering it counts as seen at once: leaving mid-tour (open a job, reload) must not bring it back each visit
    await t.page.keyboard.press('Escape');
    check('tour: Escape is a skip too', await t.page.evaluate(() => localStorage.getItem('gvc.walk.off')), '1');
    await t.page.evaluate(() => { localStorage.removeItem('gvc.walk.overview'); localStorage.removeItem('gvc.walk.off'); });
    check('tour: offered on a first visit', await t.page.evaluate(() => { Object.defineProperty(navigator, 'webdriver', { get: () => false, configurable: true }); return GVC_WALK.offer('overview', { role: 'team' }); }), true);
    check('tour: seen as soon as it shows, before Skip or Done', await t.page.evaluate(() => localStorage.getItem('gvc.walk.overview')), String(await t.page.evaluate(() => GVC_WALK.VERSION)));
    await t.page.reload(); await t.page.waitForFunction(() => window.GVC_WALK);
    check('tour: not again after leaving mid-tour', await t.page.evaluate(() => { Object.defineProperty(navigator, 'webdriver', { get: () => false }); return GVC_WALK.offer('overview', { role: 'team' }); }), false);
    await t.ctx.close();
    t = await open(browser, { members: [{ name: 'Karl Brisard', initials: 'KB', role: 'ops', market: 'FL' }] });
    check('ops home (one state): no market buttons, the state in the title, the whole state (not only theirs)', [await t.page.$eval('#mkt', e => e.hidden), await t.page.$eval('h1', e => e.textContent), await t.page.$$eval('[data-f="mine"][aria-pressed="true"]', e => e.length)], [true, 'Overview, Florida', 0]);
    check('ops home (one state): their state\'s deals and every state\'s developments, nothing of another state\'s listings', (await ovNames(t.page)).sort(), ['619 Example Ave', '<img src=x onerror="window.__xss=1">']);
    check('ops home (one state): the cards and Tasks stay; no sync cards, ticks or sync notes, and no error count, as no line is theirs to fix', [await visible(t.page, '#needCard') && await visible(t.page, '#upCard'), await visible(t.page, '#tasks'), await badge(t.page), await t.page.$('#asCard'), await t.page.$('#deCard'), await t.page.$$eval('.pj-sync', e => e.length)], [true, true, null, null, null, 0]);
    await t.ctx.close();
    // James covers New Jersey and Florida: Both · NJ · FL, never New York
    t = await open(browser, { members: [{ name: 'James Fitzgerald', initials: 'JF', role: 'ops', market: 'NJ', markets: ['NJ', 'FL'] }] });
    check('ops, two states (James): Both · NJ · FL, starting on Both', [await t.page.$$eval('#mkt button', b => b.map(x => x.textContent)), await t.page.$eval('#mkt [aria-pressed="true"]', e => e.dataset.v), await t.page.$eval('h1', e => e.textContent)], [['Both', 'NJ', 'FL'], '', 'Overview']);
    check('ops, two states (James): NJ and FL deals and the development, not New York', (await ovNames(t.page)).sort(), ['12 Sample Lane', '619 Example Ave', '<img src=x onerror="window.__xss=1">']);
    await t.page.click('#mkt [data-v="FL"]');
    check('ops, two states (James): FL narrows to Florida\'s', await ovNames(t.page), ['<img src=x onerror="window.__xss=1">']);
    check('ops, two states (James): no Errors count: the one line in NJ and FL is a development\'s own', await t.page.$eval('.nav a[data-nav="match"]', a => a.getAttribute('data-count')), null);
    await t.ctx.close();
    t = await open(browser, { members: [{ name: 'Karl Brisard', initials: 'KB', role: 'ops', market: 'FL' }] });
    check('ops, Florida (Karl): only Florida, one state, no buttons', [await t.page.$eval('#mkt', e => e.hidden), (await ovNames(t.page)).length], [true, 2]);
    await t.ctx.close();
    // admin: everything, but no sync badges or cards (Matt's alone)
    t = await open(browser, { members: [{ name: 'Ada Min', initials: 'AM', role: 'admin' }] });
    check('admin: All · NYC · NJ · FL, every state\'s jobs, the Tasks card, Coming up', [await t.page.$$eval('#mkt button', b => b.map(x => x.textContent)), (await ovNames(t.page)).length, await visible(t.page, '#tasks'), await visible(t.page, '#upCard')], [['All', 'NYC', 'NJ', 'FL'], 6, true, true]);
    check('admin: no sync ticks, no sync cards, no sync rows in the side panel, the error counts as before', [await t.page.$$eval('.pj-sync', e => e.length), await t.page.$('#asCard'), await t.page.$('#deCard'), await t.page.evaluate(() => [...document.querySelectorAll('.sync-row')].filter(e => getComputedStyle(e).display !== 'none').length), await badge(t.page)], [0, null, null, 0, '4']);
    await t.ctx.close();
    t = await open(browser, {});
    check('owner: the side panel\'s Elliman and Asana sync pills are drawn (the Overview has no sync cards or ticks of its own), four market buttons', [await visible(t.page, '#wsFootSync'), await visible(t.page, '#wsFootAsana'), await t.page.$$eval('.pj-sync', e => e.length), await t.page.$('#asCard'), await t.page.$$eval('#mkt button', b => b.map(x => x.textContent))], [true, true, 0, null, ['All', 'NYC', 'NJ', 'FL']]);
    await t.ctx.close();
    t = await open(browser, {});
    check('owner home: every market, no "only mine" (not on the roster)', [await t.page.$eval('#mkt [aria-pressed="true"]', e => e.dataset.v), (await chipOf(t.page)).includes('Only mine')], ['', false]);
    await t.ctx.close();
  }

  /* stage 7 (decision 50): John opens on the Cheat Sheet, once per visit, with the menu there; nobody else's home changes */
  {
    t = await open(browser, { members: [{ name: 'John Gasdaska', initials: 'JG', role: 'team', market: 'NYC' }] });
    check('John: the Overview sends him to the Cheat Sheet, menu and all', [new URL(t.page.url()).pathname, await t.page.$$eval('.nav a:not(.ph-only)', as => as.length), await t.page.$eval('.nav a[aria-current="page"]', a => a.textContent.trim()), await t.page.evaluate(() => sessionStorage.getItem('gvc.home.done'))],
      ['/workspace/cheat-sheet/', 3, 'Cheat Sheet', '1']);
    // an agent's side panel is whatever GVC_SEES says: Overview, Calendar, Cheat Sheet (NYC), no Errors
    check('John: the side panel is Overview, Calendar, Cheat Sheet, the order GVC_SEES gives', [await t.page.$$eval('.nav a:not(.ph-only)', as => as.map(a => a.textContent.trim())), await t.page.$$eval('.nav a:not(.ph-only)', as => as.map(a => a.dataset.nav))],
      [['Overview', 'Calendar', 'Cheat Sheet'], WHO_SEES.of({ name: 'John Gasdaska', role: 'team', market: 'NYC' }, { roster: [{ id: 'john-gasdaska', name: 'John Gasdaska' }] }).nav]);
    await t.page.click('.nav a[data-nav="overview"]');
    await t.page.waitForSelector('#jobs .pj', { state: 'attached' });
    check('John: the Overview link opens the Overview and he stays there', [new URL(t.page.url()).pathname, await t.page.$('#jobs') !== null], ['/workspace/', true]);
    await t.page.reload({ waitUntil: 'networkidle' });
    check('John: a reload in the same visit stays on the Overview', new URL(t.page.url()).pathname, '/workspace/');
    check('John: no page errors', t.errors, []);
    await t.ctx.close();
    // review fix: John's first workspace page of the visit is not the Overview (a bookmark, the job page's Cheat Sheet button): the Overview link then opens the Overview
    t = await open(browser, { path: '/workspace/cheat-sheet/', members: [{ name: 'John Gasdaska', initials: 'JG', role: 'team', market: 'NYC' }] });
    check('John: opening another page first records the visit', await t.page.evaluate(() => sessionStorage.getItem('gvc.home.done')), '1');
    await t.page.click('.nav a[data-nav="overview"]');
    await t.page.waitForSelector('#jobs .pj', { state: 'attached' });
    await t.page.waitForTimeout(500);
    check('John: Cheat Sheet first, then the Overview link: he stays on the Overview', [new URL(t.page.url()).pathname, await t.page.$('#jobs') !== null], ['/workspace/', true]);
    // (stage 8: his old check of the footer Tasks link from Resell is gone: an agent has no Tasks card and Resell is not in his workspace)
    await t.page.goto(BASE + '/workspace/new-dev/', { waitUntil: 'networkidle' });
    await t.page.waitForTimeout(300);
    check('John: New Dev is not part of his workspace (the page says so, its list stays hidden)', [await t.page.$eval('main', e => e.hidden), (await text(t.page, 'body')).includes('This page isn\'t part of your workspace.')], [true, true]);
    // review fix: Resell (workspace/jobs/) is gated too, and John's own check of it is back
    await t.page.goto(BASE + '/workspace/jobs/', { waitUntil: 'networkidle' });
    await t.page.waitForTimeout(300);
    check('John: Resell is not part of his workspace (the page says so, its list stays hidden)', [await t.page.$eval('main', e => e.hidden), (await text(t.page, 'body')).includes('This page isn\'t part of your workspace.'), await t.page.evaluate(() => document.body.dataset.page)], [true, true, 'resell']);
    await t.ctx.close();
    /* review fixes (stage 8): the narrow Overviews don't read what they hide; the Guide link isn't drawn for an agent on Errors */
    const NOREADS = ['GET todos', 'GET sync_runs', 'GET sync_state'];
    for (const [label, m, foot] of [['agent', { name: 'Elyse B. Gutman', initials: 'EG', role: 'team', market: 'NYC' }, ['platforms', 'deals']], ['shared sign-in', { name: 'GVC Team', initials: 'GT', role: 'shared' }, []]]) {
      const tn = await open(browser, { members: [m] });
      check('Overview, ' + label + ': no to-do, sync-run or sync-state reads (it hides what they hold)', NOREADS.map(r => tn.reads.filter(x => x === r).length), [0, 0, 0]);
      check('Overview, ' + label + ': the footer has no Tasks or Guide link (Platforms and Track record for a person only)', await tn.page.$$eval('.foot-links a[data-foot]', as => as.filter(a => !a.hidden).map(a => a.dataset.foot)), foot);
      await tn.ctx.close();
    }
    {
      const to = await open(browser, { members: [{ name: 'Matt Bloomfield', initials: 'MB', role: 'owner' }] });
      check('Overview, owner: still reads to-dos and both sync runs, and has the Tasks, Guide and Deal records links', [NOREADS.map(r => to.reads.filter(x => x === r).length > 0), await to.page.$$eval('.foot-links a[data-foot]', as => as.filter(a => !a.hidden).map(a => a.dataset.foot))], [[true, true, true], ['guide', 'platforms', 'deals', 'tasks']]);
      // the tour: the shared sign-in's calendar step doesn't promise feedback; the agent's own-first step doesn't mention a line that may not be drawn
      check('tour wording: the shared sign-in gets a read-only calendar step; "the thin line" is gone; VERSION 8 (new developments)', await to.page.evaluate(() => {
        const st = GVC_WALK.STEPS.overview, one = id => st.filter(x => x.id === id)[0];
        return [one('calendarRead').text, one('calendarRead').views, /feedback/.test(one('calendar').text) && one('calendar').views.indexOf('shared') === -1, st.some(x => /thin line/.test(x.text)), GVC_WALK.VERSION];
      }), ['Showings and open houses first, with meetings one tap below. Open a row to read it.', ['shared'], true, false, 8]);
      check('tour wording: the job tour opens on the Stages and dates card', await to.page.evaluate(() => { const j = GVC_WALK.STEPS.job[0]; return [j.id, j.target, j.text]; }), ['stages', '#stagesCard', 'The stage it is in, since when, and what is next. All dates opens every date the deal has, done or planned.']);
      await to.ctx.close();
      const tm = await open(browser, { members: [{ name: 'Karl Brisard', initials: 'KB', role: 'ops', market: 'FL' }] });
      check('Overview, ops: Tasks, Guide, Platforms and Deal records links in the footer (the Overview draws Tasks), no sync reads', [await tm.page.$$eval('.foot-links a[data-foot]', as => as.filter(a => !a.hidden).map(a => a.dataset.foot)), tm.reads.filter(x => x === 'GET sync_runs' || x === 'GET sync_state').length], [['guide', 'platforms', 'deals', 'tasks'], 0]);
      await tm.ctx.close();
      const tg = await open(browser, { path: '/workspace/match/', members: [{ name: 'Elyse B. Gutman', initials: 'EG', role: 'team', market: 'NYC' }] });
      check('Errors, agent: refused, and no link to the Guide anywhere on the page', [await tg.page.$$eval('a[href*="guide/"]', as => as.filter(a => !a.hidden && a.offsetParent !== null).length), await tg.page.$$eval('.ws-refuse', e => e.length)], [0, 1]);
      await tg.ctx.close();
    }
    for (const m of [{ name: 'Elyse B. Gutman', initials: 'EG', role: 'team', market: 'NYC' }, { name: 'Karl Brisard', initials: 'KB', role: 'ops', market: 'NYC' }, { name: 'Ada Min', initials: 'AM', role: 'admin' }]) {
      t = await open(browser, { members: [m] });
      check(m.role + ' (' + m.name + '): stays on the Overview', [new URL(t.page.url()).pathname, await t.page.evaluate(() => sessionStorage.getItem('gvc.home.done'))], ['/workspace/', null]);
      await t.ctx.close();
      t = await open(browser, { path: '/workspace/cheat-sheet/', members: [m] });
      check(m.role + ' (' + m.name + '): another page records nothing (no home of their own)', await t.page.evaluate(() => sessionStorage.getItem('gvc.home.done')), null);
      await t.ctx.close();
    }
    check('HOMES holds John alone', await (async () => { const c = await browser.newContext(); const pg = await c.newPage(); await pg.goto(BASE + '/workspace/', { waitUntil: 'domcontentloaded' }); const h = await pg.evaluate(() => GVC_SHELL.HOMES); await c.close(); return h; })(), { 'john-gasdaska': 'cheat-sheet/' });
  }
  }

  /* ---------- the Errors page, simplified (11b): the key folded under the cards, the agent's plain view, the order ---------- */
  if (part(8)) {
  {
    const eline = (code, key, over) => Object.assign({ code, key, text: 'A line for ' + code + '.', values: { asana: 'a', de: 'b', field: 'Drive Link', paste: 'x', ccOn: '2026-11-30' }, fixAt: 'Asana', who: ['Elyse Gutman'], since: '2026-10-14' }, over || {});
    // p1 (3 lines, Elyse's) and p2 (4 lines, Elyse's, one of them a closing that has passed) in the order the checks stored them
    const RE = () => {
      const R = rowsFor(), P = id => R.properties.find(x => x.id === id);
      P('p1').core.agentIds = ['elyse-gutman']; P('p2').core.agentIds = ['elyse-gutman'];
      P('p2').match = { list: [eline('M7', 'M7:drive'), eline('M3', 'M3'), eline('M1', 'M1', { fixAt: 'DE' }), eline('M34', 'M34')], dismissed: {} };
      return R;
    };
    const AGENT = { name: 'Elyse B. Gutman', initials: 'EG', role: 'team', market: 'NYC' }, ADMIN = { name: 'Ada Min', initials: 'AM', role: 'admin' };
    const codes = (pg, sel) => pg.$$eval(sel, els => els.map(e => e.getAttribute('title').split(':')[0]));
    /* the order: a job with a closing that has passed first; inside a job M34, then Stage (M1), then Price (M3), then the rest as they came */
    let te = await open(browser, { path: '/workspace/match/', rows: RE() });
    check('errors order: no page errors', te.errors, []);
    check('errors order: the job with a "Contract closing passed" line comes first although another job has fewer lines', (await te.page.$$eval('#groups section[data-kind="job"] h3', h => h.map(x => x.textContent.trim()))).slice(0, 2), ['20 Sample Ave 7B', '100 Example St 4A']);
    check('errors order: inside that job M34, Stage (M1), Price (M3), then the rest', await codes(te.page, '#groups section[data-kind="job"]:first-child .mline .code'), ['M34', 'M1', 'M3', 'M7']);
    check('errors order: a job without one keeps its lines as they came (Price first, then the rest)', await te.page.$$eval('#groups section[data-kind="job"]', gs => { const g = gs.find(x => x.querySelector('h3').textContent.includes('100 Example')); return [...g.querySelectorAll('.mline .code')].map(e => e.getAttribute('title').split(':')[0]); }), ['M3', 'M7', 'M5']);
    check('errors order: the not-linked and roster groups stay after the jobs', await te.page.$$eval('#groups section[data-kind]', gs => { const k = gs.map(g => g.dataset.kind); const last = k.lastIndexOf('job'); return k.slice(0, last + 1).every(x => x === 'job') && ['loose', 'roster', 'left'].every(x => k.indexOf(x) === -1 || k.indexOf(x) > last); }), true);
    check('errors order: the chip column shows "Contract closing passed" whole', await te.page.$eval('#groups section[data-kind="job"]:first-child .mline .code', e => [e.textContent.trim(), e.scrollWidth <= e.clientWidth + 1]), ['Contract closing passed', true]);
    await te.ctx.close();

    /* the key: a folded card for everyone on a first visit */
    for (const [label, m] of [['owner', undefined], ['admin', ADMIN]]) {
      te = await open(browser, { path: '/workspace/match/', rows: RE(), members: m ? [m] : undefined, folded: true });
      const shut = () => te.page.$eval('#key', c => c.classList.contains('cz-shut'));
      check('errors key, ' + label + ': a card under the cards, folded on a first visit, its list not shown', [await te.page.$eval('#key', c => c.tagName), await shut(), await visible(te.page, '#keyList'), await te.page.$eval('#key', e => e.getAttribute('data-collapse'))], ['SECTION', true, false, null]);
      check('errors key, ' + label + ': it comes after the cards, not beside them', await te.page.evaluate(() => document.getElementById('key').getBoundingClientRect().top >= document.getElementById('groups').getBoundingClientRect().bottom - 1), true);
      await te.page.click('#key .cz-btn');
      check('errors key, ' + label + ': a click opens it and shows every check', [await shut(), await visible(te.page, '#keyList'), await te.page.$$eval('#keyList li', l => l.length)], [false, true, 41]);
      await te.page.click('#key .cz-btn');
      check('errors key, ' + label + ': another click folds it again', [await shut(), await visible(te.page, '#keyList')], [true, false]);
      await te.ctx.close();
    }

    /* the loader: the board in place with a skeleton, the lead empty, the key held back until the lines are drawn */
    te = await open(browser, { path: '/workspace/match/', rows: RE(), early: true, slow: 'properties', folded: true });
    await te.page.waitForSelector('#groups .skel', { timeout: 8000 });
    check('errors loader: board shown with a skeleton, marked busy, the lead empty (no "Loading the mismatches"), the key hidden', [await visible(te.page, '#board'), await te.page.$eval('#groups', e => e.getAttribute('aria-busy')), await text(te.page, '#lead'), await visible(te.page, '#key'), await te.page.$$eval('#groups .mline', e => e.length)], [true, 'true', '', false, 0]);
    await te.page.waitForSelector('#groups .mline', { timeout: 10000 });
    check('errors loader: the lines replace it, the busy mark goes, the lead and the key show', [await te.page.$$eval('#groups .skel', e => e.length), await te.page.$eval('#groups', e => e.getAttribute('aria-busy')), (await text(te.page, '#lead')).length > 0, await visible(te.page, '#key')], [0, null, true, true]);
    await te.ctx.close();

    /* an agent has no Errors page: the shell's one line, nothing drawn, nothing read from the lines tables */
    te = await open(browser, { path: '/workspace/match/', rows: RE(), members: [AGENT] });
    check('errors, agent: refused with the shell\'s line, no lines or sections drawn, no page errors', [await te.page.$$eval('.ws-refuse', e => e.length), await te.page.$$eval('.mline', e => e.length), await visible(te.page, '#board'), te.errors], [1, 0, false, []]);
    await te.ctx.close();

    /* the admin (and the owner): the names stay, and there is no What is this? */
    for (const [label, m] of [['admin', ADMIN], ['owner', undefined]]) {
      te = await open(browser, { path: '/workspace/match/', rows: RE(), members: m ? [m] : undefined });
      const ad = await te.page.evaluate(() => ({ names: [...document.querySelectorAll('#groups .mg .who')].filter(p => /Asana names/.test(p.textContent)).length,
        who: [...document.querySelectorAll('#groups .mline .ovf-m .names')].filter(m => /Elyse Gutman/.test(m.textContent)).length, whats: document.querySelectorAll('#groups button[data-what], #groups p.what').length }));
      check('errors, ' + label + ': the people a line names are behind its dots, not under the job; no What is this?', [ad.names, ad.who > 0, ad.whats], [0, true, 0]);
      await te.ctx.close();
    }

    /* the audit (2026-12-22): six listings, the rest on one press; the developments in a card of their own; one menu open at a time */
    {
      const R = RE(), one = R.properties.find(x => x.id === 'p2');
      R.properties = R.properties.concat(Array.from({ length: 9 }, (_, i) => Object.assign({}, one, { id: 'x' + i, slug: 'x-' + i, label: (i + 1) + ' More St - 1A', core: { address: (i + 1) + ' More St', unit: '1A' }, asana_gid: null, de_listing_id: null, place_id: null,
        match: { list: [eline('M34', 'M34', { values: { ccOn: '2026-07-31' } })], dismissed: {} } })));
      for (const [label, m, words, shut] of [['owner', undefined, /^\d+$/, false], ['ops', { name: 'Ops Sample', initials: 'OS', role: 'ops', market: 'NYC', markets: ['NYC'] }, /^\d+, for Jonathan$/, true]]) {
        te = await open(browser, { path: '/workspace/match/', rows: R, members: m ? [m] : undefined, folded: true });
        const at = () => te.page.evaluate(() => { const l = [...document.querySelectorAll('#list > .mg')]; return [l.length, l.filter(x => x.offsetParent).length, (document.querySelector('[data-all]') || { textContent: '' }).textContent]; });
        const [n, seen, more] = await at();
        check('errors list, ' + label + ': six listings are drawn, the rest on a button', [await text(te.page, '#title'), seen, more], ['Listings to fix', 6, (n - 6) + ' more listings']);
        await te.page.click('[data-all]');
        check('errors list, ' + label + ': pressed, every listing shows and the button goes', (await at()).slice(1), [n, '']);
        const dev = await te.page.evaluate(() => { const c = [...document.querySelectorAll('#groups > .card')].find(x => /Developments/.test((x.querySelector('h2') || {}).textContent)); return c && [c.querySelector('.n').textContent, c.classList.contains('cz-shut'), !document.querySelector('#list [data-table="dev_projects"]')]; });
        if (dev) check('errors list, ' + label + ': the developments have their own card', [words.test(dev[0]), dev[1], dev[2]], [true, shut, true]);
        const dots = await te.page.$$('#list .ovf > summary');
        await dots[0].click(); await dots[1].click({ force: true });
        check('errors list, ' + label + ': one menu open at a time; Escape shuts it', [await te.page.$$eval('.ovf[open]', e => e.length), (await te.page.keyboard.press('Escape'), await te.page.$$eval('.ovf[open]', e => e.length)), te.errors], [1, 0, []]);
        await te.ctx.close();
      }
    }

    /* the red number is what this person can fix, and the test listing is in no count (2026-12-28) */
    {
      const R = RE(), one = R.properties.find(x => x.id === 'p2'), more = (id, label, list) => Object.assign({}, one, { id, slug: id, label, core: { address: label.split(' - ')[0], unit: '1A' }, asana_gid: null, de_listing_id: null, place_id: null, match: { list, dismissed: {} } });
      R.properties = [more('a1', '5 More St - 1A', [eline('M34', 'M34', { values: { ccOn: '2026-07-31' } }), eline('M30', 'M30', { toMatt: true })]), more('t1', '1 Test St - 1A', [eline('M34', 'M34', { values: { ccOn: '2026-07-31' } })])];
      R.dev_projects.forEach(d => { d.match = { list: [], dismissed: {} }; });
      for (const [label, m, lead, red, card] of [['owner', undefined, /^2 errors in all/, '2', true], ['admin', { name: 'Ada Min', initials: 'AM', role: 'admin' }, /^1 for you, 1 for Matt$/, '1', false]]) {
        te = await open(browser, { path: '/workspace/match/', rows: R, members: m ? [m] : undefined, folded: true });
        const heads = await te.page.$$eval('#groups > .card h2', l => l.map(h => h.textContent));
        check('errors, ' + label + ': the line at the top and the red number count what they can fix; the test listing has a card of its own', [lead.test(await text(te.page, '#lead')), await te.page.$eval('.nav a[data-nav="match"]', a => a.getAttribute('data-count')), heads.some(h => /Our test listing/.test(h)), te.errors], [true, red, card, []]);
        await te.ctx.close();
      }
      // a development's house in an ops manager's own state is theirs to fix; the development's own line stays Jonathan's
      const D = R.dev_projects[0]; D.match = { list: [eline('M12', 'M12:x')], dismissed: {} }; D.house_listing_id = 'h1';
      const house = R.properties = [Object.assign(more('h1', '7 More St - 1A', [eline('M43', 'M43')]), { market: D.market, dev_project_id: D.id })];
      // a Point Person who has left has a card of their own: counted once, never against Jonathan's
      R.properties = [Object.assign({}, house[0], { match: { list: ['a', 'b', 'c'].map(k => eline('M16', 'M16:' + k, { text: 'The Point Person is Pat Sample, who has left the team.' })), dismissed: {} } })];
      te = await open(browser, { path: '/workspace/match/', rows: R, members: [{ name: 'Ops Sample', initials: 'OS', role: 'ops', market: D.market, markets: [D.market] }], folded: true });
      check('errors, an ops manager: a house whose Point Person left never turns the developments card\'s count negative', [await text(te.page, '#lead'), await te.page.evaluate(() => [...document.querySelectorAll('#groups > .card')].find(x => /Developments/.test((x.querySelector('h2') || {}).textContent)).querySelector('.n').textContent)], ['3 for you, 1 for Jonathan', '1, for Jonathan']);
      await te.ctx.close();
      R.properties = house;
      for (const [mine, lead, words, shut] of [[D.market, '1 for you, 1 for Jonathan', '1 for you, 1 for Jonathan', false], [D.market === 'NYC' ? 'NJ' : 'NYC', 'None for you, 2 for Jonathan', '2, for Jonathan', true]]) {
        te = await open(browser, { path: '/workspace/match/', rows: R, members: [{ name: 'Ops Sample', initials: 'OS', role: 'ops', market: mine, markets: [mine] }], folded: true });
        const card = await te.page.evaluate(() => { const c = [...document.querySelectorAll('#groups > .card')].find(x => /Developments/.test((x.querySelector('h2') || {}).textContent)); return c && [c.querySelector('.n').textContent, c.classList.contains('cz-shut')]; });
        check('errors, an ops manager of ' + (shut ? 'another' : 'the same') + ' state: the developments card says whose its lines are', [await text(te.page, '#lead'), card, te.errors], [lead, [words, shut], []]);
        await te.ctx.close();
      }
    }

    /* a phone's More: Not ours asks once more in the same place; closed, the keyboard is back on its button; a line drawn again while it is open lets the page go */
    te = await open(browser, { path: '/workspace/match/', rows: handRows(), viewport: { width: 390, height: 812 } });
    {
      const m = '.mline[data-key="M2:de:9201"] ', held = () => te.page.evaluate(() => [document.querySelectorAll('.ovf[open]').length, document.querySelectorAll('[inert]').length > 0]);
      await te.page.$eval(m + '.ovf', d => { for (let e = d.parentElement.closest('details'); e; e = e.parentElement.closest('details')) e.open = true; });
      await te.page.click(m + '.ovf > summary'); await te.page.waitForTimeout(600);
      await te.page.click(m + '[data-aside]');
      check('errors, phone: Not ours asks once more, with More still up', [await held(), await text(te.page, m + '[data-aside]')], [[1, true], 'Sure? Click again']);
      await te.page.click(m + '.sh-x');
      check('errors, phone: More closed, the keyboard is back on its button and the page is let go', [await held(), await te.page.evaluate(() => document.activeElement.matches('.ovf > summary'))], [[0, false], true]);
      await te.page.click(m + '.ovf > summary'); await te.page.waitForTimeout(600);
      await te.page.selectOption('#mktPick', { index: 0 }); await te.page.evaluate(() => document.querySelector('#mktPick').dispatchEvent(new Event('change', { bubbles: true }))); await te.page.waitForTimeout(200);
      check('errors, phone: the list drawn again under an open More lets the page go', [await held(), te.errors], [[0, false], []]);
    }
    await te.ctx.close();

    /* phone, 375 px: no sideways scroll, the key under the cards and still inside the screen when opened */
    te = await open(browser, { path: '/workspace/match/', rows: RE(), viewport: { width: 375, height: 812 }, folded: true });
    check('errors, phone 375 px: no sideways scroll, the key folded under the cards', [await te.page.evaluate(() => document.documentElement.scrollWidth <= 376), await te.page.$eval('#key', c => c.classList.contains('cz-shut'))], [true, true]);
    await te.page.click('#key .cz-btn');
    check('errors, phone 375 px: opened, the key stays inside the screen', await te.page.evaluate(() => [document.documentElement.scrollWidth <= 376, [...document.querySelectorAll('#key *')].filter(e => e.getBoundingClientRect().right > 376.5).length]), [true, 0]);
    await te.ctx.close();
  }
  }

  /* ---------- round 2 (11b): the job page's header menu, Open folder, Stages and dates; Resell's warn line, order and loader ---------- */
  if (part(9)) {
  {
    const dayAt = n => { const d = new Date(NOW); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + n); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
    const RJ = (folderUrl) => {
      const R = rowsFor(), P = id => R.properties.find(x => x.id === id);
      P('p1').core.agentIds = ['elyse-gutman']; P('p1').scan.folderUrl = folderUrl === undefined ? 'https://drive.google.com/drive/folders/F1' : folderUrl;
      P('p1').match.list.push({ code: 'M34', key: 'M34', text: 'The contract closing has passed.', values: { ccOn: dayAt(-10) }, fixAt: 'Asana', who: [], since: dayAt(-9) });
      Object.assign(P('p2'), { status_since: dayAt(-30), milestones: { acceptedOfferOn: { on: dayAt(-1) }, boardInterviewOn: { on: dayAt(3), planned: true } } });   // its offer is newer than the day it came on, so the board days are this deal's
      return R;
    };
    const P1 = '/workspace/job/?listing=100-example-st-residence-4a', P2 = '/workspace/job/?listing=20-sample-ave-7b';
    const AGENT = { name: 'Elyse B. Gutman', initials: 'EG', role: 'team', market: 'NYC' };
    let tj = await open(browser, { rows: RJ(), path: P1 });
    check('job menu, owner: a link already made (Relink) sits in the More menu, not in the row; the menu starts closed', [await tj.page.$$eval('#moreMenu .more-pop #link', e => e.length), await tj.page.$$eval('.links #link', e => e.length), await tj.page.$eval('#moreMenu', d => d.open), await text(tj.page, '#moreMenu > summary')], [1, 0, false, 'More']);
    await tj.page.click('#moreMenu > summary');
    check('job menu: the summary opens it and its buttons are shown', [await tj.page.$eval('#moreMenu', d => d.open), await visible(tj.page, '#moreMenu #link')], [true, true]);
    await tj.page.click('h1');
    check('job menu: a click outside closes it', await tj.page.$eval('#moreMenu', d => d.open), false);
    check('job: Open folder stays a button in the row for an editor', [await tj.page.$$eval('#open', e => e.length), await tj.page.$$eval('#openFolder, #noFolder', e => e.length)], [1, 0]);
    check('job: the line under the size says a contract closing that has passed is late; the Asana card lists no dates', [/^The closing was due .* Did it close\?/.test(await text(tj.page, '#nowLine')), await visible(tj.page, '#nowLine'), await tj.page.$$eval('#asanaCard .dmk', e => e.length)], [true, true, 0]);
    check('job menu: no page errors', tj.errors, []);
    await tj.ctx.close();
    tj = await open(browser, { rows: RJ(), path: P2 });
    check('job menu: a link still to be made (Link Google Drive) stays in the row, and the stages card says Next for a date ahead', [await tj.page.$$eval('.links #link', e => e.length), await tj.page.$$eval('#moreMenu #link', e => e.length), /^Next: /.test(await text(tj.page, '#nextTile')), await tj.page.$eval('#nextTile', e => e.classList.contains('late'))], [1, 0, true, false]);
    await tj.ctx.close();
    /* Open folder by role: an agent gets a plain link (or "No folder yet"), the shared sign-in neither */
    tj = await open(browser, { rows: RJ(), path: P1, members: [AGENT] });
    check('job, agent: a plain link to the Drive folder, no Open folder button, no no-folder words', [await tj.page.$$eval('#open', e => e.length), await tj.page.$eval('a#openFolder', a => [a.getAttribute('href'), a.tagName]).catch(() => null), await tj.page.$$eval('#noFolder', e => e.length)], [0, ['https://drive.google.com/drive/folders/F1', 'A'], 0]);
    await tj.ctx.close();
    tj = await open(browser, { rows: RJ('https://example.com/not-drive'), path: P1, members: [AGENT] });
    check('job, agent: a folder link that is not on Drive is never a link; the page says "No folder yet"', [await tj.page.$$eval('#openFolder', e => e.length), await text(tj.page, '#noFolder')], [0, 'No folder yet']);
    await tj.ctx.close();
    tj = await open(browser, { rows: RJ(), path: P1, members: [{ name: 'GVC Team', initials: 'GT', role: 'shared' }] });
    check('job, shared sign-in: neither Open folder, the link, nor the no-folder words', [await tj.page.$$eval('#open, #openFolder, #noFolder', e => e.length), await visible(tj.page, 'h1')], [0, true]);
    await tj.ctx.close();

    /* Resell */
    const names = pg => pg.$$eval('#rows tr .nm a', els => els.map(a => a.textContent.trim()));
    const warns = pg => pg.$$eval('#rows tr', trs => trs.filter(tr => tr.querySelector('.nm-w')).map(tr => [tr.querySelector('.nm a').textContent.trim(), tr.querySelector('.nm-w').textContent.trim()]));
    let tr = await open(browser, { path: '/workspace/jobs/' });
    check('Resell: no column chosen sorts by stage in the order a deal moves (Prep, Active, In contract), pitches last, then by name; the footer says so', [await names(tr.page), await text(tr.page, '#sortedBy')],
      [['<img src=x onerror="window.__xss=1">', '12 Sample Lane', '20 Sample Ave 7B', '100 Example St 4A', '90 Pitch St 11B'], 'Sorted by stage']);
    const wn = await warns(tr.page);
    check('Resell, owner: a warn line under a job with a missing or broken link, saying which', [wn.map(x => x[0]).sort(), (wn.find(x => x[0] === '20 Sample Ave 7B') || [0, ''])[1].includes('Drive: No folder linked'), (wn.find(x => x[0] === '12 Sample Lane') || [0, ''])[1].includes('Drive:')],
      [['12 Sample Lane', '20 Sample Ave 7B', '<img src=x onerror="window.__xss=1">'].sort(), true, true]);
    check('Resell, owner: none on a job with every link fine, none on a pitch', [wn.some(x => x[0] === '100 Example St 4A'), wn.some(x => x[0] === '90 Pitch St 11B')], [false, false]);
    await tr.page.click('thead th button[data-sort="price"]');
    check('Resell: choosing a column still sorts by it, and the footer follows', [await text(tr.page, '#sortedBy'), (await names(tr.page))[0]], ['Sorted by price', '100 Example St 4A']);
    check('Resell: no page errors', tr.errors, []);
    await tr.ctx.close();
    for (const [role, mk] of [['admin', null], ['ops', 'NYC'], ['marketing', null]]) {
      tr = await open(browser, { path: '/workspace/jobs/', members: [{ name: 'Someone', initials: 'SO', role, market: mk }] });
      check('Resell, ' + role + ': no warn line and no ticks (the owner alone sees what is missing)', [(await names(tr.page)).length > 0, await tr.page.$$eval('#rows .nm-w, #rows .sb, #rows .pj-sync', e => e.length)], [true, 0]);
      await tr.ctx.close();
    }
    tr = await open(browser, { path: '/workspace/jobs/', early: true, slow: 'properties' });
    await tr.page.waitForSelector('#rowsWait .skel', { timeout: 8000 });
    check('Resell loader: the board is shown with a skeleton in the table and no real row yet', [await visible(tr.page, '#board'), await tr.page.$$eval('#rows td#rowsWait', e => e.length), await tr.page.$$eval('#rows .nm a', e => e.length)], [true, 1, 0]);
    await tr.page.waitForSelector('#rows .nm a', { timeout: 10000 });
    check('Resell loader: the rows replace it', [await tr.page.$$eval('#rowsWait', e => e.length), await tr.page.$$eval('#rows .skel', e => e.length)], [0, 0]);
    await tr.ctx.close();
  }
  }

  /* ---------- stage 11b: the rebuilt Overview: groups, the one key date, Coming up ---------- */
  if (part(10)) {
  {
    // local days, as the page counts them
    const dayAt = n => { const d = new Date(NOW); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + n); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
    const fmt = (page, d) => page.evaluate(x => GVC_WS.fmtDay(x), d);
    // a card's line has the weekday, and the year when it is another one
    const fmtUp = (page, d) => page.evaluate(x => GVC_WS.fmtWeekday(x) + (x.slice(0, 4) === GVC_WS.today(new Date()).slice(0, 4) ? '' : ' ' + x.slice(0, 4)), d);
    const KATIE = { name: 'Katie Cook', initials: 'KC', role: 'team', market: 'NYC' };
    // the usual rows with dates: p1 closing late, p5 closing late (Live, no folder), p2 a date in 3 days (no folder), p3 live since 20 days ago (folder moved),
    // p4 a listing date in 20 days (past Coming up's two weeks), 619 Example Ave's next step in 12 days
    const RK = over => {
      const R = rowsFor(over), P = id => R.properties.find(x => x.id === id);
      P('p1').match.list.push({ code: 'M34', key: 'M34', text: 'The contract closing has passed.', values: { ccOn: dayAt(-10) }, fixAt: 'Asana', who: [], since: dayAt(-9) });
      Object.assign(P('p2'), { status_since: dayAt(-30), milestones: { acceptedOfferOn: { on: dayAt(-1) }, boardInterviewOn: { on: dayAt(3), planned: true } } });   // its offer is newer than the day it came on, so the board days are this deal's
      P('p3').milestones = { listedOn: { on: dayAt(-20), planned: false } };
      P('p4').milestones = { listedOn: { on: dayAt(20), planned: true } };
      R.properties.push({ id: 'p5', slug: '55-other-st', label: 'o', kind: 'sale', market: 'NYC', stage: 'Live', stage_source: 'Asana', version: 1, core: { address: '55 Other St', agentIds: ['elyse-gutman'] },
        de_listing_id: '9005', folder_state: 'unlinked', status_since: dayAt(-30), milestones: { acceptedOfferOn: { on: dayAt(-1) }, boardApprovedOn: { on: dayAt(6), planned: true } },
        match: { list: [{ code: 'M34', key: 'M34', text: 'The contract closing has passed.', values: { ccOn: dayAt(-3) }, fixAt: 'Asana', who: [], since: dayAt(-2) }], dismissed: {} } });
      return R;
    };
    const groupNames = (page, g) => page.$eval('#jobs h3.ov-g[data-g="' + g + '"] + .pipe', e => [...e.querySelectorAll('.pj-n b')].map(b => b.textContent.trim())).catch(() => null);
    const keyOf = (page, name) => page.$$eval('#jobs .pj', (els, n) => { const e = els.find(x => x.querySelector('.pj-n b').textContent.trim() === n); const d = e && e.querySelector('.pj-d'); if (!d) return null;
      const own = el => [...el.childNodes].filter(c => c.nodeType === 3).map(c => c.textContent).join('').trim(), w = e.querySelector('.pj-w');
      return { cls: d.className, text: own(d), warn: w ? own(w) : '', errs: e.querySelector('.pj-e') ? e.querySelector('.pj-e').textContent.trim() : '' }; }, name);
    const upLines = (page, sel) => page.$$eval(sel || '#up .ln', els => els.map(e => [e.querySelector('b').textContent.trim(), e.querySelector('.ln-b').textContent.trim(), !!e.querySelector('.ln-b.late')]));

    /* the owner: the groups and their order, then each kind of key date */
    let tk = await open(browser, { rows: RK() });
    check('overview 11b: no page errors', tk.errors, []);
    check('overview groups: Prep, Active, In a deal, Developments, Pitches, in that order, each heading with its count', await tk.page.$$eval('#jobs h3.ov-g', els => els.map(e => [e.dataset.g, e.textContent.replace(/\s+/g, ' ').trim()])),
      [['prep', 'Prep 1'], ['live', 'Active 3'], ['contract', 'In a deal 1'], ['dev', 'Developments 1'], ['pitch', 'Pitches 1']]);
    check('overview groups: an owner has no "Your deals" group, and every job sits in exactly one group', [(await ovGroups(tk.page)).some(g => g[0] === 'own'), (await ovNames(tk.page)).length], [false, 7]);
    check('overview groups: inside Live, late first, then the soonest date, then the one with nothing coming (by name)', await groupNames(tk.page, 'live'), ['55 Other St', '20 Sample Ave 7B', '12 Sample Lane']);
    const k1 = await keyOf(tk.page, '100 Example St 4A');
    check('key date, late: a closing that has passed says when it was due, quietly (Needs you has it in red)', [k1.cls, k1.text], ['pj-d soft', 'Closing was due ' + await fmt(tk.page, dayAt(-10))]);
    const k2 = await keyOf(tk.page, '20 Sample Ave 7B');
    check('key date, soon: the next date ahead, in its planned wording', [k2.cls, k2.text], ['pj-d soon', 'Board interview ' + await fmt(tk.page, dayAt(3))]);
    const k3 = await keyOf(tk.page, '12 Sample Lane');
    check('key date, soft: nothing to act on says how long it has been active, in full', [k3.cls, k3.text], ['pj-d soft', 'Active since ' + await fmt(tk.page, dayAt(-20))]);
    const k4 = await keyOf(tk.page, '90 Pitch St 11B');
    check('key date: a pitch nobody has touched says for how long, with the day it was pitched behind it', [k4.cls, /^No change in \d+ days$/.test(k4.text), (await tk.page.$eval('.pj-q', e => e.title)).includes('Pitched ' + await fmt(tk.page, '2026-08-04'))], ['pj-d soft pj-q', true, true]);
    const k5 = await keyOf(tk.page, '619 Example Ave');
    check('key date, next: a development shows its next step', [k5.cls, k5.text.startsWith('Next: Permits')], ['pj-d soon', true]);
    const k6 = await keyOf(tk.page, '<img src=x onerror="window.__xss=1">');
    check('key date: a date past two weeks still shows on the row, in the quiet colour (the card leaves it out)', [k6.cls, k6.text], ['pj-d soft', 'Listing ' + await fmt(tk.page, dayAt(20))]);
    check('warn words, owner: No folder, Folder moved, none when the links are fine; the error count is on the row', [k2.warn, k3.warn, k1.warn, k1.errs], ['No folder', 'Folder moved', '', '4 to fix']);
    check('overview: a row is one line: thumb, name, date, meta, faces, errors, and no track, per-row date list, ticks, or construction bar', await tk.page.$$eval('#jobs .pj', els => [els.every(e => e.querySelector('.pic') && e.querySelector('.pj-n b') && e.querySelector('.pj-d') && e.querySelector('.pj-m')),
      els.filter(e => e.querySelector('.track, .dates, .dmk, .pj-sync, .cons, .prog')).length, document.querySelectorAll('.own-end').length]), [true, 0, 0]);
    /* the owner's cards: what is late in Needs you, oldest first and red; every date in the next two weeks beside it */
    const up = await upLines(tk.page);
    check('Needs you, owner: the late closings, oldest first and red; the listing named there is not counted again below', [await upLines(tk.page, '#need .ln'), await text(tk.page, '#mmTotal')],
      [[['100 Example St 4A', 'Closing was due ' + await fmt(tk.page, dayAt(-10)), true], ['55 Other St', 'Closing was due ' + await fmt(tk.page, dayAt(-3)), true]], '1 more development to fix']);
    check('Next two weeks, owner: soonest first, each with its day, none red (a date three weeks out is left out)', [up.slice(0, 2), up.slice(2).map(x => [x[0], x[1].startsWith('Permits / zoning, '), x[2]])],
      [[['20 Sample Ave 7B', 'Board interview ' + await fmtUp(tk.page, dayAt(3)), false], ['55 Other St', 'Board approval ' + await fmtUp(tk.page, dayAt(6)), false]], [['619 Example Ave', true, false]]]);
    check('the cards: Needs you, Next two weeks, then the last days when something changed; the listings under them', [await tk.page.$$eval('#cards > .card', els => els.map(e => e.id)), await tk.page.$eval('#cards', e => { let n = e.nextElementSibling; while (n && n.hidden) n = n.nextElementSibling; return n && n.getAttribute('aria-labelledby'); }), await tk.page.$$eval('#cards h2, #pipe-h', els => els.map(e => getComputedStyle(e).fontSize)).then(x => [...new Set(x)])], [['needCard', 'upCard', 'since'], 'pipe-h', ['18px']]);
    check('the cards, owner: a line opens its job; no team dates under an owner\'s list', [await tk.page.$eval('#need .ln', a => a.getAttribute('href')), await tk.page.$$eval('#teamDates details', e => e.length)],
      ['job/?listing=100-example-st-residence-4a', 0]);
    check('Coming up, owner: no read of coming calendar events (only an agent\'s Overview asks)', tk.urls.filter(u => /calendar_events/.test(u) && !/kind=eq\.listing_showing/.test(u)).length, 0);
    check('Overview: search with nothing found says so, and no group headings', [(await (async () => { await tk.page.fill('#wsSearch', 'zzzzz'); return text(tk.page, '#jobs'); })()).includes('No listings here'), (await ovGroups(tk.page)).length], [true, 0]);
    check('Overview: "Show everything" there brings the whole list back and empties the search', [await (async () => { await tk.page.click('#jobs [data-clear]'); return tk.page.inputValue('#wsSearch'); })(), (await ovNames(tk.page)).length > 1], ['', true]);
    /* Back from a listing: the search and the chip are as they were left */
    await tk.page.click('[data-f="live"]'); await tk.page.fill('#wsSearch', '20 sample');
    { const was = await ovNames(tk.page); await tk.page.goto(BASE + '/workspace/guide/', { waitUntil: 'networkidle' }); await tk.page.goBack({ waitUntil: 'networkidle' }); await tk.page.waitForSelector('#jobs .pj');
      check('Overview: Back brings the list back as it was left (the search and the chip)', [was.length > 0, await ovNames(tk.page), await tk.page.inputValue('#wsSearch'), await tk.page.$eval('[data-f="live"]', e => e.getAttribute('aria-pressed'))], [true, was, '20 sample', 'true']); }
    await tk.ctx.close();

    /* the chips above the list: one group at a time, the pressed one says how many */
    tk = await open(browser, { rows: RK() });
    const pick = async k => { await tk.page.click('[data-f="' + k + '"]'); return [await tk.page.$eval('#chips [aria-pressed="true"]', e => e.textContent), await tk.page.$$eval('#jobs h3.ov-g', e => e.length), (await ovNames(tk.page)).length]; };
    check('chips, owner: All first, each group and Archived; no "Only mine" for someone not on the roster', await chipOf(tk.page), ['All 7', 'Prep', 'Active', 'In a deal', 'Developments', 'Pitches', 'Archived']);
    check('chips: the stage is said on the row only where the heading does not say it', await tk.page.$$eval('#jobs .pj', els => els.filter(e => e.querySelector('.chip')).map(e => e.querySelector('.pj-n b').textContent + ': ' + e.querySelector('.chip').textContent)), ['100 Example St 4A: In contract', await tk.page.$eval('#jobs .pj[href*="619"]', e => '619 Example Ave: ' + e.querySelector('.chip').textContent)]);
    check('the rows: the date words end on one line down the list, whatever photos and errors a row has', await tk.page.$$eval('#jobs .pj-d', els => new Set(els.map(e => Math.round(e.getBoundingClientRect().right))).size), 1);
    check('chips: one group, its count, no heading', [await pick('live'), await pick('contract'), await pick('dev')], [['Active 3', 0, 3], ['In a deal 1', 0, 1], ['Developments 1', 0, 1]]);
    check('chips: the keyboard stays on the one pressed, and the cards are not cut', [await tk.page.evaluate(() => document.activeElement.dataset.f), (await upLines(tk.page)).length, (await upLines(tk.page, '#need .ln')).length], ['dev', 3, 2]);
    check('chips: All again', await pick('all'), ['All 7', 5, 7]);
    await tk.ctx.close();
    /* more late than fits: four lines, the showings waiting always among them */
    { const RL = RK({ calendar_events: [{ event_key: 'k1', kind: 'listing_showing', starts_at: iso(NOW - 2 * 864e5), ends_at: null, cancelled: false, market: 'NYC', property_id: 'p1', agent_ids: [], notes_feedback: [] }] });
      for (let i = 1; i <= 4; i++) RL.properties.push({ id: 'z' + i, slug: i + '-late-st', label: 'z', kind: 'sale', market: 'NYC', stage: 'Live', stage_source: 'Asana', version: 1, core: { address: i + ' Late St' }, de_listing_id: '97' + i, folder_state: 'linked', drive_folder: 'z' + i, match: { list: [{ code: 'M34', key: 'M34', text: 'x', values: { ccOn: dayAt(-i) }, fixAt: 'Asana', who: [], since: dayAt(-1) }], dismissed: {} } });
      tk = await open(browser, { rows: RL }); await tk.page.waitForSelector('#fbWait');
      const on = () => tk.page.$$eval('#need .ln', els => els.filter(e => e.getClientRects().length).map(e => e.querySelector('b').textContent));
      const shut = await on(), more = await text(tk.page, '#need button.ov-more');
      await tk.page.click('#need button.ov-more');
      check('Needs you: three late and the showings waiting, "3 more" opens the rest in place', [shut.length, shut[3], more, (await on()).length, await visible(tk.page, '#need button.ov-more')], [4, '100 Example St 4A', 'Show 3 more', 7, false]);
      await tk.ctx.close(); }

    /* a development with an overdue step: one line, never among the red ones */
    const RO = RK(); RO.dev_projects[0].next_milestone.dueOn = dayAt(-5);
    tk = await open(browser, { rows: RO });
    const kd = await keyOf(tk.page, '619 Example Ave');
    check('a development with an overdue step: its row says when it was due, quietly; one line in Next two weeks, none in Needs you', [kd.cls, kd.text, await tk.page.$$eval('#devLate a.ln', els => els.map(a => [a.querySelector('b').textContent, a.querySelector('.ln-b').textContent, a.getAttribute('href')])), (await upLines(tk.page)).concat(await upLines(tk.page, '#need .ln')).filter(x => x[0] === '619 Example Ave').length],
      ['pj-d soft', 'Permits / zoning was due ' + await fmt(tk.page, dayAt(-5)), [['619 Example Ave', 'Late step: Permits / zoning', 'job/?dev=619-example-ave']], 0]);
    await tk.ctx.close();

    /* nothing dated: the empty line */
    tk = await open(browser, { rows: rowsFor({ dev_projects: [] }) });
    check('Next two weeks, nothing dated: says so', [await text(tk.page, '#up'), await tk.page.$$eval('#up .ln', e => e.length)], ['No listing dates or showings.', 0]);
    await tk.ctx.close();

    /* more than 4 lines: the rest sit behind a button */
    const RF = RK();
    for (let i = 1; i <= 9; i++) RF.properties.push({ id: 'n' + i, slug: i + '-many-st', label: 'm', kind: 'sale', market: 'NYC', stage: 'In contract', stage_source: 'Asana', version: 1, core: { address: i + ' Many St' }, de_listing_id: '98' + i, folder_state: 'linked', drive_folder: 'm' + i, milestones: { boardInterviewOn: { on: dayAt(i), planned: true } } });
    tk = await open(browser, { rows: RF });
    const nAll = await tk.page.$$eval('#up .ln', e => e.length), vis = () => tk.page.$$eval('#up .ln', els => els.filter(e => e.offsetParent !== null).length);
    check('Next two weeks: more than 4 lines fold behind a button that says how many more', [nAll > 4, await vis(), await text(tk.page, '#up .ov-more')], [true, 4, 'Show ' + (nAll - 4) + ' more']);
    await tk.page.click('#up .ov-more');
    check('Next two weeks: the button opens them in place and goes, the keyboard on the first one opened', [await vis(), await visible(tk.page, '#up .ov-more'), await tk.page.evaluate(() => document.activeElement === document.querySelectorAll('#up .ln')[4])], [nAll, false, true]);
    await tk.page.fill('#wsSearch', 'many');
    check('Next two weeks: it stays open across a redraw, and the search does not cut it', await vis(), nAll);
    await tk.ctx.close();

    /* an agent: Your deals first and not repeated; only their own warn words and error counts; Coming up is theirs, the team's behind a fold, their showings from the Calendar */
    const RA = RK({ calendar_events: [{ id: 'ev1', kind: 'open_house', starts_at: new Date(dayAt(2) + 'T15:00:00').toISOString(), property_id: 'p2', agent_ids: ['katie-cook'] }] });
    RA.properties.find(x => x.id === 'p2').core.agentIds = ['katie-cook'];
    tk = await open(browser, { rows: RA, members: [KATIE] });
    check('agent: no page errors', tk.errors, []);
    check('agent groups: Your deals first, then the state\'s deals by stage; an owner\'s Prep and other states\' listings are not theirs to see', await ovGroups(tk.page), [['own', '1'], ['live', '1'], ['contract', '1'], ['pitch', '1']]);   // no development: another state's is not theirs (D155)
    check('agent groups: their own deal is in Your deals and nowhere below, and every job is listed once', [await groupNames(tk.page, 'own'), await groupNames(tk.page, 'live'), (await ovNames(tk.page)).slice().sort()],
      [['20 Sample Ave 7B'], ['55 Other St'], ['100 Example St 4A', '20 Sample Ave 7B', '55 Other St', '90 Pitch St 11B']]);
    const a2 = await keyOf(tk.page, '20 Sample Ave 7B'), a5 = await keyOf(tk.page, '55 Other St'), a1 = await keyOf(tk.page, '100 Example St 4A');
    check('warn words, agent: none on any job, their own included (the warn words are Errors lines)', [a2.warn, a5.warn, a1.warn], ['', '', '']);
    check('error counts, agent: none on a job that is not theirs (the owner sees 4 on 100 Example St)', [a1.errs, a2.errs, await tk.page.$$eval('#jobs .pj-e', e => e.length)], ['', '', 0]);
    check('the cards, agent: their own showing from the Calendar and their own date; no red line for another agent\'s late closing', [(await upLines(tk.page)).map(x => x[0]), (await text(tk.page, '#up .ln')).includes('Open house'), await text(tk.page, '#need')], [['20 Sample Ave 7B', '20 Sample Ave 7B'], true, 'No closing or exclusive is late, and no showing feedback to give.']);
    check('agent: the rest of the team\'s dates are one closed line under the list, late ones first', [await text(tk.page, '#teamDates summary'), await tk.page.$eval('#teamDates details', d => d.open), (await upLines(tk.page, '#teamDates .ln')).map(x => x[0] + '|' + x[2])],
      ['The rest of the team\'s dates 3', false, ['100 Example St 4A|true', '55 Other St|true', '55 Other St|false']]);
    const calUrls = tk.urls.filter(u => /calendar_events/.test(u) && !/kind=eq\.listing_showing/.test(u));   // the past showings that need feedback are section 13's
    check('Overview, agent: exactly one calendar_events read, their own events only, the next two weeks, showings and open houses', [calUrls.length, /agent_ids=cs\.\{katie-cook\}/.test(calUrls[0] || ''), /kind=in\.\(listing_showing,buyer_showing,open_house\)/.test(calUrls[0] || ''), /limit=30/.test(calUrls[0] || ''), /starts_at=gte\./.test(calUrls[0] || '') && /starts_at=lt\./.test(calUrls[0] || '')], [1, true, true, true, true]);
    await tk.ctx.close();
    { // a device on Denver time reads the showing on New York's clock, as the Calendar does; one with no time says only its day
      const NYT = (d, h) => { const z = new Date(d + 'T' + String(h).padStart(2, '0') + ':30:00Z'), off = 24 + h - +new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: '2-digit', hourCycle: 'h23' }).format(z); return new Date(+z + (off % 24) * 36e5).toISOString(); };
      const NYD = n => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date(+NOW + n * 864e5));
      const RD = Object.assign({}, RA, { calendar_events: [{ id: 'ev1', kind: 'open_house', starts_at: NYT(dayAt(2), 17), all_day: false, market: 'NYC', property_id: 'p2', agent_ids: ['katie-cook'] },
        { id: 'ev2', kind: 'listing_showing', starts_at: NYT(dayAt(3), 12), all_day: true, market: 'NYC', property_id: 'p2', agent_ids: ['katie-cook'] },
        { id: 'ev3', kind: 'open_house', starts_at: NYT(NYD(-1), 9), all_day: false, market: 'NYC', property_id: 'p2', agent_ids: ['katie-cook'] }, { id: 'ev4', kind: 'buyer_showing', starts_at: NYT(NYD(0), 0), all_day: true, market: 'NYC', property_id: 'p2', agent_ids: ['katie-cook'] },
        { id: 'ev5', kind: 'buyer_showing', starts_at: NYT(NYD(14), 20), all_day: false, market: 'NYC', property_id: 'p2', agent_ids: ['katie-cook'] }, { id: 'ev6', kind: 'buyer_showing', starts_at: NYT(NYD(15), 8), all_day: false, market: 'NYC', property_id: 'p2', agent_ids: ['katie-cook'] }] });
      tk = await open(browser, { rows: RD, members: [KATIE], timezone: 'America/Denver' });
      const at = (await upLines(tk.page)).map(x => x[1]).filter(x => /Open house|Showing/.test(x));
      check('Next two weeks, on a Denver device: a showing at its New York time, and an all-day one with no time', [at.length, /, 5:30 PM ET$/.test(at[0] || ''), /\d:\d\d|ET/.test(at[1] || 'none: 1:00'), tk.errors], [2, true, false, []]);
      const cu = decodeURIComponent(tk.urls.filter(u => /calendar_events/.test(u) && /agent_ids=cs/.test(u))[0] || ''), all = (await tk.page.$$eval('#up .ln-b', els => els.map(x => x.textContent)));
      check('and an all-day one today is there, saying today; yesterday\'s is not; the read starts early enough to have it', [all.filter(x => /^Buyer showing today$/.test(x.trim())).length, all.filter(x => /9:30/.test(x)).length, Date.parse((/starts_at=gte\.([^&]+)/.exec(cu) || [])[1]) <= Date.parse(NYT(NYD(0), 0)) - 18e5], [1, 0, true]);
      check('the two weeks end with the fourteenth day, its evening in them, the morning after not', [all.filter(x => /, 8:30 PM ET$/.test(x)).length, all.filter(x => /, 8:30 AM ET$/.test(x)).length, Date.parse((/starts_at=lt\.([^&]+)/.exec(cu) || [])[1]) > Date.parse(NYT(NYD(14), 23))], [1, 0, true]);
      await tk.ctx.close();
      // 12:30 AM in New York is still the evening before in Denver: the day at the top is New York's, and so is what the page calls late
      for (const [iso, says] of [['2026-12-16T04:30:00Z', 'Tuesday, December 15'], ['2026-12-16T05:30:00Z', 'Wednesday, December 16']]) {
        tk = await open(browser, { rows: RA, members: [KATIE], timezone: 'America/Denver', init: ['(() => { const R = Date, at = Date.parse("' + iso + '"); window.Date = class extends R { constructor(...a) { super(...(a.length ? a : [at])); } static now() { return at; } }; })()'] });
        check('the day at the top of the Overview is New York\'s, on a Denver device at ' + iso, [await text(tk.page, '#today'), tk.errors], [says, []]);
        await tk.ctx.close();
      }
    }
    tk = await open(browser, { rows: RA, members: [KATIE], missing: ['calendar_events'] });
    check('Coming up, agent: the showings could not be read: a link to the Calendar, never a silent gap', [await tk.page.$$eval('#up > a.ln[href="calendar/"]', e => e.length), (await text(tk.page, '#up > a.ln[href="calendar/"]')).includes('Open the Calendar'), tk.errors], [1, true, []]);
    await tk.ctx.close();
    tk = await open(browser, { rows: rowsFor({ dev_projects: [] }), members: [KATIE] });
    check('Next two weeks, agent with nothing of their own dated: the empty line', await text(tk.page, '#up'), 'No listing dates or showings.');
    await tk.ctx.close();
    tk = await open(browser, { rows: RK(), members: [{ name: 'GVC Team', initials: 'GT', role: 'shared' }] });
    check('shared sign-in: Next two weeks shows, with no calendar_events read and no Tasks', [await visible(tk.page, '#upCard'), tk.reads.filter(x => x === 'GET calendar_events').length, await visible(tk.page, '#tasks'), await visible(tk.page, '#waitBox')], [true, 0, false, false]);
    await tk.ctx.close();
    /* two developments late, for someone without the New Dev page: the list stays open while the board redraws */
    const RD = RK(); RD.dev_projects[0].next_milestone.dueOn = dayAt(-5); RD.dev_projects.push(Object.assign({}, RD.dev_projects[0], { id: 'd2', slug: '620-example-ave', label: '620 Example Ave' }));
    tk = await open(browser, { rows: RD, members: [{ name: 'GVC Team', initials: 'GT', role: 'shared' }] });
    await tk.page.click('#devLate summary'); await tk.page.fill('#wsSearch', 'example'); await tk.page.waitForTimeout(400);
    check('two late developments: the list a person opened stays open when the board redraws', await tk.page.$eval('#devLate details', e => [e.open, e.querySelectorAll('li').length]), [true, 2]);
    await tk.ctx.close();

    /* the skeleton: the board's place and its rows' shape while the first read runs */
    tk = await open(browser, { rows: RK(), early: true, slow: 'properties' });
    await tk.page.waitForSelector('#jobs .skel', { timeout: 8000 });
    check('skeleton: the board is in place with row-shaped placeholders, marked busy, and no real rows yet; Coming up has its own', [await visible(tk.page, '#board'), await tk.page.$eval('#jobs', e => e.getAttribute('aria-busy')), await tk.page.$$eval('#jobs a.pj', e => e.length), await tk.page.$$eval('#jobs .skel-job', e => e.length) > 0, await tk.page.$$eval('#up .skel', e => e.length)], [true, 'true', 0, true, 1]);
    await tk.page.waitForSelector('#jobs a.pj', { timeout: 10000 });
    check('skeleton: the rows replace it, and the busy mark goes', [await tk.page.$$eval('#jobs .skel', e => e.length), await tk.page.$eval('#jobs', e => e.getAttribute('aria-busy')), await tk.page.$$eval('#up .skel', e => e.length)], [0, null, 0]);
    await tk.ctx.close();

    /* a phone, 375 px: no sideways scroll, the cards above the listings, everything tall enough to tap */
    tk = await open(browser, { rows: RK(), viewport: { width: 375, height: 844 } });
    const ph = await tk.page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, up: document.getElementById('upCard').getBoundingClientRect().top, jobs: document.querySelector('section[aria-labelledby="pipe-h"]').getBoundingClientRect().top,
      lines: ['#need .nt', '#up .dc'].map(q => [...document.querySelectorAll(q)].filter(e => e.offsetParent !== null).length > 0), low: [...document.querySelectorAll('.nt, .dc, #chips button, .ov-sort, .hc, .pj, .ov-more')].filter(e => e.getClientRects().length && e.getBoundingClientRect().height < 43.9).map(e => e.className + ' ' + e.getBoundingClientRect().height), meta: getComputedStyle(document.querySelector('#jobs .hc .pj-m, #jobs .hc .hc-m, #jobs .hc')).display,
      wide: [...document.querySelectorAll('#jobs .hc, #jobs .pj, .nt')].filter(e => e.getBoundingClientRect().right > 376).length }));
    check('phone, 375 px: no sideways scroll and no row wider than the screen', [ph.scroll <= 376, ph.wide], [true, 0]);
    check('phone, 375 px: the cards sit above the listings', ph.up < ph.jobs, true);
    check('phone, 375 px: the tiles, the dates and the homes show, and everything to tap is 44px high', [ph.lines, ph.low, ph.meta !== 'none'], [[true, true], [], true]);
    check('phone, 375 px: a long step name is read whole in Next two weeks, never cut with dots', await tk.page.$eval('#up .dc > span:last-child small', e => { e.textContent = 'Virtually stage the terrace pictures and the roof deck'; return [e.scrollWidth <= e.clientWidth, e.scrollHeight <= e.clientHeight + 1, e.getBoundingClientRect().height > 30, getComputedStyle(e).textOverflow]; }), [true, true, true, 'clip']);
    check('phone, 375 px: no page errors', tk.errors, []);
    const boxes = p => p.evaluate(() => [...document.querySelectorAll('main input[type=search], main #wsSearch')].filter(e => e.getClientRects().length).map(e => e.id));
    check('phone, 390 px: the owner searches from the bar, with no box in the page', [await boxes(tk.page), await tk.page.isVisible('#wsSearchBtn')], [[], true]);
    await tk.ctx.close();
    tk = await open(browser, { rows: RK(), members: [{ name: 'Katie Cook', initials: 'KC', role: 'team', market: 'NYC' }], viewport: { width: 390, height: 844 } });
    check('phone, 390 px: an agent has one search box, at the top, and the job list\'s own filter steps aside', await boxes(tk.page), ['wsFindQ']);
    await tk.page.fill('#wsFindQ', 'a'); await tk.page.waitForSelector('#wsFindRes a, #wsFindRes p');
    check('phone, 390 px: an agent\'s page does not scroll sideways, with results on show', await tk.page.evaluate(() => document.documentElement.scrollWidth <= 391), true);
    await tk.page.evaluate(() => GVC_WALK.start('overview', { role: 'team' }));
    check('phone, 390 px: an agent\'s tour opens on the search', await tk.page.$eval('.walk h3', e => e.textContent), 'Search');
    await tk.ctx.close();
  }
  }

  /* ---------- where leads come from (stage 11d, Tasks 3 and 4): the Overview's one warning, the Errors lines, the owner's table ---------- */
  if (part(11)) {
  {
    const LD = require('../assets/js/leads.js');
    const ADMIN = { name: 'Jonathan Conlon', initials: 'JC', role: 'admin' }, MKT = { name: 'Sydney', initials: 'SY', role: 'marketing' };
    const OPS = { name: 'Ayuen Gai', initials: 'AG', role: 'ops', market: 'NYC' }, AGENT = { name: 'Katie Cook', initials: 'KC', role: 'team', market: 'NYC' }, SHARED = { name: 'GVC Team', initials: 'GT', role: 'shared' };
    const readAt = iso(NOW - 2 * 3600e3), readDay = LD.nyDay(readAt);
    const ST = over => [Object.assign({ status: 'on', list_version: 3, ever_on: true, read_at: readAt, error: null }, over || {})];
    const door = (id, over) => Object.assign({ id, label: 'Casa Avenida\'s website', market: 'FL', dev_project_id: null, fub_list_url: '', paused: false, unnamed: false, last_lead_day: LD.addDays(readDay, -12), lead_days_ever: 12, usual_gap_days: 3 }, over || {});
    const UN = { id: 'un', label: 'Not named yet', market: '', dev_project_id: null, fub_list_url: '', paused: false, unnamed: true, last_lead_day: null, lead_days_ever: 0, usual_gap_days: null };
    const FULL = (id, over) => Object.assign(door(id, over), { fub_sources: ['zz-secret-source-' + id], fub_tags: ['zz-secret-tag-' + id], sort: 1 });
    const lead = over => rowsFor(Object.assign({ lead_state: ST(), lead_door_names: [door('a'), door('b', { label: 'Facebook forms for Casa Avenida', last_lead_day: LD.addDays(readDay, -1), usual_gap_days: 1 }), UN],
      lead_doors: [FULL('a'), FULL('b', { label: 'Facebook forms for Casa Avenida', last_lead_day: LD.addDays(readDay, -1), usual_gap_days: 1 }), Object.assign({ fub_sources: [], fub_tags: [], sort: 0 }, UN)],
      lead_days: [{ door_id: 'un', day: LD.addDays(readDay, -3), n: 4 }, { door_id: 'un', day: LD.addDays(readDay, -40), n: 50 }] }, over));
    const ADDRESS_WORDS = 'Paste the list\'s address from Follow Up Boss, starting https:// and without anything after a ? or #.';
    const QUIET = 'No one has come in on their own from Casa Avenida\'s website since ' + LD.fmtDay(LD.addDays(readDay, -12)) + '. Someone usually comes in about every 3 days.';
    const warnOf = async (members, rows, o) => { const x = await open(browser, Object.assign({ rows, members: [members] }, o || {})); const v = await x.page.evaluate(() => { const e = document.getElementById('leadWarn'); return e.hidden ? null : { text: e.innerText.replace(/\s+/g, ' ').trim(), btn: [...e.querySelectorAll('a.b')].map(a => a.textContent.trim() + '|' + a.getAttribute('href')) }; }); v && (v.items = await x.page.$$eval('#leadWarn li', l => l.map(e => e.textContent))); x.read = x.reads.filter(r => /lead_/.test(r)); return Object.assign(x, { v }); };

    /* the Overview */
    const OWNER = { name: 'Matt Bloomfield', initials: 'MB', role: 'owner' };
    let w = await warnOf(OWNER, lead());
    check('leads, Overview: the owner sees the one quiet place, how often someone usually comes in, and the button to the list', [w.v && w.v.text.startsWith(QUIET), w.v && w.v.text.includes('Only Matt'), w.v && w.v.btn], [true, false, ['Edit where leads come from|match/#leadDoors']]);
    check('leads, Overview: the lead reads are the state and the places only (no days), and nothing is written', [w.read.sort(), w.writes, w.errors], [['GET lead_state', 'POST lead_door_names'], [], []]);
    await w.ctx.close();
    for (const [who, name] of [[ADMIN, 'admin'], [MKT, 'marketing']]) {
      w = await warnOf(who, lead());
      check('leads, Overview: ' + name + ' sees the warning, no button, and who can change it', [w.v && w.v.text, w.v && w.v.btn], [QUIET + ' Only Matt can change where leads come from.', []]);
      await w.ctx.close();
    }
    for (const [who, name] of [[OPS, 'an ops manager'], [AGENT, 'an agent'], [SHARED, 'the shared sign-in']]) {
      w = await warnOf(who, lead());
      check('leads, Overview: ' + name + ' sees nothing and no lead table is read', [w.v, w.read, w.errors], [null, [], []]);
      await w.ctx.close();
    }
    const three = lead({ lead_door_names: [door('a'), door('b', { label: 'Facebook forms for Le Reve' }), door('c', { label: 'open-house sign-ins' }), door('p', { label: 'a paused one', paused: true }), UN] });
    w = await warnOf(ADMIN, three);
    check('leads, Overview: several quiet places: a count, the names under it, a paused one left out', [w.v.text.startsWith('3 places where leads come from have gone quiet'), w.v.items], [true, ['Casa Avenida\'s website', 'Facebook forms for Le Rêve', 'open-house sign-ins']]);
    await w.ctx.close();
    w = await warnOf(ADMIN, lead({ lead_door_names: [door('a', { last_lead_day: LD.addDays(readDay, -2) }), UN] }));
    check('leads, Overview: when all is well nothing shows', w.v, null);
    await w.ctx.close();
    const old = ST({ read_at: iso(NOW - 3 * 864e5), error: 'busy' });
    w = await warnOf(OWNER, lead({ lead_state: old }));
    check('leads, Overview: a read more than a day old: no warning, the not-available sentence, and the owner alone sees when and why', w.v.text,
      'Lead counts aren\'t available right now. Lead counts were last updated ' + LD.fmtDay(LD.nyDay(old[0].read_at)) + '. At the last try: Follow Up Boss was too busy. Edit where leads come from');
    check('leads, Overview: an old read asks for no places (nothing needs them)', w.read, ['GET lead_state']);
    await w.ctx.close();
    w = await warnOf(ADMIN, lead({ lead_state: old }));
    check('leads, Overview: a read more than a day old, an admin: the sentence only, and no line they cannot act on', w.v.text, 'Lead counts aren\'t available right now.');
    await w.ctx.close();
    w = await warnOf(OWNER, lead({ lead_state: ST({ status: 'changed' }) }));
    check('leads, Overview: the list changed after the counts were on: the sentence, then what to do', w.v.text, 'Lead counts aren\'t available right now. The list changed. Ask Claude to run the catch-up. Edit where leads come from');
    await w.ctx.close();
    w = await warnOf(OWNER, lead({ lead_state: ST({ status: 'saved' }) }));
    check('leads, Overview: saved after the counts were on', w.v.text, 'Lead counts aren\'t available right now. The catch-up is saved and waiting for its checks. Edit where leads come from');
    await w.ctx.close();
    w = await warnOf(ADMIN, lead({ lead_state: ST({ status: 'changed' }) }));
    check('leads, Overview: the list changed, an admin: only the sentence', w.v.text, 'Lead counts aren\'t available right now.');
    await w.ctx.close();
    const none = [];
    for (const st of [ST({ status: 'new', ever_on: false }), ST({ status: 'saved', ever_on: false }), ST({ status: 'changed', ever_on: false })]) { w = await warnOf(OWNER, lead({ lead_state: st })); none.push(w.v); await w.ctx.close(); }
    check('leads, Overview: before the counts were ever on (new, saved, changed) nothing shows, even to the owner', none, [null, null, null]);
    w = await warnOf(OWNER, lead({ lead_state: [] }));
    const noRow = w.v; await w.ctx.close();
    w = await warnOf(OWNER, lead({}), { leadDoorsFail: true });
    const noDoors = w.v; await w.ctx.close();
    w = await warnOf(OWNER, lead({ lead_door_names: [] }));
    const noPlaces = w.v; await w.ctx.close();
    w = await warnOf(OWNER, lead({}), { missing: ['lead_state'] });
    check('leads, Overview: a read that fails (no state row, no places, the request refused) draws nothing, never "all is well" and never a guess', [noRow, noDoors, noPlaces, w.v, w.errors], [null, null, null, null, []]);
    await w.ctx.close();
    /* on a phone: no sideways scroll, a full-size tap on the button, the wording still reads */
    w = await warnOf(OWNER, lead({ lead_door_names: [door('a', { label: 'Casa Avenida\'s website with a long name that has to wrap on a narrow screen' }), UN] }), { viewport: { width: 375, height: 800 } });
    const ph = await w.page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, btn: document.querySelector('#leadWarn a.b').getBoundingClientRect().height, right: document.getElementById('leadWarn').getBoundingClientRect().right }));
    check('leads, Overview at 375 px: no sideways scroll, the warning inside the screen, the button at least 40 px tall', [ph.scroll <= 376, ph.right <= 376, ph.btn >= 40], [true, true, true]);
    await w.ctx.close();

    /* the Errors page */
    const errs = async (member, rows, o) => { const x = await open(browser, Object.assign({ path: '/workspace/match/', rows, members: [member] }, o || {})); await x.page.waitForTimeout(250); return x; };
    const leadCard = x => x.page.$$eval('#leads .mline', l => l.map(e => e.querySelector('.code').textContent + '|' + e.querySelector('.code').title + '|' + e.querySelector('.say').textContent));
    let e = await errs(OWNER, lead());
    check('leads, Errors, owner: M41 for the quiet place and M42 for the unnamed people in the 30 days (4, the older 50 left out), each with its name in the hover', await leadCard(e),
      ['Leads gone quiet|Leads gone quiet|' + QUIET, 'Leads from somewhere new|Leads from somewhere new|4 people came in on their own in the last 30 days from somewhere we haven\'t named yet.']);
    check('leads, Errors, owner: the days read is the unnamed place\'s 30 days only, and the check key is not extended', [e.urls.filter(u => /lead_days\?/.test(u)).length, /door_id=eq\.un/.test(e.urls.find(u => /lead_days\?/.test(u)) || ''), await e.page.$$eval('#keyList li', l => l.length)], [1, true, 41]);
    check('leads, Errors, owner: no page errors', e.errors, []);
    const table = await e.page.evaluate(() => ({ head: document.querySelector('#leadDoors h2').textContent, rows: [...document.querySelectorAll('#ldRows tr[data-ld]')].map(r => r.textContent.replace(/\s+/g, ' ').trim()),
      note: document.querySelector('#leadDoors .ld-n').textContent, th: [...document.querySelectorAll('#leadDoors th')].map(t => t.textContent) }));
    check('leads, Errors, owner: the table at the foot lists the places they added (not the built-in one) with their last lead; nothing about a name or a tag', [table.head, table.rows.length, table.rows[0].startsWith('Casa Avenida\'s website') && table.rows[0].includes('FL'), /Last lead/.test(table.rows[0]), table.th[3], table.note, /zz-secret/.test(table.rows.join())],
      ['Where leads come from', 2, true, true, 'Last lead', '4 people came in on their own in the last 30 days from somewhere we haven\'t named yet.', false]);
    check('leads, Errors, owner: the table comes after the key card', await e.page.evaluate(() => document.getElementById('key').compareDocumentPosition(document.getElementById('leadDoors')) & 4), 4);
    /* add, edit, delete */
    await e.page.click('#leadDoors [data-ldadd]');
    await e.page.click('#leadDoors [data-ldsave]');
    check('leads, Errors, add: a name is asked for first, and nothing is saved', [await text(e.page, '#leadDoors [data-ldform=""] .msg'), e.writes], ['Give it a name.', []]);
    await e.page.fill('#leadDoors [data-ldform=""] [data-f="label"]', 'Westwood\'s Jotform');
    await e.page.click('#leadDoors [data-ldform=""] [data-ldsave]');
    check('leads, Errors, add: at least one name or tag is asked for', await text(e.page, '#leadDoors [data-ldform=""] .msg'), 'Add at least one name or tag that Follow Up Boss uses for it.');
    await e.page.fill('#leadDoors [data-ldform=""] [data-f="sources"]', 'Westwood Jotform\nWestwood Jotform\n');
    await e.page.fill('#leadDoors [data-ldform=""] [data-f="url"]', 'http://example.com/x?y=1');
    await e.page.click('#leadDoors [data-ldform=""] [data-ldsave]');
    check('leads, Errors, add: a list address must be https on followupboss.com with no query', [(await text(e.page, '#leadDoors [data-ldform=""] .msg')), e.writes], [ADDRESS_WORDS, []]);
    await e.page.fill('#leadDoors [data-ldform=""] [data-f="url"]', '');
    await e.page.check('#leadDoors [data-ldform=""] [data-f="paused"]');
    await e.page.click('#leadDoors [data-ldform=""] [data-ldsave]');
    await e.page.waitForTimeout(300);
    const sv = JSON.parse((e.writes.find(x => /^POST save_lead_door/.test(x)) || ' {}').replace(/^[^{]*/, '') || '{}');
    check('leads, Errors, add: one save_lead_door call with the one place, the names once each, paused, no address', [sv.p_id, sv.p_label, sv.p_market, sv.p_dev, sv.p_sources, sv.p_tags, sv.p_url, sv.p_paused], [null, 'Westwood\'s Jotform', 'NYC', null, ['Westwood Jotform'], [], null, true]);
    await e.page.click('#ldRows tr[data-ld="a"] [data-ldedit]');
    check('leads, Errors, edit: the form is filled from the place, its names and tags in their own boxes', await e.page.evaluate(() => [document.querySelector('[data-ldform="a"] [data-f="label"]').value, document.querySelector('[data-ldform="a"] [data-f="sources"]').value, document.querySelector('[data-ldform="a"] [data-f="tags"]').value]), ['Casa Avenida\'s website', 'zz-secret-source-a', 'zz-secret-tag-a']);
    await e.page.click('[data-ldform="a"] [data-ldcancel]');
    check('leads, Errors, edit: cancel puts the row back', [await e.page.$$eval('[data-ldform]', f => f.length), await visible(e.page, '#ldRows tr[data-ld="a"]')], [0, true]);
    e.writes.length = 0;
    await e.page.click('#ldRows tr[data-ld="b"] [data-lddel]');
    check('leads, Errors, delete: the first click only asks, in words that say what moves', [await text(e.page, '#ldRows tr[data-ld="b"] [data-lddel]'), await text(e.page, '#ldMsg'), e.writes], ['Sure? Click again', 'Delete this place? Its counts move to \'Not named yet\'. Click again to delete.', []]);
    await e.page.click('#ldRows tr[data-ld="b"] [data-lddel]');
    await e.page.waitForTimeout(300);
    check('leads, Errors, delete: the second click deletes that one place', e.writes.filter(x => /delete_lead_door/.test(x)).length === 1 && /"p_id":"b"/.test(e.writes.find(x => /delete_lead_door/.test(x))), true);
    check('leads, Errors, delete: a good delete says "Deleted."', await text(e.page, '#ldMsg'), 'Deleted.');
    await e.ctx.close();
    for (const [who, name] of [[ADMIN, 'admin'], [MKT, 'marketing']]) {
      e = await errs(who, lead());
      check('leads, Errors, ' + name + ': M41 only; no M42, no table, no read of the owner\'s list or days, and no name or tag anywhere on the page', [await leadCard(e), await visible(e.page, '#leadDoors'), e.reads.filter(r => /lead_doors|lead_days/.test(r)), /zz-secret/.test(await e.page.content()), e.errors],
        [['Leads gone quiet|Leads gone quiet|' + QUIET], false, [], false, []]);
      await e.ctx.close();
    }
    for (const [who, name] of [[OPS, 'an ops manager'], [AGENT, 'an agent'], [SHARED, 'the shared sign-in']]) {
      e = await errs(who, lead());
      check('leads, Errors, ' + name + ': nothing about leads, and no lead read', [await e.page.$$eval('#leads', l => l.length), await visible(e.page, '#leadDoors'), e.reads.filter(r => /lead_/.test(r))], [0, false, []]);
      await e.ctx.close();
    }
    e = await errs(OWNER, lead({ lead_state: old }));
    check('leads, Errors, an old read: the not-available sentence in place of the lines, and the table says nothing about counts and heads its dates "As of"', [await leadCard(e), await e.page.$$eval('#leadDoors th', t => t[3].textContent), await text(e.page, '#leadDoors .ld-n')],
      [['Leads|Leads|Lead counts aren\'t available right now.'], 'As of ' + LD.fmtDay(LD.nyDay(old[0].read_at)), '']);
    await e.ctx.close();
    e = await errs(ADMIN, lead({ lead_state: ST({ status: 'changed' }) }));
    check('leads, Errors, counts off after they were on: the same sentence stands in for the lines', await leadCard(e), ['Leads|Leads|Lead counts aren\'t available right now.']);
    await e.ctx.close();
    const notes = [];
    for (const [st, o] of [[ST({ status: 'new', ever_on: false }), 'new'], [ST({ status: 'saved', ever_on: false }), 'saved'], [ST({ status: 'changed', ever_on: false }), 'changed never'], [ST({ status: 'changed' }), 'changed ever']]) {
      e = await errs(OWNER, lead({ lead_state: st }));
      notes.push(await e.page.evaluate(() => ({ note: document.querySelector('#leadDoors .ld-n').textContent, lines: document.querySelectorAll('#leads').length, dates: [...document.querySelectorAll('#ldRows td')].filter(t => /Last lead|No leads/.test(t.textContent)).length, rows: document.querySelectorAll('#ldRows tr[data-ld]').length })));
      await e.ctx.close();
    }
    check('leads, Errors, owner, before the counts are on: each state\'s sentence, no dates and no lines, the places still listed', notes, [
      { note: 'Counts haven\'t started. Add where leads come from, then ask Claude to run the catch-up.', lines: 0, dates: 0, rows: 2 },
      { note: 'Counts are saved but not switched on yet.', lines: 0, dates: 0, rows: 2 },
      { note: 'The list changed after the catch-up was saved. Ask Claude to run the catch-up again.', lines: 0, dates: 0, rows: 2 },
      { note: 'Counts are off since the list changed. Ask Claude to run the catch-up.', lines: 1, dates: 0, rows: 2 }]);
    e = await errs(OWNER, lead({ lead_days: [{ door_id: 'un', day: LD.addDays(readDay, -3), n: 2 }] }));
    check('leads, Errors, owner: M42 needs 3 people; the table still counts from 1, and says "1 person"', [await leadCard(e), await text(e.page, '#leadDoors .ld-n')], [['Leads gone quiet|Leads gone quiet|' + QUIET], '2 people came in on their own in the last 30 days from somewhere we haven\'t named yet.']);
    await e.ctx.close();
    e = await errs(OWNER, lead({ lead_days: [{ door_id: 'un', day: LD.addDays(readDay, -3), n: 1 }] }));
    check('leads, Errors, owner: "1 person"', await text(e.page, '#leadDoors .ld-n'), '1 person came in on their own in the last 30 days from somewhere we haven\'t named yet.');
    await e.ctx.close();
    e = await errs(OWNER, lead({}), { leadDoorsFail: true });
    check('leads, Errors, the places failing to load: no lines for the owner (never a guess), and the table, which reads its own list, still draws', [await e.page.$$eval('#leads', l => l.length), await e.page.$$eval('#ldRows tr[data-ld]', r => r.length)], [0, 2]);
    await e.ctx.close();
    e = await errs(OWNER, lead({}), { missing: ['lead_state'] });
    check('leads, Errors, the state failing to load: no lines, and the table says it could not load', [await e.page.$$eval('#leads', l => l.length), await text(e.page, '#leadDoors .ld-n'), await e.page.$$eval('#leadDoors button', b => b.length)], [0, 'Couldn\'t load the list right now. Reload the page.', 0]);
    await e.ctx.close();
    e = await errs(OWNER, lead({ lead_doors: [] }));
    check('leads, Errors, the owner\'s own list failing to load: the table says it could not load; the quiet-place line, which does not use that list, still shows', [await text(e.page, '#leadDoors .ld-n'), await e.page.$$eval('#leads', l => l.length)], ['Couldn\'t load the list right now. Reload the page.', 1]);
    await e.ctx.close();
    e = await errs(ADMIN, lead({}), { leadDoorsFail: true });
    check('leads, Errors, a failed read for an admin: nothing, and the page still works', [await e.page.$$eval('#leads', l => l.length), await e.page.$$eval('.mg[data-kind="job"]', g => g.length) > 0, e.errors], [0, true, []]);
    await e.ctx.close();
    e = await errs(OWNER, lead({}), { path: '/workspace/match/#leadDoors' });
    check('leads, Errors: the owner\'s link from the Overview lands on the table', await e.page.evaluate(() => { const r = document.getElementById('leadDoors').getBoundingClientRect(); return r.top < window.innerHeight; }), true);
    await e.ctx.close();
    e = await errs(OWNER, lead({ lead_doors: [FULL('a', { label: 'A very long place name that has to wrap on a narrow phone screen without scrolling' }), Object.assign({ fub_sources: [], fub_tags: [], sort: 0 }, UN)] }), { viewport: { width: 375, height: 800 } });
    await e.page.click('#ldRows tr[data-ld="a"] [data-ldedit]');
    const pe = await e.page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, wide: [...document.querySelectorAll('#leadDoors *')].filter(x => x.getBoundingClientRect().right > 376 && x.offsetParent !== null).length,
      tap: [...document.querySelectorAll('#leadDoors button, #leadDoors .inp')].filter(x => x.offsetParent !== null && x.getBoundingClientRect().height < 40).length }));
    check('leads, Errors at 375 px: no sideways scroll, nothing wider than the screen, every button and box at least 40 px tall, in the table and in its form', [pe.scroll <= 376, pe.wide, pe.tap], [true, 0, 0]);
    await e.ctx.close();

    /* the review's six points: the address rule the database has, plain failures, a label that is only text, quiet lines without the days, a phone's cell */
    const BAD = '<b>"x&';
    w = await warnOf(OWNER, lead({ lead_door_names: [door('a', { label: BAD }), UN] }));
    check('leads, Overview: a place labelled <b>"x& is literal text (no element made from it) and sits inside data-raw', [w.v && w.v.text.includes('from ' + BAD + ' since'), await w.page.$$eval('#leadWarn p[data-raw] *', n => n.length), await w.page.$$eval('#leadWarn p[data-raw]', n => n.length)], [true, 0, 1]);
    await w.ctx.close();
    w = await warnOf(OWNER, lead({ lead_door_names: [door('a', { label: BAD }), door('b', { label: BAD + '2' }), UN] }));
    check('leads, Overview: several quiet places: each name is literal text inside data-raw', [await w.page.$$eval('#leadWarn li', l => l.map(x => x.textContent + '|' + x.hasAttribute('data-raw') + '|' + x.children.length)), await w.page.$$eval('#leadWarn b', b => b.length)], [[BAD + '|true|0', BAD + '2|true|0'], 1]);
    await w.ctx.close();
    e = await errs(OWNER, lead({ lead_door_names: [door('a', { label: BAD }), UN], lead_doors: [FULL('a', { label: BAD }), Object.assign({ fub_sources: [], fub_tags: [], sort: 0 }, UN)] }));
    check('leads, Errors: a place labelled <b>"x& is literal text in the line and in the table', [(await leadCard(e))[0].includes('from ' + BAD + ' since'), await e.page.$$eval('#leads .mline div *, #ldRows td.nm *', n => n.length), await text(e.page, '#ldRows td.nm')], [true, 0, BAD]);
    await e.ctx.close();
    /* the address: what the database accepts */
    const tryUrl = async url => {
      const x = await errs(OWNER, lead());
      await x.page.click('#leadDoors [data-ldadd]');
      await x.page.fill('#leadDoors [data-ldform=""] [data-f="label"]', 'Test place');
      await x.page.fill('#leadDoors [data-ldform=""] [data-f="sources"]', 'Test source');
      await x.page.fill('#leadDoors [data-ldform=""] [data-f="url"]', url);
      await x.page.click('#leadDoors [data-ldform=""] [data-ldsave]');
      await x.page.waitForTimeout(300);
      const r = { msg: await text(x.page, '#leadDoors [data-ldform=""] .msg') || await text(x.page, '#ldMsg'), saved: x.writes.filter(q => /^POST save_lead_door/.test(q)).map(q => JSON.parse(q.replace(/^[^{]*/, '')).p_url) };
      await x.ctx.close(); return r;
    };
    let u = await tryUrl('https://app.followupboss.com');
    check('leads, Errors, address: https://app.followupboss.com with no slash is accepted, and a good save says "Saved."', [u.saved, u.msg], [['https://app.followupboss.com'], 'Saved.']);
    u = await tryUrl('https://followupboss.com/2/people/view/12');
    check('leads, Errors, address: a plain followupboss.com path is accepted', u.saved, ['https://followupboss.com/2/people/view/12']);
    for (const bad of ['https://app.followupboss.com/a#b', 'https://app.followupboss.com/a?b=1', 'https://app.followupboss.com/a b', 'https://App.followupboss.com/x', 'https://app.followupboss.com/X?', 'http://app.followupboss.com/x', 'https://followupboss.com.evil.com/x']) {
      u = await tryUrl(bad);
      check('leads, Errors, address: ' + bad + ' is refused in plain words and nothing is saved', [u.msg, u.saved], [ADDRESS_WORDS, []]);
    }
    /* a failed save never shows the database's own text */
    const failOf = async msg => {
      const x = await errs(OWNER, lead(), { leadSaveFail: msg });
      await x.page.click('#leadDoors [data-ldadd]');
      await x.page.fill('#leadDoors [data-ldform=""] [data-f="label"]', 'Test place');
      await x.page.fill('#leadDoors [data-ldform=""] [data-f="sources"]', 'Test source');
      await x.page.click('#leadDoors [data-ldform=""] [data-ldsave]');
      await x.page.waitForTimeout(300);
      const m = await text(x.page, '#leadDoors [data-ldform=""] .msg'); await x.ctx.close(); return m;
    };
    check('leads, Errors, a failed save: plain words, never the database\'s text; a refusal keeps the plain refusal sentence', [await failOf('duplicate key value violates unique constraint "lead_doors_pkey"'), await failOf('not allowed')],
      ['Couldn\'t save. Check the entries and try again.', LD.OWNER_ONLY]);
    /* the quiet lines do not wait on the unnamed days */
    e = await errs(OWNER, lead({}), { missing: ['lead_days'] });
    check('leads, Errors, owner, the unnamed days failing to read: "Leads gone quiet" still shows, and no "somewhere new" line', await leadCard(e), ['Leads gone quiet|Leads gone quiet|' + QUIET]);
    await e.ctx.close();
    /* the table on a phone: the cell's label says "Last lead", so the cell holds only the date; a computer reads the whole phrase */
    const cells = x => x.page.$$eval('#ldRows tr[data-ld]', rs => rs.map(r => { const td = r.querySelector('td[data-label="Last lead"]'); return [getComputedStyle(td, '::before').content.replace(/"/g, ''), td.innerText.trim()]; }));
    const two = lead({ lead_doors: [FULL('a'), FULL('b', { label: 'No lead yet place', last_lead_day: null }), Object.assign({ fub_sources: [], fub_tags: [], sort: 0 }, UN)] });
    e = await errs(OWNER, two, { viewport: { width: 375, height: 800 } });
    check('leads, Errors at 375 px: the cell shows just the date (or "No leads yet") under its "Last lead" label', await cells(e), [['Last lead', LD.fmtDay(LD.addDays(readDay, -12))], ['Last lead', 'No leads yet']]);
    await e.ctx.close();
    e = await errs(OWNER, two);
    check('leads, Errors on a computer: the cell still reads "Last lead" and the date', (await cells(e)).map(c => c[1]), ['Last lead ' + LD.fmtDay(LD.addDays(readDay, -12)), 'No leads yet']);
    await e.ctx.close();
  }
  }

  /* ---------- R4: "Last 7 days" on the Overview, and an ops manager's "N listings to fix" ---------- */
  if (part(12)) {
    const KATIE = { name: 'Katie Cook', initials: 'KC', role: 'team', market: 'NYC', markets: ['NYC'] }, AYUEN = { name: 'Ayuen Gai', initials: 'AG', role: 'ops', market: 'NYC', markets: ['NYC'] };   // Katie's and Ayuen's names are the roster matches "Only my jobs" and her own listings need; the others' need none
    const KARL = { name: 'Fern Floridian', initials: 'FF', role: 'ops', market: 'FL' }, SHARED = { name: 'GVC Team', initials: 'GT', role: 'shared' };
    const L = (id, addr, over) => Object.assign({ id, slug: id, label: addr, kind: 'sale', market: 'NYC', stage: 'Live', stage_source: 'Asana', version: 1, core: { address: addr }, folder_state: 'linked', drive_folder: 'f', created_at: iso(NOW - 200 * 864e5) }, over);
    const PLANT = 'Dana Planted paid $9,999,999';
    const ch = (id, field, days, over) => Object.assign({ id: 'r' + id + field + days, property_id: id, at: iso(NOW - days * 864e5), field, old_value: PLANT, new_value: PLANT, note: PLANT, source: 'Asana' }, over);
    // p1 (Katie's): to In contract 5 days ago, price 2 days ago. p2: rent. p3 (NJ): a detail. p4 (FL): new on the board. s1 (Katie's, NYC): Sold.
    // A pitch's and a development's rows, a first sighting, a sync's own rows and a guess at the agents earn nothing.
    const SR = () => {
      const R = rowsFor();
      R.properties[0].core.agentIds = ['katie-cook'];
      R.properties[3].created_at = iso(NOW - 1.5 * 864e5);
      R.properties.push(L('s1', '7 Closed Ct', { stage: 'Sold', core: { address: '7 Closed Ct', agentIds: ['katie-cook'] } }));
      R.changes = R.changes.concat([ch('p2', 'rent', 1), ch('p3', 'beds', 3), ch('p4', 'price', 1), ch('s1', 'stage', 0.5, { old_value: 'In contract', new_value: 'Sold' }),
        ch('p2', 'price', 1, { old_value: null }), ch('p2', 'beds', 1, { source: 'seed' }), ch('p3', 'suggestedAgentIds', 1), ch('p3', 'match', 1), ch('p3', 'label', 1),
        { id: 'rq', pitch_id: 'q1', at: iso(NOW - 864e5), field: 'price', old_value: 1, new_value: 2, source: 'Asana' }, { id: 'rd', dev_project_id: 'd1', at: iso(NOW - 864e5), field: 'milestone_hints', old_value: 1, new_value: 2, source: 'Asana' }]);
      return R;
    };
    const lines = pg => pg.$$eval('#sinceList > :not(button)', els => els.filter(e => getComputedStyle(e).display !== 'none').map(e => e.textContent.replace(/\s+/g, ' ').trim()));
    const every = pg => pg.$$eval('#sinceList > :not(button)', els => els.map(e => e.textContent.replace(/\s+/g, ' ').trim()));   // the ones behind the fold too
    const head = pg => pg.evaluate(() => (document.querySelector('#since h2') || {}).textContent);
    const kept = pg => pg.evaluate(() => [localStorage.getItem('gvc.since.matt@example.com'), sessionStorage.getItem('gvc.since.from.matt@example.com')]);
    const XSS = '<img src=x onerror="window.__xss=1">';
    const OWNER_LINES = ['7 Closed Ct Moved to Sold', '20 Sample Ave 7B Rent changed', XSS + ' New on the board', '12 Sample Lane 1 detail updated', '100 Example St 4A Moved to In contract, price also changed'];

    /* the owner: the whole book, newest first, one line a listing */
    t = await open(browser, { rows: SR() });
    check('since, owner: one line a listing, newest first, three before the fold and the rest behind it, under "Last 7 days"', [await lines(t.page), await every(t.page), await head(t.page), await text(t.page, '#sinceList button')], [OWNER_LINES.slice(0, 3), OWNER_LINES, 'Last 7 days', 'Show 2 more']);
    check('since: the last of the three cards, once',
      await t.page.evaluate(() => { const s = document.getElementById('since'); return [s.parentNode.id, s.previousElementSibling.id, s.nextElementSibling, s.tagName, s.classList.contains('card'), document.querySelectorAll('#since').length]; }),
      ['cards', 'upCard', null, 'SECTION', true, 1]);
    check('since: each line is one link to the job with its own class (never pj), the name kept as typed (data-raw), the words outside it',
      await t.page.$$eval('#sinceList a', els => els.slice(-1).map(a => [a.getAttribute('href'), a.className, a.querySelector('b[data-raw]').textContent, a.querySelector('.ln-b').textContent, !!a.querySelector('.ln-b').closest('[data-raw]')])),
      [['job/?listing=100-example-st-residence-4a', 'ln x5', '100 Example St 4A', 'Moved to In contract, price also changed', false]]);
    check('since: a hostile name is text; no price, no person and nothing of a row\'s note or values is on the page', [await t.page.evaluate(() => window.__xss || null), await t.page.$$eval('#since b *', n => n.length), /Planted|\$|9,999/.test(await text(t.page, '#since'))], [null, 0, false]);
    check('since: the jobs list is as it was (six rows, none of them the block\'s)', [await t.page.$$eval('#jobs a.pj', e => e.length), await t.page.$$eval('#since .pj, #since .pj-n', e => e.length), t.errors], [6, 0, []]);
    check('since: nothing new is read for it (the three changes reads the page has, no claims read for the owner)', [t.reads.filter(x => x === 'GET changes').length, t.reads.filter(x => / match_claims$/.test(x)).length], [3, 0]);
    check('since: nothing of the visit is kept in the browser', await kept(t.page), [null, null]);
    /* the market switch cuts it; the search and "Only my jobs" do not */
    await t.page.click('#mkt button[data-v="NJ"]');
    check('since: the market switch cuts it', await lines(t.page), ['12 Sample Lane 1 detail updated']);
    await t.page.click('#mkt button[data-v="FL"]');
    check('since: Florida', await lines(t.page), [XSS + ' New on the board']);
    await t.page.click('#mkt button[data-v=""]');
    await t.page.fill('#wsSearch', 'zzzz');
    check('since: the search does not cut it', [await t.page.$$eval('#jobs a.pj', e => e.length), await lines(t.page)], [0, OWNER_LINES.slice(0, 3)]);
    await t.page.fill('#wsSearch', '');
    /* the page's own re-read (a task saved): the lines hold still */
    await t.page.click('#tasks > summary'); await t.page.fill('#newTask', 'A made-up task'); await t.page.click('#addBtn');
    await t.page.waitForFunction(() => document.getElementById('newTask').value === ''); await t.page.waitForTimeout(400);
    check('since: the page\'s own re-read keeps the lines', [await every(t.page), await head(t.page)], [OWNER_LINES, 'Last 7 days']);
    /* the next visit, with the last look an older version kept: the same 7 days, and what was kept is gone */
    await t.page.evaluate(() => { localStorage.setItem('gvc.since.matt@example.com', String(Date.now())); sessionStorage.setItem('gvc.since.from.matt@example.com', String(Date.now())); });
    await t.page.reload({ waitUntil: 'networkidle' }); await t.page.waitForTimeout(300);
    check('since: every visit shows the last 7 days, whatever was looked at before; the old last look is cleared', [await every(t.page), await head(t.page), await kept(t.page)], [OWNER_LINES, 'Last 7 days', [null, null]]);
    /* View as: the previewed person's block from a fixed 7 days; nothing read from or written to storage */
    await t.page.evaluate(() => { sessionStorage.setItem('gvc.viewas', 'agent-nyc'); });
    await t.page.reload({ waitUntil: 'networkidle' }); await t.page.waitForTimeout(300);
    check('since, View as an agent: her own open listing only, the last 7 days, nothing stored', [await lines(t.page), await head(t.page), await kept(t.page), await t.page.evaluate(() => Object.keys(localStorage).concat(Object.keys(sessionStorage)).filter(k => /^gvc\.since/.test(k)))],
      [['100 Example St 4A Moved to In contract, price also changed'], 'Last 7 days', [null, null], []]);
    await t.ctx.close();

    /* an agent: only their own listings, and never how a deal ended */
    t = await open(browser, { rows: SR(), members: [KATIE] });
    check('since, agent: only her own listings\' lines, and no closed one', [await lines(t.page), await text(t.page, '#mmTotal'), t.reads.filter(x => / match_claims$/.test(x)).length, t.errors], [['100 Example St 4A Moved to In contract, price also changed'], null, 0, []]);
    await t.ctx.close();
    { const R = SR(); R.properties[0].core.agentIds = []; R.properties.find(x => x.id === 's1').core.agentIds = [];
      t = await open(browser, { rows: R, members: [KATIE] });
      check('since, agent with nothing of her own changed: no block', [await t.page.$('#since'), await t.page.$$eval('#jobs a.pj', e => e.length) > 0], [null, true]);
      await t.ctx.close(); }
    /* an ops manager: every listing in their markets, closed ones too */
    t = await open(browser, { rows: SR(), members: [AYUEN] });
    check('since, ops (New York): the market\'s whole book, the Sold one too, nothing of another state\'s', await lines(t.page), ['7 Closed Ct Moved to Sold', '20 Sample Ave 7B Rent changed', '100 Example St 4A Moved to In contract, price also changed']);
    await t.page.click('[data-f="mine"]');
    check('since, ops: "Only mine" cuts the jobs list, never the block', [await t.page.$$eval('#jobs a.pj', e => e.length), (await lines(t.page)).length], [0, 3]);
    await t.ctx.close();
    /* the shared sign-in: no block, nothing stored; with nothing changed: no block */
    t = await open(browser, { rows: SR(), members: [SHARED] });
    check('since, the shared sign-in: no block, nothing kept', [await t.page.$('#since'), await kept(t.page), await t.page.$$eval('#jobs a.pj', e => e.length) > 0], [null, [null, null], true]);
    await t.ctx.close();
    t = await open(browser, { rows: rowsFor({ changes: [] }) });
    check('since: no change rows, no block; the board is as ever', [await t.page.$('#since'), await t.page.$$eval('#jobs a.pj', e => e.length), t.errors], [null, 6, []]);
    await t.ctx.close();
    t = await open(browser, { rows: SR(), block: ['since.js'] });
    check('since: its script not arriving costs only the block, never the board', [await t.page.$('#since'), await visible(t.page, '#board'), await t.page.$('#couldntLoad'), await t.page.$$eval('#jobs a.pj', e => e.length)], [null, true, null, 6]);
    await t.ctx.close();
    /* developments: each person's own, by who-sees.js; no read more, no value on the page */
    { const day = n => iso(NOW - n * 864e5).slice(0, 10), E = n => ({ done: true, on: day(n), source: 'Asana', auto: true, note: PLANT, evidence: '9' });
      const D = (id, name, market, over) => Object.assign({ id, slug: id, label: name, market, status: 'active', milestones: { renders: E(2) }, facts: { kind: 'multi' }, overview: {}, folder_state: 'linked', drive_folder: 'v', version: 1 }, over);
      const DR = () => {
        const R = rowsFor({ changes: [] });
        R.dev_projects = [D('dj', XSS + ' Towers', 'NJ'), D('df', 'Sample Shores', 'FL', { facts: { kind: 'multi', completion: 'Q4 2027' } }), D('dz', 'Dormant Dunes', 'NJ', { status: 'dormant' })];
        R.properties.push(L('uj', '1 Unit Way', { market: 'NJ', dev_project_id: 'dj', core: { address: '1 Unit Way', agentIds: ['katie-cook'] } }));
        const c = (id, field, d, over) => ch('x', field, d, Object.assign({ id: 'dr' + id + field, property_id: null, dev_project_id: id, old_value: null, new_value: E(2) }, over));
        R.changes = [c('dj', 'milestones', 1), c('df', 'milestones', 2), c('df', 'facts', 1.5, { old_value: PLANT, new_value: 'Q4 2027', source: 'Matt' }), c('dz', 'milestones', 1), c('dj', 'milestone_hints', 1), ch('p3', 'beds', 1.2)];
        return R;
      };
      const NJ = XSS + ' Towers Ticked off Renders', FL = 'Sample Shores Ticked off Renders, the completion date also changed', LIST = '12 Sample Lane 1 detail updated';
      const AG = m => ({ name: 'Katie Cook', initials: 'KC', role: 'team', market: m, markets: [m] });
      t = await open(browser, { rows: DR() });
      check('since, developments, owner: one line each among the listings, newest first; a dormant one has none', await lines(t.page), [NJ, LIST, FL]);
      check('since, developments: the line opens the development; the name is text; no value or note on the page; nothing more is read',
        [await t.page.$eval('#sinceList a', a => a.getAttribute('href')), await t.page.evaluate(() => window.__xss || null), await t.page.$$eval('#since b *', n => n.length), /Planted|\$|9,999|2027/.test(await text(t.page, '#since')), t.reads.filter(x => x === 'GET changes').length, t.reads.filter(x => x === 'GET dev_projects').length, t.errors], ['job/?dev=dj', null, 0, false, 3, 1, []]);
      await t.page.click('#mkt button[data-v="FL"]');
      check('since, developments: the market switch cuts them', await lines(t.page), [FL]);
      await t.ctx.close();
      for (const [who, member, want] of [['ops, New York', AYUEN, null], ['ops, Florida', KARL, [FL]], ['marketing', { name: 'Mia Marketer', initials: 'MM', role: 'marketing' }, [NJ, LIST, FL]],
        ['a New Jersey agent with a home on it', AG('NJ'), [NJ]], ['a Florida agent with none there', AG('FL'), null], ['a New York agent, even on a New Jersey home', AG('NYC'), null], ['the shared sign-in', SHARED, null]]) {
        t = await open(browser, { rows: DR(), members: [member] });
        const got = await lines(t.page);
        check('since, developments, ' + who, [got.length ? got : null, t.errors], [want, []]);
        await t.ctx.close();
      }
      // the land purchase, ticked the same week: news to ops, never to an agent
      for (const [who, member, land] of [['an agent', AG('NJ'), false], ['the owner', null, true]]) {
        const R = DR(), e = E(3); R.dev_projects[0].milestones.landClosed = e;
        R.changes.push(ch('x', 'milestones', 1, { id: 'drland', property_id: null, dev_project_id: 'dj', old_value: null, new_value: e }));
        t = await open(browser, member ? { rows: R, members: [member] } : { rows: R });
        const got = (await lines(t.page)).filter(x => x.indexOf('Towers') !== -1);
        check('since, developments: the land purchase, ' + who, [got.length, /Land closed/.test(got[0]), /Renders/.test(got[0])], [1, land, true]);
        await t.ctx.close();
      }
      t = await open(browser, { rows: DR(), block: ['dev-milestones.js'] });
      check('since, developments: without the phase script the board still draws', [await visible(t.page, '#board'), await t.page.$$eval('#jobs a.pj', e => e.length) > 0], [true, true]);
      await t.ctx.close(); }
    /* the words: the stored Live reads Active in the sentence (words.js is on for this one page) */
    { const R = rowsFor(); R.changes = [ch('p3', 'stage', 1, { old_value: 'Prep', new_value: 'Live' })];
      const ctx = await browser.newContext(); await ctx.addInitScript(() => { try { localStorage.removeItem('gvc.words.raw'); } catch (e) { /* about:blank */ } });
      const pg = await ctx.newPage();
      await pg.addInitScript(() => localStorage.setItem('gvc.props.session', JSON.stringify({ access_token: 't', refresh_token: 'r', expires_at: Date.now() + 1e8 })));
      await pg.route('**/rest/v1/**', r => { const table = new URL(r.request().url()).pathname.split('/').pop().replace(/_seen$/, ''); return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(table === 'members' ? [{ name: 'Owen Ownerson', initials: 'OO', role: 'owner' }] : R[table] || []) }); });
      await pg.route('**/auth/v1/user', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'u1', email: 'matt@example.com' }) }));
      await pg.route('http://localhost:47610/**', r => r.abort());
      await pg.goto(BASE + '/workspace/', { waitUntil: 'networkidle' }); await pg.waitForTimeout(400);
      check('since: "Moved to Live" is shown as "Moved to Active"', await lines(pg), ['12 Sample Lane Moved to Active']);
      await ctx.close(); }

    /* three lines, then a fold that stays open; never more than twenty */
    const MANY = (n, mine) => { const R = rowsFor({ changes: [] }); for (let i = 0; i < n; i++) { const id = 'm' + String(i).padStart(2, '0'); R.properties.push(L(id, (i + 1) + ' Many Mews', mine ? { core: { address: (i + 1) + ' Many Mews', agentIds: ['katie-cook'] } } : {})); R.changes.push(ch(id, 'beds', 1 + i / 100)); } return R; };
    t = await open(browser, { rows: MANY(23), viewport: { width: 375, height: 812 } });
    check('since, 23 listings changed: three lines and "Show 17 more"', [(await lines(t.page)).length, (await lines(t.page))[0], await text(t.page, '#sinceList button'), await visible(t.page, '#sinceList button')], [3, '1 Many Mews 1 detail updated', 'Show 17 more', true]);
    check('since, on a phone: every line and the fold are at least 44px high, and nothing scrolls sideways',
      [await t.page.$$eval('#sinceList a, #sinceList button', els => els.filter(e => e.offsetParent).map(e => Math.round(e.getBoundingClientRect().height)).filter(h => h < 44)), await t.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)], [[], true]);
    await t.page.click('#sinceList button');
    check('since: the fold opens in place: twenty lines, then "and more" as a link to Resell; the button is gone and the keyboard is on the first opened line',
      [(await lines(t.page)).length, (await lines(t.page))[20], await t.page.$eval('#sinceList > a:last-child', a => a.getAttribute('href')), await visible(t.page, '#sinceList button'), await t.page.evaluate(() => document.activeElement.textContent)],
      [21, 'and more', 'jobs/', false, '4 Many Mews 1 detail updated']);
    await t.page.click('#chips button[data-f="all"]');
    check('since: it stays open across a redraw', [(await lines(t.page)).length, await visible(t.page, '#sinceList button')], [21, false]);
    await t.ctx.close();
    t = await open(browser, { rows: MANY(23, true), members: [KATIE] });
    await t.page.click('#sinceList button');
    check('since, a person with no Resell page: "and more" is plain text', [(await lines(t.page))[20], await t.page.$$eval('#sinceList > a:last-child', e => e.length)], ['and more', 0]);
    await t.ctx.close();
    t = await open(browser, { rows: MANY(6) });
    check('since, six: "3 more", and no "and more" behind it', [await text(t.page, '#sinceList button'), (await every(t.page)).length, (await lines(t.page)).length], ['Show 3 more', 6, 3]);
    await t.ctx.close();
    t = await open(browser, { rows: MANY(4) });
    check('since, four: always three, then the rest', [(await lines(t.page)).length, await text(t.page, '#sinceList button')], [3, 'Show 1 more']);
    await t.ctx.close();
    t = await open(browser, { rows: MANY(3) });
    check('since, three: no fold', [(await lines(t.page)).length, await t.page.$('#sinceList button')], [3, null]);
    await t.ctx.close();
    /* typing in the search does not do the block's work again: the same elements stay, and the fold stays open */
    t = await open(browser, { rows: MANY(8) });
    await t.page.evaluate(() => { window.__sinceEl = document.getElementById('sinceList'); window.__sinceSec = document.getElementById('since'); });
    await t.page.fill('#wsSearch', 'ma'); await t.page.fill('#wsSearch', 'man'); await t.page.fill('#wsSearch', 'zzzz'); await t.page.fill('#wsSearch', '');
    check('since: typing in the search leaves the block\'s own elements where they were (nothing rebuilt)', await t.page.evaluate(() => [window.__sinceEl === document.getElementById('sinceList'), window.__sinceSec === document.getElementById('since')]), [true, true]);
    await t.page.click('#sinceList button'); await t.page.fill('#wsSearch', 'x'); await t.page.fill('#wsSearch', '');
    check('since: opened, then typing: the same list, still open', await t.page.evaluate(() => [window.__sinceEl === document.getElementById('sinceList'), document.getElementById('sinceList').classList.contains('all'), document.querySelectorAll('#sinceList > a').length]), [true, true, 8]);
    await t.ctx.close();
    /* a failure in the block takes the block away, never the board */
    t = await open(browser, { rows: SR(), init: ['(function () { var broken = { start: function () { return { from: 0 }; }, span: function () { throw new Error("span"); }, lines: function () { throw new Error("lines"); }, fold: function () {}, heading: function () {}, when: function () {}, TOP: 3, MOST: 20, FULL: 2000 }; Object.defineProperty(window, "GVC_SINCE", { get: function () { return broken; }, set: function () {}, configurable: true }); })();'] });
    check('since: a block that throws is left out; the board, the other cards and the page all draw', [await t.page.$('#since'), await t.page.$$eval('#jobs a.pj', e => e.length), await visible(t.page, '#needCard') && await visible(t.page, '#mmTotal'), await visible(t.page, '#board'), await t.page.$('#couldntLoad'), t.errors], [null, 6, true, true, null, []]);
    await t.page.fill('#wsSearch', 'Sample');
    check('since: and it stays out through a redraw, the search still working', [await t.page.$('#since'), await t.page.$$eval('#jobs a.pj', e => e.length) > 0, t.errors], [null, true, []]);
    await t.ctx.close();

    /* ----- an ops manager's line at the foot of Needs you: "N listings to fix" ----- */
    const line = (key, over) => Object.assign({ code: key.split(':')[0], key, text: 'A line for ' + key + '.', values: { field: 'Drive Link' }, fixAt: 'Asana', who: [], since: '2026-10-14' }, over);
    const M = (...ls) => ({ list: ls, dismissed: {} });
    const NR = () => {
      const R = rowsFor({ changes: [] });
      R.properties[1].match = M(line('M7:drive'));                                                    // p2, 20 Sample Ave 7B
      R.properties[2].match = M(line('M7:drive'));                                                    // p3: New Jersey's, not New York's ops manager's
      R.properties.push(L('s1', '7 Closed Ct', { stage: 'Sold', match: M(line('M7:drive')) }),        // closed: not counted
        L('pm', '25 Owner Row', { match: M(line('M30', { toMatt: true, who: ['Matt'] }), line('M32:pm', { toMatt: true, who: ['Matt'] })) }),   // Matt's own lines only
        L('pc', '26 Claimed Ct', { match: M(line('M7:drive')) }),                                     // someone is on it
        L('pf', '27 Fixed Ct', { match: M(line('M3')) }),                                             // marked fixed
        L('pu', '30 Unclaimed Way', { match: M(line('M7:drive')) }),                                  // claimed, then unclaimed: the emptied row does not count
        L('px', '40 Extra Pl', { match: M(line('M7:drive')) }), L('py', '50 Extra Pl', { match: M(line('M7:drive'), line('M30', { toMatt: true })) }),
        L('pd', '619 Example Ave 2A', { market: 'NYC', dev_project_id: 'd1', match: M(line('M7:drive')) }));   // a development's unit: not a listing of theirs
      R.match_claims = [{ owner_table: 'properties', owner_id: 'pc', key: 'M7:drive', claimed_by: 'Dana Planted', claimed_at: iso(NOW - 3600e3), fixed_at: null },
        { owner_table: 'properties', owner_id: 'pf', key: 'M3', claimed_at: null, fixed_by: 'Dana Planted', fixed_at: iso(NOW - 3600e3) },
        { owner_table: 'properties', owner_id: 'pu', key: 'M7:drive', claimed_at: null, fixed_at: null },
        { owner_table: 'dev_projects', owner_id: 'px', key: 'M7:drive', claimed_at: iso(NOW - 3600e3), fixed_at: null }];   // another table's row with the same id and key is not this line's
      return R;
    };
    t = await open(browser, { rows: NR(), members: [AYUEN] });
    check('needs you, ops: the listings to fix, at the foot of the card and linked to Errors; the count of errors they can fix is in the menu', [await text(t.page, '#mmTotal'), await t.page.$eval('#mmTotal', a => a.getAttribute('href')), await t.page.$eval('#need', b => b.lastElementChild.id), await badge(t.page)], ['5 listings to fix', 'match/', 'mmTotal', '11']);
    check('needs you, ops: one small read of the live claims, never who claimed', t.urls.filter(u => /match_claims/.test(u)),
      ['GET /rest/v1/match_claims?select=owner_table,owner_id,key,claimed_at,fixed_at&or=(claimed_at.not.is.null,fixed_at.not.is.null)&order=updated_at.desc&limit=200']);
    await t.page.fill('#wsSearch', 'zzzz');
    check('needs you, ops: the search does not move the count', [await text(t.page, '#mmTotal'), await t.page.$$eval('#jobs a.pj', e => e.length)], ['5 listings to fix', 0]);
    check('needs you, ops: no page errors', t.errors, []);
    await t.ctx.close();
    t = await open(browser, { rows: NR(), members: [AYUEN], missing: ['match_claims'] });
    check('needs you, ops: the claims read failing counts every line in scope (the claimed and the fixed ones too)', [await text(t.page, '#mmTotal'), await visible(t.page, '#board')], ['7 listings to fix', true]);
    await t.ctx.close();
    { const R = rowsFor({ changes: [] }); R.properties[3].match = M(line('M7:drive'));
      t = await open(browser, { rows: R, members: [KARL] });
      check('needs you, ops with one: "1 listing to fix"', [await text(t.page, '#mmTotal'), await badge(t.page), await t.page.evaluate(() => window.__xss || null)], ['1 listing to fix', '1', null]);
      await t.ctx.close(); }
    t = await open(browser, { rows: rowsFor(), members: [KARL] });
    check('needs you, ops with none: no line to fix, and it says nothing needs them; and the development\'s own line, which is Jonathan\'s, is no number beside Errors', [await text(t.page, '#mmTotal'), await text(t.page, '#need'), await badge(t.page)], [null, 'No closing or exclusive is late, and no showing feedback to give.', null]);
    await t.ctx.close();
    t = await open(browser, { rows: NR() });
    check('needs you: the owner\'s is every job with a line (closed deals, his own and claimed ones too), no claims read, and the menu has every line', [await text(t.page, '#mmTotal'), t.reads.filter(x => / match_claims$/.test(x)).length, await badge(t.page)], ['11 listings and 1 development to fix', 0, '16']);
    await t.ctx.close();
    /* a failure in the count leaves the link to Errors */
    t = await open(browser, { rows: NR(), members: [AYUEN], init: ['(function () { var f = String.prototype.localeCompare; String.prototype.localeCompare = function () { if (new Error().stack.indexOf("needsYou") !== -1) throw new Error("needsYou"); return f.apply(this, arguments); }; })();'] });
    check('needs you: a count that throws leaves the way to Errors, and the board draws', [await text(t.page, '#mmTotal'), await t.page.$eval('#mmTotal', a => a.getAttribute('href')), await t.page.$$eval('#jobs a.pj', e => e.length) > 0, await t.page.$('#couldntLoad'), t.errors], ['Open Errors', 'match/', true, null, []]);
    await t.ctx.close();
    t = await open(browser, { rows: NR(), members: [{ name: 'Ada Min', initials: 'AM', role: 'admin' }] });
    check('needs you: an admin\'s leaves out the listing whose only lines are Matt\'s own, and so does the number in the menu', [await text(t.page, '#mmTotal'), await badge(t.page)], ['10 listings and 1 development to fix', '13']);
    await t.ctx.close();
  }

  /* ---------- stage 11d part 2: "3 showings need feedback", in Needs you ---------- */
  if (part(13)) {
    const day = n => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(Date.now() + n * 864e5);
    const wrote = (n, pid, d) => ({ id: n, event_key: 'typed:' + n, property_id: pid, shown_on: day(d), shown_by: 'Pat', separate: false, created_at: iso(NOW - 864e5) });
    const cal = (key, pid, d) => ({ event_key: key, kind: 'listing_showing', starts_at: day(d) + 'T17:00:00Z', ends_at: null, cancelled: false, market: 'NYC', property_id: pid, agent_ids: [], notes_feedback: [] });
    const SW = o => { const R = rowsFor(); Object.assign(R, { calendar_events: [cal('e"1', 'p1', -2)], typed_showings: [wrote('w1', 'p1', -4), wrote('w2', 'p3', -3), wrote('w3', 'p3', -20)], showing_feedback: [] }, o); return R; };
    const said = async t => [await text(t.page, 'a#fbWait > span, #fbWait summary > span'), await t.page.$$eval('#fbWait li', e => e.map(x => x.textContent))];
    const see = async (rows, members, o) => { const t = await open(browser, Object.assign({ rows, members }, o)); const r = await said(t); r.push(t.urls.filter(u => /typed_showings|showing_feedback/.test(u)).length); if (t.errors.length) r.push(t.errors); await t.ctx.close(); return r; };
    const katie = [{ name: 'Katie Cook', initials: 'KC', role: 'team', market: 'NYC' }];

    let t = await open(browser, { rows: SW() });
    check('showings line: the owner sees all of them, with the addresses in a fold', await said(t), ['3 showings Need feedback', ['100 Example St 4A', '12 Sample Lane']]);
    check('showings line: the feedback is asked for by the waiting ones\' keys, and no feedback text', t.urls.filter(u => /showing_feedback/.test(u)).map(u => [/select=event_key,created_at&/.test(u), /"e\\"1"/.test(u), /typed:w3/.test(u)]), [[true, true, false]]);
    await t.page.click('#mkt [data-v="NJ"]');
    check('showings line: a market button narrows it, and one listing is a link to its Showings card', [await said(t), /listing=12-sample-lane#showingsCard$/.test(await t.page.getAttribute('a#fbWait', 'href'))], [['12 Sample Lane 1 showing needs feedback', []], true]);
    check('showings line: no page errors', t.errors, []);
    await t.ctx.close();

    check('showings line: an ops manager, their own states only', (await see(SW(), [{ name: 'Ayuen Gai', initials: 'AG', role: 'ops', market: 'NYC', markets: ['NYC'] }])).slice(0, 2), ['100 Example St 4A 2 showings need feedback', []]);
    const named = f => { const R = SW({ typed_showings: [wrote('w1', 'p1', -4), wrote('w2', 'p2', -3)] }); R.properties[0].core = Object.assign({}, R.properties[0].core, f); return R; };
    check('showings line: an agent, the listings that name them', (await see(named({ agentIds: ['katie-cook'] }), katie)).slice(0, 2), ['100 Example St 4A 2 showings need feedback', []]);
    check('showings line: a listing Asana only suggests them on is theirs to answer while nobody is confirmed (0093)', (await see(named({ suggestedAgentIds: ['katie-cook'] }), katie)).slice(0, 2), ['100 Example St 4A 2 showings need feedback', []]);
    check('showings line: and once somebody else is, it is not, and nothing is asked', await see(named({ agentIds: ['gary-kasparov'], suggestedAgentIds: ['katie-cook'] }), katie), [null, [], 0]);
    for (const role of ['marketing', 'shared']) check('showings line: ' + role + ' sees nothing and nothing is asked', await see(SW(), [{ name: 'Some One', initials: 'SO', role }]), [null, [], 0]);

    const heard = SW({ showing_feedback: [{ event_key: 'e"1', created_at: iso(NOW) }, { event_key: 'typed:w1', created_at: iso(NOW) }, { event_key: 'typed:w2', created_at: iso(NOW) }] });
    check('showings line: nothing waits, nothing drawn', (await see(heard))[0], null);
    for (const table of ['calendar_events', 'typed_showings', 'showing_feedback']) check('showings line: a failed read of ' + table + ' draws no line', (await see(SW(), undefined, { missing: [table] }))[0], null);
    t = await open(browser, { rows: rowsFor({ properties: [], dev_projects: [] }), missing: ['typed_showings'] });
    check('showings line: with nothing else to say, a failed read is never "Nothing needs you"', await text(t.page, '#need'), 'Couldn\'t check showings.');
    await t.ctx.close();

    const unit = house => { const R = SW({ calendar_events: [], typed_showings: [wrote('w2', 'p3', -3)] }); R.properties[2].dev_project_id = 'd1'; if (house) R.dev_projects[0].house_listing_id = 'p3'; return R; };
    check('showings line: a development\'s unit counts like any listing', (await see(unit(false)))[0], 'z 1 showing needs feedback');
    t = await open(browser, { rows: unit(true) });
    check('showings line: a one-house development is, and links to its page', [(await said(t))[0], /dev=619-example-ave/.test(await t.page.getAttribute('a#fbWait', 'href') || '')], ['619 Example Ave 1 showing needs feedback', true]);
    await t.ctx.close();
    const bought = SW({ calendar_events: [], typed_showings: [wrote('w1', 'p1', -2)] }); bought.properties[0].side = 'buy';
    check('showings line: a purchase of ours is not counted', (await see(bought))[0], null);
    const many = SW({ calendar_events: [], typed_showings: [] });
    for (let i = 0; i < 7; i++) { many.properties.push(Object.assign({}, many.properties[1], { id: 'm' + i, slug: 'm' + i, core: { address: (30 + i) + ' Many St' }, de_listing_id: null, match: null })); many.typed_showings.push(wrote('m' + i, 'm' + i, -2)); }
    check('showings line: at most five addresses, then "and more"', (await see(many)).slice(0, 2).map(x => Array.isArray(x) ? [x.length, x[5]] : x), ['7 showings Need feedback', [6, 'and more']]);
    t = await open(browser, { rows: SW(), viewport: { width: 375, height: 812 } });
    check('showings line, 375 px: no sideways scroll', await t.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
    await t.page.click('#need [data-tile="fb"]');
    check('showings line, 375 px: its tile opens the homes, each a way to its showings', await t.page.$$eval('dialog.sheet .ln', els => [els.length > 0, els.every(e => /#showingsCard$/.test(e.getAttribute('href')))]), [true, true]);
    await t.ctx.close();
    t = await open(browser, { rows: SW() });
    await t.page.click('#fbWait summary');
    if (process.env.SHOTS) await (await t.page.$('#needCard')).screenshot({ path: process.env.SHOTS + '/overview-line.png' });
    await t.page.click('#mkt [data-v="NYC"]'); await t.page.click('#mkt [data-v=""]');
    check('showings line: a market with one listing and back leaves the open fold open', await t.page.$$eval('details#fbWait[open]', e => e.length), 1);
    await t.page.fill('#wsSearch', 'sample');
    await t.page.waitForTimeout(400);
    check('showings line: a search redraws the page and leaves the open fold open', await t.page.$$eval('details#fbWait[open]', e => e.length), 1);
    await t.ctx.close();
  }

  /* ---------- To make next: marketing's card on the Overview (to-make.js has its own test for the rules) ---------- */
  if (part(14)) {
    const SYDNEY = { name: 'Sydney Manno', initials: 'SM', role: 'marketing' };
    const dayAgo = n => { const d = new Date(NOW); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - n); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
    const file = name => ({ name, modified: iso(NOW - 9 * 864e5), archived: false });
    const vals = { price: 1000000, beds: 2, baths: 2, maintenance: 2000 };
    const facts = Object.fromEntries(Object.keys(vals).map(k => [k, { value: vals[k], source: 'DE', bySource: { DE: vals[k] } }]));
    const home = (id, name, over) => Object.assign({ id, slug: id, label: id, kind: 'sale', market: 'NYC', stage: 'Live', stage_source: 'Asana', version: 1, folder_state: 'linked', drive_folder: 'f/' + id, side: 'list',
      created_at: '2026-01-01T12:00:00Z', de_listing_id: '70' + id.slice(1), de: { price: 1000000, beds: 2, baths: 2, listingUrl: 'https://www.elliman.com/x/70' + id.slice(1), pageFactsAt: iso(NOW) }, match: { list: [] }, milestones: { listedOn: { on: dayAgo(20) } }, asana: { checklist: [] },
      core: Object.assign({ address: name, propertyType: 'Co-op', agentIds: ['katie-cook'], facts }, vals),
      scan: { scannedAt: '2026-12-21T17:00:00Z', pieces: { floorplan: [file('plan.pdf')], showsheet: [file('sheet.pdf')], photos: [file('1.jpg')] }, health: { counts: { photos: { usable: 9, raw: 0 } } } } }, over);
    const noSheet = { scan: { scannedAt: '2026-12-21T17:00:00Z', pieces: { floorplan: [file('plan.pdf')] }, health: { counts: { photos: { usable: 0, raw: 4 } } } } };
    const HOMES = () => rowsFor({ changes: [], properties: [
      home('m1', '1 Needs Rd', noSheet), home('m2', '2 Ready Rd'),
      home('m3', '3 Jersey Rd', Object.assign({ market: 'NJ', folder_state: 'unlinked', drive_folder: null, stage: 'Prep', de_listing_id: null, milestones: {} })),
      home('m4', '4 Contract Rd', { stage: 'In contract' }), home('m5', '5 House Rd', Object.assign({ dev_project_id: 'd1' }, noSheet)), home('m6', '<img src=x onerror="window.__xss=1">', noSheet),
      home('s1', '1 Sold Rd', { de_listing_id: '801', stage: 'Sold', milestones: { closedOn: { on: dayAgo(20), planned: false } } }), home('s2', '2 Sold Rd', { de_listing_id: '802', market: 'NJ', stage: 'Sold', milestones: { closedOn: { on: dayAgo(20), planned: false } } })],
      piece_requests: [{ property_id: 's1', tool: 'brochure', status: 'working' }] });
    const cardOf = page => page.evaluate(() => {
      const c = document.getElementById('makeCard'); if (!c) return null;
      const T = e => e ? e.textContent.replace(/\s+/g, ' ').trim() : null, rows = sel => [...c.querySelectorAll(sel + ' .mk-r')].map(r => [T(r.querySelector('.mk-n b')), T(r.querySelector('.mk-p')), T(r.querySelector('.mk-p b')), T(r.querySelector('.mk-f'))]);
      return { h: T(c.querySelector('h2')), when: T(c.querySelector('.mk-when')), make: rows('#makeList'), none: rows('#makeNone'), sold: rows('#makeSold'), open: [...c.querySelectorAll('details')].map(d => d.id + ':' + d.open) };
    });
    const taskLines = page => page.$$eval('#tlist .todo-i', els => els.map(e => e.textContent).filter(x => /Sold Rd/.test(x)).length);

    t = await open(browser, { rows: HOMES(), members: [SYDNEY], folded: true });
    let c = await cardOf(t.page);
    check('to make: what is needed, the next piece in bold, whether the facts can be used; a development\'s house is not here', c && c.make, [
      ['<img src=x onerror="window.__xss=1">', 'Photos (4 raw, none edited) · Showsheet', 'Photos (4 raw, none edited)', 'Facts match Elliman'],
      ['1 Needs Rd', 'Photos (4 raw, none edited) · Showsheet', 'Photos (4 raw, none edited)', 'Facts match Elliman'],
      ['3 Jersey Rd', 'No Drive folder linked, so its pieces can\'t be checked', null, 'Missing taxes · No Elliman listing linked: check the facts before printing']]);
    check('to make: nothing to make, and what sold listings still owe, both closed', c && [c.none, c.sold, c.open], [
      [['2 Ready Rd', null, null, 'Facts match Elliman'], ['4 Contract Rd', null, null, null]],
      [['1 Sold Rd', 'Brochure being made · Just Sold postcard not made', null, null], ['2 Sold Rd', 'Just Sold postcard not made', null, null]], ['makeNone:false', 'makeSold:false']]);
    check('to make: its heading, the day the folders were read, first on the board, and never folded', [c && c.h, c && c.when, await t.page.evaluate(() => { const e = document.getElementById('makeCard'); return [e === document.getElementById('board').firstElementChild, !!e.querySelector('.mk-r').offsetParent]; })],
      ['To make next', 'Folders last checked Dec 21' + (new Date(NOW).getFullYear() === 2026 ? '' : ', 2026'), [true, true]]);
    check('to make: a row is one link to the listing, and the card has no button of any kind', await t.page.evaluate(() => [document.querySelector('#makeList .mk-r').getAttribute('href'), document.querySelectorAll('#makeCard button, #makeCard input').length]), ['job/?listing=m6', 0]);
    check('to make: the sold lines are in one place, not on Tasks too', await taskLines(t.page), 0);
    check('to make: a name is text, and no page errors', [await t.page.evaluate(() => window.__xss || null), t.errors], [null, []]);
    await t.page.click('#makeNone summary');
    await t.page.fill('#wsSearch', 'zzzz');
    c = await cardOf(t.page);
    check('to make: the search does not cut it, and an opened list stays open', [c.make.length, c.open], [3, ['makeNone:true', 'makeSold:false']]);
    await t.page.fill('#wsSearch', '');
    await t.page.click('#mkt [data-v="NJ"]');
    c = await cardOf(t.page);
    check('to make: a market button cuts every list', [c.make.map(r => r[0]), c.none, c.sold.map(r => r[0])], [['3 Jersey Rd'], [], ['2 Sold Rd']]);
    await t.page.click('#mkt [data-v="FL"]');
    c = await cardOf(t.page);
    check('to make: a market with nothing says so, and names no day', [c.make, c.when, await text(t.page, '#makeCard .up-empty'), c.open], [[], null, 'Nothing to make right now.', []]);
    await t.page.click('#mkt [data-v=""]');
    check('to make: back to every market, the list opened before is still open', (await cardOf(t.page)).open, ['makeNone:true', 'makeSold:false']);
    const mktReads = t.urls.slice().sort();
    await t.ctx.close();
    /* a home Elliman's latest read didn't show: never "Facts match Elliman" (the rule is to-make.js's, the email's too) */
    const shown = (id, days) => ({ de_listing_id: id, kind: 'sale', feed: 'featured', property_id: 'x', gvc_listed: true, ignored: false, last_seen: iso(NOW - days * 864e5), raw: {} });
    t = await open(browser, { rows: Object.assign(HOMES(), { de_listings: [shown('701', 3), shown('702', 0), shown('706', 0)] }), members: [SYDNEY], folded: true });
    c = await cardOf(t.page);
    check('to make: a home gone from Elliman says the day it was last there, and only that one', [c.make.filter(r => r[0] === '1 Needs Rd').map(r => /^Last on Elliman's site [A-Z][a-z]{2} \d+(, \d{4})?, so check it's still for sale$/.test(r[3])), c.none.filter(r => r[0] === '2 Ready Rd').map(r => r[3]), t.errors],
      [[true], ['Facts match Elliman'], []]);
    await t.ctx.close();
    t = await open(browser, { rows: HOMES(), missing: ['de_listings'], members: [SYDNEY], folded: true });
    c = await cardOf(t.page);
    check('to make: that read failing leaves the card as it was', [c && c.make.length, c && c.make[1][3]], [3, 'Facts match Elliman']);
    await t.ctx.close();

    /* everyone else: no card, the sold lines on Tasks, and not one read more for marketing than for an admin */
    for (const [role, market, onTasks] of [['owner', null, 3], ['admin', null, 3], ['ops', 'NYC', 2], ['team', 'NYC', 0], ['shared', null, 0]]) {
      t = await open(browser, { rows: HOMES(), members: [{ name: 'Some One', initials: 'SO', role, market }] });
      check('to make: ' + role + ' has no card, and the board is as it was', [await t.page.$('#makeCard'), await t.page.evaluate(() => document.getElementById('board').firstElementChild.className), await taskLines(t.page), t.errors], [null, 'ov-cards', onTasks, []]);
      if (role === 'admin') check('to make: marketing reads what an admin reads, less the showings line, which is not theirs, and the day Elliman last showed each listing', mktReads.filter(u => !/de_listings\?select=de_listing_id,last_seen/.test(u)), t.urls.filter(u => !/kind=eq\.listing_showing|typed_showings|showing_feedback/.test(u)).sort());
      await t.ctx.close();
    }
    /* the card failing costs nothing else */
    for (const [how, o] of [['its script missing', { block: ['to-make.js'] }], ['a script it needs missing', { block: ['kit-track.js'] }],
      ['throwing', { init: ['document.addEventListener("DOMContentLoaded", function () { window.GVC_TOMAKE.lists = function () { throw new Error("x"); }; }); var k; Object.defineProperty(window, "GVC_TOMAKE", { configurable: true, get: function () { return k; }, set: function (v) { v.lists = function () { throw new Error("x"); }; k = v; } });'] }]]) {
      t = await open(browser, Object.assign({ rows: HOMES(), members: [SYDNEY] }, o));
      check('to make, ' + how + ': no card, the board stands, Tasks has the sold lines', [await t.page.$('#makeCard'), (await ovNames(t.page)).length > 0, await taskLines(t.page), t.errors], [null, true, 3, []]);
      await t.ctx.close();
    }
    /* under it, "Last 7 days" keeps its place above the jobs */
    { const R = HOMES(); R.changes = [{ id: 'x1', property_id: 'm2', at: iso(NOW - 864e5), field: 'stage', old_value: 'Prep', new_value: 'Live', source: 'Asana' }];
      t = await open(browser, { rows: R, members: [SYDNEY] });
      check('to make: the card, then the three cards, then the listings', await t.page.$$eval('#board > *', els => els.filter(e => !e.hidden).map(e => e.id || e.className)), ['makeCard', 'cards', 'card ov-list']);
      await t.ctx.close(); }
    /* a phone */
    t = await open(browser, { rows: HOMES(), members: [SYDNEY], viewport: { width: 375, height: 800 } });
    check('to make, a phone: no sideways scroll, every row and closed list tall enough to tap', await t.page.evaluate(() => [document.documentElement.scrollWidth <= 375, [...document.querySelectorAll('#makeList .mk-r, #makeCard summary')].every(e => e.getBoundingClientRect().height >= 44)]), [true, true]);
    await t.ctx.close();
  }

  /* ---------- R9 (D171): "Fix it here" on the Errors page (errors-fix.js, asana-fix.js, migration 0051) ---------- */
  if (part(15)) {
    const FX = require('../assets/js/asana-fix.js'), real = Date.now(), MATCH = '/workspace/match/', KC = FX.nyDay(real);
    const plus = n => FX.nyDay(real + n * 864e5), w = FX.words;
    const L = (code, values, over) => Object.assign({ code, key: code, text: 'The ' + code + ' line.', values, fixAt: 'Asana', who: ['Ann Example'], since: '2026-12-01' }, over || {});
    // one listing with a line of every kind; o: { list, days, prop, sw, writes }
    const RS = o => {
      o = o || {};
      const T = rowsFor({ dev_projects: [], pitches: [], asana_people: [] }), p = T.properties[0], f = {};
      FX.KEYS.forEach(k => { f[FX.asanaField(k)] = (o.days || {})[k] || null; });
      T.properties = [Object.assign(p, { stage: 'In contract', milestones: {}, checklist: null, match: { list: o.list || [], dismissed: {} } }, o.prop || {})];
      p.asana = Object.assign({}, p.asana, { fields: f }, o.asana || {});
      T.sync_state = T.sync_state.concat(o.sw === null ? [] : [Object.assign({ kind: 'fix-write', checked_at: iso(real), ok: true, detail: 'on:NYC' }, o.sw || {})]);
      T.asana_writes = o.writes || [];
      return T;
    };
    const OPS = { name: 'Ops Sample', initials: 'OP', role: 'ops', market: 'NYC', markets: ['NYC'] }, MKT = { name: 'Marketing Sample', initials: 'MS', role: 'marketing' };
    const see = (o, extra) => open(browser, Object.assign({ path: MATCH, rows: RS(o), init: ['window.__datesPollMs = 700;'], members: [(o && o.who) || { name: 'Owner Sample', initials: 'OS', role: 'owner' }] }, extra || {}));
    const li = k => '.mline[data-key="' + k + '"]', has = (pg, s) => pg.$$eval(s, e => e.length);
    const asks = x => x.writes.filter(y => /^POST ask_fix /.test(y)).map(y => JSON.parse(y.slice(13)));
    const form = (pg, k) => pg.$eval(li(k) + ' .fxf', f => f.hidden ? null : [[...f.querySelectorAll('.fxq')].map(x => x.textContent).join(''), [...f.querySelectorAll('.fxo')].map(x => x.querySelector('label').textContent.trim() + (x.querySelector('input[type="date"]') ? ' [date]' : '')), f.querySelector('[data-heresave]').textContent, f.querySelector('[data-heresave]').disabled]).catch(() => 'no form');
    const shot = async (pg, name) => { if (process.env.SHOTS) await pg.locator('#groups').screenshot({ path: require('path').join(process.env.SHOTS, name + '.png') }); };
    const P1 = set => [{ p_id: 'p1', p_set: set }];

    /* each line's form, and the one call it makes */
    const go = async (o, k, act) => {   // [the form, the calls, the line after]
      const x = await see(o); await x.page.click(li(k) + ' [data-here]');
      const f = await form(x.page, k); await shot(x.page, 'fix-1280-' + k.replace(/\W/g, '') + (o.tag || ''));
      if (act) await act(x.page, li(k)); await x.page.click(li(k) + ' [data-heresave]'); await x.page.waitForTimeout(150);
      const out = [f, asks(x), await text(x.page, li(k) + ' .mnote')]; if (x.errors.length) out.push(x.errors); await x.ctx.close(); return out;
    };
    const SAVING = 'Saving to Asana. This takes about a minute.';
    const date = (i, v) => (pg, l) => pg.fill(l + ' [data-herein="' + i + '"]', v);
    const Y = plus(-3), T5 = plus(20), T9 = plus(40);
    check('fix here: M9, a new end date', await go({ list: [L('M9', { expires: Y })], days: { exclusiveOn: '2026-01-05', exclusiveExpiresOn: Y } }, 'M9', date(0, T9)),
      [['', ['New end date [date]'], 'Save to Asana', true], P1({ exclusiveExpiresOn: { from: Y, to: T9 } }), SAVING]);
    check('fix here: M15, a new est. listing day, over the passed one', await go({ list: [L('M15', { estListingOn: Y })], days: { estListingOn: Y } }, 'M15', date(0, T9)),
      [['', ['New est. listing date [date]'], 'Save to Asana', true], P1({ estListingOn: { from: Y, to: T9 } }), SAVING]);
    { const r = await go({ list: [L('M15', { estListingOn: Y })], days: { estListingOn: Y } }, 'M15', date(0, plus(-1))), t = await go({ list: [L('M15', { estListingOn: Y })], days: { estListingOn: Y } }, 'M15', date(0, plus(0)));
      check('fix here: M15, a day that has passed too is not sent; today is', [r[1].length, t[1].length], [0, 1]); }
    check('fix here: M27 the same', (await go({ list: [L('M27', { expires: T5 })], days: { exclusiveExpiresOn: T5 } }, 'M27', date(0, T9)))[1], P1({ exclusiveExpiresOn: { from: T5, to: T9 } }));
    check('fix here: M34, two choices, nothing picked; typing the day picks it', await go({ list: [L('M34', { ccOn: Y })], days: { ccOn: Y } }, 'M34', date(1, T5)),
      [['', ['It closed on [date]', 'New expected closing [date]'], 'Save to Asana', true], P1({ ccOn: { from: Y, to: T5 } }), SAVING]);
    check('fix here: M33 with Contract closing empty: moved in one change', await go({ list: [L('M33', { closedOn: T5 })], days: { closedOn: T5 } }, 'M33'),
      [['', [], 'Move ' + w(T5) + ' to Contract closing', false], P1({ ccOn: { from: null, to: T5 }, closedOn: { from: T5, to: null } }), SAVING]);
    check('fix here: M33 with both filled: both dates, nothing picked, one change', await go({ tag: 'two', list: [L('M33', { closedOn: T5 })], days: { closedOn: T5, ccOn: T9 } }, 'M33', (pg, l) => pg.check(l + ' input[value="1"]')),
      [['Which day do you expect to close?', [w(T9) + ' (Contract closing now)', w(T5) + ' (Closed now)'], 'Save to Asana', true], P1({ ccOn: { from: T9, to: T5 }, closedOn: { from: T5, to: null } }), SAVING]);
    check('fix here: M33 with both filled, keeping Contract closing: Closed cleared, and that date must still be there', (await go({ list: [L('M33', { closedOn: T5 })], days: { closedOn: T5, ccOn: T9 } }, 'M33', (pg, l) => pg.check(l + ' input[value="0"]')))[1], P1({ closedOn: { from: T5, to: null }, ccOn: { from: T9, to: T9 } }));
    check('fix here: M33 on a rental: clear it, or the day it closed', (await go({ tag: 'rental', prop: { kind: 'rental' }, list: [L('M33', { closedOn: T5 })], days: { closedOn: T5 } }, 'M33', (pg, l) => pg.check(l + ' input[value="0"]')))
      .slice(0, 2), [['', ['Clear the date', 'It closed on [date]'], 'Save to Asana', true], P1({ closedOn: { from: T5, to: null } })]);
    check('fix here: M5, Closed, with Elliman\'s date to use', await go({ list: [L('M5', { asana: '2026-11-01', de: '2026-11-12' }, { key: 'M5:closedOn' })], days: { closedOn: '2026-11-01' } }, 'M5:closedOn', (pg, l) => pg.click(l + ' [data-hereuse]')),
      [['', ['Closed [date]'], 'Save to Asana', true], P1({ closedOn: { from: '2026-11-01', to: '2026-11-12' } }), SAVING]);
    check('fix here: M23, the one missing date', (await go({ list: [L('M23', { missing: 'CS Date' })] }, 'M23', date(0, Y)))[1], P1({ contractOn: { from: null, to: Y } }));
    check('fix here: M24, clears the dates it names', (await go({ prop: { stage: 'Live' }, list: [L('M24', { aoDate: '2026-10-01', csDate: '2026-10-20' })], days: { acceptedOfferOn: '2026-10-01', contractOn: '2026-10-20' } }, 'M24')).slice(0, 2),
      [['', [], 'Clear Offer accepted and Contract signed in Asana', false], P1({ acceptedOfferOn: { from: '2026-10-01', to: null }, contractOn: { from: '2026-10-20', to: null } })]);
    check('fix here: M26, Elliman\'s zip', (await go({ list: [L('M26', { asana: '10022', de: '10021' })], days: { zip: '10022' } }, 'M26')).slice(0, 2), [['', [], 'Use Elliman\'s zip, 10021', false], P1({ zip: { from: '10022', to: '10021' } })]);
    const URL_ = 'https://www.elliman.com/x/100-example';
    const zbox = async (pg, l) => pg.$eval(l + ' [data-herein]', i => [i.type, i.inputMode, i.maxLength, i.value, document.activeElement === i]);
    let zb = null;
    check('fix here: M43, Elliman\'s zip filled in, ready to save', (await go({ list: [L('M43', { de: '10021' })], days: { zip: null } }, 'M43', async (pg, l) => { zb = await zbox(pg, l); })).concat([zb]), [['', ['Zip'], 'Save to Asana', false], P1({ zip: { from: null, to: '10021' } }), SAVING, ['text', 'numeric', 5, '10021', true]]);
    check('fix here: M43 with no zip known: an empty box; Save waits for one, and Enter saves', await (async () => {
      const x = await see({ list: [L('M43', { de: null })], days: { zip: null } }), l = li('M43'), save = () => x.page.$eval(l + ' [data-heresave]', b => b.disabled);
      await x.page.click(l + ' [data-here]'); const a = [await zbox(x.page, l), await save()]; await shot(x.page, 'fix-1280-M43-empty');
      await x.page.fill(l + ' [data-herein]', '7701'); a.push(await save()); await x.page.press(l + ' [data-herein]', 'Enter'); a.push(await text(x.page, l + ' .msg'), asks(x).length);
      await x.page.fill(l + ' [data-herein]', '07701'); await x.page.press(l + ' [data-herein]', 'Enter'); await x.page.waitForTimeout(150); a.push(asks(x), x.errors); await x.ctx.close(); return a;
    })(), [['text', 'numeric', 5, '', true], true, false, 'A zip is five digits.', 0, P1({ zip: { from: null, to: '07701' } }), []]);
    check('fix here: M43 where the records disagree: an empty box that says why, and Save waits', await (async () => {
      const x = await see({ list: [L('M43', { de: '10021', disagree: ['10021', '10022'] })], days: { zip: null } }), l = li('M43'); await x.page.click(l + ' [data-here]');
      const a = [await zbox(x.page, l), await x.page.$eval(l + ' [data-heresave]', b => b.disabled), /Our records disagree about this zip, so the box is blank/.test(await text(x.page, l + ' .fxn')), x.errors]; await shot(x.page, 'fix-1280-M43-disagree'); await x.ctx.close(); return a;
    })(), [['text', 'numeric', 5, '', true], true, true, []]);
    check('fix here: M43 while the switch is off: Fix in Asana only', await (async () => { const x = await see({ list: [L('M43', { de: '10021' })], days: { zip: null }, sw: null }); const v = [await has(x.page, '[data-here]'), await x.page.$$eval(li('M43') + ' .act > *', e => e[0].textContent.trim())]; await x.ctx.close(); return v; })(), [0, 'Fix in Asana ↗']);
    check('fix here: M7, the Elliman link', (await go({ list: [L('M7', { field: 'Elliman Link', paste: URL_ }, { key: 'M7:elliman' })] }, 'M7:elliman')).slice(0, 2), [['', [], 'Put the Elliman link in Asana', false], P1({ listingUrl: { from: null, to: URL_ } })]);

    /* what every form says: where it is saved */
    const says = async (o, k) => { const x = await see(o); await x.page.click(li(k) + ' [data-here]'); const v = await x.page.$$eval(li(k) + ' .fxn', e => e.map(y => y.textContent)); await x.ctx.close(); return v; };
    const WHERE = 'Saved in Asana, on this listing\'s task.';
    check('fix here: every form says where it is saved, the one-button ones too; the two closing days say Closed goes either way',
      [await says({ list: [L('M26', { asana: '10022', de: '10021' })], days: { zip: '10022' } }, 'M26'), await says({ list: [L('M33', { closedOn: T5 })], days: { closedOn: T5, ccOn: T9 } }, 'M33'), (await says({ list: [L('M9', { expires: Y })], days: { exclusiveExpiresOn: Y } }, 'M9'))[0]],
      [[WHERE], ['Closed is cleared either way. ' + WHERE], WHERE]);

    /* the line itself */
    const M9 = { list: [L('M9', { expires: Y })], days: { exclusiveExpiresOn: Y } }, VAL = { exclusiveExpiresOn: { from: Y, to: T9 } };
    const wr = (status, over) => Object.assign({ id: 'fw1', property_id: 'p1', field: 'fix', asana_field: 'Dates and links', value: VAL, status, error: null, seen: null, asked_at: iso(real - 60e3), done_at: status === 'done' ? iso(real - 30e3) : null }, over || {});
    t = await see(M9); let p = t.page;
    check('fix here: one button, in few words; "Fix in Asana" and the check\'s own words are behind the dots', await p.$eval(li('M9'), l => [[...l.querySelectorAll('.act > .b')].map(x => x.textContent.trim()), l.querySelector('.ovf-m .link').textContent.trim(), l.querySelector('.ovf').open]), [['Fix it here'], 'Fix in Asana ↗', false]);
    await p.click(li('M9') + ' [data-here]');
    check('fix here: the way out is a link to the listing', await p.$eval(li('M9') + ' .fxn a', a => [a.textContent, a.getAttribute('href')]), ['take it off the market on its page', '../job/?listing=100-example-st-residence-4a']);
    await p.fill(li('M9') + ' [data-herein]', '2025-01-01'); await p.fill(li('M9') + ' [data-herein]', '2050-01-01'); await p.click(li('M9') + ' [data-heresave]');
    check('fix here: a date that can\'t be right is said on the line, nothing sent', [await text(p, li('M9') + ' .msg'), asks(t).length], ['Check the year for Exclusive ends: Jan 1, 2050.', 0]);
    { const WF = require('../assets/js/asana-fix.js'), far = WF.nyDay(real - 300 * 864e5), go = li('M9') + ' [data-heresave]';
      await p.fill(li('M9') + ' [data-herein]', far); await p.dblclick(go); const q = [await text(p, li('M9') + ' .msg'), await text(p, go), asks(t).length];
      await p.fill(li('M9') + ' [data-herein]', T9);
      check('fix here: a year that may be a slip is asked about, a double press is not a yes, and another day takes the question away', [q, await text(p, li('M9') + ' .msg'), await text(p, go)], [['Is the year right? Exclusive ends: ' + WF.words(far) + '.', 'Yes, save it', 0], '', 'Save to Asana']);
      const y = await see(M9), q2 = y.page; await q2.click(li('M9') + ' [data-here]'); await q2.fill(li('M9') + ' [data-herein]', far); await q2.click(go); await q2.waitForTimeout(700); await q2.click(go); await q2.waitForSelector(li('M9') + ' .fxs');
      check('fix here: a yes sends that very day, once', asks(y).length, 1); check('fix here: and it is the day that was asked about', JSON.stringify(asks(y)).indexOf(far) !== -1, true); await y.ctx.close(); }
    await p.keyboard.press('Escape');
    check('fix here: Escape shuts it and the focus is back on the button', [await form(p, 'M9'), await p.evaluate(() => document.activeElement.hasAttribute('data-here'))], [null, true]);
    await p.click(li('M9') + ' [data-here]'); await p.fill(li('M9') + ' [data-herein]', T9); await p.click(li('M9') + ' [data-heresave]'); await p.waitForSelector(li('M9') + ' .fxs');
    check('fix here: saved: the line stays in place with the words, no button, the focus on them, and no claim is written', [await text(p, li('M9') + ' .mnote'), await has(p, li('M9') + ' [data-here]'), await p.evaluate(() => document.activeElement.className), t.writes.filter(x => /match_claims/.test(x)).length],
      [SAVING, 0, 'fxs', 0]);
    await shot(p, 'fix-1280-waiting');
    await t.ctx.close();
    t = await see(Object.assign({ writes: [wr('waiting')] }, M9));
    check('fix here: the waiting line is there after a reload', [await text(t.page, li('M9') + ' .mnote'), await has(t.page, li('M9') + ' [data-here]')], [SAVING, 0]);
    // read back: the page loads again, and the line, judged afresh, is gone
    const rows = RS(Object.assign({ writes: [wr('done')] }, M9)); await t.ctx.close();
    t = await see(null, { rows }); p = t.page;
    check('fix here: done, not read back yet', await text(p, li('M9') + ' .mnote'), 'Asana has it. This page catches up in a minute or two.');
    rows.properties[0].asana = Object.assign({}, rows.properties[0].asana, { fields: Object.assign({}, rows.properties[0].asana.fields, { [FX.asanaField('exclusiveExpiresOn')]: T9 }) }); rows.properties[0].match = { list: [], dismissed: {} };
    await p.waitForFunction(() => !document.querySelector('.mline[data-key="M9"]'));
    check('fix here: read back: the line goes', [await has(p, '.mline[data-id="p1"]'), t.errors], [0, []]);
    await t.ctx.close();
    const line = async over => { const x = await see(Object.assign({ writes: [wr('failed', over)] }, M9)); const v = [await text(x.page, li('M9') + ' .mnote'), await has(x.page, li('M9') + ' [data-here]')]; await x.ctx.close(); return v; };
    check('fix here: failed, and unsure', [await line({ error: FX.SAY.busy }), await line({ error: FX.SAY.maybe })],
      [['Asana could not be updated: Asana is busy. Try again in a few minutes. Nothing changed.', 1], ['Asana did not answer. Check Asana before trying again.', 1]]);
    check('fix here: M43 after a save that failed: an empty box beside what was asked for, and Save waits for it', await (async () => {
      const x = await see({ writes: [wr('failed', { value: { zip: { from: null, to: '07702' } }, error: FX.SAY.busy })], list: [L('M43', { de: '10021' })], days: { zip: null } }), l = li('M43'), off = () => x.page.$eval(l + ' [data-heresave]', b => b.disabled);
      await x.page.click(l + ' [data-here]'); const a = [await zbox(x.page, l), await text(x.page, l + ' .fxu'), await off()];
      await x.page.click(l + ' [data-hereuse]'); a.push(await off()); await x.page.click(l + ' [data-heresave]'); await x.page.waitForTimeout(150); a.push(asks(x), x.errors); await x.ctx.close(); return a;
    })(), [['text', 'numeric', 5, '', true], 'You asked for 07702. Use it', true, false, P1({ zip: { from: null, to: '07702' } }), []]);
    // a failure is never sent again by itself: the ordinary button, the reason above it, and the form with what Asana holds and what was asked for
    for (const [what, w0] of [['failed', { status: 'failed', error: FX.SAY.busy }], ['waited too long', { status: 'waiting', asked_at: new Date(real - 11 * 60e3).toISOString() }]]) {
      t = await see(Object.assign({ writes: [wr(w0.status, w0)] }, M9)); p = t.page;
      const was = [await has(p, li('M9') + ' [data-heredo]'), await text(p, li('M9') + ' .mnote')]; await p.click(li('M9') + ' [data-here]');
      check('fix here: ' + what + ': no second button; the form has both dates under the reason, nothing sent', [was[0], await text(p, li('M9') + ' .mnote') === was[1], await text(p, li('M9') + ' .fxu'), asks(t).length], [0, true, 'Asana has ' + w(Y) + '. You asked for ' + w(T9) + '. Use it', 0]);
      await p.click(li('M9') + ' [data-hereuse]'); await p.click(li('M9') + ' [data-heresave]'); await p.waitForTimeout(150);
      check('fix here: ' + what + ': saved again from the form', asks(t), P1(VAL)); await t.ctx.close();
    }
    // the exclusive's start saved a minute ago is known on the end date's line
    t = await see({ list: [L('M9', { expires: Y })], days: { exclusiveOn: plus(45), exclusiveExpiresOn: Y }, writes: [wr('done', { value: { exclusiveOn: { from: plus(45), to: '2026-01-05' } } })] }); p = t.page;
    await p.click(li('M9') + ' [data-here]'); await p.fill(li('M9') + ' [data-herein]', T9); await p.click(li('M9') + ' [data-heresave]'); await p.waitForTimeout(150);
    check('fix here: the end date is judged by the start saved a minute ago', asks(t), P1(VAL)); await t.ctx.close();
    // Contract closing holds the day already, from a save not read back yet
    t = await see({ list: [L('M33', { closedOn: T5 })], days: { closedOn: T5 }, writes: [wr('failed', { id: 'b', error: FX.SAY.busy, value: { closedOn: { from: T5, to: null }, ccOn: { from: T5, to: T5 } } }), wr('done', { id: 'a', value: { ccOn: { from: null, to: T5 } } })] }); p = t.page;
    await p.click(li('M33') + ' [data-here]'); await p.click(li('M33') + ' [data-heresave]'); await p.waitForTimeout(150);
    check('fix here: M33, moved to a day Contract closing holds already: it must still be there', asks(t), P1({ closedOn: { from: T5, to: null }, ccOn: { from: T5, to: T5 } })); await t.ctx.close();
    // the zip saved in Facts since the failure, not read back yet: that is what the line is about, and the older one can't be sent
    { const Z = { list: [L('M26', { asana: '10001', de: '10002' })], days: { zip: '10001' } }, bad = wr('failed', { id: 'b', error: FX.SAY.busy, asked_at: iso(real - 5 * 60e3), value: { zip: { from: '10001', to: '10002' } } }), good = s_ => wr(s_, { id: 'c', field: 'zip', value: '10003', seen: { v: '10001' } });
      const at = async writes => { const x = await see(Object.assign({ writes }, Z)); const v = [await text(x.page, li('M26') + ' .mnote'), await has(x.page, li('M26') + ' [data-here]')]; await x.ctx.close(); return v; };
      check('fix here: a zip that failed, then saved in Facts: our newer save is shown and the button waits for it', [await at([bad]), await at([good('waiting'), bad]), await at([good('done'), bad])],
        [['Asana could not be updated: Asana is busy. Try again in a few minutes. Nothing changed.', 1], [SAVING, 0], ['Asana has it. This page catches up in a minute or two.', 0]]); }
    // Asana had something newer: Look again waits for it, then the form opens with both
    const S = plus(10), nr = RS(Object.assign({ writes: [wr('failed', { error: FX.SAY.changed, seen: { exclusiveExpiresOn: S } })] }, M9));
    t = await see(null, { rows: nr }); p = t.page; await p.click(li('M9') + ' [data-heredo]');
    check('fix here: Look again waits first', [await text(p, li('M9') + ' .mnote'), await form(p, 'M9')], ['Reading Asana\'s new date…', null]);
    nr.properties[0].asana = Object.assign({}, nr.properties[0].asana, { fields: Object.assign({}, nr.properties[0].asana.fields, { [FX.asanaField('exclusiveExpiresOn')]: S }) });
    await p.waitForSelector(li('M9') + ' .fxf:not([hidden])');
    check('fix here: then the form, with Asana\'s date and theirs, nothing sent', [await text(p, li('M9') + ' .fxu'), asks(t).length], ['Asana has ' + w(S) + '. You asked for ' + w(T9) + '. Use it', 0]);
    await t.ctx.close();
    t = await see(M9, { refuseFix: 'busy' }); p = t.page; await p.click(li('M9') + ' [data-here]'); await p.fill(li('M9') + ' [data-herein]', T9); await p.click(li('M9') + ' [data-heresave]'); await p.waitForTimeout(150);
    check('fix here: refused by the database: said on the line, the form keeps the date', [await text(p, li('M9') + ' .msg'), await p.$eval(li('M9') + ' [data-herein]', i => i.value)], ['Asana is being updated for this listing right now. Try again in a few minutes.', T9]);
    const at = pg => pg.evaluate(() => { const a = document.activeElement; return ['data-heresave', 'data-heredo', 'data-herein'].filter(n => a.hasAttribute(n))[0] || a.tagName; });
    check('fix here: refused: the focus is back on Save', await at(p), 'data-heresave');
    await t.ctx.close();
    t = await see(M9); p = t.page; await p.click(li('M9') + ' [data-here]'); await p.focus(li('M9') + ' [data-herein]'); await p.keyboard.press('Enter');
    const none = [await form(p, 'M9').then(f => f && f[3]), asks(t).length];
    await p.fill(li('M9') + ' [data-herein]', T9); await p.keyboard.press('Enter'); await p.waitForSelector(li('M9') + ' .fxs');
    check('fix here: Enter in a date box does nothing while Save is off, then saves once', [none, asks(t)], [[true, 0], P1(VAL)]);
    await t.ctx.close();

    /* the lines and people without it */
    const NONE = ['M1', 'M2', 'M14', 'M28', 'M3', 'M4', 'M22', 'M11', 'M17', 'M30', 'M31', 'M32', 'M10', 'M21'].map(c => L(c, {})).concat([L('M7', { paste: 'https://drive.google.com/x' }, { key: 'M7:drive' })]);
    t = await see({ list: NONE });
    check('fix here: no button on the lines it can\'t answer', [await has(t.page, '[data-here]'), await has(t.page, '#groups .mline') > 10], [0, true]); await t.ctx.close();
    const n = async (o, extra) => { const x = await see(Object.assign({}, M9, o), extra); const v = await has(x.page, '[data-here]') + (await has(x.page, '.fxs')); await x.ctx.close(); return v; };
    check('fix here, the app gone quiet: one line at the top says why, and the line keeps Fix in Asana; no such line with the switch on or off, or for marketing', await (async () => {
      const q = async o => { const x = await see(Object.assign({ list: [L('M9', { expires: plus(-3) })], days: { exclusiveOn: '2026-01-05', exclusiveExpiresOn: plus(-3) } }, o)); const r = [await visible(x.page, '#awayNote') ? await text(x.page, '#awayNote') : null, await has(x.page, '[data-here]'), /Fix in Asana/.test(await text(x.page, li('M9')))]; if (process.env.SHOTS && o.sw) await x.page.screenshot({ path: process.env.SHOTS + '/away-errors.png' }); const e = x.errors.slice(); await x.ctx.close(); return e.length ? e : r; }, OLD = iso(real - 16 * 60e3);
      return [await q({ sw: { checked_at: OLD } }), (await q({}))[0], (await q({ sw: { detail: 'off', checked_at: OLD } }))[0], (await q({ who: MKT, sw: { checked_at: OLD } }))[0]]; })(),
      [['Matt\'s computer hasn\'t checked in, so dates, zips and Elliman links can\'t be fixed from here right now. Reload this page in a few minutes, or use Fix in Asana.', 0, true], null, null, null]);
    check('fix here: an ops manager in their market has it; marketing, off, unsaid, stale and another market do not',
      [await n({ who: OPS }), await n({ who: MKT }), await n({ sw: { detail: 'off' } }), await n({ sw: null }), await n({ sw: { checked_at: iso(real - 16 * 60e3) } }), await n({ sw: { detail: 'on:NJ' } })], [1, 0, 0, 0, 0, 0]);
    check('fix here: not on a home still under its development', await n({ prop: { dev_project_id: 'd9', stage: 'Prep' }, asana: { section: '🏗️TJ New Dev' } }), 0);
    // a blank Listing Status on a home still under its development: the one change it takes (0068)
    t = await see({ prop: { dev_project_id: 'd9', stage: 'Prep', market: 'NJ' }, asana: { section: '🏗️TJ New Dev' }, sw: { detail: 'on:NYC,NJ' }, list: [L('M10', { missing: ['Listing Status'] })] }); p = t.page;
    check('fix here: a blank Listing Status has its button', await has(p, li('M10') + ' [data-here]'), 1);
    await p.click(li('M10') + ' [data-here]'); if (await has(p, li('M10') + ' .fxf:not([hidden]) [data-heresave]')) await p.click(li('M10') + ' [data-heresave]'); await p.waitForTimeout(150);
    check('fix here: ...which asks for that status alone', [asks(t), t.errors], [P1({ listingStatus: { from: null, to: 'TJ New Dev' } }), []]); await shot(p, 'fix-status'); await t.ctx.close();
    { // two homes on one development: each line says which house it is, short words or not, and each button asks for its own
      const T = RS({ prop: { dev_project_id: 'd9', stage: 'Prep', market: 'NJ', label: '304 Sample Ln' }, asana: { section: '🏗️TJ New Dev' }, sw: { detail: 'on:NYC,NJ' }, list: [L('M10', { missing: ['Listing Status'] })] }), one = T.properties[0];
      T.properties.push(Object.assign(JSON.parse(JSON.stringify(one)), { id: 'p1b', slug: '304-sample-ln-house-2', label: '304 Sample Ln - House 2', asana_gid: '9902', asana: Object.assign({}, one.asana, { gid: '9902' }), core: Object.assign({}, one.core, { address: '304 Sample Ln', unit: 'House 2' }) }));
      one.core = Object.assign({}, one.core, { address: '304 Sample Ln', unit: '' }); T.dev_projects = [{ id: 'd9', slug: '304-sample-ln', label: '304 Sample Ln', market: 'NJ', house_listing_id: 'p1', facts: { homes: 2 }, milestones: {} }];
      t = await see(null, { rows: T }); p = t.page; const l2 = '.mline[data-id="p1b"]';
      check('fix here: two homes on one development each say which house they are', (await p.$$eval('.mline[data-key="M10"] [data-here]', b => b.map(x => x.closest('.mline').textContent))).map(s => (/House \d: No Listing Status in Asana/.exec(s) || [''])[0]).sort(), ['House 1: No Listing Status in Asana', 'House 2: No Listing Status in Asana']);
      await p.click(l2 + ' [data-here]'); await p.click(l2 + ' [data-heresave]'); await p.waitForTimeout(150);
      check('fix here: ...and House 2\'s button asks for House 2', [asks(t), t.errors], [[{ p_id: 'p1b', p_set: { listingStatus: { from: null, to: 'TJ New Dev' } } }], []]); await t.ctx.close();
    }
    check('fix here: the page loads as today when its two reads fail', await (async () => { const x = await see(M9, { missing: ['asana_writes', 'sync_state'] }); const v = [await has(x.page, li('M9')), await has(x.page, '[data-here]'), x.errors]; await x.ctx.close(); return v; })(), [1, 0, []]);

    /* View as */
    t = await see(Object.assign({ writes: [] }, M9), { init: ['window.__datesPollMs = 700; sessionStorage.setItem("gvc.viewas", "ops-nyc");'] }); p = t.page;
    check('fix here: View as: drawn disabled, "Preview only"', [await p.$eval('[data-here]', b => b.disabled), await text(p, li('M9') + ' .pre')], [true, 'Preview only']);
    await p.evaluate(() => { const b = document.querySelector('[data-here]'); b.disabled = false; b.click(); });
    check('fix here: View as: a forced click opens and sends nothing', [await has(p, '.fxf'), asks(t).length, t.errors], [0, 0, []]);
    await t.ctx.close();
    t = await see(Object.assign({ writes: [wr('failed', { error: FX.SAY.changed, seen: { exclusiveExpiresOn: plus(10) } })] }, M9), { init: ['sessionStorage.setItem("gvc.viewas", "ops-nyc");'] }); p = t.page;
    await p.evaluate(() => { const b = document.querySelector('[data-heredo]'); b.disabled = false; b.click(); });
    check('fix here: View as: nor a forced Look again', [asks(t).length, await has(p, '.fxf')], [0, 0]); await t.ctx.close();

    /* a phone */
    t = await see(Object.assign({ writes: [wr('failed', { error: FX.SAY.changed, seen: { exclusiveExpiresOn: plus(10) } })] }, M9), { viewport: { width: 390, height: 844 } }); p = t.page;
    check('fix here: phone: "Fix it here" is 44 px, and so is "Look again", which leaves the sentence\'s lines as they were', await p.$eval(li('M9'), l => {
      const n = l.querySelector('.mnote'), b = n.querySelector('[data-heredo]'), tall = b.getBoundingClientRect().height, was = n.getBoundingClientRect().height;
      b.style.cssText = 'display:inline;min-height:0;margin:0;padding:0';
      return [l.querySelector('[data-here]').getBoundingClientRect().height >= 44, tall >= 44, Math.abs(n.getBoundingClientRect().height - was) <= 1]; }), [true, true, true]);
    await shot(p, 'fix-390-failed'); await t.ctx.close();
    for (const [tag, o, k] of [['two', { list: [L('M33', { closedOn: T5 })], days: { closedOn: T5, ccOn: T9 } }, 'M33'], ['M34', { list: [L('M34', { ccOn: Y })], days: { ccOn: Y } }, 'M34'], ['M9', M9, 'M9'], ['M43', { list: [L('M43', { de: null }, { text: 'Asana has no zip code for this listing.' })], days: { zip: null } }, 'M43']]) {
      t = await see(o, { viewport: { width: 390, height: 844 } }); p = t.page; await p.click(li(k) + ' [data-here]');
      check('fix here: phone, ' + tag + ': stacked, full width, 44 px targets, nothing sideways', await p.$eval(li(k) + ' .fxf', f => { const r = f.getBoundingClientRect();
        return [[...f.querySelectorAll('.inp, button')].every(e => { const x = e.getBoundingClientRect(); return x.height >= 44 && (e.classList.contains('lnk') || x.width >= r.width - 2); }), [...f.querySelectorAll('.fxr')].every(e => e.getBoundingClientRect().height >= 44), document.documentElement.scrollWidth <= innerWidth]; }), [true, true, true]);
      await shot(p, 'fix-390-' + tag); await t.ctx.close();
    }
  }

  /* ---------- a home for sale and for rent at once: "Also for rent" on the Overview, Resell and the search ---------- */
  if (part(16)) {
    const both = (o, sr) => {
      const R = rowsFor({ de_listings: [Object.assign({ de_listing_id: '9301', kind: 'rental', feed: 'featured', property_id: 'p1', last_seen: iso(NOW - 864e5), raw: { price: 4000, status: 'Active', listingUrl: 'https://www.elliman.com/listing/sample/9301' } }, o)] });
      Object.assign(R.properties[0], { stage: 'Accepted offer', asana: Object.assign({}, R.properties[0].asana, { section: '🔵 Accepted Offer/Attorney Review', fields: { 'Sale/Rent': sr || 'For Sale or Rent' } }) });
      return R;
    };
    const asked = t => t.urls.filter(u => /de_listings/.test(u)).length;
    const see = async o => { const t = await open(browser, Object.assign({ rows: both() }, o)); if (t.page.viewportSize().width === 390) await t.page.click('#chips [data-f="all"]'); t.metas = await t.page.$$eval('#jobs .pj', e => e.filter(x => /Also for rent/.test(x.textContent)).map(x => [x.querySelector('.pj-n b').textContent, x.querySelector('.pj-m').textContent])); return t; };
    const ONE = [['100 Example St 4A', 'NYC, $4,500,000, 4 bed, 4 bath, Testville, Also for rent']];
    const katie = [{ name: 'Katie Cook', initials: 'KC', role: 'team', market: 'NYC' }], marli = [{ name: 'Marli Silver', initials: 'MS', role: 'team', market: 'NJ' }];

    t = await see();
    check('also for rent, Overview: said once, among the small words, beside the sale\'s own price', [t.metas, asked(t), t.writes, t.errors], [ONE, 1, [], []]);
    check('also for rent, Overview: the count of jobs is the same', await t.page.$$eval('#jobs .pj', e => e.filter(x => /100 Example/.test(x.textContent)).length), 1);
    await t.page.click('#wsSearchBtn'); await t.page.fill('#wsSearchGlobal', 'example st'); await t.page.waitForTimeout(400);
    check('also for rent, search on the Overview: the same words, and no read of its own', [await t.page.$$eval('#wsSearchRes a', e => e.filter(x => /100 Example/.test(x.textContent)).map(x => x.querySelector(':scope > small').textContent)), asked(t)], [['NYC · Accepted offer · Also for rent'], 1]);
    await t.ctx.close();
    t = await see({ members: katie });
    check('also for rent, Overview: an agent who sees the listing', [t.metas.length, asked(t), t.errors], [1, 1, []]);
    await t.ctx.close();
    const R = both(); R.properties[2].kind = 'rental';
    t = await see({ members: marli, rows: R });
    check('also for rent, Overview: an agent with no listing it could apply to asks for nothing', [t.metas, asked(t), t.errors], [[], 0, []]);
    await t.ctx.close();
    for (const [why, o] of [['the read failed', { missing: ['de_listings'] }], ['last seen 8 days ago', { rows: both({ last_seen: iso(NOW - 8 * 864e5) }) }], ['marked Not ours', { rows: both({ ignored: true }) }],
      ['the rental is under contract', { rows: both({ raw: { price: 4000, status: 'ActiveUnderContract' } }) }], ['the rental is pending', { rows: both({ raw: { price: 4000, status: 'Pending' } }) }]]) {
      t = await see(o);
      check('also for rent, Overview: nothing when ' + why, [t.metas, await visible(t.page, '#board'), t.errors], [[], true, []]);
      await t.ctx.close();
    }
    // loaded again on the same page (after a sync): a failed read keeps the words, a read that finds no rental takes them away
    const R2 = both(), gone = [];
    t = await see({ rows: R2, missing: gone, drive: true, syncResult: { ok: true } });
    t.page.on('dialog', d => d.accept());
    const again = async () => { const n = asked(t); await t.page.click('#wsSync'); for (let i = 0; i < 50 && asked(t) === n; i++) await t.page.waitForTimeout(100); await t.page.waitForTimeout(400);
      return [await t.page.$$eval('#jobs .pj', e => e.filter(x => /Also for rent/.test(x.textContent)).length), asked(t) - n]; };
    gone.push('de_listings');
    const failed = await again();
    gone.pop(); R2.de_listings = [];
    check('also for rent, Overview loaded again: a failed read keeps the words, an empty one takes them away', [t.metas.length, failed, await again(), t.errors], [1, [1, 1], [0, 1], []]);
    await t.ctx.close();
    for (const width of [1280, 390]) {
      t = await see({ viewport: { width, height: 844 } });
      check('also for rent, Overview at ' + width + ': seen once, no sideways scroll', await t.page.evaluate(() => [[...document.querySelectorAll('#jobs .pj-m')].filter(e => e.getClientRects().length && /Also for rent/.test(e.textContent)).length, document.documentElement.scrollWidth <= innerWidth + 1]), [1, true]);
      if (width === 1280) check('also for rent, Overview: neither the town nor the words are cut off', await t.page.$eval('#jobs a.pj[href*="100-example"] .pj-m', e => e.scrollHeight <= e.clientHeight + 1), true);
      if (process.env.SHOTS) await t.page.screenshot({ path: process.env.SHOTS + '/overview-' + width + '.png', fullPage: true });
      await t.ctx.close();
      t = await open(browser, { path: '/workspace/jobs/', rows: both(), viewport: { width, height: 844 } });
      check('also for rent, Resell at ' + width + ': under the name, one row', [await t.page.$$eval('#rows td.nm', e => e.filter(x => /100 Example/.test(x.textContent)).map(x => x.querySelector(':scope > small').textContent)), asked(t), await t.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), t.errors], [['Testville · Also for rent'], 1, true, []]);
      if (process.env.SHOTS) await t.page.screenshot({ path: process.env.SHOTS + '/resell-' + width + '.png', fullPage: true });
      await t.ctx.close();
      // Asana has the home as For Rent, so the deal is the rental's
      t = await see({ rows: both({}, 'For Rent'), viewport: { width, height: 844 } });
      check('the offer is on the rental, Overview at ' + width + ': seen once, not cut off, no sideways scroll', await t.page.evaluate(() => { const on = [...document.querySelectorAll('#jobs .pj-m')].filter(e => e.getClientRects().length && /The offer is on the rental/.test(e.textContent));
        return [on.length, on.every(e => e.scrollHeight <= e.clientHeight + 1 && e.scrollWidth <= e.clientWidth + 1), document.documentElement.scrollWidth <= innerWidth + 1, /Also for rent/.test(document.querySelector('#jobs').textContent)]; }), [1, true, true, false]);
      if (process.env.SHOTS) await t.page.screenshot({ path: process.env.SHOTS + '/onrental-' + width + '.png', fullPage: true });
      await t.ctx.close();
    }
  }

  /* ---------- the quiet word on a job that hasn't moved (stuck.js; Matt, 2026-12-22) ---------- */
  if (part(17)) {
    const at = n => iso(Date.parse(require('../assets/js/stuck.js').day(iso(NOW)) + 'T17:00:00Z') - n * 864e5)   /* noon in New York, n days back */, on = n => at(n).slice(0, 10);
    const P = (id, address, stage, made, over) => Object.assign({ id, slug: id, label: address, kind: 'sale', market: 'NYC', stage, version: 1, created_at: at(made), core: { address }, de_listing_id: 'd' + id, folder_state: 'linked', drive_folder: 'v' }, over);
    const KATIE = [{ name: 'Katie Cook', initials: 'KC', role: 'team', market: 'NYC', markets: ['NYC'] }];
    const SR = () => rowsFor({
      properties: [P('s1', '1 Still St', 'Prep', 70, { core: { address: '1 Still St', agentIds: ['katie-cook'] } }), P('s2', '2 Still St', 'Live', 200, { core: { address: '2 Still St', originalPrice: 5, price: 5 }, milestones: { listedOn: { on: on(150), planned: false } } }), P('s3', '3 Moved St', 'Live', 200), P('s4', '4 New St', 'Prep', 10),
        P('s5', '5 Jersey Rd', 'Live', 95, { market: 'NJ', core: { address: '5 Jersey Rd', originalPrice: 5, price: 5 } })],
      pitches: [{ id: 'q9', slug: 'q9', label: '9 Pitch St', market: 'NYC', outcome: 'open', created_at: at(33), folder_state: 'linked', drive_folder: 'z' }],
      dev_projects: [{ id: 'd9', slug: 'd9', label: 'Still Towers', market: 'NJ', status: 'active', milestones: { agreement: { done: true, on: on(80) } }, facts: {}, overview: {}, folder_state: 'linked', drive_folder: 'v', version: 1 }],
      changes: [{ id: 'k1', property_id: 's2', at: at(100), field: 'price', old_value: 2, new_value: 1, source: 'DE' }, { id: 'k2', property_id: 's3', at: at(4), field: 'stage', old_value: 'Prep', new_value: 'Live', source: 'Asana' }]
    });
    const words = page => page.$$eval('#jobs a.pj', els => els.map(e => [e.querySelector('.pj-n b').textContent.trim(), (e.querySelector('.pj-q') || {}).textContent || '']).sort());
    t = await open(browser, { rows: SR() });
    const all = [['1 Still St', '70 days in Prep'], ['2 Still St', 'No change in 100 days'], ['3 Moved St', ''], ['4 New St', ''], ['5 Jersey Rd', 'No change in 95 days'], ['9 Pitch St', 'No change in 33 days'], ['Still Towers', 'No change in 80 days']];
    check('not moved: each kind\'s own words, and nothing on one that moved', await words(t.page), all);
    check('not moved: never an error, in no count, and in the page\'s quiet colour', await t.page.evaluate(() => { const q = document.querySelector('.pj-q'), m = document.querySelector('.pj-m'); return [document.querySelectorAll('.pj-e, .pj-w').length, !!q.querySelector('i, svg'), getComputedStyle(q).color === getComputedStyle(m).color, getComputedStyle(q).fontWeight === getComputedStyle(m).fontWeight]; }), [0, false, true, true]);
    check('not moved: one read of its own, capped, and nothing written', [t.urls.filter(u => /field\.in\.\(price,rent\)/.test(u)), t.writes, t.errors], [['GET /rest/v1/changes?select=property_id,pitch_id,at,field,old_value&or=(field.in.(price,rent),field.is.null)&order=at.desc&limit=1000'], [], []]);
    if (process.env.SHOTS) await t.page.screenshot({ path: process.env.SHOTS + '/stuck-1280.png', fullPage: true });
    await t.ctx.close();
    t = await open(browser, { rows: SR(), viewport: { width: 375, height: 800 } });
    check('not moved, on a phone: seen, and no sideways scroll', [await t.page.isVisible('.pj-q'), await t.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)], [true, true]);
    if (process.env.SHOTS) await t.page.screenshot({ path: process.env.SHOTS + '/stuck-375.png', fullPage: true });
    await t.ctx.close();
    t = await open(browser, { rows: SR(), members: KATIE });
    check('not moved: an agent sees it on the rows they have, no others', (await words(t.page)).filter(x => /Jersey|Towers/.test(x[0]) || x[0] === '1 Still St'), [['1 Still St', '70 days in Prep']]);
    await t.ctx.close();
    t = await open(browser, { rows: SR(), block: ['stuck.js'] });
    check('not moved: its script not arriving costs only the words', [await words(t.page), await t.page.$('#couldntLoad'), t.errors], [all.map(x => [x[0], '']), null, []]);
    for (const bad of ['field=eq.stage', 'select=property_id,pitch_id,at']) {
      await t.ctx.close(); t = await open(browser, { rows: SR() });
      await t.page.route(u => u.pathname.endsWith('/changes') && decodeURIComponent(u.search).includes(bad), r => r.fulfill({ status: 400, contentType: 'application/json', body: '{"message":"bad"}' }));
      await t.page.reload({ waitUntil: 'networkidle' }); await t.page.waitForTimeout(300);
      check('not moved: a failed read (' + bad + ') flags nobody and the board stays', await words(t.page), all.map(x => [x[0], '']));
    }
    await t.ctx.close();
  }

  if (process.env.PART_TIMES) console.log('  part ' + partNow + ': ' + ((Date.now() - partAt) / 1000).toFixed(1) + 's');
  /* ---------- the sign-in service down (2026-12-27): every page that asks who is here says it couldn't be reached and how to try again; none is blank, none
     says "not on the team list", and none draws its board for somebody nobody has checked ---------- */
  if (part(18)) {
    const PAGES = ['/workspace/', '/workspace/jobs/', '/workspace/new-dev/', '/workspace/match/', '/workspace/calendar/', '/workspace/deals/', '/workspace/building/?b=x', '/workspace/cheat-sheet/', '/workspace/guide/', '/workspace/platforms/', '/workspace/add-place/', '/workspace/job/?listing=100-example-st-residence-4a'];
    const look = async (path, authDown, members) => {
      const x = await open(browser, { path, authDown, members }), said = await x.page.evaluate(() => [...document.querySelectorAll('.card.empty, #couldntLoad')].filter(e => e.getClientRects().length).map(e => e.textContent.replace(/\s+/g, ' ').trim()).join(' | '));
      const out = [path, /Reload the page/.test(said), /Not on the team|Failed to fetch|undefined/.test(said), await x.page.$$eval('.skel', e => e.filter(k => k.getClientRects().length).length), x.errors];
      if (process.env.SHOTS) await x.page.screenshot({ path: process.env.SHOTS + '/down-' + path.replace(/\W+/g, '_') + '.png' });
      await x.ctx.close(); return out;
    };
    const WANT = PAGES.map(x => [x, true, false, 0, []]);
    for (const [name, down, members] of [['answers 503', '503'], ['can\'t be reached', 'drop'], ['answers 503, somebody not on the team', '503', []]]) {
      const got = [];
      for (let i = 0; i < PAGES.length; i += 4) got.push(...await Promise.all(PAGES.slice(i, i + 4).map(x => look(x, down, members))));
      check('sign-in ' + name + ': every page says so, with a way to reload', got, WANT);
    }
  }

  /* ---------- the listing page and Resell on a phone (redesign, 2026-12-28) ---------- */
  if (part(19)) {
    const FX = require('../assets/js/asana-fix.js'), real = Date.now(), PH = { width: 390, height: 844 }, JOB = '/workspace/job/?listing=100-example-st-residence-4a';
    const plus = n => FX.nyDay(real + n * 864e5), OWN = { name: 'Owner Sample', initials: 'OS', role: 'owner' }, OPS = { name: 'Ops Sample', initials: 'OP', role: 'ops', market: 'NYC', markets: ['NYC'] };
    const AG = { name: 'Agent Sample', initials: 'AG', role: 'team', market: 'NYC', markets: ['NYC'] }, MKT = { name: 'Marketing Sample', initials: 'MS', role: 'marketing' };
    const HR = (code, values, sw) => {
      const T = rowsFor({ pitches: [], dev_projects: [] }), p = T.properties[0], f = {};
      FX.KEYS.forEach(k => { f[FX.asanaField(k)] = values[k] || null; });
      Object.assign(p, { stage: code === 'M34' ? 'In contract' : 'Live', milestones: {}, match: { list: code ? [{ code, key: code, text: 'The ' + code + ' line.', values, fixAt: 'Asana', who: [], since: '2026-12-01' }] : [], dismissed: {} } });
      p.asana = Object.assign({}, p.asana, { fields: f });
      T.sync_state = T.sync_state.concat(sw === null ? [] : [{ kind: 'fix-write', checked_at: iso(real), ok: true, detail: sw || 'on:NYC' }]);
      return T;
    };
    const wide = pg => pg.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
    const card = pg => pg.$eval('#askCard', c => [c.querySelector('h2').textContent, [...c.querySelectorAll('.ask-b button')].map(b => b.textContent)]).catch(() => null);
    const tops = (pg, ids) => pg.evaluate(xs => { const y = xs.map(i => { const e = document.querySelector(i); return e && e.getClientRects().length ? e.getBoundingClientRect().top : null; }); return y.every(v => v !== null) && y.every((v, i) => !i || v > y[i - 1]); }, ids);
    let t, p;

    /* what is on the page, and in what order */
    t = await open(browser, { path: JOB, rows: HR('M27', { exclusiveExpiresOn: plus(5) }), members: [OWN], viewport: PH, folded: true }); p = t.page;
    await p.waitForSelector('#askCard [data-here]', { timeout: 6000 }).catch(() => {});
    check('phone listing: the four squares', await p.$$eval('.sqs > *', els => els.map(e => (e.querySelector('summary') || e).textContent.trim())), ['Folder', 'Cheat Sheet', 'Note', 'Links']);
    check('phone listing: the question first, then the stages, the marketing and the facts', await tops(p, ['.sqs', '#askCard', '#stagesCard', '#kitCard', '#factsHost']), true);
    check('phone listing: every stage has a line of its own, with the current one marked', await p.$$eval('.bars .step', els => { const y = els.map(e => Math.round(e.getBoundingClientRect().top)); return [new Set(y).size === els.length, els.filter(e => e.getAttribute('aria-current') === 'step').length, els.every(e => e.scrollWidth <= e.clientWidth + 1)]; }), [true, 1, true]);
    check('phone listing: nothing runs sideways, no phone, email or text button on an agent', [await wide(p), await p.$$eval('#agentsHost a[href^="tel:"], #agentsHost a[href^="mailto:"], #agentsHost a[href^="sms:"]', e => e.filter(x => x.getClientRects().length).length), t.errors], [false, 0, []]);
    check('phone listing: what a finger presses is 44 px tall or more', await p.$$eval('.sqs > *, #askCard button, #allDates, #stagesCard .linkq, #kitCard .kt-row', els => els.filter(e => e.getClientRects().length && e.getBoundingClientRect().height < 43.5).map(e => e.id || e.className)), []);
    await p.click('.sqs summary'); await p.waitForTimeout(400);
    check('phone listing: Links opens as a sheet with a title and a way to close it', await p.evaluate(() => { const s = document.querySelector('#moreMenu .more-pop'), r = s.getBoundingClientRect(); return [document.querySelector('#moreMenu').open, Math.round(r.bottom) === innerHeight, !!s.querySelector('.sh-top button')]; }), [true, true, true]);
    await p.keyboard.press('Escape'); await p.waitForTimeout(400);
    const free = () => p.evaluate(() => [document.querySelector('#moreMenu').open, document.querySelectorAll('[inert]').length]);
    check('phone listing: Escape closes the Links sheet, and the focus goes back to Links', [await free(), await p.evaluate(() => document.activeElement.matches('#moreMenu > summary'))], [[false, 0], true]);
    await p.click('.sqs summary'); await p.waitForTimeout(400); await p.mouse.click(195, 60); await p.waitForTimeout(400);
    check('phone listing: a tap on the dark above the Links sheet closes it', await free(), [false, 0]);
    await p.click('.sqs summary'); await p.waitForTimeout(400); await p.evaluate(() => GVC_JP.reload()); await p.waitForTimeout(700);
    check('phone listing: the page drawn again under the open sheet leaves nothing locked', await free(), [false, 0]);
    check('phone listing: Tab goes through the stages in the order they are seen', await p.evaluate(() => { const y = [...document.querySelectorAll('#stagesCard a, #stagesCard button')].filter(e => e.getClientRects().length).map(e => Math.round(e.getBoundingClientRect().top)); return y.length > 1 && y.every((v, i) => !i || v >= y[i - 1] - 2); }), true);
    await p.waitForSelector('#askCard [data-here]', { timeout: 6000 }).catch(() => {});

    { const said = iso => new Date(iso + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric' });
      check('question: a day within two weeks is said with its weekday, month first', await text(p, '#askCard .ask-s'), 'It ends on ' + said(plus(5)) + '.');
      const far = await open(browser, { path: JOB, rows: HR('M9', { exclusiveExpiresOn: '2024-03-09' }), members: [OPS], viewport: PH, folded: true }); await far.page.waitForSelector('#askCard', { timeout: 6000 }).catch(() => {});
      check('question: a day in another year, with its year', await text(far.page, '#askCard .ask-s'), 'It ended on March 9, 2024.'); await far.ctx.close(); }
    /* the question: its form is the Errors page's own, and one press makes one call */
    check('question: an exclusive about to end', [(await card(p))[0], (await card(p))[1][0]], ['Is the exclusive being renewed?', 'Yes, renewed']);
    await p.click('#askCard [data-here]');
    check('question: Yes opens the new end date, with nothing sent and Save off until a date is typed', [await p.$$eval('#askCard .fxf input[type="date"]', e => e.length), await p.$eval('#askCard [data-heresave]', b => b.disabled), t.writes.filter(x => /ask_fix/.test(x)).length], [1, true, 0]);
    await p.fill('#askCard .fxf input[type="date"]', plus(95));
    await p.evaluate(() => GVC_JP.reload()); await p.waitForTimeout(700);
    check('question: a date half given is still there after the page reads the listing again', await p.$eval('#askCard .fxf input[type="date"]', i => i.value).catch(() => null), plus(95));
    await p.click('#askCard [data-heresave]'); await p.waitForTimeout(700);
    check('question: Save makes the one call the Errors page makes', t.writes.filter(x => /^POST ask_fix /.test(x)).map(x => JSON.parse(x.slice(13))), [{ p_id: 'p1', p_set: { exclusiveExpiresOn: { from: plus(5), to: plus(95) } } }]);
    check('question: once sent, it says so and is not asked again', [await p.$$eval('#askCard [data-here]', e => e.length), await p.$$eval('#askCard .fxs', e => e.length), t.errors], [0, 1, []]);
    await p.evaluate(() => GVC_JP.reload()); await p.waitForTimeout(700);
    check('question: nor when the page is drawn again before Asana has it', [await p.$$eval('#askCard [data-here]', e => e.length), await p.$$eval('#askCard .fxs', e => e.length)], [0, 1]);
    await t.ctx.close();

    t = await open(browser, { path: JOB, rows: HR('M9', { exclusiveExpiresOn: plus(-5) }), members: [OPS], viewport: PH, folded: true }); p = t.page;
    await p.waitForSelector('#askCard', { timeout: 6000 }).catch(() => {});
    const now = () => p.evaluate(() => [!!document.querySelector('#askCard'), !document.querySelector('#nowLine').hidden && /renewed/.test(document.querySelector('#nowLine').textContent)]);
    const onPhone = await now(); await p.setViewportSize({ width: 1280, height: 900 }); await p.waitForTimeout(500);
    check('question: asked once on a phone, and by the line under the name when the window is a computer\'s', [onPhone, await now()], [[true, false], [false, true]]);
    await t.ctx.close();

    /* each kind of question, and who is never asked */
    const ask = async (rows, who, viewport) => { const x = await open(browser, { path: JOB, rows, members: [who], viewport: viewport || PH }); await x.page.waitForTimeout(400); const c = await card(x.page); const e = x.errors; await x.ctx.close(); return e.length ? e : c && c[0]; };
    check('question: ended, and a closing past its day', await Promise.all([ask(HR('M9', { exclusiveExpiresOn: plus(-5) }), OPS), ask(HR('M34', { ccOn: plus(-5) }), OPS)]), ['Has the exclusive been renewed?', 'Did it close?']);
    check('question: not for an agent or marketing, not with the switch off or missing, not with nothing to ask, not on a computer', await Promise.all([
      ask(HR('M27', { exclusiveExpiresOn: plus(5) }), AG), ask(HR('M27', { exclusiveExpiresOn: plus(5) }), MKT), ask(HR('M27', { exclusiveExpiresOn: plus(5) }, 'off'), OWN), ask(HR('M27', { exclusiveExpiresOn: plus(5) }, null), OWN), ask(HR(null, {}), OWN),
      ask(HR('M27', { exclusiveExpiresOn: plus(5) }), OWN, { width: 1280, height: 900 })]), [null, null, null, null, null, null]);

    /* the desktop app gone quiet, and a page left open */
    { const T = HR('M9', { exclusiveExpiresOn: plus(-5) }); T.sync_state[T.sync_state.length - 1].checked_at = iso(real - 16 * 60e3);
      const x = await open(browser, { path: JOB, rows: T, members: [OPS], viewport: PH }); await x.page.waitForSelector('#askCard', { timeout: 6000 }).catch(() => {}); if (process.env.SHOTS) await x.page.screenshot({ path: process.env.SHOTS + '/away-question-390.png' });
      check('question, the app gone quiet: still asked, its button shut, with the reason', [await card(x.page), await x.page.$eval('#askCard .ask-b button', b => [b.disabled, b.getAttribute('aria-describedby')]).catch(() => null), await text(x.page, '#askAway'), x.errors], [['Has the exclusive been renewed?', ['Yes, renewed']], [true, 'askAway'], FX.awaySays('the dates'), []]); await x.ctx.close();
      const y = await open(browser, { path: JOB, rows: HR('M9', { exclusiveExpiresOn: plus(-5) }), members: [OPS], viewport: PH }); await y.page.waitForSelector('#askCard [data-here]', { timeout: 6000 }).catch(() => {});
      await y.page.evaluate(() => { const n = Date.now.bind(Date); Date.now = () => n() + 3600e3; }); await y.page.setViewportSize({ width: 1280, height: 900 }); await y.page.waitForTimeout(300); await y.page.setViewportSize(PH); await y.page.waitForTimeout(500);
      check('question: a page left open for an hour and drawn again still has its answer', [(await card(y.page) || [])[0], await y.page.$$eval('#askCard [data-here]', e => e.length), await y.page.$$eval('#askAway', e => e.length)], ['Has the exclusive been renewed?', 1, 0]); await y.ctx.close(); }

    /* Resell */
    t = await open(browser, { path: '/workspace/jobs/', viewport: PH, folded: true }); p = t.page;
    const rs = () => p.$$eval('#list a[href*="job/"]', els => els.filter(e => e.getClientRects().length).length);
    check('phone Resell: rows to press, the table put away, the pressed group in navy', [await rs() > 0, await p.isVisible('.tbl'), await p.$$eval('#grps [aria-pressed="true"]', b => b.map(x => getComputedStyle(x).backgroundColor)), await wide(p), t.errors], [true, false, ['rgb(0, 39, 58)'], false, []]);
    const shown = await p.$$eval('#grps button', bs => bs.map(b => +(/\d+$/.exec(b.textContent.trim()) || [0])[0])), found = [];
    for (let i = 0; i < shown.length; i++) { await p.locator('#grps button').nth(i).click(); await p.waitForTimeout(120); found.push(await rs()); }
    check('phone Resell: each group holds as many as it says', found, shown);
    await p.locator('#grps button').nth(shown.findIndex(n => n > 0)).click();
    await p.click('#viewBtn'); await p.waitForTimeout(200); await p.reload({ waitUntil: 'networkidle' }); await p.waitForTimeout(300);
    check('phone Resell: list or photos is remembered', await p.evaluate(() => localStorage.getItem('gvc.resell.cards')), '1');
    await t.ctx.close();

    /* a home Elliman stopped showing reads the same on both; a deal's row says its stage; the phone's search finds a home by its agent */
    const GONE = () => { const T = HR('M44', { lastSeen: '2026-12-20' }); T.properties[0].de_status = 'Active'; T.properties[0].core = Object.assign({}, T.properties[0].core, { agentIds: ['jonathan-conlon'] }); return T; };
    for (const v of [PH, { width: 1280, height: 900 }]) {
      t = await open(browser, { path: '/workspace/jobs/', rows: GONE(), members: [OWN], viewport: v, folded: true }); p = t.page;
      check('Resell at ' + v.width + ': Elliman stopped showing it', await p.$$eval(v === PH ? '#list .rs-el' : '#rows td .chip', e => e.map(x => x.textContent.trim()).filter(x => /last seen/i.test(x))), [v === PH ? 'Elliman: last seen Dec 20' : 'Last seen Dec 20']);
      if (v === PH) {
        const who = await p.evaluate(() => (GVC_AGENT('jonathan-conlon') || {}).name || '');
        await p.click('#wsSearchBtn'); await p.fill('#wsSearchPop input[type="search"]', who.split(' ').pop()); await p.waitForTimeout(500);
        check('phone search: a home by its agent', [!!who, await p.$$eval('#wsSearchPop [role="option"] b', e => e.some(x => /100 Example/.test(x.textContent)))], [true, true]);
      }
      await t.ctx.close();
    }
    for (const [n, word] of [[5, 'Pitch '], [-5, 'Pitched ']]) {
      const T = HR('', {}); T.properties[0].stage = 'Pitch'; T.properties[0].milestones = { pitchedOn: { on: plus(n), planned: n > 0 } };
      t = await open(browser, { path: '/workspace/jobs/', rows: T, members: [OWN], viewport: PH, folded: true }); p = t.page;
      await p.click('#grps button[data-v="pitch"]');
      const day = await p.evaluate(s => window.GVC_WS.fmtDay(s), plus(n)), said = await p.$eval('#list .rs[href*="100-example"]', e => e.textContent);
      check('phone Resell: a pitch ' + (n > 0 ? 'still to come is not called pitched' : 'gone by says pitched'), said.includes(word + day), true);
      await t.ctx.close();
    }
    for (const v of [{ width: 1280, height: 900 }, PH]) for (const [n, stage, there] of [[5, 'Pitch', true], [-5, 'Pitch', false], [5, 'Archived', false]]) {
      const T = HR('', {}); T.properties[0].stage = stage; T.properties[0].milestones = { pitchedOn: { on: plus(n), planned: n > 0 } };
      t = await open(browser, { path: '/workspace/', rows: T, members: [OWN], viewport: v, folded: true }); p = t.page;
      const say = await p.evaluate(s => window.GVC_WS.fmtWeekday(s), plus(n));
      const up = (await p.$$eval('#up a[href*="100-example"]', e => e.map(x => [x.textContent.replace(/\s+/g, ' '), x.querySelector('.ph') ? x.querySelector('.ph').className : ''])));
      check('Next two weeks at ' + v.width + ': ' + (there ? 'an open pitch still to come' : stage === 'Pitch' ? 'a pitch already held is not there' : 'an archived pitch is not there'),
        there ? [up.length, up[0] && /100 Example/.test(up[0][0]) && /Pitch/.test(up[0][0]) && up[0][0].includes(say), v === PH || /ph-presentation-chart/.test(up[0][1])] : up.length, there ? [1, true, true] : 0);
      await t.ctx.close();
    }
    t = await open(browser, { path: '/workspace/jobs/', rows: HR('M34', { ccOn: plus(-5) }), members: [OWN], viewport: PH, folded: true }); p = t.page;
    await p.click('#grps button[data-v="contract"]');
    check('phone Resell: a deal says which stage it is at', await p.$$eval('#list .rs[href*="100-example"] .rs-b > small', e => e.map(x => x.textContent.split(',')[0])), ['In contract']);
    await t.ctx.close();

    /* up and down between the homes of the list one came from */
    t = await open(browser, { path: '/workspace/', viewport: PH, folded: true }); p = t.page;
    const hrefs = await p.$$eval('.ov-list a[href*="job/"]', a => a.filter(x => x.getClientRects().length).map(x => x.href));
    if (hrefs.length > 1) {
      await p.locator('.ov-list a[href="' + (await p.$$eval('.ov-list a[href*="job/"]', a => a.filter(x => x.getClientRects().length)[0].getAttribute('href'))) + '"]').first().click(); await p.waitForSelector('#wsTurn', { timeout: 6000 }).catch(() => {});
      const ends = await p.$$eval('#wsTurn > a', e => e.map(x => [x.href, (x.getAttribute('aria-label') || '').split(',')[0]])), only = [...new Set(hrefs)];
      check('turn: up goes to the last home of the list, down to the second, each by name', ends, [[only[only.length - 1], 'Previous'], [only[1], 'Next']]);
      await p.click('#wsTurn > a:last-child'); await p.waitForURL(only[1], { timeout: 6000 }).catch(() => {});
      await p.goBack({ waitUntil: 'networkidle' });
      check('turn: Back goes to the list, not to the home before', new URL(p.url()).pathname, '/workspace/');
    }
    check('turn: no page errors', [hrefs.length > 1, t.errors], [true, []]);
    await t.ctx.close();
  }

  /* an agent's own buyers' and tenants' deals (client-deals-card.js, 0083) */
  if (part(20)) {
    const KATIE = [{ name: 'Katie Cook', initials: 'KC', role: 'team', market: 'NYC', markets: ['NYC'] }];
    const deal = (n, o) => Object.assign({ deal: 'd' + n, market: 'NJ', kind: 'sale', address: n + ' Buyer Example St', unit: null, town: '<i>Sampleton</i>', stage: 'In contract', offer_on: null, signed_on: null, closing_on: '2099-01-15', asana_gid: '70' + n, built_at: new Date().toISOString(), agents: null, chosen_by: null, chosen_at: null }, o);
    const asks = t => t.urls.filter(u => /client_deals/.test(u)).length, WHOLE = [deal(1, { agents: ['katie-cook'] }), deal(2, { agents: ['gary-kasparov'] }), deal(3, { agents: [] })];
    for (const viewport of [{ width: 1280, height: 900 }, { width: 375, height: 812 }]) {
      const t = await open(browser, { members: KATIE, rows: Object.assign(rowsFor(), { client_deals: [deal(1), deal(2, { kind: 'rental', stage: 'Accepted offer', closing_on: null, asana_gid: null })] }), viewport }), p = t.page;
      check('an agent at ' + viewport.width + ': their own deals, each line, its task, as text', [await p.$$eval('#clients b', e => e.map(x => x.textContent)), await p.$$eval('#clients small', e => e.map(x => x.textContent)), await p.$$eval('#clients a', a => a.map(x => x.getAttribute('href'))), await text(p, '#clients .soft'), await p.$$eval('#clients i', e => e.length)],
        [['1 Buyer Example St', '2 Buyer Example St'], ['<i>Sampleton</i> \u00b7 In contract \u00b7 Closing Jan 15, 2099', '<i>Sampleton</i> \u00b7 Application accepted'], ['https://app.asana.com/0/0/701'], 'From Asana today', 0]);
      check('...no sideways scroll, 44 px to tap, no page errors', [await p.evaluate(() => document.documentElement.scrollWidth > innerWidth), await p.$$eval('#clients a', a => a.every(x => x.getBoundingClientRect().height >= 44)), t.errors], [false, true, []]);
      if (process.env.SHOTS) await p.$$eval('#clients small', e => e.forEach(x => { x.textContent = x.textContent.replace(/<\/?i>/g, ''); }));   // the made-up town's tags are for the check above
      if (process.env.SHOTS) await p.screenshot({ path: require('path').join(process.env.SHOTS, 'clients-' + viewport.width + '.png') });
      await t.ctx.close();
    }
    for (const [say, o] of [['none of their own', { rows: Object.assign(rowsFor(), { client_deals: [] }) }], ['the function not there yet', { missing: ['client_deals'] }]]) {
      const t = await open(browser, Object.assign({ members: KATIE }, o));
      check('an agent, ' + say + ': no card, and the Overview is whole', [await t.page.$eval('#clients', e => e.innerHTML + (e.hidden ? '' : 'shown')), await visible(t.page, '#board'), t.errors], ['', true, []]); await t.ctx.close();
    }
    for (const [role, m] of [['owner', undefined], ['admin', [{ name: 'Jonathan Conlon', initials: 'JC', role: 'admin' }]], ['ops', [{ name: 'James Huber', initials: 'JH', role: 'ops', market: 'NJ', markets: ['NJ', 'FL'] }]], ['marketing', [{ name: 'Sydney Manno', initials: 'SM', role: 'marketing' }]]]) {
      const t = await open(browser, Object.assign({ rows: Object.assign(rowsFor(), { client_deals: WHOLE }) }, m && { members: m }));
      check(role + ': no card on the Overview and nothing asked', [await t.page.$eval('#clients', e => e.innerHTML + (e.hidden ? '' : 'shown')), asks(t)], ['', 0]); await t.ctx.close();
    }
    const t = await open(browser, { rows: Object.assign(rowsFor(), { client_deals: WHOLE }) });
    await t.page.evaluate(() => sessionStorage.setItem('gvc.viewas', 'agent-nyc')); await t.page.reload({ waitUntil: 'networkidle' }); await t.page.waitForTimeout(300);
    check('View as an agent: only that agent\'s', await t.page.$$eval('#clients b', e => e.map(x => x.textContent)), ['1 Buyer Example St']); await t.ctx.close();
  }

  /* what was asked of marketing (asks-card.js): all of it for those who do the work, a person's own for everyone else */
  if (part(22)) {
    const KATIE = [{ name: 'Katie Cook', initials: 'KC', role: 'team', market: 'NYC', markets: ['NYC'] }], MKT = [{ name: 'Sydney Manno', initials: 'SM', role: 'marketing' }];
    const ask = (id, o) => Object.assign({ id, property_id: null, pitch_id: null, dev_project_id: null, job_name: '1 Sample Ask St', what: 'photos', change: false, note: 'Front of the house', need_by: null, status: 'open', asked_name: 'Katie Cook', asked_at: new Date().toISOString(), taken_name: null, taken_at: null, ended_name: null, ended_at: null, properties: null, pitches: null }, o);
    const ROWS = () => Object.assign(rowsFor(), { piece_asks: [ask('q1', { properties: { slug: 'one' } }), ask('q2', { job_name: 'Sample <i>Development</i>', dev_project_id: 'dv9' })], asks_tasks: {} });
    const asks = t => t.urls.filter(u => /piece_asks/.test(u));
    for (const [say, members, head, viewport] of [['marketing', MKT, 'Requests', { width: 1280, height: 900 }], ['marketing on a phone', MKT, 'Requests', { width: 375, height: 812 }], ['an agent', KATIE, 'Your requests', { width: 1280, height: 900 }], ['an agent on a phone', KATIE, 'Your requests', { width: 375, height: 812 }]]) {
      const t = await open(browser, { members, rows: ROWS(), viewport }), p = t.page;
      await p.waitForSelector('#askedCard');
      check('asks, ' + say + ': the card, its jobs as text, one open link, no page errors', [await text(p, '#askedCard h2'), await p.$$eval('#askedCard b', e => e.map(x => x.textContent)), await p.$$eval('#askedCard i', e => e.length), await p.$$eval('#askedCard a.ask-j', e => e.map(x => x.getAttribute('href'))), t.errors],
        [head, ['1 Sample Ask St', 'Sample <i>Development</i>'], 0, ['job/?listing=one'], []]);
      check('...only their own asked for, unless they do the work; no sideways scroll', [asks(t).every(u => /asked_name=eq\.Katie Cook/.test(u)), await p.evaluate(() => document.documentElement.scrollWidth > innerWidth)], [members === KATIE, false]);
      if (viewport.width < 720) check('...a thumb can press each job', await p.$$eval('#askedCard a', e => e.filter(a => a.getBoundingClientRect().height < 40).map(a => a.textContent)), []);
      if (process.env.SHOTS) { await p.$$eval('#askedCard b', e => e.forEach(x => { x.textContent = x.textContent.replace(/<\/?i>/g, ''); })); await p.screenshot({ path: require('path').join(process.env.SHOTS, 'asks-overview-' + say.replace(/\W+/g, '-') + '.png') }); }
      await t.ctx.close();
    }
    for (const side of ['asks_tasks', 'dev_projects']) {
      const t = await open(browser, { members: MKT, rows: ROWS() }), p = t.page;
      await p.route('**/' + side + '?*', r => r.fulfill({ status: 500, contentType: 'application/json', body: '{"message":"down"}' })); await p.route('**/' + side, r => r.fulfill({ status: 500, contentType: 'application/json', body: '{"message":"down"}' }));
      await p.evaluate(async () => { const me = await GVC_PROPS.whoAmI(); await GVC_ASKS_CARD.mount(document.getElementById('asked'), { me, see: GVC_SEES.of(me) }); });
      check('asks: ' + side + ' not read: the asks are still there', await p.$$eval('#askedCard .ask', e => e.length), 2); await t.ctx.close();
    }
    let t = await open(browser, { members: KATIE, rows: Object.assign(rowsFor(), { piece_asks: [] }) });
    check('asks: nothing asked, no card', [await t.page.$eval('#asked', e => e.innerHTML + (e.hidden ? '' : 'shown')), await visible(t.page, '#board'), t.errors], ['', true, []]); await t.ctx.close();
    t = await open(browser, { members: KATIE, missing: ['piece_asks'] }); await t.page.waitForSelector('#askedCard');
    check('asks: a list that can\'t be read says so, and the Overview is whole', [/couldn't be read/.test(await text(t.page, '#askedCard')), await visible(t.page, '#board')], [true, true]); await t.ctx.close();
  }

  if (part(21)) {
  /* ---------- a buyer's or a tenant's task on Errors and in Link Asana (0091) ---------- */
  const WHO = 'Sample Client', buyRows = o => handRows(Object.assign({
    sync_runs: [{ kind: 'asana', started_at: iso(NOW - 3600e3), ok: true, totals: { unlinked: [{ gid: '2100', name: null, why: 'ours or a client', market: 'NYC', at: '30 Lot Rd' },
      { gid: '2200', name: null, why: 'not our side', market: 'NYC', propertyId: 'p1' }, { gid: '2300', name: '7 Made Up Rd - House 1 (task 2300)', why: 'same address', market: 'NYC', theirs: true }] } }],
    asana_tasks: ['Buy Side', 'Tenant', 'Buy (Direct)', null, 'List Side'].map((side, i) => ({ gid: '240' + i, kind: 'listing', name: side === 'List Side' ? 'A home of ours' : WHO + ' ' + i, side, section: 'Active', ignored: false, property_id: null })) }, o));
  const held = rows => { const x = rows.properties.find(p => p.id === 'p1'); x.asana_gid = '2200'; return rows; };
  const btns = (pg, key) => pg.$$eval('.mline[data-key="' + key + '"] .act > button, .mline[data-key="' + key + '"] .st button', els => els.map(e => e.textContent)).catch(() => []);
  for (const [role, asks] of [['owner', true], ['admin', true], ['ops', true], ['marketing', false], ['team', false]]) {
    t = await open(browser, { path: '/workspace/match/', rows: held(buyRows()), members: [{ name: 'Someone', initials: 'S', role, market: 'NYC' }] });
    check('errors, ' + role + ': whose purchase it is ' + (asks ? 'is asked' : 'is not asked') + ', and a buyer\'s task has no Link button', [await btns(t.page, 'own:2100'), await t.page.$$eval('.mline[data-key="link:2300"] button[data-link]', e => e.length), t.errors], [asks ? ['It\'s ours', 'A client\'s'] : [], 0, []]);
    if (role !== 'team') check('errors, ' + role + ': a listing held by a buyer\'s task says so, by the listing', await t.page.$$eval('.mline[data-key="side:2200"] a.job', e => e.length), 1);
    await t.ctx.close();
  }
  t = await open(browser, { path: '/workspace/match/', rows: held(buyRows()), members: [{ name: 'Someone', initials: 'S', role: 'admin' }] });
  const rpc = () => t.writes.filter(w => /answer_buy_side/.test(w)).map(w => w.replace(/^POST answer_buy_side /, ''));
  await t.page.click('.mline[data-key="own:2100"] button[data-own="1"]');
  check('It\'s ours asks once more, says what it does, and sends nothing yet', [rpc(), /whole team can see/.test(await text(t.page, '.mline[data-key="own:2100"] .msg')), await btns(t.page, 'own:2100')], [[], true, ['Yes, it\'s ours', 'A client\'s']]);
  await t.page.click('.mline[data-key="own:2100"] button[data-own="1"]'); await t.page.waitForTimeout(400);
  await t.page.click('.mline[data-key="own:2100"] button[data-own="0"]'); await t.page.waitForTimeout(400);
  check('each answer is sent once, by the task\'s number', rpc(), ['{"p_gid":"2100","p_ours":true}', '{"p_gid":"2100","p_ours":false}']);
  await t.ctx.close();
  for (const [ours, says] of [[true, 'Ours. It becomes a listing at the next sync'], [false, 'A client\'s. This line goes at the next sync']]) {
    t = await open(browser, { path: '/workspace/match/', rows: held(buyRows({ buy_side_answers: [{ task_gid: '2100', ours }] })), members: [{ name: 'Someone', initials: 'S', role: 'admin' }] });
    check('answered: ' + says, [await text(t.page, '.mline[data-key="own:2100"] .claim'), await btns(t.page, 'own:2100')], [says, ['Undo']]);
    await t.page.click('.mline[data-key="own:2100"] button[data-own=""]'); await t.page.waitForTimeout(400);
    check('Undo takes it back', t.writes.filter(w => /answer_buy_side/.test(w)), ['POST answer_buy_side {"p_gid":"2100","p_ours":null}']);
    await t.ctx.close();
  }
  // a finished purchase makes no listing, so one press says it
  { const fin = o => { const r = held(buyRows(o)); Object.assign(r.sync_runs[0].totals.unlinked[0], { done: true, at: null }); return r; };
    t = await open(browser, { path: '/workspace/match/', rows: fin(), members: [{ name: 'Someone', initials: 'S', role: 'ops', market: 'NYC' }] });
    check('a finished purchase is asked about without a street', /A finished purchase[\s\S]*was once in TJ New Dev/.test(await text(t.page, '.mline[data-key="own:2100"]')), true);
    check('...with its task in Asana beside the two answers', await t.page.$eval('.mline[data-key="own:2100"] .act > a', a => a.getAttribute('href')), 'https://app.asana.com/0/0/2100');
    await t.page.click('.mline[data-key="own:2100"] button[data-own="1"]'); await t.page.waitForTimeout(400);
    check('...and one press says it is ours', t.writes.filter(w => /answer_buy_side/.test(w)), ['POST answer_buy_side {"p_gid":"2100","p_ours":true}']); await t.ctx.close();
    t = await open(browser, { path: '/workspace/match/', rows: fin({ buy_side_answers: [{ task_gid: '2100', ours: true }] }), members: [{ name: 'Someone', initials: 'S', role: 'ops', market: 'NYC' }] });
    check('...answered, it promises no listing', await text(t.page, '.mline[data-key="own:2100"] .claim'), 'Ours. This line goes at the next sync'); await t.ctx.close(); }
  t = await open(browser, { path: '/workspace/match/', rows: held(buyRows()), missing: ['buy_side_answers'] });
  check('the answers can\'t be read: the page opens, and asks nothing that may be answered already', [await t.page.$$eval('.mline[data-key="own:2100"]', l => l.length), t.errors], [0, []]);
  await t.ctx.close();
  // Link Asana on a listing: the list itself, opened as each person who may link
  const gone = buyRows(); { const x = gone.properties.find(p => p.id === 'p1'); x.asana_gid = '99'; x.asana = Object.assign({}, x.asana, { gid: '99', gone: iso(NOW - 864e5) }); x.match = { list: [{ code: 'M2', key: 'M2', text: 'Asana task gone.', fixAt: 'Asana', who: [], values: { asanaGid: '99' } }], dismissed: {} }; }
  for (const role of ['owner', 'admin', 'ops']) {
    t = await open(browser, { path: '/workspace/match/', rows: gone, members: [{ name: 'Someone', initials: 'S', role, market: 'NYC' }] });
    await t.page.click('.mline[data-key="M2"][data-id="p1"] button[data-relink]');
    await t.page.waitForSelector('dialog.gvc-mlink');
    check('Link Asana, ' + role + ': only tasks on our side are in its list, and no client is named', [await t.page.$$eval('dialog.gvc-mlink button[data-i] span:first-child', e => e.map(x => x.textContent)), (await t.page.content()).indexOf(WHO)], [['A home of ours'], -1]);
    check('Link Asana asks for the Deal Side', t.reads ? t.urls.some(u => /asana_tasks/.test(u) && /Deal(%20|\+| )Side/.test(u)) : true, true);
    await t.ctx.close();
  }
  }

  await browser.close();
  if (failures.length) {
    console.log(pass + ' passed, ' + failures.length + ' failed\n');
    failures.forEach(f => console.log('  FAIL ' + f));
    process.exit(1);
  }
  console.log(pass + ' passed');
})().catch(e => { console.log('  FAIL ' + (e.stack || e)); process.exit(1); });
