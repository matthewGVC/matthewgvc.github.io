/* the backfill's review Sheet: rows as cells, Matt's ticks and corrections, the Google door.
   A fake fetch records every call; no real network, no real sign-in. Made-up names only.
     node scripts/test-backfill-sheet.js */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const S = require('../helper/backfill/sheet.js');

let pass = 0;
const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}

const PLACE = 'GVC - New Jersey/1. Residential Sales/1. Resale/Colts Neck/12 Elm Rd';
const row = (extra) => Object.assign({ id: 'P:1', kind: 'place', market: 'NJ', tasks: ['9000000000001', '9000000000002'], workspaceName: '12 Elm Rd',
  proposedName: '12 Elm Rd', type: 'resale', folderNow: PLACE, folderWant: PLACE, inside: ['stays: Docs'], fields: ['County: Monmouth'], questions: [],
  ops: [{ op: 'rename', from: PLACE + '/Photos/Edited', to: PLACE + '/Photos/2 Edits' }, { op: 'asana-field', gid: '1', field: 'x', value: 'y' }], check: 'aaaaaaaaaa' }, extra);
const other = (x) => Object.assign({ id: 'B:400 E59', kind: 'building', market: 'NYC', tasks: [], workspaceName: '400 E59', proposedName: null, type: null,
  folderNow: 'GVC - New York/Building Information/400 E59 St', folderWant: 'GVC - New York/Building Information/400 E59',
  inside: [], fields: [], questions: [], ops: [{ op: 'rename', from: 'GVC - New York/Building Information/400 E59 St', to: 'GVC - New York/Building Information/400 E59' }], check: 'bbbbbbbbbb' }, x);
const asking = (x) => Object.assign({ id: 'T:9', kind: 'task', market: 'NJ', tasks: ['9000000000009'], workspaceName: '5 Oak Ln', proposedName: null, type: null, folderNow: null,
  folderWant: null, inside: [], fields: [], questions: ['No town folder Wall: is it Wall Township?'], ops: [], check: 'cccccccccc' }, x);
const quiet = () => ({ id: 'P:2', kind: 'place', tasks: [], inside: [], fields: [], questions: [], ops: [], check: 'dddddddddd' });

/* ---------- toTabs ---------- */
const rows = [row(), other(), asking(), quiet()];
const first = S.toTabs(rows, rows.filter(r => r.questions.length));
check('headers', first.Places[0], ['Row', 'Market', 'Asana task(s)', 'Now: name', 'Proposed name', 'Type', 'Now: folder', 'Proposed folder', 'Inside the folder',
  'Asana fields to fill', 'Questions', 'Matt OK', "Matt's correction", 'Check']);
check('questions headers', first.Questions[0], ['Row', 'Question', "Matt's answer"]);
check('a place row', first.Places[1], ['P:1', 'NJ', 'https://app.asana.com/0/0/9000000000001\nhttps://app.asana.com/0/0/9000000000002', '12 Elm Rd', '12 Elm Rd', 'resale',
  PLACE.replace(/\//g, '\\'), PLACE.replace(/\//g, '\\'), 'Rename Photos\\Edited → 2 Edits\nstays: Docs', 'County: Monmouth', '', false, '', 'aaaaaaaaaa']);
check('buildings tab', first.Buildings.length, 2);
check('building rename in words', first.Buildings[1][8], 'Rename 400 E59 St → 400 E59'.replace('400 E59 St', 'GVC - New York\\Building Information\\400 E59 St').replace('→ 400 E59', '→ 400 E59'));
check('a question-only row is kept, a row with nothing is left out', first.Places.map(r => r[0]), ['Row', 'P:1', 'T:9']);
check('questions tab', first.Questions, [['Row', 'Question', "Matt's answer"], ['T:9', 'No town folder Wall: is it Wall Township?', '']]);
check('Matt OK is a boolean', first.Places.slice(1).every(r => r[11] === false), true);

/* Matt ticks, corrects and answers; then the plan runs again */
const matt = JSON.parse(JSON.stringify(first));
matt.Places[1][11] = true; matt.Places[1][12] = 'name: 12 Elm Road';
matt.Places[2][11] = 'x'; matt.Places[2][12] = 'town folder: Wall Township';
matt.Questions[1][2] = 'town folder: Wall Township';
matt.Buildings[1][11] = true;
const again = S.toTabs([row(), other({ check: 'zzzzzzzzzz' }), asking()].map(r => r), [asking()], matt);
check('an unchanged row keeps its tick (as a boolean) and correction', [again.Places[1][11], again.Places[1][12]], [true, 'name: 12 Elm Road']);
check('a non-boolean tick (x) on an unchanged row is written as a boolean true', again.Places[2][11], true);
check('a question keeps its answer', again.Questions[1], ['T:9', 'No town folder Wall: is it Wall Township?', 'town folder: Wall Township']);
check('a correction survives a row with no tick', again.Places[2][12], 'town folder: Wall Township');
const changed = S.toTabs([row({ check: 'eeeeeeeeee', questions: ['Property Type?'] })], [], matt);
check('a changed check clears the tick, keeps the correction, says so', [changed.Places[1][11], changed.Places[1][12], changed.Places[1][10]],
  [false, 'name: 12 Elm Road', 'Changed: tick again\nProperty Type?']);
const gone = S.toTabs([other({ check: 'yyyyyyyyyy' })], [], matt);
check('a building with a changed check is cleared too', [gone.Buildings[1][11], gone.Buildings[1][10]], [false, 'Changed: tick again']);
const askAgain = asking({ questions: ['Another question'] });
const answered = S.toTabs([askAgain], [askAgain], matt);
check('an answered question the plan no longer asks keeps its answer', answered.Questions.slice(1).map(r => r[2]), ['', 'town folder: Wall Township']);
/* a row the correction settled (nothing left to do) stays, so its correction is read again next time */
const settled = S.toTabs([asking({ questions: [], ops: [] })], [], matt);
check('a row settled by its correction stays, with the correction', settled.Places.slice(1).map(r => [r[0], r[12], r[11]]), [['T:9', 'town folder: Wall Township', true]]);   // its tick stays too: same check
const settledTwice = S.toTabs([asking({ questions: [], ops: [] })], [], settled);
check('and the next plan keeps it again', settledTwice.Places.slice(1).map(r => [r[0], r[12]]), [['T:9', 'town folder: Wall Township']]);
check('a row with nothing to do and no correction is still left out', S.toTabs([quiet()], [], matt).Places.length, 1);

/* ---------- decisions ---------- */
const sheet = (ok, correction) => ({ Places: [S.HEAD, ['P:1', '', '', '', '', '', '', '', '', '', '', ok, correction, 'abc123']], Buildings: [], Developments: [], Questions: [] });
['TRUE', 'x', 'X', 'yes', 'Yes', 'ok', 'OK', '✓', true].forEach(t => check('tick ' + JSON.stringify(t), S.decisions(sheet(t, '')).ok, { 'P:1': 'abc123' }));
[false, '', 'no', 'FALSE', undefined].forEach(t => check('not ticked ' + JSON.stringify(t), S.decisions(sheet(t, '')).ok, {}));
check('key: value correction', S.decisions(sheet(true, 'folder: GVC - New Jersey/Rentals/12 Elm Rd')).overrides, { 'P:1': { folder: 'GVC - New Jersey/Rentals/12 Elm Rd' } });
check('several keys', S.decisions(sheet(false, 'Name: 12 Elm Rd\nTown folder: Wall Township\nproperty type: Single Family\ntype: rental\ntown: Wall')).overrides,
  { 'P:1': { name: '12 Elm Rd', townFolder: 'Wall Township', propertyType: 'Single Family', type: 'rental', town: 'Wall' } });
check('a bare name', S.decisions(sheet(false, '  12 Elm Road  ')).overrides, { 'P:1': { name: '12 Elm Road' } });
check('a bare name with a colon', S.decisions(sheet(false, 'Unit: 3B at Elm')).overrides, { 'P:1': { name: 'Unit: 3B at Elm' } });
check('no correction, no override', S.decisions(sheet(true, '')).overrides, {});
const both = S.decisions(sheet(true, 'town folder: Wall Township'));
check('a ticked row with a correction: ticked and corrected', [both.ok, both.overrides], [{ 'P:1': 'abc123' }, { 'P:1': { townFolder: 'Wall Township' } }]);
const qs = { Places: [], Buildings: [], Developments: [], Questions: [['Row', 'Question', "Matt's answer"], ['T:9', 'q', 'town folder: Wall Township'], ['T:8', 'q', 'just words']] };
check('a keyed answer is an override', S.decisions(qs).overrides, { 'T:9': { townFolder: 'Wall Township' } });

/* ---------- the door ---------- */
const TOKEN = 'ya29.SECRET-ACCESS-TOKEN', REFRESH = 'REFRESH-SECRET-1';
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'bf-sheet-'));
const cfg = { home };
const door = (fake) => S.createSheetDoor(cfg, { fetch: fake.fetch, now: () => 1000 });
fs.writeFileSync(S.authFile(cfg), JSON.stringify({ client_id: 'cid', client_secret: 'csec', refresh_token: REFRESH }));

function fakeGoogle(over) {
  const calls = [];
  over = over || {};
  const fake = { calls, fetch: async (url, init) => {
    init = init || {};
    const body = init.body ? (/x-www-form/.test((init.headers || {})['content-type'] || '') ? init.body : JSON.parse(init.body)) : null;
    calls.push({ method: init.method || 'GET', url: String(url), body });
    if (over.reject) throw over.reject;
    const reply = (status, json) => ({ ok: status < 300, status, json: async () => json });
    if (/oauth2\.googleapis\.com\/token/.test(url)) return over.tokenStatus ? reply(over.tokenStatus, {}) : reply(200, { access_token: TOKEN, expires_in: 3600 });
    if (over.status) return reply(over.status, { error: { message: 'details ' + TOKEN } });
    if (/\/values:batchGet/.test(url)) return reply(200, { valueRanges: [{ values: [['Row'], ['P:1', 'NJ', '', '', '', '', '', '', '', '', 'Q', true, '', 'abc']] }, {}, {}, { values: [['Row', 'Question', "Matt's answer"]] }] });
    if (/:batchUpdate$/.test(url) && body.requests[0].addSheet) return reply(200, { replies: body.requests.map((r, i) => ({ addSheet: { properties: { sheetId: 100 + i, title: r.addSheet.properties.title } } })) });
    if (/:batchUpdate$/.test(url)) return reply(200, {});
    if (init.method === 'POST' && /\/v4\/spreadsheets$/.test(url)) return reply(200, { spreadsheetId: 'NEWID' });
    if (/fields=sheets/.test(url)) return reply(200, { sheets: (over.have || ['Places']).map((t, i) => ({ properties: { sheetId: i + 1, title: t } })) });
    return reply(200, {});
  } };
  return fake;
}
(async () => {
  check('ready', door(fakeGoogle()).ready(), true);
  check('the scope', S.SCOPE, 'https://www.googleapis.com/auth/drive.file');
  check('the sign-in file', path.basename(S.authFile(cfg)), 'google-backfill.json');

  const g = fakeGoogle();
  const d = door(g);
  check('create returns the id', await d.create('Backfill review'), 'NEWID');
  check('create makes the four tabs', g.calls[1].body.sheets.map(s => s.properties.title), ['Places', 'Buildings', 'Developments', 'Questions']);

  const g2 = fakeGoogle({ have: ['Places', 'Questions'] });
  const tabs = S.toTabs([row()], [], null);
  tabs.Places[1][11] = 'TRUE';
  await door(g2).write('SID', tabs);
  const seq = g2.calls.filter(c => !/oauth2/.test(c.url)).map(c => c.method + ' ' + (c.url.replace('https://sheets.googleapis.com/v4/spreadsheets/SID', '').split('?')[0]));
  check('write: the calls in order', seq, ['GET ', 'POST :batchUpdate', 'POST /values:batchClear', "PUT /values/'Places'!A1".replace("'Places'!A1", encodeURIComponent("'Places'!A1")),
    'PUT /values/' + encodeURIComponent("'Buildings'!A1"), 'PUT /values/' + encodeURIComponent("'Developments'!A1"), 'PUT /values/' + encodeURIComponent("'Questions'!A1"), 'POST :batchUpdate']);
  const calls = g2.calls.filter(c => !/oauth2/.test(c.url));
  check('write: only the missing tabs are added', calls[1].body.requests.map(r => r.addSheet.properties.title), ['Buildings', 'Developments']);
  check('write: all four are cleared', calls[2].body.ranges, ["'Places'", "'Buildings'", "'Developments'", "'Questions'"]);
  check('write: RAW', /valueInputOption=RAW/.test(calls[3].url), true);
  check('write: Matt OK goes out as a JSON boolean', calls[3].body.values[1][11], true);
  check('write: a blank is false, not a string', calls[4].body.values[0][11], 'Matt OK');
  const final = calls[calls.length - 1].body.requests;
  check('write: freezes row 1 on each tab', final.filter(r => r.updateSheetProperties).map(r => r.updateSheetProperties.properties.gridProperties.frozenRowCount), [1, 1, 1, 1]);
  const rule = final.filter(r => r.setDataValidation && r.setDataValidation.rule);
  check('write: a checkbox on the Matt OK column of the tab with rows', rule.map(r => [r.setDataValidation.range.startColumnIndex, r.setDataValidation.range.endColumnIndex, r.setDataValidation.range.endRowIndex, r.setDataValidation.rule.condition.type]), [[11, 12, 2, 'BOOLEAN']]);
  check('write: only Google hosts', g2.calls.every(c => /^https:\/\/(sheets|oauth2)\.googleapis\.com\//.test(c.url)), true);
  check('write: the token is sent as a bearer only', g2.calls.filter(c => !/oauth2/.test(c.url)).length > 0, true);

  const g3 = fakeGoogle();
  const back = await door(g3).read('SID');
  check('read maps tabs', Object.keys(back), ['Places', 'Buildings', 'Developments', 'Questions']);
  check('read keeps the checkbox a boolean', back.Places[1][11], true);
  check('read asks for unformatted values', /valueRenderOption=UNFORMATTED_VALUE/.test(g3.calls[1].url), true);
  check('read of an empty tab', back.Buildings, []);

  const g4 = fakeGoogle();
  await door(g4).untick('SID', ['P:1'], 'Changed since the Sheet');
  const put = g4.calls.find(c => c.method === 'PUT' && /Places/.test(decodeURIComponent(c.url)));
  check('untick sets the row to false (a boolean)', put.body.values[1][11], false);
  check('untick prefixes the Questions cell', put.body.values[1][10], 'Changed since the Sheet\nQ');
  check('untick keeps the check', put.body.values[1][13], 'abc');

  /* errors are plain sentences and never carry a token */
  for (const [label, over, want] of [['403', { status: 403 }, /won't let this sign-in open that Sheet/], ['404', { status: 404 }, /won't let this sign-in open that Sheet/],
    ['429', { status: 429 }, /slow down/], ['500', { status: 500 }, /Google answered 500/], ['sign-in expired', { tokenStatus: 400 }, /sign-in has expired/],
    ['unreachable', { reject: new Error('connect failed ' + TOKEN + ' ' + REFRESH) }, /Google couldn't be reached/]]) {
    let msg = null;
    try { await door(fakeGoogle(over)).read('SID'); } catch (e) { msg = e.message; }
    check('error ' + label, want.test(msg || ''), true);
    check('no token in error ' + label, msg !== null && msg.indexOf('SECRET') === -1 && msg.indexOf(TOKEN) === -1 && msg.indexOf(REFRESH) === -1, true);
  }
  check('not ready without a sign-in', S.createSheetDoor({ home: path.join(home, 'none') }, { fetch: async () => {} }).ready(), false);

  fs.rmSync(home, { recursive: true, force: true });
  console.log(pass + ' passed, ' + failures.length + ' failed');
  failures.forEach(f => console.log('FAIL ' + f));
  process.exit(failures.length ? 1 : 0);
})().catch(e => { console.log('crashed: ' + e.message); process.exit(1); });
