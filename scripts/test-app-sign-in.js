/* ============================================================
   The desktop app's sign-in to the database (helper/supabase.js, helper/sign-out.js): one for a whole running program, ended when
   that program closes and never before, and only its own. Real small programs against a made-up sign-in service on this PC; the
   real one is never touched.

   Plain Node:  node scripts/test-app-sign-in.js
   ============================================================ */
'use strict';

const http = require('http'), path = require('path'), { spawn } = require('child_process');
const LIB = path.join(__dirname, '..', 'helper', 'supabase.js');
let pass = 0; const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}

/* open: the sign-ins still open. life: how long a pass lasts, in seconds */
function service(o) {
  const s = Object.assign({ life: 3600, n: 0, open: new Map(), asked: [], bad: [], refuseRefresh: false, hang: false, slow: 0 }, o);
  s.server = http.createServer((q, a) => {
    let b = ''; q.on('data', d => { b += d; }).on('end', async () => {
      const u = new URL(q.url, 'http://x'), say = (c, j) => { a.writeHead(c, { 'content-type': 'application/json' }); a.end(j === undefined ? '' : JSON.stringify(j)); };
      const pass_ = (q.headers.authorization || '').replace('Bearer ', ''), whose = pass_.split('.')[0];
      if (u.pathname === '/auth/v1/token') {
        const kind = u.searchParams.get('grant_type'), body = JSON.parse(b);
        s.asked.push(kind);
        if (s.slow) await new Promise(r => setTimeout(r, s.slow));
        if (kind === 'password' && body.password !== 'pw') return say(400, { error_description: 'Invalid login credentials' });
        if (kind === 'refresh_token' && (s.refuseRefresh || !s.open.has(body.refresh_token))) return say(400, { msg: 'gone' });
        const id = kind === 'password' ? 's' + (++s.n) : body.refresh_token;
        s.open.set(id, (s.open.get(id) || 0) + 1);
        return say(200, { access_token: id + '.' + s.open.get(id), refresh_token: id, expires_in: s.life + 60 });
      }
      if (u.pathname === '/auth/v1/logout') {
        s.asked.push('logout ' + u.searchParams.get('scope') + ' ' + pass_);
        if (s.hang) return;
        if (u.searchParams.get('scope') !== 'local') s.open.clear(); else s.open.delete(whose);
        return say(204);
      }
      if (!s.open.has(whose)) s.bad.push(whose);
      say(200, []);
    });
  });
  return new Promise(r => s.server.listen(0, '127.0.0.1', () => { s.url = 'http://127.0.0.1:' + s.server.address().port; r(s); }));
}
/* a small program: `code` has make() for a new connection, as each job makes one, and nap(ms) */
function program(s, code, pw) {
  const src = 'const { createClient } = require(' + JSON.stringify(LIB) + '); const make = () => createClient({ supabaseUrl: ' + JSON.stringify(s.url) +
    ', publishableKey: "k", helperEmail: "a@b.c", helperPassword: ' + JSON.stringify(pw || 'pw') + ' }); const nap = ms => new Promise(r => setTimeout(r, ms)); (async () => {' + code + '})();';
  const t0 = Date.now(), c = spawn(process.execPath, ['-e', src], { stdio: ['ignore', 'pipe', 'pipe'] });
  let out = ''; c.stdout.on('data', d => { out += d; }); c.stderr.on('data', d => { out += d; });
  c.done = new Promise(r => c.on('close', (code_, sig) => r({ code: code_, sig, out: out.trim(), ms: Date.now() - t0 })));
  c.says = async w => { for (let i = 0; i < 400 && out.indexOf(w) === -1; i++) await new Promise(r => setTimeout(r, 25)); return out.indexOf(w) !== -1; };
  return c;
}

(async () => {
  let s = await service({ slow: 80 });
  let r = await program(s, 'await Promise.all([1,2,3,4,5,6,7,8].map(() => make().select("t"))); await make().select("t"); console.log("done");').done;
  check('eight jobs at once and a later one share one sign-in, and it is ended as the program closes', [r.code, r.out, s.asked, s.open.size, s.bad], [0, 'done', ['password', 'logout local s1.1'], 0, []]);

  s = await service();
  const app = program(s, 'await make().select("t"); console.log("up"); await make().select("t"); console.log("job over"); await nap(2500); await make().select("t"); console.log("still in");');
  check('the app is up, and one of its jobs is over', [await app.says('up'), await app.says('job over')], [true, true]);
  check('a job that finished signed nobody out', [s.asked, s.open.size], [['password'], 1]);
  r = await program(s, 'await make().select("t");').done;
  check('a script beside it ends its own sign-in alone', [r.code, s.asked, Array.from(s.open.keys())], [0, ['password', 'password', 'logout local s2.1'], ['s1']]);
  r = await app.done;
  check('and the app goes on with its own until it closes', [r.out.split(/\s*\n/).pop(), s.bad, s.open.size], ['still in', [], 0]);

  s = await service();
  r = await program(s, 'await make().select("t"); process.exit(3);').done;
  check('a script that stops itself: signed out, its own exit code kept', [r.code, s.open.size], [3, 0]);
  r = await program(s, 'await make().select("t"); throw new Error("broke");').done;
  check('one that broke: signed out, and the error still shown', [r.code, /broke/.test(r.out), s.open.size], [1, true, 0]);

  s = await service();
  r = await program(s, 'make(); console.log("idle");').done;
  check('a program that never asked signs nobody in or out', [r.out, s.asked], ['idle', []]);
  r = await program(s, 'for (const i of [1, 2]) await make().select("t").catch(e => console.log(e.message));', 'nope').done;
  check('a wrong password is said each time, and there is nothing to end', [r.out.split(/\s*\n/).length, /couldn't sign in/.test(r.out), s.asked], [2, true, ['password', 'password']]);

  s = await service({ life: 1, slow: 80 });
  r = await program(s, 'const a = make(), b = make(); await a.select("t"); await nap(1200); await Promise.all([a.select("t"), b.select("t"), make().select("t")]);').done;
  check('an hour on, it is renewed once for everyone', [s.asked.slice(0, 2), s.asked.filter(x => x === 'refresh_token').length, s.n, s.open.size], [['password', 'refresh_token'], 1, 1, 0]);
  s = await service({ life: 1 });
  r = await program(s, 'await make().select("t"); await nap(1200);').done;
  check('one whose hour ran out is renewed, then ended', [s.asked, s.open.size], [['password', 'refresh_token', 'logout local s1.2'], 0]);
  s = await service({ life: 1, refuseRefresh: true });
  r = await program(s, 'await make().select("t"); await nap(1200); await Promise.all([make().select("t"), make().select("t")]);').done;
  check('a sign-in someone ended: the program signs in again, once', [r.code, s.asked.slice(0, 3), s.n], [0, ['password', 'refresh_token', 'password'], 2]);

  s = await service({ hang: true });
  r = await program(s, 'await make().select("t"); console.log("done");').done;
  check('a sign-in service that never answers holds the program up a few seconds at most', [r.code, r.out, r.ms < 8000], [0, 'done', true]);
  s = await service();
  const gone = program(s, 'await make().select("t"); console.log("up"); await nap(1500);');
  await gone.says('up'); s.server.closeAllConnections(); s.server.close();
  r = await gone.done;
  check('no connection as it closes: it closes all the same', [r.code, r.out], [0, 'up']);

  if (failures.length) { console.log(pass + ' passed, ' + failures.length + ' FAILED\n  - ' + failures.join('\n  - ')); process.exit(1); }
  console.log('app sign-in: ' + pass + ' passed'); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
