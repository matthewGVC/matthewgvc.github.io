/* ============================================================
   Ends the sign-in of a program that is closing. Only supabase.js starts this, as its last step, and hands it over on the input:
   [{ base, key, access, refresh, over }]. `scope=local` ends that one sign-in and no other of the account's, so the running app
   keeps its own. over: its hour has run out, and the service ends a sign-in only for a pass that hasn't, so it is renewed first.
   Nothing is printed, and a failure is left alone: the sign-in then stays open, as it always did.
   ============================================================ */
'use strict';

const post = (url, h, body) => fetch(url, { method: 'POST', headers: Object.assign({ 'content-type': 'application/json' }, h), body, signal: AbortSignal.timeout(2500) });

async function end(s) {
  let access = s.access;
  if (s.over) {
    const r = await post(s.base + '/auth/v1/token?grant_type=refresh_token', { apikey: s.key }, JSON.stringify({ refresh_token: s.refresh }));
    if (!r.ok) return;
    access = (await r.json()).access_token;
  }
  await post(s.base + '/auth/v1/logout?scope=local', { apikey: s.key, authorization: 'Bearer ' + access });
}

if (require.main === module) {
  let said = '';
  process.stdin.on('data', d => { said += d; }).on('end', () => {
    let all = [];
    try { all = JSON.parse(said); } catch (e) { /* nothing to end */ }
    Promise.allSettled(all.map(end)).then(() => process.exit(0));
  });
}
