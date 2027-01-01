/* ============================================================
   Tests for assets/js/folder-health.js — what a job folder holds and what
   is wrong with it (spec S16). Made-up folders only; paperwork must never
   be named in the result.

   Plain Node:  node scripts/test-folder-health.js
   ============================================================ */
'use strict';

const H = require('../assets/js/folder-health.js');

let pass = 0;
const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}

const f = (name, modified) => ({ name, kind: 'file', size: 10, modified });
const d = (name, children) => ({ name, kind: 'directory', children: children || [] });
const codes = (r) => r.notes.map((n) => n.code);
const NYC = { market: 'NYC', driveRoot: 'GVC - New York' };

/* a healthy old NYC folder: nothing wrong */
let tree = d('1 Example St 4A', [
  f('Details 1 Example St.docx', '2026-09-01T10:00:00Z'),
  d('Floorplan', [f('Floorplan - 1 Example St.pdf', '2026-09-02T10:00:00Z')]),
  d('Photos', [d('Edited', [f('a.jpg', '2026-09-03T10:00:00Z'), f('b.jpg', '2026-09-03T10:00:00Z')]), d('Raw', [f('r1.jpg'), f('r2.jpg'), f('r3.jpg')]), d('Staged', [f('s.jpg')]), d('Print', [f('p.jpg')]), d('Web', [f('w.jpg'), f('w2.jpg')])]),
  d('Marketing', [d('Showsheet', [f('Showsheet - 1 Example St.pdf', '2026-09-14T10:00:00Z')])])
]);
let r = H.health(tree, NYC);
check('healthy: no notes', r.notes, []);
check('photo counts', r.counts.photos, { edited: 2, staged: 1, print: 1, web: 2, raw: 3, finals: 0, selects: 0, ps: 0, usable: 2 });
check('details doc', r.detailsDoc && r.detailsDoc.name, 'Details 1 Example St.docx');
check('showsheet found under new name', r.pieces.showsheet.map((p) => p.path), ['Marketing/Showsheet/Showsheet - 1 Example St.pdf']);
check('floorplan found', r.pieces.floorplan.length, 1);
check('edited photos are the photos piece', r.pieces.photos.length, 2);
check('no pieces elsewhere', [r.pieces.brochure, r.pieces.video, r.pieces.signage].map((a) => a.length), [0, 0, 0]);

/* old NYC name: ShowSheet\ with two PDFs side by side */
tree = d('x', [
  f('details.docx'), d('Floorplan', [f('fp.pdf')]), d('Photos', [d('Edited', [f('a.jpg')])]),
  d('ShowSheet', [f('Showsheet A.pdf', '2026-09-02T10:00:00Z'), f('Showsheet B.pdf', '2026-09-14T10:00:00Z'), d('Archive', [f('Old.pdf', '2026-08-01T10:00:00Z')])])
]);
r = H.health(tree, NYC);
check('twoCurrent only', codes(r), ['twoCurrent']);
check('twoCurrent goes by New York\'s day, not London\'s', /Dec 30 and Dec 31/.test(H.health(d('x', [f('details.docx'), d('Floorplan', [f('fp.pdf')]), d('Photos', [d('Edited', [f('a.jpg')])]),
  d('ShowSheet', [f('A.pdf', '2026-12-31T02:00:00Z'), f('B.pdf', '2027-01-01T03:00:00Z')])]), NYC).notes.map(n => n.text).join(' ')), true);
check('twoCurrent names the dates', /Sep 2 and Sep 14/.test(r.notes[0].text) && /ShowSheet\\/.test(r.notes[0].text), true);
check('archived marked', r.pieces.showsheet.map((p) => [p.name, p.archived]).sort(), [['Old.pdf', true], ['Showsheet A.pdf', false], ['Showsheet B.pdf', false]]);

/* one current plus an archived one is fine */
tree = d('x', [f('details.docx'), d('Floorplan', [f('fp.pdf')]), d('Photos', [d('Edited', [f('a.jpg')])]),
  d('Marketing', [d('Showsheet', [f('now.pdf'), d('Archive', [f('then.pdf')])])])]);
check('one current + archive: healthy', codes(H.health(tree, NYC)), []);

/* a piece file loose at the top */
tree = d('x', [f('details.docx'), f('Showsheet - 1 Example St.pdf', '2026-09-14T10:00:00Z'), d('Floorplan', [f('fp.pdf')]), d('Photos', [d('Edited', [f('a.jpg')])])]);
r = H.health(tree, NYC);
check('pieceAtTop', codes(r), ['pieceAtTop']);
check('pieceAtTop is not loose', r.counts.looseTop, 0);
check('pieceAtTop file still found', r.pieces.showsheet.map((p) => p.path), ['Showsheet - 1 Example St.pdf']);

/* two folders for one thing */
tree = d('x', [f('details.docx'), d('Floorplan', [f('a.pdf')]), d('Floor Plans', [f('b.pdf')]), d('Photos', [d('Edited', [f('a.jpg')])])]);
r = H.health(tree, NYC);
check('twoFolders', codes(r), ['twoFolders']);
check('twoFolders text', r.notes[0].text, 'Floorplan\\ and Floor Plans\\ both hold floorplans. The standard has one folder for it.');

/* NJ job on the New York drive */
tree = d('x', [f('details.docx'), d('Floorplan', [f('a.pdf')]), d('Photos', [d('Edited', [f('a.jpg')])])]);
r = H.health(tree, { market: 'NJ', driveRoot: 'GVC - New York' });
check('otherDrive', codes(r), ['otherDrive']);
check('otherDrive text', r.notes[0].text.indexOf('GVC - New York') !== -1 && r.notes[0].text.indexOf('GVC - New Jersey') !== -1, true);
check('right drive: none', codes(H.health(tree, { market: 'NJ', driveRoot: 'GVC - New Jersey' })), []);

/* missing things */
r = H.health(d('x', []), NYC);
check('empty folder', codes(r), ['noDetails', 'noFloorplan', 'noEdited']);
r = H.health(d('x', [f('details.docx'), d('Floorplan', [d('Design', [f('ref.pdf')])]), d('Photos', [d('Edited', [f('a.jpg')])])]), NYC);
check('only a reference in Floorplan/Design: there is no floorplan', codes(r), ['noFloorplan']);
tree = d('x', [f('details.docx'), d('Floorplan', [f('a.pdf')]), d('Photos', [d('Edited', [f('a.jpg')])])]);
check('old folder: no versions note', codes(H.health(tree, NYC)), []);
check('new folder, floorplan with no v1', codes(H.health(tree, Object.assign({ isNew: true }, NYC))), ['noVersions']);
tree = d('x', [f('details.docx'), d('Floorplan', [d('Unbranded', [f('x v1.svg'), f('x v1.png')]), d('Branded', [f('x v1.svg')]), d('Design', [f('plan.json')])]), d('Photos', [d('Edited', [f('a.jpg')])])]);
check('noVersions not raised when Unbranded/ exists', codes(H.health(tree, Object.assign({ isNew: true }, NYC))), []);
tree = d('x', [f('details.docx'), d('Floor Plan', [d('Unbranded', [f('x v1.svg')])]), d('Photos', [d('Edited', [f('a.jpg')])])]);
r = H.health(tree, Object.assign({ isNew: true }, NYC));
check('"Floor Plan" is the floorplan folder', [codes(r), r.pieces.floorplan.map((p) => p.path)], [[], ['Floor Plan/Unbranded/x v1.svg']]);
tree = d('x', [f('details.docx'), d('Floorplan', [d('Design', [f('cubicasa.png')])]), d('Photos', [d('Edited', [f('a.jpg')])])]);
check('only Design/: there is no floorplan yet', codes(H.health(tree, Object.assign({ isNew: true }, NYC))), ['noFloorplan']);
tree = d('x', [f('details.docx'), d('Floorplan', [d('v1', [f('a.pdf')])]), d('Photos', [d('Edited', [f('a.jpg')])])]);
check('new folder with v1', codes(H.health(tree, Object.assign({ isNew: true }, NYC))), []);
tree = d('x', [f('Offer details.docx'), f('notes.txt')]);
check('paper-worded details doc is not a details doc', H.health(tree, NYC).detailsDoc, null);
check('newest details doc wins',
  H.health(d('x', [f('details old.docx', '2026-01-01T00:00:00Z'), f('details new.docx', '2026-05-01T00:00:00Z')]), NYC).detailsDoc.name, 'details new.docx');

/* paperwork never named */
tree = d('x', [f('details.docx'), f('Exclusive - Jane Client.pdf'), f('Offer - John Buyer.pdf'), { name: 'Offers', kind: 'directory', skipped: true }, { name: 'Docs', kind: 'directory', skipped: true },
  d('Floorplan', [f('a.pdf')]), d('Photos', [d('Edited', [f('a.jpg')])])]);
tree.looseCount = 1;
r = H.health(tree, NYC);
check('loose count (nodes + builder count)', r.counts.looseTop, 3);
const dump = JSON.stringify(r);
check('no Jane Client', /Jane Client|John Buyer|Offers|Docs|Exclusive/.test(dump), false);
check('paperwork leaves no notes', codes(r), []);
tree = d('x', [f('Exclusive - Jane Client.pdf'), f('Showsheet Exclusive.pdf')]);
check('paperwork-named top file is never a piece', [H.health(tree, NYC).pieces.showsheet.length, H.health(tree, NYC).counts.looseTop], [0, 2]);
check('exclusive-first file is just loose', H.health(d('x', [f('Exclusive - Showsheet.pdf')]), NYC).counts.looseTop, 1);
check('unknown top folder ignored', H.health(d('x', [d('Random Stuff', [f('a.pdf')])]), NYC).counts.looseTop, 0);

/* a paperwork word mid-name keeps a loose file unnamed */
tree = d('x', [f('Signed Contract Floorplan.pdf'), f('Showsheet - Offer from Buyer.pdf'), f('Floorplan v2.pdf')]);
r = H.health(tree, NYC);
check('mid-name paperwork: counted loose', r.counts.looseTop, 2);
check('mid-name paperwork: never named', /Contract|Offer|Signed/.test(JSON.stringify(r)), false);
check('plain floorplan file still found at top', r.pieces.floorplan.map((p) => p.name), ['Floorplan v2.pdf']);

/* broken link */
check('null tree is broken', codes(H.health(null, NYC)), ['broken']);
check('broken flag', codes(H.health({ broken: true }, NYC)), ['broken']);

/* pieces found under old and new names */
tree = d('x', [
  d('Floor Plans', [f('old.pdf')]), d('Photos', [d('Matt Edits', [f('m.jpg')])]),
  d('Marketing', [d('Brochure', [f('b.pdf')]), d('Postcard', [f('pc.pdf')]), d('Signage', [f('sg.pdf')]), d('Video', [f('v.mp4')]), d('Show Sheet', [f('s.pdf')]), d('Open House', [d('Trifold', [f('oh.pdf')])])])
]);
r = H.health(tree, NYC);
check('old and new names', Object.keys(r.pieces).map((k) => r.pieces[k].length), [1, 1, 1, 1, 1, 1, 1, 1]);

/* an open house folder: only PDFs in a piece's own folder count, never loose reference PDFs or a (small) email copy; its Archive is archived (Matt, 11-10) */
r = H.health(d('619 Example Ave', [d('Marketing', [d('Open House', [f('buydown-report.pdf'), f('email thread.pdf'),
  d('E-invite draft', [f('email.html'), f('HANDOFF.md'), f('compliance.pdf', '2026-11-06T10:00:00Z'), d('images', [f('hero.jpg')])]),
  d('Trifold', [f('trifold v11.pdf', '2026-11-10T10:00:00Z'), f('trifold (small) v11.pdf', '2026-11-10T10:01:00Z'), f('preview.png'), d('Archive', [f('trifold v7.pdf')]), d('Source', [f('trifold.html')])])])])]), NYC);
check('open house: PDFs only', r.pieces.openhouse.map((p) => [p.path, p.archived]).sort(), [['Marketing/Open House/E-invite draft/compliance.pdf', false], ['Marketing/Open House/Trifold/Archive/trifold v7.pdf', true], ['Marketing/Open House/Trifold/trifold v11.pdf', false]]);
check('open house: no notes of its own', codes(r).filter((c) => c === 'twoCurrent' || c === 'twoFolders'), []);

/* finished photos in Photos\Finals, or loose in Photos\ when there is no edited-photo folder (Matt, 10-30) */
r = H.health(d('2 Example St 5B', [d('Photos', [d('Raws', [f('r.jpg')]), d('PS Files', [f('a.psd')]), d('Finals', [f('a.jpg', '2026-09-03T10:00:00Z')])])]), NYC);
check('Photos\Finals counts as edited photos', r.pieces.photos.map((p) => p.path), ['Photos/Finals/a.jpg']);
r = H.health(d('3 Example St 6C', [d('Photos', [f('Photo-1.jpg', '2026-09-03T10:00:00Z'), f('notes.txt'), d('Raws', [f('r.jpg')])])]), NYC);
check('photos loose in Photos\ count when nothing else does', [r.pieces.photos.map((p) => p.path), codes(r).includes('noEdited')], [['Photos/Photo-1.jpg'], false]);
r = H.health(d('4 Example St 7D', [d('Photos', [f('dump.jpg'), d('Edited', [f('e.jpg')])])]), NYC);
check('an Edited folder wins over loose photos', r.pieces.photos.map((p) => p.path), ['Photos/Edited/e.jpg']);

/* the numbered photo folders (75): Finals or Edits make the photos piece, old or new name; Selects come first, never alone */
r = H.health(d('5 Example St', [d('Photos', [d('5 Finals', [f('a.jpg')])])]), NYC);
check('5 Finals is the photos piece', r.pieces.photos.map((p) => p.path), ['Photos/5 Finals/a.jpg']);
check('5 Finals is counted', r.counts.photos.finals, 1);
r = H.health(d('5 Example St', [d('Photos', [d('2 Edits', [f('a.jpg'), f('b.jpg')])])]), NYC);
check('2 Edits is the photos piece, counted as edited', [r.pieces.photos.length, r.counts.photos.edited], [2, 2]);
r = H.health(d('5 Example St', [d('Photos', [d('Edited', [f('a.jpg')])])]), NYC);
check('the old Edited still is', r.pieces.photos.map((p) => p.path), ['Photos/Edited/a.jpg']);
r = H.health(d('5 Example St', [d('Photos', [d('1 Raw', [f('r.jpg'), f('r2.jpg')]), d('3 PS', [f('p.psd')]), d('4 Virtual Staged', [f('s.jpg')]), d('6 Selects', [f('s1.jpg'), f('s2.jpg')]),
  d('5 Finals', [f('c.jpg'), f('a.jpg'), f('s1.jpg')]), d('2 Edits', [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => f('e' + n + '.jpg')))])]), NYC);
check('Selects first, then Finals; no Edits; a name listed once', r.pieces.photos.map((p) => p.path),
  ['Photos/6 Selects/s1.jpg', 'Photos/6 Selects/s2.jpg', 'Photos/5 Finals/a.jpg', 'Photos/5 Finals/c.jpg']);
check('every numbered set is counted', r.counts.photos, { edited: 9, staged: 1, print: 0, web: 0, raw: 2, finals: 3, selects: 2, ps: 1, usable: 5 });
r = H.health(d('5 Example St', [d('Photos', [d('6 Selects', [f('s1.jpg'), f('s2.jpg')])])]), NYC);
check('Selects alone: no photos piece', [r.pieces.photos.length, codes(r).includes('noEdited')], [0, true]);
r = H.health(d('5 Example St', [d('Photos', [f('loose.jpg'), d('6 Selects', [f('s1.jpg')])])]), NYC);
check('Selects alone: loose photos still count', r.pieces.photos.map((p) => p.path), ['Photos/loose.jpg']);
r = H.health(d('5 Example St', [d('Photos', [d('5 Finals', []), d('2 Edits', [f('d.jpg'), f('c.jpg'), f('b.jpg'), f('a.jpg')])])]), NYC);
check('Finals empty: the Edits', r.pieces.photos.map((p) => p.name), ['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg']);
check('Finals empty: usable is the Edits', r.counts.photos.usable, 4);
check('Selects on the page\'s own count: one in an Archive is left out', [d('Photos', [d('6 Selects', [f('a.jpg')]), d('Archive', [d('Selects', [f('b.jpg'), f('c.jpg')])])])].map((x) => { const q = H.health(d('job', [x]), NYC).counts; return [q.photos.selects, q.selectsNow]; }), [[3, 1]]);
r = H.health(d('5 Example St', [d('Photos', [d('Finals', [f('a.jpg'), f('b.jpg'), f('c.jpg')])])]), NYC);
check('only an old Photos/Finals: usable counts it, edited does not', [r.counts.photos.usable, r.counts.photos.edited], [3, 0]);
r = H.health(d('5 Example St', [d('Photos', [f('a.jpg'), f('b.jpg')])]), NYC);
check('loose photos: usable counts them', r.counts.photos.usable, 2);
r = H.health(d('5 Example St', [d('Photos', [d('Edited', [12, 2, 10, 1, 11, 3].map((n) => f('Photo-' + n + '.jpg')))])]), NYC);
check('name order as before: -1, -10, -11, -12, -2, -3', r.pieces.photos.map((p) => p.name), ['Photo-1.jpg', 'Photo-10.jpg', 'Photo-11.jpg', 'Photo-12.jpg', 'Photo-2.jpg', 'Photo-3.jpg']);

/* a photo set's name outside Photos (Video\Final) is no photo (final review A1) */
r = H.health(d('5 Example St', [d('Photos', [d('Edited', Array.from({ length: 30 }, (_, n) => f('e' + n + '.jpg')))]), d('Video', [d('Final', [f('clip.mp4')])])]), NYC);
check('Video/Final is not counted: usable 30, edited 30, finals 0', [r.counts.photos.usable, r.counts.photos.edited, r.counts.photos.finals], [30, 30, 0]);
r = H.health(d('5 Example St', [d('Marketing', [d('Photos', [d('Raw', [f('r.jpg')]), d('Finals', [f('a.jpg')])])]), d('Film', [d('Raw', [f('x.mov')])])]), NYC);
check('Marketing/Photos sets count, Film/Raw does not', [r.counts.photos.raw, r.counts.photos.finals, r.counts.photos.usable], [1, 1, 1]);

/* a finished sheet loose at the top may end with its piece's name instead of starting with it */
check('a name that ends with the piece counts', ['12 Example St - 1A_Show Sheet.pdf', '12 Example St 1A Showsheet.pdf', 'Show_Sheet.pdf', '12 Example St Brochure.pdf'].map(H.topPieceKey), ['showsheet', 'showsheet', 'showsheet', 'brochure']);
check('...but not a pitch\'s comps, a transaction sheet or a working file', ['Comps for Pitch Show Sheets.pdf', 'Transaction Sheet.pdf', '12 Example St show sheet.ai', '1A_Offer_Show Sheet.pdf', 'Signed_Show Sheet.pdf'].map(H.topPieceKey), [null, null, null, null, null]);

console.log((failures.length ? failures.join('\n') + '\n' : '') + pass + ' passed, ' + failures.length + ' failed');
process.exit(failures.length ? 1 : 0);
