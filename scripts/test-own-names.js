/* Every name the workspace gives a file, for each kind of piece in New York, New Jersey and Florida, against the private-name check: an older
   version of our own must go to Archive when a new one is made, and a file a person adds must be one the page may show again. "Seller Package"
   once read as private papers, so older packages stayed where they were and nothing was said (2027-01-01).
   Plain Node:  node scripts/test-own-names.js   Every address here is made up. */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const { PIECES } = require('../helper/pieces.js'), { outputName } = require('../helper/pdf/name.js'), { plan } = require('../helper/pdf/archive.js');
const { labelAllowed } = require('../helper/piece.js'), M = require('../assets/js/file-marks.js'), N = require('../assets/js/naming.js'), { hasPaperworkWord } = require('../assets/js/drive-rules.js');
let pass = 0; const bad = [];
const check = (n, got, want) => { const g = JSON.stringify(got), w = JSON.stringify(want); if (g === w) pass++; else bad.push(n + '\n      expected ' + w + '\n      got      ' + g); };

/* the ways a home is written: as its core holds it, and as naming.js writes it. An address may hold a word that reads as private */
const HOMES = [
  ['NYC', { street: '200 East 57th Street', unit: '17A' }], ['NYC', { street: '1050 Fifth Avenue', unit: 'PHB' }], ['NYC', { street: '404 Park Avenue South', unit: '6A' }, { rental: true }], ['NYC', { street: '347 West Broadway', unit: '6' }],
  ['NJ', { street: '401 Brown Street' }], ['NJ', { street: '315 Forman Avenue', house: '1' }], ['NJ', { street: '84 Diane Drive' }, { rental: true }], ['NJ', { street: '12 Sellers Lane' }], ['NJ', { street: '9 Survey Road', unit: '2' }], ['NJ', { street: '510 Deal Lake Drive', unit: '5J' }],
  ['FL', { street: '200 East Boca Raton Road', unit: 'B' }], ['FL', { street: '801 Bond Way' }], ['FL', { street: '33 Trust Boulevard', unit: '204' }, { rental: true }]
].map(([market, parts, o]) => ({ market, core: { address: parts.street, unit: parts.unit }, rule: N.nameOf(parts, market, o || {}) }));
const clean = s => N.baseName(s).replace(/ - /g, ' ');
check('all three markets, every one named', [[...new Set(HOMES.map(h => h.market))], HOMES.filter(h => !h.rule).length], [['NYC', 'NJ', 'FL'], 0]);

/* ---------- what the app made before goes to Archive ---------- */
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-own-names-')), old = new Date(Date.now() - 86400000);
try {
  for (const tool of Object.keys(PIECES)) {
    const spec = PIECES[tool], stays = [], bare = [];
    HOMES.forEach((h, i) => {
      [[h.core.address, h.core.unit].filter(Boolean).join(' '), clean(h.rule)].forEach((label, j) => {
        const dir = path.join(root, tool + i + j, spec.make); fs.mkdirSync(dir, { recursive: true });
        const first = outputName(spec.prefix, label, '2026-11-01', [], spec.ext), names = [first, outputName(spec.prefix, label, '2026-11-01', [first], spec.ext)];
        names.forEach(n => { fs.writeFileSync(path.join(dir, n), 'x'); fs.utimesSync(path.join(dir, n), old, old); });
        const drive = 'GVC - New Jersey/1. Residential Sales/1. Resale/Town/' + h.core.address;
        const outputs = names.map(n => { const st = fs.statSync(path.join(dir, n)); return { via: 'helper', path: spec.make + '/' + n, size: st.size, modified: st.mtime.toISOString() }; });
        const go = outputs => plan({ jobAbs: path.dirname(dir), dir, keep: path.join(dir, 'new'), before: Date.now(), spec, tool, home: { address: h.core.address, unit: h.core.unit, label }, outputs, allowed: n => labelAllowed(n, drive) }).move;
        const kept = go(outputs), alone = go([]);
        names.filter(n => kept.indexOf(n) === -1).forEach(n => stays.push(n));
        // with no record (saved by hand under our name): all but those at an address with a paperwork word, which only a record can clear
        names.filter(n => alone.indexOf(n) === -1 && !hasPaperworkWord(n)).forEach(n => bare.push(n));
      });
    });
    check(tool + ': every older one of ours goes to Archive', stays, []);
    check(tool + ': the same with no record of it', bare, []);
  }
} finally { fs.rmSync(root, { recursive: true, force: true }); }

/* ---------- what a person adds can be listed again ---------- */
for (const tool of Object.keys(M.PIECES)) {
  const hidden = [], sets = [['a.pdf'], ['a.ai', 'b.pdf'], ['back.pdf', 'front.pdf'], ['1.png', '2.png', '3.png'], ['Sheet'], ['x.afdesign', 'y.pdf']];
  HOMES.forEach(h => [[h.core.address, h.core.unit].filter(Boolean).join(' '), clean(h.rule)].forEach(label => sets.forEach(s => {
    const o = { prefix: M.PIECES[tool].prefix, label, date: '2026-12-31' }, one = M.newNames(s.map((n, i) => ({ id: 'i' + i, name: n })), o);
    one.concat(M.newNames(s.map((n, i) => ({ id: 'i' + i, name: n })), Object.assign({ taken: one.map(x => x.name) }, o))).forEach(x => { if (M.held(x.name, { address: h.core.address, unit: h.core.unit, label }, tool)) hidden.push(x.name); });
  })));
  check(tool + ': every name given to an added file may be shown again', hidden, []);
}
if (bad.length) { console.log(bad.map(b => '  FAIL ' + b).join('\n')); console.log(pass + ' passed, ' + bad.length + ' FAILED'); process.exit(1); }
console.log('All ' + pass + ' checks passed.');
