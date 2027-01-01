/* ============================================================
   Tests for a renamed Asana task renaming its Drive folder in place
   (helper/drive-follow.js, stage 3 Task 9). A temp drive and an in-memory
   database only; made-up addresses.

   Plain Node:  node scripts/test-drive-follow.js
   ============================================================ */
'use strict';

process.env.GVC_HELPER_HOME = require('fs').mkdtempSync(require('path').join(require('os').tmpdir(), 'gvc-follow-home-'));
const fs = require('fs'), path = require('path'), os = require('os');
globalThis.fetch = async () => { throw new Error('a real fetch was made'); };
const F = require('../helper/drive-follow.js');
const { due } = require('../helper/schedule.js');
const { createRunner } = require('../helper/runner.js');
const { DEFAULTS } = require('../helper/config.js');

let pass = 0;
const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-follow-drive-'));
const homes = [];   // each case's own helper home, removed at the end
const mk = rel => fs.mkdirSync(path.join(root, ...rel.split('/')), { recursive: true });
const has = rel => fs.existsSync(path.join(root, ...rel.split('/')));

const SINCE = '2026-11-01T00:00:00Z', NOW = '2026-11-02T12:00:00Z', NEW = '2026-11-02T11:59:00Z', OLD = '2026-10-01T00:00:00Z';
const NYC = 'GVC - New York/Building Information', NJ = 'GVC - New Jersey/1. Residential Sales/1. Resale', FL = 'GVC - Florida/Resale';

let seq = 0;
function deal(label, folder, o) {
  o = o || {};
  const gid = 'g' + (++seq);
  return Object.assign({ id: 'p' + seq, asana_gid: gid, dev_project_id: null, market: 'NYC', kind: 'sale', side: 'list', stage: 'Active',
    label, drive_folder: folder, photo_hero: 'Photos/5 Finals/Hero.jpg', asana: { gid, name: label, fields: {} } }, o);
}
const said = (p, at, field) => ({ property_id: p.id, field: field || 'label', at: at || NEW, source: 'Helper' });

function fakeDb(props, changes, devs, pitches, failOn) {
  const T = { properties: props, changes: changes || [], dev_projects: devs || [], pitches: pitches || [] };
  const matches = (row, m) => Object.keys(m || {}).every(k => String(row[k]) === String(m[k]));
  const db = {
    T, writes: [],
    select: async (t, m) => (T[t] || []).filter(r => matches(r, m)),
    insert: async (t, rows) => { [].concat(rows).forEach(r => { db.writes.push(['insert', t, r]); T[t].push(r); }); return rows; },
    update: async (t, m, patch) => { const bad = failOn && failOn(t, patch); if (bad === true) throw new Error('database down'); const hit = (T[t] || []).filter(r => matches(r, m)); hit.forEach(r => { db.writes.push(['update', t, patch]); Object.assign(r, patch); }); if (bad === 'after') throw new Error('timed out after the write'); return hit; }
  };
  return db;
}
/* a failure on the first matching call only (so a revert of it works) */
const firstOnly = pred => { let n = 0; return (t, p) => pred(t, p) && ++n === 1; };
const go = (db, since) => F.followFolders({ db, driveRoot: root, now: NOW, since: since === undefined ? SINCE : since });

(async () => {
  // a renamed unit (4H -> 3H): the unit folder is renamed; drive_folder and a second row sharing it follow
  mk(NYC + '/400 E59/4H/Photos');
  const a = deal('400 E59 - 3H', NYC + '/400 E59/4H');
  const a2 = deal('400 E59 - 3H', NYC + '/400 E59/4H/2026 Sale');
  let db = fakeDb([a, a2], [said(a)]);
  let r = await go(db);
  check('unit renamed: result', r.renamed.map(x => [x.from, x.to]), [[NYC + '/400 E59/4H', NYC + '/400 E59/3H']]);
  check('unit renamed: on the drive', [has(NYC + '/400 E59/3H/Photos'), has(NYC + '/400 E59/4H')], [true, false]);
  check('unit renamed: drive_folder and the second row', [a.drive_folder, a2.drive_folder], [NYC + '/400 E59/3H', NYC + '/400 E59/3H/2026 Sale']);
  check('unit renamed: photo_hero is relative to the job, unchanged', a.photo_hero, 'Photos/5 Finals/Hero.jpg');
  const logged = db.T.changes.filter(c => c.field === 'drive_folder');
  check('unit renamed: a changes row per row, from the Helper, no user_id', [logged.length, logged[0].source, 'user_id' in logged[0], logged[0].old_value, logged[0].new_value],
    [2, 'Helper', false, NYC + '/400 E59/4H', NYC + '/400 E59/3H']);

  // Errors goes by the folder's new name at once, not from the next nightly scan: no "The folder should be" the old one, whichever way it was renamed
  { const codes = p => ((p.match || {}).list || []).map(m => m.code).filter(c => c === 'M32'), other = deal('404 E59 - 9Z', NYC + '/404 E59/9Z', { scan: { folderRule: { want: 'x', renames: [] } } });
    mk(NYC + '/404 E59/1A');
    const q = deal('404 E59 - 1B', NYC + '/404 E59/1A', { stage: 'Prep', scan: { health: { a: 1 }, folderRule: { want: NYC + '/404 E59/1A', renames: [] } } });
    let d2 = fakeDb([q, other], [said(q)]); await go(d2);
    check('the rule follows the name, the rest of the scan stays, and no line is left', [q.scan, codes(q)], [{ health: { a: 1 }, folderRule: { want: NYC + '/404 E59/1B', renames: [] } }, []]);
    check('no other listing is touched', [other.match, other.scan.folderRule.want], [undefined, 'x']);
    Object.assign(q, { label: '404 E59 - 1A', match: { list: [{ code: 'M32', key: 'M32:' + q.id, text: 'The folder should be x.' }], dismissed: {} } }); q.asana.name = q.label;
    d2 = fakeDb([q], [said(q)]); await go(d2);
    check('renamed back: a line written in between goes', [q.drive_folder, q.scan.folderRule.want, codes(q)], [NYC + '/404 E59/1A', NYC + '/404 E59/1A', []]);
    Object.assign(q, { label: '404 E59 - 1C' }); q.asana.name = q.label;
    d2 = fakeDb([q], [said(q)], null, null, (t, patch) => !!patch.scan); const r2 = await go(d2);
    check('the rule can\'t be saved: the rename stands and the job goes on', [r2.renamed.length, r2.stopped === undefined, q.drive_folder], [1, true, NYC + '/404 E59/1C']);
    // a sale and its rental in the sale's folder, both renamed: the rental's rule follows too, in the same run
    mk(NYC + '/405 E59/1A/2027 Rental');
    const rule = () => ({ folderRule: { want: NYC + '/405 E59/1A', renames: [] } }), sale = deal('405 E59 - 1B', NYC + '/405 E59/1A', { scan: rule() }), rent = deal('405 E59 - 1B', NYC + '/405 E59/1A/2027 Rental', { kind: 'rental', scan: rule() });
    d2 = fakeDb([sale, rent], [said(sale), said(rent)]); await go(d2);
    check('a sale and its rental, both renamed: neither asks for the old name', [sale.scan.folderRule.want, rent.scan.folderRule.want, rent.drive_folder, codes(sale), codes(rent)], [NYC + '/405 E59/1B', NYC + '/405 E59/1B', NYC + '/405 E59/1B/2027 Rental', [], []]); }

  // the same mismatch with no new changes row, or an old one: nothing
  mk(NYC + '/401 E59/4H');
  const b = deal('401 E59 - 3H', NYC + '/401 E59/4H');
  db = fakeDb([b], [said(b, OLD), said(deal('x', 'y'), NEW)]);
  r = await go(db);
  check('no new changes row: nothing renamed', [r.renamed.length, has(NYC + '/401 E59/4H'), db.writes.length], [0, true, 0]);
  // a first run (no since) does nothing
  db = fakeDb([b], [said(b)]);
  r = await go(db, null);
  check('first run: nothing renamed', [r.renamed.length, has(NYC + '/401 E59/4H')], [0, true]);
  // a change to another field (not label / asana name): nothing
  db = fakeDb([b], [said(b, NEW, 'price')]);
  check('another field: nothing', [(await go(db)).renamed.length, has(NYC + '/401 E59/4H')], [0, true]);

  // a deal folder inside the place: 10E renamed, 2026 Sale kept
  mk(NYC + '/402 E59/10E/2026 Sale/Photos');
  const c = deal('402 E59 - 11E', NYC + '/402 E59/10E/2026 Sale');
  db = fakeDb([c], [said(c, NEW, 'asana name')]);
  r = await go(db);
  check('year folder: the unit is renamed, the year kept', [has(NYC + '/402 E59/11E/2026 Sale/Photos'), c.drive_folder], [true, NYC + '/402 E59/11E/2026 Sale']);

  // a listing's own year folder (D166): the unit is renamed, both rows follow, the year folder keeps its name
  mk(NYC + '/403 E59/10E/2026 listing/Photos');
  const old = deal('403 E59 - 10E', NYC + '/403 E59/10E'), again = deal('403 E59 - 11E', NYC + '/403 E59/10E/2026 listing');
  db = fakeDb([old, again], [said(again, NEW, 'asana name')]);
  r = await go(db);
  check('listing folder: the unit is renamed, both rows carried, the year folder kept', [r.renamed.length, has(NYC + '/403 E59/11E/2026 listing/Photos'), old.drive_folder, again.drive_folder],
    [1, true, NYC + '/403 E59/11E', NYC + '/403 E59/11E/2026 listing']);

  // case only: no rename
  mk(NYC + '/403 E59/5h');
  const d = deal('403 E59 - 5H', NYC + '/403 E59/5h');
  db = fakeDb([d], [said(d)]);
  check('case only: nothing renamed', [(await go(db)).renamed.length, d.drive_folder], [0, NYC + '/403 E59/5h']);

  // a house of a multi-house build: the folder is House 2 and the label says House 2: nothing
  const dev = { id: 'd1', drive_folder: 'GVC - New Jersey/New Development/315 Foreman Ave', house_listing_id: null };
  mk('GVC - New Jersey/New Development/315 Foreman Ave/House 2');
  const h = deal('315 Foreman Ave (House 2)', 'GVC - New Jersey/New Development/315 Foreman Ave/House 2', { market: 'NJ', dev_project_id: 'd1' });
  db = fakeDb([h], [said(h)], [dev]);
  r = await go(db);
  check('house: nothing moved', [r.renamed.length, has('GVC - New Jersey/New Development/315 Foreman Ave/House 2')], [0, true]);
  // a multi-house build house relabelled House 3 is renamed in place
  const h3 = deal('315 Foreman Ave (House 3)', 'GVC - New Jersey/New Development/315 Foreman Ave/House 2', { market: 'NJ', dev_project_id: 'd1' });
  db = fakeDb([h3], [said(h3)], [dev]);
  r = await go(db);
  check('house renumbered: renamed in place', [r.renamed.length, has('GVC - New Jersey/New Development/315 Foreman Ave/House 3')], [1, true]);

  // a single-house build: the folder is the development's, never renamed
  mk('GVC - New Jersey/New Development/610 Agnes Ave');
  const sdev = { id: 'd2', drive_folder: 'GVC - New Jersey/New Development/610 Agnes Ave' };
  const s = deal('611 Agnes Ave', sdev.drive_folder, { market: 'NJ', dev_project_id: 'd2' });
  sdev.house_listing_id = s.id;
  db = fakeDb([s], [said(s)], [sdev]);
  r = await go(db);
  check('single-house build: nothing', [r.renamed.length, has(sdev.drive_folder)], [0, true]);

  // South Street Development Docs: never
  mk('GVC - New Jersey/South Street Development Docs/9 Test Rd');
  const ss = deal('10 Test Rd', 'GVC - New Jersey/South Street Development Docs/9 Test Rd', { market: 'NJ' });
  db = fakeDb([ss], [said(ss)]);
  r = await go(db);
  check('SSDG: nothing', [r.renamed.length, r.flagged.length, has('GVC - New Jersey/South Street Development Docs/9 Test Rd')], [0, 1, true]);

  // a path off the deal's market drive: nothing
  mk('GVC - Florida/Resale/20 Test Ln');
  const off = deal('21 Test Ln', 'GVC - Florida/Resale/20 Test Ln', { market: 'NYC' });
  db = fakeDb([off], [said(off)]);
  check('off the market drive: nothing', [(await go(db)).renamed.length, has('GVC - Florida/Resale/20 Test Ln')], [0, true]);

  // an NYC building change (400 -> 404): nothing moved
  mk(NYC + '/404 E59/2A');
  const bc = deal('405 E59 - 2A', NYC + '/404 E59/2A');
  db = fakeDb([bc], [said(bc)]);
  r = await go(db);
  check('building change: nothing', [r.renamed.length, has(NYC + '/404 E59/2A'), has(NYC + '/405 E59')], [0, true, false]);

  // a target that exists: nothing, no merge
  mk(NYC + '/406 E59/4H'); mk(NYC + '/406 E59/3H');
  const ex = deal('406 E59 - 3H', NYC + '/406 E59/4H');
  db = fakeDb([ex], [said(ex)]);
  r = await go(db);
  check('target exists: nothing', [r.renamed.length, r.flagged.length, has(NYC + '/406 E59/4H'), ex.drive_folder], [0, 1, true, NYC + '/406 E59/4H']);

  // paperwork in the name: nothing
  mk(NYC + '/407 E59/Closed');
  const pw = deal('407 E59 - 6A', NYC + '/407 E59/Closed');
  db = fakeDb([pw], [said(pw)]);
  check('paperwork in the name: nothing', [(await go(db)).renamed.length, has(NYC + '/407 E59/Closed')], [0, true]);

  // FL resale: the whole name follows
  mk(FL + '/30 Test Way');
  const fl = deal('31 Test Way', FL + '/30 Test Way', { market: 'FL' });
  db = fakeDb([fl], [said(fl)]);
  r = await go(db);
  check('FL: renamed in place', [has(FL + '/31 Test Way'), fl.drive_folder], [true, FL + '/31 Test Way']);

  // NJ: another town is never a move
  mk(NJ + '/Wallton/40 Test Dr');
  const nj = deal('41 Test Dr', NJ + '/Wallton/40 Test Dr', { market: 'NJ', asana: { gid: 'gx', name: '41 Test Dr', fields: { '📍 City/Hood': 'Wallton' } } });
  db = fakeDb([nj], [said(nj)]);
  r = await go(db);
  check('NJ: renamed in the same town', [has(NJ + '/Wallton/41 Test Dr'), has(NJ + '/Wallton/40 Test Dr')], [true, false]);

  // a no-unit place: the building folder is renamed only while nothing else lives in it
  mk(NYC + '/409 E59/Photos'); mk(NYC + '/409 E59/Docs');
  const bl = deal('410 E59', NYC + '/409 E59');
  db = fakeDb([bl], [said(bl)]);
  r = await go(db);
  check('no-unit building alone: renamed', [r.renamed.length, has(NYC + '/410 E59/Photos'), bl.drive_folder], [1, true, NYC + '/410 E59']);
  mk(NYC + '/411 E59/Photos'); mk(NYC + '/411 E59/7C');
  const bs = deal('412 E59', NYC + '/411 E59');
  db = fakeDb([bs], [said(bs)]);
  r = await go(db);
  check('building with a sibling unit folder: nothing', [r.renamed.length, r.flagged[0] && r.flagged[0].why, has(NYC + '/411 E59/7C')], [0, 'Other places live in this building: not renamed', true]);
  mk(NYC + '/413 E59/Photos');
  const b1 = deal('414 E59', NYC + '/413 E59'), b2 = deal('413 E59 - 2B', NYC + '/413 E59/2B');
  db = fakeDb([b1, b2], [said(b1)]);
  r = await go(db);
  check('a second deal stored under the building: nothing', [r.renamed.length, has(NYC + '/413 E59/Photos'), b2.drive_folder], [0, true, NYC + '/413 E59/2B']);

  // a pitch and a development stored under the renamed folder follow, with their own changes rows
  mk(NYC + '/415 E59/4H');
  const pp = deal('415 E59 - 3H', NYC + '/415 E59/4H');
  const pitch = { id: 'pt1', drive_folder: NYC + '/415 E59/4H/Pitch' }, dv = { id: 'dv1', drive_folder: NYC + '/415 E59/4H/Dev' };
  db = fakeDb([pp], [said(pp)], [dv], [pitch]);
  r = await go(db);
  check('pitch and development follow', [pitch.drive_folder, dv.drive_folder], [NYC + '/415 E59/3H/Pitch', NYC + '/415 E59/3H/Dev']);
  check('their changes rows carry pitch_id / dev_project_id', [db.T.changes.filter(c => c.pitch_id === 'pt1').length, db.T.changes.filter(c => c.dev_project_id === 'dv1').length], [1, 1]);

  // a failed update puts the folder and the paths back
  mk(NYC + '/416 E59/4H');
  const fa = deal('416 E59 - 3H', NYC + '/416 E59/4H');
  const pt2 = { id: 'pt2', drive_folder: NYC + '/416 E59/4H/Pitch' };
  db = fakeDb([fa], [said(fa)], [], [pt2], firstOnly(t => t === 'pitches'));
  r = await go(db);
  check('failed update: folder and paths back, flagged as a failure', [has(NYC + '/416 E59/4H'), has(NYC + '/416 E59/3H'), fa.drive_folder, pt2.drive_folder, r.renamed.length, r.flagged.map(x => x.failed)],
    [true, false, NYC + '/416 E59/4H', NYC + '/416 E59/4H/Pitch', 0, [true]]);
  // the job's files: each case has its own home and its own folder
  const jf = x => path.join(x, 'drive-follow.json');
  const state = x => JSON.parse(fs.readFileSync(jf(x), 'utf8'));
  const newHome = at => { const x = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-follow-case-')); homes.push(x); if (at) fs.writeFileSync(jf(x), JSON.stringify({ at })); return x; };
  const runIt = (x, d) => F.run({ cfg: { home: x, driveFollowsNames: true }, db: d, driveRoot: root, now: NOW });

  // a plain failed update (everything put back): not ok, kept, but not stopped
  mk(NYC + '/430 E59/4H');
  const f1 = deal('430 E59 - 3H', NYC + '/430 E59/4H'), f1p = { id: 'pt-f1', drive_folder: NYC + '/430 E59/4H/Pitch' };
  let hm = newHome(SINCE);
  let fr = await runIt(hm, fakeDb([f1], [said(f1)], [], [f1p], firstOnly(t => t === 'pitches')));
  check('run: failed update is not ok, kept, not stopped', [!!fr.aborted, state(hm).failed.length, state(hm).stopped === undefined, has(NYC + '/430 E59/4H')], [true, 1, true, true]);

  // a failed revert: the stale row is named, the folder is NOT renamed back, the job stops
  mk(NYC + '/431 E59/4H');
  const f2 = deal('431 E59 - 3H', NYC + '/431 E59/4H'), f2p = { id: 'pt-f2', drive_folder: NYC + '/431 E59/4H/Pitch' }, f2d = { id: 'dv-f2', drive_folder: NYC + '/431 E59/4H/Dev' };
  hm = newHome(SINCE);
  fr = await runIt(hm, fakeDb([f2], [said(f2)], [f2d], [f2p], (t, patch) => t === 'dev_projects' || (t === 'pitches' && /4H\/Pitch$/.test(patch.drive_folder))));
  check('failed revert: stale row named, folder keeps the new name, stopped', [has(NYC + '/431 E59/3H'), has(NYC + '/431 E59/4H'), f2p.drive_folder,
    !!fr.aborted, !!state(hm).stopped, (state(hm).stopped.rows || []).join(' ').indexOf('pt-f2') !== -1], [true, false, NYC + '/431 E59/3H/Pitch', true, true, true]);
  // while stopped, every run does nothing and says why
  mk(NYC + '/432 E59/4H');
  const f3 = deal('432 E59 - 3H', NYC + '/432 E59/4H');
  const wr = await runIt(hm, fakeDb([f3], [said(f3, NOW)]));
  check('stopped: nothing runs, says why', [!!wr.aborted && /stopped/i.test(wr.aborted), has(NYC + '/432 E59/4H'), !!state(hm).stopped], [true, true, true]);

  // a failed put-back: the folder cannot be renamed back, so the job stops
  mk(NYC + '/433 E59/4H');
  const f4 = deal('433 E59 - 3H', NYC + '/433 E59/4H'), f4p = { id: 'pt-f4', drive_folder: NYC + '/433 E59/4H/Pitch' };
  hm = newHome(SINCE);
  fr = await runIt(hm, fakeDb([f4], [said(f4)], [], [f4p], firstOnly(t => {
    if (t !== 'pitches') return false;
    mk(NYC + '/433 E59/4H'); fs.writeFileSync(path.join(root, ...(NYC + '/433 E59/4H/in the way.txt').split('/')), 'x');   // the old name taken again
    return true;
  })));
  check('failed put-back: stopped, why says the folder', [!!state(hm).stopped, /renamed back/.test(state(hm).stopped.why), !!fr.aborted], [true, true, true]);

  // 1000 newer changes: since stays and the job stops
  const many = []; for (let i = 0; i < 1000; i++) many.push({ property_id: 'none' + i, field: 'label', at: NEW });
  hm = newHome(SINCE);
  fr = await runIt(hm, fakeDb([], many));
  check('1000 newer changes: since stays, stopped, not ok', [!!fr.aborted, state(hm).at, !!state(hm).stopped], [true, SINCE, true]);

  // the failing write reached the database before it threw: it is reverted too (a revert that works: folder back, not stopped)
  mk(NYC + '/434 E59/4H');
  const f5 = deal('434 E59 - 3H', NYC + '/434 E59/4H');
  let calls = 0;
  const db5 = fakeDb([f5], [said(f5)], [], [], () => (++calls === 1 ? 'after' : false));
  hm = newHome(SINCE);
  fr = await runIt(hm, db5);
  check('failing write that landed is put back: folder back, row back, not stopped', [has(NYC + '/434 E59/4H'), db5.T.properties[0].drive_folder, state(hm).stopped === undefined, !!fr.aborted],
    [true, NYC + '/434 E59/4H', true, true]);
  // ...and when that revert fails too, the row is named and the folder is left
  mk(NYC + '/435 E59/4H');
  const f6 = deal('435 E59 - 3H', NYC + '/435 E59/4H');
  calls = 0;
  const db6 = fakeDb([f6], [said(f6)], [], [], () => (++calls === 1 ? 'after' : true));
  hm = newHome(SINCE);
  fr = await runIt(hm, db6);
  const newHomeOf6 = hm;
  check('failing write that landed and cannot be put back: named, folder left, stopped', [has(NYC + '/435 E59/3H'), has(NYC + '/435 E59/4H'), (state(hm).stopped.rows || []).join(' ').indexOf(f6.id) !== -1], [true, false, true]);

  // a stop mid-loop keeps `at`, so the deals after it are read again
  check('stopped mid-loop: at stays', state(hm).at, SINCE);

  // an unreadable or invalid state file while stopped: nothing runs, the marker is kept
  mk(NYC + '/436 E59/4H');
  const f7 = deal('436 E59 - 3H', NYC + '/436 E59/4H');
  hm = newHome();
  fs.writeFileSync(jf(hm), '{"at": "' + SINCE + '", "stopped": {"why": "x"');   // cut off: invalid JSON
  const raw = fs.readFileSync(jf(hm), 'utf8');
  fr = await runIt(hm, fakeDb([f7], [said(f7)]));
  check('invalid state file: nothing runs, the file is untouched', [!!fr.aborted, has(NYC + '/436 E59/4H'), fs.readFileSync(jf(hm), 'utf8') === raw], [true, true, true]);
  fs.rmSync(jf(hm)); fs.mkdirSync(jf(hm));   // a folder where the file should be: a read error that is not "missing"
  fr = await runIt(hm, fakeDb([f7], [said(f7)]));
  check('unreadable state file: nothing runs', [!!fr.aborted, has(NYC + '/436 E59/4H')], [true, true]);
  // no state file at all is a first run
  hm = newHome();
  fr = await runIt(hm, fakeDb([f7], [said(f7)]));
  check('no state file: a first run, the time is kept', [!!fr.aborted, typeof state(hm).at, has(NYC + '/436 E59/4H'), fs.existsSync(jf(hm) + '.tmp')], [false, 'string', true, false]);

  // B6: the failing row's stale entry says it may be moved (its write may not have landed)
  check("B6: the failing row's stale entry says (may be ...)", (state(newHomeOf6).stopped.rows || []).some(x => x.indexOf('properties ' + f6.id + ' (may be ' + NYC + '/435 E59/3H)') !== -1), true);
  // B6: pending is written before the rename and cleared once the paths are written
  mk(NYC + '/437 E59/4H');
  const f8 = deal('437 E59 - 3H', NYC + '/437 E59/4H');
  hm = newHome(SINCE);
  let seen = null;
  const db8 = fakeDb([f8], [said(f8)]);
  const up8 = db8.update;
  db8.update = async (t, m, p) => { if (!seen) seen = { pending: state(hm).pending, renamed: has(NYC + '/437 E59/3H') }; return up8(t, m, p); };
  fr = await runIt(hm, db8);
  check('B6: pending is on file while the paths are written, then cleared', [seen && seen.pending && [seen.pending.have, seen.pending.newHave, seen.pending.rows.length], seen && seen.renamed, state(hm).pending, !!fr.aborted, has(NYC + '/437 E59/3H')],
    [[NYC + '/437 E59/4H', NYC + '/437 E59/3H', 1], true, undefined, false, true]);
  // B6: a run that finds pending (a rename cut off) stops and does nothing
  mk(NYC + '/438 E59/4H');
  const f9 = deal('438 E59 - 3H', NYC + '/438 E59/4H');
  hm = newHome();
  fs.writeFileSync(jf(hm), JSON.stringify({ at: SINCE, pending: { have: NYC + '/439 E59/4H', newHave: NYC + '/439 E59/3H', rows: ['properties px: a -> b'] } }));
  fr = await runIt(hm, fakeDb([f9], [said(f9)]));
  check('B6: a cut-off rename stops the job, nothing runs', [!!fr.aborted && /A rename was cut off/.test(fr.aborted), has(NYC + '/438 E59/4H'), /^A rename was cut off/.test(state(hm).stopped.why), state(hm).stopped.rows],
    [true, true, true, ['properties px: a -> b']]);
  check('B6: the cut-off stop names both folder names', [state(hm).stopped.why.indexOf(NYC + '/439 E59/4H') !== -1, state(hm).stopped.why.indexOf(NYC + '/439 E59/3H') !== -1], [true, true]);
  check('B6: the cut-off stop replaces pending (one marker to clear)', state(hm).pending, undefined);
  // clearing `stopped` by hand is enough: the next run works again
  const cleared = state(hm); delete cleared.stopped; fs.writeFileSync(jf(hm), JSON.stringify(cleared));
  mk(NYC + '/440 E59/4H');
  const f10 = deal('440 E59 - 3H', NYC + '/440 E59/4H');
  fr = await runIt(hm, fakeDb([f10], [said(f10)]));
  check('B6: after clearing stopped, the job runs again', [!!fr.aborted, has(NYC + '/440 E59/3H'), state(hm).stopped, state(hm).pending], [false, true, undefined, undefined]);
  // B6: a state file whose failed is not a list, or that is a list itself
  hm = newHome();
  fs.writeFileSync(jf(hm), JSON.stringify({ at: SINCE, failed: 'oops' }));
  fr = await runIt(hm, fakeDb([], []));
  check('B6: failed not a list is read as none', [!!fr.aborted, state(hm).failed], [false, []]);
  hm = newHome();
  fs.writeFileSync(jf(hm), '[]');
  fr = await runIt(hm, fakeDb([f9], [said(f9)]));
  check('B6: a state file that is a list: nothing runs', [!!fr.aborted, has(NYC + '/438 E59/4H')], [true, true]);

  // the default drive root is the shared drives' own, escaped
  check('default drive root', [F.DEFAULT_ROOT, /^[A-Za-z]:\\/.test(F.DEFAULT_ROOT)], ['G:\\Shared drives', true]);

  // no-unit place with a year folder inside: still the building's own
  mk(NYC + '/417 E59/Photos'); mk(NYC + '/417 E59/2026 Sale');
  const yf = deal('418 E59', NYC + '/417 E59');
  db = fakeDb([yf], [said(yf)]);
  r = await go(db);
  check('no-unit with a year folder: renamed', [r.renamed.length, has(NYC + '/418 E59/2026 Sale')], [1, true]);

  mk(NYC + '/419 E59/Photos'); mk(NYC + '/419 E59/2026 listing');
  const lf = deal('420 E59', NYC + '/419 E59');
  db = fakeDb([lf], [said(lf)]);
  r = await go(db);
  check('no-unit with a listing folder: still the building\'s own, renamed', [r.renamed.length, has(NYC + '/420 E59/2026 listing')], [1, true]);

  // a place that reads as a place with the word Deal in it can follow
  mk(NYC + '/12 Deal Rd');
  const dl = deal('13 Deal Rd', NYC + '/12 Deal Rd');
  db = fakeDb([dl], [said(dl)]);
  r = await go(db);
  check('12 Deal Rd follows', [r.renamed.length, has(NYC + '/13 Deal Rd')], [1, true]);

  // off by default: the runner's job does nothing without driveFollowsNames, and the default is false
  check('default is off', DEFAULTS.driveFollowsNames, false);
  // its own small switch file turns it on without anyone opening config.json; only an exact on: true counts
  const swHome = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-follow-switch-')), keepHome = process.env.GVC_HELPER_HOME;
  process.env.GVC_HELPER_HOME = swHome;
  const { loadConfig } = require('../helper/config.js');
  const swIs = body => { if (body == null) { try { fs.unlinkSync(path.join(swHome, 'drive-follow-on.json')); } catch (e) {} } else fs.writeFileSync(path.join(swHome, 'drive-follow-on.json'), body); return loadConfig().driveFollowsNames; };
  check('switch file: none, on, off, "true" as text, broken', [swIs(null), swIs('{"on":true}'), swIs('{"on":false}'), swIs('{"on":"true"}'), swIs('{on')], [false, true, false, false, false]);
  if (keepHome == null) delete process.env.GVC_HELPER_HOME; else process.env.GVC_HELPER_HOME = keepHome;
  mk(NYC + '/408 E59/4H');
  const off2 = deal('408 E59 - 3H', NYC + '/408 E59/4H');
  db = fakeDb([off2], [said(off2)]);
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-follow-run-'));
  await F.run({ cfg: { home }, db, driveRoot: root });
  check('unset flag: nothing renamed, no state kept', [has(NYC + '/408 E59/4H'), fs.existsSync(path.join(home, 'drive-follow.json'))], [true, false]);
  // on: the first run keeps the time and renames nothing; the next run renames what changed since
  await F.run({ cfg: { home, driveFollowsNames: true }, db, driveRoot: root, now: '2026-11-02T00:00:00Z' });
  check('first run: only the time is kept', [has(NYC + '/408 E59/4H'), JSON.parse(fs.readFileSync(path.join(home, 'drive-follow.json'), 'utf8')).at], [true, '2026-11-02T00:00:00.000Z']);
  await F.run({ cfg: { home, driveFollowsNames: true }, db, driveRoot: root, now: '2026-11-02T12:05:00Z' });
  check('second run: renamed', [has(NYC + '/408 E59/3H'), has(NYC + '/408 E59/4H')], [true, false]);

  // the schedule: listed only when asked for, each minute
  const at = s => new Date(s), ran = { de: at('2026-11-08T07:00:00'), scan: at('2026-11-08T02:00:00'), backup: at('2026-11-08T02:30:00') };
  check('due: not without the option', due(at('2026-11-08T12:00:00'), ran, {}), []);
  check('due: with the option, each minute', [due(at('2026-11-08T12:00:00'), ran, { driveFollow: true }),
    due(at('2026-11-08T12:00:30'), Object.assign({ driveFollow: at('2026-11-08T12:00:00') }, ran), { driveFollow: true }),
    due(at('2026-11-08T12:01:00'), Object.assign({ driveFollow: at('2026-11-08T12:00:00') }, ran), { driveFollow: true })], [['driveFollow'], [], ['driveFollow']]);
  let ranIt = 0;
  const on = createRunner({ jobs: { de() {}, scan() {}, backup() {}, driveFollow() { ranIt++; } }, last: ran });
  await on.tick(at('2026-11-08T12:00:00'));
  const offRunner = createRunner({ jobs: { de() {}, scan() {}, backup() {} }, last: ran });
  await offRunner.tick(at('2026-11-08T12:00:00'));
  check('runner: the job runs when it is wired, and is not listed when it is not', [ranIt, Object.keys(offRunner.lastRuns())], [1, []]);

  fs.rmSync(root, { recursive: true, force: true });
  fs.rmSync(process.env.GVC_HELPER_HOME, { recursive: true, force: true });
  homes.forEach(x => fs.rmSync(x, { recursive: true, force: true }));
  if (failures.length) { console.log(failures.map(f => '  FAIL ' + f).join('\n')); console.log(pass + ' passed, ' + failures.length + ' failed'); process.exit(1); }
  console.log(pass + ' passed, 0 failed');
})().catch(e => { console.error(e); process.exit(1); });
