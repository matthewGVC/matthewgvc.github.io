/* ============================================================
   Tests for the deal sheet reader: helper/deals/guard.js (what is kept) and helper/deals/parse.js
   (one tab → a record and its people). Every person, firm, address and number here is made up.

   Plain Node:  node scripts/test-deals-parse.js
   ============================================================ */
'use strict';

const G = require('../helper/deals/guard.js');
const { parseSheet, number, day } = require('../helper/deals/parse.js');

let pass = 0;
const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}

/* ---------- the guard ---------- */
const REFUSED = ['123.45.6789', '123\u201345\u20136789', '123 456 789', '123-456-789', '12-3456789', 123456789012, 1e21, 12345678901234567890,
  '123-45-6789', 'SS 123 45 6789', 'her number is 123-45-6789.', '123456789', 'id 987654321 on file', '4111 1111 1111 1111',
  '4111-1111-1111-1111', '3782 8224 6310 005', '123456789012', 'wire to 000123456789012',
  '123-45.6789', '123.45 6789', '123 45\u20136789', 'x 123.45.6789 on file', 'no. 12-3456789 here', 'ref 123 456 789.', '$2,350.00 2019', 'card 4111 1111 1111 1111 on file'];
const KEPT = ['212 555 0100', '$2,350.00 in 2019', '10022 1234', 12345678901, 2125550100, 0.0725,
  '212.555.0100', '212-555-0100', '(212) 555-0100', '2125550100', '212.555.0100 / 917.555.0199', '$1,250,000', '1250000', '1,250,000.00',
  '9/14/2012', '2012-09-14', '10301203587', '49AB1234567', 'New York, NY 10022-1234', '100 Example Street', '2% of the price', '350', '0.4512',
  'Upon Board Approval', 'pat@example.com', '12345678', '1234567890'];
check('guard: each private number shape is refused', REFUSED.map(v => G.private(v)), REFUSED.map(() => true));
check('guard: ordinary values are kept (phones, prices, dates, license numbers, zip+4, shares)', KEPT.map(v => G.private(v)), KEPT.map(() => false));
check('guard: the words are refused wherever they sit', ['SSN on file', 'Social Security to follow', 'Tax ID 12-3456', 'routing 0210', 'Account # 4455', 'acct 99', 'EIN pending',
  'SSN', 'Passport', 'DOB', 'EIN', 'Tax ID', 'Social Security', 'driver\u2019s license 12345', 'Drivers Licence',
  'Bank account 1234567890 Chase', 'passport on file', 'DOB 1/2/1960', 'date of birth to follow', "driver's license attached", 'IBAN to follow',
  'her soc sec is on file', 'Soc. Sec to follow', 'taxpayer ID pending', 'ABA # 0210', 'see account no 44', 'the account number follows', 'call re: ssn', 'buyer gave TAXID'].map(v => G.private(v)), Array(29).fill(true));
check('guard: a number cell is read to ten significant digits, so a computed fraction is not taken for a long number', [G.clean(0.05000000000000001), G.clean(0.1 + 0.2), G.clean(1250000), G.clean(123456789012), G.private(0.05000000000000001)], ['0.05', '0.3', '1250000', '', false]);
check('guard: words that only look alike are kept', ['Accountant: Pat Example', 'Seinfeld', 'Taxes included', 'Protein', 'On account of the board', 'Dobson & Co', 'Swift Realty', 'wire at closing'].map(v => G.private(v)), Array(8).fill(false));
check('guard: a number blacked out in the file is left out, as the number was: alone, two on a line, and beside a name', ['█████████', '███ / ███', 'Pat ███'].map(v => G.clean(v)), ['', '', '']);
check('guard: an eleven-digit number cell keeps every digit', G.clean(12345678901), '12345678901');
check('guard: clean trims, squeezes spaces and empties a refused value', [G.clean('  Pat   Example '), G.clean('123-45-6789'), G.clean(''), G.clean(null), G.clean(350)], ['Pat Example', '', '', '', '350']);
check('guard: a label is a short cell ending in a colon, lower-cased, curly apostrophes straightened',
  [G.label('Sale Price:'), G.label("SELLER’S BROKER:"), G.label('Send Just Listed Card::'), G.label('Sale Price'), G.label(12), G.label('x'.repeat(50) + ':')],
  ['sale price', "seller's broker", 'send just listed card', null, null, null]);
check('guard: nothing about a Social Security number, a license, the comments, the super or other contacts is on the kept lists',
  ['social security #', 'ssn', 'agent license #', 'firm license #', 'comments', 'notes', 'other contact', 'super', "super's #", 'bldg phone', 'tax id']
    .filter(l => G.BLOCKS[l] || G.TERMS[l] || G.SUBS[l] || G.CONTACTS[l]), []);
check('guard: the kept term keys', G.TERM_KEYS, ['propertyName', 'shares', 'commonInterest', 'salePrice', 'askingPrice', 'maintenance', 'commonCharges', 'taxes', 'assessment',
  'flipTax', 'flipTaxPaidBy', 'commission', 'financingAmount', 'financingContingency', 'financing', 'proposedClosing', 'inclusions', 'exclusions', 'mansionTax',
  'capitalContribution', 'listingNumber', 'exclusiveDate', 'referral', 'type', 'rooms', 'bedrooms', 'baths', 'acceptedOffer', 'transactionSheetOut', 'dueDiligenceOut',
  'contractsOut', 'signedContract', 'rfcDone', 'boardPackageSent', 'boardPackageSubmitted', 'interviewDate', 'boardApproved', 'closingDate']);
check('guard: the roles', G.ROLES, ['seller', 'purchaser', 'seller_attorney', 'purchaser_attorney', 'seller_agent', 'buyer_agent', 'manager', 'manager_assistant', 'closing_agent']);
check('guard: guard.js and parse.js never name a table', ['guard.js', 'parse.js'].map(f => /deal_records|deal_parties|may_read_deals/.test(require('fs').readFileSync(require('path').join(__dirname, '..', 'helper', 'deals', f), 'utf8'))), [false, false]);

/* ---------- numbers and dates ---------- */
check('number: a plain number, with or without $ and commas; anything wordy is null', [number(1250000), number('$1,250,000'), number('1,250,000.00'), number('$ 950,000'), number('$1.2M'), number('950,000 all cash'), number(''), number(null)],
  [1250000, 1250000, 1250000, 950000, null, null, null, null]);
check('day: US and ISO dates; a two-digit year; an impossible or wordy date is null', [day('9/14/2012'), day('09/04/12'), day('2012-09-14'), day('2/30/2012'), day('Upon Board Approval'), day('1-Sep-12'), day('')],
  ['2012-09-14', '2012-09-04', '2012-09-14', null, null, null, null]);

/* ---------- a newer co-op sheet, the team on the list side ---------- */
const coop = [
  ['ADDRESS:', '100 Example Street', 'Apt.:', '4A'],
  [],
  ['Seller(s):', 'Pat Example & Sam Example'],
  ['Address:', '100 Example Street, Apt. 4A'],
  ['', 'New York, NY 10001'],
  [],
  ["Seller's Attorney:", 'Alex Sample, Esq.', 'Office:', '212.555.0101'],
  ['Firm:', 'Sample & Sample LLP', 'Fax:', '212.555.0102'],
  ['Address:', '1 Made Up Plaza', 'Cell:', ''],
  ['', 'New York, NY 10002', 'email:', 'alex@example.com'],
  [],
  ['Purchaser(s):', 'Jo Buyer'],
  ['Address:', '5 Other Road'],
  ['Social Security #:', '123-45-6789'],
  [],
  ["Purchaser's Attorney:", 'Lee Counsel', 'Office:', '212.555.0103'],
  ['Firm:', 'Counsel PC', 'email:', 'lee@example.com'],
  ['Other Contact:', 'Robin Helper', 'Cell:', '917.555.0104'],
  [],
  ['Property Name:', 'Example Owners Corp.'],
  ['Shares:', 350],
  ['Sales Price:', 1000000],
  ['Maintenance:', '$2,000 per month'],
  ['Assessment:', 'None'],
  ['Flip Tax:', '2% of price'],
  ['- Paid by:', 'Seller'],
  ['Commission:', '5%'],
  ['Financing Amount:', '$500,000'],
  ['Financing Contingency:', 'N/A'],
  ['Proposed Closing Date:', 'Upon Board Approval'],
  ['Inclusions:', 'Standard'],
  ['Exclusions:', 'Standard'],
  [],
  ["Seller's Agents:", 'Jamie Lister / Jordan Lister', 'JG Cell:', '212.555.0105'],
  ['Brokerage Firm:', 'Made Up Realty', 'JC Cell:', '212.555.0106'],
  ['Address:', '9 Broker Avenue', 'JG Email:', 'jg@example.com'],
  ['', 'New York, NY 10003', 'JC Email:', 'jc@example.com'],
  ['Agent License #:', '10301203587'],
  ['Firm License #:', '49AB1234567'],
  ['CC on Correspondence:', 'Taylor Ops', 'Email:', 'taylor@example.com'],
  ["Buyer's Agents:", 'Casey Other', 'Cell:', '917.555.0107'],
  ['Brokerage Firm:', 'Other Realty', 'Email:', 'casey@example.com'],
  [],
  ['Management Company:', 'Made Up Management', 'Phone:', '212.555.0108'],
  ['Property Manager:', 'Morgan Manager', 'PM Email:', 'morgan@example.com'],
  ['Assistant:', 'Drew Assistant', 'Asst. email:', 'drew@example.com'],
  ['Transfer Agent:', 'Riley Transfer', 'Office:', '212.555.0109'],
  ['', 'riley@example.com'],
  ['COMMENTS:', 'Buyer is paying cash, SSN on file, call after 5'],
  ['', 'second line of comments']
];
const c = parseSheet(coop);
check('co-op: address, apartment, property name, kind, side', [c.address, c.unit, c.propertyName, c.kind, c.side], ['100 Example Street', '4A', 'Example Owners Corp.', 'coop', 'list']);
check('co-op: the numbers, and no dates on a sheet without the milestone column', [c.salePrice, c.shares, c.closingDate, c.contractDate], [1000000, 350, null, null]);
check('co-op: the terms, as the sheet words them', c.terms, { propertyName: 'Example Owners Corp.', shares: '350', salePrice: '1000000', maintenance: '$2,000 per month', assessment: 'None',
  flipTax: '2% of price', flipTaxPaidBy: 'Seller', commission: '5%', financingAmount: '$500,000', financingContingency: 'N/A', proposedClosing: 'Upon Board Approval',
  inclusions: 'Standard', exclusions: 'Standard' });
{
  const bare = parseSheet([['ADDRESS:', '100 Example Street', 'Apt.:', '4A'], ['Seller(s):', 'Pat Example'], ["Seller's Agents:", '', 'JC Cell:', '212.555.0106'], ['', '', 'JG Cell:', '212.555.0105'], ["Buyer's Agents:", 'Casey Other']]);
  check('side: our agents\' block holding nothing but their initials lines still tells the side, and is not kept as a person', [bare.side, bare.parties.map(p => p.role)], ['list', ['seller', 'buyer_agent']]);
}
{
  // rows that belong to something not kept: nothing on them, and nothing under them, is filed with the block above
  const hostile = parseSheet([
    ['ADDRESS:', '100 Example Street', 'Apt.:', '4A'],
    ['Seller(s):', 'Pat Example', 'Other Contact:', 'Robin Helper', 'Cell:', '917.555.0199'],
    ['Address:', '2 Main Street'],
    ['Tax ID', '12-3456789'],
    ['DOB', '01/02/1960'],
    ['', 'New York, NY 10001'],
    ['Occupation', 'Surgeon'],
    ['Purchaser(s):', 'Jo Buyer'],
    ['Co-Purchaser:', 'Lee Example', 'Cell:', '917.555.0101', 'Email:', 'lee@example.com'],
    ['Passport', 'pat@example.com'],
    ["Buyer's Agents:", 'Casey Other', 'Cell:', '917.555.0107']
  ]);
  const seller = hostile.parties.find(p => p.role === 'seller'), buyer = hostile.parties.find(p => p.role === 'purchaser');
  check('hostile: an "Other Contact" beside a block gives the block none of its numbers', [seller.cell, seller.name], ['', 'Pat Example']);
  check('hostile: a row with loose text in the label column ends the address and is never read into it', seller.address, '2 Main Street');
  check('hostile: a label that is not kept gives the block above none of its contact lines, and loose text is no bare email', [buyer.cell, buyer.email, buyer.name], ['', '', 'Jo Buyer']);
  check('hostile: nothing of the unkept rows is anywhere in what is kept', /12-3456789|1960|Surgeon|Robin|Lee Example|0199|0101|lee@|pat@/.test(JSON.stringify([hostile.parties, hostile.terms, hostile.address])), false);
  const long = parseSheet([['ADDRESS:', '1 Example Street'], ['Seller(s):', 'Pat Example'], ['Address:', '5 Elm Street'], ['', 'Apt 3'], ['', 'Springfield, NY 10001'], ['', 'a third loose line'], ['', 'a fourth'],
    ['Purchaser(s):', 'Jo Buyer'], ['License:', 'x', 'Cell:', '917.555.0111'], ['', '', 'Cell:', '917.555.0112'], ['Address:', '9 Oak Road', 'Cell:', '917.555.0113']]);
  check('hostile: an address runs on for two rows and no further', long.parties[0].address, '5 Elm Street, Apt 3, Springfield, NY 10001');
  check('an unkept label closes its own row only: the block\'s contact line on the next row is still its own', [long.parties[1].cell, long.parties[1].address], ['917.555.0112', '9 Oak Road']);
  const odd = parseSheet([['ADDRESS:', '1 Example Street'], ['Seller(s):', 'Pat Example', 'SSN Cell:', '12345678', 'Tax Phone:', '5550100'], ['Constructor:', 'x'], ['__proto__:', 'y'], ['toString:', 'z'],
    ['Purchaser(s):', 'Jo Buyer', 'Other Contact:', 'Sam Other'], ['', '', 'Cell:', '917.555.0114'], ['', 'sam@example.com'], ['License #:', 'x'], ['', '', 'Cell:', '917.555.0118'], ['Firm:', 'Buyer LLC', 'Cell:', '917.555.0115'],
    ['Seller\'s Attorney:', 'Lee Lawyer'], ['Address:', '5 Elm Street'], [], ['', 'a stray line']]);
  check('hostile: a line named for a private number is nobody\'s initials line', [odd.parties[0].cell, odd.parties[0].phone], ['', '']);
  check('hostile: a label that is a built-in word opens nothing', odd.parties.map(p => p.role), ['seller', 'purchaser', 'seller_attorney']);
  check('hostile: after an Other Contact beside a block, the contact lines under it are not the block\'s; an email under the block\'s own name is', [odd.parties[1].cell, odd.parties[1].email, odd.parties[1].firm], ['917.555.0115', 'sam@example.com', 'Buyer LLC']);
  check('hostile: an empty row ends an address', odd.parties[2].address, '5 Elm Street');
  const box = parseSheet([['ADDRESS:', '1 Example Street'], ['Seller(s):', 'Pat Example', 'Notes:', 'call after six', 'Cell:', '917.555.0116'], ['', 'pat@example.com'], ['', '', 'Cell:', '917.555.0117']]);
  check('a notes box beside a block: its own row is not read, and the block goes on below it', [box.parties[0].email, box.parties[0].cell], ['pat@example.com', '917.555.0117']);
  check('hostile: the block after them is still read', hostile.parties.find(p => p.role === 'buyer_agent').cell, '917.555.0107');
}
const by = (p, role) => p.parties.filter(x => x.role === role);
check('co-op: the people, in the sheet\'s order', c.parties.map(p => p.role + ' ' + p.position),
  ['seller 1', 'seller_attorney 1', 'purchaser 1', 'purchaser_attorney 1', 'seller_agent 1', 'buyer_agent 1', 'manager 1', 'manager 2', 'manager_assistant 1', 'closing_agent 1']);
check('co-op: the seller, with a two-row address', by(c, 'seller')[0], { role: 'seller', position: 1, name: 'Pat Example & Sam Example', firm: '', address: '100 Example Street, Apt. 4A, New York, NY 10001',
  office: '', cell: '', home: '', fax: '', phone: '', email: '', ours: false });
check('co-op: the seller\'s attorney, with firm, address and contact lines', by(c, 'seller_attorney')[0], { role: 'seller_attorney', position: 1, name: 'Alex Sample, Esq.', firm: 'Sample & Sample LLP',
  address: '1 Made Up Plaza, New York, NY 10002', office: '212.555.0101', cell: '', home: '', fax: '212.555.0102', phone: '', email: 'alex@example.com', ours: false });
check('co-op: the purchaser keeps name and address and nothing from the Social Security line', by(c, 'purchaser')[0], { role: 'purchaser', position: 1, name: 'Jo Buyer', firm: '', address: '5 Other Road',
  office: '', cell: '', home: '', fax: '', phone: '', email: '', ours: false });
check('co-op: the other contact under the purchaser\'s attorney is not kept, nor its cell', [by(c, 'purchaser_attorney')[0].name, by(c, 'purchaser_attorney')[0].cell, JSON.stringify(c).includes('Robin'), JSON.stringify(c).includes('0104')], ['Lee Counsel', '', false, false]);
check('co-op: our own agents block is marked ours and our own numbers are not copied', [by(c, 'seller_agent')[0].ours, by(c, 'seller_agent')[0].name, by(c, 'seller_agent')[0].firm, by(c, 'seller_agent')[0].cell, by(c, 'seller_agent')[0].email, by(c, 'seller_agent')[0].address],
  [true, 'Jamie Lister / Jordan Lister', 'Made Up Realty', '', '', '9 Broker Avenue, New York, NY 10003']);
check('co-op: the other side\'s agents keep their contact lines; the CC line is not kept', [by(c, 'buyer_agent')[0].ours, by(c, 'buyer_agent')[0].cell, by(c, 'buyer_agent')[0].email, by(c, 'buyer_agent')[0].firm, JSON.stringify(c).includes('Taylor')], [false, '917.555.0107', 'casey@example.com', 'Other Realty', false]);
check('co-op: the management company and the property manager, the assistant, the transfer agent with a bare email under the name',
  [by(c, 'manager').map(p => [p.name, p.phone, p.email]), by(c, 'manager_assistant').map(p => [p.name, p.email]), by(c, 'closing_agent').map(p => [p.name, p.office, p.email])],
  [[['Made Up Management', '212.555.0108', ''], ['Morgan Manager', '', 'morgan@example.com']], [['Drew Assistant', 'drew@example.com']], [['Riley Transfer', '212.555.0109', 'riley@example.com']]]);
check('co-op: no license number, comment or Social Security number is anywhere in the result', /10301203587|49AB1234567|paying cash|second line|123-45-6789|SSN/.test(JSON.stringify(c)), false);
check('co-op: the labels left out are counted, and no kept value was refused', [c.dropped.labels > 0, c.dropped.values], [true, 0]);

/* ---------- an older condo sheet: other spellings, the milestone and listing columns, the team on the buy side ---------- */
const condo = [
  ['ADDRESS:', '200 Sample Avenue', 'APT. #:', '12B', 'REFERRAL:', 'Past client', '', '#Rooms:', 5],
  ['', '', 'Home:', '', 'TYPE:', 'Condo', '', 'BR:', 2],
  ['Seller:', 'Chris Seller', '', '', 'Listing Number:', '', '', 'BA:', 2],
  ['Address:', '200 Sample Avenue', 'Office:', '', 'Exclusive/Listing Date:', '3/1/2012', '', 'Asking Price:', '$2,100,000'],
  ['', 'New York, NY 10004'],
  ['', '', '', '', 'ACCEPTED OFFER:', '6/1/2012'],
  ["Seller's Attorney:", 'Dana Lawyer', 'Office:', '212.555.0110', 'TS OUT:', '6/2/2012'],
  ['Firm:', 'Lawyer LLP', 'Fax:', '', 'DD MATS OUT:', ''],
  ['Address:', '', 'Cell:', '', 'CONTRACTS OUT:', '6/5/2012'],
  ['', '', '', '', 'SIGNED CONTRACT:', '6/20/2012'],
  ['', '', '', '', 'BP SENT:', ''],
  ['Purchaser:', 'Sky Purchaser', '', '', 'BP SUBMITTED:', '7/1/2012'],
  ['Address:', '', '', '', 'INTERVIEW DATE:', ''],
  ['', '', '', '', 'BOARD APPROVED:', '8/1/2012'],
  ['', '', '', '', 'CLOSING DATE:', '9/14/2012'],
  ["Purchaser's Attorney:", 'Quinn Esquire', 'Office:', '212.555.0111', 'NOTES:', 'call the buyer first'],
  ['Firm:', 'Esquire PLLC'],
  [],
  ['Property Name:', 'The Sample Condominium'],
  ['% of Common Interest:', 0.4512],
  ['Sale Price:', '$2,000,000 all cash'],
  ['CC/RET:', '$1,500 / $1,200'],
  ['Flip Tax:', 'n/a'],
  ['Paid By:', 'n/a'],
  ['Commission:', 0.05],
  ['Mansion Tax:', '1%'],
  [],
  ["BUYER'S BROKER:", 'Jamie Lister & Jordan Lister', 'JC Office:', '212.555.0112'],
  ['Firm:', 'Made Up Realty', 'JG Office:', '212.555.0113'],
  ["SELLER'S BROKER:", 'Avery Agent', 'Office:', '212.555.0114'],
  ['Firm:', 'Agent & Co.', 'email:', 'avery@example.com'],
  ['Property Manager:', 'Reese Manager', 'Office:', '212.555.0115'],
  ['Closing Agent:', 'Parker Closer', 'Phone:', '212.555.0116'],
  ['COMMENTS:', 'nothing to keep']
];
const d = parseSheet(condo);
check('condo: address, apartment, property name, kind, side', [d.address, d.unit, d.propertyName, d.kind, d.side], ['200 Sample Avenue', '12B', 'The Sample Condominium', 'condo', 'buy']);
check('condo: a price with words stays text; the dates are read', [d.salePrice, d.terms.salePrice, d.shares, d.closingDate, d.contractDate], [null, '$2,000,000 all cash', null, '2012-09-14', '2012-06-20']);
check('condo: the terms, the milestone dates and the listing facts (an empty one is left out)', d.terms, { referral: 'Past client', rooms: '5', type: 'Condo', bedrooms: '2', baths: '2', exclusiveDate: '3/1/2012',
  askingPrice: '$2,100,000', acceptedOffer: '6/1/2012', transactionSheetOut: '6/2/2012', contractsOut: '6/5/2012', signedContract: '6/20/2012', boardPackageSubmitted: '7/1/2012',
  boardApproved: '8/1/2012', closingDate: '9/14/2012', propertyName: 'The Sample Condominium', commonInterest: '0.4512', salePrice: '$2,000,000 all cash', commonCharges: '$1,500 / $1,200',
  flipTax: 'n/a', flipTaxPaidBy: 'n/a', commission: '0.05', mansionTax: '1%' });
check('condo: the people', d.parties.map(p => [p.role, p.name, p.firm, p.office || p.phone, p.ours]), [['seller', 'Chris Seller', '', '', false], ['seller_attorney', 'Dana Lawyer', 'Lawyer LLP', '212.555.0110', false],
  ['purchaser', 'Sky Purchaser', '', '', false], ['purchaser_attorney', 'Quinn Esquire', 'Esquire PLLC', '212.555.0111', false], ['buyer_agent', 'Jamie Lister & Jordan Lister', 'Made Up Realty', '', true],
  ['seller_agent', 'Avery Agent', 'Agent & Co.', '212.555.0114', false], ['manager', 'Reese Manager', '', '212.555.0115', false], ['closing_agent', 'Parker Closer', '', '212.555.0116', false]]);
check('condo: the notes and comments are not kept', /call the buyer|nothing to keep/.test(JSON.stringify(d)), false);

/* ---------- both sides, neither side, a shifted label column ---------- */
const both = parseSheet([['ADDRESS:', '300 Third Street', 'APT. #:', '2'], ["Seller's Agents:", 'Jamie Lister', 'JC Cell:', '212.555.0117'], ["Buyer's Agents:", 'Jordan Lister', 'JG Cell:', '212.555.0118']]);
const neither = parseSheet([['ADDRESS:', '300 Third Street', 'APT. #:', '2'], ["Seller's Agents:", 'Avery Agent', 'Cell:', '212.555.0119'], ["Buyer's Agents:", 'Casey Other', 'Cell:', '212.555.0120'],
  ['Property Manager:', 'Reese Manager', 'JC Office:', '212.555.0121']]);
check('side: both agents blocks ours is both; none is unknown, even with our initials under another block', [both.side, neither.side, neither.parties.map(p => p.ours)], ['both', null, [false, false, true]]);
const shifted = parseSheet(coop.map(r => ['', ''].concat(r)));
check('a sheet whose label column is not the first reads the same', [shifted.address, shifted.unit, shifted.side, shifted.parties.length, shifted.terms], [c.address, c.unit, c.side, c.parties.length, c.terms]);

/* ---------- a private number hidden in a kept field is dropped and counted ---------- */
const hid = parseSheet([['ADDRESS:', '400 Fourth Street', 'APT. #:', '9'], ['Purchaser:', 'Jo Buyer 123-45-6789'], ['Address:', '5 Other Road'], ['Sale Price:', '$900,000, wire from account # 5544'],
  ['Commission:', '5%'], ["Purchaser's Attorney:", 'Lee Counsel', 'Cell:', '123456789']]);
check('a kept field holding a private number is emptied, counted, and the rest of the sheet is kept',
  [hid.dropped.values, hid.parties.map(p => [p.role, p.name, p.address, p.cell]), hid.terms, /6789|5544|123456789/.test(JSON.stringify(hid))],
  [3, [['purchaser', '', '5 Other Road', ''], ['purchaser_attorney', 'Lee Counsel', '', '']], { commission: '5%' }, false]);

/* ---------- not a deal sheet ---------- */
check('an empty tab, a tab with nothing kept and a list that is not a sheet are null', [parseSheet([]), parseSheet(null), parseSheet([['Notes'], ['call the office']]), parseSheet([['Name', 'Phone'], ['Pat Example', '212.555.0122']])], [null, null, null, null]);
check('a sheet with an address and nobody on it is still a record', parseSheet([['ADDRESS:', '500 Fifth Street']]).address, '500 Fifth Street');
check('ragged and odd rows never throw', [parseSheet([null, undefined, 'x', ['ADDRESS:', '600 Sixth Street'], [null, null, null]]).address], ['600 Sixth Street']);

if (failures.length) {
  console.log(pass + ' passed, ' + failures.length + ' failed\n');
  failures.forEach(f => console.log('  FAIL ' + f));
  process.exit(1);
}
console.log(pass + ' passed');
