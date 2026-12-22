/* ============================================================
   BACKFILL PLAN TREE: the planner's view of the drive snapshot (helper/backfill/plan.js).

   Finished one-off work. Before it is ever run again, teach it drive-rules.js LISTING_FOLDER ("2026 listing", D166).

   Pure. Paths are relative to G:\Shared drives, "/"-separated, compared ignoring case (G: ignores case).

     P            path helpers: norm, lc, join, parent, last, under, rebase, drive, SSDG
     look(snap, path) -> { state: 'ok' | 'absent' | 'unknown' | 'outside', node?, real?, opened? }
                  the snapshot node at a path, matched ignoring case (an exact name first).
                  'unknown': the path runs through a folder the snapshot didn't open (paperwork,
                  more, error) or a missing root; 'outside': under none of the snapshot's roots.
                  opened is false for a node that exists but wasn't opened (more, error, paperwork).
     vtree(node, ...extra) -> a virtual copy of a node's tree (several nodes: their children
                  together, for a place merge) that walkInside changes as its ops would
     walkInside({ root, orig, base, building, topRule }) -> { ops, moves, stays, unknown, marketing }
                  rule 4: the inside ops of a place (or a build's) folder, top-down; a child of a
                  renamed parent is written under its new path and gets no op of its own unless
                  its own name changes. Marketing\<X> moves up (deep: true), a target that
                  exists is a merge, Marketing is never moved, and each Marketing folder that
                  lost a child gets one rmdir-if-empty after every inside op. Paperwork and
                  loose files are never named. moves: [{ from, to }] each changed folder's
                  original and final path relative to the place folder (for db-paths).
                  topRule(name) -> { rename: X } | { into: X } | null: a build's own top rules.
     dealMap(o) -> { map, questions }   rule 5's db-paths map for one deal
     storedStrings(deal, input) -> [string]  every job-relative path stored for one deal
     pitchStrings(pitch, input) -> [string]  every path stored for one pitch's pieces (by pitch_id)
     deepStrings(v, out) -> out            the path-like strings anywhere in a stored value
   ============================================================ */
'use strict';

const RULES = require('../../assets/js/drive-rules.js');

const SSDG = 'South Street Development Docs';
const norm = p => String(p == null ? '' : p).replace(/\\/g, '/').replace(/\/+/g, '/').replace(/^\/|\/$/g, '');
const lc = p => norm(p).toLowerCase();
const join = (...xs) => xs.map(norm).filter(Boolean).join('/');
const parent = p => { const n = norm(p), i = n.lastIndexOf('/'); return i === -1 ? '' : n.slice(0, i); };
const last = p => { const n = norm(p); return n.slice(n.lastIndexOf('/') + 1); };
const under = (p, base) => lc(p) === lc(base) || lc(p).startsWith(lc(base) + '/');
const below = (p, base) => lc(p).startsWith(lc(base) + '/');
const rebase = (p, from, to) => norm(to) + norm(p).slice(norm(from).length);
const drive = p => norm(p).split('/')[0];
const P = { norm, lc, join, parent, last, under, below, rebase, drive, SSDG };

const byName = (a, b) => { const x = a.name.toLowerCase(), y = b.name.toLowerCase(); return x < y ? -1 : x > y ? 1 : 0; };
const findKid = (node, seg) => {
  const dirs = (node && (node.dirs || node.kids)) || [];
  return dirs.find(d => !d.file && d.name === seg) || dirs.find(d => !d.file && d.name.toLowerCase() === String(seg).toLowerCase()) || null;
};
const closed = n => !!(n.paperwork || n.more || n.error || n.missing);

function look(snap, p) {
  p = norm(p);
  const roots = Object.keys((snap && snap.roots) || {});
  const root = roots.find(k => under(p, k));
  if (!root) return { state: 'outside' };
  let node = snap.roots[root], real = root;
  if (node.missing || node.error) return { state: 'unknown', real };
  const segs = p.slice(root.length).split('/').filter(Boolean);
  for (const seg of segs) {
    if (closed(node)) return { state: 'unknown', real };
    const kid = findKid(node, seg);
    if (!kid) return { state: 'absent', real };
    node = kid; real += '/' + kid.name;
  }
  return { state: 'ok', node, real, opened: !closed(node) };
}

/* ---------------- the virtual tree ---------------- */

function vcopy(n) {
  return { name: n.name, file: !!n.file, paperwork: !!n.paperwork, unknown: !!(n.more || n.error), kids: (n.dirs || []).map(vcopy) };
}
function vtree(...nodes) {
  const root = { name: '', kids: [] };
  nodes.filter(Boolean).forEach(n => (n.dirs || []).forEach(d => root.kids.push(vcopy(d))));
  return root;
}
function vfind(root, rel) {
  let n = root;
  for (const seg of norm(rel).split('/').filter(Boolean)) { n = findKid(n, seg); if (!n) return null; }
  return n;
}
function vdetach(root, rel) {
  const par = vfind(root, parent(rel)), n = vfind(root, rel);
  if (par && n) par.kids.splice(par.kids.indexOf(n), 1);
  return n;
}
function vmkdir(root, rel) {
  const par = vfind(root, parent(rel));
  if (par && !vfind(root, rel)) par.kids.push({ name: last(rel), kids: [] });
}

/* ---------------- rule 4 ---------------- */

const KNOWN = ['marketing', 'docs', 'photos', 'floorplan', 'video', 'showsheet', 'brochure', 'open house', 'postcard', 'signage',
  'pitch', 'copy', 'archive', 'architecturals & site plan', 'finishes', 'final renders', '3d file assets and archive - for matt and ilin'];
const splitDeal = rel => { const parts = norm(rel).split('/').filter(Boolean); const deal = parts.length && RULES.DEAL_FOLDER.test(parts[0]) ? [parts.shift()] : []; return { deal, parts }; };
const isMarketing = name => String(name).trim().toLowerCase() === 'marketing';
const marketingChild = rel => { const s = splitDeal(rel); return s.parts.length === 2 && isMarketing(s.parts[0]); };
const stdTop = rel => (RULES.standardName(rel) || norm(rel)).split('/').pop().toLowerCase();

/* could a folder the snapshot didn't open hide a folder whose own name changes? */
function couldHide(rel) {
  const s = splitDeal(rel), ps = s.parts;
  if (!ps.length) return true;
  if (ps.length === 1) return isMarketing(ps[0]) || ['photos', 'floorplan'].indexOf(stdTop(ps[0])) !== -1;
  if (ps.length === 2 && isMarketing(ps[0])) return ['photos', 'floorplan'].indexOf(stdTop(s.deal.concat(ps).join('/'))) !== -1;
  return false;
}

/* a folder at a place's (or its year folder's) top, or directly in its Marketing, whose name the table doesn't know */
function staysHere(rel, name, building) {
  const s = splitDeal(rel);
  if (!s.parts.length) return false;
  if (!(s.parts.length === 1 || marketingChild(rel))) return false;
  if (RULES.standardName(rel) != null) return false;
  const l = name.trim().toLowerCase();
  if (KNOWN.indexOf(l) !== -1 || RULES.DEAL_FOLDER.test(name) || RULES.photoSet(name)) return false;
  if (building && s.parts.length === 1 && /\d/.test(name)) return false;   // a unit of the building
  return true;
}

function walkInside(o) {
  const root = o.root, base = norm(o.base);
  const out = { ops: [], moves: [], stays: [], unknown: [], marketing: [] };
  const abs = rel => join(base, rel);
  const sortKids = kids => kids.slice().sort(byName).sort((a, b) => (isMarketing(a.name) ? 1 : 0) - (isMarketing(b.name) ? 1 : 0));

  function apply(kind, from, to) {
    if (kind === 'merge') {
      const src = vfind(root, from), dst = vfind(root, to);
      if (src && dst) {
        src.kids.slice().forEach(k => { if (!findKid(dst, k.name)) { src.kids.splice(src.kids.indexOf(k), 1); dst.kids.push(k); } });
        if (!src.kids.length) vdetach(root, from);
      }
    } else {
      const n = vdetach(root, from), par = vfind(root, parent(to));
      if (n && par) { n.name = last(to); par.kids.push(n); }
    }
  }
  function emit(from, to, opts) {
    const there = vfind(root, to), self = vfind(root, from);
    const kind = there && there !== self ? 'merge' : parent(from) === parent(to) ? 'rename' : 'move';
    const op = { op: kind, from: abs(from), to: abs(to) };
    if (kind === 'move' && opts && opts.deep) op.deep = true;
    out.ops.push(op);
    apply(kind, from, to);
    if (opts && opts.marketing && out.marketing.indexOf(parent(from)) === -1) out.marketing.push(parent(from));
    return kind;
  }

  function visit(node, origRel, curRel) {
    for (const k of sortKids(node.dirs || node.kids || [])) {
      if (k.file || k.paperwork) continue;
      const oRel = join(origRel, k.name), cRel = join(curRel, k.name);
      const unknown = !!(k.more || k.error || k.unknown);
      if (origRel === '' && o.topRule) {
        const r = o.topRule(k.name);
        if (r && r.rename && r.rename !== k.name) { emit(cRel, r.rename, {}); out.moves.push({ from: oRel, to: r.rename }); continue; }
        if (r && r.into) {
          if (!vfind(root, r.into)) { out.ops.push({ op: 'mkdir', path: abs(r.into) }); vmkdir(root, r.into); }
          const to = join(r.into, k.name);
          if (vfind(root, to)) { out.stays.push(k.name + ' (' + r.into + ' already holds one)'); continue; }
          emit(cRel, to, { deep: true }); out.moves.push({ from: oRel, to });
          continue;
        }
        if (r) continue;
      }
      if (RULES.ownChange(oRel)) {
        const want = RULES.standardName(oRel), mk = marketingChild(oRel);
        emit(cRel, want, { deep: mk, marketing: mk });
        out.moves.push({ from: oRel, to: want });
        if (unknown) { if (couldHide(oRel)) out.unknown.push(oRel); continue; }
        visit(k, oRel, want);
      } else {
        if (staysHere(oRel, k.name, o.building)) out.stays.push(oRel);
        if (unknown) { if (couldHide(oRel)) out.unknown.push(oRel); continue; }
        visit(k, oRel, cRel);
      }
    }
  }
  visit(o.orig, '', '');
  out.marketing.forEach(m => out.ops.push({ op: 'rmdir-if-empty', path: abs(m) }));
  return out;
}

/* ---------------- rule 5: stored paths ---------------- */

const URLISH = /^[a-z][a-z0-9+.-]*:/i;
function deepStrings(v, out) {
  if (typeof v === 'string') { if (v.indexOf('/') !== -1 && !URLISH.test(v) && v[0] !== '/' && v.length < 500) out.push(v); }
  else if (Array.isArray(v)) v.forEach(x => deepStrings(x, out));
  else if (v && typeof v === 'object') Object.keys(v).forEach(k => deepStrings(v[k], out));
  return out;
}

function storedStrings(deal, input) {
  const out = [];
  deepStrings(deal.photo_hero, out);
  deepStrings(deal.photo_order, out);
  (input.docs || []).filter(d => d && d.property_id === deal.id).forEach(d => ['output', 'outputs', 'built_from', 'state'].forEach(f => deepStrings(d[f], out)));
  (input.requests || []).filter(r => r && r.property_id === deal.id).forEach(r => deepStrings(r.result, out));
  (input.floorplans || []).filter(f => f && f.property_id === deal.id).forEach(f => deepStrings(f.geometry_path, out));
  return Array.from(new Set(out)).sort();
}

/* every path stored for one pitch's pieces (documents and piece_requests keyed by pitch_id), relative to its folder */
function pitchStrings(pitch, input) {
  const out = [];
  (input.docs || []).filter(d => d && d.pitch_id && d.pitch_id === pitch.id).forEach(d => ['output', 'outputs', 'built_from', 'state'].forEach(f => deepStrings(d[f], out)));
  (input.requests || []).filter(r => r && r.pitch_id && r.pitch_id === pitch.id).forEach(r => deepStrings(r.result, out));
  return Array.from(new Set(out)).sort();
}

/* o = { deal, input, dealRel, moves, origRoot (snapshot node of the job's place folder, or a vtree), vroot } */
function dealMap(o) {
  const dealRel = norm(o.dealRel), questions = [];
  const strip = p => dealRel ? norm(p).slice(dealRel.length + 1) : norm(p);
  const entries = [];
  const add = (from, to) => { if (from !== to && !entries.some(e => e[0].toLowerCase() === from.toLowerCase())) entries.push([from, to]); };
  (o.moves || []).forEach(m => {
    if (dealRel ? !below(m.from, dealRel) : RULES.DEAL_FOLDER.test(norm(m.from).split('/')[0])) return;
    add(strip(m.from) + '/', strip(m.to) + '/');
  });
  storedStrings(o.deal, o.input).forEach(s => {
    const dir = parent(s);
    if (!dir) return;
    const st = RULES.standardName(dir);
    if (st == null) return;
    if (entries.some(e => s.toLowerCase().startsWith(e[0].toLowerCase()))) return;
    const old = vfind(o.origRoot, join(dealRel, dir)), now = vfind(o.vroot, join(dealRel, st));
    if (!old && !now) { questions.push('Stored path points nowhere: ' + s); return; }
    add(dir + '/', st + '/');
  });
  const map = entries.slice().sort((a, b) => (b[0].length - a[0].length) || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  return { map, questions };
}

module.exports = { P, look, vtree, vfind, vmkdir, walkInside, dealMap, storedStrings, pitchStrings, deepStrings, couldHide, splitDeal, closed };
