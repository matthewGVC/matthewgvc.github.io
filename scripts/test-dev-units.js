/* ============================================================
   Tests for helper/dev-units.js: Elliman's units inside a development (Le Reve,
   Casa Avenida) made and moved as deals of that development (decision 72), and
   what the Overview and Errors page do with them. Against an in-memory fake,
   never the real database.

   Plain Node:  node scripts/test-dev-units.js
   ============================================================ */
'use strict';

process.env.GVC_HELPER_HOME = require('fs').mkdtempSync(require('path').join(require('os').tmpdir(), 'gvc-units-'));
const fs = require('fs'), os = require('os'), path = require('path');
const { syncDevUnits } = require('../helper/dev-units.js');
const { matchTask } = require('../helper/asana/link.js');
const W = require('../assets/js/workspace-data.js');
const M = require('../assets/js/match-check.js');

let pass = 0;
const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}

/* ---------- an in-memory database with the helper client's shape ---------- */
function fakeDb(seed) {
  const T = { properties: [], changes: [], sync_runs: [], de_listings: [], dev_projects: [], places: [], buildings: [] };
  Object.keys(seed || {}).forEach(k => { T[k] = seed[k].map(r => Object.assign({ version: 1 }, r)); });
  let n = 0;
  const matches = (row, m) => Object.keys(m || {}).every(k => String(row[k]) === String(m[k]));
  return {
    T,
    ready: () => true,
    select: async (t, m) => T[t].filter(r => matches(r, m)).map(r => JSON.parse(JSON.stringify(r))),
    insert: async (t, rows) => [].concat(rows).map(r => { const x = Object.assign({ id: t + '-' + (++n), version: 1 }, r); T[t].push(x); return JSON.parse(JSON.stringify(x)); }),
    upsert: async (t, rows, key) => [].concat(rows).map(r => {
      const hit = T[t].find(x => x[key] === r[key]);
      if (hit) return Object.assign(hit, r);
      const x = Object.assign({}, r); T[t].push(x); return x;
    }),
    update: async (t, m, patch, o) => {
      const hits = T[t].filter(r => matches(r, m) && (!o || o.version === undefined || r.version === o.version));
      if (o && o.version !== undefined && !hits.length) { const e = new Error('conflict'); e.name = 'ConflictError'; throw e; }
      hits.forEach(r => { Object.assign(r, patch); if (r.version !== undefined) r.version++; });
      return hits;
    }
  };
}

const NOW = new Date('2026-11-05T07:00:00Z');
const LE_REVE = { id: 'd-lr', slug: 'le-reve', label: 'Le Reve', market: 'FL', archived_at: null };
const CASA = { id: 'd-ca', slug: 'casa-avenida', label: 'Casa Avenida', market: 'FL', archived_at: null };
// a de_listings row as the Elliman read keeps it (street as Elliman writes it)
function unit(id, u, status, extra) {
  return Object.assign({ de_listing_id: id, feed: 'featured', kind: 'sale', gvc_listed: true, ignored: false, property_id: null,
    raw: { street: '200 E BOCA RATON RD', unit: u, status, city: 'Boca Raton', state: 'FL' } }, extra);
}
function run(db) { const logged = []; return syncDevUnits(db, { now: NOW, log: m => logged.push(m) }).then(out => Object.assign(out, { logged })); }

(async () => {
  /* ---------- a unit on Elliman becomes a deal in its development ---------- */
  let db = fakeDb({ dev_projects: [LE_REVE, CASA], de_listings: [unit('7001', 'B', 'Active')] });
  let out = await run(db);
  const b = db.T.properties[0];
  check('Le Reve\'s Elliman unit is created', [out.created, out.moved, db.T.properties.length], [1, 0, 1]);
  check('Le Reve\'s Elliman unit: one deal in that development', [b.dev_project_id, b.asana_gid, b.stage, b.stage_source, b.de_listing_id, b.kind, b.market,
    b.folder_state, !!b.place_id, b.core],
    ['d-lr', null, 'Live', 'DE', '7001', 'sale', 'FL', 'unlinked', true, { address: '200 E Boca Raton Rd', unit: 'B', city: 'Boca Raton', state: 'FL' }]);
  check('Le Reve\'s Elliman unit: the Elliman row points at it', db.T.de_listings[0].property_id, b.id);
  check('Le Reve\'s Elliman unit: its place is in the development', db.T.places.map(p => [p.id === b.place_id, p.dev_project_id]), [[true, 'd-lr']]);
  check('Le Reve\'s Elliman unit: logged as found on Elliman, source DE', db.T.changes.map(c => [c.field, c.new_value, c.source]),
    [[null, null, 'DE'], ['stage', 'Live', 'DE'], ['kind', 'sale', 'DE']]);
  check('Le Reve\'s Elliman unit: nothing logged as a problem', out.logged, []);

  /* ---------- unit E: the E in "200 E Boca Raton Rd" is not the unit ---------- */
  db = fakeDb({ dev_projects: [LE_REVE], de_listings: [unit('7001', 'B', 'Active'), unit('7003', 'E', 'Active'),
    unit('7004', 'C', 'Active', { property_id: 'p-old' })],
  properties: [{ id: 'p-old', slug: 'old-slug', label: 'Old label', stage: 'Live', stage_source: 'DE', dev_project_id: 'd-lr', asana_gid: null, de_listing_id: '7004',
    kind: 'sale', core: { address: '200 E Boca Raton Rd', unit: 'C' } }] });
  await run(db);
  const byDe = id => db.T.properties.find(p => p.de_listing_id === id);
  check('unit E keeps its unit', [byDe('7003').slug, byDe('7003').label],
    ['200-e-boca-raton-rd-residence-e', '200 E Boca Raton Rd - E']);
  check('unit E keeps its unit: unit B differs', [byDe('7001').slug, byDe('7001').label],
    ['200-e-boca-raton-rd-residence-b', '200 E Boca Raton Rd - B']);
  check('an Elliman unit is named by the rule', byDe('7001').label, '200 E Boca Raton Rd - B');
  check('unit E keeps its unit: a place each', db.T.places.length, 2);
  check('an older unit is renamed on the next run', [byDe('7004').slug, byDe('7004').label,
    db.T.changes.filter(c => c.property_id === 'p-old').map(c => [c.field, c.old_value, c.new_value, c.note, c.source])],
    ['old-slug', '200 E Boca Raton Rd - C', [['label', 'Old label', '200 E Boca Raton Rd - C', 'Named by the naming rule', 'DE']]]);
  {   // one a client's task holds, or held until its name was put right: its old name is not logged
    const oldOf = async asana => { const d = fakeDb({ dev_projects: [LE_REVE], de_listings: [unit('7004', 'C', 'Active', { property_id: 'p-old' })], properties: [{ id: 'p-old', slug: 'old-slug', label: 'Old label', stage: 'Live', stage_source: 'DE',
      dev_project_id: 'd-lr', asana_gid: null, asana, de_listing_id: '7004', kind: 'sale', core: { address: '200 E Boca Raton Rd', unit: 'C' } }] }); await run(d);
      return d.T.changes.filter(c => c.property_id === 'p-old' && c.field === 'label').map(c => c.old_value); };
    check('a unit under a client\'s task: renamed, its old name not logged', [await oldOf({ fields: { 'Deal Side': 'Buy Side' } }), await oldOf({ fields: { 'Deal Side': 'List Side' }, wasTheirs: true }), await oldOf({ fields: { 'Deal Side': 'List Side' } })], [[null], [null], ['Old label']]);
  }

  /* a slug someone already has gets the Elliman id on the end */
  db = fakeDb({ dev_projects: [LE_REVE], de_listings: [unit('7123456', 'B', 'Active')],
    properties: [{ id: 'p-x', slug: '200-e-boca-raton-rd-residence-b', stage: 'Archived', kind: 'sale', core: { address: '200 E Boca Raton Rd', unit: 'B' } }] });
  await run(db);
  check('a slug clash gets a suffix', byDe('7123456').slug, '200-e-boca-raton-rd-residence-b-123456');

  /* Casa Avenida lists its units at 102 SE 5th Ave */
  db = fakeDb({ dev_projects: [LE_REVE, CASA], de_listings: [unit('7201', '2', 'Active', { raw: { street: '102 SE 5TH AVE', unit: '2', status: 'Active', city: 'Delray Beach', state: 'FL' } })] });
  await run(db);
  check('Casa Avenida\'s unit 2 joins Casa Avenida', [db.T.properties.length, db.T.properties[0].dev_project_id, db.T.properties[0].slug], [1, 'd-ca', '102-se-5th-ave-residence-2']);

  /* Elliman renames a unit: the deal, its label and its place follow; its slug (the page's address) stays */
  const casa = (u, seen, over) => Object.assign(unit('7201', u, 'Pending', { property_id: 'p-8', last_seen: seen, raw: { street: '102 SE 5TH AVE', unit: u, status: 'Pending', city: 'Delray Beach', state: 'FL' } }), over || {});
  const eight = () => ({ id: 'p-8', slug: '102-se-5th-ave-residence-8', label: '102 SE 5th Ave - 8', stage: 'In contract', stage_source: 'DE', dev_project_id: 'd-ca', market: 'FL', asana_gid: null, de_listing_id: '7201',
    kind: 'sale', units: ['8'], place_id: 'pl-8', core: { address: '102 SE 5th Ave', unit: '8', city: 'Delray Beach', beds: 4 } });
  const pl8 = { id: 'pl-8', slug: '102-se-5th-ave-residence-8', key: 'FL|102 se 5|8', address: '102 SE 5th Ave', town: 'Delray Beach', market: 'FL', dev_project_id: 'd-ca' };
  db = fakeDb({ dev_projects: [CASA], places: [pl8], properties: [eight()], de_listings: [casa('A', '2026-11-05T07:00:00Z')] });
  await run(db); await run(db);
  const now8 = db.T.properties[0];
  check('a unit Elliman renames is followed, once', [db.T.properties.length, now8.label, now8.core.unit, now8.core.beds, now8.units, now8.slug, now8.place_id, db.T.places.length, db.T.places[0].key,
    db.T.changes.map(c => [c.field, c.old_value, c.new_value])],
    [1, '102 SE 5th Ave - A', 'A', 4, ['A'], '102-se-5th-ave-residence-8', 'pl-8', 1, 'FL|102 se 5|A', [['unit', '8', 'A'], ['label', '102 SE 5th Ave - 8', '102 SE 5th Ave - A']]]);
  db = fakeDb({ dev_projects: [CASA], places: [pl8], properties: [eight()], de_listings: [casa('A', '2026-11-05T07:00:00Z'), casa('8', '2026-11-05T07:00:00Z', { de_listing_id: '7299' })] });
  await run(db);
  check('not while Elliman\'s other list still has the old name', [db.T.properties[0].core.unit, db.T.changes.length], ['8', 0]);
  db = fakeDb({ dev_projects: [CASA], places: [pl8], properties: [eight(), Object.assign(eight(), { id: 'p-a', slug: 'a', de_listing_id: '7300', label: '102 SE 5th Ave - A', units: ['A'], place_id: null, core: { address: '102 SE 5th Ave', unit: 'A' } })], de_listings: [casa('A', '2026-11-05T07:00:00Z')] });
  out = await run(db);
  check('not when another home already has the name, and it is logged', [db.T.properties[0].core.unit, out.logged.length], ['8', 1]);

  /* ---------- stage ---------- */
  db = fakeDb({ dev_projects: [LE_REVE], de_listings: [unit('7001', 'B', 'Pending'), unit('7002', 'C', 'ActiveUnderContract')] });
  await run(db);
  check('Pending and ActiveUnderContract read In contract', [byDe('7001').stage, byDe('7002').stage], ['In contract', 'In contract']);

  db = fakeDb({ dev_projects: [LE_REVE], de_listings: [unit('7001', 'B', 'Withdrawn'), unit('7002', 'C', 'Active'), unit('7003', 'E', 'Withdrawn', { property_id: 'p-e' })],
    properties: [{ id: 'p-e', slug: 'e', stage: 'Live', stage_source: 'DE', dev_project_id: 'd-lr', asana_gid: null, de_listing_id: '7003', kind: 'sale', core: {} }] });
  out = await run(db);
  check('an unknown status moves nothing and the rest still run', [out.created, out.moved, db.T.properties.length, byDe('7002').stage, byDe('7003').stage,
    db.T.de_listings.find(d => d.de_listing_id === '7001').property_id], [1, 0, 2, 'Live', 'Live', null]);
  check('an unknown status is logged, once a row', [out.logged.length, out.logged.every(l => /^dev units: .*Withdrawn/.test(l))], [2, true]);

  db = fakeDb({ dev_projects: [LE_REVE], de_listings: [unit('7001', 'B', 'Sold', { property_id: 'p-b' }), unit('7002', 'C', 'Rented', { kind: 'rental', property_id: 'p-c' })],
    properties: [{ id: 'p-b', slug: 'b', stage: 'Live', stage_source: 'DE', dev_project_id: 'd-lr', asana_gid: null, de_listing_id: '7001', kind: 'sale', label: '200 E Boca Raton Rd - B', core: { address: '200 E Boca Raton Rd', unit: 'B' } },
      { id: 'p-c', slug: 'c', stage: 'Live', stage_source: 'DE', dev_project_id: 'd-lr', asana_gid: null, de_listing_id: '7002', kind: 'rental', label: '200 E Boca Raton Rd - C', core: { address: '200 E Boca Raton Rd', unit: 'C' } }] });
  out = await run(db);
  check('Sold and Rented on Elliman archive', [out.moved, byDe('7001').stage, byDe('7002').stage, byDe('7001').stage_source], [2, 'Archived', 'Archived', 'DE']);
  check('Sold and Rented on Elliman archive: one changes row each', db.T.changes.map(c => [c.property_id, c.field, c.old_value, c.new_value, c.source]),
    [['p-b', 'stage', 'Live', 'Archived', 'DE'], ['p-c', 'stage', 'Live', 'Archived', 'DE']]);

  db = fakeDb({ dev_projects: [LE_REVE], de_listings: [unit('7001', 'B', 'ActiveUnderContract', { property_id: 'p-b' }), unit('7002', 'C', 'ActiveUnderContract', { kind: 'rental', property_id: 'p-c' })],
    properties: [{ id: 'p-b', slug: 'b', stage: 'Live', stage_source: 'DE', dev_project_id: 'd-lr', asana_gid: null, de_listing_id: '7001', kind: 'sale', label: '200 E Boca Raton Rd - B', core: { address: '200 E Boca Raton Rd', unit: 'B' } },
      { id: 'p-c', slug: 'c', stage: 'Live', stage_source: 'DE', dev_project_id: 'd-lr', asana_gid: null, de_listing_id: '7002', kind: 'rental', label: '200 E Boca Raton Rd - C', core: { address: '200 E Boca Raton Rd', unit: 'C' } }] });
  await run(db);
  check('a move is logged in the stage\'s own words, never Elliman\'s code', db.T.changes.map(c => c.note), ['Elliman shows it In contract', 'Elliman shows it Lease signed']);

  /* ---------- stage 4: a unit comes back, and a unit Elliman stopped listing is Off market ---------- */
  const row = (id, stage, src) => ({ id: 'p-' + id, slug: id, stage, stage_source: src || 'DE', dev_project_id: 'd-lr', asana_gid: null, de_listing_id: id, kind: 'sale', label: '200 E Boca Raton Rd - B', core: { address: '200 E Boca Raton Rd', unit: 'B' } });
  db = fakeDb({ dev_projects: [LE_REVE], de_listings: [unit('7001', 'B', 'Active', { property_id: 'p-7001', last_seen: '2026-11-04T07:00:00Z' })], properties: [row('7001', 'Archived')] });
  out = await run(db);
  check('a unit Elliman shows Active again after Sold comes back from Archived to Live', [out.moved, byDe('7001').stage, byDe('7001').stage_source, db.T.changes.map(c => [c.field, c.old_value, c.new_value, c.note])],
    [1, 'Live', 'DE', [['stage', 'Archived', 'Live', 'Elliman shows it Live']]]);
  db = fakeDb({ dev_projects: [LE_REVE], de_listings: [unit('7001', 'B', 'Active', { property_id: 'p-7001', last_seen: '2026-09-20T07:00:00Z' })], properties: [row('7001', 'Live')] });
  out = await run(db);
  check('a unit Elliman stopped listing (last seen 46 days ago) moves to Off market, in its own words', [out.moved, byDe('7001').stage, byDe('7001').stage_source, db.T.changes.map(c => [c.field, c.old_value, c.new_value, c.note, c.source])],
    [1, 'Off market', 'DE', [['stage', 'Live', 'Off market', 'No longer on Elliman', 'DE']]]);
  out = await run(db);
  check('a unit already Off market for that reason moves nothing on the next run', [out.moved, db.T.changes.length], [0, 1]);
  db.T.de_listings[0].last_seen = '2026-11-05T06:00:00Z';
  out = await run(db);
  check('Elliman lists it again: it follows Elliman back to Live', [out.moved, byDe('7001').stage], [1, 'Live']);
  db = fakeDb({ dev_projects: [LE_REVE], de_listings: [unit('7001', 'B', 'Sold', { property_id: 'p-7001', last_seen: '2026-08-01T07:00:00Z' })], properties: [row('7001', 'Archived')] });
  out = await run(db);
  check('a Sold unit not seen for months stays Archived (not Off market)', [out.moved, byDe('7001').stage], [0, 'Archived']);
  db = fakeDb({ dev_projects: [LE_REVE], de_listings: [unit('7001', 'B', 'Active', { property_id: 'p-7001', last_seen: '2026-10-07T07:00:00Z' })], properties: [row('7001', 'Live')] });
  out = await run(db);
  check('a unit seen 29 days ago is still listed', [out.moved, byDe('7001').stage], [0, 'Live']);
  db = fakeDb({ dev_projects: [LE_REVE], de_listings: [unit('7001', 'B', 'Active', { property_id: 'p-7001', last_seen: '2026-09-20T07:00:00Z' })], properties: [row('7001', 'Live', 'Matt')] });
  out = await run(db);
  check('a stage someone else set is left alone, gone or not', [out.moved, byDe('7001').stage], [0, 'Live']);
  db = fakeDb({ dev_projects: [LE_REVE], de_listings: [unit('7001', 'B', 'Active', { last_seen: '2026-09-20T07:00:00Z' })] });
  out = await run(db);
  check('a gone unit found for the first time is made Off market', [out.created, db.T.properties[0].stage], [1, 'Off market']);

  /* ---------- one unit, two feeds, two ids (a unit that sells) ---------- */
  const tx = (id, u, status, extra) => unit(id, u, status, Object.assign({ feed: 'transactions' }, extra));
  const dealB = () => [{ id: 'p-b', slug: 'b', stage: 'Live', stage_source: 'DE', dev_project_id: 'd-lr', asana_gid: null, de_listing_id: '7001', kind: 'sale', label: '200 E Boca Raton Rd - B', core: { address: '200 E Boca Raton Rd', unit: 'B' } }];
  db = fakeDb({ dev_projects: [LE_REVE], properties: dealB(), de_listings: [unit('7001', 'B', 'Active', { property_id: 'p-b', last_seen: '2026-09-01T07:00:00Z' }),
    tx('9001', 'B', 'Sold', { last_seen: '2026-11-05T06:00:00Z' })] });
  out = await run(db);
  check('a sold unit with a new transactions id: no second deal, Archived, never Off market', [out.created, out.moved, db.T.properties.length, byDe('7001').stage,
    db.T.changes.map(c => [c.field, c.old_value, c.new_value, c.note])], [0, 1, 1, 'Archived', [['stage', 'Live', 'Archived', 'Elliman shows it Sold']]]);
  check('a sold unit with a new transactions id: the transactions row is linked to the deal', db.T.de_listings.map(d => d.property_id), ['p-b', 'p-b']);
  out = await run(db);
  check('a sold unit with a new transactions id: run twice, nothing new', [out.created, out.moved, db.T.properties.length, db.T.changes.length], [0, 0, 1, 1]);
  // the same unit, linked only through the deal's core (no row linked yet)
  db = fakeDb({ dev_projects: [LE_REVE], properties: dealB(), de_listings: [tx('9001', 'B', 'Sold', { last_seen: '2026-11-05T06:00:00Z' })] });
  db.T.properties[0].de_listing_id = '7777';
  out = await run(db);
  check('an unlinked transactions row joins the dev deal at that unit', [out.created, db.T.properties.length, byDe('7777').stage, db.T.de_listings[0].property_id], [0, 1, 'Archived', 'p-b']);
  db = fakeDb({ dev_projects: [LE_REVE], properties: dealB(), de_listings: [unit('7001', 'B', 'Active', { property_id: 'p-b', last_seen: '2026-09-01T07:00:00Z' }),
    tx('9001', 'B', 'Sold', { last_seen: '2026-11-05T06:00:00Z' })] });
  db.T.properties[0].stage = 'Archived';
  out = await run(db);
  check('featured row stale, transactions Sold row fresh: stays Archived', [out.moved, byDe('7001').stage, db.T.properties.length], [0, 'Archived', 1]);
  db = fakeDb({ dev_projects: [LE_REVE], properties: dealB(), de_listings: [unit('7001', 'B', 'Active', { property_id: 'p-b', last_seen: '2026-09-01T07:00:00Z' }),
    tx('9001', 'B', 'ActiveUnderContract', { last_seen: '2026-11-05T06:00:00Z' })] });
  out = await run(db);
  check('featured row stale, another row fresh and not sold: follows the fresh row', [out.moved, byDe('7001').stage], [1, 'In contract']);
  db = fakeDb({ dev_projects: [LE_REVE], properties: dealB(), de_listings: [unit('7001', 'B', 'Active', { property_id: 'p-b', last_seen: '2026-09-01T07:00:00Z' }),
    tx('9001', 'B', 'Active', { last_seen: '2026-09-10T06:00:00Z' })] });
  out = await run(db);
  check('both rows stale and not sold: Off market, once', [out.moved, byDe('7001').stage, db.T.changes.map(c => c.note)], [1, 'Off market', ['No longer on Elliman']]);
  db = fakeDb({ dev_projects: [LE_REVE], de_listings: [unit('7001', 'B', 'Active', { last_seen: '2026-11-04T06:00:00Z' }), tx('9001', 'B', 'Sold', { last_seen: '2026-11-05T06:00:00Z' })] });
  out = await run(db);
  check('two unlinked rows of one unit make one deal, both linked', [out.created, db.T.properties.length, db.T.properties[0].stage, db.T.de_listings.map(d => d.property_id === db.T.properties[0].id)], [1, 1, 'Archived', [true, true]]);

  /* ---------- left alone ---------- */
  db = fakeDb({ dev_projects: [LE_REVE], de_listings: [unit('7301', '1', 'Active', { raw: { street: '12 OTHER ST', unit: '1', status: 'Active', city: 'Boca Raton', state: 'FL' } })] });
  out = await run(db);
  check('a street that\'s no development\'s is left alone', [out.created, db.T.properties.length, db.T.places.length], [0, 0, 0]);

  db = fakeDb({ dev_projects: [Object.assign({}, LE_REVE, { archived_at: '2026-10-01T00:00:00Z' })], de_listings: [unit('7001', 'B', 'Active')] });
  out = await run(db);
  check('an archived development makes nothing', [out.created, db.T.properties.length], [0, 0]);

  db = fakeDb({ dev_projects: [LE_REVE], de_listings: [unit('7001', 'B', 'Active', { gvc_listed: false }), unit('7002', 'C', 'Active', { ignored: true })] });
  out = await run(db);
  check('not ours, or set aside: nothing made', [out.created, db.T.properties.length], [0, 0]);

  /* ---------- run twice, nothing new ---------- */
  db = fakeDb({ dev_projects: [LE_REVE], de_listings: [unit('7001', 'B', 'Active'), unit('7002', 'C', 'Sold')] });
  await run(db);
  const counts = () => [db.T.properties.length, db.T.places.length, db.T.changes.length, db.T.properties.map(p => p.version)];
  const first = counts();
  out = await run(db);
  check('run twice, nothing new', [out.created, out.moved, counts()], [0, 0, first]);

  /* ---------- a later Asana task takes it over ---------- */
  db = fakeDb({ dev_projects: [LE_REVE], de_listings: [unit('7001', 'B', 'Active')] });
  await run(db);
  const made = db.T.properties[0];
  check('a later Asana task takes it over: matchTask finds the unit', matchTask({ gid: 'g-b', name: '200 E Boca Raton Rd - B', fields: {} },
    { properties: db.T.properties, pitches: [] }, 'listing'), { propertyId: made.id });
  made.asana_gid = 'g-b'; made.stage_source = 'Asana';
  db.T.de_listings[0].raw.status = 'Sold';
  out = await run(db);
  check('a later Asana task takes it over: Elliman no longer moves its stage', [out.moved, made.stage], [0, 'Live']);

  /* ---------- the Overview and the Errors page ---------- */
  const deal = { id: 'p-u', slug: '200-e-boca-raton-rd-residence-b', label: '200 E Boca Raton Rd, Residence B', kind: 'sale', market: 'FL', stage: 'Live',
    stage_source: 'DE', dev_project_id: 'd-lr', asana_gid: null, de_listing_id: '7001', folder_state: 'unlinked', core: { address: '200 E Boca Raton Rd', unit: 'B' } };
  const flagsOf = p => (W.buildJobs({ properties: [p], pitches: [], devProjects: [], changes: [] }, '2026-11-05')[0] || {}).flags;
  check('no Link folder flag', [flagsOf(deal), flagsOf(Object.assign({}, deal, { asana_gid: 'g-1' })).map(f => f.k)], [[], ['link']]);
  check('no Errors lines', [M.check(deal, { now: NOW }), M.check(Object.assign({}, deal, { asana_gid: 'g-1', asana: { gone: NOW } }), { now: NOW }).length > 0], [[], true]);

  /* ---------- Sync now makes the units too (helper/de-sync.js) ---------- */
  const { syncNow } = require('../helper/de-sync.js');
  const SYN = path.join(__dirname, '..', 'helper', 'fixtures', 'synthetic');
  const gvc = async () => ({ gvcListed: true, line: 'Douglas Elliman: Test Agent' });
  const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-units-sync-'));
  db = fakeDb({ dev_projects: [LE_REVE], de_listings: [unit('7001', 'B', 'Active')] });
  out = await syncNow({ cfg: {}, client: db, courtesy: gvc, fixturesDir: SYN, outDir: tmp(), drive: false, lnks: [] });
  check('Sync now makes the units too', [out.report.ok, db.T.properties.filter(p => p.dev_project_id === 'd-lr').length, typeof out.changes], [true, 1, 'number']);
  const bad = tmp();
  fs.readdirSync(SYN).filter(f => f.endsWith('.json')).forEach(f => fs.copyFileSync(path.join(SYN, f), path.join(bad, f)));
  const p1 = path.join(bad, 'featured-sale-p1.json'), j = JSON.parse(fs.readFileSync(p1, 'utf8'));
  j.totalCount = (j.totalCount || 0) + 5;
  fs.writeFileSync(p1, JSON.stringify(j));
  db = fakeDb({ dev_projects: [LE_REVE], de_listings: [unit('7001', 'B', 'Active')] });
  out = await syncNow({ cfg: {}, client: db, courtesy: gvc, fixturesDir: bad, outDir: tmp(), drive: false, lnks: [] });
  check('Sync now makes the units too: an aborted read makes none', [out.report.ok, db.T.properties.length, db.T.de_listings[0].property_id], [false, 0, null]);

  if (failures.length) {
    console.log(pass + ' passed, ' + failures.length + ' failed\n');
    failures.forEach(f => console.log('  FAIL ' + f));
    process.exit(1);
  }
  console.log(pass + ' passed');
})().catch(e => { console.log('  FAIL ' + (e.stack || e)); process.exit(1); });
