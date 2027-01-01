/* ============================================================
   THE DEAL SHEET'S WORDS (stage R5): every label, order and sentence the deal sheet uses, on screen and on the printed
   transaction sheet.
   Pure (no page, no network, no database name), so `node scripts/test-deal-sheet.js` holds it to the list of what
   the import keeps: a kept term or role can never lack a plain name here.

     GVC_DEAL_SHEET.TERMS            one row per kept term: [key, label, kind, sent]
                                       kind 'head'  drawn in the heading or under The deal, never again below
                                            'money' a bare number reads as dollars ("2500000" → $2,500,000; "2129.63" → $2,129.63, cents only when it has them)
                                            'date'  a bare date reads as the workspace writes dates ("9/14/12" → Sep 14, 2012)
                                            ''      shown as the sheet words it
                                     Anything else a term holds is shown exactly as written.
                                       sent true   the line is on the printed transaction sheet, which leaves the team
                                            false  the team's own business (commission, referral, the asking price, the
                                                   listing's number and date, the team's progress dates): never printed
                                       A row with no true or false is not printed (the test fails on one).
     GVC_DEAL_SHEET.ROLES            the people blocks in the sheet's own order: [role, one, many]
     sideWords(side)                 'We listed it' | 'We brought the buyer' | 'Both sides' | ''
     kindWords(kind)                 'Co-op' | 'Condo' | ''
     dateWords(rec, fmt)             "Closed Mar 14, 2024" | "Closed" | "In progress, closing Feb 3, 2027" |
                                     "In progress, in contract since Nov 3, 2026" | "In progress" |
                                     "Fell through Dec 28, 2026" (a marked deal, before anything else) | '' (a record whose
                                     source is neither file says nothing)   (fmt writes a date)
     fellOn(rec)                     the New York day a deal fell through, '' while it is on
     openWords(rec, fmt)             what an in-progress sheet with no known status says of itself, as the sheet's word and not ours:
                                     "The sheet says closing Feb 3, 2027" | "The sheet says contract signed Nov 3, 2026" | ''
     sourceWords(rec)                "From the closed-deals sheet, tab 12E"
     title(rec)                      the address and apartment; else the building's name; else "No address on the sheet"
     softLine(rec, fmt, st)          the list's one soft line: side · co-op or condo · the date words (an in-progress record: its real
                                     status's words when st is given, else openWords)
     statusOf(rec, near)             what really happened to an in-progress record's home. The workbook keeps a sheet long after its deal
                                     closed or ended (Matt, 2026-12-29). A closing in the track record that names this very sheet decides; else the
                                     home's own sale listing (a pitch isn't one, and a rental says nothing about a sale):
                                     { is: 'on' | 'off' | 'closed' | 'unknown', on: a day or '', stage, sheets }. Never a guess:
                                     no listing at its place, or several that disagree, is 'unknown'.
                                       near = { listings: [{ place_id, side, kind, stage, milestones }], closings: [{ deal_id, state, closed_on }],
                                                sheets: how many in-progress sheets this home has,
                                                other: true when a closing names another of this home's sheets }
     statusWords(st, fmt)            "In contract since Nov 3, 2026" | "Closed Dec 11, 2026" | "The listing is Active" | ...
     statuses(rows, near)            { record id: its status } for every in-progress record that hasn't fallen through
     tabNumber(tab)                  the number that ends the client part of a tab's name ("... 3"), '' when it has none: the only part of
                                     a tab's name a list may show, as the rest names a person
     groups(rows, sts)               the list's groups, in order: In progress (in a deal now), Not in a deal now, No listing matches, each
                                     year (newest first; a closed home's in-progress sheet is in the year it closed), No closing date,
                                     Fell through. Without sts (the statuses couldn't be read) every in-progress record is in one group,
                                     named for the workbook and claiming nothing
     homes(rows, sts, fmt)           a group's rows with the in-progress sheets of one home that say the same thing together: [[row], [row, row], ...]
     peopleGroups(people, side)      the deal's people laid out by side, from the record's side alone: side 'list' gives Other
                                     side (purchaser's attorney, buyer's agent, purchaser), Our side (seller's attorney,
                                     seller's agent, seller), Building (managing agent, assistant, closing agent; an assistant with an elliman.com or gvcrealestateteam.com email is ours and follows our agent under Our side); 'buy' mirrors
                                     it; 'both' or unknown gives one untitled group in the sheet's own role order. A role with
                                     nobody in it, and a group with no role, is left out. [{ key, title, roles: [{ role, label, people }] }]
     contacts(person)                a person's lines: phones (office, cell, home, phone), then email, then fax:
                                     [{ label, value, href }]; a phone or email that is not one is labelled Note and has no href
     marketPart(S)                   the market part of a read for GVC_SEES answer S: '' for a person who sees every state,
                                     '&market=in.(NYC,NJ)' for one who sees some, null for one who sees none (no read at all)
     matches(rec, q, normalize)      true when every word of q is in the record's address, apartment or building name
                                     (never a person: a record handed to the list holds none)
     termText(key, value, w)         a term's value as shown (w = { money, date } writers; left out, as written)
     headRows(rec, w)                The deal's first lines, each from its own column, else the sheet's own words:
                                     [[key, label, value]] for sale price, shares, contract signed, closing
     termRows(rec, w, sentOnly)      every other kept term that has a value, in the table's order: [[key, label, value]];
                                     sentOnly keeps the rows whose sent is true
     PAIRS                           the printed sheet's party cells, two to a row, in the paper form's fixed order
     PRINT_HEAD / PRINT_ORDER        the printed sheet's own order: the four head figures (a strip), then the other sent terms
                                     in this order (a print order only: the screen's Terms and dates order is TERMS). A sent
                                     key PRINT_ORDER does not name follows at the end, never dropped
     sheetForPrint(rec, people, w)   the printed transaction sheet as plain data, nothing drawn and nothing escaped:
                                     { label, title, sub, team, pairs: [[cell, cell]], head: [[key, label, value]], deal: [[key, label, value]], foot, fit }
                                       head   the strip of head figures (sale price, shares, contract signed, closing), those that exist
                                       deal   the other sent terms in print order; Proposed closing is left out when it shows the closing date
                                       cell   { role, label, people: [{ name, firm, address, lines: [{ label, value }], small }] }
                                              (no people: the page says "None listed")
                                       fit    'roomy' | 'even' | 'full': how much is on the page (wrapped party lines and wrapped terms
                                              counted), so a sparse deal is set larger and a long one never larger than fits
                                     What a person prints depends on the role they hold, because this page is sent outside the team:
                                       a seller or purchaser     the name only
                                       one of ours               the name and "The GVC Team"
                                       anyone else               name, firm, address, then the office, phone, fax and email columns
                                     The cell and home columns never print, for anyone. No source line, no "Corrected by".
     isId(id)                        shaped like a uuid
     tel(text) / mail(text)          the link a number or an email may carry, or '' when it is not one
   ============================================================ */
(function (global, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else global.GVC_DEAL_SHEET = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  var TERMS = [
    // the heading and The deal
    ['propertyName', 'Building', 'head', true],
    ['salePrice', 'Sale price', 'head', true],
    ['shares', 'Shares', 'head', true],
    ['signedContract', 'Contract signed', 'head', true],
    ['closingDate', 'Closing', 'head', true],
    // the terms, as the paper sheet runs
    ['askingPrice', 'Asking price', 'money', false],
    ['commonInterest', 'Common interest', '', true],
    ['maintenance', 'Maintenance', 'money', true],
    ['commonCharges', 'Common charges', 'money', true],
    ['taxes', 'Real estate tax', 'money', true],
    ['assessment', 'Assessment', 'money', true],
    ['flipTax', 'Flip tax', '', true],
    ['flipTaxPaidBy', 'Flip tax paid by', '', true],
    ['mansionTax', 'Mansion tax', '', true],
    ['capitalContribution', 'Capital contribution', 'money', true],
    ['commission', 'Commission', '', false],
    ['referral', 'Referral', '', false],
    ['financing', 'Financing', '', true],
    ['financingAmount', 'Amount financed', 'money', true],
    ['financingContingency', 'Financing contingency', '', true],
    ['inclusions', 'Inclusions', '', true],
    ['exclusions', 'Exclusions', '', true],
    ['type', 'Type', '', true],
    ['rooms', 'Rooms', '', true],
    ['bedrooms', 'Bedrooms', '', true],
    ['baths', 'Bathrooms', '', true],
    ['listingNumber', 'Listing number', '', false],
    ['exclusiveDate', 'Listed on', 'date', false],
    // the dates, in the order a deal meets them
    ['acceptedOffer', 'Accepted offer', 'date', false],
    ['transactionSheetOut', 'Transaction sheet sent', 'date', false],
    ['dueDiligenceOut', 'Due diligence sent', 'date', false],
    ['contractsOut', 'Contracts sent', 'date', false],
    ['rfcDone', 'RFC done', 'date', false],
    ['boardPackageSent', 'Board package sent', 'date', false],
    ['boardPackageSubmitted', 'Board package submitted', 'date', false],
    ['interviewDate', 'Board interview', 'date', false],
    ['boardApproved', 'Board approved', 'date', false],
    ['proposedClosing', 'Proposed closing', 'date', true]
  ];

  var ROLES = [
    ['seller', 'Seller', 'Sellers'],
    ['purchaser', 'Purchaser', 'Purchasers'],
    ['seller_attorney', 'Seller\'s attorney', 'Seller\'s attorneys'],
    ['purchaser_attorney', 'Purchaser\'s attorney', 'Purchaser\'s attorneys'],
    ['seller_agent', 'Seller\'s agent', 'Seller\'s agents'],
    ['buyer_agent', 'Buyer\'s agent', 'Buyer\'s agents'],
    ['manager', 'Managing agent', 'Managing agents'],
    ['manager_assistant', 'Assistant', 'Assistants'],
    ['closing_agent', 'Closing agent', 'Closing agents']
  ];

  var SIDE = { list: 'We listed it', buy: 'We brought the buyer', both: 'Both sides' };
  var KIND = { coop: 'Co-op', condo: 'Condo' };
  var SOURCE = { 'nyc-closed': 'the closed-deals sheet', 'nyc-progress': 'the in-progress sheet' };
  var PROGRESS = 'nyc-progress';
  var MARKET = /^[A-Z]{2,4}$/;
  var UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  function own(map, key) { return Object.prototype.hasOwnProperty.call(map, key) ? map[key] : ''; }
  function txt(v) { return v === null || v === undefined ? '' : String(v).replace(/\s+/g, ' ').trim(); }
  function isId(id) { return typeof id === 'string' && UUID.test(id); }

  function sideWords(side) { return own(SIDE, side); }
  function kindWords(kind) { return own(KIND, kind); }
  function inProgress(rec) { return !!rec && rec.source === PROGRESS; }
  /* a deal marked as fallen through (0065): New York's day of it, else '' */
  function fellOn(rec) {
    var t = rec && rec.fell_at ? Date.parse(rec.fell_at) : NaN;
    return isNaN(t) ? '' : new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(t));
  }

  function dateWords(rec, fmt) {
    rec = rec || {};
    var f = fmt || function (d) { return String(d); };
    if (fellOn(rec)) return 'Fell through ' + f(fellOn(rec));
    if (rec.source === 'nyc-closed') return rec.closing_date ? 'Closed ' + f(rec.closing_date) : 'Closed';
    if (!inProgress(rec)) return '';
    if (rec.closing_date) return 'In progress, closing ' + f(rec.closing_date);
    if (rec.contract_date) return 'In progress, in contract since ' + f(rec.contract_date);
    return 'In progress';
  }

  function openWords(rec, fmt) {
    rec = rec || {};
    var f = fmt || function (d) { return String(d); };
    if (rec.closing_date) return 'The sheet says closing ' + f(rec.closing_date);
    if (rec.contract_date) return 'The sheet says contract signed ' + f(rec.contract_date);
    return '';
  }

  function sourceWords(rec) {
    rec = rec || {};
    var file = own(SOURCE, rec.source), tab = txt(rec.source_tab);
    if (!file) return '';
    return 'From ' + file + (tab ? ', tab ' + tab : '');
  }

  function title(rec) {
    rec = rec || {};
    var a = txt(rec.address), u = txt(rec.unit), n = txt(rec.property_name);
    var base = a || n;
    if (!base) return 'No address on the sheet';
    return u ? base + ', ' + u : base;
  }

  function softLine(rec, fmt, st) {
    return [sideWords(rec && rec.side), kindWords(rec && rec.kind), inProgress(rec) && !fellOn(rec) ? (statusWords(st, fmt) || openWords(rec, fmt)) : dateWords(rec, fmt)].filter(Boolean).join(' \u00b7 ');
  }

  /* ---------- what really happened to an in-progress sheet's home ---------- */
  var IN_DEAL = ['Accepted offer', 'In contract'], CLOSED = ['Sold', 'Rented'];
  function msDay(p, k) { var m = ((p && p.milestones) || {})[k], on = m && typeof m === 'object' ? (m.planned ? '' : m.on) : m; return String(on || '').slice(0, 10); }
  function places() { return typeof window !== 'undefined' && window.GVC_PLACES ? window.GVC_PLACES : typeof require === 'function' ? require('./places.js') : null; }
  function statusOf(rec, near) {
    near = near || {};
    var sheets = near.sheets || 1, out = function (is, on, stage) { return { is: is, on: on || '', stage: stage || '', sheets: sheets }; };
    var named = (near.closings || []).filter(function (x) { return x && x.deal_id === rec.id; });
    var of = function (is, on, stage) { var s = out(is, on, stage); s.sheets = 1; return s; };   // this very sheet, whatever else the home has
    if (named.length === 1 && named[0].state === 'closed') return of('closed', String(named[0].closed_on || '').slice(0, 10), 'Sold');
    if (near.other) return of('off', '', 'Other sheet');
    var here = !rec.place_id ? [] : (near.listings || []).filter(function (p) { return p && p.place_id === rec.place_id && p.stage !== 'Pitch' && !(places() && places().lostPitch(p)); });   // a pitch, open or not won, was never a deal
    var at = here.filter(function (p) {
      return p.kind !== 'rental' && (!rec.side || rec.side === 'both' || (p.side === 'buy' ? 'buy' : 'list') === rec.side);
    });
    var live = at.filter(function (p) { return IN_DEAL.indexOf(p.stage) !== -1; }), p = live.length === 1 ? live[0] : at.length === 1 ? at[0] : null;
    if (p) {
      if (IN_DEAL.indexOf(p.stage) !== -1) return out('on', msDay(p, p.stage === 'In contract' ? 'contractOn' : 'acceptedOfferOn'), p.stage);
      if (CLOSED.indexOf(p.stage) !== -1) {
        var end = msDay(p, 'closedOn');
        return end && rec.contract_date && String(rec.contract_date) > end ? out('unknown') : out('closed', end, p.stage);   // signed after that closing: another deal
      }
      return out('off', p.stage === 'Off market' ? msDay(p, 'offMarketOn') : '', p.stage);
    }
    if (at.length) return out('unknown');
    if (named.length === 1) return of('on', '', 'In contract');
    return here.length && here.every(function (p) { return p.kind === 'rental'; }) ? out('unknown', '', 'Rental') : out('unknown');
  }
  function statusWords(st, fmt) {
    var f = fmt || function (d) { return String(d); }, w = '';
    if (!st) return '';
    if (st.is === 'on') w = st.stage === 'In contract' ? 'In contract' + (st.on ? ' since ' + f(st.on) : '') : 'Offer accepted' + (st.on ? ' ' + f(st.on) : '');
    else if (st.is === 'closed') w = (st.stage === 'Rented' ? 'Rented' : 'Closed') + (st.on ? ' ' + f(st.on) : ', no date on the listing');
    else if (st.is === 'off') w = st.stage === 'Off market' ? 'Off the market' + (st.on ? ' since ' + f(st.on) : '') : st.stage === 'Live' ? 'The listing is Active' : st.stage === 'Prep' ? 'The listing is in prep' : st.stage === 'Other sheet' ? 'Another sheet for this home closed' : 'The listing is archived';
    else if (st.stage === 'Rental') w = 'The home\'s only listing is a rental';
    // the home's status is known; which of its sheets it was isn't written anywhere
    return w && st.sheets > 1 && (st.is === 'on' || st.is === 'closed') ? w + '; which sheet isn\'t recorded' : w;
  }
  function statuses(rows, near) {
    var n = {}, done = {}, out = {}, mine = (rows || []).filter(function (r) { return inProgress(r) && !fellOn(r); });
    mine.forEach(function (r) { if (r.place_id) n[r.place_id] = (n[r.place_id] || 0) + 1; });
    (near.closings || []).forEach(function (c) { if (c && c.state === 'closed') mine.forEach(function (r) { if (r.id === c.deal_id && r.place_id) done[r.place_id] = r.id; }); });
    mine.forEach(function (r) { out[r.id] = statusOf(r, { listings: near.listings, closings: near.closings, sheets: r.place_id ? n[r.place_id] : 1, other: !!(r.place_id && done[r.place_id] && done[r.place_id] !== r.id) }); });
    return out;
  }
  function tabNumber(tab) {
    var m = txt(tab).match(/[a-z]\s+(\d{1,2})\s*(?:-.*)?$/i);
    return m ? String(+m[1]) : '';
  }
  function homes(rows, sts, fmt) {
    var out = [], at = {};
    (rows || []).forEach(function (r) {
      var k = inProgress(r) && !fellOn(r) && r.place_id && r.place_id + ' ' + softLine(r, fmt, (sts || {})[r.id]);
      if (k && at[k]) at[k].push(r); else { var h = [r]; if (k) at[k] = h; out.push(h); }
    });
    return out;
  }

  /* What is in a deal now, then the in-progress sheets that aren't or can't be matched, then each year of closing, newest first, then the records
     with no closing date, then the deals that fell through, newest first. Rows keep the order they came in inside a year. */
  function groups(rows, sts) {
    var open = [], off = [], lost = [], none = [], fell = [], years = {}, order = [];
    var dayIn = function (r) { return String((inProgress(r) ? ((sts || {})[r.id] || {}).on : r && r.closing_date) || ''); };
    (rows || []).forEach(function (r) {
      var st = sts && inProgress(r) ? sts[r.id] || { is: 'unknown' } : null, y = dayIn(r).slice(0, 4);
      if (fellOn(r)) fell.push(r);
      else if (inProgress(r) && !(st && st.is === 'closed')) (!st || st.is === 'on' ? open : st.is === 'off' ? off : lost).push(r);
      else if (/^\d{4}$/.test(y)) { if (!years[y]) { years[y] = []; order.push(y); } years[y].push(r); }
      else none.push(r);
    });
    var byTitle = function (a, b) { return title(a).localeCompare(title(b), 'en', { numeric: true, sensitivity: 'base' }); };
    var signed = function (r) { return String((sts && (sts[r.id] || {}).on) || r.contract_date || ''); };
    open.sort(function (a, b) { return signed(b).localeCompare(signed(a)) || byTitle(a, b); });
    off.sort(byTitle); lost.sort(byTitle);
    if (sts) order.forEach(function (y) { years[y].sort(function (a, b) { return dayIn(b).localeCompare(dayIn(a)); }); });
    none.sort(byTitle);
    fell.sort(function (a, b) { return Date.parse(b.fell_at) - Date.parse(a.fell_at) || byTitle(a, b); });
    order.sort().reverse();
    var out = [];
    if (open.length) out.push({ key: 'open', title: sts ? 'In progress' : 'In the in-progress workbook', rows: open });
    if (off.length) out.push({ key: 'off', title: 'Not in a deal now', rows: off });
    if (lost.length) out.push({ key: 'lost', title: 'No listing matches', rows: lost });
    order.forEach(function (y) { out.push({ key: y, title: y, rows: years[y] }); });
    if (none.length) out.push({ key: 'none', title: 'No closing date', rows: none });
    if (fell.length) out.push({ key: 'fell', title: 'Fell through', rows: fell });
    return out;
  }

  /* the address, the apartment and the building's name, as typed and as the address rules spell them. The words around an
     apartment ("apt", "unit", a dash, a comma) are how people write one, not part of it, so they are passed over */
  var ASIDE = /^(apt|apartment|unit|[-\u2013\u2014])\.?$/;
  function matches(rec, q, normalize) {
    var words = txt(q).toLowerCase().replace(/[,#]/g, ' ').split(/\s+/).filter(function (w) { return w && !ASIDE.test(w); }).join(' ');
    if (!words) return true;
    rec = rec || {};
    var n = typeof normalize === 'function' ? normalize : function (s) { return String(s).toLowerCase(); };
    var parts = [txt(rec.address), txt(rec.unit), txt(rec.property_name)];
    var hay = ' ' + parts.join(' ').toLowerCase() + ' ' + parts.map(function (p) { return p ? n(p) : ''; }).join(' ') + ' ';
    var asTyped = words.split(' '), spelled = txt(n(words)).split(' ');
    var all = function (list) { return list.length > 0 && list.every(function (w) { return hay.indexOf(w) !== -1; }); };
    return all(asTyped) || all(spelled);
  }

  /* "9/14/2012", "9/14/12", "2012-09-14" → "2012-09-14"; anything else → '' (the import's own rule for a date) */
  function day(v) {
    var s = txt(v), m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) {
      m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/);
      if (!m) return '';
      var y = m[3].length === 2 ? (Number(m[3]) > 50 ? '19' : '20') + m[3] : m[3];
      m = [null, y, ('0' + m[1]).slice(-2), ('0' + m[2]).slice(-2)];
    }
    var d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    if (d.getUTCFullYear() !== +m[1] || d.getUTCMonth() !== +m[2] - 1 || d.getUTCDate() !== +m[3]) return '';
    return +m[1] < 1980 || +m[1] > 2100 ? '' : m[1] + '-' + m[2] + '-' + m[3];
  }

  function kindOf(key) { var row = TERMS.filter(function (t) { return t[0] === key; })[0]; return row ? row[2] : null; }

  var AMBIGUOUS = ['assessment', 'capitalContribution', 'financingAmount'];
  function termText(key, value, w) {
    var s = txt(value), kind = kindOf(key);
    w = w || {};
    if (!s) return '';
    if ((kind === 'date' || key === 'signedContract' || key === 'closingDate') && w.date && day(s)) return w.date(day(s));
    if ((kind === 'money' || key === 'salePrice') && w.money && /^\$?\d{1,3}(,?\d{3})*(\.\d{1,2})?$/.test(s)) {
      var n = Number(s.replace(/[$,]/g, ''));
      if (AMBIGUOUS.indexOf(key) !== -1 && s.indexOf('$') === -1 && n < 100) return s;   // a bare 1, 2 or 1.5 there is a percent or a count of months: never dollars
      return n % 1 ? '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : w.money(n);
    }
    return s;
  }

  /* a number is a link only when it is nothing but a number: 7 to 15 digits, and no letters (an extension stays plain text) */
  function tel(v) {
    var s = txt(v), digits = s.replace(/\D/g, '');
    if (!s || !/^[\d\s().+\-\u2013]+$/.test(s) || digits.length < 7 || digits.length > 15) return '';
    return 'tel:' + digits;
  }
  function mail(v) {
    var s = txt(v);
    if (!/^[^\s@<>"'()]+@[^\s@<>"'()]+\.[^\s@<>"'()]+$/.test(s)) return '';   // one @, a dot after it, no space, quote or bracket
    var at = s.lastIndexOf('@');
    return 'mailto:' + encodeURIComponent(s.slice(0, at)) + '@' + encodeURIComponent(s.slice(at + 1));
  }

  /* a placeholder the paper sheet types where nobody is: "N/A", "NA", "None", "-", "TBD". In a party's name, firm or contact lines it is
     no content at all; in a term it is information and is shown as written */
  var PLACEHOLDER = /^(n\/?a|none|tbd|[-\u2013\u2014]+)\.?$/i;
  function blank(v) { var s = txt(v); return PLACEHOLDER.test(s) ? '' : s; }
  function real(p) {
    if (!p) return p;
    var o = {}; Object.keys(p).forEach(function (k) { o[k] = HOLDS.indexOf(k) !== -1 ? blank(p[k]) : p[k]; });
    return o;
  }

  var HOLDS = ['name', 'firm', 'address', 'office', 'cell', 'home', 'fax', 'phone', 'email'];
  /* the sheet's "Assistant" line is stored as the managing agent's assistant wherever it sits; it is ours when the email is the team's own */
  var OUR_MAIL = /@([a-z0-9-]+\.)*(elliman\.com|gvcrealestateteam\.com)$/i;
  function ourAssistant(p) { return !!p && p.role === 'manager_assistant' && OUR_MAIL.test(txt(p.email)); }
  var ORDER = ROLES.map(function (r) { return r[0]; });
  var OTHER = ['purchaser_attorney', 'buyer_agent', 'purchaser'], OURS = ['seller_attorney', 'seller_agent', 'seller'], BUILDING = ['manager', 'manager_assistant', 'closing_agent'];

  function peopleGroups(people, side) {
    var withOurs = function (keys) { var i = keys.indexOf(keys.indexOf('seller_agent') !== -1 ? 'seller_agent' : 'buyer_agent'); return keys.slice(0, i + 1).concat(['+manager_assistant'], keys.slice(i + 1)); };   // our assistant follows our agent
    var plan = side === 'list' ? [['other', 'Other side', OTHER], ['ours', 'Our side', withOurs(OURS)], ['building', 'Building', BUILDING]]
      : side === 'buy' ? [['other', 'Other side', OURS], ['ours', 'Our side', withOurs(OTHER)], ['building', 'Building', BUILDING]]
      : [['', '', ORDER]];
    var list = (people || []).map(real).filter(function (p) { return p && (p.ours || HOLDS.some(function (f) { return txt(p[f]) !== ''; })); });
    return plan.map(function (g) {
      var roles = g[2].map(function (k) {
        var key = k.charAt(0) === '+' ? k.slice(1) : k, r = ROLES.filter(function (x) { return x[0] === key; })[0];
        var mine = list.filter(function (p) { return p.role === key && (key !== 'manager_assistant' || g[0] === '' || ourAssistant(p) === (k !== key)); }).sort(function (a, b) { return (+a.position || 0) - (+b.position || 0); });
        return mine.length ? { role: key, label: mine.length > 1 ? r[2] : r[1], people: mine } : null;
      }).filter(Boolean);
      return { key: g[0], title: g[1], roles: roles };
    }).filter(function (g) { return g.roles.length; });
  }

  /* ---------- the lines of The deal (the screen and the printed sheet share them) ---------- */
  function held(v) { return v !== null && v !== undefined && String(v).trim() !== ''; }
  function termsOf(d) { return d && d.terms && typeof d.terms === 'object' ? d.terms : {}; }
  function labelOf(key) { var row = TERMS.filter(function (t) { return t[0] === key; })[0]; return row ? row[1] : ''; }

  /* each line from its own column; when the column is empty, the sheet's own words for it, as written */
  function headRows(d, w) {
    d = d || {}; w = w || {};
    var t = termsOf(d), money = w.money || String, date = w.date || String;
    var term = function (k) { return Object.prototype.hasOwnProperty.call(t, k) && held(t[k]) ? String(t[k]).trim() : ''; };
    var out = [];
    var price = held(d.sale_price) && !isNaN(d.sale_price) ? money(d.sale_price) : term('salePrice');
    var shares = held(d.shares) && !isNaN(d.shares) ? Number(d.shares).toLocaleString('en-US') : term('shares');
    var signed = d.contract_date ? date(d.contract_date) : term('signedContract');
    var closing = d.closing_date ? date(d.closing_date) : term('closingDate');
    if (price) out.push(['salePrice', labelOf('salePrice'), price]);
    if (shares) out.push(['shares', labelOf('shares'), shares]);
    if (signed) out.push(['signedContract', labelOf('signedContract'), signed]);
    if (closing) out.push(['closingDate', labelOf('closingDate'), closing]);
    return out;
  }
  /* every other kept term, in the table's order; a key the table does not know is not drawn */
  function termRows(d, w, sentOnly) {
    var t = termsOf(d);
    return TERMS.filter(function (x) { return x[2] !== 'head' && (!sentOnly || x[3] === true) && Object.prototype.hasOwnProperty.call(t, x[0]); }).map(function (x) {
      return [x[0], x[1], termText(x[0], t[x[0]], w)];
    }).filter(function (x) { return x[2]; });
  }

  /* ---------- the printed transaction sheet ---------- */
  var PRINT_HEAD = ['salePrice', 'shares', 'signedContract', 'closingDate'];
  var PRINT_ORDER = ['proposedClosing',
    'maintenance', 'commonCharges', 'taxes', 'assessment', 'flipTax', 'flipTaxPaidBy', 'mansionTax', 'capitalContribution',
    'financing', 'financingAmount', 'financingContingency',
    'type', 'rooms', 'bedrooms', 'baths', 'commonInterest',
    'inclusions', 'exclusions'];
  /* the sent terms in the printed order; a key the order does not name follows at the end; Proposed closing is dropped when it is the closing date */
  function printOrder(rows, closing) {
    var at = function (k) { var i = PRINT_ORDER.indexOf(k); return i === -1 ? PRINT_ORDER.length : i; };
    return rows.map(function (r, i) { return { r: r, i: i }; })
      .sort(function (a, b) { return at(a.r[0]) - at(b.r[0]) || a.i - b.i; })
      .map(function (x) { return x.r; })
      .filter(function (r) { return !(r[0] === 'proposedClosing' && closing && r[2] === closing); });
  }
  var PAIRS = [['seller', 'purchaser'], ['seller_attorney', 'purchaser_attorney'], ['seller_agent', 'buyer_agent'], ['manager', 'closing_agent']];
  var UNDER = { manager: ['manager_assistant', 'Assistant'] };   // the managing agent's assistant sits in the managing agent's cell
  var CLIENTS = ['seller', 'purchaser'];
  var SENT_LINES = [['office', 'Office'], ['phone', 'Phone'], ['fax', 'Fax'], ['email', 'Email']];   // never cell, never home
  var TEAM = 'The GVC Team', FIRM = 'Douglas Elliman';

  function printPerson(p, small) {
    var name = txt(p.name), firm = txt(p.firm), out;
    if (CLIENTS.indexOf(p.role) !== -1) out = { name: name || firm, firm: '', address: '', lines: [] };
    else if (p.ours) out = { name: name || TEAM, firm: name ? TEAM : '', address: '', lines: [] };
    else out = { name: name || firm, firm: name ? firm : '', address: txt(p.address),
      lines: SENT_LINES.map(function (c) { return { label: c[1], value: txt(p[c[0]]) }; }).filter(function (c) { return c.value; }) };
    if (!out.name) return null;   // neither a name nor a firm: nobody to print
    out.small = small || '';
    return out;
  }
  function inRole(people, role) {
    return (people || []).map(real).filter(function (p) { return p && p.role === role; }).sort(function (a, b) { return (+a.position || 0) - (+b.position || 0); });
  }
  /* an assistant with the team's own email sits in our agent's cell and prints as one of ours; any other assistant stays under the managing agent */
  function printCell(people, role, ourSide) {
    var r = ROLES.filter(function (x) { return x[0] === role; })[0], under = own(UNDER, role);
    var mine = inRole(people, role).map(function (p) { return printPerson(p, ''); }).filter(Boolean);
    var more = under ? inRole(people, under[0]).filter(function (p) { return !ourAssistant(p); }).map(function (p) { return printPerson(p, under[1]); }).filter(Boolean) : [];
    if (ourSide) more = more.concat(inRole(people, 'manager_assistant').filter(ourAssistant).map(function (p) { return printPerson(Object.assign({}, p, { ours: true }), 'Assistant'); }).filter(Boolean));
    return { role: role, label: mine.length > 1 ? r[2] : r[1], people: mine.concat(more) };
  }
  /* lines a text takes in a half-width cell: about 34 characters a line (fewer for the larger name and for a value beside its label) */
  function wrap(s, width) { s = txt(s); return s ? Math.max(1, Math.ceil(s.length / width)) : 0; }
  function cellLines(c) {
    return 1 + (c.people.length ? c.people.reduce(function (n, p) {
      return n + wrap(p.name, 29) + (p.small ? 1 : 0) + wrap(p.firm, 34) + wrap(p.address, 34) + p.lines.reduce(function (m, l) { return m + Math.max(1, wrap(l.value, 27)); }, 0);
    }, 0) : 1);
  }

  function sheetForPrint(d, people, w) {
    d = d || {};
    var t = termsOf(d), named = held(d.address);   // the building's name is the title when there is no address: it is not said twice
    var building = held(d.property_name) ? txt(d.property_name) : held(t.propertyName) ? txt(t.propertyName) : '';
    var merged = {}; Object.keys(d).forEach(function (k) { merged[k] = d[k]; });
    if (!held(d.address) && !held(d.property_name)) merged.property_name = building;
    var ourAgent = d.side === 'buy' ? 'buyer_agent' : 'seller_agent';   // the agent cell on our side; our own assistant sits in it
    var pairs = PAIRS.map(function (pr) { return pr.map(function (role) { return printCell(people, role, role === ourAgent); }); });
    var head = headRows(d, w), closing = (head.filter(function (x) { return x[0] === 'closingDate'; })[0] || [])[2];
    var deal = printOrder(termRows(d, w, true), closing);
    var lines = pairs.reduce(function (n, pr) { return n + Math.max(cellLines(pr[0]), cellLines(pr[1])); }, 0) +
      (head.length ? 2 : 0) + Math.ceil(deal.reduce(function (n, x) { return n + 1 + Math.floor(String(x[2]).length / 48); }, 0) / 2);
    return { label: 'Transaction sheet', title: title(merged), sub: [named ? building : '', kindWords(d.kind)].filter(Boolean).join(' \u00b7 '),
      team: [TEAM, FIRM], pairs: pairs, head: head, deal: deal, foot: TEAM + ' \u00b7 ' + FIRM, fit: lines <= 18 ? 'roomy' : lines <= 30 ? 'even' : 'full' };
  }

  var PHONES = [['office', 'Office'], ['cell', 'Cell'], ['home', 'Home'], ['phone', 'Phone']];
  function contacts(p) {
    var out = [];
    p = p || {};
    PHONES.forEach(function (n) {
      var v = txt(p[n[0]]);
      if (!v) return;
      var href = tel(v);
      out.push(href ? { label: n[1], value: v, href: href } : { label: 'Note', value: v, href: '' });
    });
    var e = txt(p.email);
    if (e) { var m = mail(e); out.push(m ? { label: 'Email', value: e, href: m } : { label: 'Note', value: e, href: '' }); }
    var fax = txt(p.fax);
    if (fax) out.push({ label: 'Fax', value: fax, href: '' });   // a fax number is never a link
    return out;
  }

  function marketPart(S) {
    if (!S) return null;
    if (S.markets === null) return '';
    var list = (S.markets || []).filter(function (m) { return MARKET.test(m); });
    return list.length ? '&market=in.(' + list.join(',') + ')' : null;
  }

  return { TERMS: TERMS, ROLES: ROLES, sideWords: sideWords, kindWords: kindWords, dateWords: dateWords, fellOn: fellOn, openWords: openWords, peopleGroups: peopleGroups, contacts: contacts, marketPart: marketPart, sourceWords: sourceWords, title: title,
    softLine: softLine, statusOf: statusOf, statusWords: statusWords, statuses: statuses, tabNumber: tabNumber, homes: homes, groups: groups, matches: matches, termText: termText, headRows: headRows, termRows: termRows, PAIRS: PAIRS, PRINT_HEAD: PRINT_HEAD, PRINT_ORDER: PRINT_ORDER, sheetForPrint: sheetForPrint, day: day, isId: isId, tel: tel, mail: mail, inProgress: inProgress };
});
