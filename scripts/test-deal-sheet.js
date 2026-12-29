/* ============================================================
   The deal sheet's words (assets/js/deal-sheet.js), held to what the import keeps.

   The import keeps a fixed list of terms and roles (helper/deals/guard.js: TERM_KEYS, ROLES). This test requires
   that file for those two lists only (nothing in it reads a database or a sheet) and holds the page's label table
   and role list to them, so nothing kept can lack a plain name. Then the words themselves: the side, co-op or
   condo, the date words by file, the groups of the list, the address search, and the links a number or an email
   may carry. Then the printed transaction sheet (sheetForPrint), which is sent outside the team: its fixed pairs, who
   prints with what, and the terms that are sent and never sent, each never-sent key pinned by name. Made-up addresses
   and people only.

   Plain Node:  node scripts/test-deal-sheet.js
   ============================================================ */
'use strict';

const fs = require('fs'), path = require('path');
const DS = require('../assets/js/deal-sheet.js');
const GUARD = require('../helper/deals/guard.js');
const ADDR = require('../assets/js/address-aliases.js');

let pass = 0;
const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}

/* ---------- the label table against the kept list ---------- */
const keys = DS.TERMS.map(t => t[0]);
check('every term the import keeps has a label, and the table names no other', [GUARD.TERM_KEYS.filter(k => !keys.includes(k)), keys.filter(k => !GUARD.TERM_KEYS.includes(k))], [[], []]);
check('no term is in the table twice', keys.length, new Set(keys).size);
check('every label is plain words: some text, no key left showing, no colon', DS.TERMS.filter(t => !t[1] || t[1] === t[0] || /[:_]/.test(t[1]) || !/^[A-Z]/.test(t[1])).map(t => t[0]), []);
check('no two terms share a label', DS.TERMS.map(t => t[1]).length, new Set(DS.TERMS.map(t => t[1])).size);
check('the head terms are exactly the five drawn in the heading and The deal', DS.TERMS.filter(t => t[2] === 'head').map(t => t[0]).sort(), ['closingDate', 'propertyName', 'salePrice', 'shares', 'signedContract']);
check('a term\'s kind is one of head, money, date or nothing', DS.TERMS.filter(t => ['head', 'money', 'date', ''].indexOf(t[2]) === -1), []);
check('the migration\'s comment lists the same kept keys', (() => {
  const sql = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'migrations', '0040_deal_records.sql'), 'utf8');
  const m = /Kept keys of[^:]*:([\s\S]*?)\.\s*\n--\s*\n/.exec(sql);
  return m ? m[1].replace(/--/g, ' ').split(',').map(s => s.trim()).filter(Boolean).sort() : null;
})(), keys.slice().sort());

/* ---------- the roles ---------- */
check('every role the import keeps has a heading, in the sheet\'s own order', DS.ROLES.map(r => r[0]),
  ['seller', 'purchaser', 'seller_attorney', 'purchaser_attorney', 'seller_agent', 'buyer_agent', 'manager', 'manager_assistant', 'closing_agent']);
check('the role list is exactly the kept roles', [GUARD.ROLES.filter(r => !DS.ROLES.some(x => x[0] === r)), DS.ROLES.filter(x => !GUARD.ROLES.includes(x[0])).map(x => x[0])], [[], []]);
check('each role has a heading for one and for several', DS.ROLES.filter(r => !r[1] || !r[2] || r[1] === r[2] || /_/.test(r[1] + r[2])), []);

/* ---------- the words ---------- */
const fmt = d => 'D(' + d + ')';
check('side: the team\'s words, nothing when unknown', ['list', 'buy', 'both', null, undefined, 'nonsense', 'constructor'].map(DS.sideWords), ['We listed it', 'We brought the buyer', 'Both sides', '', '', '', '']);
check('kind: Co-op, Condo, nothing when unknown', ['coop', 'condo', null, 'house', 'toString'].map(DS.kindWords), ['Co-op', 'Condo', '', '', '']);
check('date words, a closed-file record', [DS.dateWords({ source: 'nyc-closed', closing_date: '2024-03-14' }, fmt), DS.dateWords({ source: 'nyc-closed', contract_date: '2024-01-02' }, fmt)], ['Closed D(2024-03-14)', 'Closed']);
check('date words, an in-progress record: closing, else in contract since, else alone', [
  DS.dateWords({ source: 'nyc-progress', closing_date: '2027-02-03', contract_date: '2026-11-03' }, fmt),
  DS.dateWords({ source: 'nyc-progress', contract_date: '2026-11-03' }, fmt),
  DS.dateWords({ source: 'nyc-progress' }, fmt)], ['In progress, closing D(2027-02-03)', 'In progress, in contract since D(2026-11-03)', 'In progress']);
check('date words, a record whose source is neither file says nothing (never "Closed")', [DS.dateWords({ source: 'elsewhere', closing_date: '2024-03-14' }, fmt), DS.dateWords({}, fmt), DS.dateWords(null, fmt), DS.dateWords({ source: 'constructor' }, fmt)], ['', '', '', '']);
check('open words: a date is the sheet\'s word, not ours', [
  DS.openWords({ source: 'nyc-progress', closing_date: '2027-02-03', contract_date: '2026-11-03' }, fmt), DS.openWords({ source: 'nyc-progress', contract_date: '2026-11-03' }, fmt), DS.openWords({ source: 'nyc-progress' }, fmt)],
  ['The sheet says closing D(2027-02-03)', 'The sheet says contract signed D(2026-11-03)', '']);
check('where it came from', [DS.sourceWords({ source: 'nyc-closed', source_tab: '12E' }), DS.sourceWords({ source: 'nyc-progress', source_tab: ' 100 Example 4A ' }), DS.sourceWords({ source: 'nyc-closed' }), DS.sourceWords({ source: 'elsewhere', source_tab: 'x' })],
  ['From the closed-deals sheet, tab 12E', 'From the in-progress sheet, tab 100 Example 4A', 'From the closed-deals sheet', '']);
check('the title: address and apartment; the building\'s name when there is no address; a plain line when there is neither (never the tab)', [
  DS.title({ address: '100 Example St', unit: '4A', property_name: 'Example House' }), DS.title({ address: '100 Example St' }), DS.title({ property_name: 'Example House', unit: '9C' }),
  DS.title({ address: '  ', unit: '', source_tab: 'TAB NAME' }), DS.title(null)], ['100 Example St, 4A', '100 Example St', 'Example House, 9C', 'No address on the sheet', 'No address on the sheet']);
check('the soft line: side, kind, date words; unknown parts are left out, not dashed', [
  DS.softLine({ source: 'nyc-closed', side: 'list', kind: 'coop', closing_date: '2024-03-14' }, fmt), DS.softLine({ source: 'nyc-closed', closing_date: '2024-03-14' }, fmt), DS.softLine({ source: 'nyc-progress', side: 'both' }, fmt)],
  ['We listed it \u00b7 Co-op \u00b7 Closed D(2024-03-14)', 'Closed D(2024-03-14)', 'Both sides']);
check('the soft line of an in-progress record never says "In progress" (the list\'s heading does)', [
  DS.softLine({ source: 'nyc-progress', side: 'list', kind: 'coop', contract_date: '2026-11-03' }, fmt), DS.softLine({ source: 'nyc-progress', closing_date: '2027-02-03' }, fmt), DS.softLine({ source: 'nyc-progress' }, fmt)],
  ['We listed it \u00b7 Co-op \u00b7 The sheet says contract signed D(2026-11-03)', 'The sheet says closing D(2027-02-03)', '']);

/* ---------- the groups ---------- */
const R = (id, o) => Object.assign({ id, source: 'nyc-closed', address: id + ' Example St' }, o);
const g = DS.groups([
  R('a', { closing_date: '2024-03-14' }), R('b', { closing_date: '2023-01-05' }), R('c', { closing_date: '2024-01-02' }), R('d', {}), R('e', { source: 'nyc-progress', contract_date: '2026-11-03' }),
  R('f', { source: 'nyc-progress', closing_date: '2027-02-03' }), R('g', { source: 'nyc-progress' }), R('h', { address: '9 Example St' }), R('i', { source: 'nyc-progress', contract_date: '2026-12-01' })]);
check('groups, with no statuses read: the in-progress records in one group named for the workbook, claiming nothing; then each year newest first, then No closing date', g.map(x => x.title), ['In the in-progress workbook', '2024', '2023', 'No closing date']);
check('groups: a year keeps the order its rows came in; an in-progress record sits in that first group whatever its dates (newest contract first), never under a year', g.map(x => x.rows.map(r => r.id).join('')), ['iefg', 'ac', 'b', 'hd']);
const FELL = { source: 'nyc-progress', side: 'list', kind: 'coop', contract_date: '2026-11-03', fell_at: '2026-12-29T03:30:00Z' };
check('fell through: the New York day it did, before any other date; the soft line too; nothing without a mark', [DS.fellOn(FELL), DS.dateWords(FELL, fmt), DS.softLine(FELL, fmt), DS.fellOn({}), DS.fellOn(null), DS.fellOn({ fell_at: 'x' })],
  ['2026-12-28', 'Fell through D(2026-12-28)', DS.softLine(Object.assign({}, FELL, { fell_at: null }), fmt).split(' \u00b7 ')[0] + ' \u00b7 Co-op \u00b7 Fell through D(2026-12-28)', '', '', '']);
check('groups: the deals that fell through come last, newest first, and are not In progress', DS.groups([R('p', { source: 'nyc-progress' }), R('q', Object.assign({}, FELL, { fell_at: '2026-10-01T12:00:00Z' })), R('r', FELL), R('s', {})]).map(x => [x.title, x.rows.map(r => r.id).join('')]), [['In the in-progress workbook', 'p'], ['No closing date', 's'], ['Fell through', 'rq']]);
check('groups: nothing in, nothing out', [DS.groups([]), DS.groups(null)], [[], []]);

/* ---------- what really happened to an in-progress sheet's home ---------- */
{
  const P = (id, o) => Object.assign({ id, source: 'nyc-progress', side: 'list', kind: 'coop', address: id + ' Example St', place_id: 'pl-' + id }, o);
  const L = (id, stage, ms, o) => Object.assign({ place_id: 'pl-' + id, side: 'list', stage, milestones: ms || {} }, o), on = d => ({ on: d, planned: false });
  const rows = [P('a'), P('b'), P('c'), P('d'), P('e'), P('f'), P('g'), P('h', { side: 'buy', place_id: null }), P('i', { side: 'buy', place_id: null }), P('j', { place_id: null, contract_date: '2026-11-03' }), P('k'), P('m1', { place_id: 'pl-m' }), P('m2', { place_id: 'pl-m' }), P('n1', { place_id: 'pl-n' }), P('n2', { place_id: 'pl-n' }),
    P('o', { contract_date: '2026-12-01' }), P('q'), P('r'), P('s', { fell_at: '2026-12-01T15:00:00Z' }), R('z', { closing_date: '2026-06-01' })];
  const near = { listings: [L('a', 'In contract', { contractOn: on('2026-10-01') }), L('b', 'Accepted offer', { acceptedOfferOn: on('2026-12-02') }), L('c', 'Live'), L('d', 'Prep'), L('e', 'Off market', { offMarketOn: on('2026-12-14') }), L('f', 'Sold', { closedOn: on('2026-11-05') }), L('g', 'Rented'),
    L('k', 'Sold', { closedOn: on('2016-12-15') }, { side: 'buy' }), L('m', 'In contract', { contractOn: on('2026-11-03') }), L('n', 'Sold', { closedOn: on('2026-12-11') }), L('o', 'Sold', { closedOn: on('2020-01-01') }), L('q', 'Sold', { closedOn: on('2019-01-01') }), L('q', 'In contract', { contractOn: on('2026-12-03') }), L('r', 'Live'), L('r', 'Sold')],
    closings: [{ deal_id: 'h', state: 'closed', closed_on: '2026-10-01' }, { deal_id: 'i', state: 'contract', closed_on: null }] };
  const st = DS.statuses(rows, near), say = id => [st[id].is, DS.statusWords(st[id], fmt)];
  check('status: the listing\'s own stage and day', ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map(say), [['on', 'In contract since D(2026-10-01)'], ['on', 'Offer accepted D(2026-12-02)'], ['off', 'The listing is Active'], ['off', 'The listing is in prep'], ['off', 'Off the market since D(2026-12-14)'], ['closed', 'Closed D(2026-11-05)'], ['closed', 'Rented, no date on the listing']]);
  check('status: with no listing, the track record\'s own match', ['h', 'i'].map(say), [['closed', 'Closed D(2026-10-01)'], ['on', 'In contract']]);
  check('status: never a guess: no place, a listing on the other side, a contract signed after that closing, two listings that disagree', ['j', 'k', 'o', 'r'].map(id => st[id].is), Array(4).fill('unknown'));
  check('status: two listings at a home, one of them in a deal: that one', say('q'), ['on', 'In contract since D(2026-12-03)']);
  check('status: a home with several sheets says its own status, and that the sheet isn\'t known', [say('m1'), say('n2')], [['on', 'In contract since D(2026-11-03); which sheet isn\'t recorded'], ['closed', 'Closed D(2026-12-11); which sheet isn\'t recorded']]);
  check('status: none for a deal that fell through, nor for the closed file', [st.s, st.z], [undefined, undefined]);
  const gs = DS.groups(rows, st);
  check('groups: in a deal now (newest first), not in one, no listing; a closed home\'s sheet is in the year it closed, newest first', gs.map(x => [x.title, x.rows.map(r => r.id).join(' ')]),
    [['In progress', 'q b m1 m2 a i'], ['Not in a deal now', 'c d e'], ['No listing matches', 'j k o r'], ['2026', 'n1 n2 f h z'], ['No closing date', 'g'], ['Fell through', 's']]);
  check('groups: every record is in one group, once', gs.reduce((n, x) => n + x.rows.length, 0), rows.length);
  check('homes: one home\'s sheets together, everything else alone', DS.homes(gs[0].rows, st, fmt).map(h => h.map(r => r.id).join('+')), ['q', 'b', 'm1+m2', 'a', 'i']);
  check('the soft line says the real status; one with no match keeps the sheet\'s own date', [DS.softLine(rows[5], fmt, st.f), DS.softLine(rows[9], fmt, st.j)], ['We listed it \u00b7 Co-op \u00b7 Closed D(2026-11-05)', 'We listed it \u00b7 Co-op \u00b7 The sheet says contract signed D(2026-11-03)']);
  {
    const one = (r, o) => { const x = DS.statusOf(r, o); return [x.is, DS.statusWords(x, fmt)]; }, c = [{ deal_id: 'a', state: 'closed', closed_on: '2026-05-01' }], a = P('a');
    check('status: a rental says nothing about a sale sheet; a pitch is no listing', [one(a, { listings: [L('a', 'Rented', {}, { kind: 'rental' })] }), one(a, { listings: [L('a', 'Pitch')] }), one(a, { listings: [L('a', 'Live', {}, { kind: 'rental' }), L('a', 'In contract', {}, { kind: 'sale' })] })], [['unknown', 'The home\'s only listing is a rental'], ['unknown', ''], ['on', 'In contract']]);
    check('status: a closing that names the sheet beats a later listing', [one(a, { listings: [L('a', 'Live')], closings: c }), one(a, { listings: [L('a', 'Sold'), L('a', 'Prep')], closings: c })], Array(2).fill(['closed', 'Closed D(2026-05-01)']));
    const two = [a, P('a2', { place_id: 'pl-a', address: 'a Example St' })], s2 = DS.statuses(two, { listings: [L('a', 'Sold', { closedOn: on('2026-05-01') })], closings: c });
    check('status: two sheets, and the track record names one: that one closed, the other says another did', ['a', 'a2'].map(k => DS.statusWords(s2[k], fmt)), ['Closed D(2026-05-01)', 'Another sheet for this home closed']);
    const mix = [P('u', { place_id: 'pp' }), P('v', { place_id: 'pp', side: 'buy' }), P('w', { place_id: 'pp' })];
    check('homes: sheets of one home that say different things keep their own rows', DS.homes(mix, {}, fmt).map(h => h.map(r => r.id).join('+')), ['u+w', 'v']);
  }
  check('a tab\'s number, and nothing else of its name', ['100 E1-10C-Sample 4', '100 E1-10C-Sample 3 - Other', '200 E2-17A - Sample', '200 E2-17A-Sample 01', '52 E4 - 10 - Sample', '', null].map(DS.tabNumber), ['4', '3', '', '1', '', '', '']);
}

/* ---------- the search: an address, never a person ---------- */
const REC = { address: '12 West 9 Street', unit: '4A', property_name: 'Example House', side: 'list' };
check('search finds by address as typed, as the address rules spell it, by apartment and by building name', ['west 9', 'W 9th', '12 w 9th st', '4a', 'example house', '12 4A', 'EXAMPLE'].map(q => DS.matches(REC, q, ADDR.normalize)), Array(7).fill(true));
check('search: the words around an apartment are passed over', ['12 west 9 apt 4a', '12 West 9 St - 4A', '12 west 9 unit 4a', 'Apt. 4A', '12 West 9 Street, #4A', '12 west 9 apt'].map(q => DS.matches(REC, q, ADDR.normalize)).concat(DS.matches(REC, '12 west 9 apt 5b', ADDR.normalize)), [true, true, true, true, true, true, false]);
check('search: a miss is a miss; an empty search keeps every row', ['east 9', '13 west', '5B', 'Pat Sample', 'We listed it'].map(q => DS.matches(REC, q, ADDR.normalize)).concat([DS.matches(REC, '', ADDR.normalize), DS.matches(REC, '   ', ADDR.normalize)]), [false, false, false, false, false, true, true]);
check('search never looks at anything but the address, apartment and building name', DS.matches(Object.assign({ name: 'Pat Sample', terms: { referral: 'Pat Sample' }, source_tab: 'Pat Sample' }, REC), 'Pat Sample', ADDR.normalize), false);

/* ---------- a term's value as shown ---------- */
const W = { money: n => '$' + n.toLocaleString('en-US'), date: d => 'D(' + d + ')' };
check('a money term that is a bare number reads as dollars; anything else is as written', [
  DS.termText('askingPrice', '2500000', W), DS.termText('maintenance', '$1,900', W), DS.termText('maintenance', '1900.50', W), DS.termText('maintenance', '1,900 incl. electric', W), DS.termText('commission', '6', W), DS.termText('flipTax', '2', W)],
  ['$2,500,000', '$1,900', '$1,900.50', '1,900 incl. electric', '6', '2']);
check('a bare money number shows as dollars, cents only when it has them; words stay as written; the writer rounds nothing it was not given', [
  DS.termText('maintenance', '2129.63', W), DS.termText('maintenance', '2129.60', W), DS.termText('maintenance', '1900.00', W), DS.termText('maintenance', '$1,100/mo. thru July 2026', W), DS.termText('financingAmount', 'ALL CASH', W),
  DS.termText('commonCharges', '$1,180.5', W), DS.termText('assessment', '210', W), DS.termText('capitalContribution', '5000', W), DS.termText('commission', '2% of the purchase price', W), DS.termText('maintenance', '12.345', W)],
  ['$2,129.63', '$2,129.60', '$1,900', '$1,100/mo. thru July 2026', 'ALL CASH', '$1,180.50', '$210', '$5,000', '2% of the purchase price', '12.345']);
check('a term that is a placeholder shows as written', [DS.termText('financingContingency', 'N/A', W), DS.termRows({ terms: { financingContingency: 'N/A', maintenance: '2129.63' } }, W, true)], ['N/A', [['maintenance', 'Maintenance', '$2,129.63'], ['financingContingency', 'Financing contingency', 'N/A']]]);
check('a date term that is a bare date reads as the workspace writes dates; anything else is as written', [
  DS.termText('acceptedOffer', '9/14/12', W), DS.termText('boardApproved', '2024-02-29', W), DS.termText('interviewDate', 'week of 9/14', W), DS.termText('boardApproved', '2/30/2024', W), DS.termText('inclusions', '9/14/12', W), DS.termText('closingDate', '3/14/2024', W)],
  ['D(2012-09-14)', 'D(2024-02-29)', 'week of 9/14', '2/30/2024', '9/14/12', 'D(2024-03-14)']);
check('a term the table does not know, an empty one and a missing writer are safe', [DS.termText('mystery', 'x', W), DS.termText('askingPrice', '  ', W), DS.termText('askingPrice', '2500000'), DS.termText('askingPrice', null, W)], ['x', '', '2500000', '']);

/* ---------- the links ---------- */
check('a number is a tel: link only when it is nothing but a number of 7 to 15 digits; the link is the digits alone', [
  DS.tel('212-555-0100'), DS.tel('(212) 555-0100'), DS.tel('+1 212.555.0100'), DS.tel('555-0100'), DS.tel('555-010'), DS.tel('212-555-0100 x12'), DS.tel('call the office'), DS.tel('1234567890123456'), DS.tel(''), DS.tel(null)],
  ['tel:2125550100', 'tel:2125550100', 'tel:12125550100', 'tel:5550100', '', '', '', '', '', '']);
check('an email is a mailto: link only when it looks like one, with its parts URL-encoded', [
  DS.mail('pat@example.com'), DS.mail('pat+deal@example.com'), DS.mail('pat?subject=x&body=y@example.com'), DS.mail('pat @example.com'), DS.mail('pat@example'), DS.mail('pat@@example.com'), DS.mail('javascript:alert(1)'), DS.mail(''),
  DS.mail('x@example.com"onmouseover="y'), DS.mail('<pat@example.com>'), DS.mail('pat@example.com (home)')],
  ['mailto:pat@example.com', 'mailto:pat%2Bdeal@example.com', 'mailto:pat%3Fsubject%3Dx%26body%3Dy@example.com', '', '', '', '', '', '', '', '']);
check('an id is a uuid or it is not an id', [DS.isId('0d0d0000-0000-4000-8000-000000000001'), DS.isId('0d0d0000-0000-4000-8000-00000000000z'), DS.isId('0d0d0000-0000-4000-8000-000000000001&select=*'), DS.isId(''), DS.isId(null)], [true, false, false, false, false]);

/* ---------- the people, by side ---------- */
const P = (role, position, o) => Object.assign({ role, position, name: role + position }, o);
const CAST = [P('closing_agent', 1), P('purchaser', 1), P('seller', 2), P('seller', 1), P('buyer_agent', 1), P('seller_agent', 1), P('manager_assistant', 1), P('manager', 1), P('purchaser_attorney', 1), P('seller_attorney', 1)];
const shape = gs => gs.map(x => [x.title, x.roles.map(r => r.role)]);
check('people, we listed it: Other side (purchaser\'s attorney, buyer\'s agent, purchaser), Our side (seller\'s attorney, seller\'s agent, seller), then Building', shape(DS.peopleGroups(CAST, 'list')), [
  ['Other side', ['purchaser_attorney', 'buyer_agent', 'purchaser']], ['Our side', ['seller_attorney', 'seller_agent', 'seller']], ['Building', ['manager', 'manager_assistant', 'closing_agent']]]);
check('people, we brought the buyer: the same, mirrored', shape(DS.peopleGroups(CAST, 'buy')), [
  ['Other side', ['seller_attorney', 'seller_agent', 'seller']], ['Our side', ['purchaser_attorney', 'buyer_agent', 'purchaser']], ['Building', ['manager', 'manager_assistant', 'closing_agent']]]);
check('people, both sides or an unknown side: no side headings, the sheet\'s own role order', [both(CAST, 'both'), both(CAST, null), both(CAST, 'nonsense')], Array(3).fill([['', DS.ROLES.map(r => r[0])]]));
function both(c, s) { return shape(DS.peopleGroups(c, s)); }
check('people: a role with nobody in it is not drawn, a group with nobody in it is not drawn, a person with nothing on them is not drawn', [
  shape(DS.peopleGroups([P('seller', 1), P('manager', 1), P('buyer_agent', 1, { name: '  ' })], 'list')), shape(DS.peopleGroups([P('manager', 1)], 'buy')), shape(DS.peopleGroups([], 'list')), shape(DS.peopleGroups(null, null))],
  [[['Our side', ['seller']], ['Building', ['manager']]], [['Building', ['manager']]], [], []]);
check('people: several in a role say the plural once, in position order; one says the singular', (() => { const r = DS.peopleGroups([P('seller', 2, { name: 'B' }), P('seller', 1, { name: 'A' }), P('purchaser', 1)], 'list'); return r.map(g => g.roles.map(x => [x.label, x.people.map(p => p.name)])); })(),
  [[['Purchaser', ['purchaser1']]], [['Sellers', ['A', 'B']]]]);
check('people: every role the import keeps is drawn in every grouping', ['list', 'buy', 'both'].map(s => DS.peopleGroups(GUARD.ROLES.map(r => P(r, 1)), s).reduce((n, g) => n.concat(g.roles.map(r => r.role)), []).sort()), Array(3).fill(GUARD.ROLES.slice().sort()));
check('people: a person who is ours is drawn even with no other word', DS.peopleGroups([{ role: 'seller_agent', position: 1, ours: true }], 'list').length, 1);

/* ---------- a person\'s lines ---------- */
check('contacts: phones first (office, cell, home, phone), then email, then fax; a real number or address is a link, a fax never', DS.contacts({ fax: '212-555-0113', email: 'pat@example.com', phone: '212-555-0104', home: '212-555-0103', cell: '212-555-0102', office: '212-555-0101' }).map(c => [c.label, c.value, c.href]), [
  ['Office', '212-555-0101', 'tel:2125550101'], ['Cell', '212-555-0102', 'tel:2125550102'], ['Home', '212-555-0103', 'tel:2125550103'], ['Phone', '212-555-0104', 'tel:2125550104'], ['Email', 'pat@example.com', 'mailto:pat@example.com'], ['Fax', '212-555-0113', '']]);
check('contacts: a phone or email that is not one stays plain and is labelled Note, never Phone or Email', DS.contacts({ phone: 'call the office', home: '212-555-0101 ext 4', email: 'not an email' }).map(c => [c.label, c.value, c.href]), [
  ['Note', '212-555-0101 ext 4', ''], ['Note', 'call the office', ''], ['Note', 'not an email', '']]);
check('contacts: nothing in, nothing out', [DS.contacts({}), DS.contacts(null), DS.contacts({ office: '  ', email: '' })], [[], [], []]);

/* ---------- the market part of a read ---------- */
check('market part: every state is none, some states are in.(), none or a bad name is null (no read)', [DS.marketPart({ markets: null }), DS.marketPart({ markets: ['NYC'] }), DS.marketPart({ markets: ['NJ', 'FL'] }), DS.marketPart({ markets: [] }), DS.marketPart({}), DS.marketPart({ markets: ['nyc)&x=1'] }), DS.marketPart({ markets: ['NYC', 'a,b'] }), DS.marketPart(null)],
  ['', '&market=in.(NYC)', '&market=in.(NJ,FL)', null, null, null, '&market=in.(NYC)', null]);

/* ---------- the lines of The deal, shared by the screen and the print ---------- */
check('head rows: each from its own column, written by the writers; an empty column falls back to the sheet\'s own words', [
  DS.headRows({ sale_price: 1250000, shares: 1450, contract_date: '2024-01-10', closing_date: '2024-03-14', terms: { salePrice: 'x', shares: 'y' } }, W),
  DS.headRows({ terms: { salePrice: 'see rider', closingDate: ' on or about June ' } }, W), DS.headRows({}, W), DS.headRows(null)], [
  [['salePrice', 'Sale price', '$1,250,000'], ['shares', 'Shares', '1,450'], ['signedContract', 'Contract signed', 'D(2024-01-10)'], ['closingDate', 'Closing', 'D(2024-03-14)']],
  [['salePrice', 'Sale price', 'see rider'], ['closingDate', 'Closing', 'on or about June']], [], []]);
check('term rows: every other kept term with a value, in the table\'s order; a head term, an empty one and an unknown key are not rows',
  DS.termRows({ terms: { boardApproved: '2/20/2024', mystery: 'x', salePrice: '1', maintenance: '1900', commission: '5', rooms: ' ' } }, W), [['maintenance', 'Maintenance', '$1,900'], ['commission', 'Commission', '5'], ['boardApproved', 'Board approved', 'D(2024-02-20)']]);
check('term rows, sent only: the never-sent rows are gone', DS.termRows({ terms: { boardApproved: '2/20/2024', maintenance: '1900', commission: '5' } }, W, true), [['maintenance', 'Maintenance', '$1,900']]);

/* ---------- the printed transaction sheet: what leaves the team ---------- */
const NEVER = ['askingPrice', 'commission', 'referral', 'listingNumber', 'exclusiveDate', 'acceptedOffer', 'transactionSheetOut', 'dueDiligenceOut', 'contractsOut', 'rfcDone', 'boardPackageSent', 'boardPackageSubmitted', 'interviewDate', 'boardApproved'];
const SENT = ['propertyName', 'salePrice', 'shares', 'signedContract', 'closingDate', 'commonInterest', 'maintenance', 'commonCharges', 'taxes', 'assessment', 'flipTax', 'flipTaxPaidBy', 'mansionTax', 'capitalContribution',
  'financing', 'financingAmount', 'financingContingency', 'inclusions', 'exclusions', 'type', 'rooms', 'bedrooms', 'baths', 'proposedClosing'];
check('every term the import keeps says, with a plain true or false, whether it is sent', GUARD.TERM_KEYS.filter(k => { const row = DS.TERMS.filter(t => t[0] === k)[0]; return !row || row.length !== 4 || (row[3] !== true && row[3] !== false); }), []);
check('the never-sent terms, by name: commission, referral, the asking price, the listing\'s number and date, the team\'s progress dates', DS.TERMS.filter(t => t[3] === false).map(t => t[0]).sort(), NEVER.slice().sort());
check('the sent terms, by name', DS.TERMS.filter(t => t[3] === true).map(t => t[0]).sort(), SENT.slice().sort());
check('the deal\'s own dates are sent: contract signed, proposed closing, closing', ['signedContract', 'proposedClosing', 'closingDate'].map(k => DS.TERMS.filter(t => t[0] === k)[0][3]), [true, true, true]);

const allTerms = {}; GUARD.TERM_KEYS.forEach(k => { allTerms[k] = 'v-' + k; }); allTerms.mystery = 'v-mystery';
const FULLREC = { source: 'nyc-closed', source_tab: 'TABNAME', side: 'list', address: '100 Example St', unit: '4A', property_name: 'Example House', kind: 'coop', corrected_at: '2026-12-18T10:00:00Z', terms: allTerms };
const PRO = { firm: 'Sample & Sample LLP', address: '1 Example Plaza', office: '212-555-0103 x12', cell: '917-555-0700', home: '212-555-0701', fax: '212-555-0113', phone: 'call the desk', email: 'not quite an email' };
const CASTP = [P('closing_agent', 1, PRO), P('purchaser', 1, PRO), P('seller', 2, PRO), P('seller', 1, PRO), P('buyer_agent', 1, PRO), P('seller_agent', 1, Object.assign({ ours: true }, PRO)), P('manager_assistant', 1, PRO), P('manager', 1, PRO),
  P('purchaser_attorney', 1, PRO), P('seller_attorney', 1, PRO)];
const sheet = DS.sheetForPrint(FULLREC, CASTP, W), flat = JSON.stringify(sheet);
check('the sheet\'s heading: its label, the address and apartment, the building and Co-op beneath (never our side), the team at the right, the footer', [sheet.label, sheet.title, sheet.sub, sheet.team, sheet.foot],
  ['Transaction sheet', '100 Example St, 4A', 'Example House \u00b7 Co-op', ['The GVC Team', 'Douglas Elliman'], 'The GVC Team \u00b7 Douglas Elliman']);
check('with no address the building\'s name is the title and is not said again beneath', (() => { const s = DS.sheetForPrint({ property_name: 'Sample Court', kind: 'condo' }, [], W); return [s.title, s.sub]; })(), ['Sample Court', 'Condo']);
check('with neither, the plain title, and the building from the sheet\'s own words when only they hold it', [DS.sheetForPrint({}, [], W).title, DS.sheetForPrint({ terms: { propertyName: 'Example House' } }, [], W).title], ['No address on the sheet', 'Example House']);
check('the pairs, fixed and in the paper form\'s order, whichever side the team was on', ['list', 'buy', 'both', null].map(side => DS.sheetForPrint(Object.assign({}, FULLREC, { side }), CASTP, W).pairs.map(pr => pr.map(c => c.role))),
  Array(4).fill([['seller', 'purchaser'], ['seller_attorney', 'purchaser_attorney'], ['seller_agent', 'buyer_agent'], ['manager', 'closing_agent']]));
check('the pairs hold every kept role once: eight cells, and the assistant under the managing agent', [DS.PAIRS.reduce((a, b) => a.concat(b), []).concat(['manager_assistant']).sort(), sheet.pairs[3][0].people.map(p => [p.small, p.name])], [GUARD.ROLES.slice().sort(), [['', 'manager1'], ['Assistant', 'manager_assistant1']]]);
check('a cell is headed by its role, plural when several are printed', sheet.pairs.map(pr => pr.map(c => c.label)), [['Sellers', 'Purchaser'], ['Seller\'s attorney', 'Purchaser\'s attorney'], ['Seller\'s agent', 'Buyer\'s agent'], ['Managing agent', 'Closing agent']]);
check('several people in a role are listed in position order', sheet.pairs[0][0].people.map(p => p.name), ['seller1', 'seller2']);
check('a seller and a purchaser print by name only: no firm, address, number or email', sheet.pairs[0].map(c => c.people.map(p => [p.name, p.firm, p.address, p.lines])), [[['seller1', '', '', []], ['seller2', '', '', []]], [['purchaser1', '', '', []]]]);
check('a professional prints name, firm, address, then the office, phone, fax and email columns, each under its column\'s label and exactly as written', (() => { const p = sheet.pairs[1][0].people[0]; return [p.name, p.firm, p.address, p.lines.map(l => [l.label, l.value])]; })(),
  ['seller_attorney1', 'Sample & Sample LLP', '1 Example Plaza', [['Office', '212-555-0103 x12'], ['Phone', 'call the desk'], ['Fax', '212-555-0113'], ['Email', 'not quite an email']]]);
check('nobody\'s cell or home number is anywhere on the sheet, and no line is labelled Note, Cell or Home', [/917-555-0700|212-555-0701/.test(flat), /"label":"(Note|Cell|Home)"/.test(flat)], [false, false]);
check('one of ours prints the name and The GVC Team, nothing else', sheet.pairs[2][0].people, [{ name: 'seller_agent1', firm: 'The GVC Team', address: '', lines: [], small: '' }]);
check('the printed name: the firm when there is no name; one of ours with no name is The GVC Team alone; a person with neither is skipped', DS.sheetForPrint({}, [
  { role: 'seller', position: 1, firm: 'Example Holdings LLC', address: '9 Private Rd' }, { role: 'seller_agent', position: 1, ours: true, cell: '917-555-0700' }, { role: 'buyer_agent', position: 1, office: '212-555-0100' },
  { role: 'purchaser_attorney', position: 1, firm: 'Sample & Sample LLP', office: '212-555-0100' }], W).pairs.map(pr => pr.map(c => c.people.map(p => [p.name, p.firm, p.lines.length]))),
  [[[['Example Holdings LLC', '', 0]], []], [[], [['Sample & Sample LLP', '', 1]]], [[['The GVC Team', '', 0]], []], [[], []]]);
const GHOST = [{ role: 'buyer_agent', position: 1, name: 'N/A', firm: 'na' }, { role: 'seller_attorney', position: 1, name: 'None', firm: '-' }, { role: 'purchaser', position: 1, name: 'TBD' }, { role: 'seller', position: 1, name: 'Pat Sample', firm: 'N/A' }, { role: 'manager', position: 1, name: '' }];
check('people: a party whose name and firm are all placeholders is no party (on screen)', DS.peopleGroups(GHOST, 'list').map(g => g.roles.map(r => [r.role, r.people.map(p => p.name)])), [[[['seller', ['Pat Sample']]]]].map(x => x[0]));
check('people: a placeholder-only party prints as None listed; a real name keeps its cell and loses a placeholder firm', DS.sheetForPrint({}, GHOST, W).pairs.map(pr => pr.map(c => [c.role, c.people.map(p => [p.name, p.firm])])),
  [[['seller', [['Pat Sample', '']]], ['purchaser', []]], [['seller_attorney', []], ['purchaser_attorney', []]], [['seller_agent', []], ['buyer_agent', []]], [['manager', []], ['closing_agent', []]]]);
check('people: one of ours with a placeholder name is still drawn, as The GVC Team', DS.sheetForPrint({}, [{ role: 'seller_agent', position: 1, ours: true, name: 'N/A' }], W).pairs[2][0].people, [{ name: 'The GVC Team', firm: '', address: '', lines: [], small: '' }]);
check('a role with nobody is an empty cell (the page says None listed), never left off', DS.sheetForPrint({}, [], W).pairs.map(pr => pr.map(c => [c.role, c.people.length])),
  [[['seller', 0], ['purchaser', 0]], [['seller_attorney', 0], ['purchaser_attorney', 0]], [['seller_agent', 0], ['buyer_agent', 0]], [['manager', 0], ['closing_agent', 0]]]);
check('an assistant with no managing agent: the cell shows the assistant alone, under the small label', DS.sheetForPrint({}, [P('manager_assistant', 1)], W).pairs[3][0], { role: 'manager', label: 'Managing agent', people: [{ name: 'manager_assistant1', firm: '', address: '', lines: [], small: 'Assistant' }] });
/* the "Assistant" line: ours when its email is the team's, otherwise the building's */
const OURS_A = (email) => P('manager_assistant', 1, { name: 'Test Person', email });
check('the assistant role is labelled plainly Assistant', DS.ROLES.filter(r => r[0] === 'manager_assistant')[0].slice(1), ['Assistant', 'Assistants']);
check('screen: an assistant at elliman.com or gvcrealestateteam.com (any case or subdomain) is under Our side after our agent; anyone else stays under Building',
  [['test.person@elliman.com'], ['TEST.PERSON@Mail.GVCRealEstateTeam.com'], ['pat@example.com'], ['pat@notelliman.com'], ['']].map(([e]) => shape(DS.peopleGroups([P('seller_agent', 1), P('manager', 1), OURS_A(e)], 'list'))),
  [0, 1].map(() => [['Our side', ['seller_agent', 'manager_assistant']], ['Building', ['manager']]]).concat([2, 3, 4].map(() => [['Our side', ['seller_agent']], ['Building', ['manager', 'manager_assistant']]])));
check('screen: on a buyer-side deal our assistant follows the buyer\'s agent; never on the other side', shape(DS.peopleGroups([P('buyer_agent', 1), P('seller_agent', 1), OURS_A('test.person@elliman.com')], 'buy')), [['Other side', ['seller_agent']], ['Our side', ['buyer_agent', 'manager_assistant']]]);
const pa = DS.sheetForPrint({ side: 'list' }, [P('manager', 1), P('seller_agent', 1, { ours: true }), OURS_A('test.person@elliman.com'), P('manager_assistant', 2, { name: 'Other Person', email: 'o@example.com', cell: '917-555-0700', office: '212-555-0100' })], W);
check('print: our assistant is one of ours (name, The GVC Team, no lines) in our agent\'s cell; the other assistant stays under the managing agent with an office line and never a cell', [pa.pairs[2][0].people, pa.pairs[3][0].people.map(p => [p.small, p.name, p.lines.map(l => l.label)])],
  [[{ name: 'seller_agent1', firm: 'The GVC Team', address: '', lines: [], small: '' }, { name: 'Test Person', firm: 'The GVC Team', address: '', lines: [], small: 'Assistant' }], [['', 'manager1', []], ['Assistant', 'Other Person', ['Office', 'Email']]]]);
check('print: on a buyer-side deal our assistant is in the buyer\'s agent cell', DS.sheetForPrint({ side: 'buy' }, [OURS_A('test.person@elliman.com')], W).pairs.map(pr => pr.map(c => c.people.length)), [[0, 0], [0, 0], [0, 1], [0, 0]]);
check('a bare 1, 2 or 1.5 in assessment, capital contribution or amount financed is never dollars; a bare 2500 is, and a $ figure always', [['assessment', '2'], ['capitalContribution', '1.5'], ['financingAmount', '80'], ['assessment', '2500'], ['capitalContribution', '$2'], ['maintenance', '2']].map(([k, v]) => DS.termText(k, v, W)),
  ['2', '1.5', '80', W.money(2500), W.money(2), W.money(2)]);
const PRINT = ['proposedClosing', 'maintenance', 'commonCharges', 'taxes', 'assessment', 'flipTax', 'flipTaxPaidBy', 'mansionTax', 'capitalContribution', 'financing', 'financingAmount', 'financingContingency', 'type', 'rooms', 'bedrooms', 'baths', 'commonInterest', 'inclusions', 'exclusions'];
check('The deal opens with the four head figures (the strip), then every sent term in the printed order; nothing twice', [sheet.head.map(x => x[0]), sheet.deal.map(x => x[0])], [['salePrice', 'shares', 'signedContract', 'closingDate'], PRINT]);
check('the printed order is data and names every sent term that is not a head figure, once (so none can be dropped by it)', [DS.PRINT_ORDER, DS.PRINT_ORDER.slice().sort(), DS.TERMS.filter(t => t[2] !== 'head' && t[3] === true).map(t => t[0]).sort()], [PRINT, PRINT.slice().sort(), PRINT.slice().sort()]);
check('the print order does not change the screen\'s Terms and dates order', DS.termRows({ terms: { exclusions: 'x', proposedClosing: '1/2/2027', maintenance: '1', commonInterest: '2' } }, W, true).map(x => x[0]), ['commonInterest', 'maintenance', 'exclusions', 'proposedClosing']);
check('Proposed closing is not printed when it shows the same date as Closing; a different date, or no closing, keeps it', [
  DS.sheetForPrint({ closing_date: '2026-12-01', terms: { proposedClosing: '12/1/2026' } }, [], W).deal.map(x => x[0]), DS.sheetForPrint({ closing_date: '2026-12-01', terms: { proposedClosing: '12/15/2026' } }, [], W).deal.map(x => x[0]),
  DS.sheetForPrint({ terms: { proposedClosing: '12/15/2026' } }, [], W).deal.map(x => x[0])], [[], ['proposedClosing'], ['proposedClosing']]);
check('a sent key the print order does not name follows at the end, never dropped', (() => { const row = ['zzExtra', 'Extra', '', true]; DS.TERMS.push(row); try { return DS.sheetForPrint({ terms: { zzExtra: 'x', exclusions: 'y', maintenance: '1' } }, [], W).deal.map(x => x[0]); } finally { DS.TERMS.pop(); } })(), ['maintenance', 'exclusions', 'zzExtra']);
check('each never-sent term, though it has a value, is nowhere on the sheet', NEVER.filter(k => flat.indexOf('v-' + k) !== -1 || sheet.deal.some(x => x[0] === k)), []);
check('each sent term\'s value is on the sheet (the building in the heading)', SENT.filter(k => k !== 'propertyName' && flat.indexOf('v-' + k) === -1), []);
check('a key the table does not know, the source line and "Corrected by" are nowhere on the sheet', [/v-mystery/.test(flat), /TABNAME|closed-deals|Corrected|nyc-closed/.test(flat)], [false, false]);
check('a row with no flag is not printed (strictly true, not merely truthy)', (() => { const row = DS.TERMS.filter(t => t[0] === 'maintenance')[0], was = row[3]; let out = [];
  try { row[3] = undefined; out.push(DS.sheetForPrint({ terms: { maintenance: '1900' } }, [], W).deal.length); row[3] = 'yes'; out.push(DS.sheetForPrint({ terms: { maintenance: '1900' } }, [], W).deal.length); } finally { row[3] = was; }
  out.push(DS.sheetForPrint({ terms: { maintenance: '1900' } }, [], W).deal.length); return out; })(), [0, 0, 1]);
check('hostile text comes back as the same plain text, for the page to escape: the sheet is data, it builds no markup', (() => { const s = DS.sheetForPrint({ address: '<img src=x onerror=1>', terms: { inclusions: '<script>x</script>' } }, [{ role: 'seller', position: 1, name: '"><b>x</b>' }], W);
  return [s.title, s.deal[0][2], s.pairs[0][0].people[0].name]; })(), ['<img src=x onerror=1>', '<script>x</script>', '"><b>x</b>']);
check('how much is on the page: a sparse deal is roomy, a usual one even, the fullest full', [DS.sheetForPrint({ sale_price: 1, contract_date: '2026-01-02', closing_date: '2026-03-04' }, [P('seller', 1), P('purchaser', 1)], W).fit,
  DS.sheetForPrint({ sale_price: 1, terms: { maintenance: '1', taxes: '2', financing: '3' } }, [P('seller', 1), P('purchaser', 1), P('seller_attorney', 1, PRO), P('purchaser_attorney', 1, PRO), P('buyer_agent', 1, PRO)], W).fit, sheet.fit], ['roomy', 'even', 'full']);
const lp = (role, n) => P(role, 1, { name: 'Bartholomew Alexander Sample-Example III', firm: 'Sample Example & Associates International Legal Services LLP', address: n + '200 Example Boulevard, Suite 4500, North Example Heights, New York, NY 10099', office: '212-555-0100 ext 4455', email: 'bartholomew.alexander@sample-example-associates.example' });
const shortP = role => P(role, 1, { name: 'Sam', firm: 'Firm', address: '1 St', office: '212-555-0100', email: 'a@b.co' });
check('how much is on the page counts wrapped party lines too: the same deal with long names, firms and addresses is set smaller than with short ones, and never larger than fits', ['seller_attorney', 'purchaser_attorney', 'buyer_agent', 'manager'].map((r, i, all) => all.slice(0, i + 1)).map(rs => [DS.sheetForPrint({ sale_price: 1 }, rs.map(shortP), W).fit, DS.sheetForPrint({ sale_price: 1 }, rs.map(r => lp(r, 1)), W).fit]),
  [['roomy', 'even'], ['roomy', 'even'], ['roomy', 'even'], ['even', 'full']]);

/* ---------- the file names no table: only the two readers do (scripts/test-deals-readers.js) ---------- */
const src = fs.readFileSync(path.join(__dirname, '..', 'assets', 'js', 'deal-sheet.js'), 'utf8');
check('deal-sheet.js is words only: no request, no storage, no table name', [/deal_(records|parties)|rest\/v1|fetch\(|localStorage|sessionStorage|document\./.test(src)], [false]);

if (failures.length) {
  console.log(pass + ' passed, ' + failures.length + ' failed\n');
  failures.forEach(f => console.log('  FAIL ' + f));
  process.exit(1);
}
console.log(pass + ' passed');
