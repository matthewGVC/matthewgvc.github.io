/* ============================================================
   Tests for assets/js/stuck.js: the quiet word on a job that hasn't moved.
   Plain Node:  node scripts/test-stuck.js
   ============================================================ */
'use strict';
const fs = require('fs'), path = require('path');
const K = require('../assets/js/stuck.js');

let failures = 0, count = 0;
function check(name, got, want) {
  count++;
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g !== w) { failures++; console.error('FAIL  ' + name + '\n  got   ' + g + '\n  want  ' + w); }
}
const today = '2027-06-30';
const back = n => new Date(Date.parse(today + 'T12:00:00Z') - n * 864e5).toISOString();
const d = n => back(n).slice(0, 10);
const none = K.moves([], []);
const days = (j, row, o) => { const s = K.of(j, row, Object.assign({ moves: none, today }, o)); return s && s.days; };
const J = o => Object.assign({ id: 'a', type: 'listing', stage: 'Live' }, o);
const stage = (n, o) => Object.assign({ property_id: 'a', at: back(n), old_value: 'Prep', new_value: 'Live' }, o);
const price = (n, o) => Object.assign({ property_id: 'a', at: back(n), field: 'price', old_value: 1 }, o);

/* ---------- the day each kind starts to count ---------- */
const prep = n => days(J({ stage: 'Prep' }), { created_at: back(n) });
check('Prep: a new house counts from the day its task left TJ New Dev', [days(J({ stage: 'Prep' }), { created_at: back(200), asana: { leftNewDevAt: back(3) } }), days(J({ stage: 'Prep' }), { created_at: back(200), asana: { leftNewDevAt: back(61) } })], [null, 61]);
check('Prep: from 60 days', [prep(59), prep(60)], [null, 60]);
const live = n => days(J(), { created_at: back(n) });
check('Active: from 90 days', [live(89), live(90)], [null, 90]);
const pitch = n => days(J({ type: 'pitch', stage: 'Pitch' }), { created_at: back(n) });
check('a pitch: from 30 days', [pitch(29), pitch(30)], [null, 30]);
const DEV = o => J(Object.assign({ type: 'development', stage: 'Design', status: 'active' }, o));
const dev = n => days(DEV(), { milestones: { permits: { done: true, on: d(n) } } });
check('a development: from 60 days', [dev(59), dev(60)], [null, 60]);
check('a rental counts as its stage does', days(J({ type: 'rental' }), { created_at: back(95) }), 95);

/* ---------- never flagged ---------- */
const old = { created_at: back(400) };
check('in a deal, closed, archived, off market, not won', ['Accepted offer', 'In contract', 'Sold', 'Rented', 'Archived', 'Off market'].map(s => days(J({ stage: s }), old)).concat(days(J({ type: 'pitch', stage: 'Not won' }), old)), Array(7).fill(null));
check('a buyer\'s deal, a listing gone from Asana, no row, no day', [days(J({ side: 'buy' }), old), days(J({ asanaGone: true }), old), days(J(), null), K.of(J(), old, { moves: none })], [null, null, null, null]);
check('a read that failed: nobody is flagged', [K.moves(null, []), K.moves([], null), K.of(J(), old, { moves: null, today })], [null, null, null]);

/* ---------- what restarts a listing's clock ---------- */
const active = (rows, stages, row) => days(J(), Object.assign({ created_at: back(300), core: { originalPrice: 5, price: 5 } }, row), { moves: K.moves(rows, stages) });
check('Active: a price change or a stage move restarts it', [active([price(100)], []), active([price(20)], []), active([], [stage(95)]), active([], [stage(5)])], [100, null, 95, null]);
check('Active: the newest of the two counts', active([price(100)], [stage(200)]), 100);
check('a first reading (no old value) is not a change', active([price(5, { old_value: null })], [stage(5, { old_value: null })]), 300);
check('a rent change counts as a price change', active([price(100, { field: 'rent' })], []), 100);
check('another listing\'s change says nothing', active([price(5, { property_id: 'b' })], []), 300);
check('Prep: a price change doesn\'t restart the time in Prep, a stage move does', [days(J({ stage: 'Prep' }), { created_at: back(80) }, { moves: K.moves([price(5)], []) }), days(J({ stage: 'Prep' }), { created_at: back(80) }, { moves: K.moves([], [stage(5)]) })], [80, null]);
check('a change with a later clock than today is ignored', active([price(-3)], []), 300);

/* ---------- Active before the workspace knew it ---------- */
const T2 = '2026-12-22', since = row => (K.of(J(), row, { moves: none, today: T2 }) || {}).title || null;
const lst = o => Object.assign({ created_at: '2026-10-21T20:00:00Z', milestones: { listedOn: { on: '2026-03-01', planned: false } }, core: { originalPrice: 500, price: 500 } }, o);
check('a price that never moved: counted from the listing date', since(lst()), 'No price or stage change since Mar 1, 2026.');
check('Elliman\'s price is the one compared', since(lst({ de: { price: 450 } })), null);
check('a price that had moved, by either sign, or that can\'t be told: counted from the day we could see it, so not yet', [since(lst({ core: { originalPrice: 600, price: 500 } })), since(lst({ de: { priceChangePercent: -4 } })), since(lst({ core: { price: 500 } })), since(lst({ core: { originalPrice: 500 } }))], [null, null, null, null]);
check('a row made after the log began, price already moved: from the day it was made', (K.of(J(), lst({ created_at: '2026-12-01T12:00:00Z', core: { originalPrice: 600, price: 500 } }), { moves: none, today: '2027-03-01' }) || {}).title, 'No price or stage change since Dec 1, 2026.');
const early = o => lst(Object.assign({ created_at: '2026-08-27T12:00:00Z', milestones: {} }, o));
check('no listing date, here before the log began: a price that had moved counts from the log, one that never did from the day it came in', [early({ core: { originalPrice: 600, price: 500 } }), early()].map(r => (K.of(J(), r, { moves: none, today: '2027-02-01' }) || {}).title), ['No price or stage change since Oct 21, 2026.', 'No price or stage change since Aug 27, 2026.']);
check('today is New York\'s, so a change made late in the evening further west still counts', [K.day('2026-12-23T05:30:00Z'), days(J(), old, { today: K.day('2026-12-23T05:30:00Z'), moves: K.moves([price(0, { at: '2026-12-23T05:29:00Z' })], []) })], ['2026-12-23', null]);
check('a planned listing date is not one', since(lst({ milestones: { listedOn: { on: '2026-03-01', planned: true } } })), null);

/* ---------- a full page of changes ---------- */
const full = Array.from({ length: K.LIMIT }, (_, i) => price(i < K.LIMIT - 1 ? 1 : 95, { property_id: 'b' }));
check('a full page of rows: nothing is said about the time before its oldest', active(full, []), 95);

/* ---------- pitches ---------- */
const pj = J({ type: 'pitch', stage: 'Pitch', pitchedOn: d(50) });
check('a pitch: its pitch date, a note or a price restarts it', [days(pj, { created_at: back(90) }), days(pj, { created_at: back(90) }, { moves: K.moves([{ pitch_id: 'a', at: back(5), field: null }], []) }), days(pj, { created_at: back(90) }, { moves: K.moves([price(40)], []) })], [50, null, 40]);
check('a pitch set for a day to come is not a move', days(J({ type: 'pitch', stage: 'Pitch', pitchedOn: d(-5) }), { created_at: back(40) }), 40);

/* ---------- developments ---------- */
const ms = { milestones: { permits: { done: true, on: d(100) } } };
check('a development with nothing dated has no clock', days(DEV(), { created_at: back(400), milestones: {} }), null);
check('paused, finished, archived, or every home a listing: none', [DEV({ status: 'dormant' }), DEV({ status: 'finished' }), DEV({ archived: true }), DEV({ homesListed: true })].map(j => days(j, ms)), [null, null, null, null]);
check('a finished step in Asana restarts it', [days(DEV(), Object.assign({ asana_project_gid: '1', overview: { lastDone: d(70) } }, ms)), days(DEV(), Object.assign({ asana_project_gid: '1', overview: { lastDone: d(9) } }, ms))], [70, null]);
check('its Asana steps not read yet: silence; read and none finished: its milestones', [days(DEV(), Object.assign({ asana_project_gid: '1', overview: {} }, ms)), days(DEV(), Object.assign({ asana_project_gid: '1', overview: { lastDone: null } }, ms))], [null, 100]);
check('a milestone in progress counts by the day it was seen; a planned or turned-down one doesn\'t', [{ inProgress: true, seen: d(65) }, { on: d(5) }, { done: true, on: d(5), off: true }].map(x => days(DEV(), { milestones: { permits: { done: true, on: d(100) }, tco: x } })), [65, 100, 100]);
check('a move on one of its listings counts', days(DEV(), ms, { units: ['u'], moves: K.moves([], [stage(3, { property_id: 'u' })]) }), null);

/* ---------- the words ---------- */
const say = (j, row) => { const s = K.of(j, row, { moves: none, today }); return [s.text, s.title]; };
check('the words', [say(J(), { created_at: back(95) }), say(J({ stage: 'Prep' }), { created_at: back(62) }), say(pj, { created_at: back(90) }), say(DEV(), ms)], [
  ['No change in 95 days', 'No price or stage change since Mar 27, 2027.'], ['62 days in Prep', 'In Prep since at least Apr 29, 2027.'],
  ['No change in 50 days', 'No price or stage change and no note since May 11, 2027.'], ['No change in 100 days', 'No milestone or finished step since Mar 22, 2027.']]);
check('a time near midnight is New York\'s day', days(J(), { created_at: '2027-04-01T03:30:00Z' }), 91);

/* ---------- it stays quiet: never an Errors check, never in the counts ---------- */
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
check('no other page, check or email uses it', ['workspace/errors/index.html', 'workspace/job/index.html', 'assets/js/workspace-data.js', 'assets/js/match-check.js'].filter(f => fs.existsSync(path.join(__dirname, '..', f)) && /GVC_STUCK|stuck\.js/.test(read(f))), []);
check('it never reads a price into its words', /originalPrice[^\n]*(text|title)/.test(read('assets/js/stuck.js')), false);

console.log(failures ? failures + ' of ' + count + ' failed' : 'All ' + count + ' stuck checks passed');
process.exit(failures ? 1 : 0);
