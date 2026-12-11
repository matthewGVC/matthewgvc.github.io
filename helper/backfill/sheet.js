/* ============================================================
   THE REVIEW SHEET (stage 3, Task 6): the backfill's rows on a Google Sheet Matt ticks, and the door
   that writes and reads it. The one permission is drive.file, so Google lets this sign-in open only a
   Sheet it made itself. The refresh token is in <home>\google-backfill.json (never the repo, never
   logged, never in an error).

     toTabs(rows, questions, prev) -> { Places, Buildings, Developments, Questions }   cell arrays
     decisions(tabs)               -> { ok: { rowId: check }, overrides: { rowId: {...} } }
     createSheetDoor(cfg, { fetch, now }) -> { ready, create(title), write(id, tabs), read(id), untick(id, rowIds, note) }

   Matt OK is always a JSON boolean on the way out and a boolean on the way back (UNFORMATTED_VALUE),
   so the checkbox works. Errors are plain sentences.

   A ticked row with a correction counts as ok: the tick is cleared by toTabs whenever the row's check
   changes (a correction changes it), so a tick that is still there was made after the plan that read the
   correction. The runner still compares the tick's check with a fresh plan before it does anything.
   ============================================================ */
'use strict';

const fs = require('fs'), path = require('path');

const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const API = 'https://sheets.googleapis.com/v4/spreadsheets';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const TABS = ['Places', 'Buildings', 'Developments', 'Questions'];
const HEAD = ['Row', 'Market', 'Asana task(s)', 'Now: name', 'Proposed name', 'Type', 'Now: folder', 'Proposed folder',
  'Inside the folder', 'Asana fields to fill', 'Questions', 'Matt OK', "Matt's correction", 'Check'];
const QHEAD = ['Row', 'Question', "Matt's answer"];
const COL = { id: 0, questions: 10, ok: 11, correction: 12, check: 13 };
const CHANGED = 'Changed: tick again';

function authFile(cfg) { return path.join((cfg && cfg.home) || '', 'google-backfill.json'); }

/* ---------- the rows as cells ---------- */
const tabOf = id => /^D:/.test(id) ? 'Developments' : /^B:/.test(id) ? 'Buildings' : 'Places';
const win = s => String(s == null ? '' : s).replace(/\//g, '\\');
const cell = v => v == null ? '' : v;
const TICKS = ['true', 'x', 'yes', 'ok', '\u2713', '\u2714', '\u2705'];
const isTick = v => v === true || (typeof v === 'string' && TICKS.indexOf(v.trim().toLowerCase()) !== -1);

/* a row's operations in words; paths are shown relative to the place's folder, with backslashes */
function opsInWords(row) {
  const base = [row.folderWant, row.folderNow].filter(Boolean);
  const rel = p => {
    p = String(p || '');
    for (let i = 0; i < base.length; i++) if (p.toLowerCase().indexOf(base[i].toLowerCase() + '/') === 0) return win(p.slice(base[i].length + 1));
    return win(p);
  };
  const last = p => String(p || '').split('/').pop();
  const parentOf = p => String(p || '').split('/').slice(0, -1).join('/').toLowerCase();
  const out = [];
  let dbFolders = 0, dbPaths = 0;
  (row.ops || []).forEach(o => {
    if (o.op === 'rename') out.push('Rename ' + rel(o.from) + ' \u2192 ' + (parentOf(o.from) === parentOf(o.to) ? last(o.to) : rel(o.to)));
    else if (o.op === 'move') out.push('Move ' + rel(o.from) + ' \u2192 ' + rel(o.to));
    else if (o.op === 'merge') out.push('Merge ' + rel(o.from) + ' into ' + rel(o.to));
    else if (o.op === 'mkdir') out.push('Make folder ' + rel(o.path));
    else if (o.op === 'rmdir-if-empty') out.push('Remove ' + rel(o.path) + ' if it is empty');
    else if (o.op === 'db-folder') dbFolders++;
    else if (o.op === 'db-paths') dbPaths += (o.map || []).length;
    else if (o.op === 'asana-project-address') out.push('Add the address to the Asana project description: ' + o.address);
  });
  if (dbFolders) out.push('Update the saved folder in ' + dbFolders + ' record' + (dbFolders === 1 ? '' : 's'));
  if (dbPaths) out.push('Update ' + dbPaths + ' saved file path' + (dbPaths === 1 ? '' : 's'));
  return out.concat(row.inside || []).join('\n');
}

const rowsOf = grid => (grid || []).filter(r => r && r.length && String(cell(r[0])) !== '' && r[0] !== 'Row');

function toTabs(rows, questions, prev) {
  prev = prev || {};
  const tabs = { Places: [HEAD.slice()], Buildings: [HEAD.slice()], Developments: [HEAD.slice()], Questions: [QHEAD.slice()] };
  const before = {};
  TABS.slice(0, 3).forEach(t => rowsOf(prev[t]).forEach(r => { before[String(r[0])] = r; }));
  const present = new Set();
  (rows || []).forEach(r => {
    const was = before[r.id] || [];
    // a row with nothing to do is left out, unless Matt's correction is what settled it: dropping the row would drop
    // the correction, and the next plan would ask the same question again
    if (!(r.ops && r.ops.length) && !(r.questions && r.questions.length) && String(cell(was[COL.correction])).trim() === '') return;
    present.add(r.id);
    let notes = (r.questions || []).slice();
    let tick = false;
    if (isTick(was[COL.ok])) {
      if (String(cell(was[COL.check])) === String(r.check)) tick = true;
      else notes = [CHANGED].concat(notes);
    }
    tabs[tabOf(r.id)].push([r.id, cell(r.market), (r.tasks || []).map(g => 'https://app.asana.com/0/0/' + g).join('\n'),
      cell(r.workspaceName), cell(r.proposedName), cell(r.type), win(r.folderNow), win(r.folderWant), opsInWords(r),
      (r.fields || []).join('\n'), notes.join('\n'), tick, cell(was[COL.correction]), cell(r.check)]);
  });
  const answers = new Map();
  rowsOf(prev.Questions).forEach(q => { if (String(cell(q[2])).trim() !== '') answers.set(String(q[0]) + '\u0000' + String(q[1]), q); });
  const used = new Set();
  (questions || rows || []).forEach(r => {
    if (!present.has(r.id)) return;
    (r.questions || []).forEach(q => {
      const k = r.id + '\u0000' + q, a = answers.get(k);
      if (a) used.add(k);
      tabs.Questions.push([r.id, q, a ? a[2] : '']);
    });
  });
  /* an answered question the plan no longer asks keeps its answer: the next plan reads it again */
  answers.forEach((a, k) => { if (!used.has(k) && present.has(String(a[0]))) tabs.Questions.push([a[0], a[1], a[2]]); });
  return tabs;
}

/* ---------- Matt's ticks and corrections ---------- */
const KEYS = { name: 'name', folder: 'folder', type: 'type', town: 'town', 'town folder': 'townFolder', 'property type': 'propertyType' };
function parseCorrection(text, bareName) {
  const out = {}; let keyed = false;
  String(text == null ? '' : text).split(/\r?\n/).forEach(line => {
    const m = /^\s*([A-Za-z][A-Za-z ]*?)\s*:\s*(.*?)\s*$/.exec(line);
    const key = m && KEYS[m[1].toLowerCase().replace(/\s+/g, ' ')];
    if (key && m[2] !== '') { out[key] = m[2]; keyed = true; }
  });
  if (!keyed && bareName) { const t = String(text == null ? '' : text).trim(); if (t) out.name = t; }
  return out;
}

function decisions(tabs) {
  tabs = tabs || {};
  const ok = {}, overrides = {};
  const put = (id, o) => { if (Object.keys(o).length) overrides[id] = Object.assign(overrides[id] || {}, o); };
  rowsOf(tabs.Questions).forEach(q => put(String(q[0]), parseCorrection(q[2], false)));
  TABS.slice(0, 3).forEach(t => rowsOf(tabs[t]).forEach(r => {
    const id = String(r[0]);
    put(id, parseCorrection(r[COL.correction], true));
    if (isTick(r[COL.ok])) ok[id] = String(cell(r[COL.check]));
  }));
  return { ok, overrides };
}

/* ---------- Google ---------- */
const quote = tab => "'" + tab.replace(/'/g, "''") + "'";

function createSheetDoor(cfg, opts) {
  const doFetch = (opts && opts.fetch) || globalThis.fetch;
  const clock = (opts && opts.now) || (() => Date.now());
  let token = null;
  const plain = m => new Error(m);
  const ready = () => fs.existsSync(authFile(cfg));

  async function call(url, init) {
    try { return await doFetch(url, Object.assign({ signal: AbortSignal.timeout(30000) }, init)); }
    catch (e) { throw plain(e && (e.name === 'TimeoutError' || e.name === 'AbortError') ? "Google didn't answer in time" : "Google couldn't be reached"); }
  }
  async function signIn() {
    if (token && token.until > clock() + 60000) return token.value;
    let a;
    try { a = JSON.parse(fs.readFileSync(authFile(cfg), 'utf8')); }
    catch (e) { throw plain('Not signed in to Google yet. Run node helper/backfill/sign-in.js first.'); }
    const r = await call(TOKEN_URL, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'refresh_token', client_id: a.client_id, client_secret: a.client_secret, refresh_token: a.refresh_token }).toString() });
    if (!r.ok) throw plain('Google sign-in has expired or was removed. Run node helper/backfill/sign-in.js again.');
    const j = await r.json();
    token = { value: j.access_token, until: clock() + (Number(j.expires_in) || 3600) * 1000 };
    return token.value;
  }
  async function api(method, url, body) {
    const r = await call(url, { method, headers: Object.assign({ authorization: 'Bearer ' + await signIn(), accept: 'application/json' }, body ? { 'content-type': 'application/json' } : {}),
      body: body ? JSON.stringify(body) : undefined });
    if (r.ok) return r.json();
    if (r.status === 403 || r.status === 404) throw plain("Google won't let this sign-in open that Sheet. It can only open a Sheet it made itself: check the link, or make a new one.");
    if (r.status === 429) throw plain('Google asked us to slow down. Try again in a minute.');
    throw plain('Google answered ' + r.status + ' for the Sheet');
  }
  const url = (id, rest) => API + '/' + encodeURIComponent(id) + (rest || '');

  async function create(title) {
    const j = await api('POST', API, { properties: { title }, sheets: TABS.map(t => ({ properties: { title: t } })) });
    return j.spreadsheetId;
  }

  async function write(id, tabs) {
    const names = TABS.filter(t => tabs[t]);
    const meta = await api('GET', url(id, '?fields=sheets.properties(sheetId,title)'));
    const ids = {};
    (meta.sheets || []).forEach(s => { ids[s.properties.title] = s.properties.sheetId; });
    const missing = names.filter(t => !(t in ids));
    if (missing.length) {
      const r = await api('POST', url(id, ':batchUpdate'), { requests: missing.map(t => ({ addSheet: { properties: { title: t } } })) });
      (r.replies || []).forEach((p, i) => { if (p.addSheet) ids[missing[i]] = p.addSheet.properties.sheetId; });
    }
    await api('POST', url(id, '/values:batchClear'), { ranges: names.map(quote) });
    for (const t of names) {
      const grid = tabs[t].map((row, i) => {
        row = row.slice();
        if (t !== 'Questions' && i > 0) row[COL.ok] = isTick(row[COL.ok]);   // a JSON boolean, never the string "TRUE"
        return row;
      });
      await api('PUT', url(id, '/values/' + encodeURIComponent(quote(t) + '!A1') + '?valueInputOption=RAW'), { range: quote(t) + '!A1', majorDimension: 'ROWS', values: grid });
    }
    const requests = [];
    names.forEach(t => {
      const sheetId = ids[t];
      if (sheetId === undefined) return;
      requests.push({ updateSheetProperties: { properties: { sheetId, gridProperties: { frozenRowCount: 1 } }, fields: 'gridProperties.frozenRowCount' } });
      if (t === 'Questions') return;
      const col = { sheetId, startRowIndex: 1, startColumnIndex: COL.ok, endColumnIndex: COL.ok + 1 };
      requests.push({ setDataValidation: { range: col } });   // no rule: clears any old checkboxes first
      if (tabs[t].length > 1) requests.push({ setDataValidation: { range: Object.assign({}, col, { endRowIndex: tabs[t].length }), rule: { condition: { type: 'BOOLEAN' }, strict: true, showCustomUi: true } } });
    });
    if (requests.length) await api('POST', url(id, ':batchUpdate'), { requests });
  }

  async function read(id) {
    const qs = TABS.map(t => 'ranges=' + encodeURIComponent(quote(t))).join('&');
    const j = await api('GET', url(id, '/values:batchGet?' + qs + '&valueRenderOption=UNFORMATTED_VALUE'));
    const out = {};
    TABS.forEach((t, i) => { out[t] = ((j.valueRanges || [])[i] || {}).values || []; });
    return out;
  }

  /* take the tick off these rows and say why at the start of their Questions cell */
  async function untick(id, rowIds, note) {
    const tabs = await read(id);
    const want = new Set((rowIds || []).map(String));
    TABS.slice(0, 3).forEach(t => (tabs[t] || []).forEach(r => {
      if (r[0] === 'Row' || !want.has(String(cell(r[0])))) return;
      while (r.length < HEAD.length) r.push('');
      r[COL.ok] = false;
      r[COL.questions] = String(note) + (String(cell(r[COL.questions])) ? '\n' + r[COL.questions] : '');
    }));
    await write(id, tabs);
  }

  return { ready, create, write, read, untick };
}

/* ============================================================
   THE TABS DOOR (stage 9, Task 6): a generic Sheet door for plain rows, beside the review Sheet's own.
   The launch cleanup counter writes its tabs through it. Same sign-in file, same drive.file scope, same
   plain-sentence errors; createSheetDoor above is untouched.

     createTabsDoor(cfg, { fetch, now }) -> { ready, createSheet(title, tabNames), writeTabs(id, { tab: rows }), readTabs(id, tabNames) }
       rows are arrays of cells, the first row the heading; cells go in RAW (a "=..." stays text) and the
       heading row is frozen. readTabs gives { tab: rows } with the values as Google holds them.
   ============================================================ */
function createTabsDoor(cfg, opts) {
  const doFetch = (opts && opts.fetch) || globalThis.fetch;
  const clock = (opts && opts.now) || (() => Date.now());
  let token = null;
  const plain = m => new Error(m);
  const ready = () => fs.existsSync(authFile(cfg));

  async function call(url, init) {
    try { return await doFetch(url, Object.assign({ signal: AbortSignal.timeout(30000) }, init)); }
    catch (e) { throw plain(e && (e.name === 'TimeoutError' || e.name === 'AbortError') ? "Google didn't answer in time" : "Google couldn't be reached"); }
  }
  async function signIn() {
    if (token && token.until > clock() + 60000) return token.value;
    let a;
    try { a = JSON.parse(fs.readFileSync(authFile(cfg), 'utf8')); }
    catch (e) { throw plain('Not signed in to Google yet. Run node helper/backfill/sign-in.js first.'); }
    const r = await call(TOKEN_URL, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'refresh_token', client_id: a.client_id, client_secret: a.client_secret, refresh_token: a.refresh_token }).toString() });
    if (!r.ok) throw plain('Google sign-in has expired or was removed. Run node helper/backfill/sign-in.js again.');
    const j = await r.json();
    token = { value: j.access_token, until: clock() + (Number(j.expires_in) || 3600) * 1000 };
    return token.value;
  }
  async function api(method, url, body) {
    const r = await call(url, { method, headers: Object.assign({ authorization: 'Bearer ' + await signIn(), accept: 'application/json' }, body ? { 'content-type': 'application/json' } : {}),
      body: body ? JSON.stringify(body) : undefined });
    if (r.ok) return r.json();
    if (r.status === 403 || r.status === 404) throw plain("Google won't let this sign-in open that Sheet. It can only open a Sheet it made itself: check the link, or make a new one.");
    if (r.status === 429) throw plain('Google asked us to slow down. Try again in a minute.');
    throw plain('Google answered ' + r.status + ' for the Sheet');
  }
  const url = (id, rest) => API + '/' + encodeURIComponent(id) + (rest || '');
  const text = v => v == null ? '' : typeof v === 'number' || typeof v === 'boolean' ? v : String(v);

  async function createSheet(title, tabNames) {
    const j = await api('POST', API, { properties: { title }, sheets: (tabNames || []).map(t => ({ properties: { title: t } })) });
    return j.spreadsheetId;
  }

  async function writeTabs(id, tabs) {
    const names = Object.keys(tabs || {});
    const meta = await api('GET', url(id, '?fields=sheets.properties(sheetId,title)'));
    const ids = {};
    (meta.sheets || []).forEach(s => { ids[s.properties.title] = s.properties.sheetId; });
    const missing = names.filter(t => !(t in ids));
    if (missing.length) {
      const r = await api('POST', url(id, ':batchUpdate'), { requests: missing.map(t => ({ addSheet: { properties: { title: t } } })) });
      (r.replies || []).forEach((p, i) => { if (p.addSheet) ids[missing[i]] = p.addSheet.properties.sheetId; });
    }
    await api('POST', url(id, '/values:batchClear'), { ranges: names.map(quote) });
    for (const t of names) {
      const grid = tabs[t].map(row => row.map(text));
      if (!grid.length) continue;
      await api('PUT', url(id, '/values/' + encodeURIComponent(quote(t) + '!A1') + '?valueInputOption=RAW'), { range: quote(t) + '!A1', majorDimension: 'ROWS', values: grid });
    }
    const requests = names.filter(t => ids[t] !== undefined).map(t => ({ updateSheetProperties: { properties: { sheetId: ids[t], gridProperties: { frozenRowCount: 1 } }, fields: 'gridProperties.frozenRowCount' } }));
    if (requests.length) await api('POST', url(id, ':batchUpdate'), { requests });
  }

  async function readTabs(id, tabNames) {
    const names = tabNames || [];
    if (!names.length) return {};
    const qs = names.map(t => 'ranges=' + encodeURIComponent(quote(t))).join('&');
    const j = await api('GET', url(id, '/values:batchGet?' + qs + '&valueRenderOption=UNFORMATTED_VALUE'));
    const out = {};
    names.forEach((t, i) => { out[t] = ((j.valueRanges || [])[i] || {}).values || []; });
    return out;
  }

  return { ready, createSheet, writeTabs, readTabs };
}

module.exports = { createSheetDoor, createTabsDoor, toTabs, decisions, authFile, SCOPE, TOKEN_URL, TABS, HEAD, CHANGED };
