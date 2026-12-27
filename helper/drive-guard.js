/* ============================================================
   WHERE THE HELPER MAY WRITE ON DRIVE, in one place (piece.js and drive-follow.js): only the three market drives, and
   nothing under South Street Development Docs, at any depth. That drive is only ever read. Names are compared as Windows
   reads them: case, the slash used, doubled slashes and trailing dots or spaces make no difference.

     placeTrouble(folder, { pitch? })      → null | 'ssdg' | 'off'   a path relative to Shared drives; `pitch` lets the
                                            pitches folder (markets.js PITCHES, on the marketing drive) through too
     realTrouble(root, abs, { pitch? })    → the same of where an existing folder really lands (a junction on the way)
   ============================================================ */
'use strict';

const fs = require('fs'), path = require('path');
const W = require('../assets/js/place-folder.js');
const MK = require('../assets/js/markets.js');

const MARKET_DRIVE = { NYC: W.NYC_ROOT.split('/')[0], NJ: W.NJ_RESALE.split('/')[0], FL: W.FL_RESALE.split('/')[0] };

const split = p => String(p == null ? '' : p).split(/[\\/]+/).filter(Boolean);
const plain = s => s.replace(/[.\s]+$/, '').trim().toLowerCase();
const SSDG = plain('South Street Development Docs');
const DRIVES = Object.keys(MARKET_DRIVE).map(k => plain(MARKET_DRIVE[k]));
const PITCHES = split(MK.PITCHES).map(plain);

function placeTrouble(folder, o) {
  const raw = split(folder), segs = raw.map(plain);
  if (segs.indexOf(SSDG) !== -1) return 'ssdg';
  if (raw.some(s => /^[.\s]+$/.test(s))) return 'off';   // "." and ".." would make the first name a lie
  if (DRIVES.indexOf(segs[0]) !== -1) return null;
  if (o && o.pitch && segs.length > PITCHES.length && PITCHES.every((s, i) => segs[i] === s)) return null;
  return 'off';
}

const realTrouble = (root, abs, o) => placeTrouble(path.relative(fs.realpathSync(root), fs.realpathSync(abs)), o);

module.exports = { placeTrouble, realTrouble, MARKET_DRIVE };
