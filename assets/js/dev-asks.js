/* ============================================================
   DEV ASKS: what a person may change in Asana about a new house or development from the workspace, what each value may be, and every
   sentence they read. Read by the pages (job-page/dev-edit.js, pipeline-edit.js) and the desktop app (helper/dev-asks.js); ask_dev() in the
   database holds the same limits, and scripts/test-dev-asks-db.js holds it to this file.

     KINDS                  dates (a step's dates), step (a new step), house (a New Jersey house's own task), line (a pipeline line), newline
     KIND                   the switch's row in sync_state; its detail reads 'on:dates:NJ,step:NJ' or 'off'
     SECTIONS               the pipeline's sections, by Asana's names
     problem(kind, value, today) → null, or the one sentence that says why the value can't be saved
     said(error)            the database's refusal, as a sentence
     failed(kind, error)    a failed ask's stored reason, as the page says it
     question(kind, o)      what is asked before it is sent; o { line: true } a house whose pipeline task is used, o { section } a line moved there
     switchHas(row, kind, market, now)   the desktop app said within 15 minutes that this is on there
     switchAway(row, kind, market, now)  it is on there, but the desktop app had gone quiet at `now` (when the page read it)
     switchWord(on)         { dates: ['NJ'] } → 'on:dates:NJ', none → 'off'
     phasesOf(schedule)     where a new step can go: [{ label, section } | { label, parentGid, section }], each section then its phases, finished phases last
     houseName(address, lot) → '315 Forman Ave (House 2)'
     taskLink(gid)           → the task's own page in Asana
     client(call, every)     the pages' way to ask: sw() → the switch's row; ask(kind, dev, gid, value, seen) → the ask's row;
                             wait(row, still) → that row once it is done or failed, null after ten minutes or once still() is false
     sameName(a, b)         one name, whatever its capitals and spaces
   Dates are 'YYYY-MM-DD'.
   ============================================================ */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.GVC_DEV_EDIT = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  var KIND = 'dev-asks', KINDS = ['dates', 'step', 'house', 'line', 'newline'], FRESH_MS = 15 * 60000, WAIT_MS = 10 * 60000;
  var SECTIONS = ['Imminent', 'Active', 'DD/Approvals', 'Pause', 'Closed', 'Graveyard'], LEAVES = ['Closed', 'Graveyard'];
  var NAME_MAX = 200, UNITS_MAX = 2000, FIRST_DAY = '2010-01-01', YEARS_AHEAD = 10;
  var KEYS = { dates: ['start', 'due'], step: ['name', 'parentGid', 'section', 'start', 'due'], house: ['lot'], line: ['section', 'est', 'units'], newline: ['name', 'state', 'town', 'units', 'est', 'section'] };

  var SAY = {
    old: 'it waited too long. Nothing was changed. Try again',
    dark: 'this is switched off right now. Nothing was changed',
    wrong: 'it isn\'t where it was in Asana. Nothing was changed. Look at it there',
    gone: 'it is gone from Asana. Nothing was changed',
    done: 'the step is done in Asana already. Nothing was changed',
    bought: 'its pipeline line in Asana is our own purchase, not the house. Nothing was changed. Ask Matt',
    client: 'its Deal Side in Asana says it is a client\'s deal. Nothing was changed. Look at it there',
    duplicate: 'it is marked as a duplicate in Asana. Nothing was changed. Look at it there',
    phase: 'the step has smaller steps under it now. Change it in Asana',
    timed: 'the step has a time of day in Asana. Change it there',
    changed: 'Asana has something newer. Nothing was changed',
    person: 'whoever asked can\'t change this market now. Nothing was changed',
    there: 'it is in Asana already. Nothing was added',
    long: 'Asana\'s list is too long to check. Nothing was changed. Ask Matt',
    left: 'its pipeline line is in Closed or Graveyard. Nothing was changed. Move the line first if this house is going ahead',
    unclear: 'Asana has a task that may be this one already. Nothing was made. Ask Matt',
    devHere: 'a development on New Dev may be this one already. Nothing was added. Look for it there',
    noPlace: 'Asana has no single place by that name. Nothing was changed. Ask Matt',
    noField: function (name, choice) { var n = tidy(String(name).replace(/^[^A-Za-z0-9#]+/, '')); return 'Asana has no “' + n + '” field' + (choice ? ' with the choice “' + choice + '”' : ' that the workspace can find') + '. Nothing was changed. Ask Matt'; },
    half: 'the house is in TJ New Dev now, but its details were not filled in. Press it again to finish',
    halfSeen: 'the house is in TJ New Dev now, but somebody changed it in Asana meanwhile, so the rest was not filled in. Look at it there',
    halfLine: 'only part of it was saved. Look at what Asana has now',
    cap: 'that is all the changes for today. Try tomorrow, or change it in Asana',
    count: 'today\'s count of changes could not be read. Nothing was changed. Tell Matt',
    refused: 'Asana refused it. Nothing was changed. Tell Matt',
    no: 'Asana did not accept it. Nothing was changed',
    busy: 'Asana is busy. Nothing was changed. Try again in a few minutes',
    away: 'Asana couldn\'t be reached. Nothing was changed. Try again',
    ours: 'the workspace\'s own records couldn\'t be reached, so it wasn\'t sent. Nothing was changed. Try again',
    cut: 'it was interrupted before it was sent. Nothing was changed. Try again',
    unsent: 'it couldn\'t be sent. Nothing was changed. Tell Matt',
    unsaved: 'Asana did not save it. Try again',
    maybe: 'Asana did not answer. Check Asana',
    maybeAdded: 'Asana did not answer, so it may have been added. Ask again and it will be found, not added twice'
  };
  /* the 50 stop's own words (helper/notices.js), with what it means here */
  var NOTHING = '. Nothing was changed', MANY = /^that would tell \d+ people at once, and the limit is \d+\. Nothing was changed$/;
  var SAID = {
    'not allowed': 'You can\'t change this from here.',
    'not your market': 'You can change this in your own market.',
    'switched off': 'This can\'t be changed from here right now. Change it in Asana, or reload the page and try again in a few minutes.',
    'not this': 'This can\'t be changed from here. Change it in Asana.',
    'bad value': 'Asana can\'t take that. Check what you typed.',
    'busy': 'Another change to this is on its way to Asana, so yours wasn\'t sent. Try again once it\'s there.',
    'too many': 'That is a lot of changes in an hour. Try again later, or use Asana.'
  };

  function own(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function blank(v) { return v === null || v === undefined || v === ''; }
  function MK() { return typeof module === 'object' && module.exports ? require('./markets.js') : GVC_MARKETS; }
  function AD() { return typeof module === 'object' && module.exports ? require('./address-aliases.js') : GVC_ADDR; }
  function tidy(s) { return String(s === null || s === undefined ? '' : s).replace(/\s+/g, ' ').trim(); }
  function sameName(a, b) { return tidy(a).toLowerCase() === tidy(b).toLowerCase(); }
  /* what a pipeline line is called, however it is typed: accents, dots, capitals, "The", a bracket, and for an address its ending (Ave, Avenue) and what follows it */
  var TYPE = /\s(?:avenue|ave|av|street|st|road|rd|lane|ln|drive|dr|court|ct|place|pl|terrace|ter|boulevard|blvd|way|circle|cir|parkway|pkwy)$/, WAY = { north: 'n', south: 's', east: 'e', west: 'w', first: '1st', second: '2nd', third: '3rd', fourth: '4th', fifth: '5th', sixth: '6th', seventh: '7th', eighth: '8th', ninth: '9th', tenth: '10th' };
  function nameKey(name) {
    var s = tidy(name).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/^the\s+/, ''), lot = null, phase = null, m;
    if ((m = /\bphase[\s-]*([0-9a-z]+)/.exec(s))) { phase = { i: '1', ii: '2', iii: '3', iv: '4', v: '5', one: '1', two: '2', three: '3', four: '4', five: '5' }[m[1]] || m[1]; s = tidy(s.replace(m[0], ' ').replace(/\(\s*\)/, ' ').replace(/[\s,-]+$/, '')); }
    s = s.replace(/\b(?:highway|hwy|route|rte|rt)\.?\s*#?\s*(?=\d)/, 'route ').replace(/\bsaint\s+(?=\S)/g, 'st ').replace(/\bst\.\s*(?=[a-z])/g, 'st ');   // one road, and one saint, however it is written
    var words = function (x) { return x.replace(/[a-z]+/g, function (w) { return WAY.hasOwnProperty(w) ? WAY[w] : w; }); };
    if (/^\d+[a-z]?(?:\s*-\s*\d+)?\s/.test(s)) {   // a house number: "1st Residences" is a name
      if ((m = /(?:\b(?:house|home|lot|unit)\s*#?|\s-|[#,])\s*(\d+)\s*\)?$/.exec(s))) { lot = m[1]; s = s.slice(0, m.index); }
      s = words(tidy(s.split(/\s-(?:\s|$)|,|\(/)[0].replace(/[^a-z0-9 -]/g, ' ')));
      return { street: s.replace(TYPE, ''), lot: lot, phase: phase };
    }
    s = words(tidy(s.replace(/\([^)]*\)/g, ' ')) || s);
    if (/^\d+(?:st|nd|rd|th)\s/.test(s)) s = s.replace(/\.$/, '').replace(TYPE, '');   // "1st Avenue" is "First Ave"
    return { name: s.replace(/&/g, ' and ').replace(/[^a-z0-9]/g, ''), phase: phase };
  }
  function townKey(t) { var s = tidy(t).toLowerCase(); return (s.replace(/[.,]/g, ' ').replace(/\b(?:township|twp|borough|boro|nj|fl)\b/g, ' ') || s).replace(/[^a-z0-9]/g, ''); }
  /* may these two lines be one place? "Delray" may be "Delray Beach", so one town that starts another tells nothing. Two different towns, where both are known, are two places; so are two different homes of one lot, and two phases */
  function near(a, b, townA, townB) {
    var x = nameKey(a), y = nameKey(b), t = townKey(townA), u = townKey(townB);
    if (t && u && t.indexOf(u) !== 0 && u.indexOf(t) !== 0 || x.phase && y.phase && x.phase !== y.phase) return false;
    if (x.lot && y.lot && x.lot !== y.lot) return false;
    return (x.street ? x.street === y.street : !!x.name && x.name === y.name) || AD().names(a, b, townA || townB) || AD().names(b, a, townB || townA);   // or one holds the other: "🚧 12 Oak St", "Oak House - 12 Oak St", "12 Oak St Red Bank"
  }
  function realDay(s) {
    if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    var d = new Date(s + 'T12:00:00Z');
    return !isNaN(d) && d.toISOString().slice(0, 10) === s;
  }
  function badDay(s, today) {
    if (!realDay(s)) return 'That isn\'t a real date.';
    var last = (+today.slice(0, 4) + YEARS_AHEAD) + '-12-31';
    return s < FIRST_DAY || s > last ? 'Check the year of that date.' : null;
  }
  function badDates(v, today) {
    var s = v.start, d = v.due, bad = (blank(s) ? null : badDay(s, today)) || (blank(d) ? null : badDay(d, today));
    if (bad) return bad;
    if (!blank(s) && blank(d)) return 'A start needs a due date too.';
    return !blank(s) && s > d ? 'The start is after the due date.' : null;
  }
  function badName(n) { return typeof n !== 'string' || !tidy(n) ? 'Give it a name.' : tidy(n).length > NAME_MAX ? 'That name is too long.' : null; }
  function badUnits(u) { return typeof u !== 'number' || !isFinite(u) || Math.floor(u) !== u || u < 1 || u > UNITS_MAX ? 'Homes is a whole number, from 1 to ' + UNITS_MAX + '.' : null; }

  /* a date box half emptied reads as '': kept as PART, so it is refused and never saved as no date. The browser sends nothing when the last piece goes, so Delete and Backspace are heard too */
  var PART = 'half a date';
  function dateIn(box) { return box.validity && box.validity.badInput ? PART : box.value; }
  function dateOut(v) { return v === PART ? '' : v || ''; }
  function emptied(e) { return e.type === 'keyup' && (e.key === 'Delete' || e.key === 'Backspace') && e.target.type === 'date'; }

  function problem(kind, v, today) {
    today = today || MK().nyDay();
    if (!own(KEYS, kind) || !v || typeof v !== 'object') return SAID['bad value'];
    if (Object.keys(v).some(function (k) { return KEYS[kind].indexOf(k) === -1; })) return SAID['bad value'];
    if (kind === 'dates') return badDates(v, today);
    if (kind === 'step') return badName(v.name) || (blank(v.parentGid) === blank(v.section) ? 'Choose what it goes under.' : null) || badDates(v, today);
    if (kind === 'house') return blank(v.lot) || v.lot === 1 || v.lot === 2 ? null : SAID['bad value'];
    if (kind === 'line' && !Object.keys(v).length) return 'Nothing has changed.';
    if (kind === 'newline') {
      if (badName(v.name)) return badName(v.name);
      if (v.state !== 'NJ' && v.state !== 'FL') return 'Choose New Jersey or Florida.';
      if (tidy(v.town).length > 80) return 'That town is too long.';
    }
    if ((kind === 'newline' || own(v, 'section')) && SECTIONS.indexOf(v.section) === -1) return 'Choose where it is in the pipeline.';
    return (blank(v.est) ? null : badDay(v.est, today)) || (blank(v.units) ? null : badUnits(v.units));
  }

  function said(e) {
    var m = String((e && e.message) || e || ''), hit = Object.keys(SAID).filter(function (k) { return m.indexOf(k) !== -1; }).sort(function (a, b) { return b.length - a.length; })[0];
    if (hit) return SAID[hit];
    if (e && (e.signIn || e.unsent && e.reach || /^Couldn't reach sign-in/.test(m))) return m;   // stopped before anything was sent: signed out, offline
    if (e && e.status === 401) return (typeof module === 'object' && module.exports ? require('./words.js') : GVC_WORDS).ranOut('It wasn\'t sent');
    return e && (e.unsent || e.status && e.status < 500) ? 'It couldn\'t be sent. Try again.' : 'No answer came back, so it may have been sent. Load the page again to see.';
  }
  var NO_FIELD = /^Asana has no “[^”]{1,60}” field(?: with the choice “[^”]{1,60}”| that the workspace can find)\. Nothing was changed\. Ask Matt$/;   // SAY.noField
  /* only a sentence of ours is ever shown */
  function failed(kind, error) {
    var e = String(error || ''), known = MANY.test(e) || NO_FIELD.test(e) || Object.keys(SAY).some(function (k) { return SAY[k] === e; });
    // what may have gone through is never called "not saved"
    if (e === SAY.halfLine) return 'Only part of it was saved. Look at what Asana has now.';
    if (e === SAY.maybeAdded) return 'Asana did not answer, so it may have been added. Try again: it won\'t be added twice.';
    if (!known || e === SAY.maybe) return 'Asana did not answer, so it may have been changed. Check Asana.';
    return (kind === 'step' || kind === 'newline' ? 'Not added: ' : kind === 'house' ? (e === SAY.half || e === SAY.halfSeen ? 'Not finished: ' : 'Not made: ') : 'Not saved: ') + e + '.';
  }

  function question(kind, o) {
    o = o || {};
    if (kind === 'dates') return 'This changes it in Asana. The step\'s person may get a notice. Later steps usually stay where they are; you\'ll see here if one linked right after it moved or now overlaps.';
    if (kind === 'step') return 'This adds the step in Asana, with nobody assigned to it.';
    if (kind === 'house') return (o.line ? 'Add this house to TJ New Dev in Asana? It uses the house\'s pipeline task, so there is no second one.' + (o.name ? ' If its title isn\'t the address, it becomes ' + o.name + '.' : '') : 'Make this house\'s task in Asana? It goes in TJ New Dev and the pipeline.') +
      ' Asana adds New Jersey\'s people to it, and they may get a notice.';
    if (kind === 'newline') return 'This adds it to Asana\'s pipeline list.';
    return (LEAVES.indexOf(o.section) !== -1 ? 'Move this to ' + o.section + ' in Asana\'s pipeline list? ' + (o.dev ? 'Its development stays on this page.' : 'It leaves the open list here.') : 'This changes Asana\'s pipeline list.') +
      (o.listing === 'maybe' ? ' If it is a listing\'s own task, its date changes on the listing too.' : o.listing ? ' It is the listing\'s own task, so its date changes on the listing too.' : '');
  }

  function switchHas(row, kind, market, now) {
    var at = row ? Date.parse(row.checked_at) : NaN, d = String((row && row.detail) || '');
    return !!row && row.ok === true && !isNaN(at) && (now === undefined ? Date.now() : +now) - at < FRESH_MS && d.slice(0, 3) === 'on:' && d.slice(3).split(',').indexOf(kind + ':' + market) !== -1;
  }
  function switchAway(row, kind, market, now) { return !!row && switchHas(row, kind, market, Date.parse(row.checked_at)) && !switchHas(row, kind, market, now); }
  function switchWord(on) {
    var all = [];
    KINDS.forEach(function (k) { ((on || {})[k] || []).forEach(function (m) { all.push(k + ':' + m); }); });
    return all.length ? 'on:' + all.join(',') : 'off';
  }

  function phasesOf(schedule) {
    var tasks = ((schedule && schedule.tasks) || []), has = {}, open = [], over = [], seen = [];
    var bare = function (s) { return String(s || '').replace(/^\s*\d+[.)]\s*/, '').trim(); };
    tasks.forEach(function (t) { if (t.parentGid) has[t.parentGid] = true; });
    tasks.forEach(function (t) { if (!t.parentGid && t.section && seen.indexOf(t.section) === -1) seen.push(t.section); });
    seen.forEach(function (s) {
      open.push({ label: bare(s), section: s });
      tasks.forEach(function (t) {
        if (t.parentGid || t.section !== s || !has[t.gid] || !tidy(t.name)) return;
        (t.completed ? over : open).push({ label: tidy(t.name), parentGid: t.gid, section: s });
      });
    });
    return open.concat(over);
  }
  /* the step whose day is the completion date shown (overview.asanaOpen.tco, kept by the Asana read): the one open certificate of occupancy. null with
     more than one open step of such a name, or a day that isn't that step's: the next read says which counts */
  var CO = /\btco\b|substantial completion|certificate of occupancy|^co\b/i;   // as asana-map.js reads one
  function completionStep(tasks, asanaOpen) {
    var cos = (tasks || []).filter(function (t) { return t && !t.completed && CO.test(String(t.name || '').trim()); });
    return asanaOpen && 'tco' in asanaOpen && cos.length === 1 && (cos[0].dueOn ? String(cos[0].dueOn).slice(0, 10) : null) === asanaOpen.tco ? cos[0] : null;
  }
  function taskLink(gid) { return 'https://app.asana.com/0/0/' + gid; }
  function houseName(address, lot) { return tidy(address) + (blank(lot) ? '' : ' (House ' + lot + ')'); }

  function client(call, every) {
    var one = function (r) { return Array.isArray(r) ? r[0] || null : r; };
    return {
      sw: function () { return call('/rest/v1/sync_state?kind=eq.' + KIND + '&select=kind,checked_at,ok,detail').then(one); },
      ask: function (kind, dev, gid, value, seen) { return call('/rest/v1/rpc/ask_dev', { method: 'POST', body: JSON.stringify({ p_kind: kind, p_dev: dev || null, p_gid: gid || null, p_value: value, p_seen: seen || null }) }).then(one); },
      /* slow: past the ten minutes, a look a minute for the rest of a day, so what became of it is said on a page left open */
      wait: function (row, still, slow) {
        var end = Date.parse(row.asked_at) + (slow ? 24 * 3600000 : WAIT_MS);
        return new Promise(function (tell) {
          var look = function () {
            if (!still() || !(Date.now() < end)) return tell(null);
            setTimeout(function () {
              if (!still()) return tell(null);
              call('/rest/v1/dev_asks?id=eq.' + encodeURIComponent(row.id) + '&select=*').then(function (r) { var a = one(r); if (a && (a.status === 'done' || a.status === 'failed')) tell(a); else look(); }, look);
            }, every || (slow ? 60000 : 4000));
          };
          look();
        });
      }
    };
  }

  return { KIND: KIND, KINDS: KINDS, KEYS: KEYS, SECTIONS: SECTIONS, LEAVES: LEAVES, SAY: SAY, SAID: SAID, NOTHING: NOTHING, MANY: MANY, FRESH_MS: FRESH_MS, WAIT_MS: WAIT_MS, NAME_MAX: NAME_MAX, UNITS_MAX: UNITS_MAX, PART: PART, dateIn: dateIn, dateOut: dateOut, emptied: emptied,
    problem: problem, said: said, failed: failed, question: question, switchHas: switchHas, switchAway: switchAway, switchWord: switchWord, phasesOf: phasesOf, completionStep: completionStep, houseName: houseName, taskLink: taskLink, client: client, sameName: sameName, near: near, tidy: tidy };
});
