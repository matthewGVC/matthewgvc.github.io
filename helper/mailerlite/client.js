/* helper/mailerlite/client.js: the way into MailerLite for the Delray newsletter link (Matt, 2026-12-21).

   1. TWO CALLS, and send() is the only place a request is made: ask about one address (GET), and add addresses to the
      "Delray Drip Campaign" list (POST, to one path written out below). MailerLite has no read-only key, so the fence
      is here. The add always says trigger_automations: false (MailerLite's own default is true) and never asks for a
      person who left to be brought back.
   2. No email address leaves in words: an error carries a fixed code and, at most, an HTTP status. Never a body, a
      request path or a parse message.
   3. Caps in code: at most one request a second, and `perRun` requests (never above PER_RUN). No retries at all: a 429
      or any refusal ends the run.
   4. The key lives in <home>\mailerlite.json ({ token }). It is read here at run time, never logged and never printed.

     const ml = createMailerLite();
     await ml.lookup(address)       → { status: 'none' } or { status, groups: [ids] }
     await ml.addToDelray([...])    → nothing; a refusal throws with .status 4xx, anything unclear throws without one
     ml.used()                      → requests made

   Codes: signin (401), busy (429), toomany (the cap), network, other. scripts/test-newsletter.js holds it to this.
   MailerLite's pages: https://developers.mailerlite.com/docs/subscribers.html and /docs/groups.html (read 2026-12-21). */
'use strict';
const fs = require('fs');
const path = require('path');
const https = require('https');

const HOST = 'connect.mailerlite.com';
const DELRAY = '170238093485409379';   // the "Delray Drip Campaign" list: the only one anybody is added to
const ADD_PATH = 'groups/' + DELRAY + '/import-subscribers';
const PER_RUN = 100, GAP_MS = 1000, KEY_FILE = 'mailerlite.json';
const STATUSES = ['active', 'unsubscribed', 'unconfirmed', 'bounced', 'junk'];

const homeDir = () => process.env.GVC_HELPER_HOME || path.join(require('os').homedir(), '.gvc-helper');
const norm = v => String(v == null ? '' : v).trim().toLowerCase();
const stop = (why, code, status) => Object.assign(new Error(why), { code, status });

function readToken(home) {
  let raw, d;
  try { raw = fs.readFileSync(path.join(home, KEY_FILE), 'utf8'); } catch (e) { throw stop('No ' + KEY_FILE + ' in the helper\'s home.', 'signin'); }
  try { d = JSON.parse(raw.replace(/^\uFEFF/, '')); } catch (e) { throw stop(KEY_FILE + ' is not valid JSON.', 'signin'); }
  const t = d && typeof d.token === 'string' ? d.token.trim() : '';
  if (!t) throw stop(KEY_FILE + ' has no token.', 'signin');
  return t;
}

/* The one place a request is made: a GET for a path, or, with `addresses`, the one POST. */
function send(token, wanted, addresses) {
  const adding = Array.isArray(addresses);
  const body = adding ? JSON.stringify({ subscribers: addresses.map(email => ({ email })), trigger_automations: false }) : null;
  return new Promise((resolve, reject) => {
    const headers = { Authorization: 'Bearer ' + token, Accept: 'application/json' };
    if (adding) { headers['Content-Type'] = 'application/json'; headers['Content-Length'] = Buffer.byteLength(body); }
    const req = https.request({ method: adding ? 'POST' : 'GET', host: HOST, path: '/api/' + (adding ? ADD_PATH : wanted), timeout: 30000, headers }, res => {
      let got = '';
      res.setEncoding('utf8');
      res.on('data', c => { got += c; });
      res.on('end', () => resolve({ status: res.statusCode, body: got }));
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
    req.end(body || undefined);
  });
}

function createMailerLite(o) {
  o = o || {};
  const token = readToken(o.home || homeDir()), transport = o.transport || send, now = o.now || Date.now;
  const sleep = o.sleep || (ms => new Promise(r => setTimeout(r, ms)));
  const perRun = Math.min(o.perRun || PER_RUN, PER_RUN);
  let n = 0, last = -Infinity;

  async function ask(wanted, addresses) {
    if (n >= perRun) throw stop('MailerLite: this run has made its ' + perRun + ' requests. Stopped.', 'toomany');
    const gap = GAP_MS - (now() - last);
    if (gap > 0) await sleep(gap);
    last = now(); n++;
    let r;
    try { r = await transport(token, wanted, addresses); } catch (e) { throw stop('MailerLite did not answer.', 'network'); }
    if (r.status === 401) throw stop('MailerLite refused the key.', 'signin', 401);
    if (r.status === 429) throw stop('MailerLite said "too many requests". Stopped; nothing retries.', 'busy', 429);
    return r;
  }

  return {
    async lookup(address) {
      const a = norm(address);
      if (!/^[^\s@]+@[^\s@]+$/.test(a)) throw stop('MailerLite: that is not an address.', 'other');
      const r = await ask('subscribers/' + encodeURIComponent(a));
      if (r.status === 404) return { status: 'none' };
      if (r.status !== 200) throw stop('MailerLite answered ' + r.status + '.', 'other', r.status);
      let d;
      try { d = JSON.parse(r.body).data; } catch (e) { throw stop('MailerLite sent something that is not JSON.', 'other'); }
      if (!d || norm(d.email) !== a || !STATUSES.includes(d.status) || !Array.isArray(d.groups)) throw stop('MailerLite: an answer came back in a shape this doesn\'t know.', 'other');
      return { status: d.status, groups: d.groups.map(g => String(g && g.id)) };
    },
    async addToDelray(addresses) {
      const list = addresses.map(norm);
      if (!list.length || list.some(a => !/^[^\s@]+@[^\s@]+$/.test(a))) throw stop('MailerLite: nobody to add, or not an address.', 'other', 400);
      const r = await ask(ADD_PATH, list);
      if (r.status < 200 || r.status > 299) throw stop('MailerLite answered ' + r.status + '.', 'other', r.status);
    },
    used: () => n
  };
}

module.exports = { createMailerLite, readToken, STATUSES, PER_RUN, HOST, DELRAY, KEY_FILE };
