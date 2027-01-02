/* ============================================================
   New developments changed in Asana from the workspace: a development's Schedule (assets/js/job-page/dev-edit.js) and the New Dev
   board's pipeline lines (assets/js/pipeline-edit.js), on the real pages, with made-up data and a made-up desktop app.

     BASE=http://localhost:8096 node scripts/test-dev-edit.js      SHOTS=<folder> keeps a picture of each form

   What the database allows is scripts/test-dev-asks-db.js; what goes to Asana is scripts/test-dev-asks.js.
   ============================================================ */
'use strict';
const { chromium } = require('playwright');
const BASE = process.env.BASE || 'http://localhost:8080';
let pass = 0; const failures = [];
function check(name, got, want) { const g = JSON.stringify(got), w = JSON.stringify(want); if (g === w) { pass++; return; } failures.push(name + '\n      expected ' + w + '\n      got      ' + g); }
const NOW = Date.now(), iso = n => new Date(NOW + (n || 0)).toISOString(), D = n => new Date(NOW + n * 864e5).toISOString().slice(0, 10);
const ALL = 'on:dates:NJ,dates:FL,step:NJ,step:FL,house:NJ,line:NJ,line:FL,newline:NJ,newline:FL';
const OWNER = { name: 'Matt Bloomfield', initials: 'MB', role: 'owner' };
const person = (role, market) => ({ user_id: 'u1', email: 'x@example.com', name: 'Sample Person', initials: 'SP', role, market, markets: [market], agent_id: null, active: true });
const st = (gid, name, a, b, more) => Object.assign({ gid, name, section: '3. Construction', parentGid: null, startOn: a === null ? null : D(a), dueOn: b === null ? null : D(b), completed: false, milestone: false, deps: [] }, more);
const line = (n, o) => Object.assign({ asana_gid: '9000' + n, name: 'Line ' + n, section: 'Imminent', town: null, state: 'NJ', units: null, window_start: null, window_end: null, est_listing: null, listing_date: null, done: false, touched_at: iso(-864e5), read_at: iso(-36e5), dev_project_id: null, lot: null, gone_at: null }, o);

function world(o) {
  o = o || {};
  return { sync_state: o.off ? [] : [{ kind: 'dev-asks', checked_at: iso(), ok: true, detail: o.on || ALL }], sync_runs: [{ kind: 'asana', started_at: iso(-20 * 6e4), ok: true }], dev_asks: o.asks || [], properties: o.homes || [], dev_pipeline: o.lines || [],
    dev_projects: [Object.assign({ id: 'd1', slug: '12-oak', label: '12 Oak St', market: 'NJ', status: 'active', version: 1, folder_state: 'linked', drive_folder: 'v', asana_project_gid: '1300', archived_at: null, house_listing_id: null, facts: { kind: 'sfh', address: '12 Oak St', town: 'Rumson' }, milestones: {}, asana_map: {}, milestone_hints: [], next_milestone: {}, overview: {}, match: { list: [], dismissed: {} },
      schedule: { tasks: [st('10', 'House', null, null), st('11', 'Framing', 2, 6, { parentGid: '10' }), st('12', 'Roofing', 7, 12, { parentGid: '10', deps: ['11'] }), st('13', 'Windows', 13, 20, { parentGid: '10' }), st('14', 'Final inspection', null, 40, { milestone: true }), st('15', 'Cleanup', null, null), st('16', 'Survey', -50, -40, { completed: true })] } }, o.dev)] };
}
async function open(browser, path, T, o) {
  o = o || {};
  const ctx = await browser.newContext({ viewport: o.phone ? { width: 375, height: 812 } : { width: 1360, height: 900 } }), page = await ctx.newPage(), errs = [], asks = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.addInitScript(v => { localStorage.setItem('gvc.props.session', JSON.stringify({ access_token: 't', refresh_token: 'r', expires_at: Date.now() + 1e8 })); localStorage.setItem('gvc.collapse.all', 'open'); window.__stepPollMs = 80; if (v) sessionStorage.setItem('gvc.viewas', v); }, o.viewAs || '');
  await page.route(u => !u.href.startsWith(BASE), r => r.abort());
  await page.route('**/auth/v1/user', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"id":"u1","email":"x@example.com"}' }));
  await page.route('**/rest/v1/**', r => {
    const u = new URL(r.request().url()), table = u.pathname.split('/').pop().replace(/_seen$/, ''), say = (x, s) => r.fulfill({ status: s || 200, contentType: 'application/json', body: JSON.stringify(x) });
    if (table === 'members') return say([o.member || OWNER]);
    if (table === 'dev_asks' && o.noTable) return say({ message: 'relation "public.dev_asks" does not exist' }, 404);
    if (table === 'ask_dev') {
      const b = JSON.parse(r.request().postData()); asks.push(b);
      if (o.refuse) return say({ code: 'P0001', message: o.refuse }, 400);
      const t = T.dev_projects[0].schedule, s = b.p_gid && t && t.tasks.find(x => x.gid === b.p_gid), l = T.dev_pipeline.find(x => x.asana_gid === b.p_gid);
      const row = { id: 'q' + (T.dev_asks.length + 1), kind: b.p_kind, market: b.p_kind === 'newline' ? b.p_value.state : l ? l.state : T.dev_projects[0].market, dev_project_id: b.p_dev, task_gid: b.p_gid, label: b.p_value.name || (s || l || {}).name || '12 Oak St', value: b.p_value, seen: b.p_seen, status: 'waiting', error: null, result: null, asked_at: new Date().toISOString(), done_at: null, asked_by: 'Matt Bloomfield' };
      T.dev_asks.unshift(row); return o.slow ? setTimeout(() => say(row), o.slow) : say(row);
    }
    let rows = T[table] || [];
    ['id', 'slug', 'kind', 'dev_project_id'].forEach(k => { const v = u.searchParams.get(k); if (v && v.startsWith('eq.')) rows = rows.filter(x => String(x[k]) === v.slice(3)); if (v && v.startsWith('in.')) rows = rows.filter(x => v.slice(4, -1).replace(/"/g, '').split(',').includes(String(x[k]))); });
    return say(rows);
  });
  if (o.drop) await page.route(o.drop, r => r.abort());
  await page.goto(BASE + path);
  const answer = (status, result, error) => Object.assign(T.dev_asks[0], { status, result: result || null, error: error || null, done_at: new Date().toISOString() });
  const text = s => page.$eval(s, e => e.textContent.replace(/\s+/g, ' ').trim()).catch(() => null);
  const see = (s, t) => page.waitForFunction(([a, b]) => [...document.querySelectorAll(a)].some(e => e.textContent.replace(/\s+/g, ' ').includes(b)), [s, t], { timeout: 6000 }).then(() => true, () => false);
  const snap = async (n, s) => { if (process.env.SHOTS) await page.locator(s).first().screenshot({ path: process.env.SHOTS + '/dev-' + n + '.png' }); };
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
  const small = root => page.$$eval(root + ' .inp,' + root + ' button', l => l.filter(e => e.offsetParent && (e.getBoundingClientRect().height < 43.5 || (e.matches('.inp') && parseFloat(getComputedStyle(e).fontSize) < 16))).map(e => e.id || e.textContent));
  const alone = s => page.evaluate(q => { const a = document.activeElement; return !!a && a.matches(q); }, s);
  return { page, ctx, errs, asks, answer, text, see, snap, fits, small, alone };
}
const JOB = '/workspace/job/?dev=12-oak', ND = '/workspace/new-dev/';
const jobReady = async t => { await t.page.waitForSelector('#schedCard'); await t.page.waitForTimeout(500); };
const openAll = async p => { for (let i = 0; i < 6; i++) { const b = await p.$('#schedCard .g-tog[aria-expanded="false"]:not([data-phase="__finished"])'); if (!b) return; await b.click(); } };
const dateBtns = p => p.$$eval('#schedCard [data-date]', l => l.map(b => b.dataset.date));

(async () => {
  const browser = await chromium.launch();
  try {
    /* ---------- a step's dates ---------- */
    let T = world(), t = await open(browser, JOB, T), p = t.page;
    await jobReady(t); await openAll(p);
    check('dates: every open step has its date to press, a phase and a finished step do not', [(await dateBtns(p)).sort(), t.errs], [['11', '12', '13', '14', '15'], []]);
    await t.snap('schedule', '#schedCard');
    await p.click('[data-date="11"]');
    check('dates: it opens in place, filled in, the start first', [await p.inputValue('#dvStart'), await p.inputValue('#dvDue'), await t.alone('#dvStart')], [D(2), D(6), true]);
    check('dates: it says who may hear of it, and about later steps, before the press', (await t.text('.dv-form .soft')).includes('may get a notice. Later steps usually stay'), true);
    await t.snap('dates', '#schedCard');
    await p.click('[data-dv-no]'); check('dates: Cancel sends nothing and goes back to the date', [t.asks.length, await t.alone('[data-date="11"]')], [0, true]);
    await p.click('[data-date="11"]'); await p.fill('#dvDue', D(1)); await p.click('#dvSave');
    check('dates: a due before its start is refused here', [await t.see('.dv-form [role="alert"]', 'The start is after the due date.'), t.asks.length], [true, 0]);
    await p.fill('#dvDue', D(9)); await p.evaluate(() => GVC_JP.redraw()); await p.waitForTimeout(150);
    check('dates: what is half typed stays through a redraw', await p.inputValue('#dvDue'), D(9));
    await p.click('#dvSave'); await t.see('#schedCard .st-line', 'Going to Asana');
    check('dates: one ask, with what the page had seen', t.asks, [{ p_kind: 'dates', p_dev: 'd1', p_gid: '11', p_value: { start: D(2), due: D(9) }, p_seen: { start: D(2), due: D(6) } }]);
    check('dates: not called saved, and not pressed twice', [await t.text('.st-said'), await p.$eval('[data-date="11"]', b => b.disabled)], [null, true]);
    t.answer('done', { start: D(2), due: D(9), moved: [{ gid: '13', name: 'Windows', start: D(15), due: D(22) }], overlap: [{ gid: '12', name: 'Roofing' }] });
    check('dates: saved only once Asana has it', await t.see('.st-said', 'Saved in Asana: Framing'), true);
    check('dates: what moved and what overlaps, each a way to that step', [/Asana also moved: ?Windows/.test(await t.text('.st-said')), /Framing now overlaps: ?Roofing/.test(await t.text('.st-said')), await p.$$eval('.st-said [data-date-go]', l => l.map(b => b.dataset.dateGo))], [true, true, ['13', '12']]);
    await t.snap('saved', '#schedCard');
    await p.click('[data-date-go="13"]'); check('dates: the moved step opens with Asana\'s new dates', [await p.inputValue('#dvStart'), await p.inputValue('#dvDue')], [D(15), D(22)]);
    await p.fill('#dvDue', D(25)); await p.click('#dvSave'); await t.see('#schedCard .st-line', 'Going to Asana');
    t.answer('failed', { start: D(16), due: D(23) }, 'Asana has something newer. Nothing was changed');
    check('dates: someone else changed it: Asana\'s dates are said, what was typed stays', [await t.see('.dv-form [role="alert"]', 'Not saved: Asana has something newer'), await p.inputValue('#dvDue').catch(() => null)], [true, D(25)]);
    await p.click('#dvSave'); await t.see('#schedCard .st-line', 'Going to Asana');
    check('dates: Save again goes by Asana\'s newer dates', t.asks[2] && t.asks[2].p_seen, { start: D(16), due: D(23) });
    t.answer('failed', null, 'raw words from somewhere'); check('dates: only a sentence of ours is shown', await t.see('#schedCard .st-bad', 'Asana did not answer, so it may have been changed. Check Asana.'), true);
    await p.click('[data-date="14"]'); check('dates: a milestone has no start', [!!(await p.$('#dvStart')), !!(await p.$('#dvDue'))], [false, true]);
    check('dates: no page error', t.errs, []); await t.ctx.close();

    /* a year typed from habit: asked about once, for that step alone, and only for a date that was changed */
    const ASKS = '.dv-form [role="alert"]', YEAR = 'Is the year right? Due: ';
    T = world(); t = await open(browser, JOB, T); p = t.page; await jobReady(t); await openAll(p);
    await p.click('[data-date="11"]'); await p.fill('#dvDue', D(700)); await p.dblclick('#dvSave');
    check('year: a far due date is asked about, and a double click is not a yes', [await t.see(ASKS, YEAR), (await t.text(ASKS)).includes('Start:'), (await t.text(ASKS)).endsWith('If it is, press Save again.'), t.asks.length], [true, false, true, 0]); await t.snap('year', '#schedCard');
    await p.waitForTimeout(1200); await p.click('[data-dv-no]'); await p.click('[data-date="11"]'); await p.fill('#dvDue', D(700)); await p.click('#dvSave');
    check('year: cancelled, and the same day typed again, is asked about again', [await t.see(ASKS, YEAR), t.asks.length], [true, 0]);
    await p.waitForTimeout(1200); await p.fill('#dvDue', D(9)); await p.fill('#dvDue', D(700)); await p.click('#dvSave'); check('year: so is a day changed and put back', [await t.see(ASKS, YEAR), t.asks.length], [true, 0]);
    await p.evaluate(() => GVC_JP.reload()); await p.waitForTimeout(1200); await p.click('#dvSave'); await t.see('#schedCard .st-line', 'Going to Asana'); check('year: the page read again meanwhile: one press is still the yes', t.asks.map(a => [a.p_gid, a.p_value.due]), [['11', D(700)]]); await t.ctx.close();
    T = world(); t = await open(browser, JOB, T); p = t.page; await jobReady(t); await openAll(p); await p.click('[data-date="11"]'); await p.fill('#dvDue', D(700)); await p.click('#dvSave'); await t.see(ASKS, YEAR);
    await p.click('[data-date="12"]'); check('year: another step opened: the question isn\'t left behind without its button', await p.$$eval('#schedCard [role="alert"]', l => l.length), 0);
    await p.fill('#dvDue', D(700)); await p.waitForTimeout(1200); await p.click('#dvSave');
    check('year: another step with the same day is asked about itself', [await t.see(ASKS, YEAR), t.asks.length], [true, 0]);
    await p.fill('#dvDue', D(701)); check('year: the question goes as the day is changed', await p.$(ASKS), null);
    await p.waitForTimeout(1200); await p.click('#dvSave'); check('year: another far day is asked about afresh', [await t.see(ASKS, YEAR), t.asks.length], [true, 0]);
    await p.waitForTimeout(1200); await p.click('#dvSave'); await t.see('#schedCard .st-line', 'Going to Asana');
    check('year: pressed again, it goes, once, as it was typed', [t.asks.length, t.asks[0].p_gid, t.asks[0].p_value.due], [1, '12', D(701)]); check('year: no page error', t.errs, []); await t.ctx.close();
    T = world(); t = await open(browser, JOB, T); p = t.page; await jobReady(t); await openAll(p);
    await p.click('#dvAdd'); await p.fill('#dvName', 'Survey'); await p.selectOption('#dvPlace', 'p:10'); await p.fill('#dvDue', D(-300)); await p.click('#dvAddGo');
    check('year: a step to add too, a day long gone', [await t.see('#dvAddForm [role="alert"]', YEAR), (await t.text('#dvAddForm [role="alert"]')).endsWith('press Add it again.'), t.asks.length], [true, true, 0]);
    for (const [n, f] of [['its name', () => p.fill('#dvName', 'Survey 2')], ['what it goes under', () => p.selectOption('#dvPlace', { index: 0 }).then(() => p.selectOption('#dvPlace', 'p:10'))]]) { await p.waitForTimeout(1200); await f(); check('year: ' + n + ' changed takes the question away', await p.$('#dvAddForm [role="alert"]'), null); await p.click('#dvAddGo'); check('year: and its yes: asked again, nothing sent', [await t.see('#dvAddForm [role="alert"]', YEAR), t.asks.length], [true, 0]); }
    await p.waitForTimeout(1200); await p.click('#dvAddGo'); await t.see('#schedCard .st-line', 'Going to Asana'); check('year: and it goes', t.asks.map(a => [a.p_kind, a.p_value.due]), [['step', D(-300)]]); await t.ctx.close();

    /* two at once, and what somebody else changed (the page review's cases) */
    T = world(); t = await open(browser, JOB, T); p = t.page; await jobReady(t); await openAll(p);
    await p.click('[data-date="12"]'); await p.click('[data-date="11"]'); await p.fill('#dvDue', D(9)); await p.click('#dvSave'); await t.see('#schedCard .st-line', 'Going to Asana');
    await p.click('[data-date="13"]'); await p.fill('#dvDue', D(27)); await p.focus('#dvDue');
    t.answer('done', { start: D(2), due: D(9), moved: [{ gid: '12', name: 'Roofing', start: D(10), due: D(15) }], overlap: [] }); await t.see('.st-said', 'Saved in Asana: Framing');
    check('two: an answer never takes the focus from another form, nor what is typed there', [await p.inputValue('#dvDue'), await t.alone('#dvDue')], [D(27), true]);
    await p.click('[data-date-go="12"]'); check('two: a step only looked at before opens with its new dates', [await p.inputValue('#dvStart'), await p.inputValue('#dvDue')], [D(10), D(15)]);
    await p.fill('#dvDue', D(18)); await p.click('#dvSave'); await t.see('#schedCard .st-line', 'Going to Asana');
    t.answer('failed', { start: D(11), due: D(16) }, 'Asana has something newer. Nothing was changed'); await t.see('.dv-form [role="alert"]', 'Not saved: Asana has something newer');
    check('two: only what was typed stays typed: the start is somebody else\'s newer one', [await p.inputValue('#dvStart'), await p.inputValue('#dvDue')], [D(11), D(18)]);
    await p.click('#dvSave'); await t.see('#schedCard .st-line', 'Going to Asana'); check('two: Save again never puts their start back', [t.asks[2].p_value, t.asks[2].p_seen], [{ start: D(11), due: D(18) }, { start: D(11), due: D(16) }]);
    await p.click('#dvAdd'); await p.fill('#dvName', 'Half typed'); t.answer('failed', { start: D(12), due: D(17) }, 'Asana has something newer. Nothing was changed');
    await p.evaluate(() => GVC_JP.reload()); await p.waitForTimeout(900); check('two: the page read again: what is half typed is still there', [await p.inputValue('#dvName').catch(() => null), t.errs], ['Half typed', []]); await t.ctx.close();
    // the focus is somewhere with no box of its own: an answer leaves it there. A form only looked at follows a step Asana moved
    t = await open(browser, JOB, world()); p = t.page; await jobReady(t); await openAll(p);
    await p.click('[data-date="11"]'); await p.fill('#dvDue', D(9)); await p.click('#dvSave'); await t.see('#schedCard .st-line', 'Going to Asana'); await p.click('[data-date="13"]'); await p.focus('[data-date="12"]');
    t.answer('done', { start: D(2), due: D(9), moved: [{ gid: '13', name: 'x', start: null, due: D(30) }], overlap: [] }); await t.see('.st-said', 'Saved in Asana: Framing'); await p.waitForTimeout(300);
    check('focus: an answer leaves another step\'s button focused; the untouched form has the moved date', [await t.alone('[data-date="12"]'), await p.inputValue('#dvDue')], [true, D(30)]); await t.ctx.close();
    /* the third review's cases, on the live pages (2026-12-31) */
    // the switch was fresh when the page read it: a page left open keeps its controls, what is typed, and says what became of a save
    { const N = world(); N.sync_state[0].checked_at = new Date(Date.now() - 15 * 6e4 + 7000).toISOString(); t = await open(browser, JOB, N); p = t.page; await jobReady(t); await openAll(p);
      await p.click('[data-date="11"]'); await p.fill('#dvDue', D(9)); await p.waitForTimeout(7500); await p.evaluate(() => GVC_JP.redraw()); await p.waitForTimeout(200);
      check('left open past the switch\'s 15 minutes: the form, what is typed and the other dates stay', [await p.inputValue('#dvDue').catch(() => null), (await dateBtns(p)).length, await p.isVisible('#dvAdd')], [D(9), 5, true]);
      await p.click('#dvSave'); check('...a save still says where it is', await t.see('#schedCard .st-line', 'Going to Asana'), true);
      t.answer('failed', null, 'raw words'); check('...and that it failed', await t.see('#schedCard .st-bad', 'Asana did not answer'), true); await t.ctx.close(); }
    // an answer comes while the focus is on a link, a Cancel, or the question about marking a step done
    { const N = world(); N.sync_state.push({ kind: 'step-write', ok: true, detail: 'on:NJ', checked_at: iso() }); N.dev_projects[0].schedule.tasks[2].link = 'https://app.asana.com/0/0/12';
      t = await open(browser, JOB, N); p = t.page; await jobReady(t); await openAll(p); const LINK = '#schedCard a[href="https://app.asana.com/0/0/12"]';
      const save = async v => { await p.click('[data-date="11"]'); await p.fill('#dvDue', D(v)); await p.click('#dvSave'); await t.see('#schedCard .st-line', 'Going to Asana'); }, done = async v => { t.answer('done', { start: D(2), due: D(v), moved: [], overlap: [] }); await t.see('.st-said', 'Saved in Asana: Framing'); await p.waitForTimeout(300); };
      await save(5); await p.focus(LINK); await done(5); check('focus: an answer leaves a step\'s link focused', await t.alone(LINK), true);
      await save(4); await p.click('[data-date="13"]'); await p.focus('[data-dv-no]'); await done(4); check('focus: ...and a form\'s Cancel', await t.alone('[data-dv-no]'), true); await p.click('[data-dv-no]');
      await save(3); await p.click('[data-step="13"]'); const asks = await t.alone('.st-line[role="group"]'); await done(3); check('focus: ...and the question about marking a step done', [asks, await t.alone('.st-line[role="group"]'), t.errs], [true, true, []]); await t.ctx.close(); }
    // two answers: a warning about another step is never lost to the next one, and goes once it is put right
    t = await open(browser, JOB, world()); p = t.page; await jobReady(t); await openAll(p);
    await p.click('[data-date="11"]'); await p.fill('#dvDue', D(9)); await p.click('#dvSave'); await t.see('#schedCard .st-line', 'Going to Asana');
    t.answer('done', { start: D(2), due: D(9), moved: [{ gid: '13', name: 'Windows', start: D(15), due: D(22) }], overlap: [{ gid: '12', name: 'Roofing' }] }); await t.see('.st-said', 'Saved in Asana: Framing');
    await p.click('[data-date="14"]'); await p.fill('#dvDue', D(45)); await p.click('#dvSave'); await t.see('#schedCard .st-line', 'Going to Asana'); t.answer('done', { start: null, due: D(45), moved: [], overlap: [] }); await t.see('.st-said', 'Saved in Asana: Final inspection');
    check('two answers: the newest first, the overlap still said under it', await p.$$eval('#schedCard .st-said', l => l.map(e => [/Final inspection|Framing/.exec(e.textContent)[0], e.textContent.includes('now overlaps')])), [['Final inspection', false], ['Framing', true]]);
    await p.click('[data-date-go="12"]'); check('two answers: opening the step it names keeps the rest of the list', await p.$$eval('.st-said [data-date-go]', l => l.map(b => b.dataset.dateGo)), ['13', '12']);
    await p.fill('#dvStart', D(9)); await p.fill('#dvDue', D(14)); await p.click('#dvSave'); await t.see('#schedCard .st-line', 'Going to Asana'); t.answer('done', { start: D(9), due: D(14), moved: [], overlap: [] }); await t.see('.st-said', 'Saved in Asana: Roofing');
    check('two answers: put right, it is not said any more', [(await p.$$eval('#schedCard .st-said', l => l.map(e => e.textContent).join(' '))).includes('now overlaps'), t.errs], [false, []]); await t.ctx.close();
    // the same step changed again keeps what is still true; the page opened again does too; a step deleted in Asana is not named any more
    T = world(); t = await open(browser, JOB, T); p = t.page; await jobReady(t); await openAll(p); const toldNow = () => p.$$eval('#schedCard .st-said', l => l.map(e => e.textContent).join(' | '));
    const saved = async (g, v, res) => { await p.click('[data-date="' + g + '"]'); if (v.start) await p.fill('#dvStart', v.start); if (v.due) await p.fill('#dvDue', v.due); await p.click('#dvSave'); await t.see('#schedCard .st-line', 'Going to Asana'); t.answer('done', Object.assign({ moved: [], overlap: [] }, res)); await p.waitForFunction(() => !document.querySelector('#schedCard .st-line')); };
    await saved('11', { due: D(9) }, { start: D(2), due: D(9), moved: [{ gid: '13', name: 'Windows', start: D(15), due: D(22) }], overlap: [{ gid: '12', name: 'Roofing' }] });
    await saved('11', { start: D(3) }, { start: D(3), due: D(9) }); const again = await toldNow();
    check('same step again: the step that moved and the overlap are still said, once', [(again.match(/Asana also moved/g) || []).length, (again.match(/now overlaps/g) || []).length, again.includes(D(3).slice(8).replace(/^0/, ''))], [1, 1, true]);
    await p.reload(); await jobReady(t); check('opened again: the overlap is still said', (await toldNow()).includes('now overlaps'), true);
    T.dev_projects[0].schedule.tasks = T.dev_projects[0].schedule.tasks.filter(x => x.gid !== '12'); await p.evaluate(() => GVC_JP.reload()); await p.waitForTimeout(900); check('a step deleted since is not named any more', [(await toldNow()).includes('Roofing'), t.errs], [false, []]); await t.ctx.close();
    // an overlap made, then put right, then the page read or opened again: never the first save's dates as what was saved
    for (const who of ['Matt Bloomfield', 'Someone Else']) { T = world(); t = await open(browser, JOB, T); p = t.page; await jobReady(t); await openAll(p);
      await saved('11', { due: D(9) }, { start: D(2), due: D(9), overlap: [{ gid: '12', name: 'Roofing' }] }); await saved('11', { due: D(5) }, { start: D(2), due: D(5) }); T.dev_asks[0].asked_by = who;
      const wrong = async () => { const s = await toldNow(); return [s.includes('now overlaps'), new RegExp('Saved in Asana: Framing.* to [A-Z][a-z]+ ' + Number(D(9).slice(8)) + '\\b').test(s)]; };
      const said = [await wrong()]; await p.evaluate(() => GVC_JP.reload()); await p.waitForTimeout(900); said.push(await wrong()); await p.reload(); await jobReady(t); await openAll(p); said.push(await wrong());
      check('put right (' + who + '), then read and opened again: no old dates, no old warning', [said, (await t.text('#schedCard [data-date="11"]')).includes(String(Number(D(5).slice(8)))), t.errs], [[[false, false], [false, false], [false, false]], true, []]); await t.ctx.close(); }
    // moved in Asana itself since: the warning stands, under the dates it has now
    T = world(); t = await open(browser, JOB, T); p = t.page; await jobReady(t); await openAll(p); await saved('11', { due: D(9) }, { start: D(2), due: D(9), overlap: [{ gid: '12', name: 'Roofing' }] });
    T.sync_runs = [{ kind: 'asana', ok: true, started_at: iso(6e4) }]; T.dev_projects[0].schedule.tasks.find(x => x.gid === '11').dueOn = D(10); await p.evaluate(() => GVC_JP.reload()); await p.waitForTimeout(900);
    const since = await toldNow(); check('moved in Asana since: not called saved, and the overlap is still said', [since.includes('Saved in Asana'), since.includes('now overlaps'), t.errs], [false, true, []]); await t.ctx.close();
    // saved, changed again with no answer heard, and a teammate's date by then: the page has theirs, never the first save's, now and opened again
    T = world(); t = await open(browser, JOB, T); p = t.page; await jobReady(t); await openAll(p); await saved('11', { due: D(9) }, { start: D(2), due: D(9) });
    await p.click('[data-date="11"]'); await p.fill('#dvDue', D(10)); await p.click('#dvSave'); await t.see('#schedCard .st-line', 'Going to Asana'); t.answer('failed', { start: D(2), due: D(12) }, 'Asana did not answer. Check Asana');
    const theirs = async () => [await t.see('#schedCard .st-bad', 'it may have been changed'), (await t.text('#schedCard [data-date="11"]')).includes(String(Number(D(12).slice(8))))], first = await theirs(), card = await p.$$eval('#ovCard .ln', l => l.map(x => x.textContent).filter(x => /Framing/.test(x))); await p.reload(); await jobReady(t);
    check('no answer, and a third date in Asana: the schedule and the steps card have Asana\'s, now and opened again', [first, card.length, card.every(x => x.includes(String(Number(D(12).slice(8))))), await theirs(), t.errs], [[true, true], 1, true, [true, true], []]); await t.ctx.close();
    // the app switched off after the press, and the page read again: what became of the save is said, and what is typed elsewhere stays
    T = world(); t = await open(browser, JOB, T); p = t.page; await jobReady(t); await openAll(p); await p.click('[data-date="11"]'); await p.fill('#dvDue', D(9)); await p.click('#dvSave'); await t.see('#schedCard .st-line', 'Going to Asana');
    await p.click('[data-date="13"]'); await p.fill('#dvDue', D(27)); T.sync_state = []; await p.evaluate(() => GVC_JP.reload()); await p.waitForTimeout(900);
    check('switched off: still says it is on its way, and the open form stays', [await t.see('#schedCard .st-line', 'Going to Asana'), await p.inputValue('#dvDue').catch(() => null)], [true, D(27)]);
    t.answer('failed', null, 'raw words'); check('switched off: a failed save is said', await t.see('#schedCard .st-bad', 'Asana did not answer'), true); await p.reload(); await jobReady(t);
    check('switched off, opened again: it is still said, with nothing to press', [await t.see('#schedCard .st-bad', 'Asana did not answer'), (await dateBtns(p)).length, await p.isVisible('#dvAdd'), t.errs], [true, 0, false, []]); await t.ctx.close();
    // the step was finished, or deleted, before the ask was worked: its row is folded away or gone, so the top of the card says it
    for (const how of ['finished', 'deleted', 'split into smaller steps']) { T = world(); t = await open(browser, JOB, T); p = t.page; await jobReady(t); await openAll(p); await p.click('[data-date="11"]'); await p.fill('#dvDue', D(9)); await p.click('#dvSave'); await t.see('#schedCard .st-line', 'Going to Asana');
      const l = T.dev_projects[0].schedule; if (how === 'finished') l.tasks[1].completed = true; else if (/^split/.test(how)) l.tasks.push(Object.assign({}, l.tasks[1], { gid: '111', name: 'East wall', parentGid: '11', deps: [] })); else l.tasks = l.tasks.filter(x => x.gid !== '11'); t.answer('failed', null, 'raw words'); await p.reload(); await jobReady(t);
      check('a step ' + how + ' meanwhile: its failed save is said by name', [await t.see('#schedCard .st-bad', 'Framing. Asana did not answer'), t.errs], [true, []]); await t.ctx.close(); }
    // a phone starts with the card folded, and a phase may be folded too: the heading says it, and the step is in sight once the card is open
    T = world(); T.dev_asks = [{ id: 'q1', kind: 'dates', market: 'NJ', dev_project_id: 'd1', task_gid: '13', label: 'Windows', value: { start: D(13), due: D(21) }, seen: { start: D(13), due: D(20) }, status: 'failed', error: 'raw words', result: null, asked_at: iso(-3 * 864e5), done_at: iso(-6e4), asked_by: 'Matt Bloomfield' }];
    t = await open(browser, JOB, T, { phone: true }); p = t.page; const asked = p.waitForRequest(r => /dev_asks\?dev_project_id/.test(r.url())); await p.evaluate(() => localStorage.removeItem('gvc.collapse.all')); await p.addInitScript(() => localStorage.removeItem('gvc.collapse.all')); await p.reload(); const q = new URL((await asked).url()); await jobReady(t);
    check('phone, folded: the heading says there is a change to check', [await p.$eval('#schedCard', e => e.classList.contains('cz-shut')), await t.see('#schedCard .card-n', 'A change to check.'), await t.fits()], [true, true, true]); await t.snap('phone-not-saved', '#schedCard');
    await p.click('#schedCard .cz-btn'); check('phone, opened: the step and why are in sight', [await p.isVisible('#schedCard .st-bad'), t.errs], [true, []]);
    check('one that waited for days while the app was off is read too', /done_at\.gte\..*status\.in\.\(waiting,working\)/.test(q.searchParams.get('or') || ''), true); await t.ctx.close();
    // a Mark done that failed is said on the folded card too, after the page is opened again (M4); one from two days ago, or one put right since, is not
    for (const [what, rows, want] of [['failed an hour ago', [['failed', 1]], true], ['failed two days ago', [['failed', 48]], false], ['failed, then done', [['done', 0.5], ['failed', 1]], false]]) {
      T = world(); T.sync_state.push({ kind: 'step-write', ok: true, detail: 'on:NJ', checked_at: iso() });
      T.asana_writes = rows.map(([status, h], i) => ({ id: 'w' + i, dev_project_id: 'd1', task_gid: '13', asana_field: 'Windows', value: { done: true }, status, error: status === 'failed' ? 'the step is not in this project any more' : null, asked_by: 'Matt Bloomfield', asked_at: iso(-h * 36e5), done_at: iso(-h * 36e5) }));
      t = await open(browser, JOB, T, { phone: true }); p = t.page; await p.evaluate(() => localStorage.removeItem('gvc.collapse.all')); await p.addInitScript(() => localStorage.removeItem('gvc.collapse.all')); await p.reload(); await jobReady(t); await p.waitForTimeout(400);
      check('phone, folded, a Mark done that ' + what + ': the heading ' + (want ? 'says' : 'does not say') + ' there is a change to check', [await p.$eval('#schedCard', e => e.classList.contains('cz-shut')), ((await t.text('#schedCard .card-n')) || '').split('A change to check.').length - 1, t.errs], [true, want ? 1 : 0, []]); await t.ctx.close();
    }
    // the completion date in Facts is the open certificate of occupancy's own day: a new date for that step moves it at once (M5)
    { const co = () => { const w = world(), d = w.dev_projects[0]; d.schedule.tasks[4].name = 'Certificate of Occupancy'; d.overview = { asanaOpen: { tco: D(40) } }; return w; }, shown = x => x.page.$$eval('#devCard .fx-l, #devCard li, #devCard div', l => l.map(e => e.textContent.replace(/\s+/g, ' ')).join(' ')), words = s => new Date(s + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
      T = co(); t = await open(browser, JOB, T); p = t.page; await jobReady(t); await openAll(p); check('completion: the certificate of occupancy\'s day', (await shown(t)).includes(words(D(40))), true);
      await p.click('[data-date="14"]'); await p.fill('#dvDue', D(55)); await p.click('#dvSave'); await t.see('#schedCard .st-line', 'Going to Asana'); t.answer('done', { start: null, due: D(55), moved: [], overlap: [] }); await t.see('#schedCard .st-said', 'Saved in Asana');
      check('completion: it moves with that step as soon as Asana has it', [(await shown(t)).includes(words(D(55))), (await shown(t)).includes(words(D(40))), t.errs], [true, false, []]); await t.ctx.close();
      T = co(); T.dev_projects[0].facts.completion = 'Q4 2027'; t = await open(browser, JOB, T); p = t.page; await jobReady(t); await openAll(p); await p.click('[data-date="14"]'); await p.fill('#dvDue', D(55)); await p.click('#dvSave'); await t.see('#schedCard .st-line', 'Going to Asana'); t.answer('done', { start: null, due: D(55), moved: [], overlap: [] }); await t.see('#schedCard .st-said', 'Saved in Asana');
      check('completion: one a person typed stays', [(await shown(t)).includes('Q4 2027'), (await shown(t)).includes(words(D(55)))], [true, false]); await t.ctx.close(); }
    // refused outright while the page was read again: said, in the heading too, with what was typed; the dates on the page are the ones just read
    T = world(); t = await open(browser, JOB, T); p = t.page; await jobReady(t); await openAll(p); await p.route('**/rpc/ask_dev', async x => { await new Promise(y => setTimeout(y, 1200)); return x.fulfill({ status: 400, contentType: 'application/json', body: '{"code":"P0001","message":"too many"}' }); });
    await p.click('[data-date="11"]'); await p.fill('#dvDue', D(9)); await p.click('#dvSave'); T.dev_projects = JSON.parse(JSON.stringify(T.dev_projects)); T.dev_projects[0].schedule.tasks.find(x => x.gid === '13').dueOn = D(29); await p.evaluate(() => GVC_JP.reload()); await p.waitForTimeout(1900);
    check('refused while the page was read again: said, what is typed stays, and the newest dates show', [await p.$$eval('#schedCard .st-bad', l => l.length), (await t.text('#schedCard .card-n')).includes('A change to check'), await p.inputValue('#dvDue').catch(() => null), await p.isDisabled('#dvSave').catch(() => null), (await t.text('#schedCard [data-date="13"]')).includes(String(Number(D(29).slice(8)))), t.errs], [1, true, D(9), false, true, []]); await t.ctx.close();
    // a page left open past the ten minutes still says what became of the save
    T = world(); T.dev_asks = [{ id: 'q1', kind: 'dates', market: 'NJ', dev_project_id: 'd1', task_gid: '11', label: 'Framing', value: { start: D(2), due: D(9) }, seen: { start: D(2), due: D(6) }, status: 'waiting', error: null, result: null, asked_at: iso(-20 * 6e4), done_at: null, asked_by: 'Matt Bloomfield' }];
    t = await open(browser, JOB, T); p = t.page; await jobReady(t); await openAll(p); const longer = await t.see('#schedCard .st-line', 'taking longer'); await p.click('[data-date="13"]'); await p.fill('#dvDue', D(27)); t.answer('failed', null, 'it waited too long. Nothing was changed. Try again');
    check('past ten minutes: a failure is still said when it comes, and the open form stays', [longer, await t.see('#schedCard .st-bad', 'waited too long'), await p.inputValue('#dvDue').catch(() => null), t.errs], [true, true, D(27), []]); await t.ctx.close();
    // two steps asked for, the first one failed after the second went in: both are said
    { const A = (id, label, min, o) => Object.assign({ id, kind: 'step', market: 'NJ', dev_project_id: 'd1', task_gid: null, label, value: { name: label, parentGid: '10' }, seen: null, error: null, result: null, asked_at: iso(-min * 6e4), done_at: iso(-min * 3e4), asked_by: 'Matt Bloomfield' }, o);
      const bad = { status: 'failed', error: 'it waited too long. Nothing was changed. Try again' };
      T = world({ asks: [A('q3', 'Order tile', 2, { status: 'done', result: { gid: '77' } }), A('q2', 'Order doors', 15, bad)] }); t = await open(browser, JOB, T); await jobReady(t); await openAll(t.page);
      check('an added step that failed is still said after a newer one went in', [await t.see('#schedCard .st-bad', 'Order doors. '), (await t.text('#schedCard .card-n')).includes('A change to check'), t.errs], [true, true, []]); await t.ctx.close();
      T = world({ asks: [A('q3', 'Order doors', 2, { status: 'done', result: { gid: '77' } }), A('q2', 'Order doors', 15, bad)] }); t = await open(browser, JOB, T); await jobReady(t); await openAll(t.page); await t.page.waitForTimeout(400);
      check('...but not once that one was asked for again and went in', await t.page.$$eval('#schedCard .st-bad', l => l.length), 0); await t.ctx.close(); }
    // refused, and by then the step is finished: said by name at the top
    T = world(); t = await open(browser, JOB, T, { refuse: 'too many' }); p = t.page; await jobReady(t); await openAll(p); await p.click('[data-date="11"]'); await p.fill('#dvDue', D(9)); await p.click('#dvSave'); await t.see('#schedCard .st-bad', '');
    T.dev_projects = JSON.parse(JSON.stringify(T.dev_projects)); T.dev_projects[0].schedule.tasks.find(x => x.gid === '11').completed = true; await p.evaluate(() => GVC_JP.reload()); await p.waitForTimeout(900);
    check('refused, then the step is finished: said by name', [(await t.text('#schedCard .st-bad') || '').startsWith('Framing. '), (await t.text('#schedCard .card-n')).includes('A change to check'), t.errs], [true, true, []]); await t.ctx.close();
    // the asks can't be read for a moment: they are read as soon as they can be, and typing or Enter in an open form meanwhile loses nothing
    T = world(); t = await open(browser, JOB, T, { slow: 700 }); p = t.page; await jobReady(t); await openAll(p); await p.click('[data-date="11"]'); await p.fill('#dvDue', D(9)); await p.click('#dvSave'); await p.click('[data-date="13"]'); await p.fill('#dvDue', D(27));
    let off = false; await p.route('**/rest/v1/dev_asks*', x => off ? x.abort() : x.fallback()); await p.evaluate(() => GVC_JP.reload()); await p.waitForTimeout(350); off = true; await p.waitForTimeout(700); const at = p.url();
    if (await p.$('#dvDue')) { await p.fill('#dvDue', D(28)); await p.press('#dvDue', 'Enter'); } const sent = t.asks.length; await p.waitForTimeout(400); off = false; await p.waitForTimeout(900);
    check('unreadable for a moment: the form comes back with what was typed, on the same page, nothing sent', [[D(27), D(28)].includes(await p.inputValue('#dvDue').catch(() => null)), p.url() === at, sent, await t.see('#schedCard .st-line', 'Going to Asana'), t.errs], [true, true, 1, true, []]); await t.ctx.close();
    // the budget sheet: a save that fails after the page was drawn again says so
    t = await open(browser, JOB, world()); p = t.page; await jobReady(t); await p.route('**/rest/v1/dev_budgets*', async x => { if (x.request().method() !== 'POST') return x.fallback(); await new Promise(y => setTimeout(y, 900)); return x.fulfill({ status: 500, contentType: 'application/json', body: '{"message":"no luck"}' }); });
    await p.fill('#budgetSheet', '1_otherSheetId9876543210xyz'); await p.click('#budgetLink [type="submit"]'); await p.evaluate(() => GVC_JP.redraw()); await p.waitForTimeout(200);
    check('budget: drawn again while saving, it still says so and can\'t be pressed twice', [(await t.text('#budgetMsg')), await p.isDisabled('#budgetLink [type="submit"]')], ['Saving…', true]); await p.waitForTimeout(1300);
    check('budget: ...and that it failed, with the link kept', [/\S/.test((await t.text('#budgetMsg')) || '') && (await t.text('#budgetMsg')) !== 'Saving…', await p.isDisabled('#budgetLink [type="submit"]'), await p.inputValue('#budgetSheet')], [true, false, '1_otherSheetId9876543210xyz']);
    // two controls that share a name: the focus goes back to the same one of them
    check('focus: the second of two that share a name', await p.evaluate(() => { const c = document.createElement('div'), h = '<button data-twin>a</button><button data-twin>b</button>'; c.className = 'card'; c.id = 'twinCard'; c.innerHTML = h; document.body.appendChild(c); c.lastChild.focus(); const n = GVC_JP.held.of(document.activeElement); c.innerHTML = h; GVC_JP.held.back(n); const s = document.activeElement.textContent; c.remove(); return s; }), 'b'); await t.ctx.close();
    // every other box on a development's page: what is half typed stays when the page is drawn again, and read again
    t = await open(browser, JOB, world()); p = t.page; await jobReady(t);
    const BOXES = [['[data-edit="architect"]', '#dfIn', 'Half a name'], ['#dfLink', '#dfUrl', 'https://app.asana.com/half'], ['#msList [data-tick]', '#msDate', D(-9)], ['', '#noteText', 'Half a note'], ['', '#budgetSheet', 'half a link']], kept = [];
    for (const [opener, box, v] of BOXES) {
      if (opener === '#dfLink') await p.click('#dfCancel');   // one box at a time in the facts: what is typed in the first would stop the second
      const put = await p.evaluate(([o, s, x]) => { if (o) { const b = document.querySelector(o); if (!b) return 'no opener'; b.click(); } const i = document.querySelector(s); if (!i) return 'no box'; i.value = x; i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); return 'in'; }, [opener, box, v]);
      const now = () => p.$eval(box, i => i.value).catch(() => null); await p.evaluate(() => GVC_JP.redraw()); await p.waitForTimeout(150); const drawn = await now(); await p.evaluate(() => GVC_JP.reload()); await p.waitForTimeout(700); kept.push([box, put, drawn === v, (await now()) === v]);
    }
    check('every box: half typed stays through a redraw and a read', [kept, t.errs], [BOXES.map(x => [x[1], 'in', true, true]), []]); await t.ctx.close();
    // a slow reply about marking a step done leaves a dates form alone
    { const N = world(); N.sync_state.push({ kind: 'step-write', ok: true, detail: 'on:NJ', checked_at: iso() }); t = await open(browser, JOB, N); p = t.page; await p.route('**/rpc/ask_step', async x => { await new Promise(y => setTimeout(y, 900)); return x.fulfill({ status: 400, contentType: 'application/json', body: '{"code":"P0001","message":"too many"}' }); }); await jobReady(t); await openAll(p);
      await p.click('[data-step="13"]'); await p.click('[data-step-yes="13"]'); await p.click('[data-date="11"]'); await p.fill('#dvDue', D(9)); await p.waitForTimeout(1300); check('step done, slow reply: the dates form keeps the focus and what is typed', [await t.alone('#dvDue'), await p.inputValue('#dvDue').catch(() => null), t.errs], [true, D(9), []]); await t.ctx.close(); }
    // a slow reply to Save: another step's form opened meanwhile stays open, with what is typed and the focus
    t = await open(browser, JOB, world(), { slow: 1500 }); p = t.page; await jobReady(t); await openAll(p);
    await p.click('[data-date="11"]'); await p.fill('#dvDue', D(9)); await p.click('#dvSave'); const shutIn = await p.isDisabled('#dvDue'); await p.click('[data-date="13"]'); await p.fill('#dvDue', D(27)); await t.see('#schedCard .st-line', 'Going to Asana'); await p.waitForTimeout(200);
    check('slow reply: while it is sent, its own form can\'t be typed in', shutIn, true);
    check('slow reply: another form stays open, typed and focused', [await p.inputValue('#dvDue').catch(() => null), await t.alone('#dvDue'), t.asks.length, t.errs], [D(27), true, 1, []]);
    await t.ctx.close(); t = await open(browser, JOB, world(), { slow: 700 }); p = t.page; await jobReady(t); await openAll(p); await p.click('[data-date="11"]'); await p.fill('#dvDue', D(9)); await p.click('#dvSave'); await t.see('#schedCard .st-line', 'Going to Asana');
    check('slow reply: with nobody elsewhere the focus goes on to where it stands', await t.alone('#schedCard .st-line'), true); await t.ctx.close();
    // what is half typed in another card, and the place in its text, when an answer draws the page again
    t = await open(browser, JOB, world()); p = t.page; await jobReady(t); await openAll(p); await p.click('[data-date="11"]'); await p.fill('#dvDue', D(9)); await p.click('#dvSave'); await t.see('#schedCard .st-line', 'Going to Asana');
    await p.fill('#budgetSheet', 'half a link'); await p.focus('#budgetSheet'); await p.$eval('#budgetSheet', e => e.setSelectionRange(4, 4));
    t.answer('done', { start: D(2), due: D(9), moved: [], overlap: [] }); await t.see('.st-said', 'Saved in Asana: Framing'); await p.waitForTimeout(300);
    check('budget: a half-pasted link stays, with the focus and its place', [await p.inputValue('#budgetSheet'), await t.alone('#budgetSheet'), await p.$eval('#budgetSheet', e => e.selectionStart), t.errs], ['half a link', true, 4, []]); await t.ctx.close();
    // no Asana project yet: its own button is not this file's, and stays when the card is drawn again (test-start-development.js found it gone)
    { const N = world(); Object.assign(N.dev_projects[0], { asana_project_gid: null, schedule: null }); N.sync_state.push({ kind: 'start-dev', ok: true, detail: 'on:NJ,FL+existing', checked_at: iso() });
      t = await open(browser, JOB, N); await jobReady(t); check('no project yet: Make its Asana project stays, beside the house\'s own line', [await t.page.isVisible('#dpOpen').catch(() => false), await t.see('.dv-house', 'This house has no listing here yet.')], [true, true]);
      await t.page.click('#dpOpen'); await t.page.click('[data-house]'); check('...and its open form stays when a house\'s question opens', await t.page.isVisible('#dpDate'), true); await t.ctx.close(); }
    // an ask that never came back lets go after ten minutes, and says so
    const LOST = { id: 'z', kind: 'dates', market: 'NJ', dev_project_id: 'd1', task_gid: '11', label: 'Framing', value: { start: null, due: D(9) }, seen: { start: D(2), due: D(6) }, status: 'waiting', error: null, result: null, asked_at: iso(-20 * 6e4), done_at: null };
    t = await open(browser, JOB, world({ asks: [LOST] })); await jobReady(t); await openAll(t.page);
    check('lost: it says to check Asana, and can be asked again', [await t.see('#schedCard .st-line', 'This is taking longer than it should. Check Asana.'), await t.page.$eval('[data-date="11"]', b => b.disabled)], [true, false]); await t.ctx.close();
    t = await open(browser, JOB, world(), { noTable: true }); await jobReady(t); await openAll(t.page); check('before the database has it: the schedule as before, nothing to press', [(await dateBtns(t.page)).length, await t.page.$$eval('#schedCard .g-row', l => l.length > 3), t.errs], [0, true, []]); await t.ctx.close();
    t = await open(browser, JOB, world(), { drop: /dev-asks\.js|dev-edit\.js/ }); await jobReady(t); await openAll(t.page); check('its scripts didn\'t arrive: the schedule as before', [await t.page.$$eval('#schedCard .g-row', l => l.length > 3), t.errs], [true, []]); await t.ctx.close();

    /* ---------- Matt's computer hasn't checked in: shut, with one reason; switched off: as before (2027-01-01) ---------- */
    { const OLD = iso(-16 * 6e4), WHY = w => 'Matt\'s computer hasn\'t checked in, so ' + w + ' can\'t be changed from here right now. Reload this page in a few minutes, or change it in Asana.';
      const quietW = (o, more) => { const w = world(o); w.sync_state.forEach(s => { s.checked_at = OLD; }); (more || []).forEach(k => w.sync_state.push(Object.assign({ ok: true, checked_at: OLD }, k))); return w; };
      const STEPW = { kind: 'step-write', detail: 'on:NJ,FL' }, LIST = [{ id: 'h1', side: 'sale', stage: 'New Dev', core: {}, dev_project_id: 'd1' }];
      const how = q => q.evaluate(() => ({ why: [...document.querySelectorAll('#dvAway')].map(e => e.textContent), dates: document.querySelectorAll('#schedCard [data-date]').length, add: (b => b && [b.disabled, b.getAttribute('aria-describedby')])(document.querySelector('#dvAdd')), house: (b => b && b.disabled)(document.querySelector('[data-house]')), ticks: [...document.querySelectorAll('[data-step]')].map(b => b.disabled).filter((x, i, l) => l.indexOf(x) === i) }));
      for (const phone of [false, true]) { const n = phone ? 'phone' : 'computer';
        t = await open(browser, JOB, quietW({}, [STEPW]), { phone }); await jobReady(t); await openAll(t.page);
        check('quiet, ' + n + ': the house, a step and the circles stay, shut, with one reason; a date reads as words', await how(t.page), { why: [WHY('this house and its schedule')], dates: 0, add: [true, 'dvAway'], house: true, ticks: [true] });
        check('quiet, ' + n + ': it fits, and nothing was sent', [await t.fits(), t.asks.length, t.errs], [true, 0, []]); await t.snap('quiet-' + n, '#schedCard'); await t.ctx.close(); }
      t = await open(browser, JOB, quietW({ homes: LIST })); await jobReady(t); await openAll(t.page);
      check('quiet: a house that has its listing: the schedule only', await how(t.page), { why: [WHY('the schedule')], dates: 0, add: [true, 'dvAway'], house: null, ticks: [] }); await t.ctx.close();
      t = await open(browser, JOB, (w => { w.sync_state.push(Object.assign({ ok: true, checked_at: OLD }, STEPW)); return w; })(world({ off: true, homes: LIST }))); await jobReady(t); await openAll(t.page);
      check('quiet: only marking a step done is switched on: its circles, and the reason', await how(t.page), { why: [WHY('the schedule')], dates: 0, add: null, house: null, ticks: [true] }); await t.ctx.close();
      t = await open(browser, JOB, quietW({ dev: { schedule: null } })); await jobReady(t);
      check('quiet: no schedule read yet: the house, and why', await how(t.page), { why: [WHY('this house')], dates: 0, add: null, house: true, ticks: [] }); await t.ctx.close();
      for (const [who, w, o] of [['switched off', quietW({ on: 'off', homes: LIST }, [{ kind: 'step-write', detail: 'off' }]), {}], ['another market only', quietW({ on: 'on:dates:FL,step:FL', homes: LIST }, [{ kind: 'step-write', detail: 'on:FL' }]), {}], ['an agent', quietW({}, [STEPW]), { member: person('team', 'NJ') }], ['marketing', quietW({}, [STEPW]), { member: person('marketing', 'NJ') }], ['ops in Florida', quietW({}, [STEPW]), { member: person('ops', 'FL') }]]) {
        t = await open(browser, JOB, w, o); await jobReady(t); await openAll(t.page); const h = await how(t.page); check('quiet, nothing said: ' + who, [h.why, h.add, h.house, h.ticks], [[], null, null, []]); await t.ctx.close(); }
      { t = await open(browser, JOB, quietW({}, [STEPW])); await jobReady(t); await openAll(t.page);
        check('quiet: a shut text button looks shut', await t.page.$$eval('#dvAdd,[data-house]', l => l.map(b => [getComputedStyle(b).opacity, getComputedStyle(b).cursor])), [['0.6', 'default'], ['0.6', 'default']]); await t.ctx.close(); }
      // a house whose page also asks "Is it ready to list?" (stage-ask.js, 0079): each card shuts what is its own and says why, and both are back once the app is
      for (const [n, old] of [['quiet', true], ['back', false]]) for (const phone of [false, true]) {
        const H = { id: 'h1', slug: '12-oak-house', label: '12 Oak St', market: 'NJ', kind: 'sale', side: 'sale', stage: 'Prep', stage_source: 'Asana', dev_project_id: 'd1', asana_gid: '555', version: 1, milestones: {}, core: { address: '12 Oak St' }, match: { list: [], dismissed: {} }, asana: { section: 'TJ New Dev', fields: {}, permalink: 'https://app.asana.com/0/1/555' } };
        const w = (old ? quietW : world)({ homes: [H], dev: { house_listing_id: 'h1' } }); [STEPW, { kind: 'stage-write-nj', detail: 'on+back' }].forEach(k => w.sync_state.push(Object.assign({ ok: true, checked_at: old ? OLD : iso() }, k)));
        t = await open(browser, JOB, w, { phone }); p = t.page; await jobReady(t); await openAll(p); await p.waitForSelector('#stageAskBtn', { timeout: 6000 }).catch(() => {}); const h = await how(p), box = await p.evaluate(() => { const b = document.getElementById('stageAskBtn'), y = document.getElementById('stageAway'); return [b && b.textContent, b && b.disabled, y && y.textContent]; });
        check('ready to list and the schedule, ' + n + ', ' + (phone ? 'phone' : 'computer'), [box, h.why, h.add, h.house, h.ticks, h.dates, await t.fits(), t.errs], [['Is it ready to list?', old, old ? WHY('the stage') : null], old ? [WHY('the schedule')] : [], old ? [true, 'dvAway'] : [false, null], null, [old], old ? 0 : 5, true, []]); await t.snap('ready-' + n + (phone ? '-phone' : ''), 'body'); await t.ctx.close(); }
      // a lot of two: the reason names the houses whose buttons are shut; a question standing as the app goes quiet goes with its Save
      { const two = (homes) => quietW({ homes, dev: { facts: { kind: 'sfh', address: '12 Oak St', town: 'Rumson', homes: 2 } } }, [STEPW]), H1 = { id: 'h1', side: 'sale', stage: 'Prep', core: { address: '12 Oak St', unit: 'House 1' }, dev_project_id: 'd1' };
        t = await open(browser, JOB, two([])); await jobReady(t); await openAll(t.page); check('quiet, two houses: both named', (await how(t.page)).why, [WHY('House 1 and House 2 and the schedule')]); await t.ctx.close();
        t = await open(browser, JOB, two([H1])); await jobReady(t); await openAll(t.page); check('quiet, two houses, one has its task: the other named', [(await how(t.page)).why, await t.page.$$eval('[data-house]', l => l.length)], [[WHY('House 2 and the schedule')], 1]); await t.ctx.close();
        T = world(); t = await open(browser, JOB, T); p = t.page; await jobReady(t); await openAll(p); await p.click('[data-date="11"]'); await p.fill('#dvDue', D(700)); await p.click('#dvSave'); await t.see('.dv-form [role="alert"]', 'Is the year right?');
        T.sync_state.forEach(s => { s.checked_at = OLD; }); await p.evaluate(() => GVC_JP.reload()); await p.waitForSelector('#dvAway'); check('quiet, then read again: no question beside a shut Save, and the day stays', [await p.$$eval('.dv-form [role="alert"]', l => l.length), await p.isDisabled('#dvSave'), await p.inputValue('#dvDue')], [0, true, D(700)]); await t.ctx.close(); }
        { const W = world(); W.sync_state.push(Object.assign({ ok: true, checked_at: iso() }, STEPW)); const q = await open(browser, JOB, W); await jobReady(q); await openAll(q.page); await q.page.evaluate(() => { const b = document.querySelector('[data-step]:not([disabled])'); window.hadTick = !!b; if (b) b.click(); }); W.sync_state.forEach(s => { s.checked_at = OLD; }); await q.page.evaluate(() => GVC_JP.reload()); await q.page.waitForSelector('#dvAway'); check('quiet, with "Mark this done" open: its button is shut and says why', await q.page.evaluate(() => [window.hadTick, (b => b && [b.disabled, b.getAttribute('aria-describedby')])(document.querySelector('[data-step-yes]'))]), [true, [true, 'dvAway']]); await q.ctx.close(); }
      // every step finished, one of them marked here: Add a step and its Undo are shut, and it says why
      { const w = quietW({ homes: LIST }, [STEPW]); w.dev_projects[0].schedule.tasks.forEach(s => { s.completed = true; }); w.asana_writes = [{ id: 'w1', field: 'step', dev_project_id: 'd1', task_gid: '11', status: 'done', value: { done: true }, seen: { completedAt: iso(-36e5) }, asana_field: 'Framing', asked_by: 'Matt Bloomfield', asked_at: iso(-36e5), done_at: iso(-36e5) }];
        t = await open(browser, JOB, w); await jobReady(t); await t.page.$$eval('#schedCard .g-tog[aria-expanded="false"]', l => l.forEach(b => b.click())); await t.page.waitForTimeout(200);
        check('quiet: every step finished: Add a step and Undo shut, with the reason', [(await how(t.page)).why, (await how(t.page)).add, await t.page.$$eval('[data-step-undo]', l => l.map(b => b.disabled)), t.errs], [[WHY('the schedule')], [true, 'dvAway'], [true], []]); await t.ctx.close(); }
      // one switch gone quiet before the other: only what is shut is said to be
      { const w = world({ homes: LIST }); w.sync_state.push(Object.assign({ ok: true, checked_at: OLD }, STEPW)); t = await open(browser, JOB, w); await jobReady(t); await openAll(t.page);
        check('only the circles quiet', await how(t.page), { why: [WHY('which steps are done')], dates: 5, add: [false, null], house: null, ticks: [true] }); await t.ctx.close(); }
      { const w = quietW({ homes: LIST }); w.sync_state.push(Object.assign({ ok: true, checked_at: iso() }, STEPW)); t = await open(browser, JOB, w); await jobReady(t); await openAll(t.page);
        check('only the dates and steps quiet', await how(t.page), { why: [WHY('the dates and steps')], dates: 0, add: [true, 'dvAway'], house: null, ticks: [false] }); await t.ctx.close(); }
      // a form open when the page is read again and the app has gone quiet: what is typed stays, its Save is shut, and it says why
      { const w = world({ homes: LIST }); t = await open(browser, JOB, w); p = t.page; await jobReady(t); await openAll(p); await p.click('[data-date="11"]'); await p.fill('#dvDue', D(9)); w.sync_state.forEach(s => { s.checked_at = OLD; });
        await p.evaluate(() => GVC_JP.reload()); await p.waitForTimeout(900);
        check('an open form, then quiet: typed stays, Save shut, one reason', [await p.inputValue('#dvDue').catch(() => null), await p.isDisabled('#dvSave').catch(() => null), (await how(p)).why, t.errs], [D(9), true, [WHY('the schedule')], []]); await t.ctx.close(); }
      const L = [line(1, { name: 'First' }), line(2, { name: 'Second', state: 'FL' })], START = { kind: 'start-dev', detail: 'on:NJ,FL' };
      const bd = q => q.evaluate(() => { const v = e => !!e && !!e.offsetParent, add = [...document.querySelectorAll('[data-pe-add]')].filter(v); return { why: [...document.querySelectorAll('#peAway')].map(e => e.textContent), seen: [...document.querySelectorAll('#peAway')].every(v), go: document.querySelectorAll('.nd-go').length, edits: [...document.querySelectorAll('[data-pe]')].map(b => b.disabled), add: add.map(b => b.disabled), start: v(document.querySelector('#ndStart')) || v(document.querySelector('#addTop')) }; });
      const go = async (w, o) => { const x = await open(browser, ND, w, o); await x.page.waitForSelector(o && o.phone ? '#ndTabs button' : '.nd-pl'); await x.page.waitForTimeout(500); if (o && o.phone) { await x.page.click('#ndTabs [data-v="pipe"]'); await x.page.waitForTimeout(150); } return x; };
      for (const phone of [false, true]) { t = await go(quietW({ lines: L }, [START]), { phone });
        check('quiet board, ' + (phone ? 'phone' : 'computer') + ': Edit and Add stay, shut, one reason; Start stays, its page says why', [await bd(t.page), await t.fits(), t.errs], [{ why: [WHY('the pipeline')], seen: true, go: 2, edits: [true, true], add: [true], start: true }, true, []]); await t.snap('quiet-board-' + (phone ? 'phone' : 'computer'), 'body'); await t.ctx.close(); }
      t = await go(quietW({ on: 'off', lines: L }, [{ kind: 'start-dev', detail: 'off' }])); check('quiet board, switched off: as before, nothing', await bd(t.page), { why: [], seen: true, go: 0, edits: [], add: [], start: false }); await t.ctx.close();
      t = await go(quietW({ lines: L }, [START]), { member: person('ops', 'FL') }); check('quiet board: ops in Florida, their own line', await bd(t.page), { why: [WHY('the pipeline')], seen: true, go: 1, edits: [true], add: [true], start: true }); await t.ctx.close();
      t = await go(quietW({ lines: L }, [START]), { member: person('team', 'NJ') }); check('quiet board: an agent sees none of it', await bd(t.page), { why: [], seen: true, go: 0, edits: [], add: [], start: false }); await t.ctx.close();
      t = await go(world({ lines: L })); check('checked in: no reason, and Edit can be pressed', await bd(t.page), { why: [], seen: true, go: 0, edits: [false, false], add: [false], start: false }); await t.ctx.close(); }

    /* ---------- add a step ---------- */
    T = world(); t = await open(browser, JOB, T); p = t.page; await jobReady(t);
    await p.click('#dvAdd'); check('step: the form opens on its name', await t.alone('#dvName'), true);
    await p.click('#dvAddGo'); check('step: a name is needed', await t.see('#dvAddForm [role="alert"]', 'Give it a name.'), true);
    await p.fill('#dvName', '  Install   gutters '); await p.click('#dvAddGo'); check('step: a phase is needed', await t.see('#dvAddForm [role="alert"]', 'Choose what it goes under.'), true);
    await p.selectOption('#dvPlace', 'p:10'); await p.fill('#dvDue', D(30)); await t.snap('add', '#schedCard'); await p.click('#dvAddGo'); await t.see('#schedCard .st-line', 'Going to Asana');
    check('step: one ask', t.asks, [{ p_kind: 'step', p_dev: 'd1', p_gid: null, p_value: { name: 'Install gutters', start: null, due: D(30), parentGid: '10' }, p_seen: null }]);
    check('step: a second one waits for the first', await p.$eval('#dvAdd', b => b.disabled), true);
    t.answer('done', { gid: '77' }); check('step: added once Asana has it', await t.see('.st-said', 'Added in Asana: Install gutters'), true);
    await openAll(p); check('step: it is on the schedule before the next read', (await dateBtns(p)).includes('77'), true);
    check('step: no page error', t.errs, []); await t.ctx.close();
    t = await open(browser, JOB, world(), { refuse: 'too many' }); p = t.page; await jobReady(t);
    await p.click('#dvAdd'); await p.fill('#dvName', 'Gutters'); await p.selectOption('#dvPlace', 'p:10'); await p.click('#dvAddGo');
    check('step: a refusal says why, and keeps what was typed', [await t.see('#dvAddForm [role="alert"]', 'That is a lot of changes in an hour.'), await p.inputValue('#dvName')], [true, 'Gutters']); await t.ctx.close();

    /* ---------- a house's own task ---------- */
    T = world(); t = await open(browser, JOB, T); p = t.page; await jobReady(t);
    check('house: one with no listing offers it', await t.text('.dv-house'), 'This house has no listing here yet.Make its Asana task');
    await p.click('[data-house]'); check('house: it asks first, and says people may hear', [(await t.text('.dv-q')).includes('may get a notice'), t.asks.length], [true, 0]);
    await t.snap('house', '#schedCard'); await p.click('#dvHouseGo'); await t.see('#schedCard .st-line', 'Going to Asana');
    check('house: one ask, the lot only', t.asks, [{ p_kind: 'house', p_dev: 'd1', p_gid: null, p_value: { lot: null }, p_seen: null }]);
    const UNSURE = 'Asana has a task that may be this one already. Nothing was made. Ask Matt', way = () => p.$eval('.dv-house .st-line a', x => [x.textContent, x.getAttribute('href')]).catch(() => null);
    t.answer('failed', { like: { gid: '555', name: '12 Oak Ave', listing: '12-oak-ave' } }, UNSURE);
    check('house: a near match is named, with a way to its own page here', [await t.see('.dv-house', 'Not made: Asana has a task that may be this one already.'), await way()], [true, ['Open 12 Oak Ave', '?listing=12-oak-ave']]);
    await t.snap('house-found', '#schedCard');
    for (const [more, want] of [[{ line: true }, ['Open 12 Oak Ave', '../new-dev/#line-555']], [{}, ['Open 12 Oak Ave in Asana', 'https://app.asana.com/0/0/555']]]) {
      await p.click('[data-house]'); await p.click('#dvHouseGo'); await t.see('#schedCard .st-line', 'Going to Asana'); t.answer('failed', { like: Object.assign({ gid: '555', name: '12 Oak Ave' }, more) }, UNSURE); await t.see('.dv-house', 'Not made');
      check('house: ...else its pipeline line, else Asana: ' + want[0] + ' ' + want[1], await way(), want);
    }
    await p.click('[data-house]'); await p.click('#dvHouseGo'); await t.see('#schedCard .st-line', 'Going to Asana'); t.answer('done', { gid: '556', used: 'new', townLeftOut: 'Rumson' });
    check('house: made: where it is, the town Asana lacks, and nothing left to press', [await t.see('#schedCard', 'This house is in TJ New Dev in Asana.'), await t.see('#schedCard', 'Asana\'s town list has no Rumson'), await p.$$eval('[data-house]', l => l.length), t.errs], [true, true, 0, []]); await t.ctx.close();
    const HOME = (id, unit) => ({ id, slug: id, label: '12 Oak St', kind: 'sale', side: 'list', market: 'NJ', stage: 'Prep', dev_project_id: 'd1', core: { unit }, asana: {}, milestones: {}, match: { list: [], dismissed: {} } });
    t = await open(browser, JOB, world({ homes: [HOME('h1', 'House 1')], dev: { facts: { kind: 'sfh', homes: 2, address: '12 Oak St' } } })); await jobReady(t);
    check('house: a two-home lot offers only the one with no listing', await t.page.$$eval('.dv-house', l => l.map(e => e.querySelector('span').textContent)), ['House 2 has no listing here yet.']); await t.ctx.close();
    t = await open(browser, JOB, world({ homes: [HOME('h1', '')] })); await jobReady(t); check('house: with a listing, nothing is offered', await t.page.$$eval('.dv-house', l => l.length), 0); await t.ctx.close();
    t = await open(browser, JOB, world({ dev: { schedule: null, asana_project_gid: null } })); await jobReady(t); check('house: offered with no Asana project too, and no step to add', [await t.page.$$eval('.dv-house', l => l.length), !!(await t.page.$('#dvAdd')), t.errs], [1, false, []]); await t.ctx.close();

    /* ---------- who sees it ---------- */
    for (const [who, T2, o, want] of [['switched off', world({ off: true }), {}, 0], ['only dates switched on', world({ on: 'on:dates:NJ' }), {}, 5], ['an agent', world(), { member: person('team', 'NJ') }, 0], ['marketing', world(), { member: person('marketing', 'NJ') }, 0], ['ops in New Jersey', world(), { member: person('ops', 'NJ') }, 5], ['ops in Florida', world(), { member: person('ops', 'FL') }, 0]]) {
      t = await open(browser, JOB, T2, o); await jobReady(t).catch(() => {}); await openAll(t.page);
      check('who: ' + who, [(await dateBtns(t.page)).length, !!(await t.page.$('#dvAdd')), t.errs], [want, want > 0 && who !== 'only dates switched on', []]); await t.ctx.close();
    }
    const KEYS = await (async () => { const x = await open(browser, JOB, world()); await jobReady(x); const k = await x.page.evaluate(() => GVC_SEES.PREVIEWS.map(v => [v.key, v.who.role])); await x.ctx.close(); return k; })();
    for (const [key, role] of KEYS) {
      t = await open(browser, JOB, world(), { viewAs: key }); await jobReady(t).catch(() => {}); await openAll(t.page); const b = await t.page.$('[data-date="11"]');
      if (b) { await b.click(); check('View as ' + key + ': the form opens but can\'t be sent', [await t.page.$eval('#dvSave', x => x.disabled), !!(await t.text('.dv-form')).includes('Preview only')], [true, true]); }
      check('View as ' + key + ' (' + role + '): nothing goes out', [t.asks.length, t.errs, role === 'team' || role === 'marketing' ? !!b : false], [0, [], false]); await t.ctx.close();
    }

    /* ---------- a project with no steps yet, and a name too long ---------- */
    for (const phone of [false, true]) {
      t = await open(browser, JOB, world({ dev: { schedule: { tasks: [] } } }), { phone }); p = t.page; await p.waitForSelector('#schedCard'); await p.waitForTimeout(400);
      check('no steps yet: says so' + (phone ? ', on a phone' : ''), [await t.see('#schedCard .card-n', 'No steps yet'), await t.see('#schedCard .soft', 'Its Asana project has no steps yet.'), /0 of 0|No step matches/.test(await t.text('#schedCard')), t.errs], [true, true, false, []]); await t.ctx.close();
    }
    t = await open(browser, JOB, world()); p = t.page; await jobReady(t); await p.click('#dvAdd'); await p.fill('#dvName', 'x'.repeat(201)); await p.selectOption('#dvPlace', 'p:10'); await p.click('#dvAddGo');
    check('a name too long is refused, never cut', [await t.see('#dvAddForm [role="alert"]', 'That name is too long.'), (await p.inputValue('#dvName')).length, t.asks.length], [true, 201, 0]); await t.ctx.close();
    t = await open(browser, JOB, world({ dev: { schedule: { tasks: [st('10', 'House', null, null), st('11', 'Framing', -30, -20, { parentGid: '10' }), st('12', 'Roofing', 7, 12, { parentGid: '10' })] } } }), { phone: true }); p = t.page; await jobReady(t); await openAll(p);
    check('phone: a late step says late in words, the rest don\'t', await p.$$eval('#schedCard .g-row', l => l.filter(r => /Framing|Roofing/.test(r.textContent)).map(r => { const d = r.querySelector('.g-due').cloneNode(true); d.querySelectorAll('.sr').forEach(x => x.remove()); return /, late/.test(d.textContent); })), [true, false]); await t.ctx.close();

    /* ---------- a phone ---------- */
    t = await open(browser, JOB, world(), { phone: true }); p = t.page; await jobReady(t); await openAll(p);
    await p.click('[data-date="11"]'); check('phone: the dates form fits, a finger\'s width, no zoom', [await t.fits(), await t.small('.dv-form')], [true, []]); await t.snap('phone-dates', '#schedCard');
    await p.click('[data-dv-no]'); await p.click('#dvAdd'); check('phone: so does Add a step', [await t.fits(), await t.small('#dvAddForm'), t.errs], [true, [], []]); await t.snap('phone-add', '#schedCard'); await t.ctx.close();

    /* ---------- the pipeline ---------- */
    const LINES = () => [line(1, { name: 'Alpha', town: 'Rumson', units: 4 }), line(2, { name: 'Bravo', state: 'FL', section: 'DD/Approvals' }), line(3, { name: 'Oak one', dev_project_id: 'd1', lot: '1' }), line(4, { name: 'Oak two', dev_project_id: 'd1', lot: '2' }), line(5, { name: 'Nowhere', state: null })];
    const nd = async (T3, o) => { const x = await open(browser, ND, T3, o); const up = x.page.waitForSelector('.nd-pl, .nd-ln, #ndList .rs', { timeout: o && o.viewAs ? 3000 : 30000 }); await (o && o.viewAs ? up.catch(() => {}) : up); await x.page.waitForTimeout(400); return x; };
    T = world({ lines: LINES() }); t = await nd(T); p = t.page;
    check('board: one Edit a line, two houses named, none on a line with no state', [await p.$$eval('[data-pe]', l => l.map(b => [b.dataset.pe, b.firstChild.textContent])), t.errs], [[['90003', 'Edit pipeline, House 1'], ['90004', 'Edit pipeline, House 2'], ['90001', 'Edit'], ['90002', 'Edit']], []]);
    await t.snap('board', '#board');
    // one house of a lot has closed (P2-6, s14): its line, number and Edit stay, and the other still says which house it is; searched for by the development's name too
    { const shut = LINES(); shut.filter(l => l.asana_gid === '90003')[0].section = 'Closed'; const x = await nd(world({ lines: shut })), btns = () => x.page.$$eval('.nd-row [data-pe]', l => l.map(b => b.firstChild.textContent));
      check('board: a lot with one house closed: both still named, and the closed one\'s section isn\'t the row\'s word', [await btns(), await x.page.$eval('.nd-row', e => /Closed/.test(e.textContent)), x.errs], [['Edit pipeline, House 1', 'Edit pipeline, House 2'], false, []]);
      const label = await x.page.$eval('.nd-row .nd-name a, .nd-row .nd-name b', e => e.textContent); await x.page.fill('#ndQ', label); await x.page.waitForTimeout(300); check('board: and when its development is searched for', (await btns()).length, 2);
      await x.page.fill('#ndQ', ''); await x.page.click('#ndAdd'); await x.page.fill('#peName', 'Oak one'); await x.page.selectOption('#peState', 'NJ'); await x.page.selectOption('#peSection', 'Imminent'); await x.page.click('#peGo');
      check('board: a name that sits with a development links to that development (s12)', [/^Oak one is in the pipeline already/.test(await x.text('#ndAddHost [role="alert"]')), await x.page.$eval('#ndAddHost [role="alert"] a', a => /^\.\.\/job\/\?dev=/.test(a.getAttribute('href'))).catch(() => null), x.asks.length], [true, true, 0]); await x.ctx.close(); }
    await p.click('[data-pe="90001"]'); check('board: the form opens filled in', [await p.inputValue('#peSection'), await p.inputValue('#peUnits'), await t.alone('#peSection')], ['Imminent', '4', true]); await t.snap('board-edit', '#board');
    await p.click('#peGo'); check('board: Save with nothing changed says so, and the form stays', [await t.see('#board [role="alert"]', 'Nothing has changed.'), await p.isVisible('#peUnits'), t.asks.length], [true, true, 0]);
    await p.fill('#peUnits', '0'); await p.click('#peGo').catch(() => {}); check('board: 0 homes is stopped by the box itself', t.asks.length, 0);
    await p.fill('#peUnits', '6'); await p.click('#peGo'); await t.see('.pe-say', 'Going to Asana');
    check('board: only what changed is sent', t.asks, [{ p_kind: 'line', p_dev: null, p_gid: '90001', p_value: { units: 6 }, p_seen: { units: 4 } }]);
    check('board: the row waits for Asana', (await t.text('#line-90001 small')), 'Rumson · 4 homes');
    t.answer('done', { section: 'Imminent', est: null, units: 6 }); check('board: then it changes', [await t.see('.pe-say', 'Saved in Asana: Imminent, 6 homes.'), await t.text('#line-90001 small')], [true, 'Rumson · 6 homes']);
    await p.click('[data-pe="90001"]'); await p.selectOption('#peSection', 'Closed'); await p.click('#peGo');
    check('board: Closed asks first', [await t.text('#peGo'), (await t.text('.pe-form .soft')).startsWith('Move this to Closed'), t.asks.length, await t.alone('#peAsk')], ['Yes, move it to Closed', true, 1, true]);
    await p.selectOption('#peSection', 'Pause'); check('board: another section takes the question back', await t.text('#peGo'), 'Save');
    await p.click('#peGo'); await t.see('.pe-say', 'Going to Asana'); t.answer('failed', { section: 'Active', est: null, units: 8 }, 'Asana has something newer. Nothing was changed');
    check('board: a newer change in Asana is said, and what was typed stays', [await t.see('.pe-form [role="alert"]', 'Not saved: Asana has something newer, Active, 8 homes.'), await p.inputValue('#peSection').catch(() => null), await p.inputValue('#peUnits').catch(() => null)], [true, 'Pause', '8']);
    await p.click('#peGo'); await t.see('.pe-say', 'Going to Asana'); check('board: Save again goes by it', t.asks[2], { p_kind: 'line', p_dev: null, p_gid: '90001', p_value: { section: 'Pause' }, p_seen: { section: 'Active' } });
    t.answer('done', { section: 'Pause', est: null, units: 8 }); await t.see('.pe-say', 'Saved in Asana'); await p.waitForTimeout(100); check('board: it moves to Paused, with its answer in sight', [await p.$eval('#line-90001', e => e.closest('details').dataset.group), await p.isVisible('#line-90001 .pe-say')], ['paused', true]);
    await p.click('[data-pe="90001"]'); await p.selectOption('#peSection', 'Graveyard'); await p.click('#peGo'); await p.click('#peGo'); await t.see('.pe-say', 'Going to Asana');
    check('board: Graveyard, once it is meant', t.asks[3], { p_kind: 'line', p_dev: null, p_gid: '90001', p_value: { section: 'Graveyard' }, p_seen: { section: 'Pause' } });
    t.answer('done', { section: 'Graveyard', est: null, units: 8 }); check('board: its row leaves, and the top says so', [await t.see('#peNote', 'Alpha. Saved in Asana: Graveyard, 8 homes.'), !!(await p.$('#line-90001'))], [true, false]);
    check('board: no page error', t.errs, []); await t.ctx.close();

    T = world({ lines: LINES() }); t = await nd(T); p = t.page;
    await p.click('[data-pe="90001"]'); await p.fill('#peEst', D(-300)); await p.click('#peGo');
    check('board: a listing date with last year\'s year is asked about', [await t.see('.pe-form [role="alert"]', 'Is the year right? Est. listing date: '), (await t.text('.pe-form [role="alert"]')).endsWith('press Save again.'), t.asks.length], [true, true, 0]); await t.snap('board-year', '#board');
    await p.waitForTimeout(1200); await p.click('[data-pe-no]'); await p.click('[data-pe="90001"]'); await p.fill('#peEst', D(-300)); await p.click('#peGo'); check('board: cancelled, and the same day typed again, is asked about again', [await t.see('.pe-form [role="alert"]', 'Is the year right?'), t.asks.length], [true, 0]);
    await p.click('[data-pe="90002"]'); check('board: another line opened: the question isn\'t left behind', await p.$$eval('#board [role="alert"]', l => l.length), 0); await p.click('[data-pe="90001"]'); await p.fill('#peEst', D(-300)); await p.click('#peGo'); await t.see('.pe-form [role="alert"]', 'Is the year right?');
    await p.waitForTimeout(1200); await p.click('#peGo'); await t.see('.pe-say', 'Going to Asana'); check('board: and goes when pressed again', t.asks.map(a => a.p_value), [{ est: D(-300) }]); await t.ctx.close();
    T = world({ lines: LINES() }); t = await nd(T); p = t.page;
    await p.click('#ndAdd'); await p.fill('#peName', 'Yankee Court'); await p.selectOption('#peState', 'NJ'); await p.selectOption('#peSection', 'Imminent'); await p.fill('#peEst', D(1200)); await p.click('#peGo');
    check('board: so is one on a line to add', [await t.see('#ndAddHost [role="alert"]', 'Is the year right?'), t.asks.length], [true, 0]);
    await p.waitForTimeout(1200); await p.fill('#peUnits', '4'); await p.click('#peGo'); check('board: another box changed: asked again, nothing sent', [await t.see('#ndAddHost [role="alert"]', 'Is the year right?'), t.asks.length], [true, 0]);
    await p.waitForTimeout(1200); await p.click('#peGo'); await t.see('#ndAddHost .pe-say', 'Going to Asana'); check('board: and it goes', t.asks.map(a => a.p_value.est), [D(1200)]); await t.ctx.close();

    T = world({ lines: LINES() }); t = await nd(T); p = t.page;
    await p.click('#ndAdd'); await p.fill('#peName', 'alpha'); await p.selectOption('#peState', 'NJ'); await p.selectOption('#peSection', 'Imminent'); await p.click('#peGo');
    check('board: a name already there points to its line', [await t.see('#ndAddHost [role="alert"]', 'Alpha is in the pipeline already.'), await p.$eval('#ndAddHost [role="alert"] a', a => a.getAttribute('href')), t.asks.length], [true, '#line-90001', 0]);
    await p.fill('#peName', 'Lot by selby'); await p.fill('#peTown', 'Selsey sel'); await p.click('#ndAdd'); await p.click('#ndAdd'); await p.fill('#peName', 'Lot by selby'); await p.selectOption('#peState', 'FL');
    check('board: a name is kept as typed', await p.inputValue('#peName'), 'Lot by selby'); await p.selectOption('#peState', 'NJ'); await p.selectOption('#peSection', 'Imminent');
    await p.fill('#peName', 'Zulu Court'); check('board: the old warning goes as the name is changed', await p.$('#ndAddHost [role="alert"]'), null); await p.fill('#peUnits', '12'); await p.fill('#peTown', 'Rumson'); await t.snap('board-add', '#board'); await p.click('#peGo'); await t.see('#ndAddHost .pe-say', 'Going to Asana');
    check('board: one ask for the new line', t.asks, [{ p_kind: 'newline', p_dev: null, p_gid: null, p_value: { name: 'Zulu Court', state: 'NJ', section: 'Imminent', town: 'Rumson', units: 12 }, p_seen: null }]);
    check('board: a second one waits for the first', await p.isDisabled('#ndAdd'), true);
    await p.click('[data-pe="90002"]'); await p.focus('#peUnits'); await p.fill('#peUnits', '3');
    t.answer('done', { gid: '90099' }); check('board: on the board once Asana has it', [await t.see('#ndAddHost .pe-say', 'Added in Asana: Zulu Court.'), await t.text('#line-90099 .nd-pl-name span'), t.errs], [true, 'Zulu Court', []]); check('board: the form open meanwhile keeps its text and the focus', [await p.inputValue('#peUnits'), await t.alone('#peUnits')], ['3', true]); await t.ctx.close();
    t = await nd(world({ lines: LINES() })); p = t.page; await p.click('[data-pe="90001"]'); await p.fill('#peUnits', '9'); await p.click('#peGo'); await t.see('.pe-say', 'Going to Asana'); await p.focus('#ndList .nd-name a');
    t.answer('done', { section: 'Imminent', est: null, units: 9 }); await t.see('.pe-say', 'Saved in Asana'); check('board: an answer leaves a focused name link focused', [await t.alone('#ndList .nd-name a'), t.errs], [true, []]); await t.ctx.close();
    { const two = [line(1, { name: 'North Lot' }), line(2, { name: 'East Lot', section: 'Pause' }), line(3, { name: 'South Lot', section: 'Pause', state: 'FL' })]; t = await nd(world({ lines: two })); p = t.page;
      const at = () => p.evaluate(() => { const a = document.activeElement; return a.tagName + ' ' + ((a.closest('.nd-state') || {}).dataset || {}).state + ' ' + a.textContent; }); let fl;
      await p.click('[data-pe="90001"]'); await p.fill('#peUnits', '9'); await p.click('#peGo'); await t.see('.pe-say', 'Going to Asana'); fl = await p.evaluateHandle(() => [...document.querySelectorAll('#ndList summary')].find(e => e.closest('.nd-state').dataset.state === 'FL')); await fl.evaluate(e => e.focus()); const was = await at();
      t.answer('done', { section: 'Imminent', est: null, units: 9 }); await t.see('.pe-say', 'Saved in Asana'); check('board: two states with the same fold: the focus stays in its own', [was.startsWith('SUMMARY FL'), (await at()) === was, t.errs], [true, true, []]); await t.ctx.close(); }
    t = await nd(world({ lines: [line(1, { name: 'North Lot' }), line(2, { name: 'East Lot' })] }), { slow: 900 }); p = t.page; await p.click('[data-pe="90001"]'); await p.fill('#peUnits', '9'); await p.click('#peGo'); await p.click('[data-pe="90002"]'); await p.fill('#peUnits', '7'); await t.see('.pe-say', 'Going to Asana');
    check('board, slow reply: another line\'s form stays open, typed and focused', [await p.inputValue('#peUnits').catch(() => null), await t.alone('#peUnits'), t.asks.length], ['7', true, 1]); await t.ctx.close();
    t = await nd(world({ off: true, lines: LINES(), asks: [{ id: 'q1', kind: 'line', market: 'NJ', task_gid: '90001', dev_project_id: null, label: 'x', value: { units: 9 }, seen: { units: null }, status: 'failed', error: 'raw words', result: null, asked_at: iso(-6e4), done_at: iso(-3e4), asked_by: 'Matt Bloomfield' }] }));
    check('board, switched off: a failed save is still said, with nothing to press', [await t.see('.pe-say', 'Asana did not answer'), await t.page.$$eval('[data-pe]', l => l.length), t.errs], [true, 0, []]); await t.ctx.close();
    /* the review's cases, 2026-12-31: what became of a save is said however late, and a name that is nearly there is never a second line */
    const ASK = (id, o) => Object.assign({ id, kind: 'line', market: 'NJ', task_gid: '90001', dev_project_id: null, label: 'Alpha', value: { units: 9 }, seen: { units: 4 }, status: 'waiting', error: null, result: null, asked_at: iso(-11 * 6e4), done_at: null, asked_by: 'Matt Bloomfield' }, o);
    T = world({ lines: LINES(), asks: [ASK('q1')] }); t = await nd(T); check('board, late: it says to check Asana', await t.see('#line-90001 .pe-say', 'taking longer than it should'), true);
    t.answer('failed', null, 'it waited too long. Nothing was changed. Try again'); check('board, late: the failure is said when it comes', [await t.see('#line-90001 .pe-say', 'Not saved: it waited too long'), t.errs], [true, []]); await t.ctx.close();
    T = world({ lines: LINES(), asks: [ASK('q1')] }); t = await nd(T); await t.see('.pe-say', 'taking longer'); t.answer('done', { section: 'Imminent', est: null, units: 9 }); check('board, late: a save changes its row when it comes', [await t.see('#line-90001 .pe-say', 'Saved in Asana'), await t.text('#line-90001 small')], [true, 'Rumson · 9 homes']); await t.ctx.close();
    T = world({ lines: LINES(), asks: [ASK('q1')] }); t = await nd(T); p = t.page; await t.see('.pe-say', 'taking longer'); await p.click('[data-pe="90001"]'); await p.fill('#peUnits', '12');
    t.answer('failed', { section: 'Active', est: null, units: 5 }, 'Asana has something newer. Nothing was changed'); await t.see('.pe-form [role="alert"]', 'Asana has something newer'); check('board, late: what was typed since stays, and the rest is what Asana has', [await p.inputValue('#peUnits'), await p.inputValue('#peSection'), t.errs], ['12', 'Active', []]); await t.ctx.close();
    T = world({ lines: LINES(), asks: [ASK('q1')] }); t = await nd(T); p = t.page; await t.see('.pe-say', 'taking longer'); t.answer('failed', { section: 'Active', est: null, units: 5 }, 'Asana has something newer. Nothing was changed'); await t.see('#line-90001', 'Asana has something newer'); await p.click('[data-pe="90001"]');
    check('board, late: after a reload, Save again still has what was asked for', [await p.inputValue('#peUnits'), await p.inputValue('#peSection')], ['9', 'Active']); await t.ctx.close();
    { const bad = { id: 'h1', kind: 'house', market: 'NJ', task_gid: null, dev_project_id: 'd1', label: '12 Oak St', value: { lot: null }, seen: null, status: 'failed', error: 'Asana has a task that may be this one already. Nothing was made. Ask Matt', result: null, asked_at: iso(-6e4), done_at: iso(-3e4), asked_by: 'Matt Bloomfield' };
      t = await open(browser, JOB, world({ asks: [bad] })); await jobReady(t); check('house: one that failed is in the card\'s heading', await t.see('#schedCard .card-n', 'A change to check.'), true); await t.ctx.close(); }
    { let url = ''; T = world({ lines: LINES() }); t = await open(browser, '/workspace/new-dev/', T); t.page.on('request', r => { if (/dev_asks\?kind=in/.test(r.url())) url = decodeURIComponent(r.url()); }); await t.page.reload(); await t.page.waitForSelector('[data-pe]'); check('board: one that waited for days is read by when it ended, or while it waits', [/done_at\.gte\./.test(url), /status\.in\.\(waiting,working\)/.test(url)], [true, true]); await t.ctx.close(); }
    T = world({ lines: LINES(), asks: [ASK('q2', { status: 'done', result: { section: 'Imminent', est: null, units: 7 }, asked_at: iso(-3e4), done_at: iso(-2e4) }), ASK('q1')] }); T.dev_pipeline[0].units = 7; t = await nd(T); await t.page.waitForTimeout(300); Object.assign(T.dev_asks[1], { status: 'done', result: { section: 'Imminent', est: null, units: 9 }, done_at: iso(-6e4) }); await t.page.waitForTimeout(500);
    check('board: an older answer never undoes a later save', [await t.text('#line-90001 small'), t.errs], ['Rumson · 7 homes', []]); await t.ctx.close();
    /* the schedule's dates, the same way: half emptied and drawn again, then Save, never clears the date in Asana */
    t = await open(browser, JOB, world()); await jobReady(t); p = t.page; await p.click('[data-date="11"]'); { const had = await p.inputValue('#dvDue'); await p.focus('#dvDue'); await p.keyboard.press('Delete'); await p.evaluate(() => GVC_JP.redraw()); await p.waitForTimeout(200); await p.click('#dvSave');
      check('dates: half emptied, drawn again, saved: refused, and the date it had is back', [!!had, await t.see('.dv-form [role="alert"]', 'That isn\'t a real date.'), (await p.inputValue('#dvDue')) === had, t.asks.length], [true, true, true, 0]);
      await p.focus('#dvDue'); for (const k of ['Delete', 'ArrowRight', 'Delete', 'ArrowRight', 'Delete']) await p.keyboard.press(k); await p.focus('#dvStart'); for (const k of ['Delete', 'ArrowRight', 'Delete', 'ArrowRight', 'Delete']) await p.keyboard.press(k); await p.click('#dvSave'); await p.waitForTimeout(300); check('dates: emptied piece by piece is no date', [(t.asks[0] || {}).p_value, t.errs], [{ start: null, due: null }, []]); } await t.ctx.close();
    /* the review's cases, 2027-01-01: a failure is said wherever the line is, a half-emptied date is never no date, and the question fits the line */
    const FAILED = o => ASK('q1', Object.assign({ status: 'failed', error: 'it waited too long. Nothing was changed. Try again', done_at: iso(-3e4) }, o));
    t = await nd(world({ lines: LINES(), asks: [FAILED()] }), { phone: true }); check('board, phone: a save that failed while the page was shut is said on Under way', [await t.see('#ndAddHost', 'Alpha. Not saved: it waited too long'), await t.fits(), t.errs], [true, true, []]); await t.ctx.close();
    for (const s of ['Pause', 'Graveyard']) { T = world({ lines: LINES(), asks: [FAILED()] }); T.dev_pipeline[0].section = s; t = await open(browser, ND, T); check('board: so is one on a line in ' + s, [await t.see('#ndAddHost', 'Alpha. Not saved: it waited too long'), t.errs], [true, []]); await t.ctx.close(); }
    t = await nd(world({ lines: LINES(), asks: [FAILED()] }), { phone: true }); p = t.page; await t.see('.pe-missed', 'Alpha'); await p.click('#ndTabs [data-v="pipe"]'); await p.waitForTimeout(100); check('board, phone: once its line is in sight it is said there alone', [await p.$$eval('.pe-say', l => l.length), await t.see('#line-90001 .pe-say', 'Not saved')], [1, true]);
    await p.click('[data-pe="90001"]'); await p.click('[data-pe-no]'); check('...and Cancel doesn\'t bring it back', [await p.$('.pe-missed'), t.errs], [null, []]); await t.ctx.close();
    T = world({ lines: LINES(), asks: [FAILED()] }); T.dev_pipeline[0].section = 'Pause'; t = await open(browser, ND, T); p = t.page; await t.see('.pe-missed', 'Alpha'); await p.evaluate(() => document.querySelector('#line-90001').closest('details').querySelector('summary').click()); await p.waitForTimeout(150); check('board: its group opened: said there alone', [await p.$$eval('.pe-say', l => l.length), await p.$('.pe-missed')], [1, null]); await t.ctx.close();
    T = world({ lines: LINES(), asks: [FAILED()] }); T.dev_pipeline[0].section = 'Graveyard'; t = await open(browser, ND, T); p = t.page; await t.see('.pe-missed', 'Alpha'); await p.click('#ndAdd'); await p.fill('#peName', 'Bravo'); await p.selectOption('#peState', 'FL'); await p.selectOption('#peSection', 'Imminent'); await p.click('#peGo'); check('board: the answer to Add it has the focus, not another line\'s failure', [await t.see('#ndAddHost [role="alert"]', 'Bravo is in the pipeline already.'), await p.evaluate(() => document.activeElement.textContent.includes('Bravo'))], [true, true]); await t.ctx.close();
    t = await nd(world({ lines: LINES(), asks: [FAILED()] })); check('board: one in sight is said once, at its line', [await t.see('#line-90001 .pe-say', 'Not saved'), await t.page.$$eval('.pe-say', l => l.length)], [true, 1]); await t.ctx.close();
    t = await nd(world({ lines: LINES(), asks: [FAILED({ market: 'FL' })] }), { member: person('ops', 'NJ') }); check('board: another market\'s is not', await t.page.$('.pe-missed'), null); await t.ctx.close();
    T = world({ lines: LINES() }); T.dev_pipeline[0].est_listing = '2027-05-17'; t = await nd(T); p = t.page; await p.click('[data-pe="90001"]'); await p.focus('#peEst'); await p.keyboard.press('Backspace');
    check('board: a half-emptied date reads as nothing in the box', await p.$eval('#peEst', e => [e.value, e.validity.badInput]), ['', true]);
    await p.evaluate(() => document.querySelector('.pe-form').noValidate = true); await p.click('#peGo'); check('board: it is refused, the date it had is back, and nothing goes', [await t.see('.pe-form [role="alert"]', 'That isn\'t a real date.'), await p.inputValue('#peEst'), t.asks.length, t.errs], [true, '2027-05-17', 0, []]);
    await p.evaluate(() => document.querySelector('.pe-form').noValidate = true); await p.focus('#peEst'); for (const k of ['Delete', 'ArrowRight', 'Delete', 'ArrowRight', 'Delete']) await p.keyboard.press(k); check('board: emptied piece by piece', await p.$eval('#peEst', e => [e.value, e.validity.badInput]), ['', false]);
    await p.click('#peGo'); await t.see('.pe-say', 'Going to Asana'); check('board: a date emptied on purpose is cleared', [t.asks[0].p_value, t.asks[0].p_seen], [{ est: null }, { est: '2027-05-17' }]); await t.ctx.close();
    t = await nd(world({ lines: LINES() })); p = t.page; await p.click('[data-pe="90003"]'); await p.selectOption('#peSection', 'Closed'); await p.click('#peGo'); check('board: a development\'s line: the question says the development stays', await t.text('#peAsk').then(x => /^Move this to Closed.*Its development stays on this page\./.test(x)), true); await t.ctx.close();
    T = world({ lines: LINES() }); T.properties = (T.properties || []).concat([{ id: 'pp1', slug: 'alpha', label: 'Alpha', market: 'NJ', stage: 'Prep', asana_gid: '90001', dev_project_id: null, core: {}, facts: {}, de: {} }]); t = await nd(T); await t.page.click('[data-pe="90001"]'); check('board: a line of no development that is a listing\'s own task says so', [(await t.text('#peAsk')).includes('It is the listing\'s own task'), t.errs], [true, []]); await t.ctx.close();
    T = world({ lines: LINES() }); t = await nd(T); p = t.page; await p.click('[data-pe="90001"]'); await p.fill('#peUnits', '6'); await p.selectOption('#peSection', 'Active'); await p.click('#peGo'); await t.see('.pe-say', 'Going to Asana'); t.answer('failed', { section: 'Imminent', est: null, units: 6 }, 'only part of it was saved. Look at what Asana has now'); await t.see('.pe-say', 'Only part of it was saved');
    await p.click('[data-pe="90001"]'); await p.fill('#peUnits', '4'); await p.click('#peGo'); await t.see('.pe-say', 'Going to Asana'); check('board: half saved, then put back: measured from what Asana has', [t.asks[1].p_value, t.asks[1].p_seen], [{ section: 'Active', units: 4 }, { section: 'Imminent', units: 6 }]); await t.ctx.close();
    T = world({ lines: [line(1, { name: '304 Union Ave', town: 'Rumson' }), line(2, { name: 'Le Reve', state: 'FL', section: 'Graveyard' })] }); t = await nd(T); p = t.page; const add = async (n, s) => { await p.fill('#peName', n); await p.selectOption('#peState', s); await p.selectOption('#peSection', 'Imminent'); await p.click('#peGo'); };
    await p.click('#ndAdd'); await add('304 Union Ave', 'NJ'); check('board: the same name, and no town to tell them apart', await t.see('#ndAddHost [role="alert"]', '304 Union Ave is in the pipeline already.'), true);
    await add('304 Union Avenue', 'NJ'); check('board: nearly the same name points to its line, and nothing goes', [await t.see('#ndAddHost [role="alert"]', '304 Union Ave may be this one already. If it is another place, add its town or give it a name of its own.'), t.asks.length], [true, 0]); await t.snap('board-near', '#board');
    await p.fill('#peTown', 'Fair Haven'); await add('304 Union Ave', 'NJ'); await t.see('#ndAddHost .pe-say', 'Going to Asana'); check('board: the same street in another town is another place', t.asks.map(a => [a.p_value.name, a.p_value.town]), [['304 Union Ave', 'Fair Haven']]); await t.ctx.close();
    T.dev_asks = []; T.dev_pipeline[0].window_start = D(60); T.dev_pipeline[0].window_end = D(70); t = await nd(T); p = t.page; await p.click('[data-pe="90001"]'); check('board: a line with other dates in Asana says they come first', /^Its other dates in Asana come first on the list: aiming .+\.$/.test(await p.textContent('#peFirst')), true); await p.click('[data-pe="90001"]');
    await p.click('#ndAdd'); await add('Le Rêve', 'FL'); check('board: one in Graveyard too', [await t.see('#ndAddHost [role="alert"]', 'Le Rêve is in the pipeline already, under Graveyard.'), t.asks.length], [true, 0]);
    await add('12 Oak Street', 'NJ'); check('board: a development here with no line of its own is the same place', [await t.see('#ndAddHost [role="alert"]', '12 Oak St is on New Dev already.'), t.asks.length], [true, 0]);
    await add('First Point', 'NJ'); await t.see('#ndAddHost .pe-say', 'Going to Asana'); t.answer('failed', { like: { gid: '77', name: 'First Pt' } }, 'Asana has a task that may be this one already. Nothing was made. Ask Matt');
    check('board: one Asana has and the board doesn\'t is linked there', [await t.see('#ndAddHost .pe-say', 'Open First Pt in Asana'), await p.$eval('#ndAddHost .pe-say a', a => a.getAttribute('href'))], [true, 'https://app.asana.com/0/0/77']);
    await p.click('#ndAdd'); await add('Second Point', 'NJ'); check('board: another one added: the first one\'s failure is still said', [await t.see('#ndAddHost', 'Going to Asana'), await t.see('#ndAddHost', 'First Point. Not added'), t.errs], [true, true, []]); await t.ctx.close();
    t = await open(browser, ND + '#line-90002', world({ lines: LINES() })); await t.page.waitForSelector('[data-pe]'); check('board: a link to a line keeps the focus on it', await t.alone('#line-90002'), true); await t.ctx.close();
    t = await nd(world({ lines: LINES() }), { noTable: true }); check('board: before the database has it, as before', [await t.page.$$eval('[data-pe]', l => l.length), await t.page.$$eval('.nd-pl', l => l.length), t.errs], [0, 3, []]); await t.ctx.close();
    t = await nd(world({ lines: LINES() }), { drop: /pipeline-edit\.js|dev-asks\.js/ }); check('board: its scripts didn\'t arrive: as before', [await t.page.$$eval('.nd-pl', l => l.length), t.errs], [3, []]); await t.ctx.close();
    for (const [key] of KEYS) { t = await nd(world({ lines: LINES() }), { viewAs: key }); const b = await t.page.$('[data-pe]'); if (b) { await b.click(); check('board, View as ' + key + ': can\'t be sent', await t.page.isDisabled('#peGo'), true); } check('board, View as ' + key + ': nothing goes out', [t.asks.length, t.errs], [0, []]); await t.ctx.close(); }

    for (const [who, T4, o, want] of [['switched off', world({ lines: LINES(), off: true }), {}, [0, false]], ['an agent', world({ lines: LINES() }), { member: person('team', 'NJ') }, [0, false]], ['marketing', world({ lines: LINES() }), { member: person('marketing', 'NJ') }, [0, false]], ['ops in Florida', world({ lines: LINES() }), { member: person('ops', 'FL') }, [1, true]]]) {
      t = await nd(T4, o); check('board, who: ' + who, [[await t.page.$$eval('[data-pe]', l => l.length), await t.page.isVisible('#ndAdd')], t.errs], [want, []]); await t.ctx.close();
    }
    t = await nd(world({ lines: LINES() }), { phone: true }); p = t.page; await t.snap('phone-under', '#board'); await p.click('#ndTabs [data-v="pipe"]'); await p.click('[data-pe="90001"]');
    check('board, phone: the form fits, a finger\'s width, no zoom', [await t.fits(), await t.small('.pe-form')], [true, []]); await t.snap('phone-board', '#board');
    await p.click('[data-pe-no]'); await p.click('.nd-addp'); check('board, phone: so does a new line', [await t.fits(), await t.small('.pe-form'), t.errs], [true, [], []]); await t.snap('phone-board-add', '#board'); await t.ctx.close();
  } catch (e) { failures.push('stopped: ' + e.stack); } finally { await browser.close(); }
  if (failures.length) { console.log(failures.length + ' of ' + (pass + failures.length) + ' checks FAILED:\n  - ' + failures.join('\n  - ')); process.exit(1); }
  console.log('All ' + pass + ' checks passed.');
})();
