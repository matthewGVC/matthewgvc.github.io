/* node scripts/test-fub-read.js: the Follow Up Boss reader can only read (helper/fub/read.js).
   No request leaves this test: the reader is given a stand-in for the network, and a made-up key in a temp folder. */
const fs = require('fs'), os = require('os'), path = require('path');
const SRC = path.join(__dirname, '..', 'helper', 'fub', 'read.js');
const { createFub, newest, checkPath, queryOf, readKey, PATHS, PEOPLE_FIELDS, PER_SECOND, PER_RUN, PER_DAY, HOST } = require(SRC);
let pass = 0, fail = 0;
const check = (name, got, want) => { if (JSON.stringify(got) === JSON.stringify(want)) pass++; else { fail++; console.log(name + '\n      expected ' + JSON.stringify(want) + '\n      got      ' + JSON.stringify(got)); } };
const FAKE = 'fka_TESTONLYnotarealkey', FAKE_SYS = 'syskeyTESTONLY';
const home = (json, raw) => { const h = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-fub-')); if (json !== null) fs.writeFileSync(path.join(h, 'fub.json'), raw || JSON.stringify(json === undefined ? { apiKey: FAKE, system: 'GVC-Workspace', systemKey: FAKE_SYS } : json)); return h; };
const ok = body => ({ status: 200, headers: {}, body: JSON.stringify(body || {}) });
const dayOf = ms => { const d = new Date(ms), p = n => String(n).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); };
const err = async f => { try { await f(); return null; } catch (e) { return e; } };

(async () => {
  /* 1. the source itself: one method, one host, one place a request is made */
  const src = fs.readFileSync(SRC, 'utf8');
  const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  check('no writing method appears anywhere in the code', /\b(POST|PUT|PATCH|DELETE)\b/i.test(code), false);
  check('the method is written once, as GET', (code.match(/method\s*:/g) || []).length === 1 && /method: 'GET'/.test(code), true);
  check('one request call, in send()', (code.match(/\.request\(/g) || []).length, 1);
  check('no fetch, no other client', /\bfetch\(|require\('(http|axios|node-fetch|undici|got)'\)/.test(code), false);
  check('one host', [HOST, (code.match(/followupboss\.com/g) || []).length], ['api.followupboss.com', 1]);
  check('the key is never logged', /console\.[a-z]+\([^)]*(apiKey|systemKey|Authorization)/.test(code), false);
  check('the caps are the ones the plan gives', [PER_SECOND, PER_RUN, PER_DAY], [5, 1500, 3000]);

  /* 2. paths */
  check('a listed path passes', [checkPath('stages'), checkPath('/users/12'), checkPath('groups/roundRobin')], ['stages', 'users/12', 'groups/roundRobin']);
  for (const bad of ['notes', 'people/5', 'people/claim', 'textMessages', 'actionPlansPeople/3', 'webhooks/abc', '../v2/people', 'stages?x=1', 'people/checkDuplicate', ''])
    check('refused: ' + JSON.stringify(bad), !!(await err(async () => checkPath(bad))), true);
  check('no path that takes messages or notes is listed', Object.keys(PATHS).filter(p => /^(notes|textMessages|calls|emails|emEvents|tasks|appointments|deals|reactions|threadedReplies|personAttachments|dealAttachments|peopleRelationships)$/.test(p)), []);

  /* 3. people: counts, not people */
  check('people default to the safe columns', decodeURIComponent(queryOf('people', { limit: 100 })), 'limit=100&fields=' + PEOPLE_FIELDS.join(','));
  check('none of the safe columns is personal', PEOPLE_FIELDS.filter(f => /name|email|phone|address|picture|background|collab|social/i.test(f)), []);
  for (const f of ['allFields', 'name', 'emails', 'phones', 'id,firstName'])
    check('people refuse fields=' + f, /no personal details/.test(((await err(async () => queryOf('people', { fields: f }))) || {}).message || ''), true);
  check('a narrower ask is kept', decodeURIComponent(queryOf('people', { fields: 'id,source' })), 'fields=id,source');

  /* 4. the key file */
  check('no file: a plain sentence', /No fub\.json/.test((await err(async () => readKey(home(null)))).message), true);
  check('Notepad\'s byte-order mark is fine', readKey(home(0, '﻿{ "apiKey": " ' + FAKE + ' ", "system": "", "systemKey": "" }')), { apiKey: FAKE, system: '', systemKey: '' });
  check('bad JSON says so without echoing the file', [/not valid JSON/.test((await err(async () => readKey(home(0, '{ apiKey: ' + FAKE)))).message), (await err(async () => readKey(home(0, '{ apiKey: ' + FAKE)))).message.includes(FAKE)], [true, false]);
  check('an empty key is refused', /no apiKey/.test((await err(async () => readKey(home({ apiKey: '' })))).message), true);

  /* 5. requests: what goes out, the caps, the 429 rule */
  {
    const sent = [], waits = []; let now = new Date(2026, 11, 15, 9, 0).getTime();
    const h = home();
    const fub = createFub({ home: h, now: () => now, sleep: async ms => { waits.push(ms); now += ms; }, transport: async (key, p) => { sent.push(p); return ok({ stages: [] }); } });
    check('a read returns the JSON', await fub.get('stages', { limit: 100 }), { stages: [] });
    await fub.get('people');
    check('what was asked', [sent[0], decodeURIComponent(sent[1])], ['stages?limit=100', 'people?fields=' + PEOPLE_FIELDS.join(',')]);
    check('a refused path sends nothing', [!!(await err(() => fub.get('notes'))), sent.length], [true, 2]);
    check('requests are spaced: never more than 5 a second', waits.length >= 1 && waits.every(w => w <= 200) && waits[0] === 200, true);
    check('the count is kept, and holds no key', [JSON.parse(fs.readFileSync(path.join(h, 'fub-usage.json'), 'utf8')), fs.readFileSync(path.join(h, 'fub-usage.json'), 'utf8').includes(FAKE)], [{ day: '2026-12-15', n: 2 }, false]);
    check('status', fub.status(), { day: '2026-12-15', today: 2, thisRun: 2, perRun: 1500, perDay: 3000, registered: true });
    const again = createFub({ home: h, now: () => now, sleep: async () => {}, transport: async () => ok() });
    check('a second run the same day carries the day\'s count', again.status().today, 2);
  }
  {
    let n = 0; const fub = createFub({ home: home(), perRun: 3, sleep: async () => {}, transport: async () => { n++; return ok(); } });
    await fub.get('me'); await fub.get('me'); await fub.get('me');
    const e = await err(() => fub.get('me')), e2 = await err(() => fub.get('me'));
    check('the run cap stops the run, unasked, and it stays stopped', [n, e.stopped, e2.stopped], [3, true, true]);
    check('a cap cannot be raised past the one in code', createFub({ home: home(), perRun: 999999, perDay: 999999 }).status().perRun + ',' + createFub({ home: home(), perDay: 999999 }).status().perDay, '1500,3000');
  }
  {
    const h = home(); fs.writeFileSync(path.join(h, 'fub-usage.json'), JSON.stringify({ day: '2026-12-15', n: 3000 }));
    let n = 0, now = new Date(2026, 11, 15, 23, 0).getTime();
    const fub = createFub({ home: h, now: () => now, sleep: async () => {}, transport: async () => { n++; return ok(); } });
    check('the day cap refuses, unasked', [(await err(() => fub.get('me'))).stopped, n], [true, 0]);
    now += 2 * 3600000;
    const next = createFub({ home: h, now: () => now, sleep: async () => {}, transport: async () => { n++; return ok(); } });
    check('the next day it reads again', [await next.get('me'), n, next.status().today], [{}, 1, 1]);
  }
  {
    const waits = []; let n = 0;
    const fub = createFub({ home: home(), sleep: async ms => { waits.push(ms); }, transport: async () => (++n === 1 ? { status: 429, headers: { 'retry-after': '8' }, body: '' } : ok({ a: 1 })) });
    check('one 429: waits what was asked, asks once more', [await fub.get('me'), n, waits.includes(8000)], [{ a: 1 }, 2, true]);
    let m = 0; const busy = createFub({ home: home(), sleep: async () => {}, transport: async () => { m++; return { status: 429, headers: { 'retry-after': '9999' }, body: '' }; } });
    const e = await err(() => busy.get('me')), e2 = await err(() => busy.get('stages'));
    check('two 429s: the run stops, nothing loops', [m, e.stopped, e2.stopped, m], [2, true, true, 2]);
    const waits2 = []; const slow = createFub({ home: home(), sleep: async ms => { waits2.push(ms); }, transport: async () => ({ status: 429, headers: { 'retry-after': '9999' }, body: '' }) });
    await err(() => slow.get('me'));
    check('a wait is never longer than 30 seconds', Math.max.apply(null, waits2), 30000);
  }
  {
    const fub = createFub({ home: home(), sleep: async () => {}, transport: async () => ({ status: 401, headers: {}, body: '{"errorMessage":"Invalid API key ' + FAKE + '"}' }) });
    const e = await err(() => fub.get('me'));
    check('a refused key stops the run and the error holds no key', [e.stopped, e.message.includes(FAKE)], [true, false]);
    const f2 = createFub({ home: home(), sleep: async () => {}, transport: async () => ({ status: 403, headers: {}, body: FAKE }) });
    const e3 = await err(() => f2.get('webhooks'));
    check('another refusal names the path and the status, nothing else', [e3.message, e3.status], ['Follow Up Boss answered 403 for webhooks', 403]);
  }
  {
    let seen = null;
    const fub = createFub({ home: home({ apiKey: FAKE, system: '', systemKey: '' }), sleep: async () => {}, transport: async key => { seen = key; return ok(); } });
    await fub.get('me');
    check('no system yet: still reads, and says so', [fub.status().registered, seen.apiKey === FAKE], [false, true]);
  }
  /* 6. every error carries a fixed code (stage 11d): the daily job tells a failure by it, never by a message */
  {
    const codeOf = async (transport, opts, p) => { const fub = createFub(Object.assign({ home: home(), sleep: async () => {}, transport }, opts)); const e = await err(() => fub.get(p || 'me')); return e ? [e.code || null, e.status || null, !!e.stopped] : null; };
    check('401: signin', await codeOf(async () => ({ status: 401, headers: {}, body: '' })), ['signin', null, true]);
    check('a second 429: busy', await codeOf(async () => ({ status: 429, headers: {}, body: '' })), ['busy', null, true]);
    check('the run cap: toomany', await (async () => { const fub = createFub({ home: home(), perRun: 1, sleep: async () => {}, transport: async () => ok() }); await fub.get('me'); const e = await err(() => fub.get('me')); return [e.code, e.stopped]; })(), ['toomany', true]);
    check('the day cap: toomany', await (async () => { const h = home(); fs.writeFileSync(path.join(h, 'fub-usage.json'), JSON.stringify({ day: dayOf(Date.now()), n: 3000 })); const fub = createFub({ home: h, sleep: async () => {}, transport: async () => ok() }); const e = await err(() => fub.get('me')); return [e.code, e.stopped]; })(), ['toomany', true]);
    check('no answer: network (a transport that throws, with or without its own code)', [await codeOf(async () => { throw Object.assign(new Error('x'), { code: 'ECONNRESET' }); }), await codeOf(async () => { throw new Error('x'); })], [['network', null, false], ['network', null, false]]);
    check('an answer that is not JSON: other', await codeOf(async () => ({ status: 200, headers: {}, body: '<html>' })), ['other', null, false]);
    check('another refusal keeps its status and has no code', [await codeOf(async () => ({ status: 503, headers: {}, body: '' })), await codeOf(async () => ({ status: 403, headers: {}, body: '' }))], [[null, 503, false], [null, 403, false]]);
    check('no code carries Follow Up Boss\'s own words', await (async () => { const fub = createFub({ home: home(), sleep: async () => {}, transport: async () => ({ status: 500, headers: {}, body: 'secret words from them' }) }); return (await err(() => fub.get('me'))).message.includes('secret'); })(), false);
  }

  /* 7. the newest command: one request, three created dates, nothing else */
  {
    const sent = [], lines = [];
    await newest(m => lines.push(m), undefined, { home: home(), sleep: async () => {}, transport: async (key, p) => { sent.push(decodeURIComponent(p)); return ok({ people: [{ id: 1, created: '2026-12-15T10:00:00Z' }, { id: 2, created: '2026-12-14T10:00:00Z' }, { id: 3, created: '2026-12-13T10:00:00Z' }] }); } });
    check('newest: one request, people with id and created, limit 3, sort created', sent, ['people?fields=id,created&limit=3&sort=created']);
    check('newest prints the created dates only', lines, ['2026-12-15T10:00:00Z', '2026-12-14T10:00:00Z', '2026-12-13T10:00:00Z']);
    const s2 = []; await newest(() => {}, '-created', { home: home(), sleep: async () => {}, transport: async (key, p) => { s2.push(decodeURIComponent(p)); return ok({ people: [] }); } });
    check('newest can try -created', s2, ['people?fields=id,created&limit=3&sort=-created']);
  }
  /* 8. tickedForms: the one read that carries an address, and only for a form sent with the newsletter box ticked */
  {
    const BOX = 'Send me the monthly Delray newsletter. I can unsubscribe at any time.', DAY = 864e5, NOW = Date.parse('2027-01-10T12:00:00Z'), SINCE = NOW - 30 * DAY;
    const form = (id, ago, description, more) => Object.assign({ id, created: new Date(NOW - ago * DAY).toISOString(), type: 'General Inquiry', source: 'casaavenidadelray.com', description, message: 'NOBODY SHOULD SEE THIS', personId: 9 }, more);
    const make = (general, reg) => { const sent = [], h = home(), n = { 'General Inquiry': 0, Registration: 0 }; const pages = { 'General Inquiry': general, Registration: reg || [[]] };
      return { h, sent, fub: createFub({ home: h, sleep: async () => {}, transport: async (key, p) => { const q = decodeURIComponent(p), t = /type=([^&]+)/.exec(q)[1]; sent.push(q); return ok({ events: pages[t][n[t]++] }); } }) }; };
    const T = 'First Name: A | Email: ';
    const a = make([[
      form(1, 1, T + ' One@Example.COM  | Comments: hello | ' + BOX + ': on'),
      form(2, 2, 'FULL NAME: B | EMAIL: two@example.com | MESSAGE (OPTIONAL): x | ' + BOX + ': Yes', { source: 'LeReveBocaRaton.com' }),
      form(3, 3, T + 'no@example.com | Comments: hello'),
      form(4, 4, T + 'no@example.com | Comments: I read "' + BOX + ': on" | but did not tick it'),
      form(5, 5, T + 'no@example.com | Comments: ' + BOX + ': on'),
      form(6, 6, T + 'no@example.com | ' + BOX + ': on', { source: 'gvcrealestateteam.com' }),
      form(7, 7, T + 'no@example.com | ' + BOX + ': off'),
      form(8, 8, 'First Name: C | ' + BOX + ': on'),
      form(9, 9, null),
      form(10, 40, T + 'old@example.com | ' + BOX + ': on')]],
      [[form(11, 1.5, 'Email *: three@example.com | ' + BOX + ': on', { type: 'Registration', source: 'theedgedelray.com' })]]);
    const got = await a.fub.tickedForms(SINCE);
    check('forms: two kinds, newest first, a page of 100, and nothing else asked', a.sent, ['events?type=General Inquiry&sort=-created&limit=100&offset=0', 'events?type=Registration&sort=-created&limit=100&offset=0']);
    check('forms: only a ticked box on one of our sites, inside the window, with the address typed there', got.map(x => [x.id, x.site, x.email]),
      [[1, 'casaavenidadelray.com', 'one@example.com'], [11, 'theedgedelray.com', 'three@example.com'], [2, 'lerevebocaraton.com', 'two@example.com'], [8, 'casaavenidadelray.com', '']]);
    check('forms: nothing about the person comes along', Object.keys(got[0]), ['id', 'site', 'created', 'email']);
    check('forms: nothing on disk holds an address', fs.readdirSync(a.h).some(f => /example\.com/i.test(fs.readFileSync(path.join(a.h, f), 'utf8'))), false);
    const hundred = from => Array.from({ length: 100 }, (_, i) => form(from + i, 1 + (from + i) / 1000, 'x'));
    const b = make([hundred(0), hundred(100), [form(500, 2, T + 'late@example.com | ' + BOX + ': on')]]);
    check('forms: a full page is followed by the next', [(await b.fub.tickedForms(SINCE)).map(x => x.id), b.sent.length], [[500], 4]);
    const bad = async (g, reg, since) => { const e = await err(() => make(g, reg).fub.tickedForms(since === undefined ? SINCE : since)); return e ? [e.code, /example\.com/.test(e.message)] : null; };
    check('forms: more than ten pages, no list, a wrong order, another kind and no first day each stop it, with no address in the words', [
      await bad(Array.from({ length: 10 }, (_, i) => hundred(i * 100))), await bad([undefined]),
      await bad([[form(1, 3, T + 'one@example.com'), form(2, 1, T + 'one@example.com')]]), await bad([[form(1, 1, T + 'one@example.com', { type: 'Viewed Page' })]]), await bad([[]], [[]], null)],
      Array(5).fill(['other', false]));
    check('get refuses a form, the list or one by its number', [await err(() => make([[]]).fub.get('events')), await err(() => make([[]]).fub.get('events/5'))].map(e => /tickedForms/.test(e.message)), [true, true]);
    check('get still refuses emails after all this', /no personal details/.test((await err(() => make([[]]).fub.get('people', { fields: 'id,emails' }))).message), true);
  }
  console.log((fail ? 'FAILED ' : 'ok ') + 'test-fub-read: ' + pass + ' passed' + (fail ? ', ' + fail + ' failed' : ''));
  process.exit(fail ? 1 : 0);
})();
