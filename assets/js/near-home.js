/* ============================================================
   NEAR HOME: may what somebody typed be a home, a development, an Asana task or a folder we have already?

   The catch-all behind the exact checks. address-aliases.js says when two spellings ARE one address, from lists of known spellings, so a new way
   of typing one always slips past it. This asks a looser question and decides nothing: the house number is the same, and the street or the unit is
   anywhere near. The form then shows what was found, and nothing starts until the person opens that one or says it is a different home. The desktop
   app asks the same question again (folder-make.js, dev-make.js), so an old page or a folder only it can see can't get past.

     GVC_NEAR.near(typed, held)     → is it near. typed, held: { address, unit } or { text } (a task's or a folder's whole name), or a list of them,
                                      when one thing goes by several names: its units are then read together
     GVC_NEAR.among(typed, list)    → the ones of `list` ([{ key, names, … }]) that are near, each once, in their order
     GVC_NEAR.unitNear(a, b)        → two units alone: "18/19E" and "18-19E", "3G Smith" and "3G". For a folder inside one building's folder
     GVC_NEAR.key(sort, id)         → what an answer is kept as: 'listing:<id>', 'pitch:<id>', 'task:<gid>', 'dev:<id>', 'line:<gid>', 'folder:<path>', 'project:<gid>'
     GVC_NEAR.answers(list)         → a list of those as it may be stored (different_from, 0108): known sorts, each once, at most MOST
     GVC_NEAR.left(found, answers)  → the ones not answered yet
     GVC_NEAR.listing(row) · dev(row, streets) · task(t) · line(l) · folder(path, name) → each as `among` takes it
     GVC_NEAR.found(typed, data, o) → everything of ours near what was typed, less what the exact checks answer (its own comment says what)
     GVC_NEAR.word(row) · say(rows) · kept(rows) → one of them in words; the app's sentence; the rows as a request keeps them
     GVC_NEAR.exact(typed, row, readings) → the same home by the exact rule, towns aside: left to the exact checks

   What is near
     - The number: any number a name may start its address with ("Smith - 565 WEA 3G", "12, 14 Oak St", "12-14 Oak St" holds 12, 13 and 14).
     - The street: any word of it in common, give or take a letter or a space, or its initials ("WEA"). The kind of street (Ave, Ln), a side (East),
       a state and "New Jersey" never count, so "304 Union Ave" is near "304 Union Ln". A numbered street is near only its own number.
     - The unit: with the street near, two units that are clearly different ("3G" and "12B", House 1 and House 2) are not near. A unit on one side
       only is. With the street not near, the same unit still is ("565 Westend - 3G" and a shorthand nobody has listed).
     - The town never counts: a town is the part most often typed another way, and the page shows it.

   Loads in the browser (after address-aliases.js) and in Node. node scripts/near-rate.js <backup folder> says how often it asks without need.
   ============================================================ */
(function (global, factory) {
  'use strict';
  var api = factory(global);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else global.GVC_NEAR = api;
})(typeof window !== 'undefined' ? window : globalThis, function (global) {
  'use strict';
  var inNode = typeof module === 'object' && module.exports && typeof require === 'function';
  function A() { return inNode ? require('./address-aliases.js') : global.GVC_ADDR; }
  function set(s) { var o = {}; s.split(' ').forEach(function (w) { o[w] = 1; }); return o; }
  function has(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }

  /* words that never make two streets alike */
  var TYPES = set('STREET ST AVENUE AVE AV BOULEVARD BLVD DRIVE DR LANE LN ROAD RD PLACE PL COURT CT TERRACE TER TERR PARKWAY PKWY PKY SQUARE SQ CIRCLE CIR TRAIL TRL WAY WY ROUTE RT RTE HIGHWAY HWY TURNPIKE TPKE PIKE PLAZA PLZ LOOP RUN ROW PATH WALK ALLEY STR STRET AVENEU LANES');
  var PLAIN = set('NORTH SOUTH EAST WEST N S E W NE NW SE SW NY NJ FL NYC NEW YORK JERSEY FLORIDA STATE COUNTY US USA THE OF AT AND A AN IN ON FOR SALE RENT RENTAL LISTING PITCH DUPLICATE OLD COPY TBD');
  /* the word after one of these is a unit's or a lot's, whatever it looks like */
  var MARK = set('APT APARTMENT UNIT SUITE STE RESIDENCE RES FLOOR FL HOUSE HOME LOT NO NUMBER');
  var HOUSE = set('HOUSE HOME LOT');
  var WORD_UNIT = /^(?:L?PH[A-Z]?\d{0,2}[A-Z]?|TH\d{0,2}[A-Z]?|GARDEN|MAISONETTE|DUPLEX|TRIPLEX|PARLOU?R|BASEMENT|CELLAR|GROUND|STUDIO|COTTAGE|REAR|FRONT)$/;

  /* numbers in words: "Twelve Oak St", "Five Sixty Five West End", "Route Thirty Five"; one before an ordinal ("Twenty Third") is left for the street list */
  var ONES = 'ZERO ONE TWO THREE FOUR FIVE SIX SEVEN EIGHT NINE TEN ELEVEN TWELVE THIRTEEN FOURTEEN FIFTEEN SIXTEEN SEVENTEEN EIGHTEEN NINETEEN'.split(' '), TENS = '0 0 TWENTY THIRTY FORTY FIFTY SIXTY SEVENTY EIGHTY NINETY'.split(' ');
  var ORD = '(?:FIRST|SECOND|THIRD|FOURTH|FIFTH|SIXTH|SEVENTH|EIGHTH|NINTH)', WORDS = ONES.concat(TENS.slice(2)).join('|');
  var COUNT = new RegExp('\\b(?:' + WORDS + ')(?:[\\s-]+(?:AND[\\s-]+)?(?:HUNDRED|' + WORDS + '))*\\b(?![\\s-]+' + ORD + '\\b)', 'g');
  function counted(s) {
    var out = '', w = split(s).filter(function (x) { return x !== 'AND'; });
    for (var i = 0; i < w.length; i++) {
      var t = TENS.indexOf(w[i]), o = ONES.indexOf(w[i]), n = t > 1 ? t * 10 : o;
      if (w[i] === 'HUNDRED') { if (i === w.length - 1) out += '00'; else if (TENS.indexOf(w[i + 1]) < 2 && ONES.indexOf(w[i + 1]) < 10) out += '0'; continue; }
      if (t > 1 && ONES.indexOf(w[i + 1]) > 0 && ONES.indexOf(w[i + 1]) < 10) n += ONES.indexOf(w[++i]);
      out += n;
    }
    return out;
  }

  var NTH = ['FIRST', 'SECOND', 'THIRD', 'FOURTH', 'FIFTH', 'SIXTH', 'SEVENTH', 'EIGHTH', 'NINTH', 'TENTH'];
  function plain(s) {
    s = String(s == null ? '' : s).replace(/\u00bd/g, ' 1/2');
    if (s.normalize) s = s.normalize('NFKD');
    s = s.replace(/[\u0300-\u036f\u00AD\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFE0E\uFE0F\uFEFF]/g, '').toUpperCase().replace(/['\u2018\u2019\u02BC`\u00B4]/g, '')
      .replace(/\bPENT\s*-?\s*HOUSE\b/g, 'PH').replace(/\bTOWN\s*-?\s*HOUSE\b/g, 'TH').replace(/\bN\.\s?J\b\.?/g, 'NJ').replace(/\bN\.\s?Y\b\.?/g, 'NY')
      .replace(/\bA\s*-?\s*1\s*-?\s*A\b/g, 'AONEA')   // the road A1A is a name, not a unit
      .replace(/\b(TWENTY|THIRTY|FORTY|FIFTY|SIXTY|SEVENTY|EIGHTY|NINETY)(FIRST|SECOND|THIRD|FOURTH|FIFTH|SIXTH|SEVENTH|EIGHTH|NINTH)\b/g, '$1 $2').replace(COUNT, counted)
      .replace(/\b(\d+)(?:\s*[-\s]\s*1\s*\/\s*2|\.5|\s+HALF)(?![A-Z0-9])/g, '$1')   // "12 1/2" is asked about as 12
      .replace(/\b[A-Z](?:\.\s?|\s)(?:[A-Z](?:\.\s?|\s))*[A-Z]\b\.?/g, function (w) { return w.replace(/[.\s]+/g, '') + ' '; })   // "C.P.W.", "W E A"
      .replace(/^([^A-Z0-9]*\d.*[A-Z].*\s[-\u2013]\s*)(\d{1,4}[A-Z]?)(?=\s*(?:\(.*)?$)/, '$1UNIT $2')   // "565 West End Ave - 1202"
      .replace(/\bB[\s-]?WAY\b/g, 'BROADWAY').replace(/\bPK\b/g, 'PARK').replace(/\bATL\b/g, 'ATLANTIC').replace(/\bUS\s*-?\s*(\d+)\b/g, 'ROUTE $1')
      .replace(/\b(\d+)(NE|NW|SE|SW|[EWNS])(\d{1,3})(?:ST|ND|RD|TH)?\b/g, '$1 $2$3').replace(/\b(NE|NW|SE|SW)(\d{1,3})\b/g, '$1 $2').replace(/\b(APT|APARTMENT|UNIT|SUITE|STE|WEA|CPW|PAS|RSB|[A-Z]{3,}A)(\d+[A-Z]?)\b/g, '$1 $2')   // "118E65", "APT3G", "WEA3G"
      .replace(/\b(?:BLDG|BUILDING|TOWER)\s*([A-Z])[\s,]*(?:UNIT|APT|#|NO\.?|-)*\s*(\d+)\b/g, 'UNIT $1$2').replace(/\b(?:WHOLE|ENTIRE)\s+HOUSE\b/g, 'TH')
      .replace(/\b(?:GARDENS?|GDN|GROUND|GRND)\b(?=[\s,]*(?:$|[()\/&+-]|FL|APT|UNIT|LEVEL|DUPLEX))/g, 'GARDEN').replace(/\bPARLOU?R\b/g, 'PARLOR').replace(/\bMAIS\b/g, 'MAISONETTE');
    // "Third Floor G", "3rd Fl G" and "3 Floor G" are 3G
    return s.replace(/\b(FIRST|SECOND|THIRD|FOURTH|FIFTH|SIXTH|SEVENTH|EIGHTH|NINTH|TENTH)(?=\s+FL)/g, function (w) { return String(NTH.indexOf(w) + 1); }).replace(/\b(\d{1,2})(?:ST|ND|RD|TH)?\s*(?:FLOOR|FLR|FL)\.?[\s,-]*([A-Z])\b/g, '$1$2');
  }
  function split(s) { return s.replace(/[^A-Z0-9]+/g, ' ').trim().split(' ').filter(Boolean); }

  /* ---------- units ---------- */
  /* one part of a unit as it is compared: "E18" is "18E", "03G" is "3G", a zero for the letter O and a one for I are read alike */
  function part(w) {
    var m = /^0*(\d+)([A-Z]{1,2})$/.exec(w) || null, r = /^([A-Z]{1,2})0*(\d+)$/.exec(w);
    if (!m && r && r[1] !== 'PH' && r[1] !== 'TH') m = [0, r[2], r[1]];
    if (m) return m[1] + m[2].replace(/O/g, '0').replace(/[IL]/g, '1');
    return /^\d+$/.test(w) ? w.replace(/^0+(?=\d)/, '') : w.replace(/0/g, 'O');
  }
  /* the parts of a unit: "18-19E", "18E & 19E", "18/19E" and "1819E" all hold 18E and 19E; words that aren't a unit's ("Smith", "East") are left out.
     loose: a name's own words, where a lone letter or number may be anything */
  function unitParts(s, loose) {
    var w = split(plain(s)), out = {}, put = function (x) { out[part(x)] = 1; };
    w.forEach(function (x, i) {
      var next = w[i + 1] || '', prev = w[i - 1] || '', ord = /^(\d+)(?:ST|ND|RD|TH)$/.exec(x), g;
      if (has(HOUSE, prev) && /^\d{1,3}$/.test(x)) { out['HOUSE' + +x] = 1; out[+x] = 1; return; }
      if (/^H\d$/.test(x)) out['HOUSE' + x.charAt(1)] = 1;
      if ((g = /^PH-?(\d{1,2})([A-Z]?)$/.exec(x))) { out['PH' + g[1]] = 1; if (g[2]) put(g[1] + g[2]); }   // "PH19A" is said "19A" and "PH19" too
      if ((g = /^TH(\d{1,2})$/.exec(x))) out[+g[1]] = 1;
      if (x === 'GARDEN' && !loose) out['1'] = 1;
      if (x === 'PARLOR' && !loose) out['2'] = 1;
      if ((g = /^(\d{1,2})([A-Z])([A-Z])$/.exec(x)) && g[3].charCodeAt(0) === g[2].charCodeAt(0) + 1) { put(g[1] + g[2]); put(g[1] + g[3]); }   // "18GH"
      if (ord) { if (!loose || /^(?:FL|FLOOR)$/.test(next)) put(ord[1]); return; }
      if (/^(?:P|T)HS?$/.test(x) && !/^[A-Z0-9]{1,3}$/.test(next)) { out[x.slice(0, 2)] = 1; return; }
      if (/^\d{1,2}FL$/.test(x)) { put(x.slice(0, -2)); return; }
      if ((x === 'PH' || x === 'TH') && /^[A-Z0-9]{1,3}$/.test(next)) { put(x + next); return; }
      if (WORD_UNIT.test(x)) { put(x); return; }
      if ((g = /^(\d{1,2})(\d{1,2})([A-Z])$/.exec(x)) && x.length >= 4 && +g[2] === +g[1] + 1) { put(g[1] + g[3]); put(g[2] + g[3]); put(x); return; }
      if (/^\d{1,4}[A-Z]{1,2}$/.test(x) || /^[A-Z]{1,2}\d{1,4}$/.test(x)) {
        put(x);
        g = /^(\d+)([A-Z])$/.exec(x); if (g && /^\d{1,2}$/.test(prev)) put(prev + g[2]);   // "18/19E"
        return;
      }
      if (/^\d{1,4}$/.test(x) && /^[A-Z]$/.test(next)) { put(x + next); if (!loose) put(x); return; }   // "18 E"
      if (/^[A-Z]$/.test(x) && /^\d{1,4}$/.test(prev)) return;
      if (/^\d{1,4}$/.test(x) || /^[A-Z]$/.test(x)) { if (!loose || has(MARK, prev)) put(x); }
    });
    return out;
  }
  /* one in common. "PH" alone may be any of a building's penthouses, so it meets PHA; PHA and PHB don't meet */
  function bare(a, b) { return ['PH', 'TH'].some(function (w) { return has(a, w) && Object.keys(b).some(function (k) { return k.indexOf(w) === 0; }); }); }
  function meet(a, b) { return Object.keys(a).some(function (k) { return has(b, k); }) || bare(a, b) || bare(b, a); }
  function none(o) { return !Object.keys(o).length; }
  function unitNear(a, b) { var x = unitParts(a), y = unitParts(b), k = split(plain(a)).join(''); return meet(x, y) || (!!k && k === split(plain(b)).join('')); }

  /* ---------- a name read as every address it may hold ---------- */
  function covers(lo, hi) {
    if (hi === undefined) return [lo, lo];
    var h = hi; if (+h < +lo && h.length < lo.length) h = lo.slice(0, -h.length) + h;
    return +h >= +lo && +h - +lo <= 30 ? [+lo, +h] : null;
  }
  /* → [{ numbers: [[lo, hi]], words, road (its number), run (the words as one), units }] */
  function reads(x) {
    var text = x.text !== undefined ? x.text : x.address, own = x.text === undefined ? unitParts(x.unit) : {}, s = plain(text), out = [], re = /(^|[^A-Z0-9])(\d+)(?=[A-Z]?(?![A-Z0-9])|(?!ST\b|ND\b|RD\b|TH\b)[A-Z]{3,})([A-Z](?![A-Z0-9]))?/g, m, past = 0;
    if ((m = /\b(?:BLDG|BUILDING|TOWER)\s*([A-Z])\s*$/.exec(s))) Object.keys(own).forEach(function (k) { if (/^\d+$/.test(k)) own[m[1] + k] = own[k + m[1]] = 1; });   // "Tower B", its unit typed apart
    while ((m = re.exec(s))) {
      var at = m.index + m[1].length, rest = s.slice(at + m[2].length + (m[3] || '').length), numbers = [[+m[2], +m[2]]], j;
      if (at < past) continue;
      // "12-14 Oak St", "12, 14 Oak St", "12 + 14 Oak St", "12 and 14 Oak St"
      while ((j = /^\s*(-|[\u2010-\u2015]|TO\b|,|\+|&|\/|AND\b)\s*(\d+)[A-Z]?(?=\s+[A-Z0-9]*[A-Z])/.exec(rest))) {
        var c = /^(?:-|[\u2010-\u2015]|TO)$/.test(j[1]) ? covers(m[2], j[2]) : null;
        numbers.push(c || [+j[2], +j[2]]); if (j[1] === '-') numbers.push([+(m[2] + j[2]), +(m[2] + j[2])]); rest = rest.slice(j[0].length); past = s.length - rest.length;
      }
      var r = street(rest); if (!r) continue;
      r.numbers = numbers; Object.keys(own).forEach(function (k) { r.units[k] = 1; });
      out.push(r);
    }
    // a name with its number last, or with none: "Maple Ave 12", "WEA 565 3G", "WEA 3G"
    if (x.text !== undefined && !/^[^A-Z0-9]*\d/.test(s)) {
      var any = /(^|[^A-Z0-9#])(\d{1,5})(?![A-Z0-9])/g, hit = false;
      while ((m = any.exec(s))) { var b = street(s.slice(0, m.index)); if (!b) continue; hit = true; b.numbers = [[+m[2], +m[2]]]; b.units = Object.assign(b.units, unitParts(s.slice(m.index + m[0].length))); out.push(b); }
      if (!hit && !out.length && (b = street(s))) { b.numbers = null; out.push(b); }
    }
    return out;
  }
  function street(rest) {
    // spelled out and shorthand alike, by the one list of them ("E71", "WEA", "Fifty-Seventh", "Rt. 35")
    var w = split(A().full('1 ' + rest.replace(/[\u2010-\u2015\/&+:;|()\[\]_-]+/g, ' ')).toUpperCase()).slice(1), words = [], road = '', nums = {}, g, way = /\b(?:ROUTE|RTE?|HIGHWAY|HWY|HIWAY)\s*#?\s*\d|\bAONEA\b/.test(rest), units = unitParts(rest, true), lone = '';
    w.forEach(function (x, i) {
      var prev = w[i - 1] || '', next = w[i + 1] || '';
      if (has(MARK, prev) && /^[A-Z]?\d*[A-Z]?$/.test(x)) return;
      if (/^\d{2,}$/.test(x)) nums[+x] = 1;
      if (/^\d+$/.test(x)) { if (!road && (!words.length || prev === 'ROUTE')) { road = String(+x); if (next === '' || has(TYPES, next) || /\D/.test(next)) return; } return; }
      if (!road && !words.length && (g = /^(\d{1,3})[A-Z]{1,2}$/.exec(x)) && has(TYPES, next)) { road = String(+g[1]); return; }   // "5h Ct", "2ns Ave"
      if (/\d/.test(x)) return;
      if (!road && !words.length && x.length >= 4 && has(TYPES, next)) { var nth = NTH.findIndex(function (n) { return n.charAt(0) === x.charAt(0) && apart(n, x, 1) <= 1; }); if (nth !== -1) { road = String(nth + 1); return; } }   // "Fith Ct"
      if (x.length === 1) { if (prev === 'AVENUE' && !words.length && !road) lone = x; return; }
      if (has(TYPES, x) || has(PLAIN, x) || has(MARK, x)) return;
      if (WORD_UNIT.test(x) && words.length + (road ? 1 : 0)) return;
      words.push(x);
      if ((g = /^([A-Z]{3,})(?:RD|ROAD|AVE|LN|LANE|DR|CT|COURT|BLVD|STREET|AVENUE|DRIVE)$/.exec(x))) words.push(g[1]);   // "BayRd"
    });
    if (lone) words.push('AVENUE' + lone);
    if (!words.length && !road) return null;
    if (road) ['', 'E', 'W', 'N', 'S'].forEach(function (d) { delete units[road + d]; });   // "E57" is the street, never unit 57E
    return { way: way, typed: w.some(function (x) { return has(TYPES, x); }), words: words, road: road, nums: nums, units: units, all: w.filter(function (x) { return !/\d/.test(x) && x.length > 1; }), run: words.join('') };
  }

  /* ---------- near ---------- */
  /* how many letters apart, a swap counting one; stops counting past `most` */
  function apart(a, b, most) {
    if (Math.abs(a.length - b.length) > most) return most + 1;
    var p = null, q = [], i, j;
    for (j = 0; j <= b.length; j++) q[j] = j;
    for (i = 1; i <= a.length; i++) {
      var r = [i];
      for (j = 1; j <= b.length; j++) {
        r[j] = Math.min(q[j] + 1, r[j - 1] + 1, q[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if (p && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) r[j] = Math.min(r[j], p[j - 2] + 1);
      }
      p = q; q = r;
    }
    return q[b.length];
  }
  /* "Ocn" for Ocean, "Mtn" for Mountain: the same first and last letter, and every letter between in order ("Rvrsd", with no vowel in it, may leave its end off) */
  function short(a, b) { var k = 0; if (a.length >= b.length || a.charAt(0) !== b.charAt(0) || (a.slice(-1) !== b.slice(-1) && !/^[^AEIOUY]{4,}$/.test(a))) return false; for (var i = 0; i < b.length && k < a.length; i++) if (b.charAt(i) === a.charAt(k)) k++; return k === a.length; }
  function alike(a, b) {
    if (a === b) return true;
    var n = Math.min(a.length, b.length);
    if (n >= 4 && (a.indexOf(b) === 0 || b.indexOf(a) === 0)) return true;   // "Spring" and "Springs", "Lex" is listed
    if (n >= 6 && a.slice(0, 6) === b.slice(0, 6)) return true;   // "Bradley" and "Bradleigh"
    if (n >= 3 && (short(a, b) || short(b, a))) return true;
    return n >= 2 && Math.max(a.length, b.length) >= 3 && apart(a, b, n >= 7 ? 2 : 1) <= (n >= 7 ? 2 : 1);
  }
  function first(all) { return all.map(function (w) { return w.charAt(0); }).join(''); }
  function streetNear(x, y) {
    if (x.road && y.road && x.road === y.road) return true;
    if (x.way !== y.way && !(x.way ? y : x).road) return true;   // a shore road goes by its name and its number: Route 36 is Ocean Ave, A1A is Ocean Blvd
    if (Object.keys(x.nums).some(function (n) { return has(y.nums, n); })) return true;   // "Hiway 35" and "Route 35", whatever the road is called
    if (!x.words.length || !y.words.length) return false;
    if (x.words.some(function (a) { return y.words.some(function (b) { return alike(a, b); }); })) return true;
    // a space put in or left out: "Westend", "Sea Bright"
    var xr = x.all.join(''), yr = y.all.join('');
    if (x.words.some(function (a) { return a.length >= 5 && yr.indexOf(a) !== -1; }) || y.words.some(function (b) { return b.length >= 5 && xr.indexOf(b) !== -1; })) return true;
    if (Math.min(x.run.length, y.run.length) >= 5 && alike(x.run, y.run)) return true;
    // its initials, a shorthand nobody has listed: "RSB" for Riverside Boulevard is one word's two letters, so only the plain sort
    var ini = function (p, q) { return p.words.some(function (a) { return a.length >= 2 && a.length <= 4 && a === first(q.all).slice(0, a.length) && q.all.length >= a.length; }); };
    return ini(x, y) || ini(y, x);
  }
  function list(x) { return Array.isArray(x) ? x : [x]; }
  function near(typed, held) {
    var a = [].concat.apply([], list(typed).map(reads)), b = [].concat.apply([], list(held).map(reads));
    var units = {}; b.forEach(function (y) { Object.keys(y.units).forEach(function (k) { units[k] = 1; }); });
    return a.some(function (x) { return b.some(function (y) {
      if (!y.numbers) return streetNear(x, y) && meet(x.units, units);   // a name with no house number at all ("WEA 3G")
      if (!x.numbers.some(function (n) { return y.numbers.some(function (k) { return n[0] <= k[1] && k[0] <= n[1]; }); })) return false;
      var same = meet(x.units, units);
      // the same unit at the same number of two streets written out in full is two homes ("100 Park Ave 5A" and "100 Barclay St 5A"); a street in short may be any
      return streetNear(x, y) ? same || none(x.units) || none(units) : same && !(x.typed && y.typed) && !(x.road && y.road);
    }); });
  }
  function among(typed, rows) {
    var seen = {};
    return (rows || []).filter(function (r) { if (has(seen, r.key) || !near(typed, r.names)) return false; seen[r.key] = 1; return true; });
  }

  /* ---------- what we have, as `among` takes it ---------- */
  function listing(p) {
    var c = p.core || p, sort = p.stage === undefined && p.outcome !== undefined ? 'pitch' : 'listing';
    return { key: key(sort, p.id), sort: sort, id: p.id, slug: p.slug, label: p.label || c.address, names: (c.address ? [{ address: c.address, unit: c.unit }] : []).concat(p.label ? [{ text: p.label }] : []), row: p };
  }
  function dev(d, streets) { return { key: key('dev', d.id), sort: 'dev', id: d.id, slug: d.slug, label: d.label, names: (streets || []).concat(d.label || []).map(function (s) { return { text: s }; }), row: d }; }
  function task(t) { return { key: key('task', t.gid), sort: 'task', gid: String(t.gid), label: t.name, names: [{ text: t.name }], row: t }; }
  function line(l) { return { key: key('line', l.asana_gid), sort: 'line', gid: String(l.asana_gid), label: l.name, names: [{ text: l.name }], row: l }; }
  function folder(path, name) { return { key: key('folder', path), sort: 'folder', path: path, label: path, names: [{ text: name }] }; }
  /* the same home by the exact rule, whatever its town: that is for the exact checks, never asked about here. readings: GVC_FOLDER_REQUEST's */
  function exact(typed, row, readings) {
    var c = row.core || row, of = readings || function (h) { return [h]; }, a = of(typed), n = c.unit ? { street: c.address || row.label, unit: c.unit } : A().splitName(c.address || row.label || ''), b = of({ address: n.street, unit: n.unit });
    return b.some(function (y) { return !!y.address && a.some(function (x) { return A().sameStreet(x.address, y.address) && A().unitKey(x.unit) === A().unitKey(y.unit); }); });
  }

  /* everything we have that is near what was typed and isn't it by the exact rule, which has checks of its own. The one question both forms and the
     desktop app ask, each of what it can read.
       typed  { address, unit, town }
       d      { props, pitches, devs, lines, tasks }: rows as the database gives them, each list may be missing
       o      { market, state (its name, as a task says it), dev (a development is being started, not a home), own (that development's id, when it is
                there already), covers (a task by the home's exact name that the caller's own check takes or stops at; without one: it says whose it is and sale or rent), readings (GVC_FOLDER_REQUEST's), streetsOf (GVC_DEV_START's), sameTown (GVC_PLACES's) }
     Left out: our own purchases, a buyer's or a tenant's deal (its name can be a client's), a task that is a listing here (the listing is asked
     about) or that was told to be ignored, a pipeline line that has a development, the building a unit is typed in, and a finished development at the address of a home */
  var OURS = /^(?:list side|list \(direct\)|direct|both sides|landlord)$/i;
  function found(typed, d, o) {
    var here = function (x) { return !x.market || x.market === o.market; }, num = /^\s*\d/;
    var is = function (x) { var c = x.core || x; return A().sameStreet(c.address || x.label || '', typed.address); };
    var known = function (x) { var c = x.core || x; return o.dev ? is(x) && o.sameTown(c.city, typed.town) : exact(typed, x, o.readings); };
    var rows = (d.props || []).filter(function (p) { return here(p) && p.side !== 'buy' && !known(p) && !(o.own && p.dev_project_id === o.own); }).map(listing);
    rows = rows.concat((d.pitches || []).filter(function (p) { return here(p) && !known(p); }).map(function (p) { return Object.assign(listing(p), { key: key('pitch', p.id), sort: 'pitch' }); }));
    rows = rows.concat((d.devs || []).filter(function (v) { return here(v) && v.id !== o.own; }).map(function (v) { return dev(v, o.streetsOf(v)); }).filter(function (r) {
      // a finished development's home may be listed again as any other is
      if (!o.dev && (r.row.archived_at || (r.row.status && r.row.status !== 'active')) && r.names.some(function (n) { return A().sameStreet(n.text, typed.address); })) return false;
      return o.dev || !typed.unit || (r.row.facts || {}).kind !== 'multi' || !r.names.some(function (n) { return A().sameStreet(n.text, typed.address); });
    }));
    rows = rows.concat((d.lines || []).filter(function (l) { return l.state === o.market && !l.gone_at && !l.dev_project_id; }).map(line));
    rows = rows.concat((d.tasks || []).filter(function (t) {
      var f = t.fields || {}, side = t.side !== undefined ? t.side : f['Deal Side'], state = t.state !== undefined ? t.state : f['\uD83D\uDCCD State'];
      if (t.completed_at || t.completed || /graveyard|complete|post-closing|\b(?:sold|closed|rented)\b/i.test(String(t.section || '').replace(/incomplete/i, ''))) return false;   // that one is over: a home that comes back gets a task of its own
      return !t.property_id && !t.pitch_id && !t.ignored && !/^\s*\[duplicate\]/i.test(t.name) && (!side || OURS.test(String(side).trim())) && (!state || !o.state || state === o.state) &&
        (o.dev || !num.test(t.name) || !exact(typed, { address: t.name }, o.readings) || !(o.covers ? o.covers(t) : side && (t.rent !== undefined ? t.rent : f['Sale/Rent'])));   // one that doesn't start with its number, or says too little, is missed by the exact check
    }).map(task));
    return among([typed], rows);
  }
  /* what one of them is, for a person: its name, and what it is */
  var WHAT = { listing: 'a listing', pitch: 'a pitch', dev: 'a development', line: 'a line in the pipeline', task: 'a task in Asana', folder: 'a folder in Drive', project: 'a project in Asana' };
  function word(r) { return String(r.label || '').replace(/\s+/g, ' ').trim() + ', ' + (WHAT[r.sort] || 'here already'); }
  /* the desktop app's stop, for a page that can't ask: it names what was found. more: what to do, when it isn't the usual; made: what was. kept: the same, short enough to keep on the request */
  function say(list, more, made) { return 'This may be here already: ' + list.slice(0, 3).map(word).join('; ') + (list.length > 3 ? '; and ' + (list.length - 3) + ' more' : '') + '. ' + (made || 'Nothing was made.') + ' ' + (more || 'If yours is a different one, say so on the page and start it again.'); }
  function kept(list) { return list.slice(0, MOST).map(function (r) { var k = { key: r.key, sort: r.sort, label: String(r.label || '').slice(0, 200) }; if (r.slug) k.slug = r.slug; if (r.same) k.same = true; return k; }); }

  /* ---------- the answers ---------- */
  var SORTS = /^(?:listing|task|dev|line|folder|pitch|project):\S/, MOST = 40;
  function key(sort, id) { return sort + ':' + String(id).replace(/\s+/g, ' ').trim(); }
  function answers(l) { return (Array.isArray(l) ? l : []).map(String).filter(function (k, i, all) { return SORTS.test(k) && k.length <= 400 && all.indexOf(k) === i; }).slice(-MOST); }
  function left(found, said) { var l = answers(said).map(function (k) { return k.toLowerCase(); }); return (found || []).filter(function (r) { return l.indexOf(r.key.toLowerCase()) === -1; }); }

  return { near: near, among: among, listing: listing, dev: dev, task: task, line: line, folder: folder, exact: exact, found: found, word: word, say: say, kept: kept, unitNear: unitNear, key: key, answers: answers, left: left, MOST: MOST, _reads: reads };
});
