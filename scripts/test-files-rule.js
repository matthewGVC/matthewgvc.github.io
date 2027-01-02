/* ============================================================
   Which files a job's page may name (assets/js/drive-rules.js showable, thumbOk, and what jobTree keeps). No browser, no Drive:
   every name here is made up.
     node scripts/test-files-rule.js
   ============================================================ */
const R = require('../assets/js/drive-rules.js');
let pass = 0; const bad = [];
function check(name, got, want) { JSON.stringify(got) === JSON.stringify(want) ? pass++ : bad.push(name + '\n      expected ' + JSON.stringify(want) + '\n      got      ' + JSON.stringify(got)); }

// each inside Photos and Brochure, so the folder rule can't hide a hole in the word rule; all of a type that may show
const PRIVATE = ['Invoice 4471', 'Budget', 'Smith CMA', 'Net sheet - Smith', 'Wire instructions', 'Escrow deposit', 'Listing Agrmt', 'OfferLetter', 'Commissions2024', 'Pre-approval', 'Pre Approval', 'W9', 'W-9 Smith',
  'Price List', 'Rent roll', 'Client list', 'Buyers list', 'Alarm code', 'Smith POF', 'Appraisal Smith', 'Credit report', 'Mortgage', 'sign-in sheet', 'guest list', 'call notes', 'bank_statement', 'tax return', 'license', 'Comps',
  'Net-Sheet Smith', 'Net  Sheet', 'NETSHEET', 'Proof-of-Funds', 'Client-List', 'Rent-Roll', 'Price-List', 'Guest-List', 'Credit-Report', 'Bank-Statement', 'Tax-Return-2024', 'Alarm-Codes', 'Board-Package', 'Social-Security', 'Call-Notes',
  "Seller's Net", 'Seller’s Report', "Buyer's Info", "Buyer's list", 'SignedContract', 'SmithContract', 'LeaseAgreement', 'ListingAgreement', 'LISTINGAGREEMENT', 'ExclusiveAgreement', 'DealSheet', 'ClosingStatement', 'Contracts2024', 'Lease2025', 'SellersDisclosure',
  'CMA2024', 'Smith CMA2', 'POF2', '2024 W9', 'Smith 2024 W9', '1 W9', 'John W 9', 'Best and Final', 'Highest and best', 'Term Sheet', 'Client - Jane Doe', 'Buyer - John Smith', 'Seller Update', 'Showing feedback', 'Expenses', 'Estimate', 'Quote',
  '2024 Statement', 'Addendum', 'Inspection report', 'Title report', 'Listing Extension', 'Jane Doe ID', 'Mailing list', 'Contact List', 'Inv 4471', '100 Example St Best and Final', '12 Oak Ln - Smith CMA',
  'Sellers Net', 'Net Proceeds', 'Bank Stmt', 'Comm split', 'Referral fee', 'Agmt', 'Listing Agt', 'Counteroffer', 'EMD check', 'Earnest money', 'W-2', '1099', 'Prequal', 'Open house signins', 'Attendees', 'Seller Report', 'Offer - Smith', 'Signed Contract', 'Lease 3C',
  '100 Example St CMAs', '100 Example St Market Analysis', '12 Oak Ln Survey', '12 Oak Ln Deed', '100 Example St Showing Log', 'Power of Attorney', 'Offering Plan', '4C Board Minutes', 'Employment Letter', 'Insurance COI', 'WiFi password', 'Payoff', 'Price Reduction Form', 'HUD-1'];
const FINE = ['69 W9 12E', '69 W9th', '20 W90th 3A', '69 W2 3B', 'Bank Street 01', 'Red Bank Floorplan', 'Draw Room', 'Tax Map', 'Statement Fireplace', 'Contact sheet', 'Financial District view', 'Statement piece', 'Island kitchen', 'Contractor sign', 'Video still', 'Owners suite', 'Private terrace', 'Internal staircase', 'Private elevator landing', 'Private Cabana', 'Private Lanai', 'Private Screened Porch', 'Private Marina', 'Internal Courtyard', 'Hudson view', 'Email header', '100 W 2nd', 'Dock view', 'Ideal kitchen', 'Wired shelving', 'Checkered floor', '01'];
['Photos', 'Photos/5 Finals', 'Brochure', 'Marketing/Brochure', '2026 Sale/Photos'].forEach(d => {
  check(d + ': no private name shows', PRIVATE.filter(n => R.showable(d + '/' + n + '.pdf') || R.showable(d + '/' + n + '.jpg')), []);
  check(d + ': every ordinary one does', FINE.filter(n => !R.showable(d + '/' + n + '.jpg')), []);
});
check('a private folder holds what is in it', ['Buyer Docs', 'Client Documents', 'Comps', 'Confidential', 'Internal', 'For Seller', 'Archive', '_Archive', 'Old', 'Raw', '1 Raw', 'Raw Files', 'RAW Photos', 'Brochure - Old', 'Brochure Archive', 'Photos Old', 'Old_Versions', 'Archive_2024', 'Archived_Brochures', 'z_Old', '01 Archive', 'Raw_Files', 'RawFiles'].filter(n => R.showable('Photos/' + n + '/01.jpg')), []);
check('by type: pictures, films, PDFs and design files only', ['a.jpg', 'a.HEIC', 'a.mp4', 'plan.pdf', 'a.ai', 'a.xlsx', 'a.csv', 'a.txt', 'a.docx', 'a.zip', 'a.gdoc', 'a.CR3', 'a'].filter(n => R.showable('Photos/' + n)), ['a.jpg', 'a.HEIC', 'a.mp4', 'plan.pdf', 'a.ai']);
check('a PDF is named only when its name is a piece or an address', ['Floorplan v2', 'Combined FPs', '77W55', '77w55 4C Alt', '1_3_Minetta_Street_Apt_2A', '85x11Front', '1006 Pheasant Lane #204, Wall Township, NJ 07753', '2025 Broadway 4C', '241W108-5B',
  'Jane Doe', 'Scan 14', 'Current', '2024 Smith', 'Artboard 1 copy', 'IMG_0042'].filter(n => R.showable('Floorplan/' + n + '.pdf')),
  ['Floorplan v2', 'Combined FPs', '77W55', '77w55 4C Alt', '1_3_Minetta_Street_Apt_2A', '85x11Front', '1006 Pheasant Lane #204, Wall Township, NJ 07753', '2025 Broadway 4C', '241W108-5B']);
check('a plan named by its home alone shows in Floorplan, and nowhere else', [['Unit 4C', 'PH A', 'PHA', 'Residence 301', 'A1', '301', 'Penthouse', 'Lower Level', 'Lot 12'].filter(n => !R.showable('Floorplan/' + n + '.pdf')), ['Unit 4C', '301'].filter(n => R.showable('Brochure/' + n + '.pdf')), R.showable('Floorplan/Jane Doe.pdf')], [[], [], false]);
check('each piece folder, by the names it goes by', ['Photos', 'photo', 'Pictures', 'Floorplan', 'Floor Plans', 'Showsheet', 'Show Sheet', 'Brochures', 'Postcard', 'Signage', 'Signs', 'Video', 'Film'].filter(n => !R.showable(n + '/a.jpg') && R.allowedInJob(n)), []);
check('Open House, Pitch, Copy, loose files and paperwork folders: never', ['Open House/a.pdf', 'Pitch/a.pdf', 'Copy/a.pdf', 'a.jpg', 'Marketing/a.jpg', '2026 Sale/a.jpg', 'Docs/a.jpg', 'Contracts/a.jpg', 'Finishes/a.jpg', '', null, '../Photos/a.jpg', 'Photos/.a.jpg'].filter(p => R.showable(p)), []);

check('a private name is known in any photo set, a raw one too, and an ordinary one is left alone', ['Photos/1 Raw/Invoice.jpg', 'Photos/Old/Smith CMA.jpg', 'Photos/1 Raw/IMG_1.jpg', 'Photos/5 Finals/Private terrace.jpg'].map(R.privateName), [true, true, false, false]);
check('a picture only from Google\'s own host', ['https://lh3.googleusercontent.com/x=s220', 'http://lh3.googleusercontent.com/x', 'https://lh3.googleusercontent.com.evil.test/x', 'https://evil.test/https://lh3.googleusercontent.com/', null].map(R.thumbOk), [true, false, false, false, false]);
const T = 'https://lh3.googleusercontent.com/x=s220', f = (name, thumb) => ({ name, kind: 'file', size: 1, thumb }), d = (name, children) => ({ name, kind: 'directory', children });
const tree = R.jobTree(d('4A', [f('loose.jpg', T), d('Photos', [f('01.jpg', T), f('02.jpg', 'https://evil.test/a'), f('Invoice.jpg', T), d('1 Raw', [f('9.jpg', T)])]), d('Pitch', [f('deck.pdf', T)])]));
const thumbs = []; (function go(n, p) { (n.children || []).forEach(c => { if (c.thumb) thumbs.push(p + c.name); go(c, p + c.name + '/'); }); })(tree, '');
check('the tree keeps a picture only for a file that may show', thumbs, ['Photos/01.jpg']);
check('and running it twice gives the same tree', R.jobTree(tree), tree);

console.log(pass + ' passed' + (bad.length ? ', ' + bad.length + ' failed' : ''));
bad.forEach(b => console.log('  FAIL ' + b));
process.exit(bad.length ? 1 : 0);
