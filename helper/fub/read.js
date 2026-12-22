/* helper/fub/read.js: the read-only way into Follow Up Boss (Matt, 2026-12-15: "just read, understand, and connect").

   Follow Up Boss has no read-only key: a key can do whatever its user can, and a write there (a new lead, a tag,
   a stage, a note) can start an automation that texts or emails a real lead. So the reading is fenced here:

   1. THIS FILE CAN ONLY READ. Every request is built in one place, send(), with the method written out as GET and
      the host fixed. There is no argument that changes either, and no other place a request is made.
   2. Only the paths in PATHS are asked, as /v1/<path> or /v1/<path>/<number>.
   3. /people is asked only for the columns in PEOPLE_FIELDS: no names, phones, emails or addresses. A map needs
      counts, not people. ONE exception, for the Delray newsletter (Matt, 2026-12-21: only people who signed up):
      tickedForms() returns, for a website form sent with the newsletter box ticked, the address typed in it, in memory
      only. A form without the tick gives nothing. The sites, the words and the types are fixed here, get() still
      refuses emails, and nothing that calls it may log, store or print an address.
   4. Caps in code (the project's cost rule): at most PER_SECOND requests a second, PER_RUN a run and PER_DAY a
      day (counted in <home>\fub-usage.json: { day, n }, nothing else). A 429 waits what Follow Up Boss asks,
      once; a second 429 stops the run. Nothing here retries in a loop and nothing runs on a timer.
   5. The key lives in <home>\fub.json ({ apiKey, system, systemKey }), which Matt makes himself. It is read
      here at run time, never logged, never printed, never put in an error.

   It is run by hand, and once a day at 5:00 by helper/fub/job.js, which reads people for counts only (stage 11d).
   Nothing here runs on the helper's every-minute tick, and nothing reads in a loop.
   Every error it throws carries a fixed .code (never Follow Up Boss's own words): signin (a 401), busy (a second 429),
   toomany (the run cap or the day cap), network (no answer, or none within 30 seconds), other (an answer that isn't JSON).
   Any other refusal keeps its HTTP status in .status and has no code.

     const fub = createFub();                 reads <home>\fub.json
     await fub.get('stages', { limit: 100 })  → the parsed JSON
     await fub.tickedForms(sinceMs)           → [{ id, site, created, email }], newest first; id is the event's
     fub.status()                             → { day, today, thisRun, perRun, perDay }

     node helper/fub/read.js hello            3 requests: whose key this is, its role, and the limits
     node helper/fub/read.js newest [sort]    1 request: the created dates of 3 people (sort created, or -created), to see
                                              which way the order runs (stage 11d fact 4)

   scripts/test-fub-read.js holds it to all of the above. */
const fs = require('fs');
const path = require('path');
const https = require('https');

const HOST = 'api.followupboss.com';
const PER_SECOND = 5, PER_RUN = 1500, PER_DAY = 3000, LONGEST_WAIT_S = 30;
const KEY_FILE = 'fub.json', USAGE_FILE = 'fub-usage.json';

/* every resource the map reads; ':id' marks the ones also read one at a time. Set-up and counts only: nothing
   that carries a conversation (notes, texts, emails, calls) is listed, and a new path is added here on purpose. */
const PATHS = {
  'identity': 0, 'me': 0, 'rateLimit/limits': 0, 'rateLimit/usage': 0,
  'users': ':id', 'teams': ':id', 'groups': ':id', 'groups/roundRobin': 0, 'ponds': ':id', 'teamInboxes': 0,
  'stages': ':id', 'timeframes': 0, 'customFields': ':id', 'pipelines': ':id', 'dealCustomFields': ':id',
  'appointmentTypes': ':id', 'appointmentOutcomes': ':id',
  'actionPlans': 0, 'actionPlansPeople': 0, 'automations': ':id', 'automationsPeople': ':id',
  'templates': ':id', 'textMessageTemplates': ':id', 'emCampaigns': 0,
  'smartLists': ':id', 'webhooks': ':id', 'webhookEvents': ':id',
  'people': 0, 'events': ':id'
};

/* what a person's row may carry out of Follow Up Boss: where they came from, where they sit, who has them */
const PEOPLE_FIELDS = ['id', 'created', 'updated', 'createdVia', 'lastActivity', 'stage', 'stageId', 'source', 'sourceId', 'sourceUrl',
  'contacted', 'price', 'timeframeId', 'assignedUserId', 'assignedPondId', 'assignedLenderId', 'tags', 'claimed', 'firstToClaimOffer'];

/* the one read that carries an address: a form from one of these sites whose LAST answer is the newsletter box, ticked.
   Follow Up Boss keeps a form's answers in the event's description as "label: value" joined by " | "; a box that isn't
   ticked isn't sent at all. A website form has come as either type (seen 2026-12-21), so both are read. */
const FORM_SITES = ['casaavenidadelray.com', 'lerevebocaraton.com', 'theedgedelray.com'], FORM_TYPES = ['General Inquiry', 'Registration'];
const BOX = 'Send me the monthly Delray newsletter. I can unsubscribe at any time.', FORM_PAGE = 100, FORM_PAGES = 10;
const norm = v => String(v == null ? '' : v).trim().toLowerCase();
const answers = d => String(d == null ? '' : d).split(' | ');
const ticked = d => { const last = norm(answers(d).pop()); return last === norm(BOX) + ': on' || last === norm(BOX) + ': yes'; };
const typedEmail = d => { const m = answers(d).map(a => /^\s*e-?mail(?: address)?\s*\*?\s*:\s*(\S+)\s*$/i.exec(a)).find(Boolean); return m && /^[^\s@|,;<>"]+@[^\s@|,;<>"]+\.[^\s@|,;<>".]{2,}$/.test(m[1]) ? norm(m[1]) : ''; };

const dayOf = ms => { const d = new Date(ms), p = n => String(n).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); };
const stopped = (why, code) => Object.assign(new Error(why), { stopped: true, code });

function homeDir() { return process.env.GVC_HELPER_HOME || path.join(require('os').homedir(), '.gvc-helper'); }

/* <home>\fub.json. Notepad may put a byte-order mark first; that is taken off. The values never leave this file. */
function readKey(home) {
  let raw;
  try { raw = fs.readFileSync(path.join(home, KEY_FILE), 'utf8'); }
  catch (e) { throw new Error('No ' + KEY_FILE + ' in ' + home + ': Matt makes it (docs/fub has the steps).'); }
  let d;
  try { d = JSON.parse(raw.replace(/^﻿/, '')); }
  catch (e) { throw new Error(KEY_FILE + ' is not valid JSON (check the quotes and commas).'); }
  const s = v => (typeof v === 'string' ? v.trim() : '');
  if (!s(d && d.apiKey)) throw new Error(KEY_FILE + ' has no apiKey.');
  return { apiKey: s(d.apiKey), system: s(d.system), systemKey: s(d.systemKey) };
}

/* 'stages' or 'stages/12' → the same, checked; anything else is refused before a request exists */
function checkPath(p) {
  const clean = String(p || '').replace(/^\/+|\/+$/g, '');
  if (Object.prototype.hasOwnProperty.call(PATHS, clean)) return clean;
  const m = /^(.+)\/(\d+)$/.exec(clean);
  if (m && PATHS[m[1]] === ':id') return clean;
  throw new Error('Not a path this reader asks: ' + clean);
}

function queryOf(p, query) {
  const q = Object.assign({}, query || {});
  if (p === 'people') {
    const asked = q.fields ? String(q.fields).split(',').map(x => x.trim()).filter(Boolean) : PEOPLE_FIELDS;
    const bad = asked.filter(f => !PEOPLE_FIELDS.includes(f));
    if (bad.length) throw new Error('People are read without ' + bad.join(', ') + ': counts only, no personal details.');
    q.fields = asked.join(',');
  }
  return Object.keys(q).filter(k => q[k] !== undefined && q[k] !== null).map(k => encodeURIComponent(k) + '=' + encodeURIComponent(q[k])).join('&');
}

/* The one place a request is made. The method and the host are written here and nowhere else. */
function send(key, pathAndQuery) {
  return new Promise((resolve, reject) => {
    const headers = { Authorization: 'Basic ' + Buffer.from(key.apiKey + ':').toString('base64'), Accept: 'application/json' };
    if (key.system && key.systemKey) { headers['X-System'] = key.system; headers['X-System-Key'] = key.systemKey; }
    const req = https.request({ method: 'GET', host: HOST, path: '/v1/' + pathAndQuery, headers, timeout: 30000 }, res => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', c => { body += c; });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
    });
    req.on('timeout', () => req.destroy(new Error('Follow Up Boss did not answer in 30 seconds.')));
    req.on('error', e => reject(Object.assign(new Error('Could not reach Follow Up Boss: ' + (e.code || e.message)), { code: 'network' })));
    req.end();
  });
}

function createFub(o) {
  o = o || {};
  const home = o.home || homeDir(), now = o.now || Date.now;
  const sleep = o.sleep || (ms => new Promise(r => setTimeout(r, ms)));
  const transport = o.transport || send;
  const perRun = Math.min(o.perRun || PER_RUN, PER_RUN), perDay = Math.min(o.perDay || PER_DAY, PER_DAY);
  const key = readKey(home);
  const file = path.join(home, USAGE_FILE);
  let used = { day: dayOf(now()), n: 0 }, thisRun = 0, last = 0, over = null;
  try { const d = JSON.parse(fs.readFileSync(file, 'utf8')); if (d && d.day === used.day) used.n = Number(d.n) || 0; } catch (e) { /* none yet */ }
  const save = () => { try { fs.writeFileSync(file, JSON.stringify(used)); } catch (e) { /* counted in memory */ } };

  async function ask(pathAndQuery) {
    if (used.day !== dayOf(now())) used = { day: dayOf(now()), n: 0 };
    if (thisRun >= perRun) throw (over = stopped('This run has made its ' + perRun + ' requests. Stopped.', 'toomany'));
    if (used.n >= perDay) throw (over = stopped('Today\'s ' + perDay + ' requests to Follow Up Boss are used. It reads again tomorrow.', 'toomany'));
    const gap = 1000 / PER_SECOND - (now() - last);
    if (gap > 0) await sleep(gap);
    last = now(); thisRun++; used.n++; save();
    try { return await transport(key, pathAndQuery); }
    catch (e) { throw Object.assign(e, { code: 'network' }); }
  }

  async function get(p, query) {
    if (over) throw over;
    const clean = checkPath(p);
    if (/^events(\/|$)/.test(clean)) throw new Error('Forms are read by tickedForms() only: what a person typed is in them.');
    return read(clean, queryOf(clean, query));
  }

  async function read(clean, qs) {
    if (over) throw over;
    const full = clean + (qs ? '?' + qs : '');
    let r = await ask(full);
    if (r.status === 429) {
      const wait = Math.min(Math.max(Number(r.headers && r.headers['retry-after']) || 10, 1), LONGEST_WAIT_S);
      await sleep(wait * 1000);
      r = await ask(full);
      if (r.status === 429) throw (over = stopped('Follow Up Boss said "too many requests" twice. Stopped; nothing retries.', 'busy'));
    }
    if (r.status === 401) throw (over = stopped('Follow Up Boss refused the key (401). Check ' + KEY_FILE + '.', 'signin'));
    if (r.status < 200 || r.status > 299) throw Object.assign(new Error('Follow Up Boss answered ' + r.status + ' for ' + clean), { status: r.status });
    try { return JSON.parse(r.body); } catch (e) { throw Object.assign(new Error('Follow Up Boss sent something that is not JSON for ' + clean), { code: 'other' }); }
  }

  async function tickedForms(sinceMs) {
    const stop = why => Object.assign(new Error('The website forms could not be read whole: ' + why), { code: 'other' });
    if (!Number.isFinite(sinceMs)) throw stop('no first day was given.');
    const seen = new Map();
    for (const type of FORM_TYPES) {
      let prev = Infinity, done = false;
      for (let p = 0; p < FORM_PAGES && !done; p++) {
        const page = await read('events', 'type=' + encodeURIComponent(type) + '&sort=-created&limit=' + FORM_PAGE + '&offset=' + p * FORM_PAGE);
        const rows = page && Array.isArray(page.events) ? page.events : null;
        if (!rows) throw stop('an answer had no forms in it.');
        for (const e of rows) {
          const at = e && e.id !== undefined && e.id !== null ? Date.parse(e.created) : NaN;
          if (!Number.isFinite(at) || at > prev || e.type !== type) throw stop('they came in an order or a kind this doesn\'t know.');
          prev = at;
          if (at < sinceMs) { done = true; break; }
          const site = norm(e.source);
          if (FORM_SITES.includes(site) && ticked(e.description)) seen.set(e.id, { id: e.id, site, created: at, email: typedEmail(e.description) });
        }
        if (rows.length < FORM_PAGE) done = true;
      }
      if (!done) throw stop('there were more than ' + FORM_PAGE * FORM_PAGES + ' of one kind.');
    }
    return [...seen.values()].sort((a, b) => b.created - a.created);
  }

  return { get, tickedForms, status: () => ({ day: used.day, today: used.n, thisRun, perRun, perDay, registered: !!(key.system && key.systemKey) }) };
}

/* node helper/fub/read.js hello: first contact. Says whose key this is and what it may do; prints no secret. */
async function hello(log) {
  const fub = createFub();
  const id = await fub.get('identity'), me = await fub.get('me');
  log('Account: ' + ((id.account && id.account.domain) || '?') + ' (owner: ' + ((id.account && id.account.owner && id.account.owner.name) || '?') + ')');
  log('This key belongs to: ' + ((id.user && id.user.name) || me.name || '?') + ', role ' + (me.role || '?') + (me.isOwner ? ', the account owner' : ''));
  if (fub.status().registered) {
    try { log('Limits: ' + JSON.stringify(await fub.get('rateLimit/limits'))); }
    catch (e) { log('Limits not readable: ' + e.message); }
  } else log('No system registered yet: the lower limits apply (125 requests per 10 seconds).');
  const s = fub.status();
  log('Requests: ' + s.thisRun + ' this run, ' + s.today + ' today of ' + s.perDay + ' allowed.');
}

/* node helper/fub/read.js newest [created|-created]: one request for three people's created dates and nothing else, so the
   way "sort=created" runs is seen before the daily read relies on it. Prints the three dates only. */
async function newest(log, sort, o) {
  const fub = createFub(o);
  const got = await fub.get('people', { fields: 'id,created', limit: 3, sort: sort || 'created' });
  (got.people || []).forEach(p => log(String(p.created)));
}

if (require.main === module) {
  const cmd = process.argv[2], sort = process.argv[3];
  if (cmd === 'hello') hello(m => console.log(m)).catch(e => { console.log('Stopped: ' + e.message); process.exit(1); });
  else if (cmd === 'newest' && (!sort || sort === 'created' || sort === '-created')) newest(m => console.log(m), sort).catch(e => { console.log('Stopped: ' + e.message); process.exit(1); });
  else { console.log('Usage: node helper/fub/read.js hello | node helper/fub/read.js newest [created|-created]'); process.exit(1); }
}

module.exports = { createFub, newest, checkPath, queryOf, readKey, PATHS, PEOPLE_FIELDS, PER_SECOND, PER_RUN, PER_DAY, HOST };
