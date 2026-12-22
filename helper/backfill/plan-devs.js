/* ============================================================
   BACKFILL PLAN DEVELOPMENTS: the D: rows (rule 7 of helper/backfill/plan.js).

   Finished one-off work. Before it is ever run again, teach it drive-rules.js LISTING_FOLDER ("2026 listing", D166).

   Pure. One D: row per dev_projects row, and one per folder directly in a market's
   New Development that no dev_projects row has (EXCLUDE_DEV and the templates excepted;
   `00 SFH TEMPLATE` is a single-house build row). A folder with no dev_projects row is a
   question until Matt answers type: newdev / build / leave.

   A development's kind: house_listing_id set -> a single-house build; its houses are "House N"
   -> a multi-house build; otherwise multi-unit (newdev).
     multi-unit on the template (four or more top folders "<n> - "): only a duplicate number,
       a question naming both and the next free number for the later one;
     multi-unit off the template: each top folder moved into its template folder (DEV_TARGETS),
       mkdir first when absent, deep: true; paperwork, loose files and unknown names stay;
     a build: BUILD_RULES plus the listing rules (plan-tree walkInside), and one db-paths per house
       deal (multi-house: per House N folder, relative to it). Every build inside op is here, never
       on the house's P: row. A multi-house deal whose House can't be read: question only ("Which house?").
     multi-unit off the template, a stored path (a deal's or pitch's folder or piece path) under a top
       folder it would move: question only ("Stored pieces would lose their paths").
   Decision 7: asana-project-address when the project's description's first line isn't an
   address and the development's places share one street address; else a question.

     planDevs(ctx) -> { rows, folders: Set(lc dev folder) }
   ============================================================ */
'use strict';

const A = require('../../assets/js/address-aliases.js');
const RULES = require('../../assets/js/drive-rules.js');
const T = require('./plan-tree.js');
const { P } = T;

const EXCLUDE_DEV = ['Archive', 'New Dev - Projects', 'New Dev - Market Reports', 'Print Ready Material for Lisa', 'Master Template List',
  '0 - TEMPLATED NEW DEV FOLDER'];
const SFH_TEMPLATE = '00 sfh template';

/* multi-unit off the template: lower-cased name -> template folder, first match */
const DEV_TARGETS = [
  [n => /^branding/.test(n), '1 - Branding'],
  [n => /^photo video/.test(n) || /renderings/.test(n) || n === 'final renders', '0 - Approved Assets'],
  [n => /^construction/.test(n), '7 - Construction Schedule'],
  [n => /^sales/.test(n) || /^pricing/.test(n), '5 - Reporting, Pricing & Comps'],
  [n => /^marketing/.test(n), '2 - Marketing - Working Files'],
  [n => n === 'floorplans' || n === 'stacking plan', '3 - Assets from Developer']
];
const devTarget = name => { const n = name.trim().toLowerCase(); const hit = DEV_TARGETS.find(t => t[0](n)); return hit ? hit[1] : null; };

/* a build's own top folders (decision 20) */
function buildRule(name) {
  const n = name.trim().toLowerCase();
  if (n === 'renders' || n === 'final renders') return { rename: 'Final Renders' };
  if (n === 'architecturals' || n === 'site plan') return { into: 'Architecturals & Site Plan' };
  if (n === 'finish schedule' || n === 'finishes') return { rename: 'Finishes' };
  return null;
}

const NUMBERED = /^(\d+) - /;
const readsAsAddress = s => /^\d+[A-Z]?(-\d+)?\s+\S/i.test(String(s || '').trim());
const houseOf = s => { const m = /^house\s*([A-Z0-9]+)$/i.exec(String(s || '').trim()); return m ? m[1].toUpperCase() : ''; };

function devRow(id, extra) {
  return Object.assign({ id, kind: 'dev', market: null, tasks: [], workspaceName: null, proposedName: null, type: null, folderNow: null,
    folderWant: null, inside: [], fields: [], questions: [], ops: [], parts: {} }, extra);
}

/* a stored path (a deal's or pitch's folder, or one of their pieces' paths) under a top folder the moves
   would move: db-paths rewrites only a place's inside, so the row asks instead */
function storedUnder(ctx, folder, tops) {
  const hit = rel => tops.some(t => P.under(rel, t));
  const owners = [];
  (ctx.input.props || []).forEach(d => { if (d && d.drive_folder) owners.push({ folder: d.drive_folder, strings: () => T.storedStrings(d, ctx.input) }); });
  (ctx.input.pitches || []).forEach(p => { if (p && p.drive_folder) owners.push({ folder: p.drive_folder, strings: () => T.pitchStrings(p, ctx.input) }); });
  (ctx.input.devs || []).forEach(v => { if (v && v.drive_folder) owners.push({ folder: v.drive_folder, strings: () => [] }); });
  return owners.some(o => {
    if (!P.under(o.folder, folder)) return false;
    const pre = P.norm(o.folder).slice(P.norm(folder).length).replace(/^\//, '');
    if (pre && hit(pre)) return true;
    return o.strings().some(s => hit(P.join(pre, s)));
  });
}

/* multi-unit: off the template, each top folder into its template folder; on it, duplicate numbers */
function newdevOps(row, node, folder, ctx) {
  const tops = (node.dirs || []).slice().sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
  const onTemplate = tops.filter(d => !d.file && NUMBERED.test(d.name)).length >= 4;
  const ops = [];
  if (onTemplate) {
    const byNo = new Map();
    tops.filter(d => !d.file && NUMBERED.test(d.name)).forEach(d => { const n = +NUMBERED.exec(d.name)[1]; byNo.set(n, (byNo.get(n) || []).concat([d.name])); });
    const used = new Set(byNo.keys());
    byNo.forEach((names, n) => {
      if (names.length < 2) return;
      let free = 0; while (used.has(free)) free++;
      used.add(free);
      const later = names[names.length - 1];
      row.questions.push('Two ' + n + ' - folders: ' + names.join(' and ') + '; ' + later + ' could be ' + later.replace(NUMBERED, free + ' - '));
    });
    return ops;
  }
  const have = new Set(tops.filter(d => !d.file).map(d => d.name.toLowerCase()));
  tops.forEach(d => {
    if (d.file || d.paperwork || d.error) { row.inside.push('stays: ' + d.name); return; }
    if (NUMBERED.test(d.name)) return;
    const target = devTarget(d.name);
    if (!target) { row.inside.push('stays: ' + d.name); return; }
    const tnode = tops.find(x => !x.file && x.name.toLowerCase() === target.toLowerCase());
    if (tnode && (tnode.more || tnode.error || tnode.paperwork)) { row.questions.push("Couldn't read " + P.join(folder, tnode.name)); return; }
    if (tnode && (tnode.dirs || []).some(x => x.name.toLowerCase() === d.name.toLowerCase())) {
      row.questions.push(target + ' already holds a ' + d.name + ': ' + d.name + ' stays until Matt says'); return;
    }
    if (!have.has(target.toLowerCase())) { ops.push({ op: 'mkdir', path: P.join(folder, target) }); have.add(target.toLowerCase()); }
    ops.push({ op: 'move', from: P.join(folder, d.name), to: P.join(folder, target, d.name), deep: true });
  });
  const moved = ops.filter(o => o.op === 'move').map(o => P.last(o.from));
  if (ctx && moved.length && storedUnder(ctx, folder, moved)) {
    row.questions.push('Stored pieces would lose their paths'); row.block = true; return [];
  }
  return ops;
}

/* a build's folder (or one House N of it): its inside ops and each house deal's db-paths */
function buildOps(row, ctx, node, base, deals, dealRelOf) {
  const vroot = T.vtree(node);
  const walk = T.walkInside({ root: vroot, orig: node, base, topRule: buildRule });
  walk.stays.forEach(s => row.inside.push('stays: ' + s));
  if (walk.unknown.length) {
    walk.unknown.forEach(u => row.questions.push("Couldn't read " + P.join(base, u)));
    return;
  }
  row.parts.inside = (row.parts.inside || []).concat(walk.ops.filter(o => o.op !== 'rmdir-if-empty'));
  row.parts.rmdir = (row.parts.rmdir || []).concat(walk.ops.filter(o => o.op === 'rmdir-if-empty'));
  deals.forEach(d => {
    const dealRel = dealRelOf(d);
    const m = T.dealMap({ deal: d, input: ctx.input, dealRel, moves: walk.moves, origRoot: node, vroot });
    m.questions.forEach(q => row.questions.push(q));
    if (m.map.length) row.parts.dbPaths = (row.parts.dbPaths || []).concat([{ op: 'db-paths', propertyId: d.id, jobFolder: P.join(base, dealRel), map: m.map }]);
  });
}

/* the folder of a development, checked: { node } or a question on the row */
function folderNode(row, ctx, folder) {
  const q = x => { row.questions.push(x); row.block = true; return null; };   // question only: no op at all on the row
  if (P.drive(folder) === P.SSDG) return q('In SSDG: read-only');
  const l = T.look(ctx.snapshot, folder);
  if (l.state === 'absent') return q("The development's folder is gone: " + folder);
  if (l.state === 'outside') return q('Not in a folder the backfill reads (it has no standard place yet): ' + folder);   // e.g. an NYC development: no New Development root there
  if (l.state !== 'ok' || !l.opened) return q("Couldn't read " + folder);
  return l.node;
}

function devOfDeal(ctx, d) {
  if (d.dev_project_id) return d.dev_project_id;
  const pl = d.place_id && ctx.placeById.get(d.place_id);
  return (pl && pl.dev_project_id) || null;
}

function kindOf(ctx, dev) {
  if (dev.house_listing_id) return 'single';
  const deals = ctx.listDeals.filter(d => devOfDeal(ctx, d) === dev.id);
  const places = (ctx.input.places || []).filter(p => p && p.dev_project_id === dev.id);
  const house = deals.some(d => A.splitName(ctx.nameOfDeal(d)).house || houseOf((d.core || {}).unit)) ||
    places.some(p => A.splitName(p.label || p.address).house);
  return house ? 'multi' : 'newdev';
}

function fillBuild(row, ctx, dev, folder, node, kind) {
  const deals = dev ? ctx.listDeals.filter(d => devOfDeal(ctx, d) === dev.id || (dev.house_listing_id && d.id === dev.house_listing_id)) : [];
  const relIn = (d, base) => {
    const f = d.drive_folder && P.below(d.drive_folder, base) ? P.norm(d.drive_folder).slice(P.norm(base).length + 1) : '';
    return f && RULES.DEAL_FOLDER.test(f) ? f : '';
  };
  if (kind === 'single') { buildOps(row, ctx, node, folder, deals, d => relIn(d, folder)); return; }
  const houses = (node.dirs || []).filter(d => !d.file && !d.paperwork && /^house\s*[A-Z0-9]+$/i.test(d.name.trim()))
    .slice().sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
  let unread = false;
  deals.forEach(d => {
    const h = A.splitName(ctx.nameOfDeal(d)).house || houseOf((d.core || {}).unit);
    // a house deal whose House can't be read: its stored paths would be left behind by its house's ops
    if (!h) { row.questions.push('Which house? (' + ctx.nameOfDeal(d) + ')'); unread = true; return; }
    if (!houses.some(x => houseOf(x.name) === h)) row.questions.push('No House ' + h + ' folder');
  });
  if (unread) { row.block = true; return; }
  houses.forEach(hn => {
    const h = houseOf(hn.name), base = P.join(folder, hn.name);
    if (hn.more || hn.error) { row.questions.push("Couldn't read " + base); return; }
    const mine = deals.filter(d => (A.splitName(ctx.nameOfDeal(d)).house || houseOf((d.core || {}).unit)) === h);
    buildOps(row, ctx, hn, base, mine, d => relIn(d, base));
  });
}

/* decision 7 */
function projectAddress(row, ctx, dev) {
  if (!dev.asana_project_gid) return;
  if (readsAsAddress(dev.notesFirstLine)) return;
  const places = (ctx.input.places || []).filter(p => p && p.dev_project_id === dev.id && p.address);
  const one = places.length && places.every(p => A.sameStreet(p.address, places[0].address));
  if (!one) { row.questions.push("The project's description doesn't start with its address, and its places don't share one"); return; }
  row.parts.asana = [{ op: 'asana-project-address', projectGid: String(dev.asana_project_gid), address: places[0].address }];
}

function planDevs(ctx) {
  const rows = [], folders = new Set();
  const ov = id => ctx.overrides[id] || {};
  (ctx.input.devs || []).forEach(dev => {
    if (!dev) return;
    const id = 'D:' + dev.id, folder = P.norm(dev.drive_folder), o = ov(id);
    if (folder) folders.add(P.lc(folder));
    const row = devRow(id, { market: dev.market || null, workspaceName: dev.label || null, folderNow: folder || null, folderWant: folder || null });
    if (Object.keys(o).length) row.inside.push("Matt's correction used");
    projectAddress(row, ctx, dev);
    let kind = kindOf(ctx, dev);
    if (o.type === 'build') kind = kind === 'newdev' ? 'single' : kind;
    else if (o.type === 'newdev') kind = 'newdev';
    row.type = kind === 'newdev' ? 'newdev' : 'build';
    if (o.type !== 'leave' && folder) {
      const node = folderNode(row, ctx, folder);
      if (node) {
        if (kind === 'newdev') row.parts.inside = newdevOps(row, node, folder, ctx);
        else fillBuild(row, ctx, dev, folder, node, kind);
      }
    }
    rows.push(row);
  });

  Object.keys((ctx.snapshot && ctx.snapshot.roots) || {}).filter(k => /\/New Development$/.test(k)).forEach(k => {
    const root = ctx.snapshot.roots[k];
    if (T.closed(root)) return;
    (root.dirs || []).slice().sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0).forEach(d => {
      if (d.file || d.paperwork) return;
      const folder = k + '/' + d.name;
      if (folders.has(P.lc(folder))) return;
      if (EXCLUDE_DEV.some(x => x.toLowerCase() === d.name.trim().toLowerCase())) return;
      const id = 'D:' + folder, o = ov(id);
      const row = devRow(id, { market: /New Jersey/.test(k) ? 'NJ' : /Florida/.test(k) ? 'FL' : /New York/.test(k) ? 'NYC' : null,
        workspaceName: d.name, folderNow: folder, folderWant: folder });
      if (Object.keys(o).length) row.inside.push("Matt's correction used");
      const template = d.name.trim().toLowerCase() === SFH_TEMPLATE;
      const type = template ? 'build' : o.type;
      if (!type) { row.questions.push('Not a development in the workspace: multi-unit (template), single house, or leave?'); rows.push(row); return; }
      row.type = type === 'newdev' ? 'newdev' : type === 'build' ? 'build' : null;
      if (type === 'newdev' || type === 'build') {
        const node = folderNode(row, ctx, folder);
        if (node) {
          if (type === 'newdev') row.parts.inside = newdevOps(row, node, folder, ctx);
          else fillBuild(row, ctx, null, folder, node, 'single');
        }
      }
      rows.push(row);
    });
  });
  return { rows, folders };
}

module.exports = { planDevs, EXCLUDE_DEV, DEV_TARGETS, buildRule, devTarget, devOfDeal, kindOf };
