/* node scripts/test-asks.js: the words an ask reads in (assets/js/asks.js) and the showsheet confirm's sorting of a folder (job-page/make-sheet.js), which must agree with
   the desktop app's own (helper/pdf/archive.js plan). No browser. */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), vm = require('vm');
const A = require('../assets/js/asks.js');
let pass = 0; const bad = [];
const check = (n, got, want) => { if (JSON.stringify(got) === JSON.stringify(want)) pass++; else bad.push(n + '\n    got  ' + JSON.stringify(got) + '\n    want ' + JSON.stringify(want)); };
const Y = +A.today().slice(0, 4), shift = n => { const d = new Date(A.today() + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const ask = o => Object.assign({ id: 'a', what: 'brochure', change: true, note: 'n', need_by: null, asked_name: 'Avery Sample', asked_at: (Y - 1) + '-10-12T15:00:00Z', status: 'open' }, o);

check('title', [A.title(ask()), A.title(ask({ what: 'photos', change: false })), A.title(ask({ what: 'nonsense', change: false }))], ['Brochure, a change', 'Photos', 'Something else']);
check('line: asked, needed, taken', A.line(ask({ need_by: (Y + 1) + '-01-15', status: 'taken', taken_name: 'Blake Sample' })), 'Asked by Avery Sample on Oct 12, ' + (Y - 1) + ', needed Jan 15, ' + (Y + 1) + '. Taken by Blake Sample.');
check('a moment is New York\'s day, a day is itself', [A.day('2020-10-13T02:00:00Z'), A.day('2020-10-13'), A.day(''), A.day('x')], ['Oct 12, 2020', 'Oct 13, 2020', '', '']);
check('late: only before today, only while it is going', [shift(-1), shift(0), shift(1)].map(d => A.late(ask({ need_by: d }))).concat(A.late(ask({ need_by: shift(-1), status: 'done' }))), [true, false, false, false]);
check('ended, each way', ['done', 'closed', 'cancelled', 'open'].map(s => A.ended(ask({ status: s, ended_name: 'B', ended_at: '2020-10-14T15:00:00Z', answer: s === 'closed' ? 'No photos yet.' : null }))), ['Done by B on Oct 14, 2020.', 'Can\'t be done, says B on Oct 14, 2020. No photos yet.', 'Cancelled by B on Oct 14, 2020.', '']);
check('order: late, then by day, then oldest; no day last', A.order([ask({ id: 1, asked_at: '2020-02-02' }), ask({ id: 2, asked_at: '2020-01-01' }), ask({ id: 3, need_by: shift(3) }), ask({ id: 4, need_by: shift(-3) })]).map(a => a.id), [4, 3, 2, 1]);
check('what the database says no with', ['not allowed', 'too many', 'bad value'].map(m => /^(You can't do that|That's 20 asks|Something in it)/.test(A.said({ message: m }))).concat(A.said(null)), [true, true, true, 'It didn\'t go through. Try again.']);
// the form offers exactly what the table takes
const sql = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'migrations', fs.readdirSync(path.join(__dirname, '..', 'supabase', 'migrations')).filter(f => /ask_for_a_piece/.test(f))[0]), 'utf8');
check('the list is the table\'s', A.WHAT.map(w => w[0]), /what\s+text not null check \(what in \(([^)]*)\)/.exec(sql)[1].split(',').map(s => s.trim().replace(/'/g, '')));

/* ---------- the page's sorting against the app's ---------- */
const w = { GVC_JP: {}, document: { addEventListener() {} }, GVC_DRIVE_RULES: require('../assets/js/drive-rules.js'), GVC_FILE_MARKS: require('../assets/js/file-marks.js') };
w.window = w; vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'assets', 'js', 'job-page', 'make-sheet.js'), 'utf8'), w);
const { plan } = require('../helper/pdf/archive.js'), { PIECES } = require('../helper/pieces.js');
const compare = (label, home, names, own, addedNames) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-sort-')), was = new Date('2026-06-01T12:00:00Z');
  names.forEach(n => { fs.writeFileSync(path.join(dir, n), n); fs.utimesSync(path.join(dir, n), was, was); });
  const st = own && fs.statSync(path.join(dir, own));
  const outputs = [own && { via: 'helper', name: own, path: 'Showsheet/' + own, size: st.size, modified: st.mtime.toISOString() }, addedNames.length && { via: 'added', files: addedNames.map(n => ({ id: 'id ' + n, name: n })) }].filter(Boolean);
  const app = plan({ jobAbs: dir, dir, keep: path.join(dir, 'new.pdf'), before: Date.now(), spec: PIECES.showsheet, tool: 'showsheet', home, outputs, allowed: () => true, idOf: f => 'id ' + path.basename(f) });
  const page = w.GVC_JP.makeSheet.sort(names.filter(n => !w.GVC_DRIVE_RULES.isJunk(n)).map(n => ({ id: 'id ' + n, name: n })), outputs, home);
  check(label + ': the page says what the app moves', page.moves.concat(page.maybe).map(f => f.name).sort(), app.move.slice().sort());
  fs.rmSync(dir, { recursive: true, force: true });
  return page;
};
const plain = { address: '100 Example St', unit: '4A', label: '100 Example St 4A' }, deal = { address: '510 Deal Lake Drive', unit: null, label: '510 Deal Lake Drive' };
let p = compare('a plain address', plain, ['Showsheet - 100 Example St 4A - 2026-05-01.pdf', 'old.ai', 'passport.jpg', 'Offer 2.pdf', 'W9.pdf', 'desktop.ini', 'mine.pdf'], 'Showsheet - 100 Example St 4A - 2026-05-01.pdf', ['mine.pdf']);
check('a plain address: private ones are a count', [p.stays, p.maybe.length], [3, 0]);
p = compare('an address with a paperwork word', deal, ['Showsheet - 510 Deal Lake Drive - 2026-05-01.pdf', 'Showsheet - 510 Deal Lake Drive - 2026-04-01.pdf', '510 Deal Lake Drive flyer.pdf', '510 Deal Lake Drive by hand.pdf', 'plain.pdf', 'Deal sheet.pdf'], 'Showsheet - 510 Deal Lake Drive - 2026-05-01.pdf', ['510 Deal Lake Drive flyer.pdf']);
check('an address with a paperwork word: its own file is said apart', [p.maybe.map(f => f.name), p.stays], [['Showsheet - 510 Deal Lake Drive - 2026-05-01.pdf'], 3]);
compare('an added file since named something private', plain, ['passport.pdf', 'x.pdf'], null, ['passport.pdf']);

console.log(pass + ' passed' + (bad.length ? ', ' + bad.length + ' failed\n\n  ' + bad.join('\n\n  ') : ''));
process.exit(bad.length ? 1 : 0);
