/* ============================================================
   A finished step, marked done from the page (assets/js/job-page/step-ask.js; 0070): what it draws and what it sends.
     node scripts/test-step-ask.js
   No browser and no network: the page's pieces are stand-ins. test-job-page.js presses the real buttons.
   ============================================================ */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const FX = require('../assets/js/asana-fix.js'), SRC = fs.readFileSync(path.join(__dirname, '../assets/js/job-page/step-ask.js'), 'utf8');
let pass = 0, fail = 0;
const check = (name, got, want) => { const g = JSON.stringify(got), w = JSON.stringify(want); if (g === w) pass++; else { fail++; console.log('  FAIL ' + name + '\n      expected ' + w + '\n      got      ' + g); } };
const ago = min => new Date(Date.now() - min * 60000).toISOString(), wait = ms => new Promise(r => setTimeout(r, ms));

/* a page with its answers. o: { rows, sw (the switch row), read (when Asana was last read), refuse } */
function page(o) {
  const calls = [], drawn = { n: 0 }, w = { document: { querySelector: () => null, getElementById: () => null }, GVC_ASANA_FIX: FX, __stepPollMs: 15, __stepSlowMs: o.slow, GVC_JP: { redraw: () => { drawn.n++; } }, setTimeout, clearTimeout, Promise };
  w.GVC_PROPS = { call: (p, init) => { calls.push([p, init]);
    if (o.down && /asana_writes/.test(p)) { o.down--; return Promise.reject(new Error('offline')); }
    if (/\/rpc\//.test(p)) return o.refuse ? Promise.reject(o.refuse.message ? o.refuse : Object.assign(new Error(o.refuse), { status: 400 })) : Promise.resolve(o.answer);
    const ans = (/sync_state/.test(p) ? [o.sw === undefined ? { kind: 'step-write', ok: true, checked_at: ago(1), detail: 'on:NYC,NJ' } : o.sw].filter(Boolean) : /sync_runs/.test(p) ? [{ started_at: o.read || ago(20) }] : JSON.parse(JSON.stringify(o.rows || [])));
    return /asana_writes/.test(p) && o.hold ? o.hold.then(() => ans) : Promise.resolve(ans); } };
  w.window = w; vm.runInNewContext(SRC, w);
  return { A: w.GVC_JP.stepAsk, calls, drawn };
}
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const dev = extra => Object.assign({ table: 'dev_projects', kind: 'dev', esc, me: { role: 'ops' }, see: { can: (c, m) => c === 'tickSteps' && m === 'NJ' }, row: { id: 'd1', market: 'NJ', schedule: { tasks: [{ gid: '5', name: 'Pour <slab>', completed: false }, { gid: '6', name: 'Frame', completed: true }] } } }, extra);
const tick = x => Object.assign({ id: 'w1', task_gid: '5', status: 'done', value: { done: true }, seen: { completedAt: ago(5) }, asana_field: 'Pour <slab>', asked_by: 'Ayuen', asked_at: ago(5), done_at: ago(5) }, x);
/* a host whose buttons can be pressed */
const host = (A, c) => { const on = {}; return { on, querySelectorAll: sel => { const k = sel.replace(/[[\]]/g, ''), html = c.row.schedule.tasks.map(t => A.mark(c, t) + A.under(c, t)).join('') + A.said(c); const found = [], re = new RegExp(k + '(?:="([^"]*)")?[ >]', 'g'); let m;
  while ((m = re.exec(html))) { const val = m[1], key = k.replace(/^data-/, '').replace(/-(\w)/g, (x, l) => l.toUpperCase()); found.push({ dataset: { [key]: val }, addEventListener: (e, f) => { on[k + (val ? ':' + val : '')] = f; } }); } return found; } }; };
const open = async (o, c) => { const p = page(o); c = c || dev(); let n = 0; const draw = () => { n++; }; p.A.wire({ querySelectorAll: () => [] }, c, draw); await wait(5); p.draw = draw; p.c = c; p.times = () => n; p.t = c.row.schedule ? c.row.schedule.tasks : []; return p; };
const press = (p, k) => { const h = host(p.A, p.c); p.A.wire(h, p.c, p.draw); if (!h.on[k]) throw new Error('no such button: ' + k); return h.on[k](); };

(async () => {
  let p = await open({});
  check('an open step has its circle, a done one has none, and names are escaped', [/data-step="5"/.test(p.A.mark(p.c, p.t[0])), p.A.mark(p.c, p.t[1]), /Pour &lt;slab>/.test(p.A.mark(p.c, p.t[0]))], [true, '', true]);
  for (const [name, o] of [['switched off', { sw: { kind: 'step-write', ok: true, checked_at: ago(1), detail: 'off' } }], ['another market only', { sw: { ok: true, checked_at: ago(1), detail: 'on:NYC' } }], ['quiet for 16 minutes', { sw: { ok: true, checked_at: ago(16), detail: 'on:NJ' } }], ['never on', { sw: null }]]) {
    p = await open(o); check('no circle: ' + name, p.A.mark(p.c, p.t[0]), ''); }
  p = await open({}, dev({ see: { can: () => false } })); check('nobody else: no circle and nothing read', [p.A.mark(p.c, p.t[0]), p.calls.length], ['', 0]);

  const row = tick({ status: 'waiting', seen: null, asked_at: ago(0), done_at: null });
  p = await open({ answer: row, rows: [] });
  press(p, 'data-step:5');
  check('the circle asks first, in words that say who may hear', [/Its person and anyone following it may get a notice/.test(p.A.under(p.c, p.t[0])), p.calls.some(c => /rpc/.test(c[0]))], [true, false]);
  press(p, 'data-step-no'); check('Cancel sends nothing', [p.A.under(p.c, p.t[0]), p.calls.some(c => /rpc/.test(c[0]))], ['', false]);
  press(p, 'data-step:5'); await press(p, 'data-step-yes:5');
  const sent = p.calls.filter(c => /rpc/.test(c[0]));
  check('Mark it done asks the database once, for that step', [sent.length, sent[0][0], JSON.parse(sent[0][1].body)], [1, '/rest/v1/rpc/ask_step', { p_dev: 'd1', p_gid: '5' }]);
  check('then it says where it is, and the circle rests', [/Going to Asana/.test(p.A.under(p.c, p.t[0])), /disabled/.test(p.A.mark(p.c, p.t[0]))], [true, true]);

  const o = { answer: row, rows: [] }; p = await open(o); press(p, 'data-step:5'); await press(p, 'data-step-yes:5');
  o.rows = [tick({ done_at: ago(0), asked_at: ago(0) })]; await wait(50);
  check('once Asana has it: the step is done on the page, with Undo', [p.t[0].completed, /Done in Asana: Pour &lt;slab>/.test(p.A.said(p.c)), /data-step-undo="w1"/.test(p.A.said(p.c))], [true, true, true]);
  const n = p.calls.length; await wait(60); check('and it stops asking', p.calls.length, n);

  p = await open({ refuse: 'busy' }); press(p, 'data-step:5'); await press(p, 'data-step-yes:5');
  check('a refusal is said in plain words', /on its way to Asana already/.test(p.A.under(p.c, p.t[0])), true);
  // no answer to the press: it may have been sent, so never "did not go through", and one that did arrive is found and followed
  for (const [name, e] of [['the line dropped', new TypeError('Failed to fetch')], ['the server in trouble', Object.assign(new Error('x'), { status: 504 })]]) {
    p = await open({ refuse: e, rows: [] }); press(p, 'data-step:5'); await press(p, 'data-step-yes:5');
    check('no answer, ' + name + ': it may have been sent', [/it may have been sent\. Load the page again/.test(p.A.under(p.c, p.t[0])), /did not go through/.test(p.A.under(p.c, p.t[0]))], [true, false]); }
  { const q = { refuse: new TypeError('Failed to fetch'), rows: [] }; p = await open(q); press(p, 'data-step:5'); q.rows = [row]; await press(p, 'data-step-yes:5'); await wait(5);
    check('no answer, but the ask is there: it says where it is', [/Going to Asana/.test(p.A.under(p.c, p.t[0])), /may have been sent/.test(p.A.under(p.c, p.t[0]))], [true, false]);
    q.rows = [tick({ done_at: ago(0), asked_at: ago(0) })]; await wait(50); check('...and is followed until it is done', p.t[0].completed, true); }
  { const q = { refuse: 'busy', rows: [] }; p = await open(q); press(p, 'data-step:5'); q.rows = [tick({ id: 'w7', status: 'waiting', seen: null, asked_at: ago(8), done_at: null })]; await press(p, 'data-step-yes:5'); await wait(5);
    check('someone else\'s is on its way: that one is shown', [/Going to Asana/.test(p.A.under(p.c, p.t[0])), /already/.test(p.A.under(p.c, p.t[0]))], [true, false]);
    q.rows = [tick({ id: 'w7', status: 'failed', asked_at: ago(8), done_at: ago(0), error: 'a smaller step under it is still open' })]; await wait(50);
    check('...and followed: when it fails, the page says so', /could not be updated: a smaller step/.test(p.A.under(p.c, p.t[0])), true); }
  for (const [name, old] of [['someone else\'s older tick', tick({ id: 'w8', done_at: ago(40), asked_at: ago(40) })], ['an Undo of it', tick({ id: 'w9', value: { done: false }, seen: null, done_at: ago(0), asked_at: ago(0) })]]) {
    const q = { refuse: new TypeError('Failed to fetch'), rows: [] }; p = await open(q); press(p, 'data-step:5'); q.rows = [old]; await press(p, 'data-step-yes:5'); await wait(5);
    check('no answer, and only ' + name + ' is there: not taken for this one', [p.t[0].completed, /may have been sent/.test(p.A.under(p.c, p.t[0]))], [false, true]); }
  { p = await open({ refuse: Object.assign(new Error('You\'re offline. Connect to the internet, then try again.'), { reach: true, unsent: true }), rows: [] }); press(p, 'data-step:5'); const n = p.calls.length; await press(p, 'data-step-yes:5'); await wait(5);
    check('pressed with no internet: it says so, never that it may have been sent, and looks for nothing', [/You're offline\. Connect/.test(p.A.under(p.c, p.t[0]).replace(/&#39;/g, '\'')), /may have been sent/.test(p.A.under(p.c, p.t[0])), p.calls.length - n], [true, false, 1]);
    p = await open({ refuse: Object.assign(new Error('x'), { unsent: true }), rows: [] }); press(p, 'data-step:5'); await press(p, 'data-step-yes:5');
    check('not sent for another reason: it did not go through', /did not go through\. Try again/.test(p.A.under(p.c, p.t[0])), true); }
  p = await open({ refuse: Object.assign(new Error('You were signed out. Sign in again.'), { signIn: true }) }); press(p, 'data-step:5'); await press(p, 'data-step-yes:5');
  check('signed out: it says so', /You were signed out\. Sign in again\./.test(p.A.under(p.c, p.t[0])), true);
  p = await open({}, dev({ me: { role: 'owner', preview: 'ops' } })); press(p, 'data-step:5'); press(p, 'data-step-yes:5'); await wait(5);
  check('View as sends nothing', [p.calls.some(c => /rpc/.test(c[0])), /Preview only/.test(p.A.under(p.c, p.t[0]))], [false, true]);

  p = await open({ rows: [tick({})], read: ago(20) }); check('done here since Asana was last read: laid over the schedule, and the page drawn again', [p.t[0].completed, p.drawn.n], [true, 1]);
  p = await open({ rows: [tick({})], read: ago(2) }); check('Asana read since: the schedule is believed', [p.t[0].completed, p.drawn.n], [false, 0]);
  p = await open({ rows: [tick({ id: 'w2', value: { done: false }, seen: null }), tick({ done_at: ago(9), asked_at: ago(9) })] }, dev({ row: { id: 'd1', market: 'NJ', schedule: { tasks: [{ gid: '5', name: 'Pour', completed: true }] } } }));
  check('undone here last: open again, with no Undo of the undo', [p.t[0].completed, /data-step-undo/.test(p.A.under(p.c, p.t[0]))], [false, false]);
  const T = { gid: '5', name: 'Pour', completed: true };
  p = await open({ rows: [tick({})] }); check('Undo stands beside a step done here', /by Ayuen.*data-step-undo="w1"/.test(p.A.under(p.c, T)), true);
  p = await open({ rows: [tick({ done_at: ago(31 * 1440) })] }); check('not after 30 days', /undo/.test(p.A.under(p.c, T)), false);
  p = await open({ rows: [tick({ seen: null })] }); check('not for one that was done in Asana already', /undo/.test(p.A.under(p.c, T)), false);
  p = await open({ rows: [tick({ status: 'failed', error: FX.STEP.SAY.maybe })] }); check('one that may have landed is never said not to have', [/it may have been changed\. Check Asana before you try again\./.test(p.A.under(p.c, p.t[0])), /could not be updated/.test(p.A.under(p.c, p.t[0]))], [true, false]);
  p = await open({ rows: [tick({ status: 'failed', error: 'a smaller step under it is still open' })] }); check('a failure says why', /could not be updated: a smaller step under it is still open\./.test(p.A.under(p.c, p.t[0])), true);
  p = await open({ rows: [tick({ id: 'w2', status: 'failed', value: { done: false }, seen: null, error: 'someone has changed it in Asana since. Change it there' }), tick({ asked_at: ago(9), done_at: ago(9) })] });
  check('an Undo that failed says why, on the finished step', /could not be updated: someone has changed it/.test(p.A.under(p.c, T)), true);
  p = await open({ rows: [tick({ status: 'waiting', asked_at: ago(12), done_at: null })] }); const m = p.calls.length; await wait(50);
  check('after ten minutes it says to check Asana, and no longer asks every few seconds', [/Check Asana/.test(p.A.under(p.c, p.t[0])), p.calls.length], [true, m]);
  { const q = { slow: 20, rows: [tick({ status: 'waiting', asked_at: ago(12), done_at: null })] }; p = await open(q); q.rows = [tick({ asked_at: ago(12), done_at: ago(0) })]; await wait(60);
    check('...but it still looks now and then: done once the PC is back', [p.t[0].completed, /Done in Asana/.test(p.A.said(p.c))], [true, true]); }
  { const q = { down: 2, rows: [] }; p = await open(q); check('the first read fails: no circle yet', p.A.mark(p.c, p.t[0]), ''); await wait(80); check('...it is tried again, and the circles come', /data-step="5"/.test(p.A.mark(p.c, p.t[0])), true); }

  // the step sits among the finished ones, in a shut band: how its Undo goes is said at the top of the card
  const fin = () => dev({ row: { id: 'd1', market: 'NJ', schedule: { tasks: [{ gid: '5', name: 'Pour', completed: true }] } } }), back = tick({ id: 'w2', status: 'waiting', value: { done: false }, asked_at: ago(0), done_at: null });
  const u = { answer: back, rows: [tick({})] }; p = await open(u, fin()); await press(p, 'data-step-undo:w1');
  check('Undo: the top of the card says it is on its way, once', [/Taking the tick off/.test(p.A.said(p.c)), p.A.under(p.c, T)], [true, '']);
  u.rows = [tick({ id: 'w2', status: 'failed', value: { done: false }, error: 'someone has changed it in Asana since. Change it there', asked_at: ago(0), done_at: ago(0) }), tick({})]; await wait(60);
  check('and why, when it fails', /could not be updated: someone has changed it/.test(p.A.said(p.c)), true);
  p = await open({ refuse: 'too late', rows: [tick({})] }, fin()); await press(p, 'data-step-undo:w1');
  check('and when the database refuses', /role="alert"/.test(p.A.said(p.c)), true);

  // a second step asked for while the first one's read is still out
  let let2; const slow = { answer: row, rows: [] }; p = await open(slow, dev({ row: { id: 'd1', market: 'NJ', schedule: { tasks: [{ gid: '5', name: 'Pour', completed: false }, { gid: '6', name: 'Frame', completed: false }] } } }));
  press(p, 'data-step:5'); await press(p, 'data-step-yes:5');
  slow.hold = new Promise(r => { let2 = r; }); slow.rows = [row]; await wait(40);
  slow.answer = tick({ id: 'w9', task_gid: '6', status: 'waiting', seen: null, asked_at: ago(0), done_at: null }); press(p, 'data-step:6'); await press(p, 'data-step-yes:6');
  let2(); await wait(5);
  check('an older read never drops a newer ask', /Going to Asana/.test(p.A.under(p.c, p.t[1])), true);

  const home = { table: 'properties', kind: 'listing', esc, me: { role: 'ops' }, see: { can: () => true }, row: { id: 'p1', market: 'NYC' } }, F = { asana_field: 'Create New Folder in Teams Files', task_gid: '77' };
  p = page({ rows: [tick(F)] }); p.A.wireFolder({ querySelectorAll: () => [] }, home); await wait(5);
  check('the Folder card says what was ticked, with Undo', [/Ticked in Asana: Create New Folder in Teams Files/.test(p.A.folder(home)), /data-step-undo/.test(p.A.folder(home)), /property_id=eq\.p1/.test(p.calls[0][0])], [true, true, true]);
  p = page({ rows: [] }); p.A.wireFolder({ querySelectorAll: () => [] }, home); await wait(5); check('and nothing where nothing was ticked', p.A.folder(home), '');
  console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})().catch(e => { console.log(e.stack); process.exit(1); });
