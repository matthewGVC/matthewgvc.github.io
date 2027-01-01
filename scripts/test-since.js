/* ============================================================
   Tests for assets/js/since.js (stage R4, "Last 7 days").
   Plain Node:  node scripts/test-since.js
   Made-up listings and rows; nothing real.
   ============================================================ */
'use strict';

const fs = require('fs');
const path = require('path');
const SN = require('../assets/js/since.js');
const WS = require('../assets/js/workspace-data.js');
const FACTS = require('../assets/js/job-facts.js');

let pass = 0;
const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}

const DAY = 864e5;
const NOW = new Date(2026, 11, 18, 15, 0, 0).getTime();   // a Friday afternoon, local time
const ago = d => new Date(NOW - d * DAY).toISOString();
const DATE_KEYS = Object.keys(WS.DATE_LABEL), FACT_NAMES = FACTS.FIELDS.map(f => f.name);

/* ---------- the lines ---------- */
const job = (id, name, over) => Object.assign({ id, name, href: 'job/?listing=' + id, stage: 'Live', kind: 'sale', createdAt: ago(200) }, over);
const row = (id, field, days, over) => Object.assign({ property_id: id, field, at: ago(days), source: 'Asana', old_value: 'a', new_value: 'b' }, over);
const run = (jobs, changes, over) => SN.lines(Object.assign({ jobs, changes, from: NOW - 7 * DAY, now: NOW, asana: {}, stageWord: WS.stageWord, dateKeys: DATE_KEYS, factNames: FACT_NAMES }, over));
const texts = ls => ls.map(l => l.name + ' ' + l.text);

{
  const A = job('a', '10 Sample St 2A', { stage: 'In contract' });
  check('stage: moved to the listing\'s stage now, the rest counted in order',
    texts(run([A], [row('a', 'stage', 3, { old_value: 'Live', new_value: 'In contract' }), row('a', 'price', 2), row('a', 'beds', 1), row('a', 'sqft', 1)])),
    ['10 Sample St 2A Moved to In contract, price and 2 details also changed']);
  check('a line is the name, the link, the sentence and the leading change\'s time',
    run([A], [row('a', 'stage', 3, { old_value: 'Live', new_value: 'In contract' }), row('a', 'beds', 1)]),
    [{ id: 'a', name: '10 Sample St 2A', href: 'job/?listing=a', text: 'Moved to In contract, 1 detail also changed', at: NOW - 3 * DAY, kind: 'stage' }]);
  check('stage: two moves in the window say only where it stands now',
    texts(run([A], [row('a', 'stage', 5, { old_value: 'Prep', new_value: 'Live' }), row('a', 'stage', 1, { old_value: 'Live', new_value: 'In contract' })])), ['10 Sample St 2A Moved to In contract']);
  check('stage: there and back is no line',
    run([job('a', 'x')], [row('a', 'stage', 5, { old_value: 'Live', new_value: 'In contract' }), row('a', 'stage', 1, { old_value: 'In contract', new_value: 'Live' })]), []);
  check('stage: there and back, with a price change: the price leads',
    texts(run([job('a', 'x')], [row('a', 'stage', 5, { old_value: 'Live', new_value: 'In contract' }), row('a', 'stage', 1, { old_value: 'In contract', new_value: 'Live' }), row('a', 'price', 2)])), ['x Price changed']);
  check('stage: a first sighting (no old value) is not a move', run([A], [row('a', 'stage', 2, { old_value: null, new_value: 'In contract' })]), []);
  check('stage: a row with no new value is not a move', run([A], [row('a', 'stage', 2, { old_value: 'Live', new_value: null })]), []);
  check('stage: a backfill (the desktop app\'s row) is not a move', run([A], [row('a', 'stage', 2, { old_value: 'Live', new_value: 'In contract', source: 'Helper' })]), []);
  check('stage: Elliman\'s and Matt\'s rows count', [texts(run([A], [row('a', 'stage', 2, { old_value: 'Live', source: 'DE' })])), texts(run([A], [row('a', 'stage', 2, { old_value: 'Live', source: 'Matt' })]))],
    [['10 Sample St 2A Moved to In contract'], ['10 Sample St 2A Moved to In contract']]);
  check('stage: the stored Live is written as it is stored (the page shows it as Active)', texts(run([job('a', 'x')], [row('a', 'stage', 2, { old_value: 'Prep', new_value: 'Live' })])), ['x Moved to Live']);
  check('stage: a rental\'s own words', texts(run([job('a', 'x', { stage: 'In contract', kind: 'rental' })], [row('a', 'stage', 2, { old_value: 'Live' })])), ['x Moved to ' + WS.stageWord('In contract', 'rental')]);
  check('stage: off the market says why, from the listing\'s own Asana row', texts(run([job('a', 'x', { stage: 'Off market' })], [row('a', 'stage', 2, { old_value: 'Live', new_value: 'Off market' })], { asana: { a: { status: 'Graveyard' } } })), ['x Moved to Off market · lost']);
  check('stage: a withdrawn move made here reads "Off market · withdrawn", though Asana\'s own status reads Graveyard', texts(run([job('a', 'x', { stage: 'Off market' })], [row('a', 'stage', 2, { old_value: 'Live', new_value: 'Off market' })], { asana: { a: { status: 'Graveyard', section: '🪦 Graveyard', offWhy: 'withdrawn', offWhyAt: '2026-12-18T15:00:00.000Z' } } })), ['x Moved to Off market · withdrawn']);
  check('stage: Sold', texts(run([job('a', 'x', { stage: 'Sold' })], [row('a', 'stage', 2, { old_value: 'In contract', new_value: 'Sold' })])), ['x Moved to Sold']);
}
{
  const J = [job('a', 'x')];
  const one = (field, over) => texts(run(J, [row('a', field, 1, over)]));
  check('price', one('price'), ['x Price changed']);
  check('rent', one('rent'), ['x Rent changed']);
  check('a piece (no old value is still a piece made)', one('piece:showsheet', { old_value: null, source: 'Helper' }), ['x New piece ready']);
  check('two pieces', texts(run(J, [row('a', 'piece:showsheet', 1, { old_value: null }), row('a', 'piece:brochure', 2, { old_value: null }), row('a', 'piece:showsheet', 3, { old_value: null })])), ['x 2 new pieces ready']);
  check('agents', one('agentIds'), ['x New agents']);
  check('Asana\'s suggested agents earn no words', one('suggestedAgentIds'), []);
  check('a date', one('ccOn'), ['x 1 date changed']);
  check('two dates', texts(run(J, [row('a', 'ccOn', 1), row('a', 'closedOn', 1), row('a', 'ccOn', 2)])), ['x 2 dates changed']);
  check('one detail', one('beds'), ['x 1 detail updated']);
  check('three details (a field changed twice is one)', texts(run(J, [row('a', 'beds', 1), row('a', 'baths', 1), row('a', 'sqft', 2), row('a', 'beds', 3)])), ['x 3 details updated']);
  check('every kind after a lead, in the plan\'s order as noun phrases; a piece in the tail has a sentence of its own',
    texts(run([job('a', 'x', { stage: 'In contract' })], [row('a', 'beds', 1), row('a', 'ccOn', 1), row('a', 'listedOn', 1), row('a', 'agentIds', 1), row('a', 'piece:showsheet', 1, { old_value: null }), row('a', 'rent', 1), row('a', 'stage', 1, { old_value: 'Live' })])),
    ['x Moved to In contract, rent, agents, 2 dates and 1 detail also changed, new piece ready']);
  check('a piece in the tail: its own sentence, never "Price and a new piece also changed"', [texts(run(J, [row('a', 'price', 1), row('a', 'piece:showsheet', 2, { old_value: null })])), texts(run(J, [row('a', 'price', 1), row('a', 'piece:showsheet', 2, { old_value: null }), row('a', 'piece:brochure', 2, { old_value: null })]))], [['x Price changed, new piece ready'], ['x Price changed, 2 new pieces ready']]);
  check('a piece leading', texts(run(J, [row('a', 'piece:showsheet', 1, { old_value: null }), row('a', 'piece:brochure', 1, { old_value: null }), row('a', 'agentIds', 2), row('a', 'beds', 2), row('a', 'baths', 2)])), ['x 2 new pieces ready, agents and 2 details also changed']);
  check('a null old value is a first sighting for every kind but a piece',
    ['price', 'rent', 'agentIds', 'ccOn', 'beds'].map(f => run(J, [row('a', f, 1, { old_value: null })]).length).concat(run(J, [row('a', 'price', 1, { old_value: undefined })]).length), [0, 0, 0, 0, 0, 0]);
  { // R9: the desktop app's note after a date was put right in Asana names no field, so only the sync's own line counts
    const FXN = require('../assets/js/asana-fix.js');
    const noteRow = row('a', null, 1, { source: 'Helper', old_value: null, new_value: null, note: FXN.note({ exclusiveExpiresOn: { from: '2026-12-20', to: '2027-06-20' } }, 'sale') });
    const sync = row('a', 'exclusiveExpiresOn', 1, { old_value: '2026-12-20', new_value: '2027-06-20' });
    check('a date put right from the workspace is counted once', [texts(run(J, [noteRow])), texts(run(J, [noteRow, sync])).length, JSON.stringify(run(J, [noteRow, sync])) === JSON.stringify(run(J, [sync]))], [[], 1, true]);
  }
  check('the dropped sources', ['seed', 'match', 'folder', 'doc'].map(s => run(J, [row('a', 'price', 1, { source: s }), row('a', 'piece:showsheet', 1, { source: s })]).length), [0, 0, 0, 0]);
  check('a row with no field, and fields that earn nothing', run(J, [row('a', null, 1), row('a', '', 1), row('a', 'label', 1), row('a', 'asana name', 1), row('a', 'milestone_hints', 1), row('a', 'match', 1), row('a', 'made-up', 1), row('a', 'toString', 1), row('a', 'constructor', 1)]), []);
  // a field named like an Object method is neither a date nor a detail, whether the key lists come as arrays or as plain objects
  check('own properties only: constructor, toString, __proto__ and hasOwnProperty are never a date or a detail',
    [DATE_KEYS, DATE_KEYS.reduce((m, k) => (m[k] = true, m), {})].map(dk => run(J, ['constructor', 'toString', '__proto__', 'hasOwnProperty', 'valueOf'].map(f => row('a', f, 1)), { dateKeys: dk, factNames: FACT_NAMES.reduce((m, k) => (m[k] = true, m), {}) }).length), [0, 0]);
  check('a row before the window, a row ahead of the clock, a row with no time', run(J, [row('a', 'price', 8), row('a', 'price', -1), row('a', 'price', 1, { at: null })]), []);
  check('a property id outside the set yields nothing', run(J, [row('zz', 'price', 1), { field: 'price', at: ago(1), source: 'Asana', old_value: 1, pitch_id: 'q1' }, { field: 'price', at: ago(1), source: 'Asana', old_value: 1, dev_project_id: 'd1' }]), []);
  check('no rows, no listings: nothing', [run(J, []), run([], [row('a', 'price', 1)]), SN.lines()], [[], [], []]);
}
{
  // new to the board: one line, its first sync's rows are not read
  const N = job('n', '4 New Ct', { createdAt: ago(2) });
  check('a listing new to the board: one line, whatever its rows say',
    run([N], [row('n', 'stage', 1, { old_value: 'Prep', new_value: 'Live' }), row('n', 'price', 1), row('n', 'beds', 1)]), [{ id: 'n', name: '4 New Ct', href: 'job/?listing=n', text: 'New on the board', at: NOW - 2 * DAY, kind: 'new' }]);
  check('a listing made before the window is not new', run([job('n', 'x', { createdAt: ago(8) })], []), []);
}
{
  // one line a listing, newest first by the leading change's time
  const J = ['a', 'b', 'c'].map(id => job(id, 'Listing ' + id));
  const ls = run(J, [row('a', 'beds', 0.5), row('a', 'price', 4), row('b', 'price', 2), row('c', 'beds', 3), row('c', 'baths', 1)]);
  check('one line a listing, newest first by its leading change', texts(ls), ['Listing c 2 details updated', 'Listing b Price changed', 'Listing a Price changed, 1 detail also changed']);
}
{
  const many = n => Array.from({ length: n }, (x, i) => job('j' + i, 'Listing ' + i));
  const rows = n => many(n).map((j, i) => row(j.id, 'price', 1 + i / 100));
  const f = n => { const r = SN.fold(run(many(n), rows(n))); return [r.top.length, r.rest.length, r.over]; };
  check('the fold: three, then the rest, never more than twenty', [f(0), f(3), f(4), f(5), f(6), f(9), f(20), f(21), f(40)],
    [[0, 0, false], [3, 0, false], [3, 1, false], [3, 2, false], [3, 3, false], [3, 6, false], [3, 17, false], [3, 17, true], [3, 17, true]]);
  check('the fold keeps the order', SN.fold(run(many(7), rows(7))).rest.map(l => l.name), ['Listing 3', 'Listing 4', 'Listing 5', 'Listing 6']);
  check('TOP is three', SN.TOP, 3);
}

/* ---------- nothing a person shouldn't read: figures and names planted everywhere a row could hold them ---------- */
{
  const NAMES = ['Dana Planted', 'Rowan Seller', '77 Hidden Rd'];
  const plant = { note: 'Dana Planted raised it to $4,750,000 for Rowan Seller at 77 Hidden Rd', old_value: '$4,750,000 Dana Planted', new_value: '4500000 Rowan Seller 77 Hidden Rd' };
  const fields = ['stage', 'price', 'rent', 'agentIds', 'suggestedAgentIds', 'piece:showsheet'].concat(DATE_KEYS, FACT_NAMES, ['label', 'asana name', 'milestone_hints', 'match', 'made-up']);
  const J = fields.map((f, i) => job('f' + i, 'Listing ' + i, { stage: 'In contract' }));
  // each field alone on its own listing, then every field on one listing
  const alone = fields.map((f, i) => row('f' + i, f, 1, plant)).concat(fields.map((f, i) => row('f' + i, 'stage', 2, { old_value: 'Live', new_value: 'In contract', note: plant.note })));
  const all = fields.map(f => row('all', f, 1, plant)).concat([row('all', 'stage', 2, { old_value: 'Live', new_value: 'In contract', note: plant.note })]);
  const ls = run(J.concat([job('all', 'Everything', { stage: 'In contract' })]), alone.concat(all));
  const bad = ls.filter(l => /\d{4,}/.test(l.text) || l.text.indexOf('$') !== -1 || NAMES.some(n => l.text.indexOf(n) !== -1) || /undefined|null|NaN|\[object/.test(l.text));
  check('planted prices and names: a line for every listing, and no sentence holds a run of four digits, a "$" or a planted name', [ls.length, bad], [J.length + 1, []]);
  check('planted: the listing with every field says each kind once',
    ls.filter(l => l.id === 'all').map(l => l.text), ['Moved to In contract, price, agents, ' + DATE_KEYS.length + ' dates and ' + FACT_NAMES.filter(f => f !== 'price' && f !== 'rent').length + ' details also changed, new piece ready']);
  // a stage row's planted values are compared, never printed
  check('planted: a stage row whose values are not stage words prints only the listing\'s own stage', texts(run([job('s', 'x', { stage: 'In contract' })], [row('s', 'stage', 1, plant)])), ['x Moved to In contract']);
  // by behaviour: a row whose free-text column and other values throw when read still makes its line
  const trap = f => { const r = { property_id: 't', field: f, at: ago(1), source: 'Asana' }; let touched = 0;
    Object.defineProperty(r, 'note', { get() { touched++; throw new Error('the note was read'); }, enumerable: true });
    Object.defineProperty(r, 'new_value', { get() { if (f !== 'stage') { touched++; throw new Error('a value was read'); } return 'In contract'; }, enumerable: true });
    Object.defineProperty(r, 'old_value', { get() { return f === 'stage' ? 'Live' : { toString() { touched++; throw new Error('an old value was read as text'); } }; }, enumerable: true });
    return [r, () => touched]; };
  const got = ['stage', 'price', 'agentIds', 'ccOn', 'beds', 'piece:showsheet'].map(f => { const [r, n] = trap(f); let out; try { out = run([job('t', 'x', { stage: 'In contract' })], [r]).length; } catch (e) { out = e.message; } return [out, n()]; });
  check('only the allowed columns of a row are read (the others throw here)', got, [[1, 0], [1, 0], [1, 0], [1, 0], [1, 0], [1, 0]]);
  const src = fs.readFileSync(path.join(__dirname, '..', 'assets', 'js', 'since.js'), 'utf8');
  check('since.js never reads a row\'s note', [/\.note\b/.test(src), /\[\s*['"]note['"]\s*\]/.test(src)], [false, false]);
  check('since.js uses a row\'s values in these places only: tested or compared, never shown (a new one needs a look)', [(src.match(/new_value/g) || []).length, (src.match(/old_value/g) || []).length], [6, 7]);
}

/* ---------- developments ---------- */
{
  const MS = require('../assets/js/dev-milestones.js');
  const on = d => ago(d).slice(0, 10);
  const E = (d, src, over) => Object.assign({ done: true, on: on(d), source: src || 'Asana', auto: true, note: 'Asana: Dana Planted $9,999,999', evidence: 'e' + d }, over);
  const dev = (id, over, row) => Object.assign({ id, name: id + ' Dev', href: 'job/?dev=' + id, live: true, homes: [], row: Object.assign({ slug: id, status: 'active', milestones: {}, facts: { kind: 'multi' }, overview: {} }, row) }, over);
  const dr = (id, field, days, was, now, over) => Object.assign({ dev_project_id: id, field, at: ago(days), source: 'Asana', old_value: was, new_value: now, note: 'Dana Planted' }, over);
  const drun = (devs, changes, over) => SN.devLines(Object.assign({ devs, changes, from: NOW - 7 * DAY, now: NOW, phaseOf: r => MS.currentPhase(r) >= 0 ? MS.stageWord(r) : null, labels: WS.DEV_LABEL, dateKeys: DATE_KEYS, factNames: FACT_NAMES }, over));
  const said = (ms, rows, row, over) => drun([dev('d', over, Object.assign({ milestones: ms }, row))], rows).map(l => l.text);
  const flat = x => Object.keys(x).sort().reverse().reduce((m, k) => { m[k] = x[k]; return m; }, {});

  const R1 = E(2), F1 = E(3), B1 = E(1);
  check('dev: a milestone ticked off, whatever the key order', said({ finishes: R1 }, [dr('d', 'milestones', 1, null, flat(R1))]), ['Ticked off Finishes']);
  check('dev: two are named, three are counted', [said({ finishes: R1, branding: F1 }, [dr('d', 'milestones', 1, null, R1), dr('d', 'milestones', 1, null, F1)])[0], said({ finishes: R1, branding: F1, renders: B1 }, [R1, F1, B1].map(e => dr('d', 'milestones', 1, null, e)))[0]].map(t => /(?:^|, )(?:ticked off )?((?:Finishes and Branding|Branding and Finishes)|3 milestones)/i.test(t)), [true, true]);
  check('dev: a late fill of an old day is not news; a person\'s tick always is', [said({ finishes: E(31 + 1) }, [dr('d', 'milestones', 1, null, E(32))]), said({ finishes: E(90, 'Matt') }, [dr('d', 'milestones', 1, null, E(90, 'Matt'), { source: 'Matt' })])], [[], ['Ticked off Finishes']]);
  { const rows = [dr('d', 'milestones', 1, null, R1), dr('d', 'milestones', 1, null, F1)], ms = { landClosed: R1, permits: F1 }, tell = sees => drun([dev('d', {}, { milestones: ms })], rows, { sees }).map(l => l.text.includes('Land closed'));
    check('dev: the land purchase is named only to someone who may hear of it', [tell(null), tell(() => true), tell(k => k !== 'landClosed'), drun([dev('d', {}, { milestones: { landClosed: R1 } })], rows.slice(0, 1), { sees: k => k !== 'landClosed' })], [[true], [true], [false], []]); }
  check('dev: a day within 30 days before the row is', said({ finishes: E(30) }, [dr('d', 'milestones', 1, null, E(30))]), ['Ticked off Finishes']);
  check('dev: South Street\'s folder counts for milestones, a seed or a match never does', [said({ finishes: R1 }, [dr('d', 'milestones', 1, null, R1, { source: 'folder' })]), said({ finishes: R1 }, [dr('d', 'milestones', 1, null, R1, { source: 'seed' })]), said({}, [dr('d', 'match', 1, 1, 2), dr('d', 'milestone_hints', 1, 1, 2), dr('d', 'drive_folder', 1, 'a', 'b')])], [['Ticked off Finishes'], [], []]);
  check('dev: undone since, in progress, or already done before: nothing', [said({}, [dr('d', 'milestones', 2, null, R1), dr('d', 'milestones', 1, R1, null)]), said({ permits: { done: false, inProgress: true, source: 'SSDG' } }, [dr('d', 'milestones', 1, null, { done: false, inProgress: true, source: 'SSDG' })]), said({ finishes: R1 }, [dr('d', 'milestones', 1, F1, R1)])], [[], [], []]);
  check('dev: ticked, then a better source took it over in the window: still one tick', said({ finishes: R1 }, [dr('d', 'milestones', 3, null, F1, { source: 'folder' }), dr('d', 'milestones', 1, F1, R1)]), ['Ticked off Finishes']);
  check('dev: its evidence reworded since: found by its day and source, but only when one milestone has them',
    [said({ finishes: Object.assign({}, R1, { note: 'other' }) }, [dr('d', 'milestones', 1, null, R1)]), said({ finishes: Object.assign({}, R1, { note: 'x' }), branding: Object.assign({}, R1, { note: 'y' }) }, [dr('d', 'milestones', 1, null, R1)])], [['Ticked off Finishes'], []]);
  { const before = { agreement: E(200), renders: E(200), finishes: E(200), floorplans: E(200) }, now = Object.assign({}, before, { branding: R1 });
    const a = MS.stageWord({ slug: 'd', milestones: before, facts: { kind: 'multi' }, overview: {} }), b = MS.stageWord({ slug: 'd', milestones: now, facts: { kind: 'multi' }, overview: {} });
    check('dev: the last milestone of a phase moves it on', [a !== b, said(now, [dr('d', 'milestones', 1, null, R1)])], [true, ['Moved to ' + b + ', Branding ticked off']]); }
  const Q = { facts: { kind: 'multi', completion: 'Q4 2027' } };
  check('dev: a completion date, new, changed, and changed then put back', [said({}, [dr('d', 'facts', 1, null, 'Q4 2027', { source: 'Matt' })], Q), said({}, [dr('d', 'facts', 3, 'Q2 2027', 'Q3 2027', { source: 'Matt' }), dr('d', 'facts', 1, 'Q3 2027', 'Q4 2027', { source: 'Matt' })], Q),
    said({}, [dr('d', 'facts', 3, 'Q4 2027', 'Q3 2027', { source: 'Matt' }), dr('d', 'facts', 1, 'Q3 2027', 'Q4 2027', { source: 'Matt' })], Q)], [['Completion date set'], ['New completion date'], []]);
  check('dev: one milestone taken out, another ticked for the first time: the tick is still news', said({ finishes: R1 }, [dr('d', 'milestones', 3, F1, null), dr('d', 'milestones', 1, null, R1)]), ['Ticked off Finishes']);
  check('dev: a tick taken out and put back is no news', said({ finishes: R1 }, [dr('d', 'milestones', 3, R1, null), dr('d', 'milestones', 1, null, Object.assign({}, R1, { note: 'x' }))]), []);
  check('dev: ticked, then turned down: another milestone with the same day and source is never named for it', said({ renders: { done: false, off: true }, floorplans: Object.assign({}, R1, { note: 'y' }) }, [dr('d', 'milestones', 3, null, R1), dr('d', 'milestones', 1, R1, { done: false, off: true }, { source: 'Matt' })]), []);
  check('dev: another fact cleared, then a first completion date: it is the first, and the cleared fact still counts', said({}, [dr('d', 'facts', 3, 'Planted', null, { source: 'Matt' }), dr('d', 'facts', 1, null, 'Q4 2027', { source: 'Matt' })], Q), ['Completion date set, 1 detail also changed']);
  check('dev: other facts: one, or more than one (never counted: they may be one fact twice)', [said({}, [dr('d', 'facts', 1, 'a', 'b')]), said({}, [dr('d', 'facts', 2, 'a', 'b'), dr('d', 'facts', 1, 'b', 'c')])], [['1 detail updated'], ['Details updated']]);
  check('dev: new on the board (its other rows left out), finished, and one not live that did not just finish',
    [said({ finishes: R1 }, [dr('d', 'created', 1, null, 'x', { source: 'Helper' }), dr('d', 'milestones', 1, null, R1)]), said({ finishes: R1 }, [dr('d', 'status', 1, 'active', 'finished', { source: 'Matt' }), dr('d', 'milestones', 1, null, R1)], { status: 'finished' }, { live: false }),
      said({ finishes: R1 }, [dr('d', 'milestones', 1, null, R1)], { status: 'dormant' }, { live: false })], [['New on the board'], ['Finished'], []]);
  const H = { homes: [{ id: 'h1', createdAt: ago(90) }, { id: 'h2', createdAt: ago(2) }] };
  check('dev: a home folded into it: its price and dates, never its stage, nothing of a home made in the window',
    [said({}, [row('h1', 'price', 1), row('h1', 'stage', 1, { old_value: 'Prep', new_value: 'Live' }), row('h1', 'beds', 2), row('h1', 'beds', 1)], {}, H), said({}, [row('h2', 'price', 1), row('zz', 'price', 1)], {}, H)], [['Price changed, 1 detail also changed'], []]);
  check('dev: outside the window, ahead of the clock, another development\'s: nothing', said({ finishes: R1 }, [dr('d', 'milestones', 8, null, R1), dr('d', 'milestones', -1, null, R1), dr('x', 'milestones', 1, null, R1)]), []);
  const all = drun([dev('d', H, { milestones: { finishes: R1 }, facts: { completion: 'Planted Q1 2030' } }), dev('e', {}, { milestones: { renders: R1 } })],
    [dr('d', 'milestones', 2, null, R1), dr('d', 'facts', 1, 'Planted', 'Planted Q1 2030'), row('h1', 'price', 1, { old_value: '$9,999,999', new_value: '$8,888,888' }), dr('e', 'milestones', 1, null, R1)]);
  check('dev: one line each, newest first, and no value, day, person or note in any', [all.map(l => l.id), /Planted|\$|9,999|8,888|20\d\d|Q1/.test(JSON.stringify(all.map(l => l.text)))], [['e', 'd'], false]);
  check('dev: nothing to go on is nothing', [SN.devLines(), SN.devLines({ devs: [null, dev('d')], changes: [null, {}] })], [[], []]);
}

if (failures.length) {
  console.error('FAIL ' + failures.length + ' of ' + (pass + failures.length));
  failures.forEach(f => console.error('  - ' + f));
  process.exit(1);
}
console.log('OK ' + pass + ' checks');
