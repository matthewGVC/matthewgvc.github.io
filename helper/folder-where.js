/* ============================================================
   FOLDER WHERE — where a property's folder would go, and whether one is already there
   (stage 9, decisions 21-26). Read-only: it lists folder NAMES through a lister `D` it is given
   and never writes, moves or opens anything. The nightly scan (scan.js) and the folder maker
   (folder-make.js) both read it; it requires neither of them (no circle, no AI).

     driveLister(root)                 → D, the folder names under the Drive root, as GVC_DRIVE.list gives
                                         them, read once per lister (a lister is one run's: its memo goes
                                         stale after a mkdir, so the maker builds a fresh one per request)
     noFolder(row)                     → a deal with no folder of its own to find: a Pitch deal, our own
                                         purchase, an Elliman-only unit (moved here from scan.js)
     AI_RETRY_DAYS                     → 7 (LIVE_STAGES, inside, is Prep, Live, Accepted offer, In contract: decision 25's stages)
     depthOk(row, path)                → the NYC unit rule: for a unit only a hit at unit depth counts
     await existingFolders(D, row)     → { hits, all, capped }
                                         every LINK.suggest hit (up to 5, folder-link.js), depth-filtered as
                                         candidateFor does, plus a second look that ignores apostrophes and a
                                         trailing ", Town NJ" ("19 Colts Gait Ln" finds "19 Colt's Gait Ln");
                                         all = the same before the depth filter; capped = suggest hit its cap
                                         of 5 and the depth filter dropped every one (fail safe)
     probeRow(row, o)                  → the row existingFolders looks for, from the rule's name (the folder that would be made)
     await resolveCI(D, base, segs)    → base + the real names of segs, matched case-blind, or null
     await planPlace(D, o, mk)         → where { market, type, name, town } would go and what is already
                                         there: the real-cased path, the parent that must exist, the root
     await wouldGoFor(row, place, D, now, opts)
                                       → { eligible, certain, why, path, type, address, unit, town }
                                         the whole of decision 25 for one deal. `certain` only when the
                                         parent exists under the exact rule name, nothing like it is on
                                         Drive, and the AI pass has looked (within AI_RETRY_DAYS) and found
                                         nothing. It reads the drive through D and never folder_requests.
                                         opts.markets: a markets.js to use (a test hands an old one);
                                         opts.log: where a market with no folder flags is noted.
   ============================================================ */
'use strict';

const fs = require('fs'), path = require('path');
const LINK = require('../assets/js/folder-link.js');
const ADDR = require('../assets/js/address-aliases.js');
const WHERE = require('../assets/js/place-folder.js');
const NAME = require('../assets/js/naming.js');
const GP = require('../assets/js/places.js');
const MK = require('../assets/js/markets.js');
const FR = require('../assets/js/folder-request.js');
const NEAR = require('../assets/js/near-home.js');
const CK = require('./backfill/check.js');

const NYC_ROOT = WHERE.NYC_ROOT;
const AI_RETRY_DAYS = 7;
const LIVE_STAGES = ['Prep', 'Live', 'Accepted offer', 'In contract'];
const tidy = s => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
const lc = s => String(s == null ? '' : s).toLowerCase();

// a deal that has no folder of its own to find: a Pitch deal, our own purchase, an Elliman-only unit
const noFolder = r => r.stage === 'Pitch' || r.side === 'buy' || GP.ellimanOnly(r);

/* folder names under the Drive root, as GVC_DRIVE.list gives them; read once per lister */
function driveLister(root) {
  const memo = new Map();
  return { list(p) {
    if (!memo.has(p)) {
      let v = null;
      try {
        v = fs.readdirSync(path.join(root, ...p.split('/')), { withFileTypes: true })
          .filter(e => !e.name.startsWith('.')).map(e => ({ kind: e.isDirectory() ? 'directory' : 'file', name: e.name }));
      } catch (e) { v = null; }
      memo.set(p, v);
    }
    const v = memo.get(p);
    return v ? Promise.resolve(v) : Promise.reject(new Error('Not on Drive: ' + p));
  } };
}

const dirsOf = async (D, p) => { try { return (await D.list(p)).filter(x => x.kind === 'directory').map(x => x.name); } catch (e) { return null; } };

/* base + the real names of segs, each matched case-blind among the folders there; null if one is missing */
async function resolveCI(D, base, segs) {
  let cur = base;
  for (const s of segs) {
    const names = await dirsOf(D, cur);
    const hit = names && names.find(n => lc(n) === lc(s));
    if (!hit) return null;
    cur += '/' + hit;
  }
  return cur;
}

/* the NYC unit rule candidateFor uses: with a unit, only a hit at unit depth counts (an existing building doesn't block a new unit in it) */
function depthOk(row, p) {
  const unit = String((row.core || {}).unit || '').trim();
  return !(row.market === 'NYC' && unit) || String(p).split('/').length === NYC_ROOT.split('/').length + 2;
}

/* the street and unit a job's address says (folder-link.js addrOf, which is private) */
function addrOf(row) {
  const core = row.core || {};
  let a = tidy(core.address || row.label), u = tidy(core.unit);
  if (!u && a.indexOf(',') !== -1) { u = a.slice(a.lastIndexOf(',') + 1).trim().replace(/^residence\s+/i, ''); a = a.slice(0, a.lastIndexOf(',')).trim(); }
  return { street: a, unit: u };
}

/* a folder name as a person's typing differs from it: no apostrophes, a date or ", Town NJ" or " - unit" tail dropped */
const cleanName = n => tidy(String(n).replace(/['‘’ʼ`]/g, '')).replace(/^\d{4}-\d{1,2}-\d{1,2}\s+/, '').split(',')[0].split(' - ')[0].trim();
const unitKey = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');

/* the second look: folder names with apostrophes dropped, compared with address-aliases same() on the cleaned names,
   over the roots the market keeps its folders under (NYC's buildings; NJ's towns and Rentals; Florida's Resale) */
async function looseHits(D, row) {
  const m = MK.get(row.market);
  if (!m) return [];
  const au = addrOf(row), want = cleanName(au.street);
  if (!want) return [];
  // a unit written another way in the folder's own name: "9 Palm Way 2B", "#2B", "Unit 2B"
  const sameUnit = n => { const sp = ADDR.splitName(n); return FR.readings({ address: sp.street, unit: sp.unit }).some(h => ADDR.sameStreet(h.address, au.street) && ADDR.unitKey(h.unit) === ADDR.unitKey(au.unit)); };
  // and "9 Palm Way -2B" or "9 Palm Way 2-B", whose dash reads as neither a unit's nor the address's
  const dashUnit = n => { const t = /^(\d.*?\S)\s+[-\u2013]?\s*#?([a-z0-9]{1,4}(?:-[a-z0-9]{1,3})?)$/i.exec(tidy(n)); return !!t && unitKey(t[2]) === unitKey(au.unit) && ADDR.sameStreet(t[1], au.street); };
  const match = n => { const c = cleanName(n); return !!c && (ADDR.same(c, want) || ADDR.startsWithAddress(c, want) || (!m.buildingFolders && !!au.unit && (sameUnit(n) || dashUnit(n)))); };
  const out = [];
  const inRoot = async root => { for (const n of (await dirsOf(D, root)) || []) if (match(n)) out.push(root + '/' + n); };
  if (m.buildingFolders) {
    const root = m.folders.resale;
    for (const n of (await dirsOf(D, root)) || []) {
      if (!match(n)) continue;
      const b = root + '/' + n;
      const us = au.unit ? ((await dirsOf(D, b)) || []).filter(u => unitKey(u) === unitKey(au.unit)) : [];
      us.forEach(u => out.push(b + '/' + u));
      out.push(b);
    }
  } else {
    if (m.needsTownFolder) for (const town of (await dirsOf(D, m.folders.resale)) || []) await inRoot(m.folders.resale + '/' + town);
    await inRoot(m.folders.rental === m.folders.resale ? m.folders.resale : m.folders.rental);
    if (!m.needsTownFolder) await inRoot(m.folders.resale);
  }
  return out;
}

const uniqueCI = list => { const seen = new Set(); return list.filter(p => { const k = lc(p); if (seen.has(k)) return false; seen.add(k); return true; }); };

async function existingFolders(D, row) {
  let raw = [];
  try { raw = await LINK.suggest(D, ADDR, 'properties', row); } catch (e) { raw = []; }
  const kept = raw.filter(p => depthOk(row, p));
  let extra = [];
  try { extra = await looseHits(D, row); } catch (e) { extra = []; }
  return { hits: uniqueCI(kept.concat(extra.filter(p => depthOk(row, p)))), all: uniqueCI(raw.concat(extra)), capped: raw.length >= 5 && kept.length === 0 };
}

/* the row existingFolders looks for: the street and unit the rule's name carries (not core.address, which may differ
   from the label), so the blocking check and the folder that would be made agree. The scan and the maker both use it. */
function probeRow(row, o) {
  const sp = ADDR.splitName(o.name);
  return { market: o.market, label: o.name, core: { address: sp.street, unit: sp.unit, city: o.town || undefined }, dev_project_id: row ? row.dev_project_id : undefined };
}

const flagsOk = m => !!m && typeof m.needsTownFolder === 'boolean' && typeof m.buildingFolders === 'boolean';

/* Where { market, type, name, town } would go, and what is there already. Read-only.
   → { ok, why, path, town, root, parent, parentOk, rootCount, townMissing, building, buildingExists }
     path     the real-cased path: an existing town or building folder keeps its own spelling
     root     the market's folder for this type (NYC Building Information; NJ Resale or Rentals; Florida Resale)
     parent   the folder that must already exist for the place folder to be made in it (null for NYC with no unit)
     parentOk the parent is there (for a root parent: it lists at least one entry, so a half-synced one isn't taken)
     building NYC: the building's folder path as the rule names it; buildingExists the one on the drive, or null: the same name, or
              the building's only folder under another spelling ("565 WEA" for "565 West End Avenue")
     respelled NYC: buildingExists has another spelling: right for a person who asked and sees the path, never certain enough for the scan
     twins    NYC: its folders when there are several under other spellings, so which one can't be told; else [] */
async function planPlace(D, o, mk) {
  const m = (mk || MK).get(o.market);
  const out = { ok: false, why: null, path: null, town: o.town || null, rootThere: false, root: null, parent: null, parentOk: false, rootCount: 0, townMissing: false, building: null, buildingExists: null, respelled: false, twins: [] };
  if (!flagsOk(m)) { out.why = 'The folder rule for ' + (o.market || 'this market') + ' isn\'t known here.'; return out; }
  const type = o.type === 'rental' ? 'rental' : 'resale';
  out.root = m.buildingFolders ? NYC_ROOT : type === 'rental' ? m.folders.rental : m.folders.resale;
  const rootNames = await dirsOf(D, m.needsTownFolder && type === 'resale' ? m.folders.resale : out.root);
  if (rootNames) { out.rootCount = rootNames.length; out.rootThere = true; }
  let town = o.town;
  if (m.needsTownFolder && type === 'resale' && town) {
    const hit = (rootNames || []).find(n => lc(n) === lc(town));
    if (hit) town = hit; else out.townMissing = true;
  }
  out.town = town || null;
  const w = WHERE.placeFolder({ market: o.market, type, name: o.name, town });
  out.why = w.why;
  if (!w.path) return out;
  out.path = w.path;
  const segs = w.path.split('/');
  if (m.buildingFolders) {
    const b = WHERE.buildingFolder(o.name), u = WHERE.unitFolder(o.name);
    out.building = NYC_ROOT + '/' + b;
    out.buildingExists = await resolveCI(D, NYC_ROOT, [b]);
    if (!out.buildingExists) {
      const others = WHERE.sameBuilding(rootNames, o.name), one = WHERE.buildingAmong(rootNames, o.name);
      if (one) { out.buildingExists = NYC_ROOT + '/' + one; out.respelled = true; } else if (others.length > 1) out.twins = others;
    }
    if (out.buildingExists) out.path = out.buildingExists + (u ? '/' + u : '');
    out.parent = u ? (out.buildingExists || out.building) : NYC_ROOT;
    out.parentOk = u ? !!out.buildingExists : !!rootNames;
  } else if (m.needsTownFolder && type === 'resale') {
    out.parent = segs.slice(0, -1).join('/');
    out.parentOk = !out.townMissing && !!rootNames;
  } else {
    out.parent = segs.slice(0, -1).join('/');
    out.parentOk = !!rootNames && rootNames.length > 0;
  }
  out.ok = true;
  return out;
}

/* the unit folders in a New York building's folder that may be this unit, without being named for it alone: "3G Smith" and "3G (rental 2025)" for 3G
   (near-home.js). Never the exact one. → their paths */
async function nearUnits(D, building, unit) {
  if (!building || !tidy(unit)) return [];
  const u = lc(tidy(unit)), starts = n => lc(n).indexOf(u) === 0 && !/[a-z0-9]/.test(lc(n).charAt(u.length));
  return ((await dirsOf(D, building)) || []).filter(n => ADDR.unitKey(n) !== ADDR.unitKey(unit) && lc(n) !== u && (starts(n) || NEAR.unitNear(n, unit))).map(n => building + '/' + n);
}
/* the folders on the drive that may be this home's and aren't by the exact rule (near-home.js): a unit's in its building, a building spelled a way nobody has
   listed, a house's in any town and under either root. o = { market, type, home: { address, unit, town }, rows: the listings and pitches with a folder }
   → NEAR.folder rows, `same` on one that could be used for this home as it is. One that a listing of another home is on is left out: that listing is what is asked
   about. Read-only */
async function nearFolders(D, o) {
  const m = MK.get(o.market), h = o.home, out = [];
  if (!flagsOk(m)) return out;
  const FF = require('./fresh-folder.js');   // here, not at the top: folder-make.js loads both
  const on = p => (o.rows || []).filter(r => r.drive_folder && FF.under(r.drive_folder, p)).map(FF.homeOf);
  const same = x => FF.sameHome(Object.assign({}, x, { town: '' }), Object.assign({}, h, { town: '' })), others = p => { const l = on(p); return l.length > 0 && !l.some(same); };
  const add = (p, name, more) => { if (!others(p) && !out.some(x => lc(x.path) === lc(p))) out.push(Object.assign(NEAR.folder(p, name), more)); };
  if (m.buildingFolders) {
    const names = (await dirsOf(D, NYC_ROOT)) || [], name = h.address + (h.unit ? ' - ' + h.unit : ''), b = names.find(n => lc(n) === lc(WHERE.buildingFolder(name) || '')) || WHERE.buildingAmong(names, name);
    if (b) { for (const p of await nearUnits(D, NYC_ROOT + '/' + b, h.unit)) add(p, p.split('/').pop(), { same: true }); return out; }
    names.filter(n => NEAR.near({ address: h.address }, { text: n }) && !WHERE.sameBuilding([n], name).length).forEach(n => out.push(Object.assign(NEAR.folder(NYC_ROOT + '/' + n, n), { building: true })));
    return out;
  }
  const look = async root => { for (const n of (await dirsOf(D, root)) || []) {
    const p = root + '/' + n, f = FF.folderHome(o.market, p);
    if (NEAR.near(h, { text: n }) && !(f && same(f))) add(p, n, { same: FR.fits({ market: o.market, type: o.type, unit: '', town: h.town }, p) === 'ok' });
  } };
  if (m.needsTownFolder) for (const town of (await dirsOf(D, m.folders.resale)) || []) await look(m.folders.resale + '/' + town);
  else await look(m.folders.resale);
  if (m.folders.rental !== m.folders.resale) await look(m.folders.rental);
  return out;
}

/* decision 25, for one deal (never reads folder_requests). `place` is the deal's places row (or null), for its dev_project_id. */
async function wouldGoFor(row, place, D, now, opts) {
  opts = opts || {};
  const mk = opts.markets || MK;
  const no = (why, extra) => Object.assign({ eligible: false, certain: false, why, path: null, type: null, address: null, unit: null, town: null }, extra || {});
  if (LIVE_STAGES.indexOf(row.stage) === -1) return no('Only a listing in Prep, Active, Accepted offer or In contract gets a folder made for it.');
  if (noFolder(row)) return no('This listing has no folder of its own to find.');
  if (row.dev_project_id || (place && place.dev_project_id)) return no('Developments and their houses are made by hand.');
  let o = null;
  try { o = CK.wantOf(row, null, []); } catch (e) { o = null; }
  if (!o) return no('The name can\'t be read.', { eligible: true });
  if (o.type === 'build' || o.type === 'newdev') return no('Developments and their houses are made by hand.');
  const type = o.type === 'rental' ? 'rental' : 'resale';
  const core = row.core || {}, split = GP.splitTrailing(core.address || row.label);
  const unit = tidy(core.unit) || tidy(split.unit) || null, address = tidy(NAME.baseName(split.street)) || null;   // no "(Rental)": the address as the page would send it
  const info = (why, plan, certain) => ({ eligible: true, certain: !!certain, why, path: (plan && plan.path) || null, type, address, unit, town: (plan && plan.town) || null, market: o.market || null });
  const m = mk.get(o.market);
  if (!flagsOk(m)) { if (opts.log) opts.log('Folder rule: ' + (o.market || 'no market') + ' has no needsTownFolder / buildingFolders flags, so ' + (row.label || row.id) + ' is not certain.'); return info('The folder rule for this market isn\'t known here.', null, false); }
  let plan;
  try { plan = await planPlace(D, { market: o.market, type, name: o.name, town: o.town }, mk); } catch (e) { return info('Drive couldn\'t be read for this listing.', null, false); }
  if (!plan.ok) return info(plan.why || 'The folder can\'t be told.', plan, false);
  if (plan.townMissing) return info('There is no ' + plan.town + ' folder under Resale yet.', plan, false);
  if (m.buildingFolders && !WHERE.unitFolder(o.name)) return info('This New York listing has no unit, so its building folder can\'t be told apart.', plan, false);
  if (plan.twins.length) return info('This building has more than one folder: ' + plan.twins.join(' and ') + '.', plan, false);
  if (plan.respelled) return info('The building\'s folder is spelled another way: ' + plan.buildingExists.split('/').pop() + '.', plan, false);
  if (!plan.parentOk) return info(m.buildingFolders ? 'The building\'s folder isn\'t there yet (a new building).' : m.needsTownFolder && type === 'resale' ? 'The town folder isn\'t there.' : 'The market\'s folder looks empty, so Drive may be half synced.', plan, false);
  const exact = await resolveCI(D, path.posix.dirname(plan.path), [path.posix.basename(plan.path)]);
  if (exact) return info('A folder is already there: ' + exact + '.', plan, false);
  let ex;
  try { ex = await existingFolders(D, probeRow(row, o)); } catch (e) { return info('Drive couldn\'t be read for this listing.', plan, false); }
  const like = m.buildingFolders ? await nearUnits(D, plan.buildingExists, WHERE.unitFolder(o.name)) : [];
  if (like.length) return info('A folder that may be this home\'s is already on Drive: ' + like[0] + '.', plan, false);
  if (ex.capped) return info('There are several folders with similar names.', plan, false);
  if (ex.hits.length) return info('A folder that looks like this one is already on Drive: ' + ex.hits[0] + '.', plan, false);
  const sc = row.scan || {};
  if (sc.candidate) return info('A folder was found for it: ' + sc.candidate + '.', plan, false);
  const at = Date.parse(sc.candidateAiAt);
  if (!(at > (now ? now.getTime() : Date.now()) - AI_RETRY_DAYS * 864e5)) return info('The nightly search hasn\'t looked for an existing folder yet.', plan, false);
  return info(null, plan, true);
}

module.exports = { nearUnits, nearFolders, dirsOf, driveLister, noFolder, AI_RETRY_DAYS, depthOk, addrOf, probeRow, existingFolders, resolveCI, planPlace, wouldGoFor };
