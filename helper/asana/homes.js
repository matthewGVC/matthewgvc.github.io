/* ============================================================
   KNOWN HOMES: the pipeline tasks that are one house of a development the workspace already has (D167).

     const H = knownHomes({ links, devs })
       links   { '<task gid>': { slug, lot } }; default the LINKS of assets/js/dev-pipeline.js. Only an entry with a lot is a home.
       devs    the dev_projects rows. A development started from the form (R12) says the same in its own facts: `pipeline` [{ gid, lot }],
               `homes` 1 or 2, `address` and `town`. The links win; a task two developments name is neither's
     H.of(gid)            → { slug, lot } | null
     H.rowOf(home, props) → the home's listing: list side, not Archived, unit "House <lot>" or "<lot>", linked to that development
                            (first choice) or on its street
     H.names(home, name, core) → the task's name reads exactly "House <lot>" on the listing's own street, so it may name the listing
     H.fresh(task, props) → a known home's task put in TJ New Dev from the workspace (helper/dev-asks.js), named "House <lot>" on a two-home development's
                            own street, whose home has no listing yet: the one case where such a task makes one
     H.at(core, town, props) → { dev, lot, unsure, n, away } which development a home at this address joins (`town`: the one Asana names, or ''):
                            "House 2" or "2" is a lot's (D169: how a second house joins its lot; `lot` true), no unit is any development's on that
                            street. Never an archived one, and with both towns known and different, never (a development's towns are its own
                            and its houses'). One whose town is the task's wins over one whose town nobody knows; more than one left is `unsure`
                            (`n` of them), and nobody joins. `away` [{ dev, town }]: the ones the town alone kept it out of, so the run can say so
     H.ofProject(dev, task, props) → { fills, joins, unsure, n, away } for a listing task on a development's street while its own project is read: `fills` its
                            milestones may come from it, `joins` its listing is the development's. One already linked to it is always both; for a
                            development from before the form, another town alone never takes a milestone away
     H.devAt(core, props)  → the live house development whose street and number this address is, whatever its unit says ("", "2", "House 2",
                            "Unit 2", "Lot 2", "B"), else null: such a home is started by hand (R11). `core` = { address, city }. Let through only
                            when it and a house of the development (props, the market's listings) both name a town and the towns differ
     H.keyOf(task)        → which lot a task is for, by its gid or by a name that reads as one, else null

   But for H.fresh, such a task never makes a listing, whatever its name or Deal Side: "- 1" would read as unit 1 and make a second House 1.
   ============================================================ */
'use strict';

const A = require('../../assets/js/address-aliases.js');
const P = require('../../assets/js/property-library.js');
const DA = require('../../assets/js/dev-addresses.js');
const L = require('./link.js');
const GP = require('../../assets/js/places.js');
const W = require('../../assets/js/workspace-data.js');
const MAP = require('../../assets/js/asana-map.js');

const lotOf = unit => String(unit || '').trim().replace(/^house\s+/i, '');

function knownHomes(o) {
  const coded = (o && o.links) || require('../../assets/js/dev-pipeline.js').LINKS, devs = (o && o.devs) || [];
  const named = {};
  devs.filter(d => !d.archived_at).forEach(d => ((d.facts || {}).pipeline || []).forEach(l => {
    if (l && l.gid && l.lot) named[l.gid] = Object.prototype.hasOwnProperty.call(named, l.gid) ? null : { slug: d.slug, lot: String(l.lot) };
  }));
  Object.keys(named).forEach(g => { if (!named[g]) delete named[g]; });
  const links = Object.assign(named, coded);
  const of = gid => { const x = Object.prototype.hasOwnProperty.call(links, gid) ? links[gid] : null; return x && x.lot ? { slug: x.slug, lot: String(x.lot) } : null; };
  const devOf = slug => devs.find(d => d.slug === slug) || null;
  // the development's addresses, its label, and its slug read as an address
  const onStreet = (slug, street) => !!street && DA.of(slug).concat(DA.ofDev(devOf(slug)), (devOf(slug) || {}).label || '', slug.replace(/-/g, ' ')).some(s => /^\d/.test(s) && A.sameStreet(L.oneSpelling(s), L.oneSpelling(street)));
  const slugs = Array.from(new Set(Object.keys(links).filter(of).map(g => links[g].slug).concat(devs.filter(d => (d.facts || {}).homes === 2 && !d.archived_at).map(d => d.slug))));

  /* ---------- which town ---------- */
  const housesOf = (d, props) => (props || []).filter(p => p.side !== 'buy' && (p.dev_project_id === d.id || p.id === d.house_listing_id));
  const townsOf = (d, props) => [(d.facts || {}).town].concat(...housesOf(d, props).map(p => [(p.core || p).city, L.asanaTown(p)])).filter(Boolean);
  function pick(cands, town, props) {
    const t = String(town || '').trim(), rows = cands.map(d => ({ d, towns: townsOf(d, props) }));
    const same = t ? rows.filter(r => r.towns.some(x => GP.sameTown(x, t))) : [], left = same.length ? same : t ? rows.filter(r => !r.towns.length) : rows;
    return { dev: left.length === 1 ? left[0].d : null, unsure: left.length > 1, n: left.length, away: left.length ? [] : rows.map(r => ({ dev: r.d, town: r.towns[0] })) };
  }
  const live = devs.filter(d => !d.archived_at);
  const onAny = street => live.filter(d => DA.ofDev(d).concat(/^\d/.test(d.label || '') ? [d.label] : []).some(s => A.sameStreet(s, street)));
  function at(core, town, props) {
    const a = P.unitOf(core || {}), unit = String(a.unit || '').trim(), lot = /^(house\s+)?\d+$/i.test(unit), none = { dev: null, lot: false, unsure: false, n: 0, away: [] };
    if (!a.address) return none;
    if (lot) return Object.assign(pick(live.filter(d => slugs.indexOf(d.slug) !== -1 && onStreet(d.slug, a.address)), town, props), { lot: true });
    return A.unitKey(unit) ? none : Object.assign(pick(onAny(a.address), town, props), { lot: false });
  }
  function ofProject(dev, task, props) {
    const p = (props || []).find(x => x.asana_gid === task.gid), town = L.asanaTown({ asana: task }), others = onAny(task.name).filter(d => d.id !== dev.id);
    if (p && p.dev_project_id === dev.id) return { fills: true, joins: true };
    if (p && others.some(d => d.id === p.dev_project_id)) return { fills: false, joins: false };
    const got = pick([dev].concat(others), town, props), mine = got.dev === dev;
    const plain = !others.length && !(dev.facts || {}).address;   // from before the form, and alone on its street
    return { fills: mine || plain, joins: mine || (plain && !!p), unsure: got.unsure, n: got.n, away: got.away };
  }

  function rowOf(home, props) {
    const dev = devOf(home.slug);
    const hits = props.filter(p => p.side !== 'buy' && p.stage !== 'Archived' && lotOf(P.unitOf(p.core || {}).unit) === home.lot);
    return hits.find(p => dev && p.dev_project_id === dev.id) || hits.find(p => onStreet(home.slug, P.unitOf(p.core || {}).address)) || null;
  }
  function names(home, name, core) {
    const a = L.addrOf(name);
    return a.unit.toLowerCase() === 'house ' + home.lot.toLowerCase() && A.sameStreet(a.street, P.unitOf(core || {}).address);
  }
  function fresh(task, props) {
    const h = of(task.gid), d = h && devOf(h.slug), a = L.addrOf(task.name);
    if (!d || !W.isLiveDev(d) || W.homesOf(d) !== 2 || MAP.norm(task.section) !== 'tj new dev') return false;
    if (a.unit.toLowerCase() !== 'house ' + h.lot.toLowerCase() || !onStreet(h.slug, a.street) || rowOf(h, props)) return false;
    return !(h.lot === '1' && (props || []).some(p => p.id === d.house_listing_id && p.stage !== 'Archived'));   // that row is house 1, whatever its unit
  }
  function devAt(core, props) {
    const street = P.unitOf(core || {}).address, town = (core || {}).city;
    if (!street) return null;
    return devs.find(d => {
      if (!W.isLiveDev(d) || !(W.homesOf(d) || slugs.indexOf(d.slug) !== -1)) return false;
      const homes = housesOf(d, props).map(p => p.core || p);
      if (!onStreet(d.slug, street) && !homes.some(h => A.sameStreet(L.oneSpelling(P.unitOf(h).address), L.oneSpelling(street)))) return false;
      const towns = [(d.facts || {}).town].concat(homes.map(h => h.city)).filter(Boolean);
      return !town || !towns.length || towns.some(t => GP.sameTown(t, town));
    }) || null;
  }
  function keyOf(task) {
    const h = of(task.gid);
    if (h) return h.slug + '#' + h.lot;
    const a = L.addrOf(L.withoutDuplicate(task.name)), on = a.unit ? slugs.filter(s => onStreet(s, a.street)) : [];
    const slug = on.length > 1 ? (pick(on.map(devOf).filter(Boolean), L.asanaTown({ asana: task })).dev || {}).slug : on[0];
    return slug ? slug + '#' + lotOf(a.unit) : null;
  }
  return { of, rowOf, names, keyOf, at, ofProject, devAt, fresh };
}

module.exports = { knownHomes };
