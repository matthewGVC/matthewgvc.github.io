/* ============================================================
   The nightly backup (helper/backup.js), the encrypted off-PC copy (helper/
   backup-copy.js, backup-key.js)
   and the restore (scripts/restore-backup.js): node scripts/test-backup.js
   Made-up rows only, in temp folders: nothing live, no network, never G:.
   (The older table-by-table checks are in test-helper-db.js.)
   ============================================================ */
'use strict';

const fs = require('fs'), path = require('path'), os = require('os'), crypto = require('crypto');
const { execFileSync } = require('child_process');
const B = require('../helper/backup.js');
const C = require('../helper/backup-copy.js');
const R = require('./restore-backup.js');
const K = require('../helper/backup-key.js');

/* one phrase for the whole run, and its saved public key in a made-up helper home */
const PHRASE = R.makePhrase();
let KEYS = null;
const keys = () => KEYS || (KEYS = R.keysFrom(PHRASE));
const keyHome = () => { const h = tmp(); write(path.join(h, 'backup-key.json'), JSON.stringify({ version: 1, publicKey: keys().publicRaw.toString('base64'), id: keys().id })); return h; };

const SHARDS = 3;   // 1: backup, keeping and the copy; 2: the restore (a private Postgres); 3: the phrase and the encrypted file
const SHARD = /^(\d+)\/(\d+)$/.exec(process.env.SHARD || '');
const part = n => !SHARD || n === +SHARD[1];

let pass = 0;
const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want === undefined ? true : want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}
const thrown = async fn => { try { await fn(); return ''; } catch (e) { return e.message; } };

const temps = [];
const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-bk-')); temps.push(d); return d; };
const write = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); };
const night = d => 'supabase-nightly-' + d;
const rows = n => Array.from({ length: n }, (_, i) => ({ id: i + 1 }));
const named = text => crypto.createHash('sha256').update(text).digest('hex').slice(0, 40) + '.jpg';

/* a database and a bucket held in memory; .downloads lists what was fetched */
function fake(tables, files) {
  const c = {
    tables, files: files || {}, downloads: [],
    select: async t => { if (!tables[t]) { const e = new Error('no table ' + t); e.status = 404; throw e; } return tables[t]; },
    count: async t => tables[t].length,
    listBucket: async () => Object.keys(c.files),
    download: async (b, f) => { c.downloads.push(f); if (c.files[f] === null) throw new Error('gone'); return Buffer.from(c.files[f]); }
  };
  return c;
}
const run = (root, date, client, more) => B.backup(Object.assign({ client, outDir: path.join(root, night(date)), tables: ['properties', 'todos'] }, more));

async function backups() {
  check('the restore notes say how to open a copy', /restore-backup\.js --open "<file>\.gvcbackup" --to/.test(B.README), true);
  check('the restore notes give the method that works', [/restore-backup\.js <this folder> --check/.test(B.README), /merge-duplicates|on conflict do nothing/.test(B.README)], [true, false]);

  /* a table that has gone */
  {
    const root = tmp();
    const first = await run(root, '2027-01-01', fake({ properties: rows(3) }));
    check('a table that was never there is only noted', [first.tables.todos, first.warnings], ['not created yet', []]);
    await run(root, '2027-01-02', fake({ properties: rows(3), todos: [] }));
    const msg = await thrown(() => run(root, '2027-01-03', fake({ todos: rows(2) })));
    const dir = path.join(root, night('2027-01-03'));
    check('a table last night held and now missing fails the backup', /properties does not exist, but the last backup held it/.test(msg), true);
    check('the other tables are still saved, with no manifest', [fs.existsSync(path.join(dir, 'todos.json')), fs.existsSync(path.join(dir, 'manifest.json'))], [true, false]);
    check('it fails again the next night', /does not exist/.test(await thrown(() => run(root, '2027-01-04', fake({ todos: [] })))), true);
  }

  /* a table that has lost most of its rows */
  for (const [was, now, flagged] of [[20, 9, true], [20, 10, false], [20, 0, true], [19, 0, true], [5, 0, true], [4, 0, false], [19, 1, false], [100, 49, true], [21, 10, true], [20, 40, false]]) {
    const root = tmp();
    await run(root, '2027-01-01', fake({ properties: rows(was), todos: [] }));
    const m = await run(root, '2027-01-02', fake({ properties: rows(now), todos: [] }));
    check(was + ' rows to ' + now + (flagged ? ' is flagged' : ' is not flagged'),
      [m.flagged, m.warnings.length, fs.existsSync(path.join(root, night('2027-01-02'), 'manifest.json'))], [flagged ? ['properties'] : [], flagged ? 1 : 0, true]);
  }

  /* photos */
  {
    const root = tmp(), O = { bucket: 'property-photos' };
    const a = 'p1/' + named('AAA'), b = 'p1/' + named('BBB'), plain = 'developments/x/r.png';
    const T = { properties: [], todos: [] };
    const c1 = fake(T, { [a]: 'AAA', [b]: 'BBB', [plain]: 'PNG' });
    await run(root, '2027-01-01', c1, O);
    fs.writeFileSync(path.join(root, night('2027-01-01'), 'files', b), 'DAMAGED');
    const c2 = fake(T, c1.files);
    const m2 = await run(root, '2027-01-02', c2, O);
    const two = path.join(root, night('2027-01-02'), 'files');
    check('an unchanged photo is taken from the last backup; a damaged or plainly named one is downloaded', c2.downloads.sort(), [plain, b].sort());
    check('the folder is complete either way', [m2.bucket.files, m2.bucket.reused, fs.readFileSync(path.join(two, a), 'utf8'), fs.readFileSync(path.join(two, b), 'utf8')], [3, 1, 'AAA', 'BBB']);
    fs.rmSync(path.join(root, night('2027-01-01')), { recursive: true, force: true });
    check('removing the older folder leaves the newer one\'s photo', fs.readFileSync(path.join(two, a), 'utf8'), 'AAA');

    /* a run that didn't finish left a link to the last backup: it is replaced, never written through */
    const three = path.join(root, night('2027-01-03'), 'files', plain);
    fs.mkdirSync(path.dirname(three), { recursive: true });
    fs.linkSync(path.join(two, plain), three);
    await run(root, '2027-01-03', fake(T, { [plain]: 'NEW' }), O);
    check('a second try never writes into an older backup', [fs.readFileSync(path.join(two, plain), 'utf8'), fs.readFileSync(three, 'utf8')], ['PNG', 'NEW']);

    const m4 = await run(root, '2027-01-04', fake(T, { [a]: 'AAA', 'p1/x.jpg': null }), O);
    check('one photo that will not download is a warning, not a failure', [m4.bucket.files, m4.bucket.failed, m4.warnings.length], [1, ['p1/x.jpg'], 1]);
    const c5 = fake(T); c5.listBucket = async () => { throw new Error('no'); };
    check('a bucket that cannot be listed is a warning', (await run(root, '2027-01-05', c5, O)).warnings.length, 1);
    const many = {}; for (let i = 0; i < 20; i++) many['p/' + i + '.jpg'] = 'x';
    await run(root, '2027-01-06', fake(T, many), O);
    await run(root, '2027-01-07', fake(T), { bucket: null });
    const m8 = await run(root, '2027-01-08', fake(T, {}), { bucket: 'property-photos', previousDir: path.join(root, night('2027-01-06')) });
    check('a photo folder that has emptied is flagged', m8.flagged, ['The photo folder']);
  }
}

/* a wiped table, a run after midnight, a restart before the copy, a run stopped half way */
async function nightsAfter() {
  {
    const root = tmp(), T = n => ({ properties: rows(n), todos: [] });
    const go = (d, n) => run(root, d, fake(T(n)));
    await go('2027-01-01', 100);
    const seen = [];
    for (const [d, n] of [['02', 0], ['03', 0], ['04', 3], ['05', 30]]) seen.push((await go('2027-01-' + d, n)).flagged.length);
    check('a wiped table warns every night until the rows are back', seen, [1, 1, 1, 1]);
    check('… and stops when they are', (await go('2027-01-06', 60)).warnings, []);
    await go('2027-01-07', 0);
    const said = B.accept(root, new Date(2027, 0, 7, 9));
    check('--accept says what was accepted, in a dated note', [/properties had 60 and now has 0/.test(said[0]), fs.existsSync(path.join(root, 'backup-accepted-2027-01-07.json'))], [true, true]);
    check('after it the warning stops', [(await go('2027-01-08', 0)).warnings, (await go('2027-01-09', 0)).warnings], [[], []]);
    check('with nothing lost there is nothing to accept', /nothing to accept/.test(B.accept(root, new Date(2027, 0, 9, 9))[0]), true);
    const q = tmp(), Q = n => run(q, '2027-01-0' + n, fake({ piece_requests: n === 1 ? rows(10) : [] }), { tables: ['piece_requests'] });
    await Q(1);
    check('the request queue emptying is normal', (await Q(2)).flagged, []);
    const w = tmp(), W = (n, k) => run(w, '2027-01-0' + n, fake({ piece_ask_presses: rows(k) }), { tables: ['piece_ask_presses'] });
    await W(1, 40);
    check('request presses over 30 days old going is normal, some or all of them', [(await W(2, 8)).flagged, (await W(3, 0)).flagged], [[], []]);
  }
  {
    const root = tmp(), ex = path.join(root, 'exports'), dest = path.join(root, 'My Drive', 'B'), home = keyHome();
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    const N = d => ({ client: fake({ properties: rows(3) }), outDir: path.join(ex, night(d)), tables: ['properties'], copyTo: dest, home, docsDir: path.join(root, 'docs'), log: () => {} });
    const names = () => fs.readdirSync(dest).map(f => f.slice(21, 31)).sort();
    await B.nightly(N('2027-01-06'));                       // the catch-up at 00:10
    const file = path.join(ex, night('2027-01-06'), 'manifest.json'), before = fs.readFileSync(file, 'utf8');
    const again = await B.nightly(Object.assign(N('2027-01-06'), { client: fake({}) }));   // 02:30
    check('a second run on a date is fine and leaves the finished one as it was', [again.ok, again.rows, fs.readFileSync(file, 'utf8') === before, names()], [true, 3, true, ['2027-01-06']]);

    await B.backup({ client: fake({ properties: rows(4) }), outDir: path.join(ex, night('2027-01-07')), tables: ['properties'] });   // stopped before the copy
    await B.nightly(N('2027-01-08'));
    check('a copy a restart skipped is made the next night', names(), ['2027-01-06', '2027-01-07', '2027-01-08']);

    await B.backup({ client: fake({ properties: rows(9) }), outDir: path.join(ex, night('2028-01-01')), tables: ['properties'] });
    const r = await B.nightly(N('2027-01-09'));
    check('a folder dated in the future is not copied and not removed', [path.basename(r.copy.where), fs.existsSync(path.join(ex, night('2028-01-01')))], ['GVC Workspace backup 2027-01-09.gvcbackup', true]);
    for (let i = 0; i < 3; i++) await C.copyOff({ exportsDir: ex, dest, home, now: new Date(2027, 0, 25 + i) });
    check('repeats of one night make one copy, under its own date', names(), ['2027-01-06', '2027-01-07', '2027-01-08', '2027-01-09']);

    const k = JSON.parse(fs.readFileSync(path.join(home, 'backup-key.json'))), raw = Buffer.from(k.publicKey, 'base64');
    raw[3] ^= 1; k.publicKey = raw.toString('base64');
    write(path.join(home, 'backup-key.json'), JSON.stringify(k));
    const bad = await B.nightly(N('2027-01-10'));
    check('a key changed by one bit makes no copy, with a warning', [bad.copy.ok, bad.copy.off, /does not read/.test(bad.warnings.join(' ')), names().length], [false, false, true, 4]);

    for (let i = 0; i < 45; i++) await thrown(() => B.nightly(Object.assign(N(new Date(Date.UTC(2027, 1, 1 + i)).toISOString().slice(0, 10)), { client: fake({}), copyTo: null })));
    check('failing nights are limited too', fs.readdirSync(ex).filter(f => f.startsWith('supabase-nightly') && f < night('2028')).length, 40);
  }
  {
    const ex = tmp(), out = path.join(ex, night('2027-01-02')), gone = 'p/' + named('GONE'), kept = 'p/' + named('KEPT');
    write(path.join(out, 'files', gone), 'GONE');
    const m = await B.backup({ client: fake({}, { [kept]: 'KEPT' }), outDir: out, tables: [], bucket: 'property-photos' });
    check('a half-done folder\'s old photos are cleared first', [m.bucket.files, fs.existsSync(path.join(out, 'files', gone)), fs.existsSync(path.join(out, 'files', kept))], [1, false, true]);
  }
  check('the notes and the script say what to install first', [/cd scripts[\s\S]*npm install/.test(B.README), /cd scripts[\s\S]*npm install/.test(fs.readFileSync(path.join(__dirname, 'restore-backup.js'), 'utf8'))], [true, true]);
}

function keeping() {
  const days = (from, n) => Array.from({ length: n }, (_, i) => night(new Date(Date.parse(from) + i * 864e5).toISOString().slice(0, 10)));
  const left = (names, s) => { const gone = new Set(B.toRemove(names, s)); return names.filter(n => !gone.has(n)); };
  check('14 or fewer: nothing goes', B.toRemove(days('2027-03-01', 14)), []);
  check('the 15th night keeps the first of the month and the newest 14', B.toRemove(days('2027-03-01', 16)), [night('2027-03-02')]);
  const year = days('2027-01-05', 500), kept = left(year);
  const firsts = kept.slice(0, -14);
  check('over a long run: 14 nights and the first of each of the other months', [kept.slice(-14), firsts.length, firsts[0], firsts.every(n => /-01$/.test(n))],
    [year.slice(-14), 12, night('2027-06-01'), true]);
  const gaps = [night('2026-01-15'), night('2026-04-20'), night('2026-04-21'), night('2026-09-02'), ...days('2027-02-10', 20)];
  check('gaps: a month\'s first is the first it has', left(gaps).slice(0, 5), [night('2026-01-15'), night('2026-04-20'), night('2026-09-02'), night('2027-02-10'), night('2027-02-16')]);

  const d = days('2027-03-01', 30);
  check('a future folder is left alone and counts for nothing', B.toRemove(d.concat(night('2028-01-01')), { today: '2027-03-30' }), B.toRemove(d));
  check('a flagged newest: nothing is removed', B.toRemove(d, { flagged: [d[29]] }), []);
  check('an unfinished newest: nothing is removed', B.toRemove(d, { unfinished: [d[29]] }), []);
  check('a flagged one stays, with the good one before it', [left(d, { flagged: [d[5]] }).includes(d[4]), left(d, { flagged: [d[5]] }).includes(d[5])], [true, true]);
  const run = d.slice(5, 9);
  check('a run of flagged ones keeps the good one before the run', left(d, { flagged: run }).includes(d[4]), true);
  const fails = d.slice(16, 29);
  check('failed nights take no place among the 14', left(d, { unfinished: fails }).filter(n => fails.indexOf(n) === -1).length >= 14, true);
  check('old unfinished folders are cleared', B.toRemove(d, { unfinished: [d[1]] }).includes(d[1]), true);
  check('a month whose first failed keeps its first good one', left(d, { unfinished: [d[0]] })[0], d[1]);

  const odd = ['supabase-backup-2026-01-01', 'supabase-backup-2026-12-10-1635-before-history-import', 'supabase-nightly-2026-1-01', night('2026-01-01') + '-copy',
    night('2026-01-01') + '\n', 'x/' + night('2026-01-01'), night('2026-01-01') + '/..', 'facts-backup', '..', '.', '', 'docs', null, 7];
  check('odd names are never returned', B.toRemove(odd.concat(d)).filter(n => !/^supabase-nightly-\d{4}-\d{2}-\d{2}$/.test(n)), []);
  check('odd names do not count as nights', B.toRemove(odd.concat(days('2027-03-01', 14))), []);

  /* many made-up histories */
  let seed = 7, wrong = 0;
  const rnd = n => { seed = (seed * 48271) % 2147483647; return seed % n; };
  for (let t = 0; t < 300; t++) {
    const names = days('2025-01-01', 800).filter(() => !rnd(1 + t % 9)).concat(odd);
    const s = { flagged: names.filter(() => !rnd(40)), unfinished: names.filter(() => !rnd(15)) };
    const gone = B.toRemove(names, s), after = names.filter(n => gone.indexOf(n) === -1);
    const good = names.filter(n => typeof n === 'string' && /^supabase-nightly-\d{4}-\d{2}-\d{2}$/.test(n) && !s.flagged.includes(n) && !s.unfinished.includes(n)).sort();
    if (!good.slice(-14).every(n => after.includes(n))) wrong++;
    let left2 = after, more;   // a flagged one taken by the limit frees the good one before it, the next time
    do { more = new Set(B.toRemove(left2, s)); left2 = left2.filter(n => !more.has(n)); } while (more.size);
    if (!good.slice(-14).every(n => left2.includes(n))) wrong++;
    if (gone.length && after.filter(n => /^supabase-nightly-\d{4}-\d{2}-\d{2}$/.test(n)).length < 14) wrong++;
  }
  check('300 made-up histories: the newest 14 good ones stay, however often it runs', wrong, 0);

  /* every night failing, or flagged, for a year: the folders stop at 40 */
  for (const kind of ['unfinished', 'flagged']) {
    let have = []; const bad = [];
    for (const [i, n] of days('2027-01-01', 400).entries()) {
      have.push(n); if (i >= 20) bad.push(n);
      const gone = new Set(B.toRemove(have, { [kind]: bad })); have = have.filter(x => !gone.has(x));
    }
    check('380 ' + kind + ' nights: 40 folders, with the newest good one and the first of the month', [have.length, have.includes(night('2027-01-20')), have.includes(night('2027-01-01')), have[have.length - 1]],
      [40, true, true, night('2028-02-04')]);
  }
}

async function theNight() {
  const root = tmp(), exportsDir = path.join(root, 'exports'), docs = path.join(root, 'docs'), drive = path.join(root, 'drive', 'My Drive');
  const dest = path.join(drive, 'GVC Workspace Backups');
  fs.mkdirSync(drive, { recursive: true });
  const T = { properties: rows(30), todos: rows(2) };
  const P = { ['p1/' + named('AAA')]: 'AAA' };
  for (let i = 1; i <= 16; i++) write(path.join(exportsDir, night('2027-03-' + String(i).padStart(2, '0')), 'manifest.json'), '{"tables":{"properties":30}}');
  write(path.join(exportsDir, 'supabase-backup-2027-01-01', 'manifest.json'), '{"tables":{}}');
  write(path.join(docs, 'plan.md'), 'a plan '.repeat(200));
  write(path.join(docs, 'sub', 'Café – 5th.txt'), 'accents');
  write(path.join(docs, 'gvc-before-heading-tokens.css'), 'body{}');
  const SECRETS = ['config.json', 'fub.json', 'google-oauth.json', '.env', 'server.pem', 'api-key.txt', 'Passwords.md', 'token.json'];
  SECRETS.forEach(f => write(path.join(docs, 'sub', f), 'SECRET'));
  write(path.join(root, '.gvc-helper', 'note.txt'), 'SECRET');
  fs.symlinkSync(path.join(root, '.gvc-helper'), path.join(docs, 'linked'), 'junction');
  write(path.join(dest, 'my own.zip'), 'mine');
  write(path.join(dest, 'GVC Workspace backup 2026-01-02 (1).gvcbackup'), 'mine');
  for (let i = 1; i <= 20; i++) write(path.join(dest, 'GVC Workspace backup 2027-02-' + String(i).padStart(2, '0') + '.gvcbackup'), 'old');

  const home = keyHome(), said = [];
  const O = { exportsDir, docsDir: docs, copyTo: dest, home, tables: ['properties', 'todos'], log: t => said.push(t) };
  write(path.join(dest, 'GVC Workspace backup 2026-12-31.gvcbackup.tmp'), 'half');
  const r = await B.nightly(Object.assign({ client: fake(T, P), outDir: path.join(exportsDir, night('2027-03-17')) }, O, { exportsDir: undefined }));
  check('the nightly\'s answer', [r.ok, r.warnings, r.tables, r.rows, r.files, r.copy.ok, r.copy.error], [true, [], 2, 32, 1, true, null]);
  check('the copy is named for the night it holds', path.basename(r.copy.where), 'GVC Workspace backup 2027-03-17.gvcbackup');
  check('old nights cleared; the hand-made backup is left', [r.removed, fs.existsSync(path.join(exportsDir, night('2027-03-01'))), fs.existsSync(path.join(exportsDir, 'supabase-backup-2027-01-01'))],
    [[night('2027-03-02'), night('2027-03-03')], true, true]);

  const made = fs.readdirSync(dest);
  check('the copy is one finished encrypted file, and the half-written one is gone', [/^GVC Workspace backup \d{4}-\d{2}-\d{2}\.gvcbackup$/.test(path.basename(r.copy.where)), made.some(f => /tmp$/.test(f))], [true, false]);
  const plain = R.openCopy(fs.readFileSync(r.copy.where), keys());
  const inside = C.readZip(plain), names = inside.map(e => e.name).sort();
  check('it holds tonight\'s backup, the photo and the docs, and no secret', names, ['backup/README.txt', 'backup/files/p1/' + named('AAA'), 'backup/manifest.json', 'backup/properties.json',
    'backup/todos.json', 'docs/gvc-before-heading-tokens.css', 'docs/plan.md', 'docs/sub/Café – 5th.txt']);
  check('nothing secret is in any file', inside.some(e => e.data.toString() === 'SECRET'), false);
  check('the files read back as they were', inside.find(e => e.name === 'docs/plan.md').data.toString(), 'a plan '.repeat(200));
  const winTar = 'C:\\Windows\\System32\\tar.exe';
  if (fs.existsSync(winTar)) {
    const z = path.join(tmp(), 'opened.zip'); write(z, plain);
    check('the zip inside is an ordinary one Windows lists', execFileSync(winTar, ['-tf', z], { encoding: 'utf8' }).split('\n').filter(Boolean).length, names.length);
  }
  const phrases = [PHRASE, PHRASE.replace(/-/g, '')];
  const seen = JSON.stringify([r, said]) + fs.readFileSync(path.join(home, 'backup-key.json'), 'utf8');
  check('the phrase is not in the key file, the answer or the log', phrases.some(p => seen.includes(p)), false);

  /* the copies' own keeping: today's date is after the made-up February ones */
  const c = await C.copyOff({ exportsDir, docsDir: docs, dest, home, now: new Date(2027, 2, 17, 2, 30) });
  const after = fs.readdirSync(dest).sort();
  const feb = n => after.includes('GVC Workspace backup 2027-02-' + n + '.gvcbackup');
  check('only our own exact names are removed', [after.includes('my own.zip'), after.includes('GVC Workspace backup 2026-01-02 (1).gvcbackup'), c.ok, feb('01'), feb('02')],
    [true, true, true, true, false]);
  check('14 newest and a first of each month remain', after.filter(f => /^GVC Workspace backup \d{4}-\d{2}-\d{2}\.gvcbackup$/.test(f)).length <= 14 + 3, true);

  /* Google Drive can show a new file cut short for a moment: looked at again, and only a file that stays wrong is a failure */
  const reads = fs.promises.readFile, late = path.join(root, 'drive', 'My Drive', 'Late');
  const copyWhen = async wrong => {
    let looks = 0;
    fs.promises.readFile = async (f, ...a) => { const b = await reads(f, ...a); return /\.gvcbackup\.tmp$/.test(String(f)) ? wrong(b, ++looks) : b; };
    try { const x = await C.copyOff({ exportsDir, docsDir: docs, dest: late, home, now: new Date(2027, 2, 17, 2, 30), waits: [0, 1, 1] }); return [x.ok, x.error, looks, fs.readdirSync(late).filter(f => /\.gvcbackup$/.test(f)).length]; }
    finally { fs.promises.readFile = reads; }
  };
  const NOT = 'The file on Drive is not what was written.';
  const damaged = b => { const c = Buffer.from(b); c[c.length >> 1] ^= 1; return c; };
  check('a copy that stays short is a failure, and none is left as finished', await copyWhen(b => b.subarray(0, b.length - 100)), [false, NOT, 3, 0]);
  check('so is one the right length with one bit wrong', await copyWhen(damaged), [false, NOT, 3, 0]);
  check('a copy that reads short at first and whole a moment later is good', await copyWhen((b, n) => n % 3 ? b.subarray(0, b.length - 100) : b), [true, null, 6, 2]);
  check('and what is there opens', C.readZip(R.openCopy(fs.readFileSync(path.join(late, 'GVC Workspace backup 2027-03-17.gvcbackup')), keys())).length, names.length);

  /* refusals: a result, never a throw */
  const no = async d => { const x = await C.copyOff({ exportsDir, docsDir: docs, dest: d, home }); return [x.ok, !!x.error]; };
  check('a shared drive is refused', [await no(path.join(root, 'Shared drives', 'x')), await no('G:\\Shared drives\\GVC'), await no(path.join(root, 'SHARED DRIVES'))], [[false, true], [false, true], [false, true]]);
  check('nothing made on the shared drive', fs.existsSync(path.join(root, 'Shared drives')), false);
  check('a drive that is not there is a plain failure', await no(path.join(root, 'no-drive', 'My Drive', 'Backups')), [false, true]);
  check('the helper\'s own folder is refused', await no(path.join(root, '.gvc-helper', 'x')), [false, true]);

  const bad = await B.nightly(Object.assign({ client: fake(T, P), outDir: path.join(exportsDir, night('2027-03-18')) }, O, { copyTo: path.join(root, 'no-drive', 'My Drive', 'B') }));
  check('a copy that fails leaves the nightly good, with a warning', [bad.ok, bad.copy.ok, bad.warnings.length, /copy to Google Drive was not made/.test(bad.warnings[0])], [true, false, 1, true]);

  const before = fs.readdirSync(exportsDir).length;
  const flagged = await B.nightly(Object.assign({ client: fake({ properties: [], todos: rows(2) }, P), outDir: path.join(exportsDir, night('2027-03-19')) }, O, { copyTo: null }));
  check('a flagged night is shown and removes nothing', [flagged.ok, flagged.warnings.length, flagged.removed, fs.readdirSync(exportsDir).length, flagged.copy], [true, 1, [], before + 1, null]);

  const drive0 = fs.readdirSync(dest).sort();
  const msg = await thrown(() => B.nightly(Object.assign({ client: fake({ todos: [] }, P), outDir: path.join(exportsDir, night('2027-03-20')) }, O)));
  check('a failed night throws, says no copy was made, and writes none', [/does not exist/.test(msg), /No new copy/.test(msg), fs.readdirSync(dest).sort()], [true, true, drive0]);
}

/* the phrase, the key, and the file on Drive */
async function encrypted() {
  check('a phrase is 8 groups of 4 with no look-alikes, and never the same twice', [/^([2-9A-HJKMNP-TV-Z]{4}-){7}[2-9A-HJKMNP-TV-Z]{4}$/.test(PHRASE), R.makePhrase() !== R.makePhrase(), 28 * Math.log2(R.ALPHABET.length) >= 128], [true, true, true]);
  check('it can be typed in lower case with spaces', R.readPhrase(' ' + PHRASE.toLowerCase().replace(/-/g, ' ')), PHRASE.replace(/-/g, ''));
  let slips = 0;
  const bare = PHRASE.replace(/-/g, '');
  for (let i = 0; i < 32; i++) { try { R.readPhrase(bare.slice(0, i) + (bare[i] === 'A' ? 'B' : 'A') + bare.slice(i + 1)); slips++; } catch (e) { /* caught */ } }
  check('a wrong character anywhere is caught as a typo', slips, 0);

  /* backup-key.js */
  const session = (answers) => { const out = []; let phrase = '', cleared = 0; return { out, get phrase() { return phrase; }, get cleared() { return cleared; },
    say: t => { out.push(t); const m = /^    (\S{39})\n$/.exec(t); if (m) phrase = m[1]; }, ask: async () => answers.shift()(phrase), clear: () => { cleared++; } }; };
  const home = tmp(), file = path.join(home, 'backup-key.json');
  const wrong = session([() => '', () => 'nope', () => R.makePhrase(), () => '']);
  check('typed back wrong three times: nothing is saved', [await K.makeKey(Object.assign({ home }, wrong)), fs.existsSync(file)], [false, false]);
  const first = session([() => '', p => p.slice(1), p => p.toLowerCase()]);
  check('typed back right: the key is saved, after the screen is cleared', [await K.makeKey(Object.assign({ home }, first)), fs.existsSync(file), first.cleared], [true, true, 2]);
  const saved = fs.readFileSync(file, 'utf8');
  check('the file holds the public key of that phrase and nothing secret', [Object.keys(JSON.parse(saved)).sort(), C.publicKey(home).equals(R.keysFrom(first.phrase).publicRaw), saved.includes(first.phrase) || saved.includes(first.phrase.replace(/-/g, ''))],
    [['id', 'made', 'publicKey', 'version'], true, false]);
  check('nothing else was written beside it', fs.readdirSync(home), ['backup-key.json']);
  const again = session([]);
  check('a second run refuses and says about the older phrase', [await K.makeKey(Object.assign({ home }, again)), again.phrase, /older phrase/.test(again.out.join(' ')), fs.readFileSync(file, 'utf8') === saved], [false, '', true, true]);
  const fresh = session([() => '', p => p]);
  check('--replace makes a new one and says older copies need the older phrase', [await K.makeKey(Object.assign({ home, replace: true }, fresh)), fs.readFileSync(file, 'utf8') !== saved, /older phrase/.test(fresh.out.join(' '))], [true, true, true]);
  const cli = (script, args, input) => { try { return { code: 0, out: execFileSync(process.execPath, [script].concat(args), { encoding: 'utf8', input }) }; } catch (e) { return { code: e.status, out: e.stdout }; } };
  const piped = cli(path.join(__dirname, '..', 'helper', 'backup-key.js'), [], '');
  check('outside a terminal it makes no phrase', [piped.code, /in a terminal/.test(piped.out), /[2-9A-Z]{4}-[2-9A-Z]{4}-/.test(piped.out)], [1, true, false]);

  /* the copy: a marker in a stored file and in a name would show in a plain zip */
  const root = tmp(), exportsDir = path.join(root, 'exports'), dest = path.join(root, 'My Drive', 'Backups'), empty = tmp(), scratch = tmp();
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const MARK = 'MARKER-7f3a9c';
  write(path.join(exportsDir, night('2027-01-05'), 'manifest.json'), '{"tables":{}}');
  write(path.join(exportsDir, night('2027-01-05'), 'files', MARK + '.jpg'), MARK.repeat(50));
  const O = { exportsDir, dest, docsDir: path.join(root, 'docs'), now: new Date(2027, 0, 5, 3) };
  const off = await C.copyOff(Object.assign({ home: empty }, O));
  check('no key: no copy, plainly off', [off.ok, off.off, /recovery phrase has not been made/.test(off.error), fs.existsSync(dest)], [false, true, true, false]);
  const quiet = await B.nightly({ client: fake({ properties: [] }), outDir: path.join(exportsDir, night('2027-01-06')), tables: ['properties'], copyTo: dest, home: empty, log: () => {} });
  check('no key: the nightly has no warning about it', [quiet.ok, quiet.warnings, quiet.copy.ok, quiet.copy.off], [true, [], false, true]);
  write(path.join(empty, 'backup-key.json'), 'not json');
  const bad = await C.copyOff(Object.assign({ home: empty }, O));
  check('a damaged key file is a failure, not "off"', [bad.ok, bad.off, /does not read/.test(bad.error)], [false, false, true]);

  fs.rmSync(path.join(exportsDir, night('2027-01-06')), { recursive: true, force: true });
  const home2 = keyHome();
  const was = [process.env.TEMP, process.env.TMP, process.env.TMPDIR];
  process.env.TEMP = process.env.TMP = process.env.TMPDIR = scratch;
  const r = await C.copyOff(Object.assign({ home: home2 }, O));
  ["TEMP", "TMP", "TMPDIR"].forEach((k, i) => { if (was[i] === undefined) delete process.env[k]; else process.env[k] = was[i]; });
  check('the copy is made under its plain name', [r.ok, r.off, path.basename(r.where)], [true, false, 'GVC Workspace backup 2027-01-05.gvcbackup']);
  const sealed = fs.readFileSync(r.where);
  check('no plain bytes on the destination, and nothing left in temp', [sealed.includes(MARK), sealed.includes('manifest.json'), fs.readdirSync(dest), fs.readdirSync(scratch)], [false, false, [path.basename(r.where)], []]);

  /* opening it: by a lone copy of the one script, as on a new PC */
  const alone = path.join(tmp(), 'restore-backup.js');
  fs.copyFileSync(path.join(__dirname, 'restore-backup.js'), alone);
  const to = path.join(tmp(), 'opened');
  const good = cli(alone, ['--open', r.where, '--to', to], PHRASE + '\n');
  check('that script alone opens it, and the files are as they were', [good.code, /Unpacked 2 files/.test(good.out), fs.readFileSync(path.join(to, 'backup', 'files', MARK + '.jpg'), 'utf8') === MARK.repeat(50), good.out.includes(PHRASE)], [0, true, true, false]);
  const full = cli(alone, ['--open', r.where, '--to', to], PHRASE);
  check('it will not unpack over things', [full.code, /already has things/.test(full.out)], [1, true]);
  const nothing = (file, input) => { const t = path.join(tmp(), 'no'); const x = cli(alone, ['--open', file, '--to', t], input); return { out: x.out, ok: x.code === 1 && /NOT OPENED/.test(x.out) && !fs.existsSync(t) }; };
  const other = nothing(r.where, R.makePhrase());
  check('a wrong phrase is refused in plain words', [other.ok, /does not open this file/.test(other.out)], [true, true]);
  check('a mistyped phrase is called a typo', /typo|groups of 4|never has/.test(nothing(r.where, PHRASE.slice(0, -1)).out), true);

  /* every way the file can be damaged, checked in this process (the key is already derived) */
  const why = buf => { try { R.openCopy(buf, keys()); return 'OPENED'; } catch (e) { return e.message; } };
  const flip = i => { const b = Buffer.from(sealed); b[i] ^= 1; return b; };
  const at = { 'the name': 0, 'the version': 9, 'the fresh key': 20, 'the top bit of the fresh key': 41, 'the key id': 45, 'the nonce': 55, 'the length': 69, 'the body': 200, 'the tag': sealed.length - 1 };
  Object.keys(at).forEach(k => check('one bit flipped in ' + k + ' is refused', /changed|damaged|cut short/.test(why(flip(at[k]))), true));
  const top = Buffer.from(sealed); top[41] ^= 0x80;
  check('a header change that leaves the key agreement the same is still refused', /changed/.test(why(top)), true);
  check('a cut file says so', [sealed.length - 1, sealed.length - 16, 200, 80, 40].map(n => /cut short/.test(why(sealed.subarray(0, n)))), [true, true, true, true, true]);
  check('bytes added at the end are refused', /changed/.test(why(Buffer.concat([sealed, Buffer.from('x')]))), true);
  const cut = path.join(tmp(), 'cut.gvcbackup'); write(cut, sealed.subarray(0, sealed.length - 40));
  check('the script says a cut file is cut short', /cut short/.test(nothing(cut, PHRASE).out), true);

  /* a file that was sealed properly but names a path outside the folder */
  const evil = names => { const f = path.join(tmp(), 'evil.gvcbackup'); write(f, R.sealCopy(C.makeZip(names.map(name => ({ name, data: Buffer.from('out') }))), keys().publicRaw)); return f; };
  for (const name of ['../out.txt', 'backup/../../out.txt', '/abs.txt', 'C:/x.txt', 'a\\..\\b.txt', 'backup//x']) {
    const t = path.join(tmp(), 'in', 'to');
    let msg = ''; try { R.unpack(evil(['ok.txt', name]), PHRASE, t); } catch (e) { msg = e.message; }
    check('unsafe path refused, nothing written: ' + JSON.stringify(name), [/not safe to unpack/.test(msg), fs.existsSync(t)], [true, false]);
  }
  const odd = ['files/aux.jpg', 'files/nul.png', 'files/con.pdf', 'docs/x. ', 'docs/a?b', 'OK.TXT'], t = path.join(tmp(), 'odd');
  const o = R.unpack(evil(['ok.txt'].concat(odd)), PHRASE, t);
  check('names Windows cannot hold are left out and named; the rest is unpacked', [o.files, o.skipped, fs.readdirSync(t)], [1, odd, ['ok.txt']]);
}

/* made-up rows written by a real database, so they have the shape the REST API gives */
async function restore() {
  const db = await R.open();
  const one = async (sql, p) => (await db.query(sql, p)).rows[0];
  const dev = await one("insert into public.developments (slug, label) values ('made-up-dev', 'Made Up Dev') returning id");
  const pitch = await one("insert into public.pitches (slug, label) values ('made-up-pitch', 'Made Up Pitch') returning id");
  const prop = await one("insert into public.properties (slug, label, from_pitch_id) values ('made-up-home', 'Made Up $r$ \"Home\" \\ ü', $1) returning id", [pitch.id]);
  await db.query('update public.pitches set won_property_id = $1 where id = $2', [prop.id, pitch.id]);
  const file = 'p/' + named('AAA');
  await db.query("insert into public.photos (property_id, hash, path) values ($1, 'h', $2)", [prop.id, file]);
  await db.query("insert into public.changes (property_id, source) values ($1, 'Matt')", [prop.id]);
  await db.query("insert into public.todos (body) values ('made up')");
  const data = {};
  for (const t of ['developments', 'pitches', 'properties', 'photos', 'changes', 'todos', 'members']) {
    data[t] = (await db.query('select to_jsonb(x)::text j from public.' + t + ' x')).rows.map(r => JSON.parse(r.j));
  }
  await db.close();
  check('made-up rows to restore', [!!dev.id, data.properties.length, data.members.length > 0], [true, 1, true]);

  const folder = () => {
    const dir = tmp(), tables = {};
    Object.keys(data).forEach(t => { tables[t] = data[t].length; write(path.join(dir, t + '.json'), JSON.stringify(data[t])); });
    tables.pipeline_to_come = 'not created yet';
    write(path.join(dir, 'files', file), 'AAA');
    write(path.join(dir, 'manifest.json'), JSON.stringify({ tables, bucket: { name: 'property-photos', files: 1 } }));
    return dir;
  };
  const good = folder();
  const ok = await R.check(good);
  check('tables that point at each other restore, rows equal', [ok.ok, ok.error, ok.tables.length, ok.tables.filter(t => !t.ok).length, ok.again, ok.photos.ok], [true, null, 7, 0, 'stopped', true]);

  const cli = (...a) => { try { return { code: 0, out: execFileSync(process.execPath, [path.join(__dirname, 'restore-backup.js')].concat(a), { encoding: 'utf8' }) }; } catch (e) { return { code: e.status, out: e.stdout }; } };
  const sqlFile = path.join(tmp(), 'restore.sql');
  check('writes the SQL file, one transaction', [cli(good, sqlFile).code, /^\\set ON_ERROR_STOP on\nbegin;[\s\S]*\ncommit;\n$/.test(fs.readFileSync(sqlFile, 'utf8'))], [0, true]);
  check('it never overwrites a file', cli(good, sqlFile).code, 1);

  const orphan = folder();
  write(path.join(orphan, 'photos.json'), JSON.stringify([Object.assign({}, data.photos[0], { property_id: '00000000-0000-0000-0000-000000000000' })]));
  fs.rmSync(path.join(orphan, 'files', file));
  const res = cli(orphan, '--check');
  check('a row pointing at nothing fails the check, and no value is printed', [res.code, /RESULT: FAIL|loaded nothing/.test(res.out), /00000000-0000|Made Up/.test(res.out)], [1, true, false]);

  const extra = folder();
  write(path.join(extra, 'todos.json'), JSON.stringify([Object.assign({ a_column_since_dropped: 1 }, data.todos[0])]));
  fs.rmSync(path.join(extra, 'files', file));
  const x = await R.check(extra);
  check('a column the database has no place for, and a missing photo, fail', [x.ok, x.tables.filter(t => !t.ok).map(t => t.table), x.photos.ok], [false, ['todos'], false]);
  const unfinished = folder(); fs.rmSync(path.join(unfinished, 'manifest.json'));
  check('an unfinished backup is refused', /never finished/.test(await thrown(() => R.check(unfinished))), true);
}

/* the accounts table (comments and assigning) is not there until its migration has run, and the backup is taken just before it */
async function beforeItsTable() {
  const { TABLES } = require('../helper/backup.js'), root = tmp();
  check('the accounts table is backed up', TABLES.includes('asana_users'), true);
  const first = await run(root, '2027-02-01', fake({ properties: rows(3) }), { tables: ['properties', 'asana_users'] });
  const second = await run(root, '2027-02-02', fake({ properties: rows(3) }), { tables: ['properties', 'asana_users'] });
  check('a backup from before the table was made does not fail, night after night', [first.tables.asana_users, second.tables.asana_users, first.warnings.concat(second.warnings)], ['not created yet', 'not created yet', []]);
}

(async () => {
  if (part(1)) { await beforeItsTable(); await backups(); await nightsAfter(); keeping(); await theNight(); }
  if (part(2)) await restore();
  if (part(3)) await encrypted();
  temps.forEach(d => { try { fs.rmSync(d, { recursive: true, force: true }); } catch (e) { /* temp */ } });
  if (failures.length) {
    console.log(pass + ' passed, ' + failures.length + ' failed\n');
    failures.forEach(f => console.log('  FAIL ' + f));
    process.exit(1);
  }
  console.log(pass + ' passed');
})().catch(e => { console.log(e.stack); process.exit(1); });
