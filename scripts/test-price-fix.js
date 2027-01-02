/* the rules of a price change and a contract price (assets/js/price-fix.js): node scripts/test-price-fix.js. Every figure is made up */
'use strict';
const P = require('../assets/js/price-fix.js'), FX = require('../assets/js/asana-fix.js');
let pass = 0; const failures = [];
const check = (name, got, want) => { const g = JSON.stringify(got), w = JSON.stringify(want); if (g === w) pass++; else failures.push(name + '\n      expected ' + w + '\n      got      ' + g); };
const now = Date.parse('2027-01-01T17:00:00Z'), ago = m => new Date(now - m * 60000).toISOString(), CUR = P.ASANA.current, ORI = P.ASANA.original;
const row = (o, f, a) => { const r = Object.assign({ id: 'p1', market: 'NYC', stage: 'Live', kind: 'sale', asana_gid: '1' }, o);
  r.asana = Object.assign({ gid: '1', name: '7 Made Up Rd - 2', section: 'Active', fields: Object.assign({ 'Sale/Rent': 'For Sale', [CUR]: 2000000, [ORI]: 2100000 }, f) }, a); return r; };

/* ---------- a typed price ---------- */
[['$2,495,000', 2495000], ['2495000', 2495000], ['2.495m', 2495000], ['2,495,000.00', 2495000], [' $ 2.5 million ', 2500000], ['750k', 750000], ['2,495k', 2495000], ['1.1M', 1100000], ['500', 500], ['500,000,000', 500000000], ['8500.0', 8500], ['2.4950001m', 'Leave off the cents.'],
  ['2495000.50', 'Leave off the cents.'], ['2.495', 'Type one price, like $2,495,000.'], ['2,49,500', 'Type one price, like $2,495,000.'], ['2495000 2500000', 'Type one price, like $2,495,000.'], ['2.4-2.5m', 'Type one price, like $2,495,000.'], ['about 2m', 'Type one price, like $2,495,000.'],
  ['-5000', 'Type one price, like $2,495,000.'], ['1e6', 'Type one price, like $2,495,000.'], ['', 'Type the price.'], [null, 'Type the price.'], ['499', 'That has to be between $500 and $500,000,000.'], ['0', 'That has to be between $500 and $500,000,000.'], ['500000001', 'That has to be between $500 and $500,000,000.'], ['501m', 'That has to be between $500 and $500,000,000.']
].forEach(x => { const r = P.read(x[0], false); check('typed ' + JSON.stringify(x[0]), r.no || r.n, x[1]); });
check('a rent, in its own words', [P.read('', true).no, P.read('lots', true).no], ['Type the rent.', 'Type one monthly rent, like $8,500.']);
check('the same again', [P.refuse(2000000, '2m', false), P.refuse(null, '2m', false)], [{ no: 'Nothing has changed.' }, { n: 2000000 }]);

/* ---------- which field ---------- */
['Pitch', 'Prep'].forEach(s => check(s, [1, 0, null, '', undefined].map(c => P.fieldOf(s, c)), ['current', 'original', 'original', 'original', 'original']));
['Live', 'Accepted offer', 'In contract'].forEach(s => check(s, [1, 0, null].map(c => P.fieldOf(s, c)), ['current', 'current', 'current']));
['Sold', 'Rented', 'Off market', 'Archived', undefined].forEach(s => check('none at ' + s, P.fieldOf(s, 1), null));

/* ---------- which listings ---------- */
const f = (o, x, a) => { const r = P.fits(row(o, x, a)); return r.ok || r.no; };
check('a listing', f(), true);
check('a rental', f({ kind: 'rental' }, { 'Sale/Rent': 'For Rent' }), true);
check('a rental by its name', f({ kind: 'rental' }, { 'Sale/Rent': null }, { name: '7 Made Up Rd - 2 (Rental)' }), true);
check('blank', f({}, { 'Sale/Rent': null }), P.NO.blank);
check('both', [f({}, { 'Sale/Rent': 'For Sale or Rent' }), f({ kind: 'rental' }, { 'Sale/Rent': 'For Sale or Rent' }, { name: '7 Made Up Rd - 2 (Rental)' })], [P.NO.both, P.NO.both]);
check('the other kind', [f({}, { 'Sale/Rent': 'For Rent' }), f({ kind: 'rental' })], [P.NO.rental, P.NO.sale]);
check('being built', f({ stage: 'Prep', dev_project_id: 'd' }, {}, { section: '🏗️TJ New Dev' }), P.NO.building);
check('a development\'s home with its own task', f({ dev_project_id: 'd' }), true);
check('nothing said for', [f({ asana_gid: null }), f({ side: 'buy' }), f({ stage: 'Archived' }), f({}, {}, { gone: 'x' }), f({}, {}, { name: 'x [Duplicate]' }), f({ stage: 'Sold' }), f({ stage: 'Off market' })], ['', '', '', '', '', '', '']);
{ const r = row(); delete r.asana.fields[CUR]; check('no such field in Asana', P.fits(r), { ok: false, no: '' }); }
const c = (o, x) => P.fitsContract(row(o, x));
check('the contract line', ['Pitch', 'Prep', 'Live', 'Accepted offer', 'In contract', 'Sold', 'Rented', 'Off market', 'Archived'].filter(s => c({ stage: s })), ['Accepted offer', 'In contract', 'Sold']);
check('never on a rental, both or blank', [c({ stage: 'In contract', kind: 'rental' }, { 'Sale/Rent': 'For Rent' }), c({ stage: 'In contract' }, { 'Sale/Rent': 'For Sale or Rent' }), c({ stage: 'In contract' }, { 'Sale/Rent': null }), c({ stage: 'In contract' }, { 'Sale/Rent': 'For Rent' })], [false, false, false, false]);

/* ---------- the question ---------- */
const q = (to, was, o) => P.question(Object.assign({ to, was }, o));
check('30% and no more', [q(1400000, 2000000), q(1399999, 2000000), q(2600000, 2000000), q(2600001, 2000000)], ['', 'Is $1,399,999 right? It was $2,000,000.', '', 'Is $2,600,001 right? It was $2,000,000.']);
check('small for a sale, large for a rent', [q(49999, null), q(50000, null), q(100001, null, { rental: true }), q(100000, null, { rental: true })], ['Is $49,999 right?', '', 'Is $100,001 right?', '']);
check('a contract price against the asking price', [q(1900000, null, { contract: true, asking: 2000000 }), q(190000, null, { contract: true, asking: 2000000 }), q(1900000, 190000, { contract: true, asking: 2000000 })], ['', 'Is $190,000 right? The asking price is $2,000,000.', 'Is $1,900,000 right? It was $190,000.']);

/* ---------- the form's sentences ---------- */
const ids = (o, r) => P.says(Object.assign({ row: r || row(), from: 2000000, to: 1900000, rows: [], now }, o)), only = l => l.map(x => x.id).join(), text = (l, k) => (l.find(x => x.id === k) || {}).text;
check('an active sale with no price from Elliman', only(ids()), 'change,tell,screen');
check('old and new price, and the field', text(ids(), 'change'), 'Asana\'s Current Price goes from $2,000,000 to $1,900,000.');
check('from blank', text(ids({ from: null }, row({}, { [CUR]: null })), 'change'), 'Asana\'s Current Price goes from blank to $1,900,000.');
check('the other field shown', text(ids({ from: null }, row({}, { [CUR]: 0 })), 'blank'), 'Asana\'s Current Price is blank. Its Original Price is $2,100,000.');
check('nothing typed yet', only(ids({ to: null }, row({ de: { price: 2000000 } }))), 'tell');
check('Elliman differs', text(ids({}, row({ de: { price: 2000000 } })), 'elliman'), 'Elliman last showed $2,000,000. If it is listed there, change it there too: our website and the pieces follow Elliman. The Overview and the office screens keep Elliman\'s price.');
check('Elliman agrees', only(ids({}, row({ de: { price: 1900000 } }))), 'change,tell');
const rent = (o, x) => row(Object.assign({ kind: 'rental' }, o), Object.assign({ 'Sale/Rent': 'For Rent', [CUR]: 9000, [ORI]: 9500 }, x));
check('a rental on Elliman', [text(ids({ to: 8500 }, rent({ de: { price: 9000 } })), 'elliman'), text(ids({ to: 8500, typedRent: true }, rent({ de: { price: 9000 } })), 'elliman')], ['Elliman last showed $9,000. If it is listed there, change it there too: the pieces follow Elliman. The Overview and the office screens keep Elliman\'s price.', 'Elliman last showed $9,000. If it is listed there, change it there too. The Overview and the office screens keep Elliman\'s price.']);
check('in a deal', [text(ids({ contract: true }, row({ stage: 'In contract' })), 'deal'), text(ids({}, row({ stage: 'Accepted offer' })), 'deal'), text(ids({}, rent({ stage: 'In contract' })), 'deal'), text(ids(), 'deal')],
  ['This is the asking price. The whole team sees it. The agreed price goes under Contract price.', 'This is the asking price. The whole team sees it.', 'This is the asking rent. The whole team sees it.', undefined]);
const tell = (o, x, a) => text(ids({}, row(o, x, a)), 'tell'), STEPS = n => 'Asana may add two steps: the price change email, for ' + n + ', and the change in Results, for Jonathan.', FOL = 'Asana may tell the people who follow this task.';
check('Asana\'s own price rule: each of the three states names whose steps they are, only while Active, for that state and never for a New Development', [tell(), tell({ market: 'NJ' }), tell({ market: 'FL' }), tell({ market: 'FL', stage: 'In contract' }, { '📍 State': 'Florida' }, { section: '🔵 In Contract' }), tell({ market: 'FL' }, { '📍 State': 'New Jersey' }), tell({ market: 'FL' }, { '📍 State': 'Florida', 'ℹ️ Property Type': 'New Development' })], [STEPS('Ayuen'), STEPS('James'), STEPS('Karl'), FOL, FOL, FOL]);
check('only in the Active section, whatever our stage says', [tell({ stage: 'In contract' }, {}, { section: '🔵In Contract' }), tell({ stage: 'Accepted offer' }, {}, { section: 'Accepted Offer/Attorney Review' }), tell({}, {}, { section: '🟢Active' }), tell({}, {}, { section: null }), tell({ stage: 'In contract' }, {}, { section: null })], [FOL, FOL, STEPS('Ayuen'), STEPS('Ayuen'), FOL]);
check('only its own state, never a new development', [tell({}, { '📍 State': 'New York' }), tell({}, { '📍 State': 'New Jersey' }), tell({}, { 'ℹ️ Property Type': 'New Development' })], [STEPS('Ayuen'), FOL, FOL]);
check('no steps, no word about a typo', only(ids({ rows: [{ id: 'w', field: 'price', status: 'done', asked_at: ago(60), done_at: ago(60), value: { field: 'current', from: 1, to: 2 } }] }, row({ market: 'FL' }, { 'ℹ️ Property Type': 'New Development' }))), 'change,tell,screen');
check('an original price adds no steps', text(ids({ from: 2100000 }, row({ stage: 'Prep' }, { [CUR]: null })), 'tell'), 'Asana may tell the people who follow this task.');
check('a pitch is on no screen', only(ids({ from: 2100000 }, row({ stage: 'Pitch' }, { [CUR]: null }))), 'change,tell');

/* ---------- while and after ---------- */
const w = (status, m, o, v) => Object.assign({ id: 'w' + m, field: 'price', status, asked_at: ago(m), done_at: status === 'done' || status === 'failed' ? ago(m) : null, value: Object.assign({ field: 'current', from: 2000000, to: 1900000, stage: 'Live' }, v) }, o);
const line = (rows, r) => { const l = P.lineOf(rows, r || row(), now); return l && [l.kind, l.text, l.act]; }, over = (rows, r) => P.overlay(rows, r || row(), now);
check('a typo soon after', [only(ids({ rows: [w('done', 60)] })), only(ids({ rows: [w('done', 1441)] })), only(ids({ rows: [w('done', 60, {}, { field: 'original' })] })), only(ids({ rows: [w('failed', 60)] }))], ['change,tell,typo,screen', 'change,tell,screen', 'change,tell,screen', 'change,tell,screen']);
check('on its way', [line([w('waiting', 1)]), over([w('waiting', 1)]), over([w('working', 9)])], [['waiting', 'Saving $1,900,000 to Asana. This takes about a minute.', null], 1900000, 1900000]);
check('not read back', [line([w('done', 2)]), over([w('done', 2)])], [['done', 'Asana has $1,900,000. This page catches up in a minute or two.', null], 1900000]);
check('read back', [line([w('done', 2)], row({}, { [CUR]: 1900000 })), over([w('done', 2)], row({}, { [CUR]: 1900000 }))], [null, null]);
check('changed in Asana since', [line([w('done', 2)], row({}, { [CUR]: 1850000 })), over([w('done', 2)], row({}, { [CUR]: 1850000 }))], [null, null]);
check('two saves, neither read back', over([w('done', 1, {}, { from: 1900000, to: 1800000 }), w('done', 3)]), 1800000);
const then = (status, o) => [w(status, 1, o, { from: 1900000, to: 1800000 }), w('done', 3)];
check('one that landed, then a try that came to nothing', [over(then('failed', { error: P.SAY.cap })), over(then('failed', { error: P.SAY.maybe })), over([w('waiting', 11, {}, { to: 1800000 }), w('done', 3)]), over(then('failed', { error: P.SAY.cap }), row({}, { [CUR]: 1900000 })), over(then('waiting'))], [1900000, 1900000, 1900000, null, 1800000]);
check('waited too long', [line([w('waiting', 11)]), over([w('waiting', 11)]), line([w('failed', 20, { error: P.SAY.old })]), line([w('waiting', 1441)])],
  [['old', '$1,900,000 was not sent. Matt\'s computer may have been off. Save it again.', null], null, ['old', '$1,900,000 was not sent. Matt\'s computer may have been off. Save it again.', null], null]);
const UN = ['unsure', 'Asana may or may not have $1,900,000. Check there before you try again.', null];
check('unclear', [line([w('working', 11)]), line([w('failed', 5, { error: P.SAY.maybe })]), line([w('failed', 5, { error: P.SAY.unsure + '.' })]), over([w('failed', 5, { error: P.SAY.maybe })]), line([w('failed', 1441, { error: P.SAY.maybe })])], [UN, UN, UN, null, null]);
check('unclear, and our copy says it: it landed; but not while an earlier save may not have been read back', [line([w('failed', 5, { error: P.SAY.maybe })], row({}, { [CUR]: 1900000 })), (line([w('failed', 1, { error: P.SAY.maybe }, { from: 1900000, to: 2000000 }), w('done', 3)]) || [])[0], line([w('failed', 1, { error: P.SAY.maybe }, { from: 1900000, to: 2000000 }), w('done', 11)])], [null, 'unsure', null]);
check('refused', [line([w('failed', 5, { error: P.SAY.cap })]), line([w('failed', 5, { error: '' })]), over([w('failed', 5, { error: P.SAY.cap })]), line([w('failed', 5, { error: 'Replaced' })])],
  [['failed', '$1,900,000 was not saved: that is all the changes for today. Change it in Asana. Nothing changed.', null], ['failed', '$1,900,000 was not saved: something went wrong. Tell Matt. Nothing changed.', null], null, null]);
const newer = v => w('failed', 5, { error: P.SAY.changed, seen: { v } });
check('Asana held another', line([newer(1950000)]), ['newer', 'On Jan 1, 2027, Asana had $1,950,000. Nothing was changed.', null]);
check('and our copy has caught up', line([newer(1950000)], row({}, { [CUR]: 1950000 })), ['newer', 'On Jan 1, 2027, Asana had $1,950,000. Nothing was changed.', { label: 'Change it to $1,900,000', from: 1950000, to: 1900000 }]);
check('Asana held nothing', line([newer(null)], row({}, { [CUR]: null })), ['newer', 'On Jan 1, 2027, the Current Price in Asana was empty. Nothing was changed.', { label: 'Save $1,900,000', from: null, to: 1900000 }]);
check('Asana says it already', line([newer(1900000)], row({}, { [CUR]: 1900000 })), null);
check('an older kind of row is no ask', [line([{ id: 'x', field: 'price', status: 'waiting', asked_at: ago(1), value: 1900000 }]), over([{ id: 'x', field: 'price', status: 'done', asked_at: ago(1), value: '1900000' }]), over([{ id: 'x', field: 'contract', status: 'waiting', asked_at: ago(1), value: { from: null, to: 1, stage: 'Sold' } }])], [null, null, null]);

/* ---------- the line under the large price ---------- */
const as = (shown, r, rows) => P.aside(r || row(), shown, rows || [], now);
check('beside another\'s price: what landed counts, whatever was tried after it', [as({ value: 2050000, source: 'DE' }, row({ de: { price: 2050000 } }), then('failed', { error: P.SAY.cap })), as({ value: 2050000, source: 'DE' }, row({ de: { price: 2050000 } }), then('waiting'))], ['Asana has $1,900,000. This page shows the last price from Elliman, $2,050,000.', 'Asana has $1,900,000. This page shows the last price from Elliman, $2,050,000.']);
check('Elliman\'s price stays', as({ value: 2050000, source: 'DE' }), 'Asana has $2,000,000. This page shows the last price from Elliman, $2,050,000.');
check('a typed rent', as({ value: 9200, source: 'typed' }, rent()), 'Asana has $9,000. The rent typed here, $9,200, shows first.');
check('any other source', as({ value: 2050000, source: 'doc' }), 'Asana has $2,000,000. This page shows $2,050,000.');
check('none', [as({ value: 2000000, source: 'DE' }), as({ value: 2000000, source: 'Asana' }), as(null), as({ value: 2050000, source: 'DE' }, row({ stage: 'Sold' })), as({ value: 2050000, source: 'DE' }, row({}, { 'Sale/Rent': 'For Rent' })), as({ value: 2050000, source: 'DE' }, row({}, { [CUR]: null, [ORI]: null }))], ['', '', '', '', '', '']);
check('the original, while current is blank', as({ value: 2050000, source: 'DE' }, row({}, { [CUR]: 0 })), 'Asana has $2,100,000. This page shows the last price from Elliman, $2,050,000.');
check('the one on its way', as({ value: 2050000, source: 'DE' }, row(), [w('waiting', 1)]), 'Asana has $2,000,000. This page shows the last price from Elliman, $2,050,000.');
check('one that has landed', as({ value: 2050000, source: 'DE' }, row(), [w('done', 1)]), 'Asana has $1,900,000. This page shows the last price from Elliman, $2,050,000.');

/* ---------- the contract price's line ---------- */
const last = { to: 1900000, by: 'Ops Person', at: ago(3000) }, tried = o => Object.assign({ to: 1950000, from: 1900000, status: 'failed', error: null, seen: null, asked_at: ago(5), done_at: ago(5) }, o), cl = a => { const l = P.contractLine(a, now); return [l.main, l.button, l.from, l.line && [l.line.kind, l.line.text, l.line.act && l.line.act.label]]; };
const NONE = 'nothing saved from here to show. Asana may already have one.', SAVED = '$1,900,000, last saved from here by Ops Person on Dec 30, 2026. Asana isn\'t read back, so check there before you rely on it.';
check('nothing', [cl({ last: null, tried: null, older: false }), cl(null)], [[NONE, 'Save it', null, null], [NONE, 'Save it', null, null]]);
check('saved', cl({ last, tried: null }), [SAVED, 'Change it', 1900000, null]);
check('a try never replaces it', cl({ last, tried: tried({ status: 'waiting' }) }), [SAVED, 'Change it', 1900000, ['waiting', 'Saving $1,950,000 to Asana. This takes about a minute.', null]]);
check('Asana held something else', cl({ last: null, tried: tried({ error: P.SAY.changed, seen: { v: 1800000 } }) }), [NONE, 'Save it', 1800000, ['newer', 'On Jan 1, 2027, Asana had $1,800,000. Nothing was changed.', 'Change it to $1,950,000']]);
check('Asana held nothing now', cl({ last, tried: tried({ error: P.SAY.changed, seen: { v: null } }) }), [SAVED, 'Change it', null, ['newer', 'On Jan 1, 2027, the Contract Price in Asana was empty. Nothing was changed.', 'Save $1,950,000']]);
check('an unclear one stays past a day, a refused one goes', [cl({ last, tried: tried({ error: P.SAY.maybe, asked_at: ago(9000) }) })[3][0], cl({ last, tried: tried({ error: P.SAY.cap, asked_at: ago(9000) }) })[3]], ['unsure', null]);
const cs = o => P.contractSays(Object.assign({ from: null, to: 1900000, older: false }, o));
check('the contract form', [only(cs()), only(cs({ to: null })), only(cs({ older: true }))], ['change,sees,tell,clear', 'sees,tell,clear', 'change,older,sees,tell,clear']);
check('its change', [text(cs(), 'change'), text(cs({ from: 1800000 }), 'change')], ['Asana\'s Contract Price becomes $1,900,000, if it is blank there now.', 'Asana\'s Contract Price goes from $1,800,000 to $1,900,000.']);

/* ---------- the log and the refusals ---------- */
check('the log\'s line', [P.logNote(1900000, 2000000), P.logNote(1900000, 1900000), P.logNote(1900000, null)], ['Price in Asana changed to $1,900,000. Elliman last showed $2,000,000.', 'Price in Asana changed to $1,900,000.', 'Price in Asana changed to $1,900,000.']);
check('what the database said', ['busy with the contract', 'busy with the price', 'busy', 'moved', 'changed', 'not your market'].map(m => P.said({ message: m, status: 400 })),
  ['A change to this listing\'s contract price is on its way to Asana. Try again in a few minutes.', 'A change to this listing\'s price is on its way to Asana. Try again in a few minutes.', FX.SAID.busy, P.SAID.moved, P.SAID.changed, P.SAID['not your market']]);

console.log(failures.length ? 'FAIL\n  ' + failures.join('\n  ') : 'ok'); console.log(pass + ' passed, ' + failures.length + ' failed'); process.exit(failures.length ? 1 : 0);
