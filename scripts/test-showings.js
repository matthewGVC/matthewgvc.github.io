/* node scripts/test-showings.js: the showings rules (assets/js/showings.js, stage 11d part 2). Made-up rows, no page. */
const S = require('../assets/js/showings.js');
let pass = 0, fail = 0;
const check = (name, got, want) => { if (JSON.stringify(got) === JSON.stringify(want)) pass++; else { fail++; console.log(name + '\n      expected ' + JSON.stringify(want) + '\n      got      ' + JSON.stringify(got)); } };
const P = 'prop-1';
const cal = (key, start, more) => Object.assign({ event_key: key, kind: 'listing_showing', starts_at: start, ends_at: new Date(Date.parse(start) + 1800000).toISOString(), market: 'NYC', cancelled: false, property_id: P, notes_feedback: [] }, more);
const own = (n, day, more) => Object.assign({ id: 'id' + n, event_key: 'typed:' + n, property_id: P, shown_on: day, shown_by: 'Pat Example, Example Realty', separate: false, by_user: 'u1', created_at: '2026-12-20T1' + n + ':00:00Z' }, more);
const fb = (key, text, at) => ({ event_key: key, text, by_initials: 'ZZ', created_at: at || '2026-12-20T20:00:00Z' });
const A = cal('a', '2026-12-18T15:00:00Z'), B = cal('b', '2026-12-18T20:00:00Z'), D = '2026-12-18';
const keys = l => l.map(e => e.event_key + (e.written ? '+' + e.written.event_key : '')).sort();

/* pairing */
check('one calendar and one written are one entry, whichever came first', [keys(S.join([A], [own(1, D)])), keys(S.join([A], [own(1, D, { created_at: '2026-12-01T00:00:00Z' })]))], [['a+typed:1'], ['a+typed:1']]);
check('one "different" and one calendar: 2', keys(S.join([A], [own(1, D, { separate: true })])), ['a', 'typed:1']);
check('one plain, one "different", one calendar: 2', keys(S.join([A], [own(1, D), own(2, D, { separate: true })])), ['a+typed:1', 'typed:2']);
check('one plain, one "different", two calendar: 2', keys(S.join([B, A], [own(2, D, { separate: true }), own(1, D)])), ['a+typed:1', 'b+typed:2']);
check('one "different", two calendar: 2', keys(S.join([A, B], [own(1, D, { separate: true })])), ['a', 'b+typed:1']);
check('two plain, one calendar: 2', keys(S.join([A], [own(1, D), own(2, D)])), ['a+typed:1', 'typed:2']);
check('another day, another listing, a cancelled one, an open house and a buyer-side one never pair', keys(S.join([cal('x', '2026-12-17T15:00:00Z'), cal('y', '2026-12-18T15:00:00Z', { property_id: 'other' }), cal('c', '2026-12-18T15:00:00Z', { cancelled: true }), cal('o', '2026-12-18T15:00:00Z', { kind: 'open_house' }), cal('s', '2026-12-18T15:00:00Z', { kind: 'buyer_showing' })], [own(1, D)])),
  ['c', 'o', 's', 'typed:1', 'x', 'y']);
check('the rows given are not changed', [A.day, A.written], [undefined, undefined]);
check('newest first', S.join([A, cal('n', '2026-12-20T15:00:00Z')], [own(1, '2026-12-19')]).map(e => e.day), ['2026-12-20', '2026-12-19', '2026-12-18']);

/* the day is the market's own */
check('9 PM Eastern on 2026-12-20 is 2026-12-20', S.join([cal('a', '2026-12-21T02:00:00Z')], [])[0].day, '2026-12-20');

/* waiting */
const days = ['2026-12-21', '2026-12-20', '2026-12-07', '2026-12-06'].map((d, i) => own(i, d));
check('waits from 1 to 14 days after', S.waiting(S.join([], days), [], '2026-12-21').map(e => e.day), ['2026-12-20', '2026-12-07']);
check('a cancelled, open-house or buyer-side entry never waits', S.waiting(S.join([cal('c', '2026-12-18T15:00:00Z', { cancelled: true }), cal('o', '2026-12-18T15:00:00Z', { kind: 'open_house' }), cal('s', '2026-12-18T15:00:00Z', { kind: 'buyer_showing' })], []), [], '2026-12-21'), []);
check('notes from the calendar count as feedback; an empty note does not', [S.waiting(S.join([cal('a', '2026-12-18T15:00:00Z', { notes_feedback: [{ text: 'Liked it' }] })], []), [], '2026-12-21').length, S.waiting(S.join([cal('a', '2026-12-18T15:00:00Z', { notes_feedback: [{ text: ' ' }] })], []), [], '2026-12-21').length], [0, 1]);
const pair = S.join([A], [own(1, D)]);
check('feedback on either half stops it waiting', [S.waiting(pair, [], '2026-12-21').length, S.waiting(pair, [fb('a', 'x')], '2026-12-21').length, S.waiting(pair, [fb('typed:1', 'x')], '2026-12-21').length], [1, 0, 0]);
check('the line', [0, 1, 3].map(S.waitingLine), ['', '1 showing needs feedback', '3 showings need feedback']);

/* the week */
const five = cal('five', '2026-12-21T22:00:00Z');
check('at 9 AM a 5 PM showing is not in the week; at 6 PM it is', [S.week(S.join([five], []), '2026-12-21T14:00:00Z').length, S.week(S.join([five], []), '2026-12-21T23:00:00Z').length], [0, 1]);
check('seven days ending today', S.week(S.join([], ['2026-12-21', '2026-12-15', '2026-12-14'].map((d, i) => own(i, d))), '2026-12-21T23:00:00Z').map(e => e.day), ['2026-12-21', '2026-12-15']);
check('open houses, buyer-side and cancelled ones are not in it', S.week(S.join([cal('c', '2026-12-18T15:00:00Z', { cancelled: true }), cal('o', '2026-12-18T15:00:00Z', { kind: 'open_house' }), cal('s', '2026-12-18T15:00:00Z', { kind: 'buyer_showing' })], []), '2026-12-21T23:00:00Z'), []);

/* the owner update */
const now = '2026-12-21T23:00:00Z', up = (events, typed, feedback) => S.ownerUpdate({ address: '12 Test St', list: S.join(events, typed), feedback, now });
check('nothing recorded', up([], [], []), { text: '', note: 'No showings are recorded for this week, so there is nothing to copy.' });
check('two showings and one line, exactly', up([A], [own(1, '2026-12-19')], [fb('a', 'Loved the light,\n found the kitchen small.')]).text, "Here is this week's update on 12 Test St.\n\nShowings: 2\n\nWhat we heard:\n- Loved the light, found the kitchen small.");
check('no feedback: no "What we heard"', up([A], [], []).text, "Here is this week's update on 12 Test St.\n\nShowings: 1");
check('both halves and the notes, oldest first, once each', up([cal('a', A.starts_at, { notes_feedback: [{ text: 'first', at: '2026-12-18T16:00:00Z' }] })], [own(1, D)], [fb('typed:1', 'third', '2026-12-20T10:00:00Z'), fb('a', 'second', '2026-12-19T10:00:00Z')]).text.split('\n').slice(-3), ['- first', '- second', '- third']);
const other = up([A, cal('old', '2026-12-10T15:00:00Z'), cal('o', '2026-12-18T15:00:00Z', { kind: 'open_house' }), cal('s', '2026-12-18T15:00:00Z', { kind: 'buyer_showing' })], [], [fb('old', 'OLDER'), fb('o', 'OPENHOUSE'), fb('s', 'BUYERSIDE'), fb('gone', 'REMOVED')]).text;
check('an older week, an open house, a buyer-side showing and a removed date never appear', /OLDER|OPENHOUSE|BUYERSIDE|REMOVED/.test(other), false);
check('no initials and nobody who showed it', /ZZ|Pat|Example Realty/.test(up([A], [own(1, '2026-12-19')], [fb('a', 'Nice')]).text), false);
check('it ships switched off', S.UPDATE_ON, false);
console.log((fail ? 'FAILED ' : 'ok ') + 'test-showings: ' + pass + ' passed' + (fail ? ', ' + fail + ' failed' : ''));
process.exit(fail ? 1 : 0);
