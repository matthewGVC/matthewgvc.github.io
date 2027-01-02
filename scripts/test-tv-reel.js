/* ============================================================
   The office board's running order (assets/js/tv-reel.js): the rules, in Node, no browser.

     node scripts/test-tv-reel.js
   ============================================================ */
'use strict';

const R = require('../assets/js/tv-reel.js');

let pass = 0;
const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}

/* ---------------- made-up jobs, in the shape buildJobs gives ---------------- */

const job = (id, name, stage, extra) => Object.assign({ id, name, stage, type: stage === 'Pitch' ? 'pitch' : 'listing', kind: 'sale', side: 'list', devProjectId: null, closed: false, agents: ['Katie Cook'], price: '$1,000,000' }, extra || {});
const raw = (id, extra) => Object.assign({ id, label: id, core: {}, de: {}, milestones: {} }, extra || {});
const many = (stage, n, prefix) => Array.from({ length: n }, (_, i) => job(prefix + i, (100 + i) + ' ' + prefix + ' St - ' + (i + 1) + 'A', stage));
const kinds = (scenes) => scenes.map((s) => s.kind);
const ofStage = (scenes, key) => scenes.filter((s) => s.pal === key);

/* ---------------- names ---------------- */

check('a name splits at the first " - "', [R.split('347 West Broadway - 6'), R.split('9 Sample Ave - PHC'), R.split('14 Lori Rd'), R.split(null)],
  [{ name: '347 West Broadway', unit: '6' }, { name: '9 Sample Ave', unit: 'PHC' }, { name: '14 Lori Rd', unit: '' }, { name: '', unit: '' }]);
check('a pitch named for its owner: the name never reaches the screen', ['9 Sample Ave - Sampleton', '9 Sample Ave - Sampleton - B', '9 Sample Ave - Van Sample'].map(n => R.split(n).unit), ['', '', '']);
check('a name beside a unit, with a number in it, or starting like PH or TH', ['4A - Lawson', 'Smith 2', 'Pham', 'Thom', 'Lawson 4A', 'Phan'].map(n => R.split('9 Sample Ave - ' + n).unit), ['4A', '', '', '', '', '']);
check('a short surname starting like PH or TH is no unit, and PHN, PHS and PHW are', ['Tho', 'Phu', 'The', 'PHN', 'PHS', 'PHW', 'TH-A'].map(n => R.split('9 Sample Ave - ' + n).unit), ['', '', '', 'PHN', 'PHS', 'PHW', 'TH-A']);
check('every way we write an apartment', ['6', '18/19E', '4EN', 'B508', 'PH2', 'PHC', 'THB', '10FL', '6th Floor'].map(n => R.split('9 Sample Ave - ' + n).unit), ['6', '18/19E', '4EN', 'B508', 'PH2', 'PHC', 'THB', '10FL', '6th Floor']);
check('what reads as an apartment stays, and so does the unit we hold', [R.split('9 Sample Ave - B').unit, R.split('9 Sample Ave - TH').unit, R.split('9 Sample Ave - Penthouse').unit, R.split('9 Sample Ave - 12B').unit, R.split('9 Sample Ave - Garden', 'garden').unit], ['B', 'TH', 'Penthouse', '12B', 'Garden']);

/* ---------------- pages ---------------- */

check('pages are balanced and never longer than the limit', [R.pages(0, 9), R.pages(3, 9), R.pages(9, 9), R.pages(11, 9), R.pages(19, 9), R.pages(5, 4)],
  [[], [[0, 3]], [[0, 9]], [[0, 6], [6, 11]], [[0, 7], [7, 14], [14, 19]], [[0, 3], [3, 5]]]);

/* ---------------- the model ---------------- */

{
  const jobs = [
    job('a', '22 Bleecker - 2B', 'Live', { agents: ['John Gasdaska', 'Katie Cook'], price: '$2,100,000' }),
    job('b', '11 Hudson - 1A', 'Pitch', { price: '$777,777' }),
    job('c', '14 Lori Rd', 'Live', { kind: 'rental', type: 'rental', price: '$6,500/mo', agents: [] }),
    job('u', 'Unit of a development', 'Live', { devProjectId: 'd1' }),
    job('x', 'Our own purchase', 'Live', { side: 'buy' }),
    job('z', 'Closed deal', 'Live', { closed: true }),
    { id: 'd1', name: 'The Meridian', type: 'development', stage: 'Design', status: 'active' },
    { id: 'd2', name: 'Alder Row', type: 'development', stage: 'Not tracked yet', status: 'active' },
    { id: 'd3', name: 'Dormant Place', type: 'development', stage: 'Build', status: 'dormant' },
    { id: 'd4', name: 'Archived Place', type: 'development', stage: 'Build', status: 'active', archived: true }
  ];
  const board = {
    properties: [
      raw('a', { core: { neighborhood: 'SoHo', city: 'New York', beds: 9, baths: 9 }, de: { beds: 2, baths: 1, cover: 'https://media.example.com/a.jpg' }, milestones: { contractOn: { on: '2026-12-17' }, ccOn: '2026-12-20', closedOn: { on: '2027-03-01' } } }),
      raw('b', { core: { city: 'New York', beds: 0 }, de: { cover: 'http://insecure.example.com/b.jpg' } }),
      raw('c', { core: { town: 'Rumson', city: 'Rumson', beds: 3, baths: 2.5 }, de: { cover: 'javascript:alert(1)' } })
    ],
    events: [
      { starts_at: '2026-12-15T19:00:00Z', all_day: false, place: '22 Bleecker - 2B' },
      { starts_at: '2026-12-14T05:30:00Z', all_day: true, place: '14 Lori Rd' },
      { starts_at: '2027-02-01T19:00:00Z', all_day: false, place: 'Far away' },
      { starts_at: 'not a date', place: 'Broken' }
    ]
  };
  const opts = { clock: () => '2:00 PM', dayKey: (d) => d.toISOString().slice(0, 10) };
  const m = R.model(board, jobs, '2026-12-14', opts);
  check('five stages, in order', m.stages.map((s) => s.name), ['Pitch', 'Prep', 'Live', 'Accepted offer', 'In contract']);
  check('the stored stage Live is drawn as Active; the other stages keep their names', m.stages.map((s) => s.label || s.name), ['Pitch', 'Prep', 'Active', 'Accepted offer', 'In contract']);
  check('deals by stage, A to Z; no development unit, purchase or closed deal', m.stages.map((s) => s.deals.map((d) => d.id)), [['b'], [], ['c', 'a'], [], []]);
  const [c, a] = m.stages[2].deals, b = m.stages[0].deals[0];
  check('a deal: name, unit, lead agent, price, place, rooms, photo', a, { id: 'a', name: '22 Bleecker', unit: '2B', who: 'John Gasdaska', price: '$2,100,000', rental: false, place: 'SoHo', placeKind: 'Neighborhood', rooms: ['2 beds', '1 bath'], img: 'https://media.example.com/a.jpg' });
  check('a house: no unit, the town, no agent, a rental', [c.name, c.unit, c.place, c.placeKind, c.who, c.rental, c.price, c.rooms], ['14 Lori Rd', '', 'Rumson', 'Town', '', true, '$6,500/mo', ['3 beds', '2.5 baths']]);
  check('Pitch never carries a price; the city is never the place; 0 beds is a studio', [b.price, b.place, b.rooms], ['', '', ['Studio']]);
  check('a photo is an https address or nothing', [a.img, b.img, c.img], ['https://media.example.com/a.jpg', '', '']);
  check('developments: active and unarchived only, A to Z, the phase in words', m.devs, [{ id: 'd2', name: 'Alder Row', phase: '' }, { id: 'd1', name: 'The Meridian', phase: 'Design' }]);
  check('dates: the next 14 days only, in order, named by deal', m.dates, [
    { key: '2026-12-14', dow: 'Today', dnum: '14', name: '14 Lori Rd', unit: '', what: 'Open house' },
    { key: '2026-12-15', dow: 'Tue', dnum: '15', name: '22 Bleecker', unit: '2B', what: 'Open house · 2:00 PM' },
    { key: '2026-12-17', dow: 'Thu', dnum: '17', name: '22 Bleecker', unit: '2B', what: 'Contract signing' },
    { key: '2026-12-20', dow: 'Sun', dnum: '20', name: '22 Bleecker', unit: '2B', what: 'Contract closing' }
  ]);
  check('an empty answer is an empty model', R.model({}, [], '2026-12-14'), { stages: m.stages.map((s) => (s.label ? { key: s.key, name: s.name, label: s.label, deals: [] } : { key: s.key, name: s.name, deals: [] })), devs: [], dates: [] });
}

/* ---------------- one pass of the reel ---------------- */

const boardOf = (jobs) => ({ properties: jobs.map((j) => raw(j.id, { de: { cover: 'https://media.example.com/' + j.id + '.jpg' } })) });
const modelOf = (jobs) => R.model(boardOf(jobs), jobs, '2026-12-14');

{
  check('an empty board is the overview alone', kinds(R.loop(modelOf([]), R.newCursors())), ['overview']);

  // 1 Prep, 2 Pitch, 9 Live, 0 offers, 11 In contract
  const jobs = [].concat(many('Pitch', 2, 'Pitch'), many('Prep', 1, 'Prep'), many('Live', 9, 'Live'), many('In contract', 11, 'Contract'));
  const m = modelOf(jobs), cur = R.newCursors();
  const yes = () => true, no = () => false;
  const one = R.loop(m, cur, yes);
  check('the order: overview, then each stage that has deals', [...new Set(one.map((s) => s.pal))], ['overview', 'pitch', 'prep', 'live', 'contract']);
  check('an empty stage has no scenes', ofStage(one, 'offer').length, 0);
  check('1 or 2 deals: a chapter, no page, every deal featured', [kinds(ofStage(one, 'pitch')), kinds(ofStage(one, 'prep'))], [['chapter', 'spotlight', 'spotlight'], ['chapter', 'spotlight']]);
  check('Live: chapter, one page of 9, three features', kinds(ofStage(one, 'live')), ['chapter', 'page', 'spotlight', 'spotlight', 'spotlight']);
  check('In contract: 11 deals are two pages of 6 and 5, then two features', ofStage(one, 'contract').map((s) => s.kind === 'page' ? s.from + '-' + s.to + '/' + s.total : s.kind), ['chapter', '1-6/11', '7-11/11', 'spotlight', 'spotlight']);
  check('a chapter carries the count and always splits', ofStage(one, 'live')[0], Object.assign({}, ofStage(one, 'live')[0], { count: 9, move: 'split', label: 'Active', si: 2, ms: R.TIMES.chapter }));
  check('scenes are numbered in order', one.map((s) => s.at), one.map((_, i) => i));
  check('every scene has a time and a way in', one.every((s) => s.ms > 0 && typeof s.move === 'string'), true);

  // the cursors reach every deal and wrap
  const seen = { live: [], contract: [] };
  const take = (scenes) => scenes.forEach((s) => { if ((s.kind === 'spotlight' || s.kind === 'poster') && seen[s.pal]) seen[s.pal].push(s.i); });
  take(one); take(R.loop(m, cur, yes)); take(R.loop(m, cur, yes)); take(R.loop(m, cur, yes));
  check('Live features move on three at a time and wrap', seen.live, [0, 1, 2, 3, 4, 5, 6, 7, 8, 0, 1, 2]);
  check('In contract features move on two at a time', seen.contract, [0, 1, 2, 3, 4, 5, 6, 7]);

  const none = R.loop(m, R.newCursors(), no);
  check('without a loaded photo every feature is a poster', [...new Set(none.filter((s) => s.deal).map((s) => s.kind))], ['poster']);
  check('with one loaded photo only that deal is a spotlight', R.loop(m, R.newCursors(), (d) => d.id === 'Live1').filter((s) => s.kind === 'spotlight').map((s) => s.deal.id), ['Live1']);
  const nophoto = R.model({ properties: [] }, jobs, '2026-12-14');
  check('a deal with no photo address is a poster even if asked', R.loop(nophoto, R.newCursors(), yes).some((s) => s.kind === 'spotlight'), false);
  check('posters take layouts in turn', [...new Set(none.filter((s) => s.kind === 'poster').map((s) => s.lay))].sort(), ['base', 'circle', 'glyph', 'split', 'vertical']);
}

/* a crowded stage: at most two pages a pass, the page cursor moves on and wraps */
{
  const m = modelOf(many('Live', 31, 'Live')), cur = R.newCursors();   // 31 by 9 is four pages of 8, 8, 8, 7
  const pagesOf = () => R.loop(m, cur, () => false).filter((s) => s.kind === 'page').map((s) => s.from + '-' + s.to);
  check('31 deals: two pages a pass, then the next two, then round again', [pagesOf(), pagesOf(), pagesOf()], [['1-8', '9-16'], ['17-24', '25-31'], ['1-8', '9-16']]);
  check('a page never holds more than 9', R.loop(modelOf(many('Live', 80, 'Live')), R.newCursors()).filter((s) => s.kind === 'page').every((s) => s.deals.length <= 9), true);
}

/* a stage that shrinks between passes never leaves a cursor out of range */
{
  const cur = R.newCursors();
  R.loop(modelOf(many('Live', 31, 'Live')), cur, () => false);
  R.loop(modelOf(many('Live', 31, 'Live')), cur, () => false);
  const small = R.loop(modelOf(many('Live', 4, 'Live')), cur, () => false);
  check('after shrinking: one page, features in range', [small.filter((s) => s.kind === 'page').map((s) => s.from + '-' + s.to), small.filter((s) => s.kind === 'poster').every((s) => s.i < 4 && s.deal)], [['1-4'], true]);
}

/* developments and dates: one page a pass each */
{
  const devs = Array.from({ length: 8 }, (_, i) => ({ id: 'd' + i, name: 'Dev ' + i, type: 'development', stage: 'Build', status: 'active' }));
  const board = { properties: [raw('a', { milestones: { contractOn: '2026-12-15', ccOn: '2026-12-16', closedOn: '2026-12-17' } }), raw('b', { milestones: { contractOn: '2026-12-18', ccOn: '2026-12-19' } }), raw('c', { milestones: { ccOn: '2026-12-20' } })] };
  const jobs = devs.concat([job('a', 'A St', 'In contract'), job('b', 'B St', 'In contract'), job('c', 'C St', 'In contract')]);
  const m = R.model(board, jobs, '2026-12-14'), cur = R.newCursors();
  const a = R.loop(m, cur), b = R.loop(m, cur), c = R.loop(m, cur);
  const pick = (l, k) => l.filter((s) => s.kind === k).map((s) => s.from + '-' + s.to + '/' + s.total);
  check('8 developments: 4 and 4, one page a pass', [pick(a, 'devs'), pick(b, 'devs'), pick(c, 'devs')], [['1-4/8'], ['5-8/8'], ['1-4/8']]);
  {
    const ms = { acceptedOfferOn: '2026-10-01', contractOn: '2026-12-15', ccOn: '2026-12-16' }, at = stage => R.model({ properties: [raw('a', { stage, milestones: ms })] }, [job('a', 'A St', stage)], '2026-12-14').dates.map((d) => d.what);
    check('a deal that fell through leaves no date on the board', [at('Live'), at('In contract')], [[], ['Contract signing', 'Contract closing']]);
    check('a rental signs a lease', R.model({ properties: [raw('a', { kind: 'rental', stage: 'Accepted offer', milestones: { contractOn: '2026-12-15' } })] }, [job('a', 'A St', 'Accepted offer')], '2026-12-14').dates.map((d) => d.what), ['Lease signing']);
  }
  check('a Closing Date ahead is never a date on the board', m.dates.map((d) => d.what).filter((w) => /^Clos/.test(w)), []);
  check('5 dates: 3 and 2, one page a pass', [pick(a, 'dates'), pick(b, 'dates'), pick(c, 'dates')], [['1-3/5'], ['4-5/5'], ['1-3/5']]);
  check('the reel ends with developments, then dates', kinds(a).slice(-2), ['devs', 'dates']);
  check('developments alone still loop after the overview', kinds(R.loop(R.model({}, devs, '2026-12-14'), R.newCursors())), ['overview', 'devs']);
}

/* which poster layouts a deal can carry */
check('poster layouts: a house with no price takes only the two that need neither', [
  R.layoutsFor({ unit: '6', price: '$1' }), R.layoutsFor({ unit: '', price: '$1' }), R.layoutsFor({ unit: '6', price: '' }), R.layoutsFor({ unit: '', price: '' })],
  [['base', 'glyph', 'split', 'circle', 'vertical'], ['base', 'split', 'circle', 'vertical'], ['base', 'glyph', 'split', 'circle', 'vertical'], ['base', 'circle']]);

/* with the real buildJobs: a Pitch-stage listing and an open pitch are both Pitch deals with no price */
{
  const build = require('../assets/js/workspace-data.js').buildJobs;
  const p = (id, label, stage, extra) => Object.assign({ id, slug: id, label, kind: 'sale', market: 'NYC', stage, side: 'list', dev_project_id: null, asana_gid: '1', core: { address: label, agentIds: [], price: 500000 }, de: {}, milestones: {} }, extra || {});
  const board = {
    properties: [p('p1', '11 Hudson - 1A', 'Pitch'), p('p2', '33 Greene - 3C', 'Live', { de: { price: 1250000, cover: 'https://media.example.com/x.jpg' }, core: { address: '33 Greene', neighborhood: 'SoHo', city: 'New York', agentIds: [], price: 1 } })],
    pitches: [{ id: 'q1', slug: 'q1', label: '88 Crosby - 8', market: 'NYC', outcome: 'open', pitched_on: '2026-12-01' }],
    devProjects: [], events: []
  };
  const jobs = build({ properties: board.properties, pitches: board.pitches, devProjects: [] }, '2026-12-14');
  const m = R.model(board, jobs, '2026-12-14');
  check('buildJobs: the Pitch stage holds the Pitch-stage listing and the open pitch, neither with a price', m.stages[0].deals.map((d) => [d.name, d.unit, d.price]), [['11 Hudson', '1A', ''], ['88 Crosby', '8', '']]);
  check('buildJobs: a Live deal keeps Elliman\'s asking price, its neighbourhood and its photo', m.stages[2].deals.map((d) => [d.name, d.unit, d.price, d.place, d.img]), [['33 Greene', '3C', '$1,250,000', 'SoHo', 'https://media.example.com/x.jpg']]);
}

/* a house development's homes (0080): each shows once, in its stage once it is a listing of its own, else under its development */
{
  const build = require('../assets/js/workspace-data.js').buildJobs;
  const h = (id, dev, stage, section, unit) => ({ id, slug: id, label: id, kind: 'sale', market: 'NJ', stage, side: 'list', dev_project_id: dev, asana_gid: '1', asana: section ? { section } : null, core: { address: id, unit: unit || '', agentIds: [], price: 500000 }, de: {}, milestones: {} });
  const d = (id, homes, o) => Object.assign({ id, slug: id, label: id, market: 'NJ', archived_at: null, status: 'active', milestones: {}, facts: homes ? { homes } : {}, overview: { units: {} } }, o || {});
  const show = (properties, devProjects) => { const b = { properties, pitches: [], devProjects, events: [] }, m = R.model(b, build(b, '2026-12-14'), '2026-12-14'); return [m.stages.filter((s) => s.deals.length).map((s) => [s.name, s.deals.length]), m.devs.map((x) => x.id)]; };
  const IN = 'In Prep to List', TJ = 'TJ New Dev';
  check('a house ready to list: under Prep, its development gone from the list', show([h('1 Oak', 'a', 'Prep', IN)], [d('a', 1)]), [[['Prep', 1]], []]);
  check('a house still being built: its development only', show([h('1 Oak', 'a', 'Prep', TJ)], [d('a', 1)]), [[], ['a']]);
  check('a lot with one house for sale and one being built: the house, and the development for the other', show([h('1 Oak', 'a', 'Live', 'Active', 'House 1')], [d('a', 2)]), [[['Live', 1]], ['a']]);
  check('a lot with both houses listings: two deals and no development', show([h('1 Oak', 'a', 'Live', 'Active', 'House 1'), h('2 Oak', 'a', 'Prep', IN, 'House 2')], [d('a', 2)]), [[['Prep', 1], ['Live', 1]], []]);
  check('a building\'s unit still never shows; its development does', show([h('1 Tower', 'a', 'Live', 'Active', '205')], [d('a', 0)]), [[], ['a']]);
  check('the one house sold, or rented: gone from the board, like any sold listing', ['Sold', 'Rented'].map((s) => show([h('1 Oak', 'a', s, 'Complete')], [d('a', 1)])), [[[], []], [[], []]]);
  check('a lot with both houses sold: gone', show([h('1 Oak', 'a', 'Sold', 'Complete', 'House 1'), h('2 Oak', 'a', 'Sold', 'Complete', 'House 2')], [d('a', 2)]), [[], []]);
  check('a lot with one house sold and one for sale: the one for sale', show([h('1 Oak', 'a', 'Sold', 'Complete', 'House 1'), h('2 Oak', 'a', 'Live', 'Active', 'House 2')], [d('a', 2)]), [[['Live', 1]], []]);
  check('a lot with one house sold and one being built: the development, for the other', [show([h('1 Oak', 'a', 'Sold', 'Complete', 'House 1'), h('2 Oak', 'a', 'Prep', TJ, 'House 2')], [d('a', 2)]), show([h('1 Oak', 'a', 'Sold', 'Complete', 'House 1')], [d('a', 2)])], [[[], ['a']], [[], ['a']]]);
}

if (failures.length) {
  console.log(failures.map((f) => '  FAIL ' + f).join('\n'));
  console.log(`\n${pass} passed, ${failures.length} failed`);
  process.exit(1);
}
console.log(`test-tv-reel: ${pass} checks passed`);
