/* ============================================================
   Tests for helper/dev-overview-store.js (the morning Elliman units pass) and the in.(…) filter
   it adds to helper/supabase.js. A fake database; never touches the real one.

   Plain Node:  node scripts/test-dev-overview-store.js
   ============================================================ */
'use strict';

const { storeUnits } = require('../helper/dev-overview-store.js');
const { ConflictError, createClient } = require('../helper/supabase.js');

let pass = 0;
const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}

const copy = x => JSON.parse(JSON.stringify(x));
function fakeDb(T) {
  const db = {
    T, reads: [], updates: 0, conflictOnce: null,
    select: async (t, m, cols, o) => {
      db.reads.push([t, (o && o.where) || [], cols || '*']);
      let rows = T[t].filter(r => !m || Object.keys(m).every(k => r[k] === m[k]));
      ((o && o.where) || []).forEach(w => {
        const x = /^([a-z_]+)=in\.\((.*)\)$/.exec(w);
        if (x) { const set = new Set(x[2].split(',')); rows = rows.filter(r => set.has(String(r[x[1]]))); }
      });
      return rows.map(copy);
    },
    insert: async (t, rs) => { [].concat(rs).forEach(r => T[t].push(copy(r))); return rs; },
    update: async (t, m, patch, o) => {
      const r = T[t].find(x => x.id === m.id);
      if (db.conflictOnce === m.id) { db.conflictOnce = null; r.version++; throw new ConflictError(t); }
      if (!r || (o && o.version !== undefined && r.version !== o.version)) throw new ConflictError(t);
      db.updates++; Object.assign(r, copy(patch)); r.version++;
      return [copy(r)];
    }
  };
  return db;
}

const NOW = '2026-12-14T09:00:00Z';
function world() {
  return {
    dev_projects: [
      { id: 'casa', slug: 'casa-avenida', label: 'Casa Avenida', status: 'active', version: 1, facts: { units: 8, kind: 'multi' }, milestones: {}, overview: {} },
      { id: 'brown', slug: '401-brown-st', label: '401 Brown', status: 'finished', version: 1, facts: { kind: 'sfh' },
        milestones: { listedUnits: { done: true, on: '2025-05-01', source: 'Matt', confirmedBy: 'Matt Bloomfield' } }, overview: { proofSeen: true } },
      { id: 'amalfi', slug: 'amalfi', label: 'Amalfi', status: 'dormant', version: 1, facts: {}, milestones: {}, overview: {} },
      { id: 'old', slug: 'old', label: 'Old', status: 'active', archived_at: '2025-01-01', version: 1, facts: {}, milestones: {}, overview: {} }
    ],
    properties: [
      { id: 'u2', side: 'list', stage: 'Live', dev_project_id: 'casa' },
      { id: 'u8', side: 'list', stage: 'In contract', dev_project_id: 'casa' },
      { id: 'land', side: 'buy', stage: 'Live', dev_project_id: 'casa' },
      { id: 'h1', side: 'list', stage: 'Sold', dev_project_id: 'brown' },
      { id: 'x', side: 'list', stage: 'Live', dev_project_id: 'amalfi' }
    ],
    de_listings: [
      { de_listing_id: '1', kind: 'sale', property_id: 'u2', gvc_listed: true, ignored: false, first_seen: '2026-06-01T00:00:00Z', last_seen: '2026-12-13T00:00:00Z', status: 'Active', unit: '2' },
      { de_listing_id: '2', kind: 'sale', property_id: 'u8', gvc_listed: true, ignored: false, first_seen: '2026-06-03T00:00:00Z', last_seen: '2026-12-13T00:00:00Z', status: 'Pending', unit: '8' },
      { de_listing_id: '3', kind: 'sale', property_id: 'land', gvc_listed: true, ignored: false, first_seen: '2026-01-01T00:00:00Z', last_seen: '2026-12-13T00:00:00Z', status: 'Active', unit: '' },
      { de_listing_id: '4', kind: 'sale', property_id: 'h1', gvc_listed: true, ignored: false, first_seen: '2025-05-02T00:00:00Z', last_seen: '2025-09-01T00:00:00Z', status: 'Sold', unit: '' }
    ],
    changes: [
      { property_id: 'u8', field: 'stage', old_value: 'Live', new_value: 'In contract', source: 'DE', at: '2026-09-10T12:00:00Z' },
      { property_id: 'u2', field: 'note', new_value: 'x', source: 'Matt', at: '2026-09-11T12:00:00Z' }
    ]
  };
}

(async () => {
  /* the in.(…) filter: plain ids only */
  const c = createClient({ supabase: { url: 'https://example.invalid', serviceKey: 'k' } });
  check('client: still exports select', typeof c.select, 'function');

  let db = fakeDb(world());
  const r = await storeUnits(db, { now: NOW, log: () => {} });
  const casa = db.T.dev_projects.find(d => d.id === 'casa'), brown = db.T.dev_projects.find(d => d.id === 'brown');
  check('reads: developments, then three filtered reads, never a whole table', db.reads.map(x => [x[0], x[1].length]),
    [['dev_projects', 0], ['properties', 1], ['de_listings', 1], ['changes', 1]]);
  check('reads: status and unit come out of raw, raw itself is not read', /raw->>status/.test(db.reads[2][2]) && !/(^|,)raw(,|$)/.test(db.reads[2][2]), true);
  check('only live and finished developments', [r.read, db.T.dev_projects.find(d => d.id === 'amalfi').version, db.T.dev_projects.find(d => d.id === 'old').version], [2, 1, 1]);
  const u = casa.overview.units;
  check('Casa: 8 units, 1 for sale, 1 in contract, the land purchase left out', [u.total, u.seen, u.listed, u.contract, u.sold, u.left, u.offElliman], [8, 2, 1, 1, 0, 7, 6]);
  check('Casa: proof seen turns on', casa.overview.proofSeen, true);
  check('Casa: listed and contract milestones from Elliman; the day we first read a unit is no listing day', [casa.milestones.listedUnits.done, casa.milestones.listedUnits.on, casa.milestones.listedUnits.source, casa.milestones.listedUnits.approx, casa.milestones.contractsSales.on],
    [true, undefined, 'Elliman', true, '2026-09-10']);
  check('Casa: the fills are logged as Elliman, in plain words', db.T.changes.filter(x => x.dev_project_id === 'casa').map(x => [x.source, x.note]),
    [['DE', 'Listed units: From Elliman'], ['DE', 'Contracts & sales: From Elliman']]);
  check('401 Brown: a hand tick is never changed; proof stays on', [brown.milestones.listedUnits.source, brown.overview.proofSeen], ['Matt', true]);

  const n = db.updates, nc = db.T.changes.length;
  await storeUnits(db, { now: NOW, log: () => {} });
  check('a second morning with nothing new writes nothing', [db.updates - n, db.T.changes.length - nc], [0, 0]);

  // proof never turns off, even when every unit drops out
  db.T.de_listings = [];
  await storeUnits(db, { now: NOW, log: () => {} });
  check('proof seen never turns off', db.T.dev_projects.find(d => d.id === 'casa').overview.proofSeen, true);

  // a conflict reads the row again and saves once more
  db = fakeDb(world());
  db.conflictOnce = 'casa';
  await storeUnits(db, { now: NOW, log: () => {} });
  check('a conflict is tried once more and saved', !!(db.T.dev_projects.find(d => d.id === 'casa').overview.units), true);

  // no developments: nothing else is read
  db = fakeDb(Object.assign(world(), { dev_projects: [] }));
  await storeUnits(db, { now: NOW });
  check('no developments, no other reads', db.reads.length, 1);

  console.log(pass + ' passed' + (failures.length ? ', ' + failures.length + ' failed' : ''));
  failures.forEach(f => console.log('\n  FAIL ' + f));
  process.exit(failures.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
