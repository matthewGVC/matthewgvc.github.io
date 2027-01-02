/* ============================================================
   Tests for assets/js/match-check.js — the Match check, M1 to M35
   (spec §5, plan §8b), the dismiss rule and roster drift (D71).
   Made-up jobs only.

   Plain Node:  node scripts/test-match-check.js
   ============================================================ */
'use strict';

const M = require('../assets/js/match-check.js');

let pass = 0;
const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}

const ROSTER = [
  { id: 'agent-one', name: 'Ann Example' },
  { id: 'agent-two', name: 'Ben Sample' },
  { id: 'agent-three', name: 'Cal Testing' }
];
const INITIALS = { AE: 'agent-one', BS: 'agent-two', CT: 'agent-three', PX: 'past:Pat Former', OX: 'other:Olive Other', QQ: null };
const NOW = '2026-10-20T16:00:00Z';
const pending = [];   // checks that wait on the helper's store; the end waits for them

/* a clean job: Asana and DE agree on everything */
function job(o) {
  const base = {
    id: 'p1', stage: 'Live', de_stage: 'Live', de_listing_id: '900001',
    drive_folder: 'GVC - New York/Building Information/100 Example St/4A', folder_state: 'linked',
    core: { address: '100 Example St', unit: '4A', price: 2250000, agentIds: ['agent-one'] },
    asana: {
      gid: '9000000000001', name: '100 Example St - 4A', section: 'Active', status: 'Active',
      stageFromStatus: 'Live', stageFromSection: 'Live', statusSince: '2026-09-01',
      pointPerson: 'AE', assignee: 'Ops Person', completed: false,
      fields: {
        'Listing Status': 'Active', '💵 Current Price': 2250000, 'ℹ️ Property Stats': ['🛏️ 2 Bedrooms', '🚿 2 Full Baths'],
        'ℹ️ Property Type': ['Condo'], 'ℹ️ INT SF': 1200, '🗓️ Listing Date': '2026-09-01', '🗓️ AO Date': null, '🗓️ CS Date': null, '🛜 Elliman Link': 'https://www.elliman.com/listing/x/900001',
        '🛜 Google Drive Link': 'https://drive.google.com/drive/folders/abc123', '🧑‍💼 Point Person': 'AE'
      },
      checklist: [{ block: 'prep', steps: [
        { name: 'Revise/Brand Floorplan', done: true, doneOn: '2026-08-20', who: null },
        { name: 'Create Show Sheet', done: true, doneOn: '2026-08-25', who: null },
        { name: 'Send Just Listed Email', done: true, doneOn: '2026-09-02', who: null }
      ] }]
    },
    milestones: { listedOn: { on: '2026-09-01', planned: false } },
    de: { status: 'Active', price: 2250000, beds: 2, baths: 2, halfBaths: 0, sqft: 1200, listingUrl: 'https://www.elliman.com/listing/x/900001' },
    scan: { found: { floorplan: '2026-08-19', showsheet: '2026-08-24' }, scannedAt: '2026-10-20T06:00:00Z' },
    match: null
  };
  const out = JSON.parse(JSON.stringify(base));
  Object.keys(o || {}).forEach(k => {
    if ((k === 'asana' || k === 'core' || k === 'de') && o[k]) out[k] = Object.assign(out[k] || {}, o[k]);
    else out[k] = o[k];
  });
  return out;
}
const ctx = o => Object.assign({ roster: ROSTER, initials: INITIALS, people: [], now: NOW }, o || {});
const codes = list => list.map(m => m.code);
const has = (list, code) => list.filter(m => m.code === code);

/* ---------- a clean job has nothing ---------- */
check('clean job: no mismatches', codes(M.check(job(), ctx())), []);
check('every item has the shape', Object.keys(M.check(job({ de_stage: 'In contract' }), ctx())[0]).sort(),
  ['code', 'fixAt', 'key', 'since', 'text', 'values', 'who']);

/* ---------- M1: Asana ahead of DE, 14 days grace from the history date ---------- */
const ao = { stage: 'Accepted offer', asana: { status: 'Accepted Offer/Attorney Review', section: 'Accepted Offer/Attorney Review',
  stageFromStatus: 'Accepted offer', stageFromSection: 'Accepted offer', statusSince: '2026-10-03' } };
check('M1: Accepted offer 14 days, DE Active → not yet', has(M.check(job(ao), ctx({ now: '2026-10-17T16:00:00Z' })), 'M1').length, 0);
{ // the offer is the rental's: the sale is rightly still Active at Elliman
  const sr = (v, o) => { const j = job(Object.assign({}, ao, { kind: 'sale' }, o)); j.asana = Object.assign({}, j.asana, { fields: Object.assign({}, j.asana.fields, { 'Sale/Rent': v }) }); return has(M.check(j, ctx({ now: '2026-10-18T16:00:00Z' })), 'M1').length; };
  check('M1: an offer on the rental says nothing about the sale', [sr('For Rent'), sr('For Sale'), sr('For Sale or Rent'), sr('For Rent', { kind: 'rental' })], [0, 1, 1, 1]);
}
let m1 = has(M.check(job(ao), ctx({ now: '2026-10-18T16:00:00Z' })), 'M1');
check('M1: day 15 → fires', m1.length, 1);
check('M1: text', m1[0] && m1[0].text, 'Asana says Accepted offer since Oct 3; DE still says Live. Have it changed on DE, or correct the stage in Asana.');
check('M1: values, fix at DE, since', m1[0] && [m1[0].values, m1[0].fixAt, m1[0].since], [{ asana: 'Accepted offer', de: 'Live' }, 'DE', '2026-10-03']);
check('M1: who is the Point Person', m1[0] && m1[0].who, ['Ann Example']);
m1 = has(M.check(job({ de_stage: 'In contract' }), ctx()), 'M1');
check('M1: DE ahead of Asana fires at once, fix in Asana', m1[0] && [m1[0].text, m1[0].fixAt], ['DE says In contract; Asana still says Live. Change its Listing Status in Asana.', 'Asana']);
check('M1: a stage left from an Elliman link since undone is nobody\'s word', has(M.check(job({ de_stage: 'In contract', de_listing_id: null }), ctx()), 'M1').length, 0);
check('M1: no DE stage → no M1', has(M.check(job({ de_stage: null, de_listing_id: null, de: null, stage: 'Prep',
  asana: { status: 'In Prep to List', section: 'In Prep to List', stageFromStatus: 'Prep', stageFromSection: 'Prep' } }), ctx()), 'M1').length, 0);
check('M1: Sold and Rented on DE agree with Sold in Asana', has(M.check(job({ stage: 'Sold', de_stage: 'Sold',
  asana: { status: 'Complete', section: 'Complete', stageFromStatus: 'Sold', stageFromSection: 'Sold' } }), ctx()), 'M1').length, 0);
check('M1: statusSince from history', M.statusSince([
  { type: 'status', at: '2026-09-01T15:00:00Z', from: 'In Prep to List', to: 'Active' },
  { type: 'status', at: '2026-10-03T15:00:00Z', from: 'Active', to: 'Accepted Offer/Attorney Review' }], 'Accepted offer'), '2026-10-03');
check('M1: statusSince none', M.statusSince([], 'Live'), null);

/* ---------- M1 on a listing the workspace itself sent from Active back to In Prep to List (R11b): 14 days, then Elliman is what to fix ---------- */
{
  const at = d => '2026-10-' + d + 'T16:00:00Z';
  const re = (marker, over) => job(Object.assign({ stage: 'Prep' }, over || {}, { asana: Object.assign({ status: 'In Prep to List', section: 'In Prep to List', stageFromStatus: 'Prep', stageFromSection: 'Prep', statusSince: '2026-10-04' }, marker ? { relistAt: marker } : {}, (over || {}).asana || {}) }));
  const seen = (iso, id) => new Map([[id || '900001', iso]]);
  const run = (j, now, deSeen) => { const l = M.check(j, ctx({ now, deSeen })); return [has(l, 'M1').map(m => [m.text, m.fixAt, m.since, m.values]), l.waiting]; };
  const MOVED = '2026-10-03T15:00:00.000Z';
  const LINE = [['Asana says Prep since Oct 3; DE still says Live. Have it changed on DE, or correct the stage in Asana.', 'DE', '2026-10-03', { asana: 'Prep', de: 'Live' }]];
  const AHEAD = [['DE says Live; Asana still says Prep. Change its Listing Status in Asana.', 'Asana', null, { asana: 'Prep', de: 'Live' }]];
  check('M1 relist: 1 and 14 days after the move, no line, and the wait writes nothing', [run(re(MOVED), at('04'), seen(at('04'))), run(re(MOVED), at('17'), seen(at('17')))], [[[], {}], [[], {}]]);
  check('M1 relist: day 15: a line to fix at Elliman, since the day the workspace made the move (not Asana\'s status day)', run(re(MOVED), at('18'), seen(at('18'))), [LINE, {}]);
  check('M1 relist: the day is New York\'s (a move at 9 pm there is the next day in UTC)', run(re('2026-10-04T01:00:00.000Z'), at('18'), seen(at('18')))[0], LINE);
  check('M1 relist: an old marker still words the line this way', run(re(MOVED), '2027-03-01T16:00:00Z', seen('2027-03-01T06:00:00Z'))[0].map(x => [x[1], x[2]]), [['DE', '2026-10-03']]);
  check('M1 relist: the Listing Date, new, old or blank, changes nothing', ['2026-12-01', '2026-09-01', null].map(d => [at('10'), at('18')].map(n => run(re(MOVED, { milestones: d ? { listedOn: { on: d, planned: d > '2026-10-18' } } : {},
    asana: { fields: Object.assign({}, job().asana.fields, { '🗓️ Listing Date': d }) } }), n, seen(n))[0])), Array(3).fill([[], LINE]));
  check('M1 relist: dragged to Prep by hand in Asana (no marker): at once, fix Asana, as before', run(re(null), at('04'), seen(at('04'))), [AHEAD, {}]);
  check('M1 relist: a marker that is no time is no marker', [run(re('soon'), at('04'), seen(at('04')))[0], run(re(true), at('04'), seen(at('04')))[0]], [AHEAD, AHEAD]);
  check('M1 relist: Elliman past Active: at once, as before, marker or not', ['Accepted offer', 'In contract', 'Sold'].map(s => run(re(MOVED, { de_stage: s }), at('04'), seen(at('04')))[0].map(x => [x[0], x[1]])),
    [[['DE says Accepted offer; Asana still says Prep. Change its Listing Status in Asana.', 'Asana']], [['DE says In contract; Asana still says Prep. Change its Listing Status in Asana.', 'Asana']], [['DE says Sold; Asana still says Prep. Change its Listing Status in Asana.', 'Asana']]]);
  check('M1 relist: Elliman seen 6 days ago, and exactly 7: the line; 8 days ago: none', [12, 11, 10].map(d => run(re(MOVED), at('18'), seen(at(d)))[0].length), [1, 1, 0]);
  check('M1 relist: no stored row at Elliman, no last seen, or no Elliman number: not seen, no line', [run(re(MOVED), at('18'), new Map())[0], run(re(MOVED), at('18'), seen(null))[0], run(re(MOVED), at('18'), seen(at('18'), '900002'))[0], run(re(MOVED, { de_listing_id: null }), at('18'), seen(at('18')))[0]], [[], [], [], []]);
  check('M1 relist: a rental is the same', run(re(MOVED, { kind: 'rental' }), at('18'), seen(at('18')))[0], LINE);
  check('M1 relist: the marker on a listing that is Active does nothing', run(re(MOVED, { stage: 'Live' }), at('18'), seen(at('18')))[0], []);
  // when Elliman's rows could not be read (or a page asks): what the stored check said stands
  const kept = { list: [{ code: 'M1', key: 'M1', text: LINE[0][0], values: LINE[0][3], fixAt: 'DE', who: ['Ann Example'], since: '2026-10-03' }], dismissed: {} };
  const wrong = { list: [{ code: 'M1', key: 'M1', text: AHEAD[0][0], values: AHEAD[0][3], fixAt: 'Asana', who: ['Ann Example'], since: '2026-10-02' }], dismissed: {} };
  check('M1 relist: last seen not given: the stored line stays, only one to fix at Elliman, and none is made', [run(re(MOVED, { match: kept }), at('20'))[0], run(re(MOVED, { match: kept }), at('20'), null)[0], run(re(MOVED, { match: wrong }), at('20'), null)[0], run(re(MOVED), at('20'), null)[0], run(re(MOVED, { match: kept }), at('10'), null)[0]],
    [LINE, LINE, [], [], []]);
  { const w = { list: [], dismissed: {}, waiting: { M23: '2026-10-02' } }, j = re(MOVED, { match: w }); check('M1 relist: the wait adds nothing to the stored waiting days', M.check(j, ctx({ now: at('10'), deSeen: seen(at('10')) })).waiting.M1, undefined); }
}
/* a first listing Elliman shows before Asana says Active: at once, as before */
check('M1: a first listing Elliman shows first', has(M.check(job({ stage: 'Prep', asana: { status: 'In Prep to List', section: 'In Prep to List', stageFromStatus: 'Prep', stageFromSection: 'Prep' } }), ctx({ deSeen: new Map([['900001', NOW]]) })), 'M1').map(m => m.fixAt), ['Asana']);

/* ---------- M44: an open listing Elliman stopped showing (2026-12-22) ---------- */
{
  const at = d => '2026-10-' + d + 'T16:00:00Z', N = at('20');
  // the listing last seen on `d`; another row read today keeps the feed fresh unless `feed` says when it was last read
  const seen = (d, feed) => new Map([['900001', d], ['900009', feed || N]]);
  const run = (o, deSeen, now) => has(M.check(job(o), ctx({ now: now || N, deSeen })), 'M44').map(m => [m.text, m.fixAt, m.since, m.values]);
  const LINE = [['Last seen on Elliman Oct 15. Put it back on Elliman, or change its stage in Asana.', 'DE', '2026-10-15', { lastSeen: '2026-10-15' }]];
  check('M44: gone more than 3 days: one plain line', run({}, seen(at('15'))), LINE);
  check('M44: 3 days is not yet, 4 is', [run({}, seen(at('17'))).length, run({}, seen(at('16'))).length], [0, 1]);
  check('M44: still there today: nothing', run({}, seen(N)), []);
  check('M44: Accepted offer, In contract and a rental too', [{ stage: 'Accepted offer' }, { stage: 'In contract' }, { kind: 'rental' }].map(o => run(o, seen(at('15'))).length), [1, 1, 1]);
  check('M44: Prep, a closed one, an archived one, our own purchase: nothing', [{ stage: 'Prep' }, { stage: 'Sold' }, { stage: 'Rented' }, { stage: 'Off market' }, { stage: 'Archived' }, { side: 'buy' }].map(o => run(o, seen(at('10'))).length), [0, 0, 0, 0, 0, 0]);
  check('M44: never on Elliman (no number, or no row of it): nothing', [run({ de_listing_id: null }, seen(at('10'))), run({}, new Map([['900009', N]]))], [[], []]);
  check('M44: the whole feed stale (last read 40 hours ago): nothing', run({}, seen(at('10'), '2026-10-19T00:00:00Z')), []);
  check('M44: 14 days after "getting it ready to relist": nothing until day 15', [run({ asana: { relistAt: at('06') } }, seen(at('10'))).length, run({ asana: { relistAt: at('05') } }, seen(at('10'))).length], [0, 1]);
  check('M44: a development\'s unit with no Asana task is checked too', has(M.check(job({ asana: null, asana_gid: null, dev_project_id: 'd1', stage_source: 'DE' }), ctx({ deSeen: seen(at('15')) })), 'M44').map(m => [m.text, m.who]), [['Last seen on Elliman Oct 15. If it is still on the market, put it back on Elliman.', []]]);
  check('M44: the year is said when it isn\'t this one', run({}, new Map([['900001', '2026-12-28T16:00:00Z'], ['900009', '2027-01-05T16:00:00Z']]), '2027-01-05T16:00:00Z').map(x => x[0]), ['Last seen on Elliman Dec 28, 2026. Put it back on Elliman, or change its stage in Asana.']);
  const kept = { list: [{ code: 'M44', key: 'M44', text: LINE[0][0], values: LINE[0][3], fixAt: 'DE', who: [], since: '2026-10-15' }], dismissed: {} };
  { const u = over => job(Object.assign({ asana: null, asana_gid: null, dev_project_id: 'd1', stage_source: 'DE', match: kept }, over)), stale = seen(at('15'), '2026-10-18T00:00:00Z');
    check('M44: the feed not read for days: a unit keeps its stored line, makes no new one, and a listing\'s goes as before', [u(), u({ match: null }), job({ match: kept })].map(j => has(M.check(j, ctx({ now: N, deSeen: stale, unitSeen: j.dev_project_id ? at('15') : undefined })), 'M44').length), [1, 0, 0]); }
  check('M44: last seen not known: the stored line stays, none is made', [run({ match: kept }, null), run({}, null)], [LINE, []]);
  check('M44: it stands alone: no line saying what Elliman "still" shows', has(M.check(job({ stage: 'In contract', asana: { statusSince: '2026-09-01' } }), ctx({ now: N, deSeen: seen(at('10')) })), 'M1').length, 0);
}

/* ---------- M2: Asana task gone (Matt's pick B, 2026-12-11: no "not on Elliman" line) ---------- */
let m2 = has(M.check(job({ asana: { gone: '2026-10-19T07:00:00Z' } }), ctx()), 'M2');
check('M2: gone', m2.map(m => [m.text, m.fixAt, m.since]), [['Its Asana task is gone. Link the task that took its place, or if there is none, ask Matt to archive the listing.', 'Asana', '2026-10-19']]);
check('M2: a task marked [Duplicate] is not said to be gone', has(M.check(job({ asana: { gone: '2026-10-19T07:00:00Z', goneWhy: 'duplicate' } }), ctx()), 'M2').map(x => x.text), ['Its Asana task is marked [Duplicate]. Link the one it is a copy of, or take the mark off its name in Asana.']);
m2 = has(M.check(job({ de_listing_id: null, de: null, de_stage: null, asana: { statusSince: '2026-09-01' } }), ctx()), 'M2');
check('M2: Live in Asana for weeks, not on DE: no line (deals are often kept off Elliman on purpose)', m2.length, 0);
check('M2: Live 60 days, not on DE: still no line', has(M.check(job({ de_listing_id: null, de: null, de_stage: null, asana: { statusSince: '2026-08-21' } }), ctx()), 'M2').length, 0);
check('M2: DE-only listing', M.checkDeListing({ de_listing_id: '900009', gvc_listed: true, courtesy: 'Douglas Elliman: Test Agent', raw: { listingUrl: 'https://x/9' } }).text,
  'On DE, not in Asana.');
check('M2: DE listing not GVC → nothing', M.checkDeListing({ de_listing_id: '900010', gvc_listed: false }), null);

/* ---------- M3: price ---------- */
let m3 = has(M.check(job({ asana: { fields: Object.assign({}, job().asana.fields, { '💵 Current Price': 2100000 }) } }), ctx()), 'M3');
check('M3: Asana price ≠ DE price', m3.map(m => [m.text, m.values, m.fixAt]), [['Asana says $2.1M; DE says $2.25M. Change the Current Price in Asana to match. If DE is the wrong one, change it there first.', { asana: 2100000, de: 2250000 }, 'Asana']]);
check('M3: same price → nothing', has(M.check(job(), ctx()), 'M3').length, 0);
const m3f = o => Object.assign({}, job().asana.fields, o);
check('M3: Current Price blank, Original differs → nothing (435 E57)',
  has(M.check(job({ asana: { fields: m3f({ '💵 Current Price': null, '💵 Original Price': 2650000 }) } }), ctx()), 'M3').length, 0);
check('M3: Current Price 0 → nothing', has(M.check(job({ asana: { fields: m3f({ '💵 Current Price': 0, '💵 Original Price': 2650000 }) } }), ctx()), 'M3').length, 0);
check('M3: For Rent in Asana on a sale job → nothing (a linking problem, 404 Park)',
  has(M.check(job({ kind: 'sale', asana: { fields: m3f({ 'Sale/Rent': 'For Rent', '💵 Current Price': 12200 }) } }), ctx()), 'M3').length, 0);
check('M3: rental job, For Rent, prices differ → fires (84 Diane)',
  has(M.check(job({ kind: 'rental', de: { price: 2400 }, asana: { fields: m3f({ 'Sale/Rent': 'For Rent', '💵 Current Price': 2600 }) } }), ctx()), 'M3').map(m => m.text),
  ['Asana says $2,600/mo; DE says $2,400/mo. Change the Current Price in Asana to match. If DE is the wrong one, change it there first.']);
check('M3: For Sale or Rent on a rental job still compares',
  has(M.check(job({ kind: 'rental', de: { price: 17000 }, asana: { fields: m3f({ 'Sale/Rent': 'For Sale or Rent', '💵 Current Price': 16000 }) } }), ctx()), 'M3').length, 1);

/* ---------- M3 and M22 after a price saved from the listing's page (asana.priceAsk) ---------- */
{
  const ask = o => Object.assign({ field: 'current', from: 2250000, to: 2100000, at: '2026-10-09T03:30:00.000Z', elliman: 2250000 }, o);
  const run = (fields, priceAsk, de, more) => M.check(job(Object.assign({ asana: { priceAsk, fields: m3f(fields) }, de: Object.assign({ priceChangePercent: 0 }, de) }, more)), ctx()).filter(m => m.code === 'M3' || m.code === 'M22');
  const C = '💵 Current Price', O = '💵 Original Price', codes = l => l.map(m => m.code + ' ' + m.fixAt);
  const first = run({ [C]: 2100000, [O]: 2400000 }, ask());
  check('price saved here: Elliman is the one behind, in words, on the New York day, and M22 is quiet', first.map(m => [m.code, m.text, m.values, m.fixAt]),
    [['M3', 'The price was changed here to $2,100,000 on Oct 8. DE last showed $2,250,000. If the new price is right and it is listed there, change it there.', { asana: 2100000, de: 2250000, changedOn: '2026-10-08' }, 'DE']]);
  check('without the note, as before: both lines, Asana to fix', codes(run({ [C]: 2100000, [O]: 2400000 })), ['M3 Asana', 'M22 Asana']);
  check('Asana holds something else now: as before', codes(run({ [C]: 2150000, [O]: 2400000 }, ask())), ['M3 Asana', 'M22 Asana']);
  check('Elliman has moved to something else: as before', codes(run({ [C]: 2100000, [O]: 2400000 }, ask(), { price: 2200000 })), ['M3 Asana', 'M22 Asana']);
  check('the two agree: no M3', codes(run({ [C]: 2100000, [O]: 2250000 }, ask(), { price: 2100000 })).filter(x => /M3/.test(x)), []);
  check('only the Original Price was changed, Current blank or 0: the line comes', [null, 0].map(v => codes(run({ [C]: v, [O]: 2100000 }, ask({ field: 'original' })))), [['M3 DE'], ['M3 DE']]);
  check('and not once Current is filled in', codes(run({ [C]: 2250000, [O]: 2100000 }, ask({ field: 'original' }))).filter(x => /M3/.test(x)), []);
  check('not on Elliman then: as before', codes(run({ [C]: 2100000, [O]: 2250000 }, ask({ elliman: null })))[0], 'M3 Asana');
  check('a rent says a month', /\$2,300\/mo on .*\$2,400\/mo/.test((run({ 'Sale/Rent': 'For Rent', [C]: 2300 }, ask({ to: 2300, elliman: 2400 }), { price: 2400 }, { kind: 'rental' })[0] || {}).text), true);
  check('sale and rental disagree: nothing', run({ 'Sale/Rent': 'For Rent', [C]: 2100000 }, ask(), {}, { kind: 'sale' }).length, 0);
  const answered = { list: [], dismissed: { M3: { values: first[0].values, reason: 'x', at: '2026-10-09' } } };
  check('once answered, it no longer holds M22 back', codes(M.applyDismissed(run({ [C]: 2100000, [O]: 2400000 }, ask(), {}, { match: answered }), answered.dismissed)), ['M22 Asana']);
  check('a plain M3 answered before is not this one', codes(M.applyDismissed(first, { M3: { values: { asana: 2100000, de: 2250000 } } })), ['M3 DE']);
}

/* ---------- M4: beds / baths / sq ft ---------- */
const m4 = has(M.check(job({ de: { beds: 3, sqft: 1250 } }), ctx()), 'M4');
check('M4: beds and sq ft differ', m4.map(m => [m.text, m.values]),
  [['Asana says 2 beds, 1,200 sq ft; DE says 3 beds, 1,250 sq ft. Change Asana to match. If DE is the wrong one, change it there first.', { beds: { asana: 2, de: 3 }, sqft: { asana: 1200, de: 1250 } }]]);
check('M4: missing on one side → nothing', has(M.check(job({ de: { beds: null, sqft: null } }), ctx()), 'M4').length, 0);
check('M4: the fix is in Asana, and nothing is written or copied', m4.map(m => [m.fixAt, Object.keys(m).sort().join()]), [['Asana', 'code,fixAt,key,since,text,values,who']]);
const WORDS = require('../assets/js/words.js');
check('M3, M4 and M22 name no DE once through words.js', [].concat(
  has(M.check(job({ asana: { fields: Object.assign({}, job().asana.fields, { '💵 Current Price': 2100000, '💵 Original Price': 4295000 }) }, de: { beds: 3, priceChangePercent: 0 } }), ctx()), 'M3'),
  has(M.check(job({ de: { beds: 3 } }), ctx()), 'M4'),
  has(M.check(job({ asana: { fields: Object.assign({}, job().asana.fields, { '💵 Original Price': 2000000 }) }, de: { priceChangePercent: 0 } }), ctx()), 'M22'))
  .map(m => [m.code, m.fixAt, /\bDE\b/.test(WORDS.plain(m.text)), /copy|type/i.test(m.text)]), [['M3', 'Asana', false, false], ['M4', 'Asana', false, false], ['M22', 'Asana', false, false]]);


/* ---------- M5: listed / closing dates, > 3 days, planned skipped ---------- */
const sold = (asanaOn, planned, deOn) => job({ stage: 'Sold', de_stage: 'Sold',
  asana: { status: 'Complete', section: 'Complete', stageFromStatus: 'Sold', stageFromSection: 'Sold' },
  milestones: { listedOn: { on: '2026-09-01', planned: false }, closedOn: { on: asanaOn, planned } }, core: { closeDate: deOn } });
check('M5: closing 3 days apart → nothing', has(M.check(sold('2026-10-10', false, '2026-10-13'), ctx()), 'M5').length, 0);
let m5 = has(M.check(sold('2026-10-10', false, '2026-10-14'), ctx()), 'M5');
// a Sold deal is archived work: its closing dates are no longer checked (Matt, 2026-12-15)
check('M5: closing 4 days apart on a Sold deal → nothing (archived)', m5.length, 0);
check('M5: a planned date is skipped', has(M.check(sold('2026-11-30', true, '2026-10-14'), ctx()), 'M5').length, 0);

/* ---------- M6: no folder while Prep or later / Drive Link elsewhere ---------- */
check('M6: no folder linked while Live', has(M.check(job({ drive_folder: null, folder_state: 'unlinked' }), ctx()), 'M6').map(m => [m.text, m.fixAt]),
  [['No Drive folder is linked, and the listing is Live. On its page, Matt can link its folder, or an ops manager can make one.', 'Drive']]);
// D88: prep often happens while a listing is off market, so the folder checks still apply
check('M6: Off market without a folder: flagged, in plain words', has(M.check(job({ stage: 'Off market', drive_folder: null, folder_state: 'unlinked', de_stage: null, de_listing_id: null, de: null,
  asana: { status: 'Listing Removed', section: 'Listing Removed', stageFromStatus: 'Off market', stageFromSection: 'Off market' } }), ctx()), 'M6').map(m => [m.text, m.fixAt]),
  [['No Drive folder is linked, and the listing is off market. On its page, Matt can link its folder, or an ops manager can make one.', 'Drive']]);
check('M6: Asana Drive Link points to another folder', has(M.check(job(), ctx({ drive: { folderId: 'zzz999' } })), 'M6').map(m => [m.text, m.fixAt]),
  [['Asana\'s Drive Link points to a different folder than the one linked here. If this folder is right, put its link in Asana; if the other is, Matt links it here.', 'Asana']]);
check('M6: same folder → nothing', has(M.check(job(), ctx({ drive: { folderId: 'abc123' } })), 'M6').length, 0);

/* ---------- M7: links empty in Asana while the workspace knows them ---------- */
const noLinks = Object.assign({}, job().asana.fields, { '🛜 Elliman Link': null });
delete noLinks['🛜 Google Drive Link'];
const m7 = has(M.check(job({ asana: { fields: noLinks } }), ctx({ drive: { folderId: 'abc123', folderUrl: 'https://drive.google.com/drive/folders/abc123' } })), 'M7');
check('M7: both links to paste', m7.map(m => [m.key, m.values.paste]),
  [['M7:drive', 'https://drive.google.com/drive/folders/abc123'], ['M7:elliman', 'https://www.elliman.com/listing/x/900001']]);
check('M7: text', m7[1] && m7[1].text, 'Asana\'s Elliman Link is empty. Copy the listing\'s link into it.');
check('M7: nothing known → nothing', has(M.check(job({ asana: { fields: noLinks }, de: { listingUrl: null } }), ctx()), 'M7').length, 0);

/* ---------- M8: marketing steps vs the folder scan ---------- */
let m8 = has(M.check(job({ scan: { found: { floorplan: '2026-08-19' } } }), ctx()), 'M8');
check('M8: Show Sheet ticked, no showsheet in the folder', m8.map(m => [m.key, m.text, m.fixAt]),
  [['M8:showsheet', '\'Create Show Sheet\' is ticked off in Asana, but there is no show sheet in the folder. Add it, or untick the step.', 'Drive']]);
check('M8: never the Just Listed email', M.check(job({ scan: { found: { floorplan: '2026-08-19', showsheet: '2026-08-24' } } }), ctx())
  .filter(m => /email/i.test(m.text)).length, 0);
const openSheet = JSON.parse(JSON.stringify(job().asana.checklist));
openSheet[0].steps[1].done = false; openSheet[0].steps[1].doneOn = null;
m8 = has(M.check(job({ asana: { checklist: openSheet }, scan: { found: { floorplan: '2026-08-19', showsheet: '2026-10-12' } } }), ctx()), 'M8');
check('M8: showsheet in the folder 8 days, step open', m8.map(m => m.text), ['The show sheet has been in the folder since Oct 12. Tick off \'Create Show Sheet\' in Asana.']);
check('M8: 7 days → grace', has(M.check(job({ asana: { checklist: openSheet }, scan: { found: { floorplan: '2026-08-19', showsheet: '2026-10-13' } } }), ctx()), 'M8').length, 0);
check('M8: no scan → nothing', has(M.check(job({ scan: null }), ctx()), 'M8').length, 0);
const KIT = require('../assets/js/kit-track.js');
{
  // the night's scan marks a reference in Floorplan/Design/; it is not the plan the step asks for
  const plan = (done, files) => has(M.check(job({ asana: { checklist: [{ block: 'prep', steps: [{ name: 'Revise/Brand Floorplan', done, doneOn: done ? '2026-08-20' : null, who: null }] }] }, scan: { found: {}, pieces: { floorplan: files } } }), ctx()), 'M8').length;
  const ref = { name: 'ref.pdf', modified: '2026-08-01T10:00:00Z', design: true }, real = { name: 'plan v1.png', modified: '2026-08-01T10:00:00Z' };
  check('M8: ticked with only a reference: no floorplan; open with only a reference: nothing to say', [plan(true, [ref]), plan(false, [ref])], [1, 0]);
  check('M8: ticked with the plan: fine; open with the plan: still open in Asana', [plan(true, [ref, real]), plan(false, [ref, real])], [0, 1]);
}
check('M8: step patterns come from GVC_KIT.STEPS', KIT.STEPS.pieces.map(p => p[0]), ['showsheet', 'floorplan', 'photos', 'postcard']);
const withPostcard = { block: 'prep', steps: [{ name: 'Just Listed Postcard', done: true, doneOn: '2026-09-03', who: null }] };
const baseSteps = job().asana.checklist;
const nightly = pieces => job({ asana: { checklist: baseSteps.concat([withPostcard]) }, scan: { found: { floorplan: '2026-08-19', showsheet: '2026-08-24' }, pieces } });
check('M8: postcard ticked, nightly scan has no postcard file → fires',
  has(M.check(nightly({ floorplan: [{ name: 'fp.pdf', modified: '2026-08-19', archived: false }], showsheet: [{ name: 'ss.pdf', modified: '2026-08-24', archived: false }] }), ctx()), 'M8').map(m => [m.key, m.fixAt]),
  [['M8:postcard', 'Drive']]);
check('M8: postcard ticked and a postcard file → nothing',
  has(M.check(nightly({ postcard: [{ name: 'pc.pdf', modified: '2026-09-03', archived: false }] }), ctx()), 'M8').length, 0);
check('M8: postcard file 8 days old, step open, nightly scan → fires',
  has(M.check(job({ asana: { checklist: [{ block: 'prep', steps: [{ name: 'Just Listed Postcard', done: false }] }] },
    scan: { found: {}, pieces: { postcard: [{ name: 'pc.pdf', modified: '2026-10-12', archived: false }] } } }), ctx()), 'M8').map(m => [m.key, m.fixAt]),
  [['M8:postcard', 'Asana']]);
check('M8: old scan (list of pieces) never checks the postcard', has(M.check(job({ asana: { checklist: baseSteps.concat([withPostcard]) }, scan: { found: { floorplan: '2026-08-19', showsheet: '2026-08-24' }, pieces: ['floorplan', 'showsheet'] } }), ctx()), 'M8').length, 0);

/* ---------- the Errors clean-up (2026-12-28) ---------- */
{
  const N = '2026-10-20T16:00:00Z', at = d => '2026-10-' + d + 'T16:00:00Z', seen = (d, feed) => new Map([['900001', d], ['900009', feed || N]]);
  const off = o => job(Object.assign({ stage: 'Off market', asana: { statusSince: '2026-09-01', status: 'TOTM', section: 'TOTM', stageFromStatus: 'Off market', stageFromSection: 'Off market' } }, o || {}));
  const m1 = (deSeen, o) => has(M.check(off(o), ctx({ now: N, deSeen })), 'M1').length;
  check('M1: Off market and Elliman stopped showing it: nothing says "still Live"', [m1(seen(at('05'))), m1(seen(N))], [0, 1]);
  check('M1: the whole feed is old: nobody can say it is gone, so the line stays', m1(seen(at('05'), at('17'))), 1);
  check('M1: last seen could not be read: a stored line stays, none is made', [m1(null), m1(null, { match: { list: [{ code: 'M1', key: 'M1', fixAt: 'DE', values: {} }], dismissed: {} } })], [0, 1]);

  const ended = { milestones: { listedOn: { on: '2026-09-01', planned: false }, exclusiveExpiresOn: { on: '2026-10-14', planned: false } } };
  const both = M.check(job(ended), ctx({ now: N, deSeen: seen(at('15')) }));
  check('M9 and M44: an ended exclusive that left Elliman is one line, which says both', [has(both, 'M44').length, has(both, 'M9').map(m => [m.text, m.values])],
    [0, [['Asana\'s exclusive expired on Oct 14 while the listing is Live, and it was last seen on Elliman Oct 15. Extend it in Asana or confirm it ended.', { exclusiveExpiresOn: '2026-10-14', lastSeen: '2026-10-15' }]]]);
  { const kept = has(both, 'M9').map(m => Object.assign({}, m)), again = has(M.check(job(Object.assign({ match: { list: kept, dismissed: {} } }, ended)), ctx({ now: N, deSeen: null })), 'M9');
    check('M9 and M44: Elliman could not be read this time: the line stays as it was, so a dismissal of it holds', again.map(m => [m.text, m.values]), kept.map(m => [m.text, m.values])); }
  { const gone = has(M.check(job({}), ctx({ now: N, deSeen: seen(at('15')) })), 'M44'), held = { M44: { values: { lastSeen: '2026-10-15' }, reason: 'x', at: '2026-10-20' }, M9: { values: { exclusiveExpiresOn: '2026-10-14', lastSeen: '2026-10-15' }, reason: 'x', at: '2026-10-20' } };
    check('M9 and M44: dismissed while they read "Not on Elliman since": still dismissed in the new words', [gone.length, has(M.applyDismissed(gone, held), 'M44').length, has(M.applyDismissed(both, held), 'M9').length], [1, 0, 0]); }
  check('M44: the exclusive still running: its own line', has(M.check(job({ milestones: { exclusiveExpiresOn: { on: '2026-12-14', planned: true } } }), ctx({ now: N, deSeen: seen(at('15')) })), 'M44').length, 1);

  const sheet = JSON.parse(JSON.stringify(job().asana.checklist));
  sheet[0].steps[1].done = false; sheet[0].steps[1].doneOn = null;
  const tick = stage => has(M.check(job({ stage, asana: { checklist: sheet }, scan: { found: { floorplan: '2026-08-19', showsheet: '2026-09-01' } } }), ctx({ now: N })), 'M8').map(m => m.key);
  check('M8: "tick it off" only before there is a deal', ['Prep', 'Live', 'Accepted offer', 'In contract'].map(tick), [['M8:showsheet'], ['M8:showsheet'], [], []]);

  const DEV = 'GVC - New Jersey/New Development/12 Example Ln';
  const house = (folder, over) => { const l = M.check(job(Object.assign({ dev_project_id: 'dv1', asana_gid: '9000000000001', drive_folder: null, folder_state: 'unlinked', scan: { candidate: folder } }, over || {})), ctx({ now: N, devs: [{ id: 'dv1', drive_folder: DEV }] })); return [has(l, 'M18').length, has(l, 'M6').length]; };
  check('M18: the development\'s own folder is never offered as a house\'s', [house(DEV), house(DEV + '/House 1')], [[0, 1], [1, 0]]);

  const m6 = (o) => has(M.check(job(Object.assign({ asana_gid: '9000000000001' }, o)), ctx({ now: N })), 'M6').map(m => !!m.toMatt);
  check('M6: a folder only Matt can link is Matt\'s own line; one an ops manager can make is not', [m6({ folder_state: 'broken' }), m6({ dev_project_id: 'dv1', drive_folder: null, folder_state: 'unlinked' }), m6({ drive_folder: null, folder_state: 'unlinked' })], [[true], [true], [false]]);

  const gone = st => M.checkDeListing({ de_listing_id: '1', gvc_listed: true, raw: { status: st } });
  check('M2: a home already Rented or Sold at Elliman is not asked for in Asana', ['Rented', 'Sold', 'Active'].map(s => !!gone(s)), [false, false, true]);

  const done = status => has(M.check(job({ stage: 'Sold', de_stage: null, asana: { status } }), ctx({ now: N })), 'M28').length;
  check('M28: Complete in Asana though not ticked: nothing; Post-Closing keeps its line', [done('Complete'), done('Post-Closing')], [0, 1]);
}

/* ---------- M9: exclusive expired while Live ---------- */
check('M9: expired', has(M.check(job({ milestones: { listedOn: { on: '2026-09-01', planned: false }, exclusiveExpiresOn: { on: '2026-10-01', planned: false } } }), ctx()), 'M9')
  .map(m => m.text), ['Asana\'s exclusive expired on Oct 1 while the listing is Live. Extend it in Asana or confirm it ended.']);
check('M9: not yet expired', has(M.check(job({ milestones: { exclusiveExpiresOn: { on: '2026-12-01', planned: true } } }), ctx()), 'M9').length, 0);

/* ---------- M10: no status / address / Listing Date once Live ---------- */
const bare = Object.assign({}, job().asana.fields, { 'Listing Status': null, '🗓️ Listing Date': null });
check('M10: no status and no Listing Date', has(M.check(job({ asana: { status: null, stageFromStatus: null, fields: bare } }), ctx()), 'M10').map(m => [m.text, m.values]),
  [['Its Asana task has no Listing Status and no Listing Date. Fill them in there.', { missing: ['Listing Status', 'Listing Date'] }]]);
check('M10: no street number', has(M.check(job({ asana: { name: 'Millerton House' } }), ctx()), 'M10').map(m => m.text), ['Its Asana task has no address. Fill it in there.']);
{
  const noStatus = Object.assign({}, job().asana.fields, { 'Listing Status': null });
  const says = (section, fields) => has(M.check(job({ stage: 'Prep', dev_project_id: 'd1', asana_gid: '9000000000001', asana: { section, status: null, stageFromStatus: null, fields: fields || noStatus } }), ctx()), 'M10').map(m => [m.text, m.values]);
  check('M10: a home in TJ New Dev is told which status to pick; any other section is not', [says('🏗️TJ New Dev'), says('🟡  In Prep to List')],
    [[['Its Asana task has no Listing Status. Its section is TJ New Dev, so pick TJ New Dev as the status.', { missing: ['Listing Status'] }]], [['Its Asana task has no Listing Status. Fill it in there.', { missing: ['Listing Status'] }]]]);
}

/* ---------- M7: the Elliman link is another listing's (401 Brown St's new house, 2026-12-24) ---------- */
{
  const old = { id: 'p-old', de_listing_id: '900777', stage: 'Sold' };
  const run = (link, homes, o) => { const x = job(Object.assign({ de_listing_id: null, de: null, de_stage: null, stage: 'Prep' }, o || {})); x.asana.fields = Object.assign({}, x.asana.fields, { '🛜 Elliman Link': link });
    return has(M.check(x, ctx({ homes })), 'M7').map(m => [m.key, m.text, m.fixAt]); };
  const L = 'https://www.elliman.com/listing/100-example-st/900777';
  const line = w => [['M7:elliman-other', 'Asana\'s Elliman Link opens ' + w + '. Clear it until this one is on DE.', 'Asana']];
  check('M7: the old house\'s link on the new one, with or without an ending', [run(L, [old]), run(L + '/?x=1', [old])], [line('an earlier sale of this address'), line('an earlier sale of this address')]);
  check('M7: an earlier rental, or a listing still open', ['Rented', 'Live'].map(stage => run(L, [Object.assign({}, old, { stage })])), [line('an earlier rental of this address'), line('another listing at this address')]);
  check('M7: the workspace\'s own copy of the old link is never one to paste, before or after it is cleared', [run(L, [old], { core: { listingUrl: L } }), run(null, [old], { core: { listingUrl: L } })], [line('an earlier sale of this address'), []]);
  check('M7: its own link, an unknown one, no link, or nobody else here: nothing', [run(L, [old], { de_listing_id: '900777' }), run('https://www.elliman.com/listing/x/900888', [old]), run(null, [old]), run(L, []), run(L, undefined)], [[], [], [], [], []]);
  check('M7: with a page of its own, the line has the link to paste', run(L, [old], { de_listing_id: '900001', de: { listingUrl: 'https://www.elliman.com/listing/x/900001' } }).map(m => m[1]), ['Asana\'s Elliman Link opens an earlier sale of this address. Copy this listing\'s own link into it instead.']);
  {
    const own = { listingUrl: 'https://www.elliman.com/listing/x/900001' }, x = job({ de_listing_id: '900001', de: own, stage: 'Prep' }); x.asana.fields = Object.assign({}, x.asana.fields, { '🛜 Elliman Link': L });
    const said = dismissed => { const m = has(M.check(Object.assign({}, x, { match: { list: [], dismissed } }), ctx({ homes: [old] })), 'M7'); return [m.map(k => k.values.paste || null), M.applyDismissed(m, dismissed).length]; };
    check('M7: it hands over the link to copy, and one dismissed before it did stays dismissed', [said({}), said({ 'M7:elliman-other': { values: { field: 'Elliman Link', link: '900777', other: 'p-old' }, reason: 'known' } })], [[[own.listingUrl], 1], [[null], 0]]);
  }
}

/* ---------- M11: Point Person vs confirmed agents ---------- */
check('M11: differs', has(M.check(job({ core: { agentIds: ['agent-two'] } }), ctx()), 'M11').map(m => [m.text, m.fixAt]),
  [['Asana\'s Point Person is AE (Ann Example); the confirmed agents are Ben Sample. Correct whichever is wrong: the Point Person in Asana, or the agents on its page.', 'Matt']]);
check('M11: Point Person a subset of the confirmed agents → nothing (69 W9)',
  has(M.check(job({ core: { agentIds: ['agent-one', 'agent-two'] } }), ctx()), 'M11').length, 0);
check('M11: Point Person names one confirmed and one other → fires',
  has(M.check(job({ core: { agentIds: ['agent-one'] }, asana: { pointPerson: 'AE/BS', fields: Object.assign({}, job().asana.fields, { '🧑‍💼 Point Person': 'AE/BS' }) } }), ctx()), 'M11').length, 1);
check('M11: no confirmed agents yet → nothing', has(M.check(job({ core: { agentIds: null } }), ctx()), 'M11').length, 0);
check('M11: ambiguous initials → nothing', has(M.check(job({ asana: { pointPerson: 'QQ' } }), ctx()), 'M11').length, 0);
const conf1 = from => ({ agentsConfirmed: { from, on: '2026-10-01', by: 'matt' } });
check('M11: confirmed from the current suggestion, other agents confirmed → nothing',
  has(M.check(job({ core: Object.assign({ agentIds: ['agent-two'] }, conf1(['agent-one'])) }), ctx()), 'M11').length, 0);
const m11c = has(M.check(job({ core: Object.assign({ agentIds: ['agent-two'] }, conf1(['agent-two'])) }), ctx()), 'M11');
check('M11: the suggestion changed since the confirmation → fires at Asana', m11c.map(m => [m.fixAt, m.values.asana, m.values.confirmedFrom]), [['Asana', ['agent-one'], ['agent-two']]]);
check('M11: text names Point Person and confirmed agents', m11c[0] && m11c[0].text,
  "Asana's Point Person is now AE (Ann Example); the confirmed agents are Ben Sample. Check the listing's agents.");
check('M11: confirmed, same set in another order → nothing',
  has(M.check(job({ asana: { pointPerson: 'AE/BS', fields: Object.assign({}, job().asana.fields, { '🧑‍💼 Point Person': 'AE/BS' }) }, core: Object.assign({ agentIds: ['agent-one'] }, conf1(['agent-two', 'agent-one'])) }), ctx()), 'M11').length, 0);

check('M11: New Jersey and Florida have no Point Person field, so nothing is said of it, whoever the task is assigned to',
  ['NJ', 'FL', 'NYC'].map(market => [{ agentIds: ['agent-two'] }, Object.assign({ agentIds: ['agent-two'] }, conf1(['agent-two']))].map(core =>
    has(M.check(job({ market, core, asana: { pointPerson: null, assignee: 'Ann Example', fields: Object.assign({}, job().asana.fields, { '🧑‍💼 Point Person': null }) } }), ctx()), 'M11').length)), [[0, 0], [0, 0], [1, 1]]);

/* stage 5, Task 5: no false M11 after our own write; M11 stays a set compare */
const pp = text => ({ pointPerson: text, fields: Object.assign({}, job().asana.fields, { '🧑‍💼 Point Person': text }) });
const m11 = (text, core) => has(M.check(job({ asana: pp(text), core }), ctx()), 'M11');
check('M11: Point Person BS/AE against confirmed [one, two] (a lead-only difference) stays silent',
  m11('BS/AE', Object.assign({ agentIds: ['agent-one', 'agent-two'] }, conf1(['agent-one', 'agent-two']))).length, 0);
check('M11: the same, before any confirmation (agentIds only) stays silent', m11('BS/AE', { agentIds: ['agent-one', 'agent-two'] }).length, 0);
check('M11: the same, confirmed in the other order, stays silent', m11('AE/BS', Object.assign({ agentIds: ['agent-two', 'agent-one'] }, conf1(['agent-two', 'agent-one']))).length, 0);
// save agents -> from is the saved list -> the helper writes and Asana is read back -> no M11
const saved = ['agent-two', 'agent-one'];
check('M11: after our own write and the read-back (Point Person is the saved list), from equals the saved list: no line',
  m11('BS/AE', Object.assign({ agentIds: saved }, conf1(saved.slice()))).length, 0);
check('M11: a lead change saved over Asana AE/BS: no line before the write lands, none after the read-back',
  [m11('AE/BS', Object.assign({ agentIds: saved }, conf1(saved.slice()))).length, m11('BS/AE', Object.assign({ agentIds: saved }, conf1(saved.slice()))).length], [0, 0]);
check('M11: a later change made in Asana (a different set) after our write still raises it at Asana',
  m11('AE', Object.assign({ agentIds: saved }, conf1(saved.slice()))).map(m => [m.fixAt, m.values.asana, m.values.confirmedFrom]), [['Asana', ['agent-one'], ['agent-one', 'agent-two']]]);
check('M11: a kept unknown initial in Asana (ask not empty) stays silent', m11('AE/BS/QQ', Object.assign({ agentIds: saved }, conf1(['agent-one']))).length, 0);
check('M11: a departed initial (others) in Asana stays silent', m11('AE/PX', Object.assign({ agentIds: saved }, conf1(['agent-two']))).length, 0);

/* ---------- M12: development milestone open > 14 days past due ---------- */
const dev = { id: 'dev1', label: 'Example Dev', asana_project_gid: '1210000000000001', next_milestone: { early: [] } };
const devTask = due => ({ gid: 't1', name: 'Foundation Complete', completed: false, dueOn: due, assignee: 'Ben Sample' });
check('M12: 14 days overdue → not yet', has(M.check(dev, ctx({ asana: { tasks: [devTask('2026-10-06')] } })), 'M12').length, 0);
check('M12: a step that may not apply is never late', has(M.check(dev, ctx({ asana: { tasks: [Object.assign(devTask('2026-09-01'), { name: 'Drone video (if applicable)' })] } })), 'M12').length, 0);
const m12 = has(M.check(dev, ctx({ asana: { tasks: [devTask('2026-10-05')] } })), 'M12');
check('M12: 15 days overdue → fires', m12.map(m => [m.key, m.text, m.fixAt, m.who]),
  [['M12:t1', '\'Foundation Complete\' was due Oct 5 and isn\'t ticked off. Mark it done in Asana, or give it a new date.', 'Asana', ['Ben Sample']]]);

/* ---------- M13: premature ticks ---------- */
const m13 = has(M.check(dev, ctx({ asana: { tasks: [
  { gid: 't2', name: 'Construction Permit Received', completed: true, completedAt: '2026-09-01T15:00:00Z', dueOn: '2026-09-01' },
  { gid: 't3', name: 'Submit permit forms', completed: false, parentGid: 't2', dueOn: '2026-08-20' }] } })), 'M13');
check('M13: parent done with an open subtask', m13.map(m => [m.key, m.text]),
  [['M13:t2', '\'Construction Permit Received\' is marked done in Asana, but 1 of its subtasks is still open. Tick off what is done, or reopen it.']]);
check('M13: all subtasks done → nothing', has(M.check(dev, ctx({ asana: { tasks: [
  { gid: 't2', name: 'Construction Permit Received', completed: true, dueOn: '2026-09-01' },
  { gid: 't3', name: 'Submit permit forms', completed: true, parentGid: 't2' }] } })), 'M13').length, 0);
check('M13: ticked ahead of its date on a batch day', has(M.check(Object.assign({}, dev, { next_milestone: { early: [
  { gid: 't4', key: 'groundbreaking', name: 'Groundbreaking', dueOn: '2026-11-01', tickedOn: '2026-03-25' }] } }), ctx({ asana: { tasks: [] } })), 'M13').map(m => m.text),
  ['\'Groundbreaking\' was marked done on Mar 25, before it was due (Nov 1). If it isn\'t done, untick it in Asana. If it is, there is nothing to do.']);

/* ---------- M46: a section of a schedule the workspace doesn't know ---------- */
{
  const st = (gid, section, parentGid) => ({ gid, name: 'Step ' + gid, section, parentGid: parentGid || null, completed: false }), run = tasks => has(M.check(dev, ctx({ asana: { tasks } })), 'M46').map(m => [m.key, m.values, m.fixAt]);
  check('M46: the usual sections and the land\'s own raise nothing, however they are numbered or spaced', run([st('a', '1. Purchase / Acquisition'), st('b', '2. Planning / Zoning / Design'), st('c', '3. Construction'), st('d', '4) Post-Construction'), st('e', 'ADVISORY'), st('f', 'Asset  Generation'), st('g', 'Ongoing'), st('h', 'Planning & Zoning')]), []);
  check('M46: one line a section, counting its top steps', run([st('a', '1. Pre-Development'), st('b', '1. Pre-Development'), st('b1', null, 'b'), st('c', 'Construction Loan'), st('d', '3. Construction')]), [['M46:1. Pre-Development', { section: '1. Pre-Development', steps: 2 }, 'Asana'], ['M46:Construction Loan', { section: 'Construction Loan', steps: 1 }, 'Asana']]);
  check('M46: what it says', has(M.check(dev, ctx({ asana: { tasks: [st('a', 'Site Work'), st('b', null)] } })), 'M46').map(m => m.text), ['The section \'Site Work\' isn\'t one of a schedule\'s usual ones, so agents don\'t see its 1 step. If they should, give it a usual name in Asana (Planning / Zoning / Design, Construction, Post-Construction, Advisory, Asset Generation, Ongoing). If it is about buying the land, call it Purchase / Acquisition.',
    '1 step is in no section, so agents don\'t see it. If they should, move it to a usual one in Asana (Planning / Zoning / Design, Construction, Post-Construction, Advisory, Asset Generation, Ongoing). If it is about buying the land, call it Purchase / Acquisition.']);
}

/* ---------- M48: a listing's section renamed in Asana ---------- */
{
  const at = (section, stageFromSection, more) => has(M.check(job(Object.assign({ stage: 'Prep', market: 'NJ', dev_project_id: 'd1', asana_gid: '9000000000001', asana: { status: 'TJ New Dev', section, stageFromStatus: 'Prep', stageFromSection } }, more)), ctx()), 'M48').map(m => [m.key, m.values.section, m.fixAt]);
  check('M48: the usual names raise nothing, nor a listing with no section', [at('🏗️TJ New Dev', 'Prep'), at('🟡  In Prep to List', 'Prep'), at(null, null), at('🏗️TJ New Dev', undefined)], [[], [], [], []]);
  check('M48: a name nobody knows, and TJ New Dev written another way', [at('New Dev (TJ)', null), at('🏗️TJ  New Dev', 'Prep')], [[['M48', 'New Dev (TJ)', 'Asana']], [['M48', '🏗️TJ  New Dev', 'Asana']]]);
}

/* ---------- M14: section vs Listing Status ---------- */
const totm = { stage: 'Off market', de_stage: null, de_listing_id: null, de: null,
  asana: { status: 'TOTM', section: '🪦 Graveyard', stageFromStatus: 'Off market', stageFromSection: 'Off market' } };
// D158: Asana has no TOTM or Listing Removed section, so a paused or withdrawn listing sits in Graveyard and its status says which
const offIn = (status, section) => Object.assign({}, totm, { asana: { status, section, stageFromStatus: 'Off market', stageFromSection: 'Off market' } });
check('M14: Graveyard section, TOTM status → no line (there is no TOTM section)', has(M.check(job(totm), ctx()), 'M14').length, 0);
check('M14: Graveyard section, Listing Removed status → no line', [has(M.check(job(offIn('Listing Removed', '🪦 Graveyard')), ctx()), 'M14').length, M.sectionDisagrees('Listing Removed', 'Graveyard', 'Off market', 'Off market')], [0, false]);
check('M14: Graveyard status in the Graveyard section → agree, as before', M.sectionDisagrees('Graveyard', '🪦 Graveyard', 'Off market', 'Off market'), false);
// R3b, D164: the workspace moves a task into the Graveyard and Asana's own rule then sets the status to Graveyard (the same word for lost, withdrawn and paused)
check('M14: after a move made here: Graveyard status in the Graveyard section → no line (the stored reason does not change either word)', [has(M.check(job(offIn('Graveyard', '🪦 Graveyard')), ctx()), 'M14').length, M.sectionDisagrees('Graveyard', '🪦 Graveyard', 'Off market', 'Off market')], [0, false]);
check('M14: in the second or two before Asana\'s rule runs (the section is Graveyard, the status is still Active) the line shows, as expected: it is the alarm if the rule ever stops',
  has(M.check(job(Object.assign({}, totm, { stage: 'Live', asana: { status: 'Active', section: '🪦 Graveyard', stageFromStatus: 'Live', stageFromSection: 'Off market', offWhy: 'lost', offWhyAt: '2026-12-18T15:00:00.000Z' } })), ctx()), 'M14').map(m => m.values),
  [{ section: '🪦 Graveyard', status: 'Active' }]);
check('M14: TOTM and Listing Removed in the Graveyard are still no line (unchanged)', [M.sectionDisagrees('TOTM', '🪦 Graveyard', 'Off market', 'Off market'), M.sectionDisagrees('Listing Removed', '🪦 Graveyard', 'Off market', 'Off market')], [false, false]);
check('M14: an off-market pair in any other section still flags (Listing Removed status in a made-up TOTM section)', has(M.check(job(offIn('Listing Removed', 'TOTM')), ctx()), 'M14').map(m => [m.text, m.values]),
  [['Asana\'s section is TOTM but its Listing Status is Listing Removed. Correct whichever is wrong.', { section: 'TOTM', status: 'Listing Removed' }]]);
check('M14: a Graveyard status in another off-market section is still a disagreement by the rule', M.sectionDisagrees('Graveyard', 'TOTM', 'Off market', 'Off market'), true);
check('M14: TOTM status in a Listing Removed section still flags, and so does a different stage (TOTM status, Active section)',
  [M.sectionDisagrees('TOTM', 'Listing Removed', 'Off market', 'Off market'), M.sectionDisagrees('TOTM', 'Active', 'Off market', 'Live'), has(M.check(job(Object.assign({}, totm, { asana: { status: 'TOTM', section: 'Active', stageFromStatus: 'Off market', stageFromSection: 'Live' } })), ctx()), 'M14').length], [true, true, 1]);
check('M14: In Contract section, Fully Executed status → agree', has(M.check(job({ stage: 'In contract', de_stage: 'In contract',
  asana: { status: 'Fully Executed/Board Package', section: 'In Contract', stageFromStatus: 'In contract', stageFromSection: 'In contract' } }), ctx()), 'M14').length, 0);
check('M14: Leads section, Lead status → agree', M.sectionDisagrees('Lead', 'Leads', 'Pitch', 'Pitch'), false);

/* ---------- M15: Est. Listing Date passed, still Prep ---------- */
const prep = est => job({ stage: 'Prep', de_stage: null, de_listing_id: null, de: null,
  asana: { status: 'In Prep to List', section: 'In Prep to List', stageFromStatus: 'Prep', stageFromSection: 'Prep' },
  milestones: { estListingOn: { on: est, planned: est > '2026-10-20' } } });
check('M15: passed', has(M.check(prep('2026-10-15'), ctx()), 'M15').map(m => m.text), ['Asana\'s Est. Listing Date was Oct 15, and the listing is still in Prep. Put the new date in Asana.']);
check('M15: not yet', has(M.check(prep('2026-10-25'), ctx()), 'M15').length, 0);

/* ---------- M16: Point Person is a past member ---------- */
check('M16: past initials', has(M.check(job({ asana: { pointPerson: 'AE/PX' } }), ctx()), 'M16').map(m => [m.text, m.values]),
  [['Asana\'s Point Person PX is Pat Former, who has left the team. Pick someone else in Asana.', { initials: 'PX', name: 'Pat Former' }]]);
check('M16: a roster agent People marks as past', has(M.check(job(), ctx({ people: [{ name: 'Ann Example', past: true }] })), 'M16').length, 1);
{ const gone = { code: 'M16', key: 'M16:AE', text: 'Asana\'s Point Person AE is Ann Example, who has left the team. Pick someone else in Asana.', fixAt: 'Asana', who: [], values: { initials: 'AE', name: 'Ann Example' } }, held = o => job(Object.assign({ match: { list: [gone], dismissed: {} } }, o));
  check('M16: the People list not read: a line already there stays, none is made, and it goes once somebody else has the task', [has(M.check(held(), ctx({ people: null })), 'M16').length, has(M.check(job(), ctx({ people: null })), 'M16').length, has(M.check(held({ asana: { pointPerson: 'ZZ' } }), ctx({ people: null })), 'M16').filter(m => m.key === 'M16:AE').length, has(M.check(held(), ctx({ people: [] })), 'M16').length], [1, 0, 0, 0]); }
check('M16: current member → nothing', has(M.check(job(), ctx({ people: [{ name: 'Ann Example', past: false }] })), 'M16').length, 0);

/* ---------- M17: Matt's value vs DE / Asana (GVC_FACTS.warnOf) ---------- */
const m17 = has(M.check(job({ core: { price: 2100000, facts: { price: { value: 2100000, source: 'Matt', bySource: { Matt: 2100000, DE: 2250000 } } } } }), ctx()), 'M17');
check('M17: Matt price ≠ DE price', m17.map(m => [m.key, m.text, m.values, m.fixAt]),
  [['M17:price', 'You typed $2.1M for the price; DE says $2.25M. Correct whichever is wrong.', { field: 'price', matt: 2100000, source: 'DE', value: 2250000 }, 'Matt']]);
check('M17: Matt agrees with DE → nothing', has(M.check(job({ core: { facts: { price: { value: 2250000, source: 'Matt', bySource: { Matt: 2250000, DE: 2250000 } } } } }), ctx()), 'M17').length, 0);
const mf = (k, matt, by) => ({ core: { facts: { [k]: { value: matt, source: 'Matt', bySource: Object.assign({ Matt: matt }, by) } } } });
check('M17: a Matt-typed building fact has no Elliman or Asana side: no line', has(M.check(job(mf('boardApproval', 'Two weeks', {})), ctx()), 'M17').length, 0);
check('M17: a Matt unit override has none either: no line', has(M.check(job(mf('flipTax', '2%', {})), ctx()), 'M17').length, 0);
check('M17: a made-up Matt zip over a different Asana zip: one line', has(M.check(job(mf('zip', '10011', { Asana: '10021' })), ctx()), 'M17').map(m => [m.key, m.values.source, m.fixAt]), [['M17:zip', 'Asana', 'Matt']]);
check('M17: a Matt maintenance over a different Elliman page read: one line', has(M.check(job(mf('maintenance', 1800, { DE: 2000 })), ctx()), 'M17').map(m => [m.key, m.values.source, m.values.value]), [['M17:maintenance', 'DE', 2000]]);


/* ---------- dismiss ---------- */
const m3job = p => job({ asana: { fields: Object.assign({}, job().asana.fields, { '💵 Current Price': p }) } });
const list1 = M.check(m3job(2100000), ctx());
const dismissed = { M3: { values: { asana: 2100000, de: 2250000 }, reason: 'Agent confirmed', at: '2026-10-20' } };
check('dismiss: M3 at the same values is hidden', codes(M.applyDismissed(list1, dismissed)), []);
check('dismiss: values change → shown again', codes(M.applyDismissed(M.check(m3job(2000000), ctx()), dismissed)), ['M3']);
check('dismiss: nothing dismissed', codes(M.applyDismissed(list1, null)), ['M3']);

/* ---------- merge: since carried, found / cleared ---------- */
let mg = M.merge(null, list1, NOW);
check('merge: first found today', [mg.match.list[0].since, mg.found, mg.cleared], ['2026-10-20', ['M3'], []]);
mg = M.merge({ list: [Object.assign({}, list1[0], { since: '2026-10-01' })], dismissed }, list1, '2026-10-21T12:00:00Z');
check('merge: since kept, dismissed kept, nothing new', [mg.match.list[0].since, mg.match.dismissed.M3.reason, mg.found, mg.cleared, mg.changed],
  ['2026-10-01', 'Agent confirmed', [], [], false]);
mg = M.merge(mg.match, [], NOW);
check('merge: cleared', [mg.match.list.length, mg.cleared, mg.changed], [0, ['M3'], true]);

/* ---------- roster drift ---------- */
const people = [
  { name: 'Ann Example', section: 'Sales Agents', past: false, deProfileUrl: 'https://de/ann' },
  { name: 'Ben B. Sample', section: 'Leadership', title: 'Co-Founder', past: false, de_bio_url: 'https://de/ben' },
  { name: 'Cal Testing', section: 'Operations', past: false, deBioUrl: 'https://de/cal' },
  { name: 'Staff Designer', section: 'Marketing', title: 'Graphic Designer', past: false }
];
check('drift: all in step', M.rosterDrift(ROSTER, people), []);
const drift = M.rosterDrift(ROSTER.concat([{ id: 'agent-four', name: 'Dee Missing' }]), people.concat([{ name: 'Eve Newcomer', section: 'Partners', title: 'Licensed Salesperson', past: false }]));
check('drift: one line each way', drift, [
  { name: 'Eve Newcomer', text: 'Eve Newcomer is in Asana\'s People but not on the roster. Ask Matt to add them.' },
  { name: 'Dee Missing', text: 'Dee Missing is on the roster but not in Asana\'s People. Add them there.' }]);
check('drift: People missing a roster agent → one line', M.rosterDrift(ROSTER, people.slice(0, 2)).map(d => d.text), ['Cal Testing is on the roster but not in Asana\'s People. Add them there.']);
check('drift: past member still on the roster; no DE link', M.rosterDrift(ROSTER, [people[0], { name: 'Ben Sample', past: true, section: 'Past Team Members' },
  { name: 'Cal Testing', section: 'Operations', title: 'Licensed Real Estate Salesperson', past: false }]).map(d => d.text),
['Ben Sample has left the team but is still on the roster. Ask Matt to take them off.', 'Cal Testing has no DE profile link in Asana\'s People. Add it there.']);
check('drift: People never read → nothing', M.rosterDrift(ROSTER, []), []);
check('drift: someone kept off the roster on purpose is not "missing"', M.rosterDrift(ROSTER, people.concat([{ name: 'Eve Newcomer', section: 'Partners', title: 'Licensed Salesperson', past: false }]), ['Eve Newcomer']), []);
check('drift: staff (not an agent) need no DE profile link', M.rosterDrift(ROSTER, [people[0], people[1], { name: 'Cal Testing', section: 'Leadership', title: 'Director of Professional Development', past: false }]), []);

/* ---------- tune-up B1: no status date → grace from the day it was first found ---------- */
const aoBare = { stage: 'Accepted offer', milestones: {}, asana: { status: 'Accepted Offer/Attorney Review', section: 'Accepted Offer/Attorney Review',
  stageFromStatus: 'Accepted offer', stageFromSection: 'Accepted offer', statusSince: null,
  fields: Object.assign({}, job().asana.fields, { '🗓️ AO Date': '2026-10-01' }) } };   // its AO Date is there (M23 is not under test here)
let b1 = M.check(job(aoBare), ctx());
check('B1 M1: no status date, first seen → not yet', has(b1, 'M1').length, 0);
let b1m = M.merge(null, b1, NOW);
check('B1 M1: the first-found day is stored as waiting', [b1m.match.waiting, b1m.changed], [{ M1: '2026-10-20' }, true]);
check('B1 M1: stored again a day later → kept, nothing changed', (() => { const j = job(Object.assign({}, aoBare, { match: b1m.match }));
  const r = M.merge(j.match, M.check(j, ctx({ now: '2026-10-21T16:00:00Z' })), '2026-10-21T16:00:00Z'); return [r.match.waiting, r.changed, r.found]; })(), [{ M1: '2026-10-20' }, false, []]);
check('B1 M1: 14 days after first found → still waiting', has(M.check(job(Object.assign({}, aoBare, { match: { list: [], waiting: { M1: '2026-10-06' } } })), ctx()), 'M1').length, 0);
b1 = has(M.check(job(Object.assign({}, aoBare, { match: { list: [], waiting: { M1: '2026-10-05' } } })), ctx()), 'M1');
check('B1 M1: 15 days after first found → fires, since that day', b1.map(m => [m.text, m.since, m.fixAt]), [['Asana says Accepted offer; DE still says Live. Have it changed on DE, or correct the stage in Asana.', '2026-10-05', 'DE']]);
b1m = M.merge({ list: [], waiting: { M1: '2026-10-05' } }, M.check(job(Object.assign({}, aoBare, { match: { list: [], waiting: { M1: '2026-10-05' } } })), ctx()), NOW);
check('B1 M1: once it fires it leaves waiting and keeps its since', [b1m.match.waiting || {}, b1m.match.list.map(m => m.since), b1m.found], [{}, ['2026-10-05'], ['M1']]);
b1m = M.merge({ list: [], waiting: { M1: '2026-10-05' } }, M.check(job({ match: { list: [], waiting: { M1: '2026-10-05' } } }), ctx()), NOW);
check('B1 M1: stages agree again → waiting cleared', [b1m.match.waiting || {}, b1m.changed], [{}, true]);
const liveBare = { de_listing_id: null, de: null, de_stage: null, milestones: {}, asana: { statusSince: null } };
check('B1 M2: Live, no date, not on DE: no line', has(M.check(job(liveBare), ctx()), 'M2').length, 0);
check('B1 M2: no waiting key is stored for it', M.merge(null, M.check(job(liveBare), ctx()), NOW).match.waiting || {}, {});
b1 = M.check(job(Object.assign({}, liveBare, { match: { list: [], waiting: { 'M2:live': '2026-10-01' } } })), ctx());
check('B1 M2: an old M2:live waiting day fires nothing and is not carried on', [has(b1, 'M2').length, b1.waiting || {}], [0, {}]);
check('B1: a job with a status date stores no waiting', M.merge(null, M.check(job(), ctx()), NOW).match.waiting || {}, {});

/* ---------- tune-up B2: DE publishes no listing date: closing dates only ---------- */
check('B2 M5: listed dates are never compared', has(M.check(job({ de: { listedOn: '2026-09-20', listDate: '2026-09-20' } }), ctx()), 'M5').length, 0);
const soldDe = (asanaOn, deOn) => job({ stage: 'Sold', de_stage: 'Sold', asana: { status: 'Complete', section: 'Complete', stageFromStatus: 'Sold', stageFromSection: 'Sold' },
  milestones: { closedOn: { on: asanaOn, planned: false } }, de: { closeDate: deOn } });
check('B2 M5: Asana Closing vs DE closeDate on a Sold deal → nothing (archived)', has(M.check(soldDe('2026-10-10', '2026-10-15'), ctx()), 'M5').length, 0);
check('B2 M5: 3 days apart → nothing', has(M.check(soldDe('2026-10-10', '2026-10-13'), ctx()), 'M5').length, 0);

/* ---------- tune-up B3: M12 for a task ticked ahead of its date ---------- */
const earlyDev = Object.assign({}, dev, { next_milestone: { early: [{ gid: 't5', key: 'permits', name: 'Permits Filed', dueOn: '2026-10-01', tickedOn: '2026-09-02' }] } });
const b3 = has(M.check(earlyDev, ctx({ asana: { tasks: [{ gid: 't5', name: 'Permits Filed', completed: true, dueOn: '2026-10-01', assignee: 'Ben Sample' }] } })), 'M12');
check('B3 M12: ticked before its date says so', b3.map(m => m.text), ['\'Permits Filed\' was marked done in Asana before it was due (Oct 1). If it isn\'t done, untick it. If it is, there is nothing to do.']);
check('B3 M12: an open task keeps its wording', has(M.check(dev, ctx({ asana: { tasks: [devTask('2026-10-05')] } })), 'M12').map(m => m.text), ['\'Foundation Complete\' was due Oct 5 and isn\'t ticked off. Mark it done in Asana, or give it a new date.']);

/* ---------- tune-up B4: M16's key uses upper-cased initials ---------- */
check('B4 M16: initials typed lower-case → key upper-cased', has(M.check(job({ asana: { pointPerson: 'ae' } }), ctx({ people: [{ name: 'Ann Example', past: true }] })), 'M16').map(m => m.key), ['M16:AE']);

/* ---------- deepen (2026-10-21): M4's DE zero ---------- */
check('M4: DE 0 sq ft counts as blank (co-ops), never a value', has(M.check(job({ de: { sqft: 0 } }), ctx()), 'M4').length, 0);
check('M4: DE 0 baths counts as blank', has(M.check(job({ de: { baths: 0 } }), ctx()), 'M4').length, 0);
check('M4: DE 0 beds is a studio and is still compared', has(M.check(job({ de: { beds: 0 } }), ctx()), 'M4').map(m => m.values), [{ beds: { asana: 2, de: 0 } }]);

/* ---------- M18: a folder for the job is on Drive, not linked ---------- */
const CAND = 'GVC - New York/Building Information/100 Example St/4A';
const noFolder = { drive_folder: null, folder_state: 'unlinked' };
let m18 = M.check(job(Object.assign({}, noFolder, { scan: { candidate: CAND, candidateAt: '2026-10-20T06:00:00Z' } })), ctx());
check('M18: a folder found by the scan replaces M6, fix in the workspace', [has(m18, 'M6').length, has(m18, 'M18').map(m => [m.key, m.text, m.fixAt, m.values])],
  [0, [['M18', 'A folder for this listing is on Drive at ' + CAND + '. Matt links it on its page.', 'Matt', { candidate: CAND, stage: 'Live' }]]]);
const AIC = 'GVC - New Jersey/New Development/6A - Sampleton';
m18 = M.check(job(Object.assign({}, noFolder, { scan: { candidate: AIC, candidateBy: 'ai', candidateWhy: 'Sampleton is the seller and 6A the unit.' } })), ctx());
check('M18: an AI guess says so, with its reason, and asks for a check (D123)', [has(m18, 'M6').length, has(m18, 'M18').map(m => [m.text, m.fixAt, m.values])],
  [0, [['AI guess, not a match: this listing\'s folder may be ' + AIC + ' (Sampleton is the seller and 6A the unit). Check it before you link it.', 'Matt',
    { candidate: AIC, stage: 'Live', by: 'ai', why: 'Sampleton is the seller and 6A the unit' }]]]);
check('M18: an AI guess with no reason still says AI guess', has(M.check(job(Object.assign({}, noFolder, { scan: { candidate: AIC, candidateBy: 'ai' } })), ctx()), 'M18').map(m => m.text),
  ['AI guess, not a match: this listing\'s folder may be ' + AIC + '. Check it before you link it.']);
check('M6: a home in a development: nobody can make its folder from its page, so Matt links it', has(M.check(job(Object.assign({}, noFolder, { dev_project_id: 'd1', asana_gid: '9' })), ctx()), 'M6').map(m => / Matt links its folder on its page\.$/.test(m.text)), [true]);
check('M18: no candidate keeps M6', [has(M.check(job(noFolder), ctx()), 'M6').length, has(M.check(job(noFolder), ctx()), 'M18').length], [1, 0]);
check('M18: a linked folder: nothing', has(M.check(job({ scan: { candidate: CAND } }), ctx()), 'M18').length, 0);
check('M18: Off market: the folder found is offered too (D88)', has(M.check(job(Object.assign({}, noFolder, { stage: 'Off market', de_stage: null, de_listing_id: null, de: null, scan: { candidate: CAND },
  asana: { status: 'Listing Removed', section: 'Listing Removed', stageFromStatus: 'Off market', stageFromSection: 'Off market' } })), ctx()), 'M18').map(m => m.values), [{ candidate: CAND, stage: 'Off market' }]);

/* ---------- D88: an Off market job raises no noise the stage explains ---------- */
const offJob = extra => job(Object.assign({ stage: 'Off market', de_stage: null, de_listing_id: null, de: null,
  asana: { status: 'Graveyard', section: '🪦 Graveyard', stageFromStatus: 'Off market', stageFromSection: 'Off market', statusSince: '2026-10-12', completed: true,
    fields: { 'Listing Status': 'Graveyard', 'ℹ️ Property Type': ['Condo'], '🧑‍💼 Point Person': 'AE', '🛜 Google Drive Link': 'https://drive.google.com/drive/folders/abc123' },
    checklist: [{ block: 'prep', steps: [{ name: 'Create Show Sheet', done: false, doneOn: null, who: null }, { name: 'Order Photos', done: false, doneOn: null, who: null }] }] },
  milestones: { estListingOn: { on: '2026-09-01', planned: false }, offMarketOn: { on: '2026-10-12', planned: false } }, scan: null }, extra || {}));
const offList = M.check(offJob(), ctx());
check('D88 Off market: no Listing Date asked for (M10), no Est. Listing Date nag (M15), no open-checklist tick (M13), no DE lines',
  ['M10', 'M15', 'M13', 'M1', 'M2', 'M25', 'M9', 'M27', 'M21', 'M23'].filter(c => has(offList, c).length), []);
check('D88 Off market: a clean job (folder linked, Drive Link set) has nothing at all', offList.map(m => m.code), []);
check('D88 Off market: M8 still checks the kit (ticked, no file)', has(M.check(offJob({ scan: { found: {} },
  asana: { checklist: [{ block: 'prep', steps: [{ name: 'Create Show Sheet', done: true, doneOn: '2026-10-01', who: null }] }] } }), ctx()), 'M8').map(m => m.key), ['M8:showsheet']);
check('D88 Off market: M1 when DE still shows it Active past the grace', has(M.check(offJob({ de_stage: 'Live', de_listing_id: '900001', de: { status: 'Active' },
  asana: { statusSince: '2026-09-01' } }), ctx()), 'M1').map(m => [m.text, m.fixAt]), [['Asana says Off market since Sep 1; DE still says Live. Have it changed on DE, or correct the stage in Asana.', 'DE']]);
check('key: M6 says off market counts too', /off market/i.test(M.KEY.M6), true);

/* ---------- M19: probably the same listing (a GVC DE row at the building, no job) ---------- */
const deRow = o => Object.assign({ de_listing_id: '900050', feed: 'featured', kind: 'sale', gvc_listed: true, property_id: null, ignored: false,
  courtesy: 'Douglas Elliman: Ann Example', raw: { street: '100 EXAMPLE ST', unit: '3A', status: 'Active', listingUrl: 'https://www.elliman.com/listing/x/900050' } }, o || {});
const offDe = { de_listing_id: null, de: null, de_stage: null, kind: 'sale' };
let m19 = M.check(job(offDe), ctx({ deListings: [deRow()] }));
check('M19: same building, other unit, the job not on DE: one line naming both', has(m19, 'M19').map(m => [m.key, m.text, m.fixAt, m.values]),
  [['M19:900050', 'DE has 100 Example St 3A (sale, Active) that isn\'t linked here; this one is 4A. Probably the same listing: check the unit in Asana, or link the DE listing to this one.', 'Matt',
    { deListingId: '900050', deUnit: '3A', deKind: 'sale', unit: '4A', kind: 'sale' }]]);
check('M19 adds no M2 line', has(m19, 'M2').length, 0);
m19 = has(M.check(job(Object.assign({}, offDe, { core: { address: '52 E4', unit: '10FL' } })), ctx({ deListings: [deRow({ kind: 'rental', raw: { street: '52 E 4TH ST', unit: '10', status: 'ActiveUnderContract' } })] })), 'M19');
check('M19: same unit as a rental while the job is a sale: nothing (offered for both, one task, a sale; Ayuen 2026-12-14)', m19.length, 0);
m19 = has(M.check(job(Object.assign({}, offDe, { kind: 'rental', core: { address: '52 E4', unit: '10FL' } })), ctx({ deListings: [deRow({ kind: 'sale', raw: { street: '52 E 4TH ST', unit: '10', status: 'Active' } })] })), 'M19');
check('M19: a rental job and Elliman\'s sale of the unit: still the line', m19.map(m => m.text),
  ['DE has 52 E 4th St 10 (sale, Active) that isn\'t linked here; this one is 10FL, a rental. Probably the same listing: check the unit in Asana, or link the DE listing to this one.']);
check('M19: a job on DE and another GVC unit in the building: nothing (two real listings)', has(M.check(job({ kind: 'sale' }), ctx({ deListings: [deRow()] })), 'M19').length, 0);
check('M19: a sale job on DE and its unit on DE as a rental: nothing (555 W59 PHC, 2026-12-14)', has(M.check(job({ kind: 'sale' }), ctx({ deListings: [deRow({ kind: 'rental', raw: { street: '100 EXAMPLE ST', unit: '4A', status: 'Active' } })] })), 'M19').length, 0);
check('M19: a rental job on DE and its unit on DE as a sale: the line', has(M.check(job({ kind: 'rental' }), ctx({ deListings: [deRow({ kind: 'sale', raw: { street: '100 EXAMPLE ST', unit: '4A', status: 'Active' } })] })), 'M19').map(m => m.key), ['M19:900050']);
check('M19: another street: nothing', has(M.check(job(offDe), ctx({ deListings: [deRow({ raw: { street: '102 EXAMPLE ST', unit: '3A', status: 'Active' } })] })), 'M19').length, 0);
check('M19: a DE row already linked, set aside, or sold: nothing', [{ property_id: 'p9' }, { ignored: true }, { feed: 'transactions' }]
  .map(o => has(M.check(job(offDe), ctx({ deListings: [deRow(o)] })), 'M19').length), [0, 0, 0]);
check('M19: a row DE\'s page check did not call GVC: nothing for a job with a unit', has(M.check(job(offDe), ctx({ deListings: [deRow({ gvc_listed: false })] })), 'M19').length, 0);
const house = Object.assign({}, offDe, { core: { address: '1 Carriage Ln', unit: '' } });
check('M19: a job with no unit takes the DE row at its address even when the page check missed it', has(M.check(job(house),
  ctx({ deListings: [deRow({ gvc_listed: false, courtesy: null, raw: { street: '1 CARRIAGE LN', unit: '1118', status: 'Active' } })] })), 'M19').map(m => m.text),
  ['DE has 1 Carriage Ln 1118 (sale, Active) that isn\'t linked here; this one has no unit. Probably the same listing: check the unit in Asana, or link the DE listing to this one.']);
check('M19: DE\'s stray comma after the street is left out', has(M.check(job(house), ctx({ deListings: [deRow({ raw: { street: '1 CARRIAGE LN,', unit: '1118', status: 'Active' } })] })), 'M19')
  .map(m => m.text.slice(0, 26)), ['DE has 1 Carriage Ln 1118 ']);
check('M19: a Sold job: nothing', has(M.check(job(Object.assign({}, offDe, { stage: 'Sold', asana: { status: 'Complete', section: 'Complete', stageFromStatus: 'Sold', stageFromSection: 'Sold' } })),
  ctx({ deListings: [deRow()] })), 'M19').length, 0);
check('M19: no DE rows given (the page): nothing', has(M.check(job(offDe), ctx()), 'M19').length, 0);
const m19vals = has(M.check(job(offDe), ctx({ deListings: [deRow()] })), 'M19').concat([{}])[0].values;
const m19gone = M.check(job(Object.assign({}, offDe, { match: { list: [], dismissed: { 'M19:900050': { values: m19vals, reason: 'Two units' } } } })), ctx({ deListings: [deRow()] }));
check('M19 dismissed ("not the same"): no M2 line comes back', has(m19gone, 'M2').map(m => m.key), []);

/* ---------- M20: a workspace row with no stage at a job's address ---------- */
const lib = o => Object.assign({ id: 'lib1', slug: '100-example-st-4a-old', label: '100 Example St, Residence 4A', stage: null, core: { address: '100 Example St, Residence 4A' } }, o || {});
check('M20: same address and unit, no stage', has(M.check(job(), ctx({ library: [lib()] })), 'M20').map(m => [m.key, m.text, m.fixAt, m.values]),
  [['M20:lib1', 'Another entry in the workspace, 100 Example St, Residence 4A, is at this address with no stage and no Asana link. Archive it if it is the same home.', 'Matt',
    { other: 'lib1', label: '100 Example St, Residence 4A' }]]);
check('M20: "6th Floor" and "Residence 6" are one unit', has(M.check(job({ core: { address: '347 West Broadway', unit: 'Residence 6' } }),
  ctx({ library: [lib({ label: '347 West Broadway, 6th Floor', core: { address: '347 West Broadway', unit: '6th Floor' } })] })), 'M20').length, 1);
check('M20: a job with no unit and a row with one (one house)', has(M.check(job({ core: { address: '1006 Pheasant Ln, Wall', unit: '' } }),
  ctx({ library: [lib({ label: '1006 Pheasant Lane #204', core: { address: '1006 Pheasant Lane', unit: '204' } })] })), 'M20').length, 1);
check('M20: a unit written into the address with # ("1006 Pheasant Lane #204")', has(M.check(job({ core: { address: '1006 Pheasant Ln, Wall', unit: '' } }),
  ctx({ library: [lib({ label: '1006 Pheasant Lane #204', core: { address: '1006 Pheasant Lane #204' } })] })), 'M20').length, 1);
check('M20: another unit: nothing', has(M.check(job(), ctx({ library: [lib({ core: { address: '100 Example St', unit: '5B' } })] })), 'M20').length, 0);
check('M20: a row with a stage, an Asana link, or the job itself: nothing', [lib({ stage: 'Live' }), lib({ asana_gid: '123' }), lib({ id: 'p1' })]
  .map(r => has(M.check(job(), ctx({ library: [r] })), 'M20').length), [0, 0, 0]);

/* ---------- M21: deal stuck in contract / at accepted offer (stage 6: Closing Date is the day it closed) ---------- */
const ic = o => job(Object.assign({ stage: 'In contract', de_stage: 'In contract', asana: { status: 'In Contract', section: 'In Contract', stageFromStatus: 'In contract',
  stageFromSection: 'In contract', statusSince: '2026-05-01', fields: Object.assign({}, job().asana.fields, { '🗓️ CS Date': '2026-05-01' }) } }, o || {}));
const icMs = (closed, cc) => ({ listedOn: { on: '2026-03-01', planned: false }, contractOn: { on: '2026-05-01', planned: false }, closedOn: closed, ccOn: cc });
check('M21: Closing Date 8 days ago, still in contract: it closed, move the status', has(M.check(ic({ milestones: icMs({ on: '2026-10-12', planned: false }) }), ctx()), 'M21').map(m => [m.key, m.text, m.fixAt, m.values]),
  [['M21', 'Asana says it closed on Oct 12, but its status is still In contract. Move the status in Asana.', 'Asana', { stage: 'In contract', closedOn: '2026-10-12', since: null }]]);
check('M21: closing 7 days ago: grace', has(M.check(ic({ milestones: icMs({ on: '2026-10-13', planned: false }) }), ctx()), 'M21').length, 0);
check('M21: a Closing Date ahead is M33\'s, not M21\'s', [has(M.check(ic({ milestones: icMs({ on: '2026-11-20', planned: true }) }), ctx()), 'M21').length,
  has(M.check(ic({ milestones: icMs({ on: '2026-11-20', planned: true }) }), ctx()), 'M33').length], [0, 1]);
check('M21: in contract 172 days, no Closing Date and no CC Date', has(M.check(ic({ milestones: icMs(undefined) }), ctx()), 'M21').map(m => [m.text, m.values]),
  [['In contract since May 1 with no contract closing date (CC Date) in Asana, more than 120 days. Check where the deal stands, then put its date or its new status in Asana.', { stage: 'In contract', closedOn: null, since: '2026-05-01' }]]);
check('M21: 172 days but a CC Date ahead: not stuck', has(M.check(ic({ milestones: icMs(undefined, { on: '2026-11-20', planned: true }) }), ctx()), 'M21').length, 0);
check('M21: a CC Date 10 days gone is M34\'s, not M21\'s', [has(M.check(ic({ milestones: icMs(undefined, { on: '2026-10-10', planned: false }) }), ctx()), 'M21').length,
  has(M.check(ic({ milestones: icMs(undefined, { on: '2026-10-10', planned: false }) }), ctx()), 'M34').length], [0, 1]);
check('M21: a rental in contract 172 days with a CC Date keeps today\'s rule and text, and gets no M34', [has(M.check(ic({ kind: 'rental', milestones: icMs(undefined, { on: '2026-10-10', planned: false }) }), ctx()), 'M21').map(m => m.text),
  has(M.check(ic({ kind: 'rental', milestones: icMs(undefined, { on: '2026-10-10', planned: false }) }), ctx()), 'M34').length],
  [['In contract since May 1 with no closing date in Asana, more than 120 days. Check where the deal stands, then put its date or its new status in Asana.'], 0]);
check('M21: in contract 111 days, no closing date: nothing', has(M.check(ic({ milestones: { contractOn: { on: '2026-07-01', planned: false } } }), ctx()), 'M21').length, 0);
const aoLong = since => job({ stage: 'Accepted offer', de_stage: 'In contract', milestones: { acceptedOfferOn: { on: since, planned: false } },
  asana: { status: 'Accepted Offer/Attorney Review', section: 'Accepted Offer/Attorney Review', stageFromStatus: 'Accepted offer', stageFromSection: 'Accepted offer', statusSince: since,
    fields: Object.assign({}, job().asana.fields, { '🗓️ AO Date': since }) } });
check('M21: at accepted offer 80 days, no closing date', has(M.check(aoLong('2026-08-01'), ctx()), 'M21').map(m => m.text),
  ['At Accepted offer since Aug 1 with no contract closing date (CC Date) in Asana, more than 60 days. Check where the deal stands, then put its date or its new status in Asana.']);
check('M21: at accepted offer 50 days: nothing', has(M.check(aoLong('2026-08-31'), ctx()), 'M21').length, 0);

/* ---------- M22: original price vs DE ---------- */
const priced = (a, d) => job({ asana: { fields: Object.assign({}, job().asana.fields, a) }, de: d });
check('M22: Current Price blank: Asana\'s Original vs DE\'s price', has(M.check(priced({ '💵 Current Price': null, '💵 Original Price': 2650000 }, { price: 2695000, priceChangePercent: null }), ctx()), 'M22')
  .map(m => [m.key, m.text, m.fixAt, m.values]), [['M22', 'Asana\'s Current Price is blank and its Original Price is $2.65M; DE says $2.695M. Fill in the Current Price in Asana, and check the Original Price.', 'Asana', { asana: 2650000, de: 2695000 }]]);
check('M22: relisted lower, Asana\'s Current matches DE: nothing (347 West Broadway, 225 E79, 2026-12-14)', has(M.check(priced({ '💵 Current Price': 3995000, '💵 Original Price': 4295000 }, { price: 3995000, priceChangePercent: 0 }), ctx()), 'M22').length, 0);
check('M22: DE\'s history starts above Asana\'s Original: the line (435 E57)', has(M.check(priced({ '💵 Current Price': 2695000, '💵 Original Price': 2650000 }, { price: 2695000, priceChangePercent: 0 }), ctx()), 'M22')
  .map(m => [m.text, m.values]), [['Asana\'s Original Price is $2.65M, but DE\'s price history starts at $2.695M. Change the Original Price in Asana to $2.695M.', { asana: 2650000, de: 2695000 }]]);
check('M22: DE lower but Asana\'s Current Price lags it: still the line', has(M.check(priced({ '💵 Current Price': 4295000, '💵 Original Price': 4295000 }, { price: 3995000, priceChangePercent: 0 }), ctx()), 'M22').length, 1);
check('M22: DE\'s implied original matches (within 1%): nothing', has(M.check(priced({ '💵 Current Price': 900000, '💵 Original Price': 1000000 }, { price: 900000, priceChangePercent: -10 }), ctx()), 'M22').length, 0);
check('M22: 0.5% apart: nothing', has(M.check(priced({ '💵 Current Price': 1000000, '💵 Original Price': 1005000 }, { price: 1000000, priceChangePercent: 0 }), ctx()), 'M22').length, 0);
check('M22: no change percent on DE and a Current Price (NJ): nothing', has(M.check(priced({ '💵 Original Price': 1300000 }, { price: 2250000, priceChangePercent: null }), ctx()), 'M22').length, 0);
check('M22: a rental: nothing', has(M.check(Object.assign(priced({ '💵 Current Price': null, '💵 Original Price': 12000 }, { price: 12500, priceChangePercent: null }), { kind: 'rental' }), ctx()), 'M22').length, 0);
check('M22: no Original Price: nothing (M3 covers the current one)', has(M.check(priced({}, { price: 2250000, priceChangePercent: -5 }), ctx()), 'M22').length, 0);

/* ---------- M23: no date for the current stage ---------- */
const aoNoDate = since => job({ stage: 'Accepted offer', de_stage: 'In contract', asana: { status: 'Accepted Offer/Attorney Review', section: 'Accepted Offer/Attorney Review',
  stageFromStatus: 'Accepted offer', stageFromSection: 'Accepted offer', statusSince: since } });
check('M23: Accepted offer 19 days, no AO Date', has(M.check(aoNoDate('2026-10-01'), ctx()), 'M23').map(m => [m.key, m.text, m.fixAt, m.values, m.since]),
  [['M23', 'Asana says Accepted offer but has no AO Date. Fill it in there.', 'Asana', { stage: 'Accepted offer', missing: 'AO Date' }, '2026-10-01']]);
{ const nj = aoNoDate('2026-10-01'); nj.asana.fields = Object.assign({}, nj.asana.fields); delete nj.asana.fields['🗓️ AO Date'];
  check('M23: a state whose Asana has no AO Date field (New Jersey, Florida): nothing, as nobody could fill it', has(M.check(nj, ctx()), 'M23').length, 0); }
check('M23: 5 days: grace', has(M.check(aoNoDate('2026-10-15'), ctx()), 'M23').length, 0);
check('M23: no status date: waits from the day first found', [has(M.check(aoNoDate(null), ctx()), 'M23').length, M.check(aoNoDate(null), ctx()).waiting.M23], [0, '2026-10-20']);
const icNoCs = job({ stage: 'In contract', de_stage: 'In contract', asana: { status: 'In Contract', section: 'In Contract', stageFromStatus: 'In contract', stageFromSection: 'In contract', statusSince: '2026-09-01' } });
check('M23: In contract with no CS Date', has(M.check(icNoCs, ctx()), 'M23').map(m => m.text), ['Asana says In contract but has no CS Date. Fill it in there.']);
check('M23: In contract with its CS Date: nothing', has(M.check(ic(), ctx()), 'M23').length, 0);
check('M23: a rental names the lease date', has(M.check(Object.assign({}, icNoCs, { kind: 'rental' }), ctx()), 'M23').map(m => m.text),
  ['Asana says In contract but has no lease signed date. Fill in CS Date there.']);

/* ---------- M24: AO / CS date left behind after the deal fell back to Live ---------- */
const fellBack = (f, since) => job({ asana: { statusSince: since || '2026-09-16', fields: Object.assign({}, job().asana.fields, f) } });
check('M24: AO Date kept after going back to Live', has(M.check(fellBack({ '🗓️ AO Date': '2026-08-19' }), ctx()), 'M24').map(m => [m.key, m.text, m.fixAt, m.values]),
  [['M24', 'Asana still has an AO Date of Aug 19, but the listing went back to Live on Sep 16. Clear it if the deal fell through.', 'Asana',
    { aoDate: '2026-08-19', csDate: null, liveSince: '2026-09-16' }]]);
check('M24: both dates kept', has(M.check(fellBack({ '🗓️ AO Date': '2026-08-19', '🗓️ CS Date': '2026-09-01' }), ctx()), 'M24').map(m => m.text),
  ['Asana still has an AO Date of Aug 19 and a CS Date of Sep 1, but the listing went back to Live on Sep 16. Clear them if the deal fell through.']);
check('M24: back to Live 5 days ago: grace', has(M.check(fellBack({ '🗓️ AO Date': '2026-08-19' }, '2026-10-15'), ctx()), 'M24').length, 0);
check('M24: an AO Date after the move to Live: not this check', has(M.check(fellBack({ '🗓️ AO Date': '2026-10-01' }), ctx()), 'M24').length, 0);
check('M24: no status date: nothing', has(M.check(job({ asana: { statusSince: null, fields: Object.assign({}, job().asana.fields, { '🗓️ AO Date': '2026-08-19' }) } }), ctx()), 'M24').length, 0);

{
  const f = { '🗓️ AO Date': '2026-08-19', '🗓️ CS Date': '2026-09-01' }, x = fellBack(f);
  x.milestones = Object.assign({}, x.milestones, { acceptedOfferOn: { on: '2026-08-19' }, contractOn: { on: '2026-09-01' }, ccOn: { on: '2026-12-15' } });
  check('M24: the closing day is named too', has(M.check(x, ctx()), 'M24').map(m => [m.text, m.values.also]), [['Asana still has an AO Date of Aug 19, a CS Date of Sep 1 and a CC Date of Dec 15, but the listing went back to Live on Sep 16. Clear them if the deal fell through. Fix it here clears the AO and CS Dates only. Clear the CC Date in Asana.', { ccOn: '2026-12-15' }]]);
  const y = job({ stage: 'Accepted offer', asana: { statusSince: '2026-10-05', fields: Object.assign({}, job().asana.fields, f) } });
  const late = ao => { y.milestones = { acceptedOfferOn: { on: ao }, contractOn: { on: '2026-09-01' }, ccOn: { on: '2026-10-01' } }; return has(M.check(y, ctx()), 'M34').length; };
  check('M34: a new offer is not late for the last deal\'s closing day; a deal of its own is', [late('2026-10-05'), late('2026-08-19')], [0, 1]);
}

/* ---------- M43: an open listing with a blank Zip in Asana (R10) ---------- */
{
  const z43 = (fields, o) => { const x = job(Object.assign({ de: { zip: null } }, o || {})); x.asana.fields = Object.assign({}, x.asana.fields, fields); return has(M.check(x, ctx()), 'M43').map(m => [m.key, m.text, m.fixAt, m.values]); };
  const LINE = [['M43', 'Asana has no zip code for this listing. Fill it in there.', 'Asana', { de: null }]];
  check('M43: blank in Asana', [z43({ '📍 Zip': null }), z43({ '📍 Zip': '' })], [LINE, LINE]);
  check('M43: with Elliman\'s zip, when it has one', z43({ '📍 Zip': null }, { de: { zip: '10021' } }), [['M43', 'Asana has no zip code for this listing. DE says 10021. Fill it in there.', 'Asana', { de: '10021' }]]);
  check('M43: a listing not on Elliman has the line too', z43({ '📍 Zip': null }, { de_listing_id: null, de: null, de_stage: null }), LINE);
  // the records that disagree: Elliman's, one typed on the listing, or another listing of the same home
  const typed = (z, core) => Object.assign({ core: Object.assign({}, core, { facts: { zip: { value: z, source: 'Matt', bySource: { Matt: z } } } }) });
  const other = (de, matt) => ({ id: 'o1', de: de ? { zip: de } : null, core: matt ? typed(matt).core : {} });
  const dis = (o, homes) => { const x = job(Object.assign({ de: { zip: null } }, o)); x.asana.fields = Object.assign({}, x.asana.fields, { '📍 Zip': null }); return has(M.check(x, Object.assign(ctx(), { homes })), 'M43').map(m => [m.text, m.values])[0]; };
  check('M43: Elliman and a typed zip disagree', dis(Object.assign({ de: { zip: '10021' } }, typed('10022'))), ['Asana has no zip code for this listing, and our records disagree: DE says 10021 and 10022 was typed in the workspace. Put the right one in Asana.', { de: '10021', disagree: ['10021', '10022'] }]);
  check('M43: another listing of this home says something else', [dis({ de: { zip: '10021' } }, [other('10022')]), dis({}, [other('10021', '10023')])],
    [['Asana has no zip code for this listing, and our records disagree: DE says 10021 and another listing of this home says 10022. Put the right one in Asana.', { de: '10021', disagree: ['10021', '10022'] }], ['Asana has no zip code for this listing, and our records disagree: another listing of this home says 10021 and another listing of this home says 10023. Put the right one in Asana.', { de: null, disagree: ['10021', '10023'] }]]);
  check('M43: records that agree are the line it was', [dis(Object.assign({ de: { zip: '10021' } }, typed('10021')), [other('10021'), other(null, '10021')]), dis({ de: { zip: '10021' } }, [other(null, null)])], Array(2).fill(['Asana has no zip code for this listing. DE says 10021. Fill it in there.', { de: '10021' }]));
  {
    const { storeMatches } = require('../helper/match-store.js');
    const mk = (id, o) => { const x = job(Object.assign({ id, version: 1, place_id: 'H1', de: { zip: '10021' } }, o)); x.asana = Object.assign({}, x.asana, { fields: Object.assign({}, x.asana.fields, { '📍 Zip': null }) }, o.asana || {}); return x; };
    const kept = async list => { const rows = [mk('a', {})].concat(list); await storeMatches({ client: { select: async () => [], update: async () => [], insert: async () => [] }, rows, now: NOW, people: [], deListings: [], devs: [] }); return (rows[0].match.list.find(m => m.code === 'M43') || {}).values; };
    pending.push((async () => check('the helper gives the check the home\'s other listings, less a purchase, an archived, a gone or a [Duplicate] one, or another home\'s', [await kept([mk('b', { stage: 'Sold', de: { zip: '10022' } })]), await kept([mk('c', { side: 'buy', de: { zip: '10022' } }), mk('d', { stage: 'Archived', de: { zip: '10022' } }), mk('e', { de: { zip: '10022' }, asana: { gone: '2026-12-01' } }), mk('f', { de: { zip: '10022' }, asana: { name: '1 Sample St [Duplicate]' } }), mk('g', { place_id: 'H2', de: { zip: '10022' } }), mk('h', { place_id: null, de: { zip: '10022' } })])],
      [{ de: '10021', disagree: ['10021', '10022'] }, { de: '10021' }]))());
  }
  check('M43: the task has no Zip field: nothing', z43({}), []);
  check('M43: a home still being built (its task in TJ New Dev) has no line until it is a listing', [['🏗️TJ New Dev', 'Prep'], ['🟡  In Prep to List', 'Prep']].map(([section, stage]) => z43({ '📍 Zip': null }, { stage, market: 'NJ', asana: Object.assign({}, job().asana, { section }) }).length), [0, 1]);
  check('M43: filled: nothing', [z43({ '📍 Zip': '10021' }), z43({ '📍 Zip': 7701 })], [[], []]);
  check('M43: every open stage; not a closed, off market or pitch one, nor our own purchase', ['Prep', 'Live', 'Accepted offer', 'In contract', 'Sold', 'Rented', 'Off market', 'Pitch', 'Archived'].map(stage => z43({ '📍 Zip': null }, { stage }).length).concat(z43({ '📍 Zip': null }, { side: 'buy' }).length), [1, 1, 1, 1, 0, 0, 0, 0, 0, 0]);
  const gone = job({ de: { zip: null } }); gone.asana.fields = Object.assign({}, gone.asana.fields, { '📍 Zip': null }); gone.asana.gone = '2026-10-01T00:00:00Z';
  check('M43: the task is gone from Asana: nothing', has(M.check(gone, ctx()), 'M43').length, 0);
}

/* ---------- M25: retired (Matt's pick B, 2026-12-11): an in-contract job not on Elliman gives no line ---------- */
const dealOff = since => job(Object.assign({}, offDe, { stage: 'In contract', asana: { status: 'In Contract', section: 'In Contract', stageFromStatus: 'In contract', stageFromSection: 'In contract',
  statusSince: since, fields: Object.assign({}, job().asana.fields, { '🗓️ CS Date': '2026-09-01' }) } }));
check('M25 retired: in contract 49 days, not on DE: no M25, no waiting M25', [has(M.check(dealOff('2026-09-01'), ctx()), 'M25').length, (M.check(dealOff(null), ctx()).waiting || {}).M25], [0, undefined]);

/* ---------- M26: zip vs DE ---------- */
const zipped = (z, d) => job({ asana: { fields: Object.assign({}, job().asana.fields, { '📍 Zip': z }) }, de: d });
check('M26: Asana\'s zip vs DE\'s', has(M.check(zipped('10011', { zip: '10021' }), ctx()), 'M26').map(m => [m.key, m.text, m.fixAt, m.values]),
  [['M26', 'Asana\'s Zip is 10011; DE says 10021. Put the right one in Asana.', 'Asana', { asana: '10011', de: '10021' }]]);
check('M26: DE\'s zip from its listing link when the snapshot has none', has(M.check(zipped('10011', { zip: null, listingUrl: 'https://www.elliman.com/listing/241-e-76th-st-10bcd-new-york-ny-10021/900001' }), ctx()), 'M26')
  .map(m => m.values), [{ asana: '10011', de: '10021' }]);
check('M26: same zip (a number in Asana, 07701): nothing', has(M.check(zipped(7701, { zip: '07701' }), ctx()), 'M26').length, 0);
check('M26: a zip in Asana with a digit too many is said as it is', has(M.check(zipped('100210', { zip: '10021' }), ctx()), 'M26').map(m => [m.text, m.values]), [['Asana\'s Zip is 100210; DE says 10021. Put the right one in Asana.', { asana: '100210', de: '10021' }]]);
check('M26: blank in Asana: nothing', has(M.check(zipped(null, { zip: '10021' }), ctx()), 'M26').length, 0);

/* ---------- M27: the exclusive ends within 14 days while Live ---------- */
const excl = on => job({ milestones: { listedOn: { on: '2026-09-01', planned: false }, exclusiveExpiresOn: { on: on, planned: on > '2026-10-20' } } });
check('M27: ends in 14 days', has(M.check(excl('2026-11-03'), ctx()), 'M27').map(m => [m.key, m.text, m.fixAt, m.values]),
  [['M27', 'Asana\'s exclusive ends on Nov 3 while the listing is Live. Extend it in Asana if the listing carries on.', 'Asana', { exclusiveExpiresOn: '2026-11-03' }]]);
check('M27: ends today: still a heads-up, not M9', [has(M.check(excl('2026-10-20'), ctx()), 'M27').length, has(M.check(excl('2026-10-20'), ctx()), 'M9').length], [1, 0]);
check('M27: 15 days away: nothing', has(M.check(excl('2026-11-04'), ctx()), 'M27').length, 0);
check('M27: already passed: M9, not M27', [has(M.check(excl('2026-10-19'), ctx()), 'M27').length, has(M.check(excl('2026-10-19'), ctx()), 'M9').length], [0, 1]);
check('M27: not Live: nothing', has(M.check(Object.assign(excl('2026-11-03'), { stage: 'Prep', de_stage: null }), ctx()), 'M27').length, 0);

/* ---------- M28: Sold or Rented while the listing task is still open ---------- */
check('M28: Sold with the listing task open', has(M.check(job({ stage: 'Sold', de_stage: 'Sold' }), ctx()), 'M28').map(m => [m.key, m.text, m.fixAt, m.values]),
  [['M28', 'Sold in Asana, but the listing task is still open. Tick it done once the team confirms the deal is finished.', 'Asana', { stage: 'Sold', completed: false }]]);
check('M28: Rented with the listing task open', has(M.check(job({ stage: 'Rented', de_stage: null }), ctx()), 'M28').length, 1);
check('M28: Sold and ticked done: nothing', has(M.check(job({ stage: 'Sold', de_stage: 'Sold', asana: { completed: true } }), ctx()), 'M28').length, 0);
check('M28: Live with the task open: nothing', has(M.check(job(), ctx()), 'M28').length, 0);
check('M28: task gone from Asana: M2 only', has(M.check(job({ stage: 'Sold', de_stage: 'Sold', asana: { gone: NOW } }), ctx()), 'M28').length, 0);

/* ---------- M29: a listing and a development at the same street (D141) ---------- */
const house29 = o => job(Object.assign({ id: 'h1', stage: 'Prep', de_stage: null, de_listing_id: null }, o, { core: Object.assign({ address: '366 N 3rd St', unit: '' }, (o || {}).core) }));
const DEV = { id: 'd1', slug: '366-north-3rd-street', label: '366 North 3rd Street', archived_at: null, house_listing_id: null };
check('M29: a house at the street of a development', has(M.check(house29(), ctx({ devs: [DEV] })), 'M29').map(m => [m.key, m.text, m.fixAt, m.values]),
  [['M29:d1', 'The development 366 North 3rd Street is at this address too, so it shows twice. Ask Matt to make them one.', 'Matt', { dev: 'd1', label: '366 North 3rd Street' }]]);
check('M29: the Opus is in North Arlington: 77 Ridge Rd in another town is not it', ['North Arlington', 'Rumson'].map(city => has(M.check(house29({ core: { address: '77 Ridge Rd', unit: null, city } }), ctx({ devs: [{ id: 'd7', slug: 'opus', label: 'The Opus', facts: {} }] })), 'M29').length), [1, 0]);
check('M29: the development is that one house: nothing', has(M.check(house29(), ctx({ devs: [Object.assign({}, DEV, { house_listing_id: 'h1' })] })), 'M29').length, 0);
check('M29: a House 1 unit at the street: nothing', has(M.check(house29({ core: { address: '315 Foreman Ave', unit: 'House 1' } }),
  ctx({ devs: [{ id: 'd2', slug: '315-foreman-ave', label: '315 Foreman Ave' }] })), 'M29').length, 0);
check('M29: another street: nothing', has(M.check(house29({ core: { address: '366 N 4th St' } }), ctx({ devs: [DEV] })), 'M29').length, 0);
check('M29: an archived development: nothing', has(M.check(house29(), ctx({ devs: [Object.assign({}, DEV, { archived_at: NOW })] })), 'M29').length, 0);
check('M29: a possible return or a finished development: nothing; an active one still counts', ['dormant', 'finished', 'active'].map(st => has(M.check(house29(), ctx({ devs: [Object.assign({}, DEV, { status: st })] })), 'M29').length), [0, 0, 1]);
check('M29: an archived listing: nothing', has(M.check(house29({ stage: 'Archived' }), ctx({ devs: [DEV] })), 'M29').length, 0);
check('M29: a named development, its street from dev-addresses.js', has(M.check(house29({ core: { address: '298 Westwood Ave' } }),
  ctx({ devs: [{ id: 'd3', slug: 'westwood', label: 'Westwood' }] })), 'M29').length, 1);
check('M29: no developments passed: nothing', has(M.check(house29(), ctx()), 'M29').length, 0);
check('M29: a repeat listing on the house\'s place: nothing', has(M.check(house29({ id: 'h2', place_id: 'pl1' }),
  ctx({ devs: [Object.assign({}, DEV, { house_listing_id: 'h1', house_place_id: 'pl1' })] })), 'M29').length, 0);
check('M29: another place at the street still says so', has(M.check(house29({ id: 'h2', place_id: 'pl2' }),
  ctx({ devs: [Object.assign({}, DEV, { house_listing_id: 'h1', house_place_id: 'pl1' })] })), 'M29').length, 1);

/* ---------- places and deals: a Pitch deal and a buy deal (our own purchase) have no lines ---------- */
check('a Pitch deal has no lines', [M.check(job({ stage: 'Pitch', asana: { gone: NOW } }), ctx()).length, M.check(job({ asana: { gone: NOW } }), ctx()).length > 0], [0, true]);
check('a buy deal has no lines', M.check(job({ side: 'buy', asana: { gone: NOW } }), ctx()).length, 0);

/* ---------- text: plain sentences, no em dashes ---------- */
const all = [].concat(M.check(job({ de_stage: 'In contract', asana: { gone: NOW, pointPerson: 'PX', status: 'TOTM', section: '🪦 Graveyard' } }), ctx()));
check('no em dashes in any text', all.filter(m => /—/.test(m.text)).length, 0);

/* ---------- M30: a name the helper can't fix ---------- */
const named = (name, o) => job(Object.assign({ market: 'NYC', asana: { name, fields: { 'Deal Side': 'List Side' } } }, o || {}));
const m30 = (j) => has(M.check(j, ctx()), 'M30');
check('M30: a name the rule cannot read gets a line', m30(named('444 Spruce - C609')).map(m => [m.key, m.text, m.values, m.fixAt]),
  [['M30', "Asana's name \"444 Spruce - C609\" doesn't follow the naming rule (the street has no street type at the end). Matt fixes it in Asana.", { name: '444 Spruce - C609' }, 'Asana']]);
check('M30: a buyer\'s or a tenant\'s task is not named, nor what is read in it; our own is', ['Buy Side', 'Tenant', null, 'List Side'].map(s => m30(job({ market: 'NJ', asana: { name: '7 Made Up Rd, Sample Client', fields: { 'Deal Side': s, '📍 City/Hood': 'Rumson' } } })).map(m => [/Sample Client|Rumson/.test(JSON.stringify(m)), m.text.slice(0, 30)])[0]),
  [[false, "This listing's name in Asana d"], [false, "This listing's name in Asana d"], [false, "This listing's name in Asana d"], [true, "Asana's name \"7 Made Up Rd, Sa"]]);
check('M30: a buyer\'s line answered for one name comes back for another', (n => n('7 Made Up Rd, Ann Client') !== n('7 Made Up Rd, Bo Client') && n('7 Made Up Rd, Ann Client') === n('7 Made Up Rd, Ann Client'))(name => JSON.stringify(m30(job({ market: 'NJ', asana: { name, fields: { 'Deal Side': 'Buy Side', '📍 City/Hood': 'Rumson' } } }))[0].values)), true);
check('M30: a name the helper will fix gets none', m30(named('200 E 57 - 17A')).length, 0);
check('M30: a rule name gets none', m30(named('400 E59 - 3H')).length, 0);
check('M30: a Lead gets none until it is a listing', m30(named('444 Spruce - C609', { stage: 'Pitch' })).length, 0);
check('M30: our own purchase gets M30 too', m30(named('444 Spruce - C609', { side: 'buy' })).length, 1);
check('M30: an archived deal gets none', m30(named('444 Spruce - C609', { stage: 'Archived' })).length, 0);
check('M30: a job with no stage gets none', m30(named('444 Spruce - C609', { stage: null })).length, 0);
check('M30: an Elliman-only unit gets none', m30(named('444 Spruce - C609', { dev_project_id: 'd1', asana: { gid: null, name: '444 Spruce - C609' } })).length, 0);
check('M30: the line goes to Matt, fixed in Asana, and links to its card', m30(named('444 Spruce - C609')).map(m => [m.fixAt, m.who, m.toMatt, m.help]), [['Asana', ['Matt'], true, 'nyc-unit']]);

/* ---------- an imported past deal (core.history, stage 4) gets no line at all ---------- */
{
  const messy = { stage: 'Sold', de_stage: 'Live', de_listing_id: '900009', drive_folder: null, folder_state: 'unlinked', market: 'NYC',
    asana: { name: '444 Spruce - C609', section: 'Active', status: 'Active', stageFromStatus: 'Live', pointPerson: 'ZZ', gone: NOW,
      fields: { 'Listing Status': 'Active', 'ℹ️ Property Type': ['Residential'] } } };
  check('past deal: the same row without the mark has lines (control)', M.check(job(messy), ctx()).length > 0, true);
  check('past deal: core.history gives none, M30 included', M.check(job(Object.assign({}, messy, { core: { history: true } })), ctx()), []);
}

/* ---------- M31: Property Type is exactly one of the seven (stage 3, decision 17) ---------- */
const withType = v => job({ asana: { fields: Object.assign({}, job().asana.fields, { 'ℹ️ Property Type': v }) } });
const m31 = v => has(M.check(withType(v), ctx()), 'M31');
check('M31: Co-op beside Residential: exactly one of the seven, no line', m31(['Co-op', 'Residential']).length, 0);
check('M31: one value as a plain string: no line', m31('Condo').length, 0);
check('M31: Residential and Resale: none of the seven, a line', m31(['Residential', 'Resale']).map(m => [m.key, m.values, m.fixAt]),
  [['M31:9000000000001', { have: ['Residential', 'Resale'] }, 'Asana']]);
check('M31: Industrial and Mixed Use are Asana types, no line', [m31(['Industrial']).length, m31(['Mixed Use', 'Resale']).length, m31(['Multi-family']).length], [0, 0, 1]);
check('M31: Co-op and Condo: two of the seven, a line', m31(['Co-op', 'Condo']).map(m => [m.key, m.values]), [['M31:9000000000001', { have: ['Co-op', 'Condo'] }]]);
check('M31: empty: a line', m31([]).map(m => m.values), [{ have: [] }]);
check('M31: no field at all: a line', m31(undefined).length, 1);
check('M31: no stage: nothing', has(M.check(Object.assign(withType([]), { stage: null }), ctx()), 'M31').length, 0);
check('M31: a Pitch deal: nothing', has(M.check(Object.assign(withType([]), { stage: 'Pitch' }), ctx()), 'M31').length, 0);

/* ---------- M8 on a fresh folder (D166): a step ticked before the move is not a missing file ---------- */
const FRESH = { since: '2026-10-02T03:30:00.000Z', earlierUrl: null, own: true };   // Oct 1, 11:30 at night in New York
const m8f = (doneOn, folder) => has(M.check(job({ drive_folder: folder || 'GVC - New York/Building Information/100 Example St/4A/2026 listing', scan: { found: {}, fresh: FRESH },
  asana: { checklist: [{ block: 'prep', steps: [{ name: 'Create Show Sheet', done: true, doneOn, who: null }] }] } }), ctx()), 'M8').map(m => m.key);
check('M8 on a fresh folder: ticked before, on the day, with no date: nothing; after: a line', [m8f('2026-09-01'), m8f('2026-10-01'), m8f(null), m8f('2026-10-02')], [[], [], [], ['M8:showsheet']]);
check('M8: back on the old folder it is checked as ever', m8f('2026-09-01', 'GVC - New York/Building Information/100 Example St/4A'), ['M8:showsheet']);

/* ---------- M32: the folder isn't what the standard says (stage 3) ---------- */
const NYC_PLACE = 'GVC - New York/Building Information/100 Example St/4A';
const withRule = (rule, folder) => job({ drive_folder: folder === undefined ? NYC_PLACE : folder, scan: Object.assign({}, job().scan, { folderRule: rule }) });
const m32 = (rule, folder) => has(M.check(withRule(rule, folder), ctx()), 'M32');
check('M32: the folder is the one wanted: nothing', m32({ want: NYC_PLACE, renames: [] }).length, 0);
check('M32: a year folder inside the right place: nothing', m32({ want: NYC_PLACE, renames: [] }, NYC_PLACE + '/2026 Sale').length, 0);
check('M32: a stored unit folder 10E/2026 Sale: nothing', m32({ want: 'GVC - New York/Building Information/565 WEA/10E', renames: [] },
  'GVC - New York/Building Information/565 WEA/10E/2026 Sale').length, 0);
check('M32: a listing\'s own year folder in the right place: nothing (D166)', ['/2026 listing', '/2026 rental', '/2026 listing 2'].map(x => m32({ want: NYC_PLACE, renames: [] }, NYC_PLACE + x).length), [0, 0, 0]);
check('M32: the wrong place folder', m32({ want: 'GVC - New York/Building Information/100 Example St/4A', renames: [] }, 'GVC - New York/Building Information/100 Example St - 4A').map(m => [m.key, m.text, m.fixAt, m.values]),
  [['M32:p1', 'The folder should be GVC - New York/Building Information/100 Example St/4A.', 'Drive',
    { want: 'GVC - New York/Building Information/100 Example St/4A', have: 'GVC - New York/Building Information/100 Example St - 4A', renames: [] }]]);
check('M32: a wrong place under a year folder is judged on the place', m32({ want: NYC_PLACE, renames: [] }, 'GVC - New York/Building Information/100 Example St/4B/2026 Sale').length, 1);
check('M32: a case-only difference agrees', m32({ want: NYC_PLACE, renames: [] }, NYC_PLACE.replace('100 Example St', '100 example st').replace('/4A', '/4a')).length, 0);
check('M31: a task that is gone: nothing', has(M.check(job({ asana: { gone: true, fields: Object.assign({}, job().asana.fields, { 'ℹ️ Property Type': [] }) } }), ctx()), 'M31').length, 0);
check('M32: an old inside name', m32({ want: NYC_PLACE, renames: [{ from: 'Photos/Edited', to: 'Photos/2 Edits' }] }).map(m => m.text),
  ['Rename Photos/Edited to Photos/2 Edits inside the folder.']);
check('M32: the wrong place and an old name: one line, both', m32({ want: 'x/y', renames: [{ from: 'Floorplans', to: 'Floorplan' }] }).map(m => m.text),
  ['The folder should be x/y. Rename Floorplans to Floorplan inside the folder.']);
check('M32: a development unit with no folder (want null) and no renames: nothing', m32({ want: null, renames: [] }).length, 0);
check('M32: no folder rule stored yet: nothing', has(M.check(job(), ctx()), 'M32').length, 0);
check('M32: no folder linked: nothing', m32({ want: NYC_PLACE, renames: [] }, null).length, 0);

/* ---------- M33 and M34: the two dates (stage 6, decisions 44-45) ---------- */
const dated = (o, ms) => ic(Object.assign({ milestones: Object.assign({ contractOn: { on: '2026-10-01', planned: false } }, ms) }, o || {}));
const code = (j, c) => has(M.check(j, ctx()), c);
check('M33: a Closing Date that hasn\'t come yet', code(dated({}, { closedOn: { on: '2026-11-20', planned: true } }), 'M33').map(m => [m.key, m.text, m.fixAt, m.values]),
  [['M33', "Asana's Closing Date is Nov 20, which hasn't come yet. Closing Date is filled on the day it closes; the expected day goes in CC Date.", 'Asana', { closedOn: '2026-11-20' }]]);
check('M33: not at Sold (archived work, Matt 2026-12-15)', code(dated({ stage: 'Sold', de_stage: 'Sold' }, { closedOn: { on: '2026-11-20', planned: true } }), 'M33').length, 0);
check('M33: a past Closing Date: none', code(dated({}, { closedOn: { on: '2026-10-19', planned: false } }), 'M33').length, 0);
check('M33: a stale planned flag on a past date: none', code(dated({}, { closedOn: { on: '2026-10-19', planned: true } }), 'M33').length, 0);
check('M33: a rental too', code(dated({ kind: 'rental' }, { closedOn: { on: '2026-11-20', planned: true } }), 'M33').length, 1);
check('M34: CC Date 3 days ago: not yet', code(dated({}, { ccOn: { on: '2026-10-17', planned: false } }), 'M34').length, 0);
check('M34: CC Date 4 days ago: the line', code(dated({}, { ccOn: { on: '2026-10-16', planned: false } }), 'M34').map(m => [m.key, m.text, m.fixAt, m.values, m.since]),
  [['M34', 'The contract closing date in Asana (CC Date) was Oct 16 and there\'s no Closing Date. If it closed, fill in Closing Date; if not, put the new date in CC Date.', 'Asana', { ccOn: '2026-10-16' }, '2026-10-16']]);
check('M34: not for a rental', code(dated({ kind: 'rental' }, { ccOn: { on: '2026-10-10', planned: false } }), 'M34').length, 0);
check('M34: not when a Closing Date is filled', code(dated({}, { ccOn: { on: '2026-10-10', planned: false }, closedOn: { on: '2026-10-12', planned: false } }), 'M34').length, 0);
check('M34: not at Live', code(dated({ stage: 'Live', de_stage: 'Live' }, { ccOn: { on: '2026-10-10', planned: false } }), 'M34').length, 0);
check('M34: at Accepted offer too', code(dated({ stage: 'Accepted offer', de_stage: 'In contract' }, { ccOn: { on: '2026-10-10', planned: false } }), 'M34').length, 1);
check('M34: a stale planned flag on a past CC Date still fires', code(dated({}, { ccOn: { on: '2026-10-10', planned: true } }), 'M34').length, 1);
const ellOnly = dated({ dev_project_id: 'd1', asana: { gid: null, name: '444 Spruce - C609' } }, { ccOn: { on: '2026-10-10', planned: false }, closedOn: { on: '2026-11-20', planned: true } });
check('an Elliman-only unit gets no M33, M34 or M21', [code(ellOnly, 'M33').length, code(ellOnly, 'M34').length, code(ellOnly, 'M21').length], [0, 0, 0]);

/* ---------- stage 6: the lines that go to Matt, and the guide card they link to (decisions 37-38) ---------- */
{
  const nycJ = o => Object.assign({ market: 'NYC' }, o);
  const l31 = has(M.check(nycJ(withType(['Residential'])), ctx()), 'M31'), l32 = has(M.check(nycJ(withRule({ want: 'x/y', renames: [] })), ctx()), 'M32');
  check('M31 goes to Matt, fixed in Asana', l31.map(m => [m.fixAt, m.who, m.toMatt, m.help]), [['Asana', ['Matt'], true, 'nyc-unit']]);
  check('M32 goes to Matt, fixed on Drive', l32.map(m => [m.fixAt, m.who, m.toMatt, m.help]), [['Drive', ['Matt'], true, 'nyc-unit']]);
  const d33 = code(dated({}, { closedOn: { on: '2026-11-20', planned: true } }), 'M33'), d34 = code(dated({}, { ccOn: { on: '2026-10-10', planned: false } }), 'M34');
  check('M33 and M34 no longer go to Matt alone (R9): the agents Asana names, fixed in Asana, no guide link', [d33, d34].map(l => l.map(m => [m.fixAt, m.who.indexOf('Matt'), m.toMatt, 'help' in m])), [[['Asana', -1, undefined, false]], [['Asana', -1, undefined, false]]]);
  const m6 = has(M.check(job({ market: 'NYC', drive_folder: null, folder_state: 'unlinked' }), ctx()), 'M6')[0];
  check('M6 keeps its fixAt and who, and links to its card', [m6.fixAt, m6.who, m6.toMatt, m6.help], ['Drive', ['Ann Example'], undefined, 'nyc-unit']);
  const m18l = has(M.check(job(Object.assign({ market: 'NYC' }, noFolder, { scan: { candidate: CAND } })), ctx()), 'M18')[0];
  check('M18 keeps its fixAt and who, and links to its card', [m18l.fixAt, m18l.toMatt, m18l.help], ['Matt', undefined, 'nyc-unit']);
  const nj = has(M.check(job({ market: 'NJ', drive_folder: null, folder_state: 'unlinked' }), ctx()), 'M6')[0];
  check('M6 in NJ links to nj-resale', nj.help, 'nj-resale');
  const gid = (market, kind, dev, name) => M.cardOf({ market, kind, dev_project_id: dev }, { name });
  check('cardOf: one id for each kind of place', [
    gid('NYC', 'sale', null, '400 E59 - 3H'), gid('NJ', 'sale', null, '401 Brown St'), gid('FL', 'sale', null, '102 SE 5th Ave - 8'),
    gid('NJ', 'rental', null, '84 Diane Dr (Rental)'), gid('NYC', 'rental', null, '106 CPS - 8A (Rental)'),
    gid('NJ', 'sale', 'd1', '619 Bradley Ave'), gid('NJ', 'sale', 'd1', '315 Foreman Ave (House 2)'), gid('NJ', 'sale', 'd1', '315 Foreman Ave (House B)'),
    gid('FL', 'sale', 'd2', '200 E Boca Raton Rd - B')],
    ['nyc-unit', 'nj-resale', 'fl-resale', 'rental', 'rental', 'single-build', 'multi-build', 'multi-build', 'development']);
  check('cardOf: no market and no development gives an empty id; no task is fine', [gid(null, 'sale', null, 'x'), gid('XX', 'sale', null, 'x'), M.cardOf({ market: 'NJ' }, null)], ['', '', 'nj-resale']);
}

/* ---------- M35: Folder would go here (stage 9, decision 25) ---------- */
{
  const WG = { path: 'GVC - New Jersey/1. Residential Sales/1. Resale/Colts Neck/45 Clover Hill Ln', why: 'The nightly search hasn\'t looked for an existing folder yet.', certain: false, type: 'resale', address: '45 Clover Hill Ln', unit: null, town: 'Colts Neck' };
  const wg = (o, w) => M.check(job(Object.assign({ market: 'NJ' }, noFolder, o, { scan: { wouldGo: w === undefined ? WG : w } })), ctx());
  const l = has(wg({}), 'M35');
  check('M35: drawn from scan.wouldGo, with the values Make it queues', l.map(m => [m.key, m.fixAt, m.values]), [['M35', 'Drive', { path: WG.path, type: 'resale', address: '45 Clover Hill Ln', unit: null, town: 'Colts Neck', why: WG.why, certain: false, stage: 'Live' }]]);
  check('M35 takes M6\'s place: never both', [has(wg({}), 'M6').length, has(wg({}), 'M18').length], [0, 0]);
  check('M35 names the place and what to press, with no em dash', [l[0].text.indexOf(WG.path) !== -1, /Make it/.test(l[0].text), /[–—]/.test(l[0].text), /helper|\bDE\b/.test(l[0].text)], [true, true, false, false]);
  check('M35 for a certain deal says it is being made', /being made/.test(has(wg({}, Object.assign({}, WG, { certain: true, why: null })), 'M35')[0].text), true);
  check('M35 links to its guide card', l[0].help, 'nj-resale');
  check('no wouldGo: M6 stays as it was', [has(wg({}, null), 'M35').length, has(wg({}, null), 'M6').length], [0, 1]);
  check('M35 only in Prep, Live, Accepted offer and In contract (Sold and Rented are archived: nothing; Off market to relist gives M6)', ['Prep', 'Live', 'Accepted offer', 'In contract', 'Sold', 'Rented', 'Off market'].map(st => [has(wg({ stage: st }), 'M35').length, has(wg({ stage: st }), 'M6').length]),
    [[1, 0], [1, 0], [1, 0], [1, 0], [0, 0], [0, 0], [0, 1]]);
  check('no M35 for a Pitch deal or a deal on a development, even with a stale wouldGo', [has(wg({ stage: 'Pitch' }), 'M35').length, has(wg({ dev_project_id: 'd1' }), 'M35').length], [0, 0]);
  check('no M35 once the deal is linked, or when a candidate was found (M18)', [has(M.check(job({ market: 'NJ', drive_folder: 'x/y', folder_state: 'linked', scan: { wouldGo: WG } }), ctx()), 'M35').length,
    has(M.check(job(Object.assign({ market: 'NJ' }, noFolder, { scan: { wouldGo: WG, candidate: CAND } })), ctx()), 'M35').length], [0, 0]);
}

/* ---------- Ayuen's Asana rules (meeting of 2026-12-14) ---------- */
const postClosing = o => job(Object.assign({ stage: 'Sold', de_stage: 'Sold', asana: { status: 'Post-Closing', section: '🟣 Post-Closing', stageFromStatus: 'Sold', stageFromSection: 'Sold' },
  milestones: { listedOn: { on: '2026-09-01', planned: false }, closedOn: { on: '2026-10-01', planned: false } } }, o || {}));
check('M28: Post-Closing names the rule and the closing day', has(M.check(postClosing(), ctx()), 'M28').map(m => [m.text, m.values]),
  [['Closed on Oct 1 and still Post-Closing in Asana. Post-Closing is only for a deal waiting on its commission or a review; once that is in, mark it Complete.', { stage: 'Sold', completed: false }]]);
check('M28: Post-Closing with no closing day', has(M.check(postClosing({ milestones: {} }), ctx()), 'M28').map(m => m.text),
  ['Still Post-Closing in Asana. Post-Closing is only for a deal waiting on its commission or a review; once that is in, mark it Complete.']);
const pastPP = ctx({ people: [{ name: 'Ann Example', past: true }] });
check('M16: a closed deal whose Point Person left: nothing', has(M.check(postClosing(), pastPP), 'M16').length, 0);
check('M16: a lost listing whose Point Person left: nothing', has(M.check(job({ stage: 'Off market', de_stage: null, de_listing_id: null, de: null,
  asana: { status: 'Graveyard', section: '🪦 Graveyard', stageFromStatus: 'Off market', stageFromSection: 'Off market', pointPerson: 'PX' } }), ctx()), 'M16').length, 0);
check('M16: in contract with a past Point Person: still the line', has(M.check(job({ stage: 'In contract', de_stage: 'In contract',
  asana: { status: 'Fully Executed/Board Package', section: '🔵 In Contract', stageFromStatus: 'In contract', stageFromSection: 'In contract', pointPerson: 'PX' } }), ctx()), 'M16').map(m => m.key), ['M16:PX']);
const lost = st => job({ market: 'NYC', stage: 'Off market', de_stage: null, de_listing_id: null, de: null,
  scan: Object.assign({}, job().scan, { folderRule: { want: 'GVC - New York/Building Information/Elsewhere', renames: [] } }),
  asana: { name: '444 Spruce - C609', status: st || 'Graveyard', section: '🪦 Graveyard', stageFromStatus: 'Off market', stageFromSection: 'Off market',
    fields: Object.assign({}, job().asana.fields, { 'ℹ️ Property Type': [] }) } });
check('Graveyard: no M30, M31 or M32 on a lost listing', ['M30', 'M31', 'M32'].map(c => has(M.check(lost(), ctx()), c).length), [0, 0, 0]);
check('TOTM: the same listing taken off to relist keeps M30, M31 and M32', ['M30', 'M31', 'M32'].map(c => has(M.check(lost('TOTM'), ctx()), c).length), [1, 1, 1]);

/* ---------- archived work shows no Errors (Matt, 2026-12-15) ---------- */
// a Sold, Rented or lost (Graveyard) deal keeps only M1 (Elliman still shows it) and M28 (Asana's task still open)
{
  const fin = (o) => M.check(job(Object.assign({ drive_folder: null, folder_state: 'unlinked', de_stage: 'Live' }, o)), ctx());
  const codes = (l) => l.map(m => m.code).sort();
  const sold = fin({ stage: 'Sold', asana: Object.assign({}, job().asana, { status: 'Complete', completed: true, stageFromStatus: 'Sold', stageFromSection: 'Sold' }) });
  check('Sold: no M6 or other lines, M1 kept while Elliman still says Live', [has(sold, 'M6').length, sold.every(m => ['M1', 'M28'].indexOf(m.code) !== -1)], [0, true]);
  const rented = fin({ stage: 'Rented', kind: 'rental', asana: Object.assign({}, job().asana, { status: 'Complete', completed: false, stageFromStatus: 'Rented', stageFromSection: 'Rented' }) });
  check('Rented, Complete in Asana though its task is open: no M28, nothing outside M1', [has(rented, 'M28').length, rented.every(m => m.code === 'M1')], [0, true]);
  const gone = M.check(lost(), ctx());
  check('Off market in Graveyard: nothing outside M1 and M28', gone.every(m => ['M1', 'M28'].indexOf(m.code) !== -1), true);
  check('Off market to relist (TOTM) keeps its checks', M.check(lost('TOTM'), ctx()).some(m => ['M1', 'M28'].indexOf(m.code) === -1), true);
  check('a Live deal is unchanged: M6 still shows', has(fin({}), 'M6').length, 1);
}
check('M31: Cond-op (Asana\'s spelling) is one of the types', m31(['Cond-op']).length, 0);
check('M31: Condop spelt without the hyphen counts too', m31(['Condop', 'Residential']).length, 0);
check('M17: Matt typed Condop, Asana says Cond-op: nothing', has(M.check(job(mf('propertyType', 'Condop', { Asana: 'Cond-op' })), ctx()), 'M17').length, 0);
check('M17: Matt typed Condop, Asana says Co-op: nothing (401 E89)', has(M.check(job(mf('propertyType', 'Condop', { Asana: 'Co-op' })), ctx()), 'M17').length, 0);
check('M17: Matt typed Condo, Asana says Co-op: the line', has(M.check(job(mf('propertyType', 'Condo', { Asana: 'Co-op' })), ctx()), 'M17').map(m => m.key), ['M17:propertyType']);
const nicole = o => Object.assign({ de_listing_id: '900070', feed: 'featured', kind: 'rental', gvc_listed: true, property_id: null, courtesy: 'Douglas Elliman: Nicole Sobol', raw: {} }, o || {});
check('M2: Nicole Sobol\'s own rental: nothing (her rentals are never in Asana)', M.checkDeListing(nicole()), null);
check('M2: Nicole Sobol\'s sale: the line', (M.checkDeListing(nicole({ kind: 'sale' })) || {}).code, 'M2');
check('M2: a rental Nicole shares with the team: the line', (M.checkDeListing(nicole({ courtesy: 'Douglas Elliman: John Gasdaska, Nicole Sobol' })) || {}).code, 'M2');

/* the two zip readers the zip fill shares (helper/zip-fill.js): Elliman's zip is its own, else the five digits ending its link */
check('zip5: five digits, whatever it was typed as', [M.zip5('10021'), M.zip5(7701), M.zip5('07701-1234'), M.zip5('n/a'), M.zip5('')], ['10021', '07701', '07701', null, null]);
check('zip5: only five digits, ZIP+4, or a lost first zero', ['100210', '10021-12', '1002112345', '770', 770, '7701-1234', '10021 NY', ' 10021 ', '7701'].map(M.zip5), [null, null, null, null, null, null, null, '10021', '07701']);
check('deZip: the listing\'s own zip, else its link\'s, else none', [M.deZip({ zip: '10021', listingUrl: 'https://www.elliman.com/x/1-test-st-new-york-ny-10022/9' }), M.deZip({ zip: null, listingUrl: 'https://www.elliman.com/x/1-test-st-new-york-ny-10022/9' }), M.deZip({ listingUrl: 'https://www.elliman.com/x/10022' }), M.deZip(null)], ['10021', '10022', null, null]);

/* ---------- M45: Asana doesn't match its source (2026-12-27) ---------- */
{
  const EX = '\u{1F5D3}\uFE0F Exclusive Expires', PT = '\u2139\uFE0F Property Type';
  const S = o => Object.assign({ field: 'exclusiveExpiresOn', asana_field: EX, had: null, says: 'the signed exclusive in its Drive folder ends May 19, 2027', fix: 'Put that date in Asana' }, o);
  const run = (fields, sources, o) => has(M.check(job(Object.assign({ asana: { fields } }, o)), ctx({ sources })), 'M45').map(m => [m.key, m.text, m.fixAt, m.values]);
  const BLANK = [['M45:exclusiveExpiresOn', 'Asana\'s Exclusive Expires is blank, but the signed exclusive in its Drive folder ends May 19, 2027. Put that date in Asana.', 'Asana', { field: 'exclusiveExpiresOn', had: null }]];
  check('M45: blank in Asana: what the source says and what to do', run({ [EX]: null }, [S()]), BLANK);
  check('M45: an old date, with its time of day or without', ['2026-09-27', '2026-09-27T00:00:00.000Z'].map(v => run({ [EX]: v }, [S({ had: '2026-09-27' })]).map(x => x[1].split(',')[0])), [['Asana\'s Exclusive Expires is Sep 27'], ['Asana\'s Exclusive Expires is Sep 27']]);
  check('M45: a list field', run({ [PT]: ['Condo'] }, [S({ field: 'propertyType', asana_field: PT, had: 'Condo', says: 'the building is a co-op', fix: 'Change it to Co-op' })]).map(x => [x[0], x[1]]), [['M45:propertyType', 'Asana\'s Property Type is Condo, but the building is a co-op. Change it to Co-op.']]);
  check('M45: it goes as soon as Asana holds anything else, right or not, or is cleared', [run({ [EX]: '2027-05-19' }, [S()]), run({ [EX]: '2027-06-01' }, [S()]), run({ [EX]: null }, [S({ had: '2026-09-27' })])], [[], [], []]);
  check('M45: a price or a link in Asana is never printed, and a full stop is never doubled', [
    run({ '💵 Current Price': 1250000 }, [S({ field: 'price', asana_field: '💵 Current Price', had: '1250000', says: 'the signed exclusive has another price.', fix: 'Put that price in Asana.' })]).map(x => x[1]),
    run({ '🔗 Elliman Link': 'https://www.elliman.com/x/1' }, [S({ field: 'link', asana_field: '🔗 Elliman Link', had: 'https://www.elliman.com/x/1', says: 'it opens another home', fix: 'Clear it' })]).map(x => x[1])],
    [['Asana\'s Current Price is wrong: the signed exclusive has another price. Put that price in Asana.'], ['Asana\'s Elliman Link is wrong: it opens another home. Clear it.']]);
  check('M45: a task without the field, and no finding: nothing', [run({}, [S()]), run({ [EX]: null }, [])], [[], []]);
  check('M45: open listings only', ['Prep', 'Live', 'Accepted offer', 'In contract', 'Sold', 'Rented', 'Off market', 'Archived', 'Pitch'].map(stage => run({ [EX]: null }, [S()], { stage }).length), [1, 1, 1, 1, 0, 0, 0, 0, 0]);
  const kept = { list: [{ code: 'M45', key: BLANK[0][0], text: BLANK[0][1], values: BLANK[0][3], fixAt: 'Asana', who: [], since: '2026-10-15' }], dismissed: {} };
  check('M45: the findings can\'t be read: a stored line stays, none is made', [run({ [EX]: null }, null, { match: kept }), run({ [EX]: null }, null)], [BLANK, []]);
}

/* ---------- the key the Match page shows ---------- */
const keyCodes = Object.keys(M.KEY || {});
const want = []; for (let n = 1; n <= 35; n++) if (n !== 25) want.push('M' + n);
want.push('M43', 'M44', 'M45', 'M46', 'M47', 'M48');
check('key: one plain line for every code M1 to M35 except the retired M25, and M43 to M48', [want.every(c => typeof (M.KEY || {})[c] === 'string' && M.KEY[c].length > 10), keyCodes.length, 'M25' in (M.KEY || {})], [true, 40, false]);
check('key: plain sentences, no em or en dashes', keyCodes.some(c => /[–—]/.test(M.KEY[c])), false);

Promise.all(pending).catch(e => failures.push('threw: ' + (e && e.stack || e))).then(() => {
  if (failures.length) {
    console.log(pass + ' passed, ' + failures.length + ' failed\n');
    failures.forEach(f => console.log('  FAIL ' + f));
    process.exit(1);
  }
  console.log(pass + ' passed');
});
