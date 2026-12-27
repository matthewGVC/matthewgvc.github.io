/* ============================================================
   FRESH FOLDER — which folder is a home's, and the clean year folder made inside it when the home comes
   back ("5A/2026 listing"; R7, D166). Both doors use it: a fresh folder for a listing already here, and
   Start a listing at a home that was listed before (folder-make.js is its only caller).

     homeOf(row)                → { address, unit, town } of a listing or a pitch (GVC_PROPS.unitOf; its label when
                                  the record has no address)
     folderHome(market, path)   → the same of a Drive folder, less a last year folder: New York building/unit; a New
                                  Jersey sale town/name; a New Jersey rental or Florida name; else null
     sameHome(a, b)             → the same street, unit and town (a town missing on one side passes), apostrophes aside, however
                                  the unit was written (GVC_FOLDER_REQUEST.readings): "435 E57 12B" is 435 E57's 12B
     linked(row)                → a folder, and a state that is neither 'unlinked' nor 'broken'
     norm(path)                 → a path to compare: forward slashes, lower case, no last slash
     under(path, base)          → is path the base or inside it
     oneHome(c, base)           → throws unless base is on the disk and is one home's folder: nobody else's listing or
                                  pitch is linked at or under it, and a New York address with no unit is not a building
                                  of apartments. c = { root, market, home, rows }
     yearFolder(c, base)        → makes (or adopts, when it holds only starter folders and nothing is linked to it) the
                                  next free "2026 listing", "2026 listing 2" … in base, and gives its path.
                                  c adds { kind, year, onlyStarters(abs), checkParents(abs) }

   It makes one folder and never renames, moves or deletes anything.
   ============================================================ */
'use strict';

const fs = require('fs'), path = require('path');
const ADDR = require('../assets/js/address-aliases.js');
const PROPS = require('../assets/js/property-library.js');
const GP = require('../assets/js/places.js');
const MK = require('../assets/js/markets.js');
const NAME = require('../assets/js/naming.js');
const RULES = require('../assets/js/drive-rules.js');
const FR = require('../assets/js/folder-request.js');

const lc = s => String(s == null ? '' : s).toLowerCase();
const fail = msg => Object.assign(new Error(msg), { status: 409 });
const slashes = p => String(p || '').replace(/[\\/]+/g, '/').replace(/^\/|\/$/g, '');
const norm = p => lc(slashes(p));
const under = (p, base) => norm(p) === norm(base) || norm(p).indexOf(norm(base) + '/') === 0;
const linked = r => !!r.drive_folder && r.folder_state !== 'unlinked' && r.folder_state !== 'broken';
const plain = s => String(s == null ? '' : s).replace(/['‘’ʼ`]/g, '');

const GONE = 'The folder for this address could not be found on the drive. Ask Matt.';
// what a building of apartments holds: 5A, 12, PHB, 3rd Floor
const UNIT = /^((APT|UNIT)\.? ?)?(\d{1,3}[A-Z]{0,2}|[A-Z]\d{0,2}|PH-?\d{0,2}[A-Z]?|PENTHOUSE|TH\d*|GARDEN|\d{1,2}(ST|ND|RD|TH)? ?(FL|FLOOR))$/i;

function homeOf(row) {
  const core = row.core || row, u = PROPS.unitOf(core);
  if (u.address) return { address: u.address, unit: u.unit, town: core.city || '' };
  const s = ADDR.splitName(NAME.baseName(row.label || ''));
  return { address: s.street, unit: s.unit, town: core.city || s.town };
}

function sameHome(a, b) {
  const one = (x, y) => ADDR.sameStreet(plain(x.address), plain(y.address)) && ADDR.unitKey(x.unit) === ADDR.unitKey(y.unit) && GP.sameTown(x.town, y.town);
  return !!a && !!b && FR.readings(a).some(x => FR.readings(b).some(y => one(x, y)));
}

function folderHome(market, folder) {
  const roots = MK.folders(market), p = slashes(RULES.freshBase(slashes(folder)));
  const inside = root => (root && under(p, root) && norm(p) !== norm(root) ? p.slice(root.length + 1).split('/') : null);
  if (!roots) return null;
  const named = (name, town) => { const s = ADDR.splitName(name); return { address: s.street, unit: s.unit, town: town || s.town }; };
  const sale = inside(roots.resale);
  if (MK.buildings(market)) return sale && sale.length <= 2 ? { address: sale[0], unit: sale[1] || '', town: '' } : null;
  if (MK.get(market).needsTownFolder) {
    if (sale) return sale.length === 2 ? named(sale[1], sale[0]) : null;
    const rental = inside(roots.rental);
    return rental && rental.length === 1 ? named(rental[0]) : null;
  }
  return sale && sale.length === 1 ? named(sale[0]) : null;
}

const absOf = (c, p) => path.resolve(c.root, ...slashes(p).split('/'));
function dirs(abs) { return fs.readdirSync(abs, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => e.name); }

function oneHome(c, base) {
  let names;
  try { names = dirs(absOf(c, base)); } catch (e) { throw fail(GONE); }
  const other = c.rows.some(r => linked(r) && under(r.drive_folder, base) && !sameHome(homeOf(r), c.home));
  if (other || (MK.buildings(c.market) && !ADDR.unitKey(c.home.unit) && names.some(n => UNIT.test(n))))
    throw fail('This folder holds other homes too: ' + base + '. Nothing was made. Ask Matt to make this one by hand.');
}

function yearFolder(c, base) {
  for (let n = 1; n <= 9; n++) {
    const name = RULES.freshName(c.kind, c.year, n), p = slashes(base) + '/' + name, abs = absOf(c, p);
    for (let look = 0; look < 2; look++) {
      const there = fs.readdirSync(absOf(c, base)).find(x => lc(x) === lc(name));
      if (!there) {
        c.checkParents(abs);
        try { fs.mkdirSync(abs); return p; } catch (e) { if (e.code !== 'EEXIST') throw e; continue; }   // a person made it in that instant: look again
      }
      if (there === name && fs.statSync(abs).isDirectory() && c.onlyStarters(abs) && !c.rows.some(r => linked(r) && under(r.drive_folder, p))) { c.checkParents(abs); return p; }
      break;
    }
  }
  throw fail('There are already nine folders for ' + c.year + ' here. Ask Matt.');
}

module.exports = { homeOf, folderHome, sameHome, linked, norm, under, slashes, oneHome, yearFolder, fail, GONE };
