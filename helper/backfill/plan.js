/* ============================================================
   BACKFILL PLAN: live data plus a drive snapshot -> the review Sheet's rows, each with the exact
   operations a later run would make (stage 3, Task 5). PURE: it reads its input and writes
   nothing (no drive, no network, no database); the CLI (helper/backfill.js) gathers the input.

     planBackfill(input) -> { rows, questions }
       input = { props, places, devs, pitches, docs, requests, floorplans?, tasks, found, snapshot, de,
                 propertyTypeOptions, hoodOptions, overrides, priorLogs }
         tasks       asana_tasks rows of kind listing (fields included); a task row may carry market
                     (the CLI's, from its project), else its 📍 State, else its deal's or place's
         floorplans  floorplans rows (id, property_id, geometry_path), for db-paths; optional
         found       { [taskGid]: path | null }, the folder the CLI found by address for a T: task
         priorLogs   readLogs (helper/backfill/logs.js): a done rename/move from a stored folder now
                     gone, and the `kept: <name> (why)` lines; nothing is left out because of them
         overrides   Matt's corrections { [rowId]: { name?, folder?, type?, town?, townFolder?, propertyType? } }
       rows: D: (developments), B: (NYC buildings), P: (a place with deals), T: (a list-side task
       with no deal). A row is { id, kind, market, tasks, workspaceName, proposedName, type, folderNow,
       folderWant, inside, fields, questions, ops, check, after? }. A row with no ops and no question
       is left out (its target is already on the rule). questions: the rows with a question.
       check = the first 10 hex characters of sha1(JSON.stringify(ops)).

   Op order within a row (fixed): Asana ops; a mkdir of a town or target folder; the place folder's
   one rename / move / merge; the inside ops, under the place's new path; rmdir-if-empty; db-folder;
   db-paths. A db-paths map lists [old prefix, new prefix] pairs relative to the job folder, the
   longest old prefix first, then by string (so the first match, or each in turn, gives the same
   answer); a case-only rename keeps its pair, since stored paths are compared case-sensitively.
   A doubt that stops the place's folder op (SSDG, another drive, no town folder, an unread folder,
   a shared child...) makes the row question only: no Asana, Drive or db op at all.
   Every input list is sorted by a stable key first, so a check never depends on input order.

   The rules are Task 5's brief, numbered as there:
     1, 2 names and fields     helper/backfill/plan-asana.js
     3, 5 the place folder     here (placeFolderOps), with plan-tree.js
     4    inside the folder    plan-tree.js walkInside
     6    NYC buildings        plan-buildings.js
     7    developments         plan-devs.js
     8    two places, one folder: a question on each, no folder op; a T: row in a P: row's own
          folder is that place (sameFolder): Asana ops only, after the P: row
     9    overrides
   Unknown parts of the snapshot (error, missing, more) are never read as empty: a row that needs
   to see inside one gets the question "Couldn't read <path>".
   ============================================================ */
'use strict';

const crypto = require('crypto');
const N = require('../../assets/js/naming.js');
const A = require('../../assets/js/address-aliases.js');
const RULES = require('../../assets/js/drive-rules.js');
const S = require('./snapshot.js');
const W = require('../../assets/js/place-folder.js');
const T = require('./plan-tree.js');
const AS = require('./plan-asana.js');
const MAP = require('../../assets/js/asana-map.js');
const { planBuildings } = require('./plan-buildings.js');
const { planDevs, devOfDeal, kindOf } = require('./plan-devs.js');
const L = require('./logs.js');
const { P } = T;

const hash = ops => crypto.createHash('sha1').update(JSON.stringify(ops)).digest('hex').slice(0, 10);
const STATE_MARKET = { NY: 'NYC', NYC: 'NYC', NJ: 'NJ', FL: 'FL' };
const cmp = (x, y) => x < y ? -1 : x > y ? 1 : 0;
const byNewest = (a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')) || cmp(String(a.id), String(b.id));
/* every input list in one stable order, so a row's check never depends on how the CLI listed things */
const sortBy = (list, key) => (list || []).filter(Boolean).slice().sort((a, b) => cmp(key(a), key(b)));
const KEYS = { props: r => String(r.id), places: r => String(r.id), pitches: r => String(r.id), devs: r => String(r.id),
  tasks: r => String(r.gid), docs: r => String(r.property_id) + '|' + String(r.pitch_id) + '|' + String(r.tool), requests: r => String(r.id),
  floorplans: r => String(r.id), de: r => String(r.de_listing_id || (r.raw && r.raw.id) || JSON.stringify(r.raw || {})) };
function stableInput(input) {
  const out = Object.assign({}, input);
  Object.keys(KEYS).forEach(k => { out[k] = sortBy(input[k], KEYS[k]); });
  return out;
}
const stripDeal = p => { const n = P.norm(p); return RULES.DEAL_FOLDER.test(P.last(n)) ? P.parent(n) : n; };
const driveId = url => { const m = /\/folders\/([A-Za-z0-9_-]+)|[?&]id=([A-Za-z0-9_-]+)/.exec(String(url || '')); return m ? m[1] || m[2] : null; };

function context(input) {
  input = stableInput(input);
  const ctx = { input, snapshot: input.snapshot || { roots: {} }, overrides: input.overrides || {}, priorLogs: input.priorLogs || [] };
  ctx.kept = L.keptOps(ctx.priorLogs);
  ctx.placeById = new Map((input.places || []).filter(Boolean).map(p => [p.id, p]));
  ctx.taskByGid = new Map((input.tasks || []).filter(Boolean).map(t => [String(t.gid), t]));
  ctx.devById = new Map((input.devs || []).filter(Boolean).map(d => [d.id, d]));
  ctx.listDeals = (input.props || []).filter(p => p && p.side !== 'buy');
  ctx.stored = [];
  [['properties', input.props], ['pitches', input.pitches], ['dev_projects', input.devs]].forEach(([table, list]) =>
    (list || []).forEach(r => { if (r && r.drive_folder) ctx.stored.push({ table, id: r.id, folder: P.norm(r.drive_folder) }); }));
  ctx.taskOf = d => {
    if (!d.asana_gid) return null;
    return ctx.taskByGid.get(String(d.asana_gid)) || { gid: String(d.asana_gid), name: (d.asana && d.asana.name) || d.label, fields: (d.asana && d.asana.fields) || {} };
  };
  ctx.nameOfDeal = d => { const t = ctx.taskOf(d); return (t && t.name) || d.label || ''; };
  ctx.idMap = S.byId(ctx.snapshot);
  return ctx;
}

/* ---------------- the place folder (rules 3, 5, 8) ---------------- */

/* the path seen after the B: rows: { path, after } */
function translate(ctx, p) {
  for (const m of ctx.bMoves) if (P.under(p, m.from)) {
    const kid = (m.shared || []).find(s => P.under(p, m.from + '/' + s));
    if (kid) return { path: P.norm(p), after: null, shared: kid };   // a unit in both buildings stays where it is
    return { path: P.rebase(p, m.from, m.to), after: m.id };
  }
  return { path: P.norm(p), after: null };
}
/* look, as the drive will be once the B: rows ran */
function lookAfter(ctx, p) {
  const l = T.look(ctx.snapshot, p);
  if (l.state === 'ok') return l;
  for (const m of ctx.bMoves) if (P.under(p, m.to)) { const x = T.look(ctx.snapshot, P.rebase(p, m.to, m.from)); if (x.state === 'ok') return Object.assign({}, x, { after: m.id }); }
  return l;
}
const afterOf = (ctx, p) => { for (const m of ctx.bMoves) if (P.under(p, m.to)) return m.id; return null; };

function sharedNames(a, b) {
  const have = new Set((b.dirs || []).map(d => d.name.toLowerCase()));
  return (a.dirs || []).filter(d => have.has(d.name.toLowerCase())).map(d => d.name).sort();
}

function movedByLog(ctx, from) {
  return ctx.priorLogs.some(l => l && l.state === 'done' && (l.op === 'rename' || l.op === 'move') && P.lc(l.from) === P.lc(from));
}

/* db-folder for every stored row at or under `from` (repoint: only rows at `from` itself, when asked) */
function dbFolders(ctx, from, to, opts) {
  const ops = [];
  ctx.stored.forEach(s => {
    const cur = translate(ctx, s.folder).path;
    if (!P.under(cur, from)) return;
    if (opts.only && !opts.only(s, cur)) return;
    const op = { op: 'db-folder', table: s.table, id: s.id, from: cur, to: P.rebase(cur, from, to) };
    if (opts.repoint === true || (opts.repoint === 'exact' && P.lc(cur) === P.lc(from))) op.repoint = true;
    ops.push(op);
  });
  return ops;
}

/* a paperwork folder or file anywhere under a snapshot node */
const holdsPaper = n => (n.dirs || []).some(x => x.paperwork || (!x.file && holdsPaper(x)));

/* the inside moves would leave a pitch's stored paths behind (its pieces' paths by pitch_id, or its own
   folder): the question, else null. A pitch is the place's when its folder is the place folder or under it;
   its pieces' paths are relative to that folder. db-paths rewrites only a deal's paths. */
function pitchStale(ctx, now, base, moves) {
  if (!moves || !moves.length) return null;
  const hit = rel => moves.some(m => P.under(rel, m.from));
  for (const pi of ctx.input.pitches || []) {
    if (!pi || !pi.drive_folder) continue;
    const cur = translate(ctx, pi.drive_folder).path;
    const from = P.under(cur, now) ? now : P.under(cur, base) ? base : null;
    if (from === null) continue;
    const pre = P.norm(cur).slice(P.norm(from).length).replace(/^\//, '');
    if (pre && hit(pre)) return "A pitch's stored folder would lose its path";
    if (T.pitchStrings(pi, ctx.input).some(s => hit(P.join(pre, s)))) return 'Pitch pieces would lose their paths';
  }
  return null;
}

/* r: the row being built (parts filled here). o = { now, want, deals, override, building } */
function placeFolderOps(ctx, r, o) {
  const q = s => { r.questions.push(s); r.block = true; return false; };
  let now = o.now;
  const want = o.want;
  if (P.drive(now) === P.SSDG) return q('In SSDG: read-only');
  if (P.drive(now) !== P.drive(want)) return q('On another shared drive: ' + now);
  const unsure = ctx.bUnsure.find(u => P.under(now, u.path));
  if (unsure) return q('Its building folder is a question first: ' + P.last(unsure.path));
  if (ctx.devFolders.has(P.lc(now))) return true;   // a development's folder: no folder op

  const nowL = lookAfter(ctx, now), wantL = lookAfter(ctx, want);
  const parts = r.parts;
  let base = now, orig = null, roots = [];

  if (nowL.state === 'outside') return q('Not in a folder the backfill reads (it has no standard place yet): ' + now);
  if (nowL.state === 'unknown' || (nowL.state === 'ok' && !nowL.opened)) return q("Couldn't read " + now);
  if (nowL.state === 'ok' && !nowL.after) now = nowL.real;   // the drive's own spelling: a stored case slip is no rename
  // a no-unit NYC place is its building's own folder: renamed to another building only while nothing else lives in it
  // (the test drive-follow.js uses: another stored row under it, or a folder that is not a piece, photo, Docs or year folder)
  if (o.building && nowL.state === 'ok' && P.lc(now) !== P.lc(want) && !P.below(want, now)) {
    const mine = new Set(o.deals.map(d => d.id));
    const others = ctx.stored.some(s => !(s.table === 'properties' && mine.has(s.id)) && P.under(translate(ctx, s.folder).path, now));
    const odd = (nowL.node.dirs || []).some(x => !x.file && !String(x.name).startsWith('.') && !RULES.allowedInJob(x.name) && !/^docs?$/i.test(x.name) && !RULES.DEAL_FOLDER.test(x.name));
    if (others || odd) return q('Other places live in this building: rename it on its building row');
  }
  if (nowL.state === 'absent') {
    // a run stopped after its place rename / move: finish its db ops
    if (!(movedByLog(ctx, now) || wantL.state === 'ok')) return q('The stored folder is gone: ' + now);
    if (wantL.state !== 'ok' || !wantL.opened) return q("Couldn't read " + want);
    parts.dbFolder = dbFolders(ctx, now, want, { repoint: true });
    base = want; orig = wantL.node; roots = [wantL.node];
  } else if (P.lc(now) === P.lc(want)) {
    if (now !== want) parts.place = [{ op: 'rename', from: now, to: want }];   // case only: the runner goes through a temp name
    if (parts.place) parts.dbFolder = dbFolders(ctx, now, want, {});
    base = want; orig = nowL.node; roots = [nowL.node];
  } else if (P.below(want, now)) {
    // the stored folder is an ancestor (a building stored for its unit): repoint only
    if (wantL.state !== 'ok') return q('No folder ' + P.last(want) + ' inside ' + now);
    if (!wantL.opened) return q("Couldn't read " + want);
    const mine = new Set(o.deals.map(d => d.id));
    parts.dbFolder = dbFolders(ctx, now, want, { repoint: true, only: (s, cur) => s.table === 'properties' && mine.has(s.id) && P.lc(cur) === P.lc(now) })
      .map(op => Object.assign(op, { to: want }));
    base = want; orig = wantL.node; roots = [wantL.node];
  } else if (wantL.state === 'ok') {
    if (!wantL.opened) return q("Couldn't read " + want);
    const shared = sharedNames(nowL.node, wantL.node);
    if (shared.length) return q('These folders become one: ' + shared.join(', ') + ' in both');
    // the run's merge leaves paperwork (and the folder holding it) where it is: the place would be split in two
    if (holdsPaper(nowL.node)) return q('Paperwork would stay behind in ' + now + ': merge by hand');
    r.questions.push('These folders become one: ' + now + ' and ' + want);
    parts.place = [{ op: 'merge', from: now, to: want }];
    parts.dbFolder = dbFolders(ctx, now, want, { repoint: 'exact' });
    base = want; orig = { dirs: (nowL.node.dirs || []).concat(wantL.node.dirs || []) }; roots = [nowL.node, wantL.node];
  } else if (wantL.state === 'absent') {
    const par = P.parent(want), parL = lookAfter(ctx, par);
    if (parL.state !== 'ok') {
      const gp = lookAfter(ctx, P.parent(par));
      if (parL.state !== 'absent' || gp.state !== 'ok' || !gp.opened) return q("Couldn't read " + par);
      if (!(parts.mkdirTown || []).some(m => P.lc(m.path) === P.lc(par))) parts.mkdir = [{ op: 'mkdir', path: par }];
    }
    parts.place = [{ op: P.lc(P.parent(now)) === P.lc(par) ? 'rename' : 'move', from: now, to: want }];
    parts.dbFolder = dbFolders(ctx, now, want, {});
    base = want; orig = nowL.node; roots = [nowL.node];
  } else return q("Couldn't read " + want);

  if (nowL.after) r.after = nowL.after;
  const aft = afterOf(ctx, want) || (wantL && wantL.after);
  if (aft) r.after = aft;

  // rule 4 inside, and rule 5's db-paths
  const vroot = T.vtree(...roots);
  const walk = T.walkInside({ root: vroot, orig, base, building: o.building });
  walk.stays.forEach(s => r.inside.push('stays: ' + s));
  if (walk.unknown.length) { walk.unknown.forEach(u => r.questions.push("Couldn't read " + P.join(base, u))); return true; }
  const pitch = pitchStale(ctx, now, base, walk.moves);
  if (pitch) return q(pitch);
  parts.inside = walk.ops.filter(x => x.op !== 'rmdir-if-empty');
  parts.rmdir = walk.ops.filter(x => x.op === 'rmdir-if-empty');
  const origRoot = roots.length > 1 ? { dirs: orig.dirs } : roots[0];
  o.deals.forEach(d => {
    if (!d.drive_folder) return;
    const cur = translate(ctx, d.drive_folder).path;
    if (!P.under(cur, now) && !P.under(cur, base)) return;
    const from = P.under(cur, now) ? now : base;
    const dealRel = P.norm(cur).slice(P.norm(from).length).replace(/^\//, '');
    if (dealRel && !RULES.DEAL_FOLDER.test(dealRel)) return;
    const m = T.dealMap({ deal: d, input: ctx.input, dealRel, moves: walk.moves, origRoot, vroot });
    m.questions.forEach(x => r.questions.push(x));
    if (m.map.length) parts.dbPaths = (parts.dbPaths || []).concat([{ op: 'db-paths', propertyId: d.id, jobFolder: P.join(base, dealRel), map: m.map }]);
  });
  return true;
}

/* NJ resale: the existing town folder whose name is the town, or Matt's townFolder */
function townFolder(ctx, r, town, override) {
  const root = W.NJ_RESALE, node = ctx.snapshot.roots && ctx.snapshot.roots[root];
  const unread = () => { r.questions.push("Couldn't read the town folders"); r.block = true; return undefined; };
  if (!node || T.closed(node)) return override.townFolder || town ? unread() : null;
  if (override.townFolder) {
    const name = String(override.townFolder).trim();
    const hit = (node.dirs || []).find(d => !d.file && d.name.toLowerCase() === name.toLowerCase());
    if (!hit) r.parts.mkdirTown = [{ op: 'mkdir', path: root + '/' + name }];
    return hit ? hit.name : name;
  }
  if (!town) return null;
  const dirs = (node.dirs || []).filter(d => !d.file && !d.paperwork);
  const hit = dirs.find(d => d.name.toLowerCase() === town.toLowerCase());
  if (hit) return hit.name;
  const like = dirs.filter(d => d.name.toLowerCase().indexOf(town.toLowerCase()) !== -1).map(d => d.name).sort();
  r.block = true;
  r.questions.push('No town folder ' + town + (like.length ? ': is it ' + like.join(' or ') + '?' : ': answer with town folder: <name>'));
  return undefined;
}

/* ---------------- P: and T: rows ---------------- */

function newRow(id, kind) {
  return { id, kind, market: null, tasks: [], workspaceName: null, proposedName: null, type: null, folderNow: null, folderWant: null,
    inside: [], fields: [], questions: [], ops: [], parts: {} };
}

/* o = { row, tasks, deals, market, type, dev, place, now, foundByAddress } */
function fillPlace(ctx, o) {
  const r = o.row, ov = ctx.overrides[r.id] || {};
  if (Object.keys(ov).length) r.inside.push("Matt's correction used");
  r.market = o.market; r.tasks = o.tasks.map(t => String(t.gid));
  const newest = o.tasks[0];
  r.workspaceName = (o.deals[0] && o.deals[0].label) || N.baseName(newest.name);
  let type = ov.type && ['resale', 'rental', 'build', 'newdev'].indexOf(ov.type) !== -1 ? ov.type : o.type;
  r.type = type;

  // rule 1
  const nm = AS.names({ tasks: o.tasks, newest, market: o.market, devHouse: !!o.dev, override: ov.name, hoodOptions: ctx.input.hoodOptions });
  nm.questions.forEach(x => r.questions.push(x));
  if (!nm.base) return r;
  r.proposedName = nm.base + (AS.isRentalTask(newest) ? ' (Rental)' : '');
  r.parts.asana = nm.ops.slice();

  // rule 2
  const hood = AS.spaced(AS.fieldsOf(newest)[AS.F.hood]);
  const town = AS.spaced(ov.town) || hood || nm.town || (o.place && AS.spaced(o.place.town)) || '';
  o.tasks.forEach(t => {
    const deal = o.deals.find(d => String(d.asana_gid) === String(t.gid));
    const nameOp = nm.ops.find(x => x.gid === String(t.gid));
    const fl = AS.fields({ task: t, town: AS.spaced(ov.town) || nm.town || (o.place && o.place.town) || '', core: deal && deal.core, nameOp, de: ctx.input.de,
      base: nm.base, options: ctx.input.propertyTypeOptions, hoodOptions: ctx.input.hoodOptions, override: ov.propertyType });
    r.parts.asana = r.parts.asana.concat(fl.ops);
    fl.lines.forEach(x => { if (r.fields.indexOf(x) === -1) r.fields.push(x); });
    fl.inside.forEach(x => { if (r.inside.indexOf(x) === -1) r.inside.push(x); });
    fl.questions.forEach(x => { if (r.questions.indexOf(x) === -1) r.questions.push(x); });
  });

  // a build's P: row: names and fields only, after its D: row
  if (type === 'build' && o.dev) { r.after = 'D:' + o.dev.id; r.folderNow = o.now || null; return r; }
  if (type === 'newdev') { r.folderNow = o.now || null; return r; }

  // rule 3
  if (!o.now) return r;
  r.folderNow = o.now;
  if (o.foundByAddress) r.inside.push('Folder found by address');
  let want;
  if (ov.folder) want = P.norm(ov.folder);
  else {
    let tf = null;
    if (o.market === 'NJ' && type === 'resale') {
      tf = townFolder(ctx, r, town, ov);
      if (tf === undefined) return r;
    }
    const w = W.placeFolder({ market: o.market, type, name: nm.base, town: tf });
    if (!w.path) { r.questions.push(w.why); r.block = true; return r; }
    want = w.path;
  }
  r.folderWant = want;
  const now = translate(ctx, o.now);
  if (now.shared) { r.questions.push(now.shared + ' is in both building folders'); r.block = true; return r; }
  if (now.after) r.after = now.after;
  const building = o.market === 'NYC' && !W.unitFolder(nm.base);
  r.folderMark = { q: r.questions.length, inside: r.inside.length, block: !!r.block };   // what the folder op adds, for sameFolder
  placeFolderOps(ctx, r, { now: now.path, want, deals: o.deals, building });
  return r;
}

function marketOfTask(t, fallback) {
  if (t && t.market) return t.market;
  const s = AS.spaced(AS.fieldsOf(t)[AS.F.state]).toUpperCase();
  return STATE_MARKET[s] || fallback || null;
}

function linkFolder(ctx, t) {
  const id = driveId(AS.fieldsOf(t)[AS.F.link]);
  const p = id && ctx.idMap.get(id);
  return p ? stripDeal(p) : null;
}

function placeRows(ctx) {
  const rows = [];
  const byPlace = new Map();
  ctx.listDeals.forEach(d => { if (d.place_id) byPlace.set(d.place_id, (byPlace.get(d.place_id) || []).concat([d])); });
  byPlace.forEach((deals, placeId) => {
    deals = deals.slice().sort(byNewest);
    const tasks = deals.map(ctx.taskOf).filter(Boolean);
    if (!tasks.length) return;
    const place = ctx.placeById.get(placeId) || null;
    const devId = deals.map(d => devOfDeal(ctx, d)).find(Boolean) || (place && place.dev_project_id) || null;
    const dev = devId ? ctx.devById.get(devId) || null : null;
    const market = deals.map(d => d.market).find(Boolean) || (place && place.market) || marketOfTask(tasks[0]);
    let type;
    if (dev) type = kindOf(ctx, dev) === 'newdev' ? 'newdev' : 'build';
    else type = deals.every(d => d.kind === 'rental' || AS.isRentalTask(ctx.taskOf(d) || {})) ? 'rental' : 'resale';
    const withFolder = deals.find(d => d.drive_folder);
    let now = withFolder ? stripDeal(withFolder.drive_folder) : null;
    if (!now) now = tasks.map(t => linkFolder(ctx, t)).find(Boolean) || null;
    rows.push(fillPlace(ctx, { row: newRow('P:' + placeId, 'place'), tasks, deals, market, type, dev, place, now }));
  });
  return rows;
}

function taskRows(ctx) {
  const rows = [];
  (ctx.input.tasks || []).forEach(t => {
    if (!t || (t.kind && t.kind !== 'listing') || t.property_id || t.pitch_id) return;
    const id = 'T:' + t.gid, ov = ctx.overrides[id] || {};
    const side = AS.spaced(AS.fieldsOf(t)[AS.F.side]);
    let list = MAP.isGvcListing({ fields: AS.fieldsOf(t) });   // the app's one list of our sides (D51; Direct and Both Sides, decision 46)
    if (!side) {
      if (ov.type === 'buy') return;
      if (ov.type !== 'list') {
        const r = newRow(id, 'task');
        Object.assign(r, { market: marketOfTask(t), tasks: [String(t.gid)], workspaceName: N.baseName(t.name), questions: ['List side or buy side?'] });
        rows.push(r); return;
      }
      list = true;
    }
    if (!list) return;
    const found = ctx.input.found || {};
    let now = linkFolder(ctx, t), byAddress = false;
    if (!now && found[t.gid]) { now = stripDeal(found[t.gid]); byAddress = true; }
    const market = marketOfTask(t);
    const type = AS.isRentalTask(t) ? 'rental' : 'resale';
    rows.push(fillPlace(ctx, { row: newRow(id, 'task'), tasks: [t], deals: [], market, type, dev: null, place: null, now, foundByAddress: byAddress }));
  });
  return rows;
}

/* a T: row (a past list-side task, no deal) in the same place folder as a P: row is that place, not a
   second one: it keeps only its Asana ops and waits for the P: row, which does the folder */
function sameFolder(rows) {
  const pOf = new Map();
  rows.forEach(r => { if (r.kind === 'place' && r.folderNow && !pOf.has(P.lc(r.folderNow))) pOf.set(P.lc(r.folderNow), r); });
  rows.forEach(r => {
    if (r.kind !== 'task' || !r.folderNow || !r.folderMark) return;
    const p = pOf.get(P.lc(r.folderNow));
    if (!p) return;
    const m = r.folderMark;
    r.questions = r.questions.slice(0, m.q);
    r.inside = r.inside.slice(0, m.inside).concat(['Its folder is on row ' + p.id]);
    r.block = m.block;
    r.parts = { asana: (r.parts && r.parts.asana) || [] };
    r.folderWant = null;
    r.after = p.id;
  });
}

/* rule 8: two places wanting one folder -> a question on each, no folder op */
function twoPlaces(rows) {
  const groups = new Map();
  rows.forEach(r => { if (r.folderNow && r.folderWant) groups.set(P.lc(r.folderWant), (groups.get(P.lc(r.folderWant)) || []).concat([r])); });
  groups.forEach(g => {
    if (g.length < 2) return;
    g.forEach(r => {
      r.questions.push('Two places want one folder: ' + r.folderWant + ' (' + g.filter(x => x !== r).map(x => x.id).join(', ') + ')');
      r.block = true;
      r.inside = r.inside.filter(x => !/^stays: |^kept: /.test(x));
      delete r.after;
    });
  });
}

const ORDER = ['asana', 'mkdirTown', 'mkdir', 'place', 'inside', 'rmdir', 'dbFolder', 'dbPaths'];
function finish(ctx, r) {
  (ctx.kept[r.id] || []).forEach(k => r.inside.push('kept: ' + P.last(k.from || '') + ' (' + k.why + ')'));
  if (r.block) { r.parts = {}; r.ops = []; delete r.after; }   // a doubt that stops the folder op: question only, no op at all
  delete r.block;
  if (!r.parts) { r.check = hash(r.ops); return r; }
  const parts = r.parts;
  r.ops = ORDER.reduce((all, k) => all.concat(parts[k] || []), []);
  delete r.parts;
  if (!r.ops.length) delete r.after;
  r.check = hash(r.ops);
  return r;
}

function planBackfill(input) {
  const ctx = context(input || {});
  const b = planBuildings(ctx);
  ctx.bMoves = b.moves; ctx.bUnsure = b.unsure;
  const d = planDevs(ctx);
  ctx.devFolders = d.folders;
  const places = placeRows(ctx).concat(taskRows(ctx));
  sameFolder(places);
  twoPlaces(places);
  places.forEach(r => { delete r.folderMark; });
  const rows = d.rows.concat(b.rows, places).map(r => finish(ctx, r))
    // a row Matt's correction settled stays (with nothing to do), so the Sheet keeps the correction for the next plan
    .filter(r => r.ops.length || r.questions.length || ((input || {}).overrides && input.overrides[r.id] && Object.keys(input.overrides[r.id]).length));
  return { rows, questions: rows.filter(r => r.questions.length) };
}

module.exports = { planBackfill, hash };
