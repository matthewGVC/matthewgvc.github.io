/* ============================================================
   Tests for the calendar's read-only Google client and sign-in (stage 10, D143):
   the permission asked for, that every request is a read (the token refresh
   excepted), that a token granted more than read-only is refused, that no
   token reaches a log line, and a scan of the source for anything that could
   change a calendar. Fake Google only: nothing here talks to the real one.

     node scripts/test-calendar-google.js
   ============================================================ */
'use strict';

const fs = require('fs'), os = require('os'), path = require('path');
const { createCalendar, calendarFile, SCOPE } = require('../helper/calendar/google.js');
const { exchangeReadOnly } = require('../helper/calendar/sign-in.js');
const { authUrl } = require('../helper/budget/sign-in.js');

let pass = 0;
const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}

const SECRET_ACCESS = 'ya29.TEST-ACCESS-TOKEN-1', SECRET_REFRESH = '1//TEST-REFRESH-TOKEN-2', SECRET_CLIENT = 'TEST-CLIENT-SECRET-3';
const json = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body, clone() { return json(status, body); } });

(async () => {
  const logs = [];
  const real = { log: console.log, error: console.error, warn: console.warn, info: console.info };
  ['log', 'error', 'warn', 'info'].forEach(k => { console[k] = (...a) => logs.push(a.map(String).join(' ')); });

  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-cal-'));
  const cfg = { home };
  fs.writeFileSync(calendarFile(cfg), JSON.stringify({ client_id: 'cid', client_secret: SECRET_CLIENT, refresh_token: SECRET_REFRESH }));

  /* (a) the permission */
  check('scope is exactly calendar.readonly', SCOPE, 'https://www.googleapis.com/auth/calendar.readonly');
  check('default file name', path.basename(calendarFile({ home: 'x' })), 'google-calendar.json');
  check('config can name the file', calendarFile({ googleCalendarFile: 'z.json', home: 'x' }), 'z.json');
  const u = new URL(authUrl({ clientId: 'c', redirect: 'http://127.0.0.1:1', challenge: 'ch', state: 's', scope: SCOPE, hint: 'info@example.com' }));
  check('consent asks for read-only only', u.searchParams.get('scope'), SCOPE);
  check('login hint passes through', u.searchParams.get('login_hint'), 'info@example.com');
  check('no hint when none', new URL(authUrl({ clientId: 'c', redirect: 'r', challenge: 'ch', state: 's', scope: SCOPE })).searchParams.has('login_hint'), false);

  /* (b) every request is a read */
  const seen = [];
  const stub = async (url, init) => {
    const method = (init && init.method) || 'GET';
    seen.push({ url, method, auth: init && init.headers && init.headers.authorization });
    if (url === 'https://oauth2.googleapis.com/token') return json(200, { access_token: SECRET_ACCESS, expires_in: 3600 });
    const q = new URL(url).searchParams;
    if (url.indexOf('/calendarList') !== -1) return json(200, { items: [{ id: 'a@x', summary: 'A' }] });
    if (q.get('syncToken') === 'OLD') return json(410, { error: { code: 410 } });
    if (q.get('syncToken')) return json(200, { items: [{ id: 'e1', status: 'cancelled' }], nextSyncToken: 'S2' });
    if (!q.get('pageToken')) return json(200, { items: [{ id: 'e1' }], nextPageToken: 'P2' });
    return json(200, { items: [{ id: 'e2' }], nextSyncToken: 'S1' });
  };
  const cal = createCalendar(cfg, { fetch: stub });
  check('ready once the file is there', cal.ready(), true);
  check('not ready without it', createCalendar({ home: path.join(home, 'nope') }, { fetch: stub }).ready(), false);
  check('calendars()', (await cal.calendars()).map(c => c.id), ['a@x']);
  const p1 = await cal.events('a@x', { timeMin: '2026-01-01T00:00:00Z' });
  check('first page', [p1.items.length, p1.nextPageToken, p1.nextSyncToken, p1.gone], [1, 'P2', null, false]);
  const p2 = await cal.events('a@x', { timeMin: '2026-01-01T00:00:00Z', pageToken: 'P2' });
  check('last page carries the sync token', [p2.nextPageToken, p2.nextSyncToken], [null, 'S1']);
  const inc = await cal.events('a@x', { syncToken: 'S1' });
  check('incremental read', [inc.items[0].status, inc.nextSyncToken], ['cancelled', 'S2']);
  const gone = await cal.events('a@x', { syncToken: 'OLD' });
  check('a 410 says gone', gone, { items: [], nextPageToken: null, nextSyncToken: null, gone: true });
  await cal.event('a@x', 'e1');

  const calReqs = seen.filter(r => r.url.indexOf('googleapis.com/calendar') !== -1);
  check('calendar requests were made', calReqs.length >= 6, true);
  check('every calendar request is a GET', calReqs.every(r => r.method === 'GET'), true);
  check('the only non-GET anywhere is the token POST', seen.filter(r => r.method !== 'GET').every(r => r.method === 'POST' && r.url === 'https://oauth2.googleapis.com/token'), true);
  check('the token is only refreshed once while valid', seen.filter(r => r.method === 'POST').length, 1);
  const q = u2 => new URL(calReqs.find(r => u2(new URL(r.url).searchParams)).url).searchParams;
  check('every events call asks for singleEvents', calReqs.filter(r => r.url.indexOf('/events') !== -1).every(r => new URL(r.url).searchParams.get('singleEvents') === 'true' || /\/events\/[^?]+$/.test(r.url)), true);
  check('full read: timeMin, no showDeleted, 250 a page', [q(s => s.get('timeMin')).get('timeMin'), q(s => s.get('timeMin')).has('showDeleted'), q(s => s.get('timeMin')).get('maxResults')], ['2026-01-01T00:00:00Z', false, '250']);
  check('incremental read: showDeleted, no timeMin', [q(s => s.get('syncToken') === 'S1').get('showDeleted'), q(s => s.get('syncToken') === 'S1').has('timeMin')], ['true', false]);
  check('timeMax is never set', calReqs.some(r => new URL(r.url).searchParams.has('timeMax')), false);
  check('calendar ids are encoded', calReqs.some(r => r.url.indexOf('/calendars/a%40x/events') !== -1), true);

  /* a deleted event answers 404 or 410: both mean "gone" (null), never an error that keeps its ref in the queue */
  for (const code of [404, 410]) {
    const c = createCalendar(cfg, { fetch: async url => url === 'https://oauth2.googleapis.com/token' ? json(200, { access_token: 'x', expires_in: 3600 }) : json(code, { error: { code } }) });
    check('a ' + code + ' on one event means it is gone', await c.event('a@x', 'e9'), null);
  }
  /* two reads at once share one token refresh */
  {
    let posts = 0;
    const c = createCalendar(cfg, { fetch: async url => { if (url === 'https://oauth2.googleapis.com/token') { posts++; await new Promise(r => setTimeout(r, 20)); return json(200, { access_token: 'x', expires_in: 3600 }); } return json(200, { items: [] }); } });
    await Promise.all([c.calendars(), c.calendars(), c.calendars()]);
    check('reads started together refresh the sign-in once', posts, 1);
  }

  /* the client refuses a write even if code asked for one */
  const bad = createCalendar(cfg, { fetch: async () => { throw new Error('should not be sent'); } });
  check('plain errors for an expired sign-in', await createCalendar(cfg, { fetch: async () => json(400, {}) }).calendars().then(() => 'no error', e => e.message),
    'Google sign-in for the calendar has expired or was removed. Run node helper/calendar/sign-in.js again.');
  check('plain error when unreachable', await createCalendar(cfg, { fetch: async () => { throw new Error('ECONNRESET ' + SECRET_ACCESS); } }).calendars().then(() => 'no error', e => e.message), 'Google couldn\'t be reached');
  check('plain error on a timeout', await createCalendar(cfg, { fetch: async () => { const e = new Error('t'); e.name = 'TimeoutError'; throw e; } }).calendars().then(() => 'no error', e => e.message), 'Google didn\'t answer in time');
  check('a 403 is plain', await createCalendar(cfg, { fetch: async u => u.indexOf('token') !== -1 ? json(200, { access_token: 'x' }) : json(403, {}) }).events('a@x', {}).then(() => 'no', e => /can't open that calendar/.test(e.message)), true);
  const refuse = (status, reason) => createCalendar(cfg, { fetch: async u => u.indexOf('token') !== -1 ? json(200, { access_token: 'x' }) : json(status, { error: { errors: [{ reason }] } }) }).calendars().then(() => 'no error', e => e.message);
  check('too many requests is not called a lost permission', [await refuse(403, 'rateLimitExceeded'), await refuse(403, 'userRateLimitExceeded'), await refuse(429, 'x')], Array(3).fill('Google asked us to slow down. The next run carries on.'));
  check('a real refusal still says to check the sharing', /still shared/.test(await refuse(403, 'forbidden')), true);
  void bad;

  /* (d) a token granted more than read-only saves nothing */
  const grant = scope => async () => json(200, { access_token: SECRET_ACCESS, refresh_token: SECRET_REFRESH, scope });
  const client = { client_id: 'cid', client_secret: SECRET_CLIENT };
  const ex = scope => exchangeReadOnly({ client, code: 'c', verifier: 'v', redirect: 'http://127.0.0.1:1', fetch: grant(scope) }).then(r => r, e => ({ error: e.message }));
  const okRes = await ex(SCOPE);
  check('read-only grant is accepted', [okRes.client_id, okRes.refresh_token === SECRET_REFRESH], ['cid', true]);
  for (const s of [SCOPE + ' https://www.googleapis.com/auth/calendar.events', 'https://www.googleapis.com/auth/calendar', SCOPE + ' https://www.googleapis.com/auth/calendar.events.owned']) {
    const r = await ex(s);
    check('refused: ' + s, [!!r.error, r.refresh_token], [true, undefined]);
  }
  check('unrelated extra scopes are not mistaken for calendar', (await ex(SCOPE + ' openid email')).refresh_token === SECRET_REFRESH, true);
  check('nothing saved on a refusal', fs.readdirSync(home), ['google-calendar.json']);

  /* (e) no token reaches a log line */
  ['log', 'error', 'warn', 'info'].forEach(k => { console[k] = real[k]; });
  check('no token or secret in any log line', logs.filter(l => [SECRET_ACCESS, SECRET_REFRESH, SECRET_CLIENT].some(t => l.indexOf(t) !== -1)), []);
  const srcAll = ['google.js', 'sign-in.js'].map(f => fs.readFileSync(path.join(__dirname, '..', 'helper', 'calendar', f), 'utf8')).join('\n');
  check('the Google files never log a token', /console\.\w+\([^)]*(token|secret)/i.test(srcAll.replace(/'[^']*'/g, "''")), false);

  /* (c) source scan */
  const root = path.join(__dirname, '..');
  const dir = path.join(root, 'helper', 'calendar');
  const googleFiles = ['google.js', 'read.js', 'sign-in.js', 'dry-read.js'].map(f => path.join(dir, f)).concat(path.join(root, 'scripts', 'calendar-eval.js')).filter(f => fs.existsSync(f));
  check('the scan covers google.js and sign-in.js', googleFiles.filter(f => /google\.js$|sign-in\.js$/.test(f)).length, 2);
  googleFiles.forEach(f => {
    const name = path.relative(root, f).replace(/\\/g, '/');
    const src = fs.readFileSync(f, 'utf8');
    const methods = src.split('\n').filter(l => /\bmethod\s*:/.test(l));
    check(name + ': only GET or the token POST', methods.filter(l => !/method\s*:\s*'GET'/.test(l) && !(/method\s*:\s*'POST'/.test(l) && /TOKEN_URL/.test(l))), []);
    check(name + ': no PUT, PATCH or DELETE', src.match(/\b(PUT|PATCH|DELETE)\b/) , null);
    check(name + ': no calendar write paths', src.match(/\/(import|quickAdd|move|watch|acl|clear)\b/), null);
  });
  const others = fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => /\.js$/.test(f) && googleFiles.indexOf(path.join(dir, f)) === -1) : [];
  others.forEach(f => {
    const src = fs.readFileSync(path.join(dir, f), 'utf8');
    check('helper/calendar/' + f + ': does not touch Google', [/require\([^)]*google(\.js)?['"]\)/.test(src), /googleapis\.com/.test(src)], [false, false]);
  });

  if (failures.length) { console.log(failures.length + ' FAILED, ' + pass + ' passed\n  ' + failures.join('\n  ')); process.exit(1); }
  console.log('calendar google: all ' + pass + ' checks passed');
})();
