/* ============================================================
   TEAM WEBSITE IN FRAMER — reads the site's homes and, on a test copy only,
   writes a plan (plan.js) into them, over Framer's Server API (npm framer-api,
   which replaced the tool Framer shut down in December 2026).

     open(project, key) → a connection (close with .disconnect())
     read(framer)       → [{ id, slug, title, ... }], the shape plan.compare takes
     write(framer, project, plan, ok?) → { added, removed, updated }
        reads the site itself, compares, and stops before the first write if
        plan.js holds it; ok.removals is the exact number of homes a person has
        said may come off, the only hold that can be waved through

   The real site is refused here in code (LIVE) until Matt has seen the test
   copy and said yes. There is no publish in this file at all.
   The key is one Matt makes in the project's settings (API Keys); it is passed
   in, never printed or saved by this file.
   ============================================================ */
'use strict';

const P = require('./plan.js');

const LIVE = 'uVeeUtuw8ntxEyesqkde';
const COLLECTION = 'Property';
/* the site's field names, as they are in Framer ("VIsible" is Framer's own spelling) */
const F = { title: 'Title', category: 'Property Category', type: 'Property Type', place: 'Neighborhood', description: 'Description',
  badge: 'Badge', listed: 'Date', location: 'Location', price: 'Price', priceBand: 'Price Point', squareFeet: 'Square Feet', bedrooms: 'Bedrooms',
  bedBand: 'Bedroom Count', bathrooms: 'Bathrooms', photo: 'Thumbnail Image', largePhoto: 'Large Thumbnail Image',
  link: 'Douglas Elliman Listing', meta: 'Meta Description' };
const FEATURES = ['Expert Guidance VIsible', 'Garage / Parking VIsible', 'Garden VIsible', 'Open Living Area VIsible', '24/7 Security Area VIsible'];
const PLACES = { nyc: 'New York City', nj: 'New Jersey', fl: 'Florida' };

async function open(project, key) {
  const { connect } = await import('framer-api');
  return connect('https://framer.com/projects/' + project, key);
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

/* a linked list's entries, { name → id } */
async function entries(framer, field) {
  const c = (await framer.getCollections()).find(x => x.id === field.collectionId);
  if (!c) throw new Error('The list behind "' + field.name + '" is gone from the site.');
  const text = (await c.getFields()).find(f => f.type === 'string'), out = {};
  for (const i of await c.getItems()) { const v = i.fieldData[text.id]; if (v && v.value) out[v.value] = i.id; }
  return out;
}

async function read(framer) {
  const col = await named(framer, COLLECTION), by = await fieldsOf(col);
  const flip = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [v, k]));
  const cats = flip(await entries(framer, by[F.category])), types = flip(await entries(framer, by[F.type]));
  return (await col.getItems()).map(i => {
    const v = n => { const e = i.fieldData[by[n].id]; return e && e.value != null ? e.value : ''; };
    return { id: i.id, slug: i.slug || '', title: v(F.title), location: v(F.location), badge: v(F.badge), price: v(F.price), bedrooms: v(F.bedrooms),
      bathrooms: v(F.bathrooms), squareFeet: v(F.squareFeet), description: v(F.description), link: v(F.link), listed: v(F.listed),
      category: cats[v(F.category)] || '', type: types[v(F.type)] || '', noPhoto: !v(F.photo) };
  });
}

async function write(framer, project, plan, ok) {
  if (!project || String(project).indexOf(LIVE) !== -1) throw new Error('That is the real team website. Nothing was written.');
  const info = await framer.getProjectInfo();
  if (!/test copy/i.test(info.name)) throw new Error('That project isn\'t named as a test copy. Nothing was written.');
  const now = await read(framer), diff = P.compare(now, plan);
  const agreed = ok && ok.removals === diff.remove.length;
  const why = P.hold(now, agreed ? Object.assign({}, diff, { remove: [] }) : diff, plan, ok && ok.now);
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
  const items = new Map((await col.getItems()).map(i => [i.id, i]));
  for (const [id, fieldData] of updates) await items.get(id).setAttributes({ fieldData });
  if (added.length) await col.addItems(added);
  if (diff.remove.length) await col.removeItems(diff.remove.map(r => r.id));
  return { added: added.length, removed: diff.remove.length, updated: updates.length };
}

module.exports = { open, read, write, LIVE, F, FEATURES };
