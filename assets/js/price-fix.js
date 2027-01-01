/* ============================================================
   PRICE FIX: the asking price, and the contract price, saved to Asana from a listing's page.

   One set of rules, read by the page (job-page/price-ask.js) and the desktop app's writer (helper/price-write.js); ask_price() and
   contract_price() (the prices migration) hold an SQL copy of who, which field and what a price may be. Asana stays the master: the page
   asks, the desktop app writes one number once. Nothing is ever written to Elliman, and the forms say so.

   The two are kept apart. An asking price is an asana_writes row of field 'price', value { field: 'current' | 'original', from, to, stage },
   which the team may read. A contract price is a row of field 'contract', value { from, to, stage }, which only the owner, admins and that
   market's ops may read, and only through contract_price(); the sync never reads Asana's Contract Price.

     fieldFor(row)        → 'current' | 'original' | null, by the stage and by what Current Price holds (0 is "not filled in")
     held(row, field)     → what our copy of Asana has there, a number or null
     saleRent(task)       → 'sale' | 'rental' | 'both' | '' as Asana says it
     fits(row)            → { ok, no }: may the asking price be changed here; no: the sentence to show instead, '' for none at all
     fitsContract(row)    → may the Contract price line be drawn
     read(text, rental)   → { n } or { no: the sentence }
     refuse(what, from, text, rental)  → the same, with "Nothing has changed."
     question(o)          → the one question for a price that looks wrong, or ''
     says(o), contractSays(o)          → the form's sentences [{ id, text }], each only when true
     aside(row, shown, rows, now)      → the line under the large price while it isn't Asana's, or ''
     overlay(rows, row, now)           → the price to show while a change is on its way or not read back: a number, or null for the row's own
     lineOf(rows, row, now)            → the asking price's status line { kind, text, act } or null, newest row first
     contractLine(answer, now)         → { main, line, from, act }, from what contract_price() answered
     logNote(to, elliman)              → the log's line for a change the sync writes none for
     SAY what a failed row stores; SAID the database's refusals; SINCE the same two for a form still open; said(e)
   ============================================================ */
(function (global, factory) {
  'use strict';
  var node = typeof module === 'object' && module.exports;
  var api = factory(function (k) {
    return node ? { N: require('./naming.js'), FX: require('./asana-fix.js'), MK: require('./markets.js') }[k] : { N: global.GVC_NAME, FX: global.GVC_ASANA_FIX, MK: global.GVC_MARKETS }[k];
  });
  if (node) module.exports = api; else global.GVC_PRICE_FIX = api;
})(typeof window !== 'undefined' ? window : globalThis, function (lib) {
  'use strict';
  var ASKING = 'price', CONTRACT = 'contract', KIND = 'price-write', MIN = 60000, WAIT_MS = 10 * MIN, DAY_MS = 24 * 60 * MIN;
  var LOW = 500, HIGH = 500000000, SALE_LOW = 50000, RENT_HIGH = 100000, JUMP = 0.3;
  var ASANA = { current: '💵 Current Price', original: '💵 Original Price', contract: '💵 Contract Price' };
  var NAME = { current: 'Current Price', original: 'Original Price', contract: 'Contract Price' };
  var ASKS = ['Pitch', 'Prep', 'Live', 'Accepted offer', 'In contract'], DEAL = ['Accepted offer', 'In contract'], CONTRACTS = ['Accepted offer', 'In contract', 'Sold'];

  function own(o, k) { return !!o && Object.prototype.hasOwnProperty.call(o, k); }
  function num(v) { if (v === null || v === undefined || v === '') return null; var n = Number(v); return isFinite(n) && n !== 0 ? n : null; }
  function money(n) { return '$' + Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 }); }
  function fields(row) { return (row && row.asana && row.asana.fields) || {}; }
  function rental(row) { return !!row && row.kind === 'rental'; }

  /* ---------- which field, which listings ---------- */
  function held(row, field) { return num(fields(row)[ASANA[field]]); }
  function fieldOf(stage, current) {
    if (ASKS.indexOf(stage) === -1) return null;
    return (stage === 'Pitch' || stage === 'Prep') && num(current) === null ? 'original' : 'current';
  }
  function fieldFor(row) { return fieldOf(row && row.stage, held(row, 'current')); }

  /* both in Asana means one price for two deals, whatever the task is called; else a name ending "(Rental)" decides, as the sync reads it */
  function saleRent(task) {
    var k = String((task && task.fields && task.fields['Sale/Rent']) || '').toLowerCase(), sale = /sale/.test(k), rent = /rent/.test(k);
    if (sale && rent) return 'both';
    if (lib('N').isRental(task && task.name)) return 'rental';
    return sale ? 'sale' : rent ? 'rental' : '';
  }

  var NO = {
    building: 'Change the price in Asana while the house is being built.',
    blank: 'Asana doesn\'t say if this is a sale or a rental. Fill that in there first.',
    both: 'Asana has one price for the sale and the rental. Change it there.',
    rental: 'Asana has this down as a rental, so the price there may be the rent. Check it in Asana.',
    sale: 'Asana has this down as a sale, so the price there may be the sale price. Check it in Asana.'
  };
  /* a listing with a live Asana task of its own: the dates' rule, the house still being built aside */
  function listed(row) { return !!row && lib('FX').fits(Object.assign({}, row, { dev_project_id: null })); }
  function kindNo(row) {
    var k = saleRent(row.asana);
    return k === '' ? NO.blank : k === 'both' ? NO.both : k === (rental(row) ? 'rental' : 'sale') ? '' : NO[k];
  }
  function fits(row) {
    var no = function (s) { return { ok: false, no: s }; }, f;
    if (!listed(row) || !(f = fieldFor(row))) return no('');
    if (lib('FX').underDev(row)) return no(NO.building);
    if (kindNo(row)) return no(kindNo(row));
    return own(fields(row), ASANA[f]) ? { ok: true, no: '' } : no('');
  }
  function fitsContract(row) { return listed(row) && !rental(row) && CONTRACTS.indexOf(row.stage) !== -1 && saleRent(row.asana) === 'sale'; }

  /* ---------- a typed price ---------- */
  function read(text, rent) {
    var s = String(text == null ? '' : text).trim().toLowerCase(), no = function (t) { return { no: t }; }, m, whole, frac, zeros, n;
    if (!s) return no(rent ? 'Type the rent.' : 'Type the price.');
    m = /^\$?\s*(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?\s*(k|thousand|m|mm|mil|million)?$/.exec(s);
    if (!m) return no(rent ? 'Type one monthly rent, like $8,500.' : 'Type one price, like $2,495,000.');
    whole = m[1].replace(/,/g, ''); frac = m[2] || ''; zeros = !m[3] ? 0 : m[3] === 'k' || m[3] === 'thousand' ? 3 : 6;
    if (!zeros && frac.length > 2) return no(rent ? 'Type one monthly rent, like $8,500.' : 'Type one price, like $2,495,000.');   // "2.495": nobody can say what it means
    if (/[1-9]/.test(frac.slice(zeros))) return no('Leave off the cents.');
    n = Number(whole + (frac + '000000').slice(0, zeros));
    return n >= LOW && n <= HIGH ? { n: n } : no('That has to be between ' + money(LOW) + ' and ' + money(HIGH) + '.');
  }
  function refuse(from, text, rent) {
    var r = read(text, rent);
    return !r.no && r.n === num(from) ? { no: 'Nothing has changed.' } : r;
  }
  function far(n, was) { return num(was) !== null && Math.abs(n - was) / was > JUMP; }
  /* o: { to, was, rental, contract, asking }. was: what the price was, or null; asking: for a contract price with none before it */
  function question(o) {
    var was = num(o.was), odd = o.rental ? o.to > RENT_HIGH : o.to < SALE_LOW;
    if (o.contract && was === null) return odd || far(o.to, o.asking) ? 'Is ' + money(o.to) + ' right?' + (num(o.asking) !== null ? ' The asking price is ' + money(o.asking) + '.' : '') : '';
    return odd || far(o.to, was) ? 'Is ' + money(o.to) + ' right?' + (was !== null ? ' It was ' + money(was) + '.' : '') : '';
  }

  /* ---------- the form's sentences ---------- */
  var FOLLOW = 'Asana may tell the people who follow this task.';
  /* o: { row, from, to (null while nothing good is typed), typedRent, contract (is its line drawn), rows, now } */
  function says(o) {
    var row = o.row, rent = rental(row), f = fieldFor(row), de = num((row.de || {}).price), out = [], deal = DEAL.indexOf(row.stage) !== -1, steps = f === 'current' ? lib('MK').priceWords(row) : '';   // what Asana's own rule adds, where it can run
    var say = function (id, text) { out.push({ id: id, text: text }); };
    if (o.to !== null && o.to !== undefined) say('change', 'Asana\'s ' + NAME[f] + ' goes from ' + (num(o.from) === null ? 'blank' : money(o.from)) + ' to ' + money(o.to) + '.');
    if (f === 'current' && num(o.from) === null && held(row, 'original') !== null) say('blank', 'Asana\'s Current Price is blank. Its Original Price is ' + money(held(row, 'original')) + '.');
    if (deal) say('deal', rent ? 'This is the asking rent. The whole team sees it.' : 'This is the asking price. The whole team sees it.' + (o.contract ? ' The agreed price goes under Contract price.' : ''));
    if (de !== null && num(o.to) !== null && o.to !== de) say('elliman', 'Elliman last showed ' + money(de) + '. If it is listed there, change it there too' + (!rent ? ': our website and the pieces follow Elliman.' : o.typedRent ? '.' : ': the pieces follow Elliman.') + ' The Overview and the office screens keep Elliman\'s price.');
    say('tell', steps || (f === 'current' && lib('MK').priceNone(row)) || FOLLOW);
    if (steps && asks(o.rows).some(function (w) { return w.status === 'done' && w.value.field === 'current' && age(w.done_at || w.asked_at, o.now) < DAY_MS; })) say('typo', 'Fixing a typo? Any steps from the first change stay in Asana.');
    if (de === null && row.stage !== 'Pitch') say('screen', 'An office screen that shows this listing shows the new price too.');
    return out;
  }
  var SEES = 'In the workspace, only Matt, admins and ops for this market see this. Anyone who can open the task in Asana sees it there.';
  /* o: { from, to, older } */
  function contractSays(o) {
    var out = [], say = function (id, text) { out.push({ id: id, text: text }); };
    if (num(o.to) !== null) say('change', num(o.from) === null ? 'Asana\'s Contract Price becomes ' + money(o.to) + ', if it is blank there now.' : 'Asana\'s Contract Price goes from ' + money(o.from) + ' to ' + money(o.to) + '.');
    if (o.older) say('older', 'Asana may still have a price from before.');
    say('sees', SEES); say('tell', FOLLOW); say('clear', 'To empty it, use Asana.');
    return out;
  }

  /* ---------- while and after it is saved ---------- */
  function age(iso, now) { var t = Date.parse(iso); return isNaN(t) ? Infinity : now - t; }
  function good(v) { return !!v && typeof v === 'object' && typeof v.to === 'number' && own(v, 'from') && (v.from === null || typeof v.from === 'number'); }
  /* an older kind of row held a bare number: only this shape is one of ours */
  function asks(rows) {
    return (rows || []).filter(function (w) { return w && w.field === ASKING && good(w.value) && own(ASANA, w.value.field) && w.value.field !== CONTRACT; })
      .sort(function (a, b) { return Date.parse(b.asked_at) - Date.parse(a.asked_at); });
  }
  function isOpen(w) { return w.status === 'waiting' || w.status === 'working'; }
  function landed(w, now) { return w.status === 'done' && age(w.done_at || w.asked_at, now) < WAIT_MS; }
  /* our copy still holds the price from before this change: its own `from`, or what an earlier save that landed just now left or replaced */
  function isOld(list, row, now) {
    var w = list[0], f = w.value.field, v = held(row, f);
    if (v === w.value.to) return false;
    return v === w.value.from || list.slice(1).some(function (x) { return landed(x, now) && x.value.field === f && (v === x.value.from || v === x.value.to); });
  }
  /* a try that came to nothing changed no price: the one before it still counts */
  function overlay(rows, row, now) {
    var list = asks(rows).filter(function (x) { return isOpen(x) ? age(x.asked_at, now) < WAIT_MS : x.status === 'done'; }), w = list[0];
    if (!w) return null;
    return isOpen(w) || landed(w, now) && isOld(list, row, now) ? w.value.to : null;
  }

  var SAY = Object.assign({}, lib('FX').SAY, {
    kind: 'Asana\'s Sale/Rent isn\'t what this page shows. Check it there',
    moved: 'Asana\'s section or status says another stage. Check it there',
    complete: 'the Asana task is marked complete. Change it in Asana'
  });
  var SAID = Object.assign({}, lib('FX').SAID, {
    'not your market': 'You can change prices on listings in your own market.',
    'changed': 'Asana\'s price has changed since this page loaded. Reload the page and look again.',
    'moved': 'This listing\'s stage has changed since the page loaded. Reload the page and look again.',
    'bad value': 'That price can\'t be saved here. Change it in Asana.'
  });
  /* a form kept open while the page read the listing again: it shows the new price already, so there is nothing to reload */
  var SINCE = { changed: 'The price changed while you were typing. Look at it again before you save.', moved: 'This listing\'s stage changed while you were typing. Look again before you save.' };
  function said(e) { return lib('FX').said(e, SAID); }

  function dayOf(iso) { return lib('FX').words(lib('FX').nyDay(Date.parse(iso))); }
  /* one try, in words. t: { status, error, to, seen, asked_at, done_at }; name: the Asana field's; keep: an unclear one stays until a later one lands */
  function tryLine(t, name, now, keep) {
    var $y = money(t.to), old = age(t.asked_at, now) >= DAY_MS, e = String(t.error || '').trim().replace(/[.\s]+$/, ''), on, x;
    var say = function (kind, text, act, from) { return { kind: kind, text: text, act: act ? { label: act, from: from, to: t.to } : null }; };
    var unsure = function () { return old && !keep ? null : say('unsure', 'Asana may or may not have ' + $y + '. Check there before you try again.'); };
    var late = function () { return old ? null : say('old', $y + ' was not sent. Matt\'s computer may have been off. Save it again.'); };
    if (isOpen(t) && age(t.asked_at, now) < WAIT_MS) return say('waiting', 'Saving ' + $y + ' to Asana. This takes about a minute.');
    if (t.status === 'waiting') return late();
    if (t.status === 'working') return unsure();
    if (t.status !== 'failed' || e === 'Replaced') return null;
    if (e === SAY.maybe || e === SAY.unsure) return unsure();
    if (e === SAY.old) return late();
    if (old) return null;
    if (e === SAY.changed && own(t.seen, 'v')) {
      on = 'On ' + dayOf(t.done_at || t.asked_at) + ','; x = num(t.seen.v);
      return x === null ? say('newer', on + ' the ' + name + ' in Asana was empty. Nothing was changed.', 'Save ' + $y, null)
        : say('newer', on + ' Asana had ' + money(x) + '. Nothing was changed.', 'Change it to ' + $y, x);
    }
    return say('failed', $y + ' was not saved: ' + (e || SAY.wrong) + '. Nothing changed.');
  }
  function lineOf(rows, row, now) {
    var list = asks(rows), w = list[0], f, l;
    if (!w) return null;
    f = w.value.field;
    if (w.status === 'done') return landed(w, now) && isOld(list, row, now) ? { kind: 'done', text: 'Asana has ' + money(w.value.to) + '. This page catches up in a minute or two.', act: null, row: w } : null;
    // Asana says it already. Not for an unanswered one when an earlier save landed minutes ago as another price: our copy may be from before that one
    var e = String(w.error || '').trim().replace(/[.\s]+$/, ''), behind = (e === SAY.maybe || e === SAY.unsure) && list.slice(1).some(function (r) { return landed(r, now) && r.value.field === f && r.value.to !== w.value.to; });
    if (w.status === 'failed' && !behind && held(row, f) === w.value.to) return null;
    l = tryLine({ status: w.status, error: w.error, to: w.value.to, seen: w.seen, asked_at: w.asked_at, done_at: w.done_at }, NAME[f], now, false);
    if (!l) return null;
    if (l.act && (fieldFor(row) !== f || held(row, f) !== l.act.from)) l.act = null;   // offered only once our copy holds what Asana had
    return Object.assign(l, { row: w });
  }

  /* shown: the large price's own { value, source }. Source 'typed' is a rent typed here */
  function aside(row, shown, rows, now) {
    var v = shown && num(shown.value), a = overlay(asks(rows).filter(function (w) { return w.status === 'done'; }), row, now), src = shown && shown.source;   // one on its way isn't Asana's yet
    if (a === null) a = held(row, 'current') !== null ? held(row, 'current') : held(row, 'original');
    if (!fits(row).ok || v === null || a === null || v === a || src === 'Asana') return '';
    return src === 'typed' ? 'Asana has ' + money(a) + '. The rent typed here, ' + money(v) + ', shows first.'
      : 'Asana has ' + money(a) + '. This page shows ' + (src === 'DE' ? 'the last price from Elliman, ' : '') + money(v) + '.';
  }

  /* answer: contract_price()'s { last: { to, by, at } | null, tried: a try as above | null, older } */
  function contractLine(answer, now) {
    var a = answer || {}, last = a.last, l = a.tried ? tryLine(a.tried, NAME.contract, now, true) : null;
    return {
      main: last ? money(last.to) + ', last saved from here' + (last.by ? ' by ' + last.by : '') + ' on ' + dayOf(last.at) + '. Asana isn\'t read back, so check there before you rely on it.'
        : 'nothing saved from here to show. Asana may already have one.',
      button: last ? 'Change it' : 'Save it', line: l, from: l && l.act ? l.act.from : last ? last.to : null
    };
  }

  var SAVED = 'Saved to Asana.';   // the contract price's line once one sent from this page has landed
  function logNote(to, elliman) { var de = num(elliman); return 'Price in Asana changed to ' + money(to) + '.' + (de !== null && de !== to ? ' Elliman last showed ' + money(de) + '.' : ''); }

  return { ASKING: ASKING, CONTRACT: CONTRACT, KIND: KIND, WAIT_MS: WAIT_MS, DAY_MS: DAY_MS, LOW: LOW, HIGH: HIGH, ASANA: ASANA, NAME: NAME, CONTRACTS: CONTRACTS, NO: NO, SEES: SEES, SAY: SAY, SAID: SAID, SINCE: SINCE, SAVED: SAVED,
    num: num, money: money, held: held, fieldOf: fieldOf, fieldFor: fieldFor, saleRent: saleRent, fits: fits, fitsContract: fitsContract, read: read, refuse: refuse, question: question,
    says: says, contractSays: contractSays, asks: asks, overlay: overlay, lineOf: lineOf, aside: aside, contractLine: contractLine, logNote: logNote, said: said,
    isOn: function (sw, m, now) { return lib('FX').isOn(sw, m, now); }, isAway: function (sw, m, now) { return lib('FX').isAway(sw, m, now); } };
});
