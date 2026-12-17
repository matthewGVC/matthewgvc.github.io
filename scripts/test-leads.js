/* ============================================================
   Tests for assets/js/leads.js (stage 11d): the days, the quiet rule, every sentence, the reads.
   Plain Node, no network:  node scripts/test-leads.js
   ============================================================ */
'use strict';

const fs = require('fs'), path = require('path'), vm = require('vm');
const L = require('../assets/js/leads.js');
const WORDS = require('../assets/js/words.js');

let pass = 0;
const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}

const YEAR = 2026;
const day = (d, n) => L.addDays(d, n);
const place = (o) => Object.assign({ id: 'a', label: 'Casa Avenida\'s website', market: 'FL', devId: 'd1', listUrl: '', paused: false, unnamed: false, lastDay: '2026-12-02', daysEver: 12, usualGap: 3 }, o);
const state = (o) => L.stateOf([Object.assign({ status: 'on', list_version: 4, ever_on: true, read_at: '2026-12-14T10:05:00Z', error: null }, o)]);
const TODAY = '2026-12-14';

/* ---------- days: always New York's ---------- */
check('nyDay: late evening in New York is still that day, though it is the next day in UTC', [L.nyDay('2026-12-15T03:30:00Z'), L.nyDay('2026-07-15T03:30:00Z')], ['2026-12-14', '2026-07-14']);
check('nyDay: 05:00 UTC in winter is the evening before; a bad value is null', [L.nyDay(new Date('2026-12-14T04:59:00Z')), L.nyDay('nope')], ['2026-12-13', null]);
check('addDays and daysBetween cross months, years and leap days', [L.addDays('2026-12-30', 3), L.addDays('2028-03-01', -1), L.daysBetween('2026-11-14', '2026-12-14'), L.daysBetween('2026-12-14', '2026-12-13')], ['2027-01-02', '2028-02-29', 30, -1]);
check('the 30 days are the read day and the 29 before it', [L.WINDOW_DAYS, L.windowOf('2026-12-14')], [30, { from: '2026-11-15', to: '2026-12-14' }]);
check('inWindow: both ends in, a day either side out', [L.inWindow('2026-11-15', '2026-12-14'), L.inWindow('2026-11-14', '2026-12-14'), L.inWindow('2026-12-14', '2026-12-14'), L.inWindow('2026-12-15', '2026-12-14')], [true, false, true, false]);
check('sumWindow adds only the window', L.sumWindow([{ day: '2026-11-14', n: 5 }, { day: '2026-11-15', n: 2 }, { day: '2026-12-14', n: 3 }, { day: '2026-12-15', n: 9 }], '2026-12-14'), 5);
check('fmtDay: "14 Dec", the year only for another year', [L.fmtDay('2026-12-14', YEAR), L.fmtDay('2025-12-14', YEAR), L.fmtDay('2026-01-05', YEAR), L.fmtDay('', YEAR)], ['14 Dec', '14 Dec 2025', '5 Jan', '']);

/* ---------- reading the rows ---------- */
check('stateOf: a row, no row, an unknown status', [state({}).status, state({}).readDay, L.stateOf([]), L.stateOf(null), L.stateOf([{ status: 'maybe' }]), L.stateOf('x')], ['on', '2026-12-14', null, null, null, null]);
check('stateOf: a read after 7 p.m. in New York counts on that New York day', state({ read_at: '2026-12-15T02:00:00Z' }).readDay, '2026-12-14');
check('placesOf: no rows or not rows is null (a failed or missing read), never an empty answer', [L.placesOf([]), L.placesOf(null), L.placesOf({})], [null, null, null]);
check('placesOf: the columns, a gap that is a number', L.placesOf([{ id: 'x', label: 'L', market: 'NJ', dev_project_id: 'd', fub_list_url: '', paused: true, unnamed: false, last_lead_day: '2026-12-01', lead_days_ever: '5', usual_gap_days: '2.5' }])[0],
  { id: 'x', label: 'L', market: 'NJ', devId: 'd', listUrl: '', paused: true, unnamed: false, lastDay: '2026-12-01', daysEver: 5, usualGap: 2.5 });

/* ---------- which of the four modes ---------- */
check('mode: no state is off, whatever else', [L.mode(null, TODAY), L.mode(state({ status: 'new', ever_on: false }), TODAY), L.mode(state({ status: 'saved', ever_on: false }), TODAY), L.mode(state({ status: 'changed', ever_on: false }), TODAY)], ['off', 'off', 'off', 'off']);
check('mode: once the counts have been on, any state but on is down', [L.mode(state({ status: 'saved' }), TODAY), L.mode(state({ status: 'changed' }), TODAY), L.mode(state({ status: 'new' }), TODAY)], ['down', 'down', 'down']);
check('mode: on with a read from yesterday or today is ok; two days old is stale', [L.mode(state({ read_at: '2026-12-14T10:00:00Z' }), TODAY), L.mode(state({ read_at: '2026-12-13T10:00:00Z' }), TODAY), L.mode(state({ read_at: '2026-12-12T10:00:00Z' }), TODAY)], ['ok', 'ok', 'stale']);
check('mode: on with no read day is down; isStale uses the New York day passed in, not the clock', [L.mode(state({ read_at: null }), TODAY), L.isStale(state({ read_at: '2026-12-12T10:00:00Z' }), '2026-12-13'), L.isStale(state({ read_at: '2026-12-12T10:00:00Z' }), '2026-12-14')], ['down', false, true]);
check('showsUnavailable: down and stale only', ['off', 'down', 'stale', 'ok'].map(L.showsUnavailable), [false, true, true, false]);

/* ---------- the usual gap ---------- */
const run = (from, step, n) => Array.from({ length: n }, (_, i) => day(from, i * step));
check('usualGap: daily is 1, every third day is 3, monthly is 30', [L.usualGap(run('2026-10-01', 1, 12)), L.usualGap(run('2026-08-01', 3, 12)), L.usualGap(run('2026-01-01', 30, 10))], [1, 3, 30]);
check('usualGap: one lead day, or none, has no gap', [L.usualGap(['2026-12-01']), L.usualGap([]), L.usualGap(null)], [null, null, null]);
check('usualGap: an even number of gaps averages the two middle ones', L.usualGap(['2026-12-01', '2026-12-02', '2026-12-04', '2026-12-08', '2026-12-10']), 2);   // gaps 1 2 4 2 -> 1 2 2 4 -> 2
check('usualGap: the median of the last ten days, so fifty sign-ins one day (one day) do not matter', L.usualGap(run('2026-10-01', 2, 10).concat(['2026-10-19', '2026-10-19', '2026-10-19'])), 2);
check('usualGap: back after a five-month outage, the last ten days are daily again, so about a day', L.usualGap(['2026-01-02', '2026-01-03', '2026-01-04'].concat(run('2026-06-10', 1, 10))), 1);

/* ---------- the quiet rule ---------- */
const READ = '2026-12-14';
const quiet = (o) => L.isQuiet(place(o), READ);
check('quiet: every 3 days, 12 days of silence: yes (over 9 and over 7)', quiet({ lastDay: '2026-12-02', usualGap: 3 }), true);
check('quiet: every 3 days, 9 days of silence is not longer than three times the gap, and under 7 for a daily one never', [quiet({ lastDay: '2026-12-05', usualGap: 3 }), quiet({ lastDay: '2026-12-10', usualGap: 1 })], [false, false]);
check('quiet: a daily place needs 7 days even though 3 gaps is 3 days; at exactly 7 the rule needs more than 3 gaps and at least 7, so 7 days quiet', [quiet({ lastDay: '2026-12-08', usualGap: 1 }), quiet({ lastDay: '2026-12-07', usualGap: 1 }), quiet({ lastDay: '2026-12-06', usualGap: 1 })], [false, true, true]);
check('quiet: a monthly place is quiet only past 90 days (the unrounded figure)', [quiet({ lastDay: '2026-09-20', usualGap: 30 }), quiet({ lastDay: '2026-09-14', usualGap: 30 }), quiet({ lastDay: '2026-09-15', usualGap: 30 })], [false, true, false]);
check('quiet: the unrounded gap decides (2.4 x 3 = 7.2)', [quiet({ lastDay: '2026-12-07', usualGap: 2.4 }), quiet({ lastDay: '2026-12-06', usualGap: 2.4 })], [false, true]);
check('quiet: paused never warns', quiet({ paused: true }), false);
check('quiet: fewer than 3 days with a lead never warns; exactly 3 can', [quiet({ daysEver: 2 }), quiet({ daysEver: 3 })], [false, true]);
check('quiet: stopped long ago still warns (it is the usual case)', quiet({ lastDay: '2026-06-01', usualGap: 4 }), true);
check('quiet: no lead ever, no usual gap, and the built-in place never warn', [quiet({ lastDay: null, daysEver: 0, usualGap: null }), quiet({ usualGap: null }), quiet({ unnamed: true })], [false, false, false]);
check('quiet: counts up to the day of the last good read, not today', L.isQuiet(place({ lastDay: '2026-12-05', usualGap: 1 }), '2026-12-11'), false);
check('quiet: a place that was back after a five-month outage is judged by its usual gap of about a day', L.isQuiet(place({ lastDay: '2026-12-01', usualGap: 1, daysEver: 13 }), READ), true);

/* ---------- the warning ---------- */
const ok = state({});
const one = place({});
check('warning: one place quiet: the sentence names it, since when, and how often someone usually comes in', L.warning(ok, [one, place({ id: 'b', lastDay: '2026-12-13', usualGap: 1 })], TODAY, { year: YEAR }).text,
  'No one has come in on their own from Casa Avenida\'s website since 2 Dec. Someone usually comes in about every 3 days.');
check('warning: a daily place says "most days"', L.warning(ok, [place({ lastDay: '2026-12-01', usualGap: 1 })], TODAY, { year: YEAR }).text, 'No one has come in on their own from Casa Avenida\'s website since 1 Dec. Someone usually comes in most days.');
check('warning: a gap of 1.2 is rounded up to 2 days', L.usuallySentence(1.2), 'Someone usually comes in about every 2 days.');
const three = [place({ id: 'a' }), place({ id: 'b', label: 'Facebook forms for Le Reve' }), place({ id: 'c', label: 'open-house sign-ins' }), place({ id: 'd', paused: true, label: 'paused one' })];
const w3 = L.warning(ok, three, TODAY, { year: YEAR });
check('warning: several: a count and the names to list under it, a paused one left out', [w3.kind, w3.headline, w3.names], ['quiet', '3 places where leads come from have gone quiet', ['Casa Avenida\'s website', 'Facebook forms for Le Reve', 'open-house sign-ins']]);
check('warning: nothing quiet is nothing', [L.warning(ok, [place({ lastDay: '2026-12-13' })], TODAY).kind, L.warning(null, [one], TODAY).kind, L.warning(state({ status: 'new', ever_on: false }), [one], TODAY).kind], ['none', 'none', 'none']);
check('warning: a stale read shows the not-available sentence and no warning, though a place is quiet', [L.warning(state({ read_at: '2026-12-11T10:00:00Z' }), [one], TODAY).kind, L.warning(state({ read_at: '2026-12-11T10:00:00Z' }), [one], TODAY).text], ['unavailable', 'Lead counts aren\'t available right now.']);
check('warning: counts that were on and are not now (the list changed) say the same sentence', [L.warning(state({ status: 'changed' }), [one], TODAY).kind, L.warning(state({ status: 'saved' }), [one], TODAY).text], ['unavailable', L.UNAVAILABLE]);

/* ---------- the owner's extra sentences ---------- */
check('ownerNotes: changed and saved', [L.ownerNotes(state({ status: 'changed' }), TODAY), L.ownerNotes(state({ status: 'saved' }), TODAY)], [['The list changed. Ask Claude to run the catch-up.'], ['The catch-up is saved and waiting for its checks.']]);
check('ownerNotes: a stale read says when, then the reason in plain words', L.ownerNotes(state({ read_at: '2026-12-11T10:00:00Z', error: 'busy' }), TODAY, { year: YEAR }), ['Lead counts were last updated 11 Dec.', 'At the last try: Follow Up Boss was too busy.']);
check('ownerNotes: a stale read with no recorded reason says only when', L.ownerNotes(state({ read_at: '2026-12-11T10:00:00Z' }), TODAY, { year: YEAR }), ['Lead counts were last updated 11 Dec.']);
check('ownerNotes: a good read shows no reason, even if one is stored; no state, none', [L.ownerNotes(state({ error: 'busy' }), TODAY), L.ownerNotes(null, TODAY)], [[], []]);
check('ownerNotes: every reason is a sentence from words.js', Object.keys(WORDS.LEAD_REASONS).map(c => L.ownerNotes(state({ read_at: '2026-12-11T10:00:00Z', error: c }), TODAY)[1]), Object.keys(WORDS.LEAD_REASONS).map(c => 'At the last try: ' + WORDS.LEAD_REASONS[c]));
check('ownerNotes: an unknown reason is not made up', L.ownerNotes(state({ read_at: '2026-12-11T10:00:00Z', error: 'zzz' }), TODAY).length, 1);

/* ---------- the Errors page's lines ---------- */
check('quietLines: one per quiet place; the not-available sentence in their place; nothing when all is well or off', [
  L.quietLines(ok, [one, place({ id: 'b', label: 'Facebook forms', lastDay: '2026-11-20', usualGap: 2 })], TODAY, { year: YEAR }),
  L.quietLines(state({ status: 'changed' }), [one], TODAY), L.quietLines(ok, [], TODAY), L.quietLines(null, [one], TODAY)],
  [['No one has come in on their own from Casa Avenida\'s website since 2 Dec. Someone usually comes in about every 3 days.', 'No one has come in on their own from Facebook forms since 20 Nov. Someone usually comes in about every 2 days.'], ['Lead counts aren\'t available right now.'], [], []]);
check('unnamedSentence: plural, and "1 person"', [L.unnamedSentence(9), L.unnamedSentence(1)], ['9 people came in on their own in the last 30 days from somewhere we haven\'t named yet.', '1 person came in on their own in the last 30 days from somewhere we haven\'t named yet.']);

/* ---------- Matt's table ---------- */
check('tableNote: each state has its sentence; on has none', [L.tableNote(state({ status: 'new', ever_on: false })), L.tableNote(state({ status: 'saved' })), L.tableNote(state({ status: 'changed' })), L.tableNote(state({ status: 'changed', ever_on: false })), L.tableNote(ok), L.tableNote(null)],
  ['Counts haven\'t started. Add where leads come from, then ask Claude to run the catch-up.', 'Counts are saved but not switched on yet.', 'Counts are off since the list changed. Ask Claude to run the catch-up.',
    'The list changed after the catch-up was saved. Ask Claude to run the catch-up again.', '', '']);
check('lastLeadText and tableHead: dated, "No leads yet", "As of" on an old read', [L.lastLeadText(place({}), { year: YEAR }), L.lastLeadText(place({ lastDay: null })), L.tableHead(ok, TODAY), L.tableHead(state({ read_at: '2026-12-11T10:00:00Z' }), TODAY, { year: YEAR })], ['Last lead 2 Dec', 'No leads yet', 'Last lead', 'As of 11 Dec']);

/* ---------- the card ---------- */
const by2 = [{ label: 'Casa Avenida\'s website', n: 8 }, { label: 'Facebook forms for Casa Avenida', n: 4 }];
const card = (o) => L.cardText(Object.assign({ mode: 'ok', readDay: READ, total: 12, byDoor: by2, placeCount: 2, lastDay: '2026-12-14', year: YEAR }, o));
const CLOSE = ' Counts only the places we track, and not people added by hand or imported.';
check('card: the people, the most-from clause, the last one, the closing line', card({}), '12 people came in on their own in the last 30 days, most from Casa Avenida\'s website. Last one on 14 Dec.' + CLOSE);
check('card: nobody in 30 days', card({ total: 0, byDoor: [], lastDay: '2026-11-02' }), 'No one has come in on their own in the last 30 days. The last one was on 2 Nov.' + CLOSE);
check('card: no lead ever', card({ total: 0, byDoor: [], lastDay: null }), 'No one has come in on their own yet.' + CLOSE);
check('card: a stale read, three wordings, each dated', [card({ mode: 'stale', readDay: '2026-12-11' }), card({ mode: 'stale', readDay: '2026-12-11', total: 0, lastDay: '2026-11-02' }), card({ mode: 'stale', readDay: '2026-12-11', total: 0, lastDay: null })],
  ['As of 11 Dec: 12 people came in on their own in the 30 days before, most from Casa Avenida\'s website. Last one on 14 Dec.' + CLOSE,
    'As of 11 Dec: no one had come in on their own in the 30 days before. The last one was on 2 Nov.' + CLOSE, 'As of 11 Dec: no one had come in on their own yet.' + CLOSE]);
check('card: "1 person"', card({ total: 1, byDoor: [{ label: 'X', n: 1 }], placeCount: 1 }).slice(0, 70), '1 person came in on their own in the last 30 days. Last one on 14 Dec.');
check('mostFrom: one place: no clause; two places and exactly half: none; over half: most; all of it: all', [
  L.mostFrom([{ label: 'A', n: 5 }], 1), L.mostFrom([{ label: 'A', n: 5 }, { label: 'B', n: 5 }], 2), L.mostFrom([{ label: 'A', n: 6 }, { label: 'B', n: 5 }], 2), L.mostFrom([{ label: 'A', n: 5 }, { label: 'B', n: 0 }], 2), L.mostFrom([], 2)],
  ['', '', 'most from A', 'all from A', '']);
check('the card says "1 person", never "1 people"; the closing line ends every wording', [/1 people/.test(card({ total: 1 })), [card({}), card({ total: 0, lastDay: '2026-11-02' }), card({ lastDay: null, total: 0 }), card({ mode: 'stale' })].every(t => t.endsWith(L.CLOSING))], [false, true]);

/* ---------- the email's lines ---------- */
check('emailRange: inside a month, across a month, across a year', [L.emailRange('2026-12-06', '2026-12-12', YEAR), L.emailRange('2026-11-29', '2026-12-05', YEAR), L.emailRange('2026-12-28', '2027-01-03', YEAR)], ['from 6 to 12 Dec', 'from 29 Nov to 5 Dec', 'from 28 Dec to 3 Jan 2027']);
const quietFb = place({ id: 'f', label: 'Casa Avenida\'s Facebook form' });
check('emailLine: people, most-from, then a quiet sentence without "usually"', L.emailLine({ name: 'Casa Avenida', total: 4, from: '2026-12-06', to: '2026-12-12', byDoor: [{ label: 'Casa Avenida\'s website', n: 3 }, { label: 'x', n: 1 }], placeCount: 2, quiet: [quietFb], year: YEAR }),
  'Casa Avenida: 4 people came in on their own from 6 to 12 Dec, most from Casa Avenida\'s website. No one has come in on their own from Casa Avenida\'s Facebook form since 2 Dec.');
check('emailLine: nobody that week is the quiet sentence alone; never a "0 people"; nothing to say is empty; "1 person"', [
  L.emailLine({ name: 'Casa Avenida', total: 0, from: '2026-12-06', to: '2026-12-12', byDoor: [], placeCount: 1, quiet: [place({})], year: YEAR }),
  L.emailLine({ name: 'Casa Avenida', total: 0, from: '2026-12-06', to: '2026-12-12', byDoor: [], placeCount: 1, quiet: [], year: YEAR }),
  L.emailLine({ name: 'Casa Avenida', total: 1, from: '2026-12-06', to: '2026-12-12', byDoor: [{ label: 'A', n: 1 }], placeCount: 1, quiet: [], year: YEAR })],
  ['Casa Avenida: No one has come in on their own from Casa Avenida\'s website since 2 Dec.', '', 'Casa Avenida: 1 person came in on their own from 6 to 12 Dec.']);
check('email: the heading and the note, and an "updated" line that names its date', [L.EMAIL_HEAD, L.EMAIL_NOTE, L.emailUpdated('2026-12-11', YEAR)], ['Leads', 'Counts only the places we track.', 'Lead counts were last updated 11 Dec.']);

/* ---------- no shown sentence says a word the team never sees ---------- */
{
  const all = [L.UNAVAILABLE, L.OWNER_ONLY, L.EDIT_BUTTON, L.CLOSING, L.NOT_COUNTED, L.CANT_LOAD, L.LIST_CHANGED, L.CATCH_UP_SAVED, L.EMAIL_NOTE, L.pauseWord, w3.headline, card({}), card({ mode: 'stale' }), L.unnamedSentence(1), L.usuallySentence(1), L.usuallySentence(5),
    L.warning(ok, [one], TODAY).text, L.emailLine({ name: 'N', total: 2, from: '2026-12-06', to: '2026-12-12', byDoor: [], placeCount: 1, quiet: [one] })]
    .concat(['new', 'saved', 'changed'].map(s => L.tableNote(state({ status: s }))), Object.keys(WORDS.LEAD_REASONS).map(c => WORDS.leadReason(c)));
  check('words: no sentence trips the banned-words list, and none says "door", "source", "sync" or "helper"', all.filter(t => WORDS.BANNED.some(b => b.test(t)) || /\b(doors?|sources?|sync|helper)\b/i.test(t)), []);
  check('words: no sentence puts a bare check code on screen', all.filter(t => /\bM4[12]\b/.test(t)), []);
}

/* ---------- the reads: a failure is null, never an empty answer ---------- */
(async () => {
  const calls = [];
  const call = (rows) => (p, init) => { calls.push((init && init.method || 'GET') + ' ' + p); return rows instanceof Error ? Promise.reject(rows) : Promise.resolve(rows); };
  const st = await L.readState(call([{ status: 'on', list_version: 1, ever_on: true, read_at: '2026-12-14T10:00:00Z', error: null }]));
  check('readState: asks lead_state, one row', [st.status, calls[0]], ['on', 'GET /rest/v1/lead_state?select=status,list_version,ever_on,read_at,error&limit=1']);
  check('readState: a refused or empty read is null', [await L.readState(call(new Error('403'))), await L.readState(call([]))], [null, null]);
  const pl = await L.readPlaces(call([{ id: 'a', label: 'X', usual_gap_days: 3 }]));
  check('readPlaces: a POST to lead_door_names; a failure or an empty list is null', [pl.length, calls[calls.length - 1], await L.readPlaces(call(new Error('500'))), await L.readPlaces(call([]))], [1, 'POST /rest/v1/rpc/lead_door_names', null, null]);
  const dr = await L.readDoors(call([{ id: 'a', label: 'X', fub_sources: ['one'], fub_tags: [], sort: 2 }]));
  check('readDoors: the owner\'s table rows keep names, tags and order; a failure is null', [dr[0].sources, dr[0].tags, dr[0].sort, await L.readDoors(call(new Error('x')))], [['one'], [], 2, null]);
  const days = await L.readUnnamedDays(call([{ day: '2026-11-10', n: 9 }, { day: '2026-12-01', n: 2 }, { day: '2026-12-13', n: 1 }]), { id: 'u' }, READ);
  check('readUnnamedDays: only the window comes back, [] is a real answer, a failure is null', [days.length, L.sumWindow(days, READ), (await L.readUnnamedDays(call([]), { id: 'u' }, READ)).length, await L.readUnnamedDays(call(new Error('x')), { id: 'u' }, READ)], [2, 3, 0, null]);
  check('readUnnamedDays: asks for the window\'s days of that one place', /^GET \/rest\/v1\/lead_days\?select=day,n&door_id=eq\.u&day=gte\.2026-11-15&day=lte\.2026-12-14&limit=1000$/.test(calls.filter(c => /lead_days\?/.test(c))[0]), true);

  /* ---------- one file for the page and for Node ---------- */
  const src = fs.readFileSync(path.join(__dirname, '..', 'assets', 'js', 'leads.js'), 'utf8');
  const win = { Intl, Date, Math, JSON, Array, Object, String, Number, isNaN, isFinite, Promise, RegExp, encodeURIComponent };
  win.window = win;
  vm.runInNewContext(src, win);
  check('the page: the file defines GVC_LEADS with the same sentences', [typeof win.GVC_LEADS, win.GVC_LEADS.UNAVAILABLE, win.GVC_LEADS.nyDay('2026-12-15T03:30:00Z')], ['object', L.UNAVAILABLE, '2026-12-14']);
  const header = src.slice(0, src.indexOf('(function (global'));
  check('the header names every exported name', Object.keys(L).filter(k => header.indexOf(k) === -1), []);

  if (failures.length) { console.log(pass + ' passed, ' + failures.length + ' failed\n'); failures.forEach(f => console.log('  FAIL ' + f)); process.exit(1); }
  console.log('OK ' + pass + ' checks');
})();
