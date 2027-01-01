/* ============================================================
   The look at Asana that changes nothing (helper/stage-look.js; R11).
     node scripts/test-stage-look.js
   Asana is a made-up stand-in; any call that isn't a GET fails the test. Every number and address is made up.
   ============================================================ */
'use strict';
const fs = require('fs'), path = require('path'), os = require('os');
process.env.GVC_HELPER_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-stage-look-'));
const SL = require('../helper/stage-look.js');
let pass = 0, fail = 0;
function check(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  ok ? pass++ : fail++;
  if (!ok) console.log('  FAIL ' + name + '\n      expected ' + JSON.stringify(want) + '\n      got      ' + JSON.stringify(got));
}
const NJ = '9990000000000003', TASK = '9990000000000100';
const e = (name, list) => ({ gid: 'f-' + name, name, resource_subtype: 'enum', enum_options: list.map((n, i) => ({ gid: name + i, name: n, enabled: true })) }), txt = name => ({ gid: 'f-' + name, name, resource_subtype: 'text' });
const FIELDS = () => [e('Listing Status', ['Active', 'In Prep to List', 'Graveyard', 'Lead']), e('Deal Side', ['List Side', 'Landlord']), e('Sale/Rent', ['For Sale', 'For Rent']), e('📍 State', ['New York', 'New Jersey']), e('📍 City/Hood', ['Red Bank']), txt('🛜 Google Drive Link'), txt('🧑‍💼 Point Person'), ...['🗓️ Pitch', '🗓️ Listing Date', '🗓️ AO Date', '🗓️ CS Date', '🗓️ Closing Date'].map(name => ({ gid: 'f-' + name, name, resource_subtype: 'date' }))];
const SECTIONS = ['🟡 In Prep to List', '🟢  Active', '🪦 Graveyard', '🏗️TJ New Dev', '👋 Leads', '🤝 Accepted Offer/Attorney Review', '📝 In Contract', '💰 Post-Closing', '✅ Complete'].map((name, i) => ({ gid: 's' + i, name }));

/* st: what the task is now; `move` runs on the given sleep */
function asana(o) {
  o = o || {};
  const calls = [], st = { section: 2, subs: 1, followers: 2, comments: 0 };
  const call = async (method, p) => {
    calls.push(method);
    if (method !== 'GET') throw new Error('a write reached Asana: ' + method);
    if (/custom_field_settings/.test(p)) return (o.fields || FIELDS()).map(f => ({ custom_field: f }));
    if (/\/sections/.test(p)) return o.sections || SECTIONS;
    if (/\/subtasks/.test(p)) return Array.from({ length: st.subs }, (_, i) => ({ gid: 'k' + i, name: 'Step', completed: false }));
    if (/\/stories/.test(p)) return Array.from({ length: st.comments }, () => ({ type: 'comment' }));
    return { gid: TASK, name: '12 Test Ln', completed: false, followers: Array.from({ length: st.followers }, (_, i) => ({ gid: 'u' + i, name: 'Some Person' })),
      memberships: [{ project: { gid: NJ, name: 'NJ Listings' }, section: SECTIONS[st.section] }, { project: { gid: '9990000000000009', name: 'ND Pipeline' }, section: { gid: 'x', name: 'Closed' } }],
      custom_fields: [{ gid: 'fS', name: 'Listing Status', resource_subtype: 'enum', enum_value: { name: st.section === 2 ? 'Graveyard' : 'Active' } }] };
  };
  return { call, calls, st };
}
const go = async (argv, a, onNap) => { const said = [], naps = []; const r = await SL.main(argv, { cfg: { asana: { listings: { NJ, NYC: NJ } } }, call: a.call, say: s => said.push(s), sleep: async ms => { naps.push(ms); if (onNap) onNap(naps.length); } }).catch(x => ({ err: x.message })); return { r, said, naps }; };

(async () => {
  { const a = asana(), x = await go(['NJ'], a);
    check('a market: its sections and fields are listed and found, by reads only', [x.r, x.said[1], a.calls], [{ ok: true, missing: [] }, 'Sections: ' + SECTIONS.map(s => s.name).join(' | '), ['GET', 'GET']]); }
  { const a = asana({ fields: FIELDS().filter(f => f.name !== '🧑‍💼 Point Person').map(f => (f.name === 'Deal Side' ? e('Deal Side', ['List Side']) : f)), sections: SECTIONS.filter((s, i) => i < 2 || i > 4) }), x = await go(['NJ'], a);
    check('a market: what is missing is named', x.r, { ok: false, missing: ['section "graveyard": 0 found, one is needed', 'section "tj new dev": 0 found, one is needed', 'section "leads": 0 found, one is needed', 'Deal Side choice "Landlord"'] }); }
  { const no = FIELDS().filter(f => f.name !== '🧑‍💼 Point Person'), nj = await go(['NJ'], asana({ fields: no })), ny = await go(['NYC'], asana({ fields: no }));
    check('a market: Point Person is expected in New York only', [nj.r, nj.said.some(s => /Point Person/.test(s)), ny.r], [{ ok: true, missing: [] }, false, { ok: false, missing: ['field 🧑‍💼 Point Person'] }]); }
  { const no = n => FIELDS().filter(f => f.name !== n), miss = async (m, fields) => (await go([m], asana({ fields }))).r.missing;
    check('a market: the dates a forward move writes are expected as dates; AO Date in New York only', [await miss('NJ', no('🗓️ AO Date')), await miss('NYC', no('🗓️ AO Date')), await miss('NJ', no('🗓️ CS Date').concat([txt('🗓️ CS Date')]))], [[], ['date field 🗓️ AO Date'], ['date field 🗓️ CS Date']]); }
  { const a = asana(), x = await go([TASK], a);
    check('a task: its status, every project and section it is in, and the three counts', x.said, ['Now', '  Status: Graveyard', '  In: NJ Listings / 🪦 Graveyard; ND Pipeline / Closed', '  1 subtask, 2 followers, 0 comments']);
    check('a task: nobody is named', /Some Person/.test(x.said.join()), false); }
  { const a = asana(), x = await go([TASK, 'watch'], a, n => { if (n === 3) a.st.section = 1; if (n === 5) a.st.subs = 17; });
    check('watch: waits for the move, then looks 5, 15 and 30 seconds and 5 minutes after', [x.naps, x.r.looks.map(l => l.at)], [[5000, 5000, 5000, 5000, 10000, 15000, 270000], ['Now', '5 seconds after the move', '15 seconds after the move', '30 seconds after the move', '5 minutes after the move']]);
    check('watch: says what was added', x.said.filter(s => /Since before/.test(s)), ['+0', '+16', '+16', '+16'].map(n => '  Since before: ' + n + ' subtasks, +0 followers, +0 comments'));
    check('watch: every call is a GET', a.calls.every(m => m === 'GET'), true); }
  { const a = asana(), x = await go([TASK, 'watch'], a); check('watch: nobody moves it: it stops after ten minutes', [x.r.ok, x.naps.length], [false, 120]); }
  for (const argv of [[], ['CT'], ['NJ', 'watch'], [TASK, 'move'], [TASK, 'watch', 'x']]) check('refused: ' + JSON.stringify(argv), /^node helper/.test((await go(argv, asana())).r.err), true);
  for (const m of ['POST', 'PUT', 'DELETE', 'PATCH']) { let sent = 0, err = ''; await SL.getOnly(async () => { sent++; })(m, '/tasks/1').catch(x => { err = x.message; }); check('a ' + m + ' is refused before it leaves', [sent, /only looks/.test(err)], [0, true]); }
  const src = fs.readFileSync(path.join(__dirname, '..', 'helper', 'stage-look.js'), 'utf8');
  check('the file names no write verb, no Asana address and no project number', [/'(POST|PUT|PATCH|DELETE)'|app\.asana\.com|\bfetch\(/.test(src), /\b\d{12,}\b/.test(src)], [false, false]);
  if (fail) { console.log(pass + ' passed, ' + fail + ' failed'); process.exit(1); }
  console.log(pass + ' passed');
})().catch(x => { console.log('  FAIL ' + (x.stack || x)); process.exit(1); });
