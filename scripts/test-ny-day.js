/* The team's day is New York's, on every device and in the desktop app (GVC_MARKETS.nyDay): node scripts/test-ny-day.js
   The same checks run on four clocks, each in a program of its own, as a clock can't be changed for sure once Node is running. */
'use strict';
const path = require('path'), { spawnSync } = require('child_process');
const ZONES = ['America/Denver', 'America/New_York', 'UTC', 'Pacific/Auckland'];

if (!process.env.NY_DAY_ZONE) {
  let bad = 0, n = 0;
  for (const z of ZONES) {
    const r = spawnSync(process.execPath, [__filename], { env: Object.assign({}, process.env, { TZ: z, NY_DAY_ZONE: z }), encoding: 'utf8' });
    const m = /(\d+) passed, (\d+) failed/.exec(r.stdout || '');
    n += m ? +m[1] : 0; if (r.status !== 0 || !m) { bad++; console.log(z + '\n' + r.stdout + r.stderr); }
  }
  console.log(n + ' passed on ' + ZONES.length + ' clocks, ' + bad + ' clocks failed'); process.exit(bad ? 1 : 0);
}

let pass = 0, fail = 0;
const check = (name, got, want) => { if (JSON.stringify(got) === JSON.stringify(want)) pass++; else { fail++; console.log('FAIL ' + name + '\n  expected ' + JSON.stringify(want) + '\n  got      ' + JSON.stringify(got)); } };
const MK = require('../assets/js/markets.js'), TM = require('../assets/js/to-make.js'), D = require('../assets/js/dev-asks.js');

check('the clock is the one asked for', Intl.DateTimeFormat().resolvedOptions().timeZone, process.env.NY_DAY_ZONE);

/* both sides of midnight in New York and in Denver, in winter and in summer; and the two nights the clocks change */
const AT = {
  '2027-01-02T04:59:59Z': '2027-01-01', '2027-01-02T05:00:00Z': '2027-01-02',   // New York's midnight, winter
  '2027-01-02T06:59:59Z': '2027-01-02', '2027-01-02T07:00:00Z': '2027-01-02',   // Denver's midnight, two hours on
  '2027-07-02T03:59:59Z': '2027-07-01', '2027-07-02T04:00:00Z': '2027-07-02',   // the same in summer
  '2027-07-02T05:59:59Z': '2027-07-02', '2027-07-02T06:00:00Z': '2027-07-02',
  '2027-01-01T00:30:00Z': '2026-12-31',                                          // New Year's Eve, 7:30 PM
  '2027-03-14T04:59:59Z': '2027-03-13', '2027-03-14T05:00:00Z': '2027-03-14',   // the clocks go on at 2 AM on March 14
  '2027-03-14T07:30:00Z': '2027-03-14', '2027-03-15T03:59:59Z': '2027-03-14', '2027-03-15T04:00:00Z': '2027-03-15',
  '2027-11-07T03:59:59Z': '2027-11-06', '2027-11-07T04:00:00Z': '2027-11-07',   // and back at 2 AM on November 7
  '2027-11-07T06:30:00Z': '2027-11-07', '2027-11-08T04:59:59Z': '2027-11-07', '2027-11-08T05:00:00Z': '2027-11-08'
};
for (const k of Object.keys(AT)) check(k, [MK.nyDay(k), MK.nyDay(new Date(k)), MK.nyDay(Date.parse(k))], [AT[k], AT[k], AT[k]]);
check('as the database writes a time', [MK.nyDay('2027-01-02T04:59:59.123456+00:00'), MK.nyDay('2027-01-02T05:00:00+00:00')], ['2027-01-01', '2027-01-02']);
check('what isn\'t a time', [MK.nyDay('soon'), MK.nyDay(NaN)], ['', '']);

const Real = Date;
const at = (iso, fn) => { const t = Real.parse(iso); global.Date = class extends Real { constructor(...a) { super(...(a.length ? a : [t])); } static now() { return t; } }; try { return fn(); } finally { global.Date = Real; } };
check('nothing means now', [at('2027-01-02T04:59:59Z', () => MK.nyDay()), at('2027-01-02T05:00:00Z', () => MK.nyDay(null))], ['2027-01-01', '2027-01-02']);

/* a change to a development: the last year allowed is ten years on from New York's year */
check('ten years ahead, on New Year\'s Eve in New York', at('2027-01-01T04:30:00Z', () => [D.problem('dates', { due: '2036-12-31' }), !!D.problem('dates', { due: '2037-01-01' })]), [null, true]);
check('...and half an hour later', at('2027-01-01T05:00:00Z', () => D.problem('dates', { due: '2037-12-31' })), null);

/* To make next: a contract signed 30 days ago still gets its post, one signed 31 days ago doesn't, and the clock changes in between don't move it */
const post = (today, on) => TM.items({ stage: 'In contract', milestones: { contractOn: on }, asana: { checklist: [{ steps: [{ name: 'Discuss Contract Signed Post', done: false }] }] } }, { stage: 'In contract' }, [], today).map(x => x.kind).join();
check('thirty days back', [['2027-01-31', '2027-01-01', '2026-12-31'], ['2027-03-20', '2027-02-18', '2027-02-17'], ['2027-11-20', '2027-10-21', '2027-10-20']].map(([t, a, b]) => [post(t, a), post(t, b)]), [['post', ''], ['post', ''], ['post', '']]);

/* the workspace's own day, and a moment's: every page's "late", "today" and "ago" come from these two */
const W = require('../assets/js/workspace-data.js'), FX = require('../assets/js/asana-fix.js');
for (const k of Object.keys(AT)) check('the workspace, ' + k, [at(k, () => W.today()), W.today(new Date(k)), W.day(k), W.day(k.replace('Z', '+00:00')), FX.nyDay(Date.parse(k))], Array(5).fill(AT[k]));
check('a plain date stays as it is', [W.day('2027-01-01'), W.day(null), W.day('')], ['2027-01-01', null, null]);
const LATE = iso => at(iso, () => { const j = W.buildJobs({ properties: [], pitches: [], devProjects: [{ id: 'd', slug: 'x', name: 'Sample House', market: 'NJ', status: 'active', facts: {}, milestones: {}, overview: { open: [{ label: 'Frame', on: '2027-01-01' }] } }] }, W.today(), {})[0]; return [!!j, W.dateLine(j, W.today(), 14).tone]; });
const before = LATE('2027-01-02T04:59:59Z'), after = LATE('2027-01-02T05:00:00Z');
check('a step due January 1 is late once New York\'s day is over, not before', [before[0], before[1] === 'late', after[1] === 'late'], [true, false, true]);
check('the year is said by New York\'s year', [at('2027-01-01T04:30:00Z', () => W.fmtDay('2026-12-20')), at('2027-01-01T05:00:00Z', () => W.fmtDay('2026-12-20'))].map(s => /2026/.test(s)), [false, true]);

/* one calculation: the files that were on the device's clock or the PC's ask markets.js */
const read = f => require('fs').readFileSync(path.join(__dirname, '..', f), 'utf8');
check('no file works the day out for itself again', ['assets/js/dev-asks.js', 'assets/js/deals-page.js', 'assets/js/asana-fix.js', 'helper/asana-sync.js', 'helper/de-sync.js'].filter(f => !/nyDay\((ms)?\)/.test(read(f)) || /new Date\(\)\.toISOString\(\)\.slice\(0, 10\)|\.getFullYear\(\)/.test(read(f))), []);

check('no workspace page reads a day off the device\'s clock', ['index.html', 'job/index.html', 'deals/index.html', 'match/index.html', 'calendar/index.html'].filter(f => /\.getFullYear\(|\.getDate\(|new Date\(\)\.toISOString\(\)\.slice/.test(read('workspace/' + f))), []);

console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
