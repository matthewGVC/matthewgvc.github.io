/* the launch cleanup counter (stage 9, Task 6): states, dates, which pieces are skipped, the CSV, the Sheet and its
   read-back check. Fixtures and a fake fetch only: no database, no Google, no Asana. Made-up addresses.
     node scripts/test-launch-cleanup.js */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const L = require('../helper/launch-cleanup.js');
const SH = require('../helper/backfill/sheet.js');
const kit = L.loadKit();
const S = global.GVC_SHEETJOB, PJ = global.GVC_PIECEJOB;

let pass = 0;
const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}

const PRICE = 2250000, CLOSE = 1987654;
const photos = ['01', '02'].map(n => ({ path: 'Photos/Edited/' + n + '.jpg', modified: '2026-12-02T10:00:00Z' }));
const mk = (id, over) => {
  const core = { address: id + ' Example St', unit: '', propertyType: 'Condo', agentIds: ['a', 'b'], price: PRICE,
    facts: { price: { value: PRICE, source: 'DE', bySource: { DE: PRICE } } } };
  return Object.assign({ id, slug: id + '-example-st', kind: 'sale', market: 'NJ', stage: 'Live', core, de: { listingUrl: 'https://www.elliman.com/x/' + id },
    photo_hero: photos[0].path, photo_order: photos.map(p => p.path) }, over);
};
// a showsheet / brochure record built from the row as it stands, so it is fresh
const sheetDoc = (row, extra) => Object.assign({ property_id: row.id, tool: 'showsheet', built_from: S.builtFrom({ ownership: 'condo', agentIds: ['a', 'b'], paper: 'a5', bleed: false }, row,
  { photos: { front: photos[0], back: photos[1] }, via: 'helper' }) }, extra);
const broDoc = (row, extra) => Object.assign({ property_id: row.id, tool: 'brochure', built_from: PJ.builtFrom('brochure', {}, row, { via: 'helper', photos }) }, extra);
const URL1 = 'https://drive.google.com/file/d/AAA/view';
const find = (rows, job, piece) => rows.filter(r => r.job === job && r.piece === piece)[0];
const j = id => id + ' Example St';

/* ---------- states ---------- */
const a = mk('1'), b = mk('2'), c = mk('3'), d = mk('4', { kind: 'rental' }), e = mk('5', { market: 'NYC' }), f = mk('6', { market: '' });
const data = {
  properties: [a, b, c, d, e, f],
  documents: [
    sheetDoc(a, { built_at: '2026-03-01T10:00:00Z', output: { url: URL1 } }),            // fresh, 2026: Done
    broDoc(a, { output: { madeAt: '2025-06-01T10:00:00Z' } }),                           // fresh, 2025: Made before 2026
    sheetDoc(b, { built_at: '2025-11-02T10:00:00Z' }),                                   // 2025 and out of date (facts changed): Made before 2026
    sheetDoc(c, { built_at: '2026-04-02T10:00:00Z' }),                                   // 2026 and out of date: Out of date
    broDoc(c, {}),                                                                       // fresh, no date from any source: Done, date unknown
    sheetDoc(f, { built_at: '2026-05-05T10:00:00Z' })
  ],
  requests: [{ property_id: '3', tool: 'brochure', status: 'done', result: { madeAt: '2026-07-04T12:00:00Z', url: URL1 } }],
  devs: []
};
b.core.facts.price.value = 2300000; b.core.facts.price.bySource.DE = 2300000;   // the price moved after the sheet was made
c.core.facts.price.value = 2300000; c.core.facts.price.bySource.DE = 2300000;
const rows = L.rowsFor(data, kit);
const st = (job, piece) => (find(rows, j(job), piece) || {}).state;

check('made in 2026, facts unchanged: Done', [st('1', 'Showsheet'), find(rows, j('1'), 'Showsheet').date, find(rows, j('1'), 'Showsheet').link], ['Done', '2026-03-01', URL1]);
check('output.madeAt in 2025: Made before 2026', [st('1', 'Brochure'), find(rows, j('1'), 'Brochure').date], ['Made before 2026', '2025-06-01']);
check('old and changed: Made before 2026, change noted', [st('2', 'Showsheet'), /price/.test(find(rows, j('2'), 'Showsheet').notes)], ['Made before 2026', true]);
check('2026 and changed: Out of date, with what changed', [st('3', 'Showsheet'), find(rows, j('3'), 'Showsheet').notes], ['Out of date', 'price']);
check('no document and no request: Not made', st('1', 'Seller Package'), 'Not made');
const m = mk('17');
check('date order: the request dates a fresh piece with no built_at', (r => [r.state, r.date, r.link])(find(L.rowsFor({ properties: [m], documents: [broDoc(m, {})],
  requests: [{ property_id: '17', tool: 'brochure', status: 'done', result: { madeAt: '2026-07-04T12:00:00Z', url: URL1 } }], devs: [] }, kit), j('17'), 'Brochure')), ['Done', '2026-07-04', URL1]);
const nodate = L.rowsFor({ properties: [a], documents: [broDoc(a, {})], requests: [], devs: [] }, kit);
check('no date anywhere: Done with date unknown', [find(nodate, j('1'), 'Brochure').state, find(nodate, j('1'), 'Brochure').date, find(nodate, j('1'), 'Brochure').notes], ['Done', '', 'date unknown']);
check('built_at wins over output.madeAt', find(L.rowsFor({ properties: [a], documents: [sheetDoc(a, { built_at: '2026-02-01T12:00:00Z', output: { madeAt: '2025-01-01T12:00:00Z' } })], requests: [], devs: [] }, kit), j('1'), 'Showsheet').date, '2026-02-01');
check('output.madeAt wins over the request', find(L.rowsFor({ properties: [a], documents: [broDoc(a, { output: { madeAt: '2026-02-03T12:00:00Z' } })],
  requests: [{ property_id: '1', tool: 'brochure', status: 'done', result: { madeAt: '2025-01-01T12:00:00Z' } }], devs: [] }, kit), j('1'), 'Brochure').date, '2026-02-03');

/* Not tracked: a file is there, no helper PDF (the showsheet, brochure and signage only) */
const t = mk('7', { scan: { pieces: { showsheet: [{ name: 's.pdf', modified: '2024-01-02T10:00:00Z' }], brochure: [{ name: 'b.pdf', modified: '2024-01-02T10:00:00Z', url: URL1 }], signage: [{ name: 'g.pdf', modified: '2026-02-02T10:00:00Z' }] } } });
const tracked = L.rowsFor({ properties: [t], documents: [], requests: [], devs: [] }, kit);
check('a found file with no record: Not tracked, whatever its date', ['Showsheet', 'Brochure', 'Signage'].map(p => find(tracked, j('7'), p).state), ['Not tracked', 'Not tracked', 'Not tracked']);
check('a postcard or Seller Package with no record is Not made, never Not tracked', ['Just Listed postcard', 'Seller Package'].map(p => find(tracked, j('7'), p).state), ['Not made', 'Not made']);

/* ---------- which pieces are listed ---------- */
check('a rental has no postcards, Seller Package or signage', rows.filter(r => r.job === j('4')).map(r => r.piece), ['Showsheet', 'Brochure']);
check('NYC has no signage', rows.filter(r => r.job === j('5')).map(r => r.piece).indexOf('Signage'), -1);
check('NJ has signage', rows.filter(r => r.job === j('1')).map(r => r.piece).indexOf('Signage') !== -1, true);
check('a live, unsold job gets no Just Sold postcard row', rows.filter(r => r.job === j('1') && r.piece === 'Just Sold postcard').length, 0);
const sold = mk('8', { core: Object.assign(mk('8').core, { closePrice: CLOSE }) });
check('a job with a close price counts as sold: the Just Sold row is there', L.rowsFor({ properties: [sold], documents: [], requests: [], devs: [] }, kit).filter(r => r.piece === 'Just Sold postcard').length, 1);
const unsoldHas = mk('9');
const withSold = L.rowsFor({ properties: [unsoldHas], documents: [{ property_id: '9', tool: 'postcard-sold', built_from: PJ.builtFrom('postcard-sold', {}, unsoldHas, { via: 'helper', photos }), built_at: '2026-06-01T10:00:00Z' }], requests: [], devs: [] }, kit);
check('an unsold job that already has a Just Sold postcard: it is counted', (find(withSold, j('9'), 'Just Sold postcard') || {}).state, 'Done');

/* ---------- who is in and out ---------- */
const sol = mk('10', { stage: 'Sold', scan: { pieces: { showsheet: [{ name: 'a.pdf', modified: '2025-03-04T10:00:00Z', url: URL1 }, { name: 'old.pdf', archived: true, modified: '2020-01-01T00:00:00Z' }], brochure: [{ name: 'b.pdf', modified: '2025-03-05T10:00:00Z' }] } } });
const off = mk('11', { stage: 'Off market', scan: { pieces: { signage: [{ name: 'g.pdf', modified: '2025-03-06T10:00:00Z' }, { name: 'logo.pdf', modified: '2025-03-08T10:00:00Z', work: true }], floorplan: [{ name: 'ref.pdf', modified: '2025-03-07T10:00:00Z', design: true }] } } });   // a reference is not a file to record
const out = L.rowsFor({ properties: [sol, off, mk('12', { stage: 'Pitch' }), mk('13', { stage: 'Archived' }), mk('14', { side: 'buy' }), mk('15'), mk('16', { stage: 'Rented' })],
  documents: [], requests: [], devs: [{ id: 'd1', house_listing_id: '15' }] }, kit);
check('Sold and off market: one row per file found, Recorded as is, archived files left out', out.filter(r => r.state === 'Recorded as is').map(r => [r.job, r.piece, r.date, r.link]),
  [[j('10'), 'Showsheet', '2025-03-04', URL1], [j('10'), 'Brochure', '2025-03-05', ''], [j('11'), 'Signage', '2025-03-06', '']]);
check('no Sold row is judged for a remake', out.filter(r => r.stage === 'Sold' || r.stage === 'Off market').every(r => r.state === 'Recorded as is'), true);
check('pitches, archived, purchases, a development\'s own house and a Sold job with no files are left out', out.filter(r => r.state !== 'Recorded as is').length, 0);

/* ---------- totals, CSV, tabs, the check ---------- */
const T = L.totalsOf(rows);
check('totals add up to the rows', [T['All markets'].rows, MARKETS_SUM(T)], [rows.length, rows.length]);
function MARKETS_SUM(T) { return ['NYC', 'NJ', 'FL', 'Unknown market'].reduce((n, m) => n + T[m].rows, 0); }
check('a job with no market goes to Unknown market', T['Unknown market'].rows > 0 && rows.filter(r => r.market === 'Unknown market').every(r => r.job === j('6')), true);
check('state counts add up', L.STATES.reduce((n, s) => n + T['All markets'][s], 0), rows.length);
check('date unknown is counted', L.totalsOf(nodate)['All markets'].unknownDate, 1);
const tabs = L.tabsOf(rows);
check('a tab per market, Unknown market and Totals', Object.keys(tabs), ['NYC', 'NJ', 'FL', 'Unknown market', 'Totals']);
check('every tab starts with the heading', ['NYC', 'NJ', 'FL', 'Unknown market'].every(m => JSON.stringify(tabs[m][0]) === JSON.stringify(L.HEAD)), true);
check('the Totals tab says the Out of date count is a floor', JSON.stringify(tabs.Totals).indexOf('floor') !== -1, true);
check('the read-back check passes on the tabs as written', L.checkSheet(tabs, rows).ok, true);
const bad = JSON.parse(JSON.stringify(tabs)); bad.NJ.pop();
check('the check fails when a row is missing', L.checkSheet(bad, rows).ok, false);
const bad2 = JSON.parse(JSON.stringify(tabs)); bad2.Totals[1][2] += 1;
check('the check fails when a total is off', L.checkSheet(bad2, rows).ok, false);
const csv = L.toCsv(rows);
check('the CSV has a heading line and one line per row', csv.split('\r\n').filter(Boolean).length, rows.length + 1);
check('a cell that starts with = is made safe', L.toCsv([{ job: '=1+1', market: 'NJ', stage: 'Live', piece: 'x', state: 'Done', date: '', link: '', notes: '' }]).indexOf('"\'=1+1"') !== -1, true);
['-1+1', '+1', '@x', '\tx', '\rx'].forEach(v => check('a cell that starts with ' + JSON.stringify(v[0]) + ' is made safe', L.toCsv([{ job: v, market: 'NJ', stage: 'Live', piece: 'x', state: 'Done', date: '', link: '', notes: '' }]).indexOf("'" + v) !== -1, true));
check('no price field or figure reaches the output (the word "price" in a change note is not a figure)', [csv, JSON.stringify(rows), JSON.stringify(tabs)].map(s => /2250000|2300000|1987654/i.test(s)), [false, false, false]);
check('no row carries more than the eight columns', rows.every(r => Object.keys(r).sort().join() === 'date,job,link,market,notes,piece,stage,state'), true);
check('no em dash in the new words', /—/.test(JSON.stringify(tabs.Totals) + L.FLOOR_NOTE), false);

/* ---------- run(): the CSV (never overwritten) and the Sheet through a fake fetch ---------- */
const TOKEN = 'ya29.SECRET', home = fs.mkdtempSync(path.join(os.tmpdir(), 'lc-')), outDir = path.join(home, 'exports');
fs.writeFileSync(SH.authFile({ home }), JSON.stringify({ client_id: 'cid', client_secret: 'csec', refresh_token: 'R' }));
function fakeGoogle(state) {
  const calls = [];
  return { calls, fetch: async (url, init) => {
    init = init || {};
    const body = init.body && !/x-www-form/.test((init.headers || {})['content-type'] || '') ? JSON.parse(init.body) : null;
    calls.push({ method: init.method || 'GET', url: String(url), body });
    const reply = (status, json) => ({ ok: status < 300, status, json: async () => json });
    if (/oauth2/.test(url)) return reply(200, { access_token: TOKEN, expires_in: 3600 });
    if (init.method === 'POST' && /\/v4\/spreadsheets$/.test(url)) { state.tabs = {}; body.sheets.forEach((s, i) => { state.tabs[s.properties.title] = { id: i + 1, values: [] }; }); return reply(200, { spreadsheetId: 'NEWID' }); }
    if (/fields=sheets/.test(url)) return reply(200, { sheets: Object.keys(state.tabs).map(n => ({ properties: { sheetId: state.tabs[n].id, title: n } })) });
    if (/:batchUpdate$/.test(url) && body.requests[0].addSheet) return reply(200, { replies: body.requests.map(r => { const n = r.addSheet.properties.title; state.tabs[n] = { id: 50 + Object.keys(state.tabs).length, values: [] }; return { addSheet: { properties: { sheetId: state.tabs[n].id, title: n } } }; }) });
    if (/values:batchClear/.test(url)) return reply(200, {});
    if (init.method === 'PUT') { const n = decodeURIComponent(url.split('/values/')[1].split('?')[0]).replace(/^'|'!A1$/g, '').replace(/'$/, ''); state.tabs[n].values = body.values; return reply(200, {}); }
    if (/values:batchGet/.test(url)) {
      const names = url.split('?')[1].split('&').filter(p => /^ranges=/.test(p)).map(p => decodeURIComponent(p.slice(7)).replace(/^'|'$/g, ''));
      return reply(200, { valueRanges: names.map(n => ({ values: (state.tabs[n] || {}).values || [] })) });
    }
    return reply(200, {});
  } };
}
(async () => {
  const fixed = () => new Date(2026, 11, 11, 22, 30, 15);
  const state = {}, g = fakeGoogle(state), logs = [];
  // the fake returns only the columns asked for, as Supabase does, so a column the judge needs can't be left out unseen
  const only = (rows, cols) => cols === '*' ? rows : rows.map(r => { const o = {}; cols.split(',').forEach(c => { if (c in r) o[c] = r[c]; }); return o; });
  const db = { select: async (table, filter, cols) => only(({ properties: data.properties, documents: data.documents, piece_requests: data.requests, dev_projects: [] })[table], cols || '*') };
  const door = SH.createTabsDoor({ home }, { fetch: g.fetch, now: () => 1000 });
  const r = await L.run({ db, door, now: fixed, out: outDir, kit, log: m => logs.push(m) });
  check('the CSV has a dated, to-the-second name', path.basename(r.file), 'launch-cleanup-2026-12-11-223015.csv');
  check('the CSV holds the rows', fs.readFileSync(r.file, 'utf8').split('\r\n').filter(Boolean).length, rows.length + 1);
  check('the run judges each piece as the fixtures do (every column the judge needs is read)', fs.readFileSync(r.file, 'utf8').split('\r\n').filter(Boolean).slice(1).map(l => l.split(',')[4].replace(/"/g, '')).sort(), rows.map(x => x.state).sort());
  check('the Sheet is titled with the date and minute', g.calls.filter(c => c.method === 'POST' && c.body && c.body.properties)[0].body.properties.title, 'Launch cleanup 2026-12-11 22:30');
  check('the Sheet has a tab per market, Unknown market and Totals', g.calls.filter(c => c.body && c.body.sheets)[0].body.sheets.map(s => s.properties.title), ['NYC', 'NJ', 'FL', 'Unknown market', 'Totals']);
  check('the Sheet read back equals the CSV', r.check, { ok: true, problems: [] });
  check('only Google hosts are called, with GET or Sheet writes only', g.calls.every(c => /^https:\/\/(sheets|oauth2)\.googleapis\.com\//.test(c.url)), true);
  check('no price or token in anything written to Sheets', /2250000|1987654|SECRET/.test(JSON.stringify(state)), false);
  check('the log gives the Sheet link', logs.some(m => /spreadsheets\/d\/NEWID/.test(m)), true);
  let again = null;
  try { await L.run({ db, door: null, now: fixed, out: outDir, kit, log: () => {} }); } catch (e) { again = e.code; }
  check('a second run in the same second never overwrites the CSV', again, 'EEXIST');
  const logs2 = [];
  const noAuth = await L.run({ db, door: SH.createTabsDoor({ home: path.join(home, 'none') }, { fetch: async () => { throw new Error('no network'); } }), now: () => new Date(2026, 11, 11, 22, 31, 0), out: outDir, kit, log: m => logs2.push(m) });
  check('without a sign-in the CSV is still written and Matt is told', [fs.existsSync(noAuth.file), noAuth.sheetId, logs2.some(m => /sign-in\.js/.test(m))], [true, null, true]);
  const failing = await L.run({ db, door: SH.createTabsDoor({ home }, { fetch: async () => { throw new Error('boom ' + TOKEN); }, now: () => 1000 }), now: () => new Date(2026, 11, 11, 22, 32, 0), out: outDir, kit, log: m => logs2.push(m) });
  check('a Google failure leaves the CSV and says so, with no token', [fs.existsSync(failing.file), logs2.some(m => /CSV is saved/.test(m)), logs2.join(' ').indexOf(TOKEN)], [true, true, -1]);

  /* the new door, on its own */
  const g2 = fakeGoogle({ tabs: { A: { id: 1, values: [] } } });
  const d2 = SH.createTabsDoor({ home }, { fetch: g2.fetch, now: () => 1000 });
  await d2.writeTabs('SID', { A: [['h'], ['=SUM(1)', 2, null]], B: [['h']] });
  const seq = g2.calls.filter(c => !/oauth2/.test(c.url)).map(c => c.method + ' ' + c.url.replace('https://sheets.googleapis.com/v4/spreadsheets/SID', '').split('?')[0]);
  check('writeTabs: meta, add the missing tab, clear, one PUT per tab, freeze', seq.map(s => s.replace(/%2F/g, '/')), ['GET ', 'POST :batchUpdate', 'POST /values:batchClear', 'PUT /values/' + encodeURIComponent("'A'!A1"), 'PUT /values/' + encodeURIComponent("'B'!A1"), 'POST :batchUpdate']);
  check('writeTabs: RAW, and a null becomes an empty cell', [/valueInputOption=RAW/.test(g2.calls.filter(c => c.method === 'PUT')[0].url), g2.calls.filter(c => c.method === 'PUT')[0].body.values[1]], [true, ['=SUM(1)', 2, '']]);
  check('readTabs of no tabs is empty', await d2.readTabs('SID', []), {});
  check('the tabs door is not signed in without the token file', SH.createTabsDoor({ home: path.join(home, 'none') }, {}).ready(), false);
  check('createSheetDoor is still there', typeof SH.createSheetDoor, 'function');

  fs.rmSync(home, { recursive: true, force: true });
  console.log('\n  ' + pass + ' passed' + (failures.length ? ', ' + failures.length + ' failed' : ''));
  if (failures.length) { console.log('\n  ' + failures.join('\n\n  ') + '\n'); process.exit(1); }
})().catch(e => { console.log('crashed: ' + e.stack); process.exit(1); });
