/* ============================================================
   Tests for helper/seed-dev-facts.js — the one-off set-up of the developments. A fake client in memory;
   touches no database and no drive.

   Plain Node:  node scripts/test-seed-dev-facts.js
   ============================================================ */
'use strict';

const S = require('../helper/seed-dev-facts.js');

let pass = 0;
const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}

function fakeDb() {
  const T = {
    dev_projects: [
      { id: 'd-casa', slug: 'casa-avenida', label: 'Casa Avenida', market: 'FL', facts: {}, version: 3 },
      { id: 'd-reve', slug: 'le-reve', label: 'Le Reve', market: 'FL', facts: { developer: 'Hand Typed', sources: { developer: { from: 'Matt', on: '2026-12-01' } } }, version: 1 },
      { id: 'd-brown', slug: '401-brown-st', label: '401 Brown St', market: 'NJ', facts: {}, drive_folder: 'South Street Development Docs/1. Projects/401 Brown St, Brielle',
        folder_state: 'linked', scan: { files: ['x.pdf'] }, house_listing_id: 'p-house', version: 5 },
      { id: 'd-366', slug: '366-north-3rd-street', label: '366 North 3rd Street', market: 'NJ', facts: {}, version: 1 },
      { id: 'd-opus', slug: 'opus', label: 'Opus', market: 'NJ', facts: {}, version: 1 },
      { id: 'd-lumen', slug: 'the-lumen', label: 'The Lumen', market: 'NJ', facts: {}, version: 1 }
    ],
    properties: [
      { id: 'p-house', slug: '401-brown-st', side: 'list', stage: 'Prep', de_listing_id: '33712583', dev_project_id: 'd-brown', version: 7 },
      { id: 'p-buy', slug: '401-brown-st-275711', side: 'buy', stage: 'Sold', de_listing_id: null, dev_project_id: 'd-brown', version: 2 },
      { id: 'p-308', slug: '308-south-st', side: 'list', stage: 'Sold', de_listing_id: '15612261', dev_project_id: null, version: 4 }
    ],
    de_listings: [{ de_listing_id: '33712583', property_id: 'p-house' }],
    changes: []
  };
  const log = [];
  let n = 0;
  const hit = (row, m) => Object.keys(m || {}).every(k => String(row[k]) === String(m[k]));
  const client = {
    async select(t, m, cols) { return (T[t] || []).filter(r => hit(r, m)).map(r => JSON.parse(JSON.stringify(r))); },
    async insert(t, rows) {
      const out = [].concat(rows).map(r => Object.assign({ id: t + '-new-' + (++n), version: 1 }, r));
      T[t].push(...out); log.push('insert ' + t + (t === 'changes' ? '' : ' ' + out.map(r => r.slug).join(',')));
      return out;
    },
    async update(t, m, patch, o) {
      const m2 = Object.assign({}, m, o && o.version !== undefined ? { version: o.version } : {});
      const rows = T[t].filter(r => hit(r, m2));
      if (o && o.version !== undefined && !rows.length) throw new Error('conflict ' + t);
      // the unique column: two properties may not share a de_listing_id
      if (t === 'properties' && patch.de_listing_id && T.properties.some(r => r.de_listing_id === patch.de_listing_id && !rows.includes(r))) throw new Error('duplicate de_listing_id');
      rows.forEach(r => { Object.assign(r, patch); if (r.version !== undefined && t !== 'de_listings') r.version++; });
      log.push('update ' + t + ' ' + JSON.stringify(m) + ' ' + Object.keys(patch).join(','));
      return rows;
    }
  };
  return { T, client, log };
}
const FOLDERS = { drive: p => !/Peninsula/.test(p), ssdg: () => true };

(async () => {
  const db = fakeDb();
  const steps = S.plan(await S.read(db.client), FOLDERS);

  /* ---------- facts ---------- */
  const casa = steps.find(s => s.why === 'casa-avenida').patch.facts;
  check('Casa: the fact sheet facts', [casa.kind, casa.units, casa.completion, casa.town, casa.developer, casa.website],
    ['multi', 8, 'Q4 2027', 'Delray Beach', 'Kastelo & 4TRO', 'https://casaavenidadelray.com/']);
  check('Casa: each fact sourced to the fact sheet', [casa.sources.units.from, /1eHeMls/.test(casa.sources.units.url), casa.sources.kind], ['Fact sheet', true, undefined]);
  const reve = steps.find(s => s.why === 'le-reve').patch.facts;
  check('Le Reve: Matt\'s own developer stays', [reve.developer, reve.sources.developer.from], ['Hand Typed', 'Matt']);
  check('Le Reve: checked when the sheet was last edited', [reve.checkedOn, reve.completion, reve.units], ['2026-05-08', 'Q3 2026', 5]);
  const lbi = steps.find(s => s.why === '366-north-3rd-street').patch;
  check('366 N 3rd: a house in Surf City, its South Street folder', [lbi.facts.kind, lbi.facts.town, lbi.ssdg_folder], ['sfh', 'Surf City', '366 N 3rd St, LBI']);
  check('Opus: a house, no South Street folder', [steps.find(s => s.why === 'opus').patch.facts.kind, 'ssdg_folder' in steps.find(s => s.why === 'opus').patch], ['sfh', false]);
  check('The Lumen: kind written', steps.find(s => s.why === 'the-lumen').patch.facts, { kind: 'multi' });
  check('no price in any step', steps.some(s => /price|\$/i.test(JSON.stringify(s))), false);

  /* ---------- 401 Brown ---------- */
  const brown = steps.find(s => s.why === '401-brown-st').patch;
  check('401 Brown: folder cleared, unlinked, scan nulled', [brown.drive_folder, brown.folder_state, brown.scan], [null, 'unlinked', null]);
  const order = steps.filter(s => /401 Brown St (house|land)|Elliman 33712583/.test(s.why)).map(s => s.why);
  check('401 Brown: the Elliman link moves in unique-column order', order,
    ['401 Brown St house: Elliman link off', '401 Brown St land purchase: Elliman link on', 'Elliman 33712583 to the land purchase']);

  /* ---------- new rows ---------- */
  const adds = steps.filter(s => s.op === 'insert').map(s => [s.row.slug, s.row.status, s.row.folder_state]);
  check('new rows', adds, [['308-south-st', 'finished', 'linked'], ['amalfi', 'dormant', 'linked'], ['edge', 'dormant', 'linked'],
    ['belmar', 'dormant', 'linked'], ['peninsula-ave', 'dormant', 'unlinked']]);
  const s308 = steps.find(s => s.op === 'insert' && s.row.slug === '308-south-st').row;
  check('308 South: its sold listing is the house, South Street folder, Brielle', [s308.house_listing_id, s308.ssdg_folder, s308.facts.town, s308.facts.kind],
    ['p-308', '308 South St, Brielle', 'Brielle', 'sfh']);
  check('308 South: the listing joins it', steps.some(s => s.op === 'link-house' && s.match.id === 'p-308'), true);

  /* ---------- a missing South Street folder stops the run ---------- */
  let err = null;
  try { S.plan(await S.read(fakeDb().client), { drive: () => true, ssdg: n => !/LBI/.test(n) }); } catch (e) { err = e.message; }
  check('missing South Street folder: stops', err, 'South Street folder not found: 366 N 3rd St, LBI');

  /* ---------- apply, then a second run changes nothing ---------- */
  await S.apply(db.client, steps, new Date('2026-12-15T02:00:00Z'));
  check('applied: the house lost the link, the land purchase has it', [db.T.properties.find(p => p.id === 'p-house').de_listing_id, db.T.properties.find(p => p.id === 'p-buy').de_listing_id,
    db.T.de_listings[0].property_id], [null, '33712583', 'p-buy']);
  const d308 = db.T.dev_projects.find(d => d.slug === '308-south-st');
  check('applied: 308 South listing points at its development', db.T.properties.find(p => p.id === 'p-308').dev_project_id, d308.id);
  check('applied: every change logged by the seed', db.T.changes.length > 0 && db.T.changes.every(c => c.source === 'seed' && c.note === S.NOTE), true);
  check('applied: the 401 Brown folder change is logged', db.T.changes.some(c => c.dev_project_id === 'd-brown' && c.field === 'drive_folder'), true);
  const again = S.plan(await S.read(db.client), FOLDERS);
  check('second run: nothing to change', again.map(s => s.why), []);

  /* ---------- a run stopped half way finishes on the next ---------- */
  {
    const h = fakeDb();
    const st = S.plan(await S.read(h.client), FOLDERS);
    // only the house's link came off, and 308 South was made but its listing never joined it
    const upTo = st.findIndex(s => s.why === '401 Brown St house: Elliman link off');
    const ins = st.find(s => s.op === 'insert' && s.row.slug === '308-south-st');
    await S.apply(h.client, st.slice(0, upTo + 1).concat([ins]), new Date('2026-12-15T02:00:00Z'));
    const rest = S.plan(await S.read(h.client), FOLDERS).map(s => s.why);
    check('half way: the land purchase still gets the link, and 308 South\'s listing still joins it', [rest.includes('401 Brown St land purchase: Elliman link on'), rest.includes('308 South St: its sold listing joins it') || rest.some(w => /its sold listing joins it/.test(w))], [true, true]);
    await S.apply(h.client, S.plan(await S.read(h.client), FOLDERS), new Date('2026-12-15T02:05:00Z'));
    check('half way: then everything is in place', [h.T.properties.find(p => p.id === 'p-buy').de_listing_id, !!h.T.properties.find(p => p.id === 'p-308').dev_project_id, S.plan(await S.read(h.client), FOLDERS).length], ['33712583', true, 0]);
  }

  if (failures.length) { console.error('FAIL ' + failures.length + '\n  ' + failures.join('\n  ')); process.exit(1); }
  console.log('ok ' + pass + ' checks');
})().catch(e => { console.error(e); process.exit(1); });
