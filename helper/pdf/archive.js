/* ============================================================
   ARCHIVE MOVE: only the current version stays at a piece folder's top (spec S18; D124, Matt 2026-11-02, kept 2026-12-31).

     plan({ jobAbs, dir, keep, spec, outputs, allowed, before?, tool?, home?, seen?, shared? })   reads only
       → { move: [name], left: [{ name, why }] }
     archiveOld({ the same })
       → { moved: [{ from, to }], left: [{ name, why }] }   (paths relative to the job folder, '/')

   Every file at the folder's top older than keep (the file just made) moves into <dir>\Archive\: this piece's older
   versions, a sheet made by hand, its Illustrator file. before: the time to judge by when nothing was made
   (scripts/archive-check.js).

   What stays:
     - system files, folders, and anything newer than keep
     - a file saved after the press (pressed: when Make or Update was pressed, by this computer's clock), 'new'; it goes at the next make. The
       workspace's own file, by its name ("Showsheet - … - 2026-10-29.pdf"), goes whenever it was made: an earlier try's, or the last press's (with seen, below, only when it was shown)
     - the other piece that shares the folder (Just Listed / Just Sold, the seller package / the map): it is that piece's
       current file
     - anything named like paperwork or something private ("passport.jpg", "W9.pdf": held in file-marks.js), never moved and never named. An address can hold such a word ("510 Deal Lake
       Drive"), so this piece's own file moves when its record (documents.outputs, via 'helper') has that name, size and
       date and allowed(name) says the address may carry it (piece.js)
     - in a folder another open listing of this home shares (shared: its sale and its rental), everything but this listing's own
       earlier pieces, as its record has them: a rental's showsheet never archives the sale's
   A file a person added and marked as current (documents.outputs, via 'added') is known by its Drive id and goes whatever its
   date, ending or address, unless it has since been given a paperwork or private name: then it stays ('private', never named).
   left: a file that should have gone and didn't, always said. 'stuck' (open on a computer, no permission, no usable Archive)
   is tried again the next time; 'changed' (this piece's own file on such an address, not as the record has it) is a
   person's to move. One file that can't be moved never stops the others.
   seen: [{ id }], the files the person was shown before they pressed (piece_requests.seen, 0097): only those move, known by Drive id, or by
   name while a file has none. Any other that would have gone stays ('new'). Left out for the owner.
   Nothing is overwritten or deleted; a name already in Archive\ gets ' (2)'.
   ============================================================ */
'use strict';

const fs = require('fs'), path = require('path');
const { insideJobPiece } = require('./guard.js');
const { driveLink } = require('../drive-link.js');
const { held } = require('../../assets/js/file-marks.js');

const SAME_MS = 2000;   // Drive for Desktop keeps a file's date to within a few milliseconds

function idOf(abs) { const m = /\/file\/d\/([^/]+)/.exec(driveLink(abs, false) || ''); return m ? m[1] : null; }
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
  const before = o.before == null ? fs.statSync(o.keep).mtimeMs : o.before;
  const added = new Set();
  (o.outputs || []).forEach(x => { if (x && x.via === 'added') (x.files || []).forEach(f => { if (f && f.id) added.add(f.id); }); });
  const move = [], left = [];
  // the piece's own name is no private word: "Seller Package" reads as somebody's papers anywhere else. A word stays in its place, so "Seller Package
  // letter" is still a letter; no other piece's name is touched ("For Sale Sign in sheet" is a sign-in sheet)
  const own = held(o.spec.prefix, null, o.tool) === 'private' ? new RegExp('\\b' + o.spec.prefix + '\\b', 'i') : null;
  const isPrivate = name => held(own ? name.replace(own, 'Package') : name, o.home, o.tool) === 'private';
  // named as savePdf names them (pdf/name.js), with its " (2)" for the same day's second
  const madeHere = low => low.indexOf(prefix) === 0 && path.extname(low) === ext && / - \d{4}-\d{2}-\d{2}( \(\d+\))?$/.test(low.slice(0, -ext.length));
  const since = name => { if (!o.pressed) return false; try { return fs.statSync(path.join(o.dir, name)).mtimeMs > o.pressed; } catch (e) { return false; } };   // saved after the press
  fs.readdirSync(o.dir, { withFileTypes: true }).forEach(d => {
    const name = d.name, low = name.toLowerCase();
    if (!d.isFile() || isJunk(name) || same(name, path.basename(o.keep))) return;
    if (added.size && added.has((o.idOf || idOf)(path.join(o.dir, name)))) {
      if (isPrivate(name)) left.push({ name: null, why: 'private' }); else if (since(name)) left.push({ name, why: 'new' }); else move.push(name);
      return;
    }
    const mineHere = ours.filter(x => same(lastPart(x.path), name));
    if (o.shared && !mineHere.length) return;
    if (same(name, 'Archive') || others.some(x => low.indexOf(x) === 0)) return;
    // named like paperwork, or like something private ("passport.jpg"): only this piece's own, by its record, on an address that may carry the word
    const paper = hasPaperworkWord(name, o.home) || isPrivate(name);
    const mine = !paper ? [] : low.indexOf(prefix) === 0 && path.extname(low) === ext && o.allowed && o.allowed(name) ? ours.filter(x => same(lastPart(x.path), name)) : [];
    if (paper && !mine.length) return;
    let st;
    try { st = fs.statSync(path.join(o.dir, name)); } catch (e) { if (e.code !== 'ENOENT') left.push({ name, why: 'stuck' }); return; }   // ENOENT: gone since the folder was read
    const asMade = l => l.some(x => st.size === x.size && Math.abs(st.mtimeMs - ms(x.modified)) <= SAME_MS);
    if (o.shared && !asMade(mineHere)) return;   // the other listing's may have taken this name since
    if (paper) {
      if (asMade(mine)) move.push(name);
      else left.push({ name, why: 'changed' });
    } else if (st.mtimeMs < before) { if (since(name) && !madeHere(low)) left.push({ name, why: 'new' }); else move.push(name); }
  });
  if (!o.seen) return { move, left };
  // by Drive's id alone: everything they were shown had one, so a file with none yet was saved since, whatever its name
  // the workspace's own name is no exception: anyone can save a file under it, so one nobody was shown stays
  const ids = new Set(o.seen.map(f => f.id)), shown = name => { const id = (o.idOf || idOf)(path.join(o.dir, name)); return !!id && ids.has(id); };
  return { move: move.filter(shown), left: left.concat(move.filter(n => !shown(n)).map(name => ({ name, why: 'new' }))) };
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
