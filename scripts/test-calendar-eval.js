/* node scripts/test-calendar-eval.js : the model test's subscription route stays inside the day's allowance, counted with the
   desktop app's own questions, and carries on the next night (scripts/calendar-eval.js). Made-up events; nothing is asked. */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const { overNights } = require('./calendar-eval.js');
let pass = 0; const bad = [];
const check = (name, got, want) => { if (JSON.stringify(got) === JSON.stringify(want)) pass++; else bad.push(name + '\n      expected ' + JSON.stringify(want) + '\n      got      ' + JSON.stringify(got)); };

(async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-eval-')), file = path.join(home, 'answers.json');
  const kinds = [{ work: 'yes', kind: 'other_work' }, { work: 'unsure', kind: 'other_work' }, { work: 'yes', kind: 'other_work', cancelled: true }, { work: 'yes', kind: 'buyer_showing' }, { work: 'no', kind: 'other_work' }];
  const labels = [], byKey = {};
  for (let i = 0; i < 200; i++) {
    const key = 'k' + i; labels.push(Object.assign({ key }, kinds[i % 5]));
    byKey[key] = { key, copies: [{ calendar: 'NYC - All', event: { id: key, summary: 'Made up ' + (i % 5) + ' number ' + i, start: { dateTime: '2026-12-01T10:00:00-05:00' }, end: { dateTime: '2026-12-01T11:00:00-05:00' } } }], siblings: [] };
  }
  let now = new Date(2026, 11, 28, 22, 0).getTime();
  const usage = (day, claude) => fs.writeFileSync(path.join(home, 'usage.json'), JSON.stringify({ day, claude }));
  const asked = [];
  const ask = async prompt => { asked.push(/Made up (\d)/.exec(prompt)[1]); return { work: 'yes', kind: 'other_work', cancelled: false, place: -1, agentInitials: '' }; };
  const run = extra => overNights(Object.assign({ labels, byKey, places: [], model: 'm', home, file, ask, now: () => now }, extra));

  usage('2026-12-28', 30);
  let a = await run();
  check('a night stops at 140, the app\'s 30 included', [asked.length, Object.keys(a).length], [110, 110]);
  check('personal first, then buyer showings, then cancelled', [asked.slice(0, 40), asked.slice(40, 80), asked.slice(80, 110)].map(x => Array.from(new Set(x)).join('')), ['4', '3', '2']);
  await run();
  check('run again the same day: nothing more', asked.length, 110);
  now += 864e5;
  a = await run();
  check('the next day it carries on, and nothing is asked twice', [asked.length, Object.keys(a).length], [200, 200]);

  { const h2 = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-eval-')); let q = 0; const one = async () => { q++; return ask('Made up 9'); };
    for (const m of ['m1', 'm2']) await run({ home: h2, model: m, file: path.join(h2, m + '.json'), ask: one });
    check('two models tested on one day share the allowance', q, 140); fs.rmSync(h2, { recursive: true, force: true }); }
  now += 864e5;
  const file2 = path.join(home, 'b.json'); let n = 0;
  await run({ file: file2, ask: async () => { n++; throw Object.assign(new Error('not signed in'), { status: 401 }); } });
  check('a no from Claude Code stops the night at once', n, 1);
  n = 0;
  await run({ file: path.join(home, 'c.json'), ask: async () => { n++; throw new Error('no answer'); } });
  check('three failures in a row stop it', n, 3);
  fs.rmSync(home, { recursive: true, force: true });
  bad.forEach(b => console.log('FAIL ' + b));
  console.log('calendar eval: ' + (bad.length ? bad.length + ' FAILED, ' : 'all ') + pass + ' checks passed');
  process.exit(bad.length ? 1 : 0);
})().catch(e => { console.log('Failed: ' + e.stack); process.exit(1); });
