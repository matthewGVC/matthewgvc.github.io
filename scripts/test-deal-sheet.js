/* ============================================================
   The deal sheet's words (assets/js/deal-sheet.js), held to what the import keeps.

   The import keeps a fixed list of terms and roles (helper/deals/guard.js: TERM_KEYS, ROLES). This test requires
   that file for those two lists only (nothing in it reads a database or a sheet) and holds the page's label table
   and role list to them, so nothing kept can lack a plain name. Then the words themselves: the side, co-op or
   condo, the date words by file, the groups of the list, the address search, and the links a number or an email
   may carry. Made-up addresses and people only.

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
check('where it came from', [DS.sourceWords({ source: 'nyc-closed', source_tab: '12E' }), DS.sourceWords({ source: 'nyc-progress', source_tab: ' 100 Example 4A ' }), DS.sourceWords({ source: 'nyc-closed' }), DS.sourceWords({ source: 'elsewhere', source_tab: 'x' })],
  ['From the closed-deals sheet, tab 12E', 'From the in-progress sheet, tab 100 Example 4A', 'From the closed-deals sheet', '']);
check('the title: address and apartment; the building\'s name when there is no address; a plain line when there is neither (never the tab)', [
  DS.title({ address: '100 Example St', unit: '4A', property_name: 'Example House' }), DS.title({ address: '100 Example St' }), DS.title({ property_name: 'Example House', unit: '9C' }),
  DS.title({ address: '  ', unit: '', source_tab: 'TAB NAME' }), DS.title(null)], ['100 Example St, 4A', '100 Example St', 'Example House, 9C', 'No address on the sheet', 'No address on the sheet']);
check('the soft line: side, kind, date words; unknown parts are left out, not dashed', [
  DS.softLine({ source: 'nyc-closed', side: 'list', kind: 'coop', closing_date: '2024-03-14' }, fmt), DS.softLine({ source: 'nyc-closed', closing_date: '2024-03-14' }, fmt), DS.softLine({ source: 'nyc-progress', side: 'both' }, fmt)],
  ['We listed it \u00b7 Co-op \u00b7 Closed D(2024-03-14)', 'Closed D(2024-03-14)', 'Both sides \u00b7 In progress']);

/* ---------- the groups ---------- */
const R = (id, o) => Object.assign({ id, source: 'nyc-closed', address: id + ' Example St' }, o);
const g = DS.groups([
  R('a', { closing_date: '2024-03-14' }), R('b', { closing_date: '2023-01-05' }), R('c', { closing_date: '2024-01-02' }), R('d', {}), R('e', { source: 'nyc-progress', contract_date: '2026-11-03' }),
  R('f', { source: 'nyc-progress', closing_date: '2027-02-03' }), R('g', { source: 'nyc-progress' }), R('h', { address: '9 Example St' }), R('i', { source: 'nyc-progress', contract_date: '2026-12-01' })]);
check('groups: In progress first, then each year newest first, then No closing date', g.map(x => x.title), ['In progress', '2027', '2024', '2023', 'No closing date']);
check('groups: a year keeps the order its rows came in; an in-progress record with a closing date sits under its year', g.map(x => x.rows.map(r => r.id).join('')), ['ieg', 'f', 'ac', 'b', 'hd']);
check('groups: nothing in, nothing out', [DS.groups([]), DS.groups(null)], [[], []]);

/* ---------- the search: an address, never a person ---------- */
const REC = { address: '12 West 9 Street', unit: '4A', property_name: 'Example House', side: 'list' };
check('search finds by address as typed, as the address rules spell it, by apartment and by building name', ['west 9', 'W 9th', '12 w 9th st', '4a', 'example house', '12 4A', 'EXAMPLE'].map(q => DS.matches(REC, q, ADDR.normalize)), Array(7).fill(true));
check('search: a miss is a miss; an empty search keeps every row', ['east 9', '13 west', '5B', 'Pat Sample', 'We listed it'].map(q => DS.matches(REC, q, ADDR.normalize)).concat([DS.matches(REC, '', ADDR.normalize), DS.matches(REC, '   ', ADDR.normalize)]), [false, false, false, false, false, true, true]);
check('search never looks at anything but the address, apartment and building name', DS.matches(Object.assign({ name: 'Pat Sample', terms: { referral: 'Pat Sample' }, source_tab: 'Pat Sample' }, REC), 'Pat Sample', ADDR.normalize), false);

/* ---------- a term's value as shown ---------- */
const W = { money: n => '$' + n.toLocaleString('en-US'), date: d => 'D(' + d + ')' };
check('a money term that is a bare whole number reads as dollars; anything else is as written', [
  DS.termText('askingPrice', '2500000', W), DS.termText('maintenance', '$1,900', W), DS.termText('maintenance', '1900.50', W), DS.termText('maintenance', '1,900 incl. electric', W), DS.termText('commission', '6', W), DS.termText('flipTax', '2', W)],
  ['$2,500,000', '$1,900', '1900.50', '1,900 incl. electric', '6', '2']);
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

/* ---------- the file names no table: only the two readers do (scripts/test-deals-readers.js) ---------- */
const src = fs.readFileSync(path.join(__dirname, '..', 'assets', 'js', 'deal-sheet.js'), 'utf8');
check('deal-sheet.js is words only: no request, no storage, no table name', [/deal_(records|parties)|rest\/v1|fetch\(|localStorage|sessionStorage|document\./.test(src)], [false]);

if (failures.length) {
  console.log(pass + ' passed, ' + failures.length + ' failed\n');
  failures.forEach(f => console.log('  FAIL ' + f));
  process.exit(1);
}
console.log(pass + ' passed');
