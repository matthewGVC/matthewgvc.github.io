/* ============================================================
   ARCHIVE MOVE: when a piece is remade, its own older version goes into that
   folder's Archive\ and nothing else is touched (spec S18; Matt, 2026-12-31).

     plan({ jobAbs, dir, keep, spec, outputs, allowed })          reads only
       → { move: [name], left: [{ name, why }] }
     archiveOld({ the same })
       → { moved: [{ from, to }], left: [{ name, why }] }   (paths relative to the job folder, '/')

   A file at the folder's top moves only when it is certain what it is: it carries this piece's own
   prefix and file type, and the piece's record (documents.outputs, via 'helper') holds a file of that
   name, that size and that date. The folder it was recorded in doesn't count: folders get renamed.
   Every recorded version still at the top goes, so one that was open last time goes the next time.

   Everything else stays where it is and is named, with why:
     stuck    ours, and it couldn't be read or moved (open on a computer, no permission, no usable Archive)
     changed  our name, but the size or the date isn't what we recorded
     unknown  not in our record: made by hand, a designer's file, another home's sheet
     elsewhere  ours, still in the job's other folder for this piece (an old Marketing\ one)
   allowed(name): may a file of ours carry this name? An address can hold a paperwork word ("510 Deal Lake
   Drive"), so piece.js says; without it any paperwork word keeps a file where it is.
   Not named: system files, anything named like paperwork (never moved either), and the other piece that
   shares the folder (Just Listed / Just Sold, the seller package / the map).
   Nothing is overwritten or deleted; a name already in Archive\ gets ' (2)'. One file that can't be
   moved never stops the others.
   ============================================================ */
'use strict';

const fs = require('fs'), path = require('path');
const { insideJobPiece } = require('./guard.js');

const SAME_MS = 2000;   // Drive for Desktop keeps a file's date to within a few milliseconds

function relOf(jobAbs, abs) { return path.relative(jobAbs, abs).split(path.sep).join('/'); }
function same(a, b) { return String(a || '').toLowerCase() === String(b || '').toLowerCase(); }
function ms(v) { return typeof v === 'number' ? v : Date.parse(v); }
function lastPart(p) { return String(p || '').split(/[\\/]+/).filter(Boolean).pop() || ''; }

function freeName(folder, name) {
  const ext = path.extname(name), stem = name.slice(0, name.length - ext.length);
  for (let n = 1; ; n++) {
    const candidate = n === 1 ? name : stem + ' (' + n + ')' + ext;
    if (!fs.existsSync(path.join(folder, candidate))) return candidate;
  }
}

/* the file-name starts ("Just Listed Postcard - ") of the other pieces that share spec's folder */
function siblingPrefixes(spec) {
  const { PIECES } = require('../pieces.js');
  return Object.keys(PIECES).map(k => PIECES[k])
    .filter(p => p.prefix !== spec.prefix && p.folder.source === spec.folder.source && p.folder.flags === spec.folder.flags)
    .map(p => (p.prefix + ' - ').toLowerCase());
}

function plan(o) {
  const { isJunk, hasPaperworkWord } = require('../../assets/js/drive-rules.js');
  const others = siblingPrefixes(o.spec), prefix = (o.spec.prefix + ' - ').toLowerCase(), ext = '.' + o.spec.ext;
  const ours = (o.outputs || []).filter(x => x && x.via === 'helper' && x.path);
  const move = [], left = [];
  fs.readdirSync(o.dir, { withFileTypes: true }).forEach(d => {
    const name = d.name, low = name.toLowerCase();
    if (!d.isFile() || isJunk(name) || same(name, 'Archive') || same(name, path.basename(o.keep)) || others.some(x => low.indexOf(x) === 0)) return;
    const named = low.indexOf(prefix) === 0 && path.extname(low) === ext ? ours.filter(x => same(lastPart(x.path), name)) : [];
    if (hasPaperworkWord(name) && !(named.length && o.allowed && o.allowed(name))) return;
    if (!named.length) { left.push({ name, why: 'unknown' }); return; }
    let st;
    try { st = fs.statSync(path.join(o.dir, name)); } catch (e) { if (e.code !== 'ENOENT') left.push({ name, why: 'stuck' }); return; }   // ENOENT: gone since the folder was read
    if (named.some(x => st.size === x.size && Math.abs(st.mtimeMs - ms(x.modified)) <= SAME_MS)) move.push(name);
    else left.push({ name, why: 'changed' });
  });
  ours.forEach(x => {
    const segs = String(x.path).split(/[\\/]+/).filter(Boolean), name = lastPart(x.path);
    if (segs.some(s => /^[.\s]+$/.test(s) || /[:"<>|*?\x00-\x1f]/.test(s)) || segs.some(s => /^archive$/i.test(s))) return;
    const abs = path.resolve(o.jobAbs, ...segs);
    if (same(path.dirname(abs), o.dir) || (hasPaperworkWord(name) && !(o.allowed && o.allowed(name)))) return;
    try {
      const st = fs.statSync(abs);
      if (st.isFile() && st.size === x.size && Math.abs(st.mtimeMs - ms(x.modified)) <= SAME_MS && !same(fs.realpathSync(path.dirname(abs)), fs.realpathSync(o.dir))) left.push({ name, why: 'elsewhere' });
    } catch (e) { /* not there any more: nothing to say */ }
  });
  return { move, left };
}

function archiveOld(o) {
  const p = plan(o), moved = [], left = p.left.slice();
  if (!p.move.length) return { moved, left };
  const archive = path.join(o.dir, 'Archive');
  // an Archive junction or link must not carry a file outside the piece's folder
  let ready = false;
  try {
    fs.mkdirSync(archive, { recursive: true });
    ready = fs.realpathSync(archive).toLowerCase().indexOf(fs.realpathSync(o.dir).toLowerCase() + path.sep) === 0;
  } catch (e) { ready = false; }
  p.move.forEach(name => {
    const from = path.join(o.dir, name);
    try {
      if (!ready) throw new Error('no Archive');
      const to = path.join(archive, freeName(archive, name));
      if (!insideJobPiece(from, o.jobAbs, o.dir) || !insideJobPiece(to, o.jobAbs, o.dir)) throw new Error('outside');
      fs.renameSync(from, to);
      moved.push({ from: relOf(o.jobAbs, from), to: relOf(o.jobAbs, to) });
    } catch (e) { left.push({ name, why: 'stuck' }); }
  });
  return { moved, left };
}

module.exports = { plan, archiveOld };
