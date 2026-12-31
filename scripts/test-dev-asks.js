/* New development changed in Asana from the workspace: the shared rules and words (assets/js/dev-asks.js), then the desktop app's writer
   (helper/dev-asks.js) against a made-up Asana and database. Nothing live is read.   node scripts/test-dev-asks.js */
'use strict';
const D = require('../assets/js/dev-asks.js');
let pass = 0; const failures = [];
const check = (name, got, want) => { const g = JSON.stringify(got), w = JSON.stringify(want); if (g === w) pass++; else failures.push(name + '\n      expected ' + w + '\n      got      ' + g); };
const TODAY = '2026-12-31', bad = (k, v) => D.problem(k, v, TODAY);

/* ---------- 1. the rules and the words ---------- */
check('dates that are fine', [{ start: '2027-02-01', due: '2027-02-01' }, { start: null, due: '2027-02-05' }, { start: null, due: null }].map(v => bad('dates', v)), [null, null, null]);
check('dates that are not', [{ start: null, due: '2027-02-31' }, { start: '2027-02-06', due: '2027-02-05' }, { start: '2027-02-01', due: null }, { start: null, due: '2009-12-31' }, { start: null, due: '2037-01-01' }, { due: '2027-02-05', who: 'x' }].map(v => bad('dates', v)),
  ['That isn\'t a real date.', 'The start is after the due date.', 'A start needs a due date too.', 'Check the year of that date.', 'Check the year of that date.', D.SAID['bad value']]);
check('the last day allowed', bad('dates', { start: null, due: '2036-12-31' }), null);
check('a step that is fine', [bad('step', { name: 'Order tile', parentGid: '1' }), bad('step', { name: 'Order tile', section: '3. Construction', due: '2027-02-05' })], [null, null]);
check('a step that is not', [{ name: '  ', parentGid: '1' }, { name: 'x'.repeat(201), parentGid: '1' }, { name: 'a' }, { name: 'a', parentGid: '1', section: 's' }, { name: 'a', parentGid: '1', start: '2027-01-01' }].map(v => bad('step', v)),
  ['Give it a name.', 'That name is too long.', 'Choose where it goes.', 'Choose where it goes.', 'A start needs a due date too.']);
check('a house\'s lot', [null, 1, 2, 3, '1'].map(lot => bad('house', { lot })), [null, null, null, D.SAID['bad value'], D.SAID['bad value']]);
check('a house takes no address from the page', bad('house', { lot: 1, address: '1 Sample St' }), D.SAID['bad value']);
check('a line that is fine', [bad('line', { section: 'DD/Approvals' }), bad('line', { est: null }), bad('line', { units: 12, est: '2027-05-01' })], [null, null, null]);
check('a line that is not', [{}, { section: 'Leads' }, { units: 0 }, { units: 1.5 }, { units: '5' }, { units: 2001 }, { sellout: 1 }].map(v => !!bad('line', v)), [true, true, true, true, true, true, true]);
check('a new line', [bad('newline', { name: 'The Sample', state: 'FL', section: 'Imminent' }), bad('newline', { name: 'The Sample', state: 'NYC', section: 'Imminent' }), bad('newline', { name: 'The Sample', state: 'NJ' })],
  [null, 'Choose New Jersey or Florida.', 'Choose where it is in the pipeline.']);
check('a kind nobody knows', bad('price', {}), D.SAID['bad value']);

check('the database\'s refusals, the longer one first', [D.said({ message: 'not your market' }), D.said('not allowed'), D.said('boom')], [D.SAID['not your market'], D.SAID['not allowed'], 'It couldn\'t be sent. Try again.']);
check('a failure: only our own sentences are shown', [D.failed('dates', D.SAY.changed), D.failed('step', D.SAY.there), D.failed('line', 'HTTP 500 at /tasks/1')],
  ['Not saved: Asana has something newer. Nothing was changed.', 'Not added: it is in Asana already. Nothing was added.', 'Not saved: Asana did not answer. Check Asana.']);
check('a line leaving the open list says so', [D.question('line', { section: 'Graveyard' }), D.question('line', { section: 'Active' })],
  ['Move this to Graveyard in Asana\'s pipeline list? It leaves the open list here.', 'Change this in Asana\'s pipeline list?']);
check('a house says who hears of it, with a line and without', [true, false].map(line => /adds New Jersey's people to it, and they may get a notice\.$/.test(D.question('house', { line }))), [true, true]);
const words = Object.values(D.SAY).concat(Object.values(D.SAID), D.KINDS.map(k => D.question(k)), D.question('house', { line: true }));
check('no sentence says helper or DE, or uses a dash', words.filter(s => /helper|\bDE\b|[–—]/i.test(s)), []);

const sw = (detail, ago, ok) => ({ ok: ok !== false, detail, checked_at: new Date(1e12 - (ago || 0)).toISOString() }), has = (r, k, m) => D.switchHas(r, k, m, 1e12);
check('the switch', [has(sw('on:dates:NJ,dates:FL,step:NJ'), 'dates', 'FL'), has(sw('on:dates:NJ'), 'dates', 'FL'), has(sw('on:dates:NJ'), 'step', 'NJ'), has(sw('off'), 'dates', 'NJ'), has(sw('on:dates:NJ', 15 * 60000), 'dates', 'NJ'), has(sw('on:dates:NJ', 0, false), 'dates', 'NJ'), has(null, 'dates', 'NJ')],
  [true, false, false, false, false, false, false]);
check('the switch\'s word', [D.switchWord({ dates: ['NJ', 'FL'], line: ['NJ'] }), D.switchWord({}), D.switchWord({ dates: [] })], ['on:dates:NJ,dates:FL,line:NJ', 'off', 'off']);

const T = (gid, name, o) => Object.assign({ gid, name, parentGid: null, section: '3. Construction', completed: false }, o);
check('where a new step can go: each section, then its phases, finished ones last', D.phasesOf({ tasks: [T('1', 'Deed', { section: '1. Purchase / Acquisition' }), T('2', 'Demolition', { completed: true }), T('3', 'Framing'), T('4', 'Permit', { parentGid: '2', section: null }), T('5', 'Walls', { parentGid: '3', section: null }), T('6', 'Punch list')] }),
  [{ label: 'Purchase / Acquisition', section: '1. Purchase / Acquisition' }, { label: 'Construction', section: '3. Construction' }, { label: 'Framing', parentGid: '3', section: '3. Construction' }, { label: 'Demolition', parentGid: '2', section: '3. Construction' }]);
check('no schedule: nowhere', [D.phasesOf(null), D.phasesOf({ tasks: [] })], [[], []]);
check('a house\'s name', [D.houseName('315 Forman Ave', 2), D.houseName(' 12  Sample St ', null)], ['315 Forman Ave (House 2)', '12 Sample St']);
check('one name, whatever its capitals and spaces', [D.sameName('Order  Tile ', 'order tile'), D.sameName('Order tile', 'Order tiles')], [true, false]);

if (failures.length) { console.log('FAILED ' + failures.length + '\n  ' + failures.join('\n  ')); process.exit(1); }
console.log('All ' + pass + ' checks passed.');
