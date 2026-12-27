/* ============================================================
   The drive-token server function (supabase/functions/drive-token/index.ts): who may have a Google permission kept or a
   Drive pass made. The function itself is run here with a stand-in database and a stand-in Google; no network.

   Plain Node 22.13 or newer:  node scripts/test-drive-token.js
   ============================================================ */
'use strict';

const fs = require('fs'), path = require('path');
const { stripTypeScriptTypes } = require('module');

let pass = 0;
const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}

const src = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'functions', 'drive-token', 'index.ts'), 'utf8');
const code = stripTypeScriptTypes(src).replace(/^import .*$/m, '');
check('the function has one import, replaced here', /^import /m.test(code), false);

/* one request against the function. who: { user, members: [{ active, role }], token, membersError, secret, google } */
async function ask(who, body) {
  const kept = { token: who.token === undefined ? 'old-refresh' : who.token };
  const google = [];
  const admin = {
    auth: { getUser: async () => ({ data: { user: who.user === null ? null : { id: 'u1' } } }) },
    from: table => {
      const eq = {};
      const q = {
        select: () => q, eq: (k, v) => { eq[k] = v; return q; },
        maybeSingle: async () => {
          if (table === 'members') {
            if (who.membersError) return { data: null, error: { message: 'down' } };
            const m = (who.members || []).find(x => eq.active === undefined || x.active === eq.active);
            return { data: m || null, error: null };
          }
          return { data: kept.token ? { refresh_token: kept.token } : null, error: null };
        },
        upsert: async row => { kept.token = row.refresh_token; return { error: null }; },
        delete: () => ({ eq: async () => { kept.token = null; return { error: null }; } })
      };
      return q;
    }
  };
  let handler;
  const Deno = { env: { get: k => (k === 'GOOGLE_CLIENT_SECRET' ? who.secret === undefined ? 's' : who.secret : 'x') }, serve: f => { handler = f; } };
  const fetch = async (url, o) => { google.push(url); return { ok: true, json: async () => who.google || { access_token: 'pass', expires_in: 3600 } }; };
  new Function('Deno', 'createClient', 'fetch', code)(Deno, () => admin, fetch);
  const res = await handler(new Request('https://x/functions/v1/drive-token', { method: 'POST', headers: { authorization: 'Bearer t' }, body: JSON.stringify(body) }));
  return { status: res.status, json: await res.json(), token: kept.token, google: google.length };
}

const member = role => ({ members: [{ active: true, role }] });
const STORE = { action: 'store', refresh_token: 'new-refresh' }, MINT = { action: 'mint' }, FORGET = { action: 'forget' };

(async () => {
  for (const role of ['owner', 'admin', 'marketing', 'ops', 'team']) {
    const s = await ask(member(role), STORE), m = await ask(member(role), MINT);
    check(role + ' may store and mint', [s.status, s.token, m.status, m.json.access_token], [200, 'new-refresh', 200, 'pass']);
  }
  for (const role of ['shared', 'helper', 'site', 'something new']) {
    const s = await ask(member(role), STORE), m = await ask(member(role), MINT), f = await ask(member(role), FORGET);
    check(role + ' may not store or mint, and a kept one goes', [s.status, s.token, m.status, m.token, m.json.access_token, m.google], [403, null, 403, null, undefined, 0]);
    check(role + ' may still drop theirs', [f.status, f.token], [200, null]);
  }
  for (const [name, who] of [['not on the list', { members: [] }], ['switched off', { members: [{ active: false, role: 'owner' }] }]]) {
    for (const body of [STORE, MINT, FORGET, {}]) {
      const r = await ask(who, body);
      check(name + ', ' + (body.action || 'no action') + ': refused and their permission deleted', [r.status, r.json.error, r.token, r.google], [403, 'Not on the team list.', null, 0]);
    }
  }
  const down = await ask({ membersError: true }, MINT);
  check('the team list cannot be read: refused, and nothing is deleted', [down.status, down.token, down.google], [500, 'old-refresh', 0]);
  const nobody = await ask({ user: null }, MINT);
  check('not signed in: refused, nothing touched', [nobody.status, nobody.token], [401, 'old-refresh']);
  check('no permission kept: ask again', (await ask(Object.assign(member('team'), { token: null }), MINT)).json, { need: 'consent' });
  check('no server key', (await ask(Object.assign(member('team'), { secret: '' }), MINT)).status, 503);
  check('nothing to keep', (await ask(member('team'), { action: 'store' })).status, 400);
  check('unknown action', (await ask(member('team'), { action: 'x' })).status, 400);

  console.log(failures.length ? failures.length + ' FAILED, ' + pass + ' passed\n  - ' + failures.join('\n  - ') : 'drive token: all ' + pass + ' checks passed');
  process.exit(failures.length ? 1 : 0);
})();
