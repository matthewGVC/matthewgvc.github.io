/* ============================================================
   ADDRESS FIX: a listing's street and unit put right from its page ("Fix the address").

   One set of rules, read by the page (job-page/address-ask.js), the desktop app's writer (helper/address-write.js) and the sync
   (helper/asana/apply.js); ask_name() (the fix-the-address migration) holds an SQL copy of the name's shape. Asana stays the master: the page
   asks, the desktop app renames the task once, and everything else follows as after a rename by hand.

   An ask is one asana_writes row: field 'name', value { from, to, address, unit }. from and to are whole task names;
   address and unit what was typed ('' for no unit).

     nameFrom({ address, unit, kind })   the task's name, as Add a listing writes one: "7 Made Up Rd - 2 (Rental)"
     partsOf(name)        → { street, unit, more }   more: the name says something beyond street, unit and "(Rental)" (a note, a town, "(House 2)")
     readsBack(address, unit, kind)      the name built from these two reads as exactly these two, letter for letter
     fits(row)            may this listing's address be fixed at all ('' yes, else the sentence); who may is GVC_SEES 'fixInAsana' and the market
     refuse(row, address, unit, others)  → '' or the one sentence; others: the other deals on its home, any stage
     valueOf(row, address, unit)         → the ask's value, as ask_name stores it
     partsChanged(value)  → { street, unit }   which of the two the person changed, against what `from` says
     folderLine(row, to)  → what happens to its folder, or ''; the follower is helper/drive-follow.js
     isOn(sw, market, now), isAway(sw, market, now)   the switch's row (kind 'name-write'), as GVC_ASANA_FIX's
     lineOf(rows, row, now) → the status line { kind, text } or null, newest row first
     unread(rows, row, now) → a landed ask the sync hasn't used yet: the next has to wait for it
     SAY what a failed row stores (takenBy(row): `taken` with the address and stage that has it; isSaid(e): one of them); SAID the database's refusals; said(e)
   ============================================================ */
(function (global, factory) {
  'use strict';
  var node = typeof module === 'object' && module.exports;
  var api = factory(function (k) {
    return node ? { A: require('./address-aliases.js'), N: require('./naming.js'), FX: require('./asana-fix.js'), W: require('./place-folder.js'), MK: require('./markets.js') }[k]
      : { A: global.GVC_ADDR, N: global.GVC_NAME, FX: global.GVC_ASANA_FIX, W: global.GVC_PLACE_FOLDER, MK: global.GVC_MARKETS }[k];
  });
  if (node) module.exports = api; else global.GVC_ADDRESS_FIX = api;
})(typeof window !== 'undefined' ? window : globalThis, function (lib) {
  'use strict';
  var FIELD = 'name', ASANA_FIELD = 'Name', KIND = 'name-write', MIN = 60000, WAIT_MS = 10 * MIN, DAY_MS = 24 * 60 * MIN;

  function tidy(s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); }
  function bare(name) { return tidy(name).replace(/\s*\(\s*rental\s*\)\s*$/i, ''); }
  function letters(s) { return String(s || '').toUpperCase().replace(/[^A-Z0-9\/&]/g, ''); }

  function nameFrom(o) {
    var unit = tidy(o.unit);
    return tidy(o.address) + (unit ? ' - ' + unit : '') + (o.kind === 'rental' ? ' (Rental)' : '');
  }
  function partsOf(name) {
    var s = lib('A').splitName(bare(name)), all = letters(bare(name)), street = letters(s.street), unit = letters(s.unit);
    var left = all.indexOf(street) === 0 ? all.slice(street.length) : null;
    var plain = left !== null && (left === unit || (!!unit && /^(APT|APARTMENT|UNIT|SUITE)/.test(left) && left.replace(/^(APARTMENT|APT|UNIT|SUITE)/, '') === unit));
    return { street: s.street, unit: s.unit, more: !plain || !!s.town || !!s.house || /[()\[\]]/.test(bare(name)) };
  }
  function readsBack(address, unit, kind) {
    var p = partsOf(nameFrom({ address: address, unit: unit, kind: kind }));
    return /^\d/.test(p.street) && p.street === tidy(address) && p.unit === tidy(unit) && !p.more;
  }

  var NO = {
    here: 'This listing\'s address can\'t be changed here. Change it in Asana.',
    off: 'This listing is off the market. Change its address in Asana.',
    dev: 'This is a development\'s home. Change its address in Asana.',
    more: 'Asana\'s name for this listing says more than the street and the unit. Change it in Asana.',
    same: 'Nothing has changed.',
    street: 'Put only the number and the street in Street, like 7 Made Up Rd. The unit goes in Unit.',
    unit: 'That unit won\'t work in Asana\'s name. Check it, or ask Matt.',
    shared: 'This home has another deal (a sale, a rental or a pitch), so its address can\'t be changed here. Ask Matt.'
  };
  function nameOf(row) { return String((row && row.asana && row.asana.name) || ''); }
  function fits(row) {
    if (row && row.dev_project_id) return NO.dev;
    if (!lib('FX').fits(row)) return NO.here;
    if (row.stage === 'Off market') return NO.off;
    return partsOf(nameOf(row)).more || !/^\d/.test(partsOf(nameOf(row)).street) ? NO.more : '';
  }
  function refuse(row, address, unit, others) {
    var no = fits(row), now = partsOf(nameOf(row)), a = tidy(address), u = tidy(unit);
    if (no) return no;
    if ((others || []).some(function (o) { return o && o.id !== row.id; })) return NO.shared;
    if (a === now.street && u === now.unit) return NO.same;
    if (!/^\d\S*\s+\S/.test(a) || a.length > 120) return NO.street;
    if (u.length > 20) return NO.unit;
    if (!readsBack(a, '', row.kind)) return NO.street;
    return readsBack(a, u, row.kind) ? '' : NO.unit;
  }
  function valueOf(row, address, unit) {
    return { from: nameOf(row), to: nameFrom({ address: address, unit: unit, kind: row.kind }), address: tidy(address), unit: tidy(unit) };
  }
  function partsChanged(v) {
    var was = partsOf(v && v.from);
    return { street: tidy(v && v.address) !== was.street, unit: tidy(v && v.unit) !== was.unit };
  }

  function norm(p) { return String(p || '').replace(/\\/g, '/').replace(/\/+/g, '/').replace(/^\/|\/$/g, ''); }
  var FOLDER = { follows: 'Its folder is renamed too, unless one with that name is already there.', stays: 'Its folder stays where it is. Ask Matt to move it.', building: 'Its folder may stay as it is. Ask Matt to check it.' };
  function folderLine(row, to) {
    var W = lib('W'), have = norm(row.drive_folder).split('/'), hood = tidy(((row.asana && row.asana.fields) || {})['📍 City/Hood']), town, want, up, wantUp;
    if (!row.drive_folder || (row.folder_state && row.folder_state !== 'linked')) return '';
    if (have.length > 1 && /^20\d\d\b.*\b(listing|rental|sale)\b/i.test(have[have.length - 1])) have.pop();   // a year folder inside the home's own
    town = lib('MK').get(row.market) && lib('MK').get(row.market).needsTownFolder && row.kind !== 'rental' ? have[have.length - 2] : '';
    if (town && hood && town.toLowerCase() !== hood.toLowerCase()) return FOLDER.stays;   // Asana names another town: the follower leaves that folder alone (wantOf, helper/backfill/check.js)
    want = W.placeFolder({ market: row.market, type: row.kind === 'rental' ? 'rental' : 'resale', name: to, town: town }).path;
    if (!want) return FOLDER.stays;
    want = norm(want).split('/');
    up = have.slice(0, -1).join('/').toLowerCase(); wantUp = want.slice(0, -1).join('/').toLowerCase();
    if (up !== wantUp) return FOLDER.stays;
    return have[have.length - 1].toLowerCase() === want[want.length - 1].toLowerCase() ? ''
      : lib('MK').get(row.market).buildingFolders && !partsOf(to).unit ? FOLDER.building : FOLDER.follows;   // a building's own folder may hold other homes'
  }

  function isOn(sw, market, now) { return lib('FX').isOn(sw, market, now); }
  /* whose the address is already, by its address and stage alone (a label can hold a seller's name): the same sentence as `taken`, with more in it */
  function takenBy(r) {
    var at = nameFrom({ address: tidy(r && r.address), unit: tidy(r && r.unit), kind: r && r.kind }), what = { Pitch: 'a pitch', Prep: 'a listing in Prep', Live: 'an Active listing', 'Accepted offer': 'a listing with an accepted offer', 'In contract': 'a listing in contract' }[r && r.stage] || 'an old deal';
    return r && tidy(r.address) ? 'we already have that address, on ' + at + ' (' + (r.asked ? 'asked for and not made yet' : r.side === 'buy' ? 'our own purchase' : what) + '). Ask Matt' : SAY.taken;
  }
  function isSaid(e) { return Object.keys(SAY).some(function (k) { return SAY[k] === e; }) || /^we already have that address, on .+ \([a-z ]+\)\. Ask Matt$/i.test(String(e || '')); }
  function isAway(sw, market, now) { return lib('FX').isAway(sw, market, now); }

  /* shown after "Not changed to <the new name>: " */
  var SAY = Object.assign({}, lib('FX').SAY, {
    renamed: 'someone had renamed it in Asana first. Check the name in Asana, and try again if it is still wrong',
    taken: 'we already have that address (it may be an old deal or an open request). Ask Matt',
    inAsana: 'another task in Asana has that address. Ask Matt',
    shared: 'another deal is on this home. Ask Matt',
    dev: 'that street is one of our developments. Ask Matt',
    unclear: 'Asana has a task that may be this same home. Ask Matt',
    many: 'there was too much to look through to be sure. Ask Matt'
  });
  var SAID = Object.assign({}, lib('FX').SAID, {
    'still reading': 'The last address change hasn\'t reached this page yet. Try again in a few minutes.',
    'another deal': NO.shared,
    'not your market': 'You can change addresses in your own market.',
    'changed': 'Someone has renamed this in Asana since the page loaded. Reload the page and look again.',
    'bad value': NO.unit
  });
  /* no answer at all: it may have been sent */
  function said(e) { return lib('FX').said(e, SAID); }

  function age(iso, now) { var t = Date.parse(iso); return isNaN(t) ? Infinity : now - t; }
  function newest(rows) { return (rows || []).filter(function (w) { return w && w.field === FIELD; }).sort(function (a, b) { return Date.parse(b.asked_at) - Date.parse(a.asked_at); })[0] || null; }
  function unread(rows, row, now) {
    var w = newest(rows), a = (row && row.asana) || {};
    if (!w || !w.value) return null;
    if (w.status === 'failed') return (w.error === SAY.maybe || w.error === SAY.unsure) && age(w.done_at || w.asked_at, now) < WAIT_MS ? w : null;
    return w.status === 'done' && age(w.done_at || w.asked_at, now) < DAY_MS && String(a.nameAsk || '') !== String(w.id) && a.name === w.value.from ? w : null;
  }
  var OLD = 'Matt\'s computer didn\'t pick up the new address in time, so nothing was changed. Try again.';
  function lineOf(rows, row, now) {
    var w = newest(rows);
    if (!w) return null;
    var say = function (k, t) { return { kind: k, text: t, row: w }; }, open = w.status === 'waiting' || w.status === 'working';
    if (open && age(w.asked_at, now) < WAIT_MS) return say('waiting', 'The new address is on its way to Asana. This takes about a minute.');
    if (open) return age(w.asked_at, now) >= DAY_MS ? null : w.status === 'waiting' ? say('old', OLD) : say('unsure', 'We can\'t tell if Asana took the new address. Check Asana before trying again.');
    if (w.status === 'done') return !unread(rows, row, now) ? null : say('done', age(w.done_at || w.asked_at, now) < WAIT_MS ? 'Asana has the new address. This page catches up in a minute or two.'
      : 'Asana has the new address, but it hasn\'t reached this page yet. Look at it in Asana.');
    if (w.status !== 'failed' || w.error === 'Replaced' || age(w.asked_at, now) >= DAY_MS || nameOf(row) === (w.value || {}).to) return null;
    if (w.error === SAY.maybe || w.error === SAY.unsure) return say('unsure', 'We can\'t tell if Asana took the new address. Check Asana before trying again.');
    return say('failed', w.error === SAY.old ? OLD : 'Not changed to ' + ((w.value || {}).to || 'the new address') + ': ' + String(w.error || SAY.wrong).replace(/[.\s]+$/, '') + '.');
  }

  return { FIELD: FIELD, ASANA_FIELD: ASANA_FIELD, KIND: KIND, WAIT_MS: WAIT_MS, DAY_MS: DAY_MS, NO: NO, FOLDER: FOLDER, SAY: SAY, SAID: SAID, takenBy: takenBy, isSaid: isSaid, tidy: tidy, nameFrom: nameFrom, partsOf: partsOf,
    readsBack: readsBack, fits: fits, refuse: refuse, valueOf: valueOf, partsChanged: partsChanged, folderLine: folderLine, isOn: isOn, isAway: isAway, said: said, newest: newest, unread: unread, lineOf: lineOf };
});
