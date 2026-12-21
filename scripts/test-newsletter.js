/* node scripts/test-newsletter.js: the Delray newsletter link (helper/mailerlite/). No request leaves this test. */
const fs = require('fs'), os = require('os'), path = require('path');
const SRC = path.join(__dirname, '..', 'helper', 'mailerlite', 'client.js');
const { createMailerLite, HOST } = require(SRC);
const N = require('../helper/mailerlite/newsletter');
let pass = 0, fail = 0;
const check = (name, got, want) => { if (JSON.stringify(got) === JSON.stringify(want)) pass++; else { fail++; console.log(name + '\n      expected ' + JSON.stringify(want) + '\n      got      ' + JSON.stringify(got)); } };
const err = async f => { try { await f(); return null; } catch (e) { return e; } };
const home = () => { const h = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-news-')); fs.writeFileSync(path.join(h, 'mailerlite.json'), JSON.stringify({ token: 'TESTONLYtoken' })); return h; };
const ok = body => ({ status: 200, body: JSON.stringify(body) });
const sub = (email, status) => ({ email, status: status || 'active' });

(async () => {
  /* 1. the client only reads */
  const code = fs.readFileSync(SRC, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  check('no writing method in the client', /\b(POST|PUT|PATCH|DELETE)\b/i.test(code), false);
  check('one method, one request call, one host', [(code.match(/method\s*:/g) || []).length, (code.match(/\.request\(/g) || []).length, HOST], [1, 1, 'connect.mailerlite.com']);
  check('nothing is logged by the client', /console\./.test(code), false);

  /* 2. whole lists, caps, and errors that say nothing personal */
  {
    const sent = [], waits = []; let i = 0;
    const pages = [{ data: [sub('A@Example.com ')], meta: { next_cursor: 'c1' } }, { data: [sub('b@example.com')], meta: { next_cursor: null } }];
    const ml = createMailerLite({ home: home(), now: () => 0, sleep: async ms => { waits.push(ms); }, transport: async (t, p) => { sent.push(decodeURIComponent(p)); return ok(pages[i++]); } });
    check('a list is read to its end, in lower case', await ml.subscribers('active'), ['a@example.com', 'b@example.com']);
    check('what was asked', sent, ['subscribers?filter[status]=active&limit=1000', 'subscribers?filter[status]=active&limit=1000&cursor=c1']);
    check('one a second', waits, [1000, 1000]);
  }
  const bad = async (answer, opts) => { const ml = createMailerLite(Object.assign({ home: home(), sleep: async () => {}, transport: async () => { if (answer instanceof Error) throw answer; return answer; } }, opts)); const e = await err(() => ml.subscribers('active')); return e ? [e.code, /secret@|filter|cursor=/.test(e.message)] : null; };
  check('every failure is a fixed code with no address and no path', [
    await bad({ status: 422, body: '{"message":"secret@example.com is wrong"}' }), await bad({ status: 200, body: 'secret@example.com' }), await bad({ status: 401, body: '' }), await bad({ status: 429, body: '' }),
    await bad(new Error('GET /api/secret@example.com')), await bad(ok({ data: [sub('secret@example.com', 'unsubscribed')], meta: {} })), await bad(ok({ data: [{ id: 1 }], meta: {} })), await bad(ok({ data: [] })),
    await bad(ok({ data: [], meta: { next_cursor: 'same' } }))],
    [['other', false], ['other', false], ['signin', false], ['busy', false], ['network', false], ['other', false], ['other', false], ['other', false], ['other', false]]);
  {
    let n = 0; const ml = createMailerLite({ home: home(), perRun: 2, sleep: async () => {}, transport: async () => { n++; return { status: 200, body: JSON.stringify({ data: [], meta: { next_cursor: 'c' + n } }) }; } });
    check('the cap stops a run', [(await err(() => ml.subscribers('active'))).code, n], ['toomany', 2]);
    const auto = createMailerLite({ home: home(), sleep: async () => {}, transport: async () => ok({ data: [{ name: 'Welcome', enabled: true, triggers: [{ group_ids: ['7'] }] }, { name: 'Old', enabled: false, triggers: [{ groups: [{ id: 7 }] }] }, { name: 'Else', enabled: true, triggers: [{ group_ids: ['8'] }] }], meta: { last_page: 1 } }) });
    check('automations that start on joining a group', await auto.automationsFor('7'), [{ name: 'Welcome', on: true }, { name: 'Old', on: false }]);
  }

  /* 3. who is what */
  const P = (id, emails, more) => Object.assign({ id, source: 'Form', tags: ['Delray Newsletter'], createdVia: 'API', emails: emails.map((e, i) => (typeof e === 'string' ? { value: e, primary: i === 0, valid: true } : e)) }, more);
  const ml = { active: ['in@x.co', 'other@x.co'], receiving: ['in@x.co'], unsubscribed: ['gone@x.co'], unconfirmed: ['maybe@x.co'], bounced: ['dead@x.co'], junk: ['junk@x.co'] };
  const line = (people, state, asked) => N.sort(people, ml, state || {}, asked || [{ source: ' form ' }]).map(r => r.line);
  check('each line', line([P(1, []), P(2, [{ value: 'a@x.co', primary: true, valid: false }]), P(3, ['gone@x.co']), P(4, ['dead@x.co']), P(5, ['junk@x.co']), P(6, ['in@x.co']), P(7, ['other@x.co']), P(8, ['maybe@x.co']), P(9, ['b@x.co'], { tags: ['Delray Newsletter', ' bounced'] }), P(10, ['new@x.co']), P(11, ['new@x.co'])]),
    ['noaddress', 'noaddress', 'unsubscribed', 'bounced', 'bounced', 'receiving', 'otherlist', 'unconfirmed', 'fubbounced', 'signedup', 'duplicate']);
  check('unsubscribed under a second address counts as unsubscribed', line([P(1, ['fresh@x.co', 'gone@x.co'])]), ['unsubscribed']);
  check('Bounced on a later record with the same address leaves the earlier one out too', line([P(1, ['z@x.co']), P(2, ['z@x.co'], { tags: ['Delray Newsletter', 'Bounced'] })]), ['fubbounced', 'fubbounced']);
  check('no sign-up shown: an unlisted source, by hand, imported', line([P(1, ['a@x.co'], { source: 'Else' }), P(2, ['b@x.co'], { createdVia: 'Manually' }), P(3, ['c@x.co'], { createdVia: 'Import' })]), ['notshown', 'notshown', 'notshown']);
  check('the list of sign-up forms starts empty, so nobody counts as signed up', [N.ASKED.length, N.sort([P(1, ['a@x.co'])], ml, {})[0].line], [0, 'notshown']);
  check('already added, by id or by address', line([P(1, ['a@x.co']), P(2, ['a@x.co'])], { 1: 'added' }), ['sent', 'sent']);
  check('held carries to a new record with the same address', N.sort([P(1, ['a@x.co']), P(2, ['b@x.co', 'a@x.co']), P(3, ['c@x.co'])], ml, { 1: 'held' }).map(r => r.held), [true, true, false]);

  /* 4. match: counts only, the parts add up, and the state file */
  {
    const h = home(), lines = [], people = [P(1, ['gone@x.co']), P(2, ['new@x.co']), P(3, ['in@x.co'])];
    const o = { home: h, log: m => lines.push(m), asked: [{ source: 'Form' }], fub: { taggedEmails: async () => people, status: () => ({ thisRun: 1 }) },
      ml: { subscribers: async s => ml[s], groupMembers: async () => ml.receiving, automationsFor: async () => [], used: () => 9 } };
    await N.match(o);
    const nums = lines.filter(l => N.LINES.some(() => /^ {2}[^,]/.test(l))).slice(0, N.LINES.length).map(l => +l.split(': ').pop());
    check('the lines add up to everyone tagged', nums.reduce((a, b) => a + b, 0), 3);
    check('no address in what is printed or stored', /@/.test(lines.join('\n') + fs.readFileSync(path.join(h, N.PEOPLE_FILE), 'utf8')), false);
    check('the first match holds everyone', N.readState(h), { 1: 'held', 2: 'held', 3: 'held' });
    N.writeState(h, { 1: 'added' }); await N.match(o);
    check('a second match leaves the file alone', N.readState(h), { 1: 'added' });
    fs.writeFileSync(path.join(h, N.PEOPLE_FILE), '{"1":"add'); await N.match(o);
    check('a damaged file is made again with everyone held', N.readState(h), { 1: 'held', 2: 'held', 3: 'held' });
  }
  console.log((fail ? 'FAILED ' : 'ok ') + 'test-newsletter: ' + pass + ' passed' + (fail ? ', ' + fail + ' failed' : ''));
  process.exit(fail ? 1 : 0);
})();
