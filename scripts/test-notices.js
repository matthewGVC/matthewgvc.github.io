/* node scripts/test-notices.js: never more than 50 emails or notices at once (helper/notices.js): the presses, the app's own work, the scripts, the door */
const NT = require('../helper/notices.js');
const AW = require('../helper/asana-write.js');
const { createMail, addresses, SENDER } = require('../helper/mail/gmail.js');
let pass = 0, fail = 0;
const check = (name, got, want) => { if (JSON.stringify(got) === JSON.stringify(want)) pass++; else { fail++; console.log(name + '\n      expected ' + JSON.stringify(want) + '\n      got      ' + JSON.stringify(got)); } };
const fell = p => p.then(() => null, e => e);
const quiet = console.log; const said = [];
console.log = (...a) => { if (/ notices: /.test(String(a[0]))) said.push(String(a[0])); else quiet(...a); };

/* Asana with so many followers a task; `bad` tasks can't be read */
function asana(followers, o) {
  o = o || {}; const sent = [], reads = [];
  const fetch = async (url, init) => {
    const p = String(url).replace('https://app.asana.com/api/1.0', ''), m = (init && init.method) || 'GET';
    const ok = data => ({ ok: true, status: 200, headers: { get: () => null }, json: async () => ({ data }) }), no = status => ({ ok: false, status, headers: { get: () => null }, json: async () => ({}) });
    if (m !== 'GET') { sent.push(m + ' ' + p); return o.write ? o.write(sent.length, ok, no) : ok({ gid: '9' }); }
    reads.push(p);
    const gid = (/\/(?:tasks|projects)\/(\d+)/.exec(p) || [])[1], list = n => Array.from({ length: n }, (_, i) => ({ gid: String(i) }));
    if ((o.bad || []).includes(gid)) return no(500);
    if ((o.gone || []).includes(gid)) return no(404);
    if (/dependents/.test(p) && o.noAfter) return no(500);
    if (/dependents/.test(p)) return ok((o.after || []).map(n => ({ followers: list(n) })));
    if (/^\/projects/.test(p)) return ok({ members: list(followers[gid] || 0) });
    return ok({ followers: list(followers[gid] || 0) });
  };
  return { call: AW.asanaCall({ token: 't', fetch, sleep: async () => {} }), sent, reads };
}
/* the database's count, as 0077 does it */
function db(o) {
  o = o || {}; const d = { taken: [], stop: null, had: o.had || 0, asks: 0 };
  d.rpc = async (f, a) => { d.asks++; if (o.down) throw new Error('no answer'); if (d.stop) return { ok: false, stopped: true }; if (d.had + a.p_n > 50) { d.stop = { id: 7, job: a.p_job, cleared_at: null }; return { ok: false, stopped: true }; } d.had += a.p_n; d.taken.push([a.p_job, a.p_n]); return { ok: true, stopped: false }; };
  d.select = async () => (d.stop ? [d.stop] : []);
  return d;
}
const fresh = () => { NT.state.held = false; NT.state.looked = 0; };
const put = (c, gid, data) => c('PUT', '/tasks/' + gid, { data: data || { name: 'x' } });

(async () => {
  {   // the door
    const a = asana({ 1: 3 });
    const e = await fell(put(a.call, 1));
    check('a write nobody has labelled is refused before anything is sent', [e.notSent, a.sent.length], [true, 0]);
    check('a read needs no label', !!(await a.call('GET', '/tasks/1')), true);
    const c = a.call.telling(NT.press('a change'));
    await put(c, 1);
    check('a labelled one goes, after its followers are read', [a.sent, a.reads.length], [['PUT /tasks/1'], 2]);
    const odd = await fell(c('POST', '/workspaces/1/tags', { data: {} }));
    const o2 = await fell(a.call.telling(NT.press('x'))('POST', '/teams/1/addUser', { data: {} }));
    check('a kind of write it does not know is refused', [odd.notSent, o2.notSent, a.sent.length], [true, true, 1]);
  }
  {   // busy: counted once, asked again
    const a = asana({ 1: 30 }, { write: (n, ok, no) => (n === 1 ? no(429) : ok({ gid: '1' })) }), d = db(); fresh();
    await put(a.call.telling(NT.app(d, 'job one')), 1);
    check('a busy answer is asked again without a second count', [a.sent.length, d.taken], [2, [['job one', 30]]]);
  }
  {   // presses
    const go = async (n, o, gid) => { const a = asana({ 1: n }); const e = await fell(put(a.call.telling(NT.press('a change', o)), gid || 1)); return [e && e.message, a.sent.length]; };
    check('50 goes', await go(50), [null, 1]);
    check('51 is refused, in words', await go(51), ['That would tell 51 people at once, and the limit is 50. Nothing was sent.', 0]);
    check('two fields saved in one go count twice', await go(26, { times: 2 }), ['That would tell 52 people at once, and the limit is 50. Nothing was sent.', 0]);
    check('a move with its checklist', [await go(30, { extra: 20 }), (await go(31, { extra: 20 }))[1]], [[null, 1], 0]);
    check('the most a checklist was seen to tell, and a new listing fits under the limit with it', [NT.STEPS, NT.PREP, NT.NEW, NT.NEW <= NT.LIMIT], [20, 38, 45, true]);
    const a = asana({ 1: 20 }), c = a.call.telling(NT.press('a change', { times: 2 }));
    await put(c, 1); await put(c, 1);
    const e = await fell(put(c, 1));
    check('a third write of a press of two is counted on top, and stops at 50', [a.sent.length, e && e.said], [2, 'that would tell 60 people at once, and the limit is 50']);
    const b = asana({}, { bad: ['1'] });
    await put(b.call.telling(NT.press('a change')), 1);
    check('a person goes on when the followers can not be read, after a second try', [b.sent.length, b.reads.length], [1, 2]);
    const g = asana({}, { gone: ['1'] });
    await put(g.call.telling(NT.press('a change')), 1);
    check('a task that is gone tells nobody, and is asked once', [g.sent.length, g.reads.length], [1, 1]);
    const w = asana({ 1: 10 }, { after: [25, 20] });
    const e2 = await fell(put(w.call.telling(NT.press('dates')), 1, { due_on: '2027-01-01' }));
    check('a date counts the steps waiting on it', e2 && e2.said, 'that would tell 55 people at once, and the limit is 50');
    // the steps waiting on it can't be read: the step's own followers still count
    const noDeps = async n => { const x = asana({ 1: n }, { noAfter: true }); const e = await fell(put(x.call.telling(NT.press('dates')), 1, { due_on: '2027-01-01' })); return [e && e.said, x.sent.length]; };
    check('the steps waiting on it can\'t be read: its own followers still count', [await noDeps(51), await noDeps(9)], [['that would tell 51 people at once, and the limit is 50', 0], [null, 1]]);
    const s = asana({ 5: 51 });
    const e3 = await fell(s.call.telling(NT.press('a move'))('POST', '/sections/3/addTask', { data: { task: '5' } }));
    check('a move counts the followers of the task, not the section', [e3.notSent, s.sent.length], [true, 0]);
    const t = asana({});
    await t.call.telling(NT.press('a new listing', { extra: 20 }))('POST', '/tasks?opt_fields=name', { data: {} });
    check('a new task has nobody on it yet, only its checklist', t.sent.length, 1);
  }
  {   // the one exception
    const a = asana({}), go = (what) => fell(a.call.telling(NT.press(what))('POST', '/project_templates/8/instantiateProject?opt_fields=x', { data: {} }));
    check('only starting a development may copy a template', [(await go('a change')).notSent, await go('start a development')], [true, null]);
    check('and only when the person was warned and pressed the second button', [NT.refusedPress('start a development', true), /say first how many/.test(NT.refusedPress('start a development').message), /say first how many/.test(NT.refusedPress('start a development', 'true').message), /limit is 50/.test(NT.refusedPress('a change', true).message)], [null, true, true, true]);
    let asked = 0; await NT.press('start a development')({ method: 'POST', path: '/project_templates/8/instantiateProject' }, async () => { asked++; return { followers: Array(900).fill({}) }; });
    check('no number stops a template, however many steps it has by then: it is never counted here', [asked, NT.EXCEPT_MOST], [0, undefined]);
    NT.EXCEPT['start a development'] = false;
    const e = await go('start a development'); NT.EXCEPT['start a development'] = true;
    check('switched off, it is refused like any other', [e.notSent, a.sent.length, /limit is 50/.test(e.message)], [true, 1, true]);
  }
  {   // the app's own work
    const a = asana({ 1: 30, 2: 21 }), d = db(); fresh();
    await put(a.call.telling(NT.app(d, 'job one')), 1);
    const e = await fell(put(a.call.telling(NT.app(d, 'job two')), 2));
    check('over 50 in the hour, by two jobs together: the second waits', [a.sent.length, e.held, e.notSent, d.stop.job], [1, true, true, 'job two']);
    check('and the app knows it is stopped', await NT.holding(d), true);
    {   // the app restarted: a fresh copy of the file remembers nothing, and the stop still stands, because the database keeps it
      const at = require.resolve('../helper/notices.js'), old = require.cache[at]; delete require.cache[at];
      const N2 = require('../helper/notices.js'), was = N2.state.held, knows = await N2.holding(d), n = a.sent.length, e9 = await fell(a.call.telling(N2.app(d, 'job three'))('PUT', '/tasks/1', {}));
      check('after a restart it is still stopped, before and after it asks', [N2 !== NT, was, knows, e9.held, a.sent.length - n], [true, false, true, true, 0]);
      require.cache[at] = old;
    }
    d.stop = null;
    check('looked at once a minute', [await NT.holding(d), await NT.holding(d, Date.now() + 61000)], [true, false]);
    const b = asana({}, { bad: ['1'] }), d2 = db(); fresh();
    const e2 = await fell(put(b.call.telling(NT.app(d2, 'job')), 1));
    check('followers that can not be read: it waits, and nothing is asked', [e2.held, b.sent.length, d2.asks], [true, 0, 0]);
    const c = asana({ 1: 1 }), e3 = await fell(put(c.call.telling(NT.app(db({ down: true }), 'job')), 1));
    check('no answer from the count: it waits, and is not called stopped', [e3.held, c.sent.length, NT.state.held], [true, 0, false]);
    const p = asana({ 1: 1 }), d4 = db(), run = p.call.telling(NT.app(d4, 'a proof', { times: 2, extra: 20 }));
    await put(run, 1); await put(run, 1); await put(run, 1);
    check('a proof takes its whole run at once', d4.taken, [['a proof', 22], ['a proof', 22]]);
    {   // a *-prove.js file: everything it can write, put-backs too, before the first
      const run2 = async (n, o, x) => { const q = asana({ 1: n }), d9 = db(x), c9 = q.call.telling(NT.whole(d9, 'a proof by hand', o)); fresh(); const out = []; for (let i = 0; i < o.writes + 1; i++) out.push((await fell(put(c9, 1))) ? 0 : 1); return [out.join(''), d9.taken, !!d9.stop]; };
      check('a proof: taken whole, once, and nothing beyond what it counted', await run2(2, { writes: 18 }), ['1'.repeat(18) + '0', [['a proof by hand', 36]], false]);
      check('a proof over 50 by itself: refused before its first write, and nothing is stopped', await run2(4, { writes: 18 }), ['0'.repeat(19), [], false]);
      check('a move in it counts its checklist', (await run2(2, { writes: 3, extra: 20 }))[1], [['a proof by hand', 26]]);
    }
    {   // what is left over from one task never pays for another's
      const q = asana({ 1: 3, 2: 4 }), d9 = db(), c9 = q.call.telling(NT.app(d9, 'the name fix', { times: 2 })); fresh();
      await put(c9, 1); await put(c9, 2); await c9('POST', '/tasks/2/stories', { data: { text: 'x' } });
      check('two writes to a task are taken once; the next task is counted anew', [d9.taken, q.sent.length], [[['the name fix', 6], ['the name fix', 8]], 3]);
    }
  }
  {   // parts of a longer job
    const a = asana({ 1: 20, 2: 20, 3: 20, 4: 60 }), read = p => a.call('GET', p), d = db(); fresh();
    const some = await NT.fit(read, [{ gid: '1' }, { gid: '2' }, { gid: '3' }]);
    check('as many as fit in 50', [some.part.map(x => x.gid), some.left, some.counts], [['1', '2'], 1, { 1: 20, 2: 20 }]);
    const got = await NT.chunk(d, 'the script', some.counts), c = a.call.telling(got.tells);
    await put(c, 1); await put(c, 2);
    check('taken whole, once', [d.taken, a.sent.length], [[['the script', 40]], 2]);
    check('a second write to one of them, or one not counted, is refused', [(await fell(put(c, 1))).notSent, (await fell(put(c, 3))).notSent, a.sent.length], [true, true, 2]);
    const d2 = db(), big = await NT.chunk(d2, 'the script', { 4: 60 });
    check('a script\'s part over 50 by itself is refused without stopping anybody else', [big.tooMany, d2.asks, d2.stop], [60, 0, null]);
    check('the app\'s own over 50 is a stop', [(await NT.chunk(d2, 'the name fix', { 4: 60 }, true)).held, !!d2.stop], [true, true]);
    const un = await NT.fit(p => asana({}, { bad: ['1'] }).call('GET', p), [{ gid: '1' }]);
    check('followers that can not be read end the part', [un.part.length, un.unread], [0, true]);
  }
  {   // the emails
    check('addresses in a list and in one line', [addresses(['A@x.com', 'b@x.com, C <c@x.com>']), addresses(null)], [['a@x.com', 'b@x.com', 'c@x.com'], []]);
    let posts = 0;
    const fs = require('fs'), os = require('os'), path = require('path'), home = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-notices-'));
    fs.writeFileSync(path.join(home, 'google-mail.json'), JSON.stringify({ client_id: 'a', client_secret: 'b', refresh_token: 'c' }));
    const mail = createMail({ home }, { fetch: async u => { if (/messages\/send/.test(u)) posts++; return { ok: true, status: 200, json: async () => ({ access_token: 't', expires_in: 3600, id: 'm' }), text: async () => '' }; } });
    const m = (to, tells) => fell(mail.send({ to, subject: 's', html: 'h', tells }));
    check('to Matt alone it goes unasked', [await m(SENDER), posts], [null, 1]);
    check('to anybody else it needs a count, a comma in the line too', [(await m('x@y.com')).notSent, (await m(SENDER + ', x@y.com')).notSent, posts], [true, true, 1]);
    const got = await NT.chunk(db(), 'the Sunday emails', { emails: 2 }, true);
    check('a counted list goes, and no further', [await m('x@y.com', got.tells), await m('z@y.com', got.tells), (await m('q@y.com', got.tells)).notSent, posts], [null, null, true, 3]);
    fs.rmSync(home, { recursive: true, force: true });
  }
  check('no address or name is ever in the log', said.filter(l => /@|followers\.gid/.test(l)), []);
  console.log = quiet;
  console.log(pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
