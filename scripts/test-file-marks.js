/* Which files a person may mark as current, and what they are called then (assets/js/file-marks.js).
   Plain Node:  node scripts/test-file-marks.js   Every name here is made up. */
'use strict';
const M = require('../assets/js/file-marks.js');
let pass = 0; const bad = [];
const check = (n, got, want) => { const g = JSON.stringify(got), w = JSON.stringify(want); if (g === w) pass++; else bad.push(n + '\n      expected ' + w + '\n      got      ' + g); };
const DEAL = { address: '510 Deal Lake Drive', unit: '4C', label: '510 Deal Lake Drive 4C' }, NY = { address: '200 E57', unit: '17A', label: '200 E57 17A' }, SOLDIER = { address: '12 Soldier Hill Rd' }, TOWN = { address: '12 Ocean Ave', city: 'Deal' };

/* ---------- what may be listed ---------- */
[['scan.pdf', NY], ['Untitled design.pdf', NY], ['Final FINAL v3.ai', NY], ['Showsheet - 200 E57 17A - 2026-12-31.pdf', NY], ['200 E57 17A.pdf', NY],
  ['510 Deal Lake Drive brochure.pdf', DEAL], ['510 Deal Lake Dr brochure.pdf', DEAL], ['510 deal lake brochure.pdf', DEAL], ['510_Deal_Lake_Drive_4C.pdf', DEAL],
  ['Showsheet - 510 Deal Lake Drive 4C - 2026-12-31.pdf', DEAL], ['Brochure - 510 Deal Lake Drive - 2026-12-31 (2).ai', DEAL], ['Private Cabana sheet.pdf', NY], ['Brochure Letter.pdf', NY], ['Showsheet v2 US Letter.pdf', NY], ['12 Ocean Ave Deal NJ showsheet.pdf', TOWN], ['12 Ocean Avenue, Deal, NJ 07723.pdf', TOWN]
].forEach(([n, h]) => check('listed: ' + n, M.held(n, h, 'showsheet'), null));
[['Deal sheet.pdf', DEAL], ['Deal Lake Drive brochure.pdf', DEAL], ['510 Deal Lake Drive contract.pdf', DEAL], ['510 Deal Lake Drive deal.pdf', DEAL], ['510 Deal Lake Drive offer 4C.pdf', DEAL],
  ['510 Deal Lake Drive brochure.pdf', NY], ['Offer Smith.pdf', NY], ['Seller copy.pdf', NY], ['Invoice 4471.pdf', NY], ['200 E57 17A signed.pdf', NY], ['2510 Deal Lake Drive.pdf', DEAL], ['12 Ocean Ave Deal sheet.pdf', TOWN], ['12 Ocean Ave Deal NJ contract.pdf', TOWN], ['Attorney v2 letter.pdf', NY], ['Brochure offer letter.pdf', NY]
].forEach(([n, h]) => check('left alone: ' + n, M.held(n, h, 'showsheet'), 'private'));
['desktop.ini', '~$sheet.docx', '.DS_Store', 'Thumbs.db'].forEach(n => check('junk: ' + n, M.held(n, NY, 'showsheet'), 'junk'));
check('no address known: the words alone decide', [M.held('brochure.pdf', null, 'brochure'), M.held('Deal.pdf', {}, 'brochure')], [null, 'private']);

/* the two postcards share a folder */
check('listed leaves the sold card', M.held('Just Sold Postcard - 200 E57 17A - 2026-11-01.pdf', NY, 'postcard-listed'), 'other');
check('sold leaves the listed card', M.held('just-listed front.png', NY, 'postcard-sold'), 'other');
check('its own card', [M.held('Just Sold back.png', NY, 'postcard-sold'), M.held('Just Listed.pdf', NY, 'postcard-listed')], [null, null]);
check('says neither, or both', [M.held('postcard.pdf', NY, 'postcard-sold'), M.held('listed and sold.pdf', NY, 'postcard-sold')], [null, null]);
check('Soldier Hill is not sold', M.held('12 Soldier Hill Rd postcard.pdf', SOLDIER, 'postcard-listed'), null);
check('only the postcards ask', M.held('Just Sold flyer.pdf', NY, 'brochure'), null);

/* ---------- the pieces: the page's list and the office app's are one ---------- */
const HP = require('../helper/pieces.js'), all = HP.PIECES || HP, of = o => Object.keys(M.PIECES).map(k => [k, o[k].prefix, o[k].make, String(o[k].folder)]);
check('the same folders and names as the office app', of(M.PIECES), of(all));

/* ---------- the new names ---------- */
const O = { prefix: 'Showsheet', label: '200 E57 17A', date: '2026-12-31' }, B = 'Showsheet - 200 E57 17A - 2026-12-31';
const names = (fs, o) => M.newNames(fs.map((n, i) => ({ id: 'i' + i, name: n })), Object.assign({}, O, o)).map(x => x.was + ' > ' + x.name + (x.main ? ' *' : '')).sort();
check('one file', names(['scan.PDF']), ['scan.PDF > ' + B + '.pdf *']);
check('a PDF and its design file', names(['a.ai', 'b.pdf']), ['a.ai > ' + B + '.ai', 'b.pdf > ' + B + '.pdf *']);
check('front and back', names(['Card back.pdf', 'Card front.pdf']), ['Card back.pdf > ' + B + ' - Back.pdf', 'Card front.pdf > ' + B + ' - Front.pdf *']);
check('front and back with one design file', names(['back.pdf', 'front.pdf', 'card.ai']), ['back.pdf > ' + B + ' - Back.pdf', 'card.ai > ' + B + '.ai', 'front.pdf > ' + B + ' - Front.pdf *']);
check('a long ending is kept', names(['x.afdesign', 'y.afphoto']), ['x.afdesign > ' + B + '.afdesign *', 'y.afphoto > ' + B + '.afphoto']);
check('two that don\'t say', names(['p10.png', 'p2.png']), ['p10.png > ' + B + ' - 2.png', 'p2.png > ' + B + ' - 1.png *']);
check('front, and one that doesn\'t say: numbers', names(['front.pdf', 'other.pdf']), ['front.pdf > ' + B + ' - 1.pdf *', 'other.pdf > ' + B + ' - 2.pdf']);
check('two called front: numbers', names(['front a.pdf', 'front b.pdf']), ['front a.pdf > ' + B + ' - 1.pdf *', 'front b.pdf > ' + B + ' - 2.pdf']);
check('one alone keeps no side', names(['front.pdf']), ['front.pdf > ' + B + '.pdf *']);
check('a taken name moves the whole set', names(['a.ai', 'b.pdf'], { taken: [B.toUpperCase() + '.PDF'] }), ['a.ai > ' + B + ' (2).ai', 'b.pdf > ' + B + ' (2).pdf *']);
check('and the next', names(['b.pdf'], { taken: [B + '.pdf', B + ' (2).pdf'] }), ['b.pdf > ' + B + ' (3).pdf *']);
check('someone else\'s name of another kind is no clash', names(['b.pdf'], { taken: [B + '.ai'] }), ['b.pdf > ' + B + '.pdf *']);
{ const S = require('../helper/piece.js').safeLabel, long = '12345 Northwest Commodore Somebody Wellington-Harrington Memorial Boulevard Extension 1204B';
  check('a very long address is cut at a word, the same on the page and in the app', [M.label(long) === S(long), M.label(long).length <= 80, long.indexOf(M.label(long) + ' ')], [true, true, 0]); }
check('one file, its two names', [['a:b.pdf', 'a_b.pdf'], ['x.pdf', 'x (2).pdf'], ['Plan', 'Plan.gdoc'], ['x.pdf', 'y.pdf'], ['x.pdf', 'x.ai'], ['Unit 1.pdf', 'Unit 2.pdf']].map(p => M.same(p[0], p[1])), [true, true, true, false, false, false]);
check('letters Windows won\'t take', names(['b.pdf'], { label: '401 E89 18/19E' }), ['b.pdf > Showsheet - 401 E89 18-19E - 2026-12-31.pdf *']);
check('a Google Doc has no ending', names(['Sheet v2.5']), ['Sheet v2.5 > ' + B + ' *']);
check('the same as the app names what it makes', names(['x.pdf'])[0].split(' > ')[1].replace(' *', ''), require('../helper/pdf/name.js').outputName('Showsheet', '200 E57 17A', '2026-12-31', []));
check('two files of one name keep their ids', M.newNames([{ id: 'b', name: 'x.pdf' }, { id: 'a', name: 'x.pdf' }], O).map(x => x.id + x.name.slice(-6)), ['a - 1.pdf'.replace('a ', 'a '), 'b - 2.pdf'].map(s => s[0] + s.slice(-6)));
check('none', M.newNames([], O), []);

if (bad.length) { console.log(bad.map(b => '  FAIL ' + b).join('\n')); console.log(pass + ' passed, ' + bad.length + ' FAILED'); process.exit(1); }
console.log('All ' + pass + ' checks passed.');
