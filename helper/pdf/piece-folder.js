/* ============================================================
   PIECE FOLDER — where a job's showsheet goes (spec S17).

     pieceDir(jobAbs, spec) → { dir, made }     (Slice 5, any piece in pieces.js)

   A folder named Showsheet, Showsheets or Show Sheet (any case) at the job
   folder's top first, then inside the old Marketing\. None → the helper
   makes <job>\Showsheet\ at the top (made: true): the flat standard
   (drive-rules.js layout). Nothing is renamed or moved.
   Other pieces the same way with their own folder names; a pitch's folder
   is treated like a job's (its seller pitch and map go in Pitch\).
   ============================================================ */
'use strict';

const fs = require('fs'), path = require('path');


function childDir(parent, rx) {
  let list;
  try { list = fs.readdirSync(parent, { withFileTypes: true }); } catch (e) { return null; }
  // a junction or link counts too, so the caller's real-path check sees it rather than mkdir going through it
  const isDir = d => d.isDirectory() || (d.isSymbolicLink() && (() => { try { return fs.statSync(path.join(parent, d.name)).isDirectory(); } catch (e) { return false; } })());
  const hit = list.filter(d => isDir(d) && rx.test(d.name.trim())).map(d => d.name).sort()[0];
  return hit ? path.join(parent, hit) : null;
}

/* the piece's folder when there is one, never made: helper/file-marks.js, and pieceDir below */
function findPieceDir(jobAbs, spec) {
  const marketing = childDir(jobAbs, /^marketing$/i);
  // a Marketing junction or link must not carry a new folder outside the job
  const real = p => fs.realpathSync(p).toLowerCase();
  if (marketing && real(marketing).indexOf(real(jobAbs) + path.sep) !== 0) {
    throw Object.assign(new Error('The job\'s ' + spec.words + ' folder points outside the job folder. It has to be put right in Drive first.'), { status: 403, plain: true });
  }
  return childDir(jobAbs, spec.folder) || (marketing && childDir(marketing, spec.folder)) || null;
}

function pieceDir(jobAbs, spec) {
  const found = findPieceDir(jobAbs, spec);
  if (found) return { dir: found, made: false };
  const dir = path.join(jobAbs, spec.make);
  fs.mkdirSync(dir, { recursive: true });
  return { dir, made: true };
}

module.exports = { pieceDir, findPieceDir };
