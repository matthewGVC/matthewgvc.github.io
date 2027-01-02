/* ============================================================
   Dates and fixes to Asana (assets/js/asana-fix.js, R9): which dates may be changed, what each may be, what each Errors line
   offers, and every sentence a person reads. Made-up listings only; nothing here touches a network.

   Plain Node:  node scripts/test-asana-fix.js
   ============================================================ */
'use strict';

const FX = require('../assets/js/asana-fix.js');
const MAP = require('../assets/js/asana-map.js');
const M = require('../assets/js/match-check.js');
const WORDS = require('../assets/js/words.js');
const { KEPT_FIELDS } = require('../helper/asana/allow.js');

let pass = 0;
const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}
const TODAY = '2026-12-21', NOW = Date.parse('2026-12-21T17:00:00Z');
const F = { pitchedOn: '🗓️ Pitch', exclusiveOn: '🗓️ Exclusive Date', exclusiveExpiresOn: '🗓️ Exclusive Expires', estListingOn: '🗓️ Est. Listing Date', listedOn: '🗓️ Listing Date', acceptedOfferOn: '🗓️ AO Date', contractOn: '🗓️ CS Date', boardPackageOn: '🗓️ BPS Date', boardInterviewOn: '🗓️ BI Date', boardApprovedOn: '🗓️ BA Date', ccOn: '🗓️ CC Date', closedOn: '🗓️ Closing Date', zip: '📍 Zip', listingUrl: '🛜 Elliman Link', listingStatus: 'Listing Status' };
const row = (fields, o) => Object.assign({ id: 'p1', market: 'NYC', kind: 'sale', side: 'list', stage: 'Live', asana_gid: 't1',
  asana: Object.assign({ gid: 't1', name: '1 Sample St - 2B', section: '🟢  Active', fields: Object.assign(Object.fromEntries(Object.values(F).map(k => [k, null])), fields) }, (o && o.asana) || {}) }, (o && o.row) || {});

/* ---------- the keys ---------- */
check('failedText: a known reason, one nobody can tell, and raw text from an older row', [FX.failedText(FX.SAY.initials), FX.failedText(FX.SAY.maybe), FX.failedText('Asana answered 500')],
  ['Asana could not be updated: an agent has no initials in Asana yet. Tell Matt.', 'Asana did not answer. Check Asana before trying again.', 'Asana could not be updated: something went wrong. Tell Matt.']);
const ALL = ['pitchedOn', 'exclusiveOn', 'exclusiveExpiresOn', 'estListingOn', 'listedOn', 'acceptedOfferOn', 'contractOn', 'boardPackageOn', 'boardInterviewOn', 'boardApprovedOn', 'ccOn', 'closedOn'], QUIET = ['pitchedOn', 'estListingOn', 'boardPackageOn', 'boardInterviewOn', 'boardApprovedOn'];
check('the fifteen keys, in the form\'s order', FX.KEYS, ALL.concat(['zip', 'listingUrl', 'listingStatus']));
check('each key\'s Asana field', FX.KEYS.map(k => FX.asanaField(k)), FX.KEYS.map(k => F[k]));
check('every one is a field the read keeps', FX.KEYS.filter(k => !KEPT_FIELDS.includes(FX.asanaField(k))), []);
check('the twelve dates are the fields the milestones are read from', FX.DATES.map(k => (MAP.DATE_FIELDS.find(d => d[0] === k) || [])[1]), FX.DATES.map(k => FX.asanaField(k)));
check('no other key is known', ['listingOn', 'price', 'toString', ''].map(k => FX.has(k)), [false, false, false, false]);
check('a sale\'s names', FX.formKeys('sale').map(k => FX.label(k, 'sale')), ['Pitch', 'Exclusive starts', 'Exclusive ends', 'Est. listing', 'Listed', 'Offer accepted', 'Contract signed', 'Board package', 'Board interview', 'Board approved', 'Contract closing', 'Closed']);
check('a rental\'s names, with no contract closing', FX.formKeys('rental').map(k => FX.label(k, 'rental')), ['Pitch', 'Exclusive starts', 'Exclusive ends', 'Est. listing', 'Listed', 'Application accepted', 'Lease signed', 'Board package', 'Board interview', 'Board approved', 'Rented']);
check('only the pitch, est. listing and board dates are the quiet ones', FX.DATES.filter(k => FX.TABLE[k].quiet), QUIET);

/* ---------- which boxes show, by stage ---------- */
const empty = Object.fromEntries(ALL.map(k => [k, null]));
const boxes = (stage, h, kind) => { const p = FX.formParts(stage, kind || 'sale', Object.assign({}, empty, h)); return [p.main, p.more]; };
const REST = (main, kind) => FX.formKeys(kind || 'sale').filter(k => !main.includes(k));
const AT = { 'Prep': ['exclusiveOn', 'exclusiveExpiresOn', 'estListingOn'], 'Live': ['exclusiveOn', 'exclusiveExpiresOn', 'listedOn', 'acceptedOfferOn'], 'Off market': ['exclusiveOn', 'exclusiveExpiresOn', 'listedOn', 'closedOn'] };
check('boxes: In prep, Active and Off market show their own, the rest behind More dates', Object.keys(AT).map(s => boxes(s)), Object.keys(AT).map(s => [AT[s], REST(AT[s]).filter(k => s !== 'Prep' || k !== 'listedOn')]));
check('boxes: a pitch has its own two and the exclusive\'s behind, no deal or board dates', boxes('Pitch'), [['pitchedOn', 'estListingOn'], ['exclusiveOn', 'exclusiveExpiresOn']]);
check('boxes: a deal or a closed one shows every date but the two of before it was listed', ['Accepted offer', 'In contract', 'Sold', 'Rented'].map(s => boxes(s)), Array(4).fill([REST(['pitchedOn', 'estListingOn']), ['pitchedOn', 'estListingOn']]));
check('boxes: Listed in sight from Active on, on a rental too, never behind More dates', ['Live', 'Accepted offer', 'In contract', 'Sold', 'Rented', 'Off market'].map(s => [boxes(s)[0].includes('listedOn'), boxes(s, {}, 'rental')[0].includes('listedOn'), boxes(s)[1].includes('listedOn')]), Array(6).fill([true, true, false]));
check('boxes: no Listed box on a pitch or a listing in prep, in sight or not, unless Asana holds one', ['Pitch', 'Prep'].map(s => [boxes(s).flat().includes('listedOn'), boxes(s, { listedOn: '2027-01-05' })[0].includes('listedOn')]), Array(2).fill([false, true]));
check('boxes: a date Asana holds always shows, at any stage', [boxes('Live', { pitchedOn: '2026-01-05', boardApprovedOn: '2027-01-05' })[0], boxes('Pitch', { contractOn: '2026-12-01' })[0]],
  [['pitchedOn', 'exclusiveOn', 'exclusiveExpiresOn', 'listedOn', 'acceptedOfferOn', 'boardApprovedOn'], ['pitchedOn', 'estListingOn', 'contractOn']]);
check('boxes: none for a field the task does not have', FX.formParts('Prep', 'sale', { exclusiveOn: null, closedOn: null }), { main: ['exclusiveOn'], more: ['closedOn'] });
check('boxes: where the stage has none of its own, the rest show, never an empty form', FX.formParts('Prep', 'sale', { closedOn: null, zip: '1' }), { main: ['closedOn'], more: [] });
check('boxes: a rental has no contract closing anywhere', boxes('In contract', {}, 'rental').flat().includes('ccOn'), false);

/* ---------- what a date may be ---------- */
const say = (set, r) => FX.refuse(set, r || row(), TODAY);
check('today is fine for a deal date', say({ acceptedOfferOn: TODAY, contractOn: TODAY, closedOn: TODAY }), '');
check('tomorrow is refused for a closing, an offer and a contract', ['closedOn', 'acceptedOfferOn', 'contractOn'].map(k => !!say({ [k]: '2026-12-22' })), [true, true, true]);
check('a closing ahead says where the day goes', say({ closedOn: '2026-12-22' }), 'Closed is only for the day it closed. Put the day you expect in Contract closing.');
check('a rental\'s says no such thing', say({ closedOn: '2026-12-22' }, row({}, { row: { kind: 'rental' } })), 'Closed is only for the day it closed.');
check('a contract closing may be any day', [say({ ccOn: '2027-03-01' }), say({ ccOn: '2026-11-01' })], ['', '']);
check('a rental has no contract closing', !!say({ ccOn: '2027-03-01' }, row({}, { row: { kind: 'rental' } })), true);
check('the exclusive cannot end before it starts: both sent, or one against the stored one', [
  !!say({ exclusiveOn: '2026-06-01', exclusiveExpiresOn: '2026-05-01' }),
  !!say({ exclusiveExpiresOn: '2026-05-01' }, row({ [F.exclusiveOn]: '2026-06-01' })),
  !!say({ exclusiveOn: '2027-06-01' }, row({ [F.exclusiveExpiresOn]: '2027-05-01' })),
  !!say({ exclusiveExpiresOn: '2026-06-01' }, row({ [F.exclusiveOn]: '2026-06-01' }))], [true, true, true, false]);
check('nothing before 2010 or more than ten years ahead', [!!say({ ccOn: '2009-12-31' }), !!say({ ccOn: '2010-01-01' }), !!say({ ccOn: '2036-12-21' }), !!say({ ccOn: '2036-12-22' })], [true, false, false, true]);
check('a day that does not exist is refused', [!!say({ ccOn: '2027-02-30' }), !!say({ ccOn: 'soon' }), !!say({ ccOn: 5 })], [true, true, true]);
check('every date can be cleared but the exclusive\'s two and Listed', FX.DATES.filter(k => !say({ [k]: null })), FX.DATES.filter(k => !/^exclusive|^listedOn/.test(k)));
check('Listed is never cleared, and the sentence says so', say({ listedOn: null }), 'Listed can be changed but not cleared.');
check('a Listed date may be today, ahead or long back', [TODAY, '2026-12-22', '2036-12-21', '2010-01-01'].map(d => say({ listedOn: d })), ['', '', '', '']);
check('a Listed date\'s year: 180 days back or ahead needs no question, 181 does', [-181, -180, 180, 181].map(n => FX.yearOdd('listedOn', new Date(Date.parse(TODAY + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10), TODAY)), [true, false, false, true]);
check('the five quiet dates may be any day, ahead or back, on a sale or a rental', ['2010-01-01', '2026-12-22', '2036-12-21'].map(d => ['sale', 'rental'].map(kind => say(Object.fromEntries(QUIET.map(k => [k, d])), row({}, { row: { kind } })))), Array(3).fill(['', '']));
{ const many = Object.fromEntries(FX.DATES.map(k => [k, '2026-12-01']));
  check('one press may hold every date, and no more than that', [say(many), !!say(Object.assign({ zip: '10021' }, many)), Object.keys(many).length], ['', true, 12]); }
check('nothing at all, or a key we do not know, is refused', [!!say({}), !!say({ listingOn: TODAY })], [true, true]);
check('a zip is five digits', ['10021', '1002', '10021-1234', null].map(z => !say({ zip: z })), [true, false, false, false]);
check('a link longer than any page on Elliman\'s site is refused', [say({ listingUrl: 'https://www.elliman.com/' + 'a'.repeat(476) }), /too long/.test(say({ listingUrl: 'https://www.elliman.com/' + 'a'.repeat(477) }))], ['', true]);
check('the Elliman link must be Elliman\'s, and only fills a blank', [say({ listingUrl: 'https://www.elliman.com/a/b' }), !!say({ listingUrl: 'https://elliman.example/a' }), !!say({ listingUrl: null }),
  !!say({ listingUrl: 'https://www.elliman.com/a/b' }, row({ [F.listingUrl]: 'https://www.elliman.com/old' }))], ['', true, true, true]);

/* ---------- the question before a Listed date is saved ---------- */
{
  const MK = require('../assets/js/markets.js');
  const of = (market, type) => ({ market, kind: 'sale', asana: { fields: type ? { 'ℹ️ Property Type': type } : {} } });
  const ALL4 = [of('NYC'), of('NJ'), of('FL'), of('NYC', '🏗️ New Development')];
  check('the Just Listed steps that could tell someone: New York 1, New Jersey and Florida 2, a New York new development none, an unknown market none',
    ALL4.concat([of('CT'), of('NJ', '🏗️ New Development'), undefined]).map(MK.listedSteps), [1, 2, 2, 0, 0, 2, 0]);
  check('the question, in each market\'s words', ALL4.map(r => FX.listedAsk(MK.listedWords(r))), [
    'Save the new Listed date? Asana may add a Just Listed step. The person on it and anyone following the task may get an email.',
    'Save the new Listed date? Asana may add 2 Just Listed steps. The people on them and anyone following the task may get an email.',
    'Save the new Listed date? Asana may add steps. The people on them and anyone following the task may get an email.',
    'Save the new Listed date? Anyone following the task may get an email.']);
}

/* ---------- which listings ---------- */
const TJ = { row: { dev_project_id: 'd1', stage: 'Prep' }, asana: { section: '🏗️TJ New Dev' } };
check('an ordinary listing fits, closed ones too', [FX.fits(row()), FX.fits(row({}, { row: { stage: 'Sold' } })), FX.fits(row({}, { row: { stage: 'Off market' } }))], [true, true, true]);
check('never a purchase, an archived one, one with no task, a task not read since it was linked, a gone task or a duplicate', [
  row({}, { row: { side: 'buy' } }), row({}, { row: { stage: 'Archived' } }), row({}, { row: { asana_gid: null } }), row({}, { row: { asana_gid: 't2' } }),
  row({}, { asana: { gone: '2026-12-01' } }), row({}, { asana: { name: '1 Sample St - 2B [Duplicate]' } }), null, {}].map(FX.fits), Array(8).fill(false));
check('a home still under its development does not; one In Prep to List does', [FX.fits(row({}, TJ)), FX.fits(row({}, { row: { dev_project_id: 'd1', stage: 'Prep' }, asana: { section: null } })),
  FX.fits(row({}, { row: { dev_project_id: 'd1', stage: 'Prep' }, asana: { section: '🟡  In Prep to List' } })), FX.fits(row({}, { row: { dev_project_id: 'd1' } }))], [false, false, true, true]);
const sw = (detail, age, ok) => ({ kind: 'fix-write', ok: ok !== false, detail, checked_at: new Date(NOW - (age || 0) * 60000).toISOString() });
check('the app gone quiet: on for this market but 15 minutes old or more; never with the switch off, failed, unsaid or on elsewhere', [FX.isAway(sw('on:NYC', 15), 'NYC', NOW), FX.isAway(sw('on:NYC', 14), 'NYC', NOW), FX.isAway(sw('off', 60), 'NYC', NOW), FX.isAway(sw('on:NYC', 60, false), 'NYC', NOW), FX.isAway(sw('on:NJ', 60), 'NYC', NOW), FX.isAway(null, 'NYC', NOW), FX.isAway({ ok: true, detail: 'on:NYC', checked_at: null }, 'NYC', NOW)], [true, false, false, false, false, false, false]);
check('the switch: its market, fresh, and nothing else', [FX.isOn(sw('on:NYC'), 'NYC', NOW), FX.isOn(sw('on:NYC,NJ', 14), 'NJ', NOW), FX.isOn(sw('on:NYC'), 'NJ', NOW), FX.isOn(sw('on:NYC', 16), 'NYC', NOW),
  FX.isOn(sw('off'), 'NYC', NOW), FX.isOn(sw('on'), 'NYC', NOW), FX.isOn(sw('on:NYC', 0, false), 'NYC', NOW), FX.isOn(null, 'NYC', NOW)], [true, true, false, false, false, false, false, false]);

/* ---------- a blank Listing Status (0068) ---------- */
{
  const at = (section, status, o) => row({ [F.listingStatus]: status }, { row: Object.assign({ dev_project_id: 'd1', stage: 'Prep', market: 'NJ' }, o), asana: { section } }), NEW = '🏗️TJ New Dev', home = at(NEW, null);
  const line = missing => ({ code: 'M10', key: 'M10', values: { missing } }), offers = (r, m) => { const o = FX.offerOf(line(m || ['Listing Status']), r, TODAY); return o && o.options.map(x => [x.label, x.set]); }, SET = { listingStatus: 'TJ New Dev' };
  check('a blank status: one button, on a home still under its development too, and on one with no development', [offers(home), offers(at(NEW, null, { dev_project_id: null })), offers(home, ['Listing Status', 'Listing Date'])], Array(3).fill([['Set it to TJ New Dev', SET]]));
  const gone = at(NEW, null); gone.asana.gone = '2026-12-01'; const lacks = at(NEW, null); delete lacks.asana.fields[F.listingStatus];
  check('...none in another section or in none, with a status already, with no such field, on a gone task, a purchase, or when the status is not what is missing', [offers(at('🟡  In Prep to List', null)), offers(at(null, null)), offers(at(NEW, 'Active')), offers(lacks), offers(gone), offers(at(NEW, null, { side: 'buy' })), offers(home, ['address'])], Array(7).fill(null));
  check('...saved: that status, alone; no other status, no blank, nothing beside it, and no other section', [FX.refuse(SET, home, TODAY), ...[[{ listingStatus: 'In Prep to List' }, home], [{ listingStatus: null }, home], [Object.assign({ ccOn: '2027-01-01' }, SET), home], [SET, at('🟢  Active', null)]].map(x => !!FX.refuse(x[0], x[1], TODAY))], ['', true, true, true, true]);
  check('...such a home still takes nothing else', [FX.fits(home), FX.offerOf({ code: 'M43', key: 'M43', values: {} }, home, TODAY)], [false, null]);
  check('...the ask, the line\'s short words and the note', [FX.ask(SET, FX.stored(home)), FX.brief(line(['Listing Status']), TODAY), FX.brief(line(['Listing Status', 'address']), TODAY), FX.note({ listingStatus: { from: null, to: 'TJ New Dev' } }, 'sale')], [{ listingStatus: { from: null, to: 'TJ New Dev' } }, 'No Listing Status in Asana', null, 'Listing Status set to TJ New Dev, in Asana']);
}

/* ---------- what each Errors line offers ---------- */
const offer = (code, values, r, key) => FX.offerOf({ code, key: key || code, values }, r || row(), TODAY);
const short = o => o && { pick: !!o.pick, off: !!o.off, options: o.options.map(x => [x.label, x.input || null, x.set || null]) };
['M9', 'M27'].forEach(c => check(c + ': a new end date, and the way to take it off the market', short(offer(c, { exclusiveExpiresOn: '2026-12-20' }, row({ [F.exclusiveExpiresOn]: '2026-12-20' }))),
  { pick: false, off: true, options: [['New end date', 'exclusiveExpiresOn', null]] }));
check('M34: it closed, or a new expected closing, nothing picked', short(offer('M34', { ccOn: '2026-12-01' })), { pick: true, off: false, options: [['It closed on', 'closedOn', null], ['New expected closing', 'ccOn', null]] });
check('M34 says the stage is not changed', offer('M34', { ccOn: '2026-12-01' }).note, 'This fills in the date only. Once it has closed, change its stage too, on its page or in Asana.');
check('M33 with contract closing empty: move it, in one write', short(offer('M33', { closedOn: '2027-03-03' }, row({ [F.closedOn]: '2027-03-03' }))),
  { pick: false, off: false, options: [['Move Mar 3, 2027 to Contract closing', null, { closedOn: null, ccOn: '2027-03-03' }]] });
const both = offer('M33', { closedOn: '2027-03-03' }, row({ [F.closedOn]: '2027-03-03', [F.ccOn]: '2027-02-15' }));
check('M33 with contract closing filled: both days, nothing picked, Closed cleared either way, and it says so', [both.ask, both.note, short(both)], ['Which day do you expect to close?', 'Closed is cleared either way.',
  { pick: true, off: false, options: [['Feb 15, 2027 (Contract closing now)', null, { closedOn: null }], ['Mar 3, 2027 (Closed now)', null, { closedOn: null, ccOn: '2027-03-03' }]] }]);
check('M33 with the same day in both: only Closed is cleared', short(offer('M33', { closedOn: '2027-03-03' }, row({ [F.closedOn]: '2027-03-03', [F.ccOn]: '2027-03-03' }))),
  { pick: false, off: false, options: [['Clear Closed in Asana and keep Mar 3, 2027 in Contract closing', null, { closedOn: null }]] });
check('M33 goes by Asana\'s own date, never the line\'s older copy', [offer('M33', { closedOn: '2027-03-03' }), short(offer('M33', { closedOn: '2027-03-03' }, row({ [F.closedOn]: '2027-04-04' }))).options[0][0]], [null, 'Move Apr 4, 2027 to Contract closing']);
check('M33 on a rental: clear it, or the day it closed', short(offer('M33', { closedOn: '2027-03-03' }, row({ [F.closedOn]: '2027-03-03' }, { row: { kind: 'rental' } }))),
  { pick: true, off: false, options: [['Clear the date', null, { closedOn: null }], ['It closed on', 'closedOn', null]] });
const m5 = offer('M5', { date: 'closedOn', asana: '2026-11-01', de: '2026-11-20' }, row({ [F.closedOn]: '2026-11-01' }), 'M5:closedOn');
check('M5: the closing, with Elliman\'s day to use', [short(m5), m5.options[0].use], [{ pick: false, off: false, options: [['Closed', 'closedOn', null]] }, { label: 'Use Elliman\'s date, Nov 20, 2026', value: '2026-11-20' }]);
check('M23: the one missing date, in the listing\'s own words', [offer('M23', { stage: 'Accepted offer', missing: 'AO Date' }), offer('M23', { stage: 'In contract', missing: 'CS Date' }, row({}, { row: { kind: 'rental' } }))].map(o => [o.options[0].label, o.options[0].input]),
  [['Offer accepted', 'acceptedOfferOn'], ['Lease signed', 'contractOn']]);
check('M24: clears what the line names', [short(offer('M24', { aoDate: '2026-10-01', csDate: null, liveSince: '2026-11-01' })).options, short(offer('M24', { aoDate: '2026-10-01', csDate: '2026-10-09', liveSince: '2026-11-01' })).options],
  [[['Clear Offer accepted in Asana', null, { acceptedOfferOn: null }]], [['Clear Offer accepted and Contract signed in Asana', null, { acceptedOfferOn: null, contractOn: null }]]]);
{ const V = { aoDate: '2026-10-01', csDate: '2026-10-09', liveSince: '2026-11-01', also: { ccOn: '2026-12-16', boardPackageOn: '2026-10-20' } }, D = { [F.acceptedOfferOn]: '2026-10-01', [F.contractOn]: '2026-10-09', [F.ccOn]: '2026-12-16', [F.boardPackageOn]: '2026-10-20' };
  const go = (v, d, o) => { const x = offer('M24', Object.assign({}, V, v), row(Object.assign({}, D, d), o)); return x && short(x).options; };
  check('M24: the closing and board dates too, every one named on the button', go(), [['Clear Offer accepted, Contract signed, Board package and Contract closing in Asana', null, { acceptedOfferOn: null, contractOn: null, boardPackageOn: null, ccOn: null }]]);
  check('M24: only the closing date left', go({ aoDate: null, csDate: null, also: { ccOn: '2026-12-16' } }), [['Clear Contract closing in Asana', null, { ccOn: null }]]);
  check('M24: one changed in Asana since the line was written: nothing is offered', [go({}, { [F.ccOn]: '2027-02-01' }), go({}, { [F.acceptedOfferOn]: '2026-12-01' })], [null, null]);
  check('M24: one cleared there already isn\'t named', go({}, { [F.ccOn]: null })[0][0], 'Clear Offer accepted, Contract signed and Board package in Asana');
  check('M24: only the dates it knows and may clear', go({ aoDate: null, csDate: null, also: { zip: '10021', exclusiveOn: '2026-01-01', listedOn: '2026-01-01', toString: '2026-01-01', odd: '2026-01-01', ccOn: 'soon' } }), null);
  check('M24: what it sets passes the date rules', FX.refuse(offer('M24', V, row(D)).options[0].set, row(D), TODAY), '');
}
check('M26: Elliman\'s zip', short(offer('M26', { asana: '10012', de: '10021' })).options, [['Use Elliman\'s zip, 10021', null, { zip: '10021' }]]);
check('M43: a box to type the zip in, with Elliman\'s filled in when it has one', [{ de: '10021' }, { de: null }, { de: 'n/a' }].map(v => offer('M43', v, row({ [F.zip]: null })).options), [[{ id: 'zip', label: 'Zip', input: 'zip', value: '10021' }], [{ id: 'zip', label: 'Zip', input: 'zip' }], [{ id: 'zip', label: 'Zip', input: 'zip' }]]);
check('M43: records that disagree: a blank box, and it says so', (o => [o.options, o.note])(offer('M43', { de: '10021', disagree: ['10021', '10022'] }, row({ [F.zip]: null }))), [[{ id: 'zip', label: 'Zip', input: 'zip' }], 'Our records disagree about this zip, so the box is blank. Check which one is right before you type it.']);
{ // the words are for reading: whatever a form sends, holds or fills in is the day itself
  const at = { [F.ccOn]: '2027-02-15', [F.closedOn]: '2027-03-03' }, days = [offer('M33', { closedOn: '2027-03-03' }, row(at)), m5].reduce((all, o) => all.concat(o.options.map(x => [x.set, x.hold, x.use && { value: x.use.value }])), [])
    .reduce((all, x) => all.concat(x), []).filter(Boolean).reduce((all, x) => all.concat(Object.values(x)), []).filter(Boolean);
  check('every day an answer sends, holds or fills in stays as Asana writes it', days, ['2027-02-15', '2027-03-03', '2027-03-03', '2026-11-20']);
}
check('a value in words: a day as a day, a zip as it is', [FX.said ? FX.show('closedOn', '2026-12-01') : null, FX.show('zip', '07701')], ['Dec 1, 2026', '07701']);
check('M7: the Elliman link only', [short(offer('M7', { field: 'Elliman Link', paste: 'https://www.elliman.com/x' }, row(), 'M7:elliman')).options, offer('M7', { field: 'Drive Link', paste: 'https://drive.google.com/x' }, row(), 'M7:drive'),
  offer('M7', { field: 'Elliman Link', paste: 'https://other.example/x' }, row(), 'M7:elliman')], [[['Put the Elliman link in Asana', null, { listingUrl: 'https://www.elliman.com/x' }]], null, null]);
check('M15: a box for the new est. listing day, where the task has the field', [short(offer('M15', { estListingOn: '2026-12-01' }, row({ [F.estListingOn]: '2026-12-01' }))), offer('M15', { estListingOn: '2026-12-01' }, row({}, { asana: { fields: {} } }))],
  [{ pick: false, off: false, options: [['New est. listing date', 'estListingOn', null]] }, null]);
const OTHER = Object.keys(M.KEY).filter(c => !['M5', 'M7', 'M9', 'M15', 'M23', 'M24', 'M26', 'M27', 'M33', 'M34', 'M43'].includes(c));
check('no other line offers anything', OTHER.filter(c => offer(c, { exclusiveExpiresOn: '2026-12-20', closedOn: '2027-03-03', ccOn: '2026-12-01' })), []);
check('no offer for a home still under its development; one for a home In Prep to List', [offer('M9', { exclusiveExpiresOn: '2026-12-20' }, row({}, TJ)),
  !!offer('M9', { exclusiveExpiresOn: '2026-12-20' }, row({}, { row: { dev_project_id: 'd1', stage: 'Prep' }, asana: { section: '🟡  In Prep to List' } }))], [null, true]);
check('every fixed choice passes the date rules', [['M33', { closedOn: '2027-03-03' }], ['M24', { aoDate: '2026-10-01', csDate: '2026-10-09' }], ['M26', { de: '10021' }]].map(x => FX.refuse(offer(x[0], x[1], x[0] === 'M33' ? row({ [F.closedOn]: '2027-03-03' }) : row()).options[0].set, row(), TODAY)), ['', '', '']);
check('"has something newer", on a fact', FX.failedText(FX.SAY.changed), 'Not saved in Asana: it already has a different value there.');

/* ---------- the ask: each value with what the person saw ---------- */
const st = FX.stored(row({ [F.exclusiveExpiresOn]: '2026-12-20', [F.zip]: 7760 }));
check('what the workspace holds of Asana, by key', [st.exclusiveExpiresOn, st.closedOn, st.zip], ['2026-12-20', null, '7760']);
check('a field the task does not have is not there at all', FX.stored({ asana: { fields: { [F.ccOn]: '2027-01-01T00:00:00.000Z' } } }), { ccOn: '2027-01-01' });
check('the ask carries from and to, and leaves out what did not change', FX.ask({ exclusiveExpiresOn: '2027-06-20', closedOn: null }, st), { exclusiveExpiresOn: { from: '2026-12-20', to: '2027-06-20' } });

/* a date that must still be there: sent with from and to alike, and only beside a real change */
check('the ask holds a date that must stay', [FX.ask({ closedOn: null }, { closedOn: '2027-03-03', ccOn: '2027-02-15' }, { ccOn: '2027-02-15' }), FX.ask({ closedOn: null }, { closedOn: null }, { ccOn: '2027-02-15' })],
  [{ closedOn: { from: '2027-03-03', to: null }, ccOn: { from: '2027-02-15', to: '2027-02-15' } }, {}]);
check('M33: Contract closing must hold its date, kept or moved to', [both.options.map(o => o.hold || null), offer('M33', { closedOn: '2027-03-03' }, row({ [F.closedOn]: '2027-03-03', [F.ccOn]: '2027-03-03' })).options[0].hold], [[{ ccOn: '2027-02-15' }, { ccOn: '2027-03-03' }], { ccOn: '2027-03-03' }]);
{ const move = offer('M33', { closedOn: '2027-03-03' }, row({ [F.closedOn]: '2027-03-03' })).options[0], goes = cc => FX.ask(move.set, { closedOn: '2027-03-03', ccOn: cc }, move.hold);
  check('M33: moved there: written; there already from a save not read back yet: checked, never left out', [goes(null), goes('2027-03-03')], [{ ccOn: { from: null, to: '2027-03-03' }, closedOn: { from: '2027-03-03', to: null } }, { closedOn: { from: '2027-03-03', to: null }, ccOn: { from: '2027-03-03', to: '2027-03-03' } }]); }
check('the note leaves out a date that stayed', FX.note({ closedOn: { from: '2027-03-03', to: null }, ccOn: { from: '2027-02-15', to: '2027-02-15' } }, 'sale'), 'Closed cleared (it was Mar 3, 2027), in Asana');
/* the exclusive's other date may be our own save of a minute ago */
const EX = row({ [F.exclusiveOn]: '2026-01-05', [F.exclusiveExpiresOn]: '2026-12-20' });
check('ends before it starts: judged by the start just saved, not the one stored', [FX.refuse({ exclusiveExpiresOn: '2027-01-10' }, EX, TODAY, { exclusiveOn: '2027-02-01' }), FX.refuse({ exclusiveOn: '2027-01-10' }, EX, TODAY, { exclusiveExpiresOn: '2027-02-01' }), FX.refuse({ exclusiveExpiresOn: '2027-01-10' }, EX, TODAY, {})], ['The exclusive can\'t end before it starts (Feb 1, 2027).', '', '']);

/* ---------- what is shown while and after it is saved ---------- */
const mins = n => new Date(NOW - n * 60000).toISOString();
const w = (o, v) => Object.assign({ id: 'w' + Math.random(), property_id: 'p1', field: 'fix', asked_by: 'Avery Example', status: 'waiting', asked_at: mins(1), done_at: null, error: null,
  value: v || { exclusiveExpiresOn: { from: '2026-12-20', to: '2027-06-20' } } }, o);
const held = { exclusiveExpiresOn: '2026-12-20', closedOn: null };
const line = (rows, stored) => { const l = FX.lineOf(rows, stored || held, 'sale', NOW); return l && [l.kind, l.text, l.act || null]; };
check('waiting', line([w()]), ['waiting', 'Saving to Asana. This takes about a minute.', null]);
check('done, not yet read back', line([w({ status: 'done', done_at: mins(1) })]), ['done', 'Asana has it. This page catches up in a minute or two.', null]);
check('read back: no line', line([w({ status: 'done', done_at: mins(1) })], { exclusiveExpiresOn: '2027-06-20' }), null);
check('a correction made in Asana since: no line', line([w({ status: 'done', done_at: mins(1) })], { exclusiveExpiresOn: '2027-07-01' }), null);
check('ten minutes after it was done: no line', line([w({ status: 'done', done_at: mins(11) })]), null);
const newer = w({ status: 'failed', error: FX.SAY.changed, done_at: mins(1), seen: { exclusiveExpiresOn: '2027-03-14' } });
check('Asana had something newer', line([newer]), ['newer', 'Not saved. Asana already says Mar 14, 2027 for Exclusive ends.', 'look']);
check('Asana had been cleared', line([w({ status: 'failed', error: FX.SAY.changed, seen: { exclusiveExpiresOn: null } })])[1], 'Not saved. Asana has nothing for Exclusive ends now.');
check('Look again waits for every date it named', [FX.caughtUp(newer, held), FX.caughtUp(newer, { exclusiveExpiresOn: '2027-03-14' }), FX.caughtUp({ seen: { ccOn: null } }, { ccOn: null })], [false, true, true]);
check('refused, and nothing was changed', line([w({ status: 'failed', error: FX.SAY.busy })]), ['failed', 'Asana could not be updated: Asana is busy. Try again in a few minutes. Nothing changed.', 'look']);
check('nobody knows', line([w({ status: 'failed', error: FX.SAY.maybe })]), ['unsure', 'Asana did not answer. Check Asana before trying again.', null]);
{ const r = w({ status: 'failed', error: FX.SAY.maybe }), now_ = {}; Object.keys(r.value).forEach(k => { now_[k] = r.value[k].to; });
  check('nobody knew, and it landed after all: the line goes', [FX.lineOf([r], now_, 'sale', Date.now()), FX.lineOf([Object.assign({}, r, { error: FX.SAY.unsure })], now_, 'sale', Date.now())], [null, null]);
  // D1 to D2 landed, our copy still says D1, and D2 back to D1 got no answer: our copy matches what was asked and proves nothing
  const k = Object.keys(r.value)[0], D1 = held[k] === undefined ? null : held[k], first = w({ status: 'done', done_at: mins(1) }, { [k]: { from: D1, to: '2027-09-09' } }), back = w({ status: 'failed', error: FX.SAY.maybe }, { [k]: { from: '2027-09-09', to: D1 } });
  check('unanswered, and our copy may be from before the last save: the line stays until ten minutes have passed', [(line([back, first]) || [])[0], line([back, Object.assign({}, first, { done_at: mins(11) })])], ['unsure', null]); }
check('failed as too old', line([w({ status: 'failed', error: FX.SAY.old })]), ['old', 'It waited too long, so nothing was sent.', 'look']);
check('still waiting after ten minutes: the page says it itself', line([w({ asked_at: mins(11) })]), ['old', 'It waited too long, so nothing was sent.', 'look']);
// nothing is ever sent again by itself: every failure leads to the form
const busyRow = (v, o) => w(Object.assign({ status: 'failed', error: FX.SAY.busy }, o || {}), v);
check('a failure stays a failure when Asana has moved since (the form shows what it holds), and goes once Asana holds what was asked for', [line([busyRow()], { exclusiveExpiresOn: '2027-09-30' })[2], line([busyRow()], { exclusiveExpiresOn: '2027-06-20' })], ['look', null]);
check('Look again on a failure waits for nothing', FX.caughtUp(busyRow(), held), true);
check('what a row asked for, without a date that only had to stay', FX.changes({ closedOn: { from: '2027-03-03', to: null }, ccOn: { from: '2027-02-15', to: '2027-02-15' } }), { closedOn: null });
// the zip and the Elliman link saved from Facts: a row of that field, read as one of these
const fact = o => Object.assign({ id: 'f', property_id: 'p1', field: 'zip', status: 'done', asked_by: 'Avery Example', asked_at: mins(3), done_at: mins(2), value: '10003', seen: { v: 10001 } }, o), Z1 = { zip: '10001' };
const zipFail = busyRow({ zip: { from: '10001', to: '10002' } }, { asked_at: mins(8) });
check('a newer save from Facts ends the failure and is what is shown, waiting or done, until it is read back', ['waiting', 'done'].map(status => { const r = [FX.asFix(fact({ status }), NOW), zipFail]; return [line(r, Z1)[0], FX.overlay(r, Z1, NOW)]; }), [['waiting', { zip: '10003' }], ['done', { zip: '10003' }]]);
check('...read back: no line', line([FX.asFix(fact(), NOW), zipFail], { zip: '10003' }), null);
check('...a Facts save that failed, or has waited ten minutes, says nothing here; a row of ours is itself', [FX.asFix(fact({ status: 'failed' }), NOW), FX.asFix(fact({ status: 'waiting', asked_at: mins(11) }), NOW), FX.asFix(zipFail, NOW) === zipFail], [null, null, true]);
check('started and no result after ten minutes', [line([w({ status: 'working', asked_at: mins(11) })]), line([w({ status: 'failed', error: FX.SAY.unsure })])], Array(2).fill(['unsure', 'We can\'t tell if Asana took it. Check Asana before trying again.', null]));
check('a failure is a day\'s news', line([w({ status: 'failed', error: FX.SAY.no, asked_at: mins(60 * 25) })]), null);
check('a later save that landed ends an earlier failure', line([w({ status: 'done', done_at: mins(1) }), newer], { exclusiveExpiresOn: '2027-06-20' }), null);

const over = (rows, stored) => FX.overlay(rows, stored || held, NOW);
check('the asked date shows at once, and until it is read back', [over([w()]), over([w({ status: 'done', done_at: mins(2) })])], Array(2).fill({ exclusiveExpiresOn: '2027-06-20' }));
check('not when it failed, was read back, was corrected or is old', [over([newer]), over([w({ status: 'done', done_at: mins(1) })], { exclusiveExpiresOn: '2027-06-20' }), over([w({ status: 'done', done_at: mins(1) })], { exclusiveExpiresOn: '2027-08-01' }), over([w({ status: 'done', done_at: mins(11) })])], [{}, {}, {}, {}]);
// saved twice in a row: the second row's from is the first row's to, while the workspace still holds the oldest value
const first = w({ status: 'done', done_at: mins(3), asked_at: mins(4) }), second = w({ status: 'done', done_at: mins(1), asked_at: mins(2) }, { exclusiveExpiresOn: { from: '2027-06-20', to: '2027-09-20' } });
check('saving twice in a row never looks undone: the oldest value, and the first save\'s, are both the old one', [over([second, first]), over([second, first], { exclusiveExpiresOn: '2027-06-20' }), line([second, first])[0]],
  [{ exclusiveExpiresOn: '2027-09-20' }, { exclusiveExpiresOn: '2027-09-20' }, 'done']);
check('an earlier save of ANOTHER date still shows beside a newer one', over([w({ asked_at: mins(1) }, { closedOn: { from: null, to: '2026-12-19' } }), first]), { closedOn: '2026-12-19', exclusiveExpiresOn: '2027-06-20' });
check('a cleared date shows as cleared', over([w({}, { exclusiveExpiresOn: { from: '2026-12-20', to: null } })]), { exclusiveExpiresOn: null });

/* ---------- the note in the listing's history ---------- */
check('the note', [FX.note({ exclusiveExpiresOn: { from: '2026-12-20', to: '2027-06-20' } }, 'sale'), FX.note({ closedOn: { from: '2027-03-03', to: null }, ccOn: { from: null, to: '2027-03-03' } }, 'sale'), FX.note({ contractOn: { from: null, to: '2026-12-01' } }, 'rental')],
  ['Exclusive ends changed from Dec 20, 2026 to Jun 20, 2027, in Asana', 'Contract closing set to Mar 3, 2027; Closed cleared (it was Mar 3, 2027), in Asana', 'Lease signed set to Dec 1, 2026, in Asana']);

/* ---------- the words ---------- */
const told = FX.said;
check('another change on its way: the page says which, and plain busy as before', ['stage', 'fix', 'name'].map(k => told(new Error('busy with the ' + k))).concat(told(new Error('busy')) === FX.SAID.busy, FX.onItsWay(new Error('busy'))),
  ['stage', 'dates', 'address'].map(w => 'A change to this listing\'s ' + w + ' is on its way to Asana. Try again in a few minutes.').concat(true, ''));
check('the database\'s refusals in plain words', ['switched off', 'busy', 'too many', 'changed', 'no field', 'not this listing', 'not your market', 'bad date', 'bad value'].map(m => told({ message: m })).filter(t => !t || t === FX.NOT_SENT), []);
check('a refused role says who may', told({ message: 'not allowed', code: '42501' }), WORDS.REFUSED);
check('any other refusal says it did not go through', told({ message: 'odd', status: 400 }), FX.NOT_SENT);
check('a lost answer says it may have been sent, whatever the change', [told({ message: 'fetch failed' }), told({ message: 'x', status: 500 }), told({ message: 'You\'re offline.', reach: true }), FX.stepSaid({ message: 'x', status: 503 })], Array(4).fill(FX.LOST));
check('one stopped before it was sent says why, and never that it may have been sent', [told({ message: 'You\'re offline.', reach: true, unsent: true }), told({ message: 'Sign in again.', signIn: true, unsent: true }), told({ message: 'x is not a function', unsent: true })], ['You\'re offline.', 'Sign in again.', FX.NOT_SENT]);
check('a zip that is not on Asana\'s list: what is wrong and what to do', FX.failedText(FX.SAY.zipList), 'Asana could not be updated: Asana\'s list of zips does not have this one. Ask Matt to add it there, then choose it on the Asana task.');
const texts = [];
(function walk(v) { if (typeof v === 'string') texts.push(v); else if (v && typeof v === 'object') Object.keys(v).forEach(k => walk(v[k])); })([FX.SAY, FX.SAID, FX.NOT_SENT, FX.HINTS, FX.WHERE, FX.CLOSED_WORDS]);
['sale', 'rental'].forEach(kind => FX.KEYS.forEach(k => { texts.push(FX.label(k, kind)); ['2009-01-01', '2036-12-30', null, 'x', '2026-12-30'].forEach(v => texts.push(FX.refuse({ [k]: v }, row({}, { row: { kind } }), TODAY))); }));
[['M9', { exclusiveExpiresOn: '2026-12-20' }], ['M34', { ccOn: '2026-12-01' }], ['M33', { closedOn: '2027-03-03' }], ['M5', { de: '2026-11-20' }], ['M24', { aoDate: '2026-10-01', csDate: '2026-10-02' }], ['M26', { de: '10021' }]].forEach(x => {
  const o = offer(x[0], x[1], x[0] === 'M33' ? row({ [F.closedOn]: '2027-03-03' }) : row()); texts.push(o.ask || '', o.note || ''); o.options.forEach(p => texts.push(p.label, (p.use && p.use.label) || '')); });
const bad = t => WORDS.BANNED.some(b => b.test(t)) || /\bM\d+\b|\b(AO|CS|CC) Date\b|—/.test(t);
const few = (code, values, key) => FX.brief({ code, key: key || code, values }, TODAY);
check('a line in few words: this year is left off, another year is said; a line with more to explain keeps its own words', [few('M34', { ccOn: '2026-07-31' }), few('M9', { exclusiveExpiresOn: '2025-09-20' }), few('M27', { exclusiveExpiresOn: '2027-01-01' }), few('M43', { de: '10021' }), few('M43', { de: '10021', disagree: ['10021', '10022'] }), few('M34', {}), few('M33', { closedOn: '2027-03-03' }), few('M15', { estListingOn: '2026-12-01' })],
  ['Closing was due Jul 31. Did it close?', 'Exclusive ended Sep 20, 2025', 'Exclusive ends Jan 1, 2027', 'No zip code. Elliman says 10021', null, null, null, 'Est. listing date was Dec 1']);
{ const T = '2027-01-04', odd = (k, d) => FX.yearOdd(k, d, T);
  check('year: a day that can\'t be right is refused, and a real one is not', ['0027-01-05', '2206-01-05', '12027-01-05', '2027-02-30', '', '2009-12-31', '2026-12-28', '2027-01-05'].map(d => FX.yearWrong(d, T)),
    ['Check the year: Jan 5, 0027.', 'Check the year: Jan 5, 2206.', 'Pick a real day.', 'Pick a real day.', 'Pick a real day.', 'Check the year: Dec 31, 2009.', '', '']);
  check('year: last year\'s late December is never asked about in January', Object.keys(FX.FAR).filter(k => odd(k, '2026-12-20')), []);
  check('year: last year\'s January, typed from habit, is asked about for every date', Object.keys(FX.FAR).filter(k => !odd(k, '2026-01-05')), []);
  check('year: a pitch: 60 days back and 180 ahead need no question', ['2026-11-05', '2026-11-04', '2027-07-03', '2027-07-04'].map(d => odd('pitchedOn', d)), [false, true, false, true]);
  check('year: est. listing: 60 days back and 366 ahead', ['2026-11-05', '2026-11-04', '2028-01-05', '2028-01-06'].map(d => odd('estListingOn', d)), [false, true, false, true]);
  check('year: the three board dates: 180 days back and 60 ahead', ['boardPackageOn', 'boardInterviewOn', 'boardApprovedOn'].map(k => ['2026-07-08', '2026-07-07', '2027-03-05', '2027-03-06'].map(d => odd(k, d))), Array(3).fill([false, true, false, true]));
  check('year: an exclusive of one year needs no question, two years does', [odd('exclusiveExpiresOn', '2028-01-04'), odd('exclusiveExpiresOn', '2029-01-04')], [false, true]);
  check('year: every date that can be changed has its limits, and a zip has none', [FX.DATES.filter(k => !FX.FAR[k]), odd('zip', '2020-01-01')], [[], false]);
  check('year: the question says each day with its year', FX.yearAsk([['Pitch date', '2026-01-05'], ['Closed', '2025-03-02']]), 'Is the year right? Pitch date: Jan 5, 2026. Closed: Mar 2, 2025.'); }
check('there are sentences to read', texts.filter(Boolean).length > 60, true);
check('no sentence says "DE", "helper", a check code or an Asana field\'s own shorthand', texts.filter(bad), []);
check('a stored reason starts lower-case or with Asana, and has no full stop at its end', Object.values(FX.SAY).filter(t => !/^([a-z]|Asana)/.test(t) || /\.$/.test(t)), []);

if (failures.length) { console.log('  FAIL ' + failures.join('\n  FAIL ')); console.log(pass + ' passed, ' + failures.length + ' failed'); process.exit(1); }
check('asOf: an open row is judged by when it was last read, anything else by now', [FX.asOf([{ status: 'waiting' }], 5, 9), FX.asOf([{ status: 'done' }, { status: 'working' }], 5, 9), FX.asOf([{ status: 'done' }], 5, 9), FX.asOf([], 5, 9), FX.asOf([null], 5, 9), FX.asOf([{ status: 'waiting' }], 0, 9), FX.asOf([{ status: 'waiting' }], 12, 9)], [5, 5, 9, 9, 9, 9, 9]);
console.log(pass + ' passed, 0 failed');
