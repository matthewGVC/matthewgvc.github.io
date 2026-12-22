/* ============================================================
   ASANA LINK — which workspace row an Asana task is, and the first link plan.

     addrOf(name)              → { street, unit, town }  from an Asana task name
                                 ("(House 2)" becomes the unit "House 2")
     sameAddress(name, core)   → one address: street, unit and (when both name
                                 one) town agree. sameStreet() finds the
                                 candidates, then the unit decides (D62).
     matchTask(task, { properties, pitches }, kind)
         → { propertyId } | { pitchId } | { taken: id } | { tie: [ids] } | { newDeal: placeId } | {}
         Order (D62): the stored asana_gid → Asana's Drive Link (core.driveLink)
         → address + unit. `taken`: the address belongs to a live job already linked
         to another Asana task (never two jobs, never a guessed link). `newDeal`:
         every deal of this kind at the address is Sold, Rented or Off market, so
         the task is a new deal on that place (a repeat listing; placeId may be
         null on a row not placed yet). Outside New York the place is named only when the task and that row (rowTown) both
         have a town and it is the same one; else null, and apply.js finds or makes the right place. Our own purchases (side 'buy') are never
         counted: a purchase never makes a listing "same address".
         Sale vs rental (plan §5): a job only matches when its kind agrees with
         the task's Sale/Rent. A sale and a rental of one unit are two listings.
         "For Sale or Rent", a blank Sale/Rent or a job with no kind match either.
     asanaTown(row)            → the town Asana itself gave a row (its stored copy, row.asana): the one in its task's name, else its City/Hood; ''
                                 when it gave none. Never core.city, which may be Elliman's mailing town or typed by a person
     rowTown(row)              → asanaTown, else the town the row shows (core.city); '' when it has neither
     oneTown(a, b)             → both name a town and it is the same one: a blank is never a yes. What a place, and so another home's folder and
                                 facts, is given on (R11); matching a task to a listing asks townsAgree, where a blank agrees
     townsAgree(task, town)    → outside New York (GVC_MARKETS.townMatters), false when Asana names two towns: the task's (in its name, else its
                                 City/Hood) and `town`, a row's asanaTown (R11). A missing one agrees, so a row Asana gave no town is matched
                                 by its address alone. matchTask asks it everywhere but the stored gid and the Drive Link
     sameHome(task, core, town) → sameAddress and townsAgree
     saleRentOf(task)          → 'sale' | 'rental' | null (both or unknown); a name ending
                                 "(Rental)" is a rental, whatever Sale/Rent says
     isDuplicate(name)         → the name carries "[Duplicate]"; withoutDuplicate(name) takes it out
     makePlan(run, existing)   → { rows: [{ gid, name, kind, stage, market, tick,
                                   match, why }] }                     S5, D54
         existing = { properties, pitches, devs }
         listed:   List-Side tasks (D51) at Prep → In contract (ticked), Sold /
                   Rented / Off market (unticked, no history import, D31),
                   pitches with a 🗓️ Pitch date (ticked when dated 2026 on),
                   and each 🚧 project with the development it names (ticked
                   when one matches).
         left out: Buy-Side and Tenant rows, Leads with no pitch date, and the
                   old Graveyard imports (Off market, created before 2026).
         A task with no street number is listed unticked, never guessed.
     offMarketOf(task, now) → { on, before, recent }   the off-market rule (D88)
         on: the day the task went off market (MAP.offMarketMove from its
         history, else Asana's modified date); before: the stage it left;
         recent: on is within OFF_MARKET_DAYS (120) of now and the task left
         Prep or later (a Lead moved to the Graveyard is a lost pitch, D55).
     writePlanFiles(plan, dir, date) → { md, json }  exports/asana-link-plan-<date>.*
     readPlanFile(file)        → the plan, with the ticks as the .md now shows
                                 them (Matt ticks the .md; the .json beside it
                                 holds the rest)
   ============================================================ */
'use strict';

const fs = require('fs'), path = require('path');
const A = require('../../assets/js/address-aliases.js');
const P = require('../../assets/js/property-library.js');
const MAP = require('../../assets/js/asana-map.js');
const N = require('../../assets/js/naming.js');
const MK = require('../../assets/js/markets.js');
const GP = require('../../assets/js/places.js');

const ACTIVE = ['Prep', 'Live', 'Accepted offer', 'In contract'];
const CLOSED = ['Sold', 'Rented', 'Off market'];
const IMPORTED_BEFORE = '2026-01-01';
const OFF_MARKET_DAYS = 120;

function offMarketOf(t, now) {
  const m = MAP.offMarketMove(t.history || []);
  const mod = t.modifiedAt || t.modified_at || null;
  const on = m ? m.on : mod ? MAP.localDay(mod) : null;
  const today = MAP.localDay(now ? new Date(now) : new Date());
  const p = s => { const x = s.split('-'); return Date.UTC(+x[0], +x[1] - 1, +x[2]); };
  const age = on ? Math.round((p(today) - p(on)) / 86400000) : null;
  return { on, before: m ? m.before : null, recent: age !== null && age <= OFF_MARKET_DAYS && !(m && m.before === 'Pitch') };
}

function addrOf(name) {
  const s = A.splitName(name);
  return { street: s.street, unit: s.unit || (s.house ? 'House ' + s.house : ''), town: s.town };
}
function townKey(t) {
  return String(t || '').toUpperCase().replace(/[.,]/g, ' ').replace(/\b(NJ|NY|FL)\b/g, ' ').replace(/\s+/g, ' ').trim();
}
function hasNumber(name) { return /^\s*\d/.test(addrOf(name).street); }

function sameAddress(name, core) {
  const a = addrOf(name), u = P.unitOf(core || {});
  if (!a.street || !u.address || !A.sameStreet(a.street, u.address)) return false;
  if (A.unitKey(a.unit) !== A.unitKey(u.unit)) return false;
  const ta = townKey(a.town), tb = townKey((core || {}).city);
  return !ta || !tb || ta === tb;
}

function asanaTown(row) {
  const a = (row && row.asana) || {};
  return addrOf(withoutDuplicate(a.name)).town || (a.fields && a.fields['📍 City/Hood']) || '';
}
function rowTown(row) { return asanaTown(row) || String((((row && row.core) || row || {}).city) || '').trim(); }
function oneTown(a, b) { return !!townKey(a) && !!townKey(b) && GP.sameTown(a, b); }
function townsAgree(task, town) {
  if (!task || !MK.townMatters(task.market)) return true;
  return GP.sameTown(asanaTown({ asana: task }), town);
}
const sameHome = (task, core, town) => sameAddress(task.name, core) && townsAgree(task, town);

/* a name ending "(Rental)" is a rental, whatever Sale/Rent says (decision 12) */
function saleRentOf(task) {
  if (N.isRental(task && task.name)) return 'rental';
  const k = String((task && task.fields && task.fields['Sale/Rent']) || '').toLowerCase();
  const sale = /sale/.test(k), rent = /rent/.test(k);
  return sale && !rent ? 'sale' : rent && !sale ? 'rental' : null;
}
/* a task someone marked "[Duplicate]" in its name (any capitals): it never makes, holds or offers a listing (D167) */
function isDuplicate(name) { return /\[\s*duplicate\s*\]/i.test(String(name || '')); }
function withoutDuplicate(name) { return String(name || '').replace(/\[\s*duplicate\s*\]/ig, ' ').replace(/\s+/g, ' ').trim(); }
/* two spellings of one street that the address files must keep apart (dev-addresses.js makes listings from Elliman, and hides Errors
   lines): only the known-home test (homes.js) and matchTask read this list (D169) */
const ALSO_SPELLED = [[/\bforeman\b/i, 'Forman']];
function oneSpelling(street) { return ALSO_SPELLED.reduce((s, x) => s.replace(x[0], x[1]), String(street || '')); }
function kindAgrees(task, row) {
  const k = saleRentOf(task);
  return !k || !row || !row.kind || row.kind === k;
}

function matchTask(task, existing, kind) {
  const props = (existing && existing.properties) || [], pitches = (existing && existing.pitches) || [];
  const own = props.find(p => p.asana_gid === task.gid);
  if (own) return { propertyId: own.id };
  const ownPitch = pitches.find(p => p.asana_gid === task.gid);
  if (ownPitch && kind === 'pitch') return { pitchId: ownPitch.id };
  const drive = task.fields && task.fields['🛜 Google Drive Link'];
  if (drive) {
    const byDrive = props.filter(p => !p.asana_gid && p.core && p.core.driveLink === drive && kindAgrees(task, p));
    if (byDrive.length === 1) return { propertyId: byDrive[0].id };
  }
  // a street spelled two ways is one street here, so a task made again finds its own row (D169)
  const same = p => townsAgree(task, asanaTown(p)) && (sameAddress(task.name, p.core) || sameAddress(oneSpelling(task.name), p.core && Object.assign({}, p.core, { address: oneSpelling(p.core.address) })));
  const at = props.filter(p => p.stage !== 'Archived' && p.side !== 'buy' && kindAgrees(task, p) && same(p));
  const free = at.filter(p => !p.asana_gid);
  if (kind === 'pitch') {
    const pf = pitches.filter(p => !p.asana_gid && p.outcome === 'open' && sameHome(task, p.core, asanaTown(p)));
    if (pf.length === 1) return { pitchId: pf[0].id };
    if (pf.length > 1) return { tie: pf.map(p => p.id) };
    return {};
  }
  if (free.length === 1) return { propertyId: free[0].id };
  if (free.length > 1) return { tie: free.map(p => p.id) };
  const live = at.filter(p => CLOSED.indexOf(p.stage) === -1);
  if (live.length) return { taken: live[0].id };
  // one address in two towns is two homes: outside New York a place is reused only on two towns that are named and agree (R11)
  const here = p => !MK.townMatters(task.market) || oneTown(asanaTown({ asana: task }), rowTown(p));
  if (at.length) return { newDeal: (at.find(p => p.place_id && here(p)) || {}).place_id || null };
  return {};
}

function devAddresses(dev, project) {
  return [dev && dev.label, project && project.name]
    .filter(Boolean).map(s => String(s).replace(/^[^\p{L}\p{N}]+/u, '').trim()).filter(s => /^\d/.test(s));
}
function plain(s) { return String(s || '').replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim().toLowerCase(); }
function devFor(project, devs) {
  const linked = (devs || []).find(d => d.asana_project_gid === project.gid);
  if (linked) return { dev: linked, why: 'already linked' };
  const name = plain(project.name);
  const hits = (devs || []).filter(d => !d.asana_project_gid && name && (plain(d.label) === name ||
    devAddresses(d, null).some(x => devAddresses(null, project).some(y => A.sameStreet(x, y)))));
  if (hits.length === 1) return { dev: hits[0], why: 'same name' };
  if (hits.length > 1) return { why: 'more than one development has this name' };
  return { why: 'no development with this name on the overview' };
}

function makePlan(run, existing) {
  const ex = existing || {};
  const rows = [], saleRent = {}, taskOf = {};
  (run.listings || []).forEach(t => {
    if (!MAP.isGvcListing(t)) return;
    const base = { gid: t.gid, name: t.name, market: t.market || null };
    saleRent[t.gid] = saleRentOf(t); taskOf[t.gid] = t;
    const st = MAP.stageOf(t);
    if (st.unknown) { rows.push(Object.assign(base, { kind: 'listing', stage: null, tick: false, match: null, why: 'Listing Status not known yet: ' + st.unknown })); return; }
    let kind = 'listing', tick, why;
    if (st.stage === 'Pitch') {
      const on = t.fields && t.fields['🗓️ Pitch'];
      if (!on) return;   // a lead, not a pitch yet (D54)
      kind = 'pitch'; tick = String(on).slice(0, 4) >= '2026';
      why = 'pitched ' + String(on).slice(0, 10) + (tick ? '' : ': before 2026');
    } else if (ACTIVE.indexOf(st.stage) !== -1) {
      tick = true; why = st.stage + ' in Asana';
    } else if (st.stage === 'Off market' && t.createdAt && t.createdAt < IMPORTED_BEFORE) {
      return;   // the old long-name Graveyard imports
    } else {
      tick = false; why = st.stage + ': no history import (tick to bring it in)';
    }
    if (!hasNumber(t.name)) { tick = false; why = 'no street number, so never guessed'; }
    const m = matchTask(t, ex, kind);
    let match = null;
    if (m.propertyId) { match = { propertyId: m.propertyId }; why += '; links to an existing job'; }
    else if (m.pitchId) { match = { pitchId: m.pitchId }; why += '; links to an existing pitch'; }
    else if (m.tie) { tick = false; why = 'more than one job at this address: pick one by hand'; }
    else if (m.taken) { tick = false; why = 'same address as a job already linked to another Asana task'; }
    else why += '; new ' + kind;
    rows.push(Object.assign(base, { kind, stage: st.stage, tick, match, why }));
  });
  // two ticked rows at one address: the first (the more active) keeps the tick
  const order = s => (ACTIVE.indexOf(s) === -1 ? 9 : ACTIVE.indexOf(s));
  rows.filter(r => r.kind === 'listing' && r.tick).sort((x, y) => order(x.stage) - order(y.stage)).forEach((r, i, all) => {
    const first = all.slice(0, i).find(o => o.tick && sameAddress(r.name, addrCore(o.name)) && townsAgree(taskOf[r.gid], asanaTown({ asana: taskOf[o.gid] })) &&
      (!saleRent[o.gid] || !saleRent[r.gid] || saleRent[o.gid] === saleRent[r.gid]));
    if (first) { r.tick = false; r.why = 'same address as ' + first.gid + ': one job per address'; }
  });
  (run.devs || []).forEach(d => {
    const f = devFor(d.project, ex.devs);
    rows.push({ gid: d.project.gid, name: d.project.name || d.project.gid, kind: 'dev', stage: null, market: f.dev ? f.dev.market || null : null,
      tick: !!f.dev, match: f.dev ? { devId: f.dev.id } : null, why: f.why });
  });
  return { rows };
}
function addrCore(name) { const a = addrOf(name); return { address: a.street, unit: a.unit, city: a.town }; }

/* ---------- the plan as files ---------- */
const HEADS = { listing: 'Listings', pitch: 'Pitches', dev: 'Developments' };

function writePlanFiles(plan, dir, date) {
  fs.mkdirSync(dir, { recursive: true });
  const base = path.join(dir, 'asana-link-plan-' + date);
  fs.writeFileSync(base + '.json', JSON.stringify(Object.assign({ date }, plan), null, 2));
  const L = ['# Asana link plan, ' + date, '',
    'Tick a line to bring that Asana task into the workspace; untick it to leave it out for good.',
    'Ticked lines become jobs (or pitches, or a development\'s Asana link) when this file is applied.',
    'Nothing is written to Asana. The number in backticks is the Asana task; leave it as it is.', ''];
  ['listing', 'pitch', 'dev'].forEach(k => {
    const rs = plan.rows.filter(r => r.kind === k);
    if (!rs.length) return;
    L.push('## ' + HEADS[k] + ' (' + rs.length + ')', '');
    rs.forEach(r => L.push('- [' + (r.tick ? 'x' : ' ') + '] ' + [r.name, r.stage, r.market, r.why].filter(Boolean).join(' · ') + ' `' + r.gid + '`'));
    L.push('');
  });
  fs.writeFileSync(base + '.md', L.join('\n'));
  return { md: base + '.md', json: base + '.json' };
}

function readPlanFile(file) {
  const isMd = /\.md$/i.test(file);
  const plan = JSON.parse(fs.readFileSync(isMd ? file.replace(/\.md$/i, '.json') : file, 'utf8'));
  if (isMd) {
    const ticks = {};
    fs.readFileSync(file, 'utf8').split(/\r?\n/).forEach(line => {
      const m = /^- \[( |x|X)\] .*`([^`]+)`\s*$/.exec(line);
      if (m) ticks[m[2]] = m[1] !== ' ';
    });
    plan.rows.forEach(r => { if (r.gid in ticks) r.tick = ticks[r.gid]; });
  }
  return plan;
}

module.exports = { addrOf, hasNumber, sameAddress, asanaTown, rowTown, oneTown, townsAgree, sameHome, saleRentOf, oneSpelling, kindAgrees, isDuplicate, withoutDuplicate, matchTask, makePlan, writePlanFiles, readPlanFile, devAddresses, devFor, offMarketOf, ACTIVE, IMPORTED_BEFORE };
