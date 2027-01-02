/* ============================================================
   ASANA FIX — the dates, zip and Elliman link of a listing that are put right from the workspace (R9, D171).

   One table and one set of sentences, read by everything that needs them, so the pages, the database and the desktop app
   cannot drift:
     - the listing page's "Change the dates" (assets/js/job-page/dates-ask.js) and the Errors page's "Fix it here";
     - ask_fix() (migrations 0051, 0068, 0085 and 0086) holds an SQL copy of the keys and the date rules; scripts/test-migrations.js holds it to this file;
     - the desktop app's writer (helper/asana-write.js) sends one edit as ONE write to one Asana task, after comparing Asana with
       what the person saw. Asana stays the master of every one of these fields.

   An edit is one asana_writes row: field 'fix', asana_field 'Dates and links', value { "<key>": { "from": …, "to": … } }, dates as
   YYYY-MM-DD, null for blank. When Asana holds something newer the row's `seen` says what, by key. A key whose `from` and `to` are alike is
   a date that must still be there (Contract closing, while Closed is cleared): it is checked and never written.

     nyDay(ms) New York's day; clearAsk(keys, kind) the question before a date is cleared
     listedAsk(words) the question before a Listed date is saved: Asana may add steps and tell people (words: GVC_MARKETS.listedWords)
     KEYS, DATES, has(key), asanaField(key), label(key, kind), formKeys(kind)
     formParts(stage, kind, held) → { main, more }: the form's boxes at that stage. held: { key: value or null } as the person sees it (a key the task
                            has no field for is absent, and has no box). main: the stage's own, and any date held; more: the rest, behind "More dates".
                            Listed has no box before Active (Pitch, In prep) unless Asana holds one, and is never behind "More dates"
     underDev(row)          a development's home that is not listed yet
     fitsStatus(row)        may its blank Listing Status be filled in: only while its task sits in Asana's TJ New Dev, a home still under its development too
     fits(row)              may this listing be edited at all (not who may: that is GVC_SEES 'fixInAsana' and the market)
     isOn(sw, market, now)  the sync_state row of kind 'fix-write' allows this market and was checked in the last 15 minutes (`now`: when the page read it)
     isAway(sw, market, now), awaySays(what)   it is switched on, but the desktop app has gone quiet; the line that says so beside a button drawn disabled
     stored(row)            { key: value or null } as the workspace last read Asana; a field the task lacks is absent
     refuse(set, row, today, saved) → '' or the one sentence that says why { key: new value } can't be saved; saved: { key: value } what our
                            own saves put there and the workspace has not read back yet (overlay's), for the exclusive's other date
     yearWrong(day, today)  → '' or why a day can't be right at all: not a real day, before 2010, or more than ten years ahead. The app asks it too, of every
                            date the workspace sends to a listing's task (asana-write.js)
     yearOdd(key, day, today)  a day that may be right but is far from today for that date (FAR: days back, days ahead), as a year typed from habit is
     yearAsk(days)          → the question for those: days = [[label, day], ...], each said with its year
     ask(set, seen, hold)   → ask_fix's p_set, only what differs from `seen`, with the dates in `hold` that must still be there
     changes(value)         → { key: new value } without the dates that only stay
     offerOf(line, row, today) → what an Errors line offers, or null:
         { options: [{ id, label, input?, use?, set?, hold? }], pick, ask?, note?, off }
         input  the key the person types a date for (or a zip; `value`: what the box starts with); use { label, value } a button that fills it; set  the changes made as they are;
         hold  { key: date } the date the button says will stay
         pick   the person must choose one (nothing is picked for them); off  "take it off the market" is the other way out
     lineOf(rows, stored, kind, now) → the status line { kind, text, act, row } or null; rows newest first
         kind 'waiting' | 'done' | 'newer' | 'failed' | 'old' | 'unsure'; act 'look' | null: a failure is never sent again by itself, the
         form opens with what Asana holds and what was asked for
     asFix(row, now)        a zip or Elliman link saved from Facts (an asana_writes row of that field) as one of these rows, while it is on its way or
                            just landed; null once it can't be told, and any of these rows as it is
     asOf(rows, readAt, now) → the moment to judge rows by: while one of them is open, the moment they were last read. A computer that slept finds a
                            row ten minutes old that the app sent long ago, and must read it again before saying it never went
     overlay(rows, stored, now) → { key: value } the asked dates to show in place of the stored ones
     caughtUp(row, stored)  the workspace holds everything a refused row's `seen` names: "Look again" may open the form
     stale(row, now)        asked more than a day ago: a failure that old is not shown any more
     failedText(error)      what Facts and the agents card say when one of the six older fields could not be sent
     note(value, kind)      the line the history gets; said(e) a refusal by the database in plain words
     SAY                    every reason the desktop app stores on a failed row; SAID the database's; HINTS the form's

   Works in the browser (window.GVC_ASANA_FIX) and in Node (require).
   ============================================================ */
(function (global, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./words.js'));
  else global.GVC_ASANA_FIX = factory(global.GVC_WORDS);
})(typeof window !== 'undefined' ? window : globalThis, function (WORDS) {
  'use strict';

  var FIELD = 'fix', ASANA_FIELD = 'Dates and links', KIND = 'fix-write';
  var MIN = 60000, FRESH_MS = 15 * MIN, WAIT_MS = 10 * MIN, DAY_MS = 24 * 60 * MIN;
  var LINK = 'https://www.elliman.com/', LINK_MAX = 500;   // the longest real one is under 200
  /* past: today or earlier; clear: may be cleared (a deal can fall through; the quiet five are plans); sale: never on a rental;
     quiet: pitch, est. listing and the board, which the form offers no "An earlier task had" for. The order is the form's.
     listedOn (0086) is never cleared, may be a day ahead, and is loud: the form asks before it is saved (listedAsk) */
  var T = {
    pitchedOn:          { asana: '🗓️ Pitch', name: 'Pitch', date: true, clear: true, quiet: true },
    exclusiveOn:        { asana: '🗓️ Exclusive Date', name: 'Exclusive starts', date: true },
    exclusiveExpiresOn: { asana: '🗓️ Exclusive Expires', name: 'Exclusive ends', date: true },
    estListingOn:       { asana: '🗓️ Est. Listing Date', name: 'Est. listing', date: true, clear: true, quiet: true },
    listedOn:           { asana: '🗓️ Listing Date', name: 'Listed', date: true },
    acceptedOfferOn:    { asana: '🗓️ AO Date', name: 'Offer accepted', rental: 'Application accepted', date: true, past: true, clear: true },
    contractOn:         { asana: '🗓️ CS Date', name: 'Contract signed', rental: 'Lease signed', date: true, past: true, clear: true },
    boardPackageOn:     { asana: '🗓️ BPS Date', name: 'Board package', date: true, clear: true, quiet: true },
    boardInterviewOn:   { asana: '🗓️ BI Date', name: 'Board interview', date: true, clear: true, quiet: true },
    boardApprovedOn:    { asana: '🗓️ BA Date', name: 'Board approved', date: true, clear: true, quiet: true },
    ccOn:               { asana: '🗓️ CC Date', name: 'Contract closing', date: true, clear: true, sale: true },
    closedOn:           { asana: '🗓️ Closing Date', name: 'Closed', rental: 'Rented', date: true, past: true, clear: true },
    zip:                { asana: '📍 Zip', name: 'Zip' },
    listingUrl:         { asana: '🛜 Elliman Link', name: 'Elliman link' },
    /* Asana moves a task to the section its status names, and a section can bring a checklist and emails: so only the status of the section the
       task is already in, only into a blank, and always alone */
    listingStatus:      { asana: 'Listing Status', name: 'Listing Status' }
  };
  var NEW_DEV = 'TJ New Dev';
  /* a finished step ticked in Asana (0070): the row's field, the switch's row, and the one listing step the desktop app may tick itself. STEP.SAY:
     what a failed tick stores, read by the page after "Asana could not be updated: " */
  var STEP = { FIELD: 'step', KIND: 'step-write', FOLDER: /create new folder in teams files/i, UNDO_DAYS: 30, SAY: {
    old: 'it waited too long', dark: 'this is switched off right now. Change it in Asana', gone: 'the step is gone from Asana',
    wrong: 'this step isn\'t where it was. Change it in Asana', approval: 'this step needs an approval. Answer it in Asana',
    open: 'a smaller step under it is still open', hand: 'someone has changed it in Asana since. Change it there',
    cap: 'that is all the changes for today. Try again tomorrow, or change it in Asana', count: 'today\'s count of changes could not be read. Tell Matt',
    duplicate: 'the Asana task is marked as a duplicate. Tell Matt', refused: 'Asana refused the change. Tell Matt', no: 'Asana did not accept the change', busy: 'Asana is busy. Try again in a few minutes',
    away: 'Asana couldn\'t be reached. Try again', unsaved: 'Asana did not save it. Try again', maybe: 'Asana did not answer. Check Asana'
  }, SAID: {   // the database's refusals (ask_step, undo_step)
    'switched off': 'This is switched off right now. Change it in Asana instead.', 'busy': 'This step is on its way to Asana already.',
    'done already': 'It is done already. Reload the page to see it.', 'too many': 'That is a lot of steps in an hour. Try again later, or tick it in Asana.',
    'too late': 'This can\'t be undone from here any more. Change it in Asana.', 'not your market': 'You can mark steps done in your own market.',
    'not this step': 'This step can\'t be marked done here. Change it in Asana.', 'not this listing': 'Nothing was sent. In Asana, this listing\'s task isn\'t marked as ours. Check its Deal Side there.', 'not allowed': 'You can\'t change this from here.'
  } };
  var KEYS = Object.keys(T), DATES = KEYS.filter(function (k) { return T[k].date; });
  var FIRST_DAY = '2010-01-01', YEARS_AHEAD = 10, MAX_KEYS = DATES.length;   // one press may change every date (ask_fix says the same)
  /* the boxes a stage shows before "More dates"; a stage not here (a deal, or closed) shows every date but the two of before it was listed */
  var FIRST_BOXES = { 'Pitch': ['pitchedOn', 'estListingOn'], 'Prep': ['exclusiveOn', 'exclusiveExpiresOn', 'estListingOn'],
    'Live': ['exclusiveOn', 'exclusiveExpiresOn', 'listedOn', 'acceptedOfferOn'], 'Off market': ['exclusiveOn', 'exclusiveExpiresOn', 'listedOn', 'closedOn'] };
  var BEFORE_LISTED = ['Pitch', 'Prep'];

  function own(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function has(k) { return own(T, k); }
  function asanaField(k) { return has(k) ? T[k].asana : null; }
  function label(k, kind) { return !has(k) ? '' : kind === 'rental' && T[k].rental ? T[k].rental : T[k].name; }
  function formKeys(kind) { return DATES.filter(function (k) { return !(T[k].sale && kind === 'rental'); }); }
  function formParts(stage, kind, held) {
    var first = own(FIRST_BOXES, stage) ? FIRST_BOXES[stage] : DATES.filter(function (k) { return k !== 'pitchedOn' && k !== 'estListingOn'; });
    // a pitch has no deal yet: its own two and the exclusive's, and a deal date only if Asana already holds one
    var all = formKeys(kind).filter(function (k) { return held[k] !== undefined && (stage !== 'Pitch' || first.indexOf(k) !== -1 || /^exclusive/.test(k) || !!held[k]) &&
      (k !== 'listedOn' || BEFORE_LISTED.indexOf(stage) === -1 || !!held[k]); });
    var main = all.filter(function (k) { return !!held[k] || first.indexOf(k) !== -1; }), more = all.filter(function (k) { return main.indexOf(k) === -1; });
    return main.length ? { main: main, more: more } : { main: more, more: [] };
  }
  /* "Mar 14, 2027", for reading only: what goes to Asana or is compared with it is the day itself, '2027-03-14' */
  function words(d) { return WORDS.date(d, { year: true }); }
  /* the same without its year, when that is this year */
  function day(d, today) { return WORDS.date(d, { year: !today || String(d).slice(0, 4) !== String(today).slice(0, 4) }); }
  /* New York's day, whatever clock the page runs on */
  function nyDay(ms) { return (typeof module === 'object' && module.exports ? require('./markets.js') : GVC_MARKETS).nyDay(ms); }   // the one calculation
  /* the one question before a date is cleared */
  function clearAsk(keys, kind) {
    var n = keys.map(function (k) { return label(k, kind).toLowerCase(); });
    return 'Clear the ' + (n.length > 1 ? n.slice(0, -1).join(', ') + ' and ' : '') + n[n.length - 1] + ' date' + (n.length > 1 ? 's' : '') + ' in Asana?';
  }
  function listedAsk(words) { return 'Save the new Listed date? ' + words; }
  function realDay(s) {
    if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    var d = new Date(s + 'T12:00:00Z');
    return !isNaN(d) && d.toISOString().slice(0, 10) === s;
  }

  /* the year. FAR: how many days back and ahead need no question. A day still to come, typed with last year's year, is nearly a year back, and one typed
     with next year's is more than a year ahead: both fall outside. A day late in December, typed in January, never does */
  var FAR = { pitchedOn: [60, 180], listedOn: [180, 180], exclusiveOn: [180, 180], exclusiveExpiresOn: [60, 366], estListingOn: [60, 366], acceptedOfferOn: [180, 0], contractOn: [180, 0], ccOn: [60, 366], closedOn: [180, 0],
    boardPackageOn: [180, 60], boardInterviewOn: [180, 60], boardApprovedOn: [180, 60],
    devStep: [180, 550], devStart: [180, 550], devEst: [60, 1100] };   // a development's steps, the day its construction starts and its est. listing date run years ahead
  function yearWrong(d, today) {
    if (!realDay(d)) return 'Pick a real day.';
    return d < FIRST_DAY || d > (+today.slice(0, 4) + YEARS_AHEAD) + today.slice(4) ? 'Check the year: ' + words(d) + '.' : '';
  }
  function yearOdd(k, d, today) {
    if (!own(FAR, k) || !realDay(d)) return false;
    var n = Math.round((Date.parse(d + 'T12:00:00Z') - Date.parse(today + 'T12:00:00Z')) / DAY_MS);
    return n < -FAR[k][0] || n > FAR[k][1];
  }
  function yearAsk(days) { return 'Is the year right? ' + days.map(function (x) { return x[0] + ': ' + words(x[1]) + '.'; }).join(' '); }

  /* ---------- which listings ---------- */
  /* a development's home that is not listed yet: Prep in Asana's TJ New Dev section, or with no section (D169). Asana's own
     section names start with an emoji ("🏗️TJ New Dev"), so the words are looked for, never the whole name */
  function underDev(row) { var s = row.asana && row.asana.section; return !!row.dev_project_id && row.stage === 'Prep' && (!s || /TJ New Dev/i.test(s)); }
  function fits(row) { return able(row) && !underDev(row); }
  function fitsStatus(row) { return able(row) && inNewDev(row) && stored(row).listingStatus === null; }
  function inNewDev(row) { return /TJ New Dev/i.test(String((row.asana && row.asana.section) || '')); }
  function able(row) {
    var a = row && row.asana;
    return !!(row && row.id && row.market && row.side !== 'buy' && row.stage && row.stage !== 'Archived' && row.asana_gid && a && String(a.gid || '') === String(row.asana_gid) &&
      !a.gone && !/\[\s*duplicate\s*\]/i.test(String(a.name || '')));
  }
  function isOn(sw, market, now) {
    var m = sw && sw.ok === true && /^on:([A-Z,]+)$/.exec(String(sw.detail || '')), at = sw ? Date.parse(sw.checked_at) : NaN;
    return !!m && !!market && m[1].split(',').indexOf(market) !== -1 && !isNaN(at) && now - at < FRESH_MS;
  }
  /* switched on for this market, but the desktop app had not written the row for 15 minutes when the page read it (`now` is that moment) */
  function isAway(sw, market, now) { return !!sw && isOn(sw, market, Date.parse(sw.checked_at)) && !isOn(sw, market, now); }
  function awaySays(what) { return 'Matt\'s computer hasn\'t checked in, so ' + what + ' can\'t be changed from here right now. Reload this page in a few minutes, or change it in Asana.'; }

  function stored(row) {
    var f = (row && row.asana && row.asana.fields) || {}, out = {};
    KEYS.forEach(function (k) {
      if (!own(f, T[k].asana)) return;
      var v = f[T[k].asana];
      if (v === null || v === undefined || v === '') out[k] = null;
      else out[k] = T[k].date ? String(v).slice(0, 10) : String(v);
    });
    return out;
  }
  function ask(set, seen, hold) {
    var out = {};
    KEYS.forEach(function (k) {
      if (!own(set, k)) return;
      var to = set[k] === '' || set[k] === undefined ? null : set[k], from = seen[k] === undefined ? null : seen[k];
      if (to !== from) out[k] = { from: from, to: to };
    });
    if (Object.keys(out).length) Object.keys(hold || {}).forEach(function (k) { if (!own(out, k)) out[k] = { from: hold[k], to: hold[k] }; });
    return out;
  }
  function stays(p) { return same(p.from, p.to); }
  function changes(value) {
    var out = {};
    Object.keys(value || {}).forEach(function (k) { if (!stays(value[k])) out[k] = value[k].to; });
    return out;
  }

  /* ---------- what a value may be (ask_fix says the same) ---------- */
  function refuse(set, row, today, saved) {
    var keys = Object.keys(set || {}), kind = row && row.kind, now = stored(row), k, v, i;
    ['exclusiveOn', 'exclusiveExpiresOn'].forEach(function (x) { if (saved && own(saved, x)) now[x] = saved[x]; });
    if (!keys.length) return 'Nothing has changed.';
    if (keys.length > MAX_KEYS || keys.some(function (x) { return !has(x); })) return 'That can\'t be changed here.';
    if (own(set, 'listingStatus')) return keys.length === 1 && set.listingStatus === NEW_DEV && fitsStatus(row) ? '' : 'That can\'t be changed here.';
    var last = (+today.slice(0, 4) + YEARS_AHEAD) + today.slice(4);
    for (i = 0; i < keys.length; i++) {
      k = keys[i]; v = set[k];
      if (k === 'zip') { if (typeof v !== 'string' || !/^\d{5}$/.test(v)) return 'A zip is five digits.'; continue; }
      if (k === 'listingUrl') {
        if (typeof v !== 'string' || v.indexOf(LINK) !== 0 || /\s/.test(v)) return 'That isn\'t a link to a page on Elliman\'s site.';
        if (v.length > LINK_MAX) return 'That link is too long to be a page on Elliman\'s site.';
        if (now.listingUrl) return 'Asana already has an Elliman link.';
        continue;
      }
      if (T[k].sale && kind === 'rental') return 'A rental has no contract closing.';
      if (v === null) { if (!T[k].clear) return label(k, kind) + ' can be changed but not cleared.'; continue; }
      if (!realDay(v)) return 'Pick a day for ' + label(k, kind) + '.';
      if (v < FIRST_DAY || v > last) return 'Check the year for ' + label(k, kind) + ': ' + words(v) + '.';
      if (T[k].past && v > today) {
        if (k === 'closedOn') return 'Closed is only for the day it closed.' + (kind === 'rental' ? '' : ' Put the day you expect in Contract closing.');
        return label(k, kind) + ' can\'t be a day that hasn\'t come yet.';
      }
    }
    var a = own(set, 'exclusiveOn') ? set.exclusiveOn : now.exclusiveOn, b = own(set, 'exclusiveExpiresOn') ? set.exclusiveExpiresOn : now.exclusiveExpiresOn;
    if ((own(set, 'exclusiveOn') || own(set, 'exclusiveExpiresOn')) && a && b && b < a) return 'The exclusive can\'t end before it starts (' + words(a) + ').';
    return '';
  }

  /* ---------- what an Errors line offers ---------- */
  var BY_FIELD = { 'AO Date': 'acceptedOfferOn', 'CS Date': 'contractOn' };
  function offerOf(line, row, today) {
    if (!line) return null;
    if (line.code === 'M10') return ((line.values || {}).missing || []).indexOf('Listing Status') !== -1 && fitsStatus(row)
      ? { options: [{ id: 'status', label: 'Set it to ' + NEW_DEV, set: { listingStatus: NEW_DEV } }], pick: false, off: false } : null;
    if (!fits(row)) return null;
    var v = line.values || {}, kind = row.kind, now = stored(row);
    var one = function (o, more) { var x = { options: [].concat(o), pick: false, off: false }; Object.keys(more || {}).forEach(function (k) { x[k] = more[k]; }); return x; };
    switch (line.code) {
      case 'M9': case 'M27': return one({ id: 'end', label: 'New end date', input: 'exclusiveExpiresOn' }, { off: true });
      case 'M15': return now.estListingOn === undefined ? null : one({ id: 'est', label: 'New est. listing date', input: 'estListingOn' });
      case 'M34': return kind === 'rental' ? null : one([{ id: 'closed', label: 'It closed on', input: 'closedOn' }, { id: 'expect', label: 'New expected closing', input: 'ccOn' }],
        { pick: true, note: 'This fills in the date only. Once it has closed, change its stage too, on its page or in Asana.' });
      case 'M33': {
        var c = now.closedOn;   // Asana's own, as last read: never the line's older copy
        if (!c) return null;
        if (kind === 'rental') return one([{ id: 'clear', label: 'Clear the date', set: { closedOn: null } }, { id: 'closed', label: 'It closed on', input: 'closedOn' }], { pick: true });
        if (!now.ccOn) return one({ id: 'move', label: 'Move ' + words(c) + ' to Contract closing', set: { closedOn: null, ccOn: c }, hold: { ccOn: c } });
        if (now.ccOn === c) return one({ id: 'keep', label: 'Clear Closed in Asana and keep ' + words(c) + ' in Contract closing', set: { closedOn: null }, hold: { ccOn: c } });
        return one([{ id: 'keep', label: words(now.ccOn) + ' (Contract closing now)', set: { closedOn: null }, hold: { ccOn: now.ccOn } }, { id: 'move', label: words(c) + ' (Closed now)', set: { closedOn: null, ccOn: c }, hold: { ccOn: c } }],
          { pick: true, ask: 'Which day do you expect to close?', note: 'Closed is cleared either way.' });
      }
      case 'M5': return one({ id: 'closed', label: label('closedOn', kind), input: 'closedOn', use: realDay(v.de) && v.de <= today ? { label: 'Use Elliman\'s date, ' + words(v.de), value: v.de } : null });
      case 'M23': { var m = own(BY_FIELD, v.missing) ? BY_FIELD[v.missing] : null; return m ? one({ id: 'date', label: label(m, kind), input: m }) : null; }
      case 'M24': {
        // every date the line names, the closing and board dates too (v.also, by our own keys). One changed in Asana since the line was written may be the new deal's: then nothing is offered until the next check
        var set = {}, left = Object.assign({}, v.also, v.aoDate ? { acceptedOfferOn: v.aoDate } : {}, v.csDate ? { contractOn: v.csDate } : {});
        var ks = DATES.filter(function (k) { return own(left, k) && realDay(left[k]) && T[k].clear && !(T[k].sale && kind === 'rental'); });
        if (ks.some(function (k) { return now[k] && now[k] !== left[k]; })) return null;
        ks = ks.filter(function (k) { return now[k] || !own(v.also || {}, k); });   // one of those cleared there already isn't named
        ks.forEach(function (k) { set[k] = null; });
        var names = ks.map(function (k) { return label(k, kind); }), last = names.pop();
        return last ? one({ id: 'clear', label: 'Clear ' + (names.length ? names.join(', ') + ' and ' : '') + last + ' in Asana', set: set }) : null;
      }
      case 'M26': return /^\d{5}$/.test(String(v.de || '')) ? one({ id: 'zip', label: 'Use Elliman\'s zip, ' + v.de, set: { zip: String(v.de) } }) : null;
      case 'M43': return v.disagree ? one({ id: 'zip', label: 'Zip', input: 'zip' }, { note: 'Our records disagree about this zip, so the box is blank. Check which one is right before you type it.' })
        : one(Object.assign({ id: 'zip', label: 'Zip', input: 'zip' }, /^\d{5}$/.test(String(v.de || '')) ? { value: String(v.de) } : {}));
      case 'M7': return line.key === 'M7:elliman' && String(v.paste || '').indexOf(LINK) === 0 ? one({ id: 'link', label: 'Put the Elliman link in Asana', set: { listingUrl: String(v.paste) } }) : null;
      default: return null;
    }
  }

  /* the line in as few words as its form needs, said only where Fix it here is drawn (it asks the rest); null keeps the check's own words */
  function brief(line, today) {
    var v = (line && line.values) || {}, words = function (d) { return day(d, today); };
    switch (line && line.code) {
      case 'M15': return realDay(v.estListingOn) ? 'Est. listing date was ' + words(v.estListingOn) : null;
      case 'M34': return realDay(v.ccOn) ? 'Closing was due ' + words(v.ccOn) + '. Did it close?' : null;
      case 'M9': return realDay(v.exclusiveExpiresOn) ? 'Exclusive ended ' + words(v.exclusiveExpiresOn) : null;
      case 'M27': return realDay(v.exclusiveExpiresOn) ? 'Exclusive ends ' + words(v.exclusiveExpiresOn) : null;
      case 'M43': return v.disagree ? null : 'No zip code' + (v.de ? '. Elliman says ' + v.de : '');
      case 'M10': return (v.missing || []).join() === 'Listing Status' ? 'No Listing Status in Asana' : null;
      case 'M7': return line.key === 'M7:elliman' ? 'No Elliman link in Asana' : null;
      default: return null;
    }
  }

  /* ---------- the sentences ---------- */
  /* every reason a failed row can store (the six older fields' rows too). Shown after "Asana could not be updated: ", so each starts lower-case
     or with "Asana" and ends without a full stop. After every one but `maybe` and `unsure`, nothing was changed. */
  var SAY = {
    changed: 'Asana has something newer',
    initials: 'an agent has no initials in Asana yet. Tell Matt',
    field: 'the Asana task has no field for that. Tell Matt',
    number: 'Asana takes only a number there',
    year: 'the year can\'t be right. Check the date and save it again',
    choice: 'Asana has no such choice. Tell Matt',
    zipList: 'Asana\'s list of zips does not have this one. Ask Matt to add it there, then choose it on the Asana task',   // Facts sends an unchanged zip only once
    link: 'this listing\'s Asana link has changed. Tell Matt',
    fit: 'this listing can\'t be changed from here any more. Change it in Asana',
    duplicate: 'the Asana task is marked as a duplicate. Tell Matt',
    dark: 'this is switched off right now. Change it in Asana',
    cap: 'that is all the changes for today. Change it in Asana',
    count: 'today\'s count of changes could not be read. Tell Matt',
    old: 'it waited too long',
    busy: 'Asana is busy. Try again in a few minutes',
    gone: 'the Asana task is gone',
    refused: 'Asana refused the change. Tell Matt',
    no: 'Asana did not accept the change',
    unsaved: 'Asana did not save it',
    person: 'whoever asked can\'t change this listing now',
    away: 'Asana couldn\'t be reached',
    maybe: 'Asana did not answer. Check Asana',
    unsure: 'it took too long. Check Asana',
    wrong: 'something went wrong. Tell Matt'
  };
  var SAID = {
    'switched off': 'This can\'t be changed from here right now. Change it in Asana, or reload the page and try again in a few minutes.',
    'busy': 'Asana is being updated for this listing right now. Try again in a few minutes.',
    'too many': 'That is a lot of changes in an hour. Try again later, or change it in Asana.',
    'not your market': 'You can change dates on listings in your own market.',
    'not this listing': 'This listing can\'t be changed here. Change it in Asana.',
    'no field': 'This listing\'s Asana task has no field for that. Tell Matt.',
    'changed': 'Asana has changed since this page loaded. Reload the page and look again.',
    'bad date': 'One of the dates can\'t be right. Check them and save again.',
    'bad value': 'That can\'t be saved here. Change it in Asana.'
  };
  var NOT_SENT = 'The change did not go through. Try again.', LOST = 'No answer came back, so it may have been sent. Load the page again to see.';
  var WHERE = 'Saved in Asana, on this listing\'s task.';   // every form says it
  var HINTS = { ccOn: 'The day you expect to close.', closedOn: 'Only once it has closed.' };
  var CLOSED_WORDS = { waited: 'Asana\'s new date has not reached this page yet. Look at it in Asana.', reading: 'Reading Asana\'s new date…' };

  /* a change of another kind is on its way for the same listing (the trigger one_ask_at_a_time): which one, or '' */
  var OTHER = { stage: 'stage', fix: 'dates', name: 'address', price: 'price', contract: 'contract price' };
  function onItsWay(e) {
    var m = /busy with the (stage|fix|name|price|contract)/.exec(String((e && e.message) || ''));
    return m ? 'A change to this listing\'s ' + OTHER[m[1]] + ' is on its way to Asana. Try again in a few minutes.' : '';
  }
  /* none of our own refusals: not sent at all (property-library.js says why), refused, or sent with its answer lost on the way, when it may be saved all the same */
  function unsaid(e) {
    if (e && e.unsent) return e.reach || e.signIn ? e.message : NOT_SENT;
    if (e && e.status === 401) return 'Your sign-in has ended. Reload the page, sign in, and try again.';
    return e && e.status && e.status < 500 ? NOT_SENT : LOST;
  }
  function stepSaid(e) { return said(e, STEP.SAID); }
  function said(e, list) {
    var m = String((e && e.message) || ''), other = onItsWay(e);
    if (other) return other;
    list = list || SAID;
    for (var k in list) if (own(list, k) && m.indexOf(k) !== -1) return list[k];
    return WORDS && WORDS.refused(e) ? WORDS.REFUSED : unsaid(e);
  }
  function shown(k, v) { return T[k].date ? words(v) : String(v); }

  /* ---------- while and after it is saved ---------- */
  function age(iso, now) { var t = Date.parse(iso); return isNaN(t) ? Infinity : now - t; }
  function open(w) { return w.status === 'waiting' || w.status === 'working'; }
  function landed(w, now) { return w.status === 'done' && age(w.done_at || w.asked_at, now) < WAIT_MS; }
  function pair(w, k) { return w && w.value && own(w.value, k) ? w.value[k] : null; }
  function same(a, b) { return (a === undefined || a === '' ? null : a) === (b === undefined || b === '' ? null : b); }
  /* the stored value is "the old one" for this row's change of k: the row's own from, or the from or to of an earlier save of that key
     that landed in the last ten minutes. Any other value is Asana's own word since, and is what the page shows. */
  function isOld(rows, i, k, v, now) {
    if (same(v, pair(rows[i], k).to)) return false;
    if (same(v, pair(rows[i], k).from)) return true;
    return rows.slice(i + 1).some(function (w) { var p = landed(w, now) && pair(w, k); return !!p && (same(v, p.from) || same(v, p.to)); });
  }
  function asFix(w, now) {
    if (w.field === FIELD) return w;
    if (!has(w.field) || w.value === null || w.value === undefined || !(landed(w, now) || (open(w) && age(w.asked_at, now) < WAIT_MS))) return null;
    var was = w.seen && w.seen.v, v = {};
    v[w.field] = { from: was === null || was === undefined || was === '' ? null : String(was), to: String(w.value) };
    return Object.assign({}, w, { field: FIELD, value: v });
  }
  function overlay(rows, held, now) {
    var out = {}, done = {};
    (rows || []).forEach(function (w, i) {
      var live = open(w) && age(w.asked_at, now) < WAIT_MS;
      if (w.field !== FIELD || !(live || landed(w, now))) return;
      Object.keys(w.value || {}).forEach(function (k) {
        if (!has(k) || done[k]) return;
        done[k] = true;
        if (live || isOld(rows, i, k, held[k], now)) out[k] = pair(w, k).to;
      });
    });
    return out;
  }
  function newerText(w, kind) {
    var s = w.seen && typeof w.seen === 'object' ? w.seen : {}, ks = KEYS.filter(function (k) { return own(s, k); });
    var has_ = ks.filter(function (k) { return s[k] !== null && s[k] !== ''; }), none = ks.filter(function (k) { return has_.indexOf(k) === -1; });
    if (!ks.length) return 'Not saved. ' + SAY.changed + '.';
    return 'Not saved.' + (has_.length ? ' Asana already says ' + has_.map(function (k) { return shown(k, s[k]) + ' for ' + label(k, kind); }).join(' and ') + '.' : '') +
      (none.length ? ' Asana has nothing for ' + none.map(function (k) { return label(k, kind); }).join(' or ') + ' now.' : '');
  }
  var OLD = 'It waited too long, so nothing was sent.', UNSURE = 'We can\'t tell if Asana took it. Check Asana before trying again.';
  function asOf(rows, readAt, now) { return readAt && (rows || []).some(function (w) { return w && open(w); }) ? Math.min(readAt, now) : now; }
  function lineOf(rows, held, kind, now) {
    var w = (rows || [])[0];
    if (!w || w.field !== FIELD) return null;
    var say = function (k, text, act) { return { kind: k, text: text, act: act || null, row: w }; };
    if (open(w)) {
      if (age(w.asked_at, now) < WAIT_MS) return say('waiting', 'Saving to Asana. This takes about a minute.');
      if (age(w.asked_at, now) >= DAY_MS) return null;
      return w.status === 'waiting' ? say('old', OLD, 'look') : say('unsure', UNSURE);
    }
    if (w.status === 'done') {
      return landed(w, now) && Object.keys(w.value || {}).some(function (k) { return has(k) && isOld(rows, 0, k, held[k], now); })
        ? say('done', 'Asana has it. This page catches up in a minute or two.') : null;
    }
    if (w.status !== 'failed' || stale(w, now)) return null;
    var e = String(w.error || '').trim().replace(/[.\s]+$/, '');
    if (e === SAY.changed) return say('newer', newerText(w, kind), 'look');
    var c = changes(w.value);
    // Asana says it already, an unanswered one that landed after all too. Not when an earlier save of the same date landed minutes ago as something else:
    // the stored copy may still be from before that one, and says nothing about Asana yet
    var behind = (e === SAY.maybe || e === SAY.unsure) && Object.keys(c).some(function (k) { return rows.slice(1).some(function (r) { var p = landed(r, now) && pair(r, k); return !!p && !same(p.to, c[k]); }); });
    if (!behind && Object.keys(c).every(function (k) { return same(held[k], c[k]); })) return null;
    if (e === SAY.maybe) return say('unsure', 'Asana did not answer. Check Asana before trying again.');
    if (e === SAY.unsure) return say('unsure', UNSURE);
    if (e === SAY.old) return say('old', OLD, 'look');
    return say('failed', 'Asana could not be updated: ' + (e || SAY.wrong) + '. Nothing changed.', 'look');
  }
  function stale(w, now) { return age(w && w.asked_at, now) >= DAY_MS; }
  function caughtUp(w, held) { var s = (w && w.seen) || {}; return Object.keys(s).every(function (k) { return same(s[k], held[k]); }); }

  function note(value, kind) {
    return KEYS.filter(function (k) { return own(value || {}, k) && !stays(value[k]); }).map(function (k) {
      var p = value[k], n = label(k, kind);
      if (k === 'listingUrl') return n + ' filled in';
      return p.to === null ? n + ' cleared' + (p.from ? ' (it was ' + shown(k, p.from) + ')' : '')
        : p.from ? n + ' changed from ' + shown(k, p.from) + ' to ' + shown(k, p.to) : n + ' set to ' + shown(k, p.to);
    }).join('; ') + ', in Asana';
  }

  /* a failed row of one of the six older fields (zip, lot size, county, map link, Elliman link, agents), as Facts and the agents card say it.
     A row from before the fixed sentences holds raw text: that is never shown. */
  var MANY = /^that would tell \d+ people at once, and the limit is \d+$/;   // the 50 stop's own words (helper/notices.js)
  function failedText(error) {
    var e = String(error || '').trim().replace(/[.\s]+$/, '');
    if (e === SAY.maybe) return 'Asana did not answer. Check Asana before trying again.';
    if (e === SAY.changed) return 'Not saved in Asana: it already has a different value there.';
    return 'Asana could not be updated: ' + (MANY.test(e) || Object.keys(SAY).some(function (k) { return SAY[k] === e; }) ? e : SAY.wrong) + '.';
  }

  return { FIELD: FIELD, ASANA_FIELD: ASANA_FIELD, KIND: KIND, WAIT_MS: WAIT_MS, FRESH_MS: FRESH_MS, KEYS: KEYS, DATES: DATES, TABLE: T, LINK: LINK, MAX_KEYS: MAX_KEYS,
    has: has, asanaField: asanaField, label: label, formKeys: formKeys, formParts: formParts, words: words, show: shown, nyDay: nyDay, realDay: realDay, FAR: FAR, yearWrong: yearWrong, yearOdd: yearOdd, yearAsk: yearAsk, clearAsk: clearAsk, listedAsk: listedAsk, NEW_DEV: NEW_DEV, STEP: STEP, underDev: underDev, inNewDev: inNewDev, fits: fits, fitsStatus: fitsStatus, isOn: isOn, isAway: isAway, awaySays: awaySays, stored: stored, ask: ask, asFix: asFix, changes: changes, refuse: refuse, offerOf: offerOf, brief: brief,
    SAY: SAY, SAID: SAID, NOT_SENT: NOT_SENT, LOST: LOST, unsaid: unsaid, HINTS: HINTS, WHERE: WHERE, CLOSED_WORDS: CLOSED_WORDS, said: said, onItsWay: onItsWay, stepSaid: stepSaid, asOf: asOf, lineOf: lineOf, stale: stale, overlay: overlay, caughtUp: caughtUp, note: note, failedText: failedText, same: same };
});
