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
  'Sellers Net', 'Net Proceeds', 'Bank Stmt', 'Comm split', 'Referral fee', 'Agmt', 'Listing Agt', 'Counteroffer', 'EMD check', 'Earnest money', 'W-2', '1099', 'Prequal', 'Open house signins', 'Attendees', 'Seller Report', 'Offer - Smith', 'Signed Contract', 'Lease 3C'];
const FINE = ['69 W9 12E', '69 W9th', '20 W90th 3A', '69 W2 3B', 'Bank Street 01', 'Red Bank Floorplan', 'Draw Room', 'Tax Map', 'Statement Fireplace', 'Contact sheet', 'Dock view', 'Ideal kitchen', 'Wired shelving', 'Checkered floor', '01'];
['Photos', 'Photos/5 Finals', 'Brochure', 'Marketing/Brochure', '2026 Sale/Photos'].forEach(d => {
  check(d + ': no private name shows', PRIVATE.filter(n => R.showable(d + '/' + n + '.pdf') || R.showable(d + '/' + n + '.jpg')), []);
  check(d + ': every ordinary one does', FINE.filter(n => !R.showable(d + '/' + n + '.jpg')), []);
});
check('a private folder holds what is in it', ['Buyer Docs', 'Client Documents', 'Comps', 'Confidential', 'Internal', 'For Seller', 'Archive', '_Archive', 'Old', 'Raw', '1 Raw', 'Raw Files', 'RAW Photos'].filter(n => R.showable('Photos/' + n + '/01.jpg')), []);
check('by type: pictures, films, PDFs and design files only', ['a.jpg', 'a.HEIC', 'a.mp4', 'a.pdf', 'a.ai', 'a.xlsx', 'a.csv', 'a.txt', 'a.docx', 'a.zip', 'a.gdoc', 'a.CR3', 'a'].filter(n => R.showable('Photos/' + n)), ['a.jpg', 'a.HEIC', 'a.mp4', 'a.pdf', 'a.ai']);
check('each piece folder, by the names it goes by', ['Photos', 'photo', 'Pictures', 'Floorplan', 'Floor Plans', 'Showsheet', 'Show Sheet', 'Brochures', 'Postcard', 'Signage', 'Signs', 'Video', 'Film'].filter(n => !R.showable(n + '/a.jpg') && R.allowedInJob(n)), []);
check('Open House, Pitch, Copy, loose files and paperwork folders: never', ['Open House/a.pdf', 'Pitch/a.pdf', 'Copy/a.pdf', 'a.jpg', 'Marketing/a.jpg', '2026 Sale/a.jpg', 'Docs/a.jpg', 'Contracts/a.jpg', 'Finishes/a.jpg', '', null, '../Photos/a.jpg', 'Photos/.a.jpg'].filter(p => R.showable(p)), []);

check('a picture only from Google\'s own host', ['https://lh3.googleusercontent.com/x=s220', 'http://lh3.googleusercontent.com/x', 'https://lh3.googleusercontent.com.evil.test/x', 'https://evil.test/https://lh3.googleusercontent.com/', null].map(R.thumbOk), [true, false, false, false, false]);
const T = 'https://lh3.googleusercontent.com/x=s220', f = (name, thumb) => ({ name, kind: 'file', size: 1, thumb }), d = (name, children) => ({ name, kind: 'directory', children });
const tree = R.jobTree(d('4A', [f('loose.jpg', T), d('Photos', [f('01.jpg', T), f('02.jpg', 'https://evil.test/a'), f('Invoice.jpg', T), d('1 Raw', [f('9.jpg', T)])]), d('Pitch', [f('deck.pdf', T)])]));
const thumbs = []; (function go(n, p) { (n.children || []).forEach(c => { if (c.thumb) thumbs.push(p + c.name); go(c, p + c.name + '/'); }); })(tree, '');
check('the tree keeps a picture only for a file that may show', thumbs, ['Photos/01.jpg']);
check('and running it twice gives the same tree', R.jobTree(tree), tree);

console.log(pass + ' passed' + (bad.length ? ', ' + bad.length + ' failed' : ''));
bad.forEach(b => console.log('  FAIL ' + b));
process.exit(bad.length ? 1 : 0);
