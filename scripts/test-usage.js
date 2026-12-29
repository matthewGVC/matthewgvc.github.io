/* node scripts/test-usage.js: the helper's guard on paid questions to Claude and the daily usage line (helper/usage.js) */
const fs = require('fs'), os = require('os'), path = require('path');
const { createUsage, CLAUDE_A_DAY } = require('../helper/usage.js');
let pass = 0, fail = 0;
const check = (name, got, want) => { if (JSON.stringify(got) === JSON.stringify(want)) pass++; else { fail++; console.log(name + '\n      expected ' + JSON.stringify(want) + '\n      got      ' + JSON.stringify(got)); } };
const home = () => fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-usage-'));
(async () => {
  const D1 = new Date(2026, 11, 14, 9, 0).getTime(), DAY = 86400000;
  {
    const h = home(); let now = D1, calls = 0;
    const stops = [];
    const u = createUsage(h, { claudeADay: 3, now: () => now, onStop: w => stops.push(w) });
    const cal = u.guard(async () => { calls++; return 'a'; }, 'calendar'), fol = u.guard(async () => { calls++; return 'b'; }, 'folders');
    await cal(); await fol(); await cal();
    const e = await fol().then(() => null, x => x);
    check('the limit is shared by every job: the 4th question of the day is refused, unasked', [calls, e && e.stopAsking, /today's limit of 3 questions/.test(e && e.message)], [3, true, true]);
    await cal().catch(() => {});
    check('the stop is told once, not per refused question', [stops.length, /limit of 3/.test(stops[0])], [1, true]);
    check('status says so', [u.status().claude, u.status().jobs, !!u.status().blocked], [3, { calendar: 2, folders: 1 }, true]);
    check('a helper restart the same day keeps the count', createUsage(h, { claudeADay: 3, now: () => now }).status().claude, 3);
    const lines = [];
    u.tick(1200, m => lines.push(m)); u.tick(1500, m => lines.push(m));
    check('rows read are added up; no line during the day', [u.status().rows, lines.length], [1500, 0]);
    now = D1 + DAY;
    u.tick(1600, m => lines.push(m));
    check('a new day: one line for yesterday, and the count starts again', [lines.length, /^usage on 2026-12-14: 3 questions to Claude of 3 allowed \(calendar 2, folders 1\), about 1500 database rows read; questions were stopped: today's limit/.test(lines[0]), u.status().claude, u.status().rows, u.status().blocked], [1, true, 0, 100, null]);
    check('and questions go out again', await cal(), 'a');
  }
  {
    const h = home(); let now = D1, calls = 0;
    const u = createUsage(h, { now: () => now });
    const broke = u.guard(async () => { calls++; throw Object.assign(new Error('Your credit balance is too low'), { status: 400 }); }, 'calendar');
    const other = u.guard(async () => { calls++; return 1; }, 'folders');
    const e1 = await broke().then(() => null, x => x);
    const e2 = await other().then(() => null, x => x), e3 = await broke().then(() => null, x => x);
    check('a 4xx from Claude stops every job until tomorrow: one call went out, no more', [calls, e1.stopAsking, e2.stopAsking, e3.stopAsking, /400: Your credit balance/.test(e1.message)], [1, true, true, true, true]);
    check('a restart does not lift it', await createUsage(h, { now: () => now }).guard(async () => 1, 'x')().then(() => 'asked', x => x.stopAsking), true);
    now = D1 + DAY;
    check('the next day it asks again', await other(), 1);
    const flaky = u.guard(async () => { throw Object.assign(new Error('overloaded'), { status: 529 }); }, 'calendar');
    const e4 = await flaky().then(() => null, x => x);
    check('a 5xx is passed on and blocks nothing', [!!e4.stopAsking, u.status().blocked], [false, null]);
    const fast = u.guard(async () => { throw Object.assign(new Error('rate limited'), { status: 429 }); }, 'calendar');
    const e5 = await fast().then(() => null, x => x);
    check('a 429 passes too: it blocks nothing for the day', [!!e5.stopAsking, u.status().blocked], [false, null]);
    {
      const h3 = home(), stops = [];
      const u3 = createUsage(h3, { now: () => D1, onStop: w => stops.push(w) });
      const bad = u3.guard(async () => { await new Promise(r => setTimeout(r, 5)); throw Object.assign(new Error('invalid x-api-key'), { status: 401 }); }, 'calendar');
      await Promise.all([bad(), bad(), bad(), bad()].map(p => p.catch(() => {})));
      check('four questions in flight all turned down: the stop is told once', stops.length, 1);
    }
    {
      const u4 = createUsage(home(), { now: () => D1 });
      const e = await u4.guard(async () => { throw Object.assign(new Error('400 {"type":"error","error":{"type":"invalid_request_error","message":"Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits."}}'), { status: 400 }); }, 'calendar')().then(() => null, x => x);
      check('the stop says Claude\'s own sentence, not the raw answer', e.message, 'Claude turned the question down (400: Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits); nothing asks again until tomorrow');
    }
    {   // two programs on the PC, one count (the calendar's model test runs beside the helper)
      const run = async first => {
        const h5 = home(), app = createUsage(h5, { claudeADay: 150, now: () => D1 }), test = createUsage(h5, { now: () => D1 });
        let asked = 0; const q = app.guard(async () => { asked++; }, 'calendar'), appAsks = async n => { for (let i = 0; i < n; i++) await q().catch(() => {}); };
        if (first === 'app') { await appAsks(20); for (let i = 0; i < 120; i++) test.count('calendar test'); await appAsks(30); }
        else { for (let i = 0; i < 120; i++) test.count('calendar test'); await appAsks(50); }
        app.tick(500);
        return [asked, app.status().claude, test.status().claude, app.status().jobs.calendar, app.status().jobs['calendar test'], test.status().rows];
      };
      check('the app stops at 150 with the test\'s questions counted, the app first', await run('app'), [30, 150, 150, 30, 120, 500]);
      check('... and the test first', await run('test'), [30, 150, 150, 30, 120, 500]);
    }
    {   // a second model the key may not use: only its own questions stop
      const h6 = home(), stops = [], u6 = createUsage(h6, { now: () => D1, onStop: w => stops.push(w) }); let n = 0;
      const second = u6.guard(async () => { n++; throw Object.assign(new Error('403 {"error":{"message":"This model is not available to you."}}'), { status: 403 }); }, 'calendar', { alone: 'the second reading' });
      const e1 = await second().catch(x => x), e2 = await second().catch(x => x);
      check('alone: turned down once, then not asked again that day, and told once', [n, e1.stopAsking && e1.alone, e2.alone, stops], [1, true, true, ['Claude turned the second reading down (403: This model is not available to you); only that waits until tomorrow']]);
      check('alone: the folder guesses and the first reading go on', [await u6.guard(async () => 'folder', 'folders')(), await u6.guard(async () => 'first', 'calendar')(), u6.status().blocked], ['folder', 'first', null]);
      let after = 0; const again = createUsage(h6, { now: () => D1 });
      await again.guard(async () => { after++; }, 'calendar', { alone: 'the second reading' })().catch(() => {});
      check('alone: a restart doesn\'t ask again', after, 0);
      const next = createUsage(h6, { now: () => D1 + 86400000 });
      await next.guard(async () => { after++; }, 'calendar', { alone: 'the second reading' })();
      check('alone: the next day it is asked again', after, 1);
    }
    check('no ask, no guard (a helper with no key)', u.guard(null, 'x'), null);
    check('300 a day unless told otherwise', [CLAUDE_A_DAY, u.status().limit], [300, 300]);
    check('the file holds counts only', Object.keys(JSON.parse(fs.readFileSync(path.join(h, 'usage.json'), 'utf8'))).sort(), ['blocked', 'claude', 'day', 'jobs', 'rows']);
  }
  console.log(fail ? fail + ' FAILED, ' + pass + ' passed' : 'usage: all ' + pass + ' checks passed');
  process.exit(fail ? 1 : 0);
})();
