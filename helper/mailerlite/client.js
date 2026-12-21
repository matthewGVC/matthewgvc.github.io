/* helper/mailerlite/client.js: the way into MailerLite for the Delray newsletter link (Matt, 2026-12-21).

   1. THIS FILE CAN ONLY READ for now. Every request is built in send(), with the method written out as GET and the host
      fixed. MailerLite has no read-only key, so the fence is here.
   2. No email address leaves in words: an error carries a fixed code and, at most, an HTTP status. Never a body, a
      request path or a parse message.
   3. Caps in code: at most one request a second, and `perRun` requests (never above PER_RUN). No retries at all: a 429
      or any refusal ends the run.
   4. The key lives in <home>\mailerlite.json ({ token }). It is read here at run time, never logged and never printed.

     const ml = createMailerLite();
     await ml.subscribers('active')        → every address with that status, lower case (whole list, or it throws)
     await ml.groupMembers(id, 'active')   → the same, for one group
     await ml.automationsFor(groupId)      → [{ name, on }]: automations that start when someone joins the group
     ml.used()                             → requests made

   Codes: signin (401), busy (429), toomany (the cap), network, other. scripts/test-newsletter.js holds it to this. */
'use strict';
const fs = require('fs');
const path = require('path');
const https = require('https');

const HOST = 'connect.mailerlite.com';
const PER_RUN = 100, GAP_MS = 1000, PAGE = 1000, KEY_FILE = 'mailerlite.json';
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

/* The one place a request is made. */
function send(token, pathAndQuery) {
  return new Promise((resolve, reject) => {
    const req = https.request({ method: 'GET', host: HOST, path: '/api/' + pathAndQuery, timeout: 30000,
      headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' } }, res => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', c => { body += c; });
      res.on('end', () => resolve({ status: res.statusCode, body }));
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
    req.end();
  });
}

function createMailerLite(o) {
  o = o || {};
  const token = readToken(o.home || homeDir()), transport = o.transport || send, now = o.now || Date.now;
  const sleep = o.sleep || (ms => new Promise(r => setTimeout(r, ms)));
  const perRun = Math.min(o.perRun || PER_RUN, PER_RUN);
  let n = 0, last = 0;

  async function read(pathAndQuery) {
    if (n >= perRun) throw stop('MailerLite: this run has made its ' + perRun + ' requests. Stopped.', 'toomany');
    const gap = GAP_MS - (now() - last);
    if (gap > 0) await sleep(gap);
    last = now(); n++;
    let r;
    try { r = await transport(token, pathAndQuery); } catch (e) { throw stop('MailerLite did not answer.', 'network'); }
    if (r.status === 401) throw stop('MailerLite refused the key.', 'signin', 401);
    if (r.status === 429) throw stop('MailerLite said "too many requests". Stopped; nothing retries.', 'busy', 429);
    if (r.status !== 200) throw stop('MailerLite answered ' + r.status + '.', 'other', r.status);
    try { return JSON.parse(r.body); } catch (e) { throw stop('MailerLite sent something that is not JSON.', 'other'); }
  }

  /* a whole list by its cursor; a row with no address, or with another status than asked, means the list can't be trusted */
  async function whole(base, status) {
    if (!STATUSES.includes(status)) throw stop('MailerLite: not a status this reads.', 'other');
    const out = new Set(), places = new Set(); let cursor = null;
    for (;;) {
      const page = await read(base + '?filter%5Bstatus%5D=' + status + '&limit=' + PAGE + (cursor ? '&cursor=' + encodeURIComponent(cursor) : ''));
      if (!page || !Array.isArray(page.data) || !page.meta) throw stop('MailerLite: a list came back in a shape this doesn\'t know.', 'other');
      page.data.forEach(s => {
        if (!s || !norm(s.email) || norm(s.status) !== status) throw stop('MailerLite: a list held something it shouldn\'t.', 'other');
        out.add(norm(s.email));
      });
      cursor = page.meta.next_cursor || null;
      if (!cursor) return [...out];
      if (places.has(cursor)) throw stop('MailerLite: a list repeated its place.', 'other');
      places.add(cursor);
    }
  }

  const id = v => { if (!/^\d+$/.test(String(v))) throw stop('MailerLite: not a group id.', 'other'); return String(v); };
  return {
    subscribers: status => whole('subscribers', status),
    groupMembers: (group, status) => whole('groups/' + id(group) + '/subscribers', status),
    async automationsFor(group) {
      const g = id(group), found = [];
      for (let p = 1; ; p++) {
        const page = await read('automations?limit=100&page=' + p);
        if (!page || !Array.isArray(page.data)) throw stop('MailerLite: the automations came back in a shape this doesn\'t know.', 'other');
        page.data.forEach(a => { if ((a.triggers || []).some(t => (t.group_ids || []).concat((t.groups || []).map(x => x && x.id)).map(String).includes(g))) found.push({ name: String(a.name || ''), on: !!a.enabled }); });
        if (!page.meta || !(page.meta.last_page > p)) return found;
      }
    },
    used: () => n
  };
}

module.exports = { createMailerLite, readToken, STATUSES, PER_RUN, HOST };
