/* node scripts/test-newsletter.js: the Delray newsletter sign-ups (helper/mailerlite/). No request leaves this test. */
const fs = require('fs'), os = require('os'), path = require('path');
const SRC = path.join(__dirname, '..', 'helper', 'mailerlite', 'client.js');
const { createMailerLite, HOST, DELRAY } = require(SRC);
const N = require('../helper/mailerlite/newsletter');
let pass = 0, fail = 0;
const check = (name, got, want) => { if (JSON.stringify(got) === JSON.stringify(want)) pass++; else { fail++; console.log(name + '\n      expected ' + JSON.stringify(want) + '\n      got      ' + JSON.stringify(got)); } };
const err = async f => { try { await f(); return null; } catch (e) { return e; } };
const NOW = Date.parse('2027-01-10T10:20:00Z'), DAY = 864e5, TODAY = '2027-01-10';
const home = files => { const h = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-news-')); Object.entries(Object.assign({ 'mailerlite.json': { token: 'TESTONLYtoken' }, 'newsletter-on.json': { on: true } }, files)).forEach(([f, d]) => { if (d !== null) fs.writeFileSync(path.join(h, f), typeof d === 'string' ? d : JSON.stringify(d)); }); return h; };
const read = (h, f) => { try { return JSON.parse(fs.readFileSync(path.join(h, f), 'utf8')); } catch (e) { return null; } };
const ok = (body, status) => ({ status: status || 200, body: JSON.stringify(body) });

(async () => {
  /* 1. the client: two calls, one host, one list */
  const code = fs.readFileSync(SRC, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  check('no method but GET and one POST', [/\b(PUT|PATCH|DELETE)\b/.test(code), (code.match(/'POST'/g) || []).length, (code.match(/method\s*:/g) || []).length, (code.match(/\.request\(/g) || []).length], [false, 1, 1, 1]);
  check('one host, one list, automations off, nobody brought back', [HOST, DELRAY, /trigger_automations: false/.test(code), /resubscribe/.test(code), /console\./.test(code)], ['connect.mailerlite.com', '170238093485409379', true, false, false]);
  const client = (answer, opts) => { const sent = [], waits = []; const ml = createMailerLite(Object.assign({ home: home(), now: () => 0, sleep: async ms => { waits.push(ms); }, transport: async (t, p, a) => { sent.push([p, a]); if (answer instanceof Error) throw answer; return answer; } }, opts)); return { ml, sent, waits }; };
  {
    const c = client(ok({ data: { email: 'A+b@Example.com', status: 'active', groups: [{ id: '7' }, { id: 8 }] } }));
    check('a lookup: lower case, encoded, status and list ids only', [await c.ml.lookup(' A+b@example.COM '), c.sent[0][0]], [{ status: 'active', groups: ['7', '8'] }, 'subscribers/a%2Bb%40example.com']);
    await c.ml.lookup('a+b@example.com'); check('one a second', c.waits, [1000]);
    check('404 means nobody', await client({ status: 404, body: '{}' }).ml.lookup('x@example.com'), { status: 'none' });
    const a = client(ok({ import_progress_url: 'x' })); await a.ml.addToDelray(['One@example.com']);
    check('the add goes to the one list', a.sent, [['groups/170238093485409379/import-subscribers', ['one@example.com']]]);
  }
  const bad = async (answer, f, opts) => { const e = await err(() => (f || (m => m.lookup('secret@example.com')))(client(answer, opts).ml)); return e ? [e.code, e.status || null, /secret|subscribers|import/.test(e.message)] : null; };
  check('every failure is a fixed code with no address and no path', [
    await bad({ status: 422, body: 'secret@example.com' }), await bad({ status: 200, body: 'secret@example.com' }), await bad({ status: 401, body: '' }), await bad({ status: 429, body: '' }), await bad(new Error('secret@example.com')),
    await bad(ok({ data: { email: 'other@example.com', status: 'active', groups: [] } })), await bad(ok({ data: { email: 'secret@example.com', status: 'active' } })), await bad(ok({ data: { email: 'secret@example.com', status: 'new word', groups: [] } })),
    await bad({ status: 422, body: 'secret@example.com' }, m => m.addToDelray(['secret@example.com'])), await bad(ok({}), m => m.addToDelray([]))],
    [['other', 422, false], ['other', null, false], ['signin', 401, false], ['busy', 429, false], ['network', null, false], ['other', null, false], ['other', null, false], ['other', null, false], ['other', 422, false], ['other', 400, false]]);
  { const c = client({ status: 404, body: '' }, { perRun: 2 }); await c.ml.lookup('a@b.co'); await c.ml.lookup('a@b.co'); check('the cap stops a run', [(await err(() => c.ml.lookup('a@b.co'))).code, c.sent.length], ['toomany', 2]); }

  /* 2. the job, with a stand-in Follow Up Boss and a stand-in MailerLite that remembers whom it was given */
  const form = (id, email, ago) => ({ id, site: 'casaavenidadelray.com', created: NOW - (ago === undefined ? 1 : ago) * DAY, email });
  const world = (forms, people, o) => {
    o = o || {}; const w = { h: o.home || home(o.files), known: Object.assign({}, people), lines: [], looked: [], added: [], since: null, waits: 0 };
    w.fub = { tickedForms: async since => { w.since = since; if (o.fubFails) throw o.fubFails; return forms.slice().sort((a, b) => b.created - a.created); } };
    w.ml = { lookup: async a => { w.looked.push(a); if (o.lookupFails && w.looked.length >= o.lookupFails) throw Object.assign(new Error('x'), { code: 'busy', status: 429 }); return w.known[a] || { status: 'none' }; },
      addToDelray: async list => { w.onDisk = read(w.h, N.TICKS_FILE); w.added.push(list); if (o.addFails) throw o.addFails; if (!o.lost) list.forEach(a => { w.known[a] = { status: 'active', groups: [DELRAY] }; }); } };
    w.opts = { home: w.h, now: o.now || NOW, log: m => w.lines.push(m), fub: w.fub, ml: w.ml, wait: async () => { w.waits++; } };
    w.run = () => N.run(w.opts); w.ticks = () => read(w.h, N.TICKS_FILE); w.runFile = () => read(w.h, N.RUN_FILE);
    return w;
  };
  const active = (...g) => ({ status: 'active', groups: g }), is = s => ({ status: s, groups: [] });
  {
    const w = world([form(1, ''), form(2, 't@example.com'), form(3, 'x@qa.test'), form(4, 'gone@x.co'), form(5, 'dead@x.co'), form(6, 'junk@x.co'), form(7, 'maybe@x.co'), form(8, 'in@x.co'), form(9, 'team@x.co'), form(10, 'other@x.co', 3), form(11, 'new@x.co', 2), form(12, 'new@x.co')],
      { 'gone@x.co': is('unsubscribed'), 'dead@x.co': is('bounced'), 'junk@x.co': is('junk'), 'maybe@x.co': is('unconfirmed'), 'in@x.co': active(DELRAY), 'team@x.co': active('169447831118021824'), 'other@x.co': active('5') });
    const r = await w.run();
    check('who is added: somebody new, and somebody only on another list, once each, oldest first', w.added, [['other@x.co', 'new@x.co']]);
    check('test and unreadable ones are never asked about', w.looked.filter(a => /example|test|^$/.test(a)), []);
    check('everybody else is left', [1, 2, 3, 4, 5, 6, 7, 8, 9].map(i => w.ticks()[i].s).join(), ['unreadable'].concat(Array(8).fill('left')).join());
    check('sent was on disk before the call, added after', [w.onDisk[10].s, w.onDisk[11].s, w.ticks()[10], w.ticks()[11].s, w.ticks()[12].s], ['sent', 'sent', { s: 'added', at: TODAY }, 'added', 'left']);
    check('the answer and the line', [r.added, r.unreadable, w.lines], [2, 1, ['newsletter: 12 new with the box ticked, 2 added.']]);
    check('no address in the log or in any file', [w.lines.join()].concat(fs.readdirSync(w.h).map(f => fs.readFileSync(path.join(w.h, f), 'utf8'))).some(t => /@/.test(t)), false);
    check('a second start the same day does nothing', [(await w.run()).skipped, w.added.length], ['Already run today.', 1]);
    w.opts.now = NOW + DAY; await w.run(); check('the next day nobody is added again', w.added.length, 1);
    w.opts.now = NOW + 60 * DAY; await w.run(); check('it reads 30 days back', w.since, NOW + 30 * DAY);
  }
  { const w = world([], {}, { now: Date.parse('2026-12-22T10:20:00Z') }); await w.run(); check('but never before the box went live', new Date(w.since).toISOString(), '2026-12-21T22:00:00.000Z'); }
  { const w = world([form(1, 'a@x.co')], {}, { files: { 'newsletter-on.json': null } }); const r = await w.run(); check('switched off: nothing is read, asked or written', [!!r.skipped, w.since, fs.readdirSync(w.h)], [true, null, ['mailerlite.json']]); }
  { const w = world([form(1, 'a@x.co')], {}, { files: { 'newsletter-on.json': { on: 'yes' } } }); await w.run(); check('only {"on": true} is on', w.added, []); }

  /* 3. unclear and refused answers, and never twice */
  {
    const w = world([form(1, 'a@x.co')], {}, { addFails: Object.assign(new Error('a@x.co'), { code: 'network' }) });
    const r = await w.run();
    check('no answer to the add: kept as sent, said by code', [r.ok, w.ticks()[1].s, w.runFile().problem, w.lines], [false, 'sent', 'network', ['newsletter: stopped (network).']]);
    w.opts.now = NOW + DAY; const r2 = await w.run(); check('and never sent again by itself', [w.added.length, r2.stuck], [1, 1]);
    const again = world([form(1, 'a@x.co', 2), form(2, 'a@x.co')], {}, { home: w.h, now: NOW + 2 * DAY }); await again.run();
    check('nor when the same person ticks a second form', [again.added, again.ticks()[1].s, again.ticks()[2].s], [[], 'sent', 'left']);
    const late = world([form(2, 'a@x.co', 5)], {}, { home: w.h, now: NOW + 2 * DAY }); late.opts.now = NOW + 24 * DAY; await late.run();
    check('nor once the first form is past the 30 days', late.added, []);
    const shown = world([form(1, 'a@x.co', 2)], { 'a@x.co': active(DELRAY) }, { home: w.h, now: NOW + 3 * DAY }); const r3 = await shown.run();
    check('once MailerLite shows them they count as added', [shown.ticks()[1].s, r3.stuck, shown.added], ['added', 0, []]);
  }
  {
    const odd = Object.assign(new Error('x'), { code: 'other', status: 422 }), w = world([form(1, 'bad..x@x.co', 3), form(2, 'good@x.co')], {});
    const plain = w.ml.lookup; w.ml.lookup = async a => { if (/bad/.test(a)) throw odd; return plain(a); };
    const r = await w.run(); check('an address MailerLite will not look up is set aside, and the others get in', [r.ok, w.added, w.ticks()[1].s, r.unreadable], [true, [['good@x.co']], 'refused', 1]);
    w.opts.now = NOW + 6 * DAY; const sixth = await w.run(); w.opts.now = NOW + 7 * DAY; const seventh = await w.run();
    check('it is counted for the week, then no more', [sixth.unreadable, seventh.unreadable], [1, 0]);
    const v = world([form(1, 'a@x.co', 4), form(2, 'bad..x@x.co', 3), form(3, 'c@x.co', 2)], {}), take = v.ml.addToDelray;
    v.ml.addToDelray = async l => { if (l.some(a => /bad/.test(a))) { v.added.push('refused ' + l.length); throw odd; } return take(l); };
    const rv = await v.run(); check('a refused add is tried one by one, and only the odd one is left out', [v.added, rv.added, [1, 2, 3].map(i => v.ticks()[i].s), v.waits], [['refused 3', ['a@x.co'], 'refused 1', ['c@x.co']], 2, ['added', 'refused', 'added'], 4]);
    const u = world([form(1, 'bad..x@x.co', 4), form(2, 'b@x.co', 3), form(3, 'c@x.co', 2)], {}); let calls = 0;
    u.ml.addToDelray = async () => { calls++; throw calls === 1 || calls === 2 ? odd : Object.assign(new Error('x'), { code: 'network' }); };
    await u.run(); check('one by one, no answer: that one stays sent, the ones never tried are new again', [calls, [1, 2, 3].map(i => (u.ticks()[i] || { s: null }).s)], [3, ['refused', 'sent', null]]);
  }
  {
    const odd = Object.assign(new Error('x'), { code: 'other', status: 422 }), seen = [], w = world([form(1, 'a@x.co', 4), form(2, 'b@x.co', 3), form(3, 'c@x.co', 2)], {}), take = w.ml.addToDelray;
    w.ml.addToDelray = async l => { seen.push([1, 2, 3].map(i => (read(w.h, N.TICKS_FILE)[i] || { s: '-' }).s).join()); if (l.length > 1) throw odd; return take(l); };
    await w.run(); check('one by one, a stop at any call would leave only that one as sent', seen, ['sent,sent,sent', 'sent,-,-', 'sent,sent,-', 'sent,sent,sent']);
    const d = world([form(1, 'a@x.co', 4), form(2, 'b@x.co', 3)], {}, { addFails: odd }); const r = await d.run();
    check('MailerLite refusing everybody for a day is not for good', [r.added, d.lines[0]], [0, 'newsletter: 2 new with the box ticked, 0 added, 2 refused by MailerLite.']);
    const next = world([form(1, 'a@x.co', 4), form(2, 'b@x.co', 3)], {}, { home: d.h, now: NOW + DAY }); await next.run(); check('the next day they get in', next.added, [['a@x.co', 'b@x.co']]);
    const g = world([form(1, 'a@x.co')], {}, { addFails: odd }); for (let i = 0; i < 6; i++) { g.opts.now = NOW + i * DAY; await g.run(); } check('one refused each time is tried on three days, twice each, then left', g.added.length, 6);
    const e5 = world([form(1, 'odd@x.co', 2), form(2, 'ok@x.co')], {}), plain = e5.ml.lookup; e5.ml.lookup = async a => { if (/odd/.test(a)) throw Object.assign(new Error('x'), { code: 'other', status: 500 }); return plain(a); };
    const re = await e5.run(); check('one address MailerLite fails on does not stop the others, and is not marked', [e5.added, e5.ticks()[1] || null, e5.runFile().unanswered, re.unreadable], [[['ok@x.co']], null, 1, 0]);
    e5.ml.lookup = plain; e5.opts.now = NOW + DAY; await e5.run(); check('it gets in once MailerLite answers', e5.added[1], ['odd@x.co']);
    const all = world(Array.from({ length: 4 }, (_, i) => form(i + 1, 'p' + i + '@x.co')), {}); all.ml.lookup = async () => { throw Object.assign(new Error('x'), { code: 'other', status: 500 }); };
    const ra = await all.run(); check('MailerLite answering about nobody stops the run, and nobody is marked', [ra.ok, all.ticks()], [false, {}]);
    const some = world([1, 2, 3, 4].map(i => form(i, 'odd' + i + '@x.co', 3)).concat(form(9, 'ok@x.co')), {}), ask = some.ml.lookup; some.ml.lookup = async a => { if (/odd/.test(a)) throw Object.assign(new Error('x'), { code: 'other', status: 500 }); return ask(a); };
    await some.run(); check('however many odd addresses there are, somebody it does answer about gets in', [some.added, some.runFile().unanswered], [[['ok@x.co']], 4]);
    const stuck = {}; for (let i = 0; i < 25; i++) stuck[i + 50] = { s: 'sent', at: '2027-01-09' };
    const st25 = world(Array.from({ length: 25 }, (_, i) => form(i + 50, 's' + i + '@x.co', 2)).concat(form(1, 'n@x.co')), {}, { files: { 'newsletter-ticks.json': stuck, 'newsletter-run.json': { day: '2027-01-09', lastGood: '2027-01-09' } } });
    const rs = await st25.run(); check('stuck ones never crowd out somebody new', [st25.added, rs.stuck, st25.looked.length], [[['n@x.co']], 25, 26]);
  }
  {
    const w = world([form(1, 'a@x.co')], {}), lock = path.join(w.h, 'newsletter-lock'); fs.writeFileSync(lock, '');
    check('two never work at once', [(await w.run()).ok, w.added, w.lines, (await err(() => N.byHand('add', 1, w.opts))).code], [false, [], ['newsletter: not run (locked).'], 'locked']);
    fs.utimesSync(lock, new Date(Date.now() - 2 * 36e5), new Date(Date.now() - 2 * 36e5)); await w.run();
    check('a lock left by a crash is taken over, and none is left behind', [w.added.length, fs.existsSync(lock)], [1, false]);
    check('on means both keys and the switch', [N.isOn(w.h), N.isOn(home({ 'fub.json': {} })), N.isOn(home({ 'fub.json': {}, 'newsletter-on.json': null }))], [false, true, false]);
  }
  for (const [status, s] of [[422, 'refused'], [401, null], [500, 'sent']]) { const w = world([form(1, 'a@x.co')], {}, { addFails: Object.assign(new Error('x'), { code: 'other', status }) }); await w.run(); check('an add answered ' + status, (w.ticks()[1] || { s: null }).s, s); }
  { const w = world([form(1, 'a@x.co')], {}, { lost: true }); const r = await w.run(); check('taken but not shown yet: said, and still sent', [r.added, w.ticks()[1].s, w.lines[0]], [0, 'sent', 'newsletter: 1 new with the box ticked, 0 added, 1 sent and not shown yet.']); }
  { const w = world([form(1, 'a@x.co', 2), form(2, 'b@x.co')], {}, { lookupFails: 2 }); const r = await w.run(); check('a refusal while asking: nobody is added', [r.ok, w.added, w.lines], [false, [], ['newsletter: stopped (busy, HTTP 429).']]); }
  { const w = world([], {}, { fubFails: Object.assign(new Error('x'), { code: 'signin' }) }); await w.run(); const first = [w.runFile().problem, w.ticks()];
    const next = world([form(1, 'a@x.co')], {}, { home: w.h, now: NOW + DAY }); await next.run(); check('a first day that fails does not stop the next', [first, next.added], [['signin', {}], [['a@x.co']]]); }

  /* 4. too many at once, the hand commands, and the files */
  {
    const many = n => Array.from({ length: n }, (_, i) => form(100 + i, 'p' + i + '@x.co'));
    const ten = world(many(10)); await ten.run(); const eleven = world(many(11)); const r = await eleven.run();
    check('ten are added, eleven are not', [ten.added[0].length, eleven.added, r.over], [10, [], 11]);
    const flood = world(many(26)); const f = await flood.run(); check('more than 25: MailerLite is not even asked', [flood.looked, f.over], [[], 26]);
    const hand = async (cmd, n, w) => { const lines = []; const out = await N.byHand(cmd, n, Object.assign({}, w.opts, { log: m => lines.push(m) })); return [out, lines]; };
    const before = JSON.stringify(eleven.ticks()), look = await hand('look', 0, eleven);
    check('look: counts, and it changes nothing', [look[1], JSON.stringify(eleven.ticks()) === before, eleven.added], [['New forms with the box ticked: 11', '  to add: 11', 'Nobody was added.'], true, []]);
    check('add: only with the right number', [(await hand('add', 10, eleven))[0].done, eleven.added.length, (await hand('add', 11, eleven))[0].shown, eleven.added[0].length], [false, 0, 11, 11]);
    check('leave: only with the right number, and then they are never added', [(await hand('leave', 5, flood))[0].done, (await hand('leave', 26, flood))[0].done, Object.values(flood.ticks()).filter(t => t.s === 'left').length], [false, true, 26]);
    flood.opts.now = NOW + DAY; await flood.run(); check('after leave the next run is quiet', [flood.added, flood.runFile().over], [[], 0]);
  }
  for (const [name, files] of [['damaged', { 'newsletter-ticks.json': '{oops', 'newsletter-run.json': { day: '2027-01-09', lastGood: '2027-01-09' } }], ['lost', { 'newsletter-run.json': { day: '2027-01-09', lastGood: '2027-01-09' } }], ['of another shape', { 'newsletter-ticks.json': { 1: 'added' } }]]) {
    const w = world([form(1, 'a@x.co')], {}, { files }); const r = await w.run(); check('ticks file ' + name + ': nobody is added', [r.ok, w.added, w.runFile().problem], [false, [], 'file']);
    w.opts.now = NOW + DAY; await w.run(); check('ticks file ' + name + ': nor the day after', w.added, []);
  }
  { const w = world([form(1, 'a@x.co')], {}, { files: { 'newsletter-run.json': 'oops', 'newsletter-ticks.json': {} } }); await w.run(); const d1 = w.added.length; w.opts.now = NOW + DAY; await w.run(); check('a damaged run file: not that day, but the next', [d1, w.added.length], [0, 1]); }
  { const w = world([], {}, { files: { 'newsletter-ticks.json': { 1: { s: 'added', at: '2026-11-10' }, 2: { s: 'added', at: '2026-11-12' } } } }); await w.run(); check('ids older than 60 days are dropped', Object.keys(w.ticks()), ['2']); }

  /* 5. the Sunday email's line */
  const st = (runFile, on) => N.status(home(Object.assign(on === false ? { 'newsletter-on.json': null } : {}, runFile ? { 'newsletter-run.json': runFile } : {})), NOW);
  const good = more => Object.assign({ day: TODAY, first: '2026-12-22', lastGood: TODAY, over: 0, stuck: 0, unreadable: 0 }, more);
  check('quiet when well or off', [st(good()), st(good({ over: 12 }), false), st(good({ lastGood: '2027-01-08', problem: 'busy' }))], ['', '', '']);
  check('what it says when something is wrong', [st(null), st(good({ lastGood: '2027-01-07' })), st(good({ over: 12, stuck: 1, unreadable: 1 }))], [
    'Delray newsletter sign-ups: the daily check has not run.', 'Delray newsletter sign-ups: the daily check has not finished since 2027-01-07.',
    'Delray newsletter sign-ups: 12 came at once, so nobody was added until someone looks; 1 sent to MailerLite and not on the list; 1 form had an email address that doesn\'t work.']);

  console.log((fail ? 'FAILED ' : 'ok ') + 'test-newsletter: ' + pass + ' passed' + (fail ? ', ' + fail + ' failed' : ''));
  process.exit(fail ? 1 : 0);
})();
