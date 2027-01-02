/* ============================================================
   GVC HELPER — the small program on Matt's PC that does what a browser
   can't (plan §4): read Douglas Elliman's team page, and save PDFs into
   Drive folders.

   Listens on http://127.0.0.1:47610 only (never the office network).
   Every request must come from the workspace's own address
   (https://matthewgvc.github.io; the local preview at http://localhost:8080
   only when config.json says "allowLocalSite": true), and every route except
   /health must carry the pairing code (header X-GVC-Pair) that
   `node helper/pair.js` prints. After 20 different wrong codes in 15 minutes no code is
   accepted until they have passed, or the helper is restarted. Chrome's
   "private network" preflight is answered so the https site may call it.

     node helper/server.js          start (Task Scheduler does this at log on)
     route('POST', '/job-tree', fn)  routes: fn(body, cfg) → Promise<{ok, …}>
     route('POST', '/piece', fn, { maxBody: 40 MB })   a bigger body for one route (default 1 MB)

   Errors go back as {ok: false, error: '<plain sentence>'}.
   ============================================================ */
'use strict';

const http = require('http'), crypto = require('crypto');
const { loadConfig } = require('./config.js');
const VERSION = require('./package.json').version || '0.1.0';

const SITE = 'https://matthewgvc.github.io', LOCAL_SITE = 'http://localhost:8080';
const MAX_WRONG = 20, WRONG_MS = 15 * 60 * 1000;
const LOCKED = 'Too many wrong pairing codes. Wait 15 minutes, or restart the desktop app, then try again.';
const MAX_BODY = 1024 * 1024;
const routes = {};
let runner = null;   // the daily jobs (runner.js), started only with the helper's account

/* the newest Asana run (plain or full) for /health; the token itself is never shown */
function healthAsana(cfg, r) {
  if (!cfg.asanaToken) return 'no token yet';
  const lr = r ? r.lastRuns() : {};
  const a = [lr.asana, lr.asanaFull].filter(Boolean).sort((x, y) => (x.at < y.at ? 1 : -1))[0];
  return a ? Object.assign({ at: a.at, ok: a.ok }, a.error ? { error: a.error } : {}) : { at: null, ok: null };
}

function route(method, path, handler, opts) {
  routes[method + ' ' + path] = { fn: handler, maxBody: (opts && opts.maxBody) || MAX_BODY };
}

function send(res, status, body, origin) {
  const h = { 'content-type': 'application/json', vary: 'Origin' };
  if (origin) h['access-control-allow-origin'] = origin;
  res.writeHead(status, h);
  res.end(JSON.stringify(body));
}

/* Over the limit: the rest is read and dropped, so the answer still reaches the browser. */
function readBody(req, limit) {
  limit = limit || MAX_BODY;
  return new Promise((resolve, reject) => {
    let size = 0, over = false;
    const chunks = [];
    req.on('data', c => {
      size += c.length;
      if (over) { if (size > limit + 16 * 1024 * 1024) req.destroy(); return; }   // drained 16 MB past the limit, then cut off
      if (size > limit) { over = true; chunks.length = 0; return; }
      chunks.push(c);
    });
    req.on('error', reject);
    req.on('end', () => {
      if (over) return reject(Object.assign(new Error('That request is too large.'), { status: 413 }));
      const text = Buffer.concat(chunks).toString('utf8');
      if (!text) return resolve({});
      try { resolve(JSON.parse(text)); } catch (e) { reject(new Error('That request wasn\'t valid JSON.')); }
    });
  });
}

/* The pairing code, checked in a time that says nothing about how close a guess was. → 'ok', 'no', or 'locked' once
   MAX_WRONG different wrong codes came in the last WRONG_MS (then even the right one waits, or a guess would still be
   answered). No code at all isn't a guess, and one wrong code sent again and again is one guess: a browser left with an
   old code asks every few seconds and must not lock the others out. */
function pairing(cfg) {
  const clock = cfg.now || Date.now;
  const digest = s => crypto.createHash('sha256').update(String(s)).digest();
  const wrong = new Map();   // digest of the code → when it last came
  return code => {
    wrong.forEach((at, k) => { if (clock() - at >= WRONG_MS) wrong.delete(k); });
    if (!code) return 'no';
    if (wrong.size >= MAX_WRONG) return 'locked';
    if (crypto.timingSafeEqual(digest(code), digest(cfg.pairCode))) return 'ok';
    wrong.set(digest(code).toString('hex'), clock());
    return 'no';
  };
}

function handle(cfg) {
  const origins = cfg.allowLocalSite === true ? [SITE, LOCAL_SITE] : [SITE];
  const check = pairing(cfg);
  return (req, res) => {
    const origin = req.headers.origin;
    const allowed = origins.indexOf(origin) !== -1;
    const path = req.url.split('?')[0];

    if (!allowed) return send(res, 403, { ok: false, error: 'Not allowed from here.' });

    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'access-control-allow-origin': origin,
        'access-control-allow-methods': 'GET, POST',
        'access-control-allow-headers': 'content-type, x-gvc-pair',
        'access-control-allow-private-network': 'true',
        'access-control-max-age': '600',
        vary: 'Origin'
      });
      return res.end();
    }

    if (req.method === 'GET' && path === '/health') {
      // unpaired: liveness only; the account and run details only for a paired browser
      const paired = check(req.headers['x-gvc-pair']) === 'ok';
      const body = { ok: true, version: VERSION, paired };
      if (paired) { body.account = !!(cfg.helperEmail && cfg.helperPassword); body.lastRuns = runner ? runner.lastRuns() : {}; body.asana = healthAsana(cfg, runner); body.usage = runner && runner.usage ? runner.usage() : null; }
      return send(res, 200, body, origin);
    }

    const pair = check(req.headers['x-gvc-pair']);
    if (pair === 'locked') return send(res, 429, { ok: false, error: LOCKED }, origin);
    if (pair !== 'ok') {
      return send(res, 403, { ok: false, error: 'This browser isn\'t paired with the helper yet.' }, origin);
    }

    const r = routes[req.method + ' ' + path];
    if (!r) return send(res, 404, { ok: false, error: 'The helper has no ' + path + '.' }, origin);

    if (+req.headers['content-length'] > r.maxBody) {
      res.setHeader('connection', 'close');
      send(res, 413, { ok: false, error: 'That request is too large.' }, origin);
      return req.destroy();
    }
    readBody(req, r.maxBody)
      .then(body => r.fn(body, cfg))
      .then(out => send(res, out && out.status || 200, out, origin))
      .catch(e => send(res, e.status || 500, { ok: false, error: e.message || String(e) }, origin));
  };
}

function startServer(cfg) {
  cfg = cfg || loadConfig();
  return new Promise((resolve, reject) => {
    const server = http.createServer(handle(cfg));
    server.on('error', reject);
    server.listen(cfg.port, '127.0.0.1', () => resolve(server));
  });
}

/* The port first, then the asks to start a development (dev-make.js): a second copy of the app never gets the port, so it never works them.
   start(cfg) → the maker, or null with no account; whatever it throws, the app goes on. */
function startWhenBound(cfg, start, log) {
  return startServer(cfg).then(server => {
    log('GVC helper listening on http://127.0.0.1:' + server.address().port);
    try { log(start(cfg) ? 'Developments on: every 15 seconds, when start-dev.json says so.' : 'No helper account yet: developments off.'); }
    catch (e) { log('Developments failed to start: ' + e.message); }
    return server;
  });
}

/* The start-up line: the daily jobs that are really switched on (runner.js's startRunner wires them).
   on = { budget, calendar, leads, newsletter, site, mail }: whether the Google budget sign-in, the calendar sign-in, the Follow Up Boss key file,
   the newsletter's switch with both its keys, and the mail sign-in exist. */
function dailyJobsLine(cfg, on) {
  on = on || {};
  const jobs = ['DE 7:00', 'scan 2:00', 'backup 2:30', 'facts backup 2:45'], off = [];
  if (cfg.asanaToken) jobs.push('Asana every 30 minutes (full 3:00, People 3:15)', 'edits to Asana every minute', 'the pipeline read 4:30', 'the track record 4:45');
  else off.push('Asana off until its token is in the config');
  if (on.budget) jobs.push('the budget read hourly');
  if (on.calendar) jobs.push('the calendar read once an hour');
  if (on.leads) jobs.push('the leads read 5:00 (counts only)');
  if (on.newsletter) jobs.push('the newsletter sign-ups 5:20');
  if (on.site) jobs.push('the team website 7:30');
  if (cfg.driveFollowsNames === true) jobs.push('Drive following Asana renames every minute');
  if (on.mail) jobs.push('the Sunday email 18:00');
  else off.push('the Sunday email off until node helper/mail/sign-in.js');
  if (on.teamWeekly) jobs.push('the team\'s weekly emails Sundays 18:00 New York');
  return 'Daily jobs on: ' + jobs.join(', ') + off.map(x => '; ' + x).join('') + '.';
}

module.exports = { startServer, startWhenBound, route, healthAsana, dailyJobsLine, VERSION };

if (require.main === module) {
  require('./routes.js');
  const cfg = loadConfig();
  // one look every 15 seconds for all of them (look.js, 0064)
  let look = null;
  try { look = require('./look.js').startLook(cfg); } catch (e) { console.log('The one look failed to start, so each worker looks for itself: ' + e.message); }
  require('./runner.js').startRunner(cfg, look).then(r => {
    runner = r;
    const ready = f => { try { return !!f(); } catch (e) { return false; } };
    console.log(r ? dailyJobsLine(cfg, {
      budget: ready(() => require('./budget/sheets.js').createSheets(cfg).ready()),
      calendar: ready(() => require('./calendar/google.js').createCalendar(cfg).ready()),
      leads: ready(() => require('./runner.js').leadsReady(cfg)),
      newsletter: ready(() => { const N = require('./mailerlite/newsletter.js'), home = cfg.home || require('./config.js').home(); return N.isOn(home); }),
      site: ready(() => require('./site/job.js').ready(cfg.home || require('./config.js').home())),
      mail: ready(() => require('./mail/gmail.js').createMail(cfg).ready()),
      teamWeekly: ready(() => { const T = require('./weekly/team.js'); return T.setting(T.homeOf(cfg)).on && require('./mail/gmail.js').createMail(cfg).ready(); })
    }) : 'No helper account yet: daily jobs off.');
  }, e => console.log('Daily jobs failed to start: ' + e.message));
  // 0017: the job pieces asked for on the job page, made here (piece-build.js)
  try { console.log(require('./piece-build.js').startBuilder(cfg, look) ? 'Piece requests on: every 15 seconds.' : 'No helper account yet: piece requests off.'); }
  catch (e) { console.log('Piece requests failed to start: ' + e.message); }
  // 0033: the property folders asked for on the job page, the Add a property page, the Errors page or by the scan (folder-make.js)
  try { console.log(require('./folder-make.js').startMaker(cfg, look) ? 'Folder requests on: every 15 seconds.' : 'No helper account yet: folder requests off.'); }
  catch (e) { console.log('Folder requests failed to start: ' + e.message); }
  // 0054: the developments asked for on Start a development, or Make its Asana project (dev-make.js)
  // 0073: what a person changed about a development in Asana from its page or the pipeline (dev-asks.js), once this copy has the port too
  // 0098: the asks that are tasks in Creative Requests too (ask-tasks.js)
  startWhenBound(cfg, c => {
    try { require('./ask-tasks.js').startAskTasks(c, { look }); } catch (e) { console.log('Requests in Asana failed to start: ' + e.message); }
    try { require('./dev-asks.js').startDevAsks(c, { look }); } catch (e) { console.log('Development changes failed to start: ' + e.message); }
    return require('./dev-make.js').startDevMaker(c, { look });
  }, m => console.log(m));
}
