/* ============================================================
   DEAL SHEET GUARD: the only code that decides what of a deal sheet is kept (D153).

   A deal sheet (one tab of the team's deal files) is a form of labels and values. Only the
   labels listed here are kept; every other label is dropped and counted, never stored. The
   comments and notes boxes, the "Other Contact" lines, the marketing checklist, the building
   questionnaire and anything about a person's Social Security number, tax ID or bank account
   are not on the list.

     label(cell)          → the label a cell holds ('sale price'), or null when it is not a label
     BLOCKS[label]        → the role of the people block a label opens ('seller', 'purchaser_attorney', …)
     DROPPED_BLOCKS       → labels that open a block that is not kept
     SUBS[label]          → a line inside a block ('firm', 'address', 'email')
     CONTACTS[label]      → a contact line beside a block ('office', 'cell', 'fax', 'home', 'phone', 'email')
     TERMS[label]         → the key a term or date is kept under ('salePrice', 'closingDate', …)
     TERM_KEYS            → every key `terms` may hold (the migration's comment lists the same)
     ROLES                → every role a people row may have (the migration's check lists the same)
     clean(value)         → the trimmed text, or '' when the value must not be kept
     private(value)       → true when a value holds a number shaped like a Social Security number
                            (3-2-4 digits, 3-3-3, or 9 digits standing alone), a tax ID (2-7 digits), a
                            card number (four groups of digits) or a run of 12 or more digits, or one
                            of the words that go with them (SSN, tax ID, account number, passport, …)

   The same number shapes are refused by check constraints on the tables (the deal records migration), so a
   value that slipped past this file would still not be stored. Known limit: a number cell loses a leading
   zero before it gets here, so a nine-digit number typed as a number and starting with 0 arrives as eight.
   ============================================================ */
'use strict';

// a number cell comes from Google as a raw double. A whole number is written out digit for digit (never as 1e+21, which
// would hide a long run); a fraction is read to ten significant digits, so a computed 0.05000000000000001 reads as 0.05
const digits = n => (Number.isInteger(n) ? (Math.abs(n) < 1e21 ? String(n) : BigInt(n).toString()) : String(+n.toPrecision(10)));
const text = v => (v === null || v === undefined ? '' : typeof v === 'number' && isFinite(v) ? digits(v) : String(v)).replace(/\s+/g, ' ').trim();

/* a label is a short text cell that ends in a colon: "Sale Price:", "SELLER'S BROKER:", "Send Just Listed Card::" */
function label(cell) {
  if (typeof cell !== 'string') return null;
  const t = text(cell);
  if (!/:$/.test(t) || t.length > 45) return null;
  return t.replace(/[:\s]+$/, '').replace(/[‘’]/g, "'").toLowerCase();
}

const many = (role, list) => Object.fromEntries(list.map(l => [l, role]));

const BLOCKS = Object.assign({},
  many('seller', ['seller', 'seller(s)', 'sellers']),
  many('purchaser', ['purchaser', 'purchaser(s)', 'purchasers']),
  many('seller_attorney', ["seller's attorney", "sellers' attorney", "seller's attorney(s)"]),
  many('purchaser_attorney', ["purchaser's attorney", "purchasers' attorney", "purchaser's attorney(s)", "buyer's attorney"]),
  many('seller_agent', ["seller's agents", "seller's agent", "seller's agent(s)", "seller's broker", "seller's brokers"]),
  many('buyer_agent', ["buyer's agents", "buyer's agent", "buyer's agent(s)", "buyer's broker", "buyer's brokers"]),
  many('manager', ['property manager', 'management company', 'managing agent']),
  many('manager_assistant', ['assistant', 'assistant pm', 'assistant property manager', 'asst']),
  many('closing_agent', ['closing agent', 'transfer agent', 'closing agt']));

/* blocks that are read past, with every line under them, until the next kept block or term */
const DROPPED_BLOCKS = ['other contact', 'contact', 'management contact', 'comments', 'notes', 'misc comments', 'misc. comments',
  'cc on correspondence', 'co-executors', 'questions', 'occupants of unit', 'social security #', 'ssn', 'name'];

const SUBS = { firm: 'firm', 'brokerage firm': 'firm', address: 'address', email: 'email' };

const CONTACTS = { office: 'office', fax: 'fax', cell: 'cell', home: 'home', phone: 'phone', email: 'email', direct: 'office',
  main: 'phone', 'main office': 'phone', 'main #': 'phone', 'e-fax': 'fax',
  'asst. email': 'email', 'asst. office': 'office', 'asst. phone': 'phone' };

const TERMS = Object.assign({},
  many('propertyName', ['property name']),
  many('shares', ['# of shares', 'shares']),
  many('commonInterest', ['% ci', '%ci', '% of common interest', '% common interest', '% of common element', '% of common elements']),
  many('salePrice', ['sale price', 'sales price', 'purchase price']),
  many('askingPrice', ['asking price']),
  many('maintenance', ['maintenance', 'maintenance/mo.', 'maintenance/cc/ret', 'maintenance/cc']),
  many('commonCharges', ['cc', 'common charges', 'cc/ret', 'cc / ret', 'cc/re tax']),
  many('taxes', ['ret', 're tax', 'real estate tax']),
  many('assessment', ['assessment', 'assessments', 'assesment', 'assessement', 'current assessment(s)']),
  many('flipTax', ['flip tax']),
  many('flipTaxPaidBy', ['- paid by', 'paid by']),
  many('commission', ['commission', 'commission payable']),
  many('financingAmount', ['financing amount', 'amount to be financed']),
  many('financingContingency', ['financing contingency']),
  many('financing', ['financing']),
  many('proposedClosing', ['proposed closing date']),
  many('inclusions', ['inclusions']),
  many('exclusions', ['exclusions']),
  many('mansionTax', ['mansion tax']),
  many('capitalContribution', ['capital contribution']),
  many('listingNumber', ['listing number']),
  many('exclusiveDate', ['exclusive/listing date']),
  many('referral', ['referral']),
  many('type', ['type']),
  many('rooms', ['#rooms']),
  many('bedrooms', ['br']),
  many('baths', ['ba']),
  many('acceptedOffer', ['accepted offer']),
  many('transactionSheetOut', ['ts out']),
  many('dueDiligenceOut', ['dd mats out']),
  many('contractsOut', ['contracts out']),
  many('signedContract', ['signed contract']),
  many('rfcDone', ['rfc done', 'rfc done (jc)']),
  many('boardPackageSent', ['bp sent']),
  many('boardPackageSubmitted', ['bp submitted']),
  many('interviewDate', ['interview date']),
  many('boardApproved', ['board approved']),
  many('closingDate', ['closing date']));

const TERM_KEYS = [...new Set(Object.values(TERMS))];
const ROLES = [...new Set(Object.values(BLOCKS))];

/* The shapes that are never kept. The migration's deal_text_ok() holds the same six, in Postgres's spelling, and
   scripts/test-migrations.js runs one list of samples through both. */
const SHAPES = [
  /(^|\D)\d{3}[-. \u2013\u2014]\d{2}[-. \u2013\u2014]\d{4}(\D|$)/,   // 123-45-6789, 123 45 6789, 123.45.6789, a long dash, or any mix of them
  /(^|\D)\d{3}([-. \u2013\u2014])\d{3}\2\d{3}(\D|$)/,           // 123 456 789, 123-456-789
  /(^|\D)\d{2}-\d{7}(\D|$)/,                                   // 12-3456789, a tax ID
  /(^|\D)\d{9}(\D|$)/,                                         // 123456789 standing alone
  /(^|\D)\d{4}[- ]\d{4}[- ]\d{4}[- ]\d{3,4}(\D|$)/,            // a card number in groups
  /\d{12,}/                                                    // any run of 12 or more digits
];
const WORDS = /\b(ssn\b|social security|soc\.? ?sec\b|tax ?id\b|taxpayer id|ein\b|routing\b|aba ?#|iban\b|acct\b|account ?(#|no\b|number|\d)|passport|dob\b|date of birth|driver['\u2019]?s? ?licen[cs]e)/i;

/* a number someone has already blacked out in the file (███, Matt 2026-12-22): left out as the number itself was, so masking changes no record */
const MASKED = /\u2588/;
function isPrivate(v) {
  const t = text(v);
  return !!t && (SHAPES.some(re => re.test(t)) || WORDS.test(t) || MASKED.test(t));
}
function clean(v) {
  const t = text(v);
  return !t || isPrivate(t) ? '' : t;
}

module.exports = { text, label, BLOCKS, DROPPED_BLOCKS, SUBS, CONTACTS, TERMS, TERM_KEYS, ROLES, SHAPES, WORDS, private: isPrivate, clean };
