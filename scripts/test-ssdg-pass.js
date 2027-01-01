/* ============================================================
   Tests for helper/scan.js ssdgPass — the nightly South Street pass (new developments, 2026-12).
   Builds a throwaway folder tree and a fake database; never touches the real drive or the database.

   Plain Node:  node scripts/test-ssdg-pass.js
   ============================================================ */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { ssdgPass } = require('../helper/scan.js');
const { ConflictError } = require('../helper/supabase.js');

let pass = 0;
const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ssdg-pass-'));
function file(rel, isoDay) {
  const p = path.join(root, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, 'x');
  if (isoDay) { const t = new Date(isoDay + 'T12:00:00').getTime() / 1000; fs.utimesSync(p, t, t); }
}
file('House A, Brielle/Purchase HUD/a.pdf', '2026-03-17');
file('House A, Brielle/Survey Topo/s.pdf', '2026-02-01');
file('House A, Brielle/Mystery Folder/m.pdf', '2026-04-01');
file('House B, Brielle/Purchase HUD/b.pdf', '2026-01-05');

const copy = x => JSON.parse(JSON.stringify(x));
function fakeDb(rows) {
  const T = { dev_projects: copy(rows), changes: [] };
  const db = {
    T, updates: 0, conflictOnce: null,
    select: async (t, m, cols) => ((db.cols || []).push(cols), T[t]).filter(r => !m || Object.keys(m).every(k => r[k] === m[k])).map(copy),
    insert: async (t, rs) => { [].concat(rs).forEach(r => T[t].push(copy(r))); return rs; },
    update: async (t, m, patch, o) => {
      const r = T[t].find(x => x.id === m.id);
      if (db.conflictOnce === m.id) { db.conflictOnce = null; r.version++; throw new ConflictError(t); }
      if (!r || (o && o.version !== undefined && r.version !== o.version)) throw new ConflictError(t);
      db.updates++;
      Object.assign(r, copy(patch)); r.version++;
      return [copy(r)];
    }
  };
  return db;
}

(async () => {
  const NOW = new Date('2026-12-14T03:00:00Z');
  const logs = [];
  const rows = [
    { id: 'a', slug: 'house-a', label: 'House A', version: 1, status: 'active', ssdg_folder: 'House A, Brielle', milestones: {}, facts: { kind: 'sfh' } },
    { id: 'b', slug: 'house-b', label: 'House B', version: 1, status: 'finished', ssdg_folder: 'House B, Brielle',
      milestones: { landClosed: { done: false, off: true, by: 'Matt Bloomfield', at: '2026-11-01T00:00:00Z' } }, facts: {} },
    { id: 'c', slug: 'house-c', label: 'House C', version: 1, status: 'dormant', ssdg_folder: 'House B, Brielle', milestones: {}, facts: {} },
    { id: 'd', slug: 'house-d', label: 'House D', version: 1, status: 'active', archived_at: '2026-01-01', ssdg_folder: 'House B, Brielle', milestones: {}, facts: {} },
    { id: 'e', slug: 'house-e', label: 'House E', version: 1, status: 'active', ssdg_folder: 'Not There, Brielle', milestones: { landClosed: { done: true, on: '2026-01-01', approx: true, source: 'SSDG', auto: true, evidence: 'ssdg:Purchase HUD' } }, facts: {} }
  ];
  let db = fakeDb(rows), out = { ssdg: 0 };
  await ssdgPass({ client: db, devs: await db.select('dev_projects'), ssdgRoot: root, now: NOW, say: m => logs.push(m), out });
  const A = db.T.dev_projects.find(r => r.id === 'a'), B = db.T.dev_projects.find(r => r.id === 'b');
  check('pass: land closed from the HUD folder, no day, as SSDG', [!!A.milestones.landClosed && 'on' in A.milestones.landClosed, A.milestones.landClosed && A.milestones.landClosed.approx, A.milestones.landClosed && A.milestones.landClosed.source], [false, true, 'SSDG']);
  check('pass: diligence stored on the facts, kind kept', [A.facts.diligence, A.facts.kind], [['Survey'], 'sfh']);
  check('pass: a finished development is read (counted below); a turned-down milestone stays down', B.milestones.landClosed.off, true);
  check('pass: a possible return and an archived row are not read', [db.T.dev_projects.find(r => r.id === 'c').version, db.T.dev_projects.find(r => r.id === 'd').version], [1, 1]);
  check('pass: a folder that is not there wipes nothing', db.T.dev_projects.find(r => r.id === 'e').milestones.landClosed.on, '2026-01-01');
  check('pass: two folders read', out.ssdg, 2);
  check('pass: how many names mean nothing is logged, and never a name', [logs.some(l => /no meaning yet, House A: \d+\.$/.test(l)), logs.some(l => /Mystery Folder/.test(l))], [true, false]);
  check('pass: the change says where it came from, in plain words, never a file name', db.T.changes.filter(c => c.dev_project_id === 'a').map(c => [c.source, c.note]),
    [['folder', 'Land closed: From the South Street folder (Purchase HUD)']]);
  check('pass: no file name anywhere it wrote', JSON.stringify(db.T).indexOf('a.pdf') === -1 && JSON.stringify(db.T).indexOf('s.pdf') === -1, true);

  // a second night with nothing new changes nothing
  const n = db.updates, nc = db.T.changes.length;
  await ssdgPass({ client: db, devs: await db.select('dev_projects'), ssdgRoot: root, now: NOW, say: () => {}, out: { ssdg: 0 } });
  check('pass: an unchanged night writes nothing', [db.updates - n, db.T.changes.length - nc], [0, 0]);

  // a version conflict reads the row again and saves once more
  db = fakeDb(rows.slice(0, 1));
  db.conflictOnce = 'a';
  await ssdgPass({ client: db, devs: await db.select('dev_projects'), ssdgRoot: root, now: NOW, say: () => {}, out: { ssdg: 0 } });
  check('pass: a conflict is tried once more and saved', !!db.T.dev_projects[0].milestones.landClosed, true);

  // the drive not mounted: nothing read, nothing written
  db = fakeDb(rows);
  await ssdgPass({ client: db, devs: await db.select('dev_projects'), ssdgRoot: path.join(root, 'gone'), now: NOW, say: () => {}, out: { ssdg: 0 } });
  check('pass: no root, no writes', db.updates, 0);

  // a step Asana still has open is never ticked by a folder's file date (D169)
  {
    const was = { landClosed: { done: true, on: '2026-03-17', approx: true, source: 'SSDG', auto: true, evidence: 'ssdg:Purchase HUD' } };
    const one = (o) => [Object.assign({}, rows[0], o)], run = async (d) => { await ssdgPass({ client: d, devs: [copy(d.seen || d.T.dev_projects[0])], ssdgRoot: root, now: NOW, say: () => {}, out: { ssdg: 0 } }); return d; };
    db = await run(fakeDb(one({ overview: { asanaOpen: { landClosed: '2027-01-10' } } })));
    check('open in Asana: the folder ticks nothing, the diligence still lands', [db.T.dev_projects[0].milestones, db.T.dev_projects[0].facts.diligence, db.T.changes.length], [{}, ['Survey'], 0]);
    db = await run(fakeDb(one({ milestones: was, overview: { asanaOpen: { landClosed: null } } })));
    check('a tick the folder had given goes, and the log says why', [db.T.dev_projects[0].milestones, db.T.changes.map(c => c.note)], [{}, ['Land closed: Still open in Asana']]);
    const matt = { landClosed: { done: true, on: '2026-03-01', source: 'Matt' } };
    db = await run(fakeDb(one({ milestones: matt, overview: { asanaOpen: { landClosed: null } } })));
    check('Matt\'s own tick stays', db.T.dev_projects[0].milestones, matt);
    db = await run(fakeDb(one({ overview: { asanaOpen: { permits: '2027-01-10' } } })));
    check('another step being open changes nothing here', db.T.dev_projects[0].milestones.landClosed.done, true);
    const signed = { landClosed: { done: true, on: '2026-02-26', source: 'Settlement statement', evidence: 'ssdg:Purchase HUD' } };
    db = await run(fakeDb(one({ milestones: signed })));
    check('a day read from the signed statement stays', [db.T.dev_projects[0].milestones, db.T.changes.length], [signed, 0]);
    db = fakeDb(one({ overview: { asanaOpen: { landClosed: null } } })); db.seen = rows[0]; db.conflictOnce = 'a'; db.cols = [];
    await run(db);
    check('read again after a conflict, it still knows what Asana has open', [db.T.dev_projects[0].milestones, /\boverview\b/.test(db.cols.filter(Boolean)[0])], [{}, true]);
  }

  fs.rmSync(root, { recursive: true, force: true });
  console.log(pass + ' passed' + (failures.length ? ', ' + failures.length + ' failed' : ''));
  failures.forEach(f => console.log('\n  FAIL ' + f));
  process.exit(failures.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
