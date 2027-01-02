/* A listing's own address never counts as a private or a paperwork word, and a private file is never shown or taken as a piece:
   GVC_DRIVE_RULES.of (drive-rules.js), the folder's health, the nightly scan, and the app's own folder reader.
   Made-up names only. Run: node scripts/test-own-address.js */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const R = require('../assets/js/drive-rules.js'), H = require('../assets/js/folder-health.js'), M = require('../assets/js/file-marks.js'), S = require('../helper/scan.js'), D = require('../assets/js/details-doc.js');
let n = 0, bad = 0;
const check = (name, got, want) => { n++; if (JSON.stringify(got) !== JSON.stringify(want)) { bad++; console.log('FAIL ' + name + '\n    expected ' + JSON.stringify(want) + '\n    got      ' + JSON.stringify(got)); } };
const row = (address, city, unit) => ({ label: address + (unit ? ' - ' + unit : ''), core: { address, city, unit: unit || null }, drive_folder: 'GVC - New Jersey/1. Residential Sales/1. Resale/' + city + '/' + address });

/* ---------- streets and towns that hold a listed word ---------- */
[['12 Lease St', 'Rumson'], ['12 Closing Ct', 'Rumson'], ['12 Contract Dr', 'Rumson'], ['12 Alta Rd', 'Rumson'], ['12 Trust Ln', 'Rumson'], ['12 Survey Way', 'Rumson'], ['12 Board Minutes Ln', 'Rumson'], ['12 Board St', 'Rumson'], ['12 Bill St', 'Rumson'], ['510 Deal Lake Dr', 'Asbury Park'], ['12 Deal Rd', 'Deal'], ['9 Ocean Ave', 'Deal']].forEach(([a, town]) => {
  const r = R.of(row(a, town)), f = ['Showsheet/' + a + ' Showsheet.pdf', 'Floorplan/' + a + '.pdf', 'Brochure/' + a + ' - front.jpg', 'Postcard/' + a + ', ' + town + ' NJ 07000.pdf'];
  check(a + ', ' + town + ': its own files show', f.filter(x => !r.showable(x)), []);
  check(a + ': and its papers don\'t', ['Lease.pdf', 'Signed lease ' + a + '.pdf', a + ' deal sheet.pdf', a + ' offer.pdf', a + ' net sheet.pdf', a + ' board package.pdf', a + ' Fully Executed.pdf', a + ' Bank Info.pdf', a + ' - Jane Doe.pdf', town + ' deal.pdf'].filter(x => r.showable('Showsheet/' + x)), []);
});
check('another home\'s street is no excuse', [R.of(row('12 Elm St', 'Rumson')).allowedInJob('Showsheet/12 Lease St.pdf'), R.allowedInJob('Showsheet/12 Lease St.pdf')], [false, false]);
check('a street of one listed word needs its type: "12 Lease" may be the lease', ['12 Lease.pdf', '12 Lease St.pdf', '12 Lease Street v2.pdf'].map(x => R.of(row('12 Lease St', 'Rumson')).showable('Showsheet/' + x)), [false, true, true]);
check('an address with no street type is not taken out', R.of(row('12 Exclusive', 'Rumson')).allowedInJob('Showsheet/12 Exclusive.pdf'), false);
check('the folder\'s own name is enough, whatever the record says', [R.of('GVC - New Jersey/x/Rumson/12 Lease St').showable('Showsheet/12 Lease St.pdf'), R.of({ core: {}, drive_folder: 'GVC - New Jersey/x/Rumson/12 Lease St' }).showable('Showsheet/12 Lease St.pdf')], [true, true]);
check('nothing known about the home: as strict as ever', [R.of(null).allowedInJob('Showsheet/12 Lease St.pdf'), R.of({}).allowedInJob('Showsheet/12 Lease St.pdf')], [false, false]);

/* ---------- the address in front hides nothing ---------- */
const elm = R.of(row('12 Example Ln', 'Rumson'));
check('an address and something else is only counted', ['12 Example Ln Fully Executed.pdf', '12 Example Ln Bank Info.pdf', '12 Example Ln Bank Info.jpg', '12 Example Ln - Smith.pdf', '77 W 55 Bank Info.pdf', '99 Other St Fully Executed.pdf'].filter(x => elm.showable('Showsheet/' + x)), []);
check('an address as people write them', ['12 Example Ln.pdf', '12 Example Lane v2.pdf', '77W55 4C.pdf', '555 West 59th Street - Penthouse C.pdf', '106 Central Park S - Residence 8A.pdf', '148 E 24th ST-15C - GVC BRANDING.pdf', '99 Other St 2B.pdf'].filter(x => !elm.showable('Showsheet/' + x)), []);
check('a folder called Paperwork, anywhere', [R.allowedInJob('Showsheet/Paperwork/a.pdf'), R.isPaperworkFolder('Paperwork'), R.folderShown('Showsheet/Paper work')], [false, true, false]);

/* ---------- where a listing stands is not its contract ---------- */
check('stage words on a picture or beside a piece\'s word', ['Postcard/In Contract Postcard.pdf', 'Postcard/Under Contract.jpg', 'Signage/For Lease Sign.pdf', 'Postcard/Just Leased.pdf', 'Postcard/Coming Soon.pdf', 'Postcard/Just Reduced Postcard.pdf', 'Brochure/Listing Sheet.pdf', 'Postcard/Mailer.pdf'].filter(x => !R.showable(x)), []);
check('and the paper itself never', ['Under Contract.pdf', 'In Contract signed.jpg', 'Contract.jpg', 'For Lease.pdf', 'Lease.jpg', 'Under Contract - offer postcard.pdf', 'Contract postcard.pdf'].filter(x => R.showable('Postcard/' + x)), []);
check('ordinary rooms', ['Check in desk.jpg', 'Private balconies.jpg', 'Private terraces.jpg'].filter(x => !R.showable('Photos/' + x)), []);
check('and private things that look like them', ['Check.jpg', 'Checks in.jpg', 'Check in list.jpg', 'Bill.jpg', 'Electric bill June.jpg', 'Private.jpg', 'Private client.jpg'].filter(x => R.showable('Photos/' + x)), []);
check('a Google file by either name', ['Owner statement', 'Owner statement.gsheet', 'Statement.gslides'].map(x => M.held(x, {}, 'showsheet')), ['private', 'private', 'private']);
check('a download that hasn\'t finished', ['a.pdf.crdownload', 'a.part', 'a.pdf.download', 'a.tmp'].map(x => M.held(x, {}, 'showsheet')), ['junk', 'junk', 'junk', 'junk']);

/* ---------- what a fresh reviewer got through (2027-01-02) ---------- */
const shown = (r, names, dir) => names.filter(x => R.of(r).showable((dir || 'Showsheet') + '/' + x)), free = (r, names) => names.filter(x => !R.of(r).privateName('Showsheet/' + x)), el = row('12 Elm St', 'Rumson');
check('a contract\'s rider, and one to sign', free(el, ['12 Elm St Rider Under Contract.pdf', 'Smith Rider Under Contract.pdf', '12 Elm St sign in contract.pdf', 'sign in contract.jpg', '12 Elm St signs under contract.pdf']), []);
check('but a For Lease sign is a sign', shown(el, ['For Lease Sign Rider.pdf', 'Under Contract Signage.pdf', 'For Lease Signs v2.pdf'], 'Signage').length, 3);
check('a letter named by the address', shown(el, ['12 Elm St Letter.pdf', '12 Elm St - Letter.pdf', '12 Elm St Letter.jpg']), []);
check('a street ending on a listed word, without its type', [shown(row('12 Old Lease Rd', 'Rumson'), ['12 Old Lease.pdf', '12 Old Lease.jpg']), shown(row('12 West Deal Dr', 'Rumson'), ['12 West Deal.pdf']), shown(row('12 Old Lease Rd', 'Rumson'), ['12 Old Lease Rd.pdf']).length], [[], [], 1]);
check('a street\'s word that belongs to what follows', free(row('12 Bank St', 'Rumson'), ['12 Bank Details.jpg', '12 Bank Statement.pdf']).concat(free(row('12 Price Rd', 'Rumson'), ['12 Price list.jpg']), free(row('12 Gate Rd', 'Rumson'), ['12 Gate Codes.jpg'])), []);
check('and its own files still show', [shown(row('12 Bank St', 'Rumson'), ['12 Bank showsheet.pdf', '12 Bank.pdf']).length, shown(row('510 Deal Lake Dr', 'Asbury Park'), ['510 Deal Lake showsheet.pdf', '510 Deal Lake.pdf']).length], [2, 2]);
const P0 = require('../helper/backfill/snapshot.js'), segs = x => ['GVC - New Jersey', '1. Residential Sales', '1. Resale', 'Rumson', x];
check('a folder of papers named by an address is never read as the home', ['12 Elm St, Offers', '12 Elm St, Signed Contract', '12 Elm St, Contract of Sale', '12 Elm Street, Commission', '12 Elm St, Closing Docs', '12 Elm St - Offers', '12 Elm St Contract', '12 Lease'].filter(x => !require('../helper/piece.js').placePaperwork(segs(x))), []);
check('and a home on such a street is', ['12 Lease St', '12 Lease St, 4C', '510 Deal Lake Dr', '12 Elm St'].filter(x => require('../helper/piece.js').placePaperwork(segs(x))), []);
check('a folder\'s second part is a unit only when it looks like one', [R.homeOf('x/12 Elm St, Offers').at[0].unit, R.homeOf('x/12 Elm St/Offers').at[0].unit, R.homeOf('x/12 Elm St/Lease').at[0].unit, R.homeOf('x/12 Elm St, 4C').at[0].unit, R.homeOf('x/12 Elm St/PH 2').at[0].unit], ['', '', '', '4C', 'PH 2']);
check('a unit that is a listed word is not left out', R.of({ core: { address: '12 Elm St', unit: 'Offer' } }).allowedInJob('Showsheet/12 Elm St Offer.pdf'), false);
check('its town is read from the folder too: the page and the office computer agree', [R.of(row('12 Ocean Ave', 'Deal')), R.of('G:/GVC - New Jersey/1. Resale/Deal/12 Ocean Ave')].map(r => [r.allowedInJob('Photos/12 Ocean Ave Deal NJ 01.jpg'), r.allowedInJob('Photos/12 Ocean Ave Deal 01.jpg')]), [[true, false], [true, false]]);
check('versions and sizes after an address', ['Spec Sheet', 'Fact Sheet', 'One Pager', 'New Price', 'Reduced', 'Updated', 'New', 'Rev 2', 'for print', 'highres', 'bleed', 'Proof', 'MLS', '11x17'].filter(x => !R.of(el).showable('Showsheet/12 Elm St ' + x + '.pdf')), []);

/* ---------- what a second fresh reviewer got through ---------- */
check('papers named by the stage, in any order', free(el, ['12 Elm St Rider Under Contract.jpg', 'Smith Rider Under Contract.jpg', 'Under Contract to sign.pdf', 'Smith in contract - please sign.pdf', 'In Contract rider.jpg', 'Under Contract - Smith p1.jpg', 'Under Contract 2.jpg', 'Form for lease sign.pdf', 'sign for lease.pdf', 'For lease to sign.jpg', 'Under Contract Sign.pdf', 'Smith under contract postcard.pdf', 'In contract brochure terms.pdf']), []);
check('the address and a stage, with a piece\'s word or as a picture', shown(el, ['12 Elm St Under Contract.jpg', '12 Elm St - In Contract Postcard v2.pdf', 'In Contract Instagram Story 1080x1920.png', '12 Elm St For Lease Sign.pdf', 'Just In Contract Postcard - Front.pdf'], 'Postcard').length, 5);
[['200 East 79th', '4C', '200 East 79th Street 4C.pdf'], ['15 Minetta', '', '15 Minetta Street.pdf'], ['12 Elm', '', '12 Elm St.pdf'], ['25 Central Park', '', '25 Central Park West 4C.pdf'], ['12 Elm Ave', '', '12 Elm Avenue South.pdf']].forEach(([a, u, x]) => check('a file that says more of the street than the record: ' + x, [shown(row(a, 'Rumson', u), [x]).length, shown(row(a, 'Rumson', u), [x.replace('.pdf', ' Bank Info.pdf'), x.replace('.pdf', ' Smith.pdf')]).length], [1, 0]));
check('a bill is a bill', ['Plumber bill master suite.jpg', 'Bill Smith suite 4C.jpg', 'Bill powder room floor plan.pdf', 'Bill for hall.jpg', 'bill 2 room.jpg'].filter(x => !R.privateName('Photos/' + x)), []);
check('papers named like a street', ['2 Offers In Place', '3 Signed Contracts Way', '2 Offers Under Way', '1 Offer Pending Ct', '2 Offer from Dr', '2024 Offers Ct', '12 Elm St Offers Dr'].filter(x => !require('../helper/piece.js').placePaperwork(segs(x)) || R.of('x/Rumson/' + x).showable('Showsheet/' + x + '.pdf')), []);
['W9', 'W2', 'BP', 'ID', '1099'].forEach(u => check('unit ' + u + ': its own showsheet is filed, the bare form isn\'t shown', [['Showsheet', 'Brochure', 'Just Listed Postcard', 'For Sale Sign'].map(w => M.held(w + ' - 12 Elm St ' + u + ' - 2026-12-31.pdf', row('12 Elm St', 'Rumson', u), 'showsheet')).filter(Boolean), shown(row('12 Elm St', 'Rumson', u), ['12 Elm St ' + u + '.pdf', u + '.pdf', 'Smith ' + u + '.jpg'])], [[], []]));

/* ---------- and a third time ---------- */
['W9', 'BP', 'ID'].forEach(u => check('unit ' + u + ': a form to sign, or its front, is still a form', shown(row('12 Elm St', 'Rumson', u), ['please sign', 'front', 'back', 'signed'].map(x => '12 Elm St ' + u + ' ' + x + '.pdf')), []));
['9 Forest of Deal Rd', '12 Bill of Rights Way', '7 Deals Ct'].forEach(a => check(a + ', a listing\'s own street: its piece is filed and shows, its papers don\'t', [M.held('Showsheet - ' + a + ' - 2026-12-31.pdf', row(a, 'Rumson'), 'showsheet'), shown(row(a, 'Rumson'), [a + ' showsheet.pdf', a + '.pdf']).length, shown(row(a, 'Rumson'), [a + ' deal sheet.pdf', a + ' offer.pdf', a + ' bill.pdf'])], [null, 2, []]));

/* ---------- a private file is never the piece, and a private folder is never named ---------- */
const f = (name, day) => ({ name, kind: 'file', modified: '2026-12-' + day + 'T12:00:00Z' }), d = (name, children) => ({ name, kind: 'directory', children }), home = row('12 Example Ln', 'Rumson');
const tree = R.of(home).jobTree(d('12 Example Ln', [d('Showsheet', [f('Showsheet.pdf', '01'), f('Seller Net Sheet - Jane Doe.pdf', '20'), f('Offer - Jane Doe.pdf', '21'), d('Smith CMA', [f('Showsheet.pdf', '22')]), d('Offers', [f('a.pdf', '23')])]),
  d('Brochure', [f('Brochure.pdf', '01'), f('CMA - Jane Doe.pdf', '20')]), d('Floorplan', [f('Plan.pdf', '01'), f('Buyer - Jane Doe.pdf', '20')])]));
const h = H.health(tree, { market: 'NJ', driveRoot: 'GVC - New Jersey', home });
check('the newest in each folder is a piece, never a private file', ['showsheet', 'brochure', 'floorplan'].map(k => h.pieces[k].map(x => x.name)), [['Showsheet.pdf'], ['Brochure.pdf'], ['Plan.pdf']]);
check('no private name in the notes', /Jane|Smith|Offer/.test(JSON.stringify(h)), false);
check('what was refused is counted on its folder', [tree.children[0].held, tree.children[0].heldDirs], [1, 1]);
check('no paperwork name is left in the tree', /Offer/.test(JSON.stringify(tree)), false);
check('cut down twice, the counts stay', R.of(home).jobTree(tree).children[0].held, 1);
check('a folder\'s name', ['Showsheet/Smith CMA', 'Brochure/Buyer - Jane Doe', 'Photos/Smith CMA/5 Finals', 'Photos/5 Finals', 'Brochure/Design', 'Floorplan/Branded'].map(x => R.folderShown(x)), [false, false, false, true, true, true]);
check('a folder named by the home\'s own street', R.of(row('12 Lease St', 'Rumson')).folderShown('Photos/12 Lease St'), true);

/* ---------- the same on the office computer, on a real disk ---------- */
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-own-address-')), put = (p, day) => { const x = path.join(tmp, p); fs.mkdirSync(path.dirname(x), { recursive: true }); fs.writeFileSync(x, 'x'); const t = new Date('2026-12-' + day + 'T12:00:00Z'); fs.utimesSync(x, t, t); };
try {
  put('12 Lease St/Showsheet/12 Lease St showsheet.pdf', '10'); put('12 Lease St/Showsheet/Seller Net Sheet.pdf', '05'); put('12 Lease St/Showsheet/12 Lease St lease.pdf', '06'); put('12 Lease St/Brochure/Net sheet.pdf', '04');
  const abs = path.join(tmp, '12 Lease St'), t = S.treeOf(abs, 4), r = S.scanFolder(abs, {});
  check('the app reads its files and only counts the paper', [t.children.filter(c => c.name === 'Showsheet')[0].children.map(c => c.name), t.children.filter(c => c.name === 'Showsheet')[0].held], [['12 Lease St showsheet.pdf', 'Seller Net Sheet.pdf'], 1]);
  check('the night\'s scan: a private file never says a piece was made', [r.found.showsheet, r.found.brochure], ['2026-12-10', undefined]);
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
check('the details doc of a home on Lease St', [D.pick([{ name: '12 Lease St details.docx', modified: 1 }], row('12 Lease St', 'Rumson')), D.pick([{ name: 'Lease details.docx', modified: 1 }], row('12 Lease St', 'Rumson'))].map(x => x && x.name), ['12 Lease St details.docx', null]);
console.log(bad ? n - bad + ' passed, ' + bad + ' FAILED' : n + ' passed');
process.exit(bad ? 1 : 0);
