/* ============================================================
   TEAM WEBSITE IN FRAMER — reads the site's homes and writes
   a plan (plan.js) into them, over Framer's Server API (npm framer-api,
   which replaced the tool Framer shut down in December 2026).

     open(project, key) → a connection (close with .disconnect()); project is the
                          20-letter id alone, never an address
     read(framer)       → [{ id, slug, title, ... }], the shape plan.compare takes
     write(framer, plan, ok?, now?) → { added, removed, updated }
        reads the site itself, compares, and stops before the first write if
        plan.js holds it; ok is what a person has said yes to (see hold there)

   Only the real site (SITE; Matt's yes, 2026-12-28) and the test copy (COPY) can
   be written, by the id the connection itself was opened with. Publishing is job.js's.
   The key is one Matt makes in the project's settings (API Keys); it is passed
   in, never printed or saved by this file.
   ============================================================ */
'use strict';

const P = require('./plan.js');

const COPY = 'yCnr4mq1kRR7YjzcV9FA';   // "GVC - Test copy 2026-12-28"
const SITE = 'uVeeUtuw8ntxEyesqkde';   // "GVC", gvcrealestateteam.com
const COLLECTION = 'Property';
/* the site's field names, as they are in Framer ("VIsible" is Framer's own spelling) */
const F = { title: 'Title', category: 'Property Category', type: 'Property Type', place: 'Neighborhood', description: 'Description',
  badge: 'Badge', listed: 'Date', location: 'Location', price: 'Price', priceBand: 'Price Point', squareFeet: 'Square Feet', bedrooms: 'Bedrooms',
  bedBand: 'Bedroom Count', bathrooms: 'Bathrooms', photo: 'Thumbnail Image', largePhoto: 'Large Thumbnail Image',
  link: 'Douglas Elliman Listing', meta: 'Meta Description' };
const FEATURES = ['Expert Guidance VIsible', 'Garage / Parking VIsible', 'Garden VIsible', 'Open Living Area VIsible', '24/7 Security Area VIsible'];
const PLACES = { nyc: 'New York City', nj: 'New Jersey', fl: 'Florida' };

const openedAs = new WeakMap();   // which project each connection is really to
async function open(project, key, connect) {
  if (!/^[A-Za-z0-9]{20}$/.test(project)) throw new Error('That isn\'t a Framer project id.');
  const framer = await (connect || (await import('framer-api')).connect)('https://framer.com/projects/' + project, key);
  openedAs.set(framer, project);
  return framer;
}

async function named(framer, name) {
  const c = (await framer.getCollections()).find(x => x.name === name);
  if (!c) throw new Error('The site has no "' + name + '" list any more.');
  return c;
}

/* { name → field } for the homes, stopping if the site has lost one we write */
async function fieldsOf(col) {
  const by = {};
  for (const f of await col.getFields()) by[f.name] = f;
  const gone = Object.values(F).concat(FEATURES).filter(n => !by[n]);
  if (gone.length) throw new Error('The site no longer has these fields: ' + gone.join(', ') + '.');
  return by;
}

/* a linked list's entries, { name → id } to write with, or { slug → name } to read with: Framer takes an id and answers with the slug */
async function entries(framer, field, reading) {
  const c = (await framer.getCollections()).find(x => x.id === field.collectionId);
  if (!c) throw new Error('The list behind "' + field.name + '" is gone from the site.');
  const text = (await c.getFields()).find(f => f.type === 'string'), out = {};
  for (const i of await c.getItems()) { const v = i.fieldData[text.id]; if (v && v.value) { if (reading) out[i.slug] = v.value; else out[v.value] = i.id; } }
  return out;
}

/* { 'Blog/our-news': print } for every entry on every list that isn't a draft. Framer's own list of what is waiting leaves changes to
   lists out (seen on the real site, 2026-12-28), so job.js compares these instead. Only a hash is kept: no price or word */
async function prints(framer) {
  const plain = v => (Array.isArray(v) ? v.map(a => (a && a.fieldData ? cells(a.fieldData) : plain(a))) : v && typeof v === 'object' ? [String(v.url || '').split('?')[0] || JSON.stringify(v), v.altText || ''] : v == null ? '' : v);
  const cells = d => Object.keys(d).sort().map(k => [k, plain(d[k] && d[k].value)]).filter(x => x[1] !== '');
  const out = {};
  for (const c of await framer.getCollections()) for (const i of await c.getItems()) if (!i.draft) out[c.name + '/' + i.slug] = require('crypto').createHash('sha256').update(JSON.stringify(cells(i.fieldData))).digest('hex').slice(0, 8);
  return out;
}

async function read(framer) {
  const col = await named(framer, COLLECTION), by = await fieldsOf(col);
  const cats = await entries(framer, by[F.category], true), types = await entries(framer, by[F.type], true);
  return (await col.getItems()).map(i => {
    const onList = (list, n) => { if (v(n) && !list[v(n)]) throw new Error('The site gives "' + v(n) + '" for ' + n + ', which isn\'t on its list.'); return list[v(n)] || ''; };
    const v = n => { const e = i.fieldData[by[n].id]; return e && e.value != null ? e.value : ''; };
    return { id: i.id, slug: i.slug || '', title: v(F.title), location: v(F.location), badge: v(F.badge), price: v(F.price), bedrooms: v(F.bedrooms),
      bathrooms: v(F.bathrooms), squareFeet: v(F.squareFeet), description: v(F.description), link: v(F.link), listed: v(F.listed),
      category: onList(cats, F.category), type: onList(types, F.type), noPhoto: !v(F.photo) };
  });
}

async function write(framer, plan, ok, now) {
  const project = openedAs.get(framer);
  if (project !== SITE && project !== COPY) throw new Error('That is neither the team website nor its test copy. Nothing was written.');
  if (/test copy/i.test((await framer.getProjectInfo()).name) !== (project === COPY)) throw new Error('That project\'s name doesn\'t match which one it should be. Nothing was written.');
  const items = await read(framer), diff = P.compare(items, plan), why = P.hold(items, diff, plan, ok, now);
  if (why) throw new Error('Held, nothing was written: ' + why);
  const col = await named(framer, COLLECTION), by = await fieldsOf(col);
  const lists = { category: await entries(framer, by[F.category]), type: await entries(framer, by[F.type]), place: await entries(framer, by[F.place]) };
  const cases = {};
  for (const k of ['priceBand', 'bedBand']) cases[k] = Object.fromEntries(by[F[k]].cases.map(c => [c.name, c.id]));

  const entry = (k, v, alt) => {
    const type = by[F[k]].type;
    if (lists[k]) {
      const id = lists[k][k === 'place' ? PLACES[v] : v];
      if (v && !id) throw new Error('The site has no "' + v + '" under ' + F[k] + '.');
      return { type, value: id || null };
    }
    if (cases[k]) {
      if (!cases[k][v]) throw new Error('The site\'s ' + F[k] + ' filter has no "' + v + '".');
      return { type, value: cases[k][v] };
    }
    return type === 'image' ? { type, value: v || null, alt } : { type, value: type === 'string' ? v : v || null };
  };
  const data = (h, keys) => Object.fromEntries(keys.map(k => [by[F[k]].id, entry(k, k === 'meta' ? h.title : k === 'photo' || k === 'largePhoto' ? h.cover : k === 'listed' ? '' : h[k], h.title)]));

  const added = diff.add.map(h => {
    const fieldData = data(h, Object.keys(F));
    /* a new home claims no garage, garden or security until someone has said so */
    for (const n of FEATURES) fieldData[by[n].id] = { type: 'boolean', value: n === FEATURES[0] };
    return { slug: h.slug, fieldData };
  });
  const updates = diff.update.map(u => {
    const keys = Object.keys(u.set).filter(k => F[k]);
    if (u.set.title) keys.push('meta');
    if (u.set.cover) keys.push('photo', 'largePhoto');
    if (u.set.bedrooms) keys.push('bedBand');
    if (u.price) keys.push('price', 'priceBand');
    return [u.id, data(u.home, keys)];
  });
  /* everything above has been checked by now, so a missing field or option stops the run before the first write */
  const byId = new Map((await col.getItems()).map(i => [i.id, i]));
  for (const [id, fieldData] of updates) await byId.get(id).setAttributes({ fieldData });
  if (added.length) await col.addItems(added);
  if (diff.remove.length) await col.removeItems(diff.remove.map(r => r.id));
  return { added: added.length, removed: diff.remove.length, updated: updates.length };
}

module.exports = { open, read, write, prints, COLLECTION, SITE, COPY, F, FEATURES };
