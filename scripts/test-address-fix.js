/* the rules of "Fix the address" (assets/js/address-fix.js): node scripts/test-address-fix.js */
'use strict';
const F = require('../assets/js/address-fix.js'), L = require('../helper/asana/link.js');
let n = 0, bad = 0;
const check = (what, got, want) => { n++; if (JSON.stringify(got) !== JSON.stringify(want)) { bad++; console.log('FAIL ' + what + '\n  got  ' + JSON.stringify(got) + '\n  want ' + JSON.stringify(want)); } };
const row = (name, o) => Object.assign({ id: 'p1', market: 'NYC', kind: 'sale', side: null, stage: 'Live', asana_gid: '1', asana: { gid: '1', name } }, o);

/* the name, and back */
check('sale', F.nameFrom({ address: ' 7  Made Up Rd ', unit: '2', kind: 'sale' }), '7 Made Up Rd - 2');
check('rental, no unit', F.nameFrom({ address: '7 Made Up Rd', unit: '', kind: 'rental' }), '7 Made Up Rd (Rental)');
const GOOD = ['', '2', '12B', '4A', 'B', 'PH', 'PHB', 'PH A', 'PH-E', 'Garden', 'Duplex', 'Maisonette', 'Ground Floor', 'Parlor', 'Lower', 'Basement', '3F/4F', '4th Floor', 'TH 3', 'LPH2', 'CU-1', '501N'];
const BAD = ['Front', 'Rear', 'Upper', 'Cellar', 'LL', 'GF', 'A/B', 'Commercial', 'North', 'South', 'Cottage', '3F - 4F', '9 - A', '2 (note)', '2, Brick'];
for (const a of ['7 Made Up Rd', '12-34 Made Up St', '99 W99', '1234 Route 35', '99 Made Up', '9 Park']) for (const kind of ['sale', 'rental']) {
  GOOD.forEach(u => check('reads back: ' + a + ' / ' + u + ' ' + kind, F.readsBack(a, u, kind), true));
  BAD.forEach(u => check('refused: ' + a + ' / ' + u + ' ' + kind, F.readsBack(a, u, kind), false));
  GOOD.forEach(u => { const g = L.addrOf(F.nameFrom({ address: a, unit: u, kind })); check('the sync reads the same: ' + a + ' / ' + u, [g.street, g.unit, g.town], [a, u, '']); });
}
['7 Made Up Rd - 2', '7 Made Up Rd Apt 2', '7 Made Up Rd #2B', '7 Made Up Rd, 2B', 'Made Up Rd'].forEach(a => check('a unit in the street box, or no number: ' + a, !!F.refuse(row('9 Other St'), a, '', []), true));

/* what the name says */
[['435 E57 - 12B', '435 E57', '12B'], ['435 E57 #12B', '435 E57', '12B'], ['435 E57, PHB', '435 E57', 'PHB'], ['435 E57, Apt. 504', '435 E57', '504'], ['404 PAS - 6A (Rental)', '404 PAS', '6A'], ['7 Made Up Rd', '7 Made Up Rd', '']]
  .forEach(x => check('only street and unit: ' + x[0], F.partsOf(x[0]), { street: x[1], unit: x[2], more: false }));
['7 Made Up Rd (House 2)', '7 Made Up Rd (Abbey)', '7 Made Up Rd, Brick', '7 Made Up Rd - Brick', '7 Made Up Rd, Brick - 1st', '7 Made Up Rd - 3F - 4F', '7 Made Up Rd [Duplicate]', '7 Made Up Rd, Apt 2 - note'].forEach(x => check('says more: ' + x, F.partsOf(x).more, true));

/* which listings */
const nm = '7 Made Up - 2';
check('an ordinary one', F.fits(row(nm)), '');
check('a pitch', F.fits(row(nm, { stage: 'Pitch' })), '');
check('a development\'s home', F.fits(row(nm, { dev_project_id: 'd' })), F.NO.dev);
check('our purchase', F.fits(row(nm, { side: 'buy' })), F.NO.here);
check('archived', F.fits(row(nm, { stage: 'Archived' })), F.NO.here);
check('off market', F.fits(row(nm, { stage: 'Off market' })), F.NO.off);
check('task gone', F.fits(row(nm, { asana: { gid: '1', name: nm, gone: 'x' } })), F.NO.here);
check('another task', F.fits(row(nm, { asana_gid: '2' })), F.NO.here);
check('a note in the name', F.fits(row('7 Made Up (House 2)')), F.NO.more);
check('no row', F.fits(null), F.NO.here);

/* refusals */
check('fine', F.refuse(row(nm), '7 Made Up Rd', '2', []), '');
check('itself among the others', F.refuse(row(nm), '7 Made Up Rd', '2', [{ id: 'p1' }]), '');
check('another deal there', F.refuse(row(nm), '7 Made Up Rd', '2', [{ id: 'p2' }]), F.NO.shared);
check('nothing changed', F.refuse(row(nm), ' 7  Made Up ', '2', []), F.NO.same);
check('no street', F.refuse(row(nm), '', '2', []), F.NO.street);
check('a unit that reads as a town', F.refuse(row(nm), '7 Made Up', 'Rear', []), F.NO.unit);
check('a case change is a change', F.refuse(row('7 Made Up - 2b'), '7 Made Up', '2B', []), '');

/* the ask */
const v = F.valueOf(row(nm + ' (Rental)', { kind: 'rental' }), '7 Made Up Rd', '2');
check('its value', v, { from: nm + ' (Rental)', to: '7 Made Up Rd - 2 (Rental)', address: '7 Made Up Rd', unit: '2' });
check('only the street', F.partsChanged(v), { street: true, unit: false });
check('unit taken away', F.partsChanged(F.valueOf(row(nm), '7 Made Up', '')), { street: false, unit: true });

/* the folder */
const ny = 'GVC - New York/Building Information/', fol = (p, to, o) => F.folderLine(row('x', Object.assign({ drive_folder: p, folder_state: 'linked' }, o)), to);
check('new unit, same building', fol(ny + '99 W99/3H', '99 W99 - 3J'), F.FOLDER.follows);
check('inside a year folder', fol(ny + '99 W99/3H/2026 listing', '99 W99 - 3J'), F.FOLDER.follows);
check('another building', fol(ny + '99 W99/3H', '97 W99 - 3H'), F.FOLDER.stays);
check('the folder is right already', fol(ny + '99 W99/3J', '99 W99 - 3J'), '');
const nj = 'GVC - New Jersey/1. Residential Sales/1. Resale/Brick/';
check('NJ street', fol(nj + '7 Made Up', '7 Made Up Rd', { market: 'NJ' }), F.FOLDER.follows);
const njTown = t => ({ market: 'NJ', asana: { gid: '1', name: '7 Made Up', fields: { '📍 City/Hood': t } } });
check('NJ, Asana names another town than the folder: that folder is left alone', fol(nj + '7 Made Up', '7 Made Up Rd', njTown('Wall')), F.FOLDER.stays);
check('NJ, the same town or none', ['BRICK', ' ', null].map(t => fol(nj + '7 Made Up', '7 Made Up Rd', njTown(t))), [F.FOLDER.follows, F.FOLDER.follows, F.FOLDER.follows]);
check('an NJ rental has no town folder, so its town changes nothing', fol('GVC - New Jersey/Rentals/7 Made Up', '7 Made Up Rd (Rental)', Object.assign(njTown('Wall'), { kind: 'rental' })), F.FOLDER.follows);
check('FL street', fol('GVC - Florida/Resale/7 Made Up', '7 Made Up Rd', { market: 'FL' }), F.FOLDER.follows);
check('NJ rental', fol('GVC - New Jersey/Rentals/7 Made Up', '7 Made Up Rd (Rental)', { market: 'NJ', kind: 'rental' }), F.FOLDER.follows);
check('somewhere else', fol('GVC - New Jersey/Old/7 Made Up', '7 Made Up Rd', { market: 'NJ' }), F.FOLDER.stays);
check('no folder', fol(null, '7 Made Up Rd'), '');

/* afterwards */
const now = Date.parse('2027-01-01T12:00:00Z'), ago = m => new Date(now - m * 60000).toISOString();
const w = (status, m, o) => Object.assign({ id: 'w1', field: 'name', status, asked_at: ago(m), done_at: status === 'done' || status === 'failed' ? ago(m) : null, value: F.valueOf(row(nm), '7 Made Up Rd', '2') }, o);
const kind = (rows, r) => (F.lineOf(rows, r || row(nm), now) || {}).kind || null;
check('waiting', kind([w('waiting', 1)]), 'waiting');
check('waited too long', kind([w('waiting', 20)]), 'old');
check('half done', kind([w('working', 20)]), 'unsure');
check('landed, not read', [kind([w('done', 1)]), !!F.unread([w('done', 1)], row(nm), now)], ['done', true]);
check('read back', F.unread([w('done', 1)], row('7 Made Up Rd - 2', { asana: { gid: '1', name: '7 Made Up Rd - 2', nameAsk: 'w1' } }), now), null);
check('renamed by hand in between', F.unread([w('done', 1)], row('8 Made Up - 2'), now), null);
check('a day later', F.unread([w('done', 1500)], row(nm), now), null);
check('there and back again: only the newest counts', F.unread([w('done', 30), w('done', 5, { id: 'w2', value: F.valueOf(row('7 Made Up Rd - 2'), '7 Made Up', '2') })], row(nm, { asana: { gid: '1', name: nm, nameAsk: 'w2' } }), now), null);
check('no answer holds ten minutes', [!!F.unread([w('failed', 5, { error: F.SAY.maybe })], row(nm), now), F.unread([w('failed', 11, { error: F.SAY.maybe })], row(nm), now)], [true, null]);
check('refused', F.lineOf([w('failed', 1, { error: F.SAY.taken })], row(nm), now).text, 'Not changed to 7 Made Up Rd - 2: we already have that address (it may be an old deal or an open request). Ask Matt.');
check('another kind of row is no ask', F.newest([{ field: 'fix', asked_at: ago(1) }]), null);
check('the database\'s words', F.said(new Error('another deal')), F.NO.shared);
check('no answer: it may have been sent; a refusal we don\'t know: it was not', [F.said(new TypeError('Failed to fetch')), F.said(Object.assign(new Error('odd'), { status: 500 })), F.said(Object.assign(new Error('odd'), { status: 400 }))], [require('../assets/js/asana-fix.js').LOST, require('../assets/js/asana-fix.js').LOST, require('../assets/js/asana-fix.js').NOT_SENT]);
check('a New York building with no unit: its folder may hold other homes', [fol(ny + '99 W99', '97 W99'), fol(ny + '99 W99', '99 W99')], [F.FOLDER.building, '']);
check('landed but not here after ten minutes: says so', [1, 20].map(m => F.lineOf([w('done', m)], row(nm), now).text), ['Asana has the new address. This page catches up in a minute or two.', 'Asana has the new address, but it hasn\'t reached this page yet. Look at it in Asana.']);
check('too late, by the page or by the app: one sentence', F.lineOf([w('failed', 1, { error: F.SAY.old })], row(nm), now).text, F.lineOf([w('waiting', 20)], row(nm), now).text);
console.log(n - bad + ' passed' + (bad ? ', ' + bad + ' failed' : '')); process.exit(bad ? 1 : 0);
