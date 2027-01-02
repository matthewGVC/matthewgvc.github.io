/* ============================================================
   ADDRESS ALIASES — one street address, however it's spelled.

   Douglas Elliman writes "347 W BROADWAY" and "404 PARK AVE S"; the team's
   Drive folders say "347 West Broadway" and "404 PAS". This file turns both
   into one canonical form so the workspace and the desktop helper can tell
   they're the same place.

     GVC_ADDR.normalize('347 W BROADWAY')        → '347 west broadway'
     GVC_ADDR.same('176 E 71ST ST', '176 E71')   → true
     GVC_ADDR.matchFolder(street, unit, folders) → the folder for that unit, or null
     GVC_ADDR.splitName('555 W59 - PHC')         → { street: '555 W59', unit: 'PHC', town: '', house: '' }

   Asana task names carry more than the street (D62): NYC "555 W59 - PHC"
   (a unit after " - "), NJ "619 Bradley Ave, Brielle - 1st" (a town after
   the comma, then a note), "207 Example Ct - Brick" (a town after " - "),
   FL "200 E Boca Raton Rd - B" (a single capital letter is a unit),
   the 2025 long form "250 East 99th Street, Apt. 504", a unit typed with no
   comma ("435 E57 #12B", "Apt 12B", "Unit 12B"), and two houses on
   one lot as "(House 1)" / "(House 2)".
     same(a, b)        one address: street, house number and unit must agree
                       ("555 W59 - PHC" is not "555 W59"); a town may be on one
                       side only, but two different towns never match
     sameStreet(a, b)  the street and house number only, unit and town ignored
     names(title, street, town?)  may this title be that address, whatever else is in it: an emoji, a name before it, its town after it with
                       no comma ("Oak House - 12 Oak St", "12 Oak St Red Bank")? For asking a person, never for deciding

   The canonical form drops "street" (NYC folders leave it off: "176 E71")
   and writes ordinals as digits ("Fifth", "5TH" → "5"). An apostrophe is dropped,
   not a gap ("19 Colt's Gait" is "19 COLTS GAIT", never "Colt South Gait").

   Loads in the browser (window.GVC_ADDR) and in Node (require).
   A new spelling is one row in WORDS or SHORT, plus a line in
   scripts/test-address-aliases.js.
   ============================================================ */
(function (global, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else global.GVC_ADDR = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  /* whole-street shorthands the team uses in folder names */
  var SHORT = {
    PAS: 'PARK AVENUE SOUTH',
    WEA: 'WEST END AVENUE',
    EEA: 'EAST END AVENUE',
    RSD: 'RIVERSIDE DRIVE',
    CPW: 'CENTRAL PARK WEST',
    CPS: 'CENTRAL PARK SOUTH',
    SPS: 'SUTTON PLACE SOUTH',
    PPW: 'PROSPECT PARK WEST'
  };

  /* single-word abbreviations */
  var WORDS = {
    N: 'NORTH', S: 'SOUTH', E: 'EAST', W: 'WEST',
    AVE: 'AVENUE', AV: 'AVENUE', BLVD: 'BOULEVARD', DR: 'DRIVE', LN: 'LANE',
    RD: 'ROAD', PL: 'PLACE', SQ: 'SQUARE', CIR: 'CIRCLE', TRL: 'TRAIL', LEX: 'LEXINGTON', PLZ: 'PLAZA', CT: 'COURT', TER: 'TERRACE', PKWY: 'PARKWAY', TERR: 'TERRACE', PKY: 'PARKWAY',
    SOUTHEAST: 'SE', SOUTHWEST: 'SW', NORTHEAST: 'NE', NORTHWEST: 'NW',   // the short form, as the stored keys have it
    MT: 'MOUNT', FT: 'FORT', BWAY: 'BROADWAY', HWY: 'HIGHWAY', TPKE: 'TURNPIKE', TPK: 'TURNPIKE', HTS: 'HEIGHTS', XING: 'CROSSING', PT: 'POINT', CRES: 'CRESCENT',
    CSWY: 'CAUSEWAY', GDNS: 'GARDENS', MDWS: 'MEADOWS', HBR: 'HARBOR', HARBOUR: 'HARBOR', EXT: 'EXTENSION', MTN: 'MOUNTAIN', LK: 'LAKE',
    FIRST: '1', SECOND: '2', THIRD: '3', FOURTH: '4', FIFTH: '5',
    SIXTH: '6', SEVENTH: '7', EIGHTH: '8', NINTH: '9', TENTH: '10',
    ELEVENTH: '11', TWELFTH: '12', THIRTEENTH: '13', FOURTEENTH: '14', FIFTEENTH: '15', SIXTEENTH: '16', SEVENTEENTH: '17', EIGHTEENTH: '18', NINETEENTH: '19',
    TWENTIETH: '20', THIRTIETH: '30', FORTIETH: '40', FIFTIETH: '50', SIXTIETH: '60', SEVENTIETH: '70', EIGHTIETH: '80', NINETIETH: '90'
  };
  /* "Fifty-Seventh", "Fifty Seventh" → "57TH": only a ten with an ordinal under ten after it, so "Twenty Oaks Ln" stays as it is */
  var TENS = { TWENTY: 2, THIRTY: 3, FORTY: 4, FIFTY: 5, SIXTY: 6, SEVENTY: 7, EIGHTY: 8, NINETY: 9 };
  var SPELLED = /\b(TWENTY|THIRTY|FORTY|FIFTY|SIXTY|SEVENTY|EIGHTY|NINETY)[\s\u2010-\u2015-]+(FIRST|SECOND|THIRD|FOURTH|FIFTH|SIXTH|SEVENTH|EIGHTH|NINTH)\b/g;
  function spelled(s) {
    return s.replace(SPELLED, function (m, ten, one) { return TENS[ten] + WORDS[one] + 'TH'; })
      .replace(/\bAVE(?:NUE)?\.?\s+OF\s+(?:THE\s+)?AMERICAS\b/g, '6 AVENUE')   // Sixth Avenue's other name
      .replace(/\b(CENTRAL PARK|SUTTON P(?:LACE|L\.?)|PARK AVE(?:NUE)?\.?) SO\b/g, '$1 SOUTH');
  }

  /* street types: a trailing one may be missing on one side ("176 E71",
     "1050 Park"), but two different types never match (St ≠ Ave) */
  var TYPES = { STREET: 1, AVENUE: 1, BOULEVARD: 1, DRIVE: 1, LANE: 1, ROAD: 1, PLACE: 1, COURT: 1, TERRACE: 1, PARKWAY: 1, SQUARE: 1, CIRCLE: 1, TRAIL: 1 };

  /* a road known by its number is one road, whoever keeps it: "Highway 35", "Rt. 35", "State Route 35", "NJ-35" and "SR 35" → "ROUTE 35"; "35N" is "35 N".
     A county's road of that number is another road, and so is "Old Route 35". A bare "US 1", "NJ 35" or "SR 35" counts only right after the house number: a title can hold
     a state and then an address ("Rumson NJ 12 Oak St"), or a storage room ("6B/SR14") */
  var ROAD = /\b(?:(COUNTY|CO\.?)\s+(?:ROAD|RD|HIGHWAY|HWY|ROUTE|RTE|RT)|(CR)|(?:(COUNTY)\s+|(?:U\.?\s?S\.?|N\.?\s?J\.?|N\.?\s?Y\.?|STATE|FLORIDA)[\s-]+)?(?:HIGHWAY|HWY|ROUTE|RTE|RT)|STATE\s+(?:ROAD|RD))(?=\d|\b)\.?[\s#-]*(\d{1,3}|A1A)([NSEW])?(?![\w])/g;
  var BARE = /((?:^|\s)\d\S*\s+(?:(?:[NSEW]|NORTH|SOUTH|EAST|WEST)\.?\s+)?)(?:U\.?\s?S\.?|N\.?\s?J\.?|N\.?\s?Y\.?)[\s#-]*(\d{1,3}|A1A)([NSEW])?(?![\w])/;
  var BARE_SR = /((?:^|\s)\d[\d-]*\s+(?:(?:[NSEW]|NORTH|SOUTH|EAST|WEST)\.?\s+)?)S\.?R\.?[\s#-]*(\d{1,3}|A1A)([NSEW])?(?![\w])/;   // after a plain house number only: "6B SR14" is a unit and its storage room
  var PART = /((?:\b(?:ST|STREET|AVE?|AVENUE|RD|ROAD|LN|LANE|DR|DRIVE|CT|COURT|PL|PLACE|BLVD|BOULEVARD|WAY|TERR?|TERRACE|CIR|CIRCLE|PKWY|BROADWAY|BWAY)\.?|\b[EW]?\d+(?:ST|ND|RD|TH)?)\s+)PT\b\.?(?=\s+\d)/g;   // "347 W Broadway Pt 2" is a part two; "12 Sandy Pt 2B" is on Sandy Point
  function road(s) {
    return s.replace(PART, '$1PART').replace(BARE, '$1ROUTE $2 $3').replace(BARE_SR, '$1ROUTE $2 $3').replace(ROAD, function (m, a, b, c, no, way) { return (a || b || c ? 'COUNTY ' : '') + 'ROUTE ' + no + (way ? ' ' + way : ''); })
      .replace(/^(\s*\d\S*\s+(?:[NSEW]\.?\s+|NORTH\s+|SOUTH\s+)?)A1A\b/, '$1ROUTE A1A');
  }
  /* "S.E.", "S E" and "South East" before a numbered street are SE, and so is "SE5th"; "South East Avenue" is an avenue called East */
  function quarters(s) {
    return s.replace(/\b([NS])\.\s?([EW])\.(?=\s)/g, '$1$2').replace(/\b([NS])([EW])(?=\d)/g, '$1$2 ')
      .replace(/\b(N|S|NORTH|SOUTH)\.?[\s-]+(E|W|EAST|WEST)\.?\s+(?=\d|(?:FIRST|SECOND|THIRD|FOURTH|FIFTH|SIXTH|SEVENTH|EIGHTH|NINTH|TENTH|ELEVENTH|TWELFTH|THIRTEENTH|FOURTEENTH|FIFTEENTH|SIXTEENTH|SEVENTEENTH|EIGHTEENTH|NINETEENTH|TWENT|THIRT|FORT[YI]|FIFT|SIXT|SEVENT|EIGHT|NINET))/g,
        function (m, a, b) { return a.charAt(0) + b.charAt(0) + ' '; });
  }

  function tokens(s) {
    var out = [];
    spelled(quarters(road(String(s || '').toUpperCase().replace(/\s+/g, ' ')))).replace(/['\u2018\u2019\u02BC`]/g, '').replace(/[.,#]/g, ' ').split(/\s+/).forEach(function (t) {
      if (!t) return;
      // glued direction + number: "E71", "W59", "E71ST"
      var g = /^([NSEW])(\d+)(ST|ND|RD|TH)?$/.exec(t);
      if (g) { out.push(g[1], g[2]); return; }
      out.push(t);
    });
    return out;
  }

  /* → { core: ['176', 'EAST', '71'], type: 'STREET' | null } */
  function parts(street) {
    var out = [];
    tokens(street).forEach(function (t) {
      var ord = /^(\d+)(ST|ND|RD|TH)$/.exec(t);
      if (ord) { out.push(ord[1]); return; }
      if (t === 'ST') { out.push('STREET'); return; }   // Saint too, when two streets are compared (streetsMatch)
      if (SHORT[t]) { out.push.apply(out, SHORT[t].split(' ')); return; }
      out.push(WORDS[t] || t);
    });
    // "404 Park S" is Park Avenue South
    var n = out.length;
    if (n >= 2 && out[n - 2] === 'PARK' && out[n - 1] === 'SOUTH') out.splice(n - 1, 0, 'AVENUE');
    var type = out.length > 1 && TYPES[out[out.length - 1]] ? out.pop() : null;
    return { core: out, type: type };
  }

  /* canonical form; "street" is left off (NYC folders never write it) */
  function normalize(street) {
    var p = parts(street);
    return p.core.concat(p.type && p.type !== 'STREET' ? [p.type] : []).join(' ').toLowerCase();
  }

  /* every word, street type included: '84 east diane drive' */
  function full(street) {
    var p = parts(street);
    return p.core.concat(p.type ? [p.type] : []).join(' ').toLowerCase();
  }

  /* "84 Diane Dr. Tinton Falls" starts with "84 Diane Dr": the address must be
     complete, type and all, before the extra words ("12 Oak" never starts
     "12 Oak Hill Rd") */
  function startsWithAddress(name, street) {
    var p = parts(street);
    if (!p.type) return false;
    var want = full(street), have = full(name);
    return have.indexOf(want + ' ') === 0;
  }

  /* a street's own name going on with no Street or Road after it: "12 Oak Hill" and "12 Oak Way" are not 12 Oak St. ENDS: right after the name only, as a town can hold one
     later on (Short Hills); LAST: only as the one word before the town, a unit or the end, as a town can start with one (Glen Rock, Point Pleasant); WAYS: anywhere after it, as no town does. The town the person
     typed comes before all three. A word in none of them reads as a town nobody gave: may be the same place, so a person is asked */
  var ENDS = /^(HILLS?|GROVE|RIDGE|HOLLOW|CREST|BROOK|CREEK|WOODS?|MEADOWS?|MDWS?|VALLEY|MANOR|BEND|ESTATES?|GARDENS?|COMMONS?|CROSSING|XING|HEIGHTS|HTS|PLAZA|COVE|TRACE|LANDING|CHASE|HAMMOCK|POINTE|TREE|FIELDS?|VISTA|FARMS?|CLOSE)$/;
  var LAST = /^(GLEN|GREEN|POINT|PARK|SHORES?|HARBOU?R|ISLES?|ISLAND|LAKES?|FOREST|BAY|KEY|VIEW|PASS)$/;
  var WAYS = /^(WAY|RUN|KNOLL|LOOP|ROW|PATH|PIKE|TURNPIKE|TPKE|HIGHWAY|HWY|ROUTE|RTE|ALLEY|CRESCENT|CRES|WALK|MEWS|CAUSEWAY|EXTENSION|EXT)$/;
  /* "12 - 14 Oak St", "12 & 14 Oak St", "12/14 Oak St", "12, 14 Oak St", "12+14 Oak St", "12A-14 Oak St" → "12-14 Oak St"; not "Lot 2 - 14 Oak St", which is a lot and a number */
  function joined(s) {
    return String(s || '').replace(/[\u2010-\u2015]/g, '-').replace(/(^|.)(\b\d+)[A-Z]?\s*(-|&|\/|,|\+|\band\b|\bto\b)\s*(\d+)[A-Z]?(?=\s+[^\W\d_])/gi, function (m, b, lo, by, hi, at, all) {
      return (/^(?:,|\+)$/.test(by) && !covers(lo + '-' + hi)) || /(?:\b(?:lot|house|home|unit|phase|apt|suite)\s*|#\s*)$/i.test(all.slice(0, at + b.length)) ? m : b + lo + '-' + hi;
    });
  }
  /* a house number as the numbers it covers: "12-14" is 12 to 14, "112-14" is 112 to 114; anything else ("12A", "37-12") is only itself */
  function covers(n) {
    var m = /^(\d+)(?:-(\d+))?$/.exec(n); if (!m) return null;
    var lo = +m[1], hi = m[2] === undefined ? lo : +m[2]; if (hi < lo && m[2].length < m[1].length) hi = +(m[1].slice(0, -m[2].length) + m[2]);
    return hi >= lo && hi - lo <= 30 ? [lo, hi] : null;
  }
  function sameNumber(a, b) { var x = covers(a), y = covers(b); return a === b || !!x && !!y && x[0] <= y[1] && y[0] <= x[1]; }
  function alikeWord(a, b) { return a === b || a === 'SAINT' && b === 'STREET' || a === 'STREET' && b === 'SAINT'; }   // "St James Pl": parts() reads its St as Street
  function names(title, street, town) {
    var have = parts(joined(title).replace(/[()\[\]:;|\/]|[^\x20-\x7e\u00c0-\u024f\u2019]/g, ' ')), want = parts(splitName(joined(street)).street);
    var place = town ? parts(town) : null; place = place ? place.core.concat(place.type ? [place.type] : []) : [];
    // the address itself may end in its town, with no comma: "12 Oak Street Rumson", "12 Oak Street Rumson NJ 07760"
    var own = want.core.concat(want.type ? [want.type] : []), end = own.length - (own.length > 3 && /^\d{5}$/.test(own[own.length - 1]) ? 1 : 0), cut = end - (/^(NJ|NY|FL)$/.test(own[end - 1]) ? 1 : 0) - place.length;
    if (place.length && cut >= 2 && place.every(function (c, k) { return alikeWord(c, own[cut + k]); })) { own = own.slice(0, cut); want = { type: own.length > 2 && TYPES[own[cut - 1]] ? own.pop() : null, core: own }; }
    if (want.core.length < 2 || !/^\d/.test(want.core[0])) return false;
    var all = have.core.concat(have.type ? [have.type] : []), isType = function (w) { return !!TYPES[w]; };
    return all.some(function (w, i) {
      if (want.core.some(function (c, k) { var x = all[i + k]; return !(k ? x && alikeWord(c, x) : sameNumber(c, x)); })) return false;
      var rest = all.slice(i + want.core.length), next = rest[0];
      if (next && isType(next)) return !want.type || next === want.type;
      var townAt = function (i) { return !!place.length && place.every(function (c, k) { return !!rest[i + k] && alikeWord(c, rest[i + k]); }); };
      if (!next || townAt(0)) return true;
      var alone = rest.length === 1 || townAt(1) || /^(-|\d.*|NJ|NY|FL|UNIT|APT|SUITE|LOT|HOUSE)$/.test(rest[1]);   // one word, then the town, a state or a unit
      return !ENDS.test(next) && !(alone && LAST.test(next)) && !rest.some(function (x) { return isType(x) || WAYS.test(x); });   // "12 Oak Hill Rd" is not 12 Oak St
    });
  }

  /* a unit written as a word: PHC, PH A, PH-A, Penthouse B, TH, Townhouse, Maisonette, Duplex, Garden, Garden Apt, Ground Floor, Basement */
  var UNIT_WORD = /^(?:PH(?:[ -]?\d{0,2}[A-Z]?)|PENT ?HOUSE(?:[ -][A-Z0-9]{1,3})?|TH(?:[ -][A-Z0-9]{1,2})?|(?:TOWN ?HOUSE|MAISONETTE|DUPLEX|TRIPLEX)(?: [A-Z0-9]{1,2})?|(?:GARDEN|GROUND|PARLOU?R|BASEMENT|LOBBY|TOP|LOWER)(?: (?:APT|APARTMENT|UNIT|LEVEL|FL|FLOOR))?\.?)$/i;
  function unitWord(t) { return UNIT_WORD.test(t); }
  /* a unit after " - " has a digit in it, is one capital letter (Le Reve's B, C, E) or is a
     word for one (unitWord); anything else there is a town ("207 Example Ct - Brick") */
  function unitLike(t) { return /\d/.test(t) || /^[A-Z]$/.test(t) || unitWord(t); }

  /* the unit written straight after the street, no dash or comma: "435 E57 #12B", "Apt 12B", "Unit 12B". A number has
     to come first: "Unit 4" alone is no address. With no such word ("435 E57 12B") nothing is split: it could be part of the
     street ("123 Route 35N"), and the track record holds a deal typed that way until its name is put right. */
  var MARKED = /^(\d\S*\s+\S.*?)\s+(#|(?:APT|APARTMENT|UNIT|SUITE)\b\.?\s*#?)\s*([A-Z0-9][A-Z0-9\/-]*)$/i;
  function unitAfterStreet(street) {
    var m = MARKED.exec(street);
    if (m && m[2] === '#' && /\b(ROUTE|RTE|RT|HIGHWAY|HWY)\.?$/i.test(m[1]) && /^\d+$/.test(m[3])) return null;   // "1500 Route #35" is a road's number
    return m && (m[2] === '#' || unitLike(m[3])) ? { street: m[1], unit: m[3] } : null;
  }

  /* "PH - A" is one unit with a dash in it, and so is "4 - A"; "PH - Lee" is a unit and a name. Read alike by unitKey (the unit by itself)
     and splitName (after the street), so a unit kept that way is never taken for a shorter one */
  var DASHED = '(PH|TH|PENT\\s?HOUSE|TOWN\\s?HOUSE)\\s+-\\s+(?=(?:[A-Z]|\\d{1,3}[A-Z]?)(?:$|\\s*,|\\s+-\\s))', NUMBER = '(\\d+)\\s+-\\s+(?=[A-Z](?:$|\\s*,|\\s+-\\s))';
  function undash(s, before) { return s.replace(new RegExp(before + DASHED, 'i'), '$1$2 ').replace(new RegExp(before + NUMBER, 'i'), '$1$2'); }

  function splitName(name) {
    var out = { street: '', unit: '', town: '', house: '' };
    var s = String(name || '').replace(/\s+/g, ' ').trim();
    var h = /\(\s*house\s*([A-Z0-9]+)\s*\)/i.exec(s);
    if (h) out.house = h[1].toUpperCase();
    s = s.replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
    var segs = undash(s, '(\\s-\\s+)').split(/\s*,\s*/);
    var first = segs.shift().split(/\s+-\s+/);
    out.street = first[0].trim();
    if (first.length > 1) {
      var tail = first[1].trim(), word = tail.replace(/^(?:(?:APT|APARTMENT|UNIT|SUITE)\b\.?\s*#?|#)\s*/i, '');
      if (unitLike(tail)) out.unit = tail; else if (word !== tail && (unitWord(word) || /^[A-Z]$/.test(word))) out.unit = word; else out.town = tail;   // "- Apt PHA", "- #PHA"
    }
    var after = out.unit ? null : unitAfterStreet(out.street);
    if (after) { out.street = after.street.replace(/\s*[\u2013\u2014-]+$/, ''); out.unit = after.unit; }
    segs.forEach(function (seg) {
      var u = /^(?:APT|APARTMENT|UNIT|SUITE|#)\.?\s*(.+)$/i.exec(seg);
      if (u && !out.unit) { out.unit = u[1].split(/\s+-\s+/)[0].trim(); return; }
      if (!out.unit && (unitWord(seg) || (!/\s/.test(seg) && unitLike(seg)))) { out.unit = seg; return; }   // "235 East 80th Street, PHB"
      if (!out.town && seg) out.town = seg.split(/\s+-\s+/)[0].trim();
    });
    return out;
  }

  function streetsMatch(sa, sb) {
    if (sa.house !== sb.house) return false;
    var x = parts(sa.street), y = parts(sb.street), one = function (c) { return c.join(' ').replace(/\bSAINT\b/g, 'STREET').replace(/\bDOCTOR\b/g, 'DRIVE'); };   // "St Marks" is "Saint Marks", "Dr King" is "Doctor King". Only here: a printed street and a stored key keep the word
    if (!x.core.length || one(x.core) !== one(y.core)) return false;
    return !x.type || !y.type || x.type === y.type;
  }

  /* a town as it is compared, however it is typed: "Rumson NJ" is "Rumson", "Wall" is "Wall Township", "Mt. Laurel" is "Mount Laurel", "Spring Lake Hts" is
     "Spring Lake Heights", "W Palm Bch" is "West Palm Beach", "Seagirt" is "Sea Girt", and "Delray" and "Boca" are what the team says for the two towns.
     Every comparison of two towns goes through here (places.js sameTown, link.js). '' for none */
  var TOWN_WORDS = { MT: 'MOUNT', FT: 'FORT', PT: 'POINT', ST: 'SAINT', HTS: 'HEIGHTS', HGTS: 'HEIGHTS', BCH: 'BEACH', HBR: 'HARBOR', HARBOUR: 'HARBOR', SPGS: 'SPRINGS', HLDS: 'HIGHLANDS' };
  var TOWN_FIRST = { N: 'NORTH', S: 'SOUTH', E: 'EAST', W: 'WEST' }, TOWN_SHORT = { DELRAY: 'DELRAYBEACH', BOCA: 'BOCARATON' };
  function of(list, x) { return list.hasOwnProperty(x) ? list[x] : ''; }
  function townKey(t) {
    var w = String(t || '').toUpperCase().replace(/[.,]/g, ' ').replace(/\b(NJ|NY|FL)\b/g, ' ').replace(/\s\d{5}\s*$/, '').replace(/\s+/g, ' ').trim()
      .replace(/\s+(TOWNSHIP|TWP|BOROUGH|BORO|VILLAGE)$/, '').split(' ');
    var k = w.map(function (x, i) { return (!i && w.length > 1 && of(TOWN_FIRST, x)) || of(TOWN_WORDS, x) || x; }).join('').replace(/['\u2019-]/g, '');
    return of(TOWN_SHORT, k) || k;
  }

  /* one address: same street, same house number, same unit (none on both
     sides counts as the same), and the same town when both name one */
  function same(a, b) {
    var sa = splitName(a), sb = splitName(b);
    if (!streetsMatch(sa, sb)) return false;
    if (unitKey(sa.unit) !== unitKey(sb.unit)) return false;
    var ta = townKey(sa.town), tb = townKey(sb.town);
    return !ta || !tb || ta === tb;
  }

  /* the street alone (unit and town ignored, house number kept): for finding
     the candidates an Asana task might be, before the unit decides */
  function sameStreet(a, b) {
    return streetsMatch(splitName(a), splitName(b));
  }

  /* "11B Rental" → "11B", "Apt 4A - Lawson" → "4A", "18 19E" → "1819E",
     "6 Floor" / "6FL" → "6", "Penthouse A" / "PH-A" / "PH - A" → "PHA", "Townhouse" → "TH".
     Stored places are found by this key (places.js): before a change here, look that no stored key would read otherwise */
  function unitKey(s) {
    var t = String(s || '').toUpperCase().replace(/[\u2010-\u2015]/g, '-')
      .replace(/\b(APT|APARTMENT|RESIDENCE|UNIT|SUITE|STE|NO)\b\.?/g, ' ')
      .replace(/\bPENT\s*-?\s*HOUSE\b/g, 'PH').replace(/\bTOWN\s*-?\s*HOUSE\b/g, 'TH')
      .replace(/#/g, ' ').trim();
    t = undash(t, '(^)')
      .split(/\s+-\s+|\s+(?=RENTAL\b)/)[0];
    var floor = /\b(FLOOR|FL)\b|^\d+FL$/.test(t.trim());
    t = t.replace(/\bRENTAL\b/g, '').replace(/\s*\b(FLOOR|FL)\b/g, '').replace(/^(\d+)FL$/, '$1');
    if (floor) t = t.trim().replace(/^(\d+)(ST|ND|RD|TH)$/, '$1');   // "6th Floor" is floor 6
    return t.replace(/[^A-Z0-9]/g, '');
  }

  /* candidates: the unit folders inside a building folder (or, for a house
     with no unit, the address folders of a town or market) */
  function matchFolder(street, unit, candidates) {
    var list = candidates || [];
    var want = unitKey(unit);
    for (var i = 0; i < list.length; i++) {
      var c = list[i];
      if (want) { if (unitKey(c.unit || c.name) === want) return c; }
      else if (same(c.name, street)) return c;
    }
    return null;
  }

  return { normalize: normalize, same: same, full: full, startsWithAddress: startsWithAddress, unitKey: unitKey, matchFolder: matchFolder,
    splitName: splitName, sameStreet: sameStreet, names: names, unitWord: unitWord, townKey: townKey };
});
