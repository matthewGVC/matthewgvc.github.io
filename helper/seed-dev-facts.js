/* ============================================================
   SEED DEV FACTS — sets up the developments for the New Dev board (new-dev plan, A4). One-off.

     node helper/seed-dev-facts.js            → dry run: checks every folder and prints each change; writes nothing
     node helper/seed-dev-facts.js --apply    → makes the changes (go-live only, after node helper/backup.js)

   What it does (Matt's answers, 2026-12-14 04:34 UTC):
     - facts: Casa Avenida and Le Reve from their fact sheets (source 'Fact sheet', the doc link); every NJ house
       kind 'sfh' with its town from its South Street folder name; facts.kind on every row. Never a price. A fact
       Matt set by hand (source 'Matt') is never overwritten.
     - ssdg_folder: the South Street folder of each NJ house (read-only folders; only the name is stored).
     - 401 Brown St: its folder pointed inside South Street Development Docs, so drive_folder is cleared,
       folder_state goes to 'unlinked' and scan (file names read from there) is nulled. Its house listing was
       matched to Elliman listing 33712583, which is our land purchase (Sold): the link moves to the buy-side
       row, in the order the unique column allows (clear the house's de_listing_id, set the buy row's, then
       de_listings.property_id). The house listing's own folder isn't touched.
     - new rows: 308 South St (finished, its sold listing as the house), and the possible returns Amalfi,
       Edge, Belmar and Peninsula Ave (dormant). folder_state 'linked' only when the folder is there.
   Every change is logged in changes (source 'seed', note "Set up for new developments 2026-12").
   A second run changes nothing. Nothing here touches Asana or Drive.
   ============================================================ */
'use strict';

const NOTE = 'Set up for new developments 2026-12';
const CASA_DOC = 'https://docs.google.com/document/d/1eHeMlsHN-iCe1R5zIN81WgkRe-DF1AwGDz5rd-Dd2tw/edit';
const REVE_DOC = 'https://docs.google.com/document/d/1KcppoPnFc3LeJ9kz4RX0Wo-0Ke8Rya3p2f9P1V5a5UY/edit';
const LAND_DE = '33712583';   // 401 Brown St's land purchase on Elliman (Sold)

const sheet = (doc, on) => ({ from: 'Fact sheet', url: doc, on });
function withSources(facts, src) {
  const sources = {};
  Object.keys(facts).forEach(k => { if (k !== 'kind' && k !== 'checkedOn') sources[k] = src; });
  return Object.assign({}, facts, { sources });
}
/* the facts each existing development gets; checked = the day the fact sheet was read */
const FACTS = {
  'casa-avenida': withSources({ kind: 'multi', units: 8, completion: 'Q4 2027', town: 'Delray Beach', developer: 'Kastelo & 4TRO',
    architect: 'RWB-Linares Architecture', builder: 'Urbano Procida', interiors: 'Stef Leonel & Ava Gray', size: '2,900–3,300 sq ft',
    website: 'https://casaavenidadelray.com/', checkedOn: '2026-12-14' }, sheet(CASA_DOC, '2026-12-14')),
  // the fact sheet was last edited 2026-05-08 and still says Q3 2026: the card will say it may be out of date
  'le-reve': withSources({ kind: 'multi', units: 5, completion: 'Q3 2026', town: 'Boca Raton', developer: 'Advanced Development Group',
    architect: 'Netta Architects', builder: 'EAJ', size: 'About 4,600 sq ft', website: 'https://lerevebocaraton.com/', checkedOn: '2026-05-08' }, sheet(REVE_DOC, '2026-05-08')),
  'the-lumen': { kind: 'multi' },
  'westwood': { kind: 'multi' },
  'opus': { kind: 'sfh' }
};
/* NJ houses: the South Street folder and the town its name gives */
const SSDG = {
  '304-union-ln': ['304 Union Ln, Brielle', 'Brielle'],
  '308-south-st': ['308 South St, Brielle', 'Brielle'],
  '315-foreman-ave': ['315 Forman, Point Pleasant Beach', 'Point Pleasant Beach'],
  '366-north-3rd-street': ['366 N 3rd St, LBI', 'Surf City'],
  '401-brown-st': ['401 Brown St, Brielle', 'Brielle'],
  '405-old-bridge-rd': ['405 Old Bridge Rd, Brielle', 'Brielle'],
  '610-agnes': ['610 Agnes Ave, Brielle', 'Brielle'],
  '619-bradley': ['619 Bradley Avenue, Brielle', 'Brielle'],
  '806-riverview-drive': ['806 Riverview Dr, Brielle', 'Brielle']
};
const NEW_ROWS = [
  { slug: '308-south-st', label: '308 South St', market: 'NJ', status: 'finished', drive_folder: 'GVC - New Jersey/New Development/308 South Street', house: '308-south-st' },
  { slug: 'amalfi', label: 'Amalfi', market: 'FL', status: 'dormant', drive_folder: 'GVC - Florida/New Development/4 - Amalfi', kind: 'multi' },
  { slug: 'edge', label: 'Edge', market: 'FL', status: 'dormant', drive_folder: 'GVC - Florida/New Development/2 - Edge', kind: 'multi' },
  { slug: 'belmar', label: 'Belmar', market: 'NJ', status: 'dormant', drive_folder: 'GVC - New Jersey/New Development/Belmar', kind: 'multi' },
  { slug: 'peninsula-ave', label: 'Peninsula Ave', market: 'NJ', status: 'dormant', drive_folder: 'GVC - New Jersey/New Development/Peninsula Avenue', kind: 'multi' }
];

const canon = v => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.keys(x).sort().reduce((o, y) => { o[y] = x[y]; return o; }, {}) : x));
const same = (a, b) => canon(a === undefined ? null : a) === canon(b === undefined ? null : b);
const hasPrice = v => /price|\$/i.test(canon(v));

/* the seed's facts over what's stored: a fact Matt set stays; returns the merged facts */
function mergeFacts(stored, seed) {
  const out = JSON.parse(JSON.stringify(stored || {})), src = out.sources || {};
  Object.keys(seed).forEach(k => {
    if (k === 'sources') return;
    if (src[k] && src[k].from === 'Matt') return;
    out[k] = seed[k];
    if (seed.sources && seed.sources[k]) { out.sources = out.sources || {}; out.sources[k] = seed.sources[k]; }
  });
  return out;
}
function factsFor(slug, market) {
  const f = FACTS[slug] ? JSON.parse(JSON.stringify(FACTS[slug])) : {};
  if (SSDG[slug]) Object.assign(f, { kind: 'sfh', town: SSDG[slug][1] }, f.sources ? {} : { sources: { town: { from: 'SSDG' } } });
  if (!f.kind) f.kind = 'multi';
  return f;
}

/* plan(state, exists) → the ordered steps; pure.
   state = { devs, houses (properties of 401 Brown and 308 South), landRow (de_listings 33712583) }
   exists = { drive(path) → bool, ssdg(name) → bool } */
function plan(state, exists) {
  const steps = [], devs = state.devs || [], props = state.houses || [];
  const bySlug = s => devs.find(d => d.slug === s);
  const step = (s) => { if (hasPrice(s.patch || s.row)) throw new Error('A price would be written: ' + s.why); steps.push(s); };

  devs.forEach(d => {
    const patch = {}, seedFacts = factsFor(d.slug, d.market), facts = mergeFacts(d.facts, seedFacts);
    if (!same(facts, d.facts || {})) patch.facts = facts;
    if (SSDG[d.slug]) {
      const name = SSDG[d.slug][0];
      if (!exists.ssdg(name)) throw new Error('South Street folder not found: ' + name);
      if (d.ssdg_folder !== name) patch.ssdg_folder = name;
    }
    if (d.slug === '401-brown-st' && /^South Street Development Docs\//.test(d.drive_folder || '')) {
      patch.drive_folder = null; patch.folder_state = 'unlinked'; patch.scan = null;
    }
    if (Object.keys(patch).length) step({ op: 'update', table: 'dev_projects', match: { id: d.id }, version: d.version, patch, why: d.slug });
  });

  // 401 Brown's Elliman link: off the house listing, onto the land purchase, in unique-column order
  const brown = bySlug('401-brown-st');
  if (brown) {
    const house = props.find(p => p.id === brown.house_listing_id);
    const buy = props.find(p => p.dev_project_id === brown.id && p.side === 'buy');
    // each step stands on its own, so a run stopped half way finishes on the next run
    if ((house && house.de_listing_id === LAND_DE) && !buy) throw new Error('401 Brown St: no buy-side row to take the Elliman link');
    if (house && house.de_listing_id === LAND_DE) step({ op: 'update', table: 'properties', match: { id: house.id }, version: house.version, patch: { de_listing_id: null }, why: '401 Brown St house: Elliman link off' });
    if (buy && buy.de_listing_id !== LAND_DE) step({ op: 'update', table: 'properties', match: { id: buy.id }, version: buy.version, patch: { de_listing_id: LAND_DE }, why: '401 Brown St land purchase: Elliman link on' });
    if (buy && state.landRow && state.landRow.property_id !== buy.id) {
      step({ op: 'update', table: 'de_listings', match: { de_listing_id: LAND_DE }, patch: { property_id: buy.id }, why: 'Elliman ' + LAND_DE + ' to the land purchase' });
    }
  }

  NEW_ROWS.forEach(n => {
    const had = bySlug(n.slug);
    if (had) {
      // made on an earlier run whose last step didn't land: its sold listing still joins it
      const h = n.house && props.find(p => p.slug === n.house && p.side !== 'buy');
      if (h && !h.dev_project_id) step({ op: 'link-house', table: 'properties', match: { id: h.id }, version: h.version, newSlug: n.slug, devId: had.id, why: n.label + ': its sold listing joins it' });
      return;
    }
    const there = exists.drive(n.drive_folder);
    const facts = n.house ? factsFor(n.slug, n.market) : { kind: n.kind };
    const row = { slug: n.slug, label: n.label, market: n.market, status: n.status, facts, drive_folder: n.drive_folder, folder_state: there ? 'linked' : 'unlinked' };
    if (SSDG[n.slug]) row.ssdg_folder = SSDG[n.slug][0];
    let house = null;
    if (n.house) {
      house = props.find(p => p.slug === n.house && p.side !== 'buy');
      if (house) row.house_listing_id = house.id;
    }
    step({ op: 'insert', table: 'dev_projects', row, why: n.label });
    if (house && !house.dev_project_id) step({ op: 'link-house', table: 'properties', match: { id: house.id }, version: house.version, newSlug: n.slug, why: n.label + ': its sold listing joins it' });
  });
  return steps;
}

async function read(client) {
  const devs = await client.select('dev_projects', null, 'id,slug,label,market,facts,ssdg_folder,drive_folder,folder_state,house_listing_id,version');
  const houses = [];
  for (const m of [{ dev_project_id: (devs.find(d => d.slug === '401-brown-st') || {}).id }, { slug: '308-south-st' }]) {
    if (Object.values(m)[0]) houses.push(...await client.select('properties', m, 'id,slug,side,stage,de_listing_id,dev_project_id,version'));
  }
  const brown = devs.find(d => d.slug === '401-brown-st');
  if (brown && brown.house_listing_id && !houses.some(h => h.id === brown.house_listing_id)) houses.push(...await client.select('properties', { id: brown.house_listing_id }, 'id,slug,side,stage,de_listing_id,dev_project_id,version'));
  const land = await client.select('de_listings', { de_listing_id: LAND_DE }, 'de_listing_id,property_id');
  return { devs, houses, landRow: land[0] || null };
}

/* apply(client, steps, now) → what was written. Each row's change log goes in with it. */
async function apply(client, steps, now) {
  const at = (now || new Date()).toISOString(), done = [], made = {};
  const change = (o) => Object.assign({ property_id: null, dev_project_id: null, at, old_value: null, note: NOTE, source: 'seed' }, o);
  for (const s of steps) {
    if (s.op === 'insert') {
      const row = (await client.insert(s.table, s.row))[0];
      made[row.slug] = row;
      await client.insert('changes', [change({ dev_project_id: row.id, field: 'created', new_value: s.row.label })]);
    } else if (s.op === 'link-house') {
      const devId = s.devId || made[s.newSlug].id;   // a row made on an earlier run, or just now
      await client.update('properties', s.match, { dev_project_id: devId }, { version: s.version });
      await client.insert('changes', [change({ property_id: s.match.id, field: 'dev_project_id', new_value: devId })]);
    } else {
      await client.update(s.table, s.match, s.patch, s.version !== undefined ? { version: s.version } : undefined);
      if (s.table !== 'de_listings') {
        const key = s.table === 'dev_projects' ? 'dev_project_id' : 'property_id';
        await client.insert('changes', Object.keys(s.patch).map(f => change({ [key]: s.match.id, field: f, new_value: s.patch[f] })));
      }
    }
    done.push(s.why);
  }
  return done;
}

async function main(argv) {
  const fs = require('fs'), path = require('path');
  const ssdgRoot = 'G:\\Shared drives\\South Street Development Docs\\1. Projects', driveRoot = 'G:\\Shared drives';
  const client = require('./supabase.js').createClient(require('./config.js').loadConfig());
  const exists = { drive: p => fs.existsSync(path.join(driveRoot, p)), ssdg: n => fs.existsSync(path.join(ssdgRoot, n)) };
  const steps = plan(await read(client), exists);
  steps.forEach(s => console.log((s.op === 'insert' ? 'add  ' : 'set  ') + s.table + '  ' + s.why + '  ' + JSON.stringify(s.patch || s.row || { dev_project_id: s.newSlug })));
  if (!steps.length) { console.log('Nothing to change.'); return; }
  if (!argv.includes('--apply')) { console.log(steps.length + ' changes. Dry run: nothing written. Add --apply after node helper/backup.js.'); return; }
  const done = await apply(client, steps);
  console.log('Done: ' + done.length + ' changes.');
}

if (require.main === module) main(process.argv.slice(2)).catch(e => { console.error(e.message); process.exit(1); });

module.exports = { plan, apply, read, mergeFacts, factsFor, FACTS, SSDG, NEW_ROWS, LAND_DE, NOTE };
