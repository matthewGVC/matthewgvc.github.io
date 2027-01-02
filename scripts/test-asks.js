/* node scripts/test-asks.js: the words an ask reads in (assets/js/asks.js) and the showsheet confirm's sorting of a folder (job-page/make-sheet.js), which must agree with
   the desktop app's own (helper/pdf/archive.js plan). No browser. */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), vm = require('vm');
const A = require('../assets/js/asks.js');
let pass = 0; const bad = [];
const check = (n, got, want) => { if (JSON.stringify(got) === JSON.stringify(want)) pass++; else bad.push(n + '\n    got  ' + JSON.stringify(got) + '\n    want ' + JSON.stringify(want)); };
const Y = +A.today().slice(0, 4), shift = n => { const d = new Date(A.today() + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const ask = o => Object.assign({ id: 'a', what: 'brochure', change: true, note: 'n', need_by: null, asked_name: 'Avery Sample', asked_at: (Y - 1) + '-10-12T15:00:00Z', status: 'open' }, o);

check('title', [A.title(ask()), A.title(ask({ what: 'photos', change: false })), A.title(ask({ what: 'nonsense', change: false }))], ['Brochure, a change', 'Photos', 'Something else']);
check('line: asked, needed, taken', A.line(ask({ need_by: (Y + 1) + '-01-15', status: 'taken', taken_name: 'Blake Sample' })), 'Requested by Avery Sample on Oct 12, ' + (Y - 1) + ', needed Jan 15, ' + (Y + 1) + '. Taken by Blake Sample.');
check('a moment is New York\'s day, a day is itself', [A.day('2020-10-13T02:00:00Z'), A.day('2020-10-13'), A.day(''), A.day('x')], ['Oct 12, 2020', 'Oct 13, 2020', '', '']);
check('late: only before today, only while it is going', [shift(-1), shift(0), shift(1)].map(d => A.late(ask({ need_by: d }))).concat(A.late(ask({ need_by: shift(-1), status: 'done' }))), [true, false, false, false]);
check('ended, each way', ['done', 'closed', 'cancelled', 'open'].map(s => A.ended(ask({ status: s, ended_name: 'B', ended_at: '2020-10-14T15:00:00Z', answer: s === 'closed' ? 'No photos yet.' : null }))), ['Done by B on Oct 14, 2020.', 'Can\'t be done, says B on Oct 14, 2020. No photos yet.', 'Canceled by B on Oct 14, 2020.', '']);
check('order: late, then by day, then oldest; no day last', A.order([ask({ id: 1, asked_at: '2020-02-02' }), ask({ id: 2, asked_at: '2020-01-01' }), ask({ id: 3, need_by: shift(3) }), ask({ id: 4, need_by: shift(-3) })]).map(a => a.id), [4, 3, 2, 1]);
{ // "ask" is the code's word: people read "request" (2027-01-01). Comments and names in the code are left out of the look
  const fs = require('fs'), path = require('path'), bad = [];
  for (const f of ['assets/js/asks.js', 'assets/js/asks-card.js', 'assets/js/job-page/asks.js', 'assets/js/job-page/kit.js', 'assets/js/job-page/old-price.js', 'helper/ask-tasks.js'])
    fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').split(/\r?\n/).forEach(l => { const m = /\bAsks\b(?![_.])|[>'](Ask for|Your asks|Earlier asks|Asked (by|for))|\b(the|this|earlier|\d+) asks?\b/.exec(l.replace(/\s\/\/ .*$/, '')); if (m) bad.push(f + ': ' + m[0]); });
  check('people read "request", never "ask"', bad, []);
}
check('what the database says no with', ['not allowed', 'too many', 'bad value'].map(m => /^(You can't do that|That's 20 requests|Something in it)/.test(A.said({ message: m }))).concat(A.said(null)), [true, true, true, 'It didn\'t go through. Try again.']);
// the form offers exactly what the table takes
const sql = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'migrations', fs.readdirSync(path.join(__dirname, '..', 'supabase', 'migrations')).filter(f => /ask_for_a_piece/.test(f))[0]), 'utf8');
check('the list is the table\'s', A.WHAT.map(w => w[0]), /what\s+text not null check \(what in \(([^)]*)\)/.exec(sql)[1].split(',').map(s => s.trim().replace(/'/g, '')));

/* ---------- the page's sorting against the app's ---------- */
const w = { GVC_JP: {}, document: { addEventListener() {} }, GVC_DRIVE_RULES: require('../assets/js/drive-rules.js'), GVC_FILE_MARKS: require('../assets/js/file-marks.js') };
w.window = w; vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'assets', 'js', 'job-page', 'make-sheet.js'), 'utf8'), w);
const { plan } = require('../helper/pdf/archive.js'), { PIECES } = require('../helper/pieces.js');
const compare = (label, home, names, own, addedNames) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-sort-')), was = new Date('2026-06-01T12:00:00Z');
  names.forEach(n => { fs.writeFileSync(path.join(dir, n), n); fs.utimesSync(path.join(dir, n), was, was); });
  const st = own && fs.statSync(path.join(dir, own));
  const outputs = [own && { via: 'helper', name: own, path: 'Showsheet/' + own, size: st.size, modified: st.mtime.toISOString() }, addedNames.length && { via: 'added', files: addedNames.map(n => ({ id: 'id ' + n, name: n })) }].filter(Boolean);
  const app = plan({ jobAbs: dir, dir, keep: path.join(dir, 'new.pdf'), before: Date.now(), spec: PIECES.showsheet, tool: 'showsheet', home, outputs, allowed: () => true, idOf: f => 'id ' + path.basename(f) });
  const page = w.GVC_JP.makeSheet.sort(names.filter(n => !w.GVC_DRIVE_RULES.isJunk(n)).map(n => ({ id: 'id ' + n, name: n })), outputs, home);
  check(label + ': the page says what the app moves', page.moves.concat(page.maybe).map(f => f.name).sort(), app.move.slice().sort());
  fs.rmSync(dir, { recursive: true, force: true });
  return page;
};
const plain = { address: '100 Example St', unit: '4A', label: '100 Example St 4A' }, deal = { address: '510 Deal Lake Drive', unit: null, label: '510 Deal Lake Drive' };
let p = compare('a plain address', plain, ['Showsheet - 100 Example St 4A - 2026-05-01.pdf', 'old.ai', 'passport.jpg', 'Offer 2.pdf', 'W9.pdf', 'desktop.ini', 'mine.pdf'], 'Showsheet - 100 Example St 4A - 2026-05-01.pdf', ['mine.pdf']);
check('a plain address: private ones are a count', [p.stays, p.maybe.length], [3, 0]);
p = compare('an address with a paperwork word', deal, ['Showsheet - 510 Deal Lake Drive - 2026-05-01.pdf', 'Showsheet - 510 Deal Lake Drive - 2026-04-01.pdf', '510 Deal Lake Drive flyer.pdf', '510 Deal Lake Drive by hand.pdf', 'plain.pdf', 'Deal sheet.pdf'], 'Showsheet - 510 Deal Lake Drive - 2026-05-01.pdf', ['510 Deal Lake Drive flyer.pdf']);
check('a street with a paperwork word: its own files move like any other home\'s, and real paperwork stays', [p.maybe.length, p.stays, p.moves.some(f => f.name === 'Deal sheet.pdf')], [0, 1, false]);
compare('an added file since named something private', plain, ['passport.pdf', 'x.pdf'], null, ['passport.pdf']);

/* ---------- an ask that is a task in Asana (0098): the card itself, on a stand-in page ---------- */
const NOW = Date.now(), ago = ms => new Date(NOW - ms).toISOString();
check('where: each way', [null, { state: 'waiting' }, { state: 'sending' }, { state: 'unsure' }, { state: 'sent' }, { state: 'lost', say: 'Asana didn\'t take this.' }].map(t => A.where(ask({ task: t }))), ['', 'Waiting to go to Asana.', 'Being added to Asana.', 'Being added to Asana.', 'In Asana.', 'Asana didn\'t take this. It\'s saved here.']);
check('where: when it was last read, New York\'s time', A.where(ask({ task: { state: 'sent', read_at: '2020-10-14T15:05:00Z' } })), 'In Asana, last read Oct 14, 2020 at 11:05 AM.');
check('pressed: on its way, why not, and nothing an hour later or once it went', [['waiting', null, 1000], ['working', null, 1000], ['failed', 'Press again.', 1000], ['failed', 'Press again.', 37e5], ['done', null, 1000]].map(p => A.pressed(ask({ task: { state: 'sent', press: { action: 'done', by: 'B', state: p[0], say: p[1], at: ago(p[2]) } } }))), ['B pressed Done. Sending it to Asana.', 'B pressed Done. Sending it to Asana.', 'Press again.', '', '']);
(async () => {
  let rows, sent, answer, onClick, timers, focus, word = 'on', gone;
  const card = { innerHTML: '', contains: () => false, querySelector: s => { focus = s; return { focus() {} }; }, addEventListener: (k, f) => { if (k === 'click') onClick = f; } };
  const doc = { hidden: false, activeElement: null, addEventListener() {}, getElementById: id => (id === 'asksCard' && !gone ? card : null) };
  const g = { GVC_JP: {}, GVC_ASKS: A, document: doc, crypto: require('crypto').webcrypto, Date, Promise, Object, GVC_MARKETS: { signage: () => true }, matchMedia: () => ({ matches: true }), setTimeout: f => timers.push(f), clearTimeout: () => { timers = []; },
    GVC_PROPS: { call: async (p, o) => { const n = p.split('/').pop(); if (n === 'asks_word') return word; if (n === 'asks_of') return JSON.parse(JSON.stringify(rows)); sent.push([n, JSON.parse(o.body)]); const r = answer; if (r instanceof Error) throw r; return r; } } };
  g.window = g; vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'assets', 'js', 'job-page', 'asks.js'), 'utf8'), g);
  const tick = () => new Promise(r => setImmediate(() => setImmediate(r)));
  let n = 0;
  const draw = async (a, role, name) => { rows = [ask(Object.assign({ asked_at: ago(6e4) }, a))]; sent = []; timers = []; gone = false; answer = { ok: true, ask: rows[0] };
    g.GVC_JP.asks.wire({ querySelector: () => card }, { kind: 'listing', row: { id: 'r' + (++n), market: 'NJ' }, me: { name: name || 'Blake Sample' }, docs: [], esc: s => String(s), I: () => '', see: { mayAsk: () => true, can: k => k === 'workAsks' && role !== 'agent' } }); await tick(); await tick(); };
  const buttons = () => [...card.innerHTML.matchAll(/data-ask-do="([^"]+)"/g)].map(m => m[1]);
  const press = async (act, more) => { onClick({ target: { closest: () => ({ id: '', disabled: false, hasAttribute: () => false, getAttribute: k => (k === 'data-ask-do' ? act : k === 'data-ask' ? 'a' : null), ...more }) } }); await tick(); await tick(); };
  const T = (state, more) => Object.assign({ state, gid: '5', read_at: ago(6e4) }, more);

  const seen = {};
  for (const [k, a] of Object.entries({ here: {}, waiting: { task: T('waiting') }, between: { task: T('unsure') }, lost: { task: T('lost') }, open: { task: T('sent') }, 'taken by another': { status: 'taken', task: T('sent') }, 'taken by them': { status: 'taken', task: T('sent', { mine: true }) },
    'on its way': { task: T('sent', { press: { action: 'done', by: 'B', state: 'waiting', at: ago(1000) } }) }, done: { status: 'done', ended_at: ago(864e5), task: T('sent') }, 'done long ago': { status: 'done', ended_at: ago(15 * 864e5), task: T('sent') } })) { await draw(a, 'works'); const w = buttons(); await draw(a, 'agent', 'Avery Sample'); seen[k] = [w.join(' '), buttons().join(' ')]; }
  check('the buttons, for whoever works asks and for whoever asked', seen, { here: ['take done close', 'cancel'], waiting: ['take done close', 'cancel'], between: ['', 'unwant'], lost: ['take done close', 'cancel'], open: ['press-take press-done', 'unwant'], 'taken by another': ['press-done', 'unwant'], 'taken by them': ['press-done press-back', 'unwant'],
    'on its way': ['', 'unwant'], done: ['press-undo', ''], 'done long ago': ['', ''] });
  await draw({ task: T('sent') }, 'works'); check('the link, for those given the task\'s number', /href="https:\/\/app\.asana\.com\/0\/0\/5"/.test(card.innerHTML), true);
  await draw({ task: T('sent', { gid: null }) }, 'agent'); check('no link without it: who to ask', [/app\.asana/.test(card.innerHTML), /Ask Matt or Sydney/.test(card.innerHTML)], [false, true]);

  await draw({ task: T('sent') }, 'works'); answer = { ok: true, ask: ask({ asked_at: ago(6e4), task: T('sent', { press: { action: 'done', by: 'Blake Sample', state: 'waiting', at: ago(0) } }) }) }; rows = [answer.ask]; await press('press-done');
  check('Done: one press sent, no question first, and the ask still reads open', [sent, /Blake Sample pressed Done\. Sending it to Asana\./.test(card.innerHTML), /Done by/.test(card.innerHTML), buttons(), timers.length], [[['press_ask', { p_id: 'a', p_action: 'done', p_status: 'open', p_taken: null }]], true, false, [], 1]);
  doc.hidden = true; timers.pop()(); await tick(); const hid = timers.length; doc.hidden = false; rows = [ask({ asked_at: ago(6e4), status: 'done', ended_name: 'Blake Sample', ended_at: ago(0), task: T('sent', { press: { action: 'done', by: 'Blake Sample', state: 'done', at: ago(0) } }) })];
  timers.pop()(); await tick(); await tick(); check('read again until Asana has answered, waiting while the tab is hidden, then no more', [hid, /Done by Blake Sample/.test(card.innerHTML), timers.length], [1, true, 0]);
  await draw({ task: T('sent', { press: { action: 'take', by: 'B', state: 'working', at: ago(1000) } }) }, 'works'); gone = true; timers.pop()(); await tick(); check('the card gone: the reading stops', timers.length, 0);
  await draw({ task: T('sent') }, 'works'); answer = new Error('off'); await press('press-take'); check('switched off: said', /Sending to Asana is off for now/.test(card.innerHTML), true);
  await draw({ task: T('waiting') }, 'works'); answer = { ok: false, ask: ask({ task: T('sending') }) }; await press('take'); check('it went to Asana just before the press', [sent[0][0], /It has gone to Asana since/.test(card.innerHTML), buttons()], ['work_piece_ask', true, []]);
  await draw({ task: T('sent') }, 'agent', 'Avery Sample'); answer = { ok: true, ask: ask({ unwanted_at: '2020-10-12T15:00:00Z', unwanted_name: 'Avery Sample', task: T('sent') }) }; await press('unwant');
  check('no longer needed: kept here, said, and it can be taken back', [sent, /No longer needed, says Avery Sample on Oct 12, 2020\./.test(card.innerHTML), buttons()], [[['want_ask', { p_id: 'a', p_wanted: false }]], true, ['want']]);
  for (const [w0, want] of [['on', /This also goes to Asana\./], ['late', /This goes to Asana when the office computer is back\./], ['off', null]]) { word = w0; await draw({}, 'agent'); onClick({ target: { closest: () => ({ id: 'askOpenForm', disabled: false, hasAttribute: () => false, getAttribute: () => null }) } }); await tick(); check('the form, ' + w0, want ? want.test(card.innerHTML) : /goes to Asana/.test(card.innerHTML), !!want); }

  // the Overview's card: where each ask stands, its link, and the mark
  const host = {}, got = [], urls = [], list = [ask({ id: 'x', job_name: 'J', properties: { slug: 's' }, unwanted_at: '2020-10-12T15:00:00Z', unwanted_name: 'Avery Sample' }), ask({ id: 'y', job_name: 'K', dev_project_id: 'd1' }), ask({ id: 'z', job_name: 'L', dev_project_id: 'd2' })], o = { GVC_ASKS: A, GVC_PROPS: { call: async (p, q) => { got.push(p.split('?')[0]); urls.push(p); return /v1\/dev_projects/.test(p) ? [{ id: 'd1', slug: 'the-dev' }] : /asks_tasks/.test(p) ? { x: T('sent'), y: T('lost', { gid: null, say: 'Asana didn\'t take this.' }) } : JSON.parse(JSON.stringify(list)); } } };
  o.window = o; vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'assets', 'js', 'asks-card.js'), 'utf8'), o);
  await o.GVC_ASKS_CARD.mount(host, { me: { name: 'B' }, see: { can: () => true } });
  check('the Overview: one that is in Asana, with its link; one that isn\'t; the mark', [/3 open/.test(host.innerHTML), (host.innerHTML.match(/Open in Asana/g) || []).length, /Asana didn't take this\. It's saved here\./.test(host.innerHTML.replace(/&#39;/g, '\'')), /No longer needed, says Avery Sample/.test(host.innerHTML)], [true, 1, true, true]);

  check('the Overview: a development\'s address is read by itself; one that can\'t be read has no link', [urls.some(u => /piece_asks.*dev_projects\(/.test(u)), urls.filter(u => /v1\/dev_projects/.test(u)), /job\/\?dev=the-dev/.test(host.innerHTML), (host.innerHTML.match(/class="ask-j" href/g) || []).length], [false, ['/rest/v1/dev_projects?select=id,slug&id=in.(d1,d2)'], true, 2]);

  { const h = {}, rows = [ask({ id: 'p', job_name: 'Old Name', properties: { slug: 's', label: 'New Name', stage: 'Sold' } }), ask({ id: 'q', job_name: 'Hidden', properties: null }), ask({ id: 'r', job_name: 'R', properties: { slug: 'r', label: 'R', stage: 'Live' } })];
    o.GVC_PROPS = { call: async p => /piece_asks/.test(p) ? rows : /asks_tasks/.test(p) ? {} : [] };
    await o.GVC_ASKS_CARD.mount(h, { me: { name: 'B' }, see: { can: () => true } });
    check('the Overview: a listing goes by the name it has now, and says it sold; one that can\'t be read keeps its name', [/New Name/.test(h.innerHTML), /Old Name/.test(h.innerHTML), /Hidden/.test(h.innerHTML), (h.innerHTML.match(/Sold/g) || []).length, />Live</.test(h.innerHTML)], [true, false, true, 1, false]); }

console.log(pass + ' passed' + (bad.length ? ', ' + bad.length + ' failed\n\n  ' + bad.join('\n\n  ') : ''));
process.exit(bad.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
