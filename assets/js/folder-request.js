/* ============================================================
   FOLDER REQUEST — what the job page, the Add a property page and the Errors page
   share when they ask the desktop helper to make a property's Drive folder
   (stage 9, migration 0033 folder_requests).

     Who may ask is GVC_SEES.can(who, 'folders') (who-sees.js: owner, admins and ops, an ops manager in their own markets; never
     an agent or marketing; the database's may_ask_folder_for() says the same). Nothing here tests a role.
     GVC_FOLDER_REQUEST.tidy(s)            → the text trimmed, runs of spaces made one
     GVC_FOLDER_REQUEST.rowOf({ market, type, address, unit, town, propertyId, startListing, pointPerson, pitch, pitchOn, fresh, differentFrom, sameFolder })
                                           → the folder_requests row to insert, every text tidied the same way
                                             everywhere (the database's one-open-ask-per-place index compares the
                                             strings, so the scan, the Errors line and the page must agree).
                                             start_listing and point_person (migration 0044) are on the row only
                                             for startListing with a point person and no propertyId; every other
                                             row is the one it always was. fresh_folder (0049) is on it only for `fresh`
                                             with a propertyId: a clean year folder for a listing already here
     GVC_FOLDER_REQUEST.homeTyped({ address, unit, town }) → the same home however it was typed: a unit written in the
                                             address ("435 E57 #12B", "435 E57, Apt 12B") is taken out of it, by GVC_ADDR.splitName.
                                             clash: that unit, when the Unit box holds another one. townClash: the address's town, when the Town box holds another. maybe: { address, unit } when the
                                             address only may end in one ("435 E57 12B"): the page asks, and nothing here decides
     GVC_FOLDER_REQUEST.readings(home)     → the homes that address could be: itself, and `maybe`. A listing is already here when
                                             any reading of the one is any reading of the other, or a second one is started
     GVC_FOLDER_REQUEST.fits({ market, type, unit, town }, folder) → where a home's folder sits (its last year folder
                                             aside): 'ok' under this market's folder for the type, exactly as deep as one
                                             home's and, given a town, not under another town's; 'other' under New Jersey's folder for the other type; else 'no'.
                                             The page and the desktop app both ask it before a fresh folder (D166)
     GVC_FOLDER_REQUEST.onThisYears(row, year) → is the listing already on a year folder of its own kind and that year
     GVC_FOLDER_REQUEST.nyYear(when)       → the New York year of an instant (now with none)
     GVC_FOLDER_REQUEST.lapsed(req, now)   → a request still waiting, with nothing begun, after the New York day it was asked on and two hours at least:
                                             never carried out (tooLate is the clock alone, lapsedSay what is said)
     GVC_FOLDER_REQUEST.STATES             → the request's states in plain words

   Start a listing (R6, part 1). The page's switch is one sync_state row, kind START_KIND, whose detail names the
   markets it is on for: "on:NYC" or "on:NYC,NJ" (sync_state has no other place for them). Both ends use these:
     GVC_FOLDER_REQUEST.startWord(markets)       → that detail, known markets only in markets.js order, or null for none
     GVC_FOLDER_REQUEST.startMarkets(row, now)   → the markets a sync_state row is on for: [] unless it is ok, says
                                                   on and was checked within START_FRESH_MS (15 minutes), so a
                                                   stopped desktop app closes the form by itself
     GVC_FOLDER_REQUEST.STEPS                    → the three lines a listing ask moves through, in order
     GVC_FOLDER_REQUEST.stepStates(req)          → each line's state for a request: done, doing, wait or failed
     GVC_FOLDER_REQUEST.PITCH_KIND, isPitch(req), PITCH_STEPS, stepsOf(req) → a pitch ask (0072: pitch, pitch_on on a start_listing row): its own
                                                   switch row, and its two lines, as no folder is made. stepsOf gives either sort's lines
     GVC_FOLDER_REQUEST.LIVE_STAGES / CLOSED_STAGES → the stages a deal is open in, and the ones it is over in
                                                   (the stage check of migration 0025; a test holds them to it)
   The desktop app writes that sync_state row (asana-write.js, from start-listing.json; off with no file) beside the code that makes the task.

   No Drive, no network, no document. Loads in the browser and in Node (markets.js beside it).
   ============================================================ */
(function (global, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else global.GVC_FOLDER_REQUEST = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';
  var inNode = typeof module === 'object' && module.exports && typeof require === 'function';
  function mk() { return inNode ? require('./markets.js') : (typeof window !== 'undefined' ? window : globalThis).GVC_MARKETS; }

  // what a paste can carry unseen (zero-width and direction marks, soft hyphens) and emoji go: kept, the same home read as another one
  function tidy(s) { return String(s == null ? '' : s).replace(/[\u00AD\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFE0E\uFE0F\uFEFF]|\p{Extended_Pictographic}/gu, '').replace(/\s+/g, ' ').trim(); }

  function rowOf(o) {
    o = o || {};
    var row = { market: o.market, type: o.type === 'rental' ? 'rental' : 'resale', address: tidy(o.address), unit: tidy(o.unit) || null, town: tidy(o.town) || null };
    if ((o.differentFrom || []).length) row.different_from = o.differentFrom.slice(-40);   // what the person said this home isn't (near-home.js, 0108)
    if (o.sameFolder) row.same_folder = String(o.sameFolder);                    // and the folder they said is this home's
    if (o.propertyId) { row.property_id = o.propertyId; if (o.fresh === true) row.fresh_folder = true; }
    else if (o.startListing === true && tidy(o.pointPerson)) { row.start_listing = true; row.point_person = tidy(o.pointPerson); if (o.pitch === true) { row.pitch = true; if (o.pitchOn) row.pitch_on = String(o.pitchOn); } }
    return row;
  }

  function addr() { return inNode ? require('./address-aliases.js') : (typeof window !== 'undefined' ? window : globalThis).GVC_ADDR; }
  // units splitName reads as a town, because of the space in them: ", Residence 6A", ", 10th Floor", ", Penthouse B"
  var SPACED = /^(?:residence\s+(\S+)|(\d+(?:st|nd|rd|th)\s+fl(?:oor|\.)?|penthouse\s+\S+|ph\s+\S+))$/i, AFTER = /^(\d\S*\s+\S.*?)\s+(\d+(?:st|nd|rd|th)\s+fl(?:oor|\.)?|penthouse(?:\s+(?!(?:st|rd|ln|dr|ct|pl|ter|way|cir)$)[A-Z0-9]{1,3})?|ph\s+(?!(?:st|rd|ln|dr|ct|pl|ter|way|cir)$)[A-Z0-9]{1,3})$/i;   // the last: the same with no comma before it
  // a last word shaped like a unit, never an ordinal ("200 E 57th"), nor a road's own number ("123 Route 35N"); digits alone only after a street word
  var LAST = /^(\d\S*\s+\S.*?)\s+(\d{1,3}[A-Z]{1,2}|[PT]H[A-Z0-9]{0,3}|(?:PH|[A-Z])-[A-Z0-9]{1,4}|\d{1,4})$/i, ORDINAL = /^\d+(ST|ND|RD|TH)$/i, ROAD = /\b(route|rt|rte|highway|hwy|us|state|county|road no|(?:state|county)\s+(?:road|rd))\.?$/i;
  var STREET_WORD = /\b(st|street|ave|avenue|rd|road|ln|lane|dr|drive|ct|court|pl|place|blvd|boulevard|ter|terrace|way|cir|circle|pkwy|parkway|sq|square|plaza|plz|trail|trl|broadway)\.?(?:\s+(?:[nsew]|north|south|east|west))?$/i;
  // more that only may be a unit: "45 A" (a letter on its own, so after a street name only: "200 E 57 N" is a street), "5C East", "18/19E" or "18 & 19E" (two homes joined), "Garden"
  var APART = /^(\d\S*\s+\S.*?),?\s+#?(\d{1,3})\s+([A-Z])$/i, SIDE = /^(\d\S*\s+\S.*?),?\s+#?(\d{1,3}[A-Z]{1,2}\s+(?:east|west|north|south|front|rear))$/i;
  var JOINED = /^(\d\S*\s+\S.*?)\s+(\d{1,3}[A-Z]?(?:[\/-]|\s*&\s*|\s+and\s+)\d{1,3}[A-Z]{0,2})$/i, TWO = /&|\sand\s/i, GARDEN = /^(\d\S*\s+\S.*?)\s+(garden(?:\s+(?:apt|apartment|unit|level))?\.?)$/i, NUMBERED = /\d(?:st|nd|rd|th)?$/i;
  // a street's name may also end in its side or a letter: "Central Park West", "Avenue U", "Hudson Yards"
  var NAMED = /^\d\S*\s+(?:\S.*\s(?:east|west|north|south)|ave(?:nue)?\.?\s+[A-Z]|\S.*\syards)$/i;
  function aStreet(s) { return STREET_WORD.test(s) || NUMBERED.test(s) || NAMED.test(s); }
  function mayBe(s) {
    var m = APART.exec(s), out = function (street, unit) { street = street.replace(/\s+(?:(?:apt|apartment|unit|suite|ste)\b\.?\s*#?|#)$/i, ''); return ROAD.test(street) ? null : { address: street, unit: unit }; };   // "E57 Apt 5C East"
    if (m) return aStreet(m[1]) ? out(m[1], m[2] + m[3]) : null;
    if ((m = SIDE.exec(s))) return ORDINAL.test(m[2].split(' ')[0]) ? null : out(m[1], m[2]);
    if ((m = GARDEN.exec(s))) return aStreet(m[1]) ? out(m[1], m[2]) : null;
    m = JOINED.exec(s);
    if (!(m && TWO.test(m[2]) && !/\d(?:st|nd|rd|th)$/i.test(m[2]) && aStreet(m[1]))) m = LAST.exec(s) || m;
    if (m && /(?:&|\sand)$/i.test(m[1])) return null;   // the street can't end there: nothing is suggested
    return m && !ORDINAL.test(m[2]) && (/[A-Z]/i.test(m[2]) || STREET_WORD.test(m[1])) ? out(m[1], m[2]) : null;
  }
  /* an address pasted with its city, state and zip: they come off, and the city is the town where nobody typed one (never New York City's or
     Manhattan's own names, which are no town to the rule; the other boroughs are in Asana's City/Hood list, so they stay the town). A piece with a digit in it is a unit, so it always stays */
  var END = '(?:\\s*,?\\s*\\d{5}(?:-\\d{4})?)?(?:\\s*,?\\s*(?:USA|US|United States))?$';
  var CITY = new RegExp('^(\\d.*?\\S)\\s*,\\s*(new york(?: city)?|nyc|ny(?=\\s*,\\s*NY\\b)|manhattan|brooklyn|queens|(?:the )?bronx|staten island)(?:\\s*,?\\s*(?:NY|New York)\\.?)?' + END, 'i');
  var STATE = new RegExp('^(\\d.*?\\S)\\s*,\\s*([^,\\d]+?)\\s*,?\\s+(?:NY|NJ|FL|New Jersey|Florida)\\.?' + END, 'i');
  // "12 Elm St, NJ 07030" and "12 Elm St, Rumson 07760": a state or a zip on its own says no town
  var BARE = new RegExp('^(\\d.*?\\S)\\s*,\\s*(?:NY|NJ|FL|New Jersey|Florida)\\.?' + END, 'i'), ZIP = /^(\d[^,]*,.*?\S)\s*,?\s+\d{5}(?:-\d{4})?$/;
  // part of a building, so no town, whatever comes after it: "North Tower, NJ"
  var BUILT = /^the\s(?!villages$)|\b(?:towers?|building|bldg|wing|phase|residences|condominiums?|condos?)\b/i;
  var BOROUGHS = { brooklyn: 'Brooklyn', queens: 'Queens', bronx: 'Bronx', 'staten island': 'Staten Island' };
  // → { address, town }: what is left of it, and the town that came off its end
  function pasted(address) {
    var whole = address.replace(/[\s,;]+$/, ''), a = whole.replace(/\bN\.\s?([YJ])\b\.?(?=[\s,]*(?:\d{5}(?:-\d{4})?)?$)/i, 'N$1'), m = CITY.exec(a);   // "N.J."
    if (m) return { address: m[1], town: BOROUGHS[m[2].toLowerCase().replace(/^the /, '')] || '', borough: true, state: 'NYC' };
    m = STATE.exec(a);
    // "435 E57, PHB, NY 10022": what sits before the state is the unit, and no town was given
    if (m && (SPACED.test(m[2]) || BUILT.test(m[2]) || addr().splitName('1 Main St, ' + m[2]).unit)) return { address: m[1] + ', ' + m[2], town: '', state: stateOf(a) };
    // "435 E57, PH New York, NY": a unit is in it too, so it is no town; it stays as typed and is asked about
    if (m && UNIT_IN_TOWN.test(m[2])) return { address: whole, town: '', state: stateOf(a) };
    if (m) return { address: m[1], town: m[2], state: stateOf(a) };
    m = BARE.exec(a) || ZIP.exec(a);
    return { address: m ? m[1] : whole, town: '', state: m ? stateOf(a) : '' };
  }
  var UNIT_IN_TOWN = /^(?:[A-DF-MO-RT-VX-Z]|[LGUD]?PH[A-Z]{0,2}|TH(?!E\b)[A-Z]?|GF|apt|apartment|unit|suite|ste|residence|penthouse|townhouse|maisonette|duplex|triplex|studio|loft|rear|front|garden(?!\s+city\b)|cellar|basement|ground|floor|store|office|retail|commercial)\b|\s-|-\s/i;
  function stateOf(a) { var m = new RegExp('\\b(NY|NJ|FL|New Jersey|Florida)\\.?' + END, 'i').exec(a), s = m ? m[1].toUpperCase() : ''; return s === 'NY' ? 'NYC' : s === 'NEW JERSEY' ? 'NJ' : s === 'FLORIDA' ? 'FL' : s; }
  /* is what was read surely a street, and surely a unit? Only what is known to be one passes; anything else is asked about once on the page,
     and Yes is an answer. So a way of typing nobody thought of is a question, never a wrong home. → 'street', 'unit' or '' (known: the street was said to be one) */
  var KIND = 'st|street|ave|av|avenue|rd|road|ln|lane|dr|drive|ct|court|pl|place|blvd|boulevard|ter|terrace|way|cir|circle|pkwy|parkway|sq|square|plaza|plz|trail|trl|broadway|route|rte|rt|highway|hwy|row|walk|mews|alley|slip|loop|run|path|point|pt|crescent|cres|close|bowery|oval|turnpike|tpke|esplanade|promenade|causeway|concourse|expressway|expy';
  var HARD = KIND.slice(0, KIND.indexOf('|broadway')), KINDS = new RegExp('\\b(?:' + HARD + ')\\b', 'gi'), TAIL = new RegExp('\\b(?:' + KIND + ')\\.?(?:\\s+(?:[nsew]|north|south|east|west)\\.?)?$', 'i'), LAST_HARD = new RegExp('\\b(?:' + HARD + ')\\.?(?:\\s+(?:[nsew]|north|south|east|west)\\.?)?$', 'i'), NUMBER = /^\d+[A-Z]?(?:[-\/]\d+[A-Z]?)?(?:\s+1\/2)?\s+(\S.*)$/i;
  var SOFT = new RegExp('^(?:' + KIND.slice(KIND.indexOf('broadway')) + ')\\.?$', 'i');   // the words a street may end in that also sit inside a name ("Locust Point Rd")
  var SHORTS = /^(?:[ew]\.?\s?\d{1,3}(?:st|nd|rd|th)?|(?:east|west)\s+\d{1,3}(?:st|nd|rd|th)?|wea|cpw|cps|pas|rsd|eea|sps|ppw|(?:west end|east end|park|lexington|lex|madison|first|second|third|fifth|[1-9](?:st|nd|rd|th)?)(?:\s+av(?:e|enue)?\.?)?(?:\s+s(?:outh)?\.?)?|central park (?:west|south|north)|prospect park (?:west|south|southwest)|(?:sutton|gramercy)\s\S+(?:\s(?:north|south|east|west))?|hudson yards|avenue of the americas|ave(?:nue)?\.?\s+[A-Z]|(?:state |county )?(?:road|route|rt|rte|highway|hwy|us)\.?\s+\d+[A-Z]?(?:\s+[nsew])?)$/i;
  var UNITS = /^(?!(?:.*[\s-])?(?:NY|NJ|FL)$)(?:\d{1,4}[A-Z]{0,2}|[A-Z]{1,2}-?\d{0,4}[A-Z]?|(?:[LGU]?PH|TH|GF|DPH)(?:[\s-]?[A-Z0-9]{1,4}|[\s-](?:north|south|east|west))?|\d{1,3}[A-Z]{0,2}\s?[\/&-]\s?\d{0,3}[A-Z]{0,2}|\d+(?:st|nd|rd|th)(?:\s+fl(?:oor|\.)?)?|\d{1,2}\s?FL|(?:penthouse|townhouse|maisonette|duplex)(?:\s+[A-Z0-9]{1,3})?|garden(?:\s+(?:apt|apartment|unit|level))?|\d{1,3}[A-Z]{0,2}\s+(?:east|west|north|south|front|rear))$/i;
  function aSureStreet(s) {
    var m = NUMBER.exec(tidy(s).replace(/\s*\(\s*house\b[^)]*\)/i, '')), rest = m && m[1], kinds;
    if (!rest || /[,()#;:]|\s-\s|-$/.test(rest)) return false;
    if (SHORTS.test(rest)) return true;
    if (/^[ew]\d/i.test(rest)) return /^[ew]\d{1,3}(?:st|nd|rd|th)?\s+st(?:reet)?\.?$/i.test(rest);   // "E57 Sutton Place": E57 is a street by itself
    // one word for a street, at its end: with two ("55th St Sutton Place") the end may be a town. "St Marks Pl" and "Avenue Rd" begin with theirs
    kinds = rest.replace(new RegExp('^(?:' + KIND + ')\\b\\.?\\s+', 'i'), '').match(KINDS) || [];
    if (/\b(?:park|prospect park) (?:west|south|north|southwest)\b.*\s\S/i.test(rest)) return false;   // "Central Park West Sutton Place"
    // "Fifth Sutton Place": an avenue is named without its word, so a place after it may be the neighborhood
    if (/[\s-](?:pl|place|pt|point|sq|square)\.?$/i.test(rest) && rest.split(/[\s-]+/).some(function (w, i, all) { return i && i < all.length - 1 && (SHORTS.test(all.slice(0, i).join(' ')) || SOFT.test(all[i - 1])); })) return false;
    return TAIL.test(rest) && kinds.length === (LAST_HARD.test(rest) ? 1 : 0) && !/\bbroadway\b\s+(?![nsew]\b|north\b|south\b|east\b|west\b)\S/i.test(rest);   // "Locust Point Rd" has one, "Elm St Locust Point" one that isn't its end
  }
  function unsure(address, unit, known) { return !known && !aSureStreet(address) ? 'street' : unit && !UNITS.test(tidy(unit)) ? 'unit' : ''; }
  function twoTowns(said, town) { return !!said && !!town && !places().sameTown(said, town); }
  // "55th St \u2013 4A", "55th St-4A", "E55-4A": a dash of any length, with or without its spaces, is " - " (never the one inside a house number, "31-10")
  function plainDash(s) {
    return s.replace(/^(\d+)[\u2010-\u2015](?=\d)/, '$1-').replace(/\s*[\u2010-\u2015]\s*/g, ' - ').replace(/(\S)-(?=(?:apt|apartment|unit|suite|ste|ph|#)\b|#)/i, '$1 - ')
      .replace(/\b((?:st|street|ave|avenue|rd|road|ln|lane|dr|drive|ct|court|pl|place|blvd|boulevard|way|wea|cpw|cps|pas|rsd|eea|sps|ppw|[ew]\s?\d{1,3}(?:st|nd|rd|th)?)\.?(?:\s+[nsew])?)-(?=[A-Z0-9]{1,5}\b)/i, '$1 - ');
  }
  function plainUnit(u) { return u.replace(/^(?:(?:apt|apartment|unit|suite|ste|residence|no)\b\.?\s*#?|#)\s*(?=\S)/i, '').replace(/^\(\s*([^()]*?)\s*\)$/, '$1').replace(/[\s,;.]+$/, '').replace(/^[a-z]$/, function (x) { return x.toUpperCase(); }); }   // "Unit A", "#3G", "(3G)", "3G,", "b"
  // a unit's or a state's word still in what was read as the street: "30 E 85th St Maisonette A", "12 Elm St Rumson NJ". Nothing certain can be said of it, so it is asked about
  var HELD = /^\d\S*\s+\S.*?\s((?:(?:apt|apartment|unit|suite|ste|residence|maisonette|penthouse|ph|floor|fl|basement|cellar)\b|#).*)$/i, STATED = /^(\d\S*\s+\S.*?)\s+((?:NY|NJ|FL)(?:\s+\d{5}(?:-\d{4})?)?)$/i;
  var AFTER_STREET = /^\d\S*\s+(?:.*\s)?(?:st|street|ave|avenue|rd|road|ln|lane|dr|drive|ct|court|pl|place|blvd|boulevard|ter|terrace|way|cir|circle|pkwy|parkway)\.?\s+(?!of\s)(\S.*)$/i;
  function held(street) {
    var m = STATED.exec(street);
    if (m) { var t = AFTER_STREET.exec(street); return t ? t[1] : m[2]; }
    return (m = HELD.exec(street)) ? m[1] : '';
  }
  /* does the name Asana gets ("99 W13 - PH A") read back as this home? One that doesn't ("Rear Left", or more than the street in the address) the desktop app would refuse after the press */
  function readsBack(h) {
    if (leftIn(addr().splitName(h.address), h.address)) return false;
    if (!h.unit) return true;
    var s = addr().splitName(h.address + ' - ' + h.unit);
    return !!s.unit && addr().unitKey(s.unit) === addr().unitKey(h.unit) && addr().sameStreet(s.street, h.address);
  }
  // what an address still holds besides its street: "Oakhurst", "North Tower", "(House 1)"
  function leftIn(s, address) { return s.house ? /\(\s*house[^)]*\)/i.exec(address)[0] : s.town || ''; }
  /* what was typed, read as a street, a unit and a town. A town moves to the Town box only with its state or
     city after it. Whatever else follows the street may be a neighborhood, a tower or a building's name: then nothing
     is moved and nothing is left out. It stays as it was typed, and what follows the street is named in `extra`, which the page and the desktop
     app ask about. `mixed` says there is, or may be, a unit too, there or in its box, which a folder has to be asked about as well.
     → { address, unit, town, clash, townClash, extra, mixed, maybe, city } (city: a city or state came off its end; state: the market that state is) */
  function homeTyped(o) {
    o = o || {};
    var raw = tidy(o.address); if (o.type === 'rental') raw = raw.replace(/\s*\(\s*rental\s*\)/i, '');   // "99 W13 - 3G (Rental)", as Asana names one: the type says it
    var p = pasted(raw), typed = tidy(o.town), state = p.state || '';
    var out = { address: p.address, unit: plainUnit(tidy(o.unit)), town: typed || p.town, clash: '', townClash: '', extra: '', mixed: false, maybe: null, state: state, city: p.address !== raw.replace(/[\s,;]+$/, '') };
    var asTyped = function (x) { return Object.assign(out, { address: raw, town: typed, maybe: null }, x); };
    out.address = plainDash(out.address).replace(/\b(route|rte|rt|highway|hwy)(\.?)\s*#\s*(?=\d+(?:[NSEW])?(?![\w-]))/i, '$1$2 ')   // "1500 Route #35" is a road's number
      .replace(/\bresidence\b(?=\s+#?\d)/i, 'Apt').replace(/\b((?:apt|apartment|unit|suite|ste)\b\.?\s*#?|#)\s*(\d{1,4}|PH)\s+([A-Z])(?=\s*(?:,|$))/i, '$1 $2$3');   // "Apt 12 A"
    var s = addr().splitName(out.address.replace(/\bste\b\.?(?=\s*#?\s*\d)/i, 'Suite')), m, unit = s.unit, street = s.street, left = s.town;
    // two different towns: the page and the desktop app both ask for one. "Astoria, Queens" with Astoria typed is one
    if (twoTowns(p.town, typed) && (!p.borough || twoTowns(left || p.town, typed))) return asTyped({ townClash: p.town });
    if (s.house) { out.extra = leftIn(s, out.address); return out; }   // "12 Elm St (House 1)": its number is part of its name
    if (!unit && (m = SPACED.exec(left))) { unit = m[1] || m[2]; left = ''; }
    if (!unit && (m = AFTER.exec(street))) { street = m[1]; unit = m[2]; }
    unit = plainUnit(unit);   // "55th St - Apt 4A"
    if (unit && out.unit && addr().unitKey(out.unit) !== addr().unitKey(unit)) { out.clash = unit; return out; }
    var same = !!left && !!out.town && !twoTowns(left, out.town);   // the town said twice
    var rest = beyond(out.address, street, unit, same ? left : '');
    if (!rest && !(!unit && !out.unit && mayBe(street))) rest = held(street);
    if (rest) {
      if (!unit && !out.unit && (m = mayBe(out.address)) && !beyond(m.address, m.address.split(',')[0], '', '')) out.maybe = m;   // "301 W 57th St, 45 A"
      return out.maybe ? Object.assign(out, { extra: rest }) : asTyped({ extra: rest, mixed: !!(unit || out.unit || /[(\d]/.test(rest) || held(street)) });
    }
    out.address = street; out.unit = out.unit || unit;
    m = mayBe(out.address);
    if (!out.unit) out.maybe = m;
    else if (m && !unit && addr().unitKey(m.unit) === addr().unitKey(out.unit)) out.address = m.address;   // "12 Main St 4A" with 4A in its box
    return out;
  }
  // the words of an address that are in none of its street, its unit and its town: "North Tower", "Rear", "Brick - Unit 2"; '' when every word has its place
  function beyond(address, street, unit, town) {
    var words = function (t) { return String(t || '').toLowerCase().match(/[a-z0-9]+/g) || []; };
    var have = words(street).concat(words(unit), words(town)), spare = words(address).filter(function (w) { var i = have.indexOf(w); if (i !== -1) have.splice(i, 1); return i === -1; });
    spare = spare.filter(function (w) { return !unit || !/^(?:apt|apartment|unit|suite|ste|residence)$/.test(w); });
    if (!spare.length) return '';
    // said as it was typed: what follows the street, without the unit
    var tail = address.split(',').slice(1).map(tidy).filter(function (x) { var l = words(x); return l.some(function (w) { return spare.indexOf(w) !== -1; }); }).join(', ');
    return tail || address.slice(street.length).replace(/^[\s-]+/, '') || spare.join(' ');
  }
  // what to do about it, the same words on the page and from the desktop app. It never says only to take the words out: they may be the unit
  /* a house said by its number, wherever it was typed: "12 Elm St (House 2)", "12 Elm St - House 2", "House 2" or a bare "2" in Unit →
     { n, address: the street without it, said: the word was written }, else null. A bare number may be an apartment: only a place known to have houses tells */
  function houseOf(h) {
    var IN = /[\s,(-]*\bhouse\s*#?\s*(\d{1,2})\b\s*\)?\s*$/i, a = tidy(h && h.address), m = IN.exec(a), u = m ? null : /^(house\s*)?#?\s*(\d{1,2})$/i.exec(tidy(h && h.unit));
    return m ? { n: +m[1], address: a.slice(0, m.index), said: true } : u && a ? { n: +u[2], address: a, said: !!u[1] } : null;
  }
  function isHouse(extra) { return /^\(\s*house\b/i.test(extra || ''); }
  function extraSay(extra, town) {
    if (/\(\s*rental\s*\)/i.test(extra)) return 'The address says Rental. Choose Rental, or take (Rental) out.';
    if (/^(?:rear|front|commercial|retail|store|office|studio|cottage|carriage house)$/i.test(extra)) return 'Asana wouldn\'t read ' + extra + ' as a unit. If it has no other name, ask Matt.';
    return 'Only the street goes in the address, and ' + extra + ' isn\'t part of it. If it\'s the unit, put it in the Unit box.' + (town ? ' If it\'s the town, put it in the Town box.' : '') + ' If not, take it out.';
  }
  function readings(h) {
    var t = homeTyped(h), one = { address: t.address, unit: t.unit, town: t.town };
    return t.maybe ? [one, { address: t.maybe.address, unit: t.maybe.unit, town: t.town }] : [one];
  }

  function rules() { return inNode ? require('./drive-rules.js') : (typeof window !== 'undefined' ? window : globalThis).GVC_DRIVE_RULES; }
  function places() { return inNode ? require('./places.js') : (typeof window !== 'undefined' ? window : globalThis).GVC_PLACES; }
  /* is a part of a home's folder path named like paperwork? The home's own address is left out first ("12 Lease St"), and Deal is a town in New Jersey.
     path: the whole path the part is in; town: this part is the town's folder */
  function paperPart(part, path, town) { return !(town && /^deal$/i.test(tidy(part))) && rules().isPaperwork(part, rules().homeOf(path)); }
  function fits(o, folder) {
    var m = mk().get(o.market), R = rules(), p = R.freshBase(String(folder || '').replace(/[\\/]+/g, '/').replace(/^\/|\/$/g, ''));
    if (!m) return 'no';
    var below = function (root) { return root && p.toLowerCase().indexOf(root.toLowerCase() + '/') === 0 ? p.slice(root.length + 1).split('/') : null; };
    var rental = o.type === 'rental', mine = below(rental ? m.folders.rental : m.folders.resale);
    if (!mine) return m.folders.rental !== m.folders.resale && below(rental ? m.folders.resale : m.folders.rental) ? 'other' : 'no';
    // exactly as deep as the home's own folder: a building's or a town's is not the home's, nor is one inside it (…/12 Elm St/Photos)
    var byTown = m.needsTownFolder && !rental;
    if (mine.some(function (s, i) { return paperPart(s, p, byTown && i === 0 && mine.length > 1); })) return 'no';
    if (mine.length !== (byTown || (m.buildingFolders && tidy(o.unit)) ? 2 : 1)) return 'no';
    return byTown && o.town && !places().sameTown(mine[0], o.town) ? 'no' : 'ok';
  }
  function nyYear(when) {
    var t = when == null ? new Date() : new Date(when);
    return Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric' }).format(isNaN(t) ? new Date() : t));
  }
  /* an ask nobody has begun waits until the end of the New York day it was made on, and two hours at least; after that it is never carried out
     (Matt's computer was off). The desktop app and the pages ask this same rule. A time that can't be read never lapses */
  var WAIT_LEAST = 2 * 60 * 60 * 1000, DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' });
  function tooLate(req, now) {
    var t = Date.parse((req && req.asked_at) || ''), n = now == null ? Date.now() : +new Date(now);
    return !isNaN(t) && n - t > WAIT_LEAST && DAY.format(new Date(n)) > DAY.format(new Date(t));
  }
  function lapsed(req, now) { return !!req && req.status === 'waiting' && !req.task_gid && req.step !== 'sending' && tooLate(req, now); }
  /* what is said of it then; `off`: on a page, where the computer may still be off, and a new ask for the same home can't go in until it is back.
     A folder made before it stopped is named, and a folder alone is never said not to be there: nothing records how far it got */
  function lapsedSay(req, off) {
    return 'Matt\'s computer was off for too long after this was asked for' + (!req || req.start_listing !== true ? ', so it was stopped.' : req.step === 'folder' ? '. Its folder was made. No Asana task was.' : '. Nothing was made.') + (off ? ' Once it is back on, ask again.' : ' Ask again when you\'re ready.');
  }
  function onThisYears(row, year) {
    var R = rules(), last = String((row && row.drive_folder) || '').split(/[\\/]/).pop();
    return R.LISTING_FOLDER.test(last) && last.indexOf(R.freshName(row.kind, year)) === 0;
  }

  var START_KIND = 'start-listing', PITCH_KIND = 'start-pitch', START_FRESH_MS = 15 * 60 * 1000;
  function known(list) {
    var codes = mk().CODES, want = (Array.isArray(list) ? list : []).map(String);
    return codes.filter(function (c) { return want.indexOf(c) !== -1; });
  }
  function startWord(markets) { var m = known(markets); return m.length ? 'on:' + m.join(',') : null; }
  function startMarkets(row, now) {
    if (!row || row.ok !== true || typeof row.detail !== 'string') return [];
    var m = /^on:([A-Z]+(?:,[A-Z]+)*)$/.exec(row.detail), at = Date.parse(row.checked_at);
    var t = now == null ? Date.now() : +new Date(now);
    if (!m || !isFinite(at) || Math.abs(t - at) >= START_FRESH_MS) return [];
    return known(m[1].split(','));
  }

  /* a listing ask's three lines. `step` is the desktop app's own word for how far it has got (0044): none yet,
     folder, sending (the Asana task is being asked for), task, listing */
  var STEPS = [
    { key: 'folder', name: 'Make the folder', done: 'Folder made', doing: 'Making the folder', failed: 'The folder was not made' },
    { key: 'task', name: 'Make the Asana task', done: 'Asana task made', doing: 'Making the Asana task', failed: 'The Asana task was not made' },
    { key: 'listing', name: 'Make the listing', done: 'Listing made', doing: 'Making the listing', failed: 'The listing is not ready' }
  ];
  var REACHED = { folder: 1, sending: 1, task: 2, listing: 3 };
  /* a pitch's two (0072): no folder is made; that comes from the pitch's own page */
  var PITCH_STEPS = [STEPS[1], { key: 'listing', name: 'Add the pitch', done: 'Pitch added', doing: 'Adding the pitch', failed: 'The pitch is not ready' }];
  var PITCH_REACHED = { sending: 0, task: 1, listing: 2 };
  function isPitch(req) { return !!req && req.pitch === true; }
  function stepsOf(req) { return isPitch(req) ? PITCH_STEPS : STEPS; }
  function stepStates(req) {
    var pitch = isPitch(req), n = (req && (pitch ? PITCH_REACHED : REACHED)[req.step]) || 0, failed = !!req && req.status === 'failed', over = !!req && req.status === 'done';
    if (over && !n && !pitch) n = 1;   // done with no step: the folder was made and the listing was never started
    return stepsOf(req).map(function (s, i) {
      if (i < n) return 'done';
      if (i > n) return 'wait';
      return failed ? 'failed' : over ? 'wait' : 'doing';
    });
  }

  var LIVE_STAGES = ['Pitch', 'Prep', 'Live', 'Accepted offer', 'In contract'], CLOSED_STAGES = ['Sold', 'Rented', 'Off market', 'Archived'];

  var STATES = { waiting: 'Waiting to be made', working: 'Making the folder', done: 'Made', failed: 'Not made' };

  /* why a new ask was refused when the one holding the place isn't this listing's own open one */
  var STILL_OFF = 'Matt\'s computer is still off, or only just back on. Try again in a few minutes.';   // the old ask holds this home's place until it is
  var ANOTHER = 'Another folder is being made for this address. Try again in a few minutes.';
  return { STILL_OFF: STILL_OFF, ANOTHER: ANOTHER, tidy: tidy, rowOf: rowOf, unsure: unsure, isHouse: isHouse, houseOf: houseOf, extraSay: extraSay, homeTyped: homeTyped, readsBack: readsBack, readings: readings, STATES: STATES, START_KIND: START_KIND, START_FRESH_MS: START_FRESH_MS, startWord: startWord, startMarkets: startMarkets,
    fits: fits, paperPart: paperPart, nyYear: nyYear, tooLate: tooLate, lapsed: lapsed, lapsedSay: lapsedSay, onThisYears: onThisYears, PITCH_KIND: PITCH_KIND, STEPS: STEPS, PITCH_STEPS: PITCH_STEPS, stepsOf: stepsOf, isPitch: isPitch, stepStates: stepStates, LIVE_STAGES: LIVE_STAGES, CLOSED_STAGES: CLOSED_STAGES };
});
