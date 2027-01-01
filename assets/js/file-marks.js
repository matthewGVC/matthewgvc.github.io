/* ============================================================
   FILE MARKS: a person adds a file to a piece's Drive folder and says which files there are the current version.
   The two rules the page and the desktop app must agree on, kept in one place so they can't drift:

     GVC_FILE_MARKS.held(name, home, tool)  → null when the file may be listed, ticked and moved, or why it is left alone:
         'junk'     a system file
         'private'  a private or paperwork word in its name: it stays where it is and is only counted
         'other'    the other postcard's file (Just Sold while adding Just Listed, and the reverse)
       home = { address, unit, label, city }: the listing's own address is taken out of the name before the words are tested, so
       "510 Deal Lake Drive brochure.pdf" is a brochure and "Deal sheet.pdf" is still paperwork.

     GVC_FILE_MARKS.newNames(files, { prefix, label, date, taken })  → [{ id, was, name, main }]
       files  the ticked ones, [{ id, name }]
       taken  names in the folder held by any OTHER file that stays there; one clash gives the whole set " (2)"
       "Showsheet - 200 E57 17A - 2026-12-31.pdf"; a PDF and its design file share a name; two of one kind are Front and Back
       where their names say so, else 1 and 2. main: the one Open uses (a PDF first, then the front or number 1).

     GVC_FILE_MARKS.label(text)  → the listing's name as it goes in a file's name: 80 letters at most, cut at a word (helper/piece.js safeLabel is this)
     GVC_FILE_MARKS.same(a, b)   → whether two names are one file's in Drive on the web and on the office computer, which can't hold every letter

     GVC_FILE_MARKS.PIECES[tool] → { prefix, make, folder }: the pieces a file can be added to

   Nothing here reads or writes a file. Tests: scripts/test-file-marks.js
   ============================================================ */
(function (global, factory) {
  'use strict';
  var node = typeof module === 'object' && module.exports;
  var api = factory(node ? function () { return require('./drive-rules.js'); } : function () { return global.GVC_DRIVE_RULES; });
  if (node) module.exports = api; else global.GVC_FILE_MARKS = api;
})(typeof window !== 'undefined' ? window : globalThis, function (rules) {
  'use strict';

  /* the pieces a file can be added to: the file name's first words, the folder's standard name, and every name it goes by. The same as
     helper/pieces.js, which no page can read (scripts/test-file-marks.js holds the two together) */
  var PIECES = {
    showsheet: { prefix: 'Showsheet', make: 'Showsheet', folder: /^(showsheets?|show sheets?)$/i },
    brochure: { prefix: 'Brochure', make: 'Brochure', folder: /^(brochure|brochures)$/i },
    'postcard-listed': { prefix: 'Just Listed Postcard', make: 'Postcard', folder: /^(postcard|postcards)$/i },
    'postcard-sold': { prefix: 'Just Sold Postcard', make: 'Postcard', folder: /^(postcard|postcards)$/i },
    signage: { prefix: 'For Sale Sign', make: 'Signage', folder: /^(signage|signs)$/i }
  };

  var TYPES = { st: 'street', street: 'st', ave: 'avenue', av: 'avenue', avenue: 'ave', rd: 'road', road: 'rd', dr: 'drive', drive: 'dr', ln: 'lane', lane: 'ln', ct: 'court', court: 'ct',
    pl: 'place', place: 'pl', blvd: 'boulevard', boulevard: 'blvd', ter: 'terrace', terr: 'terrace', terrace: 'ter', cir: 'circle', circle: 'cir', way: 'way', hwy: 'highway', highway: 'hwy', pkwy: 'parkway', parkway: 'pkwy' };
  function esc(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
  function str(v) { return String(v == null ? '' : v); }
  function ending(name) { var m = /\.(?=[a-z0-9]*[a-z])[a-z0-9]{1,12}$/i.exec(str(name)); return m ? m[0].toLowerCase() : ''; }
  /* words parted by single spaces, the ending gone */
  function words(name) { var s = str(name); return s.slice(0, s.length - ending(s).length).replace(/['’‘`]/g, '').replace(/[-–—_.+,()#\s]+/g, ' ').trim(); }

  /* the street address in a name, however its last word is written ("Drive", "Dr" or left off), then the unit after it. It must
     start with a number: a bare street name could be a word that means something */
  function withoutHome(name, home) {
    var s = words(name), h = home || {};
    [h.address, h.label].forEach(function (a) {
      var w = words(str(a) + ' ').toLowerCase().split(' ').filter(Boolean);
      if (w.length < 2 || !/^\d/.test(w[0])) return;
      var last = w[w.length - 1], type = TYPES[last], unit = words(str(h.unit) + ' ').toLowerCase();
      var body = (type ? w.slice(0, -1) : w).map(esc).join(' ');
      if (type && w.length > 2) body += '(?: (?:' + Object.keys(TYPES).filter(function (k) { return k === last || TYPES[k] === last || k === type || TYPES[k] === type; }).join('|') + '))?';
      else if (type) body += ' ' + esc(last);
      if (unit) body += '(?: (?:unit |apt )?' + esc(unit) + ')?';
      // its town too, only with the state after it ("… Deal NJ"): "12 Ocean Ave Deal sheet" is still a deal sheet
      if (words(str(h.city) + ' ')) body += '(?: ' + esc(words(str(h.city) + ' ')) + ' (?:nj|ny|fl)(?: \\d{5})?)?';
      s = s.replace(new RegExp('(^| )' + body + '(?= |$)', 'ig'), '$1|');
    });
    s = s.replace(/\b(show ?sheets?|brochures?|postcards?)( v ?\d+)?( us)? letter\b/ig, '$1');   // the paper size, not a letter to somebody
    return s.replace(/\s+/g, ' ').trim();
  }

  function held(name, home, tool) {
    var R = rules();
    if (R.isJunk(name)) return 'junk';
    var rest = withoutHome(name, home);
    if (R.privateName(rest.replace(/[\\/]/g, ' ') + ending(name))) return 'private';
    if (tool === 'postcard-listed' || tool === 'postcard-sold') {
      var sold = /\bsold\b/i.test(rest), listed = /\blisted\b/i.test(rest);
      if (sold !== listed && sold === (tool === 'postcard-listed')) return 'other';
    }
    return null;
  }

  function clean(s) { return str(s).replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').replace(/-+$/, '').trim(); }   // helper/pdf/name.js
  function label(s) {
    var t = str(s).replace(/[\x00-\x1f\x7f]+/g, ' ').replace(/\s+/g, ' ').trim(), cut = t.slice(0, 80);
    if (t.length <= 80) return t;
    // a cut in the middle of a word drops that word, so a cut can't turn "Offering" into "Offer"
    return (t.charAt(80) === ' ' || cut.indexOf(' ') === -1 ? cut : cut.replace(/\s+\S*$/, '')).trim();
  }
  /* Drive on the computer writes _ for a letter Windows won't take, adds " (1)" to a second file of one name, and .gdoc and the like to a Google file */
  function plain(n) {
    n = str(n).normalize('NFC').replace(/\.g(doc|sheet|slides|draw|form|map|site|jam|script|link)$/i, '').replace(/[\x00-\x1f\\/:*?"<>|]/g, '_');
    var e = ending(n);
    return (n.slice(0, n.length - e.length).replace(/ \(\d+\)$/, '') + e).replace(/[. ]+$/, '').toLowerCase();
  }
  function same(a, b) { return plain(a) === plain(b); }
  function side(name) { var w = words(name), f = /\bfront\b/i.test(w), b = /\bback\b/i.test(w); return f === b ? '' : f ? 'Front' : 'Back'; }
  function natural(a, b) { return str(a.name).localeCompare(str(b.name), 'en', { numeric: true, sensitivity: 'base' }) || (str(a.id) < str(b.id) ? -1 : 1); }

  function newNames(files, o) {
    var kinds = {}, base = clean(o.prefix) + ' - ' + clean(o.label) + ' - ' + o.date, taken = {};
    (o.taken || []).forEach(function (n) { taken[str(n).toLowerCase()] = true; });
    (files || []).forEach(function (f) { var e = ending(f.name); (kinds[e] = kinds[e] || []).push(f); });
    var sided = Object.keys(kinds).some(function (e) { return kinds[e].length === 2 && side(kinds[e][0].name) && side(kinds[e][1].name) && side(kinds[e][0].name) !== side(kinds[e][1].name); });
    var out = [];
    Object.keys(kinds).forEach(function (e) {
      var xs = kinds[e].slice().sort(natural), sides = xs.map(function (f) { return side(f.name); });
      var bySide = sided && sides.every(Boolean) && sides.filter(function (s, i) { return sides.indexOf(s) === i; }).length === xs.length;
      xs.forEach(function (f, i) { out.push({ id: f.id, was: f.name, part: bySide ? ' - ' + sides[i] : xs.length > 1 ? ' - ' + (i + 1) : '', end: e, main: false }); });
    });
    for (var n = 1; ; n++) {
      var tail = n === 1 ? '' : ' (' + n + ')';
      out.forEach(function (x) { x.name = base + x.part + tail + x.end; });
      if (!out.some(function (x) { return taken[x.name.toLowerCase()]; })) break;
    }
    var rank = function (x) { return (x.end === '.pdf' ? 0 : /^\.(png|jpe?g|webp)$/.test(x.end) ? 10 : 20) + (/ - (Front|1)$/.test(x.part) ? 0 : x.part ? 2 : 1); };
    var main = out.slice().sort(function (a, b) { return rank(a) - rank(b); })[0];
    if (main) main.main = true;
    return out.map(function (x) { return { id: x.id, was: x.was, name: x.name, main: x.main }; });
  }

  return { PIECES: PIECES, held: held, newNames: newNames, label: label, same: same, withoutHome: withoutHome, ending: ending };
});
