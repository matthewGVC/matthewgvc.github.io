/* ============================================================
   GOOGLE SIGN-IN for the backfill's review Sheet: once.

     node helper/backfill/sign-in.js [client.json]

   Uses the GVC Helper project's "Desktop app" OAuth client (default <helper home>\google-client.json).
   Google's page opens: sign in as Matt and allow the one permission, "See, edit, create and delete only
   the specific Google Drive files you use with this app". The refresh token goes to
   <helper home>\google-backfill.json (sheet.js reads it).
   ============================================================ */
'use strict';

const fs = require('fs'), path = require('path'), crypto = require('crypto');
const { authUrl, exchange, listen } = require('../budget/sign-in.js');
const { SCOPE, authFile } = require('./sheet.js');

const b64url = buf => buf.toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');

async function main(file) {
  const cfg = require('../config.js').loadConfig();
  const raw = JSON.parse(fs.readFileSync(file || path.join(cfg.home, 'google-client.json'), 'utf8'));
  const client = raw.installed || raw;
  if (!client.client_id) throw new Error('That isn\'t a "Desktop app" OAuth client file.');
  const verifier = b64url(crypto.randomBytes(32)), state = b64url(crypto.randomBytes(16));
  const { redirect, code: codeP } = await listen(state);
  const url = authUrl({ clientId: client.client_id, redirect, challenge: b64url(crypto.createHash('sha256').update(verifier).digest()), state,
    scope: SCOPE, hint: cfg.mailFrom });
  console.log('Opening Google: sign in as Matt and allow access to only the Sheets this tool makes. If no browser opens, visit:\n' + url);
  require('child_process').spawn('rundll32', ['url.dll,FileProtocolHandler', url], { detached: true, stdio: 'ignore' }).unref();
  const saved = await exchange({ client, code: await codeP, verifier, redirect, fetch: globalThis.fetch, scope: SCOPE });
  fs.writeFileSync(authFile(cfg), JSON.stringify(saved, null, 2), { mode: 0o600 });
  console.log('Saved to ' + authFile(cfg) + '.');
}

if (require.main === module) main(process.argv[2]).catch(e => { console.log(e.message); process.exit(1); });

module.exports = { main };
