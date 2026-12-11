/* ============================================================
   GOOGLE CALENDAR SIGN-IN — once, so the helper can read the info@ calendars (D143).

     node helper/calendar/sign-in.js <client.json>

   <client.json> is the "Desktop app" OAuth client downloaded from the GVC
   Helper project in Google Cloud (the same one the budget sign-in uses). The
   browser opens Google's consent page for one permission, "See and download
   any calendar you can access" (read-only). Sign in as info@ (Matt, 2026-12-11):
   Google is told to offer calendarAccount from the helper's config, else
   info@gvcrealestateteam.com. Google answers on a
   one-time local address and the refresh token is saved to the helper's home
   (google-calendar.json, google.js reads it). Nothing is printed but the
   address to open and where the file went.

   The budget sign-in's pieces do the work; this wraps them (that file is not
   changed). If Google ever grants more than the read-only permission, the
   wrapper refuses and saves nothing.

     refuseWritable(scopeText)  → throws if any calendar permission other than read-only was granted
     exchangeReadOnly({ client, code, verifier, redirect, fetch }) → { client_id, client_secret, refresh_token }
   ============================================================ */
'use strict';

const fs = require('fs'), crypto = require('crypto');
const base = require('../budget/sign-in.js');
const { SCOPE, calendarFile } = require('./google.js');

const b64url = buf => buf.toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');

/* anything under /auth/calendar except calendar.readonly can change a calendar */
function refuseWritable(scopeText) {
  const bad = String(scopeText || '').split(/\s+/).filter(s => s && s !== SCOPE && /\/auth\/calendar(\.|$)/.test(s));
  if (bad.length) throw new Error('Google offered more than read-only access to the calendar. Nothing was saved. Try again and allow only the read-only permission.');
}

/* the budget exchange, handed a fetch that looks at the granted permissions first */
function exchangeReadOnly(o) {
  const realFetch = o.fetch || globalThis.fetch;
  const looking = async (url, init) => {
    const r = await realFetch(url, init);
    try { const j = await r.clone().json(); if (j && j.scope) refuseWritable(j.scope); }
    catch (e) { if (/read-only/.test(e.message)) throw e; }
    return r;
  };
  return base.exchange(Object.assign({}, o, { scope: SCOPE, fetch: looking }));
}

async function main(file) {
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  const client = raw.installed;
  if (!client || !client.client_id) throw new Error('That isn\'t a "Desktop app" OAuth client file.');
  const cfg = require('../config.js').loadConfig();
  const verifier = b64url(crypto.randomBytes(32)), state = b64url(crypto.randomBytes(16));
  const { redirect, code: codeP } = await base.listen(state);
  const url = base.authUrl({ clientId: client.client_id, redirect, challenge: b64url(crypto.createHash('sha256').update(verifier).digest()), state,
    scope: SCOPE, hint: cfg.calendarAccount || 'info@gvcrealestateteam.com' });
  console.log('Opening Google to allow read-only access to the calendars. If no browser opens, visit:\n' + url);
  require('child_process').spawn('rundll32', ['url.dll,FileProtocolHandler', url], { detached: true, stdio: 'ignore' }).unref();
  const code = await codeP;
  const saved = await exchangeReadOnly({ client, code, verifier, redirect, fetch: globalThis.fetch });
  fs.writeFileSync(calendarFile(cfg), JSON.stringify(saved, null, 2), { mode: 0o600 });
  console.log('Saved to ' + calendarFile(cfg) + '. Restart the helper so the calendar read starts.');
}

if (require.main === module) {
  if (!process.argv[2]) { console.log('Usage: node helper/calendar/sign-in.js <client.json>'); process.exit(1); }
  main(process.argv[2]).catch(e => { console.log(e.message); process.exit(1); });
}

module.exports = { refuseWritable, exchangeReadOnly };
